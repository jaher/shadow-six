/**
 * Step 3p pavement: road network normalization (schema fields + legacy terrain roads), spline sampling, the spatial
 * index (surface / zone / raise queries), grid painting, the terrain painter, and the pavement mesh builder.
 */
import { test, assert } from './lib.mjs';
import { normalizeRoadNetwork, sampleCenterline, RoadIndex, SURFACES, THEATER_ROAD, paintRoadGrid, pretrampleRoads, terrainPainter, validateRoads } from '../../src/world/roads.js';
import { buildPavement } from '../../src/art/pavement/index.js';
import { NavGrid, T, terrainCode } from '../../src/world/grid.js';
import { normalizeMission } from '../../src/missions/schema.js';

const street = { surface: 'setts', points: [[0, 20], [30, 20], [40, 30]], width: 7, sidewalk: true, kerb: { paint: 'blackout' }, rails: { tracks: 2 }, markings: 'dashed', craters: [[15, 20, 2]] };
const MISSION = { id: 't3p', theater: 'temperate', size: [80, 60],
  terrain: [{ type: 'path', terrain: 'road', points: [[0, 5], [60, 5]], width: 4 }],
  roads: [street, { surface: 'mud', points: [[0, 50], [70, 50]], width: 3 }],
  pavements: [{ surface: 'quay', x: 50, z: 10, w: 20, d: 10, raise: 0.4, quay: { edges: [0] } }, { surface: 'concrete', x: 0, z: 30, w: 20, d: 12 }],
  furniture: [{ type: 'lamp', variant: 'paris_single', x: 10, z: 25 }] };

test('3p network: legacy road + roads + pavements + furniture normalize', () => {
  const net = normalizeRoadNetwork(MISSION);
  assert.equal(net.roads.length, 3);
  assert.equal(net.roads[0].legacy, true);
  assert.equal(net.roads[0].surface, THEATER_ROAD.temperate);
  assert.equal(net.roads[1].kerb.h, 0.14);
  assert.equal(net.roads[1].sidewalk.surface, 'flags');
  assert.equal(net.roads[1].rails.gauge, 1.435);
  assert.equal(net.areas[0].quay.bollards, 12);
  assert.equal(net.furniture[0].id, 'furn0');
  assert.equal(normalizeRoadNetwork({ theater: 'snow', terrain: MISSION.terrain }).roads[0].surface, 'snow_packed');
  assert.ok(validateRoads({ roads: [{ surface: 'marble', points: [[0, 0]] }] }).length === 2);
  const n = normalizeMission(MISSION);
  assert.equal(n.roads.length, 2); assert.equal(n.pavements.length, 2); assert.equal(n.furniture.length, 1);
  assert.deepEqual(normalizeMission({ id: 'x', size: [10, 10] }).roads, []);
});

test('3p spline: centripetal Catmull-Rom passes through the control points with unit tangents', () => {
  const s = sampleCenterline([[0, 0], [10, 0], [20, 10]], 0.5);
  assert.deepEqual([s[0].x, s[0].z], [0, 0]);
  assert.ok(s.some((p) => Math.hypot(p.x - 10, p.z) < 1e-6));
  const e = s[s.length - 1];
  assert.ok(Math.abs(e.x - 20) < 1e-9 && Math.abs(e.z - 10) < 1e-9);
  for (const p of s) assert.ok(Math.abs(Math.hypot(p.tx, p.tz) - 1) < 1e-6);
  for (let k = 1; k < s.length; k++) assert.ok(s[k].s > s[k - 1].s && s[k].s - s[k - 1].s < 0.6);
});

test('3p index: carriageway / kerb / sidewalk / area zones and raise', () => {
  const I = new RoadIndex(normalizeRoadNetwork(MISSION), 80, 60);
  const p = sampleCenterline(street.points, 0.5).find((q) => q.s >= 10), off = (t) => [p.x - p.tz * t, p.z + p.tx * t];
  const c = I.at(...off(0.2));
  assert.equal(c.zone, 'road'); assert.equal(c.surface, 'setts'); assert.equal(c.raise, 0);
  assert.ok(Math.abs(c.t - 0.2) < 0.05 && Math.abs(c.s - p.s) < 0.2, JSON.stringify(c));
  const k = I.at(...off(-3.62));
  assert.ok(k && k.zone === 'kerb' && k.raise === 0.14, JSON.stringify(k));
  assert.equal(I.at(...off(4.8))?.zone, 'sidewalk');
  assert.equal(I.at(...off(6.5)), null);
  assert.equal(I.at(55, 15).surface, 'quay'); assert.equal(I.raiseAt(55, 15), 0.4);
  assert.equal(I.at(30, 5).surface, 'dirt');
  assert.equal(I.at(70, 40), null);
  assert.equal(I.trailInfo(10, 20.2).hard, true);
  assert.ok(I.trailInfo(10, 20.2).visible < 0.05 && I.trailInfo(30, 50).visible > 0.8);
});

test('3p grid + terrain: roads paint the nav grid, soft roads pre-trample, painter re-weights the splat', () => {
  const grid = new NavGrid(80, 60);
  const net = normalizeRoadNetwork(MISSION);
  paintRoadGrid(grid, net, terrainCode);
  assert.equal(grid.terrainAt?.(10, 20) ?? grid.terrain[grid.index?.(10, 20) ?? (Math.floor(20 / grid.cell) * grid.cols + Math.floor(10 / grid.cell))], T.ROAD);
  assert.equal(grid.terrain[Math.floor(50 / grid.cell) * grid.cols + Math.floor(30 / grid.cell)], T.MUD);
  const tr = pretrampleRoads(net);
  assert.equal(tr.length, 2); // legacy dirt + mud (setts is hard)
  assert.ok(tr.every((j) => j.lines.length >= 4 && j.points.length > 2), 'soft roads pre-trample wheel-lane lines'); // (road model: world/roads.js)
  const paint = terrainPainter(new RoadIndex(net, 80, 60), 'temperate', ['grass', 'grassdry', 'dirt', 'mud', 'gravel', 'road', 'leaves', 'wetsand']);
  const w = new Float32Array(8); w[0] = 1;
  paint(30, 50, w);
  const sum = w.reduce((a, b) => a + b, 0);
  assert.ok(w[3] === Math.max(...w) && w[0] / sum < 0.25, `mud road weights ${[...w]}`);
});

test('3p mesh builder: ribbons, kerbs, sidewalks, rails, quay, details (node, flat materials)', () => {
  const p = buildPavement(normalizeRoadNetwork(MISSION), { heightAt: (x) => Math.sin(x * 0.1) * 0.2, theater: 'temperate' });
  const s = p.stats;
  assert.equal(s.roads, 1); assert.equal(s.areas, 2);
  assert.ok(s.meshes >= 10 && s.tris > 1000 && s.tris < 200000, JSON.stringify(s));
  assert.ok(s.kerbM > 60 && s.drains >= 2 && s.bollards >= 1 && s.rails > 150, JSON.stringify(s));
  let attrs = 0;
  p.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aPave) { attrs++; assert.ok(o.geometry.attributes.aPvDir && o.geometry.attributes.aPvMisc); } });
  assert.ok(attrs >= 3);
  p.dispose();
  assert.ok(Object.keys(SURFACES).length >= 15);
});

// ------------------------------------------------------------------------------------------ street furniture
import { expandFurniture, FURNITURE_BLOCK } from '../../src/world/roads.js';
import { lampParts, LAMP_VARIANTS, LAMP_LIGHT } from '../../src/art/furniture/lamps.js';
import { buildFurniture } from '../../src/art/furniture/index.js';
import { buildProp } from '../../src/art/props.js';
import { wireGeometry, fenceParts, propParts } from '../../src/art/furniture/street-props.js';
import { createStreetLights, LIGHTS_PER_PRESET } from '../../src/render/street-lights.js';
import gallery from '../../src/missions/dev/pavement-gallery.js';
import m01 from '../../src/missions/m01_baptism_of_fire.js';
import m02 from '../../src/missions/m02_a_quiet_blow_up.js';
import m03 from '../../src/missions/m03_reverse_engineering.js';

test('3p furniture: expansion — lamps along roads face the carriageway, telegraph lines, fences', () => {
  const net = normalizeRoadNetwork({ roads: [{ surface: 'setts', points: [[0, 0], [40, 0]], width: 8, kerb: true, lamps: { spacing: 10, side: 'both' } }],
    furniture: [{ type: 'telegraph', points: [[0, 20], [90, 20]], spacing: 30 }, { type: 'fence', points: [[0, 30], [10, 30]] }, { type: 'floodlight', x: 5, z: 5 }] });
  const F = expandFurniture(net);
  const lamps = F.items.filter((i) => i.kind === 'lamp');
  assert.equal(lamps.length, 9);   // 4 × 2 sides + the floodlight
  for (const l of lamps.filter((q) => q.variant === 'paris_single')) {
    const az = Math.sin(l.rot);    // z of local +X (the arm) in world xz; the road centre line is z = 0
    assert.ok(az * (0 - l.z) > 0.99 * Math.abs(l.z) / Math.abs(l.z), `arm towards the road ${l.z} ${l.rot}`);
    assert.ok(Math.abs(Math.abs(l.z) - (4 + 0.25 + 0.45)) < 1e-6);
  }
  assert.equal(F.lines.length, 1); assert.equal(F.lines[0].poles.length, 4);
  assert.ok(F.items.some((i) => i.kind === 'fence' && i.points.length === 2));
  assert.equal(F.items.find((i) => i.variant === 'floodlight').kind, 'lamp');
  assert.ok(FURNITURE_BLOCK.lamp > 0 && FURNITURE_BLOCK.bench === 0);
});

test('3p furniture: every lamp variant builds with a light point and a sane polycount', () => {
  for (const v of LAMP_VARIANTS) {
    const { parts, light } = lampParts(v, { hooded: true });
    let tris = 0;
    for (const list of Object.values(parts)) for (const g of list) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    assert.ok(tris > 40 && tris < 4000, `${v} tris ${tris}`);
    assert.ok(light.y > 2 && light.y < 8, `${v} light y ${light.y}`);
    assert.ok(parts.glass.length > 0 && LAMP_LIGHT[v], v);
  }
  assert.ok(LAMP_VARIANTS.length >= 9);
  for (const t of ['bench', 'morris_column', 'crossing', 'bollard', 'milestone']) assert.ok(Object.values(propParts(t)).some((l) => l.length), t);
  for (const v of ['picket', 'railing', 'rail', 'wire']) assert.ok(Object.values(fenceParts([[0, 0], [5, 0]], v)).some((l) => l.length), v);
});

test('3p furniture: sagging wires carry a sway weight that is 0 at the fixings and peaks mid-span', () => {
  const g = wireGeometry([{ a: [0, 6, 0], b: [30, 6, 0] }], { seg: 10 });
  const P = g.attributes.position, S = g.attributes.aSway;
  let minY = 9;
  for (let i = 0; i < P.count; i++) minY = Math.min(minY, P.getY(i));
  assert.ok(minY < 5.9 && minY > 4.5, `sag ${6 - minY}`);
  assert.ok(S.getX(0) < 1e-6 && Math.max(...S.array) > 0.9);
});

test('3p furniture: builder instancing, emitters, BEL telegraph wires, street lights day / night (node)', () => {
  const F = expandFurniture(normalizeRoadNetwork(gallery));
  const B = buildFurniture(F, { groundAt: () => 0 });
  assert.ok(B.stats.lamps >= 20 && B.stats.instanced > 20 && B.stats.poles >= 3 && B.stats.wireSpans >= 12, JSON.stringify(B.stats));
  assert.ok(B.emitters.length >= B.stats.lamps && B.emitters.every((e) => e.y > 2));
  assert.ok(B.emitters.some((e) => e.hooded && e.intensity < 3) && B.emitters.some((e) => !e.lit));
  const day = createStreetLights(null, B.emitters, { night: false, preset: 'high' });
  assert.equal(day.stats.lights, 0); assert.equal(day.stats.lit, 0);
  const night = createStreetLights(null, B.emitters, { night: true, preset: 'high' });
  assert.equal(night.lights.length, LIGHTS_PER_PRESET.high);
  const cam = { position: { x: 35, y: 30, z: 80, clone() { return this; } }, getWorldDirection: (v) => v.set(0, -0.7, -0.7).normalize() };
  night.frame(0.1, cam);
  assert.equal(night.stats.assigned, LIGHTS_PER_PRESET.high);
  night.dispose(); B.dispose();
  // M1 relay-road telegraph poles (wireTo) get wires and are turned across their line
  const poles = m01.structures.filter((s) => s.type === 'telegraph_pole').map((def) => ({ def, object3d: buildProp('telegraph_pole', def, { theater: 'temperate' }).object3d }));
  const M = buildFurniture(expandFurniture(normalizeRoadNetwork(m01)), { poles });
  assert.equal(M.stats.wireSpans, 16);
  assert.ok(poles.every((p) => p.object3d.rotation.y !== 0));
});

test('3p BEL networks: M1-M3 author roads / pavements / furniture without touching gameplay blocking', () => {
  for (const m of [m01, m02, m03]) {
    const net = normalizeRoadNetwork(m), F = expandFurniture(net);
    assert.ok(net.roads.length >= 2 && F.items.length >= 5, m.id);
    assert.ok(F.items.every((i) => i.block === false), `${m.id}: furniture is visual only`);
    assert.ok(net.roads.every((r) => !r.legacy), `${m.id}: every road has a surface`);
  }
  assert.equal(normalizeRoadNetwork(m03).areas.length, 2);
});

// ---------------------------------------------------------------- quay copings at a corner (zfight: e06's berth quay)
import { extrudeProfile, copingProfile, polygonEdgePath, polygonMitre, ribbonGeometries } from '../../src/art/pavement/road-mesh.js';
import { triOverlap } from '../../src/art/coplanar-split.js';
import * as THREE from 'three';

test('3p quay copings: two quay edges meeting at a corner are mitred on its bisector — their top faces never lie over each other', () => {
  // e06's berth quay: a convex corner (160, 56) and reflex ones (160, 66), (176, 56) between kerbed quay edges
  const P = [[16, 66], [160, 66], [160, 56], [176, 56], [176, 32], [180, 32], [180, 74], [16, 74]];
  const Q = new Set([0, 1, 2, 3]), N = P.length;
  const tops = (i, mitred) => {
    const { line, side } = polygonEdgePath(P, i);
    const [g] = extrudeProfile(line, copingProfile(0.1), { side, y: () => 0, uvScale: 1, ...(mitred ? { mitre: polygonMitre(P, i, (j) => Q.has(((j % N) + N) % N)) } : {}) });
    const pos = g.getAttribute('position'), idx = g.index, out = [];
    for (let t = 0; t < idx.count; t += 3) {
      const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(t + k)));
      const n = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0]));
      if (n.lengthSq() > 1e-12 && Math.abs(n.normalize().y) > 0.999 && Math.abs(v[0].y - 0.17) < 1e-6) out.push(v);
    }
    return out;
  };
  const overlap = (A, B) => { let s = 0; for (const a of A) for (const b of B) s += triOverlap(a, b, new THREE.Vector3(0, 1, 0)); return s; };
  for (const [i, j] of [[0, 1], [1, 2], [2, 3]]) {
    if (i === 1) assert.ok(overlap(tops(i, false), tops(j, false)) > 0.05, `edges ${i}/${j} unmitred: the copings' tops overlap at the convex corner (the fight)`);
    assert.ok(overlap(tops(i, true), tops(j, true)) < 1e-6, `edges ${i}/${j} mitred: no overlap (${overlap(tops(i, true), tops(j, true))})`);
  }
  assert.equal(polygonMitre(P, 3, (j) => Q.has(((j % N) + N) % N))[1], 0, 'an edge without a quay neighbour is not mitred at that end');
  assert.equal(polygonMitre(P, 0, (j) => Q.has(((j % N) + N) % N))[0], 0);
});

// ------------------------------------------------------------------------------------------ depth precedence (z-fighting)
import { layerDepths, layerPlan, overlapPairs, DEPTH_STEP, UNIT_HEIGHT } from '../../src/art/pavement/precedence.js';
import { kerbProfile } from '../../src/art/pavement/road-mesh.js';
import { depthModel, collectSurfaces, gatherTriangles, buildBVH, coplanarScan, coplanarFindings } from '../../tools/art/zfight-core.mjs';

/** zfight-core's coplanar pairs (kinds a / b) among a group's meshes at the game camera (zoom 1 and 2). */
function coplanarPairs(root) {
  const M = depthModel({ near: 1, far: 700, depthFormat: 'd24', zMax: 300, zooms: [0.5, 1, 2], yaws: [15, 0, 45, 90, 135, 180, 225, 270, 315] });
  const T = gatherTriangles(collectSurfaces(root, { classify: () => 'surface' })), B = buildBVH(T);
  return coplanarFindings(T, coplanarScan(T, B, M, { minPx: 0.05 }), M, null).filter((f) => f.px >= 1);
}

test('3p precedence: a road over the area it crosses, a later road (area) over an earlier one; disjoint ones stay at 0', () => {
  const sq = (x0, z0, w) => ({ points: [[x0, z0], [x0 + w, z0], [x0 + w, z0 + w], [x0, z0 + w]] });
  const road = (pts, w) => ({ line: sampleCenterline(pts, 0.5, false), t0: -w / 2, t1: w / 2 });
  // a dock area, a road through it, a second road crossing the first outside the area, and an area far away
  const d = layerDepths([sq(0, 0, 20), sq(60, 60, 5), road([[-5, 10], [40, 10]], 6), road([[30, -10], [30, 30]], 6)]);
  assert.deepEqual([...d], [2, 0, 1, 0], 'dock under road 1 under road 2; the far area untouched');
  assert.deepEqual([...layerDepths([sq(0, 0, 5), sq(10, 0, 5), road([[0, 20], [30, 20]], 4)])], [0, 0, 0], 'negative control: nothing overlaps');
  assert.ok(DEPTH_STEP * 699 / 2 ** 24 > 0.001 && DEPTH_STEP * 699 / 2 ** 24 < 0.002, 'one step ≈ 1–2 mm of depth (4× the ground\'s depth noise at zoom 1)');
  // three roads through one junction and a square under all of them: three levels for the roads, the square under them
  const j = layerDepths([sq(-20, -20, 40), road([[-30, 0], [30, 0]], 6), road([[0, -30], [0, 30]], 6), road([[-30, -30], [30, 30]], 6)]);
  assert.deepEqual([...j], [3, 2, 1, 0], 'the later road over the earlier ones, every road over the square');
});

test('3p precedence: a road through a paved dock no longer ties with it (zfight-core); the old shared offset did (negative control)', () => {
  const net = normalizeRoadNetwork({ size: [60, 40], roads: [{ id: 'quay_rail', surface: 'setts', points: [[0, 20], [50, 20]], width: 6 }],
    pavements: [{ id: 'dock', surface: 'belgian', points: [[5, 10], [40, 10], [40, 30], [5, 30]], edge: 'hard' }] });
  const p = buildPavement(net, { heightAt: () => 0, theater: 'temperate' });
  const byName = (n) => p.materials.filter((m) => m.name === n);
  assert.equal(byName('pavement:belgian')[0].polygonOffsetUnits, -2 + DEPTH_STEP, 'the dock under the road: one step farther');
  assert.equal(byName('pavement:setts')[0].polygonOffsetUnits, -2, 'the road on top keeps its depth exactly');
  assert.equal(p.stats.layered, 1);
  const fights = coplanarPairs(p.group).filter((f) => /belgian|setts/.test(f.a.mat) && /belgian|setts/.test(f.b.mat));
  assert.equal(fights.length, 0, JSON.stringify(fights.map((f) => [f.kind, f.a.mat, f.b.mat, f.px])));
  for (const m of byName('pavement:belgian')) m.polygonOffsetUnits = -2; // the old shared offset
  const old = coplanarPairs(p.group).filter((f) => /belgian|setts/.test(f.a.mat) && /belgian|setts/.test(f.b.mat));
  assert.ok(old.length >= 1 && old[0].px > 1000, `the tie is found again: ${JSON.stringify(old.map((f) => [f.kind, f.px]))}`);
  p.dispose();
});

test('3p kerbed area: the corner kerbs end on the bisector (no doubled kerb top); laid unmitred they overlap (negative control)', () => {
  const P = [[0, 0], [12, 0], [12, 8], [0, 8]];
  const net = normalizeRoadNetwork({ size: [20, 20], pavements: [{ surface: 'flags', points: P, kerb: true, raise: 0.1 }] });
  const p = buildPavement(net, { heightAt: () => 0, theater: 'temperate' });
  // (the kerb is drawn double-sided in the game: its mirrored profile's top faces wind downwards)
  p.group.traverse((o) => { if (o.isMesh && /kerb/.test(o.material.name)) o.material.side = THREE.DoubleSide; });
  const kerbs = coplanarPairs(p.group).filter((f) => /kerb/.test(f.a.mat) && /kerb/.test(f.b.mat));
  assert.equal(kerbs.length, 0, JSON.stringify(kerbs.map((f) => [f.kind, f.point, f.px])));
  p.dispose();
  // the same two edges extruded without the mitre: their tops overlap at the corner
  const s = new THREE.Scene(), mat = new THREE.MeshStandardMaterial({ name: 'kerb', side: THREE.DoubleSide });
  for (const i of [0, 1]) {
    const { line, side } = polygonEdgePath(P, i);
    const [g] = extrudeProfile(line, kerbProfile(0.14, 0.3).map(([u, v]) => [-u, v]), { side, y: () => 0.035, uvScale: 2.24 });
    const m = new THREE.Mesh(g, mat); m.name = `edge${i}`; s.add(m);
  }
  assert.ok(coplanarPairs(s).length >= 1, 'unmitred corner kerbs overlap');
  // polygonMitre is only ever applied as a shortening (a reflex corner keeps its gap)
  const [k0, k1] = polygonMitre(P, 0);
  assert.ok(Number.isFinite(k0) && Number.isFinite(k1));
});

test('3p ribbon round a bend tighter than its half-width: no fold (one layer, zfight-core finds no doubled road); naive offsets fold (control)', () => {
  const line = sampleCenterline([[0, 0], [10, 0], [11.2, 1.2], [11.2, 12]], 0.5);
  const hw = 1.6;
  // control: the plain offset rows step backwards on the inside of the bend
  const back = line.slice(1).some((p, i) => { const q = line[i], t = hw; return ((p.x - p.tz * t) - (q.x - q.tz * t)) * p.tx + ((p.z + p.tx * t) - (q.z + q.tx * t)) * p.tz < 0; })
    || line.slice(1).some((p, i) => { const q = line[i], t = -hw; return ((p.x - p.tz * t) - (q.x - q.tz * t)) * p.tx + ((p.z + p.tx * t) - (q.z + q.tx * t)) * p.tz < 0; });
  assert.ok(back, 'the bend folds a plain offset row');
  const net = normalizeRoadNetwork({ size: [30, 30], roads: [{ id: 'bend', surface: 'setts', points: [[0, 0], [10, 0], [11.2, 1.2], [11.2, 12]], width: 2 * hw, kerb: true }] });
  const p = buildPavement(net, { heightAt: () => 0, theater: 'temperate' });
  p.group.traverse((o) => { if (o.isMesh && /kerb/.test(o.material.name)) o.material.side = THREE.DoubleSide; });
  const own = coplanarPairs(p.group).filter((f) => f.a.mat === f.b.mat && /setts|kerb/.test(f.a.mat));
  assert.equal(own.length, 0, JSON.stringify(own.map((f) => [f.kind, f.a.mat, f.point, f.px])));
  p.dispose();
});

test('3p quay copings: no two coping stones in one plane at a harbour corner (E05 harbour, E06 mole against the quay)', () => {
  const quay = (pavements) => {
    const p = buildPavement(normalizeRoadNetwork({ size: [200, 200], pavements }), { heightAt: () => 0, theater: 'coast' });
    p.group.traverse((o) => { if (o.isMesh && /kerb/.test(o.material.name)) o.material.side = THREE.DoubleSide; });
    const f = coplanarPairs(p.group).filter((x) => /kerb|quay/.test(x.a.mat) && /kerb|quay/.test(x.b.mat));
    p.dispose();
    return f;
  };
  const e05 = [{ id: 'quay_harbour', surface: 'quay', edge: 'hard', points: [[76, 126.6], [108, 126.6], [108, 152], [103.4, 152], [103.4, 133], [82, 133], [82, 154], [76, 155.2]], quay: { edges: [1, 2, 3, 4, 5, 6], bollards: 9, rings: true } }];
  const e06 = [{ id: 'quay_south', surface: 'quay', points: [[16, 66], [160, 66], [160, 56], [176, 56], [176, 32], [180, 32], [180, 74], [16, 74]], quay: { edges: [0, 1, 2, 3], bollards: 10 } },
    { id: 'mole_east', surface: 'quay', points: [[97, 28], [180, 28], [180, 32], [97, 32]], quay: { edges: [0, 2], bollards: 6 } }];
  for (const [k, a] of [['e05', e05], ['e06', e06]]) { const f = quay(a); assert.equal(f.length, 0, `${k}: ${JSON.stringify(f.map((x) => [x.kind, x.a.mat, x.b.mat, x.point, x.px]))}`); }
});

test('3p precedence: a push never carries a surface past one it really lies above (crater floor, gutter, terrain); without the dips it did (control)', () => {
  // M15's layout in small: two district areas 28 mm under the roads, side by side (their seam ties), a kerbed road with
  // a 30 mm gutter over the first (its gutter sinks 2 mm UNDER the setts), a shelled road (24 mm craters: 4 mm over the
  // setts) across both and crossing it, and a plain road over the second
  const sq = (x0, z0, w, d) => ({ points: [[x0, z0], [x0 + w, z0], [x0 + w, z0 + d], [x0, z0 + d]], raise: -0.028, pad: true, dips: [0] });
  const road = (pts, w, dips) => ({ line: sampleCenterline(pts, 0.5, false), t0: -w / 2, t1: w / 2, raise: 0, dips });
  const shapes = [sq(0, 0, 30, 40), sq(30, 0, 30, 40), road([[15, -5], [15, 45]], 8, [0, 0.03]), road([[-5, 20], [65, 20]], 8, [0, 0.024]), road([[45, -5], [45, 45]], 6, [0])];
  /** Every plateau where one surface lies above another by g: the one above may be pushed past it by < g - 1 mm. */
  const violations = (sh, plan) => {
    const bad = [];
    for (const [a, b] of overlapPairs(sh)) for (const [u, v] of [[a, b], [b, a]]) for (const p of sh[u].dips) {
      const g = sh[u].raise - p - sh[v].raise, [x, y] = g > 0 ? [u, v] : [v, u];
      if (Math.abs(g) > 0.0005 && (plan.depth[x] - plan.depth[y]) * plan.step * UNIT_HEIGHT > Math.abs(g) - 0.001) bad.push([x, y, g]);
    }
    for (let i = 0; i < sh.length; i++) for (const p of sh[i].dips) { const c = 0.035 + sh[i].raise - p; if (c > 0.0005 && plan.depth[i] * plan.step * UNIT_HEIGHT > c - 0.001) bad.push([i, 'terrain', c]); }
    return bad;
  };
  const plan = layerPlan(shapes, { lift: 0.035 });
  assert.deepEqual(violations(shapes, plan), [], `levels ${[...plan.depth]} step ${plan.step}`);
  assert.equal(plan.ties + plan.conflicts, 0, 'every tie still broken: the seam and the junctions');
  assert.notEqual(plan.depth[0], plan.depth[1], 'the two districts at their seam');
  assert.notEqual(plan.depth[2], plan.depth[3], 'the gutter road and the shelled road at their junction');
  assert.notEqual(plan.depth[3], plan.depth[4]);
  assert.ok(plan.step >= 12 && plan.step < DEPTH_STEP, `a finer step where the gaps are small (${plan.step})`);
  // control: the same surfaces without their dips — the old plan pushes a district past the gutter it lies over
  const flat = shapes.map((x) => ({ ...x, dips: [0] }));
  const old = { depth: layerDepths(flat), step: DEPTH_STEP };
  assert.ok(violations(shapes, old).length > 0, 'without the dips a push undoes a real height difference');
  // maps without such gaps keep the full step and their levels
  const dock = [sq(0, 0, 20, 20), road([[-5, 10], [40, 10]], 6, [0])].map((x) => ({ ...x, raise: 0 }));
  const pd = layerPlan(dock, { lift: 0.035 });
  assert.equal(pd.step, DEPTH_STEP); assert.deepEqual([...pd.depth], [1, 0]);
});

// ------------------------------------------------------------------------------- clip.js: cut under the upper surface
import { applyCut } from '../../src/art/pavement/clip.js';
import { gatherTriangles as gatherT } from '../../tools/art/zfight-core.mjs';

/** Every pavement surface of a build, as the game draws it (zfight-core's triangles, the declared cuts applied). */
function drawnPavement(p, { noCut = false } = {}) {
  const S = new THREE.Scene();
  p.group.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.aPave) return;
    const g = o.geometry.clone();
    if (noCut) g.attributes.aPvCut.array.fill(1);
    const m = new THREE.Mesh(g, o.material); m.name = o.material.name; S.add(m);
  });
  S.updateMatrixWorld(true);
  return gatherT(collectSurfaces(S, { classify: () => 'surface' }));
}
/** Points of a grid covered by at least one drawn triangle (in XZ). */
function covered(T, x0, z0, x1, z1, step) {
  const out = new Set();
  for (let t = 0; t < T.n; t++) {
    const P = T.pos.subarray(t * 9, t * 9 + 9);
    const xs = [P[0], P[3], P[6]], zs = [P[2], P[5], P[8]];
    for (let i = Math.ceil((Math.min(...xs) - x0) / step); x0 + i * step <= Math.max(...xs); i++) for (let j = Math.ceil((Math.min(...zs) - z0) / step); z0 + j * step <= Math.max(...zs); j++) {
      const x = x0 + i * step, z = z0 + j * step;
      const s = (ax, az, bx, bz) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
      const d1 = s(xs[0], zs[0], xs[1], zs[1]), d2 = s(xs[1], zs[1], xs[2], zs[2]), d3 = s(xs[2], zs[2], xs[0], zs[0]);
      if ((d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9) || (d1 <= 1e-9 && d2 <= 1e-9 && d3 <= 1e-9)) out.add(i * 100000 + j);
    }
  }
  return out;
}

test('3p clip: a road junction and a road through a square tie no more, without the depth order (the cut does it); no hole opens (control: uncut they fight)', () => {
  const net = normalizeRoadNetwork({ size: [60, 60], roads: [
    { id: 'a', surface: 'asphalt', points: [[0, 20], [50, 20]], width: 6, edge: 'hard' },
    { id: 'b', surface: 'setts', points: [[25, 0], [25, 45]], width: 6, edge: 'hard' },
  ], pavements: [{ id: 'sq', surface: 'belgian', points: [[30, 26], [48, 26], [48, 40], [30, 40]], edge: 'hard' }, { id: 'sq2', surface: 'flags', points: [[36, 32], [55, 32], [55, 44], [36, 44]], edge: 'hard' }] });
  const hilly = (x, z) => 0.6 * Math.sin(x * 0.17) * Math.cos(z * 0.13);
  const p = buildPavement(net, { heightAt: hilly, theater: 'temperate' });
  assert.ok(p.stats.clipped > 50, `cut vertices ${p.stats.clipped}`);
  const fights = (q) => coplanarPairs(q).filter((f) => /pavement:/.test(f.a.mat) && /pavement:/.test(f.b.mat) && f.a.mat !== f.b.mat);
  const S = new THREE.Scene(); p.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aPave) S.add(new THREE.Mesh(o.geometry, o.material)); });
  assert.equal(fights(S).length, 0, JSON.stringify(fights(S).map((f) => [f.kind, f.a.mat, f.b.mat, f.point, f.px])));
  // the depth order off (every surface at the old shared offset): what still overlaps is only the 5 cm strip under the
  // upper one's edge (the depth order's), where uncut the whole junction / inlay overlapped (negative control)
  for (const m of p.materials) if (/^pavement:/.test(m.name)) m.polygonOffsetUnits = -2;
  const U = new THREE.Scene(); p.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aPave) { const g = o.geometry.clone(); g.attributes.aPvCut.array.fill(1); U.add(new THREE.Mesh(g, o.material)); } });
  const area = (fs, k) => fs.filter((f) => f.a.mat.includes(k) || f.b.mat.includes(k)).reduce((n, f) => n + f.area, 0);
  const cut = fights(S), uncut = fights(U);
  assert.ok(area(uncut, 'setts') > 20 && area(uncut, 'flags') > 60, `uncut: junction ${area(uncut, 'setts').toFixed(1)} m², inlay ${area(uncut, 'flags').toFixed(1)} m²`);
  assert.ok(area(cut, 'setts') < 1.5 && area(cut, 'flags') < 1.5, `cut: junction ${area(cut, 'setts').toFixed(2)} m², inlay ${area(cut, 'flags').toFixed(2)} m² (the edge strips)`);
  // (under a ragged edge — the shader frays it up to 0.4 m in — the lower surface runs on 0.45 m: clip.js M_RAGGED)
  // the ground covered is the same, cut or not (a 7 cm probe grid over the whole scene)
  const a = covered(drawnPavement(p), -5, -5, 60, 50, 0.07), b = covered(drawnPavement(p, { noCut: true }), -5, -5, 60, 50, 0.07);
  const lost = [...b].filter((k) => !a.has(k));
  assert.equal(lost.length, 0, `holes at ${lost.slice(0, 5).map((k) => [-5 + Math.floor(k / 100000) * 0.07, -5 + (k % 100000) * 0.07].map((v) => v.toFixed(2)))}`);
  p.dispose();
});

test('3p clip: a shelled kerbed road over district setts 28 mm lower is cut only inside its craters, where it sinks under them; its gutters stay as they were', () => {
  const net = normalizeRoadNetwork({ size: [60, 40], roads: [{ id: 'quai', surface: 'belgian', points: [[0, 20], [50, 20]], width: 8, kerb: { gutter: true }, craters: [[25, 23.4, 1.5]] }],
    pavements: [{ id: 'district', surface: 'setts', points: [[-5, 0], [55, 0], [55, 40], [-5, 40]], raise: -0.028, edge: 'hard' }] });
  const p = buildPavement(net, { heightAt: () => 0, theater: 'temperate' });
  let road = null, area = null;
  p.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aPave) { if (o.material.name === 'pavement:belgian') road = road || o.geometry; else area = o.geometry; } });
  const P = road.attributes.position, C = road.attributes.aPvCut, D = road.attributes.aPvMisc;
  let inside = 0, outside = 0;
  for (let i = 0; i < P.count; i++) {
    const sunk = P.getY(i) < 0.035 - 0.028, dmg = D.getX(i);
    if (sunk && dmg > 0.2) { assert.ok(C.getX(i) < 0, `inside a crater, under the setts: cut (y ${P.getY(i).toFixed(4)})`); inside++; }
    if (dmg === 0) { assert.ok(C.getX(i) > 0, 'outside the craters (its gutter too): kept as before'); outside++; }
  }
  assert.ok(inside > 3 && outside > 500, `${inside} / ${outside}`);
  assert.ok(area.attributes.aPvCut.array.every((c) => c > 0), 'the setts are never cut by the road (they lie under it)');
  p.dispose();
});

test('3p roads joined end to end at a bend are cut on its bisector inside the bend: no overlap, no gap, the outside as before (control: square ends overlap)', () => {
  const roads = [{ id: 'r1', surface: 'belgian', width: 6.5, edge: 'hard', points: [[91.5, 108.5], [103, 121], [119, 130]], spline: false },
    { id: 'r2', surface: 'setts', width: 6.5, edge: 'hard', points: [[119, 130], [135, 117.5], [150, 103]], spline: false }];
  const build = () => buildPavement(normalizeRoadNetwork({ size: [200, 200], roads }), { heightAt: () => 0, theater: 'temperate' });
  const p = build();
  for (const m of p.materials) if (/^pavement:/.test(m.name)) m.polygonOffsetUnits = -2; // the depth order off
  const S = new THREE.Scene(); p.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aPave) S.add(new THREE.Mesh(o.geometry, o.material)); });
  const f = coplanarPairs(S).filter((x) => x.a.mat !== x.b.mat);
  assert.equal(f.length, 0, JSON.stringify(f.map((x) => [x.kind, x.point, x.area])));
  // control: the same two ribbons with square ends (ribbonGeometries without `ends`) lay the joint's wedge twice
  const net = normalizeRoadNetwork({ size: [200, 200], roads });
  const Q = new THREE.Scene();
  for (const r of net.roads) for (const g of ribbonGeometries(sampleCenterline(r.points, 0.5, false), { t0: -r.width / 2, t1: r.width / 2, hw: r.width / 2, y: () => 0, road: 1 })) Q.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: `pavement:${r.surface}`, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  const fq = coplanarPairs(Q).filter((x) => x.a.mat !== x.b.mat);
  assert.ok(fq.length >= 1 && fq[0].area > 0.3, `square ends overlap: ${JSON.stringify(fq.map((x) => x.area))}`);
  // no gap: whatever the square-ended pair covered round the joint, the cut pair covers too (it closes the outer notch)
  Q.updateMatrixWorld(true);
  const a = covered(drawnPavement(p), 108, 118, 130, 142, 0.05), b = covered(gatherT(collectSurfaces(Q, { classify: () => 'surface' })), 108, 118, 130, 142, 0.05);
  const lost = [...b].filter((k) => !a.has(k));
  assert.equal(lost.length, 0, `gaps: ${lost.length} at ${lost.slice(0, 6).map((k) => [108 + Math.floor(k / 100000) * 0.05, 118 + (k % 100000) * 0.05].map((v) => v.toFixed(2)))}`);
  assert.equal(a.size, b.size - [...b].filter((k) => !a.has(k)).length, 'the outside of the bend as before (square ends: no new paving)');
  assert.ok([...a].every((k) => b.has(k)), 'nothing paved that the square ends did not pave');
  p.dispose();
});

test('3p clip: on the missions\' own layouts the cut opens no hole (M12, M13, M21, E08: 10 cm probe grid)', async () => {
  const { MISSIONS } = await import('../../src/missions/index.js');
  for (const id of ['m12', 'm13', 'm21', 'e08']) {
    const def = MISSIONS.find((m) => m.id === id);
    const p = buildPavement(normalizeRoadNetwork(def), { heightAt: () => 0, theater: def.theater });
    const [W, D] = def.size;
    const a = covered(drawnPavement(p), 0, 0, W, D, 0.1), b = covered(drawnPavement(p, { noCut: true }), 0, 0, W, D, 0.1);
    const lost = [...b].filter((k) => !a.has(k));
    assert.ok(p.stats.clipped > 0, `${id}: something is cut`);
    assert.equal(lost.length, 0, `${id}: holes at ${lost.slice(0, 4).map((k) => [Math.floor(k / 100000) * 0.1, (k % 100000) * 0.1].map((v) => v.toFixed(1)))}`);
    p.dispose();
  }
});
