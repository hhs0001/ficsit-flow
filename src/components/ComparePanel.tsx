import React, { useEffect, useState } from 'react';
import { GitCompare, Play } from 'lucide-react';
import { GAME_DATA } from '../data/gameData';
import { solveFactory } from '../engine/solver';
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
  const { locale, profile, factories, activeFactoryId } = usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ScenarioRow[]>([]);

  const runComparison = async () => {
    if (activeFactory.targets.length === 0) {
      setRows([]);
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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runComparison();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactoryId]);

  const base = rows[0];

  const deltaBadge = (val: number, baseVal: number, unit = '') => {
    const diff = val - baseVal;
    if (Math.abs(diff) < 0.05) return <span className="text-slate-500">—</span>;
    const good = diff < 0;
    return (
      <span className={good ? 'text-emerald-400' : 'text-rose-400'}>
        {diff > 0 ? '+' : ''}
        {Number(diff.toFixed(1))}
        {unit}
      </span>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f14]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <GitCompare className="w-5 h-5 text-amber-400" />
              {isPt
                ? `Comparador A/B de Estratégias — ${activeFactory.name}`
                : `A/B Factory Strategy Comparison — ${activeFactory.name}`}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Compare lado a lado o impacto de receitas alternativas e objetivos de otimização em máquinas, energia, minério e fundações.'
                : 'Compare alternate recipes and optimization objectives side-by-side across machines, MW, raw ore, and foundations.'}
            </p>
          </div>
          <button
            onClick={runComparison}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {loading ? (isPt ? 'Calculando...' : 'Running...') : isPt ? 'Recalcular' : 'Re-run'}
          </button>
        </div>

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
  );
};
