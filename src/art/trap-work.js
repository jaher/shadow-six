// A Sapper can work flat on his belly. Keep the character's supported
// pose, lay the trap across both hands and turn its near eye into place.
// Only the timed task owns the live trap and its final transform.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { trapTilt } from './trap-seat.js';
import { deviceGroundY } from './device-ground.js';
import { makeBearTrap, hangTrap } from './bear-trap.js';
import { clipPose, mixPose } from './pose-blend.js';
import { handQuat, rotWorld, setWorldQuat, twoBoneIKPole, wpos } from './characters/commandos_a/ca_ik.js';
import { carriedJaw, drawStart, heldReach, heldStroke, liftAge } from './trap-stroke.js';
import { trapPose, trapTransfer } from './trap-transfer.js';

const {smoothstep:ease,clamp,lerp}=MathUtils;
const foreTurn=new Quaternion(), local=new Quaternion(), identity=new Quaternion();
const axis=new Vector3(), ray=new Vector3(), joint=new Vector3();
const spine=['spine_01','spine_02','spine_03','neck_01','Head'];
const lowBend=[-.68,-.24,-.08,.56,.42], standBend=[.55,.38,.19,-.23,-.22];
const up=new Vector3(0,1,0), down=new Vector3(0,-1,0);
const keep=new Quaternion(), inv=new Quaternion();
const shoulder=new Vector3(), target=new Vector3(), pole=new Vector3(), wrist=new Vector3();
const forward=new Vector3(), side=new Vector3(), across=new Vector3(), spot=new Vector3();
const normal=new Vector3(), bed=new Vector3();
// Individual MCP spread and stagger as the pads run over the edge.
const fan=[-.062,-.015,.048,.138];
const delay=[.12,.045,0,.075,0];
const fingers=['index','middle','ring','pinky','thumb'];
const finger=new Vector3(), centre=new Vector3();

function model(m) {
  const prop=m._trapProp ||= makeBearTrap({compact:true});
  const h=m.real.inner;
  if (prop.parent!==h.object) h.object.add(prop);
  return prop;
}

// The world heap receives the print as the prop changes owner. It
// remains attached to the ground, never to the moving carry copy.
function releaseSoil(g) {
  if (!g?.pressed) return;
  g.pressed.scale.y=1;
  g.pressed=null;
}

export function endTrap(m) {
  releaseSoil(m._trapWork);
  const prop=m._trapProp;
  if (!prop) return;
  prop.removeFromParent();
  prop.userData.cover.userData.mat.dispose();
  m._trapProp=null;
  m._trapWork=null;
}

// Test the extra space the heels would sweep while drawing back.
// Check the heel path separately from the clearance of the unit centre.
function heelRoom(u,low,back) {
  if (!back) return 0;
  const {grid,interactables}=u.world;
  if (!grid?.blockAt) return back;
  const depth=low?1.06:.65;
  const stop=depth+back;
  let limit=stop;
  for (let a=depth; a<=stop+.04; a+=.04) {
    for (let k=-1;k<=1;k++) {
      const x=u.x-forward.x*a+side.x*.22*k, z=u.z-forward.z*a+side.z*.22*k;
      if(grid.blockAt(x,z) || grid.solidAt?.(x,z) || Math.abs(grid.elevAt(x,z)-u.y)>.3)
        limit=Math.min(limit,a-.04);
    }
    if(limit<stop)break;
  }
  // Thin wire leaves can lie between cell centres.
  for (const e of interactables) {
    const gate=e.params?.structure;
    if (e.interactKind!=='door' || gate?.type!=='gate' || e.open || e.removed || e.destroyed) continue;
    const dx=u.x-e.x, dz=u.z-e.z, angle=gate.rot||0, x=Math.cos(angle), z=Math.sin(angle);
    const den=forward.z*x-forward.x*z;
    if(Math.abs(den)<.1)continue;
    const d=(dz*x-dx*z)/den;
    if(d<0 || d>limit+.4)continue;
    if(Math.abs((dx-forward.x*d)*x+(dz-forward.z*d)*z)<gate.w*.5+.33)
      limit=Math.min(limit,d-.1);
  }
  return Math.max(0,limit-depth);
}

// The normal crawl envelope can ride on a prop just outside the
// prone silhouette. Only replace that clearance if the complete
// working patch agrees on one continuous, unobstructed floor.
function bedPlane(u,p) {
  const w=u.world;
  const h=deviceGroundY.call(w,p.x,p.z);
  if (p.y-h<.026) return null;
  spot.copy(p).setY(h);
  const tilt=trapTilt(w,spot,new Quaternion());
  normal.copy(up).applyQuaternion(tilt);
  for (let i=-4;i<=3;i++) for (let j=-1;j<=1;j++) {
    spot.copy(p).addScaledVector(forward,.27*i).addScaledVector(side,.32*j);
    const {x,z}=spot;
    const y=h-((x-p.x)*normal.x+(z-p.z)*normal.z)/normal.y;
    if (w.grid?.solidAt?.(x,z) || w.grid?.blockAt?.(x,z) ||
        Math.abs(deviceGroundY.call(w,x,z)-y)>.018) return null;
  }
  return tilt;
}

function lagAngle(m,heading) {
  const turn=(m._pg?.visYaw??heading)-heading;
  return Math.atan2(Math.sin(turn),Math.cos(turn));
}

function start(m,rec) {
  const u=m.unit;
  const pose=trapPose({position:new Vector3(),quaternion:new Quaternion()},u,rec.entity);
  if(!pose) return null;
  const base=wpos(m.root);
  const distance=forward.subVectors(pose.position,base).setY(0).length();
  if(forward.lengthSq()<1e-6) forward.set(0,0,1).applyQuaternion(m.root.quaternion);
  forward.normalize();
  side.crossVectors(up,forward);
  across.set(1,0,0).applyQuaternion(pose.quaternion);
  // A recovered trap can face either way. Keep the spring on the
  // hand that can take it through the shorter arc.
  // H can finish and J can start between repaints. Keep that
  // same end of the steel in the guiding palm through the turn.
  const last=m._trapWork;
  const carry=!rec.pick && last?.rec.pick && last.rec.passed && last.leave==null &&
    liftAge(last.rec,u.world.time)<=.42 && last.low===(u.stance==='crawl') ? last:null;
  const taking=rec.pick && last?.rec.entity===rec.entity && last?.rec.passed;
  const sign=carry?.sign ?? (taking && last.pose.quaternion.angleTo(pose.quaternion)<.01 ? last.sign : (across.dot(side)<-.001?-1:1));
  const anchor=Math.atan2(side.x,side.z)-Math.PI/2;
  const headingY=anchor+(sign<0?Math.PI:0);
  const initial=new Quaternion().setFromAxisAngle(up,headingY);
  const low=u.stance==='crawl';
  const lag=low && !rec.pick && !carry ? lagAngle(m,anchor):0;
  // He opens the folded trap on the ground by his knee. That patch
  // can have a different grade from the destination.
  spot.copy(base).addScaledVector(forward,heldReach(low));
  spot.y=deviceGroundY.call(u.world,spot.x,spot.z);
  initial.premultiply(trapTilt(u.world,spot,local));
  const plane=low && bedPlane(u,base);
  // If a real step remains, reach from above it.
  const raised=low && !plane ? clamp(base.y-deviceGroundY.call(u.world,base.x,base.z),0,.21):0;
  const d=Math.max(.665,distance);
  const tuck=d-distance;
  const left=side.clone();
  const heading=across.dot(forward);
  const near=heading>0?-1:1;
  const crossing=1-Math.abs(heading);
  const reach=d+.356*crossing;
  const back=low ? .36*clamp(1.155-d-.185*crossing,0,.51) : clamp(.85-reach,0,.3);
  const limit=heelRoom(u,low,tuck+back);
  const lead=near*sign;
  const sideStep=limit+.001<tuck+back ? Math.sqrt(Math.max(0,(low?.85:.68)**2-(distance+limit)**2))*lead:0;
  const angle=Math.atan2(sideStep,distance+limit);

  return {rec,world:u.world,plane,raised,carry,braced:taking && last.rest>0,entry:taking ? last.retreat:0,from:taking ? last.weight:0,
    weight:0,slide:0,tuck,taking,limit,sideStep,angle,line:forward.clone(),out:side.clone(),rest:0,depart:null,pose,base,low,d,reach,crossing,sign,lead,initial,headingY,anchor,lag,forward:forward.clone(),left,turn:new Quaternion(),cancel:null};
}

// Stay in the parent frame while steering a chain. Refresh all
// descendants once, after its last joint, including the hand kit.
function lean(B,guard,left,bend,amount) {
  B.spine_01.parent.getWorldQuaternion(foreTurn);
  for (let i=0;i<spine.length;i++) {
    const bone=B[spine[i]];
    guard.touch(bone);
    axis.copy(left).applyQuaternion(inv.copy(foreTurn).invert());
    bone.quaternion.premultiply(local.setFromAxisAngle(axis,bend[i]*amount));
    foreTurn.multiply(bone.quaternion);
  }
}

// Keep the thigh in its planted pose; lower the ankle on an arc
// around the knee, preserving shin length and foot orientation.
function settleShin(knee,foot,guard,drop) {
  guard.touch(knee);
  guard.touch(foot);
  foot.getWorldQuaternion(keep);
  joint.subVectors(target,spot.setFromMatrixPosition(knee.matrixWorld));
  const len=joint.length(), y=Math.max(-len+.001,joint.y-drop);
  ray.copy(joint).setY(0).setLength(Math.sqrt(len*len-y*y)).setY(y);
  rotWorld(knee,local.setFromUnitVectors(joint.normalize(),ray.normalize()));
  setWorldQuat(foot,keep);
}

function body(m,guard,g,weight,slide,retreat,draw,yaw) {
  const B=m.real.inner.bones;
  if (!g.low) {
    // Use the authored low kneel as the support for both the short
    // pickup and the longer set. The 3.4 s clip otherwise ends mid-air.
    // The original kneel already eases at both ends. Remove the
    // second ease through its middle so the head and hips travel together.
    const sink=.5+Math.asin(2*weight-1)/Math.PI;
    mixPose(m,clipPose(m,'plant',sink),ease(sink,0,.28),guard);
  }
  const support=Math.max(weight,g.rest,g.taking?1:0);
  const shift=slide*support;
  const sidle=g.sideStep ? ease(slide,0,.84)*support:0;
  const turn=g.angle*sidle;
  yaw+=turn;
  g.line.copy(g.forward).applyAxisAngle(up,turn);
  g.out.copy(g.left).applyAxisAngle(up,turn);
  if(yaw) {
    guard.touch(B.pelvis);
    rotWorld(B.pelvis,keep.setFromAxisAngle(up,yaw));
  }
  if (g.plane && weight) {
    const body=m.real.inner.object.parent;
    const yaw=m._pg?.visYaw ?? m.root.rotation.y;
    local.setFromAxisAngle(up,yaw).premultiply(g.plane);
    local.multiply(body.getWorldQuaternion(inv).invert());
    guard.touch(B.pelvis);
    rotWorld(B.pelvis,local.slerp(identity,1-weight));
  }
  if (!g.low) {
    lean(B,guard,g.out,standBend,weight*(.45+.55*Math.max(ease(slide,.15,.82),.72*(1-draw))));
  } else {
    // Settle the chest as the hands load the first spring. Preserve
    // the planted hip, and leave room by the face for an open pickup.
    const load=g.rec.pick || g.carry ? 0 : .063*ease(weight,.39,.93)*(1-ease(slide,.06,.55));
    if (retreat || g.raised || load)
      lean(B,guard,g.out,lowBend,retreat*.85-.48*g.raised*weight*slide-load);
    // On a turn beyond arm's reach let the shoulders lead the hip.
    if (g.lag && slide) {
      const delta=lagAngle(m,g.anchor);
      const twist=clamp(delta-clamp(delta,-.24,.24),-.90,.90)*ease(slide,0,.59)*weight;
      if (twist) {
        guard.touch(B.spine_01);
        rotWorld(B.spine_01,keep.setFromAxisAngle(up,-twist));
      }
    }
    retreat*=.36;
  }
  const step=g.low ? Math.min(.45,Math.max(0,g.reach-1.29)+.58*g.raised)
    : clamp(g.reach-.92,0,.62)+clamp(g.reach-.85,-.3,0);
  if(step||retreat||g.tuck||g.low) {
    const p=B.pelvis;
    guard.touch(p);
    const travel=step*weight*slide-retreat-g.tuck*shift;
    spot.copy(wpos(p)).addScaledVector(g.forward,Math.max(-g.limit,travel)).addScaledVector(g.left,-g.sideStep*sidle);
    // During a sudden retarget the ordinary prone turn pivots about
    // the chest. Keep the hands and body together as the turn catches up.
    if (g.low && m._pg?.active) {
      const body=m.real.inner.object.parent;
      if (body && body!==m.root) spot.addScaledVector(axis.copy(body.position).setY(0).applyQuaternion(m.root.quaternion),-weight);
    }
    if (g.low) {
      // Let the weight come onto the hip and elbow before reaching.
      const floor=deviceGroundY.call(g.world,spot.x,spot.z);
      spot.y+=weight*clamp(floor+.207-spot.y,g.plane?-.32:0,.022);
    }
    else {
      const rise=deviceGroundY.call(g.world,spot.x,spot.z)-g.base.y;
      spot.y+=weight*clamp(rise,0,.048);
    }
    p.position.copy(p.parent.worldToLocal(spot));
  }
  B.pelvis.updateWorldMatrix(true,true);
  if (g.leave==null || g.low) {
    // Support the boot through the mixer’s change of stance, checking
    // both toe and heel as the foot rolls onto its inside edge.
    for (const s of ['l','r']) {
      const foot=B['foot_'+s], ball=B['ball_'+s], toe=B['ball_leaf_'+s];
      if (!toe) continue;
      target.setFromMatrixPosition(foot.matrixWorld);
      ray.setFromMatrixPosition(ball.matrixWorld);
      axis.setFromMatrixPosition(toe.matrixWorld);
      const back=g.low?0:ease(joint.subVectors(target,ray).dot(g.line),.03,.115);
      const roll=weight*back;
      // A long kneeling reach needs a step. Tuck in the trailing
      // boot before advancing the lead, reversing on the way back.
      const t=weight*slide;
      const travel=g.low ? 0 : step;
      const first=(s==='r')===(travel>0);
      const progress=first ? ease(t,0,.5) : ease(t,.5,1);
      const stride=travel*(progress-t);
      target.addScaledVector(g.forward,stride);
      ray.addScaledVector(g.forward,stride);
      axis.addScaledVector(g.forward,stride);
      let ground=deviceGroundY.call(g.world,ray.x,ray.z);
      const heel=deviceGroundY.call(g.world,target.x,target.z)-ground;
      const tip=deviceGroundY.call(g.world,axis.x,axis.z)-ground;
      // At the bottom of the kneel the boot is rolled over. Its
      // exposed toe cap is now the support, on the uphill side.
      const sole=Math.min(target.y-.079+.024*roll-clamp(heel,-.03,.03),
        ray.y-.016-(.062-.009*ease(weight,.62,.93))*back,axis.y-(g.low?.021:.015)-clamp(tip,-.03,.03));
      if (!g.low && g.rec.pick && !g.rec.passed) {
        // A reversed pickup can start with the trailing toe over
        // the crosspiece. Clear it before settling on the knee.
        axis.subVectors(ray,g.pose.position).applyQuaternion(inv.copy(g.pose.quaternion).invert());
        const d=Math.hypot(axis.x+.621,axis.z-.304);
        ground+=.037*(1-ease(d,.139,.255));
      }
      if (g.low && weight>.001) {
        // Let the shin sink as the toe rolls onto its side. The
        // rolling boot can span the upper and lower stones of a kerb.
        const knee=B['calf_'+s];
        let bed=ground+Math.max(0,heel,tip);
        ray.subVectors(axis,target).setY(0).normalize();
        for (const d of [.09,.18]) for (const edge of [-.056,.056]) {
          const y=deviceGroundY.call(g.world,target.x+ray.x*d+ray.z*edge,target.z+ray.z*d-ray.x*edge);
          if (y>bed+.012) bed=y;
        }
        const droop=ease(weight,.1,.97);
        const drop=droop*clamp(target.y-bed-.097,0,.126);
        if (drop>.001) {
          settleShin(knee,foot,guard,drop);
          target.setFromMatrixPosition(foot.matrixWorld);
          axis.setFromMatrixPosition(toe.matrixWorld).sub(target);
          const reach=axis.length();
          const floor=Math.max(bed-.003,deviceGroundY.call(g.world,target.x+axis.x,target.z+axis.z));
          const pad=.040-.023*ease(target.y-floor,.100,.193);
          const turn=Math.asin(clamp((target.y-floor-pad)/reach,-1,1))+Math.asin(axis.y/reach);
          axis.crossVectors(up,axis).normalize();
          rotWorld(foot,keep.setFromAxisAngle(axis,turn*ease(weight,.02,.33)));
          continue;
        }
      }
      if (g.leave!=null) continue;
      if (g.low && sole>ground+.004) {
        // When prone, roll the toe into the ground instead of pulling
        // the shin back and lifting the knee.
        axis.sub(target);
        const reach=axis.length();
        const height=target.y-ground-clamp(tip,-.03,.03);
        const thickness=.022-.012*ease(height,.172,.21);
        const turn=Math.asin(clamp((height-thickness)/reach,-1,1))+Math.asin(axis.y/reach);
        if (turn>0) {
          guard.touch(foot);
          axis.crossVectors(up,axis).normalize();
          rotWorld(foot,keep.setFromAxisAngle(axis,Math.min(.50,turn)*weight));
        }
        // If an ankle lifted by a bank is beyond toe range, extend
        // the lower leg around the knee without lifting the thigh.
        axis.setFromMatrixPosition(toe.matrixWorld);
        const drop=clamp(axis.y-deviceGroundY.call(g.world,axis.x,axis.z)-thickness,0,.046)*weight;
        if (drop>.001) {
          const knee=B['calf_'+s];
          settleShin(knee,foot,guard,drop);
        }
        continue;
      }
      const gap=clamp(ground+.003-sole,-.042,.10);
      const lift=(gap>0 ? gap : gap*weight)+4*progress*(1-progress)*Math.min(.098,Math.abs(travel)*.23);
      if (Math.abs(lift)+Math.abs(stride)<.001) continue;
      const hip=B['thigh_'+s], knee=B['calf_'+s];
      guard.touch(hip); guard.touch(knee); guard.touch(foot);
      target.y+=lift;
      pole.setFromMatrixPosition(knee.matrixWorld);
      twoBoneIKPole(hip,knee,foot,target,pole);
    }
  }
  if (!g.low && g.leave!=null && g.rec.passed && !g.rec.pick && !g.rec.entity.removed) {
    // The outer spring is lower than the teeth. Lift the pivoting
    // boot only when the ball of the foot passes over that hardware.
    const time=g.world.time-g.leave;
    const frame=inv.copy(g.pose.quaternion).invert();
    for (const s of ['l','r']) {
      const foot=B['foot_'+s];
      ray.setFromMatrixPosition(B['ball_'+s].matrixWorld).sub(g.pose.position).applyQuaternion(frame);
      const x=Math.abs(ray.x), z=Math.abs(ray.z);
      const jaw=1-ease(Math.hypot(x,z),.28,.43);
      const spring=(1-ease(x,.57,.74))*(1-ease(z,.11,.24));
      const gap=Math.max(.098*jaw,.07*spring);
      if (!gap) continue;
      target.setFromMatrixPosition(foot.matrixWorld);
      const sole=Math.min(ray.y-.041,target.y-g.pose.position.y-.091);
      const rise=Math.max(0,gap-sole)*ease(time,0,.026)*(1-ease(time,.30,.42));
      if (rise>0) {
        const hip=B['thigh_'+s], knee=B['calf_'+s];
        guard.touch(hip); guard.touch(knee); guard.touch(foot);
        target.y+=rise;
        twoBoneIKPole(hip,knee,foot,target,pole.setFromMatrixPosition(knee.matrixWorld));
      }
    }
  }
}

function palm(B,guard,s,g,contact,weight,curl,kit,release) {
  const sign=s==='l'?1:-1;
  const arm=B['upperarm_'+s], fore=B['lowerarm_'+s], hand=B['hand_'+s];
  guard.touch(arm); guard.touch(fore); guard.touch(hand);
  shoulder.setFromMatrixPosition(arm.matrixWorld);
  const dir=target.subVectors(contact,shoulder).setY(0);
  if (dir.lengthSq()<.0001) dir.copy(g.line);
  // When passing between the close mark and the brace, point the
  // fingers ahead to spare the wrist a sideways kink above the jaw.
  const near=g.rest || (g.entry && !g.rec.passed);
  const swap=g.low && near && sign===g.lead ? 4*g.weight*(1-g.weight):0;
  // When the spring is directly below the shoulder, its bearing
  // can reverse in a single tick. Keep the loaded hand facing forward.
  const under=g.low && sign===g.lead ? 1-ease(dir.lengthSq(),.0004,.017) : 0;
  dir.normalize().lerp(g.line,lerp(.42+.36*swap,.92,under)).normalize();
  dir.y=-.042-dir.dot(normal)/normal.y;
  dir.normalize();
  wrist.copy(contact).addScaledVector(dir,-.072);
  wrist.y+=.031;
  const incoming=wpos(hand);
  wrist.lerp(incoming,1-weight);
  const arch=4*weight*(1-weight);
  wrist.y+=(kit && g.low ? (sign>0?.116:.074):.142)*arch;
  if (kit && sign>0 && g.low) {
    // Clear the closed jaw with the fingertips. A leading crawl stroke
    // starts further ahead than the hand on the return stroke.
    const ahead=joint.subVectors(incoming,shoulder).dot(g.line);
    wrist.addScaledVector(g.line,(.138-.267*weight-.135*ease(ahead,.10,.29))*arch);
  }
  if (g.low && g.rec.pick) {
    // Pull back on our own side before reaching over a raised jaw.
    const high=g.rec.entity.jaw || 0;
    const tuck=ease(weight,0,.11)*(1-ease(weight,.20,.62));
    wrist.addScaledVector(g.line,-.119*high*tuck);
  }
  wrist.addScaledVector(g.out,sign*(g.rec.pick?g.crossing*.05:.063)*arch);
  pole.copy(shoulder).addScaledVector(g.out,.38*sign).addScaledVector(g.line,-.29);
  pole.y-=g.low?.06:.10;
  if (g.low && sign*g.sign<0) {
    // The weight can be on our side when working from the other
    // end. Bear on the other elbow, leaving a path for the chain.
    pole.y+=.405*ease(across.dot(g.line),.55,.95);
  }
  // Keep the sleeve above the rolled end as the open leaf passes it.
  if (g.low && !(g.rec.pick && g.rec.entity.jaw) && sign===g.lead)
    pole.y+=.172*ease(g.slide,.38,.60)*(1-ease(g.slide,.90,1));
  pole.lerp(wpos(fore),1-weight);
  if (kit && g.low && sign<0) {
    // Transfer weight to the free forearm before lifting that palm.
    const support=ease(g.weight,0,.19)*(1-ease(weight,0,.28));
    joint.setFromMatrixPosition(B.pinky_03_r.matrixWorld);
    const floor=Math.max(deviceGroundY.call(g.world,wrist.x,wrist.z),deviceGroundY.call(g.world,joint.x,joint.z));
    const brace=clamp(floor+.066-wrist.y,-.084,.027);
    wrist.y+=brace*support;
    pole.lerp(joint.copy(shoulder).addScaledVector(down,.26),support);
  }
  const q=handQuat(B,s,sign,dir,normal).slerp(hand.getWorldQuaternion(keep),1-weight);
  twoBoneIKPole(arm,fore,hand,wrist,pole,q);

  // On a short reach across the chest the left wrist can roll a half
  // turn. Share pronation up the sleeve, keeping both the elbow and
  // palm still. Squared projection stays continuous past half a turn.
  if (g.low && sign>0) {
    const rot=hand.quaternion;
    axis.copy(hand.position).normalize();
    const twist=axis.x*rot.x+axis.y*rot.y+axis.z*rot.z;
    const turn=1.67*ease(twist*twist,.22,.94);
    if (turn) {
      local.setFromAxisAngle(axis,turn);
      fore.quaternion.multiply(local);
      hand.quaternion.premultiply(local.invert());
      local.setFromAxisAngle(axis.copy(fore.position).normalize(),.37*turn);
      arm.quaternion.multiply(local);
      fore.quaternion.premultiply(local.invert());
    }
  }

  // Open over the steel. When the near edge clears the ground, wrap
  // the phalanges around it with the thumb opposing the four fingers.
  side.crossVectors(up,dir).normalize();
  const cross=ease(Math.abs(across.dot(side)),.54,.99);
  axis.crossVectors(across,up);
  if (axis.dot(dir)<0) axis.negate();
  for (let i=0;i<fingers.length;i++) {
    const name=fingers[i], thumb=i===4;
    const base=B[name+'_01_'+s];
    const over=ray.setFromMatrixPosition(base.matrixWorld).sub(centre).dot(axis);
    const take=Math.max(0,(curl-delay[i])/(1-delay[i]));
    const hook=cross*ease(over,-.001,.027);
    foreTurn.copy(q);
    for (let j=1;j<=3;j++) {
      const bone=B[name+'_0'+j+'_'+s];
      const child=B[name+(j===3?'_04_leaf_':'_0'+(j+1)+'_')+s];
      guard.touch(bone);
      const sweep=thumb ? -.72-take*.10 : fan[i]*(1-take*.76);
      finger.copy(dir).addScaledVector(side,sign*sweep).setY(0).normalize();
      const slope=-finger.dot(normal)/normal.y;
      const fold=j===1?.20:j===2?1.15:2.27;
      const roll=thumb ? -.10+take*(.075+j*.026)
        : -.029+.027*j+.007*i+take*lerp(.038*j,fold,hook)+release*(.04*j*j+.04*i);
      finger.multiplyScalar(Math.cos(roll));
      finger.y=-Math.sin(roll)+slope;
      ray.copy(child.position).normalize().applyQuaternion(bone.quaternion);
      joint.copy(finger).normalize().applyQuaternion(inv.copy(foreTurn).invert());
      local.setFromUnitVectors(ray,joint).slerp(identity,1-weight);
      bone.quaternion.premultiply(local);
      foreTurn.multiply(bone.quaternion);
    }
  }

  arm.updateMatrixWorld(true);
}

// Raise each link over the open jaws, leaf springs and trailing toggle.
// Sample along a limb, not just the joint: a calf can straddle a tooth.
function trapLift(a,b,pan,shank=false) {
  const dx=b.x-a.x,dz=b.z-a.z;
  let y=0;
  for(let i=0;i<=5;i++) {
    ray.set(a.x-pan.x+i*.2*dx,0,a.z-pan.z+i*.2*dz).applyQuaternion(inv);
    const x=ray.x,z=ray.z;
    const jaw=.098*(1-ease(Math.hypot(x,z),.25,.43));
    const leaf=.048*(1-ease(Math.hypot(Math.max(Math.abs(x)-.48,0),z),.095,.19));
    const t=clamp((z*.30-(x+.48)*.135)/.108225,0,1);
    const distance=Math.hypot(x+.48+.135*t,z-.30*t);
    const chain=.046*(1-ease(distance,shank?.18:.118,shank?.30:.22));
    y=Math.max(y,shank?0:jaw,leaf,chain);
  }
  return y;
}

// The ordinary crawl immediately following a set can still cross that
// mark as the elbows and knees pass it. Roll toward the free side but
// keep the pelvis on its original X/Z and preserve the four distal poses.
function passSpring(B,guard,g,u,t) {
  const p=B.pelvis, hip=wpos(p), pan=g.pose.position;
  forward.set(Math.cos(u.heading),0,Math.sin(u.heading));
  side.crossVectors(up,forward);
  spot.subVectors(pan,hip);
  const along=spot.dot(forward), dx=spot.dot(side);
  const load=ease(t,.26,.49)*(1-ease(Math.abs(dx),.42,.68))*(1-ease(Math.abs(along+.02),1.38,1.78));
  if (!load) return false;
  const tilt=load*Math.sign(dx)*ease(Math.abs(dx),.15,.28);
  const core=1-ease(Math.abs(along-.16),.32,.79);
  const links=[];
  inv.copy(g.pose.quaternion).invert();
  for(const s of ['l','r']) for(const leg of [false,true]) {
    const a=B[(leg?'thigh_':'upperarm_')+s], b=B[(leg?'calf_':'lowerarm_')+s], c=B[(leg?'foot_':'hand_')+s];
    const mid=wpos(b), end=wpos(c), tip=wpos(B[(leg?'ball_':'middle_01_')+s]);
    const near=trapLift(wpos(a),mid,pan), span=trapLift(mid,end,pan), far=trapLift(end,tip,pan);
    const brace=leg ? 0 : .027*core*Math.max(0,tilt*(s==='l'?-1:1));
    mid.y+=load*Math.max(near,span)-brace;
    end.y+=load*Math.max(.65*span,far);
    // Once over the rim, take weight on the outer finger pads.
    if (!leg && far<.024) {
      const pad=wpos(B['pinky_03_'+s]);
      const gap=pad.y-deviceGroundY.call(g.world,pad.x,pad.z)-.013;
      end.y-=clamp(gap,0,.052)*load*(1-ease(far,.002,.024))*ease(Math.hypot(end.x-pan.x,end.z-pan.z),.40,.73);
    }
    links.push([a,b,c,end,mid,c.getWorldQuaternion(new Quaternion())]);
  }
  guard.touch(p);
  const trailing=trapLift(spot.copy(hip).addScaledVector(forward,-.17),wpos(B.spine_03),pan,true);
  hip.y+=Math.max((.11*load-.060*Math.abs(tilt))*core,1.31*load*trailing);
  p.position.copy(p.parent.worldToLocal(hip));
  rotWorld(p,local.setFromAxisAngle(forward,.411*tilt*core));
  for(const [a,b,c,end,mid,q] of links){
    guard.touch(a); guard.touch(b); guard.touch(c);
    twoBoneIKPole(a,b,c,end,mid,q);
  }
  return true;
}

export function workTrap(m,guard,blocked=false) {
  const u=m.unit;
  const rec=blocked?null:trapTransfer(u);
  let g=m._trapWork;
  releaseSoil(g);
  if (rec && rec!==g?.rec) g=m._trapWork=start(m,rec);
  if (!g) return false;
  const {pick,passed,task,entity}=g.rec, now=u.world.time;
  // The farthest set is just beyond hand range. A queued pickup
  // of this same trap may take a few steps before the hand task starts.
  const pending=u.pendingAbility;
  const follow=!pick && passed && !entity.removed && pending?.def?.id==='hand' &&
    (u.stance==='crawl')===g.low &&
    (pending.target===entity || pending.def.approachPoint(u,pending.target,u.world)===entity);
  const age=passed?liftAge(g.rec,now):0;
  const fail=!rec&&!passed;
  // A move order can arrive on the exact ownership tick. Let the
  // working pose unwind into the moving clip without holding the order.
  if (!rec && u._moving && !follow) g.leave??=now;
  const walk=g.leave==null ? 1:1-ease(now-g.leave,0,.42);
  if (fail) g.cancel??=now;
  const fade=fail?1-ease(now-g.cancel,0,.18):1;
  const phase=clamp(task.t/task.dur,0,1);
  const drawOrder=g, relay=g.carry && phase<.43;
  const enter=g.carry ? 1:lerp(g.from,1,ease(phase,0,pick?.84:.37));
  const w=g.weight=follow ? g.weight:fade*enter*Math.min(walk,1-ease(age,pick?.42:.045,pick?.91:.55));
  const slide=g.slide=relay ? g.carry.slide*(1-ease(phase,0,.43)) :
    pick?1-drawStart(age,g.rec):ease(phase,.43,.95);
  if (relay) g=g.carry;
  const show=pick?passed&&age<.42:!passed;
  // A mark inside the prone silhouette would be hidden under
  // the blouse before the pickup. Stay drawn back at rest.
  const back=g.low ? clamp(1.155-g.d-.185*g.crossing,0,.51):0;
  // If the near spring lies beneath the idle fingers, stay on
  // the supporting elbows until he moves or reaches for it again.
  const holdMark=(back>.04 || g.tuck>0 || (g.low && g.d<1.27)) && passed && !pick && !entity?.removed &&
    (u.stance==='crawl')===g.low && !u._moving && !u.currentAction && !u.pendingAbility &&
    Math.abs(u.x-g.base.x)+Math.abs(u.z-g.base.z)<.06;
  if (holdMark && g.depart===null) g.rest=1;
  else if (g.rest&&!relay) {
    g.depart??=now;
    g.rest=1-ease(now-g.depart,0,.26);
  }
  const wait=g.rest;
  const h=m.real?.inner;
  const unsafe=!u.alive||u.downed||u.captured||u.vehicle||u.carrying||u.pendingTransport||
    blocked||!h?.bones?.hand_r;
  const passing=!unsafe && !pick && passed && !entity.removed && g.leave!=null && g.low && u.stance==='crawl' && !u.currentAction;
  const stop=unsafe||(!rec && (u.currentAction || (w<=.001&&!wait)));
  if (stop) {
    if (m._trapProp) m._trapProp.visible=false;
    if (passing && passSpring(h.bones,guard,g,u,now-g.leave)) return true;
    m._trapWork=null;
    return true;
  }
  const clear=Math.max(wait,w);
  const hold=relay ? back:lerp(g.entry,back,ease(phase,0,pick?.49:.64));
  g.retreat=hold*slide*(pick ? 1:clear);
  const faceTurn=relay && !g.low ? Math.atan2(g.forward.x*drawOrder.forward.z-g.forward.z*drawOrder.forward.x,
    g.forward.dot(drawOrder.forward))*(1-ease(phase,.02,.43)) : 0;
  const fold=pick ? 0:drawOrder.carry ? carriedJaw(drawOrder.carry.rec,now)*ease(phase,.12,.4):1;
  const draw=1-fold*(1-ease(phase,.445,.615));
  if (follow) g.reach=spot.subVectors(g.pose.position,wpos(m.root)).dot(g.forward)+.356*g.crossing;
  // When he has to pull his chest up, the other palm bears the
  // load. Let the guiding hand settle beside it until he moves.
  const braceWeight=pick && (g.entry>.04 || g.braced) && !passed ? 1 : g.low ? clear : w;
  body(m,guard,g,braceWeight,slide,g.retreat,draw,faceTurn);
  if(!braceWeight) { if (m._trapProp) m._trapProp.visible=false; return true; }
  const cover=entity?.object3d?.userData.cover;
  if (cover?.visible && !entity.removed && pick!==passed) {
    const press=ease(slide,.8,.96)*ease(w,.84,.98);
    if (press) {
      drawOrder.pressed=cover;
      cover.scale.y=1-.74*press;
    }
  }
  const prop=model(m), data=prop.userData;
  const floor=g.pose.position.y;
  // A prone turn pivots about the chest. Stage the folded trap within
  // reach of that shoulder, then carry it with the body round the turn.
  const followYaw=g.lag ? ease(Math.abs(g.lag),.08,.45)*(1-ease(phase,.47,.91)):0;
  let turn=0;
  const along=followYaw ? g.line:g.forward, outwardDir=followYaw ? g.out:g.left;
  if (followYaw) {
    turn=followYaw*lerp(g.lag,lagAngle(m,g.anchor),ease(phase,.168,.36));
    along.applyAxisAngle(up,turn);
    outwardDir.applyAxisAngle(up,turn);
  }
  centre.copy(g.base).addScaledVector(g.forward,heldReach(g.low)).lerp(g.pose.position,g.low&&g.sideStep ? ease(slide,0,1):slide);
  if (turn) centre.sub(g.base).applyAxisAngle(up,turn).add(g.base);
  const jaw=pick ? carriedJaw(drawOrder.rec,now):(drawOrder.carry ? carriedJaw(drawOrder.carry.rec,now):1)*(1-ease(phase,.38,.483));
  if (!g.low && jaw) centre.addScaledVector(g.forward,.115*jaw*g.crossing*4*slide*(1-slide));
  // When recovering an open trap from the ground the near rim is
  // still at full spread. Keep it ahead of the face until stowed.
  if (g.low && g.rec.pick && !jaw) centre.addScaledVector(g.forward,.026*(1-ease(slide,.08,.68)));
  // Give the opening jaws room in front of the face on an uphill set.
  const outward=g.low?.132:.025+.035*ease(floor-g.base.y,.01,.05);
  if (fold) centre.addScaledVector(along,fold*outward*(1-ease(phase,.37,.57)));
  const lift=draw*(g.low?.096:.18)*(1-ease(slide,.06,.83));
  // Let the hardware touch its own patch, even on a slope. Meet the
  // exact seated frame before either ownership change.
  const bedY=clamp(deviceGroundY.call(g.world,centre.x,centre.z)-floor,-.09,.09);
  centre.y=floor+lift+(bedY+.78*g.raised)*(1-ease(slide,.1,.96));
  g.turn.slerpQuaternions(g.initial,g.pose.quaternion,slide);
  if (turn) g.turn.multiply(local.setFromAxisAngle(up,turn));
  if (relay) {
    const k=ease(phase,.1,.43);
    spot.copy(drawOrder.base).addScaledVector(drawOrder.forward,heldReach(g.low)+fold*outward*(1-ease(phase,.37,.57)));
    spot.y=drawOrder.pose.position.y+lift;
    centre.lerp(spot,k);
    g.turn.slerp(drawOrder.initial,k);
  }
  const kit=pick || drawOrder.carry ? 0:1-ease(phase,g.low?.176:.064,.37);
  if(kit) {
    const arc=4*kit*(1-kit);
    const angle=Math.PI*.5*kit;
    g.turn.multiply(local.setFromAxisAngle(up,angle));
    // Guide the forward eye out of the kit with the near hand. Let
    // the second hand meet the closed steel before the first press.
    centre.addScaledVector(outwardDir,kit*(g.low?.173:.113)+.306*(1-Math.cos(angle))+(g.low?.016:.072)*arc);
    centre.addScaledVector(along,-kit*(g.low?.413:.420)+.306*Math.sin(angle)+(g.low?-.022:.143)*arc);
    if (g.low) {
      const pivot=.30*kit; // proneGround chest pivot
      if (turn) centre.addScaledVector(g.forward,pivot).addScaledVector(along,-pivot);
      const ground=deviceGroundY.call(g.world,centre.x,centre.z);
      // The folded trap rests on the patch beside the elbow. The
      // crawl clearance under the Sapper is not a support for the
      // steel. Bring it in only as the first hand takes the load.
      spot.copy(centre).setY(ground);
      g.turn.slerp(local.setFromAxisAngle(up,g.headingY+angle+turn).premultiply(trapTilt(g.world,spot,inv)),kit);
      centre.y=lerp(centre.y,ground+.001,kit)+.018*arc;
    } else {
      shoulder.setFromMatrixPosition(h.bones.upperarm_l.matrixWorld);
      centre.y+=.97*Math.max(0,shoulder.y-floor-.427)*ease(kit,0,.1);
    }
  }
  // The weight is hinged but the spring ends are rigid. Clear
  // the uphill tip while opening, then slide onto the seated bed.
  if (slide<.96 && centre.y-floor<.16) {
    let clear=0;
    for (const end of [-.48,.48]) {
      spot.set(end,0,.01).applyQuaternion(g.turn).add(centre);
      clear=Math.max(clear,deviceGroundY.call(g.world,spot.x,spot.z)-spot.y);
    }
    centre.y+=Math.min(.025,clear)*(1-ease(slide,.74,.96));
  }
  across.set(1,0,0).applyQuaternion(g.turn);
  prop.visible=show&&fade>.3&&g.leave==null;

  if (prop.visible) {
    prop.position.copy(h.object.worldToLocal(spot.copy(centre)));
    prop.quaternion.copy(h.object.getWorldQuaternion(inv).invert()).multiply(g.turn);

    heldStroke(data,jaw,pick ? drawOrder.rec : drawOrder.carry?.rec,now);
    data.cover.visible=false;
    hangTrap(data,centre.y-floor,g.world,centre,g.turn);
    prop.updateMatrixWorld(true);
  }

  bed.copy(up).applyQuaternion(g.turn);
  // Give the free palm room beyond the scuffed ground while
  // backing away from a mark beneath the chest.
  const spread=.18+(g.low ? .092*(1-ease(g.d,.94,1.14)):0);
  for (const s of ['l','r']) {
    const sign=s==='l'?1:-1;
    const B=h.bones;
    const span=lerp(.306+(sign>0 ? (g.low?.048:.038)*kit : 0),.356-.05*g.crossing,slide);
    const face=sign*g.sign;
    const slope=Math.tan(.125*jaw);
    normal.copy(bed).negate().addScaledVector(across,-face*slope).normalize();
    spot.copy(centre).addScaledVector(across,face*span);
    spot.addScaledVector(bed,.021+(.47-span)*slope);
    if (kit && g.low && sign<0) {
      // The far hand leaves the ground only after the near hand has
      // taken the folded trap. Meet the other eye as it swings in.
      pole.copy(g.base).addScaledVector(along,.93).addScaledVector(outwardDir,-.26);
      pole.y=centre.y+.066;
      spot.lerp(pole,kit);
      normal.lerp(down,kit).normalize();
    }
    // If the opposite spring has gone beyond reach, plant the free
    // hand on the ground clear of the jaw while guiding the other end.
    let release=0;
    if (sign!==g.lead) {
      shoulder.setFromMatrixPosition(B['upperarm_'+s].matrixWorld);
      const off=ease(shoulder.distanceTo(spot),.46,.62)*ease(slide,.1,.72)*(1-ease(g.crossing,.73,.98));
      const brace=pole.copy(shoulder).addScaledVector(g.out,spread*sign).addScaledVector(g.line,.14);
      // The bracing wrist stays behind the near end during a turn.
      if (Math.abs(g.lag)>.08 && off) {
        const clear=clamp(spread-joint.subVectors(brace,centre).dot(g.out)*sign,0,spread);
        brace.addScaledVector(g.line,-clear);
      }
      brace.y=clamp(deviceGroundY.call(g.world,brace.x,brace.z),floor-.11,floor+.11);
      normal.lerp(down,off).normalize();
      spot.lerp(brace,off);
      spot.y+=.11*4*off*(1-off);
      // The unloaded fingers relax only while clear of the steel.
      if (g.low) release=ease(off,.02,.215)*(1-ease(off,.54,.86));
    }
    if (braceWeight>w) {
      // Rest outside the toggle at either end. The guide can then
      // turn back over it without catching a cuff on the last link.
      const support=pole.setFromMatrixPosition(B['upperarm_'+s].matrixWorld)
        .addScaledVector(g.out,.30*sign).addScaledVector(g.line,.14);
      support.y=clamp(deviceGroundY.call(g.world,support.x,support.z),floor-.11,floor+.11);
      const rest=1-w;
      const take=spot.distanceTo(support)>.04;
      spot.lerp(support,rest);
      normal.lerp(down,rest).normalize();
      if (take) spot.y+=.1*4*rest*(1-rest);
    }
    if (g.low && g.rec.pick && g.entry && !passed)
      spot.y+=.032*ease(g.crossing,.53,.93)*(1-ease(phase,0,.27));
    // Lift clear of the spring before turning away from a finished set.
    if (g.leave!=null && !pick && passed) {
      const time=now-g.leave;
      spot.y+=.093*ease(time,0,.045)*(1-ease(time,.095,.17));
    }
    const grip=kit && sign>0 ? (g.low ? ease(phase,0,.155) : 1)*fade :
      kit && g.low ? ease(phase,.111,.37)*fade:braceWeight;
    const high=spot.y-floor;
    const curl=clamp((high-.016)/.108,0,1)*ease(centre.y-floor+.024*jaw,-.022,.046);
    palm(B,guard,s,g,spot,grip,curl,kit,release);
  }
  if (passing) passSpring(h.bones,guard,g,u,now-g.leave);
  return true;
}
