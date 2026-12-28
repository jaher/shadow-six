import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { CameraRig } from '../../src/engine/camera.js';
import { Shoulder } from '../../src/engine/shoulder.js';
import { WaterSystem, WATER_QUALITY } from '../../src/art/water/index.js';

test('the mirror clips submerged geometry through tactical, dolly and shoulder lenses', () => {
  const rig = new CameraRig(), v = rig.active, camera = rig.mainCamera;
  rig.resize(1280, 720); rig.setBounds(200, 200); rig.setYaw(0);
  v.centerOn(100, 100); v.setZoom(2);
  const level = -.1, plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -level);
  const body = { o: {}, level, uniforms: { reflEnabled: {}, reflTex: {}, reflMatrix: { value: new THREE.Matrix4() } },
    mesh: new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2).translate(100, level, 100)) };
  const clips = [], cameras = new Set();
  let draws = 0;
  const renderer = {
    shadowMap: {}, clippingPlanes: clips, getDrawingBufferSize: s => s.set(1280, 720),
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {},
    getRenderTarget: () => null, setRenderTarget() {}, clear() {},
    render(scene, rc) {
      draws++;
      cameras.add(rc);
      assert.equal(!!rc.isPerspectiveCamera, !!camera.isPerspectiveCamera);
      assert.ok(renderer.clippingPlanes === clips);
      assert.ok(Math.abs(rc.position.y + camera.position.y - 2 * level) < 1e-6);
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: .2, y: -.4 }, v.camera);
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      const ndc = p.clone().project(rc);
      assert.ok(Math.abs(ndc.x + .2) + Math.abs(ndc.y + .4) < 1e-7);
      assert.ok(ndc.z >= -1 && ndc.z <= 1);
      assert.ok(ndc.clone().unproject(rc).distanceTo(p) < 1e-6);
      p.y = level - .08;
      assert.ok(p.clone().project(rc).z < -1);
      p.y = level + .1;
      assert.ok(p.project(rc).z > ndc.z && p.z < 1);
    },
  };
  const engine = { shadowViews: [], addPostHook() {} };
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    engine, renderer, camera, opts: {}, scene: new THREE.Scene(), Q: WATER_QUALITY.ultra,
    reflections: new Map(), bodies: [body], _mirrorReach: () => null,
  });
  sys._hookEngine();
  let n = 0;
  for (const t of [0, .03, .15, .4, .9, 1, .6, 0, 1]) {
    if (t > 0) {
      const sh = v.shoulder ||= new Shoulder({ x: 100, y: 0, z: 100, alive: true, stance: 'stand' }, v);
      sh.mix = t; sh.pitch = .12; sh.frame(v, 0, { blockAt: () => 0 });
    } else v.shoulder = null;
    rig.syncMainCamera();
    sys._renderReflections();
    assert.equal(draws, ++n);
    assert.equal(body.uniforms.reflEnabled.value, 1);
    const views = engine.shadowViews[0]();
    assert.equal(views.length, 1);
    assert.ok(views[0].camera === sys.reflections.get(level).cam);
  }
  assert.equal(cameras.size, 2);
  // Below the upper reservoir the lens sees no reflected sky on it.
  body.level = 5.8;
  sys._renderReflections();
  assert.equal(draws, n);
  assert.equal(body.uniforms.reflEnabled.value, 0);
  assert.equal(engine.shadowViews[0]().length, 0);
  body.level = level;
  sys._renderReflections();
  assert.equal(draws, n + 1);
  assert.equal(body.uniforms.reflEnabled.value, 1);
});
