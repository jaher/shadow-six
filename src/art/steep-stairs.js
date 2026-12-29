/**
 * Foot placement on narrow masonry steps. The planted boot stays on one
 * tread while the other crosses it. Phase belongs to the distance along
 * the flight so a change of clip or render frequency cannot start a second
 * swing. The solver writes only the body group and the guarded leg bones.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { levelIndex, lineAt } from '../world/stairs.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function ease(x) {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2*x);
}

// Keep dams, platforms, open stair links and broad stone flights on
// their existing solvers. The short solid steps have a 20 cm rise.
export function steepFlight(f) {
  return f.kind === 'link' && !!f.solid && f.tread < .36 && f.slope > .55;
}

// One rig per loaded body. All matrices, vectors and quaternions below
// are reused. The inverse body frame removes nonuniform cast scaling
// before measuring limb lengths or solving for a joint rotation.
const rigs = new WeakMap();
const _frame = new Matrix4(), _rot = new Matrix4(), _inv = new Matrix4();
const _base = new Quaternion();
function rotation(bone, out) {
  _frame.multiplyMatrices(_inv, bone.matrixWorld);
  return out.setFromRotationMatrix(_rot.extractRotation(_frame));
}
const _p = new Vector3(), _q = new Quaternion(), _r = new Quaternion();
const _forward = new Vector3(), _joint = new Vector3(), _dir = new Vector3();
const _y = new Vector3(0, 1, 0), _x = new Vector3(1, 0, 0);

// Measure the boot in bind pose once. The first rendered animation can
// have its heel lifted and the visible LOD may change during a step.
function leg(h, side, sign) {
  const b = h.bones, mesh = h.parts?.LOD0;
  const thigh = b['thigh_'+side], calf = b['calf_'+side];
  const foot = b['foot_'+side], ball = b['ball_'+side];
  const sk = mesh?.skeleton;
  const fi = sk?.bones.indexOf(foot) ?? -1, bi = sk?.bones.indexOf(ball) ?? -1;
  if (fi < 0 || bi < 0) return null;
  const bind = sk.boneInverses[fi];
  _frame.copy(bind).invert();
  const ankle = new Vector3().setFromMatrixPosition(_frame);
  const straight = new Quaternion().setFromRotationMatrix(_rot.extractRotation(_frame));
  _frame.copy(sk.boneInverses[bi]).invert().premultiply(bind);
  const toe = new Quaternion().setFromRotationMatrix(_rot.extractRotation(_frame));

  const { position, skinIndex } = mesh.geometry.attributes;
  let bottom = Infinity, heel = Infinity, front = -Infinity, width = 0;
  for (let i = 0; i < position.count; i++) {
    const j = skinIndex.getX(i);
    if (j !== fi && j !== bi) continue;
    _p.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).sub(ankle);
    if (_p.y > .08) continue;
    bottom = Math.min(bottom, _p.y);
    heel = Math.min(heel, _p.z);
    front = Math.max(front, _p.z);
    width = Math.max(width, Math.abs(_p.x));
  }
  if (!Number.isFinite(bottom)) return null;
  const scale = h.object.scale;
  return {
    thigh, calf, foot, ball, sign, straight, toe,
    heel: heel*scale.z, front: front*scale.z, height: -bottom*scale.y, scale: scale.y,
    width: width*scale.x, hip: new Vector3(), aim: new Vector3(),
    plant: { x: 0, y: 0, z: 0, k: 0 },
    top: 0, shin: 0, lift: 0, turn: new Quaternion(),
    s: 0, y: 0, t: 0, u: 0, w: 0, lastS: 0, owner: null, field: null,
  };
}

// Reversing a step retraces the same curve. The two shoes meet on the
// first stone at the lower landing. Continue on level ground at the top.
export function steepStep(f, s, parity, out) {
  const n = f.risers.length, d = f.tread;
  const p = (s-f.risers[0])/d;
  const q = p < 0 ? p+1 : p, side = p < 0 ? 1-parity : parity;
  const k = 2*Math.floor((q+1-side)/2) + side;
  const a = p < 0 ? Math.min(1, k) : Math.max(1, k);
  const b = p < 0 ? Math.min(1, k+2) : k+2;
  const t = clamp(q-k, 0, 1), u = ease((t-.16)/.84);
  const ya = f.levels[clamp(a, 0, n)], yb = f.levels[clamp(b, 0, n)];
  const h = Math.sin(Math.PI*t);
  out.lift = h*h;
  out.t = t;
  out.s = f.risers[0] + (a-.5+(b-a)*u)*d;
  out.y = ya + (yb-ya)*ease(t) + out.lift*(ya === yb ? .085 : .17);
}

// On the turn, the trailing leg can stand one tread lower while idle.
// A moving foot pivots around its contact, then releases it into swing.
// Return the maximum body offset at which the hip can reach this ankle.
function target(L, S, s, v, mid, move, fx, fz, weight, pace) {
  const f = S.f, spread = S.spread, F = L.sign > 0 ? S.feet.l : S.feet.r;
  const d = f.tread, along = fx*f.ux + fz*f.uz;
  const across = fz*f.ux - fx*f.uz;
  const side = across**4;
  const lateral = L.sign*(.12+.105*side);
  const lift = L.lift * move;
  const slot = f.risers[0]+(mid-.5)*d;
  const rest = mid === 0 ? Math.min(slot, s) : mid === f.risers.length ? Math.max(slot, s) : slot;
  const centre = rest + move*(L.s-rest);
  const lower = lateral*across < 0 ? ease((Math.abs(across)-.70)/.25) : 0;
  const y = f.levels[mid] + move*(L.y-f.levels[mid]) - f.rise*lower*(1-move);
  const offset = (L.front+L.heel)*.5;
  const pitch = .07*lift, cs = Math.cos(pitch), sn = Math.sin(pitch);
  const front = (along > 0 ? L.front : L.heel)*along*cs + L.width*Math.abs(across);
  let u = centre + lateral*across - along*offset;
  let w = v - .15*L.sign*spread;
  const planted = L.field === f && L.owner === F && Math.abs(L.lastS-s) < d;
  if (planted) {
    const phase = !L.lift ? 0 : pace > 0 ? L.t : 1 - L.t;
    const lock = (1 - ease(phase*1.65))*move*(1-.60*across**2);
    w += (L.w-w)*lock;
    u += (L.u-along*offset-u)*lock;
  }
  if (!move) L.owner = null;
  else if (!L.lift && !planted) {
    L.field = f; L.owner = F; L.w = w; L.u = u + along*offset;
  }
  if (!L.lift) L.lastS = s;
  w -= across*offset;
  // Allow overhang on the downhill side. Keep at least 13 cm supported
  // and leave 35 mm to the next riser. Short treads require up to 10 mm
  // more clearance for the forward path of the shin as the knee bends.
  const limit = centre + d*.5;
  const upper = limit - front - .035 - .01*ease((.26 - d)/.05);
  const lowerU = limit - d + .13 - front;
  u = Math.min(upper, Math.max(u, lowerU - (1-move)*lower*d));

  // The toe clears the next lip before its leading edge crosses it.
  const tip = u+front, k = levelIndex(f, tip);
  let lip = f.levels[k];
  if (k < f.risers.length) lip += f.rise*ease(1-(f.risers[k]-tip)/.033);
  // Five millimetres cover the coarser sole meshes at lower LODs.
  const h = Math.max(lip, y) + L.height*cs + sn*L.front + .005;
  L.aim.set(f.ox+u*f.ux-w*f.uz, h, f.oz+u*f.uz+w*f.ux);
  L.turn.setFromAxisAngle(_y, Math.atan2(fx, fz)).multiply(_q.setFromAxisAngle(_x, pitch)).multiply(L.straight).premultiply(_base);
  if (weight < 1) {
    L.aim.lerp(_p.setFromMatrixPosition(L.foot.matrixWorld), 1-weight);
    L.turn.slerp(rotation(L.foot, _q), 1-weight);
  }
  F.planted = !lift;
  F.flat = !lift && weight === 1;
  F.gap = h - L.height*cs - sn*L.front - f.levels[k];
  if (F.planted) {
    const plant = F.plant = L.plant;
    plant.x = L.aim.x; plant.y = f.levels[k]; plant.z = L.aim.z; plant.k = k;
  } else F.plant = null;

  L.hip.setFromMatrixPosition(L.thigh.matrixWorld).applyMatrix4(_inv);
  _joint.setFromMatrixPosition(L.calf.matrixWorld).applyMatrix4(_inv);
  L.top = _joint.distanceTo(L.hip);
  L.shin = _joint.distanceTo(_p.setFromMatrixPosition(L.foot.matrixWorld).applyMatrix4(_inv));
  _p.copy(L.aim).applyMatrix4(_inv);
  const span = (L.hip.x-_p.x)**2 + (L.hip.z-_p.z)**2;
  return L.scale*(_p.y-L.hip.y+Math.sqrt(Math.max(0, (.994*(L.top+L.shin))**2-span)));
}

// Two-bone solve with a forward knee pole. Reuse the same temporaries
// across both legs. The ankle keeps its world orientation as the knee bends.
function point(bone, child, to) {
  _p.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(_inv);
  _dir.setFromMatrixPosition(child.matrixWorld).applyMatrix4(_inv).sub(_p).normalize();
  _q.setFromUnitVectors(_dir, to.sub(_p).normalize());
  rotation(bone, _r);
  _q.multiply(_r);
  bone.quaternion.copy(rotation(bone.parent, _r).invert()).multiply(_q);
  bone.updateMatrixWorld(true);
}
function solve(L, fx, fz, weight, guard, opening) {
  const { thigh, calf, foot, ball, hip, aim, top, shin } = L;
  guard.touch(thigh); guard.touch(calf); guard.touch(foot); guard.touch(ball);
  hip.setFromMatrixPosition(thigh.matrixWorld).applyMatrix4(_inv);
  aim.applyMatrix4(_inv);
  _dir.subVectors(aim, hip);
  const d = clamp(_dir.length(), Math.abs(top-shin)+.001, top+shin-.001);
  _dir.normalize();
  const a = (top*top-shin*shin+d*d)/(2*d);
  const b = Math.sqrt(Math.max(0, top*top-a*a));
  _forward.set(fx + L.sign*fz*opening, 0, fz - L.sign*fx*opening).applyQuaternion(_base);
  if (weight < 1) {
    _joint.setFromMatrixPosition(calf.matrixWorld).applyMatrix4(_inv).sub(hip).normalize();
    _forward.lerp(_joint, 1-weight);
  }
  _forward.addScaledVector(_dir, -_forward.dot(_dir)).normalize();
  _joint.copy(hip).addScaledVector(_dir, a).addScaledVector(_forward, b);
  point(thigh, calf, _joint);
  point(calf, foot, aim);
  foot.quaternion.copy(rotation(calf, _q).invert()).multiply(L.turn);
  ball.quaternion.slerp(L.toe, weight);
  foot.updateMatrixWorld(true);
}

// Project the current turn to the point where the guard faces across
// the stairs. The feet can exchange sides on the nearest double support
// with the uphill foot leading. The parity follows the direction of the
// turn. Ease away from that prediction as the guard straightens or stops.
function pivotSpread(S, s, along, across, pace, move, dt) {
  const f = S.f;
  let spread = clamp(2.5*along, -1, 1);
  if (dt > 0) {
    const angle = Math.asin(clamp(along, -1, 1));
    const turn = (angle - (S.angle ?? angle))/dt;
    S.angle = angle;
    const pivot = ease((.80 - Math.abs(along))/.30)*move*ease((Math.abs(turn)-.3)/.75);
    if (pivot) {
      const q = (s-f.risers[0])/f.tread;
      const parity = across < 0 ? 1 : 0;
      const centre = parity + 2*Math.round((q-pace*angle/(f.tread*turn)-parity)/2);
      const phase = clamp((q-centre)*2.35*Math.sign(pace*turn), -1, 1);
      spread += (phase-spread)*pivot;
    }
    S.spread = S.spread == null ? spread : S.spread + clamp(spread-S.spread, -dt*16, dt*16);
  } else S.spread ??= spread;
}

/** Returns null where the ordinary solver should retain control. */
export function steepGait(m, S, body, dt, guard) {
  const h = S.inner, f = S.f, pos = m.root.position;
  if (!body || body === m.root || !guard) return null;
  const x = pos.x - f.ox, z = pos.z - f.oz;
  const s = x*f.ux + z*f.uz, v = z*f.ux - x*f.uz;
  const distance = Math.max(f.risers[0]-s, s-f.sTop);
  const weight = ease((1.2 - distance)/.8) * ease((f.w/2 - Math.abs(v))/.18);
  if (!weight) {
    S.steep = null;
    return false;
  }
  let rig = rigs.get(h);
  if (!rig) {
    rig = { left: leg(h, 'l', 1), right: leg(h, 'r', -1) };
    rigs.set(h, rig);
  }
  if (!rig.left || !rig.right) return null;
  if (S.steep !== f) {
    S.steep = f;
    S.angle = S.spread = S.dy = null;
    rig.left.owner = rig.right.owner = null;
  }
  let fx = Math.sin(m.root.rotation.y), fz = Math.cos(m.root.rotation.y);
  const pace = S.vx*f.ux + S.vz*f.uz;
  const move = ease((Math.abs(pace)-.06)/.8);
  const mid = levelIndex(f, s+1e-5);
  steepStep(f, s, 1, rig.left);
  steepStep(f, s, 0, rig.right);
  const along = fx*f.ux + fz*f.uz, across = fz*f.ux - fx*f.uz;
  pivotSpread(S, s, along, across, pace, move, dt);
  const axial = along + (S.spread-along)*.78*move*across**2;
  const cross = Math.sign(across)*Math.sqrt(Math.max(0, 1-axial*axial));
  fx = f.ux*axial - f.uz*cross;
  fz = f.uz*axial + f.ux*cross;
  _inv.copy(h.object.matrixWorld).invert();
  h.object.getWorldQuaternion(_base).invert();
  // The simulation can blend down to the yard at the first riser.
  // Reference the continuous stair line so the pelvis follows the feet.
  let dy = lineAt(f, s) - pos.y - .11*move - .02;
  dy = Math.min(dy, target(rig.left, S, s, v, mid, move, fx, fz, weight, pace),
    target(rig.right, S, s, v, mid, move, fx, fz, weight, pace));
  S.dy = Math.max(-.36, Math.min(dy, (S.dy ?? dy)+dt*1.25));
  body.position.y = S.dy*weight;
  S.bodyY = true;
  body.updateMatrixWorld(true);
  _inv.copy(h.object.matrixWorld).invert();
  // Open the knees through a moving side step. At rest a wide knee pole
  // can put the upper calf through the next tread.
  const opening = .35*move*across**4;
  solve(rig.left, fx, fz, weight, guard, opening);
  solve(rig.right, fx, fz, weight, guard, opening);
  return true;
}
