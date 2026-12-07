import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  Box,
  Building2,
  Check,
  CheckCircle2,
  CopyPlus,
  Download,
  Eye,
  Grid3x3,
  Layers,
  Package,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import { GAME_DATA, t } from '../data/gameData';
import {
  exportFullFactorySingleBlueprintZip,
  planFactoryBlueprint,
  type Bp3DLift,
  type Bp3DMachine,
  type FactoryBlueprintOptions,
  type FactoryBlueprintPlan,
} from '../engine/factoryBlueprintBuilder';
import { usePlannerStore } from '../store/usePlannerStore';
import type { SolveResult } from '../types/game';

interface BlueprintStudioPanelProps {
  solveResult: SolveResult | undefined;
}

type CameraPreset = 'iso' | 'top' | 'front';

interface SelectedBpEntity {
  kind: 'machine' | 'lift';
  machine?: Bp3DMachine;
  lift?: Bp3DLift;
  copyIndex: number;
}

/** Creates a high-DPI 3D floating Sprite label */
function createBpLabelSprite(
  title: string,
  subtitle: string,
  accentHex: string,
  compact = false
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const scale = 2;
  const w = compact ? 170 : 360;
  const h = compact ? 48 : 84;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const r = compact ? 10 : 12;
  ctx.fillStyle = 'rgba(8, 13, 22, 0.92)';
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, r);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.stroke();

  if (compact) {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.slice(0, 14), w / 2, h / 2 + 1);
  } else {
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(6, 10, 7, h - 20, 4);
    ctx.fill();

    ctx.fillStyle = accentHex;
    ctx.font = 'bold 21px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(title.slice(0, 26), 22, 13);

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '600 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 30), 22, 46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(compact ? 3.4 : 8.5, compact ? 0.96 : 2.0, 1);
  sprite.renderOrder = 25;
  return sprite;
}

/** Creates an 8x8m Satisfactory blueprint concrete foundation tile texture */
function createBpFoundationTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#151f2e';
  ctx.fillRect(0, 0, size, size);

  // Subtle metallic grid
  ctx.strokeStyle = '#24344c';
  ctx.lineWidth = 2;
  for (let i = 32; i < size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Outer foundation bevel border
  ctx.strokeStyle = '#3b5170';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  // Corner FICSIT bolts
  ctx.fillStyle = '#f59e0b';
  const corners = [12, size - 12];
  for (const cx of corners) {
    for (const cy of corners) {
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Builds a recognizable procedural Satisfactory 3D machine or Storage Container */
function buildBpMachineMesh(m: Bp3DMachine): THREE.Group {
  const group = new THREE.Group();
  const accent = new THREE.Color(m.accentColor || '#f59e0b');
  const bodyMat = new THREE.MeshStandardMaterial({
    color: m.isStorage ? '#2c3d55' : '#334155',
    roughness: 0.48,
    metalness: 0.38,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.62,
    metalness: 0.36,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accent,
    roughness: 0.38,
    metalness: 0.28,
    emissive: accent,
    emissiveIntensity: 0.14,
  });

  const w = Math.max(1.8, m.width - 0.35);
  const d = Math.max(2.0, m.length - 0.35);
  const h = Math.max(2.5, m.height);

  if (m.isStorage) {
    // Storage Container Mk.1 / Mk.2: Iconic industrial cargo box with FICSIT green band & chute ports
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.88, d), bodyMat);
    box.position.y = h * 0.44;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    // Side structural ribs
    const ribMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.45,
      metalness: 0.5,
    });
    for (const zOff of [-d * 0.32, 0, d * 0.32]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, h * 0.82, 0.25), ribMat);
      rib.position.set(0, h * 0.44, zOff);
      group.add(rib);
    }

    // Glowing green FICSIT cargo stripe
    const stripeMat = new THREE.MeshStandardMaterial({
      color: '#10b981',
      emissive: '#10b981',
      emissiveIntensity: 0.42,
      roughness: 0.3,
    });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.36, d + 0.08), stripeMat);
    stripe.position.y = h * 0.74;
    group.add(stripe);

    // Front & back conveyor port hoods
    const portMat = new THREE.MeshStandardMaterial({ color: '#0b111b', metalness: 0.6, roughness: 0.4 });
    for (const zSide of [-d / 2 - 0.12, d / 2 + 0.12]) {
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.35, 0.32), portMat);
      hood.position.set(0, 1.1, zSide);
      group.add(hood);
    }
    return group;
  }

  // Standard industrial base plinth
  const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), darkMat);
  base.position.y = 0.225;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const id = m.machineId;
  if (id.includes('Smelter') || id.includes('Foundry')) {
    const core = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, h * 0.52, d * 0.8), bodyMat);
    core.position.y = 0.45 + h * 0.26;
    core.castShadow = true;
    group.add(core);

    const band = new THREE.Mesh(new THREE.BoxGeometry(w * 0.87, 0.38, d * 0.82), accentMat);
    band.position.y = 0.45 + h * 0.42;
    group.add(band);

    // Smokestack(s)
    const stackCount = id.includes('Foundry') ? 2 : 1;
    for (let i = 0; i < stackCount; i++) {
      const sx = stackCount === 2 ? (i === 0 ? -w * 0.22 : w * 0.22) : 0;
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, h * 0.45, 10), darkMat);
      stack.position.set(sx, 0.45 + h * 0.72, -d * 0.12);
      stack.castShadow = true;
      group.add(stack);
    }
  } else if (id.includes('Refinery') || id.includes('Blender') || id.includes('Generator')) {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.38, d * 0.84), bodyMat);
    hull.position.y = 0.45 + h * 0.19;
    hull.castShadow = true;
    group.add(hull);

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.22, w * 0.27, h * 0.65, 12), accentMat);
    tower.position.set(-w * 0.15, 0.45 + h * 0.58, 0);
    tower.castShadow = true;
    group.add(tower);

    const tank = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.18, w * 0.18, h * 0.44, 12), darkMat);
    tank.position.set(w * 0.22, 0.45 + h * 0.42, d * 0.14);
    group.add(tank);
  } else {
    // Constructor / Assembler / Manufacturer / Packager / Advanced
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.56, d * 0.84), bodyMat);
    body.position.y = 0.45 + h * 0.28;
    body.castShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.42, d * 0.86), accentMat);
    roof.position.y = 0.45 + h * 0.58;
    group.add(roof);

    // Gantry top detail
    const gantry = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, h * 0.24, d * 0.4), darkMat);
    gantry.position.y = 0.45 + h * 0.72;
    group.add(gantry);
  }

  // Physical ground-level Intake (-Z) & Output (+Z) Port Chutes matching real Satisfactory side-by-side ports!
  const socketBodyMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.65, roughness: 0.35 });
  const inRimMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  const outRimMat = new THREE.MeshBasicMaterial({ color: '#10b981' });

  for (const px of m.inputPortOffsets ?? [0]) {
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.36), socketBodyMat);
    hood.position.set(px, 1.1, -m.length / 2 + 0.08);
    group.add(hood);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.16, 0.4), inRimMat);
    rim.position.set(px, 1.72, -m.length / 2 + 0.08);
    group.add(rim);
  }
  for (const px of m.outputPortOffsets ?? [0]) {
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.36), socketBodyMat);
    hood.position.set(px, 1.1, m.length / 2 - 0.08);
    group.add(hood);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.16, 0.4), outRimMat);
    rim.position.set(px, 1.72, m.length / 2 - 0.08);
    group.add(rim);
  }

  // Green / Purple (Somersloop) status beacon on roof
  const beaconColor = m.somersloops > 0 ? '#a855f7' : '#22c55e';
  const beaconMat = new THREE.MeshStandardMaterial({
    color: beaconColor,
    emissive: beaconColor,
    emissiveIntensity: 0.9,
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 8), beaconMat);
  beacon.position.set(w * 0.34, Math.min(h * 0.92, 0.45 + h * 0.74), d * 0.32);
  group.add(beacon);

  return group;
}

/** Builds a realistic vertical Satisfactory Conveyor Lift (or vertical Pipe Riser) */
function buildBpLiftMesh(lift: Bp3DLift): THREE.Group {
  const group = new THREE.Group();
  const h = Math.max(2.0, lift.zTop - lift.zBottom);
  const color = new THREE.Color(lift.color || '#f59e0b');

  if (lift.form === 'solid') {
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.45,
      metalness: 0.55,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.28,
      roughness: 0.35,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.18,
      roughness: 0.15,
      metalness: 0.2,
    });

    // Vertical main shaft (translucent front + dark structural rails)
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.45, h, 1.45), glassMat);
    shaft.position.y = h / 2;
    group.add(shaft);

    // 4 vertical corner rails
    for (const rx of [-0.68, 0.68]) {
      for (const rz of [-0.68, 0.68]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.18), frameMat);
        rail.position.set(rx, h / 2, rz);
        group.add(rail);
      }
    }

    // Horizontal ribbed braces every 2m
    for (let y = 1; y < h; y += 2) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.16, 1.58), frameMat);
      ring.position.y = y;
      group.add(ring);
    }

    // Bottom & top intake/output hoods
    const botHood = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.0, 1.72), trimMat);
    botHood.position.y = 0.2;
    group.add(botHood);

    const topHood = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.0, 1.72), trimMat);
    topHood.position.y = h - 0.2;
    group.add(topHood);
  } else {
    // Vertical fluid/gas Pipe Riser
    const pipeMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.35,
      metalness: 0.45,
      emissive: color,
      emissiveIntensity: 0.2,
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, h, 12), pipeMat);
    tube.position.y = h / 2;
    group.add(tube);

    const flangeMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.6, roughness: 0.3 });
    for (let y = 0.5; y <= h; y += 2.5) {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.22, 12), flangeMat);
      flange.position.y = y;
      group.add(flange);
    }
  }

  return group;
}

interface AnimatedToken {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  phase: number;
  speed: number;
}

export const BlueprintStudioPanel: React.FC<BlueprintStudioPanelProps> = ({ solveResult }) => {
  const { locale, profile, factories, activeFactoryId } = usePlannerStore();
  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const [options, setOptions] = useState<FactoryBlueprintOptions>({
    widthFoundations: 4,
    lengthFoundations: 4,
    vertical: true,
    modularTileable: true,
    includeOutputStorage: true,
    includePowerGrid: true,
    includeWalls: false,
    includeExtractors: false,
    noClipping: true,
  });

  // Number of side-by-side modular copies to simulate in 3D when modularTileable is ON
  const [previewCopies, setPreviewCopies] = useState<number>(1);
  // Floor cutaway slicer: null = show all floors; 0..N-1 = show floors 0..floorSlice
  const [floorSlice, setFloorSlice] = useState<number | null>(null);
  const [showCage, setShowCage] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [animateFlow, setAnimateFlow] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportedOk, setExportedOk] = useState(false);
  const [selected, setSelected] = useState<SelectedBpEntity | null>(null);

  const plan: FactoryBlueprintPlan | null = useMemo(() => {
    if (!solveResult || solveResult.status !== 'optimal') return null;
    return planFactoryBlueprint(solveResult, profile, activeFactory.name, options, locale);
  }, [solveResult, profile, activeFactory.name, options, locale]);

  // Keep floorSlice valid when floor count changes
  useEffect(() => {
    if (plan && floorSlice !== null && floorSlice >= plan.floorCount) {
      setFloorSlice(null);
    }
  }, [plan, floorSlice]);

  // Reset previewCopies to 1 when modular mode is turned off
  useEffect(() => {
    if (!options.modularTileable && previewCopies > 1) {
      setPreviewCopies(1);
    }
  }, [options.modularTileable, previewCopies]);

  const effectiveCopies = options.modularTileable ? previewCopies : 1;

  // Refs for Three.js viewport
  const mountRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animateFlowRef = useRef(animateFlow);
  animateFlowRef.current = animateFlow;

  const setCameraPreset = (preset: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl || !plan) return;
    const totalW = plan.widthMeters * effectiveCopies;
    const cx = totalW / 2;
    const cy = Math.max(4, plan.totalHeightMeters * 0.42);
    const cz = plan.lengthMeters / 2;
    const span = Math.max(totalW, plan.lengthMeters, plan.totalHeightMeters, plan.currentDesignerMeters);
    ctrl.target.set(cx, cy, cz);

    if (preset === 'iso') {
      cam.position.set(cx + span * 0.92, cy + span * 0.78, cz + span * 0.98);
    } else if (preset === 'top') {
      cam.position.set(cx, cy + span * 1.45, cz + 0.01);
    } else {
      // Front elevation — great for seeing floors & lifts!
      cam.position.set(cx, cy + span * 0.14, cz + span * 1.25);
    }
    ctrl.update();
  };

  // Build & manage Three.js scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !plan) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b11');
    scene.fog = new THREE.FogExp2('#070b11', 0.0011);

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 540;

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 2600);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 8;
    controls.maxDistance = Math.max(520, Math.max(plan.widthMeters * effectiveCopies, plan.lengthMeters, plan.totalHeightMeters) * 4.5);
    controlsRef.current = controls;

    // Studio Lighting (brighter industrial studio fill so every machine & belt reads clearly!)
    const hemi = new THREE.HemisphereLight('#dcebff', '#334155', 1.35);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight('#fff8eb', 1.65);
    const totalW = plan.widthMeters * effectiveCopies;
    dir.position.set(totalW * 0.9 + 25, Math.max(40, plan.totalHeightMeters * 2.2), plan.lengthMeters + 30);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    const shadowBound = Math.max(totalW, plan.lengthMeters, 48) * 1.1;
    dir.shadow.camera.left = -shadowBound;
    dir.shadow.camera.right = shadowBound;
    dir.shadow.camera.top = shadowBound;
    dir.shadow.camera.bottom = -shadowBound;
    scene.add(dir);

    const rim = new THREE.DirectionalLight('#60a5fa', 0.85);
    rim.position.set(-30, 28, -24);
    scene.add(rim);

    // Subtle dark blueprint floor plane outside the designer
    const gridSize = Math.max(120, Math.ceil(Math.max(totalW, plan.lengthMeters) / 16) * 24 + 48);
    const groundGrid = new THREE.GridHelper(gridSize, gridSize / 8, '#1e3a5f', '#101a29');
    groundGrid.position.set(totalW / 2, -0.04, plan.lengthMeters / 2);
    scene.add(groundGrid);

    const foundationTex = createBpFoundationTexture();
    const clickables: THREE.Object3D[] = [];
    const animatedTokens: AnimatedToken[] = [];
    const maxVisibleFloor = floorSlice === null ? plan.floorCount - 1 : floorSlice;
    const isFloorVisible = (flIdx: number) =>
      floorSlice === null ? true : flIdx === floorSlice;

    // 1. Holographic Satisfactory Blueprint Designer Wireframe Cage(s)
    if (showCage) {
      const designerM = plan.currentDesignerMeters;
      const cageColor = plan.fitsCurrentDesigner ? '#38bdf8' : '#f43f5e';
      const cageW = effectiveCopies > 1 ? plan.widthMeters : Math.max(designerM, plan.widthMeters);
      const cageL = effectiveCopies > 1 ? plan.lengthMeters : Math.max(designerM, plan.lengthMeters);
      const cageH = Math.max(designerM, plan.totalHeightMeters);

      for (let c = 0; c < effectiveCopies; c++) {
        const offsetX = c * plan.widthMeters;
        const boxGeom = new THREE.BoxGeometry(cageW, cageH, cageL);
        const edges = new THREE.EdgesGeometry(boxGeom);
        const lineMat = new THREE.LineBasicMaterial({
          color: c === 0 ? cageColor : '#14b8a6',
          transparent: true,
          opacity: c === 0 ? 0.65 : 0.35,
        });
        const wireframe = new THREE.LineSegments(edges, lineMat);
        wireframe.position.set(offsetX + cageW / 2, cageH / 2, cageL / 2);
        scene.add(wireframe);

        // Holographic base outline glow
        const baseRingGeom = new THREE.PlaneGeometry(cageW + 0.4, cageL + 0.4);
        const baseRingMat = new THREE.MeshBasicMaterial({
          color: c === 0 ? cageColor : '#14b8a6',
          transparent: true,
          opacity: 0.06,
          side: THREE.DoubleSide,
        });
        const baseGlow = new THREE.Mesh(baseRingGeom, baseRingMat);
        baseGlow.rotation.x = -Math.PI / 2;
        baseGlow.position.set(offsetX + cageW / 2, 0.02, cageL / 2);
        scene.add(baseGlow);

        // Module number badge when tiling 2x..4x
        if (showLabels && effectiveCopies > 1) {
          const modSprite = createBpLabelSprite(
            isPt ? `MÓDULO #${c + 1}` : `MODULE #${c + 1}`,
            c === 0 ? 'Original' : isPt ? 'Cópia Encaixada' : 'Tiled Copy',
            c === 0 ? '#f59e0b' : '#2dd4bf',
            true
          );
          modSprite.position.set(offsetX + plan.widthMeters / 2, plan.totalHeightMeters + 2.4, plan.lengthMeters / 2);
          scene.add(modSprite);
        }
      }
    }

    // Reusable geometries for particles & splitters
    const crateGeom = new THREE.BoxGeometry(0.54, 0.42, 0.54);
    const dropletGeom = new THREE.SphereGeometry(0.26, 8, 8);
    const junctionGeom = new THREE.BoxGeometry(1.75, 1.55, 1.75);
    const pipeJunctionGeom = new THREE.SphereGeometry(0.65, 10, 10);

    // 2. Render each Modular Copy (1..effectiveCopies)
    for (let c = 0; c < effectiveCopies; c++) {
      const offsetX = c * plan.widthMeters;
      const copyGroup = new THREE.Group();
      copyGroup.position.set(offsetX, 0, 0);
      scene.add(copyGroup);

      // 2a. Foundations per visible floor
      for (const f of plan.foundations) {
        if (!isFloorVisible(f.floorIndex)) continue;
        const isCurrentTopSlice = floorSlice !== null && f.floorIndex === floorSlice;
        const slabMat = new THREE.MeshStandardMaterial({
          map: foundationTex,
          color: isCurrentTopSlice ? '#93c5fd' : c === 0 ? '#cbd5e1' : '#99f6e4',
          roughness: 0.78,
          metalness: 0.25,
          transparent: f.floorIndex > 0,
          opacity: f.floorIndex > 0 ? 0.92 : 1,
        });
        const slab = new THREE.Mesh(new THREE.BoxGeometry(f.width - 0.04, 0.55, f.length - 0.04), slabMat);
        // Three.js Y is up = f.z; slab sits just beneath floor top surface f.z
        slab.position.set(f.x, f.z - 0.275, f.y);
        slab.receiveShadow = true;
        copyGroup.add(slab);
      }

      // 2b. Optional Structural Corner Pillars & Rear Glass/Steel Walls
      if (options.includeWalls) {
        const pillarMat = new THREE.MeshStandardMaterial({
          color: '#334155',
          metalness: 0.65,
          roughness: 0.35,
        });
        const visibleHeight =
          plan.floors[maxVisibleFloor]
            ? plan.floors[maxVisibleFloor].zBaseMeters + plan.floors[maxVisibleFloor].floorHeightMeters
            : plan.totalHeightMeters;

        const corners: [number, number][] = [
          [0.35, 0.35],
          [plan.widthMeters - 0.35, 0.35],
          [0.35, plan.lengthMeters - 0.35],
          [plan.widthMeters - 0.35, plan.lengthMeters - 0.35],
        ];
        for (const [px, pz] of corners) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, visibleHeight, 0.6), pillarMat);
          pillar.position.set(px, visibleHeight / 2, pz);
          copyGroup.add(pillar);
        }

        // Translucent rear industrial window wall behind Lift Shaft
        const wallMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          transparent: true,
          opacity: 0.24,
          roughness: 0.25,
          metalness: 0.5,
          side: THREE.DoubleSide,
        });
        const rearWall = new THREE.Mesh(
          new THREE.PlaneGeometry(plan.widthMeters, visibleHeight),
          wallMat
        );
        rearWall.position.set(plan.widthMeters / 2, visibleHeight / 2, plan.lengthMeters - 0.06);
        copyGroup.add(rearWall);
      }

      // 2c. Machines & Storage Containers
      for (const m of plan.machines) {
        if (!isFloorVisible(m.floorIndex)) continue;
        const meshGroup = buildBpMachineMesh(m);
        meshGroup.position.set(m.x, m.z, m.y);
        meshGroup.userData = { entity: { kind: 'machine', machine: m, copyIndex: c } satisfies SelectedBpEntity };
        meshGroup.traverse((child) => {
          child.userData = meshGroup.userData;
        });
        copyGroup.add(meshGroup);
        clickables.push(meshGroup);

        if (showLabels && c === 0 && (m.isStorage || m.floorIndex === maxVisibleFloor)) {
          const sprite = createBpLabelSprite(
            m.isStorage ? (isPt ? '📦 ARMAZÉM' : '📦 STORAGE') : m.label,
            m.isStorage ? m.recipeName : `${m.recipeName} (${Math.round(m.clockPercent)}%)`,
            m.isStorage ? '#10b981' : m.accentColor,
            false
          );
          sprite.position.set(m.x, m.z + m.height + 1.35, m.y);
          copyGroup.add(sprite);
        }
      }

      // 2d. Splitters, Mergers & Pipe Junctions
      for (const j of plan.junctions) {
        if (!isFloorVisible(j.floorIndex)) continue;
        const col =
          j.kind === 'splitter' ? '#f59e0b' : j.kind === 'merger' ? '#10b981' : '#38bdf8';
        const jMat = new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.42,
          metalness: 0.45,
          emissive: col,
          emissiveIntensity: 0.16,
        });
        const mesh = new THREE.Mesh(j.kind === 'pipe-junction' ? pipeJunctionGeom : junctionGeom, jMat);
        mesh.position.set(j.x, j.z, j.y);
        mesh.castShadow = true;
        copyGroup.add(mesh);
      }

      // 2e. Horizontal Belts, Pipes & Vertical Mini Conveyor Lifts
      for (const b of plan.conduits) {
        if (!isFloorVisible(b.floorIndex)) continue;
        const p1 = new THREE.Vector3(b.x1, b.z1, b.y1);
        const p2 = new THREE.Vector3(b.x2, b.z2, b.y2);
        const dist = p1.distanceTo(p2);
        if (dist < 0.08) continue;

        const col = new THREE.Color(b.color || '#f59e0b');
        const horizDist = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
        const vertDelta = Math.abs(b.z2 - b.z1);

        // Render vertical belt transitions as REAL Satisfactory Mini Conveyor Lifts (never flat belts standing on edge!)
        if (b.kind === 'belt' && horizDist < 0.12 && vertDelta >= 0.65) {
          const zBot = Math.min(b.z1, b.z2);
          const zTop = Math.max(b.z1, b.z2);
          const miniLift: Bp3DLift = {
            id: `mini_${b.id}`,
            itemId: b.itemId,
            itemName: b.itemName,
            form: b.form,
            color: b.color,
            mk: b.mk,
            ratePerMin: b.ratePerMin,
            fromFloor: b.floorIndex,
            toFloor: b.floorIndex,
            x: b.x1,
            y: b.y1,
            zBottom: zBot,
            zTop,
            direction: b.z2 >= b.z1 ? 'up' : 'down',
          };
          const miniMesh = buildBpLiftMesh(miniLift);
          miniMesh.scale.set(0.72, 1, 0.72);
          miniMesh.position.set(b.x1, zBot, b.y1);
          copyGroup.add(miniMesh);

          const tokenMat = new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.65,
          });
          const count = Math.max(1, Math.min(3, Math.floor(vertDelta / 2.2)));
          for (let k = 0; k < count; k++) {
            const token = new THREE.Mesh(crateGeom, tokenMat);
            token.position.copy(p1);
            copyGroup.add(token);
            animatedTokens.push({
              mesh: token,
              start: p1.clone(),
              end: p2.clone(),
              phase: k / count,
              speed: 0.45,
            });
          }
          continue;
        }

        const mat = new THREE.MeshStandardMaterial({
          color: b.kind === 'belt' ? '#263244' : col,
          roughness: b.kind === 'belt' ? 0.65 : 0.3,
          metalness: 0.45,
          emissive: col,
          emissiveIntensity: b.isPassThrough ? 0.32 : 0.14,
        });

        const geom =
          b.kind === 'belt'
            ? new THREE.BoxGeometry(0.95, 0.24, dist)
            : new THREE.CylinderGeometry(0.32, 0.32, dist, 8);
        if (b.kind === 'pipe') geom.rotateX(Math.PI / 2);

        const seg = new THREE.Mesh(geom, mat);
        seg.position.copy(p1).add(p2).multiplyScalar(0.5);
        seg.lookAt(p2);
        copyGroup.add(seg);

        // Glowing center guide stripe on belts
        if (b.kind === 'belt') {
          const stripMat = new THREE.MeshBasicMaterial({ color: col });
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, dist), stripMat);
          strip.position.copy(seg.position);
          strip.quaternion.copy(seg.quaternion);
          copyGroup.add(strip);
        }

        // Animated flowing crate / fluid bead
        const tokenMat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.55,
          roughness: 0.3,
        });
        const count = Math.max(1, Math.min(3, Math.floor(dist / 5)));
        for (let k = 0; k < count; k++) {
          const token = new THREE.Mesh(b.kind === 'belt' ? crateGeom : dropletGeom, tokenMat);
          token.position.copy(p1);
          copyGroup.add(token);
          animatedTokens.push({
            mesh: token,
            start: p1.clone().add(new THREE.Vector3(0, b.kind === 'belt' ? 0.32 : 0, 0)),
            end: p2.clone().add(new THREE.Vector3(0, b.kind === 'belt' ? 0.32 : 0, 0)),
            phase: k / count,
            speed: Math.max(0.22, Math.min(0.85, 3.6 / Math.max(dist, 2))),
          });
        }
      }

      // 2f. Vertical Conveyor Lifts (climbing between floors!)
      for (const lift of plan.lifts) {
        const minF = Math.min(lift.fromFloor, lift.toFloor);
        const maxF = Math.max(lift.fromFloor, lift.toFloor);
        if (floorSlice !== null && (floorSlice < minF || floorSlice > maxF)) continue;
        const sliceFloor = floorSlice !== null ? plan.floors[floorSlice] : null;
        const clippedBot = sliceFloor ? Math.max(lift.zBottom, sliceFloor.zBaseMeters) : lift.zBottom;
        const clippedTop = sliceFloor
          ? Math.min(lift.zTop, sliceFloor.zBaseMeters + sliceFloor.floorHeightMeters)
          : lift.zTop;
        if (clippedTop - clippedBot < 0.5) continue;

        const liftView: Bp3DLift = { ...lift, zBottom: clippedBot, zTop: Math.max(clippedBot + 1.4, clippedTop) };
        const liftGroup = buildBpLiftMesh(liftView);
        liftGroup.position.set(lift.x, liftView.zBottom, lift.y);
        liftGroup.userData = { entity: { kind: 'lift', lift, copyIndex: c } satisfies SelectedBpEntity };
        liftGroup.traverse((ch) => {
          ch.userData = liftGroup.userData;
        });
        copyGroup.add(liftGroup);
        clickables.push(liftGroup);

        // Animated vertical crates climbing UP or descending DOWN the Conveyor Lift!
        const liftCol = new THREE.Color(lift.color || '#f59e0b');
        const liftTokenMat = new THREE.MeshStandardMaterial({
          color: liftCol,
          emissive: liftCol,
          emissiveIntensity: 0.75,
        });
        const vStart = new THREE.Vector3(
          lift.x,
          lift.direction === 'up' ? liftView.zBottom + 0.5 : liftView.zTop - 0.5,
          lift.y
        );
        const vEnd = new THREE.Vector3(
          lift.x,
          lift.direction === 'up' ? liftView.zTop - 0.5 : liftView.zBottom + 0.5,
          lift.y
        );
        const tokenCount = Math.max(1, Math.min(5, Math.floor((liftView.zTop - liftView.zBottom) / 2.6)));
        for (let k = 0; k < tokenCount; k++) {
          const tMesh = new THREE.Mesh(lift.form === 'solid' ? crateGeom : dropletGeom, liftTokenMat);
          copyGroup.add(tMesh);
          animatedTokens.push({
            mesh: tMesh,
            start: vStart,
            end: vEnd,
            phase: k / tokenCount,
            speed: 0.38,
          });
        }
      }

      // 2f-bis. Conveyor Lift Floor Hole Collars (clean metallic pass-through rings on slabs!)
      if (plan.floorHoles.length > 0) {
        const holeFrameMat = new THREE.MeshStandardMaterial({
          color: '#475569',
          metalness: 0.72,
          roughness: 0.3,
        });
        for (const fh of plan.floorHoles) {
          if (!isFloorVisible(fh.floorIndex)) continue;
          const ring = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 2.1), holeFrameMat);
          ring.position.set(fh.x, fh.z - 0.25, fh.y);
          copyGroup.add(ring);

          const accentRimMat = new THREE.MeshBasicMaterial({ color: fh.color || '#38bdf8' });
          const accentRim = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.12, 2.18), accentRimMat);
          accentRim.position.set(fh.x, fh.z + 0.08, fh.y);
          copyGroup.add(accentRim);
        }
      }

      // 2g. Integrated Daisy-Chained Power Poles (Mk.1 / Mk.2 / Mk.3) & Power Lines
      if (options.includePowerGrid) {
        const poleBaseMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.5, roughness: 0.5 });
        const poleMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.68, roughness: 0.32 });
        const tipMat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#38bdf8',
          emissiveIntensity: 0.85,
        });
        for (const p of plan.powerPoles) {
          if (!isFloorVisible(p.floorIndex)) continue;
          const poleH = p.height || 6.8;
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 0.75), poleBaseMat);
          plinth.position.set(p.x, p.z + 0.225, p.y);
          copyGroup.add(plinth);

          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.2, poleH, 8), poleMat);
          pole.position.set(p.x, p.z + poleH / 2, p.y);
          copyGroup.add(pole);

          // Mk.1 (amber) / Mk.2 (silver) / Mk.3 (gold) collar ring
          const mkHex = p.mk === 3 ? '#facc15' : p.mk === 2 ? '#e2e8f0' : '#f59e0b';
          const ringMat = new THREE.MeshStandardMaterial({
            color: mkHex,
            emissive: mkHex,
            emissiveIntensity: 0.35,
          });
          const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10), ringMat);
          collar.position.set(p.x, p.z + poleH - 0.65, p.y);
          copyGroup.add(collar);

          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), tipMat);
          tip.position.set(p.x, p.z + poleH, p.y);
          copyGroup.add(tip);
        }

        const wireMat = new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.48 });
        const minZVisible = floorSlice !== null ? (plan.floors[floorSlice]?.zBaseMeters ?? 0) - 0.5 : -10;
        const maxZVisible =
          (plan.floors[maxVisibleFloor]?.zBaseMeters ?? 0) +
          (plan.floors[maxVisibleFloor]?.floorHeightMeters ?? 10) +
          2;
        for (const w of plan.powerWires) {
          if (w.z1 < minZVisible || w.z2 < minZVisible || w.z1 > maxZVisible || w.z2 > maxZVisible) continue;
          const p1 = new THREE.Vector3(w.x1, w.z1, w.y1);
          const p2 = new THREE.Vector3(w.x2, w.z2, w.y2);
          const mid = p1.clone().add(p2).multiplyScalar(0.5);
          mid.y -= Math.min(1.2, p1.distanceTo(p2) * 0.08);
          const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
          const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(10));
          copyGroup.add(new THREE.Line(geo, wireMat));
        }
      }

      // 2h. Input / Output & Modular Pass-Through Port Markers
      for (const port of plan.ports) {
        if (floorSlice !== null && floorSlice !== 0) continue;
        const portColor =
          port.kind === 'output' || port.kind === 'pass-out' ? '#10b981' : '#f59e0b';
        const coneMat = new THREE.MeshStandardMaterial({
          color: portColor,
          emissive: portColor,
          emissiveIntensity: 0.65,
        });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.15, 8), coneMat);
        cone.position.set(port.x, port.z + 0.65, port.y);
        // Point along +X for right-edge outputs & modular pass-through, or +Z for front inputs
        if (port.kind === 'pass-in' || port.kind === 'pass-out' || port.x >= plan.widthMeters - 0.5) {
          cone.rotation.z = -Math.PI / 2;
        } else {
          cone.rotation.x = Math.PI / 2;
        }
        copyGroup.add(cone);

        // Glowing modular seam coupler ring between adjacent copies!
        if (c > 0 && port.kind === 'pass-in') {
          const couplerMat = new THREE.MeshBasicMaterial({ color: '#2dd4bf' });
          const coupler = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.1, 8, 16), couplerMat);
          coupler.rotation.y = Math.PI / 2;
          coupler.position.set(0, port.z, port.y);
          copyGroup.add(coupler);
        }

        if (showLabels && c === 0 && (port.kind === 'input' || port.kind === 'output')) {
          const badge = createBpLabelSprite(
            port.kind === 'output' ? 'OUT →' : '→ IN',
            port.label,
            portColor,
            true
          );
          badge.position.set(port.x, port.z + 2.0, port.y);
          copyGroup.add(badge);
        }
      }
    }

    // Initial Camera Positioning (auto-focuses onto the isolated floor when floorSlice is set!)
    const cx = totalW / 2;
    const activeFl = floorSlice !== null ? plan.floors[floorSlice] : null;
    const cy = activeFl ? activeFl.zBaseMeters + 5 : Math.max(4, plan.totalHeightMeters * 0.42);
    const cz = plan.lengthMeters / 2;
    const span = activeFl
      ? Math.max(totalW, plan.lengthMeters, 32)
      : Math.max(totalW, plan.lengthMeters, plan.totalHeightMeters, plan.currentDesignerMeters);
    controls.target.set(cx, cy, cz);
    camera.position.set(cx + span * 0.92, cy + span * 0.78, cz + span * 0.98);
    controls.update();

    // Raycaster for click-to-inspect machines & lifts
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickables, true);
      if (hits.length > 0) {
        const entity = hits[0].object.userData?.entity as SelectedBpEntity | undefined;
        if (entity) {
          setSelected(entity);
          return;
        }
      }
      setSelected(null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 540;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Animation loop
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (animateFlowRef.current) {
        elapsed += dt;
        for (const tok of animatedTokens) {
          const tVal = (tok.phase + elapsed * tok.speed) % 1;
          tok.mesh.position.lerpVectors(tok.start, tok.end, tVal);
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
      foundationTex.dispose();
    };
  }, [plan, effectiveCopies, floorSlice, showCage, showLabels, options.includeWalls, options.includePowerGrid, isPt]);

  const handleDownloadBlueprint = async () => {
    if (!plan || exporting) return;
    setExporting(true);
    try {
      const { blob, fileName } = await exportFullFactorySingleBlueprintZip(plan, profile);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setExportedOk(true);
      setTimeout(() => setExportedOk(false), 3200);
    } catch (err: any) {
      alert(err?.message || 'Erro ao gerar blueprint .sbp');
    } finally {
      setExporting(false);
    }
  };

  if (!solveResult || !plan || solveResult.status !== 'optimal') {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-400">
        {isPt
          ? 'Configure uma produção válida no Diagrama para abrir o Estúdio de Blueprints 3D.'
          : 'Configure a valid production chain in Diagram to open the 3D Blueprint Studio.'}
      </div>
    );
  }

  // Primary outputs readout (multiplied by modular previewCopies!)
  const primaryOutputs = solveResult.finalOutputs.slice(0, 3);

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-[#070b11]">
      {/* LEFT CONFIGURATOR SIDEBAR */}
      <aside className="w-full lg:w-[360px] xl:w-[390px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0d131b] overflow-y-auto p-4 space-y-4">
        <div className="border-b border-slate-800 pb-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Box className="w-4 h-4 text-sky-400" />
              {isPt ? 'Estúdio Blueprint 3D' : '3D Blueprint Studio'}
            </h1>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              .sbp + .sbpcfg
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {isPt
              ? `Gera a fábrica inteira "${activeFactory.name}" em 1 única Blueprint conectada (máquinas + receitas + esteiras + elevadores + armazém).`
              : `Packs the full "${activeFactory.name}" chain into 1 connected Blueprint (machines + recipes + belts + lifts + storage).`}
          </p>
        </div>

        {/* 1. Architecture Mode: Vertical Multi-Floor vs Flat Single-Floor */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            {isPt ? 'Arquitetura da Blueprint' : 'Blueprint Architecture'}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setOptions((o) => ({ ...o, vertical: true }))}
              className={`flex flex-col items-start p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                options.vertical
                  ? 'bg-sky-500/15 border-sky-400/60 text-sky-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Building2 className="w-3.5 h-3.5 text-sky-400" />
                {isPt ? 'Vertical' : 'Vertical'}
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5">
                {isPt ? 'Multi-andares + Elevadores' : 'Multi-floor + Lifts'}
              </span>
            </button>

            <button
              onClick={() => setOptions((o) => ({ ...o, vertical: false }))}
              className={`flex flex-col items-start p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                !options.vertical
                  ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Grid3x3 className="w-3.5 h-3.5 text-amber-400" />
                {isPt ? 'Plana (1 Andar)' : 'Flat (1 Floor)'}
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5">
                {isPt ? 'Tudo no térreo sem elevador' : 'Single floor, no lifts'}
              </span>
            </button>
          </div>
        </div>

        {/* 2. Footprint Size (Foundations W x L) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              {isPt ? 'Tamanho da Base (Fundações 8×8m)' : 'Base Footprint (8×8m Foundations)'}
            </label>
            <span className="text-[11px] font-mono text-amber-300">
              {plan.widthFoundations}×{plan.lengthFoundations} F ({plan.widthMeters}×{plan.lengthMeters}m)
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {[
              { w: 3, l: 3, tag: '3×3' },
              { w: 4, l: 4, tag: '4×4 Mk1' },
              { w: 5, l: 5, tag: '5×5 Mk2' },
              { w: 6, l: 6, tag: '6×6 Mk3' },
              { w: 8, l: 8, tag: '8×8' },
              { w: 10, l: 10, tag: '10×10' },
              { w: 12, l: 12, tag: '12×12' },
              { w: 16, l: 16, tag: '16×16' },
            ].map((p) => {
              const active = options.widthFoundations === p.w && options.lengthFoundations === p.l;
              return (
                <button
                  key={p.tag}
                  onClick={() =>
                    setOptions((o) => ({ ...o, widthFoundations: p.w, lengthFoundations: p.l }))
                  }
                  className={`py-1.5 px-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 font-semibold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.tag}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-slate-900/90 border border-slate-800 text-xs">
              <span className="text-slate-400">{isPt ? 'Largura' : 'Width'}</span>
              <div className="flex items-center gap-1 font-mono">
                <button
                  onClick={() =>
                    setOptions((o) => ({ ...o, widthFoundations: Math.max(2, o.widthFoundations - 1) }))
                  }
                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  -
                </button>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={options.widthFoundations}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) {
                      setOptions((o) => ({ ...o, widthFoundations: Math.max(2, Math.min(24, v)) }));
                    }
                  }}
                  className="w-9 text-center bg-slate-950 border border-slate-700/80 rounded text-slate-100 text-xs py-0.5 focus:outline-none focus:border-amber-400"
                />
                <button
                  onClick={() =>
                    setOptions((o) => ({ ...o, widthFoundations: Math.min(24, o.widthFoundations + 1) }))
                  }
                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-slate-900/90 border border-slate-800 text-xs">
              <span className="text-slate-400">{isPt ? 'Compr.' : 'Length'}</span>
              <div className="flex items-center gap-1 font-mono">
                <button
                  onClick={() =>
                    setOptions((o) => ({ ...o, lengthFoundations: Math.max(2, o.lengthFoundations - 1) }))
                  }
                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  -
                </button>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={options.lengthFoundations}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) {
                      setOptions((o) => ({ ...o, lengthFoundations: Math.max(2, Math.min(24, v)) }));
                    }
                  }}
                  className="w-9 text-center bg-slate-950 border border-slate-700/80 rounded text-slate-100 text-xs py-0.5 focus:outline-none focus:border-amber-400"
                />
                <button
                  onClick={() =>
                    setOptions((o) => ({ ...o, lengthFoundations: Math.min(24, o.lengthFoundations + 1) }))
                  }
                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 3a. No-Clipping / Clean Blueprint Mode Toggle Card */}
        <div
          className={`p-3 rounded-xl border transition-all space-y-2 ${
            options.noClipping
              ? 'bg-emerald-950/30 border-emerald-500/45'
              : 'bg-slate-900/60 border-slate-800'
          }`}
        >
          <label className="flex items-start justify-between gap-2 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-emerald-200 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                {isPt ? 'Sem Clipping (Blueprint Limpa)' : 'No Clipping (Clean Layout)'}
              </div>
              <p className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                {isPt
                  ? 'Corredores dedicados nas bordas, furos de laje nos elevadores, folga real nas máquinas/divisores e 0 sobreposição!'
                  : 'Dedicated perimeter corridors, lift floor holes, real machine/splitter clearance, and 0 overlaps!'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={options.noClipping}
              onChange={(e) => setOptions((o) => ({ ...o, noClipping: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-emerald-400 cursor-pointer shrink-0"
            />
          </label>

          <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-800/70 text-[10.5px] font-mono">
            {plan.clippingStats.totalOverlaps === 0 ? (
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                {isPt ? '✓ 0 Clippings Detectados' : '✓ 0 Clippings Detected'}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35">
                {isPt
                  ? `Modo Compacto: ${plan.clippingStats.totalOverlaps} sobreposições`
                  : `Compact Mode: ${plan.clippingStats.totalOverlaps} overlaps`}
              </span>
            )}
            {plan.autoExpandedForNoClipping && (
              <span className="text-[10px] text-sky-300">
                {isPt
                  ? `Base ajustada p/ ${plan.widthFoundations}×${plan.lengthFoundations}F`
                  : `Base auto-sized to ${plan.widthFoundations}×${plan.lengthFoundations}F`}
              </span>
            )}
          </div>
        </div>

        {/* 3. Modular / Tileable Blueprint Card (Duplicar lado a lado!) */}
        <div
          className={`p-3 rounded-xl border transition-all space-y-2.5 ${
            options.modularTileable
              ? 'bg-teal-950/30 border-teal-500/45'
              : 'bg-slate-900/60 border-slate-800'
          }`}
        >
          <label className="flex items-start justify-between gap-2 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-teal-200 flex items-center gap-1.5">
                <CopyPlus className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                {isPt ? 'Modo Modular / Duplicável' : 'Modular / Tileable Mode'}
              </div>
              <p className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                {isPt
                  ? 'Alinha barramentos de entrada/saída e postes nas bordas Esquerda ↔ Direita para colar outra blueprint igual do lado e multiplicar a produção!'
                  : 'Aligns Left ↔ Right pass-through buses & edge power poles so stamping copies side-by-side scales output!'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={options.modularTileable}
              onChange={(e) => setOptions((o) => ({ ...o, modularTileable: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-teal-400 cursor-pointer shrink-0"
            />
          </label>

          {options.modularTileable && (
            <div className="pt-2 border-t border-teal-500/20 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-teal-300 font-medium">
                  {isPt ? 'Simular Módulos no 3D:' : '3D Side-by-Side Preview:'}
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-200 border border-teal-500/30">
                  {isPt
                    ? `Máx ${plan.maxModularChainCount}× (Mk.${profile.maxBeltMk})`
                    : `Max ${plan.maxModularChainCount}× (Mk.${profile.maxBeltMk})`}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((n) => {
                  const exceedsBelt = n > plan.maxModularChainCount;
                  const active = previewCopies === n;
                  return (
                    <button
                      key={n}
                      onClick={() => setPreviewCopies(n)}
                      title={
                        exceedsBelt
                          ? isPt
                            ? `Acima do limite de 1 esteira Mk.${profile.maxBeltMk} (${plan.maxModularChainCount}×)`
                            : `Exceeds single Belt Mk.${profile.maxBeltMk} limit (${plan.maxModularChainCount}×)`
                          : undefined
                      }
                      className={`py-1.5 rounded-md text-xs font-mono border transition-all cursor-pointer ${
                        active
                          ? exceedsBelt
                            ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold'
                            : 'bg-teal-500/25 border-teal-400 text-teal-100 font-bold'
                          : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {n}×
                    </button>
                  );
                })}
              </div>

              {primaryOutputs.length > 0 && (
                <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5 space-y-0.5">
                  {primaryOutputs.map((out) => {
                    const item = GAME_DATA.items[out.itemId];
                    const scaled = out.ratePerMin * effectiveCopies;
                    return (
                      <div key={out.itemId} className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-300 truncate pr-2">{t(item?.name, locale)}</span>
                        <span className="text-emerald-300 shrink-0">
                          {scaled.toFixed(1)}/min
                          {effectiveCopies > 1 && (
                            <span className="text-teal-400 ml-1">({effectiveCopies}×)</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Feature Toggles */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            {isPt ? 'Componentes Inclusos no .sbp' : 'Included in .sbp Export'}
          </label>
          <div className="space-y-1.5">
            {[
              {
                key: 'includeOutputStorage' as const,
                icon: <Package className="w-3.5 h-3.5 text-emerald-400" />,
                label: isPt ? 'Armazém na Saída (Storage Container)' : 'Output Storage Container',
              },
              {
                key: 'includePowerGrid' as const,
                icon: <Zap className="w-3.5 h-3.5 text-sky-400" />,
                label: isPt ? 'Rede Elétrica (Postes + Fios)' : 'Integrated Power Grid (Poles + Wires)',
              },
              {
                key: 'includeWalls' as const,
                icon: <Layers className="w-3.5 h-3.5 text-slate-300" />,
                label: isPt ? 'Pilares & Parede Estrutural' : 'Corner Pillars & Rear Wall Frame',
              },
              {
                key: 'includeExtractors' as const,
                icon: <Box className="w-3.5 h-3.5 text-amber-400" />,
                label: isPt ? 'Incluir Mineradoras na Base' : 'Include Raw Extractors',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-slate-900/75 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {item.icon}
                  {item.label}
                </span>
                <input
                  type="checkbox"
                  checked={options[item.key]}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, [item.key]: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>

        {/* 5. Designer Fit Status & Floor Breakdown */}
        <div
          className={`p-3 rounded-xl border space-y-2 ${
            plan.fitsCurrentDesigner
              ? 'bg-emerald-950/25 border-emerald-500/35'
              : 'bg-rose-950/25 border-rose-500/40'
          }`}
        >
          <div className="flex items-start gap-2">
            {plan.fitsCurrentDesigner ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs leading-snug">
              <div
                className={`font-semibold ${
                  plan.fitsCurrentDesigner ? 'text-emerald-200' : 'text-rose-200'
                }`}
              >
                {plan.fitsCurrentDesigner
                  ? isPt
                    ? `Cabe no Blueprint Designer Mk.${profile.blueprintDesignerMk}!`
                    : `Fits Blueprint Designer Mk.${profile.blueprintDesignerMk}!`
                  : plan.fitsDesignerMk
                  ? isPt
                    ? `Precisa do Designer Mk.${plan.fitsDesignerMk} (atual: Mk.${profile.blueprintDesignerMk})`
                    : `Requires Designer Mk.${plan.fitsDesignerMk} (current: Mk.${profile.blueprintDesignerMk})`
                  : isPt
                  ? 'Excede o Designer Mk.3 (48m) — aumente a base ou reduza a meta'
                  : 'Exceeds Designer Mk.3 (48m) — enlarge base or split factory'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {plan.widthMeters}m × {plan.lengthMeters}m × {plan.totalHeightMeters}m ·{' '}
                {plan.floorCount} {isPt ? (plan.floorCount > 1 ? 'andares' : 'andar') : plan.floorCount > 1 ? 'floors' : 'floor'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-1 text-center font-mono text-[10.5px]">
            <div className="rounded bg-slate-950/70 py-1 border border-slate-800/80">
              <div className="text-slate-100 font-bold">{plan.stats.machines}</div>
              <div className="text-slate-400">{isPt ? 'Máquinas' : 'Machines'}</div>
            </div>
            <div className="rounded bg-slate-950/70 py-1 border border-slate-800/80">
              <div className="text-sky-300 font-bold">{plan.stats.lifts}</div>
              <div className="text-slate-400">{isPt ? 'Elevadores' : 'Lifts'}</div>
            </div>
            <div className="rounded bg-slate-950/70 py-1 border border-slate-800/80">
              <div className="text-emerald-300 font-bold">{plan.stats.belts + plan.stats.pipes}</div>
              <div className="text-slate-400">{isPt ? 'Esteiras' : 'Belts'}</div>
            </div>
          </div>

          {/* Clickable Floor Breakdown */}
          <div className="space-y-1 pt-1 border-t border-slate-800/70">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              {isPt ? 'Andares (clique para cortar no 3D):' : 'Floors (click to slice 3D):'}
            </div>
            {plan.floors.map((fl) => {
              const active = floorSlice === fl.floorIndex;
              return (
                <button
                  key={fl.floorIndex}
                  onClick={() => setFloorSlice(active ? null : fl.floorIndex)}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                      : 'bg-slate-950/50 hover:bg-slate-900 text-slate-300 border border-transparent'
                  }`}
                >
                  <span className="font-mono text-amber-300 shrink-0">
                    A{fl.floorIndex + 1} ({fl.zBaseMeters}m)
                  </span>
                  <span className="truncate flex-1 text-slate-300">{fl.stages.join(' + ')}</span>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    {fl.machineCount}×
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 6. Big Export Button */}
        <button
          onClick={handleDownloadBlueprint}
          disabled={exporting}
          className={`w-full py-3 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all shadow-lg cursor-pointer ${
            exportedOk
              ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/20'
              : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-amber-500/20'
          } disabled:opacity-60`}
        >
          {exportedOk ? (
            <>
              <Check className="w-4 h-4 stroke-[2.5]" />
              {isPt ? 'Blueprint .sbp Baixada!' : 'Blueprint .sbp Downloaded!'}
            </>
          ) : (
            <>
              <Download className="w-4 h-4 stroke-[2.5]" />
              {exporting
                ? isPt
                  ? 'Compilando .sbp...'
                  : 'Compiling .sbp...'
                : isPt
                ? 'Baixar Blueprint Completa (.sbp)'
                : 'Download Full Blueprint (.sbp)'}
            </>
          )}
        </button>
      </aside>

      {/* RIGHT INTERACTIVE 3D BLUEPRINT VIEWPORT */}
      <div className="flex-1 relative min-h-[420px] overflow-hidden">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Top Floating Controls: Floor Slicer + Camera + Visual Toggles */}
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          {/* Floor Cutaway Slicer */}
          <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-lg bg-slate-950/85 border border-slate-800 backdrop-blur-md shadow-xl">
            <span className="text-[10px] font-mono text-slate-400 px-1.5 flex items-center gap-1">
              <Layers className="w-3 h-3 text-sky-400" />
              {isPt ? 'Corte:' : 'Slice:'}
            </span>
            <button
              onClick={() => setFloorSlice(null)}
              className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                floorSlice === null
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {isPt ? 'Todos' : 'All'}
            </button>
            {plan.floors.map((f) => (
              <button
                key={f.floorIndex}
                onClick={() => setFloorSlice(f.floorIndex)}
                className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  floorSlice === f.floorIndex
                    ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                A{f.floorIndex + 1}
              </button>
            ))}
          </div>

          {/* Camera & View Toggles */}
          <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-lg bg-slate-950/85 border border-slate-800 backdrop-blur-md shadow-xl">
            {(
              [
                { id: 'iso', label: 'Iso' },
                { id: 'top', label: isPt ? 'Topo' : 'Top' },
                { id: 'front', label: isPt ? 'Frente' : 'Front' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => setCameraPreset(cam.id)}
                className="px-2 py-1 rounded text-[11px] font-mono text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                {cam.label}
              </button>
            ))}

            <div className="w-px h-4 bg-slate-800 mx-0.5" />

            <button
              onClick={() => setAnimateFlow((v) => !v)}
              title={isPt ? 'Pausar/Retomar animação de fluxo' : 'Play/Pause flow animation'}
              className={`p-1.5 rounded cursor-pointer ${
                animateFlow ? 'text-emerald-400 bg-emerald-500/15' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              {animateFlow ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={() => setShowCage((v) => !v)}
              title={isPt ? 'Mostrar/Ocultar gaiola do Blueprint Designer' : 'Toggle Designer Cage'}
              className={`p-1.5 rounded cursor-pointer ${
                showCage ? 'text-sky-400 bg-sky-500/15' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setShowLabels((v) => !v)}
              title={isPt ? 'Mostrar/Ocultar etiquetas 3D' : 'Toggle 3D Labels'}
              className={`p-1.5 rounded cursor-pointer ${
                showLabels ? 'text-amber-400 bg-amber-500/15' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setCameraPreset('iso')}
              title={isPt ? 'Resetar câmera' : 'Reset camera'}
              className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Bottom Legend / Controls Hint */}
        <div className="absolute bottom-3 left-3 pointer-events-none flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800/90 backdrop-blur-sm text-[11px] font-mono text-slate-400">
          <span>{isPt ? 'Arrastar: Girar · Scroll: Zoom · Clique: Inspecionar' : 'Drag: Orbit · Scroll: Zoom · Click: Inspect'}</span>
          {options.modularTileable && effectiveCopies > 1 && (
            <span className="text-teal-300 font-semibold">
              · {effectiveCopies}× {isPt ? 'Módulos Encaixados' : 'Tiled Modules'} ({plan.widthMeters * effectiveCopies}×{plan.lengthMeters}m)
            </span>
          )}
        </div>

        {/* Click-to-Inspect HUD Card */}
        {selected && (
          <div className="absolute bottom-3 right-3 w-72 p-3 rounded-xl bg-slate-950/92 border border-slate-700/90 backdrop-blur-md shadow-2xl space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold text-slate-100">
                {selected.kind === 'machine' && selected.machine
                  ? selected.machine.isStorage
                    ? isPt
                      ? '📦 Armazém de Saída'
                      : '📦 Output Storage'
                    : selected.machine.label
                  : isPt
                  ? '⬆️ Elevador de Esteira'
                  : '⬆️ Conveyor Lift'}
              </div>
              <button
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {selected.kind === 'machine' && selected.machine && (
              <div className="text-[11px] font-mono space-y-0.5 text-slate-300">
                <div className="text-amber-300">{selected.machine.recipeName}</div>
                <div>
                  {isPt ? 'Andar' : 'Floor'}: A{selected.machine.floorIndex + 1} (Z={selected.machine.z}m)
                </div>
                {!selected.machine.isStorage && (
                  <div>
                    Clock: <span className="text-sky-300">{selected.machine.clockPercent.toFixed(1)}%</span>
                    {selected.machine.somersloops > 0 && (
                      <span className="text-purple-300 ml-2">+{selected.machine.somersloops} Sloop</span>
                    )}
                  </div>
                )}
                {effectiveCopies > 1 && (
                  <div className="text-teal-300">
                    {isPt ? `Módulo #${selected.copyIndex + 1}` : `Module #${selected.copyIndex + 1}`}
                  </div>
                )}
              </div>
            )}

            {selected.kind === 'lift' && selected.lift && (
              <div className="text-[11px] font-mono space-y-0.5 text-slate-300">
                <div className="text-sky-300">
                  {selected.lift.itemName} · {selected.lift.ratePerMin.toFixed(1)}/min
                </div>
                <div>
                  {selected.lift.form === 'solid' ? `Conveyor Lift Mk.${selected.lift.mk}` : `Pipe Riser Mk.${selected.lift.mk}`}
                </div>
                <div>
                  A{selected.lift.fromFloor + 1} → A{selected.lift.toFloor + 1} (
                  {selected.lift.direction === 'up'
                    ? isPt
                      ? 'Subindo ↑'
                      : 'Going Up ↑'
                    : isPt
                    ? 'Descendo ↓'
                    : 'Going Down ↓'}
                  )
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BlueprintStudioPanel;
