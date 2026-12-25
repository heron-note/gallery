// 部屋設定MCP: 権限・トークン失効・展示/BGM/外観/内装/家具・操作記録・
// note取得の解釈と差し替え (固定応答データ、実noteへは行かない)。
import assert from 'node:assert';
import { createMemoryStore } from '../api/_store.js';
import {
  callMcpTool, parseNoteHtml, validateNoteUrl, fetchNoteArticles,
} from '../api/_mcp.js';

const store = createMemoryStore();
const a = await store.issueAccount({
  displayName: '花子', memo: '', loginId: 'g-test-a', passwordHash: 'x' });
const b = await store.issueAccount({
  displayName: '太郎', memo: '', loginId: 'g-test-b', passwordHash: 'x' });
const roomA = a.account.roomId, roomB = b.account.roomId;
const oldTok = await store.createMcpToken({
  accountId: a.account.accountId, scope: 'write', label: 'old' });
const writeTok = await store.createMcpToken({
  accountId: a.account.accountId, scope: 'write', label: 'test' });
assert.equal(writeTok.expiresAt, null, '有効期限なし');
assert.equal(await store.verifyMcpToken(oldTok.token), null,
  '再発行で古いトークンは使えない');
const activeForA = (await store.listMcpTokens())
  .filter((t) => t.accountId === a.account.accountId && !t.revokedAt);
assert.equal(activeForA.length, 1, '有効なトークンは常に1つ');
const superTok = await store.createMcpToken({
  accountId: null, superuser: true, scope: 'write' });
const authW = await store.verifyMcpToken(writeTok.token);
const authR = { ...authW, scope: 'read' };
const authS = await store.verifyMcpToken(superTok.token);
assert.ok(authW && authS);
assert.equal(await store.verifyMcpToken('mcp_wrong'), null);
assert.equal(await store.verifyMcpToken(''), null);
// 平文が保存されていない
assert.ok(!JSON.stringify(await store.listMcpTokens()).includes(writeTok.token));

// 自分の家だけ / 他人の家は不可 / スーパーは全家
let r = await callMcpTool(store, authW, 'list_my_houses', {});
assert.equal(r.houses[0].roomId, roomA);
r = await callMcpTool(store, authW, 'get_house', { roomId: roomB });
assert.equal(r.error, 'forbidden');
r = await callMcpTool(store, authS, 'get_house', { roomId: roomB });
assert.equal(r.roomId, roomB);
// 読むだけトークンは変更不可
r = await callMcpTool(store, authR, 'set_bgm', { title: 'x', url: 'https://example.com/a.mp3' });
assert.equal(r.error, 'read-only-token');

// 展示差し替え・BGM・外観・内装・家具・名前看板・階数
r = await callMcpTool(store, authW, 'set_exhibit', {
  index: 0, title: '新展示', url: 'https://note.com/x/n/n1234567890a',
  imageUrl: 'https://example.com/i.jpg' });
assert.equal(r.ok, true);
assert.equal(r.space.exhibits[0].title, '新展示');
r = await callMcpTool(store, authW, 'set_bgm', {
  title: '曲', url: 'https://example.com/a.mp3' });
assert.equal(r.space.bgm.title, '曲');
r = await callMcpTool(store, authW, 'set_exterior', {
  exterior: { wallMaterial: 'brick', roofStyle: 'flat', wallColor: '#112233',
    options: { awning: 'wide' } } });
assert.equal(r.space.exterior.wallMaterial, 'brick');
assert.equal(r.space.exterior.roofStyle, 'flat');
r = await callMcpTool(store, authW, 'set_exterior', {
  exterior: { wallMaterial: 'unknown-material' } });
assert.equal(r.space.exterior.wallMaterial, 'brick'); // 未知IDで消えない
r = await callMcpTool(store, authW, 'set_interior', {
  floorMaterial: 'walnut', wallMaterial: 'cloth', wallColor: '#445566' });
assert.equal(r.space.interior.floorMaterial, 'walnut');
assert.equal(r.space.wallColor, '#445566');
r = await callMcpTool(store, authW, 'set_furniture', {
  furniture: [{ id: 'table', x: 1, z: 0, ry: 0 }, { id: 'unknown' }] });
assert.equal(r.space.interior.furniture.length, 1);
assert.equal(r.space.interior.furniture[0].id, 'table');
r = await callMcpTool(store, authW, 'set_house_name_sign', {
  name: '花子の家', sign: 'はなこ' });
assert.equal(r.space.name, '花子の家');
r = await callMcpTool(store, authW, 'set_floors', { floors: 9 });
assert.equal(r.space.building.floors, 3); // 範囲外は丸める

// note URL検証 (想定外宛先を防ぐ)
assert.ok(validateNoteUrl('https://note.com/heron'));
assert.ok(validateNoteUrl('https://note.com/heron/m/m1234567890a'));
assert.equal(validateNoteUrl('https://example.com/heron'), null);
assert.equal(validateNoteUrl('http://note.com/heron'), null);
assert.equal(validateNoteUrl('https://note.com@evil.example/heron'), null);
assert.equal(validateNoteUrl('https://note.com/heron/settings'), null);

// note解釈 (固定応答)
const fixture = '<script id="__NEXT_DATA__" type="application/json">' +
  JSON.stringify({ props: { pageProps: { notes: [
    { key: 'n1111111111a', name: '新しい記事', publishAt: '2026-12-17T10:00:00+09:00',
      eyecatch: 'https://example.com/new.jpg', user: { urlname: 'heron' } },
    { key: 'n2222222222b', name: '古い記事', publishAt: '2026-12-16T10:00:00+09:00',
      eyecatch: 'https://example.com/old.jpg', user: { urlname: 'heron' } },
  ] } } }) + '</script>';
const parsed = parseNoteHtml(fixture, 'https://note.com/heron', 8);
assert.equal(parsed.articles.length, 2);
assert.equal(parsed.articles[0].title, '新しい記事');
assert.equal(parsed.articles[0].url, 'https://note.com/heron/n/n1111111111a');
assert.equal(parsed.articles[0].thumbnailUrl, 'https://example.com/new.jpg');
// プロフィールは creators 公開API (JSON) から拾う
const apiFixture = JSON.stringify({ data: { isLastPage: true, contents: [
  { key: 'n1111111111a', name: '新しい記事', status: 'published',
    publishAt: '2026-12-17T10:00:00+09:00',
    eyecatch: 'https://example.com/new.jpg', user: { urlname: 'heron' } },
  { key: 'n2222222222b', name: '古い記事', status: 'published',
    publishAt: '2026-12-16T10:00:00+09:00',
    eyecatch: 'https://example.com/old.jpg', user: { urlname: 'heron' } },
] } });
const fakeFetch = async (u) => ({
  ok: true, url: 'https://note.com/heron',
  text: async () => (String(u).includes('/api/') ? apiFixture : fixture) });
const fetched = await fetchNoteArticles('https://note.com/heron', 8, fakeFetch);
assert.equal(fetched.articles.length, 2);
assert.equal(fetched.articles[0].title, '新しい記事');
assert.equal(fetched.articles[0].url, 'https://note.com/heron/n/n1111111111a');
assert.equal((await fetchNoteArticles('https://evil.example/x', 8, fakeFetch)).error,
  'invalid-note-url');
// 回帰: プロフィールから0件のとき、空の成功にせず拾えなかったことを返す
const emptyFetch = async () => ({
  ok: true, url: 'https://note.com/heron',
  text: async () => JSON.stringify({ data: { isLastPage: true, contents: [] } }) });
const emptyFetched = await fetchNoteArticles(
  'https://note.com/heron', 8, emptyFetch);
assert.equal(emptyFetched.error, 'note-articles-not-found');
assert.equal(emptyFetched.articles, undefined);

// 対応確認 → 固定枠を守って差し替え
const preview = await callMcpTool(store, authW, 'preview_note_exhibits',
  { url: 'https://note.com/heron', limit: 8, keepIndexes: [0] },
  { fetchImpl: fakeFetch });
assert.equal(preview.mapping.length, 2);
assert.equal(preview.mapping[0].index, 1); // 固定枠0を飛ばす
assert.equal(preview.mapping[0].next.title, '新しい記事');
// 回帰: 対応表に画像を持たせない (展示へ画像は保存しない)
assert.equal(preview.mapping[0].next.imageUrl, undefined);
r = await callMcpTool(store, authW, 'apply_note_exhibits',
  { url: 'https://note.com/heron', keepIndexes: [0] }, { fetchImpl: fakeFetch });
assert.equal(r.error, 'confirm-required');
r = await callMcpTool(store, authW, 'apply_note_exhibits',
  { url: 'https://note.com/heron', keepIndexes: [0], confirm: true },
  { fetchImpl: fakeFetch });
assert.equal(r.ok, true);
assert.equal(r.space.exhibits[0].title, '新展示'); // 固定枠は不変
assert.equal(r.space.exhibits[1].title, '新しい記事');
assert.equal(r.space.exhibits[2].title, '古い記事');
// 回帰: 差し替え後の展示は title+url のみ。サムネイルは保存しない
// (表示時にリンク先の og:image を取得する元の仕様)
assert.equal(r.space.exhibits[1].url, 'https://note.com/heron/n/n1111111111a');
assert.equal(r.space.exhibits[1].imageUrl, '');
assert.ok(!r.space.exhibits[1].dataUrl);
assert.equal(r.space.exhibits[2].imageUrl, '');
assert.ok(!r.space.exhibits[2].dataUrl);
// 他人の家へのnote差し替えは不可
r = await callMcpTool(store, authW, 'apply_note_exhibits',
  { roomId: roomB, url: 'https://note.com/heron', confirm: true },
  { fetchImpl: fakeFetch });
assert.equal(r.error, 'forbidden');

// 操作記録: 誰が・どの家に・note出典
const audit = await store.listAudit({ limit: 50 });
const noteEntry = audit.entries.find((e) => e.action === 'mcp-apply-note-exhibits');
assert.ok(noteEntry);
assert.equal(noteEntry.detail.noteUrl, 'https://note.com/heron');
assert.equal(noteEntry.detail.applied, 2);
assert.equal(noteEntry.detail.roomId, roomA);
assert.ok(audit.entries.some((e) => e.action === 'mcp-set-exhibit'));

// 失効後は使えない
assert.equal(await store.revokeMcpToken(writeTok.tokenId), true);
assert.equal(await store.verifyMcpToken(writeTok.token), null);
console.log('room-mcp tests passed');
