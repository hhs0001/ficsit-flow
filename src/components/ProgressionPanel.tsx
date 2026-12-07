import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  FileUp,
  Search,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import {
  analyzeAlternateWhatIf,
  analyzeSomersloopImpact,
  type AlternateWhatIfResult,
  type SomersloopRecommendation,
} from '../engine/solver';
import { applySaveSummaryToProfile, importProgressionFromSave, type SaveImportSummary } from '../engine/saveImporter';
import { usePlannerStore } from '../store/usePlannerStore';
import type { SolveResult } from '../types/game';

interface ProgressionPanelProps {
  solveResult: SolveResult | undefined;
}

export const ProgressionPanel: React.FC<ProgressionPanelProps> = ({ solveResult }) => {
  const {
    locale,
    profile,
    setProfile,
    applyPhasePreset,
    toggleAlternateRecipe,
    factories,
    activeFactoryId,
  } = usePlannerStore();

  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const [altSearch, setAltSearch] = useState('');
  const [altFilter, setAltFilter] = useState<'all' | 'unlocked' | 'tier'>('tier');
  const [whatIfLoading, setWhatIfLoading] = useState(false);
  const [whatIfResults, setWhatIfResults] = useState<AlternateWhatIfResult[]>([]);
  const [sloopRecs, setSloopRecs] = useState<SomersloopRecommendation[]>([]);
  const [saveSummary, setSaveSummary] = useState<SaveImportSummary | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveLoading, setSaveLoading] = useState(false);
  const saveInputRef = useRef<HTMLInputElement>(null);

  const allAlternates = useMemo(() => {
    const q = altSearch.trim().toLowerCase();
    return Object.values(GAME_DATA.recipes)
      .filter((r) => r.isAlternate)
      .filter((r) => {
        if (altFilter === 'unlocked') return profile.unlockedAlternates.includes(r.id);
        if (altFilter === 'tier') return r.tier <= profile.maxTier;
        return true;
      })
      .filter(
        (r) =>
          !q ||
          r.name.en.toLowerCase().includes(q) ||
          r.name['pt-BR'].toLowerCase().includes(q) ||
          r.outputs.some((o) =>
            t(GAME_DATA.items[o.itemId]?.name, locale).toLowerCase().includes(q)
          )
      )
      .sort((a, b) => a.tier - b.tier || t(a.name, locale).localeCompare(t(b.name, locale)));
  }, [altSearch, altFilter, profile.unlockedAlternates, profile.maxTier, locale]);

  const runAnalyzers = async () => {
    if (!solveResult || solveResult.status !== 'optimal') return;
    setWhatIfLoading(true);
    try {
      const [alts, sloops] = await Promise.all([
        analyzeAlternateWhatIf(activeFactory, profile, solveResult, 16),
        analyzeSomersloopImpact(activeFactory, profile, solveResult),
      ]);
      setWhatIfResults(alts);
      setSloopRecs(sloops);
    } finally {
      setWhatIfLoading(false);
    }
  };

  const handleSaveUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveLoading(true);
    setSaveError(null);
    try {
      const buf = await file.arrayBuffer();
      const summary = await importProgressionFromSave(file.name, buf);
      setSaveSummary(summary);
      setProfile(applySaveSummaryToProfile(profile, summary));
    } catch (err: any) {
      setSaveError(err?.message || (isPt ? 'Falha ao ler arquivo .sav' : 'Failed to parse .sav file'));
    } finally {
      setSaveLoading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f14]">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header + Save Import */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-100">
              {isPt ? 'Meu Progresso & Limitações do Save' : 'Progression Profile & Constraints'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Configure exatamente o que você já liberou. O solver e o gerador de manifolds respeitam cada limite de Tier, Esteira, Cano e Receita Alternativa.'
                : 'Configure what you have unlocked. The LP solver and manifold layout engine strictly honor your Tier, Belt, Pipe, and Alternate Recipe constraints.'}
            </p>
          </div>

          <div>
            <button
              onClick={() => saveInputRef.current?.click()}
              disabled={saveLoading}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-200 cursor-pointer transition-colors"
            >
              <FileUp className="w-4 h-4 text-amber-400" />
              {saveLoading
                ? isPt
                  ? 'Lendo .sav...'
                  : 'Parsing .sav...'
                : isPt
                ? 'Importar progresso de arquivo .sav'
                : 'Auto-import from .sav file'}
            </button>
            <input
              ref={saveInputRef}
              type="file"
              accept=".sav"
              onChange={handleSaveUpload}
              className="hidden"
            />
          </div>
        </div>

        {saveSummary && (
          <div className="p-3.5 rounded-lg bg-emerald-950/35 border border-emerald-500/40 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold">{saveSummary.sessionName}</span> ({saveSummary.playDurationHours}h) —{' '}
              {isPt
                ? `Detectado: Fase ${saveSummary.detectedPhase} · Tier ${saveSummary.detectedTier} · Belt Mk.${saveSummary.detectedMaxBeltMk} · Pipe Mk.${saveSummary.detectedMaxPipeMk} · ${saveSummary.unlockedAlternates.length} receitas alternativas!`
                : `Detected: Phase ${saveSummary.detectedPhase} · Tier ${saveSummary.detectedTier} · Belt Mk.${saveSummary.detectedMaxBeltMk} · Pipe Mk.${saveSummary.detectedMaxPipeMk} · ${saveSummary.unlockedAlternates.length} alternate recipes!`}
            </div>
          </div>
        )}
        {saveError && (
          <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
            {saveError}
          </div>
        )}

        {/* Phase Quick Presets */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400">
            {isPt ? 'Preset Rápido por Fase do Space Elevator' : 'Quick Preset by Space Elevator Phase'}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {([1, 2, 3, 4, 5] as const).map((ph) => {
              const active = profile.phase === ph;
              return (
                <button
                  key={ph}
                  onClick={() => applyPhasePreset(ph)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-amber-500/15 border-amber-500/60 shadow-lg shadow-amber-500/10'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="text-xs font-mono font-bold text-amber-400">
                    {isPt ? `FASE ${ph}` : `PHASE ${ph}`}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {ph === 1
                      ? 'Tier 0–2 · Mk.2'
                      : ph === 2
                      ? 'Tier 3–4 · Mk.3'
                      : ph === 3
                      ? 'Tier 5–6 · Mk.4'
                      : ph === 4
                      ? 'Tier 7–8 · Mk.5'
                      : 'Tier 9 · Mk.6'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Granular Hardware Limits Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Max Tier */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                {isPt ? 'Tier Máximo Liberado' : 'Max Unlocked Tier'}
              </span>
              <span className="font-mono text-sm font-bold text-amber-400">Tier {profile.maxTier}</span>
            </div>
            <input
              type="range"
              min={0}
              max={9}
              value={profile.maxTier}
              onChange={(e) => setProfile({ maxTier: Number(e.target.value) })}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-500">
              <span>T0</span><span>T3</span><span>T5</span><span>T7</span><span>T9</span>
            </div>
          </div>

          {/* Max Belt Mk */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                {isPt ? 'Esteira Máxima (Belt)' : 'Max Conveyor Belt'}
              </span>
              <span className="font-mono text-xs text-amber-300">
                {GAME_DATA.belts.find((b) => b.mk === profile.maxBeltMk)?.capacity}/min
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {([1, 2, 3, 4, 5, 6] as const).map((mk) => (
                <button
                  key={mk}
                  onClick={() => setProfile({ maxBeltMk: mk })}
                  className={`py-1.5 rounded text-xs font-mono font-semibold cursor-pointer ${
                    profile.maxBeltMk === mk
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  Mk.{mk}
                </button>
              ))}
            </div>
          </div>

          {/* Max Pipe Mk & Miner Mk */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                {isPt ? 'Cano Máximo (Pipe)' : 'Max Pipeline'}
              </span>
              <div className="flex gap-1">
                {([1, 2] as const).map((mk) => (
                  <button
                    key={mk}
                    onClick={() => setProfile({ maxPipeMk: mk })}
                    className={`px-2.5 py-1 rounded text-xs font-mono font-semibold cursor-pointer ${
                      profile.maxPipeMk === mk
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-950 text-slate-400 border border-slate-800'
                    }`}
                  >
                    Mk.{mk} ({mk === 1 ? '300' : '600'})
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                {isPt ? 'Mineradora (Miner)' : 'Max Miner'}
              </span>
              <div className="flex gap-1">
                {([1, 2, 3] as const).map((mk) => (
                  <button
                    key={mk}
                    onClick={() => setProfile({ maxMinerMk: mk })}
                    className={`px-2.5 py-1 rounded text-xs font-mono font-semibold cursor-pointer ${
                      profile.maxMinerMk === mk
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-950 text-slate-400 border border-slate-800'
                    }`}
                  >
                    Mk.{mk}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Blueprint Designer Mk */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5">
            <span className="text-xs font-semibold text-slate-200 block">
              {isPt ? 'Blueprint Designer Liberado' : 'Blueprint Designer Tier'}
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((mk) => (
                <button
                  key={mk}
                  onClick={() => setProfile({ blueprintDesignerMk: mk })}
                  className={`py-1.5 rounded text-xs font-mono cursor-pointer ${
                    profile.blueprintDesignerMk === mk
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/50 font-semibold'
                      : 'bg-slate-950 text-slate-400 border border-slate-800'
                  }`}
                >
                  Mk.{mk} ({mk + 3}×{mk + 3})
                </button>
              ))}
            </div>
          </div>

          {/* Overclock & Somersloops */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.allowOverclock}
                  onChange={(e) => setProfile({ allowOverclock: e.target.checked })}
                  className="accent-sky-400 w-4 h-4"
                />
                <span className="font-semibold">
                  {isPt ? 'Permitir Overclock (Power Shards)' : 'Allow Overclocking (Power Shards)'}
                </span>
                {profile.allowOverclock && (
                  <span className="font-mono text-sky-300">até {profile.maxClockPercent}%</span>
                )}
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.allowSomersloops}
                  onChange={(e) => setProfile({ allowSomersloops: e.target.checked })}
                  className="accent-purple-400 w-4 h-4"
                />
                <span className="font-semibold">
                  {isPt ? 'Permitir Somersloops (2× produção)' : 'Allow Somersloops (2× output)'}
                </span>
              </label>
            </div>
            {profile.allowOverclock && (
              <input
                type="range"
                min={100}
                max={250}
                step={50}
                value={profile.maxClockPercent}
                onChange={(e) => setProfile({ maxClockPercent: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            )}

            {/* Alien Power Augmenter (Satisfactory 1.0/1.1 Global Grid Boost) */}
            <div className="pt-2.5 mt-1 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-purple-200">
                <span className="font-semibold">
                  ⚡ {isPt ? 'Alien Power Augmenter (Rede Global):' : 'Alien Power Augmenter (Global Grid):'}
                </span>
                <div className="flex items-center rounded border border-purple-500/40 bg-slate-950 overflow-hidden font-mono">
                  <button
                    onClick={() =>
                      setProfile({
                        alienPowerAugmenters: Math.max(0, (profile.alienPowerAugmenters ?? 0) - 1),
                      })
                    }
                    className="px-2 py-0.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="px-2.5 text-purple-200 font-bold">
                    {profile.alienPowerAugmenters ?? 0}×
                  </span>
                  <button
                    onClick={() =>
                      setProfile({
                        alienPowerAugmenters: Math.min(10, (profile.alienPowerAugmenters ?? 0) + 1),
                      })
                    }
                    className="px-2 py-0.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    +
                  </button>
                </div>
                {(profile.alienPowerAugmenters ?? 0) > 0 && (
                  <span className="text-[11px] font-mono text-emerald-300">
                    +{(profile.alienPowerAugmenters ?? 0) * 500} MW & +
                    {(profile.alienPowerAugmenters ?? 0) * (profile.alienPowerMatrixFueled ? 30 : 10)}%
                  </span>
                )}
              </div>

              {(profile.alienPowerAugmenters ?? 0) > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-purple-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(profile.alienPowerMatrixFueled)}
                    onChange={(e) => setProfile({ alienPowerMatrixFueled: e.target.checked })}
                    className="accent-purple-400 w-3.5 h-3.5"
                  />
                  <span>
                    {isPt ? 'Alimentado c/ Alien Power Matrix (+30%)' : 'Alien Power Matrix fueled (+30%)'}
                  </span>
                </label>
              )}
            </div>
          </div>
        </section>

        {/* Smart Analyzers: "What-If Alternates" + "Where to spend Somersloops" */}
        <section className="p-4 rounded-xl bg-gradient-to-br from-slate-900/90 to-slate-900/50 border border-amber-500/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                <Wand2 className="w-4 h-4" />
                {isPt
                  ? `Simulador Inteligente na Fábrica Atual ("${activeFactory.name}")`
                  : `Smart Upgrade Simulator for "${activeFactory.name}"`}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isPt
                  ? 'Descubra qual Receita Alternativa bloqueada traria o maior ganho e onde gastar seus Somersloops.'
                  : 'Find which locked Alternate Recipe gives the biggest savings and where to place Somersloops.'}
              </p>
            </div>
            <button
              onClick={runAnalyzers}
              disabled={whatIfLoading || !solveResult || solveResult.status !== 'optimal'}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer transition-colors"
            >
              {whatIfLoading
                ? isPt
                  ? 'Simulando...'
                  : 'Simulating...'
                : isPt
                ? 'Simular Melhorias Agora'
                : 'Run What-If Analysis'}
            </button>
          </div>

          {(whatIfResults.length > 0 || sloopRecs.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Top Locked Alternates */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-mono uppercase text-slate-400">
                  {isPt ? 'Top Receitas Alternativas para Caçar' : 'Best Locked Alternates to Hunt'}
                </h3>
                {whatIfResults.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isPt
                      ? 'Nenhuma receita alternativa bloqueada melhorou esta fábrica no Tier atual.'
                      : 'No locked alternate improved this factory at the current Tier.'}
                  </p>
                ) : (
                  whatIfResults.map((w) => (
                    <div
                      key={w.recipeId}
                      className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-semibold text-slate-100">
                          {t(w.recipeName, locale)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2 mt-0.5">
                          <span className={w.rawOreDelta < 0 ? 'text-emerald-400' : 'text-slate-400'}>
                            {w.rawOreDelta > 0 ? '+' : ''}{w.rawOreDelta} ore/m
                          </span>
                          <span className={w.machineDelta < 0 ? 'text-emerald-400' : 'text-slate-400'}>
                            {w.machineDelta > 0 ? '+' : ''}{w.machineDelta} máqs
                          </span>
                          <span className={w.powerDeltaMW < 0 ? 'text-emerald-400' : 'text-amber-300'}>
                            {w.powerDeltaMW > 0 ? '+' : ''}{w.powerDeltaMW} MW
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => toggleAlternateRecipe(w.recipeId)}
                        className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 cursor-pointer shrink-0"
                      >
                        {isPt ? 'Liberar' : 'Unlock'}
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Somersloop Optimizer */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-mono uppercase text-slate-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  {isPt ? 'Onde Gastar Somersloops (Maior Retorno)' : 'Best Places for Somersloops'}
                </h3>
                {sloopRecs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isPt
                      ? 'Nenhum bloco elegível para amplificação com Somersloop.'
                      : 'No eligible manufacturing blocks for Somersloop amplification.'}
                  </p>
                ) : (
                  sloopRecs.map((s) => (
                    <div
                      key={s.recipeId}
                      className="p-2.5 rounded-lg bg-purple-950/20 border border-purple-500/30 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-semibold text-purple-200">
                          {t(s.recipeName, locale)} ({t(s.machineName, locale)})
                        </div>
                        <div className="text-[11px] font-mono text-slate-300 mt-0.5 flex items-center gap-2">
                          <span className="text-emerald-400">-{s.rawOreSavedPerMin} ore/m</span>
                          <span className="text-emerald-400">-{s.machinesSaved} máqs</span>
                          <span className="text-amber-300">
                            <Zap className="w-3 h-3 inline" /> +{s.powerDeltaMW} MW
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono px-2 py-1 rounded bg-purple-500/20 text-purple-200 shrink-0">
                        {s.loopsToAdd} Loops
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* Alternate Recipes Manager */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-amber-400" />
              {isPt ? 'Receitas Alternativas (Hard Drives)' : 'Alternate Recipes (Hard Drives)'}
              <span className="text-xs font-mono text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded">
                {profile.unlockedAlternates.length} {isPt ? 'liberadas' : 'unlocked'}
              </span>
            </h2>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  value={altSearch}
                  onChange={(e) => setAltSearch(e.target.value)}
                  placeholder={isPt ? 'Filtrar receita ou item...' : 'Search recipe or item...'}
                  className="bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none w-44"
                />
              </div>

              {(
                [
                  { id: 'tier', label: isPt ? `Até Tier ${profile.maxTier}` : `Up to T${profile.maxTier}` },
                  { id: 'unlocked', label: isPt ? 'Liberadas' : 'Unlocked' },
                  { id: 'all', label: isPt ? 'Todas (113)' : 'All (113)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setAltFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                    altFilter === f.id
                      ? 'bg-slate-800 text-amber-300 border border-amber-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {allAlternates.map((r) => {
              const unlocked = profile.unlockedAlternates.includes(r.id);
              const mach = GAME_DATA.machines[r.machineId];
              return (
                <button
                  key={r.id}
                  onClick={() => toggleAlternateRecipe(r.id)}
                  className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                    unlocked
                      ? 'bg-emerald-950/25 border-emerald-500/50'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-100">
                      {t(r.name, locale)}
                    </div>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                        unlocked
                          ? 'bg-emerald-500 text-slate-950'
                          : 'border border-slate-600'
                      }`}
                    >
                      {unlocked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-1">
                    {t(mach?.name, locale)} · Tier {r.tier}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1.5 leading-relaxed">
                    {r.inputs.map((i) => `${i.perMinute}/m ${t(GAME_DATA.items[i.itemId]?.name, locale)}`).join(' + ')}
                    <span className="text-amber-400 mx-1">→</span>
                    <span className="text-slate-200">
                      {r.outputs.map((o) => `${o.perMinute}/m ${t(GAME_DATA.items[o.itemId]?.name, locale)}`).join(' + ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
