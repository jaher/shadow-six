/** Fit the drawn body to its anchor and floor. A stunned captive and
 * a gently lowered casualty share the same two-hand set-down. Neither
 * pass moves the simulation anchor, its root or the transport order. */
import { Quaternion, Vector3, MathUtils, Object3D } from 'three';
import { CORPSE_BONES, restOnGround } from './corpse-ground.js';
import { aimBone, rotWorld, wpos } from './characters/commandos_a/ca_ik.js';
import { BoneGuard, clipPose, mixPose } from './pose-blend.js';
import { skinnedMinY } from './characters/skin-min.js';
import { bodyVertexList } from './body-kit.js';
import { plantLift, LANDING_REACH, landingTurn } from './transport-pose.js';
import { fallHeading, settleSolid } from '../world/placement.js';

const UP = new Vector3(0, 1, 0), turn = new Quaternion();
const JOINTS = [...CORPSE_BONES, 'hand_l', 'hand_r', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'];

// Find the smallest move into the room that contains the captive. Try the
// current bearing first, then alternate sides in 15° steps at corners.
// Discs include the helmet, toes and elbows, including the greatcoat.
function nest(model, bones, feet, frame, forward) {
  const root = frame.position, pelvis = wpos(bones.pelvis);
  const house = model.unit.world?.placement?.structures?.find(({ room: r }) =>
    r && root.x >= r.x0 && root.x <= r.x1 && root.z >= r.z0 && root.z <= r.z1);
  const room = house?.room, wall = house?.width;
  const center = root.clone().addScaledVector(feet, .031).setY(pelvis.y);
  if (forward) center.addScaledVector(forward, -LANDING_REACH);
  if (room && wall > 0) {
    const pads = { Head: .254, foot_l: .21, foot_r: .21, spine_03: .49, pelvis: .49 };
    const points = Object.entries(pads).map(([key, pad]) => [wpos(bones[key]).sub(pelvis), pad]);
    let best = Infinity, angle = 0, dx = 0, dz = 0;
    for (let i = 0; i < 24 && best > 0; ++i) {
      const a = (i & 1 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / 12, c = Math.cos(a), s = Math.sin(a);
      let x0 = -Infinity, x1 = Infinity, z0 = -Infinity, z1 = Infinity;
      for (const [p, pad] of points) {
        const x = center.x + p.x * c + p.z * s, z = center.z + p.z * c - p.x * s;
        x0 = Math.max(x0, room.x0 + wall + pad - x); x1 = Math.min(x1, room.x1 - wall - pad - x);
        z0 = Math.max(z0, room.z0 + wall + pad - z); z1 = Math.min(z1, room.z1 - wall - pad - z);
      }
      if (x1 < x0 || z1 < z0) continue;
      const x = Math.max(x0, Math.min(0, x1)), z = Math.max(z0, Math.min(0, z1));
      const score = x*x + z*z + .017*a*a;
      if (score < best) { best = score; angle = a; dx = x; dz = z; }
    }
    center.x += dx; center.z += dz;
    if (angle) rotWorld(bones.pelvis, turn.setFromAxisAngle(UP, angle));
    feet.applyAxisAngle(UP, angle);
  } else if (model.unit.world?.grid?.block) {
    const grid = model.unit.world.grid;
    const bearing = Math.atan2(feet.z, feet.x);
    const a = fallHeading(grid, center.x, center.z, bearing, 1.10, 1);
    // Lying feet and head are almost equally long from our new anchor.
    const angle = .5 * Math.atan2(Math.sin(2*(bearing-a)), Math.cos(2*(bearing-a)));
    if (Math.abs(angle) > .001) {
      rotWorld(bones.pelvis, turn.setFromAxisAngle(UP, angle));
      feet.applyAxisAngle(UP, angle);
    }
    const place = settleSolid(grid, center.x, center.z, bearing-angle, { len:1.04, halfW:.46, maxMove:.4 });
    if (place) { center.x=place.x; center.z=place.z; }
  }
  bones.pelvis.position.copy(bones.pelvis.parent.worldToLocal(center));
  bones.pelvis.updateMatrixWorld(true);
  return room && wall > 0 ? { ...room, wall } : null;
}

function solve(model, ground, frame=model.root, across=landingTurn(model)) {
  const h = model.real.inner, B = h.bones, src = clipPose(model, 'dead', 1, true);
  if (!src?.pelvis || JOINTS.some(key => !B[key])) return null;
  const save = new BoneGuard(), pose = { q: new Map(), pelvis: src.pelvis };
  // Include the jaw, hands and toes from the same clip after release.
  // The mixer might still be playing a face-down death or a shoulder
  // carry here. Its orientation mustn't leak into the new support pose.
  const joints = model.unit.alive === false ? [...src.q.keys()].filter(key => B[key]) : JOINTS;
  for (const key of joints) {
    save.touch(B[key]);
    if (src.q.has(key)) pose.q.set(key, src.q.get(key));
  }
  mixPose(model, pose, 1);
  model.root.updateMatrixWorld(true);
  const feet = new Vector3(0, 0, 1).applyQuaternion(frame.quaternion);
  const basis = feet.clone();
  if (across) {
    rotWorld(B.pelvis, turn.setFromAxisAngle(UP, across));
    feet.applyAxisAngle(UP, across);
  }
  const room = nest(model, B, feet, frame, across && basis);
  const yaw = Math.atan2(basis.z*feet.x - basis.x*feet.z, basis.dot(feet));
  const side = new Vector3().crossVectors(UP, feet);
  const coat = /greatcoat|general_coat/.test(h.info?.outfit);
  // Set the shoulders nearly level and relax the arms beside the belt.
  const axis = wpos(B.upperarm_l).sub(wpos(B.upperarm_r)).normalize();
  rotWorld(B.spine_03, turn.setFromUnitVectors(axis, axis.clone().setY(.025).normalize()));
  for (const s of ['l', 'r']) {
    const sign = s === 'l' ? 1 : -1, collar = B['clavicle_' + s], arm = B['upperarm_' + s];
    const lift = s === 'l' ? (coat ? .042 : .013) : (coat ? .071 : .036);
    aimBone(collar, wpos(arm), wpos(arm).sub(wpos(collar)).addScaledVector(UP, lift));
    const elbow = B['lowerarm_' + s];
    const near = across && s === 'r';
    aimBone(arm, wpos(elbow), feet.clone().addScaledVector(side, sign * (near ? .53 : .91)));
    aimBone(elbow, wpos(B['hand_' + s]), feet.clone().addScaledVector(side, sign * (near ? -.026 : .058)));
  }
  // LOD2 omits the lower greatcoat hem. Use the middle mesh for this
  // one-time fit. The visible E05 floor boards top out at .03 m.
  const sample = { real: model.real, root: model.root, _landing: !!across, _cgMesh: h.parts?.LOD1 };
  restOnGround(sample, (x, z) => Math.max(ground(x, z), room ? .03 : -Infinity) + (coat ? .013 : .010));
  for (const key of joints) if (src.q.has(key)) pose.q.set(key, B[key].quaternion.clone());
  // While held, ease yaw separately, ahead of the floor blend.
  if (across && frame !== model.root) {
    rotWorld(B.pelvis, turn.setFromAxisAngle(UP, -yaw));
    pose.q.set('pelvis', B.pelvis.quaternion.clone());
  }
  pose.pelvis = B.pelvis.position.clone();
  const pelvis = frame.worldToLocal(wpos(B.pelvis));
  save.restore();
  return { pose, pelvis, room, yaw };
}

// Move through the seated and braced frames already on the guard's rig,
// instead of blending a supine and an upright body through the floor.
function transfer(model, fit, t, down) {
  const h = model.real.inner, hip = h.bones.pelvis, guard = model._guard;
  const k = t * 40, i = Math.floor(k);
  const a = clipPose(model, 'stand_up', i / 40, true);
  if (!a?.pelvis) return mixPose(model, fit.pose, 1 - t, guard);
  const live = MathUtils.smoothstep(t, .74, 1);
  const b = clipPose(model, 'stand_up', (i+1) / 40, true);
  const end = MathUtils.smoothstep(t, 0, .22);
  if (down && live) mixPose(model, fit.start, 1, guard);
  for (const [key, q] of a.q) {
    const joint = h.bones[key];
    if (!joint) continue;
    guard.touch(joint);
    turn.copy(q).slerp(b.q.get(key), k-i);
    joint.quaternion.slerp(turn, 1-live);
  }
  hip.position.lerp(a.pelvis.clone().lerp(b.pelvis, k-i), 1-live);
  const keep = 1 - MathUtils.smoothstep(t,.19,.85);
  if (fit.yaw) rotWorld(hip, turn.setFromAxisAngle(UP, fit.yaw * keep));
  if (end<1) mixPose(model, fit.pose, 1-end, guard);
  model.root.updateMatrixWorld(true);
  const p = wpos(hip), on = model.root.worldToLocal(p.clone());
  const ground = model._lyingGround();
  if (!ground) return true;

  on.z += (.20 * Math.cos(fit.yaw)+fit.pelvis.z) * keep * end;
  on.x += fit.pelvis.x * keep * end;
  const target = model.root.localToWorld(on);
  if (!down) target.addScaledVector(fit.at.clone().sub(model.root.position).setY(0),keep);
  const r = fit.room;
  if (r) {
    // Keep head, boots and the bracing hand inside all four faces of the room.
    const delta = target.clone().sub(p);
    let dx = 0, dz = 0;
    for (const key of ['Head', 'spine_03', 'lowerarm_l', 'lowerarm_r','hand_l','hand_r','foot_l','foot_r']) {
      const pt = wpos(h.bones[key]).add(delta), pad = r.wall+(key==='Head'?.215:key==='spine_03'?.305:key.startsWith('foot')?.205:.16);
      dx = MathUtils.clamp(dx, r.x0+pad-pt.x, r.x1-pad-pt.x);
      dz = MathUtils.clamp(dz, r.z0+pad-pt.z, r.z1-pad-pt.z);
    }
    const arc = MathUtils.smoothstep(t,0,.12)*(1-MathUtils.smoothstep(t,.89,1));
    target.x+=dx*arc; target.z+=dz*arc;
  }
  const floor = Math.max(ground(target.x,target.z), r ? .03 : -Infinity);
  const mesh = h.parts?.LOD1 || h.parts?.LOD2;
  if (mesh) {
    const lo = skinnedMinY(mesh, { list: bodyVertexList(mesh) });
    target.y += (floor + .008 - lo) * MathUtils.smoothstep(t, 0, .075) * (r && down ? 1 : 1 - MathUtils.smoothstep(t, .92, 1));
  }
  if (r && !down) target.addScaledVector(inside(r, model.root.position),MathUtils.smoothstep(t,.89,1));
  hip.position.copy(hip.parent.worldToLocal(target));
  return true;
}

// As the chest turns, move the near arm around the carrier's head
// and return it to the casualty's side. Aim from the moving shoulders
// so changes of heading and differences in arm span don't stretch a joint.
function guideArm(model, cm, k) {
  const a = MathUtils.smoothstep(k, .13, .25) * (1 - MathUtils.smoothstep(k, .52, .66));
  if (!a) return;
  const B = model.real.inner.bones;
  function bend(arm, tip, to, weight) {
    const start = wpos(B[tip]), dir = start.clone().sub(wpos(B[arm])).normalize().lerp(to, weight);
    model._guard.touch(B[arm]);
    aimBone(B[arm], start, dir);
  }
  const f = wpos(B.pelvis).sub(wpos(B.spine_03)).normalize();
  const x = wpos(B.upperarm_r).sub(wpos(B.upperarm_l)).normalize();
  const front = new Vector3().crossVectors(f, x).normalize();
  // Let the chin drop as the feet come down. Unfold as the back takes the load.
  const slump = MathUtils.smoothstep(k, .260, .410) * (1 - MathUtils.smoothstep(k, .46, .602));
  if (slump && B.neck_01 && B.Head) {
    model._guard.touch(B.spine_03);
    rotWorld(B.spine_03, turn.setFromAxisAngle(x, -.104 * slump));
    bend('lowerarm_l', 'hand_l', new Vector3(0, -1, 0).addScaledVector(x, -.22), .56 * slump);
    model._guard.touch(B.neck_01);
    model._guard.touch(B.Head);
    rotWorld(B.neck_01, turn.setFromAxisAngle(x, -.29 * slump));
    rotWorld(B.Head, turn.setFromAxisAngle(x, -.10 * slump));
  }
  const upper = f.clone().addScaledVector(x, .54).addScaledVector(front, -.16);
  const trail = MathUtils.smoothstep(k, .454, .55) * (1 - MathUtils.smoothstep(k, .59, .655));
  const lower = f.clone().addScaledVector(x, .06 - .19 * trail).addScaledVector(front, -.36);
  // The moving shoulder already carries the wrist across the beret.
  // Blend the two bearings before aiming each bone, so the sweep
  // cannot compound the chest turn and snap back on the next key.
  const sweep = 1 - MathUtils.smoothstep(k, .21, .425);
  if (sweep) {
    const dir = (x, y, z) => new Vector3(x, y, z).applyQuaternion(cm.root.quaternion);
    const drop = sweep * (1 - sweep);
    upper.lerp(dir(.87, .26, .23), sweep).addScaledVector(UP, -drop);
    // Let the hand trail the elbow, then clear the coat at the hip.
    const settle = MathUtils.smoothstep(k, .323, .365);
    lower.lerp(dir(.74, .04, .51 + .98 * drop), sweep)
      .addScaledVector(dir(-.48 * settle, -1.2, -1.05 * settle), drop);
  }
  bend('upperarm_r', 'lowerarm_r', upper, a);
  bend('lowerarm_r', 'hand_r', lower, a);
}

function supportTurn(cm, k, towards) {
  const forward = MathUtils.smoothstep(k, .14, .37) * (1 - MathUtils.smoothstep(k, .54, .78));
  towards.addScaledVector(new Vector3(0, 0, 1).applyQuaternion(cm.root.quaternion), .217 * forward);
  const spine = cm.real?.inner?.bones?.spine_01;
  if (!spine || !cm._guard) return;
  const lean = MathUtils.smoothstep(k, .13, .332) * (1 - MathUtils.smoothstep(k, .54, .726));
  cm._guard.touch(spine);
  const axis = new Vector3(1, 0, 0).applyQuaternion(cm.root.quaternion);
  const counter = new Quaternion().setFromAxisAngle(axis, -.30 * lean);
  counter.premultiply(turn.setFromAxisAngle(UP, .25 * lean));
  rotWorld(spine, counter);
}

// The live put-down key points to the exported dead clip, whose pelvis
// is half a metre behind the interaction spot. Meet the fitted floor pose
// before release so the body does not drag along the boards afterwards.
export function lowerCaptive(model, st) {
  const release = st.kind === 'release';
  if (!(release || st.kind === 'putDown') || !st.spot) return;
  if (st.k < .13) { model._lowerKO = null; return; }
  const root = model.root, body = model._body(), hip = model.real.inner.bones.pelvis;
  if (!hip || root === body || !model._tp?.pelDead) return;
  const heading = st.spot.heading ?? (release ? model.unit.heading : st.carrier.heading + Math.PI);
  const {x,z} = st.spot;
  let end = model._lowerKO;
  const across = landingTurn(model, st);
  if (!end || end.across !== across || end.x!==x || end.z!==z || end.heading!==heading) {
    const ground = model._lyingGround();
    if (!ground) return;
    const frame = new Object3D();
    frame.position.set(x, ground(x,z), z);
    frame.rotation.y = Math.PI/2-heading;
    const q = body.quaternion.clone(), pos = body.position.clone();
    let fit;
    try {
      body.position.copy(root.worldToLocal(frame.position.clone()));
      body.quaternion.copy(root.quaternion).invert().multiply(frame.quaternion);
      fit = solve(model, ground, frame, across);
    } finally {
      body.position.copy(pos);
      body.quaternion.copy(q);
    }
    if (!fit) return;
    end = model._lowerKO = { x,z,heading, target:frame.localToWorld(fit.pelvis), q:frame.quaternion, pose:fit.pose, room:fit.room, floor:ground(x, z), across, yaw:fit.yaw };
  }
  const k = MathUtils.smoothstep(st.k,.4,.8);
  const p = wpos(hip), w = MathUtils.smoothstep(st.k,.35,.8);
  const offset = new Vector3(0, 0, .02).sub(model._tp.pelDead).applyQuaternion(end.q).setY(0);
  const towards = p.addScaledVector(offset,k*(.5+1.5*k-k*k)).lerp(end.target,w);
  towards.y = Math.max(towards.y,end.target.y);
  const cm = st.carrier?.model;
  if (across && cm) supportTurn(cm, st.k, towards);
  const target = root.worldToLocal(towards);
  mixPose(model, end.pose, w, model._guard);
  body.quaternion.slerp(turn.copy(root.quaternion).invert().multiply(end.q),w);
  if (across) {
    rotWorld(hip, turn.setFromAxisAngle(UP, end.yaw * MathUtils.smoothstep(st.k, .135, .437)));
    if (cm) guideArm(model, cm, st.k);
  }
  body.position.add(target.sub(root.worldToLocal(wpos(hip))));
  // The paired clip samples ankles. Seat the actual soles on the boards,
  // including their heels while the carrier is still letting the hips down.
  const mesh = model.real.inner.parts?.LOD1;
  if (mesh && (end.room || !model.unit.alive) && st.k < .8) {
    root.updateMatrixWorld(true);
    const lo = skinnedMinY(mesh, { list: bodyVertexList(mesh) });
    body.position.y += MathUtils.clamp((end.room ? .036 : end.floor + .006) - lo, 0, .13);
  }
}

function inside(r, root) {
  const {x,z} = root, edge = Math.min(x-r.x0,r.x1-x,z-r.z0,r.z1-z)-r.wall;
  const off = new Vector3(
    MathUtils.clamp(x,r.x0+r.wall+.33,r.x1-r.wall-.33)-x, 0,
    MathUtils.clamp(z,r.z0+r.wall+.33,r.z1-r.wall-.33)-z);
  for (const door of r.doors || [r]) {
    if (Math.abs((door.side==='W'||door.side==='E'?z:x)-door.at)<door.gap/2) off.set(0,0,0);
  }
  off.clampLength(0,.085).multiplyScalar(MathUtils.smoothstep(edge,0,.19));
  off.y = MathUtils.smoothstep(edge,-.15,.16) * Math.max(0,.03-root.y);
  return off;
}

export function restCaptive(model, dt) {
  model._lowerKO = null;
  const u = model.unit;
  if (!u.alive || u.vehicle || u.carriedBy || u.hidden) {
    model._captiveRest = model._koSource = null;
    return false;
  }
  const resting = u.ko && model.clip === 'dead' && !u.puppetOf && u.state === u.ko;
  let fit = model._captiveRest;
  if (!resting && !fit) { model._koSource = null; return false; }
  const root = model.root;
  if (resting && (!fit || model._koSource || !fit.at.equals(root.position) || !fit.rotation.equals(root.quaternion))) {
    if (model._blend) {
      const body = model._body();
      body.position.set(0, 0, 0); body.quaternion.identity();
    }
    const ground = model._lyingGround();
    const result = ground && solve(model, ground);
    if (!result) { model._captiveRest = model._koSource = null; return false; }
    const start = !model._blend && model._koSource;
    model._koSource = null;
    fit = model._captiveRest = { at: root.position.clone(), rotation: root.quaternion.clone(), ...result, start, t: model._blend ? 0 : start ? 1 : fit?.t || 0 };
  }
  fit.t = MathUtils.clamp(fit.t + (resting ? -dt / .84 : dt / .96), 0, 1);
  if (fit.t >= 1) {
    if (resting) return mixPose(model, fit.start, 1, model._guard);
    // A puppet can continue walking on boards inside a room. Clear the
    // source pose at full height and the small floor adjustment on exit.
    fit.start = null;
    const r = fit.room, { x, z } = root.position;
    if (!r || Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z) < r.wall - .15) {
      model._captiveRest = null;
      return false;
    }
    const delta = inside(r, root.position);
    const hip = model.real.inner.bones.pelvis;
    model._guard.touch(hip);
    hip.position.copy(hip.parent.worldToLocal(wpos(hip).add(delta)));
    return true;
  }
  if (fit.t <= .00001) {
    fit.start = null;
    return mixPose(model, fit.pose, 1, model._guard);
  }
  return transfer(model, fit, fit.t, resting);
}

// A dropped prone casualty now lies on his back. Carry the *new*
// support pose across the mixer blend and the later physics takeover.
// A save stores which rest to fit, never a page of bone transforms.
export function afterCarry(model) {
  const u = model.unit;
  if (u?.alive !== false || u.state !== 'dead' || u.carryDrop?.how !== 'gentle') return null;
  const drop = u.carryDrop;
  if (model._finalDrop?.drop === drop) return model._finalDrop.pose;
  const ground = model._lyingGround();
  const body = model._body();
  if (!ground || body === model.root) return null;
  const pos = body.position.clone(), rot = body.quaternion.clone();
  try {
    body.position.set(0, 0, 0);
    body.quaternion.identity();
    const pose = solve(model, ground)?.pose;
    if (pose) model._finalDrop = { drop, pose };
    return pose || null;
  } finally {
    body.position.copy(pos);
    body.quaternion.copy(rot);
  }
}

// Check the skinned toe and glove tips too, but only during a pickup.
// Exclude loose kit and never move arms or feet after the hand solve.
export function clearRoll(model, st) {
  if ((st.kind !== 'grab' && st.kind !== 'lift') || st.k >= .84) return;
  const mesh = model.real.inner.parts?.LOD1, ground = model._lyingGround();
  if (!mesh || !ground) return;
  // An unchanged root can skip its subtree just as the arms and slung gear
  // rotate. Measure this pose even if the carrier is planted.
  model._body().updateMatrixWorld(true);
  const y = skinnedMinY(mesh, { list: bodyVertexList(mesh) });
  const hip = wpos(model.real.inner.bones.pelvis);
  // A pressed sleeve or coat hem may start below the surface. Do not
  // hoist the entire body by that much on the first pickup tick.
  const weight = st.kind === 'lift' ? MathUtils.smoothstep(st.k, .095, .205) : 1;
  model._body().position.y += weight * Math.max(0, ground(hip.x, hip.z) + .004 - y);
  if (st.kind === 'lift') plantLift(model, st.k, ground);
}
