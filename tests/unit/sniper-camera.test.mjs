/** CPU-only camera, solver and FX contract. Nothing advances the world clock. */
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { test } from './lib.mjs';
import { CameraRig } from '../../src/engine/camera.js';
import { Shoulder } from '../../src/engine/shoulder.js';
import { fireBullet } from '../../src/abilities/weapons.js';
import { FX } from '../../src/render/fx.js';
import { RECIPES, ROUND_SPEED } from '../../src/render/vfx/effects.js';
import { NavGrid } from '../../src/world/grid.js';
import { SolutionReplay } from '../../src/debug/solution-replay.js';
import { Director } from '../../src/debug/walkthrough-director.js';
import { UnitModel } from '../../src/art/unit-model.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { flightBand } from '../../src/art/detail-bands.js';

function range(mode = 'tactical', width = 1280, height = 720) {
  const rig = new CameraRig(), view = rig.active;
  rig.resize(width, height);
  view.setBounds(110, 110);
  const shooter = { x: 50, y: 0, z: 72, kind: 'commando', role: 'sniper', alive: true, selected: true };
  const target = { x: 46, y: 0, z: 30, kind: 'enemy', alive: true };
  const game = { cameraRig: rig, cameraController: view, state: 'playing', options: { blood: true } };
  const hooks = new Map();
  const world = {
    grid: new NavGrid(110, 110), groundY: () => 0, commandos: [shooter], enemies: [target],
    game, tick: 1234, time: 20, mission: { theater: 'snow' },
    listen(ev, fn) { hooks.set(ev, fn); return () => hooks.delete(ev); },
  };
  if (mode === 'scope') {
    rig.scripted = true;
    game.debug = { mode: { replay: { isWalkthrough: true, scope: { on: true },
      safeRect: () => ({ x: 8, y: 72, w: width - 90, h: height - 190 }) } } };
    game.hud = { cursor: { scripted: () => null } };
    view.centerOn(target.x, target.z);
  } else view.centerOn(shooter.x, shooter.z);
  if (mode === 'shoulder') {
    rig.input = { selection: [shooter], world };
    view.shoulder = new Shoulder(shooter, view);
    view.shoulder.yaw = 0;
    view.shoulder.frame(view, 0.55, world.grid);
  }
  const fx = new FX(world, null);
  const alarms = [];
  fx.vfx = { time: 0, shake: 0, ambient: { entities: [], cones: [] }, spawn() {}, frame() {}, dispose() {},
    at(delay, run) { alarms.push({ delay, run }); } };
  function draw(t) {
    fx.time = fx.vfx.time = t;
    rig.update(0);
    rig.syncMainCamera();
    return rig.mainCamera;
  }
  function begin() {
    hooks.get('ability:start')({ id: 'sniper', unit: shooter, target });
  }
  function aim() {
    begin();
    for (let i = 0; i <= 36; i++) {
      const c = draw(i / 60);
      assert.ok(c.matrixWorld.elements.every(Number.isFinite) && c.projectionMatrix.elements.every(Number.isFinite));
    }
  }
  function fire() {
    hooks.get('shot')({ shooter, target, weapon: 'sniper', to: { x: target.x, z: target.z }, hit: true });
    return fx.bulletCam;
  }
  return { world, game, rig, view, fx, shooter, target, alarms, begin, aim, fire, draw };
}

test('sniper flight holds near actors and promotes only the target, leaving ordinary shoulder LOD alone', () => {
  const s = range('shoulder'), actor = new Object3D();
  s.target.model = { root: actor };
  s.draw(0);
  const normal = s.view.camera;
  s.aim();
  const focus = s.view.camera.userData.flightTarget;
  assert.equal(focus, actor.id);
  let shooter = 160, target = 36, extra = 36;
  for (const projected of [64, 160, 18, 160, 64, 160]) {
    shooter = flightBand(projected, shooter, focus, actor.id + 1);
    target = flightBand(projected, target, focus, actor.id);
    extra = flightBand(projected, extra, focus, actor.id + 2);
    assert.equal(shooter, 160, 'keep the original portrait attached');
    assert.equal(extra, Math.min(projected, 64), 'bystanders stay on native levels');
    if (projected === 160 || extra === 18) assert.equal(target, 160);
  }
  const c = s.fire();
  s.draw(c.start + .1);
  assert.equal(s.view.camera.userData.flightTarget, actor.id);
  s.draw(c.start + c.flight + .7);
  assert.equal(s.view.camera, normal);
  assert.equal(normal.userData.flightTarget, undefined);
  assert.equal(flightBand(18, target, normal.userData.flightTarget, actor.id), 18);
  assert.equal(flightBand(160, 18, undefined, actor.id + 2), 160);
  assert.equal(flightBand(160, 18, -1, actor.id), 64);
  s.fx.dispose();
});

for (const mode of ['tactical', 'shoulder', 'scope']) {
  test(`sniper flight: ${mode}, muzzle to impact and exact lens return`, () => {
    const s = range(mode, ...(mode === 'scope' ? [393, 812] : []));
    const { rig, view, world, fx, target } = s;
    s.draw(0);
    const lens = view.camera, centre = view.target.clone(), zoom = view.zoom;
    const matrix = lens.matrixWorld.clone(), projection = lens.projectionMatrix.clone();
    s.aim();
    if (mode === 'scope') assert.ok(view.camera.isOrthographicCamera, 'the search still uses the tactical lens');
    const cam = s.fire();
    const time = fx.time;
    assert.ok(cam.flight > 0);
    for (let i = 0; i < 61; i++) {
      const u = i / 61;
      const c = s.draw(time + cam.flight * u);
      const expected = cam.from.clone().lerp(cam.to, u);
      assert.ok(expected.distanceTo(cam.round.position) < 1e-8);
      assert.ok(cam.round.visible && cam.round.parent === fx.root);
      const point = expected.project(c);
      assert.ok(Math.max(...point.toArray().map(Math.abs)) < 1, 'round in frame');
      if (mode === 'scope') {
        const p = view.worldToView(target.x, target.y, target.z);
        assert.ok(p.x >= 8 - 1e-4 && p.x <= 311 + 1e-4 && p.y >= 72 - 1e-4 && p.y <= 694 + 1e-4, 'target clear of controls');
      }
    }
    s.draw(time + cam.flight + 0.001);
    assert.equal(cam.round.visible, false);
    assert.ok(cam.nose.distanceTo(cam.to) < 1e-8);
    assert.ok(rig.mainCamera.isPerspectiveCamera);
    s.draw(time + cam.flight + 0.6);
    assert.equal(view.bulletCam, null);
    assert.equal(view.camera, lens);
    assert.ok(view.target.equals(centre) && view.zoom === zoom);
    assert.ok(lens.matrixWorld.equals(matrix) && lens.projectionMatrix.equals(projection));
    assert.deepEqual([world.tick, world.time], [1234, 20]);
    fx.dispose();
    assert.equal(fx.root.children.length, 0);
  });
}

test('sniper flight: posed muzzle, tracer, travelling mesh and impact share the original event clock', () => {
  const s = range(), { fx, alarms, shooter } = s;
  const muzzle = new Object3D();
  shooter.model = { anim: 'shoot', real: { weaponName: () => 'no4_sniper', getSocket: () => muzzle } };
  s.aim();
  const time = fx.time;
  const cam = s.fire();
  muzzle.position.set(49.90, 1.27, 71.13);
  s.draw(time + 0.037);
  fx.frame();
  assert.equal(cam.start, time);
  assert.ok(cam.from.equals(muzzle.position));
  assert.ok(cam.round.visible, 'first posed draw');
  assert.ok(cam.round.position.distanceTo(cam.from.clone().lerp(cam.to, 0.037 / cam.flight)) < 1e-8);
  const { opts } = fx.items[0];
  const emitted = [];
  RECIPES.tracer({ emit: (p) => emitted.push(p) }, cam.from,
    { ...opts, length: opts.traceLength }, () => 0.5);
  assert.equal(emitted.length, 1);
  const [p] = emitted;
  assert.ok(Math.abs(p.s0 - alarms[0].delay) < 1e-10);
  assert.equal(alarms[0].delay, cam.flight);
  assert.ok(cam.from.clone().add(new Vector3(p.vx, p.vy, p.vz)).distanceTo(cam.to) < 1e-8);
  alarms[0].run();
  const hit = fx.items[1];
  assert.deepEqual([hit.x, hit.opts.y, hit.z], cam.to.toArray());
  fx.dispose();
});

test('sniper flight: the first tower aim uses the tactical search before the walkthrough cue opens', () => {
  const s = range('scope');
  try {
    s.game.debug.mode.replay.scope.on = false;
    s.begin();
    s.game.debug.mode.replay.scope.on = true;
    for (let i = 0; i < 36; i++) assert.ok(s.draw(i / 60).isOrthographicCamera);
    assert.equal(s.view.camera, s.fx.bulletCam.lead);
  } finally { s.fx.dispose(); }
});

test('sniper flight: a deferred follow-up outside the walkthrough crop is in view on its first draw', () => {
  const s = range('scope'), { shooter, fx, target, rig } = s;
  try {
    const muzzle = new Object3D();
    muzzle.position.set(50, 1.2, 71);
    shooter.model = { anim: 'shoot', real: { weaponName: () => 'no4_sniper', getSocket: () => muzzle } };
    s.view.setZoom(2);
    s.view.centerOn(target.x, target.z);
    const previous = s.draw(.1);
    assert.ok(Math.abs(muzzle.position.clone().project(previous).y) > 1);
    // The second aim overlapped the first return. No incoming lens.
    s.fire();
    s.draw(.1 + 1 / 30);
    let horizon;
    s.game.renderer = { updateHorizon: v => { horizon = v.camera.position.clone(); } };
    fx.posedShots();
    assert.ok(horizon.equals(rig.mainCamera.position));
    const point = fx.bulletCam.round.position.clone().project(rig.mainCamera);
    assert.ok(fx.bulletCam.round.visible);
    assert.ok(point.toArray().every(t => Math.abs(t) < 1));
    assert.equal(fx.items.length, 1);
    fx.frame();
    assert.equal(fx.items.length, 1, 'no repeat in the late FX pass');
  } finally { fx.dispose(); }
});

test('sniper flight: clear physical obstacles without bending a round through a fence', () => {
  const s = range(), { world, fx } = s;
  const g = world.grid;
  g.blockTop = new Float32Array(g.block.length);
  for (let j = 100; j < 106; j++) for (let i = 80; i < 110; i++) {
    const k = g.idx(i, j);
    g.block[k] = 1;
    g.blockTop[k] = 3;
  }
  s.aim();
  const c = s.fire();
  let seen = 0;
  for (let i = 0; i <= 160; i++) {
    const p = s.draw(c.start + c.flight * i / 160).position;
    if (p.x > 40 && p.x < 55 && p.z > 50 && p.z < 53) {
      seen++;
      assert.ok(p.y > 3.1, 'lens above fence');
    }
    assert.ok(c.nose.y < 2, 'the shot uses the actual line of fire');
  }
  assert.ok(seen > 0);
  fx.dispose();
});

test('sniper flight: open for the existing fuel spray without delaying a barrel detonation', () => {
  for (const mode of ['tactical', 'shoulder', 'scope']) for (const distance of [17.92, 42.72]) {
    const s = range(mode, 393, 812);
    Object.assign(s.target, { kind: 'interactable', interactKind: 'barrel', z: s.shooter.z - distance });
    s.world.enemies.length = 0;
    s.aim();
    // As in fireBullet, the hit resolves before the shot is emitted.
    const hit = s.target, at = s.fx.time;
    s.fx.onExplosion({ x: hit.x, z: hit.z, kind: 'barrel', source: hit, radius: 6.75 });
    const c = s.fire();
    assert.equal(s.fx.items[0].kind, 'barrel_explosion');
    assert.equal(s.fx.items[0].t, at);
    assert.equal(s.fx.items[1].t, at);
    assert.equal(s.alarms[0].delay, c.flight);
    for (let i = 0; i <= 16; i++) {
      const lens = s.draw(at + 0.3 + (c.flight + 0.05 - 0.3) * i / 16);
      assert.ok(lens.position.distanceTo(c.to) > 6, 'lens inside fuel plume');
      for (const y of [0.8, 2, 4]) {
        const p = new Vector3(hit.x, y, hit.z).project(lens);
        assert.ok(Math.max(...p.toArray().map(Math.abs)) <= 1, 'upper spray cut out of the shot');
      }
    }
    assert.deepEqual([s.world.tick, s.world.time], [1234, 20]);
    s.fx.dispose();
  }
});

test('sniper flight: a quick bolt cycle in portrait stays visible without an aim lead-in', () => {
  const s = range('tactical', 393, 812);
  s.aim();
  const c = s.fire(), t0 = c.start;
  s.draw(t0 + 0.49);
  s.target.x = 10;
  s.target.z = 72;
  s.begin();
  // Render once near the end of the return. The next command arrives
  // before the renderer has displayed a frame at the expiry tick.
  s.draw(t0 + 0.97);
  s.fx.time = s.fx.vfx.time = t0 + 65 / 60;
  const next = s.fire();
  assert.equal(next.start, s.fx.time);
  for (let i = 0; i < 30; i++) {
    const lens = s.draw(next.start + i * next.flight / 30);
    const p = next.round.position.clone().project(lens);
    assert.ok(next.round.visible && Math.max(...p.toArray().map(Math.abs)) <= 1, 'round outside portrait view');
  }
  s.fx.dispose();
});

test('sniper flight: a high parapet ahead does not snap the shoulder view upward', () => {
  const s = range('shoulder'), g = s.world.grid;
  g.blockTop = new Float32Array(g.block.length);
  for (let j = 126; j < 133; j++) for (let i = 90; i < 104; i++) {
    const k = g.idx(i, j);
    g.block[k] = 1;
    g.blockTop[k] = 6.4;
  }
  s.aim();
  const prev = s.view.camera.quaternion.clone(), c = s.fire();
  assert.ok(c.clearance.lift[0] > 1, 'rail rises before the wall');
  for (let i = 0; i < 12; i++) {
    const q = s.draw(c.start + i / 60).quaternion;
    assert.ok(prev.angleTo(q) < 0.24, 'abrupt pitch at the start of the flight');
    prev.copy(q);
  }
  s.fx.dispose();
});

test('sniper flight: the eye clears an art-only pedestrian without moving it', () => {
  const s = range('shoulder');
  s.target.x = 50;
  const bystander = new Vector3(50, 0.3, 40.6);
  s.world.cameraExtras = [bystander];
  s.aim();
  const c = s.fire();
  let seen = 0;
  for (let i = 0; i <= 140; i++) {
    const p = s.draw(c.start + c.flight * i / 140).position;
    if (Math.hypot(p.x - bystander.x, p.z - bystander.z) <= 0.52) {
      assert.ok(p.y > bystander.y + 2);
      seen++;
    }
  }
  assert.ok(seen > 0);
  assert.deepEqual(bystander.toArray(), [50, 0.3, 40.6]);
  s.fx.dispose();
});

test('sniper flight: pause holds position, input releases it and reset drops deferred work', () => {
  const s = range('shoulder');
  s.aim();
  const c = s.fire();
  const t = c.start + c.flight * 0.72;
  const lens = s.draw(t).matrixWorld.clone();
  s.game.state = 'paused';
  assert.ok(s.draw(t).matrixWorld.equals(lens));
  s.game.state = 'playing';
  c.interrupt();
  assert.ok(s.draw(t).matrixWorld.equals(lens));
  s.draw(t + 0.22);
  assert.equal(s.view.bulletCam, null);
  s.fx.reset();
  s.aim();
  assert.ok(s.view.bulletCam);
  s.fx.reset();
  assert.equal(s.view.bulletCam, null);
  s.fx.dispose();
});

test('sniper flight: reduced motion, free camera, scrub, briefing and split views keep unmodified visual flight', () => {
  for (const change of [
    ({ game }) => { game.options.reducedMotion = 'on'; },
    ({ game }) => { game.debug = { mode: { replay: { free: true } } }; },
    ({ game }) => { game.debug = { mode: { replay: { pacer: { turbo: true } } } }; },
    ({ rig }) => { rig.scripted = true; },
    ({ rig }) => { rig.setViews(2); },
  ]) {
    const s = range();
    change(s);
    s.aim();
    s.fire();
    assert.ok(!s.view.bulletCam);
    const { x, z, opts: o } = s.fx.items[0];
    const expected = new Vector3(x, o.y, z).distanceTo(o.to) / ROUND_SPEED;
    assert.ok(Math.abs(s.alarms[0].delay - expected) < 1e-10);
    s.fx.dispose();
  }
});

for (const follow of [true, false]) {
  test(`sniper flight: F9 Play with CAM ${follow ? 'on' : 'off'}`, () => {
    const s = range();
    s.game.world = s.world;
    const replay = new SolutionReplay(s.game, { id: 'm16', stages: [] });
    s.game.debug = { mode: { replay } };
    replay.director = new Director(replay);
    replay._smart = true;
    replay.director.attach();
    replay.setFollow(follow);
    assert.equal(s.rig.scripted, follow);
    s.aim();
    s.fire();
    s.draw(0.72);
    assert.equal(!!s.view.bulletCam, follow, 'only follow a shot when CAM owns the view');
    assert.equal(!!s.rig.mainCamera.isPerspectiveCamera, follow);
    replay.setFollow(false);
    s.draw(0.73);
    assert.ok(s.rig.mainCamera.isOrthographicCamera && !s.view.bulletCam);
    replay.director.detach();
    s.fx.dispose();
  });
}

test('sniper flight: interrupting aim keeps this shot in the original view', () => {
  const s = range();
  s.aim();
  s.view.bulletCam.interrupt();
  s.fire();
  assert.equal(s.fx.items[0].opts.speed, undefined);
  s.draw(0.85);
  assert.equal(s.view.bulletCam, null);
  s.fx.dispose();
});

for (const mode of ['tactical', 'shoulder', 'scope']) {
  test(`sniper flight: a renewed ${mode} aim owns the eventual shot, including pointer retries`, () => {
    for (const pointer of [false, true]) {
      const s = range(mode), home = s.view.camera;
      s.begin();
      for (let tick = 0; tick <= 16; tick++) s.draw(tick / 60);
      const camera = s.view.bulletCam, pose = s.rig.mainCamera.matrixWorld.clone();
      if (pointer) camera.interrupt();
      s.begin();
      assert.ok(s.draw(16 / 60).matrixWorld.equals(pose), 'retry keeps the existing view');
      for (let tick = 17; tick <= 51; tick++) s.draw(tick / 60);
      assert.equal(s.alarms.length, 0, 'no impact is predicted');
      assert.equal(s.fx.items.length, 0, 'no muzzle or trace before a confirmed shot');
      assert.ok(s.fire() === camera);
      assert.equal(s.alarms.length, 1);
      s.draw(55 / 60);
      assert.ok(camera.round?.visible, 'the first aim timeout cannot swallow the new shot');
      s.draw(2.2);
      assert.ok(s.view.camera === home);
      s.fx.dispose();
    }
  });
}

test('sniper flight: deliberate camera release still suppresses the renewed aim, never the next one', () => {
  const s = range();
  s.begin();
  s.draw(.36);
  s.begin();
  s.draw(.44);
  s.view.bulletCam.interrupt();
  s.draw(.96);
  s.fire();
  assert.ok(!s.view.bulletCam);
  assert.equal(s.fx.items[0].opts.speed, undefined);
  s.draw(1.51);
  s.begin();
  s.draw(2.1);
  const camera = s.fire();
  s.draw(2.2);
  assert.ok(camera.round.visible);
  s.fx.dispose();
});

test('sniper flight: abandoning the aim returns early, but an already fired round survives a deferred pose', () => {
  for (const fired of [false, true]) {
    const s = range();
    s.shooter.currentActionId = 'sniper';
    s.shooter.model = { anim: 'shoot', real: { weaponName: () => 'no4_sniper', getSocket: () => null } };
    s.begin();
    s.draw(fired ? .6 : .18);
    if (fired) s.fire();
    s.shooter.currentActionId = null;
    s.draw(fired ? .71 : .2);
    s.fx.frame();
    if (fired) assert.ok(s.view.bulletCam?.round?.visible);
    else {
      assert.equal(s.view.bulletCam.cancelAt, .2);
      s.draw(.71);
      assert.ok(!s.view.bulletCam);
      assert.equal(s.alarms.length, 0);
    }
    s.fx.dispose();
  }
});

test('sniper flight: retargeting across the shooter preserves the current lens and follows only the new aim', () => {
  for (const mode of ['tactical', 'shoulder', 'scope']) {
    const s = range(mode);
    s.begin();
    const pose = s.draw(.40).matrixWorld.clone();
    s.target.x = 54; s.target.z = 107;
    s.begin();
    const c = s.draw(.4);
    assert.ok(c.matrixWorld.equals(pose));
    const prev = c.quaternion.clone();
    for (let i = 1; i <= 35; i++) {
      const q = s.draw(.4 + i / 60).quaternion;
      assert.ok(prev.angleTo(q) < .15);
      prev.copy(q);
    }
    const camera = s.fire();
    s.draw(1.1);
    assert.ok(camera.round?.visible);
    assert.equal(camera.to.z, 107);
    assert.equal(s.alarms.length, 1);
    s.fx.dispose();
  }
});

test('sniper flight: a bridge rail does not lift the eye over the entire 14m truss', () => {
  const s = range(), { world } = s;
  world.structures = new Map([['bridge', { type: 'truss_bridge', def: { h: 14 }, owner: 1 }]]);
  for (let j = 100; j < 104; j++) for (let i = 82; i < 112; i++) {
    const k = world.grid.idx(i, j);
    world.grid.block[k] = 1;
    world.grid.owner[k] = 1;
  }
  s.aim();
  const c = s.fire();
  assert.ok(Math.max(...c.clearance.lift) < 1.1);
  s.fx.dispose();
});

test('sniper flight: reverse shots turn smoothly even without the aim transition', () => {
  for (const mode of ['tactical', 'scope', 'shoulder']) for (const rate of [24, 60]) {
    const s = range(mode, 393, 812);
    s.view.setYaw(182);
    if (s.view.shoulder) s.view.shoulder.yaw = Math.PI;
    s.target.z = 55;
    s.draw(0);
    const original = s.view.camera;
    let last = original.quaternion.clone();
    if (mode === 'shoulder') {
      s.aim();
      last.copy(s.view.camera.quaternion);
    }
    const c = s.fire();
    for (let i = 0; i <= rate; i++) {
      const lens = s.draw(c.start + i / rate);
      const angle = last.angleTo(lens.quaternion);
      assert.ok(angle * rate < 5.6, mode + ' turned ' + (angle * 180 / Math.PI).toFixed(2) + '° in one frame at ' + rate + ' Hz');
      last.copy(lens.quaternion);
      if (c.round.visible) {
        const p = c.nose.clone().project(lens);
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1);
      }
    }
    assert.equal(s.view.camera, original);
    s.fx.dispose();
  }
});

test('sniper flight: portrait view contains the late fuel spray during an oblique shot', () => {
  const s = range('tactical', 393, 812);
  s.shooter.z = 32;
  s.view.centerOn(s.shooter.x, s.shooter.z);
  Object.assign(s.target, { kind: 'interactable', interactKind: 'barrel', x: 38.08, z: 73.03 });
  s.world.enemies.length = 0;
  const cam = s.fire();
  for (let i = 0; i <= 40; i++) {
    const lens = s.draw(cam.start + 0.30 + (cam.flight - 0.30) * i / 40);
    for (const y of [0.8, 2, 4, 5.5]) {
      const p = new Vector3(s.target.x, y, s.target.z).project(lens);
      assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1, 'fuel plume left the frame');
    }
  }
  s.fx.dispose();
});

test('sniper flight: interrupted reverse and in-progress returns keep turning smoothly back', () => {
  for (const mode of ['shoulder', 'tactical']) for (const hz of [30, 60]) for (const when of [0, 0.3]) {
    const s = range(mode), v = s.view;
    v.setYaw(182);
    if (v.shoulder) v.shoulder.yaw = Math.PI;
    const home = s.draw(0);
    const pose = home.matrixWorld.clone(), projection = home.projectionMatrix.clone();
    s.aim();
    const flight = s.fire(), end = flight.start + flight.flight + when;
    for (let i = 0; i / hz < flight.flight + when; i++) s.draw(flight.start + i / hz);
    const lens = s.draw(end).matrixWorld.clone();
    flight.interrupt();
    let prev = s.draw(end).quaternion.clone();
    assert.ok(v.camera.matrixWorld.equals(lens), 'the first return frame is continuous');
    for (let i = 1; i <= hz; i++) {
      const cam = s.draw(end + i / hz);
      assert.ok(prev.angleTo(cam.quaternion) * hz < 5.7, 'no whip back or final snap');
      prev.copy(cam.quaternion);
    }
    assert.equal(v.bulletCam, null);
    assert.ok(v.camera.matrixWorld.equals(pose) && v.camera.projectionMatrix.equals(projection));
    s.fx.dispose();
  }
});

test('sniper flight: wheel and pinch keep the same destination as uninterrupted tactical controls', () => {
  for (const input of [v => v.zoomStep(-1, 810, 436), v => v.zoomAt(v.zoom * 0.8, 810, 436)]) {
    const shot = range(), control = range();
    shot.aim();
    const flight = shot.fire(), at = flight.start + flight.flight;
    shot.draw(at);
    control.draw(at);
    for (const s of [shot, control]) {
      input(s.view);
      for (let i = 1; i <= 42; i++) {
        s.fx.time = at + i / 60;
        s.rig.update(1 / 60);
        s.rig.syncMainCamera();
      }
    }
    assert.equal(shot.view.bulletCam, null);
    assert.ok(shot.view.target.equals(control.view.target));
    assert.equal(shot.view.zoom, control.view.zoom);
    assert.ok(shot.view.camera.matrixWorld.equals(control.view.camera.matrixWorld));
    assert.ok(shot.view.camera.projectionMatrix.equals(control.view.camera.projectionMatrix));
    shot.fx.dispose();
    control.fx.dispose();
  }
});

test('sniper flight: a crawling Sniper kneels to shoot even without a posed socket', () => {
  const s = range('shoulder');
  s.shooter.stance = 'crawl';
  s.shooter.kneeling = true;
  s.aim();
  const flight = s.fire();
  s.draw(flight.start + 1 / 60);
  assert.equal(flight.from.y, 1.17);
  assert.equal(s.fx.items[0].opts.y, flight.from.y);
  assert.equal(s.shooter.stance, 'crawl');
  s.fx.dispose();
});

test('sniper flight: skipped presentation frames and a paused replay do not leave a stale round', () => {
  for (const mode of ['scope', 'shoulder']) {
    const s = range(mode);
    s.aim();
    const a = s.fire();
    s.draw(a.start + 0.13);
    assert.ok(a.round.visible);
    if (mode === 'scope') {
      s.game.debug.mode.replay.paused = true;
      a.interrupt();
    } else s.draw(a.start + 1.5);
    assert.equal(s.view.bulletCam, null);
    assert.equal(a.round.visible, false);
    s.fx.dispose();
  }
});

test('sniper flight: an elevated tower shot reserves pitch travel before returning the lens', () => {
  const s = range('shoulder'), g = s.world.grid;
  Object.assign(s.target, { x: 56.9, y: 30, z: 41.55 });
  s.view.shoulder.yaw = Math.atan2(-6.9, 30.45);
  g.blockTop = new Float32Array(g.block.length);
  for (let j = 76; j < 104; j++) for (let i = 102; i < 124; i++) {
    const k = g.idx(i, j);
    g.block[k] = 1;
    g.blockTop[k] = 69;
  }
  const home = s.draw(0).matrixWorld.clone();
  s.aim();
  const flight = s.fire(), prev = s.view.camera.quaternion.clone();
  for (let i = 0; i <= 72; i++) {
    const q = s.draw(flight.start + i / 60).quaternion;
    assert.ok(prev.angleTo(q) < 0.09, 'no late snap out of a steep descent');
    prev.copy(q);
  }
  assert.equal(s.view.bulletCam, null);
  assert.ok(home.equals(s.view.camera.matrixWorld));
  s.fx.dispose();
});

test('sniper flight: settling the victim does not retarget the delayed tracer or impact', () => {
  // E07 rs1 and M10 g2 are placed 90 cm and 150 cm sideways on death.
  for (const [y, low, dx] of [[30, false, .9], [0, false, 1.5], [0, true, -.8]]) {
    const { world, shooter, target, fx, alarms } = range();
    try {
      const { x, z } = target;
      const muzzle = new Object3D();
      shooter.model = { anim: 'shoot', real: { weaponName: () => 'no4_sniper', getSocket: () => muzzle } };
      muzzle.position.set(50, 1.1, 71);
      world.stats = { shots: 0, shotsHit: 0 };
      world.groundY = at => at === x ? .23 : 0;
      let payload;
      world.events = { emit(kind, e) { assert.equal(kind, 'shot'); payload = e; } };
      Object.assign(target, { y, isLow: low, takeDamage() {
        Object.assign(this, { x: x + dx, y: y + .5, z: z + .3, alive: false, isLow: !low });
      } });
      fireBullet(world, shooter, target, 999, 'sniper');
      assert.deepEqual(world.stats, { shots: 1, shotsHit: 1 });
      assert.deepEqual(payload, { from: { x: 50, z: 72 }, to: { x: x + dx, z: z + .3 }, shooter, target, hit: true, weapon: 'sniper' });
      fx.onShot(payload);
      fx.frame();
      const point = [x, .23 + (y + (low ? .3 : 1.4)), z];
      assert.deepEqual(fx.bulletCam.to.toArray(), point);
      const to = fx.items[0].opts.to;
      assert.deepEqual([to.x, to.y, to.z], point);
      alarms[0].run();
      const hit = fx.items[1];
      assert.deepEqual([hit.x, hit.opts.y, hit.z], point);
    } finally { fx.dispose(); }
  }
});

test('sniper flight: stance and slung weapon share one arrival and release back to the mixer', () => {
  const weapon = new Object3D(), pelvis = new Object3D(), root = new Object3D();
  const u = { world: { fx: { time: 5 } }, alive: false };
  const model = Object.assign(Object.create(UnitModel.prototype), {
    root, unit: u, real: { inner: { weapon, bones: { pelvis } } }, _guard: new BoneGuard(),
  });
  weapon.position.set(1, 2, 3);
  weapon.rotation.z = -.3;
  const q = weapon.quaternion.clone();
  pelvis.position.y = 1;
  model.meetRound(5, .4, model.hitPose({ x: 3, z: 4 }));
  assert.deepEqual(model._arrival.p.toArray(), [3, 0, 4]);
  weapon.position.set(0, 0, 0);
  weapon.quaternion.identity();
  pelvis.position.y = 0;
  for (const [time, amount] of [[5, 1], [5.39, 1], [5.595, .5]]) {
    u.world.fx.time = time;
    assert.ok(model._contactPose(model._contactWeight(u)));
    assert.ok(Math.abs(weapon.position.z - 3 * amount) < 1e-7);
    assert.ok(Math.abs(weapon.quaternion.angleTo(q) - .3 * (1 - amount)) < 1e-6);
    assert.ok(Math.abs(pelvis.position.y - amount) < 1e-7);
    assert.ok(model._guard.restore());
    assert.equal(pelvis.position.y, 0);
    assert.equal(weapon.position.z, 0);
  }
  u.world.fx.time = 5.81;
  assert.equal(model._contactWeight(u), 0);
  assert.equal(model._arrival, null);
  for (const flag of ['carriedBy', 'vehicle', 'bodyPose', '_rd', 'hiddenBody', 'alive']) {
    model.meetRound(5.8, .4, model.hitPose({ x: 3, z: 4 }));
    assert.equal(model._contactWeight({ ...u, [flag]: true }), 0);
    assert.equal(model._arrival, null);
  }
});

test('sniper flight: no second puff at ground level before a followed shot arrives', () => {
  const { fx, aim, fire, target, alarms } = range();
  try {
    aim();
    fx.onKilled({ cause: 'sniperRifle', unit: target });
    assert.equal(fx.items.length, 0);
    fire();
    assert.equal(fx.items.length, 1);
    alarms[0].run();
    assert.equal(fx.items.length, 2);
    fx.onKilled({ cause: 'rifle', unit: target });
    assert.equal(fx.items.length, 3);
  } finally { fx.dispose(); }
});

test('sniper flight: boat passenger shoots from the visible seat, never the hidden land model', () => {
  for (const visible of [true, false]) {
    const s = range(), { fx, shooter, target } = s;
    try {
      const land = new Object3D(), shoulder = new Object3D();
      land.position.set(50, 1.35, 71);
      shoulder.position.set(49.6, .84, 72.2);
      const passenger = { root: { visible }, real: { getSocket: name => name === 'upperarm_r' && shoulder } };
      shooter.model = { real: { weaponName: () => 'no4_sniper', getSocket: () => land } };
      shooter.vehicle = { isOpenBoat: true, _crewFig: { occupants: new Map([[shooter, { m: passenger }]]) } };
      const cam = s.fire();
      assert.ok(!cam.from.equals(land.position));
      if (visible) {
        const toward = new Vector3(target.x, 1.4, target.z).sub(shoulder.position);
        assert.ok(cam.from.distanceTo(toward.setLength(1.12).add(shoulder.position)) < 1e-8);
      } else assert.equal(cam.from.y, 1.8);
    } finally { fx.dispose(); }
  }
});

test('a mounted No. 4 launches the visible shot from its own muzzle', () => {
  const s = range(), { fx, shooter } = s;
  try {
    const muzzle = new Object3D();
    muzzle.position.set(49.16, 1.02, 70.9);
    const real = {
      inner: { seatAim: { amount: 1 }, weapon: { visible: true } },
      getSocket: name => name === 'muzzle' ? muzzle : null,
    };
    const seat = { m: { root: { visible: true }, real } };
    shooter.vehicle = { isOpenBoat: true, _crewFig: { occupants: new Map([[shooter, seat]]) } };
    const cam = s.fire();
    assert.ok(cam.from.distanceTo(muzzle.position) < 1e-8);
  } finally { fx.dispose(); }
});

test('sniper flight: frame a fuel store inside a ring of launch equipment', () => {
  const s = range('scope');
  Object.assign(s.target, { kind: 'interactable', interactKind: 'barrel' });
  s.world.enemies.length = 0;
  // The steep aim is planned once. A falling rocket must not pull
  // the eye down into the next gantry.
  s.world.structures = new Map([[1, { def: {
    x: s.target.x, z: s.target.z + 8, r: 0.85, h: 14,
  } }]]);
  s.aim();
  const c = s.fire();
  s.world.structures.clear();
  for (let i = 0; i < 60; i++) {
    const t = i / 60, lens = s.draw(c.start + t);
    if (t >= c.flight && t < c.flight + 0.055) {
      const p = lens.position;
      assert.ok(Math.hypot(p.x - c.to.x, p.z - c.to.z) < 6, 'inside the launch ring');
      assert.ok(p.y > c.to.y + 7, 'clear of nearby gantries');
      const tip = c.to.clone().project(lens);
      assert.ok(Math.max(...tip.toArray().map(Math.abs)) < 1, 'base in frame');
    }
  }
  s.fx.dispose();
});

test('sniper flight: the M09 height change keeps both the guard and the round in frame', () => {
  const s = range('shoulder'), g = s.world.grid;
  s.target.x = 50;
  s.target.z = 44;
  g.blockTop = new Float32Array(g.block.length);
  for (let j = 130; j < 134; ++j) for (let i = 97; i < 103; ++i) {
    const k = g.idx(i, j);
    g.block[k] = 1;
    g.blockTop[k] = 3.05;
  }
  s.aim();
  const c = s.fire();
  assert.ok(Math.max(...c.clearance.lift) > 1);
  for (let i = 0; i <= 90; ++i) {
    const view = s.draw(c.start + c.flight * i / 90);
    for (const point of [c.nose, c.to]) {
      const p = point.clone().project(view);
      assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1, 'lost track at ' + i);
    }
  }
  const witness = s.draw(c.start + c.flight + .13);
  const head = new Vector3(50, 1.75, 44).project(witness);
  const feet = new Vector3(50, 0, 44).project(witness);
  assert.ok(head.y - feet.y > .65, 'hold for the first recoil');
  s.fx.dispose();
});


test('sniper flight: a steep eye return eases before handoff, including a direct follow-up', () => {
  for (const requested of [-1.1, -.36, .22, .65, 1.3]) for (const direct of [false, true]) {
    const s = range('shoulder'), arm = s.view.shoulder;
    arm.zoom(true);
    arm.frame(s.view, .7, s.world.grid);
    arm.orbit(0, (requested - .22) / .004);
    arm.frame(s.view, .1, s.world.grid);
    const home = s.draw(0).position.clone();
    if (!direct) s.aim();
    const round = s.fire();
    let previous = home, released = false;
    // Align the clock to release so the final measured interval is a
    // full frame on any trajectory (55 ms dwell + 500 ms return).
    const duration = round.flight + .555;
    for (let i = Math.floor(duration * 60); i >= 0; i--) {
      const cam = s.draw(round.start + duration - i / 60 + 1e-8);
      assert.ok(cam.matrixWorld.elements.every(Number.isFinite));
      if (!s.view.bulletCam) {
        assert.ok(cam.position.distanceTo(home) < 1e-7);
        assert.ok(previous.distanceTo(home) < .025, 'sharp eye handoff at ' + requested);
        released = true;
        break;
      }
      previous = cam.position.clone();
    }
    assert.ok(released);
    s.fx.dispose();
  }
});
