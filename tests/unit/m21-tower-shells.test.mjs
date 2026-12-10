/**
 * M21's towers seen from every side (user 2026-12-06: "I still see through the Valhalla towers when looking from
 * behind"; castle-kit setCastleFaces, art/castle-faces.js):
 *  - a see-through probe at the game camera (orthographic, pitch 25 / 40 / 60, all round): parallel rays over a tower;
 *    a ray whose first hit is a single-sided face seen from behind with no front face within 0.3 m behind it sees
 *    THROUGH the tower (what single-sided culling draws there is whatever lies further on: the sky, the moat);
 *  - its negative control: an open box, an inverted face, and M21's pieces built without FACES (the D towers' open
 *    backs, the keep's open bodies, the arches' inside-out rings) are caught; the same pieces with FACES are not;
 *  - every tower of the castle as M21 builds it (scripts/m21-art.js on a bare world) passes;
 *  - what gameplay measures stays the build without FACES, byte for byte (the gates, the turrets, the stair towers, the
 *    N range's rampart, the curtains cut at the D towers, the keep).
 *  - the MG nests on the walls stand clear of the D towers' backs, against an open parapet, their field of fire open,
 *    and the HQ terrace's Flak is drawn laid on the sky, clear of the château wing (user 2026-12-09: "Looks like guns
 *    pointing outward should not be behind the half tower");
 *  - the curtains' parapets run up to every D tower's body on both sides, merlons at their rhythm (user 2026-12-09
 *    "Fix the gap in between towers missing merlons / wall"), and no gap anywhere along a curtain but crenels of 0.4 m
 *    and more: the water gate's span closed (its parapet measured with cw_e1), the SW bastion's, the corner bartizan's
 *    and the (134, 46) bend's slots (drawn only) — the castle without those closers as control.
 * Run with the unit suite: node tests/unit/run.mjs m21-tower-shells
 */
import * as THREE from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { test, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { Geo, buildTwinGatehouse, buildRoundTower, buildCurtain, setCastleFaces, segFrame } from '../../src/art/castle-kit.js';
import { faced } from '../../src/art/castle-faces.js';
import { dTower, buildKeep, towerPlan } from '../../src/art/m21-castle.js';
import { buildM21Art, FLAK_DRAWN_AIM, MERLON_RULES, PARAPET_CLOSERS, CASTLE_INSIDE } from '../../src/missions/scripts/m21-art.js';
import { buildFlakEmplacement } from '../../src/art/field-guns.js';
import { MG_NESTS, mgNestGun } from '../../src/art/m21-occupation.js';
import { gameplayGeometry, hasGameplayGeometry } from '../../src/engine/gameplay-geometry.js';

const m21 = getMission('m21');
const S = (id) => m21.structures.find((s) => s.id === id);
const withFaces = (on, fn) => { setCastleFaces(on); try { return fn(); } finally { setCastleFaces(false); } };

/** The drawn, opaque triangles of `root` (world): positions for a BVH, their normals, single-sided or not. */
function triangles(root) {
  root.updateMatrixWorld(true);
  const pos = [], nrm = [], two = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  root.traverse((n) => {
    if (!n.isMesh) return;
    for (let p = n; p; p = p.parent) if (p.visible === false) return;
    const m = n.material;
    if (!m || m.visible === false || (m.transparent && (m.opacity < 0.98 || m.depthWrite === false))) return; // (decals, glass)
    const g = n.geometry, P = g.attributes.position, I = g.index, cnt = I ? I.count : P.count;
    for (let i = 0; i < cnt; i += 3) {
      A.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(n.matrixWorld);
      B.fromBufferAttribute(P, I ? I.getX(i + 1) : i + 1).applyMatrix4(n.matrixWorld);
      C.fromBufferAttribute(P, I ? I.getX(i + 2) : i + 2).applyMatrix4(n.matrixWorld);
      u.subVectors(B, A); v.subVectors(C, A); u.cross(v);
      if (u.lengthSq() < 1e-12) continue;
      u.normalize();
      pos.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z);
      nrm.push(u.x, u.y, u.z);
      two.push(m.side === THREE.DoubleSide);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return { bvh: pos.length ? new MeshBVH(geo) : null, nrm, two };
}

/**
 * Game-camera rays over a tower (x, z: its axis; r: the radius its faults count within; y0..y1). A sample whose first
 * hit lies in the tower's cylinder, above the water (`water`: below it the moat hides everything), on a single-sided
 * face seen from behind (not grazing), with no front face within `gap` behind = SEE-THROUGH. @returns {{rays, see}}
 */
function probe(T, t, { step = 0.3, pitches = [25, 40, 60], yaws = 12, gap = 0.3, water = -0.25 } = {}) {
  let rays = 0, see = 0;
  if (!T.bvh) return { rays, see };
  const ray = new THREE.Ray(), dir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), o = new THREE.Vector3();
  const c = new THREE.Vector3(t.x, (t.y0 + t.y1) / 2, t.z), H = (t.y1 - t.y0) / 2 + t.r;
  const dot = (k) => T.nrm[k * 3] * dir.x + T.nrm[k * 3 + 1] * dir.y + T.nrm[k * 3 + 2] * dir.z;
  for (const pitch of pitches) for (let k = 0; k < yaws; k++) {
    const a = ((k * 360) / yaws + 15) * (Math.PI / 180), e = (pitch * Math.PI) / 180;
    dir.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
    right.set(Math.cos(a), 0, -Math.sin(a)); up.crossVectors(right, dir).normalize();
    // (the grid set off the geometry's own lines: a ray running exactly along a face is no view)
    for (let i = -t.r + step * 0.37; i <= t.r; i += step) for (let j = -H + step * 0.61; j <= H; j += step) {
      o.copy(c).addScaledVector(right, i).addScaledVector(up, j).addScaledVector(dir, -100);
      ray.set(o, dir);
      const hits = T.bvh.raycast(ray, THREE.DoubleSide, 0, 250);
      if (!hits.length) continue;
      hits.sort((p, q) => p.distance - q.distance);
      const h0 = hits[0], P = h0.point;
      if (Math.hypot(P.x - t.x, P.z - t.z) > t.r || P.y < Math.max(t.y0, water) || P.y > t.y1) continue;
      rays++;
      const k0 = Math.floor(h0.face.a / 3);
      if (T.two[k0] || dot(k0) <= 0.02) continue; // a front face (or two-sided, or seen edge-on)
      const front = hits.find((h) => { const kk = Math.floor(h.face.a / 3); return T.two[kk] || dot(kk) < -0.02; });
      if (!front || front.distance - h0.distance > gap) see++;
    }
  }
  return { rays, see };
}

// ---------------------------------------------------------------- the negative control
test('m21 tower shells: the probe catches an open box and an inverted face, not a closed box', () => {
  const box = (open, invert) => {
    const G = new Geo('probe');
    const r = 2;
    G.box('ashlar', 0, 3, 0, 2 * r, 6, 2 * r);                                  // closed (hexa: no bottom — it stands)
    const g = G.build('b');
    if (open || invert) {
      const P = g.children[0].geometry.attributes.position;
      if (open) for (let v = 0; v < 6; v++) P.setY(v, -50);                     // its top (the first two triangles) gone
      if (invert) { for (let c = 0; c < 3; c++) { const t = P.getComponent(7, c); P.setComponent(7, c, P.getComponent(8, c)); P.setComponent(8, c, t); } }
    }
    return g;
  };
  const t = { x: 0, z: 0, r: 2.9, y0: 0, y1: 7 };
  assert.equal(probe(triangles(box(false, false)), t).see, 0, 'a closed box is not see-through');
  assert.ok(probe(triangles(box(true, false)), t).see > 50, 'an open box is (its inner faces culled)');
  assert.ok(probe(triangles(box(false, true)), t).see > 5, 'an inverted face is');
});

test('m21 tower shells: M21\'s pieces without FACES are caught (D tower back, keep bodies, inside-out arch rings), with FACES not', () => {
  // a D tower on cw_s, with the curtain under it (its walk the floor of the tower's back)
  const p = towerPlan(m21).find((q) => q.kind === 'd');
  const dt = (on) => withFaces(on, () => { const G = new Geo('d'); dTower(G, p.F, p.u, p.r, { top: p.top }); return G.build('d'); });
  const [cx, cz] = p.F.at(p.u, 2.5), td = { x: cx, z: cz, r: p.r + 0.9, y0: 6.8, y1: p.top + 9 };
  const curtain = buildCurtain([p.F.at(p.u - 8, 0), p.F.at(p.u + 8, 0)], { width: 5, h: 7, inside: [88, 72], parapet: false, bartizans: false, seed: 'probe' });
  const scene = (g) => { const s = new THREE.Group(); s.add(g, curtain.clone()); return s; };
  const d0 = probe(triangles(scene(dt(false))), td), d1 = probe(triangles(scene(dt(true))), td);
  assert.ok(d0.see > 100, `the D tower's open back is caught without FACES (${d0.see} of ${d0.rays})`);
  assert.ok(d1.see <= d1.rays * 0.0005, `and closed with FACES (${d1.see} of ${d1.rays})`);
  // the keep: the donjon and the hall open under their roofs
  const hq = S('hq'), kb = { x0: hq.x - hq.w / 2, x1: hq.x + hq.w / 2, z0: hq.z - hq.d / 2, z1: hq.z + hq.d / 2, y0: hq.baseY ?? 0, seed: 'hq' };
  const tk = { x: 12, z: 50, r: 9, y0: kb.y0 + 5, y1: kb.y0 + 32 };
  const k0 = probe(triangles(withFaces(false, () => buildKeep(kb))), tk, { step: 0.4 }), k1 = probe(triangles(withFaces(true, () => buildKeep(kb))), tk, { step: 0.4 });
  assert.ok(k0.see > 300, `the keep's open bodies are caught without FACES (${k0.see} of ${k0.rays})`);
  assert.ok(k1.see <= k1.rays * 0.001, `and closed with FACES (${k1.see} of ${k1.rays})`);
  // a gatehouse: its arch's voussoir rings inside out (seen from behind: inverted, the wall 6 cm behind) and the notches
  const gs = S('gh_sw'), go = { x: gs.x, z: gs.z, rot: gs.rot, w: gs.w, d: gs.d, walkY: 7, seed: gs.id, name: 'gate' };
  const tg = { x: gs.x, z: gs.z, r: 4.6, y0: 3.2, y1: 6.2 };
  const inv = (on) => { const T = triangles(withFaces(on, () => buildTwinGatehouse(go))); return probe(T, tg, { gap: 0.5 }).see + probe(T, tg, { gap: 0.02 }).see; };
  assert.ok(inv(false) > 200, `the arch's inside-out rings are caught without FACES (${inv(false)})`);
  assert.ok(inv(true) <= 10, `and not with FACES (${inv(true)})`);
});

// ---------------------------------------------------------------- the castle as M21 builds it
/** M21's art on a bare world: every structure an empty group at the origin (scripts/m21-art.js swaps its art in). */
function buildCastle() {
  const scene = new THREE.Scene(), structures = new Map();
  for (const s of m21.structures) { const g = new THREE.Group(); g.name = `struct:${s.id}`; scene.add(g); structures.set(s.id, { object3d: g }); }
  buildM21Art({ scene, structures, mission: m21, groundY: () => 0, interactables: [], onBelTick() {}, setpieces: new Map() });
  return { scene, structures };
}
const CASTLE = { built: null, control: null };
const castle = () => (CASTLE.built ||= buildCastle());
/** The castle without the closers of the curtains' last parapet gaps (scripts/m21-art.js PARAPET_CLOSERS): the gaps
 *  master had (the water gate's span, the SW bastion's slot, the corner bartizan's, the (134, 46) bend's) as control. */
const control = () => {
  if (CASTLE.control) return CASTLE.control;
  const saved = { ...PARAPET_CLOSERS };
  for (const k of Object.keys(PARAPET_CLOSERS)) PARAPET_CLOSERS[k] = false;
  try { return (CASTLE.control = buildCastle()); } finally { Object.assign(PARAPET_CLOSERS, saved); }
};

test('m21 tower shells: no tower of the castle is see-through from any side (gates, turrets, stair towers, keep, church, round and D towers)', () => {
  const { scene } = castle();
  const T = triangles(scene);
  const towers = [
    ['gh_sw', 57, 114, 8.5, 0, 16], ['gh_se', 116, 114, 8.5, 0, 16], ['gh_in', 72, 66, 8.5, 0, 14], ['turret', 29, 57, 4.2, 12, 30],
    ['h_tur', 95.1, 118, 3.5, 0, 14], ['blk_n', 90, 35.5, 5.5, 0, 20], ['blk_ne', 119, 42, 6, 0, 18], ['church tower', 108.6, 46.1, 3.5, 4, 33],
    ['keep', 12, 50, 10, 13, 45],
    ...towerPlan(m21).map((t, i) => (t.kind === 'round' ? [`round ${i}`, t.x, t.z, t.r + 1.2, -1.7, t.top + 12] : (() => { const [x, z] = t.F.at(t.u, 2.5); return [`D ${i}`, x, z, t.r + 0.9, -1.7, t.top + 10]; })())),
  ];
  const bad = [];
  let total = 0;
  for (const [id, x, z, r, y0, y1] of towers) {
    const p = probe(T, { x, z, r, y0, y1 }, { step: 0.35, pitches: [25, 40, 60], yaws: 8 });
    total += p.rays;
    assert.ok(p.rays > 500, `${id}: probed (${p.rays} rays)`);
    if (p.see > p.rays * 0.0005) bad.push(`${id} ${p.see}/${p.rays}`);
  }
  assert.equal(bad.length, 0, `see-through towers: ${bad.join(', ')} (of ${total} rays)`);
});

test('m21 tower shells: gameplay measures every faced piece as built without FACES, byte for byte', () => {
  // the builders' own twins
  const go = { x: 57, z: 114, rot: 0.26, w: 12, d: 8, walkY: 7, seed: 'gh_sw', name: 'gate:gh_sw' };
  const tw = { x: 29, z: 57, r: 2.5, y0: 13, deckY: 26, door: Math.PI / 2, seed: 'turret' };
  for (const [build, o] of [[buildTwinGatehouse, go], [buildRoundTower, tw]]) {
    const drawn = faced(build, o), laid = withFaces(false, () => build(o));
    const byName = new Map(); laid.traverse((m) => m.isMesh && byName.set(m.name, m));
    let turned = 0;
    drawn.traverse((m) => {
      if (!m.isMesh) return;
      const g = gameplayGeometry(m.geometry), l = byName.get(m.name);
      assert.ok(l, `${m.name}: a laid namesake`);
      assert.deepEqual(Array.from(g.attributes.position.array), Array.from(gameplayGeometry(l.geometry).attributes.position.array), `${m.name}: measured as laid`);
      if (m.geometry.attributes.position.count !== g.attributes.position.count || m.geometry.attributes.position.array.some((v, i) => v !== g.attributes.position.array[i])) turned++;
    });
    assert.ok(turned > 0, `${o.seed}: something is drawn otherwise`);
  }
  // in the castle: the swapped pieces measure their laid build (the gates, turrets, stair towers, T_n, the keep), the cut
  // curtains their whole build
  const { structures } = castle();
  const measured = (id) => { const out = []; structures.get(id).object3d.traverse((m) => { if (m.isMesh && m.visible !== false) out.push(m); }); return out; };
  for (const id of ['gh_sw', 'gh_se', 'gh_in', 'turret', 'h_tur', 'blk_n', 'blk_ne', 't_n', 'water_gate']) {
    const ms = measured(id);
    assert.ok(ms.length > 0 && ms.every((m) => hasGameplayGeometry(m.geometry)), `${id}: measured on its laid twin`);
  }
  for (const id of ['cw_sw', 'cw_e1', 'cw_e2']) {
    for (const m of measured(id)) {
      const g = gameplayGeometry(m.geometry), P = g.attributes.position;
      let low = 0; for (let i = 0; i < P.count; i++) if (P.getY(i) < -50) low++;
      assert.equal(low, 0, `${id} ${m.name}: gameplay measures the whole build, nothing dropped`);
    }
  }
  const keepFlags = measured('hq').find((m) => /keep:flags$/.test(m.name));
  assert.ok(keepFlags && gameplayGeometry(keepFlags.geometry).attributes.position.count < keepFlags.geometry.attributes.position.count, 'the keep\'s roof walks are drawn only');
});

// ---------------------------------------------------------------- the MG nests on the walls
/**
 * What is wrong with an MG nest on a curtain's walk (art/m21-occupation.js MG_NESTS; user 2026-12-09, the D towers closed
 * behind: "Looks like guns pointing outward should not be behind the half tower"): standing in a D tower's back zone (its
 * ring within the tower's cut of the parapet, r + 0.9 round the arc's centre, + the ring's 1.3 m), its ring not against
 * the parapet's inner face, its MG's bipod not on the coping, masonry before the muzzle within 6 m across ±30° (5° steps;
 * level, 3° up and 3° down). T: the castle without the occupation layer (the nest's own bags are not in its way).
 */
function nestFaults(T, n) {
  const out = [];
  let nd = 0;
  for (const t of towerPlan(m21)) {
    if (t.kind !== 'd') continue;
    nd++;
    const [x, z] = t.F.at(t.u, 2.5), d = Math.hypot(n.x - x, n.z - z);
    if (d < t.r + 0.9 + 1.3) out.push(`in D tower d${nd}'s back zone (${d.toFixed(2)} m from its axis, r ${t.r})`);
  }
  const ray = new THREE.Ray();
  const hit = (o, d, far) => { ray.origin.set(...o); ray.direction.set(...d).normalize(); const h = T.bvh.raycast(ray, THREE.DoubleSide, 0.005, far); return h.length ? Math.min(...h.map((q) => q.distance)) : Infinity; };
  const c = Math.cos(n.face), s = Math.sin(n.face);
  // (the ring's outer radius: 1.22, 1.25 with its bags' jitter)
  const face = hit([n.x, n.y + 0.5, n.z], [c, 0, s], 4);
  if (!(face > 1.25 && face < 1.4)) out.push(`the parapet's inner face ${face.toFixed(2)} m from the ring's centre (1.25..1.4)`);
  const gun = mgNestGun(n);
  for (const f of gun.feet) {
    const d = hit([f[0], f[1] + 0.05, f[2]], [0, -1, 0], 2);
    if (!(d > 0.03 && d < 0.08)) out.push(`a bipod foot ${(d - 0.05).toFixed(2)} m over masonry`);
  }
  fan: for (let dy = -30; dy <= 30; dy += 5) for (const de of [-3, 0, 3]) {
    const a = n.face + (dy * Math.PI) / 180, e = (de * Math.PI) / 180;
    const d = hit(gun.muzzle, [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], 6);
    if (d < 6) { out.push(`masonry ${d.toFixed(2)} m before the muzzle (${dy}°, ${de}°)`); break fan; }
  }
  return out;
}

test('m21 MG nests: on open stretches of the walls, clear of the D towers\' backs, their field of fire open (6 m, ±30°)', () => {
  const { scene } = castle();
  const occ = scene.getObjectByName('m21art:occupation');
  assert.ok(occ, 'the occupation layer is built');
  occ.visible = false;
  let T;
  try { T = triangles(scene); } finally { occ.visible = true; }
  // the negative control: the nests where they stood before (on the walk right behind d3 and d4, aimed into their backs)
  for (const n of [{ id: 'mg_cws (old)', x: 90.66, z: 125.92, y: 7, face: (105.6 * Math.PI) / 180 }, { id: 'mg_cwe1 (old)', x: 130.66, z: 103.11, y: 7, face: (55.3 * Math.PI) / 180 }]) {
    const f = nestFaults(T, n);
    assert.ok(f.some((q) => /back zone/.test(q)) && f.some((q) => /before the muzzle/.test(q)), `${n.id}: caught (${f.join('; ')})`);
  }
  assert.ok(MG_NESTS.length >= 2, 'the nests');
  for (const n of MG_NESTS) assert.deepEqual(nestFaults(T, n), [], n.id);
});

/** Masonry within `R` m of any of `muzzles` ([x, y, z]) across ±30° (5° steps) of azimuth `az`, at `el` and 3° up and down. */
function fieldFaults(T, muzzles, az, el, R = 6) {
  const ray = new THREE.Ray(), out = [];
  for (const [i, o] of muzzles.entries()) {
    fan: for (let dy = -30; dy <= 30; dy += 5) for (const de of [-3, 0, 3]) {
      const a = az + (dy * Math.PI) / 180, e = el + (de * Math.PI) / 180;
      ray.origin.set(...o); ray.direction.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      const h = T.bvh.raycast(ray, THREE.DoubleSide, 0.005, R);
      if (h.length) { out.push(`muzzle ${i}: masonry ${Math.min(...h.map((q) => q.distance)).toFixed(2)} m off (${dy}°, ${de}°)`); break fan; }
    }
  }
  return out;
}

test('m21 Flak on the HQ terrace: drawn laid on the sky, its field clear 6 m (±30°), gameplay measuring it as built', () => {
  const { scene, structures } = castle();
  const occ = scene.getObjectByName('m21art:occupation'), flak = structures.get('flak_hq').object3d;
  occ.visible = false; flak.visible = false;
  let T;
  try { T = triangles(scene); } finally { occ.visible = true; flak.visible = true; }
  // the four barrels' muzzles (art/field-guns.js flakvierling: the pivot 1.15 m over the floor, pairs 0.42 m either side,
  // 0.17 m over and under, 2 m long + the flash hider), elevation 0.75 as built
  const s = S('flak_hq'), y0 = s.baseY ?? 0, drawn = FLAK_DRAWN_AIM.flak_hq;
  const muzzles = (az, el) => {
    const d = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)], out = [];
    for (const side of [-1, 1]) for (const up of [-0.17, 0.17]) out.push([s.x - Math.sin(az) * 0.42 * side + d[0] * 2.18, y0 + 0.03 + 1.15 + up + d[1] * 2.18, s.z + Math.cos(az) * 0.42 * side + d[2] * 2.18]);
    return out;
  };
  // the negative control: as built (aim −1.0 rad, NNE) the barrels point into the château wing's S wall
  const built = fieldFaults(T, muzzles(-1.0, 0.75), -1.0, 0.75);
  assert.ok(built.length === 4 && built.every((f) => / off \(/.test(f)), `as built: caught (${built.join('; ')})`);
  assert.ok(drawn && drawn.elev >= 0.75, 'flak_hq is drawn re-aimed, raised');
  assert.deepEqual(fieldFaults(T, muzzles(drawn.aim, drawn.elev), drawn.aim, drawn.elev), [], 'drawn: its field clear');
  // gameplay measures the emplacement as built, byte for byte; what is drawn is the re-aimed build
  const o = { x: s.x, z: s.z, r: s.r, h: s.h, y0, seed: s.id };
  const by = (g) => { const m = new Map(); g.traverse((q) => q.isMesh && m.set(q.name, q)); return m; };
  const laid = by(buildFlakEmplacement(o)), aimed = by(buildFlakEmplacement({ ...o, ...drawn }));
  let n = 0, turned = 0;
  flak.traverse((m) => {
    if (!m.isMesh) return;
    n++;
    const l = laid.get(m.name), a = aimed.get(m.name);
    assert.ok(l && a, `${m.name}: built twice`);
    assert.deepEqual(Array.from(gameplayGeometry(m.geometry).attributes.position.array), Array.from(l.geometry.attributes.position.array), `${m.name}: measured as built`);
    assert.deepEqual(Array.from(m.geometry.attributes.position.array), Array.from(a.geometry.attributes.position.array), `${m.name}: drawn re-aimed`);
    if (Array.from(a.geometry.attributes.position.array).some((v, i) => v !== l.geometry.attributes.position.array[i])) turned++;
  });
  assert.ok(n >= 3 && turned >= 1, `${n} meshes, ${turned} drawn otherwise than measured`);
});

// ---------------------------------------------------------------- the parapet at the D towers
/**
 * Openings in a curtain's parapet along its segment `F` (a castle-kit segFrame) from u0 to u1: rays from the walk (w 1.6
 * + the parapet's shift) outward 1.8 m at the parapet wall's height (7.5) and the merlons' (8.6), every 5 cm. Returns the
 * open runs [u0, u1] of each: the wall's must be none, the merlons' no wider than a crenel.
 */
function parapetRuns(T, F, u0, u1, pOut = 0) {
  const ray = new THREE.Ray(), runs = { wall: [], merlons: [] };
  for (const [y, k] of [[7.5, 'wall'], [8.6, 'merlons']]) {
    let run = null;
    for (let u = u0; u <= u1 + 1e-9; u += 0.05) {
      const [x, z] = F.at(u, 1.6 + pOut);
      ray.origin.set(x, y, z); ray.direction.set(F.n[0], 0, F.n[1]);
      const open = T.bvh.raycast(ray, THREE.DoubleSide, 0, 1.8).length === 0;
      if (open) run = run ? [run[0], u] : [u, u];
      else if (run) { runs[k].push(run); run = null; }
    }
    if (run) runs[k].push(run);
  }
  return runs;
}

test('m21 D towers: the curtain\'s parapet runs up to every tower on both sides, wall and merlons (no bay, no slot)', () => {
  const { scene } = castle();
  const occ = scene.getObjectByName('m21art:occupation');
  occ.visible = false;
  let T;
  try { T = triangles(scene); } finally { occ.visible = true; }
  const width = (r) => r[1] - r[0] + 0.05;
  // the probe sees an opening: the crenels on an open stretch (cw_s seg 0 between d2 and d3), the water gate's span as
  // master had it (the castle without its closers; closed now: the curtains' gaps test below)
  const Fs = towerPlan(m21).find((t) => t.kind === 'd' && t.F.L > 38).F;
  const cren = parapetRuns(T, Fs, 18.5, 22.5), inner = cren.merlons.filter((r) => r[0] > 18.5 && r[1] < 22.5);
  assert.ok(cren.wall.length === 0 && inner.length >= 1 && inner.every((r) => width(r) > 0.6 && width(r) < 0.9), `crenels seen (${JSON.stringify(cren)})`);
  const Fw = { at: (u, w) => [139 + w, 85 - u], n: [1, 0] }; // (along x 139 from z 85 S over the water gate)
  const c0 = control().scene, occ0 = c0.getObjectByName('m21art:occupation');
  occ0.visible = false;
  let T0;
  try { T0 = triangles(c0); } finally { occ0.visible = true; }
  assert.ok(parapetRuns(T0, Fw, 0, 4).wall.some((r) => width(r) > 2), 'the water gate\'s open span seen (without the closers)');
  assert.equal(parapetRuns(T, Fw, 0, 4).wall.length, 0, 'and closed');
  let nd = 0;
  const bad = [];
  for (const t of towerPlan(m21)) {
    if (t.kind !== 'd') continue;
    nd++;
    // (its curtain: the one whose segment starts at the frame's origin; cw_e2's parapet stands 0.33 m out)
    const [ox, oz] = t.F.at(0, 0), wall = m21.structures.find((q) => q.type === 'castle_wall' && (q.points || []).some((p) => Math.hypot(p[0] - ox, p[1] - oz) < 1e-6));
    const pOut = wall?.parapetOut ?? 0;
    for (const s of [-1, 1]) {
      const a = t.u + s * (t.r - 0.3), b = t.u + s * (t.r + 2.6), runs = parapetRuns(T, t.F, Math.min(a, b), Math.max(a, b), pOut);
      if (runs.wall.length) bad.push(`d${nd} ${s < 0 ? 'before' : 'after'}: the parapet wall open ${JSON.stringify(runs.wall.map((r) => r.map((v) => +v.toFixed(2))))}`);
      const wide = runs.merlons.filter((r) => width(r) > 0.8);
      if (wide.length) bad.push(`d${nd} ${s < 0 ? 'before' : 'after'}: no merlons over ${wide.map((r) => width(r).toFixed(2)).join(', ')} m`);
    }
  }
  assert.equal(nd, 6, 'six D towers');
  assert.deepEqual(bad, []);
});

test('m21 curtains: the parapet whole and crenellated along every curtain to its ends, no hole in any wall walk from above', () => {
  const { scene } = castle();
  const occ = scene.getObjectByName('m21art:occupation');
  occ.visible = false;
  let T;
  try { T = triangles(scene); } finally { occ.visible = true; }
  const bad = [];
  for (const s of m21.structures.filter((q) => q.type === 'castle_wall' && /crenellated/.test(q.variant || ''))) {
    for (let k = 0; k + 1 < s.points.length; k++) {
      const a = s.points[k], b = s.points[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      let n = [t[1], -t[0]];
      if (((a[0] + b[0]) / 2 - 88) * n[0] + ((a[1] + b[1]) / 2 - 72) * n[1] < 0) n = [-n[0], -n[1]];
      const F = { at: (u, w) => [a[0] + t[0] * u + n[0] * w, a[1] + t[1] * u + n[1] * w], n };
      const runs = parapetRuns(T, F, 0.5, L - 0.5, s.parapetOut ?? 0);
      for (const r of runs.wall) bad.push(`${s.id} seg ${k}: the parapet wall open u ${r[0].toFixed(2)}-${r[1].toFixed(2)}`);
      for (const r of runs.merlons) if (r[1] - r[0] + 0.05 > 0.9) bad.push(`${s.id} seg ${k}: no merlons u ${r[0].toFixed(2)}-${r[1].toFixed(2)}`);
    }
  }
  // the walks from above: over every walkway strip at the wall walk's height, rays straight down every 0.25 m; a first
  // hit under 6 m (the ground, the moat: nothing in this bare world) is a hole in the wall's top
  const ray = new THREE.Ray();
  let holes = 0, rays = 0;
  for (const s of m21.structures) for (const wk of s.walkways || []) {
    if (wk.y < 6.5 || wk.y > 7.5) continue;
    for (let k = 0; k + 1 < wk.points.length; k++) {
      const a = wk.points[k], b = wk.points[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      for (let u = 0.1; u < L; u += 0.25) for (let w = -wk.width / 2 + 0.1; w < wk.width / 2 - 0.05; w += 0.25) {
        ray.origin.set(a[0] + t[0] * u - t[1] * w, 30, a[1] + t[1] * u + t[0] * w); ray.direction.set(0, -1, 0);
        const h = T.bvh.raycast(ray, THREE.DoubleSide, 0, 40);
        rays++;
        if (!h.length || Math.min(...h.map((q) => q.distance)) > 24) { holes++; if (holes <= 5) bad.push(`${s.id}: a hole in the walk at (${ray.origin.x.toFixed(1)}, ${ray.origin.z.toFixed(1)})`); }
      }
    }
  }
  assert.ok(rays > 20000, `${rays} rays over the walks`);
  assert.deepEqual(bad, [], `${holes} holes`);
});

/**
 * Beside each D tower (both sides), walking away from it along the parapet line at the merlons' height (8.6) and their
 * copings' (9.0), 1 cm steps: the opening between the tower and the first merlon (0 when a merlon meets the tower) and
 * that merlon's width when it meets the tower. @returns {{id, level, open, merlon}[]}
 */
function towerSlots(T) {
  const ray = new THREE.Ray(), out = [];
  let nd = 0;
  for (const t of towerPlan(m21)) {
    if (t.kind !== 'd') continue;
    nd++;
    const [ox, oz] = t.F.at(0, 0), wall = m21.structures.find((q) => q.type === 'castle_wall' && (q.points || []).some((p) => Math.hypot(p[0] - ox, p[1] - oz) < 1e-6));
    const pOut = wall?.parapetOut ?? 0;
    for (const s of [-1, 1]) for (const [y, level] of [[8.6, 'merlon'], [9.0, 'coping']]) {
      const seq = [];
      for (let k = 0; k <= 300; k++) {
        const [x, z] = t.F.at(t.u + s * (t.r - 0.2 + k * 0.01), 1.6 + pOut);
        ray.origin.set(x, y, z); ray.direction.set(t.F.n[0], 0, t.F.n[1]);
        seq.push(T.bvh.raycast(ray, THREE.DoubleSide, 0, 1.8).length > 0);
      }
      // (sample 20 is the tower's face, du = r: closed up to it; a merlon meeting the tower keeps it closed past it)
      let i = 0; while (i < seq.length && seq[i]) i++;
      let j = i; while (j < seq.length && !seq[j]) j++;
      const meets = i > 22;
      out.push({ id: `d${nd} ${s < 0 ? 'before' : 'after'}`, level, open: meets ? 0 : (j - i) * 0.01, merlon: meets ? (i - 20) * 0.01 : 0 });
    }
  }
  return out;
}

test('m21 D towers: no slot narrower than a crenel between a tower and its curtain\'s first merlon, no merlon sliver', () => {
  const { scene } = castle();
  const occ = scene.getObjectByName('m21art:occupation');
  occ.visible = false;
  let T;
  try { T = triangles(scene); } finally { occ.visible = true; }
  // (beside a tower either a merlon runs into it, standing >= 0.25 m clear of it, or an opening of a crenel's worth,
  // >= 0.4 m)
  const fault = (q) => (q.merlon === 0 ? q.open < 0.4 : q.merlon < 0.25);
  const slots = towerSlots(T);
  assert.equal(slots.length, 24, 'six towers, two sides, two levels');
  assert.deepEqual(slots.filter(fault).map((q) => `${q.id} ${q.level}: open ${q.open.toFixed(2)}, merlon ${q.merlon.toFixed(2)}`), []);
  // the control: the castle built without the merlon rules has the review's slots by d1 and d4 and the sliver by d6
  const saved = { ...MERLON_RULES };
  Object.assign(MERLON_RULES, { reach: 0, minPiece: 0 });
  let T0;
  try {
    const scene0 = new THREE.Scene(), structures = new Map();
    for (const s of m21.structures) { const g = new THREE.Group(); scene0.add(g); structures.set(s.id, { object3d: g }); }
    buildM21Art({ scene: scene0, structures, mission: m21, groundY: () => 0, interactables: [], onBelTick() {}, setpieces: new Map() });
    scene0.getObjectByName('m21art:occupation').visible = false;
    T0 = triangles(scene0);
  } finally { Object.assign(MERLON_RULES, saved); }
  const bad0 = towerSlots(T0).filter(fault).map((q) => q.id);
  for (const id of ['d1 before', 'd4 before', 'd6 before']) assert.ok(bad0.includes(id), `without the rules ${id} is caught (${bad0.join(', ')})`);
});

// ---------------------------------------------------------------- the curtains' parapets end to end
/**
 * Every see-through opening in a crenellated curtain's parapet (user 2026-12-09 "Fix the gap in between towers missing
 * merlons / wall"; the review's ends probe): along each segment, 1 cm steps, horizontal rays from 10 m outside to the
 * walk's middle (w 0.3) at the parapet wall's height (7.3, 7.7), the merlons' (8.4, 8.6, 8.8) and their copings' (9.0);
 * a curtain's free ends scanned 1.5 m on past them (the water gate, the bastion, the gatehouses), its joints to the
 * segment's own ends. Faults: any opening in the wall; at the merlons and copings an opening narrower than a crenel
 * (0.4 m) — one cut by the scan's own end is not measured. @returns {string[]}
 */
function curtainGaps(T) {
  const ray = new THREE.Ray(), out = [];
  for (const s of m21.structures.filter((q) => q.type === 'castle_wall' && /crenellated/.test(q.variant || ''))) {
    const pOut = s.parapetOut ?? 0, half = (s.width ?? 5) / 2, last = s.points.length - 2;
    for (let k = 0; k <= last; k++) {
      const F = segFrame(s.points[k], s.points[k + 1], CASTLE_INSIDE), u0 = k === 0 ? -1.5 : 0, u1 = k === last ? F.L + 1.5 : F.L;
      for (const [band, ys] of [['wall', [7.3, 7.7]], ['merlon', [8.4, 8.6, 8.8]], ['coping', [9.0]]]) {
        const runs = [];
        let run = null;
        const n = Math.round((u1 - u0) / 0.01);
        for (let i = 0; i <= n; i++) {
          const u = u0 + i * 0.01, [xo, zo] = F.at(u, half + 10 + pOut), [xi, zi] = F.at(u, 0.3), L = Math.hypot(xi - xo, zi - zo);
          const open = ys.some((y) => { ray.origin.set(xo, y, zo); ray.direction.set((xi - xo) / L, 0, (zi - zo) / L); return !T.bvh.raycastFirst(ray, THREE.DoubleSide, 0, L); });
          if (open) run = run ? [run[0], i] : [i, i]; else if (run) { runs.push(run); run = null; }
        }
        if (run) runs.push(run);
        for (const [a, b] of runs) {
          const wd = (b - a + 1) * 0.01, ua = u0 + a * 0.01, ub = u0 + b * 0.01, [x, z] = F.at((ua + ub) / 2, half);
          const where = `${s.id} seg ${k} u ${ua.toFixed(2)}..${ub.toFixed(2)} (${x.toFixed(1)}, ${z.toFixed(1)})`;
          if (band === 'wall') out.push(`the parapet wall open ${wd.toFixed(2)} m: ${where}`);
          else if (wd < 0.4 && a > 0 && b < n) out.push(`a ${wd.toFixed(2)} m slot at the ${band}s: ${where}`);
        }
      }
    }
  }
  return out;
}

test('m21 curtains: no gap in any curtain\'s parapet but crenels of 0.4 m and more (the water gate, the SW bastion, the corner bartizan, the (134, 46) bend)', () => {
  const T = (() => { const { scene } = castle(), occ = scene.getObjectByName('m21art:occupation'); occ.visible = false; try { return triangles(scene); } finally { occ.visible = true; } })();
  assert.deepEqual(curtainGaps(T), []);
  // the control: master's gaps, the castle built without the closers
  const T0 = (() => { const { scene } = control(), occ = scene.getObjectByName('m21art:occupation'); occ.visible = false; try { return triangles(scene); } finally { occ.visible = true; } })();
  const bad0 = curtainGaps(T0), near = (re, x, z) => bad0.some((q) => { const m = /\((-?[\d.]+), (-?[\d.]+)\)$/.exec(q); return re.test(q) && m && Math.hypot(+m[1] - x, +m[2] - z) < 1.6; });
  assert.ok(bad0.some((q) => /^the parapet wall open (2\.\d\d|1\.\d\d) m: cw_e(1|2)/.test(q)) && near(/wall open/, 141.5, 82.3), `the water gate's span caught (${bad0.join('; ')})`);
  assert.ok(near(/wall open/, 31.2, 92.8) && near(/slot at the merlons: cw_sw/, 31.2, 92.8), 'the SW bastion\'s slot caught');
  assert.ok(near(/slot at the merlons: cw_e2 seg 0/, 141.5, 50.2), 'the corner bartizan\'s slot caught');
  assert.ok(near(/slot at the merlons: cw_e2 seg 1/, 136.6, 44.8) && near(/slot at the merlons: cw_e2 seg 2/, 134.9, 43.4), 'the (134, 46) bend\'s slots caught');
});

test('m21 curtains: gameplay measures the water gate\'s parapet with cw_e1 (laid as built); the other closers are drawn only', () => {
  const { structures } = castle(), { structures: s0 } = control();
  const game = (st, id) => { const by = new Map(); st.get(id).object3d.traverse((m) => { if (m.isMesh) by.set(m.name, Array.from(gameplayGeometry(m.geometry).attributes.position.array)); }); return by; };
  for (const id of ['cw_sw', 'cw_s', 'cw_e2', 'water_gate']) {
    const a = game(structures, id), b = game(s0, id);
    assert.deepEqual([...a.keys()].sort(), [...b.keys()].sort(), `${id}: the same meshes`);
    for (const [k, v] of a) assert.ok(v.length === b.get(k).length && v.every((q, i) => q === b.get(k)[i]), `${id} ${k}: measured as without the closers`);
  }
  // cw_e1: its build, then the gate's parapet over the gate (x 136.45..141.9, z 80.9..83.95: the corbel astride its face)
  const a = game(structures, 'cw_e1'), b = game(s0, 'cw_e1');
  let added = 0;
  for (const [k, v] of a) {
    const v0 = b.get(k) || [];
    assert.ok(v0.every((q, i) => q === v[i]), `cw_e1 ${k}: its build measured as before`);
    for (let i = v0.length; i < v.length; i += 3) {
      assert.ok(v[i] > 136.4 && v[i] < 141.9 && v[i + 2] > 80.89 && v[i + 2] < 83.95 && v[i + 1] > 5.5 && v[i + 1] < 9.1, `cw_e1 ${k}: an added vertex off the gate (${v.slice(i, i + 3).map((q) => q.toFixed(2))})`);
      added++;
    }
  }
  assert.ok(added > 200, `the gate's parapet measured (${added} vertices)`);
  // what gameplay measures there: the parapet wall on the gate's outer face, the merlon over it, the bailey face's kerb
  const tris = (st) => { const g = new THREE.Group(); st.get('cw_e1').object3d.traverse((m) => { if (m.isMesh) { const q = new THREE.Mesh(gameplayGeometry(m.geometry), m.material); q.applyMatrix4(m.matrixWorld); g.add(q); } }); return triangles(g); };
  const G1 = tris(structures), G0 = tris(s0), ray = new THREE.Ray();
  const hit = (T, o, d) => { ray.origin.set(...o); ray.direction.set(...d); return !!T.bvh.raycastFirst(ray, THREE.DoubleSide, 0, 4); };
  for (const [o, what] of [[[139.5, 7.5, 82.25], 'the parapet wall'], [[139.5, 8.6, 81.8], 'a merlon'], [[139.5, 7.06, 82.25], 'the kerb (W)']]) {
    const d = /W/.test(what) ? [-1, 0, 0] : [1, 0, 0];
    assert.ok(hit(G1, o, d) && !hit(G0, o, d), `${what} over the gate: measured (and not without the closers)`);
  }
});
