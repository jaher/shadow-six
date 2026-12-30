/**
 * Seine patrol launch clearance. Water and the carriageway share grid
 * cells. A B.HIGH stamp at a pier would block the road and a driveable
 * water cell alone says nothing about the wheelhouse under the arch.
 */
import { angleDiff } from '../../core/math.js';
import { arches, parisBridge } from '../../art/paris-bridges.js';
import { LAUNCH_Y } from '../../art/m15-seine.js';

// Horizontal envelopes of paris_patrol_boat.glb measured from the root.
// [aft Z, forward Z, half-width, top Y, offset X] in metres. The
// widest plan sections include both tips. Keep the existing game hull
// against the quays, but allow the raked bow to pass a cutwater.
const PLAN = [
  [-5.06, -4.60, 1.21, 1.21], // transom
  [-4.60, -3.50, 1.37, 1.21],
  [-3.50,  3.50, 1.52, 1.21], // deck
  [ 3.50,  4.50, 1.11, 1.21],
  [ 4.30,  5.80,  .84, 1.46], // prow
  [-5.58, -4.80,  .03, 2.03], // stern ensign
];
const LAUNCH = [
  ...PLAN,
  [-4.80,  4.30, 1.11, 1.51], // guard rails
  [  .98,  2.60, 1.00, 1.70], // forward rails
  [ 2.60,  4.16,  .25, 1.90], // foredeck gun
  [-2.20,   .98, 1.12, 2.33], // wheelhouse
  [-2.18, -1.74,  .29, 2.52],
  [ -.71,  -.50,  .58, 2.61], // crossbar
  [ -.71,  -.31,  .03, 2.69],
  [  .28,   .70,  .56, 2.55],
  [  .41,   .71,  .15, 2.67, .42], // offset searchlight
];
const GAP = .04;
const SIGNS = [-1, 1];

// Width of the opening at a given height. Use the actual angular stations
// in paris-spans.arch (the straight chords sit below the mathematical arc).
function opening(section, y) {
  const { radius, drop, steps: count } = section;
  const crown = section.crown - section.lip;
  if (y >= crown) return 0;
  if (y <= crown - drop) return radius;
  const cos = 1 - (crown - y) / drop, step = Math.PI / count;
  const a = Math.floor(Math.acos(cos) / step) * step, b = a + step;
  const f = (Math.cos(a) - cos) / (Math.cos(a) - Math.cos(b));
  return radius * (Math.sin(a) + f * (Math.sin(b) - Math.sin(a)));
}

// Separating axes for a launch slice and a rectangular strip of masonry.
// Positive values are penetration in metres, negative values are clear.
function overlap(x, z, c, s, l, w, a, b) {
  const C = Math.abs(c), S = Math.abs(s);
  return Math.min(l*C + w*S + a - Math.abs(x), l*S + w*C + b - Math.abs(z),
    a*C + b*S + l - Math.abs(c*x + s*z), a*S + b*C + w - Math.abs(c*z - s*x));
}

function channel(def) {
  const br = parisBridge(def);
  const { hd, hw, radius, pier } = br;
  const { centre, outer, aspect } = arches(br);
  const cut = pier && (pier - radius) * 1.14; // widest belt
  // Tangents enclose the elliptical cutwaters including their mouldings.
  const tangents = pier && Array.from({ length: 16 }, (_, j) => {
    const a = j * Math.PI / 16, c = Math.cos(a), s = Math.sin(a);
    return { c, s, extent: cut * Math.hypot(c, aspect * s) };
  });
  const bands = LAUNCH.map(([lo, hi, width, top, lateral = 0]) => {
    const y = LAUNCH_Y + top + .02;
    const clear = opening(centre, y);
    const side = outer ? opening(outer, y) : 0;
    // The underside of the approach slab is at -.13 m. Only the
    // lights reach that level. Other parts can stop at the bank face.
    const edge = y > -.13 ? br.reach : hw;
    const walls = [];
    for (const sign of SIGNS) {
      const add = (a, b) => walls.push({ x: sign * (a + b) / 2, r: (b - a) / 2 });
      if (side) { add(clear, outer.offset - side); add(outer.offset + side, edge); }
      else add(clear, edge);
    }
    return { lateral, shift: (lo + hi) / 2, l: (hi - lo) / 2 + GAP, w: width + GAP, walls };
  });
  // Include the projecting voussoirs and the iron fascia flanges.
  return { br, bands, tangents, cut, aspect, half: hd + (pier ? .206 : .168) };
}

/** Compile once for this mission, using the definitions even headlessly. */
export function launchClearance(defs) {
  const channels = defs.filter(d => d?.type === 'bridge').map(channel);
  function depth(x, z, h, travel = 0) {
    const hx = Math.cos(h), hz = Math.sin(h);
    let worst = 0;
    for (const { br, bands, tangents, cut, aspect, half } of channels) {
      const dx = x - br.x, dz = z - br.z;
      const u = dx * br.c + dz * br.s, v = dz * br.c - dx * br.s;
      if (Math.abs(u) > br.hw + 6.2 + travel || Math.abs(v) > br.hd + 7.4 + travel) continue;
      const c = hx * br.c + hz * br.s, s = hz * br.c - hx * br.s;
      for (const band of bands) {
        const a = u + c * band.shift + s * band.lateral, b = v + s * band.shift - c * band.lateral;
        for (const wall of band.walls) worst = Math.max(worst, overlap(a - wall.x, b, c, s, band.l + travel, band.w, wall.r, half));
      }
      if (!br.pier) continue;
      // The cutwaters project from both faces beyond the arch opening.
      for (const end of SIGNS) for (const side of SIGNS) {
        const du = u - br.pier * end, dv = v - (br.hd + .087) * side;
        if (overlap(du, dv, c, s, 5.85 + travel, 1.57, cut, cut * aspect) <= worst) continue;
        for (let i = 0; i < PLAN.length; i++) {
          const { w, shift } = bands[i], l = bands[i].l + travel;
          const a = du + c * shift, b = dv + s * shift;
          let gap = overlap(a, b, c, s, l, w, cut, cut * aspect);
          if (gap <= worst) continue;
          for (const n of tangents) {
            gap = Math.min(gap, n.extent + l * Math.abs(c*n.c + s*n.s) + w * Math.abs(c*n.s - s*n.c) - Math.abs(a*n.c + b*n.s));
            if (gap <= worst) break;
          }
          worst = Math.max(worst, gap);
        }
      }
    }
    return worst;
  }
  // A nearest sample is within 3 cm of any point on the swept outline,
  // including the bow on a short-way turn over the heading wrap. Old saves
  // touching the new stone can still unwind toward shallower penetration.
  function clear(x, z, h, tx, tz, th) {
    const da = angleDiff(h, th), dx = tx - x, dz = tz - z;
    if (dx === 0 && dz === 0 && da === 0) return true;
    const n = Math.max(1, Math.ceil((Math.hypot(dx, dz) + 6.2 * Math.abs(da)) / .06));
    if (n === 1 && !depth(tx, tz, th)) return true;
    let prior = depth(x, z, h);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const next = depth(x + dx * f, z + dz * f, h + da * f);
      if (next > 0 && (prior === 0 || next > prior + 1e-8)) return false;
      prior = next;
    }
    return true;
  }
  // The union of parallel rectangles along a straight course is one
  // longer rectangle. Check before committing the turn. A launch driven
  // right up to a pier can lose all room for turning (boats never back up).
  function straight(x, z, h, distance) {
    const dx = Math.cos(h) * distance, dz = Math.sin(h) * distance;
    if (!depth(x + dx/2, z + dz/2, h, distance/2)) return true;
    // Old saves can start within a new solid. Only move to less contact.
    const d = depth(x, z, h);
    if (!d) return false;
    // The escape sweep only needs to cover the span already occupied.
    const out = Math.min(distance, 24), ox = x + out * Math.cos(h), oz = z + out * Math.sin(h);
    if (depth(ox, oz, h) >= d || !clear(x, z, h, ox, oz, h)) return false;
    if (out === distance) return true;
    const half = (distance - out) / 2;
    return !depth(ox + half * Math.cos(h), oz + half * Math.sin(h), h, half);
  }
  return { depth, clear, straight };
}
