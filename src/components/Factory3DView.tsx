import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Check,
  Download,
  Droplets,
  Eye,
  Footprints,
  Grid3x3,
  Layers,
  Package,
  Pause,
  Play,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react';
import { GAME_DATA } from '../data/gameData';
import { buildManifoldLayout, type ManifoldLayout } from '../engine/manifoldLayout';
import { computeMacroLayout, type MacroGraphLayout } from '../engine/macroLayout';
import { routeCrossSectionBelts } from '../engine/crossSectionRouter';
import {
  buildScene3DData,
  type Scene3DConduit,
  type Scene3DData,
  type Scene3DJunction,
  type Scene3DMachine,
} from '../engine/scene3dLayout';
import { usePlannerStore, type LayerFilter } from '../store/usePlannerStore';
import type { SolveResult, SolvedNode } from '../types/game';
import { BlueprintPreviewModal } from './BlueprintPreviewModal';

interface Factory3DViewProps {
  solveResult: SolveResult | undefined;
  onSwitchTo2D: () => void;
}

type CameraPreset = 'iso' | 'top' | 'ground';

interface SelectedEntity {
  kind: 'machine' | 'conduit' | 'junction';
  machine?: Scene3DMachine;
  conduit?: Scene3DConduit;
  junction?: Scene3DJunction;
}

/** Creates a crisp high-DPI floating label Sprite using an offscreen Canvas2D texture */
function createLabelSprite(
  title: string,
  subtitle: string,
  accentHex: string,
  compact = false
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const scale = 2;
  const w = compact ? 140 : 420;
  const h = compact ? 52 : 96;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Rounded dark pill background
  const r = compact ? 10 : 14;
  ctx.fillStyle = 'rgba(10, 16, 26, 0.92)';
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, r);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = compact ? 3 : 3.5;
  ctx.stroke();

  if (compact) {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, h / 2 + 1);
  } else {
    // Left color accent bar
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(6, 10, 8, h - 20, 4);
    ctx.fill();

    ctx.fillStyle = accentHex;
    ctx.font = 'bold 24px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(title.slice(0, 28), 24, 15);

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 34), 24, 52);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(compact ? 2.8 : 13.5, compact ? 1.05 : 3.1, 1);
  sprite.renderOrder = 20;
  return sprite;
}

/** Creates a tiled 8x8m Satisfactory Concrete/FICSIT foundation texture */
function createFoundationTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#131c29';
  ctx.fillRect(0, 0, size, size);

  // Inner subtle concrete panel bevel
  ctx.fillStyle = '#172231';
  ctx.fillRect(8, 8, size - 16, size - 16);

  // Subtle cross-seam lines (4x4m sub-grid)
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2, 8);
  ctx.lineTo(size / 2, size - 8);
  ctx.moveTo(8, size / 2);
  ctx.lineTo(size - 8, size / 2);
  ctx.stroke();

  // Outer 8m foundation edge seam
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // Tiny FICSIT amber corner rivets
  ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
  for (const [cx, cy] of [
    [12, 12],
    [size - 12, 12],
    [12, size - 12],
    [size - 12, size - 12],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Builds a recognizable stylized FICSIT 3D building mesh for each Satisfactory machine category */
function buildProceduralMachineMesh(m: Scene3DMachine): THREE.Group {
  const group = new THREE.Group();
  const w = Math.max(3.5, m.width);
  const d = Math.max(3.5, m.depth);
  const h = Math.max(4.5, m.height);

  const hullColor = m.isBuilt ? 0x065f46 : 0x1e293b;
  const trimColor = new THREE.Color(m.isBuilt ? '#10b981' : m.accentColor);

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullColor,
    roughness: 0.55,
    metalness: 0.35,
    transparent: m.isBuilt,
    opacity: m.isBuilt ? 0.78 : 1,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.65,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.35,
    metalness: 0.25,
    emissive: trimColor,
    emissiveIntensity: 0.18,
  });

  // 1. Industrial base plinth
  const baseH = 0.7;
  const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(w, baseH, d), darkMetalMat);
  baseMesh.position.y = baseH / 2;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  // 2. Category-specific recognizable Satisfactory silhouette!
  if (m.machineId.includes('Miner')) {
    // Main chassis + heavy angled drill tower + rotating auger cone
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, h * 0.38, d * 0.75), hullMat);
    body.position.set(0, baseH + h * 0.19, 0);
    body.castShadow = true;
    group.add(body);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, h * 0.62, d * 0.42), accentMat);
    tower.position.set(0, baseH + h * 0.56, -d * 0.12);
    tower.castShadow = true;
    group.add(tower);

    const drill = new THREE.Mesh(
      new THREE.ConeGeometry(w * 0.22, h * 0.32, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 })
    );
    drill.rotation.x = Math.PI;
    drill.position.set(0, baseH + h * 0.16, -d * 0.12);
    group.add(drill);
  } else if (m.machineId.includes('WaterPump')) {
    // Shimmering water pad + pontoon frame + blue intake turbine dome
    const waterPad = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.06, 0.25, d * 1.06),
      new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0369a1,
        emissiveIntensity: 0.35,
        roughness: 0.15,
        metalness: 0.2,
        transparent: true,
        opacity: 0.8,
      })
    );
    waterPad.position.y = 0.15;
    group.add(waterPad);

    const dome = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.32, w * 0.4, h * 0.5, 16), hullMat);
    dome.position.y = baseH + h * 0.25;
    dome.castShadow = true;
    group.add(dome);

    const ring = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.36, w * 0.36, 0.7, 16), accentMat);
    ring.position.y = baseH + h * 0.46;
    group.add(ring);
  } else if (m.machineId.includes('Smelter') || m.machineId.includes('Foundry')) {
    // Tall furnace body + warm glowing furnace window + smokestack(s)
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.58, d * 0.82), hullMat);
    body.position.y = baseH + h * 0.29;
    body.castShadow = true;
    group.add(body);

    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.52, h * 0.18, d * 0.85),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xf97316,
        emissiveIntensity: 0.9,
      })
    );
    glow.position.y = baseH + h * 0.26;
    group.add(glow);

    const stacks = m.machineId.includes('Foundry') ? [-w * 0.22, w * 0.22] : [0];
    for (const sx of stacks) {
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.12, w * 0.16, h * 0.52, 10),
        darkMetalMat
      );
      stack.position.set(sx, baseH + h * 0.74, 0);
      stack.castShadow = true;
      group.add(stack);
    }
  } else if (m.machineId.includes('Refinery') || m.machineId.includes('Blender')) {
    // Tall chemical distillation tower + side storage tank cylinder
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.26, w * 0.26, h * 0.65, 14),
      hullMat
    );
    tank.position.set(-w * 0.18, baseH + h * 0.32, 0);
    tank.castShadow = true;
    group.add(tank);

    const chimney = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.14, w * 0.2, h * 0.92, 12),
      darkMetalMat
    );
    chimney.position.set(w * 0.22, baseH + h * 0.46, -d * 0.1);
    chimney.castShadow = true;
    group.add(chimney);

    const band = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.7, d * 0.84), accentMat);
    band.position.y = baseH + h * 0.2;
    group.add(band);
  } else if (m.machineId.includes('Generator')) {
    // Iconic powerhouse turbine hall + massive exhaust chimney / cooling tower + glowing power core
    const hall = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.42, d * 0.86), hullMat);
    hall.position.y = baseH + h * 0.21;
    hall.castShadow = true;
    group.add(hall);

    const isNuclear = m.machineId.includes('Nuclear');
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isNuclear ? w * 0.28 : w * 0.14,
        isNuclear ? w * 0.4 : w * 0.22,
        h * 0.78,
        14
      ),
      darkMetalMat
    );
    tower.position.set(0, baseH + h * 0.6, -d * 0.12);
    tower.castShadow = true;
    group.add(tower);

    const powerCore = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.92, 0.65, d * 0.22),
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 0.85,
      })
    );
    powerCore.position.set(0, baseH + h * 0.34, d * 0.32);
    group.add(powerCore);
  } else {
    // Constructor / Assembler / Manufacturer / Quantum / Packager
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.56, d * 0.84), hullMat);
    body.position.y = baseH + h * 0.28;
    body.castShadow = true;
    group.add(body);

    // Top FICSIT colored gantry hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, h * 0.18, d * 0.56), accentMat);
    hood.position.set(0, baseH + h * 0.64, 0);
    hood.castShadow = true;
    group.add(hood);
  }

  // 3. Status Beacon Pole (Green = 100%, Amber = underclock, Sky = Overclock, Purple = Somerslooped!)
  const beaconCol =
    m.somersloops > 0
      ? 0xc084fc
      : m.powerShards > 0
      ? 0x38bdf8
      : m.clockPercent < 99.5
      ? 0xf59e0b
      : 0x22c55e;
  const poleH = h * 0.88;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, poleH, 6), darkMetalMat);
  pole.position.set(w * 0.42, baseH + poleH / 2, d * 0.38);
  group.add(pole);

  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 10),
    new THREE.MeshStandardMaterial({
      color: beaconCol,
      emissive: beaconCol,
      emissiveIntensity: 1.4,
    })
  );
  lamp.position.set(w * 0.42, baseH + poleH + 0.2, d * 0.38);
  group.add(lamp);

  return group;
}

export const Factory3DView: React.FC<Factory3DViewProps> = ({ solveResult, onSwitchTo2D }) => {
  const {
    locale,
    profile,
    factories,
    activeFactoryId,
    layerFilter,
    setLayerFilter,
    toggleBuiltCheck,
  } = usePlannerStore();

  const isPt = locale === 'pt-BR';
  const activeFactory = factories.find((f) => f.id === activeFactoryId) ?? factories[0];

  const mountRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animateFlowRef = useRef(true);

  const [animateFlow, setAnimateFlow] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showFoundations, setShowFoundations] = useState(true);
  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const [previewBpNode, setPreviewBpNode] = useState<SolvedNode | null>(null);

  useEffect(() => {
    animateFlowRef.current = animateFlow;
  }, [animateFlow]);

  // Build ALL expanded manifolds for the 3D scene (in 3D every machine is always physical!)
  const manifolds = useMemo<Record<string, ManifoldLayout>>(() => {
    if (!solveResult || solveResult.status !== 'optimal') return {};
    const map: Record<string, ManifoldLayout> = {};
    for (const n of solveResult.nodes) {
      map[n.recipeId] = buildManifoldLayout(n, profile, GAME_DATA, activeFactory.manifoldStyle);
    }
    return map;
  }, [solveResult, profile, activeFactory.manifoldStyle]);

  const [macroLayout, setMacroLayout] = useState<MacroGraphLayout>({
    width: 900,
    height: 600,
    nodes: [],
    edges: [],
  });

  useEffect(() => {
    let cancelled = false;
    if (!solveResult || solveResult.status !== 'optimal') {
      setMacroLayout({ width: 900, height: 600, nodes: [], edges: [] });
      return;
    }
    const allExpanded = new Set(solveResult.nodes.map((n) => n.recipeId));
    computeMacroLayout(solveResult, allExpanded, manifolds, 'RIGHT').then((res) => {
      if (!cancelled) setMacroLayout(res);
    });
    return () => {
      cancelled = true;
    };
  }, [solveResult, manifolds]);

  const crossRouting = useMemo(
    () => routeCrossSectionBelts(macroLayout, manifolds, profile, GAME_DATA),
    [macroLayout, manifolds, profile]
  );

  const sceneData: Scene3DData | null = useMemo(() => {
    if (!solveResult || solveResult.status !== 'optimal' || macroLayout.nodes.length === 0) {
      return null;
    }
    return buildScene3DData(
      solveResult,
      macroLayout,
      manifolds,
      crossRouting,
      activeFactory.builtChecklist,
      profile,
      locale
    );
  }, [solveResult, macroLayout, manifolds, crossRouting, activeFactory.builtChecklist, profile, locale]);

  const setCameraPreset = (preset: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl || !sceneData) return;
    const { centerX, centerZ, spanX, spanZ } = sceneData.bounds;
    const radius = Math.max(spanX, spanZ) * 0.72;
    ctrl.target.set(centerX, 2, centerZ);
    if (preset === 'iso') {
      cam.position.set(centerX - radius * 0.45, Math.max(24, radius * 0.75), centerZ + radius * 0.85);
    } else if (preset === 'top') {
      cam.position.set(centerX, Math.max(36, radius * 1.25), centerZ + 1.5);
    } else {
      // Eye-level factory floor walkthrough perspective
      cam.position.set(centerX - radius * 0.65, 9.5, centerZ + radius * 0.45);
    }
    ctrl.update();
  };

  // Main Three.js WebGL Scene lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !sceneData) return;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#080d14');
    scene.fog = new THREE.FogExp2('#080d14', 0.0022);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.5, 1600);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // Never clip beneath the foundation floor
    controls.minDistance = 8;
    controls.maxDistance = 650;
    controlsRef.current = controls;

    // Position camera nicely at Isometric 3D overview
    const { centerX, centerZ, spanX, spanZ, minX, maxX, minZ, maxZ } = sceneData.bounds;
    const radius = Math.max(spanX, spanZ) * 0.72;
    controls.target.set(centerX, 2, centerZ);
    camera.position.set(
      centerX - radius * 0.35,
      Math.max(24, radius * 0.72),
      centerZ + radius * 0.82
    );
    controls.update();

    // Studio Industrial Lighting
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.95);
    scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    dirLight.position.set(centerX - spanX * 0.4, Math.max(60, radius * 1.1), centerZ + spanZ * 0.5);
    dirLight.target.position.set(centerX, 0, centerZ);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    const shadowExtent = Math.max(spanX, spanZ) * 0.75;
    dirLight.shadow.camera.left = -shadowExtent;
    dirLight.shadow.camera.right = shadowExtent;
    dirLight.shadow.camera.top = shadowExtent;
    dirLight.shadow.camera.bottom = -shadowExtent;
    dirLight.shadow.camera.far = 600;
    scene.add(dirLight);
    scene.add(dirLight.target);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(centerX + spanX * 0.6, 40, centerZ - spanZ * 0.6);
    scene.add(rimLight);

    // 1. Foundation Floor (8m x 8m tiles!)
    if (showFoundations) {
      const floorW = maxX - minX + 32;
      const floorD = maxZ - minZ + 32;
      const fTex = createFoundationTexture();
      fTex.repeat.set(floorW / 8, floorD / 8);
      const floorMat = new THREE.MeshStandardMaterial({
        map: fTex,
        roughness: 0.85,
        metalness: 0.15,
      });
      const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(floorW, floorD), floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(centerX, 0, centerZ);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);
    } else {
      const grid = new THREE.GridHelper(
        Math.max(spanX, spanZ) + 48,
        Math.round((Math.max(spanX, spanZ) + 48) / 8),
        0x334155,
        0x1e293b
      );
      grid.position.set(centerX, 0.02, centerZ);
      scene.add(grid);
    }

    // Track clickable raycast targets & animated flow markers
    const pickables: THREE.Object3D[] = [];
    const flowParticles: {
      mesh: THREE.Mesh;
      points: THREE.Vector3[];
      totalLen: number;
      speed: number;
      phase: number;
    }[] = [];

    const isLayerVisible = (form: 'solid' | 'liquid' | 'gas') => {
      if (layerFilter === 'all' || layerFilter === 'power') return true;
      if (layerFilter === 'solids') return form === 'solid';
      return form !== 'solid';
    };

    // 2. Section Zone Pads & Floating Nameplates
    for (const z of sceneData.zones) {
      const padGeo = new THREE.PlaneGeometry(z.width, z.depth);
      const padColor = new THREE.Color(z.accentColor);
      const padMat = new THREE.MeshBasicMaterial({
        color: padColor,
        transparent: true,
        opacity: z.kind === 'machine' ? 0.075 : 0.16,
      });
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(z.x, 0.04, z.z);
      scene.add(pad);

      // Crisp Glowing Floor Border Outline around each Section
      const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(z.width, 0.12, z.depth));
      const edgeMat = new THREE.LineBasicMaterial({
        color: padColor,
        transparent: true,
        opacity: 0.6,
      });
      const border = new THREE.LineSegments(edgeGeo, edgeMat);
      border.position.set(z.x, 0.08, z.z);
      scene.add(border);

      // Storage Container 3D model for Output / External / Raw terminal pads
      if (z.kind !== 'machine') {
        const contW = Math.min(8, z.width * 0.72);
        const contD = Math.min(5, z.depth * 0.72);
        const contH = 4.2;
        const cont = new THREE.Mesh(
          new THREE.BoxGeometry(contW, contH, contD),
          new THREE.MeshStandardMaterial({
            color: 0x1e293b,
            roughness: 0.5,
            metalness: 0.4,
          })
        );
        cont.position.set(z.x, contH / 2, z.z);
        cont.castShadow = true;
        scene.add(cont);

        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(contW + 0.12, 0.7, contD + 0.12),
          new THREE.MeshStandardMaterial({
            color: padColor,
            emissive: padColor,
            emissiveIntensity: 0.35,
          })
        );
        stripe.position.set(z.x, contH - 0.7, z.z);
        scene.add(stripe);
      }

      // Floating Section Label Sprite above the section!
      if (showLabels) {
        const labelY = z.kind === 'machine' ? (z.isPower ? 19 : 12.5) : 7.5;
        const sprite = createLabelSprite(z.title, z.subtitle, z.accentColor, false);
        sprite.position.set(z.x, labelY, z.z - z.depth / 2 + 1.2);
        scene.add(sprite);
      }
    }

    // 3. Individual 3D Machines
    for (const m of sceneData.machines) {
      const mGroup = buildProceduralMachineMesh(m);
      mGroup.position.set(m.x, 0, m.z);
      mGroup.userData = { entity: { kind: 'machine', machine: m } as SelectedEntity };
      mGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData = mGroup.userData;
          pickables.push(child);
        }
      });
      scene.add(mGroup);
    }

    // 4. 3D Splitters (DIV), Mergers (UNI) & Pipe Junction Crosses
    const supportMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.6,
      roughness: 0.5,
    });

    for (const j of sceneData.junctions) {
      if (!isLayerVisible(j.form)) continue;
      const dimmed = focusedItemId !== null && focusedItemId !== j.itemId;
      const isFluid = j.form !== 'solid';
      const isMerger = j.kind === 'merger' || j.kind === 'pipe-merger';
      const col = new THREE.Color(j.color);

      const jGroup = new THREE.Group();
      jGroup.position.set(j.x, j.y, j.z);

      if (isFluid) {
        // Metallic 4-way Pipeline Junction Cross
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.68, 12, 12),
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: dimmed ? 0.05 : 0.45,
            roughness: 0.25,
            metalness: 0.6,
            transparent: dimmed,
            opacity: dimmed ? 0.2 : 1,
          })
        );
        jGroup.add(core);
      } else {
        // Iconic Satisfactory Splitter / Merger Box
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(1.75, 1.45, 1.75),
          new THREE.MeshStandardMaterial({
            color: isMerger ? 0x064e3b : 0x1e293b,
            roughness: 0.45,
            metalness: 0.45,
            transparent: dimmed,
            opacity: dimmed ? 0.2 : 1,
          })
        );
        box.castShadow = true;
        jGroup.add(box);

        // Top colored band (or dual-color bands when merging 2 lanes!)
        if (j.secondaryColor) {
          const bandA = new THREE.Mesh(
            new THREE.BoxGeometry(0.9, 0.34, 1.82),
            new THREE.MeshStandardMaterial({
              color: col,
              emissive: col,
              emissiveIntensity: dimmed ? 0.05 : 0.6,
            })
          );
          bandA.position.set(-0.45, 0.62, 0);
          jGroup.add(bandA);

          const colB = new THREE.Color(j.secondaryColor);
          const bandB = new THREE.Mesh(
            new THREE.BoxGeometry(0.9, 0.34, 1.82),
            new THREE.MeshStandardMaterial({
              color: colB,
              emissive: colB,
              emissiveIntensity: dimmed ? 0.05 : 0.6,
            })
          );
          bandB.position.set(0.45, 0.62, 0);
          jGroup.add(bandB);
        } else {
          const band = new THREE.Mesh(
            new THREE.BoxGeometry(1.82, 0.32, 1.82),
            new THREE.MeshStandardMaterial({
              color: col,
              emissive: col,
              emissiveIntensity: dimmed ? 0.05 : 0.55,
            })
          );
          band.position.y = 0.62;
          jGroup.add(band);
        }
      }

      // Support pillar down to floor
      const pillarH = Math.max(0.2, j.y - 0.5);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, pillarH, 6), supportMat);
      pillar.position.y = -j.y / 2 - 0.15;
      jGroup.add(pillar);

      if (showLabels && !dimmed) {
        const tagText =
          j.kind === 'balancer' ? 'BAL' : isMerger ? (isPt ? 'UNI' : 'MRG') : isPt ? 'DIV' : 'SPL';
        const sp = createLabelSprite(tagText, '', j.color, true);
        sp.position.set(0, 1.65, 0);
        jGroup.add(sp);
      }

      const entityData: SelectedEntity = { kind: 'junction', junction: j };
      jGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData = { entity: entityData };
          pickables.push(child);
        }
      });
      scene.add(jGroup);
    }

    // 5. 3D Conveyor Belts & Cylindrical Fluid Pipes + Animated Flow Particles!
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const c of sceneData.conduits) {
      if (!isLayerVisible(c.form) || c.points.length < 2) continue;
      const isFluid = c.form !== 'solid';
      const isHi = focusedItemId !== null && focusedItemId === c.itemId;
      const dimmed = focusedItemId !== null && focusedItemId !== c.itemId;
      const col = new THREE.Color(isHi ? '#fef08a' : c.color);

      const conduitMat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: isHi ? 0.95 : dimmed ? 0.04 : isFluid ? 0.35 : 0.28,
        roughness: isFluid ? 0.2 : 0.45,
        metalness: isFluid ? 0.55 : 0.3,
        transparent: dimmed,
        opacity: dimmed ? 0.14 : 1,
      });

      const railMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.5,
        metalness: 0.6,
        transparent: dimmed,
        opacity: dimmed ? 0.14 : 1,
      });

      const entityData: SelectedEntity = { kind: 'conduit', conduit: c };
      const vecPts = c.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      let totalLen = 0;

      for (let i = 0; i < vecPts.length - 1; i++) {
        const a = vecPts[i];
        const b = vecPts[i + 1];
        const segVec = new THREE.Vector3().subVectors(b, a);
        const len = segVec.length();
        if (len < 0.04) continue;
        totalLen += len;

        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);

        if (isFluid) {
          // Glossy 3D Pipe Cylinder
          const pipeGeo = new THREE.CylinderGeometry(0.32, 0.32, len, 10);
          const pipe = new THREE.Mesh(pipeGeo, conduitMat);
          pipe.position.copy(mid);
          pipe.quaternion.setFromUnitVectors(upVec, segVec.clone().normalize());
          pipe.userData = { entity: entityData };
          scene.add(pipe);
          pickables.push(pipe);

          // Elbow joint sphere at bend vertices
          if (i > 0) {
            const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), conduitMat);
            elbow.position.copy(a);
            scene.add(elbow);
          }
        } else {
          // Raised 3D Conveyor Belt Track (metallic casing + colored belt top!)
          const beltGeo = new THREE.BoxGeometry(0.86, 0.24, len);
          const belt = new THREE.Mesh(beltGeo, conduitMat);
          belt.position.copy(mid);
          belt.lookAt(b);
          belt.userData = { entity: entityData };
          scene.add(belt);
          pickables.push(belt);

          const rail = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.16, len), railMat);
          rail.position.set(mid.x, mid.y - 0.14, mid.z);
          rail.lookAt(b.x, b.y - 0.14, b.z);
          scene.add(rail);
        }

        // Add subtle support posts every ~14m on long elevated runs
        if (len >= 12 && Math.abs(a.y - b.y) < 0.1 && !dimmed) {
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.1, 0.14, mid.y, 6),
            supportMat
          );
          post.position.set(mid.x, mid.y / 2, mid.z);
          scene.add(post);
        }
      }

      // Animated Glowing Item Crates / Liquid Pulse Rings traveling along the conduit!
      if (totalLen >= 2.5 && !dimmed) {
        const count = Math.min(4, Math.max(1, Math.floor(totalLen / 9)));
        const pGeo = isFluid
          ? new THREE.TorusGeometry(0.42, 0.1, 6, 12)
          : new THREE.BoxGeometry(0.55, 0.42, 0.55);
        const pMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: col,
          emissiveIntensity: 1.1,
          roughness: 0.2,
        });
        for (let k = 0; k < count; k++) {
          const pm = new THREE.Mesh(pGeo, pMat);
          scene.add(pm);
          flowParticles.push({
            mesh: pm,
            points: vecPts,
            totalLen,
            speed: isFluid ? 4.5 + c.mk * 1.8 : 2.8 + c.mk * 1.4,
            phase: k / count,
          });
        }
      }
    }

    // Raycaster for Click-to-Inspect & 3D X-Ray Path Highlighting!
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      // Distinguish click from orbit drag (< 6px movement)
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const entity = hits[0].object.userData?.entity as SelectedEntity | undefined;
        if (entity) {
          setSelected(entity);
          if (entity.kind === 'conduit' && entity.conduit) {
            setFocusedItemId(entity.conduit.itemId);
          } else if (entity.kind === 'junction' && entity.junction) {
            setFocusedItemId(entity.junction.itemId);
          } else {
            setFocusedItemId(null);
          }
          return;
        }
      }
      setSelected(null);
      setFocusedItemId(null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Resize Observer
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 500;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Animation Loop
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedFlow = 0;
    const tmpPos = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (animateFlowRef.current) {
        elapsedFlow += dt;
        for (const fp of flowParticles) {
          const distAlong = ((elapsedFlow * fp.speed) / fp.totalLen + fp.phase) % 1;
          let targetD = distAlong * fp.totalLen;
          for (let i = 0; i < fp.points.length - 1; i++) {
            const a = fp.points[i];
            const b = fp.points[i + 1];
            const segLen = a.distanceTo(b);
            if (targetD <= segLen || i === fp.points.length - 2) {
              const tNorm = segLen > 1e-4 ? Math.min(1, targetD / segLen) : 0;
              tmpPos.lerpVectors(a, b, tNorm);
              fp.mesh.position.set(tmpPos.x, tmpPos.y + 0.34, tmpPos.z);
              fp.mesh.lookAt(b.x, b.y + 0.34, b.z);
              break;
            }
            targetD -= segLen;
          }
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
    };
  }, [sceneData, layerFilter, showLabels, showFoundations, focusedItemId, isPt]);

  if (!solveResult || solveResult.status !== 'optimal' || solveResult.nodes.length === 0) {
    return (
      <div className="flex-1 blueprint-grid flex items-center justify-center p-8 text-center">
        <p className="text-xs text-slate-400">
          {isPt
            ? 'Adicione uma meta de produção para visualizar a fábrica em 3D.'
            : 'Add a production target to visualize your factory in 3D.'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 relative overflow-hidden bg-[#080d14] select-none">
      {/* Three.js WebGL Viewport */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top Floating 3D Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 bg-[#0e1520]/95 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl">
          {/* 2D <-> 3D View Switcher */}
          <button
            onClick={onSwitchTo2D}
            className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            <span>2D</span>
          </button>
          <span className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono font-bold bg-sky-500/25 text-sky-200 border border-sky-400/50">
            <Box className="w-3.5 h-3.5 text-sky-300" />
            <span>3D</span>
          </span>

          <div className="h-4 w-px bg-slate-700 mx-0.5" />

          {/* Layer filter */}
          {(
            [
              { id: 'all', label: isPt ? 'Tudo' : 'All', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'solids', label: isPt ? 'Sólidos' : 'Solids', icon: <Package className="w-3.5 h-3.5" /> },
              { id: 'fluids', label: isPt ? 'Fluidos' : 'Fluids', icon: <Droplets className="w-3.5 h-3.5" /> },
            ] as { id: LayerFilter; label: string; icon: React.ReactNode }[]
          ).map((lf) => (
            <button
              key={lf.id}
              onClick={() => setLayerFilter(lf.id)}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                layerFilter === lf.id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-transparent'
              }`}
            >
              {lf.icon}
              <span>{lf.label}</span>
            </button>
          ))}

          <div className="h-4 w-px bg-slate-700 mx-0.5" />

          {/* Visual Toggles */}
          <button
            onClick={() => setAnimateFlow(!animateFlow)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
              animateFlow
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:bg-slate-800 border border-transparent'
            }`}
          >
            {animateFlow ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isPt ? 'Fluxo' : 'Flow'}</span>
          </button>

          <button
            onClick={() => setShowLabels(!showLabels)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
              showLabels
                ? 'bg-amber-500/15 text-amber-200 border border-amber-500/40'
                : 'text-slate-400 hover:bg-slate-800 border border-transparent'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>{isPt ? 'Etiquetas' : 'Labels'}</span>
          </button>

          <button
            onClick={() => setShowFoundations(!showFoundations)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
              showFoundations
                ? 'bg-slate-700/70 text-slate-100 border border-slate-600'
                : 'text-slate-400 hover:bg-slate-800 border border-transparent'
            }`}
          >
            <Grid3x3 className="w-3 h-3" />
            <span>8×8m</span>
          </button>
        </div>

        {/* Right: Camera Angle Presets */}
        <div className="pointer-events-auto flex items-center gap-1 bg-[#0e1520]/95 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 shadow-xl text-[11px] font-mono">
          <button
            onClick={() => setCameraPreset('iso')}
            className="flex items-center gap-1 px-2 py-1 rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
            title={isPt ? 'Vista Isométrica 3D' : 'Isometric 3D View'}
          >
            <Box className="w-3.5 h-3.5 text-sky-400" />
            <span>Iso</span>
          </button>
          <button
            onClick={() => setCameraPreset('top')}
            className="flex items-center gap-1 px-2 py-1 rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
            title={isPt ? 'Planta de Topo (contar fundações)' : 'Top-Down Plan View'}
          >
            <Eye className="w-3.5 h-3.5 text-amber-400" />
            <span>{isPt ? 'Topo' : 'Top'}</span>
          </button>
          <button
            onClick={() => setCameraPreset('ground')}
            className="flex items-center gap-1 px-2 py-1 rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
            title={isPt ? 'Vista baixa no corredor das máquinas' : 'Ground-level aisle view'}
          >
            <Footprints className="w-3.5 h-3.5 text-emerald-400" />
            <span>{isPt ? 'Chão' : 'Walk'}</span>
          </button>
          <button
            onClick={() => {
              setSelected(null);
              setFocusedItemId(null);
              setCameraPreset('iso');
            }}
            className="p-1.5 rounded text-slate-300 hover:bg-slate-800 cursor-pointer"
            title={isPt ? 'Centralizar câmera' : 'Reset camera'}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom-Left Controls Help & Active X-Ray Filter Pill */}
      <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-2">
        <div className="px-3 py-1.5 rounded-lg bg-[#0e1520]/90 border border-slate-800 text-[10px] font-mono text-slate-400">
          {isPt
            ? 'Arrastar: Girar · Botão Dir / 2 dedos: Mover · Scroll/Pinça: Zoom · Clique: Inspecionar / Raio-X da linha'
            : 'Drag: Orbit · Right-drag / 2-finger: Pan · Scroll/Pinch: Zoom · Click: Inspect & X-Ray Trace'}
        </div>
        {focusedItemId && (
          <button
            onClick={() => {
              setFocusedItemId(null);
              setSelected(null);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[10.5px] font-mono font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <span>
              🔍 {isPt ? 'Rastreando:' : 'Tracing:'}{' '}
              {GAME_DATA.items[focusedItemId]?.name[locale] ?? focusedItemId}
            </span>
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Bottom-Right Floating 3D Entity Inspector Card */}
      {selected && (
        <div className="absolute bottom-3 right-3 z-20 w-76 bg-[#0e1520]/95 backdrop-blur-md border border-slate-700 rounded-xl p-3.5 shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              {selected.kind === 'machine' && selected.machine && (
                <>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400 font-bold">
                    #{selected.machine.index + 1} · {selected.machine.tag ?? selected.machine.machineName}
                  </div>
                  <h3 className="text-sm font-bold text-slate-100 mt-0.5">
                    {selected.machine.recipeName}
                  </h3>
                </>
              )}
              {selected.kind === 'conduit' && selected.conduit && (
                <>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                    {selected.conduit.form === 'solid'
                      ? `Esteira Mk.${selected.conduit.mk}`
                      : `Cano Mk.${selected.conduit.mk}`}{' '}
                    · #{selected.conduit.laneNumber}
                  </div>
                  <h3 className="text-sm font-bold text-slate-100 mt-0.5">
                    {selected.conduit.itemName} — {selected.conduit.ratePerMin}
                    {selected.conduit.form === 'solid' ? '/min' : ' m³/min'}
                  </h3>
                </>
              )}
              {selected.kind === 'junction' && selected.junction && (
                <>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 font-bold">
                    {selected.junction.kind.includes('merger')
                      ? isPt
                        ? 'UNIFICADOR (UNI)'
                        : 'MERGER'
                      : isPt
                      ? 'DIVISOR (DIV)'
                      : 'SPLITTER'}
                  </div>
                  <h3 className="text-sm font-bold text-slate-100 mt-0.5">
                    {selected.junction.itemName}
                  </h3>
                </>
              )}
            </div>
            <button
              onClick={() => {
                setSelected(null);
                setFocusedItemId(null);
              }}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selected.kind === 'machine' && selected.machine && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300 font-bold">
                  Clock: {selected.machine.clockPercent}%
                </span>
                {selected.machine.outputRateText && (
                  <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-bold">
                    {selected.machine.outputRateText}
                  </span>
                )}
                {selected.machine.powerShards > 0 && (
                  <span className="px-2 py-0.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-300 font-bold">
                    ⚡ {selected.machine.powerShards}
                  </span>
                )}
                {selected.machine.somersloops > 0 && (
                  <span className="px-2 py-0.5 rounded bg-purple-950/60 border border-purple-500/40 text-purple-200 font-bold">
                    🌀 {selected.machine.somersloops}
                  </span>
                )}
              </div>

              {selected.machine.inputsSummary.length > 0 && (
                <div className="text-[11px] text-slate-300">
                  <span className="text-slate-500 font-mono text-[10px]">
                    {isPt ? 'ENTRADAS (SEÇÃO): ' : 'SECTION INPUTS: '}
                  </span>
                  {selected.machine.inputsSummary.join(' + ')}
                </div>
              )}
              {selected.machine.outputsSummary.length > 0 && (
                <div className="text-[11px] text-emerald-300">
                  <span className="text-slate-500 font-mono text-[10px]">
                    {isPt ? 'SAÍDAS (SEÇÃO): ' : 'SECTION OUTPUTS: '}
                  </span>
                  {selected.machine.outputsSummary.join(' + ')}
                </div>
              )}

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  onClick={() => toggleBuiltCheck(selected.machine!.id)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                    activeFactory.builtChecklist[selected.machine.id]
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  {activeFactory.builtChecklist[selected.machine.id]
                    ? isPt
                      ? 'Construída ✓'
                      : 'Built ✓'
                    : isPt
                    ? 'Marcar Construída'
                    : 'Mark Built'}
                </button>
                <button
                  onClick={() => {
                    const sNode = solveResult.nodes.find(
                      (n) => n.recipeId === selected.machine!.nodeRecipeId
                    );
                    if (sNode) setPreviewBpNode(sNode);
                  }}
                  className="py-1.5 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-sky-200 text-[11px] font-mono font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  .sbp
                </button>
              </div>
            </div>
          )}

          {selected.kind === 'junction' && selected.junction && (
            <div className="text-[11px] font-mono text-slate-300 space-y-1">
              {selected.junction.kind.includes('merger') ? (
                <div>
                  {selected.junction.inRate} + {selected.junction.branchRate} →{' '}
                  <strong className="text-emerald-300">{selected.junction.outRate}</strong>
                  {selected.junction.form === 'solid' ? '/min' : ' m³/min'}
                </div>
              ) : (
                <div>
                  {selected.junction.inRate} →{' '}
                  <strong className="text-amber-300">{selected.junction.branchRate}</strong> +{' '}
                  <strong className="text-sky-300">{selected.junction.outRate}</strong>
                  {selected.junction.form === 'solid' ? '/min' : ' m³/min'}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <BlueprintPreviewModal
        node={previewBpNode}
        profile={profile}
        locale={locale}
        onClose={() => setPreviewBpNode(null)}
      />
    </div>
  );
};

export default Factory3DView;
