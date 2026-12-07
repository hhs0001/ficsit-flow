import { describe, expect, it } from 'vitest';
import { Parser } from '@etothepii/satisfactory-file-parser';
import { createProfileForPhase } from '../data/gameData';
import { solveFactory } from './solver';
import { buildBlueprintForNode } from './blueprintExporter';
import { buildFullFactorySbpBinary, planFactoryBlueprint } from './factoryBlueprintBuilder';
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

  it('builds a 3x3 vertical modular full-factory Modular Frame blueprint with Lifts + Output Storage and round-trips .sbp', async () => {
    const profile = createProfileForPhase(2);
    const config: FactoryConfig = {
      id: 'bp-full-modframe',
      name: 'Modular Frame 2.5',
      targets: [
        { id: 't-mf', kind: 'item', itemId: 'Desc_ModularFrame_C', mode: 'exact', ratePerMin: 2.5 },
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

    // 1. Vertical 3x3 + Modular Tileable + Output Storage
    const verticalPlan = planFactoryBlueprint(
      solved,
      profile,
      config.name,
      {
        widthFoundations: 3,
        lengthFoundations: 3,
        vertical: true,
        modularTileable: true,
        includeOutputStorage: true,
        includePowerGrid: true,
        includeWalls: false,
        includeExtractors: false,
      },
      'pt-BR'
    );

    expect(verticalPlan.widthFoundations).toBe(3);
    expect(verticalPlan.lengthFoundations).toBe(3);
    expect(verticalPlan.floorCount).toBeGreaterThanOrEqual(2);
    expect(verticalPlan.stats.lifts).toBeGreaterThan(0);
    expect(verticalPlan.stats.storages).toBe(1);
    expect(verticalPlan.stats.machines).toBeGreaterThanOrEqual(4);
    expect(verticalPlan.maxModularChainCount).toBeGreaterThanOrEqual(2);
    expect(verticalPlan.ports.some((p) => p.kind === 'pass-in')).toBe(true);
    expect(verticalPlan.ports.some((p) => p.kind === 'pass-out')).toBe(true);
    expect(verticalPlan.powerPoles.some((p) => p.isModularEdge)).toBe(true);

    // Binary .sbp + .sbpcfg round-trip verification!
    const bin = await buildFullFactorySbpBinary(verticalPlan, profile);
    expect(bin.sbpBytes.byteLength).toBeGreaterThan(200);
    expect(bin.sbpcfgBytes.byteLength).toBeGreaterThan(20);

    const parsed = Parser.ParseBlueprintFiles(
      bin.blueprintName,
      bin.sbpBytes.buffer,
      bin.sbpcfgBytes.buffer
    );
    expect(parsed.objects.length).toBeGreaterThan(verticalPlan.stats.machines);
    expect(parsed.objects.some((o) => o.typePath.includes('Build_ConveyorLiftMk'))).toBe(true);
    expect(parsed.objects.some((o) => o.typePath.includes('Build_StorageContainerMk'))).toBe(true);
    expect(parsed.header.recipeReferences.length).toBeGreaterThanOrEqual(3);

    // 2. Flat Single-Floor Mode (vertical: false, modularTileable: false)
    const flatPlan = planFactoryBlueprint(
      solved,
      profile,
      config.name,
      {
        widthFoundations: 4,
        lengthFoundations: 4,
        vertical: false,
        modularTileable: false,
        includeOutputStorage: true,
        includePowerGrid: true,
        includeWalls: false,
        includeExtractors: false,
      },
      'pt-BR'
    );

    expect(flatPlan.floorCount).toBe(1);
    expect(flatPlan.stats.lifts).toBe(0);
    expect(flatPlan.machines.every((m) => m.floorIndex === 0)).toBe(true);
    expect(flatPlan.ports.some((p) => p.kind === 'pass-in')).toBe(false);
    expect(flatPlan.powerPoles.some((p) => p.isModularEdge)).toBe(false);
  });
});
