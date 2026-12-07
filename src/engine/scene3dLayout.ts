import type {
  GameData,
  ItemForm,
  Locale,
  ProgressionProfile,
  SolveResult,
  SolvedNode,
} from '../types/game';
import { GAME_DATA, t } from '../data/gameData';
import type { MacroGraphLayout } from './macroLayout';
import type { ManifoldLayout } from './manifoldLayout';
import type { CrossSectionRoutingResult } from './crossSectionRouter';

export interface Scene3DZone {
  id: string;
  recipeId?: string;
  kind: 'machine' | 'raw' | 'ext' | 'output' | 'byproduct';
  title: string;
  subtitle: string;
  accentColor: string;
  x: number; // center X in meters
  z: number; // center Z in meters
  width: number; // X span in meters
  depth: number; // Z span in meters
  machineCount: number;
  powerLabel: string;
  isExtractor?: boolean;
  isPower?: boolean;
}

export interface Scene3DMachine {
  id: string;
  nodeRecipeId: string;
  machineId: string;
  machineName: string;
  recipeName: string;
  accentColor: string;
  index: number;
  x: number; // center X in meters
  z: number; // center Z in meters
  width: number; // X meters
  depth: number; // Z meters
  height: number; // Y meters
  clockPercent: number;
  powerShards: number;
  somersloops: number;
  tag?: string;
  outputRateText: string;
  inputsSummary: string[];
  outputsSummary: string[];
  isBuilt: boolean;
  isPowerNode: boolean;
  isExtractorNode: boolean;
}

export interface Scene3DJunction {
  id: string;
  kind: 'splitter' | 'merger' | 'pipe-splitter' | 'pipe-merger' | 'balancer';
  itemId: string;
  itemName: string;
  form: ItemForm;
  color: string;
  secondaryColor?: string;
  x: number;
  y: number;
  z: number;
  inRate: number;
  branchRate: number;
  outRate: number;
  laneKey: string;
}

export interface Scene3DConduit {
  id: string;
  itemId: string;
  itemName: string;
  form: ItemForm;
  laneNumber: number;
  laneKey: string;
  color: string;
  secondaryColor?: string;
  ratePerMin: number;
  mk: number;
  /** 3D polyline points (X, Y height, Z) in meters — includes vertical risers when bridging over other lines! */
  points: { x: number; y: number; z: number }[];
  isCrossSection: boolean;
}

export interface Scene3DData {
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    centerX: number;
    centerZ: number;
    spanX: number;
    spanZ: number;
  };
  zones: Scene3DZone[];
  machines: Scene3DMachine[];
  junctions: Scene3DJunction[];
  conduits: Scene3DConduit[];
}

const PX_TO_M = 0.085;
const SOLID_BASE_Y = 1.15;
const FLUID_BASE_Y = 2.35;

const SOLID_LANE_PALETTE = [
  '#f59e0b',
  '#fb7185',
  '#38bdf8',
  '#a3e635',
  '#c084fc',
  '#2dd4bf',
  '#fb923c',
  '#facc15',
];
const FLUID_LANE_PALETTE = ['#22d3ee', '#818cf8', '#34d399', '#c084fc', '#38bdf8', '#60a5fa'];

const SOLID_ITEM_BASE_OFFSET: Record<string, number> = {
  Desc_Coal_C: 0,
  Desc_OreIron_C: 6,
  Desc_IronIngot_C: 0,
  Desc_IronPlate_C: 2,
  Desc_IronRod_C: 1,
  Desc_IronScrew_C: 3,
  Desc_IronPlateReinforced_C: 4,
  Desc_ModularFrame_C: 5,
  Desc_SteelIngot_C: 2,
  Desc_SteelPlate_C: 5,
  Desc_SteelPipe_C: 4,
  Desc_Rotor_C: 1,
  Desc_Stator_C: 3,
  Desc_Motor_C: 7,
};

export function get3DLaneColor(itemId: string, form: ItemForm, laneNumber = 1): string {
  const isFluid = form !== 'solid';
  const palette = isFluid ? FLUID_LANE_PALETTE : SOLID_LANE_PALETTE;
  let baseOffset = 0;
  if (isFluid) {
    if (itemId === 'Desc_Water_C') baseOffset = 0;
    else {
      let h = 0;
      for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) >>> 0;
      baseOffset = h % palette.length;
    }
  } else if (itemId in SOLID_ITEM_BASE_OFFSET) {
    baseOffset = SOLID_ITEM_BASE_OFFSET[itemId];
  } else {
    let h = 0;
    for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) >>> 0;
    baseOffset = h % palette.length;
  }
  return palette[(baseOffset + Math.max(0, laneNumber - 1)) % palette.length];
}

export function get3DMachineAccent(machineId: string): string {
  if (machineId.includes('Miner')) return '#38bdf8';
  if (machineId.includes('WaterPump')) return '#22d3ee';
  if (machineId.includes('OilPump')) return '#a855f7';
  if (machineId.includes('FrackingSmasher')) return '#2dd4bf';
  if (machineId.includes('Smelter')) return '#f97316';
  if (machineId.includes('Foundry')) return '#ea580c';
  if (machineId.includes('Constructor')) return '#3b82f6';
  if (machineId.includes('Assembler')) return '#a855f7';
  if (machineId.includes('Manufacturer')) return '#ec4899';
  if (machineId.includes('Refinery')) return '#14b8a6';
  if (machineId.includes('Blender')) return '#06b6d4';
  if (machineId.includes('Packager')) return '#eab308';
  if (machineId.includes('Generator')) return '#10b981';
  return '#94a3b8';
}

function getVisual3DHeight(machineId: string, gameData: GameData): number {
  const realH = gameData.machines[machineId]?.dimensions.height ?? 9;
  // Gently compress ultra-tall chimneys so the whole factory reads clearly at isometric angles
  // while preserving unmistakable relative stature (Generators & Refineries tower over Constructors!)
  return Number(Math.max(4.5, Math.min(22, 3.2 + realH * 0.45)).toFixed(2));
}

function fmtRate(r: number): string {
  if (r >= 100) return `${Math.round(r)}`;
  if (Math.abs(r - Math.round(r)) < 0.05) return `${Math.round(r)}`;
  return r.toFixed(1);
}

/**
 * Converts our 2D Macro + Smart Manifold + Cross-Section Continuous Belt layout
 * into a collision-free, real-meter 3D factory scene with raised pipe racks,
 * stackable overpass bridges for crossing belts, and full machine metadata!
 */
export function buildScene3DData(
  solveResult: SolveResult,
  macroLayout: MacroGraphLayout,
  manifolds: Record<string, ManifoldLayout>,
  crossRouting: CrossSectionRoutingResult,
  builtChecklist: Record<string, boolean>,
  _profile: ProgressionProfile,
  locale: Locale,
  gameData: GameData = GAME_DATA
): Scene3DData {
  const zones: Scene3DZone[] = [];
  const machines: Scene3DMachine[] = [];
  const junctions: Scene3DJunction[] = [];
  const conduits: Scene3DConduit[] = [];

  const nodeById = new Map<string, SolvedNode>();
  for (const n of solveResult.nodes) nodeById.set(n.recipeId, n);

  const toX = (px: number) => Number((px * PX_TO_M).toFixed(2));
  const toZ = (py: number) => Number((py * PX_TO_M).toFixed(2));

  // Track vertical segments globally (in meters) so perpendicular horizontal belts smoothly bridge OVER them in 3D!
  interface VertBar {
    x: number;
    zMin: number;
    zMax: number;
    y: number;
    itemId: string;
    laneNumber: number;
  }
  const verticalBars: VertBar[] = [];

  // 1. Zones, Machines & Internal Manifold Segments/Junctions
  for (const mn of macroLayout.nodes) {
    if (mn.kind !== 'machine') {
      const it = mn.itemId ? gameData.items[mn.itemId] : undefined;
      const isOut = mn.kind === 'output';
      const isByprod = mn.kind === 'byproduct';
      const isExt = mn.kind === 'ext';
      const accent = isExt ? '#10b981' : isOut ? '#f59e0b' : isByprod ? '#a855f7' : '#38bdf8';
      const rate =
        mn.kind === 'raw'
          ? solveResult.rawResources.find((r) => r.itemId === mn.itemId)?.ratePerMin ?? 0
          : isExt
          ? 0
          : isByprod
          ? solveResult.byproducts.find((b) => b.itemId === mn.itemId)?.ratePerMin ?? 0
          : solveResult.finalOutputs.find((o) => o.itemId === mn.itemId)?.ratePerMin ?? 0;

      zones.push({
        id: mn.id,
        kind: mn.kind,
        title: t(it?.name, locale),
        subtitle:
          rate > 0
            ? `${fmtRate(rate)}${it?.form === 'solid' ? '/m' : ' m³/m'}`
            : isExt
            ? locale === 'pt-BR'
              ? 'Entrada Externa'
              : 'External Input'
            : '',
        accentColor: accent,
        x: toX(mn.x + mn.width / 2),
        z: toZ(mn.y + mn.height / 2),
        width: Math.max(8, toX(mn.width)),
        depth: Math.max(6, toZ(mn.height)),
        machineCount: 1,
        powerLabel: '',
      });
      continue;
    }

    const solvedNode = nodeById.get(mn.id);
    const mf = manifolds[mn.id];
    if (!solvedNode || !mf) continue;

    const recipe = gameData.recipes[solvedNode.recipeId];
    const machine = gameData.machines[solvedNode.machineId];
    const extItem = solvedNode.extractedItemId
      ? gameData.items[solvedNode.extractedItemId]
      : undefined;
    const accent = get3DMachineAccent(solvedNode.machineId);
    const recipeName = solvedNode.isExtractorNode
      ? t(extItem?.name, locale)
      : t(recipe?.name, locale);
    const powerLabel = solvedNode.isPowerNode
      ? `+${Math.round(solvedNode.powerProductionMW)} MW`
      : `-${solvedNode.powerConsumptionMW.toFixed(1)} MW`;

    const primaryOut = solvedNode.outputs[0];
    const primaryOutItem = primaryOut ? gameData.items[primaryOut.itemId] : extItem;
    const outSummary = solvedNode.isPowerNode
      ? `+${Math.round(solvedNode.powerProductionMW)} MW`
      : primaryOut
      ? `${fmtRate(primaryOut.ratePerMin)}${primaryOutItem?.form === 'solid' ? '/m' : ' m³/m'}`
      : '';

    zones.push({
      id: mn.id,
      recipeId: solvedNode.recipeId,
      kind: 'machine',
      title: `${solvedNode.machineCount}× ${t(machine?.name, locale)}`,
      subtitle: `${recipeName} · ${outSummary}`,
      accentColor: accent,
      x: toX(mn.x + mf.totalWidth / 2),
      z: toZ(mn.y + mf.totalHeight / 2),
      width: toX(mf.totalWidth),
      depth: toZ(mf.totalHeight),
      machineCount: solvedNode.machineCount,
      powerLabel,
      isExtractor: solvedNode.isExtractorNode,
      isPower: solvedNode.isPowerNode,
    });

    const inputsSummary = solvedNode.inputs.map((inp) => {
      const it = gameData.items[inp.itemId];
      return `${fmtRate(inp.ratePerMin)}${it?.form === 'solid' ? '/m' : ' m³/m'} ${t(it?.name, locale)}`;
    });
    const outputsSummary = solvedNode.outputs.map((out) => {
      const it = gameData.items[out.itemId];
      return `${fmtRate(out.ratePerMin)}${it?.form === 'solid' ? '/m' : ' m³/m'} ${t(it?.name, locale)}`;
    });

    // Individual 3D Machines
    for (const slot of mf.machines) {
      const mId = slot.machineId ?? solvedNode.machineId;
      const slotMach = gameData.machines[mId];
      const slotOut = slot.outputPorts[0];
      const outRateText = slotOut
        ? `${fmtRate(slotOut.ratePerMin)}${slotOut.form === 'solid' ? '/m' : ' m³/m'}`
        : solvedNode.isPowerNode
        ? `${Math.round(((recipe?.powerGeneratedMW ?? 0) * slot.clockPercent) / 100)} MW`
        : '';

      machines.push({
        id: slot.id,
        nodeRecipeId: solvedNode.recipeId,
        machineId: mId,
        machineName: t(slotMach?.name, locale),
        recipeName,
        accentColor: get3DMachineAccent(mId),
        index: slot.index,
        x: toX(mn.x + slot.x + slot.width / 2),
        z: toZ(mn.y + slot.y + slot.height / 2),
        width: toX(slot.width * 0.86),
        depth: toZ(slot.height * 0.86),
        height: getVisual3DHeight(mId, gameData),
        clockPercent: slot.clockPercent,
        powerShards: slot.powerShards ?? 0,
        somersloops: slot.somersloops ?? 0,
        tag: slot.tag,
        outputRateText: outRateText,
        inputsSummary,
        outputsSummary,
        isBuilt: Boolean(builtChecklist[slot.id]),
        isPowerNode: solvedNode.isPowerNode,
        isExtractorNode: Boolean(solvedNode.isExtractorNode),
      });
    }

    // Internal Junctions (Splitters / Mergers / Pipe Crosses)
    for (const j of mf.junctions) {
      const it = gameData.items[j.itemId];
      const lanes = j.laneNumbers && j.laneNumbers.length > 0 ? j.laneNumbers : [1];
      const baseY = j.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
      junctions.push({
        id: `${mn.id}_${j.id}`,
        kind: j.kind,
        itemId: j.itemId,
        itemName: t(it?.name, locale),
        form: j.form,
        color: get3DLaneColor(j.itemId, j.form, lanes[0]),
        secondaryColor:
          lanes.length > 1 ? get3DLaneColor(j.itemId, j.form, lanes[1]) : undefined,
        x: toX(mn.x + j.x),
        y: baseY,
        z: toZ(mn.y + j.y),
        inRate: j.inRate,
        branchRate: j.branchRate,
        outRate: j.outRate,
        laneKey: `${j.itemId}:${lanes[0]}`,
      });
    }

    // First collect internal vertical spine segments for 3D overpass bridging
    for (const seg of mf.segments) {
      if (Math.abs(seg.x1 - seg.x2) < 1) {
        const y = seg.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
        const gx = toX(mn.x + seg.x1);
        const gz1 = toZ(mn.y + seg.y1);
        const gz2 = toZ(mn.y + seg.y2);
        verticalBars.push({
          x: gx,
          zMin: Math.min(gz1, gz2),
          zMax: Math.max(gz1, gz2),
          y,
          itemId: seg.itemId,
          laneNumber: seg.laneNumber ?? 1,
        });
      }
    }
  }

  // Also collect cross-section vertical segments for 3D bridging!
  for (const seg of crossRouting.segments) {
    if (Math.abs(seg.x1 - seg.x2) < 1) {
      const y = seg.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
      const gx = toX(seg.x1);
      const gz1 = toZ(seg.y1);
      const gz2 = toZ(seg.y2);
      verticalBars.push({
        x: gx,
        zMin: Math.min(gz1, gz2),
        zMax: Math.max(gz1, gz2),
        y,
        itemId: seg.itemId,
        laneNumber: seg.laneNumber,
      });
    }
  }

  // Helper to build a 3D path for a segment, adding smooth vertical bridge arches wherever
  // a horizontal belt/pipe crosses a same-elevation vertical belt/pipe of a DIFFERENT line!
  const build3DPoints = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    baseY: number,
    itemId: string,
    laneNumber: number
  ): { x: number; y: number; z: number }[] => {
    const isHoriz = Math.abs(z1 - z2) < 0.08;
    if (!isHoriz) {
      return [
        { x: x1, y: baseY, z: z1 },
        { x: x2, y: baseY, z: z2 },
      ];
    }

    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const dir = x2 >= x1 ? 1 : -1;
    const bridgeHalf = 1.1;
    const bridgeLift = 1.35;

    const crossings = verticalBars
      .filter(
        (vb) =>
          Math.abs(vb.y - baseY) < 0.6 &&
          !(vb.itemId === itemId && vb.laneNumber === laneNumber) &&
          z1 > vb.zMin + 0.25 &&
          z1 < vb.zMax - 0.25 &&
          vb.x > minX + bridgeHalf + 0.4 &&
          vb.x < maxX - bridgeHalf - 0.4
      )
      .map((vb) => vb.x)
      .sort((a, b) => (dir === 1 ? a - b : b - a));

    // Deduplicate closely spaced crossings
    const uniqueCross: number[] = [];
    for (const cx of crossings) {
      if (uniqueCross.length === 0 || Math.abs(cx - uniqueCross[uniqueCross.length - 1]) > 2.2) {
        uniqueCross.push(cx);
      }
    }

    if (uniqueCross.length === 0) {
      return [
        { x: x1, y: baseY, z: z1 },
        { x: x2, y: baseY, z: z2 },
      ];
    }

    const pts: { x: number; y: number; z: number }[] = [{ x: x1, y: baseY, z: z1 }];
    for (const cx of uniqueCross) {
      pts.push({ x: cx - dir * bridgeHalf, y: baseY, z: z1 });
      pts.push({ x: cx - dir * (bridgeHalf * 0.45), y: baseY + bridgeLift, z: z1 });
      pts.push({ x: cx + dir * (bridgeHalf * 0.45), y: baseY + bridgeLift, z: z1 });
      pts.push({ x: cx + dir * bridgeHalf, y: baseY, z: z1 });
    }
    pts.push({ x: x2, y: baseY, z: z2 });
    return pts;
  };

  // 2. Emit Internal Manifold Conduits
  for (const mn of macroLayout.nodes) {
    if (mn.kind !== 'machine') continue;
    const mf = manifolds[mn.id];
    if (!mf) continue;
    for (const seg of mf.segments) {
      const it = gameData.items[seg.itemId];
      const lanes =
        seg.sourceLanes && seg.sourceLanes.length > 0
          ? seg.sourceLanes
          : [seg.laneNumber ?? 1];
      const baseY = seg.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
      const x1 = toX(mn.x + seg.x1);
      const z1 = toZ(mn.y + seg.y1);
      const x2 = toX(mn.x + seg.x2);
      const z2 = toZ(mn.y + seg.y2);
      if (Math.hypot(x2 - x1, z2 - z1) < 0.05) continue;

      conduits.push({
        id: `${mn.id}_${seg.id}`,
        itemId: seg.itemId,
        itemName: t(it?.name, locale),
        form: seg.form,
        laneNumber: lanes[0],
        laneKey: `${seg.itemId}:${lanes[0]}`,
        color: get3DLaneColor(seg.itemId, seg.form, lanes[0]),
        secondaryColor:
          lanes.length > 1 ? get3DLaneColor(seg.itemId, seg.form, lanes[1]) : undefined,
        ratePerMin: seg.ratePerMin,
        mk: seg.mk,
        points: build3DPoints(x1, z1, x2, z2, baseY, seg.itemId, lanes[0]),
        isCrossSection: false,
      });
    }
  }

  // 3. Emit Cross-Section Conduits & Corridor DIV/UNI Junctions
  for (const seg of crossRouting.segments) {
    const it = gameData.items[seg.itemId];
    const lanes =
      seg.sourceLanes && seg.sourceLanes.length > 0 ? seg.sourceLanes : [seg.laneNumber];
    const baseY = seg.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
    const x1 = toX(seg.x1);
    const z1 = toZ(seg.y1);
    const x2 = toX(seg.x2);
    const z2 = toZ(seg.y2);
    if (Math.hypot(x2 - x1, z2 - z1) < 0.05) continue;

    conduits.push({
      id: seg.id,
      itemId: seg.itemId,
      itemName: t(it?.name, locale),
      form: seg.form,
      laneNumber: lanes[0],
      laneKey: `${seg.itemId}:${lanes[0]}`,
      color: get3DLaneColor(seg.itemId, seg.form, lanes[0]),
      secondaryColor:
        lanes.length > 1 ? get3DLaneColor(seg.itemId, seg.form, lanes[1]) : undefined,
      ratePerMin: seg.ratePerMin,
      mk: seg.mk,
      points: build3DPoints(x1, z1, x2, z2, baseY, seg.itemId, lanes[0]),
      isCrossSection: true,
    });
  }

  for (const j of crossRouting.junctions) {
    const it = gameData.items[j.itemId];
    const lanes = j.laneNumbers.length > 0 ? j.laneNumbers : [1];
    const baseY = j.form !== 'solid' ? FLUID_BASE_Y : SOLID_BASE_Y;
    junctions.push({
      id: j.id,
      kind: j.kind,
      itemId: j.itemId,
      itemName: t(it?.name, locale),
      form: j.form,
      color: get3DLaneColor(j.itemId, j.form, lanes[0]),
      secondaryColor:
        lanes.length > 1 ? get3DLaneColor(j.itemId, j.form, lanes[1]) : undefined,
      x: toX(j.x),
      y: baseY,
      z: toZ(j.y),
      inRate: j.inRate,
      branchRate: j.branchRate,
      outRate: j.outRate,
      laneKey: `${j.itemId}:${lanes[0]}`,
    });
  }

  // 4. Compute clean world bounds (snapped to 8m foundation grid!)
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const z of zones) {
    minX = Math.min(minX, z.x - z.width / 2);
    maxX = Math.max(maxX, z.x + z.width / 2);
    minZ = Math.min(minZ, z.z - z.depth / 2);
    maxZ = Math.max(maxZ, z.z + z.depth / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = -24;
    maxX = 24;
    minZ = -24;
    maxZ = 24;
  }
  minX = Math.floor((minX - 8) / 8) * 8;
  maxX = Math.ceil((maxX + 8) / 8) * 8;
  minZ = Math.floor((minZ - 8) / 8) * 8;
  maxZ = Math.ceil((maxZ + 8) / 8) * 8;

  return {
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX: (minX + maxX) / 2,
      centerZ: (minZ + maxZ) / 2,
      spanX: Math.max(24, maxX - minX),
      spanZ: Math.max(24, maxZ - minZ),
    },
    zones,
    machines,
    junctions,
    conduits,
  };
}
