import type { GameData, ItemForm, ProgressionProfile, SolvedEdge } from '../types/game';
import {
  GAME_DATA,
  getBeltCapacity,
  getMinRequiredBeltMk,
  getMinRequiredPipeMk,
  getPipeCapacity,
} from '../data/gameData';
import type { MacroGraphLayout, PositionedMacroNode } from './macroLayout';
import type { ManifoldLayout } from './manifoldLayout';

export interface CrossSectionSegment {
  id: string;
  edgeId: string;
  itemId: string;
  form: ItemForm;
  laneNumber: number;
  sourceLanes?: number[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ratePerMin: number;
  mk: number;
  utilization: number;
  showBadge: boolean;
}

export interface CrossSectionJunction {
  id: string;
  kind: 'splitter' | 'merger' | 'pipe-splitter' | 'pipe-merger';
  itemId: string;
  form: ItemForm;
  laneNumbers: number[];
  x: number;
  y: number;
  inRate: number;
  branchRate: number;
  outRate: number;
}

export interface CrossSectionRoutingResult {
  segments: CrossSectionSegment[];
  junctions: CrossSectionJunction[];
}

interface GlobalPort {
  portKey: string;
  nodeId: string;
  itemId: string;
  form: ItemForm;
  laneNumber: number;
  ratePerMin: number;
  remaining: number;
  x: number;
  y: number;
}

interface PortConnection {
  edge: SolvedEdge;
  elkPoints: { x: number; y: number }[];
  src: GlobalPort;
  dst: GlobalPort;
  ratePerMin: number;
  laneNumber: number;
}

interface Rect {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function segmentHitsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: Rect,
  pad = 10
): boolean {
  const rx1 = r.x1 - pad;
  const ry1 = r.y1 - pad;
  const rx2 = r.x2 + pad;
  const ry2 = r.y2 + pad;

  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  if (maxX < rx1 || minX > rx2 || maxY < ry1 || minY > ry2) return false;
  return true;
}

function pathHitsAnyNode(
  pts: { x: number; y: number }[],
  obstacles: Rect[],
  pad = 10
): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    for (const obs of obstacles) {
      if (segmentHitsRect(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, obs, pad)) {
        return true;
      }
    }
  }
  return false;
}

function simplifyOrthogonal(pts: { x: number; y: number }[]): { x: number; y: number }[] {
  if (pts.length <= 2) return pts;
  const clean: { x: number; y: number }[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    const curr = pts[i];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) < 0.5) continue;
    if (clean.length >= 2) {
      const pp = clean[clean.length - 2];
      const sameX = Math.abs(pp.x - prev.x) < 0.5 && Math.abs(prev.x - curr.x) < 0.5;
      const sameY = Math.abs(pp.y - prev.y) < 0.5 && Math.abs(prev.y - curr.y) < 0.5;
      if (sameX || sameY) {
        clean[clean.length - 1] = curr;
        continue;
      }
    }
    clean.push(curr);
  }
  return clean;
}

/**
 * Computes continuous, port-to-port orthogonal conveyor belts & pipes between sections,
 * attaching directly to each expanded section's exact physical left/right boundary ports
 * and placing explicit corridor DIV (Splitter) / UNI (Merger) junctions whenever a line
 * fans out across sections or combines from multiple sources!
 */
export function routeCrossSectionBelts(
  macroLayout: MacroGraphLayout,
  manifolds: Record<string, ManifoldLayout>,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): CrossSectionRoutingResult {
  const segments: CrossSectionSegment[] = [];
  const junctions: CrossSectionJunction[] = [];

  if (macroLayout.edges.length === 0 || macroLayout.nodes.length === 0) {
    return { segments, junctions };
  }

  const nodeById = new Map<string, PositionedMacroNode>();
  for (const n of macroLayout.nodes) nodeById.set(n.id, n);

  const allNodeRects: Rect[] = macroLayout.nodes.map((n) => ({
    id: n.id,
    x1: n.x,
    y1: n.y,
    x2: n.x + n.width,
    y2: n.y + n.height,
  }));

  // 1. Build global boundary ports for EVERY node (expanded sections use exact ManifoldBoundaryPorts!)
  const outPortsByNodeItem = new Map<string, GlobalPort[]>();
  const inPortsByNodeItem = new Map<string, GlobalPort[]>();

  // Helper to collect distinct items per non-expanded node
  const outgoingItemsByNode = new Map<string, string[]>();
  const incomingItemsByNode = new Map<string, string[]>();
  for (const { edge } of macroLayout.edges) {
    const outList = outgoingItemsByNode.get(edge.fromNodeId) ?? [];
    if (!outList.includes(edge.itemId)) outList.push(edge.itemId);
    outgoingItemsByNode.set(edge.fromNodeId, outList);

    const inList = incomingItemsByNode.get(edge.toNodeId) ?? [];
    if (!inList.includes(edge.itemId)) inList.push(edge.itemId);
    incomingItemsByNode.set(edge.toNodeId, inList);
  }

  for (const node of macroLayout.nodes) {
    const mf = node.kind === 'machine' && node.expanded ? manifolds[node.id] : undefined;

    if (mf) {
      // Expanded section: use EXACT left/right physical belt/pipe port coordinates!
      for (const p of mf.outputPorts) {
        const key = `${node.id}::${p.itemId}`;
        const list = outPortsByNodeItem.get(key) ?? [];
        list.push({
          portKey: `${node.id}:out:${p.id}`,
          nodeId: node.id,
          itemId: p.itemId,
          form: p.form,
          laneNumber: p.laneNumber,
          ratePerMin: p.ratePerMin,
          remaining: p.ratePerMin,
          x: node.x + p.x,
          y: node.y + p.y,
        });
        outPortsByNodeItem.set(key, list);
      }
      for (const p of mf.inputPorts) {
        const key = `${node.id}::${p.itemId}`;
        const list = inPortsByNodeItem.get(key) ?? [];
        list.push({
          portKey: `${node.id}:in:${p.id}`,
          nodeId: node.id,
          itemId: p.itemId,
          form: p.form,
          laneNumber: p.laneNumber,
          ratePerMin: p.ratePerMin,
          remaining: p.ratePerMin,
          x: node.x + p.x,
          y: node.y + p.y,
        });
        inPortsByNodeItem.set(key, list);
      }
    } else {
      // Collapsed macro block or terminal card (RAW / EXT / OUTPUT / BYPRODUCT)
      const outItems = outgoingItemsByNode.get(node.id) ?? [];
      outItems.forEach((itemId, idx) => {
        const form = gameData.items[itemId]?.form ?? 'solid';
        const totalOut = macroLayout.edges
          .filter((e) => e.edge.fromNodeId === node.id && e.edge.itemId === itemId)
          .reduce((s, e) => s + e.edge.ratePerMin, 0);
        const y = node.y + ((idx + 1) / (outItems.length + 1)) * node.height;
        outPortsByNodeItem.set(`${node.id}::${itemId}`, [
          {
            portKey: `${node.id}:out:${itemId}:1`,
            nodeId: node.id,
            itemId,
            form,
            laneNumber: 1,
            ratePerMin: totalOut,
            remaining: totalOut,
            x: node.x + node.width,
            y,
          },
        ]);
      });

      const inItems = incomingItemsByNode.get(node.id) ?? [];
      inItems.forEach((itemId, idx) => {
        const form = gameData.items[itemId]?.form ?? 'solid';
        const totalIn = macroLayout.edges
          .filter((e) => e.edge.toNodeId === node.id && e.edge.itemId === itemId)
          .reduce((s, e) => s + e.edge.ratePerMin, 0);
        const y = node.y + ((idx + 1) / (inItems.length + 1)) * node.height;
        inPortsByNodeItem.set(`${node.id}::${itemId}`, [
          {
            portKey: `${node.id}:in:${itemId}:1`,
            nodeId: node.id,
            itemId,
            form,
            laneNumber: 1,
            ratePerMin: totalIn,
            remaining: totalIn,
            x: node.x,
            y,
          },
        ]);
      });
    }
  }

  // Sort every port array top-to-bottom so upper ports connect cleanly to upper targets!
  for (const list of outPortsByNodeItem.values()) list.sort((a, b) => a.y - b.y);
  for (const list of inPortsByNodeItem.values()) list.sort((a, b) => a.y - b.y);

  // 2. Match SolvedEdges to concrete physical port-to-port connections
  // Sort edges top-to-bottom by destination Y so upper targets claim upper source ports first (zero crossing!)
  const sortedMacroEdges = [...macroLayout.edges].sort((a, b) => {
    const aDst = nodeById.get(a.edge.toNodeId);
    const bDst = nodeById.get(b.edge.toNodeId);
    return (aDst?.y ?? 0) - (bDst?.y ?? 0);
  });

  const connections: PortConnection[] = [];

  for (const { edge, points } of sortedMacroEdges) {
    const srcPorts = outPortsByNodeItem.get(`${edge.fromNodeId}::${edge.itemId}`) ?? [];
    const dstPorts = inPortsByNodeItem.get(`${edge.toNodeId}::${edge.itemId}`) ?? [];
    if (srcPorts.length === 0 || dstPorts.length === 0) continue;

    let remEdge = edge.ratePerMin;

    // Pass 1: Direct 1-to-1 lane matching when lane counts & capacities align (e.g. 2x Coal -> 2x Coal, 3x Water -> 3x Water!)
    if (srcPorts.length === dstPorts.length && srcPorts.length > 1) {
      const canDirectPair = srcPorts.every(
        (sp, i) =>
          sp.remaining > 1e-4 &&
          dstPorts[i].remaining > 1e-4 &&
          Math.abs(sp.remaining - dstPorts[i].remaining) < 0.5
      );
      if (canDirectPair) {
        for (let i = 0; i < srcPorts.length; i++) {
          const flow = Math.min(remEdge, srcPorts[i].remaining, dstPorts[i].remaining);
          if (flow <= 1e-4) continue;
          srcPorts[i].remaining = Number((srcPorts[i].remaining - flow).toFixed(4));
          dstPorts[i].remaining = Number((dstPorts[i].remaining - flow).toFixed(4));
          remEdge = Number((remEdge - flow).toFixed(4));
          connections.push({
            edge,
            elkPoints: points,
            src: srcPorts[i],
            dst: dstPorts[i],
            ratePerMin: Number(flow.toFixed(2)),
            laneNumber: dstPorts[i].laneNumber,
          });
        }
      }
    }

    // Pass 2: General greedy flow matching across remaining source & destination ports
    for (const sp of srcPorts) {
      if (remEdge <= 1e-4) break;
      if (sp.remaining <= 1e-4) continue;
      for (const dp of dstPorts) {
        if (remEdge <= 1e-4 || sp.remaining <= 1e-4) break;
        if (dp.remaining <= 1e-4) continue;
        const flow = Math.min(remEdge, sp.remaining, dp.remaining);
        if (flow <= 1e-4) continue;
        sp.remaining = Number((sp.remaining - flow).toFixed(4));
        dp.remaining = Number((dp.remaining - flow).toFixed(4));
        remEdge = Number((remEdge - flow).toFixed(4));
        connections.push({
          edge,
          elkPoints: points,
          src: sp,
          dst: dp,
          ratePerMin: Number(flow.toFixed(2)),
          laneNumber: sp.laneNumber || dp.laneNumber || 1,
        });
      }
    }
  }

  // Group connections by source port (to detect Fan-Out -> Corridor DIV) and dest port (Fan-In -> Corridor UNI)
  const connsBySrcPort = new Map<string, PortConnection[]>();
  const connsByDstPort = new Map<string, PortConnection[]>();
  for (const c of connections) {
    const sl = connsBySrcPort.get(c.src.portKey) ?? [];
    sl.push(c);
    connsBySrcPort.set(c.src.portKey, sl);

    const dl = connsByDstPort.get(c.dst.portKey) ?? [];
    dl.push(c);
    connsByDstPort.set(c.dst.portKey, dl);
  }

  let segCounter = 0;
  let juncCounter = 0;
  const usedCorridorXs = new Map<string, number>(); // key = bucket -> next available X offset
  const usedHighwayYs: number[] = [];

  const claimCorridorX = (idealX: number, minX: number, maxX: number): number => {
    const bucket = `${Math.round(minX / 60)}_${Math.round(maxX / 60)}`;
    const count = usedCorridorXs.get(bucket) ?? 0;
    usedCorridorXs.set(bucket, count + 1);
    const step = 20;
    // Spread outward from idealX while staying comfortably inside [minX, maxX]
    const offset = count === 0 ? 0 : (count % 2 === 1 ? 1 : -1) * Math.ceil(count / 2) * step;
    return Math.max(minX, Math.min(maxX, Math.round(idealX + offset)));
  };

  const claimHighwayY = (preferredY: number): number => {
    let y = Math.round(preferredY);
    while (usedHighwayYs.some((uy) => Math.abs(uy - y) < 18)) {
      y += 20;
    }
    usedHighwayYs.push(y);
    return y;
  };

  const emitPolyline = (
    pts: { x: number; y: number }[],
    meta: {
      edgeId: string;
      itemId: string;
      form: ItemForm;
      laneNumber: number;
      sourceLanes?: number[];
      ratePerMin: number;
      showBadge: boolean;
    }
  ) => {
    const clean = simplifyOrthogonal(pts);
    if (clean.length < 2) return;

    const mk =
      meta.form === 'solid'
        ? getMinRequiredBeltMk(meta.ratePerMin, profile.maxBeltMk)
        : getMinRequiredPipeMk(meta.ratePerMin, profile.maxPipeMk);
    const cap = meta.form === 'solid' ? getBeltCapacity(mk) : getPipeCapacity(mk);
    const utilization = Number(Math.min(1, meta.ratePerMin / cap).toFixed(3));

    // Pick the single cleanest horizontal segment for the Mk/Rate badge (fallback to longest segment)
    let badgeIdx = -1;
    if (meta.showBadge) {
      let bestScore = -1;
      for (let i = 0; i < clean.length - 1; i++) {
        const dx = Math.abs(clean[i + 1].x - clean[i].x);
        const dy = Math.abs(clean[i + 1].y - clean[i].y);
        const len = Math.hypot(dx, dy);
        const isHoriz = dy < 1;
        const score = (isHoriz && len >= 54 ? 1000 : 0) + len;
        if (score > bestScore && len >= 34) {
          bestScore = score;
          badgeIdx = i;
        }
      }
    }

    for (let i = 0; i < clean.length - 1; i++) {
      segments.push({
        id: `xseg_${segCounter++}`,
        edgeId: meta.edgeId,
        itemId: meta.itemId,
        form: meta.form,
        laneNumber: meta.laneNumber,
        sourceLanes: meta.sourceLanes,
        x1: clean[i].x,
        y1: clean[i].y,
        x2: clean[i + 1].x,
        y2: clean[i + 1].y,
        ratePerMin: meta.ratePerMin,
        mk,
        utilization,
        showBadge: i === badgeIdx,
      });
    }
  };

  /**
   * Computes an obstacle-free orthogonal polyline from (ax, ay) to (bx, by).
   */
  const routeBetweenPoints = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    fromNodeId: string,
    toNodeId: string,
    elkPoints: { x: number; y: number }[],
    laneIdxHint: number
  ): { x: number; y: number }[] => {
    const obstacles = allNodeRects.filter((r) => r.id !== fromNodeId && r.id !== toNodeId);

    // 1. Nearly collinear straight horizontal connection (check obstacle-free!)
    if (bx > ax + 4 && Math.abs(ay - by) < 1.5) {
      const straight = [
        { x: ax, y: ay },
        { x: bx, y: by },
      ];
      if (!pathHitsAnyNode(straight, obstacles, 8)) {
        return straight;
      }
    }

    // 2. Standard forward Z-route inside the corridor between adjacent layers
    if (bx > ax + 32) {
      const idealTurnX =
        ax + (bx - ax) * 0.5 + (laneIdxHint - 1) * 18;
      const turnX = claimCorridorX(idealTurnX, ax + 22, bx - 22);
      const zPath = [
        { x: ax, y: ay },
        { x: turnX, y: ay },
        { x: turnX, y: by },
        { x: bx, y: by },
      ];
      if (!pathHitsAnyNode(zPath, obstacles, 10)) {
        return zPath;
      }
    }

    // 3. Layer-skipping or backward/cyclic edge: find a clean horizontal highway Y outside all blocking sections!
    const departX = ax + 24 + (laneIdxHint % 3) * 12;
    const arriveX = bx - 24 - (laneIdxHint % 3) * 12;

    const candidateYs: number[] = [];
    // Prefer ELK's own horizontal highway Y from its routed sections
    for (let i = 0; i < elkPoints.length - 1; i++) {
      if (
        Math.abs(elkPoints[i].y - elkPoints[i + 1].y) < 1 &&
        Math.abs(elkPoints[i + 1].x - elkPoints[i].x) > 30
      ) {
        candidateYs.push(elkPoints[i].y);
      }
    }

    // Also test just below and just above the bounding box of any nodes between departX and arriveX
    const spanMinX = Math.min(departX, arriveX) - 10;
    const spanMaxX = Math.max(departX, arriveX) + 10;
    const midObstacles = obstacles.filter((r) => r.x2 >= spanMinX && r.x1 <= spanMaxX);
    if (midObstacles.length > 0) {
      const maxBottom = Math.max(...midObstacles.map((r) => r.y2));
      const minTop = Math.min(...midObstacles.map((r) => r.y1));
      candidateYs.push(maxBottom + 26, minTop - 26);
    }
    const globalBottom = Math.max(...allNodeRects.map((r) => r.y2)) + 30;
    const globalTop = Math.min(...allNodeRects.map((r) => r.y1)) - 30;
    candidateYs.push(globalBottom, globalTop);

    for (const candY of candidateYs) {
      const testPath = [
        { x: ax, y: ay },
        { x: departX, y: ay },
        { x: departX, y: candY },
        { x: arriveX, y: candY },
        { x: arriveX, y: by },
        { x: bx, y: by },
      ];
      if (!pathHitsAnyNode(testPath, obstacles, 8)) {
        const hy = claimHighwayY(candY);
        return [
          { x: ax, y: ay },
          { x: departX, y: ay },
          { x: departX, y: hy },
          { x: arriveX, y: hy },
          { x: arriveX, y: by },
          { x: bx, y: by },
        ];
      }
    }

    // Guaranteed obstacle-free fallback below the entire graph
    const safeY = claimHighwayY(globalBottom);
    return [
      { x: ax, y: ay },
      { x: departX, y: ay },
      { x: departX, y: safeY },
      { x: arriveX, y: safeY },
      { x: arriveX, y: by },
      { x: bx, y: by },
    ];
  };

  // 3. Place Corridor DIV junctions for Fan-Out source ports & Corridor UNI junctions for Fan-In target ports
  const srcAnchorOverride = new Map<
    PortConnection,
    { x: number; y: number; leaveVerticalFirst?: boolean }
  >();
  const dstAnchorOverride = new Map<
    PortConnection,
    { x: number; y: number; enterVerticalLast?: boolean }
  >();

  for (const [, outConns] of connsBySrcPort) {
    if (outConns.length < 2) continue;
    const sp = outConns[0].src;
    const sorted = [...outConns].sort((a, b) => a.dst.y - b.dst.y);
    const totalOut = sorted.reduce((s, c) => s + c.ratePerMin, 0);
    const splitX = Math.round(sp.x + 42);

    // Trunk from right edge of source section to the corridor DIV badge
    emitPolyline(
      [
        { x: sp.x, y: sp.y },
        { x: splitX, y: sp.y },
      ],
      {
        edgeId: sorted[0].edge.id,
        itemId: sp.itemId,
        form: sp.form,
        laneNumber: sp.laneNumber,
        ratePerMin: Number(totalOut.toFixed(2)),
        showBadge: false,
      }
    );

    if (sorted.length === 2) {
      const kind = sp.form === 'solid' ? 'splitter' : 'pipe-splitter';
      junctions.push({
        id: `xj_${juncCounter++}`,
        kind,
        itemId: sp.itemId,
        form: sp.form,
        laneNumbers: [sp.laneNumber],
        x: splitX,
        y: sp.y,
        inRate: Number(totalOut.toFixed(2)),
        branchRate: sorted[0].ratePerMin,
        outRate: sorted[1].ratePerMin,
      });
      // If one target is above sp.y and one is below sp.y, BOTH leave vertically (Top + Bottom) like a real Satisfactory Splitter!
      // If both are on the same side of sp.y, the closer one leaves RIGHT and the farther one leaves vertically (zero overlap!)
      const bothBelow = sorted[0].dst.y >= sp.y - 4 && sorted[1].dst.y >= sp.y - 4;
      const bothAbove = sorted[0].dst.y <= sp.y + 4 && sorted[1].dst.y <= sp.y + 4;
      if (bothBelow) {
        srcAnchorOverride.set(sorted[0], { x: splitX, y: sp.y, leaveVerticalFirst: false });
        srcAnchorOverride.set(sorted[1], { x: splitX, y: sp.y, leaveVerticalFirst: true });
      } else if (bothAbove) {
        srcAnchorOverride.set(sorted[0], { x: splitX, y: sp.y, leaveVerticalFirst: true });
        srcAnchorOverride.set(sorted[1], { x: splitX, y: sp.y, leaveVerticalFirst: false });
      } else {
        srcAnchorOverride.set(sorted[0], { x: splitX, y: sp.y, leaveVerticalFirst: true });
        srcAnchorOverride.set(sorted[1], { x: splitX, y: sp.y, leaveVerticalFirst: true });
      }
    } else {
      // 3+ branches: cascade clean corridor DIVs vertically down from sp.y
      let rem = totalOut;
      let prevY = sp.y;
      for (let i = 0; i < sorted.length; i++) {
        const c = sorted[i];
        const jY = i === 0 ? sp.y : Math.round(sp.y + i * 32);
        if (i > 0) {
          emitPolyline(
            [
              { x: splitX, y: prevY },
              { x: splitX, y: jY },
            ],
            {
              edgeId: c.edge.id,
              itemId: sp.itemId,
              form: sp.form,
              laneNumber: sp.laneNumber,
              ratePerMin: Number(rem.toFixed(2)),
              showBadge: false,
            }
          );
        }
        if (i < sorted.length - 1) {
          const kind = sp.form === 'solid' ? 'splitter' : 'pipe-splitter';
          junctions.push({
            id: `xj_${juncCounter++}`,
            kind,
            itemId: sp.itemId,
            form: sp.form,
            laneNumbers: [sp.laneNumber],
            x: splitX,
            y: jY,
            inRate: Number(rem.toFixed(2)),
            branchRate: c.ratePerMin,
            outRate: Number(Math.max(0, rem - c.ratePerMin).toFixed(2)),
          });
        }
        srcAnchorOverride.set(c, { x: splitX, y: jY, leaveVerticalFirst: false });
        rem = Math.max(0, rem - c.ratePerMin);
        prevY = jY;
      }
    }
  }

  for (const [, inConns] of connsByDstPort) {
    if (inConns.length < 2) continue;
    const dp = inConns[0].dst;
    const totalIn = inConns.reduce((s, c) => s + c.ratePerMin, 0);
    const mergeX = Math.round(dp.x - 42);
    const laneNums = Array.from(new Set(inConns.map((c) => c.laneNumber)));
    const kind = dp.form === 'solid' ? 'merger' : 'pipe-merger';

    junctions.push({
      id: `xj_${juncCounter++}`,
      kind,
      itemId: dp.itemId,
      form: dp.form,
      laneNumbers: laneNums,
      x: mergeX,
      y: dp.y,
      inRate: inConns[0].ratePerMin,
      branchRate: inConns.slice(1).reduce((s, c) => s + c.ratePerMin, 0),
      outRate: Number(totalIn.toFixed(2)),
    });

    // Final merged belt/pipe straight from the corridor UNI badge into the target's left port
    emitPolyline(
      [
        { x: mergeX, y: dp.y },
        { x: dp.x, y: dp.y },
      ],
      {
        edgeId: inConns[0].edge.id,
        itemId: dp.itemId,
        form: dp.form,
        laneNumber: dp.laneNumber,
        sourceLanes: laneNums,
        ratePerMin: Number(totalIn.toFixed(2)),
        showBadge: false,
      }
    );

    const sortedIn = [...inConns].sort((a, b) => a.src.y - b.src.y);
    sortedIn.forEach((c, idx) => {
      dstAnchorOverride.set(c, {
        x: mergeX,
        y: dp.y,
        enterVerticalLast: sortedIn.length === 2 || idx !== 1,
      });
    });
  }

  // 4. Route every individual port-to-port connection cleanly through the corridor!
  connections.forEach((conn, idx) => {
    const srcOvr = srcAnchorOverride.get(conn);
    const dstOvr = dstAnchorOverride.get(conn);
    const start = srcOvr ?? { x: conn.src.x, y: conn.src.y };
    const end = dstOvr ?? { x: conn.dst.x, y: conn.dst.y };
    const obstacles = allNodeRects.filter(
      (r) => r.id !== conn.edge.fromNodeId && r.id !== conn.edge.toNodeId
    );

    let pts: { x: number; y: number }[] | null = null;

    // Clean vertical-first L-route straight out of a corridor DIV (Top/Bottom port!) when obstacle-free
    if (srcOvr?.leaveVerticalFirst && end.x > start.x + 12 && !dstOvr?.enterVerticalLast) {
      const lPath = [
        { x: start.x, y: start.y },
        { x: start.x, y: end.y },
        { x: end.x, y: end.y },
      ];
      if (!pathHitsAnyNode(lPath, obstacles, 10)) {
        pts = lPath;
      }
    }

    // Clean vertical-last L-route straight into a corridor UNI (Top/Bottom port!) when obstacle-free
    if (!pts && dstOvr?.enterVerticalLast && end.x > start.x + 12 && !srcOvr?.leaveVerticalFirst) {
      const lPath = [
        { x: start.x, y: start.y },
        { x: end.x, y: start.y },
        { x: end.x, y: end.y },
      ];
      if (!pathHitsAnyNode(lPath, obstacles, 10)) {
        pts = lPath;
      }
    }

    if (!pts) {
      pts = routeBetweenPoints(
        start.x,
        start.y,
        end.x,
        end.y,
        conn.edge.fromNodeId,
        conn.edge.toNodeId,
        conn.elkPoints,
        conn.laneNumber || idx + 1
      );
    }

    emitPolyline(pts, {
      edgeId: conn.edge.id,
      itemId: conn.edge.itemId,
      form: conn.edge.form,
      laneNumber: conn.laneNumber,
      ratePerMin: conn.ratePerMin,
      showBadge: true,
    });
  });

  return { segments, junctions };
}
