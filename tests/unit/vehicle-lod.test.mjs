import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { prepareVehicleLod, releaseVehicleLod, selectVehicleLod, vehicleScale, warmVehiclePasses } from '../../src/art/vehicle-lod.js';

function model() {
  const root = new THREE.Group(), lods = new Map();
  const mat = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  for (const level of [0, 2]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    mesh.castShadow = true;
    root.add(mesh);
    lods.set(level, mesh);
  }
  prepareVehicleLod(root);
  return { root, lods, lod: -1, mat, meta: { bbox: { min: [-1,0,-5], max: [1,3,5] } } };
}

function draw(mat) {
  const shader = { uniforms: {}, fragmentShader: 'void main() { }' };
  mat.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.match(/uniform vec2 uVehicleLod/g)?.length, 1);
  return shader.uniforms.uVehicleLod.value;
}

test('vehicle detail uses closest projected bound including a rotated coach, independent of viewport and lateral offset', () => {
  const cam = new THREE.PerspectiveCamera(90, 1, .1, 500);
  const c = model();
  c.root.position.set(4,0,-20);
  c.root.updateMatrixWorld();
  near(vehicleScale(c,cam), 12/15);
  c.root.position.x = 8;
  c.root.rotation.y = Math.PI/2;
  c.root.updateMatrixWorld();
  cam.aspect = 2; cam.updateProjectionMatrix();
  near(vehicleScale(c,cam), 12/19);
  c.root.position.z = 20;
  c.root.updateMatrixWorld();
  near(vehicleScale(c,cam), 12/19);
  c.root.position.z = 0;
  c.root.updateMatrixWorld();
  assert.ok(Number.isFinite(vehicleScale(c,cam)) && vehicleScale(c,cam) > 2);
});

test('vehicle fade reverses continuously and settles on one mesh even while hovering', () => {
  const c = model();
  const step = (scale, dt) => selectVehicleLod(c, scale, .75, dt);
  step(.5);
  const visible = () => c.root.children.map(o => o.visible);
  assert.deepEqual(visible(), [false,true]);
  for (let i=0; i<20; i++) step(.75 + (i%2 ? .034 : -.034), 1/60);
  assert.equal(c.weight, 0);
  step(.8,.08);
  near(c.weight,.4);
  assert.deepEqual(visible(), [true,true]);
  step(.8,0);
  near(c.weight,.4);
  step(.7,.04);
  near(c.weight,.2);
  step(.8,.04);
  near(c.weight,.4);
  for (let i=0; i<20; i++) step(.75 + (i%2 ? .034 : -.034), 1/60);
  assert.equal(c.weight,1);
  assert.deepEqual(visible(), [true,false]);
  step(.7,.2);
  assert.deepEqual(visible(), [false,true]);
  step(1,0);
  assert.deepEqual(visible(), [true,false]);
  releaseVehicleLod(c);
});

test('paint, canvas animation, AO and shadow share a complementary mask only during a change', () => {
  const c = model(), [a,b] = c.root.children;
  c.mat.onBeforeRender = () => 'wind';
  const ao = new THREE.MeshNormalMaterial(), depth = new THREE.MeshDepthMaterial();
  a.userData.aoMaterial = ao; a.customDepthMaterial = depth;
  selectVehicleLod(c,.4,.75);
  selectVehicleLod(c,1,.75,.05);
  assert.equal(draw(c.mat).y,0);
  for (const o of [a,b]) {
    const v = draw(o.material);
    assert.equal(v.y,o === a ? 1 : -1);
    near(v.x,.25);
    assert.equal(o.material.map,c.mat.map);
    assert.equal(o.material.onBeforeRender(),'wind');
    assert.equal(o.material.customProgramCacheKey(),c.mat.customProgramCacheKey());
    assert.equal(draw(o.userData.aoMaterial), v);
    assert.equal(draw(o.customDepthMaterial), v);
  }
  assert.notEqual(a.material,b.material);
  const paint = a.material;
  selectVehicleLod(c,1,.75,.2);
  assert.equal(a.material,c.mat);
  assert.equal(a.userData.aoMaterial,ao);
  assert.equal(a.customDepthMaterial,depth);
  assert.equal(b.userData.aoMaterial,undefined);
  selectVehicleLod(c,.5,.75,.025);
  assert.equal(a.material,paint);
  let releases = 0;
  paint.addEventListener('dispose', () => releases++);
  releaseVehicleLod(c);
  releaseVehicleLod(c);
  assert.equal(a.material,c.mat);
  assert.equal(a.customDepthMaterial,depth);
  assert.equal(releases,1);
  assert.equal(c.masks,null);
});

test('warm visible casters once per layout, restore the exact shadow and AO state, skip reserves', () => {
  const c = model(), hidden = model(), scene = new THREE.Scene();
  scene.add(hidden.root, c.root); hidden.root.visible = false;
  const passes = warmVehiclePasses(scene);
  const [a,b] = c.root.children;
  const orig = a.customDepthMaterial;
  scene.traverse(passes.visit);
  assert.equal(hidden.root.children[0].customDepthMaterial,undefined);
  assert.equal(draw(a.customDepthMaterial).y,0);
  assert.equal(draw(a.userData.aoMaterial).y,0);
  assert.equal(b.customDepthMaterial,undefined);
  passes.restore();
  assert.equal(a.customDepthMaterial,orig);
  assert.equal(a.userData.aoMaterial,undefined);
  passes.dispose();
  selectVehicleLod(hidden,.5,.75);
  selectVehicleLod(hidden,1,.75,.05);
  assert.equal(hidden.fading,false);
  assert.equal(hidden.masks,undefined);
});
