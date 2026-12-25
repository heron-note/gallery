import * as THREE from 'three';
import { CharacterParams, HairTieStyle } from '../types/character';
import { createAnimeHairTexture, createCharMaterial } from './materials';

/**
 * Builds an authentic 3D folded cloth ribbon bow with real front-to-back band width
 * (full ribbon thickness from side view) and genuine hollow loop openings from front view!
 */
function createFoldedRibbonBow(radius: number, mat: THREE.Material): THREE.Group {
  const bow = new THREE.Group();
  const loopL = radius * 1.65;
  const loopH = radius * 1.28;
  const bandW = radius * 0.92;

  for (const s of [-1, 1]) {
    const tSegs = 24;
    const wSegs = 3;
    const lPos: number[] = [];
    const lIdx: number[] = [];
    for (let it = 0; it <= tSegs; it++) {
      const t = it / tSegs;
      const u = Math.sin(t * Math.PI);
      const cx = s * loopL * Math.pow(u, 0.80);
      const cy = loopH * 0.54 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
      const wHalf = bandW * 0.5 * (0.38 + 0.62 * Math.pow(u, 0.6));
      for (let iw = 0; iw <= wSegs; iw++) {
        const wFrac = (iw / wSegs) * 2 - 1;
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
    const loopGeo = new THREE.BufferGeometry();
    loopGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
    loopGeo.setIndex(lIdx);
    loopGeo.computeVertexNormals();
    bow.add(new THREE.Mesh(loopGeo, mat));

    // Swallowtail V-notched ribbon tail
    const tailShape = new THREE.Shape();
    const tw = radius * 0.24;
    const tl = radius * 1.65;
    tailShape.moveTo(-tw * 0.8, 0);
    tailShape.lineTo(tw * 0.8, 0);
    tailShape.lineTo(tw * 1.25, -tl);
    tailShape.lineTo(0, -tl * 0.80);
    tailShape.lineTo(-tw * 1.25, -tl);
    tailShape.closePath();
    const tailMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(tailShape, { depth: 0.0018, bevelEnabled: false }),
      mat
    );
    tailMesh.position.set(s * radius * 0.36, -radius * 0.18, -0.002);
    tailMesh.rotation.z = s * 0.32;
    bow.add(tailMesh);
  }

  const knot = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.34, radius * 0.34, bandW * 0.56, 12), mat);
  knot.rotation.x = Math.PI / 2;
  knot.scale.set(0.92, 1.0, 1.15);
  bow.add(knot);
  return bow;
}

function createHairTieMesh(
  style: HairTieStyle,
  radius: number,
  mat: THREE.Material,
  bowPlacement: 'top' | 'back' | 'baseFront' = 'top'
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'HairTie';
  if (style === 'none') return g;

  if (style === 'band') {
    g.add(new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.34, 12, 24), mat));
  } else if (style === 'scrunchie') {
    const bumps = 10;
    for (let i = 0; i < bumps; i++) {
      const a = (i / bumps) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.48, 12, 10), mat);
      puff.position.set(Math.cos(a) * radius * 1.05, Math.sin(a) * radius * 1.05, 0);
      puff.scale.set(1.0, 1.0, 0.78);
      g.add(puff);
    }
  } else if (style === 'ribbon') {
    // Base band wrapping tightly around the tied hair root
    g.add(new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.28, 10, 22), mat));

    const bow = createFoldedRibbonBow(radius * (bowPlacement === 'back' ? 1.52 : 1.18), mat);
    if (bowPlacement === 'top') {
      bow.position.set(0, radius * 1.04, radius * 0.24);
      bow.rotation.x = -0.32;
    } else if (bowPlacement === 'back') {
      // Generously sized cute bow resting cleanly ON TOP-BACK of the snug ponytail ring (never tiny or buried!)
      bow.position.set(0, radius * 1.06, radius * 0.50);
      bow.rotation.x = -0.58;
    } else {
      bow.position.set(0, -radius * 0.96, radius * 0.28);
      bow.rotation.x = 0.22;
    }
    g.add(bow);
  }
  return g;
}

export interface HairBuildResult {
  group: THREE.Group;
  swayGroups: {
    object: THREE.Object3D;
    phase: number;
    amplitude: number;
    axis: 'x' | 'z';
  }[];
}

interface StrandOptions {
  points: THREE.Vector3[];
  width: number;
  thickness: number;
  segments?: number;
  rootTaper?: number;
  tipTaper?: number;
  outwardRef?: THREE.Vector3;
}

/**
 * Smooth tapered 3D hair lock with clean UVs for the painted anime strand texture.
 */
function createTexturedStrandGeometry(opts: StrandOptions): THREE.BufferGeometry {
  const segments = opts.segments ?? 14;
  const curve = new THREE.CatmullRomCurve3(opts.points);
  const curvePoints = curve.getPoints(segments);
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    tangents.push(curve.getTangent(i / segments).normalize());
  }

  const profile: [number, number][] = [
    [1.0, 0.0],
    [0.68, 0.65],
    [0.2, 0.95],
    [-0.2, 0.95],
    [-0.68, 0.65],
    [-1.0, 0.0],
    [-0.45, -0.4],
    [0.45, -0.4],
  ];
  const ringSize = profile.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const refCenter = opts.outwardRef ?? new THREE.Vector3(0, 0.01, -0.01);
  const prevNormal = new THREE.Vector3();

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

    const side = new THREE.Vector3().crossVectors(tangent, outward).normalize();

    const rootFade =
      opts.rootTaper !== undefined
        ? Math.min(1, t / Math.max(0.05, opts.rootTaper))
        : Math.min(1, 0.55 + t * 2.5);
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sleek close-fitting scalp dome with radial hair UVs (only 1.035x head radius — never a bulky helmet!).
 */
function createFittedScalpDome(
  rx: number,
  ry: number,
  rz: number,
  vol: number
): THREE.BufferGeometry {
  const segU = 44;
  const segV = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const az = (u - 0.5) * Math.PI * 2;
      const cosAz = Math.cos(az);
      const sinAz = Math.sin(az);

      const frontW = THREE.MathUtils.clamp((cosAz + 1) * 0.5, 0, 1);
      // Back hairline extends deeply down to the nape (0.85*PI) so looking from below NEVER looks sparse/bald!
      const maxPolar = THREE.MathUtils.lerp(Math.PI * 0.85, Math.PI * 0.34, Math.pow(frontW, 1.35));
      const polar = v * maxPolar;

      const sinP = Math.sin(polar);
      const cosP = Math.cos(polar);

      const domeVolS = Math.max(1.0, 1 + (vol - 1) * 0.24);
      // Snug close-fitting hair cap strictly enveloping 100% of cranium & back occiput at ANY hairVolume (ZERO bald poke-through!)
      const x = sinP * sinAz * rx * 1.05 * domeVolS;
      const y = cosP * ry * 1.038 * domeVolS + 0.002;
      const rzBack = rz * 1.18;
      const z =
        sinP * cosAz * (cosAz >= 0 ? rz * 1.05 : rzBack) * domeVolS - 0.004 * (1 - frontW);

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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Single-layer monotonic anime hair card curtain with clean [0..1] UVs mapped to the
 * alpha-feathered anime hair strand texture (like VRoid / Genshin / DQ hair cards!).
 * Bottom edge naturally feathers into crisp hand-drawn pointed anime hair tips!
 */
function createFeatheredHairCurtain(options: {
  uCount: number;
  vCount: number;
  azStart: number;
  azEnd: number;
  topPolar: number;
  rx: number;
  ry: number;
  rz: number;
  vol: number;
  yEndFn: (u: number) => number;
  radOffsetFn: (u: number, v: number) => number;
  zOffsetFn?: (u: number, v: number, y: number) => number;
  xExtraFn?: (u: number, v: number, y: number) => number;
  uvRepeatX?: number;
}): THREE.BufferGeometry {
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
    uvRepeatX = 1,
  } = options;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const volS = 1 + (vol - 1) * 0.24;
  const scaleX = rx * 1.050 * volS;
  const scaleY = ry * 1.040 * Math.max(1.0, volS);
  const scaleZFront = rz * 1.050 * volS;
  const scaleZBack = rz * 1.095 * volS;

  for (let iv = 0; iv <= vCount; iv++) {
    const v = iv / vCount; // 0 = crown root, 1 = feathered tips
    for (let iu = 0; iu <= uCount; iu++) {
      const u = iu / uCount;
      const az = THREE.MathUtils.lerp(azStart, azEnd, u);
      const sinA = Math.sin(az);
      const cosA = Math.cos(az);

      const yTop = Math.cos(topPolar) * scaleY + 0.002;
      const rTopFactor = Math.sin(topPolar);
      const yEnd = Math.min(yTop - 0.02, yEndFn(u));
      const y = THREE.MathUtils.lerp(yTop, yEnd, v);

      const domePolar =
        y > 0 ? Math.acos(THREE.MathUtils.clamp((y - 0.002) / scaleY, -1, 1)) : Math.PI * 0.5;
      const baseRFactor = Math.max(rTopFactor, Math.sin(domePolar));

      const baseRadX = scaleX * baseRFactor;
      const baseRadZ = (cosA >= 0 ? scaleZFront : scaleZBack) * baseRFactor;
      const styleOff = radOffsetFn(u, v);
      const xExtra = xExtraFn ? xExtraFn(u, v, y) : 0;
      const zExtra = zOffsetFn ? zOffsetFn(u, v, y) : 0;

      const x = sinA * Math.max(0.003, baseRadX + styleOff + xExtra);
      const z = cosA * Math.max(0.003, baseRadZ + styleOff * 0.88) - 0.005 * Math.max(0, -cosA) + zExtra;

      positions.push(x, y, z);
      // v = 0 -> canvas top (uv.y = 1), v = 1 -> canvas bottom feathered tips (uv.y = 0)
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildHair(params: CharacterParams): HairBuildResult {
  const group = new THREE.Group();
  group.name = 'HairGroup';

  const swayGroups: HairBuildResult['swayGroups'] = [];
  const isChibi = params.bodyType === 'chibi';
  const isTall = params.bodyType === 'tall';
  const isMale = params.gender === 'male';

  const roughness = THREE.MathUtils.lerp(0.76, 0.34, params.hairGloss);

  // Solid anime strand texture (for scalp cap, 3D locks, buns, ponytails)
  const solidHairTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: 'none',
    strandCount: 12,
  });

  // Crisp straight 'blunt' ぱっつん texture for straight bangs; softly feathered tips for other bangs!
  const featheredBangsTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: params.bangsStyle === 'straight' ? 'blunt' : 'feathered',
    strandCount: params.bangsStyle === 'straight' ? 8 : 11,
  });

  const featheredBackTex = createAnimeHairTexture({
    rootColorHex: params.hairColor,
    tipColorHex: params.hairTipColor,
    useGradient: params.hairUseGradient,
    gloss: params.hairGloss,
    tipStyle: 'feathered',
    strandCount: 14,
  });

  const solidHairMat = createCharMaterial(params.shading, {
    color: '#ffffff',
    map: solidHairTex,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE.DoubleSide,
  });

  const bangsHairMat = createCharMaterial(params.shading, {
    color: '#ffffff',
    map: featheredBangsTex,
    alphaTest: 0.45,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE.DoubleSide,
  });

  const backHairMat = createCharMaterial(params.shading, {
    color: '#ffffff',
    map: featheredBackTex,
    alphaTest: 0.45,
    roughness,
    metalness: params.hairGloss * 0.06,
    side: THREE.DoubleSide,
  });

  const tieMat = createCharMaterial(params.shading, {
    color: params.hairTieColor || params.accessoryColor,
    roughness: 0.45,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const vol = params.hairVolume;
  const spread = params.hairSpread;
  const hasBackHood = params.topStyle === 'hoodie' || params.topStyle === 'cloak';
  const hasBackCape = params.topStyle === 'cloak' || params.topStyle === 'tunic' || params.bodyAccessory === 'cape';
  const fw = params.faceWidth;
  const rx = (isChibi ? 0.084 : isMale ? 0.0495 : 0.049) * fw;
  const ry = isChibi ? 0.104 : isMale ? 0.070 : 0.068;
  const rz = isChibi ? 0.089 : isMale ? 0.0645 : 0.064;

  const bangsLen = params.bangsLength;
  const backLen = params.backHairLength * (isChibi ? 0.72 : 1.0);
  const crownY = ry * 1.03 * (1 + (vol - 1) * 0.24);
  const volS = 1 + (vol - 1) * 0.24;

  const addStrand = (parent: THREE.Object3D, opts: StrandOptions) => {
    const geo = createTexturedStrandGeometry(opts);
    const mesh = new THREE.Mesh(geo, solidHairMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // 1. Sleek Close-Fitting Skull Hair Cap (with anime strand shading & Angel Ring!)
  const scalpDome = new THREE.Mesh(createFittedScalpDome(rx, ry, rz, vol), solidHairMat);
  scalpDome.name = 'HairScalpDome';
  scalpDome.castShadow = false;
  scalpDome.receiveShadow = true;
  group.add(scalpDome);

  // 2. Feathered Alpha-Cut Anime Bangs (前髪 — crisp pointed hand-drawn tips, ZERO helmet bar!)
  const bangsGroup = new THREE.Group();
  bangsGroup.name = 'Bangs';
  group.add(bangsGroup);

  // Bangs graze right down to eyebrows / upper eyelashes (synced with lowered anime eye position on 5.5頭身!)
  const bangsBaseHi = isChibi ? 0.010 : 0.008;
  const bangsBaseLo = isChibi ? -0.022 : -0.020;
  const bangsTipY =
    params.bangsStyle === 'straight'
      ? THREE.MathUtils.lerp(bangsBaseHi, bangsBaseLo, THREE.MathUtils.clamp((bangsLen - 0.65) / 0.65, 0, 1))
      : THREE.MathUtils.lerp(bangsBaseHi - 0.005, bangsBaseLo - 0.010, THREE.MathUtils.clamp((bangsLen - 0.65) / 0.65, 0, 1));

  if (params.bangsStyle === 'sweptBack') {
    // Swept-up forehead-revealing bangs (デコ出し / アップバング) curving cleanly up & back over the crown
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
        return ry * 0.50 - templeSweep;
      },
      radOffsetFn: (_u, v) => 0.004 + Math.sin(v * Math.PI) * 0.008 * vol,
      uvRepeatX: 1.0,
    });
    bangsGroup.add(new THREE.Mesh(sweptGeo, bangsHairMat));
    // Sculpted swept-back hairline wave strands arching gracefully up & backward
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.24;
      addStrand(bangsGroup, {
        points: [
          new THREE.Vector3(Math.sin(a) * rx * 0.72 * volS, ry * 0.48 * volS, Math.cos(a) * rz * 1.02 * volS),
          new THREE.Vector3(Math.sin(a) * rx * 0.86 * volS, ry * 0.96 * volS, Math.cos(a) * rz * 0.88 * volS),
          new THREE.Vector3(Math.sin(a) * rx * 0.82 * volS, ry * 1.04 * volS, -rz * 0.25 * volS),
        ],
        width: 0.017 * vol,
        thickness: 0.008 * vol,
        segments: 12,
        rootTaper: 0.25,
        tipTaper: 0.85,
      });
    }
  } else if (params.bangsStyle === 'arched') {
    // Airy see-through arched bangs (シースルー / アーチ前髪) with delicate wispy center gaps & soft temple sweep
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
        const wispy = Math.sin(u * Math.PI * 7) * 0.0055;
        const templeDrop = -Math.pow(Math.abs(s), 2.1) * 0.056;
        return bangsTipY + centerArch + wispy + templeDrop;
      },
      radOffsetFn: (_u, v) => 0.002 + Math.sin(v * Math.PI) * 0.0028,
      uvRepeatX: 1.35,
    });
    bangsGroup.add(new THREE.Mesh(archGeo, bangsHairMat));
  } else if (params.bangsStyle === 'center') {
    // Authentic Silky Anime Curtain Center-Parted Bangs ("センター分け"):
    // Two close-fitting feathered hair curtains parting cleanly at x = 0 in a graceful inverted-V
    // and curving smoothly down past the outer brows & cheeks into the side hair (ZERO bulky wig arch!)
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
          // distFromPart: 0 right at the center part (x = 0) -> 1 at outer temple
          const distFromPart = side < 0 ? 1 - u : u;
          // Graceful inverted-V curtain: opens softly near mid-forehead at center, sweeps cleanly down over outer eye/cheek!
          const partArch = Math.pow(1 - distFromPart, 1.55) * (isChibi ? 0.052 : 0.058);
          const cheekSweep = Math.pow(distFromPart, 1.4) * (isChibi ? 0.068 : 0.078);
          return bangsTipY + partArch - cheekSweep;
        },
        radOffsetFn: (_u, v) => 0.0025 + Math.sin(v * Math.PI) * 0.0022,
        uvRepeatX: 0.58,
      });
      bangsGroup.add(new THREE.Mesh(centerHalfGeo, bangsHairMat));
    }
  } else if (params.bangsStyle === 'side') {
    // Authentic Silky Side-Swept Bangs ("斜め流し"):
    // Smooth feathered bangs curtain sweeping diagonally from a natural side part across the forehead toward the right ear!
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
        // u = 0 (viewer's left / part side) -> u = 1 (viewer's right / swept side toward ear)
        const s = u * 2 - 1;
        // Clean diagonal sweep: higher at left side-part (s ≈ -0.45), sweeping smoothly down toward right temple/ear!
        const partOpen = Math.exp(-Math.pow((s + 0.42) / 0.28, 2)) * 0.036;
        const diagDrop = (u - 0.25) * 0.044;
        const leftFraming = s < -0.55 ? -Math.pow((-0.55 - s) / 0.45, 1.6) * 0.042 : 0;
        return bangsTipY + partOpen - diagDrop + leftFraming;
      },
      radOffsetFn: (_u, v) => 0.0025 + Math.sin(v * Math.PI) * 0.0024,
      uvRepeatX: 1.0,
    });
    // Gently slant UVs diagonally so the painted hair strands themselves flow toward the right ear!
    const uvAttr = sideSweepGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      const uu = uvAttr.getX(i);
      const vv = uvAttr.getY(i);
      uvAttr.setX(i, uu - (1 - vv) * 0.22);
    }
    bangsGroup.add(new THREE.Mesh(sideSweepGeo, bangsHairMat));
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
        // Central forehead straight 'ぱっつん' smoothly draping down over outer temples into side hair!
        const templeDip =
          params.bangsStyle === 'straight'
            ? -Math.pow(Math.max(0, Math.abs(s) - 0.50) / 0.50, 1.85) * 0.052
            : -Math.pow(Math.abs(s), 2.0) * 0.044;
        if (params.bangsStyle === 'parted') {
          const partLift = Math.exp(-Math.pow((s + 0.24) / 0.18, 2)) * 0.024;
          return bangsTipY + templeDip + partLift;
        }
        return bangsTipY + templeDip;
      },
      // Hug forehead tightly (ONLY 2-4.5mm proud of skin — ZERO floating helmet cave!)
      radOffsetFn: (_u, v) => 0.002 + Math.sin(v * Math.PI) * 0.0025,
      uvRepeatX: 1,
    });
    const bangsMesh = new THREE.Mesh(bangsGeo, bangsHairMat);
    bangsGroup.add(bangsMesh);

    if (params.bangsStyle === 'spiky') {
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
          const templeDip = -Math.pow(Math.abs(s), 2.0) * 0.04;
          const spikyVar = Math.sin(u * Math.PI * 9 + 0.8) * 0.011;
          return bangsTipY + 0.012 + templeDip + spikyVar;
        },
        radOffsetFn: (_u, v) => 0.0045 + Math.sin(v * Math.PI) * 0.003,
        uvRepeatX: 1.15,
      });
      bangsGroup.add(new THREE.Mesh(upperLayerGeo, bangsHairMat));
    }
  }

  // 3. Cheek-Framing Side-Hair Panels (サイド髪 / もみあげ — iconic blunt hime-cut locks for himecut, short sideburns for short/spiky/slickback!)
  const isShortStyle =
    params.hairStyle === 'short' || params.hairStyle === 'spiky' || params.hairStyle === 'slickback';
  const isHime = params.hairStyle === 'himecut';
  const sideLen =
    (isShortStyle
      ? params.hairStyle === 'slickback'
        ? 0.044
        : 0.056
      : isHime
        ? isChibi
          ? 0.105
          : 0.108
        : params.hairStyle === 'bob' || params.hairStyle === 'wolf'
          ? 0.145
          : isChibi
            ? 0.205
            : 0.245) *
    (0.86 + bangsLen * 0.14);

  for (const side of [-1, 1]) {
    // For short/spiky/slickback, keep sideburns cleanly IN FRONT OF the ears so both ears show cleanly!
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
          // Crisp straight horizontal cheek-length blunt hime-cut edge!
          return 0.012 - sideLen;
        }
        const outer = side > 0 ? u : 1 - u;
        return 0.012 - sideLen * (0.68 + outer * 0.34);
      },
      radOffsetFn: (_u, v) => {
        // Gently hug temple & taper delicately inward along jawline on 5.5/7頭身 (NOT stiff vertical side bars!)
        const chinCurve =
          params.hairStyle === 'bob'
            ? -Math.pow(v, 1.8) * 0.012
            : isHime
              ? Math.sin(v * Math.PI) * 0.003 - Math.pow(v, 1.8) * 0.004
              : !isChibi
                ? -Math.pow(v, 1.55) * 0.010
                : -Math.pow(v, 2.2) * 0.004;
        return 0.002 + Math.sin(v * Math.PI) * 0.0018 + chinCurve;
      },
      uvRepeatX: isHime ? 0.55 : 0.45,
    });
    group.add(new THREE.Mesh(sidePanelGeo, isHime ? solidHairMat : backHairMat));
  }

  // 4. Feathered Alpha-Cut Back & Side Hair (sleek, hugging head cleanly, soft feathered ends!)
  const backSway = new THREE.Group();
  backSway.name = 'BackHairSway';
  group.add(backSway);

  if (params.hairStyle === 'short') {
    // Tapered boyish/short haircut: short above the ears on the sides, curving cleanly down to the back nape!
    const makeShortLayer = (radOff: number, dropExtra: number, mat: THREE.Material) =>
      createFeatheredHairCurtain({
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
          const s = Math.abs(u * 2 - 1); // 0 = center back nape, 1 = sides behind ears
          const napeCurve = Math.pow(1 - s, 1.4);
          return -0.042 - dropExtra - napeCurve * 0.068 * backLen;
        },
        radOffsetFn: (_u, v) => radOff + Math.sin(v * Math.PI) * 0.009 - Math.pow(v, 2) * 0.016,
        uvRepeatX: 1.4,
      });
    backSway.add(new THREE.Mesh(makeShortLayer(0.004, 0, backHairMat), backHairMat));
    backSway.add(new THREE.Mesh(makeShortLayer(-0.007, -0.01, solidHairMat), solidHairMat));
  } else if (params.hairStyle === 'bob') {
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
        const belowNeck = THREE.MathUtils.clamp((-0.075 - y) / 0.08, 0, 1);
        return -belowNeck * backWeight * (isChibi ? 0.055 : 0.085);
      },
      uvRepeatX: 1.4,
    });
    backSway.add(new THREE.Mesh(bobGeo, backHairMat));
    swayGroups.push({ object: backSway, phase: 0, amplitude: 0.02, axis: 'x' });
  } else if (
    params.hairStyle === 'long' ||
    params.hairStyle === 'sidewave' ||
    params.hairStyle === 'himecut' ||
    params.hairStyle === 'halfup'
  ) {
    // Sleek layered double-curtain anime long hair, hime-cut long, half-up, OR lush bouncy 3D S-curl wavy hair (ゆるウェーブ)
    const isWave = params.hairStyle === 'sidewave';
    const maxDrop = (isChibi ? 0.25 : isWave ? 0.38 : 0.43) * backLen;

    const makeLongLayer = (radBoost: number, lenMult: number, repeatX: number, phaseOff = 0) =>
      createFeatheredHairCurtain({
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
          const flare =
            Math.pow(Math.max(0, v - 0.32) / 0.68, 1.35) *
            (isChibi ? 0.030 : isWave ? 0.062 : 0.044) *
            spread;
          const waveEnv = Math.pow(Math.max(0, v - 0.18) / 0.82, 0.85);
          const wave = isWave
            ? Math.sin(v * Math.PI * 5.4 + u * Math.PI * 3.0 + phaseOff) *
              (isChibi ? 0.020 : 0.028) *
              waveEnv
            : 0;
          return radBoost + flare + wave;
        },
        // Sweep cleanly OVER any hoodie/cloak hood AND behind shoulders/cloak/back (ZERO clipping or hood piercing!)
        zOffsetFn: (u, v, y) => {
          const backWeight = Math.pow(1 - Math.abs(u * 2 - 1) * 0.55, 0.8);
          const belowNeck = THREE.MathUtils.clamp((-0.075 - y) / (isChibi ? 0.18 : 0.26), 0, 1);
          const sweep = belowNeck * belowNeck * (3 - 2 * belowNeck);
          const baseBackSweep = sweep * (hasBackCape ? (isChibi ? 0.088 : 0.135) : isChibi ? 0.052 : 0.082);
          const hoodPeakY = isChibi ? -0.14 : -0.17;
          const hoodBump = hasBackHood
            ? Math.exp(-Math.pow((y - hoodPeakY) / (isChibi ? 0.075 : 0.095), 2)) *
              (isChibi ? 0.032 : 0.046)
            : 0;
          const waveEnv = Math.pow(Math.max(0, v - 0.20) / 0.80, 0.9);
          const zWave = isWave
            ? Math.cos(v * Math.PI * 5.2 + u * Math.PI * 2.4 + phaseOff) *
              (isChibi ? 0.014 : 0.020) *
              waveEnv
            : 0;
          return -(baseBackSweep + hoodBump) * backWeight + zWave;
        },
        // Gently part outward around shoulder width (+ lush rhythmic lateral S-wave for ゆるウェーブ!)
        xExtraFn: (u, v, y) => {
          const belowNeck = THREE.MathUtils.clamp((-0.09 - y) / (isChibi ? 0.14 : 0.20), 0, 1);
          const sideWeight = Math.abs(u * 2 - 1);
          const basePart = belowNeck * sideWeight * (isChibi ? 0.032 : 0.052);
          const waveEnv = Math.pow(Math.max(0, v - 0.20) / 0.80, 0.85);
          const sideSign = u >= 0.5 ? 1 : -1;
          const xWave = isWave
            ? Math.sin(v * Math.PI * 5.2 + phaseOff + sideSign * 0.7) *
              (isChibi ? 0.018 : 0.026) *
              waveEnv *
              (0.45 + 0.55 * sideWeight)
            : 0;
          return basePart + xWave;
        },
        uvRepeatX: repeatX,
      });

    backSway.add(new THREE.Mesh(makeLongLayer(0.003, 1.0, 1.5, 0), backHairMat));
    backSway.add(new THREE.Mesh(makeLongLayer(-0.003, 0.92, 1.2, 1.2), backHairMat));

    if (isWave) {
      // Lush 3D bouncy loose S-curl ringlets framing shoulders & back so ゆるウェーブ is unmistakably wavy from ALL angles!
      const curlSpecs = [
        // 4 outer/shoulder-framing romantic S-wave curls visible right from front & 3/4 view!
        { az: 0.44, len: 0.84, ampX: 0.024, ampZ: 0.022, cycles: 2.6, phase: 0.0, w: 0.026, front: true },
        { az: -0.44, len: 0.84, ampX: 0.024, ampZ: 0.022, cycles: 2.6, phase: 0.8, w: 0.026, front: true },
        { az: 0.58, len: 0.96, ampX: 0.028, ampZ: 0.024, cycles: 2.8, phase: 1.5, w: 0.028, front: false },
        { az: -0.58, len: 0.96, ampX: 0.028, ampZ: 0.024, cycles: 2.8, phase: 2.3, w: 0.028, front: false },
        // 6 cascading staggered S-curl waves across the back & sides
        { az: 0.72, len: 1.02, ampX: 0.026, ampZ: 0.026, cycles: 3.0, phase: 0.4, w: 0.029, front: false },
        { az: -0.72, len: 1.02, ampX: 0.026, ampZ: 0.026, cycles: 3.0, phase: 1.9, w: 0.029, front: false },
        { az: 0.86, len: 1.06, ampX: 0.024, ampZ: 0.028, cycles: 3.1, phase: 1.1, w: 0.030, front: false },
        { az: -0.86, len: 1.06, ampX: 0.024, ampZ: 0.028, cycles: 3.1, phase: 2.7, w: 0.030, front: false },
        { az: 0.96, len: 1.08, ampX: 0.022, ampZ: 0.028, cycles: 3.2, phase: 0.2, w: 0.030, front: false },
        { az: -0.96, len: 1.08, ampX: 0.022, ampZ: 0.028, cycles: 3.2, phase: 1.7, w: 0.030, front: false },
      ];
      const backSweepMax = hasBackCape ? (isChibi ? 0.095 : 0.145) : hasBackHood ? 0.11 : isChibi ? 0.060 : 0.092;
      for (const cs of curlSpecs) {
        const a = cs.az * Math.PI;
        const sideSign = cs.az >= 0 ? 1 : -1;
        const drop = maxDrop * cs.len;
        const pts: THREE.Vector3[] = [];
        const steps = 9;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const env = Math.pow(Math.max(0, t - 0.12) / 0.88, 0.85);
          const y = THREE.MathUtils.lerp(ry * 0.28, -0.065 - drop, t);
          const rScale = 1.04 * volS + env * (0.28 * spread);
          const baseX = Math.sin(a) * rx * rScale + (cs.front ? sideSign * env * 0.048 : sideSign * env * 0.056 * Math.abs(Math.sin(a)));
          const baseZ =
            Math.cos(a) * rz * rScale -
            (cs.front ? env * 0.012 : env * backSweepMax * Math.max(0.25, -Math.cos(a)));
          const waveX = Math.sin(t * Math.PI * 2 * cs.cycles + cs.phase) * cs.ampX * env * spread * (isChibi ? 0.72 : 1.0);
          const waveZ = Math.cos(t * Math.PI * 2 * cs.cycles + cs.phase) * cs.ampZ * env * spread * (isChibi ? 0.72 : 1.0);
          pts.push(new THREE.Vector3(baseX + waveX, y, baseZ + waveZ));
        }
        addStrand(backSway, {
          points: pts,
          width: cs.w * vol,
          thickness: 0.015 * vol,
          segments: 24,
          rootTaper: 0.25,
          tipTaper: 0.75,
          outwardRef: new THREE.Vector3(0, -0.1, 0.04),
        });
      }
    }
    if (params.hairStyle === 'halfup') {
      // Half-Up (ハーフアップ): upper-half back hair gathered into a cute crown knot + tie/ribbon + cascading upper tail!
      const halfPivot = new THREE.Group();
      halfPivot.name = 'HalfUpPivot';
      halfPivot.position.set(0, ry * 0.46, -rz * 0.96 * volS);
      group.add(halfPivot);

      const hS = isChibi ? 1.0 : 0.72;
      const hRingR = 0.0175 * hS * volS;
      const hTieY = 0.006 * hS * volS;
      const hTieZ = -0.008 * hS * volS;

      const hCore = new THREE.Mesh(new THREE.SphereGeometry(hRingR * 0.94, 12, 10), solidHairMat);
      hCore.scale.set(0.95, 0.95, 1.3);
      hCore.position.set(0, hTieY, hTieZ);
      halfPivot.add(hCore);

      if (params.hairTieStyle !== 'none') {
        const tie = createHairTieMesh(params.hairTieStyle, hRingR, tieMat, 'back');
        tie.position.set(0, hTieY, hTieZ);
        tie.lookAt(0, hTieY + 0.16, hTieZ - 0.98);
        halfPivot.add(tie);
      }

      const halfDrop = (isChibi ? 0.20 : 0.31) * backLen;
      const hoodZExtra = hasBackHood ? -0.06 : hasBackCape ? -0.04 : 0;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sx = Math.cos(a) * 0.028 * spread * volS;
        const sz = Math.sin(a) * 0.018 * spread * volS;
        addStrand(halfPivot, {
          points: [
            new THREE.Vector3(0, 0.002, 0.010),
            new THREE.Vector3(Math.cos(a) * hRingR * 0.5, hTieY + Math.sin(a) * hRingR * 0.4, hTieZ),
            new THREE.Vector3(sx * 0.7, hTieY, hTieZ - 0.032 + hoodZExtra * 0.5 + sz * 0.35),
            new THREE.Vector3(sx * 0.95, -halfDrop * 0.5, hTieZ - 0.056 + hoodZExtra + sz * 0.5),
            new THREE.Vector3(sx * 0.55, -halfDrop, hTieZ - 0.044 + hoodZExtra * 0.85 + sz * 0.4),
          ],
          width: 0.026 * (isChibi ? 1.0 : 0.86) * vol,
          thickness: 0.013 * (isChibi ? 1.0 : 0.86) * vol,
          segments: 14,
          rootTaper: 0.34,
          tipTaper: 0.9,
          outwardRef: new THREE.Vector3(0, -0.1, 0.08),
        });
      }
      swayGroups.push({ object: halfPivot, phase: 0.3, amplitude: 0.06, axis: 'x' });
    }
    swayGroups.push({ object: backSway, phase: 0.4, amplitude: 0.035, axis: 'x' });
  } else if (params.hairStyle === 'ponytail') {
    // Anchored snugly against the back of the skull dome (ZERO gap between skull, hair tie, and gathered hair!)
    const ponyPivot = new THREE.Group();
    ponyPivot.name = 'PonytailPivot';
    ponyPivot.position.set(0, ry * 0.44, -rz * 0.92 * volS);
    group.add(ponyPivot);

    const ponyTieS = isChibi ? 1.0 : 0.72;
    const ponyRingR = 0.0195 * ponyTieS * volS;
    const tieY = 0.006 * ponyTieS * volS;
    const tieZ = -0.008 * ponyTieS * volS;

    // Gathered hair knot core filling 100% of the inside of the tie ring (ZERO empty white air gap!)
    const knotCore = new THREE.Mesh(new THREE.SphereGeometry(ponyRingR * 0.96, 14, 12), solidHairMat);
    knotCore.scale.set(0.95, 0.95, 1.35);
    knotCore.position.set(0, tieY, tieZ);
    ponyPivot.add(knotCore);

    if (params.hairTieStyle !== 'none') {
      const tie = createHairTieMesh(params.hairTieStyle, ponyRingR, tieMat, 'back');
      // Wrap tightly right at the back scalp junction (never floating backward behind the head!)
      tie.position.set(0, tieY, tieZ);
      tie.lookAt(0, tieY + 0.18, tieZ - 0.98);
      ponyPivot.add(tie);
    }

    const tailLen = (isChibi ? 0.28 : 0.44) * backLen;
    const hoodZExtra = hasBackHood ? (isChibi ? -0.055 : -0.088) : hasBackCape ? -0.04 : 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = Math.cos(a) * 0.034 * spread * volS;
      const sz = Math.sin(a) * 0.024 * spread * volS;
      const lenVar = tailLen * (0.88 + (i % 3) * 0.08);
      addStrand(ponyPivot, {
        points: [
          new THREE.Vector3(0, 0.002, 0.012),
          new THREE.Vector3(Math.cos(a) * ponyRingR * 0.55, tieY + Math.sin(a) * ponyRingR * 0.45, tieZ),
          new THREE.Vector3(sx * 0.62, tieY + 0.004, tieZ - 0.034 + hoodZExtra * 0.55 + sz * 0.36),
          new THREE.Vector3(sx * 0.86, -lenVar * 0.46, tieZ - 0.068 + hoodZExtra + sz * 0.60),
          new THREE.Vector3(sx * 0.48, -lenVar, tieZ - 0.054 + hoodZExtra * 0.95 + sz * 0.45),
        ],
        width: 0.029 * (isChibi ? 1.0 : 0.88) * vol,
        thickness: 0.015 * (isChibi ? 1.0 : 0.88) * vol,
        segments: 16,
        rootTaper: 0.34,
        tipTaper: 0.9,
        outwardRef: new THREE.Vector3(0, -0.1, 0.08),
      });
    }
    swayGroups.push({ object: ponyPivot, phase: 0.2, amplitude: 0.075, axis: 'x' });
    swayGroups.push({ object: ponyPivot, phase: 1.4, amplitude: 0.048, axis: 'z' });
  } else if (params.hairStyle === 'twintails') {
    // Anchored snugly ON the side-back surface of the skull dome (zero floating!)
    const tailLen = (isChibi ? 0.3 : 0.45) * backLen;
    for (const side of [-1, 1]) {
      const twinS = isChibi ? 1.0 : 0.72;
      const twinPivot = new THREE.Group();
      twinPivot.name = side < 0 ? 'RightTwintailPivot' : 'LeftTwintailPivot';
      twinPivot.position.set(side * (rx * 0.90) * volS, ry * 0.44, -rz * 0.28 * volS);
      group.add(twinPivot);

      const tieX = side * 0.015 * twinS * volS;
      const tieY = 0.009 * twinS * volS;
      const tieZ = -0.004 * volS;
      const tieR = 0.0185 * twinS * volS;

      // Gathered hair knot core inside the tie ring so ZERO white air gap ever appears inside the ring!
      const twinKnot = new THREE.Mesh(new THREE.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
      twinKnot.scale.set(1.25, 0.92, 0.92);
      twinKnot.position.set(tieX, tieY, tieZ);
      twinPivot.add(twinKnot);

      if (params.hairTieStyle !== 'none') {
        const tailAxis = new THREE.Vector3(side * 0.90, 0.34, -0.22).normalize();
        const tiePos = new THREE.Vector3(tieX, tieY, tieZ);
        // Wrap band/scrunchie snugly 360° around the gathered twintail knot (sleek slim band when ribbon is selected!)
        const tie =
          params.hairTieStyle === 'ribbon'
            ? new THREE.Mesh(new THREE.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat)
            : createHairTieMesh(params.hairTieStyle, tieR, tieMat, 'top');
        tie.position.copy(tiePos);
        tie.lookAt(tiePos.clone().add(tailAxis));
        twinPivot.add(tie);

        // Seat folded 3D hollow-loop bow DEAD-CENTER ON TOP of the tie ring,
        // facing OUTWARD along the twintail so its two loops spread FRONT-TO-BACK along the ring tangent (NEVER poking into skull!)
        if (params.hairTieStyle === 'ribbon') {
          const worldUp = new THREE.Vector3(0, 1, 0);
          const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
          const zBow = tailAxis.clone().lerp(radTop, 0.25).normalize();
          const xBow = new THREE.Vector3().crossVectors(radTop, zBow).normalize();
          const yBow = new THREE.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.023 * twinS * volS, tieMat);
          bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
          bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xBow, yBow, zBow));
          twinPivot.add(bow);
        }
      }

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const fx = side * (0.056 * (isChibi ? 1.0 : 0.88) + 0.022 * spread) + Math.cos(a) * 0.020 * spread;
        const fz = -0.018 + Math.sin(a) * 0.020 * spread;
        const lenVar = tailLen * (0.88 + (i % 3) * 0.08);
        addStrand(twinPivot, {
          points: [
            new THREE.Vector3(-side * 0.009, 0.002, 0.004),
            // Gather tightly THROUGH the exact center of the hair tie before flaring out into the twintail!
            new THREE.Vector3(tieX, tieY + Math.cos(a) * 0.0035 * twinS, tieZ + Math.sin(a) * 0.0035 * twinS),
            new THREE.Vector3(tieX + side * 0.022 * twinS, tieY + 0.005 * twinS + Math.cos(a) * 0.007, tieZ - 0.005 + Math.sin(a) * 0.008),
            new THREE.Vector3(fx, -lenVar * 0.44, fz),
            new THREE.Vector3(fx * 0.85, -lenVar, fz - 0.014),
          ],
          width: 0.028 * (isChibi ? 1.0 : 0.86) * vol,
          thickness: 0.015 * (isChibi ? 1.0 : 0.86) * vol,
          segments: 16,
          rootTaper: 0.36,
          tipTaper: 0.88,
          outwardRef: new THREE.Vector3(-side * 0.1, -0.1, 0.05),
        });
      }
      swayGroups.push({ object: twinPivot, phase: side < 0 ? 0 : 0.7, amplitude: 0.06, axis: 'z' });
    }
  } else if (params.hairStyle === 'sidepony') {
    // Asymmetric Side Ponytail (サイドポニー): tidy nape + lush side tail gathered behind right ear draping over shoulder!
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
      radOffsetFn: (_u, v) => 0.002 - Math.pow(v, 2) * 0.010,
      uvRepeatX: 1.2,
    });
    backSway.add(new THREE.Mesh(napeGeo, solidHairMat));

    const side = 1;
    const sS = isChibi ? 1.0 : 0.74;
    const sidePivot = new THREE.Group();
    sidePivot.name = 'SidePonyPivot';
    sidePivot.position.set(side * rx * 0.88 * volS, ry * 0.24, -rz * 0.48 * volS);
    group.add(sidePivot);

    const tiePos = new THREE.Vector3(side * 0.016 * sS * volS, 0.004 * sS * volS, -0.004 * volS);
    const tailAxis = new THREE.Vector3(side * 0.78, 0.12, -0.60).normalize();
    const tieR = 0.019 * sS * volS;

    const knotCore = new THREE.Mesh(new THREE.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
    knotCore.scale.set(1.2, 0.95, 1.1);
    knotCore.position.copy(tiePos);
    sidePivot.add(knotCore);

    if (params.hairTieStyle !== 'none') {
      const tie =
        params.hairTieStyle === 'ribbon'
          ? new THREE.Mesh(new THREE.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat)
          : createHairTieMesh(params.hairTieStyle, tieR, tieMat, 'top');
      tie.position.copy(tiePos);
      tie.lookAt(tiePos.clone().add(tailAxis));
      sidePivot.add(tie);

      if (params.hairTieStyle === 'ribbon') {
        const worldUp = new THREE.Vector3(0, 1, 0);
        const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
        const zBow = tailAxis.clone().lerp(radTop, 0.28).normalize();
        const xBow = new THREE.Vector3().crossVectors(radTop, zBow).normalize();
        const yBow = new THREE.Vector3().crossVectors(zBow, xBow).normalize();
        if (yBow.y < 0) {
          xBow.negate();
          yBow.negate();
        }
        const bow = createFoldedRibbonBow(0.023 * sS * volS, tieMat);
        bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
        bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xBow, yBow, zBow));
        sidePivot.add(bow);
      }
    }

    const tailLen = (isChibi ? 0.27 : 0.42) * backLen;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const fx = side * (0.068 + 0.018 * spread) + Math.cos(a) * 0.022 * spread;
      const fz = 0.022 + Math.sin(a) * 0.022 * spread; // drapes gracefully forward over the shoulder!
      const lenVar = tailLen * (0.88 + (i % 3) * 0.08);
      addStrand(sidePivot, {
        points: [
          new THREE.Vector3(-side * 0.01, 0.002, 0.006),
          new THREE.Vector3(tiePos.x, tiePos.y + Math.cos(a) * 0.004, tiePos.z + Math.sin(a) * 0.004),
          new THREE.Vector3(side * 0.048, -0.015, -0.016 + Math.sin(a) * 0.010),
          new THREE.Vector3(fx, -lenVar * 0.45, fz * 0.45),
          new THREE.Vector3(fx * 0.88, -lenVar, fz),
        ],
        width: 0.030 * (isChibi ? 1.0 : 0.88) * vol,
        thickness: 0.016 * (isChibi ? 1.0 : 0.88) * vol,
        segments: 18,
        rootTaper: 0.34,
        tipTaper: 0.88,
        outwardRef: new THREE.Vector3(-side * 0.1, -0.1, 0.08),
      });
    }
    swayGroups.push({ object: sidePivot, phase: 0.4, amplitude: 0.065, axis: 'z' });
  } else if (params.hairStyle === 'twinbraids') {
    // Authentic Sculpted 3D Twin Braids (三つ編みおさげ) draping forward-side over both shoulders with bottom ties!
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
      yEndFn: (u) => -0.055 - (1 - Math.abs(u * 2 - 1)) * 0.030,
      radOffsetFn: (_u, v) => 0.002 - Math.pow(v, 2) * 0.010,
      uvRepeatX: 1.2,
    });
    backSway.add(new THREE.Mesh(napeGeo, solidHairMat));

    const bS = isChibi ? 1.0 : 0.82;
    const braidLen = (isChibi ? 0.24 : 0.36) * backLen;
    const plaitCount = 11;

    for (const side of [-1, 1]) {
      const braidPivot = new THREE.Group();
      braidPivot.name = side < 0 ? 'RightBraidPivot' : 'LeftBraidPivot';
      braidPivot.position.set(side * rx * 0.82 * volS, -0.025, -rz * 0.34 * volS);
      group.add(braidPivot);

      const braidCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.012, 0),
        new THREE.Vector3(side * 0.032 * bS, -braidLen * 0.22, 0.022 * bS),
        new THREE.Vector3(side * 0.056 * bS * spread, -braidLen * 0.56, 0.052 * bS),
        new THREE.Vector3(side * 0.048 * bS * spread, -braidLen * 0.92, 0.062 * bS),
      ]);

      // Interlocking figure-8 sculpted braid plaits along the shoulder-draping curve
      for (let k = 0; k < plaitCount; k++) {
        const t = k / (plaitCount - 1);
        const pt = braidCurve.getPoint(t);
        const tan = braidCurve.getTangent(t);
        const plaitR = THREE.MathUtils.lerp(0.0195, 0.0125, t) * bS * volS;
        const alt = k % 2 === 0 ? 1 : -1;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(plaitR, 12, 10), solidHairMat);
        puff.scale.set(1.18, 1.38, 0.82);
        puff.position.set(pt.x + alt * plaitR * 0.34, pt.y, pt.z + (k % 2 === 0 ? 0.002 : -0.002));
        puff.rotation.z = alt * 0.42 + side * 0.12;
        puff.rotation.x = Math.atan2(tan.z, -tan.y) * 0.45;
        braidPivot.add(puff);
      }

      const endPt = braidCurve.getPoint(1);
      if (params.hairTieStyle !== 'none') {
        const endR = 0.0125 * bS * volS;
        const endTie =
          params.hairTieStyle === 'ribbon'
            ? new THREE.Mesh(new THREE.TorusGeometry(endR, endR * 0.20, 10, 20), tieMat)
            : createHairTieMesh(params.hairTieStyle, endR, tieMat, 'top');
        endTie.position.copy(endPt);
        endTie.rotation.x = Math.PI / 2;
        braidPivot.add(endTie);

        if (params.hairTieStyle === 'ribbon') {
          const bow = createFoldedRibbonBow(0.017 * bS * volS, tieMat);
          bow.position.set(endPt.x, endPt.y, endPt.z + endR * 1.15);
          bow.rotation.y = side * 0.22;
          braidPivot.add(bow);
        }
      }

      // Soft feathered hair tassel below the bottom braid tie
      for (let j = -1; j <= 1; j++) {
        addStrand(braidPivot, {
          points: [
            new THREE.Vector3(endPt.x, endPt.y + 0.006, endPt.z),
            new THREE.Vector3(endPt.x + j * 0.008 * bS, endPt.y - 0.034 * bS, endPt.z + 0.004),
            new THREE.Vector3(endPt.x + j * 0.012 * bS, endPt.y - 0.068 * bS, endPt.z + 0.002),
          ],
          width: 0.015 * bS * vol,
          thickness: 0.008 * bS * vol,
          segments: 8,
          rootTaper: 0.2,
          tipTaper: 1.0,
        });
      }
      swayGroups.push({ object: braidPivot, phase: side < 0 ? 0.1 : 0.8, amplitude: 0.045, axis: 'z' });
    }
  } else if (params.hairStyle === 'drilltwins') {
    // Classic Anime Ojou-Sama Spiral Drill Twintails (縦ロールツイン) with snug top ties + tangent bows!
    const dS = isChibi ? 1.0 : 0.72;
    const drillLen = (isChibi ? 0.25 : 0.38) * backLen;
    for (const side of [-1, 1]) {
      const drillPivot = new THREE.Group();
      drillPivot.name = side < 0 ? 'RightDrillPivot' : 'LeftDrillPivot';
      drillPivot.position.set(side * (rx * 0.90) * volS, ry * 0.44, -rz * 0.26 * volS);
      group.add(drillPivot);

      const tiePos = new THREE.Vector3(side * 0.015 * dS * volS, 0.008 * dS * volS, -0.003 * volS);
      const tailAxis = new THREE.Vector3(side * 0.90, 0.30, -0.20).normalize();
      const tieR = 0.0185 * dS * volS;

      const dKnot = new THREE.Mesh(new THREE.SphereGeometry(tieR * 0.94, 12, 10), solidHairMat);
      dKnot.scale.set(1.2, 0.92, 0.92);
      dKnot.position.copy(tiePos);
      drillPivot.add(dKnot);

      if (params.hairTieStyle !== 'none') {
        const tie =
          params.hairTieStyle === 'ribbon'
            ? new THREE.Mesh(new THREE.TorusGeometry(tieR, tieR * 0.16, 10, 24), tieMat)
            : createHairTieMesh(params.hairTieStyle, tieR, tieMat, 'top');
        tie.position.copy(tiePos);
        tie.lookAt(tiePos.clone().add(tailAxis));
        drillPivot.add(tie);

        if (params.hairTieStyle === 'ribbon') {
          const worldUp = new THREE.Vector3(0, 1, 0);
          const radTop = worldUp.clone().addScaledVector(tailAxis, -worldUp.dot(tailAxis)).normalize();
          const zBow = tailAxis.clone().lerp(radTop, 0.25).normalize();
          const xBow = new THREE.Vector3().crossVectors(radTop, zBow).normalize();
          const yBow = new THREE.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.023 * dS * volS, tieMat);
          bow.position.copy(tiePos).addScaledVector(radTop, tieR * 1.05).addScaledVector(tailAxis, tieR * 0.18);
          bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xBow, yBow, zBow));
          drillPivot.add(bow);
        }
      }

      // Twin interwoven smooth helical spiral ribbons forming a lush anime drill cone!
      for (let hIdx = 0; hIdx < 2; hIdx++) {
        const pts: THREE.Vector3[] = [];
        const phase = hIdx * Math.PI;
        const turns = 4.2;
        const steps = 28;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const centerX = side * THREE.MathUtils.lerp(0.015 * dS, 0.056 * (isChibi ? 1.0 : 0.88) * spread, Math.pow(t, 0.55));
          const centerY = THREE.MathUtils.lerp(0.008 * dS, -drillLen, t);
          const centerZ = THREE.MathUtils.lerp(-0.003, -0.014, t);
          const coilR = (0.010 + Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.024 * spread) * (isChibi ? 0.92 : 0.85) * volS;
          const ang = side * t * Math.PI * 2 * turns + phase;
          pts.push(new THREE.Vector3(centerX + Math.cos(ang) * coilR, centerY, centerZ + Math.sin(ang) * coilR));
        }
        addStrand(drillPivot, {
          points: pts,
          width: 0.024 * (isChibi ? 1.0 : 0.86) * vol,
          thickness: 0.012 * (isChibi ? 1.0 : 0.86) * vol,
          segments: 44,
          rootTaper: 0.18,
          tipTaper: 0.92,
          outwardRef: new THREE.Vector3(side * 0.05, -drillLen * 0.5, -0.01),
        });
      }
      swayGroups.push({ object: drillPivot, phase: side < 0 ? 0 : 0.7, amplitude: 0.055, axis: 'z' });
    }
  } else if (params.hairStyle === 'wolf') {
    // Stylish Layered Shaggy Wolf Cut (ウルフカット): fuller layered upper crown + flipped-out feathered nape mullet!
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
      radOffsetFn: (_u, v) => 0.006 + Math.sin(v * Math.PI) * 0.020 * spread - Math.pow(v, 2.2) * 0.010,
      uvRepeatX: 1.5,
    });
    backSway.add(new THREE.Mesh(upperBobGeo, backHairMat));

    // Longer thinned-out feathered lower wolf nape flaring subtly outward at tips!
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
      radOffsetFn: (_u, v) => 0.002 + Math.pow(Math.max(0, v - 0.55) / 0.45, 1.5) * 0.032 * spread,
      zOffsetFn: (u, _v, y) => {
        const belowNeck = THREE.MathUtils.clamp((-0.075 - y) / 0.14, 0, 1);
        const bw = 1 - Math.abs(u * 2 - 1) * 0.4;
        return -belowNeck * bw * (hasBackHood ? 0.085 : 0.042);
      },
      uvRepeatX: 1.4,
    });
    backSway.add(new THREE.Mesh(wolfTailGeo, backHairMat));

    // Edgy outward-flicked shaggy wolf locks around neck & temples
    for (let i = 0; i < 10; i++) {
      const az = Math.PI * (0.48 + (i / 9) * 1.04);
      const sA = Math.sin(az);
      const cA = Math.cos(az);
      const len = (isChibi ? 0.13 : 0.18) * backLen * (0.86 + (i % 3) * 0.10);
      addStrand(backSway, {
        points: [
          new THREE.Vector3(sA * rx * 0.96 * volS, 0.015, cA * rz * 0.98 * volS),
          new THREE.Vector3(sA * (rx * 1.06 + 0.008) * volS, -len * 0.52, cA * (rz * 1.08 + 0.01) * volS - 0.015),
          new THREE.Vector3(sA * (rx * 1.24 + 0.022 * spread) * volS, -len, cA * (rz * 1.18 + 0.018) * volS - 0.036),
        ],
        width: 0.020 * vol,
        thickness: 0.010 * vol,
        segments: 10,
        tipTaper: 1.05,
      });
    }
    swayGroups.push({ object: backSway, phase: 0.2, amplitude: 0.025, axis: 'x' });
  } else if (params.hairStyle === 'slickback') {
    // Sleek Swept-Back Hair (オールバック): smooth swept crown ridges + clean tapered back nape!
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
      radOffsetFn: (_u, v) => 0.004 + Math.sin(v * Math.PI) * 0.008 - Math.pow(v, 2.2) * 0.015,
      uvRepeatX: 1.4,
    });
    backSway.add(new THREE.Mesh(slickGeo, solidHairMat));

    // Smooth swept-back top hair ridges flowing cleanly from forehead over crown to back
    for (let i = -3; i <= 3; i++) {
      const xFrac = i / 3.5;
      addStrand(group, {
        points: [
          new THREE.Vector3(xFrac * rx * 0.78 * volS, ry * 0.56 * volS, rz * 0.86 * volS * Math.cos(xFrac * 0.9)),
          new THREE.Vector3(xFrac * rx * 0.88 * volS, ry * 1.05 * volS, rz * 0.10 * volS),
          new THREE.Vector3(xFrac * rx * 0.86 * volS, ry * 0.68 * volS, -rz * 0.98 * volS),
          new THREE.Vector3(xFrac * rx * 0.72 * volS, -0.035, -rz * 0.96 * volS),
        ],
        width: 0.019 * vol,
        thickness: 0.0085 * vol,
        segments: 14,
        rootTaper: 0.25,
        tipTaper: 0.9,
      });
    }
  } else if (params.hairStyle === 'spiky') {
    // Authentic Fluffy Messy Shonen Anime Haircut (like Eva & JRPG heroes — ears exposed, tousled layered tufts all around!):
    const makeMessyLayer = (radOff: number, dropExtra: number) =>
      createFeatheredHairCurtain({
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
          const s = Math.abs(u * 2 - 1); // 0 = center back nape, 1 = behind ears
          const napeCurve = Math.pow(1 - s, 1.3);
          return -0.036 - dropExtra - napeCurve * 0.072 * backLen;
        },
        radOffsetFn: (_u, v) => radOff + Math.sin(v * Math.PI) * 0.016 * spread - Math.pow(v, 2) * 0.008,
        uvRepeatX: 1.4,
      });
    backSway.add(new THREE.Mesh(makeMessyLayer(0.005, 0), backHairMat));
    backSway.add(new THREE.Mesh(makeMessyLayer(-0.006, -0.01), solidHairMat));

    // Upper crown & temple fluffy messy shonen hair tufts radiating naturally (breaks up bowl silhouette!)
    const tuftRings = [
      { count: 10, yRoot: ry * 0.88, yMid: ry * 0.68, yTip: ry * 0.36, rMid: 1.08, rTip: 1.24, w: 0.022 },
      { count: 12, yRoot: ry * 0.58, yMid: ry * 0.24, yTip: -0.004, rMid: 1.06, rTip: 1.19, w: 0.020 },
      { count: 8, yRoot: ry * 0.15, yMid: -0.028, yTip: -0.074, rMid: 1.03, rTip: 1.12, w: 0.018 },
    ];
    for (let ringIdx = 0; ringIdx < tuftRings.length; ringIdx++) {
      const tr = tuftRings[ringIdx];
      for (let i = 0; i < tr.count; i++) {
        const az = ((i + ringIdx * 0.37) / tr.count) * Math.PI * 2;
        const sinA = Math.sin(az);
        const cosA = Math.cos(az);
        // Leave clean window over the eyes on front; leave ears cleanly exposed on side/lower rings!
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
            new THREE.Vector3(sM * rx * 0.58 * volS, tr.yRoot * volS, cM * rz * 0.58 * volS - 0.004),
            new THREE.Vector3(sM * rx * tr.rMid * volS, tr.yMid + jitter * 0.008, cM * rz * tr.rMid * volS - 0.006),
            new THREE.Vector3(
              sT * rx * tr.rTip * volS * sp,
              tr.yTip + jitter * 0.014,
              cT * rz * tr.rTip * volS * sp - 0.008
            ),
          ],
          width: tr.w * vol,
          thickness: 0.009 * vol,
          segments: 10,
          tipTaper: 1.08,
        });
      }
    }
  } else if (params.hairStyle === 'odango') {
    // Twin sculpted buns scaled proportionally to (rx, ry, rz) and seated PROUDLY ON TOP of the skull dome
    // (ZERO sinking into the skull, ZERO left-right collision, and hair tie + ribbon clearly visible at the bun base!)
    const clearCrownAcc = params.headAccessory === 'catEars' || params.headAccessory === 'headphones';
    const bunS = isChibi ? 1.0 : 0.66;
    const bunR = 0.040 * bunS * volS;

    for (const side of [-1, 1]) {
      // Compute exact point on the upper-side scalp dome, then push outward by 0.72 * bunR so bun sits ON the head, not inside it!
      const dirX = side * (clearCrownAcc ? 0.78 : 0.72);
      const dirY = clearCrownAcc ? 0.60 : 0.68;
      const dirZ = clearCrownAcc ? -0.34 : -0.16;
      const dirLen = Math.hypot(dirX, dirY, dirZ);
      const nx = dirX / dirLen;
      const ny = dirY / dirLen;
      const nz = dirZ / dirLen;

      const surfX = nx * rx * 1.05 * volS;
      const surfY = ny * ry * 1.04 * volS + 0.002;
      const surfZ = nz * rz * 1.08 * volS - 0.003;

      const bunGroup = new THREE.Group();
      bunGroup.position.set(
        surfX + nx * bunR * 0.74,
        surfY + ny * bunR * 0.74,
        surfZ + nz * bunR * 0.74
      );
      group.add(bunGroup);

      const bun = new THREE.Mesh(new THREE.SphereGeometry(bunR, 24, 20), solidHairMat);
      bun.scale.set(1.04, 0.96, 1.0);
      bunGroup.add(bun);

      if (params.hairTieStyle !== 'none') {
        // Seat a sleek slim ribbon band (or full hair-tie/scrunchie) right at the bun base collar!
        const bunAxis = new THREE.Vector3(nx, ny, nz).normalize();
        const ringR = bunR * 0.76;
        const ring =
          params.hairTieStyle === 'ribbon'
            ? new THREE.Mesh(new THREE.TorusGeometry(ringR, ringR * 0.14, 10, 24), tieMat)
            : createHairTieMesh(params.hairTieStyle, ringR, tieMat, 'top');
        const ringPos = new THREE.Vector3(-nx * bunR * 0.54, -ny * bunR * 0.54, -nz * bunR * 0.54);
        ring.position.copy(ringPos);
        ring.lookAt(ringPos.clone().add(bunAxis));
        bunGroup.add(ring);

        // Mount a crisp 3D hollow-loop bow flush on the FRONT rim of the bun base ring using exact tangent basis:
        // bow face looks cleanly forward-outward, loops spread symmetrically along the ring tangent, tails hang downward!
        if (params.hairTieStyle === 'ribbon') {
          const worldFront = new THREE.Vector3(0, 0, 1);
          const radFront = worldFront.clone().addScaledVector(bunAxis, -worldFront.dot(bunAxis)).normalize();
          const zBow = radFront.clone().lerp(bunAxis, 0.18).normalize();
          const xBow = new THREE.Vector3().crossVectors(bunAxis, zBow).normalize();
          const yBow = new THREE.Vector3().crossVectors(zBow, xBow).normalize();
          if (yBow.y < 0) {
            xBow.negate();
            yBow.negate();
          }
          const bow = createFoldedRibbonBow(0.022 * bunS * volS, tieMat);
          bow.position.copy(ringPos).addScaledVector(radFront, ringR + 0.008 * bunS).addScaledVector(bunAxis, 0.003 * bunS);
          bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xBow, yBow, zBow));
          bunGroup.add(bow);
        }
      }

      addStrand(bunGroup, {
        points: [
          new THREE.Vector3(-nx * bunR * 0.4, -ny * bunR * 0.4, -0.004),
          new THREE.Vector3(side * bunR * 0.36, -bunR * 1.65, -0.010),
          new THREE.Vector3(side * bunR * 0.30, -bunR * 3.1 * backLen, -0.005),
        ],
        width: 0.019 * (isChibi ? 1.0 : 0.82) * vol,
        thickness: 0.009 * (isChibi ? 1.0 : 0.82) * vol,
        tipTaper: 0.9,
      });
    }
  }

  // 5. Ahoge (アホ毛 — rooted firmly inside crown cap!)
  if (params.ahoge) {
    const ahogePivot = new THREE.Group();
    ahogePivot.name = 'AhogePivot';
    ahogePivot.position.set(0.006, crownY - 0.012, 0.004);
    group.add(ahogePivot);

    addStrand(ahogePivot, {
      points: [
        new THREE.Vector3(0, -0.008, 0),
        new THREE.Vector3(0.014, 0.044 * vol, 0.008),
        new THREE.Vector3(0.046, 0.06 * vol, 0.014),
        new THREE.Vector3(0.062, 0.028 * vol, 0.016),
      ],
      width: 0.013 * vol,
      thickness: 0.007 * vol,
      segments: 12,
      tipTaper: 1.08,
      outwardRef: new THREE.Vector3(0, -0.1, 0),
    });
    swayGroups.push({ object: ahogePivot, phase: 0, amplitude: 0.14, axis: 'z' });
  }

  return { group, swayGroups };
}
