import { test, assert } from './lib.mjs';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { measureCap, visorCap, fitVisors } from '../../src/art/visor-cap.js';
import { capShell } from '../../src/art/cap-shell.js';
import { curvedMesh } from '../../src/art/curved-mesh.js';
import { smoothFace } from '../../src/art/face-smooth.js';

const root = new URL('../../assets/characters/', import.meta.url);
const { characters } = JSON.parse(readFileSync(new URL('manifest.json', root)));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));

async function rig(id) {
  const path = new URL(characters[id].glb, root).pathname;
  return (await loader.parseAsync(readGlbArrayBuffer(path), '')).scene;
}

function dimensions(g, head) {
  const { position, normal, capFinish, skinIndex, skinWeight } = g.attributes;
  assert.equal(capFinish.count, position.count);
  assert.ok(capFinish.array.every(Number.isFinite));
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    assert.equal(skinIndex.getX(i), head);
    assert.equal(skinWeight.getX(i), 1);
    assert.ok(Math.abs(n.fromBufferAttribute(normal, i).length() - 1) < .0001);
  }
  g.computeBoundingBox();
  return g.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(1000);
}

// Project actual crown vertices (including the near curve and the haircut)
// up into the cloth. This caught a bare patch behind the seam on the driver
// and a larger hole on officer_v01 in the first rounded version.
function checkCrown(body, cap, eyeY, hair, id) {
  const shell = new THREE.Mesh(cap, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const { position, normal, _mask: mask } = body.attributes;
  const ray = new THREE.Raycaster(), pt = new THREE.Vector3(), n = new THREE.Vector3();
  ray.ray.direction.set(0, -1, 0);
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    pt.fromBufferAttribute(position, i);
    if (pt.y - eyeY < .046 || (hair && mask.getX(i) < .5)) continue;
    pt.addScaledVector(n.fromBufferAttribute(normal, i), hair);
    ray.ray.origin.set(pt.x, eyeY + .23, pt.z);
    const hit = ray.intersectObject(shell, false)[0];
    assert.ok(hit && hit.point.y > pt.y, id + ' crown clearance at vertex ' + i);
    count++;
  }
  assert.ok(count, id);
  shell.material.dispose();
}

test('flat cap clears the grown crop without raising the brim or inflating the crown', async () => {
  // During a disguise swap the Spy can still be wearing the flat cap on either body.
  // Tonino uses a separate flat_cap_soft in his GLB.
  for (const id of ['spy', 'spy_disguise', 'prisoner_farmhand']) {
    const scene = await rig(id), y = scene.userData.shadowSix.eyeL[2];
    const hat = scene.getObjectByName('headgear');
    const near = capShell(hat, y, 'flat_cap'), far = capShell(hat, y, 'flat_cap', 20);
    const skin = scene.getObjectByName('LOD0').geometry;
    const curved = curvedMesh(smoothFace(skin, y), .0045);
    const growth = id === 'prisoner_farmhand' ? .004 : .007;
    checkCrown(curved, near, y, growth, id);
    for (const level of ['LOD0', 'LOD1', 'LOD2']) {
      checkCrown(scene.getObjectByName(level).geometry, far, y, growth, id + ' ' + level);
    }
    for (const cap of [near, far]) {
      cap.computeBoundingBox();
      const { min, max } = cap.boundingBox;
      assert.ok(Math.abs(max.y - y - .143) < .001 && Math.abs(min.y - y + .014) < .001, id);
      assert.ok(Math.abs(max.x - min.x - .200) < .002 && Math.abs(max.z - .213) < .001, id);
      cap.dispose();
    }
    curved.dispose();
  }
});

test('peaked caps fit the temples and clear the scalp on all sixteen wearers at every LOD', async () => {
  const wearers = Object.keys(characters).filter(id => characters[id].headgear?.type === 'officer_cap');
  assert.equal(wearers.length, 16);
  for (const id of wearers) {
    const scene = await rig(id);
    const y = scene.userData.shadowSix.eyeL[2];
    const skin = scene.getObjectByName('LOD0').geometry;
    const head = scene.getObjectByName('headgear').skeleton.bones.findIndex(b => b.name === 'Head');
    assert.ok(head >= 0);
    const fit = measureCap(skin, y);
    const near = visorCap(fit, head, id, true), far = visorCap(fit, head, id, false);
    const size = dimensions(near, head);
    const ratio = size.x / (2 * (fit.rx - 5));
    assert.ok(ratio > 1.15 && ratio < (id === 'civ_tram_driver' ? 1.30 : 1.39), id);
    assert.ok(size.distanceTo(dimensions(far, head)) < 5, id + ' outline shift');
    assert.ok(far.index.count < 3 * 900 && near.index.count < 3 * 6500);
    const hair = id === 'civ_tram_driver' ? .008 : id === 'spy_disguise' ? .007 : .005;
    const curved = curvedMesh(smoothFace(skin, y), .0045);
    checkCrown(curved, near, y, hair, id);
    for (const level of ['LOD0', 'LOD1', 'LOD2']) {
      checkCrown(scene.getObjectByName(level).geometry, far, y, 0, id);
    }
    curved.dispose();
    near.dispose();
    far.dispose();
  }
});

test('the live officer disguise shares its fitted shell and leaves the civilian cap and rig alone', async () => {
  const spy = await rig('spy'), uniform = await rig('spy_disguise');
  const part = uniform.getObjectByName('headgear');
  const plain = spy.getObjectByName('headgear');
  const source = part.geometry, old = part.material, flat = plain.geometry;
  const outfit = () => ({
    info: spy.userData.shadowSix,
    parts: { headgear: plain, LOD0: spy.getObjectByName('LOD0'),
      'disguise:headgear': part.clone(), 'disguise:LOD0': uniform.getObjectByName('LOD0') },
  });
  const a = outfit(), b = outfit();
  fitVisors(a, 'spy');
  fitVisors(b, 'spy');
  const cap = a.visor.cap;
  assert.equal(cap.skeleton, part.skeleton);
  assert.notEqual(cap.geometry, source);
  assert.equal(cap.geometry, b.visor.cap.geometry);
  assert.equal(cap.material, b.visor.cap.material);
  assert.equal(plain.geometry, flat);
  let releases = 0;
  cap.geometry.addEventListener('dispose', () => { releases++; });
  a.visor.dispose();
  assert.equal(releases, 0);
  assert.equal(cap.geometry, source);
  assert.equal(cap.material, old);
  b.visor.dispose();
  assert.equal(releases, 1);
});

test('walkers and anglers share one detailed uniform without linking their zoom or animation', async () => {
  const id = 'civ_tram_driver';
  const scene = await rig(id);
  const source = scene.getObjectByName('headgear');
  let allocations = 0;
  const outfit = () => {
    const h = { info: scene.userData.shadowSix,
      parts: { headgear: source.clone(), LOD0: scene.getObjectByName('LOD0') } };
    fitVisors(h, id, base => { allocations++; return base.clone(); });
    return h;
  };
  const walker = outfit(), seated = outfit();
  const a = walker.visor.cap, b = seated.visor.cap;
  const shell = a.geometry, base = a.material;
  assert.equal(allocations, 0);
  assert.notEqual(shell, source.geometry);
  assert.equal(shell, b.geometry);
  walker.visor.setClose(true);
  assert.notEqual(a.geometry, shell);
  assert.equal(b.geometry, shell);
  assert.equal(b.material, base);
  const detail = a.geometry, mat = a.material;
  const released = [];
  for (const part of [detail, mat, shell, base]) {
    part.addEventListener('dispose', () => released.push(part));
  }
  for (let i = 0; i < 15; i++) {
    seated.visor.setClose(true);
    assert.equal(b.geometry, detail);
    assert.equal(b.material, mat);
    seated.visor.setClose(false);
    assert.equal(b.geometry, shell);
    assert.equal(b.material, base);
  }
  assert.equal(allocations, 1);
  walker.visor.dispose();
  assert.equal(a.geometry, source.geometry);
  assert.equal(a.material, source.material);
  assert.equal(released.length, 0);
  seated.visor.dispose();
  assert.equal(released.length, 4);
  assert.equal(new Set(released).size, 4);
});
