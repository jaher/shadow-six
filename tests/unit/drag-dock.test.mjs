// Exercise the load's last paired key, the real Commando tow and the
// first interpolated draw. An isolated pelvis omits the hand pull so
// placement errors cannot be masked by the carrier's IK.
import { AnimationClip, Bone, Group, QuaternionKeyframeTrack, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { captureStart, DRAG_POSE, poseTransported } from '../../src/art/transport-pose.js';

function setup(kind, side = 0) {
  const sim = makeSim({ commandos: [{ role: 'greenberet', x: 10, z: 10 }],
    enemies: [guard('load', 10, 10)] }, { brains: false });
  const c = sim.cmd('greenberet'), u = sim.get('load'), w = sim.world;
  c.heading = Math.PI / 2;
  w.drawGroundY = (x, z) => .02 * (z - 10) + .01 * (x - 10);
  u.x = c.x + side;
  u.z = c.z + (kind === 'grab' ? 1.19 : 0);
  u.y = kind === 'grab' ? 0 : 1.2;
  u.savePrev();
  const root = new Group(), body = new Group(), pelvis = new Bone();
  root.position.set(u.x, u.y + w.drawGroundY(u.x, u.z), u.z);
  root.add(body);
  body.add(pelvis);
  const clip = new AnimationClip('pose', 1, [new QuaternionKeyframeTrack('pelvis.quaternion', [0], [0, 0, 0, 1])]);
  const inner = { clip: () => clip, bones: { pelvis } };
  const model = { unit: u, root, _body: () => body, real: { inner, getSocket: n => inner.bones[n] } };
  c.model = { root: new Group() };
  c.model.root.position.set(c.x, c.y, c.z);
  captureStart(model);
  function pose(phase) {
    assert.ok(poseTransported(model, { carrier: c, ...phase, to: 'drag', k: 1 }));
    return pelvis.getWorldPosition(new Vector3());
  }
  const last = () => pose({ kind, from: kind === 'grab' ? 'lie' : 'shoulder' });
  const hold = () => pose({ kind: 'hold', from: 'drag' });
  return { c, u, w, root, last, hold };
}

for (const [kind, side] of [['grab', 0], ['grab', .28], ['toDrag', 0]]) {
  test('drag arrival at the actual first tow including relief and alpha zero, ' + kind + ' side ' + side, () => {
    const { c, u, root, last, hold, w } = setup(kind, side);
    const state = () => [u.x, u.y, u.z, u.heading, c._dragTrail, ...root.position.toArray()];
    const before = state(), end = last();
    assert.deepEqual(state(), before, 'preview left the game and its root unchanged');
    u.carriedBy = c;
    c._placeDragged(u);
    const committed = new Vector3(u.x, u.y + w.drawGroundY(u.x, u.z), u.z);
    for (const a of [0, .25, .5, 1]) {
      root.position.lerpVectors(new Vector3(...before.slice(-3)), committed, a);
      near(hold().distanceTo(end), 0, 1e-6, 'handoff ' + a);
    }
    near(end.y, committed.y + DRAG_POSE.lift);
    near(end.x, u.x);
    near(end.z, u.z);
  });
}

test('drag arrival leaves a blocked first tow to the gameplay search', () => {
  const { c, u, w, last } = setup('toDrag');
  w.grid.walkableLine = () => false;
  const p = last();
  near(p.z, u.z);
  near(p.x, u.x);
  near(p.y, c.y + DRAG_POSE.lift);
});
