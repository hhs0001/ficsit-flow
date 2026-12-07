import { describe, expect, it } from 'vitest';
import { createProfileForPhase, GAME_DATA } from '../data/gameData';
import {
  computeWeightedGeometricMedian,
  evaluateCandidateSites,
  evaluateLegTransport,
} from './sitePlanner';
import { findBestWorldSpotsForFactory, WORLD_NODES } from '../data/worldMapData';
import { solveFactory } from './solver';
import type { FactoryConfig, FactorySitePlan } from '../types/game';

describe('Factory Site & Transport Planner + 1.0/1.1 Mechanics', () => {
  it('evaluates Belt, Truck, Train (27s pause), and Drone throughput for far Iron + near Coal', () => {
    const profile = { ...createProfileForPhase(3), maxTier: 7, maxBeltMk: 4 as const, maxPipeMk: 2 as const };
    const sitePlan: FactorySitePlan = {
      factoryX: 0,
      factoryY: 0,
      clusters: [
        {
          id: 'iron',
          itemId: 'Desc_OreIron_C',
          label: '3× Ferro (Longe)',
          xMeters: -900,
          yMeters: 0,
          ratePerMin: 360,
          transportMode: 'auto',
        },
        {
          id: 'coal',
          itemId: 'Desc_Coal_C',
          label: '3× Carvão (Perto)',
          xMeters: 150,
          yMeters: 0,
          ratePerMin: 360,
          transportMode: 'auto',
        },
      ],
    };

    const ironLeg = evaluateLegTransport(sitePlan.clusters[0], 0, 0, profile);
    expect(ironLeg.distanceMeters).toBe(900);
    expect(ironLeg.options.belt.unitsNeeded).toBe(1); // 360/m fits on 1x Belt Mk.4 (480/m)
    expect(ironLeg.options.train.feasible).toBe(true);
    expect(ironLeg.options.train.roundTripSeconds).toBeGreaterThanOrEqual(54); // Includes 27s load + 27s unload!
    expect(ironLeg.options.train.unitsNeeded).toBeGreaterThanOrEqual(1);
    expect(ironLeg.options.truck.feasible).toBe(true);
    expect(ironLeg.options.drone.feasible).toBe(true);

    const coalLeg = evaluateLegTransport(sitePlan.clusters[1], 0, 0, profile);
    expect(coalLeg.distanceMeters).toBe(150);
    expect(coalLeg.recommendedMode).toBe('belt');

    // Candidate sites should rank building efficiently and identify a best site
    const sites = evaluateCandidateSites(sitePlan, profile);
    expect(sites.length).toBeGreaterThanOrEqual(2);
    expect(sites[0].isBest).toBe(true);
  });

  it('pulls optimal factory placement toward heavy fluid water clusters and computes pipeline pumps', () => {
    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxPipeMk: 1 as const };
    const sitePlan: FactorySitePlan = {
      factoryX: 0,
      factoryY: 0,
      clusters: [
        {
          id: 'water',
          itemId: 'Desc_Water_C',
          label: 'Água',
          xMeters: 0,
          yMeters: 600,
          elevationMeters: 40,
          ratePerMin: 720,
          transportMode: 'belt',
        },
        {
          id: 'coal',
          itemId: 'Desc_Coal_C',
          label: 'Carvão',
          xMeters: 600,
          yMeters: 0,
          elevationMeters: 0,
          ratePerMin: 240,
          transportMode: 'belt',
        },
      ],
    };

    const waterLeg = evaluateLegTransport(sitePlan.clusters[0], 0, 0, profile);
    expect(waterLeg.options.belt.unitsNeeded).toBe(3); // 720 m³/m -> 3x Pipe Mk.1
    expect(waterLeg.options.belt.pumpsNeeded).toBeGreaterThan(0); // 40m climb > 10m base headlift!
    expect(waterLeg.options.truck.feasible).toBe(false); // Trucks cannot carry raw fluids

    // Geometric median weighted by fluid penalty (7.2 vs 2.0) must pull close to Water (0, 600)!
    const median = computeWeightedGeometricMedian([
      { x: 0, y: 600, weight: waterLeg.logisticsWeight },
      { x: 600, y: 0, weight: 2.0 },
    ]);
    expect(median.y).toBeGreaterThan(500);
    expect(median.x).toBeLessThan(100);
  });

  it('includes Smelter 1 Somersloop slot and Nitrogen Resource Well Pressurizer in game data', () => {
    expect(GAME_DATA.machines['Build_SmelterMk1_C']?.somersloopSlots).toBe(1);
    expect(GAME_DATA.machines['Build_FrackingSmasher_C']).toBeDefined();
  });

  it('supports Zero Nuclear Waste constraint on Uranium Power Plants', async () => {
    const profile = createProfileForPhase(4); // Tier 8 -> Nuclear + Plutonium reprocessing unlocked
    const cfg: FactoryConfig = {
      id: 'nuke-zero',
      name: 'Zero Waste Nuclear',
      targets: [
        {
          id: 't-nuke',
          kind: 'power',
          itemId: 'Desc_NuclearFuelRod_C',
          powerRecipeId: 'Power_Build_GeneratorNuclear_C_Desc_NuclearFuelRod_C',
          mode: 'exact',
          ratePerMin: 10000,
        },
      ],
      resourceLimits: [],
      externalInputs: [],
      objective: 'resources',
      autoUnderclock: true,
      zeroNuclearWaste: true,
      manifoldStyle: 'manifold',
      clockOverrides: {},
      somersloopOverrides: {},
      builtChecklist: {},
    };

    const res = await solveFactory(cfg, profile);
    expect(res.status).toBe('optimal');
    // Zero leftover Uranium Waste!
    expect(res.byproducts.some((b) => b.itemId === 'Desc_NuclearWaste_C')).toBe(false);
    // Reprocessed into Plutonium Fuel Rods (sinkable!)
    expect(res.byproducts.some((b) => b.itemId === 'Desc_PlutoniumFuelRod_C')).toBe(true);
    // Variable power peak (Particle Accelerator) computed and >= average consumption
    expect(res.peakPowerConsumptionMW).toBeGreaterThan(res.totalPowerConsumptionMW);
    expect(res.recommendedBatteries).toBeGreaterThan(0);
  });

  it('loads all 625 real Satisfactory 1.0/1.1 world nodes and finds top 3 real map spots for Iron + Coal', () => {
    expect(WORLD_NODES.length).toBe(625);
    expect(WORLD_NODES.filter((n) => n.itemId === 'Desc_OreIron_C').length).toBe(127);
    expect(WORLD_NODES.filter((n) => n.itemId === 'Desc_Coal_C').length).toBe(62);

    const profile = { ...createProfileForPhase(2), maxBeltMk: 2 as const, maxMinerMk: 2 as const };
    const spots = findBestWorldSpotsForFactory(
      [
        { itemId: 'Desc_OreIron_C', ratePerMin: 240 },
        { itemId: 'Desc_Coal_C', ratePerMin: 240 },
      ],
      profile,
      'pt-BR',
      3
    );
    expect(spots).toHaveLength(3);
    expect(spots[0].selectedNodes.length).toBeGreaterThanOrEqual(2);
    expect(spots[0].maxDistanceMeters).toBeLessThan(1200);
  });
});
