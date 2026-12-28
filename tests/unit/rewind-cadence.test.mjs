/** In-place video jumps must reproduce the tick-zero map and weapon state. */
import { Group } from 'three';
import { test, assert } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { Game } from '../../src/game.js';
import { snapshot } from '../../src/save.js';
import { startKey } from '../../src/debug/solution-orders.js';
import { Barrel, createPickup, Interactable } from '../../src/entities/interactables.js';
import { ABILITIES } from '../../src/abilities/index.js';

function loaded(s) {
  const w = s.world;
  const game = {
    world: w, missionDef: s.mission, events: w.events, _queue: [],
    _t0SubsLen: w._subs.length, _t0BelLen: w._belSubs.length, _t0Difficulty: null, _t0DebugSig: '',
    _t0WorldKeys: new Set(Object.keys(w)), cameraController: { centerOn() {}, setZoom() {} },
    cameraRig: { reset() {}, setBounds() {} }, input: { select() {} },
  };
  game._t0SnapJson = JSON.stringify(snapshot(game));
  return game;
}

test('rewind: no old barrel or vehicle stamps before first tick, exact restamp afterwards', () => {
  const s = makeSim({ size: [20, 20] }), w = s.world;
  const drum = new Barrel({ x: 6, z: 9 });
  w.add(drum);
  // Another owner shares one of the drum's cells.
  w.grid.navStamp('keep', [w.grid.rectCells(6, 9, 0.7, 0.7, 0)[0]]);
  const g = loaded(s), pristine = startKey(w);
  const first = [];
  for (let i = 0; i < 3; i++) {
    s.step();
    first.push(startKey(w));
    assert.notEqual(first[i], pristine, 'first update has added the resting barrel stamp');
    drum.x += 2;
    s.step();
    w.grid.stampDynamic(3, 3, 2, 2, 0);
    assert.ok(w.grid.dynamicBlock.some(Boolean));
    assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
    assert.equal(startKey(w), pristine);
    assert.equal(w.grid.dynamicBlock.some(Boolean), false);
  }
  assert.equal(new Set(first).size, 1);
});

test('rewind: jumping back after a Sniper shot or mid-aim reproduces the original shot tick', () => {
  const s = makeSim({ size: [20, 20], commandos: [{ role: 'sniper', x: 3, z: 8 }],
    enemies: [guard('post', 11, 8, 0)] }, { brains: false });
  const w = s.world, g = loaded(s), c = s.cmd('sniper'), target = w.enemies[0];
  const shots = [];
  w.events.on('shot', ({ weapon }) => { if (weapon === 'sniper') shots.push(w.tick); });
  for (const fire of [true, false, true]) {
    assert.equal(ABILITIES.sniper.canUse(c, target, w), true);
    assert.ok(c.useAbility('sniper', target));
    s.step();
    assert.ok(c.kneeling);
    if (fire) {
      for (let i = 0; i < 50 && target.alive; i++) s.step();
      assert.equal(target.alive, false);
      assert.ok(c._boltT > w.time);
    }
    assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
    assert.equal(ABILITIES.sniper.canUse(c, target, w), true);
    assert.ok(!c.kneeling && !c.currentActionId && !c.currentAction);
  }
  assert.equal(shots.length, 2);
  assert.equal(shots[1], shots[0]);
});

test('rewind: no old knife hold or previous carrier after jumping mid-action', () => {
  const s = makeSim({ commandos: [{ role: 'greenberet', x: 18, z: 12 }],
    enemies: [guard('post', 29, 25, 0)] }, { brains: false });
  const w = s.world, g = loaded(s), c = s.cmd('greenberet'), e = s.get('post');
  e.setPosition(19, 12, 0);
  assert.ok(c.useAbility('knife', e));
  s.step();
  assert.ok(e.knifeHold && w.knifeKills?.length);
  assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
  assert.equal(w.knifeKills.length, 0);
  s.step();
  assert.deepEqual([e.x, e.z], [29, 25], 'no impulse back to the previous contact point');
  e.setPosition(19, 12, 0);
  e.die('knife');
  assert.ok(c.useAbility('hand', e));
  s.run(3);
  assert.equal(e.carriedBy, c);
  assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
  assert.ok(e.alive && !e.carriedBy && !c.carrying);
});

test('rewind: runtime pickups lose their stamp and a queued volley cannot fire', () => {
  const s = makeSim(), w = s.world;
  const mg = w.spawnVehicle('mgNest', { x: 20, z: 20, heading: 0, crew: ['mg'] });
  const g = loaded(s), key = startKey(w);
  s.step();
  w.add(createPickup('grenade', 7, 7));
  assert.notEqual(startKey(w), key);
  assert.ok(mg.fireAt({ x: 32, z: 20 }, { weapon: 'mg' }));
  assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
  assert.equal(startKey(w), key);
  s.step();
  assert.equal(s.count('shot'), 0);
});

test('rewind: use the warm reload if an authored fuel drum was removed', () => {
  const s = makeSim(), w = s.world;
  const drum = w.add(new Barrel({ x: 8, z: 9 }));
  const g = loaded(s);
  s.step();
  drum.explode();
  w.flushRemovals();
  assert.ok(!w.byId(drum.id));
  assert.equal(Game.prototype.resetMissionInPlace.call(g), false);
});

test('rewind: discard future spy props, raised ladder clocks and dropped body state', () => {
  const s = makeSim({ commandos: [{ role: 'spy', x: 19, z: 20 }],
    enemies: [guard('post', 20, 20, 0)] }, { brains: false });
  const w = s.world, spy = s.cmd('spy'), e = s.get('post');
  const ladder = w.add(new Interactable({ interactKind: 'ladder', x: 4, z: 6 }));
  const uniform = new Group();
  uniform.name = 'clothesline_uniform';
  const line = w.add(new Interactable({ interactKind: 'clothesline', x: 8, z: 8, object3d: new Group().add(uniform) }));
  const g = loaded(s);
  assert.ok(spy.useAbility('syringe', e));
  s.step();
  const prop = new Group();
  w.scene.add(prop);
  w.spyActs[0].vis = { objects: [prop] };
  e._rdCarried = true;
  line.count = 0;
  uniform.visible = false;
  ladder.lowerStart = w.time;
  assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
  assert.deepEqual(w.spyActs, []);
  assert.equal(prop.parent, null);
  assert.ok(!e._rdCarried && !e.knifeHold && uniform.visible && ladder.lowerStart == null);
});

test('rewind: the E03 cable ferry starts along its cable and reinitialises at the same tick', () => {
  const s = makeSim({ baseTerrain: 'water',
    vehicles: [{ id: 'punt', vehicleType: 'rope_ferry', x: 10, z: 10, heading: Math.PI / 2 }],
    setpieces: [{ type: 'bcd_cable_ferry', id: 'rope', vehicle: 'punt', line: [[10, 10], [10, 25]], speed: 1.4 }],
  });
  const g = loaded(s), boat = s.get('punt');
  const initial = boat.maxSpeed;
  for (let run = 0; run < 3; run++) {
    for (let tick = 0; tick <= 6; tick++) {
      assert.equal(boat.heading, Math.PI / 2);
      assert.equal(boat.maxSpeed, tick < 3 ? initial : 1.4);
      s.step();
    }
    assert.ok(boat.driveTo(10, 25));
    s.run(1);
    assert.ok(boat.z > 10);
    assert.equal(Game.prototype.resetMissionInPlace.call(g), true);
    assert.deepEqual([boat.x, boat.z], [10, 10]);
  }
});
