import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  Box,
  CheckSquare,
  ClipboardList,
  Download,
  Droplets,
  GitFork,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  Package,
  RotateCcw,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import { buildManifoldLayout, type ManifoldLayout } from '../engine/manifoldLayout';
import { computeMacroLayout, type MacroGraphLayout } from '../engine/macroLayout';
import { routeCrossSectionBelts } from '../engine/crossSectionRouter';
import { calculateFactoryFootprintAndBom } from '../engine/footprint';
import { generateBuildGuideSteps } from '../engine/buildGuide';
import { exportFullFactoryBlueprintsZip } from '../engine/blueprintExporter';
import { usePlannerStore, type LayerFilter } from '../store/usePlannerStore';
import type { SolveResult, SolvedNode } from '../types/game';
import { ItemGlyph, ItemIcon, MachineGlyph } from './GameIcon';
import { BlueprintPreviewModal } from './BlueprintPreviewModal';
import { GuidedBuildDrawer } from './GuidedBuildDrawer';

interface HybridCanvasProps {
  solveResult: SolveResult | undefined;
}

function formatRate(rate: number): string {
  if (rate >= 100) return `${Math.round(rate)}`;
  if (Math.abs(rate - Math.round(rate)) < 0.05) return `${Math.round(rate)}`;
  return rate.toFixed(1);
}

function formatWarmUp(sec: number): string {
  if (sec <= 0) return '0s';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

// Distinct high-contrast color palettes per physical main line (#1, #2, #3...)
// AND per material so multi-stage factories (Ore -> Ingot -> Plate/Rod -> Screw -> Frame)
// are immediately readable at a glance without parallel lines ever blending!
const SOLID_LANE_PALETTE = [
  '#f59e0b', // amber
  '#fb7185', // rose
  '#38bdf8', // sky
  '#a3e635', // lime
  '#c084fc', // purple
  '#2dd4bf', // teal
  '#fb923c', // orange
  '#facc15', // yellow
];
const FLUID_LANE_PALETTE = ['#22d3ee', '#818cf8', '#34d399', '#c084fc', '#38bdf8', '#60a5fa'];

const SOLID_ITEM_BASE_OFFSET: Record<string, number> = {
  Desc_Coal_C: 0, // #1 amber, #2 rose
  Desc_OreIron_C: 6, // orange
  Desc_IronIngot_C: 0, // amber
  Desc_IronPlate_C: 2, // sky
  Desc_IronRod_C: 1, // rose
  Desc_IronScrew_C: 3, // lime
  Desc_IronPlateReinforced_C: 4, // purple
  Desc_ModularFrame_C: 5, // teal
  Desc_SteelIngot_C: 2, // sky
  Desc_SteelPlate_C: 5, // teal
  Desc_SteelPipe_C: 4, // purple
  Desc_Rotor_C: 1, // rose
  Desc_Stator_C: 3, // lime
  Desc_Motor_C: 7, // yellow
};

function getItemBaseOffset(itemId: string | undefined, isFluid: boolean): number {
  if (!itemId) return 0;
  if (isFluid) {
    if (itemId === 'Desc_Water_C') return 0; // #1 cyan, #2 indigo, #3 emerald
    let h = 0;
    for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) >>> 0;
    return h % FLUID_LANE_PALETTE.length;
  }
  if (itemId in SOLID_ITEM_BASE_OFFSET) return SOLID_ITEM_BASE_OFFSET[itemId];
  let h = 0;
  for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) >>> 0;
  return h % SOLID_LANE_PALETTE.length;
}

function getMachineVisualMeta(
  machineId: string,
  isPt: boolean
): { accent: string; bg: string; shortName: string } {
  if (machineId.includes('MinerMk1'))
    return { accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)', shortName: 'MINER Mk.1' };
  if (machineId.includes('MinerMk2'))
    return { accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)', shortName: 'MINER Mk.2' };
  if (machineId.includes('MinerMk3'))
    return { accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)', shortName: 'MINER Mk.3' };
  if (machineId.includes('WaterPump'))
    return {
      accent: '#22d3ee',
      bg: 'rgba(34, 211, 238, 0.16)',
      shortName: isPt ? "BOMBA D'ÁGUA" : 'WATER PUMP',
    };
  if (machineId.includes('OilPump'))
    return {
      accent: '#a855f7',
      bg: 'rgba(168, 85, 247, 0.16)',
      shortName: isPt ? 'EXTRATOR ÓLEO' : 'OIL PUMP',
    };
  if (machineId.includes('FrackingSmasher'))
    return {
      accent: '#2dd4bf',
      bg: 'rgba(45, 212, 191, 0.18)',
      shortName: isPt ? 'PRESSURIZADOR' : 'PRESSURIZER',
    };
  if (machineId.includes('Smelter'))
    return {
      accent: '#f97316',
      bg: 'rgba(249, 115, 22, 0.18)',
      shortName: isPt ? 'FORNALHA' : 'SMELTER',
    };
  if (machineId.includes('Foundry'))
    return {
      accent: '#ea580c',
      bg: 'rgba(234, 88, 12, 0.18)',
      shortName: isPt ? 'FUNDIÇÃO' : 'FOUNDRY',
    };
  if (machineId.includes('Constructor'))
    return {
      accent: '#3b82f6',
      bg: 'rgba(59, 130, 246, 0.18)',
      shortName: isPt ? 'CONSTRUTOR' : 'CONSTRUCTOR',
    };
  if (machineId.includes('Assembler'))
    return {
      accent: '#a855f7',
      bg: 'rgba(168, 85, 247, 0.18)',
      shortName: isPt ? 'MONTADORA' : 'ASSEMBLER',
    };
  if (machineId.includes('Manufacturer'))
    return {
      accent: '#ec4899',
      bg: 'rgba(236, 72, 153, 0.18)',
      shortName: isPt ? 'MANUFATUR.' : 'MANUFACT.',
    };
  if (machineId.includes('Refinery'))
    return {
      accent: '#14b8a6',
      bg: 'rgba(20, 184, 166, 0.18)',
      shortName: isPt ? 'REFINARIA' : 'REFINERY',
    };
  if (machineId.includes('Blender'))
    return {
      accent: '#06b6d4',
      bg: 'rgba(6, 182, 212, 0.18)',
      shortName: isPt ? 'MISTURADOR' : 'BLENDER',
    };
  if (machineId.includes('Packager'))
    return {
      accent: '#eab308',
      bg: 'rgba(234, 179, 8, 0.18)',
      shortName: isPt ? 'EMBALADORA' : 'PACKAGER',
    };
  if (machineId.includes('Generator'))
    return {
      accent: '#10b981',
      bg: 'rgba(16, 185, 129, 0.18)',
      shortName: isPt ? 'GERADOR' : 'GENERATOR',
    };
  return {
    accent: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.15)',
    shortName: isPt ? 'MÁQUINA' : 'MACHINE',
  };
}

function getLaneStrokeColor(
  isFluid: boolean,
  laneNumber: number | undefined,
  baseColor: string,
  itemId?: string,
  util = 0
): string {
  const palette = isFluid ? FLUID_LANE_PALETTE : SOLID_LANE_PALETTE;
  const baseOffset = getItemBaseOffset(itemId, isFluid);
  if (laneNumber !== undefined && laneNumber >= 1) {
    return palette[(baseOffset + laneNumber - 1) % palette.length];
  }
  if (isFluid && util >= 0.95) return '#f97316';
  if (itemId) return palette[baseOffset % palette.length];
  return baseColor || (isFluid ? '#38bdf8' : '#22c55e');
}

/**
 * Builds an SVG path string for a segment, inserting clean semicircle arc-jumps (bridges)
 * wherever a horizontal segment crosses a vertical line belonging to a DIFFERENT lane!
 */
function buildSegmentPathWithJumps(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  crossingXs: number[]
): string {
  if (Math.abs(y1 - y2) > 0.5 || crossingXs.length === 0) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const dir = x2 >= x1 ? 1 : -1;
  const r = 6.5;

  const valid = crossingXs
    .filter((cx) => cx > minX + r + 3 && cx < maxX - r - 3)
    .sort((a, b) => (dir === 1 ? a - b : b - a));

  if (valid.length === 0) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }

  let d = `M ${x1} ${y1}`;
  for (const cx of valid) {
    const preX = cx - dir * r;
    const postX = cx + dir * r;
    // Always arc cleanly upward (sweep = 1 when going L->R, 0 when R->L)
    const sweep = dir === 1 ? 1 : 0;
    d += ` L ${preX} ${y1} A ${r} ${r} 0 0 ${sweep} ${postX} ${y1}`;
  }
  d += ` L ${x2} ${y2}`;
  return d;
}

export const HybridCanvas: React.FC<HybridCanvasProps> = ({ solveResult }) => {
  const {
    locale,
    profile,
    factories,
    activeFactoryId,
    expandedNodeIds,
    setCanvasMode,
    toggleNodeExpanded,
    setExpandedNodeIds,
    layerFilter,
    setLayerFilter,
    flowDirection,
    setFlowDirection,
    highlightedItemId,
    setHighlightedItemId,
    setNodeClockOverride,
    setNodeSomersloopOverride,
    swapRecipeOnCanvas,
    toggleBuiltCheck,
    updateActiveFactory,
  } = usePlannerStore();

  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [transform, setTransform] = useState({ x: 32, y: 32, scale: 0.95 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ mx: 0, my: 0, tx: 0, ty: 0 });
  const touchState = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    x: number;
    y: number;
    tx: number;
    ty: number;
    dist: number;
    scale: number;
  }>({ mode: 'none', x: 0, y: 0, tx: 0, ty: 0, dist: 0, scale: 1 });
  const [checklistMode, setChecklistMode] = useState(false);
  const [buildDrawerOpen, setBuildDrawerOpen] = useState(false);
  const [previewBpNode, setPreviewBpNode] = useState<SolvedNode | null>(null);
  const [swapRecipeNode, setSwapRecipeNode] = useState<SolvedNode | null>(null);
  const [exportingAllZip, setExportingAllZip] = useState(false);
  const [hoveredLaneKey, setHoveredLaneKey] = useState<string | null>(null);

  // Build deterministic Smart Manifold OR Load Balancer layouts for all nodes
  const manifolds = useMemo<Record<string, ManifoldLayout>>(() => {
    if (!solveResult || solveResult.status !== 'optimal') return {};
    const map: Record<string, ManifoldLayout> = {};
    for (const n of solveResult.nodes) {
      map[n.recipeId] = buildManifoldLayout(n, profile, GAME_DATA, activeFactory.manifoldStyle);
    }
    return map;
  }, [solveResult, profile, activeFactory.manifoldStyle]);

  const footprint = useMemo(() => {
    if (!solveResult || solveResult.status !== 'optimal') return null;
    return calculateFactoryFootprintAndBom(solveResult, profile, manifolds);
  }, [solveResult, profile, manifolds]);

  const buildSteps = useMemo(() => {
    if (!solveResult || solveResult.status !== 'optimal') return [];
    return generateBuildGuideSteps(solveResult, profile, manifolds, locale);
  }, [solveResult, profile, manifolds, locale]);

  const [macroLayout, setMacroLayout] = useState<MacroGraphLayout>({
    width: 900,
    height: 600,
    nodes: [],
    edges: [],
  });

  useEffect(() => {
    let cancelled = false;
    if (!solveResult || solveResult.status !== 'optimal') {
      setMacroLayout({ width: 900, height: 600, nodes: [], edges: [] });
      return;
    }
    computeMacroLayout(solveResult, new Set(expandedNodeIds), manifolds, flowDirection).then(
      (res) => {
        if (!cancelled) setMacroLayout(res);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [solveResult, expandedNodeIds, manifolds, flowDirection]);

  const fitToView = () => {
    const el = containerRef.current;
    if (!el || macroLayout.width <= 0 || macroLayout.height <= 0) return;
    const rect = el.getBoundingClientRect();
    const pad = 48;
    const scaleX = (rect.width - pad * 2) / macroLayout.width;
    const scaleY = (rect.height - pad * 2) / macroLayout.height;
    const scale = Math.max(0.1, Math.min(1.15, Math.min(scaleX, scaleY)));
    const x = (rect.width - macroLayout.width * scale) / 2;
    const y = Math.max(24, (rect.height - macroLayout.height * scale) / 2);
    setTransform({ x, y, scale });
  };

  useEffect(() => {
    const timer = setTimeout(fitToView, 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactoryId, macroLayout.nodes.length, flowDirection]);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setTransform((prev) => {
      const nextScale = Math.max(0.08, Math.min(2.4, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: mx - (mx - prev.x) * ratio,
        y: my - (my - prev.y) * ratio,
      };
    });
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    setDragging(true);
    dragStart.current = { mx: e.clientX, my: e.clientY, tx: transform.x, ty: transform.y };
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragStart.current.mx;
    const dy = e.clientY - dragStart.current.my;
    setTransform((prev) => ({
      ...prev,
      x: dragStart.current.tx + dx,
      y: dragStart.current.ty + dy,
    }));
  };

  const onMouseUp = () => setDragging(false);

  // Touch support: 1-finger pan + 2-finger pinch-to-zoom for mobile/tablet!
  const onTouchStart = (e: React.TouchEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    if (e.touches.length === 1) {
      const t0 = e.touches[0];
      touchState.current = {
        mode: 'pan',
        x: t0.clientX,
        y: t0.clientY,
        tx: transform.x,
        ty: transform.y,
        dist: 0,
        scale: transform.scale,
      };
    } else if (e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      touchState.current = {
        mode: 'pinch',
        x: midX,
        y: midY,
        tx: transform.x,
        ty: transform.y,
        dist: Math.max(1, dist),
        scale: transform.scale,
      };
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (touchState.current.mode === 'pan' && e.touches.length === 1) {
      const t0 = e.touches[0];
      const dx = t0.clientX - touchState.current.x;
      const dy = t0.clientY - touchState.current.y;
      setTransform((prev) => ({
        ...prev,
        x: touchState.current.tx + dx,
        y: touchState.current.ty + dy,
      }));
    } else if (touchState.current.mode === 'pinch' && e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mx = (t0.clientX + t1.clientX) / 2 - rect.left;
      const my = (t0.clientY + t1.clientY) / 2 - rect.top;
      const nextScale = Math.max(
        0.08,
        Math.min(2.4, touchState.current.scale * (dist / touchState.current.dist))
      );
      const ratio = nextScale / touchState.current.scale;
      setTransform({
        scale: nextScale,
        x: mx - (mx - touchState.current.tx) * ratio,
        y: my - (my - touchState.current.ty) * ratio,
      });
    }
  };

  const onTouchEnd = () => {
    touchState.current.mode = 'none';
  };

  const handleExportAllBlueprintsZip = async () => {
    if (!solveResult || solveResult.nodes.length === 0 || exportingAllZip) return;
    setExportingAllZip(true);
    try {
      const { blob, fileName } = await exportFullFactoryBlueprintsZip(
        solveResult.nodes,
        profile,
        activeFactory.name
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingAllZip(false);
    }
  };

  const buildCleanExportSvg = (): string | null => {
    if (!svgRef.current) return null;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(macroLayout.width));
    clone.setAttribute('height', String(macroLayout.height));
    clone.setAttribute('viewBox', `0 0 ${macroLayout.width} ${macroLayout.height}`);
    const g = clone.querySelector('#canvas-transform-group');
    if (g) g.setAttribute('transform', 'translate(0,0) scale(1)');
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#090d12');
    clone.insertBefore(bg, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  };

  const handleExportSvg = () => {
    const serialized = buildCleanExportSvg();
    if (!serialized) return;
    const blob = new Blob([serialized], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeFactory.name.replace(/[^a-z0-9]+/gi, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const serialized = buildCleanExportSvg();
    if (!serialized) return;
    const scale = 2; // 2x Hi-Res PNG!
    const footerH = 44;
    const w = macroLayout.width;
    const h = macroLayout.height + footerH;
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      ctx.scale(scale, scale);
      ctx.fillStyle = '#090d12';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, macroLayout.height);

      // Clean FicsitFlow summary watermark bar at bottom
      ctx.fillStyle = '#0d131b';
      ctx.fillRect(0, macroLayout.height, w, footerH);
      ctx.strokeStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(0, macroLayout.height);
      ctx.lineTo(w, macroLayout.height);
      ctx.stroke();

      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(`FICSITFLOW · ${activeFactory.name}`, 18, macroLayout.height + 27);

      if (solveResult && footprint) {
        const meta = `${solveResult.totalMachines} Machines · ${
          solveResult.netPowerMW >= 0 ? '+' : ''
        }${solveResult.netPowerMW.toFixed(0)} MW · ${footprint.singleFloorWidthFoundations}x${
          footprint.singleFloorLengthFoundations
        } Foundations (${footprint.totalFoundations}F) · Belt Mk.${profile.maxBeltMk} · Pipe Mk.${
          profile.maxPipeMk
        }`;
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(meta, w - 18, macroLayout.height + 27);
      }

      URL.revokeObjectURL(url);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${activeFactory.name.replace(/[^a-z0-9]+/gi, '_')}_2x.png`;
        a.click();
        URL.revokeObjectURL(pngUrl);
      }, 'image/png');
    };
    img.src = url;
  };

  const handleToggleStepKeys = (keys: string[], checked: boolean) => {
    updateActiveFactory((f) => {
      const next = { ...f.builtChecklist };
      for (const k of keys) next[k] = checked;
      return { ...f, builtChecklist: next };
    });
  };

  const handleFocusNode = (recipeId: string) => {
    if (!expandedNodeIds.includes(recipeId)) {
      toggleNodeExpanded(recipeId);
    }
  };

  const isVisibleByLayer = (form: 'solid' | 'liquid' | 'gas'): boolean => {
    if (layerFilter === 'all') return true;
    if (layerFilter === 'solids') return form === 'solid';
    if (layerFilter === 'fluids') return form !== 'solid';
    return false;
  };

  const nodeMap = useMemo(() => {
    const m = new Map<string, SolvedNode>();
    for (const n of solveResult?.nodes ?? []) m.set(n.recipeId, n);
    return m;
  }, [solveResult]);

  // Compute continuous port-to-port cross-section belts/pipes with explicit corridor DIV/UNI!
  const crossSectionRouting = useMemo(
    () => routeCrossSectionBelts(macroLayout, manifolds, profile, GAME_DATA),
    [macroLayout, manifolds, profile]
  );

  if (!solveResult || solveResult.status !== 'optimal' || solveResult.nodes.length === 0) {
    return (
      <div className="flex-1 blueprint-grid flex items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-3">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="text-lg font-semibold text-slate-200">
            {isPt ? 'Nenhuma produção ativa ainda' : 'No active production chain yet'}
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isPt
              ? 'Adicione uma meta de item, usina de energia ou use o modo Maximizar na barra lateral (ou pressione Ctrl+K) para gerar o diagrama inteligente.'
              : 'Add an item target, power plant, or Maximize goal in the sidebar (or press Ctrl+K) to generate your smart manifold diagram.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex overflow-hidden relative">
      <div
        ref={containerRef}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className={`flex-1 relative overflow-hidden blueprint-grid select-none touch-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Non-overlapping Floating Top Bar (Left Controls + Right Zoom/Export) */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 bg-[#0e1520]/95 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl">
          <span className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
            <Layers className="w-3.5 h-3.5" />
            <span>2D</span>
          </span>
          <button
            onClick={() => setCanvasMode('3d')}
            title={isPt ? 'Abrir visualizador 3D interativo da fábrica' : 'Switch to interactive 3D factory visualizer'}
            className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono font-bold bg-sky-500/15 hover:bg-sky-500/30 text-sky-200 border border-sky-400/45 cursor-pointer transition-colors"
          >
            <Box className="w-3.5 h-3.5 text-sky-300" />
            <span>3D</span>
          </button>

          <div className="h-4 w-px bg-slate-700 mx-0.5" />

          {(
            [
              { id: 'all', label: isPt ? 'Tudo' : 'All', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'solids', label: isPt ? 'Sólidos' : 'Solids', icon: <Package className="w-3.5 h-3.5" /> },
              { id: 'fluids', label: isPt ? 'Fluidos' : 'Fluids', icon: <Droplets className="w-3.5 h-3.5" /> },
              { id: 'power', label: isPt ? 'Energia' : 'Power', icon: <Zap className="w-3.5 h-3.5" /> },
            ] as { id: LayerFilter; label: string; icon: React.ReactNode }[]
          ).map((lf) => (
            <button
              key={lf.id}
              onClick={() => setLayerFilter(lf.id)}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                layerFilter === lf.id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-transparent'
              }`}
            >
              {lf.icon}
              <span>{lf.label}</span>
            </button>
          ))}

          <div className="h-4 w-px bg-slate-700 mx-0.5" />

          {/* Manifold vs Load Balancer Toggle */}
          <button
            onClick={() =>
              updateActiveFactory((f) => ({
                ...f,
                manifoldStyle: f.manifoldStyle === 'manifold' ? 'balancer' : 'manifold',
              }))
            }
            title={
              isPt
                ? 'Alternar entre Manifold em linha vs. Load Balancer (árvore balanceada)'
                : 'Toggle Manifold vs. Load Balancer splitter tree'
            }
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-medium cursor-pointer transition-colors ${
              activeFactory.manifoldStyle === 'balancer'
                ? 'bg-purple-500/20 text-purple-200 border border-purple-500/40'
                : 'text-slate-300 hover:bg-slate-800 border border-transparent'
            }`}
          >
            <GitFork className="w-3.5 h-3.5 text-purple-400" />
            <span>{activeFactory.manifoldStyle === 'balancer' ? 'Balancer' : 'Manifold'}</span>
          </button>

          <button
            onClick={() => setExpandedNodeIds(solveResult.nodes.map((n) => n.recipeId))}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
            <span>{isPt ? 'Expandir' : 'Expand'}</span>
          </button>

          <button
            onClick={() => setExpandedNodeIds([])}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5 text-sky-400" />
            <span>Macro</span>
          </button>

          <button
            onClick={() => setFlowDirection(flowDirection === 'RIGHT' ? 'DOWN' : 'RIGHT')}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            {flowDirection === 'RIGHT' ? (
              <ArrowRight className="w-3.5 h-3.5" />
            ) : (
              <ArrowDown className="w-3.5 h-3.5" />
            )}
            <span className="font-mono">{flowDirection === 'RIGHT' ? 'L→R' : 'T→B'}</span>
          </button>

          <div className="h-4 w-px bg-slate-700 mx-0.5" />

          <button
            onClick={() => setChecklistMode(!checklistMode)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              checklistMode
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-300 hover:bg-slate-800 border border-transparent'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Checklist</span>
          </button>

          <button
            onClick={() => setBuildDrawerOpen(!buildDrawerOpen)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              buildDrawerOpen
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-300 hover:bg-slate-800 border border-transparent'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 text-emerald-400" />
            <span>{isPt ? 'Passo a Passo' : 'Build Guide'}</span>
          </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1 bg-[#0e1520]/95 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl">
            <button
              onClick={() => setTransform((p) => ({ ...p, scale: Math.min(2.4, p.scale * 1.18) }))}
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 cursor-pointer"
              title="Zoom +"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-slate-400 px-1 min-w-[40px] text-center">
              {Math.round(transform.scale * 100)}%
            </span>
            <button
              onClick={() => setTransform((p) => ({ ...p, scale: Math.max(0.08, p.scale * 0.85) }))}
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 cursor-pointer"
              title="Zoom -"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={fitToView}
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 cursor-pointer"
              title={isPt ? 'Centralizar' : 'Fit to view'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <div className="h-4 w-px bg-slate-700 mx-0.5" />
            <button
              onClick={handleExportSvg}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              title={isPt ? 'Exportar SVG vetorial' : 'Export vector SVG'}
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>SVG</span>
            </button>
            <button
              onClick={handleExportPng}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
              title={isPt ? 'Exportar imagem PNG 2x de alta resolução com resumo' : 'Export 2x Hi-Res PNG with summary'}
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              <span>PNG</span>
            </button>
            <button
              onClick={handleExportAllBlueprintsZip}
              disabled={exportingAllZip}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 cursor-pointer disabled:opacity-50"
              title={
                isPt
                  ? 'Baixar TODOS os blocos desta fábrica numerados em um único pacote .zip (.sbp + .sbpcfg)'
                  : 'Download ALL factory blocks as numbered .sbp + .sbpcfg modules in one ZIP'
              }
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>{exportingAllZip ? '...' : '.sbp ZIP'}</span>
            </button>
          </div>
        </div>

        {/* Legend Pill (Bottom-Left) */}
        <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0e1520]/95 border border-slate-800 text-[10px] font-mono text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-1 rounded-full bg-amber-400 inline-block" />
            {isPt ? 'Esteira ▶' : 'Belt ▶'}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-1 border-t-2 border-dashed border-sky-400 inline-block" />
            {isPt ? 'Cano ▶' : 'Pipe ▶'}
          </span>
          <span className="flex items-center gap-1">
            <span className="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400 text-amber-300 font-bold text-[9px]">
              DIV
            </span>
            {isPt ? 'Divisor' : 'Splitter'}
          </span>
          <span className="flex items-center gap-1">
            <span className="px-1 py-0.2 rounded bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-bold text-[9px]">
              UNI
            </span>
            {isPt ? 'Unificador' : 'Merger'}
          </span>
          <span className="flex items-center gap-1">
            <span className="px-1 py-0.2 rounded bg-purple-500/20 border border-purple-400 text-purple-300 font-bold text-[9px]">
              BAL
            </span>
            Load Balancer
          </span>
          <span className="flex items-center gap-1">
            <span className="px-1 py-0.2 rounded-full bg-sky-500/20 border border-sky-400 text-sky-300 font-bold text-[9px]">
              DIV
            </span>
            {isPt ? 'Divisor Cano' : 'Pipe Split'}
          </span>
          <span className="flex items-center gap-1">
            <span className="px-1 py-0.2 rounded-full bg-cyan-500/20 border border-cyan-300 text-cyan-200 font-bold text-[9px]">
              UNI
            </span>
            {isPt ? 'Junção Cano' : 'Pipe Merge'}
          </span>
        </div>

        {/* Main Interactive SVG Canvas */}
        <svg ref={svgRef} className="w-full h-full">
          <defs>
            <marker
              id="arrow-solid"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94a3b8" />
            </marker>
            <marker
              id="arrow-fluid"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#38bdf8" />
            </marker>
            <marker
              id="arrow-highlight"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f59e0b" />
            </marker>
          </defs>

          <g
            id="canvas-transform-group"
            transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`}
          >
            {/* LAYER 1 (BACK): Dashed Section Organizer Frames for Expanded Sections */}
            {macroLayout.nodes.map((n) => {
              if (n.kind !== 'machine' || !n.expanded) return null;
              const solvedNode = nodeMap.get(n.id);
              const mf = solvedNode ? manifolds[solvedNode.recipeId] : undefined;
              if (!solvedNode || !mf) return null;

              const recipe = GAME_DATA.recipes[solvedNode.recipeId];
              const machine = GAME_DATA.machines[solvedNode.machineId];
              const extItem = solvedNode.extractedItemId
                ? GAME_DATA.items[solvedNode.extractedItemId]
                : undefined;
              const primaryOut = solvedNode.outputs[0];
              const primaryOutItem = primaryOut ? GAME_DATA.items[primaryOut.itemId] : extItem;
              const blockFp = footprint?.blocks[solvedNode.recipeId];
              const meta = getMachineVisualMeta(solvedNode.machineId, isPt);
              const powerLabel = solvedNode.isPowerNode
                ? `+${Math.round(solvedNode.powerProductionMW)} MW`
                : `-${solvedNode.powerConsumptionMW.toFixed(1)} MW`;
              const recipeLabel = solvedNode.isExtractorNode
                ? t(extItem?.name, locale)
                : `${t(recipe?.name, locale)}${recipe?.isAlternate ? ' ★' : ''}`;
              const outputSummary = solvedNode.isPowerNode
                ? `+${Math.round(solvedNode.powerProductionMW)} MW`
                : primaryOut
                ? `${formatRate(primaryOut.ratePerMin)}${
                    primaryOutItem?.form === 'solid' ? '/m' : ' m³/m'
                  }`
                : '';

              return (
                <g key={`frame-${n.id}`} transform={`translate(${n.x}, ${n.y})`}>
                  {/* Lightweight translucent dashed organizer frame color-coded by machine type! */}
                  <rect
                    width={mf.totalWidth}
                    height={mf.totalHeight}
                    rx={14}
                    fill="rgba(14, 21, 32, 0.48)"
                    stroke={meta.accent}
                    strokeOpacity={0.5}
                    strokeWidth={1.45}
                    strokeDasharray="7 5"
                  />
                  {/* Crisp 2-line section title header bar */}
                  <path
                    d={`M 14 0 H ${mf.totalWidth - 14} A 14 14 0 0 1 ${mf.totalWidth} 14 V ${mf.headerHeight} H 0 V 14 A 14 14 0 0 1 14 0 Z`}
                    fill="rgba(18, 27, 41, 0.94)"
                  />
                  {/* Left machine category color accent stripe */}
                  <path
                    d={`M 4 0 H 6 V ${mf.headerHeight} H 0 V 14 A 14 14 0 0 1 4 0 Z`}
                    fill={meta.accent}
                  />
                  <line
                    x1={0}
                    y1={mf.headerHeight}
                    x2={mf.totalWidth}
                    y2={mf.headerHeight}
                    stroke={meta.accent}
                    strokeOpacity={0.3}
                    strokeWidth={1}
                  />

                  <foreignObject x={0} y={0} width={mf.totalWidth} height={mf.headerHeight}>
                    <div className="w-full h-full pl-3.5 pr-2.5 py-1.5 flex flex-col justify-between">
                      {/* Row 1: Unmistakable Machine Type Pill + FULL Output/Recipe Name + Controls */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="px-2 py-0.5 rounded font-mono text-[11px] font-extrabold shrink-0 border"
                            style={{
                              color: meta.accent,
                              backgroundColor: meta.bg,
                              borderColor: `${meta.accent}66`,
                            }}
                          >
                            {solvedNode.machineCount}× {meta.shortName}
                          </span>
                          <span className="text-slate-500 text-xs shrink-0">→</span>
                          {primaryOutItem && (
                            <ItemIcon itemId={primaryOutItem.id} size={16} className="shrink-0" />
                          )}
                          <span
                            className="font-bold text-[13px] text-white truncate"
                            title={recipeLabel}
                          >
                            {recipeLabel}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {profile.allowOverclock && !solvedNode.machineInstances && (
                            <select
                              value={activeFactory.clockOverrides[solvedNode.recipeId] ?? 100}
                              onChange={(e) =>
                                setNodeClockOverride(solvedNode.recipeId, Number(e.target.value))
                              }
                              title={isPt ? 'Overclock desta seção (Power Shards)' : 'Section Overclock (Power Shards)'}
                              className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] font-mono text-sky-300 cursor-pointer focus:outline-none"
                            >
                              {[100, 125, 150, 200, 250]
                                .filter((c) => c <= profile.maxClockPercent)
                                .map((c) => (
                                  <option key={c} value={c}>
                                    {c}%{c > 100 ? ` ⚡${c <= 150 ? 1 : c <= 200 ? 2 : 3}` : ''}
                                  </option>
                                ))}
                            </select>
                          )}

                          {profile.allowSomersloops &&
                            !solvedNode.isPowerNode &&
                            !solvedNode.isExtractorNode &&
                            (machine?.somersloopSlots ?? 0) > 0 && (
                              <select
                                value={activeFactory.somersloopOverrides[solvedNode.recipeId] ?? 0}
                                onChange={(e) =>
                                  setNodeSomersloopOverride(
                                    solvedNode.recipeId,
                                    Number(e.target.value)
                                  )
                                }
                                title={isPt ? 'Somersloops por máquina (amplifica saída até 2×)' : 'Somersloops per machine (up to 2x output)'}
                                className="bg-purple-950/70 border border-purple-500/50 rounded px-1 py-0.5 text-[10px] font-mono text-purple-200 cursor-pointer focus:outline-none"
                              >
                                {Array.from(
                                  { length: (machine?.somersloopSlots ?? 0) + 1 },
                                  (_, idx) => (
                                    <option key={idx} value={idx}>
                                      🌀 {idx}/{machine?.somersloopSlots}
                                    </option>
                                  )
                                )}
                              </select>
                            )}

                          {!solvedNode.isExtractorNode && !solvedNode.isPowerNode && (
                            <button
                              onClick={() => setSwapRecipeNode(solvedNode)}
                              title={
                                isPt
                                  ? 'Trocar receita deste item (padrão ou alternativas ★) direto aqui!'
                                  : 'Swap recipe for this item (default or alternates ★) inline!'
                              }
                              className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-[10px] font-mono text-amber-200 flex items-center gap-0.5 cursor-pointer"
                            >
                              <ArrowLeftRight className="w-2.5 h-2.5" />
                            </button>
                          )}

                          <button
                            onClick={() => setPreviewBpNode(solvedNode)}
                            title={
                              isPt
                                ? 'Visualizar planta no Blueprint Designer e baixar .sbp'
                                : 'Preview in Blueprint Designer and export .sbp'
                            }
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/30 border border-sky-500/40 text-[10px] font-mono text-sky-200 flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-2.5 h-2.5" />
                            .sbp
                          </button>

                          <button
                            onClick={() => toggleNodeExpanded(solvedNode.recipeId)}
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          >
                            <Minimize2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Clean Telemetry Strip (Output rate, Power, Footprint, Shards & Somersloops!) */}
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {outputSummary && (
                            <span className="text-emerald-300 font-semibold">
                              {isPt ? 'Saída:' : 'Out:'} {outputSummary}
                            </span>
                          )}
                          <span
                            className={
                              solvedNode.isPowerNode
                                ? 'text-emerald-400 font-semibold'
                                : 'text-amber-300/90'
                            }
                          >
                            {powerLabel}
                          </span>
                          {blockFp && (
                            <span className="inline-flex items-center gap-1 text-slate-300">
                              <Box className="w-2.5 h-2.5 text-sky-400" />
                              {blockFp.widthFoundations}×{blockFp.lengthFoundations}F
                            </span>
                          )}
                          <span>
                            {mf.style === 'balancer' ? '⚖ 0s' : `⏱ ${formatWarmUp(mf.warmUpSeconds)}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {solvedNode.powerShardsNeeded > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 font-bold">
                              ⚡ {solvedNode.powerShardsNeeded} Shards
                            </span>
                          )}
                          {solvedNode.totalSomersloops > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-purple-500/20 border border-purple-500/50 text-purple-200 font-bold">
                              🌀 {solvedNode.totalSomersloops} Loops (
                              {Math.round(
                                (1 +
                                  solvedNode.somersloopsPerMachine /
                                    Math.max(1, machine?.somersloopSlots ?? 1)) *
                                  100
                              )}
                              %)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </foreignObject>

                  {/* Subtle Row labels inside organizer frame */}
                  {mf.rowSummaries.length > 1 &&
                    mf.rowSummaries.map((rs) => {
                      const firstM = mf.machines.find((m) => m.rowIndex === rs.rowIndex);
                      if (!firstM) return null;
                      return (
                        <text
                          key={`row-lbl-${rs.rowIndex}`}
                          x={mf.totalWidth - 12}
                          y={firstM.y - 6}
                          textAnchor="end"
                          fill="#475569"
                          fontSize={9}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {isPt ? `Fileira ${rs.rowIndex + 1}` : `Row ${rs.rowIndex + 1}`} (
                          {rs.machineCount}×)
                        </text>
                      );
                    })}
                </g>
              );
            })}

            {/* LAYER 2 (MIDDLE): Continuous Cross-Section Conveyor Belts & Pipes (Port-to-Port!) */}
            {(() => {
              const verticalCrossSegs = crossSectionRouting.segments.filter(
                (s) => Math.abs(s.x1 - s.x2) < 1
              );
              const orderedCrossSegs = [...crossSectionRouting.segments].sort((a, b) => {
                const aH = Math.abs(a.y1 - a.y2) < 1 ? 1 : 0;
                const bH = Math.abs(b.y1 - b.y2) < 1 ? 1 : 0;
                return aH - bH;
              });

              return orderedCrossSegs.map((seg) => {
                const visible = isVisibleByLayer(seg.form);
                const it = GAME_DATA.items[seg.itemId];
                const isFluid = seg.form !== 'solid';
                const segLanes =
                  seg.sourceLanes && seg.sourceLanes.length > 0
                    ? seg.sourceLanes
                    : [seg.laneNumber];
                const matchesLane =
                  hoveredLaneKey !== null &&
                  segLanes.some((ln) => `${seg.itemId}:${ln}` === hoveredLaneKey);
                const isHi =
                  matchesLane || (hoveredLaneKey === null && highlightedItemId === seg.itemId);
                const isDimmed =
                  !visible ||
                  (hoveredLaneKey !== null && !matchesLane) ||
                  (hoveredLaneKey === null &&
                    highlightedItemId !== null &&
                    highlightedItemId !== seg.itemId);

                const strokeCol = isHi
                  ? '#fef08a'
                  : getLaneStrokeColor(
                      isFluid,
                      seg.laneNumber,
                      it?.color || '#34d399',
                      seg.itemId,
                      seg.utilization
                    );

                const isHorizontal = Math.abs(seg.y1 - seg.y2) < 1;
                const crossingXs: number[] = [];
                if (isHorizontal) {
                  for (const vs of verticalCrossSegs) {
                    const vMinY = Math.min(vs.y1, vs.y2);
                    const vMaxY = Math.max(vs.y1, vs.y2);
                    const sameLine =
                      vs.itemId === seg.itemId && vs.laneNumber === seg.laneNumber;
                    if (!sameLine && seg.y1 > vMinY + 4 && seg.y1 < vMaxY - 4) {
                      crossingXs.push(vs.x1);
                    }
                  }
                }

                const pathD = buildSegmentPathWithJumps(
                  seg.x1,
                  seg.y1,
                  seg.x2,
                  seg.y2,
                  crossingXs
                );

                const dx = seg.x2 - seg.x1;
                const dy = seg.y2 - seg.y1;
                const segLen = Math.hypot(dx, dy);
                const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                const midX = (seg.x1 + seg.x2) / 2;
                const midY = (seg.y1 + seg.y2) / 2;
                const laneKey = `${seg.itemId}:${seg.laneNumber}`;
                const badgeText = `${isFluid ? `P${seg.mk}` : `M${seg.mk}`}·${formatRate(
                  seg.ratePerMin
                )}▶`;
                const pillW = Math.max(58, badgeText.length * 6 + 12);

                return (
                  <g
                    key={seg.id}
                    opacity={isDimmed ? 0.12 : 1}
                    onMouseEnter={() => {
                      setHoveredLaneKey(laneKey);
                      setHighlightedItemId(seg.itemId);
                    }}
                    onMouseLeave={() => {
                      setHoveredLaneKey(null);
                      setHighlightedItemId(null);
                    }}
                    className="cursor-pointer transition-opacity duration-100"
                  >
                    <title>
                      {`${t(it?.name, locale)} — ${formatRate(seg.ratePerMin)}${
                        isFluid ? ' m³/min' : '/min'
                      } (${isFluid ? `Cano Mk.${seg.mk}` : `Esteira Mk.${seg.mk}`})`}
                    </title>
                    <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                    {/* Dark halo casing so arc-jumps & crossings stay razor-sharp */}
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#090d12"
                      strokeWidth={isFluid ? 9 : 7.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {isFluid && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#082032"
                        strokeWidth={5.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <path
                      d={pathD}
                      fill="none"
                      stroke={strokeCol}
                      strokeWidth={isHi ? 4 : isFluid ? 2.7 : 2.9}
                      strokeDasharray={isFluid ? '7 4' : undefined}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Flow direction chevron on long segments without a badge */}
                    {!seg.showBadge && segLen >= 48 && (
                      <polygon
                        points="-4,-3.2 4.5,0 -4,3.2"
                        fill={strokeCol}
                        stroke="#0b1118"
                        strokeWidth={0.7}
                        transform={`translate(${midX}, ${midY}) rotate(${angleDeg})`}
                      />
                    )}

                    {/* Clean Mk & Rate flow badge right on the continuous belt */}
                    {seg.showBadge && (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-pillW / 2}
                          y={-9}
                          width={pillW}
                          height={18}
                          rx={isFluid ? 9 : 4}
                          fill="#0b1118"
                          stroke={isHi ? '#fef08a' : strokeCol}
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#f1f5f9"
                          fontSize={8.5}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={700}
                        >
                          {badgeText}
                        </text>
                      </g>
                    )}
                  </g>
                );
              });
            })()}

            {/* Corridor DIV / UNI Junction Badges (Splitters & Mergers between sections!) */}
            {crossSectionRouting.junctions.map((j) => {
              const visible = isVisibleByLayer(j.form);
              const it = GAME_DATA.items[j.itemId];
              const isFluid = j.form !== 'solid';
              const isMerger = j.kind === 'merger' || j.kind === 'pipe-merger';
              const isPipe = j.kind === 'pipe-splitter' || j.kind === 'pipe-merger';
              const matchesLane =
                hoveredLaneKey !== null &&
                j.laneNumbers.some((ln) => `${j.itemId}:${ln}` === hoveredLaneKey);
              const isHi =
                matchesLane || (hoveredLaneKey === null && highlightedItemId === j.itemId);
              const dimmed =
                !visible ||
                (hoveredLaneKey !== null && !matchesLane) ||
                (hoveredLaneKey === null &&
                  highlightedItemId !== null &&
                  highlightedItemId !== j.itemId);

              const jColors = j.laneNumbers.map((ln) =>
                getLaneStrokeColor(isFluid, ln, it?.color || '#38bdf8', j.itemId)
              );
              const primaryCol = jColors[0] ?? (isFluid ? '#38bdf8' : '#f59e0b');
              const secondaryCol = jColors.length > 1 ? jColors[1] : null;
              const isDual = Boolean(primaryCol && secondaryCol);
              const shortCode = isMerger ? (isPt ? 'UNI' : 'MRG') : isPt ? 'DIV' : 'SPL';
              const badgeW = isDual ? 38 : 32;
              const badgeH = isDual ? 20 : 18;
              const rx = isPipe ? badgeH / 2 : 4;
              const clipId = `clip-x-${j.id}`;

              return (
                <g
                  key={j.id}
                  transform={`translate(${j.x}, ${j.y})`}
                  opacity={dimmed ? 0.14 : 1}
                  onMouseEnter={() => setHighlightedItemId(j.itemId)}
                  onMouseLeave={() => setHighlightedItemId(null)}
                  className="cursor-pointer"
                >
                  <title>
                    {isMerger
                      ? `${isPt ? 'UNIFICADOR' : 'MERGER'} — ${t(it?.name, locale)}: ${j.inRate} + ${j.branchRate} → ${j.outRate}${isFluid ? ' m³/min' : '/min'}`
                      : `${isPt ? 'DIVISOR' : 'SPLITTER'} — ${t(it?.name, locale)}: ${j.inRate} → ${j.branchRate} + ${j.outRate}${isFluid ? ' m³/min' : '/min'}`}
                  </title>
                  {isDual && (
                    <defs>
                      <clipPath id={clipId}>
                        <rect
                          x={-badgeW / 2}
                          y={-badgeH / 2}
                          width={badgeW}
                          height={badgeH}
                          rx={rx}
                        />
                      </clipPath>
                    </defs>
                  )}
                  <rect
                    x={-badgeW / 2}
                    y={-badgeH / 2}
                    width={badgeW}
                    height={badgeH}
                    rx={rx}
                    fill={isPipe ? '#0a1f30' : '#141a24'}
                    stroke={isHi ? '#fef08a' : isDual ? '#ffffff' : primaryCol}
                    strokeWidth={1.8}
                  />
                  {isDual && secondaryCol && (
                    <g clipPath={`url(#${clipId})`}>
                      <rect
                        x={-badgeW / 2}
                        y={-badgeH / 2}
                        width={6}
                        height={badgeH}
                        fill={primaryCol}
                      />
                      <rect
                        x={badgeW / 2 - 6}
                        y={-badgeH / 2}
                        width={6}
                        height={badgeH}
                        fill={secondaryCol}
                      />
                      <rect
                        x={-badgeW / 2}
                        y={-badgeH / 2}
                        width={badgeW}
                        height={3}
                        fill={primaryCol}
                      />
                      <rect
                        x={-badgeW / 2}
                        y={badgeH / 2 - 3}
                        width={badgeW}
                        height={3}
                        fill={secondaryCol}
                      />
                    </g>
                  )}
                  {!isDual && (
                    <rect
                      x={-badgeW / 2 + 1}
                      y={-badgeH / 2 + 2}
                      width={3}
                      height={badgeH - 4}
                      rx={1.5}
                      fill={primaryCol}
                    />
                  )}
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#ffffff"
                    fontSize={7.8}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={800}
                  >
                    {shortCode}
                  </text>
                </g>
              );
            })}

            {/* LAYER 3 (FRONT): Internal Section Belts/Junctions/Machines + Collapsed & Terminal Cards */}
            {macroLayout.nodes.map((n) => {
              if (n.kind !== 'machine') {
                const item = n.itemId ? GAME_DATA.items[n.itemId] : undefined;
                const isRaw = n.kind === 'raw' || n.kind === 'ext';
                const isByprod = n.kind === 'byproduct';
                const isHighlighted = highlightedItemId === n.itemId;
                const dimmed = highlightedItemId !== null && highlightedItemId !== n.itemId;

                const rate = isRaw
                  ? solveResult.rawResources.find((r) => r.itemId === n.itemId)?.ratePerMin ??
                    activeFactory.externalInputs.find((e) => e.itemId === n.itemId)?.ratePerMin ??
                    0
                  : isByprod
                  ? solveResult.byproducts.find((b) => b.itemId === n.itemId)?.ratePerMin ?? 0
                  : solveResult.finalOutputs.find((o) => o.itemId === n.itemId)?.ratePerMin ?? 0;

                const isLiquidByprod = isByprod && item?.form !== 'solid';
                const borderCol = isHighlighted
                  ? '#f59e0b'
                  : n.kind === 'ext'
                  ? '#10b981'
                  : isRaw
                  ? '#38bdf8'
                  : isLiquidByprod
                  ? '#f43f5e'
                  : isByprod
                  ? '#a855f7'
                  : '#f59e0b';

                const fullItemName = t(item?.name, locale);
                const shortItemName =
                  fullItemName.length > 26 ? `${fullItemName.slice(0, 25)}…` : fullItemName;

                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x}, ${n.y})`}
                    opacity={dimmed ? 0.25 : 1}
                    onMouseEnter={() => n.itemId && setHighlightedItemId(n.itemId)}
                    onMouseLeave={() => setHighlightedItemId(null)}
                    className="cursor-pointer transition-opacity"
                  >
                    <title>
                      {fullItemName} ({formatRate(rate)} {item?.form === 'solid' ? '/min' : 'm³/min'})
                    </title>
                    <rect
                      width={n.width}
                      height={n.height}
                      rx={10}
                      fill={isLiquidByprod ? '#1c0f16' : '#0f1722'}
                      stroke={borderCol}
                      strokeWidth={isHighlighted ? 2 : isLiquidByprod ? 1.8 : 1.3}
                    />
                    <rect width={5} height={n.height} rx={2} fill={borderCol} />
                    {n.itemId && <ItemGlyph itemId={n.itemId} x={14} y={25} size={22} />}
                    <text
                      x={42}
                      y={20}
                      fill={isLiquidByprod ? '#fda4af' : '#94a3b8'}
                      fontSize={9}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={700}
                    >
                      {n.kind === 'ext'
                        ? isPt
                          ? 'IMPORTADO'
                          : 'IMPORTED'
                        : isRaw
                        ? isPt
                          ? 'EXTRAÇÃO BRUTA'
                          : 'RAW EXTRACTION'
                        : isLiquidByprod
                        ? isPt
                          ? '⚠ LÍQUIDO PARADO (TRAVA!)'
                          : '⚠ FLUID DEADLOCK!'
                        : isByprod
                        ? isPt
                          ? 'SUBPRODUTO → SINK'
                          : 'BYPRODUCT → SINK'
                        : isPt
                        ? 'PRODUTO FINAL'
                        : 'FINAL OUTPUT'}
                    </text>
                    <text x={42} y={39} fill="#f8fafc" fontSize={11.5} fontWeight={600}>
                      {shortItemName}
                    </text>
                    <text
                      x={42}
                      y={57}
                      fill={borderCol}
                      fontSize={11}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={700}
                    >
                      {formatRate(rate)} {item?.form === 'solid' ? '/min' : 'm³/min'}
                    </text>
                  </g>
                );
              }

              const solvedNode = nodeMap.get(n.id);
              if (!solvedNode) return null;
              const recipe = GAME_DATA.recipes[solvedNode.recipeId];
              const extItem = solvedNode.extractedItemId
                ? GAME_DATA.items[solvedNode.extractedItemId]
                : undefined;
              const primaryOut = solvedNode.outputs[0];
              const primaryOutItem = primaryOut ? GAME_DATA.items[primaryOut.itemId] : extItem;
              const mf = manifolds[solvedNode.recipeId];
              const blockFp = footprint?.blocks[solvedNode.recipeId];
              const meta = getMachineVisualMeta(solvedNode.machineId, isPt);
              const powerLabel = solvedNode.isPowerNode
                ? `+${Math.round(solvedNode.powerProductionMW)} MW`
                : `-${solvedNode.powerConsumptionMW.toFixed(1)} MW`;
              const displaySubtitle = solvedNode.isExtractorNode
                ? t(extItem?.name, locale)
                : `${t(recipe?.name, locale)}${recipe?.isAlternate ? ' ★' : ''}`;
              const outRateLabel = solvedNode.isPowerNode
                ? `+${Math.round(solvedNode.powerProductionMW)} MW`
                : primaryOut
                ? `${formatRate(primaryOut.ratePerMin)}${
                    primaryOutItem?.form === 'solid' ? '/m' : ' m³/m'
                  }`
                : '';

              if (!n.expanded || !mf) {
                return (
                  <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
                    <rect
                      width={n.width}
                      height={n.height}
                      rx={12}
                      fill="#111926"
                      stroke={meta.accent}
                      strokeOpacity={0.75}
                      strokeWidth={1.6}
                    />
                    <path
                      d={`M 12 0 H ${n.width - 12} A 12 12 0 0 1 ${n.width} 12 V 36 H 0 V 12 A 12 12 0 0 1 12 0 Z`}
                      fill="#162133"
                    />
                    <rect x={0} y={10} width={4} height={n.height - 20} rx={2} fill={meta.accent} />
                    <MachineGlyph machineId={solvedNode.machineId} x={12} y={7} size={22} />
                    <text
                      x={40}
                      y={22}
                      fill={meta.accent}
                      fontSize={11.5}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={800}
                    >
                      {solvedNode.machineCount}× {meta.shortName}
                    </text>
                    {outRateLabel && (
                      <text
                        x={n.width - 10}
                        y={22}
                        textAnchor="end"
                        fill="#34d399"
                        fontSize={10.5}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={700}
                      >
                        {outRateLabel}
                      </text>
                    )}

                    {primaryOutItem && <ItemGlyph itemId={primaryOutItem.id} x={14} y={44} size={18} />}
                    <text
                      x={primaryOutItem ? 38 : 14}
                      y={58}
                      fill="#f8fafc"
                      fontSize={12.5}
                      fontWeight={700}
                    >
                      {displaySubtitle.slice(0, 26)}
                    </text>

                    <text
                      x={14}
                      y={81}
                      fill={solvedNode.isPowerNode ? '#34d399' : '#94a3b8'}
                      fontSize={10}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {powerLabel} ·{' '}
                      {blockFp ? `${blockFp.widthFoundations}×${blockFp.lengthFoundations}F` : ''}
                    </text>
                    <text
                      x={14}
                      y={102}
                      fill="#64748b"
                      fontSize={9.5}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      [{mf?.rowsPerGroup.join('+')}] · {solvedNode.machineClocks[0]}%
                      {solvedNode.powerShardsNeeded > 0 ? ` · ⚡${solvedNode.powerShardsNeeded}` : ''}
                      {solvedNode.totalSomersloops > 0 ? ` · 🌀${solvedNode.totalSomersloops}` : ''}
                    </text>

                    <foreignObject x={n.width - 104} y={n.height - 34} width={94} height={24}>
                      <button
                        onClick={() => toggleNodeExpanded(solvedNode.recipeId)}
                        className="w-full h-full rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-[10px] font-mono font-semibold text-amber-200 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Maximize2 className="w-2.5 h-2.5" />
                        {activeFactory.manifoldStyle === 'balancer' ? 'Balancer' : 'Manifold'}
                      </button>
                    </foreignObject>
                  </g>
                );
              }

              // EXPANDED SMART MANIFOLD / BALANCER INTERNALS (organizer frame is already rendered in Layer 1 behind all belts!)
              const laneCountByItem = new Map<string, number>();
              for (const p of mf.inputPorts) {
                laneCountByItem.set(p.itemId, (laneCountByItem.get(p.itemId) ?? 0) + 1);
              }

              return (
                <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
                  {/* Manifold / Balancer Segments with Per-Line Colors, Arc-Jump Bridges & Flow Chevrons */}
                  {(() => {
                    // Collect all vertical spine segments so horizontal lines draw clean arc-jump bridges over them!
                    const verticalSpines = mf.segments.filter(
                      (s) =>
                        Math.abs(s.x1 - s.x2) < 1 &&
                        (s.channelType === 'input-spine' || s.channelType === 'output-spine')
                    );

                    // Draw vertical segments first, then horizontal segments with arc-jumps on top!
                    const orderedSegs = [...mf.segments].sort((a, b) => {
                      const aHoriz = Math.abs(a.y1 - a.y2) < 1 ? 1 : 0;
                      const bHoriz = Math.abs(b.y1 - b.y2) < 1 ? 1 : 0;
                      return aHoriz - bHoriz;
                    });

                    return orderedSegs.map((seg) => {
                      const visible = isVisibleByLayer(seg.form);
                      const it = GAME_DATA.items[seg.itemId];
                      const isFluid = seg.form !== 'solid';
                      const segSourceLanes =
                        seg.sourceLanes && seg.sourceLanes.length > 0
                          ? seg.sourceLanes
                          : seg.laneNumber !== undefined
                          ? [seg.laneNumber]
                          : [];
                      const matchesHoveredLane =
                        hoveredLaneKey !== null &&
                        segSourceLanes.some((ln) => `${seg.itemId}:${ln}` === hoveredLaneKey);
                      const isHi =
                        matchesHoveredLane ||
                        (hoveredLaneKey === null && highlightedItemId === seg.itemId);
                      const dimmed =
                        !visible ||
                        (hoveredLaneKey !== null && !matchesHoveredLane) ||
                        (hoveredLaneKey === null &&
                          highlightedItemId !== null &&
                          highlightedItemId !== seg.itemId);

                      const laneColors = segSourceLanes.map((ln) =>
                        getLaneStrokeColor(
                          isFluid,
                          ln,
                          it?.color || '#34d399',
                          seg.itemId,
                          seg.utilization
                        )
                      );
                      const strokeCol = isHi
                        ? '#fef08a'
                        : laneColors[0] ??
                          getLaneStrokeColor(
                            isFluid,
                            seg.laneNumber,
                            it?.color || '#34d399',
                            seg.itemId,
                            seg.utilization
                          );
                      const secondCol = laneColors.length > 1 ? laneColors[1] : null;

                      // Find vertical spine X positions that this horizontal segment crosses (from OTHER lines!)
                      const isHorizontal = Math.abs(seg.y1 - seg.y2) < 1;
                      const crossingXs: number[] = [];
                      if (isHorizontal) {
                        for (const vs of verticalSpines) {
                          const vMinY = Math.min(vs.y1, vs.y2);
                          const vMaxY = Math.max(vs.y1, vs.y2);
                          const sameLane =
                            vs.itemId === seg.itemId &&
                            vs.laneNumber !== undefined &&
                            vs.laneNumber === seg.laneNumber;
                          if (!sameLane && seg.y1 > vMinY + 3 && seg.y1 < vMaxY - 3) {
                            crossingXs.push(vs.x1);
                          }
                        }
                      }

                      const pathD = buildSegmentPathWithJumps(
                        seg.x1,
                        seg.y1,
                        seg.x2,
                        seg.y2,
                        crossingXs
                      );

                      const hasMultiInputSpine = mf.inputSpineLanes.some(
                        (l) => l.rowAllocations.length > 1
                      );
                      const maxSpineX =
                        hasMultiInputSpine && mf.inputSpineLanes.length > 0
                          ? mf.inputSpineLanes[mf.inputSpineLanes.length - 1].x
                          : 0;
                      const effectiveX1 =
                        seg.channelType === 'input-bus' &&
                        maxSpineX > 0 &&
                        seg.x1 <= maxSpineX + 46
                          ? maxSpineX + 58
                          : seg.x1;
                      const midX = (effectiveX1 + seg.x2) / 2;
                      const midY = (seg.y1 + seg.y2) / 2;
                      const segLen = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
                      const busLen = Math.hypot(seg.x2 - effectiveX1, seg.y2 - seg.y1);
                      const rowCount = mf.rowSummaries[seg.rowIndex]?.machineCount ?? 1;
                      // Avoid redundant pill on 1-machine direct border entry/exit (corridor already shows it!)
                      const isRedundantSingleExit =
                        seg.channelType === 'output-bus' &&
                        rowCount === 1 &&
                        Math.abs(seg.x2 - mf.totalWidth) < 1;
                      const isRedundantSingleEntry =
                        seg.channelType === 'input-bus' &&
                        rowCount === 1 &&
                        Math.abs(seg.x1) < 1;
                      const isHorizontalBus =
                        (seg.channelType === 'input-bus' ||
                          seg.channelType === 'output-bus' ||
                          seg.channelType === 'output-exit') &&
                        busLen >= 46 &&
                        !isRedundantSingleExit &&
                        !isRedundantSingleEntry;
                      const isVerticalSpineOverflow =
                        seg.channelType === 'input-spine' &&
                        Math.abs(seg.x2 - seg.x1) < 1 &&
                        segLen >= 70 &&
                        !seg.showMkBadge;

                      const dx = seg.x2 - seg.x1;
                      const dy = seg.y2 - seg.y1;
                      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                      const showArrow =
                        (seg.channelType === 'input-drop' && segLen >= 18) ||
                        (seg.channelType === 'output-drop' && segLen >= 18) ||
                        (seg.channelType === 'input-spine' && segLen >= 42 && !isHorizontal) ||
                        ((isRedundantSingleExit || isRedundantSingleEntry) && segLen >= 44);
                      const arrowX = seg.x1 + dx * 0.58;
                      const arrowY = seg.y1 + dy * 0.58;

                      const laneKey =
                        seg.laneNumber !== undefined ? `${seg.itemId}:${seg.laneNumber}` : null;
                      const busPillW = seg.showMkBadge ? (secondCol ? 68 : 60) : 40;
                      const busPillH = 18;
                      return (
                        <g
                          key={seg.id}
                          opacity={dimmed ? 0.12 : 1}
                          onMouseEnter={() => {
                            if (laneKey) setHoveredLaneKey(laneKey);
                            setHighlightedItemId(seg.itemId);
                          }}
                          onMouseLeave={() => {
                            setHoveredLaneKey(null);
                            setHighlightedItemId(null);
                          }}
                          className="cursor-pointer transition-opacity duration-100"
                        >
                          {/* Wider dark halo casing so crossings & bridges pop sharply */}
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#0b1119"
                            strokeWidth={isFluid ? 9 : 7.5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {isFluid && (
                            <path
                              d={pathD}
                              fill="none"
                              stroke="#082032"
                              strokeWidth={5.5}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                          <path
                            d={pathD}
                            fill="none"
                            stroke={strokeCol}
                            strokeWidth={isHi ? 4 : isFluid ? 2.7 : 2.9}
                            strokeDasharray={isFluid ? '7 4' : undefined}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {/* Dual-color secondary dashed overlay when a line carries 2 merged source lanes! */}
                          {secondCol && !isHi && (
                            <path
                              d={pathD}
                              fill="none"
                              stroke={secondCol}
                              strokeWidth={isFluid ? 2.7 : 2.9}
                              strokeDasharray={isFluid ? '3 8' : '6 6'}
                              strokeDashoffset={isFluid ? 4 : 6}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}

                          {/* Directional Flow Chevron */}
                          {showArrow && (
                            <polygon
                              points="-4,-3.2 4.5,0 -4,3.2"
                              fill={strokeCol}
                              stroke="#0b1118"
                              strokeWidth={0.7}
                              transform={`translate(${arrowX}, ${arrowY}) rotate(${angleDeg})`}
                            />
                          )}

                          {/* Overflow rate badge on vertical spine segments after a Splitter */}
                          {isVerticalSpineOverflow && (
                            <g transform={`translate(${seg.x1}, ${(seg.y1 + seg.y2) / 2})`}>
                              <rect
                                x={-16}
                                y={-8}
                                width={32}
                                height={16}
                                rx={4}
                                fill="#0b1118"
                                stroke={strokeCol}
                                strokeWidth={1}
                              />
                              <text
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill={strokeCol}
                                fontSize={8}
                                fontFamily="JetBrains Mono, monospace"
                                fontWeight={800}
                              >
                                {formatRate(seg.ratePerMin)}
                              </text>
                            </g>
                          )}

                          {/* Flow rate pill on horizontal bus (with dual-color stripes when fed by 2 merged lanes!) */}
                          {isHorizontalBus && (
                            <g transform={`translate(${midX}, ${midY})`}>
                              <rect
                                x={-busPillW / 2}
                                y={-busPillH / 2}
                                width={busPillW}
                                height={busPillH}
                                rx={4}
                                fill="#0b1118"
                                stroke={seg.showMkBadge ? strokeCol : '#1e293b'}
                                strokeWidth={0.9}
                              />
                              {secondCol && seg.showMkBadge && (
                                <>
                                  <rect
                                    x={-busPillW / 2 + 1}
                                    y={-busPillH / 2 + 1}
                                    width={4}
                                    height={busPillH - 2}
                                    rx={2}
                                    fill={strokeCol}
                                  />
                                  <rect
                                    x={busPillW / 2 - 5}
                                    y={-busPillH / 2 + 1}
                                    width={4}
                                    height={busPillH - 2}
                                    rx={2}
                                    fill={secondCol}
                                  />
                                </>
                              )}
                              <text
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill="#e2e8f0"
                                fontSize={8.3}
                                fontFamily="JetBrains Mono, monospace"
                                fontWeight={600}
                              >
                                {seg.showMkBadge
                                  ? `${isFluid ? `P${seg.mk}` : `M${seg.mk}`}·${formatRate(seg.ratePerMin)}▶`
                                  : `${formatRate(seg.ratePerMin)}▶`}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    });
                  })()}

                  {/* Inline #1/#2/#3 Lane Tag right on multi-lane entry belts as they enter the section border */}
                  {mf.inputPorts
                    .filter((p) => (laneCountByItem.get(p.itemId) ?? 1) > 1)
                    .map((port) => {
                      const visible = isVisibleByLayer(port.form);
                      const it = GAME_DATA.items[port.itemId];
                      const isFluid = port.form !== 'solid';
                      const laneKey = `${port.itemId}:${port.laneNumber}`;
                      const isHi =
                        hoveredLaneKey === laneKey ||
                        (hoveredLaneKey === null && highlightedItemId === port.itemId);
                      const dimmed =
                        !visible ||
                        (hoveredLaneKey !== null && hoveredLaneKey !== laneKey) ||
                        (hoveredLaneKey === null &&
                          highlightedItemId !== null &&
                          highlightedItemId !== port.itemId);
                      const strokeC = getLaneStrokeColor(
                        isFluid,
                        port.laneNumber,
                        it?.color || '#38bdf8',
                        port.itemId
                      );
                      return (
                        <g
                          key={`in-port-tag-${port.id}`}
                          transform={`translate(22, ${port.y})`}
                          opacity={dimmed ? 0.14 : 1}
                          onMouseEnter={() => {
                            setHoveredLaneKey(laneKey);
                            setHighlightedItemId(port.itemId);
                          }}
                          onMouseLeave={() => {
                            setHoveredLaneKey(null);
                            setHighlightedItemId(null);
                          }}
                          className="cursor-pointer"
                        >
                          <title>
                            {`${t(it?.name, locale)} — ${isFluid ? `Cano #${port.laneNumber}` : `Esteira #${port.laneNumber}`}: ${port.ratePerMin}${isFluid ? ' m³/min' : '/min'}`}
                          </title>
                          <rect
                            x={-16}
                            y={-8}
                            width={32}
                            height={16}
                            rx={isFluid ? 8 : 4}
                            fill="#0b1118"
                            stroke={isHi ? '#ffffff' : strokeC}
                            strokeWidth={isHi ? 1.8 : 1.3}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={strokeC}
                            fontSize={8}
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight={800}
                          >
                            #{port.laneNumber}
                          </text>
                        </g>
                      );
                    })}

                  {/* Clear High-Contrast DIV / UNI / BAL Badges with Dual-Color Stripes where 2 lines combine! */}
                  {mf.junctions.map((j) => {
                    const visible = isVisibleByLayer(j.form);
                    const it = GAME_DATA.items[j.itemId];
                    const isPipeSplit = j.kind === 'pipe-splitter';
                    const isPipeMerge = j.kind === 'pipe-merger';
                    const isPipe = isPipeSplit || isPipeMerge;
                    const isFluid = j.form !== 'solid';
                    const isBalancer = j.kind === 'balancer';
                    const isMerger = j.kind === 'merger' || isPipeMerge;
                    const isSpineNode = j.role === 'spine-split' || j.role === 'spine-merge';

                    const jLanes = j.laneNumbers ?? [];
                    const matchesHoveredLane =
                      hoveredLaneKey !== null &&
                      jLanes.some((ln) => `${j.itemId}:${ln}` === hoveredLaneKey);
                    const isHi =
                      matchesHoveredLane ||
                      (hoveredLaneKey === null && highlightedItemId === j.itemId);
                    const dimmed =
                      !visible ||
                      (hoveredLaneKey !== null && !matchesHoveredLane) ||
                      (hoveredLaneKey === null &&
                        highlightedItemId !== null &&
                        highlightedItemId !== j.itemId);

                    const jColors = jLanes.map((ln) =>
                      getLaneStrokeColor(isFluid, ln, it?.color || '#38bdf8', j.itemId)
                    );
                    const primaryLaneColor = jColors[0];
                    const secondaryLaneColor = jColors.length > 1 ? jColors[1] : null;
                    const isDualColor = Boolean(primaryLaneColor && secondaryLaneColor);

                    const accent = isHi
                      ? '#fde047'
                      : isBalancer
                      ? '#c084fc'
                      : primaryLaneColor ||
                        (isPipeMerge
                          ? '#22d3ee'
                          : isPipeSplit
                          ? '#38bdf8'
                          : isMerger
                          ? '#10b981'
                          : '#f59e0b');

                    const fillBg = isBalancer
                      ? '#3b0764'
                      : isPipe
                      ? '#0a1f30'
                      : '#141a24';

                    const shortCode = isBalancer
                      ? j.splitRatioLabel || 'BAL'
                      : isMerger
                      ? isPt
                        ? 'UNI'
                        : 'MRG'
                      : isPt
                      ? 'DIV'
                      : 'SPL';

                    const badgeW = isDualColor ? 38 : isSpineNode || isBalancer ? 32 : 28;
                    const badgeH = isDualColor ? 20 : isSpineNode || isBalancer ? 18 : 16;
                    const rx = isPipe ? badgeH / 2 : 4;
                    const clipId = `clip-${mf.nodeId.replace(/[^a-zA-Z0-9]/g, '')}-${j.id}`;

                    return (
                      <g
                        key={j.id}
                        transform={`translate(${j.x}, ${j.y})`}
                        opacity={dimmed ? 0.14 : 1}
                        onMouseEnter={() => {
                          if (jLanes.length === 1) setHoveredLaneKey(`${j.itemId}:${jLanes[0]}`);
                          setHighlightedItemId(j.itemId);
                        }}
                        onMouseLeave={() => {
                          setHoveredLaneKey(null);
                          setHighlightedItemId(null);
                        }}
                        className="cursor-pointer"
                      >
                        <title>
                          {isPipeMerge
                            ? `${isPt ? 'UNIFICADOR DE CANO' : 'PIPE COMBINER'} (#${jLanes.join(' + #')}) — ${t(it?.name, locale)}: ${j.inRate} + ${j.branchRate} → ${j.outRate} m³/min`
                            : isPipeSplit
                            ? `${isPt ? 'DIVISOR DE CANO' : 'PIPE DIVIDER'} — ${t(it?.name, locale)}: ${j.inRate} → ${j.branchRate} + ${j.outRate} m³/min`
                            : isMerger
                            ? `${isPt ? 'UNIFICADOR (Merger)' : 'MERGER'} (#${jLanes.join(' + #')}) — ${t(it?.name, locale)}: ${j.inRate} + ${j.branchRate} → ${j.outRate}/min`
                            : isBalancer
                            ? `LOAD BALANCER (${j.splitRatioLabel}) — ${t(it?.name, locale)}: ${j.inRate} → ${j.branchRate}/min cada saída`
                            : `${isPt ? 'DIVISOR (Splitter)' : 'SPLITTER'} — ${t(it?.name, locale)}: ${j.inRate} → ${j.branchRate} + ${j.outRate}`}
                        </title>

                        {isDualColor && (
                          <defs>
                            <clipPath id={clipId}>
                              <rect
                                x={-badgeW / 2}
                                y={-badgeH / 2}
                                width={badgeW}
                                height={badgeH}
                                rx={rx}
                              />
                            </clipPath>
                          </defs>
                        )}

                        {/* Base pill */}
                        <rect
                          x={-badgeW / 2}
                          y={-badgeH / 2}
                          width={badgeW}
                          height={badgeH}
                          rx={rx}
                          fill={fillBg}
                          stroke={isDualColor ? '#ffffff' : accent}
                          strokeWidth={isSpineNode || isBalancer || isDualColor ? 1.8 : 1.5}
                        />

                        {/* Dual-color combined bands (top/bottom + side stripes of the 2 merged lanes!) */}
                        {isDualColor && primaryLaneColor && secondaryLaneColor && (
                          <g clipPath={`url(#${clipId})`}>
                            {/* Left stripe = Lane A, Right stripe = Lane B */}
                            <rect
                              x={-badgeW / 2}
                              y={-badgeH / 2}
                              width={6}
                              height={badgeH}
                              fill={primaryLaneColor}
                            />
                            <rect
                              x={badgeW / 2 - 6}
                              y={-badgeH / 2}
                              width={6}
                              height={badgeH}
                              fill={secondaryLaneColor}
                            />
                            {/* Top bar = Lane A, Bottom bar = Lane B */}
                            <rect
                              x={-badgeW / 2}
                              y={-badgeH / 2}
                              width={badgeW}
                              height={3}
                              fill={primaryLaneColor}
                            />
                            <rect
                              x={-badgeW / 2}
                              y={badgeH / 2 - 3}
                              width={badgeW}
                              height={3}
                              fill={secondaryLaneColor}
                            />
                          </g>
                        )}

                        {/* Single-color side accent for DIV badges so you see which lane owns it */}
                        {!isDualColor && primaryLaneColor && !isBalancer && (
                          <rect
                            x={-badgeW / 2 + 1}
                            y={-badgeH / 2 + 2}
                            width={3}
                            height={badgeH - 4}
                            rx={1.5}
                            fill={primaryLaneColor}
                          />
                        )}

                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#ffffff"
                          fontSize={7.8}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={800}
                        >
                          {shortCode}
                        </text>
                      </g>
                    );
                  })}

                  {/* Individual Machine Slots with Clear Machine Type, Output Rate, Shards & Somersloops! */}
                  {mf.machines.map((slot) => {
                    const checkKey = slot.id;
                    const isBuilt = Boolean(activeFactory.builtChecklist[checkKey]);
                    const slotMachineId = slot.machineId ?? solvedNode.machineId;
                    const slotMeta = getMachineVisualMeta(slotMachineId, isPt);
                    const slotOut = slot.outputPorts[0];
                    const slotOutRateText = slotOut
                      ? `${formatRate(slotOut.ratePerMin)}${slotOut.form === 'solid' ? '/m' : ' m³'}`
                      : solvedNode.isPowerNode
                      ? `${Math.round(
                          ((GAME_DATA.recipes[solvedNode.recipeId]?.powerGeneratedMW ?? 0) *
                            slot.clockPercent) /
                            100
                        )} MW`
                      : '';
                    const slotShards = slot.powerShards ?? 0;
                    const slotSloops = slot.somersloops ?? 0;
                    const clockText =
                      slotShards > 0
                        ? `${slot.clockPercent}% ⚡${slotShards}`
                        : `${slot.clockPercent}%`;
                    const topRightLabel = slot.tag ?? slotMeta.shortName;

                    return (
                      <g
                        key={slot.id}
                        transform={`translate(${slot.x}, ${slot.y})`}
                        onClick={() => (checklistMode || buildDrawerOpen) && toggleBuiltCheck(checkKey)}
                        className={checklistMode || buildDrawerOpen ? 'cursor-pointer' : ''}
                      >
                        <rect
                          width={slot.width}
                          height={slot.height}
                          rx={9}
                          fill={isBuilt ? '#064e3b' : '#131d2d'}
                          stroke={isBuilt ? '#10b981' : slotMeta.accent}
                          strokeOpacity={isBuilt ? 1 : 0.6}
                          strokeWidth={isBuilt ? 1.9 : 1.3}
                        />
                        {/* Top machine-category accent bar */}
                        <path
                          d={`M 9 0 H ${slot.width - 9} A 9 9 0 0 1 ${slot.width} 5 V 6 H 0 V 5 A 9 9 0 0 1 9 0 Z`}
                          fill={isBuilt ? '#10b981' : slotMeta.accent}
                          opacity={0.85}
                        />

                        {/* Top Row: #index on left, Machine Type / Purity Tag on right */}
                        <text
                          x={8}
                          y={19}
                          fill={isBuilt ? '#6ee7b7' : '#94a3b8'}
                          fontSize={8.8}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={700}
                        >
                          #{slot.index + 1}
                        </text>
                        <text
                          x={slot.width - 8}
                          y={19}
                          textAnchor="end"
                          fill={isBuilt ? '#6ee7b7' : slotMeta.accent}
                          fontSize={7.6}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={800}
                        >
                          {isBuilt ? `✓ ${topRightLabel}` : topRightLabel}
                        </text>

                        {/* Middle Row: Vector Machine Icon + Per-Machine Output Rate */}
                        <MachineGlyph
                          machineId={slotMachineId}
                          x={12}
                          y={26}
                          size={26}
                        />
                        {slotOutRateText && (
                          <text
                            x={slot.width - 10}
                            y={42}
                            textAnchor="end"
                            fill="#e2e8f0"
                            fontSize={10.5}
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight={700}
                          >
                            {slotOutRateText}
                          </text>
                        )}

                        {/* Bottom Row: Clock + Shards Pill (and Somersloop badge when slotted!) */}
                        <rect
                          x={8}
                          y={61}
                          width={slotSloops > 0 ? slot.width - 46 : slot.width - 16}
                          height={18}
                          rx={4}
                          fill={slot.clockPercent > 100.01 ? '#1e3a5f' : '#0b1118'}
                          stroke={
                            slot.clockPercent > 100.01
                              ? '#38bdf8'
                              : slot.clockPercent < 99.9
                              ? '#f59e0b'
                              : '#334155'
                          }
                          strokeWidth={0.9}
                        />
                        <text
                          x={slotSloops > 0 ? 8 + (slot.width - 46) / 2 : slot.width / 2}
                          y={70}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={
                            slot.clockPercent > 100.01
                              ? '#7dd3fc'
                              : slot.clockPercent < 99.9
                              ? '#fcd34d'
                              : '#cbd5e1'
                          }
                          fontSize={9}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={700}
                        >
                          {clockText}
                        </text>

                        {slotSloops > 0 && (
                          <g transform={`translate(${slot.width - 34}, 61)`}>
                            <rect
                              width={26}
                              height={18}
                              rx={4}
                              fill="#3b0764"
                              stroke="#c084fc"
                              strokeWidth={1}
                            />
                            <text
                              x={13}
                              y={9}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#f3e8ff"
                              fontSize={8.5}
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight={800}
                            >
                              🌀{slotSloops}
                            </text>
                          </g>
                        )}

                        {slot.inputPorts.map((p, pIdx) => {
                          const it = GAME_DATA.items[p.itemId];
                          return (
                            <circle
                              key={`ip-${pIdx}`}
                              cx={p.x - slot.x}
                              cy={0}
                              r={3.5}
                              fill={it?.color || '#f59e0b'}
                              stroke="#0e141d"
                              strokeWidth={1}
                            />
                          );
                        })}

                        {slot.outputPorts.map((p, pIdx) => {
                          const it = GAME_DATA.items[p.itemId];
                          return (
                            <circle
                              key={`op-${pIdx}`}
                              cx={p.x - slot.x}
                              cy={slot.height}
                              r={3.5}
                              fill={it?.color || '#34d399'}
                              stroke="#0e141d"
                              strokeWidth={1}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Collapsible 2nd-Monitor Guided Build Mode Drawer */}
      {buildDrawerOpen && (
        <GuidedBuildDrawer
          steps={buildSteps}
          builtChecklist={activeFactory.builtChecklist}
          locale={locale}
          onToggleStepKeys={handleToggleStepKeys}
          onFocusNode={handleFocusNode}
          onResetAll={() => updateActiveFactory((f) => ({ ...f, builtChecklist: {} }))}
          onClose={() => setBuildDrawerOpen(false)}
        />
      )}

      {/* Top-Down Blueprint Designer Preview & Export Modal */}
      <BlueprintPreviewModal
        node={previewBpNode}
        profile={profile}
        locale={locale}
        onClose={() => setPreviewBpNode(null)}
      />

      {/* Inline Quick Recipe Swapper Modal (triggered from ⇄ on any section header!) */}
      {swapRecipeNode && (() => {
        const currentRec = GAME_DATA.recipes[swapRecipeNode.recipeId];
        const primaryOutId = swapRecipeNode.outputs[0]?.itemId;
        const primaryItem = primaryOutId ? GAME_DATA.items[primaryOutId] : undefined;
        const candidates = Object.values(GAME_DATA.recipes)
          .filter(
            (r) =>
              !r.isPowerRecipe &&
              primaryOutId &&
              r.outputs.some((o) => o.itemId === primaryOutId)
          )
          .sort((a, b) => Number(a.isAlternate) - Number(b.isAlternate) || a.tier - b.tier);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSwapRecipeNode(null)}
          >
            <div
              className="w-full max-w-lg bg-[#101722] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0c121a]">
                <div className="flex items-center gap-2 min-w-0">
                  <ArrowLeftRight className="w-4 h-4 text-amber-400 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-100 truncate">
                    {isPt
                      ? `Trocar Receita — ${t(primaryItem?.name, locale)}`
                      : `Swap Recipe — ${t(primaryItem?.name, locale)}`}
                  </h3>
                </div>
                <button
                  onClick={() => setSwapRecipeNode(null)}
                  className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 space-y-2 max-h-[65vh] overflow-y-auto">
                {candidates.map((rec) => {
                  const isCurrent = rec.id === currentRec?.id;
                  const mach = GAME_DATA.machines[rec.machineId];
                  const unlocked =
                    !rec.isAlternate || profile.unlockedAlternates.includes(rec.id);
                  return (
                    <button
                      key={rec.id}
                      disabled={isCurrent}
                      onClick={() => {
                        swapRecipeOnCanvas(swapRecipeNode.recipeId, rec.id, rec.isAlternate);
                        setSwapRecipeNode(null);
                      }}
                      className={`w-full text-left p-3 rounded-lg border transition-colors ${
                        isCurrent
                          ? 'bg-amber-500/15 border-amber-500/60 cursor-default'
                          : 'bg-slate-900/90 border-slate-800 hover:border-amber-500/50 hover:bg-slate-800/80 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-100">
                          {rec.isAlternate ? '★ ' : ''}
                          {t(rec.name, locale)}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-mono">
                          <span className="text-slate-400">{t(mach?.name, locale)}</span>
                          {isCurrent ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 font-bold">
                              {isPt ? 'ATUAL' : 'ACTIVE'}
                            </span>
                          ) : rec.isAlternate && !unlocked ? (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200">
                              {isPt ? '+ Desbloquear ★' : '+ Unlock ★'}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-slate-400">
                        <span>
                          {rec.inputs
                            .map((i) => `${i.perMinute}/m ${t(GAME_DATA.items[i.itemId]?.name, locale)}`)
                            .join(' + ')}
                        </span>
                        <span className="text-amber-400">→</span>
                        <span className="text-emerald-300 font-semibold">
                          {rec.outputs
                            .map((o) => `${o.perMinute}/m ${t(GAME_DATA.items[o.itemId]?.name, locale)}`)
                            .join(' + ')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
