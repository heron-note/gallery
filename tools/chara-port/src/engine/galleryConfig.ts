// 展示室ポート専用の追加設定 (CharaCraft-3D 本体には無い、展示室側の都合)。
// - 顔テクスチャの解像度: 展示室では full=512 / simple=256 に落とす
//   (本体は 1024 固定。Phase 0 実測で顔 1024 が1体約5.3MBと判明したため)。
// - テクスチャ共有キャッシュ: 同じパラメータのテクスチャはキャラごとに
//   作り直さず共有する。展示室の disposeGroup は userData.shared な
//   テクスチャを破棄しないので、共有物には印を付ける。
import * as THREE from 'three';

export const FACE_SIZE_FULL = 512;
export const FACE_SIZE_SIMPLE = 256;

let faceCanvasSize = FACE_SIZE_FULL;
export function setFaceCanvasSize(n: number): void {
  faceCanvasSize = n;
}
export function getFaceCanvasSize(): number {
  return faceCanvasSize;
}

/** 順序非依存の安定した文字列化 (キーの浅いソートのみ) */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? '';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const obj = value as Record<string, unknown>;
  return '{' + Object.keys(obj).sort()
    .map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

const texCache = new Map<string, THREE.Texture>();
const TEX_CACHE_CAP = 64;

/** 共有テクスチャを取り出す (LRU: 取り出しで末尾へ寄せる) */
export function sharedTextureGet(key: string): THREE.Texture | undefined {
  const tex = texCache.get(key);
  if (tex) {
    texCache.delete(key);
    texCache.set(key, tex);
  }
  return tex;
}

/** 共有テクスチャを登録する。上限を超えたら古いものから破棄する。 */
export function sharedTextureSet(key: string, tex: THREE.Texture): void {
  tex.userData.shared = true;
  if (texCache.has(key)) texCache.delete(key);
  texCache.set(key, tex);
  while (texCache.size > TEX_CACHE_CAP) {
    const oldest = texCache.keys().next().value as string;
    const old = texCache.get(oldest);
    texCache.delete(oldest);
    // 使用中のテクスチャでも dispose は GPU 側の解放だけで、
    // 再描画時に three が再アップロードする。
    if (old) old.dispose();
  }
}

export function sharedTextureCacheSize(): number {
  return texCache.size;
}
