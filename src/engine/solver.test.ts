import { describe, expect, it } from 'vitest';
import { createProfileForPhase } from '../data/gameData';
import { computeResourceLimitTotal, solveFactory, translateResourceNodes } from './solver';
import { optimizePowerShards, optimizeSomersloops } from './optimizer';
import { buildManifoldLayout, computeOptimalRowPartition } from './manifoldLayout';
import type { FactoryConfig } from '../types/game';

function baseConfig(partial: Partial<FactoryConfig> = {}): FactoryConfig {
  return {
    id: 'test-factory',
    name: 'Test Factory',
    targets: [],
    resourceLimits: [],
    externalInputs: [],
    objective: 'resources',
    autoUnderclock: true,
    manifoldStyle: 'manifold',
    clockOverrides: {},
    somersloopOverrides: {},
    builtChecklist: {},
    ...partial,
  };
}

describe('HiGHS Production Solver', () => {
  it('solves 1200 MW Coal Power (16x Coal Generator) with Belt Mk.2 and Pipe Mk.1', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const config = baseConfig({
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
    });

    const res = await solveFactory(config, profile);
    expect(res.status).toBe('optimal');
    expect(res.totalPowerProductionMW).toBeCloseTo(1200, 1);
    // 3 end-to-end blocks: 16x Coal Generator + 2x Miner Mk.2 + 6x Water Extractor
    expect(res.nodes).toHaveLength(3);
    const coalGen = res.nodes.find((n) => n.isPowerNode)!;
    const coalMiner = res.nodes.find((n) => n.recipeId === 'EXTNODE:Desc_Coal_C')!;
    const waterPump = res.nodes.find((n) => n.recipeId === 'EXTNODE:Desc_Water_C')!;
    expect(coalGen.machineCount).toBe(16);
    expect(coalMiner.machineCount).toBe(2);
    expect(waterPump.machineCount).toBe(6);
    // Real net power accounts for 2x15MW Miners + 6x20MW Water Extractors = 150MW
    expect(res.netPowerMW).toBeCloseTo(1050, 1);

    const coal = res.rawResources.find((r) => r.itemId === 'Desc_Coal_C');
    const water = res.rawResources.find((r) => r.itemId === 'Desc_Water_C');
    expect(coal?.ratePerMin).toBeCloseTo(240, 1);
    expect(water?.ratePerMin).toBeCloseTo(720, 1);

    // 240 Coal / 120 (Belt Mk.2) = 2 parallel belts; 720 Water / 300 (Pipe Mk.1) = 3 parallel pipes
    const coalEdge = res.edges.find((e) => e.itemId === 'Desc_Coal_C');
    const waterEdge = res.edges.find((e) => e.itemId === 'Desc_Water_C');
    expect(coalEdge?.parallelLines).toBe(2);
    expect(waterEdge?.parallelLines).toBe(3);
    expect(res.warnings.some((w) => w.code === 'PIPE_SPLIT_REQUIRED')).toBe(true);
  });

  it('maximizes Coal Power MW from 2x Pure Coal nodes (240/min)', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const config = baseConfig({
      targets: [
        {
          id: 't1',
          kind: 'power',
          itemId: 'Desc_Coal_C',
          powerRecipeId: 'Power_Build_GeneratorCoal_C_Desc_Coal_C',
          mode: 'maximize',
          ratePerMin: 1,
        },
      ],
      resourceLimits: [{ itemId: 'Desc_Coal_C', maxPerMin: 240, nodeCount: 2, purity: 'pure' }],
    });

    const res = await solveFactory(config, profile);
    expect(res.status).toBe('optimal');
    expect(res.totalPowerProductionMW).toBeCloseTo(1200, 1);
  });

  it('maximizes Steel Beam production given limited Iron and Coal', async () => {
    const profile = createProfileForPhase(2);
    const config = baseConfig({
      targets: [
        {
          id: 't1',
          kind: 'item',
          itemId: 'Desc_SteelPlate_C',
          mode: 'maximize',
          ratePerMin: 1,
        },
      ],
      resourceLimits: [
        { itemId: 'Desc_OreIron_C', maxPerMin: 180 },
        { itemId: 'Desc_Coal_C', maxPerMin: 180 },
      ],
    });

    const res = await solveFactory(config, profile);
    expect(res.status).toBe('optimal');
    // Standard Steel Ingot: 45 Iron + 45 Coal -> 45 Steel Ingot. 180 of each -> 180 Steel Ingot -> 45 Steel Beam/min!
    const beam = res.finalOutputs.find((o) => o.itemId === 'Desc_SteelPlate_C');
    expect(beam?.ratePerMin).toBeCloseTo(45, 1);
  });

  it('respects unlocked alternate recipes (Cast Screw removes Iron Rod step)', async () => {
    const baseProfile = createProfileForPhase(1);
    const withCastScrew = {
      ...baseProfile,
      unlockedAlternates: ['Recipe_Alternate_Screw_C'],
    };

    const config = baseConfig({
      targets: [
        { id: 't1', kind: 'item', itemId: 'Desc_IronScrew_C', mode: 'exact', ratePerMin: 200 },
      ],
      objective: 'machines',
    });

    const resDefault = await solveFactory(config, baseProfile);
    const resAlt = await solveFactory(config, withCastScrew);

    expect(resDefault.status).toBe('optimal');
    expect(resAlt.status).toBe('optimal');
    expect(resAlt.nodes.some((n) => n.recipeId === 'Recipe_Alternate_Screw_C')).toBe(true);
    expect(resAlt.totalMachines).toBeLessThan(resDefault.totalMachines);
  });

  it('handles cyclic Water recycling in Aluminum production and emits VIP_JUNCTION_NEEDED', async () => {
    const profile = createProfileForPhase(4);
    const config = baseConfig({
      targets: [
        {
          id: 't1',
          kind: 'item',
          itemId: 'Desc_AluminumPlate_C',
          mode: 'exact',
          ratePerMin: 120,
        },
      ],
    });

    const res = await solveFactory(config, profile);
    expect(res.status).toBe('optimal');
    expect(res.nodes.length).toBeGreaterThan(2);
    expect(res.warnings.some((w) => w.code === 'VIP_JUNCTION_NEEDED')).toBe(true);
  });

  it('translates raw ore rates into practical Miner node options', () => {
    const opts = translateResourceNodes('Desc_OreIron_C', 480, 2, 4, true);
    expect(opts.length).toBeGreaterThan(0);
    // Miner Mk.2 Pure @ 100% = 240/m -> 2x Pure nodes
    expect(opts[0].purity).toBe('pure');
    expect(opts[0].nodeCount).toBe(2);
  });

  it('models mixed custom resource nodes (2x Impure Mk.1 @ 200% + 1x Normal Mk.1 @ 200% = 240/m) in MAX Modular Frame', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const, maxMinerMk: 1 as const };
    const limit = {
      itemId: 'Desc_OreIron_C',
      maxPerMin: 240,
      customNodes: [
        { id: 'g1', count: 2, purity: 'impure' as const, minerMk: 1 as const, clockPercent: 200 },
        { id: 'g2', count: 1, purity: 'normal' as const, minerMk: 1 as const, clockPercent: 200 },
      ],
    };
    expect(computeResourceLimitTotal(limit, profile.maxBeltMk, profile.maxPipeMk)).toBe(240);

    const cfg = baseConfig({
      targets: [
        { id: 't1', kind: 'item', itemId: 'Desc_ModularFrame_C', mode: 'maximize', ratePerMin: 1 },
      ],
      resourceLimits: [limit],
    });

    const res = await solveFactory(cfg, profile);
    expect(res.status).toBe('optimal');
    // 240 Iron Ore -> 10 Modular Frames/min!
    const mfOut = res.finalOutputs.find((o) => o.itemId === 'Desc_ModularFrame_C');
    expect(mfOut?.ratePerMin).toBeCloseTo(10, 1);

    const ironExt = res.nodes.find((n) => n.recipeId === 'EXTNODE:Desc_OreIron_C')!;
    expect(ironExt.machineCount).toBe(3);
    expect(ironExt.powerShardsNeeded).toBe(6); // 3 miners x 2 shards each
    expect(ironExt.machineInstances?.map((i) => i.outputRatePerMin)).toEqual([120, 60, 60]);

    // Capacity-aware packing for Belt Mk.2 (120/m): Row 1 = [120/m], Row 2 = [60/m + 60/m = 120/m]!
    expect(computeOptimalRowPartition(ironExt, profile)).toEqual([1, 2]);
    const layout = buildManifoldLayout(ironExt, profile);
    expect(layout.outputPorts).toHaveLength(2);
    expect(layout.outputPorts.map((p) => p.ratePerMin)).toEqual([120, 120]);
  });

  it('optimizes Somersloops and Power Shards automatically via LP solver', async () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const cfg = baseConfig({
      targets: [
        { id: 't1', kind: 'item', itemId: 'Desc_ModularFrame_C', mode: 'exact', ratePerMin: 2.5 },
      ],
    });

    const sloopOpt = await optimizeSomersloops(cfg, profile, 4);
    expect(sloopOpt).not.toBeNull();
    expect(sloopOpt!.totalLoopsUsed).toBeGreaterThan(0);
    expect(sloopOpt!.totalLoopsUsed).toBeLessThanOrEqual(4);
    expect(sloopOpt!.oreSavedPct).toBeGreaterThan(25);

    const shardOpt = await optimizePowerShards(cfg, profile, 4);
    expect(shardOpt).not.toBeNull();
    expect(shardOpt!.machinesSaved).toBeGreaterThan(0);
    expect(shardOpt!.totalShardsUsed).toBeLessThanOrEqual(4);
    expect(shardOpt!.optimized.totalMachines).toBeLessThan(shardOpt!.baseline.totalMachines);
  });

  it('handles Oil & Heavy Oil Residue across allow, fuel-power, coke-sink, coke-power, and recycle-all modes', async () => {
    const profile = createProfileForPhase(3); // Tier 5/6 unlocked (Refinery, Fuel Gen, Residual Fuel, Petroleum Coke)
    const oilLimit = {
      itemId: 'Desc_LiquidOil_C',
      maxPerMin: 180,
      customNodes: [
        { id: 'oil-n', count: 1, purity: 'normal' as const, minerMk: 1 as const, clockPercent: 100 },
        { id: 'oil-i', count: 1, purity: 'impure' as const, minerMk: 1 as const, clockPercent: 100 },
      ],
    };

    // Scenario A: User's exact Fábrica 6 (180 m³/m Oil -> Plastic MAX + Petroleum Coke MAX)
    const fabrica6Base = {
      targets: [
        { id: 't1', kind: 'item' as const, itemId: 'Desc_Plastic_C', mode: 'maximize' as const, ratePerMin: 1 },
        { id: 't2', kind: 'item' as const, itemId: 'Desc_PetroleumCoke_C', mode: 'maximize' as const, ratePerMin: 1 },
      ],
      resourceLimits: [oilLimit],
    };

    // 1) 'allow' leaves 20 m³/min Heavy Oil Residue + emits FLUID_BYPRODUCT_DEADLOCK warning
    const resAllow = await solveFactory(baseConfig({ ...fabrica6Base, oilByproductMode: 'allow' }), profile);
    expect(resAllow.status).toBe('optimal');
    const horAllow = resAllow.byproducts.find((b) => b.itemId === 'Desc_HeavyOilResidue_C');
    expect(horAllow?.ratePerMin).toBeCloseTo(20, 1);
    expect(resAllow.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')).toBe(true);

    // 2) 'fuel-power' converts the leftover 20 m³/min HOR into Residual Fuel & burns it in Fuel Generators (+166.7 MW, 0 HOR!)
    const resFuel = await solveFactory(baseConfig({ ...fabrica6Base, oilByproductMode: 'fuel-power' }), profile);
    expect(resFuel.status).toBe('optimal');
    expect(resFuel.byproducts.filter((b) => b.itemId === 'Desc_HeavyOilResidue_C')).toHaveLength(0);
    expect(resFuel.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')).toBe(false);
    expect(resFuel.totalPowerProductionMW).toBeCloseTo(166.67, 0);
    expect(resFuel.finalOutputs.find((o) => o.itemId === 'Desc_Plastic_C')?.ratePerMin).toBeCloseTo(120, 1);
    expect(resFuel.finalOutputs.find((o) => o.itemId === 'Desc_PetroleumCoke_C')?.ratePerMin).toBeCloseTo(120, 1);

    // 3) 'coke-sink' converts 100% HOR into solid Petroleum Coke (180/min total, 0 liquid deadlock!)
    const resCoke = await solveFactory(baseConfig({ ...fabrica6Base, oilByproductMode: 'coke-sink' }), profile);
    expect(resCoke.status).toBe('optimal');
    expect(resCoke.byproducts.filter((b) => b.itemId === 'Desc_HeavyOilResidue_C')).toHaveLength(0);
    expect(resCoke.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')).toBe(false);
    const extraCoke = resCoke.byproducts.find((b) => b.itemId === 'Desc_PetroleumCoke_C')?.ratePerMin ?? 0;
    expect(extraCoke).toBeCloseTo(60, 1);

    // 4) 'coke-power' burns all leftover Coke in Coal Generators (+180 MW, 0 HOR, 0 extra Coke!)
    const resCokePow = await solveFactory(baseConfig({ ...fabrica6Base, oilByproductMode: 'coke-power' }), profile);
    expect(resCokePow.status).toBe('optimal');
    expect(resCokePow.byproducts.filter((b) => b.itemId === 'Desc_HeavyOilResidue_C')).toHaveLength(0);
    expect(resCokePow.byproducts.filter((b) => b.itemId === 'Desc_PetroleumCoke_C')).toHaveLength(0);
    expect(resCokePow.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')).toBe(false);
    expect(resCokePow.totalPowerProductionMW).toBeCloseTo(180, 1);

    // 5) 'recycle-all' on Fuel Power (1000 MW) eliminates 100% Polymer Resin via Residual Plastic/Rubber!
    const resRecycle = await solveFactory(
      baseConfig({
        targets: [
          {
            id: 'tp',
            kind: 'power',
            itemId: 'Desc_LiquidFuel_C',
            powerRecipeId: 'Power_Build_GeneratorFuel_C_Desc_LiquidFuel_C',
            mode: 'exact',
            ratePerMin: 1000,
          },
        ],
        oilByproductMode: 'recycle-all',
      }),
      profile
    );
    expect(resRecycle.status).toBe('optimal');
    expect(resRecycle.totalPowerProductionMW).toBeCloseTo(1000, 1);
    expect(resRecycle.byproducts.filter((b) => b.itemId === 'Desc_PolymerResin_C')).toHaveLength(0);
    expect(resRecycle.warnings.some((w) => w.code === 'FLUID_BYPRODUCT_DEADLOCK')).toBe(false);
  });
});
