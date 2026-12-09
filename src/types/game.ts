export type Locale = 'pt-BR' | 'en';

export type ItemForm = 'solid' | 'liquid' | 'gas';

export interface LocalizedText {
  en: string;
  'pt-BR': string;
}

export interface GameItem {
  id: string;
  name: LocalizedText;
  form: ItemForm;
  stackSize: number;
  sinkPoints: number;
  energyValue: number; // MJ per unit (solid) or MJ per m³ (fluid)
  isResource: boolean;
  color: string; // hex color for diagram lanes/badges
  tier: number;
}

export interface RecipeAmount {
  itemId: string;
  amount: number; // per cycle (units for solid, m³ for fluid)
  perMinute: number;
}

export interface GameRecipe {
  id: string;
  assetPath?: string; // Unreal BlueprintGeneratedClass path for .sbp mCurrentRecipe
  name: LocalizedText;
  machineId: string;
  duration: number; // seconds
  isAlternate: boolean;
  isPowerRecipe: boolean;
  tier: number;
  phase: number;
  inputs: RecipeAmount[];
  outputs: RecipeAmount[];
  /** For power generators: MW generated per machine at 100% */
  powerGeneratedMW?: number;
  /** For variable-power machines: min/max MW */
  variablePowerMinMW?: number;
  variablePowerMaxMW?: number;
}

export interface BuildingDimensions {
  width: number;  // meters (X, side-to-side along a manifold row)
  length: number; // meters (Y, front-to-back input->output axis)
  height: number; // meters (Z)
  solidInputs: number;
  fluidInputs: number;
  solidOutputs: number;
  fluidOutputs: number;
}

export interface BuildCostItem {
  itemId: string;
  amount: number;
}

export interface GameMachine {
  id: string;
  name: LocalizedText;
  category: 'manufacturer' | 'variable_power' | 'generator' | 'extractor';
  powerConsumptionMW: number;
  powerProductionMW: number;
  powerExponent: number;
  somersloopSlots: number;
  tier: number;
  dimensions: BuildingDimensions;
  buildCost: BuildCostItem[];
}

export interface LogisticsTier {
  id: string;
  mk: number;
  name: LocalizedText;
  capacity: number; // items/min for belts, m³/min for pipes
  tier: number;
  buildCost: BuildCostItem[];
}

export interface MinerTier {
  id: string;
  mk: number;
  name: LocalizedText;
  baseRateNormal: number; // items/min on Normal node at 100%
  powerMW: number;
  tier: number;
  buildCost: BuildCostItem[];
}

export interface GameData {
  version: string;
  generatedAt: string;
  items: Record<string, GameItem>;
  recipes: Record<string, GameRecipe>;
  machines: Record<string, GameMachine>;
  belts: LogisticsTier[];
  pipes: LogisticsTier[];
  miners: MinerTier[];
  logisticsCosts: {
    splitter: BuildCostItem[];
    merger: BuildCostItem[];
    pipeJunction: BuildCostItem[];
    foundation: BuildCostItem[];
    powerPole: BuildCostItem[];
  };
}

// ============================================================
// Progression & Solver Types
// ============================================================

export type OptimizeObjective = 'resources' | 'power' | 'machines';

export interface ProgressionProfile {
  phase: 1 | 2 | 3 | 4 | 5;
  maxTier: number; // 0..9
  maxBeltMk: 1 | 2 | 3 | 4 | 5 | 6;
  maxPipeMk: 1 | 2;
  maxMinerMk: 1 | 2 | 3;
  blueprintDesignerMk: 1 | 2 | 3;
  allowOverclock: boolean;
  maxClockPercent: number; // 100..250
  allowSomersloops: boolean;
  maxSomersloops: number;
  /** Alien Power Augmenters built on the save's global power grid (+500 MW + 10% or +30% each) */
  alienPowerAugmenters?: number;
  alienPowerMatrixFueled?: boolean;
  unlockedAlternates: string[]; // recipe IDs
  disabledRecipes: string[]; // explicitly turned off
}

export interface ProductionTarget {
  id: string;
  kind: 'item' | 'power';
  itemId: string; // itemId or virtual power recipe/fuel
  mode: 'exact' | 'maximize';
  ratePerMin: number; // target items/min (or MW if kind === 'power')
  powerRecipeId?: string; // e.g., Power_Build_GeneratorCoal_C_Desc_Coal_C
}

export type NodePurity = 'impure' | 'normal' | 'pure';

export interface CustomResourceNodeGroup {
  id: string;
  count: number;
  purity: NodePurity;
  minerMk: 1 | 2 | 3;
  clockPercent: number; // 1..250
}

export interface ResourceLimit {
  itemId: string;
  maxPerMin: number; // -1 = unlimited (map cap)
  /** Detailed physical nodes configured by the player (e.g. 2x Impure Mk.1 @ 200% + 1x Normal Mk.1 @ 200%) */
  customNodes?: CustomResourceNodeGroup[];
  /** Optional node count & purity metadata for UI clarity (e.g. 2x Pure @ 120/m) */
  nodeCount?: number;
  purity?: NodePurity;
  /** Optional imported surplus from another factory */
  fromFactoryId?: string;
}

export type TransportMode = 'auto' | 'belt' | 'tractor' | 'truck' | 'train' | 'drone';

export interface SiteClusterNode {
  id: string;
  /** Optional reference to a real Satisfactory world node ID in world-nodes.json */
  worldNodeId?: string;
  itemId: string;
  label: string;
  purity?: NodePurity;
  /** X position in real meters on the Satisfactory world map (-3247..4253) */
  xMeters: number;
  /** Y position in real meters on the Satisfactory world map (-3750..3750) */
  yMeters: number;
  /** Real Z altitude in meters from the game world */
  zMeters?: number;
  /** Elevation difference in meters relative to factory (for pipe headlift calculation) */
  elevationMeters?: number;
  /** Rate per minute (overrides or supplements solveResult rate if manually created) */
  ratePerMin?: number;
  /** Clock % if selected from real world node */
  clockPercent?: number;
  /** Preferred transport mode for this cluster -> factory leg */
  transportMode: TransportMode;
}

export interface FactorySitePlan {
  factoryX: number; // meters
  factoryY: number; // meters
  clusters: SiteClusterNode[];
  /** Optional custom drone fuel itemId (defaults to Desc_Battery_C) */
  droneFuelItemId?: string;
}

export type OilByproductMode =
  | 'allow'
  | 'fuel-power'
  | 'coke-sink'
  | 'coke-power'
  | 'recycle-all';

export interface FactoryConfig {
  id: string;
  name: string;
  targets: ProductionTarget[];
  resourceLimits: ResourceLimit[];
  /** Custom inputs available for free (e.g. from another factory or local belt) */
  externalInputs: { itemId: string; ratePerMin: number; sourceFactoryId?: string }[];
  objective: OptimizeObjective;
  autoUnderclock: boolean;
  /** When true, forces 0 leftover Uranium Waste (auto-reprocesses to Plutonium/Ficsonium!) */
  zeroNuclearWaste?: boolean;
  /** How to consume Oil / Heavy Oil Residue byproducts so refineries never deadlock! */
  oilByproductMode?: OilByproductMode;
  /** When true, forces 0 leftover Polymer Resin (auto-converts with Water into Residual Plastic/Rubber!) */
  consumePolymerResin?: boolean;
  manifoldStyle: 'manifold' | 'balancer';
  /** Per-node clock overrides (recipeId -> clockPercent) */
  clockOverrides: Record<string, number>;
  /** Per-node somersloop count overrides (recipeId -> loops used per machine) */
  somersloopOverrides: Record<string, number>;
  /** Checked machines / rows for construction checklist */
  builtChecklist: Record<string, boolean>;
  /** Interactive 2D Factory Site & Transport Plan (distances, throughput, optimal middle-ground) */
  sitePlan?: FactorySitePlan;
}

export interface SolvedMachineInstance {
  tag?: string;
  machineId?: string;
  clockPercent: number;
  outputRatePerMin?: number;
  powerShards: number;
  purity?: NodePurity;
  minerMk?: 1 | 2 | 3;
}

export interface SolvedNode {
  recipeId: string;
  machineId: string;
  exactMachines: number;
  machineCount: number;
  /** Clock percentage for each individual machine (length === machineCount) */
  machineClocks: number[];
  /** Optional per-machine metadata for heterogeneous extractor nodes (e.g. 1x Normal 120/m + 2x Impure 60/m) */
  machineInstances?: SolvedMachineInstance[];
  somersloopsPerMachine: number;
  totalSomersloops: number;
  powerShardsNeeded: number;
  powerConsumptionMW: number;
  powerProductionMW: number;
  inputs: { itemId: string; ratePerMin: number }[];
  outputs: { itemId: string; ratePerMin: number }[];
  isPowerNode: boolean;
  isExtractorNode?: boolean;
  extractedItemId?: string;
}

export interface SolvedEdge {
  id: string;
  fromNodeId: string; // recipeId or 'RAW:<itemId>' or 'EXT:<itemId>'
  toNodeId: string;   // recipeId or 'OUT:<itemId>' or 'BYPROD:<itemId>'
  itemId: string;
  form: ItemForm;
  ratePerMin: number;
  requiredLogisticsMk: number;
  parallelLines: number; // how many belts/pipes needed at current Mk cap
  utilization: number; // 0..1 on each line
}

export interface FluidWarning {
  severity: 'warn' | 'info';
  code: 'SLOSHING_RISK' | 'VIP_JUNCTION_NEEDED' | 'PIPE_SPLIT_REQUIRED' | 'FLUID_BYPRODUCT_DEADLOCK';
  nodeId: string;
  itemId: string;
  message: LocalizedText;
}

export interface SolveResult {
  status: 'optimal' | 'infeasible' | 'empty' | 'error';
  errorMessage?: string;
  nodes: SolvedNode[];
  edges: SolvedEdge[];
  rawResources: { itemId: string; ratePerMin: number }[];
  finalOutputs: { itemId: string; ratePerMin: number }[];
  byproducts: { itemId: string; ratePerMin: number }[];
  totalPowerConsumptionMW: number;
  /** Peak MW draw when variable-power machines (Particle Accelerator, Converter, Quantum Encoder) hit max cycle */
  peakPowerConsumptionMW: number;
  /** Recommended Power Storages (100 MW max discharge each) to absorb variable-power peaks */
  recommendedBatteries: number;
  totalPowerProductionMW: number;
  netPowerMW: number;
  totalMachines: number;
  totalPowerShards: number;
  totalSomersloops: number;
  awesomeSinkPointsPerMin: number;
  warnings: FluidWarning[];
  solveTimeMs: number;
}
