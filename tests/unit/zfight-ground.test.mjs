/**
 * Z-fighting, ground layers (fix/zfight-ground; users: "Fix z fighting across all missions", "No two coplanar surfaces
 * with different texture"). The kits are scanned with tools/art/zfight-core.mjs at the game camera (zooms 1 and 2,
 * nine yaws, seen from the camera, >= 6 px2): a rail bridge (plate girder: M20's trestle; steel lattice: M4's) leaves no
 * two parts of different texture in one plane (girder ends inside the deck's, the web inside its flanges, posts ending
 * under the hand rail, one bar of each lattice X proud); two lattice bars crossing in one plane are found (control).
 * (Track and trench depth offsets against the ground were tried and dropped: the ground is not levelled under them and
 * any offset moved the ties elsewhere — M17: +21 flicker clusters.)
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { buildRailBridge } from '../../src/art/kit-terrain.js';
import { drainGeometries } from '../../src/art/pavement/details.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { depthModel, collectSurfaces, gatherTriangles, buildBVH, coplanarScan, coplanarFindings, pairTexture, sameTexture, makeVisibility } from '../../tools/art/zfight-core.mjs';

// (the tool's own setting: the default and the closest player zoom, the nine yaws, seen from the camera, ≥ 6 px²)
const model = () => depthModel({ near: 1, far: 700, depthFormat: 'd24', zMax: 300, zooms: [1, 2], yaws: [15, 0, 45, 90, 135, 180, 225, 270, 315] });
/** Coplanar pairs (kinds a / b) of a group the game camera sees, with their texture identity. */
function pairs(root) {
  const M = model();
  root.updateMatrixWorld(true);
  const T = gatherTriangles(collectSurfaces(root, { classify: () => 'surface' })), B = buildBVH(T);
  return coplanarFindings(T, coplanarScan(T, B, M, { minPx: 0.05 }), M, makeVisibility(B, T, null, M), { tex: (g) => pairTexture(T, g, { looks: new Map() }) })
    .filter((f) => f.visible && f.px >= 6);
}
const diffTex = (fs) => fs.filter((f) => !sameTexture(f.tex));

test('rail bridge: no two parts of different texture in one plane (plate girder, steel lattice)', () => {
  // (node: the kit's materials are flat colours, so every coplanar pair the camera sees counts here)
  const plate = buildRailBridge({ w: 30, d: 4, h: 6, variant: 'plate_girder' });
  const bad = pairs(plate);
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 6).map((f) => [f.kind, f.a.mat, f.b.mat, f.point, f.px])));
  const lattice = buildRailBridge({ id: 'bridge_rail', w: 40, d: 4.4, h: 6, variant: 'rail_trestle_steel', pillars: [], x: 0, z: 0, rot: 0 });
  const badL = pairs(lattice);
  assert.equal(badL.length, 0, JSON.stringify(badL.slice(0, 6).map((f) => [f.kind, f.a.mat, f.b.mat, f.point, f.px])));
  // control: two lattice bars crossing in one plane (as the X was laid before) are found
  const map = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
  const s = new THREE.Scene(), steel = new THREE.MeshStandardMaterial({ name: 'steel', map });
  for (const a of [0.7, -0.7]) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.09, 0.072), steel); m.rotation.z = a; m.position.set(0, 1.3, 2.5); s.add(m); }
  assert.ok(diffTex(pairs(s)).length >= 1, 'crossing bars in one plane fight');
});

test('pavement drain: its cast-iron frame has no two faces in one plane (the short sides end inside the long ones)', () => {
  const s = new THREE.Scene(), iron = new THREE.MeshStandardMaterial({ name: 'iron' });
  const m = new THREE.Mesh(drainGeometries().iron, iron); m.position.y = 0.02; s.add(m);
  const M = depthModel({ near: 1, far: 700, depthFormat: 'd24', zMax: 300, zooms: [1, 2, 4], yaws: [15, 0, 45, 90, 135, 180, 225, 270, 315] });
  s.updateMatrixWorld(true);
  const T = gatherTriangles(collectSurfaces(s, { classify: () => 'surface' })), B = buildBVH(T);
  const f = coplanarFindings(T, coplanarScan(T, B, M, { minPx: 0.05 }), M, null).filter((x) => x.px >= 0.5);
  assert.equal(f.length, 0, JSON.stringify(f.map((x) => [x.kind, x.point, x.px])));
});

test('rail bridge: gameplay measures the authored parts (the insets are drawn only: navcache, solids and ground unchanged)', () => {
  const w = 30, plate = buildRailBridge({ w, d: 4, h: 6, variant: 'plate_girder' });
  plate.updateMatrixWorld(true);
  const box = (m, geo) => new THREE.Box3().setFromBufferAttribute(geo.attributes.position).applyMatrix4(m.matrixWorld);
  let girders = 0, posts = 0, inset = 0;
  plate.traverse((m) => {
    if (!m.isMesh) return;
    const drawn = box(m, m.geometry), game = box(m, gameplayGeometry(m.geometry));
    if (gameplayGeometry(m.geometry) !== m.geometry) inset++;
    const sz = game.getSize(new THREE.Vector3());
    if (sz.x > w - 0.001 && sz.z < 0.5 && sz.z > 0.05 && game.max.y < 1) { girders++; assert.ok(Math.abs(game.min.x + w / 2) < 1e-6 && Math.abs(game.max.x - w / 2) < 1e-6, 'a girder measures ±w/2'); assert.ok(drawn.max.x < w / 2 - 0.01, 'and is drawn inside the deck\'s ends'); }
    if (Math.abs(sz.x - 0.06) < 1e-6 && Math.abs(sz.y - 0.85) < 1e-6) { posts++; assert.ok(Math.abs(game.max.y - 1.245) < 1e-6 && drawn.max.y < 1.2201, 'a post measures to 1.245, drawn to the rail\'s underside'); }
  });
  assert.equal(girders, 6, 'web + two flanges a side'); assert.ok(posts >= 30); assert.equal(inset, girders + posts);
  // the lattice: cover plates and the proud lattice bars measure as authored too
  const lat = buildRailBridge({ id: 'bridge_rail', w: 40, d: 4.4, h: 6, variant: 'rail_trestle_steel', pillars: [], x: 0, z: 0, rot: 0 });
  let n = 0; lat.traverse((m) => { if (m.isMesh && gameplayGeometry(m.geometry) !== m.geometry) n++; });
  assert.ok(n > 10, `lattice parts with an authored gameplay box: ${n}`);
});
