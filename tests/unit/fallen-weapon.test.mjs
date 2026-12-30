import { test, assert } from './lib.mjs';
import { Group, Line3, Vector3, Matrix4, Quaternion } from 'three';
import { eachCast, withActors } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { swivel } from '../../src/art/characters/enemies/issue-links.js';
import { plantKnifeWeapon, releaseWeapon } from '../../src/art/fallen-weapon.js';

function holder(h, ready) {
  const root = new Group();
  root.rotation.y = 1.4;
  root.quaternion.premultiply(new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0), new Vector3(-.16, 1, -.21).normalize()));
  root.add(h.object);
  const m = { root, real: { inner: h } };
  const world = { time: 0, fx: { time: 0 }, groundY: (x, z) => .16 * x + .21 * z };
  const u = { world, alive: true, state: 'active' };
  h.setAnim(ready, { fade: 0, loop: true });
  for (let i = 0; i < 25; i++) h.update(1 / 60);
  root.updateMatrixWorld(true);
  assert.ok(h.weapon.visible, h.info.id);
  releaseWeapon(m, u, 0);
  Object.assign(u, { alive: false, deathTime: 0, state: 'dead', deathCause: 'shot' });
  return { m, u, root, world, w: h.weapon };
}

function clearance(w, world) {
  const p = new Vector3();
  let low = Infinity;
  for (let i = 0; i < w.geometry.attributes.position.count; i++) {
    w.getVertexPosition(i, p).applyMatrix4(w.matrixWorld);
    low = Math.min(low, p.y - world.groundY(p.x, p.z));
  }
  return low;
}

test('released rifles and sidearms stay visible, wait for impact and settle on a cross slope', async () => {
  const rows = [
    ['rifleman_v12', 'idle'], ['mg_v02', 'aim'], ['trooper_v00', 'aim'],
    ['trooper_v05', 'crawl_idle'], ['crew_v00', 'aim'], ['sergeant_v00', 'aim'],
  ];
  await eachCast(rows, async (actor, [id, ready]) => {
    const h = await actor(id);
    const { m, u, root, world, w } = holder(h, ready);
    const start = w.matrixWorld.clone();
    const pt = z => new Vector3(0, 0, z).applyMatrix4(w.matrixWorld);
    const points = [-.3, 0, w.userData.sockets.muzzle.z];
    let prev = points.map(pt), stop;
    h.setAnim(ready === 'crawl_idle' ? 'die_prone' : 'die', { fade: 0, loop: false });
    for (let tick = 0; tick < 100; tick++) {
      world.time = world.fx.time = tick / 60;
      m._arrival = tick < 36 ? { start: 0, until: .2 } : null;
      if (tick === 79) root.position.x += .32;
      h.update(1 / 60);
      root.updateMatrixWorld(true);
      const spine = h.bones.spine_03.matrixWorld.clone();
      releaseWeapon(m, u, tick <= 12 ? 1 : 0);
      root.updateMatrixWorld(true);
      assert.ok(w.visible, id + ' at ' + tick);
      assert.ok(h.bones.spine_03.matrixWorld.equals(spine));
      const now = points.map(pt);
      for (let i = 0; i < now.length; i++) {
        const d = now[i].distanceTo(prev[i]);
        assert.ok(d < .205, id + ' step ' + d + ' at ' + tick);
        if (tick <= 12) assert.ok(d < 1e-6, id + ' moved before impact ' + d + ' at ' + tick);
        if (tick > 70) assert.ok(now[i].distanceTo(stop[i]) < 1e-6, id + ' slid');
      }
      if (tick === 70) stop = now;
      prev = now;
    }
    const low = clearance(w, world);
    assert.ok(low > -.002 && low < .025, id + ' clearance ' + low);
    assert.ok(!w.matrixWorld.equals(start));
  });
});

test('a released shoulder sling follows both swivels without catching the elbow', async () => {
  // M13 e16, plus the other two slung long guns. A trap starts the
  // fall mid-stride. Test the actual moving strip on a cross slope.
  await eachCast(['rifleman_v25', 'mg_v02', 'trooper_v00'], async (actor, id) => {
    const h = await actor(id);
    showPortrait(h, id, true);
    const { m, u, root, world, w } = holder(h, 'walk');
    u.deathCause = 'trap';
    assert.ok(m._release.slung);
    const s = h.portrait.sling, ends = swivel[h.weaponName];
    const path = () => s.path.map(p => p.clone().applyMatrix4(s.mesh.matrixWorld));
    const length = a => a.reduce((d, p, i) => d + (i ? p.distanceTo(a[i - 1]) : 0), 0);
    let prev = path();
    const stowed = length(prev);
    h.setAnim('die', { fade: 0, loop: false });
    for (let tick = 1; tick <= 15; tick++) {
      world.time = tick / 60;
      h.update(1 / 60);
      root.updateMatrixWorld(true);
      releaseWeapon(m, u, 0);
      const label = id + ' tick ' + tick;
      assert.ok(w.visible && s.mesh.visible, label);
      const now = path();
      const [a, b] = ends.map(v => new Vector3(...v).applyMatrix4(w.matrixWorld));
      assert.ok(a.distanceTo(now[0]) < .0001 && b.distanceTo(now.at(-1)) < .0001, label);
      const line = new Line3(a, b), nearest = new Vector3();
      assert.ok(length(now) < stowed + .08, label + ' stretched sling');
      for (let i = 0; i < now.length; i++) {
        const p = now[i];
        assert.ok(p.distanceTo(line.closestPointToPoint(p, true, nearest)) < .21, label + ' snag');
        assert.ok(p.distanceTo(prev[i]) < .17, label + ' snapped back');
      }
      prev = now;
    }
  });
});

test('the palm follows the corrected hit position on a moving guard', withActors(async actor => {
  const h = await actor('rifleman_v12');
  const { m, u, root, world, w } = holder(h, 'aim');
  const socket = () => w.localToWorld(w.userData.sockets.grip_r.clone());
  const before = socket();
  // The displayed guard advances to the measured hit position.
  root.position.set(.08, 0, -.05);
  root.updateMatrixWorld(true);
  m._arrival = { start: 0, until: .30 };
  world.time = world.fx.time = .30;
  releaseWeapon(m, u, 1);
  const at = socket();
  assert.ok(at.distanceTo(before.add(root.position)) < .001);
  // His wrist has not moved relative to him. The rifle should still
  // be in his hand during the first 40 ms of the release.
  world.time = world.fx.time = .34;
  releaseWeapon(m, u, .97);
  assert.ok(socket().distanceTo(at) < .001);
}));

test('paired takedowns keep their choreography and plant the dropped stock once', withActors(async actor => {
  const h = await actor('mg_v04');
  const { m, u, w, world } = holder(h, 'idle');
  u.deathCause = 'knife';
  world.knifeKills = [{ v: u }];
  const initial = w.matrixWorld.clone();
  assert.equal(releaseWeapon(m, u, 0), false);
  assert.ok(w.matrixWorld.equals(initial));
  const pose = new Matrix4().makeRotationZ(Math.PI / 2).setPosition(.62, -.1, .14);
  plantKnifeWeapon(m, pose, .24);
  w.matrixWorld.copy(pose);
  const low = clearance(w, world);
  assert.ok(low > -.002 && low < .025, String(low));
  const other = new Matrix4().makeTranslation(.8, 0, 0);
  plantKnifeWeapon(m, other, 1);
  assert.ok(pose.equals(other));
}));

test('a falling sentry drops the rifle beside a wall and leaves the grid untouched', withActors(async actor => {
  const h = await actor('rifleman_v12');
  const { m, u, w, world } = holder(h, 'idle');
  const wall = (x, z) => z < -.71;
  world.grid = Object.freeze({ solidAt: wall });
  world.time = world.fx.time = 1.5;
  releaseWeapon(m, u, 0);
  const p = new Vector3();
  for (let i = 0; i < w.geometry.attributes.position.count; i++) {
    w.getVertexPosition(i, p).applyMatrix4(w.matrixWorld);
    assert.ok(!wall(p.x, p.z), String(p.z));
  }
  u.hiddenBody = true;
  assert.equal(releaseWeapon(m, u, 0), false);
  assert.ok(!m._release);
}));
