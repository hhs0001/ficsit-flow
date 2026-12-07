import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Flame, Gauge, Package, Search, X, Zap } from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import { computeCustomNodePerNodeRate } from '../engine/solver';
import { usePlannerStore, type QuickAddKind } from '../store/usePlannerStore';

export const QuickAddModal: React.FC = () => {
  const {
    locale,
    quickAddOpen,
    quickAddKind,
    setQuickAddOpen,
    addTarget,
    setResourceLimit,
    addExternalInput,
    profile,
  } = usePlannerStore();
  const isPt = locale === 'pt-BR';

  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<QuickAddKind>('target-exact');
  const [amount, setAmount] = useState('60');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickAddOpen(!quickAddOpen, 'target-exact');
      } else if (e.key === 'Escape' && quickAddOpen) {
        setQuickAddOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickAddOpen, setQuickAddOpen]);

  useEffect(() => {
    if (quickAddOpen) {
      setKind(quickAddKind);
      setQuery('');
      setAmount(
        quickAddKind === 'power'
          ? '1200'
          : quickAddKind === 'limit'
          ? '120'
          : quickAddKind === 'external'
          ? '60'
          : '10'
      );
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [quickAddOpen, quickAddKind]);

  useEffect(() => {
    if (kind === 'power') setAmount('1200');
    else if (kind === 'limit') setAmount('120');
    else if (kind === 'external') setAmount('60');
    else if (kind === 'target-max') setAmount('1');
    else setAmount('10');
  }, [kind]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (kind === 'power') {
      return Object.values(GAME_DATA.recipes)
        .filter((r) => r.isPowerRecipe)
        .filter(
          (r) =>
            !q ||
            r.name.en.toLowerCase().includes(q) ||
            r.name['pt-BR'].toLowerCase().includes(q)
        )
        .sort((a, b) => a.tier - b.tier)
        .slice(0, 20)
        .map((r) => ({
          id: r.id,
          label: t(r.name, locale),
          sub: `${r.powerGeneratedMW} MW / máq · Tier ${r.tier}`,
          color: '#f59e0b',
          locked: r.tier > profile.maxTier,
          powerRecipeId: r.id,
          itemId: r.inputs[0]?.itemId || 'Desc_Coal_C',
        }));
    }

    const itemsList = Object.values(GAME_DATA.items).filter((it) => {
      if (kind === 'limit') return it.isResource;
      if (kind === 'external') return true;
      return !it.isResource || it.form !== 'solid';
    });

    return itemsList
      .filter(
        (it) =>
          !q ||
          it.name.en.toLowerCase().includes(q) ||
          it.name['pt-BR'].toLowerCase().includes(q) ||
          it.id.toLowerCase().includes(q)
      )
      .sort((a, b) => a.tier - b.tier || t(a.name, locale).localeCompare(t(b.name, locale)))
      .slice(0, 24)
      .map((it) => ({
        id: it.id,
        label: t(it.name, locale),
        sub: `${it.form === 'solid' ? (isPt ? 'Sólido' : 'Solid') : isPt ? 'Fluido' : 'Fluid'} · Tier ${it.tier}${it.sinkPoints > 0 ? ` · ${it.sinkPoints} pts` : ''}`,
        color: it.color,
        locked: it.tier > profile.maxTier,
        itemId: it.id,
        powerRecipeId: undefined as string | undefined,
      }));
  }, [query, kind, locale, isPt, profile.maxTier]);

  if (!quickAddOpen) return null;

  const handleSelect = (entry: (typeof results)[number]) => {
    const val = Math.max(0.1, Number(amount) || (kind === 'power' ? 1200 : 60));
    if (kind === 'limit') {
      const firstGroup = {
        id: `ng-${Date.now()}`,
        count: 1,
        purity: 'normal' as const,
        minerMk: profile.maxMinerMk,
        clockPercent: 100,
      };
      const { ratePerNode } = computeCustomNodePerNodeRate(
        entry.itemId,
        firstGroup,
        profile.maxBeltMk,
        profile.maxPipeMk
      );
      setResourceLimit({
        itemId: entry.itemId,
        maxPerMin: ratePerNode,
        customNodes: [firstGroup],
      });
    } else if (kind === 'external') {
      addExternalInput(entry.itemId, val);
    } else if (kind === 'power') {
      addTarget({
        kind: 'power',
        itemId: entry.itemId,
        powerRecipeId: entry.powerRecipeId,
        mode: 'exact',
        ratePerMin: val,
      });
    } else {
      addTarget({
        kind: 'item',
        itemId: entry.itemId,
        mode: kind === 'target-max' ? 'maximize' : 'exact',
        ratePerMin: kind === 'target-max' ? 1 : val,
      });
    }
    setQuickAddOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
      onClick={() => setQuickAddOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-[#101722] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mode pills */}
        <div className="p-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0c121a]">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: 'target-exact', label: isPt ? 'Saída Fixa' : 'Fixed Output', icon: <Package className="w-3.5 h-3.5" /> },
                { id: 'target-max', label: isPt ? 'Saída MAX' : 'MAX Output', icon: <Flame className="w-3.5 h-3.5" /> },
                { id: 'power', label: isPt ? 'Energia (MW)' : 'Power (MW)', icon: <Zap className="w-3.5 h-3.5" /> },
                { id: 'limit', label: isPt ? 'Nó de Recurso' : 'Resource Node', icon: <Gauge className="w-3.5 h-3.5" /> },
                { id: 'external', label: isPt ? 'Esteira Pronta' : 'External Belt', icon: <ArrowDownToLine className="w-3.5 h-3.5" /> },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setKind(m.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  kind === m.id
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-transparent'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => setQuickAddOpen(false)}
            className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Amount input */}
        <div className="p-3 border-b border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              kind === 'power'
                ? isPt
                  ? 'Buscar usina (Carvão, Combustível, Nuclear)...'
                  : 'Search power plant (Coal, Fuel, Nuclear)...'
                : isPt
                ? 'Buscar item em PT-BR ou Inglês (ex.: Motor, Armação, Plástico)...'
                : 'Search item (e.g. Motor, Heavy Modular Frame, Plastic)...'
            }
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {kind !== 'target-max' && kind !== 'limit' && (
            <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-md px-2 py-1">
              <input
                type="number"
                min={0.1}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-16 bg-transparent text-right font-mono text-xs text-amber-300 focus:outline-none"
              />
              <span className="text-[11px] font-mono text-slate-400">
                {kind === 'power' ? 'MW' : '/min'}
              </span>
            </div>
          )}
        </div>

        {/* Results list */}
        <div className="max-h-80 overflow-y-auto p-1.5">
          {results.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500">
              {isPt ? 'Nenhum resultado encontrado.' : 'No matching items found.'}
            </div>
          )}
          {results.map((entry) => (
            <button
              key={entry.id}
              onClick={() => handleSelect(entry)}
              className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-slate-800/80 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-100 truncate">
                    {entry.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">{entry.sub}</div>
                </div>
              </div>
              {entry.locked && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950/60 border border-rose-500/30 text-rose-300 shrink-0">
                  {isPt ? `Acima do Tier ${profile.maxTier}` : `Above Tier ${profile.maxTier}`}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
