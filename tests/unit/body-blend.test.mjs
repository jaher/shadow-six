import { AnimationClip, AnimationMixer, Group, NumberKeyframeTrack, Quaternion, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { BodyBlend } from '../../src/art/characters/body-blend.js';
import { seedKey } from '../../src/core/mission-ids.js';
import { actor } from '../../tools/characters/measure-heads.mjs';

function setup() {
  const mixer = new AnimationMixer(new Group()), blend = new BodyBlend();
  function make(name, axis, value) {
    const track = new NumberKeyframeTrack('.position[' + axis + ']', [0, 1], [value, value]);
    return mixer.clipAction(new AnimationClip(name, 1, [track]));
  }
  const idle = make('idle', 'x', 0), walk = make('walk', 'x', 1), run = make('run', 'x', 3);
  const aim = make('aim', 'y', 8).setEffectiveWeight(.25).play();
  const step = dt => {
    blend.advance(dt);
    mixer.update(dt);
    near(blend.layers.reduce((w, a) => w + a.action.getEffectiveWeight(), 0), 1);
    near(mixer.getRoot().position.y, 2);
    assert.ok(aim.isRunning());
    return mixer.getRoot().position.x;
  };
  return { blend, idle, walk, run, step };
}

test('one braking frame preserves the entire outgoing pose and leaves upper actions alone', () => {
  const { blend, idle, walk, run, step } = setup();
  blend.play(run, true, .2);
  near(step(1/60), 3);
  blend.play(walk, true, .2);
  const braking = step(1/60);
  near(braking, 3 - 2/12);
  blend.play(idle, true, .2);
  near(step(0), braking);
  near(step(1/60), braking * 11/12);
  near(step(11/60), 0);
  assert.equal(blend.layers.length, 1);
  assert.ok(!run.isScheduled() && !walk.isScheduled());
});

test('reversals preserve loop time, explicit cuts and clamped one-shots can restart', () => {
  const { blend, idle, walk, run, step } = setup();
  blend.play(walk, true, 0);
  step(.23);
  blend.play(run, true, .2);
  const x = step(.05);
  blend.play(walk, true, .2);
  near(walk.time, .28);
  near(step(0), x);
  for (let i = 0; i < 50; i++) {
    blend.play([idle, run, walk][i % 3], true, .2);
    step([.011, .026, .032][i % 3]);
    assert.ok(blend.layers.length <= 3);
  }
  blend.play(walk, false, 0);
  near(walk.time, 0);
  near(step(1.1), 1);
  assert.ok(walk.paused);
  blend.play(run, true, .2);
  step(.09);
  blend.play(walk, false, .2);
  assert.ok(!walk.paused);
  near(walk.time, 0);
  near(step(.24), 1);
  assert.ok(!blend.duration);
});

// Real rigs share their tactical pack geometry, including with later
// suites in the same process. Release every fixture even on assertion.
async function withActor(id, spawn, check) {
  const h = await actor(id, seedKey('m15'), spawn ?? id);
  try {
    check(h);
  } finally {
    h.visor?.dispose();
    h.uniform?.dispose();
  }
}

test('short run to walk to idle on the Paris guards, both commando libraries and guests', async () => {
  for (const [id, spawn] of [['sentry_v03', 'e5'], ['sentry_v05', 'e9'], ['sergeant_v02'],
    ['rifleman_v19'], ['greenberet'], ['sapper'], ['civ_tram_driver'], ['grethe']]) {
    await withActor(id, spawn, h => {
      h.object.rotation.y = Math.PI/2;
      h.setAnim('idle', { fade: 0 });
      let last, rot;
      for (let t = -36; t < 46; t++) {
        if (t === 8) h.setAnim('run', { speed: 3.8 });
        if (t === 22) h.setAnim('walk', { speed: .9 });
        if (t === 23) h.setAnim('idle');
        h.update(1/60);
        const head = h.bones.Head.getWorldPosition(new Vector3());
        const q = h.bones.Head.getWorldQuaternion(new Quaternion()).normalize();
        if (t >= 0) {
          assert.ok(head.distanceTo(last) < .085, id + ' head step at ' + t);
          assert.ok(q.angleTo(rot) < .15, id + ' head tilt at ' + t);
        }
        last = head;
        rot = q;
      }
      assert.equal(h.bodyBlend.layers.length, 1, id);
    });
  }
});

test('guard standing correction crosses the tactical detail boundary progressively in both directions', async () => {
  await withActor('sentry_v03', 'e5', h => {
    h.setAnim('idle', { fade: 0 });
    h.posture.enabled = false;
    h.update(1/60);
    near(h.posture.strength, 0);
    let last = h.bones.Head.getWorldPosition(new Vector3());
    for (const enabled of [true, false]) {
      h.posture.enabled = enabled;
      for (let i = 0; i < 12; i++) {
        h.update(1/60);
        const pos = h.bones.Head.getWorldPosition(new Vector3());
        assert.ok(pos.distanceTo(last) < .04);
        last = pos;
      }
      near(h.posture.strength, Number(enabled));
    }
  });
});
