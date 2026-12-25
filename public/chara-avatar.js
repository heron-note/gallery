// CharaCraft-3D モデルを展示室アバターとして組み立てるラッパー。
// 生成は chara-engine.js (ポート版エンジン)、パラメータ検証は
// chara-params.js に寄せ、ここでは展示室側の都合だけを持つ:
// - 世界スケールへの換算 (まん丸モデルの頭頂 約1.84 に合わせる)
// - animateAvatar が駆動する userData.parts への関節ファサード
// - まばたき・髪揺れの継続更新 (charaTick)
import * as THREE from 'three';
import { buildCharaCharacter } from './chara-engine.js?v=20261225-deployfix1';
import { normalizeCharaParams } from './chara-params.js?v=20261225-deployfix1';

// まん丸モデルの頭頂 (約1.84) を基準に、体型で僅かに差を付ける
export const CHARA_BASE_HEIGHT = 1.84;
const BODY_FACTOR = { chibi: 0.92, standard: 1.0, tall: 1.06 };

// animateAvatar の parts (まん丸モデル基準) から chara 関節へ橋渡しする。
// 左右はミラー関係 (まん丸の L は -x 側、chara の left は +x 側) なので
// 左右を入れ替えて接続し、回転の符号はそのまま使う。
function facadeJoint(joint, axes) {
  const rotation = {};
  for (const axis of ['x', 'y', 'z']) {
    const sign = axes[axis] || 0;
    Object.defineProperty(rotation, axis, {
      enumerable: true,
      get() { return sign ? joint.rotation[axis] / sign : 0; },
      set(v) { if (sign) joint.rotation[axis] = sign * v; },
    });
  }
  return { rotation, userData: {} };
}

export function buildCharaAvatar(rawParams, opts = {}) {
  const params = normalizeCharaParams(rawParams);
  const rig = buildCharaCharacter(params, { tier: opts.tier || 'full' });
  const g = new THREE.Group();
  const scale = CHARA_BASE_HEIGHT * (BODY_FACTOR[params.bodyType] || 1)
    / (rig.totalHeight || CHARA_BASE_HEIGHT);
  const hs = Math.min(1.08, Math.max(0.92, Number(opts.heightScale) || 1));
  rig.root.scale.multiplyScalar(scale * hs);
  g.add(rig.root);
  // 共有キャッシュのテクスチャを disposeGroup に破棄させない
  rig.root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      for (const slot of ['map', 'bumpMap', 'gradientMap']) {
        const tex = m[slot];
        if (tex) tex.userData.shared = true;
      }
    }
  });
  if (opts.nameplate) {
    opts.nameplate.position.y = rig.totalHeight * scale * hs + 0.32;
    g.add(opts.nameplate);
  }
  g.userData.parts = {
    legL: facadeJoint(rig.rightHip, { x: 1 }),
    legR: facadeJoint(rig.leftHip, { x: 1 }),
    shinL: facadeJoint(rig.rightKnee, { x: 1 }),
    shinR: facadeJoint(rig.leftKnee, { x: 1 }),
    armL: facadeJoint(rig.rightShoulder, { x: 1, z: 1 }),
    armR: facadeJoint(rig.leftShoulder, { x: 1, z: 1 }),
    foreL: facadeJoint(rig.rightElbow, { x: 1 }),
    foreR: facadeJoint(rig.leftElbow, { x: 1 }),
    head: facadeJoint(rig.head, { x: 1, z: 1 }),
    upper: facadeJoint(rig.torso, { x: 1 }),
    skirt: null,
  };
  g.userData.charaRig = rig;
  // まばたきと髪揺れ (PoseAnimator の該当部分を展示室向けに縮約)
  const blink = { timer: 0, nextAt: 2.4 + Math.random() * 2, progress: -1, last: 0 };
  g.userData.charaTick = (dt, t, moving) => {
    blink.timer += dt;
    let val = 0;
    if (blink.progress < 0 && blink.timer >= blink.nextAt) {
      blink.progress = 0;
      blink.timer = 0;
      blink.nextAt = 2.8 + Math.random() * 3.4;
    }
    if (blink.progress >= 0) {
      blink.progress += dt * 9;
      const p = blink.progress;
      if (p < 1) val = p;
      else if (p < 2) val = 2 - p;
      else blink.progress = -1;
    }
    if (Math.abs(val - blink.last) > 0.025) {
      blink.last = val;
      rig.updateFace({ blink: val, mouthOpen: 0 });
    }
    const amp = moving ? 1.8 : 1;
    const k = Math.min(1, dt * 8);
    for (const h of rig.hairSwayGroups) {
      const target = Math.sin(t * 2.4 + h.phase) * h.amplitude * amp;
      const obj = h.object;
      obj.rotation[h.axis] += (target - obj.rotation[h.axis]) * k;
    }
  };
  return g;
}
