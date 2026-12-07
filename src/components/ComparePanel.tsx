import React, { useEffect, useState } from 'react';
import {
  Check,
  GitCompare,
  Play,
  RotateCcw,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import { solveFactory } from '../engine/solver';
import {
  findTopAlternateRecipes,
  optimizePowerShards,
  optimizeSomersloops,
  type AlternateSuggestion,
  type ShardOptimizationResult,
  type SomersloopOptimizationResult,
} from '../engine/optimizer';
import { calculateFactoryFootprintAndBom } from '../engine/footprint';
import { usePlannerStore } from '../store/usePlannerStore';
import type { SolveResult } from '../types/game';

interface ScenarioRow {
  id: string;
  label: string;
  description: string;
  result: SolveResult;
  foundations: number;
  rawOre: number;
}

export const ComparePanel: React.FC = () => {
  const {
    locale,
    profile,
    setProfile,
    toggleAlternateRecipe,
    factories,
    activeFactoryId,
    applyOptimizerPatch,
    resetOptimizerOverrides,
    setActiveTab,
  } = usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ScenarioRow[]>([]);

  // Optimizer Budgets & Live Results
  const [sloopBudget, setSloopBudget] = useState<number>(Math.max(2, profile.maxSomersloops || 4));
  const [shardBudget, setShardBudget] = useState<number>(6);
  const [sloopRes, setSloopRes] = useState<SomersloopOptimizationResult | null>(null);
  const [shardRes, setShardRes] = useState<ShardOptimizationResult | null>(null);
  const [altSuggestions, setAltSuggestions] = useState<AlternateSuggestion[]>([]);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const runAllAnalyses = async () => {
    if (activeFactory.targets.length === 0) {
      setRows([]);
      setSloopRes(null);
      setShardRes(null);
      setAltSuggestions([]);
      return;
    }
    setLoading(true);
    try {
      const phaseAlts = Object.values(GAME_DATA.recipes)
        .filter((r) => r.isAlternate && r.tier <= profile.maxTier)
        .map((r) => r.id);

      const scenarios = [
        {
          id: 'current',
          label: isPt ? 'Cenário Atual (Seu Perfil)' : 'Current Profile (Baseline)',
          description: isPt
            ? `Tier ${profile.maxTier} · Belt Mk.${profile.maxBeltMk} · ${profile.unlockedAlternates.length} alternativas`
            : `Tier ${profile.maxTier} · Belt Mk.${profile.maxBeltMk} · ${profile.unlockedAlternates.length} alternates`,
          cfg: activeFactory,
          prof: profile,
        },
        {
          id: 'all-phase-alts',
          label: isPt ? 'Com Todas Alternativas do Tier' : 'With All Tier Alternates',
          description: isPt
            ? `Simula todas as ${phaseAlts.length} receitas alternativas até Tier ${profile.maxTier}`
            : `Simulates all ${phaseAlts.length} alternates up to Tier ${profile.maxTier}`,
          cfg: activeFactory,
          prof: { ...profile, unlockedAlternates: phaseAlts },
        },
        {
          id: 'min-power',
          label: isPt ? 'Otimizado p/ Menor Energia' : 'Optimized for Min Power',
          description: isPt ? 'Prioriza menor consumo em MW' : 'Prioritizes lowest MW draw',
          cfg: { ...activeFactory, objective: 'power' as const },
          prof: profile,
        },
        {
          id: 'min-machines',
          label: isPt ? 'Otimizado p/ Menos Máquinas' : 'Optimized for Min Machines',
          description: isPt ? 'Prioriza fábrica mais compacta' : 'Prioritizes smallest machine count',
          cfg: { ...activeFactory, objective: 'machines' as const },
          prof: profile,
        },
      ];

      const computed: ScenarioRow[] = [];
      for (const sc of scenarios) {
        const res = await solveFactory(sc.cfg, sc.prof);
        const fp =
          res.status === 'optimal'
            ? calculateFactoryFootprintAndBom(res, sc.prof)
            : null;
        const rawOre = res.rawResources
          .filter((r) => r.itemId !== 'Desc_Water_C')
          .reduce((s, r) => s + r.ratePerMin, 0);
        computed.push({
          id: sc.id,
          label: sc.label,
          description: sc.description,
          result: res,
          foundations: fp?.totalFoundations ?? 0,
          rawOre: Number(rawOre.toFixed(1)),
        });
      }
      setRows(computed);

      const [sloopOpt, shardOpt, alts] = await Promise.all([
        optimizeSomersloops(activeFactory, profile, sloopBudget),
        optimizePowerShards(activeFactory, profile, shardBudget),
        findTopAlternateRecipes(activeFactory, profile, 5),
      ]);
      setSloopRes(sloopOpt);
      setShardRes(shardOpt);
      setAltSuggestions(alts);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAllAnalyses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactoryId, sloopBudget, shardBudget, profile.unlockedAlternates.length]);

  const base = rows[0];

  const deltaBadge = (val: number, baseVal: number, unit = '', invertGood = false) => {
    const diff = val - baseVal;
    if (Math.abs(diff) < 0.05) return <span className="text-slate-500">—</span>;
    const good = invertGood ? diff > 0 : diff < 0;
    return (
      <span className={good ? 'text-emerald-400' : 'text-rose-400'}>
        {diff > 0 ? '+' : ''}
        {Number(diff.toFixed(1))}
        {unit}
      </span>
    );
  };

  const handleApplySloops = () => {
    if (!sloopRes) return;
    setProfile({
      allowSomersloops: true,
      maxSomersloops: Math.max(profile.maxSomersloops, sloopRes.totalLoopsUsed),
    });
    applyOptimizerPatch({ somersloopOverrides: sloopRes.recommendedOverrides });
    setAppliedBanner(
      isPt
        ? `Aplicados ${sloopRes.totalLoopsUsed} Somersloops! Abrindo diagrama atualizado...`
        : `Applied ${sloopRes.totalLoopsUsed} Somersloops! Opening updated diagram...`
    );
    setTimeout(() => {
      setAppliedBanner(null);
      setActiveTab('diagram');
    }, 650);
  };

  const handleApplyShards = () => {
    if (!shardRes) return;
    setProfile({ allowOverclock: true, maxClockPercent: Math.max(profile.maxClockPercent, 250) });
    applyOptimizerPatch({
      clockOverrides: shardRes.recommendedClockOverrides,
      autoUnderclock: true,
    });
    setAppliedBanner(
      isPt
        ? `Aplicados ${shardRes.totalShardsUsed} Power Shards (-${shardRes.machinesSaved} máquinas)!`
        : `Applied ${shardRes.totalShardsUsed} Power Shards (-${shardRes.machinesSaved} machines)!`
    );
    setTimeout(() => {
      setAppliedBanner(null);
      setActiveTab('diagram');
    }, 650);
  };

  const handleResetOverrides = () => {
    resetOptimizerOverrides();
    setAppliedBanner(
      isPt
        ? 'Todos os overclocks e somersloops manuais desta fábrica foram zerados!'
        : 'All manual overclocks and somersloops reset!'
    );
    setTimeout(() => setAppliedBanner(null), 1800);
  };

  const activeOverridesCount =
    Object.values(activeFactory.clockOverrides).filter((c) => c > 100).length +
    Object.values(activeFactory.somersloopOverrides).filter((l) => l > 0).length;

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f14]">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-purple-400" />
              {isPt
                ? `Otimizador & Comparador — ${activeFactory.name}`
                : `Optimizer & Strategy Compare — ${activeFactory.name}`}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Otimize automaticamente onde colocar seus Somersloops e Power Shards com cálculo real do solver LP, descubra as melhores receitas alternativas e compare estratégias.'
                : 'Automatically optimize Somersloop & Power Shard placement with the LP solver, discover top alternate recipes, and compare strategies side-by-side.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeOverridesCount > 0 && (
              <button
                onClick={handleResetOverrides}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isPt ? 'Zerar Shards/Loops' : 'Reset Shards/Loops'}
              </button>
            )}
            <button
              onClick={runAllAnalyses}
              disabled={loading}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {loading ? (isPt ? 'Calculando...' : 'Running...') : isPt ? 'Recalcular' : 'Re-run'}
            </button>
          </div>
        </div>

        {appliedBanner && (
          <div className="px-4 py-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 text-xs font-medium flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400" />
            {appliedBanner}
          </div>
        )}

        {/* SECTION 1: SOMERSLOOP & POWER SHARD AUTO-OPTIMIZERS */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 1A. SOMERSLOOP OPTIMIZER */}
          <div className="p-4 rounded-xl bg-gradient-to-b from-purple-950/25 to-slate-900/90 border border-purple-500/35 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-purple-200 flex items-center gap-1.5">
                  <span>🌀</span>
                  {isPt ? 'Otimizador de Somersloops' : 'Somersloop Optimizer'}
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {isPt
                    ? 'Encontra os estágios finais de maior impacto (até 2× saída / -50% minério).'
                    : 'Finds highest-leverage downstream stages (up to 2× output / -50% ore).'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-950 border border-purple-500/40 rounded-lg px-2 py-1 shrink-0">
                <span className="text-[10px] font-mono text-purple-300">Loops:</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={sloopBudget}
                  onChange={(e) => setSloopBudget(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
                  className="w-11 bg-transparent text-right font-mono text-xs font-bold text-purple-100 focus:outline-none"
                />
              </div>
            </div>

            {sloopRes && sloopRes.steps.length > 0 ? (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">
                      {sloopRes.outputGainPct > 0.5
                        ? isPt
                          ? 'GANHO SAÍDA'
                          : 'OUTPUT GAIN'
                        : isPt
                        ? 'MINÉRIO SALVO'
                        : 'ORE SAVED'}
                    </div>
                    <div className="text-sm font-bold text-emerald-400 mt-0.5">
                      {sloopRes.outputGainPct > 0.5
                        ? `+${sloopRes.outputGainPct}%`
                        : `-${sloopRes.oreSavedPct}%`}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">{isPt ? 'MÁQUINAS' : 'MACHINES'}</div>
                    <div className="text-sm font-bold text-sky-300 mt-0.5">
                      {sloopRes.machinesSaved >= 0 ? `-${sloopRes.machinesSaved}` : `+${Math.abs(sloopRes.machinesSaved)}`}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">{isPt ? 'ENERGIA' : 'POWER'}</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        sloopRes.powerDeltaMW <= 0 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {sloopRes.powerDeltaMW >= 0 ? '+' : ''}
                      {sloopRes.powerDeltaMW} MW
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {sloopRes.steps.map((st, idx) => {
                    const rec = GAME_DATA.recipes[st.recipeId];
                    const mach = GAME_DATA.machines[st.machineId];
                    return (
                      <div
                        key={`${st.recipeId}-${idx}`}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-purple-500/25 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            {t(rec?.name, locale)}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {st.machinesAffected}× {t(mach?.name, locale)} · 🌀 {st.loopsPerMachine}/{st.maxSlots}{' '}
                            {isPt ? 'por máq' : 'each'} ({st.totalLoopsHere} total)
                          </div>
                        </div>
                        <span className="font-mono text-[10.5px] text-emerald-300 shrink-0">
                          {st.outputGainPerMin > 0.05
                            ? `+${st.outputGainPerMin}/m`
                            : `-${st.oreSavedPerMin}/m`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <button
                  onClick={handleApplySloops}
                  className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isPt
                    ? `Aplicar ${sloopRes.totalLoopsUsed} Somersloop(s) no Diagrama`
                    : `Apply ${sloopRes.totalLoopsUsed} Somersloop(s) to Diagram`}
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-500 py-4 text-center">
                {isPt
                  ? 'Nenhuma máquina elegível coube nesse limite de Somersloops (tente aumentar o número de Loops).'
                  : 'No eligible production stage fits within this Somersloop budget.'}
              </p>
            )}
          </div>

          {/* 1B. POWER SHARD COMPACTING OPTIMIZER */}
          <div className="p-4 rounded-xl bg-gradient-to-b from-sky-950/25 to-slate-900/90 border border-sky-500/35 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-sky-200 flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-sky-400" />
                  {isPt ? 'Otimizador de Power Shards (Overclock)' : 'Power Shard Optimizer (Overclock)'}
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {isPt
                    ? 'Elimina máquinas extras/fracionadas com o máximo de máquinas economizadas por Shard.'
                    : 'Eliminates fractional/excess machines maximizing machines saved per Power Shard.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-950 border border-sky-500/40 rounded-lg px-2 py-1 shrink-0">
                <span className="text-[10px] font-mono text-sky-300">Shards:</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={shardBudget}
                  onChange={(e) => setShardBudget(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                  className="w-11 bg-transparent text-right font-mono text-xs font-bold text-sky-100 focus:outline-none"
                />
              </div>
            </div>

            {shardRes && shardRes.steps.length > 0 ? (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">{isPt ? 'MÁQS SALVAS' : 'SAVED'}</div>
                    <div className="text-sm font-bold text-emerald-400 mt-0.5">
                      -{shardRes.machinesSaved} {isPt ? 'máqs' : 'bldgs'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">SHARDS</div>
                    <div className="text-sm font-bold text-sky-300 mt-0.5">
                      ⚡ {shardRes.totalShardsUsed}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                    <div className="text-[9.5px] text-slate-400">{isPt ? 'DELTA MW' : 'POWER DELTA'}</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        shardRes.powerDeltaMW <= 0 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {shardRes.powerDeltaMW >= 0 ? '+' : ''}
                      {shardRes.powerDeltaMW} MW
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {shardRes.steps.map((st) => {
                    const rec = GAME_DATA.recipes[st.recipeId];
                    const mach = GAME_DATA.machines[st.machineId];
                    return (
                      <div
                        key={st.recipeId}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-sky-500/25 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            {t(rec?.name, locale)}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {t(mach?.name, locale)}: {st.fromMachines}× →{' '}
                            <span className="text-emerald-300 font-bold">{st.toMachines}×</span> (até{' '}
                            {st.targetClockPercent}%)
                          </div>
                        </div>
                        <span className="font-mono text-[10.5px] text-sky-300 shrink-0">
                          ⚡{st.shardsUsed} → -{st.machinesSaved}×
                        </span>
                      </div>
                    );
                  })}
                </div>

                <button
                  onClick={handleApplyShards}
                  className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {isPt
                    ? `Compactar Fábrica com ${shardRes.totalShardsUsed} Power Shard(s)`
                    : `Compact Factory with ${shardRes.totalShardsUsed} Power Shard(s)`}
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-500 py-4 text-center">
                {isPt
                  ? 'Esta fábrica já está no mínimo de máquinas por estágio (ou precisa de mais Shards).'
                  : 'This factory is already compact at current shard budget.'}
              </p>
            )}
          </div>
        </div>

        {/* SECTION 2: TOP ALTERNATE RECIPES FOR THIS FACTORY */}
        {altSuggestions.length > 0 && (
          <div className="p-4 rounded-xl bg-slate-900/80 border border-amber-500/30 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                {isPt
                  ? `Melhores Receitas Alternativas para "${activeFactory.name}" (Tier ≤ ${profile.maxTier})`
                  : `Top Alternate Recipes for "${activeFactory.name}" (Tier ≤ ${profile.maxTier})`}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isPt
                  ? 'Simuladas uma a uma no solver LP — clique em Ativar para desbloquear no seu perfil e atualizar o diagrama na hora.'
                  : 'Individually simulated in the LP solver — click Enable to unlock in your profile immediately.'}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {altSuggestions.map((alt) => {
                const rec = GAME_DATA.recipes[alt.recipeId];
                const mach = rec ? GAME_DATA.machines[rec.machineId] : undefined;
                return (
                  <div
                    key={alt.recipeId}
                    className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        ★ {t(rec?.name, locale)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex flex-wrap gap-2">
                        <span>{t(mach?.name, locale)}</span>
                        {Math.abs(alt.oreDeltaPerMin) >= 0.1 && (
                          <span className={alt.oreDeltaPerMin < 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {alt.oreDeltaPerMin > 0 ? '+' : ''}
                            {alt.oreDeltaPerMin}/m {isPt ? 'minério' : 'ore'}
                          </span>
                        )}
                        {alt.machinesDelta !== 0 && (
                          <span className={alt.machinesDelta < 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {alt.machinesDelta > 0 ? '+' : ''}
                            {alt.machinesDelta} {isPt ? 'máqs' : 'bldgs'}
                          </span>
                        )}
                        {alt.outputDeltaPerMin > 0.05 && (
                          <span className="text-emerald-400">
                            +{alt.outputDeltaPerMin}/m {isPt ? 'saída' : 'out'}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => toggleAlternateRecipe(alt.recipeId)}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-[10.5px] font-semibold text-amber-200 shrink-0 cursor-pointer"
                    >
                      {isPt ? 'Ativar' : 'Enable'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION 3: A/B STRATEGY COMPARISON */}
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-slate-200 flex items-center gap-1.5">
            <GitCompare className="w-4 h-4 text-amber-400" />
            {isPt ? 'Comparador A/B de Estratégias' : 'A/B Strategy Comparison'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rows.map((row, idx) => (
              <div
                key={row.id}
                className={`p-4 rounded-xl border space-y-3 ${
                  idx === 0
                    ? 'bg-slate-900/90 border-amber-500/40'
                    : 'bg-slate-900/70 border-slate-800'
                }`}
              >
                <div>
                  <h3 className="text-sm font-bold text-slate-100">{row.label}</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{row.description}</p>
                </div>

                {row.result.status !== 'optimal' ? (
                  <div className="text-xs text-rose-400 font-mono">Status: {row.result.status}</div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
                      <div className="text-[10px] text-slate-500">{isPt ? 'MÁQUINAS' : 'MACHINES'}</div>
                      <div className="text-base font-bold text-slate-100 mt-0.5">
                        {row.result.totalMachines}
                      </div>
                      {idx > 0 && base && (
                        <div className="text-[10px]">
                          {deltaBadge(row.result.totalMachines, base.result.totalMachines)}
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
                      <div className="text-[10px] text-slate-500">{isPt ? 'CONSUMO (MW)' : 'POWER DRAW'}</div>
                      <div className="text-base font-bold text-amber-300 mt-0.5">
                        {row.result.totalPowerConsumptionMW.toFixed(1)} MW
                      </div>
                      {idx > 0 && base && (
                        <div className="text-[10px]">
                          {deltaBadge(
                            row.result.totalPowerConsumptionMW,
                            base.result.totalPowerConsumptionMW,
                            ' MW'
                          )}
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
                      <div className="text-[10px] text-slate-500">{isPt ? 'MINÉRIO BRUTO' : 'RAW ORE'}</div>
                      <div className="text-base font-bold text-sky-300 mt-0.5">
                        {row.rawOre}/m
                      </div>
                      {idx > 0 && base && (
                        <div className="text-[10px]">{deltaBadge(row.rawOre, base.rawOre, '/m')}</div>
                      )}
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
                      <div className="text-[10px] text-slate-500">{isPt ? 'FUNDAÇÕES' : 'FOUNDATIONS'}</div>
                      <div className="text-base font-bold text-slate-100 mt-0.5">
                        {row.foundations} F
                      </div>
                      {idx > 0 && base && (
                        <div className="text-[10px]">
                          {deltaBadge(row.foundations, base.foundations, ' F')}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
