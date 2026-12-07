import rawWorldNodes from './world-nodes.json';
import type { Locale, NodePurity, ProgressionProfile } from '../types/game';
import { getBeltCapacity, getMinerNormalRate, getPipeCapacity } from './gameData';
import { computeWeightedGeometricMedian } from '../engine/sitePlanner';

export const WORLD_MIN_X = -3247; // meters (West edge of /world-map.jpg)
export const WORLD_MAX_X = 4253; // meters (East edge of /world-map.jpg)
export const WORLD_MIN_Y = -3750; // meters (North / top edge of /world-map.jpg)
export const WORLD_MAX_Y = 3750; // meters (South / bottom edge of /world-map.jpg)
export const WORLD_SPAN_X = WORLD_MAX_X - WORLD_MIN_X; // 7500 m
export const WORLD_SPAN_Y = WORLD_MAX_Y - WORLD_MIN_Y; // 7500 m

export interface WorldResourceNode {
  id: string;
  itemId: string;
  purity: NodePurity;
  kind: 'node' | 'core' | 'sat' | 'geyser';
  x: number; // meters
  y: number; // meters
  z: number; // elevation in meters
}

export const WORLD_NODES: WorldResourceNode[] = (rawWorldNodes as any[]).map((n) => ({
  id: n.id,
  itemId: n.r,
  purity: n.p as NodePurity,
  kind: n.t as WorldResourceNode['kind'],
  x: n.x,
  y: n.y,
  z: n.z,
}));

export interface WorldBiomePreset {
  id: string;
  namePt: string;
  nameEn: string;
  x: number; // meters
  y: number; // meters
  zoomSpan: number; // viewport width in meters when jumping here
}

export const WORLD_BIOMES: WorldBiomePreset[] = [
  { id: 'grass-fields', namePt: 'Campos Verdes', nameEn: 'Grass Fields', x: -750, y: 2350, zoomSpan: 2400 },
  { id: 'rocky-desert', namePt: 'Deserto Rochoso', nameEn: 'Rocky Desert', x: -1950, y: -1100, zoomSpan: 2400 },
  { id: 'northern-forest', namePt: 'Floresta do Norte', nameEn: 'Northern Forest', x: -350, y: -1350, zoomSpan: 2200 },
  { id: 'dune-desert', namePt: 'Deserto de Dunas', nameEn: 'Dune Desert', x: 2450, y: -1350, zoomSpan: 2600 },
  { id: 'coal-hole', namePt: 'Lagoa do Carvão', nameEn: 'Coal Hole / Lake', x: -700, y: 550, zoomSpan: 1800 },
  { id: 'blue-crater', namePt: 'Cratera Azul', nameEn: 'Blue Crater', x: 1450, y: 2300, zoomSpan: 2200 },
  { id: 'spire-coast', namePt: 'Costa das Agulhas', nameEn: 'Spire Coast', x: 350, y: -2550, zoomSpan: 2200 },
  { id: 'swamp', namePt: 'Pântano', nameEn: 'Swamp', x: 2150, y: 450, zoomSpan: 2000 },
  { id: 'crater-lakes', namePt: 'Lagos da Cratera', nameEn: 'Crater Lakes', x: -1050, y: -350, zoomSpan: 2000 },
  { id: 'gold-coast', namePt: 'Ilhas de Petróleo (Oeste)', nameEn: 'Western Oil Islands', x: -2450, y: 1250, zoomSpan: 2000 },
];

export function getNearestBiomeName(x: number, y: number, locale: Locale): string {
  let best = WORLD_BIOMES[0];
  let bestD = Infinity;
  for (const b of WORLD_BIOMES) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return locale === 'pt-BR' ? best.namePt : best.nameEn;
}

/** Calculates a single real world node's effective output rate (/min) under the user's progression profile */
export function getWorldNodeOutputRate(
  node: WorldResourceNode,
  profile: ProgressionProfile,
  clockPercent = 100
): number {
  const mult = node.purity === 'pure' ? 2 : node.purity === 'impure' ? 0.5 : 1;
  const clk = clockPercent / 100;

  if (node.itemId === 'Desc_Water_C') {
    // Water resource well satellite: 60 / 120 / 240 m³/min
    return Math.min(getPipeCapacity(profile.maxPipeMk), Math.round(120 * mult * clk));
  }
  if (node.itemId === 'Desc_NitrogenGas_C') {
    return Math.min(getPipeCapacity(profile.maxPipeMk), Math.round(120 * mult * clk));
  }
  if (node.itemId === 'Desc_LiquidOil_C') {
    const base = node.kind === 'sat' ? 60 : 120;
    return Math.min(getPipeCapacity(profile.maxPipeMk), Math.round(base * mult * clk));
  }
  if (node.itemId === 'Desc_GeothermalEnergy_C') {
    return mult === 2 ? 400 : mult === 0.5 ? 100 : 200; // avg MW
  }

  const baseNormal = getMinerNormalRate(profile.maxMinerMk);
  return Math.min(getBeltCapacity(profile.maxBeltMk), Math.round(baseNormal * mult * clk));
}

export const RESOURCE_MAP_COLORS: Record<string, string> = {
  Desc_OreIron_C: '#fb923c',
  Desc_Coal_C: '#94a3b8',
  Desc_OreCopper_C: '#f97316',
  Desc_Stone_C: '#e2e8f0',
  Desc_LiquidOil_C: '#a855f7',
  Desc_Water_C: '#38bdf8',
  Desc_NitrogenGas_C: '#2dd4bf',
  Desc_OreBauxite_C: '#fb7185',
  Desc_OreGold_C: '#facc15',
  Desc_RawQuartz_C: '#f472b6',
  Desc_Sulfur_C: '#eab308',
  Desc_OreUranium_C: '#4ade80',
  Desc_SAM_C: '#c084fc',
  Desc_GeothermalEnergy_C: '#ef4444',
};

export interface BestWorldSpot {
  id: string;
  biomeName: string;
  factoryX: number;
  factoryY: number;
  selectedNodes: { node: WorldResourceNode; rateUsed: number; clockPercent: number }[];
  maxDistanceMeters: number;
  avgDistanceMeters: number;
  totalWeightedMeters: number;
}

/**
 * Scans ALL 625 real Satisfactory 1.0/1.1 world nodes to find the Top 3 best real regions
 * on MASSAGE-2(A-B)b that can supply ALL raw resources required by the active factory
 * with the lowest combined transport distance!
 */
export function findBestWorldSpotsForFactory(
  rawResources: { itemId: string; ratePerMin: number }[],
  profile: ProgressionProfile,
  locale: Locale,
  maxSpots = 3
): BestWorldSpot[] {
  // Filter to mappable resources (for Water, ignore unless user specifically wants well search, or include lakes/wells)
  const reqs = rawResources.filter(
    (r) =>
      r.ratePerMin > 0.1 &&
      r.itemId !== 'Desc_Water_C' && // Surface water is available in rivers/lakes/ocean near almost all biomes
      WORLD_NODES.some((wn) => wn.itemId === r.itemId && wn.kind !== 'core')
  );
  if (reqs.length === 0) {
    // If factory only needs Water (rare) or Coal+Water, include Water wells if Coal isn't present
    const fallback = rawResources.filter(
      (r) => r.ratePerMin > 0.1 && WORLD_NODES.some((wn) => wn.itemId === r.itemId && wn.kind !== 'core')
    );
    if (fallback.length === 0) return [];
    reqs.push(...fallback);
  }

  // Group candidate usable nodes by itemId (exclude fracking cores since satellites hold the yield)
  const nodesByItem = new Map<string, WorldResourceNode[]>();
  for (const req of reqs) {
    nodesByItem.set(
      req.itemId,
      WORLD_NODES.filter((n) => n.itemId === req.itemId && n.kind !== 'core')
    );
  }

  // Pick anchor candidates from the scarcest required resource (smallest number of nodes on the map!)
  const rarestReq = [...reqs].sort(
    (a, b) => (nodesByItem.get(a.itemId)?.length ?? 999) - (nodesByItem.get(b.itemId)?.length ?? 999)
  )[0];
  const anchors = nodesByItem.get(rarestReq.itemId) ?? [];

  const maxClock = profile.allowOverclock ? profile.maxClockPercent : 100;
  const rawSpots: BestWorldSpot[] = [];

  for (const anchor of anchors) {
    const picked: { node: WorldResourceNode; rateUsed: number; clockPercent: number }[] = [];
    let feasible = true;

    for (const req of reqs) {
      const pool = (nodesByItem.get(req.itemId) ?? [])
        .map((n) => ({ n, d: Math.hypot(n.x - anchor.x, n.y - anchor.y) }))
        .sort((a, b) => a.d - b.d);

      let rem = req.ratePerMin;
      for (const cand of pool) {
        if (rem <= 0.1) break;
        const rate100 = getWorldNodeOutputRate(cand.n, profile, 100);
        const rateMax = getWorldNodeOutputRate(cand.n, profile, maxClock);
        if (rateMax <= 0) continue;

        let take = Math.min(rem, rate100);
        let clk = 100;
        if (take < rem && rateMax > rate100 && cand.d < 1200) {
          // Prefer modest overclock on nearby nodes over hauling from across the planet!
          take = Math.min(rem, rateMax);
          clk = Math.min(maxClock, Math.ceil((take / Math.max(1, rate100)) * 100));
        }
        picked.push({ node: cand.n, rateUsed: Number(take.toFixed(1)), clockPercent: clk });
        rem -= take;
      }
      if (rem > 1) {
        feasible = false;
        break;
      }
    }

    if (!feasible || picked.length === 0) continue;

    // Optimal factory position = weighted geometric median of these real nodes!
    const median = computeWeightedGeometricMedian(
      picked.map((p) => ({
        x: p.node.x,
        y: p.node.y,
        weight: Math.max(1, p.rateUsed / 60),
      }))
    );

    const dists = picked.map((p) => Math.hypot(p.node.x - median.x, p.node.y - median.y));
    const maxDist = Math.round(Math.max(...dists, 0));
    const avgDist = Math.round(dists.reduce((s, d) => s + d, 0) / Math.max(1, dists.length));
    const totalWeighted = Math.round(
      picked.reduce(
        (s, p, idx) => s + dists[idx] * Math.max(1, p.rateUsed / 120),
        0
      )
    );

    rawSpots.push({
      id: `spot-${anchor.id}`,
      biomeName: getNearestBiomeName(median.x, median.y, locale),
      factoryX: median.x,
      factoryY: median.y,
      selectedNodes: picked,
      maxDistanceMeters: maxDist,
      avgDistanceMeters: avgDist,
      totalWeightedMeters: totalWeighted,
    });
  }

  rawSpots.sort((a, b) => a.totalWeightedMeters - b.totalWeightedMeters);

  // Deduplicate regions within 650m so the user gets 3 genuinely distinct biomes/spots!
  const top: BestWorldSpot[] = [];
  for (const s of rawSpots) {
    if (top.every((t) => Math.hypot(t.factoryX - s.factoryX, t.factoryY - s.factoryY) > 650)) {
      top.push(s);
      if (top.length >= maxSpots) break;
    }
  }
  return top;
}
