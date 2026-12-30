// A sentry's weapon is a child of his frame, alongside the skeleton.
// Follow the displayed hold through impact. Release in world space so
// the stock doesn't travel with a settling (or airborne) ragdoll.
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { corpseGround } from './corpse-ground.js';
import { stockFloor } from './characters/enemies/stock-rest.js';

const v = () => new Vector3(), q = () => new Quaternion();
const up = v().set(0, 1, 0), bore = v().set(0, 0, 1);
const p = v(), axis = v(), rot = q(), inv = q(), handRotation = q(), temp = v(), hand = v();
const step = MathUtils.smoothstep;

function ground(s, point, direction, along) {
  return s.floor(point.x + along * direction.x, point.z + along * direction.z);
}

// Lay the barrel along the grade. The action is wider than the muzzle,
// so the barrel end can also tip down a little further than the receiver.
function align(s, h) {
  axis.copy(bore).applyQuaternion(s.end);
  const dy = ground(s, s.to, axis, s.front) - ground(s, s.to, axis, -s.rear);
  const rest = h.weaponName === 'kar98k' ? .055 : h.weaponName === 'mg34' ? .037 : 0;
  const grade = MathUtils.clamp(Math.atan2(dy, s.front + s.rear), -.65, .65);
  s.end.premultiply(rot.setFromAxisAngle(temp.crossVectors(up, axis).normalize(), rest - grade));
}

// The bottom can be the magazine, a bipod or the stock as it rolls.
// Project the terrain normal into the weapon's frame and test the same
// shape at both levels of detail. Include high points between the ends.
function support(h, s, point, orientation) {
  axis.copy(bore).applyQuaternion(orientation);
  const span = s.front + s.rear;
  // A cross-slope can push a magazine or pistol grip through the
  // surface even when the stock and muzzle are both above it.
  const { x, z } = point, y = s.floor;
  const dx = MathUtils.clamp((y(x + .15, z) - y(x - .15, z)) / .30, -.7, .7);
  const dz = MathUtils.clamp((y(x, z + .15) - y(x, z - .15)) / .30, -.7, .7);
  const n = temp.set(-dx, 1, -dz), grade = axis.x * dx + axis.z * dz;
  let height = y(x, z);
  for (let i = 0; i <= 6; i++) {
    const d = span * (i / 6) - s.rear;
    height = Math.max(height, ground(s, point, axis, d) - grade * d);
  }
  n.applyQuaternion(inv.copy(orientation).invert());
  return height + stockFloor(h, n) * s.scale.y + .003;
}

// Check the whole stock, not only the grip. The drop is scenery:
// read static collision and the drawn floor, never add a blocker.
function clear(s, x, z) {
  const g = s.grid;
  if (!g) return true;
  axis.copy(bore).applyQuaternion(s.end);
  for (let i = 0; i <= 8; i++) {
    const d = (s.front + s.rear + .14) * (i / 8) - s.rear - .07;
    const px = x + axis.x * d, pz = z + axis.z * d;
    if (Math.abs(s.floor(px, pz) - s.origin.y) > .68) return false;
    for (let j = -1; j <= 1; j++) {
      const a = px + j * axis.z * s.width, b = pz - j * axis.x * s.width;
      if (g.blockAt?.(a, b) || g.solidAt?.(a, b)) return false;
    }
  }
  return true;
}

// Try sliding the weapon along the body, then rolling it beside the
// nearer arm. Tight corridors may only leave room lengthwise.
function land(s) {
  if (clear(s, s.to.x, s.to.z)) return;
  const across = temp.copy(s.to).sub(s.origin).dot(s.out);
  for (const d of [across, .48, -.48, .22, -.22, 0]) {
    for (const shift of [-.36, 0, -.68, .4, .73]) {
      temp.copy(s.origin).addScaledVector(s.out, d).addScaledVector(s.aft, shift);
      if (clear(s, temp.x, temp.z)) {
        s.to.copy(temp);
        return;
      }
    }
  }
}

function begin(h, s, u) {
  s.frame.decompose(s.origin, s.rotation, s.scale);
  s.rotation.normalize();
  s.from = s.p.clone().applyMatrix4(s.frame);
  s.attitude = q().multiplyQuaternions(s.rotation, s.q).normalize();
  // Stance tilt belongs to the release orientation, not the landing.
  axis.copy(bore).applyQuaternion(s.rotation);
  s.rotation.setFromAxisAngle(up, Math.atan2(axis.x, axis.z));
  s.floor = corpseGround(u) || (() => s.origin.y);
  s.offset = 0;
  s.blast = u._rd?.mode === 'blast';
  const small = !h.weapon.userData.sockets.butt;
  s.front = h.weapon.userData.sockets.muzzle?.z ?? .8;
  s.rear = small ? .055 : h.weaponName === 'mp40' ? .275 : .355;
  const sling = s.slung;
  // As the hand comes off a raised rifle it swings back past the
  // butt. Give that long stock more room in mid-flight.
  s.arc = sling ? .10 : (small || s.prone || s.blast) ? .058 : .17;
  s.out = v().set(sling ? 1 : -1, 0, 0).applyQuaternion(s.rotation);
  s.aft = v().set(0, 0, -1).applyQuaternion(s.rotation);
  s.wake = v();
  s.to = v().set(sling ? .99 : s.prone ? -.57 : -.71, 0, sling ? -.28 : s.prone ? .48 : .58)
    .applyQuaternion(s.rotation).add(s.origin);
  s.end = q().setFromAxisAngle(up, sling ? Math.PI - .16 : -.15)
    .multiply(rot.setFromAxisAngle(bore, Math.PI / 2)).premultiply(s.rotation).normalize();
  s.width = h.weaponName === 'mp40' ? .275 : .155;
  s.grid = u.world?.grid;
  s.paired = u.deathCause === 'knife' && u.world?.knifeKills?.some(r => r.v === u);
  land(s);
  s.to.y = s.floor(s.to.x, s.to.z);
  align(s, h);
  s.delay = s.blast ? .012 : s.prone ? .042 : .095;
  s.time = Math.max(.29, Math.sqrt(Math.max(0, s.from.y - s.to.y) / 4.905));
  s.active = true;
}

function throwGun(h, s, u, t) {
  const x = Math.min(1, t / (s.time + s.delay));
  const a = step(x, s.slung ? .09 : .14, 1);
  p.lerpVectors(s.from, s.to, a);
  const arc = 4 * a * (1 - a);
  p.addScaledVector(s.out, s.arc * arc);
  // Peel the stock off the coat before passing the swinging elbow.
  if (s.slung) p.addScaledVector(s.aft, .37 * step(x, 0, .33) * (1 - step(x, .33, 1)));
  const fall = MathUtils.clamp((t - s.delay) / s.time, 0, 1);
  p.y = MathUtils.lerp(s.from.y, s.to.y, fall * fall);
  if (!s.slung && !s.blast && t < .24) {
    const b = h.bones;
    b.hand_r.getWorldPosition(hand).lerp(b.middle_01_r.getWorldPosition(temp), .55);
    hand.sub(s.hand).clampLength(0, Math.min(.18, 2.5 * t));
    p.addScaledVector(hand, 1 - step(t, .095, .24));
  }
  if (!s.slung && !s.prone && !s.blast) {
    const reach = .16 * step(t, .075, .18) * (1 - step(t, .18, .34));
    p.addScaledVector(s.aft, -reach).addScaledVector(s.out, reach * .6);
  }
  if (s.blast) {
    // Inherit some of the initial impulse. Stop sampling after release.
    const rec = u._rd?.view;
    if (rec && t < .115) {
      temp.set(rec.b[0] - rec.p0[0], 0, rec.b[2] - rec.p0[2]).clampLength(0, .7);
      if (clear(s, s.to.x + 1.18 * temp.x, s.to.z + 1.18 * temp.z)) s.wake.copy(temp);
    }
    p.addScaledVector(s.wake, .58 + .6 * a);
    p.y += .1 * arc;
  }
  rot.slerpQuaternions(s.attitude, s.end, step(x, .10, 1));
  const impact = support(h, s, p, rot);
  p.y = x < 1 ? Math.max(impact, p.y) : impact;
  if (x === 1) {
    s.to.copy(p);
    s.down = true;
  }
}

function draw(h, point, orientation, seat) {
  const w = h.weapon;
  w.visible = true;
  h.object.worldToLocal(w.position.copy(point));
  h.object.getWorldQuaternion(w.quaternion).invert().multiply(orientation);
  w.updateMatrixWorld(true);
  h.portrait?.updateSling?.(seat, true);
}

export function plantKnifeWeapon(m, matrix, age) {
  const s = m._release, h = m.real.inner;
  if (!s?.active) return;
  if (!s.down) {
    matrix.decompose(s.to, s.end, temp);
    s.end.normalize();
    const settle = step(age, .13, .21);
    if (settle > 0) {
      handRotation.copy(s.end);
      align(s, h);
      s.end.slerp(handRotation, 1 - settle);
    }
    const y = support(h, s, s.to, s.end);
    if (age < .21) {
      s.to.y = MathUtils.lerp(Math.max(s.to.y, y), y, settle);
      matrix.compose(s.to, s.end, s.scale);
      return;
    }
    s.to.y = y;
    s.down = true;
  }
  matrix.compose(s.to, s.end, s.scale);
}

export function releaseWeapon(m, u, contact) {
  const h = m.real.inner, w = h.weapon;
  if (!w || w.parent !== h.object) return false;
  if (u.alive) {
    if (!w.visible) {
      m._release = null;
      return false;
    }
    const s = m._release ||= {
      frame: new Matrix4(), hand: v(), origin: v(), scale: v(), size: v(), p: v(), rotation: q(), q: q(),
    };
    s.frame.copy(h.object.matrixWorld);
    s.p.copy(w.position);
    s.size.copy(w.scale);
    s.q.copy(w.quaternion);
    s.prone = h._wKey === 'pg:l' || h._wKey === 'pg:r';
    s.slung = !s.prone && h.slingSeat > .5;
    if (!s.slung) s.hand.setFromMatrixPosition(h.bones.hand_r.matrixWorld)
      .lerp(temp.setFromMatrixPosition(h.bones.middle_01_r.matrixWorld), .55);
    s.active = s.down = false;
    return false;
  }
  const s = m._release;
  if (!s) return false;
  if (u.state !== 'dead' || u.hiddenBody || u.vehicle) {
    m._release = null;
    return false;
  }
  if (!s.active) {
    if (contact === 1) {
      h.object.updateWorldMatrix(true, false);
      // A walking target can advance between his last draw and the shot.
      // Transfer the palm with the captured hold, or the first movement
      // of his wrist includes that step a second time.
      if (!s.slung) s.hand.applyMatrix4(s.frame.invert()).applyMatrix4(h.object.matrixWorld);
      s.frame.copy(h.object.matrixWorld);
    }
    begin(h, s, u);
  }
  if (s.down) {
    if (w.visible && s.frame.equals(h.object.matrixWorld) &&
        w.position.equals(s.p) && w.scale.equals(s.size) && w.quaternion.equals(s.q)) return false;
    draw(h, s.to, s.end, 0);
    s.frame.copy(h.object.matrixWorld);
    s.p.copy(w.position);
    s.size.copy(w.scale);
    s.q.copy(w.quaternion);
    return true;
  }
  // Paired takedowns own the move until they plant the gun.
  const age = (u.world?.time ?? 0) - (u.deathTime ?? 0);
  if (s.paired && age < .35) return false;
  // Keep the last offset once the display clock retires the hit.
  const shown = m._hitAge ?? (m._arrival ? (u.world?.fx?.time ?? m._arrival.start) - m._arrival.until : null);
  if (shown != null) s.offset = age - shown;
  const t = Math.max(0, age - s.offset);
  if (!t || contact === 1) {
    w.visible = true;
    w.position.copy(s.p);
    w.scale.copy(s.size);
    w.quaternion.copy(s.q);
    w.updateMatrixWorld(true);
    h.portrait?.updateSling?.(s.slung ? 1 : 0);
    return true;
  }
  throwGun(h, s, u, t);
  draw(h, p, rot, s.slung ? 1 - step(t, 0, .11) : 0);
  return true;
}
