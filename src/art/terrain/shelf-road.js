/** Roads cut obliquely through a raised desert shelf. Build the cap, verges
 * and the support for the feet from the same centre lines and widths.
 * The original polygon and graded walkways remain in the mission data. */
import { terrainRamp, RAMP_TONES } from '../kit-terrain.js';
import { rampGuards, terrainScarp } from '../rock-scarp.js';
import { shelfSurface } from './shelf-level.js';

const LIFT = .014;
function cut(outline, { a, b, width }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
  const rim = width / 2 + .44;
  const along = (x, z) => (x - a[0])*dx + (z - a[1])*dz;
  const across = (x, z) => (z - a[1])*dx - (x - a[0])*dz;
  const point = (t, side) => [a[0] + dx*t - dz*side, a[1] + dz*t + dx*side];

  // Each verge can intersect a different edge. Find the crossing closest
  // to the crest, keeping track of the polygon winding as we go.
  function edge(side) {
    let hit;
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i], q = outline[(i + 1) % outline.length];
      const u = across(...p), v = across(...q);
      if (u === v) continue;
      const k = (side - u) / (v - u);
      if (k < 0 || k >= 1) continue;
      const t = along(p[0] + (q[0] - p[0])*k, p[1] + (q[1] - p[1])*k);
      if (!hit || Math.abs(t) < Math.abs(hit.t)) hit = { t, side, index: i + k, increasing: u < v };
    }
    return hit;
  }
  const left = edge(rim), right = edge(-rim);
  if (!left || !right) return { outline };
  const start = Math.min(-.68, left.t - .54, right.t - .54);
  const [p, q] = left.increasing ? [right, left] : [left, right];
  const notch = [point(p.t, p.side), point(start, p.side), point(start, q.side), point(q.t, q.side)];
  const first = Math.ceil(p.index), last = Math.floor(q.index) + 1;
  const vertices = p.index < q.index
    ? [...outline.slice(0, first), ...notch, ...outline.slice(last)]
    : [...outline.slice(last, first), ...notch];

  // Round off the last half metre of the grade with a cubic Hermite
  // curve. Both lanes meet the landing with the same horizontal tangent.
  const y = a[2] - .006, slope = (b[2] - a[2]) / length, run = .54;
  function profile(t) {
    if (t <= 0) return y;
    if (t >= run) return a[2] + LIFT + t*slope;
    const k = t / run, delta = a[2] + LIFT + run*slope - y;
    return y + delta*k*k*(3 - 2*k) - run*slope*k*k*(1 - k);
  }
  const apron = { len: .23 - start, skirt: 1.2, y, ends: [left.t, right.t], profile };
  // The pose follows the slab between the discrete simulation heights.
  // A man below the bank must never be lifted onto it by an overhang.
  const height = (x, z) => Math.max(0, profile(along(x, z)));
  function support(x, z, level) {
    const t = along(x, z);
    if (t < -apron.len || t > length + .85 || Math.abs(across(x, z)) > width/2 + .12) return null;
    return Math.abs(height(x, z) - level) < .6 ? height : null;
  }
  return { outline: vertices, apron, support };
}

/** Straight desert roads, ordered from crest to foot. */
export function addShelfRoads(root, world, id, polygon, y, ramps, road = null) {
  const map = world.width > 0 ? [world.width, world.depth] : null;
  const groundAt = world.terrain?.surfaceAt ? (x, z) => world.terrain.surfaceAt(x, z) : null;
  let outline = polygon;
  const joins = ramps.map(r => {
    const join = cut(outline, r);
    outline = join.outline;
    return join;
  });
  // On a climb, keep the strata but dial back the undercut and the
  // overhanging cap. Cover both the authored line and the climber's
  // approach normal to the wall (they diverge at oblique crossings).
  const guards = rampGuards(ramps);
  for (const link of world.grid?.links || []) {
    if (link.kind !== 'climb') continue;
    const [hi, lo] = link.a.y > link.b.y ? [link.a, link.b] : [link.b, link.a];
    if (Math.abs(hi.y - y) > .1 || hi.y - lo.y < .45) continue;
    const n = Math.ceil(Math.hypot(lo.x - hi.x, lo.z - hi.z) / .65);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      guards.plumb.push([hi.x + t * (lo.x - hi.x), hi.z + t * (lo.z - hi.z), 2.65, .072]);
    }
  }
  root.add(terrainScarp(outline, shelfSurface(y), {
    id, map, top: 'sand', side: 'rockOchre', theater: 'desert', ...guards,
  }));
  ramps.forEach(({ a, b, width }, i) => {
    root.add(terrainRamp(a, b, width, {
      top: 'gravel', side: 'rockOchre', faceUp: true,
      wear: { road, foot: RAMP_TONES.ground, lift: LIFT, headApron: joins[i].apron, groundAt },
    }));
  });
  world.shelfRoadAt = (x, z, level) => {
    for (const join of joins) {
      const floor = join.support?.(x, z, level);
      if (floor) return floor;
    }
    return null;
  };
}
