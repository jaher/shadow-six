import { Group, Triangle, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { CONFIG } from '../../src/config.js';
import { palmPoint } from '../../src/art/characters/commandos_a/ca_ik.js';
import { buildClip, recipes } from '../../src/art/body-clips.js';
import { BoneGuard, clipPose, writePose } from '../../src/art/pose-blend.js';
import { carrierContact, loadSway } from '../../src/art/transport-contact.js';
import { captureStart, poseTransported } from '../../src/art/transport-pose.js';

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
const play = (m, clip, k) => writePose(m, [{ pose: clipPose(m, clip, k, true), w: 1 }]);

// Fuel guard at checkpoint D1. Use the same UAL 'carried' track borrowed by
// guards at load time. Check the gloves and cuffs against the close skin.
async function pair(actor) {
  const beret = await actor('greenberet');
  const rifle = await actor('rifleman_v12', seedKey('m00'), 'guard_fuel');
  const carrier = model(beret, 'drag_idle', 'drag_grab', 'drag_release', 'drag_to_shoulder', 'shoulder_to_drag', 'put_down');
  const load = model(rifle, 'being_dragged');
  const clip = load.real.inner.clip, carry = (await actor('spy')).clip('carried');
  load.real.inner.clip = n => n === 'carried' ? carry : clip(n);
  const flat = () => 0, world = { groundY: flat };
  const c = { model: carrier, heading: Math.PI / 2, y: 0, world,
    dragHands: () => ({ x: 0, z: CONFIG.bodies.drag.reach }), _dragSpotOk: () => true };
  const u = load.unit = { alive: false, world, x: 0, y: 0, z: CONFIG.bodies.drag.offset };
  load._lyingGround = () => flat;
  function pose(kind, track, from, to, k) {
    u.z = from === 'shoulder' ? 0 : CONFIG.bodies.drag.offset;
    u.y = from === 'shoulder' ? 1.2 : 0;
    load.root.position.set(0, u.y, u.z);
    play(carrier, track, k);
    const st = { carrier: c, kind, k, from, to, spot: { x: 0, z: .65, heading: -Math.PI / 2 } };
    carrier.root.updateMatrixWorld(true);
    load.root.updateMatrixWorld(true);
    assert.ok(poseTransported(load, st));
    return st;
  }
  const mesh = rifle.parts.LOD0, joints = mesh.geometry.attributes.skinIndex, v = new Vector3();
  const names = mesh.skeleton.bones.map(b => b.name);
  function minimum(match, measure) {
    load.root.updateMatrixWorld(true);
    let best = Infinity;
    for (let i = 0; i < joints.count; i++) {
      if (!match.test(names[joints.getX(i)])) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      best = Math.min(best, measure(v));
    }
    assert.ok(Number.isFinite(best));
    return best;
  }
  function legGap(match, palm) {
    load.root.updateMatrixWorld(true);
    const { index } = mesh.geometry, triangle = new Triangle();
    const vertex = (i, p) => mesh.getVertexPosition(index.getX(i), p).applyMatrix4(mesh.matrixWorld);
    let gap = Infinity;
    for (let i = 0; i < index.count; i += 3) {
      if (!match.test(names[joints.getX(index.getX(i))])) continue;
      vertex(i, triangle.a); vertex(i + 1, triangle.b); vertex(i + 2, triangle.c);
      gap = Math.min(gap, triangle.closestPointToPoint(palm, v).distanceTo(palm));
    }
    return gap;
  }
  return { carrier, load, B: beret.bones, G: rifle.bones, pose, minimum, legGap };
}

test('drag pivots keep wrists within a natural bend, then both palms seat on the legs', withActors(async actor => {
  const { carrier, load, B, pose, legGap } = await pair(actor);
  const guard = new BoneGuard();
  for (const up of [true, false]) {
    for (const k of [.05, .14, .22, .3, .4, .47, .6, .7, .8, .92, 1]) {
      const st = up ? pose('toShoulder', 'drag_to_shoulder', 'drag', 'shoulder', k)
        : pose('toDrag', 'shoulder_to_drag', 'shoulder', 'drag', k);
      const before = B.hand_l.quaternion.clone();
      assert.ok(carrierContact(carrier, load, st, guard));
      for (const s of ['l', 'r']) {
        const wrist = point(B['hand_' + s]);
        const finger = point(B['middle_01_' + s]).sub(wrist);
        const forearm = wrist.sub(point(B['lowerarm_' + s]));
        const bend = finger.angleTo(forearm) * 180 / Math.PI;
        assert.ok(bend < 70, st.kind + ' ' + k + ' wrist ' + s + ' ' + bend);
        if (up && k === 1) {
          const palm = palmPoint(B, s, s === 'l' ? 1 : -1, .018);
          const gap = legGap(s === 'l' ? /^(thigh|calf)_r$/ : /^thigh_l$/, palm);
          assert.ok(gap < .026, s + ' palm to leg ' + gap);
        }
      }
      guard.restore();
      assert.ok(B.hand_l.quaternion.equals(before));
    }
  }
}));

test('the fuel guard’s sleeves settle on the ground during release and put-down', withActors(async actor => {
  const { load, pose, minimum } = await pair(actor);
  for (const drag of [true, false]) {
    for (const k of [.81, .87, .93, .98]) {
      const st = drag ? pose('release', 'drag_release', 'drag', 'lie', k) : pose('putDown', 'put_down', 'shoulder', 'lie', k);
      loadSway(load, st, 1 / 60);
      const cuff = minimum(/^(upperarm|lowerarm|hand)_/, v => v.y);
      assert.ok(cuff > -.01 && cuff < .02, st.kind + ' ' + k + ' sleeve height ' + cuff);
    }
  }
}));

test('feet-first grabs guide the shin before the shoulders and clear the passing face in either direction', withActors(async actor => {
  const { carrier, load, B, G, pose } = await pair(actor);
  for (const side of [-1, 1]) {
    play(load, 'dead', 1);
    load.root.position.set(0, 0, 1.265);
    const body = load._body();
    body.position.set(0, 0, 0);
    body.rotation.set(Math.PI - .23, side * .17, 0, 'YXZ');
    body.position.y = .16 - point(G.pelvis).y;
    captureStart(load);
    for (const k of [.21, .52, .55, .58, .6, .62, .64, .66, .68, .7]) {
      const st = pose('grab', 'drag_grab', 'lie', 'drag', k);
      assert.ok(carrierContact(carrier, load, st));
      const brow = point(G.Head);
      for (const s of ['l', 'r']) {
        const palm = palmPoint(B, s, s === 'l' ? 1 : -1);
        const wrist = point(B['hand_' + s]);
        const gap = Math.min(palm.distanceTo(brow), wrist.distanceTo(brow));
        assert.ok(gap > .155, side + ' at ' + k + ' ' + s + ' to head ' + gap);
      }
    }
  }
}));

test('the planted knee stays down until the hook reaches the sleeve', withActors(async actor => {
  const beret = await actor('greenberet');
  const m = model(beret, 'drag_idle', 'drag_grab');
  const mesh = beret.parts.LOD0, joints = mesh.geometry.attributes.skinIndex;
  const names = mesh.skeleton.bones.map(b => b.name), v = new Vector3();
  for (const k of [.43, .55, .66, .74, .81, .84, .9, .94]) {
    play(m, 'drag_grab', k);
    m.root.updateMatrixWorld(true);
    let boot = Infinity, knee = Infinity;
    for (let i = 0; i < joints.count; i++) {
      const name = names[joints.getX(i)];
      if (!/^(foot|ball|calf)_r$/.test(name)) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (name === 'calf_r') knee = Math.min(knee, v.y);
      else boot = Math.min(boot, v.y);
    }
    assert.ok(boot > -.015, k + ' right boot below grade ' + boot);
    if (k <= .74) {
      assert.ok(knee > -.01 && knee < .015, k + ' knee contact ' + knee);
      assert.ok(point(beret.bones.upperarm_r).y < .87, k + ' shoulder rose before hooking');
    }
  }
}));
