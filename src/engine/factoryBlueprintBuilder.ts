import type { Blueprint, SaveEntity } from '@etothepii/satisfactory-file-parser';
import JSZip from 'jszip';
import { GAME_DATA, getBeltCapacity, getMinRequiredBeltMk, getMinRequiredPipeMk, t } from '../data/gameData';
import type { ItemForm, Locale, ProgressionProfile, SolveResult, SolvedNode } from '../types/game';
import { getBlueprintDesignerFoundations } from './footprint';
import { get3DLaneColor, get3DMachineAccent } from './scene3dLayout';

export interface FactoryBlueprintOptions {
  /** Target footprint width in 8m foundations (2..6, e.g. 3 for 3x3!) */
  widthFoundations: number;
  /** Target footprint length/depth in 8m foundations (2..6, e.g. 3 for 3x3!) */
  lengthFoundations: number;
  /** Enable vertical multi-floor stacking with Conveyor Lifts (false = single flat floor!) */
  vertical: boolean;
  /** Add aligned left/right pass-through buses & edge power poles so stamping copies side-by-side multiplies production! */
  modularTileable: boolean;
  /** Add an output Storage Container (Armazém) wired to the final product output */
  includeOutputStorage: boolean;
  /** Wire all machines across all floors to integrated Power Poles & Power Lines */
  includePowerGrid: boolean;
  /** Include structural corner pillars / rear wall frame */
  includeWalls: boolean;
  /** Include raw extractors (usually false since miners sit on world nodes) */
  includeExtractors: boolean;
}

export interface Bp3DFoundation {
  id: string;
  floorIndex: number;
  x: number; // center X in meters
  y: number; // center Y (depth) in meters
  z: number; // floor top Z height in meters
  width: number;
  length: number;
}

export interface Bp3DMachine {
  id: string;
  recipeId: string;
  machineId: string;
  recipeAssetPath?: string;
  label: string;
  recipeName: string;
  accentColor: string;
  floorIndex: number;
  x: number; // center X in meters
  y: number; // center Y (depth) in meters
  z: number; // base Z in meters
  width: number;
  length: number;
  height: number;
  clockPercent: number;
  somersloops: number;
  isStorage?: boolean;
  isPowerNode?: boolean;
}

export interface Bp3DJunction {
  id: string;
  kind: 'splitter' | 'merger' | 'pipe-junction';
  itemId: string;
  form: ItemForm;
  color: string;
  floorIndex: number;
  x: number;
  y: number;
  z: number;
}

export interface Bp3DBeltOrPipe {
  id: string;
  kind: 'belt' | 'pipe';
  itemId: string;
  itemName: string;
  form: ItemForm;
  color: string;
  mk: number;
  ratePerMin: number;
  floorIndex: number;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  isPassThrough?: boolean;
}

export interface Bp3DLift {
  id: string;
  itemId: string;
  itemName: string;
  form: ItemForm;
  color: string;
  mk: number;
  ratePerMin: number;
  fromFloor: number;
  toFloor: number;
  x: number;
  y: number;
  zBottom: number;
  zTop: number;
  direction: 'up' | 'down';
}

export interface Bp3DPowerPole {
  id: string;
  floorIndex: number;
  x: number;
  y: number;
  z: number;
  isModularEdge?: boolean;
}

export interface Bp3DPowerWire {
  id: string;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  sourceIdx: number;
  targetIdx: number;
  targetIsPole: boolean;
}

export interface Bp3DPortMarker {
  id: string;
  kind: 'input' | 'output' | 'pass-in' | 'pass-out';
  itemId: string;
  label: string;
  color: string;
  x: number;
  y: number;
  z: number;
  ratePerMin: number;
}

export interface FactoryBlueprintFloorSummary {
  floorIndex: number;
  zBaseMeters: number;
  floorHeightMeters: number;
  stages: string[];
  machineCount: number;
}

export interface FactoryBlueprintPlan {
  blueprintName: string;
  options: FactoryBlueprintOptions;
  /** Actual footprint used in meters */
  widthMeters: number;
  lengthMeters: number;
  totalHeightMeters: number;
  widthFoundations: number;
  lengthFoundations: number;
  floorCount: number;
  floors: FactoryBlueprintFloorSummary[];
  /** Fits inside Blueprint Designer Mk.1 (32m), Mk.2 (40m), Mk.3 (48m) */
  fitsDesignerMk: 1 | 2 | 3 | null;
  fitsCurrentDesigner: boolean;
  currentDesignerMeters: number;
  /** Max identical modular copies that can be chained side-by-side on the current Belt Mk! */
  maxModularChainCount: number;
  foundations: Bp3DFoundation[];
  machines: Bp3DMachine[];
  junctions: Bp3DJunction[];
  conduits: Bp3DBeltOrPipe[];
  lifts: Bp3DLift[];
  powerPoles: Bp3DPowerPole[];
  powerWires: Bp3DPowerWire[];
  ports: Bp3DPortMarker[];
  stats: {
    foundations: number;
    machines: number;
    storages: number;
    splitters: number;
    mergers: number;
    pipeJunctions: number;
    belts: number;
    pipes: number;
    lifts: number;
    powerPoles: number;
    powerWires: number;
  };
}

// Official Satisfactory 1.0/1.1 Unreal asset paths
const MACHINE_TYPE_PATHS: Record<string, string> = {
  Build_SmelterMk1_C: '/Game/FactoryGame/Buildable/Factory/SmelterMk1/Build_SmelterMk1.Build_SmelterMk1_C',
  Build_FoundryMk1_C: '/Game/FactoryGame/Buildable/Factory/FoundryMk1/Build_FoundryMk1.Build_FoundryMk1_C',
  Build_ConstructorMk1_C: '/Game/FactoryGame/Buildable/Factory/ConstructorMk1/Build_ConstructorMk1.Build_ConstructorMk1_C',
  Build_AssemblerMk1_C: '/Game/FactoryGame/Buildable/Factory/AssemblerMk1/Build_AssemblerMk1.Build_AssemblerMk1_C',
  Build_ManufacturerMk1_C: '/Game/FactoryGame/Buildable/Factory/ManufacturerMk1/Build_ManufacturerMk1.Build_ManufacturerMk1_C',
  Build_Packager_C: '/Game/FactoryGame/Buildable/Factory/Packager/Build_Packager.Build_Packager_C',
  Build_OilRefinery_C: '/Game/FactoryGame/Buildable/Factory/OilRefinery/Build_OilRefinery.Build_OilRefinery_C',
  Build_Blender_C: '/Game/FactoryGame/Buildable/Factory/Blender/Build_Blender.Build_Blender_C',
  Build_HadronCollider_C: '/Game/FactoryGame/Buildable/Factory/HadronCollider/Build_HadronCollider.Build_HadronCollider_C',
  Build_Converter_C: '/Game/FactoryGame/Buildable/Factory/Converter/Build_Converter.Build_Converter_C',
  Build_QuantumEncoder_C: '/Game/FactoryGame/Buildable/Factory/QuantumEncoder/Build_QuantumEncoder.Build_QuantumEncoder_C',
  Build_GeneratorCoal_C: '/Game/FactoryGame/Buildable/Factory/GeneratorCoal/Build_GeneratorCoal.Build_GeneratorCoal_C',
  Build_GeneratorFuel_C: '/Game/FactoryGame/Buildable/Factory/GeneratorFuel/Build_GeneratorFuel.Build_GeneratorFuel_C',
  Build_GeneratorNuclear_C: '/Game/FactoryGame/Buildable/Factory/GeneratorNuclear/Build_GeneratorNuclear.Build_GeneratorNuclear_C',
  Build_MinerMk1_C: '/Game/FactoryGame/Buildable/Factory/MinerMK1/Build_MinerMk1.Build_MinerMk1_C',
  Build_MinerMk2_C: '/Game/FactoryGame/Buildable/Factory/MinerMk2/Build_MinerMk2.Build_MinerMk2_C',
  Build_MinerMk3_C: '/Game/FactoryGame/Buildable/Factory/MinerMk3/Build_MinerMk3.Build_MinerMk3_C',
  Build_WaterPump_C: '/Game/FactoryGame/Buildable/Factory/WaterPump/Build_WaterPump.Build_WaterPump_C',
  Build_OilPump_C: '/Game/FactoryGame/Buildable/Factory/OilPump/Build_OilPump.Build_OilPump_C',
  Build_StorageContainerMk1_C:
    '/Game/FactoryGame/Buildable/Factory/StorageContainerMk1/Build_StorageContainerMk1.Build_StorageContainerMk1_C',
  Build_StorageContainerMk2_C:
    '/Game/FactoryGame/Buildable/Factory/StorageContainerMk2/Build_StorageContainerMk2.Build_StorageContainerMk2_C',
};

const BELT_TYPE_PATHS: Record<number, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk1/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C',
  2: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk2/Build_ConveyorBeltMk2.Build_ConveyorBeltMk2_C',
  3: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk3/Build_ConveyorBeltMk3.Build_ConveyorBeltMk3_C',
  4: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk4/Build_ConveyorBeltMk4.Build_ConveyorBeltMk4_C',
  5: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk5/Build_ConveyorBeltMk5.Build_ConveyorBeltMk5_C',
  6: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk6/Build_ConveyorBeltMk6.Build_ConveyorBeltMk6_C',
};

const LIFT_TYPE_PATHS: Record<number, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk1/Build_ConveyorLiftMk1.Build_ConveyorLiftMk1_C',
  2: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk2/Build_ConveyorLiftMk2.Build_ConveyorLiftMk2_C',
  3: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk3/Build_ConveyorLiftMk3.Build_ConveyorLiftMk3_C',
  4: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk4/Build_ConveyorLiftMk4.Build_ConveyorLiftMk4_C',
  5: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk5/Build_ConveyorLiftMk5.Build_ConveyorLiftMk5_C',
  6: '/Game/FactoryGame/Buildable/Factory/ConveyorLiftMk6/Build_ConveyorLiftMk6.Build_ConveyorLiftMk6_C',
};

const PIPE_TYPE_PATHS: Record<number, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/Pipeline/Build_Pipeline.Build_Pipeline_C',
  2: '/Game/FactoryGame/Buildable/Factory/PipelineMk2/Build_PipelineMK2.Build_PipelineMK2_C',
};

const SPLITTER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Splitter/Build_ConveyorAttachmentSplitter.Build_ConveyorAttachmentSplitter_C';
const MERGER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Merger/Build_ConveyorAttachmentMerger.Build_ConveyorAttachmentMerger_C';
const PIPE_JUNCTION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PipeJunction/Build_PipelineJunction_Cross.Build_PipelineJunction_Cross_C';
const FOUNDATION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Building/Foundation/Build_Foundation_8x1_01.Build_Foundation_8x1_01_C';
const POWER_POLE_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PowerPoleMk1/Build_PowerPoleMk1.Build_PowerPoleMk1_C';
const POWER_LINE_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PowerLine/Build_PowerLine.Build_PowerLine_C';

const ROOT_OBJ = 'Persistent_Level';

/** Topological sort of SolvedNodes from upstream raw inputs -> downstream final outputs */
function topoSortSolvedNodes(solveResult: SolveResult, includeExtractors: boolean): SolvedNode[] {
  const active = solveResult.nodes.filter((n) => includeExtractors || !n.isExtractorNode);
  const idSet = new Set(active.map((n) => n.recipeId));
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of active) {
    inDeg.set(n.recipeId, 0);
    adj.set(n.recipeId, []);
  }
  for (const e of solveResult.edges) {
    if (idSet.has(e.fromNodeId) && idSet.has(e.toNodeId) && e.fromNodeId !== e.toNodeId) {
      adj.get(e.fromNodeId)!.push(e.toNodeId);
      inDeg.set(e.toNodeId, (inDeg.get(e.toNodeId) ?? 0) + 1);
    }
  }
  const queue = active.filter((n) => (inDeg.get(n.recipeId) ?? 0) === 0);
  const ordered: SolvedNode[] = [];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur.recipeId)) continue;
    visited.add(cur.recipeId);
    ordered.push(cur);
    for (const nextId of adj.get(cur.recipeId) ?? []) {
      inDeg.set(nextId, (inDeg.get(nextId) ?? 1) - 1);
      if ((inDeg.get(nextId) ?? 0) <= 0) {
        const nextNode = active.find((n) => n.recipeId === nextId);
        if (nextNode) queue.push(nextNode);
      }
    }
  }
  // Append any cyclic-loop nodes cleanly at the end
  for (const n of active) {
    if (!visited.has(n.recipeId)) ordered.push(n);
  }
  return ordered;
}

/**
 * Plans an ENTIRE multi-stage Satisfactory factory blueprint — either stacked VERTICALLY
 * inside a compact target footprint (e.g. 3×3 or 4×4 with real Floor Slabs & Conveyor Lifts!)
 * OR laid out FLAT on 1 floor, with optional Modular Tileable Pass-Through Buses & Output Storage!
 */
export function planFactoryBlueprint(
  solveResult: SolveResult,
  profile: ProgressionProfile,
  factoryName: string,
  options: FactoryBlueprintOptions,
  locale: Locale = 'pt-BR'
): FactoryBlueprintPlan {
  const orderedNodes = topoSortSolvedNodes(solveResult, options.includeExtractors);
  const targetW = Math.max(2, Math.min(6, Math.round(options.widthFoundations))) * 8;
  const targetL = Math.max(2, Math.min(6, Math.round(options.lengthFoundations))) * 8;

  // Reserve a clean 2.2m rear shaft along Y for Conveyor Lifts (when vertical) and 2m front bus when modular
  const shaftReserveY = options.vertical ? 2.4 : 1.0;
  const frontBusReserveY = options.modularTileable ? 2.6 : 1.4;
  const sideMarginX = options.modularTileable ? 1.8 : 1.0;

  interface StageUnit {
    node: SolvedNode;
    machineW: number;
    machineL: number;
    machineH: number;
    recipeName: string;
    machineLabel: string;
    recipeAssetPath?: string;
    accentColor: string;
    rowCount: number;
    clockPercents: number[];
  }

  // Break each SolvedNode into physical rows that fit inside usableWidth
  const usableW = Math.max(10, targetW - sideMarginX * 2);
  const usableL = Math.max(10, targetL - shaftReserveY - frontBusReserveY);

  interface RowPlacementItem {
    stage: StageUnit;
    machinesInRow: number;
    startIdx: number;
    rowWidth: number;
    rowDepth: number; // machine length + 2.6m manifold aisle
    rowHeight: number;
  }

  const allRowItems: RowPlacementItem[] = [];
  for (const node of orderedNodes) {
    const m = GAME_DATA.machines[node.machineId];
    const r = GAME_DATA.recipes[node.recipeId];
    const extIt = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
    if (!m) continue;

    // Slight visual footprint compression ONLY if a single giant machine is wider than targetW
    const mW = Math.min(usableW - 0.8, m.dimensions.width);
    const mL = Math.min(usableL - 2.6, m.dimensions.length);
    const mH = m.dimensions.height;
    const gapX = 0.6;
    const perRowMax = Math.max(1, Math.floor((usableW + gapX) / (mW + gapX)));

    const stage: StageUnit = {
      node,
      machineW: mW,
      machineL: mL,
      machineH: mH,
      recipeName: node.isExtractorNode ? t(extIt?.name, locale) : t(r?.name, locale),
      machineLabel: t(m.name, locale),
      recipeAssetPath: r?.assetPath,
      accentColor: get3DMachineAccent(node.machineId),
      rowCount: Math.ceil(node.machineCount / perRowMax),
      clockPercents: node.machineClocks,
    };

    let rem = node.machineCount;
    let startIdx = 0;
    while (rem > 0) {
      const take = Math.min(perRowMax, rem);
      allRowItems.push({
        stage,
        machinesInRow: take,
        startIdx,
        rowWidth: take * mW + (take - 1) * gapX,
        rowDepth: mL + 2.8, // 1.4m input manifold + 1.4m output manifold
        rowHeight: mH,
      });
      startIdx += take;
      rem -= take;
    }
  }

  // Pack rows onto Floors (Vertical = respect targetW × targetL & stack Z; Flat = 1 floor expanding L/W cleanly!)
  interface FloorBucket {
    floorIndex: number;
    zBase: number;
    floorHeight: number;
    rows: { item: RowPlacementItem; yOffset: number; xOffset: number }[];
    usedLength: number;
    usedWidth: number;
  }

  const floorBuckets: FloorBucket[] = [];
  const startNewFloor = (idx: number, zBase: number): FloorBucket => ({
    floorIndex: idx,
    zBase,
    floorHeight: 10,
    rows: [],
    usedLength: 0,
    usedWidth: 0,
  });

  if (options.vertical) {
    let cur = startNewFloor(0, 0);
    let curX = sideMarginX;
    let curY = frontBusReserveY;
    let shelfMaxDepth = 0;

    for (const row of allRowItems) {
      // Try placing side-by-side on the same shelf first!
      const canPlaceBeside =
        cur.rows.length > 0 &&
        curX + row.rowWidth <= targetW - sideMarginX + 0.01 &&
        curY + row.rowDepth <= targetL - shaftReserveY + 0.01;

      if (canPlaceBeside) {
        cur.rows.push({ item: row, xOffset: curX, yOffset: curY });
        curX += row.rowWidth + 1.4;
        shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
        cur.usedWidth = Math.max(cur.usedWidth, curX);
        cur.usedLength = Math.max(cur.usedLength, curY + shelfMaxDepth);
        cur.floorHeight = Math.max(cur.floorHeight, Math.ceil((row.rowHeight + 1.2) / 4) * 4);
        continue;
      }

      // Otherwise start a new shelf (Y row) on the same floor
      const nextY = cur.rows.length === 0 ? frontBusReserveY : curY + shelfMaxDepth + 1.2;
      if (cur.rows.length > 0 && nextY + row.rowDepth > targetL - shaftReserveY + 0.01) {
        // Floor is full -> finalize and stack a new floor directly above!
        floorBuckets.push(cur);
        const nextZ = cur.zBase + cur.floorHeight;
        cur = startNewFloor(floorBuckets.length, nextZ);
        curX = sideMarginX;
        curY = frontBusReserveY;
        shelfMaxDepth = 0;
      } else {
        curX = sideMarginX;
        curY = nextY;
        shelfMaxDepth = 0;
      }

      cur.rows.push({ item: row, xOffset: curX, yOffset: curY });
      curX += row.rowWidth + 1.4;
      shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
      cur.usedWidth = Math.max(cur.usedWidth, curX);
      cur.usedLength = Math.max(cur.usedLength, curY + shelfMaxDepth);
      cur.floorHeight = Math.max(cur.floorHeight, Math.ceil((row.rowHeight + 1.2) / 4) * 4);
    }
    if (cur.rows.length > 0 || floorBuckets.length === 0) {
      floorBuckets.push(cur);
    }
  } else {
    // FLAT MODE (1 Single Floor — cleanly lays out all stages side-by-side & front-to-back!)
    const flat = startNewFloor(0, 0);
    const flatMaxW = Math.max(targetW, 32);
    let curX = sideMarginX;
    let curY = frontBusReserveY;
    let shelfMaxDepth = 0;

    for (const row of allRowItems) {
      if (curX > sideMarginX && curX + row.rowWidth > flatMaxW - sideMarginX) {
        curX = sideMarginX;
        curY += shelfMaxDepth + 1.8;
        shelfMaxDepth = 0;
      }
      flat.rows.push({ item: row, xOffset: curX, yOffset: curY });
      curX += row.rowWidth + 2.0;
      shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
      flat.usedWidth = Math.max(flat.usedWidth, curX + sideMarginX);
      flat.usedLength = Math.max(flat.usedLength, curY + shelfMaxDepth + shaftReserveY);
      flat.floorHeight = Math.max(flat.floorHeight, Math.ceil((row.rowHeight + 1.2) / 4) * 4);
    }
    floorBuckets.push(flat);
  }

  // Final blueprint dimensions snapped cleanly to 8m foundations
  const finalWFoundations = options.vertical
    ? Math.max(2, Math.round(targetW / 8))
    : Math.max(Math.round(targetW / 8), Math.ceil((floorBuckets[0]?.usedWidth ?? targetW) / 8));
  const finalLFoundations = options.vertical
    ? Math.max(2, Math.round(targetL / 8))
    : Math.max(
        Math.round(targetL / 8),
        Math.ceil(((floorBuckets[0]?.usedLength ?? targetL) + (options.includeOutputStorage ? 7 : 0)) / 8)
      );
  const widthMeters = finalWFoundations * 8;
  const lengthMeters = finalLFoundations * 8;

  // Build exact 3D Entities
  const foundations: Bp3DFoundation[] = [];
  const machines: Bp3DMachine[] = [];
  const junctions: Bp3DJunction[] = [];
  const conduits: Bp3DBeltOrPipe[] = [];
  const lifts: Bp3DLift[] = [];
  const powerPoles: Bp3DPowerPole[] = [];
  const powerWires: Bp3DPowerWire[] = [];
  const ports: Bp3DPortMarker[] = [];

  let fIdx = 0;
  let jIdx = 0;
  let cIdx = 0;
  let lIdx = 0;
  let pIdx = 0;
  let wIdx = 0;

  // Track stage output & input anchor coordinates for inter-stage Belts and Conveyor Lifts!
  interface StageAnchor {
    recipeId: string;
    floorIndex: number;
    zBase: number;
    inX: number;
    inY: number;
    outX: number;
    outY: number;
  }
  const stageAnchors = new Map<string, StageAnchor>();

  // 1. Place Floor Foundations, Machines, Internal Row Manifolds, and Floor Power Poles
  for (const fb of floorBuckets) {
    // 8×8m Foundation slabs covering this floor
    for (let fx = 0; fx < finalWFoundations; fx++) {
      for (let fy = 0; fy < finalLFoundations; fy++) {
        foundations.push({
          id: `f_${fIdx++}`,
          floorIndex: fb.floorIndex,
          x: fx * 8 + 4,
          y: fy * 8 + 4,
          z: fb.zBase,
          width: 8,
          length: 8,
        });
      }
    }

    // Floor Power Poles (left & right aligned edges when Modular, or single central pole!)
    const floorPoleIndices: number[] = [];
    if (options.includePowerGrid) {
      if (options.modularTileable) {
        const leftPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: 1.0,
          y: 1.2,
          z: fb.zBase,
          isModularEdge: true,
        });
        const rightPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: widthMeters - 1.0,
          y: 1.2,
          z: fb.zBase,
          isModularEdge: true,
        });
        floorPoleIndices.push(leftPoleIdx, rightPoleIdx);
        // Connect left edge pole <-> right edge pole directly across the blueprint!
        powerWires.push({
          id: `pw_${wIdx++}`,
          x1: powerPoles[leftPoleIdx].x,
          y1: powerPoles[leftPoleIdx].y,
          z1: fb.zBase + 4.5,
          x2: powerPoles[rightPoleIdx].x,
          y2: powerPoles[rightPoleIdx].y,
          z2: fb.zBase + 4.5,
          sourceIdx: leftPoleIdx,
          targetIdx: rightPoleIdx,
          targetIsPole: true,
        });
      } else {
        const midPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: widthMeters - 1.4,
          y: 1.4,
          z: fb.zBase,
        });
        floorPoleIndices.push(midPoleIdx);
      }

      // Connect vertically to previous floor's pole!
      if (fb.floorIndex > 0) {
        const prevFloorPoleIdx = powerPoles.findIndex((pp) => pp.floorIndex === fb.floorIndex - 1);
        const curPoleIdx = floorPoleIndices[0];
        if (prevFloorPoleIdx >= 0 && curPoleIdx !== undefined) {
          const pA = powerPoles[prevFloorPoleIdx];
          const pB = powerPoles[curPoleIdx];
          powerWires.push({
            id: `pw_${wIdx++}`,
            x1: pA.x,
            y1: pA.y,
            z1: pA.z + 4.5,
            x2: pB.x,
            y2: pB.y,
            z2: pB.z + 4.5,
            sourceIdx: prevFloorPoleIdx,
            targetIdx: curPoleIdx,
            targetIsPole: true,
          });
        }
      }
    }

    // Place every machine row on this floor
    for (const placed of fb.rows) {
      const { item, xOffset, yOffset } = placed;
      const { stage } = item;
      const gapX = 0.6;
      const machineCenterY = yOffset + 1.4 + stage.machineL / 2;
      const inManifoldY = yOffset + 0.55;
      const outManifoldY = yOffset + 1.4 + stage.machineL + 0.75;
      const primaryIn = stage.node.inputs[0];
      const primaryOut = stage.node.outputs[0];

      let prevInX: number | null = null;
      let prevOutX: number | null = null;
      let firstMachineX = xOffset + stage.machineW / 2;
      let lastMachineX = firstMachineX;

      for (let i = 0; i < item.machinesInRow; i++) {
        const globalMIdx = item.startIdx + i;
        const mx = Number((xOffset + stage.machineW / 2 + i * (stage.machineW + gapX)).toFixed(2));
        if (i === 0) firstMachineX = mx;
        lastMachineX = mx;

        const mArrayIdx = machines.length;
        const mClock = stage.clockPercents[globalMIdx] ?? 100;

        machines.push({
          id: `${stage.node.recipeId}_bm_${globalMIdx}`,
          recipeId: stage.node.recipeId,
          machineId: stage.node.machineId,
          recipeAssetPath: stage.recipeAssetPath,
          label: `${stage.machineLabel} #${globalMIdx + 1}`,
          recipeName: stage.recipeName,
          accentColor: stage.accentColor,
          floorIndex: fb.floorIndex,
          x: mx,
          y: Number(machineCenterY.toFixed(2)),
          z: fb.zBase,
          width: stage.machineW,
          length: stage.machineL,
          height: stage.machineH,
          clockPercent: mClock,
          somersloops: stage.node.somersloopsPerMachine,
          isPowerNode: stage.node.isPowerNode,
        });

        // Wire machine to nearest floor power pole
        if (options.includePowerGrid && floorPoleIndices.length > 0) {
          const poleIdx = floorPoleIndices[i % floorPoleIndices.length];
          const pole = powerPoles[poleIdx];
          powerWires.push({
            id: `pw_${wIdx++}`,
            x1: pole.x,
            y1: pole.y,
            z1: pole.z + 4.5,
            x2: mx,
            y2: machineCenterY,
            z2: fb.zBase + Math.min(stage.machineH * 0.75, 5.5),
            sourceIdx: poleIdx,
            targetIdx: mArrayIdx,
            targetIsPole: false,
          });
        }

        // Input Splitter Manifold along front of row
        if (primaryIn) {
          const inForm = GAME_DATA.items[primaryIn.itemId]?.form ?? 'solid';
          const inColor = get3DLaneColor(primaryIn.itemId, inForm, 1);
          const inMk =
            inForm === 'solid'
              ? getMinRequiredBeltMk(primaryIn.ratePerMin, profile.maxBeltMk)
              : getMinRequiredPipeMk(primaryIn.ratePerMin, profile.maxPipeMk);
          const inZ = fb.zBase + (inForm === 'solid' ? 1.1 : 1.8);

          if (item.machinesInRow > 1) {
            junctions.push({
              id: `bj_${jIdx++}`,
              kind: inForm === 'solid' ? 'splitter' : 'pipe-junction',
              itemId: primaryIn.itemId,
              form: inForm,
              color: inColor,
              floorIndex: fb.floorIndex,
              x: mx,
              y: inManifoldY,
              z: inZ,
            });
          }

          // Feeder drop from manifold into machine front port
          conduits.push({
            id: `bc_${cIdx++}`,
            kind: inForm === 'solid' ? 'belt' : 'pipe',
            itemId: primaryIn.itemId,
            itemName: t(GAME_DATA.items[primaryIn.itemId]?.name, locale),
            form: inForm,
            color: inColor,
            mk: inMk,
            ratePerMin: Number((primaryIn.ratePerMin / stage.node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: mx,
            y1: inManifoldY,
            z1: inZ,
            x2: mx,
            y2: machineCenterY - stage.machineL / 2,
            z2: inZ,
          });

          if (prevInX !== null) {
            conduits.push({
              id: `bc_${cIdx++}`,
              kind: inForm === 'solid' ? 'belt' : 'pipe',
              itemId: primaryIn.itemId,
              itemName: t(GAME_DATA.items[primaryIn.itemId]?.name, locale),
              form: inForm,
              color: inColor,
              mk: inMk,
              ratePerMin: primaryIn.ratePerMin,
              floorIndex: fb.floorIndex,
              x1: prevInX,
              y1: inManifoldY,
              z1: inZ,
              x2: mx,
              y2: inManifoldY,
              z2: inZ,
            });
          }
          prevInX = mx;
        }

        // Output Merger Manifold along rear of row
        if (primaryOut) {
          const outForm = GAME_DATA.items[primaryOut.itemId]?.form ?? 'solid';
          const outColor = get3DLaneColor(primaryOut.itemId, outForm, 1);
          const outMk =
            outForm === 'solid'
              ? getMinRequiredBeltMk(primaryOut.ratePerMin, profile.maxBeltMk)
              : getMinRequiredPipeMk(primaryOut.ratePerMin, profile.maxPipeMk);
          const outZ = fb.zBase + (outForm === 'solid' ? 1.1 : 1.8);

          if (item.machinesInRow > 1) {
            junctions.push({
              id: `bj_${jIdx++}`,
              kind: outForm === 'solid' ? 'merger' : 'pipe-junction',
              itemId: primaryOut.itemId,
              form: outForm,
              color: outColor,
              floorIndex: fb.floorIndex,
              x: mx,
              y: outManifoldY,
              z: outZ,
            });
          }

          conduits.push({
            id: `bc_${cIdx++}`,
            kind: outForm === 'solid' ? 'belt' : 'pipe',
            itemId: primaryOut.itemId,
            itemName: t(GAME_DATA.items[primaryOut.itemId]?.name, locale),
            form: outForm,
            color: outColor,
            mk: outMk,
            ratePerMin: Number((primaryOut.ratePerMin / stage.node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: mx,
            y1: machineCenterY + stage.machineL / 2,
            z1: outZ,
            x2: mx,
            y2: outManifoldY,
            z2: outZ,
          });

          if (prevOutX !== null) {
            conduits.push({
              id: `bc_${cIdx++}`,
              kind: outForm === 'solid' ? 'belt' : 'pipe',
              itemId: primaryOut.itemId,
              itemName: t(GAME_DATA.items[primaryOut.itemId]?.name, locale),
              form: outForm,
              color: outColor,
              mk: outMk,
              ratePerMin: primaryOut.ratePerMin,
              floorIndex: fb.floorIndex,
              x1: prevOutX,
              y1: outManifoldY,
              z1: outZ,
              x2: mx,
              y2: outManifoldY,
              z2: outZ,
            });
          }
          prevOutX = mx;
        }
      }

      if (!stageAnchors.has(stage.node.recipeId)) {
        stageAnchors.set(stage.node.recipeId, {
          recipeId: stage.node.recipeId,
          floorIndex: fb.floorIndex,
          zBase: fb.zBase,
          inX: firstMachineX,
          inY: inManifoldY,
          outX: lastMachineX,
          outY: outManifoldY,
        });
      }
    }
  }

  // 2. Connect Inter-Stage Belts & Vertical Conveyor Lifts (through the rear Lift Shaft!)
  let liftSlotCounter = 0;
  const shaftY = lengthMeters - 1.1;

  for (const edge of solveResult.edges) {
    const src = stageAnchors.get(edge.fromNodeId);
    const dst = stageAnchors.get(edge.toNodeId);
    if (!src || !dst) continue;

    const item = GAME_DATA.items[edge.itemId];
    const form = item?.form ?? 'solid';
    const color = get3DLaneColor(edge.itemId, form, 1);
    const mk =
      form === 'solid'
        ? getMinRequiredBeltMk(edge.ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(edge.ratePerMin, profile.maxPipeMk);
    const zOff = form === 'solid' ? 1.1 : 1.8;

    if (src.floorIndex === dst.floorIndex) {
      // Same-floor orthogonal connection!
      const z = src.zBase + zOff;
      const midY = (src.outY + dst.inY) / 2;
      conduits.push(
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: src.floorIndex,
          x1: src.outX,
          y1: src.outY,
          z1: z,
          x2: src.outX,
          y2: midY,
          z2: z,
        },
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: src.floorIndex,
          x1: src.outX,
          y1: midY,
          z1: z,
          x2: dst.inX,
          y2: midY,
          z2: z,
        },
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: dst.floorIndex,
          x1: dst.inX,
          y1: midY,
          z1: z,
          x2: dst.inX,
          y2: dst.inY,
          z2: z,
        }
      );
    } else {
      // Multi-floor connection -> Route out to Rear Lift Shaft, climb via REAL Conveyor Lift, route into upper floor!
      const liftX = Number(
        Math.max(2.2, Math.min(widthMeters - 2.2, 2.6 + (liftSlotCounter % Math.max(3, Math.floor((widthMeters - 4) / 2.4))) * 2.4)).toFixed(2)
      );
      liftSlotCounter++;

      const srcZ = src.zBase + zOff;
      const dstZ = dst.zBase + zOff;

      // Lower floor belt from src.out -> shaft (liftX, shaftY)
      conduits.push(
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: src.floorIndex,
          x1: src.outX,
          y1: src.outY,
          z1: srcZ,
          x2: liftX,
          y2: src.outY,
          z2: srcZ,
        },
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: src.floorIndex,
          x1: liftX,
          y1: src.outY,
          z1: srcZ,
          x2: liftX,
          y2: shaftY,
          z2: srcZ,
        }
      );

      // REAL VERTICAL CONVEYOR LIFT (or Pipe Riser) connecting floor -> floor!
      lifts.push({
        id: `bl_${lIdx++}`,
        itemId: edge.itemId,
        itemName: t(item?.name, locale),
        form,
        color,
        mk,
        ratePerMin: edge.ratePerMin,
        fromFloor: src.floorIndex,
        toFloor: dst.floorIndex,
        x: liftX,
        y: shaftY,
        zBottom: Math.min(srcZ, dstZ),
        zTop: Math.max(srcZ, dstZ),
        direction: dstZ >= srcZ ? 'up' : 'down',
      });

      // Upper floor belt from shaft (liftX, shaftY) -> dst.in
      conduits.push(
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: dst.floorIndex,
          x1: liftX,
          y1: shaftY,
          z1: dstZ,
          x2: dst.inX,
          y2: shaftY,
          z2: dstZ,
        },
        {
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          floorIndex: dst.floorIndex,
          x1: dst.inX,
          y1: shaftY,
          z1: dstZ,
          x2: dst.inX,
          y2: dst.inY,
          z2: dstZ,
        }
      );
    }
  }

  // 3. External Raw Input Ports & Modular Pass-Through Input/Output Buses!
  const rawInputsNeeded = solveResult.rawResources.filter((rr) => !options.includeExtractors);
  const beltCap = getBeltCapacity(profile.maxBeltMk);
  let maxModularChainCount = 8;

  rawInputsNeeded.forEach((rr, idx) => {
    const it = GAME_DATA.items[rr.itemId];
    const form = it?.form ?? 'solid';
    const color = get3DLaneColor(rr.itemId, form, 1);
    const mk =
      form === 'solid'
        ? getMinRequiredBeltMk(rr.ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(rr.ratePerMin, profile.maxPipeMk);
    const busY = 0.8 + idx * 0.9;
    const busZ = form === 'solid' ? 1.1 + idx * 0.9 : 2.1;

    if (form === 'solid' && rr.ratePerMin > 0) {
      maxModularChainCount = Math.min(
        maxModularChainCount,
        Math.max(1, Math.floor(beltCap / rr.ratePerMin))
      );
    }

    // Find first consumer stage anchor for this raw resource
    const firstConsumer = orderedNodes.find((n) => n.inputs.some((i) => i.itemId === rr.itemId));
    const consumerAnchor = firstConsumer ? stageAnchors.get(firstConsumer.recipeId) : undefined;

    if (options.modularTileable) {
      // Aligned LEFT (-X) -> RIGHT (+X) Pass-Through Bus so stamping copies side-by-side connects straight through!
      ports.push(
        {
          id: `pt_in_${idx}`,
          kind: 'pass-in',
          itemId: rr.itemId,
          label: `${t(it?.name, locale)} IN`,
          color,
          x: 0,
          y: busY,
          z: busZ,
          ratePerMin: rr.ratePerMin,
        },
        {
          id: `pt_out_${idx}`,
          kind: 'pass-out',
          itemId: rr.itemId,
          label: `${t(it?.name, locale)} →`,
          color,
          x: widthMeters,
          y: busY,
          z: busZ,
          ratePerMin: rr.ratePerMin,
        }
      );

      conduits.push({
        id: `bc_${cIdx++}`,
        kind: form === 'solid' ? 'belt' : 'pipe',
        itemId: rr.itemId,
        itemName: t(it?.name, locale),
        form,
        color,
        mk: profile.maxBeltMk, // Pass-through bus always uses maxBeltMk for maximum module chaining!
        ratePerMin: rr.ratePerMin,
        floorIndex: 0,
        x1: 0,
        y1: busY,
        z1: busZ,
        x2: widthMeters,
        y2: busY,
        z2: busZ,
        isPassThrough: true,
      });

      if (consumerAnchor) {
        junctions.push({
          id: `bj_${jIdx++}`,
          kind: form === 'solid' ? 'splitter' : 'pipe-junction',
          itemId: rr.itemId,
          form,
          color,
          floorIndex: 0,
          x: consumerAnchor.inX,
          y: busY,
          z: busZ,
        });
        conduits.push({
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: rr.itemId,
          itemName: t(it?.name, locale),
          form,
          color,
          mk,
          ratePerMin: rr.ratePerMin,
          floorIndex: 0,
          x1: consumerAnchor.inX,
          y1: busY,
          z1: busZ,
          x2: consumerAnchor.inX,
          y2: consumerAnchor.inY,
          z2: consumerAnchor.zBase + 1.1,
        });
      }
    } else {
      // Standard front intake port
      const intakeX = consumerAnchor?.inX ?? 4 + idx * 3;
      ports.push({
        id: `in_${idx}`,
        kind: 'input',
        itemId: rr.itemId,
        label: `${t(it?.name, locale)} (${rr.ratePerMin}/m)`,
        color,
        x: intakeX,
        y: 0,
        z: busZ,
        ratePerMin: rr.ratePerMin,
      });
      if (consumerAnchor) {
        conduits.push({
          id: `bc_${cIdx++}`,
          kind: form === 'solid' ? 'belt' : 'pipe',
          itemId: rr.itemId,
          itemName: t(it?.name, locale),
          form,
          color,
          mk,
          ratePerMin: rr.ratePerMin,
          floorIndex: 0,
          x1: intakeX,
          y1: 0,
          z1: busZ,
          x2: consumerAnchor.inX,
          y2: consumerAnchor.inY,
          z2: consumerAnchor.zBase + 1.1,
        });
      }
    }
  });

  // 4. Final Product Output + Optional Output Storage Container (Armazém) + Modular Output Collector Bus!
  const topFloor = floorBuckets[floorBuckets.length - 1];
  const primaryFinal = solveResult.finalOutputs[0];
  let storagesAdded = 0;

  if (primaryFinal && topFloor) {
    const outItem = GAME_DATA.items[primaryFinal.itemId];
    const outForm = outItem?.form ?? 'solid';
    const outColor = get3DLaneColor(primaryFinal.itemId, outForm, 1);
    const outMk = getMinRequiredBeltMk(primaryFinal.ratePerMin, profile.maxBeltMk);

    if (outForm === 'solid' && primaryFinal.ratePerMin > 0) {
      maxModularChainCount = Math.min(
        maxModularChainCount,
        Math.max(1, Math.floor(beltCap / primaryFinal.ratePerMin))
      );
    }

    const producerNode = [...orderedNodes]
      .reverse()
      .find((n) => n.outputs.some((o) => o.itemId === primaryFinal.itemId));
    const prodAnchor = producerNode ? stageAnchors.get(producerNode.recipeId) : undefined;

    if (options.includeOutputStorage && outForm === 'solid') {
      const storageClass =
        profile.maxTier >= 4 ? 'Build_StorageContainerMk2_C' : 'Build_StorageContainerMk1_C';
      const stW = 5;
      const stL = 8;
      const stH = storageClass === 'Build_StorageContainerMk2_C' ? 7 : 4;
      // Place output Storage Container neatly at ground floor front-right (or top floor corner if vertical tight)
      const stFloor = options.vertical && floorBuckets.length > 1 ? 0 : topFloor.floorIndex;
      const stZ = floorBuckets[stFloor]?.zBase ?? 0;
      const stX = widthMeters - stW / 2 - 1.2;
      const stY = lengthMeters - stL / 2 - 2.6;

      machines.push({
        id: `storage_out_0`,
        recipeId: 'STORAGE_OUT',
        machineId: storageClass,
        label: locale === 'pt-BR' ? 'Armazém de Saída' : 'Output Storage',
        recipeName: `${t(outItem?.name, locale)} (${primaryFinal.ratePerMin}/m)`,
        accentColor: '#10b981',
        floorIndex: stFloor,
        x: stX,
        y: stY,
        z: stZ,
        width: stW,
        length: stL,
        height: stH,
        clockPercent: 100,
        somersloops: 0,
        isStorage: true,
      });
      storagesAdded++;

      if (prodAnchor) {
        const srcZ = prodAnchor.zBase + 1.1;
        const dstZ = stZ + 1.1;
        if (prodAnchor.floorIndex !== stFloor) {
          // Return Lift DOWN from top floor directly into the ground-floor Output Storage Container!
          const downLiftX = widthMeters - 1.8;
          conduits.push({
            id: `bc_${cIdx++}`,
            kind: 'belt',
            itemId: primaryFinal.itemId,
            itemName: t(outItem?.name, locale),
            form: 'solid',
            color: outColor,
            mk: outMk,
            ratePerMin: primaryFinal.ratePerMin,
            floorIndex: prodAnchor.floorIndex,
            x1: prodAnchor.outX,
            y1: prodAnchor.outY,
            z1: srcZ,
            x2: downLiftX,
            y2: shaftY,
            z2: srcZ,
          });
          lifts.push({
            id: `bl_${lIdx++}`,
            itemId: primaryFinal.itemId,
            itemName: t(outItem?.name, locale),
            form: 'solid',
            color: outColor,
            mk: outMk,
            ratePerMin: primaryFinal.ratePerMin,
            fromFloor: prodAnchor.floorIndex,
            toFloor: stFloor,
            x: downLiftX,
            y: shaftY,
            zBottom: Math.min(srcZ, dstZ),
            zTop: Math.max(srcZ, dstZ),
            direction: 'down',
          });
          conduits.push({
            id: `bc_${cIdx++}`,
            kind: 'belt',
            itemId: primaryFinal.itemId,
            itemName: t(outItem?.name, locale),
            form: 'solid',
            color: outColor,
            mk: outMk,
            ratePerMin: primaryFinal.ratePerMin,
            floorIndex: stFloor,
            x1: downLiftX,
            y1: shaftY,
            z1: dstZ,
            x2: stX,
            y2: stY + stL / 2,
            z2: dstZ,
          });
        } else {
          conduits.push({
            id: `bc_${cIdx++}`,
            kind: 'belt',
            itemId: primaryFinal.itemId,
            itemName: t(outItem?.name, locale),
            form: 'solid',
            color: outColor,
            mk: outMk,
            ratePerMin: primaryFinal.ratePerMin,
            floorIndex: stFloor,
            x1: prodAnchor.outX,
            y1: prodAnchor.outY,
            z1: srcZ,
            x2: stX,
            y2: stY - stL / 2,
            z2: dstZ,
          });
        }
      }
    }

    if (options.modularTileable && outForm === 'solid') {
      // Aligned LEFT -> RIGHT Output Collector Bus (with Merger) at ground floor front!
      const outBusY = 2.0;
      const outBusZ = 2.4;
      conduits.push({
        id: `bc_${cIdx++}`,
        kind: 'belt',
        itemId: primaryFinal.itemId,
        itemName: t(outItem?.name, locale),
        form: 'solid',
        color: outColor,
        mk: profile.maxBeltMk,
        ratePerMin: primaryFinal.ratePerMin,
        floorIndex: 0,
        x1: 0,
        y1: outBusY,
        z1: outBusZ,
        x2: widthMeters,
        y2: outBusY,
        z2: outBusZ,
        isPassThrough: true,
      });
      junctions.push({
        id: `bj_${jIdx++}`,
        kind: 'merger',
        itemId: primaryFinal.itemId,
        form: 'solid',
        color: outColor,
        floorIndex: 0,
        x: widthMeters - 3.2,
        y: outBusY,
        z: outBusZ,
      });
      ports.push({
        id: `pt_final_out`,
        kind: 'output',
        itemId: primaryFinal.itemId,
        label: `${t(outItem?.name, locale)} OUT`,
        color: outColor,
        x: widthMeters,
        y: outBusY,
        z: outBusZ,
        ratePerMin: primaryFinal.ratePerMin,
      });
    }
  }

  const totalHeightMeters = floorBuckets.reduce((s, fb) => s + fb.floorHeight, 0);
  const maxDim = Math.max(widthMeters, lengthMeters, totalHeightMeters);
  const fitsDesignerMk: 1 | 2 | 3 | null =
    maxDim <= 32 ? 1 : maxDim <= 40 ? 2 : maxDim <= 48 ? 3 : null;
  const currentDesignerMeters = getBlueprintDesignerFoundations(profile.blueprintDesignerMk) * 8;
  const fitsCurrentDesigner = maxDim <= currentDesignerMeters;

  const floors: FactoryBlueprintFloorSummary[] = floorBuckets.map((fb) => ({
    floorIndex: fb.floorIndex,
    zBaseMeters: fb.zBase,
    floorHeightMeters: fb.floorHeight,
    stages: Array.from(new Set(fb.rows.map((r) => `${r.item.stage.machineLabel} — ${r.item.stage.recipeName}`))),
    machineCount: fb.rows.reduce((s, r) => s + r.item.machinesInRow, 0),
  }));

  const safeName =
    `FF_${factoryName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 22)}_${finalWFoundations}x${finalLFoundations}${
      options.vertical ? `_${floorBuckets.length}F` : '_Flat'
    }${options.modularTileable ? '_Mod' : ''}`;

  return {
    blueprintName: safeName,
    options,
    widthMeters,
    lengthMeters,
    totalHeightMeters,
    widthFoundations: finalWFoundations,
    lengthFoundations: finalLFoundations,
    floorCount: floorBuckets.length,
    floors,
    fitsDesignerMk,
    fitsCurrentDesigner,
    currentDesignerMeters,
    maxModularChainCount: Math.max(1, maxModularChainCount),
    foundations,
    machines,
    junctions,
    conduits,
    lifts,
    powerPoles,
    powerWires,
    ports,
    stats: {
      foundations: foundations.length,
      machines: machines.filter((m) => !m.isStorage).length,
      storages: storagesAdded,
      splitters: junctions.filter((j) => j.kind === 'splitter').length,
      mergers: junctions.filter((j) => j.kind === 'merger').length,
      pipeJunctions: junctions.filter((j) => j.kind === 'pipe-junction').length,
      belts: conduits.filter((c) => c.kind === 'belt').length,
      pipes: conduits.filter((c) => c.kind === 'pipe').length,
      lifts: lifts.length,
      powerPoles: powerPoles.length,
      powerWires: powerWires.length,
    },
  };
}

/**
 * Serializes a complete multi-floor / modular FactoryBlueprintPlan into real Satisfactory 1.0/1.1
 * binary `.sbp` + `.sbpcfg` files (verified by @etothepii/satisfactory-file-parser round-trip!).
 */
export async function buildFullFactorySbpBinary(
  plan: FactoryBlueprintPlan,
  profile: ProgressionProfile
): Promise<{ sbpBytes: Uint8Array; sbpcfgBytes: Uint8Array; blueprintName: string }> {
  const {
    BlueprintConfigVersion,
    BlueprintHeaderVersion,
    CompressionAlgorithmCode,
    Parser,
    SaveBodyChunks,
    SaveCustomVersion,
    SaveEntity: SaveEntityClass,
  } = await import('@etothepii/satisfactory-file-parser');

  const objects: SaveEntity[] = [];
  const recipeRefsSet = new Set<string>();

  // Center coordinates in Unreal cm relative to Blueprint Designer origin (0, 0, 0)
  const cx = (m: number) => (m - plan.widthMeters / 2) * 100;
  const cy = (m: number) => (m - plan.lengthMeters / 2) * 100;
  const cz = (m: number) => m * 100;

  const makeEntity = (
    typePath: string,
    instanceName: string,
    xCm: number,
    yCm: number,
    zCm: number,
    rotZ = 0
  ): SaveEntity => {
    const ent = new SaveEntityClass(
      typePath,
      '',
      ROOT_OBJ,
      `${ROOT_OBJ}:${instanceName}`
    );
    const half = (rotZ * Math.PI) / 360;
    ent.transform = {
      rotation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) },
      translation: { x: xCm, y: yCm, z: zCm },
      scale3d: { x: 1, y: 1, z: 1 },
    };
    ent.parentObject = {
      levelName: ROOT_OBJ,
      pathName: 'Persistent_Level:BuildableSubsystem',
    };
    return ent;
  };

  // 1. Multi-Floor Foundations
  plan.foundations.forEach((f, idx) => {
    objects.push(makeEntity(FOUNDATION_TYPE_PATH, `FF_Found_${idx}`, cx(f.x), cy(f.y), cz(f.z)));
  });

  // 2. Machines + Storage Containers (with recipe & exact clock pre-configured!)
  const machineInstanceNames: string[] = [];
  plan.machines.forEach((m, idx) => {
    const typePath = MACHINE_TYPE_PATHS[m.machineId];
    if (!typePath) {
      machineInstanceNames.push('');
      return;
    }
    const instName = `FF_Mach_${idx}`;
    machineInstanceNames.push(instName);
    const ent = makeEntity(typePath, instName, cx(m.x), cy(m.y), cz(m.z + 1));

    if (!m.isStorage) {
      if (m.clockPercent !== 100) {
        (ent.properties as any).mCurrentPotential = {
          name: 'mCurrentPotential',
          type: 'FloatProperty',
          propertyTagType: { name: 'FloatProperty', children: [] },
          value: Number((m.clockPercent / 100).toFixed(4)),
        };
      }
      if (m.recipeAssetPath) {
        recipeRefsSet.add(m.recipeAssetPath);
        (ent.properties as any).mCurrentRecipe = {
          name: 'mCurrentRecipe',
          type: 'ObjectProperty',
          propertyTagType: { name: 'ObjectProperty', children: [] },
          value: { levelName: '', pathName: m.recipeAssetPath },
        };
      }
    }
    objects.push(ent);
  });

  // 3. Splitters, Mergers & Pipe Junctions
  plan.junctions.forEach((j, idx) => {
    const tp =
      j.kind === 'splitter'
        ? SPLITTER_TYPE_PATH
        : j.kind === 'merger'
        ? MERGER_TYPE_PATH
        : PIPE_JUNCTION_TYPE_PATH;
    objects.push(makeEntity(tp, `FF_Junc_${idx}`, cx(j.x), cy(j.y), cz(j.z)));
  });

  // 4. Horizontal Belts & Pipes
  plan.conduits.forEach((c, idx) => {
    const isPipe = c.kind === 'pipe';
    const tp = isPipe
      ? PIPE_TYPE_PATHS[c.mk] || PIPE_TYPE_PATHS[1]
      : BELT_TYPE_PATHS[c.mk] || BELT_TYPE_PATHS[1];
    const ent = makeEntity(
      tp,
      `FF_Cond_${idx}`,
      cx((c.x1 + c.x2) / 2),
      cy((c.y1 + c.y2) / 2),
      cz((c.z1 + c.z2) / 2)
    );
    if (!isPipe) {
      (ent as any).specialProperties = { type: 'ConveyorSpecialProperties' };
    }
    objects.push(ent);
  });

  // 5. Vertical Conveyor Lifts (and Fluid Risers)!
  plan.lifts.forEach((l, idx) => {
    const isPipe = l.form !== 'solid';
    const tp = isPipe
      ? PIPE_TYPE_PATHS[l.mk] || PIPE_TYPE_PATHS[1]
      : LIFT_TYPE_PATHS[l.mk] || LIFT_TYPE_PATHS[1];
    const ent = makeEntity(tp, `FF_Lift_${idx}`, cx(l.x), cy(l.y), cz(l.zBottom));
    if (!isPipe) {
      (ent as any).specialProperties = { type: 'ConveyorSpecialProperties' };
    }
    objects.push(ent);
  });

  // 6. Power Poles & Inter-Floor Power Lines
  const poleInstanceNames: string[] = [];
  plan.powerPoles.forEach((p, idx) => {
    const instName = `FF_Pole_${idx}`;
    poleInstanceNames.push(instName);
    objects.push(makeEntity(POWER_POLE_TYPE_PATH, instName, cx(p.x), cy(p.y), cz(p.z + 1)));
  });

  plan.powerWires.forEach((w, idx) => {
    const srcPole = poleInstanceNames[w.sourceIdx];
    const dstInst = w.targetIsPole
      ? poleInstanceNames[w.targetIdx]
      : machineInstanceNames[w.targetIdx];
    if (!srcPole || !dstInst) return;

    const ent = makeEntity(
      POWER_LINE_TYPE_PATH,
      `FF_Wire_${idx}`,
      cx((w.x1 + w.x2) / 2),
      cy((w.y1 + w.y2) / 2),
      cz((w.z1 + w.z2) / 2)
    );
    (ent as any).specialProperties = {
      type: 'PowerLineSpecialProperties',
      source: { levelName: ROOT_OBJ, pathName: `${ROOT_OBJ}:${srcPole}.PowerConnection` },
      target: { levelName: ROOT_OBJ, pathName: `${ROOT_OBJ}:${dstInst}.PowerConnection` },
      sourceTranslation: { x: cx(w.x1), y: cy(w.y1), z: cz(w.z1) },
      targetTranslation: { x: cx(w.x2), y: cy(w.y2), z: cz(w.z2) },
    };
    objects.push(ent);
  });

  const designerDim = Math.max(
    getBlueprintDesignerFoundations(profile.blueprintDesignerMk),
    plan.widthFoundations,
    plan.lengthFoundations,
    Math.ceil(plan.totalHeightMeters / 8)
  );

  const blueprint: Blueprint = {
    name: plan.blueprintName,
    compressionInfo: {
      packageFileTag: 0x9e2a83c1,
      chunkHeaderVersion: SaveBodyChunks.HEADER_V2,
      maxUncompressedChunkContentSize: 131072,
      compressionAlgorithm: CompressionAlgorithmCode.ZLIB,
    },
    header: {
      headerVersion: BlueprintHeaderVersion.LatestVersion,
      saveVersion: SaveCustomVersion.Version1,
      buildVersion: 368883,
      designerDimension: { x: designerDim, y: designerDim, z: designerDim },
      itemCosts: [],
      recipeReferences: [...recipeRefsSet].map((pathName) => ({ levelName: '', pathName })),
    },
    config: {
      configVersion: BlueprintConfigVersion.RemovedMD5Hash,
      description: `FicsitFlow Full Blueprint (${plan.widthFoundations}x${plan.lengthFoundations}, ${plan.floorCount}F${
        plan.options.modularTileable ? ', Modular Tileable' : ''
      }) — ${plan.stats.machines} Machines, ${plan.stats.lifts} Lifts`,
      color: { r: 0.96, g: 0.62, b: 0.04, a: 1 },
      iconID: 0,
    },
    objects,
  };

  let headerChunk: Uint8Array = new Uint8Array(0);
  const bodyChunks: Uint8Array[] = [];
  const res = Parser.WriteBlueprintFiles(
    blueprint,
    (h) => {
      headerChunk = h;
    },
    (c) => {
      bodyChunks.push(c);
    }
  );

  const totalLen = headerChunk.length + bodyChunks.reduce((s, c) => s + c.length, 0);
  const sbpBytes = new Uint8Array(totalLen);
  sbpBytes.set(headerChunk, 0);
  let off = headerChunk.length;
  for (const ch of bodyChunks) {
    sbpBytes.set(ch, off);
    off += ch.length;
  }

  return {
    blueprintName: plan.blueprintName,
    sbpBytes,
    sbpcfgBytes: new Uint8Array(res.configFileBinary),
  };
}

/** Packages the full multi-floor / modular factory .sbp + .sbpcfg into a downloadable ZIP */
export async function exportFullFactorySingleBlueprintZip(
  plan: FactoryBlueprintPlan,
  profile: ProgressionProfile
): Promise<{ blob: Blob; fileName: string }> {
  const bin = await buildFullFactorySbpBinary(plan, profile);
  const zip = new JSZip();
  zip.file(`${bin.blueprintName}.sbp`, bin.sbpBytes);
  zip.file(`${bin.blueprintName}.sbpcfg`, bin.sbpcfgBytes);
  zip.file(
    'README_INSTALL.txt',
    [
      `FicsitFlow Blueprint Studio: ${bin.blueprintName}`,
      `Footprint: ${plan.widthFoundations}x${plan.lengthFoundations} Foundations (${plan.widthMeters}x${plan.lengthMeters}m) x ${plan.totalHeightMeters}m height (${plan.floorCount} floors)`,
      `Mode: ${plan.options.vertical ? 'Vertical Multi-Floor (with Conveyor Lifts)' : 'Flat Single-Floor'}${
        plan.options.modularTileable ? ` | Modular Tileable (up to ${plan.maxModularChainCount}x side-by-side on Belt Mk.${profile.maxBeltMk}!)` : ''
      }`,
      `Included: ${plan.stats.foundations} Foundations, ${plan.stats.machines} Machines (recipe + clock pre-set), ${plan.stats.storages} Output Storage, ${plan.stats.splitters} Splitters, ${plan.stats.mergers} Mergers, ${plan.stats.belts} Belts, ${plan.stats.lifts} Conveyor Lifts, ${plan.stats.powerPoles} Power Poles.`,
      '',
      'Floors:',
      ...plan.floors.map((f) => `  Floor ${f.floorIndex + 1} (Z=${f.zBaseMeters}m): ${f.stages.join(' + ')}`),
      '',
      'How to install in Satisfactory:',
      '1. Copy both .sbp and .sbpcfg into:',
      '   %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\<YourSessionName>\\',
      '2. Reload your save and open Build Menu -> Blueprints.',
    ].join('\r\n')
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, fileName: `${bin.blueprintName}.zip` };
}
