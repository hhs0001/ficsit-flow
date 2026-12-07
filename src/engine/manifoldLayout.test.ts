import { describe, expect, it } from 'vitest';
import { createProfileForPhase } from '../data/gameData';
import { solveFactory } from './solver';
import { buildManifoldLayout, computeOptimalRowPartition } from './manifoldLayout';
import { calculateFactoryFootprintAndBom } from './footprint';
import { computeMacroLayout } from './macroLayout';
import { routeCrossSectionBelts } from './crossSectionRouter';
import { buildScene3DData } from './scene3dLayout';
import { generateBuildGuideSteps } from './buildGuide';
import type { FactoryConfig } from '../types/game';

describe('Smart Manifold Layout & Footprint Engine', () => {
  it('chunks 16x Coal Generators cleanly into [6, 6, 4] for Pipe Mk.1 + Belt Mk.2 with zero overlapping lanes', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const config: FactoryConfig = {
      id: 'coal-1200',
      name: '1200 MW Coal Plant',
      targets: [
        {
          id: 't1',
          kind: 'power',
          itemId: 'Desc_Coal_C',
          powerRecipeId: 'Power_Build_GeneratorCoal_C_Desc_Coal_C',
          mode: 'exact',
          ratePerMin: 1200,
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
    };

    const solved = await solveFactory(config, profile);
    expect(solved.status).toBe('optimal');
    const coalNode = solved.nodes.find((n) => n.isPowerNode)!;
    const waterExtNode = solved.nodes.find((n) => n.recipeId === 'EXTNODE:Desc_Water_C')!;
    const coalMinerNode = solved.nodes.find((n) => n.recipeId === 'EXTNODE:Desc_Coal_C')!;
    expect(computeOptimalRowPartition(waterExtNode, profile)).toEqual([2, 2, 2]);
    expect(computeOptimalRowPartition(coalMinerNode, profile)).toEqual([1, 1]);

    const rows = computeOptimalRowPartition(coalNode, profile);
    expect(rows).toEqual([6, 6, 4]);

    const mf = buildManifoldLayout(coalNode, profile);
    expect(mf.machines).toHaveLength(16);

    // Every spine lane must have a distinct X coordinate with generous spacing
    const xs = mf.inputSpineLanes.map((l) => l.x);
    expect(new Set(xs).size).toBe(xs.length);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(24);
    }

    // Coal (240/m on Belt Mk.2 = 120/m) uses 2 belts (120 + 120) -> 2 Spine DIV + 1 Spine UNI!
    const coalLanes = mf.inputSpineLanes.filter((l) => l.itemId === 'Desc_Coal_C');
    expect(coalLanes).toHaveLength(2);
    expect(coalLanes.map((l) => l.ratePerMin)).toEqual([120, 120]);
    expect(
      mf.junctions.filter((j) => j.itemId === 'Desc_Coal_C' && j.role === 'spine-split')
    ).toHaveLength(2);
    expect(
      mf.junctions.filter((j) => j.itemId === 'Desc_Coal_C' && j.role === 'spine-merge')
    ).toHaveLength(1);

    // Water (720 m³/m = 6x Water Extractors) uses 3 Pipe Mk.1 lanes of 240 m³/m (2 extractors each, 80% load = zero sloshing!)
    // with explicit Pipe DIV (240 -> 30 + 30 + 180) and Pipe UNI (240 + 30 -> 270 on Rows 1 & 2)!
    const waterLanes = mf.inputSpineLanes.filter((l) => l.itemId === 'Desc_Water_C');
    expect(waterLanes).toHaveLength(3);
    expect(waterLanes.map((l) => l.ratePerMin)).toEqual([240, 240, 240]);
    expect(
      mf.junctions.filter((j) => j.itemId === 'Desc_Water_C' && j.kind === 'pipe-splitter')
    ).toHaveLength(15); // 2 spine pipe-splits + 13 row pipe-splits
    expect(
      mf.junctions.filter((j) => j.itemId === 'Desc_Water_C' && j.kind === 'pipe-merger')
    ).toHaveLength(2); // 2 spine pipe-mergers (240 + 30 -> 270 on Row 1 & Row 2)

    // No two junctions at the exact same (x, y)
    const jKeys = mf.junctions.map((j) => `${Math.round(j.x)},${Math.round(j.y)}`);
    expect(new Set(jKeys).size).toBe(jKeys.length);

    // Footprint & BOM calculation
    const fp = calculateFactoryFootprintAndBom(solved, profile, { [coalNode.recipeId]: mf });
    expect(fp.totalFoundations).toBeGreaterThan(20);
    expect(fp.bom.length).toBeGreaterThan(0);
    expect(fp.totalInventorySlots).toBeGreaterThan(0);

    // Macro ELK layout with expanded node
    const macro = await computeMacroLayout(solved, new Set([coalNode.recipeId]), {
      [coalNode.recipeId]: mf,
    });
    expect(macro.nodes.length).toBe(3); // RAW Coal, RAW Water, Coal Generator block
    expect(macro.edges.length).toBe(2);
    const block = macro.nodes.find((n) => n.id === coalNode.recipeId);
    expect(block?.expanded).toBe(true);
    expect(block?.width).toBe(mf.totalWidth);

    // Load Balancer mode produces balanced splitter tree & 0s warm-up!
    const balanced = buildManifoldLayout(coalNode, profile, undefined, 'balancer');
    expect(balanced.style).toBe('balancer');
    expect(balanced.warmUpSeconds).toBe(0);
    expect(balanced.splitterCount).toBeGreaterThan(0);

    // Guided Build Steps produces extractor row steps (2 coal miner rows + 3 water extractor rows) + 3 coal gen row steps
    const waterMf = buildManifoldLayout(waterExtNode, profile);
    const coalMinerMf = buildManifoldLayout(coalMinerNode, profile);
    const steps = generateBuildGuideSteps(
      solved,
      profile,
      {
        [coalNode.recipeId]: mf,
        [waterExtNode.recipeId]: waterMf,
        [coalMinerNode.recipeId]: coalMinerMf,
      },
      'pt-BR'
    );
    expect(steps.filter((s) => s.kind === 'extraction')).toHaveLength(5);
    expect(steps.filter((s) => s.kind === 'row')).toHaveLength(3);

    // Every boundary output port exits cleanly on the right edge (x === totalWidth), NEVER dead-ending at bottom!
    for (const m of [mf, waterMf, coalMinerMf]) {
      for (const p of m.outputPorts) {
        expect(p.x).toBe(m.totalWidth);
        expect(p.y).toBeLessThan(m.totalHeight);
      }
      for (const s of m.segments) {
        expect(s.y2).toBeLessThan(m.totalHeight);
      }
      // Every input port enters on left edge (x === 0) with strictly distinct Y coordinates
      const inYs = m.inputPorts.map((p) => Math.round(p.y));
      expect(new Set(inYs).size).toBe(inYs.length);
    }
    expect(coalMinerMf.outputPorts).toHaveLength(2);
    expect(waterMf.outputPorts).toHaveLength(3);
    expect(mf.inputPorts).toHaveLength(5); // 2 Coal + 3 Water

    // Cross-section router connects 2 Coal lanes + 3 Water lanes directly port-to-port!
    const fullMacro = await computeMacroLayout(
      solved,
      new Set([coalNode.recipeId, waterExtNode.recipeId, coalMinerNode.recipeId]),
      {
        [coalNode.recipeId]: mf,
        [waterExtNode.recipeId]: waterMf,
        [coalMinerNode.recipeId]: coalMinerMf,
      }
    );
    const routed = routeCrossSectionBelts(fullMacro, {
      [coalNode.recipeId]: mf,
      [waterExtNode.recipeId]: waterMf,
      [coalMinerNode.recipeId]: coalMinerMf,
    }, profile);
    expect(routed.segments.filter((s) => s.itemId === 'Desc_Coal_C').length).toBeGreaterThanOrEqual(2);
    expect(routed.segments.filter((s) => s.itemId === 'Desc_Water_C').length).toBeGreaterThanOrEqual(3);
  });

  it('routes Modular Frame 2.5/min with zero dead-end belts and explicit corridor DIV splitters', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const config: FactoryConfig = {
      id: 'mod-frame',
      name: 'Modular Frame 2.5/min',
      targets: [
        {
          id: 't-mf',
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
    };

    const solved = await solveFactory(config, profile);
    expect(solved.status).toBe('optimal');

    const mfs: Record<string, ReturnType<typeof buildManifoldLayout>> = {};
    for (const n of solved.nodes) {
      mfs[n.recipeId] = buildManifoldLayout(n, profile);
      // No segment should ever terminate at the bottom border of a section
      for (const seg of mfs[n.recipeId].segments) {
        expect(seg.y2).toBeLessThan(mfs[n.recipeId].totalHeight);
      }
      // Every non-power section outputs cleanly on the right edge
      expect(mfs[n.recipeId].outputPorts.every((p) => p.x === mfs[n.recipeId].totalWidth)).toBe(true);
    }

    const macro = await computeMacroLayout(
      solved,
      new Set(solved.nodes.map((n) => n.recipeId)),
      mfs
    );
    const routed = routeCrossSectionBelts(macro, mfs, profile);

    // Iron Ingot (Smelter -> Plates + Rods) and Iron Rod (Rods -> Screws + Modular Frame) each get an explicit corridor DIV!
    const splitters = routed.junctions.filter((j) => j.kind === 'splitter');
    expect(splitters.some((j) => j.itemId === 'Desc_IronIngot_C')).toBe(true);
    expect(splitters.some((j) => j.itemId === 'Desc_IronRod_C')).toBe(true);

    // 3D Scene Layout builds all 12 physical machines + zones + conduits with 8m-snapped foundation bounds
    const scene3d = buildScene3DData(solved, macro, mfs, routed, {}, profile, 'pt-BR');
    expect(scene3d.machines).toHaveLength(12);
    expect(scene3d.conduits.length).toBeGreaterThan(15);
    expect(scene3d.junctions.length).toBeGreaterThan(4);
    expect(Math.abs(scene3d.bounds.minX % 8)).toBe(0);
    expect(Math.abs(scene3d.bounds.maxX % 8)).toBe(0);
  });
});
