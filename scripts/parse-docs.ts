/**
 * Official Satisfactory 1.0/1.1 Docs.json parser -> src/data/game-data.json
 * Reads both en-US.json and pt-BR.json so FicsitFlow has native bilingual support
 * with 100% accurate game recipes, machines, power generators, belts, pipes, and BOM costs.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  BuildCostItem,
  BuildingDimensions,
  GameData,
  GameItem,
  GameMachine,
  GameRecipe,
  ItemForm,
  LogisticsTier,
  MinerTier,
  RecipeAmount,
} from '../src/types/game.ts';

const DEFAULT_DOCS_DIR =
  'C:/Program Files (x86)/Steam/steamapps/common/Satisfactory/CommunityResources/Docs';

const DOCS_DIR = process.env.SATISFACTORY_DOCS_DIR || DEFAULT_DOCS_DIR;
const OUT_FILE = path.resolve(process.cwd(), 'src/data/game-data.json');

interface RawGroup {
  NativeClass: string;
  Classes: Record<string, any>[];
}

function readDocsJson(filePath: string): RawGroup[] {
  const buf = fs.readFileSync(filePath);
  const text =
    buf[0] === 0xff && buf[1] === 0xfe
      ? buf.subarray(2).toString('utf16le')
      : buf.toString('utf8').replace(/^\uFEFF/, '');
  return JSON.parse(text);
}

function getClasses(groups: RawGroup[], suffix: string): Record<string, any>[] {
  const found = groups.find((g) => g.NativeClass.includes(`.${suffix}'`));
  return found ? found.Classes : [];
}

function parseStackSize(raw: string | undefined): number {
  switch (raw) {
    case 'SS_ONE':
      return 1;
    case 'SS_SMALL':
      return 50;
    case 'SS_MEDIUM':
      return 100;
    case 'SS_BIG':
      return 200;
    case 'SS_HUGE':
      return 500;
    default:
      return 0;
  }
}

function parseForm(raw: string | undefined): ItemForm {
  if (raw === 'RF_LIQUID') return 'liquid';
  if (raw === 'RF_GAS') return 'gas';
  return 'solid';
}

function parseFluidColor(raw: string | undefined, form: ItemForm, id: string): string {
  // Known crisp industrial palette overrides for key resources/fluids
  const palette: Record<string, string> = {
    Desc_Water_C: '#38bdf8',
    Desc_LiquidOil_C: '#64748b',
    Desc_HeavyOilResidue_C: '#a855f7',
    Desc_LiquidFuel_C: '#f59e0b',
    Desc_LiquidTurboFuel_C: '#ef4444',
    Desc_RocketFuel_C: '#f97316',
    Desc_IonizedFuel_C: '#22d3ee',
    Desc_LiquidBiofuel_C: '#84cc16',
    Desc_AluminaSolution_C: '#cbd5e1',
    Desc_SulfuricAcid_C: '#eab308',
    Desc_NitricAcid_C: '#facc15',
    Desc_NitrogenGas_C: '#94a3b8',
    Desc_DissolvedSilica_C: '#e2e8f0',
    Desc_DarkEnergy_C: '#c084fc',
    Desc_ExcitedPhotonicMatter_C: '#38bdf8',
    Desc_Coal_C: '#94a3b8',
    Desc_OreIron_C: '#d97706',
    Desc_OreCopper_C: '#ea580c',
    Desc_Stone_C: '#d6d3d1',
    Desc_OreGold_C: '#eab308',
    Desc_Sulfur_C: '#facc15',
    Desc_RawQuartz_C: '#f472b6',
    Desc_OreBauxite_C: '#fb7185',
    Desc_OreUranium_C: '#4ade80',
    Desc_SAM_C: '#a855f7',
  };
  if (palette[id]) return palette[id];

  if (raw && (form === 'liquid' || form === 'gas')) {
    const r = Number(raw.match(/R=(\d+)/)?.[1] ?? 120);
    const g = Number(raw.match(/G=(\d+)/)?.[1] ?? 180);
    const b = Number(raw.match(/B=(\d+)/)?.[1] ?? 240);
    if (r + g + b > 40) {
      return `#${[r, g, b].map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('')}`;
    }
  }
  // Deterministic accent color from item id hash
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  const hues = ['#f59e0b', '#38bdf8', '#fb923c', '#34d399', '#a78bfa', '#f472b6', '#2dd4bf', '#eab308'];
  return hues[Math.abs(hash) % hues.length];
}

function parseItemAmounts(raw: string | undefined): { itemId: string; rawAmount: number }[] {
  if (!raw) return [];
  const results: { itemId: string; rawAmount: number }[] = [];
  const regex = /ItemClass="[^"]*\.([^.'"]+)'?",Amount=(\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    results.push({ itemId: match[1], rawAmount: Number(match[2]) });
  }
  return results;
}

function parseProducedIn(raw: string | undefined): string[] {
  if (!raw) return [];
  const matches = [...raw.matchAll(/\.([A-Za-z0-9_]+)"/g)];
  return matches.map((m) => m[1]);
}

function parseUnlockRecipes(raw: string | undefined): string[] {
  if (!raw) return [];
  const matches = [...raw.matchAll(/\.([A-Za-z0-9_]+)'/g)];
  return matches.map((m) => m[1]);
}

// Verified physical dimensions (in meters) & port counts for Satisfactory 1.0/1.1 buildings
const BUILDING_DIMENSIONS: Record<string, BuildingDimensions> = {
  Build_SmelterMk1_C: { width: 6, length: 9, height: 9, solidInputs: 1, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_FoundryMk1_C: { width: 10, length: 9, height: 9, solidInputs: 2, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_ConstructorMk1_C: { width: 8, length: 10, height: 8, solidInputs: 1, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_AssemblerMk1_C: { width: 10, length: 15, height: 11, solidInputs: 2, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_ManufacturerMk1_C: { width: 18, length: 20, height: 12, solidInputs: 4, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_Packager_C: { width: 8, length: 8, height: 12, solidInputs: 1, fluidInputs: 1, solidOutputs: 1, fluidOutputs: 1 },
  Build_OilRefinery_C: { width: 10, length: 20, height: 31, solidInputs: 1, fluidInputs: 1, solidOutputs: 1, fluidOutputs: 1 },
  Build_Blender_C: { width: 18, length: 16, height: 15, solidInputs: 2, fluidInputs: 2, solidOutputs: 1, fluidOutputs: 1 },
  Build_HadronCollider_C: { width: 24, length: 38, height: 32, solidInputs: 2, fluidInputs: 1, solidOutputs: 1, fluidOutputs: 1 },
  Build_Converter_C: { width: 16, length: 16, height: 16, solidInputs: 2, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 1 },
  Build_QuantumEncoder_C: { width: 22, length: 50, height: 18, solidInputs: 3, fluidInputs: 1, solidOutputs: 1, fluidOutputs: 1 },
  Build_GeneratorBiomass_Automated_C: { width: 8, length: 8, height: 7, solidInputs: 1, fluidInputs: 0, solidOutputs: 0, fluidOutputs: 0 },
  Build_GeneratorCoal_C: { width: 10, length: 26, height: 36, solidInputs: 1, fluidInputs: 1, solidOutputs: 0, fluidOutputs: 0 },
  Build_GeneratorFuel_C: { width: 20, length: 20, height: 27, solidInputs: 0, fluidInputs: 1, solidOutputs: 0, fluidOutputs: 0 },
  Build_GeneratorNuclear_C: { width: 38, length: 43, height: 49, solidInputs: 1, fluidInputs: 1, solidOutputs: 1, fluidOutputs: 0 },
  Build_MinerMk1_C: { width: 6, length: 14, height: 18, solidInputs: 0, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_MinerMk2_C: { width: 6, length: 14, height: 18, solidInputs: 0, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_MinerMk3_C: { width: 6, length: 14, height: 18, solidInputs: 0, fluidInputs: 0, solidOutputs: 1, fluidOutputs: 0 },
  Build_OilPump_C: { width: 12, length: 20, height: 20, solidInputs: 0, fluidInputs: 0, solidOutputs: 0, fluidOutputs: 1 },
  Build_WaterPump_C: { width: 20, length: 20, height: 26, solidInputs: 0, fluidInputs: 0, solidOutputs: 0, fluidOutputs: 1 },
  Build_FrackingSmasher_C: { width: 20, length: 20, height: 24, solidInputs: 0, fluidInputs: 0, solidOutputs: 0, fluidOutputs: 1 },
};

// Verified Satisfactory 1.0/1.1 Somersloop slot counts (fallback when Docs.json inherits from C++ base)
const SOMERSLOOP_SLOT_FALLBACK: Record<string, number> = {
  Build_SmelterMk1_C: 1,
  Build_ConstructorMk1_C: 1,
  Build_FoundryMk1_C: 2,
  Build_AssemblerMk1_C: 2,
  Build_OilRefinery_C: 2,
  Build_Converter_C: 2,
  Build_ManufacturerMk1_C: 4,
  Build_Blender_C: 4,
  Build_HadronCollider_C: 4,
  Build_QuantumEncoder_C: 4,
};

function tierToPhase(tier: number): number {
  if (tier <= 2) return 1;
  if (tier <= 4) return 2;
  if (tier <= 6) return 3;
  if (tier <= 8) return 4;
  return 5;
}

function buildGameData(): GameData {
  const enGroups = readDocsJson(path.join(DOCS_DIR, 'en-US.json'));
  const ptPath = path.join(DOCS_DIR, 'pt-BR.json');
  const ptGroups = fs.existsSync(ptPath) ? readDocsJson(ptPath) : enGroups;

  // Map ClassName -> PT-BR display name across all groups
  const ptNames = new Map<string, string>();
  for (const g of ptGroups) {
    for (const c of g.Classes) {
      if (c.ClassName && c.mDisplayName) {
        ptNames.set(c.ClassName, c.mDisplayName);
      }
    }
  }
  const loc = (id: string, enFallback: string) => ({
    en: enFallback || id,
    'pt-BR': ptNames.get(id) || enFallback || id,
  });

  // 1. Parse Schematics first to map recipeId -> tier & alternate flag
  const schematics = getClasses(enGroups, 'FGSchematic');
  const recipeTier = new Map<string, number>();
  const alternateRecipeIds = new Set<string>();
  const buildingTier = new Map<string, number>();

  for (const s of schematics) {
    const tier = Number(s.mTechTier ?? 0);
    const isAlt = s.mType === 'EST_Alternate';
    const isMam = s.mType === 'EST_MAM';
    const effectiveTier = isMam && tier === 0 ? 2 : Math.max(0, Math.min(9, tier));

    for (const u of s.mUnlocks || []) {
      const unlockedRecipes = parseUnlockRecipes(u.mRecipes);
      for (const rId of unlockedRecipes) {
        if (isAlt) {
          alternateRecipeIds.add(rId);
        }
        const prev = recipeTier.get(rId);
        if (prev === undefined || effectiveTier < prev) {
          recipeTier.set(rId, effectiveTier);
        }
      }
    }
  }

  // 2. Parse Items & Resources across all item descriptor classes
  const itemClasses: Record<string, any>[] = [
    ...getClasses(enGroups, 'FGResourceDescriptor').map((c) => ({ ...c, _isResource: true })),
    ...getClasses(enGroups, 'FGItemDescriptor').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGItemDescriptorBiomass').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGItemDescriptorNuclearFuel').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGItemDescriptorPowerBoosterFuel').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGPowerShardDescriptor').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGAmmoTypeProjectile').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGAmmoTypeSpreadshot').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGAmmoTypeInstantHit').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGEquipmentDescriptor').map((c) => ({ ...c, _isResource: false })),
    ...getClasses(enGroups, 'FGConsumableDescriptor').map((c) => ({ ...c, _isResource: false })),
  ];

  const RESOURCE_UNLOCK_TIERS: Record<string, number> = {
    Desc_OreIron_C: 0,
    Desc_OreCopper_C: 0,
    Desc_Stone_C: 0,
    Desc_OreGold_C: 2,
    Desc_RawQuartz_C: 2,
    Desc_Sulfur_C: 2,
    Desc_SAM_C: 2,
    Desc_Coal_C: 3,
    Desc_Water_C: 3,
    Desc_LiquidOil_C: 5,
    Desc_OreBauxite_C: 7,
    Desc_NitrogenGas_C: 8,
    Desc_OreUranium_C: 8,
  };

  const items: Record<string, GameItem> = {};
  for (const c of itemClasses) {
    const id: string = c.ClassName;
    if (!id || !c.mDisplayName) continue;
    const form = parseForm(c.mForm);
    const rawEnergy = Number(c.mEnergyValue ?? 0);
    // In Docs.json, fluid energy is in MJ/liter -> multiply by 1000 for MJ/m³
    const energyValue = form === 'solid' ? rawEnergy : rawEnergy * 1000;
    const isResource = Boolean(c._isResource);
    items[id] = {
      id,
      name: loc(id, c.mDisplayName),
      form,
      stackSize: parseStackSize(c.mStackSize),
      sinkPoints: Number(c.mResourceSinkPoints ?? 0),
      energyValue,
      isResource,
      color: parseFluidColor(c.mFluidColor, form, id),
      tier: isResource ? (RESOURCE_UNLOCK_TIERS[id] ?? 0) : -1,
    };
  }

  // 3. Parse Building Build Costs from FGRecipe (building recipes produce Desc_<Building>)
  const allRecipesRaw = getClasses(enGroups, 'FGRecipe');
  const buildCostsByDesc = new Map<string, BuildCostItem[]>();
  for (const r of allRecipesRaw) {
    const producedIn = parseProducedIn(r.mProducedIn);
    if (!producedIn.includes('BP_BuildGun_C')) continue;
    const prods = parseItemAmounts(r.mProduct);
    const ings = parseItemAmounts(r.mIngredients);
    if (prods.length === 1 && ings.length > 0) {
      const descId = prods[0].itemId;
      buildCostsByDesc.set(
        descId,
        ings.map((i) => ({ itemId: i.itemId, amount: i.rawAmount }))
      );
      const t = recipeTier.get(r.ClassName);
      if (t !== undefined) {
        buildingTier.set(descId.replace(/^Desc_/, 'Build_'), t);
      }
    }
  }

  const getBuildCost = (buildClassName: string): BuildCostItem[] => {
    const descId = buildClassName.replace(/^Build_/, 'Desc_');
    return buildCostsByDesc.get(descId) ?? [];
  };

  // 4. Parse Production Machines, Variable Power Machines, Generators & Extractors
  const machines: Record<string, GameMachine> = {};
  const addMachine = (
    c: Record<string, any>,
    category: GameMachine['category']
  ) => {
    const id: string = c.ClassName;
    if (!id || !BUILDING_DIMENSIONS[id]) return;
    const powerConsumptionMW =
      category === 'variable_power'
        ? (Number(c.mEstimatedMininumPowerConsumption ?? 0) +
            Number(c.mEstimatedMaximumPowerConsumption ?? 0)) /
          2
        : Number(c.mPowerConsumption ?? 0);
    const powerProductionMW = Number(c.mPowerProduction ?? 0);
    machines[id] = {
      id,
      name: loc(id, c.mDisplayName),
      category,
      powerConsumptionMW,
      powerProductionMW,
      powerExponent: Number(c.mPowerConsumptionExponent ?? 1.321928),
      somersloopSlots: Math.max(
        Number(c.mProductionShardSlotSize ?? 0),
        SOMERSLOOP_SLOT_FALLBACK[id] ?? 0
      ),
      tier: buildingTier.get(id) ?? 0,
      dimensions: BUILDING_DIMENSIONS[id],
      buildCost: getBuildCost(id),
    };
  };

  for (const c of getClasses(enGroups, 'FGBuildableManufacturer')) addMachine(c, 'manufacturer');
  for (const c of getClasses(enGroups, 'FGBuildableManufacturerVariablePower'))
    addMachine(c, 'variable_power');
  for (const c of [
    ...getClasses(enGroups, 'FGBuildableGeneratorFuel'),
    ...getClasses(enGroups, 'FGBuildableGeneratorNuclear'),
  ])
    addMachine(c, 'generator');
  for (const c of [
    ...getClasses(enGroups, 'FGBuildableResourceExtractor'),
    ...getClasses(enGroups, 'FGBuildableWaterPump'),
    ...getClasses(enGroups, 'FGBuildableFrackingActivator'),
  ])
    addMachine(c, 'extractor');

  // 5. Parse Manufacturing Recipes (only automated factory machines, exclude FICSMAS/seasonal)
  const recipes: Record<string, GameRecipe> = {};
  const validMachineIds = new Set(
    Object.values(machines)
      .filter((m) => m.category === 'manufacturer' || m.category === 'variable_power')
      .map((m) => m.id)
  );

  for (const r of allRecipesRaw) {
    const id: string = r.ClassName;
    if (!id || !r.mDisplayName) continue;
    // Skip seasonal FICSMAS / event recipes
    if (r.mRelevantEvents && r.mRelevantEvents.trim() !== '') continue;
    if (id.includes('XMass') || id.includes('Fireworks')) continue;

    const producedIn = parseProducedIn(r.mProducedIn);
    const machineId = producedIn.find((m) => validMachineIds.has(m));
    if (!machineId) continue;

    const duration = Number(r.mManufactoringDuration ?? 0);
    if (duration <= 0) continue;

    const toAmounts = (raw: string): RecipeAmount[] =>
      parseItemAmounts(raw)
        .filter((a) => items[a.itemId])
        .map((a) => {
          const item = items[a.itemId];
          const amount = item.form === 'solid' ? a.rawAmount : a.rawAmount / 1000;
          return {
            itemId: a.itemId,
            amount,
            perMinute: Number(((amount * 60) / duration).toFixed(4)),
          };
        });

    const inputs = toAmounts(r.mIngredients);
    const outputs = toAmounts(r.mProduct);
    if (inputs.length === 0 || outputs.length === 0) continue;

    const isAlternate =
      alternateRecipeIds.has(id) ||
      id.includes('Alternate') ||
      (r.mDisplayName as string).startsWith('Alternate:');

    const machineTierVal = machines[machineId]?.tier ?? 0;
    const tier = Math.max(recipeTier.get(id) ?? machineTierVal, machineTierVal);

    const varConst = Number(r.mVariablePowerConsumptionConstant ?? 0);
    const varFactor = Number(r.mVariablePowerConsumptionFactor ?? 0);
    const hasVarPower = machines[machineId]?.category === 'variable_power' && (varConst > 0 || varFactor > 0);

    // Clean display name (strip leading "Alternate: " for cleaner badges)
    const cleanEn = (r.mDisplayName as string).replace(/^Alternate:\s*/i, '');
    const cleanPt = (ptNames.get(id) || cleanEn).replace(/^Alternativa:\s*/i, '').replace(/^Alternate:\s*/i, '');

    const fullNameMatch = typeof r.FullName === 'string' ? r.FullName.match(/(\/Game\/[^\s]+)/) : null;
    recipes[id] = {
      id,
      assetPath: fullNameMatch ? fullNameMatch[1] : undefined,
      name: { en: cleanEn, 'pt-BR': cleanPt },
      machineId,
      duration,
      isAlternate,
      isPowerRecipe: false,
      tier,
      phase: tierToPhase(tier),
      inputs,
      outputs,
      ...(hasVarPower
        ? {
            variablePowerMinMW: varConst,
            variablePowerMaxMW: varConst + varFactor,
          }
        : {}),
    };

    // Propagate minimum unlock tier to output items (ignoring alternates and raw resources)
    if (!isAlternate) {
      for (const out of outputs) {
        const it = items[out.itemId];
        if (it && !it.isResource && (it.tier < 0 || tier < it.tier)) {
          it.tier = tier;
        }
      }
    }
  }

  // Default any remaining unset item tiers to 0
  for (const it of Object.values(items)) {
    if (it.tier < 0) it.tier = 0;
  }

  // 6. Synthesize First-Class Power Generation Recipes (Coal, Fuel, Nuclear)
  const rawGenerators = [
    ...getClasses(enGroups, 'FGBuildableGeneratorFuel'),
    ...getClasses(enGroups, 'FGBuildableGeneratorNuclear'),
  ];
  for (const g of rawGenerators) {
    const machineId: string = g.ClassName;
    if (!machines[machineId]) continue;
    // Skip Biomass Burner from automated power recipes unless manually desired, focus on automated generators
    if (machineId === 'Build_GeneratorBiomass_Automated_C') continue;

    const mw = Number(g.mPowerProduction ?? 0);
    const suppRatio = Number(g.mSupplementalToPowerRatio ?? 0);
    const reqSupp = g.mRequiresSupplementalResource === 'True';
    const fuels: any[] = g.mFuel || [];

    for (const f of fuels) {
      const fuelId: string = f.mFuelClass;
      const fuelItem = items[fuelId];
      if (!fuelItem || fuelItem.energyValue <= 0) continue;

      const fuelPerMin = Number(((mw / fuelItem.energyValue) * 60).toFixed(4));
      const inputs: RecipeAmount[] = [
        { itemId: fuelId, amount: fuelPerMin, perMinute: fuelPerMin },
      ];

      if (reqSupp && f.mSupplementalResourceClass && items[f.mSupplementalResourceClass]) {
        // mSupplementalToPowerRatio is L/s per MW -> * mw / 1000 * 60 = m³/min
        const waterPerMin = Number(((mw * suppRatio * 60) / 1000).toFixed(4));
        inputs.push({
          itemId: f.mSupplementalResourceClass,
          amount: waterPerMin,
          perMinute: waterPerMin,
        });
      }

      const outputs: RecipeAmount[] = [];
      if (f.mByproduct && items[f.mByproduct] && Number(f.mByproductAmount) > 0) {
        // Nuclear waste byproduct is per fuel item consumed
        const byproductPerMin = Number((fuelPerMin * Number(f.mByproductAmount)).toFixed(4));
        outputs.push({
          itemId: f.mByproduct,
          amount: byproductPerMin,
          perMinute: byproductPerMin,
        });
      }

      const recipeId = `Power_${machineId}_${fuelId}`;
      const tier = Math.max(machines[machineId].tier, fuelItem.tier);
      recipes[recipeId] = {
        id: recipeId,
        name: {
          en: `${machines[machineId].name.en} (${fuelItem.name.en})`,
          'pt-BR': `${machines[machineId].name['pt-BR']} (${fuelItem.name['pt-BR']})`,
        },
        machineId,
        duration: 60,
        isAlternate: false,
        isPowerRecipe: true,
        tier,
        phase: tierToPhase(tier),
        inputs,
        outputs,
        powerGeneratedMW: mw,
      };
    }
  }

  // 7. Parse Belts, Pipes & Miners
  const beltTiersMap: Record<number, number> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9 };
  const belts: LogisticsTier[] = getClasses(enGroups, 'FGBuildableConveyorBelt')
    .map((b) => {
      const mk = Number(b.ClassName.match(/Mk(\d)/)?.[1] ?? 1);
      return {
        id: b.ClassName,
        mk,
        name: loc(b.ClassName, b.mDisplayName),
        capacity: Math.round(Number(b.mSpeed) / 2),
        tier: beltTiersMap[mk] ?? 0,
        buildCost: getBuildCost(b.ClassName),
      };
    })
    .sort((a, b) => a.mk - b.mk);

  const pipes: LogisticsTier[] = getClasses(enGroups, 'FGBuildablePipeline')
    .filter((p) => !p.ClassName.includes('NoIndicator'))
    .map((p) => {
      const mk = p.ClassName.includes('MK2') ? 2 : 1;
      return {
        id: p.ClassName,
        mk,
        name: loc(p.ClassName, p.mDisplayName),
        capacity: Math.round(Number(p.mFlowLimit) * 60),
        tier: mk === 1 ? 3 : 6,
        buildCost: getBuildCost(p.ClassName),
      };
    })
    .sort((a, b) => a.mk - b.mk);

  const minerTiersMap: Record<number, number> = { 1: 0, 2: 4, 3: 8 };
  const miners: MinerTier[] = getClasses(enGroups, 'FGBuildableResourceExtractor')
    .filter((e) => e.ClassName.startsWith('Build_MinerMk'))
    .map((e) => {
      const mk = Number(e.ClassName.match(/Mk(\d)/)?.[1] ?? 1);
      const baseRateNormal = Math.round((Number(e.mItemsPerCycle) / Number(e.mExtractCycleTime)) * 60);
      return {
        id: e.ClassName,
        mk,
        name: loc(e.ClassName, e.mDisplayName),
        baseRateNormal,
        powerMW: Number(e.mPowerConsumption ?? 5),
        tier: minerTiersMap[mk] ?? 0,
        buildCost: getBuildCost(e.ClassName),
      };
    })
    .sort((a, b) => a.mk - b.mk);

  // Filter items down to those actually referenced by recipes, build costs, or raw resources
  const referencedItemIds = new Set<string>();
  for (const it of Object.values(items)) {
    if (it.isResource) referencedItemIds.add(it.id);
  }
  for (const r of Object.values(recipes)) {
    for (const i of r.inputs) referencedItemIds.add(i.itemId);
    for (const o of r.outputs) referencedItemIds.add(o.itemId);
  }
  for (const m of Object.values(machines)) {
    for (const c of m.buildCost) referencedItemIds.add(c.itemId);
  }
  for (const b of [...belts, ...pipes, ...miners]) {
    for (const c of b.buildCost) referencedItemIds.add(c.itemId);
  }
  const logisticsCosts = {
    splitter: getBuildCost('Build_ConveyorAttachmentSplitter_C'),
    merger: getBuildCost('Build_ConveyorAttachmentMerger_C'),
    pipeJunction: getBuildCost('Build_PipelineJunction_Cross_C'),
    foundation: buildCostsByDesc.get('Desc_Foundation_8x1_01_C') ?? [
      { itemId: 'Desc_Cement_C', amount: 5 },
      { itemId: 'Desc_IronPlate_C', amount: 2 },
    ],
    powerPole: getBuildCost('Build_PowerPoleMk1_C'),
  };
  for (const arr of Object.values(logisticsCosts)) {
    for (const c of arr) referencedItemIds.add(c.itemId);
  }

  const prunedItems: Record<string, GameItem> = {};
  for (const id of referencedItemIds) {
    if (items[id]) prunedItems[id] = items[id];
  }

  return {
    version: '1.1',
    generatedAt: new Date().toISOString(),
    items: prunedItems,
    recipes,
    machines,
    belts,
    pipes,
    miners,
    logisticsCosts,
  };
}

const gameData = buildGameData();
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(gameData, null, 2), 'utf8');

console.log(
  `Generated ${OUT_FILE}:`,
  `${Object.keys(gameData.items).length} items,`,
  `${Object.keys(gameData.recipes).length} recipes (${Object.values(gameData.recipes).filter((r) => r.isAlternate).length} alternates, ${Object.values(gameData.recipes).filter((r) => r.isPowerRecipe).length} power),`,
  `${Object.keys(gameData.machines).length} machines,`,
  `${gameData.belts.length} belts, ${gameData.pipes.length} pipes, ${gameData.miners.length} miners.`
);
