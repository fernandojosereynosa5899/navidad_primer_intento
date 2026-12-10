import { CameraMode, SceneEngine } from '../types/scene';
import { ambientSynth } from '../audio/ambientSynth';

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speed: number;
  swayPhase: number;
  swayAmp: number;
  depth: number;
  alpha: number;
  golden: boolean;
}

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  seed: number;
  wish: boolean;
}

interface FireSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  seed: number;
}

interface TreeBokeh {
  nx: number;
  ny: number;
  radius: number;
  coreRadius: number;
  color: readonly [number, number, number];
  phase: number;
  speed: number;
  isOrnament: boolean;
  intense: boolean;
}

interface TopGarlandBulb {
  t: number;
  color: readonly [number, number, number];
  phase: number;
  radius: number;
  coreRadius: number;
}

interface StarDot {
  nx: number;
  ny: number;
  r: number;
  phase: number;
  speed: number;
}

interface SmokePuff {
  phase: number;
  offset: number;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  driftSpeed: number;
  driftAmp: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  tailLen: number;
}

interface CatReactionParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  symbol: '♥' | '♪' | '♫';
  color: readonly [number, number, number];
  swayPhase: number;
  swayAmp: number;
  rot: number;
  rotSpeed: number;
}

const BOKEH_COLORS: readonly (readonly [number, number, number])[] = [
  [255, 214, 112], // warm gold
  [255, 138, 84],  // amber orange
  [255, 92, 108],  // ruby rose
  [110, 231, 183], // emerald mint
  [125, 211, 252], // frost blue
  [254, 240, 138], // champagne
];

const GARLAND_COLORS: readonly (readonly [number, number, number])[] = [
  [255, 216, 118],
  [255, 154, 82],
  [255, 112, 122],
  [254, 243, 199],
  [134, 239, 172],
];

const CAT_REACTION_COLORS: readonly (readonly [number, number, number])[] = [
  [253, 224, 71],  // warm gold
  [251, 113, 133], // warm rose
  [251, 191, 36],  // amber gold
  [244, 114, 182], // soft pink
];

const CAT_REACTION_SYMBOLS: readonly ('♥' | '♪' | '♫')[] = ['♥', '♪', '♥', '♫'];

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

function rgbStr(c: readonly [number, number, number], alpha: number): string {
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${clamp(alpha, 0, 1).toFixed(4)})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function createChristmasEveEngine(): SceneEngine {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let width = 1280;
  let height = 720;
  let dpr = 1;
  let recipient = 'Ti';
  let elapsed = 0;
  let cameraMode: CameraMode = 'auto';
  let audioLevel = 0;
  let smoothedAudio = 0;

  // Camera & parallax state
  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let camOffsetX = 0;
  let camOffsetY = 0;
  let camZoom = 1.01;

  // Wish celebration state
  let wishEnergy = 0;
  let treeFlash = 0;

  // Outdoor wind & shooting star state
  let windGust = 0;
  let shootingStar: ShootingStar | null = null;
  let shootingStarTimer = 3.2;

  // Interactive cat purr state
  let catPurrTimer = 0;
  let catReactionEmitAccum = 0;
  let catParticles: CatReactionParticle[] = [];
  let isHoveringCat = false;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownId: number | null = null;
  let pointerDownOnCat = false;
  let initialCursor = '';

  // Particle pools
  let snowFlakes: Snowflake[] = [];
  let embers: Ember[] = [];
  let fireSparks: FireSpark[] = [];
  let treeBokeh: TreeBokeh[] = [];
  let topBulbs: TopGarlandBulb[] = [];
  let stars: StarDot[] = [];
  let smokePuffs: SmokePuff[] = [];
  let dustMotes: DustMote[] = [];

  // Pointer listeners
  let onPointerMove: ((e: PointerEvent) => void) | null = null;
  let onPointerDown: ((e: PointerEvent) => void) | null = null;
  let onPointerUp: ((e: PointerEvent) => void) | null = null;
  let onPointerCancel: ((e: PointerEvent) => void) | null = null;
  let onPointerLeave: (() => void) | null = null;

  function buildParticles(): void {
    snowFlakes = [];
    for (let i = 0; i < 82; i++) {
      const depth = 0.35 + hash01(i, 11) * 0.65;
      snowFlakes.push({
        x: (hash01(i, 13) - 0.5) * 370,
        y: -220 + hash01(i, 17) * 260,
        r: 1.0 + depth * 2.1,
        speed: 14 + depth * 26,
        swayPhase: hash01(i, 19) * Math.PI * 2,
        swayAmp: 6 + depth * 11,
        depth,
        alpha: 0.32 + depth * 0.58,
        golden: false,
      });
    }

    embers = [];
    for (let i = 0; i < 96; i++) {
      embers.push(spawnFireEmber(i * 0.03, false, i));
    }

    fireSparks = [];
    for (let i = 0; i < 60; i++) {
      fireSparks.push(spawnFireSpark(hash01(i, 23), i));
    }

    treeBokeh = [];
    const totalLights = 44;
    for (let i = 0; i < totalLights; i++) {
      const ny = 0.1 + (i / (totalLights - 1)) * 0.82;
      const halfSpan = 0.14 + ny * 0.8;
      const side = (hash01(i, 31) - 0.5) * 2;
      const nx = side * halfSpan * (0.28 + hash01(i, 37) * 0.68);
      treeBokeh.push({
        nx,
        ny,
        radius: 6 + hash01(i, 41) * 5,
        coreRadius: 1.8 + hash01(i, 53) * 1.0,
        color: BOKEH_COLORS[i % BOKEH_COLORS.length],
        phase: hash01(i, 43) * Math.PI * 2,
        speed: 1.4 + hash01(i, 47) * 1.9,
        isOrnament: i % 3 === 0,
        intense: i % 3 === 1 || hash01(i, 59) > 0.56,
      });
    }

    topBulbs = [];
    const bulbCount = 22;
    for (let i = 0; i < bulbCount; i++) {
      topBulbs.push({
        t: i / (bulbCount - 1),
        color: GARLAND_COLORS[i % GARLAND_COLORS.length],
        phase: hash01(i, 61) * Math.PI * 2,
        radius: 7 + hash01(i, 67) * 4.5,
        coreRadius: 1.9 + hash01(i, 71) * 0.8,
      });
    }

    stars = [];
    for (let i = 0; i < 42; i++) {
      stars.push({
        nx: (hash01(i, 71) - 0.5) * 340,
        ny: -205 + hash01(i, 73) * 120,
        r: 0.7 + hash01(i, 79) * 1.4,
        phase: hash01(i, 83) * Math.PI * 2,
        speed: 1.2 + hash01(i, 89) * 2.5,
      });
    }

    smokePuffs = [];
    for (let i = 0; i < 14; i++) {
      smokePuffs.push({
        phase: i / 14,
        offset: (hash01(i, 97) - 0.5) * 8,
      });
    }

    dustMotes = [];
    for (let i = 0; i < 45; i++) {
      dustMotes.push({
        x: (hash01(i, 101) - 0.5) * 920,
        y: -230 + hash01(i, 103) * 450,
        vx: (hash01(i, 107) - 0.5) * 6.5,
        vy: -(1.2 + hash01(i, 109) * 3.4),
        r: 0.7 + hash01(i, 113) * 1.0,
        alpha: 0.08 + hash01(i, 127) * 0.2,
        phase: hash01(i, 131) * Math.PI * 2,
        driftSpeed: 0.45 + hash01(i, 137) * 0.65,
        driftAmp: 3.5 + hash01(i, 139) * 5.5,
      });
    }
  }

  function spawnFireEmber(initialLifeRatio: number, wish: boolean, seedHint: number): Ember {
    const maxLife = wish ? 1.7 + Math.random() * 1.2 : 1.0 + Math.random() * 1.4;
    return {
      x: (Math.random() - 0.5) * (wish ? 78 : 54),
      y: (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * (wish ? 62 : 20),
      vy: -(wish ? 58 + Math.random() * 75 : 28 + Math.random() * 44),
      size: wish ? 1.8 + Math.random() * 2.8 : 1.1 + Math.random() * 1.9,
      life: initialLifeRatio * maxLife,
      maxLife,
      seed: seedHint + Math.random() * 100,
      wish,
    };
  }

  function spawnFireSpark(initialLifeRatio: number, seedHint: number): FireSpark {
    const maxLife = 0.36 + Math.random() * 0.42;
    return {
      x: (Math.random() - 0.5) * 68,
      y: -3 - Math.random() * 12,
      vx: (Math.random() - 0.5) * 32,
      vy: -(96 + Math.random() * 102),
      size: 1.0 + Math.random() * 1.0,
      life: initialLifeRatio * maxLife,
      maxLife,
      seed: seedHint + Math.random() * 100,
    };
  }

  function spawnShootingStar(): ShootingStar {
    const dir = Math.random() > 0.35 ? 1 : -1;
    const startX = dir === 1 ? -132 + Math.random() * 105 : 132 - Math.random() * 105;
    const startY = -196 + Math.random() * 48;
    const speedX = 215 + Math.random() * 65;
    const speedY = 62 + Math.random() * 34;
    return {
      x: startX,
      y: startY,
      vx: dir * speedX,
      vy: speedY,
      life: 0,
      maxLife: 0.62 + Math.random() * 0.24,
      tailLen: 56 + Math.random() * 24,
    };
  }

  function spawnCatReactionParticle(burst = false): void {
    const idx = Math.floor(Math.random() * CAT_REACTION_SYMBOLS.length);
    const symbol = CAT_REACTION_SYMBOLS[idx];
    const color = CAT_REACTION_COLORS[Math.floor(Math.random() * CAT_REACTION_COLORS.length)];
    catParticles.push({
      x: 4 + (Math.random() - 0.5) * 44,
      y: -16 - Math.random() * 12,
      vx: (Math.random() - 0.5) * (burst ? 18 : 11),
      vy: -(24 + Math.random() * 18),
      life: 0,
      maxLife: 1.65 + Math.random() * 0.75,
      size: symbol === '♥' ? 11 + Math.random() * 4 : 12 + Math.random() * 4,
      symbol,
      color,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 6 + Math.random() * 6,
      rot: (Math.random() - 0.5) * 0.28,
      rotSpeed: (Math.random() - 0.5) * 0.32,
    });
    if (catParticles.length > 28) {
      catParticles.shift();
    }
  }

  function isPointerOverCat(e: PointerEvent): boolean {
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const cssX = ((e.clientX - rect.left) / rect.width) * width;
    const cssY = ((e.clientY - rect.top) / rect.height) * height;

    const { scale, originX, originY, spread } = computeLayout();
    const zoomScale = scale * camZoom;
    if (zoomScale <= 0) return false;

    const floorY = 128;
    const fireX = 355 * spread;
    const rugX = fireX - 118 * spread;
    const rugY = floorY + 78;
    const catX = rugX - 6;
    const catY = rugY - 2;

    const worldX = (cssX - originX) / zoomScale - camOffsetX;
    const worldY = (cssY - originY) / zoomScale - camOffsetY;
    const fgX = worldX - camOffsetX * 0.18;
    const fgY = worldY - camOffsetY * 0.14;

    const ex = (fgX - (catX + 2)) / 46;
    const ey = (fgY - (catY - 3)) / 28;
    return ex * ex + ey * ey <= 1;
  }

  function triggerCatPurr(): void {
    catPurrTimer = 3.4;
    catReactionEmitAccum = 0;
    for (let i = 0; i < 6; i++) {
      spawnCatReactionParticle(true);
    }
    ambientSynth.playCatPurr();
  }

  function formatGiftTagName(rawName: string): string {
    const clean = rawName.trim();
    if (!clean) return 'Ti';
    if (clean.length <= 10) return clean;
    return `${clean.slice(0, 9)}…`;
  }

  function computeLayout(): {
    scale: number;
    originX: number;
    originY: number;
    spread: number;
    isCompact: boolean;
  } {
    const safeTop = 68;
    const safeBottom = 98;
    const availW = Math.max(240, width - 24);
    const availH = Math.max(220, height - safeTop - safeBottom);
    const aspect = width / Math.max(1, height);
    const spread = clamp(lerp(0.68, 1.0, (aspect - 0.55) / 0.65), 0.68, 1.0);
    const focalW = lerp(790, 1140, (spread - 0.68) / 0.32);
    const focalH = 590;
    const scale = Math.min(availW / focalW, availH / focalH);
    const originX = width * 0.5;
    const originY = safeTop + availH * 0.52;
    return { scale, originX, originY, spread, isCompact: spread < 0.86 };
  }

  function drawBokehCircle(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    color: readonly [number, number, number],
    alpha: number,
    coreHot = true
  ): void {
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    if (coreHot) {
      g.addColorStop(0, rgbStr([255, 252, 235], alpha * 0.95));
      g.addColorStop(0.28, rgbStr(color, alpha * 0.65));
      g.addColorStop(0.68, rgbStr(color, alpha * 0.22));
      g.addColorStop(1, rgbStr(color, 0));
    } else {
      g.addColorStop(0, rgbStr(color, alpha * 0.45));
      g.addColorStop(0.7, rgbStr(color, alpha * 0.28));
      g.addColorStop(0.88, rgbStr(color, alpha * 0.36));
      g.addColorStop(1, rgbStr(color, 0));
    }
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.fill();
  }

  function drawCrispChristmasLight(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    coreRadius: number,
    haloRadius: number,
    color: readonly [number, number, number],
    alpha: number,
    sparkleStrength = 0
  ): void {
    // Tight radial halo
    const halo = c.createRadialGradient(x, y, 0, x, y, haloRadius);
    halo.addColorStop(0, rgbStr([255, 252, 236], alpha * 0.85));
    halo.addColorStop(0.32, rgbStr(color, alpha * 0.48));
    halo.addColorStop(0.72, rgbStr(color, alpha * 0.14));
    halo.addColorStop(1, rgbStr(color, 0));
    c.fillStyle = halo;
    c.beginPath();
    c.arc(x, y, haloRadius, 0, Math.PI * 2);
    c.fill();

    // Small crisp glowing core
    c.fillStyle = rgbStr([255, 253, 244], clamp(alpha * 1.05, 0, 1));
    c.beginPath();
    c.arc(x, y, coreRadius, 0, Math.PI * 2);
    c.fill();

    // Optional 4-point cross sparkle for intense bulbs
    if (sparkleStrength > 0.04) {
      const arm = haloRadius * (0.78 + sparkleStrength * 0.55);
      const waist = Math.max(0.55, coreRadius * 0.34);
      c.fillStyle = rgbStr([255, 250, 228], clamp(alpha * sparkleStrength * 0.82, 0, 1));
      c.beginPath();
      c.moveTo(x, y - arm);
      c.lineTo(x + waist, y - waist);
      c.lineTo(x + arm, y);
      c.lineTo(x + waist, y + waist);
      c.lineTo(x, y + arm);
      c.lineTo(x - waist, y + waist);
      c.lineTo(x - arm, y);
      c.lineTo(x - waist, y - waist);
      c.closePath();
      c.fill();
    }
  }

  function drawLayeredShadowEllipse(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    innerAlpha: number,
    midAlpha: number
  ): void {
    if (rx <= 0 || ry <= 0) return;
    c.save();
    c.translate(x, y);
    c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
    g.addColorStop(0, `rgba(4, 1, 2, ${innerAlpha.toFixed(3)})`);
    g.addColorStop(0.58, `rgba(5, 2, 2, ${midAlpha.toFixed(3)})`);
    g.addColorStop(1, 'rgba(5, 2, 2, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, rx, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawCornerFrost(
    c: CanvasRenderingContext2D,
    cornerX: number,
    cornerY: number,
    dirX: -1 | 1,
    dirY: -1 | 1,
    salt: number
  ): void {
    // Icy radial mist in the interior glass corner
    const mistR = 54;
    const mist = c.createRadialGradient(cornerX, cornerY, 2, cornerX, cornerY, mistR);
    mist.addColorStop(0, 'rgba(215, 236, 255, 0.25)');
    mist.addColorStop(0.45, 'rgba(215, 236, 255, 0.09)');
    mist.addColorStop(1, 'rgba(215, 236, 255, 0)');
    c.fillStyle = mist;
    c.beginPath();
    c.arc(cornerX, cornerY, mistR, 0, Math.PI * 2);
    c.fill();

    // Fine semi-transparent frost crystals / twigs radiating inward
    c.save();
    c.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const baseAngle = 0.16 + (i / 4) * (Math.PI * 0.5 - 0.32) + (hash01(i, salt) - 0.5) * 0.08;
      const len = 16 + hash01(i, salt + 7) * 18;
      const vx = Math.cos(baseAngle) * dirX;
      const vy = Math.sin(baseAngle) * dirY;
      const ex = cornerX + vx * len;
      const ey = cornerY + vy * len;

      c.strokeStyle = `rgba(225, 242, 255, ${(0.18 + hash01(i, salt + 13) * 0.14).toFixed(3)})`;
      c.lineWidth = 0.95;
      c.beginPath();
      c.moveTo(cornerX, cornerY);
      c.lineTo(ex, ey);
      c.stroke();

      // Tiny side crystal needles
      for (let b = 1; b <= 2; b++) {
        const t = 0.38 + b * 0.24;
        const bx = cornerX + vx * len * t;
        const by = cornerY + vy * len * t;
        const branchLen = 4.5 + hash01(i * 3 + b, salt + 19) * 4.5;
        const sideAng1 = baseAngle + 0.52;
        const sideAng2 = baseAngle - 0.52;
        c.lineWidth = 0.7;
        c.beginPath();
        c.moveTo(bx, by);
        c.lineTo(bx + Math.cos(sideAng1) * dirX * branchLen, by + Math.sin(sideAng1) * dirY * branchLen);
        c.moveTo(bx, by);
        c.lineTo(bx + Math.cos(sideAng2) * dirX * branchLen, by + Math.sin(sideAng2) * dirY * branchLen);
        c.stroke();
      }
    }
    c.restore();
  }

  function drawRoomBackdrop(
    c: CanvasRenderingContext2D,
    firePulse: number,
    fireX: number,
    floorY: number
  ): void {
    // Wall spans far beyond the visible stage so any aspect ratio is seamless
    const wallGrad = c.createLinearGradient(0, -1100, 0, floorY);
    wallGrad.addColorStop(0, '#13090e');
    wallGrad.addColorStop(0.42, '#28131b');
    wallGrad.addColorStop(0.85, '#331820');
    wallGrad.addColorStop(1, '#241016');
    c.fillStyle = wallGrad;
    c.fillRect(-2000, -1200, 4000, 1200 + floorY);

    // Subtle striped damask wallpaper texture
    c.save();
    c.globalAlpha = 0.06;
    c.fillStyle = '#f5cba7';
    for (let x = -1400; x <= 1400; x += 36) {
      c.fillRect(x, -1100, 12, 1100 + floorY);
    }
    c.restore();

    // Wainscoting / dado rail along lower wall
    const dadoY = 48;
    const woodGrad = c.createLinearGradient(0, dadoY, 0, floorY);
    woodGrad.addColorStop(0, '#3e1e15');
    woodGrad.addColorStop(0.3, '#2d140e');
    woodGrad.addColorStop(1, '#1d0c08');
    c.fillStyle = woodGrad;
    c.fillRect(-2000, dadoY, 4000, floorY - dadoY);

    // Recessed wood panels on wainscoting
    c.strokeStyle = 'rgba(255, 200, 150, 0.08)';
    c.lineWidth = 2;
    for (let x = -1200; x <= 1200; x += 150) {
      c.strokeRect(x + 12, dadoY + 14, 126, floorY - dadoY - 26);
    }

    // Dado rail molding
    const railGrad = c.createLinearGradient(0, dadoY - 6, 0, dadoY + 6);
    railGrad.addColorStop(0, '#6b3624');
    railGrad.addColorStop(0.5, '#4b2418');
    railGrad.addColorStop(1, '#26100a');
    c.fillStyle = railGrad;
    c.fillRect(-2000, dadoY - 5, 4000, 10);

    // Baseboard
    c.fillStyle = '#2b130d';
    c.fillRect(-2000, floorY - 14, 4000, 14);
    c.fillStyle = 'rgba(255, 210, 160, 0.14)';
    c.fillRect(-2000, floorY - 14, 4000, 2);

    // Floorboards
    const floorGrad = c.createLinearGradient(0, floorY, 0, floorY + 750);
    floorGrad.addColorStop(0, '#2e160d');
    floorGrad.addColorStop(0.32, '#3d1e12');
    floorGrad.addColorStop(0.75, '#25110a');
    floorGrad.addColorStop(1, '#140805');
    c.fillStyle = floorGrad;
    c.fillRect(-2000, floorY, 4000, 1200);

    // Plank perspective lines & seams
    c.save();
    c.strokeStyle = 'rgba(10, 4, 2, 0.55)';
    c.lineWidth = 1.6;
    const rows = [0, 22, 48, 78, 114, 156, 206, 266, 340];
    for (let r = 0; r < rows.length; r++) {
      const py = floorY + rows[r];
      c.beginPath();
      c.moveTo(-2000, py);
      c.lineTo(2000, py);
      c.stroke();

      if (r < rows.length - 1) {
        const nextY = floorY + rows[r + 1];
        const step = 135 + r * 26;
        const offset = (r % 2) * (step * 0.5);
        for (let sx = -1600 + offset; sx <= 1600; sx += step) {
          c.beginPath();
          c.moveTo(sx, py);
          c.lineTo(sx * 1.03, nextY);
          c.stroke();
        }
      }
    }
    c.restore();

    // Soft AO shadow along wall-floor junction
    const wallFloorAo = c.createLinearGradient(0, floorY - 8, 0, floorY + 14);
    wallFloorAo.addColorStop(0, 'rgba(5, 2, 2, 0)');
    wallFloorAo.addColorStop(0.55, 'rgba(5, 2, 2, 0.45)');
    wallFloorAo.addColorStop(1, 'rgba(5, 2, 2, 0)');
    c.fillStyle = wallFloorAo;
    c.fillRect(-2000, floorY - 8, 4000, 22);

    // Cool moonlight floor wash beneath central window
    c.save();
    c.globalCompositeOperation = 'lighter';
    const moonFloor = c.createRadialGradient(0, floorY + 88, 18, 0, floorY + 95, 290);
    moonFloor.addColorStop(0, 'rgba(116, 174, 255, 0.13)');
    moonFloor.addColorStop(0.52, 'rgba(82, 138, 232, 0.055)');
    moonFloor.addColorStop(1, 'rgba(48, 92, 180, 0)');
    c.fillStyle = moonFloor;
    c.fillRect(-320, floorY - 12, 640, 280);
    c.restore();

    // Dynamic multi-layer fireplace light spill across wall, nearby brick area & wooden floor
    const flickerShiftX = Math.sin(elapsed * 8.4) * 5 + Math.cos(elapsed * 14.9) * 2.5;
    const flickerShiftY = Math.cos(elapsed * 11.2) * 3;
    c.save();
    c.globalCompositeOperation = 'lighter';
    const wallFireGlow = c.createRadialGradient(
      fireX - 42 + flickerShiftX,
      floorY - 46 + flickerShiftY,
      12,
      fireX - 42 + flickerShiftX * 0.6,
      floorY - 46,
      460
    );
    wallFireGlow.addColorStop(0, `rgba(255, 138, 48, ${(0.28 * firePulse).toFixed(3)})`);
    wallFireGlow.addColorStop(0.42, `rgba(235, 88, 24, ${(0.13 * firePulse).toFixed(3)})`);
    wallFireGlow.addColorStop(0.76, `rgba(185, 56, 14, ${(0.045 * firePulse).toFixed(3)})`);
    wallFireGlow.addColorStop(1, 'rgba(160, 46, 12, 0)');
    c.fillStyle = wallFireGlow;
    c.fillRect(fireX - 540, floorY - 480, 960, 540);

    const floorGlow = c.createRadialGradient(
      fireX - 46 + flickerShiftX,
      floorY + 38 + flickerShiftY * 0.5,
      12,
      fireX - 46 + flickerShiftX * 0.5,
      floorY + 38,
      700
    );
    floorGlow.addColorStop(0, `rgba(255, 148, 56, ${(0.46 * firePulse).toFixed(3)})`);
    floorGlow.addColorStop(0.34, `rgba(244, 102, 28, ${(0.24 * firePulse).toFixed(3)})`);
    floorGlow.addColorStop(0.72, `rgba(190, 68, 18, ${(0.095 * firePulse).toFixed(3)})`);
    floorGlow.addColorStop(1, 'rgba(120, 35, 10, 0)');
    c.fillStyle = floorGlow;
    c.fillRect(-1600, floorY - 260, 3200, 820);

    // Specular floorboard reflections stretching gradually toward the center
    for (let i = 0; i < 6; i++) {
      const sy = floorY + 20 + i * 28;
      const reachLeft = 460 - i * 24 + Math.sin(elapsed * 6.4 + i) * 8;
      const spec = c.createLinearGradient(fireX - reachLeft, sy, fireX + 55, sy);
      spec.addColorStop(0, 'rgba(255, 168, 76, 0)');
      spec.addColorStop(0.45, `rgba(255, 164, 72, ${((0.095 - i * 0.011) * firePulse).toFixed(3)})`);
      spec.addColorStop(0.74, `rgba(255, 188, 102, ${((0.17 - i * 0.02) * firePulse).toFixed(3)})`);
      spec.addColorStop(1, 'rgba(255, 168, 76, 0)');
      c.fillStyle = spec;
      c.fillRect(fireX - reachLeft, sy - 4.5, reachLeft + 60, 9);
    }
    c.restore();
  }

  function drawWindowAndCurtains(
    c: CanvasRenderingContext2D,
    bgShiftX: number,
    bgShiftY: number,
    firePulse: number,
    fireX: number,
    floorY: number
  ): void {
    const winW = 310;
    const winH = 248;
    const winX = -winW * 0.5;
    const winY = -208;

    // Subtle moonlight halo cast around window frame on wall
    c.save();
    c.globalCompositeOperation = 'lighter';
    const moonRoomGlow = c.createRadialGradient(0, winY + winH * 0.45, 40, 0, winY + winH * 0.45, 290);
    moonRoomGlow.addColorStop(0, 'rgba(96, 155, 255, 0.13)');
    moonRoomGlow.addColorStop(0.55, 'rgba(64, 112, 210, 0.05)');
    moonRoomGlow.addColorStop(1, 'rgba(40, 80, 170, 0)');
    c.fillStyle = moonRoomGlow;
    c.fillRect(-320, winY - 80, 640, 420);
    c.restore();

    // Window exterior clipped area
    c.save();
    drawRoundedRect(c, winX, winY, winW, winH, 6);
    c.clip();

    // Deep night sky
    const skyGrad = c.createLinearGradient(0, winY, 0, winY + winH);
    skyGrad.addColorStop(0, '#040a1d');
    skyGrad.addColorStop(0.55, '#0e234d');
    skyGrad.addColorStop(1, '#1e3e75');
    c.fillStyle = skyGrad;
    c.fillRect(winX, winY, winW, winH);

    // Stars
    for (const s of stars) {
      const tw = 0.45 + 0.55 * Math.sin(elapsed * s.speed + s.phase);
      c.fillStyle = `rgba(226, 240, 255, ${(0.28 + tw * 0.65).toFixed(3)})`;
      c.beginPath();
      c.arc(s.nx + bgShiftX * 0.25, s.ny + bgShiftY * 0.25, s.r, 0, Math.PI * 2);
      c.fill();
    }

    // Full Moon + glowing halo
    const moonX = 76 + bgShiftX * 0.35;
    const moonY = winY + 56 + bgShiftY * 0.35;
    const moonHalo = c.createRadialGradient(moonX, moonY, 16, moonX, moonY, 96);
    moonHalo.addColorStop(0, 'rgba(235, 245, 255, 0.55)');
    moonHalo.addColorStop(0.35, 'rgba(147, 197, 253, 0.22)');
    moonHalo.addColorStop(1, 'rgba(59, 130, 246, 0)');
    c.fillStyle = moonHalo;
    c.beginPath();
    c.arc(moonX, moonY, 96, 0, Math.PI * 2);
    c.fill();

    const moonDisk = c.createRadialGradient(moonX - 6, moonY - 6, 3, moonX, moonY, 24);
    moonDisk.addColorStop(0, '#ffffff');
    moonDisk.addColorStop(0.7, '#eef6ff');
    moonDisk.addColorStop(1, '#cbdcf7');
    c.fillStyle = moonDisk;
    c.beginPath();
    c.arc(moonX, moonY, 24, 0, Math.PI * 2);
    c.fill();

    // Subtle moon craters
    c.fillStyle = 'rgba(148, 175, 214, 0.25)';
    c.beginPath();
    c.arc(moonX - 7, moonY + 4, 5, 0, Math.PI * 2);
    c.arc(moonX + 8, moonY - 5, 4, 0, Math.PI * 2);
    c.arc(moonX + 2, moonY + 9, 3, 0, Math.PI * 2);
    c.fill();

    // Occasional shooting star crossing the night sky
    if (shootingStar) {
      const p = clamp(shootingStar.life / shootingStar.maxLife, 0, 1);
      const starAlpha = Math.sin(p * Math.PI);
      const sx = shootingStar.x + bgShiftX * 0.3;
      const sy = shootingStar.y + bgShiftY * 0.3;
      const speedMag = Math.hypot(shootingStar.vx, shootingStar.vy) || 1;
      const ux = shootingStar.vx / speedMag;
      const uy = shootingStar.vy / speedMag;
      const tailLen = shootingStar.tailLen * (0.45 + 0.55 * starAlpha);
      const tx = sx - ux * tailLen;
      const ty = sy - uy * tailLen;

      c.save();
      c.globalCompositeOperation = 'lighter';
      const tailGrad = c.createLinearGradient(sx, sy, tx, ty);
      tailGrad.addColorStop(0, `rgba(255, 253, 242, ${(0.95 * starAlpha).toFixed(3)})`);
      tailGrad.addColorStop(0.35, `rgba(191, 226, 255, ${(0.52 * starAlpha).toFixed(3)})`);
      tailGrad.addColorStop(1, 'rgba(147, 197, 253, 0)');
      c.strokeStyle = tailGrad;
      c.lineCap = 'round';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(tx, ty);
      c.stroke();

      drawBokehCircle(c, sx, sy, 6.5, [224, 242, 254], starAlpha * 0.9, true);
      c.restore();
    }

    // Distant snowy mountain ridge
    c.fillStyle = '#14264a';
    c.beginPath();
    c.moveTo(winX - 20, winY + winH);
    c.lineTo(winX - 20, winY + 158);
    c.quadraticCurveTo(-80 + bgShiftX * 0.4, winY + 116, -5 + bgShiftX * 0.4, winY + 148);
    c.quadraticCurveTo(68 + bgShiftX * 0.4, winY + 112, 165 + bgShiftX * 0.4, winY + 156);
    c.lineTo(winX + winW + 20, winY + winH);
    c.closePath();
    c.fill();

    // Mid-ground snowy hills
    const hillGrad = c.createLinearGradient(0, winY + 142, 0, winY + winH);
    hillGrad.addColorStop(0, '#cbdcf5');
    hillGrad.addColorStop(0.35, '#8ba9d6');
    hillGrad.addColorStop(1, '#416194');
    c.fillStyle = hillGrad;
    c.beginPath();
    c.moveTo(winX - 20, winY + winH);
    c.lineTo(winX - 20, winY + 174);
    c.bezierCurveTo(
      -95 + bgShiftX * 0.6,
      winY + 146,
      -15 + bgShiftX * 0.6,
      winY + 188,
      65 + bgShiftX * 0.6,
      winY + 162
    );
    c.bezierCurveTo(
      115 + bgShiftX * 0.6,
      winY + 145,
      145 + bgShiftX * 0.6,
      winY + 166,
      winX + winW + 20,
      winY + 164
    );
    c.lineTo(winX + winW + 20, winY + winH);
    c.closePath();
    c.fill();

    // Snowy pines silhouette outside
    const pines = [
      { x: -124, y: winY + 168, h: 42 },
      { x: -102, y: winY + 174, h: 34 },
      { x: -78, y: winY + 170, h: 46 },
      { x: 108, y: winY + 168, h: 38 },
      { x: 132, y: winY + 172, h: 44 },
    ];
    for (const p of pines) {
      const px = p.x + bgShiftX * 0.65;
      const py = p.y;
      c.fillStyle = '#0c1c38';
      for (let t = 0; t < 3; t++) {
        const ty = py - t * (p.h * 0.25);
        const tw = (16 - t * 3.8) * (p.h / 42);
        const th = p.h * 0.42;
        c.beginPath();
        c.moveTo(px, ty - th);
        c.lineTo(px + tw, ty);
        c.lineTo(px - tw, ty);
        c.closePath();
        c.fill();

        c.fillStyle = 'rgba(226, 240, 255, 0.72)';
        c.beginPath();
        c.moveTo(px, ty - th);
        c.lineTo(px + tw * 0.56, ty - th * 0.42);
        c.lineTo(px - tw * 0.45, ty - th * 0.36);
        c.closePath();
        c.fill();
        c.fillStyle = '#0c1c38';
      }
    }

    // Distant warm cottage (casita lejana)
    const cotX = -46 + bgShiftX * 0.65;
    const cotY = winY + 168;
    // Continuous visible chimney smoke puffs rising gently in the night wind
    for (const puff of smokePuffs) {
      const t = (elapsed * 0.14 + puff.phase) % 1;
      const fadeIn = clamp(t / 0.14, 0, 1);
      const fadeOut = Math.pow(1 - t, 1.35);
      const puffAlpha = fadeIn * fadeOut * 0.48;
      if (puffAlpha <= 0.01) continue;
      const windDrift = windGust * 0.62 * t + t * 15;
      const curl = Math.sin(elapsed * 1.65 + puff.phase * Math.PI * 2 + t * 3.6) * (2.6 + t * 5.2);
      const sx = cotX + 12 + windDrift + curl + puff.offset * (0.22 + t * 0.45);
      const sy = cotY - 27 - t * 62;
      const sr = 2.8 + t * 8.4;
      const smokeGrad = c.createRadialGradient(sx, sy, 0.4, sx, sy, sr);
      smokeGrad.addColorStop(0, `rgba(232, 242, 255, ${puffAlpha.toFixed(3)})`);
      smokeGrad.addColorStop(0.55, `rgba(210, 226, 250, ${(puffAlpha * 0.58).toFixed(3)})`);
      smokeGrad.addColorStop(1, 'rgba(190, 212, 242, 0)');
      c.fillStyle = smokeGrad;
      c.beginPath();
      c.arc(sx, sy, sr, 0, Math.PI * 2);
      c.fill();
    }
    // Cottage chimney & body
    c.fillStyle = '#1a2744';
    c.fillRect(cotX + 9, cotY - 26, 6, 14);
    c.fillStyle = '#253354';
    c.fillRect(cotX - 15, cotY - 14, 30, 18);
    // Cottage roof with snow cap
    c.fillStyle = '#111b33';
    c.beginPath();
    c.moveTo(cotX - 19, cotY - 13);
    c.lineTo(cotX, cotY - 26);
    c.lineTo(cotX + 19, cotY - 13);
    c.closePath();
    c.fill();
    c.fillStyle = '#e2eeff';
    c.beginPath();
    c.moveTo(cotX - 19, cotY - 13);
    c.lineTo(cotX, cotY - 27);
    c.lineTo(cotX + 19, cotY - 13);
    c.lineTo(cotX + 15, cotY - 11);
    c.lineTo(cotX, cotY - 22);
    c.lineTo(cotX - 15, cotY - 11);
    c.closePath();
    c.fill();
    // Lit cottage window + warm glow
    const cotGlow = c.createRadialGradient(cotX - 3, cotY - 5, 1, cotX - 3, cotY - 5, 22);
    cotGlow.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
    cotGlow.addColorStop(0.45, 'rgba(251, 146, 60, 0.24)');
    cotGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    c.fillStyle = cotGlow;
    c.beginPath();
    c.arc(cotX - 3, cotY - 5, 22, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fde68a';
    c.fillRect(cotX - 7, cotY - 9, 8, 7);

    // Foreground snowy slope
    const fgSnow = c.createLinearGradient(0, winY + 186, 0, winY + winH);
    fgSnow.addColorStop(0, '#dbeafe');
    fgSnow.addColorStop(1, '#93b4e0');
    c.fillStyle = fgSnow;
    c.beginPath();
    c.moveTo(winX - 10, winY + winH);
    c.lineTo(winX - 10, winY + 206);
    c.quadraticCurveTo(0, winY + 184, winX + winW + 10, winY + 202);
    c.lineTo(winX + winW + 10, winY + winH);
    c.closePath();
    c.fill();

    // Multi-depth falling snow outside window
    for (const f of snowFlakes) {
      const fx = f.x + Math.sin(elapsed * 1.1 + f.swayPhase) * f.swayAmp + windGust * 0.12 * f.depth;
      const fy = f.y;
      if (f.golden) {
        drawBokehCircle(c, fx, fy, f.r * 3.2, [255, 224, 120], f.alpha * 0.9, true);
      } else {
        c.fillStyle = `rgba(241, 247, 255, ${f.alpha.toFixed(3)})`;
        c.beginPath();
        c.arc(fx, fy, f.r, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Subtle frost & mist in all 4 interior glass corners
    drawCornerFrost(c, winX + 2, winY + 2, 1, 1, 101);
    drawCornerFrost(c, winX + winW - 2, winY + 2, -1, 1, 211);
    drawCornerFrost(c, winX + 2, winY + winH - 2, 1, -1, 307);
    drawCornerFrost(c, winX + winW - 2, winY + winH - 2, -1, -1, 409);

    // Light frosted mist along lower pane sill edge
    c.fillStyle = 'rgba(215, 236, 255, 0.14)';
    c.fillRect(winX, winY + winH - 7, winW, 7);
    c.restore();

    // Wooden window frame & mullions
    c.save();
    c.strokeStyle = '#3b1c12';
    c.lineWidth = 12;
    drawRoundedRect(c, winX, winY, winW, winH, 6);
    c.stroke();

    c.strokeStyle = '#572b1c';
    c.lineWidth = 6;
    drawRoundedRect(c, winX + 3, winY + 3, winW - 6, winH - 6, 4);
    c.stroke();

    // Center vertical & horizontal mullions
    c.fillStyle = '#472115';
    c.fillRect(-4, winY + 4, 8, winH - 8);
    c.fillRect(winX + 4, winY + winH * 0.46 - 4, winW - 8, 8);
    // Subtle moonlight highlight along mullions
    c.fillStyle = 'rgba(186, 218, 255, 0.24)';
    c.fillRect(-4, winY + 4, 2, winH - 8);
    c.fillRect(winX + 4, winY + winH * 0.46 - 4, winW - 8, 2);

    // Window sill + cool moonlight sheen along top edge
    const sillGrad = c.createLinearGradient(0, winY + winH - 2, 0, winY + winH + 14);
    sillGrad.addColorStop(0, '#6a3622');
    sillGrad.addColorStop(0.5, '#4c2416');
    sillGrad.addColorStop(1, '#261009');
    c.fillStyle = sillGrad;
    drawRoundedRect(c, winX - 18, winY + winH - 2, winW + 36, 15, 3);
    c.fill();
    const sillMoon = c.createLinearGradient(winX - 16, winY + winH - 2, winX + winW + 16, winY + winH - 2);
    sillMoon.addColorStop(0, 'rgba(165, 210, 255, 0.06)');
    sillMoon.addColorStop(0.5, 'rgba(185, 224, 255, 0.34)');
    sillMoon.addColorStop(1, 'rgba(165, 210, 255, 0.08)');
    c.fillStyle = sillMoon;
    c.fillRect(winX - 16, winY + winH - 2, winW + 32, 3);
    c.restore();

    // Volumetric cool moonlight beam entering from window onto sill, console top & central floor
    c.save();
    c.globalCompositeOperation = 'lighter';
    const beamTopY = winY + 26;
    const beamBottomY = floorY + 148;
    const beamGrad = c.createLinearGradient(26, beamTopY, -16, beamBottomY);
    beamGrad.addColorStop(0, 'rgba(148, 198, 255, 0.085)');
    beamGrad.addColorStop(0.45, 'rgba(122, 178, 255, 0.06)');
    beamGrad.addColorStop(0.82, 'rgba(104, 162, 245, 0.03)');
    beamGrad.addColorStop(1, 'rgba(84, 140, 230, 0)');
    c.fillStyle = beamGrad;
    c.beginPath();
    c.moveTo(winX + 18, beamTopY);
    c.lineTo(winX + winW - 14, beamTopY);
    c.lineTo(winX + winW + 58, beamBottomY);
    c.lineTo(winX - 72, beamBottomY);
    c.closePath();
    c.fill();
    c.restore();

    // Velvety crimson curtains on left and right
    drawVelvetCurtain(c, winX - 18, winY - 12, winH + 28, -1, firePulse, fireX);
    drawVelvetCurtain(c, winX + winW + 18, winY - 12, winH + 28, 1, firePulse, fireX);

    // Brass curtain rod + finials
    const rodY = winY - 14;
    const rodGrad = c.createLinearGradient(0, rodY - 3, 0, rodY + 4);
    rodGrad.addColorStop(0, '#fde68a');
    rodGrad.addColorStop(0.5, '#b45309');
    rodGrad.addColorStop(1, '#451a03');
    c.fillStyle = rodGrad;
    c.fillRect(winX - 44, rodY - 3, winW + 88, 6);
    c.fillStyle = '#eab308';
    c.beginPath();
    c.arc(winX - 46, rodY, 7, 0, Math.PI * 2);
    c.arc(winX + winW + 46, rodY, 7, 0, Math.PI * 2);
    c.fill();
  }

  function drawVelvetCurtain(
    c: CanvasRenderingContext2D,
    edgeX: number,
    topY: number,
    h: number,
    dir: -1 | 1,
    firePulse: number,
    fireX: number
  ): void {
    const outerX = edgeX + dir * 48;
    const innerX = edgeX - dir * 32;
    const waistY = topY + h * 0.56;

    // Very subtle breathing & swaying motion
    const phase = dir === -1 ? 0 : 0.85;
    const sway = Math.sin(elapsed * 0.9 + phase);
    const breath = Math.cos(elapsed * 0.9 * 0.75 + phase);
    const waistSway = sway * 1.9;
    const bottomOuterSway = sway * 3.4 + breath * 0.8;
    const bottomInnerSway = sway * 3.0 - breath * 0.6;
    const bottomBreathY = breath * 1.2;
    const bottomY = topY + h + bottomBreathY;

    c.save();
    // Soft shadow cast onto wall/window
    c.fillStyle = 'rgba(8, 3, 5, 0.42)';
    c.beginPath();
    c.moveTo(outerX + dir * 5, topY + 6);
    c.quadraticCurveTo(
      innerX - dir * 8 + waistSway * 0.6,
      waistY,
      outerX + dir * 8 + bottomOuterSway,
      bottomY + 4
    );
    c.lineTo(innerX + bottomInnerSway, bottomY + 4);
    c.lineTo(innerX, topY + 6);
    c.closePath();
    c.fill();

    // Main velvet body
    const velvet = c.createLinearGradient(outerX, topY, innerX, topY + 40);
    velvet.addColorStop(0, '#5c0c14');
    velvet.addColorStop(0.35, '#991b22');
    velvet.addColorStop(0.65, '#c82832');
    velvet.addColorStop(1, '#681018');
    c.fillStyle = velvet;

    c.beginPath();
    c.moveTo(outerX, topY);
    c.lineTo(innerX, topY);
    c.quadraticCurveTo(
      edgeX - dir * 4 + waistSway * 0.45,
      waistY * 0.72,
      edgeX + dir * 10 + waistSway,
      waistY
    );
    c.quadraticCurveTo(
      edgeX - dir * 10 + waistSway * 0.85,
      topY + h * 0.78,
      innerX - dir * 8 + bottomInnerSway,
      bottomY
    );
    c.lineTo(outerX + dir * 6 + bottomOuterSway, bottomY);
    c.quadraticCurveTo(outerX - dir * 4 + waistSway * 0.5, waistY, outerX, topY);
    c.closePath();
    c.fill();

    // Vertical velvet fold highlights
    c.strokeStyle = 'rgba(255, 160, 160, 0.16)';
    c.lineWidth = 2.5;
    for (let f = 0; f < 3; f++) {
      const fx = lerp(outerX, innerX, 0.25 + f * 0.25);
      const foldWave = Math.sin(elapsed * 0.9 + phase + f * 0.85) * 1.4;
      c.beginPath();
      c.moveTo(fx, topY + 8);
      c.quadraticCurveTo(
        edgeX + dir * (6 - f * 4) + waistSway * 0.75 + foldWave,
        waistY,
        fx + dir * 4 + bottomInnerSway * 0.85 + foldWave,
        bottomY - 8
      );
      c.stroke();
    }

    // Cool moonlight rim along the inner curtain edge facing the window
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(148, 202, 255, 0.22)';
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(innerX - dir * 1.5, topY + 6);
    c.quadraticCurveTo(
      edgeX - dir * 5 + waistSway * 0.45,
      waistY * 0.72,
      edgeX + dir * 8 + waistSway,
      waistY
    );
    c.quadraticCurveTo(
      edgeX - dir * 11 + waistSway * 0.85,
      topY + h * 0.78,
      innerX - dir * 7 + bottomInnerSway,
      bottomY - 4
    );
    c.stroke();

    // Warm fireplace light spill on the right curtain's outer edge
    if (dir === 1) {
      const bounceX = lerp(outerX, fireX, 0.18);
      const curtainFireGlow = c.createRadialGradient(
        bounceX,
        topY + h * 0.72,
        6,
        outerX - 6,
        topY + h * 0.65,
        104
      );
      curtainFireGlow.addColorStop(0, `rgba(255, 148, 56, ${(0.32 * firePulse).toFixed(3)})`);
      curtainFireGlow.addColorStop(0.55, `rgba(240, 96, 28, ${(0.14 * firePulse).toFixed(3)})`);
      curtainFireGlow.addColorStop(1, 'rgba(200, 60, 15, 0)');
      c.fillStyle = curtainFireGlow;
      c.beginPath();
      c.moveTo(outerX, topY);
      c.lineTo(innerX, topY);
      c.quadraticCurveTo(
        edgeX - dir * 4 + waistSway * 0.45,
        waistY * 0.72,
        edgeX + dir * 10 + waistSway,
        waistY
      );
      c.quadraticCurveTo(
        edgeX - dir * 10 + waistSway * 0.85,
        topY + h * 0.78,
        innerX - dir * 8 + bottomInnerSway,
        bottomY
      );
      c.lineTo(outerX + dir * 6 + bottomOuterSway, bottomY);
      c.quadraticCurveTo(outerX - dir * 4 + waistSway * 0.5, waistY, outerX, topY);
      c.closePath();
      c.fill();
    }
    c.restore();

    // Golden tieback band
    c.strokeStyle = '#fbbf24';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(outerX - dir * 2 + waistSway * 0.4, waistY - 4);
    c.quadraticCurveTo(
      edgeX + dir * 8 + waistSway * 0.8,
      waistY + 8,
      edgeX + dir * 12 + waistSway,
      waistY
    );
    c.stroke();
    c.restore();
  }

  function drawConsoleAndClock(
    c: CanvasRenderingContext2D,
    floorY: number,
    firePulse: number
  ): void {
    const cabW = 246;
    const cabH = 72;
    const cabX = -cabW * 0.5;
    const cabY = floorY - cabH + 6;

    // Rear AO shadow against baseboard + layered soft contact shadows under body & legs
    const rearAo = c.createLinearGradient(0, floorY - 16, 0, floorY + 6);
    rearAo.addColorStop(0, 'rgba(5, 2, 2, 0)');
    rearAo.addColorStop(0.55, 'rgba(5, 2, 2, 0.42)');
    rearAo.addColorStop(1, 'rgba(5, 2, 2, 0)');
    c.fillStyle = rearAo;
    c.fillRect(cabX - 10, floorY - 16, cabW + 20, 22);

    drawLayeredShadowEllipse(c, -6, floorY + 8, cabW * 0.58, 12, 0.34, 0.14);
    drawLayeredShadowEllipse(c, -2, floorY + 6, cabW * 0.51, 7.5, 0.56, 0.24);
    drawLayeredShadowEllipse(c, cabX + 19, floorY + 9, 14, 4.5, 0.58, 0.22);
    drawLayeredShadowEllipse(c, cabX + cabW - 19, floorY + 9, 14, 4.5, 0.58, 0.22);

    // Legs
    c.fillStyle = '#240f09';
    c.fillRect(cabX + 14, cabY + cabH - 6, 10, 10);
    c.fillRect(cabX + cabW - 24, cabY + cabH - 6, 10, 10);

    // Cabinet body
    const bodyGrad = c.createLinearGradient(0, cabY, 0, cabY + cabH);
    bodyGrad.addColorStop(0, '#5a2c1c');
    bodyGrad.addColorStop(0.4, '#441f13');
    bodyGrad.addColorStop(1, '#29110a');
    c.fillStyle = bodyGrad;
    drawRoundedRect(c, cabX, cabY, cabW, cabH - 4, 4);
    c.fill();

    // Top overhang lip
    c.fillStyle = '#733b27';
    drawRoundedRect(c, cabX - 6, cabY - 6, cabW + 12, 9, 3);
    c.fill();
    // Cool moonlight glaze on top surface of central cabinet
    const topMoon = c.createLinearGradient(cabX - 5, cabY - 6, cabX + cabW + 5, cabY - 6);
    topMoon.addColorStop(0, 'rgba(150, 198, 255, 0.10)');
    topMoon.addColorStop(0.5, 'rgba(182, 222, 255, 0.30)');
    topMoon.addColorStop(1, 'rgba(255, 186, 120, 0.18)');
    c.fillStyle = topMoon;
    c.fillRect(cabX - 5, cabY - 6, cabW + 10, 2.5);

    // Warm firelight spill on right edge of console & ornaments
    c.save();
    c.globalCompositeOperation = 'lighter';
    const cabFire = c.createRadialGradient(
      cabX + cabW + 18 + Math.sin(elapsed * 8.2) * 3,
      cabY + cabH * 0.45,
      4,
      cabX + cabW - 12,
      cabY + cabH * 0.45,
      104
    );
    cabFire.addColorStop(0, `rgba(255, 148, 54, ${(0.34 * firePulse).toFixed(3)})`);
    cabFire.addColorStop(0.52, `rgba(235, 96, 26, ${(0.15 * firePulse).toFixed(3)})`);
    cabFire.addColorStop(1, 'rgba(180, 52, 12, 0)');
    c.fillStyle = cabFire;
    drawRoundedRect(c, cabX, cabY - 6, cabW + 6, cabH + 2, 4);
    c.fill();
    c.restore();

    // Cabinet doors & brass knobs
    c.strokeStyle = 'rgba(20, 8, 5, 0.65)';
    c.lineWidth = 2;
    c.strokeRect(cabX + 12, cabY + 12, cabW * 0.5 - 18, cabH - 24);
    c.strokeRect(6, cabY + 12, cabW * 0.5 - 18, cabH - 24);
    c.fillStyle = '#eab308';
    c.beginPath();
    c.arc(-12, cabY + cabH * 0.5, 3, 0, Math.PI * 2);
    c.arc(12, cabY + cabH * 0.5, 3, 0, Math.PI * 2);
    c.fill();

    // Luminous digital clock "12:00"
    const clkW = 74;
    const clkH = 30;
    const clkX = -clkW * 0.5;
    const clkY = cabY - clkH - 6;

    const clkCase = c.createLinearGradient(0, clkY, 0, clkY + clkH);
    clkCase.addColorStop(0, '#1e1b24');
    clkCase.addColorStop(1, '#09090d');
    c.fillStyle = clkCase;
    drawRoundedRect(c, clkX, clkY, clkW, clkH, 6);
    c.fill();
    c.strokeStyle = 'rgba(253, 224, 71, 0.35)';
    c.lineWidth = 1.5;
    c.stroke();

    // Soft additive clock glow
    c.save();
    c.globalCompositeOperation = 'lighter';
    const clkGlow = c.createRadialGradient(0, clkY + clkH * 0.5, 4, 0, clkY + clkH * 0.5, 44);
    clkGlow.addColorStop(0, 'rgba(255, 198, 92, 0.25)');
    clkGlow.addColorStop(1, 'rgba(255, 160, 48, 0)');
    c.fillStyle = clkGlow;
    c.beginPath();
    c.arc(0, clkY + clkH * 0.5, 44, 0, Math.PI * 2);
    c.fill();
    c.restore();

    const colonAlpha = 0.55 + 0.45 * Math.sin(elapsed * 3.1);
    c.save();
    c.font = '700 17px ui-monospace, "Cascadia Mono", "SFMono-Regular", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(255, 185, 64, 0.9)';
    c.shadowBlur = 10;
    c.fillStyle = '#fde68a';
    c.fillText('12', -15, clkY + clkH * 0.5 + 1);
    c.fillText('00', 17, clkY + clkH * 0.5 + 1);
    c.fillStyle = `rgba(253, 230, 138, ${colonAlpha.toFixed(3)})`;
    c.fillText(':', 1, clkY + clkH * 0.5);
    c.restore();

    // Cozy steaming hot chocolate mug on left of console
    const mugX = -78;
    const mugY = cabY - 19;
    drawLayeredShadowEllipse(c, mugX - 1, cabY - 4.5, 11.5, 3, 0.42, 0.16);
    const mugGrad = c.createLinearGradient(mugX - 9, mugY, mugX + 9, mugY);
    mugGrad.addColorStop(0, '#991b1b');
    mugGrad.addColorStop(0.45, '#dc2626');
    mugGrad.addColorStop(1, '#7f1d1d');
    c.fillStyle = mugGrad;
    drawRoundedRect(c, mugX - 9.5, mugY, 19, 14.5, 3.5);
    c.fill();

    // Hot cocoa surface & marshmallow rim
    c.fillStyle = '#451a03';
    c.beginPath();
    c.ellipse(mugX, mugY + 1.2, 8, 2.3, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(254, 243, 199, 0.86)';
    c.beginPath();
    c.ellipse(mugX - 2.5, mugY + 1, 2.4, 1.3, 0.15, 0, Math.PI * 2);
    c.ellipse(mugX + 2.8, mugY + 1.3, 2.0, 1.1, -0.2, 0, Math.PI * 2);
    c.fill();

    // Mug handle
    c.strokeStyle = '#dc2626';
    c.lineWidth = 2.4;
    c.beginPath();
    c.arc(mugX + 9.5, mugY + 7.5, 4.5, -Math.PI * 0.5, Math.PI * 0.5);
    c.stroke();

    // Continuous, legible, undulating steam wisps rising in soft curls
    c.save();
    c.lineCap = 'round';
    for (let s = 0; s < 4; s++) {
      const cycle = (elapsed * 0.34 + s * 0.25) % 1;
      const baseX = mugX - 4.5 + s * 3;
      const startY = mugY - 1 - cycle * 10;
      const riseH = 26 + cycle * 12;
      const fadeIn = clamp(cycle / 0.18, 0, 1);
      const fadeOut = Math.pow(1 - cycle, 1.25);
      const steamAlpha = fadeIn * fadeOut * 0.52;
      if (steamAlpha <= 0.01) continue;

      const curl1 = Math.sin(elapsed * 2.3 + s * 1.6 + cycle * 4.5) * (4.2 + cycle * 3.5);
      const curl2 = Math.cos(elapsed * 1.9 + s * 2.1 + cycle * 5.2) * (5.0 + cycle * 4.2);
      const endX = baseX + Math.sin(elapsed * 1.4 + s) * 4.5 + cycle * 3.5;

      c.strokeStyle = `rgba(255, 246, 232, ${(steamAlpha * 0.45).toFixed(3)})`;
      c.lineWidth = 3.2 - cycle * 1.2;
      c.beginPath();
      c.moveTo(baseX, startY);
      c.bezierCurveTo(
        baseX + curl1,
        startY - riseH * 0.34,
        baseX - curl2,
        startY - riseH * 0.68,
        endX,
        startY - riseH
      );
      c.stroke();

      c.strokeStyle = `rgba(255, 250, 240, ${steamAlpha.toFixed(3)})`;
      c.lineWidth = 1.6 - cycle * 0.5;
      c.stroke();
    }
    c.restore();

    // Small festive pine & golden berries vase on right
    const vaseX = 78;
    const vaseY = cabY - 6;
    c.fillStyle = '#14532d';
    c.beginPath();
    c.moveTo(vaseX - 16, vaseY - 10);
    c.quadraticCurveTo(vaseX, vaseY - 28, vaseX + 16, vaseY - 10);
    c.closePath();
    c.fill();
    c.fillStyle = '#ca8a04';
    drawRoundedRect(c, vaseX - 10, vaseY - 11, 20, 11, 3);
    c.fill();
    c.fillStyle = '#ef4444';
    c.beginPath();
    c.arc(vaseX - 5, vaseY - 16, 2.5, 0, Math.PI * 2);
    c.arc(vaseX + 4, vaseY - 19, 2.5, 0, Math.PI * 2);
    c.arc(vaseX + 7, vaseY - 13, 2.2, 0, Math.PI * 2);
    c.fill();
  }

  function drawChristmasTreeAndGifts(
    c: CanvasRenderingContext2D,
    treeX: number,
    floorY: number,
    firePulse: number
  ): void {
    const baseY = floorY + 26;
    const topY = -205;
    const treeH = baseY - topY - 34;

    // Soft ambient & contact shadows under tree and red skirt
    drawLayeredShadowEllipse(c, treeX - 10, baseY + 6.5, 136, 30, 0.4, 0.17);
    drawLayeredShadowEllipse(c, treeX - 3, baseY + 6, 122, 25.5, 0.54, 0.26);
    drawLayeredShadowEllipse(c, treeX - 1, baseY + 5, 113, 23.5, 0.62, 0.28);

    // Tree skirt
    c.fillStyle = '#7f1d1d';
    c.beginPath();
    c.ellipse(treeX, baseY + 2, 108, 22, 0, 0, Math.PI * 2);
    c.fill();

    // Subtle warm lateral firelight tint on right side of red skirt
    c.save();
    c.beginPath();
    c.ellipse(treeX, baseY + 2, 108, 22, 0, 0, Math.PI * 2);
    c.clip();
    const skirtWarm = c.createLinearGradient(treeX - 12, baseY + 2, treeX + 108, baseY + 2);
    skirtWarm.addColorStop(0, 'rgba(255, 148, 56, 0)');
    skirtWarm.addColorStop(0.55, `rgba(255, 148, 56, ${(0.072 * firePulse).toFixed(3)})`);
    skirtWarm.addColorStop(1, `rgba(255, 148, 56, ${(0.155 * firePulse).toFixed(3)})`);
    c.fillStyle = skirtWarm;
    c.fillRect(treeX - 108, baseY - 22, 216, 48);
    c.restore();

    c.strokeStyle = '#fbbf24';
    c.lineWidth = 2.5;
    c.beginPath();
    c.ellipse(treeX, baseY + 2, 108, 22, 0, 0, Math.PI * 2);
    c.stroke();

    // Trunk
    c.fillStyle = '#3b1d0f';
    c.fillRect(treeX - 13, baseY - 34, 26, 36);

    // Layered lush pine tiers (bottom to top)
    const tiers = 6;
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers;
      const t1 = (i + 1.18) / tiers;
      const tierBottomY = baseY - 28 - t0 * treeH * 0.88;
      const tierTopY = baseY - 28 - Math.min(1, t1) * treeH;
      const halfW = lerp(128, 34, t0);

      // Soft shadow beneath tier
      c.fillStyle = 'rgba(4, 18, 12, 0.42)';
      c.beginPath();
      c.moveTo(treeX, tierTopY + 8);
      c.lineTo(treeX + halfW * 1.01, tierBottomY + 8);
      c.quadraticCurveTo(treeX, tierBottomY + 22, treeX - halfW * 1.01, tierBottomY + 8);
      c.closePath();
      c.fill();

      // Main bough gradient
      const boughGrad = c.createLinearGradient(
        treeX - halfW,
        tierTopY,
        treeX + halfW,
        tierBottomY
      );
      boughGrad.addColorStop(0, '#0c3b27');
      boughGrad.addColorStop(0.55, '#16653e');
      boughGrad.addColorStop(1, '#0b3220');
      c.fillStyle = boughGrad;

      c.beginPath();
      c.moveTo(treeX, tierTopY);
      c.quadraticCurveTo(treeX + halfW * 0.56, lerp(tierTopY, tierBottomY, 0.56), treeX + halfW, tierBottomY);

      // Scalloped bough bottom edge
      const lobes = 5 + (tiers - i);
      for (let l = lobes; l >= 1; l--) {
        const lx1 = lerp(-halfW, halfW, l / lobes);
        const lx0 = lerp(-halfW, halfW, (l - 1) / lobes);
        const midX = (lx0 + lx1) * 0.5;
        const drop = 12 + Math.sin(l * 1.7) * 3;
        c.quadraticCurveTo(treeX + midX, tierBottomY + drop, treeX + lx0, tierBottomY);
      }

      c.quadraticCurveTo(treeX - halfW * 0.56, lerp(tierTopY, tierBottomY, 0.56), treeX, tierTopY);
      c.closePath();
      c.fill();

      // Subtle warm fire/moon rim highlight on right boughs
      c.strokeStyle = 'rgba(134, 239, 172, 0.16)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(treeX + 2, tierTopY + 3);
      c.quadraticCurveTo(treeX + halfW * 0.56, lerp(tierTopY, tierBottomY, 0.56), treeX + halfW - 3, tierBottomY - 2);
      c.stroke();
    }

    // Golden ribbon garland draped across tree
    c.save();
    c.strokeStyle = 'rgba(253, 224, 71, 0.65)';
    c.lineWidth = 3;
    c.shadowColor = 'rgba(250, 204, 21, 0.5)';
    c.shadowBlur = 8;
    for (let g = 0; g < 4; g++) {
      const gy = lerp(topY + 48, baseY - 62, g / 3.4);
      const gw = lerp(34, 104, g / 3.4);
      c.beginPath();
      c.moveTo(treeX - gw, gy - 8);
      c.quadraticCurveTo(treeX, gy + 22, treeX + gw, gy + 4);
      c.stroke();
    }
    c.restore();

    // Ornament baubles + defocused bokeh lights
    const audioBoost = 1 + smoothedAudio * 0.85;
    const wishBoost = 1 + treeFlash * 1.8;

    for (const node of treeBokeh) {
      const lx = treeX + node.nx * 116;
      const ly = lerp(topY + 18, baseY - 38, node.ny);
      if (node.isOrnament) {
        c.fillStyle = rgbStr(node.color, 0.92);
        c.beginPath();
        c.arc(lx, ly, 4.8, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(255, 255, 255, 0.72)';
        c.beginPath();
        c.arc(lx - 1.5, ly - 1.5, 1.5, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Crisp Christmas lights with tight radial halos + periodic soft 4-point sparkles
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const node of treeBokeh) {
      const lx = treeX + node.nx * 116;
      const ly = lerp(topY + 18, baseY - 38, node.ny);
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * node.speed + node.phase);
      const glintWave = Math.sin(elapsed * (0.76 + node.speed * 0.18) + node.phase * 1.9);
      const periodicGlint = Math.pow(Math.max(0, glintWave), 12);
      const haloRad =
        node.radius *
        (0.88 + 0.18 * pulse + periodicGlint * 0.22) *
        (1 + smoothedAudio * 0.22 + treeFlash * 0.35);
      const coreRad = node.coreRadius * (0.94 + 0.12 * pulse + periodicGlint * 0.18 + treeFlash * 0.22);
      const alpha = clamp((0.52 + 0.4 * pulse + periodicGlint * 0.18) * audioBoost * wishBoost, 0, 1);
      const baseSparkle =
        node.intense && (pulse > 0.62 || treeFlash > 0.12)
          ? clamp((pulse - 0.5) * 1.4 + treeFlash * 0.9, 0, 1)
          : treeFlash * 0.55;
      const sparkle = clamp(Math.max(baseSparkle, periodicGlint * 0.88), 0, 1);
      drawCrispChristmasLight(c, lx, ly, coreRad, haloRad, node.color, alpha, sparkle);
    }

    // Star golden glow & rays
    const starY = topY - 4;
    const starGlowRad = 42 * (1 + smoothedAudio * 0.26 + treeFlash * 1.0);
    drawBokehCircle(c, treeX, starY, starGlowRad, [255, 226, 120], clamp(0.75 + treeFlash * 0.5, 0, 1), true);
    if (treeFlash > 0.02) {
      drawBokehCircle(c, treeX, lerp(topY, baseY, 0.45), 165, [255, 235, 160], treeFlash * 0.42, false);
    }
    c.restore();

    // 5-pointed star at apex
    drawFivePointStar(c, treeX, starY, 17, 7.5);

    // Elegant gift boxes under the tree
    drawGiftBox(c, treeX - 68, baseY - 6, 46, 36, '#991b1b', '#fbbf24');
    drawGiftBox(c, treeX + 42, baseY - 2, 54, 40, '#1e40af', '#fde68a');
    drawGiftBox(c, treeX - 18, baseY + 6, 48, 32, '#065f46', '#f59e0b');

    // Discreet gift tag with recipientName
    const tagX = treeX + 2;
    const tagY = baseY + 20;
    c.save();
    c.translate(tagX, tagY);
    c.rotate(-0.08);

    // Soft contact shadow underneath the gift tag card
    drawLayeredShadowEllipse(c, -1, 8.5, 31, 4.5, 0.38, 0.14);
    c.fillStyle = 'rgba(10, 4, 2, 0.28)';
    drawRoundedRect(c, -28.5, -7.2, 56.5, 18.2, 4);
    c.fill();

    // Warm shaded parchment gradient
    const tagGrad = c.createLinearGradient(-28, -9, 28, 9);
    tagGrad.addColorStop(0, '#f5e4bc');
    tagGrad.addColorStop(1, '#e6cc98');
    c.fillStyle = tagGrad;
    drawRoundedRect(c, -28, -9, 56, 18, 4);
    c.fill();

    // Subtle warm ambient touch along the right side/edge of the card
    c.save();
    drawRoundedRect(c, -28, -9, 56, 18, 4);
    c.clip();
    const tagWarm = c.createLinearGradient(8, 0, 28, 0);
    tagWarm.addColorStop(0, 'rgba(255, 154, 68, 0)');
    tagWarm.addColorStop(1, `rgba(255, 154, 68, ${(0.16 * clamp(firePulse, 0.75, 1.25)).toFixed(3)})`);
    c.fillStyle = tagWarm;
    c.fillRect(6, -9, 22, 18);
    c.restore();

    const tagBorderGrad = c.createLinearGradient(-28, 0, 28, 0);
    tagBorderGrad.addColorStop(0, '#b45309');
    tagBorderGrad.addColorStop(0.7, '#d97706');
    tagBorderGrad.addColorStop(1, `rgba(251, 176, 92, ${clamp(0.72 + 0.16 * firePulse, 0, 0.95).toFixed(3)})`);
    c.strokeStyle = tagBorderGrad;
    c.lineWidth = 1;
    drawRoundedRect(c, -28, -9, 56, 18, 4);
    c.stroke();

    c.fillStyle = '#78350f';
    c.font = '600 9.5px "Georgia", serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(`Para ${formatGiftTagName(recipient)}`, 0, 0.5);
    c.restore();
  }

  function drawFivePointStar(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number
  ): void {
    c.save();
    const grad = c.createRadialGradient(cx - 2, cy - 2, 2, cx, cy, outerR);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, '#fde047');
    grad.addColorStop(1, '#d97706');
    c.fillStyle = grad;

    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.restore();
  }

  function drawGiftBox(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    boxColor: string,
    ribbonColor: string
  ): void {
    const topY = y - h;
    c.save();
    // Subtle cast shadow extending away from fireplace (left) + tight contact AO shadow
    drawLayeredShadowEllipse(c, x - 9, y + 4.5, w * 0.62, 8.5, 0.28, 0.11);
    drawLayeredShadowEllipse(c, x - 1, y + 2, w * 0.54, 5.5, 0.6, 0.28);

    // Box body
    c.fillStyle = boxColor;
    drawRoundedRect(c, x - w * 0.5, topY + 6, w, h - 6, 3);
    c.fill();

    // Box lid
    drawRoundedRect(c, x - w * 0.5 - 2, topY, w + 4, 9, 2);
    c.fill();
    c.fillStyle = 'rgba(255, 255, 255, 0.14)';
    c.fillRect(x - w * 0.5 - 2, topY, w + 4, 3);

    // Satin ribbons
    c.fillStyle = ribbonColor;
    c.fillRect(x - 3.5, topY, 7, h);
    c.fillRect(x - w * 0.5, topY + h * 0.45, w, 5);

    // Bow loops
    c.strokeStyle = ribbonColor;
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(x - 6, topY - 3, 6, 3.5, -0.35, 0, Math.PI * 2);
    c.ellipse(x + 6, topY - 3, 6, 3.5, 0.35, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  function drawFireplaceAndMantel(
    c: CanvasRenderingContext2D,
    fireX: number,
    floorY: number,
    firePulse: number
  ): void {
    const fpW = 228;
    const fpH = 196;
    const fpLeft = fireX - fpW * 0.5;
    const fpTop = floorY - fpH + 14;

    // Chimney breast rising upward
    const breastGrad = c.createLinearGradient(fpLeft, fpTop - 260, fpLeft + fpW, fpTop);
    breastGrad.addColorStop(0, '#3a1b19');
    breastGrad.addColorStop(0.5, '#4b2320');
    breastGrad.addColorStop(1, '#2c1312');
    c.fillStyle = breastGrad;
    c.fillRect(fpLeft + 16, fpTop - 320, fpW - 32, 326);

    // Stone / brick surround
    const stoneGrad = c.createLinearGradient(fpLeft, fpTop, fpLeft + fpW, floorY + 14);
    stoneGrad.addColorStop(0, '#5a3128');
    stoneGrad.addColorStop(0.5, '#48251e');
    stoneGrad.addColorStop(1, '#2b1512');
    c.fillStyle = stoneGrad;
    drawRoundedRect(c, fpLeft, fpTop, fpW, fpH, 6);
    c.fill();

    // Brick course lines
    c.save();
    c.strokeStyle = 'rgba(18, 7, 6, 0.48)';
    c.lineWidth = 1.6;
    for (let row = 0; row < 8; row++) {
      const by = fpTop + 16 + row * 22;
      c.beginPath();
      c.moveTo(fpLeft + 4, by);
      c.lineTo(fpLeft + fpW - 4, by);
      c.stroke();
      const offset = (row % 2) * 18;
      for (let bx = fpLeft + 20 + offset; bx < fpLeft + fpW - 10; bx += 38) {
        c.beginPath();
        c.moveTo(bx, by);
        c.lineTo(bx, Math.min(floorY + 12, by + 22));
        c.stroke();
      }
    }
    c.restore();

    // Soft AO shadows beside chimney surround and beneath hearth base
    const sideAoW = 14;
    const leftAo = c.createLinearGradient(fpLeft - sideAoW, 0, fpLeft, 0);
    leftAo.addColorStop(0, 'rgba(5, 2, 2, 0)');
    leftAo.addColorStop(1, 'rgba(5, 2, 2, 0.36)');
    c.fillStyle = leftAo;
    c.fillRect(fpLeft - sideAoW, fpTop, sideAoW, fpH);

    const rightAo = c.createLinearGradient(fpLeft + fpW, 0, fpLeft + fpW + sideAoW, 0);
    rightAo.addColorStop(0, 'rgba(5, 2, 2, 0.36)');
    rightAo.addColorStop(1, 'rgba(5, 2, 2, 0)');
    c.fillStyle = rightAo;
    c.fillRect(fpLeft + fpW, fpTop, sideAoW, fpH);

    drawLayeredShadowEllipse(c, fireX, floorY + 25, fpW * 0.62, 11, 0.48, 0.2);
    drawLayeredShadowEllipse(c, fireX, floorY + 23, fpW * 0.56, 6, 0.62, 0.28);

    // Raised stone hearth slab
    const hearthGrad = c.createLinearGradient(0, floorY + 6, 0, floorY + 26);
    hearthGrad.addColorStop(0, '#6c4239');
    hearthGrad.addColorStop(0.4, '#472822');
    hearthGrad.addColorStop(1, '#261310');
    c.fillStyle = hearthGrad;
    drawRoundedRect(c, fpLeft - 18, floorY + 6, fpW + 36, 18, 4);
    c.fill();

    // Warm firelight glow projected onto nearby fireplace bricks and hearth slab
    c.save();
    c.globalCompositeOperation = 'lighter';
    const brickGlow = c.createRadialGradient(
      fireX + Math.sin(elapsed * 8.6) * 3,
      floorY - 26 + Math.cos(elapsed * 11.4) * 2,
      14,
      fireX,
      floorY - 34,
      166
    );
    brickGlow.addColorStop(0, `rgba(255, 140, 50, ${(0.38 * firePulse).toFixed(3)})`);
    brickGlow.addColorStop(0.48, `rgba(235, 86, 22, ${(0.17 * firePulse).toFixed(3)})`);
    brickGlow.addColorStop(1, 'rgba(160, 42, 10, 0)');
    c.fillStyle = brickGlow;
    drawRoundedRect(c, fpLeft, fpTop, fpW, fpH, 6);
    c.fill();

    const hearthHighlight = c.createLinearGradient(fpLeft - 14, floorY + 6, fpLeft + fpW + 14, floorY + 6);
    hearthHighlight.addColorStop(0, 'rgba(255, 150, 60, 0)');
    hearthHighlight.addColorStop(0.5, `rgba(255, 182, 92, ${(0.34 * firePulse).toFixed(3)})`);
    hearthHighlight.addColorStop(1, 'rgba(255, 150, 60, 0)');
    c.fillStyle = hearthHighlight;
    c.fillRect(fpLeft - 14, floorY + 6, fpW + 28, 4);
    c.restore();

    // Firebox arched opening
    const boxW = 122;
    const boxH = 112;
    const boxLeft = fireX - boxW * 0.5;
    const boxBottom = floorY + 8;
    const boxTop = boxBottom - boxH;

    c.save();
    c.beginPath();
    c.moveTo(boxLeft, boxBottom);
    c.lineTo(boxLeft, boxTop + 34);
    c.quadraticCurveTo(fireX, boxTop - 10, boxLeft + boxW, boxTop + 34);
    c.lineTo(boxLeft + boxW, boxBottom);
    c.closePath();

    const fireboxBg = c.createRadialGradient(fireX, boxBottom - 26, 8, fireX, boxBottom - 36, 85);
    fireboxBg.addColorStop(0, '#4a1b0d');
    fireboxBg.addColorStop(0.55, '#1d0b07');
    fireboxBg.addColorStop(1, '#0c0504');
    c.fillStyle = fireboxBg;
    c.fill();
    c.clip();

    // Charred logs & glowing ember bed
    c.fillStyle = '#220f0a';
    drawRoundedRect(c, fireX - 42, boxBottom - 18, 84, 14, 6);
    c.fill();
    c.fillStyle = '#2e140c';
    c.save();
    c.translate(fireX - 8, boxBottom - 16);
    c.rotate(0.18);
    drawRoundedRect(c, -34, -6, 68, 11, 5);
    c.fill();
    c.restore();

    // Glowing coal bed & pulsing hotspots on the charred logs
    const coalGlow = c.createRadialGradient(fireX, boxBottom - 6, 6, fireX, boxBottom - 6, 54);
    coalGlow.addColorStop(0, `rgba(255, 164, 52, ${(0.92 * firePulse).toFixed(3)})`);
    coalGlow.addColorStop(0.5, `rgba(220, 62, 18, ${(0.58 * firePulse).toFixed(3)})`);
    coalGlow.addColorStop(1, 'rgba(120, 20, 5, 0)');
    c.fillStyle = coalGlow;
    c.fillRect(boxLeft, boxBottom - 34, boxW, 36);

    for (let cIdx = 0; cIdx < 5; cIdx++) {
      const cx = fireX - 28 + cIdx * 14 + Math.sin(cIdx * 2.1) * 3;
      const cy = boxBottom - 9 - (cIdx % 2) * 4;
      const coalPulse = 0.65 + 0.35 * Math.sin(elapsed * (3.4 + cIdx * 0.7) + cIdx * 1.8);
      drawBokehCircle(c, cx, cy, 7 + coalPulse * 3, [255, 148, 44], clamp(0.65 * coalPulse * firePulse, 0, 0.95), true);
    }

    // Multi-layer organic flame tongues
    c.globalCompositeOperation = 'lighter';
    for (let f = 0; f < 7; f++) {
      const fx = fireX + (f - 3) * 11 + Math.sin(elapsed * (5.2 + f * 0.7) + f) * 4;
      const fh = (52 + (3 - Math.abs(f - 3)) * 11) * (0.88 + 0.22 * Math.sin(elapsed * 7.4 + f * 1.9)) * firePulse;
      const fw = 15 + (3 - Math.abs(f - 3)) * 2.5;
      const sway = Math.sin(elapsed * 6.5 + f * 2.1) * 9;

      // Outer crimson-orange tongue
      const fGrad = c.createLinearGradient(fx, boxBottom - 10, fx + sway, boxBottom - 10 - fh);
      fGrad.addColorStop(0, 'rgba(255, 92, 24, 0.85)');
      fGrad.addColorStop(0.45, 'rgba(255, 168, 42, 0.65)');
      fGrad.addColorStop(1, 'rgba(255, 220, 90, 0)');
      c.fillStyle = fGrad;

      c.beginPath();
      c.moveTo(fx - fw, boxBottom - 8);
      c.bezierCurveTo(
        fx - fw * 0.9,
        boxBottom - 10 - fh * 0.42,
        fx + sway - fw * 0.35,
        boxBottom - 10 - fh * 0.78,
        fx + sway,
        boxBottom - 10 - fh
      );
      c.bezierCurveTo(
        fx + sway + fw * 0.35,
        boxBottom - 10 - fh * 0.78,
        fx + fw * 0.9,
        boxBottom - 10 - fh * 0.42,
        fx + fw,
        boxBottom - 8
      );
      c.closePath();
      c.fill();

      // Bright white-gold core on inner flames
      if (f >= 2 && f <= 4) {
        c.fillStyle = 'rgba(255, 244, 196, 0.55)';
        c.beginPath();
        c.moveTo(fx - fw * 0.44, boxBottom - 9);
        c.quadraticCurveTo(fx + sway * 0.5, boxBottom - 12 - fh * 0.56, fx + fw * 0.44, boxBottom - 9);
        c.closePath();
        c.fill();
      }
    }

    // Dedicated small bright rising sparks (1.0-2.0px) with fine trails clipped inside firebox
    c.lineCap = 'round';
    for (const sp of fireSparks) {
      const t = sp.life / sp.maxLife;
      const fade = (1 - t) * (1 - t * 0.35);
      const alpha = clamp(fade * (0.72 + 0.28 * firePulse), 0, 1);
      if (alpha <= 0.02) continue;

      const sx = fireX + sp.x;
      const sy = boxBottom - 8 + sp.y;
      const flutter = Math.sin(elapsed * 16 + sp.seed) * 28;
      const tailDx = -(sp.vx + flutter) * 0.042;
      const tailDy = -sp.vy * 0.048;

      const trailGrad = c.createLinearGradient(sx, sy, sx + tailDx, sy + tailDy);
      trailGrad.addColorStop(0, `rgba(255, 245, 200, ${alpha.toFixed(3)})`);
      trailGrad.addColorStop(0.45, `rgba(255, 168, 56, ${(alpha * 0.65).toFixed(3)})`);
      trailGrad.addColorStop(1, 'rgba(255, 96, 24, 0)');
      c.strokeStyle = trailGrad;
      c.lineWidth = sp.size * 0.85;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(sx + tailDx, sy + tailDy);
      c.stroke();

      c.fillStyle = `rgba(255, 250, 215, ${alpha.toFixed(3)})`;
      c.beginPath();
      c.arc(sx, sy, sp.size * 0.65, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // Rising sparks / embers (inside + surging wish embers escaping into room)
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const em of embers) {
      const t = em.life / em.maxLife;
      const alpha = (1 - t) * (em.wish ? 0.95 : 0.82);
      if (alpha <= 0.01) continue;
      const ex = fireX + em.x;
      const ey = boxBottom - 12 + em.y;
      const col: readonly [number, number, number] = em.wish
        ? [255, 232, 132]
        : [255, 158, 56];
      drawBokehCircle(c, ex, ey, em.size * (em.wish ? 4.2 : 2.8), col, alpha, true);
    }
    c.restore();

    // Carved wooden mantel shelf
    const mantelGrad = c.createLinearGradient(0, fpTop - 12, 0, fpTop + 8);
    mantelGrad.addColorStop(0, '#783b26');
    mantelGrad.addColorStop(0.5, '#522516');
    mantelGrad.addColorStop(1, '#2c110a');
    c.fillStyle = mantelGrad;
    drawRoundedRect(c, fpLeft - 14, fpTop - 10, fpW + 28, 16, 4);
    c.fill();
    c.fillStyle = 'rgba(255, 218, 175, 0.2)';
    c.fillRect(fpLeft - 12, fpTop - 10, fpW + 24, 2);

    // Garland & 3 stockings hanging from mantel
    c.save();
    c.strokeStyle = '#14532d';
    c.lineWidth = 9;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(fpLeft + 6, fpTop + 8);
    c.quadraticCurveTo(fireX, fpTop + 26, fpLeft + fpW - 6, fpTop + 8);
    c.stroke();
    c.strokeStyle = '#16a34a';
    c.lineWidth = 4;
    c.stroke();

    const stockings = [
      { ox: -58, col: '#b91c1c', phase: 0.2 },
      { ox: 0, col: '#15803d', phase: 1.7 },
      { ox: 58, col: '#991b1b', phase: 3.1 },
    ];
    for (const st of stockings) {
      const sway = Math.sin(elapsed * 1.4 + st.phase) * 0.045;
      c.save();
      c.translate(fireX + st.ox, fpTop + 14);
      c.rotate(sway);
      // Stocking body
      c.fillStyle = st.col;
      c.beginPath();
      c.moveTo(-8, 0);
      c.lineTo(8, 0);
      c.lineTo(8, 25);
      c.quadraticCurveTo(8, 35, -2, 36);
      c.lineTo(-14, 36);
      c.quadraticCurveTo(-20, 36, -19, 29);
      c.quadraticCurveTo(-18, 24, -8, 23);
      c.closePath();
      c.fill();
      // White fur cuff
      c.fillStyle = '#f8fafc';
      drawRoundedRect(c, -10, -2, 20, 8, 3);
      c.fill();
      c.restore();
    }
    c.restore();

    // Two flickering candles on mantel
    drawMantelCandle(c, fireX - 84, fpTop - 10, 26, 0.4);
    drawMantelCandle(c, fireX + 84, fpTop - 10, 30, 2.3);

    // Christmas wreath above the mantel
    const wrX = fireX;
    const wrY = fpTop - 68;
    drawChristmasWreath(c, wrX, wrY, 32);
  }

  function drawMantelCandle(
    c: CanvasRenderingContext2D,
    x: number,
    baseY: number,
    h: number,
    phase: number
  ): void {
    // Brass holder
    c.fillStyle = '#ca8a04';
    drawRoundedRect(c, x - 9, baseY - 4, 18, 4, 2);
    c.fill();
    // Wax body
    const waxGrad = c.createLinearGradient(x - 6, baseY - h, x + 6, baseY);
    waxGrad.addColorStop(0, '#fefce8');
    waxGrad.addColorStop(1, '#e7d3a6');
    c.fillStyle = waxGrad;
    drawRoundedRect(c, x - 5.5, baseY - h, 11, h - 4, 2);
    c.fill();

    // Flickering flame + additive halo
    const flicker = 0.85 + 0.15 * Math.sin(elapsed * 11 + phase) + 0.08 * Math.cos(elapsed * 17 + phase);
    const sway = Math.sin(elapsed * 6.2 + phase) * 1.6;
    const fy = baseY - h - 7;

    c.save();
    c.globalCompositeOperation = 'lighter';
    drawBokehCircle(c, x + sway * 0.5, fy, 22 * flicker, [255, 190, 80], 0.52 * flicker, true);
    c.restore();

    c.fillStyle = '#fde047';
    c.beginPath();
    c.moveTo(x, baseY - h - 1);
    c.quadraticCurveTo(x - 4, fy, x + sway, fy - 7 * flicker);
    c.quadraticCurveTo(x + 4, fy, x, baseY - h - 1);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(x + sway * 0.3, fy + 1, 1.7, 0, Math.PI * 2);
    c.fill();
  }

  function drawChristmasWreath(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number
  ): void {
    c.save();
    // Wreath shadow
    c.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    c.lineWidth = 17;
    c.beginPath();
    c.arc(cx + 2, cy + 4, r, 0, Math.PI * 2);
    c.stroke();

    // Layered foliage ring
    c.strokeStyle = '#14532d';
    c.lineWidth = 16;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = '#166534';
    c.lineWidth = 10;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();

    // Holly berries around wreath
    c.fillStyle = '#dc2626';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.25;
      c.beginPath();
      c.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.7, 0, Math.PI * 2);
      c.fill();
    }

    // Red velvet bow at bottom of wreath
    const by = cy + r;
    c.fillStyle = '#b91c1c';
    c.beginPath();
    c.moveTo(cx, by);
    c.lineTo(cx - 10, by + 18);
    c.lineTo(cx - 3, by + 16);
    c.lineTo(cx, by + 4);
    c.lineTo(cx + 3, by + 16);
    c.lineTo(cx + 10, by + 18);
    c.closePath();
    c.fill();

    c.beginPath();
    c.ellipse(cx - 10, by - 2, 10, 5.5, -0.35, 0, Math.PI * 2);
    c.ellipse(cx + 10, by - 2, 10, 5.5, 0.35, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ef4444';
    c.beginPath();
    c.arc(cx, by - 1, 4.5, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawOrnateRugAndCat(
    c: CanvasRenderingContext2D,
    rugX: number,
    rugY: number,
    firePulse: number
  ): void {
    // Ornate circular foreshortened rug with soft perimeter AO shadow
    c.save();
    drawLayeredShadowEllipse(c, rugX - 5, rugY + 6.5, 154, 48, 0.44, 0.2);
    drawLayeredShadowEllipse(c, rugX, rugY + 4, 147, 44.5, 0.5, 0.18);

    // Outer crimson border
    const rugGrad = c.createRadialGradient(rugX + 20, rugY - 8, 12, rugX, rugY, 146);
    rugGrad.addColorStop(0, '#991b22');
    rugGrad.addColorStop(0.65, '#6b1218');
    rugGrad.addColorStop(1, '#3f0a0e');
    c.fillStyle = rugGrad;
    c.beginPath();
    c.ellipse(rugX, rugY, 144, 43, 0, 0, Math.PI * 2);
    c.fill();

    // Gold ornamental ring
    c.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    c.lineWidth = 2.5;
    c.beginPath();
    c.ellipse(rugX, rugY, 128, 37, 0, 0, Math.PI * 2);
    c.stroke();

    // Inner cream medallion
    c.fillStyle = 'rgba(254, 243, 199, 0.14)';
    c.beginPath();
    c.ellipse(rugX, rugY, 92, 26, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(253, 224, 71, 0.42)';
    c.lineWidth = 1.6;
    c.stroke();

    // Scalloped rosette spokes
    c.strokeStyle = 'rgba(251, 191, 36, 0.25)';
    c.lineWidth = 1.2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(rugX + Math.cos(a) * 32, rugY + Math.sin(a) * 9);
      c.lineTo(rugX + Math.cos(a) * 90, rugY + Math.sin(a) * 25);
      c.stroke();
    }

    // Dynamic warm firelight wash cast onto the rug from the fireplace
    c.globalCompositeOperation = 'lighter';
    const rugFire = c.createRadialGradient(
      rugX + 64 + Math.sin(elapsed * 8.8) * 3.5,
      rugY - 8 + Math.cos(elapsed * 11.2) * 2,
      8,
      rugX + 46,
      rugY - 4,
      142
    );
    rugFire.addColorStop(0, `rgba(255, 146, 54, ${(0.29 * firePulse).toFixed(3)})`);
    rugFire.addColorStop(0.55, `rgba(235, 92, 24, ${(0.12 * firePulse).toFixed(3)})`);
    rugFire.addColorStop(1, 'rgba(180, 52, 12, 0)');
    c.fillStyle = rugFire;
    c.beginPath();
    c.ellipse(rugX, rugY, 144, 43, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();

    // Sleeping / purring orange tabby cat curled on the rug
    const catX = rugX - 6;
    const catY = rugY - 2;
    const isPurring = catPurrTimer > 0;
    const purrStrength = isPurring ? clamp(catPurrTimer * 2.2, 0, 1) : 0;
    const breath = 1 + Math.sin(elapsed * (isPurring ? 2.6 : 1.9)) * (0.032 + 0.008 * purrStrength);
    const purrVibX = isPurring ? Math.sin(elapsed * 46) * 0.52 * purrStrength : 0;
    const purrVibY = isPurring ? Math.cos(elapsed * 58) * 0.36 * purrStrength : 0;

    c.save();
    c.translate(catX, catY);

    // Soft layered AO & contact shadow under cat (stays grounded on rug)
    drawLayeredShadowEllipse(c, -1, 9, 45, 15.5, 0.44, 0.18);
    drawLayeredShadowEllipse(c, 3, 8, 37, 11.5, 0.6, 0.25);

    c.save();
    c.translate(purrVibX, purrVibY);

    // Fluid sinusoidal tail curving around front (+ cheerful sway when purring)
    const tailWag = Math.sin(elapsed * 1.65) * 6.5 + Math.sin(elapsed * 4.8) * 4.5 * purrStrength;
    const tailWag2 = Math.cos(elapsed * 1.65) * 4.5 + Math.cos(elapsed * 4.8) * 3.6 * purrStrength;
    c.strokeStyle = '#c85a17';
    c.lineWidth = 8;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-24, 4);
    c.bezierCurveTo(-46, 12, -34, 22 + tailWag * 0.4, -10 + tailWag2, 16 + tailWag * 0.65);
    c.stroke();
    // Cream tail tip
    c.strokeStyle = '#fed7aa';
    c.lineWidth = 6.5;
    c.beginPath();
    c.moveTo(-16 + tailWag2 * 0.6, 17 + tailWag * 0.5);
    c.lineTo(-9 + tailWag2, 16 + tailWag * 0.65);
    c.stroke();

    // Breathing curled body
    c.save();
    c.scale(1 + (breath - 1) * 0.5, breath);
    const furGrad = c.createRadialGradient(-4, -12, 4, 0, 0, 40);
    furGrad.addColorStop(0, '#fb923c');
    furGrad.addColorStop(0.65, '#d96b1c');
    furGrad.addColorStop(1, '#8c3b0d');
    c.fillStyle = furGrad;
    c.beginPath();
    c.moveTo(-34, 6);
    c.bezierCurveTo(-36, -18, 10, -24, 26, -6);
    c.bezierCurveTo(36, 4, 26, 14, 4, 13);
    c.bezierCurveTo(-16, 13, -32, 12, -34, 6);
    c.closePath();
    c.fill();

    // Tabby stripes along back
    c.strokeStyle = 'rgba(124, 45, 18, 0.55)';
    c.lineWidth = 3;
    c.lineCap = 'round';
    for (let s = 0; s < 3; s++) {
      const sx = -18 + s * 10;
      c.beginPath();
      c.moveTo(sx, -13 + s * 1.5);
      c.quadraticCurveTo(sx + 2, -5, sx - 1, 2);
      c.stroke();
    }
    c.restore();

    // Tucked paws
    c.fillStyle = '#fed7aa';
    c.beginPath();
    c.ellipse(12, 10, 8, 4.5, 0.1, 0, Math.PI * 2);
    c.ellipse(26, 8, 7, 4, -0.1, 0, Math.PI * 2);
    c.fill();

    // Cat head resting near right front
    const headX = 24;
    const headY = -5 + (breath - 1) * 18;
    const earTwitch = Math.pow(Math.max(0, Math.sin(elapsed * 0.72)), 24) * 0.14;

    // Ears
    c.fillStyle = '#ea7b28';
    c.beginPath();
    c.moveTo(headX - 11, headY - 7);
    c.lineTo(headX - 15 - earTwitch * 12, headY - 21);
    c.lineTo(headX - 3, headY - 12);
    c.closePath();
    c.fill();

    c.beginPath();
    c.moveTo(headX + 4, headY - 11);
    c.lineTo(headX + 12 + earTwitch * 10, headY - 22);
    c.lineTo(headX + 14, headY - 7);
    c.closePath();
    c.fill();

    // Inner pink ears
    c.fillStyle = '#fda4af';
    c.beginPath();
    c.moveTo(headX - 10, headY - 9);
    c.lineTo(headX - 13, headY - 17);
    c.lineTo(headX - 5, headY - 11);
    c.closePath();
    c.fill();

    // Head circle
    const headGrad = c.createRadialGradient(headX + 3, headY - 4, 2, headX, headY, 16);
    headGrad.addColorStop(0, '#fb923c');
    headGrad.addColorStop(1, '#b45309');
    c.fillStyle = headGrad;
    c.beginPath();
    c.ellipse(headX, headY, 15, 13, 0, 0, Math.PI * 2);
    c.fill();

    // Cream cheeks / muzzle
    c.fillStyle = '#ffedd5';
    c.beginPath();
    c.ellipse(headX + 2, headY + 4.5, 8, 5.5, 0, 0, Math.PI * 2);
    c.fill();

    // Tiny pink nose
    c.fillStyle = '#fb7185';
    c.beginPath();
    c.arc(headX + 3, headY + 3, 2, 0, Math.PI * 2);
    c.fill();

    // Occasional sleepy blink / relaxed eye opening, or happy arched eyes (^ ^) while purring
    if (purrStrength > 0.05) {
      // Soft rosy purr blush on cheeks
      c.fillStyle = `rgba(251, 113, 133, ${(0.28 * purrStrength).toFixed(3)})`;
      c.beginPath();
      c.ellipse(headX - 7, headY + 3.5, 3.2, 1.8, 0, 0, Math.PI * 2);
      c.ellipse(headX + 10, headY + 3.5, 3.2, 1.8, 0, 0, Math.PI * 2);
      c.fill();

      // Happy upward-arched eyes (^ ^)
      c.strokeStyle = '#7c2d12';
      c.lineWidth = 1.8;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(headX - 5, headY + 1.2, 3.2, Math.PI + 0.25, Math.PI * 2 - 0.25);
      c.stroke();
      c.beginPath();
      c.arc(headX + 8, headY + 1.2, 3.2, Math.PI + 0.25, Math.PI * 2 - 0.25);
      c.stroke();
    } else {
      const cycle = elapsed % 5.6;
      const eyeOpen = cycle > 1.2 && cycle < 2.6 ? Math.sin(((cycle - 1.2) / 1.4) * Math.PI) : 0;
      if (eyeOpen > 0.15) {
        c.fillStyle = '#1f2937';
        c.beginPath();
        c.ellipse(headX - 5, headY - 1, 2.4, 2.2 * eyeOpen, 0, 0, Math.PI * 2);
        c.ellipse(headX + 8, headY - 1, 2.4, 2.2 * eyeOpen, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#bef264';
        c.beginPath();
        c.arc(headX - 5, headY - 1, 1.3 * eyeOpen, 0, Math.PI * 2);
        c.arc(headX + 8, headY - 1, 1.3 * eyeOpen, 0, Math.PI * 2);
        c.fill();
      } else {
        // Closed peaceful eyelids
        c.strokeStyle = '#7c2d12';
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(headX - 5, headY - 1, 3, 0.2, Math.PI - 0.2);
        c.stroke();
        c.beginPath();
        c.arc(headX + 8, headY - 1, 3, 0.2, Math.PI - 0.2);
        c.stroke();
      }
    }

    // Subtle warm amber rim light on right contour of back, right ear, and right cheek (keeping face/eyes/fur crisp)
    const rimAlpha = (0.14 * firePulse).toFixed(3);
    c.save();
    c.strokeStyle = `rgba(245, 130, 42, ${rimAlpha})`;
    c.lineCap = 'round';

    // Right contour of the back (lomo)
    c.save();
    c.scale(1 + (breath - 1) * 0.5, breath);
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(2, -16.5);
    c.bezierCurveTo(13, -15.5, 21, -11.5, 26, -6);
    c.stroke();
    c.restore();

    // Right outer edge of the right ear (oreja derecha)
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(headX + 12 + earTwitch * 10, headY - 22);
    c.lineTo(headX + 14, headY - 7);
    c.stroke();

    // Right cheek contour (mejilla derecha)
    c.lineWidth = 2.0;
    c.beginPath();
    c.ellipse(headX, headY, 14.5, 12.5, 0, -0.45, 0.85);
    c.stroke();
    c.restore();

    c.restore(); // end purr vibration transform

    // Floating hearts & music notes emitted when cat is petted
    if (catParticles.length > 0) {
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const p of catParticles) {
        const t = clamp(p.life / p.maxLife, 0, 1);
        const fadeIn = clamp(t / 0.16, 0, 1);
        const fadeOut = Math.pow(1 - t, 1.3);
        const alpha = fadeIn * fadeOut * 0.95;
        if (alpha <= 0.02) continue;

        const scalePop = lerp(0.72, 1.12, clamp(t / 0.25, 0, 1));
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.scale(scalePop, scalePop);
        c.font = `700 ${p.size.toFixed(1)}px "Segoe UI Symbol", "Apple Color Emoji", system-ui, sans-serif`;
        c.shadowColor = rgbStr(p.color, alpha * 0.72);
        c.shadowBlur = 7;
        c.fillStyle = rgbStr(p.color, alpha);
        c.fillText(p.symbol, 0, 0);
        c.restore();
      }
      c.restore();
    }

    c.restore();
  }

  function drawDustMotes(
    c: CanvasRenderingContext2D,
    fireX: number,
    floorY: number,
    spread: number,
    firePulse: number
  ): void {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const m of dustMotes) {
      const mx = m.x * spread;
      const my = m.y;

      // Proximity to volumetric window moonlight beam (winY=-208, winW=310 -> beam from y=-182 to floorY+148)
      let moonFactor = 0;
      if (my >= -195 && my <= floorY + 150) {
        const tBeam = clamp((my + 182) / (floorY + 148 + 182), 0, 1);
        const beamCenterX = lerp(2, -7, tBeam);
        const beamHalfW = lerp(139, 220, tBeam);
        const normDist = Math.abs(mx - beamCenterX) / beamHalfW;
        moonFactor = clamp(1 - (normDist - 0.55) / 0.55, 0, 1);
      }

      // Proximity to fireplace warm glow
      const distFire = Math.hypot(mx - fireX, (my - (floorY - 28)) * 0.85);
      const fireFactor = clamp(1 - distFire / (240 * spread + 40), 0, 1);

      let r = 240;
      let g = 230;
      let b = 214;
      const totalLight = moonFactor + fireFactor;
      if (totalLight > 0.001) {
        const mixStrength = Math.min(1, totalLight);
        const targetR = (180 * moonFactor + 255 * fireFactor) / totalLight;
        const targetG = (218 * moonFactor + 198 * fireFactor) / totalLight;
        const targetB = (255 * moonFactor + 120 * fireFactor) / totalLight;
        r = Math.round(lerp(r, targetR, mixStrength));
        g = Math.round(lerp(g, targetG, mixStrength));
        b = Math.round(lerp(b, targetB, mixStrength));
      }

      const twinkle = 0.82 + 0.18 * Math.sin(elapsed * 1.45 + m.phase);
      const lightBoost = 1 + fireFactor * 0.16 * clamp(firePulse, 0.8, 1.2) + moonFactor * 0.14;
      const alpha = clamp(m.alpha * twinkle * lightBoost, 0.08, 0.28);

      // Soft outer halo + crisp dust core
      c.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.28).toFixed(3)})`;
      c.beginPath();
      c.arc(mx, my, m.r * 2.1, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      c.beginPath();
      c.arc(mx, my, m.r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawTopBokehGarland(
    c: CanvasRenderingContext2D,
    spanHalfW: number,
    topY: number
  ): void {
    // Graceful swagged pine garland across top of frame
    c.save();
    const sag = 34;
    c.strokeStyle = '#0f3d26';
    c.lineWidth = 13;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-spanHalfW, topY);
    c.quadraticCurveTo(-spanHalfW * 0.5, topY + sag, 0, topY + 6);
    c.quadraticCurveTo(spanHalfW * 0.5, topY + sag, spanHalfW, topY);
    c.stroke();

    c.strokeStyle = '#15803d';
    c.lineWidth = 6;
    c.stroke();

    // Glowing bokeh bulbs along garland
    c.globalCompositeOperation = 'lighter';
    for (const bulb of topBulbs) {
      const t = bulb.t;
      let bx: number;
      let by: number;
      if (t < 0.5) {
        const u = t * 2;
        const p0x = -spanHalfW;
        const p1x = -spanHalfW * 0.5;
        const p2x = 0;
        const p0y = topY;
        const p1y = topY + sag;
        const p2y = topY + 6;
        bx = (1 - u) * (1 - u) * p0x + 2 * (1 - u) * u * p1x + u * u * p2x;
        by = (1 - u) * (1 - u) * p0y + 2 * (1 - u) * u * p1y + u * u * p2y;
      } else {
        const u = (t - 0.5) * 2;
        const p0x = 0;
        const p1x = spanHalfW * 0.5;
        const p2x = spanHalfW;
        const p0y = topY + 6;
        const p1y = topY + sag;
        const p2y = topY;
        bx = (1 - u) * (1 - u) * p0x + 2 * (1 - u) * u * p1x + u * u * p2x;
        by = (1 - u) * (1 - u) * p0y + 2 * (1 - u) * u * p1y + u * u * p2y;
      }

      const pulse = 0.62 + 0.38 * Math.sin(elapsed * 2.1 + bulb.phase);
      const haloRad = bulb.radius * (0.9 + 0.16 * pulse) * (1 + smoothedAudio * 0.22 + wishEnergy * 0.28);
      const coreRad = bulb.coreRadius * (0.94 + 0.12 * pulse);
      const alpha = clamp((0.5 + 0.36 * pulse) * (1 + smoothedAudio * 0.5), 0, 1);
      const sparkle = pulse > 0.78 || wishEnergy > 0.2 ? clamp((pulse - 0.72) * 1.4 + wishEnergy * 0.5, 0, 0.75) : 0;
      drawCrispChristmasLight(c, bx, by + 5, coreRad, haloRad, bulb.color, alpha, sparkle);
    }
    c.restore();
  }

  return {
    id: 'christmasEve',
    rendererType: '2d',

    init(targetCanvas: HTMLCanvasElement, recipientName: string): void {
      canvas = targetCanvas;
      ctx = targetCanvas.getContext('2d', { alpha: false });
      recipient = recipientName;
      elapsed = 0;
      wishEnergy = 0;
      treeFlash = 0;
      windGust = 0;
      shootingStar = null;
      shootingStarTimer = 3.2;
      catPurrTimer = 0;
      catReactionEmitAccum = 0;
      catParticles = [];
      isHoveringCat = false;
      pointerDownOnCat = false;
      pointerDownId = null;
      initialCursor = targetCanvas.style.cursor;
      pointerTargetX = 0;
      pointerTargetY = 0;
      pointerX = 0;
      pointerY = 0;
      buildParticles();

      const updatePointer = (e: PointerEvent) => {
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        pointerTargetX = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        pointerTargetY = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      };

      onPointerMove = (e: PointerEvent) => {
        updatePointer(e);
        if (!canvas) return;
        const hovering = isPointerOverCat(e);
        if (hovering !== isHoveringCat) {
          isHoveringCat = hovering;
          canvas.style.cursor = hovering ? 'pointer' : 'default';
        }
      };

      onPointerDown = (e: PointerEvent) => {
        updatePointer(e);
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        pointerDownId = e.pointerId;
        pointerDownOnCat = isPointerOverCat(e);
      };

      onPointerUp = (e: PointerEvent) => {
        if (pointerDownId !== null && e.pointerId !== pointerDownId) {
          return;
        }
        const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
        if (pointerDownOnCat && dist < 8) {
          triggerCatPurr();
        }
        pointerDownOnCat = false;
        pointerDownId = null;
      };

      onPointerCancel = () => {
        pointerDownOnCat = false;
        pointerDownId = null;
      };

      onPointerLeave = () => {
        pointerTargetX = 0;
        pointerTargetY = 0;
        isHoveringCat = false;
        pointerDownOnCat = false;
        pointerDownId = null;
        if (canvas) {
          canvas.style.cursor = 'default';
        }
      };

      targetCanvas.addEventListener('pointermove', onPointerMove);
      targetCanvas.addEventListener('pointerdown', onPointerDown);
      targetCanvas.addEventListener('pointerup', onPointerUp);
      targetCanvas.addEventListener('pointercancel', onPointerCancel);
      targetCanvas.addEventListener('pointerleave', onPointerLeave);
    },

    resize(nextW: number, nextH: number, nextDpr: number): void {
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      dpr = Math.max(1, nextDpr);
      if (canvas) {
        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(height * dpr));
      }
    },

    setCameraMode(mode: CameraMode): void {
      cameraMode = mode;
      if (mode === 'auto') {
        pointerTargetX = 0;
        pointerTargetY = 0;
      }
    },

    setAudioLevel(level: number): void {
      audioLevel = clamp(level, 0, 1);
    },

    triggerWish(): void {
      wishEnergy = 1.0;
      treeFlash = 1.0;

      // Launch a wave of bright golden embers from the fireplace
      for (let i = 0; i < 42; i++) {
        embers.push(spawnFireEmber(0, true, i + Math.floor(elapsed * 60)));
      }

      // Turn a burst of outdoor snowflakes golden
      for (let i = 0; i < 22; i++) {
        const idx = Math.floor(Math.random() * snowFlakes.length);
        snowFlakes[idx].golden = true;
      }
    },

    update(dt: number, totalElapsed: number): void {
      elapsed = totalElapsed;
      smoothedAudio = lerp(smoothedAudio, audioLevel, Math.min(1, dt * 8));
      wishEnergy = Math.max(0, wishEnergy - dt * 0.45);
      treeFlash = Math.max(0, treeFlash - dt * 0.85);

      // Smooth camera motion / parallax
      pointerX = lerp(pointerX, pointerTargetX, Math.min(1, dt * 4.5));
      pointerY = lerp(pointerY, pointerTargetY, Math.min(1, dt * 4.5));

      if (cameraMode === 'auto') {
        const targetX = Math.sin(elapsed * 0.24) * 14;
        const targetY = Math.cos(elapsed * 0.18) * 6;
        const targetZoom = 1.012 + Math.sin(elapsed * 0.15) * 0.012;
        camOffsetX = lerp(camOffsetX, targetX, Math.min(1, dt * 3));
        camOffsetY = lerp(camOffsetY, targetY, Math.min(1, dt * 3));
        camZoom = lerp(camZoom, targetZoom, Math.min(1, dt * 3));
      } else {
        camOffsetX = lerp(camOffsetX, -pointerX * 36, Math.min(1, dt * 5));
        camOffsetY = lerp(camOffsetY, -pointerY * 18, Math.min(1, dt * 5));
        camZoom = lerp(camZoom, 1.032, Math.min(1, dt * 4));
      }

      // Smoothly shifting outdoor wind gusts for snow & cottage chimney smoke
      const targetWind =
        Math.sin(elapsed * 0.29) * 24 +
        Math.sin(elapsed * 0.67 + 1.3) * 13 +
        Math.cos(elapsed * 0.15) * 9;
      windGust = lerp(windGust, targetWind, Math.min(1, dt * 1.6));

      // Update window snowflakes
      for (const f of snowFlakes) {
        f.y += f.speed * dt * (f.golden ? 1.35 : 1);
        f.x += windGust * (0.45 + f.depth * 0.75) * dt;
        if (f.x < -185) f.x += 370;
        else if (f.x > 185) f.x -= 370;
        if (f.y > 54) {
          f.y = -218;
          f.x = (Math.random() - 0.5) * 350;
          f.golden = false;
        }
      }

      // Update occasional shooting star across window sky (~6-8 seconds)
      if (shootingStar) {
        shootingStar.life += dt;
        shootingStar.x += shootingStar.vx * dt;
        shootingStar.y += shootingStar.vy * dt;
        if (shootingStar.life >= shootingStar.maxLife) {
          shootingStar = null;
          shootingStarTimer = 6 + Math.random() * 2;
        }
      } else {
        shootingStarTimer -= dt;
        if (shootingStarTimer <= 0) {
          shootingStar = spawnShootingStar();
        }
      }

      // Update cat purr state & floating heart/music-note particles
      if (catPurrTimer > 0) {
        catPurrTimer = Math.max(0, catPurrTimer - dt);
        if (catPurrTimer > 0.35) {
          catReactionEmitAccum += dt;
          if (catReactionEmitAccum >= 0.32) {
            catReactionEmitAccum -= 0.32;
            spawnCatReactionParticle(false);
          }
        }
      }
      for (let i = catParticles.length - 1; i >= 0; i--) {
        const p = catParticles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          catParticles.splice(i, 1);
          continue;
        }
        const sway = Math.sin(elapsed * 2.7 + p.swayPhase) * p.swayAmp;
        p.x += (p.vx + sway) * dt;
        p.y += p.vy * dt;
        p.rot += p.rotSpeed * dt;
      }

      // Update fireplace embers
      for (let i = embers.length - 1; i >= 0; i--) {
        const em = embers[i];
        em.life += dt;
        if (em.life >= em.maxLife) {
          if (em.wish) {
            embers.splice(i, 1);
          } else {
            embers[i] = spawnFireEmber(0, false, i);
          }
          continue;
        }
        const curl = Math.sin(elapsed * 4.2 + em.seed) * (em.wish ? 42 : 16);
        em.x += (em.vx + curl) * dt;
        em.y += em.vy * dt;
        if (em.wish) {
          em.vy -= 14 * dt;
        }
      }

      // Update small rapid fireplace sparks
      for (let i = 0; i < fireSparks.length; i++) {
        const sp = fireSparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          fireSparks[i] = spawnFireSpark(0, i);
          continue;
        }
        const flutter = Math.sin(elapsed * 16 + sp.seed) * 28;
        sp.x += (sp.vx + flutter) * dt;
        sp.y += sp.vy * dt;
        sp.vy -= 26 * dt;
      }

      // Update floating room dust motes with slow organic drift
      for (const m of dustMotes) {
        const swayX = Math.sin(elapsed * m.driftSpeed + m.phase) * m.driftAmp;
        const swayY = Math.cos(elapsed * (m.driftSpeed * 0.78) + m.phase * 1.3) * (m.driftAmp * 0.65);
        m.x += (m.vx + swayX) * dt;
        m.y += (m.vy + swayY) * dt;
        if (m.x < -470) m.x = 470;
        else if (m.x > 470) m.x = -470;
        if (m.y < -235) m.y = 225;
        else if (m.y > 225) m.y = -235;
      }
    },

    render(): void {
      if (!ctx) return;
      const c = ctx;

      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = '#12080c';
      c.fillRect(0, 0, width, height);

      const { scale, originX, originY, spread } = computeLayout();
      const floorY = 128;
      const treeX = -355 * spread;
      const fireX = 355 * spread;
      const rugX = fireX - 118 * spread;
      const rugY = floorY + 78;

      const firePulse =
        0.85 +
        0.12 * Math.sin(elapsed * 6.8) +
        0.07 * Math.cos(elapsed * 13.7) +
        0.045 * Math.sin(elapsed * 23.1) +
        0.035 * Math.sin(elapsed * 2.4) +
        smoothedAudio * 0.25 +
        wishEnergy * 0.35;

      c.save();
      c.translate(originX, originY);
      c.scale(scale * camZoom, scale * camZoom);
      c.translate(camOffsetX, camOffsetY);

      // 1. Warm room walls, wainscoting, wooden floor & dynamic firelight reflection
      drawRoomBackdrop(c, firePulse, fireX, floorY);

      // 2. Central wide window (with subtle parallax on exterior night world) & velvet curtains
      drawWindowAndCurtains(c, camOffsetX * 0.4, camOffsetY * 0.4, firePulse, fireX, floorY);

      // 3. Console cabinet & luminous 12:00 clock beneath window
      drawConsoleAndClock(c, floorY, firePulse);

      // 4. HD Christmas tree, crisp lights & gifts on the left
      drawChristmasTreeAndGifts(c, treeX, floorY, firePulse);

      // 5. Brick/stone fireplace, wreath, candles, stockings & particle fire on the right
      drawFireplaceAndMantel(c, fireX, floorY, firePulse);

      // 6. Foreground plane (extra gentle parallax) for rug, sleeping cat & top garland
      c.save();
      c.translate(camOffsetX * 0.18, camOffsetY * 0.14);
      drawOrnateRugAndCat(c, rugX, rugY, firePulse);
      drawDustMotes(c, fireX, floorY, spread, firePulse);
      drawTopBokehGarland(c, 535 * spread, -268);
      c.restore();

      c.restore();

      // Reinforced cinematic dark room vignette in screen space
      const vig = c.createRadialGradient(
        width * 0.5,
        height * 0.52,
        Math.min(width, height) * 0.26,
        width * 0.5,
        height * 0.52,
        Math.max(width, height) * 0.78
      );
      vig.addColorStop(0, 'rgba(20, 8, 5, 0)');
      vig.addColorStop(0.58, 'rgba(8, 3, 4, 0.22)');
      vig.addColorStop(1, 'rgba(5, 2, 3, 0.58)');
      c.fillStyle = vig;
      c.fillRect(0, 0, width, height);
    },

    destroy(): void {
      if (canvas) {
        if (onPointerMove) canvas.removeEventListener('pointermove', onPointerMove);
        if (onPointerDown) canvas.removeEventListener('pointerdown', onPointerDown);
        if (onPointerUp) canvas.removeEventListener('pointerup', onPointerUp);
        if (onPointerCancel) canvas.removeEventListener('pointercancel', onPointerCancel);
        if (onPointerLeave) canvas.removeEventListener('pointerleave', onPointerLeave);
        canvas.style.cursor = initialCursor;
      }
      onPointerMove = null;
      onPointerDown = null;
      onPointerUp = null;
      onPointerCancel = null;
      onPointerLeave = null;
      isHoveringCat = false;
      pointerDownOnCat = false;
      pointerDownId = null;
      catPurrTimer = 0;
      catReactionEmitAccum = 0;
      catParticles = [];
      shootingStar = null;
      snowFlakes = [];
      embers = [];
      fireSparks = [];
      treeBokeh = [];
      topBulbs = [];
      stars = [];
      smokePuffs = [];
      dustMotes = [];
      ctx = null;
      canvas = null;
    },
  };
}
