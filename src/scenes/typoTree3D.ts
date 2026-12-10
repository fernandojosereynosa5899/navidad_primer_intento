import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CameraMode, SceneEngine } from '../types/scene';

interface TierSpec {
  yBottom: number;
  yTop: number;
  rBottom: number;
  rTop: number;
}

const TIERS: readonly TierSpec[] = [
  { yBottom: 2.94, yTop: 4.54, rBottom: 0.9, rTop: 0.04 },
  { yBottom: 1.66, yTop: 3.36, rBottom: 1.34, rTop: 0.32 },
  { yBottom: 0.44, yTop: 2.16, rBottom: 1.78, rTop: 0.54 },
];

const STAR_Y = 4.86;
const HORIZON_HEX = '#0c1830';
const TREE_STAR_COUNT = 4800;
const SKY_STAR_COUNT = 950;
const SNOW_COUNT = 420;
const FOUNTAIN_COUNT = 540;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash(i: number, salt: number): number {
  let n = Math.imul(i ^ salt, 0x27d4eb2d);
  n = (n ^ (n >>> 15)) >>> 0;
  n = Math.imul(n, 0x85ebca6b) >>> 0;
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function easeOutElastic(t: number): number {
  const x = clamp(t, 0, 1);
  if (x === 0 || x === 1) return x;
  const c4 = (2 * Math.PI) / 3.2;
  return Math.pow(2, -9 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
}

function tierRadiusAtY(y: number): number {
  let best = 0.08;
  for (let i = 0; i < TIERS.length; i++) {
    const t = TIERS[i];
    if (y >= t.yBottom && y <= t.yTop) {
      const f = (y - t.yBottom) / (t.yTop - t.yBottom);
      const r = t.rBottom + (t.rTop - t.rBottom) * f;
      if (r > best) best = r;
    }
  }
  return best;
}

function createCrystalStarGeometry(outerR: number, innerR: number, depth: number, points: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const total = points * 2;
  const front: [number, number, number] = [0, 0, depth];
  const back: [number, number, number] = [0, 0, -depth];
  const ring: [number, number, number][] = [];

  for (let i = 0; i < total; i++) {
    const a = (i / total) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    ring.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }

  for (let i = 0; i < total; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % total];
    positions.push(...front, ...a, ...b);
    positions.push(...back, ...b, ...a);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function createTypographyTexture(recipientName: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const safeName = (recipientName || 'AMIGO').trim().toUpperCase();
    const label = `FELIZ NAVIDAD 2026  •  ${safeName}`;

    // Subtle dark glass pill backing behind letters for crisp legibility over floor glow
    const bgGrad = ctx.createRadialGradient(700, 108, 40, 700, 108, 660);
    bgGrad.addColorStop(0, 'rgba(5, 10, 24, 0.72)');
    bgGrad.addColorStop(0.68, 'rgba(5, 10, 24, 0.36)');
    bgGrad.addColorStop(1, 'rgba(5, 10, 24, 0.0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 18, 1400, 185);

    // Delicate golden hairline & star accent above/below
    const lineGrad = ctx.createLinearGradient(140, 0, 1260, 0);
    lineGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
    lineGrad.addColorStop(0.2, 'rgba(250, 204, 21, 0.55)');
    lineGrad.addColorStop(0.5, 'rgba(254, 243, 199, 0.92)');
    lineGrad.addColorStop(0.8, 'rgba(250, 204, 21, 0.55)');
    lineGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = lineGrad;
    ctx.fillRect(140, 44, 1120, 2);
    ctx.fillRect(200, 160, 1000, 1.5);

    // Fit font size dynamically for long names
    let fontSize = 54;
    const fontFamily = '"Cinzel", "Playfair Display", Georgia, "Times New Roman", serif';
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    while (ctx.measureText(label).width > 1220 && fontSize > 26) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px ${fontFamily}`;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Golden outer glow
    ctx.save();
    ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.fillText(label, 700, 104);
    ctx.restore();

    // Metallic gold gradient text
    const textGrad = ctx.createLinearGradient(0, 70, 0, 138);
    textGrad.addColorStop(0, '#fffef2');
    textGrad.addColorStop(0.38, '#fde047');
    textGrad.addColorStop(0.72, '#f59e0b');
    textGrad.addColorStop(1, '#fef3c7');
    ctx.fillStyle = textGrad;
    ctx.fillText(label, 700, 104);

    // Crisp rim stroke
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255, 251, 235, 0.55)';
    ctx.strokeText(label, 700, 104);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

function createTypographyReflectionTexture(recipientName: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const safeName = (recipientName || 'AMIGO').trim().toUpperCase();
    const label = `FELIZ NAVIDAD 2026  •  ${safeName}`;

    let fontSize = 54;
    const fontFamily = '"Cinzel", "Playfair Display", Georgia, "Times New Roman", serif';
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    while (ctx.measureText(label).width > 1220 && fontSize > 26) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px ${fontFamily}`;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Vertically mirrored, softly blurred golden reflection
    ctx.save();
    ctx.translate(700, 120);
    ctx.scale(1, -1);
    if ('filter' in ctx) {
      ctx.filter = 'blur(4px)';
    }
    ctx.shadowColor = 'rgba(251, 191, 36, 0.72)';
    ctx.shadowBlur = 20;

    const grad = ctx.createLinearGradient(0, -40, 0, 40);
    grad.addColorStop(0, 'rgba(253, 224, 71, 0.20)');
    grad.addColorStop(0.5, 'rgba(250, 204, 21, 0.78)');
    grad.addColorStop(1, 'rgba(254, 240, 138, 0.95)');
    ctx.fillStyle = grad;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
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

export function createTypoTree3DEngine(): SceneEngine {
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let controls: OrbitControls | null = null;

  // Dynamic uniforms
  let skyUniforms: {
    uTime: { value: number };
    uHorizonColor: { value: THREE.Color };
    uAudio: { value: number };
  } | null = null;
  let skyStarUniforms: { uTime: { value: number }; uPixelRatio: { value: number } } | null = null;
  let skyConstellationStarUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;
  let skyConstellationLineUniforms: {
    uTime: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;
  let ringDustUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let snowUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let veilUniforms: {
    uTime: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;
  let tierStarsUniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;
  let ribbonUniforms: {
    uTime: { value: number };
    uGrowth: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;
  let fountainUniforms: {
    uWishAge: { value: number };
    uPixelRatio: { value: number };
    uAudio: { value: number };
  } | null = null;
  let floorGlowUniforms: {
    uTime: { value: number };
    uAudio: { value: number };
    uWishAge: { value: number };
  } | null = null;

  // Scene objects animated per frame
  interface GiftItem {
    group: THREE.Group;
    reflGroup: THREE.Group;
    startDelay: number;
    baseScale: number;
  }
  interface OrbitalRingItem {
    tiltGroup: THREE.Group;
    spinGroup: THREE.Group;
    radius: number;
    spinSpeed: number;
  }
  interface OrbitalMoonItem {
    mesh: THREE.Mesh;
    orbitRadius: number;
    baseAngle: number;
    speed: number;
    bobPhase: number;
  }
  interface OrbitalCrystalItem {
    mesh: THREE.Mesh;
    orbitRadius: number;
    baseAngle: number;
    speed: number;
    bobPhase: number;
    spinSpeed: number;
  }
  interface CometItem {
    group: THREE.Group;
    headMat: THREE.MeshBasicMaterial;
    haloUniforms: { uOpacity: { value: number } };
    tailUniforms: { uTime: { value: number }; uOpacity: { value: number } };
    inFlight: boolean;
    pendingDelay: number;
    age: number;
    duration: number;
    nextSpawnAt: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    arcHeight: number;
  }
  let gifts: GiftItem[] = [];
  let orbitalRings: OrbitalRingItem[] = [];
  let orbitalMoons: OrbitalMoonItem[] = [];
  let orbitalCrystals: OrbitalCrystalItem[] = [];
  let comets: CometItem[] = [];
  let reflectionGroup: THREE.Group | null = null;
  let starGroup: THREE.Group | null = null;
  let starRaysGroup: THREE.Group | null = null;
  let starCoreMat: THREE.MeshStandardMaterial | null = null;
  let starLight: THREE.PointLight | null = null;
  let bannerGroup: THREE.Group | null = null;
  let bannerMesh: THREE.Mesh | null = null;
  let bannerReflGroup: THREE.Group | null = null;
  let bannerReflMesh: THREE.Mesh | null = null;
  let constellationLinesMat: THREE.LineBasicMaterial | null = null;

  // Runtime state
  let pixelRatio = 1;
  let targetAudio = 0;
  let smoothAudio = 0;
  let wishAge = 99;
  const cometPos = new THREE.Vector3();
  const cometVel = new THREE.Vector3();
  const cometLook = new THREE.Vector3();

  function applyResponsiveCamera(width: number, height: number): void {
    if (!camera || !controls) return;
    const aspect = width / Math.max(1, height);
    camera.aspect = aspect;

    const baseFov = 46;
    if (aspect < 0.8) {
      camera.fov = Math.min(72, baseFov + (0.8 - aspect) * 58);
      controls.target.set(0, 2.25, 0);
      if (bannerMesh) {
        bannerMesh.scale.setScalar(0.84);
      }
      if (bannerReflMesh) {
        bannerReflMesh.scale.setScalar(0.84);
      }
    } else {
      camera.fov = baseFov;
      controls.target.set(0, 2.38, 0);
      if (bannerMesh) {
        bannerMesh.scale.setScalar(1.0);
      }
      if (bannerReflMesh) {
        bannerReflMesh.scale.setScalar(1.0);
      }
    }
    camera.updateProjectionMatrix();
  }

  function buildNightSky(targetScene: THREE.Scene, skyStarCount: number, snowCount: number): void {
    const domeGeo = new THREE.SphereGeometry(42, 32, 24);
    skyUniforms = {
      uTime: { value: 0 },
      uHorizonColor: { value: new THREE.Color(HORIZON_HEX) },
      uAudio: { value: 0 },
    };
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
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
        uniform float uAudio;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);

          float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
          float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
          float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
          float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
          float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
          float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
          float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
          float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

          float nx00 = mix(n000, n100, f.x);
          float nx10 = mix(n010, n110, f.x);
          float nx01 = mix(n001, n101, f.x);
          float nx11 = mix(n011, n111, f.x);

          float nxy0 = mix(nx00, nx10, f.y);
          float nxy1 = mix(nx01, nx11, f.y);

          return mix(nxy0, nxy1, f.z);
        }

        float fbm(vec3 p) {
          float val = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            val += amp * noise3(p);
            p = p * 2.04 + vec3(13.7, 7.3, 19.1);
            amp *= 0.5;
          }
          return val;
        }

        void main() {
          vec3 dir = normalize(vWorldPos);
          float yNorm = dir.y;
          float h = dir.y * 0.5 + 0.5;

          vec3 midCol = mix(uHorizonColor, vec3(0.004, 0.010, 0.032), 0.45);
          vec3 zenithCol = vec3(0.0015, 0.0035, 0.011);
          vec3 col = mix(uHorizonColor, midCol, smoothstep(0.04, 0.34, yNorm));
          col = mix(col, zenithCol, smoothstep(0.34, 0.88, yNorm));

          // Preserve exact blend to uHorizonColor for h <= 0.56; volumetric FBM nebulae above
          float vaultMask = smoothstep(0.56, 0.74, h);
          if (vaultMask > 0.001) {
            vec3 flow = vec3(uTime * 0.018, -uTime * 0.012, uTime * 0.015);
            vec3 q = dir * 2.5 + flow;
            float nBase = fbm(q);
            float nWarp = fbm(q * 1.45 + vec3(nBase * 1.8, -nBase * 1.3, nBase * 1.1));
            float nFine = fbm(q * 2.7 - flow * 1.5 + vec3(nWarp * 1.35));

            float bandAxis = dot(dir, normalize(vec3(0.45, 0.62, -0.38)));
            float bandMask = exp(-pow(bandAxis - 0.16, 2.0) * 4.0);
            float cloudMask = smoothstep(0.30, 0.78, nBase * 0.58 + nWarp * 0.42) * (0.46 + 0.74 * bandMask);

            vec3 colViolet = vec3(0.24, 0.06, 0.42);
            vec3 colCosmicBlue = vec3(0.04, 0.16, 0.48);
            vec3 colCyan = vec3(0.05, 0.56, 0.68);
            vec3 colGoldDust = vec3(0.74, 0.48, 0.12);

            vec3 neb = mix(colCosmicBlue, colViolet, smoothstep(0.28, 0.72, nBase));
            float cyanRidges = smoothstep(0.45, 0.80, nWarp) * smoothstep(0.38, 0.74, nFine);
            neb = mix(neb, colCyan, cyanRidges * 0.68);

            float goldVeins = pow(smoothstep(0.54, 0.86, nFine), 1.55) * (0.35 + 0.65 * bandMask);
            neb += colGoldDust * goldVeins * 0.42;

            float breath = 0.84 + 0.16 * sin(uTime * 0.42 + nBase * 4.5) + uAudio * 0.12;
            col += neb * cloudMask * vaultMask * breath * 0.36;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    targetScene.add(new THREE.Mesh(domeGeo, domeMat));

    const positions = new Float32Array(skyStarCount * 3);
    const colors = new Float32Array(skyStarCount * 3);
    const sizes = new Float32Array(skyStarCount);
    const phases = new Float32Array(skyStarCount);
    const depthAlphas = new Float32Array(skyStarCount);

    const colIce = new THREE.Color('#bae6fd');
    const colGold = new THREE.Color('#fde68a');
    const colWhite = new THREE.Color('#e2e8f0');

    for (let i = 0; i < skyStarCount; i++) {
      const theta = hash(i, 21) * Math.PI * 2;
      const phi = Math.acos(clamp(hash(i, 22) * 0.9 + 0.05, -1, 1));
      const r = 24 + hash(i, 23) * 14;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) + 1.4;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const pick = hash(i, 24);
      const c = pick > 0.68 ? colGold : pick > 0.35 ? colIce : colWhite;
      const br = 0.55 + 0.45 * hash(i, 25);
      colors[i * 3] = c.r * br;
      colors[i * 3 + 1] = c.g * br;
      colors[i * 3 + 2] = c.b * br;

      sizes[i] = 1.0 + Math.pow(hash(i, 26), 1.8) * 2.1;
      phases[i] = hash(i, 27) * Math.PI * 2;
      const depthNorm = 1.0 - (r - 24) / 14;
      depthAlphas[i] = 0.24 + depthNorm * 0.61;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    starGeo.setAttribute('aDepthAlpha', new THREE.BufferAttribute(depthAlphas, 1));

    skyStarUniforms = {
      uTime: skyUniforms.uTime,
      uPixelRatio: { value: pixelRatio },
    };

    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: skyStarUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aDepthAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          float twinkle = 0.72 + 0.28 * sin(uTime * 1.7 + aPhase);
          vAlpha = clamp(aDepthAlpha * twinkle, 0.20, 0.85);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (18.0 / max(1.0, -mvPosition.z)), 1.0, 3.2);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float crisp = smoothstep(0.5, 0.04, d);
          gl_FragColor = vec4(vColor, crisp * vAlpha);
        }
      `,
    });

    const skyStarsPts = new THREE.Points(starGeo, starMat);
    skyStarsPts.renderOrder = -2;
    targetScene.add(skyStarsPts);

    // Subtle 3D snow / stardust layer across multiple depths (no giant bokeh)
    const snowPos = new Float32Array(snowCount * 3);
    const snowParams = new Float32Array(snowCount * 3);
    const snowSizes = new Float32Array(snowCount);
    const snowOpacities = new Float32Array(snowCount);

    for (let i = 0; i < snowCount; i++) {
      const ang = hash(i, 41) * Math.PI * 2;
      const rad = 1.6 + Math.pow(hash(i, 42), 0.75) * 13.5;
      snowPos[i * 3] = Math.cos(ang) * rad;
      snowPos[i * 3 + 1] = 0.15 + hash(i, 43) * 8.4;
      snowPos[i * 3 + 2] = Math.sin(ang) * rad;

      snowParams[i * 3] = 0.16 + hash(i, 44) * 0.34; // fall speed
      snowParams[i * 3 + 1] = hash(i, 45) * Math.PI * 2; // sway phase
      snowParams[i * 3 + 2] = 0.08 + hash(i, 46) * 0.24; // sway amplitude

      const depthFactor = 1.0 - (rad - 1.6) / 13.5;
      snowSizes[i] = 1.2 + hash(i, 47) * 2.8;
      snowOpacities[i] = clamp(0.15 + depthFactor * 0.34 + hash(i, 48) * 0.08, 0.15, 0.55);
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    snowGeo.setAttribute('aParam', new THREE.BufferAttribute(snowParams, 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
    snowGeo.setAttribute('aOpacity', new THREE.BufferAttribute(snowOpacities, 1));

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
        attribute vec3 aParam;
        attribute float aSize;
        attribute float aOpacity;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying float vAlpha;
        void main() {
          float ySpan = 8.4;
          float yPos = 0.15 + mod(position.y - uTime * aParam.x + ySpan * 100.0, ySpan);
          float swayX = sin(uTime * 0.72 + aParam.y) * aParam.z;
          float swayZ = cos(uTime * 0.58 + aParam.y * 1.3) * aParam.z;
          vec3 pos = vec3(position.x + swayX, yPos, position.z + swayZ);

          float edgeFade = smoothstep(0.15, 0.85, yPos) * smoothstep(8.55, 7.2, yPos);
          vAlpha = clamp(aOpacity * edgeFade * (0.92 + uAudio * 0.14), 0.0, 0.55);

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (9.5 / max(1.5, -mvPosition.z)), 1.2, 4.2);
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
          float flake = smoothstep(0.5, 0.08, d);
          gl_FragColor = vec4(0.86, 0.93, 1.0, flake * vAlpha);
        }
      `,
    });

    const snowPts = new THREE.Points(snowGeo, snowMat);
    snowPts.frustumCulled = false;
    snowPts.renderOrder = 4;
    targetScene.add(snowPts);
  }

  function buildSkyConstellations(targetScene: THREE.Scene): void {
    interface SkyConstellationSpec {
      azimuth: number;
      elev: number;
      radius: number;
      pts: [number, number][];
      edges: [number, number][];
    }

    const constellations: SkyConstellationSpec[] = [
      // 1. Orion
      {
        azimuth: 0.35,
        elev: 0.56,
        radius: 31,
        pts: [
          [-0.14, 0.16],
          [0.13, 0.15],
          [-0.06, 0.01],
          [0.0, 0.0],
          [0.06, -0.01],
          [-0.12, -0.17],
          [0.13, -0.15],
        ],
        edges: [
          [0, 1],
          [0, 2],
          [1, 4],
          [2, 3],
          [3, 4],
          [2, 5],
          [4, 6],
          [5, 6],
        ],
      },
      // 2. Cassiopeia
      {
        azimuth: 1.16,
        elev: 0.72,
        radius: 33,
        pts: [
          [-0.18, 0.04],
          [-0.09, -0.06],
          [0.0, 0.05],
          [0.09, -0.05],
          [0.18, 0.07],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
        ],
      },
      // 3. Ursa Major
      {
        azimuth: 1.96,
        elev: 0.52,
        radius: 30,
        pts: [
          [-0.18, 0.08],
          [-0.11, 0.03],
          [-0.04, 0.02],
          [0.03, 0.04],
          [0.04, -0.06],
          [0.15, -0.07],
          [0.16, 0.04],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 5],
          [5, 6],
          [6, 3],
        ],
      },
      // 4. Cygnus
      {
        azimuth: 2.74,
        elev: 0.66,
        radius: 34,
        pts: [
          [0.0, 0.17],
          [0.0, 0.03],
          [0.0, -0.16],
          [-0.15, 0.04],
          [0.15, 0.04],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [3, 1],
          [1, 4],
        ],
      },
      // 5. Lyra
      {
        azimuth: 3.52,
        elev: 0.58,
        radius: 32,
        pts: [
          [-0.08, 0.14],
          [0.02, 0.06],
          [0.09, -0.02],
          [-0.01, -0.11],
          [-0.08, -0.03],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 1],
        ],
      },
      // 6. Corona Borealis
      {
        azimuth: 4.30,
        elev: 0.74,
        radius: 35,
        pts: [
          [-0.16, 0.08],
          [-0.11, -0.02],
          [-0.04, -0.07],
          [0.04, -0.07],
          [0.11, -0.02],
          [0.16, 0.08],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 5],
        ],
      },
      // 7. Triangulum Geometric
      {
        azimuth: 5.06,
        elev: 0.54,
        radius: 29,
        pts: [
          [0.0, 0.15],
          [-0.14, -0.10],
          [0.14, -0.10],
          [0.0, -0.02],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 0],
          [0, 3],
          [1, 3],
          [2, 3],
        ],
      },
      // 8. Aquila Kite
      {
        azimuth: 5.82,
        elev: 0.64,
        radius: 33,
        pts: [
          [0.0, 0.15],
          [-0.11, 0.03],
          [0.0, -0.13],
          [0.11, 0.03],
          [0.0, 0.03],
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [0, 2],
          [1, 3],
        ],
      },
    ];

    const starPositions: number[] = [];
    const starColors: number[] = [];
    const starSizes: number[] = [];
    const starPhases: number[] = [];
    const starConstIds: number[] = [];

    const linePositions: number[] = [];
    const lineColors: number[] = [];
    const lineProgress: number[] = [];
    const lineSegIdx: number[] = [];
    const lineConstIds: number[] = [];

    const worldUp = new THREE.Vector3(0, 1, 0);
    const centerDir = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const upVec = new THREE.Vector3();
    const ptDir = new THREE.Vector3();

    const anchorCyan = new THREE.Color('#7dd3fc');
    const anchorGold = new THREE.Color('#fde68a');
    const anchorWhite = new THREE.Color('#f8fafc');
    const lineCyan = new THREE.Color('#38bdf8');
    const lineGold = new THREE.Color('#fbbf24');

    for (let c = 0; c < constellations.length; c++) {
      const spec = constellations[c];
      centerDir.set(
        Math.cos(spec.elev) * Math.sin(spec.azimuth),
        Math.sin(spec.elev),
        Math.cos(spec.elev) * Math.cos(spec.azimuth),
      ).normalize();

      rightVec.crossVectors(worldUp, centerDir).normalize();
      upVec.crossVectors(centerDir, rightVec).normalize();

      const worldPts: THREE.Vector3[] = [];
      for (let p = 0; p < spec.pts.length; p++) {
        const [lx, ly] = spec.pts[p];
        ptDir
          .copy(centerDir)
          .addScaledVector(rightVec, lx)
          .addScaledVector(upVec, ly)
          .normalize();
        const wp = ptDir.clone().multiplyScalar(spec.radius);
        wp.y += 1.2;
        worldPts.push(wp);

        starPositions.push(wp.x, wp.y, wp.z);
        const cPick = hash(c * 31 + p, 501);
        const col = cPick > 0.62 ? anchorGold : cPick > 0.28 ? anchorCyan : anchorWhite;
        starColors.push(col.r, col.g, col.b);
        starSizes.push(3.6 + hash(c * 31 + p, 502) * 2.2);
        starPhases.push(hash(c * 31 + p, 503) * Math.PI * 2);
        starConstIds.push(c);
      }

      const lCol = c % 2 === 0 ? lineCyan : lineGold;
      for (let e = 0; e < spec.edges.length; e++) {
        const [ia, ib] = spec.edges[e];
        const pa = worldPts[ia];
        const pb = worldPts[ib];
        linePositions.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
        lineColors.push(lCol.r, lCol.g, lCol.b, lCol.r, lCol.g, lCol.b);
        lineProgress.push(0.0, 1.0);
        lineSegIdx.push(e, e);
        lineConstIds.push(c, c);
      }
    }

    const cStarGeo = new THREE.BufferGeometry();
    cStarGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    cStarGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(starColors, 3));
    cStarGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(starSizes, 1));
    cStarGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(starPhases, 1));
    cStarGeo.setAttribute('aConstId', new THREE.Float32BufferAttribute(starConstIds, 1));

    skyConstellationStarUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };

    const cStarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: skyConstellationStarUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aConstId;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudio;
        uniform float uWishAge;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float cycle = mod(uTime * 0.45, 8.0);
          float dConst = min(abs(cycle - aConstId), 8.0 - abs(cycle - aConstId));
          float turnGlow = exp(-dConst * dConst * 1.45);
          float wishBoost = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge)) * exp(-uWishAge * 0.85);
          float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + aPhase);

          vColor = aColor * (0.85 + turnGlow * 0.45 + wishBoost * 0.40 + uAudio * 0.16);
          vAlpha = clamp(twinkle * (0.58 + turnGlow * 0.36 + wishBoost * 0.25), 0.25, 0.96);

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (1.0 + turnGlow * 0.35 + uAudio * 0.15) * uPixelRatio * (20.0 / max(1.0, -mvPosition.z)), 2.2, 8.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float core = smoothstep(0.32, 0.02, d);
          float crossRay = exp(-abs(uv.x) * 18.0) * exp(-abs(uv.y) * 5.0) + exp(-abs(uv.y) * 18.0) * exp(-abs(uv.x) * 5.0);
          float shape = clamp(core + crossRay * 0.55 * smoothstep(0.5, 0.08, d), 0.0, 1.0);
          gl_FragColor = vec4(vColor, shape * vAlpha);
        }
      `,
    });

    const cStarPts = new THREE.Points(cStarGeo, cStarMat);
    cStarPts.renderOrder = -1;
    targetScene.add(cStarPts);

    const cLineGeo = new THREE.BufferGeometry();
    cLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    cLineGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(lineColors, 3));
    cLineGeo.setAttribute('aProgress', new THREE.Float32BufferAttribute(lineProgress, 1));
    cLineGeo.setAttribute('aSegIdx', new THREE.Float32BufferAttribute(lineSegIdx, 1));
    cLineGeo.setAttribute('aConstId', new THREE.Float32BufferAttribute(lineConstIds, 1));

    skyConstellationLineUniforms = {
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };

    const cLineMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: skyConstellationLineUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aProgress;
        attribute float aSegIdx;
        attribute float aConstId;
        varying vec3 vColor;
        varying float vProgress;
        varying float vSegIdx;
        varying float vConstId;
        void main() {
          vColor = aColor;
          vProgress = aProgress;
          vSegIdx = aSegIdx;
          vConstId = aConstId;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uAudio;
        uniform float uWishAge;
        varying vec3 vColor;
        varying float vProgress;
        varying float vSegIdx;
        varying float vConstId;
        void main() {
          float cycle = mod(uTime * 0.45, 8.0);
          float dConst = min(abs(cycle - vConstId), 8.0 - abs(cycle - vConstId));
          float turnGlow = exp(-dConst * dConst * 1.45);

          float travel = mod(uTime * 0.72 - vSegIdx * 0.19, 1.35);
          float pulseWave = exp(-pow((vProgress - travel) * 5.2, 2.0));
          float wishBoost = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge)) * exp(-uWishAge * 0.85);

          float alpha = clamp(0.11 + turnGlow * (0.20 + pulseWave * 0.34) + wishBoost * 0.28 + uAudio * 0.12, 0.0, 0.72);
          vec3 col = mix(vColor, vec3(1.0, 0.96, 0.82), pulseWave * turnGlow * 0.55 + wishBoost * 0.35);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const cLines = new THREE.LineSegments(cLineGeo, cLineMat);
    cLines.renderOrder = -1;
    targetScene.add(cLines);
  }

  function buildOrbitalRingsAndCrystals(targetScene: THREE.Scene, ringDustCount: number): void {
    orbitalRings = [];
    orbitalMoons = [];
    orbitalCrystals = [];

    interface OrbitSpec {
      centerY: number;
      radius: number;
      tiltX: number;
      tiltZ: number;
      spinSpeed: number;
    }

    const orbitSpecs: OrbitSpec[] = [
      { centerY: 2.48, radius: 2.42, tiltX: 0.30, tiltZ: 0.22, spinSpeed: 0.14 },
      { centerY: 2.66, radius: 2.82, tiltX: -0.26, tiltZ: -0.34, spinSpeed: -0.11 },
    ];

    const ringGoldMat = new THREE.MeshStandardMaterial({
      color: '#fde68a',
      emissive: '#b45309',
      emissiveIntensity: 0.52,
      metalness: 0.90,
      roughness: 0.18,
      transparent: true,
      opacity: 0.72,
    });

    ringDustUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const ringDustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: ringDustUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float twinkle = 0.60 + 0.40 * sin(uTime * 2.6 + aPhase);
          vColor = aColor * (0.85 + uAudio * 0.25);
          vAlpha = clamp(twinkle * 0.72, 0.15, 0.85);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (9.0 / max(1.2, -mvPosition.z)), 1.2, 4.8);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.06, d);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
    });

    const colDustGold = new THREE.Color('#fde68a');
    const colDustCyan = new THREE.Color('#7dd3fc');
    const colDustWhite = new THREE.Color('#fef9c3');

    for (let rIdx = 0; rIdx < orbitSpecs.length; rIdx++) {
      const spec = orbitSpecs[rIdx];
      const tiltGroup = new THREE.Group();
      tiltGroup.position.set(0, spec.centerY, 0);
      tiltGroup.rotation.set(spec.tiltX, 0, spec.tiltZ);
      targetScene.add(tiltGroup);

      const spinGroup = new THREE.Group();
      tiltGroup.add(spinGroup);

      const torusGeo = new THREE.TorusGeometry(spec.radius, 0.008, 12, 160);
      const torusMesh = new THREE.Mesh(torusGeo, ringGoldMat);
      torusMesh.rotation.x = Math.PI / 2;
      torusMesh.renderOrder = 3;
      spinGroup.add(torusMesh);

      const dPos = new Float32Array(ringDustCount * 3);
      const dCol = new Float32Array(ringDustCount * 3);
      const dSize = new Float32Array(ringDustCount);
      const dPhase = new Float32Array(ringDustCount);

      for (let i = 0; i < ringDustCount; i++) {
        const seedBase = rIdx * 1000 + i;
        const ang = hash(seedBase, 601) * Math.PI * 2;
        const rad = spec.radius + (hash(seedBase, 602) - 0.5) * 0.24;
        dPos[i * 3] = Math.cos(ang) * rad;
        dPos[i * 3 + 1] = (hash(seedBase, 603) - 0.5) * 0.08;
        dPos[i * 3 + 2] = Math.sin(ang) * rad;

        const pick = hash(seedBase, 604);
        const col = pick > 0.48 ? colDustGold : pick > 0.20 ? colDustWhite : colDustCyan;
        dCol[i * 3] = col.r;
        dCol[i * 3 + 1] = col.g;
        dCol[i * 3 + 2] = col.b;

        dSize[i] = 1.4 + Math.pow(hash(seedBase, 605), 1.5) * 2.4;
        dPhase[i] = hash(seedBase, 606) * Math.PI * 2;
      }

      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dCol, 3));
      dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
      dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhase, 1));

      const dustPts = new THREE.Points(dustGeo, ringDustMat);
      dustPts.renderOrder = 3;
      spinGroup.add(dustPts);

      orbitalRings.push({
        tiltGroup,
        spinGroup,
        radius: spec.radius,
        spinSpeed: spec.spinSpeed,
      });
    }

    // 3 small luminous satin moons (silver / warm gold / moonstone)
    const moonDefs = [
      { ringIdx: 0, radius: 0.082, color: '#f1f5f9', emissive: '#93c5fd', baseAngle: 0.6, speed: 0.24 },
      { ringIdx: 1, radius: 0.072, color: '#fef08a', emissive: '#f59e0b', baseAngle: 2.8, speed: -0.20 },
      { ringIdx: 0, radius: 0.062, color: '#ede9fe', emissive: '#c4b5fd', baseAngle: 3.74, speed: 0.24 },
    ];

    for (let m = 0; m < moonDefs.length; m++) {
      const def = moonDefs[m];
      const ring = orbitalRings[def.ringIdx];
      const moonGeo = new THREE.SphereGeometry(def.radius, 22, 16);
      const moonMat = new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.emissive,
        emissiveIntensity: 0.44,
        metalness: 0.42,
        roughness: 0.24,
      });
      const moonMesh = new THREE.Mesh(moonGeo, moonMat);
      moonMesh.renderOrder = 3;
      ring.tiltGroup.add(moonMesh);

      orbitalMoons.push({
        mesh: moonMesh,
        orbitRadius: ring.radius,
        baseAngle: def.baseAngle,
        speed: def.speed,
        bobPhase: m * 2.1,
      });
    }

    // 8 floating octahedral crystals orbiting smoothly along both rings
    const crystalGeo = new THREE.OctahedronGeometry(0.068, 0);
    const crystalPalettes = [
      { color: '#67e8f9', emissive: '#0e7490' },
      { color: '#fde68a', emissive: '#b45309' },
      { color: '#6ee7b7', emissive: '#047857' },
      { color: '#ddd6fe', emissive: '#6d28d9' },
    ];

    for (let c = 0; c < 8; c++) {
      const ringIdx = c < 4 ? 0 : 1;
      const localIdx = c % 4;
      const ring = orbitalRings[ringIdx];
      const pal = crystalPalettes[c % crystalPalettes.length];

      const crystalMat = new THREE.MeshStandardMaterial({
        color: pal.color,
        emissive: pal.emissive,
        emissiveIntensity: 0.36,
        metalness: 0.82,
        roughness: 0.12,
      });

      const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
      crystalMesh.scale.set(0.78, 1.38, 0.78);
      crystalMesh.renderOrder = 3;
      ring.tiltGroup.add(crystalMesh);

      const baseAngle = (localIdx / 4) * Math.PI * 2 + ringIdx * 0.42 + 0.25;
      orbitalCrystals.push({
        mesh: crystalMesh,
        orbitRadius: ring.radius + (c % 2 === 0 ? 0.05 : -0.05),
        baseAngle,
        speed: ringIdx === 0 ? 0.18 : -0.15,
        bobPhase: c * 0.85,
        spinSpeed: 0.9 + (c % 3) * 0.35,
      });
    }
  }

  function buildComets(targetScene: THREE.Scene): void {
    comets = [];
    const headGeo = new THREE.SphereGeometry(0.055, 12, 10);
    const haloGeo = new THREE.SphereGeometry(0.15, 12, 10);
    const tailGeo = new THREE.CylinderGeometry(0.072, 0.004, 3.2, 12, 1, true);
    tailGeo.translate(0, -1.6, 0);
    tailGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const headMat = new THREE.MeshBasicMaterial({
        color: '#fffbeb',
        transparent: true,
        opacity: 1.0,
        toneMapped: false,
        fog: false,
      });
      const headMesh = new THREE.Mesh(headGeo, headMat);
      headMesh.renderOrder = 4;
      group.add(headMesh);

      const haloUniforms = { uOpacity: { value: 0 } };
      const haloMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: haloUniforms,
        vertexShader: /* glsl */ `
          varying vec3 vNormalV;
          varying vec3 vViewDirV;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormalV = normalize(normalMatrix * normal);
            vViewDirV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          varying vec3 vNormalV;
          varying vec3 vViewDirV;
          void main() {
            float rim = pow(clamp(abs(dot(normalize(vNormalV), normalize(vViewDirV))), 0.0, 1.0), 2.2);
            gl_FragColor = vec4(1.0, 0.92, 0.72, rim * uOpacity * 0.85);
          }
        `,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.renderOrder = 4;
      group.add(haloMesh);

      const tailUniforms = {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      };
      const tailMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: tailUniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float along = clamp(vUv.y, 0.0, 1.0);
            float streak = pow(along, 2.1);
            float shimmer = 0.84 + 0.16 * sin(along * 18.0 - uTime * 14.0);
            vec3 tailCol = mix(vec3(0.28, 0.78, 1.0), vec3(1.0, 0.95, 0.80), pow(along, 1.5));
            float a = streak * shimmer * uOpacity * 0.88;
            if (a < 0.005) discard;
            gl_FragColor = vec4(tailCol, a);
          }
        `,
      });
      const tailMesh = new THREE.Mesh(tailGeo, tailMat);
      tailMesh.renderOrder = 4;
      group.add(tailMesh);

      targetScene.add(group);
      comets.push({
        group,
        headMat,
        haloUniforms,
        tailUniforms,
        inFlight: false,
        pendingDelay: -1,
        age: 0,
        duration: 2.2,
        nextSpawnAt: 1.6 + i * 4.4,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        arcHeight: 1.0,
      });
    }
  }

  function launchComet(comet: CometItem, idx: number, currentElapsed: number): void {
    const camAzimuth = camera ? Math.atan2(camera.position.x, camera.position.z) : 0;
    const backAzimuth = camAzimuth + Math.PI;
    const sweepDir = (idx % 2 === 0 ? 1 : -1) * (hash(Math.floor(currentElapsed * 10) + idx, 801) > 0.35 ? 1 : -1);
    const span = 0.85 + hash(idx + Math.floor(currentElapsed * 7), 802) * 0.32;
    const azA = backAzimuth - sweepDir * span;
    const azB = backAzimuth + sweepDir * span;

    const rA = 13.0 + hash(idx, 803) * 4.5;
    const rB = 12.5 + hash(idx + 3, 804) * 4.5;
    const yA = 7.4 + hash(idx + Math.floor(currentElapsed), 805) * 2.4;
    const yB = 5.4 + hash(idx + 5, 806) * 2.0;

    comet.startPos.set(Math.sin(azA) * rA, yA, Math.cos(azA) * rA);
    comet.endPos.set(Math.sin(azB) * rB, yB, Math.cos(azB) * rB);
    comet.arcHeight = 0.85 + hash(idx, 807) * 0.9;
    comet.duration = 1.9 + hash(idx, 808) * 0.65;
    comet.age = 0;
    comet.inFlight = true;
    comet.pendingDelay = -1;
    comet.group.visible = true;
  }

  function buildCrystalTiersAndConstellations(
    targetScene: THREE.Scene,
    treeStarCount: number,
    isMobile: boolean,
  ): void {
    // Sleek dark metallic/crystal trunk
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.18, 0.68, 24);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#1e1b2e',
      emissive: '#3b2614',
      emissiveIntensity: 0.32,
      metalness: 0.82,
      roughness: 0.24,
    });
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.34;
    targetScene.add(trunk);

    // Ultra-soft circular emerald volumetric veil (48 radial segments, no polygonal cones/edges)
    veilUniforms = {
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };

    const veilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: veilUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDirW = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        uniform float uAudio;
        uniform float uWishAge;
        void main() {
          vec3 n = normalize(vNormalW);
          if (!gl_FrontFacing) n = -n;
          vec3 v = normalize(vViewDirW);
          float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 1.65);
          float edgeFeather = smoothstep(0.0, 0.16, ndv);
          float verticalFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);

          float hNorm = clamp((vWorldPos.y - 0.44) / 4.10, 0.0, 1.0);
          vec3 emeraldDeep = vec3(0.02, 0.38, 0.22);
          vec3 emeraldMint = vec3(0.08, 0.66, 0.38);
          vec3 col = mix(emeraldDeep, emeraldMint, 0.32 + 0.30 * sin(hNorm * 4.2 + uTime * 0.4));

          float wishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
          float auroraY = 0.25 + uWishAge * 1.85;
          float auroraBand = exp(-pow((vWorldPos.y - auroraY) * 2.4, 2.0)) * wishWave;
          col += vec3(0.95, 0.78, 0.28) * auroraBand * 0.55;
          col += vec3(0.28, 0.88, 0.56) * fresnel * 0.22;
          col *= (1.0 + uAudio * 0.14);

          float alpha = clamp((mix(0.08, 0.18, fresnel) + auroraBand * 0.06) * edgeFeather * verticalFade, 0.0, 0.18);
          if (alpha <= 0.005) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    for (let k = 0; k < TIERS.length; k++) {
      const spec = TIERS[k];
      const h = spec.yTop - spec.yBottom;
      const veilGeo = new THREE.CylinderGeometry(spec.rTop, spec.rBottom, h, 48, 1, true);
      const veilMesh = new THREE.Mesh(veilGeo, veilMat);
      veilMesh.position.y = spec.yBottom + h * 0.5;
      veilMesh.renderOrder = 3;
      targetScene.add(veilMesh);
    }

    // ~4,800 fine constellation particles across the 3 tiers (~65% on mobile)
    const starPos = new Float32Array(treeStarCount * 3);
    const reflStarPos = new Float32Array(treeStarCount * 3);
    const starCol = new Float32Array(treeStarCount * 3);
    const starSize = new Float32Array(treeStarCount);
    const starPhase = new Float32Array(treeStarCount);

    const emeraldDeep = new THREE.Color('#059669');
    const emeraldMid = new THREE.Color('#10b981');
    const emeraldBright = new THREE.Color('#22c55e');
    const mintTip = new THREE.Color('#6ee7b7');
    const goldWarm = new THREE.Color('#fbbf24');
    const goldSpark = new THREE.Color('#fef08a');

    const tierWeights = [0.24, 0.34, 0.42];
    const tierCounts = [
      Math.round(treeStarCount * tierWeights[0]),
      Math.round(treeStarCount * tierWeights[1]),
      treeStarCount - Math.round(treeStarCount * tierWeights[0]) - Math.round(treeStarCount * tierWeights[1]),
    ];
    const sizeBoost = isMobile ? 1.14 : 1.0;

    let idx = 0;
    for (let k = 0; k < TIERS.length; k++) {
      const spec = TIERS[k];
      const count = tierCounts[k];
      for (let i = 0; i < count; i++) {
        // Keep particles away from the very top vertex so the star stays crisp
        const rawU = Math.pow(hash(idx, 101), 0.78);
        const u = k === 0 ? rawU * 0.90 : rawU;
        const y = spec.yBottom + u * (spec.yTop - spec.yBottom);
        const coneR = spec.rBottom + (spec.rTop - spec.rBottom) * u;
        const shellBias = 0.84 + 0.18 * hash(idx, 102);
        const r = coneR * shellBias;
        const ang = hash(idx, 103) * Math.PI * 2;

        const px = Math.cos(ang) * r;
        const pz = Math.sin(ang) * r;

        starPos[idx * 3] = px;
        starPos[idx * 3 + 1] = y;
        starPos[idx * 3 + 2] = pz;

        reflStarPos[idx * 3] = px;
        reflStarPos[idx * 3 + 1] = y * -0.42;
        reflStarPos[idx * 3 + 2] = pz;

        const cPick = hash(idx, 104);
        const col =
          cPick < 0.24
            ? emeraldDeep
            : cPick < 0.48
              ? emeraldMid
              : cPick < 0.68
                ? emeraldBright
                : cPick < 0.82
                  ? mintTip
                  : cPick < 0.94
                    ? goldWarm
                    : goldSpark;
        starCol[idx * 3] = col.r;
        starCol[idx * 3 + 1] = col.g;
        starCol[idx * 3 + 2] = col.b;

        starSize[idx] = (1.4 + Math.pow(hash(idx, 105), 1.65) * 2.4) * sizeBoost;
        starPhase[idx] = hash(idx, 106) * Math.PI * 2;
        idx++;
      }
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(starCol, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));

    tierStarsUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };

    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: tierStarsUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAudio;
        uniform float uWishAge;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float twinkle = 0.65 + 0.35 * sin(uTime * 3.1 + aPhase);
          float wishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
          float auroraY = 0.25 + uWishAge * 1.85;
          float auroraBoost = exp(-pow((position.y - auroraY) * 2.2, 2.0)) * wishWave;
          float sparkBoost = step(0.88, aColor.r) * step(0.85, aColor.g) * 0.20;

          vColor = mix(aColor, vec3(1.0, 0.94, 0.68), auroraBoost * 0.60) * (0.86 + sparkBoost + uAudio * 0.16 + auroraBoost * 0.32);
          vAlpha = clamp(twinkle * (0.80 + auroraBoost * 0.18), 0.22, 0.96);

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (1.0 + uAudio * 0.16 + auroraBoost * 0.28) * uPixelRatio * (8.0 / max(1.5, -mvPosition.z)), 1.4, 5.2);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.08, d);
          float a = glow * vAlpha;
          if (a < 0.06) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });

    const treeStars = new THREE.Points(starGeo, starMat);
    treeStars.renderOrder = 3;
    targetScene.add(treeStars);

    // Inverted blurred reflection of tree particles below the floor (y < 0)
    if (reflectionGroup) {
      const reflStarGeo = new THREE.BufferGeometry();
      reflStarGeo.setAttribute('position', new THREE.BufferAttribute(reflStarPos, 3));
      reflStarGeo.setAttribute('aColor', new THREE.BufferAttribute(starCol.slice(), 3));
      reflStarGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize.slice(), 1));
      reflStarGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase.slice(), 1));

      const reflStarMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        uniforms: tierStarsUniforms,
        vertexShader: /* glsl */ `
          attribute vec3 aColor;
          attribute float aSize;
          attribute float aPhase;
          uniform float uTime;
          uniform float uPixelRatio;
          uniform float uAudio;
          uniform float uWishAge;
          varying vec3 vColor;
          varying float vAlpha;
          varying vec3 vWorldPos;
          void main() {
            float twinkle = 0.65 + 0.35 * sin(uTime * 3.1 + aPhase);
            float wishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
            float origY = -position.y / 0.42;
            float auroraY = 0.25 + uWishAge * 1.85;
            float auroraBoost = exp(-pow((origY - auroraY) * 2.2, 2.0)) * wishWave;

            float expFade = exp(position.y * 3.0);
            vColor = mix(aColor, vec3(1.0, 0.94, 0.68), auroraBoost * 0.55) * (0.90 + uAudio * 0.14);
            vAlpha = clamp(twinkle * 0.09 * expFade * (1.0 + auroraBoost * 0.30), 0.0, 0.12);

            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mvPosition = viewMatrix * wp;
            gl_PointSize = clamp(aSize * 1.45 * uPixelRatio * (8.2 / max(1.5, -mvPosition.z)), 1.8, 8.2);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vAlpha;
          varying vec3 vWorldPos;
          void main() {
            if (cameraPosition.y <= 0.0) discard;
            float tFloor = cameraPosition.y / max(0.001, cameraPosition.y - vWorldPos.y);
            vec2 floorXZ = mix(cameraPosition.xz, vWorldPos.xz, tFloor);
            if (length(floorXZ) > 24.0) discard;

            vec2 uv = gl_PointCoord - vec2(0.5);
            float d = length(uv);
            if (d > 0.5) discard;
            float softBlur = pow(smoothstep(0.5, 0.0, d), 1.5);
            float a = softBlur * vAlpha;
            if (a < 0.004) discard;
            gl_FragColor = vec4(vColor, a);
          }
        `,
      });

      const treeReflPts = new THREE.Points(reflStarGeo, reflStarMat);
      treeReflPts.renderOrder = 1;
      reflectionGroup.add(treeReflPts);
    }

    // Fine constellation line network connecting ~340 stellar nodes across the 3 tiers
    const lineVerts: number[] = [];
    const lineColors: number[] = [];
    const anchorCounts = [86, 114, 140]; // 340 total stellar nodes
    const colLineEmerald = new THREE.Color('#34d399');
    const colLineGold = new THREE.Color('#fbbf24');

    for (let k = 0; k < TIERS.length; k++) {
      const spec = TIERS[k];
      const anchors: { pos: THREE.Vector3; col: THREE.Color }[] = [];
      const anchorCount = anchorCounts[k];
      for (let i = 0; i < anchorCount; i++) {
        const uMax = k === 0 ? 0.82 : 0.88;
        const u = 0.06 + uMax * hash(k * 1000 + i, 201);
        const y = spec.yBottom + u * (spec.yTop - spec.yBottom);
        const r = (spec.rBottom + (spec.rTop - spec.rBottom) * u) * 1.008;
        const ang = hash(k * 1000 + i, 202) * Math.PI * 2;
        const isGold = hash(k * 1000 + i, 203) > 0.65;
        anchors.push({
          pos: new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r),
          col: isGold ? colLineGold : colLineEmerald,
        });
      }

      const maxDist = 0.46 + k * 0.08;
      for (let i = 0; i < anchors.length; i++) {
        let links = 0;
        for (let j = i + 1; j < anchors.length && links < 3; j++) {
          const d = anchors[i].pos.distanceTo(anchors[j].pos);
          if (d < maxDist) {
            lineVerts.push(anchors[i].pos.x, anchors[i].pos.y, anchors[i].pos.z);
            lineVerts.push(anchors[j].pos.x, anchors[j].pos.y, anchors[j].pos.z);
            lineColors.push(anchors[i].col.r, anchors[i].col.g, anchors[i].col.b);
            lineColors.push(anchors[j].col.r, anchors[j].col.g, anchors[j].col.b);
            links++;
          }
        }
      }
    }

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));
    constellationLinesMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.28,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const lineSegs = new THREE.LineSegments(lineGeo, constellationLinesMat);
    lineSegs.renderOrder = 3;
    targetScene.add(lineSegs);
  }

  function buildGoldenNeonRibbon(targetScene: THREE.Scene): void {
    const curvePts: THREE.Vector3[] = [];
    const steps = 150;
    const turns = 5.5;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const y = 0.52 + f * 3.84;
      const r = tierRadiusAtY(y) * 1.05;
      const ang = f * turns * Math.PI * 2;
      curvePts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }

    const curve = new THREE.CatmullRomCurve3(curvePts);
    const tubeGeo = new THREE.TubeGeometry(curve, 240, 0.015, 8, false);

    ribbonUniforms = {
      uTime: { value: 0 },
      uGrowth: { value: 0 },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };

    const ribbonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: ribbonUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform float uGrowth;
        uniform float uAudio;
        uniform float uWishAge;
        void main() {
          float reveal = smoothstep(vUv.x - 0.06, vUv.x + 0.02, uGrowth);
          if (reveal <= 0.01) discard;

          float pulse1 = 0.5 + 0.5 * sin((vUv.x * 16.0 - uTime * 3.2));
          float pulse2 = pow(0.5 + 0.5 * sin((vUv.x * 6.0 - uTime * 1.8)), 4.0);
          float wishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
          float auroraY = 0.25 + uWishAge * 1.85;
          float aurora = exp(-pow((vWorldPos.y - auroraY) * 2.5, 2.0)) * wishWave;

          vec3 goldCore = vec3(0.95, 0.72, 0.18);
          vec3 whiteHot = vec3(1.0, 0.94, 0.65);
          vec3 col = mix(goldCore, whiteHot, pulse2 * 0.40 + aurora * 0.50);
          float intensity = 0.76 + pulse1 * 0.20 + pulse2 * 0.26 + uAudio * 0.24 + aurora * 0.45;
          gl_FragColor = vec4(col * intensity, reveal * 0.90);
        }
      `,
    });

    const ribbonMesh = new THREE.Mesh(tubeGeo, ribbonMat);
    ribbonMesh.renderOrder = 3;
    targetScene.add(ribbonMesh);
  }

  function buildCrystalTopStar(targetScene: THREE.Scene): void {
    starGroup = new THREE.Group();
    starGroup.position.set(0, STAR_Y, 0);

    const starGeo = createCrystalStarGeometry(0.35, 0.13, 0.11, 6);
    starCoreMat = new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fbbf24',
      emissiveIntensity: 0.92,
      metalness: 0.75,
      roughness: 0.16,
    });

    const starMain = new THREE.Mesh(starGeo, starCoreMat);
    starGroup.add(starMain);

    const starCross = new THREE.Mesh(starGeo, starCoreMat);
    starCross.rotation.y = Math.PI / 2;
    starCross.scale.setScalar(0.85);
    starGroup.add(starCross);

    // Subtle rotating ray blades
    starRaysGroup = new THREE.Group();
    const rayGeo = new THREE.PlaneGeometry(0.78, 0.022);
    const rayMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.16,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(rayGeo, rayMat);
      blade.rotation.z = (i / 4) * Math.PI;
      blade.renderOrder = 3;
      starRaysGroup.add(blade);
    }
    starGroup.add(starRaysGroup);

    targetScene.add(starGroup);
  }

  function createGiftReflectionMaterial(hexColor: string, opacity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(hexColor) },
        uOpacity: { value: opacity },
      },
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
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          if (cameraPosition.y <= 0.0 || vWorldPos.y >= 0.0) discard;
          float tFloor = cameraPosition.y / max(0.001, cameraPosition.y - vWorldPos.y);
          vec2 floorXZ = mix(cameraPosition.xz, vWorldPos.xz, tFloor);
          if (length(floorXZ) > 24.0) discard;
          float expFade = exp(vWorldPos.y * 7.8);
          float a = uOpacity * expFade;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
  }

  function buildGiftBoxes(targetScene: THREE.Scene): void {
    gifts = [];
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#92400e',
      emissiveIntensity: 0.45,
      metalness: 0.88,
      roughness: 0.16,
    });
    const reflRibbonMat = createGiftReflectionMaterial('#facc15', 0.11);

    interface GiftSpec {
      angle: number;
      radius: number;
      sx: number;
      sy: number;
      sz: number;
      rotY: number;
      color: string;
      emissive: string;
      delay: number;
    }

    const specs: GiftSpec[] = [
      { angle: 0.25, radius: 1.18, sx: 0.42, sy: 0.34, sz: 0.42, rotY: 0.35, color: '#c81e3a', emissive: '#580c18', delay: 1.0 }, // Ruby red
      { angle: 1.12, radius: 1.28, sx: 0.36, sy: 0.42, sz: 0.36, rotY: -0.25, color: '#1d4ed8', emissive: '#0c2368', delay: 1.28 }, // Royal blue
      { angle: 2.02, radius: 1.12, sx: 0.4, sy: 0.3, sz: 0.38, rotY: 0.48, color: '#eab308', emissive: '#6e5005', delay: 1.56 }, // Gold
      { angle: 2.95, radius: 1.30, sx: 0.44, sy: 0.36, sz: 0.4, rotY: -0.4, color: '#059669', emissive: '#04422f', delay: 1.84 }, // Emerald
      { angle: 3.85, radius: 1.20, sx: 0.38, sy: 0.44, sz: 0.38, rotY: 0.22, color: '#7f1d1d', emissive: '#3b0a0a', delay: 2.12 }, // Burgundy
      { angle: 4.72, radius: 1.26, sx: 0.35, sy: 0.32, sz: 0.35, rotY: -0.52, color: '#2563eb', emissive: '#102c6c', delay: 2.4 }, // Sapphire royal
      { angle: 5.52, radius: 1.15, sx: 0.42, sy: 0.38, sz: 0.42, rotY: 0.18, color: '#b91c1c', emissive: '#4d0a0a', delay: 2.68 }, // Crimson ruby
    ];

    const bowLoopGeo = new THREE.TorusGeometry(0.065, 0.018, 10, 20);
    const bowKnotGeo = new THREE.SphereGeometry(0.032, 12, 10);

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const gx = Math.cos(sp.angle) * sp.radius;
      const gz = Math.sin(sp.angle) * sp.radius;

      const group = new THREE.Group();
      group.position.set(gx, 0, gz);
      group.rotation.y = sp.rotY;

      const boxMat = new THREE.MeshStandardMaterial({
        color: sp.color,
        emissive: sp.emissive,
        emissiveIntensity: 0.38,
        metalness: 0.36,
        roughness: 0.28,
      });

      const bodyGeo = new THREE.BoxGeometry(sp.sx, sp.sy, sp.sz);
      const body = new THREE.Mesh(bodyGeo, boxMat);
      body.position.y = sp.sy * 0.5;
      group.add(body);

      const lidH = 0.065;
      const lidGeo = new THREE.BoxGeometry(sp.sx + 0.035, lidH, sp.sz + 0.035);
      const lid = new THREE.Mesh(lidGeo, boxMat);
      lid.position.y = sp.sy + lidH * 0.35;
      group.add(lid);

      // Crossed golden ribbons
      const ribThickness = 0.048;
      const totalH = sp.sy + lidH * 0.72;
      const ribXGeo = new THREE.BoxGeometry(sp.sx + 0.046, totalH + 0.012, ribThickness);
      const ribX = new THREE.Mesh(ribXGeo, ribbonMat);
      ribX.position.y = totalH * 0.5;
      group.add(ribX);

      const ribZGeo = new THREE.BoxGeometry(ribThickness, totalH + 0.012, sp.sz + 0.046);
      const ribZ = new THREE.Mesh(ribZGeo, ribbonMat);
      ribZ.position.y = totalH * 0.5;
      group.add(ribZ);

      // Top bow loops + knot
      const bowY = sp.sy + lidH * 0.85;
      const knot = new THREE.Mesh(bowKnotGeo, ribbonMat);
      knot.position.y = bowY + 0.015;
      group.add(knot);

      for (let b = 0; b < 4; b++) {
        const loop = new THREE.Mesh(bowLoopGeo, ribbonMat);
        const a = (b / 4) * Math.PI * 2 + Math.PI / 4;
        loop.position.set(Math.cos(a) * 0.055, bowY + 0.04, Math.sin(a) * 0.055);
        loop.rotation.y = -a;
        loop.rotation.x = Math.PI * 0.32;
        group.add(loop);
      }

      group.scale.setScalar(0.0001);
      targetScene.add(group);

      // Mirrored attenuated reflection below floor (y < 0)
      const reflGroup = new THREE.Group();
      reflGroup.position.set(gx, -0.01, gz);
      reflGroup.rotation.y = sp.rotY;

      const reflBoxMat = createGiftReflectionMaterial(sp.color, 0.10);
      const reflBody = new THREE.Mesh(bodyGeo, reflBoxMat);
      reflBody.position.y = sp.sy * 0.5;
      reflBody.renderOrder = 1;
      reflGroup.add(reflBody);

      const reflLid = new THREE.Mesh(lidGeo, reflBoxMat);
      reflLid.position.y = sp.sy + lidH * 0.35;
      reflLid.renderOrder = 1;
      reflGroup.add(reflLid);

      const reflRibX = new THREE.Mesh(ribXGeo, reflRibbonMat);
      reflRibX.position.y = totalH * 0.5;
      reflRibX.renderOrder = 1;
      reflGroup.add(reflRibX);

      const reflRibZ = new THREE.Mesh(ribZGeo, reflRibbonMat);
      reflRibZ.position.y = totalH * 0.5;
      reflRibZ.renderOrder = 1;
      reflGroup.add(reflRibZ);

      reflGroup.scale.set(0.0001, -0.0001, 0.0001);
      if (reflectionGroup) {
        reflectionGroup.add(reflGroup);
      }

      gifts.push({
        group,
        reflGroup,
        startDelay: sp.delay,
        baseScale: 0.78,
      });
    }
  }

  function build3DTypographyBanner(targetScene: THREE.Scene, recipientName: string, maxAnisotropy: number): void {
    const tex = createTypographyTexture(recipientName, maxAnisotropy);
    const width = 3.20;
    const height = (240 / 1400) * width;
    const planeGeo = new THREE.PlaneGeometry(width, height, 36, 1);

    // Gently curve the banner along a subtle front-facing concave arc
    const pos = planeGeo.attributes.position;
    const halfW = width * 0.5;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const normX = x / halfW;
      pos.setZ(i, -normX * normX * 0.32);
    }
    planeGeo.computeVertexNormals();

    const bannerMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    bannerGroup = new THREE.Group();
    bannerMesh = new THREE.Mesh(planeGeo, bannerMat);
    bannerMesh.position.set(0, 0.22, 2.82);
    bannerMesh.rotation.x = -0.22;
    bannerMesh.renderOrder = 4;
    bannerGroup.add(bannerMesh);
    targetScene.add(bannerGroup);

    // Inverted blurred reflection of the golden typography below the floor
    if (reflectionGroup) {
      const reflTex = createTypographyReflectionTexture(recipientName, maxAnisotropy);
      const reflPlaneGeo = planeGeo.clone();
      const reflMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uMap: { value: reflTex },
          uOpacity: { value: 0.14 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          uniform sampler2D uMap;
          uniform float uOpacity;
          void main() {
            if (cameraPosition.y <= 0.0 || vWorldPos.y >= 0.0) discard;
            float tFloor = cameraPosition.y / max(0.001, cameraPosition.y - vWorldPos.y);
            vec2 floorXZ = mix(cameraPosition.xz, vWorldPos.xz, tFloor);
            if (length(floorXZ) > 24.0) discard;
            vec4 tex = texture2D(uMap, vUv);
            float vertFade = smoothstep(0.26, 0.72, vUv.y);
            float a = tex.a * uOpacity * vertFade;
            if (a < 0.004) discard;
            gl_FragColor = vec4(tex.rgb, a);
          }
        `,
      });

      bannerReflGroup = new THREE.Group();
      bannerReflMesh = new THREE.Mesh(reflPlaneGeo, reflMat);
      bannerReflMesh.position.set(0, -0.16, 2.82);
      bannerReflMesh.rotation.x = 0.22;
      bannerReflMesh.renderOrder = 1;
      bannerReflGroup.add(bannerReflMesh);
      reflectionGroup.add(bannerReflGroup);
    }
  }

  function buildFloorAndStardustFountain(targetScene: THREE.Scene, fountainCount: number): void {
    // Expansive midnight-obsidian floor integrating FogExp2 + smooth radial fade into uHorizonColor
    const floorGeo = new THREE.CircleGeometry(65, 72);
    const floorMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uHorizonColor: { value: new THREE.Color(HORIZON_HEX) },
        uFloorColor: { value: new THREE.Color('#040916') },
        uFogDensity: { value: 0.052 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying float vRadial;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vRadial = length(position.xy);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying float vRadial;
        uniform vec3 uHorizonColor;
        uniform vec3 uFloorColor;
        uniform float uFogDensity;
        void main() {
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
          vec3 col = mix(uFloorColor, uHorizonColor, clamp(fogFactor, 0.0, 1.0));
          float radialFade = 1.0 - smoothstep(22.0, 62.0, vRadial);
          float alpha = mix(0.76, 0.94, clamp(fogFactor, 0.0, 1.0)) * radialFade;
          if (alpha < 0.003) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.renderOrder = 0;
    targetScene.add(floor);

    // Subtle concentric floor rings (alpha <= 0.12, dark green & soft gold)
    floorGlowUniforms = {
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uWishAge: { value: 99 },
    };
    const glowGeo = new THREE.PlaneGeometry(7.6, 7.6);
    const glowMat = new THREE.ShaderMaterial({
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
        uniform float uAudio;
        uniform float uWishAge;
        void main() {
          float r = length(vUv) * 3.8;
          float core = exp(-r * r * 0.62) * 0.08;
          float ring1 = exp(-pow((r - 1.75) * 9.5, 2.0)) * 0.09;
          float ring2 = exp(-pow((r - 2.38) * 8.5, 2.0)) * 0.06;
          float wishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
          float wishRing = exp(-pow((r - uWishAge * 1.45) * 4.5, 2.0)) * wishWave * 0.11;
          vec3 darkEmerald = vec3(0.03, 0.24, 0.12);
          vec3 faintGold = vec3(0.72, 0.54, 0.16);
          vec3 col = darkEmerald * (core + ring1 * 0.45) + faintGold * (ring1 * 0.65 + ring2 + wishRing);
          float pulse = 0.88 + 0.12 * sin(uTime * 2.0) + uAudio * 0.18;
          float edge = smoothstep(3.8, 2.5, r);
          float alpha = clamp((core + ring1 + ring2 + wishRing) * edge, 0.0, 0.12);
          gl_FragColor = vec4(col * pulse, alpha);
        }
      `,
    });
    const glowMesh = new THREE.Mesh(glowGeo, glowMat);
    glowMesh.rotation.x = -Math.PI / 2;
    glowMesh.position.y = 0.005;
    glowMesh.renderOrder = 2;
    targetScene.add(glowMesh);

    // Golden stardust fountain erupting around the 7 gift boxes on triggerWish()
    const positions = new Float32Array(fountainCount * 3);
    const origins = new Float32Array(fountainCount * 3);
    const params = new Float32Array(fountainCount * 3);
    const sizes = new Float32Array(fountainCount);

    for (let i = 0; i < fountainCount; i++) {
      const ang = hash(i, 701) * Math.PI * 2;
      const rad = 1.05 + hash(i, 702) * 0.72;
      origins[i * 3] = Math.cos(ang) * rad;
      origins[i * 3 + 1] = 0.08 + hash(i, 703) * 0.28;
      origins[i * 3 + 2] = Math.sin(ang) * rad;

      params[i * 3] = 0.85 + hash(i, 704) * 1.25; // upward speed
      params[i * 3 + 1] = hash(i, 705) * Math.PI * 2; // swirl phase
      params[i * 3 + 2] = 0.35 + hash(i, 706) * 0.55; // outward radial drift

      sizes[i] = 2.6 + hash(i, 707) * 4.0;
    }

    const fountainGeo = new THREE.BufferGeometry();
    fountainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    fountainGeo.setAttribute('aOrigin', new THREE.BufferAttribute(origins, 3));
    fountainGeo.setAttribute('aParam', new THREE.BufferAttribute(params, 3));
    fountainGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    fountainUniforms = {
      uWishAge: { value: 99 },
      uPixelRatio: { value: pixelRatio },
      uAudio: { value: 0 },
    };

    const fountainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: fountainUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aOrigin;
        attribute vec3 aParam;
        attribute float aSize;
        uniform float uWishAge;
        uniform float uPixelRatio;
        uniform float uAudio;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float isWishWave = step(0.0, uWishAge) * (1.0 - step(3.2, uWishAge));
          float t = max(0.0, uWishAge);
          float swirl = aParam.y + t * 2.4;
          float radialGrow = 1.0 + t * aParam.z * 0.45;
          vec3 pos;
          pos.x = aOrigin.x * radialGrow + cos(swirl) * 0.22 * t;
          pos.z = aOrigin.z * radialGrow + sin(swirl) * 0.22 * t;
          pos.y = aOrigin.y + t * aParam.x * 1.55 - 0.18 * t * t;

          float fade = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(1.8, 3.1, t));
          float twinkle = 0.72 + 0.28 * sin(t * 10.0 + aParam.y);
          vAlpha = isWishWave * fade * twinkle * (0.72 + uAudio * 0.25);
          vColor = mix(vec3(1.0, 0.76, 0.20), vec3(1.0, 0.94, 0.72), twinkle) * 0.75;

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(aSize * (0.75 + fade * 0.55) * uPixelRatio * (11.0 / max(1.4, -mvPosition.z)), 1.5, 14.0);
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
          gl_FragColor = vec4(vColor, smoothstep(0.5, 0.06, d) * vAlpha);
        }
      `,
    });

    const fountainPts = new THREE.Points(fountainGeo, fountainMat);
    fountainPts.frustumCulled = false;
    fountainPts.renderOrder = 3;
    targetScene.add(fountainPts);
  }

  return {
    id: 'typoTree3D',
    rendererType: 'webgl',

    init(canvas: HTMLCanvasElement, recipientName: string): void {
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
      renderer.toneMappingExposure = 0.96;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(initW, initH, false);

      scene = new THREE.Scene();
      scene.background = new THREE.Color(HORIZON_HEX);
      scene.fog = new THREE.FogExp2(HORIZON_HEX, 0.052);

      camera = new THREE.PerspectiveCamera(46, initW / initH, 0.1, 120);
      camera.position.set(0, 2.75, 9.8);

      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.65;
      controls.minDistance = 4.2;
      controls.maxDistance = 15.0;
      controls.minPolarAngle = 0.25;
      controls.maxPolarAngle = Math.PI * 0.54;
      controls.target.set(0, 2.38, 0);
      controls.update();

      // Lighting for crystal, gifts & golden bows
      const hemi = new THREE.HemisphereLight('#7dd3fc', '#0b1022', 0.72);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#fff6db', 1.85);
      keyLight.position.set(4.5, 7.5, 5.5);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight('#38bdf8', 0.9);
      fillLight.position.set(-5.0, 3.8, -4.2);
      scene.add(fillLight);

      const giftAccent = new THREE.PointLight('#fde047', 1.4, 7.5, 1.6);
      giftAccent.position.set(0, 0.95, 1.6);
      scene.add(giftAccent);

      starLight = new THREE.PointLight('#fcd34d', 1.5, 9.5, 1.6);
      starLight.position.set(0, STAR_Y, 0);
      scene.add(starLight);

      reflectionGroup = new THREE.Group();
      scene.add(reflectionGroup);

      const isMobile =
        typeof window !== 'undefined' &&
        (Math.min(window.innerWidth, window.innerHeight) < 768 ||
          (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 4) <= 4));
      const mobileScale = isMobile ? 0.65 : 1.0;
      const treeStarCount = Math.round(TREE_STAR_COUNT * mobileScale);
      const skyStarCount = Math.round(SKY_STAR_COUNT * mobileScale);
      const snowCount = Math.round(SNOW_COUNT * mobileScale);
      const fountainCount = Math.round(FOUNTAIN_COUNT * mobileScale);
      const ringDustCount = Math.round(260 * mobileScale);

      buildNightSky(scene, skyStarCount, snowCount);
      buildSkyConstellations(scene);
      buildFloorAndStardustFountain(scene, fountainCount);
      buildCrystalTiersAndConstellations(scene, treeStarCount, isMobile);
      buildOrbitalRingsAndCrystals(scene, ringDustCount);
      buildComets(scene);
      buildGoldenNeonRibbon(scene);
      buildCrystalTopStar(scene);
      buildGiftBoxes(scene);
      build3DTypographyBanner(scene, recipientName, renderer.capabilities.getMaxAnisotropy());

      // Post-processing
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(initW, initH);

      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.24, 0.28, 0.90);
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      wishAge = 99;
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
      if (skyConstellationStarUniforms) skyConstellationStarUniforms.uPixelRatio.value = pixelRatio;
      if (ringDustUniforms) ringDustUniforms.uPixelRatio.value = pixelRatio;
      if (snowUniforms) snowUniforms.uPixelRatio.value = pixelRatio;
      if (tierStarsUniforms) tierStarsUniforms.uPixelRatio.value = pixelRatio;
      if (fountainUniforms) fountainUniforms.uPixelRatio.value = pixelRatio;
    },

    update(dt: number, elapsed: number): void {
      const clampedDt = Math.min(dt, 0.1);
      smoothAudio += (targetAudio - smoothAudio) * (1 - Math.exp(-clampedDt * 10));

      if (wishAge < 10) {
        wishAge += clampedDt;
      }

      const ribbonGrowth = clamp((elapsed - 0.35) / 2.2, 0, 1);

      if (skyUniforms) {
        skyUniforms.uTime.value = elapsed;
        skyUniforms.uAudio.value = smoothAudio;
      }
      if (skyConstellationStarUniforms) {
        skyConstellationStarUniforms.uTime.value = elapsed;
        skyConstellationStarUniforms.uAudio.value = smoothAudio;
        skyConstellationStarUniforms.uWishAge.value = wishAge;
      }
      if (skyConstellationLineUniforms) {
        skyConstellationLineUniforms.uTime.value = elapsed;
        skyConstellationLineUniforms.uAudio.value = smoothAudio;
        skyConstellationLineUniforms.uWishAge.value = wishAge;
      }
      if (ringDustUniforms) {
        ringDustUniforms.uTime.value = elapsed;
        ringDustUniforms.uAudio.value = smoothAudio;
      }
      if (snowUniforms) {
        snowUniforms.uTime.value = elapsed;
        snowUniforms.uAudio.value = smoothAudio;
      }
      if (veilUniforms) {
        veilUniforms.uTime.value = elapsed;
        veilUniforms.uAudio.value = smoothAudio;
        veilUniforms.uWishAge.value = wishAge;
      }
      if (tierStarsUniforms) {
        tierStarsUniforms.uTime.value = elapsed;
        tierStarsUniforms.uAudio.value = smoothAudio;
        tierStarsUniforms.uWishAge.value = wishAge;
      }
      if (ribbonUniforms) {
        ribbonUniforms.uTime.value = elapsed;
        ribbonUniforms.uGrowth.value = ribbonGrowth;
        ribbonUniforms.uAudio.value = smoothAudio;
        ribbonUniforms.uWishAge.value = wishAge;
      }
      if (fountainUniforms) {
        fountainUniforms.uWishAge.value = wishAge;
        fountainUniforms.uAudio.value = smoothAudio;
      }
      if (floorGlowUniforms) {
        floorGlowUniforms.uTime.value = elapsed;
        floorGlowUniforms.uAudio.value = smoothAudio;
        floorGlowUniforms.uWishAge.value = wishAge;
      }

      if (constellationLinesMat) {
        constellationLinesMat.opacity = 0.26 + 0.03 * Math.sin(elapsed * 1.8) + smoothAudio * 0.06;
      }

      // Planetary orbital rings spinning in opposite directions
      for (let i = 0; i < orbitalRings.length; i++) {
        const ring = orbitalRings[i];
        ring.spinGroup.rotation.y = elapsed * ring.spinSpeed;
      }

      // 3 luminous moons orbiting smoothly along the tilted rings
      for (let i = 0; i < orbitalMoons.length; i++) {
        const moon = orbitalMoons[i];
        const ang = moon.baseAngle + elapsed * moon.speed;
        moon.mesh.position.set(
          Math.cos(ang) * moon.orbitRadius,
          Math.sin(elapsed * 1.3 + moon.bobPhase) * 0.05,
          Math.sin(ang) * moon.orbitRadius,
        );
        moon.mesh.rotation.y = elapsed * 0.45;
      }

      // 8 floating octahedral crystals orbiting smoothly along the rings
      for (let i = 0; i < orbitalCrystals.length; i++) {
        const crys = orbitalCrystals[i];
        const ang = crys.baseAngle + elapsed * crys.speed;
        crys.mesh.position.set(
          Math.cos(ang) * crys.orbitRadius,
          Math.sin(elapsed * 1.7 + crys.bobPhase) * 0.08,
          Math.sin(ang) * crys.orbitRadius,
        );
        crys.mesh.rotation.y = elapsed * crys.spinSpeed;
        crys.mesh.rotation.x = Math.sin(elapsed * 0.9 + crys.bobPhase) * 0.32;
      }

      // 3 cosmic comets gliding across the upper sky periodically and on wish
      for (let i = 0; i < comets.length; i++) {
        const comet = comets[i];
        if (!comet.inFlight) {
          if (comet.pendingDelay >= 0) {
            comet.pendingDelay -= clampedDt;
            if (comet.pendingDelay <= 0) {
              launchComet(comet, i, elapsed);
            }
          } else if (elapsed >= comet.nextSpawnAt) {
            launchComet(comet, i, elapsed);
          }
          continue;
        }

        comet.age += clampedDt;
        const t = comet.age / comet.duration;
        if (t >= 1) {
          comet.inFlight = false;
          comet.group.visible = false;
          comet.nextSpawnAt = elapsed + 5.2 + hash(i + Math.floor(elapsed * 10), 809) * 4.5;
        } else {
          cometPos.lerpVectors(comet.startPos, comet.endPos, t);
          cometPos.y += Math.sin(t * Math.PI) * comet.arcHeight;
          cometVel.subVectors(comet.endPos, comet.startPos);
          cometVel.y += Math.cos(t * Math.PI) * Math.PI * comet.arcHeight;
          cometLook.copy(cometPos).add(cometVel);

          comet.group.position.copy(cometPos);
          comet.group.lookAt(cometLook);

          const op = Math.pow(Math.sin(t * Math.PI), 0.72);
          comet.headMat.opacity = op;
          comet.haloUniforms.uOpacity.value = op;
          comet.tailUniforms.uTime.value = elapsed;
          comet.tailUniforms.uOpacity.value = op;
        }
      }

      // Gift boxes elastic pop-in (1.0..3.0s) + mirrored floor reflection scale sync
      for (let i = 0; i < gifts.length; i++) {
        const g = gifts[i];
        const tLocal = clamp((elapsed - g.startDelay) / 0.72, 0, 1);
        const s = tLocal <= 0 ? 0.0001 : Math.max(0.0001, easeOutElastic(tLocal) * g.baseScale);
        g.group.scale.setScalar(s);
        g.reflGroup.scale.set(s, -s * 0.34, s);
      }

      const wishBoost = wishAge < 2.5 ? Math.exp(-wishAge * 1.2) : 0;

      // Top crystal star + rotating rays (strict bloom control)
      if (starGroup && starCoreMat) {
        const starReveal = clamp((elapsed - 1.2) / 0.75, 0, 1);
        const pop = starReveal === 0 ? 0.0001 : easeOutElastic(starReveal);
        const pulse = 1 + 0.045 * Math.sin(elapsed * 3.1) + smoothAudio * 0.12 + wishBoost * 0.16;
        starGroup.scale.setScalar(Math.max(0.0001, pop * pulse));
        starGroup.rotation.y = elapsed * 0.55;
        starCoreMat.emissiveIntensity = 0.85 + 0.16 * Math.sin(elapsed * 3.8) + smoothAudio * 0.14 + wishBoost * 0.18;
      }
      if (starRaysGroup) {
        starRaysGroup.rotation.z = elapsed * 0.42;
      }
      if (starLight) {
        starLight.intensity = 1.35 + 0.2 * Math.sin(elapsed * 3.0) + smoothAudio * 0.35 + wishBoost * 0.45;
      }

      if (bloomPass) {
        bloomPass.strength = clamp(0.24 + smoothAudio * 0.07 + wishBoost * 0.10, 0.24, 0.36);
      }

      if (controls) {
        controls.update();
      }

      // Keep the curved 3D typography banner & its floor reflection orbiting smoothly facing the camera
      if (bannerGroup && camera) {
        const camAzimuth = Math.atan2(camera.position.x, camera.position.z);
        bannerGroup.rotation.y = camAzimuth;
        const bob = Math.sin(elapsed * 1.6) * 0.014;
        if (bannerMesh) {
          bannerMesh.position.y = 0.22 + bob;
        }
        if (bannerReflGroup) {
          bannerReflGroup.rotation.y = camAzimuth;
          if (bannerReflMesh) {
            bannerReflMesh.position.y = -0.16 - bob * 0.34;
          }
        }
      }
    },

    render(): void {
      if (composer) {
        composer.render();
      }
    },

    setCameraMode(mode: CameraMode): void {
      if (!controls) return;
      if (mode === 'auto') {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.65;
        controls.enableDamping = true;
      } else {
        controls.autoRotate = false;
        controls.enableDamping = true;
      }
    },

    triggerWish(): void {
      wishAge = 0;
      for (let i = 0; i < comets.length; i++) {
        comets[i].inFlight = false;
        comets[i].pendingDelay = i * 0.24;
      }
    },

    setAudioLevel(level: number): void {
      targetAudio = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    },

    destroy(): void {
      if (controls) {
        controls.dispose();
        controls = null;
      }
      if (scene) {
        scene.traverse((obj) => {
          if (
            obj instanceof THREE.Mesh ||
            obj instanceof THREE.Points ||
            obj instanceof THREE.Line ||
            obj instanceof THREE.LineSegments
          ) {
            if (obj.geometry) {
              obj.geometry.dispose();
            }
            if (Array.isArray(obj.material)) {
              for (const mat of obj.material) {
                disposeMaterialAndTextures(mat);
              }
            } else if (obj.material) {
              disposeMaterialAndTextures(obj.material);
            }
          }
        });
        scene.clear();
        scene = null;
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
      gifts = [];
      orbitalRings = [];
      orbitalMoons = [];
      orbitalCrystals = [];
      comets = [];
      reflectionGroup = null;
      starGroup = null;
      starRaysGroup = null;
      starCoreMat = null;
      starLight = null;
      bannerGroup = null;
      bannerMesh = null;
      bannerReflGroup = null;
      bannerReflMesh = null;
      constellationLinesMat = null;
      skyUniforms = null;
      skyStarUniforms = null;
      skyConstellationStarUniforms = null;
      skyConstellationLineUniforms = null;
      ringDustUniforms = null;
      snowUniforms = null;
      veilUniforms = null;
      tierStarsUniforms = null;
      ribbonUniforms = null;
      fountainUniforms = null;
      floorGlowUniforms = null;
    },
  };
}
