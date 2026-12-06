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
};

const SPLITTER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Splitter/Build_ConveyorAttachmentSplitter.Build_ConveyorAttachmentSplitter_C';
const MERGER_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/CA_Merger/Build_ConveyorAttachmentMerger.Build_ConveyorAttachmentMerger_C';
const PIPE_JUNCTION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Factory/PipeJunction/Build_PipelineJunction_Cross.Build_PipelineJunction_Cross_C';
const FOUNDATION_TYPE_PATH =
  '/Game/FactoryGame/Buildable/Building/Foundation/Build_Foundation_8x1_01.Build_Foundation_8x1_01_C';

const ROOT_OBJ = 'Persistent_Level';

export interface BlueprintExportResult {
  blueprintName: string;
  sbpBytes: Uint8Array;
  sbpcfgBytes: Uint8Array;
  machinesIncluded: number;
  tilesNeeded: number;
  designerFoundations: number;
}

export async function buildBlueprintForNode(
  node: SolvedNode,
  profile: ProgressionProfile,
  customName?: string
): Promise<BlueprintExportResult> {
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
  const machine = GAME_DATA.machines[node.machineId];
  const recipe = GAME_DATA.recipes[node.recipeId];
  if (!machine || !recipe) {
    throw new Error(`Unknown machine/recipe for blueprint export: ${node.recipeId}`);
  }

  const machineTypePath = MACHINE_TYPE_PATHS[node.machineId];
  if (!machineTypePath) {
    throw new Error(`Blueprint export is not yet supported for ${machine.name.en}`);
  }

  const designerF = getBlueprintDesignerFoundations(profile.blueprintDesignerMk);
  const designerCm = designerF * 800; // 1 foundation = 800 cm

  const dim = machine.dimensions;
  const machineWidthCm = (dim.width + 0.5) * 100;
  const maxPerRow = Math.max(1, Math.floor((designerCm - 200) / machineWidthCm));
  const machinesIncluded = Math.min(node.machineCount, maxPerRow);
  const tilesNeeded = Math.max(1, Math.ceil(node.machineCount / machinesIncluded));

  const safeName = (
    customName ||
    `FF_${recipe.name.en.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 28)}_${machinesIncluded}x`
  ).replace(/^_+|_+$/g, '');

  const objects: SaveEntity[] = [];
  let uid = 1;

  // 1. Place base 8x8m foundations covering the tile footprint (centered in Blueprint Designer)
  const usedWidthF = Math.min(designerF, Math.max(1, Math.ceil((machinesIncluded * machineWidthCm) / 800)));
  const usedLengthF = Math.min(designerF, Math.max(2, Math.ceil((dim.length * 100 + 800) / 800)));

  const startFx = -((usedWidthF - 1) * 400);
  const startFy = -((usedLengthF - 1) * 400);

  for (let fx = 0; fx < usedWidthF; fx++) {
    for (let fy = 0; fy < usedLengthF; fy++) {
      objects.push(
        createPlacedEntity(
          FOUNDATION_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_Foundation_8x1_01_C_${uid++}`,
          startFx + fx * 800,
          startFy + fy * 800,
          50
        )
      );
    }
  }

  // 2. Place machines along X axis on top of foundations (Z = 100 cm) with clock speed configured
  const rowSpanCm = (machinesIncluded - 1) * machineWidthCm;
  const startMx = -rowSpanCm / 2;
  const machineZ = 100;

  const solidInputsCount = node.inputs.filter((i) => GAME_DATA.items[i.itemId]?.form === 'solid').length;
  const fluidInputsCount = node.inputs.filter((i) => GAME_DATA.items[i.itemId]?.form !== 'solid').length;
  const solidOutputsCount = node.outputs.filter((o) => GAME_DATA.items[o.itemId]?.form === 'solid').length;
  const fluidOutputsCount = node.outputs.filter((o) => GAME_DATA.items[o.itemId]?.form !== 'solid').length;

  for (let i = 0; i < machinesIncluded; i++) {
    const mx = startMx + i * machineWidthCm;
    const clock = (node.machineClocks[i] ?? 100) / 100;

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

    objects.push(
      createPlacedEntity(
        machineTypePath,
        `Persistent_Level:PersistentLevel.${node.machineId}_${uid++}`,
        mx,
        0,
        machineZ,
        props
      )
    );

    // 3. Place aligned input Splitters / Pipe Junctions in front of each machine (-Y side)
    const frontY = -(dim.length * 50 + 250);
    for (let s = 0; s < solidInputsCount; s++) {
      objects.push(
        createPlacedEntity(
          SPLITTER_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_ConveyorAttachmentSplitter_C_${uid++}`,
          mx + (s - (solidInputsCount - 1) / 2) * 200,
          frontY - s * 200,
          machineZ
        )
      );
    }
    for (let f = 0; f < fluidInputsCount; f++) {
      objects.push(
        createPlacedEntity(
          PIPE_JUNCTION_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_PipelineJunction_Cross_C_${uid++}`,
          mx + (f + 1) * 150,
          frontY - (solidInputsCount + f) * 200,
          machineZ + 175
        )
      );
    }

    // 4. Place aligned output Mergers / Pipe Junctions behind each machine (+Y side)
    const backY = dim.length * 50 + 250;
    for (let s = 0; s < solidOutputsCount; s++) {
      objects.push(
        createPlacedEntity(
          MERGER_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_ConveyorAttachmentMerger_C_${uid++}`,
          mx + (s - (solidOutputsCount - 1) / 2) * 200,
          backY + s * 200,
          machineZ
        )
      );
    }
    for (let f = 0; f < fluidOutputsCount; f++) {
      objects.push(
        createPlacedEntity(
          PIPE_JUNCTION_TYPE_PATH,
          `Persistent_Level:PersistentLevel.Build_PipelineJunction_Cross_C_${uid++}`,
          mx + (f + 1) * 150,
          backY + (solidOutputsCount + f) * 200,
          machineZ + 175
        )
      );
    }
  }

  const blueprint: Blueprint = {
    name: safeName,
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
      designerDimension: { x: designerF, y: designerF, z: designerF },
      itemCosts: [],
      recipeReferences: [],
    },
    config: {
      configVersion: BlueprintConfigVersion.RemovedMD5Hash,
      description: `Generated by FicsitFlow — ${machinesIncluded}x ${machine.name.en} (${recipe.name.en})${
        tilesNeeded > 1 ? ` | Repeat ${tilesNeeded}x tiles` : ''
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

  // Concatenate header + compressed body chunks into .sbp
  const totalLen = headerChunk.length + bodyChunks.reduce((s, c) => s + c.length, 0);
  const sbpBytes = new Uint8Array(totalLen);
  sbpBytes.set(headerChunk, 0);
  let offset = headerChunk.length;
  for (const chunk of bodyChunks) {
    sbpBytes.set(chunk, offset);
    offset += chunk.length;
  }

  return {
    blueprintName: safeName,
    sbpBytes,
    sbpcfgBytes: new Uint8Array(result.configFileBinary),
    machinesIncluded,
    tilesNeeded,
    designerFoundations: designerF,
  };
}

/** Packages .sbp + .sbpcfg + installation instructions into a downloadable ZIP Blob */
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
      '',
      'How to install in Satisfactory:',
      '1. Copy both .sbp and .sbpcfg into:',
      '   %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\<YourSessionName>\\',
      '2. Reload your save (or restart the game) and open the Blueprints tab (Build Menu -> Blueprints).',
      '3. Connect the main manifold belt/pipe and power line to complete the tile!',
    ].join('\r\n')
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    blob,
    fileName: `${meta.blueprintName}.zip`,
    meta,
  };
}
