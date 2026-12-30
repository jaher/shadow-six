// Shared support plane for the pan, the two sets of hands and a
// stepping sole. Stay on the centre's floor at a kerb or stair riser.
import { MathUtils, Vector3 } from 'three';
import { deviceGroundY } from './device-ground.js';

const up=new Vector3(0,1,0), normal=new Vector3();
const span=.35; // midway along each spring
function slope(world,p,x,z) {
  const a=deviceGroundY.call(world,p.x+x,p.z+z)-p.y;
  const b=deviceGroundY.call(world,p.x-x,p.z-z)-p.y;
  // A continuous slope has equal and opposite offsets. Reject a
  // change of floor and fade the tilt approaching a sharp crest.
  if (Math.abs(a+b)>.024 || Math.abs(a-b)<1e-6) return 0;
  // On narrow stairs the far samples can land on opposite treads.
  // Check the two half-spans too before treating them as a ramp.
  const h=deviceGroundY.call(world,p.x+x*.5,p.z+z*.5)-p.y;
  const k=deviceGroundY.call(world,p.x-x*.5,p.z-z*.5)-p.y;
  const residual=Math.max(Math.abs(a+b),Math.abs(a-2*h),Math.abs(b-2*k));
  return (a-b)/(2*span)*(1-MathUtils.smoothstep(residual,.007,.024));
}

export function trapTilt(world,p,out) {
  if (!world) return out.identity();
  const dx=slope(world,p,span,0), dz=slope(world,p,0,span);
  const g=Math.hypot(dx,dz);
  if (g<1e-6 || g>.18) return out.identity();
  // Limit the rise at the outside of the steel to about 36 mm.
  const k=Math.min(1,.076/g)*(1-MathUtils.smoothstep(g,.09,.18));
  return out.setFromUnitVectors(up,normal.set(-k*dx,1,-k*dz).normalize());
}
