import { Vector3, Scene } from 'three';
import { test, assert } from './lib.mjs';
import { MODE } from '../../src/render/vfx/pool.js';
import { addBlastCloud } from '../../src/render/vfx/blast.js';
import { Debris } from '../../src/render/vfx/debris.js';

function explosion(kind, opts = {}, density = 1) {
  const gas = [], sparks = [], chunks = [], lights = [], times = [];
  const v = {
    time: 1.4, n: n => Math.round(n * density),
    rand(seed) { assert.ok(Number.isInteger(seed), 'independent seed'); return () => 0.5; },
    emit(p) { (p.hot ? sparks : gas).push(p); },
    light(l) { lights.push(l); },
    at(t, fn) { times.push(t); fn(); },
    debris: { add(c) { chunks.push(c); return c; } },
  };
  const pos = new Vector3(24, 3, 12);
  addBlastCloud(v, kind, pos, opts);
  assert.deepEqual(pos.toArray(), [24, 3, 12]);
  return { gas, sparks, chunks, lights, times };
}

test('Blast gas and cooling light are bounded and independent of the recipe random stream', () => {
  for (const kind of ['explosion_small', 'explosion_large', 'grenade', 'barrel_explosion', 'fuel_tank_blast', 'tanker_explosion']) {
    const { gas, lights, times } = explosion(kind);
    assert.equal(gas.length, 1);
    assert.equal(gas[0].mode, MODE.BURST);
    assert.ok(gas[0].s0 > 0 && gas[0].s1 > gas[0].s0 && gas[0].y > 3);
    assert.equal(lights.length, 1);
    const l = lights[0];
    assert.ok(gas[0].life > l.dur && l.dur > gas[0].temp);
    const peak = l.fn(0.06), initial = l.color.g;
    assert.ok(l.fn(l.dur) < peak * 0.1 && l.color.g < initial);
    assert.ok(times.length === 1 && times[0] > 0);
  }
  assert.deepEqual(explosion('burning_wreck').gas, []);
  assert.deepEqual(explosion('water_splash').lights, []);
});

test('Snow, masonry, mines, hulls and fuel have distinct ejecta and burn times', () => {
  const snow = explosion('explosion_small', { surface: 'snow' });
  const masonry = explosion('explosion_small', { surface: 'stone' });
  const hull = explosion('explosion_small', { hull: true });
  const fuel = explosion('barrel_explosion');
  const chain = explosion('barrel_explosion', { chainFrom: new Vector3() });
  const mine = explosion('grenade', { mine: true });
  assert.ok(snow.gas[0].b > masonry.gas[0].b && snow.chunks[0].color.b > masonry.chunks[0].color.b);
  assert.ok(hull.gas[0].temp > masonry.gas[0].temp && fuel.gas[0].temp > mine.gas[0].temp);
  assert.ok(chain.gas[0].s1 < fuel.gas[0].s1);
  assert.ok(hull.chunks.some(c => c.sheet) && !mine.chunks.some(c => c.sheet));
  assert.ok(hull.sparks.length && hull.sparks.every(p => p.buoy < 0));
  const low = explosion('explosion_small', { hull: true }, 0.55);
  assert.deepEqual(low.gas, hull.gas);
  assert.ok(low.chunks.length < hull.chunks.length && low.sparks.length < hull.sparks.length);
});

test('Ejecta share a smooth indexed mesh and remain within the debris budget', () => {
  const scene = new Scene(), debris = new Debris(scene, 8);
  const { chunks } = explosion('explosion_small', { hull: true });
  for (const chunk of chunks) debris.add(chunk);
  debris.step(1 / 60);
  assert.equal(debris.mesh.count, 8);
  const g = debris.mesh.geometry;
  assert.equal(g.attributes.position.count, 42);
  for (let i = 0; i < g.attributes.normal.count; i++) {
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(g.attributes.normal, i).length() - 1) < 1e-5);
  }
  debris.dispose();
  assert.equal(scene.children.length, 0);
});
