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
assert.ok(css.includes('#emoteWrap{position:fixed;left:132px;right:8px;'));
assert.ok(app.includes("sit: '<circle"), '座る姿アイコン');
assert.ok(app.includes("stand: '<circle"), '立つ姿アイコン');
assert.ok(app.includes("moving ? '座っています…' : '立つ'"));
assert.ok(app.includes("'立っています…'"), '立つ途中も表示する');
assert.ok(app.includes('ソファの片側が使用中でも、空いているもう片側を選ぶ'),
  'ソファは空席側を選ぶ');
assert.ok(app.includes('SEAT_TRANSITION_SEC = 0.75'), '座る／立つ遷移時間');
assert.ok(app.includes("startSeatTransition('sit', seat)"), '一瞬で座らない');
assert.ok(app.includes("startSeatTransition('stand', seat)"), '一瞬で立たない');
assert.ok(!app.includes("btn.textContent = '立つ'"), '大きな文字ボタンにしない');
assert.ok(css.includes('#btnSeat{left:auto;right:140px;'), '横向きはミニマップとVercelツールバーを避ける');
// スマホ縦向きは右下のVercelツールバーと被らないよう左側へ置く
assert.ok(css.includes('#emoteWrap{left:60px;right:8px}'),
  'スマホ縦向きは固定チャットの横');
assert.ok(css.includes('#emoteBar{display:flex;gap:6px;min-width:0;max-width:100%;'));
assert.ok(css.includes('overflow-x:auto;overflow-y:hidden'));
assert.ok(css.includes('touch-action:pan-x'));
assert.ok(app.includes("popup.id = 'emotePopup'"), '並べ替えポップアップ');
assert.ok(app.includes('openEmotePopup'), '並べ替えを開く');
assert.ok(html.includes('id="chatVoice"'), '音声入力ボタン');
assert.ok(app.includes('webkitSpeechRecognition'), '音声入力対応');
assert.ok(app.includes('このブラウザでは音声入力を使えません'), '非対応表示');

// ブランド表記を不自然な文字行で出さない
assert.ok(html.includes('<title>展示室</title>'));
assert.ok(html.includes('展示室の街へ入ります'));
assert.ok(!html.includes('YuruWorks@Tokyo'), 'タイトル・ロード画面に出さない');


// BGM: 曲は家の中だけ。屋外順番再生は機能を残して隠す。
assert.ok(app.includes('const OUTDOOR_BGM_ENABLED = false;'),
  '屋外BGMは無効化して隠す');
assert.ok(app.includes('function buildOutdoorPlaylist()'),
  '屋外順番再生の機能自体は残す');
assert.ok(app.includes("const inRoom = loc.kind === 'room';"),
  '鳴るのは家の中だけ');
assert.ok(app.includes("const inStall = loc.kind === 'stall' && OUTDOOR_BGM_ENABLED;"),
  '屋台周辺では鳴らさない');
assert.ok(app.includes('if (!OUTDOOR_BGM_ENABLED || inRoom) { stopBgm(); return; }'),
  '家を出たら止まり、屋外では鳴らない');
assert.ok(!app.includes('順番に流れ'), '案内文に屋外再生を書かない');
assert.ok(app.includes("loc.kind === 'room' && panelData.bgm.title"),
  '曲名表示も家の中だけ');
// 曲コントロールは左上のメニュー／設定ボタンの下。ジョイスティックや
// チャット・エモボタンのある下部には置かない。
assert.ok(css.includes('#nowPlaying{position:fixed;left:10px;top:calc(168px'),
  '曲コントロールはメニュー下');
assert.ok(css.includes('#nowPlaying{left:10px;right:auto;top:calc(156px'),
  'スマホでも曲コントロールはメニュー下');
assert.ok(!/#nowPlaying\{[^}]*bottom:/.test(css),
  '曲コントロールを下部へ置かない');


// 展示室ビル自体が無い (街・家・屋台・中央公園だけ)
assert.ok(!html.includes('btnTown'), '街／ビル切り替えボタンを出さない');
assert.ok(!html.includes('btnElevator'), 'エレベーターボタンを出さない');
assert.ok(!app.includes('openElevator'), 'エレベーター画面を開かない');
assert.ok(!app.includes('展示室ビルへ</button>'), 'ビルへの案内文を出さない');
assert.ok(!app.includes('展示室ビルに移動'), 'ビルへ移動させない');
for (const gone of ['viewMode', 'currentFloor', 'buildGalleryFloor',
    'buildEventFloor', 'showFloor', 'spawnHall', 'teleportToRoom',
    'teleportToBooth', 'セントラルホール', 'イベントホール']) {
  assert.ok(!app.includes(gone), gone + ' が残っていない');
}
assert.ok(!html.includes('floorBadge'), '階表示を出さない');
assert.ok(app.includes('const STALL_DEFS = []'), '屋台として定義する');
assert.ok(app.includes("id: 'hall-'"), '屋台の保存済み展示を壊さないため旧IDを維持する');
assert.ok(app.includes("teleportToBuilding(num);"),
  '旧部屋直リンクは街の家として開く');

// 自分の家へはいつでも移動できる
assert.ok(html.includes('id="btnMyHome"'), '上部に自分の家ボタン');
assert.ok(html.includes('id="btnMove"'), '上部に移動メニューボタン');
assert.ok(app.includes('function goMyHome()'));
assert.ok(app.includes('teleportToBuilding(roomId, true)'),
  '自分の家の中へ直接移動する');
assert.ok(app.includes("myHomeButtonHtml('panelMyHome')"),
  '場所メニューの先頭にも自分の家ボタン');
assert.ok(app.includes("myHomeButtonHtml('moveMyHome')"),
  '移動メニューの先頭にも自分の家ボタン');
assert.ok(app.includes('地図から空き家を選んで家を持つ'),
  '家が無い人には空き家選択の導線を出す');
assert.ok(app.includes('ログインして家を持つ'),
  '未ログインの人にはログインの導線を出す');

// アバター設定: プレビューは固定、項目側だけスクロール
assert.ok(css.includes('#modalBody:has(>.avatar-layout){overflow:hidden'),
  'アバター設定ではモーダル全体をスクロールさせない');
assert.ok(/\.avatar-controls\{overflow-y:auto/.test(css),
  '項目側だけをスクロールさせる');
assert.ok(css.includes('.avatar-preview-wrap{position:static'),
  'プレビューは sticky 任せにせずスクロール領域の外に置く');
assert.ok(css.includes('grid-template-rows:auto minmax(0,1fr)'),
  'スマホ縦でもプレビュー行と項目スクロール行を分ける');
assert.ok(css.includes('@media (max-height:480px) and (orientation:landscape)'),
  'スマホ横向きのレイアウトもある');

// アバター設定: 裏側を止めてプレビューとサンプルを先に出す
assert.ok(app.includes('setAvatarSettingsFocus(true)'),
  '開く前に裏側の読み込みを止める');
assert.ok(app.includes("task.id.startsWith('avatar-thumb:')"),
  '集中モードはアバターのサンプルだけを進める');
assert.ok(app.includes('if (avatarSettingsOpen) setAvatarSettingsFocus(false)'),
  '閉じたら裏側の読み込みを再開する');
assert.ok(app.includes('renderPreviewNow(); // 開いた直後にキャラを出す'),
  'プレビューは次フレーム待ちにせず即描画する');
assert.ok(app.includes('renderPreviewNow(); // 選んだ髪・服などをすぐ反映する'),
  '選択変更もプレビューへ即反映する');
assert.ok(app.includes('priority: PRIORITY.bootstrap, label: \'アバターのサンプル\''),
  'サンプル画像は最優先で出す');
assert.ok(app.includes('if (!avatarSettingsOpen) renderer.render(scene, camera)'),
  '設定中は裏側の描画よりプレビューを優先する');
assert.ok(app.includes('まず設定画面自体を描画させる'),
  'キャラメイク画面はプレビュー生成で開く前に止めない');
assert.ok(!app.includes('assetQueue.pump(IS_MOBILE ? 10 : 14'),
  '開くときにサンプル画像をまとめて同期生成しない');
assert.ok(app.includes('次の描画フレームや裏側の読み込みを待たず、その場で視点を変える'),
  '一人称切り替えは押したらすぐ効く');
assert.ok(css.includes('button{touch-action:manipulation}'),
  'スマホ・タブレットでボタン操作を遅らせない');

// 家具は設定画面ではなく、自分の家の中で直接置き直す
assert.ok(html.includes('id="btnPlaceFurniture"'), '部屋の中に家具ボタン');
assert.ok(app.includes("openFurniturePalette()"), '家具パレットを直接開く');
assert.ok(app.includes('FURNITURE_MENU_CATEGORIES'), '家具メニューは項目ごとに整理する');
assert.ok(app.includes("label: 'くつろぐ'"), '家具カテゴリがある');
assert.ok(app.includes("label: '机・収納'"), '家具カテゴリがある');
assert.ok(app.includes("label: '飾る・灯り'"), '家具カテゴリがある');
assert.ok(app.includes('furnitureSampleImage'), '項目選択でサンプル画像を見る');
assert.ok(app.includes('id="furnitureSampleImage"'), 'サンプル画像要素がある');
assert.ok(app.includes('この家具を設置する'), 'サンプルから設置できる');
assert.ok(app.includes("mode: 'install'"), '設置モードがある');
assert.ok(app.includes('startFurnitureAdjustment(context, placed, nextItems)'),
  '設置直後に移動・向き変更へ移る');
assert.ok(app.includes('data-palette-move'), '既存家具もメニューから動かす');
assert.ok(app.includes('function isFurnitureOwner(id)'),
  '家具操作はオーナー判定を通す');
assert.ok(app.includes('authUser.roomId === id'),
  'オーナー以外には家具操作を出さない');
assert.ok(app.includes('openFurnitureActionBar(context, item.uid)'),
  '設置済み家具タップで操作を出す');
assert.ok(app.includes("id=\"furnitureActionMove\""), 'タップから移動できる');
assert.ok(app.includes("id=\"furnitureActionRotate\""), 'タップから向き変更できる');
assert.ok(app.includes("id=\"furnitureActionRemove\""), 'タップから撤去できる');
assert.ok(!app.includes('data-add-furniture'),
  '設定画面に家具配置入口を残さない');
assert.ok(!app.includes('家具の配置（'), '設定画面に家具配置欄を残さない');
assert.ok(app.includes('家具は部屋の中で直接置き直す'),
  '設定保存で家具を保持する');
assert.ok(css.includes('#furniturePalette{position:fixed'),
  '家具パレットは部屋の中に出す');
assert.ok(css.includes('bottom:calc(188px'),
  '家具パレットはスティックと重ならない');

// 窓と展示フレームを重ねない
assert.ok(app.includes('const frontX = 2.45;'),
  '正面展示はウィンドウ展示・出窓を避ける');
assert.ok(app.includes('z: centerZ - 1.75'),
  '右壁展示は側面窓と階段を避ける');
assert.ok(app.includes('windowDisplay: { x: -4.55'),
  'ウィンドウ展示は正面展示から離す');
assert.ok(app.includes('Math.min(1, 2.3 / displayWindowWidth)'),
  '大きい窓でも正面展示へ被らない');
assert.ok(app.includes('normalizeWindowParts'),
  '既存の家の窓も表示時に重なりを避ける');

console.log('ui-place-panel tests passed');

// プレビューのキャラが自動で上へ逃げない
assert.ok(app.includes('avatar.userData.animBaseY'),
  '上下動は基準位置へ足し、現在位置へ足し続けない');
assert.ok(app.includes('preview.avatar.position.set(0, 0, 0);'),
  'プレビューは毎フレーム原点へ戻す');
assert.ok(!app.includes('animateAvatar(preview.avatar, t / 130, true'),
  'プレビューで歩行アニメーションを回さない');
