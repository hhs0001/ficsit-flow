import ELK from 'elkjs/lib/elk.bundled.js';
import type { SolveResult, SolvedEdge } from '../types/game';
import type { ManifoldLayout } from './manifoldLayout';

export interface PositionedMacroNode {
  id: string;
  kind: 'machine' | 'raw' | 'ext' | 'output' | 'byproduct';
  itemId?: string;
  recipeId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  expanded: boolean;
}

export interface RoutedMacroEdge {
  edge: SolvedEdge;
  points: { x: number; y: number }[];
}

export interface MacroGraphLayout {
  width: number;
  height: number;
  nodes: PositionedMacroNode[];
  edges: RoutedMacroEdge[];
}

const elk = new ELK();

const COMPACT_NODE_W = 296;
const COMPACT_NODE_H = 128;
const TERMINAL_NODE_W = 208;
const TERMINAL_NODE_H = 72;

/**
 * Computes a clean orthogonal layered layout (left -> right or top -> bottom)
 * using ELK.js, dynamically sizing any block that the user expanded into its
 * full Smart Manifold view!
 */
export async function computeMacroLayout(
  solveResult: SolveResult,
  expandedNodeIds: Set<string>,
  manifolds: Record<string, ManifoldLayout>,
  direction: 'RIGHT' | 'DOWN' = 'RIGHT'
): Promise<MacroGraphLayout> {
  if (solveResult.status !== 'optimal' || solveResult.nodes.length === 0) {
    return { width: 800, height: 500, nodes: [], edges: [] };
  }

  const nodeMeta = new Map<string, Omit<PositionedMacroNode, 'x' | 'y'>>();

  // 1. Raw & External source nodes
  const sourceIds = new Set<string>();
  for (const e of solveResult.edges) {
    if (e.fromNodeId.startsWith('RAW:') || e.fromNodeId.startsWith('EXT:')) {
      sourceIds.add(e.fromNodeId);
    }
  }
  for (const id of sourceIds) {
    const isExt = id.startsWith('EXT:');
    nodeMeta.set(id, {
      id,
      kind: isExt ? 'ext' : 'raw',
      itemId: id.slice(4),
      width: TERMINAL_NODE_W,
      height: TERMINAL_NODE_H,
      expanded: false,
    });
  }

  // 2. Machine production / generator blocks
  for (const n of solveResult.nodes) {
    const isExpanded = expandedNodeIds.has(n.recipeId);
    const mf = manifolds[n.recipeId];
    nodeMeta.set(n.recipeId, {
      id: n.recipeId,
      kind: 'machine',
      recipeId: n.recipeId,
      width: isExpanded && mf ? mf.totalWidth : COMPACT_NODE_W,
      height: isExpanded && mf ? mf.totalHeight : COMPACT_NODE_H,
      expanded: isExpanded,
    });
  }

  // 3. Output & Byproduct terminal nodes
  const sinkIds = new Set<string>();
  for (const e of solveResult.edges) {
    if (e.toNodeId.startsWith('OUT:') || e.toNodeId.startsWith('BYPROD:')) {
      sinkIds.add(e.toNodeId);
    }
  }
  for (const id of sinkIds) {
    const isByprod = id.startsWith('BYPROD:');
    nodeMeta.set(id, {
      id,
      kind: isByprod ? 'byproduct' : 'output',
      itemId: id.replace(/^(?:OUT:|BYPROD:)/, ''),
      width: TERMINAL_NODE_W,
      height: TERMINAL_NODE_H,
      expanded: false,
    });
  }

  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '176',
      'elk.spacing.nodeNode': '52',
      'elk.spacing.edgeEdge': '18',
      'elk.spacing.edgeNode': '24',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
      'elk.padding': '[top=36,left=36,bottom=36,right=36]',
    },
    children: [...nodeMeta.values()].map((n) => ({
      id: n.id,
      width: n.width,
      height: n.height,
    })),
    edges: solveResult.edges
      .filter((e) => nodeMeta.has(e.fromNodeId) && nodeMeta.has(e.toNodeId))
      .map((e) => ({
        id: e.id,
        sources: [e.fromNodeId],
        targets: [e.toNodeId],
      })),
  };

  const laidOut: any = await elk.layout(graph as any);

  const nodes: PositionedMacroNode[] = (laidOut.children ?? []).map((c: any) => {
    const meta = nodeMeta.get(c.id)!;
    return {
      ...meta,
      x: Math.round(c.x ?? 0),
      y: Math.round(c.y ?? 0),
      width: Math.round(c.width ?? meta.width),
      height: Math.round(c.height ?? meta.height),
    };
  });

  const edgeById = new Map(solveResult.edges.map((e) => [e.id, e]));
  const edges: RoutedMacroEdge[] = (laidOut.edges ?? [])
    .map((e: any) => {
      const orig = edgeById.get(e.id);
      if (!orig) return null;
      const points: { x: number; y: number }[] = [];
      for (const sec of e.sections ?? []) {
        points.push({ x: sec.startPoint.x, y: sec.startPoint.y });
        for (const bp of sec.bendPoints ?? []) {
          points.push({ x: bp.x, y: bp.y });
        }
        points.push({ x: sec.endPoint.x, y: sec.endPoint.y });
      }
      return { edge: orig, points };
    })
    .filter((x: RoutedMacroEdge | null): x is RoutedMacroEdge => x !== null);

  return {
    width: Math.max(800, Math.round(laidOut.width ?? 800)),
    height: Math.max(500, Math.round(laidOut.height ?? 500)),
    nodes,
    edges,
  };
}
