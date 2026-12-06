import { GAME_DATA } from '../data/gameData';
import type { ProgressionProfile } from '../types/game';

export interface SaveImportSummary {
  sessionName: string;
  playDurationHours: number;
  detectedTier: number;
  detectedPhase: 1 | 2 | 3 | 4 | 5;
  detectedMaxBeltMk: 1 | 2 | 3 | 4 | 5 | 6;
  detectedMaxPipeMk: 1 | 2;
  detectedMaxMinerMk: 1 | 2 | 3;
  detectedBlueprintDesignerMk: 1 | 2 | 3;
  unlockedAlternates: string[];
  totalPurchasedSchematics: number;
}

/**
 * Parses a Satisfactory 1.0/1.1 .sav ArrayBuffer right in the browser and extracts
 * the player's real progression profile (Tier, Phase, Belt/Pipe/Miner Mk, Alternate Recipes).
 */
export async function importProgressionFromSave(
  fileName: string,
  buffer: ArrayBuffer
): Promise<SaveImportSummary> {
  const { Parser } = await import('@etothepii/satisfactory-file-parser');
  const save = Parser.ParseSave(fileName, buffer, { throwErrors: false });

  const purchasedPaths = new Set<string>();

  // Scan all levels for SchematicManager and UnlockSubsystem objects
  const levelsObj: any = save.levels ?? {};
  const allLevels: any[] = [
    ...(levelsObj.persistentLevel ? [levelsObj.persistentLevel] : []),
    ...Object.values(levelsObj.levels ?? {}),
    ...Object.values(levelsObj).filter((v: any) => v && Array.isArray(v.objects)),
  ];

  for (const level of allLevels) {
    for (const obj of level.objects ?? []) {
      if (
        obj.instanceName?.includes('schematicManager') ||
        obj.typePath?.includes('FGSchematicManager')
      ) {
        const purchasedProp: any = obj.properties?.mPurchasedSchematics;
        const values: any[] = purchasedProp?.values ?? [];
        for (const v of values) {
          const p: string = v?.pathName ?? v ?? '';
          if (typeof p === 'string' && p.length > 0) purchasedPaths.add(p);
        }
      }
    }
  }

  // Extract unlocked alternate recipes by matching known alternate recipe/schematic identifiers
  const altRecipeIds = Object.values(GAME_DATA.recipes)
    .filter((r) => r.isAlternate)
    .map((r) => r.id);

  const unlockedAlternates: string[] = [];
  const purchasedText = [...purchasedPaths].join('\n').toLowerCase();

  for (const rId of altRecipeIds) {
    // Match either Schematic_Alternate_<X> or Recipe_Alternate_<X> suffix
    const core = rId
      .replace(/^Recipe_Alternate_/, '')
      .replace(/^Recipe_/, '')
      .replace(/_C$/, '')
      .toLowerCase();
    if (
      purchasedText.includes(`alternate_${core}`) ||
      purchasedText.includes(`schematic_${core}`) ||
      purchasedText.includes(rId.toLowerCase())
    ) {
      unlockedAlternates.push(rId);
    }
  }

  // Detect highest unlocked Tier from Schematic_<tier>-<n>
  let detectedTier = 0;
  for (const p of purchasedPaths) {
    const m = p.match(/Schematic_(\d+)-\d+/i);
    if (m) {
      const t = Number(m[1]);
      if (t >= 0 && t <= 9 && t > detectedTier) detectedTier = t;
    }
  }

  const detectedPhase: 1 | 2 | 3 | 4 | 5 =
    detectedTier <= 2 ? 1 : detectedTier <= 4 ? 2 : detectedTier <= 6 ? 3 : detectedTier <= 8 ? 4 : 5;

  // Detect logistics tiers from schematic unlocks (fallback to tier-based defaults)
  const hasTier = (t: number) => detectedTier >= t;
  const detectedMaxBeltMk: 1 | 2 | 3 | 4 | 5 | 6 =
    purchasedText.includes('schematic_9-1') || hasTier(9)
      ? 6
      : purchasedText.includes('schematic_7-1') || hasTier(7)
      ? 5
      : purchasedText.includes('schematic_5-3') || hasTier(5)
      ? 4
      : purchasedText.includes('schematic_4-2') || hasTier(4)
      ? 3
      : purchasedText.includes('schematic_2-2') || hasTier(2)
      ? 2
      : 1;

  const detectedMaxPipeMk: 1 | 2 =
    purchasedText.includes('schematic_6-4') || hasTier(6) ? 2 : 1;

  const detectedMaxMinerMk: 1 | 2 | 3 =
    purchasedText.includes('schematic_8-2') || hasTier(8)
      ? 3
      : purchasedText.includes('schematic_4-1') || hasTier(4)
      ? 2
      : 1;

  const detectedBlueprintDesignerMk: 1 | 2 | 3 = hasTier(9) ? 3 : hasTier(6) ? 2 : 1;

  return {
    sessionName: save.header?.sessionName || fileName.replace(/\.sav$/i, ''),
    playDurationHours: Number(((save.header?.playDurationSeconds ?? 0) / 3600).toFixed(1)),
    detectedTier,
    detectedPhase,
    detectedMaxBeltMk,
    detectedMaxPipeMk,
    detectedMaxMinerMk,
    detectedBlueprintDesignerMk,
    unlockedAlternates,
    totalPurchasedSchematics: purchasedPaths.size,
  };
}

export function applySaveSummaryToProfile(
  current: ProgressionProfile,
  summary: SaveImportSummary
): ProgressionProfile {
  return {
    ...current,
    phase: summary.detectedPhase,
    maxTier: summary.detectedTier,
    maxBeltMk: summary.detectedMaxBeltMk,
    maxPipeMk: summary.detectedMaxPipeMk,
    maxMinerMk: summary.detectedMaxMinerMk,
    blueprintDesignerMk: summary.detectedBlueprintDesignerMk,
    unlockedAlternates: Array.from(
      new Set([...current.unlockedAlternates, ...summary.unlockedAlternates])
    ),
  };
}
