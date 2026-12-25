// 展示室ポートの入口。CharaCraft-3D の buildCharacter を、展示室の
// 重さ対策 (顔解像度の段階化・影キャスターの削減) を噛ませて公開する。
import * as THREE from 'three';
import { CharacterParams } from './types/character';
import { buildCharacter, CharacterRig } from './engine/characterBuilder';
import {
  FACE_SIZE_FULL, FACE_SIZE_SIMPLE, setFaceCanvasSize, sharedTextureCacheSize,
} from './engine/galleryConfig';

export { DEFAULT_CHARACTER, CHARACTER_PRESETS } from './data/presets';
export type { CharacterParams, CharacterPreset } from './types/character';
export type { CharacterRig } from './engine/characterBuilder';

export type CharaTier = 'full' | 'simple';

export interface CharaBuildOptions {
  /** full: 自分など近距離用 (顔512・影は主要部品のみ)
   *  simple: 遠方の他人用 (顔256・影なし) */
  tier?: CharaTier;
  /** full のときに影を落としてよいメッシュ数 (三角形の大きい順) */
  shadowKeep?: number;
}

export interface CharaModelStats {
  meshes: number;
  triangles: number;
  shadowCasters: number;
  shadowTriangles: number;
  textureCount: number;
  textureBytes: number; // ミップマップ込み概算 (Phase 0 と同じ物差し)
  geometryBytes: number;
}

function triangleCount(geo: THREE.BufferGeometry): number {
  if (!geo || !geo.attributes || !geo.attributes.position) return 0;
  return Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3);
}

/** モデルの構造量を数える (Phase 0 実測と同じ定義) */
export function charaModelStats(root: THREE.Object3D): CharaModelStats {
  let meshes = 0, triangles = 0, shadowCasters = 0, shadowTriangles = 0;
  let geometryBytes = 0;
  const texMap = new Map<THREE.Texture, number>();
  const geoSeen = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const tris = triangleCount(mesh.geometry as THREE.BufferGeometry);
    triangles += tris;
    if (mesh.castShadow) { shadowCasters++; shadowTriangles += tris; }
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (geo && !geoSeen.has(geo)) {
      geoSeen.add(geo);
      for (const k in geo.attributes) geometryBytes += geo.attributes[k].array.byteLength;
      if (geo.index) geometryBytes += geo.index.array.byteLength;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      for (const slot of ['map', 'bumpMap'] as const) {
        const tex = (m as unknown as Record<string, THREE.Texture | null>)[slot];
        if (tex && tex.image && !texMap.has(tex)) {
          const img = tex.image as { width?: number; height?: number };
          const w = img.width || 0, h = img.height || 0;
          // RGBA 4byte/px、ミップマップ込みは約 4/3 倍
          texMap.set(tex, Math.round(w * h * 4 * 4 / 3));
        }
      }
    }
  });
  let textureBytes = 0;
  for (const b of texMap.values()) textureBytes += b;
  return {
    meshes, triangles, shadowCasters, shadowTriangles,
    textureCount: texMap.size, textureBytes, geometryBytes,
  };
}

/**
 * 影を落とすメッシュを主要部品だけに絞る。
 * 元モデルは 74 メッシュが影を落とし、描画を約+50%増やしていた
 * (Phase 0 実測)。三角形の大きい順に keep 個だけ残す。
 */
export function trimShadowCasters(root: THREE.Object3D, keep: number): void {
  const casters: { mesh: THREE.Mesh; tris: number }[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.castShadow) {
      casters.push({ mesh, tris: triangleCount(mesh.geometry as THREE.BufferGeometry) });
    }
  });
  casters.sort((a, b) => b.tris - a.tris);
  casters.forEach((c, i) => { if (i >= keep) c.mesh.castShadow = false; });
}

/** 展示室用にキャラを生成する。生成は同期処理なので解像度切替は安全。 */
export function buildCharaCharacter(
  params: CharacterParams,
  opts: CharaBuildOptions = {},
): CharacterRig {
  const tier: CharaTier = opts.tier === 'simple' ? 'simple' : 'full';
  setFaceCanvasSize(tier === 'simple' ? FACE_SIZE_SIMPLE : FACE_SIZE_FULL);
  const rig = buildCharacter(params);
  trimShadowCasters(rig.root, tier === 'simple' ? 0 : (opts.shadowKeep ?? 8));
  return rig;
}

export function charaTextureCacheSize(): number {
  return sharedTextureCacheSize();
}
