import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Cpu,
  Flame,
  Gauge,
  Info,
  Package,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  GAME_DATA,
  getBeltCapacity,
  getMinerNormalRate,
  getPipeCapacity,
  t,
} from '../data/gameData';
import {
  computeCustomNodePerNodeRate,
  computeResourceLimitTotal,
  shardsForClock,
  translateResourceNodes,
} from '../engine/solver';
import { usePlannerStore } from '../store/usePlannerStore';
import { ItemIcon } from './GameIcon';
import type {
  CustomResourceNodeGroup,
  NodePurity,
  OilByproductMode,
  OptimizeObjective,
  ResourceLimit,
  SolveResult,
} from '../types/game';

interface LeftSidebarProps {
  solveResult: SolveResult | undefined;
  solving: boolean;
}

const QUICK_ORE_PRESETS: { itemId: string; labelPt: string; labelEn: string; minTier?: number }[] = [
  { itemId: 'Desc_OreIron_C', labelPt: 'Ferro', labelEn: 'Iron' },
  { itemId: 'Desc_Coal_C', labelPt: 'Carvão', labelEn: 'Coal' },
  { itemId: 'Desc_OreCopper_C', labelPt: 'Cobre', labelEn: 'Copper' },
  { itemId: 'Desc_Stone_C', labelPt: 'Calcário', labelEn: 'Limestone' },
  { itemId: 'Desc_Water_C', labelPt: 'Água', labelEn: 'Water' },
  { itemId: 'Desc_LiquidOil_C', labelPt: 'Petróleo', labelEn: 'Oil', minTier: 5 },
];

const OIL_CHAIN_ITEM_IDS = new Set([
  'Desc_LiquidOil_C',
  'Desc_Plastic_C',
  'Desc_Rubber_C',
  'Desc_HeavyOilResidue_C',
  'Desc_PolymerResin_C',
  'Desc_LiquidFuel_C',
  'Desc_LiquidTurboFuel_C',
  'Desc_PetroleumCoke_C',
  'Desc_Fuel_C',
  'Desc_PackagedOilResidue_C',
]);

const OIL_MODE_OPTIONS: {
  mode: OilByproductMode;
  labelPt: string;
  labelEn: string;
  descPt: string;
  descEn: string;
  span2?: boolean;
}[] = [
  {
    mode: 'allow',
    labelPt: 'Livre',
    labelEn: 'Allow',
    descPt: 'Permite sobrar resíduo pesado ou resina (cuidado: líquido parado trava refinarias!).',
    descEn: 'Allows leftover Heavy Oil Residue or Resin (warning: liquid residue deadlocks Refineries!).',
  },
  {
    mode: 'fuel-power',
    labelPt: '🔥 Fuel → MW',
    labelEn: '🔥 Fuel → MW',
    descPt: 'Converte 100% do Resíduo Pesado em Combustível Residual e queima em Geradores (+MW, 0 líquido parado).',
    descEn: 'Converts 100% Heavy Oil Residue into Residual Fuel and burns it in Fuel Generators (+MW, 0 fluid deadlock).',
  },
  {
    mode: 'coke-sink',
    labelPt: '🪨 Virar Coque',
    labelEn: '🪨 Coke (Sink)',
    descPt: 'Converte 100% do Resíduo Pesado em Coque de Petróleo sólido (pronto p/ AWESOME Sink ou Aço).',
    descEn: 'Converts 100% Heavy Oil Residue into solid Petroleum Coke (AWESOME Sinkable or for Steel).',
  },
  {
    mode: 'coke-power',
    labelPt: '⚡ Coque → MW',
    labelEn: '⚡ Coke → MW',
    descPt: 'Converte 100% do Resíduo Pesado em Coque e queima em Geradores a Carvão (+MW, 0 resíduo e 0 coque sobrando).',
    descEn: 'Converts 100% Heavy Oil Residue into Coke and burns it in Coal Generators (+MW, 0 leftover residue/coke).',
  },
  {
    mode: 'recycle-all',
    labelPt: '♻️ Loop Total (0 Resíduo + 0 Resina)',
    labelEn: '♻️ Zero Residue + Zero Resin',
    descPt: 'Consome 100% do Resíduo Pesado (+MW) e reaproveita 100% da Resina Polimérica com Água em Plástico/Borracha.',
    descEn: 'Consumes 100% Heavy Oil Residue (+MW) and recycles 100% Polymer Resin with Water into Plastic/Rubber.',
    span2: true,
  },
];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({ solveResult, solving }) => {
  const {
    locale,
    profile,
    setProfile,
    setActiveTab,
    factories,
    activeFactoryId,
    solveResults,
    renameFactory,
    updateTarget,
    removeTarget,
    setResourceLimit,
    removeResourceLimit,
    addExternalInput,
    removeExternalInput,
    setObjective,
    updateActiveFactory,
    setQuickAddOpen,
    setHighlightedItemId,
    mobileSidebarOpen,
    setMobileSidebarOpen,
  } = usePlannerStore();

  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];
  const [editingName, setEditingName] = useState(false);

  // Gather available exportable outputs from OTHER factories in this save
  const crossFactorySupplies = useMemo(() => {
    const list: { factoryId: string; factoryName: string; itemId: string; ratePerMin: number }[] = [];
    for (const f of factories) {
      if (f.id === activeFactory.id) continue;
      const res = solveResults[f.id];
      if (!res || res.status !== 'optimal') continue;
      for (const out of [...res.finalOutputs, ...res.byproducts]) {
        list.push({
          factoryId: f.id,
          factoryName: f.name,
          itemId: out.itemId,
          ratePerMin: out.ratePerMin,
        });
      }
    }
    return list;
  }, [factories, activeFactory.id, solveResults]);

  const builtCount = Object.values(activeFactory.builtChecklist).filter(Boolean).length;

  // Helper: ensure a ResourceLimit has customNodes array when editing node-by-node
  const getEditableGroups = (rl: ResourceLimit): CustomResourceNodeGroup[] => {
    if (rl.customNodes && rl.customNodes.length > 0) return rl.customNodes;
    const purity: NodePurity = rl.purity ?? 'pure';
    const minerNormal = getMinerNormalRate(profile.maxMinerMk);
    const beltCap = getBeltCapacity(profile.maxBeltMk);
    const perNode =
      rl.itemId === 'Desc_Water_C'
        ? 120
        : Math.min(beltCap, minerNormal * (purity === 'pure' ? 2 : purity === 'impure' ? 0.5 : 1));
    const count = rl.nodeCount ?? Math.max(1, Math.round(rl.maxPerMin / Math.max(1, perNode)));
    return [
      {
        id: `ng-legacy-${rl.itemId}`,
        count,
        purity,
        minerMk: profile.maxMinerMk,
        clockPercent: 100,
      },
    ];
  };

  const commitNodeGroups = (rl: ResourceLimit, groups: CustomResourceNodeGroup[]) => {
    if (groups.length === 0) {
      removeResourceLimit(rl.itemId);
      return;
    }
    const nextLimit: ResourceLimit = {
      itemId: rl.itemId,
      customNodes: groups,
      maxPerMin: computeResourceLimitTotal(
        { ...rl, customNodes: groups },
        profile.maxBeltMk,
        profile.maxPipeMk
      ),
    };
    setResourceLimit(nextLimit);
  };

  const quickAddResourceNode = (itemId: string) => {
    const existing = activeFactory.resourceLimits.find((r) => r.itemId === itemId);
    const newGroup: CustomResourceNodeGroup = {
      id: `ng-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      count: 1,
      purity: 'normal',
      minerMk: profile.maxMinerMk,
      clockPercent: 100,
    };
    if (existing) {
      const groups = [...getEditableGroups(existing), newGroup];
      commitNodeGroups(existing, groups);
    } else {
      const { ratePerNode } = computeCustomNodePerNodeRate(
        itemId,
        newGroup,
        profile.maxBeltMk,
        profile.maxPipeMk
      );
      setResourceLimit({
        itemId,
        maxPerMin: ratePerNode,
        customNodes: [newGroup],
      });
    }
  };

  const hasNuclearTarget = activeFactory.targets.some(
    (tg) => tg.kind === 'power' && tg.powerRecipeId?.includes('Nuclear')
  );

  const activeOilMode: OilByproductMode = activeFactory.oilByproductMode ?? 'allow';
  const hasLiquidDeadlock = Boolean(
    solveResult?.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')
  );
  const hasOilChain =
    profile.maxTier >= 5 &&
    (activeOilMode !== 'allow' ||
      Boolean(activeFactory.consumePolymerResin) ||
      hasLiquidDeadlock ||
      activeFactory.targets.some(
        (tg) =>
          OIL_CHAIN_ITEM_IDS.has(tg.itemId) ||
          Boolean(tg.powerRecipeId?.includes('Fuel') || tg.powerRecipeId?.includes('PetroleumCoke'))
      ) ||
      activeFactory.resourceLimits.some((rl) => OIL_CHAIN_ITEM_IDS.has(rl.itemId)) ||
      activeFactory.externalInputs.some((ex) => OIL_CHAIN_ITEM_IDS.has(ex.itemId)) ||
      Boolean(
        solveResult?.rawResources.some((r) => OIL_CHAIN_ITEM_IDS.has(r.itemId)) ||
          solveResult?.byproducts.some((b) => OIL_CHAIN_ITEM_IDS.has(b.itemId))
      ));

  return (
    <>
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      )}
      <aside
        className={`${
          mobileSidebarOpen
            ? 'fixed inset-y-0 left-0 z-40 flex shadow-2xl'
            : 'hidden md:flex'
        } w-84 xl:w-96 shrink-0 border-r border-slate-800/90 bg-[#0d131b] flex-col overflow-hidden select-none`}
      >
      {/* Factory Name Header */}
      <div className="p-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
        {editingName ? (
          <input
            autoFocus
            type="text"
            value={activeFactory.name}
            onChange={(e) => renameFactory(activeFactory.id, e.target.value)}
            onBlur={() => setEditingName(false)}
            onKeyDown={(e) => e.key === 'Enter' && setEditingName(false)}
            className="flex-1 bg-slate-900 border border-amber-500/60 rounded px-2 py-1 text-sm font-semibold text-slate-100 focus:outline-none"
          />
        ) : (
          <button
            onClick={() => setEditingName(true)}
            title={isPt ? 'Clique para renomear' : 'Click to rename'}
            className="text-left font-semibold text-sm text-slate-100 hover:text-amber-300 truncate cursor-pointer"
          >
            {activeFactory.name}
          </button>
        )}
        <span className="text-[10px] font-mono text-slate-500 shrink-0">
          {solving ? (isPt ? 'Calculando...' : 'Solving...') : solveResult ? `${solveResult.solveTimeMs}ms` : ''}
        </span>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* 1. OUTPUTS / PRODUCTION TARGETS */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-amber-400" />
              {isPt ? 'Saídas (Metas)' : 'Outputs (Targets)'}
            </h3>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setQuickAddOpen(true, 'target-exact')}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[10.5px] font-medium text-amber-300 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                {isPt ? 'Item' : 'Item'}
              </button>
              <button
                onClick={() => setQuickAddOpen(true, 'power')}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[10.5px] font-medium text-emerald-300 cursor-pointer"
              >
                <Zap className="w-3 h-3" />
                MW
              </button>
            </div>
          </div>

          {activeFactory.targets.length === 0 ? (
            <button
              onClick={() => setQuickAddOpen(true, 'target-exact')}
              className="w-full py-4 border border-dashed border-slate-700 hover:border-amber-500/60 rounded-lg text-xs text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
            >
              {isPt
                ? '+ Adicionar produto ou usina (Ctrl+K)'
                : '+ Add target item or power plant (Ctrl+K)'}
            </button>
          ) : (
            <div className="space-y-2">
              {activeFactory.targets.map((tg) => {
                const isPower = tg.kind === 'power';
                const rec = tg.powerRecipeId ? GAME_DATA.recipes[tg.powerRecipeId] : undefined;
                const item = GAME_DATA.items[tg.itemId];
                const label = isPower ? t(rec?.name, locale) : t(item?.name, locale);
                const solvedOut = solveResult?.finalOutputs.find((o) => o.itemId === tg.itemId);
                const solvedPowerMW = isPower ? solveResult?.totalPowerProductionMW : undefined;

                return (
                  <div
                    key={tg.id}
                    className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 hover:border-slate-700 transition-colors space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isPower ? (
                          <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ItemIcon itemId={tg.itemId} size={15} className="shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-100 truncate" title={label}>
                          {label}
                        </span>
                      </div>
                      <button
                        onClick={() => removeTarget(tg.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          updateTarget(tg.id, {
                            mode: tg.mode === 'exact' ? 'maximize' : 'exact',
                          })
                        }
                        title={
                          isPt
                            ? 'Alternar entre Meta Fixa e Maximizar com seus nós de recurso'
                            : 'Toggle Fixed Target vs Maximize from your resource nodes'
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono font-semibold border cursor-pointer shrink-0 ${
                          tg.mode === 'maximize'
                            ? 'bg-orange-500/20 border-orange-500/50 text-orange-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {tg.mode === 'maximize' ? (
                          <>
                            <Flame className="w-3 h-3" />
                            MAX
                          </>
                        ) : (
                          isPt ? 'FIXA' : 'EXACT'
                        )}
                      </button>

                      {tg.mode === 'maximize' ? (
                        <div className="flex-1 flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded px-2 py-1 text-xs font-mono">
                          <span className="text-slate-400">{isPt ? 'Máximo:' : 'Max:'}</span>
                          <span className="text-emerald-400 font-semibold">
                            {isPower
                              ? solvedPowerMW !== undefined
                                ? `${Math.round(solvedPowerMW)} MW`
                                : '—'
                              : solvedOut
                              ? `${solvedOut.ratePerMin.toFixed(2)}/m`
                              : '—'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex-1 flex items-center gap-1 bg-slate-950/80 border border-slate-700/80 rounded px-2 py-1">
                          <input
                            type="number"
                            min={0.1}
                            step="any"
                            value={tg.ratePerMin}
                            onChange={(e) =>
                              updateTarget(tg.id, {
                                ratePerMin: Math.max(0.1, Number(e.target.value) || 0.1),
                              })
                            }
                            className="w-full bg-transparent text-right font-mono text-xs text-amber-300 focus:outline-none"
                          />
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {isPower ? 'MW' : item?.form === 'solid' ? '/min' : 'm³/m'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. FREE-FORM CUSTOM RESOURCE NODES (INPUTS / MINERS) */}
        <section>
          <div className="flex items-center justify-between mb-1.5">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-sky-400" />
              {isPt ? 'Entradas (Meus Nós / Mineradores)' : 'Inputs (My Resource Nodes)'}
            </h3>
            <button
              onClick={() => setQuickAddOpen(true, 'limit')}
              className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[10.5px] font-medium text-sky-300 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              {isPt ? 'Outro' : 'Other'}
            </button>
          </div>

          {/* 1-click quick ore pills so adding Ferro / Carvão / Cobre takes 1 click */}
          <div className="flex flex-wrap gap-1 mb-2">
            {QUICK_ORE_PRESETS.filter((ore) => !ore.minTier || profile.maxTier >= ore.minTier).map((ore) => {
              const has = activeFactory.resourceLimits.some((r) => r.itemId === ore.itemId);
              return (
                <button
                  key={ore.itemId}
                  onClick={() => quickAddResourceNode(ore.itemId)}
                  title={
                    isPt
                      ? `Adicionar nó de ${ore.labelPt}`
                      : `Add ${ore.labelEn} node`
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                    has
                      ? 'bg-sky-950/50 border-sky-500/40 text-sky-200 hover:bg-sky-900/50'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-200 hover:border-sky-500/40'
                  }`}
                >
                  + {isPt ? ore.labelPt : ore.labelEn}
                </button>
              );
            })}
          </div>

          {activeFactory.resourceLimits.length === 0 ? (
            <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-900/40 border border-slate-800/60 rounded-lg p-2.5">
              {isPt
                ? 'Sem limite manual (calcula automaticamente o necessário). Clique em + Ferro, + Carvão etc. acima para montar exatamente os nós que você tem (ex: 2× Impuro + 1× Normal com Overclock).'
                : 'Unlimited raw nodes. Click + Iron, + Coal above to configure your exact physical nodes (mix Impure/Normal/Pure, Miner Mk.1-3 & Shards).'}
            </p>
          ) : (
            <div className="space-y-2">
              {activeFactory.resourceLimits.map((rl) => {
                const it = GAME_DATA.items[rl.itemId];
                const isSolid = it?.form === 'solid';
                const isWater = rl.itemId === 'Desc_Water_C';
                const isManualRate = !rl.customNodes || rl.customNodes.length === 0;
                const groups = getEditableGroups(rl);
                const effTotal = computeResourceLimitTotal(rl, profile.maxBeltMk, profile.maxPipeMk);
                const totalNodes = groups.reduce((s, g) => s + g.count, 0);
                const totalShards = groups.reduce(
                  (s, g) => s + g.count * shardsForClock(g.clockPercent),
                  0
                );

                return (
                  <div
                    key={rl.itemId}
                    onMouseEnter={() => setHighlightedItemId(rl.itemId)}
                    onMouseLeave={() => setHighlightedItemId(null)}
                    className="p-2.5 rounded-lg bg-slate-900/95 border border-slate-800 hover:border-sky-500/40 text-xs space-y-2"
                  >
                    {/* Resource header */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100 truncate flex items-center gap-1.5 font-semibold">
                        <ItemIcon itemId={rl.itemId} size={14} className="shrink-0" />
                        {t(it?.name, locale)}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[11px] font-bold text-sky-300">
                          {effTotal}
                          {isSolid ? '/m' : ' m³/m'}
                        </span>
                        <button
                          onClick={() => removeResourceLimit(rl.itemId)}
                          title={isPt ? 'Remover limite' : 'Remove limit'}
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Node-by-Node Builder (supports mixing Impure + Normal + Pure, Mk.1/2/3 & 0-3 Shards!) */}
                    {!isManualRate ? (
                      <div className="space-y-1.5">
                        {groups.map((g) => {
                          const { ratePerNode, beltCapped } = computeCustomNodePerNodeRate(
                            rl.itemId,
                            g,
                            profile.maxBeltMk,
                            profile.maxPipeMk
                          );
                          const updateGroup = (patch: Partial<CustomResourceNodeGroup>) => {
                            commitNodeGroups(
                              rl,
                              groups.map((item) => (item.id === g.id ? { ...item, ...patch } : item))
                            );
                          };
                          return (
                            <div
                              key={g.id}
                              className="p-1.5 rounded-md bg-slate-950/90 border border-slate-800/90 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                                {/* Count stepper */}
                                <div className="flex items-center rounded border border-slate-700 overflow-hidden bg-slate-900">
                                  <button
                                    onClick={() =>
                                      g.count > 1
                                        ? updateGroup({ count: g.count - 1 })
                                        : commitNodeGroups(
                                            rl,
                                            groups.filter((item) => item.id !== g.id)
                                          )
                                    }
                                    className="px-1.5 py-0.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <span className="px-1.5 text-slate-100 font-bold">{g.count}×</span>
                                  <button
                                    onClick={() => updateGroup({ count: g.count + 1 })}
                                    className="px-1.5 py-0.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>

                                {/* Purity selector (hidden for Water) */}
                                {!isWater && (
                                  <select
                                    value={g.purity}
                                    onChange={(e) =>
                                      updateGroup({ purity: e.target.value as NodePurity })
                                    }
                                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-amber-300 cursor-pointer focus:outline-none"
                                  >
                                    <option value="impure">{isPt ? 'Impuro' : 'Impure'}</option>
                                    <option value="normal">Normal</option>
                                    <option value="pure">{isPt ? 'Puro' : 'Pure'}</option>
                                  </select>
                                )}

                                {/* Miner Mk selector (for solid ores) */}
                                {isSolid && (
                                  <select
                                    value={g.minerMk}
                                    onChange={(e) =>
                                      updateGroup({
                                        minerMk: Number(e.target.value) as 1 | 2 | 3,
                                      })
                                    }
                                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-sky-300 cursor-pointer focus:outline-none"
                                  >
                                    <option value={1}>Mk.1</option>
                                    <option value={2}>Mk.2</option>
                                    <option value={3}>Mk.3</option>
                                  </select>
                                )}

                                {/* Overclock / Power Shards selector */}
                                <select
                                  value={g.clockPercent}
                                  onChange={(e) =>
                                    updateGroup({ clockPercent: Number(e.target.value) })
                                  }
                                  title={isPt ? 'Overclock / Power Shards neste nó' : 'Overclock / Power Shards'}
                                  className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-cyan-300 cursor-pointer focus:outline-none"
                                >
                                  <option value={50}>50%</option>
                                  <option value={100}>100%</option>
                                  <option value={150}>150% ⚡1</option>
                                  <option value={200}>200% ⚡2</option>
                                  <option value={250}>250% ⚡3</option>
                                </select>
                              </div>

                              {/* Live per-node output line */}
                              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5">
                                <span className="flex items-center gap-1">
                                  <span className="text-emerald-400 font-semibold">
                                    {g.count > 1
                                      ? `${g.count}× ${ratePerNode}${isSolid ? '/m' : ' m³/m'}`
                                      : `${ratePerNode}${isSolid ? '/m' : ' m³/m'}`}
                                  </span>
                                  {beltCapped && (
                                    <span
                                      title={
                                        isPt
                                          ? `Limitado pela Esteira Mk.${profile.maxBeltMk} (${getBeltCapacity(profile.maxBeltMk)}/m)`
                                          : `Capped by Belt Mk.${profile.maxBeltMk}`
                                      }
                                      className="text-amber-400"
                                    >
                                      (cap Mk.{isSolid ? profile.maxBeltMk : profile.maxPipeMk})
                                    </span>
                                  )}
                                </span>
                                {groups.length > 1 && (
                                  <button
                                    onClick={() =>
                                      commitNodeGroups(
                                        rl,
                                        groups.filter((item) => item.id !== g.id)
                                      )
                                    }
                                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                                  >
                                    {isPt ? 'remover' : 'remove'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        <div className="flex items-center justify-between pt-0.5 text-[10px] font-mono">
                          <button
                            onClick={() =>
                              commitNodeGroups(rl, [
                                ...groups,
                                {
                                  id: `ng-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                                  count: 1,
                                  purity: 'impure',
                                  minerMk: groups[groups.length - 1]?.minerMk ?? profile.maxMinerMk,
                                  clockPercent: groups[groups.length - 1]?.clockPercent ?? 100,
                                },
                              ])
                            }
                            className="text-sky-400 hover:text-sky-300 flex items-center gap-0.5 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            {isPt ? 'Outro nó (misturar pureza/OC)' : 'Add node group'}
                          </button>
                          <span className="text-slate-500">
                            {totalNodes} {isPt ? 'nó(s)' : 'node(s)'}
                            {totalShards > 0 ? ` · ⚡${totalShards}` : ''}
                          </span>
                        </div>
                      </div>
                    ) : (
                      /* Legacy/Manual rate mode with 1-click upgrade to Node Builder */
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step={30}
                            value={rl.maxPerMin}
                            onChange={(e) =>
                              setResourceLimit({
                                ...rl,
                                maxPerMin: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right font-mono text-xs text-sky-300 focus:outline-none"
                          />
                          <button
                            onClick={() => commitNodeGroups(rl, getEditableGroups(rl))}
                            className="px-2 py-1 rounded bg-sky-500/15 border border-sky-500/40 text-[10px] font-mono text-sky-300 hover:bg-sky-500/25 cursor-pointer shrink-0"
                          >
                            {isPt ? 'Configurar nós' : 'Configure nodes'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. EXTERNAL BELTS / CROSS-FACTORY IMPORTS */}
        <section>
          <div className="flex items-center justify-between mb-1.5">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400" />
              {isPt ? 'Esteiras Prontas / Importadas' : 'External Belt Inputs'}
            </h3>
            <button
              onClick={() => setQuickAddOpen(true, 'external')}
              className="text-[10.5px] font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              {isPt ? 'Esteira' : 'Belt'}
            </button>
          </div>

          {activeFactory.externalInputs.length > 0 && (
            <div className="space-y-1.5 mb-2">
              {activeFactory.externalInputs.map((ext) => {
                const it = GAME_DATA.items[ext.itemId];
                return (
                  <div
                    key={ext.itemId}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-emerald-950/30 border border-emerald-500/30 text-xs"
                  >
                    <span className="text-emerald-200 truncate flex items-center gap-1.5">
                      <ItemIcon itemId={ext.itemId} size={13} className="shrink-0" />
                      {t(it?.name, locale)}
                    </span>
                    <div className="flex items-center gap-1 font-mono text-emerald-300 shrink-0">
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={ext.ratePerMin}
                        onChange={(e) =>
                          addExternalInput(
                            ext.itemId,
                            Math.max(0.1, Number(e.target.value) || 0.1),
                            ext.sourceFactoryId
                          )
                        }
                        className="w-14 bg-slate-950/80 border border-emerald-500/40 rounded px-1 py-0.5 text-right text-[11px] text-emerald-300 focus:outline-none"
                      />
                      <span className="text-[10px]">/m</span>
                      <button
                        onClick={() => removeExternalInput(ext.itemId)}
                        className="text-slate-400 hover:text-rose-400 cursor-pointer ml-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {crossFactorySupplies.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {crossFactorySupplies.slice(0, 5).map((sup) => {
                const it = GAME_DATA.items[sup.itemId];
                const already = activeFactory.externalInputs.some((e) => e.itemId === sup.itemId);
                if (already) return null;
                return (
                  <button
                    key={`${sup.factoryId}-${sup.itemId}`}
                    onClick={() => addExternalInput(sup.itemId, sup.ratePerMin, sup.factoryId)}
                    title={sup.factoryName}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 hover:border-emerald-500/50 text-slate-400 hover:text-emerald-300 cursor-pointer"
                  >
                    + {t(it?.name, locale)} ({sup.ratePerMin}/m)
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. OPTIMIZATION, OVERCLOCK & SOMERSLOOPS */}
        <section className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2.5">
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
              {isPt ? 'Objetivo da Otimização' : 'Optimization Objective'}
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'resources', label: isPt ? 'Min Minério' : 'Min Ore' },
                  { id: 'power', label: isPt ? 'Min Energia' : 'Min Power' },
                  { id: 'machines', label: isPt ? 'Min Máqs' : 'Min Bldgs' },
                ] as { id: OptimizeObjective; label: string }[]
              ).map((o) => (
                <button
                  key={o.id}
                  onClick={() => setObjective(o.id)}
                  className={`py-1 px-1.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                    activeFactory.objective === o.id
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Instant toggles for Overclock (Power Shards) and Somersloops */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => setProfile({ allowOverclock: !profile.allowOverclock })}
              className={`px-2 py-1.5 rounded-md text-[10.5px] font-mono font-semibold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                profile.allowOverclock
                  ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                  : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
              }`}
            >
              <span>⚡</span>
              <span>Overclock</span>
            </button>
            <button
              onClick={() => setProfile({ allowSomersloops: !profile.allowSomersloops })}
              className={`px-2 py-1.5 rounded-md text-[10.5px] font-mono font-semibold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                profile.allowSomersloops
                  ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                  : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
              }`}
            >
              <span>🌀</span>
              <span>Somersloops</span>
            </button>
          </div>

          <label className="flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer">
            <span>{isPt ? 'Auto-Underclock equilibrado' : 'Balanced Auto-Underclock'}</span>
            <input
              type="checkbox"
              checked={activeFactory.autoUnderclock}
              onChange={(e) =>
                updateActiveFactory((f) => ({ ...f, autoUnderclock: e.target.checked }))
              }
              className="accent-amber-500 w-3.5 h-3.5"
            />
          </label>

          {hasOilChain && (
            <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono font-semibold uppercase tracking-wider text-amber-300">
                  🛢️ {isPt ? 'Resíduos de Petróleo' : 'Oil Residue Control'}
                </span>
                {hasLiquidDeadlock ? (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-[9px] font-mono font-bold text-rose-300">
                    {isPt ? 'TRAVA LÍQUIDA!' : 'FLUID LOCK!'}
                  </span>
                ) : activeOilMode !== 'allow' ? (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[9px] font-mono font-bold text-emerald-300">
                    {isPt ? '✓ 0 RESÍDUO' : '✓ 0 RESIDUE'}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-1">
                {OIL_MODE_OPTIONS.map((opt) => {
                  const active = activeOilMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      title={isPt ? opt.descPt : opt.descEn}
                      onClick={() =>
                        updateActiveFactory((f) => ({ ...f, oilByproductMode: opt.mode }))
                      }
                      className={`${opt.span2 ? 'col-span-2' : ''} px-2 py-1.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                        active
                          ? opt.mode === 'allow'
                            ? 'bg-slate-800 border-slate-500 text-slate-100'
                            : 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {isPt ? opt.labelPt : opt.labelEn}
                    </button>
                  );
                })}
              </div>

              <p className="text-[10px] leading-snug text-slate-400">
                {isPt
                  ? OIL_MODE_OPTIONS.find((o) => o.mode === activeOilMode)?.descPt
                  : OIL_MODE_OPTIONS.find((o) => o.mode === activeOilMode)?.descEn}
              </p>

              {activeOilMode !== 'recycle-all' && (
                <label className="flex items-center justify-between gap-2 text-[11px] text-sky-200 cursor-pointer pt-1 border-t border-slate-800/80">
                  <span>
                    {isPt
                      ? '♻️ Reaproveitar Resina Polimérica'
                      : '♻️ Recycle Polymer Resin (+Water)'}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(activeFactory.consumePolymerResin)}
                    onChange={(e) =>
                      updateActiveFactory((f) => ({
                        ...f,
                        consumePolymerResin: e.target.checked,
                      }))
                    }
                    className="accent-sky-400 w-3.5 h-3.5"
                  />
                </label>
              )}
            </div>
          )}

          {(hasNuclearTarget || profile.maxTier >= 8) && (
            <label className="flex items-center justify-between gap-2 text-xs text-emerald-300 cursor-pointer">
              <span>{isPt ? '☢️ Lixo Nuclear Zero (Reprocessar)' : '☢️ Zero Nuclear Waste (Reprocess)'}</span>
              <input
                type="checkbox"
                checked={Boolean(activeFactory.zeroNuclearWaste)}
                onChange={(e) =>
                  updateActiveFactory((f) => ({ ...f, zeroNuclearWaste: e.target.checked }))
                }
                className="accent-emerald-500 w-3.5 h-3.5"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => {
                setMobileSidebarOpen(false);
                setActiveTab('compare');
              }}
              className="py-1.5 px-2 rounded-md bg-gradient-to-r from-purple-600/25 to-sky-600/25 hover:from-purple-600/40 hover:to-sky-600/40 border border-purple-500/40 text-[10.5px] font-semibold text-purple-100 flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Wand2 className="w-3 h-3 text-purple-300 shrink-0" />
              <span>{isPt ? 'Shards & Loops' : 'Optimize'}</span>
            </button>
            <button
              onClick={() => {
                setMobileSidebarOpen(false);
                setActiveTab('site');
              }}
              className="py-1.5 px-2 rounded-md bg-gradient-to-r from-amber-600/25 to-emerald-600/25 hover:from-amber-600/40 hover:to-emerald-600/40 border border-amber-500/40 text-[10.5px] font-semibold text-amber-100 flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <span>📍</span>
              <span>{isPt ? 'Plano de Fábrica' : 'Site Plan'}</span>
            </button>
          </div>
        </section>

        {/* 5. LIVE TELEMETRY & RESOURCE NODE TRANSLATOR */}
        {solveResult && solveResult.status === 'optimal' && (
          <section className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase">
                  {isPt ? 'Energia Líquida' : 'Net Power'}
                </div>
                <div
                  className={`text-sm font-mono font-bold mt-0.5 ${
                    solveResult.netPowerMW >= 0 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {solveResult.netPowerMW >= 0 ? '+' : ''}
                  {solveResult.netPowerMW.toFixed(1)} MW
                </div>
                {solveResult.totalPowerProductionMW > 0 && (
                  <div className="text-[9.5px] font-mono text-slate-400 mt-0.5">
                    +{Math.round(solveResult.totalPowerProductionMW)} / -{Math.round(solveResult.totalPowerConsumptionMW)} MW
                  </div>
                )}
                {solveResult.peakPowerConsumptionMW > solveResult.totalPowerConsumptionMW + 10 && (
                  <div className="text-[9.5px] font-mono text-rose-300 mt-0.5">
                    {isPt ? 'Pico:' : 'Peak:'} {Math.round(solveResult.peakPowerConsumptionMW)} MW
                    {solveResult.recommendedBatteries > 0
                      ? ` · 🔋${solveResult.recommendedBatteries}`
                      : ''}
                  </div>
                )}
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center justify-between">
                  <span>{isPt ? 'Máquinas' : 'Machines'}</span>
                  {builtCount > 0 && (
                    <span className="text-emerald-400">
                      {builtCount}/{solveResult.totalMachines}
                    </span>
                  )}
                </div>
                <div className="text-sm font-mono font-bold text-slate-100 mt-0.5 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  {solveResult.totalMachines}
                </div>
                {(solveResult.totalPowerShards > 0 || solveResult.totalSomersloops > 0) && (
                  <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono">
                    {solveResult.totalPowerShards > 0 && (
                      <span className="text-sky-300">⚡{solveResult.totalPowerShards}</span>
                    )}
                    {solveResult.totalSomersloops > 0 && (
                      <span className="text-purple-300">🌀{solveResult.totalSomersloops}</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {solveResult.awesomeSinkPointsPerMin > 0 && (
              <div className="px-2.5 py-1.5 rounded-md bg-purple-950/30 border border-purple-500/30 flex items-center justify-between text-[11px] font-mono">
                <span className="text-purple-300 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> AWESOME Sink
                </span>
                <span className="text-purple-200 font-semibold">
                  {solveResult.awesomeSinkPointsPerMin.toLocaleString()} pts/m
                </span>
              </div>
            )}

            {/* Raw Resources + Node Translator */}
            {solveResult.rawResources.length > 0 && (
              <div>
                <h4 className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                  {isPt ? 'Consumo de Recursos Brutos' : 'Raw Resources Used'}
                </h4>
                <div className="space-y-1.5">
                  {solveResult.rawResources.map((rr) => {
                    const it = GAME_DATA.items[rr.itemId];
                    const isFluid = it?.form !== 'solid';
                    const cap = isFluid
                      ? getPipeCapacity(profile.maxPipeMk)
                      : getBeltCapacity(profile.maxBeltMk);
                    const lines = Math.ceil(rr.ratePerMin / cap - 1e-6);
                    const customLim = activeFactory.resourceLimits.find(
                      (r) => r.itemId === rr.itemId && r.customNodes && r.customNodes.length > 0
                    );
                    const nodeOpts = translateResourceNodes(
                      rr.itemId,
                      rr.ratePerMin,
                      profile.maxMinerMk,
                      profile.maxBeltMk,
                      profile.allowOverclock
                    );

                    return (
                      <div
                        key={rr.itemId}
                        onMouseEnter={() => setHighlightedItemId(rr.itemId)}
                        onMouseLeave={() => setHighlightedItemId(null)}
                        className="p-2 rounded bg-slate-900/80 border border-slate-800 hover:border-amber-500/40 transition-colors"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-medium text-slate-200">
                            <ItemIcon itemId={rr.itemId} size={14} className="shrink-0" />
                            {t(it?.name, locale)}
                          </span>
                          <span className="font-mono text-amber-300 font-semibold">
                            {rr.ratePerMin.toFixed(1)} {isFluid ? 'm³/m' : '/m'}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400">
                          <span>
                            {lines}× {isFluid ? `Pipe Mk.${profile.maxPipeMk}` : `Belt Mk.${profile.maxBeltMk}`}
                          </span>
                          {customLim ? (
                            <span className="text-emerald-300/90 truncate ml-2">
                              {isPt ? 'Usando seus nós' : 'Using custom nodes'}
                            </span>
                          ) : (
                            nodeOpts[0] && (
                              <span className="text-sky-300/90 truncate ml-2">{nodeOpts[0].label}</span>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Fluid & Logistics Warnings */}
            {solveResult.warnings.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  {isPt ? 'Alertas de Engenharia' : 'Engineering Alerts'}
                </h4>
                {solveResult.warnings.map((w, idx) => {
                  const isDeadlock = w.code === 'FLUID_BYPRODUCT_DEADLOCK';
                  return (
                    <div
                      key={`${w.code}-${idx}`}
                      onMouseEnter={() => setHighlightedItemId(w.itemId)}
                      onMouseLeave={() => setHighlightedItemId(null)}
                      className={`p-2 rounded-md border text-[11px] leading-snug space-y-2 ${
                        isDeadlock
                          ? 'bg-rose-950/45 border-rose-500/50 text-rose-100'
                          : w.severity === 'warn'
                          ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                          : 'bg-sky-950/35 border-sky-500/30 text-sky-200'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {isDeadlock ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                        ) : w.severity === 'warn' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        ) : (
                          <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                        )}
                        <span>{t(w.message, locale)}</span>
                      </div>

                      {isDeadlock && profile.maxTier >= 5 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveFactory((f) => ({ ...f, oilByproductMode: 'fuel-power' }))
                            }
                            className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/50 text-[10px] font-mono font-semibold text-emerald-200 cursor-pointer"
                          >
                            {isPt ? '🔥 Virar Energia (+MW)' : '🔥 Burn as Fuel (+MW)'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveFactory((f) => ({ ...f, oilByproductMode: 'coke-sink' }))
                            }
                            className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-[10px] font-mono font-semibold text-amber-200 cursor-pointer"
                          >
                            {isPt ? '🪨 Virar Coque (Sink)' : '🪨 Make Coke (Sink)'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveFactory((f) => ({ ...f, oilByproductMode: 'coke-power' }))
                            }
                            className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/50 text-[10px] font-mono font-semibold text-sky-200 cursor-pointer"
                          >
                            {isPt ? '⚡ Coque → MW' : '⚡ Coke → MW'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveFactory((f) => ({ ...f, oilByproductMode: 'recycle-all' }))
                            }
                            className="px-2 py-1 rounded bg-purple-500/20 hover:bg-purple-500/35 border border-purple-500/50 text-[10px] font-mono font-semibold text-purple-200 cursor-pointer"
                          >
                            {isPt ? '♻️ Loop Total' : '♻️ Recycle All'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {solveResult && solveResult.status === 'infeasible' && (
          <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 space-y-1">
            <div className="font-semibold flex items-center gap-1.5 text-rose-300">
              <AlertTriangle className="w-4 h-4" />
              {isPt ? 'Sem solução com o perfil atual' : 'Infeasible under current profile'}
            </div>
            <p className="text-[11px] text-rose-200/80 leading-relaxed">
              {isPt
                ? 'Verifique se o Tier/Fase do seu perfil já liberou as máquinas/receitas para este item ou se algum recurso está limitado abaixo do necessário.'
                : solveResult.errorMessage}
            </p>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
