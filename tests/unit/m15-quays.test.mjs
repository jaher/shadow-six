/**
 * M15 Paris Burning, the Seine quays and what stands by them (canal-edges lane, user 12-06: "Edges of the canal need
 * work, people seem to cross them, there is a car crossing the edge etc"; "Placement of some cars doesnt make sense in
 * that paris mission"). The quay parapet is drawn only, a metre inland of the water the nav grid knows (art/m15-quays.js):
 *  - quayClear / quayOffset measure from the parapet line on the chains the art draws, toward the water;
 *  - the anglers sit behind the parapet, never in it; the mission's own pieces by the river (the hedgehogs, the
 *    Île de la Cité motorcycle, the sentries' posts, the walkers' halts, the squad's starts) stand clear of it;
 *  - the parked cars (art/m15-cars.js) stand on a carriageway, parallel to it, a hand off the kerb, nose with the
 *    traffic, off the parapet and the water, clear of the city blocks, the monuments and each other.
 * The walkers' own routes and steps, and the street furniture the Paris art registers, are checked in the running game
 * (tests/m15-quay-edges.test.mjs).
 */
import { test, assert } from './lib.mjs';
import { QUAY_CHAINS, QUAY_GAPS, QUAY_PARAPET_HW, QUAY_WALK_CLEAR, quayOffset, quayClear, nearQuayGap } from '../../src/art/m15-quays.js';
import { PARIS_ANGLER_SPOTS } from '../../src/art/m15-paris.js';
import M15 from '../../src/missions/m15_paris_burning.js';
import { PARIS_VEHICLE_PLACEMENTS } from '../../src/art/m15-cars.js';
import { PARIS_ILOT_POLYS } from '../../src/art/m15-paris-ilots.js';
import { sampleCenterline } from '../../src/world/roads.js';

const rect = (x, z, h, hl, hw, step = 0.2) => {
  const c = Math.cos(h), s = Math.sin(h), out = [], nu = Math.max(1, Math.ceil(hl / step)), nv = Math.max(1, Math.ceil(hw / step));
  for (let a = -nu; a <= nu; a++) for (let b = -nv; b <= nv; b++) { const u = hl * a / nu, v = hw * b / nv; out.push([x + u * c - v * s, z + u * s + v * c]); }
  return out;
};
const worstS = (pts) => Math.max(...pts.map(([x, z]) => quayOffset(x, z)?.s ?? -99));

test('m15 quays: the four chains and their 20 openings; offsets are measured toward the water', () => {
  assert.deepEqual(QUAY_CHAINS.map((c) => c.id), ['rive_droite', 'rive_gauche', 'cite_nord', 'cite_sud']);
  assert.equal(QUAY_GAPS.length, 20);
  // the Right Bank by the Louvre: the chain runs (312, 112) → (352, 117), the Seine to the south
  const z0 = 112 + (322 - 312) * (5 / 40);
  assert.ok(Math.abs(quayOffset(322, z0).s) < 1e-9, 'on the line');
  assert.ok(quayOffset(322, z0 + 0.5).s > 0.49, 'south of it: the water side');
  assert.ok(quayOffset(322, z0 - 2).s < -1.9, 'north of it: inland');
  assert.ok(!quayClear(322, z0 - 0.5), 'half a metre inland: inside the clearance');
  assert.ok(quayClear(322, z0 - (QUAY_PARAPET_HW + QUAY_WALK_CLEAR) - 0.02), 'past the clearance');
  assert.ok(!quayClear(322, z0 + 0.6), 'on the coping outside the parapet');
  assert.ok(quayClear(322, 60), 'far inland: no quay');
  assert.ok(nearQuayGap(281, 105.5) && !nearQuayGap(322, z0), 'Pont Royal is an opening, the Quai du Louvre is not');
  // the Left Bank (water to the north) and the island's south quay (water to the south)
  assert.ok(quayOffset(230, 109).s > 0 && quayOffset(230, 113).s < 0, 'Left Bank: north is the water');
  assert.ok(quayOffset(390, 151).s > 0 && quayOffset(390, 148).s < 0, 'Île de la Cité south (the line at z 150): south is the water');
});

test('m15 quays: the seated anglers sit behind the parapet, not in it', () => {
  assert.equal(PARIS_ANGLER_SPOTS.length, 18);
  for (const [x, z] of PARIS_ANGLER_SPOTS) {
    const s = quayOffset(x, z)?.s;
    assert.ok(s != null && s <= -(QUAY_PARAPET_HW + 0.5), `angler ${x},${z}: ${s?.toFixed(2)} m from the parapet line`);
    assert.ok(s > -3, `angler ${x},${z} is on the quay (${s?.toFixed(2)})`);
  }
});

test('m15 quays: the mission\'s pieces by the river stand clear of the parapet', () => {
  const near = [];
  for (const s of M15.structures) {
    if (!(s.w > 0 && s.d > 0) || s.type === 'bridge') continue;
    const pts = rect(s.x, s.z, s.rot || 0, s.w / 2, s.d / 2);
    const w = worstS(pts);
    if (w > -6) near.push(s.id);
    // (the Eiffel Tower's north pier stands on the quay coping itself: the parapet opens for it, QUAY_GAPS)
    if (s.id === 'eiffel_pier_n') { assert.ok(nearQuayGap(70.9, 164.2)); continue; }
    assert.ok(w <= -QUAY_PARAPET_HW, `${s.id} reaches ${w.toFixed(2)} m toward the water from the parapet line`);
  }
  assert.ok(near.includes('hh_2') && near.includes('r75_cite'), `the quay-side pieces are measured (${near.join(', ')})`);
  for (const e of M15.enemies) {
    const pts = [[e.x, e.z], ...(e.route?.points || []).map((p) => [p.x, p.z])];
    for (const [x, z] of pts) assert.ok(quayClear(x, z, 0.25), `${e.id} at ${x},${z} stands in the quay parapet (${quayOffset(x, z)?.s.toFixed(2)})`);
  }
  for (const c of M15.commandos) assert.ok(quayClear(c.x, c.z, 0.25), `${c.role} starts in the quay parapet`);
});

// the parked cars' footprints (m15-paris.js VEHICLE_OBB_DIMS: length, width)
const DIMS = { opel_blitz_cargo: [6.3, 2.4], opel_blitz_tanker: [6.3, 2.4], sdkfz251_c: [5.9, 2.2], horch901: [4.9, 1.9], citroen11: [4.8, 1.9], kubelwagen: [3.8, 1.6], r75_sidecar: [2.4, 1.7] };
// German vehicles at their posts, off the roads on purpose: in the Kommandantur yard and on the Parvis by the watch post
const MILITARY = new Set(['kubelwagen', 'opel_blitz_cargo', 'opel_blitz_tanker', 'sdkfz251_c', 'r75_sidecar']);
const POSTS = ['court_hq', 'parvis_nd'];
const pip = ([x, z], poly) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
// the carriageway as drawn: roads.js samples a centripetal Catmull-Rom spline through the authored points (every 1 m)
const LINE = new Map();
const line = (r) => LINE.get(r) || LINE.set(r, sampleCenterline(r.points, 1, r.spline !== false).map((p) => [p.x, p.z])).get(r);
const near = (r, x, z) => {
  let best = null;
  const P = line(r);
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
    const t = Math.max(0, Math.min(L, (x - ax) * tx + (z - az) * tz)), d = Math.hypot(x - ax - tx * t, z - az - tz * t);
    if (!best || d < best.d) best = { d, tx, tz, side: (tx * (z - az) - tz * (x - ax)) >= 0 ? 1 : -1 };
  }
  return best;
};
const box = (x, z, h, hl, hw) => { const c = Math.cos(h), s = Math.sin(h); return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [x + u * c - v * s, z + u * s + v * c]); };
const overlap = (A, B) => {   // separating axes of two rectangles given as corner lists
  for (const P of [A, B]) for (let i = 0; i < 2; i++) {
    const ax = P[i + 1][0] - P[i][0], az = P[i + 1][1] - P[i][1];
    const pa = A.map(([x, z]) => x * ax + z * az), pb = B.map(([x, z]) => x * ax + z * az);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
};

test('m15 cars: every street car is parked at a kerb, parallel, nose with the traffic, off the quays, squares and blocks', () => {
  const roads = M15.roads.filter((r) => r.kerb && r.surface !== 'gravel');
  const plazas = M15.pavements.filter((p) => (p.raise || 0) > 0).map((p) => p.points || [[p.x - p.w / 2, p.z - p.d / 2], [p.x + p.w / 2, p.z - p.d / 2], [p.x + p.w / 2, p.z + p.d / 2], [p.x - p.w / 2, p.z + p.d / 2]]);
  const water = M15.terrain.filter((t) => t.terrain === 'water' || t.terrain === 'shallow').map((t) => t.points || [[t.x - t.w / 2, t.z - t.d / 2], [t.x + t.w / 2, t.z - t.d / 2], [t.x + t.w / 2, t.z + t.d / 2], [t.x - t.w / 2, t.z + t.d / 2]]);
  const solids = M15.structures.filter((s) => s.w > 0 && s.d > 0 && s.type !== 'bridge').map((s) => ({ id: s.id, R: box(s.x, s.z, s.rot || 0, s.w / 2, s.d / 2) }));
  const street = PARIS_VEHICLE_PLACEMENTS.filter(([a, , , , , deck]) => a !== 'rowboat' && deck == null);
  assert.ok(street.length >= 100, `${street.length} street cars`);
  const placed = [];
  for (const [asset, x, z, h] of street) {
    const [L, W] = DIMS[asset], name = `${asset} ${x},${z}`;
    const pts = rect(x, z, h, L / 2, W / 2, 0.3);
    const R = box(x, z, h, L / 2, W / 2);
    assert.ok(!pts.some((p) => water.some((w) => pip(p, w))), `${name} over the water`);
    assert.ok(worstS(pts) <= -0.95, `${name} on the quay coping / parapet (${worstS(pts).toFixed(2)}: the coping reaches 0.755 m inland of the parapet line)`);
    for (const il of PARIS_ILOT_POLYS) assert.ok(!pts.some((p) => pip(p, il)), `${name} inside a city block`);
    for (const s of solids) assert.ok(!overlap(R, s.R), `${name} in ${s.id}`);
    for (const o of placed) assert.ok(!overlap(box(x, z, h, L / 2 + 0.4, W / 2), o.R), `${name} against ${o.name}`);
    placed.push({ name, R });
    const post = M15.pavements.find((p) => POSTS.includes(p.id) && pts.every((q) => pip(q, p.points || [[p.x - p.w / 2, p.z - p.d / 2], [p.x + p.w / 2, p.z - p.d / 2], [p.x + p.w / 2, p.z + p.d / 2], [p.x - p.w / 2, p.z + p.d / 2]])));
    if (post) { assert.ok(MILITARY.has(asset), `${name}: only German vehicles stand in ${post.id}`); continue; }
    assert.ok(!pts.some((p) => plazas.some((pl) => pip(p, pl))), `${name} on a square`);
    // on one kerbed carriageway, all of it
    const r = roads.find((rd) => pts.every(([px, pz]) => near(rd, px, pz).d <= rd.width / 2 + 1e-3));
    assert.ok(r, `${name} is not on a carriageway`);
    const n = near(r, x, z);
    const ang = Math.acos(Math.min(1, Math.abs(Math.cos(h) * n.tx + Math.sin(h) * n.tz))) * 180 / Math.PI;
    assert.ok(ang <= 3, `${name} stands ${ang.toFixed(1)} deg across ${r.id}`);
    const gap = r.width / 2 - n.d - W / 2;
    assert.ok(gap >= 0.15 && gap <= 0.5, `${name} is ${gap.toFixed(2)} m off ${r.id}'s kerb`);
    // right-hand traffic: on the polyline's left-normal side (+1, the driver's right going along it) it faces along it
    const along = Math.cos(h) * n.tx + Math.sin(h) * n.tz;
    assert.ok(n.side > 0 ? along > 0 : along < 0, `${name} faces against the traffic on ${r.id}`);
    // a kerbed quay has its kerb on the river side only: cars park there
    if (r.kerb.side) assert.ok((r.kerb.side === 'left') === (n.side > 0), `${name} on ${r.id}'s kerbless side`);
  }
});
