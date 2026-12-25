import * as THREE from 'three';
import { CharacterParams } from '../types/character';
import {
  createCharMaterial,
  createCottonFabricTexture,
  createKnitSweaterTextures,
  createStarRobeTexture,
} from './materials';
import { buildHead } from './headBuilder';
import { buildHair, HairBuildResult } from './hairBuilder';
import { FaceRenderState } from './faceTexture';

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  leftEyeBlink: THREE.Group;
  rightEyeBlink: THREE.Group;
  mouth: THREE.Group;
  updateFace: (state: FaceRenderState) => void;
  hairSwayGroups: HairBuildResult['swayGroups'];
  baseHipY: number;
  totalHeight: number;
  headCenterY: number;
}

interface TorsoRing {
  y: number;
  rx: number;
  zFront: number;
  zBack: number;
  bustBoost?: number; // integrated dual-mound organic chest contour
  buttBoost?: number; // integrated organic posterior hip contour
}

/**
 * Generates a continuous, anatomically asymmetric human torso/garment loft mesh
 * with natural spine S-curve, shoulder slope, ribcage, organic integrated bust/chest,
 * waist taper, and pelvis/hip contour — zero bolted-on primitives!
 */
function createOrganicTorsoGeometry(
  rings: TorsoRing[],
  radialSegments = 40,
  chestSize = 0.35,
  fabricOffset = 0,
  capBottom = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const vCoord = r / (rings.length - 1);
    for (let s = 0; s <= radialSegments; s++) {
      const uCoord = s / radialSegments;
      const theta = uCoord * Math.PI * 2; // 0 = +Z front, PI/2 = +X left, PI = -Z back
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let x = sinT * (ring.rx + fabricOffset);
      let zBase = cosT >= 0 ? cosT * (ring.zFront + fabricOffset) : cosT * (ring.zBack + fabricOffset);

      // Subtle squared-oval ribcage/pelvis shaping so body feels human rather than tubular
      const superFactor = 1 + 0.04 * Math.pow(Math.sin(2 * theta), 2);
      x *= superFactor;

      // Distinct natural dual-mound feminine bust contour with clean center sternum valley (ZERO single uniboob block!)
      if (ring.bustBoost && cosT > 0.05) {
        const leftPeak = Math.exp(-Math.pow((sinT - 0.43) / 0.24, 2));
        const rightPeak = Math.exp(-Math.pow((sinT + 0.43) / 0.24, 2));
        const centerBridge = Math.exp(-Math.pow(sinT / 0.22, 2)) * (fabricOffset > 0.008 ? 0.18 : 0.04);
        const frontFalloff = Math.pow(cosT, 0.78);
        const mound = (leftPeak + rightPeak + centerBridge) * frontFalloff;
        zBase += mound * ring.bustBoost * chestSize * 0.064;
      }

      // Smooth organic hip/buttocks contour on the back of pelvis
      if (ring.buttBoost && cosT < -0.1) {
        const backMask = Math.pow(-cosT, 0.85);
        const leftGlute = Math.exp(-Math.pow((sinT - 0.42) / 0.42, 2));
        const rightGlute = Math.exp(-Math.pow((sinT + 0.42) / 0.42, 2));
        zBase -= (leftGlute + rightGlute) * backMask * ring.buttBoost * 0.018;
      }

      // Subtle dorsal spine groove along center back
      if (cosT < -0.75 && ring.y > 0.05 && ring.y < 0.36) {
        const spineDip = Math.exp(-Math.pow(sinT / 0.16, 2)) * (-cosT - 0.75) * 4;
        zBase += spineDip * 0.0045 * (fabricOffset > 0.008 ? 0.35 : 1.0);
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface LimbRing {
  t: number; // 0 = top joint, 1 = bottom joint
  rx: number;
  rz: number;
  ox?: number;
  oz?: number;
}

/**
 * Generates an anatomically contoured limb segment (deltoid/bicep, forearm taper,
 * thigh quad curve, or sculpted calf/ankle) extending from y = 0 down to y = -length.
 */
function createSculptedLimb(
  length: number,
  rings: LimbRing[],
  material: THREE.Material,
  outlineMat?: THREE.Material,
  radialSegments = 22
): THREE.Group {
  const group = new THREE.Group();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  if (outlineMat) {
    // Delicate anime contour fading cleanly near top joint so ZERO black horns poke out of shoulders!
    const outGeo = geo.clone();
    const oPos = outGeo.attributes.position;
    const oNorm = outGeo.attributes.normal;
    for (let i = 0; i < oPos.count; i++) {
      const yFrac = Math.min(1, Math.max(0, -oPos.getY(i) / Math.max(0.001, length)));
      const fade = yFrac < 0.18 ? yFrac / 0.18 : 1.0;
      const th = 0.0014 * fade;
      oPos.setXYZ(
        i,
        oPos.getX(i) + oNorm.getX(i) * th,
        oPos.getY(i) + oNorm.getY(i) * (th * 0.45),
        oPos.getZ(i) + oNorm.getZ(i) * th
      );
    }
    group.add(new THREE.Mesh(outGeo, outlineMat));
  }

  // Smooth anatomical joint spheres at top & bottom for crack-free bending
  const first = rings[0];
  const last = rings[rings.length - 1];
  const topCap = new THREE.Mesh(new THREE.SphereGeometry(first.rx * 0.96, 16, 12), material);
  topCap.scale.set(1, 0.62, first.rz / Math.max(0.001, first.rx));
  topCap.position.set(first.ox ?? 0, -first.rx * 0.12, first.oz ?? 0);
  topCap.castShadow = true;
  group.add(topCap);

  const botCap = new THREE.Mesh(new THREE.SphereGeometry(last.rx * 0.96, 14, 10), material);
  botCap.scale.set(1, 0.78, last.rz / Math.max(0.001, last.rx));
  botCap.position.set(last.ox ?? 0, -length, last.oz ?? 0);
  botCap.castShadow = true;
  group.add(botCap);

  return group;
}

/**
 * Anatomically oriented stylized anime hand anchored seamlessly at wrist y = 0:
 * - Palm faces naturally INWARD (-side * X), back of hand faces OUTWARD (+side * X)
 * - Thumb sits cleanly on the FRONT (+Z) edge curving gently forward-downward & inward
 * - Seamless wrist-to-palm sculpted loft (zero gap!) + cohesive naturally curved fingers + anime outline!
 */
function createSculptedHand(
  side: -1 | 1,
  scale: number,
  isChibi: boolean,
  skinMat: THREE.Material,
  outlineMat?: THREE.Material
): THREE.Group {
  const hand = new THREE.Group();
  hand.name = side > 0 ? 'LeftHand' : 'RightHand';

  const s = scale * (isChibi ? 0.92 : 1.0);
  const addOutlined = (mesh: THREE.Mesh, parent: THREE.Object3D = hand, outlineThick = 0.0016) => {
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
      const oMesh = new THREE.Mesh(oGeo, outlineMat);
      oMesh.position.copy(mesh.position);
      oMesh.rotation.copy(mesh.rotation);
      oMesh.scale.copy(mesh.scale);
      parent.add(oMesh);
    }
  };

  // 1. Seamless Wrist -> Sculpted Palm Loft (starts slightly inside forearm wrist cap so ZERO gap!)
  const palmLen = (isChibi ? 0.034 : 0.050) * s;
  const palmRings: LimbRing[] = isChibi
    ? [
        { t: -0.14, rx: 0.0155 * s, rz: 0.0175 * s },
        { t: 0.15, rx: 0.0145 * s, rz: 0.0205 * s, oz: 0.001 * s },
        { t: 0.58, rx: 0.0135 * s, rz: 0.0235 * s, ox: -side * 0.001 * s, oz: 0.0015 * s },
        { t: 1.0, rx: 0.0115 * s, rz: 0.0215 * s, ox: -side * 0.0025 * s, oz: 0.001 * s },
      ]
    : [
        { t: -0.12, rx: 0.0155 * s, rz: 0.019 * s },
        { t: 0.18, rx: 0.014 * s, rz: 0.024 * s, oz: 0.001 * s },
        { t: 0.62, rx: 0.0125 * s, rz: 0.0275 * s, ox: -side * 0.001 * s, oz: 0.0015 * s },
        { t: 1.0, rx: 0.0105 * s, rz: 0.0255 * s, ox: -side * 0.003 * s, oz: 0.001 * s },
      ];
  hand.add(createSculptedLimb(palmLen, palmRings, skinMat, outlineMat, 18));

  if (isChibi) {
    // Adorable cohesive anime chibi fingers (4 softly nestled rounded fingers curving gently inward!)
    const chibiFingers = [
      { z: 0.0145, len: 0.020, r: 0.0062, curl: 0.18 },
      { z: 0.0052, len: 0.023, r: 0.0064, curl: 0.20 },
      { z: -0.0044, len: 0.021, r: 0.0062, curl: 0.22 },
      { z: -0.0132, len: 0.0165, r: 0.0055, curl: 0.25 },
    ];
    for (const f of chibiFingers) {
      const fGroup = new THREE.Group();
      fGroup.position.set(-side * 0.0025 * s, -palmLen + 0.003 * s, f.z * s);
      fGroup.rotation.z = -side * f.curl;
      hand.add(fGroup);

      const fMesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(f.r * s, f.len * s, 5, 10),
        skinMat
      );
      fMesh.scale.set(0.92, 1.0, 1.04);
      fMesh.position.set(0, -f.len * 0.45 * s, 0);
      addOutlined(fMesh, fGroup, 0.0013);
    }

    // Cute soft chibi thumb rooted at the FRONT (+Z) palm base!
    const thumbPivot = new THREE.Group();
    thumbPivot.position.set(-side * 0.005 * s, -palmLen * 0.42, 0.0185 * s);
    thumbPivot.rotation.x = 0.46; // angles forward (+Z) & downward
    thumbPivot.rotation.z = -side * 0.28; // tucks gently inward toward palm
    hand.add(thumbPivot);

    const thumbPad = new THREE.Mesh(new THREE.SphereGeometry(0.0082 * s, 10, 8), skinMat);
    addOutlined(thumbPad, thumbPivot, 0.0012);

    const thumbMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058 * s, 0.015 * s, 5, 10), skinMat);
    thumbMesh.position.set(0, -0.010 * s, 0.002 * s);
    addOutlined(thumbMesh, thumbPivot, 0.0012);

    return hand;
  }

  // Standard / Tall: 4 graceful 2-segment articulated anime fingers curving naturally inward (-side * X)!
  const fingerSpecs = [
    { z: 0.0175, len1: 0.022, len2: 0.017, r: 0.0054, curl1: 0.14, curl2: 0.24 }, // index
    { z: 0.0060, len1: 0.025, len2: 0.019, r: 0.0056, curl1: 0.16, curl2: 0.26 }, // middle
    { z: -0.0056, len1: 0.023, len2: 0.017, r: 0.0053, curl1: 0.19, curl2: 0.28 }, // ring
    { z: -0.0165, len1: 0.017, len2: 0.013, r: 0.0046, curl1: 0.22, curl2: 0.30 }, // pinky
  ];

  for (const f of fingerSpecs) {
    const basePivot = new THREE.Group();
    // Anchored slightly INSIDE the palm knuckle edge so there is ZERO floating gap!
    basePivot.position.set(-side * 0.0025 * s, -palmLen + 0.003 * s, f.z * s);
    basePivot.rotation.z = -side * f.curl1;
    hand.add(basePivot);

    const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * s, f.len1 * s, 5, 8), skinMat);
    seg1.position.set(0, -f.len1 * 0.48 * s, 0);
    addOutlined(seg1, basePivot, 0.0012);

    const midPivot = new THREE.Group();
    midPivot.position.set(0, -f.len1 * 0.96 * s, 0);
    midPivot.rotation.z = -side * f.curl2;
    basePivot.add(midPivot);

    const seg2 = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * 0.84 * s, f.len2 * s, 5, 8), skinMat);
    seg2.position.set(0, -f.len2 * 0.48 * s, 0);
    addOutlined(seg2, midPivot, 0.0011);
  }

  // Sculpted 2-segment thumb rooted on the FRONT (+Z) base of palm with smooth thenar pad!
  const thumbBase = new THREE.Group();
  thumbBase.position.set(-side * 0.0055 * s, -palmLen * 0.36, 0.020 * s);
  thumbBase.rotation.x = 0.50; // forward & downward
  thumbBase.rotation.z = -side * 0.24; // softly inward toward palm
  hand.add(thumbBase);

  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.0095 * s, 12, 10), skinMat);
  thenar.scale.set(0.95, 1.25, 0.92);
  addOutlined(thenar, thumbBase, 0.0012);

  const thumbSeg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0062 * s, 0.018 * s, 5, 10), skinMat);
  thumbSeg1.position.set(0, -0.011 * s, 0.002 * s);
  addOutlined(thumbSeg1, thumbBase, 0.0012);

  const thumbTip = new THREE.Group();
  thumbTip.position.set(0, -0.022 * s, 0.003 * s);
  thumbTip.rotation.x = -0.22;
  thumbTip.rotation.z = -side * 0.26;
  thumbBase.add(thumbTip);

  const thumbSeg2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0052 * s, 0.013 * s, 5, 8), skinMat);
  thumbSeg2.position.set(0, -0.007 * s, 0);
  addOutlined(thumbSeg2, thumbTip, 0.0011);

  return hand;
}

/**
 * Stylized footwear (sculpted barefoot with seamless ankle/toes, laced anime sneakers with chunky sole,
 * contoured laced leather boots with folded cuff & heel, or detailed penny loafers) anchored at ankle y = 0.
 */
function createShoe(
  side: -1 | 1,
  params: CharacterParams,
  footHeight: number,
  ankleRadius: number,
  shoeMat: THREE.Material,
  accentMat: THREE.Material,
  soleMat: THREE.Material,
  sockMat: THREE.Material,
  skinMat: THREE.Material,
  outlineMat?: THREE.Material
): THREE.Group {
  const shoe = new THREE.Group();
  shoe.name = side > 0 ? 'LeftShoe' : 'RightShoe';
  const isChibi = params.bodyType === 'chibi';
  const fScale = isChibi ? 0.92 : 1.0;

  if (params.shoeStyle === 'barefoot') {
    // Seamless sculpted anatomical ankle -> heel -> arch/instep -> forefoot + 5 subtle toes (ZERO gap!)
    const ankleRings: LimbRing[] = [
      { t: -0.18, rx: ankleRadius * 1.0, rz: ankleRadius * 1.04 },
      { t: 0.25, rx: ankleRadius * 0.98, rz: ankleRadius * 1.06, oz: -0.002 * fScale },
      { t: 0.68, rx: ankleRadius * 1.08, rz: ankleRadius * 1.24, oz: 0.008 * fScale },
      { t: 1.0, rx: ankleRadius * 1.02, rz: ankleRadius * 1.15, oz: 0.010 * fScale },
    ];
    shoe.add(createSculptedLimb(footHeight * 0.88, ankleRings, skinMat, outlineMat, 18));

    // Smooth instep-to-forefoot arch with strictly FLAT plantar sole resting on y = -footHeight!
    const footGeo = new THREE.SphereGeometry(0.032 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    footGeo.scale(0.86, 0.92, 1.72);
    const footMesh = new THREE.Mesh(footGeo, skinMat);
    footMesh.position.set(0, -footHeight + 0.004 * fScale, 0.036 * fScale);
    footMesh.castShadow = true;
    shoe.add(footMesh);

    // Flat plantar sole plate sealing the underside completely flat on the ground!
    const solePlateShape = new THREE.Shape();
    solePlateShape.moveTo(-0.022 * fScale, -0.024 * fScale);
    solePlateShape.lineTo(0.022 * fScale, -0.024 * fScale);
    solePlateShape.lineTo(0.027 * fScale, 0.078 * fScale);
    solePlateShape.quadraticCurveTo(0, 0.095 * fScale, -0.027 * fScale, 0.078 * fScale);
    solePlateShape.closePath();
    const solePlateGeo = new THREE.ExtrudeGeometry(solePlateShape, { depth: 0.006 * fScale, bevelEnabled: false });
    solePlateGeo.rotateX(Math.PI / 2);
    const solePlate = new THREE.Mesh(solePlateGeo, skinMat);
    solePlate.position.set(0, -footHeight + 0.006 * fScale, 0);
    shoe.add(solePlate);

    // Heel cushion bridging seamlessly down to flat heel bottom
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.023 * fScale, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), skinMat);
    heel.scale.set(0.95, 1.05, 1.05);
    heel.position.set(0, -footHeight + 0.004 * fScale, -0.006 * fScale);
    heel.castShadow = true;
    shoe.add(heel);

    // Instep bridge smoothly sloping from ankle front to forefoot (eliminates any step!)
    const instep = new THREE.Mesh(new THREE.CapsuleGeometry(0.019 * fScale, 0.038 * fScale, 6, 12), skinMat);
    instep.scale.set(1.12, 1.0, 0.85);
    instep.position.set(0, -footHeight * 0.56, 0.022 * fScale);
    instep.rotation.x = 0.82;
    shoe.add(instep);

    // 5 cute subtle toes along forefoot edge (big toe on inner -side * X!)
    const toeSpecs = [
      { x: -0.017, z: 0.088, r: 0.0078 }, // big toe
      { x: -0.007, z: 0.090, r: 0.0062 },
      { x: 0.003, z: 0.088, r: 0.0058 },
      { x: 0.012, z: 0.084, r: 0.0054 },
      { x: 0.020, z: 0.078, r: 0.0048 }, // pinky toe
    ];
    for (const t of toeSpecs) {
      const toe = new THREE.Mesh(new THREE.SphereGeometry(t.r * fScale, 10, 8), skinMat);
      toe.scale.set(0.95, 0.82, 1.3);
      toe.position.set(side * t.x * fScale, -footHeight + t.r * 0.85 * fScale, t.z * fScale);
      shoe.add(toe);
    }
    return shoe;
  }

  const soleH = 0.018 * fScale;
  const soleY = -footHeight + soleH * 0.5;
  const darkSoleMat = createCharMaterial(params.shading, { color: '#1a1e28', roughness: 0.78 });
  const laceMat = createCharMaterial(params.shading, { color: '#f8fafc', roughness: 0.65 });
  const eyeletMat = createCharMaterial(params.shading, { color: '#d4af37', roughness: 0.3, metalness: 0.72 });

  const isFullPantsShoe =
    params.bottomStyle === 'pants' ||
    params.bottomStyle === 'widePants' ||
    params.bottomStyle === 'cargoPants' ||
    params.bottomStyle === 'joggers';

  const addFittedSock = (height: number) => {
    // Skip sock when wearing full-length pants or knee-socks so it never clips through trousers!
    if (isFullPantsShoe || params.bottomStyle === 'kneeSocksSkirt') return;
    // Match lower-calf contour & backward oz shift + generous fabric clearance so calf NEVER buries the back of the sock!
    const topR = ankleRadius * (height > 0.08 ? 1.38 : 1.24) + 0.0035;
    const midR = ankleRadius * 1.16 + 0.0035;
    const botR = ankleRadius * 1.06 + 0.003;
    const sockGeo = createOrganicTorsoGeometry(
      [
        { y: -0.008 * fScale, rx: botR, zFront: botR, zBack: botR + 0.001 },
        { y: height * 0.45, rx: midR, zFront: midR, zBack: midR + 0.0035 },
        { y: height, rx: topR, zFront: topR, zBack: topR + 0.0055 },
      ],
      22,
      0
    );
    const sockMesh = new THREE.Mesh(sockGeo, sockMat);
    shoe.add(sockMesh);

    // Crisp ribbed sock top cuff band
    const cuffRim = new THREE.Mesh(new THREE.TorusGeometry(topR + 0.001, 0.0032 * fScale, 8, 22), sockMat);
    cuffRim.rotation.x = Math.PI / 2;
    cuffRim.position.set(0, height, -0.0022);
    shoe.add(cuffRim);
  };

  if (params.shoeStyle === 'sneakers') {
    // 1. Clean 360° calf-clearing ribbed ankle sock rising above the low-top sneaker collar
    addFittedSock(0.048 * fScale);

    // 2. Sculpted chunky athletic rubber midsole + dark tread outsole underneath + curved toe bumper!
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.070 * fScale, 0.006 * fScale, 0.158 * fScale), darkSoleMat);
    tread.position.set(0, -footHeight + 0.003 * fScale, 0.036 * fScale);
    shoe.add(tread);

    const midsole = new THREE.Mesh(new THREE.BoxGeometry(0.072 * fScale, soleH, 0.156 * fScale), soleMat);
    midsole.position.set(0, soleY + 0.003 * fScale, 0.036 * fScale);
    midsole.castShadow = true;
    midsole.receiveShadow = true;
    shoe.add(midsole);

    const toeBumper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036 * fScale, 0.036 * fScale, soleH + 0.003 * fScale, 18),
      soleMat
    );
    toeBumper.position.set(0, soleY + 0.004 * fScale, 0.106 * fScale);
    shoe.add(toeBumper);

    const heelSole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034 * fScale, 0.035 * fScale, soleH + 0.003 * fScale, 16),
      soleMat
    );
    heelSole.position.set(0, soleY + 0.004 * fScale, -0.034 * fScale);
    shoe.add(heelSole);

    // 3. Contoured Sneaker Upper (strictly flat-bottomed dome seated ON TOP of midsole — ZERO round bulge underneath!)
    const vamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.038 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    vamp.scale.set(0.92, 1.15, 1.92);
    vamp.position.set(0, -footHeight + soleH + 0.004 * fScale, 0.038 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);

    // Crisp white rubber toe cap (classic Converse/anime sneaker look!)
    const toeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.033 * fScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      soleMat
    );
    toeCap.scale.set(0.96, 0.65, 1.15);
    toeCap.position.set(0, -footHeight + 0.022 * fScale, 0.098 * fScale);
    shoe.add(toeCap);

    // Padded sneaker ankle collar + raised padded front tongue + heel counter
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(ankleRadius * 1.18, 0.011 * fScale, 10, 22),
      shoeMat
    );
    collar.rotation.x = Math.PI / 2 + 0.16;
    collar.scale.set(1.0, 1.24, 1.0);
    collar.position.set(0, -0.014 * fScale, 0.002 * fScale);
    shoe.add(collar);

    const heelCounter = new THREE.Mesh(
      new THREE.CylinderGeometry(ankleRadius * 1.12, ankleRadius * 1.24, 0.044 * fScale, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9),
      accentMat
    );
    heelCounter.position.set(0, -footHeight + 0.040 * fScale, -0.006 * fScale);
    shoe.add(heelCounter);

    const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.032 * fScale, 0.042 * fScale, 0.010 * fScale), soleMat);
    tongue.position.set(0, -0.012 * fScale, 0.034 * fScale);
    tongue.rotation.x = -0.35;
    shoe.add(tongue);

    // 4. Crisp Criss-Cross Shoelaces + Eyestay + Side Sport Stripes!
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const ly = THREE.MathUtils.lerp(-footHeight + 0.068 * fScale, -footHeight + 0.044 * fScale, t);
      const lz = THREE.MathUtils.lerp(0.034 * fScale, 0.080 * fScale, t);
      const lace = new THREE.Mesh(new THREE.CapsuleGeometry(0.0028 * fScale, 0.024 * fScale, 4, 8), laceMat);
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, ly, lz);
      shoe.add(lace);

      for (const s of [-1, 1]) {
        const eyelet = new THREE.Mesh(new THREE.SphereGeometry(0.0026 * fScale, 6, 6), eyeletMat);
        eyelet.position.set(s * 0.015 * fScale, ly, lz);
        shoe.add(eyelet);
      }
    }
    // Sporty contrasting accent stripes along both sides of the sneaker!
    for (const s of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.005 * fScale, 0.014 * fScale, 0.068 * fScale), accentMat);
      stripe.position.set(s * 0.035 * fScale, -footHeight + 0.036 * fScale, 0.034 * fScale);
      stripe.rotation.x = 0.16;
      shoe.add(stripe);
    }
  } else if (params.shoeStyle === 'boots') {
    // Authentic Contoured Laced Anime / Adventure Boots (ZERO straight pipe & ZERO floating torus!):
    const shaftH = isChibi ? 0.105 : 0.195;
    const shaftTopY = shaftH - 0.018;

    // 1. Contoured anatomical tapered leather boot shaft hugging calf -> slender ankle -> heel (clears shin calf cleanly!)
    const shaftRings: LimbRing[] = [
      { t: 0.0, rx: ankleRadius * 1.56, rz: ankleRadius * 1.62, oz: -0.004 }, // upper calf opening
      { t: 0.28, rx: ankleRadius * 1.44, rz: ankleRadius * 1.50, oz: -0.003 },
      { t: 0.65, rx: ankleRadius * 1.24, rz: ankleRadius * 1.30 }, // contoured ankle crease
      { t: 0.88, rx: ankleRadius * 1.20, rz: ankleRadius * 1.26, oz: 0.004 * fScale },
      { t: 1.0, rx: ankleRadius * 1.20, rz: ankleRadius * 1.28, oz: 0.006 * fScale },
    ];
    const bootShaft = createSculptedLimb(shaftH, shaftRings, shoeMat, outlineMat, 20);
    bootShaft.position.set(0, shaftTopY, -0.002);
    shoe.add(bootShaft);

    // 2. Folded soft leather cuff collar wrapping snugly around the upper boot shaft!
    const cuffMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.shoeColor).lerp(new THREE.Color('#1a120d'), 0.22).getHexString()}`,
      roughness: 0.64,
    });
    const cuffGeo = createOrganicTorsoGeometry(
      [
        { y: shaftTopY - 0.036 * fScale, rx: ankleRadius * 1.58, zFront: ankleRadius * 1.62, zBack: ankleRadius * 1.66 },
        { y: shaftTopY - 0.014 * fScale, rx: ankleRadius * 1.68, zFront: ankleRadius * 1.72, zBack: ankleRadius * 1.76 },
        { y: shaftTopY + 0.004 * fScale, rx: ankleRadius * 1.60, zFront: ankleRadius * 1.64, zBack: ankleRadius * 1.68 },
      ],
      22,
      0
    );
    const cuffMesh = new THREE.Mesh(cuffGeo, cuffMat);
    cuffMesh.castShadow = true;
    shoe.add(cuffMesh);

    // 3. Sculpted flat-bottomed leather vamp seated squarely ON TOP of flat boot sole!
    const footUpper = new THREE.Mesh(
      new THREE.SphereGeometry(0.038 * fScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    footUpper.scale.set(0.94, 1.16, 1.98);
    footUpper.position.set(0, -footHeight + 0.016 * fScale, 0.038 * fScale);
    footUpper.castShadow = true;
    shoe.add(footUpper);

    // 4. Front leather lacing panel + 4 crisp criss-cross leather laces + brass eyelets + ankle buckle strap!
    const laceCount = isChibi ? 3 : 5;
    for (let i = 0; i < laceCount; i++) {
      const t = i / Math.max(1, laceCount - 1);
      const ly = THREE.MathUtils.lerp(shaftTopY - 0.042 * fScale, -0.012 * fScale, t);
      const lz = ankleRadius * 1.24 + (1 - t) * 0.004;
      const laceBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.0026 * fScale, 0.022 * fScale, 4, 8), accentMat);
      laceBar.rotation.z = Math.PI / 2;
      laceBar.position.set(0, ly, lz);
      shoe.add(laceBar);

      for (const s of [-1, 1]) {
        const eyelet = new THREE.Mesh(new THREE.SphereGeometry(0.0026 * fScale, 6, 6), eyeletMat);
        eyelet.position.set(s * 0.013 * fScale, ly, lz);
        shoe.add(eyelet);
      }
    }

    // Ankle leather strap with brass side buckle
    const strap = new THREE.Mesh(
      new THREE.CylinderGeometry(ankleRadius * 1.20, ankleRadius * 1.22, 0.016 * fScale, 18),
      cuffMat
    );
    strap.position.set(0, 0.014 * fScale, -0.001);
    shoe.add(strap);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.006 * fScale, 0.018 * fScale, 0.018 * fScale), eyeletMat);
    buckle.position.set(side * (ankleRadius * 1.24), 0.014 * fScale, 0.006 * fScale);
    shoe.add(buckle);

    // 5. Strictly FLAT-BOTTOMED Lugged Boot Outsole + Stacked Heel Block resting flush on y = -footHeight!
    const soleShape = new THREE.Shape();
    soleShape.moveTo(-0.032 * fScale, -0.040 * fScale);
    soleShape.lineTo(0.032 * fScale, -0.040 * fScale);
    soleShape.lineTo(0.035 * fScale, 0.088 * fScale);
    soleShape.quadraticCurveTo(0.030 * fScale, 0.120 * fScale, 0, 0.122 * fScale);
    soleShape.quadraticCurveTo(-0.030 * fScale, 0.120 * fScale, -0.035 * fScale, 0.088 * fScale);
    soleShape.closePath();

    const flatSoleGeo = new THREE.ExtrudeGeometry(soleShape, { depth: 0.014 * fScale, bevelEnabled: false });
    flatSoleGeo.rotateX(Math.PI / 2);
    const sole = new THREE.Mesh(flatSoleGeo, darkSoleMat);
    sole.position.set(0, -footHeight + 0.014 * fScale, 0);
    sole.castShadow = true;
    shoe.add(sole);

    const heelBlock = new THREE.Mesh(new THREE.BoxGeometry(0.064 * fScale, 0.020 * fScale, 0.050 * fScale), darkSoleMat);
    heelBlock.position.set(0, -footHeight + 0.010 * fScale, -0.014 * fScale);
    heelBlock.castShadow = true;
    shoe.add(heelBlock);
  } else if (params.shoeStyle === 'heels') {
    // Elegant Anime Mary-Jane Pumps / Heels (パンプス / ヒール)
    addFittedSock(isChibi ? 0.045 : 0.075);
    const baseY = -footHeight;

    // Sleek slim arched sole + delicate sculpted heel
    const soleShape = new THREE.Shape();
    soleShape.moveTo(-0.024 * fScale, -0.030 * fScale);
    soleShape.lineTo(0.024 * fScale, -0.030 * fScale);
    soleShape.lineTo(0.030 * fScale, 0.082 * fScale);
    soleShape.quadraticCurveTo(0.022 * fScale, 0.124 * fScale, 0, 0.130 * fScale);
    soleShape.quadraticCurveTo(-0.022 * fScale, 0.124 * fScale, -0.030 * fScale, 0.082 * fScale);
    soleShape.closePath();
    const soleGeo = new THREE.ExtrudeGeometry(soleShape, { depth: 0.008 * fScale, bevelEnabled: false });
    soleGeo.rotateX(Math.PI / 2);
    const sole = new THREE.Mesh(soleGeo, darkSoleMat);
    sole.position.set(0, baseY + 0.008 * fScale, 0);
    shoe.add(sole);

    // Sculpted low-mid block heel
    const heel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015 * fScale, 0.011 * fScale, 0.024 * fScale, 12),
      shoeMat
    );
    heel.position.set(0, baseY + 0.012 * fScale, -0.016 * fScale);
    heel.castShadow = true;
    shoe.add(heel);

    // Glossy sculpted almond toe vamp + heel cup
    const vamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.032 * fScale, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
      shoeMat
    );
    vamp.scale.set(0.92, 0.92, 2.08);
    vamp.position.set(0, baseY + 0.009 * fScale, 0.048 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);

    const heelCup = new THREE.Mesh(
      new THREE.CylinderGeometry(ankleRadius * 1.10, ankleRadius * 1.15, 0.030 * fScale, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9),
      shoeMat
    );
    heelCup.position.set(0, baseY + 0.024 * fScale, -0.004 * fScale);
    shoe.add(heelCup);

    // Delicate Mary-Jane ankle/instep strap + tiny gold clasp
    const mjStrap = new THREE.Mesh(
      new THREE.TorusGeometry(ankleRadius * 1.04, 0.0032 * fScale, 8, 20),
      shoeMat
    );
    mjStrap.rotation.x = Math.PI / 2 + 0.24;
    mjStrap.position.set(0, baseY + 0.040 * fScale, 0.008 * fScale);
    shoe.add(mjStrap);

    const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.004 * fScale, 8, 6), eyeletMat);
    clasp.position.set(side * ankleRadius * 1.06, baseY + 0.040 * fScale, 0.012 * fScale);
    shoe.add(clasp);
  } else if (params.shoeStyle === 'geta') {
    // Traditional Japanese Wooden Geta / Zori Sandals (下駄 / 草履) + crisp white tabi socks!
    addFittedSock(isChibi ? 0.068 : 0.115);
    const baseY = -footHeight;

    const woodMat = createCharMaterial(params.shading, { color: '#cfa36e', roughness: 0.72 });
    const deckH = 0.012 * fScale;
    const toothH = 0.014 * fScale;

    // Sculpted white tabi foot shell resting squarely on wooden geta deck
    const tabiFoot = new THREE.Mesh(
      new THREE.SphereGeometry(0.032 * fScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      sockMat
    );
    tabiFoot.scale.set(0.92, 0.92, 1.98);
    tabiFoot.position.set(0, baseY + toothH + deckH - 0.002 * fScale, 0.040 * fScale);
    shoe.add(tabiFoot);

    // Wooden geta platform deck
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.068 * fScale, deckH, 0.158 * fScale),
      woodMat
    );
    deck.position.set(0, baseY + toothH + deckH * 0.5, 0.040 * fScale);
    deck.castShadow = true;
    shoe.add(deck);

    // Twin traditional wooden geta teeth (歯) underneath the deck
    for (const tz of [-0.004, 0.074]) {
      const tooth = new THREE.Mesh(
        new THREE.BoxGeometry(0.066 * fScale, toothH, 0.016 * fScale),
        woodMat
      );
      tooth.position.set(0, baseY + toothH * 0.5, tz * fScale);
      tooth.castShadow = true;
      shoe.add(tooth);
    }

    // Iconic V-shaped colored cloth hanao (鼻緒) straps curving cleanly over the tabi foot!
    const hanaoMat = createCharMaterial(params.shading, { color: params.shoeColor, roughness: 0.55 });
    for (const s of [-1, 1]) {
      const hCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, baseY + toothH + deckH + 0.004 * fScale, 0.086 * fScale),
        new THREE.Vector3(s * 0.018 * fScale, baseY + toothH + deckH + 0.028 * fScale, 0.056 * fScale),
        new THREE.Vector3(s * 0.032 * fScale, baseY + toothH + deckH + 0.003 * fScale, 0.016 * fScale),
      ]);
      shoe.add(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 12, 0.0062 * fScale, 8, false), hanaoMat));
    }
  } else {
    // Classic Glossy Japanese School Penny Loafer:
    // Sleek flat dress sole + stacked low heel + sculpted rounded leather vamp + flush moccasin apron + flush penny saddle strap!
    addFittedSock(isChibi ? 0.062 : 0.105);

    const baseY = -footHeight;

    // 1. Sleek flat-bottomed leather dress sole + stacked low heel + recessed midfoot arch
    const soleShape = new THREE.Shape();
    soleShape.moveTo(-0.030 * fScale, -0.036 * fScale);
    soleShape.lineTo(0.030 * fScale, -0.036 * fScale);
    soleShape.lineTo(0.034 * fScale, 0.086 * fScale);
    soleShape.quadraticCurveTo(0.030 * fScale, 0.128 * fScale, 0, 0.130 * fScale);
    soleShape.quadraticCurveTo(-0.030 * fScale, 0.128 * fScale, -0.034 * fScale, 0.086 * fScale);
    soleShape.closePath();

    const flatSoleGeo = new THREE.ExtrudeGeometry(soleShape, { depth: 0.010 * fScale, bevelEnabled: false });
    flatSoleGeo.rotateX(Math.PI / 2);
    const flatSole = new THREE.Mesh(flatSoleGeo, darkSoleMat);
    flatSole.position.set(0, baseY + 0.010 * fScale, 0);
    flatSole.castShadow = true;
    shoe.add(flatSole);

    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.058 * fScale, 0.018 * fScale, 0.044 * fScale), darkSoleMat);
    heel.position.set(0, baseY + 0.009 * fScale, -0.014 * fScale);
    heel.castShadow = true;
    shoe.add(heel);

    // 2. Smoothly sculpted flat-bottomed leather loafer upper seated squarely ON TOP of the flat sole!
    const vamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.036 * fScale, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      shoeMat
    );
    vamp.scale.set(0.95, 1.12, 2.02);
    vamp.position.set(0, baseY + 0.012 * fScale, 0.044 * fScale);
    vamp.castShadow = true;
    shoe.add(vamp);

    // Low-cut heel counter wrapping cleanly around the back & sides of the ankle sock
    const heelCup = new THREE.Mesh(
      new THREE.CylinderGeometry(
        ankleRadius * 1.18,
        ankleRadius * 1.26,
        0.044 * fScale,
        20,
        1,
        false,
        Math.PI * 0.30,
        Math.PI * 1.40
      ),
      shoeMat
    );
    heelCup.position.set(0, baseY + 0.038 * fScale, -0.002 * fScale);
    heelCup.castShadow = true;
    shoe.add(heelCup);

    // Soft padded low-cut collar rim around ankle opening
    const collarRim = new THREE.Mesh(
      new THREE.TorusGeometry(ankleRadius * 1.19, 0.0045 * fScale, 8, 22, Math.PI * 1.42),
      shoeMat
    );
    collarRim.rotation.x = Math.PI / 2;
    collarRim.rotation.z = Math.PI * 0.79;
    collarRim.position.set(0, baseY + 0.059 * fScale, -0.002 * fScale);
    shoe.add(collarRim);

    // Subtle curved loafer tongue lip seated neatly at the front instep
    const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.030 * fScale, 0.022 * fScale, 0.007 * fScale), shoeMat);
    tongue.position.set(0, baseY + 0.052 * fScale, 0.034 * fScale);
    tongue.rotation.x = -0.52;
    shoe.add(tongue);

    // 3. Flush Moccasin Apron U-stitch rim hugging the rounded vamp surface
    const apronPts = [
      new THREE.Vector3(-0.022 * fScale, baseY + 0.044 * fScale, 0.054 * fScale),
      new THREE.Vector3(-0.024 * fScale, baseY + 0.036 * fScale, 0.088 * fScale),
      new THREE.Vector3(0, baseY + 0.030 * fScale, 0.108 * fScale),
      new THREE.Vector3(0.024 * fScale, baseY + 0.036 * fScale, 0.088 * fScale),
      new THREE.Vector3(0.022 * fScale, baseY + 0.044 * fScale, 0.054 * fScale),
    ];
    const apronRim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(apronPts), 20, 0.0024 * fScale, 8, false),
      shoeMat
    );
    shoe.add(apronRim);

    // 4. Flush Penny-Loafer Leather Saddle Strap hugging the exact vamp instep (ZERO floating handle gap!)
    const strapMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.shoeColor).lerp(new THREE.Color('#000000'), 0.16).getHexString()}`,
      roughness: 0.28,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    // Build a flat curved leather saddle ribbon hugging the vamp arch cleanly from left sole to right sole!
    const sSegU = 16;
    const sPos: number[] = [];
    const sIdx: number[] = [];
    const strapZFront = 0.062 * fScale;
    const strapZBack = 0.040 * fScale;
    for (let i = 0; i <= sSegU; i++) {
      const ang = -Math.PI * 0.46 + (i / sSegU) * Math.PI * 0.92;
      const sx = Math.sin(ang) * 0.0355 * fScale;
      const sy = baseY + 0.014 * fScale + Math.cos(ang) * 0.0395 * fScale;
      sPos.push(sx, sy, strapZBack, sx, sy - 0.004 * fScale, strapZFront);
    }
    for (let i = 0; i < sSegU; i++) {
      const a = i * 2;
      sIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const saddleGeo = new THREE.BufferGeometry();
    saddleGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    saddleGeo.setIndex(sIdx);
    saddleGeo.computeVertexNormals();
    const saddleMesh = new THREE.Mesh(saddleGeo, strapMat);
    saddleMesh.castShadow = true;
    shoe.add(saddleMesh);

    // Iconic dark penny cutout slot seated flush right on top of the saddle strap!
    const pennySlot = new THREE.Mesh(new THREE.BoxGeometry(0.016 * fScale, 0.003 * fScale, 0.007 * fScale), darkSoleMat);
    pennySlot.position.set(0, baseY + 0.0525 * fScale, 0.051 * fScale);
    pennySlot.rotation.x = 0.20;
    shoe.add(pennySlot);
  }

  return shoe;
}

/**
 * Generates a fluted pleated skirt loft geometry.
 */
function createPleatedSkirtGeometry(
  waistR: number,
  hipR: number,
  hemR: number,
  topY: number,
  botY: number,
  pleatCount = 18,
  pleatScale = 0.065
): THREE.BufferGeometry {
  const rings = 10;
  const segs = 72;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 = top waist, 1 = bottom hem
    const y = THREE.MathUtils.lerp(topY, botY, t);
    // Smooth tailored waist-to-hip drape (0..0.38) flowing into a graceful A-line hem (NO sudden lampshade bulge at waist!)
    const baseR =
      t < 0.38
        ? THREE.MathUtils.lerp(waistR, hipR, Math.pow(t / 0.38, 1.12))
        : THREE.MathUtils.lerp(hipR, hemR, Math.pow((t - 0.38) / 0.62, 1.06));
    const pleatDepth = Math.pow(t, 1.05) * pleatScale;
    const zRatio = THREE.MathUtils.lerp(0.78, 0.90, Math.pow(t, 0.85));

    for (let s = 0; s <= segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const rad = baseR * (1 + Math.sin(ang * pleatCount) * pleatDepth);
      positions.push(Math.sin(ang) * rad, y, Math.cos(ang) * rad * zRatio);
    }
  }

  const stride = segs + 1;
  const uvs: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const v = 1 - r / rings;
    for (let s = 0; s <= segs; s++) {
      uvs.push((s / segs) * 2, v);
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildCharacter(params: CharacterParams): CharacterRig {
  const root = new THREE.Group();
  root.name = 'HumanoidCharacter';

  const isChibi = params.bodyType === 'chibi';
  const isMale = params.gender === 'male';
  const isTall = params.bodyType === 'tall';

  // True Japanese Anime / Humanoid Golden-Ratio Proportions:
  // - Chibi (~2.8 head-tall): adorable compact body & limbs
  // - Standard (~5.6 head-tall): balanced anime/VTuber head, natural short neck, slender arms, shapely legs
  // - Tall (~7.0 head-tall): Vitruvian / JRPG anime golden ratio — legs ~52% height, fingertips at upper-mid thigh, proportional hands!
  const legScale = params.legLength;
  const footHeight = isChibi ? 0.062 : isTall ? 0.074 : 0.072;
  const shinLen = (isChibi ? 0.155 : isTall ? 0.385 : 0.330) * legScale;
  const thighLen = (isChibi ? 0.16 : isTall ? 0.395 : 0.335) * legScale;
  const torsoH = isChibi ? 0.23 : isTall ? 0.405 : 0.340;
  // Natural short visible neck clearance (ZERO giraffe neck on 5.5 or 7頭身!)
  const neckH = isChibi ? 0.016 : isTall ? 0.024 : 0.018;
  const headBotH = isChibi ? 0.095 : isMale ? 0.079 : 0.076;
  // Golden-ratio arm lengths (fingertips end cleanly at upper-mid thigh across all body types!)
  const upperArmLen = isChibi ? 0.125 : isTall ? 0.262 : 0.212;
  const forearmLen = isChibi ? 0.115 : isTall ? 0.245 : 0.196;
  const bodyHeadMult = isChibi ? 1.38 : isTall ? 1.10 : 1.16;
  const effectiveHeadScale = params.headScale * bodyHeadMult;

  const baseHipY = footHeight + shinLen + thighLen;

  // Harmonious gender-tailored proportions (delicate narrower feminine shoulders + sleek balanced athletic male frame!)
  const shW = params.shoulderWidth * (isChibi ? 0.86 : isTall ? (isMale ? 0.96 : 0.84) : isMale ? 0.89 : 0.82);
  const waistW = params.waistWidth * (isChibi ? 0.96 : isTall ? (isMale ? 0.96 : 0.88) : isMale ? 0.92 : 0.88);
  const hipW = params.hipWidth * (isChibi ? 0.94 : isTall ? (isMale ? 0.96 : 1.06) : isMale ? 0.94 : 1.04);
  const armT = params.armThickness * (isChibi ? 0.78 : isTall ? (isMale ? 0.92 : 0.88) : isMale ? 0.85 : 0.82);
  const legT = params.legThickness * (isChibi ? 0.92 : isTall ? (isMale ? 1.02 : 1.00) : isMale ? 1.00 : 1.02);
  // Natural tasteful feminine bust baseline on 5.5/7頭身 (still fully customizable via chestSize slider!)
  const chestAmt = isChibi
    ? params.chestSize * 0.22
    : isMale
      ? params.chestSize * 0.14
      : 0.24 + params.chestSize * 0.82;

  // Materials
  const skinMat = createCharMaterial(params.shading, {
    color: params.skinColor,
    roughness: 0.7,
    metalness: 0.01,
  });
  const outlineMat = params.outline
    ? new THREE.MeshBasicMaterial({ color: '#3f384d', side: THREE.BackSide })
    : undefined;
  const skinOutlineMat = params.outline
    ? new THREE.MeshBasicMaterial({ color: '#6b4d46', side: THREE.BackSide })
    : undefined;

  const topStarTex =
    params.outfitPattern === 'stars' && (params.topStyle === 'dress' || params.topStyle === 'cloak')
      ? createStarRobeTexture(params.topColor, '#cbd5e1')
      : null;

  const knitTextures = params.topStyle === 'sweater' ? createKnitSweaterTextures(params.topColor) : null;
  const cottonTex =
    params.topStyle === 'tshirt' || params.topStyle === 'shirt'
      ? createCottonFabricTexture(params.topColor, params.topAccentColor)
      : null;

  const topMat = createCharMaterial(params.shading, {
    color: topStarTex || knitTextures || cottonTex ? '#ffffff' : params.topColor,
    map: topStarTex ?? knitTextures?.map ?? cottonTex ?? undefined,
    bumpMap: knitTextures?.bumpMap ?? undefined,
    bumpScale: knitTextures ? 0.018 : 0.004,
    roughness: params.topStyle === 'sweater' ? 0.88 : 0.72,
    metalness: 0.02,
  });
  const topAccentMat = createCharMaterial(params.shading, {
    color: params.topAccentColor,
    roughness: 0.56,
    metalness: 0.08,
  });
  const starTex =
    params.outfitPattern === 'stars'
      ? createStarRobeTexture(params.bottomColor, '#cbd5e1')
      : null;

  const bottomMat = createCharMaterial(params.shading, {
    color: starTex ? '#ffffff' : params.bottomColor,
    map: starTex ?? undefined,
    roughness: 0.75,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const baseUnderMat = createCharMaterial(params.shading, {
    color: '#e2e8f0',
    roughness: 0.78,
  });
  const leatherMat = createCharMaterial(params.shading, {
    color: '#5a3520',
    roughness: 0.62,
  });
  const satchelMat = createCharMaterial(params.shading, {
    color: '#6b6f47',
    roughness: 0.74,
  });
  const shoeMat = createCharMaterial(params.shading, {
    color: params.shoeColor,
    roughness: params.shoeStyle === 'loafers' ? 0.28 : 0.62,
    metalness: params.shoeStyle === 'loafers' ? 0.14 : 0.05,
  });
  const whiteMat = createCharMaterial(params.shading, { color: '#f8fafc', roughness: 0.65 });
  const darkMat = createCharMaterial(params.shading, { color: '#1e2433', roughness: 0.72 });
  const goldMat = createCharMaterial(params.shading, {
    color: '#eab308',
    roughness: 0.26,
    metalness: 0.78,
  });

  // Rig Hierarchy
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, baseHipY, 0);
  root.add(hips);

  const torso = new THREE.Group();
  torso.name = 'Spine';
  torso.position.set(0, 0.02, 0);
  hips.add(torso);

  // 1. Simple, Clean Base Humanoid Body (素体 — independent from swappable outfits!)
  const isFemAdult = !isChibi && !isMale;
  const isWearingAnySkirt =
    params.bottomStyle === 'miniSkirt' ||
    params.bottomStyle === 'skirt' ||
    params.bottomStyle === 'frillSkirt' ||
    params.bottomStyle === 'slitSkirt' ||
    params.bottomStyle === 'longSkirt' ||
    params.bottomStyle === 'hakama' ||
    params.bottomStyle === 'kneeSocksSkirt';
  const isWearingPants =
    params.bottomStyle === 'pants' ||
    params.bottomStyle === 'widePants' ||
    params.bottomStyle === 'cargoPants' ||
    params.bottomStyle === 'joggers' ||
    params.bottomStyle === 'halfPants' ||
    params.bottomStyle === 'shorts';
  const pelvisButtScale = isWearingAnySkirt ? 0.55 : 1.0;
  const pelvisPantsExtra = isWearingPants ? 0.006 : 0;
  const pelvisRings: TorsoRing[] = [
    { y: -0.052 * (isChibi ? 0.75 : 1), rx: (isWearingAnySkirt ? 0.080 : 0.088) * hipW + pelvisPantsExtra, zFront: 0.060 + pelvisPantsExtra * 0.6, zBack: 0.068 + pelvisPantsExtra * 0.6, buttBoost: 0.45 * pelvisButtScale },
    { y: -0.018 * (isChibi ? 0.75 : 1), rx: (isWearingAnySkirt ? 0.104 : 0.112) * hipW + pelvisPantsExtra, zFront: (isWearingAnySkirt ? 0.068 : 0.073) + pelvisPantsExtra * 0.5, zBack: (isWearingAnySkirt ? 0.074 : 0.088) + pelvisPantsExtra * 0.5, buttBoost: 1.0 * pelvisButtScale },
    // Keep upper pelvis strictly tucked INSIDE torso/shirt hem (y = 0.02 in hips == y = 0.00 in torso) so pants NEVER poke through shirts!
    { y: 0.02, rx: (isWearingAnySkirt ? 0.100 : 0.104) * hipW, zFront: 0.066, zBack: 0.072, buttBoost: 0.45 * pelvisButtScale },
    { y: 0.062 * (isChibi ? 0.7 : 1), rx: (isFemAdult ? 0.086 : 0.092) * waistW, zFront: 0.060, zBack: 0.060 },
  ];
  const pelvisGeo = createOrganicTorsoGeometry(pelvisRings, 36, 0, 0, true);
  const pelvisMesh = new THREE.Mesh(
    pelvisGeo,
    params.bottomStyle === 'none'
      ? baseUnderMat
      : isWearingAnySkirt
        ? darkMat
        : bottomMat
  );
  pelvisMesh.name = 'BasePelvis';
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  hips.add(pelvisMesh);

  // Full anatomical base torso skin rings: graceful feminine hourglass + smoothly ROUNDED multi-ring bust curve (ZERO triangular peak!)
  const h = torsoH;
  const baseTorsoRings: TorsoRing[] = [
    { y: -0.01, rx: 0.108 * hipW, zFront: 0.074, zBack: 0.080 },
    { y: h * 0.14, rx: (isFemAdult ? 0.090 : 0.094) * waistW, zFront: isFemAdult ? 0.063 : 0.067, zBack: isFemAdult ? 0.062 : 0.064 },
    { y: h * 0.30, rx: (isFemAdult ? 0.086 : 0.090) * waistW, zFront: isFemAdult ? 0.062 : 0.066, zBack: isFemAdult ? 0.061 : 0.064 },
    { y: h * 0.46, rx: (isFemAdult ? 0.097 : 0.105) * (waistW * 0.45 + shW * 0.55), zFront: isFemAdult ? 0.066 : 0.073, zBack: 0.069, bustBoost: isFemAdult ? 0.08 : 0.20 },
    { y: h * 0.525, rx: (isFemAdult ? 0.105 : 0.114) * (waistW * 0.25 + shW * 0.75), zFront: isFemAdult ? 0.071 : 0.078, zBack: 0.072, bustBoost: isFemAdult ? 0.70 : 0.62 },
    { y: h * 0.59, rx: (isFemAdult ? 0.112 : 0.121) * shW, zFront: isFemAdult ? 0.074 : 0.081, zBack: 0.075, bustBoost: isFemAdult ? 1.04 : 0.92 },
    { y: h * 0.655, rx: (isFemAdult ? 0.118 : 0.128) * shW, zFront: isFemAdult ? 0.075 : 0.081, zBack: 0.077, bustBoost: isFemAdult ? 1.00 : 0.88 },
    { y: h * 0.725, rx: (isFemAdult ? 0.125 : 0.136) * shW, zFront: isFemAdult ? 0.073 : 0.079, zBack: 0.078, bustBoost: isFemAdult ? 0.64 : 0.58 },
    { y: h * 0.795, rx: (isFemAdult ? 0.128 : 0.142) * shW, zFront: isFemAdult ? 0.070 : 0.075, zBack: 0.075, bustBoost: isFemAdult ? 0.26 : 0.28 },
    { y: h * 0.86, rx: (isFemAdult ? 0.124 : 0.142) * shW, zFront: 0.065, zBack: 0.069, bustBoost: 0.06 },
    { y: h * 0.925, rx: (isFemAdult ? 0.092 : 0.102) * shW, zFront: 0.053, zBack: 0.055 },
    { y: h * 1.0, rx: 0.040 * (isMale ? 1.08 : 0.90), zFront: 0.038, zBack: 0.040 },
  ];

  // Clean Base Body Torso Mesh (always present as the simple base body!)
  const skinTorsoMesh = new THREE.Mesh(
    createOrganicTorsoGeometry(baseTorsoRings, 40, chestAmt, 0, false),
    skinMat
  );
  skinTorsoMesh.name = 'BaseTorsoSkin';
  skinTorsoMesh.castShadow = true;
  skinTorsoMesh.receiveShadow = true;
  torso.add(skinTorsoMesh);

  // Minimalist base-body top band when topStyle === 'none' (clean VRoid/mannequin look)
  if (params.topStyle === 'none' && !isMale) {
    const underTop = new THREE.Mesh(
      createOrganicTorsoGeometry(baseTorsoRings.slice(3, 8), 36, chestAmt, 0.003),
      baseUnderMat
    );
    underTop.name = 'BaseInnerTop';
    torso.add(underTop);
  }

  // 2. Swappable Top Outfit Group (separate removable node for Three.js!)
  const topOutfitGroup = new THREE.Group();
  topOutfitGroup.name = 'TopOutfit';
  torso.add(topOutfitGroup);

  const garmentOffset =
    params.topStyle === 'hoodie' ||
    params.topStyle === 'cloak' ||
    params.topStyle === 'sweater' ||
    params.topStyle === 'jacket' ||
    params.topStyle === 'armor'
      ? 0.013
      : params.topStyle === 'blazer' ||
          params.topStyle === 'sailor' ||
          params.topStyle === 'dress' ||
          params.topStyle === 'cardigan' ||
          params.topStyle === 'kimono' ||
          params.topStyle === 'maid'
        ? 0.011
        : params.topStyle === 'tunic' || params.topStyle === 'china'
          ? 0.01
          : 0.0065;

  const topChestMult =
    params.topStyle === 'hoodie' || params.topStyle === 'cloak' || params.topStyle === 'armor'
      ? 0.72
      : params.topStyle === 'sweater' || params.topStyle === 'jacket' || params.topStyle === 'kimono'
        ? 0.82
        : 0.96;

  const rawGarmentRings: TorsoRing[] =
    params.topStyle === 'tshirt'
      ? [
          { y: -0.012, rx: 0.112 * hipW, zFront: 0.078, zBack: 0.082 },
          { y: h * 0.16, rx: 0.104 * Math.max(waistW, hipW * 0.94), zFront: 0.074, zBack: 0.072 },
          { y: h * 0.36, rx: 0.104 * (waistW * 0.4 + shW * 0.6), zFront: 0.074, zBack: 0.072, bustBoost: 0.15 },
          { y: h * 0.52, rx: (isFemAdult ? 0.114 : 0.120) * shW, zFront: 0.078, zBack: 0.076, bustBoost: 0.56 },
          { y: h * 0.60, rx: (isFemAdult ? 0.118 : 0.124) * shW, zFront: 0.081, zBack: 0.079, bustBoost: 0.78 },
          { y: h * 0.67, rx: (isFemAdult ? 0.122 : 0.130) * shW, zFront: 0.081, zBack: 0.080, bustBoost: 0.74 },
          { y: h * 0.76, rx: (isFemAdult ? 0.129 : 0.142) * shW, zFront: 0.077, zBack: 0.081, bustBoost: 0.40 },
          { y: h * 0.86, rx: (isFemAdult ? 0.124 : 0.136) * shW, zFront: 0.067, zBack: 0.071 },
          { y: h * 0.925, rx: 0.080 * shW, zFront: 0.055, zBack: 0.057 },
        ]
      : params.topStyle === 'sweater'
        ? [
            { y: -0.01, rx: 0.114 * hipW, zFront: 0.080, zBack: 0.084 },
            { y: h * 0.16, rx: 0.106 * waistW, zFront: 0.076, zBack: 0.074 },
            { y: h * 0.36, rx: 0.110 * (waistW * 0.4 + shW * 0.6), zFront: 0.077, zBack: 0.075, bustBoost: 0.18 },
            { y: h * 0.53, rx: (isFemAdult ? 0.118 : 0.124) * shW, zFront: 0.081, zBack: 0.079, bustBoost: 0.52 },
            { y: h * 0.61, rx: (isFemAdult ? 0.122 : 0.128) * shW, zFront: 0.083, zBack: 0.081, bustBoost: 0.72 },
            { y: h * 0.68, rx: (isFemAdult ? 0.126 : 0.134) * shW, zFront: 0.082, zBack: 0.081, bustBoost: 0.66 },
            { y: h * 0.78, rx: (isFemAdult ? 0.132 : 0.144) * shW, zFront: 0.077, zBack: 0.080, bustBoost: 0.30 },
            { y: h * 0.86, rx: (isFemAdult ? 0.128 : 0.144) * shW, zFront: 0.072, zBack: 0.076 },
            { y: h * 0.93, rx: 0.098 * shW, zFront: 0.059, zBack: 0.061 },
            { y: h * 0.99, rx: 0.050 * (isMale ? 1.06 : 0.96), zFront: 0.049, zBack: 0.051 },
          ]
        : baseTorsoRings;

  // When tucked into a pleated skirt, trim lower hem cleanly inside waistband so shirt NEVER pokes out front or back of skirts!
  const tuckTopInSkirt =
    isWearingAnySkirt &&
    (params.topStyle === 'sailor' ||
      params.topStyle === 'shirt' ||
      params.topStyle === 'tshirt' ||
      params.topStyle === 'sweater' ||
      params.topStyle === 'maid' ||
      params.topStyle === 'cardigan' ||
      params.topStyle === 'kimono' ||
      params.topStyle === 'china');
  const activeGarmentRings: TorsoRing[] = tuckTopInSkirt
    ? rawGarmentRings.map((ring, idx) =>
        idx === 0
          ? { ...ring, y: Math.max(ring.y, 0.022), rx: ring.rx * 0.84, zFront: ring.zFront * 0.78, zBack: ring.zBack * 0.76 }
          : ring
      )
    : rawGarmentRings;

  // Exact surface sampler matching createOrganicTorsoGeometry on activeGarmentRings at any (py, theta)
  // so buttons, plackets, collars, stripes, straps, and capes conform 100% flush with ZERO gaps or clipping!
  const sampleGarmentSurface = (
    py: number,
    theta: number,
    cMult = topChestMult,
    extraOff = 0
  ): THREE.Vector3 => {
    const rings = activeGarmentRings;
    let idx = 0;
    while (idx < rings.length - 2 && rings[idx + 1].y < py) idx++;
    const r0 = rings[idx];
    const r1 = rings[idx + 1];
    const t = THREE.MathUtils.clamp((py - r0.y) / Math.max(0.0001, r1.y - r0.y), 0, 1);
    const rx = THREE.MathUtils.lerp(r0.rx, r1.rx, t);
    const zFront = THREE.MathUtils.lerp(r0.zFront, r1.zFront, t);
    const zBack = THREE.MathUtils.lerp(r0.zBack, r1.zBack, t);
    const bBoost = THREE.MathUtils.lerp(r0.bustBoost ?? 0, r1.bustBoost ?? 0, t);

    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const baseOff = params.topStyle === 'none' ? 0 : garmentOffset;
    const off = baseOff + extraOff;
    const superFactor = 1 + 0.04 * Math.pow(Math.sin(2 * theta), 2);
    const x = sinT * (rx + off) * superFactor;
    let z = cosT >= 0 ? cosT * (zFront + off) : cosT * (zBack + off);

    if (bBoost && cosT > 0.05) {
      const leftPeak = Math.exp(-Math.pow((sinT - 0.43) / 0.24, 2));
      const rightPeak = Math.exp(-Math.pow((sinT + 0.43) / 0.24, 2));
      const centerBridge = Math.exp(-Math.pow(sinT / 0.22, 2)) * (baseOff > 0.008 ? 0.18 : 0.04);
      const mound = (leftPeak + rightPeak + centerBridge) * Math.pow(cosT, 0.78);
      z += mound * bBoost * (chestAmt * cMult) * 0.064;
    }
    if (cosT < -0.75 && py > 0.05 && py < 0.36) {
      const spineDip = Math.exp(-Math.pow(sinT / 0.16, 2)) * (-cosT - 0.75) * 4;
      z += spineDip * 0.0045 * (baseOff > 0.008 ? 0.35 : 1.0);
    }
    return new THREE.Vector3(x, py, z);
  };

  // Builds a curved cloth patch (chest pocket / flap / trim) whose every vertex hugs sampleGarmentSurface
  // along both horizontal chest wrap AND vertical bust slope — ZERO floating edges in 90° profile!
  const addConformalPatch = (
    yBot: number,
    yTop: number,
    thMin: number,
    thMax: number,
    mat: THREE.Material,
    extraOff = 0.0022,
    segU = 6,
    segV = 6
  ) => {
    const pos: number[] = [];
    const idx: number[] = [];
    const stride = segU + 1;
    // Outer front cloth sheet
    for (let iv = 0; iv <= segV; iv++) {
      const py = THREE.MathUtils.lerp(yBot, yTop, iv / segV);
      for (let iu = 0; iu <= segU; iu++) {
        const th = THREE.MathUtils.lerp(thMin, thMax, iu / segU);
        const p = sampleGarmentSurface(py, th, topChestMult, extraOff);
        pos.push(p.x, p.y, p.z);
      }
    }
    // Inner backing sheet tucked flush inside garment so pocket rim has real cloth thickness from side view
    const backBase = (segV + 1) * stride;
    for (let iv = 0; iv <= segV; iv++) {
      const py = THREE.MathUtils.lerp(yBot, yTop, iv / segV);
      for (let iu = 0; iu <= segU; iu++) {
        const th = THREE.MathUtils.lerp(thMin, thMax, iu / segU);
        const p = sampleGarmentSurface(py, th, topChestMult, Math.max(-0.001, extraOff - 0.0028));
        pos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        idx.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
      }
    }
    // Stitch top, bottom, left, right borders between outer and inner sheets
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
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    topOutfitGroup.add(mesh);
  };

  // Reusable authentic 3D folded hollow cloth ribbon bow for chest/throat ribbons (sailor, blazer, dress, cloak!)
  const createChestRibbonBow = (radius: number, mat: THREE.Material, tailLenMult = 1.0): THREE.Group => {
    const ribMat = mat.clone();
    ribMat.side = THREE.DoubleSide;
    const bow = new THREE.Group();
    const loopL = radius * 1.65;
    const loopH = radius * 1.24;
    const bandW = radius * 0.72;

    for (const s of [-1, 1]) {
      const tSegs = 22;
      const wSegs = 3;
      const lPos: number[] = [];
      const lIdx: number[] = [];
      for (let it = 0; it <= tSegs; it++) {
        const t = it / tSegs;
        const u = Math.sin(t * Math.PI);
        const cx = s * loopL * Math.pow(u, 0.80);
        const cy = loopH * 0.52 * Math.sin(t * Math.PI * 2) * (0.42 + 0.58 * u);
        const wHalf = bandW * 0.5 * (0.40 + 0.60 * Math.pow(u, 0.6));
        for (let iw = 0; iw <= wSegs; iw++) {
          const wFrac = (iw / wSegs) * 2 - 1;
          // Gently curve loops backward along chest contour (-0.004 * u) so ends hug torso cleanly!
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
      const loopGeo = new THREE.BufferGeometry();
      loopGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
      loopGeo.setIndex(lIdx);
      loopGeo.computeVertexNormals();
      const loopMesh = new THREE.Mesh(loopGeo, ribMat);
      loopMesh.castShadow = true;
      bow.add(loopMesh);

      // Graceful swallowtail V-notched ribbon tail
      const tailShape = new THREE.Shape();
      const tw = radius * 0.30;
      const tl = radius * 1.95 * tailLenMult;
      tailShape.moveTo(-tw * 0.78, 0);
      tailShape.lineTo(tw * 0.78, 0);
      tailShape.lineTo(tw * 1.25, -tl);
      tailShape.lineTo(0, -tl * 0.82);
      tailShape.lineTo(-tw * 1.25, -tl);
      tailShape.closePath();
      const tailMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(tailShape, { depth: 0.0022, bevelEnabled: false }),
        ribMat
      );
      tailMesh.position.set(s * radius * 0.34, -radius * 0.22, -radius * 0.14);
      tailMesh.rotation.z = s * 0.24;
      bow.add(tailMesh);
    }

    // Wrapped center ribbon knot band
    const knot = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.36, radius * 0.36, bandW * 0.62, 12), ribMat);
    knot.rotation.x = Math.PI / 2;
    knot.scale.set(0.92, 1.0, 1.15);
    bow.add(knot);
    return bow;
  };

  if (params.topStyle !== 'none') {
    const garmentGeo = createOrganicTorsoGeometry(
      activeGarmentRings,
      40,
      chestAmt * topChestMult,
      garmentOffset,
      false
    );
    const garmentMesh = new THREE.Mesh(garmentGeo, topMat);
    garmentMesh.castShadow = true;
    garmentMesh.receiveShadow = true;
    topOutfitGroup.add(garmentMesh);
  }

  // Style-specific garment accents
  if (params.topStyle === 'tshirt') {
    // Real casual ribbed crewneck collar showing natural collarbone skin + chest pocket + hem trim!
    const crewRib = new THREE.Mesh(new THREE.TorusGeometry(0.064 * shW, 0.0085, 10, 28), topAccentMat);
    crewRib.rotation.x = Math.PI / 2 + 0.26;
    crewRib.position.set(0, h * 0.905, 0.006);
    crewRib.scale.set(1.14, 0.86, 1.0);
    topOutfitGroup.add(crewRib);

    // Conformal left chest pocket hugging bust/chest slope seamlessly (ZERO floating!)
    addConformalPatch(h * 0.56, h * 0.69, 0.28, 0.60, topAccentMat, 0.0022, 6, 6);

    const hemBand = new THREE.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: -0.016, rx: 0.118 * hipW, zFront: 0.084, zBack: 0.088 },
          { y: 0.016, rx: 0.117 * hipW, zFront: 0.083, zBack: 0.087 },
        ],
        36,
        0,
        garmentOffset + 0.008
      ),
      topAccentMat
    );
    topOutfitGroup.add(hemBand);
  } else if (params.topStyle === 'shirt') {
    // Tailored Dress Shirt / Blouse (ブラウス/シャツ):
    // 1) Real 3D folded pointed collar wrapping neck with crisp angled front collar wings
    // 2) Curved front button placket following chest-to-waist contour + 5 sculpted pearl buttons
    // 3) Sculpted left chest pocket!
    const bustOut = chestAmt * (isChibi ? 0.01 : 0.034);
    const zChest = 0.082 + garmentOffset + bustOut;
    const zNeckFront = 0.056 + garmentOffset;
    const zWaist = 0.068 + garmentOffset;

    // Collar stand + folded outer collar wrap around neck
    const collarStand = new THREE.Mesh(new THREE.CylinderGeometry(0.046 * shW, 0.052 * shW, 0.026, 22), topMat);
    collarStand.position.set(0, h * 0.975, -0.004);
    topOutfitGroup.add(collarStand);

    const collarFold = new THREE.Mesh(new THREE.TorusGeometry(0.054 * shW, 0.011, 10, 24, Math.PI * 1.65), topMat);
    collarFold.rotation.x = Math.PI / 2 + 0.14;
    collarFold.rotation.z = Math.PI * 0.68;
    collarFold.position.set(0, h * 0.96, -0.004);
    collarFold.scale.set(1.08, 0.94, 1);
    topOutfitGroup.add(collarFold);

    // Distinct pointed front dress-shirt collar wings hugging the upper collarbone cleanly!
    for (const side of [-1, 1]) {
      const pWingBase = sampleGarmentSurface(h * 0.945, side * 0.14, topChestMult, 0.0015);
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0);
      wingShape.lineTo(side * 0.040 * shW, -0.008);
      wingShape.lineTo(side * 0.030 * shW, -0.042);
      wingShape.lineTo(side * 0.005, -0.020);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.0045, bevelEnabled: false });
      const wing = new THREE.Mesh(wingGeo, topMat);
      wing.position.set(pWingBase.x, h * 0.962, pWingBase.z - 0.001);
      wing.rotation.y = -side * 0.36;
      wing.rotation.x = 0.04;
      wing.castShadow = true;
      topOutfitGroup.add(wing);
    }

    // Conformal flat front button placket hugging exact shirt surface + flush slope-aligned pearl buttons (ZERO floating gap!)
    const pSegV = 14;
    const plPos: number[] = [];
    const plIdx: number[] = [];
    for (let iv = 0; iv <= pSegV; iv++) {
      const py = THREE.MathUtils.lerp(h * 0.88, h * 0.04, iv / pSegV);
      for (const th of [-0.075, 0.075]) {
        const p = sampleGarmentSurface(py, th, topChestMult, 0.0014);
        plPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < pSegV; iv++) {
      const a = iv * 2;
      plIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const placketGeo = new THREE.BufferGeometry();
    placketGeo.setAttribute('position', new THREE.Float32BufferAttribute(plPos, 3));
    placketGeo.setIndex(plIdx);
    placketGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(placketGeo, topMat));

    const pearlMat = createCharMaterial(params.shading, { color: params.topAccentColor, roughness: 0.28, metalness: 0.15 });
    const btnCount = isChibi ? 4 : 5;
    for (let b = 0; b < btnCount; b++) {
      const t = (b + 0.5) / btnCount;
      const py = THREE.MathUtils.lerp(h * 0.82, h * 0.16, t);
      const pSurf = sampleGarmentSurface(py, 0, topChestMult, 0.0008);
      const pUp = sampleGarmentSurface(py + 0.012, 0, topChestMult, 0.0008);
      const pDn = sampleGarmentSurface(py - 0.012, 0, topChestMult, 0.0008);
      const slopeAngle = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.0042, 10), pearlMat);
      btn.rotation.x = Math.PI / 2 - slopeAngle;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }

    // Conformal left breast shirt pocket + stitched accent top trim hugging chest curvature seamlessly (ZERO floating!)
    addConformalPatch(h * 0.56, h * 0.695, 0.28, 0.60, topMat, 0.0022, 6, 6);
    addConformalPatch(h * 0.675, h * 0.698, 0.275, 0.605, pearlMat, 0.0030, 6, 2);
  } else if (params.topStyle === 'sweater') {
    // Cozy Cable-Knit Ribbed Sweater (ニットセーター):
    // 1) Tactile braided cable-knit & ribbed yarn texture + bumpMap on torso & sleeves!
    // 2) Thick double-folded chunky knit turtleneck collar!
    // 3) Chunky ribbed knit waist cuff!
    const turtleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.052 * shW, 0.058 * shW, 0.042, 24), topMat);
    turtleBase.position.set(0, h * 0.96, -0.004);
    turtleBase.castShadow = true;
    topOutfitGroup.add(turtleBase);

    const turtleFold = new THREE.Mesh(new THREE.TorusGeometry(0.056 * shW, 0.016, 12, 26), topMat);
    turtleFold.rotation.x = Math.PI / 2 + 0.1;
    turtleFold.position.set(0, h * 0.968, -0.004);
    turtleFold.scale.set(1.06, 0.96, 1.25);
    turtleFold.castShadow = true;
    topOutfitGroup.add(turtleFold);

    const hemRings: TorsoRing[] = [
      { y: -0.016, rx: 0.108 * hipW, zFront: 0.077, zBack: 0.081 },
      { y: h * 0.14, rx: 0.112 * hipW, zFront: 0.080, zBack: 0.084 },
    ];
    topOutfitGroup.add(new THREE.Mesh(createOrganicTorsoGeometry(hemRings, 36, 0, garmentOffset + 0.006), topMat));
  } else if (params.topStyle === 'sailor') {
    // Iconic Japanese Anime Sailor Uniform (セーラー服):
    // True continuous body-conforming draped cloth collar wrapping smoothly over neck, shoulders,
    // front V-neckline, AND curved upper-back square sailor flap (ZERO torso clipping, ZERO back armor plate!)
    const collarMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.68,
      side: THREE.DoubleSide,
    });
    const stripeMat = whiteMat;
    const ribbonCol = new THREE.Color(params.topAccentColor).lerp(new THREE.Color('#c81e3a'), 0.62);
    const ribbonMat = createCharMaterial(params.shading, {
      color: `#${ribbonCol.getHexString()}`,
      roughness: 0.52,
    });

    // Helper: inner neckline Y and outer sailor collar hem Y at any azimuth |theta| in [0..PI]
    // theta = 0 is front center, +-PI/2 are shoulders, +-PI is back center!
    const sailorTopY = (absA: number): number => {
      if (absA < Math.PI * 0.36) {
        const u = absA / (Math.PI * 0.36);
        return THREE.MathUtils.lerp(h * 0.635, h * 0.955, Math.pow(u, 0.85));
      }
      return h * 0.955;
    };
    const sailorBotY = (absA: number): number => {
      if (absA < Math.PI * 0.44) {
        // Front V-collar sweeping cleanly up from center chest V-point toward outer shoulder edge
        const u = absA / (Math.PI * 0.44);
        return THREE.MathUtils.lerp(h * 0.575, h * 0.77, Math.pow(u, 0.92));
      }
      if (absA < Math.PI * 0.58) {
        // Smooth cloth corner rounding over the shoulder-blade into the square back flap
        const u = (absA - Math.PI * 0.44) / (Math.PI * 0.14);
        const st = u * u * (3 - 2 * u);
        return THREE.MathUtils.lerp(h * 0.77, h * 0.54, st);
      }
      // Crisp horizontal square sailor back collar draping softly down the upper back!
      return h * 0.54;
    };

    // 1. Conformal White Inner Dickey (当て布) tucked cleanly inside the front V-neckline
    const dSegU = 14;
    const dSegV = 8;
    const dPos: number[] = [];
    const dIdx: number[] = [];
    for (let iv = 0; iv <= dSegV; iv++) {
      const v = iv / dSegV;
      const py = THREE.MathUtils.lerp(h * 0.635, h * 0.955, v);
      const maxA = Math.PI * 0.34 * Math.pow(v, 1.15);
      for (let iu = 0; iu <= dSegU; iu++) {
        const u = iu / dSegU;
        const theta = THREE.MathUtils.lerp(-maxA, maxA, u);
        const p = sampleGarmentSurface(py, theta, 0.88, 0.003);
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
    const dickeyGeo = new THREE.BufferGeometry();
    dickeyGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dickeyGeo.setIndex(dIdx);
    dickeyGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(dickeyGeo, whiteMat));

    // 2. One-Piece Conformal Draped Sailor Collar Shell (front V + shoulders + curved square back flap!)
    const cSegU = 56;
    const cSegV = 12;
    const cPos: number[] = [];
    const cIdx: number[] = [];
    for (let iv = 0; iv <= cSegV; iv++) {
      const v = iv / cSegV;
      for (let iu = 0; iu <= cSegU; iu++) {
        const theta = -Math.PI + (iu / cSegU) * Math.PI * 2;
        const absA = Math.abs(theta);
        const py = THREE.MathUtils.lerp(sailorTopY(absA), sailorBotY(absA), v);
        // Hover cleanly outside torso & outer shoulder sleeve caps (ZERO poke-through, ZERO armor-plate gap!)
        const shClear = Math.pow(Math.sin(absA), 3) * 0.0065;
        const collarOff = 0.0085 + v * 0.003 + shClear;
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
    const collarGeo = new THREE.BufferGeometry();
    collarGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    collarGeo.setIndex(cIdx);
    collarGeo.computeVertexNormals();
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.castShadow = true;
    topOutfitGroup.add(collarMesh);

    // 3. Crisp Conformal White Double-Line Sailor Trim hugging the collar surface 100% flush!
    const buildConformalStripe = (vFrac: number, radius: number) => {
      const pts: THREE.Vector3[] = [];
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const theta = -Math.PI + (i / steps) * Math.PI * 2;
        const absA = Math.abs(theta);
        const py = THREE.MathUtils.lerp(sailorTopY(absA), sailorBotY(absA), vFrac);
        pts.push(sampleGarmentSurface(py, theta, 0.88, 0.0112));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, radius, 6, true),
        stripeMat
      );
      topOutfitGroup.add(tube);
    };
    buildConformalStripe(0.90, 0.0024);
    buildConformalStripe(0.81, 0.0017);

    // 4. Authentic 3D Folded Sailor Ribbon Bow anchored flush right at the front V-point!
    const bowAnchor = sampleGarmentSurface(h * 0.615, 0, 0.88, 0.015);
    const bowUp = sampleGarmentSurface(h * 0.65, 0, 0.88, 0.015);
    const bowDn = sampleGarmentSurface(h * 0.58, 0, 0.88, 0.015);
    const sailorBow = createChestRibbonBow(0.023, ribbonMat, isChibi ? 1.05 : 1.35);
    sailorBow.position.copy(bowAnchor);
    sailorBow.rotation.x = -Math.atan2(bowUp.z - bowDn.z, bowUp.y - bowDn.y);
    topOutfitGroup.add(sailorBow);
  } else if (params.topStyle === 'dress') {
    // Fantasy Mage / One-piece Dress with soft hooded collar & 3D folded front ribbon (Liraciel 4-view accurate!)
    const hoodCollar = new THREE.Mesh(new THREE.TorusGeometry(0.08 * shW, 0.018, 12, 26), topMat);
    hoodCollar.rotation.x = Math.PI / 2 + 0.2;
    hoodCollar.position.set(0, h * 0.88, 0.002);
    hoodCollar.scale.set(1.14, 0.84, 1);
    topOutfitGroup.add(hoodCollar);

    const pDressBow = sampleGarmentSurface(h * 0.80, 0, topChestMult, 0.008);
    const pDressUp = sampleGarmentSurface(h * 0.83, 0, topChestMult, 0.008);
    const pDressDn = sampleGarmentSurface(h * 0.77, 0, topChestMult, 0.008);
    const dressBow = createChestRibbonBow(0.020, topAccentMat, 0.95);
    dressBow.position.copy(pDressBow);
    dressBow.rotation.x = -Math.atan2(pDressUp.z - pDressDn.z, pDressUp.y - pDressDn.y);
    topOutfitGroup.add(dressBow);
  } else if (params.topStyle === 'hoodie') {
    // Authentic Cozy Anime Hoodie (パーカー):
    // 1) Relaxed boxy outer sweatshirt shell (never skin-tight!) + thick ribbed waist hem
    // 2) Unmistakable voluminous 3D draped hood resting behind neck & upper back with visible dark inner opening
    // 3) Thick crossed cowl neck collar + metallic eyelets + clean drawstrings with aglets
    // 4) Real protruding sculpted kangaroo front pocket with angled hand-entry openings!
    const hoodieBoxRings: TorsoRing[] = [
      { y: 0.01, rx: 0.114 * hipW, zFront: 0.082, zBack: 0.086 },
      { y: h * 0.18, rx: 0.112 * Math.max(waistW, hipW * 0.96), zFront: 0.082, zBack: 0.080 },
      { y: h * 0.44, rx: 0.118 * shW, zFront: 0.084, zBack: 0.082, bustBoost: 0.18 },
      { y: h * 0.66, rx: 0.130 * shW, zFront: 0.086, zBack: 0.086, bustBoost: 0.45 },
      { y: h * 0.84, rx: 0.146 * shW, zFront: 0.076, zBack: 0.080 },
      { y: h * 0.94, rx: 0.088 * shW, zFront: 0.062, zBack: 0.064 },
    ];
    const boxyHoodie = new THREE.Mesh(
      createOrganicTorsoGeometry(hoodieBoxRings, 40, chestAmt * 0.45, 0.012, false),
      topMat
    );
    boxyHoodie.castShadow = true;
    boxyHoodie.receiveShadow = true;
    topOutfitGroup.add(boxyHoodie);

    // Cinched soft ribbed hoodie waist cuff (gently narrower than body, subtle tonal shade — NEVER a boxy protruding block!)
    const hoodieRibMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.topColor).lerp(new THREE.Color(params.topAccentColor), 0.16).getHexString()}`,
      roughness: 0.82,
    });
    const hemRings: TorsoRing[] = [
      { y: -0.010, rx: 0.109 * hipW, zFront: 0.080, zBack: 0.084 },
      { y: h * 0.11, rx: 0.112 * hipW, zFront: 0.083, zBack: 0.086 },
    ];
    topOutfitGroup.add(new THREE.Mesh(createOrganicTorsoGeometry(hemRings, 36, 0, 0.017), hoodieRibMat));

    // Voluminous Sculpted Draped Hood resting visibly behind neck & over upper shoulders!
    const hoodGroup = new THREE.Group();
    hoodGroup.position.set(0, h * 0.91, -0.018);
    topOutfitGroup.add(hoodGroup);

    const hS = isChibi ? 0.9 : 1.04;
    // Outer folded hood behind shoulders — automatically flattens neatly when long hair drapes over it!
    const hasLongHair = params.hairStyle === 'long' || params.hairStyle === 'sidewave';
    const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.088 * hS, 24, 18), topMat);
    hoodBack.scale.set(1.22 * shW, (hasLongHair ? 0.48 : 0.66), (hasLongHair ? 0.46 : 0.88));
    hoodBack.position.set(0, -0.016 * hS, (hasLongHair ? -0.036 : -0.054) * hS);
    hoodBack.rotation.x = 0.34;
    hoodBack.castShadow = true;
    hoodGroup.add(hoodBack);

    // Folded hood rim wrapping clearly around the neck sides & front (immediately reads as a hoodie from front!)
    const hoodRim = new THREE.Mesh(new THREE.TorusGeometry(0.072 * shW, 0.022 * hS, 14, 28), topMat);
    hoodRim.rotation.x = Math.PI / 2 + 0.24;
    hoodRim.scale.set(1.16, 1.08, 0.92);
    hoodRim.position.set(0, 0.014 * hS, -0.004);
    hoodRim.castShadow = true;
    hoodGroup.add(hoodRim);

    // Dark recessed hood cavity peeking cleanly inside the collar behind the neck
    const hoodInnerMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.topColor).multiplyScalar(0.45).getHexString()}`,
      roughness: 0.9,
    });
    const hoodCavity = new THREE.Mesh(new THREE.TorusGeometry(0.062 * shW, 0.012 * hS, 10, 24), hoodInnerMat);
    hoodCavity.rotation.x = Math.PI / 2 + 0.22;
    hoodCavity.position.set(0, 0.018 * hS, -0.008);
    hoodGroup.add(hoodCavity);

    // Eyelets + clean hoodie drawstrings with silver aglets
    const bustZ = 0.098 + chestAmt * 0.028;
    for (const side of [-1, 1]) {
      const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.0045, 0.0014, 8, 14), whiteMat);
      eyelet.position.set(side * 0.024, h * 0.87, 0.088);
      topOutfitGroup.add(eyelet);

      const strCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.024, h * 0.87, 0.090),
        new THREE.Vector3(side * 0.028, h * 0.68, bustZ + 0.006),
        new THREE.Vector3(side * 0.025, h * 0.50, bustZ + 0.001),
      ]);
      topOutfitGroup.add(new THREE.Mesh(new THREE.TubeGeometry(strCurve, 12, 0.0038, 8, false), topAccentMat));

      const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0038, 0.014, 8), whiteMat);
      aglet.position.set(side * 0.025, h * 0.49, bustZ + 0.001);
      topOutfitGroup.add(aglet);
    }

    // Subtle sculpted kangaroo pocket in matching hoodie tone (NOT a flat bright sticker!)
    const pocketMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.topColor).lerp(new THREE.Color('#000000'), 0.05).getHexString()}`,
      roughness: 0.80,
    });
    const pTopY = h * 0.34;
    const pBotY = h * 0.115;
    const pFrontZ = 0.094;
    const pocketShape = new THREE.Shape();
    pocketShape.moveTo(-0.054 * waistW, pTopY);
    pocketShape.lineTo(0.054 * waistW, pTopY);
    pocketShape.lineTo(0.084 * hipW, pBotY + 0.018);
    pocketShape.lineTo(0.084 * hipW, pBotY);
    pocketShape.lineTo(-0.084 * hipW, pBotY);
    pocketShape.lineTo(-0.084 * hipW, pBotY + 0.018);
    pocketShape.closePath();

    const pocketGeo = new THREE.ExtrudeGeometry(pocketShape, {
      depth: 0.015,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    const pPos = pocketGeo.attributes.position;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      const pz = pPos.getZ(i);
      const bend = (px * px) * 1.45;
      pPos.setZ(i, pFrontZ - 0.006 - bend + pz);
    }
    pocketGeo.computeVertexNormals();
    const pocketMesh = new THREE.Mesh(pocketGeo, pocketMat);
    pocketMesh.castShadow = true;
    topOutfitGroup.add(pocketMesh);

    // Subtle dark angled hand-entry pocket slits on left & right of kangaroo pocket
    for (const side of [-1, 1]) {
      const slitPts = [
        new THREE.Vector3(side * 0.055 * waistW, pTopY - 0.004, pFrontZ + 0.006),
        new THREE.Vector3(side * 0.082 * hipW, pBotY + 0.020, pFrontZ - 0.004),
      ];
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(slitPts), 6, 0.0026, 6, false), hoodInnerMat)
      );
    }
  } else if (params.topStyle === 'blazer') {
    // Tailored Japanese Anime School / Business Blazer (ブレザー):
    // Every piece (white dress shirt V, collar tips, tie/ribbon, notched lapels, buttons, pockets)
    // strictly conforms to sampleGarmentSurface so NOTHING floats when viewed from 90° side profile!
    const thetaFromX = (px: number, py: number) => {
      const pRef = sampleGarmentSurface(py, Math.PI * 0.5, topChestMult, 0);
      return Math.asin(THREE.MathUtils.clamp(px / Math.max(0.03, Math.abs(pRef.x)), -0.92, 0.92));
    };

    // 1. Conformal Crisp White Inner Dress Shirt V-Front (only +2.2mm proud of torso surface!)
    const sSegU = 10;
    const sSegV = 12;
    const sPos: number[] = [];
    const sIdx: number[] = [];
    for (let iv = 0; iv <= sSegV; iv++) {
      const v = iv / sSegV;
      const py = THREE.MathUtils.lerp(h * 0.48, h * 0.96, v);
      const halfA = v < 0.55 ? THREE.MathUtils.lerp(0.02, 0.36, v / 0.55) : THREE.MathUtils.lerp(0.36, 0.46, (v - 0.55) / 0.45);
      for (let iu = 0; iu <= sSegU; iu++) {
        const theta = THREE.MathUtils.lerp(-halfA, halfA, iu / sSegU);
        const p = sampleGarmentSurface(py, theta, topChestMult, 0.0022);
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
    const shirtGeo = new THREE.BufferGeometry();
    shirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    shirtGeo.setIndex(sIdx);
    shirtGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(shirtGeo, whiteMat));

    // Crisp White Dress Shirt Collar hugging neck base + flush slope-aligned front collar tips!
    const shirtCollar = new THREE.Mesh(new THREE.TorusGeometry(0.048 * shW, 0.008, 10, 24), whiteMat);
    shirtCollar.rotation.x = Math.PI / 2 + 0.14;
    shirtCollar.position.set(0, h * 0.955, -0.003);
    topOutfitGroup.add(shirtCollar);
    for (const side of [-1, 1]) {
      const pTip = sampleGarmentSurface(h * 0.915, side * 0.24, topChestMult, 0.0038);
      const pTipUp = sampleGarmentSurface(h * 0.94, side * 0.24, topChestMult, 0.0038);
      const pTipDn = sampleGarmentSurface(h * 0.89, side * 0.24, topChestMult, 0.0038);
      const tipPitch = Math.atan2(pTipUp.z - pTipDn.z, pTipUp.y - pTipDn.y);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.024 * shW, 0.024, 0.005), whiteMat);
      tip.position.copy(pTip);
      tip.rotation.x = -tipPitch;
      tip.rotation.z = side * 0.44;
      tip.rotation.y = -side * 0.24;
      topOutfitGroup.add(tip);
    }

    // 2. Necktie (male) or Crisp School Ribbon Bow (female) sitting FLUSH on the white shirt!
    if (isMale) {
      const pKnot = sampleGarmentSurface(h * 0.885, 0, topChestMult, 0.006);
      const knot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.009), topAccentMat);
      knot.position.copy(pKnot);
      topOutfitGroup.add(knot);

      const tSegV = 12;
      const tPos: number[] = [];
      const tIdx: number[] = [];
      for (let iv = 0; iv <= tSegV; iv++) {
        const v = iv / tSegV;
        const py = THREE.MathUtils.lerp(h * 0.88, h * 0.48, v);
        const halfA = v < 0.82 ? THREE.MathUtils.lerp(0.06, 0.13, v / 0.82) : THREE.MathUtils.lerp(0.13, 0.005, (v - 0.82) / 0.18);
        for (const th of [-halfA, halfA]) {
          const p = sampleGarmentSurface(py, th, topChestMult, 0.0055);
          tPos.push(p.x, p.y, p.z);
        }
      }
      for (let iv = 0; iv < tSegV; iv++) {
        const a = iv * 2;
        tIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
      const tieGeo = new THREE.BufferGeometry();
      tieGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
      tieGeo.setIndex(tIdx);
      tieGeo.computeVertexNormals();
      topOutfitGroup.add(new THREE.Mesh(tieGeo, topAccentMat));
    } else {
      const pRib = sampleGarmentSurface(h * 0.85, 0, topChestMult, 0.009);
      const pRibUp = sampleGarmentSurface(h * 0.88, 0, topChestMult, 0.009);
      const pRibDn = sampleGarmentSurface(h * 0.82, 0, topChestMult, 0.009);
      const blazerBow = createChestRibbonBow(0.019, topAccentMat, 0.95);
      blazerBow.position.copy(pRib);
      blazerBow.rotation.x = -Math.atan2(pRibUp.z - pRibDn.z, pRibUp.y - pRibDn.y);
      topOutfitGroup.add(blazerBow);
    }

    // 3. Structured Tailored Blazer Lapels strictly conforming to sampleGarmentSurface (ZERO side-view floating!)
    const lapelMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.topColor).lerp(new THREE.Color('#000000'), 0.08).getHexString()}`,
      roughness: 0.66,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const lapelShape = new THREE.Shape();
      lapelShape.moveTo(side * 0.044 * shW, h * 0.95); // collar neck edge
      lapelShape.lineTo(side * 0.072 * shW, h * 0.87); // lapel outer shoulder
      lapelShape.lineTo(side * 0.066 * shW, h * 0.66); // outer notched lapel edge
      lapelShape.lineTo(side * 0.004, h * 0.45);       // meets center button closure!
      lapelShape.lineTo(side * 0.038 * shW, h * 0.72); // inner V edge beside white shirt
      lapelShape.closePath();

      const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, { depth: 0.0045, bevelEnabled: false });
      const lPos = lapelGeo.attributes.position;
      for (let i = 0; i < lPos.count; i++) {
        const px = lPos.getX(i);
        const py = lPos.getY(i);
        const pz = lPos.getZ(i);
        const th = thetaFromX(px, py);
        const pSurf = sampleGarmentSurface(py, th, topChestMult, 0.0022);
        lPos.setXYZ(i, pSurf.x, py, pSurf.z + pz);
      }
      lapelGeo.computeVertexNormals();
      const lapelMesh = new THREE.Mesh(lapelGeo, lapelMat);
      lapelMesh.castShadow = true;
      topOutfitGroup.add(lapelMesh);
    }

    // Center blazer front closure placket & 2 flush slope-aligned metallic brass buttons!
    const bPlPos: number[] = [];
    const bPlIdx: number[] = [];
    for (let iv = 0; iv <= 8; iv++) {
      const py = THREE.MathUtils.lerp(h * 0.44, h * 0.02, iv / 8);
      for (const th of [-0.06, 0.06]) {
        const p = sampleGarmentSurface(py, th, topChestMult, 0.0014);
        bPlPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < 8; iv++) {
      const a = iv * 2;
      bPlIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const bPlGeo = new THREE.BufferGeometry();
    bPlGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPlPos, 3));
    bPlGeo.setIndex(bPlIdx);
    bPlGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(bPlGeo, lapelMat));

    for (let b = 0; b < 2; b++) {
      const py = h * (0.40 - b * 0.14);
      const pSurf = sampleGarmentSurface(py, 0.03, topChestMult, 0.001);
      const pUp = sampleGarmentSurface(py + 0.012, 0.03, topChestMult, 0.001);
      const pDn = sampleGarmentSurface(py - 0.012, 0.03, topChestMult, 0.001);
      const slopeAngle = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.005, 12), goldMat);
      btn.rotation.x = Math.PI / 2 - slopeAngle;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }

    // Conformal left breast welt pocket + hip flap pockets hugging torso surface seamlessly (ZERO floating!)
    addConformalPatch(h * 0.625, h * 0.655, 0.32, 0.64, topAccentMat, 0.0024, 6, 2);
    for (const side of [-1, 1]) {
      addConformalPatch(
        h * 0.12,
        h * 0.165,
        side > 0 ? 0.44 : -0.84,
        side > 0 ? 0.84 : -0.44,
        lapelMat,
        0.0026,
        6,
        2
      );
    }

    // Tailored flared blazer lower jacket skirt (auto-clears flared skirts cleanly so pleats NEVER intersect!)
    const wearingSkirt =
      params.bottomStyle === 'miniSkirt' ||
      params.bottomStyle === 'skirt' ||
      params.bottomStyle === 'kneeSocksSkirt' ||
      params.bottomStyle === 'longSkirt';
    const skirtClear = wearingSkirt ? 0.022 : 0;
    const hemGeo = createPleatedSkirtGeometry(
      0.108 * waistW + garmentOffset + skirtClear * 0.4,
      0.126 * hipW + garmentOffset + skirtClear,
      0.140 * hipW + garmentOffset + skirtClear * 1.35,
      0.042,
      -0.068 * (isChibi ? 0.65 : 1),
      0
    );
    topOutfitGroup.add(new THREE.Mesh(hemGeo, topMat));
  } else if (params.topStyle === 'tunic') {
    // Only add tunic's built-in belt when no waist-belt body accessory is equipped (prevents double belts!)
    const hasEquippedWaistBelt =
      params.bodyAccessory === 'pouchBelt' ||
      params.bodyAccessory === 'travelerBag' ||
      params.bodyAccessory === 'adventurerGear';
    if (!hasEquippedWaistBelt) {
      const beltGeo = createOrganicTorsoGeometry(
        [
          { y: h * 0.08, rx: 0.097 * waistW, zFront: 0.07, zBack: 0.07 },
          { y: h * 0.2, rx: 0.093 * waistW, zFront: 0.068, zBack: 0.068 },
        ],
        32,
        0,
        garmentOffset + 0.004
      );
      topOutfitGroup.add(new THREE.Mesh(beltGeo, leatherMat));

      const pTunicBuckle = sampleGarmentSurface(h * 0.14, 0, topChestMult, 0.006);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, 0.010), goldMat);
      buckle.position.copy(pTunicBuckle);
      topOutfitGroup.add(buckle);
    }

    // Tuck tunic cleanly at the belt when wearing a flared skirt so tunic hem NEVER pokes patches through the skirt!
    const wearingSkirt =
      params.bottomStyle === 'miniSkirt' ||
      params.bottomStyle === 'skirt' ||
      params.bottomStyle === 'kneeSocksSkirt' ||
      params.bottomStyle === 'longSkirt';
    if (!wearingSkirt) {
      const tunicSkirt = createPleatedSkirtGeometry(
        0.106 * waistW + garmentOffset + 0.008,
        0.138 * hipW + garmentOffset + 0.012,
        0.164 * hipW + garmentOffset + 0.014,
        h * 0.09,
        -0.14 * (isChibi ? 0.65 : 1),
        8
      );
      topOutfitGroup.add(new THREE.Mesh(tunicSkirt, topMat));
    }

    const mantle = new THREE.Mesh(new THREE.TorusGeometry(0.068 * shW, 0.014, 10, 26), topAccentMat);
    mantle.rotation.x = Math.PI / 2 + 0.14;
    mantle.position.set(0, h * 0.95, -0.002);
    mantle.scale.set(1.16, 0.85, 1);
    topOutfitGroup.add(mantle);

    // Classic RPG Hero Shoulder Shawl / Collar Mantle (crisp pointed upper-back V-drape, NOT a boxy full-back patch!)
    const capeMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const tSegU = 28;
    const tSegV = 8;
    const tPos: number[] = [];
    const tIdx: number[] = [];
    for (let iv = 0; iv <= tSegV; iv++) {
      const v = iv / tSegV;
      for (let iu = 0; iu <= tSegU; iu++) {
        const u = iu / tSegU;
        const theta = -Math.PI + u * Math.PI * 2;
        const absA = Math.abs(theta);
        const backPeak = Math.pow(absA / Math.PI, 1.5);
        // Short clean collar over chest/shoulders tapering into a graceful hero shawl V-point on the upper back
        const yTop = h * 0.955;
        const yBot = THREE.MathUtils.lerp(h * 0.855, h * 0.66, backPeak);
        const py = THREE.MathUtils.lerp(yTop, yBot, v);
        const p = sampleGarmentSurface(py, theta, topChestMult, 0.0085 + v * 0.003);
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
    const capeGeo = new THREE.BufferGeometry();
    capeGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    capeGeo.setIndex(tIdx);
    capeGeo.computeVertexNormals();
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.castShadow = true;
    topOutfitGroup.add(cape);
  } else if (params.topStyle === 'cloak') {
    // Adventurer Hooded Travel Cloak + Inner Cream Laced Tunic + Open Leather Vest (matches Eva 4-view!)
    const cloakMat = createCharMaterial(params.shading, {
      color: params.topColor,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const cloakTrimMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.66,
    });
    const innerTunicMat = createCharMaterial(params.shading, {
      color: '#dfd0b8',
      roughness: 0.80,
    });

    if (isMale) {
      // Adventurer inner cream laced linen shirt for male (like Eva!) strictly conforming to exact chest contour!
      const uSegs = 12;
      const vSegs = 12;
      const tPos: number[] = [];
      const tIdx: number[] = [];
      for (let iv = 0; iv <= vSegs; iv++) {
        const v = iv / vSegs;
        const py = THREE.MathUtils.lerp(h * 0.16, h * 0.86, v);
        const halfA = THREE.MathUtils.lerp(0.42, 0.34, v);
        for (let iu = 0; iu <= uSegs; iu++) {
          const theta = THREE.MathUtils.lerp(-halfA, halfA, iu / uSegs);
          const p = sampleGarmentSurface(py, theta, topChestMult, 0.0022);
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
      const tunicGeo = new THREE.BufferGeometry();
      tunicGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
      tunicGeo.setIndex(tIdx);
      tunicGeo.computeVertexNormals();
      topOutfitGroup.add(new THREE.Mesh(tunicGeo, innerTunicMat));

      // Flush lacing cords seated directly ON the conformal chest surface (ZERO floating lines from side profile!)
      for (let l = 0; l < 3; l++) {
        const ly = h * (0.78 - l * 0.075);
        const pL = sampleGarmentSurface(ly + (l % 2 === 0 ? 0.004 : -0.004), -0.14, topChestMult, 0.0032);
        const pM = sampleGarmentSurface(ly, 0, topChestMult, 0.0038);
        const pR = sampleGarmentSurface(ly + (l % 2 === 0 ? -0.004 : 0.004), 0.14, topChestMult, 0.0032);
        const laceMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3([pL, pM, pR]), 8, 0.0022, 6, false),
          cloakTrimMat
        );
        topOutfitGroup.add(laceMesh);
      }
    } else {
      // Authentic 3D folded mage cloak throat clasp ribbon bow on female anchored flush along exact chest slope!
      const bowAnchor = sampleGarmentSurface(h * 0.84, 0, topChestMult, 0.008);
      const bowUp = sampleGarmentSurface(h * 0.87, 0, topChestMult, 0.008);
      const bowDn = sampleGarmentSurface(h * 0.81, 0, topChestMult, 0.008);
      const cloakBow = createChestRibbonBow(0.021, cloakTrimMat, 1.0);
      cloakBow.position.copy(bowAnchor);
      cloakBow.rotation.x = -Math.atan2(bowUp.z - bowDn.z, bowUp.y - bowDn.y);
      topOutfitGroup.add(cloakBow);
    }

    // Soft draped hood & cowl — flattens neatly against upper back when long hair rests over it!
    const hasLongHairCloak = params.hairStyle === 'long' || params.hairStyle === 'sidewave';
    const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.088 * (isChibi ? 0.9 : 1), 22, 16), cloakMat);
    hoodBack.scale.set(1.20 * shW, hasLongHairCloak ? 0.44 : 0.56, hasLongHairCloak ? 0.44 : 0.82);
    hoodBack.position.set(0, h * 0.92, hasLongHairCloak ? -0.032 : -0.048);
    hoodBack.rotation.x = 0.24;
    topOutfitGroup.add(hoodBack);

    const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.082 * shW, 0.023, 12, 28), cloakMat);
    cowl.rotation.x = Math.PI / 2 + 0.18;
    cowl.position.set(0, h * 0.91, -0.002);
    cowl.scale.set(1.14, 0.90, 1);
    topOutfitGroup.add(cowl);

    // Sweeping weathered open-front traveler cloak draping over shoulders down toward boots!
    const cloakLen = isChibi ? h + thighLen + shinLen * 0.72 : h + thighLen + shinLen * 0.62;
    const cloakGeo = new THREE.CylinderGeometry(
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
    const cloakMesh = new THREE.Mesh(cloakGeo, cloakMat);
    cloakMesh.position.set(0, h * 0.91 - cloakLen * 0.5, -0.012);
    cloakMesh.castShadow = true;
    cloakMesh.receiveShadow = true;
    topOutfitGroup.add(cloakMesh);
  } else if (params.topStyle === 'cardigan') {
    // School Knit Cardigan (スクールカーディガン): V-neck over white collared shirt + ribbon/tie + flush buttons!
    const vSegV = 12;
    const vPos: number[] = [];
    const vIdx: number[] = [];
    for (let iv = 0; iv <= vSegV; iv++) {
      const f = iv / vSegV;
      const py = THREE.MathUtils.lerp(h * 0.56, h * 0.96, f);
      const halfTh = THREE.MathUtils.lerp(0.02, 0.34, Math.pow(f, 0.88));
      for (let iu = 0; iu <= 6; iu++) {
        const th = THREE.MathUtils.lerp(-halfTh, halfTh, iu / 6);
        const p = sampleGarmentSurface(py, th, topChestMult, 0.0018);
        vPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < vSegV; iv++) {
      for (let iu = 0; iu < 6; iu++) {
        const a = iv * 7 + iu;
        vIdx.push(a, a + 1, a + 8, a, a + 8, a + 7);
      }
    }
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute('position', new THREE.Float32BufferAttribute(vPos, 3));
    vGeo.setIndex(vIdx);
    vGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(vGeo, whiteMat));

    // White dress collar ring + crisp V-neck cardigan trim edges
    const shirtCollar = new THREE.Mesh(new THREE.TorusGeometry(0.050 * shW, 0.009, 8, 22), whiteMat);
    shirtCollar.rotation.x = Math.PI / 2 + 0.14;
    shirtCollar.position.set(0, h * 0.96, -0.004);
    topOutfitGroup.add(shirtCollar);

    for (const side of [-1, 1]) {
      const edgePts: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) {
        const f = k / 10;
        const py = THREE.MathUtils.lerp(h * 0.56, h * 0.955, f);
        const th = side * THREE.MathUtils.lerp(0.03, 0.35, Math.pow(f, 0.88));
        edgePts.push(sampleGarmentSurface(py, th, topChestMult, 0.0038));
      }
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts), 14, 0.0048, 6, false), topAccentMat)
      );
    }

    // Chest bow (female) or conformal tie (male)
    if (isMale) {
      const tiePts: THREE.Vector3[] = [];
      for (let k = 0; k <= 8; k++) {
        const py = THREE.MathUtils.lerp(h * 0.91, h * 0.56, k / 8);
        tiePts.push(sampleGarmentSurface(py, 0, topChestMult, 0.0042));
      }
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tiePts), 12, 0.009, 6, false), topAccentMat)
      );
    } else {
      const pBow = sampleGarmentSurface(h * 0.84, 0, topChestMult, 0.0055);
      const bow = createChestRibbonBow(0.023, topAccentMat, 0.85);
      bow.position.copy(pBow);
      topOutfitGroup.add(bow);
    }

    // 4 slope-aligned cardigan buttons below V-point
    for (let b = 0; b < 4; b++) {
      const py = THREE.MathUtils.lerp(h * 0.50, h * 0.14, b / 3);
      const pSurf = sampleGarmentSurface(py, 0, topChestMult, 0.002);
      const pUp = sampleGarmentSurface(py + 0.012, 0, topChestMult, 0.002);
      const pDn = sampleGarmentSurface(py - 0.012, 0, topChestMult, 0.002);
      const slope = Math.atan2(pUp.z - pDn.z, pUp.y - pDn.y);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 10), goldMat);
      btn.rotation.x = Math.PI / 2 - slope;
      btn.position.copy(pSurf);
      topOutfitGroup.add(btn);
    }
  } else if (params.topStyle === 'jacket') {
    // Open-front Riders / Street Zip Jacket (ライダース / ジャンパー): inner contrasting tee + standing collar + metallic zip!
    const silverMat = createCharMaterial(params.shading, { color: '#d4dce8', roughness: 0.22, metalness: 0.82 });
    const innerMat = createCharMaterial(params.shading, { color: params.topAccentColor, roughness: 0.72 });

    // Conformal inner shirt center strip visible between open jacket lapels
    addConformalPatch(h * 0.06, h * 0.93, -0.22, 0.22, innerMat, 0.0014, 8, 12);

    // Standing biker collar wrapping neck with front opening
    const standCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056 * shW, 0.062 * shW, 0.036, 22, 1, true, Math.PI * 0.22, Math.PI * 1.56),
      topMat
    );
    standCollar.position.set(0, h * 0.96, -0.004);
    standCollar.material = topMat.clone();
    (standCollar.material as THREE.Material).side = THREE.DoubleSide;
    topOutfitGroup.add(standCollar);

    // Twin conformal metallic zipper tracks & lapel ridges along open front
    for (const side of [-1, 1]) {
      const zipPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        const py = THREE.MathUtils.lerp(h * 0.06, h * 0.93, f);
        const th = side * (0.22 + (f > 0.78 ? (f - 0.78) * 0.55 : 0));
        zipPts.push(sampleGarmentSurface(py, th, topChestMult, 0.0045));
      }
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zipPts), 18, 0.0038, 6, false), silverMat)
      );
    }
    // Conformal chest zip pocket
    addConformalPatch(h * 0.62, h * 0.645, 0.34, 0.64, silverMat, 0.003, 6, 2);
  } else if (params.topStyle === 'maid') {
    // Classic Anime Maid Blouse (メイド服トップス): Peter Pan collar + ruffled white apron bib + chest & back bows!
    const peterPan = new THREE.Mesh(new THREE.TorusGeometry(0.056 * shW, 0.011, 10, 26), whiteMat);
    peterPan.rotation.x = Math.PI / 2 + 0.22;
    peterPan.position.set(0, h * 0.93, 0.004);
    peterPan.scale.set(1.16, 0.92, 0.68);
    topOutfitGroup.add(peterPan);

    // Conformal white front maid apron bib hugging bust & torso cleanly!
    addConformalPatch(h * 0.08, h * 0.76, -0.34, 0.34, whiteMat, 0.0026, 8, 10);
    // Ruffled side shoulder apron straps running over both shoulders front-to-back!
    for (const side of [-1, 1]) {
      const strapPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 16; k++) {
        const s = k / 16;
        const py = THREE.MathUtils.lerp(h * 0.14, h * 0.93, Math.sin(s * Math.PI));
        const th = side * THREE.MathUtils.lerp(0.35, Math.PI - 0.38, s);
        strapPts.push(sampleGarmentSurface(py, th, topChestMult, 0.0046));
      }
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts), 22, 0.0075, 8, false), whiteMat)
      );
    }
    // Crisp chest ribbon bow + big white back waist bow!
    const pMaidBow = sampleGarmentSurface(h * 0.84, 0, topChestMult, 0.006);
    const maidBow = createChestRibbonBow(0.025, topAccentMat, 0.95);
    maidBow.position.copy(pMaidBow);
    topOutfitGroup.add(maidBow);

    const pBackBow = sampleGarmentSurface(h * 0.14, Math.PI, topChestMult, 0.014);
    const backBow = createChestRibbonBow(0.042, whiteMat, 1.35);
    backBow.position.copy(pBackBow);
    backBow.rotation.y = Math.PI;
    topOutfitGroup.add(backBow);
  } else if (params.topStyle === 'kimono') {
    // Traditional Japanese Kimono (着物 / 振袖): crossed Y-collar (右前) + inner 重ね襟 + conformal obi sash & back knot!
    for (const side of [-1, 1]) {
      const collarPts: THREE.Vector3[] = [];
      const innerPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 12; k++) {
        const f = k / 12;
        const py = THREE.MathUtils.lerp(h * 0.34, h * 0.96, f);
        const th = side > 0
          ? THREE.MathUtils.lerp(-0.18, 0.38, Math.pow(f, 0.85))
          : THREE.MathUtils.lerp(0.14, -0.38, Math.pow(f, 0.85));
        const extra = side > 0 ? 0.0048 : 0.0036;
        collarPts.push(sampleGarmentSurface(py, th, topChestMult, extra));
        innerPts.push(sampleGarmentSurface(py, th * 0.84, topChestMult, extra - 0.0008));
      }
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(collarPts), 16, 0.0095, 8, false), topAccentMat)
      );
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(innerPts), 16, 0.0065, 8, false), whiteMat)
      );
    }

    // Back kimono collar band (衣紋) wrapping gracefully behind the neck
    const backColPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 14; k++) {
      const th = THREE.MathUtils.lerp(0.38, Math.PI * 2 - 0.38, k / 14);
      backColPts.push(sampleGarmentSurface(h * 0.94, th, topChestMult, 0.0055));
    }
    topOutfitGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(backColPts), 18, 0.009, 8, false), topAccentMat)
    );

    // Wide conformal Obi sash (帯) wrapping waist + Obijime cord + sculpted back Obi drum/bow!
    const obiBot = h * 0.05;
    const obiTop = h * 0.36;
    const obiSegU = 36;
    const obiPos: number[] = [];
    const obiIdx: number[] = [];
    for (let iv = 0; iv <= 4; iv++) {
      const py = THREE.MathUtils.lerp(obiBot, obiTop, iv / 4);
      for (let iu = 0; iu <= obiSegU; iu++) {
        const th = (iu / obiSegU) * Math.PI * 2;
        const p = sampleGarmentSurface(py, th, topChestMult, 0.0075);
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
    const obiGeo = new THREE.BufferGeometry();
    obiGeo.setAttribute('position', new THREE.Float32BufferAttribute(obiPos, 3));
    obiGeo.setIndex(obiIdx);
    obiGeo.computeVertexNormals();
    topOutfitGroup.add(new THREE.Mesh(obiGeo, topAccentMat));

    // Obijime silk cord around middle of Obi
    const cordPts: THREE.Vector3[] = [];
    for (let iu = 0; iu <= 32; iu++) {
      cordPts.push(sampleGarmentSurface((obiBot + obiTop) * 0.5, (iu / 32) * Math.PI * 2, topChestMult, 0.0115));
    }
    topOutfitGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPts, true), 36, 0.004, 6, true), goldMat)
    );

    // Back Obi musubi (帯結び)
    const pObiBack = sampleGarmentSurface((obiBot + obiTop) * 0.5, Math.PI, topChestMult, 0.022);
    const obiKnot = isMale
      ? new THREE.Mesh(new THREE.BoxGeometry(0.085 * waistW, 0.068, 0.028), topAccentMat)
      : createChestRibbonBow(0.048, topAccentMat, 1.25);
    obiKnot.position.copy(pObiBack);
    if (!isMale) obiKnot.rotation.y = Math.PI;
    topOutfitGroup.add(obiKnot);
  } else if (params.topStyle === 'china') {
    // Traditional Mandarin / Kung-Fu Top (チャイナドレス / カンフー): standing collar + diagonal gold trim + frog clasps!
    const standCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.049 * shW, 0.055 * shW, 0.032, 24), topMat);
    standCollar.position.set(0, h * 0.96, -0.004);
    topOutfitGroup.add(standCollar);

    const collarRim = new THREE.Mesh(new THREE.TorusGeometry(0.050 * shW, 0.0038, 8, 24), goldMat);
    collarRim.rotation.x = Math.PI / 2;
    collarRim.position.set(0, h * 0.995, -0.004);
    topOutfitGroup.add(collarRim);

    // Conformal diagonal Mandarin curve across upper chest down right side
    const diagPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 12; k++) {
      const f = k / 12;
      const py = f < 0.45
        ? THREE.MathUtils.lerp(h * 0.92, h * 0.72, f / 0.45)
        : THREE.MathUtils.lerp(h * 0.72, h * 0.08, (f - 0.45) / 0.55);
      const th = f < 0.45
        ? THREE.MathUtils.lerp(0.0, 0.62, Math.pow(f / 0.45, 0.85))
        : 0.62;
      diagPts.push(sampleGarmentSurface(py, th, topChestMult, 0.0035));
    }
    topOutfitGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(diagPts), 20, 0.0038, 6, false), topAccentMat)
    );

    // 4 Golden Mandarin frog-button clasps strictly flush along diagonal placket!
    const frogFracs = [0.08, 0.26, 0.44, 0.68];
    for (const f of frogFracs) {
      const py = f < 0.45
        ? THREE.MathUtils.lerp(h * 0.92, h * 0.72, f / 0.45)
        : THREE.MathUtils.lerp(h * 0.72, h * 0.08, (f - 0.45) / 0.55);
      const th = f < 0.45 ? THREE.MathUtils.lerp(0.0, 0.62, Math.pow(f / 0.45, 0.85)) : 0.62;
      const pFrog = sampleGarmentSurface(py, th, topChestMult, 0.0052);
      const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.0028, 0.016, 4, 8), goldMat);
      bar.rotation.z = Math.PI / 2;
      bar.rotation.y = th;
      bar.position.copy(pFrog);
      topOutfitGroup.add(bar);
    }
  } else if (params.topStyle === 'armor') {
    // Fantasy JRPG Knight Cuirass & Pauldrons (騎士の胸当て鎧): contoured metallic chestplate + shoulder armor + gold crest!
    const steelMat = createCharMaterial(params.shading, {
      color: params.topColor,
      roughness: 0.24,
      metalness: 0.78,
      side: THREE.DoubleSide,
    });
    const trimMetalMat = createCharMaterial(params.shading, {
      color: params.topAccentColor,
      roughness: 0.22,
      metalness: 0.85,
      side: THREE.DoubleSide,
    });

    // Conformal sculpted upper chestplate & backplate cuirass
    addConformalPatch(h * 0.34, h * 0.88, -Math.PI * 0.48, Math.PI * 0.48, steelMat, 0.0055, 16, 10);
    addConformalPatch(h * 0.34, h * 0.88, Math.PI * 0.52, Math.PI * 1.48, steelMat, 0.0055, 16, 10);
    // Gold gorget neck trim + V-crest filigree on chest
    const gorgetPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 18; k++) {
      gorgetPts.push(sampleGarmentSurface(h * 0.89, -Math.PI * 0.48 + (k / 18) * Math.PI * 0.96, topChestMult, 0.0075));
    }
    topOutfitGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gorgetPts), 22, 0.0055, 8, false), trimMetalMat)
    );

    for (const side of [-1, 1]) {
      const crestPts = [
        sampleGarmentSurface(h * 0.56, 0, topChestMult, 0.008),
        sampleGarmentSurface(h * 0.66, side * 0.22, topChestMult, 0.008),
        sampleGarmentSurface(h * 0.78, side * 0.42, topChestMult, 0.008),
      ];
      topOutfitGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(crestPts), 12, 0.0045, 6, false), trimMetalMat)
      );

      // Sculpted layered metallic shoulder pauldrons (肩当て)
      const pPauldron = sampleGarmentSurface(h * 0.84, side * Math.PI * 0.50, topChestMult, 0.016);
      const pauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.056 * shW, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
        steelMat
      );
      pauldron.scale.set(1.08, 0.82, 1.12);
      pauldron.position.set(pPauldron.x + side * 0.012, pPauldron.y + 0.010, -0.004);
      pauldron.rotation.z = -side * 0.42;
      pauldron.castShadow = true;
      topOutfitGroup.add(pauldron);

      const pauldronRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.055 * shW, 0.0042, 8, 22, Math.PI * 1.1),
        trimMetalMat
      );
      pauldronRim.position.copy(pauldron.position);
      pauldronRim.rotation.x = Math.PI / 2;
      pauldronRim.rotation.y = side * 0.42;
      topOutfitGroup.add(pauldronRim);
    }

    // Armored waist fauld band
    addConformalPatch(h * 0.06, h * 0.24, -Math.PI, Math.PI, trimMetalMat, 0.005, 24, 3);
  }

  // 2.5 Body Accessories (Traveler Bag / Adventurer Gear / Pouch Belt / Cape / Scarf / Angel Wings!)
  if (params.bodyAccessory === 'scarf') {
    // Cozy Knit Wrapped Scarf (マフラー) with conformal front-draping tail!
    const scarfMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || params.accessoryColor,
      roughness: 0.86,
    });
    const wrap1 = new THREE.Mesh(new THREE.TorusGeometry(0.062 * shW, 0.018, 12, 28), scarfMat);
    wrap1.rotation.x = Math.PI / 2 + 0.14;
    wrap1.position.set(0, h * 0.945, 0.002);
    wrap1.scale.set(1.12, 1.0, 1.15);
    wrap1.castShadow = true;
    torso.add(wrap1);

    const wrap2 = new THREE.Mesh(new THREE.TorusGeometry(0.068 * shW, 0.016, 12, 28), scarfMat);
    wrap2.rotation.x = Math.PI / 2 + 0.22;
    wrap2.position.set(0, h * 0.895, 0.006);
    wrap2.scale.set(1.15, 0.98, 1.05);
    wrap2.castShadow = true;
    torso.add(wrap2);

    // Conformal draped front scarf tail hugging bust & chest cleanly
    const tSegV = 12;
    const tPos: number[] = [];
    const tIdx: number[] = [];
    for (let iv = 0; iv <= tSegV; iv++) {
      const f = iv / tSegV;
      const py = THREE.MathUtils.lerp(h * 0.88, h * 0.22, f);
      const thMid = 0.24 + Math.sin(f * Math.PI * 0.8) * 0.06;
      const halfW = THREE.MathUtils.lerp(0.14, 0.18, f);
      for (let iu = 0; iu <= 4; iu++) {
        const th = THREE.MathUtils.lerp(thMid - halfW, thMid + halfW, iu / 4);
        const p = sampleGarmentSurface(py, th, topChestMult, 0.012 + Math.sin(f * Math.PI) * 0.003);
        tPos.push(p.x, p.y, p.z);
      }
    }
    for (let iv = 0; iv < tSegV; iv++) {
      for (let iu = 0; iu < 4; iu++) {
        const a = iv * 5 + iu;
        tIdx.push(a, a + 1, a + 6, a, a + 6, a + 5);
      }
    }
    const tailGeo = new THREE.BufferGeometry();
    tailGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    tailGeo.setIndex(tIdx);
    tailGeo.computeVertexNormals();
    const tailMat = scarfMat.clone();
    tailMat.side = THREE.DoubleSide;
    torso.add(new THREE.Mesh(tailGeo, tailMat));
  } else if (params.bodyAccessory === 'angelWings') {
    // Graceful Sculpted Layered Angel Wings (天使の羽) anchored cleanly behind the shoulder blades!
    const wingMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || '#f8fafc',
      roughness: 0.48,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const wScale = isChibi ? 0.72 : 1.0;
    const pWingRoot = sampleGarmentSurface(h * 0.74, Math.PI, topChestMult, 0.010);

    for (const side of [-1, 1]) {
      const wingGroup = new THREE.Group();
      wingGroup.position.set(side * 0.032 * shW, pWingRoot.y, pWingRoot.z - 0.006);
      wingGroup.rotation.order = 'YXZ';
      wingGroup.rotation.set(0.08, -side * 0.36, -side * 0.12);
      torso.add(wingGroup);

      // 3 overlapping feathered tiers (primary outer feathers, mid coverts, inner downy base)
      const tiers = [
        { count: 7, lenBase: 0.28, lenStep: -0.022, w: 0.026, yOff: 0.04, zOff: 0.0, angStart: 0.48, angEnd: -0.95 },
        { count: 6, lenBase: 0.21, lenStep: -0.016, w: 0.024, yOff: 0.02, zOff: 0.010, angStart: 0.38, angEnd: -0.82 },
        { count: 5, lenBase: 0.14, lenStep: -0.010, w: 0.022, yOff: 0.005, zOff: 0.018, angStart: 0.28, angEnd: -0.68 },
      ];
      for (const tier of tiers) {
        for (let i = 0; i < tier.count; i++) {
          const f = i / Math.max(1, tier.count - 1);
          const fLen = (tier.lenBase + i * tier.lenStep) * wScale;
          const fShape = new THREE.Shape();
          const fw = tier.w * wScale;
          fShape.moveTo(0, 0);
          fShape.quadraticCurveTo(side * fLen * 0.48, fw * 0.65, side * fLen, 0);
          fShape.quadraticCurveTo(side * fLen * 0.48, -fw * 0.45, 0, 0);
          const fGeo = new THREE.ExtrudeGeometry(fShape, { depth: 0.004 * wScale, bevelEnabled: false });
          const feather = new THREE.Mesh(fGeo, wingMat);
          feather.position.set(side * (0.018 + f * 0.024) * wScale, tier.yOff * wScale - f * 0.045 * wScale, tier.zOff * wScale);
          feather.rotation.z = side * THREE.MathUtils.lerp(tier.angStart, tier.angEnd, f);
          feather.rotation.y = -side * (0.12 + f * 0.16);
          feather.castShadow = true;
          wingGroup.add(feather);
        }
      }
    }
  } else if (params.bodyAccessory === 'cape' && params.topStyle !== 'cloak') {
    const capeMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || params.accessoryColor,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });

    // Sleek body-conforming back cape (羽織りマント):
    // Drapes naturally over the inner shoulders & back without sticking out horizontally past the arms!
    const hasFlaredSkirt =
      params.bottomStyle === 'miniSkirt' ||
      params.bottomStyle === 'skirt' ||
      params.bottomStyle === 'kneeSocksSkirt' ||
      params.bottomStyle === 'longSkirt';
    const capeTopY = h * 0.945;
    const capeBotY = -(thighLen + shinLen * (isChibi ? 0.54 : 0.44));
    const uSegs = 28;
    const vSegs = 22;
    const cPos: number[] = [];
    const cUvs: number[] = [];
    const cIdx: number[] = [];

    // Reference back-waist contour so the lower cape continues smoothly straight down from the waist/hips
    const isThickUpper =
      params.topStyle === 'sweater' ||
      params.topStyle === 'hoodie' ||
      params.topStyle === 'sailor' ||
      params.topStyle === 'blazer';
    const baseCapeOff = isThickUpper ? 0.011 : 0.008;
    const waistSample = (theta: number) => sampleGarmentSurface(0, theta, topChestMult, baseCapeOff);

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const py = THREE.MathUtils.lerp(capeTopY, capeBotY, v);
      // Keep upper cape cleanly within the natural shoulder line (ZERO sticking-out horizontal shoulder wings!)
      const halfSpan =
        v < 0.24
          ? THREE.MathUtils.lerp(Math.PI * 0.36, Math.PI * 0.42, v / 0.24)
          : THREE.MathUtils.lerp(Math.PI * 0.42, Math.PI * 0.45, (v - 0.24) / 0.76);

      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const theta = Math.PI - halfSpan + u * (halfSpan * 2);
        const fold = Math.sin(u * Math.PI * 5) * 0.003 * Math.pow(v, 1.3);

        if (py >= 0.025) {
          // Hug back smoothly with gentle -Z-only shoulder-blade clearance (never pushing X outward like armor pads!)
          const shZone = Math.exp(-Math.pow((py - h * 0.82) / (h * 0.16), 2));
          const p = sampleGarmentSurface(py, theta, topChestMult, baseCapeOff + fold * 0.25);
          cPos.push(p.x, p.y, p.z - shZone * 0.006);
        } else {
          // Lower cape: skims closely right outside the actual A-line skirt hem without sticking way out behind!
          const wP = waistSample(theta);
          const belowT = THREE.MathUtils.clamp((0.025 - py) / Math.max(0.05, 0.025 - capeBotY), 0, 1);
          const skirtRamp = Math.min(1, (0.025 - py) / (isChibi ? 0.14 : 0.20));
          const skirtEase = skirtRamp * skirtRamp * (3 - 2 * skirtRamp);
          const skirtBackExtra = hasFlaredSkirt
            ? params.bottomStyle === 'longSkirt'
              ? 0.045 * skirtEase + 0.068 * belowT
              : 0.044 * skirtEase + 0.012 * belowT
            : 0.012 * belowT;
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
    const capeGeo = new THREE.BufferGeometry();
    capeGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    capeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
    capeGeo.setIndex(cIdx);
    capeGeo.computeVertexNormals();

    const capeMesh = new THREE.Mesh(capeGeo, capeMat);
    capeMesh.name = 'AccessoryCape';
    capeMesh.castShadow = true;
    capeMesh.receiveShadow = true;
    torso.add(capeMesh);

    // Neat thin collar fastening strap & tiny brass clasp at front throat so the cape attaches believably!
    const strapPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const theta = -Math.PI + (i / 20) * Math.PI * 2;
      strapPts.push(sampleGarmentSurface(h * 0.94, theta, topChestMult, 0.012));
    }
    const capeCollar = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts, true), 32, 0.0045, 6, true),
      capeMat
    );
    torso.add(capeCollar);

    const claspPos = sampleGarmentSurface(h * 0.935, 0, topChestMult, 0.015);
    const capeClasp = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 12, 10), goldMat);
    capeClasp.scale.set(1.2, 0.9, 0.6);
    capeClasp.position.copy(claspPos);
    torso.add(capeClasp);
  } else if (params.bodyAccessory !== 'none') {
    const accGroup = new THREE.Group();
    accGroup.name = 'TravelerBag';
    torso.add(accGroup);

    const accLeatherMat = createCharMaterial(params.shading, {
      color: params.bodyAccessoryColor || '#5a3520',
      roughness: 0.60,
    });
    const accLeatherDarkMat = createCharMaterial(params.shading, {
      color: `#${new THREE.Color(params.bodyAccessoryColor || '#5a3520').multiplyScalar(0.72).getHexString()}`,
      roughness: 0.64,
    });

    // Build the leather waist belt directly from sampleGarmentSurface so it hugs EVERY outfit snugly
    // with ZERO floating gap AND ZERO clipping (auto-clearing blazer hem & hoodie/sweater waist cuffs)!
    const isBlazer = params.topStyle === 'blazer';
    const isCuffedWaist =
      params.topStyle === 'hoodie' ||
      params.topStyle === 'sweater' ||
      params.topStyle === 'tshirt';
    const wearingAnySkirt =
      params.bottomStyle === 'miniSkirt' ||
      params.bottomStyle === 'skirt' ||
      params.bottomStyle === 'frillSkirt' ||
      params.bottomStyle === 'slitSkirt' ||
      params.bottomStyle === 'kneeSocksSkirt' ||
      params.bottomStyle === 'longSkirt' ||
      params.bottomStyle === 'hakama';

    const beltYBot = isBlazer ? h * 0.095 : h * 0.035;
    const beltYTop = beltYBot + h * 0.115;
    const beltYMid = (beltYBot + beltYTop) * 0.5;
    const beltExtraOff = isBlazer
      ? 0.011 + (wearingAnySkirt ? 0.008 : 0)
      : isCuffedWaist
        ? 0.009
        : 0.005;

    // Snug conformal waist belt mesh hugging exact garment contour
    const bSegU = 36;
    const bPos: number[] = [];
    const bIdx: number[] = [];
    for (let iv = 0; iv <= 1; iv++) {
      const py = iv === 0 ? beltYBot : beltYTop;
      const off = beltExtraOff + (iv === 0 ? 0.0015 : 0);
      for (let iu = 0; iu <= bSegU; iu++) {
        const theta = (iu / bSegU) * Math.PI * 2;
        const p = sampleGarmentSurface(py, theta, topChestMult, off);
        bPos.push(p.x, p.y, p.z);
      }
    }
    const bStride = bSegU + 1;
    for (let iu = 0; iu < bSegU; iu++) {
      bIdx.push(iu, iu + 1, iu + bStride + 1, iu, iu + bStride + 1, iu + bStride);
    }
    const beltGeo = new THREE.BufferGeometry();
    beltGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    beltGeo.setIndex(bIdx);
    beltGeo.computeVertexNormals();
    const beltMesh = new THREE.Mesh(beltGeo, accLeatherMat);
    beltMesh.castShadow = true;
    accGroup.add(beltMesh);

    // Center front metallic brass belt buckle frame + pin seated flush ON the belt!
    const pBuckle = sampleGarmentSurface(beltYMid, 0, topChestMult, beltExtraOff + 0.004);
    const buckleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, 0.008), goldMat);
    buckleFrame.position.copy(pBuckle);
    accGroup.add(buckleFrame);
    const buckleInner = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.016, 0.010), accLeatherDarkMat);
    buckleInner.position.set(pBuckle.x, pBuckle.y, pBuckle.z + 0.001);
    accGroup.add(buckleInner);
    const bucklePin = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.004, 0.011), goldMat);
    bucklePin.position.set(pBuckle.x - 0.004, pBuckle.y, pBuckle.z + 0.002);
    accGroup.add(bucklePin);

    // Helper for a detailed sculpted leather hip pouch (rounded body + overlapping top flap + strap + gold clasp!)
    const pScale = isChibi ? 0.88 : 1.05;
    const makeLeatherPouch = (pw: number, ph: number, pd: number) => {
      const pg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), accLeatherMat);
      body.castShadow = true;
      pg.add(body);

      const flap = new THREE.Mesh(new THREE.BoxGeometry(pw * 1.06, ph * 0.44, pd * 1.12), accLeatherDarkMat);
      flap.position.set(0, ph * 0.30, pd * 0.04);
      flap.rotation.x = 0.08;
      flap.castShadow = true;
      pg.add(flap);

      const strap = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.24, ph * 0.52, pd * 0.25), accLeatherMat);
      strap.position.set(0, ph * 0.08, pd * 0.54);
      pg.add(strap);

      const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.0055 * pScale, 0.0055 * pScale, 0.006, 10), goldMat);
      stud.rotation.x = Math.PI / 2;
      stud.position.set(0, ph * 0.02, pd * 0.62);
      pg.add(stud);
      return pg;
    };

    // Compute exact garment / skirt / hip outward flare radius & slope angle so ALL pouches & satchel
    // sit flush against the outfit with ZERO floating gap AND match the dress/skirt A-line angle 1:1!
    const isLongSkirt = params.bottomStyle === 'longSkirt';
    const isMiniSkirt = params.bottomStyle === 'miniSkirt';
    const isAnySkirt = wearingAnySkirt;
    const isTunicFlare = params.topStyle === 'tunic' && !isAnySkirt;

    const sampleLowerLineX = (pyTorso: number): number => {
      const pBase = sampleGarmentSurface(Math.max(-0.01, pyTorso), Math.PI * 0.5, topChestMult, beltExtraOff);
      let rOut = Math.abs(pBase.x);
      const yHips = pyTorso + 0.02; // accGroup sits in torso (+0.02 above hips)
      const evalSkirtR = (wR: number, hR: number, hemR: number, topY: number, skLen: number) => {
        const t = THREE.MathUtils.clamp((topY - yHips) / Math.max(0.05, skLen), 0, 1);
        return t < 0.38
          ? THREE.MathUtils.lerp(wR, hR, Math.pow(t / 0.38, 1.12))
          : THREE.MathUtils.lerp(hR, hemR, Math.pow((t - 0.38) / 0.62, 1.06));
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
        const skLen = isMiniSkirt ? (isChibi ? 0.145 : 0.21) : isChibi ? 0.195 : 0.30;
        const rSk = evalSkirtR(
          0.102 * waistW + 0.008,
          0.124 * hipW + 0.009,
          (isChibi ? (isMiniSkirt ? 0.148 : 0.160) : isMiniSkirt ? 0.168 : 0.184) * hipW + 0.010,
          0.048,
          skLen
        );
        rOut = Math.max(rOut, rSk);
      } else if (isTunicFlare) {
        const u = THREE.MathUtils.clamp((0.04 - pyTorso) / 0.16, 0, 1);
        rOut = Math.max(rOut, THREE.MathUtils.lerp(0.11 * waistW, 0.145 * hipW, u));
      }
      return rOut;
    };

    const pouchTilt = isLongSkirt ? 0.24 : isAnySkirt ? 0.20 : isTunicFlare ? 0.16 : 0.05;

    // Right-front hip pouch flush against the belt & tilted along outfit slope
    const p1d = 0.026 * pScale;
    const pPouch1 = sampleGarmentSurface(beltYMid - 0.010, 0.62, topChestMult, beltExtraOff + p1d * 0.46);
    const pouch1 = makeLeatherPouch(0.048 * pScale, 0.056 * pScale, p1d);
    pouch1.position.copy(pPouch1);
    pouch1.rotation.order = 'YXZ';
    pouch1.rotation.set(-pouchTilt * 0.85, 0.62, 0);
    accGroup.add(pouch1);

    // Right-side larger adventurer pouch flush against the belt & tilted along outfit slope
    const p2d = 0.030 * pScale;
    const pPouch2 = sampleGarmentSurface(beltYBot - 0.004, 1.24, topChestMult, beltExtraOff + p2d * 0.46);
    const pouch2 = makeLeatherPouch(0.052 * pScale, 0.064 * pScale, p2d);
    pouch2.position.copy(pPouch2);
    pouch2.rotation.order = 'YXZ';
    pouch2.rotation.set(-pouchTilt, 1.24, 0);
    accGroup.add(pouch2);

    // Extra left-hip pouch when wearing dedicated 'pouchBelt' so both hips look rich & clearly readable!
    if (params.bodyAccessory === 'pouchBelt') {
      const p3d = 0.028 * pScale;
      const pPouch3 = sampleGarmentSurface(beltYMid - 0.008, -0.95, topChestMult, beltExtraOff + p3d * 0.46);
      const pouch3 = makeLeatherPouch(0.052 * pScale, 0.062 * pScale, p3d);
      pouch3.position.copy(pPouch3);
      pouch3.rotation.order = 'YXZ';
      pouch3.rotation.set(-pouchTilt, -0.95, 0);
      accGroup.add(pouch3);
    }

    if (params.bodyAccessory === 'travelerBag' || params.bodyAccessory === 'adventurerGear') {
      // Seat satchel snugly & flush along the EXACT skirt/dress/hip line (ZERO air gap, exact matching A-line angle!)
      const bagH = 0.086 * pScale;
      const bagD = 0.038 * pScale;
      const bagY = isChibi ? -0.028 : -0.038;
      const rTop = sampleLowerLineX(bagY + bagH * 0.45);
      const rMid = sampleLowerLineX(bagY);
      const rBot = sampleLowerLineX(bagY - bagH * 0.45);
      const bagTilt = THREE.MathUtils.clamp(Math.atan2(rBot - rTop, bagH * 0.9), 0.04, 0.34);

      const bagYaw = -Math.PI * 0.48;
      // Seat inner back face snugly kissing the skirt/garment surface (ZERO white air gap on Chibi & 5.5頭身!)
      const bagOutX = rMid + bagD * 0.42 * Math.cos(bagTilt) - 0.004;
      const bagX = -bagOutX;
      const bagZ = 0.006;

      const bagMat = params.bodyAccessory === 'adventurerGear' ? accLeatherMat : satchelMat;
      const bagGroup = new THREE.Group();
      bagGroup.position.set(bagX, bagY, bagZ);
      // YXZ order: yaw around Y so local +Z faces outward (-X), then negative X-tilt leans bottom OUTWARD along skirt flare!
      bagGroup.rotation.order = 'YXZ';
      bagGroup.rotation.set(-bagTilt, bagYaw, 0);
      bagGroup.updateMatrix();
      accGroup.add(bagGroup);

      // Compute exact top-front & top-back strap rings on the tilted satchel so crossbody strap connects seamlessly!
      const pBagFront = new THREE.Vector3(-0.036 * pScale, bagH * 0.42, -bagD * 0.12).applyMatrix4(bagGroup.matrix);
      const pBagBack = new THREE.Vector3(0.036 * pScale, bagH * 0.42, -bagD * 0.12).applyMatrix4(bagGroup.matrix);

      // Complete 360° closed crossbody leather strap rolling smoothly OVER the shoulder in one C∞ sine-arch geodesic
      const strapPts: THREE.Vector3[] = [];
      strapPts.push(pBagFront);

      const totalSteps = 28;
      for (let i = 0; i <= totalSteps; i++) {
        const s = i / totalSteps; // 0 = front hip, 0.5 = shoulder crest, 1.0 = back hip
        const arch = Math.pow(Math.sin(s * Math.PI), 0.85);
        const py = THREE.MathUtils.lerp(beltYTop, h * 0.92, arch);
        const theta = THREE.MathUtils.lerp(-Math.PI * 0.44, Math.PI * 1.44, s);
        const endBlend = Math.max(0, 1 - Math.min(s, 1 - s) / 0.14);
        const off = 0.0038 + endBlend * beltExtraOff * 0.55;
        strapPts.push(sampleGarmentSurface(py, theta, topChestMult, off));
      }
      strapPts.push(pBagBack);

      const strapCurve = new THREE.CatmullRomCurve3(strapPts, false, 'centripetal', 0.25);
      const strapMesh = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 56, 0.0062, 8, false), accLeatherMat);
      accGroup.add(strapMesh);

      // Clean sculpted RPG traveler messenger satchel (structured box-rounded pouch + flap + twin buckle straps!)
      const bagBody = new THREE.Mesh(new THREE.BoxGeometry(0.102 * pScale, bagH, bagD), bagMat);
      bagBody.castShadow = true;
      bagGroup.add(bagBody);

      const flap = new THREE.Mesh(
        new THREE.BoxGeometry(0.112 * pScale, 0.048 * pScale, 0.046 * pScale),
        params.bodyAccessory === 'adventurerGear' ? accLeatherDarkMat : accLeatherMat
      );
      flap.position.set(0, 0.024 * pScale, 0.003 * pScale);
      flap.rotation.x = 0.06;
      flap.castShadow = true;
      bagGroup.add(flap);

      for (const sx of [-0.028, 0.028]) {
        const bStrap = new THREE.Mesh(
          new THREE.BoxGeometry(0.013 * pScale, 0.058 * pScale, 0.009 * pScale),
          accLeatherDarkMat
        );
        bStrap.position.set(sx * pScale, 0.004 * pScale, 0.024 * pScale);
        bagGroup.add(bStrap);

        const bBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.016 * pScale, 0.014 * pScale, 0.011 * pScale), goldMat);
        bBuckle.position.set(sx * pScale, -0.010 * pScale, 0.025 * pScale);
        bagGroup.add(bBuckle);
      }

      if (params.bodyAccessory === 'travelerBag') {
        // Neat rolled parchment scroll tucked cleanly inside the satchel top (no mystery bright-green cone!)
        const scrollMat = createCharMaterial(params.shading, { color: '#efe3c6', roughness: 0.8 });
        const scroll = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0085 * pScale, 0.0085 * pScale, 0.054 * pScale, 10),
          scrollMat
        );
        scroll.position.set(0.022 * pScale, 0.054 * pScale, -0.004);
        scroll.rotation.z = -0.22;
        bagGroup.add(scroll);
      } else {
        // Adventurer's sheathed short sword / dagger mounted flush OUTSIDE right hip!
        const pSword = sampleGarmentSurface(beltYBot, Math.PI * 0.48, topChestMult, beltExtraOff + 0.014);
        const sheathGroup = new THREE.Group();
        sheathGroup.position.set(pSword.x, beltYBot - 0.062, pSword.z + 0.008);
        sheathGroup.rotation.z = 0.44;
        sheathGroup.rotation.y = 0.24;
        sheathGroup.rotation.x = 0.16;
        accGroup.add(sheathGroup);

        const sheath = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015 * pScale, 0.009 * pScale, 0.24 * pScale, 10),
          leatherMat
        );
        sheath.scale.set(1.2, 1, 0.55);
        sheathGroup.add(sheath);

        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.048 * pScale, 0.012 * pScale, 0.016 * pScale), darkMat);
        guard.position.y = 0.125 * pScale;
        sheathGroup.add(guard);

        const hilt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.009 * pScale, 0.009 * pScale, 0.055 * pScale, 10),
          darkMat
        );
        hilt.position.y = 0.155 * pScale;
        sheathGroup.add(hilt);
      }
    }
  }

  // 3. Swappable Bottom Outfit Group
  const bottomOutfitGroup = new THREE.Group();
  bottomOutfitGroup.name = 'BottomOutfit';
  hips.add(bottomOutfitGroup);

  if (
    params.bottomStyle === 'miniSkirt' ||
    params.bottomStyle === 'skirt' ||
    params.bottomStyle === 'kneeSocksSkirt'
  ) {
    const isMini = params.bottomStyle === 'miniSkirt' || params.bottomStyle === 'kneeSocksSkirt';
    // Sleek tailored Japanese anime A-line pleated skirt (slender waist/hips -> crisp gradual flare!)
    const skirtLen = isMini ? (isChibi ? 0.145 : 0.21) : isChibi ? 0.195 : 0.30;
    const hemW = isChibi ? (isMini ? 0.148 : 0.160) : isMini ? 0.168 : 0.184;
    const skirtGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 0.008,
      0.124 * hipW + 0.009,
      hemW * hipW + 0.010,
      0.048,
      0.048 - skirtLen,
      20,
      0.062
    );
    const skirt = new THREE.Mesh(skirtGeo, bottomMat);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    bottomOutfitGroup.add(skirt);

    const band = new THREE.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: 0.022, rx: 0.102 * waistW, zFront: 0.073, zBack: 0.074 },
          { y: 0.054, rx: 0.098 * waistW, zFront: 0.071, zBack: 0.072 },
        ],
        32,
        0,
        0.014
      ),
      topAccentMat
    );
    bottomOutfitGroup.add(band);
  } else if (params.bottomStyle === 'frillSkirt') {
    // Double-Tiered Flared Frill / Maid Skirt (フリル / メイドスカート) + crisp white lace hem + front apron!
    const skirtLen = isChibi ? 0.195 : 0.295;
    const mainSkirt = new THREE.Mesh(
      createPleatedSkirtGeometry(
        0.102 * waistW + 0.008,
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

    // Lower white lace petticoat ruffle peeking crisply beneath skirt hem!
    const laceHem = new THREE.Mesh(
      createPleatedSkirtGeometry(
        (isChibi ? 0.172 : 0.198) * hipW + 0.010,
        (isChibi ? 0.192 : 0.222) * hipW + 0.012,
        (isChibi ? 0.205 : 0.238) * hipW + 0.014,
        0.048 - skirtLen * 0.80,
        0.048 - skirtLen - (isChibi ? 0.026 : 0.036),
        34,
        0.085
      ),
      whiteMat
    );
    bottomOutfitGroup.add(laceHem);

    // Curved white front maid apron panel draping cleanly over the front of the skirt
    const aSegU = 14;
    const aSegV = 10;
    const aPos: number[] = [];
    const aIdx: number[] = [];
    for (let iv = 0; iv <= aSegV; iv++) {
      const t = iv / aSegV;
      const py = THREE.MathUtils.lerp(0.048, 0.048 - skirtLen * 0.84, t);
      const rBase = t < 0.38
        ? THREE.MathUtils.lerp(0.102 * waistW + 0.016, 0.132 * hipW + 0.019, Math.pow(t / 0.38, 1.12))
        : THREE.MathUtils.lerp(0.132 * hipW + 0.019, (isChibi ? 0.188 : 0.218) * hipW + 0.024, Math.pow((t - 0.38) / 0.62, 1.06));
      const zRat = THREE.MathUtils.lerp(0.80, 0.92, t);
      const maxAng = Math.PI * THREE.MathUtils.lerp(0.32, 0.28, t);
      for (let iu = 0; iu <= aSegU; iu++) {
        const ang = THREE.MathUtils.lerp(-maxAng, maxAng, iu / aSegU);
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
    const apronGeo = new THREE.BufferGeometry();
    apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(aPos, 3));
    apronGeo.setIndex(aIdx);
    apronGeo.computeVertexNormals();
    const apronMat = whiteMat.clone();
    apronMat.side = THREE.DoubleSide;
    bottomOutfitGroup.add(new THREE.Mesh(apronGeo, apronMat));
  } else if (params.bottomStyle === 'slitSkirt') {
    // Sleek Fitted Pencil / Slit Skirt (タイト / スリットスカート) with accent hem band!
    const skirtLen = isChibi ? 0.19 : 0.32;
    const tightGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 0.008,
      0.118 * hipW + 0.009,
      0.114 * hipW + 0.010,
      0.048,
      0.048 - skirtLen,
      0,
      0
    );
    const tightMesh = new THREE.Mesh(tightGeo, bottomMat);
    tightMesh.castShadow = true;
    bottomOutfitGroup.add(tightMesh);

    const hemTrim = new THREE.Mesh(
      createPleatedSkirtGeometry(
        0.115 * hipW + 0.010,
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
  } else if (params.bottomStyle === 'hakama') {
    // Traditional Wide-Pleated Japanese Hakama (袴): deep crisp box pleats + high waist himo ties!
    const hakamaLen = thighLen + shinLen - (isChibi ? 0.028 : 0.055);
    const hakamaGeo = createPleatedSkirtGeometry(
      0.106 * waistW + 0.010,
      0.136 * hipW + 0.012,
      (isChibi ? 0.192 : 0.228) * hipW,
      0.064,
      0.064 - hakamaLen,
      10,
      0.082
    );
    const hakamaMesh = new THREE.Mesh(hakamaGeo, bottomMat);
    hakamaMesh.castShadow = true;
    bottomOutfitGroup.add(hakamaMesh);

    const himoBand = new THREE.Mesh(
      createOrganicTorsoGeometry(
        [
          { y: 0.036, rx: 0.106 * waistW, zFront: 0.075, zBack: 0.076 },
          { y: 0.068, rx: 0.102 * waistW, zFront: 0.073, zBack: 0.074 },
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
  } else if (params.bottomStyle === 'longSkirt') {
    // Full floor-length flared 2-tier fantasy/mage robe skirt (tailored hip line -> sweeping floor hem!)
    const skirtLen = thighLen + shinLen - (isChibi ? 0.015 : 0.035);
    const outerSkirtGeo = createPleatedSkirtGeometry(
      0.102 * waistW + 0.009,
      0.132 * hipW + 0.011,
      (isChibi ? 0.228 : 0.275) * hipW,
      0.052,
      0.052 - skirtLen,
      20
    );
    const outerSkirt = new THREE.Mesh(outerSkirtGeo, bottomMat);
    outerSkirt.castShadow = true;
    outerSkirt.receiveShadow = true;
    bottomOutfitGroup.add(outerSkirt);

    // Subtle upper overskirt / peplum tier for layered fantasy dress depth
    const overskirtGeo = createPleatedSkirtGeometry(
      0.105 * waistW + 0.011,
      0.138 * hipW + 0.013,
      (isChibi ? 0.196 : 0.235) * hipW,
      0.052,
      0.052 - skirtLen * 0.62,
      14
    );
    const overskirt = new THREE.Mesh(overskirtGeo, bottomMat);
    overskirt.castShadow = true;
    bottomOutfitGroup.add(overskirt);
  } else if (params.bottomStyle !== 'none' && params.topStyle === 'none') {
    // Only render the pants waistband ring when shirtless (when wearing a top, shirt hem covers it cleanly — ZERO black triangle poke-through!)
    const beltGeo = createOrganicTorsoGeometry(
      [
        { y: 0.032, rx: 0.103 * waistW, zFront: 0.073, zBack: 0.075 },
        { y: 0.064, rx: 0.099 * waistW, zFront: 0.071, zBack: 0.072 },
      ],
      32,
      0,
      0.008
    );
    bottomOutfitGroup.add(new THREE.Mesh(beltGeo, darkMat));
  }

  // 4. Neck, Sculpted Head & Hair (integrated upper-neck of Head matches torso neck radius & center EXACTLY!)
  const neck = new THREE.Group();
  neck.name = 'Neck';
  neck.position.set(0, torsoH - 0.016, -0.008);
  torso.add(neck);

  const matchNeckR = (isChibi ? 0.025 : isMale ? 0.020 : 0.0185) * effectiveHeadScale;
  const neckGeo = createOrganicTorsoGeometry(
    [
      { y: -0.028, rx: matchNeckR * 1.28, zFront: matchNeckR * 1.18, zBack: matchNeckR * 1.22 },
      { y: neckH * 0.45, rx: matchNeckR * 1.03, zFront: matchNeckR * 1.01, zBack: matchNeckR * 1.03 },
      { y: neckH + 0.036, rx: matchNeckR * 0.99, zFront: matchNeckR * 0.99, zBack: matchNeckR * 0.99 },
    ],
    24,
    0
  );
  const neckMesh = new THREE.Mesh(neckGeo, skinMat);
  neckMesh.castShadow = true;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'Head';
  // Align head's integrated upper-neck center (z = -0.018 chibi / -0.012 standard & tall) dead-center onto torso neck!
  const headCenterLocalY = neckH + headBotH * effectiveHeadScale;
  head.position.set(0, headCenterLocalY, (isChibi ? 0.018 : 0.012) * effectiveHeadScale);
  head.scale.setScalar(effectiveHeadScale);
  neck.add(head);

  const headBuild = buildHead(params);
  head.add(headBuild.group);

  const hairBuild = buildHair(params);
  head.add(hairBuild.group);

  // 5. Organic Sculpted Articulated Arms (recessed smoothly inside slender feminine / broad male shoulder crest!)
  const shoulderOffsetX = (isChibi ? 0.122 : isMale ? 0.128 : 0.114) * shW;
  const shoulderY = torsoH * (isChibi ? 0.77 : 0.815);

  const hasShortSleeve =
    params.topStyle === 'tshirt' ||
    params.topStyle === 'tunic' ||
    params.topStyle === 'sailor' ||
    params.topStyle === 'maid' ||
    params.topStyle === 'china';
  const hasLongSleeve =
    params.topStyle === 'hoodie' ||
    params.topStyle === 'blazer' ||
    params.topStyle === 'cloak' ||
    params.topStyle === 'dress' ||
    params.topStyle === 'shirt' ||
    params.topStyle === 'sweater' ||
    params.topStyle === 'cardigan' ||
    params.topStyle === 'jacket' ||
    params.topStyle === 'kimono' ||
    params.topStyle === 'armor';
  const sleeveBoost = params.topStyle === 'kimono' ? 1.48 : hasLongSleeve ? 1.12 : 1.0;

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.name = side > 0 ? 'LeftShoulder' : 'RightShoulder';
    shoulder.position.set(side * shoulderOffsetX, shoulderY, -0.004);
    torso.add(shoulder);

    // Smooth anatomical shoulder-to-torso blend bridge (hides armpit/deltoid seam without poking through collars!)
    const shoulderBridge = new THREE.Mesh(
      new THREE.SphereGeometry(0.035 * armT * (hasLongSleeve || hasShortSleeve ? 1.08 : 1.0), 16, 12),
      hasLongSleeve || hasShortSleeve ? topMat : skinMat
    );
    shoulderBridge.scale.set(isFemAdult ? 1.02 : 1.14, 0.76, 0.92);
    shoulderBridge.position.set(-side * 0.011 * shW, -0.005, 0);
    shoulderBridge.castShadow = true;
    shoulder.add(shoulderBridge);

    // Sculpted upper arm: sleek deltoid flowing smoothly out of shoulder slope -> gentle bicep -> elbow taper
    const upperRings: LimbRing[] = [
      { t: 0.0, rx: 0.036 * armT * sleeveBoost, rz: 0.038 * armT * sleeveBoost, ox: -side * 0.003 },
      { t: 0.22, rx: 0.036 * armT * sleeveBoost, rz: 0.037 * armT * sleeveBoost },
      { t: 0.55, rx: 0.032 * armT * sleeveBoost, rz: 0.033 * armT * sleeveBoost, oz: 0.002 },
      { t: 0.85, rx: 0.028 * armT * sleeveBoost, rz: 0.029 * armT * sleeveBoost },
      { t: 1.0, rx: 0.026 * armT * sleeveBoost, rz: 0.027 * armT * sleeveBoost },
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
      // Crisp casual flared open-hem short sleeves standing cleanly off the upper arm!
      const sleeveRings: LimbRing[] = [
        { t: 0.0, rx: 0.040 * armT, rz: 0.042 * armT },
        { t: 0.55, rx: 0.041 * armT, rz: 0.043 * armT },
        { t: 1.0, rx: 0.044 * armT, rz: 0.046 * armT },
      ];
      shoulder.add(createSculptedLimb(upperArmLen * 0.52, sleeveRings, topMat, outlineMat));
      const cuffHem = new THREE.Mesh(
        new THREE.TorusGeometry(0.043 * armT, 0.0042, 8, 20),
        params.topStyle === 'maid'
          ? whiteMat
          : params.topStyle === 'sailor' || params.topStyle === 'china'
            ? topAccentMat
            : topMat
      );
      cuffHem.rotation.x = Math.PI / 2;
      cuffHem.position.y = -upperArmLen * 0.52;
      shoulder.add(cuffHem);
    }

    const elbow = new THREE.Group();
    elbow.name = side > 0 ? 'LeftElbow' : 'RightElbow';
    elbow.position.set(0, -upperArmLen, 0);
    shoulder.add(elbow);

    // Sculpted forearm: subtle muscle below elbow tapering gracefully inside sleeve cuff (ZERO wrist z-fighting!)
    const lowerRings: LimbRing[] = [
      { t: 0.0, rx: 0.026 * armT * sleeveBoost, rz: 0.027 * armT * sleeveBoost },
      { t: 0.28, rx: 0.027 * armT * sleeveBoost, rz: 0.028 * armT * sleeveBoost, oz: 0.002 },
      { t: 0.72, rx: 0.021 * armT * sleeveBoost, rz: 0.022 * armT * sleeveBoost },
      { t: 1.0, rx: 0.0165 * armT, rz: 0.0185 * armT },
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
      const cuffH = params.topStyle === 'sweater' || params.topStyle === 'hoodie' ? 0.036 : 0.030;
      const cuffR = params.topStyle === 'sweater' || params.topStyle === 'hoodie' ? 0.0265 * armT : 0.0245 * armT;
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(cuffR, cuffR * 0.90, cuffH, 18),
        params.topStyle === 'hoodie'
          ? createCharMaterial(params.shading, {
              color: `#${new THREE.Color(params.topColor).lerp(new THREE.Color(params.topAccentColor), 0.16).getHexString()}`,
              roughness: 0.82,
            })
          : topMat
      );
      cuff.position.y = -forearmLen + cuffH * 0.48;
      elbow.add(cuff);
      if (params.topStyle === 'shirt') {
        const cuffBtn = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), topAccentMat);
        cuffBtn.position.set(side * cuffR * 0.96, -forearmLen + 0.015, -0.006);
        elbow.add(cuffBtn);
      }
    }

    // Proportional human hand scale (independent of slim armT so 5.5/7頭身 hands are NEVER tiny doll hands!)
    const handScale = isChibi ? armT : Math.max(isTall ? 1.04 : 0.96, armT * (isTall ? 1.14 : 1.08));
    const hand = createSculptedHand(side, handScale, isChibi, skinMat, skinOutlineMat);
    hand.position.set(0, -forearmLen, 0);
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // 6. Organic Sculpted Articulated Legs (Seamless Pelvis -> Thigh -> Knee -> Sculpted Calf -> Ankle -> Shoe)
  // Tuck hipOffsetX & upper thigh top smoothly inside pelvis & skirt contour (ZERO skirt poke-through on Chibi or 5.5!)
  const hipOffsetX = (isChibi ? 0.048 : 0.055) * hipW;
  const isFullPants =
    params.bottomStyle === 'pants' ||
    params.bottomStyle === 'widePants' ||
    params.bottomStyle === 'cargoPants' ||
    params.bottomStyle === 'joggers';
  const isWidePants = params.bottomStyle === 'widePants';
  const isCargoPants = params.bottomStyle === 'cargoPants';
  const isJoggers = params.bottomStyle === 'joggers';
  const isHalfPants = params.bottomStyle === 'halfPants';
  const isShorts = params.bottomStyle === 'shorts';
  const pantsBoost = isWidePants
    ? 1.18
    : isCargoPants || isJoggers
      ? 1.12
      : isFullPants || isHalfPants
        ? 1.06
        : 1.0;
  const pantsTopBoost = Math.min(pantsBoost, 1.06);

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.name = side > 0 ? 'LeftHip' : 'RightHip';
    hip.position.set(side * hipOffsetX, isChibi ? -0.026 : -0.022, 0);
    hips.add(hip);

    // Keep upper thigh root slightly slimmer & cleanly tucked inside pleated skirts (especially on Chibi!)
    const thighRootR = isChibi ? 0.046 : 0.050;
    const thighUpperR = isChibi ? 0.048 : 0.052;
    const skirtHipTuck = isWearingAnySkirt ? (isChibi ? 0.78 : 0.84) : 1.0;
    const skirtUpperTuck = isWearingAnySkirt ? (isChibi ? 0.86 : 0.92) : 1.0;
    const thighRings: LimbRing[] = [
      { t: 0.0, rx: thighRootR * legT * pantsTopBoost * skirtHipTuck, rz: (thighRootR + 0.002) * legT * pantsTopBoost * skirtHipTuck },
      { t: 0.28, rx: thighUpperR * legT * pantsBoost * skirtUpperTuck, rz: (thighUpperR + 0.003) * legT * pantsBoost * skirtUpperTuck, oz: 0.004 },
      { t: 0.65, rx: (isWidePants ? 0.054 : 0.045) * legT * pantsBoost, rz: (isWidePants ? 0.056 : 0.047) * legT * pantsBoost, oz: 0.003 },
      { t: 1.0, rx: (isWidePants ? 0.052 : 0.038) * legT * pantsBoost, rz: (isWidePants ? 0.053 : 0.039) * legT * pantsBoost },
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
      // Sculpted cargo pockets on the outer side of each thigh!
      const pocket = new THREE.Mesh(
        new THREE.BoxGeometry(0.022 * legT, thighLen * 0.34, 0.058 * legT),
        bottomMat
      );
      pocket.position.set(side * 0.058 * legT * pantsBoost, -thighLen * 0.52, 0.004);
      pocket.castShadow = true;
      hip.add(pocket);

      const flap = new THREE.Mesh(
        new THREE.BoxGeometry(0.025 * legT, 0.018, 0.06 * legT),
        topAccentMat
      );
      flap.position.set(side * 0.058 * legT * pantsBoost, -thighLen * 0.38, 0.004);
      hip.add(flap);
    }

    if (isShorts) {
      // Match thigh's forward quadriceps oz (+0.004) + generous radial fabric clearance so thigh NEVER pokes through shorts!
      const shortRings: LimbRing[] = [
        { t: 0.0, rx: 0.066 * legT + 0.007, rz: 0.068 * legT + 0.007, oz: 0.001 },
        { t: 0.58, rx: 0.062 * legT + 0.007, rz: 0.065 * legT + 0.007, oz: 0.004 },
        { t: 1.0, rx: 0.058 * legT + 0.007, rz: 0.060 * legT + 0.007, oz: 0.0035 },
      ];
      hip.add(createSculptedLimb(thighLen * 0.45, shortRings, bottomMat, outlineMat));
    }

    const knee = new THREE.Group();
    knee.name = side > 0 ? 'LeftKnee' : 'RightKnee';
    knee.position.set(0, -thighLen, 0);
    hip.add(knee);

    // Sculpted Shin & Calf (wide straight pants, tapered joggers + cuff, cargo, slim pants, knee socks, or skin)
    // Whenever wearing boots (bare leg, socks, OR pants), taper the lower shin cleanly INSIDE the boot shaft so calf NEVER pokes out!
    const hasKneeSocks = params.bottomStyle === 'kneeSocksSkirt';
    const tuckIntoBoots = params.shoeStyle === 'boots';
    const shinMat = isFullPants ? bottomMat : hasKneeSocks ? darkMat : skinMat;
    const shinBoost = isWidePants ? 1.38 : isCargoPants ? 1.18 : isJoggers ? 1.14 : isFullPants ? 1.08 : 1.0;
    const ankleBoost = tuckIntoBoots ? 0.85 : isWidePants ? 1.65 : isCargoPants ? 1.32 : isJoggers ? 1.04 : isFullPants ? 1.2 : 1.0;
    const shinRings: LimbRing[] = tuckIntoBoots
      ? [
          { t: 0.0, rx: (isWidePants ? 0.052 : 0.039) * legT * (isWidePants ? 1.2 : shinBoost), rz: (isWidePants ? 0.053 : 0.040) * legT * (isWidePants ? 1.2 : shinBoost) },
          { t: 0.28, rx: 0.044 * legT * shinBoost, rz: 0.048 * legT * shinBoost, ox: side * 0.0025, oz: -0.005 },
          { t: 0.44, rx: 0.036 * legT * Math.min(shinBoost, 1.16), rz: 0.038 * legT * Math.min(shinBoost, 1.16), ox: side * 0.001, oz: -0.003 },
          { t: 0.56, rx: 0.029 * legT, rz: 0.031 * legT, oz: -0.001 },
          { t: 0.82, rx: 0.023 * legT, rz: 0.025 * legT, oz: 0 },
          { t: 1.0, rx: 0.021 * legT, rz: 0.023 * legT, oz: 0 },
        ]
      : [
          { t: 0.0, rx: (isWidePants ? 0.052 : 0.039) * legT * (isWidePants ? 1.2 : shinBoost), rz: (isWidePants ? 0.053 : 0.040) * legT * (isWidePants ? 1.2 : shinBoost) },
          { t: 0.28, rx: 0.044 * legT * shinBoost, rz: 0.048 * legT * shinBoost, ox: side * 0.0025, oz: -0.006 },
          { t: 0.54, rx: 0.039 * legT * shinBoost, rz: 0.042 * legT * shinBoost, ox: side * 0.0015, oz: -0.006 },
          { t: 0.84, rx: (isWidePants ? 0.042 : isJoggers ? 0.035 : 0.027) * legT * shinBoost, rz: (isWidePants ? 0.043 : isJoggers ? 0.036 : 0.029) * legT * shinBoost, oz: -0.002 },
          { t: 1.0, rx: 0.025 * legT * ankleBoost, rz: 0.027 * legT * ankleBoost },
        ];
    knee.add(
      createSculptedLimb(shinLen, shinRings, shinMat, isFullPants || hasKneeSocks ? outlineMat : skinOutlineMat)
    );

    if (isJoggers && !tuckIntoBoots) {
      // Ribbed elastic jogger ankle cuff
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032 * legT, 0.029 * legT, 0.038, 16),
        topAccentMat
      );
      cuff.position.y = -shinLen + 0.022;
      knee.add(cuff);
    }

    if (isHalfPants) {
      const halfCuffRings: LimbRing[] = [
        { t: 0.0, rx: 0.048 * legT, rz: 0.05 * legT },
        { t: 1.0, rx: 0.049 * legT, rz: 0.051 * legT },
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
      params.shoeStyle === 'barefoot' ? skinOutlineMat : outlineMat
    );
    shoe.position.set(0, -shinLen, 0);
    knee.add(shoe);

    return { hip, knee };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  const headCenterWorldY = (baseHipY + 0.02 + torsoH - 0.012 + headCenterLocalY) * params.height;
  const totalHeight = headCenterWorldY + 0.145 * effectiveHeadScale * params.height;

  // Overall height scale anchored at feet y = 0
  root.scale.setScalar(params.height);
  root.userData.charaCraftRig = {
    version: '2.0',
    format: 'CharaCraft-3D-Humanoid',
    bodyType: params.bodyType,
    joints: [
      'Hips',
      'Spine',
      'Neck',
      'Head',
      'Mouth',
      'LeftEyeBlink',
      'RightEyeBlink',
      'LeftShoulder',
      'LeftElbow',
      'LeftHand',
      'RightShoulder',
      'RightElbow',
      'RightHand',
      'LeftHip',
      'LeftKnee',
      'LeftShoe',
      'RightHip',
      'RightKnee',
      'RightShoe',
      'HairGroup',
    ],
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
    headCenterY: headCenterWorldY,
  };
}
