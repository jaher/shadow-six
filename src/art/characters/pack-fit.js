// Pack and long gun must use the *same* bind frame. Solving a sling from
// the current world up vector puts it through the bag when standing up
// from prone, and caches that pose on the Sniper until the next clip.
import { fitStandingClip } from './standing-rest.js';
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

// Rearward offset (metres) beyond the bag's padded face. Measured on the
// four clothed backs in spine_03 space, including the Sapper's jerkin.
const setback = new Map([
  ['greenberet', .067], ['sapper', .075], ['sniper', .055], ['driver', .066],
]);

export function packFrame(h, id) {
  const mesh = h.parts?.LOD0, sk = mesh?.skeleton, eye = h.info?.eyeL;
  if (!sk || !eye || !setback.has(id)) return null;
  const i = sk.bones.indexOf(h.bones.spine_03);
  if (i < 0) return null;
  return new Matrix4().makeTranslation(0, eye[2] * .759 + (id === 'greenberet' ? .022 : 0), -setback.get(id))
    .premultiply(mesh.bindMatrix).premultiply(sk.boneInverses[i]);
}

export function hasRifleSling(id) {
  return id === 'sniper' || id === 'driver' || id === 'driver_burns';
}

// Use the same diagonal on return as on pickup. The world axes of
// a crouching shooter put the harpoon stock through his belt on recovery.
function stowHarpoon(h, weapon) {
  const sk = h.parts?.LOD0?.skeleton;
  const back = h.bones.spine_03;
  const i = sk?.bones.indexOf(back);
  if (i == null || i < 0) return false;
  const rest = sk.boneInverses[i].clone().invert();
  const pivot = new Vector3().setFromMatrixPosition(rest).add(new Vector3(-.13, -.08, -.149));
  const barrel = new Vector3(.18, 1, -.12).normalize();
  const right = new Vector3(0, 0, -1).cross(barrel).normalize();
  const basis = rest.makeBasis(right, barrel.clone().cross(right), barrel).setPosition(pivot);
  basis.premultiply(sk.boneInverses[i]).decompose(weapon.position, weapon.quaternion, weapon.scale);
  back.add(weapon);
  return true;
}

export function stowBesidePack(h, weapon, hold) {
  if (hold === 'sling' && h.weaponName === 'harpoon_gun') return stowHarpoon(h, weapon);
  if (!hasRifleSling(h.info?.id)) return false;
  // The scarred Driver still has his medic bag on his right hip but
  // carries no field pack. Use the same coat bind, without adding kit.
  const light = h.info.id === 'driver_burns';
  const frame = packFrame(h, light ? 'driver' : h.info.id);
  if (!frame) return false;
  // Bind the gun to the rear of the pack with the trigger guard facing
  // the reaching palm. Clear the scope, adjuster and metal butt plate.
  const mount = new Matrix4().makeRotationX(-Math.PI / 2)
    .premultiply(new Matrix4().makeRotationY(-Math.PI / 2));
  const smg = h.weaponName === 'thompson';
  if (!smg) mount.multiply(new Matrix4().makeRotationZ(MathUtils.degToRad(170)));
  if (light) {
    // Cross the back. The muzzle clears the right ear and the butt
    // hangs above the left belt, away from the medical pouch.
    mount.premultiply(new Matrix4().makeRotationZ(.39));
    mount.premultiply(new Matrix4().makeRotationX(-.065));
    mount.setPosition(.056, .115, -.120);
  } else mount.setPosition(-.1, smg ? -.060 : -.132, smg ? -.288 : -.281);
  frame.multiply(mount).decompose(weapon.position, weapon.quaternion, weapon.scale);
  h.bones.spine_03.add(weapon);
  return true;
}

const fitted = new WeakSet();

// The Green Beret's shovel and belt pick were exported on the pelvis.
// The pick's end cap is disconnected at a UV seam and lies inside the
// shovel bounds. Leave the whole belt row alone. The shovel has only
// three rows of vertices (blade ends and grip) at all three resolutions.
// Fit it in the main compartment once, for both rendering and shadows.
export function stowSpade(mesh) {
  const g = mesh.geometry;
  if (fitted.has(g)) return;
  const { position: p, normal, _mask: mask, skinIndex, skinWeight } = g.attributes;
  if (!skinIndex || !skinWeight || !mask || !normal) return;
  const spine = mesh.skeleton.bones.findIndex(b => b.name === 'spine_03');
  if (spine < 0) return;
  const n = new Vector3(), scale = .56;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (mask.getX(i) + mask.getY(i) >= .5 || Math.abs(p.getX(i)) >= .085 ||
        p.getZ(i) >= -.08 || y <= 1.18 || y >= 1.71 || (y > 1.25 && y < 1.31)) continue;
    p.setXYZ(i, p.getX(i), 1.452 + scale * (y - 1.43), p.getZ(i) - .087);
    n.fromBufferAttribute(normal,i);
    n.y /= scale;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    skinIndex.setXYZW(i, spine, 0, 0, 0);
    skinWeight.setXYZW(i, 1, 0, 0, 0);
  }
  p.needsUpdate = normal.needsUpdate = skinIndex.needsUpdate = skinWeight.needsUpdate = true;
  fitted.add(g);
}

// Tailor the already cloned UAL tracks once per template. The original
// reload reaches behind the left shoulder. Go round the hip instead.
// Widen the right elbow's arc as the palm plants to get up after a fall.
// Axes are in the track's parent space (spine and right clavicle).
export function fitPackMotion(id, clip) {
  fitStandingClip(id, clip);
  // Keep the left elbow outside the folded satchel until he plants
  // his palm. The right arm still clears the pack on the existing arc.
  if (id === 'sapper' && clip.name === 'stand_up') {
    const arm = clip.tracks.find(t => t.name === 'upperarm_l.quaternion');
    const axis = new Vector3(.8,-.53,.3).normalize(), turn = new Quaternion(), q = new Quaternion();
    if (arm) for (let i = 0; i < arm.times.length; i++) {
      const w = .27 * (1 - MathUtils.smoothstep(arm.times[i] / clip.duration,.025,.142));
      if (!w) break;
      turn.setFromAxisAngle(axis,w);
      q.fromArray(arm.values,i*4).premultiply(turn).normalize().toArray(arm.values,i*4);
    }
  }
  const reload = clip.name === 'reload';
  if ((!reload && clip.name !== 'stand_up') || !setback.has(id)) return;
  const name = reload ? 'clavicle_l.quaternion' : 'upperarm_r.quaternion';
  const track = clip.tracks.find(t => t.name === name);
  if (!track) return;
  const axis = reload ? new Vector3(0,1,0) : new Vector3(.5,.37,.78).normalize();
  const q = new Quaternion(), turn = new Quaternion();
  for (let i = 0; i < track.times.length; i++) {
    const t = track.times[i] / clip.duration;
    const w = reload
      ? -.59 * MathUtils.smoothstep(t,.03,.21) * (1-MathUtils.smoothstep(t,.27,.44))
      : .73 * MathUtils.smoothstep(t,.1,.24) * (1-MathUtils.smoothstep(t,.35,.48));
    if (!w) continue;
    turn.setFromAxisAngle(axis,w);
    q.fromArray(track.values,i*4).premultiply(turn).normalize().toArray(track.values,i*4);
  }
}

// The sling releases behind the right arm. Start outboard, then turn the
// stock forward once it has cleared the blanket. Reverse on the way back.
export function drawArc(h, gun, t) {
  if (!hasRifleSling(h.info?.id)) return false;
  if (t <= 0 || t >= 1) return true;
  const reach = MathUtils.smoothstep(t,0,.34) * (1 - MathUtils.smoothstep(t,.56,1));
  const back = Math.min(1,t/.117) * (1 - MathUtils.smoothstep(t,.18,.65));
  const delta = new Vector3(-.36*reach, .06*reach, -.23*back);
  delta.applyQuaternion(h.bones.spine_03.getWorldQuaternion(new Quaternion()));
  gun.setPosition(delta.add(new Vector3().setFromMatrixPosition(gun)));
  return true;
}
