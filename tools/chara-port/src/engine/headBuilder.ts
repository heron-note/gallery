import * as THREE from 'three';
import { CharacterParams } from '../types/character';
import { createCharMaterial } from './materials';
import { drawFaceCanvas, FaceRenderState } from './faceTexture';
// [展示室ポート] 顔テクスチャは解像度を落とし、同じ顔パラメータでは共有する
import {
  getFaceCanvasSize, sharedTextureGet, sharedTextureSet, stableStringify,
} from './galleryConfig';

// 顔キャンバスの描画に効くパラメータだけをキャッシュキーにする
function faceCacheKey(params: CharacterParams, size: number): string {
  const p = params as unknown as Record<string, unknown>;
  const fields = [
    'gender', 'bodyType', 'faceWidth', 'jawRoundness', 'eyeSize', 'eyeWidth',
    'eyeAspect', 'eyeSpacing', 'eyeHeight', 'eyeTilt', 'irisSize',
    'eyeColorLeft', 'eyeColorRight', 'heterochromia', 'eyebrowHeight',
    'eyebrowTilt', 'eyebrowThickness', 'expression', 'mouthSmile', 'lipColor',
    'lipIntensity', 'blushIntensity', 'skinColor', 'hairColor', 'facialHair',
    'facialHairColor',
  ];
  const picked: Record<string, unknown> = {};
  for (const f of fields) picked[f] = p[f];
  return 'face|' + size + '|' + stableStringify(picked);
}

export interface HeadBuildResult {
  group: THREE.Group;
  faceCanvas: HTMLCanvasElement;
  faceTexture: THREE.CanvasTexture;
  updateFace: (state: FaceRenderState) => void;
  leftEyeBlink: THREE.Group;
  rightEyeBlink: THREE.Group;
  mouthGroup: THREE.Group;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface HeadCrossSection {
  yFront: number; // Y at front center (theta = 0)
  ySide: number;  // Y at side (theta = +-PI/2)
  yBack: number;  // Y at back center (theta = PI)
  rx: number;     // Half-width X
  zFront: number; // World Z of front face baseline (cheeks/forehead)
  zCenterDelta?: number; // Extra center-only Z profile offset (for nasal bridge/tip, lips, chin tip!)
  centerWidth?: number;  // Angular half-width (in sin(theta)) of zCenterDelta
  zBack: number;  // World Z of back center (theta = PI, negative)
  outlineScale?: number; // 1 = normal outline, 0 = fade out outline at bottom neck collar
}

/**
 * Builds a true-topology Japanese Anime / Manga / VTuber / Chibi 3D head directly matched to
 * classic anime 6-view turnaround sheets (Front, 3/4, 90° Side Profile, Back):
 * - FULL cranium & temple width (never pinches into a tiny round ball inside the hair!)
 * - Sculpted 90° side profile: Forehead -> Concave Eye/Nasal Root -> Crisp Pointed Anime Nose ->
 *   Sharp Nose Underside -> Philtrum -> Soft Lips -> Labiomental Chin Indent -> Forward Chin Tip ->
 *   Crisp Nearly-Horizontal Under-Chin Shelf -> Slender Integrated Neck seamlessly entering torso!
 */
export function buildHead(params: CharacterParams): HeadBuildResult {
  const group = new THREE.Group();
  group.name = 'HeadMeshGroup';

  const isChibi = params.bodyType === 'chibi';
  const isTall = params.bodyType === 'tall';
  const isMale = params.gender === 'male';

  // 1. Dynamic Face Texture ([展示室ポート] 1024固定をやめ、解像度は
  // galleryConfig 側で tier ごとに切り替える。同じ顔は共有キャッシュから
  // 取り、キャンバスごと使い回す。まばたき等の再描画は共有先にも出るが、
  // 同じパラメータ同士では見た目が一致するので問題にならない)
  const faceSize = getFaceCanvasSize();
  const cacheKey = faceCacheKey(params, faceSize);
  const cachedFace = sharedTextureGet(cacheKey) as THREE.CanvasTexture | undefined;
  const faceCanvas = (cachedFace && cachedFace.image as HTMLCanvasElement)
    || document.createElement('canvas');
  if (!cachedFace) {
    faceCanvas.width = faceSize;
    faceCanvas.height = faceSize;
    drawFaceCanvas(faceCanvas, params, { blink: 0, mouthOpen: 0 });
  }

  const faceTexture = cachedFace || new THREE.CanvasTexture(faceCanvas);
  if (!cachedFace) {
    faceTexture.colorSpace = THREE.SRGBColorSpace;
    faceTexture.anisotropy = 4;
    faceTexture.needsUpdate = true;
    sharedTextureSet(cacheKey, faceTexture);
  }

  const updateFace = (state: FaceRenderState) => {
    drawFaceCanvas(faceCanvas, params, state);
    faceTexture.needsUpdate = true;
  };

  // Silky anime/VTuber face material: uses a smooth luminous ramp in toon mode (like VRoid / Genshin)
  // so harsh discrete cel-shading steps NEVER cut ugly dark ring bands across the cheeks, mouth, or chin!
  let faceMat: THREE.Material;
  if (params.shading === 'toon') {
    const faceRamp = new Uint8Array([212, 224, 235, 244, 250, 255]);
    const faceGradTex = new THREE.DataTexture(faceRamp, faceRamp.length, 1, THREE.RedFormat);
    faceGradTex.minFilter = THREE.LinearFilter;
    faceGradTex.magFilter = THREE.LinearFilter;
    faceGradTex.needsUpdate = true;
    faceMat = new THREE.MeshToonMaterial({
      color: '#ffffff',
      map: faceTexture,
      gradientMap: faceGradTex,
    });
  } else {
    faceMat = createCharMaterial(params.shading, {
      color: '#ffffff',
      map: faceTexture,
      roughness: 0.72,
      metalness: 0.01,
    });
  }

  const skinMat = createCharMaterial(params.shading, {
    color: params.skinColor,
    roughness: 0.72,
    metalness: 0.01,
  });

  const skinWarmColor = new THREE.Color(params.skinColor).lerp(new THREE.Color('#de8976'), 0.24);
  const earInnerMat = createCharMaterial(params.shading, {
    color: `#${skinWarmColor.getHexString()}`,
    roughness: 0.76,
  });

  // 2. COMPLETELY SEPARATED Head Topologies:
  //    - Chibi: dedicated adorable plump chibi skull/cheek/chin loft (keeps Liraciel & Eva 100% intact!)
  //    - 5.5 / 7頭身: dedicated Japanese anime / VTuber semi-real vertical oval loft (matching 6-view reference!)
  const neckZCenter = isChibi ? -0.018 : -0.012;
  let fw: number;
  let jr: number;
  let baseR: number;
  let topH: number;
  let botH: number;
  let zFMax: number;
  let zBMax: number;
  let neckR: number;
  let chinTipZ: number;
  let sections: HeadCrossSection[];

  if (isChibi) {
    // === CHIBI DEDICATED HEAD TOPOLOGY (Liraciel & Eva) ===
    fw = params.faceWidth;
    jr = THREE.MathUtils.lerp(0.45, 0.85, params.jawRoundness);
    baseR = 0.084 * fw;
    topH = 0.104;
    botH = 0.095;
    zFMax = 0.086;
    zBMax = -0.102;
    neckR = 0.025;

    const cheekW = baseR * (isMale ? 0.87 : 0.89);
    const lowerCheekW = baseR * THREE.MathUtils.lerp(0.72, 0.79, jr);
    const lowerJawW = baseR * THREE.MathUtils.lerp(0.54, 0.62, jr);
    const chinW = baseR * THREE.MathUtils.lerp(0.35, 0.43, jr);

    const mouthZ = zFMax * 0.91;
    const lowerLipZ = zFMax * 0.855;
    chinTipZ = zFMax * 0.80;
    const neckBackZ = neckZCenter - neckR; // -0.043 (strictly monotonic zBack target!)
    const underChinRx = Math.max(neckR * 1.16, chinW * 0.78);

    sections = [
      { yFront: topH, ySide: topH, yBack: topH, rx: 0.002, zFront: -0.004, zBack: -0.008 },
      { yFront: topH * 0.95, ySide: topH * 0.95, yBack: topH * 0.95, rx: baseR * 0.30, zFront: zFMax * 0.29, zBack: zBMax * 0.30 },
      { yFront: topH * 0.82, ySide: topH * 0.82, yBack: topH * 0.82, rx: baseR * 0.56, zFront: zFMax * 0.55, zBack: zBMax * 0.56 },
      { yFront: topH * 0.58, ySide: topH * 0.58, yBack: topH * 0.58, rx: baseR * 0.80, zFront: zFMax * 0.80, zBack: zBMax * 0.80 },
      { yFront: topH * 0.30, ySide: topH * 0.30, yBack: topH * 0.30, rx: baseR * 0.945, zFront: zFMax * 0.955, zBack: zBMax * 0.945 },
      { yFront: topH * 0.05, ySide: topH * 0.05, yBack: topH * 0.03, rx: baseR * 0.985, zFront: zFMax * 0.99, zBack: zBMax * 0.99 },
      { yFront: -0.022, ySide: -0.022, yBack: -0.022, rx: baseR * 0.945, zFront: zFMax * 0.975, zBack: zBMax * 0.95 },
      { yFront: -botH * 0.46, ySide: -botH * 0.46, yBack: -botH * 0.48, rx: cheekW, zFront: zFMax * 0.965, zBack: zBMax * 0.80 },
      { yFront: -botH * 0.69, ySide: -botH * 0.68, yBack: -botH * 0.70, rx: lowerCheekW, zFront: mouthZ, zBack: zBMax * 0.60 },
      { yFront: -botH * 0.83, ySide: -botH * 0.80, yBack: -botH * 0.81, rx: lowerJawW, zFront: lowerLipZ, zBack: THREE.MathUtils.lerp(zBMax * 0.60, neckBackZ, 0.58) },
      { yFront: -botH * 0.93, ySide: -botH * 0.87, yBack: -botH * 0.88, rx: Math.max(neckR * 1.32, chinW), zFront: chinTipZ, zBack: neckBackZ - 0.002 },
      { yFront: -botH * 0.89, ySide: -botH * 0.90, yBack: -botH * 0.92, rx: underChinRx, zFront: chinTipZ * 0.50, zBack: neckBackZ, outlineScale: 0.0 },
      { yFront: -botH * 0.86, ySide: -botH * 0.93, yBack: -botH * 0.96, rx: neckR, zFront: neckZCenter + neckR, zBack: neckBackZ, outlineScale: 0.0 },
      { yFront: -botH - 0.036, ySide: -botH - 0.036, yBack: -botH - 0.036, rx: neckR * 0.96, zFront: neckZCenter + neckR * 0.96, zBack: neckZCenter - neckR * 0.96, outlineScale: 0.0 },
    ];
  } else {
    // === 5.5頭身 & 7頭身 DEDICATED ANIME / VTUBER HEAD TOPOLOGY ===
    // Completely independent from chibi: sleek vertical anime oval, subtle cheekbone, clean jaw turn (エラ),
    // compact petite chin, refined nose/lips/under-chin profile, and slender graceful anime neck!
    // Truly sleek vertical Japanese anime / VTuber oval (accounts for hair volume so visible face + hair reads cleanly vertical!)
    fw = params.faceWidth;
    jr = THREE.MathUtils.lerp(0.18, 0.70, params.jawRoundness);
    baseR = (isMale ? 0.0495 : 0.049) * fw;
    topH = isMale ? 0.070 : 0.068;
    botH = isMale ? 0.079 : 0.076;
    zFMax = isMale ? 0.0625 : 0.062;
    zBMax = isMale ? -0.0745 : -0.074;
    neckR = isMale ? 0.020 : 0.0185;

    // Slender vertical anime cheek-to-chin taper (skin taller than wide even below bangs!)
    const cheekboneW = baseR * (isMale ? 0.93 : 0.94);
    const midCheekW = baseR * (isMale ? 0.84 : 0.855);
    const jawCornerW = baseR * THREE.MathUtils.lerp(isMale ? 0.64 : 0.65, isMale ? 0.71 : 0.72, jr);
    const lowerJawW = baseR * THREE.MathUtils.lerp(isMale ? 0.42 : 0.43, isMale ? 0.49 : 0.50, jr);
    const chinW = baseR * THREE.MathUtils.lerp(isMale ? 0.19 : 0.19, isMale ? 0.25 : 0.25, jr);

    const mouthZ = zFMax * 0.895;
    const lowerLipZ = zFMax * 0.855;
    chinTipZ = zFMax * (isMale ? 0.805 : 0.79);

    // Strictly monotonic zBack & taut under-chin (chinW is NOT clamped to neckR so chin tapers cleanly!)
    const neckBackZ = neckZCenter - neckR;
    const chinRingRx = chinW;
    const underChinRx = neckR * 0.98;

    sections = [
      // 0..4: Cranium strictly following spherical hair dome ratios (zero bald poke-through!)
      { yFront: topH, ySide: topH, yBack: topH, rx: 0.002, zFront: -0.004, zBack: -0.008 },
      { yFront: topH * 0.95, ySide: topH * 0.95, yBack: topH * 0.95, rx: baseR * 0.30, zFront: zFMax * 0.29, zBack: zBMax * 0.30 },
      { yFront: topH * 0.82, ySide: topH * 0.82, yBack: topH * 0.82, rx: baseR * 0.56, zFront: zFMax * 0.55, zBack: zBMax * 0.56 },
      { yFront: topH * 0.58, ySide: topH * 0.58, yBack: topH * 0.58, rx: baseR * 0.80, zFront: zFMax * 0.80, zBack: zBMax * 0.80 },
      { yFront: topH * 0.30, ySide: topH * 0.30, yBack: topH * 0.30, rx: baseR * 0.945, zFront: zFMax * 0.955, zBack: zBMax * 0.945 },
      // 5: Brow / temples
      { yFront: topH * 0.08, ySide: topH * 0.08, yBack: topH * 0.06, rx: baseR * 0.985, zFront: zFMax * 0.99, zBack: zBMax * 0.99 },
      // 6: Eyes (continues smoothly from temples)
      { yFront: -0.012, ySide: -0.012, yBack: -0.015, rx: cheekboneW, zFront: zFMax * 0.975, zBack: zBMax * 0.94 },
      // 7: Soft healthy cheek apex
      { yFront: -botH * 0.45, ySide: -botH * 0.45, yBack: -botH * 0.46, rx: midCheekW, zFront: zFMax * 0.95, zBack: zBMax * 0.78 },
      // 8: Clean anime jaw corner at mouth level
      { yFront: -botH * 0.70, ySide: -botH * 0.69, yBack: -botH * 0.69, rx: jawCornerW, zFront: mouthZ, zBack: zBMax * 0.58 },
      // 9: Graceful vertical lower jawline tapering toward chin
      { yFront: -botH * 0.87, ySide: -botH * 0.82, yBack: -botH * 0.81, rx: lowerJawW, zFront: lowerLipZ, zBack: THREE.MathUtils.lerp(zBMax * 0.58, neckBackZ, 0.58) },
      // 10: Petite softly-rounded vertical anime oval chin tip
      { yFront: -botH, ySide: -botH * 0.91, yBack: -botH * 0.89, rx: chinRingRx, zFront: chinTipZ, zBack: neckBackZ - 0.001 },
      // 11: Taut under-chin floor tucked cleanly inside slender neck width (ZERO bulge behind jaw!)
      { yFront: -botH * 0.91, ySide: -botH * 0.94, yBack: -botH * 0.92, rx: underChinRx, zFront: chinTipZ * 0.44, zBack: neckBackZ, outlineScale: 0.0 },
      // 12: Crisp high throat corner joining slender neck seamlessly
      { yFront: -botH * 0.86, ySide: -botH * 0.96, yBack: -botH * 0.96, rx: neckR, zFront: neckZCenter + neckR, zBack: neckBackZ, outlineScale: 0.0 },
      // 13: Integrated upper neck collar entering torso neck invisibly
      { yFront: -botH - 0.036, ySide: -botH - 0.036, yBack: -botH - 0.036, rx: neckR * 0.96, zFront: neckZCenter + neckR * 0.96, zBack: neckZCenter - neckR * 0.96, outlineScale: 0.0 },
    ];
  }

  // Smooth cubic Catmull-Rom evaluation along face stations (0..11) for zero polygonal faceting!
  const catmull = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  };

  const ringCount = 104;
  const radialSegs = 68;

  const sampleSection = (uSec: number): Required<HeadCrossSection> => {
    const maxIdx = sections.length - 1;
    const f = THREE.MathUtils.clamp(uSec * maxIdx, 0, maxIdx);
    const i1 = Math.min(maxIdx - 1, Math.floor(f));
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(maxIdx, i1 + 1);
    const i3 = Math.min(maxIdx, i1 + 2);
    const t = f - i1;
    const a = sections[i1];
    const b = sections[i2];

    // Silky continuous C2 Catmull-Rom across entire face down to chin tip (ZERO normal kink below mouth!),
    // only clamping downward Y overshoot at chin tip (i1 === 9) so double chin can never form!
    const blend = (k: 'yFront' | 'ySide' | 'yBack' | 'rx' | 'zFront' | 'zBack') => {
      const st = t * t * (3 - 2 * t);
      if (i1 >= 10) {
        return THREE.MathUtils.lerp(a[k], b[k], st);
      }
      const cVal = catmull(sections[i0][k], a[k], b[k], sections[i3][k], t);
      const lVal = THREE.MathUtils.lerp(a[k], b[k], st);
      const mixed = cVal * 0.7 + lVal * 0.3;
      if (i1 === 9 && (k === 'yFront' || k === 'ySide' || k === 'yBack')) {
        return THREE.MathUtils.clamp(mixed, Math.min(a[k], b[k]), Math.max(a[k], b[k]));
      }
      return mixed;
    };

    const st = t * t * (3 - 2 * t);
    return {
      yFront: blend('yFront'),
      ySide: blend('ySide'),
      yBack: blend('yBack'),
      rx: Math.max(0.002, blend('rx')),
      zFront: blend('zFront'),
      zCenterDelta: 0,
      centerWidth: 0.25,
      zBack: blend('zBack'),
      outlineScale: THREE.MathUtils.lerp(a.outlineScale ?? 1, b.outlineScale ?? 1, st),
    };
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const outlineScales: number[] = [];
  const indices: number[] = [];

  const noseYPos = isChibi ? -0.043 : -0.038;
  const eyeYPos = isChibi ? -0.022 : -0.017;
  const mouthYPos = isChibi ? -0.065 : isMale ? -0.058 : -0.056;

  for (let r = 0; r <= ringCount; r++) {
    const uSec = r / ringCount;
    const sec = sampleSection(uSec);
    // Keep front jaw/chin cross-section strictly round (rzFront <= 1.06 * rx) so top-down & 45° views
    // NEVER form a narrow bird-beak wedge, while back half stays strictly monotonic into the neck (ZERO back step!)
    const midZ = (sec.zFront + sec.zBack) * 0.5;
    const zSide = Math.min(sec.zFront - 0.002, Math.max(midZ, sec.zFront - sec.rx * 1.06));
    const rzFront = Math.max(0.002, sec.zFront - zSide);
    const rzBack = Math.max(0.002, zSide - sec.zBack);
    const sectionF = uSec * (sections.length - 1);

    for (let seg = 0; seg <= radialSegs; seg++) {
      const theta = (seg / radialSegs) * Math.PI * 2; // 0 = front (+Z), PI/2 = +X, PI = back (-Z)
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const absSin = Math.abs(sinT);

      const y =
        cosT >= 0
          ? THREE.MathUtils.lerp(sec.ySide, sec.yFront, Math.pow(cosT, 1.35))
          : THREE.MathUtils.lerp(sec.ySide, sec.yBack, Math.pow(-cosT, 1.35));

      let x = sinT * sec.rx;
      let z = zSide + cosT * (cosT >= 0 ? rzFront : rzBack);

      // Sculpted classic Japanese anime 90° side profile (crisp nose, delicate lips, subtle chin indent, zero flat wall!)
      if (sectionF > 4.8 && sectionF < 10.3 && cosT > 0.15) {
        const frontW = smoothstep(0.15, 0.85, cosT);
        const centerW = smoothstep(0.62, 0.92, cosT);

        // 1. Natural nasal-root / eye-socket bridge dip between forehead & nose
        const eyeDip = Math.exp(-Math.pow((y - (eyeYPos - 0.002)) / 0.015, 2)) * Math.exp(-Math.pow(sinT / 0.34, 2));
        z -= eyeDip * frontW * (isChibi ? 0.0018 : 0.0034);

        // 2. Petite classic Japanese anime nose (graceful bridge -> cute subtle tip -> clean underside, never sticking out!)
        const noseX = Math.exp(-Math.pow(sinT / (isChibi ? 0.14 : 0.135), 2));
        const dyNose = y - noseYPos;
        const noseSigma = dyNose >= 0 ? (isChibi ? 0.014 : 0.0145) : isChibi ? 0.008 : 0.0074;
        const noseBell = Math.exp(-Math.pow(dyNose / noseSigma, 2));
        const noseH = isChibi ? 0.0085 : isMale ? 0.0108 : 0.0092;
        z += noseX * noseBell * centerW * noseH;

        // 3. Smooth graceful anime side-profile mouth -> chin curve (ZERO protruding lips, ZERO under-lip dent / しゃくれ!)
        if (!isChibi) {
          const mouthProfileX = Math.exp(-Math.pow(sinT / 0.18, 2)) * centerW;
          const upperLip = Math.exp(-Math.pow((y - (mouthYPos + 0.003)) / 0.0065, 2));
          const lowerLip = Math.exp(-Math.pow((y - (mouthYPos - 0.005)) / 0.007, 2));
          z += mouthProfileX * (upperLip * 0.0005 + lowerLip * 0.0003);
        }

        // 4. Minimal natural cheek contour (removed forced ear-to-cheek puffiness that made the face look overly round!)
        const cheekY = Math.exp(-Math.pow((y - (noseYPos - 0.005)) / 0.028, 2));
        const cheekPos = Math.exp(-Math.pow((absSin - 0.44) / 0.22, 2));
        const cheekAmt = (isChibi ? (isMale ? 0.0006 : 0.0018) : isMale ? 0.0 : 0.0010) * (0.75 + jr * 0.35);
        z += cheekY * cheekPos * frontW * cheekAmt;
      }

      positions.push(x, y, z);

      // Selective outline: ZERO outline on front-center face features & smooth fade before under-chin/neck join
      // (eliminates BOTH fake 2nd mouth AND the thin horizontal brown line across the neck in 90° profile!)
      const frontCenterSuppress =
        sectionF > 5.0 && sectionF < 10.6 ? 1 - smoothstep(0.62, 0.90, cosT) : 1.0;
      const underChinSuppress = 1 - smoothstep(9.5, 10.1, sectionF);
      outlineScales.push(sec.outlineScale * frontCenterSuppress * underChinSuppress);

      // Seamless distortion-free Frontal UV Mapping (fixed vertical reference keeps eyes/nose/mouth aligned with compact chin!)
      const uvRefH = isChibi ? topH + botH + 0.016 : isMale ? 0.180 : 0.174;
      const rawU = THREE.MathUtils.clamp(0.5 + x / (baseR * (isChibi ? 2.24 : 2.48)), 0.04, 0.96);
      const rawV = THREE.MathUtils.clamp(0.5 + (y - 0.004) / uvRefH, 0.04, 0.96);
      const frontMask = smoothstep(-0.08, 0.14, cosT);
      const chinMask = 1 - smoothstep(10.0, 10.6, sectionF);
      const crownMask = smoothstep(0.15, 0.45, sectionF);
      const edgeU = sinT >= 0 ? 0.985 : 0.015;
      const u = THREE.MathUtils.lerp(edgeU, rawU, frontMask);
      const v = THREE.MathUtils.lerp(0.015, rawV, chinMask * crownMask);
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

  const headGeo = new THREE.BufferGeometry();
  headGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  headGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  headGeo.setIndex(indices);
  headGeo.computeVertexNormals();

  const headMesh = new THREE.Mesh(headGeo, faceMat);
  headMesh.name = 'HeadMesh';
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  group.add(headMesh);

  // Delicate Japanese anime ink outline along outer cheeks & jawline ONLY (zero dark creases on face/neck!)
  if (params.outline) {
    const outGeo = headGeo.clone();
    const oPos = outGeo.attributes.position;
    const oNorm = outGeo.attributes.normal;
    for (let i = 0; i < oPos.count; i++) {
      const sc = 0.0016 * (outlineScales[i] ?? 1);
      oPos.setXYZ(
        i,
        oPos.getX(i) + oNorm.getX(i) * sc,
        oPos.getY(i) + oNorm.getY(i) * sc,
        oPos.getZ(i) + oNorm.getZ(i) * sc
      );
    }
    const outlineMat = new THREE.MeshBasicMaterial({
      color: '#5a3d38',
      side: THREE.BackSide,
    });
    const outlineMesh = new THREE.Mesh(outGeo, outlineMat);
    outlineMesh.name = 'HeadOutline';
    group.add(outlineMesh);
  }

  // 3. Cute Sculpted Anime Ears + Earrings
  const earCol = params.earringColor || params.accessoryColor;
  const earringMat = createCharMaterial(params.shading, {
    color: earCol,
    roughness: 0.22,
    metalness: 0.72,
  });
  const gemMat = createCharMaterial(params.shading, {
    color: earCol,
    emissive: earCol,
    emissiveIntensity: 0.35,
    roughness: 0.14,
    metalness: 0.3,
  });

  const hasLongSideHair =
    params.hairStyle === 'long' || params.hairStyle === 'sidewave' || params.hairStyle === 'bob';
  for (const side of [-1, 1]) {
    const earGroup = new THREE.Group();
    // Firmly seated INTO the side of the temple/cheek so ears NEVER detach or float on 5.5/7頭身 or Chibi!
    const earOffsetMult = isChibi
      ? hasLongSideHair
        ? 0.89
        : 0.94
      : hasLongSideHair
        ? 0.78
        : 0.85;
    earGroup.position.set(side * (baseR * earOffsetMult), isChibi ? -0.028 : -0.024, isChibi ? -0.008 : -0.006);
    earGroup.rotation.y = side * (hasLongSideHair ? 0.26 : 0.34);
    earGroup.rotation.z = -side * 0.12;

    const earGeo = new THREE.SphereGeometry(isChibi ? 0.021 : 0.0185, 16, 14);
    earGeo.scale(0.46, 1.22, 0.78);
    const outerEar = new THREE.Mesh(earGeo, skinMat);
    outerEar.castShadow = true;
    earGroup.add(outerEar);

    if (params.outline) {
      const earOutGeo = earGeo.clone();
      const ePos = earOutGeo.attributes.position;
      const eNorm = earOutGeo.attributes.normal;
      for (let i = 0; i < ePos.count; i++) {
        ePos.setXYZ(
          i,
          ePos.getX(i) + eNorm.getX(i) * 0.0014,
          ePos.getY(i) + eNorm.getY(i) * 0.0014,
          ePos.getZ(i) + eNorm.getZ(i) * 0.0014
        );
      }
      earGroup.add(
        new THREE.Mesh(
          earOutGeo,
          new THREE.MeshBasicMaterial({ color: '#5a3d38', side: THREE.BackSide })
        )
      );
    }

    const innerEar = new THREE.Mesh(new THREE.SphereGeometry(isChibi ? 0.013 : 0.011, 12, 10), earInnerMat);
    innerEar.scale.set(0.36, 0.96, 0.56);
    innerEar.position.set(side * 0.0038, 0, 0.004);
    earGroup.add(innerEar);

    if (params.earrings === 'stud') {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 12, 10), earringMat);
      stud.position.set(side * 0.004, -0.017, 0.005);
      earGroup.add(stud);
    } else if (params.earrings === 'hoop') {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.0095, 0.0018, 8, 20), earringMat);
      hoop.position.set(side * 0.004, -0.024, 0.004);
      hoop.rotation.y = Math.PI * 0.42;
      earGroup.add(hoop);
    } else if (params.earrings === 'drop') {
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 10, 8), earringMat);
      pin.position.set(side * 0.004, -0.017, 0.005);
      earGroup.add(pin);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.001, 0.001, 0.014, 6), earringMat);
      chain.position.set(side * 0.004, -0.025, 0.005);
      earGroup.add(chain);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.0072, 0), gemMat);
      crystal.scale.set(0.75, 1.35, 0.75);
      crystal.position.set(side * 0.004, -0.036, 0.005);
      earGroup.add(crystal);
    }

    group.add(earGroup);
  }

  // Control anchors for Three.js / VTuber rig
  const leftEyeBlink = new THREE.Group();
  leftEyeBlink.name = 'LeftEyeBlink';
  leftEyeBlink.position.set(0.035 * fw, -0.01, 0.088);
  group.add(leftEyeBlink);

  const rightEyeBlink = new THREE.Group();
  rightEyeBlink.name = 'RightEyeBlink';
  rightEyeBlink.position.set(-0.035 * fw, -0.01, 0.088);
  group.add(rightEyeBlink);

  const mouthGroup = new THREE.Group();
  mouthGroup.name = 'Mouth';
  mouthGroup.position.set(0, -0.066, 0.088);
  group.add(mouthGroup);

  // 3.5 Sculpted 3D Long Sage Beard Geometry (for 'sageBeard' using independent facialHairColor!)
  if (params.facialHair === 'sageBeard') {
    const beardMat = createCharMaterial(params.shading, {
      color: params.facialHairColor || params.hairColor,
      roughness: 0.78,
    });
    const beardGroup = new THREE.Group();
    beardGroup.name = 'SageBeard3D';

    const beardLen = isChibi ? 0.115 : 0.165;
    const beardGeo = new THREE.ConeGeometry(baseR * 0.56, beardLen, 16);
    beardGeo.scale(1.0, 1.0, 0.54);
    const beardMesh = new THREE.Mesh(beardGeo, beardMat);
    beardMesh.rotation.x = Math.PI;
    beardMesh.position.set(0, -botH - beardLen * 0.34, chinTipZ * 0.85);
    beardMesh.castShadow = true;
    beardGroup.add(beardMesh);

    for (const side of [-1, 1]) {
      const mCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -botH * 0.64, zFMax * 0.96),
        new THREE.Vector3(side * 0.028, -botH * 0.67, zFMax * 0.95),
        new THREE.Vector3(side * 0.052, -botH * 0.84, zFMax * 0.82),
      ]);
      beardGroup.add(new THREE.Mesh(new THREE.TubeGeometry(mCurve, 10, 0.0085, 8, false), beardMat));
    }
    group.add(beardGroup);
  }

  // 4. Glasses Accessory (丸メガネ / スクエア / アンダーリム / サングラス / モノクル)
  if (params.glasses !== 'none') {
    const glassesGroup = new THREE.Group();
    glassesGroup.name = 'Glasses';
    const frameMat = createCharMaterial(params.shading, {
      color: params.glassesColor,
      roughness: 0.24,
      metalness: 0.62,
    });
    const isSun = params.glasses === 'sunglasses';
    const lensMat = new THREE.MeshStandardMaterial({
      color: isSun ? '#111827' : '#e0f2fe',
      transparent: true,
      opacity: isSun ? 0.84 : 0.18,
      roughness: 0.06,
      metalness: isSun ? 0.35 : 0.1,
    });

    const gy = (isChibi ? -0.022 : -0.017) + params.eyeHeight * 0.028;
    // Snug glasses & monocle fit hugging the orbital rim & nasal bridge (NEVER floating out in front of the face!)
    const isMonocle = params.glasses === 'monocle';
    const gz = isMonocle ? zFMax - 0.004 : zFMax - 0.0025;
    const gx = (isChibi ? 0.034 : 0.023) * params.eyeSpacing * fw;
    const gr = (isChibi ? 0.0218 : 0.0152) * (0.9 + params.eyeSize * 0.1);
    // Guarantee a crisp clean nose bridge gap between left & right lenses (NEVER fused at x = 0!)
    const maxHalfW = gx - (isChibi ? 0.008 : 0.0052);

    const sides: (-1 | 1)[] = isMonocle ? [1] : [-1, 1];
    let outerEdgeX = gx + gr;
    let hingeY = gy + gr * 0.25;
    let innerEdgeX = gx - gr;
    let innerEdgeZ = gz;
    let outerEdgeZ = gz;

    for (const side of sides) {
      if (params.glasses === 'round' || isMonocle) {
        const rr = Math.min(gr, maxHalfW);
        const rotMag = isMonocle ? 0.30 : 0.19;
        const rotY = side * rotMag;
        outerEdgeX = gx + rr * Math.cos(rotMag);
        innerEdgeX = gx - rr * Math.cos(rotMag);
        innerEdgeZ = gz + rr * Math.sin(rotMag);
        outerEdgeZ = gz - rr * Math.sin(rotMag);
        hingeY = gy + rr * 0.28;

        const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.0022, 10, 28), frameMat);
        ring.position.set(side * gx, gy, gz);
        ring.rotation.y = rotY;
        glassesGroup.add(ring);

        const lens = new THREE.Mesh(new THREE.CircleGeometry(rr - 0.001, 24), lensMat);
        lens.position.set(side * gx, gy, gz);
        lens.rotation.y = rotY;
        glassesGroup.add(lens);

        if (isMonocle) {
          // Delicate monocle chain hanging naturally from the outer rim, hugging cheek curve cleanly back toward the ear!
          const rimOuterX = gx + rr * Math.cos(0.30);
          const rimOuterZ = gz - rr * Math.sin(0.30);
          const chainCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(rimOuterX, gy - 0.002, rimOuterZ),
            new THREE.Vector3(baseR * 0.96, gy - 0.032, rimOuterZ - 0.024),
            new THREE.Vector3(baseR * 0.98, gy - 0.026, -0.012),
          ]);
          glassesGroup.add(new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 16, 0.0012, 6, false), frameMat));
        }
      } else if (params.glasses === 'halfRim') {
        const sw = Math.min(gr * 1.12, maxHalfW);
        const sh = gr * 0.72;
        const rotMag = 0.18;
        outerEdgeX = gx + sw * Math.cos(rotMag);
        innerEdgeX = gx - sw * Math.cos(rotMag);
        innerEdgeZ = gz + sw * Math.sin(rotMag);
        outerEdgeZ = gz - sw * Math.sin(rotMag);
        hingeY = gy + sh * 0.34;

        const underCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-sw, sh * 0.34, 0),
          new THREE.Vector3(-sw * 0.92, -sh, 0),
          new THREE.Vector3(0, -sh * 1.06, 0.001),
          new THREE.Vector3(sw * 0.92, -sh, 0),
          new THREE.Vector3(sw, sh * 0.34, 0),
        ]);
        const halfFrame = new THREE.Mesh(new THREE.TubeGeometry(underCurve, 22, 0.0024, 8, false), frameMat);
        halfFrame.position.set(side * gx, gy, gz);
        halfFrame.rotation.y = side * rotMag;
        glassesGroup.add(halfFrame);

        const lens = new THREE.Mesh(new THREE.PlaneGeometry(sw * 1.9, sh * 1.65), lensMat);
        lens.position.set(side * gx, gy - sh * 0.12, gz);
        lens.rotation.y = side * rotMag;
        glassesGroup.add(lens);
      } else {
        // Authentic Square Glasses & Wayfarer-style Sunglasses:
        // Separate left & right lenses hugging face curvature with crisp nose bridge + temples at UPPER-OUTER corners!
        const sw = Math.min(gr * (isSun ? 1.16 : 1.08), maxHalfW);
        const sh = gr * (isSun ? 0.82 : 0.74);
        const rotMag = 0.18;
        outerEdgeX = gx + sw * Math.cos(rotMag);
        innerEdgeX = gx - sw * Math.cos(rotMag);
        innerEdgeZ = gz + sw * Math.sin(rotMag);
        outerEdgeZ = gz - sw * Math.sin(rotMag);
        // Attach temples cleanly at the UPPER outer corner (NEVER vertical center!)
        hingeY = gy + sh * 0.76;

        const pts = [
          new THREE.Vector3(-sw * 0.90, -sh, 0),
          new THREE.Vector3(sw * 0.90, -sh, 0),
          new THREE.Vector3(sw, sh * 0.88, 0),
          new THREE.Vector3(-sw, sh * 0.88, 0),
          new THREE.Vector3(-sw * 0.90, -sh, 0),
        ];
        const sqCurve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.16);
        const sqFrame = new THREE.Mesh(
          new THREE.TubeGeometry(sqCurve, 32, isSun ? 0.0032 : 0.0023, 8, true),
          frameMat
        );
        sqFrame.position.set(side * gx, gy, gz);
        sqFrame.rotation.y = side * rotMag;
        glassesGroup.add(sqFrame);

        const lensShape = new THREE.Shape();
        lensShape.moveTo(-sw * 0.88, -sh * 0.94);
        lensShape.lineTo(sw * 0.88, -sh * 0.94);
        lensShape.lineTo(sw * 0.96, sh * 0.84);
        lensShape.lineTo(-sw * 0.96, sh * 0.84);
        lensShape.closePath();
        const lens = new THREE.Mesh(new THREE.ShapeGeometry(lensShape), lensMat);
        lens.position.set(side * gx, gy, gz);
        lens.rotation.y = side * rotMag;
        glassesGroup.add(lens);
      }

      if (params.glasses !== 'monocle') {
        const endPiece = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0045, 0.005), frameMat);
        endPiece.position.set(side * (outerEdgeX + 0.0015), hingeY, outerEdgeZ - 0.001);
        glassesGroup.add(endPiece);

        const earTopY = -0.004;
        const armCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * (outerEdgeX + 0.002), hingeY, outerEdgeZ - 0.0015),
          new THREE.Vector3(side * (baseR * 1.03), hingeY * 0.65 + earTopY * 0.35, 0.025),
          new THREE.Vector3(side * (baseR * 1.02), earTopY, -0.012),
          new THREE.Vector3(side * (baseR * 0.98), earTopY - 0.016, -0.032),
        ]);
        glassesGroup.add(
          new THREE.Mesh(new THREE.TubeGeometry(armCurve, 16, isSun ? 0.0024 : 0.0019, 6, false), frameMat)
        );
      }
    }

    if (params.glasses !== 'monocle') {
      const bridgeY = isSun || params.glasses === 'square' ? gy + gr * 0.36 : gy + 0.004;
      const bridgeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-innerEdgeX, bridgeY, innerEdgeZ),
        new THREE.Vector3(0, bridgeY + 0.003, innerEdgeZ + 0.0015),
        new THREE.Vector3(innerEdgeX, bridgeY, innerEdgeZ),
      ]);
      glassesGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(bridgeCurve, 10, isSun ? 0.0028 : 0.0020, 6, false), frameMat)
      );
    }
    group.add(glassesGroup);
  }

  // 5. Head Accessories (Headphones / Cat Ears / Ribbon — anchored flush on skull/hair with independent color!)
  if (params.headAccessory !== 'none') {
    const accGroup = new THREE.Group();
    accGroup.name = 'HeadAccessory';
    const headAccCol = params.headAccessoryColor || params.accessoryColor;
    const accMat = createCharMaterial(params.shading, {
      color: headAccCol,
      roughness: 0.35,
      metalness: 0.16,
    });
    const darkMat = createCharMaterial(params.shading, {
      color: '#1e222e',
      roughness: 0.45,
      metalness: 0.22,
    });

    const volS = Math.max(1.0, 1 + (params.hairVolume - 1) * 0.28);

    if (params.headAccessory === 'headphones') {
      const bandR = baseR * 1.12 * volS;
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(bandR, 0.009, 12, 32, Math.PI * 1.06),
        darkMat
      );
      band.position.set(0, 0.004, -0.008);
      band.rotation.z = -0.09;
      band.scale.set(1.0, (topH * 1.08 * volS) / bandR, 1);
      accGroup.add(band);

      for (const side of [-1, 1]) {
        const cup = new THREE.Group();
        cup.position.set(side * (baseR * 1.06) * volS, -0.018, -0.008);
        cup.rotation.z = side * Math.PI * 0.5;

        const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.016, 22), darkMat);
        cup.add(cushion);
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.034, 0.02, 22), accMat);
        shell.position.y = -0.014;
        cup.add(shell);
        const glowRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.022, 0.0034, 8, 22),
          createCharMaterial(params.shading, {
            color: headAccCol,
            emissive: headAccCol,
            emissiveIntensity: 0.55,
          })
        );
        glowRing.rotation.x = Math.PI / 2;
        glowRing.position.y = -0.024;
        cup.add(glowRing);
        accGroup.add(cup);
      }
    } else if (params.headAccessory === 'catEars') {
      const hasOdango = params.hairStyle === 'odango';
      const earS = isChibi ? 1.0 : 0.84;
      const bandR = baseR * 1.05 * volS;
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(bandR, 0.0045 * earS, 8, 28, Math.PI * 0.96),
        darkMat
      );
      // When paired with twin odango buns, tilt & slide the cat-ear headband slightly forward on the crown
      // so both the cat ears and the twin buns show clearly with zero overlap!
      band.position.set(0, 0.002, hasOdango ? 0.020 * earS : 0.0);
      band.rotation.x = hasOdango ? 0.16 : 0.0;
      band.rotation.z = 0.06;
      band.scale.set(1.0, (topH * 1.04 * volS) / bandR, 1);
      accGroup.add(band);

      const innerPink = createCharMaterial(params.shading, {
        color: '#ffb3c6',
        roughness: 0.65,
        side: THREE.DoubleSide,
      });

      // Sculpted 3D Cupped Anime Cat Ear:
      // Smoothly convex plush outer back + rounded triangular ear edges + authentic concave front hollow + soft pink inner lining!
      const buildSculptedCatEarGeo = (wBase: number, earH: number, depthBack: number) => {
        const rings = 14;
        const segs = 28;
        const pos: number[] = [];
        const idx: number[] = [];
        for (let r = 0; r <= rings; r++) {
          const t = r / rings; // 0 = base on headband, 1 = softly rounded cat-ear tip
          const y = t * earH;
          // Plush rounded-triangle anime cat ear silhouette (full lower half, gently curved sides, softly rounded apex)
          const wProfile = Math.pow(Math.cos(t * Math.PI * 0.5), 0.72) * (1 + 0.14 * Math.sin(t * Math.PI));
          const rxE = Math.max(0.0012, wBase * wProfile);
          const dProfile = Math.pow(1 - t, 0.62);
          const rzBack = Math.max(0.0012, depthBack * dProfile);
          const rzRim = Math.max(0.001, depthBack * 0.42 * dProfile);
          // Subtle graceful backward ear curve near tip
          const tipBendZ = -Math.pow(t, 2.2) * depthBack * 0.35;

          for (let s = 0; s <= segs; s++) {
            const ang = (s / segs) * Math.PI * 2; // 0 = front (+Z), PI/2 = +X, PI = back (-Z)
            const sinA = Math.sin(ang);
            const cosA = Math.cos(ang);
            const x = sinA * rxE;
            let z: number;
            if (cosA >= 0) {
              // Concave front cup: outer rims protrude gently forward (+rzRim), while center scoops inward!
              const rimMask = Math.pow(Math.abs(sinA), 1.6);
              const cupDepth = Math.sin(t * Math.PI) * depthBack * 0.48 * Math.pow(cosA, 1.3);
              z = cosA * rzRim * (0.25 + 0.75 * rimMask) - cupDepth + tipBendZ;
            } else {
              // Full plush rounded back shell
              z = cosA * rzBack + tipBendZ;
            }
            pos.push(x, y, z);
          }
        }
        const stride = segs + 1;
        for (let r = 0; r < rings; r++) {
          for (let s = 0; s < segs; s++) {
            const a = r * stride + s;
            const b = a + 1;
            const c = (r + 1) * stride + s;
            const d = c + 1;
            idx.push(a, c, b, b, c, d);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
      };

      const buildInnerEarLiningGeo = (wBase: number, earH: number, depthBack: number) => {
        const rings = 10;
        const segs = 12;
        const pos: number[] = [];
        const idx: number[] = [];
        for (let r = 0; r <= rings; r++) {
          const t = 0.08 + (r / rings) * 0.76;
          const y = t * earH;
          const wProfile = Math.pow(Math.cos(t * Math.PI * 0.5), 0.72) * (1 + 0.14 * Math.sin(t * Math.PI));
          const rxInner = wBase * wProfile * 0.64;
          const dProfile = Math.pow(1 - t, 0.62);
          const rzRim = depthBack * 0.42 * dProfile;
          const tipBendZ = -Math.pow(t, 2.2) * depthBack * 0.35;

          for (let s = 0; s <= segs; s++) {
            const u = (s / segs) * 2 - 1; // -1..1 across front cup
            const ang = u * Math.PI * 0.42;
            const sinA = Math.sin(ang);
            const cosA = Math.cos(ang);
            const x = sinA * rxInner;
            const rimMask = Math.pow(Math.abs(sinA), 1.6);
            const cupDepth = Math.sin(t * Math.PI) * depthBack * 0.48 * Math.pow(cosA, 1.3);
            const z = cosA * rzRim * (0.25 + 0.75 * rimMask) - cupDepth + tipBendZ + 0.0018 * earS;
            pos.push(x, y, z);
          }
        }
        const stride = segs + 1;
        for (let r = 0; r < rings; r++) {
          for (let s = 0; s < segs; s++) {
            const a = r * stride + s;
            const b = a + 1;
            const c = (r + 1) * stride + s;
            const d = c + 1;
            idx.push(a, b, d, a, d, c);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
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
        const ear = new THREE.Group();
        ear.position.set(
          side * baseR * (hasOdango ? 0.46 : 0.62) * volS,
          topH * (hasOdango ? 0.88 : 0.78) * volS,
          hasOdango ? 0.028 * earS : 0.004
        );
        ear.rotation.order = 'YXZ';
        ear.rotation.set(0.08, side * (hasOdango ? 0.14 : 0.22), -side * (hasOdango ? 0.24 : 0.36));

        const outerMesh = new THREE.Mesh(outerEarGeo, accMat);
        outerMesh.castShadow = true;
        ear.add(outerMesh);
        ear.add(new THREE.Mesh(innerEarGeo, innerPink));

        // Cute tiny plush fur tuft at inner base of ear
        const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.0085 * earS, 10, 8), innerPink);
        tuft.scale.set(1.25, 0.72, 0.55);
        tuft.position.set(0, 0.008 * earS, 0.003 * earS);
        ear.add(tuft);

        accGroup.add(ear);
      }
    } else if (params.headAccessory === 'ribbon') {
      // Authentic 3D Folded Cloth Ribbon Bow:
      // Real front-to-back ribbon band width (visible thickness from side!) + genuine hollow loop openings from front!
      const ribMat = createCharMaterial(params.shading, {
        color: headAccCol,
        roughness: 0.42,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const hasOdango = params.hairStyle === 'odango';
      const ribGroup = new THREE.Group();
      // Seat cleanly ON TOP of the hair dome surface along the outward normal so the bottom half of loops & tails NEVER bury into hair!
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
      const bandW = 0.025; // real front-to-back ribbon width so side view looks full & dimensional!

      for (const side of [-1, 1]) {
        const tSegs = 28;
        const wSegs = 4;
        const lPos: number[] = [];
        const lIdx: number[] = [];
        for (let it = 0; it <= tSegs; it++) {
          const t = it / tSegs;
          const u = Math.sin(t * Math.PI); // 0 at knot -> 1 at outer loop fold
          const cx = side * loopL * Math.pow(u, 0.80);
          const cy = loopH * 0.54 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
          const wHalf = bandW * 0.5 * (0.38 + 0.62 * Math.pow(u, 0.6));
          for (let iw = 0; iw <= wSegs; iw++) {
            const wFrac = (iw / wSegs) * 2 - 1; // -1 (back) .. +1 (front)
            // Subtle organic cloth pinch & slight outer openness so hollow loop reads crisply from front & 3/4!
            const openFlare = 1 + wFrac * 0.08 * u;
            const cupY = cy * openFlare;
            const pz = wFrac * wHalf;
            lPos.push(cx, cupY, pz);
          }
        }
        const stride = wSegs + 1;
        for (let it = 0; it < tSegs; it++) {
          for (let iw = 0; iw < wSegs; iw++) {
            const a = it * stride + iw;
            lIdx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
          }
        }
        const loopGeo = new THREE.BufferGeometry();
        loopGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
        loopGeo.setIndex(lIdx);
        loopGeo.computeVertexNormals();
        const loopMesh = new THREE.Mesh(loopGeo, ribMat);
        loopMesh.castShadow = true;
        ribGroup.add(loopMesh);

        // Curved swallowtail ribbon tail hanging naturally from knot with V-notched tip!
        const tailShape = new THREE.Shape();
        tailShape.moveTo(-0.007, 0);
        tailShape.lineTo(0.007, 0);
        tailShape.lineTo(0.011, -0.048);
        tailShape.lineTo(0, -0.039);
        tailShape.lineTo(-0.011, -0.048);
        tailShape.closePath();
        const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.0022, bevelEnabled: false });
        const tailMesh = new THREE.Mesh(tailGeo, ribMat);
        tailMesh.position.set(side * 0.012, -0.006, 0.004);
        tailMesh.rotation.x = -0.26;
        tailMesh.rotation.z = side * 0.36;
        tailMesh.rotation.y = side * 0.16;
        ribGroup.add(tailMesh);
      }

      // Wrapped center ribbon knot band (full front-to-back thickness matching loop band!)
      const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, bandW * 0.56, 14), ribMat);
      knot.rotation.x = Math.PI / 2;
      knot.scale.set(0.92, 1.0, 1.15);
      ribGroup.add(knot);

      accGroup.add(ribGroup);
    } else if (params.headAccessory === 'witchHat') {
      // Classic Fantasy Witch Hat (魔女のとんがり帽子): wide wavy brim + curved pointed cone + ribbon band + gold buckle!
      const hatS = isChibi ? 1.0 : 0.86;
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, topH * 0.82 * volS, -0.006);
      hatGroup.rotation.x = -0.14;
      hatGroup.rotation.z = -0.06;
      accGroup.add(hatGroup);

      // Wide sculpted wavy witch brim
      const brimR = baseR * 2.15 * volS;
      const brimGeo = new THREE.CylinderGeometry(brimR * 0.56, brimR, 0.008 * hatS, 36, 3, true);
      const bPos = brimGeo.attributes.position;
      for (let i = 0; i < bPos.count; i++) {
        const bx = bPos.getX(i);
        const by = bPos.getY(i);
        const bz = bPos.getZ(i);
        const r = Math.hypot(bx, bz);
        const edge = THREE.MathUtils.clamp((r - brimR * 0.52) / (brimR * 0.48), 0, 1);
        const ang = Math.atan2(bz, bx);
        const wave = Math.sin(ang * 3 + 0.4) * 0.010 * edge * hatS - edge * edge * 0.012 * hatS;
        bPos.setY(i, by + wave);
      }
      brimGeo.computeVertexNormals();
      const hatDoubleMat = accMat.clone();
      hatDoubleMat.side = THREE.DoubleSide;
      const brimMesh = new THREE.Mesh(brimGeo, hatDoubleMat);
      brimMesh.castShadow = true;
      hatGroup.add(brimMesh);

      // Curved pointed witch cone loft (12 rings bending gracefully backward at the tip!)
      const cRings = 14;
      const cSegs = 28;
      const cPos: number[] = [];
      const cIdx: number[] = [];
      const coneH = 0.165 * hatS;
      const coneBaseR = baseR * 1.12 * volS;
      for (let r = 0; r <= cRings; r++) {
        const t = r / cRings;
        const rad = Math.max(0.001, coneBaseR * Math.pow(1 - t, 1.12));
        const cy = t * coneH;
        const bendZ = -Math.pow(t, 2.2) * 0.062 * hatS;
        const bendX = Math.pow(t, 2.0) * 0.022 * hatS;
        for (let s = 0; s <= cSegs; s++) {
          const ang = (s / cSegs) * Math.PI * 2;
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
      const coneGeo = new THREE.BufferGeometry();
      coneGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
      coneGeo.setIndex(cIdx);
      coneGeo.computeVertexNormals();
      const coneMesh = new THREE.Mesh(coneGeo, accMat);
      coneMesh.castShadow = true;
      hatGroup.add(coneMesh);

      // Contrasting satin ribbon band & gold buckle around hat base
      const bandMat = createCharMaterial(params.shading, { color: params.topAccentColor || '#e11d48', roughness: 0.48 });
      const hatBand = new THREE.Mesh(
        new THREE.CylinderGeometry(coneBaseR * 0.96, coneBaseR * 1.04, 0.022 * hatS, 28),
        bandMat
      );
      hatBand.position.y = 0.014 * hatS;
      hatGroup.add(hatBand);

      const buckleMat = createCharMaterial(params.shading, { color: '#eab308', roughness: 0.22, metalness: 0.85 });
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.022 * hatS, 0.020 * hatS, 0.008 * hatS), buckleMat);
      buckle.position.set(0, 0.015 * hatS, coneBaseR * 1.02);
      hatGroup.add(buckle);
    } else if (params.headAccessory === 'crown') {
      // Royal Crown / Princess Tiara (王冠 / ティアラ) sitting cleanly on top of the hair dome!
      const crS = isChibi ? 1.0 : 0.84;
      const crGroup = new THREE.Group();
      crGroup.position.set(0, topH * 1.04 * volS, 0.010 * crS);
      crGroup.rotation.x = 0.14;
      accGroup.add(crGroup);

      const crownMat = createCharMaterial(params.shading, {
        color: headAccCol,
        roughness: 0.20,
        metalness: 0.86,
      });
      const crR = baseR * 0.56 * volS;
      const crBase = new THREE.Mesh(new THREE.TorusGeometry(crR, 0.0045 * crS, 10, 28), crownMat);
      crBase.rotation.x = Math.PI / 2;
      crGroup.add(crBase);

      const points = 7;
      for (let i = 0; i < points; i++) {
        const ang = (i / points) * Math.PI * 2;
        const isFront = Math.cos(ang) > 0.7;
        const pH = (isFront ? 0.032 : 0.022) * crS;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.0075 * crS, pH, 6), crownMat);
        spike.position.set(Math.sin(ang) * crR, pH * 0.52, Math.cos(ang) * crR);
        crGroup.add(spike);

        const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.0036 * crS, 8, 8), isFront ? gemMat : crownMat);
        pearl.position.set(Math.sin(ang) * crR, pH + 0.002 * crS, Math.cos(ang) * crR);
        crGroup.add(pearl);
      }
    } else if (params.headAccessory === 'beret') {
      // Cute Tilted French Artist / School Beret (ベレー帽) with sculpted top stem!
      const bS = isChibi ? 1.0 : 0.86;
      const beretGroup = new THREE.Group();
      beretGroup.position.set(0.012 * bS, topH * 0.84 * volS, -0.008);
      beretGroup.rotation.z = -0.24;
      beretGroup.rotation.x = -0.14;
      accGroup.add(beretGroup);

      const beretCap = new THREE.Mesh(new THREE.SphereGeometry(baseR * 1.24 * volS, 28, 18), accMat);
      beretCap.scale.set(1.08, 0.44, 1.12);
      beretCap.position.y = 0.016 * bS;
      beretCap.castShadow = true;
      beretGroup.add(beretCap);

      const beretRim = new THREE.Mesh(new THREE.TorusGeometry(baseR * 1.02 * volS, 0.006 * bS, 8, 28), darkMat);
      beretRim.rotation.x = Math.PI / 2;
      beretRim.position.y = -0.004 * bS;
      beretGroup.add(beretRim);

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0028 * bS, 0.0035 * bS, 0.018 * bS, 8), accMat);
      stem.position.set(0, 0.016 * bS + baseR * 0.54 * volS, 0);
      stem.rotation.z = 0.25;
      beretGroup.add(stem);
    } else if (params.headAccessory === 'maidBrim') {
      // Iconic Ruffled White Lace Maid Headdress Band (メイドカチューシャ) + twin accent side ribbons!
      const mS = isChibi ? 1.0 : 0.86;
      const laceMat = createCharMaterial(params.shading, { color: '#ffffff', roughness: 0.65, side: THREE.DoubleSide });
      const bandR = baseR * 1.08 * volS;
      const maidBand = new THREE.Mesh(
        new THREE.TorusGeometry(bandR, 0.0065 * mS, 8, 28, Math.PI * 0.94),
        accMat
      );
      maidBand.position.set(0, 0.004, 0.010);
      maidBand.rotation.z = 0.09;
      maidBand.scale.set(1.0, (topH * 1.05 * volS) / bandR, 1);
      accGroup.add(maidBand);

      // Ruffled scalloped lace arch standing proudly above the headband
      const frillCount = 13;
      for (let i = 0; i < frillCount; i++) {
        const f = i / (frillCount - 1);
        const ang = THREE.MathUtils.lerp(Math.PI * 0.14, Math.PI * 0.86, f);
        const px = Math.cos(ang) * bandR * 1.02;
        const py = Math.sin(ang) * topH * 1.08 * volS + 0.004;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.0125 * mS, 10, 8), laceMat);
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
    mouthGroup,
  };
}
