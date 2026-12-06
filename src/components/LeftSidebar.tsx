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
  Zap,
} from 'lucide-react';
import { GAME_DATA, getBeltCapacity, getMinerNormalRate, getPipeCapacity, t } from '../data/gameData';
import { translateResourceNodes } from '../engine/solver';
import { usePlannerStore } from '../store/usePlannerStore';
import { ItemIcon } from './GameIcon';
import type { OptimizeObjective, SolveResult } from '../types/game';

interface LeftSidebarProps {
  solveResult: SolveResult | undefined;
  solving: boolean;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({ solveResult, solving }) => {
  const {
    locale,
    profile,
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

  return (
    <aside className="w-80 xl:w-88 shrink-0 border-r border-slate-800/90 bg-[#0d131b] flex flex-col overflow-hidden select-none">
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
        {/* 1. Targets */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-amber-400" />
              {isPt ? 'Metas de Produção' : 'Production Targets'}
            </h3>
            <button
              onClick={() => setQuickAddOpen(true)}
              className="flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {isPt ? 'Adicionar' : 'Add'}
            </button>
          </div>

          {activeFactory.targets.length === 0 ? (
            <button
              onClick={() => setQuickAddOpen(true)}
              className="w-full py-5 border border-dashed border-slate-700 hover:border-amber-500/60 rounded-lg text-xs text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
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
                          <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <ItemIcon itemId={tg.itemId} size={15} className="shrink-0" />
                        )}
                        <span className="text-xs font-medium text-slate-100 truncate" title={label}>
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
                            ? 'Alternar entre Meta Fixa e Maximizar com os recursos disponíveis'
                            : 'Toggle Exact Target vs Maximize from available resources'
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono border cursor-pointer shrink-0 ${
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
                              ? `${solvedOut.ratePerMin.toFixed(1)}/m`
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

        {/* 2. Resource Limits (crucial for Maximize mode!) */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-sky-400" />
              {isPt ? 'Limites de Recursos' : 'Resource Limits'}
            </h3>
            <button
              onClick={() => setQuickAddOpen(true)}
              className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              + {isPt ? 'Limitar' : 'Cap'}
            </button>
          </div>

          {activeFactory.resourceLimits.length === 0 ? (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {isPt
                ? 'Sem limite manual (usa até o máximo do mapa). Adicione limites para usar o modo MAX.'
                : 'Unlimited raw nodes. Add resource caps here to drive MAX production mode.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {activeFactory.resourceLimits.map((rl) => {
                const it = GAME_DATA.items[rl.itemId];
                const isSolid = it?.form === 'solid';
                const minerNormal = getMinerNormalRate(profile.maxMinerMk);
                const beltCap = getBeltCapacity(profile.maxBeltMk);
                const purity = rl.purity ?? 'pure';
                const perNode = Math.min(
                  beltCap,
                  minerNormal * (purity === 'pure' ? 2 : purity === 'impure' ? 0.5 : 1)
                );
                const nodesEst = rl.nodeCount ?? Math.max(1, Math.round(rl.maxPerMin / Math.max(1, perNode)));

                return (
                  <div
                    key={rl.itemId}
                    className="p-2 rounded bg-slate-900 border border-slate-800 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-200 truncate flex items-center gap-1.5 font-medium">
                        <ItemIcon itemId={rl.itemId} size={13} className="shrink-0" />
                        {t(it?.name, locale)}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min={0}
                          step={30}
                          value={rl.maxPerMin}
                          onChange={(e) =>
                            setResourceLimit({
                              ...rl,
                              nodeCount: undefined,
                              maxPerMin: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs text-sky-300 focus:outline-none"
                        />
                        <span className="text-[10px] font-mono text-slate-500">/m</span>
                        <button
                          onClick={() => removeResourceLimit(rl.itemId)}
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {isSolid && (
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4].map((cnt) => (
                            <button
                              key={cnt}
                              onClick={() =>
                                setResourceLimit({
                                  ...rl,
                                  nodeCount: cnt,
                                  purity,
                                  maxPerMin: cnt * perNode,
                                })
                              }
                              className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                nodesEst === cnt
                                  ? 'bg-sky-500/25 text-sky-200 border border-sky-500/40'
                                  : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                              }`}
                            >
                              {cnt}×
                            </button>
                          ))}
                        </div>
                        <select
                          value={purity}
                          onChange={(e) => {
                            const nextP = e.target.value as 'impure' | 'normal' | 'pure';
                            const nextPerNode = Math.min(
                              beltCap,
                              minerNormal * (nextP === 'pure' ? 2 : nextP === 'impure' ? 0.5 : 1)
                            );
                            setResourceLimit({
                              ...rl,
                              purity: nextP,
                              nodeCount: nodesEst,
                              maxPerMin: nodesEst * nextPerNode,
                            });
                          }}
                          className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-amber-300 cursor-pointer focus:outline-none"
                        >
                          <option value="pure">{isPt ? 'Puro' : 'Pure'} ({Math.min(beltCap, minerNormal * 2)}/m)</option>
                          <option value="normal">Normal ({Math.min(beltCap, minerNormal)}/m)</option>
                          <option value="impure">{isPt ? 'Impuro' : 'Impure'} ({Math.min(beltCap, minerNormal * 0.5)}/m)</option>
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Cross-Factory Imports */}
        {(activeFactory.externalInputs.length > 0 || crossFactorySupplies.length > 0) && (
          <section>
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-2">
              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400" />
              {isPt ? 'Importar de Outra Fábrica' : 'Cross-Factory Imports'}
            </h3>

            {activeFactory.externalInputs.length > 0 && (
              <div className="space-y-1.5 mb-2">
                {activeFactory.externalInputs.map((ext) => {
                  const it = GAME_DATA.items[ext.itemId];
                  return (
                    <div
                      key={ext.itemId}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-emerald-950/30 border border-emerald-500/30 text-xs"
                    >
                      <span className="text-emerald-200 truncate">{t(it?.name, locale)}</span>
                      <div className="flex items-center gap-1.5 font-mono text-emerald-300">
                        <span>{ext.ratePerMin}/m</span>
                        <button
                          onClick={() => removeExternalInput(ext.itemId)}
                          className="text-slate-400 hover:text-rose-400 cursor-pointer"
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
                {crossFactorySupplies.slice(0, 6).map((sup) => {
                  const it = GAME_DATA.items[sup.itemId];
                  const already = activeFactory.externalInputs.some((e) => e.itemId === sup.itemId);
                  if (already) return null;
                  return (
                    <button
                      key={`${sup.factoryId}-${sup.itemId}`}
                      onClick={() => addExternalInput(sup.itemId, sup.ratePerMin, sup.factoryId)}
                      title={`${sup.factoryName}`}
                      className="text-[10px] font-mono px-2 py-1 rounded bg-slate-900 border border-slate-800 hover:border-emerald-500/50 text-slate-300 hover:text-emerald-300 cursor-pointer"
                    >
                      + {t(it?.name, locale)} ({sup.ratePerMin}/m)
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 4. Solver Options */}
        <section className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80 space-y-2.5">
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
        </section>

        {/* 5. Live Telemetry & Resource Node Translator */}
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
                  {solveResult.totalPowerShards > 0 && (
                    <span className="text-[10px] text-sky-400">
                      ({solveResult.totalPowerShards} Shards)
                    </span>
                  )}
                </div>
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
                  {isPt
                    ? `Recursos Brutos (Miner Mk.${profile.maxMinerMk})`
                    : `Raw Resources (Miner Mk.${profile.maxMinerMk})`}
                </h4>
                <div className="space-y-1.5">
                  {solveResult.rawResources.map((rr) => {
                    const it = GAME_DATA.items[rr.itemId];
                    const isFluid = it?.form !== 'solid';
                    const cap = isFluid
                      ? getPipeCapacity(profile.maxPipeMk)
                      : getBeltCapacity(profile.maxBeltMk);
                    const lines = Math.ceil(rr.ratePerMin / cap - 1e-6);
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
                          {nodeOpts[0] && (
                            <span className="text-sky-300/90 truncate ml-2">{nodeOpts[0].label}</span>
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
                {solveResult.warnings.map((w, idx) => (
                  <div
                    key={`${w.code}-${idx}`}
                    onMouseEnter={() => setHighlightedItemId(w.itemId)}
                    onMouseLeave={() => setHighlightedItemId(null)}
                    className={`p-2 rounded-md border text-[11px] leading-snug flex items-start gap-2 ${
                      w.severity === 'warn'
                        ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                        : 'bg-sky-950/35 border-sky-500/30 text-sky-200'
                    }`}
                  >
                    {w.severity === 'warn' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                    )}
                    <span>{t(w.message, locale)}</span>
                  </div>
                ))}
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
                ? 'Verifique se o Tier/Fase do seu perfil já liberou as máquinas/receitas para este item ou se algum recurso está limitado em 0.'
                : solveResult.errorMessage}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
