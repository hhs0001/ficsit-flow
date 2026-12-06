import React, { useState } from 'react';
import { Check, Compass, Plus, Rocket, Star, Zap } from 'lucide-react';
import { PHASE_GUIDES } from '../data/phaseGuide';
import { GAME_DATA, t } from '../data/gameData';
import { usePlannerStore } from '../store/usePlannerStore';

export const PhaseGuidePanel: React.FC = () => {
  const {
    locale,
    profile,
    applyPhasePreset,
    toggleAlternateRecipe,
    createFactory,
    addTarget,
    setActiveTab,
  } = usePlannerStore();

  const isPt = locale === 'pt-BR';
  const [selectedPhase, setSelectedPhase] = useState<1 | 2 | 3 | 4 | 5>(profile.phase);
  const guide = PHASE_GUIDES.find((p) => p.phase === selectedPhase) ?? PHASE_GUIDES[0];

  const handlePlanElevator = () => {
    createFactory(
      isPt ? `Elevador Fase ${guide.phase}` : `Phase ${guide.phase} Elevator`,
      guide.elevatorGoals.map((g, idx) => ({
        id: `el-${Date.now()}-${idx}`,
        kind: 'item',
        itemId: g.itemId,
        mode: 'exact',
        ratePerMin: g.suggestedRate,
      }))
    );
  };

  const handlePlanPower = () => {
    if (!guide.powerPreset) return;
    const rec = GAME_DATA.recipes[guide.powerPreset.recipeId];
    createFactory(
      isPt ? `Usina Fase ${guide.phase} (${guide.powerPreset.targetMW} MW)` : `Phase ${guide.phase} Power (${guide.powerPreset.targetMW} MW)`,
      [
        {
          id: `pw-${Date.now()}`,
          kind: 'power',
          itemId: rec?.inputs[0]?.itemId || 'Desc_Coal_C',
          powerRecipeId: guide.powerPreset.recipeId,
          mode: 'exact',
          ratePerMin: guide.powerPreset.targetMW,
        },
      ]
    );
  };

  const scaleBadge = (scale: 'high' | 'medium' | 'mall') => {
    if (scale === 'high')
      return {
        label: isPt ? 'Alta Escala' : 'High Scale',
        cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      };
    if (scale === 'medium')
      return {
        label: isPt ? 'Escala Média' : 'Medium Scale',
        cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
      };
    return {
      label: isPt ? 'Construção / Depósito' : 'Mall / Depot',
      cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    };
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f14]">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Compass className="w-5 h-5 text-amber-400" />
              {isPt ? 'O Que Priorizar por Fase do Satisfactory' : 'Phase-by-Phase Priority Guide'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Veja os gargalos reais, metas do Space Elevator, marcos de energia e as melhores receitas alternativas de cada fase.'
                : 'See Space Elevator goals, power milestones, automation scale advice, and top alternate recipes for each phase.'}
            </p>
          </div>
          <button
            onClick={() => applyPhasePreset(selectedPhase)}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-amber-300 cursor-pointer"
          >
            {isPt
              ? `Aplicar Fase ${selectedPhase} no Meu Perfil`
              : `Set My Profile to Phase ${selectedPhase}`}
          </button>
        </div>

        {/* Phase Selector Pills */}
        <div className="grid grid-cols-5 gap-2">
          {PHASE_GUIDES.map((pg) => {
            const active = pg.phase === selectedPhase;
            return (
              <button
                key={pg.phase}
                onClick={() => setSelectedPhase(pg.phase)}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                  active
                    ? 'bg-amber-500/15 border-amber-500/60'
                    : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="text-xs font-mono font-bold text-amber-400">
                  {isPt ? `FASE ${pg.phase}` : `PHASE ${pg.phase}`}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">{pg.tiers}</div>
              </button>
            );
          })}
        </div>

        {/* Selected Phase Summary Card */}
        <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-100">{t(guide.title, locale)}</h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">{t(guide.summary, locale)}</p>
          </div>

          <div className="p-3.5 rounded-lg bg-amber-950/25 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-200">
              <Zap className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block text-amber-300">
                  {isPt ? 'Marco de Energia da Fase' : 'Power Milestone'}
                </span>
                {t(guide.powerMilestone, locale)}
              </div>
            </div>
            {guide.powerPreset && (
              <button
                onClick={handlePlanPower}
                className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
              >
                {isPt ? 'Criar Fábrica de Energia' : 'Plan Power Plant'}
              </button>
            )}
          </div>
        </div>

        {/* Space Elevator Goals */}
        <section className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Rocket className="w-4 h-4 text-sky-400" />
              {isPt ? 'Peças do Elevador Espacial' : 'Space Elevator Deliverables'}
            </h3>
            <button
              onClick={handlePlanElevator}
              className="px-3 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-xs font-semibold text-sky-200 cursor-pointer"
            >
              {isPt ? '+ Planejar Todas em Nova Fábrica' : '+ Plan All in New Factory'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {guide.elevatorGoals.map((g) => {
              const it = GAME_DATA.items[g.itemId];
              return (
                <div
                  key={g.itemId}
                  className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{t(it?.name, locale)}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      {isPt ? 'Total:' : 'Total:'} <span className="text-slate-200">{g.totalRequired}</span> ·{' '}
                      {isPt ? 'Sugestão:' : 'Suggested:'} <span className="text-sky-300">{g.suggestedRate}/m</span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      addTarget({ kind: 'item', itemId: g.itemId, mode: 'exact', ratePerMin: g.suggestedRate });
                      setActiveTab('diagram');
                    }}
                    className="w-full py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-amber-300 font-medium cursor-pointer"
                  >
                    + {isPt ? 'Adicionar à fábrica atual' : 'Add to current factory'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Core Automation Priorities */}
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-100">
            {isPt ? 'Itens Mais Importantes para Automatizar Nesta Fase' : 'Most Important Items to Automate'}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {guide.priorities.map((p) => {
              const it = GAME_DATA.items[p.itemId];
              const badge = scaleBadge(p.scale);
              return (
                <div
                  key={p.itemId}
                  className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-100">{t(it?.name, locale)}</span>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-[11px] font-mono text-amber-300">
                        ~{p.recommendedRate}/min
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{t(p.note, locale)}</p>
                  </div>
                  <button
                    onClick={() => {
                      addTarget({ kind: 'item', itemId: p.itemId, mode: 'exact', ratePerMin: p.recommendedRate });
                      setActiveTab('diagram');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-semibold text-amber-200 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {isPt ? 'Planejar' : 'Plan'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top Alternate Recipes */}
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400" />
            {isPt ? 'Receitas Alternativas Mais Fortes Desta Fase' : 'Top Alternate Recipes to Hunt'}
          </h3>
          <div className="space-y-2.5">
            {guide.topAlternates.map((alt) => {
              const rec = GAME_DATA.recipes[alt.recipeId];
              if (!rec) return null;
              const unlocked = profile.unlockedAlternates.includes(alt.recipeId);
              return (
                <div
                  key={alt.recipeId}
                  className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          alt.impact === 'S'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-sky-500/25 text-sky-300 border border-sky-500/40'
                        }`}
                      >
                        TIER {alt.impact}
                      </span>
                      <span className="text-sm font-semibold text-slate-100">{t(rec.name, locale)}</span>
                    </div>
                    <p className="text-xs text-slate-400">{t(alt.reason, locale)}</p>
                  </div>
                  <button
                    onClick={() => toggleAlternateRecipe(alt.recipeId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      unlocked
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {unlocked && <Check className="w-3.5 h-3.5" />}
                    {unlocked ? (isPt ? 'Já Liberada' : 'Unlocked') : isPt ? 'Marcar Liberada' : 'Mark Unlocked'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
