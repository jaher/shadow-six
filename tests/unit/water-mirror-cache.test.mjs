import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { WaterSystem, WATER_QUALITY } from '../../src/art/water/index.js';
import { drainedLevel, RESERVOIR_DRAWDOWN } from '../../src/art/water.js';

// Drive the real mirror scheduler and THREE render-target lifetimes without GL.
function fixture(preset) {
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 1, 500);
  camera.position.set(0, 30, 40);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const targets = new Set(), disposed = [];
  const renderer = {
    draws: 0, shadowMap: {}, getDrawingBufferSize: v => v.set(640, 360),
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {}, getRenderTarget: () => null,
    clear() {}, render() { this.draws++; },
    setRenderTarget(rt) {
      if (!rt || targets.has(rt)) return;
      targets.add(rt);
      rt.addEventListener('dispose', () => disposed.push(rt));
    },
  };
  const body = () => ({ o: {}, mesh: { visible: true }, level: 0,
    uniforms: { reflEnabled: {}, reflTex: {}, reflMatrix: { value: new THREE.Matrix4() } } });
  const stub = { dispose() {} };
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    renderer, camera, scene: new THREE.Scene(), opts: {}, Q: WATER_QUALITY[preset],
    reflections: new Map(), bodies: [body(), body()], detailOcean: stub, ripples: stub,
    _reflWindow: (_, m) => ({ x: 0, y: 0, w: m.rt.width, h: m.rt.height }),
    _reflectCull: () => [], _mirrorReach: () => null,
  });
  function draw(a, b) {
    sys.bodies[0].level = a;
    sys.bodies[1].level = b;
    sys._renderReflections();
    const keys = [...new Set([a, b].map(y => Math.round(y * 100) / 100))].slice(0, sys.Q.reflection);
    assert.equal(sys.reflections.size, keys.length);
    for (const surface of sys.bodies) {
      const mirror = sys.reflections.get(Math.round(surface.level * 100) / 100);
      const u = surface.uniforms;
      assert.equal(u.reflEnabled.value, mirror ? 1 : 0);
      if (mirror) {
        assert.equal(u.reflTex.value, mirror.rt.texture);
        assert.ok(u.reflMatrix.value.equals(mirror.matrix));
      }
    }
  }
  return { draw, renderer, sys, targets, disposed };
}

test('M03 drawdown uses only one target per simultaneously reflected level', () => {
  for (const quality of ['low', 'medium', 'high', 'ultra']) {
    const { draw, targets, sys } = fixture(quality);
    for (let i = 0; i <= 240; i++) draw(-.1, drainedLevel(5.8, 5.8 - RESERVOIR_DRAWDOWN, i / 240));
    assert.equal(targets.size, Math.min(2, sys.Q.reflection));
    sys._disposeInternals();
  }
});

test('mirrors merge, split and exchange footprints in either direction on a still camera', () => {
  const { draw, renderer, sys, targets, disposed } = fixture('high');
  for (let i = 0; i < 10; i++) {
    draw(2, 3);
    draw(2, 3);
    const before = renderer.draws;
    draw(3, 2); // same two keys, but the images are now needed over different footprints
    assert.equal(renderer.draws, before + 2);
    for (const d of [.2, .004, 0, -.004, -.2, 0]) draw(2 + d, 2 - d);
  }
  assert.equal(targets.size, 2);
  assert.equal(disposed.length, 0);
  sys._disposeInternals(); // one live and one parked when changing preset or leaving the map
  assert.deepEqual(new Set(disposed), targets);
  assert.equal(disposed.length, 2);
});

test('High shares its redraws across both M03 levels even when the eye stops moving', () => {
  const { draw, renderer, sys, targets } = fixture('high');
  const counts = [0, 0], last = [-1, -1];
  let frame = 0;
  renderer.render = (_, mirror) => {
    const k = Number((sys.camera.position.y + mirror.position.y) / 2 > 0);
    counts[k]++;
    last[k] = frame;
  };
  for (const pan of [0, .03, 0]) {
    counts.fill(0);
    for (let i = 0; i < 120; i++, frame++) {
      sys.camera.position.x += pan;
      sys.camera.updateMatrixWorld();
      draw(-.1, 5.8);
      assert.ok(last.every(f => frame - f < 4), 'neither image may freeze');
    }
    const n = pan ? 60 : frame === 120 ? 31 : 30;
    assert.deepEqual(counts, [n, n]);
    assert.equal(targets.size, 2);
  }
  counts.fill(0);
  for (let i = 0; i < 120; i++) draw(-.1, -.1);
  assert.deepEqual(counts, [61, 0], 'a merged level keeps its old single-target cadence');
});
