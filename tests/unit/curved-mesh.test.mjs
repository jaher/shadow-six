import { test, assert, near } from './lib.mjs';
import * as THREE from 'three';
import { curvedMesh, CurvePool, SceneryCurves } from '../../src/art/curved-mesh.js';

function sample() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1],3));
  g.setAttribute('normal',new THREE.Int8BufferAttribute([127,0,0,0,127,0,0,0,127],3,true));
  g.setAttribute('uv',new THREE.Uint16BufferAttribute([0,0,65534,0,0,65534],2,true));
  g.setAttribute('skinIndex',new THREE.Uint8BufferAttribute([1,2,3,4, 2,5,6,7, 3,0,0,0],4));
  g.setAttribute('skinWeight',new THREE.Uint8BufferAttribute([100,80,50,25, 110,75,50,20, 255,0,0,0],4,true));
  g.setIndex([0,1,2]);
  return g;
}

test('subdivision lifts the contour, preserves the atlas and combines repeated joint influences', () => {
  const g = sample(), out = curvedMesh(g,.05), a = out.attributes;
  assert.equal(out.index.count,12);
  assert.equal(g.index.count,3);
  assert.equal(a.position.count,6);
  assert.ok(a.position.getX(3)>.5);
  near(Math.hypot(a.position.getX(3)-.5,a.position.getY(3)-.5),.05);
  near(a.uv.getX(3),g.attributes.uv.getX(1)*.5);
  assert.equal(a.skinIndex.getX(3),2);
  near(a.skinWeight.getX(3),190/(190+100+75+50));
  for (let i=0;i<6;i++) near([0,1,2,3].reduce((s,k)=>s+a.skinWeight.getComponent(i,k),0),1);
});

test('near geometry shares storage, respects budget and retires after its last user', () => {
  const g = sample(), a = new THREE.Mesh(g), b = new THREE.Mesh(g), c = new THREE.Mesh(sample());
  const pool = new CurvePool(3);
  pool.attach(a); pool.attach(b); pool.attach(c);
  assert.notEqual(a.geometry,g);
  assert.equal(b.geometry,a.geometry);
  assert.equal(pool.active.size,2);
  let freed = 0;
  b.geometry.addEventListener('dispose',()=>freed++);
  pool.release(a);
  assert.equal(a.geometry,g);
  assert.equal(freed,0);
  pool.clear();
  assert.equal(freed,1);
  assert.equal(pool.remaining,3);
});

test('cliff changes only near the camera and restores its original mesh on exit', () => {
  const g = sample(), o = new THREE.Mesh(g), scene = new THREE.Scene();
  o.name = 'dressing:cliff'; scene.add(o);
  const pool = new SceneryCurves();
  pool.enter(scene);
  pool.update(new THREE.Vector3());
  assert.notEqual(o.geometry,g);
  pool.update(new THREE.Vector3(50,0,50));
  assert.equal(o.geometry,g);
});

test('Meshopt packed normal padding and non-indexed rock groups survive the near swap', () => {
  const g = sample();
  const data = new THREE.InterleavedBuffer(new Int8Array([127,0,0,11, 0,127,0,12, 0,0,127,13]),4);
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(data,3,0,true));
  g.addGroup(0,3,0);
  const curved = curvedMesh(g);
  near(curved.attributes.normal.getY(3),Math.SQRT1_2,.01);
  assert.equal(curved.groups[0].count,12);
  const rock = g.toNonIndexed();
  assert.equal(curvedMesh(rock).index.count,12);
});
