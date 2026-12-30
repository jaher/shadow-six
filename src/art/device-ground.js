import { Quaternion, Vector3 } from 'three';
import { pavedPoint } from './pavement/footing.js';

/**
 * Absolute visual support for small equipment placed at (x,z).
 * A boot's stride can step up a plinth outside the object. Sample the
 * actual footprint, including raised walks, paving and track beds.
 * Called with the world as receiver, like Entity.syncTransform surfaces.
 */
export function deviceGroundY(x,z) {
  if (!this) return 0;
  const h=this.lyingY?.(x,z) ?? this.groundY?.(x,z) ?? 0;
  const top=this.drawGroundY?.(x,z,true);
  return (this.grid?.elevAt?.(x,z) ?? 0) + pavedPoint(this, x, z, top == null ? h : Math.max(h, top));
}

// Timed and remote charges already have the authored level in their
// transform. Add only the visual relief and the paving above it.
export function chargeGroundY(x,z) {
  return pavedPoint(this,x,z,this?.groundY?.(x,z) ?? 0);
}

const up = new Vector3(0,1,0), normal = new Vector3();
const maxSlope = Math.tan(Math.PI/6);

/** One seat for the first-person parcel and the live prop. Bound the
 * gradient at a ledge so the parcel never stands on end. */
export function chargeTilt(world,x,z,out) {
  if (!world?.groundY) return null;
  const h=.15;
  const gx=(chargeGroundY.call(world,x+h,z)-chargeGroundY.call(world,x-h,z))/(2*h);
  const gz=(chargeGroundY.call(world,x,z+h)-chargeGroundY.call(world,x,z-h))/(2*h);
  const g=Math.hypot(gx,gz), k=g>maxSlope ? maxSlope/g : 1;
  normal.set(-k*gx,1,-k*gz).normalize();
  return normal.y<.9999 ? (out || new Quaternion()).setFromUnitVectors(up,normal) : null;
}
