// Copied from scratchpad chars/enemies/web/enemy_weapons.js by tools/characters/consolidate/copy_runtime.py (imports/URLs rewritten; moved to src/art/characters in art integration 2). CC0 project code.
// enemy_weapons.js - enemy weapon holds solved EVERY frame after the mixer (fixes the stale-pose solve in pipeline weapons.js)
//  long guns (kar98k, mg34, mp40, ...):
//    aim   - shouldered: butt in the right shoulder pocket, bore under the right eye, pointing along the unit's facing
//            (pitch follows the head); right palm IK'd to grip_r, left palm IK'd to the fore-stock support point
//    low   - reload: butt at the right hip, muzzle 25 deg down and across the body; right hand cycles the bolt
//    sling - right shoulder, muzzle up, in the CHEST frame (follows torso lean);  back - flat on the back
//    drop  - die/dead/surrender: carried in the right hand while falling, then lying on the ground beside the body
//  hand guns (luger, walther_p38): in the right hand for aim/shoot/pistol_idle/reload, otherwise holstered (hidden)
import * as THREE from 'three';
import { twoBoneIK } from '../pipeline/weapons.js';
import { updBones } from './enemy_runtime.js';
import { proneGrip } from '../prone-grips.js';
import { linkHardware } from './issue-links.js';

export const LONG = new Set(['kar98k', 'mp40', 'mg34', 'mg42', 'no4_sniper', 'thompson', 'harpoon_gun']);
// per gun: hold mode for 'aim' + support-hand point (weapon local; +Z muzzle, +Y up). Kar98k: palm under the fore-stock
// (the socket at z .34 is out of an arm's reach once the butt is in the shoulder); MG34 standing: under the barrel jacket
const GUN = {
  kar98k: { aim: 'shoulder', support: [0, -0.035, 0.25] }, no4_sniper: { aim: 'shoulder', support: [0, -0.035, 0.25] },
  mg34: { aim: 'shoulder', support: [0, -0.006, 0.28] }, mg42: { aim: 'shoulder', support: [0, -0.006, 0.28] },   // palm on the jacket underside (was a fist 3 cm below it)
  mp40: { aim: 'chest', support: [0, -0.035, 0.18] },     // stock folded on the model: fired from the chest, left hand on the magazine housing
  thompson: { aim: 'shoulder', support: [0, -0.06, 0.22] }, harpoon_gun: { aim: 'shoulder', support: [0, -0.02, 0.26] },
};
export const HOLD_E = { aim: 'aim', rifle_aim: 'aim', shoot: 'aim', rifle_shoot: 'aim', rifle_fire: 'aim', aim_up: 'aim', aim_down: 'aim', kneel_shoot: 'aim',
  reload: 'low', rifle_reload: 'low', die: 'drop', dead: 'drop', surrender: 'drop', handsup_held: 'drop', sit: 'back', drive: 'back', detonate: 'back',
  die_prone: 'drop', dead_prone: 'drop', go_prone: 'back', get_up: 'back' };   // crawl* / prone_*: hand grips of prone-grips.js
const HAND_CLIPS = ['aim', 'shoot', 'pistol_idle', 'reload'];

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const wpos = (o) => o.getWorldPosition(V());
// perf: read world data straight from matrixWorld (valid after updBones; getWorld* re-composes every ancestor per call)
const _dp = new THREE.Vector3(), _ds = new THREE.Vector3();
const wpf = (o) => V().setFromMatrixPosition(o.matrixWorld), wqf = (o) => { const q = Q(); o.matrixWorld.decompose(_dp, q, _ds); return q; };
const palm = (B, s) => wpos(B['hand_' + s]).lerp(wpos(B['middle_01_' + s]), 0.55);

// bind-pose data from the skinned mesh: head/chest bind rotations + right-eye offset in head space
export function bindInfo(h) {
  const sm = Object.values(h.parts).find(m => m.isSkinnedMesh && m.name.startsWith('LOD0')) || Object.values(h.parts).find(m => m.isSkinnedMesh);
  const sk = sm.skeleton, idx = (n) => sk.bones.findIndex(b => b.name === n);
  const bind = (n) => new THREE.Matrix4().copy(sk.boneInverses[idx(n)]).invert().premultiply(sm.bindMatrixInverse);
  const q = (n) => new THREE.Quaternion().setFromRotationMatrix(bind(n));
  const eye = h.info.eyeR ? new THREE.Vector3(h.info.eyeR[0], h.info.eyeR[2], -h.info.eyeR[1]) : new THREE.Vector3(-0.032, 1.62, 0.09);
  return { headQ: q('Head'), neckQ: q('neck_01'), chestQ: q('spine_03'), eyeHead: eye.applyMatrix4(bind('Head').invert()) };
}

// world transform for the gun: socket `s` (weapon local) at world point p, +Z along z, +Y towards upHint
// (scratch objects: every enemy's gun is solved each frame; the same arithmetic without the per-call garbage. `out`: a
// matrix only used at once (setWorld) is the shared _gM; a pose's matrix, kept for the next frame's blend, is new)
const _gy = new THREE.Vector3(), _gx = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gb = new THREE.Matrix4();
const _gp = new THREE.Vector3(), _gs = new THREE.Vector3(), _ONE = new THREE.Vector3(1, 1, 1), _gM = new THREE.Matrix4();
const _sw = new THREE.Matrix4(), _swi = new THREE.Matrix4();
function gunMatrix(w, s, p, z, upHint, out = new THREE.Matrix4()) {
  const y = _gy.copy(upHint).addScaledVector(z, -upHint.dot(z)).normalize(), x = _gx.crossVectors(y, z);
  const q = _gq.setFromRotationMatrix(_gb.makeBasis(x, y, z));
  return out.compose(_gp.copy(p).sub(_gs.copy(s).applyQuaternion(q)), q, _ONE);
}
function setWorld(w, M) { const par = w.parent; _sw.copy(M)   // parent (the unit) matrixWorld is current: updBones at solve start
  .premultiply(_swi.copy(par.matrixWorld).invert()).decompose(w.position, w.quaternion, w.scale); w.updateMatrixWorld(true); }
function aimHand(B, s, dir) {   // swing the hand so wrist->middle knuckle points along dir (world); keeps it attached
  const hb = B['hand_' + s], cur = wpos(B['middle_01_' + s]).sub(wpos(hb)).normalize();
  const nw = Q().setFromUnitVectors(cur, dir.clone().normalize()).multiply(hb.getWorldQuaternion(Q()));
  hb.quaternion.copy(hb.parent.getWorldQuaternion(Q()).invert().multiply(nw)); hb.updateMatrixWorld(true);
}
function handTo(B, s, target, dir, k = 1) {   // palm (not wrist) onto target; k<1 = partial (hold cross-fade)
  if (dir) aimHand(B, s, k < 1 ? palm(B, s).sub(wpos(B['hand_' + s])).normalize().lerp(dir.clone().normalize(), k) : dir);
  if (k < 1) target = palm(B, s).lerp(target, k);
  const off = palm(B, s).sub(wpos(B['hand_' + s]));
  return twoBoneIK(B['upperarm_' + s], B['lowerarm_' + s], B['hand_' + s], target.clone().sub(off));
}

const setWorldQ = (b, q) => { b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(q)); b.updateMatrixWorld(true); };
// rotate the arm about the shoulder->wrist axis (hand stays put) so the elbow swings towards world direction `want`, by fraction k.
// Rifle hold: elbow down-out, so the forearm runs under the jaw and never through the helmet skirt / cap peak
function swivel(B, s, want, k) {
  const ua = B['upperarm_' + s], S = wpos(ua), E = wpos(B['lowerarm_' + s]), ax = wpos(B['hand_' + s]).sub(S).normalize();
  const c = E.sub(S), d = want.clone(); c.addScaledVector(ax, -c.dot(ax)); d.addScaledVector(ax, -d.dot(ax));
  if (c.lengthSq() < 1e-8 || d.lengthSq() < 1e-8) return 0;
  c.normalize(); d.normalize(); const ang = Math.atan2(V().crossVectors(c, d).dot(ax), c.dot(d)) * k;
  const hq = B['hand_' + s].getWorldQuaternion(Q());
  setWorldQ(ua, Q().setFromAxisAngle(ax, ang).multiply(ua.getWorldQuaternion(Q()))); setWorldQ(B['hand_' + s], hq);
  return ang;
}

// The two projecting legs of the carried MG34 reached through the head
// of anyone close behind the gunner. Fold them under the barrel jacket
// when moving. Fixed emplacements are separate models. The two morphs
// implement a hinge (cos − 1, sin), so the legs never shorten mid-fold.
const folded = new WeakMap();
const hinge = 1.228;
function foldBipod(src) {
  if (folded.has(src)) return folded.get(src);
  const g = src.clone(), axis = V().set(1, 0, 0), p = V(), d = V();
  for (const key of ['position', 'normal']) {
    const pos = g.attributes[key], base = src.attributes.position;
    const turn = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
    const swing = turn.clone();
    for (let i = 0; i < pos.count; i++) {
      const z = base.getZ(i);
      if (z < .62 || z > .76 || Math.abs(base.getX(i)) < .035 || base.getY(i) > .015) continue;
      const pivot = key === 'position' ? .744 : 0;
      p.fromBufferAttribute(pos, i);
      p.z -= pivot;
      p.applyAxisAngle(axis, hinge);
      pos.setXYZ(i, p.x, p.y, p.z + pivot);
      turn.setXYZ(i, 0, p.y, p.z);
      d.crossVectors(axis, p);
      swing.setXYZ(i, d.x, d.y, d.z);
    }
    g.morphAttributes[key] = [turn, swing];
  }
  g.morphTargetsRelative = true;
  folded.set(src, g);
  src.addEventListener('dispose', () => { g.dispose(); folded.delete(src); });
  return g;
}

// For a prone gunner, rotate the feet down only as far as his local
// support plane allows. Measure in the weapon's frame (child of h.object).
// Fold them clear at the start of a transfer out of the firing pose.
function deployBipod(h, dt) {
  const w = h.weapon;
  const down = /^prone_(aim|shoot)/.test(h._holdClip);
  const last = h._bipod ?? Number(down), step = Math.max(0, dt) * (down ? 4 : 15);
  const t = h._bipod = down ? Math.min(1, last + step) : Math.max(0, last - step);
  let limit = h._openBipod ?? 0;
  if (down) {
    // Lowest foot corners relative to the hinge (±58, −9, −256 mm)
    // trace a circle. Resolve the lower corner under the rifle's roll.
    const m = w.matrix.elements, y = m[5], z = m[9];
    const height = m[13] + .744*z - .058*Math.abs(m[1]) - .001;
    const a = .009 * y + .256 * z, b = .256 * y - .009 * z;
    const sine = height / Math.max(.0001, Math.hypot(a, b));
    limit = h._openBipod = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(sine, -1, 1)) - Math.atan2(a, b), 0, 1.05);
  }
  const angle = -smooth(t) * limit;
  w.morphTargetInfluences[0] = Math.cos(angle) - 1;
  w.morphTargetInfluences[1] = Math.sin(angle);
}

export function equipEnemy(h, lib, name) {
  if (!lib || !lib[name]) return null;
  if (h.weapon) h.weapon.removeFromParent();
  const w = lib[name].root.clone(true); w.name = 'weapon_' + name;
  const S = {}; w.traverse(c => { const m = c.name.match(/(grip_r|grip_l|butt|muzzle|sling_f|sling_b|tip|scope|bipod)$/); if (m && c !== w) S[m[1]] = c.position.clone(); });
  if (name === 'mg34' && S.bipod && w.geometry) {
    w.geometry = foldBipod(w.geometry);
    w.updateMorphTargets();
  }
  w.geometry = linkHardware(w.geometry, name);
  w.userData.sockets = S; w.traverse(c => { if (c.isMesh) c.castShadow = true; });
  h.weapon = w; h.weaponName = name; h.object.add(w);
  h._bind = h._bind || bindInfo(h);
  if (!h._wpost) {
    h._wpost = true;
    h.guideIssue = guideTransfer;
    h._post.push(dt => {
      solveEnemyWeapon(h, dt);
      if (h.weaponName === 'mg34' && h.weapon?.morphTargetInfluences) deployBipod(h, dt);
    });
  }
  h._holdClip = 'idle';
  return w;
}

// Carry diagonally from the left hip to the right shoulder. The magazine
// faces outwards. +Y in the weapon frame is now the side against the coat.
const OFFSET = .083, RISE = .025, SLOPE = .45;
const PRESS_GAP = .008;

// Find the high points on the back once in the template's bind pose. At
// the belt, take three columns so a pouch rotating past the barrel as the
// wearer twists still has a sample. Keep indices and weights on the shared
// template. The skinning matrices come from the soldier wearing the gun.
function slingProbe(h) {
  const mesh = h.parts.LOD0, sk = mesh?.skeleton;
  if (!sk) return null;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const spine = sk.boneInverses[sk.bones.indexOf(h.bones.spine_03)];
  const centre = V().setFromMatrixPosition(spine.clone().invert());
  const bins = new Map(), v = V();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).sub(centre);
    const side = v.x - OFFSET + SLOPE * (v.y + RISE);
    if (v.z > 0 || v.y < -.43 || v.y > .33 || Math.abs(side) > .09) continue;
    const belt = v.y < -.035 && v.y > -.24;
    const column = !belt ? 0 : side > .012 ? 1 : side < -.025 ? -1 : 0;
    const bin = 3 * Math.round((v.y + .43) / .032) + column;
    const depth = -v.z - 1.35 * Math.max(0, Math.abs(side) - .03);
    const current = bins.get(bin);
    if (!current || current.depth < depth) bins.set(bin, { i, depth });
  }
  if (!bins.size) return null;
  return {
    part: mesh.name,
    pts: Array.from(bins.values(), ({ i }) => ({
      p: V().fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix),
      j: [skinIndex.getX(i), skinIndex.getY(i), skinIndex.getZ(i), skinIndex.getW(i)],
      k: [skinWeight.getX(i), skinWeight.getY(i), skinWeight.getZ(i), skinWeight.getW(i)],
    })),
  };
}

const _acc = new THREE.Vector3(), _t = new THREE.Vector3(), _inv = new THREE.Matrix4();
// Compute each bone's skinning matrix at most once per wearer per frame.
const _bm = [], _bmAt = []; let _stamp = 0;
const boneM = (sk, j) => {
  if (_bmAt[j] !== _stamp) {
    (_bm[j] ||= new THREE.Matrix4()).multiplyMatrices(sk.bones[j].matrixWorld, sk.boneInverses[j]);
    _bmAt[j] = _stamp;
  }
  return _bm[j];
};

function slingPress(h, w) {
  const cache = h._rt || h;
  if (cache.sling === undefined) cache.sling = slingProbe(h);
  const pr = cache.sling;
  if (!pr) return;
  const sk = h.parts[pr.part].skeleton;
  const rifle = h.weaponName === 'kar98k', smg = h.weaponName === 'mp40';
  _inv.copy(w.matrixWorld).invert();
  let contact = -Infinity;
  _stamp++;
  for (const q of pr.pts) {
    _acc.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      if (q.k[k]) _acc.addScaledVector(_t.copy(q.p).applyMatrix4(boneM(sk, q.j[k])), q.k[k]);
    }
    const { x, y, z } = _acc.applyMatrix4(_inv);
    // Continuous profiles in metres cover the stock, receiver and sights
    // even where the GLB has no intermediate vertex along the barrel.
    const depth = rifle ? .052 * THREE.MathUtils.clamp((z + .40) / .27, 0, 1) :
      smg ? .067 : .076 + .055 * THREE.MathUtils.smoothstep(z, -.06, .19);
    const beyond = .83 * Math.max(0, Math.abs(x) - .035) + Math.max(0, -z - (smg ? .25 : .34), z - .39);
    contact = Math.max(contact, depth - y - beyond);
  }
  const shift = THREE.MathUtils.clamp(contact + PRESS_GAP, -.09, .06);
  h.slingShift = shift;
  w.position.addScaledVector(_t.setFromMatrixColumn(w.matrix, 1).normalize(), -shift);
  w.updateMatrixWorld(true);
}

// gun pose (world matrix) for a carry/hold mode; two = both hands on the gun
function holdPose(h, hold, F, out = new THREE.Matrix4()) {
  const { B, S, g, fwd, up, left, cf, cu, cl, pitch } = F;
  if (hold === 'sling' || hold === 'back') {
    const s3 = wpf(B.spine_03), coat = /greatcoat|general_coat/.test(h.info.outfit || '') ? 0.015 : 0;
    if (hold === 'back') return { M: gunMatrix(null, S.grip_r, s3.clone().addScaledVector(cf, -0.17 + coat).addScaledVector(cl, 0.05).addScaledVector(cu, 0.02), cl.clone().negate().addScaledVector(cu, 0.35).normalize(), cf.clone().negate(), out), two: false };
    const rest = s3.clone().addScaledVector(cf, -.162).addScaledVector(cl, OFFSET).addScaledVector(cu, -RISE);
    // On the ladder the raised knee passes the shoulder. Let the muzzle
    // swing a few degrees back as the torso folds over the climbing leg.
    const lean = THREE.MathUtils.smoothstep(.40 - cu.dot(up), 0, .45);
    const muzzle = cu.clone().addScaledVector(cl, -SLOPE).addScaledVector(cf, -.086 - .09 * lean).normalize();
    return { M: gunMatrix(null, S.grip_r, rest, muzzle, cf, out), two: false };
  }
  const shR = wpos(B.upperarm_r), neck = wpos(B.neck_01);
  let dir, butt;
  if (hold === 'aim' && g.aim === 'shoulder') {
    dir = fwd.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    const pocket = shR.clone().lerp(neck, 0.3).addScaledVector(cf, 0.07);
    // cheek weld: bore ~5.5 cm under the right eye; the butt slides from the pocket towards that line by at most 4.5 cm
    const eye = h._bind.eyeHead.clone().applyMatrix4(B.Head.matrixWorld);
    const line = eye.clone().addScaledVector(up, -0.055).addScaledVector(dir, -dir.dot(V().subVectors(eye, pocket)));
    const bsock = (S.butt || V()).clone().sub(S.grip_r || V());
    const want = line.clone().addScaledVector(up, bsock.y);
    const d = want.clone().sub(pocket); if (d.length() > 0.045) d.setLength(0.045);
    butt = pocket.clone().add(d);
  } else if (hold === 'aim') {   // chest (MP40, folded stock)
    dir = fwd.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    butt = shR.clone().lerp(wpos(B.pelvis), 0.33).addScaledVector(cf, 0.17).addScaledVector(cl, 0.05);
  } else {   // low / reload: butt at the right hip, muzzle forward-up across the body
    dir = fwd.clone().multiplyScalar(0.75).addScaledVector(up, 0.45).addScaledVector(left, 0.35).normalize();
    butt = wpos(B.pelvis).addScaledVector(up, 0.18).addScaledVector(cf, 0.13).addScaledVector(left, -0.12);
  }
  return { M: gunMatrix(null, S.butt || new THREE.Vector3(0, 0, -0.3), butt, dir.normalize(), up, out), two: true, dir, shoulder: hold === 'aim' && g.aim === 'shoulder' };
}
const _bpa = new THREE.Vector3(), _bqa = new THREE.Quaternion(), _bsa = new THREE.Vector3(), _bpb = new THREE.Vector3(), _bqb = new THREE.Quaternion(), _bsb = new THREE.Vector3();
const _bM = new THREE.Matrix4(), _hM1 = new THREE.Matrix4(), _hM2 = new THREE.Matrix4();
const _shoulderQ = new THREE.Quaternion(-.166,.410,.498,-.746).normalize();
const _drawQ = Q(), _drawV = V(), _pivot=V(), _rotate=new THREE.Matrix4();
// Smooth the forward swivel speed around the shoulder. Smoothstep
// alone accelerates twice, while the rifle peels off the back and again
// as it turns broadside. Sample the inverse arc length of the long
// Kar98k sweep with eased ends. Interpolate the same knots in both
// directions. Durations and blend weights still come from the mixer.
const DRAW = [
  0, .0111, .0462, .0810, .1091, .1391, .1863, .2417, .2966, .3439, .3871, .4273,
  .4658, .5042, .5467, .5919, .6420, .6994, .7603, .8173, .8699, .9181, .9619, .9904, 1,
];
function drawPhase(t) {
  const last=DRAW.length-1, x=last*THREE.MathUtils.clamp(t,0,1);
  const i=Math.min(last-1,Math.floor(x)), f=x-i;
  const a=DRAW[i], b=DRAW[i+1];
  const left=i ? .5*(b-DRAW[i-1]) : 0, right=i+1<last ? .5*(DRAW[i+2]-a) : 0;
  return a+(b-a)*smooth(f)+f*(1-f)*((1-f)*left-f*right);
}

function blendM(A, Bm, s, rootQ, draw) { // (scratch result: setWorld copies it at once)
  const pa = _bpa, qa = _bqa, sa = _bsa, pb = _bpb, qb = _bqb, sb = _bsb; A.decompose(pa, qa, sa); Bm.decompose(pb, qb, sb);
  // The stowed and ready frames differ by almost half a turn. Slerp
  // across that limit flips which side the muzzle takes mid-draw. Pass
  // the right shoulder on the same side each time, outside the torso.
  if (draw) {
    const u=draw>0?s:1-s, gate=4*u*(1-u);
    _drawQ.copy(rootQ).multiply(_shoulderQ);
    const q=s<.5 ? qa.slerp(_drawQ,2*s) : _drawQ.slerp(qb,2*s-1);
    const peel=THREE.MathUtils.smoothstep(u,.175,.71), out=THREE.MathUtils.smoothstep(u,0,.15);
    const dx=-.575*gate*out, dz=gate*(.025+.65*(u-.5)-.39*(1-peel));
    pa.lerp(pb,s).add(_drawV.set(dx,0,dz).applyQuaternion(rootQ));
    return _bM.compose(pa,q,_ONE);
  }
  return _bM.compose(pa.lerp(pb, s), qa.slerp(qb, s), _ONE);
}
const smooth = (x) => x * x * (3 - 2 * x);

export function solveEnemyWeapon(h, dt = 0) {
  h.slingSeat = 0;
  const w = h.weapon; if (!w) return;
  const B = h.bones, name = h.weaponName, S = w.userData.sockets, clip = h._holdClip || 'idle', act = h._holdAction;
  updBones(h);
  const rootQ = wqf(h.object);
  const fwd = V().set(0, 0, 1).applyQuaternion(rootQ), up = V().set(0, 1, 0).applyQuaternion(rootQ), left = V().set(1, 0, 0).applyQuaternion(rootQ);
  // a gunner at a platform MG (render/mg-mount.js): his own gun stays put away (also when he falls there), his hands
  // on the mount's pistol grip (right) and butt stock (left)
  if (h.mount || h._mountedGun) {
    w.visible = false; h._wKey = 'hide'; h._twoHand = false; h._dropM = null;
    if (h.mount?.grip && !/^(die|dead)/.test(clip)) mountHands(h, B, h.mount);
    return;
  }
  w.visible = true; h._twoHand = false;
  // prone death (docs/crawl-animation.md §4.5): the gun stays in the fist while he is hit and the elbows give way, and is
  // released at 0.45 s (it then rolls off the forearm: weapon-handover.js blends it onto the ground beside him)
  const dying = !proneGrip(clip, name, S) && clip === 'die_prone' && act && act.time < 0.45;
  const pg = proneGrip(clip, name, S) || (dying ? proneGrip('crawl', name, S) : null);
  if (dying && pg && !pg.hide) {   // the fist carries the gun as the arms give way, the gun keeps its lie (no swing up)
    if (!h._die) { w.updateMatrixWorld(true); h._die = { q: w.quaternion.clone(), s: w.worldToLocal(palm(B, 'r')) }; }
    const pl = h.object.worldToLocal(palm(B, 'r'));
    w.quaternion.copy(h._die.q); w.position.copy(pl).sub(h._die.s.clone().multiply(w.scale).applyQuaternion(w.quaternion)); w.updateMatrixWorld(true);
    h._wKey = 'pg:r'; h._dropM = null; return;
  }
  h._die = null;
  h._wKey = pg ? (pg.hide ? 'hide' : 'pg:' + pg.hand) : HOLD_E[clip] === 'drop' ? 'drop' : 'std';   // weapon-handover.js
  if (pg) {
    if (pg.hide) { w.visible = false; return; }
    _gM.copy(B['hand_' + pg.hand].matrixWorld).multiply(pg.local);
    if ((clip==='get_up' || clip==='go_prone') && act && (name==='mp40' || ((name==='kar98k' || name==='mg34') && S.sling_f))) {
      // The folded stock needs a wider path as the trail elbow
      // descends. Use the authored crawl grip as the pivot so the
      // magazine or forward swivel stays in the fist the whole time.
      const step=THREE.MathUtils.smoothstep, rising=clip==='get_up';
      const t=act.time/act.getClip().duration, u=rising ? 1-t : t;
      const low=step(u,.52,.72)*(1-step(u,.91,1));
      const high=rising ? step(t,.64,.83) : 0;
      const mp=name==='mp40', mg=name==='mg34';
      if (mp) _pivot.set(0,-.15,.19); else _pivot.copy(S.sling_f);
      _pivot.applyMatrix4(_gM);
      const yaw=(mp ? .60 : mg ? -.34 : .25)*high + (mp ? .65 : mg ? 0 : .21)*low;
      // Roll the folded stock outward as the helmet passes above the
      // magazine. Keep the hand on the well through both directions.
      const guard=mp ? step(u,.68,.788)*(1-step(u,.827,.913)) : 0;
      _rotate.makeRotationAxis(up,yaw-.32*guard);
      if (guard) _rotate.premultiply(_bM.makeRotationAxis(fwd,.59*guard));
      _drawV.copy(_pivot).applyMatrix4(_rotate).negate().add(_pivot);
      _gM.premultiply(_rotate.setPosition(_drawV));
    }
    setWorld(w,_gM); h._dropM = null; return;
  }
  if (!LONG.has(name)) {   // pistol
    if (!HAND_CLIPS.includes(clip)) { w.visible = false; return; }
    const z = wpos(B.hand_r).sub(wpos(B.lowerarm_r)).normalize();
    setWorld(w, gunMatrix(w, S.grip_r, palm(B, 'r'), z, up, _gM)); return;
  }
  const g = GUN[name] || GUN.kar98k;
  const hold = HOLD_E[clip] || 'sling';
  const t = act ? act.time : 0;
  if (hold !== h._curHold) { h._prevHold = h._curHold || null; h._curHold = hold; }
  if (hold === 'drop') {
    const fallT = clip === 'die' ? 0.55 : 0;
    if (t < fallT) {   // still in the hand while he buckles
      setWorld(w, gunMatrix(w, S.grip_r, palm(B, 'r'), fwd.clone().multiplyScalar(0.6).addScaledVector(up, -0.8).normalize(), fwd, _gM)); return;
    }
    const prone = clip === 'die_prone' || clip === 'dead_prone';
    if (!h._dropM || (h._dropClip !== clip && !(prone && h._dropClip === 'die_prone'))) {   // lying on its side on the ground, beside the right hand / at his feet
      const dead = clip === 'die' || clip === 'dead';
      const dl = (h._rt && h._rt.dropLoc) || [-0.55, -0.25];
      // prone: where it left the fist, moved out beside his right arm (not under the torso), muzzle forward
      const loc = dead ? new THREE.Vector3(dl[0] - .415, 0, dl[1] + .75) : prone ? new THREE.Vector3(Math.min(w.position.x - 0.12, -0.42), 0, w.position.z - 0.05) : new THREE.Vector3(-0.1, 0, 0.45);
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dead ? -.13 : prone ? -0.12 : 1.35);
      const ql = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2).premultiply(yaw);
      if (!w.userData.lbox) { w.updateMatrixWorld(true); const inv = w.matrixWorld.clone().invert(), bb = new THREE.Box3();
        w.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld.clone().premultiply(inv))); } }); w.userData.lbox = bb; }
      const bb = w.userData.lbox; let ymin = 9;
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) ymin = Math.min(ymin, new THREE.Vector3(x, y, z).applyQuaternion(ql).y);
      loc.y = -ymin / Math.max(1e-3, h.object.scale.y) + 0.003;
      h._dropM = new THREE.Matrix4().compose(loc, ql, new THREE.Vector3(1, 1, 1)); h._dropClip = clip;
    }
    w.position.setFromMatrixPosition(h._dropM); w.quaternion.setFromRotationMatrix(h._dropM); w.scale.set(1, 1, 1); w.updateMatrixWorld(true);
    return;
  }
  h._dropM = null;
  // chest frame (follows spine bend): rotation of spine_03 away from its bind orientation
  const Rc = wqf(B.spine_03).multiply(rootQ.clone().multiply(h._bind.chestQ).invert());
  const req = h._requested || clip;
  const pitch = (h.aimPitch || 0) + (req === 'aim_up' ? 0.26 : req === 'aim_down' ? -0.26 : 0);
  const F = { B, S, g, fwd, up, left, cf: fwd.clone().applyQuaternion(Rc), cu: up.clone().applyQuaternion(Rc), cl: left.clone().applyQuaternion(Rc), pitch };
  const shoulderOf = (hd) => hd === 'aim' && g.aim === 'shoulder';
  const prevHold0 = h._prevHold && h._prevHold !== 'drop' && h._prevHold !== hold ? h._prevHold : null;
  const aw0 = act ? act.getEffectiveWeight() : 1, s0 = prevHold0 && aw0 < 0.999 ? smooth(THREE.MathUtils.clamp(aw0, 0, 1)) : 1;
  const shk = (shoulderOf(hold) ? s0 : 0) + (prevHold0 && shoulderOf(prevHold0) ? 1 - s0 : 0);
  if (shk > 0) headOnStock(h, B, rootQ, shk);
  const cur = holdPose(h, hold, F, _hM1); // (this frame's poses: their matrices are scratch, used just below)
  // cross-fade between holds with the incoming action's weight (idle->aim no longer snaps the gun 0.5-0.75 m in one frame)
  const prevHold = h._prevHold && h._prevHold !== 'drop' && h._prevHold !== hold ? h._prevHold : null;
  const aw = act ? act.getEffectiveWeight() : 1;
  let s = prevHold && aw < 0.999 ? smooth(THREE.MathUtils.clamp(aw, 0, 1)) : 1;
  if (s >= 1) h._prevHold = null;
  const prev = s < 1 ? holdPose(h, prevHold, F, _hM2) : null;
  const draw=prevHold==='sling' && cur.two ? 1 : hold==='sling' && prev?.two ? -1 : 0;
  if (prev && draw) s=draw>0 ? drawPhase(aw) : 1-drawPhase(1-aw);
  // Solve the actual stow position before interpolating. Dropping
  // its contact offset during a draw changed the stock depth abruptly.
  const stowed=hold==='sling'?cur:prevHold==='sling'?prev:null;
  if (stowed) {
    setWorld(w,stowed.M);
    slingPress(h,w);
    if (prev) stowed.M.copy(w.matrixWorld);
  }
  if (prev || !stowed) setWorld(w,prev ? blendM(prev.M,cur.M,s,rootQ,draw) : cur.M);
  h.slingSeat = hold==='sling'?s:prevHold==='sling'?1-s:0;
  const hw = prev ? (cur.two && prev.two ? 1 : cur.two ? s : prev.two ? 1 - s : 0) : (cur.two ? 1 : 0);
  if (hw <= 0) return;
  const Mw = w.matrixWorld, dir = V().setFromMatrixColumn(Mw, 2).normalize();
  const gr = S.grip_r.clone().applyMatrix4(Mw), sp = new THREE.Vector3(...g.support).applyMatrix4(Mw);
  const gx = V().setFromMatrixColumn(Mw, 0), gy = V().setFromMatrixColumn(Mw, 1);
  let tr = gr;
  if (hold === 'low' && act && S.grip_r) {   // bolt cycling during reload
    const u = THREE.MathUtils.clamp(t / Math.max(0.1, act.getClip().duration), 0, 1), k = Math.sin(Math.PI * Math.min(1, u * 1.6)) ** 2;
    tr = gr.clone().addScaledVector(dir, 0.1 * k).addScaledVector(gy, 0.05 * k).addScaledVector(gx, -0.05 * k);
  }
  // Catch the fore-stock while the sling is still on the upper arm.
  // The firing hand slides back to the trigger as the muzzle comes level.
  const take = draw ? Math.min(1,hw/.36) : hw;
  if (draw) tr = tr.clone().addScaledVector(dir,.12*(1-THREE.MathUtils.smoothstep(hw,.23,.64)));
  h.ikErrorR = handTo(B, 'r', tr, dir.clone().multiplyScalar(0.45).addScaledVector(gy, -0.75).addScaledVector(gx, 0.3), take);
  const sh = (cur.shoulder ? (prev ? s : 1) : 0) + (prev && prev.shoulder ? 1 - s : 0);
  if (sh > 0) h.elbowSwing = swivel(B, 'r', up.clone().multiplyScalar(-ELBOW[0]).addScaledVector(left, -ELBOW[1]).addScaledVector(fwd, -ELBOW[2]), sh * hw);
  h.ikError = handTo(B, 'l', sp, gx.clone().multiplyScalar(-0.85).addScaledVector(dir, 0.45).addScaledVector(gy, 0.15), hw);
  h._twoHand = hw >= 0.999; h._support = g.support;
}
/** Both hands on a mounted gun (h.mount {grip, support, gun}: world markers, gun muzzle along its +x), elbows down-out. */
function mountHands(h, B, mt) {
  mt.gun.updateMatrixWorld(true);
  const fwd = V().setFromMatrixColumn(mt.gun.matrixWorld, 0).setY(0).normalize(), up = V().set(0, 1, 0), right = V().crossVectors(fwd, up).normalize();
  h.ikErrorR = handTo(B, 'r', wpos(mt.grip), fwd.clone().multiplyScalar(0.5).addScaledVector(up, -0.8).addScaledVector(right, -0.2));
  swivel(B, 'r', up.clone().multiplyScalar(-0.8).addScaledVector(right, 0.6), 1);
  h.ikError = handTo(B, 'l', wpos(mt.support), fwd.clone().multiplyScalar(0.55).addScaledVector(right, 0.6).addScaledVector(up, -0.35));
  swivel(B, 'l', up.clone().multiplyScalar(-0.8).addScaledVector(right, -0.6), 1);
}

// shouldered long gun: neck and head set upright-ish (the rifle_aim clip + idle base bowed the head ~40 deg so the helmet
// brim came down over the right hand): head pitched HEAD[0] deg down, canted HEAD[1] deg onto the stock, neck half of that
export const HEAD = [8, 4];
function headOnStock(h, B, rootQ, k) {
  const d2r = Math.PI / 180;
  for (const [bn, bq, f] of [['neck_01', h._bind.neckQ, 0.5], ['Head', h._bind.headQ, 1]]) {
    const R = Q().setFromEuler(new THREE.Euler(HEAD[0] * f * d2r, 0, HEAD[1] * f * d2r, 'ZXY'));
    const want = rootQ.clone().multiply(R).multiply(bq), b = B[bn];
    setWorldQ(b, b.getWorldQuaternion(Q()).slerp(want, k));
  }
}
// right elbow direction in the shoulder hold (down, out to the right, back): forearm under the jaw line
export const ELBOW = [0.9, 0.4, 0.1];

// During a prone hand-over the mixer drives the new grip before the
// weapon gets there. Solve on the displayed stock after interpolation.
// The reach sphere intersects the gun axis in a finite interval: slide
// the palm along that interval, then settle at the authored fist socket.
function guideTransfer(h, amount, sling) {
  const w=h.weapon, B=h.bones, shoulder=wpos(B.upperarm_r);
  const q=V().copy(shoulder).applyMatrix4(_swi.copy(w.matrixWorld).invert());
  const mp=h.weaponName==='mp40', sockets=w.userData.sockets;
  const mark=mp ? V().set(0,-.15,.19) : sockets.sling_f || sockets.grip_r;
  const z=THREE.MathUtils.clamp(q.z,-.12,mp ? .19 : .22);
  const blend=Math.min(1,amount/(sling ? .51 : .23));
  const pt=V().set(-.009,.002,z).lerp(mark,THREE.MathUtils.smoothstep(amount,.34,.99));
  const elbow=wpos(B.lowerarm_r), wrist=wpos(B.hand_r);
  const span=shoulder.distanceTo(elbow)+elbow.distanceTo(wrist)-.002;
  const off=palm(B,'r').sub(wrist).applyQuaternion(w.getWorldQuaternion(_drawQ).invert());
  q.add(off);
  const r=Math.sqrt(Math.max(0, span*span-(q.x-pt.x)**2-(q.y-pt.y)**2));
  const clamped=THREE.MathUtils.clamp(THREE.MathUtils.clamp(pt.z,q.z-r,q.z+r),-.135,mp ? .27 : .45);
  pt.z=THREE.MathUtils.lerp(clamped,pt.z,THREE.MathUtils.smoothstep(amount,.56,1));
  pt.applyMatrix4(w.matrixWorld);
  const axis=pt.clone().sub(shoulder);
  const pull=THREE.MathUtils.smoothstep(axis.length(),span-.08,span+.025)*blend;
  if (pull>0) aimHand(B,'r',palm(B,'r').sub(wrist).normalize().lerp(axis.normalize(),pull));
  handTo(B,'r',pt,null,blend);
}
