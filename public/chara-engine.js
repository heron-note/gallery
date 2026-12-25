/* chara-engine.js — CharaCraft-3D (heron-note/characraft-3d) の展示室ポート。
 * 生成物。直接編集せず、tools/chara-port/src を直して build.mjs で再生成すること。
 * 展示室側の差分: 顔テクスチャ 512/256 化、テクスチャ共有キャッシュ、
 * 影キャスター削減 (gallery-entry.ts)。three は外部 (importmap の 0.160) を使う。 */

// tools/chara-port/src/engine/characterBuilder.ts
import * as THREE5 from "three";

// tools/chara-port/src/engine/materials.ts
import * as THREE from "three";

// tools/chara-port/src/engine/galleryConfig.ts
var FACE_SIZE_FULL = 512;
var FACE_SIZE_SIMPLE = 256;
var faceCanvasSize = FACE_SIZE_FULL;
function setFaceCanvasSize(n) {
  faceCanvasSize = n;
}
function getFaceCanvasSize() {
  return faceCanvasSize;
}
function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const obj = value;
  return "{" + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(obj[k])).join(",") + "}";
}
var texCache = /* @__PURE__ */ new Map();
var TEX_CACHE_CAP = 64;
function sharedTextureGet(key) {
  const tex = texCache.get(key);
  if (tex) {
    texCache.delete(key);
    texCache.set(key, tex);
  }
  return tex;
}
function sharedTextureSet(key, tex) {
  tex.userData.shared = true;
  if (texCache.has(key)) texCache.delete(key);
  texCache.set(key, tex);
  while (texCache.size > TEX_CACHE_CAP) {
    const oldest = texCache.keys().next().value;
    const old = texCache.get(oldest);
    texCache.delete(oldest);
    if (old) old.dispose();
  }
}
function sharedTextureCacheSize() {
  return texCache.size;
}

// tools/chara-port/src/engine/materials.ts
var cachedToonGradient = null;
function getToonGradientMap() {
  if (cachedToonGradient) return cachedToonGradient;
  const colors = new Uint8Array([
    146,
    146,
    174,
    255,
    194,
    194,
    214,
    255,
    234,
    234,
    244,
    255,
    255,
    255,
    255,
    255
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedToonGradient = tex;
  return tex;
}
function createCharMaterial(shading, opts) {
  const baseColor = opts.vertexColors ? 16777215 : opts.color;
  if (shading === "toon") {
    return new THREE.MeshToonMaterial({
      color: baseColor,
      gradientMap: getToonGradientMap(),
      vertexColors: opts.vertexColors ?? false,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      alphaTest: opts.alphaTest ?? 0,
      side: opts.side ?? THREE.FrontSide,
      emissive: opts.emissive !== void 0 ? new THREE.Color(opts.emissive) : new THREE.Color(0),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      map: opts.map ?? null,
      bumpMap: opts.bumpMap ?? null,
      bumpScale: opts.bumpScale ?? 8e-3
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
    emissive: opts.emissive !== void 0 ? new THREE.Color(opts.emissive) : new THREE.Color(0),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    map: opts.map ?? null,
    bumpMap: opts.bumpMap ?? null,
    bumpScale: opts.bumpScale ?? 8e-3
  });
}
function createAnimeHairTextureImpl(options) {
  const W = 512;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  const root = new THREE.Color(options.rootColorHex);
  const tip = new THREE.Color(options.useGradient ? options.tipColorHex : options.rootColorHex);
  const dark = root.clone().multiplyScalar(0.58);
  const bright = root.clone().lerp(new THREE.Color("#ffffff"), 0.36);
  ctx.save();
  if (options.tipStyle === "blunt") {
    const locks2 = options.strandCount ?? 9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H * 0.96);
    for (let i = locks2 - 1; i >= 0; i--) {
      const xRight = (i + 1) / locks2 * W;
      const xLeft = i / locks2 * W;
      const lockW = W / locks2;
      const seed = Math.sin(i * 3.7 + 0.8) * 0.5 + 0.5;
      const flatY = H * (0.945 + seed * 0.025);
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
  } else if (options.tipStyle === "feathered") {
    const locks2 = options.strandCount ?? 11;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H * 0.78);
    for (let i = locks2 - 1; i >= 0; i--) {
      const xRight = (i + 1) / locks2 * W;
      const xLeft = i / locks2 * W;
      const xMid = (xLeft + xRight) * 0.5;
      const seed = Math.sin(i * 4.7 + 1.3) * 0.5 + 0.5;
      const tipY = H * (0.9 + seed * 0.09);
      const notchY = H * (0.72 + (1 - seed) * 0.12);
      const tipShift = (seed - 0.5) * (W / locks2) * 0.22;
      ctx.quadraticCurveTo(xRight - W / locks2 * 0.16, tipY * 0.95, xMid + tipShift, tipY);
      ctx.quadraticCurveTo(xLeft + W / locks2 * 0.16, tipY * 0.93, xLeft, notchY);
    }
    ctx.closePath();
    ctx.clip();
  }
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0, `#${root.clone().multiplyScalar(0.85).getHexString()}`);
  baseGrad.addColorStop(0.28, `#${root.getHexString()}`);
  baseGrad.addColorStop(0.7, `#${root.clone().lerp(tip, 0.55).getHexString()}`);
  baseGrad.addColorStop(1, `#${tip.getHexString()}`);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);
  const fineLines = 64;
  for (let i = 0; i < fineLines; i++) {
    const x = i / fineLines * W;
    const isShadow = i % 3 === 0;
    const w = isShadow ? 4.5 : 2.5;
    ctx.fillStyle = isShadow ? `rgba(${Math.round(dark.r * 255)}, ${Math.round(dark.g * 255)}, ${Math.round(dark.b * 255)}, 0.48)` : `rgba(${Math.round(bright.r * 255)}, ${Math.round(bright.g * 255)}, ${Math.round(bright.b * 255)}, 0.16)`;
    ctx.fillRect(x, 0, w, H);
  }
  const locks = options.strandCount ?? 11;
  for (let i = 0; i <= locks; i++) {
    const x = i / locks * W;
    const gGrad = ctx.createLinearGradient(x - 8, 0, x + 8, 0);
    gGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    gGrad.addColorStop(0.5, `rgba(${Math.round(dark.r * 255)}, ${Math.round(dark.g * 255)}, ${Math.round(dark.b * 255)}, 0.62)`);
    gGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = gGrad;
    ctx.fillRect(x - 8, H * 0.12, 16, H * 0.88);
  }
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
    const sheenLocks = options.strandCount ?? 11;
    for (let i = 0; i < sheenLocks; i++) {
      const cxLock = (i + 0.5) / sheenLocks * W;
      const rGrad = ctx.createRadialGradient(cxLock, bandY, 2, cxLock, bandY, W / (sheenLocks * 1.4));
      rGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.15 + options.gloss * 0.22).toFixed(2)})`);
      rGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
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
function createStarRobeTextureImpl(baseColorHex, accentHex = "#cbd5e1") {
  const W = 512;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const base = new THREE.Color(baseColorHex);
  const darker = base.clone().multiplyScalar(0.68);
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `#${base.getHexString()}`);
  grad.addColorStop(0.75, `#${base.clone().multiplyScalar(0.88).getHexString()}`);
  grad.addColorStop(1, `#${darker.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 16; i++) {
    const x = i / 16 * W;
    const fg = ctx.createLinearGradient(x, 0, x + W / 16, 0);
    fg.addColorStop(0, "rgba(0,0,0,0.12)");
    fg.addColorStop(0.5, "rgba(255,255,255,0.04)");
    fg.addColorStop(1, "rgba(0,0,0,0.12)");
    ctx.fillStyle = fg;
    ctx.fillRect(x, 0, W / 16, H);
  }
  const drawStar = (cx, cy, r, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = i * Math.PI / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.42;
      if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  const drawMoon = (cx, cy, r, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `#${base.clone().multiplyScalar(0.88).getHexString()}`;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.15, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  for (let i = 0; i < 8; i++) {
    const bx = (i + 0.5) / 8 * W;
    drawStar(bx, H * 0.62, 7.5, 0.72);
    drawStar(bx - 12, H * 0.67, 5.5, 0.62);
    drawStar(bx + 12, H * 0.67, 5.5, 0.62);
    if (i % 2 === 0) {
      drawMoon(bx + W / 16, H * 0.54, 10, 0.68);
    } else {
      drawStar(bx + W / 16, H * 0.52, 6, 0.52);
    }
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
function createKnitSweaterTexturesImpl(baseHex) {
  const W = 512;
  const H = 512;
  const colCanvas = document.createElement("canvas");
  colCanvas.width = W;
  colCanvas.height = H;
  const ctx = colCanvas.getContext("2d");
  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext("2d");
  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.68);
  const light = base.clone().lerp(new THREE.Color("#ffffff"), 0.24);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = "#707070";
  bCtx.fillRect(0, 0, W, H);
  const cols = 32;
  const colW = W / cols;
  const stitchH = 12;
  for (let c = 0; c < cols; c++) {
    const x0 = c * colW;
    const isCableCol = c % 4 === 1 || c % 4 === 2;
    const ribGrad = ctx.createLinearGradient(x0, 0, x0 + colW, 0);
    ribGrad.addColorStop(0, `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.48)`);
    ribGrad.addColorStop(0.5, `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.30)`);
    ribGrad.addColorStop(1, `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.48)`);
    ctx.fillStyle = ribGrad;
    ctx.fillRect(x0, 0, colW, H);
    const bGrad = bCtx.createLinearGradient(x0, 0, x0 + colW, 0);
    bGrad.addColorStop(0, "#383838");
    bGrad.addColorStop(0.5, "#c8c8c8");
    bGrad.addColorStop(1, "#383838");
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(x0, 0, colW, H);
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
      bCtx.strokeStyle = "#ffffff";
      bCtx.lineWidth = 2;
      bCtx.beginPath();
      bCtx.moveTo(x0 + 3, y + 3);
      bCtx.lineTo(mx, y + stitchH - 2);
      bCtx.lineTo(x0 + colW - 3, y + 3);
      bCtx.stroke();
    }
    if (isCableCol && c % 4 === 1) {
      const cableCx = x0 + colW;
      const twistH = 44;
      for (let y = 0; y < H; y += twistH) {
        ctx.strokeStyle = `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.52)`;
        ctx.lineWidth = 6.5;
        ctx.lineCap = "round";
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
        bCtx.strokeStyle = "#f2f2f2";
        bCtx.lineWidth = 7.5;
        bCtx.lineCap = "round";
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
function createCottonFabricTextureImpl(baseHex, accentHex) {
  const W = 256;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.88);
  const light = base.clone().lerp(new THREE.Color("#ffffff"), 0.14);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = `rgba(${Math.round(dark.r * 255)},${Math.round(dark.g * 255)},${Math.round(dark.b * 255)},0.22)`;
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 2, H);
  ctx.fillStyle = `rgba(${Math.round(light.r * 255)},${Math.round(light.g * 255)},${Math.round(light.b * 255)},0.18)`;
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);
  if (accentHex) {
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
function createAnimeHairTexture(options) {
  const key = "hair|" + stableStringify(options);
  const hit = sharedTextureGet(key);
  if (hit) return hit;
  const tex = createAnimeHairTextureImpl(options);
  sharedTextureSet(key, tex);
  return tex;
}
function createStarRobeTexture(baseColorHex, accentHex = "#cbd5e1") {
  const key = "star|" + baseColorHex + "|" + accentHex;
  const hit = sharedTextureGet(key);
  if (hit) return hit;
  const tex = createStarRobeTextureImpl(baseColorHex, accentHex);
  sharedTextureSet(key, tex);
  return tex;
}
function createKnitSweaterTextures(baseHex) {
  const key = "knit|" + baseHex;
  const map = sharedTextureGet(key);
  const bumpMap = sharedTextureGet(key + "|bump");
  if (map && bumpMap) return { map, bumpMap };
  const made = createKnitSweaterTexturesImpl(baseHex);
  sharedTextureSet(key, made.map);
  sharedTextureSet(key + "|bump", made.bumpMap);
  return made;
}
function createCottonFabricTexture(baseHex, accentHex) {
  const key = "cotton|" + baseHex + "|" + (accentHex || "");
  const hit = sharedTextureGet(key);
  if (hit) return hit;
  const tex = createCottonFabricTextureImpl(baseHex, accentHex);
  sharedTextureSet(key, tex);
  return tex;
}

// tools/chara-port/src/engine/headBuilder.ts
import * as THREE3 from "three";

// tools/chara-port/src/engine/faceTexture.ts
import * as THREE2 from "three";
function drawFaceCanvas(canvas, params, state = { blink: 0, mouthOpen: 0 }) {
  const W = 1024;
  const H = 1024;
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.scale(canvas.width / 1024, canvas.height / 1024);
  const skinBase = new THREE2.Color(params.skinColor);
  const skinShadow = skinBase.clone().lerp(new THREE2.Color("#c97a68"), 0.24);
  const skinHighlight = skinBase.clone().lerp(new THREE2.Color("#ffffff"), 0.18);
  ctx.fillStyle = `#${skinBase.getHexString()}`;
  ctx.fillRect(0, 0, W, H);
  const faceGrad = ctx.createRadialGradient(W * 0.5, H * 0.55, W * 0.06, W * 0.5, H * 0.55, W * 0.42);
  faceGrad.addColorStop(0, `rgba(${Math.round(skinHighlight.r * 255)}, ${Math.round(skinHighlight.g * 255)}, ${Math.round(skinHighlight.b * 255)}, 0.24)`);
  faceGrad.addColorStop(0.75, "rgba(255, 255, 255, 0)");
  faceGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = faceGrad;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.38, W * 0.38, H * 0.18, 0, 0, Math.PI * 2);
  ctx.clip();
  const bangsShadow = ctx.createLinearGradient(0, H * 0.24, 0, H * 0.55);
  bangsShadow.addColorStop(0, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.30)`);
  bangsShadow.addColorStop(0.65, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.08)`);
  bangsShadow.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = bangsShadow;
  ctx.fillRect(0, H * 0.24, W, H * 0.32);
  ctx.restore();
  const isChibi = params.bodyType === "chibi";
  const isMale = params.gender === "male";
  const cx = W * 0.5;
  const eyeCenterY = H * (isChibi ? 0.618 : isMale ? 0.606 : 0.614) - params.eyeHeight * H * 0.1;
  const eyeSpreadX = W * (isChibi ? 0.185 : isMale ? 0.182 : 0.186) * params.eyeSpacing;
  const eyeScale = params.eyeSize * (isChibi ? isMale ? 1.08 : 1.02 : isMale ? 0.94 : 1.04);
  const baseBlush = isMale ? params.blushIntensity * 0.35 : Math.max(isChibi ? 0 : 0.32, params.blushIntensity);
  const effectiveBlush = params.expression === "shy" ? Math.max(0.85, baseBlush) : baseBlush;
  if (effectiveBlush > 0.01) {
    const blushY = eyeCenterY + H * (isChibi ? 0.095 : 0.076);
    for (const side of [-1, 1]) {
      const bx = cx + side * (eyeSpreadX + W * (isChibi ? 0.025 : 0.012));
      const rx = W * (params.expression === "shy" ? 0.13 : isChibi ? 0.095 : 0.105);
      const ry = H * (params.expression === "shy" ? 0.068 : isChibi ? 0.052 : 0.058);
      ctx.save();
      ctx.translate(bx, blushY);
      ctx.scale(1, ry / rx);
      const bGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, rx);
      bGrad.addColorStop(0, `rgba(255, 118, 134, ${(isChibi ? 0.62 : 0.46) * effectiveBlush})`);
      bGrad.addColorStop(0.55, `rgba(255, 136, 152, ${(isChibi ? 0.26 : 0.22) * effectiveBlush})`);
      bGrad.addColorStop(1, "rgba(255, 145, 160, 0)");
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if ((isChibi || params.expression === "shy") && effectiveBlush > 0.28) {
        ctx.save();
        ctx.strokeStyle = `rgba(245, 86, 118, ${0.28 * effectiveBlush})`;
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        for (let k = -1; k <= 1; k++) {
          const sx = bx + k * 14;
          ctx.beginPath();
          ctx.moveTo(sx - 5, blushY + 8);
          ctx.lineTo(sx + 5, blushY - 8);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  const noseY = H * (isChibi ? 0.735 : isMale ? 0.73 : 0.736);
  const noseInk = skinBase.clone().lerp(new THREE2.Color("#6b3f36"), 0.56);
  const noseShadowSoft = skinBase.clone().lerp(new THREE2.Color("#b86d5c"), 0.36);
  if (isMale && !isChibi) {
    ctx.fillStyle = `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.38)`;
    ctx.beginPath();
    ctx.moveTo(cx + 2, noseY - 30);
    ctx.lineTo(cx + 13, noseY + 4);
    ctx.lineTo(cx + 1, noseY + 9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(${Math.round(noseInk.r * 255)}, ${Math.round(noseInk.g * 255)}, ${Math.round(noseInk.b * 255)}, 0.72)`;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx + 3, noseY - 22);
    ctx.lineTo(cx + 5, noseY + 2);
    ctx.lineTo(cx - 2, noseY + 6);
    ctx.stroke();
  } else if (!isChibi) {
    const nGrad = ctx.createRadialGradient(cx + 5, noseY - 4, 2, cx + 4, noseY - 4, 24);
    nGrad.addColorStop(0, `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.42)`);
    nGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = nGrad;
    ctx.beginPath();
    ctx.ellipse(cx + 6, noseY - 6, 12, 24, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(${Math.round(noseInk.r * 255)}, ${Math.round(noseInk.g * 255)}, ${Math.round(noseInk.b * 255)}, 0.44)`;
    ctx.beginPath();
    ctx.ellipse(cx, noseY + 5, 10, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(${Math.round(skinHighlight.r * 255)}, ${Math.round(skinHighlight.g * 255)}, ${Math.round(skinHighlight.b * 255)}, 0.42)`;
    ctx.beginPath();
    ctx.ellipse(cx - 1, noseY - 2, 5.5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = `rgba(${Math.round(noseShadowSoft.r * 255)}, ${Math.round(noseShadowSoft.g * 255)}, ${Math.round(noseShadowSoft.b * 255)}, 0.44)`;
    ctx.beginPath();
    ctx.moveTo(cx + 2, noseY - 12);
    ctx.lineTo(cx + 10, noseY + 3);
    ctx.lineTo(cx + 1, noseY + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `#${noseInk.getHexString()}`;
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx + 3, noseY - 5);
    ctx.lineTo(cx + 5, noseY + 2);
    ctx.lineTo(cx - 2, noseY + 4);
    ctx.stroke();
  }
  const drawEye = (side) => {
    const ex = cx + side * eyeSpreadX;
    const ey = eyeCenterY;
    const irisHex = side > 0 ? params.eyeColorLeft : params.heterochromia ? params.eyeColorRight : params.eyeColorLeft;
    const eyeW = params.eyeWidth ?? 1;
    const eyeH = params.eyeAspect ?? 1;
    const ew = 76 * eyeScale * (isChibi ? 1.04 : 1.15) * eyeW;
    const eh = (isChibi ? 86 : 66) * eyeScale * (isChibi ? isMale ? 1.02 : 1.06 : isMale ? 0.82 : 0.92) * eyeH * (params.expression === "cool" || params.expression === "shy" ? 0.86 : params.expression === "angry" ? 0.88 : params.expression === "surprised" ? 1.12 : 1);
    ctx.save();
    ctx.translate(ex, ey);
    const genderTilt = isMale ? 0.03 : -0.01;
    ctx.rotate(-side * (params.eyeTilt + genderTilt) * 0.55);
    const openFactor = Math.max(0, 1 - state.blink);
    const isHappyClosed = params.expression === "happy" && state.blink < 0.2;
    if (openFactor < 0.14 || isHappyClosed) {
      ctx.strokeStyle = "#1b1826";
      ctx.lineWidth = 9 * eyeScale;
      ctx.lineCap = "round";
      ctx.beginPath();
      if (isHappyClosed) {
        ctx.moveTo(-ew * 0.85, eh * 0.12);
        ctx.quadraticCurveTo(0, -eh * 0.52, ew * 0.85, eh * 0.12);
      } else {
        ctx.moveTo(-ew * 0.85, -eh * 0.05);
        ctx.quadraticCurveTo(0, eh * 0.34, ew * 0.85, -eh * 0.05);
      }
      ctx.stroke();
      ctx.lineWidth = 5.5 * eyeScale;
      ctx.beginPath();
      ctx.moveTo(side * ew * 0.76, isHappyClosed ? eh * 0.04 : -eh * 0.02);
      ctx.lineTo(side * ew * 1.04, isHappyClosed ? -eh * 0.12 : -eh * 0.16);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const curH = eh * openFactor;
    const upperArch = isChibi ? 1.12 : 0.98;
    const lowerArch = isChibi ? 0.98 : 0.92;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-ew * 0.92, curH * 0.06);
    ctx.bezierCurveTo(-ew * 0.55, -curH * upperArch, ew * 0.55, -curH * upperArch, ew * 0.94, curH * 0.04);
    ctx.bezierCurveTo(ew * 0.55, curH * lowerArch, -ew * 0.55, curH * lowerArch, -ew * 0.92, curH * 0.06);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#fdfeff";
    ctx.fillRect(-ew, -eh, ew * 2, eh * 2);
    const scGrad = ctx.createLinearGradient(0, -curH, 0, curH * 0.15);
    scGrad.addColorStop(0, "rgba(92, 108, 150, 0.45)");
    scGrad.addColorStop(0.55, "rgba(130, 145, 180, 0.12)");
    scGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = scGrad;
    ctx.fillRect(-ew, -eh, ew * 2, eh * 1.3);
    const baseCol = new THREE2.Color(irisHex);
    const darkCol = baseCol.clone().multiplyScalar(0.32);
    const brightCol = baseCol.clone().lerp(new THREE2.Color("#ffffff"), 0.58);
    const irisFit = Math.min(1.06, 0.72 + eyeH * 0.28);
    const irX = (isMale && !isChibi ? 45 : 52) * eyeScale * params.irisSize * irisFit * (0.85 + eyeW * 0.15);
    const irY = (isMale && !isChibi ? 49 : 58) * eyeScale * params.irisSize * irisFit;
    const irCenterY = eh * 0.05;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, irCenterY, irX, irY, 0, 0, Math.PI * 2);
    ctx.clip();
    const irisGrad = ctx.createLinearGradient(0, irCenterY - irY, 0, irCenterY + irY);
    irisGrad.addColorStop(0, `#${darkCol.getHexString()}`);
    irisGrad.addColorStop(0.36, `#${baseCol.getHexString()}`);
    irisGrad.addColorStop(0.8, `#${brightCol.getHexString()}`);
    irisGrad.addColorStop(1, `#${baseCol.getHexString()}`);
    ctx.fillStyle = irisGrad;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * irX * 0.3, irCenterY + Math.sin(a) * irY * 0.3);
      ctx.lineTo(Math.cos(a) * irX * 0.92, irCenterY + Math.sin(a) * irY * 0.92);
      ctx.stroke();
    }
    const glowGrad = ctx.createRadialGradient(0, irCenterY + irY * 0.45, 3, 0, irCenterY + irY * 0.45, irX * 0.78);
    glowGrad.addColorStop(0, "rgba(255, 255, 255, 0.78)");
    glowGrad.addColorStop(0.55, "rgba(255, 255, 255, 0.24)");
    glowGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glowGrad;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 2);
    ctx.fillStyle = `#${darkCol.clone().multiplyScalar(0.55).getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(0, irCenterY - 1, irX * 0.36, irY * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    const topIrisDark = ctx.createLinearGradient(0, irCenterY - irY, 0, irCenterY + irY * 0.15);
    topIrisDark.addColorStop(0, "rgba(15, 16, 32, 0.65)");
    topIrisDark.addColorStop(0.55, "rgba(15, 16, 32, 0.14)");
    topIrisDark.addColorStop(1, "rgba(15, 16, 32, 0)");
    ctx.fillStyle = topIrisDark;
    ctx.fillRect(-irX, irCenterY - irY, irX * 2, irY * 1.3);
    ctx.restore();
    ctx.strokeStyle = `#${darkCol.clone().multiplyScalar(0.75).getHexString()}`;
    ctx.lineWidth = 4.2 * eyeScale;
    ctx.beginPath();
    ctx.ellipse(0, irCenterY, irX, irY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    ctx.beginPath();
    ctx.ellipse(-irX * 0.38, irCenterY - irY * 0.34, irX * 0.25, irY * 0.21, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.beginPath();
    ctx.arc(irX * 0.35, irCenterY + irY * 0.34, irX * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.beginPath();
    ctx.arc(irX * 0.22, irCenterY - irY * 0.48, irX * 0.065, 0, Math.PI * 2);
    ctx.fill();
    if (params.expression === "sad") {
      ctx.fillStyle = "rgba(225, 244, 255, 0.88)";
      ctx.beginPath();
      ctx.ellipse(-ew * 0.28, curH * 0.62, 13, 8, 0.2, 0, Math.PI * 2);
      ctx.ellipse(ew * 0.28, curH * 0.62, 11, 7, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (!isChibi && !isMale) {
      const esGrad = ctx.createRadialGradient(side * ew * 0.14, -curH * 0.25, ew * 0.25, side * ew * 0.16, -curH * 0.1, ew * 1.38);
      esGrad.addColorStop(0, "rgba(205, 118, 112, 0.34)");
      esGrad.addColorStop(0.65, "rgba(218, 138, 132, 0.14)");
      esGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = esGrad;
      ctx.beginPath();
      ctx.ellipse(side * ew * 0.12, -curH * 0.15, ew * 1.35, curH * 1.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = !isChibi && !isMale ? "#2a1a1d" : "#1b1620";
    ctx.lineWidth = (isMale ? 8.5 : isChibi ? 14 : 11.5) * eyeScale;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (isMale && !isChibi) {
      ctx.moveTo(-ew * 0.94, -curH * 0.06);
      ctx.quadraticCurveTo(0, -curH * 1.05, ew * 0.96, -curH * 0.14);
    } else {
      ctx.moveTo(-ew * 0.96, curH * 0.06);
      ctx.bezierCurveTo(-ew * 0.55, -curH * 1.04, ew * 0.55, -curH * 1.04, ew * 0.98, curH * 0.04);
    }
    ctx.stroke();
    if (!isMale) {
      ctx.lineWidth = (isChibi ? 6.8 : 5.4) * eyeScale;
      ctx.beginPath();
      ctx.moveTo(side * ew * 0.84, -curH * 0.1);
      ctx.quadraticCurveTo(side * ew * 1.06, -curH * 0.22, side * ew * 1.22, -curH * 0.38);
      ctx.stroke();
      if (!isChibi) {
        ctx.lineWidth = 3.2 * eyeScale;
        for (let l = 0; l < 4; l++) {
          const lt = 0.25 + l * 0.22;
          const lx = side * ew * lt;
          const ly = -curH * (0.86 - Math.pow(lt, 2) * 0.65);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + side * (8 + l * 5), ly - (14 - l * 2));
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(62, 38, 42, 0.55)";
        ctx.lineWidth = 2.2 * eyeScale;
        for (let l = 0; l < 3; l++) {
          const lx = side * ew * (0.42 + l * 0.18);
          const ly = curH * (0.84 - l * 0.12);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + side * 6, ly + 8);
          ctx.stroke();
        }
      }
    }
    ctx.strokeStyle = !isChibi && !isMale ? "rgba(92, 54, 58, 0.45)" : "rgba(35, 30, 48, 0.55)";
    ctx.lineWidth = (isChibi ? 3.2 : 2.6) * eyeScale;
    ctx.beginPath();
    ctx.moveTo(-ew * 0.58, curH * 0.8);
    ctx.quadraticCurveTo(0, curH * 0.94, ew * 0.58, curH * 0.8);
    ctx.stroke();
    if (!isChibi && !isMale) {
      ctx.fillStyle = "rgba(255, 245, 240, 0.52)";
      ctx.beginPath();
      ctx.ellipse(0, curH * 1.06, ew * 0.58, curH * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.42)`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-ew * 0.52, curH * 1.18);
      ctx.quadraticCurveTo(0, curH * 1.32, ew * 0.52, curH * 1.18);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.78)`;
    ctx.lineWidth = isChibi ? 2.8 : 3.2;
    ctx.beginPath();
    ctx.moveTo(-ew * 0.72, -curH * 0.94 - 11);
    ctx.quadraticCurveTo(0, -curH * 1.32 - 14, ew * 0.72, -curH * 0.94 - 11);
    ctx.stroke();
    ctx.restore();
  };
  drawEye(-1);
  drawEye(1);
  const browColor = new THREE2.Color(params.hairColor).multiplyScalar(0.62);
  const browExprOffset = params.expression === "surprised" ? -18 : params.expression === "cool" || params.expression === "angry" ? 14 : 0;
  const browExprTilt = params.expression === "angry" ? -0.34 : params.expression === "sad" || params.expression === "shy" ? 0.28 : params.expression === "cool" ? -0.14 : 0;
  const browEyeH = params.eyeAspect ?? 1;
  for (const side of [-1, 1]) {
    const bx = cx + side * eyeSpreadX;
    const by = eyeCenterY - (isMale ? 68 : isChibi ? 80 : 72) * eyeScale * (0.58 + browEyeH * 0.34) - params.eyebrowHeight * H * 0.08 + browExprOffset;
    const bw = (isMale ? 58 : 52) * (0.85 + eyeScale * 0.15) * (0.75 + (params.eyeWidth ?? 1) * 0.25);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-side * (params.eyebrowTilt + browExprTilt + (isMale ? -0.02 : 0.02)) * 0.65);
    ctx.strokeStyle = `#${browColor.getHexString()}`;
    ctx.lineWidth = (isMale ? 9.5 : 6.6) * params.eyebrowThickness;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (isMale && !isChibi) {
      ctx.moveTo(-bw, 4);
      ctx.quadraticCurveTo(0, -6, bw, 3);
    } else {
      ctx.moveTo(-bw, 6);
      ctx.quadraticCurveTo(0, -10, bw, 5);
    }
    ctx.stroke();
    ctx.restore();
  }
  const mouthY = H * (isChibi ? 0.828 : isMale ? 0.838 : 0.844);
  const smile = params.mouthSmile;
  const adaptiveLipInk = skinBase.clone().multiplyScalar(0.42).lerp(new THREE2.Color("#3b1414"), 0.35);
  const lipLineCol = `#${adaptiveLipInk.getHexString()}`;
  const mouthFillCol = "#d64c68";
  const tongueCol = "#f48ea2";
  const openAmt = Math.max(
    state.mouthOpen,
    params.expression === "happy" ? 0.65 : params.expression === "surprised" ? 0.55 : 0
  );
  ctx.save();
  ctx.translate(cx, mouthY);
  if (params.expression === "sad" && state.mouthOpen < 0.2) {
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-24, 8);
    ctx.quadraticCurveTo(0, -10, 24, 8);
    ctx.stroke();
  } else if ((params.expression === "angry" || params.expression === "shy") && state.mouthOpen < 0.2) {
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-18, 6);
    ctx.quadraticCurveTo(0, -8, 18, 6);
    ctx.stroke();
  } else if (params.expression === "surprised" && state.mouthOpen < 0.2) {
    ctx.fillStyle = mouthFillCol;
    ctx.beginPath();
    ctx.ellipse(0, 4, 18, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else if (openAmt > 0.14) {
    const mw = (38 + Math.max(0, smile) * 16) * (isChibi ? 0.94 : 1);
    const mh = 14 + openAmt * 38;
    const traceOpenMouth = () => {
      ctx.beginPath();
      ctx.moveTo(-mw, -4);
      ctx.quadraticCurveTo(0, -4 - smile * 6, mw, -4);
      ctx.quadraticCurveTo(mw * 0.72, mh, 0, mh + 4);
      ctx.quadraticCurveTo(-mw * 0.72, mh, -mw, -4);
      ctx.closePath();
    };
    ctx.save();
    traceOpenMouth();
    ctx.clip();
    ctx.fillStyle = mouthFillCol;
    ctx.fillRect(-mw - 4, -20, mw * 2 + 8, mh + 40);
    ctx.fillStyle = tongueCol;
    ctx.beginPath();
    ctx.ellipse(0, mh * 0.82, mw * 0.62, mh * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.fillRect(-mw * 0.8, -10, mw * 1.6, 12);
    ctx.restore();
    traceOpenMouth();
    ctx.strokeStyle = lipLineCol;
    ctx.lineWidth = 4.2;
    ctx.lineJoin = "round";
    ctx.stroke();
  } else {
    const mw = (isMale ? 34 : isChibi ? 28 : 34) + Math.max(0, smile) * 10;
    const cornerY = -smile * (isChibi ? 15 : 9);
    const midY = smile * 3;
    const baseLip = params.lipIntensity ?? (isMale ? 0.1 : 0.45);
    const lipAmt = !isChibi && !isMale ? Math.max(0.55, baseLip) : baseLip;
    const lipCol = new THREE2.Color(params.lipColor || "#e87a90");
    const lipRgb = `${Math.round(lipCol.r * 255)}, ${Math.round(lipCol.g * 255)}, ${Math.round(lipCol.b * 255)}`;
    if (lipAmt > 0.05) {
      ctx.save();
      ctx.fillStyle = `rgba(${lipRgb}, ${0.58 * lipAmt})`;
      ctx.beginPath();
      ctx.moveTo(-mw * 0.92, cornerY);
      ctx.quadraticCurveTo(-mw * 0.36, midY - 12 * lipAmt, 0, midY - 6 * lipAmt);
      ctx.quadraticCurveTo(mw * 0.36, midY - 12 * lipAmt, mw * 0.92, cornerY);
      ctx.quadraticCurveTo(0, midY + 2, -mw * 0.92, cornerY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(${lipRgb}, ${0.68 * lipAmt})`;
      ctx.beginPath();
      ctx.moveTo(-mw * 0.86, cornerY + 1);
      ctx.quadraticCurveTo(0, midY + 2, mw * 0.86, cornerY + 1);
      ctx.quadraticCurveTo(mw * 0.46, midY + 21 * (0.45 + lipAmt * 0.55), 0, midY + 22 * (0.45 + lipAmt * 0.55));
      ctx.quadraticCurveTo(-mw * 0.46, midY + 21 * (0.45 + lipAmt * 0.55), -mw * 0.86, cornerY + 1);
      ctx.closePath();
      ctx.fill();
      if (lipAmt > 0.28) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.55 * lipAmt})`;
        ctx.beginPath();
        ctx.ellipse(-mw * 0.14, midY + 11 * lipAmt, mw * 0.24, 3.8 * lipAmt, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (!isChibi) {
      const chinSh = ctx.createRadialGradient(0, midY + 26, 2, 0, midY + 26, mw * 0.55);
      chinSh.addColorStop(0, `rgba(${Math.round(skinShadow.r * 255)}, ${Math.round(skinShadow.g * 255)}, ${Math.round(skinShadow.b * 255)}, 0.42)`);
      chinSh.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = chinSh;
      ctx.beginPath();
      ctx.ellipse(0, midY + 26, mw * 0.52, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = isMale ? lipLineCol : lipAmt > 0.4 ? `#${lipCol.clone().multiplyScalar(0.5).getHexString()}` : lipLineCol;
    ctx.lineWidth = isMale ? 5.6 : isChibi ? 4.4 : 4.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-mw, cornerY);
    ctx.quadraticCurveTo(-mw * 0.35, midY + (isChibi ? 0 : 1.5), 0, midY + (isChibi ? 0 : -1.5));
    ctx.quadraticCurveTo(mw * 0.35, midY + (isChibi ? 0 : 1.5), mw, cornerY);
    ctx.stroke();
  }
  ctx.restore();
  if (params.facialHair && params.facialHair !== "none") {
    const fhCol = new THREE2.Color(params.facialHairColor || params.hairColor);
    const fhDark = fhCol.clone().multiplyScalar(0.72);
    const fhLight = fhCol.clone().lerp(new THREE2.Color("#ffffff"), 0.16);
    const fhHex = `#${fhCol.getHexString()}`;
    const fhRgb = `${Math.round(fhCol.r * 255)}, ${Math.round(fhCol.g * 255)}, ${Math.round(fhCol.b * 255)}`;
    ctx.save();
    if (params.facialHair === "stubble") {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 420, eyeCenterY + 65);
      ctx.quadraticCurveTo(cx - 290, mouthY - 12, cx - 105, mouthY - 22);
      ctx.quadraticCurveTo(cx, mouthY - 30, cx + 105, mouthY - 22);
      ctx.quadraticCurveTo(cx + 290, mouthY - 12, cx + 420, eyeCenterY + 65);
      ctx.lineTo(cx + 460, H);
      ctx.lineTo(cx - 460, H);
      ctx.closePath();
      ctx.clip();
      const stGrad = ctx.createRadialGradient(cx, mouthY + 80, 40, cx, mouthY + 40, 440);
      stGrad.addColorStop(0, `rgba(${fhRgb}, 0.34)`);
      stGrad.addColorStop(0.72, `rgba(${fhRgb}, 0.24)`);
      stGrad.addColorStop(1, `rgba(${fhRgb}, 0.08)`);
      ctx.fillStyle = stGrad;
      ctx.fillRect(0, eyeCenterY + 40, W, H - eyeCenterY);
      ctx.fillStyle = `rgba(${fhRgb}, 0.44)`;
      for (let i = 0; i < 320; i++) {
        const a = i * 2.39996 % (Math.PI * 2);
        const r = Math.sqrt(i / 320);
        const px = cx + Math.cos(a) * r * 380;
        const py = mouthY + 55 + Math.sin(a) * r * 165;
        if (Math.abs(px - cx) < 52 && Math.abs(py - mouthY) < 22) continue;
        ctx.fillRect(px, py, 3, 3.5);
      }
      ctx.restore();
    }
    if (params.facialHair === "goatee") {
      ctx.fillStyle = fhHex;
      ctx.beginPath();
      ctx.moveTo(cx - 58, mouthY + 26);
      ctx.quadraticCurveTo(cx, mouthY + 18, cx + 58, mouthY + 26);
      ctx.quadraticCurveTo(cx + 76, mouthY + 115, cx + 45, H);
      ctx.lineTo(cx - 45, H);
      ctx.quadraticCurveTo(cx - 76, mouthY + 115, cx - 58, mouthY + 26);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `#${fhDark.getHexString()}`;
      ctx.lineWidth = 2.6;
      for (let k = -5; k <= 5; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + k * 9, mouthY + 26);
        ctx.lineTo(cx + k * 10, H);
        ctx.stroke();
      }
    }
    if (params.facialHair === "fullBeard" || params.facialHair === "sageBeard") {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 460, eyeCenterY + 35);
      ctx.lineTo(cx - 405, eyeCenterY + 55);
      ctx.quadraticCurveTo(cx - 305, mouthY - 8, cx - 125, mouthY + 16);
      ctx.quadraticCurveTo(cx - 62, mouthY + 28, cx, mouthY + 24);
      ctx.quadraticCurveTo(cx + 62, mouthY + 28, cx + 125, mouthY + 16);
      ctx.quadraticCurveTo(cx + 305, mouthY - 8, cx + 405, eyeCenterY + 55);
      ctx.lineTo(cx + 460, eyeCenterY + 35);
      ctx.lineTo(cx + 490, H);
      ctx.lineTo(cx - 490, H);
      ctx.closePath();
      const bGrad = ctx.createLinearGradient(0, eyeCenterY + 40, 0, H);
      bGrad.addColorStop(0, `rgba(${fhRgb}, 0.88)`);
      bGrad.addColorStop(0.35, fhHex);
      bGrad.addColorStop(1, `#${fhDark.getHexString()}`);
      ctx.fillStyle = bGrad;
      ctx.fill();
      ctx.clip();
      for (let x = 40; x < W - 40; x += 14) {
        const dx = (x - cx) / 450;
        ctx.strokeStyle = x % 28 === 0 ? `#${fhDark.getHexString()}` : `#${fhLight.getHexString()}`;
        ctx.globalAlpha = x % 28 === 0 ? 0.42 : 0.2;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(x, eyeCenterY + 40);
        ctx.quadraticCurveTo(x - dx * 28, mouthY + 70, x - dx * 50, H + 10);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    if (params.facialHair === "mustache" || params.facialHair === "goatee" || params.facialHair === "fullBeard" || params.facialHair === "sageBeard") {
      ctx.fillStyle = fhHex;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx, mouthY - 22);
        ctx.bezierCurveTo(
          cx + side * 38,
          mouthY - 29,
          cx + side * 82,
          mouthY - 12,
          cx + side * (params.facialHair === "fullBeard" || params.facialHair === "sageBeard" ? 115 : params.facialHair === "mustache" ? 92 : 72),
          mouthY + (params.facialHair === "fullBeard" || params.facialHair === "sageBeard" ? 28 : params.facialHair === "mustache" ? 4 : 16)
        );
        ctx.quadraticCurveTo(cx + side * 42, mouthY - 4, cx, mouthY - 7);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

// tools/chara-port/src/engine/headBuilder.ts
function faceCacheKey(params, size) {
  const p = params;
  const fields = [
    "gender",
    "bodyType",
    "faceWidth",
    "jawRoundness",
    "eyeSize",
    "eyeWidth",
    "eyeAspect",
    "eyeSpacing",
    "eyeHeight",
    "eyeTilt",
    "irisSize",
    "eyeColorLeft",
    "eyeColorRight",
    "heterochromia",
    "eyebrowHeight",
    "eyebrowTilt",
    "eyebrowThickness",
    "expression",
    "mouthSmile",
    "lipColor",
    "lipIntensity",
    "blushIntensity",
    "skinColor",
    "hairColor",
    "facialHair",
    "facialHairColor"
  ];
  const picked = {};
  for (const f of fields) picked[f] = p[f];
  return "face|" + size + "|" + stableStringify(picked);
}
function smoothstep(edge0, edge1, x) {
  const t = THREE3.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
function buildHead(params) {
  const group = new THREE3.Group();
  group.name = "HeadMeshGroup";
  const isChibi = params.bodyType === "chibi";
  const isTall = params.bodyType === "tall";
  const isMale = params.gender === "male";
  const faceSize = getFaceCanvasSize();
  const cacheKey = faceCacheKey(params, faceSize);
  const cachedFace = sharedTextureGet(cacheKey);
  const faceCanvas = cachedFace && cachedFace.image || document.createElement("canvas");
  if (!cachedFace) {
    faceCanvas.width = faceSize;
    faceCanvas.height = faceSize;
    drawFaceCanvas(faceCanvas, params, { blink: 0, mouthOpen: 0 });
  }
  const faceTexture = cachedFace || new THREE3.CanvasTexture(faceCanvas);
  if (!cachedFace) {
    faceTexture.colorSpace = THREE3.SRGBColorSpace;
    faceTexture.anisotropy = 4;
    faceTexture.needsUpdate = true;
    sharedTextureSet(cacheKey, faceTexture);
  }
  const updateFace = (state) => {
    drawFaceCanvas(faceCanvas, params, state);
    faceTexture.needsUpdate = true;
  };
  let faceMat;
  if (params.shading === "toon") {
    const faceRamp = new Uint8Array([212, 224, 235, 244, 250, 255]);
    const faceGradTex = new THREE3.DataTexture(faceRamp, faceRamp.length, 1, THREE3.RedFormat);
    faceGradTex.minFilter = THREE3.LinearFilter;
    faceGradTex.magFilter = THREE3.LinearFilter;
    faceGradTex.needsUpdate = true;
    faceMat = new THREE3.MeshToonMaterial({
      color: "#ffffff",
      map: faceTexture,
      gradientMap: faceGradTex
    });
  } else {
    faceMat = createCharMaterial(params.shading, {
      color: "#ffffff",
      map: faceTexture,
      roughness: 0.72,
      metalness: 0.01
    });
  }
  const skinMat = createCharMaterial(params.shading, {
    color: params.skinColor,
    roughness: 0.72,
    metalness: 0.01
  });
  const skinWarmColor = new THREE3.Color(params.skinColor).lerp(new THREE3.Color("#de8976"), 0.24);
  const earInnerMat = createCharMaterial(params.shading, {
    color: `#${skinWarmColor.getHexString()}`,
    roughness: 0.76
  });
  const neckZCenter = isChibi ? -0.018 : -0.012;
  let fw;
  let jr;
  let baseR;
  let topH;
  let botH;
  let zFMax;
  let zBMax;
  let neckR;
  let chinTipZ;
  let sections;
  if (isChibi) {
    fw = params.faceWidth;
    jr = THREE3.MathUtils.lerp(0.45, 0.85, params.jawRoundness);
    baseR = 0.084 * fw;
    topH = 0.104;
    botH = 0.095;
    zFMax = 0.086;
    zBMax = -0.102;
    neckR = 0.025;
    const cheekW = baseR * (isMale ? 0.87 : 0.89);
    const lowerCheekW = baseR * THREE3.MathUtils.lerp(0.72, 0.79, jr);
    const lowerJawW = baseR * THREE3.MathUtils.lerp(0.54, 0.62, jr);
    const chinW = baseR * THREE3.MathUtils.lerp(0.35, 0.43, jr);
    const mouthZ = zFMax * 0.91;
    const lowerLipZ = zFMax * 0.855;
    chinTipZ = zFMax * 0.8;
    const neckBackZ = neckZCenter - neckR;
    const underChinRx = Math.max(neckR * 1.16, chinW * 0.78);
    sections = [
      { yFront: topH, ySide: topH, yBack: topH, rx: 2e-3, zFront: -4e-3, zBack: -8e-3 },
      { yFront: topH * 0.95, ySide: topH * 0.95, yBack: topH * 0.95, rx: baseR * 0.3, zFront: zFMax * 0.29, zBack: zBMax * 0.3 },
      { yFront: topH * 0.82, ySide: topH * 0.82, yBack: topH * 0.82, rx: baseR * 0.56, zFront: zFMax * 0.55, zBack: zBMax * 0.56 },
      { yFront: topH * 0.58, ySide: topH * 0.58, yBack: topH * 0.58, rx: baseR * 0.8, zFront: zFMax * 0.8, zBack: zBMax * 0.8 },
      { yFront: topH * 0.3, ySide: topH * 0.3, yBack: topH * 0.3, rx: baseR * 0.945, zFront: zFMax * 0.955, zBack: zBMax * 0.945 },
      { yFront: topH * 0.05, ySide: topH * 0.05, yBack: topH * 0.03, rx: baseR * 0.985, zFront: zFMax * 0.99, zBack: zBMax * 0.99 },
      { yFront: -0.022, ySide: -0.022, yBack: -0.022, rx: baseR * 0.945, zFront: zFMax * 0.975, zBack: zBMax * 0.95 },
      { yFront: -botH * 0.46, ySide: -botH * 0.46, yBack: -botH * 0.48, rx: cheekW, zFront: zFMax * 0.965, zBack: zBMax * 0.8 },
      { yFront: -botH * 0.69, ySide: -botH * 0.68, yBack: -botH * 0.7, rx: lowerCheekW, zFront: mouthZ, zBack: zBMax * 0.6 },
      { yFront: -botH * 0.83, ySide: -botH * 0.8, yBack: -botH * 0.81, rx: lowerJawW, zFront: lowerLipZ, zBack: THREE3.MathUtils.lerp(zBMax * 0.6, neckBackZ, 0.58) },
      { yFront: -botH * 0.93, ySide: -botH * 0.87, yBack: -botH * 0.88, rx: Math.max(neckR * 1.32, chinW), zFront: chinTipZ, zBack: neckBackZ - 2e-3 },
      { yFront: -botH * 0.89, ySide: -botH * 0.9, yBack: -botH * 0.92, rx: underChinRx, zFront: chinTipZ * 0.5, zBack: neckBackZ, outlineScale: 0 },
      { yFront: -botH * 0.86, ySide: -botH * 0.93, yBack: -botH * 0.96, rx: neckR, zFront: neckZCenter + neckR, zBack: neckBackZ, outlineScale: 0 },
      { yFront: -botH - 0.036, ySide: -botH - 0.036, yBack: -botH - 0.036, rx: neckR * 0.96, zFront: neckZCenter + neckR * 0.96, zBack: neckZCenter - neckR * 0.96, outlineScale: 0 }
    ];
  } else {
    fw = params.faceWidth;
    jr = THREE3.MathUtils.lerp(0.18, 0.7, params.jawRoundness);
    baseR = (isMale ? 0.0495 : 0.049) * fw;
    topH = isMale ? 0.07 : 0.068;
    botH = isMale ? 0.079 : 0.076;
    zFMax = isMale ? 0.0625 : 0.062;
    zBMax = isMale ? -0.0745 : -0.074;
    neckR = isMale ? 0.02 : 0.0185;
    const cheekboneW = baseR * (isMale ? 0.93 : 0.94);
    const midCheekW = baseR * (isMale ? 0.84 : 0.855);
    const jawCornerW = baseR * THREE3.MathUtils.lerp(isMale ? 0.64 : 0.65, isMale ? 0.71 : 0.72, jr);
    const lowerJawW = baseR * THREE3.MathUtils.lerp(isMale ? 0.42 : 0.43, isMale ? 0.49 : 0.5, jr);
    const chinW = baseR * THREE3.MathUtils.lerp(isMale ? 0.19 : 0.19, isMale ? 0.25 : 0.25, jr);
    const mouthZ = zFMax * 0.895;
    const lowerLipZ = zFMax * 0.855;
    chinTipZ = zFMax * (isMale ? 0.805 : 0.79);
    const neckBackZ = neckZCenter - neckR;
    const chinRingRx = chinW;
    const underChinRx = neckR * 0.98;
    sections = [
      // 0..4: Cranium strictly following spherical hair dome ratios (zero bald poke-through!)
      { yFront: topH, ySide: topH, yBack: topH, rx: 2e-3, zFront: -4e-3, zBack: -8e-3 },
      { yFront: topH * 0.95, ySide: topH * 0.95, yBack: topH * 0.95, rx: baseR * 0.3, zFront: zFMax * 0.29, zBack: zBMax * 0.3 },
      { yFront: topH * 0.82, ySide: topH * 0.82, yBack: topH * 0.82, rx: baseR * 0.56, zFront: zFMax * 0.55, zBack: zBMax * 0.56 },
      { yFront: topH * 0.58, ySide: topH * 0.58, yBack: topH * 0.58, rx: baseR * 0.8, zFront: zFMax * 0.8, zBack: zBMax * 0.8 },
      { yFront: topH * 0.3, ySide: topH * 0.3, yBack: topH * 0.3, rx: baseR * 0.945, zFront: zFMax * 0.955, zBack: zBMax * 0.945 },
      // 5: Brow / temples
      { yFront: topH * 0.08, ySide: topH * 0.08, yBack: topH * 0.06, rx: baseR * 0.985, zFront: zFMax * 0.99, zBack: zBMax * 0.99 },
      // 6: Eyes (continues smoothly from temples)
      { yFront: -0.012, ySide: -0.012, yBack: -0.015, rx: cheekboneW, zFront: zFMax * 0.975, zBack: zBMax * 0.94 },
      // 7: Soft healthy cheek apex
      { yFront: -botH * 0.45, ySide: -botH * 0.45, yBack: -botH * 0.46, rx: midCheekW, zFront: zFMax * 0.95, zBack: zBMax * 0.78 },
      // 8: Clean anime jaw corner at mouth level
      { yFront: -botH * 0.7, ySide: -botH * 0.69, yBack: -botH * 0.69, rx: jawCornerW, zFront: mouthZ, zBack: zBMax * 0.58 },
      // 9: Graceful vertical lower jawline tapering toward chin
      { yFront: -botH * 0.87, ySide: -botH * 0.82, yBack: -botH * 0.81, rx: lowerJawW, zFront: lowerLipZ, zBack: THREE3.MathUtils.lerp(zBMax * 0.58, neckBackZ, 0.58) },
      // 10: Petite softly-rounded vertical anime oval chin tip
      { yFront: -botH, ySide: -botH * 0.91, yBack: -botH * 0.89, rx: chinRingRx, zFront: chinTipZ, zBack: neckBackZ - 1e-3 },
      // 11: Taut under-chin floor tucked cleanly inside slender neck width (ZERO bulge behind jaw!)
      { yFront: -botH * 0.91, ySide: -botH * 0.94, yBack: -botH * 0.92, rx: underChinRx, zFront: chinTipZ * 0.44, zBack: neckBackZ, outlineScale: 0 },
      // 12: Crisp high throat corner joining slender neck seamlessly
      { yFront: -botH * 0.86, ySide: -botH * 0.96, yBack: -botH * 0.96, rx: neckR, zFront: neckZCenter + neckR, zBack: neckBackZ, outlineScale: 0 },
      // 13: Integrated upper neck collar entering torso neck invisibly
      { yFront: -botH - 0.036, ySide: -botH - 0.036, yBack: -botH - 0.036, rx: neckR * 0.96, zFront: neckZCenter + neckR * 0.96, zBack: neckZCenter - neckR * 0.96, outlineScale: 0 }
    ];
  }
  const catmull = (p0, p1, p2, p3, t) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  const ringCount = 104;
  const radialSegs = 68;
  const sampleSection = (uSec) => {
    const maxIdx = sections.length - 1;
    const f = THREE3.MathUtils.clamp(uSec * maxIdx, 0, maxIdx);
    const i1 = Math.min(maxIdx - 1, Math.floor(f));
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(maxIdx, i1 + 1);
    const i3 = Math.min(maxIdx, i1 + 2);
    const t = f - i1;
    const a = sections[i1];
    const b = sections[i2];
    const blend = (k) => {
      const st2 = t * t * (3 - 2 * t);
      if (i1 >= 10) {
        return THREE3.MathUtils.lerp(a[k], b[k], st2);
      }
      const cVal = catmull(sections[i0][k], a[k], b[k], sections[i3][k], t);
      const lVal = THREE3.MathUtils.lerp(a[k], b[k], st2);
      const mixed = cVal * 0.7 + lVal * 0.3;
      if (i1 === 9 && (k === "yFront" || k === "ySide" || k === "yBack")) {
        return THREE3.MathUtils.clamp(mixed, Math.min(a[k], b[k]), Math.max(a[k], b[k]));
      }
      return mixed;
    };
    const st = t * t * (3 - 2 * t);
    return {
      yFront: blend("yFront"),
      ySide: blend("ySide"),
      yBack: blend("yBack"),
      rx: Math.max(2e-3, blend("rx")),
      zFront: blend("zFront"),
      zCenterDelta: 0,
      centerWidth: 0.25,
      zBack: blend("zBack"),
      outlineScale: THREE3.MathUtils.lerp(a.outlineScale ?? 1, b.outlineScale ?? 1, st)
    };
  };
  const positions = [];
  const uvs = [];
  const outlineScales = [];
  const indices = [];
  const noseYPos = isChibi ? -0.043 : -0.038;
  const eyeYPos = isChibi ? -0.022 : -0.017;
  const mouthYPos = isChibi ? -0.065 : isMale ? -0.058 : -0.056;
  for (let r = 0; r <= ringCount; r++) {
    const uSec = r / ringCount;
    const sec = sampleSection(uSec);
    const midZ = (sec.zFront + sec.zBack) * 0.5;
    const zSide = Math.min(sec.zFront - 2e-3, Math.max(midZ, sec.zFront - sec.rx * 1.06));
    const rzFront = Math.max(2e-3, sec.zFront - zSide);
    const rzBack = Math.max(2e-3, zSide - sec.zBack);
    const sectionF = uSec * (sections.length - 1);
    for (let seg = 0; seg <= radialSegs; seg++) {
      const theta = seg / radialSegs * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const absSin = Math.abs(sinT);
      const y = cosT >= 0 ? THREE3.MathUtils.lerp(sec.ySide, sec.yFront, Math.pow(cosT, 1.35)) : THREE3.MathUtils.lerp(sec.ySide, sec.yBack, Math.pow(-cosT, 1.35));
      let x = sinT * sec.rx;
      let z = zSide + cosT * (cosT >= 0 ? rzFront : rzBack);
      if (sectionF > 4.8 && sectionF < 10.3 && cosT > 0.15) {
        const frontW = smoothstep(0.15, 0.85, cosT);
        const centerW = smoothstep(0.62, 0.92, cosT);
        const eyeDip = Math.exp(-Math.pow((y - (eyeYPos - 2e-3)) / 0.015, 2)) * Math.exp(-Math.pow(sinT / 0.34, 2));
        z -= eyeDip * frontW * (isChibi ? 18e-4 : 34e-4);
        const noseX = Math.exp(-Math.pow(sinT / (isChibi ? 0.14 : 0.135), 2));
        const dyNose = y - noseYPos;
        const noseSigma = dyNose >= 0 ? isChibi ? 0.014 : 0.0145 : isChibi ? 8e-3 : 74e-4;
        const noseBell = Math.exp(-Math.pow(dyNose / noseSigma, 2));
        const noseH = isChibi ? 85e-4 : isMale ? 0.0108 : 92e-4;
        z += noseX * noseBell * centerW * noseH;
        if (!isChibi) {
          const mouthProfileX = Math.exp(-Math.pow(sinT / 0.18, 2)) * centerW;
          const upperLip = Math.exp(-Math.pow((y - (mouthYPos + 3e-3)) / 65e-4, 2));
          const lowerLip = Math.exp(-Math.pow((y - (mouthYPos - 5e-3)) / 7e-3, 2));
          z += mouthProfileX * (upperLip * 5e-4 + lowerLip * 3e-4);
        }
        const cheekY = Math.exp(-Math.pow((y - (noseYPos - 5e-3)) / 0.028, 2));
        const cheekPos = Math.exp(-Math.pow((absSin - 0.44) / 0.22, 2));
        const cheekAmt = (isChibi ? isMale ? 6e-4 : 18e-4 : isMale ? 0 : 1e-3) * (0.75 + jr * 0.35);
        z += cheekY * cheekPos * frontW * cheekAmt;
      }
      positions.push(x, y, z);
      const frontCenterSuppress = sectionF > 5 && sectionF < 10.6 ? 1 - smoothstep(0.62, 0.9, cosT) : 1;
      const underChinSuppress = 1 - smoothstep(9.5, 10.1, sectionF);
      outlineScales.push(sec.outlineScale * frontCenterSuppress * underChinSuppress);
      const uvRefH = isChibi ? topH + botH + 0.016 : isMale ? 0.18 : 0.174;
      const rawU = THREE3.MathUtils.clamp(0.5 + x / (baseR * (isChibi ? 2.24 : 2.48)), 0.04, 0.96);
      const rawV = THREE3.MathUtils.clamp(0.5 + (y - 4e-3) / uvRefH, 0.04, 0.96);
      const frontMask = smoothstep(-0.08, 0.14, cosT);
      const chinMask = 1 - smoothstep(10, 10.6, sectionF);
      const crownMask = smoothstep(0.15, 0.45, sectionF);
      const edgeU = sinT >= 0 ? 0.985 : 0.015;
      const u = THREE3.MathUtils.lerp(edgeU, rawU, frontMask);
      const v = THREE3.MathUtils.lerp(0.015, rawV, chinMask * crownMask);
      uvs.push(u, v);
    }
  }
  const stride = radialSegs + 1;
  for (let r = 0; r < ringCount; r++) {
    for (let seg = 0; seg < radialSegs; seg++) {
      const a = r * stride + seg;
      const b = a + 1;
      const c = (r + 1) * stride + seg;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const headGeo = new THREE3.BufferGeometry();
  headGeo.setAttribute("position", new THREE3.Float32BufferAttribute(positions, 3));
  headGeo.setAttribute("uv", new THREE3.Float32BufferAttribute(uvs, 2));
  headGeo.setIndex(indices);
  headGeo.computeVertexNormals();
  const headMesh = new THREE3.Mesh(headGeo, faceMat);
  headMesh.name = "HeadMesh";
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  group.add(headMesh);
  if (params.outline) {
    const outGeo = headGeo.clone();
    const oPos = outGeo.attributes.position;
    const oNorm = outGeo.attributes.normal;
    for (let i = 0; i < oPos.count; i++) {
      const sc = 16e-4 * (outlineScales[i] ?? 1);
      oPos.setXYZ(
        i,
        oPos.getX(i) + oNorm.getX(i) * sc,
        oPos.getY(i) + oNorm.getY(i) * sc,
        oPos.getZ(i) + oNorm.getZ(i) * sc
      );
    }
    const outlineMat = new THREE3.MeshBasicMaterial({
      color: "#5a3d38",
      side: THREE3.BackSide
    });
    const outlineMesh = new THREE3.Mesh(outGeo, outlineMat);
    outlineMesh.name = "HeadOutline";
    group.add(outlineMesh);
  }
  const earCol = params.earringColor || params.accessoryColor;
  const earringMat = createCharMaterial(params.shading, {
    color: earCol,
    roughness: 0.22,
    metalness: 0.72
  });
  const gemMat = createCharMaterial(params.shading, {
    color: earCol,
    emissive: earCol,
    emissiveIntensity: 0.35,
    roughness: 0.14,
    metalness: 0.3
  });
  const hasLongSideHair = params.hairStyle === "long" || params.hairStyle === "sidewave" || params.hairStyle === "bob";
  for (const side of [-1, 1]) {
    const earGroup = new THREE3.Group();
    const earOffsetMult = isChibi ? hasLongSideHair ? 0.89 : 0.94 : hasLongSideHair ? 0.78 : 0.85;
    earGroup.position.set(side * (baseR * earOffsetMult), isChibi ? -0.028 : -0.024, isChibi ? -8e-3 : -6e-3);
    earGroup.rotation.y = side * (hasLongSideHair ? 0.26 : 0.34);
    earGroup.rotation.z = -side * 0.12;
    const earGeo = new THREE3.SphereGeometry(isChibi ? 0.021 : 0.0185, 16, 14);
    earGeo.scale(0.46, 1.22, 0.78);
    const outerEar = new THREE3.Mesh(earGeo, skinMat);
    outerEar.castShadow = true;
    earGroup.add(outerEar);
    if (params.outline) {
      const earOutGeo = earGeo.clone();
      const ePos = earOutGeo.attributes.position;
      const eNorm = earOutGeo.attributes.normal;
      for (let i = 0; i < ePos.count; i++) {
        ePos.setXYZ(
          i,
          ePos.getX(i) + eNorm.getX(i) * 14e-4,
          ePos.getY(i) + eNorm.getY(i) * 14e-4,
          ePos.getZ(i) + eNorm.getZ(i) * 14e-4
        );
      }
      earGroup.add(
        new THREE3.Mesh(
          earOutGeo,
          new THREE3.MeshBasicMaterial({ color: "#5a3d38", side: THREE3.BackSide })
        )
      );
    }
    const innerEar = new THREE3.Mesh(new THREE3.SphereGeometry(isChibi ? 0.013 : 0.011, 12, 10), earInnerMat);
    innerEar.scale.set(0.36, 0.96, 0.56);
    innerEar.position.set(side * 38e-4, 0, 4e-3);
    earGroup.add(innerEar);
    if (params.earrings === "stud") {
      const stud = new THREE3.Mesh(new THREE3.SphereGeometry(52e-4, 12, 10), earringMat);
      stud.position.set(side * 4e-3, -0.017, 5e-3);
      earGroup.add(stud);
    } else if (params.earrings === "hoop") {
      const hoop = new THREE3.Mesh(new THREE3.TorusGeometry(95e-4, 18e-4, 8, 20), earringMat);
      hoop.position.set(side * 4e-3, -0.024, 4e-3);
      hoop.rotation.y = Math.PI * 0.42;
      earGroup.add(hoop);
    } else if (params.earrings === "drop") {
      const pin = new THREE3.Mesh(new THREE3.SphereGeometry(35e-4, 10, 8), earringMat);
      pin.position.set(side * 4e-3, -0.017, 5e-3);
      earGroup.add(pin);
      const chain = new THREE3.Mesh(new THREE3.CylinderGeometry(1e-3, 1e-3, 0.014, 6), earringMat);
      chain.position.set(side * 4e-3, -0.025, 5e-3);
      earGroup.add(chain);
      const crystal = new THREE3.Mesh(new THREE3.OctahedronGeometry(72e-4, 0), gemMat);
      crystal.scale.set(0.75, 1.35, 0.75);
      crystal.position.set(side * 4e-3, -0.036, 5e-3);
      earGroup.add(crystal);
    }
    group.add(earGroup);
  }
  const leftEyeBlink = new THREE3.Group();
  leftEyeBlink.name = "LeftEyeBlink";
  leftEyeBlink.position.set(0.035 * fw, -0.01, 0.088);
  group.add(leftEyeBlink);
  const rightEyeBlink = new THREE3.Group();
  rightEyeBlink.name = "RightEyeBlink";
  rightEyeBlink.position.set(-0.035 * fw, -0.01, 0.088);
  group.add(rightEyeBlink);
  const mouthGroup = new THREE3.Group();
  mouthGroup.name = "Mouth";
  mouthGroup.position.set(0, -0.066, 0.088);
  group.add(mouthGroup);
  if (params.facialHair === "sageBeard") {
    const beardMat = createCharMaterial(params.shading, {
      color: params.facialHairColor || params.hairColor,
      roughness: 0.78
    });
    const beardGroup = new THREE3.Group();
    beardGroup.name = "SageBeard3D";
    const beardLen = isChibi ? 0.115 : 0.165;
    const beardGeo = new THREE3.ConeGeometry(baseR * 0.56, beardLen, 16);
    beardGeo.scale(1, 1, 0.54);
    const beardMesh = new THREE3.Mesh(beardGeo, beardMat);
    beardMesh.rotation.x = Math.PI;
    beardMesh.position.set(0, -botH - beardLen * 0.34, chinTipZ * 0.85);
    beardMesh.castShadow = true;
    beardGroup.add(beardMesh);
    for (const side of [-1, 1]) {
      const mCurve = new THREE3.CatmullRomCurve3([
        new THREE3.Vector3(0, -botH * 0.64, zFMax * 0.96),
        new THREE3.Vector3(side * 0.028, -botH * 0.67, zFMax * 0.95),
        new THREE3.Vector3(side * 0.052, -botH * 0.84, zFMax * 0.82)
      ]);
      beardGroup.add(new THREE3.Mesh(new THREE3.TubeGeometry(mCurve, 10, 85e-4, 8, false), beardMat));
    }
    group.add(beardGroup);
  }
  if (params.glasses !== "none") {
    const glassesGroup = new THREE3.Group();
    glassesGroup.name = "Glasses";
    const frameMat = createCharMaterial(params.shading, {
      color: params.glassesColor,
      roughness: 0.24,
      metalness: 0.62
    });
    const isSun = params.glasses === "sunglasses";
    const lensMat = new THREE3.MeshStandardMaterial({
      color: isSun ? "#111827" : "#e0f2fe",
      transparent: true,
      opacity: isSun ? 0.84 : 0.18,
      roughness: 0.06,
      metalness: isSun ? 0.35 : 0.1
    });
    const gy = (isChibi ? -0.022 : -0.017) + params.eyeHeight * 0.028;
    const isMonocle = params.glasses === "monocle";
    const gz = isMonocle ? zFMax - 4e-3 : zFMax - 25e-4;
    const gx = (isChibi ? 0.034 : 0.023) * params.eyeSpacing * fw;
    const gr = (isChibi ? 0.0218 : 0.0152) * (0.9 + params.eyeSize * 0.1);
    const maxHalfW = gx - (isChibi ? 8e-3 : 52e-4);
    const sides = isMonocle ? [1] : [-1, 1];
    let outerEdgeX = gx + gr;
    let hingeY = gy + gr * 0.25;
    let innerEdgeX = gx - gr;
    let innerEdgeZ = gz;
    let outerEdgeZ = gz;
    for (const side of sides) {
      if (params.glasses === "round" || isMonocle) {
        const rr = Math.min(gr, maxHalfW);
        const rotMag = isMonocle ? 0.3 : 0.19;
        const rotY = side * rotMag;
        outerEdgeX = gx + rr * Math.cos(rotMag);
        innerEdgeX = gx - rr * Math.cos(rotMag);
        innerEdgeZ = gz + rr * Math.sin(rotMag);
        outerEdgeZ = gz - rr * Math.sin(rotMag);
        hingeY = gy + rr * 0.28;
        const ring = new THREE3.Mesh(new THREE3.TorusGeometry(rr, 22e-4, 10, 28), frameMat);
        ring.position.set(side * gx, gy, gz);
        ring.rotation.y = rotY;
        glassesGroup.add(ring);
        const lens = new THREE3.Mesh(new THREE3.CircleGeometry(rr - 1e-3, 24), lensMat);
        lens.position.set(side * gx, gy, gz);
        lens.rotation.y = rotY;
        glassesGroup.add(lens);
        if (isMonocle) {
          const rimOuterX = gx + rr * Math.cos(0.3);
          const rimOuterZ = gz - rr * Math.sin(0.3);
          const chainCurve = new THREE3.CatmullRomCurve3([
            new THREE3.Vector3(rimOuterX, gy - 2e-3, rimOuterZ),
            new THREE3.Vector3(baseR * 0.96, gy - 0.032, rimOuterZ - 0.024),
            new THREE3.Vector3(baseR * 0.98, gy - 0.026, -0.012)
          ]);
          glassesGroup.add(new THREE3.Mesh(new THREE3.TubeGeometry(chainCurve, 16, 12e-4, 6, false), frameMat));
        }
      } else if (params.glasses === "halfRim") {
        const sw = Math.min(gr * 1.12, maxHalfW);
        const sh = gr * 0.72;
        const rotMag = 0.18;
        outerEdgeX = gx + sw * Math.cos(rotMag);
        innerEdgeX = gx - sw * Math.cos(rotMag);
        innerEdgeZ = gz + sw * Math.sin(rotMag);
        outerEdgeZ = gz - sw * Math.sin(rotMag);
        hingeY = gy + sh * 0.34;
        const underCurve = new THREE3.CatmullRomCurve3([
          new THREE3.Vector3(-sw, sh * 0.34, 0),
          new THREE3.Vector3(-sw * 0.92, -sh, 0),
          new THREE3.Vector3(0, -sh * 1.06, 1e-3),
          new THREE3.Vector3(sw * 0.92, -sh, 0),
          new THREE3.Vector3(sw, sh * 0.34, 0)
        ]);
        const halfFrame = new THREE3.Mesh(new THREE3.TubeGeometry(underCurve, 22, 24e-4, 8, false), frameMat);
        halfFrame.position.set(side * gx, gy, gz);
        halfFrame.rotation.y = side * rotMag;
        glassesGroup.add(halfFrame);
        const lens = new THREE3.Mesh(new THREE3.PlaneGeometry(sw * 1.9, sh * 1.65), lensMat);
        lens.position.set(side * gx, gy - sh * 0.12, gz);
        lens.rotation.y = side * rotMag;
        glassesGroup.add(lens);
      } else {
        const sw = Math.min(gr * (isSun ? 1.16 : 1.08), maxHalfW);
        const sh = gr * (isSun ? 0.82 : 0.74);
        const rotMag = 0.18;
        outerEdgeX = gx + sw * Math.cos(rotMag);
        innerEdgeX = gx - sw * Math.cos(rotMag);
        innerEdgeZ = gz + sw * Math.sin(rotMag);
        outerEdgeZ = gz - sw * Math.sin(rotMag);
        hingeY = gy + sh * 0.76;
        const pts = [
          new THREE3.Vector3(-sw * 0.9, -sh, 0),
          new THREE3.Vector3(sw * 0.9, -sh, 0),
          new THREE3.Vector3(sw, sh * 0.88, 0),
          new THREE3.Vector3(-sw, sh * 0.88, 0),
          new THREE3.Vector3(-sw * 0.9, -sh, 0)
        ];
        const sqCurve = new THREE3.CatmullRomCurve3(pts, true, "catmullrom", 0.16);
        const sqFrame = new THREE3.Mesh(
          new THREE3.TubeGeometry(sqCurve, 32, isSun ? 32e-4 : 23e-4, 8, true),
          frameMat
        );
        sqFrame.position.set(side * gx, gy, gz);
        sqFrame.rotation.y = side * rotMag;
        glassesGroup.add(sqFrame);
        const lensShape = new THREE3.Shape();
        lensShape.moveTo(-sw * 0.88, -sh * 0.94);
        lensShape.lineTo(sw * 0.88, -sh * 0.94);
        lensShape.lineTo(sw * 0.96, sh * 0.84);
        lensShape.lineTo(-sw * 0.96, sh * 0.84);
        lensShape.closePath();
        const lens = new THREE3.Mesh(new THREE3.ShapeGeometry(lensShape), lensMat);
        lens.position.set(side * gx, gy, gz);
        lens.rotation.y = side * rotMag;
        glassesGroup.add(lens);
      }
      if (params.glasses !== "monocle") {
        const endPiece = new THREE3.Mesh(new THREE3.BoxGeometry(6e-3, 45e-4, 5e-3), frameMat);
        endPiece.position.set(side * (outerEdgeX + 15e-4), hingeY, outerEdgeZ - 1e-3);
        glassesGroup.add(endPiece);
        const earTopY = -4e-3;
        const armCurve = new THREE3.CatmullRomCurve3([
          new THREE3.Vector3(side * (outerEdgeX + 2e-3), hingeY, outerEdgeZ - 15e-4),
          new THREE3.Vector3(side * (baseR * 1.03), hingeY * 0.65 + earTopY * 0.35, 0.025),
          new THREE3.Vector3(side * (baseR * 1.02), earTopY, -0.012),
          new THREE3.Vector3(side * (baseR * 0.98), earTopY - 0.016, -0.032)
        ]);
        glassesGroup.add(
          new THREE3.Mesh(new THREE3.TubeGeometry(armCurve, 16, isSun ? 24e-4 : 19e-4, 6, false), frameMat)
        );
      }
    }
    if (params.glasses !== "monocle") {
      const bridgeY = isSun || params.glasses === "square" ? gy + gr * 0.36 : gy + 4e-3;
      const bridgeCurve = new THREE3.CatmullRomCurve3([
        new THREE3.Vector3(-innerEdgeX, bridgeY, innerEdgeZ),
        new THREE3.Vector3(0, bridgeY + 3e-3, innerEdgeZ + 15e-4),
        new THREE3.Vector3(innerEdgeX, bridgeY, innerEdgeZ)
      ]);
      glassesGroup.add(
        new THREE3.Mesh(new THREE3.TubeGeometry(bridgeCurve, 10, isSun ? 28e-4 : 2e-3, 6, false), frameMat)
      );
    }
    group.add(glassesGroup);
  }
  if (params.headAccessory !== "none") {
    const accGroup = new THREE3.Group();
    accGroup.name = "HeadAccessory";
    const headAccCol = params.headAccessoryColor || params.accessoryColor;
    const accMat = createCharMaterial(params.shading, {
      color: headAccCol,
      roughness: 0.35,
      metalness: 0.16
    });
    const darkMat = createCharMaterial(params.shading, {
      color: "#1e222e",
      roughness: 0.45,
      metalness: 0.22
    });
    const volS = Math.max(1, 1 + (params.hairVolume - 1) * 0.28);
    if (params.headAccessory === "headphones") {
      const bandR = baseR * 1.12 * volS;
      const band = new THREE3.Mesh(
        new THREE3.TorusGeometry(bandR, 9e-3, 12, 32, Math.PI * 1.06),
        darkMat
      );
      band.position.set(0, 4e-3, -8e-3);
      band.rotation.z = -0.09;
      band.scale.set(1, topH * 1.08 * volS / bandR, 1);
      accGroup.add(band);
      for (const side of [-1, 1]) {
        const cup = new THREE3.Group();
        cup.position.set(side * (baseR * 1.06) * volS, -0.018, -8e-3);
        cup.rotation.z = side * Math.PI * 0.5;
        const cushion = new THREE3.Mesh(new THREE3.CylinderGeometry(0.034, 0.034, 0.016, 22), darkMat);
        cup.add(cushion);
        const shell = new THREE3.Mesh(new THREE3.CylinderGeometry(0.029, 0.034, 0.02, 22), accMat);
        shell.position.y = -0.014;
        cup.add(shell);
        const glowRing = new THREE3.Mesh(
          new THREE3.TorusGeometry(0.022, 34e-4, 8, 22),
          createCharMaterial(params.shading, {
            color: headAccCol,
            emissive: headAccCol,
            emissiveIntensity: 0.55
          })
        );
        glowRing.rotation.x = Math.PI / 2;
        glowRing.position.y = -0.024;
        cup.add(glowRing);
        accGroup.add(cup);
      }
    } else if (params.headAccessory === "catEars") {
      const hasOdango = params.hairStyle === "odango";
      const earS = isChibi ? 1 : 0.84;
      const bandR = baseR * 1.05 * volS;
      const band = new THREE3.Mesh(
        new THREE3.TorusGeometry(bandR, 45e-4 * earS, 8, 28, Math.PI * 0.96),
        darkMat
      );
      band.position.set(0, 2e-3, hasOdango ? 0.02 * earS : 0);
      band.rotation.x = hasOdango ? 0.16 : 0;
      band.rotation.z = 0.06;
      band.scale.set(1, topH * 1.04 * volS / bandR, 1);
      accGroup.add(band);
      const innerPink = createCharMaterial(params.shading, {
        color: "#ffb3c6",
        roughness: 0.65,
        side: THREE3.DoubleSide
      });
      const buildSculptedCatEarGeo = (wBase, earH2, depthBack) => {
        const rings = 14;
        const segs = 28;
        const pos = [];
        const idx = [];
        for (let r = 0; r <= rings; r++) {
          const t = r / rings;
          const y = t * earH2;
          const wProfile = Math.pow(Math.cos(t * Math.PI * 0.5), 0.72) * (1 + 0.14 * Math.sin(t * Math.PI));
          const rxE = Math.max(12e-4, wBase * wProfile);
          const dProfile = Math.pow(1 - t, 0.62);
          const rzBack = Math.max(12e-4, depthBack * dProfile);
          const rzRim = Math.max(1e-3, depthBack * 0.42 * dProfile);
          const tipBendZ = -Math.pow(t, 2.2) * depthBack * 0.35;
          for (let s = 0; s <= segs; s++) {
            const ang = s / segs * Math.PI * 2;
            const sinA = Math.sin(ang);
            const cosA = Math.cos(ang);
            const x = sinA * rxE;
            let z;
            if (cosA >= 0) {
              const rimMask = Math.pow(Math.abs(sinA), 1.6);
              const cupDepth = Math.sin(t * Math.PI) * depthBack * 0.48 * Math.pow(cosA, 1.3);
              z = cosA * rzRim * (0.25 + 0.75 * rimMask) - cupDepth + tipBendZ;
            } else {
              z = cosA * rzBack + tipBendZ;
            }
            pos.push(x, y, z);
          }
        }
        const stride2 = segs + 1;
        for (let r = 0; r < rings; r++) {
          for (let s = 0; s < segs; s++) {
            const a = r * stride2 + s;
            const b = a + 1;
            const c = (r + 1) * stride2 + s;
            const d = c + 1;
            idx.push(a, c, b, b, c, d);
          }
        }
        const g = new THREE3.BufferGeometry();
        g.setAttribute("position", new THREE3.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
      };
      const buildInnerEarLiningGeo = (wBase, earH2, depthBack) => {
        const rings = 10;
        const segs = 12;
        const pos = [];
        const idx = [];
        for (let r = 0; r <= rings; r++) {
          const t = 0.08 + r / rings * 0.76;
          const y = t * earH2;
          const wProfile = Math.pow(Math.cos(t * Math.PI * 0.5), 0.72) * (1 + 0.14 * Math.sin(t * Math.PI));
          const rxInner = wBase * wProfile * 0.64;
          const dProfile = Math.pow(1 - t, 0.62);
          const rzRim = depthBack * 0.42 * dProfile;
          const tipBendZ = -Math.pow(t, 2.2) * depthBack * 0.35;
          for (let s = 0; s <= segs; s++) {
            const u = s / segs * 2 - 1;
            const ang = u * Math.PI * 0.42;
            const sinA = Math.sin(ang);
            const cosA = Math.cos(ang);
            const x = sinA * rxInner;
            const rimMask = Math.pow(Math.abs(sinA), 1.6);
            const cupDepth = Math.sin(t * Math.PI) * depthBack * 0.48 * Math.pow(cosA, 1.3);
            const z = cosA * rzRim * (0.25 + 0.75 * rimMask) - cupDepth + tipBendZ + 18e-4 * earS;
            pos.push(x, y, z);
          }
        }
        const stride2 = segs + 1;
        for (let r = 0; r < rings; r++) {
          for (let s = 0; s < segs; s++) {
            const a = r * stride2 + s;
            const b = a + 1;
            const c = (r + 1) * stride2 + s;
            const d = c + 1;
            idx.push(a, b, d, a, d, c);
          }
        }
        const g = new THREE3.BufferGeometry();
        g.setAttribute("position", new THREE3.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
      };
      const earW = 0.026 * earS;
      const earH = 0.056 * earS;
      const earD = 0.019 * earS;
      const outerEarGeo = buildSculptedCatEarGeo(earW, earH, earD);
      const innerEarGeo = buildInnerEarLiningGeo(earW, earH, earD);
      for (const side of [-1, 1]) {
        const ear = new THREE3.Group();
        ear.position.set(
          side * baseR * (hasOdango ? 0.46 : 0.62) * volS,
          topH * (hasOdango ? 0.88 : 0.78) * volS,
          hasOdango ? 0.028 * earS : 4e-3
        );
        ear.rotation.order = "YXZ";
        ear.rotation.set(0.08, side * (hasOdango ? 0.14 : 0.22), -side * (hasOdango ? 0.24 : 0.36));
        const outerMesh = new THREE3.Mesh(outerEarGeo, accMat);
        outerMesh.castShadow = true;
        ear.add(outerMesh);
        ear.add(new THREE3.Mesh(innerEarGeo, innerPink));
        const tuft = new THREE3.Mesh(new THREE3.SphereGeometry(85e-4 * earS, 10, 8), innerPink);
        tuft.scale.set(1.25, 0.72, 0.55);
        tuft.position.set(0, 8e-3 * earS, 3e-3 * earS);
        ear.add(tuft);
        accGroup.add(ear);
      }
    } else if (params.headAccessory === "ribbon") {
      const ribMat = createCharMaterial(params.shading, {
        color: headAccCol,
        roughness: 0.42,
        metalness: 0.08,
        side: THREE3.DoubleSide
      });
      const hasOdango = params.hairStyle === "odango";
      const ribGroup = new THREE3.Group();
      ribGroup.position.set(
        baseR * (hasOdango ? 0.44 : 0.66) * volS,
        topH * (hasOdango ? 1.06 : 1.01) * volS,
        hasOdango ? 0.048 : 0.024
      );
      ribGroup.rotation.z = hasOdango ? -0.24 : -0.42;
      ribGroup.rotation.y = hasOdango ? 0.16 : 0.26;
      ribGroup.rotation.x = -0.14;
      const loopL = 0.046;
      const loopH = 0.036;
      const bandW = 0.025;
      for (const side of [-1, 1]) {
        const tSegs = 28;
        const wSegs = 4;
        const lPos = [];
        const lIdx = [];
        for (let it = 0; it <= tSegs; it++) {
          const t = it / tSegs;
          const u = Math.sin(t * Math.PI);
          const cx = side * loopL * Math.pow(u, 0.8);
          const cy = loopH * 0.54 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
          const wHalf = bandW * 0.5 * (0.38 + 0.62 * Math.pow(u, 0.6));
          for (let iw = 0; iw <= wSegs; iw++) {
            const wFrac = iw / wSegs * 2 - 1;
            const openFlare = 1 + wFrac * 0.08 * u;
            const cupY = cy * openFlare;
            const pz = wFrac * wHalf;
            lPos.push(cx, cupY, pz);
          }
        }
        const stride2 = wSegs + 1;
        for (let it = 0; it < tSegs; it++) {
          for (let iw = 0; iw < wSegs; iw++) {
            const a = it * stride2 + iw;
            lIdx.push(a, a + 1, a + stride2 + 1, a, a + stride2 + 1, a + stride2);
          }
        }
        const loopGeo = new THREE3.BufferGeometry();
        loopGeo.setAttribute("position", new THREE3.Float32BufferAttribute(lPos, 3));
        loopGeo.setIndex(lIdx);
        loopGeo.computeVertexNormals();
        const loopMesh = new THREE3.Mesh(loopGeo, ribMat);
        loopMesh.castShadow = true;
        ribGroup.add(loopMesh);
        const tailShape = new THREE3.Shape();
        tailShape.moveTo(-7e-3, 0);
        tailShape.lineTo(7e-3, 0);
        tailShape.lineTo(0.011, -0.048);
        tailShape.lineTo(0, -0.039);
        tailShape.lineTo(-0.011, -0.048);
        tailShape.closePath();
        const tailGeo = new THREE3.ExtrudeGeometry(tailShape, { depth: 22e-4, bevelEnabled: false });
        const tailMesh = new THREE3.Mesh(tailGeo, ribMat);
        tailMesh.position.set(side * 0.012, -6e-3, 4e-3);
        tailMesh.rotation.x = -0.26;
        tailMesh.rotation.z = side * 0.36;
        tailMesh.rotation.y = side * 0.16;
        ribGroup.add(tailMesh);
      }
      const knot = new THREE3.Mesh(new THREE3.CylinderGeometry(95e-4, 95e-4, bandW * 0.56, 14), ribMat);
      knot.rotation.x = Math.PI / 2;
      knot.scale.set(0.92, 1, 1.15);
      ribGroup.add(knot);
      accGroup.add(ribGroup);
    } else if (params.headAccessory === "witchHat") {
      const hatS = isChibi ? 1 : 0.86;
      const hatGroup = new THREE3.Group();
      hatGroup.position.set(0, topH * 0.82 * volS, -6e-3);
      hatGroup.rotation.x = -0.14;
      hatGroup.rotation.z = -0.06;
      accGroup.add(hatGroup);
      const brimR = baseR * 2.15 * volS;
      const brimGeo = new THREE3.CylinderGeometry(brimR * 0.56, brimR, 8e-3 * hatS, 36, 3, true);
      const bPos = brimGeo.attributes.position;
      for (let i = 0; i < bPos.count; i++) {
        const bx = bPos.getX(i);
        const by = bPos.getY(i);
        const bz = bPos.getZ(i);
        const r = Math.hypot(bx, bz);
        const edge = THREE3.MathUtils.clamp((r - brimR * 0.52) / (brimR * 0.48), 0, 1);
        const ang = Math.atan2(bz, bx);
        const wave = Math.sin(ang * 3 + 0.4) * 0.01 * edge * hatS - edge * edge * 0.012 * hatS;
        bPos.setY(i, by + wave);
      }
      brimGeo.computeVertexNormals();
      const hatDoubleMat = accMat.clone();
      hatDoubleMat.side = THREE3.DoubleSide;
      const brimMesh = new THREE3.Mesh(brimGeo, hatDoubleMat);
      brimMesh.castShadow = true;
      hatGroup.add(brimMesh);
      const cRings = 14;
      const cSegs = 28;
      const cPos = [];
      const cIdx = [];
      const coneH = 0.165 * hatS;
      const coneBaseR = baseR * 1.12 * volS;
      for (let r = 0; r <= cRings; r++) {
        const t = r / cRings;
        const rad = Math.max(1e-3, coneBaseR * Math.pow(1 - t, 1.12));
        const cy = t * coneH;
        const bendZ = -Math.pow(t, 2.2) * 0.062 * hatS;
        const bendX = Math.pow(t, 2) * 0.022 * hatS;
        for (let s = 0; s <= cSegs; s++) {
          const ang = s / cSegs * Math.PI * 2;
          cPos.push(bendX + Math.sin(ang) * rad, cy, bendZ + Math.cos(ang) * rad);
        }
      }
      const cStr = cSegs + 1;
      for (let r = 0; r < cRings; r++) {
        for (let s = 0; s < cSegs; s++) {
          const a = r * cStr + s;
          cIdx.push(a, a + 1, a + cStr + 1, a, a + cStr + 1, a + cStr);
        }
      }
      const coneGeo = new THREE3.BufferGeometry();
      coneGeo.setAttribute("position", new THREE3.Float32BufferAttribute(cPos, 3));
      coneGeo.setIndex(cIdx);
      coneGeo.computeVertexNormals();
      const coneMesh = new THREE3.Mesh(coneGeo, accMat);
      coneMesh.castShadow = true;
      hatGroup.add(coneMesh);
      const bandMat = createCharMaterial(params.shading, { color: params.topAccentColor || "#e11d48", roughness: 0.48 });
      const hatBand = new THREE3.Mesh(
        new THREE3.CylinderGeometry(coneBaseR * 0.96, coneBaseR * 1.04, 0.022 * hatS, 28),
        bandMat
      );
      hatBand.position.y = 0.014 * hatS;
      hatGroup.add(hatBand);
      const buckleMat = createCharMaterial(params.shading, { color: "#eab308", roughness: 0.22, metalness: 0.85 });
      const buckle = new THREE3.Mesh(new THREE3.BoxGeometry(0.022 * hatS, 0.02 * hatS, 8e-3 * hatS), buckleMat);
      buckle.position.set(0, 0.015 * hatS, coneBaseR * 1.02);
      hatGroup.add(buckle);
    } else if (params.headAccessory === "crown") {
      const crS = isChibi ? 1 : 0.84;
      const crGroup = new THREE3.Group();
      crGroup.position.set(0, topH * 1.04 * volS, 0.01 * crS);
      crGroup.rotation.x = 0.14;
      accGroup.add(crGroup);
      const crownMat = createCharMaterial(params.shading, {
        color: headAccCol,
        roughness: 0.2,
        metalness: 0.86
      });
      const crR = baseR * 0.56 * volS;
      const crBase = new THREE3.Mesh(new THREE3.TorusGeometry(crR, 45e-4 * crS, 10, 28), crownMat);
      crBase.rotation.x = Math.PI / 2;
      crGroup.add(crBase);
      const points = 7;
      for (let i = 0; i < points; i++) {
        const ang = i / points * Math.PI * 2;
        const isFront = Math.cos(ang) > 0.7;
        const pH = (isFront ? 0.032 : 0.022) * crS;
        const spike = new THREE3.Mesh(new THREE3.ConeGeometry(75e-4 * crS, pH, 6), crownMat);
        spike.position.set(Math.sin(ang) * crR, pH * 0.52, Math.cos(ang) * crR);
        crGroup.add(spike);
        const pearl = new THREE3.Mesh(new THREE3.SphereGeometry(36e-4 * crS, 8, 8), isFront ? gemMat : crownMat);
        pearl.position.set(Math.sin(ang) * crR, pH + 2e-3 * crS, Math.cos(ang) * crR);
        crGroup.add(pearl);
      }
    } else if (params.headAccessory === "beret") {
      const bS = isChibi ? 1 : 0.86;
      const beretGroup = new THREE3.Group();
      beretGroup.position.set(0.012 * bS, topH * 0.84 * volS, -8e-3);
      beretGroup.rotation.z = -0.24;
      beretGroup.rotation.x = -0.14;
      accGroup.add(beretGroup);
      const beretCap = new THREE3.Mesh(new THREE3.SphereGeometry(baseR * 1.24 * volS, 28, 18), accMat);
      beretCap.scale.set(1.08, 0.44, 1.12);
      beretCap.position.y = 0.016 * bS;
      beretCap.castShadow = true;
      beretGroup.add(beretCap);
      const beretRim = new THREE3.Mesh(new THREE3.TorusGeometry(baseR * 1.02 * volS, 6e-3 * bS, 8, 28), darkMat);
      beretRim.rotation.x = Math.PI / 2;
      beretRim.position.y = -4e-3 * bS;
      beretGroup.add(beretRim);
      const stem = new THREE3.Mesh(new THREE3.CylinderGeometry(28e-4 * bS, 35e-4 * bS, 0.018 * bS, 8), accMat);
      stem.position.set(0, 0.016 * bS + baseR * 0.54 * volS, 0);
      stem.rotation.z = 0.25;
      beretGroup.add(stem);
    } else if (params.headAccessory === "maidBrim") {
      const mS = isChibi ? 1 : 0.86;
      const laceMat = createCharMaterial(params.shading, { color: "#ffffff", roughness: 0.65, side: THREE3.DoubleSide });
      const bandR = baseR * 1.08 * volS;
      const maidBand = new THREE3.Mesh(
        new THREE3.TorusGeometry(bandR, 65e-4 * mS, 8, 28, Math.PI * 0.94),
        accMat
      );
      maidBand.position.set(0, 4e-3, 0.01);
      maidBand.rotation.z = 0.09;
      maidBand.scale.set(1, topH * 1.05 * volS / bandR, 1);
      accGroup.add(maidBand);
      const frillCount = 13;
      for (let i = 0; i < frillCount; i++) {
        const f = i / (frillCount - 1);
        const ang = THREE3.MathUtils.lerp(Math.PI * 0.14, Math.PI * 0.86, f);
        const px = Math.cos(ang) * bandR * 1.02;
        const py = Math.sin(ang) * topH * 1.08 * volS + 4e-3;
        const puff = new THREE3.Mesh(new THREE3.SphereGeometry(0.0125 * mS, 10, 8), laceMat);
        puff.scale.set(0.82, 1.25, 0.42);
        puff.position.set(px, py, 0.012);
        puff.rotation.z = ang - Math.PI * 0.5;
        accGroup.add(puff);
      }
    }
    group.add(accGroup);
  }
  return {
    group,
    faceCanvas,
    faceTexture,
    updateFace,
    leftEyeBlink,
    rightEyeBlink,
    mouthGroup
  };
}

// tools/chara-port/src/engine/hairBuilder.ts
import * as THREE4 from "three";
function createFoldedRibbonBow(radius, mat) {
  const bow = new THREE4.Group();
  const loopL = radius * 1.65;
  const loopH = radius * 1.28;
  const bandW = radius * 0.92;
  for (const s of [-1, 1]) {
    const tSegs = 24;
    const wSegs = 3;
    const lPos = [];
    const lIdx = [];
    for (let it = 0; it <= tSegs; it++) {
      const t = it / tSegs;
      const u = Math.sin(t * Math.PI);
      const cx = s * loopL * Math.pow(u, 0.8);
      const cy = loopH * 0.54 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
      const wHalf = bandW * 0.5 * (0.38 + 0.62 * Math.pow(u, 0.6));
      for (let iw = 0; iw <= wSegs; iw++) {
        const wFrac = iw / wSegs * 2 - 1;
        lPos.push(cx, cy * (1 + wFrac * 0.08 * u), wFrac * wHalf);
      }
    }
    const stride = wSegs + 1;
    for (let it = 0; it < tSegs; it++) {
      for (let iw = 0; iw < wSegs; iw++) {
        const a = it * stride + iw;
        lIdx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
      }
    }
    const loopGeo = new THREE4.BufferGeometry();
    loopGeo.setAttribute("position", new THREE4.Float32BufferAttribute(lPos, 3));
    loopGeo.setIndex(lIdx);
    loopGeo.computeVertexNormals();
    bow.add(new THREE4.Mesh(loopGeo, mat));
    const tailShape = new THREE4.Shape();
    const tw = radius * 0.24;
    const tl = radius * 1.65;
    tailShape.moveTo(-tw * 0.8, 0);
    tailShape.lineTo(tw * 0.8, 0);
    tailShape.lineTo(tw * 1.25, -tl);
    tailShape.lineTo(0, -tl * 0.8);
    tailShape.lineTo(-tw * 1.25, -tl);
    tailShape.closePath();
    const tailMesh = new THREE4.Mesh(
      new THREE4.ExtrudeGeometry(tailShape, { depth: 18e-4, bevelEnabled: false }),
      mat
    );
    tailMesh.position.set(s * radius * 0.36, -radius * 0.18, -2e-3);
    tailMesh.rotation.z = s * 0.32;
    bow.add(tailMesh);
  }
  const knot = new THREE4.Mesh(new THREE4.CylinderGeometry(radius * 0.34, radius * 0.34, bandW * 0.56, 12), mat);
  knot.rotation.x = Math.PI / 2;
  knot.scale.set(0.92, 1, 1.15);
  bow.add(knot);
  return bow;
}
function createHairTieMesh(style, radius, mat, bowPlacement = "top") {
  const g = new THREE4.Group();
  g.name = "HairTie";
  if (style === "none") return g;
  if (style === "band") {
    g.add(new THREE4.Mesh(new THREE4.TorusGeometry(radius, radius * 0.34, 12, 24), mat));
  } else if (style === "scrunchie") {
    const bumps = 10;
    for (let i = 0; i < bumps; i++) {
      const a = i / bumps * Math.PI * 2;
      const puff = new THREE4.Mesh(new THREE4.SphereGeometry(radius * 0.48, 12, 10), mat);
      puff.position.set(Math.cos(a) * radius * 1.05, Math.sin(a) * radius * 1.05, 0);
      puff.scale.set(1, 1, 0.78);
      g.add(puff);
    }
  } else if (style === "ribbon") {
    g.add(new THREE4.Mesh(new THREE4.TorusGeometry(radius, radius * 0.28, 10, 22), mat));
    const bow = createFoldedRibbonBow(radius * (bowPlacement === "back" ? 1.52 : 1.18), mat);
    if (bowPlacement === "top") {
      bow.position.set(0, radius * 1.04, radius * 0.24);
      bow.rotation.x = -0.32;
    } else if (bowPlacement === "back") {
      bow.position.set(0, radius * 1.06, radius * 0.5);
      bow.rotation.x = -0.58;
    } else {
      bow.position.set(0, -radius * 0.96, radius * 0.28);
      bow.rotation.x = 0.22;
    }
    g.add(bow);
  }
  return g;
}
function createTexturedStrandGeometry(opts) {
  const segments = opts.segments ?? 14;
  const curve = new THREE4.CatmullRomCurve3(opts.points);
  const curvePoints = curve.getPoints(segments);
  const tangents = [];
  for (let i = 0; i <= segments; i++) {
    tangents.push(curve.getTangent(i / segments).normalize());
  }
  const profile = [
    [1, 0],
    [0.68, 0.65],
    [0.2, 0.95],
    [-0.2, 0.95],
    [-0.68, 0.65],
    [-1, 0],
    [-0.45, -0.4],
    [0.45, -0.4]
  ];
  const ringSize = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  const refCenter = opts.outwardRef ?? new THREE4.Vector3(0, 0.01, -0.01);
  const prevNormal = new THREE4.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curvePoints[i];
    const tangent = tangents[i];
    const outward = p.clone().sub(refCenter);
    outward.addScaledVector(tangent, -outward.dot(tangent));
    if (outward.lengthSq() < 1e-6) {
      if (i > 0) outward.copy(prevNormal);
      else outward.set(0, 0, 1);
    } else {
      outward.normalize();
    }
    if (i > 0 && outward.dot(prevNormal) < 0) outward.negate();
    prevNormal.copy(outward);
    const side = new THREE4.Vector3().crossVectors(tangent, outward).normalize();
    const rootFade = opts.rootTaper !== void 0 ? Math.min(1, t / Math.max(0.05, opts.rootTaper)) : Math.min(1, 0.55 + t * 2.5);
    const tipFade = Math.pow(1 - t, opts.tipTaper ?? 0.8);
    const bulge = Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.2 + 0.8;
    const w = opts.width * rootFade * tipFade * bulge;
    const th = opts.thickness * rootFade * tipFade * bulge;
    for (let j = 0; j < ringSize; j++) {
      const [px, py] = profile[j];
      positions.push(
        p.x + side.x * px * w + outward.x * py * th,
        p.y + side.y * px * w + outward.y * py * th,
        p.z + side.z * px * w + outward.z * py * th
      );
      uvs.push(j / ringSize, 1 - t);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < ringSize; j++) {
      const nextJ = (j + 1) % ringSize;
      const a = i * ringSize + j;
      const b = i * ringSize + nextJ;
      const c = (i + 1) * ringSize + j;
      const d = (i + 1) * ringSize + nextJ;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }
  const geo = new THREE4.BufferGeometry();
  geo.setAttribute("position", new THREE4.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE4.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function createFittedScalpDome(rx, ry, rz, vol) {
  const segU = 44;
  const segV = 20;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const az = (u - 0.5) * Math.PI * 2;
      const cosAz = Math.cos(az);
      const sinAz = Math.sin(az);
      const frontW = THREE4.MathUtils.clamp((cosAz + 1) * 0.5, 0, 1);
      const maxPolar = THREE4.MathUtils.lerp(Math.PI * 0.85, Math.PI * 0.34, Math.pow(frontW, 1.35));
      const polar = v * maxPolar;
      const sinP = Math.sin(polar);
      const cosP = Math.cos(polar);
      const domeVolS = Math.max(1, 1 + (vol - 1) * 0.24);
      const x = sinP * sinAz * rx * 1.05 * domeVolS;
      const y = cosP * ry * 1.038 * domeVolS + 2e-3;
      const rzBack = rz * 1.18;
      const z = sinP * cosAz * (cosAz >= 0 ? rz * 1.05 : rzBack) * domeVolS - 4e-3 * (1 - frontW);
      positions.push(x, y, z);
      uvs.push(u * 2, 1 - v * 0.72);
    }
  }
  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const geo = new THREE4.BufferGeometry();
  geo.setAttribute("position", new THREE4.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE4.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function createFeatheredHairCurtain(options) {
  const {
    uCount,
    vCount,
    azStart,
    azEnd,
    topPolar,
    rx,
    ry,
    rz,
    vol,
    yEndFn,
    radOffsetFn,
    zOffsetFn,
    xExtraFn,
    uvRepeatX = 1
  } = options;
  const positions = [];
  const uvs = [];
  const indices = [];
  const volS = 1 + (vol - 1) * 0.24;
  const scaleX = rx * 1.05 * volS;
  const scaleY = ry * 1.04 * Math.max(1, volS);
  const scaleZFront = rz * 1.05 * volS;
  const scaleZBack = rz * 1.095 * volS;
  for (let iv = 0; iv <= vCount; iv++) {
    const v = iv / vCount;
    for (let iu = 0; iu <= uCount; iu++) {
      const u = iu / uCount;
      const az = THREE4.MathUtils.lerp(azStart, azEnd, u);
      const sinA = Math.sin(az);
      const cosA = Math.cos(az);
      const yTop = Math.cos(topPolar) * scaleY + 2e-3;
      const rTopFactor = Math.sin(topPolar);
      const yEnd = Math.min(yTop - 0.02, yEndFn(u));
      const y = THREE4.MathUtils.lerp(yTop, yEnd, v);
      const domePolar = y > 0 ? Math.acos(THREE4.MathUtils.clamp((y - 2e-3) / scaleY, -1, 1)) : Math.PI * 0.5;
      const baseRFactor = Math.max(rTopFactor, Math.sin(domePolar));
      const baseRadX = scaleX * baseRFactor;
      const baseRadZ = (cosA >= 0 ? scaleZFront : scaleZBack) * baseRFactor;
      const styleOff = radOffsetFn(u, v);
      const xExtra = xExtraFn ? xExtraFn(u, v, y) : 0;
      const zExtra = zOffsetFn ? zOffsetFn(u, v, y) : 0;
      const x = sinA * Math.max(3e-3, baseRadX + styleOff + xExtra);
      const z = cosA * Math.max(3e-3, baseRadZ + styleOff * 0.88) - 5e-3 * Math.max(0, -cosA) + zExtra;
      positions.push(x, y, z);
      uvs.push(u * uvRepeatX, 1 - v);
    }
  }
  const stride = uCount + 1;
  for (let iv = 0; iv < vCount; iv++) {
    for (let iu = 0; iu < uCount; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const geo = new THREE4.BufferGeometry();
  geo.setAttribute("position", new THREE4.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE4.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function buildHair(params) {
  const group = new THREE4.Group();
  group.name = "HairGroup";
  const swayGroups = [];
  const isChibi = params.bodyType === "chibi";
  const isTall = params.bodyType === "tall";
  const isMale = params.gender === "male";
  const roughness = THREE4.MathUtils.lerp(0.76, 0.34, params.hairGloss);
  const solidHairTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: "none",
    strandCount: 12
  });
  const featheredBangsTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: params.bangsStyle === "straight" ? "blunt" : "feathered",
    strandCount: params.bangsStyle === "straight" ? 8 : 11
  });
  const featheredBackTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: "feathered",
    strandCount: 14
  });
  const solidHairMat = createCharMaterial(params.shading, {
    color: "#ffffff",
    map: solidHairTex,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE4.DoubleSide
  });
  const bangsHairMat = createCharMaterial(params.shading, {
    color: "#ffffff",
    map: featheredBangsTex,
    alphaTest: 0.45,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE4.DoubleSide
  });
  const backHairMat = createCharMaterial(params.shading, {
    color: "#ffffff",
    map: featheredBackTex,
    alphaTest: 0.45,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE4.DoubleSide
  });
  const tieMat = createCharMaterial(params.shading, {
    color: params.hairTieColor || params.accessoryColor,
    roughness: 0.45,
    metalness: 0.08,
    side: THREE4.DoubleSide
  });
  const vol = params.hairVolume;
  const spread = params.hairSpread;
  const hasBackHood = params.topStyle === "hoodie" || params.topStyle === "cloak";
  const hasBackCape = params.topStyle === "cloak" || params.topStyle === "tunic" || params.bodyAccessory === "cape";
  const fw = params.faceWidth;
  const rx = (isChibi ? 0.084 : isMale ? 0.0495 : 0.049) * fw;
  const ry = isChibi ? 0.104 : isMale ? 0.07 : 0.068;
  const rz = isChibi ? 0.089 : isMale ? 0.0645 : 0.064;
  const bangsLen = params.bangsLength;
  const backLen = params.backHairLength * (isChibi ? 0.72 : 1);
  const crownY = ry * 1.03 * (1 + (vol - 1) * 0.24);
  const volS = 1 + (vol - 1) * 0.24;
  const addStrand = (parent, opts) => {
    const geo = createTexturedStrandGeometry(opts);
    const mesh = new THREE4.Mesh(geo, solidHairMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const scalpDome = new THREE4.Mesh(createFittedScalpDome(rx, ry, rz, vol), solidHairMat);
  scalpDome.name = "HairScalpDome";
  scalpDome.castShadow = false;
  scalpDome.receiveShadow = true;
  group.add(scalpDome);
  const bangsGroup = new THREE4.Group();
  bangsGroup.name = "Bangs";
  group.add(bangsGroup);
  const bangsBaseHi = isChibi ? 0.01 : 8e-3;
  const bangsBaseLo = isChibi ? -0.022 : -0.02;
  const bangsTipY = params.bangsStyle === "straight" ? THREE4.MathUtils.lerp(bangsBaseHi, bangsBaseLo, THREE4.MathUtils.clamp((bangsLen - 0.65) / 0.65, 0, 1)) : THREE4.MathUtils.lerp(bangsBaseHi - 5e-3, bangsBaseLo - 0.01, THREE4.MathUtils.clamp((bangsLen - 0.65) / 0.65, 0, 1));
  if (params.bangsStyle === "sweptBack") {
    const sweptGeo = createFeatheredHairCurtain({
      uCount: 34,
      vCount: 12,
      azStart: -Math.PI * 0.44,
      azEnd: Math.PI * 0.44,
      topPolar: 0.08,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = Math.abs(u * 2 - 1);
        const templeSweep = Math.pow(s, 2.2) * 0.048;
        return ry * 0.5 - templeSweep;
      },
      radOffsetFn: (_u, v) => 4e-3 + Math.sin(v * Math.PI) * 8e-3 * vol,
      uvRepeatX: 1
    });
    bangsGroup.add(new THREE4.Mesh(sweptGeo, bangsHairMat));
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.24;
      addStrand(bangsGroup, {
        points: [
          new THREE4.Vector3(Math.sin(a) * rx * 0.72 * volS, ry * 0.48 * volS, Math.cos(a) * rz * 1.02 * volS),
          new THREE4.Vector3(Math.sin(a) * rx * 0.86 * volS, ry * 0.96 * volS, Math.cos(a) * rz * 0.88 * volS),
          new THREE4.Vector3(Math.sin(a) * rx * 0.82 * volS, ry * 1.04 * volS, -rz * 0.25 * volS)
        ],
        width: 0.017 * vol,
        thickness: 8e-3 * vol,
        segments: 12,
        rootTaper: 0.25,
        tipTaper: 0.85
      });
    }
  } else if (params.bangsStyle === "arched") {
    const archGeo = createFeatheredHairCurtain({
      uCount: 38,
      vCount: 16,
      azStart: -Math.PI * 0.45,
      azEnd: Math.PI * 0.45,
      topPolar: 0.12,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = u * 2 - 1;
        const centerArch = Math.cos(s * Math.PI * 0.5) * 0.022;
        const wispy = Math.sin(u * Math.PI * 7) * 55e-4;
        const templeDrop = -Math.pow(Math.abs(s), 2.1) * 0.056;
        return bangsTipY + centerArch + wispy + templeDrop;
      },
      radOffsetFn: (_u, v) => 2e-3 + Math.sin(v * Math.PI) * 28e-4,
      uvRepeatX: 1.35
    });
    bangsGroup.add(new THREE4.Mesh(archGeo, bangsHairMat));
  } else if (params.bangsStyle === "center") {
    for (const side of [-1, 1]) {
      const azStart = side < 0 ? -Math.PI * 0.45 : Math.PI * 0.015;
      const azEnd = side < 0 ? -Math.PI * 0.015 : Math.PI * 0.45;
      const centerHalfGeo = createFeatheredHairCurtain({
        uCount: 22,
        vCount: 16,
        azStart,
        azEnd,
        topPolar: 0.11,
        rx,
        ry,
        rz,
        vol,
        yEndFn: (u) => {
          const distFromPart = side < 0 ? 1 - u : u;
          const partArch = Math.pow(1 - distFromPart, 1.55) * (isChibi ? 0.052 : 0.058);
          const cheekSweep = Math.pow(distFromPart, 1.4) * (isChibi ? 0.068 : 0.078);
          return bangsTipY + partArch - cheekSweep;
        },
        radOffsetFn: (_u, v) => 25e-4 + Math.sin(v * Math.PI) * 22e-4,
        uvRepeatX: 0.58
      });
      bangsGroup.add(new THREE4.Mesh(centerHalfGeo, bangsHairMat));
    }
  } else if (params.bangsStyle === "side") {
    const sideSweepGeo = createFeatheredHairCurtain({
      uCount: 40,
      vCount: 16,
      azStart: -Math.PI * 0.45,
      azEnd: Math.PI * 0.45,
      topPolar: 0.11,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = u * 2 - 1;
        const partOpen = Math.exp(-Math.pow((s + 0.42) / 0.28, 2)) * 0.036;
        const diagDrop = (u - 0.25) * 0.044;
        const leftFraming = s < -0.55 ? -Math.pow((-0.55 - s) / 0.45, 1.6) * 0.042 : 0;
        return bangsTipY + partOpen - diagDrop + leftFraming;
      },
      radOffsetFn: (_u, v) => 25e-4 + Math.sin(v * Math.PI) * 24e-4,
      uvRepeatX: 1
    });
    const uvAttr = sideSweepGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      const uu = uvAttr.getX(i);
      const vv = uvAttr.getY(i);
      uvAttr.setX(i, uu - (1 - vv) * 0.22);
    }
    bangsGroup.add(new THREE4.Mesh(sideSweepGeo, bangsHairMat));
  } else {
    const bangsGeo = createFeatheredHairCurtain({
      uCount: 42,
      vCount: 16,
      azStart: -Math.PI * 0.44,
      azEnd: Math.PI * 0.44,
      topPolar: 0.12,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = u * 2 - 1;
        const templeDip = params.bangsStyle === "straight" ? -Math.pow(Math.max(0, Math.abs(s) - 0.5) / 0.5, 1.85) * 0.052 : -Math.pow(Math.abs(s), 2) * 0.044;
        if (params.bangsStyle === "parted") {
          const partLift = Math.exp(-Math.pow((s + 0.24) / 0.18, 2)) * 0.024;
          return bangsTipY + templeDip + partLift;
        }
        return bangsTipY + templeDip;
      },
      // Hug forehead tightly (ONLY 2-4.5mm proud of skin — ZERO floating helmet cave!)
      radOffsetFn: (_u, v) => 2e-3 + Math.sin(v * Math.PI) * 25e-4,
      uvRepeatX: 1
    });
    const bangsMesh = new THREE4.Mesh(bangsGeo, bangsHairMat);
    bangsGroup.add(bangsMesh);
    if (params.bangsStyle === "spiky") {
      const upperLayerGeo = createFeatheredHairCurtain({
        uCount: 34,
        vCount: 14,
        azStart: -Math.PI * 0.43,
        azEnd: Math.PI * 0.43,
        topPolar: 0.14,
        rx,
        ry,
        rz,
        vol: vol * 1.01,
        yEndFn: (u) => {
          const s = u * 2 - 1;
          const templeDip = -Math.pow(Math.abs(s), 2) * 0.04;
          const spikyVar = Math.sin(u * Math.PI * 9 + 0.8) * 0.011;
          return bangsTipY + 0.012 + templeDip + spikyVar;
        },
        radOffsetFn: (_u, v) => 45e-4 + Math.sin(v * Math.PI) * 3e-3,
        uvRepeatX: 1.15
      });
      bangsGroup.add(new THREE4.Mesh(upperLayerGeo, bangsHairMat));
    }
  }
  const isShortStyle = params.hairStyle === "short" || params.hairStyle === "spiky" || params.hairStyle === "slickback";
  const isHime = params.hairStyle === "himecut";
  const sideLen = (isShortStyle ? params.hairStyle === "slickback" ? 0.044 : 0.056 : isHime ? isChibi ? 0.105 : 0.108 : params.hairStyle === "bob" || params.hairStyle === "wolf" ? 0.145 : isChibi ? 0.205 : 0.245) * (0.86 + bangsLen * 0.14);
  for (const side of [-1, 1]) {
    const azMin = isHime ? Math.PI * 0.22 : Math.PI * 0.24;
    const azMax = isShortStyle ? Math.PI * 0.39 : isHime ? Math.PI * 0.44 : Math.PI * 0.46;
    const azA = side > 0 ? azMin : -azMax;
    const azB = side > 0 ? azMax : -azMin;
    const sidePanelGeo = createFeatheredHairCurtain({
      uCount: 14,
      vCount: 16,
      azStart: azA,
      azEnd: azB,
      topPolar: 0.16,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        if (isHime) {
          return 0.012 - sideLen;
        }
        const outer = side > 0 ? u : 1 - u;
        return 0.012 - sideLen * (0.68 + outer * 0.34);
      },
      radOffsetFn: (_u, v) => {
        const chinCurve = params.hairStyle === "bob" ? -Math.pow(v, 1.8) * 0.012 : isHime ? Math.sin(v * Math.PI) * 3e-3 - Math.pow(v, 1.8) * 4e-3 : !isChibi ? -Math.pow(v, 1.55) * 0.01 : -Math.pow(v, 2.2) * 4e-3;
        return 2e-3 + Math.sin(v * Math.PI) * 18e-4 + chinCurve;
      },
      uvRepeatX: isHime ? 0.55 : 0.45
    });
    group.add(new THREE4.Mesh(sidePanelGeo, isHime ? solidHairMat : backHairMat));
  }
  const backSway = new THREE4.Group();
  backSway.name = "BackHairSway";
  group.add(backSway);
  if (params.hairStyle === "short") {
    const makeShortLayer = (radOff, dropExtra, mat) => createFeatheredHairCurtain({
      uCount: 40,
      vCount: 18,
      azStart: Math.PI * 0.44,
      azEnd: Math.PI * 1.56,
      topPolar: 0.18,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = Math.abs(u * 2 - 1);
        const napeCurve = Math.pow(1 - s, 1.4);
        return -0.042 - dropExtra - napeCurve * 0.068 * backLen;
      },
      radOffsetFn: (_u, v) => radOff + Math.sin(v * Math.PI) * 9e-3 - Math.pow(v, 2) * 0.016,
      uvRepeatX: 1.4
    });
    backSway.add(new THREE4.Mesh(makeShortLayer(4e-3, 0, backHairMat), backHairMat));
    backSway.add(new THREE4.Mesh(makeShortLayer(-7e-3, -0.01, solidHairMat), solidHairMat));
  } else if (params.hairStyle === "bob") {
    const bobGeo = createFeatheredHairCurtain({
      uCount: 40,
      vCount: 22,
      azStart: Math.PI * 0.4,
      azEnd: Math.PI * 1.6,
      topPolar: 0.16,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const center = 1 - Math.abs(u * 2 - 1);
        return (-0.12 - center * 0.022) * backLen;
      },
      radOffsetFn: (_u, v) => Math.sin(v * Math.PI) * 0.02 * spread - Math.pow(v, 2.2) * 0.016,
      zOffsetFn: (u, _v, y) => {
        if (!hasBackHood) return 0;
        const backWeight = Math.pow(1 - Math.abs(u * 2 - 1), 0.7);
        const belowNeck = THREE4.MathUtils.clamp((-0.075 - y) / 0.08, 0, 1);
        return -belowNeck * backWeight * (isChibi ? 0.055 : 0.085);
      },
      uvRepeatX: 1.4
    });
    backSway.add(new THREE4.Mesh(bobGeo, backHairMat));
    swayGroups.push({ object: backSway, phase: 0, amplitude: 0.02, axis: "x" });
  } else if (params.hairStyle === "long" || params.hairStyle === "sidewave" || params.hairStyle === "himecut" || params.hairStyle === "halfup") {
    const isWave = params.hairStyle === "sidewave";
    const maxDrop = (isChibi ? 0.25 : isWave ? 0.38 : 0.43) * backLen;
    const makeLongLayer = (radBoost, lenMult, repeatX, phaseOff = 0) => createFeatheredHairCurtain({
      uCount: isWave ? 48 : 44,
      vCount: isWave ? 42 : 28,
      azStart: Math.PI * (isWave ? 0.36 : 0.4),
      azEnd: Math.PI * (isWave ? 1.64 : 1.6),
      topPolar: 0.16,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = u * 2 - 1;
        const uShape = 1 - Math.pow(Math.abs(s), 1.8) * (isWave ? 0.22 : 0.26);
        return -0.065 - maxDrop * lenMult * uShape;
      },
      radOffsetFn: (u, v) => {
        const flare = Math.pow(Math.max(0, v - 0.32) / 0.68, 1.35) * (isChibi ? 0.03 : isWave ? 0.062 : 0.044) * spread;
        const waveEnv = Math.pow(Math.max(0, v - 0.18) / 0.82, 0.85);
        const wave = isWave ? Math.sin(v * Math.PI * 5.4 + u * Math.PI * 3 + phaseOff) * (isChibi ? 0.02 : 0.028) * waveEnv : 0;
        return radBoost + flare + wave;
      },
      // Sweep cleanly OVER any hoodie/cloak hood AND behind shoulders/cloak/back (ZERO clipping or hood piercing!)
      zOffsetFn: (u, v, y) => {
        const backWeight = Math.pow(1 - Math.abs(u * 2 - 1) * 0.55, 0.8);
        const belowNeck = THREE4.MathUtils.clamp((-0.075 - y) / (isChibi ? 0.18 : 0.26), 0, 1);
        const sweep = belowNeck * belowNeck * (3 - 2 * belowNeck);
        const baseBackSweep = sweep * (hasBackCape ? isChibi ? 0.088 : 0.135 : isChibi ? 0.052 : 0.082);
        const hoodPeakY = isChibi ? -0.14 : -0.17;
        const hoodBump = hasBackHood ? Math.exp(-Math.pow((y - hoodPeakY) / (isChibi ? 0.075 : 0.095), 2)) * (isChibi ? 0.032 : 0.046) : 0;
        const waveEnv = Math.pow(Math.max(0, v - 0.2) / 0.8, 0.9);
        const zWave = isWave ? Math.cos(v * Math.PI * 5.2 + u * Math.PI * 2.4 + phaseOff) * (isChibi ? 0.014 : 0.02) * waveEnv : 0;
        return -(baseBackSweep + hoodBump) * backWeight + zWave;
      },
      // Gently part outward around shoulder width (+ lush rhythmic lateral S-wave for ゆるウェーブ!)
      xExtraFn: (u, v, y) => {
        const belowNeck = THREE4.MathUtils.clamp((-0.09 - y) / (isChibi ? 0.14 : 0.2), 0, 1);
        const sideWeight = Math.abs(u * 2 - 1);
        const basePart = belowNeck * sideWeight * (isChibi ? 0.032 : 0.052);
        const waveEnv = Math.pow(Math.max(0, v - 0.2) / 0.8, 0.85);
        const sideSign = u >= 0.5 ? 1 : -1;
        const xWave = isWave ? Math.sin(v * Math.PI * 5.2 + phaseOff + sideSign * 0.7) * (isChibi ? 0.018 : 0.026) * waveEnv * (0.45 + 0.55 * sideWeight) : 0;
        return basePart + xWave;
      },
      uvRepeatX: repeatX
    });
    backSway.add(new THREE4.Mesh(makeLongLayer(3e-3, 1, 1.5, 0), backHairMat));
    backSway.add(new THREE4.Mesh(makeLongLayer(-3e-3, 0.92, 1.2, 1.2), backHairMat));
    if (isWave) {
      const curlSpecs = [
        // 4 outer/shoulder-framing romantic S-wave curls visible right from front & 3/4 view!
        { az: 0.44, len: 0.84, ampX: 0.024, ampZ: 0.022, cycles: 2.6, phase: 0, w: 0.026, front: true },
        { az: -0.44, len: 0.84, ampX: 0.024, ampZ: 0.022, cycles: 2.6, phase: 0.8, w: 0.026, front: true },
        { az: 0.58, len: 0.96, ampX: 0.028, ampZ: 0.024, cycles: 2.8, phase: 1.5, w: 0.028, front: false },
        { az: -0.58, len: 0.96, ampX: 0.028, ampZ: 0.024, cycles: 2.8, phase: 2.3, w: 0.028, front: false },
        // 6 cascading staggered S-curl waves across the back & sides
        { az: 0.72, len: 1.02, ampX: 0.026, ampZ: 0.026, cycles: 3, phase: 0.4, w: 0.029, front: false },
        { az: -0.72, len: 1.02, ampX: 0.026, ampZ: 0.026, cycles: 3, phase: 1.9, w: 0.029, front: false },
        { az: 0.86, len: 1.06, ampX: 0.024, ampZ: 0.028, cycles: 3.1, phase: 1.1, w: 0.03, front: false },
        { az: -0.86, len: 1.06, ampX: 0.024, ampZ: 0.028, cycles: 3.1, phase: 2.7, w: 0.03, front: false },
        { az: 0.96, len: 1.08, ampX: 0.022, ampZ: 0.028, cycles: 3.2, phase: 0.2, w: 0.03, front: false },
        { az: -0.96, len: 1.08, ampX: 0.022, ampZ: 0.028, cycles: 3.2, phase: 1.7, w: 0.03, front: false }
      ];
      const backSweepMax = hasBackCape ? isChibi ? 0.095 : 0.145 : hasBackHood ? 0.11 : isChibi ? 0.06 : 0.092;
      for (const cs of curlSpecs) {
        const a = cs.az * Math.PI;
        const sideSign = cs.az >= 0 ? 1 : -1;
        const drop = maxDrop * cs.len;
        const pts = [];
        const steps = 9;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const env = Math.pow(Math.max(0, t - 0.12) / 0.88, 0.85);
          const y = THREE4.MathUtils.lerp(ry * 0.28, -0.065 - drop, t);
          const rScale = 1.04 * volS + env * (0.28 * spread);
          const baseX = Math.sin(a) * rx * rScale + (cs.front ? sideSign * env * 0.048 : sideSign * env * 0.056 * Math.abs(Math.sin(a)));
          const baseZ = Math.cos(a) * rz * rScale - (cs.front ? env * 0.012 : env * backSweepMax * Math.max(0.25, -Math.cos(a)));
          const waveX = Math.sin(t * Math.PI * 2 * cs.cycles + cs.phase) * cs.ampX * env * spread * (isChibi ? 0.72 : 1);
          const waveZ = Math.cos(t * Math.PI * 2 * cs.cycles + cs.phase) * cs.ampZ * env * spread * (isChibi ? 0.72 : 1);
          pts.push(new THREE4.Vector3(baseX + waveX, y, baseZ + waveZ));
        }
        addStrand(backSway, {
          points: pts,
          width: cs.w * vol,
          thickness: 0.015 * vol,
          segments: 24,
          rootTaper: 0.25,
          tipTaper: 0.75,
          outwardRef: new THREE4.Vector3(0, -0.1, 0.04)
        });
      }
    }
    if (params.hairStyle === "halfup") {
      const halfPivot = new THREE4.Group();
      halfPivot.name = "HalfUpPivot";
      halfPivot.position.set(0, ry * 0.46, -rz * 0.96 * volS);
      group.add(halfPivot);
      const hS = isChibi ? 1 : 0.72;
      const hRingR = 0.0175 * hS * volS;
      const hTieY = 6e-3 * hS * volS;
      const hTieZ = -8e-3 * hS * volS;
      const hCore = new THREE4.Mesh(new THREE4.SphereGeometry(hRingR * 0.94, 12, 10), solidHairMat);
      hCore.scale.set(0.95, 0.95, 1.3);
      hCore.position.set(0, hTieY, hTieZ);
      halfPivot.add(hCore);
      if (params.hairTieStyle !== "none") {
        const tie = createHairTieMesh(params.hairTieStyle, hRingR, tieMat, "back");
        tie.position.set(0, hTieY, hTieZ);
        tie.lookAt(0, hTieY + 0.16, hTieZ - 0.98);
        halfPivot.add(tie);
      }
      const halfDrop = (isChibi ? 0.2 : 0.31) * backLen;
      const hoodZExtra = hasBackHood ? -0.06 : hasBackCape ? -0.04 : 0;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        const sx = Math.cos(a) * 0.028 * spread * volS;
        const sz = Math.sin(a) * 0.018 * spread * volS;
        addStrand(halfPivot, {
          points: [
            new THREE4.Vector3(0, 2e-3, 0.01),
            new THREE4.Vector3(Math.cos(a) * hRingR * 0.5, hTieY + Math.sin(a) * hRingR * 0.4, hTieZ),
            new THREE4.Vector3(sx * 0.7, hTieY, hTieZ - 0.032 + hoodZExtra * 0.5 + sz * 0.35),
            new THREE4.Vector3(sx * 0.95, -halfDrop * 0.5, hTieZ - 0.056 + hoodZExtra + sz * 0.5),
            new THREE4.Vector3(sx * 0.55, -halfDrop, hTieZ - 0.044 + hoodZExtra * 0.85 + sz * 0.4)
          ],
          width: 0.026 * (isChibi ? 1 : 0.86) * vol,
          thickness: 0.013 * (isChibi ? 1 : 0.86) * vol,
          segments: 14,
          rootTaper: 0.34,
          tipTaper: 0.9,
          outwardRef: new THREE4.Vector3(0, -0.1, 0.08)
        });
      }
      swayGroups.push({ object: halfPivot, phase: 0.3, amplitude: 0.06, axis: "x" });
    }
    swayGroups.push({ object: backSway, phase: 0.4, amplitude: 0.035, axis: "x" });
  } else if (params.hairStyle === "ponytail") {
    const ponyPivot = new THREE4.Group();
    ponyPivot.name = "PonytailPivot";
    ponyPivot.position.set(0, ry * 0.44, -rz * 0.92 * volS);
    group.add(ponyPivot);
    const ponyTieS = isChibi ? 1 : 0.72;
    const ponyRingR = 0.0195 * ponyTieS * volS;
    const tieY = 6e-3 * ponyTieS * volS;
    const tieZ = -8e-3 * ponyTieS * volS;
    const knotCore = new THREE4.Mesh(new THREE4.SphereGeometry(ponyRingR * 0.96, 14, 12), solidHairMat);
    knotCore.scale.set(0.95, 0.95, 1.35);
    knotCore.position.set(0, tieY, tieZ);
    ponyPivot.add(knotCore);
    if (params.hairTieStyle !== "none") {
      const tie = createHairTieMesh(params.hairTieStyle, ponyRingR, tieMat, "back");
      tie.position.set(0, tieY, tieZ);
      tie.lookAt(0, tieY + 0.18, tieZ - 0.98);
      ponyPivot.add(tie);
    }
    const tailLen = (isChibi ? 0.28 : 0.44) * backLen;
    const hoodZExtra = hasBackHood ? isChibi ? -0.055 : -0.088 : hasBackCape ? -0.04 : 0;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      const sx = Math.cos(a) * 0.034 * spread * volS;
      const sz = Math.sin(a) * 0.024 * spread * volS;
      const lenVar = tailLen * (0.88 + i % 3 * 0.08);
      addStrand(ponyPivot, {
        points: [
          new THREE4.Vector3(0, 2e-3, 0.012),
          new THREE4.Vector3(Math.cos(a) * ponyRingR * 0.55, tieY + Math.sin(a) * ponyRingR * 0.45, tieZ),
          new THREE4.Vector3(sx * 0.62, tieY + 4e-3, tieZ - 0.034 + hoodZExtra * 0.55 + sz * 0.36),
          new THREE4.Vector3(sx * 0.86, -lenVar * 0.46, tieZ - 0.068 + hoodZExtra + sz * 0.6),
          new THREE4.Vector3(sx * 0.48, -lenVar, tieZ - 0.054 + hoodZExtra * 0.95 + sz * 0.45)
        ],
        width: 0.029 * (isChibi ? 1 : 0.88) * vol,
        thickness: 0.015 * (isChibi ? 1 : 0.88) * vol,
        segments: 16,
        rootTaper: 0.34,
        tipTaper: 0.9,
        outwardRef: new THREE4.Vector3(0, -0.1, 0.08)
      });
    }
    swayGroups.push({ object: ponyPivot, phase: 0.2, amplitude: 0.075, axis: "x" });
    swayGroups.push({ object: ponyPivot, phase: 1.4, amplitude: 0.048, axis: "z" });
  } else if (params.hairStyle === "twintails") {
    const tailLen = (isChibi ? 0.3 : 0.45) * backLen;
    for (const side of [-1, 1]) {
      const twinS = isChibi ? 1 : 0.72;
      const twinPivot = new THREE4.Group();
      twinPivot.name = side < 0 ? "RightTwintailPivot" : "LeftTwintailPivot";
      twinPivot.position.set(side * (rx * 0.9) * volS, ry * 0.44, -rz * 0.28 * volS);
      group.add(twinPivot);
      const tieX = side * 0.015 * twinS * volS;
      const tieY = 9e-3 * twinS * volS;
      const tieZ = -4e-3 * volS;
      const tieR = 0.0185 * twinS * volS;
      const twinKnot = new THREE4.Mesh(new THREE4.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
      twinKnot.scale.set(1.25, 0.92, 0.92);
      twinKnot.position.set(tieX, tieY, tieZ);
      twinPivot.add(twinKnot);
      if (params.hairTieStyle !== "none") {
        const tailAxis = new THREE4.Vector3(side * 0.9, 0.34, -0.22).normalize();
        const tiePos = new THREE4.Vector3(tieX, tieY, tieZ);
        const tie = params.hairTieStyle === "ribbon" ? new THREE4.Mesh(new THREE4.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat) : createHairTieMesh(params.hairTieStyle, tieR, tieMat, "top");
        tie.position.copy(tiePos);
        tie.lookAt(tiePos.clone().add(tailAxis));
        twinPivot.add(tie);
        if (params.hairTieStyle === "ribbon") {
          const worldUp = new THREE4.Vector3(0, 1, 0);
          const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
          const zBow = tailAxis.clone().lerp(radTop, 0.25).normalize();
          const xBow = new THREE4.Vector3().crossVectors(radTop, zBow).normalize();
          const yBow = new THREE4.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.023 * twinS * volS, tieMat);
          bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
          bow.quaternion.setFromRotationMatrix(new THREE4.Matrix4().makeBasis(xBow, yBow, zBow));
          twinPivot.add(bow);
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        const fx = side * (0.056 * (isChibi ? 1 : 0.88) + 0.022 * spread) + Math.cos(a) * 0.02 * spread;
        const fz = -0.018 + Math.sin(a) * 0.02 * spread;
        const lenVar = tailLen * (0.88 + i % 3 * 0.08);
        addStrand(twinPivot, {
          points: [
            new THREE4.Vector3(-side * 9e-3, 2e-3, 4e-3),
            // Gather tightly THROUGH the exact center of the hair tie before flaring out into the twintail!
            new THREE4.Vector3(tieX, tieY + Math.cos(a) * 35e-4 * twinS, tieZ + Math.sin(a) * 35e-4 * twinS),
            new THREE4.Vector3(tieX + side * 0.022 * twinS, tieY + 5e-3 * twinS + Math.cos(a) * 7e-3, tieZ - 5e-3 + Math.sin(a) * 8e-3),
            new THREE4.Vector3(fx, -lenVar * 0.44, fz),
            new THREE4.Vector3(fx * 0.85, -lenVar, fz - 0.014)
          ],
          width: 0.028 * (isChibi ? 1 : 0.86) * vol,
          thickness: 0.015 * (isChibi ? 1 : 0.86) * vol,
          segments: 16,
          rootTaper: 0.36,
          tipTaper: 0.88,
          outwardRef: new THREE4.Vector3(-side * 0.1, -0.1, 0.05)
        });
      }
      swayGroups.push({ object: twinPivot, phase: side < 0 ? 0 : 0.7, amplitude: 0.06, axis: "z" });
    }
  } else if (params.hairStyle === "sidepony") {
    const napeGeo = createFeatheredHairCurtain({
      uCount: 34,
      vCount: 14,
      azStart: Math.PI * 0.45,
      azEnd: Math.PI * 1.55,
      topPolar: 0.18,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => -0.055 - (1 - Math.abs(u * 2 - 1)) * 0.035,
      radOffsetFn: (_u, v) => 2e-3 - Math.pow(v, 2) * 0.01,
      uvRepeatX: 1.2
    });
    backSway.add(new THREE4.Mesh(napeGeo, solidHairMat));
    const side = 1;
    const sS = isChibi ? 1 : 0.74;
    const sidePivot = new THREE4.Group();
    sidePivot.name = "SidePonyPivot";
    sidePivot.position.set(side * rx * 0.88 * volS, ry * 0.24, -rz * 0.48 * volS);
    group.add(sidePivot);
    const tiePos = new THREE4.Vector3(side * 0.016 * sS * volS, 4e-3 * sS * volS, -4e-3 * volS);
    const tailAxis = new THREE4.Vector3(side * 0.78, 0.12, -0.6).normalize();
    const tieR = 0.019 * sS * volS;
    const knotCore = new THREE4.Mesh(new THREE4.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
    knotCore.scale.set(1.2, 0.95, 1.1);
    knotCore.position.copy(tiePos);
    sidePivot.add(knotCore);
    if (params.hairTieStyle !== "none") {
      const tie = params.hairTieStyle === "ribbon" ? new THREE4.Mesh(new THREE4.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat) : createHairTieMesh(params.hairTieStyle, tieR, tieMat, "top");
      tie.position.copy(tiePos);
      tie.lookAt(tiePos.clone().add(tailAxis));
      sidePivot.add(tie);
      if (params.hairTieStyle === "ribbon") {
        const worldUp = new THREE4.Vector3(0, 1, 0);
        const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
        const zBow = tailAxis.clone().lerp(radTop, 0.28).normalize();
        const xBow = new THREE4.Vector3().crossVectors(radTop, zBow).normalize();
        const yBow = new THREE4.Vector3().crossVectors(zBow, xBow).normalize();
        if (yBow.y < 0) {
          xBow.negate();
          yBow.negate();
        }
        const bow = createFoldedRibbonBow(0.023 * sS * volS, tieMat);
        bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
        bow.quaternion.setFromRotationMatrix(new THREE4.Matrix4().makeBasis(xBow, yBow, zBow));
        sidePivot.add(bow);
      }
    }
    const tailLen = (isChibi ? 0.27 : 0.42) * backLen;
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      const fx = side * (0.068 + 0.018 * spread) + Math.cos(a) * 0.022 * spread;
      const fz = 0.022 + Math.sin(a) * 0.022 * spread;
      const lenVar = tailLen * (0.88 + i % 3 * 0.08);
      addStrand(sidePivot, {
        points: [
          new THREE4.Vector3(-side * 0.01, 2e-3, 6e-3),
          new THREE4.Vector3(tiePos.x, tiePos.y + Math.cos(a) * 4e-3, tiePos.z + Math.sin(a) * 4e-3),
          new THREE4.Vector3(side * 0.048, -0.015, -0.016 + Math.sin(a) * 0.01),
          new THREE4.Vector3(fx, -lenVar * 0.45, fz * 0.45),
          new THREE4.Vector3(fx * 0.88, -lenVar, fz)
        ],
        width: 0.03 * (isChibi ? 1 : 0.88) * vol,
        thickness: 0.016 * (isChibi ? 1 : 0.88) * vol,
        segments: 18,
        rootTaper: 0.34,
        tipTaper: 0.88,
        outwardRef: new THREE4.Vector3(-side * 0.1, -0.1, 0.08)
      });
    }
    swayGroups.push({ object: sidePivot, phase: 0.4, amplitude: 0.065, axis: "z" });
  } else if (params.hairStyle === "twinbraids") {
    const napeGeo = createFeatheredHairCurtain({
      uCount: 34,
      vCount: 14,
      azStart: Math.PI * 0.46,
      azEnd: Math.PI * 1.54,
      topPolar: 0.18,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => -0.055 - (1 - Math.abs(u * 2 - 1)) * 0.03,
      radOffsetFn: (_u, v) => 2e-3 - Math.pow(v, 2) * 0.01,
      uvRepeatX: 1.2
    });
    backSway.add(new THREE4.Mesh(napeGeo, solidHairMat));
    const bS = isChibi ? 1 : 0.82;
    const braidLen = (isChibi ? 0.24 : 0.36) * backLen;
    const plaitCount = 11;
    for (const side of [-1, 1]) {
      const braidPivot = new THREE4.Group();
      braidPivot.name = side < 0 ? "RightBraidPivot" : "LeftBraidPivot";
      braidPivot.position.set(side * rx * 0.82 * volS, -0.025, -rz * 0.34 * volS);
      group.add(braidPivot);
      const braidCurve = new THREE4.CatmullRomCurve3([
        new THREE4.Vector3(0, 0.012, 0),
        new THREE4.Vector3(side * 0.032 * bS, -braidLen * 0.22, 0.022 * bS),
        new THREE4.Vector3(side * 0.056 * bS * spread, -braidLen * 0.56, 0.052 * bS),
        new THREE4.Vector3(side * 0.048 * bS * spread, -braidLen * 0.92, 0.062 * bS)
      ]);
      for (let k = 0; k < plaitCount; k++) {
        const t = k / (plaitCount - 1);
        const pt = braidCurve.getPoint(t);
        const tan = braidCurve.getTangent(t);
        const plaitR = THREE4.MathUtils.lerp(0.0195, 0.0125, t) * bS * volS;
        const alt = k % 2 === 0 ? 1 : -1;
        const puff = new THREE4.Mesh(new THREE4.SphereGeometry(plaitR, 12, 10), solidHairMat);
        puff.scale.set(1.18, 1.38, 0.82);
        puff.position.set(pt.x + alt * plaitR * 0.34, pt.y, pt.z + (k % 2 === 0 ? 2e-3 : -2e-3));
        puff.rotation.z = alt * 0.42 + side * 0.12;
        puff.rotation.x = Math.atan2(tan.z, -tan.y) * 0.45;
        braidPivot.add(puff);
      }
      const endPt = braidCurve.getPoint(1);
      if (params.hairTieStyle !== "none") {
        const endR = 0.0125 * bS * volS;
        const endTie = params.hairTieStyle === "ribbon" ? new THREE4.Mesh(new THREE4.TorusGeometry(endR, endR * 0.2, 10, 20), tieMat) : createHairTieMesh(params.hairTieStyle, endR, tieMat, "top");
        endTie.position.copy(endPt);
        endTie.rotation.x = Math.PI / 2;
        braidPivot.add(endTie);
        if (params.hairTieStyle === "ribbon") {
          const bow = createFoldedRibbonBow(0.017 * bS * volS, tieMat);
          bow.position.set(endPt.x, endPt.y, endPt.z + endR * 1.15);
          bow.rotation.y = side * 0.22;
          braidPivot.add(bow);
        }
      }
      for (let j = -1; j <= 1; j++) {
        addStrand(braidPivot, {
          points: [
            new THREE4.Vector3(endPt.x, endPt.y + 6e-3, endPt.z),
            new THREE4.Vector3(endPt.x + j * 8e-3 * bS, endPt.y - 0.034 * bS, endPt.z + 4e-3),
            new THREE4.Vector3(endPt.x + j * 0.012 * bS, endPt.y - 0.068 * bS, endPt.z + 2e-3)
          ],
          width: 0.015 * bS * vol,
          thickness: 8e-3 * bS * vol,
          segments: 8,
          rootTaper: 0.2,
          tipTaper: 1
        });
      }
      swayGroups.push({ object: braidPivot, phase: side < 0 ? 0.1 : 0.8, amplitude: 0.045, axis: "z" });
    }
  } else if (params.hairStyle === "drilltwins") {
    const dS = isChibi ? 1 : 0.72;
    const drillLen = (isChibi ? 0.25 : 0.38) * backLen;
    for (const side of [-1, 1]) {
      const drillPivot = new THREE4.Group();
      drillPivot.name = side < 0 ? "RightDrillPivot" : "LeftDrillPivot";
      drillPivot.position.set(side * (rx * 0.9) * volS, ry * 0.44, -rz * 0.26 * volS);
      group.add(drillPivot);
      const tiePos = new THREE4.Vector3(side * 0.015 * dS * volS, 8e-3 * dS * volS, -3e-3 * volS);
      const tailAxis = new THREE4.Vector3(side * 0.9, 0.3, -0.2).normalize();
      const tieR = 0.0185 * dS * volS;
      const dKnot = new THREE4.Mesh(new THREE4.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
      dKnot.scale.set(1.2, 0.92, 0.92);
      dKnot.position.copy(tiePos);
      drillPivot.add(dKnot);
      if (params.hairTieStyle !== "none") {
        const tie = params.hairTieStyle === "ribbon" ? new THREE4.Mesh(new THREE4.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat) : createHairTieMesh(params.hairTieStyle, tieR, tieMat, "top");
        tie.position.copy(tiePos);
        tie.lookAt(tiePos.clone().add(tailAxis));
        drillPivot.add(tie);
        if (params.hairTieStyle === "ribbon") {
          const worldUp = new THREE4.Vector3(0, 1, 0);
          const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
          const zBow = tailAxis.clone().lerp(radTop, 0.25).normalize();
          const xBow = new THREE4.Vector3().crossVectors(radTop, zBow).normalize();
          const yBow = new THREE4.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.023 * dS * volS, tieMat);
          bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
          bow.quaternion.setFromRotationMatrix(new THREE4.Matrix4().makeBasis(xBow, yBow, zBow));
          drillPivot.add(bow);
        }
      }
      for (let hIdx = 0; hIdx < 2; hIdx++) {
        const pts = [];
        const phase = hIdx * Math.PI;
        const turns = 4.2;
        const steps = 28;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const centerX = side * THREE4.MathUtils.lerp(0.015 * dS, 0.056 * (isChibi ? 1 : 0.88) * spread, Math.pow(t, 0.55));
          const centerY = THREE4.MathUtils.lerp(8e-3 * dS, -drillLen, t);
          const centerZ = THREE4.MathUtils.lerp(-3e-3, -0.014, t);
          const coilR = (0.01 + Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.024 * spread) * (isChibi ? 0.92 : 0.85) * volS;
          const ang = side * t * Math.PI * 2 * turns + phase;
          pts.push(new THREE4.Vector3(centerX + Math.cos(ang) * coilR, centerY, centerZ + Math.sin(ang) * coilR));
        }
        addStrand(drillPivot, {
          points: pts,
          width: 0.024 * (isChibi ? 1 : 0.86) * vol,
          thickness: 0.012 * (isChibi ? 1 : 0.86) * vol,
          segments: 44,
          rootTaper: 0.18,
          tipTaper: 0.92,
          outwardRef: new THREE4.Vector3(side * 0.05, -drillLen * 0.5, -0.01)
        });
      }
      swayGroups.push({ object: drillPivot, phase: side < 0 ? 0 : 0.7, amplitude: 0.055, axis: "z" });
    }
  } else if (params.hairStyle === "wolf") {
    const upperBobGeo = createFeatheredHairCurtain({
      uCount: 40,
      vCount: 16,
      azStart: Math.PI * 0.42,
      azEnd: Math.PI * 1.58,
      topPolar: 0.16,
      rx,
      ry,
      rz,
      vol: vol * 1.05,
      yEndFn: (u) => -0.068 - (1 - Math.abs(u * 2 - 1)) * 0.036,
      radOffsetFn: (_u, v) => 6e-3 + Math.sin(v * Math.PI) * 0.02 * spread - Math.pow(v, 2.2) * 0.01,
      uvRepeatX: 1.5
    });
    backSway.add(new THREE4.Mesh(upperBobGeo, backHairMat));
    const wolfTailGeo = createFeatheredHairCurtain({
      uCount: 38,
      vCount: 20,
      azStart: Math.PI * 0.58,
      azEnd: Math.PI * 1.42,
      topPolar: 0.24,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = Math.abs(u * 2 - 1);
        return -0.115 - (1 - Math.pow(s, 1.5) * 0.35) * (isChibi ? 0.095 : 0.135) * backLen;
      },
      radOffsetFn: (_u, v) => 2e-3 + Math.pow(Math.max(0, v - 0.55) / 0.45, 1.5) * 0.032 * spread,
      zOffsetFn: (u, _v, y) => {
        const belowNeck = THREE4.MathUtils.clamp((-0.075 - y) / 0.14, 0, 1);
        const bw = 1 - Math.abs(u * 2 - 1) * 0.4;
        return -belowNeck * bw * (hasBackHood ? 0.085 : 0.042);
      },
      uvRepeatX: 1.4
    });
    backSway.add(new THREE4.Mesh(wolfTailGeo, backHairMat));
    for (let i = 0; i < 10; i++) {
      const az = Math.PI * (0.48 + i / 9 * 1.04);
      const sA = Math.sin(az);
      const cA = Math.cos(az);
      const len = (isChibi ? 0.13 : 0.18) * backLen * (0.86 + i % 3 * 0.1);
      addStrand(backSway, {
        points: [
          new THREE4.Vector3(sA * rx * 0.96 * volS, 0.015, cA * rz * 0.98 * volS),
          new THREE4.Vector3(sA * (rx * 1.06 + 8e-3) * volS, -len * 0.52, cA * (rz * 1.08 + 0.01) * volS - 0.015),
          new THREE4.Vector3(sA * (rx * 1.24 + 0.022 * spread) * volS, -len, cA * (rz * 1.18 + 0.018) * volS - 0.036)
        ],
        width: 0.02 * vol,
        thickness: 0.01 * vol,
        segments: 10,
        tipTaper: 1.05
      });
    }
    swayGroups.push({ object: backSway, phase: 0.2, amplitude: 0.025, axis: "x" });
  } else if (params.hairStyle === "slickback") {
    const slickGeo = createFeatheredHairCurtain({
      uCount: 38,
      vCount: 16,
      azStart: Math.PI * 0.42,
      azEnd: Math.PI * 1.58,
      topPolar: 0.14,
      rx,
      ry,
      rz,
      vol,
      yEndFn: (u) => {
        const s = Math.abs(u * 2 - 1);
        return -0.044 - Math.pow(1 - s, 1.35) * 0.062 * backLen;
      },
      radOffsetFn: (_u, v) => 4e-3 + Math.sin(v * Math.PI) * 8e-3 - Math.pow(v, 2.2) * 0.015,
      uvRepeatX: 1.4
    });
    backSway.add(new THREE4.Mesh(slickGeo, solidHairMat));
    for (let i = -3; i <= 3; i++) {
      const xFrac = i / 3.5;
      addStrand(group, {
        points: [
          new THREE4.Vector3(xFrac * rx * 0.78 * volS, ry * 0.56 * volS, rz * 0.86 * volS * Math.cos(xFrac * 0.9)),
          new THREE4.Vector3(xFrac * rx * 0.88 * volS, ry * 1.05 * volS, rz * 0.1 * volS),
          new THREE4.Vector3(xFrac * rx * 0.86 * volS, ry * 0.68 * volS, -rz * 0.98 * volS),
          new THREE4.Vector3(xFrac * rx * 0.72 * volS, -0.035, -rz * 0.96 * volS)
        ],
        width: 0.019 * vol,
        thickness: 85e-4 * vol,
        segments: 14,
        rootTaper: 0.25,
        tipTaper: 0.9
      });
    }
  } else if (params.hairStyle === "spiky") {
    const makeMessyLayer = (radOff, dropExtra) => createFeatheredHairCurtain({
      uCount: 40,
      vCount: 18,
      azStart: Math.PI * 0.56,
      azEnd: Math.PI * 1.44,
      topPolar: 0.16,
      rx,
      ry,
      rz,
      vol: vol * 1.04,
      yEndFn: (u) => {
        const s = Math.abs(u * 2 - 1);
        const napeCurve = Math.pow(1 - s, 1.3);
        return -0.036 - dropExtra - napeCurve * 0.072 * backLen;
      },
      radOffsetFn: (_u, v) => radOff + Math.sin(v * Math.PI) * 0.016 * spread - Math.pow(v, 2) * 8e-3,
      uvRepeatX: 1.4
    });
    backSway.add(new THREE4.Mesh(makeMessyLayer(5e-3, 0), backHairMat));
    backSway.add(new THREE4.Mesh(makeMessyLayer(-6e-3, -0.01), solidHairMat));
    const tuftRings = [
      { count: 10, yRoot: ry * 0.88, yMid: ry * 0.68, yTip: ry * 0.36, rMid: 1.08, rTip: 1.24, w: 0.022 },
      { count: 12, yRoot: ry * 0.58, yMid: ry * 0.24, yTip: -4e-3, rMid: 1.06, rTip: 1.19, w: 0.02 },
      { count: 8, yRoot: ry * 0.15, yMid: -0.028, yTip: -0.074, rMid: 1.03, rTip: 1.12, w: 0.018 }
    ];
    for (let ringIdx = 0; ringIdx < tuftRings.length; ringIdx++) {
      const tr = tuftRings[ringIdx];
      for (let i = 0; i < tr.count; i++) {
        const az = (i + ringIdx * 0.37) / tr.count * Math.PI * 2;
        const sinA = Math.sin(az);
        const cosA = Math.cos(az);
        if (cosA > 0.52 && ringIdx > 0) continue;
        if (ringIdx === 1 && Math.abs(cosA) < 0.32) continue;
        if (ringIdx === 2 && cosA > -0.62) continue;
        const jitter = Math.sin(i * 3.1 + ringIdx * 2.3);
        const flickAz = az + jitter * 0.14;
        const sM = Math.sin(az);
        const cM = Math.cos(az);
        const sT = Math.sin(flickAz);
        const cT = Math.cos(flickAz);
        const sp = 0.88 + spread * 0.16;
        addStrand(group, {
          points: [
            new THREE4.Vector3(sM * rx * 0.58 * volS, tr.yRoot * volS, cM * rz * 0.58 * volS - 4e-3),
            new THREE4.Vector3(sM * rx * tr.rMid * volS, tr.yMid + jitter * 8e-3, cM * rz * tr.rMid * volS - 6e-3),
            new THREE4.Vector3(
              sT * rx * tr.rTip * volS * sp,
              tr.yTip + jitter * 0.014,
              cT * rz * tr.rTip * volS * sp - 8e-3
            )
          ],
          width: tr.w * vol,
          thickness: 9e-3 * vol,
          segments: 10,
          tipTaper: 1.08
        });
      }
    }
  } else if (params.hairStyle === "odango") {
    const clearCrownAcc = params.headAccessory === "catEars" || params.headAccessory === "headphones";
    const bunS = isChibi ? 1 : 0.66;
    const bunR = 0.04 * bunS * volS;
    for (const side of [-1, 1]) {
      const dirX = side * (clearCrownAcc ? 0.78 : 0.72);
      const dirY = clearCrownAcc ? 0.6 : 0.68;
      const dirZ = clearCrownAcc ? -0.34 : -0.16;
      const dirLen = Math.hypot(dirX, dirY, dirZ);
      const nx = dirX / dirLen;
      const ny = dirY / dirLen;
      const nz = dirZ / dirLen;
      const surfX = nx * rx * 1.05 * volS;
      const surfY = ny * ry * 1.04 * volS + 2e-3;
      const surfZ = nz * rz * 1.08 * volS - 3e-3;
      const bunGroup = new THREE4.Group();
      bunGroup.position.set(
        surfX + nx * bunR * 0.74,
        surfY + ny * bunR * 0.74,
        surfZ + nz * bunR * 0.74
      );
      group.add(bunGroup);
      const bun = new THREE4.Mesh(new THREE4.SphereGeometry(bunR, 24, 20), solidHairMat);
      bun.scale.set(1.04, 0.96, 1);
      bunGroup.add(bun);
      if (params.hairTieStyle !== "none") {
        const bunAxis = new THREE4.Vector3(nx, ny, nz).normalize();
        const ringR = bunR * 0.76;
        const ring = params.hairTieStyle === "ribbon" ? new THREE4.Mesh(new THREE4.TorusGeometry(ringR, ringR * 0.14, 10, 24), tieMat) : createHairTieMesh(params.hairTieStyle, ringR, tieMat, "top");
        const ringPos = new THREE4.Vector3(-nx * bunR * 0.54, -ny * bunR * 0.54, -nz * bunR * 0.54);
        ring.position.copy(ringPos);
        ring.lookAt(ringPos.clone().add(bunAxis));
        bunGroup.add(ring);
        if (params.hairTieStyle === "ribbon") {
          const worldFront = new THREE4.Vector3(0, 0, 1);
          const radFront = worldFront.clone().addScaledVector(bunAxis, -worldFront.dot(bunAxis)).normalize();
          const zBow = radFront.clone().lerp(bunAxis, 0.18).normalize();
          const xBow = new THREE4.Vector3().crossVectors(bunAxis, zBow).normalize();
          const yBow = new THREE4.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.022 * bunS * volS, tieMat);
          bow.position.copy(ringPos).addScaledVector(radFront, ringR + 8e-3 * bunS).addScaledVector(bunAxis, 3e-3 * bunS);
          bow.quaternion.setFromRotationMatrix(new THREE4.Matrix4().makeBasis(xBow, yBow, zBow));
          bunGroup.add(bow);
        }
      }
      addStrand(bunGroup, {
        points: [
          new THREE4.Vector3(-nx * bunR * 0.4, -ny * bunR * 0.4, -4e-3),
          new THREE4.Vector3(side * bunR * 0.36, -bunR * 1.65, -0.01),
          new THREE4.Vector3(side * bunR * 0.3, -bunR * 3.1 * backLen, -5e-3)
        ],
        width: 0.019 * (isChibi ? 1 : 0.82) * vol,
        thickness: 9e-3 * (isChibi ? 1 : 0.82) * vol,
        tipTaper: 0.9
      });
    }
  }
  if (params.ahoge) {
    const ahogePivot = new THREE4.Group();
    ahogePivot.name = "AhogePivot";
    ahogePivot.position.set(6e-3, crownY - 0.012, 4e-3);
    group.add(ahogePivot);
    addStrand(ahogePivot, {
      points: [
        new THREE4.Vector3(0, -8e-3, 0),
        new THREE4.Vector3(0.014, 0.044 * vol, 8e-3),
        new THREE4.Vector3(0.046, 0.06 * vol, 0.014),
        new THREE4.Vector3(0.062, 0.028 * vol, 0.016)
      ],
      width: 0.013 * vol,
      thickness: 7e-3 * vol,
      segments: 12,
      tipTaper: 1.08,
      outwardRef: new THREE4.Vector3(0, -0.1, 0)
    });
    swayGroups.push({ object: ahogePivot, phase: 0, amplitude: 0.14, axis: "z" });
  }
  return { group, swayGroups };
}

// tools/chara-port/src/engine/characterBuilder.ts
function createOrganicTorsoGeometry(rings, radialSegments = 40, chestSize = 0.35, fabricOffset = 0, capBottom = false) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const vCoord = r / (rings.length - 1);
    for (let s = 0; s <= radialSegments; s++) {
      const uCoord = s / radialSegments;
      const theta = uCoord * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      let x = sinT * (ring.rx + fabricOffset);
      let zBase = cosT >= 0 ? cosT * (ring.zFront + fabricOffset) : cosT * (ring.zBack + fabricOffset);
      const superFactor = 1 + 0.04 * Math.pow(Math.sin(2 * theta), 2);
      x *= superFactor;
      if (ring.bustBoost && cosT > 0.05) {
        const leftPeak = Math.exp(-Math.pow((sinT - 0.43) / 0.24, 2));
        const rightPeak = Math.exp(-Math.pow((sinT + 0.43) / 0.24, 2));
        const centerBridge = Math.exp(-Math.pow(sinT / 0.22, 2)) * (fabricOffset > 8e-3 ? 0.18 : 0.04);
        const frontFalloff = Math.pow(cosT, 0.78);
        const mound = (leftPeak + rightPeak + centerBridge) * frontFalloff;
        zBase += mound * ring.bustBoost * chestSize * 0.064;
      }
      if (ring.buttBoost && cosT < -0.1) {
        const backMask = Math.pow(-cosT, 0.85);
        const leftGlute = Math.exp(-Math.pow((sinT - 0.42) / 0.42, 2));
        const rightGlute = Math.exp(-Math.pow((sinT + 0.42) / 0.42, 2));
        zBase -= (leftGlute + rightGlute) * backMask * ring.buttBoost * 0.018;
      }
      if (cosT < -0.75 && ring.y > 0.05 && ring.y < 0.36) {
        const spineDip = Math.exp(-Math.pow(sinT / 0.16, 2)) * (-cosT - 0.75) * 4;
        zBase += spineDip * 45e-4 * (fabricOffset > 8e-3 ? 0.35 : 1);
      }
      positions.push(x, ring.y, zBase);
      uvs.push(uCoord, vCoord);
    }
  }
  const stride = radialSegments + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }
  if (capBottom && rings.length > 0) {
    const centerIdx = positions.length / 3;
    positions.push(0, rings[0].y, 0);
    uvs.push(0.5, 0);
    for (let s = 0; s < radialSegments; s++) {
      indices.push(centerIdx, s + 1, s);
    }
  }
  const geo = new THREE5.BufferGeometry();
  geo.setAttribute("position", new THREE5.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE5.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function createSculptedLimb(length, rings, material, outlineMat, radialSegments = 22) {
  const group = new THREE5.Group();
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const y = -ring.t * length;
    const ox = ring.ox ?? 0;
    const oz = ring.oz ?? 0;
    const vCoord = 1 - ring.t;
    for (let s = 0; s <= radialSegments; s++) {
      const uCoord = s / radialSegments;
      const theta = uCoord * Math.PI * 2;
      positions.push(ox + Math.sin(theta) * ring.rx, y, oz + Math.cos(theta) * ring.rz);
      uvs.push(uCoord, vCoord);
    }
  }
  const stride = radialSegments + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const geo = new THREE5.BufferGeometry();
  geo.setAttribute("position", new THREE5.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE5.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE5.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (outlineMat) {
    const outGeo = geo.clone();
    const oPos = outGeo.attributes.position;
    const oNorm = outGeo.attributes.normal;
    for (let i = 0; i < oPos.count; i++) {
      const yFrac = Math.min(1, Math.max(0, -oPos.getY(i) / Math.max(1e-3, length)));
      const fade = yFrac < 0.18 ? yFrac / 0.18 : 1;
      const th = 14e-4 * fade;
      oPos.setXYZ(
        i,
        oPos.getX(i) + oNorm.getX(i) * th,
        oPos.getY(i) + oNorm.getY(i) * (th * 0.45),
        oPos.getZ(i) + oNorm.getZ(i) * th
      );
    }
    group.add(new THREE5.Mesh(outGeo, outlineMat));
  }
  const first = rings[0];
  const last = rings[rings.length - 1];
  const topCap = new THREE5.Mesh(new THREE5.SphereGeometry(first.rx * 0.96, 16, 12), material);
  topCap.scale.set(1, 0.62, first.rz / Math.max(1e-3, first.rx));
  topCap.position.set(first.ox ?? 0, -first.rx * 0.12, first.oz ?? 0);
  topCap.castShadow = true;
  group.add(topCap);
  const botCap = new THREE5.Mesh(new THREE5.SphereGeometry(last.rx * 0.96, 14, 10), material);
  botCap.scale.set(1, 0.78, last.rz / Math.max(1e-3, last.rx));
  botCap.position.set(last.ox ?? 0, -length, last.oz ?? 0);
  botCap.castShadow = true;
  group.add(botCap);
  return group;
}
function createSculptedHand(side, scale, isChibi, skinMat, outlineMat) {
  const hand = new THREE5.Group();
  hand.name = side > 0 ? "LeftHand" : "RightHand";
  const s = scale * (isChibi ? 0.92 : 1);
  const addOutlined = (mesh, parent = hand, outlineThick = 16e-4) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (outlineMat) {
      const oGeo = mesh.geometry.clone();
      const oPos = oGeo.attributes.position;
      const oNorm = oGeo.attributes.normal;
      if (oPos && oNorm) {
        for (let i = 0; i < oPos.count; i++) {
          oPos.setXYZ(
            i,
            oPos.getX(i) + oNorm.getX(i) * outlineThick,
            oPos.getY(i) + oNorm.getY(i) * outlineThick,
            oPos.getZ(i) + oNorm.getZ(i) * outlineThick
          );
        }
      }
      const oMesh = new THREE5.Mesh(oGeo, outlineMat);
      oMesh.position.copy(mesh.position);
      oMesh.rotation.copy(mesh.rotation);
      oMesh.scale.copy(mesh.scale);
      parent.add(oMesh);
    }
  };
  const palmLen = (isChibi ? 0.034 : 0.05) * s;
  const palmRings = isChibi ? [
    { t: -0.14, rx: 0.0155 * s, rz: 0.0175 * s },
    { t: 0.15, rx: 0.0145 * s, rz: 0.0205 * s, oz: 1e-3 * s },
    { t: 0.58, rx: 0.0135 * s, rz: 0.0235 * s, ox: -side * 1e-3 * s, oz: 15e-4 * s },
    { t: 1, rx: 0.0115 * s, rz: 0.0215 * s, ox: -side * 25e-4 * s, oz: 1e-3 * s }
  ] : [
    { t: -0.12, rx: 0.0155 * s, rz: 0.019 * s },
    { t: 0.18, rx: 0.014 * s, rz: 0.024 * s, oz: 1e-3 * s },
    { t: 0.62, rx: 0.0125 * s, rz: 0.0275 * s, ox: -side * 1e-3 * s, oz: 15e-4 * s },
    { t: 1, rx: 0.0105 * s, rz: 0.0255 * s, ox: -side * 3e-3 * s, oz: 1e-3 * s }
  ];
  hand.add(createSculptedLimb(palmLen, palmRings, skinMat, outlineMat, 18));
  if (isChibi) {
    const chibiFingers = [
      { z: 0.0145, len: 0.02, r: 62e-4, curl: 0.18 },
      { z: 52e-4, len: 0.023, r: 64e-4, curl: 0.2 },
      { z: -44e-4, len: 0.021, r: 62e-4, curl: 0.22 },
      { z: -0.0132, len: 0.0165, r: 55e-4, curl: 0.25 }
    ];
    for (const f of chibiFingers) {
      const fGroup = new THREE5.Group();
      fGroup.position.set(-side * 25e-4 * s, -palmLen + 3e-3 * s, f.z * s);
      fGroup.rotation.z = -side * f.curl;
      hand.add(fGroup);
      const fMesh = new THREE5.Mesh(
        new THREE5.CapsuleGeometry(f.r * s, f.len * s, 5, 10),
        skinMat
      );
      fMesh.scale.set(0.92, 1, 1.04);
      fMesh.position.set(0, -f.len * 0.45 * s, 0);
      addOutlined(fMesh, fGroup, 13e-4);
    }
    const thumbPivot = new THREE5.Group();
    thumbPivot.position.set(-side * 5e-3 * s, -palmLen * 0.42, 0.0185 * s);
    thumbPivot.rotation.x = 0.46;
    thumbPivot.rotation.z = -side * 0.28;
    hand.add(thumbPivot);
    const thumbPad = new THREE5.Mesh(new THREE5.SphereGeometry(82e-4 * s, 10, 8), skinMat);
    addOutlined(thumbPad, thumbPivot, 12e-4);
    const thumbMesh = new THREE5.Mesh(new THREE5.CapsuleGeometry(58e-4 * s, 0.015 * s, 5, 10), skinMat);
    thumbMesh.position.set(0, -0.01 * s, 2e-3 * s);
    addOutlined(thumbMesh, thumbPivot, 12e-4);
    return hand;
  }
  const fingerSpecs = [
    { z: 0.0175, len1: 0.022, len2: 0.017, r: 54e-4, curl1: 0.14, curl2: 0.24 },
    // index
    { z: 6e-3, len1: 0.025, len2: 0.019, r: 56e-4, curl1: 0.16, curl2: 0.26 },
    // middle
    { z: -56e-4, len1: 0.023, len2: 0.017, r: 53e-4, curl1: 0.19, curl2: 0.28 },
    // ring
    { z: -0.0165, len1: 0.017, len2: 0.013, r: 46e-4, curl1: 0.22, curl2: 0.3 }
    // pinky
  ];
  for (const f of fingerSpecs) {
    const basePivot = new THREE5.Group();
    basePivot.position.set(-side * 25e-4 * s, -palmLen + 3e-3 * s, f.z * s);
    basePivot.rotation.z = -side * f.curl1;
    hand.add(basePivot);
    const seg1 = new THREE5.Mesh(new THREE5.CapsuleGeometry(f.r * s, f.len1 * s, 5, 8), skinMat);
    seg1.position.set(0, -f.len1 * 0.48 * s, 0);
    addOutlined(seg1, basePivot, 12e-4);
    const midPivot = new THREE5.Group();
    midPivot.position.set(0, -f.len1 * 0.96 * s, 0);
    midPivot.rotation.z = -side * f.curl2;
    basePivot.add(midPivot);
    const seg2 = new THREE5.Mesh(new THREE5.CapsuleGeometry(f.r * 0.84 * s, f.len2 * s, 5, 8), skinMat);
    seg2.position.set(0, -f.len2 * 0.48 * s, 0);
    addOutlined(seg2, midPivot, 11e-4);
  }
  const thumbBase = new THREE5.Group();
  thumbBase.position.set(-side * 55e-4 * s, -palmLen * 0.36, 0.02 * s);
  thumbBase.rotation.x = 0.5;
  thumbBase.rotation.z = -side * 0.24;
  hand.add(thumbBase);
  const thenar = new THREE5.Mesh(new THREE5.SphereGeometry(95e-4 * s, 12, 10), skinMat);
  thenar.scale.set(0.95, 1.25, 0.92);
  addOutlined(thenar, thumbBase, 12e-4);
  const thumbSeg1 = new THREE5.Mesh(new THREE5.CapsuleGeometry(62e-4 * s, 0.018 * s, 5, 10), skinMat);
  thumbSeg1.position.set(0, -0.011 * s, 2e-3 * s);
  addOutlined(thumbSeg1, thumbBase, 12e-4);
  const thumbTip = new THREE5.Group();
  thumbTip.position.set(0, -0.022 * s, 3e-3 * s);
  thumbTip.rotation.x = -0.22;
  thumbTip.rotation.z = -side * 0.26;
  thumbBase.add(thumbTip);
  const thumbSeg2 = new THREE5.Mesh(new THREE5.CapsuleGeometry(52e-4 * s, 0.013 * s, 5, 8), skinMat);
  thumbSeg2.position.set(0, -7e-3 * s, 0);
  addOutlined(thumbSeg2, thumbTip, 11e-4);
  return hand;
}
function createShoe(side, params, footHeight, ankleRadius, shoeMat, accentMat, soleMat, sockMat, skinMat, outlineMat) {
  const shoe = new THREE5.Group();
  shoe.name = side > 0 ? "LeftShoe" : "RightShoe";
  const isChibi = params.bodyType === "chibi";
  const fScale = isChibi ? 0.92 : 1;
  if (params.shoeStyle === "barefoot") {
    const ankleRings = [
      { t: -0.18, rx: ankleRadius * 1, rz: ankleRadius * 1.04 },
      { t: 0.25, rx: ankleRadius * 0.98, rz: ankleRadius * 1.06, oz: -2e-3 * fScale },
      { t: 0.68, rx: ankleRadius * 1.08, rz: ankleRadius * 1.24, oz: 8e-3 * fScale },
      { t: 1, rx: ankleRadius * 1.02, rz: ankleRadius * 1.15, oz: 0.01 * fScale }
    ];
    shoe.add(createSculptedLimb(footHeight * 0.88, ankleRings, skinMat, outlineMat, 18));
    const footGeo = new THREE5.SphereGeometry(0.032 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    footGeo.scale(0.86, 0.92, 1.72);
    const footMesh = new THREE5.Mesh(footGeo, skinMat);
    footMesh.position.set(0, -footHeight + 4e-3 * fScale, 0.036 * fScale);
    footMesh.castShadow = true;
    shoe.add(footMesh);
    const solePlateShape = new THREE5.Shape();
    solePlateShape.moveTo(-0.022 * fScale, -0.024 * fScale);
    solePlateShape.lineTo(0.022 * fScale, -0.024 * fScale);
    solePlateShape.lineTo(0.027 * fScale, 0.078 * fScale);
    solePlateShape.quadraticCurveTo(0, 0.095 * fScale, -0.027 * fScale, 0.078 * fScale);
    solePlateShape.closePath();
    const solePlateGeo = new THREE5.ExtrudeGeometry(solePlateShape, { depth: 6e-3 * fScale, bevelEnabled: false });
    solePlateGeo.rotateX(Math.PI / 2);
    const solePlate = new THREE5.Mesh(solePlateGeo, skinMat);
    solePlate.position.set(0, -footHeight + 6e-3 * fScale, 0);
    shoe.add(solePlate);
    const heel = new THREE5.Mesh(new THREE5.SphereGeometry(0.023 * fScale, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), skinMat);
    heel.scale.set(0.95, 1.05, 1.05);
    heel.position.set(0, -footHeight + 4e-3 * fScale, -6e-3 * fScale);
    heel.castShadow = true;
    shoe.add(heel);
    const instep = new THREE5.Mesh(new THREE5.CapsuleGeometry(0.019 * fScale, 0.038 * fScale, 6, 12), skinMat);
    instep.scale.set(1.12, 1, 0.85);
    instep.position.set(0, -footHeight * 0.56, 0.022 * fScale);
    instep.rotation.x = 0.82;
    shoe.add(instep);
    const toeSpecs = [
      { x: -0.017, z: 0.088, r: 78e-4 },
      // big toe
      { x: -7e-3, z: 0.09, r: 62e-4 },
      { x: 3e-3, z: 0.088, r: 58e-4 },
      { x: 0.012, z: 0.084, r: 54e-4 },
      { x: 0.02, z: 0.078, r: 48e-4 }
      // pinky toe
    ];
    for (const t of toeSpecs) {
      const toe = new THREE5.Mesh(new THREE5.SphereGeometry(t.r * fScale, 10, 8), skinMat);
      toe.scale.set(0.95, 0.82, 1.3);
      toe.position.set(side * t.x * fScale, -footHeight + t.r * 0.85 * fScale, t.z * fScale);
      shoe.add(toe);
    }
    return shoe;
  }
  const soleH = 0.018 * fScale;
  const soleY = -footHeight + soleH * 0.5;
  const darkSoleMat = createCharMaterial(params.shading, { color: "#1a1e28", roughness: 0.78 });
  const laceMat = createCharMaterial(params.shading, { color: "#f8fafc", roughness: 0.65 });
  const eyeletMat = createCharMaterial(params.shading, { color: "#d4af37", roughness: 0.3, metalness: 0.72 });
  const isFullPantsShoe = params.bottomStyle === "pants" || params.bottomStyle === "widePants" || params.bottomStyle === "cargoPants" || params.bottomStyle === "joggers";
  const addFittedSock = (height) => {
    if (isFullPantsShoe || params.bottomStyle === "kneeSocksSkirt") return;
    const topR = ankleRadius * (height > 0.08 ? 1.38 : 1.24) + 35e-4;
    const midR = ankleRadius * 1.16 + 35e-4;
    const botR = ankleRadius * 1.06 + 3e-3;
    const sockGeo = createOrganicTorsoGeometry(
      [
        { y: -8e-3 * fScale, rx: botR, zFront: botR, zBack: botR + 1e-3 },
        { y: height * 0.45, rx: midR, zFront: midR, zBack: midR + 35e-4 },
        { y: height, rx: topR, zFront: topR, zBack: topR + 55e-4 }
      ],
      22,
      0
    );
    const sockMesh = new THREE5.Mesh(sockGeo, sockMat);
    shoe.add(sockMesh);
    const cuffRim = new THREE5.Mesh(new THREE5.TorusGeometry(topR + 1e-3, 32e-4 * fScale, 8, 22), sockMat);
    cuffRim.rotation.x = Math.PI / 2;
    cuffRim.position.set(0, height, -22e-4);
    shoe.add(cuffRim);
  };
  if (params.shoeStyle === "sneakers") {
    addFittedSock(0.048 * fScale);
    const tread = new THREE5.Mesh(new THREE5.BoxGeometry(0.07 * fScale, 6e-3 * fScale, 0.158 * fScale), darkSoleMat);
    tread.position.set(0, -footHeight + 3e-3 * fScale, 0.036 * fScale);
    shoe.add(tread);
    const midsole = new THREE5.Mesh(new THREE5.BoxGeometry(0.072 * fScale, soleH, 0.156 * fScale), soleMat);
    midsole.position.set(0, soleY + 3e-3 * fScale, 0.036 * fScale);
    midsole.castShadow = true;
    midsole.receiveShadow = true;
    shoe.add(midsole);
    const toeBumper = new THREE5.Mesh(
      new THREE5.CylinderGeometry(0.036 * fScale, 0.036 * fScale, soleH + 3e-3 * fScale, 18),
      soleMat
    );
    toeBumper.position.set(0, soleY + 4e-3 * fScale, 0.106 * fScale);
    shoe.add(toeBumper);
    const heelSole = new THREE5.Mesh(
      new THREE5.CylinderGeometry(0.034 * fScale, 0.035 * fScale, soleH + 3e-3 * fScale, 16),
      soleMat
    );
    heelSole.position.set(0, soleY + 4e-3 * fScale, -0.034 * fScale);
    shoe.add(heelSole);
    const vamp = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.038 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    vamp.scale.set(0.92, 1.15, 1.92);
    vamp.position.set(0, -footHeight + soleH + 4e-3 * fScale, 0.038 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);
    const toeCap = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.033 * fScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      soleMat
    );
    toeCap.scale.set(0.96, 0.65, 1.15);
    toeCap.position.set(0, -footHeight + 0.022 * fScale, 0.098 * fScale);
    shoe.add(toeCap);
    const collar = new THREE5.Mesh(
      new THREE5.TorusGeometry(ankleRadius * 1.18, 0.011 * fScale, 10, 22),
      shoeMat
    );
    collar.rotation.x = Math.PI / 2 + 0.16;
    collar.scale.set(1, 1.24, 1);
    collar.position.set(0, -0.014 * fScale, 2e-3 * fScale);
    shoe.add(collar);
    const heelCounter = new THREE5.Mesh(
      new THREE5.CylinderGeometry(ankleRadius * 1.12, ankleRadius * 1.24, 0.044 * fScale, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9),
      accentMat
    );
    heelCounter.position.set(0, -footHeight + 0.04 * fScale, -6e-3 * fScale);
    shoe.add(heelCounter);
    const tongue = new THREE5.Mesh(new THREE5.BoxGeometry(0.032 * fScale, 0.042 * fScale, 0.01 * fScale), soleMat);
    tongue.position.set(0, -0.012 * fScale, 0.034 * fScale);
    tongue.rotation.x = -0.35;
    shoe.add(tongue);
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const ly = THREE5.MathUtils.lerp(-footHeight + 0.068 * fScale, -footHeight + 0.044 * fScale, t);
      const lz = THREE5.MathUtils.lerp(0.034 * fScale, 0.08 * fScale, t);
      const lace = new THREE5.Mesh(new THREE5.CapsuleGeometry(28e-4 * fScale, 0.024 * fScale, 4, 8), laceMat);
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, ly, lz);
      shoe.add(lace);
      for (const s of [-1, 1]) {
        const eyelet = new THREE5.Mesh(new THREE5.SphereGeometry(26e-4 * fScale, 6, 6), eyeletMat);
        eyelet.position.set(s * 0.015 * fScale, ly, lz);
        shoe.add(eyelet);
      }
    }
    for (const s of [-1, 1]) {
      const stripe = new THREE5.Mesh(new THREE5.BoxGeometry(5e-3 * fScale, 0.014 * fScale, 0.068 * fScale), accentMat);
      stripe.position.set(s * 0.035 * fScale, -footHeight + 0.036 * fScale, 0.034 * fScale);
      stripe.rotation.x = 0.16;
      shoe.add(stripe);
    }
  } else if (params.shoeStyle === "boots") {
    const shaftH = isChibi ? 0.105 : 0.195;
    const shaftTopY = shaftH - 0.018;
    const shaftRings = [
      { t: 0, rx: ankleRadius * 1.56, rz: ankleRadius * 1.62, oz: -4e-3 },
      // upper calf opening
      { t: 0.28, rx: ankleRadius * 1.44, rz: ankleRadius * 1.5, oz: -3e-3 },
      { t: 0.65, rx: ankleRadius * 1.24, rz: ankleRadius * 1.3 },
      // contoured ankle crease
      { t: 0.88, rx: ankleRadius * 1.2, rz: ankleRadius * 1.26, oz: 4e-3 * fScale },
      { t: 1, rx: ankleRadius * 1.2, rz: ankleRadius * 1.28, oz: 6e-3 * fScale }
    ];
    const bootShaft = createSculptedLimb(shaftH, shaftRings, shoeMat, outlineMat, 20);
    bootShaft.position.set(0, shaftTopY, -2e-3);
    shoe.add(bootShaft);
    const cuffMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.shoeColor).lerp(new THREE5.Color("#1a120d"), 0.22).getHexString()}`,
      roughness: 0.64
    });
    const cuffGeo = createOrganicTorsoGeometry(
      [
        { y: shaftTopY - 0.036 * fScale, rx: ankleRadius * 1.58, zFront: ankleRadius * 1.62, zBack: ankleRadius * 1.66 },
        { y: shaftTopY - 0.014 * fScale, rx: ankleRadius * 1.68, zFront: ankleRadius * 1.72, zBack: ankleRadius * 1.76 },
        { y: shaftTopY + 4e-3 * fScale, rx: ankleRadius * 1.6, zFront: ankleRadius * 1.64, zBack: ankleRadius * 1.68 }
      ],
      22,
      0
    );
    const cuffMesh = new THREE5.Mesh(cuffGeo, cuffMat);
    cuffMesh.castShadow = true;
    shoe.add(cuffMesh);
    const footUpper = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.038 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    footUpper.scale.set(0.94, 1.16, 1.98);
    footUpper.position.set(0, -footHeight + 0.016 * fScale, 0.038 * fScale);
    footUpper.castShadow = true;
    shoe.add(footUpper);
    const laceCount = isChibi ? 3 : 5;
    for (let i = 0; i < laceCount; i++) {
      const t = i / Math.max(1, laceCount - 1);
      const ly = THREE5.MathUtils.lerp(shaftTopY - 0.042 * fScale, -0.012 * fScale, t);
      const lz = ankleRadius * 1.24 + (1 - t) * 4e-3;
      const laceBar = new THREE5.Mesh(new THREE5.CapsuleGeometry(26e-4 * fScale, 0.022 * fScale, 4, 8), accentMat);
      laceBar.rotation.z = Math.PI / 2;
      laceBar.position.set(0, ly, lz);
      shoe.add(laceBar);
      for (const s of [-1, 1]) {
        const eyelet = new THREE5.Mesh(new THREE5.SphereGeometry(26e-4 * fScale, 6, 6), eyeletMat);
        eyelet.position.set(s * 0.013 * fScale, ly, lz);
        shoe.add(eyelet);
      }
    }
    const strap = new THREE5.Mesh(
      new THREE5.CylinderGeometry(ankleRadius * 1.2, ankleRadius * 1.22, 0.016 * fScale, 18),
      cuffMat
    );
    strap.position.set(0, 0.014 * fScale, -1e-3);
    shoe.add(strap);
    const buckle = new THREE5.Mesh(new THREE5.BoxGeometry(6e-3 * fScale, 0.018 * fScale, 0.018 * fScale), eyeletMat);
    buckle.position.set(side * (ankleRadius * 1.24), 0.014 * fScale, 6e-3 * fScale);
    shoe.add(buckle);
    const soleShape = new THREE5.Shape();
    soleShape.moveTo(-0.032 * fScale, -0.04 * fScale);
    soleShape.lineTo(0.032 * fScale, -0.04 * fScale);
    soleShape.lineTo(0.035 * fScale, 0.088 * fScale);
    soleShape.quadraticCurveTo(0.03 * fScale, 0.12 * fScale, 0, 0.122 * fScale);
    soleShape.quadraticCurveTo(-0.03 * fScale, 0.12 * fScale, -0.035 * fScale, 0.088 * fScale);
    soleShape.closePath();
    const flatSoleGeo = new THREE5.ExtrudeGeometry(soleShape, { depth: 0.014 * fScale, bevelEnabled: false });
    flatSoleGeo.rotateX(Math.PI / 2);
    const sole = new THREE5.Mesh(flatSoleGeo, darkSoleMat);
    sole.position.set(0, -footHeight + 0.014 * fScale, 0);
    sole.castShadow = true;
    shoe.add(sole);
    const heelBlock = new THREE5.Mesh(new THREE5.BoxGeometry(0.064 * fScale, 0.02 * fScale, 0.05 * fScale), darkSoleMat);
    heelBlock.position.set(0, -footHeight + 0.01 * fScale, -0.014 * fScale);
    heelBlock.castShadow = true;
    shoe.add(heelBlock);
  } else if (params.shoeStyle === "heels") {
    addFittedSock(isChibi ? 0.045 : 0.075);
    const baseY = -footHeight;
    const soleShape = new THREE5.Shape();
    soleShape.moveTo(-0.024 * fScale, -0.03 * fScale);
    soleShape.lineTo(0.024 * fScale, -0.03 * fScale);
    soleShape.lineTo(0.03 * fScale, 0.082 * fScale);
    soleShape.quadraticCurveTo(0.022 * fScale, 0.124 * fScale, 0, 0.13 * fScale);
    soleShape.quadraticCurveTo(-0.022 * fScale, 0.124 * fScale, -0.03 * fScale, 0.082 * fScale);
    soleShape.closePath();
    const soleGeo = new THREE5.ExtrudeGeometry(soleShape, { depth: 8e-3 * fScale, bevelEnabled: false });
    soleGeo.rotateX(Math.PI / 2);
    const sole = new THREE5.Mesh(soleGeo, darkSoleMat);
    sole.position.set(0, baseY + 8e-3 * fScale, 0);
    shoe.add(sole);
    const heel = new THREE5.Mesh(
      new THREE5.CylinderGeometry(0.015 * fScale, 0.011 * fScale, 0.024 * fScale, 12),
      shoeMat
    );
    heel.position.set(0, baseY + 0.012 * fScale, -0.016 * fScale);
    heel.castShadow = true;
    shoe.add(heel);
    const vamp = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.032 * fScale, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
      shoeMat
    );
    vamp.scale.set(0.92, 0.92, 2.08);
    vamp.position.set(0, baseY + 9e-3 * fScale, 0.048 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);
    const heelCup = new THREE5.Mesh(
      new THREE5.CylinderGeometry(ankleRadius * 1.1, ankleRadius * 1.15, 0.03 * fScale, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9),
      shoeMat
    );
    heelCup.position.set(0, baseY + 0.024 * fScale, -4e-3 * fScale);
    shoe.add(heelCup);
    const mjStrap = new THREE5.Mesh(
      new THREE5.TorusGeometry(ankleRadius * 1.04, 32e-4 * fScale, 8, 20),
      shoeMat
    );
    mjStrap.rotation.x = Math.PI / 2 + 0.24;
    mjStrap.position.set(0, baseY + 0.04 * fScale, 8e-3 * fScale);
    shoe.add(mjStrap);
    const clasp = new THREE5.Mesh(new THREE5.SphereGeometry(4e-3 * fScale, 8, 6), eyeletMat);
    clasp.position.set(side * ankleRadius * 1.06, baseY + 0.04 * fScale, 0.012 * fScale);
    shoe.add(clasp);
  } else if (params.shoeStyle === "geta") {
    addFittedSock(isChibi ? 0.068 : 0.115);
    const baseY = -footHeight;
    const woodMat = createCharMaterial(params.shading, { color: "#cfa36e", roughness: 0.72 });
    const deckH = 0.012 * fScale;
    const toothH = 0.014 * fScale;
    const tabiFoot = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.032 * fScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      sockMat
    );
    tabiFoot.scale.set(0.92, 0.92, 1.98);
    tabiFoot.position.set(0, baseY + toothH + deckH - 2e-3 * fScale, 0.04 * fScale);
    shoe.add(tabiFoot);
    const deck = new THREE5.Mesh(
      new THREE5.BoxGeometry(0.068 * fScale, deckH, 0.158 * fScale),
      woodMat
    );
    deck.position.set(0, baseY + toothH + deckH * 0.5, 0.04 * fScale);
    deck.castShadow = true;
    shoe.add(deck);
    for (const tz of [-4e-3, 0.074]) {
      const tooth = new THREE5.Mesh(
        new THREE5.BoxGeometry(0.066 * fScale, toothH, 0.016 * fScale),
        woodMat
      );
      tooth.position.set(0, baseY + toothH * 0.5, tz * fScale);
      tooth.castShadow = true;
      shoe.add(tooth);
    }
    const hanaoMat = createCharMaterial(params.shading, { color: params.shoeColor, roughness: 0.55 });
    for (const s of [-1, 1]) {
      const hCurve = new THREE5.CatmullRomCurve3([
        new THREE5.Vector3(0, baseY + toothH + deckH + 4e-3 * fScale, 0.086 * fScale),
        new THREE5.Vector3(s * 0.018 * fScale, baseY + toothH + deckH + 0.028 * fScale, 0.056 * fScale),
        new THREE5.Vector3(s * 0.032 * fScale, baseY + toothH + deckH + 3e-3 * fScale, 0.016 * fScale)
      ]);
      shoe.add(new THREE5.Mesh(new THREE5.TubeGeometry(hCurve, 12, 62e-4 * fScale, 8, false), hanaoMat));
    }
  } else {
    addFittedSock(isChibi ? 0.062 : 0.105);
    const baseY = -footHeight;
    const soleShape = new THREE5.Shape();
    soleShape.moveTo(-0.03 * fScale, -0.036 * fScale);
    soleShape.lineTo(0.03 * fScale, -0.036 * fScale);
    soleShape.lineTo(0.034 * fScale, 0.086 * fScale);
    soleShape.quadraticCurveTo(0.03 * fScale, 0.128 * fScale, 0, 0.13 * fScale);
    soleShape.quadraticCurveTo(-0.03 * fScale, 0.128 * fScale, -0.034 * fScale, 0.086 * fScale);
    soleShape.closePath();
    const flatSoleGeo = new THREE5.ExtrudeGeometry(soleShape, { depth: 0.01 * fScale, bevelEnabled: false });
    flatSoleGeo.rotateX(Math.PI / 2);
    const flatSole = new THREE5.Mesh(flatSoleGeo, darkSoleMat);
    flatSole.position.set(0, baseY + 0.01 * fScale, 0);
    flatSole.castShadow = true;
    shoe.add(flatSole);
    const heel = new THREE5.Mesh(new THREE5.BoxGeometry(0.058 * fScale, 0.018 * fScale, 0.044 * fScale), darkSoleMat);
    heel.position.set(0, baseY + 9e-3 * fScale, -0.014 * fScale);
    heel.castShadow = true;
    shoe.add(heel);
    const vamp = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.036 * fScale, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    vamp.scale.set(0.95, 1.12, 2.02);
    vamp.position.set(0, baseY + 0.012 * fScale, 0.044 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);
    const heelCup = new THREE5.Mesh(
      new THREE5.CylinderGeometry(
        ankleRadius * 1.18,
        ankleRadius * 1.26,
        0.044 * fScale,
        20,
        1,
        false,
        Math.PI * 0.3,
        Math.PI * 1.4
      ),
      shoeMat
    );
    heelCup.position.set(0, baseY + 0.038 * fScale, -2e-3 * fScale);
    heelCup.castShadow = true;
    shoe.add(heelCup);
    const collarRim = new THREE5.Mesh(
      new THREE5.TorusGeometry(ankleRadius * 1.19, 45e-4 * fScale, 8, 22, Math.PI * 1.42),
      shoeMat
    );
    collarRim.rotation.x = Math.PI / 2;
    collarRim.rotation.z = Math.PI * 0.79;
    collarRim.position.set(0, baseY + 0.059 * fScale, -2e-3 * fScale);
    shoe.add(collarRim);
    const tongue = new THREE5.Mesh(new THREE5.BoxGeometry(0.03 * fScale, 0.022 * fScale, 7e-3 * fScale), shoeMat);
    tongue.position.set(0, baseY + 0.052 * fScale, 0.034 * fScale);
    tongue.rotation.x = -0.52;
    shoe.add(tongue);
    const apronPts = [
      new THREE5.Vector3(-0.022 * fScale, baseY + 0.044 * fScale, 0.054 * fScale),
      new THREE5.Vector3(-0.024 * fScale, baseY + 0.036 * fScale, 0.088 * fScale),
      new THREE5.Vector3(0, baseY + 0.03 * fScale, 0.108 * fScale),
      new THREE5.Vector3(0.024 * fScale, baseY + 0.036 * fScale, 0.088 * fScale),
      new THREE5.Vector3(0.022 * fScale, baseY + 0.044 * fScale, 0.054 * fScale)
    ];
    const apronRim = new THREE5.Mesh(
      new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(apronPts), 20, 24e-4 * fScale, 8, false),
      shoeMat
    );
    shoe.add(apronRim);
    const strapMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.shoeColor).lerp(new THREE5.Color("#000000"), 0.16).getHexString()}`,
      roughness: 0.28,
      metalness: 0.12,
      side: THREE5.DoubleSide
    });
    const sSegU = 16;
    const sPos = [];
    const sIdx = [];
    const strapZFront = 0.062 * fScale;
    const strapZBack = 0.04 * fScale;
    for (let i = 0; i <= sSegU; i++) {
      const ang = -Math.PI * 0.46 + i / sSegU * Math.PI * 0.92;
      const sx = Math.sin(ang) * 0.0355 * fScale;
      const sy = baseY + 0.014 * fScale + Math.cos(ang) * 0.0395 * fScale;
      sPos.push(sx, sy, strapZBack, sx, sy - 4e-3 * fScale, strapZFront);
    }
    for (let i = 0; i < sSegU; i++) {
      const a = i * 2;
      sIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const saddleGeo = new THREE5.BufferGeometry();
    saddleGeo.setAttribute("position", new THREE5.Float32BufferAttribute(sPos, 3));
    saddleGeo.setIndex(sIdx);
    saddleGeo.computeVertexNormals();
    const saddleMesh = new THREE5.Mesh(saddleGeo, strapMat);
    saddleMesh.castShadow = true;
    shoe.add(saddleMesh);
    const pennySlot = new THREE5.Mesh(new THREE5.BoxGeometry(0.016 * fScale, 3e-3 * fScale, 7e-3 * fScale), darkSoleMat);
    pennySlot.position.set(0, baseY + 0.0525 * fScale, 0.051 * fScale);
    pennySlot.rotation.x = 0.2;
    shoe.add(pennySlot);
  }
  return shoe;
}
function createPleatedSkirtGeometry(waistR, hipR, hemR, topY, botY, pleatCount = 18, pleatScale = 0.065) {
  const rings = 10;
  const segs = 72;
  const positions = [];
  const indices = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const y = THREE5.MathUtils.lerp(topY, botY, t);
    const baseR = t < 0.38 ? THREE5.MathUtils.lerp(waistR, hipR, Math.pow(t / 0.38, 1.12)) : THREE5.MathUtils.lerp(hipR, hemR, Math.pow((t - 0.38) / 0.62, 1.06));
    const pleatDepth = Math.pow(t, 1.05) * pleatScale;
    const zRatio = THREE5.MathUtils.lerp(0.78, 0.9, Math.pow(t, 0.85));
    for (let s = 0; s <= segs; s++) {
      const ang = s / segs * Math.PI * 2;
      const rad = baseR * (1 + Math.sin(ang * pleatCount) * pleatDepth);
      positions.push(Math.sin(ang) * rad, y, Math.cos(ang) * rad * zRatio);
    }
  }
  const stride = segs + 1;
  const uvs = [];
  for (let r = 0; r <= rings; r++) {
    const v = 1 - r / rings;
    for (let s = 0; s <= segs; s++) {
      uvs.push(s / segs * 2, v);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const geo = new THREE5.BufferGeometry();
  geo.setAttribute("position", new THREE5.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE5.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
function buildCharacter(params) {
  const root = new THREE5.Group();
  root.name = "HumanoidCharacter";
  const isChibi = params.bodyType === "chibi";
  const isMale = params.gender === "male";
  const isTall = params.bodyType === "tall";
  const legScale = params.legLength;
  const footHeight = isChibi ? 0.062 : isTall ? 0.074 : 0.072;
  const shinLen = (isChibi ? 0.155 : isTall ? 0.385 : 0.33) * legScale;
  const thighLen = (isChibi ? 0.16 : isTall ? 0.395 : 0.335) * legScale;
  const torsoH = isChibi ? 0.23 : isTall ? 0.405 : 0.34;
  const neckH = isChibi ? 0.016 : isTall ? 0.024 : 0.018;
  const headBotH = isChibi ? 0.095 : isMale ? 0.079 : 0.076;
  const upperArmLen = isChibi ? 0.125 : isTall ? 0.262 : 0.212;
  const forearmLen = isChibi ? 0.115 : isTall ? 0.245 : 0.196;
  const bodyHeadMult = isChibi ? 1.38 : isTall ? 1.1 : 1.16;
  const effectiveHeadScale = params.headScale * bodyHeadMult;
  const baseHipY = footHeight + shinLen + thighLen;
  const shW = params.shoulderWidth * (isChibi ? 0.86 : isTall ? isMale ? 0.96 : 0.84 : isMale ? 0.89 : 0.82);
  const waistW = params.waistWidth * (isChibi ? 0.96 : isTall ? isMale ? 0.96 : 0.88 : isMale ? 0.92 : 0.88);
  const hipW = params.hipWidth * (isChibi ? 0.94 : isTall ? isMale ? 0.96 : 1.06 : isMale ? 0.94 : 1.04);
  const armT = params.armThickness * (isChibi ? 0.78 : isTall ? isMale ? 0.92 : 0.88 : isMale ? 0.85 : 0.82);
  const legT = params.legThickness * (isChibi ? 0.92 : isTall ? isMale ? 1.02 : 1 : isMale ? 1 : 1.02);
  const chestAmt = isChibi ? params.chestSize * 0.22 : isMale ? params.chestSize * 0.14 : 0.24 + params.chestSize * 0.82;
  const skinMat = createCharMaterial(params.shading, {
    color: params.skinColor,
    roughness: 0.7,
    metalness: 0.01
  });
  const outlineMat = params.outline ? new THREE5.MeshBasicMaterial({ color: "#3f384d", side: THREE5.BackSide }) : void 0;
  const skinOutlineMat = params.outline ? new THREE5.MeshBasicMaterial({ color: "#6b4d46", side: THREE5.BackSide }) : void 0;
  const topStarTex = params.outfitPattern === "stars" && (params.topStyle === "dress" || params.topStyle === "cloak") ? createStarRobeTexture(params.topColor, "#cbd5e1") : null;
  const knitTextures = params.topStyle === "sweater" ? createKnitSweaterTextures(params.topColor) : null;
  const cottonTex = params.topStyle === "tshirt" || params.topStyle === "shirt" ? createCottonFabricTexture(params.topColor, params.topAccentColor) : null;
  const topMat = createCharMaterial(params.shading, {
    color: topStarTex || knitTextures || cottonTex ? "#ffffff" : params.topColor,
    map: topStarTex ?? knitTextures?.map ?? cottonTex ?? void 0,
    bumpMap: knitTextures?.bumpMap ?? void 0,
    bumpScale: knitTextures ? 0.018 : 4e-3,
    roughness: params.topStyle === "sweater" ? 0.88 : 0.72,
    metalness: 0.02
  });
  const topAccentMat = createCharMaterial(params.shading, {
    color: params.topAccentColor,
    roughness: 0.56,
    metalness: 0.08
  });
  const starTex = params.outfitPattern === "stars" ? createStarRobeTexture(params.bottomColor, "#cbd5e1") : null;
  const bottomMat = createCharMaterial(params.shading, {
    color: starTex ? "#ffffff" : params.bottomColor,
    map: starTex ?? void 0,
    roughness: 0.75,
    metalness: 0.03,
    side: THREE5.DoubleSide
  });
  const baseUnderMat = createCharMaterial(params.shading, {
    color: "#e2e8f0",
    roughness: 0.78
  });
  const leatherMat = createCharMaterial(params.shading, {
    color: "#5a3520",
    roughness: 0.62
  });
  const satchelMat = createCharMaterial(params.shading, {
    color: "#6b6f47",
    roughness: 0.74
  });
  const shoeMat = createCharMaterial(params.shading, {
    color: params.shoeColor,
    roughness: params.shoeStyle === "loafers" ? 0.28 : 0.62,
    metalness: params.shoeStyle === "loafers" ? 0.14 : 0.05
  });
  const whiteMat = createCharMaterial(params.shading, { color: "#f8fafc", roughness: 0.65 });
  const darkMat = createCharMaterial(params.shading, { color: "#1e2433", roughness: 0.72 });
  const goldMat = createCharMaterial(params.shading, {
    color: "#eab308",
    roughness: 0.26,
    metalness: 0.78
  });
  const hips = new THREE5.Group();
  hips.name = "Hips";
  hips.position.set(0, baseHipY, 0);
  root.add(hips);
  const torso = new THREE5.Group();
  torso.name = "Spine";
  torso.position.set(0, 0.02, 0);
  hips.add(torso);
  const isFemAdult = !isChibi && !isMale;
  const isWearingAnySkirt = params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "frillSkirt" || params.bottomStyle === "slitSkirt" || params.bottomStyle === "longSkirt" || params.bottomStyle === "hakama" || params.bottomStyle === "kneeSocksSkirt";
  const isWearingPants = params.bottomStyle === "pants" || params.bottomStyle === "widePants" || params.bottomStyle === "cargoPants" || params.bottomStyle === "joggers" || params.bottomStyle === "halfPants" || params.bottomStyle === "shorts";
  const pelvisButtScale = isWearingAnySkirt ? 0.55 : 1;
  const pelvisPantsExtra = isWearingPants ? 6e-3 : 0;
  const pelvisRings = [
    { y: -0.052 * (isChibi ? 0.75 : 1), rx: (isWearingAnySkirt ? 0.08 : 0.088) * hipW + pelvisPantsExtra, zFront: 0.06 + pelvisPantsExtra * 0.6, zBack: 0.068 + pelvisPantsExtra * 0.6, buttBoost: 0.45 * pelvisButtScale },
    { y: -0.018 * (isChibi ? 0.75 : 1), rx: (isWearingAnySkirt ? 0.104 : 0.112) * hipW + pelvisPantsExtra, zFront: (isWearingAnySkirt ? 0.068 : 0.073) + pelvisPantsExtra * 0.5, zBack: (isWearingAnySkirt ? 0.074 : 0.088) + pelvisPantsExtra * 0.5, buttBoost: 1 * pelvisButtScale },
    // Keep upper pelvis strictly tucked INSIDE torso/shirt hem (y = 0.02 in hips == y = 0.00 in torso) so pants NEVER poke through shirts!
    { y: 0.02, rx: (isWearingAnySkirt ? 0.1 : 0.104) * hipW, zFront: 0.066, zBack: 0.072, buttBoost: 0.45 * pelvisButtScale },
    { y: 0.062 * (isChibi ? 0.7 : 1), rx: (isFemAdult ? 0.086 : 0.092) * waistW, zFront: 0.06, zBack: 0.06 }
  ];
  const pelvisGeo = createOrganicTorsoGeometry(pelvisRings, 36, 0, 0, true);
  const pelvisMesh = new THREE5.Mesh(
    pelvisGeo,
    params.bottomStyle === "none" ? baseUnderMat : isWearingAnySkirt ? darkMat : bottomMat
  );
  pelvisMesh.name = "BasePelvis";
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  hips.add(pelvisMesh);
  const h = torsoH;
  const baseTorsoRings = [
    { y: -0.01, rx: 0.108 * hipW, zFront: 0.074, zBack: 0.08 },
    { y: h * 0.14, rx: (isFemAdult ? 0.09 : 0.094) * waistW, zFront: isFemAdult ? 0.063 : 0.067, zBack: isFemAdult ? 0.062 : 0.064 },
    { y: h * 0.3, rx: (isFemAdult ? 0.086 : 0.09) * waistW, zFront: isFemAdult ? 0.062 : 0.066, zBack: isFemAdult ? 0.061 : 0.064 },
    { y: h * 0.46, rx: (isFemAdult ? 0.097 : 0.105) * (waistW * 0.45 + shW * 0.55), zFront: isFemAdult ? 0.066 : 0.073, zBack: 0.069, bustBoost: isFemAdult ? 0.08 : 0.2 },
    { y: h * 0.525, rx: (isFemAdult ? 0.105 : 0.114) * (waistW * 0.25 + shW * 0.75), zFront: isFemAdult ? 0.071 : 0.078, zBack: 0.072, bustBoost: isFemAdult ? 0.7 : 0.62 },
    { y: h * 0.59, rx: (isFemAdult ? 0.112 : 0.121) * shW, zFront: isFemAdult ? 0.074 : 0.081, zBack: 0.075, bustBoost: isFemAdult ? 1.04 : 0.92 },
    { y: h * 0.655, rx: (isFemAdult ? 0.118 : 0.128) * shW, zFront: isFemAdult ? 0.075 : 0.081, zBack: 0.077, bustBoost: isFemAdult ? 1 : 0.88 },
    { y: h * 0.725, rx: (isFemAdult ? 0.125 : 0.136) * shW, zFront: isFemAdult ? 0.073 : 0.079, zBack: 0.078, bustBoost: isFemAdult ? 0.64 : 0.58 },
    { y: h * 0.795, rx: (isFemAdult ? 0.128 : 0.142) * shW, zFront: isFemAdult ? 0.07 : 0.075, zBack: 0.075, bustBoost: isFemAdult ? 0.26 : 0.28 },
    { y: h * 0.86, rx: (isFemAdult ? 0.124 : 0.142) * shW, zFront: 0.065, zBack: 0.069, bustBoost: 0.06 },
    { y: h * 0.925, rx: (isFemAdult ? 0.092 : 0.102) * shW, zFront: 0.053, zBack: 0.055 },
    { y: h * 1, rx: 0.04 * (isMale ? 1.08 : 0.9), zFront: 0.038, zBack: 0.04 }
  ];
  const skinTorsoMesh = new THREE5.Mesh(
    createOrganicTorsoGeometry(baseTorsoRings, 40, chestAmt, 0, false),
    skinMat
  );
  skinTorsoMesh.name = "BaseTorsoSkin";
  skinTorsoMesh.castShadow = true;
  skinTorsoMesh.receiveShadow = true;
  torso.add(skinTorsoMesh);
  if (params.topStyle === "none" && !isMale) {
    const underTop = new THREE5.Mesh(
      createOrganicTorsoGeometry(baseTorsoRings.slice(3, 8), 36, chestAmt, 3e-3),
      baseUnderMat
    );
    underTop.name = "BaseInnerTop";
    torso.add(underTop);
  }
  const topOutfitGroup = new THREE5.Group();
  topOutfitGroup.name = "TopOutfit";
  torso.add(topOutfitGroup);
  const garmentOffset = params.topStyle === "hoodie" || params.topStyle === "cloak" || params.topStyle === "sweater" || params.topStyle === "jacket" || params.topStyle === "armor" ? 0.013 : params.topStyle === "blazer" || params.topStyle === "sailor" || params.topStyle === "dress" || params.topStyle === "cardigan" || params.topStyle === "kimono" || params.topStyle === "maid" ? 0.011 : params.topStyle === "tunic" || params.topStyle === "china" ? 0.01 : 65e-4;
  const topChestMult = params.topStyle === "hoodie" || params.topStyle === "cloak" || params.topStyle === "armor" ? 0.72 : params.topStyle === "sweater" || params.topStyle === "jacket" || params.topStyle === "kimono" ? 0.82 : 0.96;
  const rawGarmentRings = params.topStyle === "tshirt" ? [
    { y: -0.012, rx: 0.112 * hipW, zFront: 0.078, zBack: 0.082 },
    { y: h * 0.16, rx: 0.104 * Math.max(waistW, hipW * 0.94), zFront: 0.074, zBack: 0.072 },
    { y: h * 0.36, rx: 0.104 * (waistW * 0.4 + shW * 0.6), zFront: 0.074, zBack: 0.072, bustBoost: 0.15 },
    { y: h * 0.52, rx: (isFemAdult ? 0.114 : 0.12) * shW, zFront: 0.078, zBack: 0.076, bustBoost: 0.56 },
    { y: h * 0.6, rx: (isFemAdult ? 0.118 : 0.124) * shW, zFront: 0.081, zBack: 0.079, bustBoost: 0.78 },
    { y: h * 0.67, rx: (isFemAdult ? 0.122 : 0.13) * shW, zFront: 0.081, zBack: 0.08, bustBoost: 0.74 },
    { y: h * 0.76, rx: (isFemAdult ? 0.129 : 0.142) * shW, zFront: 0.077, zBack: 0.081, bustBoost: 0.4 },
    { y: h * 0.86, rx: (isFemAdult ? 0.124 : 0.136) * shW, zFront: 0.067, zBack: 0.071 },
    { y: h * 0.925, rx: 0.08 * shW, zFront: 0.055, zBack: 0.057 }
  ] : params.topStyle === "sweater" ? [
    { y: -0.01, rx: 0.114 * hipW, zFront: 0.08, zBack: 0.084 },
    { y: h * 0.16, rx: 0.106 * waistW, zFront: 0.076, zBack: 0.074 },
    { y: h * 0.36, rx: 0.11 * (waistW * 0.4 + shW * 0.6), zFront: 0.077, zBack: 0.075, bustBoost: 0.18 },
    { y: h * 0.53, rx: (isFemAdult ? 0.118 : 0.124) * shW, zFront: 0.081, zBack: 0.079, bustBoost: 0.52 },
    { y: h * 0.61, rx: (isFemAdult ? 0.122 : 0.128) * shW, zFront: 0.083, zBack: 0.081, bustBoost: 0.72 },
    { y: h * 0.68, rx: (isFemAdult ? 0.126 : 0.134) * shW, zFront: 0.082, zBack: 0.081, bustBoost: 0.66 },
    { y: h * 0.78, rx: (isFemAdult ? 0.132 : 0.144) * shW, zFront: 0.077, zBack: 0.08, bustBoost: 0.3 },
    { y: h * 0.86, rx: (isFemAdult ? 0.128 : 0.144) * shW, zFront: 0.072, zBack: 0.076 },
    { y: h * 0.93, rx: 0.098 * shW, zFront: 0.059, zBack: 0.061 },
    { y: h * 0.99, rx: 0.05 * (isMale ? 1.06 : 0.96), zFront: 0.049, zBack: 0.051 }
  ] : baseTorsoRings;
  const tuckTopInSkirt = isWearingAnySkirt && (params.topStyle === "sailor" || params.topStyle === "shirt" || params.topStyle === "tshirt" || params.topStyle === "sweater" || params.topStyle === "maid" || params.topStyle === "cardigan" || params.topStyle === "kimono" || params.topStyle === "china");
  const activeGarmentRings = tuckTopInSkirt ? rawGarmentRings.map(
    (ring, idx) => idx === 0 ? { ...ring, y: Math.max(ring.y, 0.022), rx: ring.rx * 0.84, zFront: ring.zFront * 0.78, zBack: ring.zBack * 0.76 } : ring
  ) : rawGarmentRings;
  const sampleGarmentSurface = (py, theta, cMult = topChestMult, extraOff = 0) => {
    const rings = activeGarmentRings;
    let idx = 0;
    while (idx < rings.length - 2 && rings[idx + 1].y < py) idx++;
    const r0 = rings[idx];
    const r1 = rings[idx + 1];
    const t = THREE5.MathUtils.clamp((py - r0.y) / Math.max(1e-4, r1.y - r0.y), 0, 1);
    const rx = THREE5.MathUtils.lerp(r0.rx, r1.rx, t);
    const zFront = THREE5.MathUtils.lerp(r0.zFront, r1.zFront, t);
    const zBack = THREE5.MathUtils.lerp(r0.zBack, r1.zBack, t);
    const bBoost = THREE5.MathUtils.lerp(r0.bustBoost ?? 0, r1.bustBoost ?? 0, t);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const baseOff = params.topStyle === "none" ? 0 : garmentOffset;
    const off = baseOff + extraOff;
    const superFactor = 1 + 0.04 * Math.pow(Math.sin(2 * theta), 2);
    const x = sinT * (rx + off) * superFactor;
    let z = cosT >= 0 ? cosT * (zFront + off) : cosT * (zBack + off);
    if (bBoost && cosT > 0.05) {
      const leftPeak = Math.exp(-Math.pow((sinT - 0.43) / 0.24, 2));
      const rightPeak = Math.exp(-Math.pow((sinT + 0.43) / 0.24, 2));
      const centerBridge = Math.exp(-Math.pow(sinT / 0.22, 2)) * (baseOff > 8e-3 ? 0.18 : 0.04);
      const mound = (leftPeak + rightPeak + centerBridge) * Math.pow(cosT, 0.78);
      z += mound * bBoost * (chestAmt * cMult) * 0.064;
    }
    if (cosT < -0.75 && py > 0.05 && py < 0.36) {
      const spineDip = Math.exp(-Math.pow(sinT / 0.16, 2)) * (-cosT - 0.75) * 4;
      z += spineDip * 45e-4 * (baseOff > 8e-3 ? 0.35 : 1);
    }
    return new THREE5.Vector3(x, py, z);
  };
  const addConformalPatch = (yBot, yTop, thMin, thMax, mat, extraOff = 22e-4, segU = 6, segV = 6) => {
    const pos = [];
    const idx = [];
    const stride = segU + 1;
    for (let iv = 0; iv <= segV; iv++) {
      const py = THREE5.MathUtils.lerp(yBot, yTop, iv / segV);
      for (let iu = 0; iu <= segU; iu++) {
        const th = THREE5.MathUtils.lerp(thMin, thMax, iu / segU);
        const p = sampleGarmentSurface(py, th, topChestMult, extraOff);
        pos.push(p.x, p.y, p.z);
      }
    }
    const backBase = (segV + 1) * stride;
    for (let iv = 0; iv <= segV; iv++) {
      const py = THREE5.MathUtils.lerp(yBot, yTop, iv / segV);
      for (let iu = 0; iu <= segU; iu++) {
        const th = THREE5.MathUtils.lerp(thMin, thMax, iu / segU);
        const p = sampleGarmentSurface(py, th, topChestMult, Math.max(-1e-3, extraOff - 28e-4));
        pos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        idx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
      }
    }
    for (let iu = 0; iu < segU; iu++) {
      const tF = segV * stride + iu;
      const tB = backBase + segV * stride + iu;
      idx.push(tF, tB, tB + 1, tF, tB + 1, tF + 1);
      const bF = iu;
      const bB = backBase + iu;
      idx.push(bF, bF + 1, bB + 1, bF, bB + 1, bB);
    }
    for (let iv = 0; iv < segV; iv++) {
      const lF = iv * stride;
      const lB = backBase + iv * stride;
      idx.push(lF, lB, lB + stride, lF, lB + stride, lF + stride);
      const rF = iv * stride + segU;
      const rB = backBase + iv * stride + segU;
      idx.push(rF, rF + stride, rB + stride, rF, rB + stride, rB);
    }
    const geo = new THREE5.BufferGeometry();
    geo.setAttribute("position", new THREE5.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE5.Mesh(geo, mat);
    mesh.castShadow = true;
    topOutfitGroup.add(mesh);
  };
  const createChestRibbonBow = (radius, mat, tailLenMult = 1) => {
    const ribMat = mat.clone();
    ribMat.side = THREE5.DoubleSide;
    const bow = new THREE5.Group();
    const loopL = radius * 1.65;
    const loopH = radius * 1.24;
    const bandW = radius * 0.72;
    for (const s of [-1, 1]) {
      const tSegs = 22;
      const wSegs = 3;
      const lPos = [];
      const lIdx = [];
      for (let it = 0; it <= tSegs; it++) {
        const t = it / tSegs;
        const u = Math.sin(t * Math.PI);
        const cx = s * loopL * Math.pow(u, 0.8);
        const cy = loopH * 0.52 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
        const wHalf = bandW * 0.5 * (0.4 + 0.6 * Math.pow(u, 0.6));
        for (let iw = 0; iw <= wSegs; iw++) {
          const wFrac = iw / wSegs * 2 - 1;
          lPos.push(cx, cy * (1 + wFrac * 0.08 * u), wFrac * wHalf - u * radius * 0.16);
        }
      }
      const stride = wSegs + 1;
      for (let it = 0; it < tSegs; it++) {
        for (let iw = 0; iw < wSegs; iw++) {
          const a = it * stride + iw;
          lIdx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
        }
      }
      const loopGeo = new THREE5.BufferGeometry();
      loopGeo.setAttribute("position", new THREE5.Float32BufferAttribute(lPos, 3));
      loopGeo.setIndex(lIdx);
      loopGeo.computeVertexNormals();
      const loopMesh = new THREE5.Mesh(loopGeo, ribMat);
      loopMesh.castShadow = true;
      bow.add(loopMesh);
      const tailShape = new THREE5.Shape();
      const tw = radius * 0.3;
      const tl = radius * 1.95 * tailLenMult;
      tailShape.moveTo(-tw * 0.78, 0);
      tailShape.lineTo(tw * 0.78, 0);
      tailShape.lineTo(tw * 1.25, -tl);
      tailShape.lineTo(0, -tl * 0.82);
      tailShape.lineTo(-tw * 1.25, -tl);
      tailShape.closePath();
      const tailMesh = new THREE5.Mesh(
        new THREE5.ExtrudeGeometry(tailShape, { depth: 22e-4, bevelEnabled: false }),
        ribMat
      );
      tailMesh.position.set(s * radius * 0.34, -radius * 0.22, -radius * 0.14);
      tailMesh.rotation.z = s * 0.24;
      bow.add(tailMesh);
    }
    const knot = new THREE5.Mesh(new THREE5.CylinderGeometry(radius * 0.36, radius * 0.36, bandW * 0.62, 12), ribMat);
    knot.rotation.x = Math.PI / 2;
    knot.scale.set(0.92, 1, 1.15);
    bow.add(knot);
    return bow;
  };
  if (params.topStyle !== "none") {
    const garmentGeo = createOrganicTorsoGeometry(
      activeGarmentRings,
      40,
      chestAmt * topChestMult,
      garmentOffset,
      false
    );
    const garmentMesh = new THREE5.Mesh(garmentGeo, topMat);
    garmentMesh.castShadow = true;
    garmentMesh.receiveShadow = true;
    topOutfitGroup.add(garmentMesh);
  }
  if (params.topStyle === "tshirt") {
    const crewRib = new THREE5.Mesh(new THREE5.TorusGeometry(0.064 * shW, 85e-4, 10, 28), topAccentMat);
    crewRib.rotation.x = Math.PI / 2 + 0.26;
    crewRib.position.set(0, h * 0.905, 6e-3);
    crewRib.scale.set(1.14, 0.86, 1);
    topOutfitGroup.add(crewRib);
    addConformalPatch(h * 0.56, h * 0.69, 0.28, 0.6, topAccentMat, 22e-4, 6, 6);
    const hemBand = new THREE5.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: -0.016, rx: 0.118 * hipW, zFront: 0.084, zBack: 0.088 },
          { y: 0.016, rx: 0.117 * hipW, zFront: 0.083, zBack: 0.087 }
        ],
        36,
        0,
        garmentOffset + 8e-3
      ),
      topAccentMat
    );
    topOutfitGroup.add(hemBand);
  } else if (params.topStyle === "shirt") {
    const bustOut = chestAmt * (isChibi ? 0.01 : 0.034);
    const zChest = 0.082 + garmentOffset + bustOut;
    const zNeckFront = 0.056 + garmentOffset;
    const zWaist = 0.068 + garmentOffset;
    const collarStand = new THREE5.Mesh(new THREE5.CylinderGeometry(0.046 * shW, 0.052 * shW, 0.026, 22), topMat);
    collarStand.position.set(0, h * 0.975, -4e-3);
    topOutfitGroup.add(collarStand);
    const collarFold = new THREE5.Mesh(new THREE5.TorusGeometry(0.054 * shW, 0.011, 10, 24, Math.PI * 1.65), topMat);
    collarFold.rotation.x = Math.PI / 2 + 0.14;
    collarFold.rotation.z = Math.PI * 0.68;
    collarFold.position.set(0, h * 0.96, -4e-3);
    collarFold.scale.set(1.08, 0.94, 1);
    topOutfitGroup.add(collarFold);
    for (const side of [-1, 1]) {
      const pWingBase = sampleGarmentSurface(h * 0.945, side * 0.14, topChestMult, 15e-4);
      const wingShape = new THREE5.Shape();
      wingShape.moveTo(0, 0);
      wingShape.lineTo(side * 0.04 * shW, -8e-3);
      wingShape.lineTo(side * 0.03 * shW, -0.042);
      wingShape.lineTo(side * 5e-3, -0.02);
      wingShape.closePath();
      const wingGeo = new THREE5.ExtrudeGeometry(wingShape, { depth: 45e-4, bevelEnabled: false });
      const wing = new THREE5.Mesh(wingGeo, topMat);
      wing.position.set(pWingBase.x, h * 0.962, pWingBase.z - 1e-3);
      wing.rotation.y = -side * 0.36;
      wing.rotation.x = 0.04;
      wing.castShadow = true;
      topOutfitGroup.add(wing);
    }
    const pSegV = 14;
    const plPos = [];
    const plIdx = [];
    for (let iv = 0; iv <= pSegV; iv++) {
      const py = THREE5.MathUtils.lerp(h * 0.88, h * 0.04, iv / pSegV);
      for (const th of [-0.075, 0.075]) {
        const p = sampleGarmentSurface(py, th, topChestMult, 14e-4);
        plPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < pSegV; iv++) {
      const a = iv * 2;
      plIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const placketGeo = new THREE5.BufferGeometry();
    placketGeo.setAttribute("position", new THREE5.Float32BufferAttribute(plPos, 3));
    placketGeo.setIndex(plIdx);
    placketGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(placketGeo, topMat));
    const pearlMat = createCharMaterial(params.shading, { color: params.topAccentColor, roughness: 0.28, metalness: 0.15 });
    const btnCount = isChibi ? 4 : 5;
    for (let b = 0; b < btnCount; b++) {
      const t = (b + 0.5) / btnCount;
      const py = THREE5.MathUtils.lerp(h * 0.82, h * 0.16, t);
      const pSurf = sampleGarmentSurface(py, 0, topChestMult, 8e-4);
      const pUp = sampleGarmentSurface(py + 0.012, 0, topChestMult, 8e-4);
      const pDn = sampleGarmentSurface(py - 0.012, 0, topChestMult, 8e-4);
      const slopeAngle = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE5.Mesh(new THREE5.CylinderGeometry(52e-4, 52e-4, 42e-4, 10), pearlMat);
      btn.rotation.x = Math.PI / 2 - slopeAngle;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }
    addConformalPatch(h * 0.56, h * 0.695, 0.28, 0.6, topMat, 22e-4, 6, 6);
    addConformalPatch(h * 0.675, h * 0.698, 0.275, 0.605, pearlMat, 3e-3, 6, 2);
  } else if (params.topStyle === "sweater") {
    const turtleBase = new THREE5.Mesh(new THREE5.CylinderGeometry(0.052 * shW, 0.058 * shW, 0.042, 24), topMat);
    turtleBase.position.set(0, h * 0.96, -4e-3);
    turtleBase.castShadow = true;
    topOutfitGroup.add(turtleBase);
    const turtleFold = new THREE5.Mesh(new THREE5.TorusGeometry(0.056 * shW, 0.016, 12, 26), topMat);
    turtleFold.rotation.x = Math.PI / 2 + 0.1;
    turtleFold.position.set(0, h * 0.968, -4e-3);
    turtleFold.scale.set(1.06, 0.96, 1.25);
    turtleFold.castShadow = true;
    topOutfitGroup.add(turtleFold);
    const hemRings = [
      { y: -0.016, rx: 0.108 * hipW, zFront: 0.077, zBack: 0.081 },
      { y: h * 0.14, rx: 0.112 * hipW, zFront: 0.08, zBack: 0.084 }
    ];
    topOutfitGroup.add(new THREE5.Mesh(createOrganicTorsoGeometry(hemRings, 36, 0, garmentOffset + 6e-3), topMat));
  } else if (params.topStyle === "sailor") {
    const collarMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.68,
      side: THREE5.DoubleSide
    });
    const stripeMat = whiteMat;
    const ribbonCol = new THREE5.Color(params.topAccentColor).lerp(new THREE5.Color("#c81e3a"), 0.62);
    const ribbonMat = createCharMaterial(params.shading, {
      color: `#${ribbonCol.getHexString()}`,
      roughness: 0.52
    });
    const sailorTopY = (absA) => {
      if (absA < Math.PI * 0.36) {
        const u = absA / (Math.PI * 0.36);
        return THREE5.MathUtils.lerp(h * 0.635, h * 0.955, Math.pow(u, 0.85));
      }
      return h * 0.955;
    };
    const sailorBotY = (absA) => {
      if (absA < Math.PI * 0.44) {
        const u = absA / (Math.PI * 0.44);
        return THREE5.MathUtils.lerp(h * 0.575, h * 0.77, Math.pow(u, 0.92));
      }
      if (absA < Math.PI * 0.58) {
        const u = (absA - Math.PI * 0.44) / (Math.PI * 0.14);
        const st = u * u * (3 - 2 * u);
        return THREE5.MathUtils.lerp(h * 0.77, h * 0.54, st);
      }
      return h * 0.54;
    };
    const dSegU = 14;
    const dSegV = 8;
    const dPos = [];
    const dIdx = [];
    for (let iv = 0; iv <= dSegV; iv++) {
      const v = iv / dSegV;
      const py = THREE5.MathUtils.lerp(h * 0.635, h * 0.955, v);
      const maxA = Math.PI * 0.34 * Math.pow(v, 1.15);
      for (let iu = 0; iu <= dSegU; iu++) {
        const u = iu / dSegU;
        const theta = THREE5.MathUtils.lerp(-maxA, maxA, u);
        const p = sampleGarmentSurface(py, theta, 0.88, 3e-3);
        dPos.push(p.x, p.y, p.z);
      }
    }
    const dStride = dSegU + 1;
    for (let iv = 0; iv < dSegV; iv++) {
      for (let iu = 0; iu < dSegU; iu++) {
        const a = iv * dStride + iu;
        dIdx.push(a, a + 1, a + dStride + 1, a, a + dStride + 1, a + dStride);
      }
    }
    const dickeyGeo = new THREE5.BufferGeometry();
    dickeyGeo.setAttribute("position", new THREE5.Float32BufferAttribute(dPos, 3));
    dickeyGeo.setIndex(dIdx);
    dickeyGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(dickeyGeo, whiteMat));
    const cSegU = 56;
    const cSegV = 12;
    const cPos = [];
    const cIdx = [];
    for (let iv = 0; iv <= cSegV; iv++) {
      const v = iv / cSegV;
      for (let iu = 0; iu <= cSegU; iu++) {
        const theta = -Math.PI + iu / cSegU * Math.PI * 2;
        const absA = Math.abs(theta);
        const py = THREE5.MathUtils.lerp(sailorTopY(absA), sailorBotY(absA), v);
        const shClear = Math.pow(Math.sin(absA), 3) * 65e-4;
        const collarOff = 85e-4 + v * 3e-3 + shClear;
        const p = sampleGarmentSurface(py, theta, topChestMult, collarOff);
        cPos.push(p.x, p.y, p.z);
      }
    }
    const cStride = cSegU + 1;
    for (let iv = 0; iv < cSegV; iv++) {
      for (let iu = 0; iu < cSegU; iu++) {
        const a = iv * cStride + iu;
        cIdx.push(a, a + 1, a + cStride + 1, a, a + cStride + 1, a + cStride);
      }
    }
    const collarGeo = new THREE5.BufferGeometry();
    collarGeo.setAttribute("position", new THREE5.Float32BufferAttribute(cPos, 3));
    collarGeo.setIndex(cIdx);
    collarGeo.computeVertexNormals();
    const collarMesh = new THREE5.Mesh(collarGeo, collarMat);
    collarMesh.castShadow = true;
    topOutfitGroup.add(collarMesh);
    const buildConformalStripe = (vFrac, radius) => {
      const pts = [];
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const theta = -Math.PI + i / steps * Math.PI * 2;
        const absA = Math.abs(theta);
        const py = THREE5.MathUtils.lerp(sailorTopY(absA), sailorBotY(absA), vFrac);
        pts.push(sampleGarmentSurface(py, theta, 0.88, 0.0112));
      }
      const tube = new THREE5.Mesh(
        new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(pts, true), 64, radius, 6, true),
        stripeMat
      );
      topOutfitGroup.add(tube);
    };
    buildConformalStripe(0.9, 24e-4);
    buildConformalStripe(0.81, 17e-4);
    const bowAnchor = sampleGarmentSurface(h * 0.615, 0, 0.88, 0.015);
    const bowUp = sampleGarmentSurface(h * 0.65, 0, 0.88, 0.015);
    const bowDn = sampleGarmentSurface(h * 0.58, 0, 0.88, 0.015);
    const sailorBow = createChestRibbonBow(0.023, ribbonMat, isChibi ? 1.05 : 1.35);
    sailorBow.position.copy(bowAnchor);
    sailorBow.rotation.x = -Math.atan2(bowUp.z - bowDn.z, bowUp.y - bowDn.y);
    topOutfitGroup.add(sailorBow);
  } else if (params.topStyle === "dress") {
    const hoodCollar = new THREE5.Mesh(new THREE5.TorusGeometry(0.08 * shW, 0.018, 12, 26), topMat);
    hoodCollar.rotation.x = Math.PI / 2 + 0.2;
    hoodCollar.position.set(0, h * 0.88, 2e-3);
    hoodCollar.scale.set(1.14, 0.84, 1);
    topOutfitGroup.add(hoodCollar);
    const pDressBow = sampleGarmentSurface(h * 0.8, 0, topChestMult, 8e-3);
    const pDressUp = sampleGarmentSurface(h * 0.83, 0, topChestMult, 8e-3);
    const pDressDn = sampleGarmentSurface(h * 0.77, 0, topChestMult, 8e-3);
    const dressBow = createChestRibbonBow(0.02, topAccentMat, 0.95);
    dressBow.position.copy(pDressBow);
    dressBow.rotation.x = -Math.atan2(pDressUp.z - pDressDn.z, pDressUp.y - pDressDn.y);
    topOutfitGroup.add(dressBow);
  } else if (params.topStyle === "hoodie") {
    const hoodieBoxRings = [
      { y: 0.01, rx: 0.114 * hipW, zFront: 0.082, zBack: 0.086 },
      { y: h * 0.18, rx: 0.112 * Math.max(waistW, hipW * 0.96), zFront: 0.082, zBack: 0.08 },
      { y: h * 0.44, rx: 0.118 * shW, zFront: 0.084, zBack: 0.082, bustBoost: 0.18 },
      { y: h * 0.66, rx: 0.13 * shW, zFront: 0.086, zBack: 0.086, bustBoost: 0.45 },
      { y: h * 0.84, rx: 0.146 * shW, zFront: 0.076, zBack: 0.08 },
      { y: h * 0.94, rx: 0.088 * shW, zFront: 0.062, zBack: 0.064 }
    ];
    const boxyHoodie = new THREE5.Mesh(
      createOrganicTorsoGeometry(hoodieBoxRings, 40, chestAmt * 0.45, 0.012, false),
      topMat
    );
    boxyHoodie.castShadow = true;
    boxyHoodie.receiveShadow = true;
    topOutfitGroup.add(boxyHoodie);
    const hoodieRibMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.topColor).lerp(new THREE5.Color(params.topAccentColor), 0.16).getHexString()}`,
      roughness: 0.82
    });
    const hemRings = [
      { y: -0.01, rx: 0.109 * hipW, zFront: 0.08, zBack: 0.084 },
      { y: h * 0.11, rx: 0.112 * hipW, zFront: 0.083, zBack: 0.086 }
    ];
    topOutfitGroup.add(new THREE5.Mesh(createOrganicTorsoGeometry(hemRings, 36, 0, 0.017), hoodieRibMat));
    const hoodGroup = new THREE5.Group();
    hoodGroup.position.set(0, h * 0.91, -0.018);
    topOutfitGroup.add(hoodGroup);
    const hS = isChibi ? 0.9 : 1.04;
    const hasLongHair = params.hairStyle === "long" || params.hairStyle === "sidewave";
    const hoodBack = new THREE5.Mesh(new THREE5.SphereGeometry(0.088 * hS, 24, 18), topMat);
    hoodBack.scale.set(1.22 * shW, hasLongHair ? 0.48 : 0.66, hasLongHair ? 0.46 : 0.88);
    hoodBack.position.set(0, -0.016 * hS, (hasLongHair ? -0.036 : -0.054) * hS);
    hoodBack.rotation.x = 0.34;
    hoodBack.castShadow = true;
    hoodGroup.add(hoodBack);
    const hoodRim = new THREE5.Mesh(new THREE5.TorusGeometry(0.072 * shW, 0.022 * hS, 14, 28), topMat);
    hoodRim.rotation.x = Math.PI / 2 + 0.24;
    hoodRim.scale.set(1.16, 1.08, 0.92);
    hoodRim.position.set(0, 0.014 * hS, -4e-3);
    hoodRim.castShadow = true;
    hoodGroup.add(hoodRim);
    const hoodInnerMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.topColor).multiplyScalar(0.45).getHexString()}`,
      roughness: 0.9
    });
    const hoodCavity = new THREE5.Mesh(new THREE5.TorusGeometry(0.062 * shW, 0.012 * hS, 10, 24), hoodInnerMat);
    hoodCavity.rotation.x = Math.PI / 2 + 0.22;
    hoodCavity.position.set(0, 0.018 * hS, -8e-3);
    hoodGroup.add(hoodCavity);
    const bustZ = 0.098 + chestAmt * 0.028;
    for (const side of [-1, 1]) {
      const eyelet = new THREE5.Mesh(new THREE5.TorusGeometry(45e-4, 14e-4, 8, 14), whiteMat);
      eyelet.position.set(side * 0.024, h * 0.87, 0.088);
      topOutfitGroup.add(eyelet);
      const strCurve = new THREE5.CatmullRomCurve3([
        new THREE5.Vector3(side * 0.024, h * 0.87, 0.09),
        new THREE5.Vector3(side * 0.028, h * 0.68, bustZ + 6e-3),
        new THREE5.Vector3(side * 0.025, h * 0.5, bustZ + 1e-3)
      ]);
      topOutfitGroup.add(new THREE5.Mesh(new THREE5.TubeGeometry(strCurve, 12, 38e-4, 8, false), topAccentMat));
      const aglet = new THREE5.Mesh(new THREE5.CylinderGeometry(42e-4, 38e-4, 0.014, 8), whiteMat);
      aglet.position.set(side * 0.025, h * 0.49, bustZ + 1e-3);
      topOutfitGroup.add(aglet);
    }
    const pocketMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.topColor).lerp(new THREE5.Color("#000000"), 0.05).getHexString()}`,
      roughness: 0.8
    });
    const pTopY = h * 0.34;
    const pBotY = h * 0.115;
    const pFrontZ = 0.094;
    const pocketShape = new THREE5.Shape();
    pocketShape.moveTo(-0.054 * waistW, pTopY);
    pocketShape.lineTo(0.054 * waistW, pTopY);
    pocketShape.lineTo(0.084 * hipW, pBotY + 0.018);
    pocketShape.lineTo(0.084 * hipW, pBotY);
    pocketShape.lineTo(-0.084 * hipW, pBotY);
    pocketShape.lineTo(-0.084 * hipW, pBotY + 0.018);
    pocketShape.closePath();
    const pocketGeo = new THREE5.ExtrudeGeometry(pocketShape, {
      depth: 0.015,
      bevelEnabled: true,
      bevelThickness: 4e-3,
      bevelSize: 4e-3,
      bevelSegments: 2
    });
    const pPos = pocketGeo.attributes.position;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      const pz = pPos.getZ(i);
      const bend = px * px * 1.45;
      pPos.setZ(i, pFrontZ - 6e-3 - bend + pz);
    }
    pocketGeo.computeVertexNormals();
    const pocketMesh = new THREE5.Mesh(pocketGeo, pocketMat);
    pocketMesh.castShadow = true;
    topOutfitGroup.add(pocketMesh);
    for (const side of [-1, 1]) {
      const slitPts = [
        new THREE5.Vector3(side * 0.055 * waistW, pTopY - 4e-3, pFrontZ + 6e-3),
        new THREE5.Vector3(side * 0.082 * hipW, pBotY + 0.02, pFrontZ - 4e-3)
      ];
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(slitPts), 6, 26e-4, 6, false), hoodInnerMat)
      );
    }
  } else if (params.topStyle === "blazer") {
    const thetaFromX = (px, py) => {
      const pRef = sampleGarmentSurface(py, Math.PI * 0.5, topChestMult, 0);
      return Math.asin(THREE5.MathUtils.clamp(px / Math.max(0.03, Math.abs(pRef.x)), -0.92, 0.92));
    };
    const sSegU = 10;
    const sSegV = 12;
    const sPos = [];
    const sIdx = [];
    for (let iv = 0; iv <= sSegV; iv++) {
      const v = iv / sSegV;
      const py = THREE5.MathUtils.lerp(h * 0.48, h * 0.96, v);
      const halfA = v < 0.55 ? THREE5.MathUtils.lerp(0.02, 0.36, v / 0.55) : THREE5.MathUtils.lerp(0.36, 0.46, (v - 0.55) / 0.45);
      for (let iu = 0; iu <= sSegU; iu++) {
        const theta = THREE5.MathUtils.lerp(-halfA, halfA, iu / sSegU);
        const p = sampleGarmentSurface(py, theta, topChestMult, 22e-4);
        sPos.push(p.x, p.y, p.z);
      }
    }
    const sStride = sSegU + 1;
    for (let iv = 0; iv < sSegV; iv++) {
      for (let iu = 0; iu < sSegU; iu++) {
        const a = iv * sStride + iu;
        sIdx.push(a, a + 1, a + sStride + 1, a, a + sStride + 1, a + sStride);
      }
    }
    const shirtGeo = new THREE5.BufferGeometry();
    shirtGeo.setAttribute("position", new THREE5.Float32BufferAttribute(sPos, 3));
    shirtGeo.setIndex(sIdx);
    shirtGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(shirtGeo, whiteMat));
    const shirtCollar = new THREE5.Mesh(new THREE5.TorusGeometry(0.048 * shW, 8e-3, 10, 24), whiteMat);
    shirtCollar.rotation.x = Math.PI / 2 + 0.14;
    shirtCollar.position.set(0, h * 0.955, -3e-3);
    topOutfitGroup.add(shirtCollar);
    for (const side of [-1, 1]) {
      const pTip = sampleGarmentSurface(h * 0.915, side * 0.24, topChestMult, 38e-4);
      const pTipUp = sampleGarmentSurface(h * 0.94, side * 0.24, topChestMult, 38e-4);
      const pTipDn = sampleGarmentSurface(h * 0.89, side * 0.24, topChestMult, 38e-4);
      const tipPitch = Math.atan2(pTipUp.z - pTipDn.z, pTipUp.y - pTipDn.y);
      const tip = new THREE5.Mesh(new THREE5.BoxGeometry(0.024 * shW, 0.024, 5e-3), whiteMat);
      tip.position.copy(pTip);
      tip.rotation.x = -tipPitch;
      tip.rotation.z = side * 0.44;
      tip.rotation.y = -side * 0.24;
      topOutfitGroup.add(tip);
    }
    if (isMale) {
      const pKnot = sampleGarmentSurface(h * 0.885, 0, topChestMult, 6e-3);
      const knot = new THREE5.Mesh(new THREE5.BoxGeometry(0.016, 0.016, 9e-3), topAccentMat);
      knot.position.copy(pKnot);
      topOutfitGroup.add(knot);
      const tSegV = 12;
      const tPos = [];
      const tIdx = [];
      for (let iv = 0; iv <= tSegV; iv++) {
        const v = iv / tSegV;
        const py = THREE5.MathUtils.lerp(h * 0.88, h * 0.48, v);
        const halfA = v < 0.82 ? THREE5.MathUtils.lerp(0.06, 0.13, v / 0.82) : THREE5.MathUtils.lerp(0.13, 5e-3, (v - 0.82) / 0.18);
        for (const th of [-halfA, halfA]) {
          const p = sampleGarmentSurface(py, th, topChestMult, 55e-4);
          tPos.push(p.x, p.y, p.z);
        }
      }
      for (let iv = 0; iv < tSegV; iv++) {
        const a = iv * 2;
        tIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
      const tieGeo = new THREE5.BufferGeometry();
      tieGeo.setAttribute("position", new THREE5.Float32BufferAttribute(tPos, 3));
      tieGeo.setIndex(tIdx);
      tieGeo.computeVertexNormals();
      topOutfitGroup.add(new THREE5.Mesh(tieGeo, topAccentMat));
    } else {
      const pRib = sampleGarmentSurface(h * 0.85, 0, topChestMult, 9e-3);
      const pRibUp = sampleGarmentSurface(h * 0.88, 0, topChestMult, 9e-3);
      const pRibDn = sampleGarmentSurface(h * 0.82, 0, topChestMult, 9e-3);
      const blazerBow = createChestRibbonBow(0.019, topAccentMat, 0.95);
      blazerBow.position.copy(pRib);
      blazerBow.rotation.x = -Math.atan2(pRibUp.z - pRibDn.z, pRibUp.y - pRibDn.y);
      topOutfitGroup.add(blazerBow);
    }
    const lapelMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.topColor).lerp(new THREE5.Color("#000000"), 0.08).getHexString()}`,
      roughness: 0.66,
      side: THREE5.DoubleSide
    });
    for (const side of [-1, 1]) {
      const lapelShape = new THREE5.Shape();
      lapelShape.moveTo(side * 0.044 * shW, h * 0.95);
      lapelShape.lineTo(side * 0.072 * shW, h * 0.87);
      lapelShape.lineTo(side * 0.066 * shW, h * 0.66);
      lapelShape.lineTo(side * 4e-3, h * 0.45);
      lapelShape.lineTo(side * 0.038 * shW, h * 0.72);
      lapelShape.closePath();
      const lapelGeo = new THREE5.ExtrudeGeometry(lapelShape, { depth: 45e-4, bevelEnabled: false });
      const lPos = lapelGeo.attributes.position;
      for (let i = 0; i < lPos.count; i++) {
        const px = lPos.getX(i);
        const py = lPos.getY(i);
        const pz = lPos.getZ(i);
        const th = thetaFromX(px, py);
        const pSurf = sampleGarmentSurface(py, th, topChestMult, 22e-4);
        lPos.setXYZ(i, pSurf.x, py, pSurf.z + pz);
      }
      lapelGeo.computeVertexNormals();
      const lapelMesh = new THREE5.Mesh(lapelGeo, lapelMat);
      lapelMesh.castShadow = true;
      topOutfitGroup.add(lapelMesh);
    }
    const bPlPos = [];
    const bPlIdx = [];
    for (let iv = 0; iv <= 8; iv++) {
      const py = THREE5.MathUtils.lerp(h * 0.44, h * 0.02, iv / 8);
      for (const th of [-0.06, 0.06]) {
        const p = sampleGarmentSurface(py, th, topChestMult, 14e-4);
        bPlPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < 8; iv++) {
      const a = iv * 2;
      bPlIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const bPlGeo = new THREE5.BufferGeometry();
    bPlGeo.setAttribute("position", new THREE5.Float32BufferAttribute(bPlPos, 3));
    bPlGeo.setIndex(bPlIdx);
    bPlGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(bPlGeo, lapelMat));
    for (let b = 0; b < 2; b++) {
      const py = h * (0.4 - b * 0.14);
      const pSurf = sampleGarmentSurface(py, 0.03, topChestMult, 1e-3);
      const pUp = sampleGarmentSurface(py + 0.012, 0.03, topChestMult, 1e-3);
      const pDn = sampleGarmentSurface(py - 0.012, 0.03, topChestMult, 1e-3);
      const slopeAngle = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE5.Mesh(new THREE5.CylinderGeometry(72e-4, 72e-4, 5e-3, 12), goldMat);
      btn.rotation.x = Math.PI / 2 - slopeAngle;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }
    addConformalPatch(h * 0.625, h * 0.655, 0.32, 0.64, topAccentMat, 24e-4, 6, 2);
    for (const side of [-1, 1]) {
      addConformalPatch(
        h * 0.12,
        h * 0.165,
        side > 0 ? 0.44 : -0.84,
        side > 0 ? 0.84 : -0.44,
        lapelMat,
        26e-4,
        6,
        2
      );
    }
    const wearingSkirt = params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "kneeSocksSkirt" || params.bottomStyle === "longSkirt";
    const skirtClear = wearingSkirt ? 0.022 : 0;
    const hemGeo = createPleatedSkirtGeometry(
      0.108 * waistW + garmentOffset + skirtClear * 0.4,
      0.126 * hipW + garmentOffset + skirtClear,
      0.14 * hipW + garmentOffset + skirtClear * 1.35,
      0.042,
      -0.068 * (isChibi ? 0.65 : 1),
      0
    );
    topOutfitGroup.add(new THREE5.Mesh(hemGeo, topMat));
  } else if (params.topStyle === "tunic") {
    const hasEquippedWaistBelt = params.bodyAccessory === "pouchBelt" || params.bodyAccessory === "travelerBag" || params.bodyAccessory === "adventurerGear";
    if (!hasEquippedWaistBelt) {
      const beltGeo = createOrganicTorsoGeometry(
        [
          { y: h * 0.08, rx: 0.097 * waistW, zFront: 0.07, zBack: 0.07 },
          { y: h * 0.2, rx: 0.093 * waistW, zFront: 0.068, zBack: 0.068 }
        ],
        32,
        0,
        garmentOffset + 4e-3
      );
      topOutfitGroup.add(new THREE5.Mesh(beltGeo, leatherMat));
      const pTunicBuckle = sampleGarmentSurface(h * 0.14, 0, topChestMult, 6e-3);
      const buckle = new THREE5.Mesh(new THREE5.BoxGeometry(0.036, 0.032, 0.01), goldMat);
      buckle.position.copy(pTunicBuckle);
      topOutfitGroup.add(buckle);
    }
    const wearingSkirt = params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "kneeSocksSkirt" || params.bottomStyle === "longSkirt";
    if (!wearingSkirt) {
      const tunicSkirt = createPleatedSkirtGeometry(
        0.106 * waistW + garmentOffset + 8e-3,
        0.138 * hipW + garmentOffset + 0.012,
        0.164 * hipW + garmentOffset + 0.014,
        h * 0.09,
        -0.14 * (isChibi ? 0.65 : 1),
        8
      );
      topOutfitGroup.add(new THREE5.Mesh(tunicSkirt, topMat));
    }
    const mantle = new THREE5.Mesh(new THREE5.TorusGeometry(0.068 * shW, 0.014, 10, 26), topAccentMat);
    mantle.rotation.x = Math.PI / 2 + 0.14;
    mantle.position.set(0, h * 0.95, -2e-3);
    mantle.scale.set(1.16, 0.85, 1);
    topOutfitGroup.add(mantle);
    const capeMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.72,
      side: THREE5.DoubleSide
    });
    const tSegU = 28;
    const tSegV = 8;
    const tPos = [];
    const tIdx = [];
    for (let iv = 0; iv <= tSegV; iv++) {
      const v = iv / tSegV;
      for (let iu = 0; iu <= tSegU; iu++) {
        const u = iu / tSegU;
        const theta = -Math.PI + u * Math.PI * 2;
        const absA = Math.abs(theta);
        const backPeak = Math.pow(absA / Math.PI, 1.5);
        const yTop = h * 0.955;
        const yBot = THREE5.MathUtils.lerp(h * 0.855, h * 0.66, backPeak);
        const py = THREE5.MathUtils.lerp(yTop, yBot, v);
        const p = sampleGarmentSurface(py, theta, topChestMult, 85e-4 + v * 3e-3);
        tPos.push(p.x, p.y, p.z);
      }
    }
    const tStride = tSegU + 1;
    for (let iv = 0; iv < tSegV; iv++) {
      for (let iu = 0; iu < tSegU; iu++) {
        const a = iv * tStride + iu;
        tIdx.push(a, a + 1, a + tStride + 1, a, a + tStride + 1, a + tStride);
      }
    }
    const capeGeo = new THREE5.BufferGeometry();
    capeGeo.setAttribute("position", new THREE5.Float32BufferAttribute(tPos, 3));
    capeGeo.setIndex(tIdx);
    capeGeo.computeVertexNormals();
    const cape = new THREE5.Mesh(capeGeo, capeMat);
    cape.castShadow = true;
    topOutfitGroup.add(cape);
  } else if (params.topStyle === "cloak") {
    const cloakMat = createCharMaterial(params.shading, {
      color: params.topColor,
      roughness: 0.78,
      side: THREE5.DoubleSide
    });
    const cloakTrimMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.66
    });
    const innerTunicMat = createCharMaterial(params.shading, {
      color: "#dfd0b8",
      roughness: 0.8
    });
    if (isMale) {
      const uSegs = 12;
      const vSegs = 12;
      const tPos = [];
      const tIdx = [];
      for (let iv = 0; iv <= vSegs; iv++) {
        const v = iv / vSegs;
        const py = THREE5.MathUtils.lerp(h * 0.16, h * 0.86, v);
        const halfA = THREE5.MathUtils.lerp(0.42, 0.34, v);
        for (let iu = 0; iu <= uSegs; iu++) {
          const theta = THREE5.MathUtils.lerp(-halfA, halfA, iu / uSegs);
          const p = sampleGarmentSurface(py, theta, topChestMult, 22e-4);
          tPos.push(p.x, p.y, p.z);
        }
      }
      const tStride = uSegs + 1;
      for (let iv = 0; iv < vSegs; iv++) {
        for (let iu = 0; iu < uSegs; iu++) {
          const a = iv * tStride + iu;
          tIdx.push(a, a + 1, a + tStride + 1, a, a + tStride + 1, a + tStride);
        }
      }
      const tunicGeo = new THREE5.BufferGeometry();
      tunicGeo.setAttribute("position", new THREE5.Float32BufferAttribute(tPos, 3));
      tunicGeo.setIndex(tIdx);
      tunicGeo.computeVertexNormals();
      topOutfitGroup.add(new THREE5.Mesh(tunicGeo, innerTunicMat));
      for (let l = 0; l < 3; l++) {
        const ly = h * (0.78 - l * 0.075);
        const pL = sampleGarmentSurface(ly + (l % 2 === 0 ? 4e-3 : -4e-3), -0.14, topChestMult, 32e-4);
        const pM = sampleGarmentSurface(ly, 0, topChestMult, 38e-4);
        const pR = sampleGarmentSurface(ly + (l % 2 === 0 ? -4e-3 : 4e-3), 0.14, topChestMult, 32e-4);
        const laceMesh = new THREE5.Mesh(
          new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3([pL, pM, pR]), 8, 22e-4, 6, false),
          cloakTrimMat
        );
        topOutfitGroup.add(laceMesh);
      }
    } else {
      const bowAnchor = sampleGarmentSurface(h * 0.84, 0, topChestMult, 8e-3);
      const bowUp = sampleGarmentSurface(h * 0.87, 0, topChestMult, 8e-3);
      const bowDn = sampleGarmentSurface(h * 0.81, 0, topChestMult, 8e-3);
      const cloakBow = createChestRibbonBow(0.021, cloakTrimMat, 1);
      cloakBow.position.copy(bowAnchor);
      cloakBow.rotation.x = -Math.atan2(bowUp.z - bowDn.z, bowUp.y - bowDn.y);
      topOutfitGroup.add(cloakBow);
    }
    const hasLongHairCloak = params.hairStyle === "long" || params.hairStyle === "sidewave";
    const hoodBack = new THREE5.Mesh(new THREE5.SphereGeometry(0.088 * (isChibi ? 0.9 : 1), 22, 16), cloakMat);
    hoodBack.scale.set(1.2 * shW, hasLongHairCloak ? 0.44 : 0.56, hasLongHairCloak ? 0.44 : 0.82);
    hoodBack.position.set(0, h * 0.92, hasLongHairCloak ? -0.032 : -0.048);
    hoodBack.rotation.x = 0.24;
    topOutfitGroup.add(hoodBack);
    const cowl = new THREE5.Mesh(new THREE5.TorusGeometry(0.082 * shW, 0.023, 12, 28), cloakMat);
    cowl.rotation.x = Math.PI / 2 + 0.18;
    cowl.position.set(0, h * 0.91, -2e-3);
    cowl.scale.set(1.14, 0.9, 1);
    topOutfitGroup.add(cowl);
    const cloakLen = isChibi ? h + thighLen + shinLen * 0.72 : h + thighLen + shinLen * 0.62;
    const cloakGeo = new THREE5.CylinderGeometry(
      0.118 * shW,
      (isChibi ? 0.275 : 0.34) * shW,
      cloakLen,
      28,
      6,
      true,
      Math.PI * 0.38,
      Math.PI * 1.24
    );
    const cPos = cloakGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cy = cPos.getY(i);
      const cz = cPos.getZ(i);
      const t = 0.5 - cy / cloakLen;
      const ang = Math.atan2(cx, cz);
      const wave = 1 + Math.sin(ang * 7) * 0.05 * t;
      cPos.setXYZ(i, cx * wave, cy, cz * wave);
    }
    cloakGeo.computeVertexNormals();
    const cloakMesh = new THREE5.Mesh(cloakGeo, cloakMat);
    cloakMesh.position.set(0, h * 0.91 - cloakLen * 0.5, -0.012);
    cloakMesh.castShadow = true;
    cloakMesh.receiveShadow = true;
    topOutfitGroup.add(cloakMesh);
  } else if (params.topStyle === "cardigan") {
    const vSegV = 12;
    const vPos = [];
    const vIdx = [];
    for (let iv = 0; iv <= vSegV; iv++) {
      const f = iv / vSegV;
      const py = THREE5.MathUtils.lerp(h * 0.56, h * 0.96, f);
      const halfTh = THREE5.MathUtils.lerp(0.02, 0.34, Math.pow(f, 0.88));
      for (let iu = 0; iu <= 6; iu++) {
        const th = THREE5.MathUtils.lerp(-halfTh, halfTh, iu / 6);
        const p = sampleGarmentSurface(py, th, topChestMult, 18e-4);
        vPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < vSegV; iv++) {
      for (let iu = 0; iu < 6; iu++) {
        const a = iv * 7 + iu;
        vIdx.push(a, a + 1, a + 8, a, a + 8, a + 7);
      }
    }
    const vGeo = new THREE5.BufferGeometry();
    vGeo.setAttribute("position", new THREE5.Float32BufferAttribute(vPos, 3));
    vGeo.setIndex(vIdx);
    vGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(vGeo, whiteMat));
    const shirtCollar = new THREE5.Mesh(new THREE5.TorusGeometry(0.05 * shW, 9e-3, 8, 22), whiteMat);
    shirtCollar.rotation.x = Math.PI / 2 + 0.14;
    shirtCollar.position.set(0, h * 0.96, -4e-3);
    topOutfitGroup.add(shirtCollar);
    for (const side of [-1, 1]) {
      const edgePts = [];
      for (let k = 0; k <= 10; k++) {
        const f = k / 10;
        const py = THREE5.MathUtils.lerp(h * 0.56, h * 0.955, f);
        const th = side * THREE5.MathUtils.lerp(0.03, 0.35, Math.pow(f, 0.88));
        edgePts.push(sampleGarmentSurface(py, th, topChestMult, 38e-4));
      }
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(edgePts), 14, 48e-4, 6, false), topAccentMat)
      );
    }
    if (isMale) {
      const tiePts = [];
      for (let k = 0; k <= 8; k++) {
        const py = THREE5.MathUtils.lerp(h * 0.91, h * 0.56, k / 8);
        tiePts.push(sampleGarmentSurface(py, 0, topChestMult, 42e-4));
      }
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(tiePts), 12, 9e-3, 6, false), topAccentMat)
      );
    } else {
      const pBow = sampleGarmentSurface(h * 0.84, 0, topChestMult, 55e-4);
      const bow = createChestRibbonBow(0.023, topAccentMat, 0.85);
      bow.position.copy(pBow);
      topOutfitGroup.add(bow);
    }
    for (let b = 0; b < 4; b++) {
      const py = THREE5.MathUtils.lerp(h * 0.5, h * 0.14, b / 3);
      const pSurf = sampleGarmentSurface(py, 0, topChestMult, 2e-3);
      const pUp = sampleGarmentSurface(py + 0.012, 0, topChestMult, 2e-3);
      const pDn = sampleGarmentSurface(py - 0.012, 0, topChestMult, 2e-3);
      const slope = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE5.Mesh(new THREE5.CylinderGeometry(55e-4, 55e-4, 4e-3, 10), goldMat);
      btn.rotation.x = Math.PI / 2 - slope;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }
  } else if (params.topStyle === "jacket") {
    const silverMat = createCharMaterial(params.shading, { color: "#d4dce8", roughness: 0.22, metalness: 0.82 });
    const innerMat = createCharMaterial(params.shading, { color: params.topAccentColor, roughness: 0.72 });
    addConformalPatch(h * 0.06, h * 0.93, -0.22, 0.22, innerMat, 14e-4, 8, 12);
    const standCollar = new THREE5.Mesh(
      new THREE5.CylinderGeometry(0.056 * shW, 0.062 * shW, 0.036, 22, 1, true, Math.PI * 0.22, Math.PI * 1.56),
      topMat
    );
    standCollar.position.set(0, h * 0.96, -4e-3);
    standCollar.material = topMat.clone();
    standCollar.material.side = THREE5.DoubleSide;
    topOutfitGroup.add(standCollar);
    for (const side of [-1, 1]) {
      const zipPts = [];
      for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        const py = THREE5.MathUtils.lerp(h * 0.06, h * 0.93, f);
        const th = side * (0.22 + (f > 0.78 ? (f - 0.78) * 0.55 : 0));
        zipPts.push(sampleGarmentSurface(py, th, topChestMult, 45e-4));
      }
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(zipPts), 18, 38e-4, 6, false), silverMat)
      );
    }
    addConformalPatch(h * 0.62, h * 0.645, 0.34, 0.64, silverMat, 3e-3, 6, 2);
  } else if (params.topStyle === "maid") {
    const peterPan = new THREE5.Mesh(new THREE5.TorusGeometry(0.056 * shW, 0.011, 10, 26), whiteMat);
    peterPan.rotation.x = Math.PI / 2 + 0.22;
    peterPan.position.set(0, h * 0.93, 4e-3);
    peterPan.scale.set(1.16, 0.92, 0.68);
    topOutfitGroup.add(peterPan);
    addConformalPatch(h * 0.08, h * 0.76, -0.34, 0.34, whiteMat, 26e-4, 8, 10);
    for (const side of [-1, 1]) {
      const strapPts = [];
      for (let k = 0; k <= 16; k++) {
        const s = k / 16;
        const py = THREE5.MathUtils.lerp(h * 0.14, h * 0.93, Math.sin(s * Math.PI));
        const th = side * THREE5.MathUtils.lerp(0.35, Math.PI - 0.38, s);
        strapPts.push(sampleGarmentSurface(py, th, topChestMult, 46e-4));
      }
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(strapPts), 22, 75e-4, 8, false), whiteMat)
      );
    }
    const pMaidBow = sampleGarmentSurface(h * 0.84, 0, topChestMult, 6e-3);
    const maidBow = createChestRibbonBow(0.025, topAccentMat, 0.95);
    maidBow.position.copy(pMaidBow);
    topOutfitGroup.add(maidBow);
    const pBackBow = sampleGarmentSurface(h * 0.14, Math.PI, topChestMult, 0.014);
    const backBow = createChestRibbonBow(0.042, whiteMat, 1.35);
    backBow.position.copy(pBackBow);
    backBow.rotation.y = Math.PI;
    topOutfitGroup.add(backBow);
  } else if (params.topStyle === "kimono") {
    for (const side of [-1, 1]) {
      const collarPts = [];
      const innerPts = [];
      for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        const py = THREE5.MathUtils.lerp(h * 0.34, h * 0.96, f);
        const th = side > 0 ? THREE5.MathUtils.lerp(-0.18, 0.38, Math.pow(f, 0.85)) : THREE5.MathUtils.lerp(0.14, -0.38, Math.pow(f, 0.85));
        const extra = side > 0 ? 48e-4 : 36e-4;
        collarPts.push(sampleGarmentSurface(py, th, topChestMult, extra));
        innerPts.push(sampleGarmentSurface(py, th * 0.84, topChestMult, extra - 8e-4));
      }
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(collarPts), 16, 95e-4, 8, false), topAccentMat)
      );
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(innerPts), 16, 65e-4, 8, false), whiteMat)
      );
    }
    const backColPts = [];
    for (let k = 0; k <= 14; k++) {
      const th = THREE5.MathUtils.lerp(0.38, Math.PI * 2 - 0.38, k / 14);
      backColPts.push(sampleGarmentSurface(h * 0.94, th, topChestMult, 55e-4));
    }
    topOutfitGroup.add(
      new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(backColPts), 18, 9e-3, 8, false), topAccentMat)
    );
    const obiBot = h * 0.05;
    const obiTop = h * 0.36;
    const obiSegU = 36;
    const obiPos = [];
    const obiIdx = [];
    for (let iv = 0; iv <= 4; iv++) {
      const py = THREE5.MathUtils.lerp(obiBot, obiTop, iv / 4);
      for (let iu = 0; iu <= obiSegU; iu++) {
        const th = iu / obiSegU * Math.PI * 2;
        const p = sampleGarmentSurface(py, th, topChestMult, 75e-4);
        obiPos.push(p.x, p.y, p.z);
      }
    }
    const oStr = obiSegU + 1;
    for (let iv = 0; iv < 4; iv++) {
      for (let iu = 0; iu < obiSegU; iu++) {
        const a = iv * oStr + iu;
        obiIdx.push(a, a + 1, a + oStr + 1, a, a + oStr + 1, a + oStr);
      }
    }
    const obiGeo = new THREE5.BufferGeometry();
    obiGeo.setAttribute("position", new THREE5.Float32BufferAttribute(obiPos, 3));
    obiGeo.setIndex(obiIdx);
    obiGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE5.Mesh(obiGeo, topAccentMat));
    const cordPts = [];
    for (let iu = 0; iu <= 32; iu++) {
      cordPts.push(sampleGarmentSurface((obiBot + obiTop) * 0.5, iu / 32 * Math.PI * 2, topChestMult, 0.0115));
    }
    topOutfitGroup.add(
      new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(cordPts, true), 36, 4e-3, 6, true), goldMat)
    );
    const pObiBack = sampleGarmentSurface((obiBot + obiTop) * 0.5, Math.PI, topChestMult, 0.022);
    const obiKnot = isMale ? new THREE5.Mesh(new THREE5.BoxGeometry(0.085 * waistW, 0.068, 0.028), topAccentMat) : createChestRibbonBow(0.048, topAccentMat, 1.25);
    obiKnot.position.copy(pObiBack);
    if (!isMale) obiKnot.rotation.y = Math.PI;
    topOutfitGroup.add(obiKnot);
  } else if (params.topStyle === "china") {
    const standCollar = new THREE5.Mesh(new THREE5.CylinderGeometry(0.049 * shW, 0.055 * shW, 0.032, 24), topMat);
    standCollar.position.set(0, h * 0.96, -4e-3);
    topOutfitGroup.add(standCollar);
    const collarRim = new THREE5.Mesh(new THREE5.TorusGeometry(0.05 * shW, 38e-4, 8, 24), goldMat);
    collarRim.rotation.x = Math.PI / 2;
    collarRim.position.set(0, h * 0.995, -4e-3);
    topOutfitGroup.add(collarRim);
    const diagPts = [];
    for (let k = 0; k <= 12; k++) {
      const f = k / 12;
      const py = f < 0.45 ? THREE5.MathUtils.lerp(h * 0.92, h * 0.72, f / 0.45) : THREE5.MathUtils.lerp(h * 0.72, h * 0.08, (f - 0.45) / 0.55);
      const th = f < 0.45 ? THREE5.MathUtils.lerp(0, 0.62, Math.pow(f / 0.45, 0.85)) : 0.62;
      diagPts.push(sampleGarmentSurface(py, th, topChestMult, 35e-4));
    }
    topOutfitGroup.add(
      new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(diagPts), 20, 38e-4, 6, false), topAccentMat)
    );
    const frogFracs = [0.08, 0.26, 0.44, 0.68];
    for (const f of frogFracs) {
      const py = f < 0.45 ? THREE5.MathUtils.lerp(h * 0.92, h * 0.72, f / 0.45) : THREE5.MathUtils.lerp(h * 0.72, h * 0.08, (f - 0.45) / 0.55);
      const th = f < 0.45 ? THREE5.MathUtils.lerp(0, 0.62, Math.pow(f / 0.45, 0.85)) : 0.62;
      const pFrog = sampleGarmentSurface(py, th, topChestMult, 52e-4);
      const bar = new THREE5.Mesh(new THREE5.CapsuleGeometry(28e-4, 0.016, 4, 8), goldMat);
      bar.rotation.z = Math.PI / 2;
      bar.rotation.y = th;
      bar.position.copy(pFrog);
      topOutfitGroup.add(bar);
    }
  } else if (params.topStyle === "armor") {
    const steelMat = createCharMaterial(params.shading, {
      color: params.topColor,
      roughness: 0.24,
      metalness: 0.78,
      side: THREE5.DoubleSide
    });
    const trimMetalMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.22,
      metalness: 0.85,
      side: THREE5.DoubleSide
    });
    addConformalPatch(h * 0.34, h * 0.88, -Math.PI * 0.48, Math.PI * 0.48, steelMat, 55e-4, 16, 10);
    addConformalPatch(h * 0.34, h * 0.88, Math.PI * 0.52, Math.PI * 1.48, steelMat, 55e-4, 16, 10);
    const gorgetPts = [];
    for (let k = 0; k <= 18; k++) {
      gorgetPts.push(sampleGarmentSurface(h * 0.89, -Math.PI * 0.48 + k / 18 * Math.PI * 0.96, topChestMult, 75e-4));
    }
    topOutfitGroup.add(
      new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(gorgetPts), 22, 55e-4, 8, false), trimMetalMat)
    );
    for (const side of [-1, 1]) {
      const crestPts = [
        sampleGarmentSurface(h * 0.56, 0, topChestMult, 8e-3),
        sampleGarmentSurface(h * 0.66, side * 0.22, topChestMult, 8e-3),
        sampleGarmentSurface(h * 0.78, side * 0.42, topChestMult, 8e-3)
      ];
      topOutfitGroup.add(
        new THREE5.Mesh(new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(crestPts), 12, 45e-4, 6, false), trimMetalMat)
      );
      const pPauldron = sampleGarmentSurface(h * 0.84, side * Math.PI * 0.5, topChestMult, 0.016);
      const pauldron = new THREE5.Mesh(
        new THREE5.SphereGeometry(0.056 * shW, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
        steelMat
      );
      pauldron.scale.set(1.08, 0.82, 1.12);
      pauldron.position.set(pPauldron.x + side * 0.012, pPauldron.y + 0.01, -4e-3);
      pauldron.rotation.z = -side * 0.42;
      pauldron.castShadow = true;
      topOutfitGroup.add(pauldron);
      const pauldronRim = new THREE5.Mesh(
        new THREE5.TorusGeometry(0.055 * shW, 42e-4, 8, 22, Math.PI * 1.1),
        trimMetalMat
      );
      pauldronRim.position.copy(pauldron.position);
      pauldronRim.rotation.x = Math.PI / 2;
      pauldronRim.rotation.y = side * 0.42;
      topOutfitGroup.add(pauldronRim);
    }
    addConformalPatch(h * 0.06, h * 0.24, -Math.PI, Math.PI, trimMetalMat, 5e-3, 24, 3);
  }
  if (params.bodyAccessory === "scarf") {
    const scarfMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || params.accessoryColor,
      roughness: 0.86
    });
    const wrap1 = new THREE5.Mesh(new THREE5.TorusGeometry(0.062 * shW, 0.018, 12, 28), scarfMat);
    wrap1.rotation.x = Math.PI / 2 + 0.14;
    wrap1.position.set(0, h * 0.945, 2e-3);
    wrap1.scale.set(1.12, 1, 1.15);
    wrap1.castShadow = true;
    torso.add(wrap1);
    const wrap2 = new THREE5.Mesh(new THREE5.TorusGeometry(0.068 * shW, 0.016, 12, 28), scarfMat);
    wrap2.rotation.x = Math.PI / 2 + 0.22;
    wrap2.position.set(0, h * 0.895, 6e-3);
    wrap2.scale.set(1.15, 0.98, 1.05);
    wrap2.castShadow = true;
    torso.add(wrap2);
    const tSegV = 12;
    const tPos = [];
    const tIdx = [];
    for (let iv = 0; iv <= tSegV; iv++) {
      const f = iv / tSegV;
      const py = THREE5.MathUtils.lerp(h * 0.88, h * 0.22, f);
      const thMid = 0.24 + Math.sin(f * Math.PI * 0.8) * 0.06;
      const halfW = THREE5.MathUtils.lerp(0.14, 0.18, f);
      for (let iu = 0; iu <= 4; iu++) {
        const th = THREE5.MathUtils.lerp(thMid - halfW, thMid + halfW, iu / 4);
        const p = sampleGarmentSurface(py, th, topChestMult, 0.012 + Math.sin(f * Math.PI) * 3e-3);
        tPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < tSegV; iv++) {
      for (let iu = 0; iu < 4; iu++) {
        const a = iv * 5 + iu;
        tIdx.push(a, a + 1, a + 6, a, a + 6, a + 5);
      }
    }
    const tailGeo = new THREE5.BufferGeometry();
    tailGeo.setAttribute("position", new THREE5.Float32BufferAttribute(tPos, 3));
    tailGeo.setIndex(tIdx);
    tailGeo.computeVertexNormals();
    const tailMat = scarfMat.clone();
    tailMat.side = THREE5.DoubleSide;
    torso.add(new THREE5.Mesh(tailGeo, tailMat));
  } else if (params.bodyAccessory === "angelWings") {
    const wingMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || "#f8fafc",
      roughness: 0.48,
      metalness: 0.08,
      side: THREE5.DoubleSide
    });
    const wScale = isChibi ? 0.72 : 1;
    const pWingRoot = sampleGarmentSurface(h * 0.74, Math.PI, topChestMult, 0.01);
    for (const side of [-1, 1]) {
      const wingGroup = new THREE5.Group();
      wingGroup.position.set(side * 0.032 * shW, pWingRoot.y, pWingRoot.z - 6e-3);
      wingGroup.rotation.order = "YXZ";
      wingGroup.rotation.set(0.08, -side * 0.36, -side * 0.12);
      torso.add(wingGroup);
      const tiers = [
        { count: 7, lenBase: 0.28, lenStep: -0.022, w: 0.026, yOff: 0.04, zOff: 0, angStart: 0.48, angEnd: -0.95 },
        { count: 6, lenBase: 0.21, lenStep: -0.016, w: 0.024, yOff: 0.02, zOff: 0.01, angStart: 0.38, angEnd: -0.82 },
        { count: 5, lenBase: 0.14, lenStep: -0.01, w: 0.022, yOff: 5e-3, zOff: 0.018, angStart: 0.28, angEnd: -0.68 }
      ];
      for (const tier of tiers) {
        for (let i = 0; i < tier.count; i++) {
          const f = i / Math.max(1, tier.count - 1);
          const fLen = (tier.lenBase + i * tier.lenStep) * wScale;
          const fShape = new THREE5.Shape();
          const fw = tier.w * wScale;
          fShape.moveTo(0, 0);
          fShape.quadraticCurveTo(side * fLen * 0.48, fw * 0.65, side * fLen, 0);
          fShape.quadraticCurveTo(side * fLen * 0.48, -fw * 0.45, 0, 0);
          const fGeo = new THREE5.ExtrudeGeometry(fShape, { depth: 4e-3 * wScale, bevelEnabled: false });
          const feather = new THREE5.Mesh(fGeo, wingMat);
          feather.position.set(side * (0.018 + f * 0.024) * wScale, tier.yOff * wScale - f * 0.045 * wScale, tier.zOff * wScale);
          feather.rotation.z = side * THREE5.MathUtils.lerp(tier.angStart, tier.angEnd, f);
          feather.rotation.y = -side * (0.12 + f * 0.16);
          feather.castShadow = true;
          wingGroup.add(feather);
        }
      }
    }
  } else if (params.bodyAccessory === "cape" && params.topStyle !== "cloak") {
    const capeMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || params.accessoryColor,
      roughness: 0.72,
      side: THREE5.DoubleSide
    });
    const hasFlaredSkirt = params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "kneeSocksSkirt" || params.bottomStyle === "longSkirt";
    const capeTopY = h * 0.945;
    const capeBotY = -(thighLen + shinLen * (isChibi ? 0.54 : 0.44));
    const uSegs = 28;
    const vSegs = 22;
    const cPos = [];
    const cUvs = [];
    const cIdx = [];
    const isThickUpper = params.topStyle === "sweater" || params.topStyle === "hoodie" || params.topStyle === "sailor" || params.topStyle === "blazer";
    const baseCapeOff = isThickUpper ? 0.011 : 8e-3;
    const waistSample = (theta) => sampleGarmentSurface(0, theta, topChestMult, baseCapeOff);
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const py = THREE5.MathUtils.lerp(capeTopY, capeBotY, v);
      const halfSpan = v < 0.24 ? THREE5.MathUtils.lerp(Math.PI * 0.36, Math.PI * 0.42, v / 0.24) : THREE5.MathUtils.lerp(Math.PI * 0.42, Math.PI * 0.45, (v - 0.24) / 0.76);
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const theta = Math.PI - halfSpan + u * (halfSpan * 2);
        const fold = Math.sin(u * Math.PI * 5) * 3e-3 * Math.pow(v, 1.3);
        if (py >= 0.025) {
          const shZone = Math.exp(-Math.pow((py - h * 0.82) / (h * 0.16), 2));
          const p = sampleGarmentSurface(py, theta, topChestMult, baseCapeOff + fold * 0.25);
          cPos.push(p.x, p.y, p.z - shZone * 6e-3);
        } else {
          const wP = waistSample(theta);
          const belowT = THREE5.MathUtils.clamp((0.025 - py) / Math.max(0.05, 0.025 - capeBotY), 0, 1);
          const skirtRamp = Math.min(1, (0.025 - py) / (isChibi ? 0.14 : 0.2));
          const skirtEase = skirtRamp * skirtRamp * (3 - 2 * skirtRamp);
          const skirtBackExtra = hasFlaredSkirt ? params.bottomStyle === "longSkirt" ? 0.045 * skirtEase + 0.068 * belowT : 0.044 * skirtEase + 0.012 * belowT : 0.012 * belowT;
          const xFlare = 1 + (hasFlaredSkirt ? 0.24 * skirtEase + 0.12 * belowT : 0.08 * belowT);
          const px = wP.x * xFlare;
          const pz = wP.z - skirtBackExtra - Math.abs(fold);
          cPos.push(px, py, pz);
        }
        cUvs.push(u, 1 - v);
      }
    }
    const stride = uSegs + 1;
    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        const a = iv * stride + iu;
        cIdx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
      }
    }
    const capeGeo = new THREE5.BufferGeometry();
    capeGeo.setAttribute("position", new THREE5.Float32BufferAttribute(cPos, 3));
    capeGeo.setAttribute("uv", new THREE5.Float32BufferAttribute(cUvs, 2));
    capeGeo.setIndex(cIdx);
    capeGeo.computeVertexNormals();
    const capeMesh = new THREE5.Mesh(capeGeo, capeMat);
    capeMesh.name = "AccessoryCape";
    capeMesh.castShadow = true;
    capeMesh.receiveShadow = true;
    torso.add(capeMesh);
    const strapPts = [];
    for (let i = 0; i <= 20; i++) {
      const theta = -Math.PI + i / 20 * Math.PI * 2;
      strapPts.push(sampleGarmentSurface(h * 0.94, theta, topChestMult, 0.012));
    }
    const capeCollar = new THREE5.Mesh(
      new THREE5.TubeGeometry(new THREE5.CatmullRomCurve3(strapPts, true), 32, 45e-4, 6, true),
      capeMat
    );
    torso.add(capeCollar);
    const claspPos = sampleGarmentSurface(h * 0.935, 0, topChestMult, 0.015);
    const capeClasp = new THREE5.Mesh(new THREE5.SphereGeometry(85e-4, 12, 10), goldMat);
    capeClasp.scale.set(1.2, 0.9, 0.6);
    capeClasp.position.copy(claspPos);
    torso.add(capeClasp);
  } else if (params.bodyAccessory !== "none") {
    const accGroup = new THREE5.Group();
    accGroup.name = "TravelerBag";
    torso.add(accGroup);
    const accLeatherMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || "#5a3520",
      roughness: 0.6
    });
    const accLeatherDarkMat = createCharMaterial(params.shading, {
      color: `#${new THREE5.Color(params.bodyAccessoryColor || "#5a3520").multiplyScalar(0.72).getHexString()}`,
      roughness: 0.64
    });
    const isBlazer = params.topStyle === "blazer";
    const isCuffedWaist = params.topStyle === "hoodie" || params.topStyle === "sweater" || params.topStyle === "tshirt";
    const wearingAnySkirt = params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "frillSkirt" || params.bottomStyle === "slitSkirt" || params.bottomStyle === "kneeSocksSkirt" || params.bottomStyle === "longSkirt" || params.bottomStyle === "hakama";
    const beltYBot = isBlazer ? h * 0.095 : h * 0.035;
    const beltYTop = beltYBot + h * 0.115;
    const beltYMid = (beltYBot + beltYTop) * 0.5;
    const beltExtraOff = isBlazer ? 0.011 + (wearingAnySkirt ? 8e-3 : 0) : isCuffedWaist ? 9e-3 : 5e-3;
    const bSegU = 36;
    const bPos = [];
    const bIdx = [];
    for (let iv = 0; iv <= 1; iv++) {
      const py = iv === 0 ? beltYBot : beltYTop;
      const off = beltExtraOff + (iv === 0 ? 15e-4 : 0);
      for (let iu = 0; iu <= bSegU; iu++) {
        const theta = iu / bSegU * Math.PI * 2;
        const p = sampleGarmentSurface(py, theta, topChestMult, off);
        bPos.push(p.x, p.y, p.z);
      }
    }
    const bStride = bSegU + 1;
    for (let iu = 0; iu < bSegU; iu++) {
      bIdx.push(iu, iu + 1, iu + bStride + 1, iu, iu + bStride + 1, iu + bStride);
    }
    const beltGeo = new THREE5.BufferGeometry();
    beltGeo.setAttribute("position", new THREE5.Float32BufferAttribute(bPos, 3));
    beltGeo.setIndex(bIdx);
    beltGeo.computeVertexNormals();
    const beltMesh = new THREE5.Mesh(beltGeo, accLeatherMat);
    beltMesh.castShadow = true;
    accGroup.add(beltMesh);
    const pBuckle = sampleGarmentSurface(beltYMid, 0, topChestMult, beltExtraOff + 4e-3);
    const buckleFrame = new THREE5.Mesh(new THREE5.BoxGeometry(0.036, 0.032, 8e-3), goldMat);
    buckleFrame.position.copy(pBuckle);
    accGroup.add(buckleFrame);
    const buckleInner = new THREE5.Mesh(new THREE5.BoxGeometry(0.02, 0.016, 0.01), accLeatherDarkMat);
    buckleInner.position.set(pBuckle.x, pBuckle.y, pBuckle.z + 1e-3);
    accGroup.add(buckleInner);
    const bucklePin = new THREE5.Mesh(new THREE5.BoxGeometry(0.016, 4e-3, 0.011), goldMat);
    bucklePin.position.set(pBuckle.x - 4e-3, pBuckle.y, pBuckle.z + 2e-3);
    accGroup.add(bucklePin);
    const pScale = isChibi ? 0.88 : 1.05;
    const makeLeatherPouch = (pw, ph, pd) => {
      const pg = new THREE5.Group();
      const body = new THREE5.Mesh(new THREE5.BoxGeometry(pw, ph, pd), accLeatherMat);
      body.castShadow = true;
      pg.add(body);
      const flap = new THREE5.Mesh(new THREE5.BoxGeometry(pw * 1.06, ph * 0.44, pd * 1.12), accLeatherDarkMat);
      flap.position.set(0, ph * 0.3, pd * 0.04);
      flap.rotation.x = 0.08;
      flap.castShadow = true;
      pg.add(flap);
      const strap = new THREE5.Mesh(new THREE5.BoxGeometry(pw * 0.24, ph * 0.52, pd * 0.25), accLeatherMat);
      strap.position.set(0, ph * 0.08, pd * 0.54);
      pg.add(strap);
      const stud = new THREE5.Mesh(new THREE5.CylinderGeometry(55e-4 * pScale, 55e-4 * pScale, 6e-3, 10), goldMat);
      stud.rotation.x = Math.PI / 2;
      stud.position.set(0, ph * 0.02, pd * 0.62);
      pg.add(stud);
      return pg;
    };
    const isLongSkirt = params.bottomStyle === "longSkirt";
    const isMiniSkirt = params.bottomStyle === "miniSkirt";
    const isAnySkirt = wearingAnySkirt;
    const isTunicFlare = params.topStyle === "tunic" && !isAnySkirt;
    const sampleLowerLineX = (pyTorso) => {
      const pBase = sampleGarmentSurface(Math.max(-0.01, pyTorso), Math.PI * 0.5, topChestMult, beltExtraOff);
      let rOut = Math.abs(pBase.x);
      const yHips = pyTorso + 0.02;
      const evalSkirtR = (wR, hR, hemR, topY, skLen) => {
        const t = THREE5.MathUtils.clamp((topY - yHips) / Math.max(0.05, skLen), 0, 1);
        return t < 0.38 ? THREE5.MathUtils.lerp(wR, hR, Math.pow(t / 0.38, 1.12)) : THREE5.MathUtils.lerp(hR, hemR, Math.pow((t - 0.38) / 0.62, 1.06));
      };
      if (isLongSkirt) {
        const skLen = (thighLen + shinLen - (isChibi ? 0.015 : 0.035)) * 0.62;
        const rSk = evalSkirtR(
          0.105 * waistW + 0.011,
          0.138 * hipW + 0.013,
          (isChibi ? 0.196 : 0.235) * hipW,
          0.052,
          skLen
        );
        rOut = Math.max(rOut, rSk);
      } else if (isAnySkirt) {
        const skLen = isMiniSkirt ? isChibi ? 0.145 : 0.21 : isChibi ? 0.195 : 0.3;
        const rSk = evalSkirtR(
          0.102 * waistW + 8e-3,
          0.124 * hipW + 9e-3,
          (isChibi ? isMiniSkirt ? 0.148 : 0.16 : isMiniSkirt ? 0.168 : 0.184) * hipW + 0.01,
          0.048,
          skLen
        );
        rOut = Math.max(rOut, rSk);
      } else if (isTunicFlare) {
        const u = THREE5.MathUtils.clamp((0.04 - pyTorso) / 0.16, 0, 1);
        rOut = Math.max(rOut, THREE5.MathUtils.lerp(0.11 * waistW, 0.145 * hipW, u));
      }
      return rOut;
    };
    const pouchTilt = isLongSkirt ? 0.24 : isAnySkirt ? 0.2 : isTunicFlare ? 0.16 : 0.05;
    const p1d = 0.026 * pScale;
    const pPouch1 = sampleGarmentSurface(beltYMid - 0.01, 0.62, topChestMult, beltExtraOff + p1d * 0.46);
    const pouch1 = makeLeatherPouch(0.048 * pScale, 0.056 * pScale, p1d);
    pouch1.position.copy(pPouch1);
    pouch1.rotation.order = "YXZ";
    pouch1.rotation.set(-pouchTilt * 0.85, 0.62, 0);
    accGroup.add(pouch1);
    const p2d = 0.03 * pScale;
    const pPouch2 = sampleGarmentSurface(beltYBot - 4e-3, 1.24, topChestMult, beltExtraOff + p2d * 0.46);
    const pouch2 = makeLeatherPouch(0.052 * pScale, 0.064 * pScale, p2d);
    pouch2.position.copy(pPouch2);
    pouch2.rotation.order = "YXZ";
    pouch2.rotation.set(-pouchTilt, 1.24, 0);
    accGroup.add(pouch2);
    if (params.bodyAccessory === "pouchBelt") {
      const p3d = 0.028 * pScale;
      const pPouch3 = sampleGarmentSurface(beltYMid - 8e-3, -0.95, topChestMult, beltExtraOff + p3d * 0.46);
      const pouch3 = makeLeatherPouch(0.052 * pScale, 0.062 * pScale, p3d);
      pouch3.position.copy(pPouch3);
      pouch3.rotation.order = "YXZ";
      pouch3.rotation.set(-pouchTilt, -0.95, 0);
      accGroup.add(pouch3);
    }
    if (params.bodyAccessory === "travelerBag" || params.bodyAccessory === "adventurerGear") {
      const bagH = 0.086 * pScale;
      const bagD = 0.038 * pScale;
      const bagY = isChibi ? -0.028 : -0.038;
      const rTop = sampleLowerLineX(bagY + bagH * 0.45);
      const rMid = sampleLowerLineX(bagY);
      const rBot = sampleLowerLineX(bagY - bagH * 0.45);
      const bagTilt = THREE5.MathUtils.clamp(Math.atan2(rBot - rTop, bagH * 0.9), 0.04, 0.34);
      const bagYaw = -Math.PI * 0.48;
      const bagOutX = rMid + bagD * 0.42 * Math.cos(bagTilt) - 4e-3;
      const bagX = -bagOutX;
      const bagZ = 6e-3;
      const bagMat = params.bodyAccessory === "adventurerGear" ? accLeatherMat : satchelMat;
      const bagGroup = new THREE5.Group();
      bagGroup.position.set(bagX, bagY, bagZ);
      bagGroup.rotation.order = "YXZ";
      bagGroup.rotation.set(-bagTilt, bagYaw, 0);
      bagGroup.updateMatrix();
      accGroup.add(bagGroup);
      const pBagFront = new THREE5.Vector3(-0.036 * pScale, bagH * 0.42, -bagD * 0.12).applyMatrix4(bagGroup.matrix);
      const pBagBack = new THREE5.Vector3(0.036 * pScale, bagH * 0.42, -bagD * 0.12).applyMatrix4(bagGroup.matrix);
      const strapPts = [];
      strapPts.push(pBagFront);
      const totalSteps = 28;
      for (let i = 0; i <= totalSteps; i++) {
        const s = i / totalSteps;
        const arch = Math.pow(Math.sin(s * Math.PI), 0.85);
        const py = THREE5.MathUtils.lerp(beltYTop, h * 0.92, arch);
        const theta = THREE5.MathUtils.lerp(-Math.PI * 0.44, Math.PI * 1.44, s);
        const endBlend = Math.max(0, 1 - Math.min(s, 1 - s) / 0.14);
        const off = 38e-4 + endBlend * beltExtraOff * 0.55;
        strapPts.push(sampleGarmentSurface(py, theta, topChestMult, off));
      }
      strapPts.push(pBagBack);
      const strapCurve = new THREE5.CatmullRomCurve3(strapPts, false, "centripetal", 0.25);
      const strapMesh = new THREE5.Mesh(new THREE5.TubeGeometry(strapCurve, 56, 62e-4, 8, false), accLeatherMat);
      accGroup.add(strapMesh);
      const bagBody = new THREE5.Mesh(new THREE5.BoxGeometry(0.102 * pScale, bagH, bagD), bagMat);
      bagBody.castShadow = true;
      bagGroup.add(bagBody);
      const flap = new THREE5.Mesh(
        new THREE5.BoxGeometry(0.112 * pScale, 0.048 * pScale, 0.046 * pScale),
        params.bodyAccessory === "adventurerGear" ? accLeatherDarkMat : accLeatherMat
      );
      flap.position.set(0, 0.024 * pScale, 3e-3 * pScale);
      flap.rotation.x = 0.06;
      flap.castShadow = true;
      bagGroup.add(flap);
      for (const sx of [-0.028, 0.028]) {
        const bStrap = new THREE5.Mesh(
          new THREE5.BoxGeometry(0.013 * pScale, 0.058 * pScale, 9e-3 * pScale),
          accLeatherDarkMat
        );
        bStrap.position.set(sx * pScale, 4e-3 * pScale, 0.024 * pScale);
        bagGroup.add(bStrap);
        const bBuckle = new THREE5.Mesh(new THREE5.BoxGeometry(0.016 * pScale, 0.014 * pScale, 0.011 * pScale), goldMat);
        bBuckle.position.set(sx * pScale, -0.01 * pScale, 0.025 * pScale);
        bagGroup.add(bBuckle);
      }
      if (params.bodyAccessory === "travelerBag") {
        const scrollMat = createCharMaterial(params.shading, { color: "#efe3c6", roughness: 0.8 });
        const scroll = new THREE5.Mesh(
          new THREE5.CylinderGeometry(85e-4 * pScale, 85e-4 * pScale, 0.054 * pScale, 10),
          scrollMat
        );
        scroll.position.set(0.022 * pScale, 0.054 * pScale, -4e-3);
        scroll.rotation.z = -0.22;
        bagGroup.add(scroll);
      } else {
        const pSword = sampleGarmentSurface(beltYBot, Math.PI * 0.48, topChestMult, beltExtraOff + 0.014);
        const sheathGroup = new THREE5.Group();
        sheathGroup.position.set(pSword.x, beltYBot - 0.062, pSword.z + 8e-3);
        sheathGroup.rotation.z = 0.44;
        sheathGroup.rotation.y = 0.24;
        sheathGroup.rotation.x = 0.16;
        accGroup.add(sheathGroup);
        const sheath = new THREE5.Mesh(
          new THREE5.CylinderGeometry(0.015 * pScale, 9e-3 * pScale, 0.24 * pScale, 10),
          leatherMat
        );
        sheath.scale.set(1.2, 1, 0.55);
        sheathGroup.add(sheath);
        const guard = new THREE5.Mesh(new THREE5.BoxGeometry(0.048 * pScale, 0.012 * pScale, 0.016 * pScale), darkMat);
        guard.position.y = 0.125 * pScale;
        sheathGroup.add(guard);
        const hilt = new THREE5.Mesh(
          new THREE5.CylinderGeometry(9e-3 * pScale, 9e-3 * pScale, 0.055 * pScale, 10),
          darkMat
        );
        hilt.position.y = 0.155 * pScale;
        sheathGroup.add(hilt);
      }
    }
  }
  const bottomOutfitGroup = new THREE5.Group();
  bottomOutfitGroup.name = "BottomOutfit";
  hips.add(bottomOutfitGroup);
  if (params.bottomStyle === "miniSkirt" || params.bottomStyle === "skirt" || params.bottomStyle === "kneeSocksSkirt") {
    const isMini = params.bottomStyle === "miniSkirt" || params.bottomStyle === "kneeSocksSkirt";
    const skirtLen = isMini ? isChibi ? 0.145 : 0.21 : isChibi ? 0.195 : 0.3;
    const hemW = isChibi ? isMini ? 0.148 : 0.16 : isMini ? 0.168 : 0.184;
    const skirtGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 8e-3,
      0.124 * hipW + 9e-3,
      hemW * hipW + 0.01,
      0.048,
      0.048 - skirtLen,
      20,
      0.062
    );
    const skirt = new THREE5.Mesh(skirtGeo, bottomMat);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    bottomOutfitGroup.add(skirt);
    const band = new THREE5.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: 0.022, rx: 0.102 * waistW, zFront: 0.073, zBack: 0.074 },
          { y: 0.054, rx: 0.098 * waistW, zFront: 0.071, zBack: 0.072 }
        ],
        32,
        0,
        0.014
      ),
      topAccentMat
    );
    bottomOutfitGroup.add(band);
  } else if (params.bottomStyle === "frillSkirt") {
    const skirtLen = isChibi ? 0.195 : 0.295;
    const mainSkirt = new THREE5.Mesh(
      createPleatedSkirtGeometry(
        0.102 * waistW + 8e-3,
        0.132 * hipW + 0.011,
        (isChibi ? 0.188 : 0.218) * hipW + 0.012,
        0.048,
        0.048 - skirtLen,
        24,
        0.072
      ),
      bottomMat
    );
    mainSkirt.castShadow = true;
    bottomOutfitGroup.add(mainSkirt);
    const laceHem = new THREE5.Mesh(
      createPleatedSkirtGeometry(
        (isChibi ? 0.172 : 0.198) * hipW + 0.01,
        (isChibi ? 0.192 : 0.222) * hipW + 0.012,
        (isChibi ? 0.205 : 0.238) * hipW + 0.014,
        0.048 - skirtLen * 0.8,
        0.048 - skirtLen - (isChibi ? 0.026 : 0.036),
        34,
        0.085
      ),
      whiteMat
    );
    bottomOutfitGroup.add(laceHem);
    const aSegU = 14;
    const aSegV = 10;
    const aPos = [];
    const aIdx = [];
    for (let iv = 0; iv <= aSegV; iv++) {
      const t = iv / aSegV;
      const py = THREE5.MathUtils.lerp(0.048, 0.048 - skirtLen * 0.84, t);
      const rBase = t < 0.38 ? THREE5.MathUtils.lerp(0.102 * waistW + 0.016, 0.132 * hipW + 0.019, Math.pow(t / 0.38, 1.12)) : THREE5.MathUtils.lerp(0.132 * hipW + 0.019, (isChibi ? 0.188 : 0.218) * hipW + 0.024, Math.pow((t - 0.38) / 0.62, 1.06));
      const zRat = THREE5.MathUtils.lerp(0.8, 0.92, t);
      const maxAng = Math.PI * THREE5.MathUtils.lerp(0.32, 0.28, t);
      for (let iu = 0; iu <= aSegU; iu++) {
        const ang = THREE5.MathUtils.lerp(-maxAng, maxAng, iu / aSegU);
        aPos.push(Math.sin(ang) * rBase, py, Math.cos(ang) * rBase * zRat);
      }
    }
    const aStr = aSegU + 1;
    for (let iv = 0; iv < aSegV; iv++) {
      for (let iu = 0; iu < aSegU; iu++) {
        const a = iv * aStr + iu;
        aIdx.push(a, a + 1, a + aStr + 1, a, a + aStr + 1, a + aStr);
      }
    }
    const apronGeo = new THREE5.BufferGeometry();
    apronGeo.setAttribute("position", new THREE5.Float32BufferAttribute(aPos, 3));
    apronGeo.setIndex(aIdx);
    apronGeo.computeVertexNormals();
    const apronMat = whiteMat.clone();
    apronMat.side = THREE5.DoubleSide;
    bottomOutfitGroup.add(new THREE5.Mesh(apronGeo, apronMat));
  } else if (params.bottomStyle === "slitSkirt") {
    const skirtLen = isChibi ? 0.19 : 0.32;
    const tightGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 8e-3,
      0.118 * hipW + 9e-3,
      0.114 * hipW + 0.01,
      0.048,
      0.048 - skirtLen,
      0,
      0
    );
    const tightMesh = new THREE5.Mesh(tightGeo, bottomMat);
    tightMesh.castShadow = true;
    bottomOutfitGroup.add(tightMesh);
    const hemTrim = new THREE5.Mesh(
      createPleatedSkirtGeometry(
        0.115 * hipW + 0.01,
        0.115 * hipW + 0.011,
        0.115 * hipW + 0.011,
        0.048 - skirtLen + 0.022,
        0.048 - skirtLen,
        0,
        0
      ),
      topAccentMat
    );
    bottomOutfitGroup.add(hemTrim);
  } else if (params.bottomStyle === "hakama") {
    const hakamaLen = thighLen + shinLen - (isChibi ? 0.028 : 0.055);
    const hakamaGeo = createPleatedSkirtGeometry(
      0.106 * waistW + 0.01,
      0.136 * hipW + 0.012,
      (isChibi ? 0.192 : 0.228) * hipW,
      0.064,
      0.064 - hakamaLen,
      10,
      0.082
    );
    const hakamaMesh = new THREE5.Mesh(hakamaGeo, bottomMat);
    hakamaMesh.castShadow = true;
    bottomOutfitGroup.add(hakamaMesh);
    const himoBand = new THREE5.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: 0.036, rx: 0.106 * waistW, zFront: 0.075, zBack: 0.076 },
          { y: 0.068, rx: 0.102 * waistW, zFront: 0.073, zBack: 0.074 }
        ],
        32,
        0,
        0.015
      ),
      bottomMat
    );
    bottomOutfitGroup.add(himoBand);
    const himoBow = createChestRibbonBow(0.026, topAccentMat, 1.15);
    himoBow.position.set(0, 0.052, 0.073 + 0.018);
    bottomOutfitGroup.add(himoBow);
  } else if (params.bottomStyle === "longSkirt") {
    const skirtLen = thighLen + shinLen - (isChibi ? 0.015 : 0.035);
    const outerSkirtGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 9e-3,
      0.132 * hipW + 0.011,
      (isChibi ? 0.228 : 0.275) * hipW,
      0.052,
      0.052 - skirtLen,
      20
    );
    const outerSkirt = new THREE5.Mesh(outerSkirtGeo, bottomMat);
    outerSkirt.castShadow = true;
    outerSkirt.receiveShadow = true;
    bottomOutfitGroup.add(outerSkirt);
    const overskirtGeo = createPleatedSkirtGeometry(
      0.105 * waistW + 0.011,
      0.138 * hipW + 0.013,
      (isChibi ? 0.196 : 0.235) * hipW,
      0.052,
      0.052 - skirtLen * 0.62,
      14
    );
    const overskirt = new THREE5.Mesh(overskirtGeo, bottomMat);
    overskirt.castShadow = true;
    bottomOutfitGroup.add(overskirt);
  } else if (params.bottomStyle !== "none" && params.topStyle === "none") {
    const beltGeo = createOrganicTorsoGeometry(
      [
        { y: 0.032, rx: 0.103 * waistW, zFront: 0.073, zBack: 0.075 },
        { y: 0.064, rx: 0.099 * waistW, zFront: 0.071, zBack: 0.072 }
      ],
      32,
      0,
      8e-3
    );
    bottomOutfitGroup.add(new THREE5.Mesh(beltGeo, darkMat));
  }
  const neck = new THREE5.Group();
  neck.name = "Neck";
  neck.position.set(0, torsoH - 0.016, -8e-3);
  torso.add(neck);
  const matchNeckR = (isChibi ? 0.025 : isMale ? 0.02 : 0.0185) * effectiveHeadScale;
  const neckGeo = createOrganicTorsoGeometry(
    [
      { y: -0.028, rx: matchNeckR * 1.28, zFront: matchNeckR * 1.18, zBack: matchNeckR * 1.22 },
      { y: neckH * 0.45, rx: matchNeckR * 1.03, zFront: matchNeckR * 1.01, zBack: matchNeckR * 1.03 },
      { y: neckH + 0.036, rx: matchNeckR * 0.99, zFront: matchNeckR * 0.99, zBack: matchNeckR * 0.99 }
    ],
    24,
    0
  );
  const neckMesh = new THREE5.Mesh(neckGeo, skinMat);
  neckMesh.castShadow = true;
  neck.add(neckMesh);
  const head = new THREE5.Group();
  head.name = "Head";
  const headCenterLocalY = neckH + headBotH * effectiveHeadScale;
  head.position.set(0, headCenterLocalY, (isChibi ? 0.018 : 0.012) * effectiveHeadScale);
  head.scale.setScalar(effectiveHeadScale);
  neck.add(head);
  const headBuild = buildHead(params);
  head.add(headBuild.group);
  const hairBuild = buildHair(params);
  head.add(hairBuild.group);
  const shoulderOffsetX = (isChibi ? 0.122 : isMale ? 0.128 : 0.114) * shW;
  const shoulderY = torsoH * (isChibi ? 0.77 : 0.815);
  const hasShortSleeve = params.topStyle === "tshirt" || params.topStyle === "tunic" || params.topStyle === "sailor" || params.topStyle === "maid" || params.topStyle === "china";
  const hasLongSleeve = params.topStyle === "hoodie" || params.topStyle === "blazer" || params.topStyle === "cloak" || params.topStyle === "dress" || params.topStyle === "shirt" || params.topStyle === "sweater" || params.topStyle === "cardigan" || params.topStyle === "jacket" || params.topStyle === "kimono" || params.topStyle === "armor";
  const sleeveBoost = params.topStyle === "kimono" ? 1.48 : hasLongSleeve ? 1.12 : 1;
  const buildArm = (side) => {
    const shoulder = new THREE5.Group();
    shoulder.name = side > 0 ? "LeftShoulder" : "RightShoulder";
    shoulder.position.set(side * shoulderOffsetX, shoulderY, -4e-3);
    torso.add(shoulder);
    const shoulderBridge = new THREE5.Mesh(
      new THREE5.SphereGeometry(0.035 * armT * (hasLongSleeve || hasShortSleeve ? 1.08 : 1), 16, 12),
      hasLongSleeve || hasShortSleeve ? topMat : skinMat
    );
    shoulderBridge.scale.set(isFemAdult ? 1.02 : 1.14, 0.76, 0.92);
    shoulderBridge.position.set(-side * 0.011 * shW, -5e-3, 0);
    shoulderBridge.castShadow = true;
    shoulder.add(shoulderBridge);
    const upperRings = [
      { t: 0, rx: 0.036 * armT * sleeveBoost, rz: 0.038 * armT * sleeveBoost, ox: -side * 3e-3 },
      { t: 0.22, rx: 0.036 * armT * sleeveBoost, rz: 0.037 * armT * sleeveBoost },
      { t: 0.55, rx: 0.032 * armT * sleeveBoost, rz: 0.033 * armT * sleeveBoost, oz: 2e-3 },
      { t: 0.85, rx: 0.028 * armT * sleeveBoost, rz: 0.029 * armT * sleeveBoost },
      { t: 1, rx: 0.026 * armT * sleeveBoost, rz: 0.027 * armT * sleeveBoost }
    ];
    shoulder.add(
      createSculptedLimb(
        upperArmLen,
        upperRings,
        hasLongSleeve ? topMat : skinMat,
        hasLongSleeve ? outlineMat : skinOutlineMat
      )
    );
    if (hasShortSleeve) {
      const sleeveRings = [
        { t: 0, rx: 0.04 * armT, rz: 0.042 * armT },
        { t: 0.55, rx: 0.041 * armT, rz: 0.043 * armT },
        { t: 1, rx: 0.044 * armT, rz: 0.046 * armT }
      ];
      shoulder.add(createSculptedLimb(upperArmLen * 0.52, sleeveRings, topMat, outlineMat));
      const cuffHem = new THREE5.Mesh(
        new THREE5.TorusGeometry(0.043 * armT, 42e-4, 8, 20),
        params.topStyle === "maid" ? whiteMat : params.topStyle === "sailor" || params.topStyle === "china" ? topAccentMat : topMat
      );
      cuffHem.rotation.x = Math.PI / 2;
      cuffHem.position.y = -upperArmLen * 0.52;
      shoulder.add(cuffHem);
    }
    const elbow = new THREE5.Group();
    elbow.name = side > 0 ? "LeftElbow" : "RightElbow";
    elbow.position.set(0, -upperArmLen, 0);
    shoulder.add(elbow);
    const lowerRings = [
      { t: 0, rx: 0.026 * armT * sleeveBoost, rz: 0.027 * armT * sleeveBoost },
      { t: 0.28, rx: 0.027 * armT * sleeveBoost, rz: 0.028 * armT * sleeveBoost, oz: 2e-3 },
      { t: 0.72, rx: 0.021 * armT * sleeveBoost, rz: 0.022 * armT * sleeveBoost },
      { t: 1, rx: 0.0165 * armT, rz: 0.0185 * armT }
    ];
    elbow.add(
      createSculptedLimb(
        forearmLen,
        lowerRings,
        hasLongSleeve ? topMat : skinMat,
        hasLongSleeve ? outlineMat : skinOutlineMat
      )
    );
    if (hasLongSleeve) {
      const cuffH = params.topStyle === "sweater" || params.topStyle === "hoodie" ? 0.036 : 0.03;
      const cuffR = params.topStyle === "sweater" || params.topStyle === "hoodie" ? 0.0265 * armT : 0.0245 * armT;
      const cuff = new THREE5.Mesh(
        new THREE5.CylinderGeometry(cuffR, cuffR * 0.9, cuffH, 18),
        params.topStyle === "hoodie" ? createCharMaterial(params.shading, {
          color: `#${new THREE5.Color(params.topColor).lerp(new THREE5.Color(params.topAccentColor), 0.16).getHexString()}`,
          roughness: 0.82
        }) : topMat
      );
      cuff.position.y = -forearmLen + cuffH * 0.48;
      elbow.add(cuff);
      if (params.topStyle === "shirt") {
        const cuffBtn = new THREE5.Mesh(new THREE5.SphereGeometry(32e-4, 8, 6), topAccentMat);
        cuffBtn.position.set(side * cuffR * 0.96, -forearmLen + 0.015, -6e-3);
        elbow.add(cuffBtn);
      }
    }
    const handScale = isChibi ? armT : Math.max(isTall ? 1.04 : 0.96, armT * (isTall ? 1.14 : 1.08));
    const hand = createSculptedHand(side, handScale, isChibi, skinMat, skinOutlineMat);
    hand.position.set(0, -forearmLen, 0);
    elbow.add(hand);
    return { shoulder, elbow };
  };
  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);
  const hipOffsetX = (isChibi ? 0.048 : 0.055) * hipW;
  const isFullPants = params.bottomStyle === "pants" || params.bottomStyle === "widePants" || params.bottomStyle === "cargoPants" || params.bottomStyle === "joggers";
  const isWidePants = params.bottomStyle === "widePants";
  const isCargoPants = params.bottomStyle === "cargoPants";
  const isJoggers = params.bottomStyle === "joggers";
  const isHalfPants = params.bottomStyle === "halfPants";
  const isShorts = params.bottomStyle === "shorts";
  const pantsBoost = isWidePants ? 1.18 : isCargoPants || isJoggers ? 1.12 : isFullPants || isHalfPants ? 1.06 : 1;
  const pantsTopBoost = Math.min(pantsBoost, 1.06);
  const buildLeg = (side) => {
    const hip = new THREE5.Group();
    hip.name = side > 0 ? "LeftHip" : "RightHip";
    hip.position.set(side * hipOffsetX, isChibi ? -0.026 : -0.022, 0);
    hips.add(hip);
    const thighRootR = isChibi ? 0.046 : 0.05;
    const thighUpperR = isChibi ? 0.048 : 0.052;
    const skirtHipTuck = isWearingAnySkirt ? isChibi ? 0.78 : 0.84 : 1;
    const skirtUpperTuck = isWearingAnySkirt ? isChibi ? 0.86 : 0.92 : 1;
    const thighRings = [
      { t: 0, rx: thighRootR * legT * pantsTopBoost * skirtHipTuck, rz: (thighRootR + 2e-3) * legT * pantsTopBoost * skirtHipTuck },
      { t: 0.28, rx: thighUpperR * legT * pantsBoost * skirtUpperTuck, rz: (thighUpperR + 3e-3) * legT * pantsBoost * skirtUpperTuck, oz: 4e-3 },
      { t: 0.65, rx: (isWidePants ? 0.054 : 0.045) * legT * pantsBoost, rz: (isWidePants ? 0.056 : 0.047) * legT * pantsBoost, oz: 3e-3 },
      { t: 1, rx: (isWidePants ? 0.052 : 0.038) * legT * pantsBoost, rz: (isWidePants ? 0.053 : 0.039) * legT * pantsBoost }
    ];
    hip.add(
      createSculptedLimb(
        thighLen,
        thighRings,
        isFullPants || isHalfPants ? bottomMat : skinMat,
        isFullPants || isHalfPants ? outlineMat : skinOutlineMat
      )
    );
    if (isCargoPants) {
      const pocket = new THREE5.Mesh(
        new THREE5.BoxGeometry(0.022 * legT, thighLen * 0.34, 0.058 * legT),
        bottomMat
      );
      pocket.position.set(side * 0.058 * legT * pantsBoost, -thighLen * 0.52, 4e-3);
      pocket.castShadow = true;
      hip.add(pocket);
      const flap = new THREE5.Mesh(
        new THREE5.BoxGeometry(0.025 * legT, 0.018, 0.06 * legT),
        topAccentMat
      );
      flap.position.set(side * 0.058 * legT * pantsBoost, -thighLen * 0.38, 4e-3);
      hip.add(flap);
    }
    if (isShorts) {
      const shortRings = [
        { t: 0, rx: 0.066 * legT + 7e-3, rz: 0.068 * legT + 7e-3, oz: 1e-3 },
        { t: 0.58, rx: 0.062 * legT + 7e-3, rz: 0.065 * legT + 7e-3, oz: 4e-3 },
        { t: 1, rx: 0.058 * legT + 7e-3, rz: 0.06 * legT + 7e-3, oz: 35e-4 }
      ];
      hip.add(createSculptedLimb(thighLen * 0.45, shortRings, bottomMat, outlineMat));
    }
    const knee = new THREE5.Group();
    knee.name = side > 0 ? "LeftKnee" : "RightKnee";
    knee.position.set(0, -thighLen, 0);
    hip.add(knee);
    const hasKneeSocks = params.bottomStyle === "kneeSocksSkirt";
    const tuckIntoBoots = params.shoeStyle === "boots";
    const shinMat = isFullPants ? bottomMat : hasKneeSocks ? darkMat : skinMat;
    const shinBoost = isWidePants ? 1.38 : isCargoPants ? 1.18 : isJoggers ? 1.14 : isFullPants ? 1.08 : 1;
    const ankleBoost = tuckIntoBoots ? 0.85 : isWidePants ? 1.65 : isCargoPants ? 1.32 : isJoggers ? 1.04 : isFullPants ? 1.2 : 1;
    const shinRings = tuckIntoBoots ? [
      { t: 0, rx: (isWidePants ? 0.052 : 0.039) * legT * (isWidePants ? 1.2 : shinBoost), rz: (isWidePants ? 0.053 : 0.04) * legT * (isWidePants ? 1.2 : shinBoost) },
      { t: 0.28, rx: 0.044 * legT * shinBoost, rz: 0.048 * legT * shinBoost, ox: side * 25e-4, oz: -5e-3 },
      { t: 0.44, rx: 0.036 * legT * Math.min(shinBoost, 1.16), rz: 0.038 * legT * Math.min(shinBoost, 1.16), ox: side * 1e-3, oz: -3e-3 },
      { t: 0.56, rx: 0.029 * legT, rz: 0.031 * legT, oz: -1e-3 },
      { t: 0.82, rx: 0.023 * legT, rz: 0.025 * legT, oz: 0 },
      { t: 1, rx: 0.021 * legT, rz: 0.023 * legT, oz: 0 }
    ] : [
      { t: 0, rx: (isWidePants ? 0.052 : 0.039) * legT * (isWidePants ? 1.2 : shinBoost), rz: (isWidePants ? 0.053 : 0.04) * legT * (isWidePants ? 1.2 : shinBoost) },
      { t: 0.28, rx: 0.044 * legT * shinBoost, rz: 0.048 * legT * shinBoost, ox: side * 25e-4, oz: -6e-3 },
      { t: 0.54, rx: 0.039 * legT * shinBoost, rz: 0.042 * legT * shinBoost, ox: side * 15e-4, oz: -6e-3 },
      { t: 0.84, rx: (isWidePants ? 0.042 : isJoggers ? 0.035 : 0.027) * legT * shinBoost, rz: (isWidePants ? 0.043 : isJoggers ? 0.036 : 0.029) * legT * shinBoost, oz: -2e-3 },
      { t: 1, rx: 0.025 * legT * ankleBoost, rz: 0.027 * legT * ankleBoost }
    ];
    knee.add(
      createSculptedLimb(shinLen, shinRings, shinMat, isFullPants || hasKneeSocks ? outlineMat : skinOutlineMat)
    );
    if (isJoggers && !tuckIntoBoots) {
      const cuff = new THREE5.Mesh(
        new THREE5.CylinderGeometry(0.032 * legT, 0.029 * legT, 0.038, 16),
        topAccentMat
      );
      cuff.position.y = -shinLen + 0.022;
      knee.add(cuff);
    }
    if (isHalfPants) {
      const halfCuffRings = [
        { t: 0, rx: 0.048 * legT, rz: 0.05 * legT },
        { t: 1, rx: 0.049 * legT, rz: 0.051 * legT }
      ];
      knee.add(createSculptedLimb(shinLen * 0.24, halfCuffRings, bottomMat, outlineMat));
    }
    const shoe = createShoe(
      side,
      params,
      footHeight,
      0.027 * legT,
      shoeMat,
      topAccentMat,
      whiteMat,
      whiteMat,
      skinMat,
      params.shoeStyle === "barefoot" ? skinOutlineMat : outlineMat
    );
    shoe.position.set(0, -shinLen, 0);
    knee.add(shoe);
    return { hip, knee };
  };
  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);
  const headCenterWorldY = (baseHipY + 0.02 + torsoH - 0.012 + headCenterLocalY) * params.height;
  const totalHeight = headCenterWorldY + 0.145 * effectiveHeadScale * params.height;
  root.scale.setScalar(params.height);
  root.userData.charaCraftRig = {
    version: "2.0",
    format: "CharaCraft-3D-Humanoid",
    bodyType: params.bodyType,
    joints: [
      "Hips",
      "Spine",
      "Neck",
      "Head",
      "Mouth",
      "LeftEyeBlink",
      "RightEyeBlink",
      "LeftShoulder",
      "LeftElbow",
      "LeftHand",
      "RightShoulder",
      "RightElbow",
      "RightHand",
      "LeftHip",
      "LeftKnee",
      "LeftShoe",
      "RightHip",
      "RightKnee",
      "RightShoe",
      "HairGroup"
    ]
  };
  return {
    root,
    hips,
    torso,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    leftEyeBlink: headBuild.leftEyeBlink,
    rightEyeBlink: headBuild.rightEyeBlink,
    mouth: headBuild.mouthGroup,
    updateFace: headBuild.updateFace,
    hairSwayGroups: hairBuild.swayGroups,
    baseHipY,
    totalHeight,
    headCenterY: headCenterWorldY
  };
}

// tools/chara-port/src/data/presets.ts
var DEFAULT_CHARACTER = {
  // Body
  gender: "female",
  bodyType: "chibi",
  height: 1,
  headScale: 1,
  shoulderWidth: 0.96,
  chestSize: 0.2,
  waistWidth: 0.92,
  hipWidth: 0.98,
  armThickness: 0.92,
  legLength: 1,
  legThickness: 0.94,
  skinColor: "#fde8da",
  // Face
  faceWidth: 1,
  jawRoundness: 0.52,
  eyeSize: 1.1,
  eyeWidth: 1,
  eyeAspect: 1,
  eyeSpacing: 1,
  eyeHeight: 0,
  eyeTilt: -0.02,
  irisSize: 1.08,
  eyeColorLeft: "#4a2e22",
  eyeColorRight: "#4a2e22",
  heterochromia: false,
  eyebrowHeight: 0,
  eyebrowTilt: 0.02,
  eyebrowThickness: 0.85,
  expression: "smile",
  mouthSmile: 0.45,
  lipColor: "#ea8598",
  lipIntensity: 0.25,
  blushIntensity: 0.45,
  // Hair
  hairStyle: "long",
  bangsStyle: "straight",
  bangsLength: 0.98,
  backHairLength: 1.12,
  hairVolume: 1.04,
  hairSpread: 1.1,
  ahoge: false,
  hairColor: "#25262e",
  hairTipColor: "#363844",
  hairUseGradient: true,
  hairGloss: 0.65,
  // Outfit (all independently swappable over the simple base body!)
  topStyle: "dress",
  bottomStyle: "longSkirt",
  shoeStyle: "boots",
  topColor: "#252e44",
  topAccentColor: "#1b2234",
  bottomColor: "#20283d",
  shoeColor: "#523626",
  glasses: "none",
  glassesColor: "#2b2d42",
  earrings: "none",
  earringColor: "#eab308",
  headAccessory: "none",
  headAccessoryColor: "#ec4899",
  hairTieStyle: "ribbon",
  hairTieColor: "#e11d48",
  facialHair: "none",
  facialHairColor: "#2d2420",
  bodyAccessory: "travelerBag",
  bodyAccessoryColor: "#523626",
  outfitPattern: "stars",
  accessoryColor: "#523626",
  // Scene
  pose: "idle",
  shading: "toon",
  outline: true,
  studioTheme: "light",
  autoRotate: false,
  vtuberTrack: false,
  lipSyncTest: false
};
var CHARACTER_PRESETS = [
  {
    id: "chibi-mage-sample",
    name: "リラシエル",
    tag: "リラ / 旅の魔法使い",
    swatch: "#252e44",
    params: { ...DEFAULT_CHARACTER }
  },
  {
    id: "chibi-eva-sample",
    name: "エヴァ",
    tag: "ちび冒険者 / 男性",
    swatch: "#7c6348",
    params: {
      ...DEFAULT_CHARACTER,
      gender: "male",
      bodyType: "chibi",
      height: 1,
      headScale: 1,
      chestSize: 0.05,
      skinColor: "#f8d8bc",
      jawRoundness: 0.56,
      eyeSize: 1.12,
      irisSize: 1.12,
      eyeTilt: 0,
      eyeColorLeft: "#462c20",
      eyeColorRight: "#462c20",
      eyebrowThickness: 1.1,
      expression: "smile",
      mouthSmile: 0.58,
      blushIntensity: 0.34,
      hairStyle: "spiky",
      bangsStyle: "spiky",
      bangsLength: 0.88,
      backHairLength: 0.96,
      hairVolume: 1.15,
      hairSpread: 1.18,
      ahoge: false,
      hairColor: "#3d2c22",
      hairTipColor: "#5d4534",
      hairUseGradient: true,
      hairGloss: 0.38,
      topStyle: "cloak",
      bottomStyle: "pants",
      shoeStyle: "boots",
      topColor: "#7c6348",
      topAccentColor: "#57432f",
      bottomColor: "#664e38",
      shoeColor: "#523724",
      bodyAccessory: "adventurerGear",
      outfitPattern: "none",
      pose: "idle"
    }
  },
  {
    id: "base-mannequin",
    name: "シンプル素体",
    tag: "着せ替えベース",
    swatch: "#fde5d4",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      headScale: 1,
      jawRoundness: 0.35,
      eyeSize: 1.04,
      eyeColorLeft: "#3b82f6",
      eyeColorRight: "#3b82f6",
      hairStyle: "bob",
      bangsStyle: "parted",
      hairColor: "#3b2d54",
      hairTipColor: "#6366f1",
      topStyle: "none",
      bottomStyle: "none",
      shoeStyle: "barefoot",
      bodyAccessory: "none",
      outfitPattern: "none",
      pose: "apose"
    }
  },
  {
    id: "sailor-anime",
    name: "アオイ",
    tag: "セーラー服 / ニーハイ",
    swatch: "#1e3a8a",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      headScale: 1,
      chestSize: 0.34,
      jawRoundness: 0.35,
      eyeSize: 1.06,
      eyeTilt: 0.04,
      eyeColorLeft: "#2563eb",
      eyeColorRight: "#2563eb",
      hairStyle: "long",
      bangsStyle: "straight",
      bangsLength: 0.96,
      backHairLength: 1.08,
      hairColor: "#1d2740",
      hairTipColor: "#3b5998",
      topStyle: "sailor",
      bottomStyle: "kneeSocksSkirt",
      shoeStyle: "loafers",
      topColor: "#f8fafc",
      topAccentColor: "#1e3a8a",
      bottomColor: "#1e3a8a",
      shoeColor: "#4c3224",
      bodyAccessory: "none",
      outfitPattern: "none"
    }
  },
  {
    id: "vtuber-mirai",
    name: "ミライ",
    tag: "VTuber / パーカー",
    swatch: "#8b6ce8",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      headScale: 1,
      chestSize: 0.36,
      jawRoundness: 0.36,
      eyeSize: 1.06,
      eyeTilt: 0.04,
      eyeColorLeft: "#3b82f6",
      eyeColorRight: "#3b82f6",
      hairStyle: "bob",
      bangsStyle: "parted",
      bangsLength: 0.94,
      backHairLength: 1,
      ahoge: true,
      hairColor: "#3b2d54",
      hairTipColor: "#8b6ce8",
      topStyle: "hoodie",
      bottomStyle: "skirt",
      shoeStyle: "sneakers",
      topColor: "#f1f5fb",
      topAccentColor: "#6366f1",
      bottomColor: "#283046",
      shoeColor: "#3b4252",
      bodyAccessory: "none",
      outfitPattern: "none"
    }
  },
  {
    id: "rpg-hero",
    name: "アレン",
    tag: "RPG勇者 / 男性",
    swatch: "#2563eb",
    params: {
      ...DEFAULT_CHARACTER,
      gender: "male",
      bodyType: "standard",
      height: 1.04,
      headScale: 0.98,
      shoulderWidth: 0.98,
      chestSize: 0.08,
      waistWidth: 0.94,
      hipWidth: 0.94,
      armThickness: 0.94,
      legLength: 1.02,
      legThickness: 0.96,
      skinColor: "#f5d4bc",
      faceWidth: 0.98,
      jawRoundness: 0.2,
      eyeSize: 0.98,
      eyeTilt: 0.05,
      eyeColorLeft: "#2563eb",
      eyeColorRight: "#2563eb",
      eyebrowThickness: 1.05,
      eyebrowTilt: -0.03,
      expression: "smile",
      mouthSmile: 0.25,
      blushIntensity: 0.08,
      hairStyle: "spiky",
      bangsStyle: "spiky",
      bangsLength: 0.92,
      backHairLength: 0.95,
      hairVolume: 1.06,
      ahoge: false,
      hairColor: "#1e2538",
      hairTipColor: "#3b82f6",
      topStyle: "tunic",
      bottomStyle: "pants",
      shoeStyle: "boots",
      topColor: "#2563eb",
      topAccentColor: "#dc2626",
      bottomColor: "#1e2433",
      shoeColor: "#5c3a21",
      bodyAccessory: "pouchBelt",
      outfitPattern: "none",
      pose: "hero"
    }
  },
  {
    id: "vtuber-luna",
    name: "ルナ",
    tag: "ツインテ / ネコミミ",
    swatch: "#ff6b9d",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      height: 0.95,
      headScale: 1.04,
      shoulderWidth: 0.92,
      chestSize: 0.26,
      waistWidth: 0.88,
      skinColor: "#ffe9dc",
      jawRoundness: 0.45,
      eyeSize: 1.12,
      eyeTilt: 0.02,
      eyeColorLeft: "#ff5e9c",
      eyeColorRight: "#38bdf8",
      heterochromia: true,
      expression: "happy",
      mouthSmile: 0.85,
      blushIntensity: 0.55,
      hairStyle: "twintails",
      bangsStyle: "straight",
      bangsLength: 0.94,
      backHairLength: 1.12,
      hairVolume: 1.06,
      ahoge: true,
      hairColor: "#f7a1c4",
      hairTipColor: "#ffd166",
      topStyle: "tshirt",
      bottomStyle: "shorts",
      shoeStyle: "sneakers",
      topColor: "#ffffff",
      topAccentColor: "#ff5e9c",
      bottomColor: "#3b4252",
      shoeColor: "#ff5e9c",
      headAccessory: "catEars",
      headAccessoryColor: "#f7a1c4",
      hairTieColor: "#f472b6",
      bodyAccessory: "none",
      outfitPattern: "none",
      accessoryColor: "#f7a1c4",
      pose: "wave"
    }
  },
  {
    id: "chibi-hero",
    name: "ちび勇者",
    tag: "ちびRPG / 男性",
    swatch: "#16a34a",
    params: {
      ...DEFAULT_CHARACTER,
      gender: "male",
      bodyType: "chibi",
      height: 1,
      headScale: 1,
      chestSize: 0.05,
      skinColor: "#f7d8c0",
      jawRoundness: 0.45,
      eyeSize: 1.08,
      eyeTilt: 0.06,
      eyeColorLeft: "#10b981",
      eyeColorRight: "#10b981",
      expression: "smile",
      mouthSmile: 0.6,
      blushIntensity: 0.32,
      hairStyle: "spiky",
      bangsStyle: "spiky",
      bangsLength: 0.92,
      hairColor: "#92400e",
      hairTipColor: "#f59e0b",
      topStyle: "tunic",
      bottomStyle: "pants",
      shoeStyle: "boots",
      topColor: "#16a34a",
      topAccentColor: "#eab308",
      bottomColor: "#3f3f46",
      shoeColor: "#5c3a21",
      bodyAccessory: "pouchBelt",
      outfitPattern: "none",
      pose: "wave"
    }
  },
  {
    id: "shrine-mikoto",
    name: "ミコト",
    tag: "和装・袴 / 姫カット",
    swatch: "#e11d48",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      gender: "female",
      skinColor: "#fff1e8",
      eyeColorLeft: "#b91c1c",
      eyeColorRight: "#b91c1c",
      expression: "smile",
      hairStyle: "himecut",
      bangsStyle: "straight",
      hairColor: "#1e1b29",
      hairTipColor: "#4c1d95",
      hairUseGradient: true,
      topStyle: "kimono",
      bottomStyle: "hakama",
      shoeStyle: "geta",
      topColor: "#f8fafc",
      topAccentColor: "#e11d48",
      bottomColor: "#991b1b",
      shoeColor: "#e11d48",
      headAccessory: "ribbon",
      headAccessoryColor: "#e11d48",
      bodyAccessory: "none",
      outfitPattern: "none",
      pose: "idle"
    }
  },
  {
    id: "maid-mei",
    name: "メイ",
    tag: "メイド服 / 縦ロール",
    swatch: "#ec4899",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      gender: "female",
      skinColor: "#fde8da",
      eyeColorLeft: "#ec4899",
      eyeColorRight: "#ec4899",
      expression: "happy",
      mouthSmile: 0.75,
      blushIntensity: 0.48,
      hairStyle: "drilltwins",
      bangsStyle: "arched",
      hairColor: "#eab308",
      hairTipColor: "#f97316",
      hairUseGradient: true,
      hairTieStyle: "ribbon",
      hairTieColor: "#e11d48",
      topStyle: "maid",
      bottomStyle: "frillSkirt",
      shoeStyle: "heels",
      topColor: "#1e2433",
      topAccentColor: "#e11d48",
      bottomColor: "#1e2433",
      shoeColor: "#1e2433",
      headAccessory: "maidBrim",
      headAccessoryColor: "#1e2433",
      bodyAccessory: "none",
      outfitPattern: "none",
      pose: "wave"
    }
  },
  {
    id: "knight-celes",
    name: "セレス",
    tag: "聖騎士 / 天使の羽",
    swatch: "#38bdf8",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      gender: "female",
      skinColor: "#fff1e8",
      eyeColorLeft: "#38bdf8",
      eyeColorRight: "#38bdf8",
      expression: "cool",
      hairStyle: "halfup",
      bangsStyle: "side",
      hairColor: "#e2e8f0",
      hairTipColor: "#93c5fd",
      hairUseGradient: true,
      hairTieStyle: "ribbon",
      hairTieColor: "#3b82f6",
      topStyle: "armor",
      bottomStyle: "skirt",
      shoeStyle: "boots",
      topColor: "#cbd5e1",
      topAccentColor: "#eab308",
      bottomColor: "#1e3a8a",
      shoeColor: "#475569",
      headAccessory: "crown",
      headAccessoryColor: "#eab308",
      bodyAccessory: "angelWings",
      bodyAccessoryColor: "#f8fafc",
      outfitPattern: "none",
      pose: "hero"
    }
  },
  {
    id: "street-ren",
    name: "レン",
    tag: "ライダース / ウルフ",
    swatch: "#f97316",
    params: {
      ...DEFAULT_CHARACTER,
      bodyType: "standard",
      gender: "male",
      shoulderWidth: 0.98,
      waistWidth: 0.94,
      hipWidth: 0.94,
      armThickness: 0.94,
      chestSize: 0.06,
      jawRoundness: 0.16,
      eyeSize: 1,
      eyeColorLeft: "#f59e0b",
      eyeColorRight: "#f59e0b",
      expression: "cool",
      hairStyle: "wolf",
      bangsStyle: "center",
      hairColor: "#25262e",
      hairTipColor: "#ef4444",
      hairUseGradient: true,
      topStyle: "jacket",
      bottomStyle: "cargoPants",
      shoeStyle: "boots",
      topColor: "#1e2433",
      topAccentColor: "#f8fafc",
      bottomColor: "#334155",
      shoeColor: "#1e2433",
      bodyAccessory: "scarf",
      bodyAccessoryColor: "#ef4444",
      outfitPattern: "none",
      pose: "hero"
    }
  }
];

// tools/chara-port/src/gallery-entry.ts
function triangleCount(geo) {
  if (!geo || !geo.attributes || !geo.attributes.position) return 0;
  return Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3);
}
function charaModelStats(root) {
  let meshes = 0, triangles = 0, shadowCasters = 0, shadowTriangles = 0;
  let geometryBytes = 0;
  const texMap = /* @__PURE__ */ new Map();
  const geoSeen = /* @__PURE__ */ new Set();
  root.traverse((o) => {
    const mesh = o;
    if (!mesh.isMesh) return;
    meshes++;
    const tris = triangleCount(mesh.geometry);
    triangles += tris;
    if (mesh.castShadow) {
      shadowCasters++;
      shadowTriangles += tris;
    }
    const geo = mesh.geometry;
    if (geo && !geoSeen.has(geo)) {
      geoSeen.add(geo);
      for (const k in geo.attributes) geometryBytes += geo.attributes[k].array.byteLength;
      if (geo.index) geometryBytes += geo.index.array.byteLength;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      for (const slot of ["map", "bumpMap"]) {
        const tex = m[slot];
        if (tex && tex.image && !texMap.has(tex)) {
          const img = tex.image;
          const w = img.width || 0, h = img.height || 0;
          texMap.set(tex, Math.round(w * h * 4 * 4 / 3));
        }
      }
    }
  });
  let textureBytes = 0;
  for (const b of texMap.values()) textureBytes += b;
  return {
    meshes,
    triangles,
    shadowCasters,
    shadowTriangles,
    textureCount: texMap.size,
    textureBytes,
    geometryBytes
  };
}
function trimShadowCasters(root, keep) {
  const casters = [];
  root.traverse((o) => {
    const mesh = o;
    if (mesh.isMesh && mesh.castShadow) {
      casters.push({ mesh, tris: triangleCount(mesh.geometry) });
    }
  });
  casters.sort((a, b) => b.tris - a.tris);
  casters.forEach((c, i) => {
    if (i >= keep) c.mesh.castShadow = false;
  });
}
function buildCharaCharacter(params, opts = {}) {
  const tier = opts.tier === "simple" ? "simple" : "full";
  setFaceCanvasSize(tier === "simple" ? FACE_SIZE_SIMPLE : FACE_SIZE_FULL);
  const rig = buildCharacter(params);
  trimShadowCasters(rig.root, tier === "simple" ? 0 : opts.shadowKeep ?? 8);
  return rig;
}
function charaTextureCacheSize() {
  return sharedTextureCacheSize();
}
export {
  CHARACTER_PRESETS,
  DEFAULT_CHARACTER,
  buildCharaCharacter,
  charaModelStats,
  charaTextureCacheSize,
  trimShadowCasters
};
