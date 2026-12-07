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
  /** Zero-clipping clean layout mode: guarantees 0 AABB overlaps across machines, belts, lifts & floors */
  noClipping: boolean;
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

export interface Bp3DFloorHole {
  id: string;
  floorIndex: number;
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface BlueprintClippingStats {
  machineMachineOverlaps: number;
  machineJunctionOverlaps: number;
  machineConduitOverlaps: number;
  machineLiftOverlaps: number;
  liftLiftOverlaps: number;
  roofOverlaps: number;
  totalOverlaps: number;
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
  /** True if footprint was auto-expanded in noClipping mode to fit real machine dimensions cleanly */
  autoExpandedForNoClipping: boolean;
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
  floorHoles: Bp3DFloorHole[];
  powerPoles: Bp3DPowerPole[];
  powerWires: Bp3DPowerWire[];
  ports: Bp3DPortMarker[];
  clippingStats: BlueprintClippingStats;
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
 * Exact 3D AABB Ray-Segment intersection helper.
 * Returns true if the 3D segment P1->P2 enters the open interior of box [minX,maxX] x [minY,maxY] x [minZ,maxZ].
 */
function segmentIntersectsBox(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number
): boolean {
  let tMin = 0;
  let tMax = 1;
  const checks: [number, number, number, number][] = [
    [x1, x2 - x1, minX, maxX],
    [y1, y2 - y1, minY, maxY],
    [z1, z2 - z1, minZ, maxZ],
  ];
  for (const [orig, dir, bMin, bMax] of checks) {
    if (Math.abs(dir) < 1e-6) {
      if (orig <= bMin || orig >= bMax) return false;
    } else {
      let t1 = (bMin - orig) / dir;
      let t2 = (bMax - orig) / dir;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin >= tMax - 1e-4) return false;
    }
  }
  return tMax > tMin + 1e-4;
}

/** Audits a planned blueprint for any 3D AABB overlaps (machines, splitters/mergers, belts, lifts, slabs) */
export function auditBlueprintClipping(
  machines: Bp3DMachine[],
  junctions: Bp3DJunction[],
  conduits: Bp3DBeltOrPipe[],
  lifts: Bp3DLift[],
  floors: FactoryBlueprintFloorSummary[]
): BlueprintClippingStats {
  let machineMachineOverlaps = 0;
  let machineJunctionOverlaps = 0;
  let machineConduitOverlaps = 0;
  let machineLiftOverlaps = 0;
  let liftLiftOverlaps = 0;
  let roofOverlaps = 0;

  const eps = 0.05;

  // 1. Machine vs Machine (and Storage)
  for (let i = 0; i < machines.length; i++) {
    const a = machines[i];
    const ax1 = a.x - a.width / 2 + eps;
    const ax2 = a.x + a.width / 2 - eps;
    const ay1 = a.y - a.length / 2 + eps;
    const ay2 = a.y + a.length / 2 - eps;
    const az1 = a.z + eps;
    const az2 = a.z + a.height - eps;

    // Roof clearance check against floor slab above
    const fl = floors[a.floorIndex];
    if (fl && a.floorIndex < floors.length - 1) {
      const nextFloorSlabBottom = fl.zBaseMeters + fl.floorHeightMeters - 0.55;
      if (a.z + a.height > nextFloorSlabBottom - 0.1) {
        roofOverlaps++;
      }
    }

    for (let j = i + 1; j < machines.length; j++) {
      const b = machines[j];
      if (a.floorIndex !== b.floorIndex) continue;
      const bx1 = b.x - b.width / 2 + eps;
      const bx2 = b.x + b.width / 2 - eps;
      const by1 = b.y - b.length / 2 + eps;
      const by2 = b.y + b.length / 2 - eps;
      const bz1 = b.z + eps;
      const bz2 = b.z + b.height - eps;
      if (ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1 && az1 < bz2 && az2 > bz1) {
        machineMachineOverlaps++;
      }
    }
  }

  // 2. Machine vs Splitter/Merger/Pipe Junction
  const jHalf = 0.85;
  for (const m of machines) {
    const mx1 = m.x - m.width / 2 + eps;
    const mx2 = m.x + m.width / 2 - eps;
    const my1 = m.y - m.length / 2 + eps;
    const my2 = m.y + m.length / 2 - eps;
    const mz1 = m.z;
    const mz2 = m.z + m.height;

    for (const j of junctions) {
      if (j.floorIndex !== m.floorIndex) continue;
      if (
        j.x + jHalf > mx1 &&
        j.x - jHalf < mx2 &&
        j.y + jHalf > my1 &&
        j.y - jHalf < my2 &&
        j.z + 0.75 > mz1 &&
        j.z - 0.75 < mz2
      ) {
        machineJunctionOverlaps++;
      }
    }

    // 3. Machine vs Horizontal Belt/Pipe segment (inset 0.25m on faces so port stubs touching face are valid)
    for (const c of conduits) {
      if (
        segmentIntersectsBox(
          c.x1,
          c.y1,
          c.z1,
          c.x2,
          c.y2,
          c.z2,
          m.x - m.width / 2 + 0.22,
          m.x + m.width / 2 - 0.22,
          m.y - m.length / 2 + 0.25,
          m.y + m.length / 2 - 0.25,
          m.z + 0.05,
          m.z + m.height - 0.05
        )
      ) {
        machineConduitOverlaps++;
      }
    }

    // 4. Machine vs Vertical Lift column
    const liftHalf = 0.75;
    for (const l of lifts) {
      if (
        l.x + liftHalf > mx1 &&
        l.x - liftHalf < mx2 &&
        l.y + liftHalf > my1 &&
        l.y - liftHalf < my2 &&
        l.zTop > mz1 + eps &&
        l.zBottom < mz2 - eps
      ) {
        machineLiftOverlaps++;
      }
    }
  }

  // 5. Lift vs Lift overlap
  for (let i = 0; i < lifts.length; i++) {
    for (let j = i + 1; j < lifts.length; j++) {
      const a = lifts[i];
      const b = lifts[j];
      const horizDist = Math.hypot(a.x - b.x, a.y - b.y);
      const zOverlap = a.zTop > b.zBottom + eps && a.zBottom < b.zTop - eps;
      if (horizDist < 1.65 && zOverlap) {
        liftLiftOverlaps++;
      }
    }
  }

  const totalOverlaps =
    machineMachineOverlaps +
    machineJunctionOverlaps +
    machineConduitOverlaps +
    machineLiftOverlaps +
    liftLiftOverlaps +
    roofOverlaps;

  return {
    machineMachineOverlaps,
    machineJunctionOverlaps,
    machineConduitOverlaps,
    machineLiftOverlaps,
    liftLiftOverlaps,
    roofOverlaps,
    totalOverlaps,
  };
}

/**
 * Plans an ENTIRE multi-stage Satisfactory factory blueprint — either stacked VERTICALLY
 * inside a compact target footprint (e.g. 3×3 or 4×4 with real Floor Slabs & Conveyor Lifts!)
 * OR laid out FLAT on 1 floor, with optional Modular Tileable Pass-Through Buses, Output Storage,
 * and a strict Zero-Clipping (`noClipping: true`) mode that guarantees 0 AABB overlaps!
 */
export function planFactoryBlueprint(
  solveResult: SolveResult,
  profile: ProgressionProfile,
  factoryName: string,
  options: FactoryBlueprintOptions,
  locale: Locale = 'pt-BR'
): FactoryBlueprintPlan {
  const noClip = options.noClipping !== false;
  const orderedNodes = topoSortSolvedNodes(solveResult, options.includeExtractors);
  const requestedW = Math.max(2, Math.min(6, Math.round(options.widthFoundations))) * 8;
  const requestedL = Math.max(2, Math.min(6, Math.round(options.lengthFoundations))) * 8;

  // Dedicated machine-free perimeter corridors!
  const leftCorridorX = noClip ? 3.2 : options.modularTileable ? 1.8 : 1.0;
  const rightCorridorX = noClip ? 3.2 : options.modularTileable ? 1.8 : 1.0;
  const frontBusReserveY = noClip
    ? options.modularTileable
      ? 4.4
      : 3.0
    : options.modularTileable
    ? 2.6
    : 1.4;
  const shaftReserveY = noClip
    ? options.vertical
      ? 4.0
      : 2.2
    : options.vertical
    ? 2.4
    : 1.0;

  const inAisle = noClip ? 2.8 : 1.4;
  const outAisle = noClip ? 2.8 : 1.4;
  const gapX = noClip ? 1.2 : 0.6;
  const shelfGapY = noClip ? 2.8 : 1.2;
  const rowGapX = noClip ? 2.2 : 1.4;

  // In noClipping mode, ensure the footprint can fit the widest & deepest machine at true real scale!
  let maxNeededW = 10;
  let maxNeededL = 10;
  for (const node of orderedNodes) {
    const m = GAME_DATA.machines[node.machineId];
    if (!m) continue;
    maxNeededW = Math.max(maxNeededW, m.dimensions.width);
    maxNeededL = Math.max(maxNeededL, m.dimensions.length);
  }
  const primaryFinal = solveResult.finalOutputs[0];
  const hasOutputStorage =
    options.includeOutputStorage &&
    Boolean(primaryFinal) &&
    (GAME_DATA.items[primaryFinal.itemId]?.form ?? 'solid') === 'solid';

  const storageClass =
    profile.maxTier >= 4 ? 'Build_StorageContainerMk2_C' : 'Build_StorageContainerMk1_C';
  const stW = 5;
  const stL = 8;
  const stH = storageClass === 'Build_StorageContainerMk2_C' ? 7 : 4;

  if (hasOutputStorage) {
    maxNeededW = Math.max(maxNeededW, stW);
    maxNeededL = Math.max(maxNeededL, stL);
  }

  let targetW = requestedW;
  let targetL = requestedL;
  let autoExpandedForNoClipping = false;

  if (noClip) {
    const minWForRealMachine = Math.ceil((maxNeededW + leftCorridorX + rightCorridorX + 0.4) / 8) * 8;
    const minLForRealMachine =
      Math.ceil((maxNeededL + inAisle + outAisle + frontBusReserveY + shaftReserveY + 0.4) / 8) * 8;
    if (minWForRealMachine > targetW) {
      targetW = minWForRealMachine;
      autoExpandedForNoClipping = true;
    }
    if (minLForRealMachine > targetL) {
      targetL = minLForRealMachine;
      autoExpandedForNoClipping = true;
    }
  }

  interface StageUnit {
    node?: SolvedNode;
    isStorageUnit?: boolean;
    recipeId: string;
    machineId: string;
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

  const usableW = Math.max(10, targetW - leftCorridorX - rightCorridorX);
  const usableL = Math.max(10, targetL - shaftReserveY - frontBusReserveY);

  interface RowPlacementItem {
    stage: StageUnit;
    machinesInRow: number;
    startIdx: number;
    rowWidth: number;
    rowDepth: number;
    rowHeight: number;
  }

  const allRowItems: RowPlacementItem[] = [];

  // In noClipping + vertical mode, reserve the Output Storage Container on Floor 0 first so it's
  // right at ground level AND guaranteed 0% overlap with all production machines!
  const buildStorageRowItem = (): RowPlacementItem => {
    const outItem = primaryFinal ? GAME_DATA.items[primaryFinal.itemId] : undefined;
    const stUnit: StageUnit = {
      isStorageUnit: true,
      recipeId: 'STORAGE_OUT',
      machineId: storageClass,
      machineW: stW,
      machineL: stL,
      machineH: stH,
      recipeName: primaryFinal
        ? `${t(outItem?.name, locale)} (${primaryFinal.ratePerMin}/m)`
        : 'Storage',
      machineLabel: locale === 'pt-BR' ? 'Armazém de Saída' : 'Output Storage',
      accentColor: '#10b981',
      rowCount: 1,
      clockPercents: [100],
    };
    return {
      stage: stUnit,
      machinesInRow: 1,
      startIdx: 0,
      rowWidth: stW,
      rowDepth: stL + inAisle + outAisle,
      rowHeight: stH,
    };
  };

  if (noClip && hasOutputStorage && options.vertical) {
    allRowItems.push(buildStorageRowItem());
  }

  for (const node of orderedNodes) {
    const m = GAME_DATA.machines[node.machineId];
    const r = GAME_DATA.recipes[node.recipeId];
    const extIt = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
    if (!m) continue;

    // Never compress machines in noClipping mode; only compress in compact mode when wider than target
    const mW = noClip ? m.dimensions.width : Math.min(usableW - 0.8, m.dimensions.width);
    const mL = noClip ? m.dimensions.length : Math.min(usableL - 2.6, m.dimensions.length);
    const mH = m.dimensions.height;
    const perRowMax = Math.max(1, Math.floor((usableW + gapX) / (mW + gapX)));

    const stage: StageUnit = {
      node,
      recipeId: node.recipeId,
      machineId: node.machineId,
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
        rowDepth: mL + inAisle + outAisle,
        rowHeight: mH,
      });
      startIdx += take;
      rem -= take;
    }
  }

  if (noClip && hasOutputStorage && !options.vertical) {
    allRowItems.push(buildStorageRowItem());
  }

  // Pack rows onto Floors (tracking shelfIndex so every shelf gets uniform machine-free front/rear aisles!)
  interface PlacedRow {
    item: RowPlacementItem;
    shelfIndex: number;
    yOffset: number;
    xOffset: number;
  }

  interface FloorBucket {
    floorIndex: number;
    zBase: number;
    floorHeight: number;
    rows: PlacedRow[];
    usedLength: number;
    usedWidth: number;
  }

  const floorBuckets: FloorBucket[] = [];
  const calcFloorHeight = (h: number) =>
    noClip ? Math.max(12, Math.ceil((h + 3.6) / 4) * 4) : Math.max(10, Math.ceil((h + 1.2) / 4) * 4);

  const startNewFloor = (idx: number, zBase: number): FloorBucket => ({
    floorIndex: idx,
    zBase,
    floorHeight: noClip ? 12 : 10,
    rows: [],
    usedLength: 0,
    usedWidth: 0,
  });

  if (options.vertical) {
    let cur = startNewFloor(0, 0);
    let curX = leftCorridorX;
    let curY = frontBusReserveY;
    let shelfIdx = 0;
    let shelfMaxDepth = 0;

    for (const row of allRowItems) {
      const canPlaceBeside =
        cur.rows.length > 0 &&
        curX + row.rowWidth <= targetW - rightCorridorX + 0.01 &&
        curY + Math.max(shelfMaxDepth, row.rowDepth) <= targetL - shaftReserveY + 0.01;

      if (canPlaceBeside) {
        cur.rows.push({ item: row, shelfIndex: shelfIdx, xOffset: curX, yOffset: curY });
        curX += row.rowWidth + rowGapX;
        shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
        cur.usedWidth = Math.max(cur.usedWidth, curX);
        cur.usedLength = Math.max(cur.usedLength, curY + shelfMaxDepth);
        cur.floorHeight = Math.max(cur.floorHeight, calcFloorHeight(row.rowHeight));
        continue;
      }

      const nextY = cur.rows.length === 0 ? frontBusReserveY : curY + shelfMaxDepth + shelfGapY;
      if (cur.rows.length > 0 && nextY + row.rowDepth > targetL - shaftReserveY + 0.01) {
        floorBuckets.push(cur);
        const nextZ = cur.zBase + cur.floorHeight;
        cur = startNewFloor(floorBuckets.length, nextZ);
        curX = leftCorridorX;
        curY = frontBusReserveY;
        shelfIdx = 0;
        shelfMaxDepth = 0;
      } else {
        if (cur.rows.length > 0) shelfIdx++;
        curX = leftCorridorX;
        curY = nextY;
        shelfMaxDepth = 0;
      }

      cur.rows.push({ item: row, shelfIndex: shelfIdx, xOffset: curX, yOffset: curY });
      curX += row.rowWidth + rowGapX;
      shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
      cur.usedWidth = Math.max(cur.usedWidth, curX);
      cur.usedLength = Math.max(cur.usedLength, curY + shelfMaxDepth);
      cur.floorHeight = Math.max(cur.floorHeight, calcFloorHeight(row.rowHeight));
    }
    if (cur.rows.length > 0 || floorBuckets.length === 0) {
      floorBuckets.push(cur);
    }
  } else {
    // FLAT MODE (1 Single Floor)
    const flat = startNewFloor(0, 0);
    const flatMaxW = Math.max(targetW, 32);
    let curX = leftCorridorX;
    let curY = frontBusReserveY;
    let shelfIdx = 0;
    let shelfMaxDepth = 0;

    for (const row of allRowItems) {
      if (curX > leftCorridorX && curX + row.rowWidth > flatMaxW - rightCorridorX) {
        shelfIdx++;
        curX = leftCorridorX;
        curY += shelfMaxDepth + shelfGapY;
        shelfMaxDepth = 0;
      }
      flat.rows.push({ item: row, shelfIndex: shelfIdx, xOffset: curX, yOffset: curY });
      curX += row.rowWidth + rowGapX;
      shelfMaxDepth = Math.max(shelfMaxDepth, row.rowDepth);
      flat.usedWidth = Math.max(flat.usedWidth, curX + rightCorridorX);
      flat.usedLength = Math.max(flat.usedLength, curY + shelfMaxDepth + shaftReserveY);
      flat.floorHeight = Math.max(flat.floorHeight, calcFloorHeight(row.rowHeight));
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
        Math.ceil(((floorBuckets[0]?.usedLength ?? targetL) + (!noClip && hasOutputStorage ? 7 : 0)) / 8)
      );
  const widthMeters = finalWFoundations * 8;
  const lengthMeters = finalLFoundations * 8;

  // Build exact 3D Entities
  const foundations: Bp3DFoundation[] = [];
  const machines: Bp3DMachine[] = [];
  const junctions: Bp3DJunction[] = [];
  const conduits: Bp3DBeltOrPipe[] = [];
  const lifts: Bp3DLift[] = [];
  const floorHoles: Bp3DFloorHole[] = [];
  const powerPoles: Bp3DPowerPole[] = [];
  const powerWires: Bp3DPowerWire[] = [];
  const ports: Bp3DPortMarker[] = [];

  let fIdx = 0;
  let jIdx = 0;
  let cIdx = 0;
  let lIdx = 0;
  let hIdx = 0;
  let pIdx = 0;
  let wIdx = 0;

  interface StageAnchor {
    recipeId: string;
    floorIndex: number;
    shelfIndex: number;
    zBase: number;
    inX: number;
    inY: number;
    outX: number;
    outY: number;
    hasLeftSibling: boolean;
    hasRightSibling: boolean;
  }
  const stageAnchors = new Map<string, StageAnchor>();
  let storageAnchor: StageAnchor | undefined;
  let storagesAdded = 0;

  // Per-floor side corridor lane allocators (so belts never share the same corridor track!)
  const floorRightLaneCount = new Map<number, number>();
  const floorLeftLaneCount = new Map<number, number>();
  const allocRightLaneX = (floorIdx: number) => {
    const n = floorRightLaneCount.get(floorIdx) ?? 0;
    floorRightLaneCount.set(floorIdx, n + 1);
    return Number((widthMeters - 0.85 - (n % 3) * 0.85).toFixed(2));
  };
  const allocLeftLaneX = (floorIdx: number) => {
    const n = floorLeftLaneCount.get(floorIdx) ?? 0;
    floorLeftLaneCount.set(floorIdx, n + 1);
    return Number((0.85 + (n % 3) * 0.85).toFixed(2));
  };

  // Helper to append a clean polyline of orthogonal horizontal conduit segments
  const pushConduitPolyline = (
    pts: [number, number, number][],
    meta: {
      kind: 'belt' | 'pipe';
      itemId: string;
      itemName: string;
      form: ItemForm;
      color: string;
      mk: number;
      ratePerMin: number;
      floorIndex: number;
      isPassThrough?: boolean;
    }
  ) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1, z1] = pts[i];
      const [x2, y2, z2] = pts[i + 1];
      if (Math.hypot(x2 - x1, y2 - y1, z2 - z1) < 0.05) continue;
      conduits.push({
        id: `bc_${cIdx++}`,
        ...meta,
        x1: Number(x1.toFixed(2)),
        y1: Number(y1.toFixed(2)),
        z1: Number(z1.toFixed(2)),
        x2: Number(x2.toFixed(2)),
        y2: Number(y2.toFixed(2)),
        z2: Number(z2.toFixed(2)),
      });
    }
  };

  // Helper to push a Lift + Floor Hole collars on every intermediate slab it passes through!
  const pushLiftWithHoles = (liftData: Omit<Bp3DLift, 'id'>) => {
    lifts.push({ id: `bl_${lIdx++}`, ...liftData });
    const loFloor = Math.min(liftData.fromFloor, liftData.toFloor);
    const hiFloor = Math.max(liftData.fromFloor, liftData.toFloor);
    for (let fl = loFloor + 1; fl <= hiFloor; fl++) {
      const zSlab = floorBuckets[fl]?.zBase;
      if (zSlab !== undefined) {
        floorHoles.push({
          id: `fh_${hIdx++}`,
          floorIndex: fl,
          x: liftData.x,
          y: liftData.y,
          z: zSlab,
          color: liftData.color,
        });
      }
    }
  };

  // 1. Place Floor Foundations, Machines, Internal Row Manifolds, and Floor Power Poles
  for (const fb of floorBuckets) {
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

    // Floor Power Poles (cleanly in Front/Side corridor, overhead wire height in noClipping mode!)
    const floorPoleIndices: number[] = [];
    const poleTopOffset = noClip ? Math.max(6.2, fb.floorHeight - 1.6) : 4.5;
    const poleY = noClip ? 0.6 : 1.2;

    if (options.includePowerGrid) {
      if (options.modularTileable) {
        const leftPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: 0.75,
          y: poleY,
          z: fb.zBase,
          isModularEdge: true,
        });
        const rightPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: widthMeters - 0.75,
          y: poleY,
          z: fb.zBase,
          isModularEdge: true,
        });
        floorPoleIndices.push(leftPoleIdx, rightPoleIdx);
        powerWires.push({
          id: `pw_${wIdx++}`,
          x1: powerPoles[leftPoleIdx].x,
          y1: powerPoles[leftPoleIdx].y,
          z1: fb.zBase + poleTopOffset,
          x2: powerPoles[rightPoleIdx].x,
          y2: powerPoles[rightPoleIdx].y,
          z2: fb.zBase + poleTopOffset,
          sourceIdx: leftPoleIdx,
          targetIdx: rightPoleIdx,
          targetIsPole: true,
        });
      } else {
        const midPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          x: widthMeters - 0.85,
          y: poleY,
          z: fb.zBase,
        });
        floorPoleIndices.push(midPoleIdx);
      }

      if (fb.floorIndex > 0) {
        const prevFloorPoleIdx = powerPoles.findIndex((pp) => pp.floorIndex === fb.floorIndex - 1);
        const curPoleIdx = floorPoleIndices[0];
        if (prevFloorPoleIdx >= 0 && curPoleIdx !== undefined) {
          const pA = powerPoles[prevFloorPoleIdx];
          const pB = powerPoles[curPoleIdx];
          const prevPoleTop = noClip
            ? Math.max(6.2, (floorBuckets[fb.floorIndex - 1]?.floorHeight ?? 12) - 1.6)
            : 4.5;
          powerWires.push({
            id: `pw_${wIdx++}`,
            x1: pA.x,
            y1: pA.y,
            z1: pA.z + prevPoleTop,
            x2: pB.x,
            y2: pB.y,
            z2: pB.z + poleTopOffset,
            sourceIdx: prevFloorPoleIdx,
            targetIdx: curPoleIdx,
            targetIsPole: true,
          });
        }
      }
    }

    // Compute uniform shelf maximum machine length per shelfIndex so ALL aisles on a shelf align cleanly!
    const shelfMaxMachineL = new Map<number, number>();
    const shelfRowsMap = new Map<number, PlacedRow[]>();
    for (const placed of fb.rows) {
      shelfMaxMachineL.set(
        placed.shelfIndex,
        Math.max(shelfMaxMachineL.get(placed.shelfIndex) ?? 0, placed.item.stage.machineL)
      );
      const list = shelfRowsMap.get(placed.shelfIndex) ?? [];
      list.push(placed);
      shelfRowsMap.set(placed.shelfIndex, list);
    }

    for (const placed of fb.rows) {
      const { item, xOffset, yOffset, shelfIndex } = placed;
      const { stage } = item;
      const shelfL = noClip ? (shelfMaxMachineL.get(shelfIndex) ?? stage.machineL) : stage.machineL;
      const siblings = shelfRowsMap.get(shelfIndex) ?? [];
      const siblingIdx = siblings.indexOf(placed);
      const hasLeftSibling = siblingIdx > 0;
      const hasRightSibling = siblingIdx >= 0 && siblingIdx < siblings.length - 1;

      const machineFrontY = yOffset + inAisle;
      const machineCenterY = machineFrontY + stage.machineL / 2;
      const inManifoldY = noClip ? yOffset + 0.9 : yOffset + 0.55;
      const outManifoldY = noClip
        ? machineFrontY + shelfL + 1.9
        : machineFrontY + stage.machineL + 0.75;

      // Reserved Output Storage slot (noClipping mode!)
      if (stage.isStorageUnit) {
        const sx = Number((xOffset + stage.machineW / 2).toFixed(2));
        const sy = Number(machineCenterY.toFixed(2));
        machines.push({
          id: `storage_out_0`,
          recipeId: 'STORAGE_OUT',
          machineId: stage.machineId,
          label: stage.machineLabel,
          recipeName: stage.recipeName,
          accentColor: '#10b981',
          floorIndex: fb.floorIndex,
          x: sx,
          y: sy,
          z: fb.zBase,
          width: stage.machineW,
          length: stage.machineL,
          height: stage.machineH,
          clockPercent: 100,
          somersloops: 0,
          isStorage: true,
        });
        storagesAdded++;
        storageAnchor = {
          recipeId: 'STORAGE_OUT',
          floorIndex: fb.floorIndex,
          shelfIndex,
          zBase: fb.zBase,
          inX: sx,
          inY: inManifoldY,
          outX: sx,
          outY: outManifoldY,
          hasLeftSibling,
          hasRightSibling,
        };
        continue;
      }

      const node = stage.node!;
      const primaryIn = node.inputs[0];
      const primaryOut = node.outputs[0];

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
          id: `${node.recipeId}_bm_${globalMIdx}`,
          recipeId: node.recipeId,
          machineId: node.machineId,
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
          somersloops: node.somersloopsPerMachine,
          isPowerNode: node.isPowerNode,
        });

        if (options.includePowerGrid && floorPoleIndices.length > 0) {
          const poleIdx = floorPoleIndices[i % floorPoleIndices.length];
          const pole = powerPoles[poleIdx];
          powerWires.push({
            id: `pw_${wIdx++}`,
            x1: pole.x,
            y1: pole.y,
            z1: pole.z + poleTopOffset,
            x2: mx,
            y2: machineCenterY,
            z2: fb.zBase + stage.machineH + (noClip ? 0.35 : -0.4),
            sourceIdx: poleIdx,
            targetIdx: mArrayIdx,
            targetIsPole: false,
          });
        }

        // Input Splitter Manifold along front aisle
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

          conduits.push({
            id: `bc_${cIdx++}`,
            kind: inForm === 'solid' ? 'belt' : 'pipe',
            itemId: primaryIn.itemId,
            itemName: t(GAME_DATA.items[primaryIn.itemId]?.name, locale),
            form: inForm,
            color: inColor,
            mk: inMk,
            ratePerMin: Number((primaryIn.ratePerMin / node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: mx,
            y1: inManifoldY,
            z1: inZ,
            x2: mx,
            y2: Number(machineFrontY.toFixed(2)),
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

        // Output Merger Manifold along rear aisle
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
            ratePerMin: Number((primaryOut.ratePerMin / node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: mx,
            y1: Number((machineFrontY + stage.machineL).toFixed(2)),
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

      if (!stageAnchors.has(node.recipeId)) {
        stageAnchors.set(node.recipeId, {
          recipeId: node.recipeId,
          floorIndex: fb.floorIndex,
          shelfIndex,
          zBase: fb.zBase,
          inX: firstMachineX,
          inY: inManifoldY,
          outX: lastMachineX,
          outY: outManifoldY,
          hasLeftSibling,
          hasRightSibling,
        });
      }
    }
  }

  // 2. Connect Inter-Stage Belts & Vertical Conveyor Lifts!
  let liftSlotCounter = 0;
  const shaftY = noClip ? lengthMeters - 1.35 : lengthMeters - 1.1;
  const shaftApproachY = lengthMeters - 2.95;

  const allocLiftPos = (): { x: number; y: number } => {
    const slot = liftSlotCounter++;
    if (!noClip) {
      const lx = Number(
        Math.max(
          2.2,
          Math.min(widthMeters - 2.2, 2.6 + (slot % Math.max(3, Math.floor((widthMeters - 4) / 2.4))) * 2.4)
        ).toFixed(2)
      );
      return { x: lx, y: shaftY };
    }
    const usableLiftSpan = Math.max(4, widthMeters - leftCorridorX - rightCorridorX - 1.0);
    const spacing = 2.4;
    const perRow = Math.max(2, Math.floor(usableLiftSpan / spacing) + 1);
    const col = slot % perRow;
    const row = Math.floor(slot / perRow);
    const lx = Number(Math.min(widthMeters - rightCorridorX - 0.6, leftCorridorX + 0.8 + col * spacing).toFixed(2));
    const ly = Number(Math.max(lengthMeters - shaftReserveY + 0.9, shaftY - row * 1.9).toFixed(2));
    return { x: lx, y: ly };
  };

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
    const metaBase = {
      kind: (form === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
      itemId: edge.itemId,
      itemName: t(item?.name, locale),
      form,
      color,
      mk,
      ratePerMin: edge.ratePerMin,
    };

    if (src.floorIndex === dst.floorIndex) {
      const z = src.zBase + zOff;
      if (!noClip) {
        const midY = (src.outY + dst.inY) / 2;
        pushConduitPolyline(
          [
            [src.outX, src.outY, z],
            [src.outX, midY, z],
            [dst.inX, midY, z],
            [dst.inX, dst.inY, z],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
      } else if (dst.shelfIndex === src.shelfIndex + 1 && dst.inY > src.outY + 0.6) {
        // Direct clean corridor right between two consecutive shelves (100% machine-free!)
        const midY = Number(((src.outY + dst.inY) / 2).toFixed(2));
        pushConduitPolyline(
          [
            [src.outX, src.outY, z],
            [src.outX, midY, z],
            [dst.inX, midY, z],
            [dst.inX, dst.inY, z],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
      } else {
        // Route strictly around the dedicated Right Side Corridor (zero machine overlap!)
        const laneX = allocRightLaneX(src.floorIndex);
        const outTravelY = src.hasRightSibling ? src.outY + 1.15 : src.outY;
        const inTravelY = dst.hasLeftSibling || dst.hasRightSibling ? dst.inY - 1.15 : dst.inY;
        pushConduitPolyline(
          [
            [src.outX, src.outY, z],
            [src.outX, outTravelY, z],
            [laneX, outTravelY, z],
            [laneX, inTravelY, z],
            [dst.inX, inTravelY, z],
            [dst.inX, dst.inY, z],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
      }
    } else {
      // Multi-floor connection via Rear Lift Shaft + REAL Vertical Conveyor Lift!
      const liftPos = allocLiftPos();
      const srcZ = src.zBase + zOff;
      const dstZ = dst.zBase + zOff;

      if (!noClip) {
        pushConduitPolyline(
          [
            [src.outX, src.outY, srcZ],
            [liftPos.x, src.outY, srcZ],
            [liftPos.x, liftPos.y, srcZ],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
        pushLiftWithHoles({
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          fromFloor: src.floorIndex,
          toFloor: dst.floorIndex,
          x: liftPos.x,
          y: liftPos.y,
          zBottom: Math.min(srcZ, dstZ),
          zTop: Math.max(srcZ, dstZ),
          direction: dstZ >= srcZ ? 'up' : 'down',
        });
        pushConduitPolyline(
          [
            [liftPos.x, liftPos.y, dstZ],
            [dst.inX, liftPos.y, dstZ],
            [dst.inX, dst.inY, dstZ],
          ],
          { ...metaBase, floorIndex: dst.floorIndex }
        );
      } else {
        // ZERO-CLIPPING PERIMETER ROUTING:
        // 1) Source floor: src.out -> clear rear aisle -> Right Corridor -> Rear Lift Shaft -> Lift!
        const srcRightX = allocRightLaneX(src.floorIndex);
        const outTravelY = src.hasRightSibling ? src.outY + 1.15 : src.outY;
        pushConduitPolyline(
          [
            [src.outX, src.outY, srcZ],
            [src.outX, outTravelY, srcZ],
            [srcRightX, outTravelY, srcZ],
            [srcRightX, shaftApproachY, srcZ],
            [liftPos.x, shaftApproachY, srcZ],
            [liftPos.x, liftPos.y, srcZ],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );

        // 2) Vertical Conveyor Lift + Floor Hole Collars
        pushLiftWithHoles({
          itemId: edge.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: edge.ratePerMin,
          fromFloor: src.floorIndex,
          toFloor: dst.floorIndex,
          x: liftPos.x,
          y: liftPos.y,
          zBottom: Math.min(srcZ, dstZ),
          zTop: Math.max(srcZ, dstZ),
          direction: dstZ >= srcZ ? 'up' : 'down',
        });

        // 3) Destination floor: Lift -> Rear Lift Shaft -> Left Corridor -> clear front aisle -> dst.in!
        const dstLeftX = allocLeftLaneX(dst.floorIndex);
        const inTravelY = dst.hasLeftSibling ? dst.inY - 1.15 : dst.inY;
        pushConduitPolyline(
          [
            [liftPos.x, liftPos.y, dstZ],
            [liftPos.x, shaftApproachY, dstZ],
            [dstLeftX, shaftApproachY, dstZ],
            [dstLeftX, inTravelY, dstZ],
            [dst.inX, inTravelY, dstZ],
            [dst.inX, dst.inY, dstZ],
          ],
          { ...metaBase, floorIndex: dst.floorIndex }
        );
      }
    }
  }

  // 3. External Raw Input Ports & Modular Pass-Through Input Buses!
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
    const busY = noClip ? 1.1 : 0.8 + idx * 0.9;
    const busZ = form === 'solid' ? 1.1 + idx * (noClip ? 1.35 : 0.9) : 2.1 + idx * 1.1;

    if (form === 'solid' && rr.ratePerMin > 0) {
      maxModularChainCount = Math.min(
        maxModularChainCount,
        Math.max(1, Math.floor(beltCap / rr.ratePerMin))
      );
    }

    const firstConsumer = orderedNodes.find((n) => n.inputs.some((i) => i.itemId === rr.itemId));
    const consumerAnchor = firstConsumer ? stageAnchors.get(firstConsumer.recipeId) : undefined;
    const metaBase = {
      kind: (form === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
      itemId: rr.itemId,
      itemName: t(it?.name, locale),
      form,
      color,
      mk,
      ratePerMin: rr.ratePerMin,
    };

    if (options.modularTileable) {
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
        ...metaBase,
        mk: profile.maxBeltMk,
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
        const tapX = noClip ? allocLeftLaneX(0) : consumerAnchor.inX;
        junctions.push({
          id: `bj_${jIdx++}`,
          kind: form === 'solid' ? 'splitter' : 'pipe-junction',
          itemId: rr.itemId,
          form,
          color,
          floorIndex: 0,
          x: tapX,
          y: busY,
          z: busZ,
        });

        if (!noClip) {
          conduits.push({
            id: `bc_${cIdx++}`,
            ...metaBase,
            floorIndex: 0,
            x1: consumerAnchor.inX,
            y1: busY,
            z1: busZ,
            x2: consumerAnchor.inX,
            y2: consumerAnchor.inY,
            z2: consumerAnchor.zBase + 1.1,
          });
        } else if (consumerAnchor.floorIndex === 0) {
          const inTravelY = consumerAnchor.hasLeftSibling ? consumerAnchor.inY - 1.15 : consumerAnchor.inY;
          pushConduitPolyline(
            [
              [tapX, busY, busZ],
              [tapX, inTravelY, consumerAnchor.zBase + 1.1],
              [consumerAnchor.inX, inTravelY, consumerAnchor.zBase + 1.1],
              [consumerAnchor.inX, consumerAnchor.inY, consumerAnchor.zBase + 1.1],
            ],
            { ...metaBase, floorIndex: 0 }
          );
        } else {
          // Consumer is on an upper floor -> route cleanly along Left Corridor to Lift Shaft and climb!
          const liftPos = allocLiftPos();
          const dstZ = consumerAnchor.zBase + (form === 'solid' ? 1.1 : 1.8);
          pushConduitPolyline(
            [
              [tapX, busY, busZ],
              [tapX, shaftApproachY, 1.1],
              [liftPos.x, shaftApproachY, 1.1],
              [liftPos.x, liftPos.y, 1.1],
            ],
            { ...metaBase, floorIndex: 0 }
          );
          pushLiftWithHoles({
            itemId: rr.itemId,
            itemName: t(it?.name, locale),
            form,
            color,
            mk,
            ratePerMin: rr.ratePerMin,
            fromFloor: 0,
            toFloor: consumerAnchor.floorIndex,
            x: liftPos.x,
            y: liftPos.y,
            zBottom: 1.1,
            zTop: dstZ,
            direction: 'up',
          });
          const upperLeftX = allocLeftLaneX(consumerAnchor.floorIndex);
          const inTravelY = consumerAnchor.hasLeftSibling ? consumerAnchor.inY - 1.15 : consumerAnchor.inY;
          pushConduitPolyline(
            [
              [liftPos.x, liftPos.y, dstZ],
              [liftPos.x, shaftApproachY, dstZ],
              [upperLeftX, shaftApproachY, dstZ],
              [upperLeftX, inTravelY, dstZ],
              [consumerAnchor.inX, inTravelY, dstZ],
              [consumerAnchor.inX, consumerAnchor.inY, dstZ],
            ],
            { ...metaBase, floorIndex: consumerAnchor.floorIndex }
          );
        }
      }
    } else {
      // Standard front intake port
      const intakeX = noClip ? allocLeftLaneX(0) : consumerAnchor?.inX ?? 4 + idx * 3;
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
        if (!noClip) {
          conduits.push({
            id: `bc_${cIdx++}`,
            ...metaBase,
            floorIndex: 0,
            x1: intakeX,
            y1: 0,
            z1: busZ,
            x2: consumerAnchor.inX,
            y2: consumerAnchor.inY,
            z2: consumerAnchor.zBase + 1.1,
          });
        } else if (consumerAnchor.floorIndex === 0) {
          const inTravelY = consumerAnchor.hasLeftSibling ? consumerAnchor.inY - 1.15 : consumerAnchor.inY;
          pushConduitPolyline(
            [
              [intakeX, 0, busZ],
              [intakeX, inTravelY, 1.1],
              [consumerAnchor.inX, inTravelY, 1.1],
              [consumerAnchor.inX, consumerAnchor.inY, 1.1],
            ],
            { ...metaBase, floorIndex: 0 }
          );
        } else {
          const liftPos = allocLiftPos();
          const dstZ = consumerAnchor.zBase + (form === 'solid' ? 1.1 : 1.8);
          pushConduitPolyline(
            [
              [intakeX, 0, busZ],
              [intakeX, shaftApproachY, 1.1],
              [liftPos.x, shaftApproachY, 1.1],
              [liftPos.x, liftPos.y, 1.1],
            ],
            { ...metaBase, floorIndex: 0 }
          );
          pushLiftWithHoles({
            itemId: rr.itemId,
            itemName: t(it?.name, locale),
            form,
            color,
            mk,
            ratePerMin: rr.ratePerMin,
            fromFloor: 0,
            toFloor: consumerAnchor.floorIndex,
            x: liftPos.x,
            y: liftPos.y,
            zBottom: 1.1,
            zTop: dstZ,
            direction: 'up',
          });
          const upperLeftX = allocLeftLaneX(consumerAnchor.floorIndex);
          const inTravelY = consumerAnchor.hasLeftSibling ? consumerAnchor.inY - 1.15 : consumerAnchor.inY;
          pushConduitPolyline(
            [
              [liftPos.x, liftPos.y, dstZ],
              [liftPos.x, shaftApproachY, dstZ],
              [upperLeftX, shaftApproachY, dstZ],
              [upperLeftX, inTravelY, dstZ],
              [consumerAnchor.inX, inTravelY, dstZ],
              [consumerAnchor.inX, consumerAnchor.inY, dstZ],
            ],
            { ...metaBase, floorIndex: consumerAnchor.floorIndex }
          );
        }
      }
    }
  });

  // 4. Final Product Output + Output Storage Container + Modular Output Collector Bus!
  const topFloor = floorBuckets[floorBuckets.length - 1];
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
    const outMeta = {
      kind: 'belt' as const,
      itemId: primaryFinal.itemId,
      itemName: t(outItem?.name, locale),
      form: 'solid' as ItemForm,
      color: outColor,
      mk: outMk,
      ratePerMin: primaryFinal.ratePerMin,
    };

    if (hasOutputStorage) {
      if (noClip && storageAnchor) {
        // Storage Container was ALREADY packed cleanly in Floor 0 (0 overlap!) -> wire it cleanly!
        const stFrontPortY = storageAnchor.inY + (inAisle - 0.9);
        if (prodAnchor) {
          const srcZ = prodAnchor.zBase + 1.1;
          const dstZ = storageAnchor.zBase + 1.1;
          if (prodAnchor.floorIndex !== storageAnchor.floorIndex) {
            const liftPos = allocLiftPos();
            const srcRightX = allocRightLaneX(prodAnchor.floorIndex);
            const outTravelY = prodAnchor.hasRightSibling ? prodAnchor.outY + 1.15 : prodAnchor.outY;
            pushConduitPolyline(
              [
                [prodAnchor.outX, prodAnchor.outY, srcZ],
                [prodAnchor.outX, outTravelY, srcZ],
                [srcRightX, outTravelY, srcZ],
                [srcRightX, shaftApproachY, srcZ],
                [liftPos.x, shaftApproachY, srcZ],
                [liftPos.x, liftPos.y, srcZ],
              ],
              { ...outMeta, floorIndex: prodAnchor.floorIndex }
            );
            pushLiftWithHoles({
              itemId: primaryFinal.itemId,
              itemName: t(outItem?.name, locale),
              form: 'solid',
              color: outColor,
              mk: outMk,
              ratePerMin: primaryFinal.ratePerMin,
              fromFloor: prodAnchor.floorIndex,
              toFloor: storageAnchor.floorIndex,
              x: liftPos.x,
              y: liftPos.y,
              zBottom: Math.min(srcZ, dstZ),
              zTop: Math.max(srcZ, dstZ),
              direction: 'down',
            });
            const dstLeftX = allocLeftLaneX(storageAnchor.floorIndex);
            pushConduitPolyline(
              [
                [liftPos.x, liftPos.y, dstZ],
                [liftPos.x, shaftApproachY, dstZ],
                [dstLeftX, shaftApproachY, dstZ],
                [dstLeftX, storageAnchor.inY, dstZ],
                [storageAnchor.inX, storageAnchor.inY, dstZ],
                [storageAnchor.inX, stFrontPortY, dstZ],
              ],
              { ...outMeta, floorIndex: storageAnchor.floorIndex }
            );
          } else {
            const rightX = allocRightLaneX(prodAnchor.floorIndex);
            const outTravelY = prodAnchor.hasRightSibling ? prodAnchor.outY + 1.15 : prodAnchor.outY;
            const inTravelY = storageAnchor.hasLeftSibling ? storageAnchor.inY - 1.15 : storageAnchor.inY;
            pushConduitPolyline(
              [
                [prodAnchor.outX, prodAnchor.outY, srcZ],
                [prodAnchor.outX, outTravelY, srcZ],
                [rightX, outTravelY, srcZ],
                [rightX, inTravelY, dstZ],
                [storageAnchor.inX, inTravelY, dstZ],
                [storageAnchor.inX, stFrontPortY, dstZ],
              ],
              { ...outMeta, floorIndex: prodAnchor.floorIndex }
            );
          }
        }
      } else if (!noClip) {
        // Legacy compact placement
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
            const downLiftX = widthMeters - 1.8;
            conduits.push({
              id: `bc_${cIdx++}`,
              ...outMeta,
              floorIndex: prodAnchor.floorIndex,
              x1: prodAnchor.outX,
              y1: prodAnchor.outY,
              z1: srcZ,
              x2: downLiftX,
              y2: shaftY,
              z2: srcZ,
            });
            pushLiftWithHoles({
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
              ...outMeta,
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
              ...outMeta,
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
    }

    if (options.modularTileable && outForm === 'solid') {
      const outBusY = noClip ? 2.8 : 2.0;
      const outBusZ = noClip ? 1.1 : 2.4;
      conduits.push({
        id: `bc_${cIdx++}`,
        ...outMeta,
        mk: profile.maxBeltMk,
        floorIndex: 0,
        x1: 0,
        y1: outBusY,
        z1: outBusZ,
        x2: widthMeters,
        y2: outBusY,
        z2: outBusZ,
        isPassThrough: true,
      });
      const mergeX = noClip ? widthMeters - 2.0 : widthMeters - 3.2;
      junctions.push({
        id: `bj_${jIdx++}`,
        kind: 'merger',
        itemId: primaryFinal.itemId,
        form: 'solid',
        color: outColor,
        floorIndex: 0,
        x: mergeX,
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

  const clippingStats = auditBlueprintClipping(machines, junctions, conduits, lifts, floors);

  const safeName =
    `FF_${factoryName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 22)}_${finalWFoundations}x${finalLFoundations}${
      options.vertical ? `_${floorBuckets.length}F` : '_Flat'
    }${options.modularTileable ? '_Mod' : ''}${noClip ? '_Clean' : ''}`;

  return {
    blueprintName: safeName,
    options: { ...options, noClipping: noClip },
    widthMeters,
    lengthMeters,
    totalHeightMeters,
    widthFoundations: finalWFoundations,
    lengthFoundations: finalLFoundations,
    autoExpandedForNoClipping,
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
    floorHoles,
    powerPoles,
    powerWires,
    ports,
    clippingStats,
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
