// UI表示状態の確認: 左下の常時パネル廃止、左上の半透明表示、
// 設定・メニューはボタンで開く、録画UI非表示、ブランド表記。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

// 左下常時パネルは無い
assert.ok(!html.includes('roomPanel'), '常時パネル要素が残っていない');
assert.ok(!css.includes('#roomPanel'), '常時パネルのCSSが残っていない');
assert.ok(!app.includes('roomPanel'), '常時パネルのJS参照が残っていない');

// 左上の半透明表示と小さなボタン
assert.ok(html.includes('id="placeBadge"'));
assert.ok(html.includes('id="placeTitle"'));
assert.ok(html.includes('id="placeSub"'));
assert.ok(html.includes('id="btnPlaceMenu"'));
assert.ok(html.includes('id="btnPlaceSettings"'));
const badge = css.match(/#placeBadge\{[^}]*\}/)[0];
assert.ok(badge.includes('left:10px'), '左上に置く');
assert.ok(/top:calc\(6[04]px/.test(badge), 'トップバー直下に置く');
assert.ok(badge.includes('rgba(255,251,243,.55)'), '半透明背景で景色が見える');
assert.ok(badge.includes('pointer-events:none'), '景色の操作を塞がない');
assert.ok(!badge.includes('bottom:'), '下部を塞がない');

// 設定・メニューは押したときだけ開く
assert.ok(app.includes("$('btnPlaceMenu').addEventListener('click', openPlaceMenu)"));
assert.ok(app.includes("$('btnPlaceSettings').addEventListener('click'"));
assert.ok(app.includes('function openPlaceMenu()'));
assert.ok(app.includes("settingsBtn.classList.toggle('hidden'"),
  '設定ボタンは編集できる場所でのみ出す');
// 看板クリックでも常時パネルではなくメニューを開く
assert.ok(app.includes('openPlaceMenu();'));

// 録画・追従のUI非表示でバッジ・ボタン・座るボタンも消える
assert.ok(css.includes('body.recording-hide #placeBadge'));
assert.ok(css.includes('body.recording-hide #placeActions'));
assert.ok(css.includes('body.recording-hide #btnSeat'));

// 座る/立つは右側エモーション上の小さな姿アイコンで、中央のキャラに被らない
assert.ok(!/#btnSeat\{[^}]*left:50%/.test(css), '中央に置かない');
assert.ok(/#btnSeat\{[^}]*width:44px[^}]*height:44px/.test(css));
assert.ok(css.includes('#emoteWrap{position:fixed;right:'));
assert.ok(app.includes("sit: '<circle"), '座る姿アイコン');
assert.ok(app.includes("stand: '<circle"), '立つ姿アイコン');
assert.ok(app.includes("setSeatButton(btn, 'stand', '立つ'"));
assert.ok(!app.includes("btn.textContent = '立つ'"), '大きな文字ボタンにしない');
assert.ok(css.includes('#btnSeat{position:fixed;right:140px'), '横向きはミニマップとVercelツールバーを避ける');
// スマホ縦向きは右下のVercelツールバーと被らないよう左側へ置く
assert.ok(css.includes('#emoteWrap{bottom:calc(184px + env(safe-area-inset-bottom));left:10px;right:auto'),
  'スマホ縦向きのエモーションは左側');
// 開いてもエモーションボタン自体が動かないよう、バーはボタンの上に開く
assert.ok(app.indexOf('id="emoteBar"') < app.indexOf('id="btnSeat"'));
assert.ok(app.indexOf('id="btnSeat"') < app.indexOf('id="btnEmoteToggle"'));

// ブランド表記を不自然な文字行で出さない
assert.ok(html.includes('<title>展示室</title>'));
assert.ok(html.includes('展示室の街へ入ります'));
assert.ok(!html.includes('YuruWorks@Tokyo'), 'タイトル・ロード画面に出さない');


// BGM: 曲は部屋の中だけ。屋外順番再生は機能を残して隠す。
assert.ok(app.includes('const OUTDOOR_BGM_ENABLED = false;'),
  '屋外BGMは無効化して隠す');
assert.ok(app.includes('function buildHallPlaylist()'),
  '屋外順番再生の機能自体は残す');
assert.ok(app.includes("const inRoom = loc.kind === 'room';"),
  '鳴るのは部屋の中だけ');
assert.ok(app.includes("const inBooth = loc.kind === 'booth' && OUTDOOR_BGM_ENABLED;"),
  '屋台・ブース周辺では鳴らさない');
assert.ok(app.includes('if (!OUTDOOR_BGM_ENABLED || inRoom) { stopBgm(); return; }'),
  '部屋を出たら止まり、屋外では鳴らない');
assert.ok(!app.includes('順番に流れ'), '案内文に屋外再生を書かない');
assert.ok(app.includes("loc.kind === 'room' && panelData.bgm.title"),
  '曲名表示も部屋の中だけ');

console.log('ui-place-panel tests passed');
