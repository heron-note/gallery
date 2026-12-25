import * as THREE from 'three';
import { ShadingMode } from '../types/character';
// [展示室ポート] テクスチャは引数のハッシュで共有し、キャラごとの再生成を避ける
import { sharedTextureGet, sharedTextureSet, stableStringify } from './galleryConfig';

let cachedToonGradient: THREE.DataTexture | null = null;

export function getToonGradientMap(): THREE.DataTexture {
  if (cachedToonGradient) return cachedToonGradient;
  // Rich, clean Japanese anime / JRPG cel-shading ramp with clear 3D form depth (never flat MS-Paint white!)
  const colors = new Uint8Array([
    146, 146, 174, 255,
    194, 194, 214, 255,
    234, 234, 244, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedToonGradient = tex;
  return tex;
}

export interface MaterialOptions {
  color: string | number;
  roughness?: number;
  metalness?: number;
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
  alphaTest?: number;
  side?: THREE.Side;
  emissive?: string | number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
}

export function createCharMaterial(
  shading: ShadingMode,
  opts: MaterialOptions
): THREE.Material {
  const baseColor = opts.vertexColors ? 0xffffff : opts.color;

  if (shading === 'toon') {
    return new THREE.MeshToonMaterial({
      color: baseColor,
      gradientMap: getToonGradientMap(),
      vertexColors: opts.vertexColors ?? false,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      alphaTest: opts.alphaTest ?? 0,
      side: opts.side ?? THREE.FrontSide,
      emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      map: opts.map ?? null,
      bumpMap: opts.bumpMap ?? null,
      bumpScale: opts.bumpScale ?? 0.008,
    });
  }

  return new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: opts.roughness ?? 0.62,
    metalness: opts.metalness ?? 0.04,
    vertexColors: opts.vertexColors ?? false,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    alphaTest: opts.alphaTest ?? 0,
    side: opts.side ?? THREE.FrontSide,
    emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    map: opts.map ?? null,
    bumpMap: opts.bumpMap ?? null,
    bumpScale: opts.bumpScale ?? 0.008,
  });
}

function createEyeTextureImpl(irisColorHex: string, irisSize: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2 + 4;

  // Sclera base
  ctx.fillStyle = '#fcfdff';
  ctx.fillRect(0, 0, size, size);

  // Subtle top eyelid shadow over sclera
  const scleraShadow = ctx.createLinearGradient(0, 0, 0, size * 0.45);
  scleraShadow.addColorStop(0, 'rgba(95, 108, 145, 0.42)');
  scleraShadow.addColorStop(0.55, 'rgba(130, 145, 175, 0.14)');
  scleraShadow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = scleraShadow;
  ctx.fillRect(0, 0, size, size);

  const baseColor = new THREE.Color(irisColorHex);
  const darkColor = baseColor.clone().multiplyScalar(0.32);
  const midColor = baseColor.clone();
  const brightColor = baseColor.clone().lerp(new THREE.Color('#ffffff'), 0.55);

  const rx = 64 * irisSize;
  const ry = 76 * irisSize;

  // Iris clipped region
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();

  // Vertical base gradient of iris
  const irisGrad = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
  irisGrad.addColorStop(0, `#${darkColor.getHexString()}`);
  irisGrad.addColorStop(0.35, `#${midColor.getHexString()}`);
  irisGrad.addColorStop(0.78, `#${brightColor.getHexString()}`);
  irisGrad.addColorStop(1, `#${midColor.getHexString()}`);
  ctx.fillStyle = irisGrad;
  ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);

  // Subtle radial iris fibers
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * rx * 0.28, cy + Math.sin(angle) * ry * 0.28);
    ctx.lineTo(cx + Math.cos(angle) * rx * 0.92, cy + Math.sin(angle) * ry * 0.92);
    ctx.stroke();
  }

  // Lower luminous crescent
  const glowGrad = ctx.createRadialGradient(
    cx,
    cy + ry * 0.45,
    rx * 0.08,
    cx,
    cy + ry * 0.45,
    rx * 0.72
  );
  glowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  glowGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.22)');
  glowGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);

  // Pupil
  ctx.beginPath();
  ctx.ellipse(cx, cy - 2, rx * 0.36, ry * 0.38, 0, 0, Math.PI * 2);
  ctx.fillStyle = `#${darkColor.clone().multiplyScalar(0.55).getHexString()}`;
  ctx.fill();

  // Inner pupil depth highlight ring
  ctx.beginPath();
  ctx.ellipse(cx, cy - 2, rx * 0.42, ry * 0.44, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Upper eyelid shadow over iris
  const topDark = ctx.createLinearGradient(0, cy - ry, 0, cy + ry * 0.1);
  topDark.addColorStop(0, 'rgba(15, 18, 35, 0.65)');
  topDark.addColorStop(0.6, 'rgba(15, 18, 35, 0.12)');
  topDark.addColorStop(1, 'rgba(15, 18, 35, 0)');
  ctx.fillStyle = topDark;
  ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 1.2);

  ctx.restore();

  // Crisp limbal ring
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `#${darkColor.clone().multiplyScalar(0.75).getHexString()}`;
  ctx.lineWidth = 5;
  ctx.stroke();

  // Main catchlight (top-left)
  ctx.beginPath();
  ctx.ellipse(cx - rx * 0.38, cy - ry * 0.34, rx * 0.24, ry * 0.2, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();

  // Secondary sparkle (bottom-right)
  ctx.beginPath();
  ctx.arc(cx + rx * 0.36, cy + ry * 0.34, rx * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fill();

  // Micro highlight
  ctx.beginPath();
  ctx.arc(cx + rx * 0.22, cy - ry * 0.48, rx * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createBlushTextureImpl(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 118, 138, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 135, 152, 0.38)');
  grad.addColorStop(1, 'rgba(255, 145, 160, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle cute anime blush lines
  ctx.strokeStyle = 'rgba(255, 92, 120, 0.36)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    const ox = size / 2 + i * 16;
    ctx.beginPath();
    ctx.moveTo(ox - 5, size / 2 + 8);
    ctx.lineTo(ox + 5, size / 2 - 8);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a crisp Japanese anime / VRoid-style painted hair texture (512x512 RGBA) with:
 * - Fine vertical hair strand strokes & soft depth shading
 * - Characteristic Japanese anime zig-zag Angel Ring ("天使の輪") highlight band
 * - Optional alpha-cut feathered anime hair tips along the bottom hem (zero plastic visor look!)
 */
function createAnimeHairTextureImpl(options: {
  rootColorHex: string;
  tipColorHex: string;
  useGradient: boolean;
  gloss: number;
  tipStyle: 'none' | 'blunt' | 'feathered';
  strandCount?: number;
}): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, W, H);

  const root = new THREE.Color(options.rootColorHex);
  const tip = new THREE.Color(options.useGradient ? options.tipColorHex : options.rootColorHex);
  const dark = root.clone().multiplyScalar(0.58);
  const bright = root.clone().lerp(new THREE.Color('#ffffff'), 0.36);

  // Build bottom-hem silhouette (crisp straight Japanese 'ぱっつん' vs softly feathered tips!)
  ctx.save();
  if (options.tipStyle === 'blunt') {
    // True Japanese straight 'ぱっつん' bangs: clean horizontal line at 94-98% with only tiny delicate vertical slits!
    const locks = options.strandCount ?? 9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H * 0.96);

    for (let i = locks - 1; i >= 0; i--) {
      const xRight = ((i + 1) / locks) * W;
      const xLeft = (i / locks) * W;
      const lockW = W / locks;
      const seed = Math.sin(i * 3.7 + 0.8) * 0.5 + 0.5;
      const flatY = H * (0.945 + seed * 0.025);
      // Narrow delicate anime hair slit between bangs locks (only 10-14% deep, very slender!)
      const slitDepth = i === 0 ? flatY : H * (0.83 + seed * 0.06);

      ctx.lineTo(xRight - lockW * 0.08, flatY);
      ctx.lineTo(xLeft + lockW * 0.1, flatY);
      if (i > 0) {
        ctx.quadraticCurveTo(xLeft + lockW * 0.03, slitDepth + 14, xLeft, slitDepth);
        ctx.quadraticCurveTo(xLeft - lockW * 0.03, slitDepth + 14, xLeft - lockW * 0.06, flatY);
      }
    }
    ctx.lineTo(0, H * 0.96);
    ctx.closePath();
    ctx.clip();
  } else if (options.tipStyle === 'feathered') {
    const locks = options.strandCount ?? 11;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H * 0.78);

    for (let i = locks - 1; i >= 0; i--) {
      const xRight = ((i + 1) / locks) * W;
      const xLeft = (i / locks) * W;
      const xMid = (xLeft + xRight) * 0.5;
      const seed = Math.sin(i * 4.7 + 1.3) * 0.5 + 0.5;
      const tipY = H * (0.9 + seed * 0.09);
      const notchY = H * (0.72 + (1 - seed) * 0.12);
      const tipShift = (seed - 0.5) * (W / locks) * 0.22;

      ctx.quadraticCurveTo(xRight - (W / locks) * 0.16, tipY * 0.95, xMid + tipShift, tipY);
      ctx.quadraticCurveTo(xLeft + (W / locks) * 0.16, tipY * 0.93, xLeft, notchY);
    }
    ctx.closePath();
    ctx.clip();
  }

  // Vertical base-to-tip gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, `#${root.clone().multiplyScalar(0.85).getHexString()}`);
  baseGrad.addColorStop(0.28, `#${root.getHexString()}`);
  baseGrad.addColorStop(0.7, `#${root.clone().lerp(tip, 0.55).getHexString()}`);
  baseGrad.addColorStop(1, `#${tip.getHexString()}`);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  // Crisp vertical anime strand lines (alternating soft shadows and light sheen lines)
  const fineLines = 64;
  for (let i = 0; i < fineLines; i++) {
    const x = (i / fineLines) * W;
    const isShadow = i % 3 === 0;
    const w = isShadow ? 4.5 : 2.5;
    ctx.fillStyle = isShadow
      ? `rgba(${Math.round(dark.r * 255)}, ${Math.round(dark.g * 255)}, ${Math.round(dark.b * 255)}, 0.48)`
      : `rgba(${Math.round(bright.r * 255)}, ${Math.round(bright.g * 255)}, ${Math.round(bright.b * 255)}, 0.16)`;
    ctx.fillRect(x, 0, w, H);
  }

  // Distinct deeper parting grooves matching the feathered lock boundaries
  const locks = options.strandCount ?? 11;
  for (let i = 0; i <= locks; i++) {
    const x = (i / locks) * W;
    const gGrad = ctx.createLinearGradient(x - 8, 0, x + 8, 0);
    gGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gGrad.addColorStop(0.5, `rgba(${Math.round(dark.r * 255)}, ${Math.round(dark.g * 255)}, ${Math.round(dark.b * 255)}, 0.62)`);
    gGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gGrad;
    ctx.fillRect(x - 8, H * 0.12, 16, H * 0.88);
  }

  // Soft Silky Anime Angel Ring ("天使の輪") Gloss Halo — smooth feathered sheen, ZERO jagged zigzag!
  if (options.gloss > 0.1) {
    ctx.save();
    const bandY = H * 0.28;
    const hBand = 44;
    const haloGrad = ctx.createLinearGradient(0, bandY - hBand, 0, bandY + hBand);
    haloGrad.addColorStop(0, `rgba(${Math.round(bright.r * 255)}, ${Math.round(bright.g * 255)}, ${Math.round(bright.b * 255)}, 0)`);
    haloGrad.addColorStop(0.45, `rgba(${Math.round(bright.r * 255)}, ${Math.round(bright.g * 255)}, ${Math.round(bright.b * 255)}, ${(0.12 + options.gloss * 0.24).toFixed(2)})`);
    haloGrad.addColorStop(0.55, `rgba(255, 255, 255, ${(0.07 + options.gloss * 0.16).toFixed(2)})`);
    haloGrad.addColorStop(1, `rgba(${Math.round(bright.r * 255)}, ${Math.round(bright.g * 255)}, ${Math.round(bright.b * 255)}, 0)`);
    ctx.fillStyle = haloGrad;
    ctx.fillRect(0, bandY - hBand, W, hBand * 2);

    // Subtle vertical strand breakups inside the sheen so it looks like painted silky anime hair
    const sheenLocks = options.strandCount ?? 11;
    for (let i = 0; i < sheenLocks; i++) {
      const cxLock = ((i + 0.5) / sheenLocks) * W;
      const rGrad = ctx.createRadialGradient(cxLock, bandY, 2, cxLock, bandY, W / (sheenLocks * 1.4));
      rGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.15 + options.gloss * 0.22).toFixed(2)})`);
      rGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = rGrad;
      ctx.fillRect(cxLock - 40, bandY - 26, 80, 52);
    }
    ctx.restore();
  }

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createStarRobeTextureImpl(baseColorHex: string, accentHex = '#cbd5e1'): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(baseColorHex);
  const darker = base.clone().multiplyScalar(0.68);

  // Rich vertical fabric gradient
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `#${base.getHexString()}`);
  grad.addColorStop(0.75, `#${base.clone().multiplyScalar(0.88).getHexString()}`);
  grad.addColorStop(1, `#${darker.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle fabric vertical fold shading
  for (let i = 0; i < 16; i++) {
    const x = (i / 16) * W;
    const fg = ctx.createLinearGradient(x, 0, x + W / 16, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0.12)');
    fg.addColorStop(0.5, 'rgba(255,255,255,0.04)');
    fg.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = fg;
    ctx.fillRect(x, 0, W / 16, H);
  }

  const drawStar = (cx: number, cy: number, r: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.42;
      if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawMoon = (cx: number, cy: number, r: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    // Carve crescent by overpainting base tone
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `#${base.clone().multiplyScalar(0.88).getHexString()}`;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.15, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Scattered celestial star clusters & crescent moons across lower half of robe
  for (let i = 0; i < 8; i++) {
    const bx = ((i + 0.5) / 8) * W;
    // Star cluster
    drawStar(bx, H * 0.62, 7.5, 0.72);
    drawStar(bx - 12, H * 0.67, 5.5, 0.62);
    drawStar(bx + 12, H * 0.67, 5.5, 0.62);

    // Crescent moon between clusters
    if (i % 2 === 0) {
      drawMoon(bx + W / 16, H * 0.54, 10, 0.68);
    } else {
      drawStar(bx + W / 16, H * 0.52, 6, 0.52);
    }

    // Fine hem border embroidery dots & diamond motif near bottom hem
    drawStar(bx, H * 0.86, 5, 0.58);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.45;
    for (let d = 0; d < 4; d++) {
      ctx.beginPath();
      ctx.arc(bx - 22 + d * 15, H * 0.91, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Delicate hem trim line
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.82);
  ctx.lineTo(W, H * 0.82);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Procedural tactile cable-knit + vertical ribbed sweater texture & matching bump map
 * so knit sweaters have unmistakable cozy woven yarn depth!
 */
function createKnitSweaterTexturesImpl(baseHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = W;
  colCanvas.height = H;
  const ctx = colCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.68);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.24);

  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, W, H);

  // 1. Vertical knit rib columns with classic V-shaped knit stitches
  const cols = 32;
  const colW = W / cols;
  const stitchH = 12;

  for (let c = 0; c < cols; c++) {
    const x0 = c * colW;
    const isCableCol = c % 4 === 1 || c % 4 === 2;

    // Subtle vertical rib groove
    const ribGrad = ctx.createLinearGradient(x0, 0, x0 + colW, 0);
    ribGrad.addColorStop(0, `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.48)`);
    ribGrad.addColorStop(0.5, `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.30)`);
    ribGrad.addColorStop(1, `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.48)`);
    ctx.fillStyle = ribGrad;
    ctx.fillRect(x0, 0, colW, H);

    const bGrad = bCtx.createLinearGradient(x0, 0, x0 + colW, 0);
    bGrad.addColorStop(0, '#383838');
    bGrad.addColorStop(0.5, '#c8c8c8');
    bGrad.addColorStop(1, '#383838');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(x0, 0, colW, H);

    // Individual knit V-loops down each column
    for (let y = 0; y < H; y += stitchH) {
      const mx = x0 + colW * 0.5;
      ctx.strokeStyle = `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.38)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x0 + 2.5, y + 2);
      ctx.lineTo(mx, y + stitchH - 2);
      ctx.lineTo(x0 + colW - 2.5, y + 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.28)`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x0 + 3.2, y + 4);
      ctx.lineTo(mx, y + stitchH);
      ctx.lineTo(x0 + colW - 3.2, y + 4);
      ctx.stroke();

      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 2.0;
      bCtx.beginPath();
      bCtx.moveTo(x0 + 3, y + 3);
      bCtx.lineTo(mx, y + stitchH - 2);
      bCtx.lineTo(x0 + colW - 3, y + 3);
      bCtx.stroke();
    }

    // Braided cable-knit twist overlay every 4 columns
    if (isCableCol && c % 4 === 1) {
      const cableCx = x0 + colW;
      const twistH = 44;
      for (let y = 0; y < H; y += twistH) {
        ctx.strokeStyle = `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.52)`;
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cableCx - colW * 0.65, y);
        ctx.bezierCurveTo(cableCx + colW * 0.65, y + twistH * 0.35, cableCx - colW * 0.65, y + twistH * 0.65, cableCx + colW * 0.65, y + twistH);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.45)`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cableCx + colW * 0.65, y);
        ctx.bezierCurveTo(cableCx - colW * 0.65, y + twistH * 0.35, cableCx + colW * 0.65, y + twistH * 0.65, cableCx - colW * 0.65, y + twistH);
        ctx.stroke();

        bCtx.strokeStyle = '#f2f2f2';
        bCtx.lineWidth = 7.5;
        bCtx.lineCap = 'round';
        bCtx.beginPath();
        bCtx.moveTo(cableCx - colW * 0.65, y);
        bCtx.bezierCurveTo(cableCx + colW * 0.65, y + twistH * 0.35, cableCx - colW * 0.65, y + twistH * 0.65, cableCx + colW * 0.65, y + twistH);
        bCtx.stroke();
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Subtle crisp woven cotton/oxford texture for dress shirts & T-shirts.
 */
function createCottonFabricTextureImpl(baseHex: string, accentHex?: string): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.88);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.14);

  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, W, H);

  // Fine cross-hatch cotton weave
  ctx.fillStyle = `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.22)`;
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 2, H);
  ctx.fillStyle = `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.18)`;
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);

  if (accentHex) {
    // Crisp subtle double stitch near bottom hem
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, H - 14);
    ctx.lineTo(W, H - 14);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of materials) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map) std.map.dispose();
        if (std.bumpMap) std.bumpMap.dispose();
        mat.dispose();
      }
    }
  });
}

/* ---------------- [展示室ポート] テクスチャ共有ラッパー ----------------
   元の生成関数 (〜Impl) を、引数キーでキャッシュする形で公開し直す。
   同じ色・模様のテクスチャは全キャラで1枚を共有する。 */
export function createEyeTexture(irisColorHex: string, irisSize: number): THREE.CanvasTexture {
  const key = 'eye|' + irisColorHex + '|' + irisSize;
  const hit = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const tex = createEyeTextureImpl(irisColorHex, irisSize);
  sharedTextureSet(key, tex);
  return tex;
}

export function createBlushTexture(): THREE.CanvasTexture {
  const key = 'blush|';
  const hit = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const tex = createBlushTextureImpl();
  sharedTextureSet(key, tex);
  return tex;
}

export function createAnimeHairTexture(options: {
  rootColorHex: string;
  tipColorHex: string;
  useGradient: boolean;
  gloss: number;
  tipStyle: 'none' | 'blunt' | 'feathered';
  strandCount?: number;
}): THREE.CanvasTexture {
  const key = 'hair|' + stableStringify(options);
  const hit = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const tex = createAnimeHairTextureImpl(options);
  sharedTextureSet(key, tex);
  return tex;
}

export function createStarRobeTexture(baseColorHex: string, accentHex = '#cbd5e1'): THREE.CanvasTexture {
  const key = 'star|' + baseColorHex + '|' + accentHex;
  const hit = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const tex = createStarRobeTextureImpl(baseColorHex, accentHex);
  sharedTextureSet(key, tex);
  return tex;
}

export function createKnitSweaterTextures(baseHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const key = 'knit|' + baseHex;
  const map = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  const bumpMap = sharedTextureGet(key + '|bump') as THREE.CanvasTexture | undefined;
  if (map && bumpMap) return { map, bumpMap };
  const made = createKnitSweaterTexturesImpl(baseHex);
  sharedTextureSet(key, made.map);
  sharedTextureSet(key + '|bump', made.bumpMap);
  return made;
}

export function createCottonFabricTexture(baseHex: string, accentHex?: string): THREE.CanvasTexture {
  const key = 'cotton|' + baseHex + '|' + (accentHex || '');
  const hit = sharedTextureGet(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const tex = createCottonFabricTextureImpl(baseHex, accentHex);
  sharedTextureSet(key, tex);
  return tex;
}
