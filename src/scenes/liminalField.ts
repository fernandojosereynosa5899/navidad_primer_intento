import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CameraMode, SceneEngine } from '../types/scene';
import { ambientSynth } from '../audio/ambientSynth';

const DESKTOP_GRASS_COUNT = 16000;
const MOBILE_GRASS_COUNT = 8500;
const DESKTOP_DAISY_COUNT = 640;
const MOBILE_DAISY_COUNT = 360;
const PINE_COUNT = 280;
const FIREFLY_COUNT = 160;
const SPARKLE_TRAIL_COUNT = 50;
const GOLDEN_BURST_COUNT = 84;
const PORTAL_PARTICLE_COUNT = 64;
const SHOOTING_STAR_SLOTS = 6;
const FOG_COLOR_HEX = '#102140';
const FOG_DENSITY = 0.025;

const GOLDEN_DAISY_POS = { x: -0.5, z: 0.8 };
const PORTAL_POS = { x: 9.6, z: -25.5 };

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.min(window.innerWidth, window.innerHeight) < 768 || cores <= 4;
}

interface ShootingStarSlot {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  start: THREE.Vector3;
  end: THREE.Vector3;
  active: boolean;
  progress: number;
  duration: number;
  color: THREE.Color;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash01(i: number, salt: number): number {
  let h = (Math.imul(i + 1, 374761393) + Math.imul(salt + 1, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function getTerrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const centerFlatten = clamp((dist - 5.5) / 14.0, 0.12, 1.0);
  const h1 = Math.sin(x * 0.065 + 0.4) * Math.cos(z * 0.055 - 0.3) * 1.45;
  const h2 = Math.sin((x + z) * 0.11) * 0.42;
  const ridge = Math.max(0, (dist - 36.0) * 0.09);
  return (h1 + h2) * centerFlatten + ridge;
}

function mergeColoredGeometries(
  parts: readonly { geo: THREE.BufferGeometry; color: THREE.Color }[]
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const part of parts) {
    const pos = part.geo.getAttribute('position');
    const idx = part.geo.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vertOffset = 0;
  let indexOffset = 0;

  for (const part of parts) {
    const pos = part.geo.getAttribute('position');
    let norm = part.geo.getAttribute('normal');
    if (!norm) {
      part.geo.computeVertexNormals();
      norm = part.geo.getAttribute('normal');
    }

    for (let i = 0; i < pos.count; i++) {
      const dst = (vertOffset + i) * 3;
      positions[dst] = pos.getX(i);
      positions[dst + 1] = pos.getY(i);
      positions[dst + 2] = pos.getZ(i);

      normals[dst] = norm.getX(i);
      normals[dst + 1] = norm.getY(i);
      normals[dst + 2] = norm.getZ(i);

      colors[dst] = part.color.r;
      colors[dst + 1] = part.color.g;
      colors[dst + 2] = part.color.b;
    }

    const idx = part.geo.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[indexOffset + i] = idx.getX(i) + vertOffset;
      }
      indexOffset += idx.count;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[indexOffset + i] = vertOffset + i;
      }
      indexOffset += pos.count;
    }

    vertOffset += pos.count;
    part.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function buildGrassBladeGeometry(): THREE.BufferGeometry {
  // Curved 3-segment tapered blade anchored at y = 0, tip at y = 1
  const positions = new Float32Array([
    // Segment 0 base
    -0.028, 0.0, 0.0,
     0.028, 0.0, 0.0,
    // Segment 1 lower-mid
    -0.022, 0.34, 0.015,
     0.022, 0.34, 0.015,
    // Segment 2 upper-mid
    -0.012, 0.68, 0.048,
     0.012, 0.68, 0.048,
    // Tip
     0.0,   1.0,  0.10,
  ]);

  const indices = [
    0, 1, 2,
    1, 3, 2,
    2, 3, 4,
    3, 5, 4,
    4, 5, 6,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildDaisyGeometry(petalHex = '#f4f8ff', centerHex = '#fbbf24'): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [];

  // Slender green stem
  const stem = new THREE.CylinderGeometry(0.011, 0.016, 0.42, 5, 1);
  stem.translate(0, 0.21, 0);
  parts.push({ geo: stem, color: new THREE.Color('#1f5a38') });

  // Small calyx cup under blossom
  const calyx = new THREE.ConeGeometry(0.046, 0.045, 7);
  calyx.rotateX(Math.PI);
  calyx.translate(0, 0.41, 0);
  parts.push({ geo: calyx, color: new THREE.Color('#276740') });

  // Golden-yellow domed center
  const center = new THREE.SphereGeometry(0.056, 10, 6);
  center.scale(1.0, 0.56, 1.0);
  center.translate(0, 0.445, 0);
  parts.push({ geo: center, color: new THREE.Color(centerHex) });

  // Ring of 12 cupped petals
  const petalCount = 12;
  const petalColor = new THREE.Color(petalHex);
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const petal = new THREE.SphereGeometry(0.055, 6, 4);
    petal.scale(0.44, 0.16, 1.48);
    petal.rotateX(-0.22);
    petal.translate(0, 0.442, 0.105);
    petal.rotateY(angle);
    parts.push({ geo: petal, color: petalColor });
  }

  return mergeColoredGeometries(parts);
}

function buildPineTreeGeometry(): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [];

  const trunk = new THREE.CylinderGeometry(0.24, 0.36, 1.85, 7);
  trunk.translate(0, 0.92, 0);
  parts.push({ geo: trunk, color: new THREE.Color('#141016') });

  const tiers = [
    { r: 2.38, h: 2.7, y: 2.55, seg: 10, tiltX: 0.032,  tiltZ: -0.025, col: '#071524' },
    { r: 2.02, h: 2.5, y: 3.75, seg: 9,  tiltX: -0.028, tiltZ: 0.034,  col: '#071728' },
    { r: 1.68, h: 2.3, y: 4.90, seg: 10, tiltX: 0.024,  tiltZ: 0.029,  col: '#081a2c' },
    { r: 1.34, h: 2.1, y: 6.00, seg: 9,  tiltX: -0.035, tiltZ: -0.022, col: '#091e32' },
    { r: 1.00, h: 1.9, y: 7.05, seg: 10, tiltX: 0.029,  tiltZ: -0.031, col: '#0a2136' },
    { r: 0.68, h: 1.7, y: 8.05, seg: 9,  tiltX: -0.022, tiltZ: 0.026,  col: '#0c263e' },
  ];

  for (let tierIdx = 0; tierIdx < tiers.length; tierIdx++) {
    const t = tiers[tierIdx];
    const cone = new THREE.ConeGeometry(t.r, t.h, t.seg, 1);
    const pos = cone.getAttribute('position');

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const radial = Math.hypot(vx, vz);

      // Deterministic organic irregularity along the lower branch rim (keeps seam watertight)
      if (vy < -t.h * 0.45 && radial > 0.001) {
        const theta = Math.atan2(vz, vx);
        const radialMod =
          1.0 +
          0.14 * Math.sin(theta * 3.0 + tierIdx * 1.9) +
          0.08 * Math.cos(theta * 5.0 - tierIdx * 2.4) +
          0.05 * Math.sin(theta * 2.0 - tierIdx * 0.8);
        const yDroop =
          (0.11 * Math.sin(theta * 4.0 + tierIdx * 1.3) +
            0.06 * Math.cos(theta * 3.0 - tierIdx * 2.1)) *
          (t.h * 0.22);

        pos.setX(i, vx * radialMod);
        pos.setZ(i, vz * radialMod);
        pos.setY(i, vy + yDroop);
      }
    }

    cone.rotateY(tierIdx * 0.47);
    cone.rotateX(t.tiltX);
    cone.rotateZ(t.tiltZ);
    cone.translate(0, t.y, 0);
    cone.computeVertexNormals();
    parts.push({ geo: cone, color: new THREE.Color(t.col) });
  }

  return mergeColoredGeometries(parts);
}

const WIND_GLSL = /* glsl */ `
  vec2 computeWind(vec2 xz, float time, float audioBoost) {
    // Organic traveling wind waves sweeping across XZ
    float warp = sin(xz.y * 0.08 + time * 0.38) * 1.35 + cos(xz.x * 0.07 - time * 0.31) * 0.95;
    float wavePhase = xz.x * 0.16 + xz.y * 0.11 - time * 1.55 + warp;
    float travelWave = smoothstep(-0.35, 0.95, sin(wavePhase));

    float gust1 = sin(xz.x * 0.24 + xz.y * 0.15 - time * 1.65);
    float gust2 = cos(xz.x * 0.46 - xz.y * 0.34 + time * 2.25) * 0.52;
    float eddy = sin(xz.x * 0.10 - time * 0.58) * cos(xz.y * 0.12 + time * 0.49);

    float strength = 0.13 + 0.16 * travelWave + 0.08 * eddy + audioBoost * 0.09;
    vec2 breezeDir = vec2(0.84, 0.54);
    vec2 crossDir = vec2(gust1 * 0.48 + gust2 * 0.35, gust1 * 0.24 - gust2 * 0.56);
    return (breezeDir * (0.55 + 0.75 * travelWave) + crossDir * 0.65) * strength;
  }
`;

export function createLiminalFieldEngine(): SceneEngine {
  let renderer: THREE.WebGLRenderer | null = null;
  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let outputPass: OutputPass | null = null;
  let filmPass: ShaderPass | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let controls: OrbitControls | null = null;

  // Disposable scene resources
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  // Dynamic uniforms & state
  let skyMat: THREE.ShaderMaterial | null = null;
  let terrainMat: THREE.ShaderMaterial | null = null;
  let pineMat: THREE.ShaderMaterial | null = null;
  let grassMat: THREE.ShaderMaterial | null = null;
  let daisyMat: THREE.ShaderMaterial | null = null;
  let mistMats: THREE.ShaderMaterial[] = [];
  let fireflyMat: THREE.ShaderMaterial | null = null;
  let shootingStars: ShootingStarSlot[] = [];

  // Interactivity & Easter Eggs state
  let canvasEl: HTMLCanvasElement | null = null;
  let recipientName = 'ti';
  let messageHandler: ((message: string) => void) | null = null;
  let grassCount = DESKTOP_GRASS_COUNT;
  let daisyCount = DESKTOP_DAISY_COUNT;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const meadowPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const pointerWorld = new THREE.Vector3(0, 0, 0);
  const hitTmp = new THREE.Vector3();
  let pointerTargetActive = 0;
  let pointerActive = 0;
  let pointerDownPos: { x: number; y: number; pointerId: number } | null = null;
  let hoveredEgg: 'daisy' | 'portal' | null = null;
  let sparkleEmitTimer = 0;

  // Sparkle cursor trail (~50 particles)
  let sparkleTrailGeo: THREE.BufferGeometry | null = null;
  let sparkleTrailMat: THREE.ShaderMaterial | null = null;
  let sparkleTrailPositions: Float32Array | null = null;
  let sparkleTrailVelocities: Float32Array | null = null;
  let sparkleTrailLives: Float32Array | null = null;
  let sparkleTrailMaxLives: Float32Array | null = null;
  let sparkleTrailWriteIdx = 0;

  // Easter Egg #1: Hidden Golden Daisy + Golden Firefly Burst
  const goldenDaisyCenter = new THREE.Vector3();
  const goldenDaisyHitSphere = new THREE.Sphere(goldenDaisyCenter, 0.95);
  let goldenDaisyMat: THREE.ShaderMaterial | null = null;
  let goldenHaloMat: THREE.ShaderMaterial | null = null;
  let goldenBurst = 0;
  let goldenBurstGeo: THREE.BufferGeometry | null = null;
  let goldenBurstMat: THREE.ShaderMaterial | null = null;
  let goldenBurstPositions: Float32Array | null = null;
  let goldenBurstVelocities: Float32Array | null = null;
  let goldenBurstLives: Float32Array | null = null;
  let goldenBurstMaxLives: Float32Array | null = null;

  // Easter Egg #2: Luminous Liminal Portal among the Pines
  const portalCenter = new THREE.Vector3();
  const portalHitSphere = new THREE.Sphere(portalCenter, 2.6);
  let portalGroup: THREE.Group | null = null;
  let portalFrameMat: THREE.ShaderMaterial | null = null;
  let portalMistMat: THREE.ShaderMaterial | null = null;
  let portalHaloMat: THREE.ShaderMaterial | null = null;
  let portalPulse = 0;
  let portalParticleGeo: THREE.BufferGeometry | null = null;
  let portalParticleMat: THREE.ShaderMaterial | null = null;
  let portalParticlePositions: Float32Array | null = null;
  let portalParticleVelocities: Float32Array | null = null;
  let portalParticleLives: Float32Array | null = null;
  let portalParticleMaxLives: Float32Array | null = null;

  let width = 1280;
  let height = 720;
  let dpr = 1;
  let elapsed = 0;
  let cameraMode: CameraMode = 'auto';
  let audioLevel = 0;
  let smoothedAudio = 0;
  let wishSurge = 0;
  let nextAutoShootingStar = 3.2;

  const moonDir = new THREE.Vector3(0.28, 0.38, -0.88).normalize();
  const autoLookTarget = new THREE.Vector3(6.5, 4.4, -36.0);

  function acquireShootingStarSlot(): ShootingStarSlot | null {
    const freeSlot = shootingStars.find((s) => !s.active);
    if (freeSlot) return freeSlot;
    if (shootingStars.length === 0) return null;
    // Reuse the oldest streak if all slots are currently busy
    return shootingStars.reduce((oldest, curr) =>
      curr.progress > oldest.progress ? curr : oldest
    );
  }

  function spawnShootingStar(isGolden: boolean, forceTwinOffset = 0): void {
    const slot = acquireShootingStarSlot();
    if (!slot) return;

    const baseAzimuth = -0.55 + Math.random() * 1.1 + forceTwinOffset * 0.14;
    const elevStart = 0.24 + Math.random() * 0.24 + forceTwinOffset * 0.04;
    const dist = 135;

    const sx = Math.sin(baseAzimuth) * Math.cos(elevStart) * dist;
    const sy = Math.sin(elevStart) * dist;
    const sz = -Math.cos(baseAzimuth) * Math.cos(elevStart) * dist;

    const dx = (Math.random() > 0.5 ? 1 : -1) * (32 + Math.random() * 18);
    const dy = -(14 + Math.random() * 12);
    const dz = (Math.random() - 0.5) * 14;

    slot.start.set(sx, sy, sz);
    slot.end.set(sx + dx, sy + dy, sz + dz);
    slot.active = true;
    slot.progress = 0;
    slot.duration = isGolden ? 1.25 : 0.95 + Math.random() * 0.35;
    slot.color.set(isGolden ? '#fde68a' : '#dbeafe');
    slot.mesh.visible = true;
    slot.mesh.material.uniforms.uColor.value.copy(slot.color);
  }

  function spawnShootingStarInDirection(dir: THREE.Vector3): void {
    const slot = acquireShootingStarSlot();
    if (!slot) return;

    const normDir = dir.clone().normalize();
    const mid = normDir.clone().multiplyScalar(135);
    const worldUp = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3().crossVectors(normDir, worldUp);
    if (tangent.lengthSq() < 0.001) {
      tangent.set(1, 0, 0);
    } else {
      tangent.normalize();
    }
    const skyDown = new THREE.Vector3().crossVectors(tangent, normDir).normalize();
    if (skyDown.y > 0) skyDown.negate();

    const sideSign = Math.random() > 0.5 ? 1 : -1;
    tangent.multiplyScalar(sideSign);

    slot.start.copy(mid).addScaledVector(tangent, -18).addScaledVector(skyDown, -5);
    slot.end.copy(mid).addScaledVector(tangent, 24).addScaledVector(skyDown, 11);
    slot.active = true;
    slot.progress = 0;
    slot.duration = 1.05;
    slot.color.set('#fef08a');
    slot.mesh.visible = true;
    slot.mesh.material.uniforms.uColor.value.copy(slot.color);
  }

  function buildSkyDome(targetScene: THREE.Scene): void {
    const skyGeo = new THREE.SphereGeometry(180, 48, 32);
    geometries.push(skyGeo);

    skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMoonDir: { value: moonDir },
        uAudioLevel: { value: 0 },
        uWishGlow: { value: 0 },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMoonDir;
        uniform float uAudioLevel;
        uniform float uWishGlow;
        uniform vec3 uFogColor;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 5; i++) {
            v += a * noise2(p);
            p = rot * p * 2.03;
            a *= 0.5;
          }
          return v;
        }

        float starLayer(vec3 dir, float scale, float threshold, float radius) {
          vec2 uv = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0))) * scale;
          vec2 id = floor(uv);
          vec2 gv = fract(uv) - 0.5;
          float rnd = hash21(id);
          if (rnd < threshold) return 0.0;
          vec2 off = vec2(hash21(id + 13.7), hash21(id + 29.1)) - 0.5;
          float d = length(gv - off * 0.65);
          float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + rnd * 3.5) + rnd * 24.0);
          float core = smoothstep(radius, 0.0, d);
          return core * twinkle * smoothstep(0.03, 0.24, dir.y);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Deep midnight gradient synchronized with FogExp2 horizon color
          vec3 zenithCol = vec3(0.006, 0.015, 0.052);
          vec3 horizonCol = uFogColor * 1.55 + vec3(0.005, 0.012, 0.028);

          vec3 skyCol = mix(horizonCol, zenithCol, pow(h, 0.58));
          // Blend seamlessly into FogExp2 color right at the horizon
          skyCol = mix(uFogColor, skyCol, smoothstep(-0.03, 0.16, dir.y));

          // Moon & multi-layer atmospheric corona/halo
          float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonAngle = acos(clamp(moonDot, -1.0, 1.0));
          float innerCorona = (pow(moonDot, 88.0) * 0.46 + smoothstep(0.115, 0.034, moonAngle) * 0.24);
          float midCorona = pow(moonDot, 26.0) * 0.26;
          float outerHalo = pow(moonDot, 5.5) * 0.20 + exp(-pow((moonAngle - 0.165) / 0.062, 2.0)) * 0.042;
          vec3 coronaCol =
            vec3(0.84, 0.91, 1.04) * innerCorona +
            vec3(0.56, 0.74, 1.00) * midCorona +
            vec3(0.36, 0.56, 0.92) * outerHalo;
          skyCol += coronaCol * (1.0 + uWishGlow * 0.25);

          // Full moon disk with subtle maria texture
          float moonMask = 1.0 - smoothstep(0.034, 0.037, moonAngle);
          if (moonMask > 0.001) {
            vec3 upRef = vec3(0.0, 1.0, 0.0);
            vec3 moonRight = normalize(cross(upRef, uMoonDir));
            vec3 moonUp = cross(uMoonDir, moonRight);
            vec2 mUv = vec2(dot(dir, moonRight), dot(dir, moonUp)) * 28.0;
            float craters = fbm(mUv * 1.45 + 3.2);
            vec3 moonSurface = mix(vec3(0.78, 0.85, 0.95), vec3(1.45, 1.52, 1.65), smoothstep(0.32, 0.72, craters));
            skyCol = mix(skyCol, moonSurface, moonMask);
          }

          // Sharp twinkling starfield + faint crisp stars in upper sky band (dir.y > 0.22)
          float stars = starLayer(dir, 46.0, 0.925, 0.09) * 1.15 + starLayer(dir, 82.0, 0.955, 0.085) * 0.75;
          float upperBand = smoothstep(0.22, 0.36, dir.y);
          float upperCrispStars =
            starLayer(dir, 66.0, 0.958, 0.048) * 0.62 +
            starLayer(dir, 112.0, 0.974, 0.042) * 0.44;
          stars += upperCrispStars * upperBand;

          // Multi-layer FBM volumetric clouds projected on dome
          if (dir.y > 0.01) {
            float projScale = 1.0 / (dir.y + 0.18);
            vec2 cloudUv = dir.xz * projScale * 0.85;
            vec2 drift1 = vec2(uTime * 0.018, uTime * 0.009);
            vec2 drift2 = vec2(-uTime * 0.011, uTime * 0.014);

            float c1 = fbm(cloudUv * 1.15 + drift1);
            float c2 = fbm(cloudUv * 2.35 + drift2 + 5.7);
            float cloudDensity = smoothstep(0.44, 0.78, c1 * 0.72 + c2 * 0.34);

            // Sample density slightly toward the moon for illuminated silver edges
            vec2 toMoon = normalize(uMoonDir.xz - dir.xz * 0.25 + vec2(0.0001));
            float cLit = fbm((cloudUv + toMoon * 0.16) * 1.15 + drift1);
            float edgeLight = clamp((cloudDensity - smoothstep(0.44, 0.78, cLit)) * 2.2 + pow(moonDot, 4.0) * 0.55, 0.0, 1.0);

            vec3 cloudDark = vec3(0.035, 0.065, 0.145);
            vec3 cloudSilver = vec3(0.55, 0.74, 0.98) * (0.85 + pow(moonDot, 12.0) * 1.25);
            vec3 cloudCol = mix(cloudDark, cloudSilver, edgeLight);

            float horizonFade = smoothstep(0.01, 0.22, dir.y);
            float optical = cloudDensity * horizonFade * 0.86;

            // Stars shine cleanly in clearings
            skyCol += vec3(0.86, 0.93, 1.05) * stars * (1.0 - optical * 0.92) * (1.0 + uAudioLevel * 0.35);
            skyCol = mix(skyCol, cloudCol, optical);
          }

          gl_FragColor = vec4(skyCol, 1.0);
        }
      `,
    });
    materials.push(skyMat);

    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    targetScene.add(skyMesh);
  }

  function buildShootingStars(targetScene: THREE.Scene): void {
    shootingStars = [];
    for (let i = 0; i < SHOOTING_STAR_SLOTS; i++) {
      const geo = new THREE.PlaneGeometry(1, 0.22, 1, 1);
      geometries.push(geo);

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#dbeafe') },
          uAlpha: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            // Tail fades along X (0 -> 1 head), tight core across Y
            float tail = pow(clamp(vUv.x, 0.0, 1.0), 2.4);
            float coreY = exp(-pow((vUv.y - 0.5) * 4.5, 2.0));
            float headSpot = smoothstep(0.86, 1.0, vUv.x) * coreY * 1.8;
            float intensity = (tail * coreY + headSpot) * uAlpha;
            gl_FragColor = vec4(uColor * intensity * 2.1, clamp(intensity, 0.0, 1.0));
          }
        `,
      });
      materials.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      targetScene.add(mesh);

      shootingStars.push({
        mesh,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        active: false,
        progress: 0,
        duration: 1,
        color: new THREE.Color('#dbeafe'),
      });
    }
  }

  function buildTerrain(targetScene: THREE.Scene): void {
    const terrainGeo = new THREE.PlaneGeometry(210, 210, 160, 160);
    terrainGeo.rotateX(-Math.PI * 0.5);

    const pos = terrainGeo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getTerrainHeight(x, z));
    }

    terrainGeo.computeVertexNormals();
    geometries.push(terrainGeo);

    terrainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMoonDir: { value: moonDir },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
        uWishGlow: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vFogDepth;

        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMoonDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uWishGlow;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vFogDepth;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += amp * noise2(p);
            p = rot * p * 2.04;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 moon = normalize(uMoonDir);
          vec2 xz = vWorldPos.xz;

          // Multi-scale FBM nocturnal moss/grass palette (#0a2218 -> #173c2b -> #234e3e)
          float broadMoss = fbm(xz * 0.11 + vec2(2.3, -1.7));
          float turfDetail = fbm(xz * 0.72 - vec2(4.1, 3.2));
          float fineGrain = noise2(xz * 3.8);
          float heightTint = smoothstep(-1.1, 1.8, vWorldPos.y);

          vec3 colDark = vec3(0.018, 0.058, 0.042);
          vec3 colMid = vec3(0.044, 0.125, 0.088);
          vec3 colHigh = vec3(0.075, 0.185, 0.140);

          float blendVal = clamp(broadMoss * 0.55 + turfDetail * 0.30 + heightTint * 0.32, 0.0, 1.0);
          vec3 baseCol = mix(colDark, colMid, smoothstep(0.18, 0.62, blendVal));
          baseCol = mix(baseCol, colHigh, smoothstep(0.54, 0.92, blendVal));
          baseCol *= 0.86 + 0.28 * fineGrain;

          // Drifting cloud shadows across the meadow
          vec2 cloudCoord = xz * 0.022 + vec2(uTime * 0.024, uTime * 0.012);
          float cloudDensity = fbm(cloudCoord) * 0.7 + fbm(cloudCoord * 2.1 - vec2(uTime * 0.014, 0.0)) * 0.3;
          float cloudShadow = smoothstep(0.42, 0.76, cloudDensity);
          float sunVisibility = 1.0 - cloudShadow * 0.45;

          // Soft moonlight on hill slopes and crests
          float moonDiff = max(dot(n, moon), 0.0);
          float skyAmbient = 0.46 + 0.24 * clamp(n.y, 0.0, 1.0);
          float ridgeMoon = pow(moonDiff, 1.6) * (0.45 + 0.55 * heightTint);

          vec3 litCol = baseCol * (skyAmbient + moonDiff * 0.82 * sunVisibility);
          litCol += vec3(0.045, 0.085, 0.125) * ridgeMoon * sunVisibility * (1.0 + uWishGlow * 0.25);

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          vec3 finalCol = mix(litCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    materials.push(terrainMat);

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    targetScene.add(terrainMesh);
  }

  function buildPineForestHorizon(targetScene: THREE.Scene): void {
    const pineGeo = buildPineTreeGeometry();
    geometries.push(pineGeo);

    pineMat = new THREE.ShaderMaterial({
      uniforms: {
        uMoonDir: { value: moonDir },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
      },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        void main() {
          vColor = color;
          vLocalY = position.y;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize((modelMatrix * (instanceMatrix * vec4(normal, 0.0))).xyz);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 v = normalize(cameraPosition - vWorldPos);
          vec3 moon = normalize(uMoonDir);

          // Dark nocturnal pine green (#081b26) vs bark trunk
          float isTrunk = step(vLocalY, 1.82) * step(vColor.b, vColor.r);
          vec3 pineBase = mix(vec3(0.020, 0.068, 0.095), vec3(0.032, 0.095, 0.130), clamp((vLocalY - 1.5) / 7.5, 0.0, 1.0));
          vec3 barkBase = vec3(0.032, 0.024, 0.034);
          vec3 baseCol = mix(pineBase, barkBase, isTrunk);

          float moonDiff = max(dot(n, moon), 0.0);
          float skyAmbient = 0.36 + 0.18 * clamp(n.y, 0.0, 1.0);
          vec3 col = baseCol * (skyAmbient + moonDiff * 0.55);

          // Low base mist blending pine trunks/lower tiers smoothly into the terrain
          float baseMist = 1.0 - smoothstep(0.0, 2.8, vLocalY);

          // Moonlit silver-blue Fresnel rim light outlining each pine tier
          float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.3);
          float moonSide = smoothstep(-0.25, 0.85, dot(n, moon));
          vec3 rimColor = vec3(0.48, 0.70, 0.98);
          col += rimColor * fresnel * (0.18 + 0.92 * moonSide) * (1.0 - isTrunk * 0.75) * (1.0 - baseMist * 0.55);

          col = mix(col, uFogColor, baseMist * 0.82);

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    materials.push(pineMat);

    const pines = new THREE.InstancedMesh(pineGeo, pineMat, PINE_COUNT);
    const dummy = new THREE.Object3D();

    const ringCount = 4;
    const perRing = Math.ceil(PINE_COUNT / ringCount);
    for (let i = 0; i < PINE_COUNT; i++) {
      const ring = i % ringCount;
      const slotInRing = Math.floor(i / ringCount);
      const ringStart = 36 + ring * 10.5;
      const ringSpan = 10.5;
      const angle = (slotInRing / perRing) * Math.PI * 2 + ring * 0.43 + (hash01(i, 101) - 0.5) * 0.11;
      const radius = ringStart + hash01(i, 103) * ringSpan;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = getTerrainHeight(x, z) - 0.28;

      const s = (0.9 + hash01(i, 107) * 1.15) * (1.0 + ring * 0.08);
      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (hash01(i, 109) - 0.5) * 0.05,
        hash01(i, 113) * Math.PI * 2,
        (hash01(i, 127) - 0.5) * 0.05
      );
      dummy.scale.set(s * (0.85 + hash01(i, 131) * 0.3), s, s * (0.85 + hash01(i, 137) * 0.3));
      dummy.updateMatrix();
      pines.setMatrixAt(i, dummy.matrix);
    }

    pines.instanceMatrix.needsUpdate = true;
    instancedMeshes.push(pines);
    targetScene.add(pines);
  }

  function buildGrassField(targetScene: THREE.Scene, count: number): void {
    const bladeGeo = buildGrassBladeGeometry();
    geometries.push(bladeGeo);

    const phases = new Float32Array(count);
    const tints = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phases[i] = hash01(i, 201) * Math.PI * 2;
      tints[i] = hash01(i, 203);
    }
    bladeGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    bladeGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 1));

    grassMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uAudioLevel: { value: 0 },
        uMoonDir: { value: moonDir },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aTint;
        uniform float uTime;
        uniform float uAudioLevel;
        varying float vHeight;
        varying float vTint;
        varying float vFogDepth;
        varying float vGust;

        ${WIND_GLSL}

        void main() {
          vHeight = clamp(position.y, 0.0, 1.0);
          vTint = aTint;

          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec2 wind = computeWind(worldPos.xz, uTime + aPhase * 0.08, uAudioLevel);
          float tipFlutter = sin(uTime * 7.4 + aPhase * 3.1 + worldPos.x * 1.6 + worldPos.z * 1.2) * 0.032 * pow(vHeight, 2.8);
          float bend = vHeight * vHeight;
          worldPos.x += wind.x * bend * 1.25 + tipFlutter;
          worldPos.z += wind.y * bend * 1.25 - tipFlutter * 0.65;
          worldPos.y -= dot(wind, wind) * bend * 0.25;

          vGust = clamp(length(wind) * 2.35, 0.0, 1.0);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying float vHeight;
        varying float vTint;
        varying float vFogDepth;
        varying float vGust;

        void main() {
          vec3 rootCol = vec3(0.025, 0.078, 0.056);
          vec3 tipColA = vec3(0.135, 0.335, 0.225);
          vec3 tipColB = vec3(0.215, 0.435, 0.315);
          vec3 tipCol = mix(tipColA, tipColB, vTint);

          vec3 col = mix(rootCol, tipCol, smoothstep(0.04, 0.98, vHeight));
          // Silvery moonlight sheen on wind-bent wave crests
          float crestSheen = pow(vGust, 1.3) * smoothstep(0.32, 1.0, vHeight);
          col += vec3(0.26, 0.40, 0.56) * crestSheen * 0.62;

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    materials.push(grassMat);

    const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const u = hash01(i, 211);
      // Biased toward foreground and midground so the visible meadow is lush and dense
      const radius = 0.4 + Math.pow(u, 1.25) * 39.6;
      const angle = hash01(i, 213) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = getTerrainHeight(x, z) - 0.03;

      const hScale = 0.32 + hash01(i, 217) * 0.73;
      const wScale = 0.65 + hash01(i, 223) * 0.80;

      dummy.position.set(x, y, z);
      dummy.rotation.set(0, hash01(i, 227) * Math.PI * 2, 0);
      dummy.scale.set(wScale, hScale, wScale);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(i, dummy.matrix);
    }

    grassMesh.instanceMatrix.needsUpdate = true;
    instancedMeshes.push(grassMesh);
    targetScene.add(grassMesh);
  }

  function buildDaisyField(targetScene: THREE.Scene, count: number): void {
    const daisyGeo = buildDaisyGeometry();
    geometries.push(daisyGeo);

    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phases[i] = hash01(i, 307) * Math.PI * 2;
    }
    daisyGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    daisyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAudioLevel: { value: 0 },
        uMoonDir: { value: moonDir },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
        uPointerWorld: { value: new THREE.Vector3() },
        uPointerActive: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        attribute float aPhase;
        uniform float uTime;
        uniform float uAudioLevel;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        ${WIND_GLSL}

        void main() {
          vColor = color;
          vLocalY = position.y;

          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec2 wind = computeWind(worldPos.xz, uTime + aPhase * 0.1, uAudioLevel);
          float flex = clamp(position.y / 0.48, 0.0, 1.0);
          float bend = flex * flex;
          worldPos.x += wind.x * bend * 0.72;
          worldPos.z += wind.y * bend * 0.72;
          worldPos.y -= dot(wind, wind) * bend * 0.12;

          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize((modelMatrix * (instanceMatrix * vec4(normal, 0.0))).xyz);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uPointerWorld;
        uniform float uPointerActive;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 v = normalize(cameraPosition - vWorldPos);
          float moonLight = max(dot(n, normalize(uMoonDir)), 0.0);
          float skyAmbient = 0.42 + 0.25 * clamp(n.y, 0.0, 1.0);
          vec3 col = vColor * (skyAmbient + moonLight * 0.78);

          // Silver-blue rim light and delicate lunar boost on petals
          float isPetal = smoothstep(0.75, 0.95, vColor.b) * step(0.36, vLocalY);
          float rim = pow(1.0 - abs(dot(n, v)), 2.2);
          col += vec3(0.66, 0.82, 1.06) * rim * (0.45 + 0.55 * moonLight) * isPetal * 0.55;
          col *= mix(1.0, 1.08 + moonLight * 0.10, isPetal);

          // Soft warm glow on yellow daisy centers
          if (vColor.r > 0.85 && vColor.b < 0.4) {
            col *= 1.15;
          }

          // Interactive cursor/touch soft warm + lunar glow on nearby daisies
          float ptrDist = length(vWorldPos.xz - uPointerWorld.xz);
          float ptrGlow = smoothstep(3.2, 0.0, ptrDist) * uPointerActive;
          vec3 ptrTint = mix(vec3(0.55, 0.80, 1.0), vec3(1.0, 0.88, 0.52), 0.48);
          col += ptrTint * ptrGlow * (0.28 + isPetal * 0.45);

          // Slightly temper brightness of closest foreground daisies to prevent over-bloom
          float nearDim = mix(0.76, 1.0, smoothstep(1.2, 6.0, vFogDepth));
          col *= nearDim;

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    materials.push(daisyMat);

    const daisyMesh = new THREE.InstancedMesh(daisyGeo, daisyMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const u = hash01(i, 311);
      const radius = 1.0 + Math.pow(u, 0.92) * 34.5;
      const angle = hash01(i, 313) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = getTerrainHeight(x, z) - 0.02;

      const s = 0.75 + hash01(i, 317) * 0.65;
      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (hash01(i, 331) - 0.5) * 0.14,
        hash01(i, 337) * Math.PI * 2,
        (hash01(i, 347) - 0.5) * 0.14
      );
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      daisyMesh.setMatrixAt(i, dummy.matrix);
    }

    daisyMesh.instanceMatrix.needsUpdate = true;
    instancedMeshes.push(daisyMesh);
    targetScene.add(daisyMesh);
  }

  function buildLowGroundMist(targetScene: THREE.Scene): void {
    mistMats = [];
    const mistGeo = new THREE.PlaneGeometry(140, 140, 1, 1);
    mistGeo.rotateX(-Math.PI * 0.5);
    geometries.push(mistGeo);

    const layers = [
      { y: 0.45, maxAlpha: 0.115, seed: 1.7, speed: 1.0 },
      { y: 0.95, maxAlpha: 0.075, seed: 5.3, speed: 0.78 },
    ];

    for (const layer of layers) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
          uFogDensity: { value: FOG_DENSITY },
          uMaxAlpha: { value: layer.maxAlpha },
          uLayerSeed: { value: layer.seed },
          uDriftSpeed: { value: layer.speed },
        },
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          varying float vFogDepth;

          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPos.xyz;
            vec4 mvPosition = viewMatrix * worldPos;
            vFogDepth = -mvPosition.z;
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          uniform float uMaxAlpha;
          uniform float uLayerSeed;
          uniform float uDriftSpeed;
          varying vec3 vWorldPos;
          varying float vFogDepth;

          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.23);
            return fract(p.x * p.y);
          }

          float noise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float amp = 0.5;
            mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
            for (int i = 0; i < 4; i++) {
              v += amp * noise2(p);
              p = rot * p * 2.03;
              amp *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 xz = vWorldPos.xz;
            vec2 windDir = vec2(0.84, 0.54);
            vec2 driftA = windDir * (uTime * 0.42 * uDriftSpeed);
            vec2 driftB = vec2(-0.52, 0.31) * (uTime * 0.24 * uDriftSpeed);

            float n1 = fbm(xz * 0.065 - driftA + uLayerSeed);
            float n2 = fbm(xz * 0.145 - driftB - uLayerSeed * 0.7);
            float density = smoothstep(0.36, 0.82, n1 * 0.66 + n2 * 0.34);

            float radialDist = length(xz);
            float farFade = 1.0 - smoothstep(30.0, 66.0, radialDist);
            float nearFade = smoothstep(1.2, 4.8, vFogDepth);

            float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
            vec3 baseMistCol = mix(uFogColor * 1.48, vec3(0.24, 0.38, 0.58), 0.32);
            vec3 mistCol = mix(baseMistCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

            float alpha = clamp(density * uMaxAlpha * nearFade * farFade * (1.0 - fogFactor * 0.45), 0.0, 0.13);
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(mistCol, alpha);
          }
        `,
      });

      materials.push(mat);
      mistMats.push(mat);

      const mistMesh = new THREE.Mesh(mistGeo, mat);
      mistMesh.position.y = layer.y;
      mistMesh.renderOrder = 1;
      targetScene.add(mistMesh);
    }
  }

  function buildFireflies(targetScene: THREE.Scene): void {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(FIREFLY_COUNT * 3);
    const seeds = new Float32Array(FIREFLY_COUNT);
    const sizes = new Float32Array(FIREFLY_COUNT);

    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const angle = hash01(i, 401) * Math.PI * 2;
      const radius = 1.6 + Math.pow(hash01(i, 409), 0.75) * 26.0;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = getTerrainHeight(x, z) + 0.35 + hash01(i, 419) * 2.8;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      seeds[i] = hash01(i, 421) * 100.0;
      sizes[i] = 0.7 + hash01(i, 431) * 0.9;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometries.push(geo);

    fireflyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uAudioLevel: { value: 0 },
        uWishSurge: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uPointerWorld: { value: new THREE.Vector3() },
        uPointerActive: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudioLevel;
        uniform float uWishSurge;
        uniform vec3 uCamPos;
        uniform vec3 uPointerWorld;
        uniform float uPointerActive;
        varying float vAlpha;
        varying float vWarmth;

        void main() {
          vec3 p = position;

          // Gentle organic drift and subtle pull toward camera
          p.x += sin(uTime * 0.45 + aSeed) * 1.15;
          p.y += sin(uTime * 0.72 + aSeed * 1.7) * 0.45 + uWishSurge * (1.8 + fract(aSeed) * 2.4);
          p.z += cos(uTime * 0.38 + aSeed * 1.3) * 1.15;

          // Gentle attraction swirl around camera
          vec3 toCam = uCamPos - p;
          float camPull = 0.14 + 0.08 * sin(uTime * 0.25 + aSeed) + uWishSurge * 0.22;
          p.xz += toCam.xz * camPull * 0.35;

          // Gentle attraction toward cursor/finger on meadow plane
          vec3 toPtr = uPointerWorld - p;
          float ptrDist = length(toPtr.xz);
          float ptrPull = exp(-ptrDist * 0.14) * uPointerActive;
          p.xz += toPtr.xz * ptrPull * 0.36;
          p.y += ptrPull * 0.38 + sin(uTime * 2.4 + aSeed) * ptrPull * 0.16;

          float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.5 + fract(aSeed) * 2.0) + aSeed * 3.1), 2.0);
          vAlpha = pulse * (0.75 + uAudioLevel * 0.85 + uWishSurge * 1.25 + ptrPull * 0.45);
          vWarmth = clamp(fract(aSeed * 1.37) * 0.6 + uWishSurge * 0.7 + ptrPull * 0.35, 0.0, 1.0);

          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          float dist = max(1.0, -mvPosition.z);
          gl_PointSize = aSize * (135.0 / dist) * uPixelRatio * (1.0 + uAudioLevel * 0.35 + uWishSurge * 0.55 + ptrPull * 0.25);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vWarmth;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          float core = smoothstep(0.5, 0.04, d);
          float hot = smoothstep(0.22, 0.0, d);
          vec3 yellowGreen = vec3(0.76, 1.0, 0.44);
          vec3 warmGold = vec3(1.0, 0.86, 0.36);
          vec3 col = mix(yellowGreen, warmGold, vWarmth);

          // HDR > 1.0 drives UnrealBloomPass glow
          vec3 finalCol = col * (core * 1.1 + hot * 1.65) * vAlpha;
          gl_FragColor = vec4(finalCol, clamp(core * vAlpha, 0.0, 1.0));
        }
      `,
    });
    materials.push(fireflyMat);

    const points = new THREE.Points(geo, fireflyMat);
    targetScene.add(points);
  }

  function buildSparkleTrail(targetScene: THREE.Scene): void {
    sparkleTrailPositions = new Float32Array(SPARKLE_TRAIL_COUNT * 3);
    sparkleTrailVelocities = new Float32Array(SPARKLE_TRAIL_COUNT * 3);
    sparkleTrailLives = new Float32Array(SPARKLE_TRAIL_COUNT);
    sparkleTrailMaxLives = new Float32Array(SPARKLE_TRAIL_COUNT);
    const seeds = new Float32Array(SPARKLE_TRAIL_COUNT);

    for (let i = 0; i < SPARKLE_TRAIL_COUNT; i++) {
      seeds[i] = hash01(i, 503);
      sparkleTrailLives[i] = 0;
      sparkleTrailMaxLives[i] = 1;
    }

    sparkleTrailGeo = new THREE.BufferGeometry();
    sparkleTrailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(sparkleTrailPositions, 3)
    );
    sparkleTrailGeo.setAttribute(
      'aLife',
      new THREE.BufferAttribute(sparkleTrailLives, 1)
    );
    sparkleTrailGeo.setAttribute(
      'aSeed',
      new THREE.BufferAttribute(seeds, 1)
    );
    geometries.push(sparkleTrailGeo);

    sparkleTrailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vLife;
        varying float vSeed;

        void main() {
          vLife = aLife;
          vSeed = aSeed;
          if (aLife <= 0.001) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          float dist = max(0.8, -mvPosition.z);
          float twinkle = 0.78 + 0.22 * sin(uTime * 11.0 + aSeed * 31.4);
          float envelope = sin(clamp(aLife, 0.0, 1.0) * 3.14159);
          gl_PointSize = (62.0 / dist) * uPixelRatio * (0.65 + 0.55 * aSeed) * envelope * twinkle;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vSeed;

        void main() {
          if (vLife <= 0.001) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          float core = smoothstep(0.36, 0.0, d);
          float starCross = exp(-abs(uv.x) * 14.0) * exp(-abs(uv.y) * 4.2)
                          + exp(-abs(uv.y) * 14.0) * exp(-abs(uv.x) * 4.2);
          float glow = core * 1.15 + starCross * 0.75;
          vec3 moonCol = vec3(0.74, 0.92, 1.0);
          vec3 goldCol = vec3(1.0, 0.90, 0.48);
          vec3 col = mix(moonCol, goldCol, vSeed);
          float alpha = clamp(vLife, 0.0, 1.0);
          gl_FragColor = vec4(col * glow * 1.55 * alpha, clamp(glow * alpha, 0.0, 1.0));
        }
      `,
    });
    materials.push(sparkleTrailMat);

    const trailPoints = new THREE.Points(sparkleTrailGeo, sparkleTrailMat);
    trailPoints.frustumCulled = false;
    targetScene.add(trailPoints);
  }

  function emitTrailSparkles(worldPos: THREE.Vector3, count: number): void {
    if (
      !sparkleTrailPositions ||
      !sparkleTrailVelocities ||
      !sparkleTrailLives ||
      !sparkleTrailMaxLives
    ) {
      return;
    }
    for (let k = 0; k < count; k++) {
      const idx = sparkleTrailWriteIdx;
      sparkleTrailWriteIdx = (sparkleTrailWriteIdx + 1) % SPARKLE_TRAIL_COUNT;

      const offsetX = (Math.random() - 0.5) * 0.42;
      const offsetZ = (Math.random() - 0.5) * 0.42;
      const px = worldPos.x + offsetX;
      const pz = worldPos.z + offsetZ;
      const py = getTerrainHeight(px, pz) + 0.14 + Math.random() * 0.28;

      sparkleTrailPositions[idx * 3] = px;
      sparkleTrailPositions[idx * 3 + 1] = py;
      sparkleTrailPositions[idx * 3 + 2] = pz;

      sparkleTrailVelocities[idx * 3] = (Math.random() - 0.5) * 0.42;
      sparkleTrailVelocities[idx * 3 + 1] = 0.35 + Math.random() * 0.52;
      sparkleTrailVelocities[idx * 3 + 2] = (Math.random() - 0.5) * 0.42;

      const maxLife = 0.65 + Math.random() * 0.5;
      sparkleTrailMaxLives[idx] = maxLife;
      sparkleTrailLives[idx] = 1.0;
    }
  }

  let goldenHaloMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  function buildGoldenDaisy(targetScene: THREE.Scene): void {
    const gx = GOLDEN_DAISY_POS.x;
    const gz = GOLDEN_DAISY_POS.z;
    const gy = getTerrainHeight(gx, gz) - 0.01;
    goldenDaisyCenter.set(gx, gy + 0.48, gz);
    goldenDaisyHitSphere.set(goldenDaisyCenter, 0.95);

    const daisyGeo = buildDaisyGeometry('#fde047', '#f59e0b');
    geometries.push(daisyGeo);

    goldenDaisyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAudioLevel: { value: 0 },
        uMoonDir: { value: moonDir },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
        uHovered: { value: 0 },
        uGoldenBurst: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        uniform float uTime;
        uniform float uAudioLevel;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        ${WIND_GLSL}

        void main() {
          vColor = color;
          vLocalY = position.y;

          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vec2 wind = computeWind(worldPos.xz, uTime + 1.4, uAudioLevel);
          float flex = clamp(position.y / 0.48, 0.0, 1.0);
          float bend = flex * flex;
          worldPos.x += wind.x * bend * 0.62;
          worldPos.z += wind.y * bend * 0.62;
          worldPos.y -= dot(wind, wind) * bend * 0.10;

          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMoonDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uHovered;
        uniform float uGoldenBurst;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        varying float vFogDepth;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 v = normalize(cameraPosition - vWorldPos);
          float moonLight = max(dot(n, normalize(uMoonDir)), 0.0);
          float skyAmbient = 0.55 + 0.25 * clamp(n.y, 0.0, 1.0);
          vec3 col = vColor * (skyAmbient + moonLight * 0.72);

          // Self-luminous golden petals (#fde047) with pulsing aura
          float isBlossom = step(0.35, vLocalY);
          float pulse = 0.85 + 0.25 * sin(uTime * 2.6);
          float rim = pow(1.0 - abs(dot(n, v)), 1.9);
          vec3 goldGlow = vec3(1.0, 0.88, 0.28);
          col += goldGlow * isBlossom * (0.42 * pulse + rim * 0.65 + uHovered * 0.55 + uGoldenBurst * 0.95);

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    materials.push(goldenDaisyMat);

    const goldenMesh = new THREE.Mesh(daisyGeo, goldenDaisyMat);
    goldenMesh.position.set(gx, gy, gz);
    goldenMesh.scale.setScalar(1.32);
    targetScene.add(goldenMesh);

    // Soft pulsing golden halo around the blossom
    const haloGeo = new THREE.PlaneGeometry(1.5, 1.5);
    geometries.push(haloGeo);

    goldenHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uHovered: { value: 0 },
        uGoldenBurst: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uHovered;
        uniform float uGoldenBurst;
        varying vec2 vUv;

        void main() {
          vec2 p = vUv - 0.5;
          float d = length(p);
          if (d > 0.5) discard;

          float pulse = 0.72 + 0.28 * sin(uTime * 2.8);
          float core = exp(-d * d * 24.0);
          float ring = exp(-pow((d - 0.27) * 14.0, 2.0)) * (0.35 + uHovered * 0.45 + uGoldenBurst * 0.85);
          float strength = (core * 0.68 + ring) * pulse * (0.65 + uHovered * 0.55 + uGoldenBurst * 1.1);
          vec3 col = mix(vec3(0.99, 0.88, 0.28), vec3(1.0, 0.96, 0.72), core);
          gl_FragColor = vec4(col * strength, clamp(strength, 0.0, 1.0));
        }
      `,
    });
    materials.push(goldenHaloMat);

    goldenHaloMesh = new THREE.Mesh(haloGeo, goldenHaloMat);
    goldenHaloMesh.position.set(gx, gy + 0.58, gz);
    targetScene.add(goldenHaloMesh);

    // Golden firefly burst particle pool
    goldenBurstPositions = new Float32Array(GOLDEN_BURST_COUNT * 3);
    goldenBurstVelocities = new Float32Array(GOLDEN_BURST_COUNT * 3);
    goldenBurstLives = new Float32Array(GOLDEN_BURST_COUNT);
    goldenBurstMaxLives = new Float32Array(GOLDEN_BURST_COUNT);
    const burstSeeds = new Float32Array(GOLDEN_BURST_COUNT);
    for (let i = 0; i < GOLDEN_BURST_COUNT; i++) {
      burstSeeds[i] = hash01(i, 611);
      goldenBurstLives[i] = 0;
      goldenBurstMaxLives[i] = 1;
    }

    goldenBurstGeo = new THREE.BufferGeometry();
    goldenBurstGeo.setAttribute('position', new THREE.BufferAttribute(goldenBurstPositions, 3));
    goldenBurstGeo.setAttribute('aLife', new THREE.BufferAttribute(goldenBurstLives, 1));
    goldenBurstGeo.setAttribute('aSeed', new THREE.BufferAttribute(burstSeeds, 1));
    geometries.push(goldenBurstGeo);

    goldenBurstMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vLife;
        varying float vSeed;

        void main() {
          vLife = aLife;
          vSeed = aSeed;
          if (aLife <= 0.001) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          float dist = max(0.8, -mvPosition.z);
          float flicker = 0.72 + 0.28 * sin(uTime * 9.0 + aSeed * 25.0);
          gl_PointSize = (115.0 / dist) * uPixelRatio * (0.6 + 0.7 * aSeed) * sin(clamp(aLife, 0.0, 1.0) * 3.14159) * flicker;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vSeed;

        void main() {
          if (vLife <= 0.001) discard;
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.02, d);
          float hot = smoothstep(0.22, 0.0, d);
          vec3 col = mix(vec3(0.99, 0.84, 0.22), vec3(1.0, 0.96, 0.65), vSeed);
          float alpha = clamp(vLife, 0.0, 1.0);
          gl_FragColor = vec4(col * (core * 1.25 + hot * 1.6) * alpha, clamp(core * alpha, 0.0, 1.0));
        }
      `,
    });
    materials.push(goldenBurstMat);

    const burstPoints = new THREE.Points(goldenBurstGeo, goldenBurstMat);
    burstPoints.frustumCulled = false;
    targetScene.add(burstPoints);
  }

  function triggerGoldenDaisyEgg(): void {
    goldenBurst = 1.0;
    wishSurge = Math.max(wishSurge, 0.85);

    if (
      goldenBurstPositions &&
      goldenBurstVelocities &&
      goldenBurstLives &&
      goldenBurstMaxLives
    ) {
      for (let i = 0; i < GOLDEN_BURST_COUNT; i++) {
        const theta = (i / GOLDEN_BURST_COUNT) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 0.9 + Math.random() * 2.4;
        const upSpeed = 1.1 + Math.random() * 2.3;

        goldenBurstPositions[i * 3] = goldenDaisyCenter.x + (Math.random() - 0.5) * 0.25;
        goldenBurstPositions[i * 3 + 1] = goldenDaisyCenter.y + Math.random() * 0.15;
        goldenBurstPositions[i * 3 + 2] = goldenDaisyCenter.z + (Math.random() - 0.5) * 0.25;

        goldenBurstVelocities[i * 3] = Math.cos(theta) * speed;
        goldenBurstVelocities[i * 3 + 1] = upSpeed;
        goldenBurstVelocities[i * 3 + 2] = Math.sin(theta) * speed;

        goldenBurstMaxLives[i] = 1.9 + Math.random() * 1.35;
        goldenBurstLives[i] = 1.0;
      }
      if (goldenBurstGeo) {
        goldenBurstGeo.attributes.position.needsUpdate = true;
        goldenBurstGeo.attributes.aLife.needsUpdate = true;
      }
    }

    ambientSynth.playWishChime();
    messageHandler?.(
      `✨ Encontraste la Margarita Dorada: Que la magia ilumine siempre tu camino, ${recipientName} ✨`
    );
  }

  function buildLiminalPortal(targetScene: THREE.Scene): void {
    const px = PORTAL_POS.x;
    const pz = PORTAL_POS.z;
    const py = getTerrainHeight(px, pz) - 0.12;

    portalCenter.set(px, py + 1.95, pz);
    portalHitSphere.set(portalCenter, 2.6);

    portalGroup = new THREE.Group();
    portalGroup.position.set(px, py, pz);
    portalGroup.lookAt(0, py, 8.5);
    targetScene.add(portalGroup);

    // Luminous cyan-silver arch frame
    const frameGeo = new THREE.TorusGeometry(1.45, 0.085, 16, 56);
    geometries.push(frameGeo);

    portalFrameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPortalPulse: { value: 0 },
        uHovered: { value: 0 },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vFogDepth;

        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPortalPulse;
        uniform float uHovered;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vFogDepth;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 v = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(n, v), 0.0), 1.8);
          float shimmer = 0.8 + 0.2 * sin(uTime * 2.2 + vWorldPos.y * 2.4);

          vec3 cyanCol = vec3(0.42, 0.92, 1.04);
          vec3 silverCol = vec3(0.86, 0.95, 1.08);
          vec3 goldAccent = vec3(1.0, 0.90, 0.55);

          vec3 col = mix(silverCol * 0.72, cyanCol * 1.42, fresnel * 0.75 + 0.25) * shimmer;
          col += goldAccent * uPortalPulse * 0.95;
          col *= 1.0 + uHovered * 0.42 + uPortalPulse * 0.75;

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          col = mix(col, uFogColor, clamp(fogFactor * 0.65, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    materials.push(portalFrameMat);

    const frameMesh = new THREE.Mesh(frameGeo, portalFrameMat);
    frameMesh.position.y = 1.95;
    frameMesh.scale.set(1.0, 1.36, 1.0);
    portalGroup.add(frameMesh);

    // Ethereal swirling mist interior
    const mistGeo = new THREE.CircleGeometry(1.42, 48);
    geometries.push(mistGeo);

    portalMistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPortalPulse: { value: 0 },
        uHovered: { value: 0 },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uFogDensity: { value: FOG_DENSITY },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vFogDepth;
        void main() {
          vUv = uv;
          vec4 mvPosition = viewMatrix * modelMatrix * vec4(position, 1.0);
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPortalPulse;
        uniform float uHovered;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec2 vUv;
        varying float vFogDepth;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += amp * noise2(p);
            p = rot * p * 2.02;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float r = length(centered);
          if (r > 1.0) discard;

          float ang = atan(centered.y, centered.x);
          vec2 swirlUv = centered * 2.2 + vec2(cos(ang + uTime * 0.45), sin(ang + uTime * 0.45)) * 0.35;
          float mist = fbm(swirlUv - vec2(0.0, uTime * 0.28));
          float rimGlow = smoothstep(0.55, 1.0, r) * 0.55;

          // Expanding cyan/gold pulse rings when activated
          float ringWave = 0.0;
          if (uPortalPulse > 0.001) {
            float waveR = fract(1.0 - uPortalPulse);
            ringWave = exp(-pow((r - waveR) * 10.0, 2.0)) * uPortalPulse * 1.45;
          }

          vec3 innerCol = mix(vec3(0.14, 0.44, 0.62), vec3(0.62, 0.94, 1.05), mist + rimGlow);
          innerCol += vec3(1.0, 0.90, 0.52) * ringWave;
          innerCol *= 1.0 + uHovered * 0.35 + uPortalPulse * 0.65;

          float fogFactor = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0), 2.0));
          innerCol = mix(innerCol, uFogColor, clamp(fogFactor * 0.55, 0.0, 1.0));

          float alpha = clamp((0.36 + mist * 0.42 + rimGlow * 0.3 + ringWave * 0.4) * (1.0 - smoothstep(0.92, 1.0, r)), 0.0, 0.92);
          gl_FragColor = vec4(innerCol, alpha);
        }
      `,
    });
    materials.push(portalMistMat);

    const mistMesh = new THREE.Mesh(mistGeo, portalMistMat);
    mistMesh.position.y = 1.95;
    mistMesh.scale.set(1.0, 1.36, 1.0);
    portalGroup.add(mistMesh);

    // Subtle outer halo + expanding pulse rings
    const haloGeo = new THREE.PlaneGeometry(5.8, 7.2);
    geometries.push(haloGeo);

    portalHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPortalPulse: { value: 0 },
        uHovered: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPortalPulse;
        uniform float uHovered;
        varying vec2 vUv;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = length(vec2(p.x * 1.15, p.y * 0.95));
          if (d > 1.0) discard;

          float aura = exp(-d * d * 4.5) * (0.34 + 0.08 * sin(uTime * 1.8) + uHovered * 0.3 + uPortalPulse * 0.65);

          float pulseRing = 0.0;
          if (uPortalPulse > 0.001) {
            float prog = 1.0 - uPortalPulse;
            float r1 = 0.35 + prog * 0.6;
            float r2 = 0.25 + fract(prog * 1.4) * 0.68;
            pulseRing += exp(-pow((d - r1) * 15.0, 2.0)) * uPortalPulse;
            pulseRing += exp(-pow((d - r2) * 18.0, 2.0)) * uPortalPulse * 0.7;
          }

          vec3 cyanCol = vec3(0.45, 0.92, 1.05);
          vec3 goldCol = vec3(1.0, 0.89, 0.52);
          vec3 col = cyanCol * aura + mix(cyanCol, goldCol, 0.55) * pulseRing * 1.35;
          float alpha = clamp(aura + pulseRing, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    materials.push(portalHaloMat);

    const haloMesh = new THREE.Mesh(haloGeo, portalHaloMat);
    haloMesh.position.set(0, 1.95, -0.05);
    portalGroup.add(haloMesh);

    // Ascending cyan & gold particles around portal
    portalParticlePositions = new Float32Array(PORTAL_PARTICLE_COUNT * 3);
    portalParticleVelocities = new Float32Array(PORTAL_PARTICLE_COUNT * 3);
    portalParticleLives = new Float32Array(PORTAL_PARTICLE_COUNT);
    portalParticleMaxLives = new Float32Array(PORTAL_PARTICLE_COUNT);
    const pSeeds = new Float32Array(PORTAL_PARTICLE_COUNT);
    for (let i = 0; i < PORTAL_PARTICLE_COUNT; i++) {
      pSeeds[i] = hash01(i, 709);
      portalParticleLives[i] = 0;
      portalParticleMaxLives[i] = 1;
    }

    portalParticleGeo = new THREE.BufferGeometry();
    portalParticleGeo.setAttribute('position', new THREE.BufferAttribute(portalParticlePositions, 3));
    portalParticleGeo.setAttribute('aLife', new THREE.BufferAttribute(portalParticleLives, 1));
    portalParticleGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeeds, 1));
    geometries.push(portalParticleGeo);

    portalParticleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vLife;
        varying float vSeed;

        void main() {
          vLife = aLife;
          vSeed = aSeed;
          if (aLife <= 0.001) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPosition.z);
          float twinkle = 0.72 + 0.28 * sin(uTime * 8.0 + aSeed * 20.0);
          gl_PointSize = (220.0 / dist) * uPixelRatio * (0.7 + 0.65 * aSeed) * sin(clamp(aLife, 0.0, 1.0) * 3.14159) * twinkle;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vSeed;

        void main() {
          if (vLife <= 0.001) discard;
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.04, d);
          vec3 cyanCol = vec3(0.45, 0.94, 1.05);
          vec3 goldCol = vec3(1.0, 0.89, 0.48);
          vec3 col = mix(cyanCol, goldCol, step(0.52, vSeed));
          float alpha = clamp(vLife, 0.0, 1.0);
          gl_FragColor = vec4(col * core * 1.9 * alpha, clamp(core * alpha, 0.0, 1.0));
        }
      `,
    });
    materials.push(portalParticleMat);

    const portalPoints = new THREE.Points(portalParticleGeo, portalParticleMat);
    portalPoints.frustumCulled = false;
    targetScene.add(portalPoints);
  }

  function triggerPortalEgg(): void {
    portalPulse = 1.0;

    if (
      portalParticlePositions &&
      portalParticleVelocities &&
      portalParticleLives &&
      portalParticleMaxLives
    ) {
      for (let i = 0; i < PORTAL_PARTICLE_COUNT; i++) {
        const angle = (i / PORTAL_PARTICLE_COUNT) * Math.PI * 2 + Math.random() * 0.5;
        const rad = 0.4 + Math.random() * 1.5;

        portalParticlePositions[i * 3] = portalCenter.x + Math.cos(angle) * rad;
        portalParticlePositions[i * 3 + 1] = portalCenter.y - 1.4 + Math.random() * 2.2;
        portalParticlePositions[i * 3 + 2] = portalCenter.z + Math.sin(angle) * rad;

        portalParticleVelocities[i * 3] = Math.cos(angle) * (0.35 + Math.random() * 0.75);
        portalParticleVelocities[i * 3 + 1] = 1.3 + Math.random() * 2.1;
        portalParticleVelocities[i * 3 + 2] = Math.sin(angle) * (0.35 + Math.random() * 0.75);

        portalParticleMaxLives[i] = 1.8 + Math.random() * 1.4;
        portalParticleLives[i] = 1.0;
      }
      if (portalParticleGeo) {
        portalParticleGeo.attributes.position.needsUpdate = true;
        portalParticleGeo.attributes.aLife.needsUpdate = true;
      }
    }

    ambientSynth.playWishChime();
    messageHandler?.(
      `✦ El Portal de Invierno susurra un deseo de paz y asombro para ti, ${recipientName} ✦`
    );
  }

  function updateRayFromPointer(ev: PointerEvent): boolean {
    if (!canvasEl || !camera) return false;
    const rect = canvasEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    return true;
  }

  function hitTestEasterEggs(): 'daisy' | 'portal' | null {
    if (raycaster.ray.intersectsSphere(goldenDaisyHitSphere)) {
      return 'daisy';
    }
    if (raycaster.ray.intersectsSphere(portalHitSphere)) {
      return 'portal';
    }
    return null;
  }

  function projectPointerOntoMeadow(): void {
    if (raycaster.ray.intersectPlane(meadowPlane, hitTmp)) {
      const distSq = hitTmp.x * hitTmp.x + hitTmp.z * hitTmp.z;
      if (distSq <= 55 * 55) {
        pointerWorld.copy(hitTmp);
      } else {
        const len = Math.sqrt(distSq);
        pointerWorld.set((hitTmp.x / len) * 55, 0, (hitTmp.z / len) * 55);
      }
      pointerWorld.y = getTerrainHeight(pointerWorld.x, pointerWorld.z);
      pointerTargetActive = 1.0;
    } else {
      pointerTargetActive = 0.18;
    }
  }

  function handlePointerMove(ev: PointerEvent): void {
    if (!updateRayFromPointer(ev)) return;
    projectPointerOntoMeadow();

    if (pointerTargetActive > 0.5) {
      emitTrailSparkles(pointerWorld, 2);
    }

    hoveredEgg = hitTestEasterEggs();
    if (canvasEl) {
      canvasEl.style.cursor = hoveredEgg ? 'pointer' : '';
    }
  }

  function handlePointerDown(ev: PointerEvent): void {
    pointerDownPos = { x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId };
    if (!updateRayFromPointer(ev)) return;
    projectPointerOntoMeadow();
    if (pointerTargetActive > 0.5) {
      emitTrailSparkles(pointerWorld, 5);
    }
    hoveredEgg = hitTestEasterEggs();
    if (canvasEl) {
      canvasEl.style.cursor = hoveredEgg ? 'pointer' : '';
    }
  }

  function handlePointerUp(ev: PointerEvent): void {
    const down = pointerDownPos;
    if (down && down.pointerId === ev.pointerId) {
      pointerDownPos = null;
      const moveDist = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      if (moveDist < 8 && updateRayFromPointer(ev)) {
        const hitEgg = hitTestEasterEggs();
        if (hitEgg === 'daisy') {
          triggerGoldenDaisyEgg();
          return;
        }
        if (hitEgg === 'portal') {
          triggerPortalEgg();
          return;
        }
        if (raycaster.ray.direction.y > 0.04) {
          spawnShootingStarInDirection(raycaster.ray.direction);
          ambientSynth.playSparkleNote(5);
        }
      }
    }
  }

  function handlePointerLeave(): void {
    pointerTargetActive = 0;
    pointerDownPos = null;
    hoveredEgg = null;
    if (canvasEl) {
      canvasEl.style.cursor = '';
    }
  }

  function buildLights(targetScene: THREE.Scene): void {
    const hemi = new THREE.HemisphereLight('#3b5998', '#091815', 0.65);
    targetScene.add(hemi);

    const moonLight = new THREE.DirectionalLight('#c7ddff', 1.1);
    moonLight.position.copy(moonDir).multiplyScalar(60);
    targetScene.add(moonLight);
  }

  return {
    id: 'liminalField',
    rendererType: 'webgl',

    init(targetCanvas: HTMLCanvasElement, nextRecipientName: string): void {
      elapsed = 0;
      wishSurge = 0;
      goldenBurst = 0;
      portalPulse = 0;
      pointerTargetActive = 0;
      pointerActive = 0;
      pointerDownPos = null;
      hoveredEgg = null;
      sparkleEmitTimer = 0;
      nextAutoShootingStar = 2.6;

      canvasEl = targetCanvas;
      recipientName = nextRecipientName.trim() || 'ti';

      const isMobile = detectMobileDevice();
      grassCount = isMobile ? MOBILE_GRASS_COUNT : DESKTOP_GRASS_COUNT;
      daisyCount = isMobile ? MOBILE_DAISY_COUNT : DESKTOP_DAISY_COUNT;

      renderer = new THREE.WebGLRenderer({
        canvas: targetCanvas,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      scene = new THREE.Scene();
      scene.background = new THREE.Color(FOG_COLOR_HEX);
      scene.fog = new THREE.FogExp2(FOG_COLOR_HEX, FOG_DENSITY);

      camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 260);
      camera.position.set(0, 1.55, 8.5);
      camera.lookAt(autoLookTarget);

      controls = new OrbitControls(camera, targetCanvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.055;
      controls.enablePan = false;
      controls.minDistance = 2.4;
      controls.maxDistance = 28.0;
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = Math.PI * 0.485;
      controls.target.set(0, 1.1, -6.0);
      controls.enabled = cameraMode === 'free';

      buildLights(scene);
      buildSkyDome(scene);
      buildShootingStars(scene);
      buildTerrain(scene);
      buildPineForestHorizon(scene);
      buildGrassField(scene, grassCount);
      buildDaisyField(scene, daisyCount);
      buildLowGroundMist(scene);
      buildFireflies(scene);
      buildSparkleTrail(scene);
      buildGoldenDaisy(scene);
      buildLiminalPortal(scene);

      targetCanvas.addEventListener('pointermove', handlePointerMove);
      targetCanvas.addEventListener('pointerdown', handlePointerDown);
      targetCanvas.addEventListener('pointerup', handlePointerUp);
      targetCanvas.addEventListener('pointerleave', handlePointerLeave);
      targetCanvas.addEventListener('pointercancel', handlePointerLeave);

      composer = new EffectComposer(renderer);
      renderPass = new RenderPass(scene, camera);
      bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.46, 0.52, 0.72);
      outputPass = new OutputPass();
      filmPass = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uTime: { value: 0 },
          uGrainIntensity: { value: 0.025 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          uniform float uTime;
          uniform float uGrainIntensity;
          varying vec2 vUv;

          float grainHash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
          }

          void main() {
            vec4 tex = texture2D(tDiffuse, vUv);
            vec2 jitter = vec2(fract(uTime * 17.3) * 419.0, fract(uTime * 31.7) * 283.0);
            float n = grainHash(gl_FragCoord.xy + jitter);
            float grain = (n - 0.5) * 2.0 * uGrainIntensity;

            vec2 centered = vUv - 0.5;
            float distSq = dot(centered, centered);
            float vignette = smoothstep(0.72, 0.18, distSq);

            vec3 col = tex.rgb * mix(0.84, 1.0, vignette) + grain;
            gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
          }
        `,
      });

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
      composer.addPass(filmPass);
    },

    resize(nextW: number, nextH: number, nextDpr: number): void {
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      dpr = Math.max(1, nextDpr);

      if (camera) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
      if (renderer) {
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
      }
      if (composer) {
        composer.setPixelRatio(dpr);
        composer.setSize(width, height);
      }
      if (bloomPass) {
        bloomPass.setSize(width, height);
      }
      if (fireflyMat) {
        fireflyMat.uniforms.uPixelRatio.value = dpr;
      }
      if (sparkleTrailMat) {
        sparkleTrailMat.uniforms.uPixelRatio.value = dpr;
      }
      if (goldenBurstMat) {
        goldenBurstMat.uniforms.uPixelRatio.value = dpr;
      }
      if (portalParticleMat) {
        portalParticleMat.uniforms.uPixelRatio.value = dpr;
      }
    },

    setMessageHandler(handler: (message: string) => void): void {
      messageHandler = handler;
    },

    setCameraMode(mode: CameraMode): void {
      cameraMode = mode;
      if (!controls || !camera) return;

      if (mode === 'free') {
        // Aim OrbitControls smoothly around current look direction without jarring jump
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        controls.target.copy(camera.position).addScaledVector(forward, 9.0);
        controls.target.y = Math.max(getTerrainHeight(controls.target.x, controls.target.z) + 0.8, controls.target.y);
        controls.enabled = true;
        controls.update();
      } else {
        controls.enabled = false;
      }
    },

    setAudioLevel(level: number): void {
      audioLevel = clamp(level, 0, 1);
    },

    triggerWish(): void {
      wishSurge = 1.0;
      spawnShootingStar(true, -1);
      spawnShootingStar(false, 1);
    },

    update(dt: number, totalElapsed: number): void {
      elapsed = totalElapsed;
      smoothedAudio = lerp(smoothedAudio, audioLevel, Math.min(1, dt * 8));
      wishSurge = Math.max(0, wishSurge - dt * 0.42);
      goldenBurst = Math.max(0, goldenBurst - dt * 0.45);
      portalPulse = Math.max(0, portalPulse - dt * 0.48);

      pointerTargetActive = Math.max(0, pointerTargetActive - dt * 0.42);
      pointerActive = lerp(pointerActive, pointerTargetActive, Math.min(1, dt * 8.5));

      if (pointerTargetActive > 0.65) {
        sparkleEmitTimer += dt;
        if (sparkleEmitTimer >= 0.055) {
          sparkleEmitTimer = 0;
          emitTrailSparkles(pointerWorld, 1);
        }
      }

      // Periodic natural shooting stars
      if (elapsed >= nextAutoShootingStar) {
        spawnShootingStar(false, 0);
        nextAutoShootingStar = elapsed + 5.5 + Math.random() * 5.0;
      }

      // Animate shooting star streaks
      if (camera) {
        for (const s of shootingStars) {
          if (!s.active) continue;
          s.progress += dt / s.duration;
          if (s.progress >= 1) {
            s.active = false;
            s.mesh.visible = false;
            continue;
          }
          const t = s.progress;
          const pos = new THREE.Vector3().lerpVectors(s.start, s.end, t);
          const dir = new THREE.Vector3().subVectors(s.end, s.start).normalize();
          const len = 14 + Math.sin(t * Math.PI) * 14;

          s.mesh.position.copy(pos);
          // Orient streak length along trajectory and face camera across width
          const toCam = new THREE.Vector3().subVectors(camera.position, pos).normalize();
          const side = new THREE.Vector3().crossVectors(dir, toCam).normalize();
          const up = new THREE.Vector3().crossVectors(side, dir).normalize();
          const basis = new THREE.Matrix4().makeBasis(dir, up, side);
          s.mesh.quaternion.setFromRotationMatrix(basis);
          s.mesh.scale.set(len, 1.35, 1);
          s.mesh.material.uniforms.uAlpha.value = Math.sin(t * Math.PI);
        }
      }

      // Animate cursor/touch magic sparkle trail
      if (
        sparkleTrailGeo &&
        sparkleTrailPositions &&
        sparkleTrailVelocities &&
        sparkleTrailLives &&
        sparkleTrailMaxLives
      ) {
        let anyTrailDirty = false;
        for (let i = 0; i < SPARKLE_TRAIL_COUNT; i++) {
          const life = sparkleTrailLives[i];
          if (life <= 0) continue;
          anyTrailDirty = true;
          const nextLife = Math.max(0, life - dt / sparkleTrailMaxLives[i]);
          sparkleTrailLives[i] = nextLife;
          if (nextLife > 0) {
            const idx3 = i * 3;
            sparkleTrailPositions[idx3] += sparkleTrailVelocities[idx3] * dt;
            sparkleTrailPositions[idx3 + 1] += sparkleTrailVelocities[idx3 + 1] * dt;
            sparkleTrailPositions[idx3 + 2] += sparkleTrailVelocities[idx3 + 2] * dt;
            sparkleTrailVelocities[idx3] *= 1 - Math.min(1, dt * 1.8);
            sparkleTrailVelocities[idx3 + 2] *= 1 - Math.min(1, dt * 1.8);
          }
        }
        if (anyTrailDirty) {
          sparkleTrailGeo.attributes.position.needsUpdate = true;
          sparkleTrailGeo.attributes.aLife.needsUpdate = true;
        }
      }

      // Animate Golden Daisy firefly burst particles
      if (
        goldenBurstGeo &&
        goldenBurstPositions &&
        goldenBurstVelocities &&
        goldenBurstLives &&
        goldenBurstMaxLives
      ) {
        let anyBurstDirty = false;
        for (let i = 0; i < GOLDEN_BURST_COUNT; i++) {
          const life = goldenBurstLives[i];
          if (life <= 0) continue;
          anyBurstDirty = true;
          const nextLife = Math.max(0, life - dt / goldenBurstMaxLives[i]);
          goldenBurstLives[i] = nextLife;
          if (nextLife > 0) {
            const idx3 = i * 3;
            goldenBurstPositions[idx3] += goldenBurstVelocities[idx3] * dt;
            goldenBurstPositions[idx3 + 1] += goldenBurstVelocities[idx3 + 1] * dt;
            goldenBurstPositions[idx3 + 2] += goldenBurstVelocities[idx3 + 2] * dt;
            goldenBurstVelocities[idx3] *= 1 - Math.min(1, dt * 1.4);
            goldenBurstVelocities[idx3 + 1] -= dt * 0.85;
            goldenBurstVelocities[idx3 + 2] *= 1 - Math.min(1, dt * 1.4);
          }
        }
        if (anyBurstDirty) {
          goldenBurstGeo.attributes.position.needsUpdate = true;
          goldenBurstGeo.attributes.aLife.needsUpdate = true;
        }
      }

      // Animate Liminal Portal ascending particles
      if (
        portalParticleGeo &&
        portalParticlePositions &&
        portalParticleVelocities &&
        portalParticleLives &&
        portalParticleMaxLives
      ) {
        let anyPortalDirty = false;
        for (let i = 0; i < PORTAL_PARTICLE_COUNT; i++) {
          const life = portalParticleLives[i];
          if (life <= 0) continue;
          anyPortalDirty = true;
          const nextLife = Math.max(0, life - dt / portalParticleMaxLives[i]);
          portalParticleLives[i] = nextLife;
          if (nextLife > 0) {
            const idx3 = i * 3;
            portalParticlePositions[idx3] += portalParticleVelocities[idx3] * dt;
            portalParticlePositions[idx3 + 1] += portalParticleVelocities[idx3 + 1] * dt;
            portalParticlePositions[idx3 + 2] += portalParticleVelocities[idx3 + 2] * dt;
          }
        }
        if (anyPortalDirty) {
          portalParticleGeo.attributes.position.needsUpdate = true;
          portalParticleGeo.attributes.aLife.needsUpdate = true;
        }
      }

      // Camera handling
      if (camera) {
        if (cameraMode === 'auto') {
          const cx = Math.sin(elapsed * 0.16) * 1.9;
          const cz = 8.6 + Math.cos(elapsed * 0.13) * 1.3;
          const groundY = getTerrainHeight(cx, cz);
          const cy = groundY + 1.48 + Math.sin(elapsed * 0.34) * 0.11;
          camera.position.set(cx, cy, cz);

          autoLookTarget.set(
            6.5 + Math.sin(elapsed * 0.11) * 3.2,
            4.6 + Math.cos(elapsed * 0.21) * 0.6,
            -38.0
          );
          camera.lookAt(autoLookTarget);
        } else if (controls) {
          controls.update();
          const minCamY = getTerrainHeight(camera.position.x, camera.position.z) + 0.45;
          if (camera.position.y < minCamY) {
            camera.position.y = minCamY;
          }
        }
      }

      if (goldenHaloMesh && camera) {
        goldenHaloMesh.quaternion.copy(camera.quaternion);
      }

      // Update shader uniforms
      if (skyMat) {
        skyMat.uniforms.uTime.value = elapsed;
        skyMat.uniforms.uAudioLevel.value = smoothedAudio;
        skyMat.uniforms.uWishGlow.value = wishSurge;
      }
      if (terrainMat) {
        terrainMat.uniforms.uTime.value = elapsed;
        terrainMat.uniforms.uWishGlow.value = wishSurge;
      }
      if (grassMat) {
        grassMat.uniforms.uTime.value = elapsed;
        grassMat.uniforms.uAudioLevel.value = smoothedAudio;
      }
      if (daisyMat) {
        daisyMat.uniforms.uTime.value = elapsed;
        daisyMat.uniforms.uAudioLevel.value = smoothedAudio;
        daisyMat.uniforms.uPointerWorld.value.copy(pointerWorld);
        daisyMat.uniforms.uPointerActive.value = pointerActive;
      }
      for (const mistMat of mistMats) {
        mistMat.uniforms.uTime.value = elapsed;
      }
      if (fireflyMat && camera) {
        fireflyMat.uniforms.uTime.value = elapsed;
        fireflyMat.uniforms.uAudioLevel.value = smoothedAudio;
        fireflyMat.uniforms.uWishSurge.value = wishSurge;
        fireflyMat.uniforms.uCamPos.value.copy(camera.position);
        fireflyMat.uniforms.uPointerWorld.value.copy(pointerWorld);
        fireflyMat.uniforms.uPointerActive.value = pointerActive;
      }
      if (sparkleTrailMat) {
        sparkleTrailMat.uniforms.uTime.value = elapsed;
      }
      if (goldenDaisyMat) {
        goldenDaisyMat.uniforms.uTime.value = elapsed;
        goldenDaisyMat.uniforms.uAudioLevel.value = smoothedAudio;
        goldenDaisyMat.uniforms.uHovered.value = hoveredEgg === 'daisy' ? 1 : 0;
        goldenDaisyMat.uniforms.uGoldenBurst.value = goldenBurst;
      }
      if (goldenHaloMat) {
        goldenHaloMat.uniforms.uTime.value = elapsed;
        goldenHaloMat.uniforms.uHovered.value = hoveredEgg === 'daisy' ? 1 : 0;
        goldenHaloMat.uniforms.uGoldenBurst.value = goldenBurst;
      }
      if (goldenBurstMat) {
        goldenBurstMat.uniforms.uTime.value = elapsed;
      }
      if (portalFrameMat) {
        portalFrameMat.uniforms.uTime.value = elapsed;
        portalFrameMat.uniforms.uPortalPulse.value = portalPulse;
        portalFrameMat.uniforms.uHovered.value = hoveredEgg === 'portal' ? 1 : 0;
      }
      if (portalMistMat) {
        portalMistMat.uniforms.uTime.value = elapsed;
        portalMistMat.uniforms.uPortalPulse.value = portalPulse;
        portalMistMat.uniforms.uHovered.value = hoveredEgg === 'portal' ? 1 : 0;
      }
      if (portalHaloMat) {
        portalHaloMat.uniforms.uTime.value = elapsed;
        portalHaloMat.uniforms.uPortalPulse.value = portalPulse;
        portalHaloMat.uniforms.uHovered.value = hoveredEgg === 'portal' ? 1 : 0;
      }
      if (portalParticleMat) {
        portalParticleMat.uniforms.uTime.value = elapsed;
      }
      if (filmPass) {
        filmPass.uniforms.uTime.value = elapsed;
      }
    },

    render(): void {
      if (composer) {
        composer.render();
      } else if (renderer && scene && camera) {
        renderer.render(scene, camera);
      }
    },

    destroy(): void {
      if (canvasEl) {
        canvasEl.removeEventListener('pointermove', handlePointerMove);
        canvasEl.removeEventListener('pointerdown', handlePointerDown);
        canvasEl.removeEventListener('pointerup', handlePointerUp);
        canvasEl.removeEventListener('pointerleave', handlePointerLeave);
        canvasEl.removeEventListener('pointercancel', handlePointerLeave);
        canvasEl.style.cursor = '';
        canvasEl = null;
      }

      if (controls) {
        controls.dispose();
        controls = null;
      }
      for (const im of instancedMeshes) {
        im.dispose();
      }
      instancedMeshes.length = 0;

      for (const geo of geometries) {
        geo.dispose();
      }
      geometries.length = 0;

      for (const mat of materials) {
        mat.dispose();
      }
      materials.length = 0;

      if (bloomPass) {
        bloomPass.dispose();
        bloomPass = null;
      }
      if (outputPass) {
        outputPass.dispose();
        outputPass = null;
      }
      if (filmPass) {
        filmPass.dispose();
        filmPass = null;
      }
      if (renderPass) {
        renderPass.dispose();
        renderPass = null;
      }
      if (composer) {
        composer.dispose();
        composer = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }

      shootingStars = [];
      mistMats = [];
      skyMat = null;
      terrainMat = null;
      pineMat = null;
      grassMat = null;
      daisyMat = null;
      fireflyMat = null;
      sparkleTrailGeo = null;
      sparkleTrailMat = null;
      sparkleTrailPositions = null;
      sparkleTrailVelocities = null;
      sparkleTrailLives = null;
      sparkleTrailMaxLives = null;
      goldenHaloMesh = null;
      goldenDaisyMat = null;
      goldenHaloMat = null;
      goldenBurstGeo = null;
      goldenBurstMat = null;
      goldenBurstPositions = null;
      goldenBurstVelocities = null;
      goldenBurstLives = null;
      goldenBurstMaxLives = null;
      portalGroup = null;
      portalFrameMat = null;
      portalMistMat = null;
      portalHaloMat = null;
      portalParticleGeo = null;
      portalParticleMat = null;
      portalParticlePositions = null;
      portalParticleVelocities = null;
      portalParticleLives = null;
      portalParticleMaxLives = null;
      messageHandler = null;
      pointerDownPos = null;
      hoveredEgg = null;
      camera = null;
      scene = null;
    },
  };
}
