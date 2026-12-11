/**
 * The authored winding of the library GLBs, for gameplay (faces audit 2026-12-04, lane 3; user: "check there are no
 * missing surfaces or we see triangles from the back and see through objects"). tools/art/glb-winding.mjs turned the
 * inside-out faces of the shipped buildings, bridges and vehicles the right way round and gave sheets seen from both
 * sides a reversed twin. That is a drawing fix: gameplay measures the art's triangles (world/placement-visual.js — the
 * tops it raycasts hit front faces only, the solids, the overheads; world/map-library.js decks), and a face turned
 * upward would add a walkable top or move a deck. So every changed primitive carries in its glTF `extras` a record of
 * the authored triangles, and at load the authored index is rebuilt and registered as the primitive's gameplay geometry
 * (engine/gameplay-geometry.js — as art/round-roofs.js does for its finer roofs): the same positions, the authored
 * triangles in their authored order and corners, no twins. Record (`extras.shadowGameplayWinding`):
 *   { tris: authored triangle count (the twins come after), verts: authored vertex count,
 *     flip: [start, count, …] triangles whose 2nd and 3rd corner are swapped back,
 *     rot: [t, r, …] triangles whose corners then start r places on (the mesh codec may start one at another corner),
 *     dup: [v, …] the authored vertex of each copy appended after `verts` }
 * @module art/gameplay-winding
 */
import * as THREE from 'three';
import { setGameplayGeometry, gameplayGeometry } from '../engine/gameplay-geometry.js';

export const RECORD = 'shadowGameplayWinding';

/**
 * The authored index (Uint32Array, tris × 3) of a primitive from its current index and record (a copy of `cur` when
 * there is no record).
 * @param {ArrayLike<number>} cur
 * @param {{tris:number, verts:number, flip?:number[], rot?:number[], dup?:number[]}|null} rec
 */
export function authoredIndex(cur, rec) {
  if (!rec) return Uint32Array.from(cur);
  const out = new Uint32Array(rec.tris * 3), dup = rec.dup || [], V = rec.verts;
  const map = (v) => (v >= V && v < V + dup.length ? dup[v - V] : v);
  const fl = new Uint8Array(rec.tris);
  const F = rec.flip || [];
  for (let i = 0; i < F.length; i += 2) for (let t = F[i]; t < F[i] + F[i + 1]; t++) fl[t] = 1;
  const rot = new Map();
  const R = rec.rot || [];
  for (let i = 0; i < R.length; i += 2) rot.set(R[i], R[i + 1]);
  for (let t = 0; t < rec.tris; t++) {
    const a = map(cur[t * 3]), b = map(cur[t * 3 + 1]), c = map(cur[t * 3 + 2]);
    const q = fl[t] ? [a, c, b] : [a, b, c], r = rot.get(t) || 0;
    out[t * 3] = q[r]; out[t * 3 + 1] = q[(r + 1) % 3]; out[t * 3 + 2] = q[(r + 2) % 3];
  }
  return out;
}

/**
 * Register the authored geometry of every recorded primitive of a freshly loaded GLB (GLTFLoader result), before any
 * load fixup refines it (art/building-fixups.js: round roofs, coplanar nudges keep a registered gameplay geometry).
 * Clones of the scene share the geometries, so share this. @returns {number} primitives registered
 */
export function registerAuthoredWinding(gltf) {
  const json = gltf?.parser?.json, assoc = gltf?.parser?.associations;
  if (!json || !assoc || !gltf.scene) return 0;
  let n = 0;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const a = assoc.get(o);
    const g = o.geometry;
    // (a primitive a snow map draws as master did — art/snow-winding.js — measures master's record)
    const rec = g && 'snowAuth' in g.userData ? g.userData.snowAuth
      : a && a.meshes != null && a.primitives != null ? json.meshes[a.meshes]?.primitives?.[a.primitives]?.extras?.[RECORD] : null;
    if (!rec || !g?.index || gameplayGeometry(g) !== g) return;
    g.userData.authoredWinding = rec; // (a copy of the geometry keeps it: BufferGeometry.copy shares userData)
    register(g);
    n++;
  });
  return n;
}

/** Register what gameplay measures of a drawn geometry with a record: its positions as they are now, the authored triangles. */
function register(g) {
  const rec = g.userData.authoredWinding, idx = authoredIndex(g.index.array, rec);
  const game = new THREE.BufferGeometry();
  game.userData.authoredWinding = rec;
  game.setAttribute('position', g.getAttribute('position'));
  game.setIndex(new THREE.BufferAttribute(g.index.array instanceof Uint16Array ? Uint16Array.from(idx) : idx, 1));
  setGameplayGeometry(g, game);
}

/**
 * After a load fixup moved some of a recorded geometry's triangles in place (art/coplanar-split.js liftTriangles: the
 * coplanar separation at load and the baked plans, on the geometry or a per-instance copy of it), gameplay measures the
 * moved positions as before — with the authored triangles. A geometry without a record: nothing to do.
 */
export function refreshAuthoredWinding(g) {
  if (g?.userData?.authoredWinding && g.index) register(g);
}
