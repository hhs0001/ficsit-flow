import { describe, expect, it } from 'vitest';
import { Parser } from '@etothepii/satisfactory-file-parser';
import { createProfileForPhase } from '../data/gameData';
import { solveFactory } from './solver';
import { buildBlueprintForNode } from './blueprintExporter';
import type { FactoryConfig } from '../types/game';

describe('Satisfactory Blueprint (.sbp/.sbpcfg) Exporter', () => {
  it('generates valid binary .sbp and .sbpcfg files that round-trip through Parser.ParseBlueprintFiles', async () => {
    const profile = createProfileForPhase(2);
    const config: FactoryConfig = {
      id: 'bp-test',
      name: 'Constructor Test',
      targets: [
        { id: 't1', kind: 'item', itemId: 'Desc_IronPlate_C', mode: 'exact', ratePerMin: 120 },
      ],
      resourceLimits: [],
      externalInputs: [],
      objective: 'resources',
      autoUnderclock: true,
      manifoldStyle: 'manifold',
      clockOverrides: {},
      somersloopOverrides: {},
      builtChecklist: {},
    };

    const solved = await solveFactory(config, profile);
    expect(solved.status).toBe('optimal');
    const plateNode = solved.nodes.find((n) => n.recipeId === 'Recipe_IronPlate_C')!;
    expect(plateNode).toBeDefined();

    const exported = await buildBlueprintForNode(plateNode, profile);
    expect(exported.sbpBytes.byteLength).toBeGreaterThan(100);
    expect(exported.sbpcfgBytes.byteLength).toBeGreaterThan(20);
    expect(exported.machinesIncluded).toBeGreaterThan(0);

    // Round-trip parse verification!
    const parsed = Parser.ParseBlueprintFiles(
      exported.blueprintName,
      exported.sbpBytes.buffer,
      exported.sbpcfgBytes.buffer
    );
    expect(parsed.objects.length).toBeGreaterThan(exported.machinesIncluded);
    expect(parsed.config.description).toContain('FicsitFlow');
    expect(exported.plan.stats.belts).toBeGreaterThan(0);
    expect(exported.plan.stats.powerPoles).toBeGreaterThan(0);
    expect(exported.plan.stats.powerWires).toBeGreaterThan(0);
    expect(parsed.header.recipeReferences.length).toBe(1);
    expect(parsed.header.recipeReferences[0].pathName).toContain('Recipe_IronPlate');
  });
});
