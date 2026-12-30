// The direct pickup has a different starting pose and grip from a drag.
// Measure real boot vertices before the belt clears the carrying soldier.
import { Group, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { BoneGuard, clipPose, writePose } from '../../src/art/pose-blend.js';
import { captureStart, groundDraggedLegs, poseTransported, transportState } from '../../src/art/transport-pose.js';
import { clearRoll } from '../../src/art/captive-rest.js';
import { skinnedMinY } from '../../src/art/characters/skin-min.js';

test('M03 and M00 direct shoulder lift rolls on the boot without a first-frame jump', withActors(async actor => {
  const ground = () => 0, world = { groundY: ground };
  const gb = await actor('greenberet');
  const carrier = { world, model: { root: new Group(), real: { getSocket: n => gb.bones[n] } }, y: 0 };
  carrier.model.root.add(gb.object);
  const buddy = await actor('spy');
  for (const [map, id, tag] of [['m03', 'winter_v01', 'e5'], ['m00', 'rifleman_v12', 'guard_fuel']]) {
    const h = await actor(id, seedKey(map), tag);
    const root = new Group(), body = new Group(), guard = new BoneGuard();
    root.add(body);
    body.add(h.object);
    const inner = { parts: h.parts, bones: h.bones, clip: n => n === 'carried' ? buddy.clip(n) : h.clip(n) };
    const load = { world, y: 0, alive: false, pendingLift: { by: carrier, t: 0, dur: 1 } };
    const m = { root, unit: load, _body: () => body, _guard: guard, _lyingGround: () => ground,
      real: { inner, getSocket: n => h.bones[n] } };
    const mesh = h.parts.LOD0, feet = { l: [], r: [] }, si = mesh.geometry.attributes.skinIndex;
    for (let i = 0; i < si.count; i++) {
      const side = /^(?:ball|foot)_([lr])$/.exec(mesh.skeleton.bones[si.getX(i)].name)?.[1];
      if (side) feet[side].push(i);
    }
    for (const yaw of [-1.4, 1.4]) {
      root.position.z = 1.13;
      root.rotation.y = yaw;
      body.position.set(0, 0, 0);
      body.quaternion.identity();
      writePose(m, [{ pose: clipPose(m, 'dead', 1, true), w: 1 }]);
      root.updateMatrixWorld(true);
      body.position.y = -.018 - Math.min(...Object.values(feet).map(list => skinnedMinY(mesh, { list })));
      root.updateMatrixWorld(true);
      const captured = captureStart(m), key = id + '/' + yaw;
      const hip = () => h.bones.pelvis.getWorldPosition(new Vector3());
      for (let frame = 0; frame <= 30; frame++) {
        guard.restore();
        load.pendingLift.t = frame / 60;
        const st = transportState(load);
        assert.ok(poseTransported(m, st, guard));
        groundDraggedLegs(m, load, 1 / 60, guard, 0);
        clearRoll(m, st);
        root.updateMatrixWorld(true);
        assert.ok(Number.isFinite(hip().y), key + ' finite ' + frame);
        assert.equal(load.pendingLift.t, frame / 60);
        assert.equal(root.position.z, 1.13);
        if (frame === 0) assert.ok(hip().distanceTo(captured.pel) < .001, key + ' lifted early');
        for (const [s, list] of Object.entries(feet)) {
          const y = skinnedMinY(mesh, { list });
          if (frame >= 12 && frame <= 28) {
            assert.ok(y > -.01 && y < .018, key + ' unsupported ' + s + ' boot at ' + frame + ': ' + y);
          }
        }
      }
    }
  }
}));
