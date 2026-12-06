import { GAME_DATA, t } from '../data/gameData';
import type { Locale, ProgressionProfile, SolveResult } from '../types/game';
import { translateResourceNodes } from './solver';
import type { ManifoldLayout } from './manifoldLayout';

export interface BuildGuideStep {
  id: string;
  stepNumber: number;
  kind: 'extraction' | 'row';
  recipeId?: string;
  machineId?: string;
  itemId?: string;
  title: string;
  subtitle: string;
  logisticsSummary: string;
  /** Checklist keys controlled by this step (machine slot IDs or extraction key) */
  checkKeys: string[];
}

/**
 * Generates a topological, step-by-step construction guide (ideal for a 2nd monitor!)
 * ordered from Raw Extraction -> Upstream Smelters/Refineries -> Downstream Assemblers/Power.
 */
export function generateBuildGuideSteps(
  solveResult: SolveResult,
  profile: ProgressionProfile,
  manifolds: Record<string, ManifoldLayout>,
  locale: Locale
): BuildGuideStep[] {
  if (solveResult.status !== 'optimal') return [];

  const isPt = locale === 'pt-BR';
  const steps: BuildGuideStep[] = [];
  let num = 1;

  // 1. Raw Extraction steps (only for resources that do NOT have a synthesized Extractor block)
  const hasExtractorBlock = new Set(
    solveResult.nodes.filter((n) => n.isExtractorNode && n.extractedItemId).map((n) => n.extractedItemId!)
  );
  for (const rr of solveResult.rawResources) {
    if (hasExtractorBlock.has(rr.itemId)) continue;
    const it = GAME_DATA.items[rr.itemId];
    const isFluid = it?.form !== 'solid';
    const opts = translateResourceNodes(
      rr.itemId,
      rr.ratePerMin,
      profile.maxMinerMk,
      profile.maxBeltMk,
      profile.allowOverclock
    );
    steps.push({
      id: `step-raw-${rr.itemId}`,
      stepNumber: num++,
      kind: 'extraction',
      itemId: rr.itemId,
      title: `${isPt ? 'Extrair' : 'Extract'} ${t(it?.name, locale)} (${rr.ratePerMin.toFixed(0)}${
        isFluid ? ' m³/m' : '/m'
      })`,
      subtitle: opts[0]?.label || (isFluid ? 'Extractor / Pump' : `Miner Mk.${profile.maxMinerMk}`),
      logisticsSummary: isFluid
        ? `Pipe Mk.${profile.maxPipeMk}`
        : `Belt Mk.${profile.maxBeltMk}`,
      checkKeys: [`RAW:${rr.itemId}`],
    });
  }

  // 2. Topological ordering of production nodes (upstream -> downstream)
  const nodeIds = solveResult.nodes.map((n) => n.recipeId);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of solveResult.edges) {
    if (inDegree.has(e.fromNodeId) && inDegree.has(e.toNodeId) && e.fromNodeId !== e.toNodeId) {
      adj.get(e.fromNodeId)!.push(e.toNodeId);
      inDegree.set(e.toNodeId, (inDegree.get(e.toNodeId) ?? 0) + 1);
    }
  }

  const orderedIds: string[] = [];
  const queue = nodeIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
  const visited = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    orderedIds.push(cur);
    for (const nxt of adj.get(cur) ?? []) {
      const deg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, deg);
      if (deg <= 0) queue.push(nxt);
    }
  }
  // Append any cyclic nodes not yet visited
  for (const id of nodeIds) {
    if (!visited.has(id)) orderedIds.push(id);
  }

  const nodeById = new Map(solveResult.nodes.map((n) => [n.recipeId, n]));

  // 3. Emit per-row construction steps for each block
  for (const recipeId of orderedIds) {
    const node = nodeById.get(recipeId);
    const mf = manifolds[recipeId];
    if (!node || !mf) continue;

    const machine = GAME_DATA.machines[node.machineId];
    const recipe = GAME_DATA.recipes[node.recipeId];
    const extItem = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;

    for (const rs of mf.rowSummaries) {
      const rowSlots = mf.machines.filter((m) => m.rowIndex === rs.rowIndex);
      const clocks = [...new Set(rowSlots.map((s) => `${s.clockPercent}%`))].join(' / ');
      const inSummary = rs.inputs
        .map((i) => {
          const nm = t(GAME_DATA.items[i.itemId]?.name, locale);
          const tag = i.form === 'solid' ? `Mk.${i.mk}` : `P${i.mk}`;
          return `${i.ratePerMin.toFixed(0)} ${nm} (${tag})`;
        })
        .join(' + ');
      const outSummary = rs.outputs
        .map((o) => {
          const nm = t(GAME_DATA.items[o.itemId]?.name, locale);
          const tag = o.form === 'solid' ? `Mk.${o.mk}` : `P${o.mk}`;
          return `→ ${o.ratePerMin.toFixed(0)} ${nm} (${tag})`;
        })
        .join(' + ');

      steps.push({
        id: `step-${recipeId}-r${rs.rowIndex}`,
        stepNumber: num++,
        kind: node.isExtractorNode ? 'extraction' : 'row',
        recipeId,
        machineId: node.machineId,
        itemId: node.extractedItemId,
        title: node.isExtractorNode
          ? `${rs.machineCount}× ${t(machine?.name, locale)} (${t(extItem?.name, locale)})`
          : node.isPowerNode
          ? `${rs.machineCount}× ${t(recipe?.name, locale)}`
          : `${rs.machineCount}× ${t(machine?.name, locale)} — ${t(recipe?.name, locale)}`,
        subtitle: `${isPt ? 'Fileira' : 'Row'} ${rs.rowIndex + 1}/${mf.rowSummaries.length} · Clock ${clocks}${
          mf.style === 'balancer' && !node.isExtractorNode ? ' · Load Balancer' : ''
        }`,
        logisticsSummary: inSummary || outSummary,
        checkKeys: rowSlots.map((s) => s.id),
      });
    }
  }

  return steps;
}
