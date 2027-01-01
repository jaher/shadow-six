/**
 * M15 Paris Burning: the Seine quays as data, shared by the quay art (art/m15-paris.js addEmbankmentChain), the walking
 * civilians (art/m15-civilians.js), the parked cars and street furniture next to the river, and their tests.
 *
 * A chain is the quay's crown line, land side to water side: the low granite parapet stands ON the line (0.48 m thick,
 * y 0.35 – 0.91), the coping and the quay wall lie on its water side (the coping overhangs 1 m, the wall drops into
 * the Seine 2 m out). `side` names the water side: +1 the left-hand normal of the polyline (−ez, ex), −1 the right.
 * The parapet opens at the bridgeheads and the water steps (QUAY_GAPS: centre x, z and radius).
 *
 * Canal-edges lane (user 12-06: "Edges of the canal need work, people seem to cross them, there is a car crossing the
 * edge etc"): the parapet is drawn only (the nav grid knows the water, not the parapet a metre inland of it), so the
 * pedestrians' routes, their step-asides and the parked cars ignored it. quayClear() is the rule they keep now: a body
 * centre at least `clear` m inside the parapet's inner face (or the open quay edge at a gap).
 * @module art/m15-quays
 */

/** The four quay chains (Right Bank, Left Bank, Île de la Cité north and south), as m15-paris.js has drawn them since art pass 1. */
export const QUAY_CHAINS = Object.freeze([
  // Right Bank Seine embankment wall (water is to the SOUTH / +Z -> waterSide = +1 for E-going polyline!)
  { id: 'rive_droite', side: 1, pts: [
    [0, 223], [14, 209], [34, 183], [54, 154], [78, 119], [105, 105], [142, 95],
    [177, 92], [214, 89], [252, 98], [282, 106], [312, 112], [352, 117], [384, 109], [418, 118], [440, 126], [478, 138],
  ] },
  // Left Bank Seine embankment wall (water is to the NORTH / -Z -> waterSide = -1 for E-going polyline; aligned cleanly to TERRAIN [66,169] at Pont d'Iéna!)
  { id: 'rive_gauche', side: -1, pts: [
    [26, 240], [47, 205], [66.2, 169.5], [91, 138], [113, 123], [146, 114], [178, 110],
    [213, 107.5], [250, 115], [280, 123], [310, 128], [350, 137], [372, 155], [402, 169], [440, 181], [478, 193],
  ] },
  // Île de la Cité island embankment walls (Grand Bras north -> waterSide = -1; Petit Bras south -> waterSide = +1; extended past x=440 so NO tan sand edge!)
  { id: 'cite_nord', side: -1, pts: [[358, 128], [384, 121], [416, 130], [440, 138], [478, 150]] },
  { id: 'cite_sud', side: 1, pts: [[360, 133], [376, 144], [404, 156], [440, 168], [478, 180]] },
]);

/** Parapet openings: all 16 bridgehead landings (both ends of the 8 bridges), the 3 Marine water steps and the Eiffel Tower's north pier [x, z, r]. */
export const QUAY_GAPS = Object.freeze([
  // Pont d'Iéna (RB & LB)
  [51.4, 157.8, 5.2], [66.2, 169.4, 5.2],
  // Pont de l'Alma (RB & LB)
  [113.5, 102.7, 5.2], [118.5, 121.5, 5.2],
  // Pont Alexandre III (RB & LB)
  [176.8, 92.0, 5.4], [178.0, 110.0, 5.4],
  // Pont de la Concorde (RB & LB)
  [214.4, 89.1, 5.2], [213.2, 107.5, 5.2],
  // Pont Royal (RB & LB)
  [281.0, 105.5, 5.2], [277.0, 122.4, 5.2],
  // Pont Neuf (RB & LB)
  [355.8, 116.0, 5.2], [351.2, 138.0, 5.2],
  // Pont au Change (RB & Île de la Cité North)
  [395.1, 111.9, 4.2], [392.1, 123.3, 4.2],
  // Pont au Double (Île de la Cité South & LB)
  [394.7, 152.0, 4.2], [391.3, 164.0, 4.2],
  // 3 Marine shallow water-step openings!
  [222.0, 106.5, 5.8], [226.0, 92.2, 6.2], [356.0, 128.0, 4.5],
  // (canal-edges lane) the Eiffel Tower's north pier stands on the Left Bank quay by the Pont d'Iéna: the parapet stops
  // at it instead of running into its plinth (one block)
  [70.9, 164.2, 1.2, 'parapet'],
]);

/** The parapet's half thickness (m): it stands on the chain line. */
export const QUAY_PARAPET_HW = 0.24;
/** The pedestrians' clearance: a body centre this far inside the parapet's inner face (half a body + half a body width). */
export const QUAY_WALK_CLEAR = 0.5;

export const nearQuayGap = (x, z) => QUAY_GAPS.some(([gx, gz, gr]) => Math.hypot(x - gx, z - gz) < gr);
/** A bridgehead or water-step opening (no parapet, no submerged footing); not the parapet-only opening at the pier. */
export const nearQuayLanding = (x, z) => QUAY_GAPS.some(([gx, gz, gr, only]) => !only && Math.hypot(x - gx, z - gz) < gr);

/** One set of mitre cuts for the visible coping stones AND the swimmer's
 * routes. A hole in the parapet and its landing must use the same bay. */
export function quayBlocks(pts, parking) {
  const blocks = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 1.5) continue;
    const steps = Math.ceil(L / 2.2), sg = { x0, z0, dx, dz, L, ex: dx/L, ez: dz/L, steps };
    for (let s = 0; s < steps; s++) {
      const t = (s + .5) / steps, mx = x0 + dx*t, mz = z0 + dz*t;
      const bay = parking.landing(mx, mz, L/steps, -Math.atan2(dz, dx));
      blocks.push({ i, s, sg, mx, mz, bay, foot: !nearQuayLanding(mx, mz), par: !bay && !nearQuayGap(mx, mz) });
    }
  }
  return blocks;
}

// the chain segments in a 4 m hash (the walkers ask several thousand times a frame)
const SEGS = [];
for (const ch of QUAY_CHAINS) {
  for (let i = 0; i < ch.pts.length - 1; i++) {
    const [ax, az] = ch.pts[i], [bx, bz] = ch.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    // (as the art: a run under 1.5 m draws no blocks)
    if (L < 1.5) continue;
    const ex = (bx - ax) / L, ez = (bz - az) / L;
    SEGS.push({ ax, az, ex, ez, L, wx: -ez * ch.side, wz: ex * ch.side, chain: ch.id });
  }
}
const HG = 4, REACH = 6, HASH = new Map();
for (let k = 0; k < SEGS.length; k++) {
  const s = SEGS[k], bx = s.ax + s.ex * s.L, bz = s.az + s.ez * s.L;
  for (let gx = Math.floor((Math.min(s.ax, bx) - REACH) / HG); gx <= Math.floor((Math.max(s.ax, bx) + REACH) / HG); gx++) {
    for (let gz = Math.floor((Math.min(s.az, bz) - REACH) / HG); gz <= Math.floor((Math.max(s.az, bz) + REACH) / HG); gz++) {
      const key = gx * 4096 + gz, list = HASH.get(key);
      if (list) list.push(k); else HASH.set(key, [k]);
    }
  }
}

/**
 * How far (x, z) lies toward the water from the nearest quay crown line it stands abreast of (m: > 0 on the water side,
 * < 0 inland), and that line's chain id; null when no quay line is within 6 m. Points past a segment's ends measure to
 * its end (an outside corner) with the segment's own side.
 */
export function quayOffset(x, z) {
  const list = HASH.get(Math.floor(x / HG) * 4096 + Math.floor(z / HG));
  if (!list) return null;
  let best = null, bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const s = SEGS[list[i]];
    const dx = x - s.ax, dz = z - s.az;
    const t = Math.max(0, Math.min(s.L, dx * s.ex + dz * s.ez));
    const px = s.ax + s.ex * t, pz = s.az + s.ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestD && d <= REACH) { bestD = d; best = { s: dx * s.wx + dz * s.wz, d, chain: s.chain }; }
  }
  return best;
}

/** A body centre at (x, z) keeps `clear` m inside every quay parapet's inner face (and the open quay edge at a gap). */
export function quayClear(x, z, clear = QUAY_WALK_CLEAR) {
  const q = quayOffset(x, z);
  return !q || q.s <= -(QUAY_PARAPET_HW + clear);
}
