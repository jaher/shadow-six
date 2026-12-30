import { Group, Line3, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { BoneGuard, clipPose, writePose } from '../../src/art/pose-blend.js';
import { poseTransported } from '../../src/art/transport-pose.js';
import { loadGait, loadSway } from '../../src/art/transport-contact.js';
import { shoulderLegs } from '../../src/art/shoulder-legs.js';

function model(h, fallback) {
  const root = new Group(), body = new Group();
  root.add(body);
  body.add(h.object);
  const inner = { bones: h.bones, clip: name => h.clip(name) || fallback.clip(name) };
  return { root, _body: () => body, real: { inner, getSocket: name => h.bones[name] } };
}

const position = joint => joint.getWorldPosition(new Vector3());
const play = (m, name, t) => assert.ok(writePose(m, [{ pose: clipPose(m, name, t, true), w: 1 }]), name);

test('M03 shoulder hold leaves the inner boot clear of both carriers at rest and through a stride', withActors(async actor => {
  const source = await actor('spy'), man = await actor('winter_v01', seedKey('m03'), 'e5');
  const mesh = man.parts.LOD0, skin = mesh.geometry.attributes.skinIndex;
  const names = mesh.skeleton.bones.map(b => b.name);
  const boot = [], thigh = [];
  for (let i = 0; i < skin.count; i++) {
    const name = names[skin.getX(i)];
    if (/^(foot|ball|calf)_r$/.test(name)) boot.push(i);
    if (name === 'thigh_r') thigh.push(i);
  }
  assert.ok(boot.length && thigh.length);
  const v = new Vector3(), near = new Vector3();
  for (const who of ['greenberet', 'spy']) {
    const h = who === 'spy' ? source : await actor(who);
    const carrier = model(h, source), load = model(man, source);
    const st = { kind: 'hold', from: 'shoulder', to: 'shoulder', k: 1, carrier: { model: carrier, x: 0, z: 0 } };
    const guard = new BoneGuard();
    const yaw = who === 'spy' ? .9 : -.23;
    carrier.root.rotation.y = yaw;
    load.root.rotation.y = yaw + Math.PI;
    const dt = 1 / 30;
    for (let frame = 0; frame <= 36; frame++) {
      guard.restore();
      const d = 1.55 * dt * frame;
      const c = st.carrier;
      c.x = d * Math.sin(yaw); c.z = d * Math.cos(yaw);
      carrier.root.position.set(c.x, 0, c.z);
      load.root.position.set(c.x, 1.2, c.z);
      play(carrier, frame ? 'carry_walk' : 'carry_idle', (frame % 31) / 31);
      play(load, 'carried', 0);
      carrier.root.updateMatrixWorld(true);
      load.root.updateMatrixWorld(true);
      assert.ok(poseTransported(load, st, guard));
      loadGait(load, st, dt, guard);
      loadSway(load, st, dt, guard);
      shoulderLegs(load, st, guard);
      load.root.updateMatrixWorld(true);
      const thighLine = new Line3(position(h.bones.thigh_r), position(h.bones.calf_r));
      const face = position(h.bones.Head);
      let stride = Infinity, head = Infinity;
      for (const i of boot) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        stride = Math.min(stride, v.distanceTo(thighLine.closestPointToPoint(v, true, near)));
      }
      for (const i of thigh) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        head = Math.min(head, v.distanceTo(face));
      }
      const label = who + ' shoulder frame ' + frame;
      assert.ok(stride > .14, label + ' load boot or calf to thigh centreline ' + stride);
      assert.ok(head > .10, label + ' load thigh to head centre ' + head);
    }
  }
}));
