import type {
  FactorySitePlan,
  GameData,
  ItemForm,
  ProgressionProfile,
  SiteClusterNode,
  SolveResult,
  TransportMode,
} from '../types/game';
import { GAME_DATA, getBeltCapacity, getPipeCapacity } from '../data/gameData';

export interface TransportOptionEvaluation {
  mode: Exclude<TransportMode, 'auto'>;
  available: boolean;
  requiredTier: number;
  feasible: boolean;
  /** Number of belts/pipes, vehicles, freight cars, or drones needed */
  unitsNeeded: number;
  unitLabelPt: string;
  unitLabelEn: string;
  /** Max throughput per single unit at this distance */
  perUnitThroughput: number;
  /** Total combined throughput of unitsNeeded */
  totalThroughput: number;
  utilizationPct: number; // 0..100+
  roundTripSeconds: number;
  powerMW: number;
  totalMeters: number;
  pumpsNeeded: number;
  fuelNotePt?: string;
  fuelNoteEn?: string;
  warningPt?: string;
  warningEn?: string;
}

export interface SiteLegAnalysis {
  cluster: SiteClusterNode;
  itemId: string;
  form: ItemForm;
  ratePerMin: number;
  distanceMeters: number;
  elevationMeters: number;
  recommendedMode: Exclude<TransportMode, 'auto'>;
  selectedMode: Exclude<TransportMode, 'auto'>;
  selectedEval: TransportOptionEvaluation;
  options: Record<Exclude<TransportMode, 'auto'>, TransportOptionEvaluation>;
  /** Weight used by the optimal-site geometric median solver */
  logisticsWeight: number;
}

export interface CandidateSiteEvaluation {
  id: string;
  labelPt: string;
  labelEn: string;
  xMeters: number;
  yMeters: number;
  totalBeltPipeMeters: number;
  totalWeightedCost: number;
  totalTransportPowerMW: number;
  maxLegDistanceMeters: number;
  legsSummary: string;
  savingsVsCurrentPct: number;
  isBest: boolean;
}

/**
 * Generates or synchronizes a FactorySitePlan from the active factory's solved raw resources & external inputs.
 */
export function syncSitePlanWithSolve(
  existing: FactorySitePlan | undefined,
  solveResult: SolveResult | undefined,
  externalInputs: { itemId: string; ratePerMin: number }[],
  locale: 'pt-BR' | 'en',
  gameData: GameData = GAME_DATA
): FactorySitePlan {
  const factoryX = existing?.factoryX ?? 0;
  const factoryY = existing?.factoryY ?? 0;
  const existingClusters = existing?.clusters ?? [];

  const requiredMap = new Map<string, number>();
  for (const rr of solveResult?.rawResources ?? []) {
    requiredMap.set(rr.itemId, (requiredMap.get(rr.itemId) ?? 0) + rr.ratePerMin);
  }
  for (const ext of externalInputs) {
    if (ext.ratePerMin > 0) {
      requiredMap.set(ext.itemId, (requiredMap.get(ext.itemId) ?? 0) + ext.ratePerMin);
    }
  }

  // Keep user-customized clusters (and update their rates if they match a solved resource)
  const clusters: SiteClusterNode[] = existingClusters.map((c) => {
    const solvedRate = requiredMap.get(c.itemId);
    if (solvedRate !== undefined) {
      return { ...c, ratePerMin: solvedRate };
    }
    return c;
  });

  // Add any newly required resources that don't have a cluster yet, placed neatly around the factory
  const missingItems = [...requiredMap.entries()].filter(
    ([itemId]) => !clusters.some((c) => c.itemId === itemId)
  );

  const defaultOffsets = [
    { x: -650, y: -220 },
    { x: -240, y: 260 },
    { x: 520, y: -320 },
    { x: 480, y: 340 },
    { x: -780, y: 360 },
    { x: 0, y: -560 },
  ];

  missingItems.forEach(([itemId, ratePerMin], idx) => {
    const it = gameData.items[itemId];
    const off = defaultOffsets[(clusters.length + idx) % defaultOffsets.length];
    clusters.push({
      id: `site-${itemId}-${Date.now()}-${idx}`,
      itemId,
      label: it ? it.name[locale] : itemId,
      xMeters: Math.round(factoryX + off.x),
      yMeters: Math.round(factoryY + off.y),
      elevationMeters: itemId === 'Desc_Water_C' ? 12 : 0,
      ratePerMin: Number(ratePerMin.toFixed(1)),
      transportMode: 'auto',
    });
  });

  return {
    factoryX,
    factoryY,
    clusters,
    droneFuelItemId: existing?.droneFuelItemId ?? 'Desc_Battery_C',
  };
}

/**
 * Evaluates ALL 5 Satisfactory transport modes (Belt/Pipe, Tractor, Truck, Train, Drone)
 * for a single resource leg (Cluster -> Factory) with real game physics!
 */
export function evaluateLegTransport(
  cluster: SiteClusterNode,
  factoryX: number,
  factoryY: number,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): SiteLegAnalysis {
  const item = gameData.items[cluster.itemId];
  const form: ItemForm = item?.form ?? 'solid';
  const isFluid = form !== 'solid';
  const stackSize = item?.stackSize || 100;
  const ratePerMin = Math.max(0.1, cluster.ratePerMin ?? 60);
  const distanceMeters = Math.max(
    1,
    Math.round(Math.hypot(cluster.xMeters - factoryX, cluster.yMeters - factoryY))
  );
  const elevationMeters = cluster.elevationMeters ?? 0;

  const beltCap = getBeltCapacity(profile.maxBeltMk);
  const pipeCap = getPipeCapacity(profile.maxPipeMk);
  const lineCap = isFluid ? pipeCap : beltCap;

  // 1. BELT / PIPE
  const linesNeeded = Math.max(1, Math.ceil(ratePerMin / lineCap - 1e-6));
  const pumpsPerPipe =
    isFluid && elevationMeters > 10
      ? Math.ceil((elevationMeters - 10) / (profile.maxTier >= 5 ? 50 : 20))
      : 0;
  const totalPumps = pumpsPerPipe * linesNeeded;
  const beltTotalMeters = Math.round(distanceMeters * linesNeeded);
  const beltEval: TransportOptionEvaluation = {
    mode: 'belt',
    available: true,
    requiredTier: 0,
    feasible: true,
    unitsNeeded: linesNeeded,
    unitLabelPt: isFluid ? `Cano Mk.${profile.maxPipeMk}` : `Esteira Mk.${profile.maxBeltMk}`,
    unitLabelEn: isFluid ? `Pipe Mk.${profile.maxPipeMk}` : `Belt Mk.${profile.maxBeltMk}`,
    perUnitThroughput: lineCap,
    totalThroughput: linesNeeded * lineCap,
    utilizationPct: Math.min(100, Math.round((ratePerMin / (linesNeeded * lineCap)) * 100)),
    roundTripSeconds: 0,
    powerMW: totalPumps * (profile.maxTier >= 5 ? 8 : 4),
    totalMeters: beltTotalMeters,
    pumpsNeeded: totalPumps,
    warningPt:
      distanceMeters > 800
        ? `Trecho longo (${distanceMeters}m × ${linesNeeded} = ${beltTotalMeters}m de ${isFluid ? 'cano' : 'esteira'})`
        : undefined,
    warningEn:
      distanceMeters > 800
        ? `Long run (${distanceMeters}m × ${linesNeeded} = ${beltTotalMeters}m total)`
        : undefined,
  };

  // 2. TRACTOR (Tier 3, solid only, 25 slots, ~50 km/h = 13.9 m/s, 18s docking)
  const tractorRoundTrip = Math.round((2 * distanceMeters) / 13.9 + 18);
  const tractorPerUnit = isFluid
    ? 0
    : Math.min(beltCap, (25 * stackSize) / (tractorRoundTrip / 60));
  const tractorsNeeded = isFluid
    ? 0
    : Math.max(1, Math.ceil(ratePerMin / Math.max(1, tractorPerUnit) - 1e-6));
  const tractorStations = Math.max(1, Math.ceil(ratePerMin / beltCap - 1e-6));
  const tractorEval: TransportOptionEvaluation = {
    mode: 'tractor',
    available: !isFluid && profile.maxTier >= 3,
    requiredTier: 3,
    feasible: !isFluid && tractorPerUnit > 0,
    unitsNeeded: tractorsNeeded,
    unitLabelPt: tractorsNeeded === 1 ? 'Trator' : 'Tratores',
    unitLabelEn: tractorsNeeded === 1 ? 'Tractor' : 'Tractors',
    perUnitThroughput: Number(tractorPerUnit.toFixed(1)),
    totalThroughput: Number((tractorsNeeded * tractorPerUnit).toFixed(1)),
    utilizationPct:
      !isFluid && tractorsNeeded > 0
        ? Math.min(100, Math.round((ratePerMin / (tractorsNeeded * tractorPerUnit)) * 100))
        : 0,
    roundTripSeconds: tractorRoundTrip,
    powerMW: isFluid ? 0 : tractorStations * 2 * 20,
    totalMeters: distanceMeters,
    pumpsNeeded: 0,
    fuelNotePt: isFluid ? 'Só sólidos' : `~${tractorsNeeded * 11} Carvão/min`,
    fuelNoteEn: isFluid ? 'Solids only' : `~${tractorsNeeded * 11} Coal/min`,
    warningPt: isFluid ? 'Trator não transporta fluidos' : undefined,
    warningEn: isFluid ? 'Tractors cannot carry fluids' : undefined,
  };

  // 3. TRUCK (Tier 5, solid only, 48 slots, ~65 km/h = 18.1 m/s, 20s docking)
  const truckRoundTrip = Math.round((2 * distanceMeters) / 18.1 + 20);
  const truckPerUnit = isFluid
    ? 0
    : Math.min(beltCap, (48 * stackSize) / (truckRoundTrip / 60));
  const trucksNeeded = isFluid
    ? 0
    : Math.max(1, Math.ceil(ratePerMin / Math.max(1, truckPerUnit) - 1e-6));
  const truckStations = Math.max(1, Math.ceil(ratePerMin / beltCap - 1e-6));
  const truckEval: TransportOptionEvaluation = {
    mode: 'truck',
    available: !isFluid && profile.maxTier >= 5,
    requiredTier: 5,
    feasible: !isFluid && truckPerUnit > 0,
    unitsNeeded: trucksNeeded,
    unitLabelPt: trucksNeeded === 1 ? 'Caminhão' : 'Caminhões',
    unitLabelEn: trucksNeeded === 1 ? 'Truck' : 'Trucks',
    perUnitThroughput: Number(truckPerUnit.toFixed(1)),
    totalThroughput: Number((trucksNeeded * truckPerUnit).toFixed(1)),
    utilizationPct:
      !isFluid && trucksNeeded > 0
        ? Math.min(100, Math.round((ratePerMin / (trucksNeeded * truckPerUnit)) * 100))
        : 0,
    roundTripSeconds: truckRoundTrip,
    powerMW: isFluid ? 0 : truckStations * 2 * 20,
    totalMeters: distanceMeters,
    pumpsNeeded: 0,
    fuelNotePt: isFluid ? 'Só sólidos' : `~${trucksNeeded * 15} Carvão/min`,
    fuelNoteEn: isFluid ? 'Solids only' : `~${trucksNeeded * 15} Coal/min`,
    warningPt: isFluid ? 'Caminhão não transporta fluidos' : undefined,
    warningEn: isFluid ? 'Trucks cannot carry fluids' : undefined,
  };

  // 4. TRAIN (Tier 6, 32 solid slots OR 1600 m³ fluid/car, 100 km/h = 27.8 m/s, REAL 27.08s platform docking pause!)
  const trainRoundTrip = Math.max(45, Math.round((2 * distanceMeters) / 27.8 + 54.16));
  const carCapacity = isFluid ? 1600 : 32 * stackSize;
  const trainByCargo = carCapacity / (trainRoundTrip / 60);
  // Real Satisfactory Freight Platform bottleneck: 2 belts/pipes pause for 27.08s every docking cycle!
  const platformCap = 2 * lineCap * Math.max(0.15, (trainRoundTrip - 27.08) / trainRoundTrip);
  const trainPerCar = Math.min(trainByCargo, platformCap);
  const carsNeeded = Math.max(1, Math.ceil(ratePerMin / Math.max(1, trainPerCar) - 1e-6));
  const locosNeeded = Math.max(1, Math.ceil(carsNeeded / 4));
  const trainEval: TransportOptionEvaluation = {
    mode: 'train',
    available: profile.maxTier >= 6,
    requiredTier: 6,
    feasible: true,
    unitsNeeded: carsNeeded,
    unitLabelPt: carsNeeded === 1 ? 'Vagão' : 'Vagões',
    unitLabelEn: carsNeeded === 1 ? 'Freight Car' : 'Freight Cars',
    perUnitThroughput: Number(trainPerCar.toFixed(1)),
    totalThroughput: Number((carsNeeded * trainPerCar).toFixed(1)),
    utilizationPct: Math.min(100, Math.round((ratePerMin / (carsNeeded * trainPerCar)) * 100)),
    roundTripSeconds: trainRoundTrip,
    powerMW: 2 * 50 + carsNeeded * 2 * 50 + locosNeeded * 65,
    totalMeters: distanceMeters,
    pumpsNeeded: 0,
    fuelNotePt: `Elétrico (${locosNeeded} loco · pausa 27s)`,
    fuelNoteEn: `Electric (${locosNeeded} loco · 27s dock pause)`,
    warningPt:
      trainPerCar < trainByCargo - 5
        ? 'Limitado pela pausa de 27s da plataforma (use buffer industrial na entrada/saída!)'
        : undefined,
    warningEn:
      trainPerCar < trainByCargo - 5
        ? 'Platform 27s dock-pause limited (use Industrial Storage buffers!)'
        : undefined,
  };

  // 5. DRONE (Tier 7, solid only, 9 slots, ~55 m/s cruising + 51s takeoff/landing cycle)
  const droneRoundTrip = Math.round((2 * distanceMeters) / 55 + 51);
  const dronePerUnit = isFluid ? 0 : (9 * stackSize) / (droneRoundTrip / 60);
  const dronesNeeded = isFluid
    ? 0
    : Math.max(1, Math.ceil(ratePerMin / Math.max(1, dronePerUnit) - 1e-6));
  const batteriesPerMin = Number((dronesNeeded * (4 + (distanceMeters / 1000) * 1.5)).toFixed(1));
  const droneEval: TransportOptionEvaluation = {
    mode: 'drone',
    available: !isFluid && profile.maxTier >= 7,
    requiredTier: 7,
    feasible: !isFluid && dronePerUnit > 0,
    unitsNeeded: dronesNeeded,
    unitLabelPt: dronesNeeded === 1 ? 'Drone' : 'Drones',
    unitLabelEn: dronesNeeded === 1 ? 'Drone' : 'Drones',
    perUnitThroughput: Number(dronePerUnit.toFixed(1)),
    totalThroughput: Number((dronesNeeded * dronePerUnit).toFixed(1)),
    utilizationPct:
      !isFluid && dronesNeeded > 0
        ? Math.min(100, Math.round((ratePerMin / (dronesNeeded * dronePerUnit)) * 100))
        : 0,
    roundTripSeconds: droneRoundTrip,
    powerMW: isFluid ? 0 : dronesNeeded * 2 * 100,
    totalMeters: distanceMeters,
    pumpsNeeded: 0,
    fuelNotePt: isFluid ? 'Só sólidos' : `~${batteriesPerMin} Bateria/min`,
    fuelNoteEn: isFluid ? 'Solids only' : `~${batteriesPerMin} Batteries/min`,
    warningPt: isFluid ? 'Drone só transporta fluidos embalados' : undefined,
    warningEn: isFluid ? 'Drones require packaged fluids' : undefined,
  };

  // Smart Automatic Recommendation based on Distance, Volume & Unlocked Tier
  let recommendedMode: Exclude<TransportMode, 'auto'> = 'belt';
  if (distanceMeters <= 380) {
    recommendedMode = 'belt';
  } else if (isFluid) {
    recommendedMode = distanceMeters >= 700 && profile.maxTier >= 6 ? 'train' : 'belt';
  } else {
    if (distanceMeters >= 900 && profile.maxTier >= 7 && ratePerMin <= dronePerUnit * 1.15) {
      recommendedMode = 'drone';
    } else if (distanceMeters >= 680 && profile.maxTier >= 6 && (linesNeeded >= 2 || distanceMeters >= 950)) {
      recommendedMode = 'train';
    } else if (distanceMeters >= 520 && profile.maxTier >= 5 && linesNeeded >= 2) {
      recommendedMode = 'truck';
    } else if (distanceMeters >= 520 && profile.maxTier >= 3 && linesNeeded >= 2) {
      recommendedMode = 'tractor';
    } else {
      recommendedMode = 'belt';
    }
  }

  const options: Record<Exclude<TransportMode, 'auto'>, TransportOptionEvaluation> = {
    belt: beltEval,
    tractor: tractorEval,
    truck: truckEval,
    train: trainEval,
    drone: droneEval,
  };

  const selectedMode: Exclude<TransportMode, 'auto'> =
    cluster.transportMode === 'auto' ? recommendedMode : cluster.transportMode;

  // Fluid pipes & high belt counts carry heavier site-location weight (you want the factory closer to them!)
  const logisticsWeight = Number((linesNeeded * (isFluid ? 2.4 : 1.0)).toFixed(2));

  return {
    cluster,
    itemId: cluster.itemId,
    form,
    ratePerMin,
    distanceMeters,
    elevationMeters,
    recommendedMode,
    selectedMode,
    selectedEval: options[selectedMode],
    options,
    logisticsWeight,
  };
}

/**
 * Computes the weighted Geometric Median (Weiszfeld's algorithm) for optimal factory placement!
 * Minimizes sum(weight_i * distance_i) across all resource clusters.
 */
export function computeWeightedGeometricMedian(
  points: { x: number; y: number; weight: number }[]
): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  let totalW = points.reduce((s, p) => s + p.weight, 0) || 1;
  let cx = points.reduce((s, p) => s + p.x * p.weight, 0) / totalW;
  let cy = points.reduce((s, p) => s + p.y * p.weight, 0) / totalW;

  for (let iter = 0; iter < 40; iter++) {
    let numX = 0;
    let numY = 0;
    let den = 0;
    let snapped: { x: number; y: number } | null = null;

    for (const p of points) {
      const dist = Math.hypot(cx - p.x, cy - p.y);
      if (dist < 1e-3) {
        snapped = { x: p.x, y: p.y };
        break;
      }
      const wOverD = p.weight / dist;
      numX += p.x * wOverD;
      numY += p.y * wOverD;
      den += wOverD;
    }

    if (snapped || den <= 1e-6) {
      if (snapped) {
        cx = snapped.x;
        cy = snapped.y;
      }
      break;
    }

    const nx = numX / den;
    const ny = numY / den;
    if (Math.hypot(nx - cx, ny - cy) < 0.5) {
      cx = nx;
      cy = ny;
      break;
    }
    cx = nx;
    cy = ny;
  }

  return { x: Math.round(cx), y: Math.round(cy) };
}

/**
 * Compares candidate factory locations: Current Position, Optimal Middle-Ground (Weighted Median),
 * and building right next to each individual Resource Cluster!
 */
export function evaluateCandidateSites(
  sitePlan: FactorySitePlan,
  profile: ProgressionProfile,
  gameData: GameData = GAME_DATA
): CandidateSiteEvaluation[] {
  if (sitePlan.clusters.length === 0) return [];

  const currentLegs = sitePlan.clusters.map((c) =>
    evaluateLegTransport(c, sitePlan.factoryX, sitePlan.factoryY, profile, gameData)
  );
  const currentWeightedCost = currentLegs.reduce(
    (s, l) => s + l.distanceMeters * l.logisticsWeight,
    0
  );

  const medianPt = computeWeightedGeometricMedian(
    currentLegs.map((l) => ({
      x: l.cluster.xMeters,
      y: l.cluster.yMeters,
      weight: l.logisticsWeight,
    }))
  );

  const candidates: {
    id: string;
    labelPt: string;
    labelEn: string;
    x: number;
    y: number;
  }[] = [
    {
      id: 'median',
      labelPt: '🎯 Meio-termo Ótimo (Ponderado)',
      labelEn: '🎯 Optimal Middle-Ground (Weighted)',
      x: medianPt.x,
      y: medianPt.y,
    },
    ...sitePlan.clusters.map((c) => ({
      id: `at-${c.id}`,
      labelPt: `📍 Construir perto de: ${c.label}`,
      labelEn: `📍 Build at: ${c.label}`,
      x: c.xMeters,
      y: c.yMeters,
    })),
  ];

  // Deduplicate candidates that land within 25m of each other (e.g. when median snaps to a heavy fluid cluster!)
  const deduped: typeof candidates = [];
  for (const cand of candidates) {
    if (!deduped.some((d) => Math.hypot(d.x - cand.x, d.y - cand.y) < 25)) {
      deduped.push(cand);
    }
  }

  const evals: CandidateSiteEvaluation[] = deduped.map((cand) => {
    const legs = sitePlan.clusters.map((c) =>
      evaluateLegTransport(c, cand.x, cand.y, profile, gameData)
    );
    const totalBeltPipeMeters = legs.reduce((s, l) => s + l.options.belt.totalMeters, 0);
    const totalWeightedCost = Math.round(
      legs.reduce((s, l) => s + l.distanceMeters * l.logisticsWeight, 0)
    );
    const totalTransportPowerMW = Math.round(
      legs.reduce((s, l) => s + l.selectedEval.powerMW, 0)
    );
    const maxLegDistanceMeters = Math.max(...legs.map((l) => l.distanceMeters), 0);
    const savingsVsCurrentPct =
      currentWeightedCost > 1
        ? Number((((currentWeightedCost - totalWeightedCost) / currentWeightedCost) * 100).toFixed(0))
        : 0;
    const legsSummary = legs
      .map((l) => `${l.cluster.label}: ${l.distanceMeters}m (${l.selectedEval.unitsNeeded}× ${l.selectedEval.unitLabelPt})`)
      .join(' · ');

    return {
      id: cand.id,
      labelPt: cand.labelPt,
      labelEn: cand.labelEn,
      xMeters: cand.x,
      yMeters: cand.y,
      totalBeltPipeMeters,
      totalWeightedCost,
      totalTransportPowerMW,
      maxLegDistanceMeters,
      legsSummary,
      savingsVsCurrentPct,
      isBest: false,
    };
  });

  evals.sort((a, b) => a.totalWeightedCost - b.totalWeightedCost);
  if (evals.length > 0) evals[0].isBest = true;

  return evals;
}
