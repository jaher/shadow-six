import { assert, test, near } from './lib.mjs';
import { makeSim } from './abilsim.mjs';
import { CameraRig } from '../../src/engine/camera.js';
import { Input } from '../../src/engine/input.js';
import { walkFromKeys } from '../../src/engine/key-walk.js';
import { B } from '../../src/world/grid.js';
import { headlessMission } from '../../tools/solutions/headless.mjs';

function squad(shoulder = false) {
  const sim = makeSim({ commandos: [
    { role: 'greenberet', x: 25, z: 24, heading: 0 },
    { role: 'sniper', x: 18, z: 28, heading: 0 },
  ] });
  const [u, other] = sim.world.commandos;
  const queue = [];
  const game = { world: sim.world, events: sim.world.events, state: 'playing', enqueue: f => queue.push(f) };
  const input = new Input(game, null);
  const rig = game.cameraRig = new CameraRig({ input });
  rig.resize(900, 600);
  rig.setBounds(60, 60);
  const v = game.cameraController = rig.active;
  v.azimuth = 0;
  v.centerOn(u.x, u.z);
  if (shoulder) v.setZoom(2);
  u.selected = true;
  if (shoulder) v.zoomStep(1);
  rig.update(.6);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (v.shoulder) v.shoulder.move(input, 1/60);
      else input.walk(1/60);
      while (queue.length) queue.shift()();
      sim.step();
      rig.update(1/60);
    }
  };
  const down = (code, mods) => input._keyDown({ code, preventDefault() {}, ...mods });
  const up = code => input._keyUp({ code });
  return { sim, game, u, other, input, rig, v, step, down, up };
}

for (const shoulder of [true, false]) {
  const label = shoulder ? 'shoulder' : 'tactical';
  test(label + ' arrows use the view axes, turn promptly and stop on release', () => {
    const { u, down, up, rig, step, v } = squad(shoulder);
    if (shoulder) v.shoulder.yaw = Math.PI/2;
    else v.azimuth = Math.PI/2;
    down('ArrowUp');
    step(31);
    assert.ok(u.x < 24.5);
    near(u.z, 24, .01);
    assert.deepEqual(rig.panInput(), { x: 0, y: 0 });
    down('ArrowRight');
    step();
    near(u.moveTarget.z - u.z, u.moveTarget.x - u.x, .01);
    assert.ok(u.moveTarget.z < u.z);
    up('ArrowUp');
    up('ArrowRight');
    step(12);
    assert.equal(u.moveTarget, null);
    assert.equal(u.path, null);
  });

  test(label + ' walks up to a solid, stays on this side and can turn along it', () => {
    const { sim, u, down, up, step } = squad(shoulder);
    sim.world.grid.fillRect(21, 22, 9, .5, 'block', B.HIGH);
    down('ArrowUp');
    step(110);
    assert.ok(u.z < 23.4 && u.z >= 22.5, 'stopped at ' + u.z);
    near(u.x, 25, .01);
    up('ArrowUp');
    down('ArrowRight');
    step(42);
    assert.ok(u.x > 26 && u.z >= 22.5);
  });

  test(label + ' never forwards a held order to another man or cancels a newer click', () => {
    const { u, other, input, step, down, up } = squad(shoulder);
    down('ArrowUp');
    step(4);
    input.orderMove(28, 24);
    down('ArrowUp', { repeat: true });
    step(20);
    up('ArrowUp');
    step(10);
    near(u.moveTarget.x, 28);
    near(u.moveTarget.z, 24);
    down('ArrowRight');
    step(6);
    input.select([other]);
    step(22);
    assert.equal(u.moveTarget, null);
    assert.equal(other.moveTarget, null);
    near(other.x, 18);
    near(other.z, 28);
  });
}

test('arrow panning stays available outside single-unit control', () => {
  for (const mode of ['offscreen', 'group', 'pan', 'replay', 'split', 'paused', 'vehicle', 'captured', 'jailed', 'scripted']) {
    const { u, other, input, game, rig, v, down, step } = squad();
    if (mode === 'offscreen') v.centerOn(45, 45);
    if (mode === 'group') other.selected = true;
    if (mode === 'replay') game.debug = { mode: { replay: { stopped: false } } };
    if (mode === 'split') rig.setViews(2);
    if (mode === 'paused') { game.state = 'paused'; game.options = { activePause: true }; }
    if (mode === 'vehicle') u.vehicle = {};
    if (mode === 'captured') u.captured = true;
    if (mode === 'jailed') u.state = 'jailed';
    if (mode === 'scripted') rig.scripted = true;
    down('ArrowRight', { altKey: mode === 'pan' });
    assert.deepEqual(rig.panInput(), { x: 1, y: 0 }, mode);
    assert.equal(input.arrowUnit, null, mode);
    if (mode === 'offscreen') v.centerOn(u.x, u.z);
    if (mode !== 'vehicle') step(3);
    assert.equal(u.moveTarget, null, mode);
  }
});

test('the two key sets share a heading, a speed and a stop', () => {
  const advance = keys => {
    const { down, step, u } = squad(true);
    for (const code of keys) down(code);
    step(45);
    return Math.hypot(u.x - 25, u.z - 24);
  };
  const straight = advance(['ArrowUp']);
  near(advance(['KeyW']), straight, .001);
  near(advance(['KeyW', 'ArrowUp']), straight, .001);
  near(advance(['KeyW', 'ArrowLeft']), straight, .001);
  near(advance(['KeyW', 'ArrowDown']), 0);
});

test('the forward command rotates with the lens across the north crossing', () => {
  const { v, down, step, u } = squad(true);
  v.azimuth = -Math.PI + .6;
  const lens = v.shoulder;
  lens.yaw = Math.PI - .6;
  lens.mix = .5;
  lens.leaving = true;
  down('ArrowUp');
  step();
  near(u.moveTarget.x, 25);
  assert.ok(u.moveTarget.z > 24);
  step(22);
  assert.equal(v.shoulder, null);
  assert.ok(u.moveTarget.x > u.x);
});

test('a paused click, a new selection and a newer order survive the last keyup', () => {
  const { u, down, up, step, game, input } = squad(false);
  down('ArrowDown');
  step(4);
  u.issue({ type: 'move', x: 22, z: 26 });
  up('ArrowDown');
  step(10);
  near(u.moveTarget.x, 22);
  near(u.moveTarget.z, 26);
  game.state = 'paused';
  game.options = { activePause: true };
  down('ArrowLeft');
  game.state = 'playing';
  step(10);
  assert.equal(input.arrowUnit, null);
  near(u.moveTarget.x, 22);
  near(u.moveTarget.z, 26);
});

for (const side of [-1, 1]) {
  test('a narrow spawn can walk along the wall, direction ' + side, () => {
    const { u, sim, down, up, step } = squad(true);
    sim.world.grid.fillRect(18, 23, 16, .5, 'block', B.HIGH);
    u.x = 25.5;
    u.z = 22.75; // only .25 m from the wall, like the M03 starting squad
    down('ArrowDown');
    step(50);
    near(u.z, 22.75);
    near(u.x, 25.5);
    up('ArrowDown');
    down(side > 0 ? 'ArrowRight' : 'ArrowLeft');
    step(40);
    assert.ok((u.x - 25.5)*side > 1 && u.z > 22.3 && u.z < 23, 'parallel step ' + u.x + ', ' + u.z);
  });
}

test('a held direction follows a turning view without waiting for the next stride', () => {
  const { u, down, step, v } = squad(true);
  down('ArrowUp');
  step();
  const start = u.moveTarget;
  for (let i = 1; i <= 4; ++i) {
    v.shoulder.yaw = .12*i;
    step();
  }
  assert.notEqual(u.moveTarget, start);
  assert.ok(u.moveTarget.x < u.x - .16);
});

test('a new mission and a rebound key do not inherit a held step', () => {
  const { input, down, up, step, u } = squad();
  down('ArrowUp');
  step(4);
  input.reset();
  assert.equal(input.walkStep, null);
  assert.equal(input.arrowUnit, null);
  assert.equal(input.held.size, 0);
  input.bindings = { ...input.bindings, panRight: ['KeyU'], crawl: ['ArrowRight'] };
  down('ArrowRight');
  assert.equal(input.arrowUnit, null);
  assert.ok(!input.isDown('panRight'));
  assert.ok(u.selected);
  up('ArrowRight');
  down('ArrowUp');
  down('ArrowRight');
  step();
  near(u.moveTarget.x, u.x);
});


test('on a prop stamp boundary, only the open side can be entered', () => {
  for (const [inside, code, allowed] of [[0, 'ArrowUp', true], [0, 'ArrowDown', false], [.1, 'ArrowUp', false]]) {
    const { sim, u, down, step } = squad(true);
    const g = sim.world.grid;
    const { i, j } = g.worldToCell(u.x, u.z);
    g.navStamp('prop', [g.idx(i, j), g.idx(i - 1, j), g.idx(i, j + 1), g.idx(i - 1, j + 1)]);
    u.z += inside;
    assert.ok(!g.walkableAt(u.x, u.z));
    const z = u.z;
    down(code);
    step(18);
    if (allowed) {
      assert.ok(u.z < z - .4);
      assert.ok(g.walkableAt(u.x, u.z));
    } else near(u.z, z);
  }
});

test('a detour away from the keys is refused without blocking the same click', () => {
  const { u, down, step, input } = squad(true);
  const plan = u._planPath.bind(u);
  // Simulate the planner resolving a destination beside a prone body.
  u._planPath = () => plan(25, 23);
  down('ArrowDown');
  step(24);
  near(u.z, 24);
  assert.equal(u.moveTarget, null);
  input.orderMove(25, 24.8);
  step(12);
  assert.ok(u.z < 23.75);
});

test('M20: a shorter forward crawl clears the start without stalling or taking a sideways detour', () => {
  const { world } = headlessMission('m20', { navCache: true });
  const u = world.commandos.find(c => c.role === 'greenberet');
  for (const c of world.commandos) c.selected = c === u;
  const queue = [];
  const input = new Input({ world, events: world.events, state: 'playing', enqueue: f => queue.push(f) }, null);
  const yaw = -.4102006122008507, shoulder = { unit: u, viewYaw: () => yaw };
  const { x, z } = u;
  assert.equal(u.stance, 'crawl');
  input.held.add('KeyW');
  for (let i = 0; i < 51; i++) {
    walkFromKeys(input, 1/60, shoulder);
    while (queue.length) queue.shift()();
    const a = u.x, b = u.z;
    world.tick++;
    world.time += 1/60;
    u.update(1/60);
    const forward = (a - u.x)*Math.sin(yaw) + (b - u.z)*Math.cos(yaw);
    assert.ok(forward > .005, 'forward progress on tick ' + i);
    assert.ok(world.grid.walkableAt(u.x, u.z, u.pathQuery()));
  }
  assert.ok(Math.hypot(u.x - x, u.z - z) > .7);
  input.held.clear();
  walkFromKeys(input, 1/60, shoulder);
  while (queue.length) queue.shift()();
  assert.equal(u.moveTarget, null);
});
