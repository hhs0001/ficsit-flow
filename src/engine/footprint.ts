import type {
  GameData,
  ProgressionProfile,
  SolveResult,
  SolvedNode,
} from '../types/game';
import { GAME_DATA } from '../data/gameData';
import { buildManifoldLayout, type ManifoldLayout } from './manifoldLayout';

export interface BlueprintTilingInfo {
  designerMk: 1 | 2 | 3;
  designerSizeFoundations: number; // 4, 5, or 6
  fitsSingleBlueprint: boolean;
  machinesPerTile: number;
  tilesNeeded: number;
  tileWidthFoundations: number;
  tileLengthFoundations: number;
  tileHeightWalls: number;
}

export interface BlockFootprint {
  recipeId: string;
  machineId: string;
  machineCount: number;
  rows: number[];
  widthMeters: number;
  lengthMeters: number;
  heightMeters: number;
  widthFoundations: number;
  lengthFoundations: number;
  totalFoundations: number;
  areaM2: number;
  heightWalls: number;
  blueprintTiling: BlueprintTilingInfo;
}

export interface BomEntry {
  itemId: string;
  amount: number;
  stackSize: number;
  inventorySlots: number;
}

export interface FactoryFootprintSummary {
  blocks: Record<string, BlockFootprint>;
  singleFloorWidthFoundations: number;
  singleFloorLengthFoundations: number;
  totalFoundations: number;
  totalAreaM2: number;
  maxHeightWalls: number;
  recommendedFloors: number;
  perFloorFoundations: number;
  bom: BomEntry[];
  totalInventorySlots: number;
  logisticsCounts: {
    splitters: number;
    mergers: number;
    pipeJunctions: number;
    powerPoles: number;
    foundations: number;
  };
  transportEstimate: {
    totalSolidFlowPerMin: number;
    totalFluidFlowPerMin: number;
    freightCarsEquivalent: number;
    dronesEquivalent: number;
  };
}

const FOUNDATION_SIZE_M = 8;
const WALL_HEIGHT_M = 4;

export function getBlueprintDesignerFoundations(mk: 1 | 2 | 3): number {
  return mk === 1 ? 4 : mk === 2 ? 5 : 6;
}

export function calculateBlockFootprint(
  node: SolvedNode,
  manifold: ManifoldLayout,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): BlockFootprint {
  const machine = gameData.machines[node.machineId];
  const dim = machine?.dimensions ?? {
    width: 10,
    length: 12,
    height: 10,
    solidInputs: 1,
    fluidInputs: 0,
    solidOutputs: 1,
    fluidOutputs: 0,
  };

  const maxPerRow = Math.max(...manifold.rowsPerGroup, 1);
  const numRows = manifold.rowsPerGroup.length;

  // Real physical spacing: side-by-side machines + 1m clearance + left/right logistics spine
  const spineMarginM = (manifold.inputSpineLanes.length + manifold.outputSpineLanes.length) * 2 + 4;
  const widthMeters = Math.ceil(maxPerRow * (dim.width + 0.5) + spineMarginM);

  // Front-to-back per row: machine length + input manifold corridor (4m per channel) + output manifold corridor (4m per channel)
  const inChannels = Math.max(1, node.inputs.length);
  const outChannels = Math.max(0, node.outputs.length);
  const perRowLengthM = dim.length + inChannels * 3.5 + outChannels * 3.5 + 2;
  const lengthMeters = Math.ceil(numRows * perRowLengthM + 2);
  const heightMeters = Math.ceil(dim.height);

  const widthFoundations = Math.max(1, Math.ceil(widthMeters / FOUNDATION_SIZE_M));
  const lengthFoundations = Math.max(1, Math.ceil(lengthMeters / FOUNDATION_SIZE_M));
  const totalFoundations = widthFoundations * lengthFoundations;
  const heightWalls = Math.max(2, Math.ceil((heightMeters + 1) / WALL_HEIGHT_M));

  // Blueprint Designer Mk.1 (4x4=32m), Mk.2 (5x5=40m), Mk.3 (6x6=48m)
  const bpFoundations = getBlueprintDesignerFoundations(profile.blueprintDesignerMk);
  const bpMeters = bpFoundations * FOUNDATION_SIZE_M;

  const fitsHeight = heightMeters <= bpMeters;
  const fitsLengthOneRow = perRowLengthM - 2 <= bpMeters;
  const maxMachinesWidthInBp = fitsHeight && fitsLengthOneRow
    ? Math.max(1, Math.floor((bpMeters - 2) / (dim.width + 0.5)))
    : 0;
  const maxRowsInBp = fitsHeight && fitsLengthOneRow
    ? Math.max(1, Math.floor(bpMeters / perRowLengthM))
    : 0;

  const machinesPerTile =
    maxMachinesWidthInBp > 0
      ? Math.min(node.machineCount, maxMachinesWidthInBp * maxRowsInBp)
      : 0;
  const tilesNeeded =
    machinesPerTile > 0 ? Math.ceil(node.machineCount / machinesPerTile) : 0;
  const fitsSingleBlueprint =
    fitsHeight &&
    widthFoundations <= bpFoundations &&
    lengthFoundations <= bpFoundations;

  return {
    recipeId: node.recipeId,
    machineId: node.machineId,
    machineCount: node.machineCount,
    rows: manifold.rowsPerGroup,
    widthMeters,
    lengthMeters,
    heightMeters,
    widthFoundations,
    lengthFoundations,
    totalFoundations,
    areaM2: totalFoundations * FOUNDATION_SIZE_M * FOUNDATION_SIZE_M,
    heightWalls,
    blueprintTiling: {
      designerMk: profile.blueprintDesignerMk,
      designerSizeFoundations: bpFoundations,
      fitsSingleBlueprint,
      machinesPerTile,
      tilesNeeded,
      tileWidthFoundations: Math.min(bpFoundations, widthFoundations),
      tileLengthFoundations: Math.min(bpFoundations, Math.ceil(perRowLengthM / FOUNDATION_SIZE_M)),
      tileHeightWalls: heightWalls,
    },
  };
}

export function calculateFactoryFootprintAndBom(
  solveResult: SolveResult,
  profile: ProgressionProfile,
  manifoldsByNode?: Record<string, ManifoldLayout>,
  gameData: GameData = GAME_DATA
): FactoryFootprintSummary {
  const blocks: Record<string, BlockFootprint> = {};
  const bomMap = new Map<string, number>();

  const addCost = (itemId: string, amount: number) => {
    if (amount <= 0) return;
    bomMap.set(itemId, (bomMap.get(itemId) ?? 0) + amount);
  };

  let totalFoundations = 0;
  let maxHeightWalls = 3;
  let splitters = 0;
  let mergers = 0;
  let pipeJunctions = 0;
  let powerPoles = 0;

  for (const node of solveResult.nodes) {
    const manifold =
      manifoldsByNode?.[node.recipeId] ?? buildManifoldLayout(node, profile, gameData);
    const fp = calculateBlockFootprint(node, manifold, profile, gameData);
    blocks[node.recipeId] = fp;

    totalFoundations += fp.totalFoundations;
    maxHeightWalls = Math.max(maxHeightWalls, fp.heightWalls);

    splitters += manifold.splitterCount;
    mergers += manifold.mergerCount;
    pipeJunctions += manifold.pipeJunctionCount;
    // 1 Power Pole Mk.1 handles 3 machines + 1 daisy chain (so ~ceil(count/2))
    powerPoles += Math.max(1, Math.ceil(node.machineCount / 2));

    // Add machine construction costs
    const machine = gameData.machines[node.machineId];
    if (machine) {
      for (const c of machine.buildCost) {
        addCost(c.itemId, c.amount * node.machineCount);
      }
    }
  }

  // Add logistics build costs
  for (const c of gameData.logisticsCosts.splitter) addCost(c.itemId, c.amount * splitters);
  for (const c of gameData.logisticsCosts.merger) addCost(c.itemId, c.amount * mergers);
  for (const c of gameData.logisticsCosts.pipeJunction) addCost(c.itemId, c.amount * pipeJunctions);
  for (const c of gameData.logisticsCosts.powerPole) addCost(c.itemId, c.amount * powerPoles);
  for (const c of gameData.logisticsCosts.foundation) addCost(c.itemId, c.amount * totalFoundations);

  // Estimate belt & pipe segments cost (approx 4m per machine + spine)
  const activeBelt = gameData.belts.find((b) => b.mk === profile.maxBeltMk);
  const activePipe = gameData.pipes.find((p) => p.mk === profile.maxPipeMk);
  const beltUnitsEst = (splitters + mergers) * 4;
  const pipeUnitsEst = pipeJunctions * 4;
  if (activeBelt) {
    for (const c of activeBelt.buildCost) addCost(c.itemId, c.amount * beltUnitsEst);
  }
  if (activePipe) {
    for (const c of activePipe.buildCost) addCost(c.itemId, c.amount * pipeUnitsEst);
  }

  // Build sorted BOM with inventory slots
  const bom: BomEntry[] = [...bomMap.entries()]
    .map(([itemId, amount]) => {
      const stackSize = gameData.items[itemId]?.stackSize || 100;
      const rounded = Math.ceil(amount);
      return {
        itemId,
        amount: rounded,
        stackSize,
        inventorySlots: Math.ceil(rounded / stackSize),
      };
    })
    .sort((a, b) => b.inventorySlots - a.inventorySlots || b.amount - a.amount);

  const totalInventorySlots = bom.reduce((s, b) => s + b.inventorySlots, 0);

  // Compute balanced single-floor bounding rectangle (adding ~15% inter-block aisle overhead)
  const paddedFoundations = Math.ceil(totalFoundations * 1.15);
  const sideA = Math.max(1, Math.ceil(Math.sqrt(paddedFoundations * 1.25)));
  const sideB = Math.max(1, Math.ceil(paddedFoundations / sideA));

  // Recommend multi-floor if factory exceeds 16x16 foundations (256 foundations)
  const recommendedFloors =
    paddedFoundations > 256 ? Math.min(6, Math.ceil(paddedFoundations / 144)) : 1;
  const perFloorFoundations = Math.ceil(paddedFoundations / recommendedFloors);

  // Transport estimate for raw inputs + final outputs (Freight Car ~1600 items/min on 4m loop, Drone ~450 items/min)
  let totalSolidFlow = 0;
  let totalFluidFlow = 0;
  for (const r of solveResult.rawResources) {
    if (gameData.items[r.itemId]?.form === 'solid') totalSolidFlow += r.ratePerMin;
    else totalFluidFlow += r.ratePerMin;
  }

  return {
    blocks,
    singleFloorWidthFoundations: sideA,
    singleFloorLengthFoundations: sideB,
    totalFoundations: paddedFoundations,
    totalAreaM2: paddedFoundations * FOUNDATION_SIZE_M * FOUNDATION_SIZE_M,
    maxHeightWalls,
    recommendedFloors,
    perFloorFoundations,
    bom,
    totalInventorySlots,
    logisticsCounts: {
      splitters,
      mergers,
      pipeJunctions,
      powerPoles,
      foundations: paddedFoundations,
    },
    transportEstimate: {
      totalSolidFlowPerMin: Math.round(totalSolidFlow),
      totalFluidFlowPerMin: Math.round(totalFluidFlow),
      freightCarsEquivalent: Math.max(1, Math.ceil(totalSolidFlow / 1200 + totalFluidFlow / 600)),
      dronesEquivalent: Math.max(1, Math.ceil(totalSolidFlow / 350)),
    },
  };
}
