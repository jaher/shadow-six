// The wheel, bound zoom keys and direct control all use the same live view.
import { test, assert, near } from './lib.mjs';
import { Vector3 } from 'three';
import { CameraRig } from '../../src/engine/camera.js';
import { Input } from '../../src/engine/input.js';
import { TouchGame } from '../../src/input/touch-game.js';

function setup(width = 1280, height = 720) {
  const actor = { id: 1, x: 50, y: 0, z: 72, kind: 'commando', role: 'greenberet',
    state: 'active', stance: 'stand', alive: true, selected: true };
  const guard = { id: 2, x: 50, z: 63, y: 0, alive: true, kind: 'enemy' };
  const game = { state: 'playing', options: {}, enqueue: f => f() };
  const events = game.events = { emit() {} };
  game.world = actor.world = { game, events, groundY: () => 0,
    grid: { blockAt: () => false, walkableAt: () => true },
    commandos: [actor], enemies: [guard], entities: [actor, guard] };
  const input = game.input = new Input(game, null);
  const rig = game.cameraRig = new CameraRig({ input });
  rig.resize(width, height);
  rig.setBounds(110, 110);
  const v = game.cameraController = rig.active;
  v.setYaw(0);
  v.centerOn(51, 71);
  v.setZoom(2);
  const step = (frames = 40) => {
    for (let i = 0; i < frames; i++) rig.update(1/60);
    rig.syncMainCamera();
  };
  const key = code => {
    input._keyDown({ code, preventDefault() {} });
    input._keyUp({ code });
    step();
  };
  const zoom = sign => { v.zoomStep(sign); step(); };
  return { game, actor, guard, rig, v, input, key, zoom, step };
}

test('only needles within arm’s reach thin at the eye, except when sighting', () => {
  for (const role of ['sapper','greenberet','sniper']) {
    const { actor, game, v, zoom, step } = setup();
    actor.role=role;
    zoom(1);
    const cam=v.camera;
    const reach=()=>cam.userData.sprayCut;
    near(reach(), 0);
    zoom(1);
    // The foliage shader feathers the last 1.45 m of this range.
    assert.ok(reach()>1.5 && reach()<1.8);
    game.input.targeting={abilityId:'sniper'};
    step();
    near(reach(),role==='sniper'?13:1.69,.01);
    game.input.targeting=null;
    zoom(-1);
    step();
    near(reach(),0,.001);
    zoom(-1);
    assert.equal(v.camera,v.tactical);
    assert.ok(!v.camera.userData.sprayCut);
  }
});

test('map, shoulder, eyes and back retain framing, picking, self tools and the last detent', () => {
  for (const [w,h] of [[1280,720], [884,734], [360,740], [881,354]]) {
    const { rig, v, input, actor, guard, key, zoom } = setup(w,h);
    const old = rig.getState();
    zoom(1);
    const sh = v.shoulder, saved = v.camera.matrixWorld.clone(), projection = v.camera.projectionMatrix.clone();
    key('Equal');
    assert.equal(v.shoulder, sh);
    assert.equal(sh.eye, 1);
    assert.equal(sh.mix, 1);
    const eye = v.camera.position.clone();
    assert.ok(eye.y > 1.2 && eye.y < 2 && Math.hypot(eye.x-actor.x,eye.z-actor.z) < .4);
    assert.ok(rig.mainCamera.isPerspectiveCamera);
    const forward = v.camera.getWorldDirection(new Vector3());
    near(forward.dot(sh.focus.clone().sub(eye)), 3.6);
    const floor = v.screenToGround(w/2, h*.72);
    const ray = v.worldToScreen(floor.x, 0, floor.z);
    near(ray.x, w/2);
    near(ray.y, h*.72);
    const target = v.worldToScreen(guard.x, .9, guard.z);
    assert.ok(target.visible);
    assert.equal(input.resolveTarget({targeting:'enemy'}, target.x, target.y, actor), guard);
    assert.equal(input.resolveTarget({targeting:'self'}, target.x, target.y, actor), actor);
    assert.notEqual(input.pickEntity(w/2, h*.72), actor);
    key('NumpadAdd');
    assert.ok(eye.equals(v.camera.position));
    key('Minus');
    assert.equal(v.shoulder, sh);
    assert.equal(sh.eye, 0);
    assert.ok(saved.equals(v.camera.matrixWorld));
    assert.ok(projection.equals(v.camera.projectionMatrix));
    key('NumpadSubtract');
    assert.equal(v.camera, v.tactical);
    assert.deepEqual(rig.getState(), old);
  }
});

test('a prolonged pinch cannot skip a close view or rotate the map under the player', () => {
  const { game, rig, v, step, zoom } = setup(884,734);
  const touch = new TouchGame(game, null), old = rig.getState();
  let t = 0;
  function pinch(length, end) {
    const event = (type,id,x,y) => touch.handle(touch.gestures[type](id,x,y,t+=20));
    event('down',1,300,320);
    event('down',2,500,320);
    event('move',2,300+length,322);
    step();
    event('move',2,300+end,324);
    step();
    event('up',1,300,320);
    event('up',2,300+end,324);
    step();
  }
  zoom(1);
  pinch(212,204);
  assert.equal(v.shoulder.eye, 0);
  pinch(240,276);
  assert.equal(v.shoulder.eye, 1);
  pinch(188.5,193);
  assert.equal(v.shoulder.eye, 1);
  pinch(174,151);
  assert.equal(v.shoulder.eye, 0);
  assert.equal(v.shoulder.mix, 1);
  pinch(174,155);
  assert.equal(v.camera, v.tactical);
  assert.deepEqual(rig.getState(), old);
  assert.ok(!touch.log.some(e => e.type === 'tap'));
});

test('a repaint is stationary, a reversal is continuous, losing the host releases both lenses', () => {
  for (const state of [{vehicle:{}}, {captured:true}, {alive:false}, {selected:false}]) {
    const { v, rig, actor, zoom, step } = setup();
    zoom(1);
    v.zoomStep(1);
    step(10);
    const matrix = v.camera.matrixWorld.clone(), eye = v.shoulder.eye;
    rig.update(0);
    assert.ok(eye > 0 && eye < 1 && matrix.equals(v.camera.matrixWorld));
    v.zoomStep(-1);
    step(5);
    assert.ok(v.shoulder.eye > 0 && v.shoulder.eye < eye);
    zoom(1);
    assert.equal(v.shoulder.eye, 1);
    Object.assign(actor, state);
    step(40);
    assert.equal(v.shoulder.eye, 0);
    step(40);
    assert.equal(v.shoulder, null);
    assert.equal(v.camera, v.tactical);
  }
});
