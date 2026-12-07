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
  /** Real horizontal port X offsets relative to machine center (for 3D port sockets!) */
  inputPortOffsets?: number[];
  outputPortOffsets?: number[];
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
  mk: 1 | 2 | 3;
  height: number;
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
  junctionJunctionOverlaps: number;
  machineConduitOverlaps: number;
  conduitConduitOverlaps: number;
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
const POWER_POLE_TYPE_PATHS: Record<1 | 2 | 3, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/PowerPoleMk1/Build_PowerPoleMk1.Build_PowerPoleMk1_C',
  2: '/Game/FactoryGame/Buildable/Factory/PowerPoleMk2/Build_PowerPoleMk2.Build_PowerPoleMk2_C',
  3: '/Game/FactoryGame/Buildable/Factory/PowerPoleMk3/Build_PowerPoleMk3.Build_PowerPoleMk3_C',
};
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

/** Exact minimum 3D Euclidean distance between two line segments P1-P2 and Q1-Q2 */
function segmentDistance3D(
  ax1: number,
  ay1: number,
  az1: number,
  ax2: number,
  ay2: number,
  az2: number,
  bx1: number,
  by1: number,
  bz1: number,
  bx2: number,
  by2: number,
  bz2: number
): number {
  const ux = ax2 - ax1;
  const uy = ay2 - ay1;
  const uz = az2 - az1;
  const vx = bx2 - bx1;
  const vy = by2 - by1;
  const vz = bz2 - bz1;
  const wx = ax1 - bx1;
  const wy = ay1 - by1;
  const wz = az1 - bz1;

  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  const SMALL = 1e-7;

  let sc: number;
  let sN: number;
  let sD = D;
  let tc: number;
  let tN: number;
  let tD = D;

  if (D < SMALL) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }

  sc = Math.abs(sN) < SMALL ? 0 : sN / sD;
  tc = Math.abs(tN) < SMALL ? 0 : tN / tD;

  const dx = wx + sc * ux - tc * vx;
  const dy = wy + sc * uy - tc * vy;
  const dz = wz + sc * uz - tc * vz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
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
  let junctionJunctionOverlaps = 0;
  let machineConduitOverlaps = 0;
  let conduitConduitOverlaps = 0;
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

  // 5. Belt/Pipe vs Belt/Pipe overlap (different items crossing/overlapping at same Z height!) + Conduit Roof Check!
  for (let i = 0; i < conduits.length; i++) {
    const a = conduits[i];
    const aMinZ = Math.min(a.z1, a.z2);
    const aMaxZ = Math.max(a.z1, a.z2);

    const fl = floors[a.floorIndex];
    if (fl && a.floorIndex < floors.length - 1) {
      const nextFloorSlabBottom = fl.zBaseMeters + fl.floorHeightMeters - 0.55;
      if (aMaxZ > nextFloorSlabBottom - 0.1) {
        roofOverlaps++;
      }
    }

    for (let j = i + 1; j < conduits.length; j++) {
      const b = conduits[j];
      if (a.floorIndex !== b.floorIndex) continue;
      if (a.itemId === b.itemId) continue; // Same-item manifold/junction branches legitimately connect
      const bMinZ = Math.min(b.z1, b.z2);
      const bMaxZ = Math.max(b.z1, b.z2);
      if (aMaxZ + 0.55 < bMinZ || bMaxZ + 0.55 < aMinZ) continue;
      const dist = segmentDistance3D(a.x1, a.y1, a.z1, a.x2, a.y2, a.z2, b.x1, b.y1, b.z1, b.x2, b.y2, b.z2);
      if (dist < 0.55) {
        conduitConduitOverlaps++;
      }
    }
  }

  // 5b. Splitter/Merger vs Splitter/Merger overlap (catches fused/clipping stacked junctions!)
  for (let i = 0; i < junctions.length; i++) {
    const a = junctions[i];
    for (let j = i + 1; j < junctions.length; j++) {
      const b = junctions[j];
      if (a.floorIndex !== b.floorIndex) continue;
      if (
        Math.abs(a.x - b.x) < 1.6 &&
        Math.abs(a.y - b.y) < 1.6 &&
        Math.abs(a.z - b.z) < 1.5
      ) {
        junctionJunctionOverlaps++;
      }
    }
  }

  // 6. Lift vs Lift overlap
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
    junctionJunctionOverlaps +
    machineConduitOverlaps +
    conduitConduitOverlaps +
    machineLiftOverlaps +
    liftLiftOverlaps +
    roofOverlaps;

  return {
    machineMachineOverlaps,
    machineJunctionOverlaps,
    junctionJunctionOverlaps,
    machineConduitOverlaps,
    conduitConduitOverlaps,
    machineLiftOverlaps,
    liftLiftOverlaps,
    roofOverlaps,
    totalOverlaps,
  };
}

/** Computes real Satisfactory horizontal side-by-side port X offsets relative to machine center */
function getMachinePortXOffsets(machineWidth: number, portCount: number): number[] {
  if (portCount <= 1) return [0];
  if (portCount === 2) {
    const off = Number(Math.max(1.4, Math.min(2.6, machineWidth * 0.22)).toFixed(2));
    return [-off, off];
  }
  const usable = Math.max(2.6, machineWidth - 2.8);
  const step = usable / (portCount - 1);
  return Array.from({ length: portCount }, (_, idx) =>
    Number((-usable / 2 + idx * step).toFixed(2))
  );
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
  const requestedW = Math.max(2, Math.min(24, Math.round(options.widthFoundations))) * 8;
  const requestedL = Math.max(2, Math.min(24, Math.round(options.lengthFoundations))) * 8;

  // Dedicated machine-free perimeter corridors!
  const leftCorridorX = noClip ? 3.4 : options.modularTileable ? 1.8 : 1.0;
  const rightCorridorX = noClip ? 3.4 : options.modularTileable ? 1.8 : 1.0;
  const frontBusReserveY = noClip
    ? options.modularTileable
      ? 4.6
      : 3.4
    : options.modularTileable
    ? 2.6
    : 1.4;
  const shaftReserveY = noClip
    ? options.vertical
      ? 4.6
      : 2.6
    : options.vertical
    ? 2.4
    : 1.0;

  const inAisle = noClip ? 3.8 : 1.4;
  const outAisle = noClip ? 3.4 : 1.4;
  const gapX = noClip ? 1.4 : 0.6;
  const shelfGapY = noClip ? 2.8 : 1.2;
  const rowGapX = noClip ? 2.4 : 1.4;

  // Real Satisfactory Power Pole Mk & legal connection caps (Mk.1=4, Mk.2=7, Mk.3=10)
  const poleMk: 1 | 2 | 3 = profile.maxTier >= 6 ? 3 : profile.maxTier >= 4 ? 2 : 1;
  const maxPoleConnections = poleMk === 3 ? 10 : poleMk === 2 ? 7 : 4;
  const maxMachinesPerRowPole = Math.max(2, maxPoleConnections - 2); // 2 slots reserved for daisy-chain in/out!
  const poleHeightMeters = 6.8;

  // In noClipping mode, ensure the footprint can fit the widest & deepest machine at true real scale!
  let maxNeededW = 10;
  let maxNeededL = 10;
  for (const node of orderedNodes) {
    const m = GAME_DATA.machines[node.machineId];
    if (!m) continue;
    maxNeededW = Math.max(maxNeededW, m.dimensions.width);
    maxNeededL = Math.max(maxNeededL, m.dimensions.length);
  }
  const finalOutputsList = solveResult.finalOutputs;
  const solidFinalOutputs = finalOutputsList.filter(
    (fo) => (GAME_DATA.items[fo.itemId]?.form ?? 'solid') === 'solid'
  );
  const hasOutputStorage = options.includeOutputStorage && solidFinalOutputs.length > 0;

  // Collect ALL external inputs needed: raw mined resources (when not including extractors) + imported EXT: belts!
  const allFactoryInputsMap = new Map<string, number>();
  if (!options.includeExtractors) {
    for (const rr of solveResult.rawResources) {
      allFactoryInputsMap.set(rr.itemId, (allFactoryInputsMap.get(rr.itemId) ?? 0) + rr.ratePerMin);
    }
  }
  for (const edge of solveResult.edges) {
    if (edge.fromNodeId.startsWith('EXT:')) {
      allFactoryInputsMap.set(edge.itemId, (allFactoryInputsMap.get(edge.itemId) ?? 0) + edge.ratePerMin);
    }
  }
  const allFactoryInputs = Array.from(allFactoryInputsMap.entries()).map(([itemId, ratePerMin]) => ({
    itemId,
    ratePerMin,
  }));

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
    storageItemId?: string;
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

  // In noClipping mode, reserve 1 clean Output Storage Container for EVERY solid final output!
  const buildStorageRowItem = (fo: { itemId: string; ratePerMin: number }, stIdx: number): RowPlacementItem => {
    const outItem = GAME_DATA.items[fo.itemId];
    const stUnit: StageUnit = {
      isStorageUnit: true,
      storageItemId: fo.itemId,
      recipeId: `STORAGE_OUT_${stIdx}`,
      machineId: storageClass,
      machineW: stW,
      machineL: stL,
      machineH: stH,
      recipeName: `${t(outItem?.name, locale)} (${Number(fo.ratePerMin.toFixed(1))}/m)`,
      machineLabel: locale === 'pt-BR' ? `Armazém #${stIdx + 1}` : `Storage #${stIdx + 1}`,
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
    solidFinalOutputs.forEach((fo, idx) => allRowItems.push(buildStorageRowItem(fo, idx)));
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
    solidFinalOutputs.forEach((fo, idx) => allRowItems.push(buildStorageRowItem(fo, idx)));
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
    noClip ? Math.max(16, Math.ceil((h + 4.5) / 4) * 4) : Math.max(10, Math.ceil((h + 1.2) / 4) * 4);

  const startNewFloor = (idx: number, zBase: number): FloorBucket => ({
    floorIndex: idx,
    zBase,
    floorHeight: noClip ? 16 : 10,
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

  // Pre-pass: guarantee every floor has ample vertical headroom for all distinct routed items on that floor!
  if (noClip) {
    let runningZ = 0;
    for (const fb of floorBuckets) {
      const floorItems = new Set<string>();
      let maxInputsOnFloor = 1;
      for (const r of fb.rows) {
        if (r.item.stage.isStorageUnit && r.item.stage.storageItemId) {
          floorItems.add(r.item.stage.storageItemId);
        }
        const nd = r.item.stage.node;
        if (nd) {
          maxInputsOnFloor = Math.max(maxInputsOnFloor, nd.inputs.length, nd.outputs.length);
          for (const inp of nd.inputs) floorItems.add(inp.itemId);
          for (const outp of nd.outputs) floorItems.add(outp.itemId);
        }
      }
      if (fb.floorIndex === 0) {
        for (const inp of allFactoryInputs) floorItems.add(inp.itemId);
        for (const fo of finalOutputsList) floorItems.add(fo.itemId);
      }
      const estManifoldTop =
        1.8 +
        Math.max(0, maxInputsOnFloor - 1) * 2.0 +
        (fb.floorIndex === 0 && options.modularTileable ? solidFinalOutputs.length * 1.15 : 0);
      const neededForRoutes = estManifoldTop + (floorItems.size + 1) * 1.1 + 2.8;
      fb.floorHeight = Math.max(fb.floorHeight, Math.ceil(neededForRoutes / 4) * 4);
      fb.zBase = runningZ;
      runningZ += fb.floorHeight;
    }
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
    /** Stacked input manifold Z per itemId (2.0m step so Splitters never overlap!) */
    inZByItemId: Record<string, number>;
    /** Real leftmost port X per input itemId (side-by-side ground-level ports!) */
    inXByItemId: Record<string, number>;
    /** Input index order per itemId (0..N-1) */
    inIdxByItemId: Record<string, number>;
    totalInputs: number;
    /** Output manifold Z & rightmost port X per itemId */
    outZByItemId: Record<string, number>;
    outXByItemId: Record<string, number>;
  }
  const stageAnchors = new Map<string, StageAnchor>();
  const stageAllRows = new Map<string, StageAnchor[]>();
  const storageAnchorsByItem = new Map<
    string,
    StageAnchor & { backPortY: number; frontPortY: number }
  >();
  let storagesAdded = 0;

  // Per-floor side corridor lane & EXCLUSIVE elevation-tier allocators!
  // Every distinct corridor route on a floor gets its own unique Z tier (+1.15m) above all internal manifolds
  // so NO two different-item belts can EVER intersect or clip anywhere in corridors or rear lift shaft!
  const floorRightLaneCount = new Map<number, number>();
  const floorLeftLaneCount = new Map<number, number>();
  const floorManifoldTopZ = new Map<number, number>();
  const floorRouteTierCount = new Map<number, number>();
  const floorItemRouteZ = new Map<string, number>();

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
  /** Allocates an exclusive Z elevation on floorIdx for itemId (reuses same Z for same itemId!) */
  const allocFloorRouteZ = (floorIdx: number, itemId: string, zBase: number): number => {
    const key = `${floorIdx}:${itemId}`;
    const existing = floorItemRouteZ.get(key);
    if (existing !== undefined) return existing;
    const modOutBusReserve =
      floorIdx === 0 && options.modularTileable && noClip
        ? zBase + 1.1 + Math.max(0, solidFinalOutputs.length - 1) * 1.15
        : zBase + 1.1;
    const baseTop = Math.max(zBase + 1.1, modOutBusReserve, floorManifoldTopZ.get(floorIdx) ?? zBase + 1.1);
    const n = floorRouteTierCount.get(floorIdx) ?? 0;
    floorRouteTierCount.set(floorIdx, n + 1);
    const z = Number((baseTop + 1.1 + n * 1.1).toFixed(2));
    floorItemRouteZ.set(key, z);
    return z;
  };

  // Helper to append a clean polyline of orthogonal horizontal/vertical conduit segments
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

  // Helper to compute exact drop X for multi-input targets (drops cleanly right at that input's portX!)
  const getInputDropX = (dst: StageAnchor, itemId: string): number => {
    const portX = dst.inXByItemId[itemId] ?? dst.inX;
    return portX;
  };

  // 1. Place Floor Foundations, Machines, Real Side-by-Side Multi-Port Manifolds, and Daisy-Chained Power Poles
  for (const fb of floorBuckets) {
    floorManifoldTopZ.set(fb.floorIndex, fb.zBase + 1.1);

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

    // Floor Power Trunk Pole(s) — true Satisfactory 6.8m height, strictly respecting Mk.1(4)/Mk.2(7)/Mk.3(10) caps!
    // Chain order: prevFloorRiser -> floorRiser -> (optional rightModularEdge) -> Row1Pole1 -> Row1Pole2 -> Row2Pole1...
    let lastChainPoleIdx: number | null = null;
    const poleY = noClip ? 0.65 : 1.2;

    if (options.includePowerGrid) {
      let floorRiserIdx: number;
      if (options.modularTileable) {
        const leftPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          mk: poleMk,
          height: poleHeightMeters,
          x: 0.75,
          y: poleY,
          z: fb.zBase,
          isModularEdge: true,
        });
        const rightPoleIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          mk: poleMk,
          height: poleHeightMeters,
          x: widthMeters - 0.75,
          y: poleY,
          z: fb.zBase,
          isModularEdge: true,
        });
        // Connect left edge pole <-> right edge pole (1 connection each)
        powerWires.push({
          id: `pw_${wIdx++}`,
          x1: powerPoles[leftPoleIdx].x,
          y1: powerPoles[leftPoleIdx].y,
          z1: fb.zBase + poleHeightMeters,
          x2: powerPoles[rightPoleIdx].x,
          y2: powerPoles[rightPoleIdx].y,
          z2: fb.zBase + poleHeightMeters,
          sourceIdx: leftPoleIdx,
          targetIdx: rightPoleIdx,
          targetIsPole: true,
        });
        floorRiserIdx = leftPoleIdx;
        // Start row daisy-chain from rightEdgePole (leaving leftEdgePole <= 3 conn even with floor below + floor above!)
        lastChainPoleIdx = rightPoleIdx;
      } else {
        const riserIdx = powerPoles.length;
        powerPoles.push({
          id: `pole_${pIdx++}`,
          floorIndex: fb.floorIndex,
          mk: poleMk,
          height: poleHeightMeters,
          x: widthMeters - 0.85,
          y: poleY,
          z: fb.zBase,
        });
        floorRiserIdx = riserIdx;
        lastChainPoleIdx = riserIdx;
      }

      // Connect vertically to previous floor's riser pole!
      if (fb.floorIndex > 0) {
        const prevFloorPoleIdx = powerPoles.findIndex((pp) => pp.floorIndex === fb.floorIndex - 1);
        if (prevFloorPoleIdx >= 0) {
          const pA = powerPoles[prevFloorPoleIdx];
          const pB = powerPoles[floorRiserIdx];
          powerWires.push({
            id: `pw_${wIdx++}`,
            x1: pA.x,
            y1: pA.y,
            z1: pA.z + pA.height,
            x2: pB.x,
            y2: pB.y,
            z2: pB.z + pB.height,
            sourceIdx: prevFloorPoleIdx,
            targetIdx: floorRiserIdx,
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

      // Reserved Output Storage slot (noClipping mode — 1 dedicated Storage per solid final output!)
      if (stage.isStorageUnit) {
        const sx = Number((xOffset + stage.machineW / 2).toFixed(2));
        const sy = Number(machineCenterY.toFixed(2));
        machines.push({
          id: `storage_out_${storagesAdded}`,
          recipeId: stage.recipeId,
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
        if (stage.storageItemId) {
          storageAnchorsByItem.set(stage.storageItemId, {
            recipeId: stage.recipeId,
            floorIndex: fb.floorIndex,
            shelfIndex,
            zBase: fb.zBase,
            inX: sx,
            inY: inManifoldY,
            outX: sx,
            outY: outManifoldY,
            hasLeftSibling,
            hasRightSibling,
            inZByItemId: {},
            inXByItemId: {},
            inIdxByItemId: {},
            totalInputs: 1,
            outZByItemId: {},
            outXByItemId: {},
            frontPortY: Number(machineFrontY.toFixed(2)),
            backPortY: Number((machineFrontY + stage.machineL).toFixed(2)),
          });
        }
        continue;
      }

      const node = stage.node!;
      const inputsList = noClip ? node.inputs : node.inputs.slice(0, 1);
      const outputsList = noClip ? node.outputs : node.outputs.slice(0, 1);
      const inPortOffsets = getMachinePortXOffsets(stage.machineW, inputsList.length);
      const outPortOffsets = getMachinePortXOffsets(stage.machineW, outputsList.length);

      const inZByItemId: Record<string, number> = {};
      const inXByItemId: Record<string, number> = {};
      const inIdxByItemId: Record<string, number> = {};
      const outZByItemId: Record<string, number> = {};
      const outXByItemId: Record<string, number> = {};

      // Use real Satisfactory 2.0m vertical step between stacked Splitters/Mergers so they NEVER fuse!
      const manifoldZStep = noClip ? 2.0 : 1.15;
      inputsList.forEach((inp, inpIdx) => {
        const inForm = GAME_DATA.items[inp.itemId]?.form ?? 'solid';
        const zVal = Number((fb.zBase + (inForm === 'solid' ? 1.1 : 1.8) + inpIdx * manifoldZStep).toFixed(2));
        inZByItemId[inp.itemId] = zVal;
        inIdxByItemId[inp.itemId] = inpIdx;
        floorManifoldTopZ.set(fb.floorIndex, Math.max(floorManifoldTopZ.get(fb.floorIndex) ?? fb.zBase + 1.1, zVal));
      });
      outputsList.forEach((outp, outIdx) => {
        const outForm = GAME_DATA.items[outp.itemId]?.form ?? 'solid';
        const zVal = Number((fb.zBase + (outForm === 'solid' ? 1.1 : 1.8) + outIdx * manifoldZStep).toFixed(2));
        outZByItemId[outp.itemId] = zVal;
        floorManifoldTopZ.set(fb.floorIndex, Math.max(floorManifoldTopZ.get(fb.floorIndex) ?? fb.zBase + 1.1, zVal));
      });

      const prevInXByIdx: (number | null)[] = inputsList.map(() => null);
      const prevOutXByIdx: (number | null)[] = outputsList.map(() => null);
      let firstMachineX = xOffset + stage.machineW / 2;
      let lastMachineX = firstMachineX;

      // Track placed machines in this row so we can mount crisp, legal Row Power Poles right beside them!
      const rowMachineEntries: { arrayIdx: number; mx: number }[] = [];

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
          inputPortOffsets: inPortOffsets,
          outputPortOffsets: outPortOffsets,
        });
        rowMachineEntries.push({ arrayIdx: mArrayIdx, mx });

        // Input Splitter Manifolds — side-by-side real ground-level ports + cleanly separated 2m stacked splitters!
        inputsList.forEach((inp, inpIdx) => {
          const inForm = GAME_DATA.items[inp.itemId]?.form ?? 'solid';
          const inColor = get3DLaneColor(inp.itemId, inForm, 1);
          const inMk =
            inForm === 'solid'
              ? getMinRequiredBeltMk(inp.ratePerMin, profile.maxBeltMk)
              : getMinRequiredPipeMk(inp.ratePerMin, profile.maxPipeMk);
          const inZ = inZByItemId[inp.itemId];
          const portGroundZ = Number((fb.zBase + (inForm === 'solid' ? 1.1 : 1.8)).toFixed(2));
          const portX = Number((mx + (inPortOffsets[inpIdx] ?? 0)).toFixed(2));
          if (i === 0) inXByItemId[inp.itemId] = portX;

          if (item.machinesInRow > 1) {
            junctions.push({
              id: `bj_${jIdx++}`,
              kind: inForm === 'solid' ? 'splitter' : 'pipe-junction',
              itemId: inp.itemId,
              form: inForm,
              color: inColor,
              floorIndex: fb.floorIndex,
              x: portX,
              y: inManifoldY,
              z: inZ,
            });
          }

          // Feeder belt from stacked splitter (portX, inManifoldY, inZ) cleanly into REAL ground port (portX, machineFrontY, portGroundZ)!
          conduits.push({
            id: `bc_${cIdx++}`,
            kind: inForm === 'solid' ? 'belt' : 'pipe',
            itemId: inp.itemId,
            itemName: t(GAME_DATA.items[inp.itemId]?.name, locale),
            form: inForm,
            color: inColor,
            mk: inMk,
            ratePerMin: Number((inp.ratePerMin / node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: portX,
            y1: inManifoldY,
            z1: inZ,
            x2: portX,
            y2: Number(machineFrontY.toFixed(2)),
            z2: portGroundZ,
          });

          const prevX = prevInXByIdx[inpIdx];
          if (prevX !== null) {
            conduits.push({
              id: `bc_${cIdx++}`,
              kind: inForm === 'solid' ? 'belt' : 'pipe',
              itemId: inp.itemId,
              itemName: t(GAME_DATA.items[inp.itemId]?.name, locale),
              form: inForm,
              color: inColor,
              mk: inMk,
              ratePerMin: inp.ratePerMin,
              floorIndex: fb.floorIndex,
              x1: prevX,
              y1: inManifoldY,
              z1: inZ,
              x2: portX,
              y2: inManifoldY,
              z2: inZ,
            });
          }
          prevInXByIdx[inpIdx] = portX;
        });

        // Output Merger Manifolds — side-by-side real ground-level ports + 2m stacked mergers!
        outputsList.forEach((outp, outIdx) => {
          const outForm = GAME_DATA.items[outp.itemId]?.form ?? 'solid';
          const outColor = get3DLaneColor(outp.itemId, outForm, 1);
          const outMk =
            outForm === 'solid'
              ? getMinRequiredBeltMk(outp.ratePerMin, profile.maxBeltMk)
              : getMinRequiredPipeMk(outp.ratePerMin, profile.maxPipeMk);
          const outZ = outZByItemId[outp.itemId];
          const portGroundZ = Number((fb.zBase + (outForm === 'solid' ? 1.1 : 1.8)).toFixed(2));
          const portX = Number((mx + (outPortOffsets[outIdx] ?? 0)).toFixed(2));
          outXByItemId[outp.itemId] = portX;

          if (item.machinesInRow > 1) {
            junctions.push({
              id: `bj_${jIdx++}`,
              kind: outForm === 'solid' ? 'merger' : 'pipe-junction',
              itemId: outp.itemId,
              form: outForm,
              color: outColor,
              floorIndex: fb.floorIndex,
              x: portX,
              y: outManifoldY,
              z: outZ,
            });
          }

          conduits.push({
            id: `bc_${cIdx++}`,
            kind: outForm === 'solid' ? 'belt' : 'pipe',
            itemId: outp.itemId,
            itemName: t(GAME_DATA.items[outp.itemId]?.name, locale),
            form: outForm,
            color: outColor,
            mk: outMk,
            ratePerMin: Number((outp.ratePerMin / node.machineCount).toFixed(1)),
            floorIndex: fb.floorIndex,
            x1: portX,
            y1: Number((machineFrontY + stage.machineL).toFixed(2)),
            z1: portGroundZ,
            x2: portX,
            y2: outManifoldY,
            z2: outZ,
          });

          const prevX = prevOutXByIdx[outIdx];
          if (prevX !== null) {
            conduits.push({
              id: `bc_${cIdx++}`,
              kind: outForm === 'solid' ? 'belt' : 'pipe',
              itemId: outp.itemId,
              itemName: t(GAME_DATA.items[outp.itemId]?.name, locale),
              form: outForm,
              color: outColor,
              mk: outMk,
              ratePerMin: outp.ratePerMin,
              floorIndex: fb.floorIndex,
              x1: prevX,
              y1: outManifoldY,
              z1: outZ,
              x2: portX,
              y2: outManifoldY,
              z2: outZ,
            });
          }
          prevOutXByIdx[outIdx] = portX;
        });
      }

      // Place clean, legal Row-Mounted Daisy-Chained Power Poles (1 pole per 2/5/8 machines!)
      if (options.includePowerGrid && rowMachineEntries.length > 0) {
        const rowPoleY = Number((machineFrontY - 0.55).toFixed(2));
        for (let g = 0; g < rowMachineEntries.length; g += maxMachinesPerRowPole) {
          const group = rowMachineEntries.slice(g, g + maxMachinesPerRowPole);
          // Place pole centered in the side gap between machines (never clipping a machine or feeder belt!)
          const poleX =
            group.length >= 2
              ? Number(((group[0].mx + group[group.length - 1].mx) / 2).toFixed(2))
              : Number(Math.max(leftCorridorX + 0.3, group[0].mx - stage.machineW / 2 - 0.45).toFixed(2));

          const rowPoleIdx = powerPoles.length;
          powerPoles.push({
            id: `pole_${pIdx++}`,
            floorIndex: fb.floorIndex,
            mk: poleMk,
            height: poleHeightMeters,
            x: poleX,
            y: rowPoleY,
            z: fb.zBase,
          });

          // Daisy-chain from previous pole in floor chain (strictly 1 in + 1 out!)
          if (lastChainPoleIdx !== null) {
            const prevPole = powerPoles[lastChainPoleIdx];
            powerWires.push({
              id: `pw_${wIdx++}`,
              x1: prevPole.x,
              y1: prevPole.y,
              z1: prevPole.z + prevPole.height,
              x2: poleX,
              y2: rowPoleY,
              z2: fb.zBase + poleHeightMeters,
              sourceIdx: lastChainPoleIdx,
              targetIdx: rowPoleIdx,
              targetIsPole: true,
            });
          }
          lastChainPoleIdx = rowPoleIdx;

          // Short, crisp power drops to each machine's actual top-front roof connector!
          for (const gm of group) {
            powerWires.push({
              id: `pw_${wIdx++}`,
              x1: poleX,
              y1: rowPoleY,
              z1: fb.zBase + poleHeightMeters,
              x2: gm.mx,
              y2: Number((machineFrontY + stage.machineL * 0.32).toFixed(2)),
              z2: Number((fb.zBase + Math.min(stage.machineH * 0.72, 6.2)).toFixed(2)),
              sourceIdx: rowPoleIdx,
              targetIdx: gm.arrayIdx,
              targetIsPole: false,
            });
          }
        }
      }

      const anchor: StageAnchor = {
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
        inZByItemId,
        inXByItemId,
        inIdxByItemId,
        totalInputs: inputsList.length,
        outZByItemId,
        outXByItemId,
      };
      const rowList = stageAllRows.get(node.recipeId) ?? [];
      rowList.push(anchor);
      stageAllRows.set(node.recipeId, rowList);
      if (!stageAnchors.has(node.recipeId)) {
        stageAnchors.set(node.recipeId, anchor);
      }
    }
  }

  // 2. Connect Inter-Stage Belts, Multi-Row Stage Chains & Vertical Conveyor Lifts!
  let liftSlotCounter = 0;
  const shaftY = noClip ? lengthMeters - 1.35 : lengthMeters - 1.1;
  const shaftApproachY = noClip ? lengthMeters - 3.35 : lengthMeters - 2.95;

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
    const ly = Number(Math.max(shaftApproachY + 1.1, shaftY - row * 1.9).toFixed(2));
    return { x: lx, y: ly };
  };

  // Deduplicate Lifts carrying the exact same itemId between the exact same (fromFloor -> toFloor)!
  const sharedLifts = new Map<string, { x: number; y: number }>();
  const getOrCreateLift = (
    liftData: Omit<Bp3DLift, 'id' | 'x' | 'y'>
  ): { x: number; y: number; created: boolean } => {
    const key = `${liftData.fromFloor}->${liftData.toFloor}:${liftData.itemId}`;
    const existing = sharedLifts.get(key);
    if (existing) return { ...existing, created: false };
    const pos = allocLiftPos();
    sharedLifts.set(key, pos);
    pushLiftWithHoles({ ...liftData, x: pos.x, y: pos.y });
    return { ...pos, created: true };
  };

  /** Unified zero-clipping corridor router between two StageAnchors (same floor or cross-floor!) */
  const routeBetweenAnchors = (
    src: StageAnchor,
    dst: StageAnchor,
    itemId: string,
    ratePerMin: number
  ) => {
    const item = GAME_DATA.items[itemId];
    const form = item?.form ?? 'solid';
    const color = get3DLaneColor(itemId, form, 1);
    const mk =
      form === 'solid'
        ? getMinRequiredBeltMk(ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(ratePerMin, profile.maxPipeMk);
    const zOff = form === 'solid' ? 1.1 : 1.8;
    const srcPortX = src.outXByItemId[itemId] ?? src.outX;
    const srcPortZ = src.outZByItemId[itemId] ?? src.zBase + zOff;
    const dstPortZ = dst.inZByItemId[itemId] ?? dst.zBase + zOff;
    const dropX = getInputDropX(dst, itemId);
    const metaBase = {
      kind: (form === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
      itemId,
      itemName: t(item?.name, locale),
      form,
      color,
      mk,
      ratePerMin,
    };

    if (src.floorIndex === dst.floorIndex) {
      if (!noClip) {
        const z = src.zBase + zOff;
        const midY = (src.outY + dst.inY) / 2;
        pushConduitPolyline(
          [
            [srcPortX, src.outY, z],
            [srcPortX, midY, z],
            [dropX, midY, z],
            [dropX, dst.inY, z],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
      } else {
        // Exclusive per-floor route Z eliminates ALL belt-on-belt crossings!
        const routeZ = allocFloorRouteZ(src.floorIndex, itemId, src.zBase);
        const outTravelY = Number((src.outY + 1.1).toFixed(2));
        const inTravelY = Number((dst.inY - 1.1).toFixed(2));
        if (dst.shelfIndex === src.shelfIndex + 1 && dst.inY > src.outY + 0.8) {
          const midY = Number(((src.outY + dst.inY) / 2).toFixed(2));
          pushConduitPolyline(
            [
              [srcPortX, src.outY, srcPortZ],
              [srcPortX, src.outY, routeZ],
              [srcPortX, midY, routeZ],
              [dropX, midY, routeZ],
              [dropX, dst.inY, routeZ],
              [dropX, dst.inY, dstPortZ],
            ],
            { ...metaBase, floorIndex: src.floorIndex }
          );
        } else {
          const laneX = allocRightLaneX(src.floorIndex);
          pushConduitPolyline(
            [
              [srcPortX, src.outY, srcPortZ],
              [srcPortX, src.outY, routeZ],
              [srcPortX, outTravelY, routeZ],
              [laneX, outTravelY, routeZ],
              [laneX, inTravelY, routeZ],
              [dropX, inTravelY, routeZ],
              [dropX, dst.inY, routeZ],
              [dropX, dst.inY, dstPortZ],
            ],
            { ...metaBase, floorIndex: src.floorIndex }
          );
        }
      }
    } else {
      if (!noClip) {
        const liftPos = allocLiftPos();
        const srcZ = src.zBase + zOff;
        const dstZ = dst.zBase + zOff;
        pushConduitPolyline(
          [
            [srcPortX, src.outY, srcZ],
            [liftPos.x, src.outY, srcZ],
            [liftPos.x, liftPos.y, srcZ],
          ],
          { ...metaBase, floorIndex: src.floorIndex }
        );
        pushLiftWithHoles({
          itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin,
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
            [dropX, liftPos.y, dstZ],
            [dropX, dst.inY, dstZ],
          ],
          { ...metaBase, floorIndex: dst.floorIndex }
        );
      } else {
        // Exclusive Z elevation on BOTH source & destination floors -> 0 belt-on-belt overlaps!
        const srcRouteZ = allocFloorRouteZ(src.floorIndex, itemId, src.zBase);
        const dstRouteZ = allocFloorRouteZ(dst.floorIndex, itemId, dst.zBase);
        const liftInfo = getOrCreateLift({
          itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin,
          fromFloor: src.floorIndex,
          toFloor: dst.floorIndex,
          zBottom: Math.min(srcRouteZ, dstRouteZ),
          zTop: Math.max(srcRouteZ, dstRouteZ),
          direction: dstRouteZ >= srcRouteZ ? 'up' : 'down',
        });

        const srcRightX = allocRightLaneX(src.floorIndex);
        const outTravelY = Number((src.outY + 1.1).toFixed(2));
        if (liftInfo.created) {
          pushConduitPolyline(
            [
              [srcPortX, src.outY, srcPortZ],
              [srcPortX, src.outY, srcRouteZ],
              [srcPortX, outTravelY, srcRouteZ],
              [srcRightX, outTravelY, srcRouteZ],
              [srcRightX, shaftApproachY, srcRouteZ],
              [liftInfo.x, shaftApproachY, srcRouteZ],
              [liftInfo.x, liftInfo.y, srcRouteZ],
            ],
            { ...metaBase, floorIndex: src.floorIndex }
          );
        }

        const dstLeftX = allocLeftLaneX(dst.floorIndex);
        const inTravelY = Number((dst.inY - 1.1).toFixed(2));
        pushConduitPolyline(
          [
            [liftInfo.x, liftInfo.y, dstRouteZ],
            [liftInfo.x, shaftApproachY, dstRouteZ],
            [dstLeftX, shaftApproachY, dstRouteZ],
            [dstLeftX, inTravelY, dstRouteZ],
            [dropX, inTravelY, dstRouteZ],
            [dropX, dst.inY, dstRouteZ],
            [dropX, dst.inY, dstPortZ],
          ],
          { ...metaBase, floorIndex: dst.floorIndex }
        );
      }
    }
  };

  // 2a. Wire inter-stage edges from EVERY row of src to EVERY row of dst!
  for (const edge of solveResult.edges) {
    const srcRows = stageAllRows.get(edge.fromNodeId);
    const dstRows = stageAllRows.get(edge.toNodeId);
    if (!srcRows?.length || !dstRows?.length) continue;

    // Connect last row of src (merged output) -> first row of dst
    const primarySrc = srcRows[srcRows.length - 1];
    const primaryDst = dstRows[0];
    routeBetweenAnchors(primarySrc, primaryDst, edge.itemId, edge.ratePerMin);

    // If dst split across multiple rows (e.g. 2+ rows of Assemblers/Constructors), feed EVERY extra row!
    for (let rIdx = 1; rIdx < dstRows.length; rIdx++) {
      routeBetweenAnchors(primarySrc, dstRows[rIdx], edge.itemId, edge.ratePerMin);
    }
  }

  // 2b. If any multi-row stage has >1 rows, merge earlier rows' outputs forward into the stage's last row!
  for (const node of orderedNodes) {
    const rows = stageAllRows.get(node.recipeId);
    if (!rows || rows.length <= 1) continue;
    const primaryOut = node.outputs[0];
    if (!primaryOut) continue;
    const finalRow = rows[rows.length - 1];
    for (let rIdx = 0; rIdx < rows.length - 1; rIdx++) {
      const prevRow = rows[rIdx];
      const item = GAME_DATA.items[primaryOut.itemId];
      const form = item?.form ?? 'solid';
      const color = get3DLaneColor(primaryOut.itemId, form, 1);
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(primaryOut.ratePerMin, profile.maxBeltMk)
          : getMinRequiredPipeMk(primaryOut.ratePerMin, profile.maxPipeMk);
      const meta = {
        kind: (form === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
        itemId: primaryOut.itemId,
        itemName: t(item?.name, locale),
        form,
        color,
        mk,
        ratePerMin: primaryOut.ratePerMin,
      };
      const prevOutZ = prevRow.outZByItemId[primaryOut.itemId] ?? prevRow.zBase + 1.1;
      const finOutZ = finalRow.outZByItemId[primaryOut.itemId] ?? finalRow.zBase + 1.1;
      if (prevRow.floorIndex === finalRow.floorIndex) {
        const laneX = allocRightLaneX(prevRow.floorIndex);
        const routeZ = noClip
          ? allocFloorRouteZ(prevRow.floorIndex, primaryOut.itemId, prevRow.zBase)
          : prevRow.zBase + 1.1;
        pushConduitPolyline(
          [
            [prevRow.outX, prevRow.outY, prevOutZ],
            [prevRow.outX, prevRow.outY + 1.1, routeZ],
            [laneX, prevRow.outY + 1.1, routeZ],
            [laneX, finalRow.outY + 1.1, routeZ],
            [finalRow.outX, finalRow.outY + 1.1, routeZ],
            [finalRow.outX, finalRow.outY, finOutZ],
          ],
          { ...meta, floorIndex: prevRow.floorIndex }
        );
      } else {
        const liftPos = allocLiftPos();
        const srcRouteZ = noClip
          ? allocFloorRouteZ(prevRow.floorIndex, primaryOut.itemId, prevRow.zBase)
          : prevRow.zBase + 1.1;
        const dstRouteZ = noClip
          ? allocFloorRouteZ(finalRow.floorIndex, primaryOut.itemId, finalRow.zBase)
          : finalRow.zBase + 1.1;
        const srcRightX = allocRightLaneX(prevRow.floorIndex);
        pushConduitPolyline(
          [
            [prevRow.outX, prevRow.outY, prevOutZ],
            [prevRow.outX, prevRow.outY + 1.1, srcRouteZ],
            [srcRightX, prevRow.outY + 1.1, srcRouteZ],
            [srcRightX, shaftApproachY, srcRouteZ],
            [liftPos.x, shaftApproachY, srcRouteZ],
            [liftPos.x, liftPos.y, srcRouteZ],
          ],
          { ...meta, floorIndex: prevRow.floorIndex }
        );
        pushLiftWithHoles({
          itemId: primaryOut.itemId,
          itemName: t(item?.name, locale),
          form,
          color,
          mk,
          ratePerMin: primaryOut.ratePerMin,
          fromFloor: prevRow.floorIndex,
          toFloor: finalRow.floorIndex,
          x: liftPos.x,
          y: liftPos.y,
          zBottom: Math.min(srcRouteZ, dstRouteZ),
          zTop: Math.max(srcRouteZ, dstRouteZ),
          direction: dstRouteZ >= srcRouteZ ? 'up' : 'down',
        });
        const dstRightX = allocRightLaneX(finalRow.floorIndex);
        pushConduitPolyline(
          [
            [liftPos.x, liftPos.y, dstRouteZ],
            [liftPos.x, shaftApproachY, dstRouteZ],
            [dstRightX, shaftApproachY, dstRouteZ],
            [dstRightX, finalRow.outY + 1.1, dstRouteZ],
            [finalRow.outX, finalRow.outY + 1.1, dstRouteZ],
            [finalRow.outX, finalRow.outY, finOutZ],
          ],
          { ...meta, floorIndex: finalRow.floorIndex }
        );
      }
    }
  }

  // 3. External Inputs (Raw Resources + Imported EXT: Belts!) & Modular Pass-Through Input Buses!
  const beltCap = getBeltCapacity(profile.maxBeltMk);
  let maxModularChainCount = 8;

  allFactoryInputs.forEach((rr, idx) => {
    const it = GAME_DATA.items[rr.itemId];
    const form = it?.form ?? 'solid';
    const color = get3DLaneColor(rr.itemId, form, 1);
    const mk =
      form === 'solid'
        ? getMinRequiredBeltMk(rr.ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(rr.ratePerMin, profile.maxPipeMk);
    const busY = noClip ? 1.1 : 0.8 + idx * 0.9;
    const busZ = noClip
      ? allocFloorRouteZ(0, rr.itemId, 0)
      : form === 'solid'
      ? 1.1 + idx * 0.9
      : 2.1 + idx * 1.1;

    if (form === 'solid' && rr.ratePerMin > 0) {
      maxModularChainCount = Math.min(
        maxModularChainCount,
        Math.max(1, Math.floor(beltCap / rr.ratePerMin))
      );
    }

    // Feed ALL consumer stages & ALL their rows that consume this input!
    const consumerStages = orderedNodes.filter((n) => n.inputs.some((i) => i.itemId === rr.itemId));
    const consumerAnchors: StageAnchor[] = [];
    for (const cs of consumerStages) {
      const list = stageAllRows.get(cs.recipeId) ?? [];
      consumerAnchors.push(...list);
    }
    const primaryConsumer = consumerAnchors[0];

    const metaBase = {
      kind: (form === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
      itemId: rr.itemId,
      itemName: t(it?.name, locale),
      form,
      color,
      mk,
      ratePerMin: rr.ratePerMin,
    };

    const routeRawToConsumer = (startX: number, startY: number, startZ: number, dst: StageAnchor) => {
      const dstPortZ = dst.inZByItemId[rr.itemId] ?? dst.zBase + (form === 'solid' ? 1.1 : 1.8);
      const dropX = getInputDropX(dst, rr.itemId);
      if (!noClip) {
        conduits.push({
          id: `bc_${cIdx++}`,
          ...metaBase,
          floorIndex: 0,
          x1: startX,
          y1: startY,
          z1: startZ,
          x2: dst.inX,
          y2: dst.inY,
          z2: dstPortZ,
        });
        return;
      }

      const routeZ0 = startZ; // Already at exclusive allocFloorRouteZ(0, rr.itemId, 0)!
      if (dst.floorIndex === 0) {
        const inTravelY = Number((dst.inY - 1.1).toFixed(2));
        pushConduitPolyline(
          [
            [startX, startY, routeZ0],
            [startX, inTravelY, routeZ0],
            [dropX, inTravelY, routeZ0],
            [dropX, dst.inY, routeZ0],
            [dropX, dst.inY, dstPortZ],
          ],
          { ...metaBase, floorIndex: 0 }
        );
      } else {
        const dstRouteZ = allocFloorRouteZ(dst.floorIndex, rr.itemId, dst.zBase);
        const liftInfo = getOrCreateLift({
          itemId: rr.itemId,
          itemName: t(it?.name, locale),
          form,
          color,
          mk,
          ratePerMin: rr.ratePerMin,
          fromFloor: 0,
          toFloor: dst.floorIndex,
          zBottom: Math.min(routeZ0, dstRouteZ),
          zTop: Math.max(routeZ0, dstRouteZ),
          direction: 'up',
        });
        if (liftInfo.created) {
          pushConduitPolyline(
            [
              [startX, startY, routeZ0],
              [startX, shaftApproachY, routeZ0],
              [liftInfo.x, shaftApproachY, routeZ0],
              [liftInfo.x, liftInfo.y, routeZ0],
            ],
            { ...metaBase, floorIndex: 0 }
          );
        }
        const upperLeftX = allocLeftLaneX(dst.floorIndex);
        const inTravelY = Number((dst.inY - 1.1).toFixed(2));
        pushConduitPolyline(
          [
            [liftInfo.x, liftInfo.y, dstRouteZ],
            [liftInfo.x, shaftApproachY, dstRouteZ],
            [upperLeftX, shaftApproachY, dstRouteZ],
            [upperLeftX, inTravelY, dstRouteZ],
            [dropX, inTravelY, dstRouteZ],
            [dropX, dst.inY, dstRouteZ],
            [dropX, dst.inY, dstPortZ],
          ],
          { ...metaBase, floorIndex: dst.floorIndex }
        );
      }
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

      if (primaryConsumer) {
        // Stagger tapX horizontally along the modular input bus so stacked splitters never overlap!
        const tapX = noClip
          ? Number(Math.min(widthMeters - rightCorridorX - 1.0, 1.2 + idx * 2.1).toFixed(2))
          : primaryConsumer.inX;
        const leftCorridorX0 = noClip ? allocLeftLaneX(0) : tapX;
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
        // Route cleanly from tapX -> leftCorridorX0 at exclusive busZ (above Output Bus) -> consumers!
        if (noClip && Math.abs(tapX - leftCorridorX0) > 0.1) {
          pushConduitPolyline(
            [
              [tapX, busY, busZ],
              [tapX, busY + 0.9, busZ],
              [leftCorridorX0, busY + 0.9, busZ],
            ],
            { ...metaBase, floorIndex: 0 }
          );
        }
        for (const dst of consumerAnchors) {
          routeRawToConsumer(
            noClip ? leftCorridorX0 : tapX,
            noClip && Math.abs(tapX - leftCorridorX0) > 0.1 ? busY + 0.9 : busY,
            busZ,
            dst
          );
        }
      }
    } else {
      const intakeX = noClip ? allocLeftLaneX(0) : primaryConsumer?.inX ?? 4 + idx * 3;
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
      for (const dst of consumerAnchors) {
        routeRawToConsumer(intakeX, 0, busZ, dst);
      }
    }
  });

  // 4. ALL Final Product Outputs -> Dedicated Output Storage Containers + EXIT OUT → Ports / Modular Buses!
  const topFloor = floorBuckets[floorBuckets.length - 1];
  if (topFloor) {
    finalOutputsList.forEach((finalOut, outIdx) => {
      const outItem = GAME_DATA.items[finalOut.itemId];
      const outForm = outItem?.form ?? 'solid';
      const outColor = get3DLaneColor(finalOut.itemId, outForm, 1);
      const outMk = getMinRequiredBeltMk(finalOut.ratePerMin, profile.maxBeltMk);

      if (outForm === 'solid' && finalOut.ratePerMin > 0) {
        maxModularChainCount = Math.min(
          maxModularChainCount,
          Math.max(1, Math.floor(beltCap / finalOut.ratePerMin))
        );
      }

      const producerNode = [...orderedNodes]
        .reverse()
        .find((n) => n.outputs.some((o) => o.itemId === finalOut.itemId));
      const prodRows = producerNode ? stageAllRows.get(producerNode.recipeId) : undefined;
      const prodAnchor = prodRows?.[prodRows.length - 1];
      const storageAnchor = storageAnchorsByItem.get(finalOut.itemId);
      const outMeta = {
        kind: (outForm === 'solid' ? 'belt' : 'pipe') as 'belt' | 'pipe',
        itemId: finalOut.itemId,
        itemName: t(outItem?.name, locale),
        form: outForm,
        color: outColor,
        mk: outMk,
        ratePerMin: finalOut.ratePerMin,
      };

      const outBusY = noClip ? 2.9 : 2.0 + outIdx * 0.9;
      const outBusZ = noClip ? 1.1 + outIdx * 1.15 : 2.4 + outIdx * 1.1;
      const mergeX = noClip
        ? Math.max(leftCorridorX + 1.0, widthMeters - 2.0 - outIdx * 2.2)
        : Math.max(4.0, widthMeters - 3.2 - outIdx * 2.0);
      const prodPortX = prodAnchor
        ? prodAnchor.outXByItemId[finalOut.itemId] ?? prodAnchor.outX
        : 0;
      const prodPortZ = prodAnchor
        ? prodAnchor.outZByItemId[finalOut.itemId] ?? prodAnchor.zBase + 1.1
        : 1.1;

      if (options.includeOutputStorage && outForm === 'solid') {
        if (noClip && storageAnchor) {
          // 4a. Route final product -> Storage Container Front Intake (using exclusive Z tiers -> 0 clippings!)
          if (prodAnchor) {
            const stPortZ = storageAnchor.zBase + 1.1;
            if (prodAnchor.floorIndex !== storageAnchor.floorIndex) {
              const srcRouteZ = allocFloorRouteZ(prodAnchor.floorIndex, finalOut.itemId, prodAnchor.zBase);
              const dstRouteZ = allocFloorRouteZ(storageAnchor.floorIndex, finalOut.itemId, storageAnchor.zBase);
              const liftInfo = getOrCreateLift({
                itemId: finalOut.itemId,
                itemName: t(outItem?.name, locale),
                form: 'solid',
                color: outColor,
                mk: outMk,
                ratePerMin: finalOut.ratePerMin,
                fromFloor: prodAnchor.floorIndex,
                toFloor: storageAnchor.floorIndex,
                zBottom: Math.min(srcRouteZ, dstRouteZ),
                zTop: Math.max(srcRouteZ, dstRouteZ),
                direction: 'down',
              });
              const srcRightX = allocRightLaneX(prodAnchor.floorIndex);
              const outTravelY = Number((prodAnchor.outY + 1.1).toFixed(2));
              if (liftInfo.created) {
                pushConduitPolyline(
                  [
                    [prodPortX, prodAnchor.outY, prodPortZ],
                    [prodPortX, prodAnchor.outY, srcRouteZ],
                    [prodPortX, outTravelY, srcRouteZ],
                    [srcRightX, outTravelY, srcRouteZ],
                    [srcRightX, shaftApproachY, srcRouteZ],
                    [liftInfo.x, shaftApproachY, srcRouteZ],
                    [liftInfo.x, liftInfo.y, srcRouteZ],
                  ],
                  { ...outMeta, floorIndex: prodAnchor.floorIndex }
                );
              }
              const dstLeftX = allocLeftLaneX(storageAnchor.floorIndex);
              const inTravelY = Number((storageAnchor.inY - 1.1).toFixed(2));
              pushConduitPolyline(
                [
                  [liftInfo.x, liftInfo.y, dstRouteZ],
                  [liftInfo.x, shaftApproachY, dstRouteZ],
                  [dstLeftX, shaftApproachY, dstRouteZ],
                  [dstLeftX, inTravelY, dstRouteZ],
                  [storageAnchor.inX, inTravelY, dstRouteZ],
                  [storageAnchor.inX, storageAnchor.inY, dstRouteZ],
                  [storageAnchor.inX, storageAnchor.inY, stPortZ],
                  [storageAnchor.inX, storageAnchor.frontPortY, stPortZ],
                ],
                { ...outMeta, floorIndex: storageAnchor.floorIndex }
              );
            } else {
              const routeZ = allocFloorRouteZ(prodAnchor.floorIndex, finalOut.itemId, prodAnchor.zBase);
              const rightX = allocRightLaneX(prodAnchor.floorIndex);
              const outTravelY = Number((prodAnchor.outY + 1.1).toFixed(2));
              const inTravelY = Number((storageAnchor.inY - 1.1).toFixed(2));
              pushConduitPolyline(
                [
                  [prodPortX, prodAnchor.outY, prodPortZ],
                  [prodPortX, prodAnchor.outY, routeZ],
                  [prodPortX, outTravelY, routeZ],
                  [rightX, outTravelY, routeZ],
                  [rightX, inTravelY, routeZ],
                  [storageAnchor.inX, inTravelY, routeZ],
                  [storageAnchor.inX, storageAnchor.inY, routeZ],
                  [storageAnchor.inX, storageAnchor.inY, stPortZ],
                  [storageAnchor.inX, storageAnchor.frontPortY, stPortZ],
                ],
                { ...outMeta, floorIndex: prodAnchor.floorIndex }
              );
            }
          }

          // 4b. ALWAYS wire each Storage Container EXIT port out to the blueprint OUT → port (or Modular Bus Merger)!
          const exitRouteZ = allocFloorRouteZ(storageAnchor.floorIndex, finalOut.itemId, storageAnchor.zBase);
          const exitRightX = allocRightLaneX(storageAnchor.floorIndex);
          const stOutZ = storageAnchor.zBase + 1.1;
          if (options.modularTileable) {
            const dropBusY = Number((outBusY + 1.0).toFixed(2));
            pushConduitPolyline(
              [
                [storageAnchor.outX, storageAnchor.backPortY, stOutZ],
                [storageAnchor.outX, storageAnchor.outY, stOutZ],
                [storageAnchor.outX, storageAnchor.outY, exitRouteZ],
                [storageAnchor.outX, storageAnchor.outY + 1.1, exitRouteZ],
                [exitRightX, storageAnchor.outY + 1.1, exitRouteZ],
                [exitRightX, dropBusY, exitRouteZ],
                [mergeX, dropBusY, exitRouteZ],
                [mergeX, dropBusY, outBusZ],
                [mergeX, outBusY, outBusZ],
              ],
              { ...outMeta, floorIndex: storageAnchor.floorIndex }
            );
          } else {
            const exitEdgeY = Number((storageAnchor.outY + 1.1).toFixed(2));
            pushConduitPolyline(
              [
                [storageAnchor.outX, storageAnchor.backPortY, stOutZ],
                [storageAnchor.outX, storageAnchor.outY, stOutZ],
                [storageAnchor.outX, storageAnchor.outY, exitRouteZ],
                [storageAnchor.outX, exitEdgeY, exitRouteZ],
                [widthMeters, exitEdgeY, exitRouteZ],
              ],
              { ...outMeta, floorIndex: storageAnchor.floorIndex }
            );
            ports.push({
              id: `pt_final_out_${outIdx}`,
              kind: 'output',
              itemId: finalOut.itemId,
              label: `${t(outItem?.name, locale)} OUT`,
              color: outColor,
              x: widthMeters,
              y: exitEdgeY,
              z: exitRouteZ,
              ratePerMin: finalOut.ratePerMin,
            });
          }
        } else if (!noClip && outIdx === 0) {
          // Legacy compact single storage placement
          const stFloor = options.vertical && floorBuckets.length > 1 ? 0 : topFloor.floorIndex;
          const stZ = floorBuckets[stFloor]?.zBase ?? 0;
          const stX = widthMeters - stW / 2 - 1.2;
          const stY = lengthMeters - stL / 2 - 2.6;

          machines.push({
            id: `storage_out_0`,
            recipeId: 'STORAGE_OUT',
            machineId: storageClass,
            label: locale === 'pt-BR' ? 'Armazém de Saída' : 'Output Storage',
            recipeName: `${t(outItem?.name, locale)} (${finalOut.ratePerMin}/m)`,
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
                itemId: finalOut.itemId,
                itemName: t(outItem?.name, locale),
                form: 'solid',
                color: outColor,
                mk: outMk,
                ratePerMin: finalOut.ratePerMin,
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
          if (!options.modularTileable) {
            ports.push({
              id: `pt_final_out_${outIdx}`,
              kind: 'output',
              itemId: finalOut.itemId,
              label: `${t(outItem?.name, locale)} OUT`,
              color: outColor,
              x: widthMeters,
              y: stY,
              z: stZ + 1.1,
              ratePerMin: finalOut.ratePerMin,
            });
          }
        }
      } else if (prodAnchor) {
        // No Output Storage -> route final product directly to Floor 0 OUT → port (or Modular Bus Merger)!
        const targetY = options.modularTileable ? outBusY : Number((prodAnchor.outY + 1.1).toFixed(2));
        const targetX = options.modularTileable ? mergeX : widthMeters;
        const targetZ = options.modularTileable ? outBusZ : prodPortZ;

        if (prodAnchor.floorIndex === 0) {
          const routeZ = noClip ? allocFloorRouteZ(0, finalOut.itemId, 0) : prodPortZ;
          const rightX = allocRightLaneX(0);
          const dropY = options.modularTileable ? Number((outBusY + 1.0).toFixed(2)) : targetY;
          pushConduitPolyline(
            [
              [prodPortX, prodAnchor.outY, prodPortZ],
              [prodPortX, prodAnchor.outY, routeZ],
              [prodPortX, prodAnchor.outY + 1.1, routeZ],
              [rightX, prodAnchor.outY + 1.1, routeZ],
              [rightX, dropY, routeZ],
              [targetX, dropY, routeZ],
              [targetX, dropY, options.modularTileable ? targetZ : routeZ],
              ...(options.modularTileable ? ([[targetX, targetY, targetZ]] as [number, number, number][]) : []),
            ],
            { ...outMeta, floorIndex: 0 }
          );
          if (!options.modularTileable) {
            ports.push({
              id: `pt_final_out_${outIdx}`,
              kind: 'output',
              itemId: finalOut.itemId,
              label: `${t(outItem?.name, locale)} OUT`,
              color: outColor,
              x: widthMeters,
              y: targetY,
              z: routeZ,
              ratePerMin: finalOut.ratePerMin,
            });
          }
        } else {
          const srcRouteZ = noClip
            ? allocFloorRouteZ(prodAnchor.floorIndex, finalOut.itemId, prodAnchor.zBase)
            : prodPortZ;
          const dstRouteZ = noClip ? allocFloorRouteZ(0, finalOut.itemId, 0) : 1.1;
          const liftInfo = getOrCreateLift({
            itemId: finalOut.itemId,
            itemName: t(outItem?.name, locale),
            form: outForm,
            color: outColor,
            mk: outMk,
            ratePerMin: finalOut.ratePerMin,
            fromFloor: prodAnchor.floorIndex,
            toFloor: 0,
            zBottom: Math.min(srcRouteZ, dstRouteZ),
            zTop: Math.max(srcRouteZ, dstRouteZ),
            direction: 'down',
          });
          const srcRightX = allocRightLaneX(prodAnchor.floorIndex);
          if (liftInfo.created) {
            pushConduitPolyline(
              [
                [prodPortX, prodAnchor.outY, prodPortZ],
                [prodPortX, prodAnchor.outY, srcRouteZ],
                [prodPortX, prodAnchor.outY + 1.1, srcRouteZ],
                [srcRightX, prodAnchor.outY + 1.1, srcRouteZ],
                [srcRightX, shaftApproachY, srcRouteZ],
                [liftInfo.x, shaftApproachY, srcRouteZ],
                [liftInfo.x, liftInfo.y, srcRouteZ],
              ],
              { ...outMeta, floorIndex: prodAnchor.floorIndex }
            );
          }
          const dstRightX = allocRightLaneX(0);
          const exitY = options.modularTileable ? outBusY : shaftApproachY;
          const dropY = options.modularTileable ? Number((outBusY + 1.0).toFixed(2)) : exitY;
          pushConduitPolyline(
            [
              [liftInfo.x, liftInfo.y, dstRouteZ],
              [liftInfo.x, shaftApproachY, dstRouteZ],
              [dstRightX, shaftApproachY, dstRouteZ],
              [dstRightX, dropY, dstRouteZ],
              [targetX, dropY, dstRouteZ],
              [targetX, dropY, options.modularTileable ? targetZ : dstRouteZ],
              ...(options.modularTileable ? ([[targetX, exitY, targetZ]] as [number, number, number][]) : []),
            ],
            { ...outMeta, floorIndex: 0 }
          );
          if (!options.modularTileable) {
            ports.push({
              id: `pt_final_out_${outIdx}`,
              kind: 'output',
              itemId: finalOut.itemId,
              label: `${t(outItem?.name, locale)} OUT`,
              color: outColor,
              x: widthMeters,
              y: exitY,
              z: dstRouteZ,
              ratePerMin: finalOut.ratePerMin,
            });
          }
        }
      }

      if (options.modularTileable && outForm === 'solid') {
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
        junctions.push({
          id: `bj_${jIdx++}`,
          kind: 'merger',
          itemId: finalOut.itemId,
          form: 'solid',
          color: outColor,
          floorIndex: 0,
          x: mergeX,
          y: outBusY,
          z: outBusZ,
        });
        ports.push({
          id: `pt_final_out_${outIdx}`,
          kind: 'output',
          itemId: finalOut.itemId,
          label: `${t(outItem?.name, locale)} OUT`,
          color: outColor,
          x: widthMeters,
          y: outBusY,
          z: outBusZ,
          ratePerMin: finalOut.ratePerMin,
        });
      }
    });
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

  // 4. Horizontal Belts, Pipes & Vertical Mini-Lifts
  plan.conduits.forEach((c, idx) => {
    const isPipe = c.kind === 'pipe';
    const isVerticalLift =
      !isPipe && Math.hypot(c.x2 - c.x1, c.y2 - c.y1) < 0.12 && Math.abs(c.z2 - c.z1) >= 0.7;
    const tp = isPipe
      ? PIPE_TYPE_PATHS[c.mk] || PIPE_TYPE_PATHS[1]
      : isVerticalLift
      ? LIFT_TYPE_PATHS[c.mk] || LIFT_TYPE_PATHS[1]
      : BELT_TYPE_PATHS[c.mk] || BELT_TYPE_PATHS[1];
    const ent = makeEntity(
      tp,
      `FF_Cond_${idx}`,
      cx((c.x1 + c.x2) / 2),
      cy((c.y1 + c.y2) / 2),
      cz(isVerticalLift ? Math.min(c.z1, c.z2) : (c.z1 + c.z2) / 2)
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
    const polePath = POWER_POLE_TYPE_PATHS[p.mk] || POWER_POLE_TYPE_PATHS[1];
    objects.push(makeEntity(polePath, instName, cx(p.x), cy(p.y), cz(p.z + 1)));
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
