/**
 * art/shovel-work.js makeWorkShovel: a coal-gang man's shovel is the Green Beret's (art/shovel-dig.js makeShovel) drawn
 * as two meshes — the wooden parts merged, the steel ones merged — on materials every man's shares: the same vertices
 * and faces in the same places, the same bounds, the same looks, shadows cast and taken; five meshes each with its own
 * materials before (the seven at work drew 66 more draw calls with the coal quay in view).
 * Run with the unit suite: node tests/unit/run.mjs shovel-work
 */
import { test, assert } from './lib.mjs';
import * as THREE from 'three';
import { makeShovel } from '../../src/art/shovel-dig.js';
import { makeWorkShovel } from '../../src/art/shovel-work.js';

const meshes = (g) => g.children.filter((o) => o.isMesh);
const verts = (g) => meshes(g).reduce((n, m) => n + m.geometry.attributes.position.count, 0);
const faces = (g) => meshes(g).reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
const looks = (m) => `${m.color.getHexString()} r${m.roughness} m${m.metalness} s${m.side} o${m.opacity} t${m.transparent}`;
/** Every vertex position in a group's frame, rounded to 0.1 mm and sorted (the parts' places, whatever the meshes). */
function points(g) {
  g.updateMatrixWorld(true);
  const out = [], v = new THREE.Vector3();
  for (const m of meshes(g)) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrix); out.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`); }
  }
  return out.sort();
}

test("shovel-work: a gang man's shovel is the Green Beret's in two meshes on materials the gang shares", () => {
  const gb = makeShovel(), a = makeWorkShovel(), b = makeWorkShovel();
  assert.equal(meshes(gb).length, 5, "the Green Beret's: five parts");
  assert.equal(meshes(a).length, 2, "a gang man's: two meshes");
  assert.equal(a.name, gb.name);
  // the same vertices and faces, in the same places
  assert.equal(verts(a), verts(gb));
  assert.equal(faces(a), faces(gb));
  assert.deepEqual(points(a), points(gb));
  assert.ok(new THREE.Box3().setFromObject(a).equals(new THREE.Box3().setFromObject(gb)), 'the same bounds');
  // the same looks: the wood and the steel
  const gbLooks = [...new Set(meshes(gb).map((m) => looks(m.material)))].sort();
  assert.deepEqual(meshes(a).map((m) => looks(m.material)).sort(), gbLooks);
  for (const m of meshes(a)) assert.ok(m.castShadow && m.receiveShadow, 'casts and takes shadows');
  // shared by every man's: geometry and materials
  for (let i = 0; i < 2; i++) {
    assert.equal(meshes(a)[i].geometry, meshes(b)[i].geometry);
    assert.equal(meshes(a)[i].material, meshes(b)[i].material);
  }
  // (and the Green Beret's own still has its own materials: it fades on and off his pack)
  assert.notEqual(meshes(makeShovel())[0].material, meshes(gb)[0].material);
});
