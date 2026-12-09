import type {
  CustomResourceNodeGroup,
  FactoryConfig,
  FluidWarning,
  GameData,
  GameRecipe,
  ProgressionProfile,
  ResourceLimit,
  SolveResult,
  SolvedEdge,
  SolvedMachineInstance,
  SolvedNode,
} from '../types/game';
import {
  GAME_DATA,
  MAP_RESOURCE_CAPS,
  RAW_RESOURCE_WEIGHTS,
  getBeltCapacity,
  getMinRequiredBeltMk,
  getMinRequiredPipeMk,
  getMinerNormalRate,
  getPipeCapacity,
} from '../data/gameData';

type HighsInstance = {
  solve: (problem: string) => {
    Status: string;
    ObjectiveValue: number;
    Columns: Record<string, { Primal: number }>;
  };
};

let cachedHighs: Promise<HighsInstance> | null = null;

/** Lazily loads HiGHS WASM once (works seamlessly in Node/Vitest & Browser/Worker) */
export async function getHighs(): Promise<HighsInstance> {
  if (!cachedHighs) {
    cachedHighs = (async () => {
      const mod: any = await import('highs');
      const factory = mod.default || mod;
      // In browser, point locateFile to public or bundled wasm if needed
      if (typeof window !== 'undefined' || typeof self !== 'undefined') {
        const base = (import.meta as any).env?.BASE_URL ?? '/';
        const wasmUrl = `${base.endsWith('/') ? base : base + '/'}highs.wasm`;
        return await factory({ locateFile: () => wasmUrl });
      }
      return await factory();
    })();
  }
  return cachedHighs;
}

/** Check whether a recipe is available under the user's progression profile */
export function isRecipeAllowed(
  recipe: GameRecipe,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): boolean {
  if (profile.disabledRecipes.includes(recipe.id)) return false;

  const machine = gameData.machines[recipe.machineId];
  if (!machine) return false;
  if (machine.tier > profile.maxTier) return false;

  if (recipe.isAlternate) {
    return profile.unlockedAlternates.includes(recipe.id);
  }

  if (recipe.tier > profile.maxTier) return false;

  // Check if any required raw resource input isn't unlocked yet
  for (const inp of recipe.inputs) {
    const it = gameData.items[inp.itemId];
    if (it && it.isResource && it.tier > profile.maxTier) {
      return false;
    }
  }
  return true;
}

/** Calculate machine power consumption for a single machine at a given clock % and somersloops */
export function calculateSingleMachinePower(
  basePowerMW: number,
  exponent: number,
  clockPercent: number,
  somersloops: number,
  maxSloopSlots: number
): number {
  if (basePowerMW <= 0) return 0;
  const clockFactor = Math.pow(clockPercent / 100, exponent);
  const sloopFactor =
    maxSloopSlots > 0 && somersloops > 0
      ? Math.pow(1 + somersloops / maxSloopSlots, 2)
      : 1;
  return basePowerMW * clockFactor * sloopFactor;
}

/** Calculate Power Shards required for a single machine at clockPercent */
export function shardsForClock(clockPercent: number): number {
  if (clockPercent <= 100.001) return 0;
  if (clockPercent <= 150.001) return 1;
  if (clockPercent <= 200.001) return 2;
  return 3;
}

/** Exact per-node output rate (items/min or m³/min) for a custom configured extractor node */
export function computeCustomNodePerNodeRate(
  itemId: string,
  group: CustomResourceNodeGroup,
  maxBeltMk: 1 | 2 | 3 | 4 | 5 | 6,
  maxPipeMk: 1 | 2,
  gameData: GameData = GAME_DATA
): { ratePerNode: number; beltCapped: boolean; rawUncappedRate: number } {
  const item = gameData.items[itemId];
  const isFluid = item?.form !== 'solid';
  const mult = group.purity === 'pure' ? 2 : group.purity === 'impure' ? 0.5 : 1;
  const clockFactor = Math.max(0.01, Math.min(2.5, group.clockPercent / 100));

  if (itemId === 'Desc_Water_C') {
    const raw = 120 * clockFactor;
    const cap = getPipeCapacity(maxPipeMk);
    return {
      ratePerNode: Number(Math.min(cap, raw).toFixed(2)),
      beltCapped: raw > cap + 1e-4,
      rawUncappedRate: Number(raw.toFixed(2)),
    };
  }
  if (itemId === 'Desc_LiquidOil_C' || isFluid) {
    const raw = 120 * mult * clockFactor;
    const cap = getPipeCapacity(maxPipeMk);
    return {
      ratePerNode: Number(Math.min(cap, raw).toFixed(2)),
      beltCapped: raw > cap + 1e-4,
      rawUncappedRate: Number(raw.toFixed(2)),
    };
  }

  const baseNormal = getMinerNormalRate(group.minerMk);
  const raw = baseNormal * mult * clockFactor;
  const cap = getBeltCapacity(maxBeltMk);
  return {
    ratePerNode: Number(Math.min(cap, raw).toFixed(2)),
    beltCapped: raw > cap + 1e-4,
    rawUncappedRate: Number(raw.toFixed(2)),
  };
}

/** Computes total capacity (/min) across all custom nodes in a ResourceLimit */
export function computeResourceLimitTotal(
  rl: ResourceLimit,
  maxBeltMk: 1 | 2 | 3 | 4 | 5 | 6,
  maxPipeMk: 1 | 2,
  gameData: GameData = GAME_DATA
): number {
  if (!rl.customNodes || rl.customNodes.length === 0) return rl.maxPerMin;
  let total = 0;
  for (const g of rl.customNodes) {
    if (g.count <= 0) continue;
    const { ratePerNode } = computeCustomNodePerNodeRate(rl.itemId, g, maxBeltMk, maxPipeMk, gameData);
    total += ratePerNode * g.count;
  }
  return Number(total.toFixed(2));
}

/** Format CPLEX LP safe number */
function fmt(n: number): string {
  if (Math.abs(n) < 1e-9) return '0';
  return Number(n.toFixed(6)).toString();
}

export async function solveFactory(
  config: FactoryConfig,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA,
  highsOverride?: HighsInstance
): Promise<SolveResult> {
  const startMs = performance.now();

  if (config.targets.length === 0) {
    return emptyResult(performance.now() - startMs);
  }

  const highs = highsOverride ?? (await getHighs());

  // 1. Gather allowed recipes (plus explicitly requested power recipes & oil-residue disposal generators!)
  const oilMode = config.oilByproductMode ?? 'allow';
  const requestedPowerRecipes = new Set(
    config.targets
      .filter((tg) => tg.kind === 'power' && tg.powerRecipeId)
      .map((tg) => tg.powerRecipeId!)
  );

  // Auto-enable residue-burning power generators when the user selects an oil-to-power disposal mode!
  if (profile.maxTier >= 5) {
    if (oilMode === 'fuel-power' || oilMode === 'recycle-all') {
      requestedPowerRecipes.add('Power_Build_GeneratorFuel_C_Desc_LiquidFuel_C');
      if (
        profile.unlockedAlternates.some((id) =>
          id.includes('Turbofuel') || id.includes('TurboHeavyFuel') || id.includes('TurboBlendFuel')
        )
      ) {
        requestedPowerRecipes.add('Power_Build_GeneratorFuel_C_Desc_LiquidTurboFuel_C');
      }
    } else if (oilMode === 'coke-power') {
      requestedPowerRecipes.add('Power_Build_GeneratorCoal_C_Desc_PetroleumCoke_C');
    }
  }

  const allowedRecipes: GameRecipe[] = Object.values(gameData.recipes).filter((r) => {
    if (r.isPowerRecipe) {
      return requestedPowerRecipes.has(r.id);
    }
    return isRecipeAllowed(r, profile, gameData);
  });

  // Collect all items referenced by allowed recipes, targets, external inputs, and raw resources
  const itemIds = new Set<string>();
  for (const r of allowedRecipes) {
    for (const i of r.inputs) itemIds.add(i.itemId);
    for (const o of r.outputs) itemIds.add(o.itemId);
  }
  for (const tg of config.targets) {
    if (tg.kind === 'item') itemIds.add(tg.itemId);
  }
  for (const ext of config.externalInputs) itemIds.add(ext.itemId);

  const rawItemIds = [...itemIds].filter((id) => gameData.items[id]?.isResource);

  // Resource limit lookup (uses exact sum of customNodes when configured!)
  const limitMap = new Map<string, number>();
  for (const rl of config.resourceLimits) {
    const effMax =
      rl.customNodes && rl.customNodes.length > 0
        ? computeResourceLimitTotal(rl, profile.maxBeltMk, profile.maxPipeMk, gameData)
        : rl.maxPerMin;
    limitMap.set(rl.itemId, effMax);
  }

  // External inputs map
  const extMap = new Map<string, number>();
  for (const ext of config.externalInputs) {
    if (ext.ratePerMin > 0) {
      extMap.set(ext.itemId, (extMap.get(ext.itemId) ?? 0) + ext.ratePerMin);
    }
  }

  const hasMaximize = config.targets.some((tg) => tg.mode === 'maximize');

  // Assign compact variable names
  const recipeVar = new Map<string, string>();
  const rawVar = new Map<string, string>();
  const extVar = new Map<string, string>();
  const surVar = new Map<string, string>();

  allowedRecipes.forEach((r, idx) => recipeVar.set(r.id, `r${idx}`));
  rawItemIds.forEach((id, idx) => rawVar.set(id, `raw${idx}`));
  [...extMap.keys()].forEach((id, idx) => extVar.set(id, `ext${idx}`));
  [...itemIds].forEach((id, idx) => surVar.set(id, `sur${idx}`));

  // Effective output multiplier from per-node somersloop overrides
  const getSloopMultiplier = (r: GameRecipe): number => {
    if (!profile.allowSomersloops || r.isPowerRecipe) return 1;
    const machine = gameData.machines[r.machineId];
    if (!machine || machine.somersloopSlots <= 0) return 1;
    const loops = Math.min(
      config.somersloopOverrides[r.id] ?? 0,
      machine.somersloopSlots
    );
    return 1 + loops / machine.somersloopSlots;
  };

  // 2. Build CPLEX LP Model
  const lines: string[] = [];

  if (hasMaximize) {
    lines.push('Maximize');
    const terms: string[] = ['100000 max_s'];
    // Small tie-breaker penalty so solver still prefers efficient recipes while maximizing
    for (const id of rawItemIds) {
      const w = (RAW_RESOURCE_WEIGHTS[id] ?? 3.0) * 0.001;
      terms.push(`- ${fmt(w)} ${rawVar.get(id)}`);
    }
    for (const r of allowedRecipes) {
      terms.push(`- 0.0005 ${recipeVar.get(r.id)}`);
    }
    lines.push(' obj: ' + terms.join(' '));
  } else {
    lines.push('Minimize');
    const terms: string[] = [];
    for (const id of rawItemIds) {
      const baseW = RAW_RESOURCE_WEIGHTS[id] ?? 3.0;
      const w =
        config.objective === 'resources'
          ? baseW * 10
          : config.objective === 'power'
          ? baseW * 0.05
          : baseW * 0.1;
      terms.push(`+ ${fmt(w)} ${rawVar.get(id)}`);
    }
    for (const r of allowedRecipes) {
      const m = gameData.machines[r.machineId];
      const basePower =
        r.variablePowerMinMW !== undefined && r.variablePowerMaxMW !== undefined
          ? (r.variablePowerMinMW + r.variablePowerMaxMW) / 2
          : m?.powerConsumptionMW ?? 10;
      const w =
        config.objective === 'power'
          ? Math.max(0.1, basePower)
          : config.objective === 'machines'
          ? 100 + basePower * 0.01
          : 0.05 + basePower * 0.001;
      terms.push(`+ ${fmt(w)} ${recipeVar.get(r.id)}`);
    }
    // Slight penalty on unused surplus so solver doesn't generate pointless byproducts
    for (const id of itemIds) {
      terms.push(`+ 0.0001 ${surVar.get(id)}`);
    }
    lines.push(' obj: ' + (terms.length > 0 ? terms.join(' ') : '0 r0'));
  }

  lines.push('Subject To');
  let cIdx = 0;

  // Item balance constraints
  const exactItemTargets = new Map<string, number>();
  const maxItemWeights = new Map<string, number>();
  for (const tg of config.targets) {
    if (tg.kind === 'item') {
      if (tg.mode === 'exact') {
        exactItemTargets.set(tg.itemId, (exactItemTargets.get(tg.itemId) ?? 0) + tg.ratePerMin);
      } else {
        maxItemWeights.set(
          tg.itemId,
          (maxItemWeights.get(tg.itemId) ?? 0) + Math.max(1, tg.ratePerMin)
        );
      }
    }
  }

  for (const itemId of itemIds) {
    const terms: string[] = [];
    for (const r of allowedRecipes) {
      const mult = getSloopMultiplier(r);
      let net = 0;
      for (const o of r.outputs) {
        if (o.itemId === itemId) net += o.perMinute * mult;
      }
      for (const i of r.inputs) {
        if (i.itemId === itemId) net -= i.perMinute;
      }
      if (Math.abs(net) > 1e-9) {
        terms.push(`${net >= 0 ? '+' : '-'} ${fmt(Math.abs(net))} ${recipeVar.get(r.id)}`);
      }
    }
    if (rawVar.has(itemId)) {
      terms.push(`+ 1 ${rawVar.get(itemId)}`);
    }
    if (extVar.has(itemId)) {
      terms.push(`+ 1 ${extVar.get(itemId)}`);
    }
    terms.push(`- 1 ${surVar.get(itemId)}`);

    const maxW = maxItemWeights.get(itemId) ?? 0;
    if (maxW > 0) {
      terms.push(`- ${fmt(maxW)} max_s`);
    }

    const rhs = exactItemTargets.get(itemId) ?? 0;
    lines.push(` c${cIdx++}: ${terms.join(' ')} = ${fmt(rhs)}`);
  }

  // Power target constraints
  for (const tg of config.targets) {
    if (tg.kind === 'power' && tg.powerRecipeId && recipeVar.has(tg.powerRecipeId)) {
      const rec = gameData.recipes[tg.powerRecipeId];
      const mw = rec?.powerGeneratedMW ?? 0;
      if (mw <= 0) continue;
      const v = recipeVar.get(tg.powerRecipeId)!;
      if (tg.mode === 'exact') {
        lines.push(` c${cIdx++}: ${fmt(mw)} ${v} = ${fmt(tg.ratePerMin)}`);
      } else {
        const w = Math.max(1, tg.ratePerMin);
        lines.push(` c${cIdx++}: ${fmt(mw)} ${v} - ${fmt(w)} max_s >= 0`);
      }
    }
  }

  // Zero Nuclear Waste constraint: force 0 leftover unsinkable radioactive waste/intermediates
  // so HiGHS builds the full Plutonium Fuel Rod (AWESOME Sinkable!) or Ficsonium closed loop!
  if (config.zeroNuclearWaste) {
    const unsinkableNuclearIds = [
      'Desc_NuclearWaste_C',
      'Desc_NonFissibleUranium_C',
      'Desc_PlutoniumPellet_C',
      'Desc_PlutoniumCell_C',
      'Desc_PlutoniumWaste_C',
    ];
    for (const nucId of unsinkableNuclearIds) {
      if (surVar.has(nucId)) {
        lines.push(` c${cIdx++}: 1 ${surVar.get(nucId)} = 0`);
      }
    }
  }

  // Oil & Petrochemical Byproduct Disposal constraints (prevents liquid deadlock in Refineries!)
  const targetedItemIds = new Set(
    config.targets.filter((tg) => tg.kind === 'item').map((tg) => tg.itemId)
  );
  if (oilMode !== 'allow') {
    const zeroSurplusIds: string[] = [
      'Desc_HeavyOilResidue_C',
      'Desc_LiquidFuel_C',
      'Desc_LiquidTurboFuel_C',
      'Desc_PackagedOilResidue_C',
      'Desc_Fuel_C',
    ];
    if (oilMode === 'fuel-power' || oilMode === 'coke-power' || oilMode === 'recycle-all') {
      // Force leftover residue into Fuel/Coal Power (never dump as unused Petroleum Coke surplus!)
      zeroSurplusIds.push('Desc_PetroleumCoke_C');
    }
    if (oilMode === 'recycle-all') {
      zeroSurplusIds.push('Desc_PolymerResin_C');
    }
    for (const id of zeroSurplusIds) {
      // Allow meeting explicit user target for that item; only force UNUSED surplus above target = 0!
      if (surVar.has(id) && !(id === 'Desc_HeavyOilResidue_C' && targetedItemIds.has(id))) {
        lines.push(` c${cIdx++}: 1 ${surVar.get(id)} = 0`);
      }
    }
  }
  if (config.consumePolymerResin && surVar.has('Desc_PolymerResin_C') && !targetedItemIds.has('Desc_PolymerResin_C')) {
    lines.push(` c${cIdx++}: 1 ${surVar.get('Desc_PolymerResin_C')} = 0`);
  }

  // Bounds
  lines.push('Bounds');
  for (const id of rawItemIds) {
    const v = rawVar.get(id)!;
    const item = gameData.items[id];
    const customLimit = limitMap.get(id);
    // If raw resource is not unlocked at maxTier, bound to 0 unless user explicitly gave a limit > 0
    if (item && item.tier > profile.maxTier && customLimit === undefined) {
      lines.push(` 0 <= ${v} <= 0`);
    } else if (customLimit !== undefined && customLimit >= 0) {
      lines.push(` 0 <= ${v} <= ${fmt(customLimit)}`);
    } else {
      const cap = MAP_RESOURCE_CAPS[id] ?? 100_000;
      // In maximize mode, if user didn't specify a limit for a resource, use a sane default cap
      // (unless they provided limits on at least one resource, in which case non-limited ones stay capped at map cap)
      lines.push(` 0 <= ${v} <= ${fmt(cap)}`);
    }
  }
  for (const [id, rate] of extMap.entries()) {
    lines.push(` 0 <= ${extVar.get(id)} <= ${fmt(rate)}`);
  }
  if (hasMaximize) {
    lines.push(' 0 <= max_s <= 1000000');
  }
  lines.push('End');

  const lpString = lines.join('\n');

  let rawSol;
  try {
    rawSol = highs.solve(lpString);
  } catch (err: any) {
    return {
      ...emptyResult(performance.now() - startMs),
      status: 'error',
      errorMessage: err?.message ?? String(err),
    };
  }

  if (rawSol.Status !== 'Optimal') {
    return {
      ...emptyResult(performance.now() - startMs),
      status: 'infeasible',
      errorMessage: `Solver status: ${rawSol.Status}. Check your progression tier, belt/resource limits, or unlocked recipes.`,
    };
  }

  // 3. Extract Solved Nodes
  const cols = rawSol.Columns || {};
  const val = (name: string | undefined): number => {
    if (!name || !cols[name]) return 0;
    const p = cols[name].Primal ?? 0;
    return Math.abs(p) < 1e-6 ? 0 : p;
  };

  const nodes: SolvedNode[] = [];
  let totalPowerConsumptionMW = 0;
  let peakPowerConsumptionMW = 0;
  let totalPowerProductionMW = 0;
  let totalMachines = 0;
  let totalPowerShards = 0;
  let totalSomersloops = 0;

  for (const r of allowedRecipes) {
    const effectiveMachines = val(recipeVar.get(r.id));
    if (effectiveMachines <= 1e-5) continue;

    const machine = gameData.machines[r.machineId];
    const maxClock = profile.allowOverclock ? profile.maxClockPercent : 100;
    const targetClock = Math.min(
      maxClock,
      Math.max(1, config.clockOverrides[r.id] ?? 100)
    );

    const exactAtClock = effectiveMachines / (targetClock / 100);
    const machineCount = Math.max(1, Math.ceil(exactAtClock - 1e-6));

    // Individual machine clock percentages
    const machineClocks: number[] = [];
    if (config.autoUnderclock) {
      const balancedClock = Number(((effectiveMachines / machineCount) * 100).toFixed(2));
      for (let i = 0; i < machineCount; i++) machineClocks.push(balancedClock);
    } else {
      let rem = effectiveMachines * 100;
      for (let i = 0; i < machineCount; i++) {
        const c = Math.min(targetClock, rem);
        machineClocks.push(Number(c.toFixed(2)));
        rem = Math.max(0, rem - c);
      }
    }

    const loopsPerMachine =
      profile.allowSomersloops && !r.isPowerRecipe && machine.somersloopSlots > 0
        ? Math.min(config.somersloopOverrides[r.id] ?? 0, machine.somersloopSlots)
        : 0;
    const sloopMult = getSloopMultiplier(r);

    const basePower =
      r.variablePowerMinMW !== undefined && r.variablePowerMaxMW !== undefined
        ? (r.variablePowerMinMW + r.variablePowerMaxMW) / 2
        : machine.powerConsumptionMW;
    const peakBasePower =
      r.variablePowerMaxMW !== undefined ? r.variablePowerMaxMW : basePower;

    let nodePowerCons = 0;
    let nodePeakCons = 0;
    let nodePowerProd = 0;
    let nodeShards = 0;
    for (const clk of machineClocks) {
      nodeShards += shardsForClock(clk);
      if (r.isPowerRecipe && r.powerGeneratedMW) {
        // Generators scale linearly with clock speed in Satisfactory 1.0+
        nodePowerProd += r.powerGeneratedMW * (clk / 100);
      } else {
        nodePowerCons += calculateSingleMachinePower(
          basePower,
          machine.powerExponent,
          clk,
          loopsPerMachine,
          machine.somersloopSlots
        );
        nodePeakCons += calculateSingleMachinePower(
          peakBasePower,
          machine.powerExponent,
          clk,
          loopsPerMachine,
          machine.somersloopSlots
        );
      }
    }

    const nodeInputs = r.inputs.map((inp) => ({
      itemId: inp.itemId,
      ratePerMin: Number((inp.perMinute * effectiveMachines).toFixed(4)),
    }));
    const nodeOutputs = r.outputs.map((out) => ({
      itemId: out.itemId,
      ratePerMin: Number((out.perMinute * effectiveMachines * sloopMult).toFixed(4)),
    }));

    nodes.push({
      recipeId: r.id,
      machineId: r.machineId,
      exactMachines: Number(exactAtClock.toFixed(4)),
      machineCount,
      machineClocks,
      somersloopsPerMachine: loopsPerMachine,
      totalSomersloops: loopsPerMachine * machineCount,
      powerShardsNeeded: nodeShards,
      powerConsumptionMW: Number(nodePowerCons.toFixed(2)),
      powerProductionMW: Number(nodePowerProd.toFixed(2)),
      inputs: nodeInputs,
      outputs: nodeOutputs,
      isPowerNode: r.isPowerRecipe,
    });

    totalPowerConsumptionMW += nodePowerCons;
    peakPowerConsumptionMW += nodePeakCons;
    totalPowerProductionMW += nodePowerProd;
    totalMachines += machineCount;
    totalPowerShards += nodeShards;
    totalSomersloops += loopsPerMachine * machineCount;
  }

  // Raw resources & external inputs used
  const rawResources: { itemId: string; ratePerMin: number }[] = [];
  for (const id of rawItemIds) {
    const rate = val(rawVar.get(id));
    if (rate > 1e-4) {
      rawResources.push({ itemId: id, ratePerMin: Number(rate.toFixed(3)) });
    }
  }

  // Synthesize first-class Extractor SolvedNodes (Miners, Water Extractors, Oil Extractors)
  // so the full production chain is visible, expandable, checkable, and counted in Power & BOM!
  const extractorNodeIdByItem = new Map<string, string>();
  const maxBeltCapForExt = getBeltCapacity(profile.maxBeltMk);
  const maxPipeCapForExt = getPipeCapacity(profile.maxPipeMk);
  const minerNormalBase = getMinerNormalRate(profile.maxMinerMk);

  for (const rr of rawResources) {
    const it = gameData.items[rr.itemId];
    if (!it) continue;

    const rl = config.resourceLimits.find((l) => l.itemId === rr.itemId);
    const extNodeId = `EXTNODE:${rr.itemId}`;

    // Custom physical extractor nodes (e.g. 1x Normal Mk.1 @ 200% = 120/m + 2x Impure Mk.1 @ 200% = 60/m each!)
    if (rl?.customNodes && rl.customNodes.length > 0 && (it.form === 'solid' || rr.itemId === 'Desc_Water_C' || rr.itemId === 'Desc_LiquidOil_C')) {
      interface ExpandedPhysNode {
        machineId: string;
        purity: 'impure' | 'normal' | 'pure';
        minerMk: 1 | 2 | 3;
        configuredClock: number;
        maxRate: number;
      }
      const physNodes: ExpandedPhysNode[] = [];
      for (const g of rl.customNodes) {
        const { ratePerNode } = computeCustomNodePerNodeRate(
          rr.itemId,
          g,
          profile.maxBeltMk,
          profile.maxPipeMk,
          gameData
        );
        const mId =
          rr.itemId === 'Desc_Water_C'
            ? 'Build_WaterPump_C'
            : rr.itemId === 'Desc_LiquidOil_C'
            ? 'Build_OilPump_C'
            : `Build_MinerMk${g.minerMk}_C`;
        for (let k = 0; k < Math.max(0, Math.round(g.count)); k++) {
          physNodes.push({
            machineId: mId,
            purity: g.purity,
            minerMk: g.minerMk,
            configuredClock: g.clockPercent,
            maxRate: ratePerNode,
          });
        }
      }

      if (physNodes.length > 0) {
        // Order highest-yield nodes first (e.g. 120/m Normal first, then 60/m Impure, 60/m Impure)
        physNodes.sort((a, b) => b.maxRate - a.maxRate);
        const totalCap = physNodes.reduce((s, p) => s + p.maxRate, 0);
        const instances: SolvedMachineInstance[] = [];

        if (rr.ratePerMin >= totalCap - 1e-3 || config.autoUnderclock) {
          const scale = totalCap > 0 ? Math.min(1, rr.ratePerMin / totalCap) : 1;
          for (const p of physNodes) {
            const actualClock = Number(Math.max(1, p.configuredClock * scale).toFixed(1));
            const actualRate = Number((p.maxRate * scale).toFixed(2));
            const pShards = shardsForClock(actualClock);
            const purityShort =
              p.purity === 'pure' ? 'Puro' : p.purity === 'impure' ? 'Impuro' : 'Normal';
            const tag =
              rr.itemId === 'Desc_Water_C'
                ? 'Bomba'
                : `${purityShort} · Mk.${p.minerMk}`;
            instances.push({
              tag,
              machineId: p.machineId,
              clockPercent: actualClock,
              outputRatePerMin: actualRate,
              powerShards: pShards,
              purity: p.purity,
              minerMk: p.minerMk,
            });
          }
        } else {
          // Greedy fill when autoUnderclock is off
          let rem = rr.ratePerMin;
          for (const p of physNodes) {
            if (rem <= 1e-4) break;
            const take = Math.min(p.maxRate, rem);
            const frac = p.maxRate > 0 ? take / p.maxRate : 1;
            const actualClock = Number(Math.max(1, p.configuredClock * frac).toFixed(1));
            const pShards = shardsForClock(actualClock);
            const purityShort =
              p.purity === 'pure' ? 'Puro' : p.purity === 'impure' ? 'Impuro' : 'Normal';
            const tag =
              rr.itemId === 'Desc_Water_C'
                ? 'Bomba'
                : `${purityShort} · Mk.${p.minerMk}`;
            instances.push({
              tag,
              machineId: p.machineId,
              clockPercent: actualClock,
              outputRatePerMin: Number(take.toFixed(2)),
              powerShards: pShards,
              purity: p.purity,
              minerMk: p.minerMk,
            });
            rem = Number((rem - take).toFixed(4));
          }
        }

        let extPowerCons = 0;
        let extShards = 0;
        for (const inst of instances) {
          const m = gameData.machines[inst.machineId ?? `Build_MinerMk${profile.maxMinerMk}_C`];
          extShards += inst.powerShards;
          if (m) {
            extPowerCons += calculateSingleMachinePower(
              m.powerConsumptionMW,
              m.powerExponent,
              inst.clockPercent,
              0,
              0
            );
          }
        }

        extractorNodeIdByItem.set(rr.itemId, extNodeId);
        nodes.push({
          recipeId: extNodeId,
          machineId: instances[0]?.machineId ?? `Build_MinerMk${profile.maxMinerMk}_C`,
          exactMachines: instances.length,
          machineCount: instances.length,
          machineClocks: instances.map((i) => i.clockPercent),
          machineInstances: instances,
          somersloopsPerMachine: 0,
          totalSomersloops: 0,
          powerShardsNeeded: extShards,
          powerConsumptionMW: Number(extPowerCons.toFixed(2)),
          powerProductionMW: 0,
          inputs: [],
          outputs: [{ itemId: rr.itemId, ratePerMin: rr.ratePerMin }],
          isPowerNode: false,
          isExtractorNode: true,
          extractedItemId: rr.itemId,
        });

        totalPowerConsumptionMW += extPowerCons;
        peakPowerConsumptionMW += extPowerCons;
        totalMachines += instances.length;
        totalPowerShards += extShards;
        continue;
      }
    }

    let extMachineId = `Build_MinerMk${profile.maxMinerMk}_C`;
    let perMachineRate = Math.min(maxBeltCapForExt, minerNormalBase * 2); // Pure node capped by belt Mk

    // Honor explicit purity if user configured a legacy resource limit with purity
    if (rl?.purity && it.form === 'solid') {
      const mult = rl.purity === 'pure' ? 2 : rl.purity === 'impure' ? 0.5 : 1;
      perMachineRate = Math.min(maxBeltCapForExt, minerNormalBase * mult);
    }

    if (rr.itemId === 'Desc_Water_C') {
      extMachineId = 'Build_WaterPump_C';
      perMachineRate = 120;
    } else if (rr.itemId === 'Desc_LiquidOil_C') {
      extMachineId = 'Build_OilPump_C';
      perMachineRate = Math.min(maxPipeCapForExt, 240);
    } else if (rr.itemId === 'Desc_NitrogenGas_C') {
      extMachineId = 'Build_FrackingSmasher_C';
      perMachineRate = Math.min(maxPipeCapForExt, 600);
    } else if (it.form !== 'solid') {
      continue;
    }

    const extMachine = gameData.machines[extMachineId];
    if (!extMachine || perMachineRate <= 0) continue;

    // Allow manual clock override on extractor blocks too!
    const maxClock = profile.allowOverclock ? profile.maxClockPercent : 100;
    const extTargetClock = Math.min(maxClock, Math.max(1, config.clockOverrides[extNodeId] ?? 100));
    const maxCapForExt = it.form === 'solid' ? maxBeltCapForExt : maxPipeCapForExt;
    const effectiveRateAtTargetClock = Math.min(maxCapForExt, perMachineRate * (extTargetClock / 100));

    extractorNodeIdByItem.set(rr.itemId, extNodeId);

    const exactExt = rr.ratePerMin / effectiveRateAtTargetClock;
    const extCount = Math.max(1, Math.ceil(exactExt - 1e-6));

    const extClocks: number[] = [];
    if (config.autoUnderclock) {
      const bal = Number(((rr.ratePerMin / (extCount * perMachineRate)) * 100).toFixed(2));
      for (let i = 0; i < extCount; i++) extClocks.push(Math.min(maxClock, bal));
    } else {
      let remRate = rr.ratePerMin;
      for (let i = 0; i < extCount; i++) {
        const take = Math.min(effectiveRateAtTargetClock, remRate);
        const c = Math.min(maxClock, (take / perMachineRate) * 100);
        extClocks.push(Number(c.toFixed(2)));
        remRate = Math.max(0, remRate - take);
      }
    }

    let extPowerCons = 0;
    let extShards = 0;
    for (const clk of extClocks) {
      extShards += shardsForClock(clk);
      extPowerCons += calculateSingleMachinePower(
        extMachine.powerConsumptionMW,
        extMachine.powerExponent,
        clk,
        0,
        0
      );
    }

    nodes.push({
      recipeId: extNodeId,
      machineId: extMachineId,
      exactMachines: Number(exactExt.toFixed(4)),
      machineCount: extCount,
      machineClocks: extClocks,
      somersloopsPerMachine: 0,
      totalSomersloops: 0,
      powerShardsNeeded: extShards,
      powerConsumptionMW: Number(extPowerCons.toFixed(2)),
      powerProductionMW: 0,
      inputs: [],
      outputs: [{ itemId: rr.itemId, ratePerMin: rr.ratePerMin }],
      isPowerNode: false,
      isExtractorNode: true,
      extractedItemId: rr.itemId,
    });

    totalPowerConsumptionMW += extPowerCons;
    peakPowerConsumptionMW += extPowerCons;
    totalMachines += extCount;
    totalPowerShards += extShards;
  }

  const maxScale = hasMaximize ? val('max_s') : 0;

  const finalOutputs: { itemId: string; ratePerMin: number }[] = [];
  for (const tg of config.targets) {
    if (tg.kind === 'item') {
      const rate = tg.mode === 'exact' ? tg.ratePerMin : Math.max(1, tg.ratePerMin) * maxScale;
      if (rate > 1e-4) {
        const existing = finalOutputs.find((o) => o.itemId === tg.itemId);
        if (existing) existing.ratePerMin = Number((existing.ratePerMin + rate).toFixed(3));
        else finalOutputs.push({ itemId: tg.itemId, ratePerMin: Number(rate.toFixed(3)) });
      }
    }
  }

  const byproducts: { itemId: string; ratePerMin: number }[] = [];
  let awesomeSinkPointsPerMin = 0;
  for (const id of itemIds) {
    const sur = val(surVar.get(id));
    if (sur > 1e-4) {
      byproducts.push({ itemId: id, ratePerMin: Number(sur.toFixed(3)) });
      awesomeSinkPointsPerMin += sur * (gameData.items[id]?.sinkPoints ?? 0);
    }
  }
  for (const fo of finalOutputs) {
    awesomeSinkPointsPerMin += fo.ratePerMin * (gameData.items[fo.itemId]?.sinkPoints ?? 0);
  }

  // 4. Build Flow Edges (allocate supplies -> demands cleanly per item)
  const edges: SolvedEdge[] = [];
  let edgeIdx = 0;
  const maxBeltCap = getBeltCapacity(profile.maxBeltMk);
  const maxPipeCap = getPipeCapacity(profile.maxPipeMk);

  const makeEdge = (from: string, to: string, itemId: string, rate: number): SolvedEdge => {
    const item = gameData.items[itemId];
    const form = item?.form ?? 'solid';
    const isFluid = form !== 'solid';
    const maxCap = isFluid ? maxPipeCap : maxBeltCap;
    const parallelLines = Math.max(1, Math.ceil(rate / maxCap - 1e-6));
    const perLineRate = rate / parallelLines;
    const reqMk = isFluid
      ? getMinRequiredPipeMk(perLineRate, profile.maxPipeMk)
      : getMinRequiredBeltMk(perLineRate, profile.maxBeltMk);
    const chosenCap = isFluid ? getPipeCapacity(reqMk) : getBeltCapacity(reqMk);
    return {
      id: `e_${edgeIdx++}`,
      fromNodeId: from,
      toNodeId: to,
      itemId,
      form,
      ratePerMin: Number(rate.toFixed(3)),
      requiredLogisticsMk: reqMk,
      parallelLines,
      utilization: Number(Math.min(1, perLineRate / chosenCap).toFixed(3)),
    };
  };

  for (const itemId of itemIds) {
    const supplies: { nodeId: string; rem: number }[] = [];
    const demands: { nodeId: string; rem: number }[] = [];

    // Raw supply (only if no Extractor SolvedNode was synthesized for this resource)
    const rawRate = val(rawVar.get(itemId));
    if (rawRate > 1e-4 && !extractorNodeIdByItem.has(itemId)) {
      supplies.push({ nodeId: `RAW:${itemId}`, rem: rawRate });
    }

    // External supply
    const extRate = val(extVar.get(itemId));
    if (extRate > 1e-4) supplies.push({ nodeId: `EXT:${itemId}`, rem: extRate });

    // Produced by nodes (including Extractor nodes!)
    for (const n of nodes) {
      const out = n.outputs.find((o) => o.itemId === itemId);
      if (out && out.ratePerMin > 1e-4) {
        supplies.push({ nodeId: n.recipeId, rem: out.ratePerMin });
      }
      const inp = n.inputs.find((i) => i.itemId === itemId);
      if (inp && inp.ratePerMin > 1e-4) {
        demands.push({ nodeId: n.recipeId, rem: inp.ratePerMin });
      }
    }

    // Final target demand
    const fo = finalOutputs.find((f) => f.itemId === itemId);
    if (fo && fo.ratePerMin > 1e-4) {
      demands.push({ nodeId: `OUT:${itemId}`, rem: fo.ratePerMin });
    }

    // Byproduct sink demand
    const bp = byproducts.find((b) => b.itemId === itemId);
    if (bp && bp.ratePerMin > 1e-4) {
      demands.push({ nodeId: `BYPROD:${itemId}`, rem: bp.ratePerMin });
    }

    // Prefer matching recycled/recipe outputs to consumers before raw/extractor nodes (keeps loops clear)
    supplies.sort((a, b) => {
      const isRawA = a.nodeId.startsWith('RAW:') || a.nodeId.startsWith('EXTNODE:') ? 1 : 0;
      const isRawB = b.nodeId.startsWith('RAW:') || b.nodeId.startsWith('EXTNODE:') ? 1 : 0;
      return isRawA - isRawB;
    });

    let sIdx = 0;
    let dIdx = 0;
    while (sIdx < supplies.length && dIdx < demands.length) {
      const s = supplies[sIdx];
      const d = demands[dIdx];
      const flow = Math.min(s.rem, d.rem);
      if (flow > 1e-4) {
        edges.push(makeEdge(s.nodeId, d.nodeId, itemId, flow));
      }
      s.rem -= flow;
      d.rem -= flow;
      if (s.rem <= 1e-4) sIdx++;
      if (d.rem <= 1e-4) dIdx++;
    }
  }

  // 5. Fluid Pitfall Detector (Sloshing, VIP Junction, Pipe Split, Unconsumed Liquid Byproduct Deadlock!)
  const warnings: FluidWarning[] = [];
  for (const bp of byproducts) {
    const it = gameData.items[bp.itemId];
    if (it && it.form !== 'solid' && bp.ratePerMin > 1e-3) {
      warnings.push({
        severity: 'warn',
        code: 'FLUID_BYPRODUCT_DEADLOCK',
        nodeId: `BYPROD:${bp.itemId}`,
        itemId: bp.itemId,
        message: {
          en: `${it.name.en} (${bp.ratePerMin.toFixed(1)} m³/min) is an unconsumed fluid byproduct! Fluids cannot enter the AWESOME Sink and will deadlock your Refineries — choose an Oil Residue disposal mode (Fuel Power, Petroleum Coke, or Recycle).`,
          'pt-BR': `${it.name['pt-BR']} (${bp.ratePerMin.toFixed(1)} m³/min) é um subproduto líquido parado! Líquidos não entram no AWESOME Sink e travam as Refinarias — escolha um destino de resíduo (Energia a Combustível, Coque de Petróleo ou Loop Total).`,
        },
      });
    }
  }

  const rawFluidSet = new Set(
    rawResources
      .filter((r) => gameData.items[r.itemId]?.form !== 'solid')
      .map((r) => r.itemId)
  );

  for (const n of nodes) {
    if (n.isExtractorNode) continue; // Extractor nodes ARE the fresh water source, not recycled byproducts!
    for (const out of n.outputs) {
      if (rawFluidSet.has(out.itemId) && out.ratePerMin > 1e-3) {
        const itName = gameData.items[out.itemId]?.name;
        warnings.push({
          severity: 'warn',
          code: 'VIP_JUNCTION_NEEDED',
          nodeId: n.recipeId,
          itemId: out.itemId,
          message: {
            en: `${itName?.en} is both extracted and recycled (${out.ratePerMin.toFixed(1)} m³/min). Use a VIP Junction (recycled pipe on bottom, fresh water on top) so the loop never deadlocks!`,
            'pt-BR': `${itName?.['pt-BR']} é extraído e reciclado ao mesmo tempo (${out.ratePerMin.toFixed(1)} m³/min). Use uma VIP Junction (cano reciclado por baixo, água nova por cima) para o loop não travar!`,
          },
        });
      }
    }
  }

  for (const e of edges) {
    if (e.form !== 'solid') {
      if (e.parallelLines > 1) {
        const itName = gameData.items[e.itemId]?.name;
        warnings.push({
          severity: 'info',
          code: 'PIPE_SPLIT_REQUIRED',
          nodeId: e.toNodeId,
          itemId: e.itemId,
          message: {
            en: `${itName?.en} (${e.ratePerMin.toFixed(0)} m³/min) exceeds Pipe Mk.${profile.maxPipeMk} (${maxPipeCap} m³/min) → automatically split into ${e.parallelLines} dedicated pipes.`,
            'pt-BR': `${itName?.['pt-BR']} (${e.ratePerMin.toFixed(0)} m³/min) excede o Cano Mk.${profile.maxPipeMk} (${maxPipeCap} m³/min) → dividido automaticamente em ${e.parallelLines} canos dedicados.`,
          },
        });
      }
      if (e.utilization >= 0.95) {
        const itName = gameData.items[e.itemId]?.name;
        warnings.push({
          severity: 'warn',
          code: 'SLOSHING_RISK',
          nodeId: e.toNodeId,
          itemId: e.itemId,
          message: {
            en: `Pipe carrying ${itName?.en} is at ${Math.round(e.utilization * 100)}% capacity — high sloshing risk in Satisfactory. Loop the manifold ends or pre-fill pipes before starting!`,
            'pt-BR': `Cano de ${itName?.['pt-BR']} está em ${Math.round(e.utilization * 100)}% da capacidade — risco de sloshing no Satisfactory. Feche o manifold em loop ou pré-encha os canos antes de ligar!`,
          },
        });
      }
    }
  }

  const peakSwingMW = Math.max(0, peakPowerConsumptionMW - totalPowerConsumptionMW);
  const recommendedBatteries = peakSwingMW > 25 ? Math.ceil(peakSwingMW / 100) : 0;

  return {
    status: 'optimal',
    nodes,
    edges,
    rawResources,
    finalOutputs,
    byproducts,
    totalPowerConsumptionMW: Number(totalPowerConsumptionMW.toFixed(2)),
    peakPowerConsumptionMW: Number(peakPowerConsumptionMW.toFixed(2)),
    recommendedBatteries,
    totalPowerProductionMW: Number(totalPowerProductionMW.toFixed(2)),
    netPowerMW: Number((totalPowerProductionMW - totalPowerConsumptionMW).toFixed(2)),
    totalMachines,
    totalPowerShards,
    totalSomersloops,
    awesomeSinkPointsPerMin: Math.round(awesomeSinkPointsPerMin),
    warnings,
    solveTimeMs: Number((performance.now() - startMs).toFixed(2)),
  };
}

function emptyResult(solveTimeMs: number): SolveResult {
  return {
    status: 'empty',
    nodes: [],
    edges: [],
    rawResources: [],
    finalOutputs: [],
    byproducts: [],
    totalPowerConsumptionMW: 0,
    peakPowerConsumptionMW: 0,
    recommendedBatteries: 0,
    totalPowerProductionMW: 0,
    netPowerMW: 0,
    totalMachines: 0,
    totalPowerShards: 0,
    totalSomersloops: 0,
    awesomeSinkPointsPerMin: 0,
    warnings: [],
    solveTimeMs,
  };
}

// ============================================================
// Engineering Analyzers (Killer Features)
// ============================================================

export interface NodeExtractionOption {
  purity: 'impure' | 'normal' | 'pure';
  clockPercent: number;
  nodeCount: number;
  shardsTotal: number;
  ratePerNode: number;
  label: string;
}

/** Translates a raw solid ore rate into practical Miner Mk.X node combinations */
export function translateResourceNodes(
  itemId: string,
  ratePerMin: number,
  maxMinerMk: 1 | 2 | 3,
  maxBeltMk: 1 | 2 | 3 | 4 | 5 | 6,
  allowOverclock: boolean
): NodeExtractionOption[] {
  const item = GAME_DATA.items[itemId];
  if (!item || !item.isResource) return [];

  if (itemId === 'Desc_Water_C') {
    const extractors = Math.ceil(ratePerMin / 120 - 1e-6);
    return [
      {
        purity: 'normal',
        clockPercent: Number(((ratePerMin / (extractors * 120)) * 100).toFixed(0)),
        nodeCount: extractors,
        shardsTotal: 0,
        ratePerNode: 120,
        label: `${extractors}× Water Extractor`,
      },
    ];
  }

  if (item.form !== 'solid') return [];

  const baseNormal = getMinerNormalRate(maxMinerMk);
  const beltCap = getBeltCapacity(maxBeltMk);
  const options: NodeExtractionOption[] = [];

  const purities: { purity: 'pure' | 'normal' | 'impure'; mult: number; name: string }[] = [
    { purity: 'pure', mult: 2, name: 'Pure' },
    { purity: 'normal', mult: 1, name: 'Normal' },
    { purity: 'impure', mult: 0.5, name: 'Impure' },
  ];

  for (const p of purities) {
    const rate100 = Math.min(beltCap, baseNormal * p.mult);
    const count100 = Math.ceil(ratePerMin / rate100 - 1e-6);
    options.push({
      purity: p.purity,
      clockPercent: 100,
      nodeCount: count100,
      shardsTotal: 0,
      ratePerNode: rate100,
      label: `${count100}× ${p.name} (Miner Mk.${maxMinerMk} @ 100% = ${rate100}/m)`,
    });

    if (allowOverclock) {
      const rate250 = Math.min(beltCap, baseNormal * p.mult * 2.5);
      if (rate250 > rate100 + 1) {
        const countOC = Math.ceil(ratePerMin / rate250 - 1e-6);
        if (countOC < count100) {
          const neededPerNode = ratePerMin / countOC;
          const reqClock = Math.min(250, Math.ceil((neededPerNode / (baseNormal * p.mult)) * 100));
          const shards = shardsForClock(reqClock) * countOC;
          options.push({
            purity: p.purity,
            clockPercent: reqClock,
            nodeCount: countOC,
            shardsTotal: shards,
            ratePerNode: Math.round(neededPerNode),
            label: `${countOC}× ${p.name} @ ${reqClock}% (${shards} Shards)`,
          });
        }
      }
    }
  }

  return options.slice(0, 4);
}

export interface AlternateWhatIfResult {
  recipeId: string;
  recipeName: { en: string; 'pt-BR': string };
  machineDelta: number; // negative = fewer machines
  powerDeltaMW: number; // negative = less power
  rawOreDelta: number;  // negative = less raw resources
  score: number;
}

/**
 * Tests locked alternate recipes relevant to the current factory's items
 * and returns the top upgrades sorted by overall improvement.
 */
export async function analyzeAlternateWhatIf(
  config: FactoryConfig,
  profile: ProgressionProfile,
  baseline: SolveResult,
  maxCandidates = 12
): Promise<AlternateWhatIfResult[]> {
  if (baseline.status !== 'optimal' || baseline.nodes.length === 0) return [];

  const activeItems = new Set<string>();
  for (const n of baseline.nodes) {
    for (const o of n.outputs) activeItems.add(o.itemId);
  }

  const lockedAlts = Object.values(GAME_DATA.recipes)
    .filter(
      (r) =>
        r.isAlternate &&
        !profile.unlockedAlternates.includes(r.id) &&
        r.tier <= profile.maxTier &&
        (GAME_DATA.machines[r.machineId]?.tier ?? 99) <= profile.maxTier &&
        r.outputs.some((o) => activeItems.has(o.itemId))
    )
    .slice(0, maxCandidates);

  const baseRawTotal = baseline.rawResources
    .filter((r) => r.itemId !== 'Desc_Water_C')
    .reduce((s, r) => s + r.ratePerMin, 0);

  const results: AlternateWhatIfResult[] = [];
  for (const alt of lockedAlts) {
    const testProfile: ProgressionProfile = {
      ...profile,
      unlockedAlternates: [...profile.unlockedAlternates, alt.id],
    };
    const sim = await solveFactory(config, testProfile);
    if (sim.status !== 'optimal') continue;
    // Only include if the solver actually chose this alternate recipe!
    if (!sim.nodes.some((n) => n.recipeId === alt.id)) continue;

    const simRaw = sim.rawResources
      .filter((r) => r.itemId !== 'Desc_Water_C')
      .reduce((s, r) => s + r.ratePerMin, 0);

    const machineDelta = sim.totalMachines - baseline.totalMachines;
    const powerDeltaMW = Number((sim.totalPowerConsumptionMW - baseline.totalPowerConsumptionMW).toFixed(1));
    const rawOreDelta = Number((simRaw - baseRawTotal).toFixed(1));

    const score = -rawOreDelta * 0.5 - machineDelta * 4 - powerDeltaMW * 0.1;
    results.push({
      recipeId: alt.id,
      recipeName: alt.name,
      machineDelta,
      powerDeltaMW,
      rawOreDelta,
      score,
    });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 6);
}

export interface SomersloopRecommendation {
  recipeId: string;
  machineName: { en: string; 'pt-BR': string };
  recipeName: { en: string; 'pt-BR': string };
  loopsToAdd: number;
  machinesSaved: number;
  rawOreSavedPerMin: number;
  powerDeltaMW: number;
}

/** Suggests which factory block gives the biggest savings when placing Somersloops */
export async function analyzeSomersloopImpact(
  config: FactoryConfig,
  profile: ProgressionProfile,
  baseline: SolveResult
): Promise<SomersloopRecommendation[]> {
  if (baseline.status !== 'optimal' || baseline.nodes.length === 0) return [];

  const baseRaw = baseline.rawResources
    .filter((r) => r.itemId !== 'Desc_Water_C')
    .reduce((s, r) => s + r.ratePerMin, 0);

  const candidates = baseline.nodes
    .filter(
      (n) =>
        !n.isPowerNode &&
        !n.isExtractorNode &&
        (GAME_DATA.machines[n.machineId]?.somersloopSlots ?? 0) > 0
    )
    .slice(0, 8);

  const recs: SomersloopRecommendation[] = [];
  for (const node of candidates) {
    const machine = GAME_DATA.machines[node.machineId];
    const recipe = GAME_DATA.recipes[node.recipeId];
    if (!machine || !recipe) continue;

    const simConfig: FactoryConfig = {
      ...config,
      somersloopOverrides: {
        ...config.somersloopOverrides,
        [node.recipeId]: machine.somersloopSlots,
      },
    };
    const simProfile: ProgressionProfile = { ...profile, allowSomersloops: true };
    const sim = await solveFactory(simConfig, simProfile);
    if (sim.status !== 'optimal') continue;

    const simRaw = sim.rawResources
      .filter((r) => r.itemId !== 'Desc_Water_C')
      .reduce((s, r) => s + r.ratePerMin, 0);

    const machinesSaved = baseline.totalMachines - sim.totalMachines;
    const rawOreSavedPerMin = Number((baseRaw - simRaw).toFixed(1));
    if (machinesSaved > 0 || rawOreSavedPerMin > 1) {
      const loopsNeeded =
        (sim.nodes.find((n) => n.recipeId === node.recipeId)?.machineCount ?? 1) *
        machine.somersloopSlots;
      recs.push({
        recipeId: node.recipeId,
        machineName: machine.name,
        recipeName: recipe.name,
        loopsToAdd: loopsNeeded,
        machinesSaved,
        rawOreSavedPerMin,
        powerDeltaMW: Number((sim.totalPowerConsumptionMW - baseline.totalPowerConsumptionMW).toFixed(1)),
      });
    }
  }

  return recs
    .sort((a, b) => b.rawOreSavedPerMin / Math.max(1, b.loopsToAdd) - a.rawOreSavedPerMin / Math.max(1, a.loopsToAdd))
    .slice(0, 4);
}
