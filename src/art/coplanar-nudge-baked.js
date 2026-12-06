/**
 * The coplanar nudge (art/coplanar-nudge.js) of a library building, worked out OFFLINE and stored as a plan per LOD
 * (assets/models/buildings/nudge/<asset>.json; tools/art/bake-coplanar.mjs bakes it), applied to the shared template at
 * load in place of the nudge itself (faces audit 2026-12-05; user "Fix z fighting across all missions", "No two
 * coplanar surfaces with different texture"). The nudge looks for every coplanar pair of an asset's parts on the main
 * thread — 100-300 ms a LOD for a big asset (a destroyed villa, a station, a truss bridge), a long task on the loading
 * screen; the plan only writes the vertices it moved and the doubled triangles it dropped: a copy of the position array
 * and, where triangles drop, of the index — a millisecond or two.
 *
 * The plan holds exactly what the nudge wrote, in the attribute's own storage (the raw quantised values of a
 * KHR_mesh_quantization mesh, the floats of one it had to widen): the drawn result is the same, value for value, and so
 * is what gameplay measures — the authored positions and index, registered as the geometry's gameplay geometry
 * (engine/gameplay-geometry.js), as the nudge does. Each LOD's plan carries the fingerprint of the geometry it was baked
 * on (art/coplanar-baked.js lodPrint, taken at the point of the load where the nudge ran): a rebuilt GLB no longer
 * matches and its plan is skipped with a warning; tests/unit/coplanar-baked.test.mjs fails until it is baked again.
 * @module art/coplanar-nudge-baked
 */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { planMeshes, lodPrint } from './coplanar-baked.js';

/** Raw component array, stride and offset of an attribute (interleaved or not). */
function rawOf(A) {
  return A.isInterleavedBufferAttribute ? { arr: A.data.array, st: A.data.stride, of: A.offset } : { arr: A.array, st: A.itemSize, of: 0 };
}

/**
 * Run `nudge(root)` (the load's nudge, at its point of the load) and record what it wrote as a LOD plan:
 * { print, meshes: [{ key, clone, float, moves, drop: [t, …] }] } — `clone`: the mesh got a geometry of its own (its
 * geometry was shared), `float`: the positions were widened to Float32, `moves`: every vertex whose stored value
 * changed — quantised: grouped by the change of its raw storage values (a part moves rigidly: one change, many
 * vertices), [[dx, dy, dz, step, step, …], …] with each vertex index as the step from the group's one before; widened:
 * [[step, x, y, z, …]] its new floats; `drop`: the triangles (index offsets) made degenerate. Throws when the nudge did something a plan cannot replay (a new attribute, a non-indexed drop).
 */
export function captureNudge(root, nudge) {
  const print = lodPrint(root);
  const before = planMeshes(root).map(({ o, key }) => ({ o, key, geo: o.geometry, P: o.geometry.getAttribute('position'), I: o.geometry.index }));
  const result = nudge(root);
  const meshes = [];
  for (const b of before) {
    const g = b.o.geometry, P1 = g.getAttribute('position'), I1 = g.index;
    if (P1 === b.P && I1 === b.I) continue;
    for (const nm of Object.keys(g.attributes)) if (nm !== 'position' && g.attributes[nm] !== b.geo.attributes[nm]) throw new Error(`${b.key}: the nudge changed ${nm}`);
    const r0 = rawOf(b.P), r1 = rawOf(P1), float = r1.arr.constructor !== r0.arr.constructor;
    if (!float && (r1.st !== (P1.isInterleavedBufferAttribute ? r0.st : 3) || r1.of !== (P1.isInterleavedBufferAttribute ? r0.of : 0))) throw new Error(`${b.key}: unexpected storage`);
    const verts = [];
    let last = 0;
    const groups = new Map();
    if (P1 !== b.P) {
      for (let i = 0; i < b.P.count; i++) {
        const now = [0, 1, 2].map((c) => r1.arr[i * r1.st + r1.of + c]);
        // (widened: what the nudge read, as a float — what applyNudgePlan writes for an unmoved vertex)
        const was = float ? [Math.fround(b.P.getX(i)), Math.fround(b.P.getY(i)), Math.fround(b.P.getZ(i))] : [0, 1, 2].map((c) => r0.arr[i * r0.st + r0.of + c]);
        if (now[0] === was[0] && now[1] === was[1] && now[2] === was[2]) continue;
        if (float) { verts.push(i - last, ...now); last = i; continue; }
        const d = now.map((x, c) => x - was[c]), k = d.join(',');
        let gr = groups.get(k);
        if (!gr) groups.set(k, gr = { last: 0, list: [...d] });
        gr.list.push(i - gr.last); gr.last = i;
      }
    }
    const drop = [];
    if (I1 !== b.I) {
      if (!b.I) throw new Error(`${b.key}: a non-indexed drop`);
      for (let t = 0; t < b.I.count; t += 3) {
        const same = I1.getX(t) === b.I.getX(t) && I1.getX(t + 1) === b.I.getX(t + 1) && I1.getX(t + 2) === b.I.getX(t + 2);
        if (same) continue;
        if (I1.getX(t) !== b.I.getX(t) || I1.getX(t + 1) !== I1.getX(t) || I1.getX(t + 2) !== I1.getX(t)) throw new Error(`${b.key}: an index change other than a drop`);
        drop.push(t);
      }
    }
    const moves = float ? (verts.length ? [verts] : []) : [...groups.values()].map((gr) => gr.list);
    meshes.push({ key: b.key, clone: g !== b.geo, float, moves, drop });
  }
  return { lod: { print, meshes }, result };
}

/**
 * Apply one LOD's plan to that LOD's freshly loaded scene (the shared template), as the nudge would have written it.
 * @returns {number} meshes written (0: no plan, or the geometry is not the one baked)
 */
export function applyNudgePlan(root, lp, { name = '?', warn = console.warn } = {}) {
  if (!lp?.meshes?.length) return 0;
  if (lodPrint(root) !== lp.print) { warn?.(`[coplanar-nudge-baked] ${name} lod${lp.lod}: the geometry is not the one baked (re-run tools/art/bake-coplanar.mjs ${name}): skipped`); return 0; }
  const byKey = new Map(planMeshes(root).map(({ o, key }) => [key, o]));
  const done = new Set();
  let n = 0;
  for (const mp of lp.meshes) {
    const mesh = byKey.get(mp.key);
    if (!mesh) continue;
    const src = mesh.geometry;
    if (!mp.clone && done.has(src)) continue; // (a geometry two meshes share, written once for both)
    const P = src.getAttribute('position');
    // what gameplay measures: the authored positions and index (a registered one — the authored winding — if any)
    let game = gameplayGeometry(src);
    if (game === src) {
      game = new THREE.BufferGeometry();
      game.setAttribute('position', P);
      if (src.index) game.setIndex(src.index);
    }
    const geo = mp.clone ? (mesh.geometry = src.clone()) : src;
    setGameplayGeometry(geo, game);
    if (mp.moves.length) {
      if (mp.float) {
        const arr = new Float32Array(P.count * 3), V = mp.moves[0];
        for (let i = 0; i < P.count; i++) { arr[i * 3] = P.getX(i); arr[i * 3 + 1] = P.getY(i); arr[i * 3 + 2] = P.getZ(i); }
        for (let k = 0, i = 0; k < V.length; k += 4) { i += V[k]; arr[i * 3] = V[k + 1]; arr[i * 3 + 1] = V[k + 2]; arr[i * 3 + 2] = V[k + 3]; }
        geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      } else {
        // (the storage the nudge keeps: a quantised attribute stays quantised, interleaved with its stride and padding)
        const il = P.isInterleavedBufferAttribute, st = il ? P.data.stride : 3, of = il ? P.offset : 0;
        const arr = il ? P.data.array.slice() : P.array.slice(0, P.count * 3);
        for (const G of mp.moves) for (let k = 3, i = 0; k < G.length; k++) { i += G[k]; for (let c = 0; c < 3; c++) arr[i * st + of + c] += G[c]; }
        geo.setAttribute('position', il ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(arr, st), 3, of, P.normalized) : new THREE.BufferAttribute(arr, 3, P.normalized));
      }
    }
    if (mp.drop.length) {
      const I = src.index, ix = new (I.count > 65535 || I.array instanceof Uint32Array ? Uint32Array : Uint16Array)(I.array);
      for (const t of mp.drop) { ix[t + 1] = ix[t]; ix[t + 2] = ix[t]; }
      geo.setIndex(new THREE.BufferAttribute(ix, 1));
    }
    geo.boundingBox = null; geo.boundingSphere = null;
    done.add(src);
    n++;
  }
  return n;
}

const PLANS = new Map(); // asset → Promise<plan|null>
/** Fetch an asset's baked nudge plan (assets/models/buildings/nudge/<asset>.json), once. */
export function loadNudgePlan(asset, base = 'assets/') {
  if (!PLANS.has(asset)) {
    PLANS.set(asset, (typeof fetch === 'function' ? fetch(`${base}models/buildings/nudge/${asset}.json`) : Promise.reject(new Error('no fetch')))
      .then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return PLANS.get(asset);
}
