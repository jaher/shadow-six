// Endpoints only. The current task and its events own the time of the handoff.
// Each output is a separate caller-owned { position, quaternion } in metres.
import { Quaternion, Vector3 } from 'three';
import { headingToRotY } from '../core/math.js';
import { deviceGroundY } from '../art/device-ground.js';
import { CONFIG } from '../config.js';

const up = new Vector3(0,1,0), normal = new Vector3(), tilt = new Quaternion();
const maxSlope = Math.tan(Math.PI/6);
const palm = new Vector3(0,-.01,.05);
const across = new Quaternion().setFromAxisAngle(up,Math.PI/2);

// Match sapper.js and the ground prop, including its actual terrain relief.
// Trap uses the frame of trap_body, since its heading is baked into that child.
export function placementPose(out, unit, id=unit?.currentActionId, target=unit?.currentActionTarget) {
  if (!unit) return null;
  const {world} = unit;
  let {x,z,heading=0,y=0} = unit;
  const trap = id==='trap' || (id==='hand' && target?.interactKind==='trap');
  if (trap) {
    if (!Number.isFinite(target?.x) || !Number.isFinite(target.z)) return null;
    const dx=target.x-x, dz=target.z-z, d=Math.hypot(dx,dz);
    const k=id==='trap' && d>CONFIG.abilities.trap.range ? CONFIG.abilities.trap.range/d : 1;
    x+=dx*k;
    z+=dz*k;
    // Trap has no authored floor offset or terrain tilt. Entity yaw is
    // separate from the azimuth stored on the trap's body.
    y=0;
    heading=id==='trap' ? (d>1e-3 ? Math.atan2(dx,dz) : 0) : target.trapHeading;
    out.quaternion.setFromAxisAngle(up,headingToRotY(0)+heading);
  } else {
    if (id==='takeCharge') {
      if (target?.interactKind!=='bomb') return null;
      ({x,z,y=0,heading=0}=target);
    } else if (id==='timeBomb' || id==='remoteBomb') {
      if (unit.scripted) {
        const entry=unit.insideStructure?.params?.structure?.entry;
        const spot=entry?.charge ?? entry?.at;
        if (!spot || unit.scripted.moving) return null;
        [x,z]=spot;
        y=0;
      } else {
        x+=.4*Math.cos(heading);
        z+=.4*Math.sin(heading);
      }
    } else return null;
    out.quaternion.setFromAxisAngle(up,headingToRotY(heading));
    // Bomb.syncTransform samples groundY, even where drawGroundY adds paving.
    if (world?.groundY) {
      const h=.15;
      const gx=(world.groundY(x+h,z)-world.groundY(x-h,z))/(2*h);
      const gz=(world.groundY(x,z+h)-world.groundY(x,z-h))/(2*h);
      const g=Math.hypot(gx,gz), k=g>maxSlope ? maxSlope/g : 1;
      normal.set(-k*gx,1,-k*gz).normalize();
      if (normal.y<.9999) out.quaternion.premultiply(tilt.setFromUnitVectors(up,normal));
    }
  }
  out.position.set(x,trap ? deviceGroundY.call(world,x,z) : y+(world?.groundY?.(x,z) ?? 0),z);
  return out;
}

// Convert the active lens into the stationary carry frame. chargeWeapon
// offsets the parcel in the palms and turns it across the hands. Its scale
// already matches makeCharge. Pass false for an unoffset prop like trap_body.
export function placementEye(out, camera, pose, parcel=true) {
  const q=out.quaternion.copy(pose.quaternion).invert();
  if (parcel) q.premultiply(across);
  out.position.subVectors(camera.position,pose.position).applyQuaternion(q);
  if (parcel) out.position.add(palm);
  q.multiply(camera.quaternion);
  return out;
}

// Equivalently keep the carry lens fixed and move the entire hand assembly.
// contact = placementEye(...). Solve inverse(eye) * motion = inverse(contact).
export function placementMotion(out, eye, contact) {
  const q=out.quaternion.copy(contact.quaternion).invert().premultiply(eye.quaternion);
  out.position.copy(contact.position).applyQuaternion(q).negate().add(eye.position);
  return out;
}
