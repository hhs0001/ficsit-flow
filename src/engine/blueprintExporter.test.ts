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

    // 1. Vertical + Modular Tileable + Output Storage + STRICT NO-CLIPPING (0 overlaps!)
    const verticalCleanPlan = planFactoryBlueprint(
      solved,
      profile,
      config.name,
      {
        widthFoundations: 4,
        lengthFoundations: 4,
        vertical: true,
        modularTileable: true,
        includeOutputStorage: true,
        includePowerGrid: true,
        includeWalls: false,
        includeExtractors: false,
        noClipping: true,
      },
      'pt-BR'
    );

    expect(verticalCleanPlan.floorCount).toBeGreaterThanOrEqual(2);
    expect(verticalCleanPlan.stats.lifts).toBeGreaterThan(0);
    expect(verticalCleanPlan.floorHoles.length).toBeGreaterThan(0);
    expect(verticalCleanPlan.stats.storages).toBe(1);
    expect(verticalCleanPlan.stats.machines).toBeGreaterThanOrEqual(4);
    expect(verticalCleanPlan.maxModularChainCount).toBeGreaterThanOrEqual(2);
    expect(verticalCleanPlan.ports.some((p) => p.kind === 'pass-in')).toBe(true);
    expect(verticalCleanPlan.ports.some((p) => p.kind === 'pass-out')).toBe(true);
    expect(verticalCleanPlan.powerPoles.some((p) => p.isModularEdge)).toBe(true);
    // Mathematical 3D AABB Zero-Clipping Guarantee (including Belt × Belt & Splitter × Splitter!)
    expect(verticalCleanPlan.clippingStats.machineMachineOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.machineJunctionOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.junctionJunctionOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.machineConduitOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.conduitConduitOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.machineLiftOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.liftLiftOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.roofOverlaps).toBe(0);
    expect(verticalCleanPlan.clippingStats.totalOverlaps).toBe(0);
    // Final OUT port always wired!
    expect(verticalCleanPlan.ports.some((p) => p.kind === 'output')).toBe(true);

    // Real Satisfactory multi-input side-by-side ports (Assemblers have 2 distinct horizontal ports!)
    const assembler = verticalCleanPlan.machines.find((m) => m.machineId === 'Build_AssemblerMk1_C');
    expect(assembler).toBeDefined();
    expect(assembler!.inputPortOffsets?.length).toBe(2);
    expect(
      Math.abs((assembler!.inputPortOffsets![1] ?? 0) - (assembler!.inputPortOffsets![0] ?? 0))
    ).toBeGreaterThanOrEqual(3.0);

    // Real Satisfactory Power Pole Mk.1 legal connection cap (<= 4 wires per pole, ZERO spiderweb!)
    const poleConnCounts = new Array<number>(verticalCleanPlan.powerPoles.length).fill(0);
    for (const w of verticalCleanPlan.powerWires) {
      poleConnCounts[w.sourceIdx] = (poleConnCounts[w.sourceIdx] ?? 0) + 1;
      if (w.targetIsPole) {
        poleConnCounts[w.targetIdx] = (poleConnCounts[w.targetIdx] ?? 0) + 1;
      }
    }
    expect(Math.max(...poleConnCounts)).toBeLessThanOrEqual(4);

    // Binary .sbp + .sbpcfg round-trip verification!
    const bin = await buildFullFactorySbpBinary(verticalCleanPlan, profile);
    expect(bin.sbpBytes.byteLength).toBeGreaterThan(200);
    expect(bin.sbpcfgBytes.byteLength).toBeGreaterThan(20);

    const parsed = Parser.ParseBlueprintFiles(
      bin.blueprintName,
      bin.sbpBytes.buffer,
      bin.sbpcfgBytes.buffer
    );
    expect(parsed.objects.length).toBeGreaterThan(verticalCleanPlan.stats.machines);
    expect(parsed.objects.some((o) => o.typePath.includes('Build_ConveyorLiftMk'))).toBe(true);
    expect(parsed.objects.some((o) => o.typePath.includes('Build_StorageContainerMk'))).toBe(true);
    expect(parsed.header.recipeReferences.length).toBeGreaterThanOrEqual(3);

    // 2. Uncapped Large Footprint (10x10) + Non-Modular Output Storage -> 0 Belt×Belt Clippings & OUT port!
    const largePlan = planFactoryBlueprint(
      solved,
      profile,
      'Large ModFrame 10x10',
      {
        widthFoundations: 10,
        lengthFoundations: 10,
        vertical: true,
        modularTileable: false,
        includeOutputStorage: true,
        includePowerGrid: true,
        includeWalls: false,
        includeExtractors: false,
        noClipping: true,
      },
      'pt-BR'
    );
    expect(largePlan.widthFoundations).toBe(10);
    expect(largePlan.lengthFoundations).toBe(10);
    expect(largePlan.ports.some((p) => p.kind === 'output')).toBe(true);
    expect(largePlan.clippingStats.conduitConduitOverlaps).toBe(0);
    expect(largePlan.clippingStats.totalOverlaps).toBe(0);

    // 3. Compact 3x3 Mode (noClipping: false) respects tight 3x3 footprint!
    const compactPlan = planFactoryBlueprint(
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
        noClipping: false,
      },
      'pt-BR'
    );
    expect(compactPlan.widthFoundations).toBe(3);
    expect(compactPlan.lengthFoundations).toBe(3);
    expect(compactPlan.floorCount).toBeGreaterThanOrEqual(2);

    // 4. Flat Single-Floor Mode (vertical: false, noClipping: true) -> also 0 clippings & OUT port!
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
        noClipping: true,
      },
      'pt-BR'
    );

    expect(flatPlan.floorCount).toBe(1);
    expect(flatPlan.stats.lifts).toBe(0);
    expect(flatPlan.machines.every((m) => m.floorIndex === 0)).toBe(true);
    expect(flatPlan.ports.some((p) => p.kind === 'pass-in')).toBe(false);
    expect(flatPlan.ports.some((p) => p.kind === 'output')).toBe(true);
    expect(flatPlan.powerPoles.some((p) => p.isModularEdge)).toBe(false);
    expect(flatPlan.clippingStats.conduitConduitOverlaps).toBe(0);
    expect(flatPlan.clippingStats.totalOverlaps).toBe(0);
  });
});
