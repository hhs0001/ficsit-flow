import type { Blueprint, SaveEntity } from '@etothepii/satisfactory-file-parser';
import JSZip from 'jszip';
import { GAME_DATA } from '../data/gameData';
import type { ProgressionProfile, SolvedNode } from '../types/game';
import { getBlueprintDesignerFoundations } from './footprint';

// Official Unreal asset paths for Satisfactory 1.0/1.1 buildables
const MACHINE_TYPE_PATHS: Record<string, string> = {
  Build_SmelterMk1_C: '/Game/FactoryGame/Buildable/Factory/SmelterMk1/Build_SmelterMk1.Build_SmelterMk1_C',
  Build_FoundryMk1_C: '/Game/FactoryGame/Buildable/Factory/FoundryMk1/Build_FoundryMk1.Build_FoundryMk1_C',
  Build_ConstructorMk1_C: '/Game/FactoryGame/Buildable/Factory/ConstructorMk1/Build_ConstructorMk1.Build_ConstructorMk1_C',
  Build_AssemblerMk1_C: '/Game/FactoryGame/Buildable/Factory/AssemblerMk1/Build_AssemblerMk1.Build_AssemblerMk1_C',
  Build_ManufacturerMk1_C: '/Game/FactoryGame/Buildable/Factory/ManufacturerMk1/Build_ManufacturerMk1.Build_ManufacturerMk1_C',
  Build_Packager_C: '/Game/FactoryGame/Buildable/Factory/Packager/Build_Packager.Build_Packager_C',
  Build_OilRefinery_C: '/Game/FactoryGame/Buildable/Factory/OilRefinery/Build_OilRefinery.Build_OilRefinery_C',
  Build_Blender_C: '/Game/FactoryGame/Buildable/Factory/Blender/Build_Blender.Build_Blender_C',
  Build_HadronCollider_C: '/Game/FactoryGame/Buildable/Factory/HadronCollider/Build_HadronCollider.Build_HadronCollider_C',
  Build_Converter_C: '/Game/FactoryGame/Buildable/Factory/Converter/Build_Converter.Build_Converter_C',
  Build_QuantumEncoder_C: '/Game/FactoryGame/Buildable/Factory/QuantumEncoder/Build_QuantumEncoder.Build_QuantumEncoder_C',
  Build_GeneratorCoal_C: '/Game/FactoryGame/Buildable/Factory/GeneratorCoal/Build_GeneratorCoal.Build_GeneratorCoal_C',
  Build_GeneratorFuel_C: '/Game/FactoryGame/Buildable/Factory/GeneratorFuel/Build_GeneratorFuel.Build_GeneratorFuel_C',
  Build_GeneratorNuclear_C: '/Game/FactoryGame/Buildable/Factory/GeneratorNuclear/Build_GeneratorNuclear.Build_GeneratorNuclear_C',
  Build_MinerMk1_C: '/Game/FactoryGame/Buildable/Factory/MinerMK1/Build_MinerMk1.Build_MinerMk1_C',
  Build_MinerMk2_C: '/Game/FactoryGame/Buildable/Factory/MinerMk2/Build_MinerMk2.Build_MinerMk2_C',
  Build_MinerMk3_C: '/Game/FactoryGame/Buildable/Factory/MinerMk3/Build_MinerMk3.Build_MinerMk3_C',
  Build_WaterPump_C: '/Game/FactoryGame/Buildable/Factory/WaterPump/Build_WaterPump.Build_WaterPump_C',
  Build_OilPump_C: '/Game/FactoryGame/Buildable/Factory/OilPump/Build_OilPump.Build_OilPump_C',
};

const BELT_TYPE_PATHS: Record<number, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk1/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C',
  2: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk2/Build_ConveyorBeltMk2.Build_ConveyorBeltMk2_C',
  3: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk3/Build_ConveyorBeltMk3.Build_ConveyorBeltMk3_C',
  4: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk4/Build_ConveyorBeltMk4.Build_ConveyorBeltMk4_C',
  5: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk5/Build_ConveyorBeltMk5.Build_ConveyorBeltMk5_C',
  6: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk6/Build_ConveyorBeltMk6.Build_ConveyorBeltMk6_C',
};

const PIPE_TYPE_PATHS: Record<number, string> = {
  1: '/Game/FactoryGame/Buildable/Factory/Pipeline/Build_Pipeline.Build_Pipeline_C',
  2: '/Game/FactoryGame/Buildable/Factory/PipelineMk2/Build_PipelineMK2.Build_PipelineMK2_C',
};

const SPLITTER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Splitter/Build_ConveyorAttachmentSplitter.Build_ConveyorAttachmentSplitter_C';
const MERGER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Merger/Build_ConveyorAttachmentMerger.Build_ConveyorAttachmentMerger_C';
const PIPE_JUNCTION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PipeJunction/Build_PipelineJunction_Cross.Build_PipelineJunction_Cross_C';
const FOUNDATION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Building/Foundation/Build_Foundation_8x1_01.Build_Foundation_8x1_01_C';
const POWER_POLE_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PowerPoleMk1/Build_PowerPoleMk1.Build_PowerPoleMk1_C';
const POWER_LINE_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PowerLine/Build_PowerLine.Build_PowerLine_C';

const ROOT_OBJ = 'Persistent_Level';

export interface BlueprintPreviewEntity {
  kind: 'foundation' | 'machine' | 'splitter' | 'merger' | 'pipe-junction' | 'power-pole';
  label: string;
  xMeters: number;
  yMeters: number;
  widthMeters: number;
  lengthMeters: number;
  clockPercent?: number;
}

export interface BlueprintPreviewLine {
  kind: 'belt' | 'pipe' | 'power-wire';
  x1Meters: number;
  y1Meters: number;
  x2Meters: number;
  y2Meters: number;
  mk?: number;
  sourceIdx?: number;
  targetIdx?: number;
  targetIsPole?: boolean;
}

export interface BlueprintTilePlan {
  blueprintName: string;
  machineId: string;
  recipeId: string;
  recipeAssetPath?: string;
  designerMk: 1 | 2 | 3;
  designerFoundations: number;
  designerMeters: number;
  machinesIncluded: number;
  tilesNeeded: number;
  beltMk: number;
  pipeMk: number;
  entities: BlueprintPreviewEntity[];
  lines: BlueprintPreviewLine[];
  stats: {
    foundations: number;
    machines: number;
    splitters: number;
    mergers: number;
    pipeJunctions: number;
    belts: number;
    pipes: number;
    powerPoles: number;
    powerWires: number;
  };
}

export interface BlueprintExportResult {
  blueprintName: string;
  sbpBytes: Uint8Array;
  sbpcfgBytes: Uint8Array;
  machinesIncluded: number;
  tilesNeeded: number;
  designerFoundations: number;
  plan: BlueprintTilePlan;
}

/**
 * Pure deterministic 3D/2D spatial layout planner for a Blueprint Designer tile (4x4, 5x5, or 6x6).
 * Powers BOTH the interactive Top-Down Blueprint Preview Modal AND the binary .sbp serializer!
 */
export function planBlueprintTile(
  node: SolvedNode,
  profile: ProgressionProfile,
  customName?: string
): BlueprintTilePlan {
  const machine = GAME_DATA.machines[node.machineId];
  const recipe = GAME_DATA.recipes[node.recipeId];
  const extItem = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
  if (!machine || (!recipe && !node.isExtractorNode)) {
    throw new Error(`Unknown machine/recipe for blueprint export: ${node.recipeId}`);
  }
  const labelEn = recipe ? recipe.name.en : `${machine.name.en}_${extItem?.name.en ?? 'Extract'}`;

  const designerF = getBlueprintDesignerFoundations(profile.blueprintDesignerMk);
  const designerMeters = designerF * 8;

  const dim = machine.dimensions;
  const machinePitchM = dim.width + 0.5;
  const maxPerRow = Math.max(1, Math.floor((designerMeters - 2) / machinePitchM));
  const machinesIncluded = Math.min(node.machineCount, maxPerRow);
  const tilesNeeded = Math.max(1, Math.ceil(node.machineCount / machinesIncluded));

  const safeName = (
    customName ||
    `FF_${labelEn.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 26)}_${machinesIncluded}x`
  ).replace(/^_+|_+$/g, '');

  const entities: BlueprintPreviewEntity[] = [];
  const lines: BlueprintPreviewLine[] = [];

  const solidInputsCount = node.inputs.filter((i) => GAME_DATA.items[i.itemId]?.form === 'solid').length;
  const fluidInputsCount = node.inputs.filter((i) => GAME_DATA.items[i.itemId]?.form !== 'solid').length;
  const solidOutputsCount = node.outputs.filter((o) => GAME_DATA.items[o.itemId]?.form === 'solid').length;
  const fluidOutputsCount = node.outputs.filter((o) => GAME_DATA.items[o.itemId]?.form !== 'solid').length;

  // 1. Foundations covering the tile footprint (centered in Blueprint Designer)
  const usedWidthF = Math.min(designerF, Math.max(1, Math.ceil((machinesIncluded * machinePitchM) / 8)));
  const usedLengthF = Math.min(
    designerF,
    Math.max(2, Math.ceil((dim.length + (solidInputsCount + fluidInputsCount) * 2.5 + (solidOutputsCount + fluidOutputsCount) * 2.5 + 3) / 8))
  );

  const startFx = -((usedWidthF - 1) * 4);
  const startFy = -((usedLengthF - 1) * 4);
  let foundationCount = 0;

  for (let fx = 0; fx < usedWidthF; fx++) {
    for (let fy = 0; fy < usedLengthF; fy++) {
      foundationCount++;
      entities.push({
        kind: 'foundation',
        label: 'Foundation 8×8',
        xMeters: startFx + fx * 8,
        yMeters: startFy + fy * 8,
        widthMeters: 8,
        lengthMeters: 8,
      });
    }
  }

  // 2. Machines along X axis
  const rowSpanM = (machinesIncluded - 1) * machinePitchM;
  const startMx = -rowSpanM / 2;

  let splitters = 0;
  let mergers = 0;
  let pipeJunctions = 0;
  let belts = 0;
  let pipes = 0;
  let powerPoles = 0;
  let powerWires = 0;

  // Track splitter/merger/junction coords per channel so we connect manifold segments cleanly!
  const inSolidPoints: { x: number; y: number }[][] = Array.from({ length: solidInputsCount }, () => []);
  const inFluidPoints: { x: number; y: number }[][] = Array.from({ length: fluidInputsCount }, () => []);
  const outSolidPoints: { x: number; y: number }[][] = Array.from({ length: solidOutputsCount }, () => []);
  const outFluidPoints: { x: number; y: number }[][] = Array.from({ length: fluidOutputsCount }, () => []);
  const polePoints: { x: number; y: number; machineIndices: number[] }[] = [];

  for (let i = 0; i < machinesIncluded; i++) {
    const mx = startMx + i * machinePitchM;
    const clock = node.machineClocks[i] ?? 100;

    entities.push({
      kind: 'machine',
      label: `#${i + 1} ${machine.name.en}`,
      xMeters: mx,
      yMeters: 0,
      widthMeters: dim.width,
      lengthMeters: dim.length,
      clockPercent: clock,
    });

    // Place 1 Power Pole Mk.1 per 2 machines along the front-side service corridor
    if (i % 2 === 0) {
      const px = i + 1 < machinesIncluded ? mx + machinePitchM / 2 : mx;
      const py = -(dim.length / 2 + 1.2);
      powerPoles++;
      entities.push({
        kind: 'power-pole',
        label: `Pole #${powerPoles}`,
        xMeters: px,
        yMeters: py,
        widthMeters: 1.2,
        lengthMeters: 1.2,
      });
      polePoints.push({
        x: px,
        y: py,
        machineIndices: i + 1 < machinesIncluded ? [i, i + 1] : [i],
      });
    }

    // Input Splitters & Pipe Junctions (-Y side)
    const frontY = -(dim.length / 2 + 2.8);
    for (let s = 0; s < solidInputsCount; s++) {
      const sx = mx + (s - (solidInputsCount - 1) / 2) * 2;
      const sy = frontY - s * 2.2;
      splitters++;
      entities.push({
        kind: 'splitter',
        label: 'Splitter',
        xMeters: sx,
        yMeters: sy,
        widthMeters: 2,
        lengthMeters: 2,
      });
      inSolidPoints[s].push({ x: sx, y: sy });
      // Belt drop from splitter into machine input port
      belts++;
      lines.push({
        kind: 'belt',
        x1Meters: sx,
        y1Meters: sy,
        x2Meters: sx,
        y2Meters: -dim.length / 2,
        mk: profile.maxBeltMk,
      });
    }

    for (let f = 0; f < fluidInputsCount; f++) {
      const fx = mx + (f + 0.5) * 1.6;
      const fy = frontY - (solidInputsCount + f) * 2.2;
      pipeJunctions++;
      entities.push({
        kind: 'pipe-junction',
        label: 'Pipe Junction',
        xMeters: fx,
        yMeters: fy,
        widthMeters: 1.8,
        lengthMeters: 1.8,
      });
      inFluidPoints[f].push({ x: fx, y: fy });
      // Pipe drop into machine fluid input
      pipes++;
      lines.push({
        kind: 'pipe',
        x1Meters: fx,
        y1Meters: fy,
        x2Meters: fx,
        y2Meters: -dim.length / 2,
        mk: profile.maxPipeMk,
      });
    }

    // Output Mergers & Pipe Junctions (+Y side)
    const backY = dim.length / 2 + 2.8;
    for (let s = 0; s < solidOutputsCount; s++) {
      const ox = mx + (s - (solidOutputsCount - 1) / 2) * 2;
      const oy = backY + s * 2.2;
      mergers++;
      entities.push({
        kind: 'merger',
        label: 'Merger',
        xMeters: ox,
        yMeters: oy,
        widthMeters: 2,
        lengthMeters: 2,
      });
      outSolidPoints[s].push({ x: ox, y: oy });
      belts++;
      lines.push({
        kind: 'belt',
        x1Meters: ox,
        y1Meters: dim.length / 2,
        x2Meters: ox,
        y2Meters: oy,
        mk: profile.maxBeltMk,
      });
    }

    for (let f = 0; f < fluidOutputsCount; f++) {
      const ox = mx + (f + 0.5) * 1.6;
      const oy = backY + (solidOutputsCount + f) * 2.2;
      pipeJunctions++;
      entities.push({
        kind: 'pipe-junction',
        label: 'Pipe Junction',
        xMeters: ox,
        yMeters: oy,
        widthMeters: 1.8,
        lengthMeters: 1.8,
      });
      outFluidPoints[f].push({ x: ox, y: oy });
      pipes++;
      lines.push({
        kind: 'pipe',
        x1Meters: ox,
        y1Meters: dim.length / 2,
        x2Meters: ox,
        y2Meters: oy,
        mk: profile.maxPipeMk,
      });
    }
  }

  // 3. Connect horizontal manifold bus segments between consecutive Splitters / Mergers / Pipe Junctions
  for (const pts of [...inSolidPoints, ...outSolidPoints]) {
    for (let i = 0; i < pts.length - 1; i++) {
      belts++;
      lines.push({
        kind: 'belt',
        x1Meters: pts[i].x,
        y1Meters: pts[i].y,
        x2Meters: pts[i + 1].x,
        y2Meters: pts[i + 1].y,
        mk: profile.maxBeltMk,
      });
    }
  }
  for (const pts of [...inFluidPoints, ...outFluidPoints]) {
    for (let i = 0; i < pts.length - 1; i++) {
      pipes++;
      lines.push({
        kind: 'pipe',
        x1Meters: pts[i].x,
        y1Meters: pts[i].y,
        x2Meters: pts[i + 1].x,
        y2Meters: pts[i + 1].y,
        mk: profile.maxPipeMk,
      });
    }
  }

  // 4. Connect Power Wires: Pole -> Machines AND Pole -> Next Pole daisy chain!
  for (let pIdx = 0; pIdx < polePoints.length; pIdx++) {
    const pole = polePoints[pIdx];
    for (const mIdx of pole.machineIndices) {
      const mx = startMx + mIdx * machinePitchM;
      powerWires++;
      lines.push({
        kind: 'power-wire',
        x1Meters: pole.x,
        y1Meters: pole.y,
        x2Meters: mx,
        y2Meters: 0,
        sourceIdx: pIdx,
        targetIdx: mIdx,
        targetIsPole: false,
      });
    }
    if (pIdx < polePoints.length - 1) {
      const nextPole = polePoints[pIdx + 1];
      powerWires++;
      lines.push({
        kind: 'power-wire',
        x1Meters: pole.x,
        y1Meters: pole.y,
        x2Meters: nextPole.x,
        y2Meters: nextPole.y,
        sourceIdx: pIdx,
        targetIdx: pIdx + 1,
        targetIsPole: true,
      });
    }
  }

  return {
    blueprintName: safeName,
    machineId: node.machineId,
    recipeId: node.recipeId,
    recipeAssetPath: recipe?.assetPath,
    designerMk: profile.blueprintDesignerMk,
    designerFoundations: designerF,
    designerMeters,
    machinesIncluded,
    tilesNeeded,
    beltMk: profile.maxBeltMk,
    pipeMk: profile.maxPipeMk,
    entities,
    lines,
    stats: {
      foundations: foundationCount,
      machines: machinesIncluded,
      splitters,
      mergers,
      pipeJunctions,
      belts,
      pipes,
      powerPoles,
      powerWires,
    },
  };
}

/**
 * Serializes the BlueprintTilePlan into real binary Satisfactory 1.0/1.1 .sbp + .sbpcfg files!
 * Includes Foundations, Machines (with mCurrentRecipe + mCurrentPotential clock speed),
 * Splitters, Mergers, Pipeline Junctions, Conveyor Belts Mk.X, Pipelines Mk.X,
 * Power Poles Mk.1, and Power Lines.
 */
export async function buildBlueprintForNode(
  node: SolvedNode,
  profile: ProgressionProfile,
  customName?: string
): Promise<BlueprintExportResult> {
  const machineTypePath = MACHINE_TYPE_PATHS[node.machineId];
  const machine = GAME_DATA.machines[node.machineId];
  const recipe = GAME_DATA.recipes[node.recipeId];
  const extItem = node.extractedItemId ? GAME_DATA.items[node.extractedItemId] : undefined;
  if (!machine || (!recipe && !node.isExtractorNode) || !machineTypePath) {
    throw new Error(`Blueprint export is not supported for ${node.machineId}`);
  }
  const descRecipeName = recipe ? recipe.name.en : extItem?.name.en ?? 'Extraction';

  const plan = planBlueprintTile(node, profile, customName);

  const {
    BlueprintConfigVersion,
    BlueprintHeaderVersion,
    CompressionAlgorithmCode,
    Parser,
    SaveBodyChunks,
    SaveCustomVersion,
    SaveEntity: SaveEntityCtor,
  } = await import('@etothepii/satisfactory-file-parser');

  const createPlacedEntity = (
    typePath: string,
    instanceName: string,
    xCm: number,
    yCm: number,
    zCm: number,
    properties: Record<string, any> = {}
  ): SaveEntity => {
    const ent = new SaveEntityCtor(typePath, ROOT_OBJ, instanceName, '', true);
    ent.wasPlacedInLevel = false;
    ent.transform = {
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      translation: { x: xCm, y: yCm, z: zCm },
      scale3d: { x: 1, y: 1, z: 1 },
    };
    ent.properties = properties;
    ent.saveCustomVersion = SaveCustomVersion.Version1;
    return ent;
  };

  const objects: SaveEntity[] = [];
  const machineInstanceNames: string[] = [];
  const poleInstanceNames: string[] = [];
  let uid = 1;
  const machineZ = 100;

  // 1. Serialize spatial entities (foundations, machines, splitters, mergers, pipe junctions, power poles)
  for (const e of plan.entities) {
    const xCm = e.xMeters * 100;
    const yCm = e.yMeters * 100;

    if (e.kind === 'foundation') {
      objects.push(
        createPlacedEntity(
          FOUNDATION_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_Foundation_8x1_01_C_${uid++}`,
          xCm,
          yCm,
          50
        )
      );
    } else if (e.kind === 'machine') {
      const clock = (e.clockPercent ?? 100) / 100;
      const props: Record<string, any> = {
        mCurrentPotential: {
          name: 'mCurrentPotential',
          type: 'FloatProperty',
          propertyTagType: { name: 'FloatProperty', children: [] },
          value: clock,
        },
        mPendingPotential: {
          name: 'mPendingPotential',
          type: 'FloatProperty',
          propertyTagType: { name: 'FloatProperty', children: [] },
          value: clock,
        },
      };

      // Attach exact Unreal recipe reference for automated production machines!
      if (plan.recipeAssetPath && recipe && !recipe.isPowerRecipe) {
        props.mCurrentRecipe = {
          name: 'mCurrentRecipe',
          type: 'ObjectProperty',
          propertyTagType: { name: 'ObjectProperty', children: [] },
          value: {
            levelName: '',
            pathName: plan.recipeAssetPath,
          },
        };
      }

      const instName = `Persistent_Level:PersistentLevel.${node.machineId}_${uid++}`;
      machineInstanceNames.push(instName);
      objects.push(createPlacedEntity(machineTypePath, instName, xCm, yCm, machineZ, props));
    } else if (e.kind === 'splitter') {
      objects.push(
        createPlacedEntity(
          SPLITTER_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_ConveyorAttachmentSplitter_C_${uid++}`,
          xCm,
          yCm,
          machineZ
        )
      );
    } else if (e.kind === 'merger') {
      objects.push(
        createPlacedEntity(
          MERGER_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_ConveyorAttachmentMerger_C_${uid++}`,
          xCm,
          yCm,
          machineZ
        )
      );
    } else if (e.kind === 'pipe-junction') {
      objects.push(
        createPlacedEntity(
          PIPE_JUNCTION_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_PipelineJunction_Cross_C_${uid++}`,
          xCm,
          yCm,
          machineZ + 175
        )
      );
    } else if (e.kind === 'power-pole') {
      const instName = `Persistent_Level:PersistentLevel.Build_PowerPoleMk1_C_${uid++}`;
      poleInstanceNames.push(instName);
      objects.push(createPlacedEntity(POWER_POLE_TYPE_PATH, instName, xCm, yCm, machineZ));
    }
  }

  // 2. Serialize Belts (with ConveyorSpecialProperties), Pipes & Power Lines (with PowerLineSpecialProperties)
  const beltPath = BELT_TYPE_PATHS[profile.maxBeltMk] ?? BELT_TYPE_PATHS[1];
  const pipePath = PIPE_TYPE_PATHS[profile.maxPipeMk] ?? PIPE_TYPE_PATHS[1];

  for (const line of plan.lines) {
    const x1Cm = line.x1Meters * 100;
    const y1Cm = line.y1Meters * 100;
    const x2Cm = line.x2Meters * 100;
    const y2Cm = line.y2Meters * 100;

    if (line.kind === 'belt') {
      const beltEnt = createPlacedEntity(
        beltPath,
        `Persistent_Level:PersistentLevel.Build_ConveyorBeltMk${profile.maxBeltMk}_C_${uid++}`,
        x1Cm,
        y1Cm,
        machineZ + 50
      );
      beltEnt.specialProperties = { type: 'ConveyorSpecialProperties' };
      objects.push(beltEnt);
    } else if (line.kind === 'pipe') {
      objects.push(
        createPlacedEntity(
          pipePath,
          `Persistent_Level:PersistentLevel.Build_PipelineMk${profile.maxPipeMk}_C_${uid++}`,
          x1Cm,
          y1Cm,
          machineZ + 175
        )
      );
    } else if (line.kind === 'power-wire') {
      const srcPole = poleInstanceNames[line.sourceIdx ?? 0] ?? poleInstanceNames[0] ?? '';
      const dstObj = line.targetIsPole
        ? poleInstanceNames[line.targetIdx ?? 0] ?? ''
        : machineInstanceNames[line.targetIdx ?? 0] ?? '';
      const wireEnt = createPlacedEntity(
        POWER_LINE_TYPE_PATH,
        `Persistent_Level:PersistentLevel.Build_PowerLine_C_${uid++}`,
        x1Cm,
        y1Cm,
        machineZ + 500
      );
      wireEnt.specialProperties = {
        type: 'PowerLineSpecialProperties',
        source: { levelName: ROOT_OBJ, pathName: `${srcPole}.PowerConnection` },
        target: {
          levelName: ROOT_OBJ,
          pathName: `${dstObj}.${line.targetIsPole ? 'PowerConnection' : 'PowerConnection0'}`,
        },
        sourceTranslation: { x: x1Cm, y: y1Cm, z: machineZ + 500 },
        targetTranslation: { x: x2Cm, y: y2Cm, z: machineZ + 500 },
      };
      objects.push(wireEnt);
    }
  }

  const recipeReferences =
    plan.recipeAssetPath && recipe && !recipe.isPowerRecipe
      ? [{ levelName: '', pathName: plan.recipeAssetPath }]
      : [];

  const blueprint: Blueprint = {
    name: plan.blueprintName,
    compressionInfo: {
      packageFileTag: 0x9e2a83c1,
      chunkHeaderVersion: SaveBodyChunks.HEADER_V2,
      maxUncompressedChunkContentSize: 131072,
      compressionAlgorithm: CompressionAlgorithmCode.ZLIB,
    },
    header: {
      headerVersion: BlueprintHeaderVersion.LatestVersion,
      saveVersion: SaveCustomVersion.Version1,
      buildVersion: 368883,
      designerDimension: {
        x: plan.designerFoundations,
        y: plan.designerFoundations,
        z: plan.designerFoundations,
      },
      itemCosts: [],
      recipeReferences,
    },
    config: {
      configVersion: BlueprintConfigVersion.RemovedMD5Hash,
      description: `FicsitFlow — ${plan.machinesIncluded}x ${machine.name.en} (${descRecipeName}) · Belt Mk.${plan.beltMk} · Pipe Mk.${plan.pipeMk}${
        plan.tilesNeeded > 1 ? ` | Repeat ${plan.tilesNeeded}x tiles` : ''
      }`,
      color: { r: 0.96, g: 0.62, b: 0.04, a: 1 },
      iconID: 0,
    },
    objects,
  };

  let headerChunk: Uint8Array = new Uint8Array(0);
  const bodyChunks: Uint8Array[] = [];

  const result = Parser.WriteBlueprintFiles(
    blueprint,
    (h) => {
      headerChunk = h;
    },
    (c) => {
      bodyChunks.push(c);
    }
  );

  const totalLen = headerChunk.length + bodyChunks.reduce((s, c) => s + c.length, 0);
  const sbpBytes = new Uint8Array(totalLen);
  sbpBytes.set(headerChunk, 0);
  let offset = headerChunk.length;
  for (const chunk of bodyChunks) {
    sbpBytes.set(chunk, offset);
    offset += chunk.length;
  }

  return {
    blueprintName: plan.blueprintName,
    sbpBytes,
    sbpcfgBytes: new Uint8Array(result.configFileBinary),
    machinesIncluded: plan.machinesIncluded,
    tilesNeeded: plan.tilesNeeded,
    designerFoundations: plan.designerFoundations,
    plan,
  };
}

/** Packages .sbp + .sbpcfg + installation guide into a downloadable ZIP Blob */
export async function exportBlueprintZip(
  node: SolvedNode,
  profile: ProgressionProfile
): Promise<{ blob: Blob; fileName: string; meta: BlueprintExportResult }> {
  const meta = await buildBlueprintForNode(node, profile);
  const zip = new JSZip();
  zip.file(`${meta.blueprintName}.sbp`, meta.sbpBytes);
  zip.file(`${meta.blueprintName}.sbpcfg`, meta.sbpcfgBytes);
  zip.file(
    'README_INSTALL.txt',
    [
      `FicsitFlow Blueprint: ${meta.blueprintName}`,
      `Machines per tile: ${meta.machinesIncluded}`,
      `Tiles needed for full block: ${meta.tilesNeeded}x`,
      `Blueprint Designer: Mk.${profile.blueprintDesignerMk} (${meta.designerFoundations}x${meta.designerFoundations})`,
      `Included: ${meta.plan.stats.foundations} Foundations, ${meta.plan.stats.machines} Machines (recipe + clock pre-set), ${meta.plan.stats.splitters} Splitters, ${meta.plan.stats.mergers} Mergers, ${meta.plan.stats.pipeJunctions} Pipe Junctions, ${meta.plan.stats.belts} Belts (Mk.${meta.plan.beltMk}), ${meta.plan.stats.pipes} Pipes (Mk.${meta.plan.pipeMk}), ${meta.plan.stats.powerPoles} Power Poles.`,
      '',
      'How to install in Satisfactory:',
      '1. Copy both .sbp and .sbpcfg into:',
      '   %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\<YourSessionName>\\',
      '2. Reload your save and open Build Menu -> Blueprints.',
    ].join('\r\n')
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    blob,
    fileName: `${meta.blueprintName}.zip`,
    meta,
  };
}

/**
 * Exports ALL blocks of an entire factory as numbered .sbp + .sbpcfg blueprint modules
 * inside a single downloadable ZIP archive, ordered in construction sequence!
 */
export async function exportFullFactoryBlueprintsZip(
  nodes: SolvedNode[],
  profile: ProgressionProfile,
  factoryName: string
): Promise<{ blob: Blob; fileName: string; exportedCount: number }> {
  const zip = new JSZip();
  const safeFactory = factoryName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'FicsitFlow_Factory';
  const manifestLines: string[] = [
    `FicsitFlow Full Factory Blueprint Pack: ${factoryName}`,
    `Blueprint Designer: Mk.${profile.blueprintDesignerMk}`,
    `Belt Mk.${profile.maxBeltMk} | Pipe Mk.${profile.maxPipeMk}`,
    '',
    'Included Modules (Build Order):',
  ];

  // Order: extractors first -> manufacturing stages -> power generators
  const ordered = [...nodes].sort((a, b) => {
    const score = (n: SolvedNode) => (n.isExtractorNode ? 0 : n.isPowerNode ? 2 : 1);
    return score(a) - score(b);
  });

  let exportedCount = 0;
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i];
    try {
      const meta = await buildBlueprintForNode(node, profile);
      const prefix = String(exportedCount + 1).padStart(2, '0');
      const baseName = `${prefix}_${meta.blueprintName}`;
      zip.file(`${baseName}.sbp`, meta.sbpBytes);
      zip.file(`${baseName}.sbpcfg`, meta.sbpcfgBytes);
      manifestLines.push(
        `  ${prefix}. ${baseName}.sbp — ${meta.machinesIncluded}x per tile (${meta.tilesNeeded}x tile${meta.tilesNeeded > 1 ? 's' : ''} needed)`
      );
      exportedCount++;
    } catch {
      // Skip unsupported special machines without aborting the rest of the pack
    }
  }

  manifestLines.push(
    '',
    'How to install in Satisfactory:',
    '1. Extract all .sbp and .sbpcfg files into:',
    '   %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\<YourSessionName>\\',
    '2. Reload your save and place each numbered module from Build Menu -> Blueprints.'
  );
  zip.file('README_INSTALL.txt', manifestLines.join('\r\n'));

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    blob,
    fileName: `${safeFactory}_ALL_BLUEPRINTS.zip`,
    exportedCount,
  };
}
