// Vercel Function: /api の単一入口 (ディスパッチャ)。
//
// 構造 (2026-12-25 変更): Vercel Hobby の関数数上限
// (1デプロイあたり Serverless Functions 12個まで) で全デプロイが
// 失敗した事故を受け、api/ のエンドポイントファイルはこの1個だけに
// 集約した。各処理の実体は api/_<name>.js の共有モジュールに置き、
// vercel.json の rewrites が /api/<name> を
// /api/index?__path=<name> へ振り分ける。ここでは __path を見て
// 対応モジュールへ渡すだけで、URL・メソッド・応答形式は従来どおり
// (下流には __path を取り除いた元のURLを復元して渡す)。
//
// エンドポイントを増やすときは、api/_<name>.js を追加して
// 下の ROUTES と vercel.json の rewrites に1行ずつ足すだけ。
// 関数ファイルは増えないので、上限事故は再発しない。
import { send } from './_auth.js';
import stateHandler from './_state.js';
import previewHandler from './_preview.js';
import assetHandler from './_asset.js';
import multiHandler from './_multi.js';
import profileHandler from './_profile.js';
import accountsHandler from './_accounts.js';
import mcpHandler from './_mcp.js';
import facebookHandler from './_facebook.js';
import ogpHandler from './_ogp.js';
import ogpImageHandler from './_ogp-image.js';
import configHandler from './_config.js';

export const ROUTES = {
  state: stateHandler,
  preview: previewHandler,
  asset: assetHandler,
  multi: multiHandler,
  profile: profileHandler,
  accounts: accountsHandler,
  mcp: mcpHandler,
  facebook: facebookHandler,
  ogp: ogpHandler,
  'ogp-image': ogpImageHandler,
  config: configHandler,
};

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const name = url.searchParams.get('__path') || '';
  const fn = ROUTES[name];
  if (!fn) {
    send(res, 404, { ok: false, reason: 'not-found' });
    return;
  }
  // 下流の処理には、統合前と同一のURL (/api/<name>?...) を見せる。
  url.searchParams.delete('__path');
  const qs = url.searchParams.toString();
  req.url = '/api/' + name + (qs ? '?' + qs : '');
  await fn(req, res);
}
