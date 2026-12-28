import { Group, Ray, Scene, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { makeSim, guard } from './abilsim.mjs';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { roundStrike } from '../../src/art/round-surface.js';
import { BloodSystem } from '../../src/render/blood/index.js';
import { fireBullet } from '../../src/abilities/weapons.js';
import { FX } from '../../src/render/fx.js';
import { RECIPES } from '../../src/render/vfx/effects.js';

function dress(h) {
  const root = new Group();
  root.position.set(20, 0, 20);
  root.rotation.y = Math.PI / 2;
  root.add(h.object);
  h.setAnim('idle', { loop: true, fade: 0 });
  for (let i = 0; i < 13; ++i) h.update(1 / 30);
  showPortrait(h, h.info.id, true);
  root.updateMatrixWorld(true);
  return { root, real: { inner: h, getSocket: name => h.bones[name] } };
}

test('visible strike matches a helmet, shirt and slung firearm on the displayed close rig', async () => {
  await eachCast(['sentry_v06', 'afrika_v00'], async (actor, id) => {
    const h = await actor(id, 'm09', 'e1'), model = dress(h);
    assert.ok(h.parts.LOD0.geometry.attributes.position.count > 16384);
    const hat = h.bones.Head.getWorldPosition(new Vector3());
    hat.y += h.info.headgear.type === 'm35' ? .15 : .11;
    const positions = new WeakMap();
    const chest = model.root.position.clone();
    chest.y += 1.4;
    assert.ok(h.parts.headgear, id);
    const shots = [[hat, 0, h.parts.headgear], [chest, 0], [chest, Math.PI]];
    if (id === 'afrika_v00') {
      assert.ok(h.weapon, id);
      // The centre ray just clears the rounded Kar98k fore-end. Probe
      // the coat behind the old square corner, the lip and the full stock.
      shots[2].push(h.parts.LOD0);
      for (const dz of [.005, .020]) {
        shots.push([chest.clone().add(new Vector3(0, 0, dz)), Math.PI, h.weapon]);
      }
    }
    for (const [endpoint, angle, expected] of shots) {
      const dir = new Vector3(-Math.cos(angle), .004, 0).normalize();
      const ray = new Ray(endpoint.clone().addScaledVector(dir, -1), dir);
      let first, d = Infinity;
      const q = new Vector3();
      model.root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const g = mesh.geometry, ix = g.index;
        if (!positions.has(mesh)) {
          positions.set(mesh, Array.from({ length: g.attributes.position.count }, (_, i) =>
            mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld)));
        }
        const v = positions.get(mesh);
        const get = i => v[ix ? ix.getX(i) : i];
        for (let i = 0, n = ix?.count ?? g.attributes.position.count; i < n; i += 3) {
          if (!ray.intersectTriangle(get(i), get(i + 1), get(i + 2), true, q)) continue;
          if (q.distanceTo(ray.origin) < d) {
            d = q.distanceTo(ray.origin);
            first = mesh;
          }
        }
      });
      assert.ok(first && d < 1.3, id);
      if (endpoint === chest && id === 'sentry_v06') assert.equal(first.name, 'Shirt facing');
      // Compare references without asking assert to dump the entire rig.
      if (expected) assert.ok(first === expected, `${id} expected ${expected.name}, hit ${first.name}`);
      const strike = roundStrike(model, endpoint, dir);
      assert.ok(strike.point.distanceTo(ray.at(d, q)) < .0002, first.name);
      assert.ok(strike.normal.dot(dir) <= 0);
      if (endpoint === hat) {
        assert.equal(strike.metal, h.info.headgear.type === 'm35');
      }
    }
  });
});

test('only drawn contact waits for the followed round. No muzzle-time puff, mark or stain', async () => {
  await eachCast([[true, false], [false, false], [true, true], [false, true]], async (actor, [blood, deferred]) => {
    const sim = makeSim({ commandos: [{ role: 'sniper', x: 34, z: 20, heading: Math.PI }],
      enemies: [guard('e1', 20, 20, 0)] }, { brains: false });
    const w = sim.world, sniper = sim.cmd('sniper'), target = sim.get('e1');
    w.game = { options: { blood } };
    const fx = w.fx = new FX(w, null);
    const marks = w.blood = new BloodSystem(w, new Scene(), { visual: true });
    const m = target.model = dress(await actor('sentry_v06', 'm16', 'e6'));
    let alarm;
    m.hitPose = () => ({});
    m.meetRound = () => {};
    fx.bulletCam = { launch: () => .4, dispose() {} };
    fx.vfx = { time: 0, spawn() {}, at(delay, fn) { alarm = { delay, fn }; }, dispose() {} };
    try {
      await marks.layersReady;
      w.events.deferring = deferred;
      fireBullet(w, sniper, target, 999, 'sniper', 'sniperRifle');
      w.events.deferring = false;
      if (deferred) assert.ok(w.events.flushLate() > 0);
      fx.posedShots();
      assert.equal(target.alive, false);
      assert.equal(alarm.delay, .4);
      assert.deepEqual(fx.items.map(r => r.kind), ['muzzle_flash']);
      assert.equal(marks.decals.length > 0, blood);
      assert.equal(marks.stains.has(target.id), blood);
      const snap = () => JSON.stringify(marks.serialize());
      assert.equal(snap().includes('_shot'), false);
      marks.update(.39);
      marks.frame();
      const layers = marks.layers, slots = () => layers.stains.units.get(target.id)?.n || 0;
      assert.equal(layers.decals.mesh.count, 0);
      assert.equal(slots(), 0);
      marks.update(.01);
      const before = snap();
      alarm.fn();
      marks.frame();
      assert.equal(snap(), before);
      assert.equal(layers.decals.mesh.count, marks.decals.length);
      assert.equal(slots() > 0, blood);
      assert.deepEqual(fx.items.map(r => r.kind), ['muzzle_flash', 'round_hit']);
      const p = fx.items.at(-1);
      assert.equal(Boolean(p.opts.body), blood);
      assert.ok(p.opts.y > 1.30 && p.opts.y < 1.50);
    } finally { marks.dispose(); fx.dispose(); }
  });
});

test('coat dust and steel flecks leave the hit surface. Censorship removes the optional mist', () => {
  const point = new Vector3(1, 1.45, 3), normal = new Vector3(0, 0, 1);
  for (const metal of [false, true]) for (const blood of [false, true]) {
    const items = [];
    const opts = { normal, metal, body: blood ? point : null };
    RECIPES.round_hit({ emit: e => items.push(e), n: n => n }, point, opts, () => .36);
    assert.equal(items.filter(i => i.hot).length, metal ? 4 : 0);
    assert.equal(items.filter(i => i.r === .16 && i.g === .018).length, blood ? 4 : 0);
    assert.ok(items.length <= 11 && items.length >= 5);
    for (const i of items) {
      assert.ok(new Vector3(i.x, i.y, i.z).distanceTo(point) <= .037);
      assert.ok(i.life < .40);
    }
  }
});

test('steel contact survives the helmet merging into both reduced body meshes', async () => {
  await eachCast(['sentry_v06', 'afrika_v00'], async (actor, id) => {
    const h = await actor(id, 'm09', 'e1'), model = dress(h);
    const at = h.bones.Head.getWorldPosition(new Vector3());
    const steel = h.info.headgear.type === 'm35';
    at.y += steel ? .15 : .11;
    showPortrait(h, id, false);
    for (const name of ['LOD0', 'LOD1', 'LOD2']) {
      h.setLOD(name);
      model.root.updateMatrixWorld(true);
      assert.ok(h.parts[name].visible);
      const hit = roundStrike(model, at, new Vector3(0, 0, -1));
      assert.equal(hit?.metal, steel, id + ' ' + name);
    }
  });
});

test('sidearm, Lee-Enfield and automatic rounds release the same posed surface on arrival without a camera', async () => {
  await eachCast(['pistol','leeEnfield','smg'], async (actor,weapon) => {
    const sim = makeSim({ commandos: [{ role: 'driver', x: 32, z: 20, heading: Math.PI }],
      enemies: [guard('e1', 20, 20, 0)] }, { brains: false });
    const w = sim.world, target = sim.get('e1');
    w.game = { options: { blood: false } };
    const fx = w.fx = new FX(w,null);
    const m = target.model = dress(await actor('sentry_v06','m16','e6'));
    let pose, arrival;
    m.hitPose = at => ({ loc: [at.x, at.z] });
    m.meetRound = (start,flight,shown) => { pose = {start, flight, shown}; };
    fx.vfx = { time: 0, spawn() {}, at(delay,fn) { arrival = {delay,fn}; }, dispose() {} };
    try {
      fireBullet(w, sim.cmd('driver'),target,999,weapon,weapon==='leeEnfield'?'rifle':weapon);
      fx.posedShots();
      assert.equal(target.alive,false);
      assert.deepEqual(pose.shown.loc,[20,20]);
      assert.equal(pose.flight,arrival.delay);
      assert.ok(pose.flight>.04 && pose.flight<.05);
      assert.deepEqual(fx.items.map(r=>r.kind),['muzzle_flash']);
      assert.ok(!fx.bulletCam);
      arrival.fn();
      const p=fx.items.at(-1);
      assert.equal(p.kind,'round_hit');
      assert.ok(p.opts.y>1.30 && p.opts.y<1.50);
      assert.ok(!p.opts.body, 'dry contact only');
    } finally { fx.dispose(); }
  });
});

test('impact follows the incoming direction and anatomical height only after arrival, including a paused draw', async () => {
  const { BoneGuard } = await import('../../src/art/pose-blend.js');
  const { takeImpulse, impactPose } = await import('../../src/art/impact-pose.js');
  await eachCast(['sentry_v06', 'afrika_v00'], async (actor, id) => {
    const h = await actor(id, 'm09', 'e1'), m = dress(h), b = h.bones;
    const unit = { world: { fx: { time: 0 } } };
    const guard = m._guard = new BoneGuard();
    const chest = b.spine_03.getWorldPosition(new Vector3());
    const head = b.Head.getWorldPosition(new Vector3());
    const q = b.Head.quaternion.clone();
    for (const x of [-1, 1]) {
      takeImpulse(m, chest, new Vector3(x, 0, 0), 2);
      unit.world.fx.time = 2;
      assert.equal(impactPose(m, unit), false);
      assert.ok(b.Head.quaternion.equals(q));
      unit.world.fx.time += .067;
      assert.equal(impactPose(m, unit), true);
      const hit = b.Head.getWorldPosition(new Vector3());
      assert.ok((hit.x - head.x) * x > .008, 'torso moves away from the shot');
      const recoil = b.Head.quaternion.angleTo(q);
      guard.restore();
      assert.equal(impactPose(m, unit), true);
      assert.ok(hit.distanceTo(b.Head.getWorldPosition(new Vector3())) < 1e-7, 'no accumulation on pause');
      guard.restore();
      takeImpulse(m, head, new Vector3(x, 0, 0), 2);
      assert.equal(impactPose(m, unit), true);
      assert.ok(b.Head.quaternion.angleTo(q) > recoil, 'direct hit drives the head first');
      guard.restore();
      unit.world.fx.time += .32;
      assert.equal(impactPose(m, unit), false);
      assert.ok(b.Head.quaternion.equals(q));
      assert.ok(b.Head.getWorldPosition(new Vector3()).distanceTo(head) < 1e-6);
    }
  });
});
