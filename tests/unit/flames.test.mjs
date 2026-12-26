/**
 * Realistic sustained fire (art/realistic-flames; the user, 2026-11-08: "Don't touch the explosions but when things
 * are in flames, flames should look more realistic"). Headless: the explosions' own output is byte-identical to before
 * the change, and the fires they leave (and every other sustained fire) are BLAZE fires that scale with their fuel,
 * breathe, die down towards a known burn time and stay out of the ambient (capped) smoke layer.
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { RECIPES } from '../../src/render/vfx/effects.js';
import { MODE, ParticlePool } from '../../src/render/vfx/pool.js';
import { blazeLevel, blazePuff } from '../../src/render/vfx/blaze.js';
import { FX } from '../../src/render/fx.js';
import { makeMock, STREAM_CASES, caseKey } from './vfx-stream.mjs';

/** Stream hashes with tests/unit/vfx-stream.mjs: `blast` = everything a blast draws except its two lingering emitters,
 *  over 26 s; `flame` = those lingering emitters (explosion_large's residual ground fire and its aftermath column) over
 *  their first RESIDUAL_CUT = 2.5 s, after which the ground keeps burning as a sustained fire and the column carries on
 *  as a smooth plume (the user: "Make the smoke smoother in the fire after explosions, not just textures circling
 *  around"). Measured on master 994c1f780; its blast part equals master 9bae3a038's, before any of the fire work. */
const BEFORE = {
  explosion_large: ['359df742', '405b8586'], 'explosion_large {"scale":1.3}': ['c283a6c9', '2cf2d009'], explosion_small: ['8e2615df', '811c9dc5'],
  grenade: ['90ed1b8f', '811c9dc5'], barrel_explosion: ['f1146b00', '811c9dc5'], 'barrel_explosion {"chainFrom":{"x":13,"y":0,"z":23}}': ['1cd1623a', '811c9dc5'],
  'tanker_explosion {"yaw":0.4,"dur":1000000}': ['71b9e43b', 'c67d9398'],
  'fuel_tank_blast {"yaw":0.3,"dur":90,"scale":1.1,"size":[5,7],"h":2.7,"poolR":3.5,"smokeK":1.2}': ['1a9c7591', 'ef081ac9'],
};

test('flames: every explosion is byte-identical to before (particles, lights, haze, decals, debris, shake: 26 s; its lingering ground fire and column: 2.5 s)', () => {
  for (const [k, o] of STREAM_CASES) {
    const key = caseKey(k, o), [blast, flame] = BEFORE[key];
    assert.equal(makeMock(RECIPES).run(k, o, 26).blast, blast, `${key}: blast stream changed`);
    assert.equal(makeMock(RECIPES).run(k, o, 2.5).flame, flame, `${key}: residual tongues / column changed in the blast's first 2.5 s`);
  }
});

const volOf = (r) => r.emitted.filter((p) => p.mode === MODE.VOLUME);
test('flames: exactly one bed at each handover, including late mission ticks, and none after the burn', () => {
  const pool = new ParticlePool(2, new THREE.ShaderMaterial());
  const camera = new THREE.PerspectiveCamera(), wind = new THREE.Vector3();
  try {
    for (const burn of [20, 60]) {
      const m = makeMock(RECIPES);
      const vols = volOf(m.run('burning_wreck', { dur: 1e6, burn }, burn + 5, []));
      assert.equal(vols.length, burn / 4);
      assert.equal(m.emitters.length, 0, 'no runaway plume or embers after the burn');
      assert.equal(m.lights[0].dur, burn);
      assert.equal(m.haze[0].dur, burn);
      assert.ok(vols[0].fin > 0 && vols.slice(1).every((p) => p.fin === 0), 'only the first bed fades in');
      for (let tick = 0; tick < 60; tick++) {
        const start = 1200 + tick / 60;
        for (const p of vols) {
          pool.emit(start + p.t, p);
          pool.update(start + p.t, camera, wind);
          assert.equal(pool.liveCount, 1, `overlap at ${start + p.t}`);
        }
        pool.update(start + burn, camera, wind);
        assert.equal(pool.liveCount, 0);
      }
    }
  } finally { pool.dispose(); }
});

const boxH = (p) => p.s0 * p.aux; // the volume box height (1.6 × the flame height)
/** The burn level the VOLUME shader computes (shaders.js, mode 4) from the particle's curve (vx ramp, vy hold, vz burn). */
function glslLevel(fa, ramp, hold, bn) {
  let lv = Math.min(1, 0.25 + 0.75 * fa / Math.max(ramp, 1e-3));
  if (bn > 0) { const e1 = bn * 0.86, e0 = Math.min(hold, e1 - 1e-3);
    if (fa >= e1) lv *= Math.max(0.08, 0.12 - 0.04 * (fa - e1) / Math.max(bn - e1, 1e-3)); else if (fa > e0) lv *= 1 - 0.88 * ((fa - e0) / Math.max(e1 - e0, 1e-3)) ** 0.85; }
  return lv;
}

test('flames: a burning wreck is a raymarched VOLUME over its top, sized to the fuel, plus soot, embers, light and haze', () => {
  const truck = makeMock(RECIPES), r = truck.run('burning_wreck', { size: [2.2, 5.5], h: 1.9, dur: 1e6, yaw: 0.6 }, 9, []);
  const vols = volOf(r);
  assert.ok(vols.length >= 3 && vols.length <= 4, `one volume at a time, re-emitted every 4 s (${vols.length} in 9 s)`);
  for (const p of vols) {
    assert.ok(p.y <= 1.9 && p.y > 1.6 && Math.hypot(p.x - 10, p.z - 20) < 1e-6, 'on the wreck top (its foot a little into it)');
    assert.ok(!p.buoy && !p.wind && !p.noise, 'anchored: no drift, no curl');
    assert.ok(Math.abs(p.s0 - 2.2 * 0.42 * 1.2) < 1e-6 && Math.abs(p.stretch - (5.5 * 0.38) / (2.2 * 0.42)) < 1e-6 && p.rot === 0.6, 'the footprint box, turned with the wreck');
    assert.ok(!p.ambient, 'not ambient (fire smoke keeps its strength)');
  }
  const hTruck = boxH(vols[0]) / 1.6;
  assert.ok(hTruck > 2 && hTruck < 4.5, `truck flames ${hTruck.toFixed(2)} m`);
  const smoke = r.emitted.filter((p) => !p.hot && p.mode === MODE.SMOKE);
  assert.ok(smoke.length > 60 && smoke.every((p) => p.aux === 2 && p.rot === 0 && !p.ambient), 'one plume of unspun wisps (the chimney technique, full strength)');
  // not one flat colour (the user: "The smoke feel monochromatic add more nuanced texture"): dark grey, each wisp its own
  // value and a slight hue, with some lighter grey / steam in a wreck's smoke
  const dark = smoke.filter((p) => p.r < 0.15), val = dark.map((p) => p.r + p.g + p.b);
  assert.ok(dark.length > 0.75 * smoke.length && dark.length < smoke.length, `dark, some lighter (steam) wisps in it (${smoke.length - dark.length} of ${smoke.length})`);
  const hue = dark.map((p) => p.r / p.b);
  assert.ok(Math.max(...val) / Math.min(...val) > 1.3 && Math.max(...hue) / Math.min(...hue) > 1.06, 'each wisp its own value and tint');
  // they flow (the user: "Can we make the smoke flow in a smoother trajectory rather than multiple patches circling
  // around"): no curl offset in the shader (noise 0), and the way each leaves turns smoothly from one wisp to the next
  assert.ok(smoke.every((p) => p.noise === 0), 'no per-wisp swirl');
  // (a fifth of them are thin wisps that leave the column's edge on purpose: the median pair is two column wisps)
  const turn = smoke.slice(1).map((p, i) => Math.hypot(p.vx - smoke[i].vx, p.vz - smoke[i].vz)).sort((a, b) => a - b);
  assert.ok(turn[turn.length >> 1] < 0.16, `consecutive wisps leave on neighbouring paths (median turn ${turn[turn.length >> 1].toFixed(2)} m/s)`);
  const sway = smoke.map((p) => Math.hypot(p.vx - 1.6 * 0.25, p.vz - 0.6 * 0.25));
  assert.ok(Math.max(...sway) > 0.2, 'and the column meanders as a whole');
  assert.ok(!r.emitted.some((p) => !p.hot && p.mode === MODE.FIRE), 'no spinning hot puffs');
  assert.ok(r.emitted.some((p) => p.hot), 'embers');
  assert.equal(truck.lights.length, 1, 'one fire light'); assert.equal(truck.haze.length, 1, 'one heat source');
  const house = volOf(makeMock(RECIPES).run('burning_wreck', { size: [7.2, 7.2], h: 1.4, dur: 60, fuel: 'wood' }, 2, []));
  assert.ok(boxH(house[0]) / 1.6 > hTruck * 1.25, 'a building burns taller');
  assert.ok(house[0].s0 > vols[0].s0 * 2, 'and wider');
});

test('flames: the volume is handed over every 4 s in the same sim step (never a frame without, never two) and carries the fire age', () => {
  const r = makeMock(RECIPES).run('burning_wreck', { size: [2.2, 5.5], h: 1.9, dur: 1e6, burn: 20 }, 13, []);
  // (a particle exists from the sim step that emits it, p.t; the pool frees it at the first frame with t >= death)
  const vols = volOf(r).map((p) => ({ emitted: p.t, born: p.t + (p.dtOff ?? 0), death: p.t + (p.dtOff ?? 0) + p.life, age0: p.cool }));
  for (let t = 0.05; t < 13; t += 1 / 60) {
    const live = vols.filter((v) => v.emitted <= t + 1e-9 && t < v.death - 1e-9).length;
    assert.ok(live === 1, `${live} volumes live at ${t.toFixed(3)} s`);
  }
  for (const v of vols) assert.ok(Math.abs(v.age0 - v.emitted) < 1e-6, 'its fire age at emission');
});

test('flames: the fire breathes — its light pulses with the shader curve and follows the burn level the shader computes', () => {
  const m = makeMock(RECIPES), r = m.run('burning_wreck', { size: [2.2, 5.5], h: 1.9, dur: 1e6, burn: 20 }, 1, []);
  const q = m.lights[0], I = [];
  for (let a = 2; a < 6; a += 0.05) I.push(q.fn(a));
  const lo = Math.min(...I), hi = Math.max(...I);
  assert.ok(hi / lo > 1.4 && hi / lo < 2.6, `flicker ${lo.toFixed(1)}..${hi.toFixed(1)} cd`);
  const bright = q.fn(5), color = q.color.clone();
  assert.ok(q.fn(19.5) < 0.25 * bright, 'dimmer as it dies down');
  assert.ok(q.color.g < 0.5 * color.g && q.color.b < 0.5 * color.b, 'cast light fades to ember red');
  for (const t of [0, 1.3, 7.7]) assert.ok(Math.abs(blazePuff(t, 1, 2)) <= 1.0001, 'puff in [-1, 1]');
  const v = volOf(r)[0], lv = blazeLevel(1.5, 20, 0.65);
  for (let a = 0; a < 26; a += 0.25) assert.ok(Math.abs(glslLevel(a, v.vx, v.vy, v.vz) - lv(a)) < 1e-6, `shader level = CPU level at ${a} s`);
});

test('flames: with a known burn time the fire dies down — lower, redder, sootier — then smoulders', () => {
  const lv = blazeLevel(1.5, 20);
  assert.ok(lv(0) < 0.3 && lv(2) === 1 && lv(10) === 1, 'catches, then burns');
  assert.ok(lv(15) < 0.8 && lv(17.5) <= 0.125 && lv(20) <= 0.081 && lv(25) >= 0.079, 'dies down to a smoulder, smoulders on');
  const r = makeMock(RECIPES).run('burning_wreck', { size: [2.2, 5.5], h: 1.9, dur: 1e6, burn: 20 }, 20, []);
  const col = (a, b) => r.emitted.filter((p) => p.mode === MODE.SMOKE && p.aux === 2 && p.t > a && p.t <= b).length / (b - a);
  assert.ok(col(17, 20) < 0.85 * col(3, 9) && col(17, 20) > 0.5 * col(3, 9), 'the plume thins less than the flames');
  const vy = (a, b) => { const q = r.emitted.filter((p) => p.mode === MODE.SMOKE && p.aux === 2 && p.t > a && p.t <= b); return q.reduce((s2, p) => s2 + p.vy, 0) / q.length; };
  assert.ok(vy(17, 20) < vy(3, 9), 'and rises slower from a dying fire');
});

test('flames: every sustained fire has its volume, none of it ambient; a blast\'s tanker wreck can be stopped', () => {
  for (const [k, o, n] of [['fuel_pool_fire', { radius: 1.5, dur: 10 }, 1], ['fuel_tank_fire', { size: [5, 7], h: 2.7, dur: 90 }, 2], ['fire_small', { dur: 30 }, 1]]) {
    const r = makeMock(RECIPES).run(k, o, 3, []);
    assert.equal(volOf(r).length, n, `${k}: ${n} volume(s)`);
    assert.ok(!r.emitted.some((p) => p.ambient), `${k}: not ambient`);
  }
  const m = makeMock(RECIPES), r = m.run('tanker_explosion', { yaw: 0.4, dur: 1e6, burn: 20 }, 3, ['fuel_pool_fire', 'burning_wreck']);
  assert.ok(m.handle?.stop, 'tanker returns a handle');
  const wreck = () => volOf(r).filter((p) => p.tag === 'fire' && p.y > 1).length; // (the drums' spills burn on the ground)
  assert.equal(wreck(), 1, 'the wreck burns from 1.5 s');
  m.handle.stop();
  for (let s = 0; s < 600; s++) m.step();
  assert.equal(wreck(), 1, 'its wreck stops (no new volume)');
});

test('flames: the ground under a bomb keeps burning — its own tongues for 2.5 s, then a volume dying away', () => {
  const r = makeMock(RECIPES).run('explosion_large', {}, 12, ['_residual_fire']);
  const v = volOf(r);
  assert.ok(v.length >= 3 && v[0].t >= 2.5 - 1e-6, 'from 2.5 s, re-emitted');
  assert.ok(v.every((p) => p.tag === 'fire'), 'its own recipe (_residual_fire)');
  assert.ok(glslLevel(10, v[0].vx, v[0].vy, v[0].vz) < 0.6 && glslLevel(14, v[0].vx, v[0].vy, v[0].vz) < 0.15, 'dying away');
});

test('flames: the tanker ignites late but the last bed ends at fire-off', () => {
  const m = makeMock(RECIPES);
  const r = m.run('tanker_explosion', { h: 0.1, dur: 1e6, burn: 20 }, 23, ['burning_wreck']);
  const beds = volOf(r).filter((p) => p.tag === 'fire');
  assert.equal(beds.length, 5);
  assert.ok(Math.abs(beds[0].t - 1.5) < 1e-6 && beds[0].y < 0);
  assert.equal(beds[0].vz, 18.5);
  const last = beds.at(-1);
  assert.ok(Math.abs(last.t + last.life - 20) < 1e-5);
});

test('flames: the cooled wreck keeps a fading thread of smoke close to the ground', () => {
  const r = makeMock(RECIPES).run('smoke_column', { smoulder: true, dur: 120 }, 120, []);
  const wisps = r.emitted;
  const average = (ps, k) => ps.reduce((s, p) => s + p[k], 0) / ps.length;
  assert.ok(wisps.length > 400 && wisps.every((p) => p.mode === MODE.SMOKE && p.aux === 2));
  for (const k of ['op', 'vy']) assert.ok(average(wisps.slice(-40), k) < 0.8 * average(wisps.slice(0, 40), k), k);
});

test('flames: the smoke a fire or blast leaves is a smooth plume, never spinning sprites', () => {
  // the smouldering columns (wrecks after their burn, buildings, bunkers, M16's ruin) and explosion_large's column after the blast
  const col = makeMock(RECIPES).run('smoke_column', { color: 'black', rate: 1.8, scale: 1, op: 0.6 }, 6, []);
  assert.ok(col.emitted.length > 18 && col.emitted.every((p) => p.mode === MODE.SMOKE && p.aux === 2 && p.rot === 0 && !p.ambient), 'smoke_column: unspun plume wisps');
  const amb = makeMock(RECIPES).run('smoke_column', { ambient: true }, 3, []);
  assert.ok(amb.emitted.every((p) => p.ambient), 'smoke_column {ambient}: still the capped ambient layer');
  const bl = makeMock(RECIPES).run('explosion_large', {}, 12);
  const plumeW = bl.emitted.filter((p) => p.tag === 'fire' && p.mode === MODE.SMOKE && p.aux === 2);
  assert.ok(plumeW.length > 40 && plumeW.every((p) => p.t >= 2.5 - 1e-6 && p.rot === 0), 'the blast column carries on as a plume from 2.5 s');
  assert.ok(!bl.emitted.some((p) => p.tag === 'flame' && p.t > 2.5 + 1e-6), 'the old column emits nothing after 2.5 s (it only draws)');
});

test('flames: a dying fire\'s plume grows fainter, not sparser (no dark dots); smouldering debris adds no dots after the blast', () => {
  // (the orchestrator's review of M8's store: small dark round blobs between the rack fires — a dying spill's plume thinned
  // into separate wisps, and the torn drums' smouldering puffs stamped on the ground)
  const r = makeMock(RECIPES).run('burning_wreck', { size: [2.2, 5.5], h: 1.9, dur: 20 }, 20, []);
  const w = (t0, t1) => r.emitted.filter((p) => p.mode === MODE.SMOKE && p.aux === 2 && p.t >= t0 && p.t < t1);
  const early = w(2, 5), late = w(17, 20), mop = (a) => a.reduce((s, p) => s + p.op, 0) / a.length;
  assert.ok(late.length >= 0.75 * early.length, `the smouldering fire's plume keeps its wisps (${late.length} vs ${early.length} in 3 s)`);
  assert.ok(mop(late) < 0.6 * mop(early), 'and fades instead');
  // a resting, still-burning piece: its smoke puffs within the blast's first 2.5 s as ever, none after — with the same
  // draws from the trail stream (shared by every blast's debris), so every other trail is unchanged
  const trail = (age) => {
    let n = 0, st = 12345; const out = [];
    const vfx = { quality: { density: 1 }, emit: (p) => out.push(p), _trailRng: () => { n++; st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; } };
    RECIPES._trail(vfx, { p: new THREE.Vector3(1, 0.2, 2), burn: 10, age, acc: 0 }, 3, true);
    return { n, smoke: out.filter((p) => p.mode === MODE.SMOKE).length, flame: out.filter((p) => p.mode === MODE.FLAME).length };
  };
  const a = trail(1), b = trail(3);
  assert.ok(a.smoke > 0 && b.smoke === 0 && b.flame > 0, `smoke puffs only in the blast's window (${a.smoke} → ${b.smoke}), the piece still licks`);
  assert.equal(b.n, a.n, 'the same trail-stream draws');
});

test('flames: fires close together share one plume — a rack and the drums burning round it put up one column', () => {
  const wisps = (drumAt) => {
    const m = makeMock(RECIPES), A = new THREE.Vector3(10, 0, 20);
    RECIPES.fuel_pool_fire(m, A, { radius: 1.6, dur: 45, smokeK: 1.1 }, m.rand(3)); // (M8's rack: fx.js)
    if (drumAt) RECIPES.fuel_pool_fire(m, new THREE.Vector3(10 + drumAt, 0, 20), { radius: 1.1, dur: 10, smokeK: 0.6 }, m.rand(4)); // a chained drum's spill
    for (let s = 0; s < 6 * 60; s++) m.step();
    const w = m.emitted.filter((p) => p.mode === MODE.SMOKE && p.aux === 2);
    return { n: w.length, nearDrum: w.filter((p) => drumAt && Math.abs(p.x - (10 + drumAt)) < Math.abs(p.x - 10)).length };
  };
  const alone = wisps(0), near = wisps(3), far = wisps(12);
  assert.ok(far.nearDrum > 0.2 * far.n, 'a drum burning 12 m off has its own plume');
  assert.ok(near.nearDrum < 0.05 * near.n, `a drum 3 m off feeds the rack's plume (${near.nearDrum} of ${near.n} wisps by the drum)`);
  assert.ok(near.n > alone.n * 1.15 && near.n < far.n, `which grows denser while it burns (${alone.n} → ${near.n}; apart: ${far.n})`);
});

test('flames: game wiring — wreck burn time, bounded legacy fires, spills as pool fires', () => {
  const subs = new Map(), world = { mission: { theater: 'snow' }, game: { options: {} }, listen(ev, fn) { if (!subs.has(ev)) subs.set(ev, []); subs.get(ev).push(fn); return () => {}; } };
  const fx = new FX(world, null);
  fx.spawn('fire', 1, 2, { life: 4 }); fx.spawn('smoke', 1, 2, { life: 7 });
  assert.equal(fx.items[0].kind, 'fire_small'); assert.equal(fx.items[0].opts.dur, 4, 'M16 ruin: a 4 s tongue, not a fire for the rest of the mission');
  assert.equal(fx.items[1].opts.dur, 7, 'and a 7 s plume');
  fx.spawn('fire', 3, 4, { r: 4.5, duration: 120 });
  assert.equal(fx.items[2].kind, 'fuel_pool_fire', 'M18 spill: a pool fire');
  assert.ok(fx.items[2].opts.radius === 4.5 && fx.items[2].opts.dur === 120, 'its size and burn');
  const v = { def: { size: [6, 2.4] }, x: 5, z: 5, heading: 0, model: null };
  fx.onVehicleDestroyed({ vehicle: v });
  const w = fx.items.find((i) => i.kind === 'burning_wreck');
  assert.ok(w && w.opts.burn === 20, `vehicle wreck dies down with the game burn (${w?.opts.burn})`);
  assert.ok(new THREE.Vector3().isVector3);
});
