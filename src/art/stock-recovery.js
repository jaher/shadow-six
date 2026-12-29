// A dropped gun returns on the standing clip while the actor is still
// lying on his back. Carry the stock beside the roll until the shoulder
// rises, then draw it back onto its two leather pads.
import { MathUtils, Matrix4, Vector3, BufferGeometry, BufferAttribute, Mesh, MeshStandardMaterial, DoubleSide, DynamicDrawUsage, Quaternion } from 'three';
import { packFrame } from './characters/pack-fit.js';
const { smoothstep, lerp } = MathUtils;
const v = new Vector3(), n = new Vector3(), at = new Vector3();
const hand = new Matrix4(), world = new Matrix4(), turn = new Matrix4();

export function restoreStock(model) {
  const c = model._kitCarry;
  if (!c?.active) return;
  c.weapon.position.copy(c.at);
  c.weapon.quaternion.copy(c.q);
  c.weapon.updateMatrixWorld(true);
  if (c.strap) c.strap.visible = false;
  c.active = false;
}

function low(weapon,n,ground) {
  const e = world.elements, pos = weapon.geometry.attributes.position;
  const a = n.x*e[0] + n.y*e[1] + n.z*e[2];
  const b = n.x*e[4] + n.y*e[5] + n.z*e[6];
  const c = n.x*e[8] + n.y*e[9] + n.z*e[10];
  let best = Infinity, index = 0;
  for (let i=0; i<pos.count; i++) {
    const gap = a*pos.getX(i)+b*pos.getY(i)+c*pos.getZ(i);
    if (gap < best) { best = gap; index = i; }
  }
  v.fromBufferAttribute(pos,index).applyMatrix4(world);
  return v.y-ground(v.x,v.z);
}

export function recoverStock(model,ground) {
  const h = model.real.inner, id = h.info.id, weapon = h.weapon;
  const smg = id === 'driver' && h.weaponName === 'thompson';
  if (!ground || !weapon?.visible || !weapon.isMesh || weapon.parent !== h.bones.spine_03 ||
      (!smg && !(id === 'sniper' && h.weaponName === 'no4_sniper'))) return false;
  let c = model._kitCarry;
  if (!c || c.weapon !== weapon) {
    if (c) disposeStock(model);
    c = model._kitCarry = {weapon, frame:packFrame(h,id), at:new Vector3(), q:new Quaternion()};
  }
  const back = weapon.parent;
  back.updateWorldMatrix(true,false);
  world.multiplyMatrices(back.matrixWorld,c.frame);
  at.setFromMatrixPosition(world);
  const height = at.y-ground(at.x,at.z);
  if (height >= .55) return false;
  const {x,z} = at;
  n.set(ground(x-.18,z)-ground(x+.18,z),.36,ground(x,z-.18)-ground(x,z+.18)).normalize();
  const up = v.setFromMatrixColumn(world,1).normalize().dot(n);
  const front = v.setFromMatrixColumn(world,2).normalize().dot(n);
  const swing = 1-smoothstep(height,.32,.55);
  const rise = smoothstep(up,.02,.75), release = smoothstep(height,.27,.38);
  c.active = true;
  c.at.copy(weapon.position);
  c.q.copy(weapon.quaternion);
  weapon.updateMatrix();
  hand.copy(c.frame).invert().multiply(weapon.matrix);
  at.setFromMatrixPosition(hand);
  // The drum and the long cheekpiece need different paths around the
  // side pocket. Keep the barrel almost level as he starts to sit.
  const side = smg ? .271 : .264-.059*rise;
  const depth = -.158+(smg ? 0 : .027*smoothstep(up,.027,.129))-(smg ? .078 : .125)*rise-.152*release;
  const bank = smg ? 0 : smoothstep(model._pressedPack,.245,.413)*smoothstep(up,.14,.44)*(1-smoothstep(up,.56,.79));
  const tip = smg ? .315 : .315-.125*smoothstep(height,.245,.274);
  at.x = lerp(at.x,side,swing)-.025*bank;
  at.y += swing*(.084+rise*(smg ? .26 : .345)+.06*bank);
  at.z = lerp(at.z,depth,swing)-.072*Math.sqrt(swing)*(1-swing);
  if (bank) hand.premultiply(turn.makeRotationZ(-.15*bank));
  hand.premultiply(turn.makeRotationX(-(1-release)*Math.min(tip,Math.atan2(up,front)))).setPosition(at);
  world.multiply(hand);
  const lift = .008-low(weapon,n,ground);
  if (lift > 0) world.elements[13] += lift;
  hand.copy(back.matrixWorld).invert().multiply(world).decompose(weapon.position,weapon.quaternion,v);
  weapon.updateMatrixWorld(true);
  connect(c,model._pressedPack,ground);
  return true;
}

const line = Array.from({length:5},()=>new Vector3());
const delta = new Vector3(), edge = new Vector3(), thick = new Vector3();
const profile = [[-1,-1],[1,-1],[1,1],[-1,1]];

// Two short stays tether the swivel and the wrist of the stock to
// the existing quick-release pads while the gun is off its hooks.
function webbing(back,frame) {
  const g = new BufferGeometry(), faces = [];
  const pos = new BufferAttribute(new Float32Array(40*3),3).setUsage(DynamicDrawUsage);
  for (let i=0; i<40; i++) {
    const j = i%4===3 ? i-3 : i+1;
    if (i%20 >= 4) faces.push(i-4,j-4,i,j-4,j,i);
  }
  g.setAttribute('position',pos);
  g.setIndex(faces);
  const strap = new Mesh(g,new MeshStandardMaterial({color:0x765035,roughness:.82,side:DoubleSide}));
  strap.name = 'Stock stays';
  strap.userData.noXray = true;
  strap.receiveShadow = true;
  strap.frustumCulled = false;
  frame.decompose(strap.position,strap.quaternion,strap.scale);
  back.add(strap);
  return strap;
}

function connect(c,fold,ground) {
  const strap = c.strap ||= webbing(c.weapon.parent,c.frame);
  strap.visible = true;
  const pos = strap.geometry.attributes.position;
  hand.copy(c.frame).invert().multiply(c.weapon.matrix);
  const rear = -.277+.221*fold;
  world.multiplyMatrices(c.weapon.parent.matrixWorld,c.frame);
  const e = world.elements;
  n.set(e[1],e[5],e[9]).normalize();
  let i = 0;
  for (const upper of [true,false]) {
    const y = upper ? .192 : -.002;
    line[0].set(-.096,y,-.25+.186*fold);
    line[1].set(-.096,y,rear);
    line[4].set(0,upper ? .021 : -.017,upper ? .057 : -.076).applyMatrix4(hand);
    line[2].lerpVectors(line[1],line[4],.48);
    line[3].lerpVectors(line[1],line[4],.78);
    line[2].z = Math.min(rear,line[2].z);
    line[3].z = Math.min(rear,line[3].z);
    for (let j=0; j<5; j++) {
      delta.subVectors(line[Math.min(j+1,4)],line[Math.max(j-1,0)]).normalize();
      edge.set(0,1,0).projectOnPlane(delta).normalize();
      thick.crossVectors(delta,edge);
      let gap = Infinity;
      for (const [u,w] of profile) {
        v.copy(line[j]).addScaledVector(edge,.011*u).addScaledVector(thick,.002*w);
        pos.setXYZ(i++,v.x,v.y,v.z);
        v.applyMatrix4(world);
        gap = Math.min(gap,v.y-ground(v.x,v.z));
      }
      if (j && gap < .002) for (let k=i-4; k<i; k++) {
        v.fromBufferAttribute(pos,k).addScaledVector(n,.002-gap);
        pos.setXYZ(k,v.x,v.y,v.z);
      }
    }
  }
  pos.needsUpdate = true;
  strap.geometry.computeVertexNormals();
  strap.updateMatrixWorld(true);
}

export function disposeStock(model) {
  const strap = model._kitCarry?.strap;
  if (strap) {
    strap.removeFromParent();
    strap.geometry.dispose();
    strap.material.dispose();
  }
  model._kitCarry = undefined;
}
