/**
 * The M15 crossings share one longitudinal section for the setts, rails,
 * pavement, parked tyres and foot placements. Local X runs bank to bank.
 * These are mission-scale interpretations, not 1:1 survey dimensions.
 */
const TOE = .043;
const RUNOUT = 3.55;
const EASE = 2.4;

// Integrate smoothstep. The grade and its derivative vanish where a
// straight joins an easing curve, even at the crown and both landings.
function rise(t) {
  if (t <= 0) return 0;
  if (t >= EASE) return t - EASE * .5;
  const f = t / EASE;
  return t * f * f * (1 - .5 * f);
}

export function parisBridge(def) {
  const { id, x, z, w, d, rot = 0 } = def;
  const hw = w / 2, hd = d / 2;
  const reach = hw + RUNOUT;
  const crown = Math.max(.585, Math.min(.74, .049 * reach));
  const run = reach - .97;
  const bridge = {
    id, x, z, hw, hd, c: Math.cos(rot), s: Math.sin(rot),
    reach, crown, run, grade: (crown - TOE) / (run - EASE),
  };
  return Object.assign(bridge, spanLayout(bridge));
}

export function bridgeLevel(br, u) {
  const t = br.reach - Math.abs(u);
  if (t >= br.run) return br.crown;
  return TOE + br.grade * (rise(t) - rise(t - br.run + EASE));
}

export function parisDeckAt(decks, x, z) {
  for (const br of decks) {
    const dx = x - br.x, dz = z - br.z;
    const u = dx * br.c + dz * br.s;
    if (Math.abs(u) > br.reach) continue;
    const v = dz * br.c - dx * br.s;
    if (Math.abs(v) <= br.hd) return bridgeFoot(br, u, v);
  }
  return null;
}

// The river plane lies 2.8 m below the original datum. Keep the escape
// lane in the middle of each scaled span. An iron arch crosses the
// whole clear channel at Alexandre III and the Petit Bras.
function spanLayout(br) {
  const wide = br.id === 'pont_alexandre' || br.id === 'pont_double';
  const radius = wide ? br.hw * .72 : Math.max(4.4, br.hw * .522);
  const pier = wide ? 0 : radius + (br.hw < 9 ? .36 : .55);
  const walk = br.id === 'pont_change' ? .47 : Math.min(.91, br.hd * .215);
  return { radius, pier, walk };
}

// One source for the launch's headroom test and the actual voussoirs.
// The arched underside is sampled at equal angles, not equal X intervals.
// Only masonry spans have outer openings and projecting cutwaters.
export function arches(br) {
  const { hw, radius, pier, crown } = br;
  const centre = {
    radius, crown: crown - .313, drop: pier ? 1.91 : 1.59,
    steps: 36, lip: pier ? .012 : .026,
  };
  if (!pier) return { centre };
  const start = 2 * pier - radius, finish = hw - .49;
  const span = (finish - start) * .5, offset = start + span;
  const outer = {
    start, finish, offset, radius: span, crown: bridgeLevel(br, offset) - .278,
    drop: Math.min(1.42, span * .78), steps: 16, lip: .012,
  };
  const aspect = br.id === 'pont_alma' ? 1.55 : 1.06;
  return { centre, outer, aspect };
}

export function walkRise(br, u) {
  return Math.min(1, Math.max(0, (br.hw + .85 - Math.abs(u)) / 1.2)) * .064;
}

export function bridgeFoot(br, u, v) {
  return bridgeLevel(br, u) + (Math.abs(v) >= br.hd - br.walk ? walkRise(br, u) : 0);
}

// Builders clip their own quayside detail to the approach, including
// trim that overlaps the landing just outside the upper river wall.
export function landingDrop(decks, x, z) {
  for (const br of decks) {
    const dx = x - br.x, dz = z - br.z;
    const u = dx * br.c + dz * br.s;
    const v = Math.abs(dz * br.c - dx * br.s);
    if (Math.abs(u) > br.reach + 1 || v > br.hd + 2.65) continue;
    // At 2.2 m centres a coping slab can span the entire corner.
    // Drop both ends together. Ease back on the adjoining stones.
    const out = Math.max(0, v - br.hd, Math.abs(u) - br.reach);
    const fall = Math.max(0, .35 + .035 - bridgeLevel(br, u));
    return fall * Math.min(1, Math.max(0, (2.65 - out) * 1.75));
  }
  return 0;
}

// The two ends of a quay parapet are mitred against the *outside* of
// the bridge rail. This keeps the head of the walk open on skew spans.
export function railReturn(decks, x, z, ex, ez, len) {
  for (const br of decks) {
    const dx = x - br.x, dz = z - br.z;
    const u = dx * br.c + dz * br.s;
    const v = dz * br.c - dx * br.s;
    const gap = Math.abs(v) - br.hd - .34;
    if (gap < 0 || gap > len * .5 + .2 || Math.abs(Math.abs(u) - br.hw) > 2.6) continue;
    const cross = ez * br.c - ex * br.s;
    if (Math.abs(cross) < .55) continue;
    const a = -Math.sign(v) * gap / cross;
    if (Math.abs(a) < len * .5) return { a, b: -(ez * br.s + ex * br.c) / cross };
  }
  return null;
}

// Drop the intersecting street kerb and pavement together at a landing.
// Each strip retains its existing topology, UVs and shared support buffer.
// Keep the last interval level by the sill before returning to full depth.
export function dockKerbs(group, decks) {
  if (!group || !decks.length) return;
  for (const m of group.children) {
    if (m.material.name !== 'pavement-detail:kerb' && m.material.name !== 'pavement:flags') continue;
    const g = m.geometry, p = g.attributes.position;
    if (!g.boundingBox) g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    let changed = false;
    for (const br of decks) {
      if (br.x + 21 < min.x || br.x - 21 > max.x || br.z + 21 < min.z || br.z - 21 > max.z) continue;
      for (let j = 0; j < p.count; j++) {
        const dx = p.getX(j) - br.x, dz = p.getZ(j) - br.z;
        const u = Math.abs(dx * br.c + dz * br.s);
        const v = Math.abs(dz * br.c - dx * br.s);
        const y = p.getY(j);
        const out = Math.max(u - br.reach, v - br.hd);
        if (y < .026 || out > 2.35 || u < br.hw - 3.5) continue;
        const f = Math.min(1, 2.35 - out);
        p.setY(j, y + (.01 - y) * .92 * f * f * (3 - 2 * f));
        changed = true;
      }
    }
    if (changed) {
      p.needsUpdate = true;
      g.computeBoundingBox();
      g.computeBoundingSphere();
      g.computeVertexNormals();
    }
  }
}

// Place foam and the flow deflection at the same cutwaters as the model.
export function seineCutwaters(structures) {
  const points = [];
  for (const def of structures) {
    if (def.type !== 'bridge') continue;
    const br = parisBridge(def);
    if (!br.pier) continue;
    for (const side of [-1, 1]) {
      const u = br.pier * side;
      points.push({ x: br.x + br.c * u, z: br.z + br.s * u, r: (br.pier - br.radius) * 1.8 });
    }
  }
  return points;
}
