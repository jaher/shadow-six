import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { WATER_QUALITY, WaterSystem } from '../../src/art/water/index.js';
import { dryHullOfObject, HULL_PLANS } from '../../src/art/water/hulls.js';

test('a half-rate water mirror follows a turning hull across slot changes without another draw', () => {
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 1, 300);
  camera.position.set(0, 30, 40); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  let draws = 0;
  const renderer = {
    shadowMap: {}, getDrawingBufferSize: v => v.set(640, 360),
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {},
    getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render() { draws++; },
  };
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    renderer, camera, scene: new THREE.Scene(), waterScene: new THREE.Scene(), opts: {},
    Q: WATER_QUALITY.high, reflections: new Map(), bodies: [], _mirrorReach: () => null,
    ripples: { setBodies() {} }, sea: { patch: 97 }, detail: { patch: 21 },
  });
  sys.shared = sys._sharedUniforms();
  const body = sys.addBody({ type: 'lake', capture: false, bakeRes: 24,
    polygon: [[-12,-12],[12,-12],[12,12],[-12,12]] });
  const U = body.uniforms;
  const boat = new THREE.Group(), skiff = new THREE.Group();
  skiff.position.set(6, 0, 1);
  const dry = o => dryHullOfObject(o, HULL_PLANS.patrolboat, null, -2);
  function draw(...boats) {
    sys.setDryHulls(boats.map(dry));
    sys._renderReflections();
    sys._frameUniforms({ width: 640, height: 360 });
  }
  boat.rotation.y = 1.75;
  draw(boat, skiff);
  draw(boat, skiff);
  assert.equal(draws, 2);
  const bow = () => boat.localToWorld(new THREE.Vector3(0, 0, 4));
  const then = bow();
  boat.position.set(.11, 0, .04); boat.rotation.y += .025;
  draw(skiff, boat);
  assert.equal(draws, 2);
  const p = bow(), w = U.hullWarp?.value[1] || new THREE.Vector4(0, 0, 0, 0);
  const restored = new THREE.Vector3(p.x + p.x * w.x + p.z * w.y + w.z, 0, p.z + p.z * w.x - p.x * w.y + w.w);
  assert.ok(restored.distanceTo(then) < 1e-6, 'sample the old reflection at its old bow');
  assert.ok(U.hullMoved.value);
  assert.equal(U.hullWarp.value[0].lengthSq(), 0, 'the stationary boat does not move');
  draw(boat, skiff);
  assert.equal(draws, 3);
  assert.ok(!U.hullMoved.value, 'fresh frame has no offset');
  draw(new THREE.Group(), skiff);
  assert.ok(!U.hullMoved.value, 'no previous pose belongs to a new hull');
  draw(boat, skiff);
  boat.position.x += 12;
  draw(boat, skiff);
  assert.ok(!U.hullMoved.value, 'do not drag a reflection across a teleport');
});
