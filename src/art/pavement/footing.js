/**
 * Support for walking and crawling on the rendered pavement. The road
 * index describes the routes and the surface sounds. Its centre lines can
 * differ from the art and omit the slab lift, gutters and battered edges.
 * Keep the draw data off the network that feeds navigation and replay.
 */
import { snowControls } from '../../engine/snow-layers.js';
import { UNIT_HEIGHT } from './precedence.js';

const surfaces = new WeakMap();
const CELL = 1.5;
const DETAIL = .05;
const key = (i, j) => i * 65536 + j;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Vertex displacement from WINTER_PAVE, before barycentric interpolation.
function drift(q, i) {
  const d = q.edge[4*i+2];
  if (d >= 1.55 || q.misc[4*i+3]) return 0;
  const x = q.p[3*i], z = q.p[3*i+2];
  const heap = Math.sin(x*.91 + 1.46*Math.sin(z*1.39)) * Math.sin(z*1.65);
  const y = (.016 + .013*heap) * (1 - smooth(.25, 1.55, d));
  return (y + .057) * smooth(-.09, .36, d) - .057;
}

function sample(q, a, b, c, u, v, out) {
  const w = 1-u-v, { p, edge, cut } = q;
  let coverage = 1;
  if (edge) {
    // The geometry extends past a polygon and under the next stone.
    // Discard at the same interpolated edges as the fragment shader.
    const d = w*edge[a*4+2] + u*edge[b*4+2] + v*edge[c*4+2];
    if (d < 0 || w*cut[a] + u*cut[b] + v*cut[c] < 0) return;
    // A boot spans many pixels. Blend the ragged margin to the next
    // solid surface as the foot travels across the worn edge.
    if (q.ragged && d < .4) coverage = smooth(0, .35, d);
  }
  let y = w*p[3*a+1] + u*p[3*b+1] + v*p[3*c+1];
  if (q.winter) y += snowControls.snowCover.value * (w*drift(q,a) + u*drift(q,b) + v*drift(q,c));
  if (coverage === 1 && y > out.floor) out.floor = y;
  const score = y - q.bias;
  if (score <= out.score) return;
  out.score = score;
  out.y = y;
  out.coverage = coverage;
}

/** The first count children are the drawn ground in world space. Exclude
 * the details appended afterwards, such as bollards and chains. */
export function registerFooting(net, group, count = group.children.length) {
  const areas = [], strips = [], bins = new Map(), fine = new Map();
  let size = 0;
  for (let id = 0; id < count; ++id) {
    const { geometry, material } = group.children[id];
    const { position, aPave, aPvCut, aPvMisc } = geometry.attributes;
    const p = position.array, idx = geometry.index.array;
    const q = { p, idx, edge: aPave?.array, cut: aPvCut?.array, misc: aPvMisc?.array,
      winter: !!material.defines?.WINTER_PAVE, ragged: !!material.userData.pavement?.uPvKind.value.x,
      bias: material.polygonOffsetUnits * UNIT_HEIGHT, grid: geometry.userData.pavementGrid };
    // Large areas already form a regular grid, including the whole
    // Paris district. Reuse its vertex arrays without a triangle index.
    if (q.grid) { areas.push(q); continue; }
    strips[id] = q;
    // Small ironwork and chamfers need much smaller bins. Keep their
    // triangles out of the metre-wide street bins queried by each toe.
    const index = geometry.userData.fineFooting ? fine : bins;
    const step = index === fine ? DETAIL : CELL;
    // Only the narrow strips and profiles need a spatial index. Ignore
    // vertical faces including quay walls. Area kerbs run inwards and
    // are double sided, so their top has the opposite winding.
    for (let t = 0; t < idx.length; t += 3) {
      const a = 3*idx[t], b = 3*idx[t+1], c = 3*idx[t+2];
      const x = p[a], z = p[a+2], bx = p[b], bz = p[b+2], cx = p[c], cz = p[c+2];
      const det = (bz-z)*(cx-x) - (bx-x)*(cz-z);
      if (Math.abs(det) < 1e-9 || (aPave && det < 0)) continue;
      // Pack a triangle reference in one signed integer. Its sign
      // selects the winding of the exposed side.
      const ref = t*count + id;
      const i0 = Math.floor(Math.min(x,bx,cx)/step), i1 = Math.floor(Math.max(x,bx,cx)/step);
      const j0 = Math.floor(Math.min(z,bz,cz)/step), j1 = Math.floor(Math.max(z,bz,cz)/step);
      for (let i = i0; i <= i1; ++i) for (let j = j0; j <= j1; ++j) {
        const k = key(i,j);
        let bin = index.get(k);
        if (!bin) index.set(k, bin = []);
        bin.push(det > 0 ? ref : ~ref);
        ++size;
      }
    }
  }
  if (!areas.length && !size) return null;
  // One compact table instead of retaining thousands of growable lists.
  const table = new Int32Array(size + bins.size + fine.size);
  let next = 0;
  for (const index of [bins, fine]) for (const [k, bin] of index) {
    index.set(k, next);
    table[next++] = bin.length;
    table.set(bin, next);
    next += bin.length;
  }
  const hit = { score: 0, floor: 0, y: 0, coverage: 1 };
  function probe(x, z) {
    hit.score = hit.floor = -Infinity;
    for (let k = 0; k < areas.length; ++k) {
      const q = areas[k], { nx, nz, step } = q.grid;
      const fx = (x-q.p[0])/step, fz = (z-q.p[2])/step;
      if (fx < 0 || fz < 0 || fx >= nx-1 || fz >= nz-1) continue;
      const i = Math.floor(fx), j = Math.floor(fz), a = j*nx+i, u = fx-i, v = fz-j;
      // areaGeometry uses the b-c diagonal and omits only cells whose
      // four edge distances are negative. sample rejects those too.
      if (u+v <= 1) sample(q, a, a+1, a+nx, u, v, hit);
      else sample(q, a+nx+1, a+nx, a+1, 1-u, 1-v, hit);
    }
    query(bins.get(key(Math.floor(x/CELL), Math.floor(z/CELL))), x, z);
    if (fine.size) query(fine.get(key(Math.floor(x/DETAIL), Math.floor(z/DETAIL))), x, z);
    return hit.score !== -Infinity;
  }
  function query(bin, x, z) {
    if (bin !== undefined) for (let k = bin+1, end = k+table[bin]; k < end; ++k) {
      const code = table[k], ref = code < 0 ? ~code : code, id = ref % count;
      const q = strips[id], { p, idx } = q, t = (ref-id)/count;
      const a = idx[t], b = idx[t+(code < 0 ? 2 : 1)], c = idx[t+(code < 0 ? 1 : 2)];
      const ax = p[3*a], az = p[3*a+2], dx = x-ax, dz = z-az;
      const bx = p[3*b]-ax, bz = p[3*b+2]-az, cx = p[3*c]-ax, cz = p[3*c+2]-az;
      const det = bz*cx - bx*cz;
      const u = dz*cx - dx*cz, v = dx*bz - dz*bx;
      if (u >= 0 && v >= 0 && u+v <= det) sample(q, a, b, c, u/det, v/det, hit);
    }
  }
  function top(w, x, z, old) {
    if (!probe(x,z) || hit.y <= old) return old;
    // Entity.syncTransform already includes the simulation elevation.
    // Preserve any higher deck, low prop, Paris lawn or rail approach.
    const e = w.grid?.elevAt?.(x,z) || 0;
    const top = hit.y - e;
    if (hit.coverage === 1) return Math.max(old, top);
    const base = Math.max(old, Math.min(top, hit.floor - e));
    return base + hit.coverage * Math.max(0, top - base);
  }
  function ground(x, z, point = false) {
    const base = this.drawGroundY ?? this.groundY;
    return top(this, x, z, base.call(this, x, z, point));
  }
  ground.top = top;
  // A stone surface under a bridge or plinth is NOT the contact.
  ground.supports = (x,z,y) => probe(x,z) && hit.coverage >= .5 && Math.abs(hit.y-y)<.012;
  surfaces.set(net, ground);
  return () => { if (surfaces.get(net) === ground) surfaces.delete(net); };
}

/** Add only the visible pavers to a point support (not a boot-sized stride). */
export function pavedPoint(w, x, z, floor) {
  const surface = surfaces.get(w?.roads?.net);
  return surface ? surface.top(w, x, z, floor) : floor;
}

/** True when a small grounded object actually rests on paving. */
export function onPaving(w, x, z, y) {
  return surfaces.get(w?.roads?.net)?.supports(x,z,y) ?? false;
}

/** A height callback called with the world as receiver. */
export function walkingGround(world, base = world?.drawGroundY ?? world?.groundY) {
  return (base && surfaces.get(world.roads?.net)) || base;
}
