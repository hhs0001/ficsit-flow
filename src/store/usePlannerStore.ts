import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  FactoryConfig,
  Locale,
  OptimizeObjective,
  ProductionTarget,
  ProgressionProfile,
  ResourceLimit,
  SolveResult,
} from '../types/game';
import { createProfileForPhase } from '../data/gameData';

export type ActiveTab = 'diagram' | 'progression' | 'guide' | 'footprint' | 'compare';
export type LayerFilter = 'all' | 'solids' | 'fluids' | 'power';
export type QuickAddKind = 'target-exact' | 'target-max' | 'power' | 'limit' | 'external';

interface PlannerState {
  locale: Locale;
  activeTab: ActiveTab;
  profile: ProgressionProfile;
  factories: FactoryConfig[];
  activeFactoryId: string;
  /** Latest solve results per factoryId (ephemeral, recomputed on load) */
  solveResults: Record<string, SolveResult>;
  expandedNodeIds: string[];
  layerFilter: LayerFilter;
  flowDirection: 'RIGHT' | 'DOWN';
  highlightedItemId: string | null;
  quickAddOpen: boolean;
  quickAddKind: QuickAddKind;

  // Actions
  setLocale: (locale: Locale) => void;
  setActiveTab: (tab: ActiveTab) => void;
  setQuickAddOpen: (open: boolean, kind?: QuickAddKind) => void;
  setLayerFilter: (filter: LayerFilter) => void;
  setFlowDirection: (dir: 'RIGHT' | 'DOWN') => void;
  setHighlightedItemId: (itemId: string | null) => void;
  toggleNodeExpanded: (recipeId: string) => void;
  setExpandedNodeIds: (ids: string[]) => void;

  // Progression actions
  setProfile: (partial: Partial<ProgressionProfile>) => void;
  applyPhasePreset: (phase: 1 | 2 | 3 | 4 | 5) => void;
  toggleAlternateRecipe: (recipeId: string) => void;
  toggleDisabledRecipe: (recipeId: string) => void;

  // Multi-factory actions
  selectFactory: (id: string) => void;
  createFactory: (name?: string, initialTargets?: ProductionTarget[]) => void;
  duplicateFactory: (id: string) => void;
  renameFactory: (id: string, name: string) => void;
  deleteFactory: (id: string) => void;
  updateActiveFactory: (updater: (f: FactoryConfig) => FactoryConfig) => void;
  setSolveResult: (factoryId: string, res: SolveResult) => void;

  // Target & resource helpers
  addTarget: (target: Omit<ProductionTarget, 'id'>) => void;
  updateTarget: (id: string, patch: Partial<ProductionTarget>) => void;
  removeTarget: (id: string) => void;
  setResourceLimit: (limit: ResourceLimit) => void;
  removeResourceLimit: (itemId: string) => void;
  addExternalInput: (itemId: string, ratePerMin: number, sourceFactoryId?: string) => void;
  removeExternalInput: (itemId: string) => void;
  setObjective: (obj: OptimizeObjective) => void;
  setNodeClockOverride: (recipeId: string, clockPercent: number) => void;
  setNodeSomersloopOverride: (recipeId: string, loops: number) => void;
  applyOptimizerPatch: (patch: {
    clockOverrides?: Record<string, number>;
    somersloopOverrides?: Record<string, number>;
    autoUnderclock?: boolean;
  }) => void;
  resetOptimizerOverrides: () => void;
  toggleBuiltCheck: (key: string) => void;

  // Project Import / Export
  exportProjectJson: () => string;
  importProjectJson: (json: string) => boolean;
}

const DEFAULT_FACTORIES: FactoryConfig[] = [
  {
    id: 'fac-coal-1200',
    name: 'Usina a Carvão 1200 MW',
    targets: [
      {
        id: 'tg-coal-1200',
        kind: 'power',
        itemId: 'Desc_Coal_C',
        powerRecipeId: 'Power_Build_GeneratorCoal_C_Desc_Coal_C',
        mode: 'maximize',
        ratePerMin: 1200,
      },
    ],
    resourceLimits: [{ itemId: 'Desc_Coal_C', maxPerMin: 240, nodeCount: 2, purity: 'pure' }],
    externalInputs: [],
    objective: 'resources',
    autoUnderclock: true,
    manifoldStyle: 'manifold',
    clockOverrides: {},
    somersloopOverrides: {},
    builtChecklist: {},
  },
  {
    id: 'fac-mod-frame',
    name: 'Armação Modular 2.5/min',
    targets: [
      {
        id: 'tg-mod-frame',
        kind: 'item',
        itemId: 'Desc_ModularFrame_C',
        mode: 'exact',
        ratePerMin: 2.5,
      },
    ],
    resourceLimits: [],
    externalInputs: [],
    objective: 'resources',
    autoUnderclock: true,
    manifoldStyle: 'manifold',
    clockOverrides: {},
    somersloopOverrides: {},
    builtChecklist: {},
  },
  {
    id: 'fac-steel-motor',
    name: 'Aço & Motores (Fase 2)',
    targets: [
      {
        id: 'tg-motor',
        kind: 'item',
        itemId: 'Desc_Motor_C',
        mode: 'exact',
        ratePerMin: 10,
      },
      {
        id: 'tg-beam',
        kind: 'item',
        itemId: 'Desc_SteelPlate_C',
        mode: 'exact',
        ratePerMin: 30,
      },
    ],
    resourceLimits: [],
    externalInputs: [],
    objective: 'resources',
    autoUnderclock: true,
    manifoldStyle: 'manifold',
    clockOverrides: {},
    somersloopOverrides: {},
    builtChecklist: {},
  },
];

const INITIAL_PROFILE: ProgressionProfile = {
  ...createProfileForPhase(2),
  maxBeltMk: 2, // Matches user's Belt Mk.2 + Pipe Mk.1 example right out of the box!
  maxPipeMk: 1,
};

export const usePlannerStore = create<PlannerState>()(
  persist(
    (set, get) => ({
      locale: 'pt-BR',
      activeTab: 'diagram',
      profile: INITIAL_PROFILE,
      factories: DEFAULT_FACTORIES,
      activeFactoryId: DEFAULT_FACTORIES[0].id,
      solveResults: {},
      expandedNodeIds: [
        'EXTNODE:Desc_Coal_C',
        'EXTNODE:Desc_Water_C',
        'Power_Build_GeneratorCoal_C_Desc_Coal_C',
      ],
      layerFilter: 'all',
      flowDirection: 'RIGHT',
      highlightedItemId: null,
      quickAddOpen: false,
      quickAddKind: 'target-exact',

      setLocale: (locale) => set({ locale }),
      setActiveTab: (activeTab) => set({ activeTab }),
      setQuickAddOpen: (quickAddOpen, kind) =>
        set((s) => ({
          quickAddOpen,
          quickAddKind: kind ?? s.quickAddKind,
        })),
      setLayerFilter: (layerFilter) => set({ layerFilter }),
      setFlowDirection: (flowDirection) => set({ flowDirection }),
      setHighlightedItemId: (highlightedItemId) => set({ highlightedItemId }),

      toggleNodeExpanded: (recipeId) =>
        set((s) => ({
          expandedNodeIds: s.expandedNodeIds.includes(recipeId)
            ? s.expandedNodeIds.filter((id) => id !== recipeId)
            : [...s.expandedNodeIds, recipeId],
        })),
      setExpandedNodeIds: (expandedNodeIds) => set({ expandedNodeIds }),

      setProfile: (partial) => set((s) => ({ profile: { ...s.profile, ...partial } })),

      applyPhasePreset: (phase) =>
        set((s) => ({
          profile: {
            ...createProfileForPhase(phase),
            unlockedAlternates: s.profile.unlockedAlternates,
            disabledRecipes: s.profile.disabledRecipes,
          },
        })),

      toggleAlternateRecipe: (recipeId) =>
        set((s) => {
          const exists = s.profile.unlockedAlternates.includes(recipeId);
          return {
            profile: {
              ...s.profile,
              unlockedAlternates: exists
                ? s.profile.unlockedAlternates.filter((id) => id !== recipeId)
                : [...s.profile.unlockedAlternates, recipeId],
            },
          };
        }),

      toggleDisabledRecipe: (recipeId) =>
        set((s) => {
          const exists = s.profile.disabledRecipes.includes(recipeId);
          return {
            profile: {
              ...s.profile,
              disabledRecipes: exists
                ? s.profile.disabledRecipes.filter((id) => id !== recipeId)
                : [...s.profile.disabledRecipes, recipeId],
            },
          };
        }),

      selectFactory: (id) => set({ activeFactoryId: id, highlightedItemId: null }),

      createFactory: (name, initialTargets = []) => {
        const id = `fac-${Date.now()}`;
        const count = get().factories.length + 1;
        const newFac: FactoryConfig = {
          id,
          name: name || (get().locale === 'pt-BR' ? `Fábrica ${count}` : `Factory ${count}`),
          targets: initialTargets,
          resourceLimits: [],
          externalInputs: [],
          objective: 'resources',
          autoUnderclock: true,
          manifoldStyle: 'manifold',
          clockOverrides: {},
          somersloopOverrides: {},
          builtChecklist: {},
        };
        set((s) => ({
          factories: [...s.factories, newFac],
          activeFactoryId: id,
          activeTab: 'diagram',
          expandedNodeIds: [],
        }));
      },

      duplicateFactory: (id) => {
        const orig = get().factories.find((f) => f.id === id);
        if (!orig) return;
        const newId = `fac-${Date.now()}`;
        const copy: FactoryConfig = {
          ...JSON.parse(JSON.stringify(orig)),
          id: newId,
          name: `${orig.name} (Cópia)`,
        };
        set((s) => ({ factories: [...s.factories, copy], activeFactoryId: newId }));
      },

      renameFactory: (id, name) =>
        set((s) => ({
          factories: s.factories.map((f) => (f.id === id ? { ...f, name } : f)),
        })),

      deleteFactory: (id) =>
        set((s) => {
          if (s.factories.length <= 1) return s;
          const next = s.factories.filter((f) => f.id !== id);
          return {
            factories: next,
            activeFactoryId: s.activeFactoryId === id ? next[0].id : s.activeFactoryId,
          };
        }),

      updateActiveFactory: (updater) =>
        set((s) => ({
          factories: s.factories.map((f) => (f.id === s.activeFactoryId ? updater(f) : f)),
        })),

      setSolveResult: (factoryId, res) =>
        set((s) => ({ solveResults: { ...s.solveResults, [factoryId]: res } })),

      addTarget: (target) =>
        get().updateActiveFactory((f) => ({
          ...f,
          targets: [...f.targets, { ...target, id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }],
        })),

      updateTarget: (id, patch) =>
        get().updateActiveFactory((f) => ({
          ...f,
          targets: f.targets.map((tg) => (tg.id === id ? { ...tg, ...patch } : tg)),
        })),

      removeTarget: (id) =>
        get().updateActiveFactory((f) => ({
          ...f,
          targets: f.targets.filter((tg) => tg.id !== id),
        })),

      setResourceLimit: (limit) =>
        get().updateActiveFactory((f) => {
          const exists = f.resourceLimits.some((r) => r.itemId === limit.itemId);
          return {
            ...f,
            resourceLimits: exists
              ? f.resourceLimits.map((r) => (r.itemId === limit.itemId ? limit : r))
              : [...f.resourceLimits, limit],
          };
        }),

      removeResourceLimit: (itemId) =>
        get().updateActiveFactory((f) => ({
          ...f,
          resourceLimits: f.resourceLimits.filter((r) => r.itemId !== itemId),
        })),

      addExternalInput: (itemId, ratePerMin, sourceFactoryId) =>
        get().updateActiveFactory((f) => {
          const exists = f.externalInputs.some((e) => e.itemId === itemId);
          return {
            ...f,
            externalInputs: exists
              ? f.externalInputs.map((e) =>
                  e.itemId === itemId ? { itemId, ratePerMin, sourceFactoryId } : e
                )
              : [...f.externalInputs, { itemId, ratePerMin, sourceFactoryId }],
          };
        }),

      removeExternalInput: (itemId) =>
        get().updateActiveFactory((f) => ({
          ...f,
          externalInputs: f.externalInputs.filter((e) => e.itemId !== itemId),
        })),

      setObjective: (objective) =>
        get().updateActiveFactory((f) => ({ ...f, objective })),

      setNodeClockOverride: (recipeId, clockPercent) =>
        get().updateActiveFactory((f) => ({
          ...f,
          clockOverrides: { ...f.clockOverrides, [recipeId]: clockPercent },
        })),

      setNodeSomersloopOverride: (recipeId, loops) =>
        get().updateActiveFactory((f) => ({
          ...f,
          somersloopOverrides: { ...f.somersloopOverrides, [recipeId]: loops },
        })),

      applyOptimizerPatch: (patch) =>
        get().updateActiveFactory((f) => ({
          ...f,
          ...(patch.clockOverrides !== undefined ? { clockOverrides: patch.clockOverrides } : {}),
          ...(patch.somersloopOverrides !== undefined
            ? { somersloopOverrides: patch.somersloopOverrides }
            : {}),
          ...(patch.autoUnderclock !== undefined ? { autoUnderclock: patch.autoUnderclock } : {}),
        })),

      resetOptimizerOverrides: () =>
        get().updateActiveFactory((f) => ({
          ...f,
          clockOverrides: {},
          somersloopOverrides: {},
        })),

      toggleBuiltCheck: (key) =>
        get().updateActiveFactory((f) => ({
          ...f,
          builtChecklist: {
            ...f.builtChecklist,
            [key]: !f.builtChecklist[key],
          },
        })),

      exportProjectJson: () => {
        const { profile, factories, activeFactoryId, locale } = get();
        return JSON.stringify({ app: 'FicsitFlow', version: 1, locale, profile, factories, activeFactoryId }, null, 2);
      },

      importProjectJson: (json) => {
        try {
          const parsed = JSON.parse(json);
          if (!parsed.profile || !Array.isArray(parsed.factories) || parsed.factories.length === 0) {
            return false;
          }
          set({
            profile: parsed.profile,
            factories: parsed.factories,
            activeFactoryId: parsed.activeFactoryId || parsed.factories[0].id,
            expandedNodeIds: [],
          });
          return true;
        } catch {
          return false;
        }
      },
    }),
    {
      name: 'ficsit-flow-v1',
      partialize: (state) => ({
        locale: state.locale,
        profile: state.profile,
        factories: state.factories,
        activeFactoryId: state.activeFactoryId,
        expandedNodeIds: state.expandedNodeIds,
        flowDirection: state.flowDirection,
      }),
    }
  )
);
