/** VFX integration (docs/vfx-pipeline.md §6.2): game events → library kinds, headless (no WebGL: mapped + logged). */
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { test } from './lib.mjs';
import { FX } from '../../src/render/fx.js';
import { RECIPES } from '../../src/render/vfx/effects.js';
import { VFX_QUALITY } from '../../src/render/vfx/index.js';
import { HOT } from '../../src/render/vfx/pool.js';

function mini(options = { blood: true, censored: false }) {
  const subs = new Map();
  const world = {
    mission: { theater: 'snow' }, game: { options },
    listen(ev, fn) { if (!subs.has(ev)) subs.set(ev, []); subs.get(ev).push(fn); return () => subs.set(ev, subs.get(ev).filter((f) => f !== fn)); },
    emit(ev, e) { for (const f of subs.get(ev) || []) f(e); },
  };
  const fx = new FX(world, null);
  const kinds = (from = 0) => fx.items.slice(from).map((r) => r.kind);
  return { world, fx, kinds, subs };
}

test('vfx: the library ships the 19 effect kinds (+2 wind kinds, step 4w; +2 bodies kinds, 4x/4y; +2 fuel-tank kinds, +1 close hit) and per-preset budgets', () => {
  const kinds = Object.keys(RECIPES).filter((k) => !k.startsWith('_'));
  assert.equal(kinds.length, 26, kinds.join(','));
  for (const k of ['snow_puff', 'dust_devil', 'fuel_tank_blast', 'fuel_tank_fire']) assert.ok(kinds.includes(k), k);
  for (const k of ['explosion_large', 'explosion_small', 'grenade', 'barrel_explosion', 'tanker_explosion', 'burning_wreck', 'fuel_pool_fire',
    'fire_small', 'smoke_column', 'chimney_smoke', 'smoke_puff', 'muzzle_flash', 'tracer', 'dust_kick', 'vehicle_dust_trail', 'mud_spray',
    'water_splash', 'round_hit', 'blood_puff', 'blood_cloud', 'sparks', 'glass_shards']) assert.ok(kinds.includes(k), k);
  assert.deepEqual(Object.keys(VFX_QUALITY), ['low', 'medium', 'high', 'ultra']);
  assert.ok(VFX_QUALITY.low.haze === false && VFX_QUALITY.high.haze, 'heat haze from medium up');
});

test('vfx: explosion classes map to bombs / shells / grenades / drums (chain look) / structures / fuel tanks', () => {
  const { world, fx, kinds } = mini();
  world.emit('explosion', { x: 10, z: 10, radius: 6.75, kind: 'bomb' });
  world.emit('explosion', { x: 30, z: 10, radius: 4.5, kind: 'shell' });
  world.emit('explosion', { x: 50, z: 10, radius: 6.75, kind: 'grenade' });
  assert.deepEqual(kinds(), ['explosion_large', 'explosion_small', 'grenade']);
  const drumA = { interactKind: 'barrel' }, drumB = { interactKind: 'barrel' };
  world.emit('explosion', { x: 70, z: 10, radius: 6.75, kind: 'barrel', source: drumA });
  fx.update(0.2);
  world.emit('explosion', { x: 73, z: 11, radius: 6.75, kind: 'barrel', source: drumB });
  const drums = fx.items.filter((r) => r.kind === 'barrel_explosion');
  assert.equal(drums.length, 2);
  assert.ok(!drums[0].opts.chainFrom && drums[1].opts.chainFrom, 'the chained drum gets the chainFrom look');
  let n = fx.items.length;
  world.emit('explosion', { x: 90, z: 40, radius: 4, kind: 'structure', source: { structure: { type: 'fueltank', r: 2 } } });
  // fuel-tank structures: fireballs along the shell, then licking tongues from the rupture + pool (docs/fuel-tanks.md)
  assert.deepEqual(kinds(n), ['fuel_tank_blast']);
  n = fx.items.length;
  world.emit('explosion', { x: 90, z: 60, radius: 8, kind: 'structure', source: { structure: { type: 'barracks', w: 10, d: 6, h: 4 } } });
  assert.deepEqual(kinds(n), ['explosion_large', 'burning_wreck']);
  const fire = fx.items[n + 1].opts;
  assert.ok(fire.h < 0.15 && fire.roof === 4 && fire.dur === 60, 'fire rooted in the ruin, height set by the roof');
  n = fx.items.length;
  world.emit('explosion', { x: 10, z: 35, radius: 7, kind: 'structure', source: { structure: { type: 'bridge' } } });
  assert.deepEqual(kinds(n), ['explosion_large'], 'no building fire on a collapsed bridge');
  // concrete bunkers (M3 review: no blazing black hulk): the blast at the charge inside, a small fire in the doorway,
  // a smoke column out of the caved-in roof
  n = fx.items.length;
  world.emit('explosion', { x: 90, z: 60, radius: 8, kind: 'structure', source: { structure: { type: 'bunker', w: 5, d: 5, h: 2, entry: { path: [[93, 57], [92, 58]], charge: [91, 59] } } } });
  assert.deepEqual(kinds(n), ['explosion_large', 'fire_small', 'smoke_column']);
  assert.deepEqual([fx.items[n].x, fx.items[n].z], [91, 59], 'the blast goes up at the charge inside');
  assert.deepEqual([fx.items[n + 1].x, fx.items[n + 1].z], [92, 58], 'the fire is in the doorway');
  fx.dispose();
});

test('vfx: blast, sustained fuel and smoke share the raised floor of a plateau building', () => {
  const { world, fx, kinds } = mini();
  const root = new Object3D(), object3d = new Object3D();
  root.position.y = 6;
  root.add(object3d);
  let callback;
  fx.vfx = {
    spawn: () => null,
    at(delay, fn) { assert.equal(delay, 60); callback = fn; },
  };
  const source = { object3d, params: { structure: { type: 'barracks', w: 9, d: 8, h: 7 } } };
  world.emit('explosion', { x: 84.5, z: 17.5, radius: 9, kind: 'structure', source });
  callback();
  assert.deepEqual(kinds(), ['explosion_large', 'burning_wreck', 'smoke_column']);
  assert.deepEqual(fx.items.map((r) => r.opts.y), [6, 6, 6.4]);
  fx.vfx = null;
  fx.dispose();
});

test('vfx: a burning chassis stays on the deck when its smoke socket overhangs the water', () => {
  const { world, fx, kinds } = mini();
  world.groundY = (x) => x > 20 ? 0 : 0.5;
  const model = { wreckEmitter: () => ({ x: 22, z: 20 }) };
  world.emit('vehicle:destroyed', { vehicle: { x: 20, y: 3, z: 20, model, def: { size: [6, 2.4] } } });
  assert.deepEqual(fx.items.map((r) => r.opts.y), [3.5, 3.5]);
  assert.ok(fx.items[1].x > 20 && fx.items[1].opts.h < 0.15);
  for (let i = 0; i < 2; i++) world.emit('fire', { x: 20, z: 20, on: false });
  assert.deepEqual(kinds(2), ['smoke_column']);
  assert.ok(fx.items[2].opts.y > 3.5 && fx.items[2].opts.y < 4.5);
  fx.dispose();
});

test('vfx: destroyed vehicles burn (wreck until the game fire goes out, then smoke); hull blasts are not drawn twice', () => {
  const { world, fx, kinds } = mini();
  const truck = { x: 20, z: 20, heading: 0.5, def: { kind: 'land', size: [6, 2.4] } };
  world.emit('vehicle:destroyed', { vehicle: truck });
  world.emit('explosion', { x: 20, z: 20, radius: 9, kind: 'vehicle' });
  assert.deepEqual(kinds(), ['explosion_small', 'burning_wreck']);
  const wreck = fx.items[1].opts;
  assert.deepEqual(wreck.size, [2.4, 6]);
  assert.ok(Math.abs(wreck.yaw - (Math.PI / 2 - 0.5)) < 1e-9, 'wreck footprint follows the hull heading');
  let n = fx.items.length;
  world.emit('fire', { x: 20, z: 20, on: false });
  assert.deepEqual(kinds(n), ['smoke_column'], 'smouldering wreck after the fire');
  n = fx.items.length;
  const tanker = { x: 60, z: 20, heading: 0, def: { kind: 'land', size: [6, 2.4], tanker: true } };
  world.emit('vehicle:destroyed', { vehicle: tanker });
  world.emit('explosion', { x: 60, z: 20, radius: 9, kind: 'vehicle' });
  world.emit('explosion', { x: 60, z: 20, radius: 6.75, kind: 'barrel', source: null });
  assert.deepEqual(kinds(n), ['tanker_explosion'], 'tanker: one tanker explosion (the vehicle + silent barrel blasts are folded in)');
  fx.update(0.5);
  n = fx.items.length;
  world.emit('explosion', { x: 60, z: 20, radius: 9, kind: 'vehicle' });
  assert.deepEqual(kinds(n), ['explosion_small'], 'a later blast at the same spot is drawn again');
  fx.dispose();
});

test('vfx: shots → weapon-sized muzzle flash + impact (blood / sparks / dust); blood respects the options', () => {
  const { world, fx, kinds } = mini();
  const soldier = { kind: 'enemy', x: 20, z: 0 };
  world.emit('shot', { from: { x: 0, z: 0 }, to: { x: 20, z: 0 }, shooter: { kind: 'commando' }, target: soldier, hit: true, weapon: 'rifle' });
  assert.deepEqual(kinds(), ['muzzle_flash', 'blood_puff']);
  assert.equal(fx.items[0].opts.weapon, 'rifle');
  assert.ok(Math.abs(fx.items[0].opts.dir.x - 1) < 0.01, 'flash aligned to the target');
  let n = fx.items.length;
  world.emit('shot', { from: { x: 0, z: 0 }, to: { x: 5, z: 5 }, shooter: { kind: 'vehicle' }, target: { kind: 'vehicle' }, hit: true, weapon: 'tankMg' });
  assert.deepEqual(kinds(n), ['muzzle_flash', 'sparks']);
  assert.equal(fx.items[n].opts.weapon, 'mg');
  n = fx.items.length;
  world.emit('shot', { from: { x: 0, z: 0 }, to: { x: 5, z: 5 }, shooter: {}, target: null, hit: false, weapon: 'luger' });
  assert.deepEqual(kinds(n), ['muzzle_flash', 'dust_kick']);
  assert.equal(fx.items[n].opts.weapon, 'pistol');
  n = fx.items.length;
  world.emit('shot', { from: { x: 0, z: 0 }, to: { x: 1, z: 0 }, target: soldier, hit: true, weapon: 'knife' });
  assert.equal(fx.items.length, n, 'no flash for the knife');
  fx.dispose();
  const c = mini({ blood: true, censored: true });
  c.world.emit('shot', { from: { x: 0, z: 0 }, to: { x: 20, z: 0 }, target: soldier, hit: true, weapon: 'rifle' });
  c.world.emit('unit:killed', { unit: soldier, cause: 'knife' });
  c.world.emit('hit', { x: 20, z: 0, surface: 'flesh', target: soldier, weapon: 'knife' });
  assert.deepEqual(c.kinds(), ['muzzle_flash'], 'censored: no blood at all');
  c.fx.dispose();
});

test('vfx: one trace reaches the exact 3D hit, with a longer wake for a sniper than a burst', () => {
  const pos = new Vector3(10, 2, -3), to = new Vector3(22, 5, 1);
  const particles = [], vfx = { emit: (p) => particles.push(p) };
  for (const weapon of ['sniper', 'rifle', 'mg', 'smg', 'pistol']) RECIPES.tracer(vfx, pos, { weapon, to }, () => 0.5);
  RECIPES.tracer(vfx, pos, { to: pos }, () => 0.5);
  assert.equal(particles.length, 5);
  let prev = null;
  for (const p of particles) {
    assert.ok(p.hot && p.mode === HOT.TRACER);
    assert.deepEqual([p.x, p.y, p.z], pos.toArray());
    assert.deepEqual([p.x + p.vx, p.y + p.vy, p.z + p.vz], to.toArray());
    assert.equal(p.s0, 13 / 260);
    assert.equal(p.life, p.s0 + p.s1);
    if (prev) assert.ok(prev.s1 > p.s1 && prev.op > p.op);
    else assert.ok(p.s1 >= 0.5 && p.s1 <= 1.5);
    prev = p;
  }
});

test('vfx: a raised shot uses the final muzzle pose, original clock and a bounded shoulder recoil', () => {
  const { world, fx, kinds } = mini();
  const socket = new Object3D();
  const shooter = { kind: 'commando', x: 6, y: 8, z: 2,
    model: { anim: 'shoot', real: { weaponName: () => 'no4_sniper', getSocket: () => socket } } };
  world.groundY = () => 0.25;
  world.game.cameraController = { shoulder: { unit: shooter, mix: 1 } };
  let delay, impact;
  fx.vfx = { time: 0, shake: 0, ambient: { entities: [], cones: [] }, frame() {}, spawn() {}, dispose() {},
    at(d, fn) { delay = d; impact = fn; } };
  world.emit('shot', { shooter, weapon: 'sniperRifle', hit: true, target: { kind: 'enemy', y: 11 }, to: { x: 19, z: 6 } });
  socket.position.set(7, 9.65, 2);
  fx.time = fx.vfx.time = 0.04;
  fx.frame();
  const [{ x, z, opts, t }] = fx.items;
  assert.deepEqual([x, opts.y, z, t, opts.weapon], [7, 9.65, 2, 0, 'sniper']);
  assert.deepEqual(opts.to, { x: 19, y: 12.65, z: 6 });
  assert.equal(fx.vfx.time, 0.04);
  assert.equal(delay, 13 / 260);
  assert.deepEqual(kinds(), ['muzzle_flash']);
  impact();
  fx.frame();
  assert.deepEqual(kinds(), ['muzzle_flash', 'blood_puff']);
  assert.ok(fx.shakeOffset().y > 0 && fx.shakeOffset().y < 0.01);
  world.game.options.reducedMotion = true;
  assert.equal(fx.shakeOffset(), null);
  world.game.options.reducedMotion = false;
  fx.time = 0.21;
  assert.equal(fx.shakeOffset(), null);
  fx.dispose();
});

test('vfx: enemy weapon-local muzzles transform with the gun and keep their bind coordinates', () => {
  const { world, fx } = mini();
  const weapon = new Object3D(), point = new Vector3(0, 0, 0.75);
  weapon.position.set(10, 1.23, 22);
  weapon.rotation.y = Math.PI / 2;
  const real = { inner: { weapon }, weaponName: () => 'kar98k', getSocket: () => point };
  const shooter = { kind: 'enemy', x: 10, z: 22, model: { real } };
  world.emit('shot', { shooter, weapon: 'rifle', to: { x: 35, z: 22 } });
  const { x, z, opts } = fx.items[0];
  assert.deepEqual([x, opts.y, z], [10.75, 1.23, 22]);
  assert.deepEqual(point.toArray(), [0, 0, 0.75]);
  fx.dispose();
});

test('vfx: kills bleed unless bloodless (syringe, explosion) or blood is off; camera shake off headless / reduced motion', () => {
  const { world, fx, kinds } = mini();
  world.emit('unit:killed', { unit: { kind: 'enemy', x: 1, z: 1 }, cause: 'knife' });
  world.emit('unit:killed', { unit: { kind: 'enemy', x: 1, z: 1 }, cause: 'syringe' });
  world.emit('unit:killed', { unit: { kind: 'enemy', x: 1, z: 1 }, cause: 'explosion' });
  assert.deepEqual(kinds(), ['blood_puff']);
  assert.equal(fx.shakeOffset(), null);
  fx.dispose();
  const off = mini({ blood: false });
  off.world.emit('unit:killed', { unit: { kind: 'enemy', x: 1, z: 1 }, cause: 'knife' });
  assert.equal(off.fx.items.length, 0);
  off.fx.dispose();
  assert.equal([...off.subs.values()].flat().length, 0, 'dispose unsubscribes every event');
});

test('vfx: a knife contact has one owner, with a fallback when the body layer is absent', () => {
  const { world, fx, kinds } = mini();
  const target = { kind: 'enemy', x: 2, z: 3 };
  const hit = { x: 2.4, z: 3, surface: 'flesh', target, weapon: 'knife' };
  world.blood = { on: true };
  world.emit('unit:killed', { unit: target, cause: 'knife' });
  world.emit('hit', hit);
  assert.deepEqual(kinds(), []);
  world.emit('hit', { ...hit, weapon: 'harpoon' });
  assert.deepEqual(kinds(), ['blood_puff']);
  world.blood = null;
  world.emit('hit', hit);
  assert.deepEqual(kinds(), ['blood_puff', 'blood_puff']);
  fx.dispose();
});

test('vfx: a round reaching the eye actor uses a compact cloth hit at arrival, never a cloud over his hands', () => {
  const { world, fx, kinds } = mini();
  const actor = { kind:'commando', x:7, z:16 };
  const view = { unit:actor, eye:0 };
  world.game.cameraController = { shoulder:view };
  let arrival;
  fx.vfx = { spawn:() => null, at(t, fn) { assert.ok(t>0); arrival=fn; } };
  const shot = { from:{x:7,z:0}, to:{x:7,z:16}, target:actor, hit:true, weapon:'rifle' };
  world.emit('shot', shot);
  assert.deepEqual(kinds(), ['muzzle_flash']);
  view.eye=1;
  arrival();
  const p = fx.items.at(-1);
  assert.equal(p.kind,'round_hit');
  assert.equal(p.opts.body.z,16);
  assert.ok(p.opts.normal.z<-.95);
  world.game.options.censored=true;
  world.emit('shot', shot); arrival();
  assert.equal(fx.items.at(-1).opts.body,null);
  view.eye=0;
  world.game.options.censored=false;
  world.emit('shot', shot); arrival();
  assert.equal(fx.items.at(-1).kind,'blood_puff');
  fx.vfx=null;
  fx.dispose();
});
