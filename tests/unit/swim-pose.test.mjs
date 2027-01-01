// The Marine in the water (art/swim-pose.js, user 2026-10-11): the water column under a man, standing on the bed
// instead of the surface, the swim layer's base clip, the diver's bubbles (art/water.js WakeTracker).
import { test, assert, near } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { Group, Vector3 } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { SEINE_LEVEL } from '../../src/art/m15-seine.js';
import { waterColumn, wadeOffset, shownSubmerged, swimFrame } from '../../src/art/swim-pose.js';
import { mapAnim } from '../../src/art/unit-anim-map.js';
import { WakeTracker } from '../../src/art/water.js';
import { Selection } from '../../src/render/selection.js';
import { quayFootfalls } from '../../src/audio/quay-footfalls.js';
import { missionAudio } from '../../src/audio/event-map.js';

/** A 10 × 10 m grid: x < 4 dry ground, 4..6 shallows, x ≥ 6 deep water; a deck over the deep water at z ≥ 8. */
function fakeWorld() {
  const cols = 20, rows = 20, cell = 0.5, terrain = new Uint8Array(cols * rows), bridge = new Uint8Array(cols * rows), elev = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i + 0.5) * cell, z = (j + 0.5) * cell, k = j * cols + i;
    terrain[k] = x < 4 ? 0 : x < 6 ? 6 : 5;
    if (x >= 6 && z >= 8) bridge[k] = 1;
  }
  const bed = (x) => (x < 4 ? 0 : x < 6 ? -0.35 : -1.2);
  return {
    grid: { cols, rows, cell, terrain, bridge, elev },
    terrain: { heightAt: (x) => bed(x), surfaceAt: (x) => bed(x) },
    water: { level: -0.1, sample: (x, z) => (x >= 4 ? { level: -0.1, depth: -0.1 - bed(x) } : null) },
    groundY: (x, z) => (x >= 4 && !(x >= 6 && z >= 8) ? 0 : x >= 6 && z >= 8 ? 0.4 : bed(x)),
  };
}

test('waterColumn: level and bed under a man on a water / shallow cell; null on land and under a deck', () => {
  const w = fakeWorld();
  assert.equal(waterColumn(w, 2, 2), null, 'dry ground');
  const s = waterColumn(w, 5, 2), d = waterColumn(w, 8, 2);
  assert.ok(s && !s.deep && near(s.level, -0.1) === undefined && near(s.bed, -0.35) === undefined);
  assert.ok(d && d.deep && near(d.bed, -1.2) === undefined);
  assert.equal(waterColumn(w, 8, 9), null, 'on a deck over the water');
  assert.equal(waterColumn({ grid: w.grid }, 5, 2), null, 'no drawn terrain (placeholder): nothing to stand on');
});

test('quay selection turns vertically at the irons and follows both soles above water', () => {
  const w = fakeWorld(), s = new Selection(new Group());
  w.seineCamera = {};
  w.terrain.surfaceAt = x => x >= 4 ? -4 : 0;
  w.grid.underpass = w.grid.bridge;
  const link = { id: 14, kind: 'ladder' };
  const a = { x: 6, z: 3 }, b = { x: 3, z: 3 };
  const l = { ...link, a, b, quay: { deck: .042 } };
  w.grid.links = [l];
  const c = { selected: true, alive: true, stance: 'swim', object3d: new Group(),
    path: [a, { ...b, link }], pathIndex: 0 };
  w.commandos = [c];
  s.world = w;
  const ring = () => s.rings[0].position;
  const route = () => s.pathLines[0].geometry;
  try {
    c.object3d.position.set(7, SEINE_LEVEL - .08, 3);
    s.update(0);
    near(ring().y, SEINE_LEVEL + .01);
    const p = route().attributes.position;
    near(p.getY(1), SEINE_LEVEL + .08);
    near(p.getX(1), p.getX(2));
    near(p.getY(2), .122);
    s.marker(6, 3);
    near(s.markers[0].mesh.position.y, SEINE_LEVEL + .02);
    s.clickEffect(4.05, 3);
    const arrows = s.clickEffects[0].mesh.geometry.attributes.position;
    for (let i = 0; i < arrows.count; i++) near(arrows.getY(i), SEINE_LEVEL + .04);
    s.clickEffect(3.95, 3);
    const dry = s.clickEffects[1].mesh.geometry.attributes.position;
    for (let i = 0; i < dry.count; i++) near(dry.getY(i), .04);

    c.pathIndex = 1;
    c._ladder = { link: l };
    c.object3d.position.set(6, -1.2, 3);
    s.update(0);
    near(ring().y, -1.19);
    assert.equal(route().drawRange.count, 3);
    const ghost = s.pathLines[0].children[0];
    s.update(0,1,c,1);
    assert.equal(ghost.visible,false);
    assert.equal(s.pathLines[0].visible,true);
    near(p.getY(0),.122);
    near(p.getY(1),.122);
    near(p.getX(2),3);
    s.update(0,1,c,.325);
    near(ghost.material.opacity,.225);
    near(p.getY(0),(.122 - 1.12) / 2);
    c.path[1] = { ...a, link };
    s.update(0);
    assert.equal(ghost.visible,true);
    near(ghost.material.opacity,.45);
    assert.equal(route().drawRange.count, 2, 'on descent the preview never doubles back over the lip');
    near(p.getY(1), SEINE_LEVEL + .08);
    near(route().attributes.lineDistance.getX(1), 1.6);
    s.update(0,1,c,1);
    near(p.getY(0),SEINE_LEVEL + .08);

    c._ladder = c.path = null;
    c.stance = 'dive';
    c.object3d.position.set(8, -3.35, 9);
    s.update(0);
    near(ring().y, SEINE_LEVEL + .01);
    c.stance = 'stand';
    c.object3d.position.y = .4;
    s.update(0);
    near(ring().y, .41);
  } finally { s.dispose(); }
});

test('wadeOffset: wading / swimming men are drawn standing on the bed, not on the surface; not aboard, dead, on a deck', () => {
  const w = fakeWorld();
  const mk = (x, z, u = {}) => {
    const root = { position: { x, y: w.groundY(x, z), z } };
    const unit = { world: w, alive: true, x, z, y: 0, state: 'active', ...u };
    return { model: { root }, unit, root };
  };
  let m = mk(5, 2);
  near(wadeOffset(m.model, m.unit), -0.35); near(m.root.position.y, -0.35, 1e-9, 'soles on the 25 cm shallows bed (surface -0.1)');
  m = mk(8, 2); wadeOffset(m.model, m.unit); near(m.root.position.y, -1.2, 1e-9, 'deep water: the bed');
  m = mk(2, 2); near(wadeOffset(m.model, m.unit), 0); near(m.root.position.y, 0, 1e-9, 'dry land: unchanged');
  m = mk(8, 9); wadeOffset(m.model, m.unit); near(m.root.position.y, 0.4, 1e-9, 'on the deck: unchanged');
  for (const u of [{ vehicle: {} }, { state: 'inVehicle' }, { alive: false }, { state: 'carried' }, { _ladder: {} }]) {
    m = mk(5, 2, u); wadeOffset(m.model, m.unit); near(m.root.position.y, 0, 1e-9, JSON.stringify(Object.keys(u)));
  }
});

test('Marine: both rigs scull without elbow roll inversions and blend continuously into the stroke', async () => {
  await eachCast(['marine', 'marine_diver'], async (actor, id) => {
    const h = await actor(id), root = new Group(), world = fakeWorld();
    root.add(h.object);
    root.position.set(7, -.1, 2);
    world.terrain.heightAt = world.terrain.surfaceAt = () => -2.4;
    const unit = { world, stance: 'swim', vx: 0, vz: 0 };
    const m = { root, unit, real: { inner: h }, anim: 'swim' };
    const prev = {};
    for (let i = 0; i < 275; i++) {
      if (i === 180) unit.vz = 1.8;
      if (i === 220) unit.vz = 0;
      root.updateMatrixWorld(true);
      assert.ok(swimFrame(m, 1/60));
      if (i === 140) assert.equal(m._swim.mode, 'tread');
      if (i === 218) assert.equal(m._swim.mode, 'swim');
      if (i === 274) assert.equal(m._swim.mode, 'tread');
      for (const side of ['l', 'r']) {
        const arm = h.bones['upperarm_' + side], hand = h.bones['hand_' + side].getWorldPosition(new Vector3());
        if (i >= 40 && i < 180) assert.ok(arm.quaternion.angleTo(prev[side].q) < .14, id + ' roll ' + side + i);
        if (i >= 40) assert.ok(hand.distanceTo(prev[side].hand) < .15, id + ' step ' + side + i + ' ' + hand.distanceTo(prev[side].hand));
        prev[side] = { q: arm.quaternion.clone(), hand };
      }
    }
  });
});

test('swim layer base clip: the Marine\'s swim / dive play the upright treading loop under the procedural pose', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json', import.meta.url)));
  assert.ok(manifest.animations.base_anims.clips.includes('swim_idle'));
  assert.deepEqual(mapAnim('swim', { faction: 'player', role: 'diver', waterLayer: true }), ['swim_idle', 'swim']);
  assert.deepEqual(mapAnim('dive', { faction: 'player', role: 'diver', waterLayer: true }), ['swim_idle', 'dive']);
  assert.deepEqual(mapAnim('swim', { faction: 'player', role: 'diver' }), ['swim', 'swim_idle'], 'without the layer: as before');
  assert.deepEqual(mapAnim('shoot', { faction: 'player', role: 'diver', waterLayer: true }), ['shoot'], 'actions: their own clips');
  assert.equal(shownSubmerged({ _swim: { submerged: true } }), true);
  assert.equal(shownSubmerged({}), false);
});

test('quay contacts follow each sole through water, iron and stone without replaying a held pose', () => {
  const {ids} = missionAudio({id:'m15',water:true});
  for (const key of ['step_metal','splash_in','splash_out','step_road']) assert.ok(ids.includes(key), key);
  const l = new Group(), r = new Group(), feet = {l:{},r:{}};
  const c = {alive:true, _ladder:{link:{quay:{}}},
    model:{real:{inner:{bones:{foot_l:l,foot_r:r}}}, _lc:{state:{feet}}}};
  const calls = [], a = {world:{commandos:[c]}, playSfx:(key,at,o) => {
    assert.equal(at,c); assert.equal(o.event,'unit:climb');
    calls.push(key);
  }};
  const pose = (y1,y2,left,right) => {
    feet.l.zone = left; feet.r.zone = right;
    l.position.y = SEINE_LEVEL + y1; r.position.y = SEINE_LEVEL + y2;
    l.updateMatrixWorld(); r.updateMatrixWorld();
    quayFootfalls(a); quayFootfalls(a);
  };
  pose(-.19,0,'moving','rung');
  pose(-.09,0,'rung','moving');
  assert.deepEqual(calls,[], 'submerged rungs stay quiet');
  pose(-.09,.18,'moving','moving');
  pose(-.09,.18,'moving','rung');
  pose(.3,.18,'moving','rung');
  pose(.3,.18,'rung','moving');
  pose(.3,2.9,'rung','deck');
  pose(-.12,2.9,'moving','deck');
  c._ladder = {link:{quay:{}}};
  pose(.3,.18,'rung','deck');
  c.alive = false;
  pose(0,0,'moving','moving');
  assert.deepEqual(calls,['splash_out','step_metal','splash_out','step_metal','step_road','splash_in']);
});

test('WakeTracker: one small ring per sole crossing and no land wake from the ladder', () => {
  const rings = [], tracker = new WakeTracker({ disturb:(...v) => rings.push(v) }, () => true);
  const l = new Group(), r = new Group(), rise = { link: { quay: {} }, rise: .1 };
  const u = { x: 4, z: 3, stance: 'swim', _ladder: rise, model: { real: { inner: { bones: { foot_l: l, foot_r: r } } } } };
  l.position.set(3.86, SEINE_LEVEL - .2, 3);
  r.position.set(4.14, SEINE_LEVEL - .2, 3);
  const step = () => {
    l.updateMatrixWorld(); r.updateMatrixWorld();
    tracker.update([u], 1/60);
  };
  step(); step();
  assert.equal(rings.length, 0);
  l.position.y += .45;
  step(); step();
  assert.equal(rings.length, 1); near(rings[0][0], 3.86);
  r.position.y += .45;
  step(); step();
  assert.equal(rings.length, 2); near(rings[1][0], 4.14);
  rise.rise = .9;
  for (let i = 0; i < 60; i++) { u.z -= .03; step(); }
  assert.equal(rings.length, 2);
});

test('WakeTracker: the surface swimmer leaves alternating ripples at the same rate across refresh rates', () => {
  for (const hz of [24, 60, 144]) {
    const z = [], tracker = new WakeTracker({ disturb:(x, y) => z.push(y) }, () => true);
    const u = { x: 0, z: 0, stance: 'swim' };
    for (let i = 0; i <= 2*hz; i++) {
      u.x = 1.8*i/hz;
      tracker.update([u], 1/hz);
    }
    assert.equal(z.length, 14);
    for (let i = 1; i < z.length; i++) assert.ok(z[i]*z[i-1] < 0);
  }
});

test('WakeTracker: a diver breathes out bubbles over his head now and then (moving or not); a swimmer at the surface does not', () => {
  const run = (stance, moving) => {
    const dots = [];
    const e = { x: 10, z: 10, heading: 0, stance, underwater: stance === 'dive', alive: true };
    const sink = { disturb: (x, z, s, r, foam) => { if (r < 0.25 && foam >= 0.4) dots.push([x - e.x, z - e.z]); } };
    const tr = new WakeTracker(sink, () => true);
    for (let i = 0; i < 300; i++) { if (moving) e.x += 1.8 / 60; tr.update([e], 1 / 60); }
    return { dots, e };
  };
  for (const moving of [false, true]) {
    const { dots, e } = run('dive', moving);
    assert.ok(dots.length >= 6 && dots.length <= 30, `diving (${moving ? 'swimming' : 'hovering'}): ${dots.length} bubble boils in 5 s`);
    assert.ok(dots.every(([dx, dz]) => dx > 0.3 && dx < 1.1 && Math.abs(dz) < 0.4), 'over his head (0.7 m ahead of his hips)');
  }
  assert.equal(run('swim', true).dots.length, 0, 'no bubbles at the surface');
});
