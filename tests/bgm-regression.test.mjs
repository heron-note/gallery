// BGM・名前表示の回帰テスト。
// BGMは一度鳴っていたものが、自動再生拒否の取りこぼしで無音固定になった。
// 同じデグレを出さないため、再生再試行の経路を静的に固定する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../api/_auth.js', import.meta.url), 'utf8');
const accounts = readFileSync(new URL('../api/_accounts.js', import.meta.url), 'utf8');

// 自動再生が拒否されても「解除済み」にしない
assert.match(app, /function tryPlayBgm\(\)/, 'tryPlayBgm がある');
assert.match(app, /\.catch\(\(\) => \{ audioUnlocked = false;/,
  '再生拒否時は audioUnlocked を false に戻す');
assert.doesNotMatch(app, /if \(!audioUnlocked\) \{\s*audioUnlocked = true;/,
  '操作だけで解除済みにしない');

// 操作のたびに再試行する (once で終わらせない)
for (const ev of ['pointerdown', 'touchend', 'keydown']) {
  assert.match(app, new RegExp(`addEventListener\\('${ev}', retryBgmOnGesture`),
    `${ev} で BGM 再生を再試行する`);
}
assert.doesNotMatch(app, /retryBgmOnGesture, \{ once: true \}/,
  '再試行は一度きりにしない');

// 手動で止めたときだけ自動再開しない
assert.match(app, /bgmManualPause = true;/, '曲バー停止は手動停止として記録する');
assert.match(app, /if \(bgmMode === 'none' \|\| bgmManualPause \|\| !audio\.src\) return;/,
  '手動停止中は自動再生しない');

// 同じ部屋・同じ曲でも止まっていたら再試行する
assert.match(app, /else if \(audio\.paused && !bgmManualPause\)/,
  '同じ曲でも停止中なら再試行する');

// 退室時はモードにかかわらず必ず止める
assert.match(app, /function stopBgm\(\) \{[^}]*audio\.pause\(\); bgmMode = 'none';/s,
  'stopBgm は無条件に止める');
assert.match(app, /const OUTDOOR_BGM_ENABLED = false;/, '屋外BGMは隠したまま');

// ユーザー情報の名前はプレイヤー名だけ。Googleの実名を保存・表示しない
const authCode = (auth + accounts).split('\n')
  .filter((line) => !line.trim().startsWith('//')).join('\n');
assert.doesNotMatch(authCode, /claims\.name/,
  'Google claims.name (実名) を使わない');
assert.match(app, /プレイヤー名未設定/, '未設定時はプレイヤー名未設定と出す');

console.log('bgm/name regression tests passed');
