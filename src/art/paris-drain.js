import { BufferAttribute, Vector3 } from 'three';
import { gameplayGeometry } from '../engine/gameplay-geometry.js';
import { due, runSliced } from '../engine/slice.js';
import { outline } from './paris-curb.js';

// build_exact_paris uses one low gutter box per run and two iron
// boxes per inlet (a 720 mm cover and a 640 mm plate inside the curb).
// Reuse their private draw vertices, after the balcony pass. The other
// indices, materials, measured geometry and three district draws stay put.
function* reserve(mesh, boxes, iron) {
  const g = mesh.geometry, source = gameplayGeometry(g);
  const { position: p, normal, uv } = g.attributes, m = mesh.matrixWorld.elements;
  if (source === g || !g.userData.coplanarBaked || !g.index || g.groups.length ||
      ![p, normal, uv].every(a => a && !Object.values(source.attributes).includes(a)) ||
      m[0] !== m[5] || m[5] !== m[10] || m[5] <= 0) return;
  const low = new Uint8Array(p.count), used = new Uint8Array(p.count);
  for (let j = 0; j < p.count; j++) {
    const y = p.getY(j) * m[5] + m[13];
    low[j] = iron ? (y > .026 && y < .076) || (y > .165 && y < .181) : y > -.009 && y < .045;
    if (!(j & 8191) && due()) yield;
  }
  const old = g.index.array, pool = new Uint32Array(boxes * 24);
  const keep = new old.constructor(old.length + (iron ? boxes * 27 : 0));
  let count = 0, end = 0, total = 0;
  for (let i = 0; i < old.length; i += 3) {
    const a = old[i], b = old[i + 1], c = old[i + 2];
    if (low[a] && low[b] && low[c]) {
      used[a] |= 1; used[b] |= 1; used[c] |= 1;
      count++;
    } else {
      used[a] |= 2; used[b] |= 2; used[c] |= 2;
      keep[end++] = a;
      keep[end++] = b;
      keep[end++] = c;
    }
    if (!(i & 4095) && due()) yield;
  }
  if (count !== boxes * 12) return;
  for (let j = 0; j < used.length; j++) {
    if (used[j] === 3) return;
    if (used[j] === 1) pool[total++] = j;
  }
  if (pool.length !== total) return;
  let cursor = 0;
  function vertex(v, n, s, t) {
    const j = pool[cursor++];
    p.setXYZ(j, (v.x - m[12]) / m[0], (v.y - m[13]) / m[5], (v.z - m[14]) / m[10]);
    normal.setXYZ(j, n.x, n.y, n.z);
    uv.setXY(j, s, t);
    return j;
  }
  function quad(a, b, c, d) {
    keep[end++] = a; keep[end++] = b; keep[end++] = c;
    keep[end++] = a; keep[end++] = c; keep[end++] = d;
  }
  function finish() {
    g.setIndex(new BufferAttribute(keep.subarray(0, end), 1));
    if (iron) g.boundingBox.min.y = Math.min(g.boundingBox.min.y, (.022 - m[13]) / m[5]);
  }
  return { vertex, quad, finish };
}

const inner = .225, outer = .487, lip = .038, foot = .036;
const height = d => lip + (foot - lip) * (d - inner) / (outer - inner);
const up = new Vector3(0, 1, 0);
// The Café de la Seine court is raised to y=.057. Keep the bottoms of
// its four grilles clear, grading the gutter back down beyond the setts.
const courtLift = (p, margin = 0) => p.x >= 292 - margin && p.x <= 318 + margin &&
  p.z >= 141 - margin && p.z <= 159 + margin ? .039 : 0;

// A sloping cast rim, three crowned ribs and a lower transverse tie.
// Weathering and sheen use the existing cast iron. The recess below the
// eight open slots is above the street base and below the gutter stones.
function grille(iron, e, center) {
  const { vertex, quad } = iron, variant = Math.round(e.L * 100) % 3;
  const offset = (variant - 1) * .004, rise = courtLift(center);
  const length = .348, span = .311 - variant * .003, back = inner + .023, front = outer - .023;
  const at = (x, d, y, nx = 0, nd = 0) => {
    const p = center.clone().addScaledVector(e.u, x).addScaledVector(e.n, d).setY(y + rise);
    const n = up.clone().addScaledVector(e.u, nx).addScaledVector(e.n, nd).normalize();
    return vertex(p, n, x * 2 + .46 + variant * .13, d * 2 + .04);
  };
  function rect(w, a, b, y, tilt) {
    return [at(-w, a, y || height(a), -tilt, -tilt), at(w, a, y || height(a), tilt, -tilt),
      at(w, b, y || height(b), tilt, tilt), at(-w, b, y || height(b), -tilt, tilt)];
  }
  const rim = rect(length, inner, outer, 0, .31);
  const crown = rect(span, back, front, .041, -.16);
  const low = rect(span - .002, back + .002, front - .002, .023, -4);
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    quad(rim[j], rim[k], crown[k], crown[j]);
    quad(crown[j], crown[k], low[k], low[j]);
  }
  quad(...rect(span - .002, back + .002, front - .002, .023, 0));
  // Each rib tapers toward its polished crown. The heavier middle
  // one braces the plate under a wheel. Ends bear on the cast frame.
  function rib(across, center, width, y) {
    const v = [];
    for (const h of [y, .023]) {
      const w = width + (y === h ? 0 : .002), t = y === h ? .45 : 4;
      for (const [s, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        v.push(across ? at(center + s * w, d < 0 ? back : front, h, t * s) : at(s * span, center + d * w, h, 0, t * d));
      }
    }
    quad(v[0], v[1], v[2], v[3]);
    for (let j = across ? 1 : 0; j < 4; j += 2) {
      const k = (j + 1) % 4;
      quad(v[k], v[j], v[j + 4], v[k + 4]);
    }
  }
  for (let i = -1; i <= 1; i++) rib(false, .356 + i * (.055 + offset), i ? .011 : .014, .042);
  rib(true, offset * 5, .013, .038);
}

function* fit(edges, metal, stone) {
  const sites = new Map();
  let count = 0;
  for (const e of edges) {
    const t = e.L < 5.5 ? [] : e.L < 15 ? [.5] : [.28, .72];
    // Step the two intersected inlets away from the curved road kerbs
    // on Friedland and Rivoli. Keep each one on its own gutter run.
    if (t.length === 1 && Math.hypot(e.A.x - 191.107, e.A.z - 27.836) < .03) t[0] = .72;
    if (t.length === 1 && Math.hypot(e.A.x - 283.835, e.A.z - 69.401) < .03) t[0] = .74;
    count += t.length;
    sites.set(e, t);
  }
  const iron = yield* reserve(metal, count * 2, true);
  const channel = yield* reserve(stone, edges.length, false);
  if (!iron || !channel) return;
  const { vertex, quad } = channel;
  // Stay within the original chunk at the ends of the outermost runs.
  const limit = stone.geometry.boundingBox.clone().applyMatrix4(stone.matrixWorld).expandByScalar(-.00005);
  const toe = p => p.setY(.003).clamp(limit.min, limit.max);
  function border(point, end) {
    const rise = courtLift(point, 3.7), a = end.nose.clone().setY(lip + rise);
    // At the western passage only 201 mm separate facing curb stones.
    // Neck down both gutters between the last drain and the turn.
    const narrow = Math.hypot(point.x - 104.635, point.z - 69.274) < .02 ||
      Math.hypot(point.x - 103.606, point.z - 70.772) < .02;
    const b = point.clone().lerp(end.nose, (narrow ? .264 : outer) / inner).setY(foot + rise);
    return [a, b, toe(point.clone().lerp(b, 1.04))];
  }
  function opening(e, s, rise) {
    const p = e.A.clone().addScaledVector(e.u, s);
    return [p.clone().addScaledVector(e.n, inner).setY(lip + rise),
      p.clone().addScaledVector(e.n, outer).setY(foot + rise), toe(p.addScaledVector(e.n, outer * 1.04))];
  }
  // The iron rim and the two adjacent setts occupy disjoint rectangles
  // with common edges. The outside skirt closes the fall to the road.
  function stoneTop([a, b], [c, d]) {
    // The old facade scale put one boulder across the channel.
    const v = p => vertex(p, up, p.x * .98, p.z * .98);
    quad(v(a), v(c), v(d), v(b));
  }
  function skirt([, a, toeA], [, b, toeB]) {
    const n = b.clone().sub(a).cross(toeA.clone().sub(a)).normalize();
    // Unfold the same sett over the bevel, including diagonal turns.
    const v = (p, dy = 0) => vertex(p, n, (p.x + n.x * dy) * .98, (p.z + n.z * dy) * .98);
    quad(v(a), v(b), v(toeB, b.y - toeB.y), v(toeA, a.y - toeA.y));
  }
  function span(a, b, divided) {
    if (a[1].y !== b[1].y) {
      // Keep the last metre of the raised court level. Start the ramp
      // beyond its footprint so it never shears through the setts.
      const high = a[1].y > b[1].y ? a : b;
      const m = a.map((v, i) => v.clone().lerp(b[i], .5).setY(high[i].y));
      stoneTop(a, m);
      skirt(a, m);
      a = m;
    }
    stoneTop(a, b);
    if (divided) skirt(a, b);
  }
  for (const e of edges) {
    const a = border(e.A, e.a), b = border(e.B, e.b);
    const taper = a[1].y > foot || b[1].y > foot || Math.abs(e.A.clone().sub(a[1]).dot(e.n) + outer) > .001 ||
      Math.abs(e.B.clone().sub(b[1]).dot(e.n) + outer) > .001;
    let left = a;
    // Keep the same grade under boots and wheels as under the four
    // raised grilles. The midpoint of a change of slope is level.
    const levels = [{ s: 0, y: a[0].y-lip }];
    for (const t of sites.get(e)) {
      const s = t * e.L, center = e.A.clone().lerp(e.B, t), rise = courtLift(center);
      levels.push({s: s-.348, y: rise}, {s: s+.348, y: rise});
      const right = opening(e, s - .348, rise);
      span(left, right, taper);
      grille(iron, e, center);
      const next = opening(e, s + .348, rise);
      if (taper) skirt(right, next);
      left = next;
    }
    levels.push({s:e.L, y:b[0].y-lip});
    if (levels.some(k => k.y > .001)) e.grade = levels;
    span(left, b, taper);
    if (!taper) skirt(a, b);
    if (e.b.cut) {
      const next = border(e.B, e.next.a);
      stoneTop(b, next);
      skirt(b, next);
    }
    if (due()) yield;
  }
  channel.finish();
  iron.finish();
}

// After fitParisCurbs and fitParisBalustrades, before street batching.
export function fitParisDrains(root, file) {
  if (!/^paris_ilots_(west|central|east)\.glb$/.test(file)) return;
  let walk, metal, stone;
  root.traverse(m => {
    if (!m.isMesh) return;
    const name = m.material?.name;
    if (/^(?:paris:)?iron_wrought$/.test(name)) metal = m;
    if (/^(?:paris:)?stone_dark$/.test(name)) stone = m;
    if (/^(?:paris:)?(?:paris_)?sidewalk_pave$/.test(name)) walk = m;
  });
  if (!walk || !metal || !stone) return;
  const edges = outline(walk);
  if (edges?.every(e => e.a && e.b)) return runSliced(fit(edges, metal, stone));
}
