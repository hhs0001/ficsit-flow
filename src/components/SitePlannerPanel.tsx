import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  Factory,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Trash2,
  Truck,
  AlertTriangle,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import {
  computeWeightedGeometricMedian,
  evaluateCandidateSites,
  evaluateLegTransport,
  syncSitePlanWithSolve,
} from '../engine/sitePlanner';
import { usePlannerStore } from '../store/usePlannerStore';
import type { FactorySitePlan, SiteClusterNode, TransportMode } from '../types/game';
import { ItemGlyph, ItemIcon } from './GameIcon';

const MODE_LABELS: Record<TransportMode, { pt: string; en: string; icon: string }> = {
  auto: { pt: 'Auto', en: 'Auto', icon: '✨' },
  belt: { pt: 'Esteira/Cano', en: 'Belt/Pipe', icon: '〰️' },
  tractor: { pt: 'Trator', en: 'Tractor', icon: '🚜' },
  truck: { pt: 'Caminhão', en: 'Truck', icon: '🚚' },
  train: { pt: 'Trem', en: 'Train', icon: '🚆' },
  drone: { pt: 'Drone', en: 'Drone', icon: '🚁' },
};

const QUICK_CLUSTER_ITEMS = [
  'Desc_OreIron_C',
  'Desc_Coal_C',
  'Desc_Water_C',
  'Desc_OreCopper_C',
  'Desc_Stone_C',
  'Desc_LiquidOil_C',
  'Desc_OreBauxite_C',
  'Desc_RawQuartz_C',
  'Desc_Sulfur_C',
  'Desc_OreGold_C',
  'Desc_NitrogenGas_C',
];

function formatSec(sec: number): string {
  if (sec <= 0) return 'contínuo';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const SitePlannerPanel: React.FC = () => {
  const { locale, profile, factories, activeFactoryId, solveResults, updateActiveFactory } =
    usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];
  const solveResult = solveResults[activeFactory.id];

  const svgRef = useRef<SVGSVGElement>(null);
  const [draggingId, setDraggingId] = useState<'factory' | string | null>(null);
  const [addItemId, setAddItemId] = useState<string>('Desc_OreIron_C');
  const [addRate, setAddRate] = useState<number>(360);
  const [addDist, setAddDist] = useState<number>(850);

  // Ensure activeFactory has a synced sitePlan on first open or when resources change
  const sitePlan: FactorySitePlan = useMemo(
    () =>
      syncSitePlanWithSolve(
        activeFactory.sitePlan,
        solveResult,
        activeFactory.externalInputs,
        locale
      ),
    [activeFactory.sitePlan, solveResult, activeFactory.externalInputs, locale]
  );

  // Persist initial auto-generated plan once if factory didn't have one yet
  useEffect(() => {
    if (!activeFactory.sitePlan && sitePlan.clusters.length > 0) {
      updateActiveFactory((f) => ({ ...f, sitePlan }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactory.id, sitePlan.clusters.length]);

  const commitSitePlan = (next: FactorySitePlan) => {
    updateActiveFactory((f) => ({ ...f, sitePlan: next }));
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

  // Compute dynamic SVG viewBox in meters with generous margin around all points
  const mapBounds = useMemo(() => {
    const xs = [sitePlan.factoryX, optimalMedian.x, ...sitePlan.clusters.map((c) => c.xMeters)];
    const ys = [sitePlan.factoryY, optimalMedian.y, ...sitePlan.clusters.map((c) => c.yMeters)];
    const minX = Math.min(...xs, -500) - 240;
    const maxX = Math.max(...xs, 500) + 240;
    const minY = Math.min(...ys, -350) - 220;
    const maxY = Math.max(...ys, 350) + 220;
    const spanX = Math.max(1200, maxX - minX);
    const spanY = Math.max(800, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
      x: Math.round(cx - spanX / 2),
      y: Math.round(cy - spanY / 2),
      w: Math.round(spanX),
      h: Math.round(spanY),
    };
  }, [sitePlan, optimalMedian]);

  const clientToMeters = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    return {
      x: Math.round((mapBounds.x + relX * mapBounds.w) / 10) * 10,
      y: Math.round((mapBounds.y + relY * mapBounds.h) / 10) * 10,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId) return;
    const pt = clientToMeters(e.clientX, e.clientY);
    if (!pt) return;
    if (draggingId === 'factory') {
      commitSitePlan({ ...sitePlan, factoryX: pt.x, factoryY: pt.y });
    } else {
      commitSitePlan({
        ...sitePlan,
        clusters: sitePlan.clusters.map((c) =>
          c.id === draggingId ? { ...c, xMeters: pt.x, yMeters: pt.y } : c
        ),
      });
    }
  };

  const handleSetClusterDistance = (cluster: SiteClusterNode, newDist: number) => {
    const d = Math.max(10, newDist);
    const dx = cluster.xMeters - sitePlan.factoryX;
    const dy = cluster.yMeters - sitePlan.factoryY;
    const curD = Math.hypot(dx, dy);
    const angle = curD > 1 ? Math.atan2(dy, dx) : 0;
    const nx = Math.round(sitePlan.factoryX + Math.cos(angle) * d);
    const ny = Math.round(sitePlan.factoryY + Math.sin(angle) * d);
    commitSitePlan({
      ...sitePlan,
      clusters: sitePlan.clusters.map((c) =>
        c.id === cluster.id ? { ...c, xMeters: nx, yMeters: ny } : c
      ),
    });
  };

  const handleAddCustomCluster = () => {
    const it = GAME_DATA.items[addItemId];
    const angle = (sitePlan.clusters.length * 1.15) % (Math.PI * 2);
    const newCluster: SiteClusterNode = {
      id: `site-custom-${Date.now()}`,
      itemId: addItemId,
      label: it ? t(it.name, locale) : addItemId,
      xMeters: Math.round(sitePlan.factoryX + Math.cos(angle) * addDist),
      yMeters: Math.round(sitePlan.factoryY + Math.sin(angle) * addDist),
      elevationMeters: addItemId === 'Desc_Water_C' ? 15 : 0,
      ratePerMin: Math.max(1, addRate),
      transportMode: 'auto',
    };
    commitSitePlan({ ...sitePlan, clusters: [...sitePlan.clusters, newCluster] });
  };

  const handleResetSync = () => {
    const fresh = syncSitePlanWithSolve(undefined, solveResult, activeFactory.externalInputs, locale);
    commitSitePlan(fresh);
  };

  const totalTransportMW = legAnalyses.reduce((s, l) => s + l.selectedEval.powerMW, 0);
  const totalBeltMeters = legAnalyses
    .filter((l) => l.selectedMode === 'belt')
    .reduce((s, l) => s + l.selectedEval.totalMeters, 0);

  return (
    <div className="flex-1 overflow-y-auto p-4 lg:p-6 bg-[#0b0f14]">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Navigation className="w-5 h-5 text-amber-400" />
              {isPt
                ? `Plano de Fábrica & Logística — ${activeFactory.name}`
                : `Factory Site & Logistics Planner — ${activeFactory.name}`}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Arraste os nós de recursos e a fábrica no mapa em metros (ou digite a distância real) para descobrir onde vale mais a pena construir e se Esteira, Caminhão, Trem ou Drone dá conta da vazão.'
                : 'Drag resource clusters and the factory on the metric map (or enter real distances) to find the optimal site and verify Belt, Truck, Train, and Drone throughput.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                commitSitePlan({
                  ...sitePlan,
                  factoryX: optimalMedian.x,
                  factoryY: optimalMedian.y,
                })
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {isPt ? 'Mover Fábrica pro Ponto Ótimo' : 'Snap Factory to Optimal Site'}
            </button>
            <button
              onClick={handleResetSync}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isPt ? 'Sincronizar Recursos' : 'Sync Resources'}
            </button>
          </div>
        </div>

        {/* Main 2-Column Interactive Grid + Leg Feasibility Breakdown */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* LEFT: Interactive 2D Metric Blueprint Map (7 cols) */}
          <div className="xl:col-span-7 flex flex-col gap-3">
            <div className="rounded-xl border border-slate-800 bg-[#090e15] overflow-hidden shadow-xl">
              <div className="px-3.5 py-2 border-b border-slate-800/90 bg-[#0e1520] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <span className="text-slate-300 flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-amber-400" />
                  {isPt
                    ? 'Mapa 2D Interativo (1 quadrado = 200m · arraste os pinos!)'
                    : 'Interactive 2D Map (1 grid cell = 200m · drag pins!)'}
                </span>
                <div className="flex items-center gap-3 text-slate-400">
                  <span>
                    {isPt ? 'Fábrica:' : 'Factory:'}{' '}
                    <strong className="text-amber-300">
                      ({sitePlan.factoryX}m, {sitePlan.factoryY}m)
                    </strong>
                  </span>
                  <span>
                    {isPt ? 'Energia Logística:' : 'Logistics MW:'}{' '}
                    <strong className="text-sky-300">{totalTransportMW} MW</strong>
                  </span>
                  {totalBeltMeters > 0 && (
                    <span>
                      {isPt ? 'Esteiras/Canos:' : 'Belts/Pipes:'}{' '}
                      <strong className="text-emerald-300">{totalBeltMeters.toLocaleString()}m</strong>
                    </span>
                  )}
                </div>
              </div>

              <svg
                ref={svgRef}
                viewBox={`${mapBounds.x} ${mapBounds.y} ${mapBounds.w} ${mapBounds.h}`}
                onPointerMove={handlePointerMove}
                onPointerUp={() => setDraggingId(null)}
                onPointerLeave={() => setDraggingId(null)}
                className="w-full h-[420px] touch-none select-none cursor-crosshair"
              >
                <defs>
                  <pattern id="site-grid-200" width="200" height="200" patternUnits="userSpaceOnUse">
                    <path
                      d="M 200 0 L 0 0 0 200"
                      fill="none"
                      stroke="rgba(51, 65, 85, 0.35)"
                      strokeWidth="1.5"
                    />
                  </pattern>
                </defs>
                <rect
                  x={mapBounds.x}
                  y={mapBounds.y}
                  width={mapBounds.w}
                  height={mapBounds.h}
                  fill="url(#site-grid-200)"
                />

                {/* Optimal Weighted Geometric Median Target Crosshair */}
                {sitePlan.clusters.length >= 2 && (
                  <g
                    transform={`translate(${optimalMedian.x}, ${optimalMedian.y})`}
                    onClick={() =>
                      commitSitePlan({
                        ...sitePlan,
                        factoryX: optimalMedian.x,
                        factoryY: optimalMedian.y,
                      })
                    }
                    className="cursor-pointer"
                  >
                    <circle
                      r={36}
                      fill="rgba(16, 185, 129, 0.10)"
                      stroke="#10b981"
                      strokeWidth={2}
                      strokeDasharray="8 6"
                    />
                    <line x1={-46} y1={0} x2={46} y2={0} stroke="#10b981" strokeWidth={1.5} opacity={0.7} />
                    <line x1={0} y1={-46} x2={0} y2={46} stroke="#10b981" strokeWidth={1.5} opacity={0.7} />
                    <text
                      y={-44}
                      textAnchor="middle"
                      fill="#34d399"
                      fontSize={22}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={700}
                    >
                      {isPt ? '🎯 Ótimo' : '🎯 Optimal'}
                    </text>
                  </g>
                )}

                {/* Transport Leg Lines from each Cluster to Factory */}
                {legAnalyses.map((leg) => {
                  const it = GAME_DATA.items[leg.itemId];
                  const isFluid = leg.form !== 'solid';
                  const stroke = isFluid ? '#38bdf8' : it?.color || '#f59e0b';
                  const midX = (leg.cluster.xMeters + sitePlan.factoryX) / 2;
                  const midY = (leg.cluster.yMeters + sitePlan.factoryY) / 2;
                  const modeIcon = MODE_LABELS[leg.selectedMode].icon;
                  const pillText = `${leg.distanceMeters}m · ${modeIcon} ${leg.selectedEval.unitsNeeded}× ${
                    isPt ? leg.selectedEval.unitLabelPt : leg.selectedEval.unitLabelEn
                  }`;
                  const pillW = Math.max(150, pillText.length * 11 + 24);

                  return (
                    <g key={`leg-line-${leg.cluster.id}`}>
                      <line
                        x1={leg.cluster.xMeters}
                        y1={leg.cluster.yMeters}
                        x2={sitePlan.factoryX}
                        y2={sitePlan.factoryY}
                        stroke={stroke}
                        strokeWidth={Math.min(10, 3 + leg.logisticsWeight * 1.4)}
                        strokeDasharray={
                          leg.selectedMode === 'drone'
                            ? '14 10'
                            : leg.selectedMode === 'train'
                            ? '20 6'
                            : isFluid
                            ? '10 6'
                            : undefined
                        }
                        opacity={0.85}
                      />
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-pillW / 2}
                          y={-18}
                          width={pillW}
                          height={36}
                          rx={9}
                          fill="#0b1118"
                          stroke={stroke}
                          strokeWidth={2}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#f8fafc"
                          fontSize={19}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={700}
                        >
                          {pillText}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Resource Cluster Pins (Draggable!) */}
                {legAnalyses.map((leg) => {
                  const it = GAME_DATA.items[leg.itemId];
                  const isFluid = leg.form !== 'solid';
                  const col = isFluid ? '#38bdf8' : it?.color || '#f59e0b';
                  return (
                    <g
                      key={leg.cluster.id}
                      transform={`translate(${leg.cluster.xMeters}, ${leg.cluster.yMeters})`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.target as Element).setPointerCapture?.(e.pointerId);
                        setDraggingId(leg.cluster.id);
                      }}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <circle r={34} fill="#111a27" stroke={col} strokeWidth={4} />
                      <g transform="translate(-18, -18) scale(1.6)">
                        <ItemGlyph itemId={leg.itemId} x={0} y={0} size={22} />
                      </g>
                      <rect
                        x={-84}
                        y={40}
                        width={168}
                        height={44}
                        rx={8}
                        fill="rgba(11, 17, 24, 0.92)"
                        stroke={col}
                        strokeWidth={1.5}
                      />
                      <text
                        y={56}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize={18}
                        fontWeight={700}
                      >
                        {leg.cluster.label.slice(0, 15)}
                      </text>
                      <text
                        y={76}
                        textAnchor="middle"
                        fill={col}
                        fontSize={17}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={700}
                      >
                        {leg.ratePerMin}
                        {isFluid ? ' m³/m' : '/m'}
                      </text>
                    </g>
                  );
                })}

                {/* Factory Pin (Draggable!) */}
                <g
                  transform={`translate(${sitePlan.factoryX}, ${sitePlan.factoryY})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.target as Element).setPointerCapture?.(e.pointerId);
                    setDraggingId('factory');
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <polygon
                    points="0,-44 38,-22 38,22 0,44 -38,22 -38,-22"
                    fill="#f59e0b"
                    stroke="#fef08a"
                    strokeWidth={4}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#090d12"
                    fontSize={28}
                    fontWeight={900}
                  >
                    🏭
                  </text>
                  <rect
                    x={-68}
                    y={50}
                    width={136}
                    height={30}
                    rx={7}
                    fill="#f59e0b"
                  />
                  <text
                    y={65}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#090d12"
                    fontSize={18}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={800}
                  >
                    {isPt ? 'FÁBRICA' : 'FACTORY'}
                  </text>
                </g>
              </svg>
            </div>

            {/* Quick Add Custom Resource Cluster Bar */}
            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-[10.5px] uppercase text-slate-400 mr-1">
                {isPt ? '+ Ponto no Mapa:' : '+ Add Map Cluster:'}
              </span>
              <select
                value={addItemId}
                onChange={(e) => setAddItemId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
              >
                {QUICK_CLUSTER_ITEMS.map((id) => (
                  <option key={id} value={id}>
                    {t(GAME_DATA.items[id]?.name, locale)}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono">
                <input
                  type="number"
                  min={1}
                  value={addRate}
                  onChange={(e) => setAddRate(Number(e.target.value) || 60)}
                  className="w-14 bg-transparent text-right text-amber-300 focus:outline-none"
                />
                <span className="text-[10px] text-slate-400">/m</span>
              </div>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono">
                <input
                  type="number"
                  min={10}
                  step={50}
                  value={addDist}
                  onChange={(e) => setAddDist(Number(e.target.value) || 500)}
                  className="w-14 bg-transparent text-right text-sky-300 focus:outline-none"
                />
                <span className="text-[10px] text-slate-400">m</span>
              </div>
              <button
                onClick={handleAddCustomCluster}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {isPt ? 'Adicionar' : 'Add'}
              </button>
            </div>
          </div>

          {/* RIGHT: Per-Leg Transport Feasibility & Throughput Breakdown (5 cols) */}
          <div className="xl:col-span-5 space-y-3 max-h-[540px] overflow-y-auto pr-1">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-sky-400" />
              {isPt ? 'Rotas & Viabilidade (Distância vs. Vazão)' : 'Routes & Throughput Feasibility'}
            </h2>

            {legAnalyses.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-800 text-center text-xs text-slate-500">
                {isPt
                  ? 'Adicione uma meta de produção ou um ponto de recurso no mapa para analisar rotas e distâncias.'
                  : 'Add a production target or resource cluster on the map to analyze transport routes.'}
              </div>
            ) : (
              legAnalyses.map((leg) => {
                const isFluid = leg.form !== 'solid';
                const ev = leg.selectedEval;
                return (
                  <div
                    key={leg.cluster.id}
                    className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ItemIcon itemId={leg.itemId} size={16} className="shrink-0" />
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {leg.cluster.label}
                        </span>
                        <span className="text-[11px] font-mono text-amber-300 font-semibold shrink-0">
                          {leg.ratePerMin}
                          {isFluid ? ' m³/m' : '/m'}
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

                    {/* Distance, Elevation & Rate inline controls */}
                    <div className="grid grid-cols-3 gap-2 text-[10.5px] font-mono">
                      <label className="bg-slate-950 border border-slate-800 rounded px-2 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">Dist:</span>
                        <input
                          type="number"
                          min={10}
                          step={50}
                          value={leg.distanceMeters}
                          onChange={(e) =>
                            handleSetClusterDistance(leg.cluster, Number(e.target.value) || 50)
                          }
                          className="w-12 bg-transparent text-right text-sky-300 font-bold focus:outline-none"
                        />
                        <span className="text-slate-500">m</span>
                      </label>
                      <label className="bg-slate-950 border border-slate-800 rounded px-2 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">Vazão:</span>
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
                          className="w-12 bg-transparent text-right text-amber-300 font-bold focus:outline-none"
                        />
                      </label>
                      <label className="bg-slate-950 border border-slate-800 rounded px-2 py-1 flex items-center justify-between gap-1">
                        <span className="text-slate-500">{isPt ? 'Subida:' : 'Climb:'}</span>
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
                          className="w-10 bg-transparent text-right text-slate-200 font-bold focus:outline-none"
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
                              className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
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

                    {/* Verdict & Real Throughput Telemetry */}
                    <div
                      className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
                        ev.feasible
                          ? 'bg-emerald-950/25 border-emerald-500/35'
                          : 'bg-rose-950/30 border-rose-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {ev.unitsNeeded}× {isPt ? ev.unitLabelPt : ev.unitLabelEn}
                          {!ev.available && (
                            <span className="text-[9.5px] px-1 rounded bg-amber-500/20 text-amber-300">
                              Tier {ev.requiredTier}
                            </span>
                          )}
                        </span>
                        <span className="text-slate-200 font-semibold">
                          {ev.utilizationPct}% {isPt ? 'uso' : 'load'} (cap {ev.totalThroughput}/m)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono text-slate-400">
                        {ev.roundTripSeconds > 0 && (
                          <span>
                            ⏱ {isPt ? 'Ida/volta:' : 'Round-trip:'} {formatSec(ev.roundTripSeconds)}
                          </span>
                        )}
                        {ev.mode === 'belt' && (
                          <span>
                            📏 {ev.totalMeters.toLocaleString()}m ({Math.ceil(leg.distanceMeters / 8)}F)
                          </span>
                        )}
                        {ev.pumpsNeeded > 0 && (
                          <span className="text-sky-300">
                            ⬆️ {ev.pumpsNeeded}× {isPt ? 'Bomba Tubulação' : 'Pipeline Pump'}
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
                        <div className="flex items-start gap-1 text-[10px] text-amber-300 pt-0.5">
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

        {/* BOTTOM: Candidate Factory Locations Ranking ("Onde vale mais a pena construir?") */}
        {candidateSites.length > 0 && (
          <div className="space-y-3 pt-2">
            <div>
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Factory className="w-4 h-4 text-emerald-400" />
                {isPt
                  ? 'Comparação de Locais — Onde Vale Mais a Pena Construir?'
                  : 'Site Location Comparison — Where Should You Build?'}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isPt
                  ? 'Compara construir no meio-termo ponderado (fluidos e linhas pesadas puxam a fábrica mais perto) vs. construir colado em cada recurso.'
                  : 'Compares the weighted geometric median (fluids and multi-belt bulk ores weigh heavier) vs. building next to each cluster.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {candidateSites.map((site) => (
                <div
                  key={site.id}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                    site.isBest
                      ? 'bg-emerald-950/25 border-emerald-500/50 shadow-lg shadow-emerald-950/20'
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

                    <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono">
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[9px] text-slate-500">
                          {isPt ? 'DIST. TOTAL' : 'TOTAL RUN'}
                        </div>
                        <div className="font-bold text-slate-100">
                          {site.totalBeltPipeMeters.toLocaleString()}m
                        </div>
                      </div>
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[9px] text-slate-500">
                          {isPt ? 'MAIOR ROTA' : 'MAX LEG'}
                        </div>
                        <div className="font-bold text-sky-300">{site.maxLegDistanceMeters}m</div>
                      </div>
                      <div className="p-1.5 rounded bg-slate-950/80 border border-slate-800">
                        <div className="text-[9px] text-slate-500">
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

                    <p className="text-[10px] font-mono text-slate-400 leading-relaxed">
                      {site.legsSummary}
                    </p>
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
