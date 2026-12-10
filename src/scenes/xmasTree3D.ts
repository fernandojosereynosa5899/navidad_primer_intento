import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CameraMode, SceneEngine } from '../types/scene';
import { ambientSynth } from '../audio/ambientSynth';

const TREE_HEIGHT = 4.45;
const TREE_BASE_Y = 0.28;
const STAR_Y = TREE_BASE_Y + TREE_HEIGHT + 0.22;
const TIERS = 15;
const OUTER_NEEDLE_COUNT = 7400;
const INNER_VOLUME_COUNT = 3840;
const TRUNK_COUNT = 260;
const SPIRAL_COUNT = 1200;
const ORNAMENT_COUNT = 28;
const WISH_BURST_COUNT = 650;
const SNOW_COUNT = 1100;
const SKY_STAR_COUNT = 1200;
const GIFT_COUNT = 6;
const LANTERN_COUNT = 15;
const SHOOTING_STAR_COUNT = 3;
const CLICK_SPARKS_PER_TAP = 60;
const CLICK_SPARK_POOL = 240;
const GROWTH_DURATION = 2.1;
const HORIZON_HEX = '#0c1830';
const HORIZON_FOG_DENSITY = 0.052;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash(i: number, salt: number): number {
  let n = Math.imul(i ^ salt, 0x27d4eb2d);
  n = (n ^ (n >>> 15)) >>> 0;
  n = Math.imul(n, 0x85ebca6b) >>> 0;
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function treeRadiusAtNorm(u: number): number {
  const clamped = clamp(u, 0, 1);
  return 0.08 + 1.66 * Math.pow(1 - clamped, 0.86);
}

function createStarGeometry(
  outerR: number,
  innerR: number,
  depth: number,
  points: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const totalVerts = points * 2;
  const frontApex: [number, number, number] = [0, 0, depth];
  const backApex: [number, number, number] = [0, 0, -depth];

  const ring: [number, number, number][] = [];
  for (let i = 0; i < totalVerts; i++) {
    const angle = (i / totalVerts) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    ring.push([Math.cos(angle) * r, Math.sin(angle) * r, 0]);
  }

  for (let i = 0; i < totalVerts; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % totalVerts];
    positions.push(...frontApex, ...a, ...b);
    positions.push(...backApex, ...b, ...a);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

function createStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#040914');

  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  // Warm golden holiday light strips
  const stripGeo = new THREE.BoxGeometry(10, 0.55, 0.35);
  tempGeos.push(stripGeo);
  const goldStripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.75, 0.72) });
  tempMats.push(goldStripMat);

  const goldPositions: readonly [number, number, number, number][] = [
    [6, 5.5, 6, -0.78],
    [-6.5, 4.2, 5.5, 0.85],
    [0, 6.8, -7, 0.0],
  ];
  for (const [x, y, z, ry] of goldPositions) {
    const m = new THREE.Mesh(stripGeo, goldStripMat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    envScene.add(m);
  }

  // Cool moonlight soft panel
  const moonPanelGeo = new THREE.PlaneGeometry(11, 5);
  tempGeos.push(moonPanelGeo);
  const moonPanelMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.85, 1.25, 2.0),
    side: THREE.DoubleSide,
  });
  tempMats.push(moonPanelMat);
  const moonPanel = new THREE.Mesh(moonPanelGeo, moonPanelMat);
  moonPanel.position.set(-7, 7, -6);
  moonPanel.lookAt(0, 0, 0);
  envScene.add(moonPanel);

  // Soft emerald ambient bounce ring around lower horizon
  const emeraldGeo = new THREE.CylinderGeometry(11, 11, 2.4, 24, 1, true);
  tempGeos.push(emeraldGeo);
  const emeraldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.14, 0.62, 0.34),
    side: THREE.BackSide,
  });
  tempMats.push(emeraldMat);
  const emeraldRing = new THREE.Mesh(emeraldGeo, emeraldMat);
  emeraldRing.position.y = -1.2;
  envScene.add(emeraldRing);

  const rt = pmrem.fromScene(envScene, 0.035);
  for (const g of tempGeos) g.dispose();
  for (const m of tempMats) m.dispose();
  pmrem.dispose();

  return rt.texture;
}

function disposeMaterialAndTextures(mat: THREE.Material): void {
  const textureKeys = [
    'map',
    'emissiveMap',
    'roughnessMap',
    'metalnessMap',
    'normalMap',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'envMap',
    'lightMap',
  ] as const;

  const record = mat as unknown as Record<string, unknown>;
  for (const key of textureKeys) {
    const val = record[key];
    if (val instanceof THREE.Texture) {
      val.dispose();
    }
  }

  if (mat instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(mat.uniforms)) {
      if (uniform && uniform.value instanceof THREE.Texture) {
        uniform.value.dispose();
      }
    }
  }

  mat.dispose();
}

export function createXmasTree3DEngine(): SceneEngine {
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let controls: OrbitControls | null = null;
  let envMapTexture: THREE.Texture | null = null;

  // Dynamic uniforms
  let skyUniforms: { uTime: { value: number }; uHorizonColor: { value: THREE.Color } } | null = null;
  let skyStarUniforms: { uTime: { value: number }; uPixelRatio: { value: number } } | null = null;
  let needleUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let spiralUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let ribbonUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uAudio: { value: number };
    uWishFlash: { value: number };
  } | null = null;
  let wishUniforms: {
    uBurstAge: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let snowUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let floorGlowUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uAudio: { value: number };
    uWishFlash: { value: number };
    uClickAge: { value: number };
  } | null = null;
  let floorUniforms: {
    uCenterColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uMaxRadius: { value: number };
  } | null = null;
  let starHaloUniforms: {
    uTime: { value: number };
    uIntensity: { value: number };
  } | null = null;
  let reflectionUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let sleighTrailUniforms: {
    uHeadProgress: { value: number };
    uVisibility: { value: number };
    uTime: { value: number };
  } | null = null;
  let sleighSparkUniforms: {
    uHeadProgress: { value: number };
    uVisibility: { value: number };
    uTime: { value: number };
    uPixelRatio: { value: number };
  } | null = null;
  let clickSparkUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
  } | null = null;

  // Dynamic meshes
  interface OrnamentItem {
    mesh: THREE.Mesh;
    material: THREE.MeshPhysicalMaterial;
    appearAt: number;
    phase: number;
    baseEmissive: number;
  }
  interface GiftBoxItem {
    group: THREE.Group;
    reflection: THREE.Mesh;
    bodyMat: THREE.MeshPhysicalMaterial;
    reflMat: THREE.MeshBasicMaterial;
    appearAt: number;
    phase: number;
    baseEmissive: number;
    baseHeight: number;
  }
  interface LanternItem {
    group: THREE.Group;
    bodyMat: THREE.MeshStandardMaterial;
    coreMat: THREE.MeshBasicMaterial;
    rimMat: THREE.MeshStandardMaterial;
    initialY: number;
    speed: number;
    radius: number;
    baseAngle: number;
    orbitSpeed: number;
    phase: number;
  }
  interface ShootingStarItem {
    mesh: THREE.Mesh;
    uniforms: {
      uOpacity: { value: number };
      uTime: { value: number };
    };
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    dir: THREE.Vector3;
    nextStartTime: number;
    flightDuration: number;
    isFlying: boolean;
  }

  let ornaments: OrnamentItem[] = [];
  let giftBoxes: GiftBoxItem[] = [];
  let lanterns: LanternItem[] = [];
  let shootingStars: ShootingStarItem[] = [];
  let sleighGroup: THREE.Group | null = null;
  let sleighCurve: THREE.CatmullRomCurve3 | null = null;
  let sleighTrailMesh: THREE.Mesh | null = null;
  let sleighSparkPts: THREE.Points | null = null;
  let clickSparkGeo: THREE.BufferGeometry | null = null;
  let clickSparkCursor = 0;

  let starGroup: THREE.Group | null = null;
  let starCoreMat: THREE.MeshStandardMaterial | null = null;
  let starHaloMesh: THREE.Mesh | null = null;
  let starLight: THREE.PointLight | null = null;
  let treeInnerLight: THREE.PointLight | null = null;

  // Pointer interaction state
  let boundCanvas: HTMLCanvasElement | null = null;
  let pointerDownHandler: ((e: PointerEvent) => void) | null = null;
  let pointerUpHandler: ((e: PointerEvent) => void) | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownId = -1;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const hitPlane = new THREE.Plane();
  const tmpCamDir = new THREE.Vector3();
  const tmpPlaneOrigin = new THREE.Vector3();
  const tmpHitPos = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpToCam = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  const tmpBasis = new THREE.Matrix4();
  const tmpSleighPos = new THREE.Vector3();
  const tmpSleighLook = new THREE.Vector3();

  // State
  let cameraMode: CameraMode = 'auto';
  let pixelRatio = 1;
  let currentAspect = 16 / 9;
  let targetAudio = 0;
  let smoothAudio = 0;
  let autoBurstTriggered = false;
  let burstAge = 99;
  let wishFlash = 0;
  let clickPulseAge = 99;
  let currentElapsed = 0;

  function applyResponsiveCamera(width: number, height: number): void {
    if (!camera || !controls) return;
    const aspect = width / Math.max(1, height);
    currentAspect = aspect;
    camera.aspect = aspect;

    const baseFov = 45;
    if (aspect < 0.8) {
      camera.fov = Math.min(68, baseFov + (0.8 - aspect) * 52);
      controls.target.set(0, 2.42, 0);
    } else {
      camera.fov = baseFov;
      controls.target.set(0, 2.52, 0);
    }
    camera.updateProjectionMatrix();
  }

  function buildNightSky(targetScene: THREE.Scene): void {
    const domeGeo = new THREE.SphereGeometry(58, 32, 24);
    skyUniforms = {
      uTime: { value: 0 },
      uHorizonColor: { value: new THREE.Color(HORIZON_HEX) },
    };
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec3 uHorizonColor;
        void main() {
          vec3 skyDir = normalize(vWorldPos);
          float h = clamp(skyDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 midCol = vec3(0.022, 0.045, 0.095);
          vec3 zenithCol = vec3(0.008, 0.014, 0.032);
          vec3 col = mix(uHorizonColor, midCol, smoothstep(0.45, 0.58, h));
          col = mix(col, zenithCol, smoothstep(0.58, 0.94, h));

          // Undulating aurora borealis curtains strictly above horizon (h > 0.55)
          float auroraMask = smoothstep(0.55, 0.70, h) * smoothstep(0.98, 0.74, h);
          float foldA = sin(skyDir.x * 5.2 + uTime * 0.22 + sin(skyDir.z * 3.8 - uTime * 0.14) * 1.35);
          float foldB = cos(skyDir.z * 6.4 - uTime * 0.18 + sin(skyDir.x * 4.4 + uTime * 0.11) * 1.15);
          float curtainA = exp(-pow(foldA * 1.9, 2.0));
          float curtainB = exp(-pow((foldA * 0.6 + foldB * 0.7) * 2.1, 2.0));
          float shimmer = 0.65 + 0.35 * sin(skyDir.y * 18.0 - uTime * 0.45 + skyDir.x * 6.0);
          float auroraBand = (curtainA * 0.68 + curtainB * 0.55) * shimmer * auroraMask;

          vec3 auroraEmerald = vec3(0.05, 0.40, 0.23);
          vec3 auroraCyan = vec3(0.06, 0.33, 0.45);
          vec3 auroraGold = vec3(0.52, 0.42, 0.14);
          float colorMix = 0.5 + 0.5 * sin(skyDir.x * 2.8 - skyDir.z * 2.2 + uTime * 0.17);
          vec3 auroraCol = mix(auroraEmerald, auroraCyan, colorMix);
          float goldGlint = pow(max(0.0, curtainA * curtainB), 2.2) * (0.5 + 0.5 * sin(uTime * 0.7 + skyDir.x * 8.0));
          auroraCol = mix(auroraCol, auroraGold, goldGlint * 0.38);

          col += auroraCol * auroraBand * 0.42;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    targetScene.add(new THREE.Mesh(domeGeo, domeMat));

    const positions = new Float32Array(SKY_STAR_COUNT * 3);
    const colors = new Float32Array(SKY_STAR_COUNT * 3);
    const sizes = new Float32Array(SKY_STAR_COUNT);
    const phases = new Float32Array(SKY_STAR_COUNT);

    const colCool = new THREE.Color('#c7dcff');
    const colWarm = new THREE.Color('#ffe5a8');
    const colCyan = new THREE.Color('#a5f3fc');

    for (let i = 0; i < SKY_STAR_COUNT; i++) {
      const u = hash(i, 11);
      const v = hash(i, 12);
      const theta = u * Math.PI * 2;
      const phi = Math.acos(clamp(v * 0.88 + 0.08, -1, 1));
      const radius = 32 + hash(i, 13) * 18;

      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi) + 1.5;
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

      const tintPick = hash(i, 14);
      const c = tintPick > 0.72 ? colWarm : tintPick > 0.4 ? colCyan : colCool;
      const bright = 0.42 + 0.58 * hash(i, 15);
      colors[i * 3] = c.r * bright;
      colors[i * 3 + 1] = c.g * bright;
      colors[i * 3 + 2] = c.b * bright;

      sizes[i] = 1.0 + Math.pow(hash(i, 16), 2.2) * 2.4;
      phases[i] = hash(i, 17) * Math.PI * 2;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    skyStarUniforms = {
      uTime: skyUniforms.uTime,
      uPixelRatio: { value: pixelRatio },
    };

    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      fog: false,
      uniforms: skyStarUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          float horizonMask = smoothstep(0.5, 4.5, position.y);
          vTwinkle = (0.50 + 0.50 * sin(uTime * 1.8 + aPhase)) * horizonMask;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (24.0 / max(1.0, -mvPosition.z)), 1.0, 5.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float alpha = smoothstep(0.5, 0.06, d) * vTwinkle * 0.8;
          if (alpha < 0.04) discard;
          gl_FragColor = vec4(vColor, alpha);
        }
      `,
    });

    targetScene.add(new THREE.Points(starGeo, starMat));
  }

  function buildTreeParticles(
    targetScene: THREE.Scene,
    outerNeedleCount: number,
    innerVolumeCount: number,
    isMobile: boolean,
  ): void {
    const posList: number[] = [];
    const colList: number[] = [];
    const sizeList: number[] = [];
    const progressList: number[] = [];
    const phaseList: number[] = [];
    const tipList: number[] = [];

    // Trunk core particles
    for (let i = 0; i < TRUNK_COUNT; i++) {
      const u = hash(i, 201);
      const y = 0.04 + u * 0.64;
      const r = (0.04 + 0.095 * (1 - u * 0.55)) * (0.65 + 0.35 * hash(i, 202));
      const ang = hash(i, 203) * Math.PI * 2;
      posList.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
      colList.push(0.42, 0.24, 0.11);
      sizeList.push(2.6 + hash(i, 204) * 1.8);
      progressList.push(u * 0.10);
      phaseList.push(hash(i, 205) * Math.PI * 2);
      tipList.push(0.05);
    }

    // 1. Inner organic volume layer (deep forest & pine greens replacing flat opaque cone)
    const volDeep = new THREE.Color('#032412');
    const volMid = new THREE.Color('#064420');
    const volPine = new THREE.Color('#0a5c2c');
    for (let i = 0; i < innerVolumeCount; i++) {
      const u = Math.pow(hash(i, 301), 0.72);
      const y = TREE_BASE_Y + 0.04 + u * (TREE_HEIGHT - 0.16);
      const maxR = treeRadiusAtNorm(u);
      const radialFrac = 0.15 + 0.63 * Math.pow(hash(i, 302), 0.55);
      const r = maxR * radialFrac;
      const ang = hash(i, 303) * Math.PI * 2;
      const yJitter = (hash(i, 304) - 0.5) * 0.12;

      posList.push(Math.cos(ang) * r, y + yJitter, Math.sin(ang) * r);

      const tonePick = hash(i, 305);
      const c = new THREE.Color().lerpColors(volDeep, tonePick > 0.55 ? volPine : volMid, radialFrac * 0.85);
      colList.push(c.r, c.g, c.b);
      sizeList.push(2.8 + hash(i, 306) * 2.4);
      progressList.push(clamp(u * 0.82, 0, 1));
      phaseList.push(hash(i, 307) * Math.PI * 2);
      tipList.push(0.08);
    }

    // 2. Outer organic drooping boughs + side twigs across 15 tiers
    const colPine = new THREE.Color('#0f8c3d');
    const colForest = new THREE.Color('#16a34a');
    const colEmerald = new THREE.Color('#22c55e');
    const colFreshMint = new THREE.Color('#6ee7b7');
    const colGoldA = new THREE.Color('#fde047');
    const colGoldB = new THREE.Color('#fbbf24');

    let seed = 2000;
    const approxPerTier = Math.floor(outerNeedleCount / TIERS);
    const minBranchPts = isMobile ? 13 : 22;
    for (let k = 0; k < TIERS; k++) {
      const tNorm = k / (TIERS - 1);
      const yBase = TREE_BASE_Y + tNorm * (TREE_HEIGHT - 0.24);
      const maxBranchLen = treeRadiusAtNorm(tNorm) * (0.98 + 0.08 * hash(k, 31));
      const branchesInTier = Math.max(5, Math.round(15 - tNorm * 9));
      const droop = 0.34 * (1 - tNorm * 0.62);
      const upwardLift = 0.16 * (1 - tNorm * 0.45);
      const ptsPerBranch = Math.max(minBranchPts, Math.round(approxPerTier / branchesInTier));

      for (let b = 0; b < branchesInTier; b++) {
        const baseAngle =
          (b / branchesInTier) * Math.PI * 2 +
          k * 2.39996 +
          (hash(k * 31 + b, 41) - 0.5) * 0.34;
        const branchLen = maxBranchLen * (0.84 + 0.28 * hash(k * 19 + b, 42));
        const ca = Math.cos(baseAngle);
        const sa = Math.sin(baseAngle);

        for (let p = 0; p < ptsPerBranch; p++) {
          seed++;
          const s = Math.pow(hash(seed, 51), 0.72);
          const radialSpan = branchLen * s;

          // Side twigs & parabolic branch droop
          const isTwig = p % 4 === 0 && s > 0.22;
          const twigSide = isTwig ? (hash(seed, 58) > 0.5 ? 1 : -1) * (0.14 + 0.14 * hash(seed, 59)) : 0;
          const spreadSide = (hash(seed, 52) - 0.5) * (0.24 * (1 - 0.35 * s) + 0.06) + twigSide;
          const spreadVert = (hash(seed, 53) - 0.58) * (0.17 * (1 - 0.3 * s) + 0.04);

          const px = ca * radialSpan - sa * spreadSide;
          const pz = sa * radialSpan + ca * spreadSide;
          const py = yBase + upwardLift * s - droop * s * s + spreadVert;

          posList.push(px, py, pz);

          const tipWeight = clamp((s - 0.62) / 0.38, 0, 1);
          const greenMix = hash(seed, 54);
          const baseLeaf = greenMix > 0.55 ? colForest : colPine;
          const c = new THREE.Color().lerpColors(volMid, baseLeaf, 0.45 + 0.55 * s);

          const sparklePick = hash(seed, 55);
          if (sparklePick > 0.93) {
            // ~7% warm golden light sparkles nestled in foliage
            c.copy(sparklePick > 0.965 ? colGoldA : colGoldB);
          } else if (tipWeight > 0) {
            c.lerp(tipWeight > 0.68 ? colFreshMint : colEmerald, tipWeight * (0.55 + 0.4 * hash(seed, 56)));
          }

          colList.push(c.r, c.g, c.b);

          const isWarmSparkle = sparklePick > 0.93;
          const baseSize = isWarmSparkle
            ? 2.2 + hash(seed, 57) * 1.9
            : 1.8 + (1 - tNorm * 0.25) * 2.1 + tipWeight * 0.8;
          sizeList.push(baseSize * (0.82 + 0.4 * hash(seed, 60)));

          const growthOrd = clamp(tNorm * 0.78 + s * 0.22, 0, 1);
          progressList.push(growthOrd);
          phaseList.push(hash(seed, 61) * Math.PI * 2);
          tipList.push(isWarmSparkle ? 1.0 : tipWeight * 0.75);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posList, 3));
    geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colList, 3));
    geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizeList, 1));
    geo.setAttribute('aProgress', new THREE.Float32BufferAttribute(progressList, 1));
    geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phaseList, 1));
    geo.setAttribute('aTip', new THREE.Float32BufferAttribute(tipList, 1));

    needleUniforms = {
      uTime: { value: 0 },
      uGrowth: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      blending: THREE.NormalBlending,
      uniforms: needleUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aProgress;
        attribute float aPhase;
        attribute float aTip;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float reveal = smoothstep(aProgress - 0.08, aProgress + 0.05, uGrowth);
          float frontier = exp(-pow((uGrowth - aProgress) * 14.0, 2.0)) * step(0.005, uGrowth) * (1.0 - smoothstep(0.95, 1.0, uGrowth));
          vec3 pos = position;
          float sway = sin(uTime * 1.35 + aPhase + pos.y * 0.9) * (0.014 + aTip * 0.018);
          pos.x += sway;
          pos.z += cos(uTime * 1.15 + aPhase) * 0.012 * (0.4 + aTip);
          pos.y += (1.0 - reveal) * -0.18;

          // Directional lighting across branches (outer/top lit, inner deeper pine)
          vec3 radialDir = normalize(vec3(pos.x, 0.35, pos.z) + vec3(0.0001));
          float dirShade = 0.72 + 0.38 * max(0.0, dot(radialDir, normalize(vec3(0.55, 0.68, 0.52))));
          float twinkle = 0.88 + 0.12 * sin(uTime * 2.8 + aPhase);
          float sparkBoost = step(0.95, aTip) * 0.25 * twinkle;
          vColor = mix(aColor * dirShade, vec3(0.56, 0.96, 0.55), frontier * 0.38) * (0.88 + 0.16 * aTip + sparkBoost + uAudio * 0.18);
          vAlpha = reveal * (0.86 + 0.14 * twinkle);

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          float sizeBoost = 1.0 + frontier * 0.4 + uAudio * 0.14 * aTip;
          gl_PointSize = clamp(aSize * reveal * sizeBoost * uPixelRatio * (10.5 / max(1.6, -mvPosition.z)), 1.8, 8.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float radial = smoothstep(0.5, 0.08, d);
          if (radial * vAlpha < 0.22) discard;
          float core = smoothstep(0.24, 0.0, d);
          vec3 col = vColor * (0.90 + core * 0.22);
          gl_FragColor = vec4(col, radial * vAlpha);
        }
      `,
    });

    targetScene.add(new THREE.Points(geo, mat));

    // Soft blurred reflection of the tree's light particles beneath the satin obsidian floor (y < 0)
    reflectionUniforms = {
      uTime: needleUniforms.uTime,
      uGrowth: needleUniforms.uGrowth,
      uPixelRatio: needleUniforms.uPixelRatio,
      uAudio: needleUniforms.uAudio,
    };

    const reflPos = new Float32Array(posList.length);
    const reflCol = new Float32Array(colList.length);
    for (let i = 0; i < posList.length; i += 3) {
      reflPos[i] = posList[i];
      reflPos[i + 1] = -posList[i + 1] * 0.46 - 0.02;
      reflPos[i + 2] = posList[i + 2];
      reflCol[i] = colList[i] * 0.65;
      reflCol[i + 1] = colList[i + 1] * 0.72;
      reflCol[i + 2] = colList[i + 2] * 0.72;
    }
    const reflGeo = new THREE.BufferGeometry();
    reflGeo.setAttribute('position', new THREE.BufferAttribute(reflPos, 3));
    reflGeo.setAttribute('aColor', new THREE.BufferAttribute(reflCol, 3));
    reflGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizeList, 1));
    reflGeo.setAttribute('aProgress', new THREE.Float32BufferAttribute(progressList, 1));

    const reflMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: reflectionUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aProgress;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float reveal = smoothstep(aProgress - 0.08, aProgress + 0.05, uGrowth);
          float depthFade = smoothstep(-1.2, -0.55, position.y);
          vColor = aColor * (0.85 + uAudio * 0.20);
          vAlpha = reveal * exp(position.y * 2.4) * 0.11 * depthFade;
          vec3 p = position;
          p.x += sin(uTime * 1.6 + p.z * 2.5) * 0.018;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(aSize * 1.15 * reveal * uPixelRatio * (9.5 / max(1.6, -mvPosition.z)), 2.0, 8.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float radial = smoothstep(0.5, 0.02, d);
          gl_FragColor = vec4(vColor, radial * radial * vAlpha);
        }
      `,
    });
    targetScene.add(new THREE.Points(reflGeo, reflMat));
  }

  function buildAscendingSpirals(targetScene: THREE.Scene): void {
    // 1. Fluid golden ribbon thread hugging the tree's spiral silhouette
    const curvePts: THREE.Vector3[] = [];
    const steps = 150;
    const turns = 4.8;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const y = TREE_BASE_Y + 0.06 + f * (TREE_HEIGHT - 0.18);
      const r = treeRadiusAtNorm(f) * 1.045;
      const theta = f * turns * Math.PI * 2;
      curvePts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }

    const curve = new THREE.CatmullRomCurve3(curvePts);
    const tubeGeo = new THREE.TubeGeometry(curve, 220, 0.012, 8, false);
    ribbonUniforms = {
      uTime: { value: 0 },
      uGrowth: { value: 0 },
      uAudio: { value: 0 },
      uWishFlash: { value: 0 },
    };

    const ribbonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: ribbonUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uAudio;
        uniform float uWishFlash;
        void main() {
          float reveal = smoothstep(vUv.x - 0.06, vUv.x + 0.02, clamp(uGrowth * 1.1 - 0.04, 0.0, 1.05));
          if (reveal <= 0.01) discard;
          float pulse = 0.5 + 0.5 * sin(vUv.x * 22.0 - uTime * 3.0);
          float shimmer = pow(0.5 + 0.5 * sin(vUv.x * 8.0 - uTime * 1.6), 3.0);
          vec3 warmGold = vec3(0.95, 0.72, 0.22);
          vec3 lightGold = vec3(1.0, 0.92, 0.62);
          vec3 col = mix(warmGold, lightGold, pulse * 0.45 + shimmer * 0.45);
          float intensity = 0.78 + pulse * 0.18 + shimmer * 0.28 + uAudio * 0.22 + uWishFlash * 0.25;
          gl_FragColor = vec4(col * intensity, reveal * 0.85);
        }
      `,
    });
    targetScene.add(new THREE.Mesh(tubeGeo, ribbonMat));

    // 2. 1,200 fine warm garland lights in double spiral with gentle staggered twinkle
    const tSeeds = new Float32Array(SPIRAL_COUNT);
    const strandIds = new Float32Array(SPIRAL_COUNT);
    const radialOffsets = new Float32Array(SPIRAL_COUNT);
    const sizes = new Float32Array(SPIRAL_COUNT);
    const phases = new Float32Array(SPIRAL_COUNT);
    const positions = new Float32Array(SPIRAL_COUNT * 3);

    for (let i = 0; i < SPIRAL_COUNT; i++) {
      tSeeds[i] = i / SPIRAL_COUNT;
      strandIds[i] = i % 2 === 0 ? 0.0 : Math.PI;
      radialOffsets[i] = (hash(i, 301) - 0.5) * 0.075;
      sizes[i] = 1.6 + hash(i, 302) * 2.5;
      phases[i] = hash(i, 303) * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(tSeeds, 1));
    geo.setAttribute('aStrand', new THREE.BufferAttribute(strandIds, 1));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(radialOffsets, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    spiralUniforms = {
      uTime: { value: 0 },
      uGrowth: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: spiralUniforms,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aStrand;
        attribute float aOffset;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float u = fract(aSeed + uTime * 0.045);
          float y = ${TREE_BASE_Y.toFixed(2)} + u * ${(TREE_HEIGHT - 0.12).toFixed(2)};
          float baseR = 0.08 + 1.66 * pow(1.0 - u, 0.86);
          float r = baseR * 1.05 + aOffset;
          float theta = u * 30.159 + aStrand - uTime * 0.28;
          vec3 pos = vec3(cos(theta) * r, y, sin(theta) * r);

          float reveal = smoothstep(u - 0.1, u + 0.05, clamp(uGrowth * 1.15 - 0.08, 0.0, 1.05));
          float edgeFade = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.90, u);
          float twinkle = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * 4.4 + aPhase), 2.0);

          // Controlled HDR peak ~1.05..1.25 for warm bloom without blowing out colors
          vColor = mix(vec3(0.95, 0.68, 0.18), vec3(1.0, 0.94, 0.68), twinkle) * (0.85 + twinkle * 0.36 + uAudio * 0.16);
          vAlpha = reveal * edgeFade * (0.42 + 0.42 * twinkle);

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(aSize * (0.85 + twinkle * 0.35 + uAudio * 0.22) * uPixelRatio * (8.5 / max(1.6, -mvPosition.z)), 1.5, 7.8);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.06, d);
          float hot = smoothstep(0.20, 0.0, d);
          gl_FragColor = vec4(vColor + vec3(0.18) * hot, glow * vAlpha);
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    targetScene.add(pts);
  }

  function buildOrnaments(targetScene: THREE.Scene): void {
    ornaments = [];
    const sphereGeo = new THREE.SphereGeometry(1, 28, 22);
    const capGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.25, 14);
    const capMat = new THREE.MeshStandardMaterial({
      color: '#f5c542',
      metalness: 0.92,
      roughness: 0.14,
      envMap: envMapTexture,
      envMapIntensity: 1.5,
    });

    const palette = [
      { color: '#dc2626', emissive: '#6e0d1c', metalness: 0.88, baseEmissive: 0.28 }, // Ruby red
      { color: '#1d4ed8', emissive: '#0c2461', metalness: 0.88, baseEmissive: 0.28 }, // Sapphire blue
      { color: '#f59e0b', emissive: '#78350f', metalness: 0.88, baseEmissive: 0.28 }, // Champagne gold
      { color: '#f8fafc', emissive: '#94a3b8', metalness: 0.62, baseEmissive: 0.22 }, // Crystal pearl
    ];

    for (let i = 0; i < ORNAMENT_COUNT; i++) {
      const frac = i / (ORNAMENT_COUNT - 1);
      const u = 0.08 + frac * 0.82;
      const y = TREE_BASE_Y + 0.14 + u * (TREE_HEIGHT - 0.42);
      const r = treeRadiusAtNorm(u) * (0.95 + 0.08 * hash(i, 401));
      const ang = i * 2.399963 + 0.45;
      const radius = 0.115 - frac * 0.036;

      const swatch = palette[i % palette.length];
      const mat = new THREE.MeshPhysicalMaterial({
        color: swatch.color,
        emissive: swatch.emissive,
        emissiveIntensity: swatch.baseEmissive,
        metalness: swatch.metalness,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMap: envMapTexture,
        envMapIntensity: 1.85,
      });

      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      mesh.scale.setScalar(0.0001);

      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.98;
      mesh.add(cap);

      targetScene.add(mesh);
      ornaments.push({
        mesh,
        material: mat,
        appearAt: 0.2 + u * 1.35,
        phase: hash(i, 402) * Math.PI * 2,
        baseEmissive: swatch.baseEmissive,
      });
      mesh.userData.targetRadius = radius * 1.12;
    }
  }

  function buildVolumetricStar(targetScene: THREE.Scene): void {
    starGroup = new THREE.Group();
    starGroup.position.set(0, STAR_Y, 0);

    const starGeo = createStarGeometry(0.30, 0.12, 0.095, 5);
    starCoreMat = new THREE.MeshStandardMaterial({
      color: '#fff6cc',
      emissive: '#fbbf24',
      emissiveIntensity: 1.25,
      metalness: 0.85,
      roughness: 0.12,
      envMap: envMapTexture,
      envMapIntensity: 1.6,
    });
    const mainStar = new THREE.Mesh(starGeo, starCoreMat);
    starGroup.add(mainStar);

    const crossStar = new THREE.Mesh(starGeo, starCoreMat);
    crossStar.rotation.y = Math.PI / 2;
    crossStar.scale.setScalar(0.84);
    starGroup.add(crossStar);

    const haloGeo = new THREE.PlaneGeometry(1.5, 1.5);
    starHaloUniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0.48 },
    };
    const starHaloShaderMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: starHaloUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uIntensity;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          if (r >= 1.0) discard;
          float edgeMask = smoothstep(1.0, 0.36, r);
          float core = exp(-r * r * 14.0) * 0.72;
          float softGlow = exp(-r * r * 4.0) * 0.36;
          float ang = atan(p.y, p.x) + uTime * 0.16;
          float rayA = pow(abs(cos(ang * 2.0)), 18.0);
          float rayB = pow(abs(cos((ang + 0.785398) * 2.0)), 26.0) * 0.65;
          float rayFalloff = exp(-r * 3.2) * smoothstep(0.98, 0.10, r);
          float rays = (rayA + rayB) * rayFalloff * 0.64;
          float alpha = clamp((core + softGlow + rays) * edgeMask * uIntensity, 0.0, 1.0);
          if (alpha <= 0.002) discard;
          vec3 outerCol = vec3(1.0, 0.78, 0.28);
          vec3 innerCol = vec3(1.0, 0.97, 0.84);
          vec3 col = mix(outerCol, innerCol, clamp(core * 1.35 + rays * 0.45, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    starHaloMesh = new THREE.Mesh(haloGeo, starHaloShaderMat);
    starGroup.add(starHaloMesh);

    starGroup.scale.setScalar(0.001);
    targetScene.add(starGroup);
  }

  function buildWishShockwave(targetScene: THREE.Scene): void {
    const dirs = new Float32Array(WISH_BURST_COUNT * 3);
    const speeds = new Float32Array(WISH_BURST_COUNT);
    const phases = new Float32Array(WISH_BURST_COUNT);
    const modes = new Float32Array(WISH_BURST_COUNT);
    const sizes = new Float32Array(WISH_BURST_COUNT);
    const positions = new Float32Array(WISH_BURST_COUNT * 3);

    for (let i = 0; i < WISH_BURST_COUNT; i++) {
      const isAscending = i >= 410 ? 1.0 : 0.0;
      modes[i] = isAscending;
      const theta = hash(i, 501) * Math.PI * 2;
      const phi = Math.acos(clamp(2 * hash(i, 502) - 1, -1, 1));
      dirs[i * 3] = Math.sin(phi) * Math.cos(theta);
      dirs[i * 3 + 1] = Math.cos(phi);
      dirs[i * 3 + 2] = Math.sin(phi) * Math.sin(theta);

      speeds[i] = 0.65 + 0.85 * hash(i, 503);
      phases[i] = hash(i, 504) * Math.PI * 2;
      sizes[i] = 2.4 + hash(i, 505) * 3.4;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dirs, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aMode', new THREE.BufferAttribute(modes, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    wishUniforms = {
      uBurstAge: { value: 99 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: wishUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aDir;
        attribute float aSpeed;
        attribute float aPhase;
        attribute float aMode;
        attribute float aSize;
        uniform float uBurstAge;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float isBurstActive = step(0.0, uBurstAge) * (1.0 - step(3.6, uBurstAge));
          float t = max(0.0, uBurstAge);
          vec3 pos;
          if (aMode < 0.5) {
            float dist = t * (1.25 + aSpeed * 1.15);
            vec3 ringMix = normalize(vec3(aDir.x, aDir.y * 0.35, aDir.z));
            vec3 dir = mix(aDir, ringMix, 0.42);
            pos = vec3(0.0, ${STAR_Y.toFixed(2)}, 0.0) + dir * dist;
          } else {
            float climb = clamp(t * (0.34 + 0.16 * aSpeed), 0.0, 1.08);
            float y = ${TREE_BASE_Y.toFixed(2)} + climb * ${(TREE_HEIGHT + 0.22).toFixed(2)};
            float r = (0.1 + 1.85 * pow(max(0.0, 1.0 - climb), 0.84)) * (0.92 + 0.16 * sin(aPhase));
            float ang = aPhase + climb * 12.566 + t * 2.2;
            pos = vec3(cos(ang) * r, y, sin(ang) * r);
          }

          float fade = exp(-t * 0.82) * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(2.6, 3.5, t));
          float shimmer = 0.72 + 0.28 * sin(t * 9.0 + aPhase);
          vAlpha = isBurstActive * fade * shimmer * (0.72 + uAudio * 0.24);
          vColor = mix(vec3(1.0, 0.76, 0.22), vec3(1.0, 0.96, 0.76), shimmer) * 0.78;

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(aSize * (0.72 + fade * 0.55) * uPixelRatio * (11.5 / max(1.5, -mvPosition.z)), 1.5, 14.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    targetScene.add(pts);
  }

  function buildFloorAndSnow(targetScene: THREE.Scene, snowCount: number): void {
    // Wide satin ice/obsidian disc dissolving seamlessly into FogExp2 horizon
    const floorGeo = new THREE.CircleGeometry(65, 72);
    floorUniforms = {
      uCenterColor: { value: new THREE.Color('#040914') },
      uHorizonColor: { value: new THREE.Color(HORIZON_HEX) },
      uFogDensity: { value: HORIZON_FOG_DENSITY },
      uMaxRadius: { value: 65.0 },
    };
    const floorMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: floorUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        uniform vec3 uCenterColor;
        uniform vec3 uHorizonColor;
        uniform float uFogDensity;
        uniform float uMaxRadius;
        void main() {
          float dist = length(vWorldPos.xz);
          float fogFactor = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
          vec3 col = mix(uCenterColor, uHorizonColor, fogFactor);
          float edgeFade = smoothstep(uMaxRadius, uMaxRadius * 0.62, dist);
          float alpha = mix(0.82, 0.98, fogFactor) * edgeFade;
          if (alpha <= 0.002) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    targetScene.add(floor);

    // Diffuse gold/emerald base light spill, snow micro-crystals, and expanding golden waves
    const glowPlaneGeo = new THREE.PlaneGeometry(9.6, 9.6);
    floorGlowUniforms = {
      uTime: { value: 0 },
      uGrowth: { value: 0 },
      uAudio: { value: 0 },
      uWishFlash: { value: 0 },
      uClickAge: { value: 99 },
    };
    const glowPlaneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: floorGlowUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uAudio;
        uniform float uWishFlash;
        uniform float uClickAge;
        void main() {
          float r = length(vUv) * 4.8;
          float coreHalo = exp(-r * r * 0.68) * 0.24;
          float midHalo = exp(-r * r * 0.24) * 0.12;
          float softRing = exp(-pow((r - 1.6) * 4.2, 2.0)) * 0.08;

          // Periodic expanding concentric golden light wave (~3.5s cycle), reinforced by uWishFlash
          float waveCycle = fract(uTime / 3.5);
          float waveRadius = waveCycle * 4.4;
          float waveEnv = smoothstep(0.0, 0.14, waveCycle) * (1.0 - smoothstep(0.55, 1.0, waveCycle));
          float ringWave = exp(-pow((r - waveRadius) * 4.4, 2.0)) * waveEnv * (0.14 + uWishFlash * 0.28 + uAudio * 0.10);

          // Interactive tap/click golden wave
          float clickWindow = step(0.0, uClickAge) * (1.0 - step(2.6, uClickAge));
          float clickRadius = max(0.0, uClickAge) * 2.35;
          float clickWave = exp(-pow((r - clickRadius) * 4.0, 2.0)) * exp(-max(0.0, uClickAge) * 1.35) * clickWindow * 0.34;

          // Micro-crystalline snow glints across floor
          vec2 gridCell = floor(vUv * 124.0);
          vec2 cellLocal = fract(vUv * 124.0) - 0.5;
          float hA = fract(sin(dot(gridCell, vec2(127.1, 311.7))) * 43758.5453);
          float hB = fract(sin(dot(gridCell, vec2(269.5, 183.3))) * 43758.5453);
          float speckMask = step(0.83, hA);
          float glintTwinkle = pow(0.5 + 0.5 * sin(uTime * (2.2 + hB * 3.2) + hA * 44.0), 5.0);
          float crystal = speckMask * glintTwinkle * smoothstep(0.38, 0.04, length(cellLocal)) * exp(-r * 0.34) * 0.34;

          vec3 emerald = vec3(0.06, 0.52, 0.28);
          vec3 gold = vec3(0.98, 0.76, 0.28);
          vec3 iceSpark = vec3(0.86, 0.94, 1.0);
          float pulse = 0.88 + 0.12 * sin(uTime * 2.0) + uAudio * 0.22 + uWishFlash * 0.35;
          vec3 col = emerald * (coreHalo * 0.85 + midHalo)
            + gold * (coreHalo * 0.55 + softRing + ringWave * 1.45 + clickWave * 1.55)
            + mix(iceSpark, gold, hB) * crystal;

          float edgeFade = smoothstep(4.75, 2.85, r);
          float totalIntensity = coreHalo + midHalo + softRing + ringWave + clickWave + crystal;
          float alpha = clamp(totalIntensity * edgeFade * clamp(uGrowth * 1.4, 0.25, 1.0), 0.0, 0.56);
          gl_FragColor = vec4(col * pulse, alpha);
        }
      `,
    });
    const glowPlane = new THREE.Mesh(glowPlaneGeo, glowPlaneMat);
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.y = 0.006;
    targetScene.add(glowPlane);

    // Delicate 3D snowflakes with sinusoidal drift
    const positions = new Float32Array(snowCount * 3);
    const seeds = new Float32Array(snowCount * 3);
    const sizes = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      positions[i * 3] = (hash(i, 601) - 0.5) * 16.0;
      positions[i * 3 + 1] = hash(i, 602) * 9.0;
      positions[i * 3 + 2] = (hash(i, 603) - 0.5) * 16.0;

      seeds[i * 3] = 0.26 + hash(i, 604) * 0.34;
      seeds[i * 3 + 1] = hash(i, 605) * Math.PI * 2;
      seeds[i * 3 + 2] = 0.12 + hash(i, 606) * 0.24;

      sizes[i] = 1.6 + Math.pow(hash(i, 607), 1.6) * 2.8;
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    snowUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const snowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: snowUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying float vAlpha;
        void main() {
          float yRange = 9.0;
          float y = mod(position.y - uTime * aSeed.x, yRange);
          float x = position.x + sin(uTime * 0.85 + aSeed.y) * aSeed.z;
          float z = position.z + cos(uTime * 0.72 + aSeed.y * 1.3) * aSeed.z;
          vec3 pos = vec3(x, y, z);

          float floorFade = smoothstep(0.05, 0.8, y);
          float topFade = smoothstep(yRange, yRange - 1.1, y);
          vAlpha = floorFade * topFade * (0.40 + 0.22 * sin(uTime * 1.5 + aSeed.y)) * (1.0 + uAudio * 0.14);

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (8.0 / max(1.6, -mvPosition.z)), 1.4, 7.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float soft = smoothstep(0.5, 0.08, d);
          gl_FragColor = vec4(vec3(0.84, 0.92, 1.0), soft * vAlpha * 0.65);
        }
      `,
    });

    const snowPts = new THREE.Points(snowGeo, snowMat);
    snowPts.frustumCulled = false;
    targetScene.add(snowPts);
  }

  function buildGiftBoxes(targetScene: THREE.Scene): void {
    giftBoxes = [];

    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const lidGeo = new THREE.BoxGeometry(1.07, 0.19, 1.07);
    const ribbonXGeo = new THREE.BoxGeometry(1.09, 1.04, 0.14);
    const ribbonZGeo = new THREE.BoxGeometry(0.14, 1.04, 1.09);
    const bowLoopGeo = new THREE.TorusGeometry(0.13, 0.036, 10, 20);
    const bowKnotGeo = new THREE.SphereGeometry(0.055, 10, 8);

    const goldRibbonMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#92400e',
      emissiveIntensity: 0.34,
      metalness: 0.92,
      roughness: 0.16,
      envMap: envMapTexture,
      envMapIntensity: 1.65,
    });

    const giftSpecs: readonly {
      color: string;
      emissive: string;
      angle: number;
      radius: number;
      w: number;
      h: number;
      d: number;
      rotY: number;
    }[] = [
      { color: '#dc2626', emissive: '#6e0d1c', angle: 0.25, radius: 1.56, w: 0.44, h: 0.36, d: 0.44, rotY: 0.42 }, // Ruby red
      { color: '#1d4ed8', emissive: '#0c2461', angle: 1.32, radius: 1.72, w: 0.50, h: 0.42, d: 0.46, rotY: -0.35 }, // Sapphire blue
      { color: '#f59e0b', emissive: '#78350f', angle: 2.38, radius: 1.52, w: 0.38, h: 0.32, d: 0.38, rotY: 0.78 }, // Gold
      { color: '#10b981', emissive: '#064e3b', angle: 3.42, radius: 1.78, w: 0.48, h: 0.38, d: 0.44, rotY: -0.62 }, // Emerald
      { color: '#881337', emissive: '#4c0519', angle: 4.52, radius: 1.58, w: 0.42, h: 0.46, d: 0.42, rotY: 0.18 }, // Burgundy
      { color: '#e11d48', emissive: '#580a22', angle: 5.56, radius: 1.70, w: 0.40, h: 0.30, d: 0.48, rotY: -0.25 }, // Warm crimson-ruby
    ];

    for (let i = 0; i < GIFT_COUNT; i++) {
      const spec = giftSpecs[i % giftSpecs.length];
      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: spec.color,
        emissive: spec.emissive,
        emissiveIntensity: 0.26,
        metalness: 0.36,
        roughness: 0.22,
        clearcoat: 0.85,
        clearcoatRoughness: 0.10,
        envMap: envMapTexture,
        envMapIntensity: 1.65,
      });

      const group = new THREE.Group();
      const px = Math.cos(spec.angle) * spec.radius;
      const pz = Math.sin(spec.angle) * spec.radius;
      group.position.set(px, 0, pz);
      group.rotation.y = spec.rotY;

      const inner = new THREE.Group();
      inner.scale.set(spec.w, spec.h, spec.d);
      inner.position.y = spec.h * 0.5;

      const bodyMesh = new THREE.Mesh(unitBoxGeo, bodyMat);
      inner.add(bodyMesh);

      const lidMesh = new THREE.Mesh(lidGeo, bodyMat);
      lidMesh.position.y = 0.45;
      inner.add(lidMesh);

      const ribX = new THREE.Mesh(ribbonXGeo, goldRibbonMat);
      inner.add(ribX);

      const ribZ = new THREE.Mesh(ribbonZGeo, goldRibbonMat);
      inner.add(ribZ);

      const bowGroup = new THREE.Group();
      bowGroup.position.y = 0.56;
      const loopA = new THREE.Mesh(bowLoopGeo, goldRibbonMat);
      loopA.rotation.set(0.35, 0.35, 0.2);
      loopA.position.x = -0.09;
      bowGroup.add(loopA);

      const loopB = new THREE.Mesh(bowLoopGeo, goldRibbonMat);
      loopB.rotation.set(-0.35, -0.35, -0.2);
      loopB.position.x = 0.09;
      bowGroup.add(loopB);

      const knot = new THREE.Mesh(bowKnotGeo, goldRibbonMat);
      bowGroup.add(knot);
      inner.add(bowGroup);

      group.add(inner);
      group.scale.setScalar(0.0001);
      targetScene.add(group);

      // Faint inverted floor reflection beneath y = 0
      const reflMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const reflMesh = new THREE.Mesh(unitBoxGeo, reflMat);
      reflMesh.position.set(px, -spec.h * 0.22, pz);
      reflMesh.rotation.y = spec.rotY;
      reflMesh.scale.set(spec.w * 0.96, spec.h * 0.44, spec.d * 0.96);
      reflMesh.renderOrder = -1;
      targetScene.add(reflMesh);

      giftBoxes.push({
        group,
        reflection: reflMesh,
        bodyMat,
        reflMat,
        appearAt: 0.24 + i * 0.14,
        phase: hash(i, 711) * Math.PI * 2,
        baseEmissive: 0.26,
        baseHeight: spec.h,
      });
    }
  }

  function buildFloatingLanterns(targetScene: THREE.Scene): void {
    lanterns = [];
    const bodyGeo = new THREE.CylinderGeometry(0.082, 0.064, 0.20, 14, 1, true);
    const rimGeo = new THREE.TorusGeometry(0.078, 0.007, 6, 16);
    const baseRimGeo = new THREE.TorusGeometry(0.064, 0.006, 6, 16);
    const coreGeo = new THREE.SphereGeometry(0.038, 10, 8);

    for (let i = 0; i < LANTERN_COUNT; i++) {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#f59e0b',
        emissiveIntensity: 0.85,
        roughness: 0.28,
        metalness: 0.12,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const coreMat = new THREE.MeshBasicMaterial({
        color: '#fff6d6',
        transparent: true,
        opacity: 0.92,
      });

      const rimMat = new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#78350f',
        emissiveIntensity: 0.35,
        metalness: 0.85,
        roughness: 0.2,
        transparent: true,
        opacity: 0.8,
      });

      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      group.add(body);

      const topRim = new THREE.Mesh(rimGeo, rimMat);
      topRim.rotation.x = Math.PI / 2;
      topRim.position.y = 0.098;
      group.add(topRim);

      const botRim = new THREE.Mesh(baseRimGeo, rimMat);
      botRim.rotation.x = Math.PI / 2;
      botRim.position.y = -0.098;
      group.add(botRim);

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = -0.015;
      group.add(core);

      targetScene.add(group);

      lanterns.push({
        group,
        bodyMat,
        coreMat,
        rimMat,
        initialY: hash(i, 801) * 7.1,
        speed: 0.22 + hash(i, 802) * 0.18,
        radius: 2.15 + hash(i, 803) * 2.15,
        baseAngle: (i / LANTERN_COUNT) * Math.PI * 2 + hash(i, 804) * 0.4,
        orbitSpeed: (hash(i, 805) > 0.5 ? 1 : -1) * (0.045 + hash(i, 806) * 0.045),
        phase: hash(i, 807) * Math.PI * 2,
      });
    }
  }

  function buildSkyEvents(targetScene: THREE.Scene): void {
    // 1. Pool of 3 fast shooting stars in the upper night sky
    shootingStars = [];
    const streakGeo = new THREE.PlaneGeometry(3.2, 0.085);

    for (let i = 0; i < SHOOTING_STAR_COUNT; i++) {
      const uniforms = {
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      };
      const streakMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uOpacity;
          void main() {
            if (uOpacity <= 0.005) discard;
            float along = smoothstep(0.0, 0.92, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
            float across = exp(-pow((vUv.y - 0.5) * 4.4, 2.0));
            float head = smoothstep(0.78, 0.95, vUv.x) * exp(-pow((vUv.y - 0.5) * 2.8, 2.0));
            vec3 tailCol = vec3(0.65, 0.90, 1.0);
            vec3 headCol = vec3(1.0, 0.96, 0.80);
            vec3 col = mix(tailCol, headCol, smoothstep(0.35, 0.95, vUv.x));
            float alpha = clamp((along * across * 0.85 + head * 0.65) * uOpacity, 0.0, 1.0);
            if (alpha <= 0.004) discard;
            gl_FragColor = vec4(col * 1.25, alpha);
          }
        `,
      });

      const mesh = new THREE.Mesh(streakGeo, streakMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      targetScene.add(mesh);

      shootingStars.push({
        mesh,
        uniforms,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        dir: new THREE.Vector3(1, -0.3, 0),
        nextStartTime: 2.6 + i * 3.4,
        flightDuration: 0.72,
        isFlying: false,
      });
    }

    // 2. Stylized luminous sleigh with bright curved golden trail (z ~ -24..-30, y ~ 6..9)
    const arcPts: THREE.Vector3[] = [];
    const arcSamples = 28;
    for (let i = 0; i <= arcSamples; i++) {
      const f = i / arcSamples;
      const x = -28 + f * 56;
      const y = 6.3 + Math.sin(f * Math.PI) * 2.5;
      const z = -29 + Math.sin(f * Math.PI) * 4.5;
      arcPts.push(new THREE.Vector3(x, y, z));
    }
    sleighCurve = new THREE.CatmullRomCurve3(arcPts);

    const trailGeo = new THREE.TubeGeometry(sleighCurve, 130, 0.085, 6, false);
    sleighTrailUniforms = {
      uHeadProgress: { value: -0.2 },
      uVisibility: { value: 0 },
      uTime: { value: 0 },
    };
    const trailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: sleighTrailUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uHeadProgress;
        uniform float uVisibility;
        uniform float uTime;
        void main() {
          if (uVisibility <= 0.005) discard;
          float distBehind = uHeadProgress - vUv.x;
          if (distBehind < 0.0 || distBehind > 0.28) discard;
          float tailFade = smoothstep(0.28, 0.02, distBehind);
          float headGlow = exp(-distBehind * 38.0);
          float shimmer = 0.76 + 0.24 * sin(vUv.x * 55.0 - uTime * 8.0);
          vec3 col = mix(vec3(0.95, 0.66, 0.16), vec3(1.0, 0.96, 0.72), headGlow * 0.75 + shimmer * 0.25);
          float alpha = clamp((tailFade * 0.78 + headGlow * 0.55) * shimmer * uVisibility, 0.0, 1.0);
          gl_FragColor = vec4(col * 1.18, alpha);
        }
      `,
    });
    sleighTrailMesh = new THREE.Mesh(trailGeo, trailMat);
    sleighTrailMesh.frustumCulled = false;
    sleighTrailMesh.visible = false;
    targetScene.add(sleighTrailMesh);

    // Trailing golden stardust sparks along the sleigh curve
    const sparkCount = 96;
    const sparkPos = new Float32Array(sparkCount * 3);
    const sparkSeed = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const f = i / (sparkCount - 1);
      const pt = sleighCurve.getPoint(f);
      sparkPos[i * 3] = pt.x;
      sparkPos[i * 3 + 1] = pt.y + (hash(i, 911) - 0.5) * 0.36;
      sparkPos[i * 3 + 2] = pt.z + (hash(i, 912) - 0.5) * 0.36;
      sparkSeed[i * 3] = f;
      sparkSeed[i * 3 + 1] = hash(i, 913) * Math.PI * 2;
      sparkSeed[i * 3 + 2] = 2.0 + hash(i, 914) * 3.0;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeed, 3));
    sleighSparkUniforms = {
      uHeadProgress: { value: -0.2 },
      uVisibility: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    };
    const sparkMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: sleighSparkUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uHeadProgress;
        uniform float uVisibility;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          float distBehind = uHeadProgress - aSeed.x;
          float inTrail = step(0.0, distBehind) * (1.0 - step(0.32, distBehind));
          float fade = smoothstep(0.32, 0.02, max(0.0, distBehind));
          float twinkle = 0.55 + 0.45 * sin(uTime * 7.0 + aSeed.y);
          vAlpha = inTrail * fade * twinkle * uVisibility;
          vec3 p = position;
          p.y += sin(uTime * 2.5 + aSeed.y) * 0.08 - max(0.0, distBehind) * 0.65;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(aSeed.z * uPixelRatio * (18.0 / max(2.0, -mvPosition.z)), 1.5, 6.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.45) * 1.15, glow * vAlpha);
        }
      `,
    });
    sleighSparkPts = new THREE.Points(sparkGeo, sparkMat);
    sleighSparkPts.frustumCulled = false;
    sleighSparkPts.visible = false;
    targetScene.add(sleighSparkPts);

    // Stylized luminous sleigh group (facing +Z local so lookAt aligns cleanly)
    sleighGroup = new THREE.Group();
    const sleighGoldMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      fog: false,
    });
    const sleighWarmMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      fog: false,
    });
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
      fog: false,
    });

    const hullGeo = new THREE.BoxGeometry(0.42, 0.22, 0.72);
    const hull = new THREE.Mesh(hullGeo, sleighWarmMat);
    hull.position.set(0, 0.14, 0);
    sleighGroup.add(hull);

    const runnerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -0.45),
      new THREE.Vector3(0, 0, 0.25),
      new THREE.Vector3(0, 0.16, 0.48),
    ]);
    const runnerGeo = new THREE.TubeGeometry(runnerCurve, 14, 0.025, 5, false);
    const runnerL = new THREE.Mesh(runnerGeo, sleighGoldMat);
    runnerL.position.x = -0.18;
    const runnerR = new THREE.Mesh(runnerGeo, sleighGoldMat);
    runnerR.position.x = 0.18;
    sleighGroup.add(runnerL, runnerR);

    // Stylized luminous reindeer team leading the sleigh
    const deerGeo = new THREE.SphereGeometry(0.085, 8, 6);
    const deerOffsets: readonly [number, number, number][] = [
      [-0.12, 0.18, 1.05],
      [0.12, 0.18, 1.05],
      [-0.12, 0.20, 1.55],
      [0.12, 0.20, 1.55],
    ];
    for (const [dx, dy, dz] of deerOffsets) {
      const deer = new THREE.Mesh(deerGeo, sleighGoldMat);
      deer.position.set(dx, dy, dz);
      sleighGroup.add(deer);
    }
    const leadNose = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), beaconMat);
    leadNose.position.set(0, 0.22, 1.88);
    sleighGroup.add(leadNose);

    sleighGroup.visible = false;
    targetScene.add(sleighGroup);
  }

  function buildClickSparks(targetScene: THREE.Scene): void {
    const pos = new Float32Array(CLICK_SPARK_POOL * 3);
    const vel = new Float32Array(CLICK_SPARK_POOL * 3);
    const target = new Float32Array(CLICK_SPARK_POOL * 3);
    const col = new Float32Array(CLICK_SPARK_POOL * 3);
    const birth = new Float32Array(CLICK_SPARK_POOL);
    const seed = new Float32Array(CLICK_SPARK_POOL);

    birth.fill(-999);

    clickSparkGeo = new THREE.BufferGeometry();
    clickSparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    clickSparkGeo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    clickSparkGeo.setAttribute('aTarget', new THREE.BufferAttribute(target, 3));
    clickSparkGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    clickSparkGeo.setAttribute('aBirth', new THREE.BufferAttribute(birth, 1));
    clickSparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    clickSparkUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: clickSparkUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aVel;
        attribute vec3 aTarget;
        attribute vec3 aColor;
        attribute float aBirth;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float age = uTime - aBirth;
          float life = 1.65;
          float alive = step(0.0, age) * (1.0 - step(life, age));
          float t = clamp(age / life, 0.0, 1.0);
          float ease = 1.0 - pow(1.0 - t, 2.4);

          vec3 burstPos = position + aVel * (age * (1.0 - 0.35 * t));
          vec3 p = mix(burstPos, aTarget, smoothstep(0.18, 0.98, ease));
          float swirlAng = age * 4.5 + aSeed * 6.2831;
          float swirlR = sin(t * 3.14159) * 0.16;
          p.x += cos(swirlAng) * swirlR;
          p.z += sin(swirlAng) * swirlR;
          p.y += sin(t * 3.14159) * 0.24;

          float twinkle = 0.7 + 0.3 * sin(uTime * 12.0 + aSeed * 25.0);
          vColor = aColor * (0.95 + 0.25 * twinkle);
          vAlpha = alive * smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.55, 1.0, t)) * twinkle;

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp((3.2 + aSeed * 2.8) * (1.0 - t * 0.45) * uPixelRatio * (11.0 / max(1.4, -mvPosition.z)), 1.5, 11.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.04, d);
          float core = smoothstep(0.20, 0.0, d);
          gl_FragColor = vec4(vColor + vec3(0.22) * core, glow * vAlpha);
        }
      `,
    });

    const pts = new THREE.Points(clickSparkGeo, mat);
    pts.frustumCulled = false;
    targetScene.add(pts);
  }

  function spawnClickSparks(origin: THREE.Vector3): void {
    if (!clickSparkGeo) return;
    const posAttr = clickSparkGeo.getAttribute('position') as THREE.BufferAttribute;
    const velAttr = clickSparkGeo.getAttribute('aVel') as THREE.BufferAttribute;
    const targetAttr = clickSparkGeo.getAttribute('aTarget') as THREE.BufferAttribute;
    const colAttr = clickSparkGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const birthAttr = clickSparkGeo.getAttribute('aBirth') as THREE.BufferAttribute;
    const seedAttr = clickSparkGeo.getAttribute('aSeed') as THREE.BufferAttribute;

    const goldA = new THREE.Color('#fde047');
    const goldB = new THREE.Color('#fbbf24');
    const emeraldA = new THREE.Color('#34d399');
    const emeraldB = new THREE.Color('#10b981');

    const baseAngle = Math.atan2(origin.z, origin.x);

    for (let i = 0; i < CLICK_SPARKS_PER_TAP; i++) {
      const idx = (clickSparkCursor + i) % CLICK_SPARK_POOL;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = 0.7 + Math.random() * 1.45;

      posAttr.setXYZ(
        idx,
        origin.x + (Math.random() - 0.5) * 0.14,
        origin.y + (Math.random() - 0.5) * 0.14,
        origin.z + (Math.random() - 0.5) * 0.14,
      );
      velAttr.setXYZ(
        idx,
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd * 0.75 + 0.45,
        Math.sin(phi) * Math.sin(theta) * spd,
      );

      const uTarget = clamp(0.10 + Math.random() * 0.85, 0.05, 0.95);
      const ty = TREE_BASE_Y + uTarget * (TREE_HEIGHT - 0.25);
      const tr = treeRadiusAtNorm(uTarget) * (0.75 + Math.random() * 0.35);
      const ta = baseAngle + (Math.random() - 0.5) * 1.6;
      targetAttr.setXYZ(idx, Math.cos(ta) * tr, ty, Math.sin(ta) * tr);

      const pick = Math.random();
      const c =
        pick < 0.35 ? goldA : pick < 0.65 ? goldB : pick < 0.85 ? emeraldA : emeraldB;
      colAttr.setXYZ(idx, c.r, c.g, c.b);
      birthAttr.setX(idx, currentElapsed);
      seedAttr.setX(idx, Math.random());
    }

    clickSparkCursor = (clickSparkCursor + CLICK_SPARKS_PER_TAP) % CLICK_SPARK_POOL;
    posAttr.needsUpdate = true;
    velAttr.needsUpdate = true;
    targetAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    birthAttr.needsUpdate = true;
    seedAttr.needsUpdate = true;
  }

  function setupPointerInteraction(canvas: HTMLCanvasElement): void {
    boundCanvas = canvas;
    pointerDownHandler = (e: PointerEvent): void => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      pointerDownId = e.pointerId;
    };
    pointerUpHandler = (e: PointerEvent): void => {
      if (e.pointerId !== pointerDownId) return;
      const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dist >= 8 || !camera) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, camera);
      camera.getWorldDirection(tmpCamDir).negate();
      hitPlane.setFromNormalAndCoplanarPoint(tmpCamDir, tmpPlaneOrigin.set(0, 2.2, 0));

      if (raycaster.ray.intersectPlane(hitPlane, tmpHitPos)) {
        tmpHitPos.x = clamp(tmpHitPos.x, -4.4, 4.4);
        tmpHitPos.y = clamp(tmpHitPos.y, 0.25, 5.2);
        tmpHitPos.z = clamp(tmpHitPos.z, -4.4, 4.4);
      } else {
        tmpHitPos.set(0, 2.2, 0);
      }

      spawnClickSparks(tmpHitPos);
      clickPulseAge = 0;
      ambientSynth.playSparkleNote((Math.random() * 8) | 0);
    };

    canvas.addEventListener('pointerdown', pointerDownHandler);
    canvas.addEventListener('pointerup', pointerUpHandler);
  }

  return {
    id: 'xmasTree3D',
    rendererType: 'webgl',

    init(canvas: HTMLCanvasElement, recipientName: string): void {
      void recipientName;
      const initW = Math.max(1, canvas.clientWidth || canvas.width || 800);
      const initH = Math.max(1, canvas.clientHeight || canvas.height || 600);
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.98;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(initW, initH, false);

      envMapTexture = createStudioEnvMap(renderer);

      scene = new THREE.Scene();
      scene.background = new THREE.Color(HORIZON_HEX);
      scene.fog = new THREE.FogExp2(HORIZON_HEX, HORIZON_FOG_DENSITY);

      camera = new THREE.PerspectiveCamera(45, initW / initH, 0.1, 120);
      camera.position.set(0, 2.85, 8.8);

      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.72;
      controls.minDistance = 4.2;
      controls.maxDistance = 14.0;
      controls.minPolarAngle = 0.25;
      controls.maxPolarAngle = Math.PI * 0.52;
      controls.target.set(0, 2.52, 0);
      controls.update();

      // Lighting
      const hemi = new THREE.HemisphereLight('#7dd3fc', '#091812', 0.68);
      scene.add(hemi);

      const dirLight = new THREE.DirectionalLight('#fff5db', 1.85);
      dirLight.position.set(4.5, 7.5, 5.5);
      scene.add(dirLight);

      const rimLight = new THREE.DirectionalLight('#60a5fa', 0.95);
      rimLight.position.set(-5.0, 4.2, -4.5);
      scene.add(rimLight);

      starLight = new THREE.PointLight('#ffd86b', 2.0, 9.5, 1.6);
      starLight.position.set(0, STAR_Y, 0);
      scene.add(starLight);

      treeInnerLight = new THREE.PointLight('#34d399', 1.4, 7.5, 1.7);
      treeInnerLight.position.set(0, 2.1, 0.35);
      scene.add(treeInnerLight);

      const isMobile =
        typeof window !== 'undefined' &&
        (Math.min(window.innerWidth, window.innerHeight) < 768 ||
          (navigator.hardwareConcurrency || 4) <= 4);
      const outerNeedleCount = isMobile ? Math.round(OUTER_NEEDLE_COUNT * 0.6) : OUTER_NEEDLE_COUNT;
      const innerVolumeCount = isMobile ? Math.round(INNER_VOLUME_COUNT * 0.6) : INNER_VOLUME_COUNT;
      const snowCount = isMobile ? Math.round(SNOW_COUNT * 0.6) : SNOW_COUNT;

      // Build 3D Elements
      buildNightSky(scene);
      buildFloorAndSnow(scene, snowCount);
      buildTreeParticles(scene, outerNeedleCount, innerVolumeCount, isMobile);
      buildAscendingSpirals(scene);
      buildOrnaments(scene);
      buildGiftBoxes(scene);
      buildFloatingLanterns(scene);
      buildVolumetricStar(scene);
      buildWishShockwave(scene);
      buildSkyEvents(scene);
      buildClickSparks(scene);
      setupPointerInteraction(canvas);

      // Post-processing
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(initW, initH);

      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.36, 0.38, 0.82);
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      autoBurstTriggered = false;
      burstAge = 99;
      wishFlash = 0;
      clickPulseAge = 99;
      currentElapsed = 0;
      clickSparkCursor = 0;
      smoothAudio = 0;
      targetAudio = 0;

      applyResponsiveCamera(initW, initH);
    },

    resize(width: number, height: number, dpr: number): void {
      if (!renderer || !composer || !bloomPass || !camera) return;
      const safeW = Math.max(1, Math.floor(width));
      const safeH = Math.max(1, Math.floor(height));
      pixelRatio = Math.min(dpr, 2);

      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(safeW, safeH, false);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(safeW, safeH);
      bloomPass.setSize(safeW, safeH);

      applyResponsiveCamera(safeW, safeH);

      if (skyStarUniforms) skyStarUniforms.uPixelRatio.value = pixelRatio;
      if (needleUniforms) needleUniforms.uPixelRatio.value = pixelRatio;
      if (spiralUniforms) spiralUniforms.uPixelRatio.value = pixelRatio;
      if (wishUniforms) wishUniforms.uPixelRatio.value = pixelRatio;
      if (snowUniforms) snowUniforms.uPixelRatio.value = pixelRatio;
      if (reflectionUniforms) reflectionUniforms.uPixelRatio.value = pixelRatio;
      if (sleighSparkUniforms) sleighSparkUniforms.uPixelRatio.value = pixelRatio;
      if (clickSparkUniforms) clickSparkUniforms.uPixelRatio.value = pixelRatio;
    },

    update(dt: number, elapsed: number): void {
      const clampedDt = Math.min(dt, 0.1);
      currentElapsed = elapsed;
      smoothAudio += (targetAudio - smoothAudio) * (1 - Math.exp(-clampedDt * 10));
      wishFlash = Math.max(0, wishFlash - clampedDt * 1.4);
      if (clickPulseAge < 10) {
        clickPulseAge += clampedDt;
      }

      const growth = clamp(0.24 + 0.76 * (elapsed / GROWTH_DURATION), 0, 1);
      const easedGrowth = growth * growth * (3 - 2 * growth);

      if (!autoBurstTriggered && elapsed >= GROWTH_DURATION) {
        autoBurstTriggered = true;
        burstAge = 0;
        wishFlash = 1.0;
      } else if (burstAge < 10) {
        burstAge += clampedDt;
      }

      if (skyUniforms) skyUniforms.uTime.value = elapsed;
      if (needleUniforms) {
        needleUniforms.uTime.value = elapsed;
        needleUniforms.uGrowth.value = easedGrowth;
        needleUniforms.uAudio.value = smoothAudio;
      }
      if (spiralUniforms) {
        spiralUniforms.uTime.value = elapsed;
        spiralUniforms.uGrowth.value = easedGrowth;
        spiralUniforms.uAudio.value = smoothAudio;
      }
      if (ribbonUniforms) {
        ribbonUniforms.uTime.value = elapsed;
        ribbonUniforms.uGrowth.value = easedGrowth;
        ribbonUniforms.uAudio.value = smoothAudio;
        ribbonUniforms.uWishFlash.value = wishFlash;
      }
      if (wishUniforms) {
        wishUniforms.uBurstAge.value = burstAge;
        wishUniforms.uAudio.value = smoothAudio;
      }
      if (snowUniforms) {
        snowUniforms.uTime.value = elapsed;
        snowUniforms.uAudio.value = smoothAudio;
      }
      if (floorGlowUniforms) {
        floorGlowUniforms.uTime.value = elapsed;
        floorGlowUniforms.uGrowth.value = easedGrowth;
        floorGlowUniforms.uAudio.value = smoothAudio;
        floorGlowUniforms.uWishFlash.value = wishFlash;
        floorGlowUniforms.uClickAge.value = clickPulseAge;
      }
      if (clickSparkUniforms) {
        clickSparkUniforms.uTime.value = elapsed;
      }

      // Ornaments pop-in & metallic/crystal shimmer
      for (let i = 0; i < ornaments.length; i++) {
        const orn = ornaments[i];
        const tLocal = clamp((elapsed - orn.appearAt) / 0.55, 0, 1);
        const pop = tLocal === 0 ? 0.0001 : 1 - Math.pow(1 - tLocal, 3);
        const targetR = (orn.mesh.userData.targetRadius as number) || 0.08;
        const audioScale = 1 + smoothAudio * 0.10;
        orn.mesh.scale.setScalar(targetR * pop * audioScale);

        const pulse = 0.78 + 0.22 * Math.sin(elapsed * 2.8 + orn.phase);
        orn.material.emissiveIntensity = orn.baseEmissive * pulse + smoothAudio * 0.35 + wishFlash * 0.35;
      }

      // 3D Gift boxes smooth appearance & festive glow
      for (let i = 0; i < giftBoxes.length; i++) {
        const gift = giftBoxes[i];
        const tLocal = clamp((elapsed - gift.appearAt) / 0.65, 0, 1);
        const pop = tLocal === 0 ? 0.0001 : 1 - Math.pow(1 - tLocal, 3);
        const pulseScale = 1 + smoothAudio * 0.04;
        gift.group.scale.setScalar(pop * pulseScale);
        gift.reflection.scale.y = gift.baseHeight * 0.44 * pop;
        gift.reflMat.opacity = 0.14 * pop;

        const shimmer = 0.85 + 0.15 * Math.sin(elapsed * 2.1 + gift.phase);
        gift.bodyMat.emissiveIntensity = gift.baseEmissive * shimmer + smoothAudio * 0.22 + wishFlash * 0.28;
      }

      // Floating warm lanterns rising smoothly y = 0.4 -> 7.5
      for (let i = 0; i < lanterns.length; i++) {
        const lan = lanterns[i];
        const span = 7.1;
        const y = 0.4 + ((lan.initialY + elapsed * lan.speed) % span);
        const normY = (y - 0.4) / span;
        const fadeIn = clamp((y - 0.4) / 0.75, 0, 1);
        const fadeOut = clamp((7.5 - y) / 0.85, 0, 1);
        const vis = fadeIn * fadeOut * easedGrowth;

        const ang = lan.baseAngle + elapsed * lan.orbitSpeed + Math.sin(elapsed * 0.45 + lan.phase) * 0.14;
        const rad = lan.radius + Math.sin(elapsed * 0.7 + lan.phase) * 0.22;
        lan.group.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
        lan.group.rotation.z = Math.sin(elapsed * 1.1 + lan.phase) * 0.09;
        lan.group.rotation.x = Math.cos(elapsed * 0.9 + lan.phase) * 0.07;

        const flicker = 0.86 + 0.14 * Math.sin(elapsed * 4.2 + lan.phase) + smoothAudio * 0.2 + wishFlash * 0.25;
        const scaleVal = Math.max(0.001, (0.85 + 0.15 * Math.sin(normY * Math.PI)) * (0.4 + 0.6 * vis));
        lan.group.scale.setScalar(scaleVal);
        lan.bodyMat.opacity = 0.62 * vis;
        lan.bodyMat.emissiveIntensity = 0.85 * flicker;
        lan.coreMat.opacity = 0.92 * vis;
        lan.rimMat.opacity = 0.80 * vis;
      }

      // Shooting stars pool
      for (let i = 0; i < shootingStars.length; i++) {
        const star = shootingStars[i];
        if (!star.isFlying && elapsed >= star.nextStartTime) {
          star.isFlying = true;
          star.flightDuration = 0.62 + Math.random() * 0.34;
          const az = Math.random() * Math.PI * 2;
          const r = 24 + Math.random() * 8;
          const sy = 11 + Math.random() * 10;
          star.startPos.set(Math.cos(az) * r, sy, Math.sin(az) * r);
          const travelAz = az + (Math.random() > 0.5 ? 1 : -1) * (0.45 + Math.random() * 0.45);
          const ey = sy - (3.5 + Math.random() * 4.5);
          star.endPos.set(Math.cos(travelAz) * r, ey, Math.sin(travelAz) * r);
          star.dir.subVectors(star.endPos, star.startPos).normalize();
          star.mesh.visible = true;
        }

        if (star.isFlying) {
          const age = elapsed - star.nextStartTime;
          const t = age / star.flightDuration;
          if (t >= 1) {
            star.isFlying = false;
            star.mesh.visible = false;
            star.uniforms.uOpacity.value = 0;
            star.nextStartTime = elapsed + 3.2 + Math.random() * 4.8;
          } else {
            star.mesh.position.lerpVectors(star.startPos, star.endPos, t);
            const env = Math.sin(t * Math.PI);
            star.uniforms.uOpacity.value = env * 0.95;
            star.uniforms.uTime.value = elapsed;
            if (camera) {
              tmpRight.copy(star.dir);
              tmpToCam.subVectors(camera.position, star.mesh.position).normalize();
              tmpUp.crossVectors(tmpToCam, tmpRight).normalize();
              if (tmpUp.lengthSq() < 0.0001) {
                tmpUp.set(0, 1, 0);
              }
              tmpNormal.crossVectors(tmpRight, tmpUp).normalize();
              tmpBasis.makeBasis(tmpRight, tmpUp, tmpNormal);
              star.mesh.quaternion.setFromRotationMatrix(tmpBasis);
            }
          }
        }
      }

      // Periodic distant luminous sleigh + curved golden trail
      if (sleighGroup && sleighCurve && sleighTrailMesh && sleighSparkPts && sleighTrailUniforms && sleighSparkUniforms) {
        const cyclePeriod = 18.0;
        const flyStart = 3.2;
        const flyDuration = 7.4;
        const cycleTime = elapsed % cyclePeriod;
        if (cycleTime >= flyStart && cycleTime <= flyStart + flyDuration) {
          const progress = (cycleTime - flyStart) / flyDuration;
          const vis = clamp(Math.sin(progress * Math.PI) * 1.45, 0, 1);
          sleighGroup.visible = true;
          sleighTrailMesh.visible = true;
          sleighSparkPts.visible = true;

          sleighCurve.getPointAt(progress, tmpSleighPos);
          sleighGroup.position.copy(tmpSleighPos);
          sleighCurve.getPointAt(Math.min(1, progress + 0.02), tmpSleighLook);
          sleighGroup.lookAt(tmpSleighLook);

          sleighTrailUniforms.uHeadProgress.value = progress;
          sleighTrailUniforms.uVisibility.value = vis;
          sleighTrailUniforms.uTime.value = elapsed;

          sleighSparkUniforms.uHeadProgress.value = progress;
          sleighSparkUniforms.uVisibility.value = vis;
          sleighSparkUniforms.uTime.value = elapsed;
        } else {
          sleighGroup.visible = false;
          sleighTrailMesh.visible = false;
          sleighSparkPts.visible = false;
        }
      }

      // Volumetric star animation
      if (starGroup && starCoreMat) {
        const starReveal = clamp((elapsed - 0.55) / 0.85, 0, 1);
        const elastic =
          starReveal === 0
            ? 0.0001
            : starReveal === 1
              ? 1
              : 1 - Math.pow(2, -10 * starReveal) * Math.cos((starReveal * 10 - 0.75) * ((2 * Math.PI) / 3));
        const pulseScale = 1 + 0.05 * Math.sin(elapsed * 3.4) + smoothAudio * 0.14 + wishFlash * 0.18;
        starGroup.scale.setScalar(Math.max(0.0001, elastic * pulseScale));
        starGroup.rotation.y = elapsed * 0.65;
        starCoreMat.emissiveIntensity = 1.25 + 0.22 * Math.sin(elapsed * 4.2) + smoothAudio * 0.45 + wishFlash * 0.55;
      }
      if (starHaloUniforms) {
        starHaloUniforms.uTime.value = elapsed;
        starHaloUniforms.uIntensity.value =
          0.44 + 0.12 * Math.sin(elapsed * 3.1) + smoothAudio * 0.18 + wishFlash * 0.26;
      }

      if (starLight) {
        starLight.intensity =
          (1.4 + 0.6 * easedGrowth) * (0.9 + 0.15 * Math.sin(elapsed * 3.5) + smoothAudio * 0.35 + wishFlash * 0.45);
      }
      if (treeInnerLight) {
        treeInnerLight.intensity = 1.1 + 0.5 * easedGrowth + smoothAudio * 0.45;
      }

      if (bloomPass) {
        bloomPass.strength = 0.34 + smoothAudio * 0.12 + wishFlash * 0.18;
      }

      if (controls) {
        if (cameraMode === 'auto' && camera && currentAspect < 0.8) {
          controls.autoRotateSpeed = 0.68;
        }
        controls.update();
      }

      if (starGroup && starHaloMesh && camera) {
        starGroup.updateMatrixWorld(true);
        starHaloMesh.lookAt(camera.position);
      }
    },

    render(): void {
      if (composer) {
        composer.render();
      }
    },

    setCameraMode(mode: CameraMode): void {
      cameraMode = mode;
      if (!controls) return;
      if (mode === 'auto') {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.72;
        controls.enableDamping = true;
      } else {
        controls.autoRotate = false;
        controls.enableDamping = true;
      }
    },

    triggerWish(): void {
      burstAge = 0;
      wishFlash = 1.0;
    },

    setAudioLevel(level: number): void {
      targetAudio = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    },

    destroy(): void {
      if (boundCanvas) {
        if (pointerDownHandler) {
          boundCanvas.removeEventListener('pointerdown', pointerDownHandler);
        }
        if (pointerUpHandler) {
          boundCanvas.removeEventListener('pointerup', pointerUpHandler);
        }
        boundCanvas = null;
      }
      pointerDownHandler = null;
      pointerUpHandler = null;

      if (controls) {
        controls.dispose();
        controls = null;
      }
      if (scene) {
        const disposedGeos = new Set<THREE.BufferGeometry>();
        const disposedMats = new Set<THREE.Material>();
        scene.traverse((obj) => {
          if (
            obj instanceof THREE.Mesh ||
            obj instanceof THREE.Points ||
            obj instanceof THREE.Line ||
            obj instanceof THREE.LineSegments
          ) {
            if (obj.geometry && !disposedGeos.has(obj.geometry)) {
              disposedGeos.add(obj.geometry);
              obj.geometry.dispose();
            }
            if (Array.isArray(obj.material)) {
              for (const mat of obj.material) {
                if (!disposedMats.has(mat)) {
                  disposedMats.add(mat);
                  disposeMaterialAndTextures(mat);
                }
              }
            } else if (obj.material && !disposedMats.has(obj.material)) {
              disposedMats.add(obj.material);
              disposeMaterialAndTextures(obj.material);
            }
          }
        });
        scene.clear();
        scene = null;
      }
      if (envMapTexture) {
        envMapTexture.dispose();
        envMapTexture = null;
      }
      if (bloomPass) {
        bloomPass.dispose();
        bloomPass = null;
      }
      if (composer) {
        composer.dispose();
        composer = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      camera = null;
      ornaments = [];
      giftBoxes = [];
      lanterns = [];
      shootingStars = [];
      sleighGroup = null;
      sleighCurve = null;
      sleighTrailMesh = null;
      sleighSparkPts = null;
      sleighTrailUniforms = null;
      sleighSparkUniforms = null;
      clickSparkGeo = null;
      clickSparkUniforms = null;
      starGroup = null;
      starCoreMat = null;
      starHaloMesh = null;
      starHaloUniforms = null;
      starLight = null;
      treeInnerLight = null;
      skyUniforms = null;
      skyStarUniforms = null;
      needleUniforms = null;
      spiralUniforms = null;
      ribbonUniforms = null;
      wishUniforms = null;
      snowUniforms = null;
      floorGlowUniforms = null;
      floorUniforms = null;
      reflectionUniforms = null;
    },
  };
}
