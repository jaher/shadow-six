/** Cut stone and broken rock. Unit texture coordinates are one complete scan. */
import * as THREE from 'three';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../../engine/scoped-assets.js';
import { sessionCache } from '../../engine/asset-cache.js';
import { loadCompressedTexture } from '../../engine/texture-memory.js';
import { antiTile } from '../anti-tiling.js';

const url = new URL('../../../assets/textures/stone/', import.meta.url).href;
const maps = new Map(), finishes = new Map();

function map(file) {
  return scopedMemo('quarry:map', maps, file, () => {
    const t = loadCompressedTexture(url + file + '.webp', image => {
      sessionCache.updateBytes('quarry:map:' + file, textureBytes(image));
    });
    t.name = url + file + '.webp';
    if (file.endsWith('_diff')) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

export function quarryStone(kind) {
  return scopedMemo('quarry:finish', finishes, kind, () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    m.name = 'quarry:' + kind;
    m.userData.dressing = true;
    if (typeof document === 'undefined') return m;
    m.map = map(kind + '_diff');
    m.normalMap = map(kind + '_nor');
    m.roughnessMap = m.aoMap = map(kind + '_arm');
    m.roughness = 1;
    // Keep the joint courses continuous across the carriageway.
    if (kind !== 'setts') antiTile(m, { kind: 'iso', rot: .53, grime: .31 });
    return m;
  }, { free: m => m.dispose() });
}
