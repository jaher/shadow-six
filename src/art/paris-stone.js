import { DoubleSide, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2 } from 'three';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { scopedMemo, textureBytes, pendingTextureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { antiTile } from './anti-tiling.js';

const BASE = new URL('../../assets/textures/paris/', import.meta.url).href;
const maps = new Map(), finishes = new Map();
const tint = {
  stone_limestone: 0xeeeade, stone_pale: 0xfffefa, stone_warm: 0xf9eadd, stone_aged: 0xd7cec0,
  roof_slate: 0xf9fbff, stone_trim: 0xede7d9,
};

// In the city blocks one UV unit covers 2.5 metres. Lay seven courses,
// with the long axis of each 5 × 2.5 m panel along the wall. V runs down.
function scan(kind, finish) {
  const key = finish + '_' + kind;
  return scopedMemo('paris:cut', maps, key, () => {
    const t = loadCompressedTexture(BASE + key + '.webp', image =>
      sessionCache.updateBytes('paris:cut:' + key, textureBytes(image)));
    t.flipY = finish === 'oak';
    t.wrapS = t.wrapT = RepeatWrapping;
    if (finish === 'trim') t.repeat.setScalar(2.9);
    if (finish === 'stone') t.repeat.set(.5, 1);
    if (finish === 'oak') t.repeat.setScalar(2.25);
    t.anisotropy = 8;
    if (kind === 'diff') t.colorSpace = SRGBColorSpace;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

export function cutStone(name) {
  if (!Object.hasOwn(tint, name)) return null;
  if (typeof document === 'undefined') return new MeshStandardMaterial({name: 'paris:' + name, color: tint[name]});
  return scopedMemo('paris:cutStone', finishes, name, () => {
    const slate = name === 'roof_slate';
    const key = slate ? 'slate' : name === 'stone_trim' ? 'trim' : 'stone';
    const arm = scan('arm', key);
    const mat = new MeshStandardMaterial({
      name: 'paris:' + name, color: tint[name],
      map: scan('diff', key), normalMap: scan('nor', key), normalScale: new Vector2().setScalar(slate ? 1 : 1.26),
      roughnessMap: arm, aoMap: arm, emissive: slate ? 0x161e28 : 0x28251e, emissiveIntensity: .14,
    });
    if (slate) mat.side = DoubleSide;
    // The faubourg shells include single-sided reveals. Back-only shadow
    // casting lets the sun through the wall in diagonal bands below sills.
    else mat.shadowSide = DoubleSide;
    return antiTile(mat, { kind: 'shift', macro: 1.42, grain: slate ? [1.16,.49] : [1.22,.39], grime: slate ? .1 : .61, rot: 0 });
  }, { free: mat => mat.dispose() });
}

// The enamel fills most of the casting pores. Both finishes use the same
// measured surface response with a shallower relief on the painted iron.
export function streetJoinery(name) {
  return scopedMemo('paris:cutStone', finishes, name, () => {
    const iron = name === 'paris_green';
    const mat = new MeshStandardMaterial({
      name: 'paris:' + name, color: iron ? 0x204832 : 0x926541,
      metalness: iron ? .12 : 0, roughness: iron ? .91 : 1,
      normalScale: new Vector2().setScalar(iron ? .43 : 1.14),
    });
    if (typeof document === 'undefined') return mat;
    if (!iron) mat.map = scan('diff', 'oak');
    mat.normalMap = scan('nor', 'oak');
    mat.roughnessMap = mat.aoMap = scan('arm', 'oak');
    return antiTile(mat, { kind: 'shift', macro: 1.03, rot: 0, grain: iron ? [.67,.47] : [.85,.61], grime: .66 });
  }, { bytes: 0, free: mat => mat.dispose() });
}
