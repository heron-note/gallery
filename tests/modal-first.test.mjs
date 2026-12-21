// 操作系の入口は、取得が終わるまで無反応にしない。
// 押したらまず画面 (読み込み中表示) を出し、取得後に中身を
// 差し替える。読み込み中に閉じられたら、後から勝手に出さない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function segment(start, end) {
  const from = app.indexOf(start);
  assert.ok(from >= 0, start + ' がある');
  const to = app.indexOf(end, from);
  assert.ok(to > from, end + ' がある');
  return app.slice(from, to);
}

// モーダル基盤: 表示・閉じるのたびに世代が進み、差し替え前に
// 世代と表示中かどうかを確かめられる
{
  const base = segment('let modalGeneration = 0;',
    "// 移動メニュー。自分の家へはいつでもここからも行ける。");
  assert.ok(base.includes('modalGeneration += 1;'),
    '表示と閉じるで世代が進む');
  assert.ok(base.includes('return modalGeneration;'),
    '開いたときの世代を受け取れる');
  assert.ok(base.includes(
    'return generation === modalGeneration && modalIsOpen();'),
    '閉じられた・別の画面へ移った後は差し替えない判定がある');
}

// 編集画面: 権限なしは即案内、権限ありは読み込み中を先に出す
{
  const edit = segment('async function openEdit(kind, id, editFloor) {',
    '/* ---------------- アバター設定 + プレビュー ---------------- */');
  const permission = edit.indexOf('if (!canEditSpace(kind, id)) {');
  const loading = edit.indexOf("openModal(editTitle,\n    '<p class=\"muted\">展示や曲の内容を読み込んでいます…</p>')");
  const fetching = edit.indexOf('await ensureFullSpace(kind, id, PRIORITY.operation);');
  assert.ok(permission >= 0 && permission < loading,
    '権限なしは取得を待たず即案内する');
  assert.ok(loading >= 0 && loading < fetching,
    '編集画面は取得より先に読み込み中を表示する');
  const beforeFetch = edit.slice(0, fetching);
  assert.ok(!beforeFetch.includes('id="editForm"'),
    '取得前に保存できる編集欄を出さない');
  assert.ok(!beforeFetch.includes('保存する</button>'),
    '取得前に保存ボタンを出さない');

  const guard = edit.indexOf('if (!modalStillCurrent(generation)) return;');
  const form = edit.indexOf('openModal(editTitle, html);');
  assert.ok(fetching < guard && guard < form,
    '閉じられた後は編集欄を後から出さない');

  const failure = edit.indexOf('内容を読み込めませんでした');
  const draft = edit.indexOf('const draft = JSON.parse(JSON.stringify(data));');
  assert.ok(edit.includes('heavyBefore && !loadedBefore &&'),
    '本体が要るのに取得できていない場合を判定する');
  assert.ok(failure > guard && failure < draft,
    '取得失敗は保存欄を出さずに失敗を伝える');
  assert.ok(edit.includes("id=\"editLoadClose\">閉じる</button>"),
    '取得失敗の画面から閉じられる');
}

// 空き家地図: 読み込み中を先に出し、結果で差し替える
{
  const house = segment('async function openHouseMap() {',
    'function openChangePassword() {');
  const loading = house.indexOf("openModal('地図から空き家を選ぶ',\n    '<p class=\"muted\">空き家の情報を読み込んでいます…</p>')");
  const fetching = house.indexOf("await authApi('/api/profile', { action: 'house-map' })");
  assert.ok(loading >= 0 && loading < fetching,
    '空き家地図は取得より先に読み込み中を表示する');
  assert.ok(house.includes('if (!modalStillCurrent(generation)) return;'),
    '閉じられた後は地図を後から出さない');
  const mine = house.indexOf("toast('あなたの家は家' + data.myRoomId + 'です');");
  assert.ok(mine > 0 &&
    house.lastIndexOf('closeModal();', mine) > fetching,
    '既に家がある場合は読み込み中画面を閉じてから知らせる');
  assert.ok(house.includes('空き家情報を取得できませんでした'),
    '取得失敗も画面の中で伝える');
  const guard = house.lastIndexOf('if (!modalStillCurrent(generation)) return;');
  assert.ok(guard < house.indexOf('if (!data.vacantCount) {'),
    '空きなし・地図の表示は閉じられていない場合だけ行う');
}

// ログイン画面 (未ログイン): ID・パスワード欄を先に出し、
// ほかのログイン方法だけを後から差し替える
{
  const login = segment('async function openLogin() {',
    '/* ---- 地図から空き家を選ぶ (Googleログイン後) ---- */');
  const modal = login.indexOf("const generation = openModal('ログイン',");
  const fetching = login.indexOf("await (await fetch('/api/config')).json()");
  assert.ok(modal >= 0 && modal < fetching,
    'ログイン画面は設定取得より先に表示する');
  const beforeFetch = login.slice(modal, fetching);
  assert.ok(beforeFetch.includes('id="passwordLoginForm"'),
    'ID・パスワード欄は取得前から使える');
  assert.ok(beforeFetch.includes('ほかのログイン方法を読み込んでいます…'),
    'ほかのログイン方法は読み込み中と分かる');
  assert.ok(beforeFetch.includes('https://note.com/nifty_sheep7386') &&
    beforeFetch.includes('のDMで、希望するプレイヤー名を添えて申し込んでください') &&
    beforeFetch.includes('こちらでアカウントを作成し、ID・パスワードをお渡しします'),
    'ID・パスワードはnoteのDM申し込みを受けてこちらで作成すると案内する');
  const guard = login.indexOf('if (!modalStillCurrent(generation)) return;');
  const fill = login.indexOf("const other = $('loginOtherMethods');");
  assert.ok(fetching < guard && guard < fill,
    '閉じられた後はログイン方法を後から差し替えない');
  assert.ok(!login.slice(fetching).includes('id="passwordLoginForm"'),
    '取得後に画面全体を作り直して入力を消さない');
}

// 点検済みで問題なし: 先に画面が出る入口・取得を待たない移動系
{
  const admin = segment('async function openAccountAdmin() {',
    'async function loadMcpTokens() {');
  assert.ok(admin.indexOf("openModal('ユーザー管理',") <
    admin.indexOf('loadAccountList();'),
    'ユーザー管理は画面を先に出してから一覧を取得する');
  assert.ok(admin.includes('<div id="accountList">読み込み中…</div>'),
    'ユーザー一覧は読み込み中と分かる');

  const exhibit = segment('function openExhibit(ref) {',
    'function openHelp() {');
  assert.ok(exhibit.includes('openModal(') && !exhibit.includes('await '),
    '展示の詳細は取得を待たずに開く');

  for (const [start, end] of [
    ['function openMoveMenu() {', "$('btnMove').addEventListener"],
    ['function goMyHome() {', 'function bindMyHomeButton(id) {'],
    ['function teleportToBuilding(idOrNum, inside, floor) {',
      '// 自分の家へはいつでも移動できる'],
  ]) {
    const move = segment(start, end);
    assert.ok(!move.includes('await '),
      start + ' は取得を待たずに動く');
  }
}

console.log('modal-first tests passed');
