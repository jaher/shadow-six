/**
 * Pavement geometry (step 3p): carriageway / sidewalk ribbons that follow the centre-line spline and hug the
 * terrain, gridded area meshes clipped per pixel by their signed edge distance, kerbs, quay walls + coping.
 * Every surface vertex carries road-space coordinates for the pavement shader (see pavement-glsl.js).
 * @module art/pavement/road-mesh
 */
import * as THREE from 'three';
import { polygonEdgeDistance, pointInPolygon } from '../../world/roads.js';

export const LIFT = 0.035;         // pavement above the (flattened) terrain
const CHUNK = 48;                  // m of road per mesh chunk (frustum culling)

/** Robust ground height: max over a small cross so the terrain never pokes through between vertices. */
export function groundFn(heightAt) {
  if (!heightAt) return () => 0;
  return (x, z) => Math.max(heightAt(x, z), heightAt(x + 0.3, z), heightAt(x - 0.3, z), heightAt(x, z + 0.3), heightAt(x, z - 0.3));
}

/** Crater damage 0..1 at (x, z) for a road's crater list [[x, z, r], …]. */
export function craterDamage(craters, x, z) {
  let d = 0;
  for (const [cx, cz, r] of craters) { const q = 1 - Math.hypot(x - cx, z - cz) / (r * 1.35); if (q > d) d = q; }
  return Math.max(0, Math.min(1, d * 1.35));
}

function finish(pos, pave, misc, dir, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPave', new THREE.Float32BufferAttribute(pave, 4));
  g.setAttribute('aPvMisc', new THREE.Float32BufferAttribute(misc, 4));
  g.setAttribute('aPvDir', new THREE.Float32BufferAttribute(dir, 2));
  g.setAttribute('aPvCut', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1)); // clip.js
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  // what the pavement shader discards (pavement-glsl.js: `if (pvEdge < 0.0) discard`, pvEdge = aPave.z: an area's grid
  // runs a cell past its polygon under that cut; `if (vPvCut < 0.0) discard`: under a surface laid over it, clip.js) —
  // never drawn, so tools/art/zfight clips it off too
  g.userData.discard = [['aPave', 2], ['aPvCut', 0]];
  return g;
}

/** A joined road end's slide along its tangent at offset t (ribbonGeometries `ends`): a cut only, never an extension. */
export function endSlide(E, i, n, t) {
  if (i === 0) return Math.max(0, E[0] * t);
  if (i === n - 1) return Math.min(0, E[1] * t);
  return 0;
}

/**
 * Ribbon between lateral offsets t0 < t1 along a sampled centre line (roads.sampleCenterline), chunked.
 * @param {object[]} line samples {x, z, s, tx, tz} @param {object} o {t0, t1, hw, y(x,z), raise, edge(t)→m,
 *   gutter (m), marking code, craters, road (1/0), dt (lateral spacing)}
 * @returns {THREE.BufferGeometry[]}
 */
export function ribbonGeometries(line, o) {
  const ts = [], dt = o.dt ?? 0.5;
  const n = Math.max(1, Math.ceil((o.t1 - o.t0) / dt));
  for (let k = 0; k <= n; k++) ts.push(o.t0 + (o.t1 - o.t0) * k / n);
  if (o.gutter) for (const g of [-(o.hw - o.gutter), o.hw - o.gutter]) if (g > o.t0 && g < o.t1 && !ts.some((t) => Math.abs(t - g) < 0.05)) ts.push(g);
  // (a joined end is cut on the bisector on one side of the centre line only: a row on the centre line keeps the cut's
  // corner there, so the two roads still meet without a sliver between them)
  if (o.ends && (o.ends[0] || o.ends[1]) && o.t0 < 0 && o.t1 > 0 && !ts.some((t) => Math.abs(t) < 1e-6)) ts.push(0);
  ts.sort((a, b) => a - b);
  // (on the inside of a bend tighter than |t| the offset row ran backwards and the ribbon folded over itself — M21's,
  // M17 / M19's tight corners fought, one texture laid twice with two UV runs: a point that would step back stays
  // where its row last was, so the corner closes in a fan)
  // (`ends` [k0, k1]: two roads joined end to end at a bend are cut on the bend's bisector where they lay over each
  // other — the inside of the bend: each end's row slides k × t along its tangent, only ever shortening the road; the
  // outside keeps its square ends as before: M17 / M19's station road)
  const E = o.ends, nL = line.length;
  const XZ = foldFree(line, ts, E && (E[0] || E[1]) ? (i, c) => endSlide(E, i, nL, ts[c]) : null);
  const out = [];
  let start = 0;
  while (start < line.length - 1) {
    let end = start;
    while (end < line.length - 1 && line[end].s - line[start].s < CHUNK) end++;
    const pos = [], pave = [], misc = [], dir = [], idx = [];
    for (let i = start; i <= end; i++) {
      const p = line[i];
      for (let c = 0; c < ts.length; c++) {
        const t = ts[c], x = XZ[(i * ts.length + c) * 2], z = XZ[(i * ts.length + c) * 2 + 1];
        const dmg = o.craters?.length ? craterDamage(o.craters, x, z) : 0;
        const gut = o.gutter && Math.abs(t) > o.hw - o.gutter ? -0.03 * Math.min(1, (Math.abs(t) - (o.hw - o.gutter)) / o.gutter + 0.3) : 0;
        pos.push(x, o.y(x, z) + LIFT + (o.raise || 0) + gut - Math.min(dmg, 0.8) * 0.03, z);
        pave.push(p.s, t, o.edge ? o.edge(t) : o.hw - Math.abs(t), o.hw);
        misc.push(dmg, o.gutter || 0, o.marking || 0, o.road ?? 1);
        dir.push(p.tx, p.tz);
      }
    }
    const W = ts.length;
    for (let i = 0; i < end - start; i++) for (let k = 0; k < W - 1; k++) {
      const a = i * W + k, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    out.push(finish(pos, pave, misc, dir, idx));
    start = end;
  }
  return out;
}

/**
 * Lateral offsets of a centre line without folds: x / z of every (sample, offset) pair, offset t across (+left); a
 * point that would not advance along its sample's tangent (inside a bend tighter than |t|) stays where its row was.
 * @param {object[]} line samples {x, z, tx, tz} @param {number[]} ts offsets @param {(i:number, c:number)=>number}
 *   [slide] a slide along the tangent per sample and offset (a mitred end), added after
 * @returns {Float64Array} [x, z] per sample × offset
 */
export function foldFree(line, ts, slide = null) {
  const W = ts.length, out = new Float64Array(line.length * W * 2);
  // (a polyline's corner sample carries the mean of its two segments' directions: on the inside of the turn its
  // offsets now lie at the mitre, t / cos(half the turn), where the two segments' offset lines meet — at |t| they fell
  // short of it and the quads either side of the corner overlapped by a sliver: M21's lane corners. The outside of the
  // turn is laid as before)
  const miter = line.map((p, i) => {
    const a = line[i - 1], b = line[i + 1];
    if (!a || !b) return 0;
    const dx = b.x - p.x, dz = b.z - p.z, l = Math.hypot(dx, dz) || 1, c = (p.tx * dx + p.tz * dz) / l;
    const turn = (p.x - a.x) * dz - (p.z - a.z) * dx; // > 0: turning to +t
    return c > 0.999999 ? 0 : Math.sign(turn) * (1 / Math.max(0.5, c));
  });
  for (let c = 0; c < W; c++) {
    const t = ts[c];
    let qx = 0, qz = 0;
    for (let i = 0; i < line.length; i++) {
      const p = line[i], f = miter[i] && miter[i] * t > 0 ? Math.abs(miter[i]) : 1;
      let x = p.x - p.tz * t * f, z = p.z + p.tx * t * f;
      if (i > 0 && (x - qx) * p.tx + (z - qz) * p.tz < 1e-4) { x = qx; z = qz; } else { qx = x; qz = z; }
      // (the end's slide after: a mitre is a cut, not a fold)
      const m = slide ? slide(i, c) : 0;
      out[(i * W + c) * 2] = x + p.tx * m; out[(i * W + c) * 2 + 1] = z + p.tz * m;
    }
    if (!slide || line.length < 3) continue;
    // a mitre that cuts back past the next samples: those samples end on the cut too (no strip laid back over itself —
    // E05's and M13's quay copings at their sharp corners)
    const n = line.length, at = (i) => (i * W + c) * 2;
    const clamp = (e, from, dir) => {
      const ex = out[at(e)], ez = out[at(e) + 1], tx = line[e].tx, tz = line[e].tz;
      for (let i = from; i > 0 && i < n - 1; i += dir) {
        if (((out[at(i)] - ex) * tx + (out[at(i) + 1] - ez) * tz) * dir > 1e-6) break; // (on its own side of the cut)
        out[at(i)] = ex; out[at(i) + 1] = ez;
      }
    };
    clamp(n - 1, n - 2, -1);
    clamp(0, 1, 1);
  }
  return out;
}

/**
 * Gridded area mesh over a polygon (0.5 m nodes), per-vertex signed edge distance (the shader clips at 0).
 * @param {object} a normalized area @param {(x:number,z:number)=>number} y ground height
 */
export function areaGeometry(a, y, step = 0.5) {
  const P = a.points, xs = P.map((p) => p[0]), zs = P.map((p) => p[1]);
  // (one lattice for every area — multiples of the step: two areas over each other have the same vertices, so they
  // follow the ground identically and the depth order separates them exactly; on their own lattices they parted by
  // millimetres over a hill and tied where that matched the depth step — M16's setts)
  const x0 = Math.floor((Math.min(...xs) - step) / step) * step, z0 = Math.floor((Math.min(...zs) - step) / step) * step;
  const nx = Math.ceil((Math.max(...xs) - x0) / step) + 2, nz = Math.ceil((Math.max(...zs) - z0) / step) + 2;
  const ca = Math.cos(a.angle || 0), sa = Math.sin(a.angle || 0), raise = a.raise + (a.kerb ? a.kerb.h : 0);
  const pos = [], pave = [], misc = [], dir = [], idx = [], sd = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + j * step, e = polygonEdgeDistance(x, z, P).d, inside = pointInPolygon(x, z, P);
    sd[j * nx + i] = inside ? e : -e;
    const dmg = a.craters?.length ? craterDamage(a.craters, x, z) : 0;
    pos.push(x, y(x, z) + LIFT + raise - Math.min(dmg, 0.8) * 0.03, z);
    pave.push(x * ca + z * sa, -x * sa + z * ca, sd[j * nx + i], 99);   // s = v along the pattern direction, t = u across
    misc.push(dmg, 0, 0, 0);
    dir.push(ca, sa);
  }
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a0 = j * nx + i, b = a0 + 1, c = a0 + nx, d = c + 1;
    if (Math.max(sd[a0], sd[b], sd[c], sd[d]) < -0.05) continue;
    idx.push(a0, c, b, b, c, d);
  }
  const geo = finish(pos, pave, misc, dir, idx);
  geo.userData.pavementGrid = { nx, nz, step };
  return geo;
}

// Stop a kerb at a built-out masonry corner. Subtract the convex plan
// from each affected triangle, keeping its winding and interpolated UV.
// The receiving stone has a chamfer. Seat the final few mm of the kerb
// under the shoulder to leave no slit above the joint.
function stopAtStone(g, { ring, shoulder }) {
  const { pos, uv, idx } = g, kept = [];
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const planes = ring.map(([x, z], i) => {
    const [a, b] = ring[(i + 1) % ring.length];
    return j => (a - x) * (pos[3 * j + 2] - z) - (b - z) * (pos[3 * j] - x);
  });
  // Clip the long faces before the small diagonal and its opposite.
  // Otherwise the diagonal cuts across an intact edge beyond the corner.
  [planes[1], planes[2]] = [planes[2], planes[1]];
  const misses = (a, b, c, lo, hi) => Math.max(a, b, c) < lo || Math.min(a, b, c) > hi;
  const mix = (a, b, t) => a + t * (b - a);
  function split(a, b, t) {
    const j = pos.length / 3;
    for (let k = 0; k < 3; k++) pos.push(mix(pos[3 * a + k], pos[3 * b + k], t));
    if (planes.every(d => d(j) < .00001)) pos[3 * j + 1] = Math.min(shoulder, pos[3 * j + 1]);
    uv.push(mix(uv[2 * a], uv[2 * b], t), mix(uv[2 * a + 1], uv[2 * b + 1], t));
    return j;
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (misses(pos[3 * a], pos[3 * b], pos[3 * c], x0, x1) ||
        misses(pos[3 * a + 2], pos[3 * b + 2], pos[3 * c + 2], z0, z1) ||
        planes.some(d => d(a) >= 0 && d(b) >= 0 && d(c) >= 0)) {
      kept.push(a, b, c);
      continue;
    }
    const pieces = [];
    let face = [a, b, c];
    for (const d of planes) {
      const into = [], out = [];
      let u = face[face.length - 1], du = d(u);
      for (const v of face) {
        const dv = d(v);
        if (du * dv < 0) {
          const j = split(u, v, du / (du - dv));
          // A subsequent side can meet a previous cut inside this
          // triangle. Share that corner with the piece on its far side.
          for (const q of pieces) {
            const n = q.indexOf(v);
            if (n >= 0 && q[(n + 1) % q.length] === u) q.splice(n + 1, 0, j);
          }
          into.push(j);
          out.push(j);
        }
        if (dv >= 0) out.push(v);
        if (dv <= 0) into.push(v);
        u = v;
        du = dv;
      }
      if (out.length >= 3) {
        // Fan from an original point away from this cut.
        const n = out.findIndex(j => d(j) > .000001);
        if (n >= 0) pieces.push([...out.slice(n), ...out.slice(0, n)]);
      }
      if (into.length < 3) break;
      face = into;
    }
    for (const q of pieces) for (let k = 2; k < q.length; k++) kept.push(q[0], q[k - 1], q[k]);
  }
  g.idx = kept;
}

/**
 * Extrude a cross-section profile along a path. Profile points are [out, up] (m) relative to the path point
 * offset `t` across the path; `side` (+1 / -1) flips "out". Each profile segment is its own strip (crisp edges).
 * Optional `group(sMid)` → 0/1 splits the result into two geometries (e.g. blackout-painted kerb bands).
 * Optional `stops`: clockwise convex quadrilaterals in XZ, with the short cut between two long edges.
 * Optional `mitre: [k0, k1]`: the path's first / last point slides along the path by `out × k` for each profile point
 * (polygonMitre: two extrusions meeting at a polygon corner end on its bisector instead of overlapping there).
 * @returns {THREE.BufferGeometry[]} [group 0, group 1]
 */
export function extrudeProfile(line, profile, o) {
  const G = [{ pos: [], uv: [], idx: [] }, { pos: [], uv: [], idx: [] }];
  const uvS = o.uvScale ?? 1;
  const plen = [0];
  for (let k = 1; k < profile.length; k++) plen.push(plen[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  const n = line.length, mk = o.mitre, t0 = o.t ?? 0;
  // the base point under each profile point (its lateral offset t + side × out), without folds inside a tight bend;
  // its height from the ground under the profile's own base line point, as before
  const slide = mk ? (i, k) => (i === 0 ? mk[0] : i === n - 1 ? mk[1] : 0) * profile[k][0] : null;
  const XZ = foldFree(line, profile.map((q) => t0 + o.side * q[0]), slide);
  const B0 = foldFree(line, profile.map(() => t0), slide);
  // (`floor(k, x, z, y)`: a profile point's height at its own x / z, from the one the base line gives — a coping's lip,
  // 0.5 m in from the edge, stays clear of the paving under it where the ground rises inwards)
  const at = (i, k) => {
    const q = profile[k], j = (i * profile.length + k) * 2, y = o.y(B0[j], B0[j + 1]) + q[1];
    return [XZ[j], o.floor ? o.floor(k, XZ[j], XZ[j + 1], y) : y, XZ[j + 1]];
  };
  for (let i = 0; i < n - 1; i++) {
    const a = line[i], b = line[i + 1], g = G[o.group ? o.group((a.s + b.s) / 2) : 0];
    for (let k = 0; k < profile.length - 1; k++) {
      const v = g.pos.length / 3;
      for (const [ii, kk, uu, vv] of [[i, k, a.s, plen[k]], [i + 1, k, b.s, plen[k]], [i, k + 1, a.s, plen[k + 1]], [i + 1, k + 1, b.s, plen[k + 1]]]) {
        g.pos.push(...at(ii, kk)); g.uv.push(uu / uvS, vv / uvS);
      }
      if (o.side > 0) g.idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); else g.idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  return G.map((g) => {
    if (o.stops) for (const stop of o.stops) stopAtStone(g, stop);
    if (!g.idx.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    geo.setIndex(g.idx);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Kerbstone cross-section (road face, arris, top) for a kerb `h` high and `w` wide. */
export const kerbProfile = (h, w) => [[0, -0.08], [0, h - 0.018], [0.018, h], [w, h], [w, h - 0.03]];
/** Outer skirt of a raised sidewalk / area (drops to below the verge). */
export const skirtProfile = (h) => [[0, h], [0.02, h - 0.02], [0.02, -0.12]];
/** Quay edge: granite coping proud of the slabs, overhanging the wall face, wall down below the water line. */
export const copingProfile = (top) => [[-0.5, top + 0.005], [-0.5, top + 0.07], [0.08, top + 0.07], [0.12, top + 0.03], [0.12, top - 0.28], [0.04, top - 0.3]];
export const quayWallProfile = (top, bottom = -2.2) => [[0.04, top - 0.3], [0.04, bottom]];

/**
 * The mitre of polygon edge `i` against its neighbours, for extrudeProfile's `mitre`: [k0, k1] such that a profile point
 * `out` m off the edge (on its extrusion side) slides `out × k` along it at the edge's start / end, so that the edge's
 * extrusion and its neighbour's end on the bisector of their corner (a quay's copings at a corner: one stone mitred,
 * not two laid over each other — their tops in one plane fought). `joined(j)`: is edge j extruded too (only those
 * corners are mitred; 0 elsewhere).
 * @returns {[number, number]}
 */
export function polygonMitre(P, i, joined = () => true) {
  const n = P.length, edge = (j) => {
    const { line, side } = polygonEdgePath(P, ((j % n) + n) % n);
    const { tx, tz } = line[0];
    return { tx, tz, nx: -tz * side, nz: tx * side };
  };
  const e = edge(i);
  const k = (f) => {
    // the bisector of the two extrusions' normals; a point d·s + n·u lies on it when s = -u·cross(n, b) / cross(d, b)
    const bx = e.nx + f.nx, bz = e.nz + f.nz;
    if (Math.hypot(bx, bz) < 1e-6) return 0;
    const cr = (ax, az) => ax * bz - az * bx, dd = cr(e.tx, e.tz);
    if (Math.abs(dd) < 1e-6) return 0; // (a straight run on through the corner: nothing to mitre)
    return -cr(e.nx, e.nz) / dd; // (the same formula at either end: s along the edge's own direction from its corner)
  };
  return [joined(i - 1) ? k(edge(i - 1)) : 0, joined(i + 1) ? k(edge(i + 1)) : 0];
}

/**
 * Polygon edge `i` of an area as a path (samples every ~0.5 m) with the outward side sign for extrudeProfile.
 * @returns {{line: object[], side: number}}
 */
export function polygonEdgePath(P, i, step = 0.5) {
  const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, bz - az) || 1;
  const tx = (bx - ax) / L, tz = (bz - az) / L, n = Math.max(1, Math.ceil(L / step)), line = [];
  for (let k = 0; k <= n; k++) line.push({ x: ax + (bx - ax) * k / n, z: az + (bz - az) * k / n, s: L * k / n, tx, tz });
  const mx = (ax + bx) / 2 - tz * 0.05, mz = (az + bz) / 2 + tx * 0.05;          // a point on the +n side
  return { line, side: pointInPolygon(mx, mz, P) ? -1 : 1, length: L };
}
