/**
 * M21's measured castle pieces drawn whole (user 2026-12-06: "I still see through the Valhalla towers when looking from
 * behind"; castle-kit setCastleFaces). scripts/m21-art.js swaps these builders' art in for its structures, and gameplay
 * measures that art (world/placement-visual.js: the cells, hulls and tops — the tops it raycasts hit front faces only),
 * so a face turned the right way round or a face added must not move a stamp: each piece is built twice, as laid
 * (FACES off: what gameplay measures, engine/gameplay-geometry.js — byte for byte the build it had before) and with
 * FACES on (what is drawn). Mesh by mesh: a drawn mesh measures as its laid namesake (or as nothing when the laid build
 * has none); a laid mesh with no drawn namesake stays in the group drawing nothing, so gameplay keeps measuring it.
 * @module art/castle-faces
 */
import * as THREE from 'three';
import * as K from './castle-kit.js';
import { setGameplayGeometry, gameplayGeometry } from '../engine/gameplay-geometry.js';

/** What a drawn-only mesh measures: nothing. */
const NOTHING = new THREE.BufferGeometry();
NOTHING.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
HIDDEN.name = 'castle-faces:laid';

/** `build(...args)` drawn with castle-kit FACES on, measured as built with it off (see the module doc). */
export function faced(build, ...args) {
  const was = K.castleFaces();
  let laid, drawn;
  K.setCastleFaces(false);
  try { laid = build(...args); } finally { K.setCastleFaces(was); }
  K.setCastleFaces(true);
  try { drawn = build(...args); } finally { K.setCastleFaces(was); }
  if (!laid?.isObject3D || !drawn?.isObject3D) return laid; // (a Geo handed back: the caller builds it — not faced)
  joinLaid(drawn, laid);
  return drawn;
}

/** Register `laid`'s geometries, mesh by mesh (by name), as what gameplay measures of `drawn`'s. */
export function joinLaid(drawn, laid) {
  const by = new Map();
  laid.updateMatrixWorld(true);
  laid.traverse((m) => { if (m.isMesh) by.set(m.name, m); });
  drawn.traverse((m) => {
    if (!m.isMesh) return;
    const l = by.get(m.name);
    setGameplayGeometry(m.geometry, l ? gameplayGeometry(l.geometry) : NOTHING);
    by.delete(m.name);
  });
  for (const l of by.values()) {
    const keep = new THREE.Mesh(l.geometry, HIDDEN);
    keep.name = l.name;
    keep.castShadow = false;
    keep.applyMatrix4(l.matrixWorld);
    drawn.add(keep);
  }
  // Window rebates can exchange two whole batches without changing their count.
  // Any material batches replaced completely (for example wood with
  // canvas) still stamp in their original order. Iteration order of
  // those cells survives into the saved navigation data.
  const order = new Map(laid.children.map((m, i) => [m.name, i]));
  const rank = m => order.get(m.name) ?? order.size;
  drawn.children.sort((a, b) => rank(a) - rank(b));
}

export const buildTwinGatehouse = (o) => faced(K.buildTwinGatehouse, o);
export const buildInnerGate = (o) => faced(K.buildInnerGate, o);
export const buildRoundTower = (o) => faced(K.buildRoundTower, o);
export const buildStairTower = (o) => faced(K.buildStairTower, o);
export const buildWaterGate = (o) => faced(K.buildWaterGate, o);
/** (a terrace is built twice only when FACES gives it a face: castle-kit terraceFacesNeeded) */
export const buildTerrace = (poly, y, o = {}) => (!o.G && K.terraceFacesNeeded(poly, o) ? faced(K.buildTerrace, poly, y, o) : K.buildTerrace(poly, y, o));

// ---------------------------------------------------------------- a curtain's long boxes cut at a tower
/**
 * The 30 vertices from `t` of a curtain's drawn geometry as a LONG box in its parapet band (scripts/m21-art.js
 * dropInside: from 1.5 m under the walk `h` up; one box per stretch — the parapet, its coping, the string course, the
 * kerb — 8 corners, longer than 2.5 m) that a tower's cut reaches: dropInside used to drop its triangles whose
 * middles fell in the cut, leaving the rest an open shell (its inside seen from the walk, its far faces culled: user
 * 2026-12-06 "I still see through the Valhalla towers when looking from behind"). Returns null when the slot is no such
 * box or no cut reaches it (dropInside as before), else the parts of it outside every cut, each a whole box
 * ({t, end0, d, ta, tb}: the box's corners at its first end (end0) move ta along its length d, the others back to tb).
 * `minLen`: the shortest box (its plan extent, m) taken as long (M21 cuts its merlons and their coping stones too);
 * `step`: the sampling along it (m); `merlonY`, `reach`, `minPiece`: the merlons' band over the walk and their rules.
 * A cut with `minY` reaches only the boxes from that height up; one with `runOn` cuts nothing, only draws a merlon that
 * stops short of it on into it (M21's corner bartizans: the merlons and their copings that do not reach the shaft).
 * @param {THREE.BufferAttribute} pos @param {number} t @param {number} h
 * @param {{x:number, z:number, r:number, minY?:number, runOn?:boolean}[]} cuts @param {(x:number, z:number) => boolean} outerSide
 */
export function cutLongBox(pos, t, h, cuts, outerSide, { minLen = 2.5, step = 0.05, merlonY = Infinity, reach = 0, minPiece = 0 } = {}) {
  if (t + 30 > pos.count) return null;
  const keys = new Map();
  let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let v = t; v < t + 30; v++) {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v), k = `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`;
    if (!keys.has(k)) { keys.set(k, [x, y, z]); if (keys.size > 8) return null; }
    y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  if (keys.size !== 8 || Math.max(x1 - x0, z1 - z0) < minLen || !(y0 > h - 1.5 && y1 > h - 1.3)) return null;
  if (cuts.some((c) => c.minY > y0)) cuts = cuts.filter((c) => !(c.minY > y0));
  // its length: the corners' principal direction in plan
  const C = [...keys.values()], mx = C.reduce((s, p) => s + p[0], 0) / 8, mz = C.reduce((s, p) => s + p[2], 0) / 8;
  let sxx = 0, sxz = 0, szz = 0;
  for (const p of C) { const dx = p[0] - mx, dz = p[2] - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = [Math.cos(ang), Math.sin(ang)], nx = [-ax[1], ax[0]];
  const s = (p) => (p[0] - mx) * ax[0] + (p[2] - mz) * ax[1];
  const sorted = C.slice().sort((p, q) => s(p) - s(q)), e0 = sorted.slice(0, 4), e1 = sorted.slice(4);
  const mid = (E) => [E.reduce((a, p) => a + p[0], 0) / 4, E.reduce((a, p) => a + p[2], 0) / 4];
  const c0 = mid(e0), c1 = mid(e1), L = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
  const half = Math.max(...C.map((p) => Math.abs((p[0] - mx) * nx[0] + (p[2] - mz) * nx[1])));
  const cutting = cuts.some((c) => c.runOn) ? cuts.filter((c) => !c.runOn) : cuts;
  const inside = (tt, cs = cutting) => [-half, 0, half].some((w) => {
    const x = c0[0] + (c1[0] - c0[0]) * tt + nx[0] * w, z = c0[1] + (c1[1] - c0[1]) * tt + nx[1] * w;
    return cs.some((c) => Math.hypot(x - c.x, z - c.z) < c.r) && outerSide(x, z);
  });
  const n = Math.max(2, Math.ceil(L / step)), runs = [];
  let start = null, any = false, reached = false;
  for (let k = 0; k <= n; k++) {
    const tt = k / n, inn = inside(tt);
    if (inn) any = true;
    if (!reached && (inn || (cutting !== cuts && inside(tt, cuts)))) reached = true; // (a run-on cut it already runs into)
    if (!inn && start == null) start = tt;
    if ((inn || k === n) && start != null) { const end = inn ? (k - 1) / n : 1; if ((end - start) * L > 0.05) runs.push([start, end]); start = null; }
  }
  const end0 = new Set(e0.map((p) => `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)},${Math.round(p[2] * 1e3)}`));
  const d = [c1[0] - c0[0], c1[1] - c0[1]];
  // (a merlon or its coping stone — the band from `merlonY` over the walk up —, M21 user 2026-12-09 "Fix the gap in
  // between towers missing merlons / wall": no slot narrower than a crenel between it and a tower. One the cut misses by
  // less than `reach` is run on into the cut; a piece the cut leaves standing a sliver short of `minPiece` (its coping
  // 4 cm longer) is widened over the crenel beside it, one that would stand within 2 cm of the tower's face dropped.)
  const merlonBand = y0 >= h + merlonY;
  if (!any) {
    if (!(merlonBand && reach > 0) || reached) return null;
    for (const [dir, from] of [[-1, 0], [1, 1]]) {
      for (let k = 1; k * step <= reach; k++) {
        const tt = from + (dir * k * step) / L;
        if (inside(tt, cuts)) return { pieces: [{ t, end0, d, ta: dir < 0 ? tt : 0, tb: dir > 0 ? tt : 1 }] };
      }
    }
    return null;
  }
  if (merlonBand && minPiece > 0) {
    const extra = y0 >= h + 1.9 ? 0.04 : 0, mp = minPiece + extra;
    for (let i = runs.length - 1; i >= 0; i--) {
      const r = runs[i], len = (r[1] - r[0]) * L, cutBefore = r[0] > 1e-9, cutAfter = r[1] < 1 - 1e-9;
      if (len >= mp || cutBefore === cutAfter) continue;
      if (len <= 0.08 + extra) { runs.splice(i, 1); continue; }
      if (cutBefore) r[1] = r[0] + mp / L; else r[0] = r[1] - mp / L;
    }
  }
  return { pieces: runs.map(([ta, tb]) => ({ t, end0, d, ta, tb })) };
}

/**
 * A curtain mesh's drawn geometry: `out` (dropInside's positions, the cut long boxes dropped) and the kept parts of
 * them appended, every attribute carried over (from the box's own triangle: its UVs and tones run on along the face).
 * Gameplay measures what it measured of `orig` (engine/gameplay-geometry.js).
 */
export function withPieces(orig, out, pieces) {
  const P = orig.attributes.position, names = Object.keys(orig.attributes).filter((k) => k !== 'position');
  const n0 = P.count, add = pieces.length * 30;
  const pos = new Float32Array((n0 + add) * 3);
  pos.set(out);
  const attrs = names.map((k) => { const a = orig.attributes[k], arr = new a.array.constructor((n0 + add) * a.itemSize); arr.set(a.array); return [k, a, arr]; });
  let v = n0;
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], q = new THREE.Vector3(), bc = new THREE.Vector3(), tri = new THREE.Triangle();
  for (const pc of pieces) {
    for (let k = 0; k < 30; k += 3) {
      for (let j = 0; j < 3; j++) p[j].fromBufferAttribute(P, pc.t + k + j);
      tri.set(p[0], p[1], p[2]);
      for (let j = 0; j < 3; j++) {
        const src = p[j], key = `${Math.round(src.x * 1e3)},${Math.round(src.y * 1e3)},${Math.round(src.z * 1e3)}`;
        const f = pc.end0.has(key) ? pc.ta : -(1 - pc.tb);
        q.set(src.x + pc.d[0] * f, src.y, src.z + pc.d[1] * f);
        pos[v * 3] = q.x; pos[v * 3 + 1] = q.y; pos[v * 3 + 2] = q.z;
        tri.getBarycoord(q, bc); // (of its projection on the triangle's plane: an end face moves whole, its own values)
        for (const [, a, arr] of attrs) {
          for (let c = 0; c < a.itemSize; c++) {
            arr[v * a.itemSize + c] = bc.x * a.getComponent(pc.t + k, c) + bc.y * a.getComponent(pc.t + k + 1, c) + bc.z * a.getComponent(pc.t + k + 2, c);
          }
        }
        v++;
      }
    }
  }
  const drawn = orig.clone();
  drawn.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const [k, a, arr] of attrs) drawn.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  const nrm = drawn.attributes.normal;
  if (nrm) for (let i = n0; i < n0 + add; i++) { q.fromBufferAttribute(nrm, i).normalize(); nrm.setXYZ(i, q.x, q.y, q.z); }
  drawn.computeBoundingSphere();
  setGameplayGeometry(drawn, gameplayGeometry(orig));
  return drawn;
}
