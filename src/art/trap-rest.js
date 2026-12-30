// Once the caught foot is free either leg can come to rest across a
// spring. The fall clip hands over to corpse grounding here. Keep
// both intact and lie the leg on the visible steel after those poses.
import {MathUtils,Matrix4,Vector3,Quaternion} from 'three';

// One reusable top view of the closed iron, in trap_body coordinates.
// The long weighted chain can settle differently at different sites.
// The 2 mm samples cover the ends of its links and the thin leaf eyes.
const pitch=.002, nx=624,nz=240, x0=-.720, z0=-.106;
let heights, first;
const toParent=new Matrix4(), hinge=new Matrix4(), before=new Matrix4(), deltaPose=new Matrix4(), hip=new Quaternion();
const tailQ=new Quaternion(),linksQ=new Quaternion(),pegQ=new Quaternion();
const toBody=new Matrix4(), local=new Matrix4();
const a=new Vector3(),b=new Vector3(),c=new Vector3();
const origin=new Vector3(), reach=new Vector3(), turn=new Quaternion();

function triangle(p,q,r,iron) {
  const left=Math.max(0,Math.ceil((Math.min(p.x,q.x,r.x)-x0)/pitch));
  const right=Math.min(nx-1,Math.floor((Math.max(p.x,q.x,r.x)-x0)/pitch));
  if(left>right)return -Infinity;
  const low=Math.max(0,Math.ceil((Math.min(p.z,q.z,r.z)-z0)/pitch));
  const high=Math.min(nz-1,Math.floor((Math.max(p.z,q.z,r.z)-z0)/pitch));
  if(low>high)return -Infinity;
  const ux=q.x-p.x,uz=q.z-p.z,vx=r.x-p.x,vz=r.z-p.z;
  const det=ux*vz-uz*vx;
  if (Math.abs(det)<1e-12)return -Infinity;
  let angle=-Infinity;
  for(let j=low;j<=high;j++) {
    const z=z0+pitch*j,dz=z-p.z;
    for(let i=left;i<=right;i++) {
      const x=x0+pitch*i, dx=x-p.x;
      const u=(dx*vz-dz*vx)/det, v=(dz*ux-dx*uz)/det;
      if(u<0||v<0||u+v>1)continue;
      const y=p.y+u*(q.y-p.y)+v*(r.y-p.y);
      const k=j*nx+i;
      if (iron) heights[k]=Math.max(heights[k],Math.ceil(y*1000));
      else if (heights[k]>0) {
        // Pitch about the hip, leaving the ankle roll and the knee
        // bend from the current clip or grounded ragdoll intact.
        const arm=(x-origin.x)*reach.x+(z-origin.z)*reach.z;
        angle=Math.max(angle,(heights[k]*.001+.0028-y)/Math.max(.38,arm));
      }
    }
  }
  return angle;
}

function surface(part,budget=Infinity) {
  const {tail,links,peg,frame}=part;
  if(!heights||!tailQ.equals(tail.quaternion)||!linksQ.equals(links.quaternion)||!pegQ.equals(peg.quaternion)) {
    tailQ.copy(tail.quaternion);
    linksQ.copy(links.quaternion);
    pegQ.copy(peg.quaternion);
    (heights ||= new Uint8Array(nx*nz)).fill(0);
    first=0;
  }
  if (first<0)return;
  frame.updateWorldMatrix(true,true);
  toBody.copy(frame.matrixWorld).invert();
  let slot=0;
  frame.traverseVisible(o=>{
    if(!o.isMesh||slot++<first||slot>first+budget)return;
    local.multiplyMatrices(toBody,o.matrixWorld);
    const {attributes:{position},index}=o.geometry;
    for(let i=0;i<position.count;i++){
      a.fromBufferAttribute(position,i).applyMatrix4(local);
      const k=Math.round((a.z-z0)/pitch)*nx+Math.round((a.x-x0)/pitch);
      heights[k]=Math.max(heights[k],Math.ceil(a.y*1000));
    }
    const vertex=(v,i)=>v.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(local);
    for(let i=0;i<(index?.count??position.count);i+=3)triangle(vertex(a,i),vertex(b,i+1),vertex(c,i+2),true);
  });
  first=slot>first+budget?first+budget:-1;
}

// Start once the jaws are up, in small batches while the legs are
// already in flight. A skipped paint can finish the profile at once.
export function prepareRest(part) {
  if (part?.sprung===1 && part.tail)surface(part,2);
}

function angleFor(mesh,profile,thigh,foot,part,bend) {
  origin.setFromMatrixPosition(thigh.matrixWorld).applyMatrix4(toBody);
  reach.setFromMatrixPosition(foot.matrixWorld).applyMatrix4(toBody).sub(origin);
  reach.y=0;
  if (reach.lengthSq()<.16)return 0;
  reach.normalize();
  surface(part);
  local.multiplyMatrices(toBody,mesh.matrixWorld);
  const {ids,v,faces}=profile;
  for(let i=0;i<ids.length;i++)mesh.getVertexPosition(ids[i],v[i]).applyMatrix4(local);
  // Measure the effect of the first swing in the hip frame. Some
  // characters are proportioned by nonuniform scale at the root.
  local.multiplyMatrices(toBody,thigh.parent.matrixWorld);
  toParent.copy(local).invert();
  bend.set(-reach.z,0,reach.x).transformDirection(toParent);
  before.multiplyMatrices(toBody,thigh.matrixWorld).invert();
  let lift=0;
  for (let step=0;step<3;step++){
    let angle=-Infinity;
    for(let i=0;i<faces.length;i+=3) {
      const p=faces[i],q=faces[i+1],r=faces[i+2];
      if (p.y>.24&&q.y>.24&&r.y>.24)continue;
      angle=Math.max(angle,triangle(p,q,r,false));
    }
    // Round the last centimetre of compression into the hard stop.
    const pad=.013;
    const delta=step ? angle : (angle<-pad ? 0 : angle<pad ? (angle+pad)**2/(4*pad) : angle);
    if (!(delta>.0003))break;
    lift+=delta;
    if (lift>.29)return .29;
    // Corpse grounding can leave a slightly nonunit local joint.
    // Recompose the actual pose without rescaling that existing
    // quaternion. Normalising here moves the ankle across the eye.
    hip.copy(thigh.quaternion).premultiply(turn.setFromAxisAngle(bend,lift));
    hinge.compose(thigh.position,hip,thigh.scale).premultiply(local);
    deltaPose.multiplyMatrices(hinge,before);
    before.copy(hinge).invert();
    for(const p of v)p.applyMatrix4(deltaPose);
  }
  return lift;
}

function leg() {
  return {ankle:new Matrix4(),shin:new Matrix4(),axis:new Vector3(),lift:0,held:0,last:0};
}

export function restBoots(m,u,trap,age,profile) {
  const h=m.real.inner,mesh=h?.parts?.LOD0,rec=u._rd||u.bodyPose;
  let s=m._trapRest;
  if(!mesh?.isSkinnedMesh||!u.world||u.removed||u.alive||u.state!=='dead'||u.hiddenBody||
    m._carryOn||m._blend||u.carriedBy||u.vehicle||u.swimming||u.underwater||
    rec?.mode==='blast'||rec?.d||rec?.drape||m._lyingGround?.()===null||
    (s&&s.death!==u.deathTime)) {
    m._trapRest=null;
    return !!s;
  }
  if (!trap&&s)trap=u.world.byId?.(s.id);
  const part=trap?.object3d?.userData;
  const support=s?.off==null&&trap?.alive&&!trap.removed&&trap.victim===u&&trap.sprung&&
    part?.sprung===1&&part.tail&&trap.id!=null;
  if (!s) {
    if (!support)return false;
    s=m._trapRest={id:trap.id,death:u.deathTime,l:leg(),r:leg()};
  }
  if (support) {
    part.frame.updateWorldMatrix(true,false);
    toBody.copy(part.frame.matrixWorld).invert();
  } else {
    s.off??=age;
    if(age-s.off>=.16) {
      m._trapRest=null;
      return true;
    }
  }
  let moved=false;
  for(const side of ['l','r']) {
    const z=s[side], bones=h.bones;
    const thigh=bones['thigh_'+side],shin=bones['calf_'+side],foot=bones['foot_'+side];
    if (support) {
      thigh.updateWorldMatrix(true,true);
      local.multiplyMatrices(toBody,foot.matrixWorld);
      const same=z.ankle.equals(local);
      z.ankle.copy(local);
      local.multiplyMatrices(toBody,shin.matrixWorld);
      if (!same||!z.shin.equals(local)) {
        z.shin.copy(local);
        z.lift=angleFor(mesh,profile(mesh,side),thigh,foot,part,z.axis);
      }
    }
    if (support) z.held=z.lift*MathUtils.smoothstep(age,.96,1.06);
    const lift=support?z.held:z.held*(1-MathUtils.smoothstep(age-s.off,0,.16));
    if (lift) {
      m._guard.touch(thigh);
      thigh.quaternion.premultiply(turn.setFromAxisAngle(z.axis,lift));
    }
    moved ||= !!(lift||z.last);
    z.last=lift;
  }
  return moved;
}
