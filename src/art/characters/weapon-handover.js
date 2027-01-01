// weapon-handover.js - smooth weapon hand-overs between holds that re-seat the gun (CC0 project code).
// The prone set moves the weapon between bones and grips: prone_shoot (support hand) -> crawl_idle (right fist),
// go_prone / get_up (slung -> hands -> slung), aim rigs -> prone grips. Each runtime places the gun for the NEW clip at
// once, on a body that is still cross-fading out of the old pose, so the gun popped (a No.4 stood vertical for ~6
// frames after a prone shot). Runs after every other weapon post-solve of a character (charkit update): when the
// placement key changes (parent bone, or the runtime's own h._wKey), the gun is blended in character-root space from
// where it was last drawn to its new placement over DUR seconds. A slung long gun also has a short reach to its clip.
import * as THREE from 'three';
import { guideStock, holdsStock } from './commandos_a/prone-stock.js';
import { drawArc, hasRifleSling } from './pack-fit.js';
import { restStock } from './enemies/stock-rest.js';

export const DUR = 0.25;
const REACH = .14; // hand travels to the clip while the actor is already dropping
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();
const _pa = new THREE.Vector3(), _qa = new THREE.Quaternion(), _sa = new THREE.Vector3();
const _pb = new THREE.Vector3(), _qb = new THREE.Quaternion(), _sb = new THREE.Vector3();

// Choose the half-turn whose midpoint passes outside the right arm.
// While the incoming crawl clip takes over, its moving fist can carry
// the target past 180°. A shortest arc would switch sides mid-transfer.
const aside = new THREE.Quaternion(.1,-.5,-.48,.71).normalize();
const arc = new THREE.Quaternion();
function blend(A, B, t, out, unhook) {
  A.decompose(_pa, _qa, _sa); B.decompose(_pb, _qb, _sb);
  let turn;
  if (unhook) {
    const sign = _qa.dot(aside) * _qb.dot(aside) < 0 ? -1 : 1;
    arc.set(_qa.x + sign*_qb.x, _qa.y + sign*_qb.y, _qa.z + sign*_qb.z, _qa.w + sign*_qb.w).normalize();
    turn = t<.5 ? _qa.slerp(arc, 2*t) : arc.slerp(_qb, 2*t-1);
  } else turn = _qa.slerp(_qb, t);
  return out.compose(_pa.lerp(_pb, t), turn, _sa.lerp(_sb, t));
}

// The strap and weapon travel together. In a swing around the back,
// ease off a little through the middle, where their arc is longest.
// The derivative still vanishes at the endpoints of the handover.
export function handoverPhase(transfer) {
  const u=Math.min(1, transfer.t/DUR);
  const e=u*u*(3-2*u);
  return transfer.unhook ? e+2.25*u*u*(1-u)*(1-u)*(1-2*u) : e;
}

/**
 * Per-frame hand-over blend of h.weapon (call last, after the runtime's weapon solve).
 * @param {{weapon?:THREE.Object3D, object:THREE.Object3D, _wKey?:string}} h humanoid instance @param {number} dt seconds
 */
export function weaponHandover(h, dt) {
  h.stockPhase = h.swivelGrip = null;
  const w = h.weapon, st = h._ho || (h._ho = { key: null, lp: null, lq: null, from: null, t: 0, set: null, keep: null, w: null });
  // undo last frame's blended override when the runtime did not re-place the gun since (fixed bone-local grips)
  if (st.set && w && w.position.equals(st.set.p) && w.quaternion.equals(st.set.q)) { w.position.copy(st.keep.p); w.quaternion.copy(st.keep.q); w.scale.copy(st.keep.s); }
  st.set = null;
  if (w !== st.w) { st.w = w; st.key = null; st.lp = null; st.from = null; st.pose = null; }   // another prop equipped: nothing to blend from
  if (!w || !w.parent || !w.visible || !h.object) { st.key = null; st.lp = null; st.from = null; st.pose = null; return; }
  const key = h._wKey ?? (w.parent === h.object ? 'root' : w.parent.name);
  const fitted = holdsStock(h);
  const inHand = fitted && (key === 'pg:r' || key === 'pg:l');
  if (st.key !== null && key !== st.key && st.lp) {                 // hand-over: blend from where it was drawn
    h.object.updateMatrixWorld(true);
    _inv.copy(h.object.matrixWorld).invert();
    st.interrupted = st.pick === 1 && !!st.from && key === 'pg:l';
    // A short aim can reverse the handover before the rifle is shouldered.
    // Start from the same spot on the wood, before applying the clearance
    // curve. Restarting from the trigger skips as much as 48 cm in one tick.
    const reverse = inHand && st.pass && st.from && !st.pick && st.slide != null;
    st.resume = reverse ? 1 - st.slide : 0;
    const last = new THREE.Matrix4().compose(st.lq.p, st.lq.q, st.lq.s);
    st.from = st.lp === h.object ? last : _inv.clone().multiply(st.lp.matrixWorld).multiply(last);
    // Use the previous pose before the arms started moving. Combining
    // last frame's offset with today's hand dragged the butt through
    // the cheek during the first frames of a change of grip.
    st.fitting = fitted && (inHand || !!st.pose);
    st.pass = inHand && st.pose ? (key === 'pg:l' ? 1 : -1) : 0;
    if (st.fitting && st.pose) st.from.copy(reverse ? st.bare : st.pose);
    const issued = h._wpost && (h.weaponName === 'kar98k' || h.weaponName === 'mg34' || h.weaponName === 'mp40');
    st.level = issued && st.key === 'pg:r' && key === 'pg:l';
    st.reach = issued && st.key === 'pg:l' && key === 'pg:r';
    st.unhook = issued &&
      ((st.seated && st.key === 'std' && key === 'pg:r') || (h.slingSeat > .5 && st.key === 'pg:r' && key === 'std'))
      ? (key === 'pg:r' ? 1 : -1) : 0;
    st.t = 0;
    const packed = hasRifleSling(h.info?.id);
    // The Marine has a back mount but no rifle pack. Only the crawl
    // change lifts the harpoon off this socket by the fore-end.
    const handle = st.fitting && (key === 'pg:r' || st.key === 'pg:r');
    const mounted = packed || (handle && h.weaponName === 'harpoon_gun');
    st.sling = !mounted || st.pass && h._lowKnee ? 0 : st.lp === h.bones.spine_03 ? 1 : w.parent === h.bones.spine_03 ? -1 : 0;
    // Keep the first part of the draw on the moving back. On return
    // put the stock on that same mount before releasing the grip.
    st.pick = handle ? st.sling : 0;
    if (st.pick > 0) st.mount = last;
    st.transfer = packed && !st.sling && h._wKey === 'pg:r' && st.key === 'pg:l';
  }
  st.key = key;
  let transfer = 0;
  if (st.from) {
    st.t += dt;
    // Let the harpoon clear the shoulder over the full half-second
    // descent. Using the shorter gun transfer whips the barrel past his face.
    const span = st.pick && h.weaponName === 'harpoon_gun' ? .294 : DUR;
    if (st.t >= span + (st.pick ? REACH : 0)) st.from = null;
    else {
      h.object.updateMatrixWorld(true);                                 // bones are current only after this (rare: blends)
      _inv.copy(h.object.matrixWorld).invert();
      const cur = _m.multiplyMatrices(_inv, w.matrixWorld);            // intended placement, character-root space
      let e = handoverPhase(st), grasp = 0;
      if (st.pick) {
        const t = st.pick > 0 ? st.t : REACH + span - st.t;
        grasp = THREE.MathUtils.smoothstep(t, 0, REACH);
        e = THREE.MathUtils.smoothstep(t, REACH, REACH + span);
        if (st.pick > 0) st.from.multiplyMatrices(_inv, h.bones.spine_03.matrixWorld).multiply(st.mount);
        else e = 1 - e;
      }
      const shown = blend(st.from, cur, e, new THREE.Matrix4(), st.unhook);
      if (st.unhook) {
        // Peel the stock away from the belt roll first. On the way
        // back the tip passes high on the back, above the mess tin.
        const step=THREE.MathUtils.smoothstep, k=st.unhook>0 ? e : 1-e;
        const bow=4*k*(1-k), wide=h.weaponName==='mg34' ? .078*step(k,.18,.4) : 0;
        shown.elements[12]-=(.39+wide)*bow*step(k,-.112,.135);
        shown.elements[14]-=(.36+.21*(1-step(k,0,.19)))*bow*(1-step(k,.145,.70));
        if (st.unhook<0) shown.elements[14]-=.096*step(k,0,.079)*(1-step(k,.079,.31));
      }
      if (st.reach) {
        // Pass the long gun out in front of the planted elbow, rather
        // than interpolating a straight line through the chest.
        const bow = 4*e*(1-e);
        shown.elements[12] -= .27*bow;
        shown.elements[14] += .46*bow;
      }
      if (st.sling && !st.pick) {
        shown.premultiply(h.object.matrixWorld);
        drawArc(h,shown,st.sling > 0 ? e : 1 - e);
        shown.premultiply(_inv);
      }
      if (st.fitting) {
        if (st.pass && !st.pick) {
          // Interpolate the underlying pose all the way to the new clip.
          // Only the hands and their swing need to retrace a partial arc.
          (st.bare ||= new THREE.Matrix4()).copy(shown);
          e = st.slide = THREE.MathUtils.lerp(st.resume, 1, e);
        }
        guideStock(h, shown, e, st.pass, st.pick, grasp);
        if (st.pass && h._lowKnee) h.drawGrip = null;
      } else if (st.transfer) {
        // Lift the stock off the shoulder while passing the support
        // grip over to the right wrist to push up from prone.
        shown.premultiply(h.object.matrixWorld);
        const lift = new THREE.Vector3(0,0,.16*4*e*(1-e));
        lift.applyQuaternion(h.bones.spine_03.getWorldQuaternion(new THREE.Quaternion()));
        shown.setPosition(lift.add(new THREE.Vector3().setFromMatrixPosition(shown))).premultiply(_inv);
      }
      st.keep = { p: w.position.clone(), q: w.quaternion.clone(), s: w.scale.clone() };
      _m.copy(w.parent.matrixWorld).invert().multiply(h.object.matrixWorld).multiply(shown);   // root space -> parent space
      _m.decompose(w.position, w.quaternion, w.scale); w.updateMatrixWorld(true);
      transfer = e;
    }
  }
  // Seat the underside of the displayed weapon before placing the
  // hand on it. The blended pose can be lower than either endpoint.
  if (h._wpost && (key === 'pg:r' || key === 'pg:l')) restStock(h);
  if (st.from) {
    if (st.reach || st.unhook || st.level) {
      const carry = st.level || st.unhook < 0 ? 1-transfer : transfer;
      h.guideIssue?.(h, carry, !!st.unhook);
    }
    st.set = { p: w.position.clone(), q: w.quaternion.clone() };
  }
  if (inHand) {
    const pose = st.pose || (st.pose = new THREE.Matrix4());
    pose.copy(h.object.matrixWorld).invert().multiply(w.matrixWorld);
  } else st.pose = null;
  st.seated = h.slingSeat > .5;
  st.lp = w.parent;
  const L = st.lq || (st.lq = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() });
  L.p.copy(w.position); L.q.copy(w.quaternion); L.s.copy(w.scale);
}
