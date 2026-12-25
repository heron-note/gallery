// CharaCraft モデル組み込み Phase 1 (20261225-deployfix1) の回帰テスト。
// - chara パラメータの正規化 (未知値・範囲外・型違いを既定へ)
// - プロフィール保存・presence の検証で model/chara が通ること
// - 自キャラだけ新モデル、他人は従来モデルという配線の静的確認
// - エンジンポート (顔512・テクスチャ共有・影削減) の同梱確認
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  DEFAULT_CHARA_PARAMS, CHARA_PRESETS, normalizeCharaParams, charaPresetParams,
} from '../public/chara-params.js';
import { normalizeAvatarCatalog } from '../public/avatar-catalog.js';
import { sanitizeProfile } from '../api/_auth.js';

// ---- normalizeCharaParams: 完全な形が返る ----
{
  const p = normalizeCharaParams(null);
  assert.deepEqual(p, normalizeCharaParams({}));
  for (const key of Object.keys(DEFAULT_CHARA_PARAMS)) {
    assert.ok(key in p, '欠けた項目が補完される: ' + key);
  }
  // 展示室で使わない項目は常に既定
  assert.equal(p.pose, 'idle');
  assert.equal(p.autoRotate, false);
  assert.equal(p.vtuberTrack, false);
  assert.equal(p.lipSyncTest, false);
}
// 未知の列挙値は既定へ、範囲外の数値はクランプ、色は #rrggbb のみ
{
  const p = normalizeCharaParams({
    hairStyle: 'no-such-style', eyeSize: 99, eyeHeight: -9,
    hairColor: 'red', skinColor: '#AABBCC', ahoge: 'yes', height: 1.1,
    unknownField: 123,
  });
  assert.equal(p.hairStyle, DEFAULT_CHARA_PARAMS.hairStyle);
  assert.equal(p.eyeSize, 1.32);
  assert.equal(p.eyeHeight, -0.14);
  assert.equal(p.hairColor, DEFAULT_CHARA_PARAMS.hairColor);
  assert.equal(p.skinColor, '#aabbcc');
  assert.equal(p.ahoge, DEFAULT_CHARA_PARAMS.ahoge);
  assert.equal(p.height, 1.1);
  assert.ok(!('unknownField' in p), '未知キーは持ち込まない');
}
// プリセットはそのまま通る (正規化で形が壊れない)
for (const preset of CHARA_PRESETS) {
  const p = charaPresetParams(preset.id);
  assert.equal(p.hairStyle, preset.params.hairStyle, preset.id);
  assert.equal(p.topStyle, preset.params.topStyle, preset.id);
  assert.equal(p.bodyType, preset.params.bodyType, preset.id);
}
assert.deepEqual(charaPresetParams('no-such-id'), normalizeCharaParams({}));

// ---- プロフィール保存の検証 (sanitizeProfile) ----
{
  const preset = CHARA_PRESETS[0];
  const profile = sanitizeProfile({
    avatar: {
      name: 'テスト', model: 'chara', charaPreset: preset.id,
      chara: Object.assign({}, preset.params, { eyeSize: 99 }),
    },
    volume: 0.5, muted: false,
  });
  assert.equal(profile.avatar.model, 'chara');
  assert.equal(profile.avatar.charaPreset, preset.id);
  assert.equal(profile.avatar.chara.eyeSize, 1.32, '保存時にもクランプされる');
  assert.equal(profile.avatar.chara.hairStyle, preset.params.hairStyle);
  // 従来形式 (model 無し) は round のまま壊れない
  const legacy = sanitizeProfile({ avatar: { name: '旧' } });
  assert.equal(legacy.avatar.model, 'round');
  assert.equal(legacy.avatar.chara, null);
  assert.equal(legacy.avatar.hairStyle, 'bob');
  // 不正な chara は null に落ちる
  const bad = sanitizeProfile({ avatar: { model: 'chara', chara: 'text' } });
  assert.equal(bad.avatar.chara, null);
  assert.equal(bad.avatar.charaPreset, '');
}
// 従来カタログの正規化は従来どおり (model を勝手に足さない)
{
  const a = normalizeAvatarCatalog({ hairStyle: 'bob' });
  assert.equal(a.hairStyle, 'bob');
  assert.ok(!('model' in a));
}

// ---- 配線の静的確認 ----
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.match(app, /function buildSelfAvatar\(cfg\)/);
assert.match(app, /player\.avatar = buildSelfAvatar\(state\.avatar\)/,
  '自キャラ生成が種別切替を通る');
assert.match(app, /preview\.avatar = buildSelfAvatar\(/,
  '設定プレビューも種別切替を通る');
assert.match(app, /u\.avatar = buildAvatar\(Object\.assign\(\{\}, peer\.avatar/,
  '他ユーザーは従来モデルのまま');
assert.match(app, /avatar\.userData\.charaTick/, 'まばたき・髪揺れの接続');
assert.match(app, /avatarModelSelect/, '設定画面のモデル切替');
assert.match(app, /charaPresetSelect/, '設定画面のプリセット選択');
assert.match(app, /avatar\.model = a\.model === 'chara' \? 'chara' : 'round'/,
  'クライアント正規化で model が通る');

// ---- エンジンポートの同梱確認 ----
assert.ok(existsSync(new URL('../public/chara-engine.js', import.meta.url)),
  'chara-engine.js がある');
const engine = readFileSync(new URL('../public/chara-engine.js', import.meta.url), 'utf8');
assert.match(engine, /buildCharaCharacter/, 'エンジン入口がある');
assert.match(engine, /charaModelStats/, '統計関数がある');
assert.match(engine, /FACE_SIZE_FULL = 512/, '顔テクスチャは 512 が既定');
assert.match(engine, /FACE_SIZE_SIMPLE = 256/, '簡略版は顔 256');
const wrapper = readFileSync(new URL('../public/chara-avatar.js', import.meta.url), 'utf8');
assert.match(wrapper, /facadeJoint\(rig\.rightHip/, '左右ミラーの関節接続');
assert.match(wrapper, /tier: opts\.tier/, '段階化 (tier) がエンジンへ渡る');
assert.match(engine, /trimShadowCasters/, '影キャスター削減がエンジン側にある');

console.log('chara-avatar.test.mjs: ALL OK');
