import rawGameData from './game-data.json';
import type {
  GameData,
  GameItem,
  GameMachine,
  GameRecipe,
  Locale,
  LocalizedText,
  ProgressionProfile,
} from '../types/game';

export const GAME_DATA = rawGameData as unknown as GameData;

export function t(text: LocalizedText | undefined, locale: Locale): string {
  if (!text) return '';
  return text[locale] || text.en;
}

export function getItem(id: string): GameItem | undefined {
  return GAME_DATA.items[id];
}

export function getRecipe(id: string): GameRecipe | undefined {
  return GAME_DATA.recipes[id];
}

export function getMachine(id: string): GameMachine | undefined {
  return GAME_DATA.machines[id];
}

export function getBeltCapacity(mk: number): number {
  const found = GAME_DATA.belts.find((b) => b.mk === mk);
  return found ? found.capacity : 60;
}

export function getPipeCapacity(mk: number): number {
  const found = GAME_DATA.pipes.find((p) => p.mk === mk);
  return found ? found.capacity : 300;
}

export function getMinerNormalRate(mk: number): number {
  const found = GAME_DATA.miners.find((m) => m.mk === mk);
  return found ? found.baseRateNormal : 60;
}

export function getMinRequiredBeltMk(ratePerMin: number, maxMk: number): number {
  for (const b of GAME_DATA.belts) {
    if (b.mk > maxMk) break;
    if (b.capacity >= ratePerMin - 1e-6) return b.mk;
  }
  return maxMk;
}

export function getMinRequiredPipeMk(ratePerMin: number, maxMk: number): number {
  for (const p of GAME_DATA.pipes) {
    if (p.mk > maxMk) break;
    if (p.capacity >= ratePerMin - 1e-6) return p.mk;
  }
  return maxMk;
}

/** Default progression preset for a given Space Elevator Phase (1..5) */
export function createProfileForPhase(phase: 1 | 2 | 3 | 4 | 5): ProgressionProfile {
  const presets: Record<1 | 2 | 3 | 4 | 5, Omit<ProgressionProfile, 'unlockedAlternates' | 'disabledRecipes'>> = {
    1: {
      phase: 1,
      maxTier: 2,
      maxBeltMk: 2,
      maxPipeMk: 1,
      maxMinerMk: 1,
      blueprintDesignerMk: 1,
      allowOverclock: true,
      maxClockPercent: 250,
      allowSomersloops: false,
      maxSomersloops: 0,
    },
    2: {
      phase: 2,
      maxTier: 4,
      maxBeltMk: 3,
      maxPipeMk: 1,
      maxMinerMk: 2,
      blueprintDesignerMk: 1,
      allowOverclock: true,
      maxClockPercent: 250,
      allowSomersloops: true,
      maxSomersloops: 4,
    },
    3: {
      phase: 3,
      maxTier: 6,
      maxBeltMk: 4,
      maxPipeMk: 2,
      maxMinerMk: 2,
      blueprintDesignerMk: 2,
      allowOverclock: true,
      maxClockPercent: 250,
      allowSomersloops: true,
      maxSomersloops: 10,
    },
    4: {
      phase: 4,
      maxTier: 8,
      maxBeltMk: 5,
      maxPipeMk: 2,
      maxMinerMk: 3,
      blueprintDesignerMk: 2,
      allowOverclock: true,
      maxClockPercent: 250,
      allowSomersloops: true,
      maxSomersloops: 20,
    },
    5: {
      phase: 5,
      maxTier: 9,
      maxBeltMk: 6,
      maxPipeMk: 2,
      maxMinerMk: 3,
      blueprintDesignerMk: 3,
      allowOverclock: true,
      maxClockPercent: 250,
      allowSomersloops: true,
      maxSomersloops: 40,
    },
  };
  return {
    ...presets[phase],
    unlockedAlternates: [],
    disabledRecipes: [],
  };
}

/** Rarity weights per unit/min of raw resource (for 'resources' optimization objective) */
export const RAW_RESOURCE_WEIGHTS: Record<string, number> = {
  Desc_Water_C: 0.05,
  Desc_OreIron_C: 1.0,
  Desc_Stone_C: 1.1,
  Desc_OreCopper_C: 1.8,
  Desc_Coal_C: 2.2,
  Desc_LiquidOil_C: 3.5,
  Desc_OreGold_C: 4.5,
  Desc_RawQuartz_C: 5.0,
  Desc_Sulfur_C: 5.5,
  Desc_NitrogenGas_C: 4.0,
  Desc_OreBauxite_C: 7.5,
  Desc_OreUranium_C: 18.0,
  Desc_SAM_C: 12.0,
};

/** Global Satisfactory 1.0 map maximum extraction limits (used as sanity upper bounds) */
export const MAP_RESOURCE_CAPS: Record<string, number> = {
  Desc_Water_C: 1_000_000,
  Desc_OreIron_C: 92_100,
  Desc_Stone_C: 69_900,
  Desc_OreCopper_C: 36_900,
  Desc_Coal_C: 42_300,
  Desc_LiquidOil_C: 12_600,
  Desc_OreGold_C: 15_000,
  Desc_RawQuartz_C: 13_500,
  Desc_Sulfur_C: 10_800,
  Desc_NitrogenGas_C: 12_000,
  Desc_OreBauxite_C: 12_300,
  Desc_OreUranium_C: 2_100,
  Desc_SAM_C: 10_200,
};
