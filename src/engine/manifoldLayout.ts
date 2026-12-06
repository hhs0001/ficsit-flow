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
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ratePerMin: number;
  mk: number;
  showMkBadge: boolean;
  utilization: number; // 0..1
  channelType: 'input-spine' | 'input-bus' | 'input-drop' | 'output-drop' | 'output-bus' | 'output-spine';
  rowIndex: number;
}

export interface ManifoldJunctionNode {
  id: string;
  kind: 'splitter' | 'merger' | 'pipe-junction';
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
  inputSpineLanes: { itemId: string; form: ItemForm; rowIndices: number[]; ratePerMin: number; x: number; mk: number }[];
  outputSpineLanes: { itemId: string; form: ItemForm; rowIndices: number[]; ratePerMin: number; x: number; mk: number }[];
}

// Crisp, generous layout constants (in SVG logical pixels) so nothing ever overlaps!
const HEADER_HEIGHT = 48;
const PADDING_X = 24;
const PADDING_BOTTOM = 24;
const SPINE_LANE_SPACING = 34;
const SPINE_TO_ROW_GAP = 32;
const MACHINE_W = 104;
const MACHINE_H = 74;
const MACHINE_GAP_X = 28;
const CHANNEL_STEP_Y = 30;
const ROW_GAP_Y = 34;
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
    const cap = isFluid ? maxPipe : maxBelt;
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
  gameData: GameData = GAME_DATA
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

  // Precompute per-row flow totals
  const rowSummaries: ManifoldRowSummary[] = [];
  let cursor = 0;
  for (let rIdx = 0; rIdx < rowsPerGroup.length; rIdx++) {
    const count = rowsPerGroup[rIdx];
    const rowClockSum = node.machineClocks
      .slice(cursor, cursor + count)
      .reduce((a, b) => a + b, 0);
    const share = rowClockSum / totalClockSum;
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
      const rate = Number((out.ratePerMin * share).toFixed(2));
      const mk =
        form === 'solid'
          ? getMinRequiredBeltMk(rate, profile.maxBeltMk)
          : getMinRequiredPipeMk(rate, profile.maxPipeMk);
      const cap = form === 'solid' ? getBeltCapacity(mk) : getPipeCapacity(mk);
      return { itemId: out.itemId, form, ratePerMin: rate, mk, utilization: Math.min(1, rate / cap) };
    });

    rowSummaries.push({ rowIndex: rIdx, machineCount: count, inputs: rInputs, outputs: rOutputs });
  }

  // Group rows onto dedicated input spine lanes without ever exceeding belt/pipe capacity!
  const inputSpineLanes: ManifoldLayout['inputSpineLanes'] = [];
  for (const inp of orderedInputs) {
    const form = gameData.items[inp.itemId]?.form ?? 'solid';
    const maxCap = form === 'solid' ? maxBeltCap : maxPipeCap;
    let currentRows: number[] = [];
    let currentRate = 0;

    for (const rs of rowSummaries) {
      const rRate = rs.inputs.find((i) => i.itemId === inp.itemId)?.ratePerMin ?? 0;
      if (currentRows.length > 0 && currentRate + rRate > maxCap + 1e-4) {
        const mk =
          form === 'solid'
            ? getMinRequiredBeltMk(currentRate, profile.maxBeltMk)
            : getMinRequiredPipeMk(currentRate, profile.maxPipeMk);
        inputSpineLanes.push({
          itemId: inp.itemId,
          form,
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
      inputSpineLanes.push({
        itemId: inp.itemId,
        form,
        rowIndices: currentRows,
        ratePerMin: Number(currentRate.toFixed(2)),
        x: 0,
        mk,
      });
    }
  }

  // Assign X coordinates to left spine lanes
  inputSpineLanes.forEach((lane, idx) => {
    lane.x = PADDING_X + idx * SPINE_LANE_SPACING + 16;
  });

  const leftSpineWidth =
    inputSpineLanes.length > 0
      ? PADDING_X + inputSpineLanes.length * SPINE_LANE_SPACING + SPINE_TO_ROW_GAP
      : PADDING_X;

  // Group outputs onto right spine lanes
  const outputSpineLanes: ManifoldLayout['outputSpineLanes'] = [];
  for (const out of orderedOutputs) {
    const form = gameData.items[out.itemId]?.form ?? 'solid';
    const maxCap = form === 'solid' ? maxBeltCap : maxPipeCap;
    let currentRows: number[] = [];
    let currentRate = 0;

    for (const rs of rowSummaries) {
      const rRate = rs.outputs.find((o) => o.itemId === out.itemId)?.ratePerMin ?? 0;
      if (currentRows.length > 0 && currentRate + rRate > maxCap + 1e-4) {
        const mk =
          form === 'solid'
            ? getMinRequiredBeltMk(currentRate, profile.maxBeltMk)
            : getMinRequiredPipeMk(currentRate, profile.maxPipeMk);
        outputSpineLanes.push({
          itemId: out.itemId,
          form,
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
      outputSpineLanes.push({
        itemId: out.itemId,
        form,
        rowIndices: currentRows,
        ratePerMin: Number(currentRate.toFixed(2)),
        x: 0,
        mk,
      });
    }
  }

  const maxMachinesInAnyRow = Math.max(...rowsPerGroup, 1);
  const machinesAreaWidth =
    maxMachinesInAnyRow * MACHINE_W + (maxMachinesInAnyRow - 1) * MACHINE_GAP_X;

  outputSpineLanes.forEach((lane, idx) => {
    lane.x = leftSpineWidth + machinesAreaWidth + SPINE_TO_ROW_GAP + idx * SPINE_LANE_SPACING;
  });

  const rightSpineWidth =
    outputSpineLanes.length > 0
      ? SPINE_TO_ROW_GAP + outputSpineLanes.length * SPINE_LANE_SPACING + PADDING_X
      : PADDING_X;

  const totalWidth = Math.max(360, leftSpineWidth + machinesAreaWidth + rightSpineWidth);

  const machines: ManifoldMachineSlot[] = [];
  const junctions: ManifoldJunctionNode[] = [];
  const segments: ManifoldSegment[] = [];

  let segId = 0;
  let juncId = 0;
  let splitterCount = 0;
  let mergerCount = 0;
  let pipeJunctionCount = 0;

  let currentY = HEADER_HEIGHT + 16;
  let machineIdx = 0;

  const inputChannelBlockH = orderedInputs.length * CHANNEL_STEP_Y + (orderedInputs.length > 0 ? 12 : 0);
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
      const mClock = node.machineClocks[machineIdx] ?? 100;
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
        return {
          itemId: out.itemId,
          form,
          x: px,
          y: machineTopY + MACHINE_H,
          ratePerMin: Number((out.ratePerMin * mShare).toFixed(2)),
        };
      });

      const slot: ManifoldMachineSlot = {
        id: `${node.recipeId}_m_${machineIdx}`,
        index: machineIdx,
        rowIndex: rIdx,
        colIndex: c,
        clockPercent: mClock,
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
    orderedInputs.forEach((inp, iIdx) => {
      const form = gameData.items[inp.itemId]?.form ?? 'solid';
      const channelY = rowTopY + iIdx * CHANNEL_STEP_Y + 14;
      const laneIdx = inputSpineLanes.findIndex(
        (l) => l.itemId === inp.itemId && l.rowIndices.includes(rIdx)
      );
      const spineX = laneIdx >= 0 ? inputSpineLanes[laneIdx].x : PADDING_X;

      let remainingRate = rowMachineSlots.reduce(
        (sum, m) => sum + (m.inputPorts[iIdx]?.ratePerMin ?? 0),
        0
      );

      if (laneIdx >= 0) {
        const list = inputLaneRowTapY.get(laneIdx) ?? [];
        list.push({ rowIdx: rIdx, y: channelY, rate: remainingRate });
        inputLaneRowTapY.set(laneIdx, list);
      }

      let prevX = spineX;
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

        // Place splitter / pipe junction if there is a next machine in the row
        if (c < rowMachineSlots.length - 1) {
          const kind = form === 'solid' ? 'splitter' : 'pipe-junction';
          if (kind === 'splitter') splitterCount++;
          else pipeJunctionCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind,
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
      const spineX = laneIdx >= 0 ? outputSpineLanes[laneIdx].x : totalWidth - PADDING_X;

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

        // Place merger / pipe junction starting from 2nd machine (combining previous + current)
        if (c > 0) {
          const kind = form === 'solid' ? 'merger' : 'pipe-junction';
          if (kind === 'merger') mergerCount++;
          else pipeJunctionCount++;
          junctions.push({
            id: `j_${juncId++}`,
            kind,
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

  // 4. Draw clean vertical Spine Trunks on Left (Inputs) and Right (Outputs)
  inputSpineLanes.forEach((lane, laneIdx) => {
    const taps = inputLaneRowTapY.get(laneIdx) ?? [];
    if (taps.length === 0) return;

    let rem = lane.ratePerMin;
    let prevY = HEADER_HEIGHT;

    for (let tIdx = 0; tIdx < taps.length; tIdx++) {
      const tap = taps[tIdx];
      const segMk =
        lane.form === 'solid'
          ? getMinRequiredBeltMk(rem, profile.maxBeltMk)
          : getMinRequiredPipeMk(rem, profile.maxPipeMk);
      const cap = lane.form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

      segments.push({
        id: `seg_${segId++}`,
        itemId: lane.itemId,
        form: lane.form,
        x1: lane.x,
        y1: prevY,
        x2: lane.x,
        y2: tap.y,
        ratePerMin: Number(rem.toFixed(2)),
        mk: segMk,
        showMkBadge: tIdx === 0,
        utilization: Number(Math.min(1, rem / cap).toFixed(3)),
        channelType: 'input-spine',
        rowIndex: tap.rowIdx,
      });

      if (tIdx < taps.length - 1) {
        const kind = lane.form === 'solid' ? 'splitter' : 'pipe-junction';
        if (kind === 'splitter') splitterCount++;
        else pipeJunctionCount++;
        junctions.push({
          id: `j_${juncId++}`,
          kind,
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
  });

  const totalHeight = Math.max(200, currentY - ROW_GAP_Y + PADDING_BOTTOM);

  outputSpineLanes.forEach((lane, laneIdx) => {
    const taps = outputLaneRowTapY.get(laneIdx) ?? [];
    if (taps.length === 0) return;

    let accum = 0;
    for (let tIdx = 0; tIdx < taps.length; tIdx++) {
      const tap = taps[tIdx];
      const prevRate = accum;
      accum += tap.rate;

      if (tIdx > 0) {
        const kind = lane.form === 'solid' ? 'merger' : 'pipe-junction';
        if (kind === 'merger') mergerCount++;
        else pipeJunctionCount++;
        junctions.push({
          id: `j_${juncId++}`,
          kind,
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

      const nextY = tIdx < taps.length - 1 ? taps[tIdx + 1].y : totalHeight;
      const segMk =
        lane.form === 'solid'
          ? getMinRequiredBeltMk(accum, profile.maxBeltMk)
          : getMinRequiredPipeMk(accum, profile.maxPipeMk);
      const cap = lane.form === 'solid' ? getBeltCapacity(segMk) : getPipeCapacity(segMk);

      segments.push({
        id: `seg_${segId++}`,
        itemId: lane.itemId,
        form: lane.form,
        x1: lane.x,
        y1: tap.y,
        x2: lane.x,
        y2: nextY,
        ratePerMin: Number(accum.toFixed(2)),
        mk: segMk,
        showMkBadge: tIdx === taps.length - 1,
        utilization: Number(Math.min(1, accum / cap).toFixed(3)),
        channelType: 'output-spine',
        rowIndex: tap.rowIdx,
      });
    }
  });

  // 5. Estimate Manifold Warm-up Time (time for N-1 machines' solid input buffers to fill)
  let maxWarmUpSec = 0;
  for (const rs of rowSummaries) {
    if (rs.machineCount <= 1) continue;
    for (const inp of rs.inputs) {
      if (inp.form !== 'solid' || inp.ratePerMin <= 0) continue;
      const stack = gameData.items[inp.itemId]?.stackSize || 100;
      const perMachine = inp.ratePerMin / rs.machineCount;
      // In a standard manifold, the first (k-1) machines buffer 1 full stack before the last machine receives 100%
      // Approximate fill time when fed at exact demand rate: sum_{i=1}^{k-1} stack / (rate - i*perMachine)
      // Practical estimate: (k - 1) * stack / (rate * 0.5) * 60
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

  return {
    nodeId: node.recipeId,
    machineId: node.machineId,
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
  };
}
