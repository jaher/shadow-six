import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { WaterSystem, WATER_QUALITY } from '../../src/art/water/index.js';

test('Medium lends the M03 mirror to the visible basin without thrashing at the edge', () => {
  const ortho = new THREE.OrthographicCamera(-8, 8, 5, -5, 1, 500);
  const lens = new THREE.PerspectiveCamera(44, 16 / 9, .08, 200);
  const targets = new Set();
  const renderer = {
    shadowMap: {}, getDrawingBufferSize: v => v.set(640, 360),
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {}, getRenderTarget: () => null,
    clear() {}, render() {}, setRenderTarget(rt) { if (rt) targets.add(rt); },
  };
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    renderer, opts: {}, Q: WATER_QUALITY.medium, reflections: new Map(), bodies: [],
    scene: new THREE.Scene(), waterScene: new THREE.Scene(), _mirrorReach: () => null,
    ripples: { setBodies() {} }, sea: { patch: 97 }, detail: { patch: 21 },
  });
  sys.shared = sys._sharedUniforms();
  function lake(x, level) {
    return sys.addBody({ type: 'lake', capture: false, bakeRes: 24, level,
      polygon: [[x, -12], [x + 8, -12], [x + 8, 12], [x, 12]] });
  }
  const river = lake(2, -.1), basin = lake(-12, 5.8);
  function check(cam, active) {
    sys.camera = cam;
    cam.updateMatrixWorld();
    sys._renderReflections();
    assert.equal(targets.size, 1);
    for (const b of [river, basin]) {
      const alpha = b.uniforms.reflEnabled.value;
      if (b === active && b === basin) assert.ok(alpha >= 0 && alpha <= 1);
      else assert.equal(alpha, Number(b === active));
      if (b === active) assert.ok(b.uniforms.reflTex.value === [...targets][0].texture);
      else assert.equal(b.uniforms.reflTex.value, null);
    }
  }
  function pan(x, active) {
    ortho.position.set(x, 30, 40); ortho.lookAt(x, 0, 0);
    check(ortho, active);
  }
  pan(0, river);
  pan(-10, basin);
  const held = basin.uniforms.reflEnabled.value;
  for (let i = 0; i < 4; i++) {
    pan(-10, basin);
    assert.equal(basin.uniforms.reflEnabled.value, held, 'steady boats and eye have steady brightness');
  }
  // Traverse the margin both ways without alternating between the two heights.
  for (const x of [-8.6, -8.7, -8.5]) pan(x, basin);
  pan(-8.2, river);
  for (const x of [-8.6, -8.7, -8.5]) pan(x, river);
  pan(-10, basin);
  // A large patch of reservoir can still be visible when the padded
  // river bounds leave the screen. Blend it against the same sky lookup.
  let alpha = 0;
  for (let step = 0; step < 80; step++) {
    pan(-8.9 - step * .1, basin);
    const next = basin.uniforms.reflEnabled.value;
    assert.ok(next >= alpha && next - alpha < .04, 'gradual reservoir handoff');
    alpha = next;
  }
  assert.equal(alpha, 1);
  lens.position.set(-6, 7, 0); lens.lookAt(-11, 5.8, 0);
  check(lens, basin); // the river is behind the eye
  lens.position.y = 1.1; lens.lookAt(-11, 5.8, 0);
  check(lens, null); // the eye is below the reservoir
  pan(0, river);
});
