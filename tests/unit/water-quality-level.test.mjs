import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { WaterSystem, WATER_QUALITY, waterBodiesFromGrid } from '../../src/art/water/index.js';
import { buildWater, DRAIN_S, drainedLevel, RESERVOIR_DRAWDOWN, WATER_LEVEL } from '../../src/art/water.js';
import { T } from '../../src/world/grid.js';

// Real grid split, adapter, CPU bed bake, geometry, uniforms and quality changes.
// Omit only GPU setup, bed readback and the draw call.
test('live quality changes keep an in-progress or settled reservoir drawdown', () => {
  const grid = { cols: 24, rows: 16, cell: .5, terrain: new Uint8Array(24 * 16).fill(T.WATER) };
  const mission = { terrain: [{ type: 'poly', level: 5.8, drainOn: 'dam', points: [[6,0],[12,0],[12,8],[6,8]] }] };
  const R = { presetName: 'high', renderer: {} }, handlers = {};
  const world = { listen(ev, fn) { handlers[ev] = fn; } };
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    opts: {}, qualityName: 'high', Q: WATER_QUALITY.high, bodies: [], waterScene: new THREE.Scene(),
    sea: { patch: 97 }, detail: { patch: 21 }, _capture: () => null, update() {},
    _build() {
      this.reflections = new Map();
      this.detailOcean = { dispose() {} };
      this.ripples = { setBodies() {}, dispose() {} };
      this.Q = { ...this.Q, bodyRes: 24 };
    },
  });
  sys.shared = sys._sharedUniforms();
  sys._build();
  const water = buildWater(R, world, grid, mission, 'snow', { module: { createWater: () => sys, waterBodiesFromGrid } });
  const bodies = sys.bodies, d = water.drains[0], i = bodies.indexOf(d.body);
  assert.equal(bodies.length, 2);
  assert.ok(i >= 0);
  const initial = bodies.slice();
  handlers['structure:destroyed']({ id: 'dam' });
  let t = 0;
  for (const [dt, preset] of [[8, 'high'], [0, 'low'], [7, 'medium'], [8, 'ultra'], [19, 'high'], [1, 'low']]) {
    const mesh = d.body.mesh;
    let disposed = 0;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    const change = preset !== R.presetName;
    R.presetName = preset;
    water.frame(dt);
    t = Math.min(DRAIN_S, t + dt);
    const y = drainedLevel(5.8, 5.8 - RESERVOIR_DRAWDOWN, t / DRAIN_S);
    assert.equal(sys.qualityName, preset);
    assert.equal(water.levelAt(3, 4), WATER_LEVEL);
    assert.equal(water.levelAt(9, 4), y);
    assert.equal(disposed, Number(change));
    assert.equal(sys.waterScene.children.length, 2);
    assert.ok(bodies === sys.bodies && d.body === sys.bodies[i]);
    assert.ok(initial.every((b, k) => b === water.bodies[k] && b === sys.bodies[k]));
    const b = d.body;
    assert.ok(b.mesh.parent === sys.waterScene);
    assert.equal(b.o.level, 5.8);
    assert.equal(b.uniforms.level.value, y);
    assert.ok(Math.abs(b.mesh.geometry.attributes.position.getY(0) + b.mesh.position.y - y) < 1e-5);
  }
});
