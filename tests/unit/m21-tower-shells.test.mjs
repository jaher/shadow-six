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
 * Run with the unit suite: node tests/unit/run.mjs m21-tower-shells
 */
import * as THREE from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { test, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { Geo, buildTwinGatehouse, buildRoundTower, buildCurtain, setCastleFaces } from '../../src/art/castle-kit.js';
import { faced } from '../../src/art/castle-faces.js';
import { dTower, buildKeep, towerPlan } from '../../src/art/m21-castle.js';
import { buildM21Art } from '../../src/missions/scripts/m21-art.js';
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
const CASTLE = { built: null };
const castle = () => (CASTLE.built ||= buildCastle());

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
