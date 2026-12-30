// Live input contract: capture-phase HUD → Input → screen pick → queued Commando order, with real BCD brains.
import { test, assert } from './lib.mjs';
import { bcdSim, post } from './bcd-sim.mjs';
import { Knapsack } from '../../src/ui/knapsack.js';
import { knapsackView } from '../../src/ui/knapsack-model.js';
import { installTouch } from '../../src/ui/touch.js';
import { HUD } from '../../src/ui/hud.js';
import { Menus } from '../../src/ui/menus.js';
import { CursorLayer, visitOrderTargets } from '../../src/ui/cursor.js';
import { Input } from '../../src/engine/input.js';
import { CameraRig } from '../../src/engine/camera.js';
import { TouchGame } from '../../src/input/touch-game.js';

function scene(extra = {}) {
  const s = bcdSim({ commandos: [{ role: 'greenberet', x: 20, z: 21 }],
    enemies: [post('guard', 20, 20, Math.PI)], ...extra });
  const { world } = s, c = world.commandos[0], captive = s.get('guard'), orders = [];
  const game = { world, state: 'playing', events: world.events, options: {}, enqueue: fn => orders.push(fn),
    togglePause() { this.state = this.state === 'playing' ? 'paused' : 'playing'; } };
  const input = game.input = new Input(game, null);
  input.domElement = {};
  const rig = game.cameraRig = new CameraRig({ input });
  rig.resize(1280, 720);
  rig.setBounds(80, 80);
  const cam = game.cameraController = rig.active;
  cam.setYaw(0); cam.centerOn(23, 20); cam.setZoom(1.5);
  rig.update(1/60); rig.syncMainCamera();
  input.select([c]);
  const hud = game.hud = Object.assign(Object.create(HUD.prototype), {
    game, world, boot: {}, kit: {}, briefing: {}, debrief: {}, notebook: {},
    cursor: { setMode(mode) { this.mode = mode; } },
  });
  hud.menus = Object.assign(Object.create(Menus.prototype), { hud, pauseCard: {}, showEsc() { this.opened = true; } });
  function key(code, shiftKey = false, repeat = false) {
    let stopped = false;
    const e = { code, shiftKey, repeat, preventDefault() {}, stopImmediatePropagation() { stopped = true; } };
    hud.menus.pauseCard.hidden = game.state !== 'paused';
    hud._key(e);
    if (!stopped) input._keyDown(e);
    input._keyUp({ code });
    return input.targeting?.abilityId;
  }
  const point = t => cam.worldToScreen(t.x, t.kind && t.alive !== false ? (t.isLow ? 0.25 : 0.9) : 0, t.z);
  function click(t, button = 0) {
    const { x, y, visible } = point(t);
    assert.ok(visible);
    const e = { pointerType: 'mouse', clientX: x, clientY: y, button };
    input._pointerMove(e);
    input._pointerDown(e);
    input._pointerUp(e);
  }
  const touch = new TouchGame(game, null);
  let clock = 0;
  function tap(t, gap = 700) {
    const { x, y, visible } = point(t);
    assert.ok(visible);
    clock += gap;
    touch.handle(touch.gestures.down(1, x, y, clock));
    touch.handle(touch.gestures.up(1, x, y, clock + 20));
  }
  function run(seconds = 0.1) {
    for (const fn of orders.splice(0)) fn();
    s.run(seconds);
  }
  function cuff() {
    assert.equal(key('KeyX'), 'knockoutFist');
    tap(captive); run(1.2);
    assert.equal(captive.ko, 'stunned');
    assert.equal(key('KeyJ'), 'handcuff');
    tap(captive); run(2);
    assert.equal(captive.ko, 'bound');
  }
  return { s, c, captive, game, hud, input, point, key, click, tap, run, cuff };
}

test('Lights Out R picks a captive, then a door and ground, through mouse and tap', () => {
  const { s, c, captive, key, click, tap, point, input, cuff, run } = scene({
    interactables: [{ kind: 'door', id: 'gate', x: 26, z: 20 }],
  });
  assert.equal(key('KeyR'), 'puppet');
  click(captive);
  assert.equal(input.cursor, 'forbidden');
  assert.equal(input.targeting?.abilityId, 'puppet', 'a conscious guard is not a captive');
  cuff();
  key('KeyR');
  const p = point(captive);
  assert.equal(input.targetCursorAt(p.x, p.y), 'target');
  click(captive); run();
  assert.ok(c.puppet === captive);
  key('KeyR'); tap(s.get('gate')); run(9);
  assert.equal(s.get('gate').open, true);
  assert.equal(c.x, 20);
  key('KeyR'); tap({ x: 22, z: 17 }); run(1);
  assert.ok(captive.isMoving && c.z === 21);
  key('KeyR'); tap(captive); run();
  assert.ok(!c.puppet && captive.ko === 'bound');
});

test('Lights Out double tap cannot take and release in one gesture. Esc and right-click cancel the cursor first', () => {
  const { c, captive, key, click, tap, game, input, hud, cuff, run } = scene();
  cuff();
  key('KeyR'); tap(captive); run(); tap(captive, 100); run();
  assert.ok(c.puppet === captive);
  key('KeyR'); key('Escape'); run();
  assert.ok(!input.targeting && c.puppet === captive);
  hud.cursor.mode = 'eye';
  key('Escape'); run();
  assert.ok(!hud.cursor.mode && c.puppet === captive);
  game.skipExtraction = () => true;
  key('Escape'); run();
  assert.ok(c.puppet === captive);
  game.skipExtraction = () => false;
  key('Escape'); run();
  key('Escape', false, true);
  assert.ok(!hud.menus.opened && !c.puppet && captive.ko === 'bound');
  key('KeyR'); click(captive); run();
  key('KeyR'); click(captive, 2); run();
  assert.ok(c.puppet === captive && !input.targeting);
  click(captive, 2); run();
  assert.ok(!c.puppet && captive.ko === 'bound');
  key('Escape');
  assert.ok(hud.menus.opened);
});

test('HUD Shift+H drags. Plain H lifts, Shift+H lowers, right-click releases', () => {
  for (const campaign of ['BEL', 'BCD']) {
    const { c, captive, key, click, run } = scene({ campaign });
    captive.die('knife', null);
    assert.equal(key('KeyH', true), 'drag');
    click(captive); run(2);
    assert.equal(c.carryMode, 'drag');
    key('KeyH'); run(2);
    assert.equal(c.carryMode, 'shoulder');
    key('KeyH', true); run(2);
    assert.equal(c.carryMode, 'drag');
    click(captive, 2); run(2);
    assert.ok(!c.carrying);
    assert.equal(key('KeyH'), 'hand');
  }
});

test('Pause card R resumes without arming a soldier. BEL sniper keeps R', () => {
  const { key, input, game } = scene();
  key('KeyP');
  assert.equal(game.state, 'paused');
  key('KeyH', true);
  assert.ok(!input.targeting);
  key('KeyR');
  assert.ok(!input.targeting && game.state === 'playing');
  const bel = scene({ campaign: 'BEL', commandos: [{ role: 'sniper', x: 20, z: 21 }] });
  assert.equal(bel.key('KeyR'), 'sniper');
});

test('Lights Out R sends a captive to a vehicle or soldier, never the player', () => {
  const a = scene({ vehicles: [{ id: 'truck', vehicleType: 'truck', x: 26, z: 20, heading: Math.PI / 2 }] });
  a.cuff();
  a.key('KeyR'); a.click(a.captive); a.run();
  const truck = a.s.world.vehicles[0];
  a.key('KeyR'); a.click(truck); a.run(8);
  assert.ok(truck.occupants.includes(a.captive));
  assert.ok(!a.c.vehicle && a.c.x === 20);
  const b = scene({ enemies: [post('guard', 20, 20, Math.PI), post('second', 25, 20, 0)] });
  b.cuff();
  b.key('KeyR'); b.click(b.captive); b.run();
  b.key('KeyR'); b.click(b.s.get('second')); b.run(4);
  assert.ok(b.captive._puppetTalk === b.s.get('second'));
});

test('D starts a conversation through the captive. Movement and the Spy’s own distraction stay available', () => {
  const { c, s, game, key, click, run, captive } = scene({
    commandos: [{ role: 'spy', x: 20, z: 21 }],
    enemies: [post('guard', 20, 20, Math.PI), post('other', 25, 20, 0)],
  });
  assert.equal(key('KeyD'), 'distract'); key('Escape');
  assert.equal(key('KeyX'), 'knockoutChloroform'); click(captive); run(2);
  key('KeyJ'); click(captive); run(2);
  key('KeyR'); click(captive); run();
  assert.ok(c.puppet === captive);
  game.cameraController.shoulder = { mix: 1 };
  assert.equal(key('KeyD'), undefined);
  game.cameraController.shoulder = null;
  assert.equal(key('KeyD'), 'puppetDistract');
  click(s.get('other')); run(4);
  assert.ok(captive._puppetTalk === s.get('other'));
  key('Escape'); run();
  assert.equal(key('KeyD'), 'distract');
});

test('Lights Out R still requires sight. Losing the controller behind a truck sounds the alarm', () => {
  const { c, captive, s, key, click, run, cuff } = scene({
    vehicles: [{ id: 'truck', vehicleType: 'truck', x: 26, z: 20, heading: 0 }],
  });
  cuff();
  key('KeyR'); click(captive); run();
  key('KeyR'); click(s.world.vehicles[0]); run(8);
  assert.ok(!c.puppet && !captive.vehicle);
  assert.ok(s.count('enemy:woke', e => e.why === 'puppet:los'));
  assert.ok(s.alarmed());
});

test('HUD Shift+H cannot grant drag in Classic. Guests still have H and cannot take captives', () => {
  const classic = scene({ houseRules: { dragBodies: false } });
  assert.ok(!classic.key('KeyH', true));
  assert.equal(classic.key('KeyH'), 'hand');
  const guest = scene({ commandos: [{ role: 'grethe', x: 20, z: 21 }] });
  assert.ok(!guest.key('KeyR'));
  assert.ok(!guest.key('KeyH', true));
  assert.equal(guest.key('KeyH'), 'handGuest');
});

test('Changing the selection ends control and disarms R', () => {
  const { key, c, captive, click, cuff, input, run } = scene();
  cuff();
  key('KeyR'); click(captive); run();
  assert.ok(c.puppet === captive);
  key('KeyR');
  input.deselectAll(); run();
  assert.ok(!input.targeting && !c.puppet && captive.ko === 'bound');
});

test('Holding Shift keeps the drag cursor. The eye cannot steal the next drag or captive click', () => {
  const { hud, key } = scene();
  hud.cursor.mode = 'eye';
  key('KeyH', true);
  assert.ok(!hud.cursor.mode);
  const cursor = Object.assign(Object.create(CursorLayer.prototype), { hud, shift: true, pos: { over: true } });
  assert.equal(cursor.resolve().id, 'hand_drag');
  key('Escape');
  hud.cursor.mode = 'track';
  key('KeyR');
  assert.ok(!hud.cursor.mode);
});

test('R marks only reachable captives and devices, at their true click centres. Follow only the controlled man', () => {
  const { s, c, captive, key, click, run, cuff, game, input } = scene({
    interactables: [{ kind: 'door', id: 'lock', x: 22, z: 19 }],
  });
  const grid = s.world.grid, door = s.get('lock');
  const cursor = Object.assign(Object.create(CursorLayer.prototype), { hud:game.hud });
  const body = captive.object3d;
  assert.ok(body);
  const marks = () => {
    const found = [];
    visitOrderTargets(input, (kind, x, y) => {
      if (kind !== 'following') {
        const t = input.resolveTarget(input.targeting.def, x, y, c);
        assert.ok(t === (kind === 'device' ? door : captive));
      }
      found.push(kind);
    });
    assert.deepEqual(cursor.orderRoots(), found.some(k => k !== 'device') ? [body] : []);
    return found;
  };
  key('KeyR');
  assert.deepEqual(marks(), []);
  key('Escape'); cuff(); key('KeyR');
  assert.deepEqual(marks(), ['control']);
  cursor.mode = 'track';
  assert.deepEqual(cursor.orderRoots(), []);
  cursor.mode = null;
  captive.scripted = {noXray:true};
  assert.deepEqual(cursor.orderRoots(), []);
  captive.scripted = null;
  const sight = grid.sightLine;
  grid.sightLine = () => false;
  assert.deepEqual(marks(), []);
  grid.sightLine = sight;
  captive.hidden = true;
  assert.deepEqual(marks(), []);
  captive.hidden = false;
  click(captive); run();
  assert.deepEqual(marks(), ['following']);
  game.state = 'paused';
  assert.deepEqual(marks(), []);
  game.state = 'playing';
  key('KeyR');
  assert.deepEqual(marks(), ['release', 'device']);
  grid.sightLine = () => false;
  assert.deepEqual(marks(), ['release']);
  grid.sightLine = sight;
  const project = game.cameraController.worldToScreen;
  game.cameraController.worldToScreen = () => ({visible: false});
  assert.deepEqual(marks(), []);
  game.cameraController.worldToScreen = project;
  door.removed = true;
  assert.deepEqual(marks(), ['release']);
  key('Escape'); key('Escape'); run();
  assert.deepEqual(marks(), []);
});

test('E05 keeper can operate his adjacent bridge switch without a mid-panel tap releasing him', () => {
  // Relative placement of k1, the switch, its cabinet and the C1 checkpoint, translated by (-40, -68).
  const { s, c, captive, key, tap, run, cuff, game, input } = scene({
    commandos: [{ role: 'greenberet', x: 20.7, z: 19.9 }],
    enemies: [post('guard', 19.9, 20.7, Math.PI / 2)],
    interactables: [
      { kind: 'drawbridgeSwitch', id: 'bridge_switch', x: 19.6, z: 21.45, targets: ['bridge'] },
      { kind: 'drawbridge', id: 'bridge', x: 26, z: 32, rect: { x: 26, z: 32, w: 5, d: 9, rot: 0 } },
    ],
  });
  cuff();
  key('KeyR'); tap(captive); run();
  assert.ok(c.puppet === captive);
  key('KeyR');
  const sw = s.get('bridge_switch'), cam = game.cameraController;
  for (const yaw of [0, 45, 90, 135, 165, 180, 225, 270, 330]) {
    cam.setYaw(yaw);
    game.cameraRig.update(1/60);
    game.cameraRig.syncMainCamera();
    const pick = (x, y, z) => {
      const pt = cam.worldToScreen(x, y, z);
      return input.resolveTarget(input.targeting.def, pt.x, pt.y, c);
    };
    assert.ok(pick(sw.x, 0.45, sw.z) === sw, 'switch post at ' + yaw);
    assert.ok(pick(sw.x + 0.35, 1.2, sw.z) === sw, 'cabinet at ' + yaw);
    assert.ok(pick(captive.x, 0.9, captive.z) === captive, 'release at ' + yaw);
  }
  tap(sw); run(8);
  assert.ok(s.get('bridge').raised && c.puppet === captive);
});

// Only the DOM is synthetic. Exercise the live context, button listeners, pack item, gesture classifier and queue.
function withTouch(view, check) {
  function node() {
    const cs = new Set(), attrs = {}, events = {};
    return { children: [], dataset: {}, style: {},
      classList: { add: k => cs.add(k), remove: k => cs.delete(k), contains: k => cs.has(k),
        toggle: (k, on) => on ? cs.add(k) : cs.delete(k) },
      addEventListener: (k, fn) => { events[k] = fn; }, removeEventListener() {}, remove() {},
      appendChild(n) { this.children.push(n); }, replaceChildren() { this.children = []; },
      setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return attrs[k]; },
      click() { events.click({ stopPropagation() {} }); },
    };
  }
  const doc = Object.assign(node(), { createElement: node, body: node(), documentElement: node() });
  const globals = { window: node(), document: doc, innerWidth: 840, innerHeight: 370 };
  const saved = Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  try {
    Object.assign(globalThis, globals);
    const { hud, input } = view;
    const pack = Object.assign(Object.create(Knapsack.prototype), { hud, transport: node(), _tsig: '' });
    const touch = installTouch(hud);
    doc.documentElement.classList.add('mk-touch');
    const buttons = () => {
      pack._updateTransport(input.selection, hud.world);
      touch.update();
      return Object.fromEntries(pack.transport.children.map(b => [b.textContent, b]));
    };
    check({ pack, buttons, cancel: touch.cancel, root: doc.documentElement });
    touch.dispose();
  } finally {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

test('Lights Out finger-only knock-out, cuff from the pack, control, order, cancel and release', () => {
  const view = scene({ interactables: [{ kind: 'door', id: 'gate', x: 26, z: 20 }] });
  const { s, c, captive, input, tap, run } = view;
  withTouch(view, ({ buttons, pack, cancel }) => {
    assert.deepEqual(Object.keys(buttons()), ['Knock out']);
    buttons()['Knock out'].click();
    assert.equal(input.targeting?.abilityId, 'knockoutFist');
    tap(captive); run(1.2);
    assert.equal(captive.ko, 'stunned');
    pack.activate(knapsackView([c], s.world).items.find(it => it.id === 'handcuffs'));
    assert.equal(input.targeting?.abilityId, 'handcuff');
    tap(captive); run(2);
    assert.equal(captive.ko, 'bound');
    const x = c.x;
    c.x += 15;
    assert.ok(!buttons().Control, 'out of reach');
    c.x = x;
    buttons().Control.click();
    assert.equal(buttons().Control.getAttribute('aria-pressed'), 'true');
    tap(captive); run();
    assert.ok(c.puppet === captive);
    assert.deepEqual(Object.keys(buttons()), ['Order']);
    assert.equal(cancel.hidden, false);
    assert.equal(cancel.getAttribute('aria-label'), 'Release captive');
    buttons().Order.click();
    buttons();
    assert.equal(cancel.getAttribute('aria-label'), 'Cancel');
    cancel.click(); run();
    assert.ok(!input.targeting && c.puppet === captive);
    buttons().Order.click();
    tap(s.get('gate')); run(9);
    assert.ok(s.get('gate').open && c.x === 20);
    buttons();
    cancel.click(); run();
    assert.ok(!c.puppet && captive.ko === 'bound');
    buttons();
    assert.ok(cancel.hidden);
  });
});

test('Touch orders follow selection, house rules, camera tools, transport and pause', () => {
  const v = scene({ commandos: [{ role: 'greenberet', x: 20, z: 21 }, { role: 'spy', x: 30, z: 23 }] });
  const { input, hud, s, c, game } = v;
  withTouch(v, ({ buttons, root, pack, cancel }) => {
    const stale = buttons()['Knock out'];
    input.select([c, s.cmd('spy')]);
    assert.deepEqual(Object.keys(buttons()), []);
    stale.click();
    assert.ok(!input.targeting);
    input.select([s.cmd('spy')]);
    hud.cursor.mode = 'eye';
    buttons()['Knock out'].click();
    assert.ok(!hud.cursor.mode && input.targeting.abilityId === 'knockoutChloroform');
    input.select([c]);
    game.state = 'paused';
    assert.deepEqual(Object.keys(buttons()), []);
    game.state = 'playing';
    c.vehicle = {};
    assert.deepEqual(Object.keys(buttons()), []);
    c.vehicle = null;
    c.carrying = { kind: 'interactable' };
    assert.deepEqual(Object.keys(buttons()), []);
    c.carrying = v.captive; c.carryMode = 'shoulder';
    buttons();
    assert.ok(!pack.transport.classList.contains('captive') && pack.transport.children.length === 2);
    c.carrying = null; c.carryMode = null;
    c.buried = true;
    assert.deepEqual(Object.keys(buttons()), []);
    assert.equal(cancel.getAttribute('aria-label'), 'Dig out');
    c.buried = false;
    root.classList.remove('mk-touch');
    assert.deepEqual(Object.keys(buttons()), []);
  });
  for (const extra of [{ campaign: 'BEL' }, { commandos: [{ role: 'grethe', x: 20, z: 21 }] }]) {
    withTouch(scene(extra), ({ buttons }) => assert.deepEqual(Object.keys(buttons()), []));
  }
});
