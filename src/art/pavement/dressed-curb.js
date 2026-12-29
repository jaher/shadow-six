import { MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { sessionCache } from '../../engine/asset-cache.js';
import { scopedMemo, textureBytes } from '../../engine/scoped-assets.js';
import { loadCompressedTexture } from '../../engine/texture-memory.js';

const base = new URL('../../../assets/textures/paris/', import.meta.url).href;
const maps = new Map(), stones = new Map();
function scan(kind) {
  return scopedMemo('paris:curb', maps, kind, () => {
    const t = loadCompressedTexture(base + 'curb_' + kind + '.webp',
      t => sessionCache.updateBytes('paris:curb:' + kind, textureBytes(t)));
    if (kind === 'diff') t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }, { bytes: kind === 'arm' ? 262144 : 1048576, free: t => t.dispose() });
}

export function curbStone() {
  return scopedMemo('paris:curb', stones, 'stone', () => {
    const mat = new MeshStandardMaterial({ name: 'paris:stone_curb', roughness: 1 });
    if (typeof document !== 'undefined') {
      mat.map = scan('diff');
      mat.normalMap = scan('nor');
      mat.roughnessMap = mat.aoMap = scan('arm');
    }
    return mat;
  }, { free: mat => mat.dispose() });
}

// The curb on the road and the one on the block share a 12 mm arris.
// Close the rear to grade where a standalone road has no sidewalk.
export const dressedProfile = (h, w) => [[0, -.08], [0, h - .012], [.012, h], [w, h], [w, -.032]];

// The shallow taper at a join is narrower than a stone. Ease the
// second chamfer out to avoid a double arris across the one cap.
export function easeLip(stops) {
  const runs = stops.map(({ grain: [i], ring }) => {
    const [x, z] = ring[i], [a, b] = ring[i === 1 ? 0 : 3];
    const L = Math.hypot(a - x, b - z);
    return { x, z, u: (a - x) / L, v: (b - z) / L, L };
  });
  return (k, x, z, y) => {
    if (k !== 1) return y;
    for (const edge of runs) {
      const dx = x - edge.x, dz = z - edge.z;
      const d = Math.abs(dx * edge.v - dz * edge.u), s = dx * edge.u + dz * edge.v;
      if (d < .56 && s >= 0 && s < edge.L) return y + .011 * Math.min(1, (.56 - d) / .28);
    }
    return y;
  };
}

// Project the adjoining block's stone courses through the oblique
// junction and ease back to two 75 cm blocks on the straight run.
export function wrapStone(g, stops, profile) {
  const { position: p, uv } = g.attributes;
  const grain = stops.map(({ grain: [i, s, phase, gain], ring }) => {
    const [x, z] = ring[i], [a, b] = ring[i === 1 ? 0 : 3];
    const k = gain / Math.hypot(x - a, z - b), sign = a < x ? 1 : -1;
    const u = phase - Math.round(phase + s / 1.5);
    return { x, z, s, u, dx: (a - x) * sign * k, dz: (b - z) * sign * k };
  });
  const marks = [.01, .485, .52, .96, .07], dist = [0];
  for (let i = 1; i < profile.length; i++) {
    const [x, y] = profile[i], [a, b] = profile[i - 1];
    dist.push(dist[i - 1] + Math.hypot(x - a, y - b));
  }
  for (let i = 0; i < p.count; i++) {
    const s = uv.getX(i), t = uv.getY(i);
    let u = -s / 1.5, k = 1;
    for (const j of grain) {
      const gap = Math.abs(s - j.s);
      if (gap >= 12) continue;
      const w = Math.min(1, (12 - gap) / 6);
      u += (j.u + (p.getX(i) - j.x) * j.dx + (p.getZ(i) - j.z) * j.dz - u) * w;
    }
    while (k < 4 && t > dist[k]) k++;
    const v = marks[k - 1] + (t - dist[k - 1]) / (dist[k] - dist[k - 1]) * (marks[k] - marks[k - 1]);
    uv.setXY(i, u, v);
  }
}
