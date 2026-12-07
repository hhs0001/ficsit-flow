import type {
  GameData,
  ItemForm,
  ProgressionProfile,
  SolvedNode,
} from '../types/game';
import {
  GAME_DATA,
  getBeltCapacity,
  getMinRequiredBeltMk,
  getMinRequiredPipeMk,
  getPipeCapacity,
} from '../data/gameData';

export interface ManifoldSegment {
  id: string;
  itemId: string;
  form: ItemForm;
  /** Physical spine line number (1, 2, 3...) for per-line color & hover tracing */
  laneNumber?: number;
  /** When fed by a Merger (UNI), holds all contributing source lane numbers (e.g. [1, 2]) */
  sourceLanes?: number[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ratePerMin: number;
  mk: number;
  showMkBadge: boolean;
  utilization: number; // 0..1
  channelType:
    | 'input-entry'
    | 'input-spine'
    | 'input-bus'
    | 'input-drop'
    | 'output-drop'
    | 'output-bus'
    | 'output-spine'
    | 'output-exit';
  rowIndex: number;
}

export interface ManifoldBoundaryPort {
  id: string;
  itemId: string;
  form: ItemForm;
  laneNumber: number;
  ratePerMin: number;
  mk: number;
  /** Local X coordinate on section border (0 for inputs, totalWidth for outputs) */
  x: number;
  /** Local Y coordinate on section border */
  y: number;
  primaryRowIndex: number;
}

export interface ManifoldJunctionNode {
  id: string;
  kind: 'splitter' | 'merger' | 'pipe-splitter' | 'pipe-merger' | 'balancer';
  role?: 'row' | 'spine-split' | 'spine-merge' | 'balancer-tree';
  splitRatioLabel?: string; // e.g., '1:2', '1:3'
  /** Physical lane numbers entering/passing through this junction (1 for DIV, 2+ for UNI!) */
  laneNumbers?: number[];
  itemId: string;
  form: ItemForm;
  x: number;
  y: number;
  inRate: number;
  branchRate: number;
  outRate: number;
  rowIndex: number;
}

export interface ManifoldMachineSlot {
  id: string;
  index: number; // 0-based overall machine index in this block
  rowIndex: number;
  colIndex: number;
  clockPercent: number;
  /** Optional custom tag for heterogeneous extractors (e.g. "Normal · Mk.1", "Impuro · Mk.1") */
  tag?: string;
  /** Optional machineId override (e.g. Miner Mk.1 vs Mk.2 in the same resource group) */
  machineId?: string;
  powerShards?: number;
  somersloops?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  inputPorts: { itemId: string; form: ItemForm; x: number; y: number; ratePerMin: number }[];
  outputPorts: { itemId: string; form: ItemForm; x: number; y: number; ratePerMin: number }[];
}

export interface ManifoldRowSummary {
  rowIndex: number;
  machineCount: number;
  inputs: { itemId: string; form: ItemForm; ratePerMin: number; mk: number; utilization: number }[];
  outputs: { itemId: string; form: ItemForm; ratePerMin: number; mk: number; utilization: number }[];
}

export interface ManifoldLayout {
  nodeId: string;
  machineId: string;
  style: 'manifold' | 'balancer';
  totalWidth: number;
  totalHeight: number;
  headerHeight: number;
  rowsPerGroup: number[];
  machines: ManifoldMachineSlot[];
  junctions: ManifoldJunctionNode[];
  segments: ManifoldSegment[];
  rowSummaries: ManifoldRowSummary[];
  /** Estimated warm-up time in seconds for solid manifold buffers to saturate */
  warmUpSeconds: number;
  splitterCount: number;
  mergerCount: number;
  pipeJunctionCount: number;
  /** Number of dedicated parallel spine lanes on the left */
  inputSpineLanes: {
    itemId: string;
    form: ItemForm;
    laneNumber: number;
    primaryRowIndex: number;
    rowAllocations: { rowIndex: number; ratePerMin: number }[];
    rowIndices: number[];
    ratePerMin: number;
    x: number;
    mk: number;
  }[];
  outputSpineLanes: {
    itemId: string;
    form: ItemForm;
    laneNumber: number;
    rowIndices: number[];
    ratePerMin: number;
    x: number;
    mk: number;
  }[];
  /** Exact physical entry ports on the left border (x = 0) of this section */
  inputPorts: ManifoldBoundaryPort[];
  /** Exact physical exit ports on the right border (x = totalWidth) of this section */
  outputPorts: ManifoldBoundaryPort[];
}

// Crisp, generous layout constants (in SVG logical pixels) so nothing ever overlaps or truncates!
const HEADER_HEIGHT = 66;
const PADDING_X = 28;
const PADDING_BOTTOM = 26;
const SPINE_LANE_SPACING = 54;
const SPINE_TO_ROW_GAP = 108;
const MACHINE_W = 124;
const MACHINE_H = 88;
const MACHINE_GAP_X = 34;
const CHANNEL_STEP_Y = 34;
const ROW_GAP_Y = 38;
const MAX_READABLE_PER_ROW = 8;

/**
 * Computes capacity-aware row partitioning so each row stays strictly within
 * the player's maxBeltMk and maxPipeMk without messy mid-row splits!
 */
export function computeOptimalRowPartition(
  node: SolvedNode,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): number[] {
  const n = node.machineCount;
  if (n <= 1) return [n];

  const maxBelt = getBeltCapacity(profile.maxBeltMk);
  const maxPipe = getPipeCapacity(profile.maxPipeMk);

  // Heterogeneous custom extractor nodes (e.g. [120/m Normal, 60/m Impure, 60/m Impure]):
  // Pack consecutive machines into rows strictly respecting Belt/Pipe Mk capacity!
  if (node.machineInstances && node.machineInstances.length === n && node.outputs.length === 1) {
    const outItem = gameData.items[node.outputs[0].itemId];
    const isFluid = outItem?.form !== 'solid';
    const cap =
      node.outputs[0].itemId === 'Desc_Water_C' && maxPipe === 300
        ? 240
        : isFluid
        ? maxPipe
        : maxBelt;
    const rows: number[] = [];
    let curCount = 0;
    let curSum = 0;
    for (const inst of node.machineInstances) {
      const r = inst.outputRatePerMin ?? 0;
      if (curCount > 0 && (curSum + r > cap + 1e-4 || curCount >= MAX_READABLE_PER_ROW)) {
        rows.push(curCount);
        curCount = 1;
        curSum = r;
      } else {
        curCount++;
        curSum += r;
      }
    }
    if (curCount > 0) rows.push(curCount);
    return rows;
  }
  const maxClock = Math.max(...node.machineClocks, 100);
  const totalClockSum = node.machineClocks.reduce((a, b) => a + b, 0) || n * 100;

  // Bottleneck machines per single row based on highest per-machine input/output rate
  let maxPerRow = MAX_READABLE_PER_ROW;

  for (const inp of node.inputs) {
    const isFluid = gameData.items[inp.itemId]?.form !== 'solid';
    const cap = isFluid ? maxPipe : maxBelt;
    const perMachineAtMax = inp.ratePerMin * (maxClock / totalClockSum);
    if (perMachineAtMax > 1e-6) {
      const limit = Math.max(1, Math.floor(cap / perMachineAtMax + 1e-6));
      maxPerRow = Math.min(maxPerRow, limit);
    }
  }

  for (const out of node.outputs) {
    const isFluid = gameData.items[out.itemId]?.form !== 'solid';
    // For Water Extractors on Pipe Mk.1 (300 m³/m), align to 2 extractors/row (240 m³/m = 80% load, zero sloshing!)
    const cap =
      node.isExtractorNode && out.itemId === 'Desc_Water_C' && maxPipe === 300
        ? 240
        : isFluid
        ? maxPipe
        : maxBelt;
    const perMachineAtMax = out.ratePerMin * (maxClock / totalClockSum);
    if (perMachineAtMax > 1e-6) {
      const limit = Math.max(1, Math.floor(cap / perMachineAtMax + 1e-6));
      maxPerRow = Math.min(maxPerRow, limit);
    }
  }

  const rows: number[] = [];
  let remaining = n;
  while (remaining > 0) {
    const take = Math.min(maxPerRow, remaining);
    rows.push(take);
    remaining -= take;
  }
  return rows;
}

/**
 * Generates a deterministic, zero-overlap orthogonal manifold schematic for a SolvedNode.
 * Key improvements over SCIM:
 *  - Capacity-aware row grouping (each row fits cleanly within 1 belt/pipe Mk)
 *  - Dedicated separated channels for Solids vs Fluids (never overlapping splitters & pipe junctions)
 *  - Dedicated spaced spine lanes on left (inputs) & right (outputs)
 *  - Smart Mk badges (only shown at lane start or when Mk steps down)
 *  - Exact per-segment remaining flow rates
 */
export function buildManifoldLayout(
  node: SolvedNode,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA,
  style: 'manifold' | 'balancer' = 'manifold'
): ManifoldLayout {
  const rowsPerGroup = computeOptimalRowPartition(node, profile, gameData);
  const maxBeltCap = getBeltCapacity(profile.maxBeltMk);
  const maxPipeCap = getPipeCapacity(profile.maxPipeMk);

  // Sort inputs so solids sit cleanly on top/outer channels and fluids sit cleanly closest to machine ports (zero crossing inside row!)
  const orderedInputs = [...node.inputs].sort((a, b) => {
    const fa = gameData.items[a.itemId]?.form === 'solid' ? 0 : 1;
    const fb = gameData.items[b.itemId]?.form === 'solid' ? 0 : 1;
    return fa - fb;
  });
  const orderedOutputs = [...node.outputs].sort((a, b) => {
    const fa = gameData.items[a.itemId]?.form === 'solid' ? 0 : 1;
    const fb = gameData.items[b.itemId]?.form === 'solid' ? 0 : 1;
    return fa - fb;
  });

  const totalClockSum = node.machineClocks.reduce((a, b) => a + b, 0) || node.machineCount * 100;

  // Precompute per-row flow totals (respecting exact per-instance output rates for heterogeneous custom miners!)
  const hasExplicitInstRates =
    Boolean(node.machineInstances && node.machineInstances.length === node.machineCount && node.outputs.length === 1);
  const rowSummaries: ManifoldRowSummary[] = [];
  let cursor = 0;
  for (let rIdx = 0; rIdx < rowsPerGroup.length; rIdx++) {
    const count = rowsPerGroup[rIdx];
    const rowClockSum = node.machineClocks
      .slice(cursor, cursor + count)
      .reduce((a, b) => a + b, 0);
    const share = rowClockSum / totalClockSum;
    const rowExplicitOutSum = hasExplicitInstRates
      ? node.machineInstances!
          .slice(cursor, cursor + count)
          .reduce((s, inst) => s + (inst.outputRatePerMin ?? 0), 0)
      : null;
    cursor += count;

    const rInputs = orderedInputs.map((inp) => {
      const form = gameData.items[inp.itemId]?.form ?? 'solid';
      const rate = Number((inp.ratePerMin * share).toFixed(2));
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(rate, profile.maxBeltMk)
          : getMinRequiredPipeMk(rate, profile.maxPipeMk);
      const cap = form === 'solid' ? getBeltCapacity(mk) : getPipeCapacity(mk);
      return { itemId: inp.itemId, form, ratePerMin: rate, mk, utilization: Math.min(1, rate / cap) };
    });

    const rOutputs = orderedOutputs.map((out) => {
      const form = gameData.items[out.itemId]?.form ?? 'solid';
      const rate =
        rowExplicitOutSum !== null
          ? Number(rowExplicitOutSum.toFixed(2))
          : Number((out.ratePerMin * share).toFixed(2));
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(rate, profile.maxBeltMk)
          : getMinRequiredPipeMk(rate, profile.maxPipeMk);
      const cap = form === 'solid' ? getBeltCapacity(mk) : getPipeCapacity(mk);
      return { itemId: out.itemId, form, ratePerMin: rate, mk, utilization: Math.min(1, rate / cap) };
    });

    rowSummaries.push({ rowIndex: rIdx, machineCount: count, inputs: rInputs, outputs: rOutputs });
  }

  // Real Satisfactory Input Spine Allocation (for BOTH Solids AND Fluids!):
  // Uses the exact physical incoming belts/pipes (e.g. 2x 120/m Coal Mk.2; 3x 240 m³/m Water Mk.1 = 2 Water Extractors/pipe)
  // and explicitly models every DIV (Splitter/Pipe Divider) and UNI (Merger/Pipe Combiner)!
  const inputSpineLanes: ManifoldLayout['inputSpineLanes'] = [];
  for (const inp of orderedInputs) {
    const form = gameData.items[inp.itemId]?.form ?? 'solid';
    const maxCap = form === 'solid' ? maxBeltCap : maxPipeCap;
    const rowDemands = rowSummaries.map(
      (rs) => rs.inputs.find((i) => i.itemId === inp.itemId)?.ratePerMin ?? 0
    );
    const totalRate = rowDemands.reduce((s, v) => s + v, 0);
    if (totalRate <= 1e-4) continue;

    // For Water on Pipe Mk.1 (300 m³/m), align incoming pipes to integer Water Extractors (2 × 120 = 240 m³/m, 80% load -> zero sloshing!)
    const preferredLineCap =
      inp.itemId === 'Desc_Water_C' && maxCap === 300 && totalRate > 300
        ? 240
        : maxCap;

    const minLines = Math.max(1, Math.ceil(totalRate / preferredLineCap - 1e-6));

    // Create K real incoming physical lines
    const lineSupplies: number[] = [];
    let remTotal = totalRate;
    for (let k = 0; k < minLines; k++) {
      const capHere = Math.min(preferredLineCap, remTotal);
      lineSupplies.push(Number(capHere.toFixed(2)));
      remTotal = Math.max(0, remTotal - capHere);
    }

    const lineRem = [...lineSupplies];
    const rowRem = [...rowDemands];
    const allocs: { rowIndex: number; ratePerMin: number }[][] = Array.from(
      { length: minLines },
      () => []
    );

    // Pass 1: Assign primary row to each incoming line (clean 1-to-1 first)
    for (let k = 0; k < minLines && k < rowRem.length; k++) {
      const flow = Math.min(lineRem[k], rowRem[k]);
      if (flow > 1e-4) {
        allocs[k].push({ rowIndex: k, ratePerMin: Number(flow.toFixed(2)) });
        lineRem[k] = Number((lineRem[k] - flow).toFixed(4));
        rowRem[k] = Number((rowRem[k] - flow).toFixed(4));
      }
    }

    // Pass 2: Route remaining overflow from lines into unsatisfied rows (creating explicit DIV on donor & UNI on receiver!)
    for (let rIdx = 0; rIdx < rowRem.length; rIdx++) {
      if (rowRem[rIdx] <= 1e-4) continue;
      for (let k = 0; k < minLines; k++) {
        if (lineRem[k] <= 1e-4 || rowRem[rIdx] <= 1e-4) continue;
        const flow = Math.min(lineRem[k], rowRem[rIdx]);
        allocs[k].push({ rowIndex: rIdx, ratePerMin: Number(flow.toFixed(2)) });
        lineRem[k] = Number((lineRem[k] - flow).toFixed(4));
        rowRem[rIdx] = Number((rowRem[rIdx] - flow).toFixed(4));
      }
    }

    for (let k = 0; k < minLines; k++) {
      const rate = lineSupplies[k];
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(rate, profile.maxBeltMk)
          : getMinRequiredPipeMk(rate, profile.maxPipeMk);
      const primaryRowIndex = allocs[k][0]?.rowIndex ?? Math.min(k, Math.max(0, rowRem.length - 1));
      const rowAllocs = allocs[k].sort((a, b) => a.rowIndex - b.rowIndex);
      inputSpineLanes.push({
        itemId: inp.itemId,
        form,
        laneNumber: k + 1,
        primaryRowIndex,
        rowAllocations: rowAllocs,
        rowIndices: rowAllocs.map((a) => a.rowIndex),
        ratePerMin: rate,
        x: 0,
        mk,
      });
    }
  }

  // Only allocate a wide vertical left spine channel when at least one lane splits across rows or merges into a row
  const hasRowMultiFeed = rowSummaries.some((_, rIdx) =>
    orderedInputs.some(
      (inp) =>
        inputSpineLanes.filter(
          (l) =>
            l.itemId === inp.itemId &&
            l.rowAllocations.some((a) => a.rowIndex === rIdx && a.ratePerMin > 1e-4)
        ).length > 1
    )
  );
  const needsLeftSpine =
    inputSpineLanes.some((l) => l.rowAllocations.length > 1) || hasRowMultiFeed;

  // Assign X coordinates to left spine lanes (keep generous spacing when spine routing is active)
  inputSpineLanes.forEach((lane, idx) => {
    lane.x = needsLeftSpine
      ? PADDING_X + 36 + idx * SPINE_LANE_SPACING
      : PADDING_X + idx * SPINE_LANE_SPACING;
  });

  const baseLeftWidth =
    inputSpineLanes.length === 0
      ? PADDING_X
      : needsLeftSpine
      ? PADDING_X + 36 + inputSpineLanes.length * SPINE_LANE_SPACING + SPINE_TO_ROW_GAP
      : 78;

  // Group outputs onto right spine lanes (1-based laneNumber per item so every item starts cleanly at #1!)
  const outputSpineLanes: ManifoldLayout['outputSpineLanes'] = [];
  for (const out of orderedOutputs) {
    const form = gameData.items[out.itemId]?.form ?? 'solid';
    const rawCap = form === 'solid' ? maxBeltCap : maxPipeCap;
    const maxCap =
      node.isExtractorNode && out.itemId === 'Desc_Water_C' && rawCap === 300 ? 240 : rawCap;
    let currentRows: number[] = [];
    let currentRate = 0;
    let itemLaneCounter = 0;

    for (const rs of rowSummaries) {
      const rRate = rs.outputs.find((o) => o.itemId === out.itemId)?.ratePerMin ?? 0;
      if (currentRows.length > 0 && currentRate + rRate > maxCap + 1e-4) {
        const mk =
          form === 'solid'
            ? getMinRequiredBeltMk(currentRate, profile.maxBeltMk)
            : getMinRequiredPipeMk(currentRate, profile.maxPipeMk);
        itemLaneCounter++;
        outputSpineLanes.push({
          itemId: out.itemId,
          form,
          laneNumber: itemLaneCounter,
          rowIndices: currentRows,
          ratePerMin: Number(currentRate.toFixed(2)),
          x: 0,
          mk,
        });
        currentRows = [rs.rowIndex];
        currentRate = rRate;
      } else {
        currentRows.push(rs.rowIndex);
        currentRate += rRate;
      }
    }
    if (currentRows.length > 0) {
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(currentRate, profile.maxBeltMk)
          : getMinRequiredPipeMk(currentRate, profile.maxPipeMk);
      itemLaneCounter++;
      outputSpineLanes.push({
        itemId: out.itemId,
        form,
        laneNumber: itemLaneCounter,
        rowIndices: currentRows,
        ratePerMin: Number(currentRate.toFixed(2)),
        x: 0,
        mk,
      });
    }
  }

  const needsRightSpine = outputSpineLanes.some((l) => l.rowIndices.length > 1);
  const maxMachinesInAnyRow = Math.max(...rowsPerGroup, 1);
  const machinesAreaWidth =
    maxMachinesInAnyRow * MACHINE_W + (maxMachinesInAnyRow - 1) * MACHINE_GAP_X;

  const baseRightWidth =
    outputSpineLanes.length === 0
      ? PADDING_X
      : needsRightSpine
      ? SPINE_TO_ROW_GAP + outputSpineLanes.length * SPINE_LANE_SPACING + PADDING_X
      : 78;

  const naturalWidth = baseLeftWidth + machinesAreaWidth + baseRightWidth;
  // Minimum 500px ensures 2-line headers with full machine + recipe names NEVER truncate
  const totalWidth = Math.max(500, naturalWidth);
  const extraCenterPad = Math.max(0, Math.round((totalWidth - naturalWidth) / 2));
  const leftSpineWidth = needsLeftSpine ? baseLeftWidth : baseLeftWidth + extraCenterPad;

  outputSpineLanes.forEach((lane, idx) => {
    lane.x = needsRightSpine
      ? leftSpineWidth + machinesAreaWidth + SPINE_TO_ROW_GAP + idx * SPINE_LANE_SPACING
      : totalWidth;
  });

  const machines: ManifoldMachineSlot[] = [];
  const junctions: ManifoldJunctionNode[] = [];
  const segments: ManifoldSegment[] = [];

  let segId = 0;
  let juncId = 0;
  let splitterCount = 0;
  let mergerCount = 0;
  let pipeJunctionCount = 0;

  let currentY = HEADER_HEIGHT + 34;
  let machineIdx = 0;

  // Extra vertical headroom above each row when rendering a Load Balancer splitter tree
  const balancerDepthForRow = (count: number) =>
    style === 'balancer' && count > 1 ? Math.ceil(Math.log2(count)) : 0;
  const maxSolidBalancerDepth =
    style === 'balancer' && orderedInputs.some((i) => gameData.items[i.itemId]?.form === 'solid')
      ? Math.max(...rowsPerGroup.map(balancerDepthForRow), 0)
      : 0;
  const balancerExtraH = maxSolidBalancerDepth * 26;

  const inputChannelBlockH =
    orderedInputs.length * CHANNEL_STEP_Y +
    balancerExtraH +
    (orderedInputs.length > 0 ? 12 : 0);
  const outputChannelBlockH = orderedOutputs.length * CHANNEL_STEP_Y + (orderedOutputs.length > 0 ? 12 : 0);

  // Track where each spine lane connects per row so we draw clean vertical trunks!
  const inputLaneRowTapY = new Map<number, { rowIdx: number; y: number; rate: number }[]>();
  const outputLaneRowTapY = new Map<number, { rowIdx: number; y: number; rate: number }[]>();

  for (let rIdx = 0; rIdx < rowsPerGroup.length; rIdx++) {
    const count = rowsPerGroup[rIdx];
    const rowTopY = currentY;
    const machineTopY = rowTopY + inputChannelBlockH;

    // 1. Place machines in this row
    const rowMachineSlots: ManifoldMachineSlot[] = [];
    for (let c = 0; c < count; c++) {
      const inst = node.machineInstances?.[machineIdx];
      const mClock = inst?.clockPercent ?? node.machineClocks[machineIdx] ?? 100;
      const mShare = mClock / totalClockSum;
      const mx = leftSpineWidth + c * (MACHINE_W + MACHINE_GAP_X);

      // Evenly spread input ports across the top edge of the machine so vertical drops never collide!
      const inputPorts = orderedInputs.map((inp, iIdx) => {
        const form = gameData.items[inp.itemId]?.form ?? 'solid';
        const px = mx + ((iIdx + 1) / (orderedInputs.length + 1)) * MACHINE_W;
        return {
          itemId: inp.itemId,
          form,
          x: px,
          y: machineTopY,
          ratePerMin: Number((inp.ratePerMin * mShare).toFixed(2)),
        };
      });

      const outputPorts = orderedOutputs.map((out, oIdx) => {
        const form = gameData.items[out.itemId]?.form ?? 'solid';
        const px = mx + ((oIdx + 1) / (orderedOutputs.length + 1)) * MACHINE_W;
        const explicitRate =
          hasExplicitInstRates && inst?.outputRatePerMin !== undefined
            ? inst.outputRatePerMin
            : Number((out.ratePerMin * mShare).toFixed(2));
        return {
          itemId: out.itemId,
          form,
          x: px,
          y: machineTopY + MACHINE_H,
          ratePerMin: explicitRate,
        };
      });

      const slotShards =
        inst?.powerShards ??
        (mClock <= 100.001 ? 0 : mClock <= 150.001 ? 1 : mClock <= 200.001 ? 2 : 3);

      const slot: ManifoldMachineSlot = {
        id: `${node.recipeId}_m_${machineIdx}`,
        index: machineIdx,
        rowIndex: rIdx,
        colIndex: c,
        clockPercent: mClock,
        tag: inst?.tag,
        machineId: inst?.machineId ?? node.machineId,
        powerShards: slotShards,
        somersloops: node.somersloopsPerMachine,
        x: mx,
        y: machineTopY,
        width: MACHINE_W,
        height: MACHINE_H,
        inputPorts,
        outputPorts,
      };
      machines.push(slot);
      rowMachineSlots.push(slot);
      machineIdx++;
    }

    // 2. Build dedicated horizontal Input Manifold Channels above the row
    const maxSpineX =
      inputSpineLanes.length > 0 ? inputSpineLanes[inputSpineLanes.length - 1].x : PADDING_X;

    orderedInputs.forEach((inp, iIdx) => {
      const form = gameData.items[inp.itemId]?.form ?? 'solid';
      const channelY = rowTopY + iIdx * CHANNEL_STEP_Y + 14;

      // Find ALL spine lanes feeding this (item, row) — if >1, place an explicit Spine MERGER!
      const feedingLanes = inputSpineLanes
        .map((l, idx) => ({
          laneIdx: idx,
          lane: l,
          alloc: l.itemId === inp.itemId ? l.rowAllocations.find((a) => a.rowIndex === rIdx) : undefined,
        }))
        .filter((x) => x.alloc && x.alloc.ratePerMin > 1e-4);

      let remainingRate = rowMachineSlots.reduce(
        (sum, m) => sum + (m.inputPorts[iIdx]?.ratePerMin ?? 0),
        0
      );

      let rowEntryX = PADDING_X;
      let rowLaneNumber: number | undefined = undefined;
      let rowSourceLanes: number[] | undefined = undefined;

      if (feedingLanes.length === 1) {
        const fl = feedingLanes[0];
        // When no vertical spine is needed, enter directly from the left border (x = 0) straight into the row!
        rowEntryX = needsLeftSpine ? fl.lane.x : 0;
        rowLaneNumber = fl.lane.laneNumber;
        rowSourceLanes = [fl.lane.laneNumber];
        const list = inputLaneRowTapY.get(fl.laneIdx) ?? [];
        list.push({ rowIdx: rIdx, y: channelY, rate: fl.alloc!.ratePerMin });
        inputLaneRowTapY.set(fl.laneIdx, list);
      } else if (feedingLanes.length > 1) {
        // Explicit UNIFICADOR (Belt Merger or Pipe Combiner) combining 2+ branches right before the row!
        const mergeX = maxSpineX + (form === 'solid' ? 24 : 44);
        rowEntryX = mergeX;
        rowLaneNumber = feedingLanes[0].lane.laneNumber;
        rowSourceLanes = feedingLanes.map((fl) => fl.lane.laneNumber);
        const kind = form === 'solid' ? 'merger' : 'pipe-merger';
        if (kind === 'merger') mergerCount++;
        else pipeJunctionCount++;

        const firstRate = feedingLanes[0].alloc!.ratePerMin;
        const secondRate = feedingLanes
          .slice(1)
          .reduce((s, fl) => s + fl.alloc!.ratePerMin, 0);

        junctions.push({
          id: `j_${juncId++}`,
          kind,
          role: 'spine-merge',
          laneNumbers: rowSourceLanes,
          itemId: inp.itemId,
          form,
          x: mergeX,
          y: channelY,
          inRate: Number(firstRate.toFixed(2)),
          branchRate: Number(secondRate.toFixed(2)),
          outRate: Number(remainingRate.toFixed(2)),
          rowIndex: rIdx,
        });

        // Route each contributing spine lane cleanly into the Merger!
        feedingLanes.forEach((fl, fIdx) => {
          const branchY = channelY + (fIdx === 0 ? 0 : -14 * fIdx);
          const list = inputLaneRowTapY.get(fl.laneIdx) ?? [];
          list.push({ rowIdx: rIdx, y: branchY, rate: fl.alloc!.ratePerMin });
          inputLaneRowTapY.set(fl.laneIdx, list);

          const bRate = fl.alloc!.ratePerMin;
          const bMk =
            form === 'solid'
              ? getMinRequiredBeltMk(bRate, profile.maxBeltMk)
              : getMinRequiredPipeMk(bRate, profile.maxPipeMk);
          const bCap = form === 'solid' ? getBeltCapacity(bMk) : getPipeCapacity(bMk);

          // Horizontal run from spine lane X to mergeX (keeping THAT specific lane's color!)
          segments.push({
            id: `seg_${segId++}`,
            itemId: inp.itemId,
            form,
            laneNumber: fl.lane.laneNumber,
            x1: fl.lane.x,
            y1: branchY,
            x2: mergeX,
            y2: branchY,
            ratePerMin: Number(bRate.toFixed(2)),
            mk: bMk,
            showMkBadge: false,
            utilization: Number(Math.min(1, bRate / bCap).toFixed(3)),
            channelType: 'input-spine',
            rowIndex: rIdx,
          });
          // Short vertical drop into merger if offset
          if (branchY !== channelY) {
            segments.push({
              id: `seg_${segId++}`,
              itemId: inp.itemId,
              form,
              laneNumber: fl.lane.laneNumber,
              x1: mergeX,
              y1: branchY,
              x2: mergeX,
              y2: channelY,
              ratePerMin: Number(bRate.toFixed(2)),
              mk: bMk,
              showMkBadge: false,
              utilization: Number(Math.min(1, bRate / bCap).toFixed(3)),
              channelType: 'input-spine',
              rowIndex: rIdx,
            });
          }
        });
      }

      // LOAD BALANCER MODE (Binary/Ternary Splitter Tree for solid lines with >= 2 machines!)
      if (style === 'balancer' && form === 'solid' && rowMachineSlots.length >= 2) {
        const ports = rowMachineSlots.map((m) => m.inputPorts[iIdx]);
        const treeTopY = channelY;
        const treeBottomY = machineTopY - 12;
        const levels = Math.max(1, Math.ceil(Math.log2(ports.length)));
        const levelStepY = (treeBottomY - treeTopY) / Math.max(1, levels);

        const buildTree = (
          slice: typeof ports,
          level: number,
          inRate: number
        ): { x: number; y: number } => {
          if (slice.length === 1) {
            const p = slice[0];
            return { x: p.x, y: p.y };
          }
          const y = treeTopY + level * levelStepY;
          const groups =
            slice.length === 3
              ? [[slice[0]], [slice[1]], [slice[2]]]
              : [
                  slice.slice(0, Math.ceil(slice.length / 2)),
                  slice.slice(Math.ceil(slice.length / 2)),
                ];

          const children = groups.map((g) => {
            const gRate = g.reduce((s, p) => s + p.ratePerMin, 0);
            return {
              rate: gRate,
              target: buildTree(g, level + 1, gRate),
            };
          });

          const cx =
            (children[0].target.x + children[children.length - 1].target.x) / 2;

          splitterCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind: 'balancer',
            role: 'balancer-tree',
            splitRatioLabel: `1:${children.length}`,
            itemId: inp.itemId,
            form,
            x: cx,
            y,
            inRate: Number(inRate.toFixed(2)),
            branchRate: Number((inRate / children.length).toFixed(2)),
            outRate: Number((inRate / children.length).toFixed(2)),
            rowIndex: rIdx,
          });

          for (const ch of children) {
            const segMk = getMinRequiredBeltMk(ch.rate, profile.maxBeltMk);
            const cap = getBeltCapacity(segMk);
            const util = Number(Math.min(1, ch.rate / cap).toFixed(3));
            if (Math.abs(ch.target.x - cx) > 1) {
              segments.push({
                id: `seg_${segId++}`,
                itemId: inp.itemId,
                form,
                x1: cx,
                y1: y,
                x2: ch.target.x,
                y2: y,
                ratePerMin: Number(ch.rate.toFixed(2)),
                mk: segMk,
                showMkBadge: level === 0,
                utilization: util,
                channelType: 'input-bus',
                rowIndex: rIdx,
              });
            }
            segments.push({
              id: `seg_${segId++}`,
              itemId: inp.itemId,
              form,
              x1: ch.target.x,
              y1: y,
              x2: ch.target.x,
              y2: ch.target.y,
              ratePerMin: Number(ch.rate.toFixed(2)),
              mk: segMk,
              showMkBadge: false,
              utilization: util,
              channelType: 'input-drop',
              rowIndex: rIdx,
            });
          }

          return { x: cx, y };
        };

        const root = buildTree(ports, 0, remainingRate);
        const rootMk = getMinRequiredBeltMk(remainingRate, profile.maxBeltMk);
        const rootCap = getBeltCapacity(rootMk);
        segments.push({
          id: `seg_${segId++}`,
          itemId: inp.itemId,
          form,
          x1: rowEntryX,
          y1: treeTopY,
          x2: root.x,
          y2: treeTopY,
          ratePerMin: Number(remainingRate.toFixed(2)),
          mk: rootMk,
          showMkBadge: true,
          utilization: Number(Math.min(1, remainingRate / rootCap).toFixed(3)),
          channelType: 'input-bus',
          rowIndex: rIdx,
        });
        return;
      }

      let prevX = rowEntryX;
      let prevMk = -1;

      for (let c = 0; c < rowMachineSlots.length; c++) {
        const port = rowMachineSlots[c].inputPorts[iIdx];
        const segMk =
          form === 'solid'
            ? getMinRequiredBeltMk(remainingRate, profile.maxBeltMk)
            : getMinRequiredPipeMk(remainingRate, profile.maxPipeMk);
        const cap = form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

        // Horizontal segment from spine/prev splitter to this port's X
        segments.push({
          id: `seg_${segId++}`,
          itemId: inp.itemId,
          form,
          laneNumber: rowLaneNumber,
          sourceLanes: rowSourceLanes,
          x1: prevX,
          y1: channelY,
          x2: port.x,
          y2: channelY,
          ratePerMin: Number(remainingRate.toFixed(2)),
          mk: segMk,
          showMkBadge: segMk !== prevMk, // Only show Mk badge when it starts or steps down!
          utilization: Number(Math.min(1, remainingRate / cap).toFixed(3)),
          channelType: 'input-bus',
          rowIndex: rIdx,
        });
        prevMk = segMk;

        const nextRemaining = Math.max(0, remainingRate - port.ratePerMin);

        // Place splitter / pipe divider if there is a next machine in the row
        if (c < rowMachineSlots.length - 1) {
          const kind = form === 'solid' ? 'splitter' : 'pipe-splitter';
          if (kind === 'splitter') splitterCount++;
          else pipeJunctionCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind,
            role: 'row',
            laneNumbers: rowSourceLanes,
            itemId: inp.itemId,
            form,
            x: port.x,
            y: channelY,
            inRate: Number(remainingRate.toFixed(2)),
            branchRate: port.ratePerMin,
            outRate: Number(nextRemaining.toFixed(2)),
            rowIndex: rIdx,
          });
        }

        // Vertical drop into machine input port
        const dropMk =
          form === 'solid'
            ? getMinRequiredBeltMk(port.ratePerMin, profile.maxBeltMk)
            : getMinRequiredPipeMk(port.ratePerMin, profile.maxPipeMk);
        const dropCap = form === 'solid' ? getBeltCapacity(dropMk) : getPipeCapacity(dropMk);
        segments.push({
          id: `seg_${segId++}`,
          itemId: inp.itemId,
          form,
          laneNumber: rowLaneNumber,
          sourceLanes: rowSourceLanes,
          x1: port.x,
          y1: channelY,
          x2: port.x,
          y2: port.y,
          ratePerMin: port.ratePerMin,
          mk: dropMk,
          showMkBadge: false,
          utilization: Number(Math.min(1, port.ratePerMin / dropCap).toFixed(3)),
          channelType: 'input-drop',
          rowIndex: rIdx,
        });

        prevX = port.x;
        remainingRate = nextRemaining;
      }
    });

    // 3. Build dedicated horizontal Output Manifold Channels below the row
    orderedOutputs.forEach((out, oIdx) => {
      const form = gameData.items[out.itemId]?.form ?? 'solid';
      const channelY = machineTopY + MACHINE_H + 16 + oIdx * CHANNEL_STEP_Y;
      const laneIdx = outputSpineLanes.findIndex(
        (l) => l.itemId === out.itemId && l.rowIndices.includes(rIdx)
      );
      const outLane = laneIdx >= 0 ? outputSpineLanes[laneIdx] : undefined;
      const outLaneNum = outLane?.laneNumber ?? 1;
      const isSingleTapOutLane = !outLane || outLane.rowIndices.length <= 1;
      // If this output lane serves only 1 row, run straight out to the right border (x = totalWidth)!
      const spineX = isSingleTapOutLane ? totalWidth : outLane.x;

      let accumRate = 0;
      let prevMk = -1;

      for (let c = 0; c < rowMachineSlots.length; c++) {
        const port = rowMachineSlots[c].outputPorts[oIdx];
        const dropMk =
          form === 'solid'
            ? getMinRequiredBeltMk(port.ratePerMin, profile.maxBeltMk)
            : getMinRequiredPipeMk(port.ratePerMin, profile.maxPipeMk);
        const dropCap = form === 'solid' ? getBeltCapacity(dropMk) : getPipeCapacity(dropMk);

        // Vertical drop from machine output port down to merger channel
        segments.push({
          id: `seg_${segId++}`,
          itemId: out.itemId,
          form,
          laneNumber: outLaneNum,
          x1: port.x,
          y1: port.y,
          x2: port.x,
          y2: channelY,
          ratePerMin: port.ratePerMin,
          mk: dropMk,
          showMkBadge: false,
          utilization: Number(Math.min(1, port.ratePerMin / dropCap).toFixed(3)),
          channelType: 'output-drop',
          rowIndex: rIdx,
        });

        const prevRate = accumRate;
        accumRate += port.ratePerMin;

        // Place merger / pipe combiner starting from 2nd machine (combining previous + current)
        if (c > 0) {
          const kind = form === 'solid' ? 'merger' : 'pipe-merger';
          if (kind === 'merger') mergerCount++;
          else pipeJunctionCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind,
            role: 'row',
            laneNumbers: [outLaneNum],
            itemId: out.itemId,
            form,
            x: port.x,
            y: channelY,
            inRate: Number(prevRate.toFixed(2)),
            branchRate: port.ratePerMin,
            outRate: Number(accumRate.toFixed(2)),
            rowIndex: rIdx,
          });
        }

        const nextX =
          c < rowMachineSlots.length - 1 ? rowMachineSlots[c + 1].outputPorts[oIdx].x : spineX;
        const segMk =
          form === 'solid'
            ? getMinRequiredBeltMk(accumRate, profile.maxBeltMk)
            : getMinRequiredPipeMk(accumRate, profile.maxPipeMk);
        const cap = form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

        segments.push({
          id: `seg_${segId++}`,
          itemId: out.itemId,
          form,
          laneNumber: outLaneNum,
          x1: port.x,
          y1: channelY,
          x2: nextX,
          y2: channelY,
          ratePerMin: Number(accumRate.toFixed(2)),
          mk: segMk,
          showMkBadge: segMk !== prevMk || c === rowMachineSlots.length - 1,
          utilization: Number(Math.min(1, accumRate / cap).toFixed(3)),
          channelType: 'output-bus',
          rowIndex: rIdx,
        });
        prevMk = segMk;
      }

      if (laneIdx >= 0) {
        const list = outputLaneRowTapY.get(laneIdx) ?? [];
        list.push({ rowIdx: rIdx, y: channelY, rate: accumRate });
        outputLaneRowTapY.set(laneIdx, list);
      }
    });

    currentY = machineTopY + MACHINE_H + outputChannelBlockH + ROW_GAP_Y;
  }

  // 4. Draw continuous Left Entry + Bi-Directional Spine Trunks and Right Exit Ports!
  const inputPorts: ManifoldBoundaryPort[] = [];
  const outputPorts: ManifoldBoundaryPort[] = [];
  const usedLeftPortYs: number[] = [];

  inputSpineLanes.forEach((lane, laneIdx) => {
    const taps = (inputLaneRowTapY.get(laneIdx) ?? []).sort((a, b) => a.y - b.y);
    if (taps.length === 0) return;

    const primaryTap = taps.find((t) => t.rowIdx === lane.primaryRowIndex) ?? taps[0];
    let entryY = primaryTap.y;

    // Guarantee strictly distinct Y coordinates on the left boundary (x = 0)
    while (usedLeftPortYs.some((uy) => Math.abs(uy - entryY) < 16)) {
      entryY -= 18;
    }
    usedLeftPortYs.push(entryY);

    inputPorts.push({
      id: `in_${lane.itemId}_${lane.laneNumber}`,
      itemId: lane.itemId,
      form: lane.form,
      laneNumber: lane.laneNumber,
      ratePerMin: lane.ratePerMin,
      mk: lane.mk,
      x: 0,
      y: entryY,
      primaryRowIndex: lane.primaryRowIndex,
    });

    // When no left spine is needed, the row's input-bus already starts directly at x = 0!
    if (!needsLeftSpine) return;

    const entryMk =
      lane.form === 'solid'
        ? getMinRequiredBeltMk(lane.ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(lane.ratePerMin, profile.maxPipeMk);
    const entryCap = lane.form === 'solid' ? getBeltCapacity(entryMk) : getPipeCapacity(entryMk);

    // Horizontal entry belt/pipe straight from the left organizer border (x = 0) into lane.x
    segments.push({
      id: `seg_${segId++}`,
      itemId: lane.itemId,
      form: lane.form,
      laneNumber: lane.laneNumber,
      x1: 0,
      y1: entryY,
      x2: lane.x,
      y2: entryY,
      ratePerMin: Number(lane.ratePerMin.toFixed(2)),
      mk: entryMk,
      showMkBadge: false,
      utilization: Number(Math.min(1, lane.ratePerMin / entryCap).toFixed(3)),
      channelType: 'input-entry',
      rowIndex: lane.primaryRowIndex,
    });

    const atEntry = taps.find((t) => Math.abs(t.y - entryY) < 0.5);
    const above = taps.filter((t) => t.y < entryY - 0.5).sort((a, b) => b.y - a.y); // going UP
    const below = taps.filter((t) => t.y > entryY + 0.5).sort((a, b) => a.y - b.y); // going DOWN

    const localRate = atEntry?.rate ?? 0;
    const upTotal = above.reduce((s, t) => s + t.rate, 0);
    const downTotal = below.reduce((s, t) => s + t.rate, 0);
    const outgoingBranches =
      (localRate > 1e-4 ? 1 : 0) + (upTotal > 1e-4 ? 1 : 0) + (downTotal > 1e-4 ? 1 : 0);

    if (outgoingBranches >= 2) {
      const kind = lane.form === 'solid' ? 'splitter' : 'pipe-splitter';
      if (kind === 'splitter') splitterCount++;
      else pipeJunctionCount++;
      const mainBranch = localRate > 1e-4 ? localRate : upTotal;
      junctions.push({
        id: `j_${juncId++}`,
        kind,
        role: 'spine-split',
        laneNumbers: [lane.laneNumber],
        itemId: lane.itemId,
        form: lane.form,
        x: lane.x,
        y: entryY,
        inRate: Number(lane.ratePerMin.toFixed(2)),
        branchRate: Number(mainBranch.toFixed(2)),
        outRate: Number(Math.max(0, lane.ratePerMin - mainBranch).toFixed(2)),
        rowIndex: lane.primaryRowIndex,
      });
    }

    // Helper to route a vertical spine branch (either UP or DOWN from entryY)
    const routeVerticalBranch = (branchTaps: typeof taps, initialRate: number) => {
      let rem = initialRate;
      let prevY = entryY;
      for (let tIdx = 0; tIdx < branchTaps.length; tIdx++) {
        const tap = branchTaps[tIdx];
        const segMk =
          lane.form === 'solid'
            ? getMinRequiredBeltMk(rem, profile.maxBeltMk)
            : getMinRequiredPipeMk(rem, profile.maxPipeMk);
        const cap = lane.form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

        segments.push({
          id: `seg_${segId++}`,
          itemId: lane.itemId,
          form: lane.form,
          laneNumber: lane.laneNumber,
          x1: lane.x,
          y1: prevY,
          x2: lane.x,
          y2: tap.y,
          ratePerMin: Number(rem.toFixed(2)),
          mk: segMk,
          showMkBadge: false,
          utilization: Number(Math.min(1, rem / cap).toFixed(3)),
          channelType: 'input-spine',
          rowIndex: tap.rowIdx,
        });

        if (tIdx < branchTaps.length - 1) {
          const kind = lane.form === 'solid' ? 'splitter' : 'pipe-splitter';
          if (kind === 'splitter') splitterCount++;
          else pipeJunctionCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind,
            role: 'spine-split',
            laneNumbers: [lane.laneNumber],
            itemId: lane.itemId,
            form: lane.form,
            x: lane.x,
            y: tap.y,
            inRate: Number(rem.toFixed(2)),
            branchRate: Number(tap.rate.toFixed(2)),
            outRate: Number(Math.max(0, rem - tap.rate).toFixed(2)),
            rowIndex: tap.rowIdx,
          });
        }

        rem = Math.max(0, rem - tap.rate);
        prevY = tap.y;
      }
    };

    if (below.length > 0) routeVerticalBranch(below, downTotal);
    if (above.length > 0) routeVerticalBranch(above, upTotal);
  });

  const totalHeight = Math.max(185, currentY - ROW_GAP_Y + PADDING_BOTTOM);

  outputSpineLanes.forEach((lane, laneIdx) => {
    const taps = (outputLaneRowTapY.get(laneIdx) ?? []).sort((a, b) => a.y - b.y);
    if (taps.length === 0) return;

    if (taps.length === 1) {
      // Single-row output already ran straight horizontally to x = totalWidth — NO dead-end drop!
      outputPorts.push({
        id: `out_${lane.itemId}_${lane.laneNumber}`,
        itemId: lane.itemId,
        form: lane.form,
        laneNumber: lane.laneNumber,
        ratePerMin: lane.ratePerMin,
        mk: lane.mk,
        x: totalWidth,
        y: taps[0].y,
        primaryRowIndex: taps[0].rowIdx,
      });
      return;
    }

    // Multi-row output lane: merge vertically down lane.x, then exit horizontally right to x = totalWidth!
    let accum = 0;
    for (let tIdx = 0; tIdx < taps.length; tIdx++) {
      const tap = taps[tIdx];
      const prevRate = accum;
      accum += tap.rate;

      if (tIdx > 0) {
        const kind = lane.form === 'solid' ? 'merger' : 'pipe-merger';
        if (kind === 'merger') mergerCount++;
        else pipeJunctionCount++;
        junctions.push({
          id: `j_${juncId++}`,
          kind,
          role: 'spine-merge',
          laneNumbers: [lane.laneNumber],
          itemId: lane.itemId,
          form: lane.form,
          x: lane.x,
          y: tap.y,
          inRate: Number(prevRate.toFixed(2)),
          branchRate: Number(tap.rate.toFixed(2)),
          outRate: Number(accum.toFixed(2)),
          rowIndex: tap.rowIdx,
        });
      }

      const segMk =
        lane.form === 'solid'
          ? getMinRequiredBeltMk(accum, profile.maxBeltMk)
          : getMinRequiredPipeMk(accum, profile.maxPipeMk);
      const cap = lane.form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

      if (tIdx < taps.length - 1) {
        segments.push({
          id: `seg_${segId++}`,
          itemId: lane.itemId,
          form: lane.form,
          laneNumber: lane.laneNumber,
          x1: lane.x,
          y1: tap.y,
          x2: lane.x,
          y2: taps[tIdx + 1].y,
          ratePerMin: Number(accum.toFixed(2)),
          mk: segMk,
          showMkBadge: false,
          utilization: Number(Math.min(1, accum / cap).toFixed(3)),
          channelType: 'output-spine',
          rowIndex: tap.rowIdx,
        });
      } else {
        // Exit horizontally from (lane.x, tap.y) right out of the section organizer to (totalWidth, tap.y)!
        segments.push({
          id: `seg_${segId++}`,
          itemId: lane.itemId,
          form: lane.form,
          laneNumber: lane.laneNumber,
          x1: lane.x,
          y1: tap.y,
          x2: totalWidth,
          y2: tap.y,
          ratePerMin: Number(accum.toFixed(2)),
          mk: segMk,
          showMkBadge: true,
          utilization: Number(Math.min(1, accum / cap).toFixed(3)),
          channelType: 'output-exit',
          rowIndex: tap.rowIdx,
        });
        outputPorts.push({
          id: `out_${lane.itemId}_${lane.laneNumber}`,
          itemId: lane.itemId,
          form: lane.form,
          laneNumber: lane.laneNumber,
          ratePerMin: lane.ratePerMin,
          mk: lane.mk,
          x: totalWidth,
          y: tap.y,
          primaryRowIndex: tap.rowIdx,
        });
      }
    }
  });

  // 5. Estimate Manifold Warm-up Time (0s for Load Balancer since all machines receive balanced flow immediately!)
  let maxWarmUpSec = 0;
  if (style === 'manifold') {
    for (const rs of rowSummaries) {
      if (rs.machineCount <= 1) continue;
      for (const inp of rs.inputs) {
        if (inp.form !== 'solid' || inp.ratePerMin <= 0) continue;
        const stack = gameData.items[inp.itemId]?.stackSize || 100;
        const perMachine = inp.ratePerMin / rs.machineCount;
        let sec = 0;
        let avail = inp.ratePerMin;
        for (let m = 0; m < rs.machineCount - 1; m++) {
          const excess = Math.max(perMachine * 0.5, avail - perMachine);
          sec += (stack / excess) * 60;
          avail = Math.max(perMachine, avail - perMachine);
        }
        if (sec > maxWarmUpSec) maxWarmUpSec = sec;
      }
    }
  }

  return {
    nodeId: node.recipeId,
    machineId: node.machineId,
    style,
    totalWidth,
    totalHeight,
    headerHeight: HEADER_HEIGHT,
    rowsPerGroup,
    machines,
    junctions,
    segments,
    rowSummaries,
    warmUpSeconds: Math.round(maxWarmUpSec),
    splitterCount,
    mergerCount,
    pipeJunctionCount,
    inputSpineLanes,
    outputSpineLanes,
    inputPorts,
    outputPorts,
  };
}
