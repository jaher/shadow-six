// Ground contact for the issued long guns in the actor's support frame.
// Conservative cross sections in mm enclose both meshes. Use the same
// envelope in both detail bands so a zoom never changes a wrist angle.
// Each span is min/max x, min/max y, min/max z in the weapon frame.
import { Quaternion, Vector3 } from 'three';
import { twoBoneIK } from '../pipeline/weapons.js';

const rests = {
  kar98k: [
    -21,21,-141,-6,-350,-316,  -21,21,-95,42,-98,0,
    -62,19,-48,37,0,67,       -16,16,-40,52,135,187,
    -21,31,-36,43,451,469,    -21,21,-36,43,596,644,
    -11,11,17,55,802,830
  ],
  mp40: [
    -25,27,-35,29,-274,-209,  -24,24,-88,77,-40,77,
    -19,19,-251,64,128,203,   -19,28,0,65,190,271,
    -14,14,14,73,398,455
  ],
  mg34: [
    -20,20,-81,21,-353,-328,  -26,26,-94,64,-74,77,
    -91,26,-2,48,147,198,     -26,26,-3,89,208,321,
    -23,32,17,89,315,398,     -23,23,17,63,506,597,
    -63,63,-11,77,705,786,    -15,15,25,55,872,920
  ]
};
const pivot = new Vector3(), normal = new Vector3(), start = new Vector3();
const contact = new Vector3(), axis = new Vector3(), turn = new Quaternion();
const mpGrip = new Vector3(0, -.15, .19);
function lowest(regions, n, w) {
  let hit = Infinity;
  const ix = +(n.x < 0), iy = 2 + +(n.y < 0), iz = 4 + +(n.z < 0);
  for (let i=0; i<regions.length; i+=6) {
    const x=regions[i+ix], y=regions[i+iy], z=regions[i+iz];
    const height=n.x*x+n.y*y+n.z*z;
    if (height < hit) {
      contact.set(x,y,z).multiplyScalar(.001);
      hit=height;
    }
  }
  if (regions === rests.mg34) {
    // Project the folded foot corners through the same two hinge
    // coefficients used by deployBipod in enemy_weapons.
    const c=1+(w.morphTargetInfluences?.[0] || 0), s=w.morphTargetInfluences?.[1] || 0;
    const x=ix ? 58 : -58;
    const y=n.y*c+n.z*s < 0 ? 10 : -9, z=n.z*c-n.y*s < 0 ? 6 : -256;
    const a=y*c-z*s, b=744+y*s+z*c;
    if (x*n.x+a*n.y+b*n.z < hit) contact.set(x,a,b).multiplyScalar(.001);
  }
  return contact.dot(n);
}

// The same envelope grounds the released gun through its roll.
export function stockFloor(h, up) {
  const shape = rests[h.weaponName];
  if (shape) return -lowest(shape, up, h.weapon);
  // A sidearm can leave the officer's hand during a shot.
  return .016 * Math.abs(up.x) + .052 * Math.max(0, -up.y) + .102 * Math.max(0, up.y)
    + .043 * Math.max(0, up.z) + .20 * Math.max(0, -up.z);
}

// Find the smallest change in tilt that lifts the low end clear, pivoting
// around the supporting fist. If both ends touch, let the hand rise too.
export function restStock(h) {
  const w=h.weapon, shape=rests[h.weaponName];
  if (!shape || w.parent!==h.object) return;
  const m=w.matrix.elements;
  const g=h._wKey==='pg:l' ? w.userData.sockets.grip_r :
    h.weaponName==='mp40' ? mpGrip : (w.userData.sockets.sling_f || w.userData.sockets.grip_r);
  if (!g) return;
  normal.set(m[1],m[5],m[9]);
  const scale=normal.length();
  if (scale<1e-6) return;
  normal.multiplyScalar(1/scale);
  start.copy(normal);
  pivot.copy(g).applyMatrix4(w.matrix);
  const floor=(.001-pivot.y)/scale;
  let depth=floor+normal.dot(g)-lowest(shape,normal,w);
  if (depth<=0) return;
  for (let i=0; i<3 && depth>.0001; i++) {
    contact.sub(g);
    const d=normal.dot(contact);
    axis.copy(contact).addScaledVector(normal,-d);
    const span=axis.length();
    if (span<.07) break;
    const limit=Math.max(-1,Math.min(1,floor/Math.hypot(span,d)));
    const theta=Math.min(.39,Math.asin(limit)-Math.atan2(d,span));
    normal.multiplyScalar(Math.cos(theta)).addScaledVector(axis,Math.sin(theta)/span);
    depth=floor+normal.dot(g)-lowest(shape,normal,w);
  }
  w.quaternion.multiply(turn.setFromUnitVectors(normal,start));
  w.position.copy(g).multiply(w.scale).applyQuaternion(w.quaternion).negate().add(pivot);
  depth=Math.max(0,depth*scale);
  w.position.y+=depth;
  w.updateMatrixWorld(true);
  if (depth>.0001 && !h._ho.from) {
    // The MP40 magazine can touch while the fist is still dropping.
    // Raise the wrist with the grip. Preserve the elbow bend and hand
    // orientation. A transfer drives its own support hand instead.
    const b=h.bones, side=h._wKey==='pg:l' ? 'l' : 'r', hand=b['hand_'+side];
    pivot.setFromMatrixPosition(hand.matrixWorld);
    axis.setFromMatrixColumn(h.object.matrixWorld,1);
    twoBoneIK(b['upperarm_'+side],b['lowerarm_'+side],hand,pivot.addScaledVector(axis,depth));
  }
}
