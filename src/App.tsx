import React, { Suspense, lazy, useEffect, useState } from 'react';
import { solveFactory } from './engine/solver';
import { usePlannerStore } from './store/usePlannerStore';
import { TopBar } from './components/TopBar';
import { LeftSidebar } from './components/LeftSidebar';
import { HybridCanvas } from './components/HybridCanvas';
import { SitePlannerPanel } from './components/SitePlannerPanel';
import { ProgressionPanel } from './components/ProgressionPanel';
import { PhaseGuidePanel } from './components/PhaseGuidePanel';
import { FootprintBomPanel } from './components/FootprintBomPanel';
import { ComparePanel } from './components/ComparePanel';
import { QuickAddModal } from './components/QuickAddModal';

const Factory3DView = lazy(() => import('./components/Factory3DView'));
const BlueprintStudioPanel = lazy(() => import('./components/BlueprintStudioPanel'));

export const App: React.FC = () => {
  const {
    activeTab,
    canvasMode,
    setCanvasMode,
    profile,
    factories,
    activeFactoryId,
    solveResults,
    setSolveResult,
    importShareHash,
    undo,
    redo,
  } = usePlannerStore();

  const [solving, setSolving] = useState(false);

  // Auto-import shared factory URL (#f=...) on startup
  useEffect(() => {
    if (window.location.hash.startsWith('#f=')) {
      const ok = importShareHash(window.location.hash);
      if (ok) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global Undo (Ctrl+Z) / Redo (Ctrl+Y or Ctrl+Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];
  const activeSolveResult = solveResults[activeFactory.id];

  // Solve active factory (and refresh other factories for global power & cross-factory exports)
  useEffect(() => {
    let cancelled = false;
    setSolving(true);

    (async () => {
      try {
        const res = await solveFactory(activeFactory, profile);
        if (!cancelled) {
          setSolveResult(activeFactory.id, res);
        }
        // Background-solve any other factories that don't have a result yet
        for (const fac of factories) {
          if (cancelled || fac.id === activeFactory.id) continue;
          if (!solveResults[fac.id]) {
            const other = await solveFactory(fac, profile);
            if (!cancelled) setSolveResult(fac.id, other);
          }
        }
      } catch (err) {
        console.error('Solver error:', err);
      } finally {
        if (!cancelled) setSolving(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFactory, profile]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0f14] text-slate-100 overflow-hidden">
      <TopBar />

      <main className="flex-1 flex overflow-hidden">
        {activeTab === 'diagram' && (
          <>
            <LeftSidebar solveResult={activeSolveResult} solving={solving} />
            {canvasMode === '3d' ? (
              <Suspense
                fallback={
                  <div className="flex-1 blueprint-grid flex items-center justify-center text-xs font-mono text-sky-300">
                    Carregando cena 3D WebGL...
                  </div>
                }
              >
                <Factory3DView
                  solveResult={activeSolveResult}
                  onSwitchTo2D={() => setCanvasMode('2d')}
                />
              </Suspense>
            ) : (
              <HybridCanvas solveResult={activeSolveResult} />
            )}
          </>
        )}
        {activeTab === 'blueprint' && (
          <Suspense
            fallback={
              <div className="flex-1 blueprint-grid flex items-center justify-center text-xs font-mono text-sky-300">
                Carregando Estúdio Blueprint 3D...
              </div>
            }
          >
            <BlueprintStudioPanel solveResult={activeSolveResult} />
          </Suspense>
        )}
        {activeTab === 'site' && <SitePlannerPanel />}
        {activeTab === 'progression' && <ProgressionPanel solveResult={activeSolveResult} />}
        {activeTab === 'guide' && <PhaseGuidePanel />}
        {activeTab === 'footprint' && <FootprintBomPanel solveResult={activeSolveResult} />}
        {activeTab === 'compare' && <ComparePanel />}
      </main>

      <QuickAddModal />
    </div>
  );
};

export default App;
