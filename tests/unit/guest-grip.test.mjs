/**
 * LIGHTS OUT guests r13 (verify-r8 #21 and Tonino's stone): held props sit IN the palm and the hand closes round them
 * (src/art/characters/guests/weapons.js palmFrame / solveGrip / applyGrip), on a synthetic right hand: fingers along -X,
 * palm facing -Y (down), the index finger at +Z - the bind pose of a T-posed right hand.
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { palmFrame, solveGrip, applyGrip, bindLocal, GRIP_R, GRIP_IN, PROP_OPTS, propPhase } from '../../src/art/characters/guests/weapons.js';

// knuckle (across, along from the wrist) of each finger, phalanx lengths (m): a woman's hand, as the guests' bodies
const FING = { index: [0.024, 0.093, [0.026, 0.022, 0.02]], middle: [0, 0.095, [0.032, 0.026, 0.021]],
  ring: [-0.018, 0.09, [0.03, 0.024, 0.02]], pinky: [-0.035, 0.082, [0.024, 0.018, 0.017]] };
function hand() {
  const root = new THREE.Object3D(), bones = {};
  const bone = (name, parent, pos) => {
    const b = new THREE.Bone(); b.name = name; (parent || root).add(b);
    parent ? b.position.copy(pos.clone().sub(parent.userData.at)) : b.position.copy(pos);
    b.userData.at = pos.clone(); bones[name] = b; return b;
  };
  const h0 = bone('hand_r', null, new THREE.Vector3(0, 0, 0));
  for (const [f, [ac, al, L]] of Object.entries(FING)) {
    let p = new THREE.Vector3(-al, 0, ac), parent = h0;
    ['01', '02', '03', '04_leaf'].forEach((k, i) => {
      parent = bone(`${f}_${k}_r`, parent, p.clone());
      if (i < 3) p = p.clone().add(new THREE.Vector3(-L[i], 0, 0));
    });
  }
  // the thumb: out from the heel of the hand towards the index side and down (the palm side), as a relaxed hand
  let tp = h0;
  for (const [k, pos] of [['01', [-0.034, -0.004, 0.022]], ['02', [-0.046, -0.022, 0.04]], ['03', [-0.068, -0.038, 0.056]], ['04_leaf', [-0.094, -0.05, 0.07]]]) {
    tp = bone(`thumb_${k}_r`, tp, new THREE.Vector3(...pos));
  }
  root.updateMatrixWorld(true);
  // a skinned mesh carries the bind pose (bindLocal reads it from the bone inverses)
  const list = Object.values(bones);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()); root.add(mesh);
  mesh.bind(new THREE.Skeleton(list));
  return { object: root, bones };
}
const PACK = [0.0565, 0.085, 0.0215];   // weapons_b cig_pack: X, Y (the long side), Z (the thickness)

test('palmFrame: n points out of the palm (the side the fingers close to), not out of the back of the hand', () => {
  const h = hand(), F = palmFrame(h.bones, 'r');
  assert.ok(F.n.distanceTo(new THREE.Vector3(0, -1, 0)) < 1e-6, `n ${F.n.toArray().map((v) => v.toFixed(3))} = -Y (palm down)`);
  assert.ok(F.along.distanceTo(new THREE.Vector3(-1, 0, 0)) < 1e-6 && Math.abs(F.across.z - 1) < 1e-6, 'along the fingers, across little -> index');
  // r12 took along x across: the back of the hand (the pack sat on the knuckles)
  assert.ok(new THREE.Vector3().crossVectors(F.along, F.across).dot(F.n) < -0.99, 'the r12 normal was the opposite one');
});

test('solveGrip: every finger closes on a pack in the palm, as far as it goes without passing into it', () => {
  const h = hand();
  const F = palmFrame(h.bones, 'r');
  const box = new THREE.Mesh(new THREE.BoxGeometry(...PACK));
  // in the palm: its thickness on n, its length across the hand, its centre 28.5 mm out of the bones' line
  const centre = F.o.clone().addScaledVector(F.n, 0.0285).addScaledVector(F.along, -0.004);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(F.across, F.n), F.across, F.n).setPosition(centre);
  h.bones.hand_r.add(box); box.applyMatrix4(h.bones.hand_r.matrixWorld.clone().invert().multiply(m)); h.object.updateMatrixWorld(true);
  const bind = bindLocal(h);
  assert.ok(bind.size >= 20, 'bind pose from the skinned mesh');
  const grip = solveGrip(h, box, 'r');
  assert.ok(grip && grip.length === 15, `5 chains x 3 joints (${grip && grip.length})`);
  for (const g of grip) assert.ok(Math.abs(g.bone.quaternion.angleTo(bind.get(g.bone))) < 1e-9, `${g.bone.name} left as it was`);
  applyGrip(h, grip, 1); h.object.updateMatrixWorld(true);
  const inv = box.matrixWorld.clone().invert(), half = new THREE.Vector3(...PACK).multiplyScalar(0.5);
  const dist = (p) => { const q = p.clone().applyMatrix4(inv); return Math.hypot(Math.max(Math.abs(q.x) - half.x, 0), Math.max(Math.abs(q.y) - half.y, 0), Math.max(Math.abs(q.z) - half.z, 0)); };
  const wp = (n) => h.bones[n].getWorldPosition(new THREE.Vector3());
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const P = ['01', '02', '03', '04_leaf'].map((k) => wp(`${f}_${k}_r`));
    let near = Infinity;
    for (let k = 0; k < 3; k++) for (let s = 0; s <= 8; s++) {
      const d = dist(P[k].clone().lerp(P[k + 1], s / 8)) - GRIP_R.finger[k];
      assert.ok(d > -1e-4, `${f} phalanx ${k + 1} outside the pack (${(d * 1000).toFixed(2)} mm)`);
      near = Math.min(near, d);
    }
    assert.ok(near < 0.004, `${f} comes to rest on the pack (${(near * 1000).toFixed(1)} mm)`);
    assert.ok(P[3].clone().sub(F.o).dot(F.n) > 0.02, `${f}'s tip on the palm side of the hand`);
  }
  // weight 0.5 lies between the clip's pose and the grip
  const h2 = hand(); const g2 = grip.map((g) => ({ bone: h2.bones[g.bone.name], q: g.q }));
  applyGrip(h2, g2, 0.5);
  const a = h2.bones.middle_01_r.quaternion.angleTo(bindLocal(h2).get(h2.bones.middle_01_r)), full = g2.find((g) => g.bone.name === 'middle_01_r').q.angleTo(bindLocal(h2).get(h2.bones.middle_01_r));
  assert.ok(Math.abs(a - full / 2) < 0.02, 'half way at w 0.5');
});

// r14 (verify-r9 #21, Tonino's stone at throw_stone 0.06 s): the throwables show only once the hand is off the hip and
// closed - the fingers close from the clip's start to showAt and the prop shows from then, in the closed hand
test('propPhase: the pack and the stone show only from showAt, in a hand already closed; the hand opens after the release', () => {
  const D = 0.95;
  for (const [prop, clips] of [['cig_pack', ['throw_lark', 'throw_lark_aux', 'throw_tonino']], ['stone', ['throw_stone']]]) {
    const o = PROP_OPTS[prop];
    for (const clip of clips) {
      const at = o.showAt[clip];
      // measured (r14 tools/propclear.mjs): the prop's box >= 4 cm off the body from 0.08 s (Larks) / 0.10 s (Tonino),
      // cold or faded in from the idle or the walk; before that it lay on the skirt / the trouser leg
      assert.ok(at >= (clip === 'throw_tonino' || clip === 'throw_stone' ? 0.10 : 0.08), `${prop} ${clip}: showAt ${at} s after the hand clears the body`);
      for (const t of [0, 0.03, 0.06, at - 0.005]) {
        const ph = propPhase(o, clip, t, D);
        assert.equal(ph.show, false, `${prop} ${clip} hidden at ${t.toFixed(3)} s`);
      }
      const at0 = propPhase(o, clip, at, D);
      assert.ok(at0.show && Math.abs(at0.grip - 1) < 1e-9, `${prop} ${clip}: shows at ${at} s in a closed hand (grip ${at0.grip})`);
      const mid = propPhase(o, clip, at / 2, D);
      assert.ok(mid.grip > 0.3 && mid.grip < 0.7, `${prop} ${clip}: the hand half closed half way to showAt (${mid.grip.toFixed(2)})`);
      for (const t of [0.15, 0.25, 0.39]) { const ph = propPhase(o, clip, t, D); assert.ok(ph.show && ph.grip === 1, `${prop} ${clip} held at ${t} s`); }
      const rel = (o.hideAfterBy?.[clip] ?? o.hideAfter) * D;
      assert.equal(propPhase(o, clip, rel + 0.01, D).show, false, `${prop} ${clip} let go after the release`);
      assert.ok(propPhase(o, clip, rel + 0.035, D).grip < 0.6 && propPhase(o, clip, rel + 0.08, D).grip === 0, `${prop} ${clip}: the hand opens after the release`);
    }
  }
  // a prop without showAt (the r13 rule) still closes over GRIP_IN while it shows
  const plain = { hideAfter: 0.47 };
  assert.ok(propPhase(plain, 'throw', 0, D).show && propPhase(plain, 'throw', GRIP_IN, D).grip === 1, 'no showAt: shows at once, closed after GRIP_IN');
});
