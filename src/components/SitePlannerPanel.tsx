import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Crosshair,
  Droplets,
  Factory,
  Globe,
  MapPin,
  Navigation,
  Sparkles,
  Trash2,
  Truck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import {
  findBestWorldSpotsForFactory,
  getNearestBiomeName,
  getWorldNodeOutputRate,
  RESOURCE_MAP_COLORS,
  WORLD_BIOMES,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  WORLD_NODES,
  WORLD_SPAN_X,
  WORLD_SPAN_Y,
  type BestWorldSpot,
  type WorldResourceNode,
} from '../data/worldMapData';
import {
  computeWeightedGeometricMedian,
  evaluateCandidateSites,
  evaluateLegTransport,
} from '../engine/sitePlanner';
import { computeResourceLimitTotal } from '../engine/solver';
import { usePlannerStore } from '../store/usePlannerStore';
import type {
  CustomResourceNodeGroup,
  FactorySitePlan,
  NodePurity,
  SiteClusterNode,
  TransportMode,
} from '../types/game';
import { ItemIcon } from './GameIcon';

const MODE_LABELS: Record<TransportMode, { pt: string; en: string; icon: string }> = {
  auto: { pt: 'Auto', en: 'Auto', icon: '✨' },
  belt: { pt: 'Esteira/Cano', en: 'Belt/Pipe', icon: '〰️' },
  tractor: { pt: 'Trator', en: 'Tractor', icon: '🚜' },
  truck: { pt: 'Caminhão', en: 'Truck', icon: '🚚' },
  train: { pt: 'Trem', en: 'Train', icon: '🚆' },
  drone: { pt: 'Drone', en: 'Drone', icon: '🚁' },
};

const ALL_MAP_RESOURCES: { id: string; pt: string; en: string }[] = [
  { id: 'Desc_OreIron_C', pt: 'Ferro', en: 'Iron' },
  { id: 'Desc_Coal_C', pt: 'Carvão', en: 'Coal' },
  { id: 'Desc_OreCopper_C', pt: 'Cobre', en: 'Copper' },
  { id: 'Desc_Stone_C', pt: 'Calcário', en: 'Limestone' },
  { id: 'Desc_LiquidOil_C', pt: 'Petróleo', en: 'Oil' },
  { id: 'Desc_Water_C', pt: 'Poço Água', en: 'Water Well' },
  { id: 'Desc_NitrogenGas_C', pt: 'Nitrogênio', en: 'Nitrogen' },
  { id: 'Desc_OreBauxite_C', pt: 'Bauxita', en: 'Bauxite' },
  { id: 'Desc_OreGold_C', pt: 'Catério', en: 'Caterium' },
  { id: 'Desc_RawQuartz_C', pt: 'Quartzo', en: 'Quartz' },
  { id: 'Desc_Sulfur_C', pt: 'Enxofre', en: 'Sulfur' },
  { id: 'Desc_OreUranium_C', pt: 'Urânio', en: 'Uranium' },
  { id: 'Desc_SAM_C', pt: 'SAM', en: 'SAM' },
  { id: 'Desc_GeothermalEnergy_C', pt: 'Geotérmico', en: 'Geyser' },
];

const PURITY_BADGE: Record<NodePurity, { letter: string; pt: string; en: string; ring: string }> = {
  pure: { letter: 'P', pt: 'Puro', en: 'Pure', ring: '#fde047' },
  normal: { letter: 'N', pt: 'Normal', en: 'Normal', ring: '#cbd5e1' },
  impure: { letter: 'I', pt: 'Impuro', en: 'Impure', ring: '#b45309' },
};

function formatSec(sec: number): string {
  if (sec <= 0) return 'contínuo';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const SitePlannerPanel: React.FC = () => {
  const {
    locale,
    profile,
    factories,
    activeFactoryId,
    solveResults,
    updateActiveFactory,
    setActiveTab,
  } = usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];
  const solveResult = solveResults[activeFactory.id];

  const svgRef = useRef<SVGSVGElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);

  // Camera viewport in real Satisfactory world meters!
  const [view, setView] = useState<{ cx: number; cy: number; span: number }>({
    cx: 250,
    cy: 200,
    span: 7200,
  });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [mapFocused, setMapFocused] = useState(false);
  const mapFocusedRef = useRef(false);
  mapFocusedRef.current = mapFocused;
  const [scrollHint, setScrollHint] = useState(false);
  const scrollHintTimer = useRef<number | null>(null);
  const [draggingPin, setDraggingPin] = useState<'factory' | string | null>(null);
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef({ clientX: 0, clientY: 0, cx: 0, cy: 0 });
  const [hoveredNode, setHoveredNode] = useState<WorldResourceNode | null>(null);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [showAllNodes, setShowAllNodes] = useState(false);

  // Required resources of active factory (used to auto-filter visible map nodes & run Best Spot Finder)
  const requiredResourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const rr of solveResult?.rawResources ?? []) ids.add(rr.itemId);
    for (const rl of activeFactory.resourceLimits) ids.add(rl.itemId);
    return ids;
  }, [solveResult, activeFactory.resourceLimits]);

  const [visibleResources, setVisibleResources] = useState<Set<string>>(() => {
    const init = new Set<string>(requiredResourceIds);
    if (init.size === 0) {
      init.add('Desc_OreIron_C');
      init.add('Desc_Coal_C');
      init.add('Desc_OreCopper_C');
    }
    return init;
  });

  // Update default filter when switching factories
  useEffect(() => {
    if (requiredResourceIds.size > 0) {
      setVisibleResources(new Set(requiredResourceIds));
    }
  }, [activeFactoryId, requiredResourceIds]);

  // Top 3 Real Best Spots on MASSAGE-2(A-B)b for this exact factory!
  const bestWorldSpots: BestWorldSpot[] = useMemo(() => {
    if (!solveResult || solveResult.rawResources.length === 0) return [];
    return findBestWorldSpotsForFactory(solveResult.rawResources, profile, locale, 3);
  }, [solveResult, profile, locale]);

  // Current FactorySitePlan (persisted on activeFactory)
  const sitePlan: FactorySitePlan = useMemo(() => {
    if (activeFactory.sitePlan) return activeFactory.sitePlan;
    return {
      factoryX: -700,
      factoryY: 550,
      clusters: [],
    };
  }, [activeFactory.sitePlan]);

  const commitSitePlan = (next: FactorySitePlan) => {
    updateActiveFactory((f) => ({ ...f, sitePlan: next }));
  };

  // Auto-apply #1 Best World Spot ONLY if the factory has no real world nodes selected yet!
  const hasRealMapClusters = sitePlan.clusters.some((c) => Boolean(c.worldNodeId));
  useEffect(() => {
    if (!activeFactory.sitePlan && bestWorldSpots.length > 0) {
      applyBestSpot(bestWorldSpots[0], false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactory.id, bestWorldSpots.length]);

  const focusMapOn = (cx: number, cy: number, span: number) => {
    setView({
      cx: Math.max(WORLD_MIN_X, Math.min(WORLD_MIN_X + WORLD_SPAN_X, Math.round(cx))),
      cy: Math.max(WORLD_MIN_Y, Math.min(WORLD_MIN_Y + WORLD_SPAN_Y, Math.round(cy))),
      span: Math.max(450, Math.min(8200, Math.round(span))),
    });
  };

  const fitToSelected = (plan: FactorySitePlan = sitePlan) => {
    if (plan.clusters.length === 0) {
      focusMapOn(250, 200, 7400);
      return;
    }
    const xs = [plan.factoryX, ...plan.clusters.map((c) => c.xMeters)];
    const ys = [plan.factoryY, ...plan.clusters.map((c) => c.yMeters)];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(900, Math.max(maxX - minX, maxY - minY) * 1.75 + 320);
    focusMapOn((minX + maxX) / 2, (minY + maxY) / 2, span);
  };

  const applyBestSpot = (spot: BestWorldSpot, zoomIn = true) => {
    const avgZ =
      spot.selectedNodes.reduce((s, sn) => s + sn.node.z, 0) /
      Math.max(1, spot.selectedNodes.length);
    const clusters: SiteClusterNode[] = spot.selectedNodes.map((sn) => {
      const it = GAME_DATA.items[sn.node.itemId];
      const pur = PURITY_BADGE[sn.node.purity];
      return {
        id: `wn-${sn.node.id}`,
        worldNodeId: sn.node.id,
        itemId: sn.node.itemId,
        label: `${t(it?.name, locale)} (${isPt ? pur.pt : pur.en})`,
        purity: sn.node.purity,
        xMeters: sn.node.x,
        yMeters: sn.node.y,
        zMeters: sn.node.z,
        elevationMeters: Math.max(0, Math.round(avgZ - sn.node.z)),
        ratePerMin: sn.rateUsed,
        clockPercent: sn.clockPercent,
        transportMode: 'auto',
      };
    });
    const nextPlan: FactorySitePlan = {
      factoryX: spot.factoryX,
      factoryY: spot.factoryY,
      clusters,
    };
    commitSitePlan(nextPlan);
    if (zoomIn) fitToSelected(nextPlan);
  };

  // Toggle any real world node on the interactive map!
  const toggleWorldNode = (wn: WorldResourceNode) => {
    const existing = sitePlan.clusters.find((c) => c.worldNodeId === wn.id);
    if (existing) {
      commitSitePlan({
        ...sitePlan,
        clusters: sitePlan.clusters.filter((c) => c.worldNodeId !== wn.id),
      });
      return;
    }

    const it = GAME_DATA.items[wn.itemId];
    const pur = PURITY_BADGE[wn.purity];
    const rate = Math.max(1, getWorldNodeOutputRate(wn, profile, 100));
    const avgZ =
      sitePlan.clusters.length > 0
        ? sitePlan.clusters.reduce((s, c) => s + (c.zMeters ?? wn.z), 0) / sitePlan.clusters.length
        : wn.z;

    const nextCluster: SiteClusterNode = {
      id: `wn-${wn.id}`,
      worldNodeId: wn.id,
      itemId: wn.itemId,
      label: `${t(it?.name, locale)} (${isPt ? pur.pt : pur.en})`,
      purity: wn.purity,
      xMeters: wn.x,
      yMeters: wn.y,
      zMeters: wn.z,
      elevationMeters: Math.max(0, Math.round(avgZ - wn.z)),
      ratePerMin: rate,
      clockPercent: 100,
      transportMode: 'auto',
    };

    const nextClusters = [...sitePlan.clusters, nextCluster];
    // If this is the first real node picked, place factory right nearby (120m offset)
    const nextFactoryX = sitePlan.clusters.length === 0 ? wn.x + 120 : sitePlan.factoryX;
    const nextFactoryY = sitePlan.clusters.length === 0 ? wn.y : sitePlan.factoryY;

    commitSitePlan({
      ...sitePlan,
      factoryX: nextFactoryX,
      factoryY: nextFactoryY,
      clusters: nextClusters,
    });
  };

  // Add a custom surface Water Lake point right near the Factory (for Coal/Nuclear/Aluminum plants!)
  const addSurfaceWaterPoint = () => {
    const waterNeeded =
      solveResult?.rawResources.find((r) => r.itemId === 'Desc_Water_C')?.ratePerMin ?? 360;
    const nextCluster: SiteClusterNode = {
      id: `water-lake-${Date.now()}`,
      itemId: 'Desc_Water_C',
      label: isPt ? "Lago / Água (Bombas)" : 'Lake / Surface Water',
      xMeters: sitePlan.factoryX + 180,
      yMeters: sitePlan.factoryY + 140,
      elevationMeters: 12,
      ratePerMin: Math.round(waterNeeded),
      transportMode: 'belt',
    };
    commitSitePlan({
      ...sitePlan,
      clusters: [...sitePlan.clusters, nextCluster],
    });
  };

  // Push the exact real nodes selected on the map straight into the active factory's Resource Limits!
  const handleSyncNodesToDiagram = () => {
    const realNodes = sitePlan.clusters.filter(
      (c) => c.itemId !== 'Desc_GeothermalEnergy_C' && (c.ratePerMin ?? 0) > 0
    );
    if (realNodes.length === 0) return;

    const byItem = new Map<string, SiteClusterNode[]>();
    for (const c of realNodes) {
      const list = byItem.get(c.itemId) ?? [];
      list.push(c);
      byItem.set(c.itemId, list);
    }

    const nextLimits = [...activeFactory.resourceLimits];
    for (const [itemId, list] of byItem.entries()) {
      // Group identical (purity, clockPercent) nodes into clean CustomResourceNodeGroups!
      const grouped = new Map<string, CustomResourceNodeGroup>();
      for (const c of list) {
        const purity: NodePurity = c.purity ?? 'normal';
        const clk = c.clockPercent ?? 100;
        const key = `${purity}_${clk}`;
        const existing = grouped.get(key);
        if (existing) {
          existing.count++;
        } else {
          grouped.set(key, {
            id: `map-${itemId}-${key}-${Date.now()}`,
            count: 1,
            purity,
            minerMk: profile.maxMinerMk,
            clockPercent: clk,
          });
        }
      }
      const customNodes = [...grouped.values()];
      const maxPerMin = computeResourceLimitTotal(
        { itemId, maxPerMin: 0, customNodes },
        profile.maxBeltMk,
        profile.maxPipeMk
      );
      const idx = nextLimits.findIndex((r) => r.itemId === itemId);
      const entry = { itemId, maxPerMin, customNodes };
      if (idx >= 0) nextLimits[idx] = entry;
      else nextLimits.push(entry);
    }

    updateActiveFactory((f) => ({ ...f, resourceLimits: nextLimits }));
    setSyncBanner(
      isPt
        ? `${realNodes.length} nó(s) real(is) do mapa sincronizados com o Diagrama 2D/3D!`
        : `${realNodes.length} real map node(s) synced to your 2D/3D Diagram!`
    );
    setTimeout(() => setSyncBanner(null), 2600);
  };

  const legAnalyses = useMemo(
    () =>
      sitePlan.clusters.map((c) =>
        evaluateLegTransport(c, sitePlan.factoryX, sitePlan.factoryY, profile)
      ),
    [sitePlan, profile]
  );

  const optimalMedian = useMemo(
    () =>
      computeWeightedGeometricMedian(
        legAnalyses.map((l) => ({
          x: l.cluster.xMeters,
          y: l.cluster.yMeters,
          weight: l.logisticsWeight,
        }))
      ),
    [legAnalyses]
  );

  const candidateSites = useMemo(
    () => evaluateCandidateSites(sitePlan, profile),
    [sitePlan, profile]
  );

  // Map SVG viewBox (always square-aspect friendly)
  const vbX = view.cx - view.span / 2;
  const vbY = view.cy - view.span * 0.36;
  const vbW = view.span;
  const vbH = view.span * 0.72;

  const clientToWorld = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.round(vbX + ((clientX - rect.left) / rect.width) * vbW),
      y: Math.round(vbY + ((clientY - rect.top) / rect.height) * vbH),
    };
  };

  // Click outside map or press Escape to release map scroll-lock back to normal page scroll
  useEffect(() => {
    const onDocDown = (e: PointerEvent) => {
      if (mapContainerRef.current && !mapContainerRef.current.contains(e.target as Node)) {
        setMapFocused(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMapFocused(false);
    };
    window.addEventListener('pointerdown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Native NON-PASSIVE wheel listener so e.preventDefault() truly stops page scroll when map is focused!
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const onNativeWheel = (e: WheelEvent) => {
      if (!mapFocusedRef.current && !e.ctrlKey && !e.metaKey) {
        // Let page scroll naturally, and show a gentle hint telling user to click map to zoom
        setScrollHint(true);
        if (scrollHintTimer.current) window.clearTimeout(scrollHintTimer.current);
        scrollHintTimer.current = window.setTimeout(() => setScrollHint(false), 1800);
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const cur = viewRef.current;
      const curVbX = cur.cx - cur.span / 2;
      const curVbY = cur.cy - cur.span * 0.36;
      const curVbW = cur.span;
      const curVbH = cur.span * 0.72;
      const ptX = curVbX + ((e.clientX - rect.left) / rect.width) * curVbW;
      const ptY = curVbY + ((e.clientY - rect.top) / rect.height) * curVbH;

      const factor = e.deltaY < 0 ? 0.82 : 1.22;
      const nextSpan = Math.max(450, Math.min(8200, Math.round(cur.span * factor)));
      const ratio = nextSpan / cur.span;

      setView({
        span: nextSpan,
        cx: Math.round(ptX - (ptX - cur.cx) * ratio),
        cy: Math.round(ptY - (ptY - cur.cy) * ratio),
      });
    };

    svg.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      svg.removeEventListener('wheel', onNativeWheel);
    };
  }, []);

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setMapFocused(true);
    setScrollHint(false);
    if (draggingPin) return;
    setPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      cx: view.cx,
      cy: view.cy,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingPin) {
      const pt = clientToWorld(e.clientX, e.clientY);
      if (!pt) return;
      if (draggingPin === 'factory') {
        commitSitePlan({ ...sitePlan, factoryX: pt.x, factoryY: pt.y });
      } else {
        commitSitePlan({
          ...sitePlan,
          clusters: sitePlan.clusters.map((c) =>
            c.id === draggingPin ? { ...c, xMeters: pt.x, yMeters: pt.y } : c
          ),
        });
      }
      return;
    }
    if (!panning) return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const dxMeters = ((e.clientX - panStartRef.current.clientX) / rect.width) * vbW;
    const dyMeters = ((e.clientY - panStartRef.current.clientY) / rect.height) * vbH;
    setView((prev) => ({
      ...prev,
      cx: Math.round(panStartRef.current.cx - dxMeters),
      cy: Math.round(panStartRef.current.cy - dyMeters),
    }));
  };

  const handleSvgPointerUp = () => {
    setDraggingPin(null);
    setPanning(false);
  };

  const selectedWorldNodeIds = useMemo(
    () => new Set(sitePlan.clusters.map((c) => c.worldNodeId).filter(Boolean)),
    [sitePlan.clusters]
  );

  // Filter real map nodes cleanly
  const displayedWorldNodes = useMemo(() => {
    return WORLD_NODES.filter(
      (n) =>
        n.kind !== 'core' &&
        (showAllNodes || visibleResources.has(n.itemId) || selectedWorldNodeIds.has(n.id))
    );
  }, [showAllNodes, visibleResources, selectedWorldNodeIds]);

  const toggleResourceFilter = (resId: string) => {
    setShowAllNodes(false);
    setVisibleResources((prev) => {
      const next = new Set(prev);
      if (next.has(resId)) next.delete(resId);
      else next.add(resId);
      return next;
    });
  };

  // Scale SVG icons proportionally to zoom level so markers stay crisp at every zoom!
  const markerR = Math.max(12, Math.min(72, view.span * 0.0115));
  const strokeW = Math.max(2, markerR * 0.16);
  const labelFont = Math.max(14, Math.min(95, view.span * 0.016));

  const totalTransportMW = legAnalyses.reduce((s, l) => s + l.selectedEval.powerMW, 0);
  const totalBeltMeters = legAnalyses
    .filter((l) => l.selectedMode === 'belt')
    .reduce((s, l) => s + l.selectedEval.totalMeters, 0);
  const currentBiome = getNearestBiomeName(sitePlan.factoryX, sitePlan.factoryY, locale);

  return (
    <div className="flex-1 overflow-y-auto p-4 lg:p-5 bg-[#0b0f14]">
      <div className="max-w-[1600px] mx-auto space-y-4">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div>
            <h1 className="text-lg lg:text-xl font-bold text-slate-100 flex items-center gap-2">
              <Globe className="w-5 h-5 text-amber-400" />
              {isPt
                ? `Mapa Interativo & Plano de Fábrica — ${activeFactory.name}`
                : `Interactive World Map & Site Planner — ${activeFactory.name}`}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {isPt
                ? 'Todos os 625 nós reais do Satisfactory 1.0/1.1 em coordenadas exatas (X, Y, Z). Clique nos nós do mapa para montar sua fábrica, arraste o pino 🏭 ou deixe o buscador achar a melhor região.'
                : 'All 625 real Satisfactory 1.0/1.1 resource nodes at exact (X, Y, Z) coordinates. Click nodes on the map, drag the 🏭 pin, or auto-find the best biome.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sitePlan.clusters.length > 0 && (
              <>
                <button
                  onClick={() =>
                    commitSitePlan({
                      ...sitePlan,
                      factoryX: optimalMedian.x,
                      factoryY: optimalMedian.y,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {isPt ? 'Ponto Ótimo' : 'Snap Optimal'}
                </button>
                <button
                  onClick={handleSyncNodesToDiagram}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                  title={
                    isPt
                      ? 'Envia os nós reais selecionados no mapa (pureza e quantidade) para as Entradas do Diagrama 2D/3D!'
                      : 'Sync selected real map nodes (purity & count) into your 2D/3D diagram inputs!'
                  }
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isPt ? 'Usar Nós no Diagrama' : 'Use Nodes in Diagram'}
                </button>
              </>
            )}
            <button
              onClick={addSurfaceWaterPoint}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-medium cursor-pointer"
              title={isPt ? 'Adicionar ponto de lago/rio para Bombas d’Água' : 'Add surface water lake/river point'}
            >
              <Droplets className="w-3.5 h-3.5 text-sky-400" />
              <span>{isPt ? '+ Lago/Água' : '+ Water Lake'}</span>
            </button>
            {sitePlan.clusters.length > 0 && (
              <button
                onClick={() => commitSitePlan({ ...sitePlan, clusters: [] })}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-200 text-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isPt ? 'Limpar' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        {syncBanner && (
          <div className="px-3.5 py-2 rounded-lg bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-xs font-medium flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400" />
              {syncBanner}
            </span>
            <button
              onClick={() => setActiveTab('diagram')}
              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              {isPt ? 'Ver Diagrama' : 'Open Diagram'}
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Auto-Suggested Top 3 Real World Locations on MASSAGE-2(A-B)b! */}
        {bestWorldSpots.length > 0 && (
          <div className="p-2.5 rounded-xl bg-gradient-to-r from-emerald-950/35 via-slate-900/90 to-sky-950/35 border border-emerald-500/30 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono font-bold text-emerald-300 flex items-center gap-1.5 mr-1">
              <Compass className="w-3.5 h-3.5" />
              {isPt ? 'Melhores regiões reais no mapa p/ esta fábrica:' : 'Top real map spots for this factory:'}
            </span>
            {bestWorldSpots.map((spot, idx) => (
              <button
                key={spot.id}
                onClick={() => applyBestSpot(spot, true)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono flex items-center gap-1.5 cursor-pointer transition-colors ${
                  idx === 0
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100 hover:bg-emerald-500/35 font-semibold'
                    : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-sky-500/50 hover:text-sky-200'
                }`}
              >
                <span>{idx === 0 ? '🏆' : `#${idx + 1}`}</span>
                <span>{spot.biomeName}</span>
                <span className="text-[10px] opacity-75">
                  ({spot.selectedNodes.length} {isPt ? 'nós' : 'nodes'} · máx {spot.maxDistanceMeters}m)
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Main 2-Column Interactive World Map + Leg Viability */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* LEFT: Interactive Satisfactory 1.0/1.1 World Map (8 cols) */}
          <div className="xl:col-span-8 flex flex-col gap-2.5">
            {/* Resource Layer Filter Bar */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-900/90 border border-slate-800 rounded-lg p-1.5">
              <button
                onClick={() => setShowAllNodes(!showAllNodes)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                  showAllNodes
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {isPt ? 'Todos (625)' : 'All (625)'}
              </button>
              {ALL_MAP_RESOURCES.map((res) => {
                const active = showAllNodes || visibleResources.has(res.id);
                const needed = requiredResourceIds.has(res.id);
                const col = RESOURCE_MAP_COLORS[res.id] || '#94a3b8';
                return (
                  <button
                    key={res.id}
                    onClick={() => toggleResourceFilter(res.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border flex items-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? 'bg-slate-800 border-slate-600 text-slate-100 font-semibold'
                        : 'bg-slate-950/60 border-slate-800/80 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: col, opacity: active ? 1 : 0.35 }}
                    />
                    <span>{isPt ? res.pt : res.en}</span>
                    {needed && <span className="text-amber-400">•</span>}
                  </button>
                );
              })}
            </div>

            {/* Interactive SVG World Map Container */}
            <div
              ref={mapContainerRef}
              onPointerDown={() => {
                setMapFocused(true);
                setScrollHint(false);
              }}
              className={`rounded-xl border bg-[#060a10] overflow-hidden shadow-2xl relative transition-all ${
                mapFocused
                  ? 'border-amber-400/80 ring-2 ring-amber-400/25'
                  : 'border-slate-700/80'
              }`}
            >
              {/* Map HUD Top Bar */}
              <div className="px-3 py-1.5 border-b border-slate-800/90 bg-[#0e1520] flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
                <div className="flex items-center gap-2 text-slate-300">
                  <MapPin className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {currentBiome} ({sitePlan.factoryX}m, {sitePlan.factoryY}m)
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-sky-300">{totalTransportMW} MW</span>
                  {totalBeltMeters > 0 && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span className="text-emerald-300">{totalBeltMeters.toLocaleString()}m</span>
                    </>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMapFocused((v) => !v);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] border cursor-pointer transition-colors ${
                      mapFocused
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 font-bold'
                        : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mapFocused
                      ? isPt
                        ? '🔒 Zoom no Scroll ATIVO'
                        : '🔒 Scroll Zoom ON'
                      : isPt
                      ? 'Clique no mapa p/ Zoom'
                      : 'Click map to Zoom'}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setView((v) => ({ ...v, span: Math.max(450, Math.round(v.span * 0.7)) }))}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Zoom +"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setView((v) => ({ ...v, span: Math.min(8200, Math.round(v.span * 1.4)) }))}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Zoom -"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => fitToSelected(sitePlan)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    {isPt ? 'Focar Rotas' : 'Fit Routes'}
                  </button>
                  <button
                    onClick={() => focusMapOn(250, 200, 7500)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    {isPt ? 'Mapa Todo' : 'Full Map'}
                  </button>
                </div>
              </div>

              <svg
                ref={svgRef}
                viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerLeave={handleSvgPointerUp}
                className={`w-full h-[500px] touch-none select-none ${
                  panning || draggingPin ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                {/* Official Satisfactory 1.0/1.1 World Map (Exact 7500m x 7500m calibration!) */}
                <image
                  href="/world-map.jpg"
                  x={WORLD_MIN_X}
                  y={WORLD_MIN_Y}
                  width={WORLD_SPAN_X}
                  height={WORLD_SPAN_Y}
                  preserveAspectRatio="none"
                  opacity={0.86}
                />

                {/* Subtle 500m Metric Reference Grid */}
                <defs>
                  <pattern id="world-grid-500" width="500" height="500" patternUnits="userSpaceOnUse">
                    <path
                      d="M 500 0 L 0 0 0 500"
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeWidth={Math.max(1.5, view.span * 0.0005)}
                    />
                  </pattern>
                </defs>
                <rect
                  x={WORLD_MIN_X}
                  y={WORLD_MIN_Y}
                  width={WORLD_SPAN_X}
                  height={WORLD_SPAN_Y}
                  fill="url(#world-grid-500)"
                  pointerEvents="none"
                />

                {/* Optimal Weighted Middle-Ground Target Crosshair */}
                {sitePlan.clusters.length >= 2 && (
                  <g
                    transform={`translate(${optimalMedian.x}, ${optimalMedian.y})`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      commitSitePlan({
                        ...sitePlan,
                        factoryX: optimalMedian.x,
                        factoryY: optimalMedian.y,
                      });
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      r={markerR * 1.45}
                      fill="rgba(16, 185, 129, 0.18)"
                      stroke="#10b981"
                      strokeWidth={strokeW}
                      strokeDasharray={`${markerR * 0.4} ${markerR * 0.25}`}
                    />
                    <text
                      y={-markerR * 1.75}
                      textAnchor="middle"
                      fill="#34d399"
                      fontSize={labelFont * 0.95}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={800}
                      stroke="#060a10"
                      strokeWidth={labelFont * 0.2}
                      paintOrder="stroke"
                    >
                      {isPt ? '🎯 Ótimo' : '🎯 Optimal'}
                    </text>
                  </g>
                )}

                {/* Live Transport Route Lines (Selected Nodes -> Factory) */}
                {legAnalyses.map((leg) => {
                  const col = RESOURCE_MAP_COLORS[leg.itemId] || '#f59e0b';
                  const midX = (leg.cluster.xMeters + sitePlan.factoryX) / 2;
                  const midY = (leg.cluster.yMeters + sitePlan.factoryY) / 2;
                  const icon = MODE_LABELS[leg.selectedMode].icon;
                  const text = `${leg.distanceMeters}m · ${icon} ${leg.selectedEval.unitsNeeded}×`;
                  const pillW = text.length * labelFont * 0.62 + labelFont * 1.1;
                  const pillH = labelFont * 1.6;
                  return (
                    <g key={`route-${leg.cluster.id}`} pointerEvents="none">
                      <line
                        x1={leg.cluster.xMeters}
                        y1={leg.cluster.yMeters}
                        x2={sitePlan.factoryX}
                        y2={sitePlan.factoryY}
                        stroke="#060a10"
                        strokeWidth={strokeW * 2.4}
                        strokeLinecap="round"
                      />
                      <line
                        x1={leg.cluster.xMeters}
                        y1={leg.cluster.yMeters}
                        x2={sitePlan.factoryX}
                        y2={sitePlan.factoryY}
                        stroke={col}
                        strokeWidth={strokeW * 1.35}
                        strokeDasharray={
                          leg.selectedMode === 'drone'
                            ? `${markerR * 0.6} ${markerR * 0.4}`
                            : leg.selectedMode === 'train'
                            ? `${markerR * 0.9} ${markerR * 0.3}`
                            : leg.form !== 'solid'
                            ? `${markerR * 0.5} ${markerR * 0.3}`
                            : undefined
                        }
                        strokeLinecap="round"
                      />
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-pillW / 2}
                          y={-pillH / 2}
                          width={pillW}
                          height={pillH}
                          rx={pillH * 0.28}
                          fill="rgba(8, 13, 20, 0.92)"
                          stroke={col}
                          strokeWidth={strokeW * 0.65}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#f8fafc"
                          fontSize={labelFont * 0.82}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={700}
                        >
                          {text}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Real Satisfactory 1.0/1.1 World Resource Nodes (Clickable!) */}
                {displayedWorldNodes.map((wn) => {
                  const isSelected = selectedWorldNodeIds.has(wn.id);
                  const isHov = hoveredNode?.id === wn.id;
                  const col = RESOURCE_MAP_COLORS[wn.itemId] || '#94a3b8';
                  const pur = PURITY_BADGE[wn.purity];
                  const r = isSelected ? markerR * 1.2 : isHov ? markerR * 1.15 : markerR * 0.78;
                  return (
                    <g
                      key={wn.id}
                      transform={`translate(${wn.x}, ${wn.y})`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        toggleWorldNode(wn);
                      }}
                      onPointerEnter={() => setHoveredNode(wn)}
                      onPointerLeave={() => setHoveredNode((cur) => (cur?.id === wn.id ? null : cur))}
                      className="cursor-pointer"
                    >
                      {isSelected && (
                        <circle
                          r={r * 1.55}
                          fill="rgba(16, 185, 129, 0.25)"
                          stroke="#10b981"
                          strokeWidth={strokeW * 0.9}
                        />
                      )}
                      <circle
                        r={r}
                        fill="#0a1019"
                        stroke={isSelected ? '#ffffff' : pur.ring}
                        strokeWidth={isSelected ? strokeW * 1.2 : strokeW * 0.85}
                      />
                      <circle r={r * 0.74} fill={col} opacity={isSelected ? 1 : 0.9} />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#060a10"
                        fontSize={r * 1.05}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={900}
                      >
                        {pur.letter}
                      </text>
                    </g>
                  );
                })}

                {/* Custom Non-World-Node Pins (e.g. Surface Water Lake — Draggable!) */}
                {sitePlan.clusters
                  .filter((c) => !c.worldNodeId)
                  .map((c) => {
                    const col = RESOURCE_MAP_COLORS[c.itemId] || '#38bdf8';
                    return (
                      <g
                        key={c.id}
                        transform={`translate(${c.xMeters}, ${c.yMeters})`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDraggingPin(c.id);
                        }}
                        className="cursor-grab active:cursor-grabbing"
                      >
                        <circle
                          r={markerR * 1.25}
                          fill="#0a1424"
                          stroke={col}
                          strokeWidth={strokeW * 1.2}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={markerR * 1.2}
                        >
                          💧
                        </text>
                      </g>
                    );
                  })}

                {/* Draggable Factory Pin (🏭 FÁBRICA) */}
                <g
                  transform={`translate(${sitePlan.factoryX}, ${sitePlan.factoryY})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingPin('factory');
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <polygon
                    points={`0,${-markerR * 1.85} ${markerR * 1.6},${-markerR * 0.92} ${markerR * 1.6},${markerR * 0.92} 0,${markerR * 1.85} ${-markerR * 1.6},${markerR * 0.92} ${-markerR * 1.6},${-markerR * 0.92}`}
                    fill="#f59e0b"
                    stroke="#fef08a"
                    strokeWidth={strokeW * 1.3}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={markerR * 1.5}
                  >
                    🏭
                  </text>
                  <text
                    y={markerR * 2.55}
                    textAnchor="middle"
                    fill="#fde047"
                    fontSize={labelFont}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={900}
                    stroke="#060a10"
                    strokeWidth={labelFont * 0.25}
                    paintOrder="stroke"
                  >
                    {isPt ? 'FÁBRICA' : 'FACTORY'}
                  </text>
                </g>
              </svg>

              {/* Subtle hint pill when scrolling over unfocused map */}
              {scrollHint && !mapFocused && (
                <div className="absolute top-12 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#0b1118]/95 border border-amber-400/60 text-amber-200 text-xs font-mono font-semibold shadow-2xl pointer-events-none">
                  {isPt
                    ? '👆 Clique no mapa (ou Ctrl + scroll) para dar zoom'
                    : '👆 Click the map (or Ctrl + scroll) to zoom'}
                </div>
              )}

              {/* Floating Hover Node Telemetry Bar at bottom-left of Map */}
              {hoveredNode && (
                <div className="absolute bottom-2.5 left-2.5 px-3 py-1.5 rounded-lg bg-[#0b1118]/95 border border-slate-600 text-[11px] font-mono shadow-xl pointer-events-none flex items-center gap-2.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: RESOURCE_MAP_COLORS[hoveredNode.itemId] || '#fff' }}
                  />
                  <strong className="text-slate-100">
                    {t(GAME_DATA.items[hoveredNode.itemId]?.name, locale)}
                  </strong>
                  <span className="text-amber-300 font-bold">
                    {isPt
                      ? PURITY_BADGE[hoveredNode.purity].pt
                      : PURITY_BADGE[hoveredNode.purity].en}
                  </span>
                  <span className="text-emerald-300">
                    {getWorldNodeOutputRate(hoveredNode, profile, 100)}
                    {GAME_DATA.items[hoveredNode.itemId]?.form === 'solid' ? '/m' : ' m³/m'} (Mk.
                    {profile.maxMinerMk})
                  </span>
                  <span className="text-slate-400">
                    ({hoveredNode.x}m, {hoveredNode.y}m · alt {hoveredNode.z}m)
                  </span>
                  <span className="text-sky-300">
                    {selectedWorldNodeIds.has(hoveredNode.id)
                      ? isPt
                        ? '[Clique p/ remover]'
                        : '[Click to remove]'
                      : isPt
                      ? '[Clique p/ conectar]'
                      : '[Click to connect]'}
                  </span>
                </div>
              )}

              {/* Purity Legend at bottom-right of Map */}
              <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-[#0b1118]/90 border border-slate-800 text-[10px] font-mono text-slate-300 flex items-center gap-2.5 pointer-events-none">
                <span className="flex items-center gap-1">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-yellow-300 bg-slate-900 inline-flex items-center justify-center text-[8px] font-bold">
                    P
                  </span>
                  {isPt ? 'Puro' : 'Pure'}
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-slate-300 bg-slate-900 inline-flex items-center justify-center text-[8px] font-bold">
                    N
                  </span>
                  Normal
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-amber-700 bg-slate-900 inline-flex items-center justify-center text-[8px] font-bold">
                    I
                  </span>
                  {isPt ? 'Impuro' : 'Impure'}
                </span>
              </div>
            </div>

            {/* Biome Quick-Jump Strip */}
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
              <span className="text-slate-500 uppercase mr-1">
                {isPt ? 'Ir para bioma:' : 'Jump to biome:'}
              </span>
              {WORLD_BIOMES.map((b) => (
                <button
                  key={b.id}
                  onClick={() => focusMapOn(b.x, b.y, b.zoomSpan)}
                  className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 text-slate-300 hover:text-amber-200 cursor-pointer transition-colors"
                >
                  {isPt ? b.namePt : b.nameEn}
                </button>
              ))}
            </div>
          </div>

          {/* RIGHT: Per-Leg Transport Viability & Throughput Breakdown (4 cols) */}
          <div className="xl:col-span-4 space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-sky-400" />
                {isPt
                  ? `Nós Conectados (${legAnalyses.length})`
                  : `Connected Nodes (${legAnalyses.length})`}
              </h2>
              {hasRealMapClusters && (
                <span className="text-[10px] font-mono text-emerald-400">
                  {isPt ? 'Distâncias reais do jogo' : 'Real in-game distances'}
                </span>
              )}
            </div>

            {legAnalyses.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-800 text-center text-xs text-slate-400 space-y-2">
                <Navigation className="w-6 h-6 text-amber-400 mx-auto" />
                <p>
                  {isPt
                    ? 'Clique diretamente nos nós coloridos do mapa à esquerda (ou clique numa das regiões recomendadas acima) para traçar as rotas até a fábrica!'
                    : 'Click any resource node on the map to the left (or pick a recommended biome above) to plot transport routes!'}
                </p>
              </div>
            ) : (
              legAnalyses.map((leg) => {
                const isFluid = leg.form !== 'solid';
                const ev = leg.selectedEval;
                return (
                  <div
                    key={leg.cluster.id}
                    className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ItemIcon itemId={leg.itemId} size={15} className="shrink-0" />
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {leg.cluster.label}
                        </span>
                        <span className="text-[10.5px] font-mono text-sky-300 font-semibold shrink-0">
                          {leg.distanceMeters}m
                        </span>
                      </div>
                      <button
                        onClick={() =>
                          commitSitePlan({
                            ...sitePlan,
                            clusters: sitePlan.clusters.filter((c) => c.id !== leg.cluster.id),
                          })
                        }
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Rate, Clock & Elevation inline controls */}
                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                      <label className="bg-slate-950 border border-slate-800 rounded px-1.5 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">{isPt ? 'Vazão' : 'Rate'}</span>
                        <input
                          type="number"
                          min={1}
                          step={30}
                          value={leg.ratePerMin}
                          onChange={(e) =>
                            commitSitePlan({
                              ...sitePlan,
                              clusters: sitePlan.clusters.map((c) =>
                                c.id === leg.cluster.id
                                  ? { ...c, ratePerMin: Math.max(1, Number(e.target.value) || 1) }
                                  : c
                              ),
                            })
                          }
                          className="w-11 bg-transparent text-right text-amber-300 font-bold focus:outline-none"
                        />
                      </label>
                      <label className="bg-slate-950 border border-slate-800 rounded px-1.5 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">OC</span>
                        <select
                          value={leg.cluster.clockPercent ?? 100}
                          onChange={(e) => {
                            const nextClk = Number(e.target.value);
                            const wn = WORLD_NODES.find((n) => n.id === leg.cluster.worldNodeId);
                            const nextRate = wn
                              ? getWorldNodeOutputRate(wn, profile, nextClk)
                              : leg.ratePerMin;
                            commitSitePlan({
                              ...sitePlan,
                              clusters: sitePlan.clusters.map((c) =>
                                c.id === leg.cluster.id
                                  ? { ...c, clockPercent: nextClk, ratePerMin: nextRate }
                                  : c
                              ),
                            });
                          }}
                          className="bg-transparent text-cyan-300 font-bold focus:outline-none cursor-pointer"
                        >
                          <option value={100} className="bg-slate-900">100%</option>
                          <option value={150} className="bg-slate-900">150%</option>
                          <option value={200} className="bg-slate-900">200%</option>
                          <option value={250} className="bg-slate-900">250%</option>
                        </select>
                      </label>
                      <label className="bg-slate-950 border border-slate-800 rounded px-1.5 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">{isPt ? 'Subida' : 'Climb'}</span>
                        <input
                          type="number"
                          min={0}
                          step={4}
                          value={leg.elevationMeters}
                          onChange={(e) =>
                            commitSitePlan({
                              ...sitePlan,
                              clusters: sitePlan.clusters.map((c) =>
                                c.id === leg.cluster.id
                                  ? { ...c, elevationMeters: Math.max(0, Number(e.target.value) || 0) }
                                  : c
                              ),
                            })
                          }
                          className="w-9 bg-transparent text-right text-slate-200 font-bold focus:outline-none"
                        />
                        <span className="text-slate-500">m</span>
                      </label>
                    </div>

                    {/* Transport Mode Selector */}
                    <div className="flex flex-wrap gap-1">
                      {(['auto', 'belt', 'tractor', 'truck', 'train', 'drone'] as TransportMode[]).map(
                        (m) => {
                          const active = leg.cluster.transportMode === m;
                          const isRec = m !== 'auto' && leg.recommendedMode === m;
                          const opt = m !== 'auto' ? leg.options[m] : null;
                          const impossible = opt && !opt.feasible;
                          return (
                            <button
                              key={m}
                              disabled={Boolean(impossible)}
                              onClick={() =>
                                commitSitePlan({
                                  ...sitePlan,
                                  clusters: sitePlan.clusters.map((c) =>
                                    c.id === leg.cluster.id ? { ...c, transportMode: m } : c
                                  ),
                                })
                              }
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono border cursor-pointer transition-colors ${
                                impossible
                                  ? 'opacity-30 cursor-not-allowed bg-slate-950 border-slate-800 text-slate-600'
                                  : active
                                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 font-bold'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {MODE_LABELS[m].icon} {isPt ? MODE_LABELS[m].pt : MODE_LABELS[m].en}
                              {isRec ? ' ★' : ''}
                            </button>
                          );
                        }
                      )}
                    </div>

                    {/* Feasibility Verdict */}
                    <div
                      className={`p-2 rounded-lg border text-[10.5px] space-y-1 ${
                        ev.feasible
                          ? 'bg-emerald-950/25 border-emerald-500/35'
                          : 'bg-rose-950/30 border-rose-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="flex items-center gap-1 font-bold text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {ev.unitsNeeded}× {isPt ? ev.unitLabelPt : ev.unitLabelEn}
                          {!ev.available && (
                            <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">
                              T{ev.requiredTier}
                            </span>
                          )}
                        </span>
                        <span className="text-slate-200 font-semibold">
                          {ev.utilizationPct}% ({ev.totalThroughput}
                          {isFluid ? ' m³/m' : '/m'})
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] font-mono text-slate-400">
                        {ev.roundTripSeconds > 0 && (
                          <span>⏱ {formatSec(ev.roundTripSeconds)}</span>
                        )}
                        {ev.mode === 'belt' && (
                          <span>
                            📏 {ev.totalMeters.toLocaleString()}m ({Math.ceil(leg.distanceMeters / 8)}F)
                          </span>
                        )}
                        {ev.pumpsNeeded > 0 && (
                          <span className="text-sky-300">
                            ⬆️ {ev.pumpsNeeded}× {isPt ? 'Bomba' : 'Pump'}
                          </span>
                        )}
                        {ev.powerMW > 0 && <span className="text-amber-300">⚡ {ev.powerMW} MW</span>}
                        {(isPt ? ev.fuelNotePt : ev.fuelNoteEn) && (
                          <span className="text-slate-300">
                            {isPt ? ev.fuelNotePt : ev.fuelNoteEn}
                          </span>
                        )}
                      </div>

                      {(isPt ? ev.warningPt : ev.warningEn) && (
                        <div className="flex items-start gap-1 text-[9.5px] text-amber-300">
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>{isPt ? ev.warningPt : ev.warningEn}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* BOTTOM: Candidate Site Comparison ("Meio-Termo vs. Perto de Cada Nó") */}
        {candidateSites.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Factory className="w-4 h-4 text-emerald-400" />
              {isPt
                ? 'Onde Posicionar a Fábrica Entre Esses Nós?'
                : 'Best Factory Spot Among These Nodes'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {candidateSites.slice(0, 6).map((site) => (
                <div
                  key={site.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${
                    site.isBest
                      ? 'bg-emerald-950/25 border-emerald-500/50'
                      : 'bg-slate-900/80 border-slate-800'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-100">
                        {isPt ? site.labelPt : site.labelEn}
                      </h3>
                      {site.isBest && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[9.5px] font-mono font-bold text-emerald-300 shrink-0">
                          🏆 {isPt ? 'MELHOR' : 'BEST'}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[8.5px] text-slate-500">
                          {isPt ? 'DIST. TOTAL' : 'TOTAL RUN'}
                        </div>
                        <div className="font-bold text-slate-100">
                          {site.totalBeltPipeMeters.toLocaleString()}m
                        </div>
                      </div>
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[8.5px] text-slate-500">
                          {isPt ? 'MAIOR ROTA' : 'MAX LEG'}
                        </div>
                        <div className="font-bold text-sky-300">{site.maxLegDistanceMeters}m</div>
                      </div>
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[8.5px] text-slate-500">
                          {isPt ? 'ECONOMIA' : 'SAVINGS'}
                        </div>
                        <div
                          className={`font-bold ${
                            site.savingsVsCurrentPct > 0
                              ? 'text-emerald-400'
                              : site.savingsVsCurrentPct < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {site.savingsVsCurrentPct > 0
                            ? `-${site.savingsVsCurrentPct}%`
                            : site.savingsVsCurrentPct < 0
                            ? `+${Math.abs(site.savingsVsCurrentPct)}%`
                            : 'Atual'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      commitSitePlan({
                        ...sitePlan,
                        factoryX: site.xMeters,
                        factoryY: site.yMeters,
                      })
                    }
                    className={`w-full py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      site.isBest
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {isPt ? 'Posicionar Fábrica Aqui' : 'Place Factory Here'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
