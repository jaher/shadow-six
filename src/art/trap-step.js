// The trap and its victim react on the original tick. The leading
// foot still has part of a stride left before it can bear on the pan.
// Keep the adjustment local to the rendered skeleton.
import {MathUtils, Matrix4, Quaternion, Vector3} from 'three';
import {wpos, wquat, rotWorld} from './characters/commandos_a/ca_ik.js';
import {restBoots,prepareRest} from './trap-rest.js';
import {STROKE, TAKEUP, closingJaw} from './trap-stroke.js';
import {trapTilt} from './trap-seat.js';
import {deviceGroundY} from './device-ground.js';

const {smoothstep:S,clamp}=MathUtils;
const U=new Vector3(0,1,0), normal=new Vector3();

function reach(b,side) {
  const p=wpos(b['calf_'+side]);
  return p.distanceTo(wpos(b['thigh_'+side]))+p.distanceTo(wpos(b['foot_'+side]));
}
// A walker may land on the near rim, spring or chain just before the
// trigger. Sample the support under the length of the sole. Only units
// within a stride of a deployed trap need a skeleton query.
function rise(trap,foot,ball,scale,base,angle,sweep=0,low=Infinity) {
  const dx=ball.x-foot.x,dz=ball.z-foot.z;
  const f=.065*scale/Math.max(Math.hypot(dx,dz),.036);
  const cs=-Math.sin(trap.trapHeading),sn=Math.cos(trap.trapHeading);
  // The envelope includes the lip, the curved tooth tips and the toe
  // ahead of the last ball bone. A loaded jaw rises into that arc.
  const crown=.078+.158*S(angle,0,.56);
  normal.copy(U);
  if (trap.object3d) normal.applyQuaternion(trap.object3d.quaternion);
  else if (trap.tilt) normal.applyQuaternion(trap.tilt);
  let support=0;
  for(let i=0;i<=5;i++) {
    const t=(1+2*f)*i/5-f;
    const x=foot.x+t*dx-trap.x,z=foot.z+t*dz-trap.z;
    const u=x*cs-z*sn,v=x*sn+z*cs;
    const r=Math.hypot(u,v);
    const rim=.078*(1-S(r,.227,.353));
    const teeth=crown*(1-S(Math.abs(v),.072+.043*sweep,.225+.067*sweep))*(1-S(Math.abs(u),.12,.37));
    const spring=.052*(1-S(Math.abs(v),.051,.146))*(1-S(Math.abs(u),.51,.59));
    const k=clamp((.01-v)*-3.252-(.48+u)*1.56,0,1);
    const chain=Math.hypot(u+.48+k*.12,v-.01-k*.25);
    const links=.046*(1-S(chain,.073,.16));
    // The loose toggle lies across the last link, with its two
    // turned collars about 35 mm high, even after the snap.
    const pin=.055*(1-S(Math.hypot(u+.62,v-.304),.094,.178));
    const top=Math.max(teeth,links,pin,spring,rim);
    // Follow the heel-to-ball line, then the toe rolls flat.
    const sole=clamp(t,0,1);
    const height=foot.y+sole*(ball.y-foot.y)-scale*(.09-.068*sole);
    if(top) {
      const bed=base-(x*normal.x+z*normal.z)/normal.y;
      support=Math.max(support,top+bed-Math.min(height,low));
    }
  }
  return clamp(support,0,.25);
}

const loads=new WeakMap();
export function stepOverTrap(m,u){
  const w=u.world, b=m.real.inner?.bones;
  if (!b?.ball_l||!b.ball_r || !w?.interactables||u.stance!=='stand'||u.vehicle||!u.alive) return false;
  let cache=loads.get(w);
  if(!cache)loads.set(w,cache={list:[]});
  if(cache.time!==w.time||cache.size!==w.interactables.length){
    cache.time=w.time;cache.size=w.interactables.length;
    cache.list.length=0;
    for(const item of w.interactables)if(item.interactKind==='trap' && !item.removed)cache.list.push(item);
  }
  // Several devices can be within one stride. Sample each foot once
  // and take the highest support, regardless of deployment order.
  let left,right,leftBall,rightBall,dl=0,dr=0;
  for (let i=0;i<cache.list.length;i++) {
    const e=cache.list[i];
    if (e.removed || !e.alive || (u.x-e.x)**2+(u.z-e.z)**2>1.53**2) continue;
    const ground=deviceGroundY.call(w,e.x,e.z);
    if (!left) {
      left=wpos(b.foot_l); leftBall=wpos(b.ball_l);
      right=wpos(b.foot_r); rightBall=wpos(b.ball_r);
    }
    // A trap on an overhead deck cannot bear a foot underneath it.
    const jaw=e.object3d?.userData.sprung ?? e.jaw ?? 0;
    if (left.y>ground-.20)
      dl=Math.max(dl,rise(e,left,leftBall,left.distanceTo(leftBall)/.145,ground,jaw));
    if (right.y>ground-.20)
      dr=Math.max(dr,rise(e,right,rightBall,right.distanceTo(rightBall)/.145,ground,jaw));
  }
  if (dl) poseLeg(m,b,'l',left.setY(left.y+dl),wpos(b.calf_l),0);
  if (dr) poseLeg(m,b,'r',right.setY(right.y+dr),wpos(b.calf_r),0);
  return dl>0 || dr>0;
}

// Gather both sets of boot vertices at the trigger, once per skin.
// Reuse the list to check the instep when the forward foot arrives.
const soles=new WeakMap();
function samples(mesh,side) {
  const geo=mesh.geometry;
  let pair=soles.get(geo);
  if (!pair) {
    pair={l:[],r:[]};
    const owners=mesh.skeleton.bones.map(b=>/^(?:foot|ball|ball_leaf)_([lr])$/.exec(b.name)?.[1]);
    const index=geo.attributes.skinIndex;
    for (let i=0;i<index.count;i++) {
      const key=owners[index.getX(i)];
      if (key) pair[key].push(i);
    }
    soles.set(geo,pair);
  }
  return pair[side];
}

// A running rear heel can still be in flight. Bring its lowest
// point onto the ground under the hip rather than freezing it in air.
function support(m,world,side,from) {
  const mesh=m.real.inner.parts?.LOD0;
  const p=from.clone();
  if (!mesh?.isSkinnedMesh) return p;
  const lowest=new Vector3(0,Infinity,0);
  for (const i of samples(mesh,side)) {
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    if (p.y<lowest.y) lowest.copy(p);
  }
  if (!Number.isFinite(lowest.y)) return p.copy(from);
  const floor=deviceGroundY.call(world,lowest.x,lowest.z);
  const shift=Math.max(0,lowest.y-floor);
  const hip=wpos(m.real.inner.bones['thigh_'+side]);
  p.lerpVectors(from,hip,.62*S(shift,.01,.28));
  const y=deviceGroundY.call(world,lowest.x+p.x-from.x,lowest.z+p.z-from.z);
  p.y=from.y+clamp(y+.003-lowest.y,-.4,.09);
  return p;
}

// Inspect the first loaded pose, once. Catch any small amount of
// daylight under the actual instep, sparing the latch beside the pan.
function loadedGap(m,side,centre,jaw,flat) {
  const mesh=m.real.inner.parts?.LOD0;
  if (!mesh?.isSkinnedMesh) return 0;
  const local=new Vector3();
  let low=Infinity;
  for (const i of samples(mesh,side)) {
    mesh.getVertexPosition(i,local).applyMatrix4(mesh.matrixWorld).sub(centre).applyQuaternion(flat);
    if (local.x**2 + local.z**2 < .075**2) low=Math.min(low,local.y-.036+.012*jaw);
  }
  return Number.isFinite(low) ? clamp(low-.0031,-.002,.006) : 0;
}


export function catchBoot({trap,victim}) {
  const m=victim?.model,b=m?.real?.inner?.bones;
  if(!b?.ball_l||!b.ball_r||m.dog||victim.vehicle||victim.stance!=='stand')return;
  const centre=new Vector3(trap.x,deviceGroundY.call(victim.world,trap.x,trap.z),trap.z);
  const dist=k=>{
    const p=wpos(b['ball_'+k]);
    return Math.hypot(p.x-centre.x,p.z-centre.z);
  };
  const side=dist('l')<=dist('r')?'l':'r', other=side==='l'?'r':'l';
  const dir=new Vector3(Math.cos(victim.heading),0,Math.sin(victim.heading));
  const across=new Vector3().crossVectors(U,dir);
  const a=wpos(b['foot_'+side]);
  const align=wpos(b['ball_'+side]).sub(a).normalize();
  const sole=dir.clone().multiplyScalar(.862).addScaledVector(U,-.507);
  const fromQ=wquat(b['foot_'+side]).normalize();
  const q=new Quaternion().setFromUnitVectors(align,sole.normalize()).multiply(fromQ).normalize();
  // Keep the boot upright across the tread. Drop the heel before the
  // ball instead of copying the roll of a turning stride.
  const transverse=new Vector3(1,0,0).applyQuaternion(q);
  const level=across.clone().multiplyScalar(transverse.dot(across)<0?-1:1);
  const lateral=new Quaternion().setFromUnitVectors(transverse,level);
  q.premultiply(lateral).normalize();
  const scale=wpos(b['ball_'+side]).distanceTo(a)/.145;
  const tilt=trapTilt(victim.world,centre,new Quaternion());
  q.premultiply(tilt);
  const goal=dir.clone().multiplyScalar(-.069*Math.min(1,scale));
  goal.y=.0385+.09*scale;
  goal.applyQuaternion(tilt).add(centre);
  // A glancing approach can leave the leading foot half a metre
  // short. Allow the longer stride to finish before the first bite.
  const land=clamp(a.distanceTo(goal)*.278,.102,.148);
  // A running heel can already be well above the jaw. Keep its
  // existing pitch into contact and shorten that extra lift.
  const arc=.066*(1-.42*S(a.y-goal.y,.10,.246));
  const hold=wpos(b['foot_'+other]), rearQ=wquat(b['foot_'+other]).normalize();
  const brace=support(m,victim.world,other,hold);
  const back=wpos(b['ball_'+other]).sub(hold);
  const backFoot=brace.y-deviceGroundY.call(victim.world,brace.x,brace.z);
  // An oblique stride can aim straight at the outside link. Land
  // slightly wider on open ground, within the same short step.
  const free=brace.clone().sub(centre).setY(0).normalize();
  const probe=new Vector3(), ball=new Vector3(), start=brace.clone();
  const floor=deviceGroundY.call(victim.world,start.x,start.z);
  const lower=Math.max(scale*.09,backFoot);
  for (let j=0;j<=6;j++) {
    probe.copy(start).addScaledVector(free,.02*j);
    const dy=deviceGroundY.call(victim.world,probe.x,probe.z)-floor;
    if (Math.abs(dy)>.035) break;
    probe.y+=dy;
    brace.copy(probe);
    if (!rise(trap,probe,ball.copy(probe).add(back),scale,centre.y,0,0,probe.y-lower)) break;
  }
  const plant=clamp(hold.distanceTo(brace)*.36,.104,.18);
  const rearRoll=b['ball_'+other].quaternion.clone(), roll=b['ball_'+side].quaternion.clone();
  // The broad face stops sooner across the long dimension of the
  // boot. Leave travel for the heel as it rolls out under load.
  const sa=Math.abs(Math.cos(trap.trapHeading+victim.heading));
  const cross=Math.abs((trap.x-victim.x)*across.x+(trap.z-victim.z)*across.z);
  const limit=Math.max(.024,.193-.135*Math.sqrt(sa)-.30*Math.max(0,scale-1)-.025*S(cross,.16,.33));
  // Wait for the pan to bear the boot. Keep the loaded leg planted
  // for at least 115 ms, even on a long stride. The last part of the
  // spring stroke begins as the heel clears the lip.
  const release=Math.max(.25,land+.115), latch=release+.074;
  // Invert the cubic so the end-stop sound follows this particular
  // boot even if a frame skips over the first third of the stroke.
  const stroke=(.33-limit-TAKEUP)/(1-limit-TAKEUP);
  const snapAge=latch+STROKE*(.5-Math.sin(Math.asin(1-2*stroke)/3));
  m._trapRest=null;
  m._caught={trap,from:a,fromQ,arc,land,flat:tilt.invert(),side,other,dir,across,centre,goal,q,hold,brace,plant,back,backFoot,rearQ,roll,rearRoll,scale,
    release,latch,snapAge,limit,reach:reach(b,side),leadUp:0,rearUp:0,heelLift:0};
}

// The characters vary in breadth separately from height. Solve under
// the pelvis in rig space, before that nonuniform scale. Otherwise the
// heel drifts as the pelvis turns, even when the goal stays fixed.
function poseLeg(m,b,side,p,pole,weight,flat) {
  const thigh=b['thigh_'+side],shin=b['calf_'+side],foot=b['foot_'+side];
  const g=m._guard;
  g.touch(thigh);g.touch(shin);g.touch(foot);
  const q=wquat(foot).normalize();
  if(flat)q.slerp(flat,weight);
  const frame=thigh.parent;
  const ray=frame.worldToLocal(p.clone()).sub(thigh.position);
  const aim=frame.worldToLocal(pole.clone()).sub(thigh.position);
  const upper=shin.position.clone().multiply(thigh.scale);
  const lower=foot.position.clone().multiply(shin.scale);
  const a=upper.length(),l=lower.length();
  const distance=clamp(ray.length(),Math.abs(a-l)+.001,a+l-.0001);
  ray.normalize();
  aim.addScaledVector(ray,-aim.dot(ray)).normalize();
  const x=(a*a-l*l+distance*distance)/(2*distance);
  const k=aim.multiplyScalar(Math.sqrt(Math.max(0,a*a-x*x))).addScaledVector(ray,x);
  const rot=new Quaternion();
  rot.setFromUnitVectors(upper.normalize().applyQuaternion(thigh.quaternion),k.clone().normalize());
  thigh.quaternion.premultiply(rot).normalize();
  const end=ray.multiplyScalar(distance).sub(k).applyQuaternion(rot.copy(thigh.quaternion).invert()).normalize();
  rot.setFromUnitVectors(lower.normalize().applyQuaternion(shin.quaternion),end);
  shin.quaternion.premultiply(rot).normalize();
  thigh.updateMatrixWorld(true);
  foot.quaternion.copy(wquat(shin).normalize().invert().multiply(q)).normalize();
  foot.updateMatrixWorld(true);
}

const DROP=.16;

// In a sideways fall either boot can swing across the upright jaw.
// Check after the turn of the calf and lead the rise of the teeth
// so the trailing heel lifts gradually on an oblique approach.
function clearRim(m,s,b,t) {
  const seat=s.trap || s.seat;
  if (!s.trap && t>s.off) {
    const weight=1-S(t,s.off,s.off+DROP);
    for (const side of [s.side,s.other]) {
      const lift=(side===s.side?s.leadUp:s.rearUp)*weight;
      if (lift>.001) {
        const ankle=wpos(b['foot_'+side]);
        ankle.y+=lift;
        poseLeg(m,b,side,ankle,wpos(b['calf_'+side]),0);
      }
    }
    return;
  }
  const sweep=S(t,.282,.42)*(1-S(t,.42,.61));
  const guard=1-S(t,.993,1.064);
  const height=Math.max(s.trap ? s.trap.object3d.userData.sprung : closingJaw(s,t),S(t,.25,.481));
  for (const side of [s.side,s.other]) {
    const f=side===s.side ? S(t,.41,.51) : S(t,.257,.30);
    if (!f) continue;
    const ankle=wpos(b['foot_'+side]), ball=wpos(b['ball_'+side]);
    let need=rise(seat,ankle,ball,s.scale,s.centre.y,height,sweep);
    if (side===s.other && t<.53) {
      const tip=b['ball_leaf_'+side];
      const low=tip ? Math.min(ankle.y-.09*s.scale,ball.y-.03*s.scale,wpos(tip).y-.025*s.scale):Infinity;
      const full=rise(seat,ankle,ball,s.scale,s.centre.y,height,sweep,low);
      need+=(full-need)*(1-S(t,.43,.53));
    }
    // The last backswing points the toe across the rim. Lead the
    // clearance by one boot width to keep the heel on a smooth arc.
    if (t>.82) {
      const approach=rise(seat,ankle,ball,s.scale,s.centre.y,height,2.5);
      need=Math.max(need,.48*approach*S(t,.82,.92));
    }
    const lift=need*f*guard;
    if(side===s.side)s.leadUp=lift;
    else s.rearUp=lift;
    if (lift>.001) {
      ankle.y+=lift;
      poseLeg(m,b,side,ankle,wpos(b['calf_'+side]),0);
    }
  }
}

export function trapStep(m,u) {
  const t=Math.max(0,(u.world?.time??u.deathTime)-u.deathTime);
  const s=m._caught||m._trapRest?.recoil;
  if (!s)return restBoots(m,u,null,t,profile);
  // A hand order already in progress can take the trap back while
  // the man is still recoiling. Keep only his own movement through
  // the return to the fall clip. Remember the plane until the boot
  // clears and the Sapper draws the chain clear of the trailing toe.
  if (s.trap?.victim===u&&(s.trap.removed||!s.trap.alive)&&t<1.064) {
    m._caught=null;
    const {x,z,trapHeading}=s.trap;
    s.seat={x,z,trapHeading,tilt:s.flat.clone().invert()};
    s.freed=t;
    s.trap=null;
    s.off=Math.max(t,s.latch+STROKE+.19);
    m._trapRest={recoil:s,death:u.deathTime};
  }
  const {trap,side,other,dir,across,centre,goal,q,hold}=s;
  const done=trap ? t>=1.064||!trap.alive||trap.removed :
    t>=Math.max(.71,s.off+DROP)||u.deathTime!==m._trapRest.death;
  if(done||!u.world||u.removed||u.alive||u.hiddenBody||u.underwater||u.swimming||m._carryOn||
     u._rd||u.carriedBy||m._rdLast?.live||u.state!=='dead'||u.bodyPose||u.vehicle) {
    if(!trap){m._trapRest=null;return true;}
    m._caught=null;
    if (!trap.removed)trap.object3d?.userData.setSprung(trap.jaw);
    return (t>=.96||!!m._trapRest)&&restBoots(m,u,trap,t,profile);
  }
  const b=m.real.inner.bones;
  if (t>=.71) {
    // A skipped render interval can jump straight from pressure
    // to the settled pose. Never leave a half-open visible jaw.
    if (!trap){clearRim(m,s,b,t);return true;}
    if (trap.object3d.userData.sprung!==trap.jaw) trap.object3d.userData.setSprung(trap.jaw);
    clearRim(m,s,b,t);
    if (t>.96) restBoots(m,u,trap,t,profile);
    else if (trap.victim===u) prepareRest(trap.object3d.userData);
    return true;
  }
  const set=S(t,0,s.land),slide=S(t,.377,.681);
  const w=set*(1-slide);
  const {release}=s;
  const bite=S(t,s.land-.013,s.land+.06);
  const lift=S(t,release,release+.127);
  const jaw=closingJaw(s,t);
  if (trap)trap.object3d.userData.setSprung(jaw);
  // Keep the loaded heel on its old support until the pan takes it.
  if (!set)return false;
  const step=wpos(b['foot_'+side]),rear=wpos(b['foot_'+other]),pivot=b.pelvis;
  const high=lift*(1-S(t,.481,.698));
  // The heel leaves first. Avoid a flat stop at the top of the step.
  // A wide boot or a deep bite needs the full toe arc. Keep the
  // smaller sole close enough for the rising jaw to follow it.
  const clearance=Math.max(S(s.scale,.99,1.07),S(s.limit,.14,.205));
  const crest=.340+.016*clearance-1.84*(t-.452)**2;
  const pitch=.139*S(t,release+.004,release+.105)*(1-S(t,.422,.566));
  // Carry on from the ankle seen in the last frame. During the
  // crossover the underlying fall clip is already retracting the leg.
  if (t<s.land) step.copy(s.from);
  step.lerp(goal,w);
  const spring=S(t,s.land-.007,s.land+.08)*(1-S(t,s.land+.08,.37));
  const settle=S(t,.012,s.land+.01)*(1-S(t,s.land+.02,.37));
  // Lift the heel free of the teeth before the weight moves back.
  step.y+=s.arc*Math.sin(Math.PI*set)*(1+.28*set) + high*(centre.y+crest-step.y) - w*.012*s.limit*bite*(1-lift);
  // If another hand is already reaching in, hold the ball of
  // the boot above the withdrawing sleeve on the way back.
  if (!trap) step.y+=.082*S(t-Math.max(s.freed,.40),0,.119)*(1-S(t,.548,.694));
  if (s.pad) step.y-=s.pad*S(t,s.sample,s.sample+.018)*(1-S(t,.243,.304));
  // Keep one foot bearing the load until the leading heel has risen.
  const roll=S(t,.289,.353), grounded=1-S(t,.266,.521)*roll;
  const planted=hold.clone().lerp(s.brace,S(t,0,s.plant));
  // On toe-off the tips can be much lower than either foot joint.
  // Check the height of the actual toe, including the outer links.
  const low=planted.y-Math.max(s.scale*.09,s.backFoot);
  if (trap||t<=s.off)s.heelLift=rise(trap||s.seat,planted,s.back.clone().add(planted),s.scale,centre.y,jaw,0,low);
  planted.y+=s.heelLift;
  rear.lerp(planted,grounded);
  // Roll the trailing boot clear of the outer spring before the
  // falling clip swings the shin forward over it.
  // The rear ankle height distinguishes a flat brace from a boot
  // already rolling over its toe, which needs the full arc.
  const liftRear=.010+.057*S(s.backFoot/s.scale,.126,.149);
  rear.y+=liftRear*roll*(1-S(t,.361,.516));
  const d=step.clone().sub(wpos(b['thigh_'+side])),reach=d.length();
  const shift=d.multiplyScalar(clamp((reach-s.reach+.024)/Math.max(.15,reach),0,.19)*S(w,0,.58));
  m._guard.touch(pivot);
  const p=wpos(pivot).add(shift);
  p.y-=.03*settle-.012*spring;
  pivot.position.copy(pivot.parent.worldToLocal(p));
  pivot.updateMatrixWorld(true);
  const knee=wpos(pivot).addScaledVector(dir,.8).addScaledVector(across,side==='l'?.17:-.17);
  const fk=wpos(b['calf_'+side]).lerp(knee,w);
  const toe=new Quaternion().setFromAxisAngle(across,pitch).multiply(q);
  if (t<s.land) toe.slerpQuaternions(s.fromQ,q,set);
  poseLeg(m,b,side,step,fk,t<s.land?1:w,toe);
  poseLeg(m,b,other,rear,wpos(b['calf_'+other]).addScaledVector(dir,.55*grounded),grounded,s.rearQ);
  for(const [key,rot,k] of [[other,s.rearRoll,grounded],[side,s.roll,w]]) {
    const ball=b['ball_'+key];
    m._guard.touch(ball);
    ball.quaternion.slerp(rot,k);
    ball.updateMatrixWorld(true);
  }
  if (t>.262) clearRim(m,s,b,t);
  if (s.pad==null && t>=s.land-.003 && t<.24) {
    // Start at zero on this very sample. A second draw of a paused
    // pose must not advance the compression.
    s.sample=t;
    s.pad=loadedGap(m,side,centre,jaw,s.flat);
  }

  // Wedge against the loaded instep, yield as the wider toe rolls
  // through and recover for the free stroke. Never rewind the pan.
  const force=S(t,s.land+.007,s.land+.073)*(1-S(t,release-.013,release+.041));
  if (trap&&t>=s.land-.038 && t<release+.055) {
    const wedge=feelBoot(m,s,force);
    if (wedge>s.limit) trap.object3d.userData.grip(jaw+force*(wedge-s.limit));
  }
  const sp=b.spine_02,hd=b.Head;
  if(sp&&hd) {
    m._guard.touch(sp);m._guard.touch(hd);
    rotWorld(sp,new Quaternion().setFromAxisAngle(across,.074*settle-.128*spring));
    rotWorld(hd,new Quaternion().setFromAxisAngle(across,.12*settle+.075*spring));
  }
  return true;
}

// Sweep the moving teeth up to the leather. Each tip describes a
// circle about the bar. Slice the loaded boot at that tooth, and test
// the resulting line segments against the circle in hinge space.
// The pan continues down while the spring yields to a rolling heel.
const hinge=new Matrix4();
const shapes=new WeakMap();
function profile(mesh,side) {
  let pair=shapes.get(mesh.geometry);
  if (!pair) shapes.set(mesh.geometry,pair={});
  if (pair[side]) return pair[side];
  const {index,attributes:{position}}=mesh.geometry;
  const ids=samples(mesh,side).slice();
  const bone=mesh.skeleton.bones.indexOf(mesh.skeleton.getBoneByName('calf_'+side));
  const indexSkin=mesh.geometry.attributes.skinIndex;
  for(let i=0;i<indexSkin.count;i++) if (indexSkin.getX(i)===bone) ids.push(i);
  const v=ids.map(()=>new Vector3());
  const indexToV=[];
  for(let i=0;i<ids.length;i++) indexToV[ids[i]]=v[i];
  const faces=[];
  for(let i=0;i<(index?.count??position.count);i+=3){
    const a=indexToV[index?index.getX(i):i];
    if (!a) continue;
    const b=indexToV[index?index.getX(i+1):i+1], c=indexToV[index?index.getX(i+2):i+2];
    if (b&&c) faces.push(a,b,c);
  }
  return pair[side]={ids,v,faces};
}
function feelBoot(m,s,force) {
  const tool=s.trap.object3d.userData, mesh=m.real.inner.parts?.LOD0;
  if (!mesh?.isSkinnedMesh || !tool.arcs) return 0;
  const {ids,v,faces}=profile(mesh,s.side);
  const axle=tool.jaws[0].parent;
  axle.updateWorldMatrix(true,false);
  hinge.copy(axle.matrixWorld).invert().multiply(mesh.matrixWorld);
  let bottom=Infinity;
  for(let i=0;i<ids.length;i++) {
    const p=mesh.getVertexPosition(ids[i],v[i]).applyMatrix4(hinge);
    if (p.x*p.x+p.z*p.z<.12*.12) bottom=Math.min(bottom,p.y);
  }
  // The top lip of the pan sits 4 mm above its centre. A rolling
  // instep can push the plate farther down against the boss.
  tool.pan.position.y=clamp(bottom+.03-.0048,.021,tool.pan.position.y);
  if (!force) return 0;
  let limit=1.1;
  const teeth=tool.arcs;
  // Rotation preserves radius. Most of the sole is inside the sweep,
  // and the calf above it. Bound the whole triangle, even across axes.
  for(let i=0;i<faces.length;i+=3) {
    let a=faces[i],b=faces[i+1],c=faces[i+2],p;
    if (a.lengthSq()<.164**2 && b.lengthSq()<.164**2 && c.lengthSq()<.164**2) continue;
    const y0=Math.max(0,Math.min(a.y,b.y,c.y));
    if (y0>.19) continue;
    const z0=Math.max(0,Math.min(a.z,b.z,c.z),-Math.max(a.z,b.z,c.z));
    if (a.x>b.x){p=a;a=b;b=p;}
    if (b.x>c.x){p=b;b=c;c=p;}
    if (a.x>b.x){p=a;a=b;b=p;}
    const x0=Math.max(0,a.x,-c.x);
    if (x0*x0+y0*y0+z0*z0>.19**2) continue;
    let lo=0,hi=teeth.length;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (teeth[mid].x<a.x) lo=mid+1;
      else hi=mid;
    }
    for (let k=lo;k<teeth.length;k++) {
      const tip=teeth[k],x=tip.x;
      if (x>=c.x) break;
      const u=(x-a.x)/(c.x-a.x);
      const y=a.y+(c.y-a.y)*u, z=a.z+(c.z-a.z)*u;
      const other=x<b.x ? a:c, r=(x-other.x)/(b.x-other.x);
      const dy=other.y+(b.y-other.y)*r-y, dz=other.z+(b.z-other.z)*r-z;
      const len=dy*dy+dz*dz, dot=y*dy+z*dz;
      const disc=dot*dot-len*(y*y+z*z-tip.r2);
      if (disc<0 || len<1e-14) continue;
      const root=Math.sqrt(disc);
      for (let sign=-1;sign<=1;sign+=2) {
        const q=(sign*root-dot)/len;
        if (q<0||q>1) continue;
        const theta=Math.atan2(y+q*dy,(z+q*dz)*tip.side)-tip.start;
        if (theta>=0 && theta<limit) limit=theta;
      }
    }
  }
  // Invert the steel's closing curve with 1.3 degrees of slack
  // for the thickness of the forged edges. Leave room for the free stroke.
  return Math.min(.247,1-Math.cbrt(1-(limit-.023)/(Math.PI*.485)));
}
