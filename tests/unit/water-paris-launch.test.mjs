import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { test, assert } from './lib.mjs';
import { seineLaunch } from '../../src/art/seine-launch.js';
import { HULL_PLANS, dryHullOf, inDryHull } from '../../src/art/water/hulls.js';

test('the Paris water cut stays inside the replacement launch as it turns', async () => {
  const path = 'assets/models/buildings/paris/paris_patrol_boat.glb';
  const { scene } = await new GLTFLoader().parseAsync(readGlbArrayBuffer(path), '');
  checkCut(scene);
});

function launch() {
  const mat = new THREE.MeshStandardMaterial();
  const glass = new THREE.MeshStandardMaterial({transparent:true,side:THREE.DoubleSide});
  return seineLaunch({paint:mat,canvas:mat,timber:mat,metal:mat,glass});
}

test('the dry cross-sections also fit the drawn launch from keel to bow', () => {
  checkCut(launch().object3d);
});

function checkCut(scene) {
  scene.traverse(o => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
  const root = new THREE.Group(), hidden = new THREE.Group();
  root.add(scene, hidden);
  root.position.set(224, -.05, 96.8);
  const v = { def: { kind: 'boat' }, model: { root, library: true, isReady: true, libType: 'patrolboat',
    visual: { object3d: hidden }, displayHull: { object3d: scene, plan: HULL_PLANS.parisLaunch } } };
  const ray = new THREE.Raycaster(), dir = new THREE.Vector3(), p = new THREE.Vector3();
  for (const heading of [0, 1.3, 3.1]) {
    root.rotation.y = heading;
    hidden.position.set(.15, -.15, .5);
    hidden.rotation.x = -.07;
    root.updateMatrixWorld();
    const cut = dryHullOf(v);
    assert.ok(inDryHull(cut, 224, -.1, 96.8));
    for (const side of [-1, 1]) {
      dir.set(-side, 0, 0).transformDirection(scene.matrixWorld);
      for (let i = -48; i <= 48; i++) {
        p.set(3 * side, -.05, i / 10).applyMatrix4(scene.matrixWorld);
        ray.set(p, dir);
        const hit = ray.intersectObject(scene)[0];
        assert.ok(hit, 'expected a waterline section');
        p.copy(hit.point).addScaledVector(dir, .03);
        assert.ok(!inDryHull(cut, p.x, p.y, p.z), 'water must reach the skin on both sides');
      }
    }
    p.set(0, -.05, -5.1).applyMatrix4(scene.matrixWorld);
    assert.ok(!inDryHull(cut, p.x, p.y, p.z), 'no hole trailing the stern');
  }
  scene.visible = false;
  assert.equal(dryHullOf(v), null);
  scene.visible = true; v.destroyed = true;
  assert.equal(dryHullOf(v), null);
  v.destroyed = false; delete v.model.displayHull;
  assert.equal(dryHullOf(v).plan, HULL_PLANS.patrolboat);
}

test('Paris escape: six seats on cushions, footboards at sole level and a clear middle light', () => {
  const {object3d, layout} = launch();
  assert.equal(layout.seats.length,6);
  object3d.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();
  function deck(x,y,z,target) {
    ray.set(new THREE.Vector3(x,y,z),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObject(object3d)[0];
    assert.ok(hit && Math.abs(hit.point.y-target)<.015, 'deck at '+[x,z]+' was '+hit?.point.y);
  }
  for (const seat of layout.seats) {
    const [x,y,z]=seat.p;
    deck(x,y+.1,z,y);
    for (const [x,,z] of Object.values(seat.feet)) deck(x,seat.floor+.15,z,seat.floor);
  }
  ray.set(new THREE.Vector3(0,1.782,-.525),new THREE.Vector3(0,0,1));
  const hits=ray.intersectObject(object3d);
  assert.ok(hits.length && hits.every(h=>h.object.material.transparent), 'steersman should see river through glass');
});
