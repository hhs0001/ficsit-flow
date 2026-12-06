import React from 'react';
import { Check, CheckCircle2, ClipboardList, Crosshair, RotateCcw, X } from 'lucide-react';
import type { BuildGuideStep } from '../engine/buildGuide';
import type { Locale } from '../types/game';
import { ItemIcon, MachineIcon } from './GameIcon';

interface GuidedBuildDrawerProps {
  steps: BuildGuideStep[];
  builtChecklist: Record<string, boolean>;
  locale: Locale;
  onToggleStepKeys: (keys: string[], checked: boolean) => void;
  onFocusNode: (recipeId: string) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export const GuidedBuildDrawer: React.FC<GuidedBuildDrawerProps> = ({
  steps,
  builtChecklist,
  locale,
  onToggleStepKeys,
  onFocusNode,
  onResetAll,
  onClose,
}) => {
  const isPt = locale === 'pt-BR';

  const completedSteps = steps.filter(
    (s) => s.checkKeys.length > 0 && s.checkKeys.every((k) => Boolean(builtChecklist[k]))
  ).length;
  const pct = steps.length > 0 ? Math.round((completedSteps / steps.length) * 100) : 0;

  return (
    <aside className="w-80 shrink-0 border-l border-slate-800/90 bg-[#0d131b] flex flex-col overflow-hidden select-none z-20">
      {/* Header */}
      <div className="p-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-emerald-400" />
          <div>
            <h3 className="text-xs font-bold text-slate-100">
              {isPt ? 'Construção Passo a Passo' : 'Guided Build Mode'}
            </h3>
            <p className="text-[10px] font-mono text-slate-400">
              {completedSteps}/{steps.length} {isPt ? 'etapas' : 'steps'} ({pct}%)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {completedSteps > 0 && (
            <button
              onClick={onResetAll}
              title={isPt ? 'Zerar progresso' : 'Reset progress'}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="px-3.5 py-2 border-b border-slate-800/70 bg-[#0a0f15]">
        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Steps List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {steps.map((step) => {
          const checkedCount = step.checkKeys.filter((k) => Boolean(builtChecklist[k])).length;
          const allDone = step.checkKeys.length > 0 && checkedCount === step.checkKeys.length;
          const partial = checkedCount > 0 && !allDone;

          return (
            <div
              key={step.id}
              className={`p-2.5 rounded-lg border transition-all ${
                allDone
                  ? 'bg-emerald-950/30 border-emerald-500/40 opacity-75'
                  : partial
                  ? 'bg-amber-950/20 border-amber-500/40'
                  : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <button
                  onClick={() => onToggleStepKeys(step.checkKeys, !allDone)}
                  className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    allDone
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-950 border border-slate-600 hover:border-emerald-400'
                  }`}
                >
                  {allDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono font-bold text-slate-500">
                      #{step.stepNumber}
                    </span>
                    {step.machineId ? (
                      <MachineIcon machineId={step.machineId} size={15} className="shrink-0" />
                    ) : step.itemId ? (
                      <ItemIcon itemId={step.itemId} size={14} className="shrink-0" />
                    ) : null}
                    <span
                      className={`text-xs font-semibold truncate ${
                        allDone ? 'line-through text-emerald-300' : 'text-slate-100'
                      }`}
                    >
                      {step.title}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    {step.subtitle}
                    {partial && (
                      <span className="text-amber-300 ml-1">
                        ({checkedCount}/{step.checkKeys.length})
                      </span>
                    )}
                  </div>
                  {step.logisticsSummary && (
                    <div className="text-[10px] font-mono text-sky-300/90 mt-1 leading-snug">
                      {step.logisticsSummary}
                    </div>
                  )}
                </div>

                {step.recipeId && (
                  <button
                    onClick={() => onFocusNode(step.recipeId!)}
                    title={isPt ? 'Expandir bloco no diagrama' : 'Expand block on canvas'}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-amber-300 cursor-pointer shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {steps.length > 0 && completedSteps === steps.length && (
          <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-center text-xs text-emerald-300 font-semibold flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            {isPt ? 'Fábrica 100% construída!' : 'Factory 100% built!'}
          </div>
        )}
      </div>
    </aside>
  );
};
