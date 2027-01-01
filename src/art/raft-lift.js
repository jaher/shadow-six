// A single reversible carry arc, rigged to the grip on the physical prop.
// The body pose supplies the shoulder and the load supplies both wrists.
import { Vector3, Quaternion, Matrix4, MathUtils } from 'three';
import { PACK, LOOP } from './raft-carrier.js';

const ramp = MathUtils.smoothstep;
const bump = (t, a, b) => Math.sin(Math.PI * MathUtils.clamp((t - a) / (b - a), 0, 1));

const _m4 = new Matrix4(),
  _m4b = new Matrix4(),
  _q0 = new Quaternion(),
  _q1 = new Quaternion(),
  _v0 = new Vector3(),
  _v1 = new Vector3(),
  _s1 = new Vector3(1, 1, 1);
/** Pose the free pack at world position p with world rotation q. */
export function placePack(P, p, q) {
  const o = P.obj,
    par = o.parent;
  _m4.compose(p, q, _s1);
  if (par) {
    par.updateWorldMatrix(true, false);
    _m4b.copy(par.matrixWorld).invert();
    _m4.premultiply(_m4b);
  }
  _m4.decompose(o.position, o.quaternion, o.scale);
  o.updateMatrixWorld(true);
}

// Elbow and roll keys in the shoulder's heading frame. The back and the
// ground anchors are live, to follow the wetsuit and the actual bank.
// Per knot, handle position in metres (forward, up, right), rotation
// (x, y, z, w), elbow pole in the same frame and wrist roll in radians.
// End positions are offsets of zero from the live anchors.
const liftKeys = [
  [0, 0, 0, 0.0604, 0.0229, 0.5191, 0.8523, -0.1879, -0.192, -0.1711, -0.9915],
  [-0.2711, 0.028, -0.2423, -0.5952, 0.1895, 0.3372, 1.015, -0.1292, -0.4048, -0.3352, -0.997],
  [0.0908, 0.0283, -0.3938, -0.4675, 0.631, -0.0924, 0.7946, -0.0893, -0.383, -0.2496, -0.9867],
  [0.2968, -0.0589, -0.3687, -0.081, 0.8749, -0.1131, 0.8321, -0.2366, -0.3067, -0.2358, -0.8434],
  [0.3196, -0.2043, -0.2741, 0.0763, 0.7263, -0.0062, 0.6869, -0.4551, -0.1588, -0.0942, -0.4283],
  [0.2609, -0.3405, -0.0817, 0.1432, 0.8537, 0.0605, 0.8562, -0.4296, 0.0076, -0.1013, -0.0607],
  [0, 0, 0, 0, 0.7071, 0, 0.7071, -0.3095, 0.0989, -0.3525, 0],
];
const loopCentre = new Vector3(LOOP.x, LOOP.y, LOOP.z).multiplyScalar(0.001);
const neutral = new Quaternion();
const outboard = new Vector3(1, 0, 0);
const facing = new Quaternion();
const grip = new Vector3();
const hookZ = new Vector3();
const seatQ = new Quaternion();
const liftValues = new Float64Array(11);
// Zero end tangents settle the load onto the back and then the bank.
// Cubic Hermite through the middle knots. Keep successive quaternions
// in the same hemisphere when substituting the measured shoulder.
export function swing(P, F, end, base, u, shoulder, targets) {
  const extent = liftKeys.length - 1;
  const s = Math.min(extent - 1, Math.floor(extent * u));
  const h = u * extent - s;
  const h2 = h * h;
  const smooth = h2 * (3 - 2 * h);
  const m = s === 0 ? 0 : 0.5 * h * (1 - h) * (1 - h);
  const n = s === extent - 1 ? 0 : 0.5 * h2 * (h - 1);
  const a = liftKeys[s],
    b = liftKeys[s + 1],
    c = liftKeys[s - 1] || a,
    d = liftKeys[s + 2] || b;
  const key = liftValues;
  for (let i = 0; i < key.length; i++) key[i] = a[i] + (b[i] - a[i]) * smooth + (b[i] - c[i]) * m + (d[i] - a[i]) * n;

  facing.setFromRotationMatrix(_m4.makeBasis(F.f, F.u, hookZ.copy(F.l).negate()));
  seatQ.setFromRotationMatrix(_m4.makeBasis(F.l, F.u, F.f));
  const home = s === 0 ? 1 - smooth - n : s === 1 ? -m : 0;
  const land = s === extent - 1 ? smooth + m : s === extent - 2 ? n : 0;
  const q = _q0.fromArray(key, 3);
  const body = _v1.fromArray(key).applyQuaternion(facing).add(shoulder);
  if (home) {
    const from = _v0.copy(loopCentre).applyMatrix4(base);
    body.addScaledVector(from.sub(shoulder), home);
    neutral.copy(facing).invert().multiply(_q1.setFromRotationMatrix(base));
    if (neutral.w < 0) neutral.set(-neutral.x, -neutral.y, -neutral.z, -neutral.w);
    const first = liftKeys[0];
    q.x += home * (neutral.x - first[3]);
    q.y += home * (neutral.y - first[4]);
    q.z += home * (neutral.z - first[5]);
    q.w += home * (neutral.w - first[6]);
  }
  if (land) body.addScaledVector(_v0.copy(loopCentre).applyQuaternion(seatQ).add(end).sub(shoulder), land);
  q.normalize().premultiply(facing);
  targets.pole = new Vector3().fromArray(key, 7).applyQuaternion(facing);
  targets.roll = key[10];
  // Lift first when he is lower than the landing. A tilted corner can
  // reach the bank before the centre of the load has even descended.
  body.sub(grip.copy(loopCentre).applyQuaternion(q));
  const across = Math.abs(q.x * q.y + q.z * q.w);
  const along = Math.abs(q.y * q.z - q.x * q.w);
  body.y = Math.max(body.y, end.y + PACK.w * across + PACK.d * along);
  placePack(P, body, q);
}

// Unhook on the left, opposite the harpoon. Let the thumb open before
// letting the arm settle. The right palm waits for the end of the load
// and keeps the wrist from chasing the far corner through the chest.
export function gripPack(F, targets, P, { packCtl, pack, t, wk, dz, seat, lift, bag }) {
  const { f, l, u } = F;
  targets.drop = pack ? bag : 0;
  const lateral = (x, y, z) => seat.clone().addScaledVector(l, x).addScaledVector(u, y).addScaledVector(f, z);
  {
    const a = targets.l;
    const loop = pack ? 1 - 0.14 * ramp(t, 3.5, 3.62) : ramp(t, 0.032, 0.163);
    const close = bag * loop;
    const rot = _q1.setFromAxisAngle(outboard, targets.roll ?? (pack && lift === 0 ? liftKeys[0][10] : 0));
    const pos = new Vector3(0.0211, 0.03843, -0.03683).applyQuaternion(rot).add(loopCentre);
    const knuckles = new Vector3(-0.10535, -0.3016, 0.9476).applyQuaternion(rot);
    const finger = new Vector3(-0.11862, -0.94228, -0.3131).applyQuaternion(rot);
    if (packCtl || (pack && lift === 0 && P.obj?.visible)) {
      if (!packCtl) {
        P.obj.updateWorldMatrix(true, false);
        targets.pole = new Vector3()
          .fromArray(liftKeys[0], 7)
          .applyQuaternion(facing.setFromRotationMatrix(_m4.makeBasis(f, u, hookZ.copy(l).negate())));
      }
      pos.applyMatrix4(P.obj.matrixWorld);
      knuckles.transformDirection(P.obj.matrixWorld);
      finger.transformDirection(P.obj.matrixWorld);
    } else {
      pos.copy(lateral(pos.x, pos.y, pos.z));
      _q1.setFromRotationMatrix(_m4.makeBasis(l, u, f));
      knuckles.applyQuaternion(_q1);
      finger.applyQuaternion(_q1);
    }
    pos.addScaledVector(l, (pack ? 0.234 : 0.216) * (1 - loop));
    pos.addScaledVector(u, -0.17 * (1 - loop));
    pos.addScaledVector(f, (pack ? -0.11 : -0.092) * Math.sin(loop * Math.PI));
    a.p.lerp(pos, bag);
    if (pack) a.p.addScaledVector(l, 0.162 * Math.sin(bag * Math.PI));
    a.f.lerp(knuckles, bag);
    a.n.lerp(finger, bag);
    a.loop = ramp(close, 0.834, 1) * (pack ? 1 - ramp(t, 3.504, 3.6) : 1 - ramp(t, 0.537, 0.583));
    if (!pack) a.p.y += 0.043 * ramp(t, 0.558, 0.61) * (1 - ramp(t, 0.61, 0.74));
  }
  {
    const a = targets.r;
    const brace = ramp(lift, 0.43, 0.936);
    const slide = brace * bag;
    const rest = ramp(lift, 0.07, 0.635);
    const palm = dz
      .clone()
      .addScaledVector(l, -0.312)
      .addScaledVector(f, 0.2 + 0.23 * rest)
      .addScaledVector(u, 0.939 - 0.492 * wk);
    const pos = lateral(-0.267, 0.111, -0.065);
    if (packCtl) pos.lerp(_v0.set(-0.266, 0.111, -0.065).applyMatrix4(P.obj.matrixWorld), ramp(lift, 0.923, 1));
    palm.lerp(pos, brace).addScaledVector(l, -0.084 * Math.sin(brace * Math.PI));
    const axis = f
      .clone()
      .multiplyScalar(0.496 + 0.335 * rest)
      .addScaledVector(u, -0.826 + 0.359 * rest);
    a.f.lerp(axis, bag);
    a.f.lerp(u.clone().multiplyScalar(-0.51).addScaledVector(l, 0.058).addScaledVector(f, 0.85), slide);
    a.n.lerp(l.clone().multiplyScalar(0.825).addScaledVector(u, -0.455), bag);
    a.n.lerp(l.clone().multiplyScalar(0.996).addScaledVector(u, -0.08), slide);
    a.cup = bag * (0.49 - 0.263 * brace + 0.084 * Math.sin(lift * Math.PI));
    palm.addScaledVector(l, -0.019 * bump(t, ...(pack ? [3, 3.233] : [0.522, 0.704])));
    palm.y +=
      (pack ? ramp(t, 2.986, 3.078) * (1 - ramp(t, 3.131, 3.211)) : ramp(t, 0.513, 0.6) * (1 - ramp(t, 0.616, 0.765))) *
      0.156;
    a.p.lerp(palm, bag);
  }
  const release = 0.074 * Math.sin(bag * Math.PI);
  targets.l.p.y += release;
  targets.r.p.y += release;
}
