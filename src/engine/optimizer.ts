import type { FactoryConfig, GameData, ProgressionProfile, SolveResult } from '../types/game';
import { GAME_DATA } from '../data/gameData';
import { shardsForClock, solveFactory } from './solver';

export interface SomersloopAllocationStep {
  recipeId: string;
  machineId: string;
  loopsPerMachine: number;
  maxSlots: number;
  machinesAffected: number;
  totalLoopsHere: number;
  oreSavedPerMin: number;
  outputGainPerMin: number;
  machinesSaved: number;
  powerDeltaMW: number;
}

export interface SomersloopOptimizationResult {
  baseline: SolveResult;
  optimized: SolveResult;
  recommendedOverrides: Record<string, number>;
  steps: SomersloopAllocationStep[];
  totalLoopsUsed: number;
  oreSavedPerMin: number;
  oreSavedPct: number;
  outputGainPct: number;
  machinesSaved: number;
  powerDeltaMW: number;
}

export interface ShardAllocationStep {
  recipeId: string;
  machineId: string;
  fromMachines: number;
  toMachines: number;
  targetClockPercent: number;
  shardsUsed: number;
  machinesSaved: number;
}

export interface ShardOptimizationResult {
  baseline: SolveResult;
  optimized: SolveResult;
  recommendedClockOverrides: Record<string, number>;
  steps: ShardAllocationStep[];
  totalShardsUsed: number;
  machinesSaved: number;
  powerDeltaMW: number;
}

export interface AlternateSuggestion {
  recipeId: string;
  oreDeltaPerMin: number;
  machinesDelta: number;
  powerDeltaMW: number;
  outputDeltaPerMin: number;
  score: number;
}

function sumRawOre(res: SolveResult): number {
  return res.rawResources
    .filter((r) => r.itemId !== 'Desc_Water_C')
    .reduce((s, r) => s + r.ratePerMin, 0);
}

function sumFinalOutputs(res: SolveResult): number {
  return res.finalOutputs.reduce((s, o) => s + o.ratePerMin, 0);
}

/**
 * Greedily allocates up to `budgetLoops` Somersloops across active production stages
 * using the real HiGHS LP solver to maximize either raw-ore savings (Exact mode)
 * or extra final output (MAX mode) per Somersloop!
 */
export async function optimizeSomersloops(
  config: FactoryConfig,
  profile: ProgressionProfile,
  budgetLoops: number,
  gameData: GameData = GAME_DATA
): Promise<SomersloopOptimizationResult | null> {
  if (config.targets.length === 0 || budgetLoops <= 0) return null;

  const evalProfile: ProgressionProfile = {
    ...profile,
    allowSomersloops: true,
    maxSomersloops: Math.max(profile.maxSomersloops, budgetLoops),
  };

  // Start from clean 0-sloop baseline so recommendation is reproducible
  const baseCfg: FactoryConfig = { ...config, somersloopOverrides: {} };
  const baseline = await solveFactory(baseCfg, evalProfile, gameData);
  if (baseline.status !== 'optimal') return null;

  const isMaxMode = config.targets.some((t) => t.mode === 'maximize');
  let currentOverrides: Record<string, number> = {};
  let currentSol = baseline;
  let remainingLoops = budgetLoops;
  const steps: SomersloopAllocationStep[] = [];

  for (let round = 0; round < 10 && remainingLoops > 0; round++) {
    const candidates = currentSol.nodes.filter((n) => {
      if (n.isPowerNode || n.isExtractorNode) return false;
      const m = gameData.machines[n.machineId];
      if (!m || m.somersloopSlots <= 0) return false;
      const curLoops = currentOverrides[n.recipeId] ?? 0;
      return curLoops < m.somersloopSlots;
    });

    if (candidates.length === 0) break;

    let best: {
      recipeId: string;
      machineId: string;
      nextLoops: number;
      maxSlots: number;
      sol: SolveResult;
      loopsAdded: number;
      score: number;
      oreSaved: number;
      outGain: number;
      machSaved: number;
      mwDelta: number;
    } | null = null;

    const curOre = sumRawOre(currentSol);
    const curOut = sumFinalOutputs(currentSol);

    for (const node of candidates) {
      const m = gameData.machines[node.machineId];
      const maxSlots = m.somersloopSlots;
      const prevLoops = currentOverrides[node.recipeId] ?? 0;

      // Test filling all slots first (best multiplier), or partial slots if budget is tight
      const tryLoopCounts = Array.from(
        new Set([maxSlots, Math.min(maxSlots, prevLoops + 1)].filter((c) => c > prevLoops))
      );

      for (const nextLoops of tryLoopCounts) {
        const testOverrides = { ...currentOverrides, [node.recipeId]: nextLoops };
        const testSol = await solveFactory(
          { ...baseCfg, somersloopOverrides: testOverrides },
          evalProfile,
          gameData
        );
        if (testSol.status !== 'optimal') continue;

        const loopsAdded = testSol.totalSomersloops - currentSol.totalSomersloops;
        if (loopsAdded <= 0 || loopsAdded > remainingLoops) continue;

        const oreSaved = curOre - sumRawOre(testSol);
        const outGain = sumFinalOutputs(testSol) - curOut;
        const machSaved = currentSol.totalMachines - testSol.totalMachines;
        const mwDelta = testSol.totalPowerConsumptionMW - currentSol.totalPowerConsumptionMW;

        const primaryGain = isMaxMode ? outGain * 10 + oreSaved * 0.2 : oreSaved * 2 + machSaved * 4;
        if (primaryGain <= 1e-4) continue;

        const score = primaryGain / loopsAdded;
        if (!best || score > best.score) {
          best = {
            recipeId: node.recipeId,
            machineId: node.machineId,
            nextLoops,
            maxSlots,
            sol: testSol,
            loopsAdded,
            score,
            oreSaved,
            outGain,
            machSaved,
            mwDelta,
          };
        }
      }
    }

    if (!best) break;

    currentOverrides = { ...currentOverrides, [best.recipeId]: best.nextLoops };
    currentSol = best.sol;
    remainingLoops = Math.max(0, budgetLoops - currentSol.totalSomersloops);

    const updatedNode = currentSol.nodes.find((n) => n.recipeId === best.recipeId);
    steps.push({
      recipeId: best.recipeId,
      machineId: best.machineId,
      loopsPerMachine: best.nextLoops,
      maxSlots: best.maxSlots,
      machinesAffected: updatedNode?.machineCount ?? 1,
      totalLoopsHere: updatedNode?.totalSomersloops ?? best.loopsAdded,
      oreSavedPerMin: Number(best.oreSaved.toFixed(2)),
      outputGainPerMin: Number(best.outGain.toFixed(2)),
      machinesSaved: best.machSaved,
      powerDeltaMW: Number(best.mwDelta.toFixed(1)),
    });
  }

  const baseOre = sumRawOre(baseline);
  const optOre = sumRawOre(currentSol);
  const baseOut = sumFinalOutputs(baseline);
  const optOut = sumFinalOutputs(currentSol);

  return {
    baseline,
    optimized: currentSol,
    recommendedOverrides: currentOverrides,
    steps,
    totalLoopsUsed: currentSol.totalSomersloops,
    oreSavedPerMin: Number((baseOre - optOre).toFixed(2)),
    oreSavedPct: baseOre > 0 ? Number((((baseOre - optOre) / baseOre) * 100).toFixed(1)) : 0,
    outputGainPct: baseOut > 0 ? Number((((optOut - baseOut) / baseOut) * 100).toFixed(1)) : 0,
    machinesSaved: baseline.totalMachines - currentSol.totalMachines,
    powerDeltaMW: Number(
      (currentSol.totalPowerConsumptionMW - baseline.totalPowerConsumptionMW).toFixed(1)
    ),
  };
}

/**
 * Allocates up to `budgetShards` Power Shards across production stages to eliminate
 * the maximum number of physical machines per shard spent (e.g. turning 2× Assemblers @ 62.5%
 * into 1× Assembler @ 125% for just 1 Power Shard!).
 */
export async function optimizePowerShards(
  config: FactoryConfig,
  profile: ProgressionProfile,
  budgetShards: number,
  gameData: GameData = GAME_DATA
): Promise<ShardOptimizationResult | null> {
  if (config.targets.length === 0 || budgetShards <= 0) return null;

  const evalProfile: ProgressionProfile = {
    ...profile,
    allowOverclock: true,
    maxClockPercent: Math.max(profile.maxClockPercent, 250),
  };

  const baseCfg: FactoryConfig = { ...config, clockOverrides: {} };
  const baseline = await solveFactory(baseCfg, evalProfile, gameData);
  if (baseline.status !== 'optimal') return null;

  interface Candidate {
    recipeId: string;
    machineId: string;
    fromMachines: number;
    toMachines: number;
    targetClockPercent: number;
    shardsUsed: number;
    machinesSaved: number;
    roi: number;
  }

  const candidates: Candidate[] = [];
  for (const node of baseline.nodes) {
    if (node.isExtractorNode || node.isPowerNode) continue;
    if (node.machineCount <= 1) continue;

    // exactMachines at 100% clock
    const exact100 = node.exactMachines;
    let bestForNode: Candidate | null = null;

    for (const targetClock of [150, 200, 250]) {
      if (targetClock > evalProfile.maxClockPercent) continue;
      const toMachines = Math.max(1, Math.ceil(exact100 / (targetClock / 100) - 1e-6));
      const machinesSaved = node.machineCount - toMachines;
      if (machinesSaved <= 0) continue;

      const balancedClock = (exact100 / toMachines) * 100;
      const shardsPerM = shardsForClock(balancedClock);
      const shardsUsed = shardsPerM * toMachines;
      if (shardsUsed <= 0) continue;

      const roi = machinesSaved / shardsUsed;
      if (!bestForNode || roi > bestForNode.roi || (roi === bestForNode.roi && machinesSaved > bestForNode.machinesSaved)) {
        bestForNode = {
          recipeId: node.recipeId,
          machineId: node.machineId,
          fromMachines: node.machineCount,
          toMachines,
          targetClockPercent: targetClock,
          shardsUsed,
          machinesSaved,
          roi,
        };
      }
    }

    if (bestForNode) candidates.push(bestForNode);
  }

  candidates.sort((a, b) => b.roi - a.roi || b.machinesSaved - a.machinesSaved);

  const recommendedClockOverrides: Record<string, number> = {};
  const steps: ShardAllocationStep[] = [];
  let remShards = budgetShards;

  for (const cand of candidates) {
    if (cand.shardsUsed > remShards) continue;
    recommendedClockOverrides[cand.recipeId] = cand.targetClockPercent;
    steps.push({
      recipeId: cand.recipeId,
      machineId: cand.machineId,
      fromMachines: cand.fromMachines,
      toMachines: cand.toMachines,
      targetClockPercent: cand.targetClockPercent,
      shardsUsed: cand.shardsUsed,
      machinesSaved: cand.machinesSaved,
    });
    remShards -= cand.shardsUsed;
  }

  const optimized = await solveFactory(
    { ...baseCfg, clockOverrides: recommendedClockOverrides },
    evalProfile,
    gameData
  );
  if (optimized.status !== 'optimal') return null;

  return {
    baseline,
    optimized,
    recommendedClockOverrides,
    steps,
    totalShardsUsed: budgetShards - remShards,
    machinesSaved: baseline.totalMachines - optimized.totalMachines,
    powerDeltaMW: Number(
      (optimized.totalPowerConsumptionMW - baseline.totalPowerConsumptionMW).toFixed(1)
    ),
  };
}

/**
 * Evaluates locked alternate recipes at <= profile.maxTier that produce items used
 * in the active factory and ranks the top improvements!
 */
export async function findTopAlternateRecipes(
  config: FactoryConfig,
  profile: ProgressionProfile,
  limit = 5,
  gameData: GameData = GAME_DATA
): Promise<AlternateSuggestion[]> {
  if (config.targets.length === 0) return [];
  const baseline = await solveFactory(config, profile, gameData);
  if (baseline.status !== 'optimal') return [];

  const activeItems = new Set<string>();
  for (const n of baseline.nodes) {
    for (const o of n.outputs) activeItems.add(o.itemId);
    for (const i of n.inputs) activeItems.add(i.itemId);
  }

  const lockedAlts = Object.values(gameData.recipes).filter(
    (r) =>
      r.isAlternate &&
      !r.isPowerRecipe &&
      r.tier <= profile.maxTier &&
      !profile.unlockedAlternates.includes(r.id) &&
      (gameData.machines[r.machineId]?.tier ?? 99) <= profile.maxTier &&
      r.outputs.some((o) => activeItems.has(o.itemId))
  );

  const baseOre = sumRawOre(baseline);
  const baseOut = sumFinalOutputs(baseline);
  const isMaxMode = config.targets.some((t) => t.mode === 'maximize');
  const results: AlternateSuggestion[] = [];

  for (const alt of lockedAlts) {
    const testProfile: ProgressionProfile = {
      ...profile,
      unlockedAlternates: [...profile.unlockedAlternates, alt.id],
    };
    const sol = await solveFactory(config, testProfile, gameData);
    if (sol.status !== 'optimal') continue;
    // Only include if the solver actually chose to use this alternate!
    if (!sol.nodes.some((n) => n.recipeId === alt.id)) continue;

    const oreDelta = sumRawOre(sol) - baseOre;
    const machDelta = sol.totalMachines - baseline.totalMachines;
    const mwDelta = sol.totalPowerConsumptionMW - baseline.totalPowerConsumptionMW;
    const outDelta = sumFinalOutputs(sol) - baseOut;

    const score = isMaxMode
      ? outDelta * 12 - oreDelta * 0.5 - machDelta * 2
      : -oreDelta * 2 - machDelta * 3 - mwDelta * 0.1;

    if (score > 0.2) {
      results.push({
        recipeId: alt.id,
        oreDeltaPerMin: Number(oreDelta.toFixed(1)),
        machinesDelta: machDelta,
        powerDeltaMW: Number(mwDelta.toFixed(1)),
        outputDeltaPerMin: Number(outDelta.toFixed(2)),
        score,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
