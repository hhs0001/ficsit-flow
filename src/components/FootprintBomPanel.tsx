import React, { useMemo, useState } from 'react';
import {
  Backpack,
  Box,
  Building2,
  Check,
  Download,
  Eye,
  Layers,
  Ruler,
  TrainFront,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import { buildManifoldLayout } from '../engine/manifoldLayout';
import { calculateFactoryFootprintAndBom } from '../engine/footprint';
import { exportBlueprintZip } from '../engine/blueprintExporter';
import { usePlannerStore } from '../store/usePlannerStore';
import type { SolveResult, SolvedNode } from '../types/game';
import { ItemIcon, MachineIcon } from './GameIcon';
import { BlueprintPreviewModal } from './BlueprintPreviewModal';

interface FootprintBomPanelProps {
  solveResult: SolveResult | undefined;
}

export const FootprintBomPanel: React.FC<FootprintBomPanelProps> = ({ solveResult }) => {
  const { locale, profile, factories, activeFactoryId, setActiveTab } = usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const [previewNode, setPreviewNode] = useState<SolvedNode | null>(null);

  const summary = useMemo(() => {
    if (!solveResult || solveResult.status !== 'optimal') return null;
    const mfs: Record<string, ReturnType<typeof buildManifoldLayout>> = {};
    for (const n of solveResult.nodes) mfs[n.recipeId] = buildManifoldLayout(n, profile);
    return calculateFactoryFootprintAndBom(solveResult, profile, mfs);
  }, [solveResult, profile]);

  const handleDownloadBp = async (node: SolvedNode) => {
    try {
      const { blob, fileName } = await exportBlueprintZip(node, profile);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setDownloadedId(node.recipeId);
      setTimeout(() => setDownloadedId(null), 3000);
    } catch (err: any) {
      alert(err?.message || 'Blueprint export failed');
    }
  };

  if (!solveResult || !summary || solveResult.status !== 'optimal') {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-400">
        {isPt
          ? 'Monte uma produção ativa no diagrama para calcular tamanho, BOM e Blueprints.'
          : 'Configure an active factory to calculate footprint, BOM, and Blueprints.'}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f14]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="pb-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Ruler className="w-5 h-5 text-amber-400" />
              {isPt
                ? `Tamanho da Fábrica, Lista de Compras & Blueprints — ${activeFactory.name}`
                : `Factory Size, Bill of Materials & Blueprints — ${activeFactory.name}`}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {isPt
                ? 'Calculado com as dimensões reais (metros) das máquinas do Satisfactory 1.1 + corredores de manifold e logística.'
                : 'Computed from real Satisfactory 1.1 building dimensions (meters) plus manifold corridors and logistics spacing.'}
            </p>
          </div>
          <button
            onClick={() => setActiveTab('blueprint')}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-xs font-semibold text-sky-200 transition-colors cursor-pointer shrink-0"
          >
            <Box className="w-4 h-4 text-sky-400" />
            {isPt ? 'Abrir Estúdio Blueprint 3D (Fábrica Inteira)' : 'Open 3D Blueprint Studio (Full Factory)'}
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <Box className="w-3.5 h-3.5 text-amber-400" />
              {isPt ? 'ÁREA EM FUNDAÇÕES (8×8m)' : 'FOUNDATION FOOTPRINT (8×8m)'}
            </div>
            <div className="text-xl font-mono font-bold text-slate-100 mt-1.5">
              {summary.singleFloorWidthFoundations} × {summary.singleFloorLengthFoundations} F
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
              {summary.totalFoundations} {isPt ? 'fundações' : 'foundations'} · {summary.totalAreaM2.toLocaleString()} m²
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-sky-400" />
              {isPt ? 'ALTURA & ANDARES' : 'HEIGHT & FLOORS'}
            </div>
            <div className="text-xl font-mono font-bold text-slate-100 mt-1.5">
              {summary.maxHeightWalls} {isPt ? 'paredes' : 'walls'} ({summary.maxHeightWalls * 4}m)
            </div>
            <div className="text-[11px] font-mono text-sky-300 mt-0.5">
              {summary.recommendedFloors > 1
                ? isPt
                  ? `Sugestão: ${summary.recommendedFloors} andares (~${summary.perFloorFoundations}F/andar)`
                  : `Suggested: ${summary.recommendedFloors} floors (~${summary.perFloorFoundations}F/floor)`
                : isPt
                ? 'Cabe confortavelmente em 1 andar'
                : 'Fits comfortably on 1 floor'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <Backpack className="w-3.5 h-3.5 text-emerald-400" />
              {isPt ? 'SLOTS DE INVENTÁRIO (BOM)' : 'INVENTORY SLOTS (BOM)'}
            </div>
            <div className="text-xl font-mono font-bold text-emerald-300 mt-1.5">
              {summary.totalInventorySlots} slots
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
              {summary.logisticsCounts.splitters} Split · {summary.logisticsCounts.mergers} Merg · {summary.logisticsCounts.pipeJunctions} PipeJ
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <TrainFront className="w-3.5 h-3.5 text-purple-400" />
              {isPt ? 'TRANSPORTE LONGA DISTÂNCIA' : 'LONG-RANGE LOGISTICS'}
            </div>
            <div className="text-xl font-mono font-bold text-slate-100 mt-1.5">
              {summary.transportEstimate.freightCarsEquivalent} {isPt ? 'Vagões' : 'Freight Cars'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
              {isPt ? 'ou ~' : 'or ~'}{summary.transportEstimate.dronesEquivalent} Drones ({summary.transportEstimate.totalSolidFlowPerMin}/m)
            </div>
          </div>
        </div>

        {/* Per-Block Blueprint Designer Tiling & .sbp Export Table */}
        <section className="rounded-xl bg-slate-900/80 border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              {isPt
                ? `Módulos & Exportação para Blueprint Designer Mk.${profile.blueprintDesignerMk} (${profile.blueprintDesignerMk + 3}×${profile.blueprintDesignerMk + 3})`
                : `Blocks & Blueprint Designer Mk.${profile.blueprintDesignerMk} (${profile.blueprintDesignerMk + 3}×${profile.blueprintDesignerMk + 3}) Export`}
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-[10px] font-mono uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">{isPt ? 'Bloco / Receita' : 'Block / Recipe'}</th>
                  <th className="px-4 py-2.5">{isPt ? 'Fileiras' : 'Rows'}</th>
                  <th className="px-4 py-2.5">{isPt ? 'Espaço (Fundações)' : 'Footprint'}</th>
                  <th className="px-4 py-2.5">{isPt ? 'Altura' : 'Height'}</th>
                  <th className="px-4 py-2.5">{isPt ? 'Blueprint Tiling' : 'Blueprint Tiling'}</th>
                  <th className="px-4 py-2.5 text-right">{isPt ? 'Exportar (.sbp)' : 'Export (.sbp)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {solveResult.nodes.map((node) => {
                  const fp = summary.blocks[node.recipeId];
                  const rec = GAME_DATA.recipes[node.recipeId];
                  const mach = GAME_DATA.machines[node.machineId];
                  const extIt = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
                  const subName = rec ? t(rec.name, locale) : extIt ? `${isPt ? 'Extração:' : 'Extract:'} ${t(extIt.name, locale)}` : '';
                  const bp = fp.blueprintTiling;
                  const justDownloaded = downloadedId === node.recipeId;

                  return (
                    <tr key={node.recipeId} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <MachineIcon machineId={node.machineId} size={20} className="shrink-0" />
                          <div>
                            <div className="font-semibold text-slate-100">
                              {node.machineCount}× {t(mach?.name, locale)}
                            </div>
                            <div className="text-[11px] text-slate-400">{subName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        [{fp.rows.join(' + ')}]
                      </td>
                      <td className="px-4 py-3 font-mono text-amber-300">
                        {fp.widthFoundations}×{fp.lengthFoundations} F ({fp.totalFoundations}F)
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {fp.heightWalls}w ({fp.heightMeters}m)
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {bp.fitsSingleBlueprint ? (
                          <span className="text-emerald-400">
                            {isPt ? '✓ Cabe inteiro em 1 Blueprint!' : '✓ Fits in 1 Blueprint!'}
                          </span>
                        ) : bp.machinesPerTile > 0 ? (
                          <span className="text-sky-300">
                            {bp.tilesNeeded}× tiles ({bp.machinesPerTile} {isPt ? 'máqs/tile' : 'bldgs/tile'})
                          </span>
                        ) : (
                          <span className="text-amber-400">
                            {isPt
                              ? `Maior que Designer Mk.${bp.designerMk}`
                              : `Exceeds Designer Mk.${bp.designerMk}`}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setPreviewNode(node)}
                            title={isPt ? 'Visualizar planta no Blueprint Designer' : 'Preview in Blueprint Designer'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-amber-400" />
                            {isPt ? 'Ver' : 'View'}
                          </button>
                          <button
                            onClick={() => handleDownloadBp(node)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                              justDownloaded
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-sky-500/15 hover:bg-sky-500/30 text-sky-200 border border-sky-500/40'
                            }`}
                          >
                            {justDownloaded ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                {isPt ? 'Baixado!' : 'Saved!'}
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5" />
                                .sbp ZIP
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bill of Materials (BOM) */}
        <section className="rounded-xl bg-slate-900/80 border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-100">
              {isPt ? 'Lista de Compras Completa (Bill of Materials)' : 'Complete Bill of Materials (BOM)'}
            </h2>
            <span className="text-xs font-mono text-emerald-300">
              {summary.totalInventorySlots} {isPt ? 'slots no inventário' : 'inventory slots'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-4">
            {summary.bom.map((entry) => {
              const it = GAME_DATA.items[entry.itemId];
              return (
                <div
                  key={entry.itemId}
                  className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ItemIcon itemId={entry.itemId} size={18} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {t(it?.name, locale)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        Stack: {entry.stackSize}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="text-sm font-bold text-amber-300">
                      {entry.amount.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-emerald-400">
                      {entry.inventorySlots} {entry.inventorySlots === 1 ? 'slot' : 'slots'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <BlueprintPreviewModal
        node={previewNode}
        profile={profile}
        locale={locale}
        onClose={() => setPreviewNode(null)}
      />
    </div>
  );
};
