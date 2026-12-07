import React, { useRef, useState } from 'react';
import {
  Box,
  Check,
  Compass,
  Copy,
  Download,
  Factory,
  GitCompare,
  Layers,
  Menu,
  Navigation,
  Plus,
  Redo2,
  Ruler,
  Search,
  Share2,
  Sliders,
  Trash2,
  Undo2,
  Upload,
  Zap,
} from 'lucide-react';
import { usePlannerStore, type ActiveTab } from '../store/usePlannerStore';

export const TopBar: React.FC = () => {
  const {
    locale,
    setLocale,
    activeTab,
    setActiveTab,
    profile,
    factories,
    activeFactoryId,
    selectFactory,
    createFactory,
    duplicateFactory,
    deleteFactory,
    solveResults,
    setQuickAddOpen,
    exportProjectJson,
    importProjectJson,
    exportShareUrl,
    undo,
    redo,
    undoStack,
    redoStack,
    mobileSidebarOpen,
    setMobileSidebarOpen,
  } = usePlannerStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const isPt = locale === 'pt-BR';

  // Global save energy balance across all factories (including Alien Power Augmenter boost!)
  const baseProdMW = Object.values(solveResults).reduce((s, r) => s + (r?.totalPowerProductionMW ?? 0), 0);
  const augmenters = profile.alienPowerAugmenters ?? 0;
  const augBoostPct = augmenters * (profile.alienPowerMatrixFueled ? 0.3 : 0.1);
  const globalProdMW = (baseProdMW + augmenters * 500) * (1 + augBoostPct);
  const globalConsMW = Object.values(solveResults).reduce((s, r) => s + (r?.totalPowerConsumptionMW ?? 0), 0);
  const globalNetMW = globalProdMW - globalConsMW;

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'diagram', label: isPt ? 'Diagrama' : 'Diagram', icon: <Layers className="w-4 h-4" /> },
    { id: 'blueprint', label: isPt ? 'Blueprint 3D' : '3D Blueprint', icon: <Box className="w-4 h-4" /> },
    { id: 'site', label: isPt ? 'Plano de Fábrica' : 'Site Planner', icon: <Navigation className="w-4 h-4" /> },
    { id: 'compare', label: isPt ? 'Otimizar & Comparar' : 'Optimize', icon: <GitCompare className="w-4 h-4" /> },
    { id: 'footprint', label: isPt ? 'BOM & .sbp' : 'BOM & .sbp', icon: <Ruler className="w-4 h-4" /> },
    { id: 'progression', label: isPt ? 'Progresso' : 'Profile', icon: <Sliders className="w-4 h-4" /> },
    { id: 'guide', label: isPt ? 'Guia' : 'Guide', icon: <Compass className="w-4 h-4" /> },
  ];

  const handleCopyShareLink = async () => {
    const url = exportShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.prompt(isPt ? 'Copie o link da fábrica:' : 'Copy factory link:', url);
    }
  };

  const handleExportProject = () => {
    const json = exportProjectJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ficsit-flow-project.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProject = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const ok = importProjectJson(text);
    if (!ok) {
      alert(isPt ? 'Arquivo JSON inválido.' : 'Invalid project JSON file.');
    }
    e.target.value = '';
  };

  return (
    <header className="border-b border-slate-800/90 bg-[#0d131b] select-none shrink-0">
      {/* Row 1: Brand, Main Nav, Quick Search, Profile Badge, Actions */}
      <div className="h-12 px-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {activeTab === 'diagram' && (
            <button
              onClick={() => setMobileSidebarOpen(!mobileSidebarOpen)}
              title={isPt ? 'Abrir/Fechar painel lateral' : 'Toggle sidebar'}
              className="md:hidden p-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Factory className="w-4 h-4 text-slate-950 stroke-[2.5]" />
            </div>
            <div className="leading-none">
              <span className="font-bold tracking-tight text-slate-100 text-sm whitespace-nowrap">
                FICSIT<span className="text-amber-400">FLOW</span>
              </span>
              <span className="block text-[9.5px] font-mono text-slate-400 whitespace-nowrap mt-0.5">
                v1.1 · FOSS MIT
              </span>
            </div>
          </div>

          <div className="h-5 w-px bg-slate-800 shrink-0" />

          <nav className="flex items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden lg:inline">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Ctrl+K Quick Add */}
          <button
            onClick={() => setQuickAddOpen(true)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700/80 hover:border-amber-500/60 text-xs text-slate-300 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden xl:inline">
              {isPt ? 'Adicionar meta...' : 'Add target...'}
            </span>
            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
              Ctrl+K
            </kbd>
          </button>

          {/* Progression status pill */}
          <button
            onClick={() => setActiveTab('progression')}
            title={isPt ? 'Configurar progresso e limitações' : 'Configure progression & limits'}
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900/90 border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-slate-300 whitespace-nowrap cursor-pointer"
          >
            <span className="text-amber-400 font-semibold">
              {isPt ? `Fase ${profile.phase}` : `Ph.${profile.phase}`}
            </span>
            <span className="text-slate-600">·</span>
            <span>Mk.{profile.maxBeltMk}</span>
            <span className="text-slate-600">·</span>
            <span className="text-sky-400">P{profile.maxPipeMk}</span>
          </button>

          {/* Global Save Power Pill */}
          <div
            title={
              isPt
                ? `Balanço global do save: +${globalProdMW.toFixed(0)} MW gerados / -${globalConsMW.toFixed(0)} MW consumidos`
                : `Global save power: +${globalProdMW.toFixed(0)} MW prod / -${globalConsMW.toFixed(0)} MW cons`
            }
            className={`hidden md:flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap ${
              globalNetMW >= 0
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-950/40 border-amber-500/30 text-amber-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>
              {globalNetMW >= 0 ? '+' : ''}
              {Math.round(globalNetMW)} MW
            </span>
          </div>

          {/* Undo / Redo */}
          <div className="hidden sm:flex items-center rounded-md border border-slate-800 bg-slate-900 overflow-hidden">
            <button
              onClick={undo}
              disabled={undoStack.length === 0}
              title={isPt ? 'Desfazer (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
              className="p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={redo}
              disabled={redoStack.length === 0}
              title={isPt ? 'Refazer (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
              className="p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed border-l border-slate-800"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Share Factory Link */}
          <button
            onClick={handleCopyShareLink}
            title={isPt ? 'Copiar link compartilhável desta fábrica' : 'Copy shareable factory link'}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              copiedLink
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-900 border-slate-800 hover:border-sky-500/50 text-slate-300 hover:text-sky-300'
            }`}
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            <span className="hidden 2xl:inline">
              {copiedLink ? (isPt ? 'Copiado!' : 'Copied!') : isPt ? 'Compartilhar' : 'Share'}
            </span>
          </button>

          {/* Language Toggle */}
          <button
            onClick={() => setLocale(locale === 'pt-BR' ? 'en' : 'pt-BR')}
            className="px-2 py-1.5 rounded-md bg-slate-900 border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-slate-300 whitespace-nowrap cursor-pointer"
          >
            {locale === 'pt-BR' ? 'PT-BR' : 'EN'}
          </button>

          {/* Export/Import Project JSON */}
          <button
            onClick={handleExportProject}
            title={isPt ? 'Exportar projeto (.json)' : 'Export project (.json)'}
            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 hover:border-slate-600 text-slate-300 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            title={isPt ? 'Importar projeto (.json)' : 'Import project (.json)'}
            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 hover:border-slate-600 text-slate-300 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportProject}
            className="hidden"
          />
        </div>
      </div>

      {/* Row 2: Multi-Factory Workspace Tabs */}
      <div className="h-9 px-4 bg-[#0a0f15] border-t border-slate-800/70 flex items-center gap-1.5 overflow-x-auto">
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1 shrink-0">
          {isPt ? 'Fábricas do Save:' : 'Save Factories:'}
        </span>
        {factories.map((fac) => {
          const isActive = fac.id === activeFactoryId;
          const res = solveResults[fac.id];
          return (
            <div
              key={fac.id}
              onClick={() => selectFactory(fac.id)}
              className={`group flex items-center gap-2 px-2.5 py-1 rounded text-xs cursor-pointer transition-colors shrink-0 ${
                isActive
                  ? 'bg-slate-800 text-slate-100 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${res?.status === 'optimal' ? 'bg-emerald-400' : res?.status === 'infeasible' ? 'bg-rose-400' : 'bg-slate-600'}`} />
              <span className="font-medium max-w-[180px] truncate">{fac.name}</span>
              {res && res.totalMachines > 0 && (
                <span className="text-[10px] font-mono text-slate-400">
                  {res.totalMachines}m
                </span>
              )}
              {isActive && (
                <div className="flex items-center gap-0.5 ml-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicateFactory(fac.id);
                    }}
                    title={isPt ? 'Duplicar fábrica' : 'Duplicate factory'}
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-200"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  {factories.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteFactory(fac.id);
                      }}
                      title={isPt ? 'Excluir fábrica' : 'Delete factory'}
                      className="p-0.5 rounded hover:bg-rose-900/60 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        <button
          onClick={() => createFactory()}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isPt ? 'Nova Fábrica' : 'New Factory'}</span>
        </button>
      </div>
    </header>
  );
};
