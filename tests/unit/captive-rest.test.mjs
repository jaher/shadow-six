import { Group, Quaternion, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { ROOMS, HOIST_HOUSE } from '../../src/missions/expansion/e05_cold_iron.js';
import { seedKey } from '../../src/core/mission-ids.js';
import { actor } from '../../tools/characters/measure-heads.mjs';
import { UnitModel } from '../../src/art/unit-model.js';
import { BoneGuard, capturePose } from '../../src/art/pose-blend.js';
import { skinnedMinY } from '../../src/art/characters/skin-min.js';
import { bodyKit, bodyVertexList } from '../../src/art/body-kit.js';
import { restCaptive } from '../../src/art/captive-rest.js';

const guards = [
  ['k1', 'rifleman_v24', 60.168, 87.53, Math.PI / 2, ROOMS.keeper],
  ['cs1', 'sentry_v03', 65.337, 86.236, .41865, HOIST_HOUSE[0]],
  ['ko_gb', 'rifleman_v28', 8, 11, -Math.PI / 2],
];

for (const [id, body, x, z, heading, house] of guards) {
  test('KO ' + id + ' rests within the walls and off the Beret’s feet, then yields to control', async () => {
    const h = await actor(body, seedKey(house ? 'e05' : 'b00'), id);
    try {
      const root = new Group(), initial = new Vector3(x, 0, z);
      root.add(h.object); root.position.copy(initial); root.rotation.y = Math.PI / 2 - heading;
      const unit = { x, z, heading, alive: true, ko: 'bound', state: 'bound', world: { placement: { structures: house ? [house] : [] } } };
      const model = { root, unit, real: { inner: h }, clip: 'dead', _guard: new BoneGuard(), _lyingGround: () => () => 0 };
      h.setAnim('dead', { fade: 0 }); h.update(1/30);
      const hip = h.bones.pelvis, raw = hip.position.clone();
      assert.ok(restCaptive(model, 1/60));
      root.updateMatrixWorld(true);
      assert.ok(root.position.equals(initial));
      assert.deepEqual([unit.x, unit.z, unit.heading, unit.ko], [x, z, heading, 'bound']);
      const fitted = hip.position.clone(), p = new Vector3(), origin = new Vector3();
      for (const lod of ['LOD0', 'LOD1', 'LOD2']) {
        const low = { head: Infinity, trunk: Infinity, left: Infinity, right: Infinity };
        const floor = house ? .03 : 0;
        let side = Infinity;
        for (const mesh of lod === 'LOD0' ? [h.parts[lod], h.parts.headgear] : [h.parts[lod]]) {
          const W = mesh.geometry.attributes.skinWeight, parts = bodyKit(mesh), joints = mesh.skeleton.bones;
          mesh.getWorldPosition(origin);
          for (const i of parts.body) {
            mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
            // Match the shader's homogeneous bind inverse for quantized weights.
            p.addScaledVector(origin, 1 - W.getX(i) - W.getY(i) - W.getZ(i) - W.getW(i));
            const name = joints[parts.dom[i]].name;
            const part = /^Head$/.test(name) ? 'head' : /^(foot|ball)_l/.test(name) ? 'left'
              : /^(foot|ball)_r/.test(name) ? 'right' : /^(spine|pelvis)/.test(name) ? 'trunk' : null;
            if (part) low[part] = Math.min(low[part], p.y - floor);
            if (house) {
              const r = house.room;
              side = Math.min(side, Math.min(p.x - r.x0, r.x1 - p.x, p.z - r.z0, r.z1 - p.z) - house.width);
            } else side = Math.min(side, 12.175 - .20 - p.z);
          }
        }
        assert.ok(side > 0, id + ' ' + lod + ' wall or boot ' + side);
        for (const [part, y] of Object.entries(low)) assert.ok(y >= -.006 && y < .032, id + ' ' + lod + ' ' + part + ' ' + y);
      }
      model._guard.restore();
      assert.ok(hip.position.equals(raw));
      assert.ok(restCaptive(model, 1/60));
      assert.ok(hip.position.equals(fitted));
      model._guard.restore();
      const mesh = h.parts.LOD2, list = bodyVertexList(mesh), floor = house ? .03 : 0;
      const track = ['pelvis', 'Head', 'foot_l', 'foot_r', 'hand_l', 'hand_r'];
      const sample = () => track.map(k => h.bones[k].getWorldPosition(new Vector3()));
      let last;
      // Rise, interrupt control, lower, then fully wake. A zero-dt redraw
      // must not advance the transfer or clear its initial pose.
      for (const [state, ticks] of [['held', 63], ['bound', 55], ['held', 17], ['bound', 18], ['free', 74]]) {
        const down = state === 'bound';
        unit.puppetOf = state === 'held' ? {} : null;
        unit.ko = state === 'free' ? null : 'bound';
        unit.state = down ? 'bound' : 'active';
        model.clip = down ? 'dead' : 'idle';
        if (down && (!model._captiveRest || model._captiveRest.t === 1)) model._koSource = capturePose(model);
        h.setAnim(model.clip, { fade: .2 });
        for (let i = 0; i < ticks; ++i) {
          model._guard.restore();
          h.update(1/60);
          const active = restCaptive(model, 1/60);
          root.updateMatrixWorld(true);
          const now = sample();
          if (last) for (let j = 0; j < track.length; ++j) {
            const d = now[j].distanceTo(last[j]);
            assert.ok(d < [ .080, .120, .120, .120, .165, .165 ][j], id + ' ' + state + i + ' ' + track[j] + ' ' + d);
          }
          if (active) {
            const gap = skinnedMinY(mesh, { list }) - floor;
            assert.ok(gap > -.008 && gap < .028, id + ' ' + state + i + ' gap ' + gap);
          }
          if (i === 10) {
            const t = model._captiveRest.t;
            model._guard.restore();
            h.update(0);
            assert.ok(restCaptive(model, 0));
            assert.equal(model._captiveRest.t, t);
            root.updateMatrixWorld(true);
            sample().forEach((joint, j) => assert.ok(joint.distanceTo(now[j]) < .0001, 'paused ' + track[j]));
          }
          last = now;
        }
        model._guard.restore();
      }
      if (house) {
        // A free man still stands on the raised floor until he exits.
        assert.ok(model._captiveRest);
        assert.ok(root.position.equals(initial));
        root.position.x = house.room.x1 + .5;
        assert.equal(restCaptive(model, 1/60), false);
        root.position.copy(initial);
      }
      assert.equal(model._captiveRest, null);
      assert.equal(model._guard.size, 0);
      assert.ok(root.position.equals(initial));
    } finally {
      h.visor?.dispose(); h.uniform?.dispose();
    }
  });
}

test('E05 mq1 blends to the floor without inheriting the temporary carry transform', async () => {
  const h = await actor('sentry_v07', seedKey('e05'), 'mq1');
  try {
    const root = new Group(), body = new Group(), x = 81.941, z = 125.698;
    root.position.set(x, .0154, z); root.rotation.y = .52349;
    root.add(body); body.name = 'body'; body.add(h.object);
    const unit = { x, z, alive: true, ko: 'bound', state: 'bound', world: { placement: { structures: [ROOMS.magazine] } } };
    const real = { root, inner: h, getSocket: key => h.bones[key] };
    const m = Object.assign(Object.create(UnitModel.prototype), {
      root, real, unit, clip: 'dead', _guard: new BoneGuard(), _lyingGround: () => () => 0,
    });
    h.setAnim('dead', { fade: 0 }); h.update(1/60); root.updateMatrixWorld(true);
    const hip = h.bones.pelvis, pos = () => hip.getWorldPosition(new Vector3());
    let last = pos();
    m._blend = { pose: capturePose(m), p: last.clone(), q: hip.getWorldQuaternion(new Quaternion()), dur: .3, t: 0, fall: false };
    // In transport the body group can still be far from its new root.
    body.position.set(.18, 1.2, .35); body.rotation.x = .4;
    for (let i = 0; i < 22; i++) {
      m._guard.restore(); h.update(1/60); restCaptive(m, 1/60);
      if (m._blend) m._blendOutStep(1/60);
      const current = pos();
      assert.ok(last.distanceTo(current) < .065, 'pelvis step ' + i + ' ' + last.distanceTo(current));
      last = current;
    }
    assert.equal(m._blend, null);
    assert.ok(Math.hypot(last.x - unit.x, last.z - unit.z) < .15);
    assert.ok(last.y > .08 && last.y < .27);
  } finally {
    h.visor?.dispose(); h.uniform?.dispose();
  }
});
