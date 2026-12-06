import React, { useMemo, useState } from 'react';
import { Box, Check, Download, X, Zap } from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import { exportBlueprintZip, planBlueprintTile } from '../engine/blueprintExporter';
import type { Locale, ProgressionProfile, SolvedNode } from '../types/game';
import { MachineGlyph } from './GameIcon';

interface BlueprintPreviewModalProps {
  node: SolvedNode | null;
  profile: ProgressionProfile;
  locale: Locale;
  onClose: () => void;
}

export const BlueprintPreviewModal: React.FC<BlueprintPreviewModalProps> = ({
  node,
  profile,
  locale,
  onClose,
}) => {
  const isPt = locale === 'pt-BR';
  const [downloading, setDownloading] = useState(false);
  const [done, setDone] = useState(false);

  const plan = useMemo(() => {
    if (!node) return null;
    try {
      return planBlueprintTile(node, profile);
    } catch {
      return null;
    }
  }, [node, profile]);

  if (!node || !plan) return null;

  const machine = GAME_DATA.machines[node.machineId];
  const recipe = GAME_DATA.recipes[node.recipeId];
  const extItem = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
  const subLabel = recipe
    ? `${t(machine?.name, locale)} — ${t(recipe.name, locale)}`
    : `${t(machine?.name, locale)} — ${t(extItem?.name, locale)}`;

  const halfM = plan.designerMeters / 2;
  const viewSize = 460;
  const pxPerMeter = (viewSize - 40) / plan.designerMeters;
  const toSvgX = (xm: number) => viewSize / 2 + xm * pxPerMeter;
  const toSvgY = (ym: number) => viewSize / 2 + ym * pxPerMeter;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { blob, fileName } = await exportBlueprintZip(node, profile);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[#0f1621] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Interactive Top-Down Blueprint Designer Grid Preview */}
        <div className="p-4 bg-[#090d12] flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-slate-800">
          <div className="w-full flex items-center justify-between mb-2 text-[11px] font-mono text-slate-400">
            <span className="text-sky-300 font-semibold">
              Blueprint Designer Mk.{plan.designerMk} ({plan.designerFoundations}×{plan.designerFoundations}F · {plan.designerMeters}m)
            </span>
            <span>{isPt ? 'Vista Superior (Planta)' : 'Top-Down Plan'}</span>
          </div>

          <svg
            width={viewSize}
            height={viewSize}
            viewBox={`0 0 ${viewSize} ${viewSize}`}
            className="max-w-full h-auto rounded-xl border border-sky-500/30 bg-[#070b10]"
          >
            {/* Designer boundary & 8m foundation grid */}
            {Array.from({ length: plan.designerFoundations + 1 }, (_, i) => {
              const coord = -halfM + i * 8;
              return (
                <g key={`grid-${i}`}>
                  <line
                    x1={toSvgX(coord)}
                    y1={toSvgY(-halfM)}
                    x2={toSvgX(coord)}
                    y2={toSvgY(halfM)}
                    stroke="rgba(56,189,248,0.16)"
                    strokeWidth={i === 0 || i === plan.designerFoundations ? 1.5 : 0.8}
                  />
                  <line
                    x1={toSvgX(-halfM)}
                    y1={toSvgY(coord)}
                    x2={toSvgX(halfM)}
                    y2={toSvgY(coord)}
                    stroke="rgba(56,189,248,0.16)"
                    strokeWidth={i === 0 || i === plan.designerFoundations ? 1.5 : 0.8}
                  />
                </g>
              );
            })}

            {/* Foundations placed inside blueprint */}
            {plan.entities
              .filter((e) => e.kind === 'foundation')
              .map((e, idx) => (
                <rect
                  key={`f-${idx}`}
                  x={toSvgX(e.xMeters - e.widthMeters / 2)}
                  y={toSvgY(e.yMeters - e.lengthMeters / 2)}
                  width={e.widthMeters * pxPerMeter}
                  height={e.lengthMeters * pxPerMeter}
                  fill="rgba(30, 41, 59, 0.45)"
                  stroke="rgba(148, 163, 184, 0.25)"
                  strokeWidth={1}
                />
              ))}

            {/* Belts, Pipes & Power Wires */}
            {plan.lines.map((l, idx) => (
              <line
                key={`ln-${idx}`}
                x1={toSvgX(l.x1Meters)}
                y1={toSvgY(l.y1Meters)}
                x2={toSvgX(l.x2Meters)}
                y2={toSvgY(l.y2Meters)}
                stroke={
                  l.kind === 'belt'
                    ? '#f59e0b'
                    : l.kind === 'pipe'
                    ? '#38bdf8'
                    : '#a855f7'
                }
                strokeWidth={l.kind === 'power-wire' ? 1.2 : 2.5}
                strokeDasharray={
                  l.kind === 'pipe' ? '5 3' : l.kind === 'power-wire' ? '2 2' : undefined
                }
                opacity={0.9}
              />
            ))}

            {/* Machines */}
            {plan.entities
              .filter((e) => e.kind === 'machine')
              .map((e, idx) => {
                const w = e.widthMeters * pxPerMeter;
                const h = e.lengthMeters * pxPerMeter;
                const rx = toSvgX(e.xMeters - e.widthMeters / 2);
                const ry = toSvgY(e.yMeters - e.lengthMeters / 2);
                const glyphSize = Math.min(28, Math.max(14, w * 0.45));
                return (
                  <g key={`m-${idx}`}>
                    <rect
                      x={rx}
                      y={ry}
                      width={w}
                      height={h}
                      rx={4}
                      fill="#141e2c"
                      stroke="#f59e0b"
                      strokeWidth={1.5}
                    />
                    <MachineGlyph
                      machineId={plan.machineId}
                      x={rx + (w - glyphSize) / 2}
                      y={ry + (h - glyphSize) / 2 - 4}
                      size={glyphSize}
                    />
                    <text
                      x={rx + w / 2}
                      y={ry + h - 5}
                      textAnchor="middle"
                      fill="#fde68a"
                      fontSize={9}
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={700}
                    >
                      {e.clockPercent}%
                    </text>
                  </g>
                );
              })}

            {/* Splitters, Mergers, Pipe Junctions & Power Poles */}
            {plan.entities
              .filter((e) =>
                ['splitter', 'merger', 'pipe-junction', 'power-pole'].includes(e.kind)
              )
              .map((e, idx) => {
                const cx = toSvgX(e.xMeters);
                const cy = toSvgY(e.yMeters);
                if (e.kind === 'pipe-junction') {
                  return (
                    <circle
                      key={`j-${idx}`}
                      cx={cx}
                      cy={cy}
                      r={5}
                      fill="#0c4a6e"
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                    />
                  );
                }
                if (e.kind === 'power-pole') {
                  return (
                    <circle
                      key={`p-${idx}`}
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill="#581c87"
                      stroke="#c084fc"
                      strokeWidth={1.5}
                    />
                  );
                }
                return (
                  <rect
                    key={`sm-${idx}`}
                    x={cx - 5.5}
                    y={cy - 5.5}
                    width={11}
                    height={11}
                    rx={2}
                    fill="#111827"
                    stroke={e.kind === 'splitter' ? '#f59e0b' : '#10b981'}
                    strokeWidth={1.5}
                  />
                );
              })}
          </svg>
        </div>

        {/* Right: Blueprint Specs & Download */}
        <div className="flex-1 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400">
                  Satisfactory 1.0/1.1 Blueprint (.sbp + .sbpcfg)
                </div>
                <h2 className="text-base font-bold text-slate-100 mt-0.5">
                  {plan.blueprintName}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {subLabel}
                </p>
              </div>
              <button
                onClick={onClose}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-800 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">{isPt ? 'Máquinas por tile:' : 'Machines / tile:'}</span>
                <span className="text-amber-300 font-bold">{plan.machinesIncluded}×</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{isPt ? 'Tiles p/ bloco completo:' : 'Tiles needed:'}</span>
                <span className="text-sky-300 font-bold">
                  {plan.tilesNeeded}× ({node.machineCount} {isPt ? 'total' : 'total'})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{isPt ? 'Receita pré-configurada:' : 'Recipe pre-set:'}</span>
                <span className="text-emerald-400">
                  {plan.recipeAssetPath ? '✓ Sim (mCurrentRecipe)' : '— (Gerador)'}
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-mono uppercase text-slate-500 mb-2">
                {isPt ? 'Objetos incluídos no .sbp:' : 'Included objects in .sbp:'}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-300">
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800">
                  <Box className="w-3 h-3 inline mr-1 text-slate-400" />
                  {plan.stats.foundations} Fundações
                </span>
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800">
                  {plan.stats.splitters + plan.stats.mergers} Split/Merg
                </span>
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-amber-300">
                  {plan.stats.belts} Belts (Mk.{plan.beltMk})
                </span>
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-sky-300">
                  {plan.stats.pipes} Pipes (Mk.{plan.pipeMk})
                </span>
                <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-purple-300 col-span-2">
                  <Zap className="w-3 h-3 inline mr-1" />
                  {plan.stats.powerPoles} Power Poles + {plan.stats.powerWires} Wires
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={handleDownload}
            disabled={downloading}
            className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {done ? (
              <>
                <Check className="w-4 h-4" />
                {isPt ? 'Blueprint ZIP Baixado!' : 'Blueprint ZIP Downloaded!'}
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                {downloading
                  ? isPt
                    ? 'Gerando binário .sbp...'
                    : 'Serializing .sbp...'
                  : isPt
                  ? 'Baixar Blueprint (.sbp + .sbpcfg ZIP)'
                  : 'Download Blueprint (.sbp + .sbpcfg ZIP)'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
