// The same Higgsfield wind crust in sRGB and linear data channels for
// both roof and street. Scoped once per scan, including the cold-cache bill.
import * as THREE from 'three';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

const scans = new Map();
const url = new URL('../../assets/textures/snow/', import.meta.url).href;

export function snowScan(channel) {
  return scopedMemo('roof:scan', scans, channel, () => {
    const uri = url + 'crust_' + channel + '.webp';
    const t = loadCompressedTexture(uri, loaded => {
      sessionCache.updateBytes('roof:scan:' + channel, textureBytes(loaded));
    });
    t.name = uri;
    if (channel === 'diff') t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}
