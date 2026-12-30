// A haversack takes the first contact in a fall onto the back. Settle
// the chest against the load and the heels and palms against the ground.
// Work after the body mixer and the corpse solver, in world metres.
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { CORPSE_BONES, restOnGround } from './corpse-ground.js';

// Hip and lumbar turns (radians), compression of the stuffed pockets.
// The Green Beret's shovel holds his main compartment open.
const cut = {
  sapper: [.32,.48,.43], driver: [.44,.335,.43],
  sniper: [.57,.48,.43], greenberet: [.93,.385,.025],
};
const { smoothstep, clamp } = MathUtils;
const p = new Vector3(), parent = new Quaternion(), turn = new Quaternion();
const axis = new Vector3(), across = new Vector3(), floor = new Vector3();
const front = new Vector3(), neck = new Vector3();
const waist = new WeakMap(), seams = new WeakMap();
const joints = [...CORPSE_BONES,'spine_02','spine_03','clavicle_l','clavicle_r'];

function rotate(guard,bone,axis,angle) {
  guard.touch(bone);
  bone.parent.getWorldQuaternion(parent);
  turn.setFromAxisAngle(p.copy(axis).applyQuaternion(parent.invert()),angle);
  bone.quaternion.premultiply(turn);
  bone.updateMatrixWorld(true);
}

// Both levels squash around the inner tapes. Their original position
// and scale stay private to the wearer. The pattern geometry is shared.
function press(mesh,amount) {
  if (!mesh) return;
  let seam = seams.get(mesh);
  if (!seam) {
    if (!amount) return;
    seams.set(mesh,seam = { depth:mesh.scale.z, at:mesh.position.clone() });
  }
  mesh.scale.z = seam.depth*(1-amount);
  mesh.position.copy(seam.at).addScaledVector(p.set(0,0,-.064).applyQuaternion(mesh.quaternion),amount);
  mesh.updateMatrixWorld(true);
}

export function releasePack(model) {
  const h = model.real.inner;
  press(h.uniform?.kit[0],0);
  press(h.portrait?.kit[0],0);
  model._pressedPack = 0;
}

// The tactical mesh is always available, even at portrait distance.
// Project it on the local slope, then check the actual ground at its
// lowest point. This avoids thousands of terrain queries each tick.
function clearance(mesh,ground) {
  const pos = mesh.geometry.attributes.position, e = mesh.matrixWorld.elements;
  const x = e[0]*floor.x + e[1]*floor.y + e[2]*floor.z;
  const y = e[4]*floor.x + e[5]*floor.y + e[6]*floor.z;
  const z = e[8]*floor.x + e[9]*floor.y + e[10]*floor.z;
  let min = Infinity, index = 0;
  for (let i=0; i<pos.count; i++) {
    const d = x*pos.getX(i)+y*pos.getY(i)+z*pos.getZ(i);
    if (d < min) { min = d; index = i; }
  }
  p.fromBufferAttribute(pos,index).applyMatrix4(mesh.matrixWorld);
  return p.y-ground(p.x,p.z);
}

// Load transfer can bring the hip case or the belt pick under him.
function beltGap(mesh,ground) {
  let list = waist.get(mesh);
  if (!list) {
    const { skinIndex } = mesh.geometry.attributes;
    const belt = mesh.skeleton.bones.map(b=>/^(pelvis_case|spine_01_loops|pelvis)$/.test(b.name));
    list = [];
    for (let i=0; i<skinIndex.count; i++) if (belt[skinIndex.getX(i)]) list.push(i);
    waist.set(mesh,list);
  }
  let low = Infinity, x = 0, z = 0, y = 0;
  for (const i of list) {
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    const d = p.dot(floor);
    if (d < low) { low = d; x = p.x; y = p.y; z = p.z; }
  }
  return y-ground(x,z);
}

function jointGap(bone,ground) {
  p.setFromMatrixPosition(bone.matrixWorld);
  return p.y-ground(p.x,p.z);
}

function brace(model,mesh,contact,weight) {
  const h = model.real.inner, b = h.bones, guard = model._guard;
  const [pelvis,lumbar,compression] = cut[h.info.id];
  const pitch = Math.asin(clamp(axis.dot(floor),-1,1));
  // A conscious man resting on his pack braces on an elbow and
  // keeps his chin up. Let the bedroll carry the shoulders.
  const alert = model._br?.clip === 'die' || model._br?.clip === 'stand_up';
  const incline = -.026 + .112*(model._br?.plant || 0);
  const target = clamp(incline-pitch,-.48,.40)*weight;
  const hip = pelvis*weight, lower = lumbar*weight;
  across.crossVectors(axis,floor).normalize();
  // Fold over the seat, undoing the hip turn on both upper legs.
  rotate(guard,b.pelvis,across,hip);
  rotate(guard,b.thigh_l,across,-hip);
  rotate(guard,b.thigh_r,across,-hip);
  rotate(guard,b.spine_01,across,lower-hip);
  rotate(guard,b.spine_02,across,.25*(target-lower));
  rotate(guard,b.spine_03,across,.75*(target-lower));
  // Round the left shoulder clear of the bedroll. The Driver must
  // carry the right forearm around his medical case as he gets up.
  axis.setFromMatrixColumn(mesh.matrixWorld,1).normalize();
  front.setFromMatrixColumn(mesh.matrixWorld,2).normalize();
  // Keep a channel just below the elbow for a retained long gun.
  const room = model._br?.stowed ? contact : 0;
  rotate(guard,b.clavicle_l,axis,-.25*contact-.21*room);
  if (room) {
    rotate(guard,b.upperarm_l,axis,-.17*room);
    rotate(guard,b.lowerarm_l,axis,.16*room);
  }
  if (h.info.id==='driver') rotate(guard,b.clavicle_r,axis,.17*contact);
  rotate(guard,b.upperarm_r,across,-.36*target);
  if (h.info.id==='driver') rotate(guard,b.upperarm_r,front,-.10*weight);
  // The earlier corpse solve may already have tilted the head back.
  neck.setFromMatrixPosition(b.Head.matrixWorld).sub(p.setFromMatrixPosition(b.neck_01.matrixWorld));
  const bend = Math.atan2(neck.dot(front),neck.dot(axis));
  const limit = alert ? .155 : -.37;
  if (bend < limit) rotate(guard,b.neck_01,axis.setFromMatrixColumn(mesh.matrixWorld,0).normalize(),
    Math.min(limit-bend,.92)*weight);
  model._pressedPack = compression*contact;
  press(mesh,model._pressedPack);
  press(h.portrait?.kit[0],model._pressedPack);
}

// The ragdoll models the man without his load. Route a trailing elbow
// round the end of the blanket or ahead of the body if he's on his side.
const limb = new Vector3(), offset = new Vector3(), outer = new Vector3(), along = new Vector3();
function elbows(model,pack) {
  const b = model.real.inner.bones;
  let moved = false;
  axis.setFromMatrixColumn(pack.matrixWorld,1).normalize();
  front.setFromMatrixColumn(pack.matrixWorld,2).normalize();
  for (const sign of [1,-1]) {
    const shoulder = sign===1 ? b.upperarm_l : b.upperarm_r;
    const elbow = sign===1 ? b.lowerarm_l : b.lowerarm_r;
    offset.setFromMatrixPosition(elbow.matrixWorld).sub(p.setFromMatrixPosition(pack.matrixWorld));
    outer.setFromMatrixColumn(pack.matrixWorld,0).normalize().multiplyScalar(sign);
    const z = offset.dot(front), y = offset.dot(axis);
    const risk = smoothstep(.125-z,0,.115)*smoothstep(.50-Math.abs(y),0,.14);
    if (risk <= 0) continue;
    if (sign < 0) {
      rotate(model._guard,b.clavicle_r,axis,.21*risk);
      offset.setFromMatrixPosition(elbow.matrixWorld).sub(p.setFromMatrixPosition(pack.matrixWorld));
      moved = true;
    }
    const side = clamp((.18-outer.dot(floor))/1.12,0,1)*smoothstep(.92-front.dot(floor),0,.38);
    const d = .257-offset.dot(outer);
    if (d <= 0 && !side) continue;
    limb.setFromMatrixPosition(elbow.matrixWorld).sub(p.setFromMatrixPosition(shoulder.matrixWorld));
    const x = clamp(limb.dot(outer)+Math.max(0,d),-.26,.26);
    along.copy(limb).projectOnPlane(outer).setLength(Math.sqrt(Math.max(0,limb.lengthSq()-x*x))).addScaledVector(outer,x);
    if (side > 0) {
      const bend = clamp(limb.dot(axis)-.038,-.20,.135);
      p.copy(axis).multiplyScalar(bend).addScaledVector(front,.175).setLength(limb.length());
      along.lerp(p,side);
    }
    const swing = limb.angleTo(along)*risk;
    across.crossVectors(limb,along).normalize();
    rotate(model._guard,shoulder,across,swing);
    rotate(model._guard,elbow,across,-(1-.36*side)*swing);
    // A folded forearm can otherwise bring the wrist back through
    // the chest when he rolls onto the lower shoulder.
    if (side) {
      const hand = sign===1 ? b.hand_l : b.hand_r;
      offset.setFromMatrixPosition(hand.matrixWorld).sub(p.setFromMatrixPosition(pack.matrixWorld));
      const inside = side*smoothstep(.25-Math.abs(offset.dot(outer)),0,.09)*smoothstep(.36-Math.abs(offset.dot(axis)),0,.16);
      const short = .37-offset.dot(front);
      if (inside && short>0) {
        limb.setFromMatrixPosition(hand.matrixWorld).sub(p.setFromMatrixPosition(elbow.matrixWorld));
        const depth = clamp(limb.dot(front)+short,-.20,.20);
        along.copy(limb).projectOnPlane(front).setLength(Math.sqrt(Math.max(0,limb.lengthSq()-depth*depth))).addScaledVector(front,depth);
        across.crossVectors(limb,along).normalize();
        rotate(model._guard,elbow,across,inside*limb.angleTo(along));
      }
    }
    moved = true;
  }
  return moved;
}

export function restPack(model,ground,lowering=0) {
  const h = model.real.inner, pack = h.uniform?.kit[0];
  if (!pack || !ground || !cut[h.info.id]) return false;
  const clip = h.animClip || h._clipName;
  if (!lowering && clip!=='die' && clip!=='dead' && clip!=='stand_up' && !model._rdLast) return false;
  // Reuse the settled result with the exact same pose and ground.
  // UnitModel invalidates this cache on a new pose, nudge or slide.
  const settled = !lowering && model.unit?.state==='dead' && !model._rdLast?.live && !model._rdFrom &&
    !model._arrival && !model._impulse && model._cgCache?.k===1 && model._cgCache.solved && model._cgCache;
  if (settled?.pack) {
    for (const {bone,q,p} of settled.pack.pose) {
      model._guard.touch(bone);
      bone.quaternion.copy(q);
      bone.position.copy(p);
    }
    model._pressedPack = settled.pack.amount;
    press(pack,model._pressedPack);
    press(h.portrait?.kit[0],model._pressedPack);
    return true;
  }
  pack.updateWorldMatrix(true,false);
  const e = pack.matrixWorld.elements, x = e[12], z = e[14];
  const height = e[13]-ground(x,z);
  const blast = model._rdLast?.mode === 'blast';
  if (height > 1.09) {
    // A boot can hit first. Only lift penetrating limbs, never pull
    // a flying body down or move the pack before it lands.
    if (!blast || height >= 1.65) return false;
    return !!restOnGround(model,ground,model._guardWriter,null,0,1)?.moved;
  }
  floor.set(ground(x-.18,z)-ground(x+.18,z),.36,ground(x,z-.18)-ground(x,z+.18)).normalize();
  const back = front.setFromMatrixColumn(pack.matrixWorld,2).normalize().dot(floor);
  const recover = clip==='stand_up';
  if (back < -.36 && !recover && !blast) return false;
  const gap = clearance(pack,ground);
  if (gap > .35 && !recover && !blast) return false;
  const contact = smoothstep(.155-gap,0,.235)*smoothstep(back,-.35,.05)*(lowering || 1);
  let weight = contact*smoothstep(back,.01,.94)*(blast ? model._cgFlight?.k??1 : 1);
  if (blast && h.info.id === 'sapper' && contact > 0) {
    // On his side, the Sapper's case has to clear the bottom edge.
    offset.setFromMatrixPosition(h.bones.pelvis.matrixWorld).sub(p.setFromMatrixPosition(pack.matrixWorld));
    const twist = offset.dot(outer.setFromMatrixColumn(pack.matrixWorld,0).normalize());
    weight *= 1-.62*smoothstep(Math.abs(twist),.062,.092);
  }
  if (contact > 0) {
    axis.setFromMatrixColumn(pack.matrixWorld,1).normalize();
    brace(model,pack,contact,weight);
  }
  const hip = h.bones.pelvis;
  hip.updateMatrixWorld(true);
  const armGap = blast
    ? Math.min(jointGap(h.bones.upperarm_l,ground),jointGap(h.bones.upperarm_r,ground))
    : Infinity;
  const stop = Math.max(.078-armGap,-.026*weight,.006-beltGap(h.parts.LOD2,ground));
  let space = clearance(pack,ground);
  // As he rocks back, a hip case can come to rest before the pack.
  // Ease the load on the blanket, preserving contact under the buckles.
  if (model._br?.plant && weight > 0 && space+stop > .0075 && model._pressedPack) {
    const travel = (space+stop-.0075)*weight*model._br.plant;
    model._pressedPack = Math.max(0,model._pressedPack - travel/.204);
    press(pack,model._pressedPack);
    press(h.portrait?.kit[0],model._pressedPack);
    space = clearance(pack,ground);
  }
  const lift = (lowering || 1)*Math.max(stop,.0075-space);
  if (lift) {
    model._guard.touch(hip);
    hip.getWorldPosition(p);
    p.y += lift;
    hip.position.copy(hip.parent.worldToLocal(p));
    hip.updateMatrixWorld(true);
  }
  const load = blast ? 1 : (lowering || 1)*(1-smoothstep(height,.74,1.09));
  const tucked = blast && elbows(model,pack);
  const fit = restOnGround(model,ground,model._guardWriter,null,weight,load);
  if (settled && contact) {
    const pose = joints.map(name => h.bones[name]).filter(Boolean)
      .map(bone => ({bone,q:bone.quaternion.clone(),p:bone.position.clone()}));
    settled.pack = {pose,amount:model._pressedPack};
  }
  return !!(lift || contact || fit?.moved || tucked);
}

// A rut under the pack or a raised patch under the barrel can lift
// the stock above the plane used by the ground solver. Roll the
// bracing shoulder forward and let the forearm take up the slack.
const braceFrame = new Matrix4();
export function clearSleeve(model,frame,weapon,swing) {
  const weight = swing*smoothstep(model._pressedPack || 0,.08,.29);
  if (!weight) return;
  const b = model.real.inner.bones, guard = model._guard;
  braceFrame.multiplyMatrices(weapon.parent.matrixWorld,frame);
  front.setFromMatrixColumn(braceFrame,2).normalize();
  axis.setFromMatrixColumn(braceFrame,1).normalize();
  p.setFromMatrixPosition(weapon.matrixWorld);
  const z = offset.setFromMatrixPosition(b.lowerarm_l.matrixWorld).sub(p).dot(front);
  const shoulder = offset.setFromMatrixPosition(b.upperarm_l.matrixWorld).sub(p).dot(front);
  const gap = Math.min(z,.45*z+.55*shoulder);
  const roll = weight*.28*(1-smoothstep(shoulder,.108,.16));
  const turn = weight*clamp((.118-gap)/.36,0,.46);
  if (!turn && !roll) return;
  rotate(guard,b.clavicle_l,axis,-.48*turn-roll);
  rotate(guard,b.upperarm_l,axis,-.52*turn+roll);
  rotate(guard,b.lowerarm_l,axis,1.54*turn);
}
