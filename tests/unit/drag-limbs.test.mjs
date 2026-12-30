// M00 D1, Green Beret and the fuel guard. Exercise the authored tracks
// on skinned people, including the taller commando as a downed buddy.
import { Group, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { CONFIG } from '../../src/config.js';
import { buildClip, recipes } from '../../src/art/body-clips.js';
import { clipPose, writePose } from '../../src/art/pose-blend.js';
import { carrierContact } from '../../src/art/transport-contact.js';
import { captureStart, DRAG_HEEL, dragGroundWeight, groundDraggedLegs, poseTransported } from '../../src/art/transport-pose.js';

// Compose the paired tracks on the source rigs without changing the shared clip library.
function model(h, ...names) {
  const clips = new Map(), all = new Map(recipes());
  for (const name of names) {
    const recipe = all.get(name);
    for (const layer of recipe.layers) if (layer.src && !clips.has(layer.src)) clips.set(layer.src, h.clip(layer.src));
    const clip = buildClip(clips, name, recipe);
    assert.ok(clip, name);
    clips.set(name, clip);
  }
  const root = new Group(), body = new Group();
  root.add(body);
  body.add(h.object);
  const inner = { object: h.object, bones: h.bones, clip: n => clips.get(n) || h.clip(n) };
  return { root, _body: () => body, real: { inner, getSocket: n => h.bones[n] } };
}

const point = bone => bone.getWorldPosition(new Vector3());

test('drag grip leaves both hands of the load beside his hips and free of the carrier', withActors(async actor => {
  const beret = await actor('greenberet');
  const cm = model(beret, 'drag_idle');
  const hold = { carrier: { model: cm }, kind: 'hold', from: 'drag', to: 'drag', k: 1 };
  for (const [id, tag] of [['rifleman_v12', 'guard_fuel'], ['greenberet', 'greenberet']]) {
    const h = await actor(id, seedKey('m00'), tag);
    const m = model(h, 'being_dragged');
    m.root.position.z = CONFIG.bodies.drag.offset;
    writePose(cm, [{ pose: clipPose(cm, 'drag_idle', .56), w: 1 }]);
    writePose(m, [{ pose: clipPose(m, 'dead', 1, true), w: 1 }]);
    captureStart(m);
    assert.ok(poseTransported(m, { ...hold, kind: 'grab', from: 'lie', k: .8 }));
    writePose(m, [{ pose: clipPose(m, 'being_dragged', .56), w: 1 }]);
    cm.root.updateMatrixWorld(true);
    m.root.updateMatrixWorld(true);
    assert.ok(poseTransported(m, hold));
    // As in carry-legs, allow the solver three iterations for a scaled skeleton.
    for (let i = 0; i < 3; i++) groundDraggedLegs(m, { world: { groundY: () => 0 } }, 1 / 30);
    assert.ok(carrierContact(cm, m, hold));
    m.root.updateMatrixWorld(true);
    const hip = point(h.bones.pelvis);
    for (const s of ['l', 'r']) {
      const shoulder = point(h.bones['upperarm_' + s]), wrist = point(h.bones['hand_' + s]);
      const grip = point(beret.bones['hand_' + s]);
      const label = id + ' ' + s;
      assert.ok(grip.distanceTo(shoulder) < .06, label + ' armpit');
      near(point(h.bones['foot_' + s]).y, DRAG_HEEL, .01, label + ' ankle');
      assert.ok(Math.abs(wrist.z - hip.z) < .20 && wrist.y < shoulder.y - .14, label + ' limp arm');
    }
    const mesh = h.parts.LOD0, joints = mesh.geometry.attributes.skinIndex;
    const v = new Vector3();
    let count = 0;
    for (let i = 0; i < joints.count; i++) {
      const name = mesh.skeleton.bones[joints.getX(i)].name;
      if (!/^(hand|index|middle|ring|pinky|thumb)_/.test(name)) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      assert.ok(v.y > 0 && v.z > .4, id + ' ' + name + ' against the ground or carrier');
      count++;
    }
    assert.ok(count > 100);
  }
}));

test('M00 shoulder transfers clear the head, support the waist and turn the boot sole onto the floor', withActors(async actor => {
  const beret = await actor('greenberet');
  const load = await actor('rifleman_v12', seedKey('m00'), 'guard_fuel');
  const cm = model(beret, 'drag_idle', 'drag_to_shoulder', 'shoulder_to_drag', 'put_down', 'lift_to_shoulder');
  const m = model(load, 'being_dragged');
  // Enemies borrow 'carried' from commando_anims.glb at startup.
  // The guard fixture loads the enemy library only. Use the same UAL
  // rotations from a commando_b actor for the folded shoulder pose.
  const read = m.real.inner.clip, source = await actor('spy');
  const carried = source.clip('carried');
  assert.ok(carried);
  m.real.inner.clip = name => name === 'carried' ? carried : read(name);
  const y = () => 0;
  const world = { groundY: y }, carrier = { model: cm, world, heading: Math.PI / 2, y: 0,
    dragHands: () => ({ x: 0, z: CONFIG.bodies.drag.reach }), _dragSpotOk: () => true };
  const u = m.unit = { alive: false, world, x: 0, y: 0, z: CONFIG.bodies.drag.offset };
  m._lyingGround = () => y;
  const apply = (m, n, k) => writePose(m, [{ pose: clipPose(m, n, k, true), w: 1 }]);
  // Use the actual close skin. The ankle itself clears the plane even when the toes are buried.
  const mesh = load.parts.LOD0, joints = mesh.geometry.attributes.skinIndex, v = new Vector3();
  const names = mesh.skeleton.bones.map(b => b.name);
  function support(center) {
    let hand = Infinity, sole = Infinity, face = Infinity;
    for (let i = 0; i < joints.count; i++) {
      const name = names[joints.getX(i)];
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (/^(lowerarm|hand|index|middle|ring|pinky|thumb)_/.test(name)) hand = Math.min(hand, v.y);
      if (/^(foot|ball)_/.test(name)) sole = Math.min(sole, v.y);
      face = Math.min(face, v.distanceToSquared(center));
    }
    return { hand, sole, face: Math.sqrt(face) };
  }
  function draw(kind, clip, from, to, k) {
    u.z = from === 'shoulder' ? 0 : CONFIG.bodies.drag.offset;
    u.y = from === 'shoulder' ? 1.2 : 0;
    m.root.position.set(0, u.y, u.z);
    apply(cm, clip, k);
    const st = { carrier, kind, k, from, to, spot: { x: 0, z: .65, heading: -Math.PI / 2 } };
    cm.root.updateMatrixWorld(true);
    m.root.updateMatrixWorld(true);
    assert.ok(poseTransported(m, st));
    u.state = 'carried';
    u.carriedBy = carrier;
    carrier.carryTransition = { kind, t: k, dur: 1, spot: st.spot };
    carrier.carryMode = from;
    groundDraggedLegs(m, u, 1 / 60, null, dragGroundWeight(st), 0);
    assert.ok(carrierContact(cm, m, st) || kind === 'putDown');
    m.root.updateMatrixWorld(true);
    const head = point(load.bones.Head).distanceTo(point(beret.bones.Head));
    const chest = point(load.bones.hand_l).distanceTo(point(beret.bones.spine_03));
    const { hand, sole, face } = support(point(beret.bones.Head));
    const waist = point(load.bones.pelvis), grip = point(beret.bones.hand_r).distanceTo(waist);
    const label = kind + ' ' + k;
    assert.ok(head > .25, label + ' heads');
    assert.ok(face > .10, label + ' carrier brow to nearest skinned vertex');
    assert.ok(chest > .33, label + ' wrist swept across the chest');
    assert.ok(sole > -.01, label + ' boot below ground');
    if (kind === 'putDown') {
      assert.ok(hand > -.01, label + ' glove below ground');
      if (k >= .77) assert.ok(hand < .02, label + ' glove not supported');
    } else {
      const high = kind === 'toShoulder' ? k : 1 - k;
      if (high < .6) assert.ok(sole < .035, label + ' feet hanging clear during pivot');
      if (high >= .36 && high <= .58) assert.ok(grip < .28, label + ' waist unsupported');
    }
  }
  for (const k of [.075, .1, .125, .15, .2, .3, .38, .45, .5, .55, .64, .72, .76, .81, .88, .95]) {
    draw('toShoulder', 'drag_to_shoulder', 'drag', 'shoulder', k);
  }
  for (const k of [.08, .16, .22, .27, .32, .37, .45, .5, .54, .61, .71, .78, .82, .845, .875, .911, .96]) {
    draw('toDrag', 'shoulder_to_drag', 'shoulder', 'drag', k);
  }
  for (const k of [.667, .6875, .708, .77, .8, .84, .875, .92, .98]) draw('putDown', 'put_down', 'shoulder', 'lie', k);
}));
