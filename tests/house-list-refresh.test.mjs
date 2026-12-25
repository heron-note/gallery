// 家一覧の古い入居状態が出続ける問題の回帰テスト。
// 家一覧は開いた瞬間の共有状態で描かれるため、(1) 起動直後の代替状態
// (端末保存 or シード) のまま一覧を開く、(2) 一覧を開いている間は
// 共有状態の取り直しが保留される、が重なると古い表示が固定された。
// 修正: 読み取り専用の家一覧は保留の対象外にし、取り直しのたびに
// 一覧を描き直す。ここではその配線 (ソース確認) を固定する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const segment = (start, end) => {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'segment missing: ' + start);
  return app.slice(a, b);
};

// 一覧の開閉を検知する部品と、描き直しの受け口が揃っている。
for (const needle of [
  'let buildingListRenderFn = null;',
  'function buildingListIsOpen() {',
  "loadContext.modalKind === 'building-list'",
  'function rerenderBuildingListIfOpen() {',
]) {
  assert.ok(app.includes(needle), 'missing: ' + needle);
}

// openBuildingList が描画関数を登録し、closeModal が解除する。
{
  const open = segment('function openBuildingList() {', 'let placeMenuOpen = false;');
  assert.ok(open.includes('buildingListRenderFn = render;'));
  assert.ok(open.includes("setModalLoadContext('building-list');"));
  const close = segment('function closeModal() {', "$('modalClose')");
  assert.ok(close.includes('buildingListRenderFn = null;'));
}

// refreshSharedState: 家一覧だけは保留せず、反映後に一覧を描き直す。
{
  const refresh = segment('async function refreshSharedState(rev) {',
    'function pollMultiSoon()');
  assert.ok(refresh.includes('(modalIsOpen() && !buildingListIsOpen())'));
  assert.ok(refresh.includes('rerenderBuildingListIfOpen();'));
  // 編集系モーダルの保留そのものは維持されている。
  assert.ok(refresh.includes('avatarSettingsOpen || loginLoadPaused()'));
  assert.ok(refresh.includes('sharedStateRefreshPendingRev = rev;'));
}

console.log('house-list-refresh.test.mjs OK');
