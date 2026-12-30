// A throw borrows the already fitted palm until the live projectile has
// cleared the near plane. All distances in view space are metres.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { CONFIG } from '../config.js';

const { smoothstep, clamp } = MathUtils;
const throws = {
  grenade: { item:'mills_bomb', kind:'grenade', slot:'grenade', yaw:1.70, hinge:34, size:new Vector3(1.56,1.37,1.56) },
  cigarettes: { item:'cig_pack', kind:'pack', slot:'cigarettes', yaw:1.47, hinge:23, size:new Vector3(1.07,1.06,1.29) },
  stone: { item:'stone', kind:'stone', slot:'stones', yaw:1.38, hinge:19, size:new Vector3(2.59,2.36,3.24) }
};
const paper = new Quaternion().setFromAxisAngle(new Vector3(1,1,1).normalize(),-2*Math.PI/3);
const xAxis = new Vector3(1,0,0), yAxis = new Vector3(0,1,0), zAxis = new Vector3(0,0,1);
const inv = new Quaternion(), turn = new Quaternion(), temp = new Quaternion();
const center = new Vector3(), aim = new Vector3(), point = new Vector3();

// Measure the fingers in bind space, where they are separate even on
// the tightly pinched pebble. The palm, wrist and sleeve stay rigid.
// Neutral radii (mm) of the four bends in the grip paths from
// tools/art/eye-tools.mjs. The little finger meets the pack sooner.
const radii = { mills_bomb:[31,33,32,26], cig_pack:[18,18,18,22], stone:[20,20,18,16] };
const fanOut = [.12,.038,-.068,-.16];
const poses = new WeakMap();
function fingers(g,def) {
  if (poses.has(g)) return poses.get(g);
  const { position:p, normal:n, cloth } = g.attributes;
  const stone=def===throws.stone, pack=def===throws.cigarettes;
  let count=0;
  while (count<p.count && cloth.getW(count)===0) ++count;
  const stride=n.data?.stride || n.itemSize;
  const pos=p.array.slice(0,3*count), normal=n.array.slice(0,stride*count);
  const bend=new Float32Array(8*count);
  for (let i=0,j=0;i<count;i++,j+=8) {
    const side=cloth.getX(i), thumb=side>-523;
    const web=thumb ? smoothstep(side,-523,stone ? -505 : -495) : 1-smoothstep(side,-544,-523);
    const x=pos[3*i], z=pos[3*i+2];
    const hinge=thumb ? -32 : def===throws.grenade ? -29 : -17;
    const a=thumb ? (stone ? -.39 : -.47) : stone ? .52 : .428;
    bend[j]=hinge;
    bend[j+1]=thumb ? -def.hinge-10 : def.hinge;
    bend[j+2]=a*web*smoothstep(x,hinge-12,hinge+(stone ? 24 : 42));
    if (thumb || !web) continue;
    // Project onto the shared rest hand's middle ray and the line
    // across its knuckles, away from the connecting webs.
    const along=.61*cloth.getZ(i)-.79*cloth.getY(i)+686;
    const across=.79*cloth.getZ(i)+.61*cloth.getY(i);
    const digit=across>924 ? 0 : across>897.5 ? 1 : across>873 ? 2 : 3;
    const u=x-(pack ? (digit===3 ? 8 : 17) : stone ? 0 : -3);
    const v=z+(stone ? 4 : 0);
    if (u>0) {
      bend[j+3]=Math.atan2(u,v);
      bend[j+4]=Math.hypot(u,v);
      bend[j+5]=radii[def.item][digit];
    }
    bend[j+6]=fanOut[digit]*smoothstep(along,17,31);
    bend[j+7]=digit;
  }
  // Use the exact rim on both the wool cuff and rolled bare forearm.
  const wrist=new Vector3(), axis=new Vector3();
  const first=g.index.count-6*(p.count-count);
  for(let i=0;i<40;i++) {
    wrist.addScaledVector(point.fromBufferAttribute(p,g.index.getX(first+6*i+1)),.001/40);
    axis.addScaledVector(point.fromBufferAttribute(p,p.count-40+i),.001/40);
  }
  axis.sub(wrist).normalize();
  const pose={p,n,pos,normal,bend,stride,stone,wrist,axis};
  poses.set(g,pose);
  return pose;
}

const release = new Float32Array(4);
function open({p,n,pos,normal,bend,stride,stone},amount,age,keep,roll) {
  if (amount===0) {
    p.array.set(pos);
    n.array.set(normal);
  } else {
    // The thumb relaxes after breaking contact. Let the index lead
    // the other fingers, then settle into a loose curve on the drop.
    const relax=1-.18*smoothstep(age,.016,.052);
    // A small stone leaves the cupped outer fingers last. Let them
    // catch up after the pulse without pulling the web at the index.
    const lag=.08-(stone ? .068*smoothstep(age,.006,.069) : 0);
    for(let i=0;i<4;i++) {
      const lead=.38-.07*i;
      release[i]=((stone ? .68 : .87)-lag*i)*keep*(lead*roll+(1-lead)*smoothstep(age,.005*i,.032+.011*i))
        *(1-.27*smoothstep(age,.07,.21));
    }
    const length=n.normalized ? 127 : 1;
    for (let i=0,j=0,k=n.offset||0;j<pos.length;i+=8,j+=3,k+=stride) {
      const angle=bend[i+2]*amount*(bend[i+2]<0 ? relax : 1);
      if (!angle) continue;
      let x=pos[j]-bend[i], z=pos[j+2]-bend[i+1];
      let nx=normal[k], nz=normal[k+2];
      const ny=normal[k+1];
      const free=release[bend[i+7]], arc=bend[i+3];
      if (arc && free) {
        // Reduce curvature while preserving arc length down the
        // centre of the pad. Carry the nail round with the last joint.
        const r=bend[i+4], extra=bend[i+5]*free/(1-free);
        const u=arc*(1-free);
        const c=Math.cos(arc),s=Math.sin(arc),C=Math.cos(u),S=Math.sin(u);
        x+=(r+extra)*S-r*s;
        z+=(r+extra)*C-r*c-extra;
        // Normals transform with reciprocal tangential stretch.
        const rad=s*nx+c*nz, tangent=(c*nx-s*nz)*r/((1-free)*(r+extra));
        nx=S*rad+C*tangent;
        nz=C*rad-S*tangent;
      }
      const c=Math.cos(angle), s=Math.sin(angle);
      const fan=bend[i+6]*free;
      const X=bend[i]+c*x-s*z, Y=pos[j+1], Z=bend[i+1]+s*x+c*z;
      const reach=Math.max(0,X+(stone ? 5 : 15));
      p.array[j]=X;
      p.array[j+1]=Y+fan*reach;
      p.array[j+2]=Z;
      const dx=c*nx-s*nz-(reach>0 ? fan*ny : 0), dz=s*nx+c*nz;
      const norm=length/Math.sqrt(dx*dx+ny*ny+dz*dz);
      n.array[k]=dx*norm;
      n.array[k+1]=ny*norm;
      n.array[k+2]=dz*norm;
    }
  }
  p.needsUpdate=n.needsUpdate=true;
}

function latest(unit,def) {
  const a=unit.world.projectiles;
  for (let i=a.length-1;i>=0;i--) {
    const p=a[i];
    if (p.alive && p.thrower===unit && p.projKind===def.kind) return p;
  }
  return null;
}

export class EyeThrow {
  // arm.poseTime is the displayed simulation instant, including interpolation.
  // A paused repaint cannot advance the hand, even when dt is nonzero.
  sample(arm,dt) {
    this.bridge=false;
    const u=arm?.unit;
    const active=u?.alive && !u.removed && !u.downed && !u.captured && !u.buried && !u.vehicle &&
      !u.carrying && !u.pendingTransport && !u._climb && !u._ladder && !u.model?.overlay &&
      (arm.wantEye || arm.eye);
    if (this.arm!==arm || this.unit!==u || !active) {
      this.def=this.task=this.shot=this.previous=null;
      this.spent=false;
      this.arm=arm;
      this.unit=u;
      if (!active) return null;
    }
    const {time}=u.world;
    const lag=clamp(time-(arm.poseTime ?? time),0,CONFIG.sim.dt);
    const now=time-lag, task=u.currentAction, def=task && throws[u.currentActionId];
    if (this.task && task!==this.task) {
      // Only a new projectile from this unit completes the stroke. An
      // interrupted order may leave the previous stone in flight.
      const shot=latest(u,this.def);
      const completed=this.task.t>=this.task.dur-1e-9;
      this.task=null;
      if (shot && shot!==this.previous) {
        this.shot=shot;
        const d=Math.hypot(shot.to.x-shot.from.x,shot.to.z-shot.from.z);
        this.join=clamp(1.18*shot.flight/Math.max(.1,d),.05,.16);
      } else if (completed || !u.has(this.def.slot)) {
        // A skipped draw can outlast the entire flight.
        this.spent=true;
      } else {
        this.cancel=now;
      }
      this.previous=null;
    }
    const age=this.shot ? Math.max(0,this.shot.t-lag) : 0;
    // Let the outgoing part stow in its current pose. Request its
    // replacement straight away, before the carrier switches hands.
    const switching=def && this.def && def!==this.def && arm.held===this.def.item;
    if (def && !switching && !(this.shot && def===this.def && age<.225)) {
      if (task!==this.task) {
        const same=def===this.def;
        const abort=same && !this.shot && !this.spent;
        // A replacement order starts at the actual drawn grip. Follow the
        // old stroke only while its release is still visible. A skipped
        // collection uses the order clock instead of restarting below.
        const begun=Math.max(0,task.t-lag);
        const offset=same && this.shot ? Math.min(begun,age-.225) : 0;
        this.start=now-(abort ? begun : offset);
        this.reload=abort ? this.collect*(1-this.returning)
          : same && this.shot ? 1-smoothstep(age-offset,.29,.48) : 0;
        this.abort=abort;
        this.fromLift=abort ? this.lift*(1-this.returning) : 0;
        this.fromDrive=abort ? this.drive*(1-this.returning) : 0;
        this.fromRoll=abort ? this.roll*(1-this.returning) : 0;
        this.fromX=abort ? this.dx : 0;
        this.fromZ=abort ? this.dz : 0;
        this.def=def;
        this.spent=false;
        this.shot=null;
        this.task=task;
        this.inWorld=false;
        this.previous=latest(u,def);
        const target=u.currentActionTarget;
        const dx=target.x-u.x,dz=target.z-u.z,d=Math.hypot(dx,dz)||1;
        this.toX=dx/d;
        this.toZ=dz/d;
      }
      // A dolly can reach the eye after the full-body hand has already
      // committed to release. Keep that hand through recovery. There is
      // no time left to bring up the separate first-person sleeve.
      if (arm.eye<=.60 && task.dur-task.t+lag<.20) this.inWorld=true;
      // New projectiles run their first step in the launch tick itself.
      const t=this.phase=clamp((task.t-lag)/Math.max(CONFIG.sim.dt,task.dur-CONFIG.sim.dt),0,1);
      this.age=this.returning=0;
      const blend=this.abort ? smoothstep(now-this.start,0,.136) : 1;
      const wind=smoothstep(t,.025,.56);
      const drive=clamp((t-.52)/.48,0,1)**2;
      const roll=smoothstep(t,.88,1);
      this.lift=MathUtils.lerp(this.fromLift,wind*(1-drive),blend);
      this.drive=MathUtils.lerp(this.fromDrive,drive,blend);
      this.roll=MathUtils.lerp(this.fromRoll,roll,blend);
      this.dx=MathUtils.lerp(this.fromX,this.toX,blend);
      this.dz=MathUtils.lerp(this.fromZ,this.toZ,blend);
      this.collect=this.reload*(1-smoothstep(now-this.start,0,.108));
    } else if (this.def) {
      if (this.shot || this.spent) {
        this.phase=this.drive=this.roll=1;
        this.lift=0;
        this.age=this.shot ? age : .48;
        this.returning=u.has(this.def.slot) ? smoothstep(this.age,.29,.48) : 0;
      } else this.returning=smoothstep(now-this.cancel,0,.16);
      if (this.returning>=1 || (this.age>=.29 && arm.held!==this.def.item)) {
        this.def=this.shot=null;
      }
      if (switching) return def.item;
      if ((task && !def) || this.age>=.29) return null;
    }
    return this.def?.item ?? null;
  }

  // Around the single-pane world draw only. Never touch position, scale,
  // interpolation or simulation. The normal tactical mesh stays in split.
  mask(arm) {
    const o=this.shot?.object3d;
    if (this.masked) return;
    this.bridge=false;
    if (!arm || arm!==this.arm || !o?.visible || this.age>=this.join ||
        this.inWorld || arm.held!==this.def.item) return;
    // On the way out the hero hand is still visible for several frames.
    // Join from its fingers until the native draw takes over.
    const exiting=arm.wantEye===false && arm.eye>.60 && arm.raise>.16;
    if (!exiting && (arm.eye<.995 || arm.raise<.98)) return;
    this.masked=o;
    this.bridge=true;
    o.visible=false;
  }

  unmask() {
    if (this.masked) this.masked.visible=true;
    this.masked=null;
  }

  seat(arm,part,eye,camera) {
    const def=this.def;
    if (!def || arm!==this.arm || arm.held!==def.item) return;
    this.part=part;
    const {motion,weapon}=part, s=this.shot, age=this.age;
    // Finish the follow-through below the frame. Roll the palm back
    // there, then raise the next item only if the slot still has one.
    const reset=smoothstep(age,.222,.29);
    const keep=1-(s || this.spent ? reset : this.returning);
    const full=arm.raise*(1-.89*(arm.guard||0))*(1-.89*smoothstep(arm.eyePitch||0,.55,1.28));
    const low=arm.prone || 0;
    const quiet=this.unit.world.game?.hud?.kit?.reducedMotion;
    const drive=full*keep*this.drive;
    const lift=full*keep*this.lift*(quiet ? .38 : 1);
    const follow=1-Math.exp(-age/(def===throws.grenade ? .073 : .047));
    const down=smoothstep(age,.095,.255);
    const swing=full*keep*follow;
    // Keep the wrist within a shoulder's reach, including a low cast.
    aim.set(this.dx,0,this.dz).applyQuaternion(inv.copy(camera.quaternion).invert());
    // Cast across the body on a left turn without taking the elbow
    // to the other shoulder. Tuck the wind-up in on a narrow screen.
    const side=Math.min(.16,.36*aim.x/(1-16*Math.min(aim.x,0)));
    const x=.039+side;
    const y=(this.unit.role==='tonino' ? .092 : .054)+clamp(.14*aim.y,-.08,.044);
    center.copy(eye.position).negate().applyQuaternion(inv.copy(eye.quaternion).invert());
    center.multiplyScalar(1-drive-lift);
    const windX=.045+.162*smoothstep(eye.aspect,.92,1.80);
    center.addScaledVector(point.set(windX,-.015-.042*low,-.268-.019*low),lift);
    center.addScaledVector(point.set(x,y,-.422),drive);
    if (this.bridge) aim.copy(center);
    const collect=s || this.spent ? reset*(1-this.returning) : this.collect*keep;
    center.x+=swing*(-.061+.022*down-.75*Math.min(0,side))+.038*collect;
    center.y-=swing*((.17*follow-.052)+.326*down)+.405*collect;
    center.z+=swing*(-.078+.112*down)+.034*collect;
    // The wrist turns after the shoulder commits, then continues past
    // release as the empty hand drops out of view.
    const yaw=.18*lift-def.yaw*drive-.18*swing;
    const bias=def===throws.stone ? .115 : def===throws.grenade ? .395 : .34;
    const rollOut=.33*lift+(bias+1.37*(.039-x))*drive+.185*swing;
    turn.setFromAxisAngle(yAxis,yaw)
      .premultiply(temp.setFromAxisAngle(zAxis,rollOut))
      .premultiply(temp.setFromAxisAngle(xAxis,-.210*drive-.18*swing));
    motion.position.copy(center).applyQuaternion(eye.quaternion).add(eye.position);
    motion.quaternion.copy(eye.quaternion).multiply(turn).multiply(inv);
    // Roll over the pads before the prop leaves the palm. The pebble
    // sits deeper, under the curled index, than either larger prop.
    const roll=keep*this.roll, pad=def===throws.stone ? -.009 : -.002;
    const spread=.84*roll+.16*keep*smoothstep(age,0,.025)-.19*keep*smoothstep(age,.045,.18);
    weapon.position.set(.002*roll,0,pad*roll);
    if (spread>0) {
      this.pose=fingers(part.gloves.geometry,def);
      open(this.pose,spread,age,keep,this.roll);
      // Turn along the actual elbow-to-wrist line. The cuff follows the
      // wrist without translating the sleeve or shortening the fingers.
      const {wrist,axis}=this.pose;
      const twist=(def===throws.stone ? .69 : .61)*smoothstep(age,0,.055);
      const pronate=full*(.25*roll+keep*(twist-.20*smoothstep(age,.078,.21)));
      temp.setFromAxisAngle(axis,pronate);
      point.copy(wrist).applyQuaternion(temp).negate().add(wrist).applyQuaternion(motion.quaternion);
      motion.position.add(point);
      motion.quaternion.multiply(temp);
      if (this.bridge) aim.add(point.applyQuaternion(inv));
    }

    weapon.visible=(!s && !this.spent) || this.bridge || (age>=.29 && this.unit.has(def.slot));
    if (!this.bridge) return;
    // Carry the point of release forward along the forearm, then let
    // the actual interpolated projectile take over. Both positions
    // and velocities match at the handoff, even on a shallow throw.
    const obj=s.object3d,k=smoothstep(age,.018,this.join);
    inv.copy(camera.quaternion).invert();
    point.copy(obj.position).sub(camera.position).applyQuaternion(inv);
    const flight=8*age;
    aim.x-=.039*(1-Math.exp(-age/.012));
    aim.y+=.45*flight;
    aim.z-=flight;
    const range=MathUtils.lerp(aim.length(),point.length(),k);
    point.lerp(aim,1-k);
    // A sudden turn can put the projectile on the other side of the
    // camera. Keep the flight around the eye, clear of the casting hand.
    const depth=point.length();
    if (depth<.9*range) point.setLength(MathUtils.lerp(range,depth,smoothstep(depth,.68*range,.9*range)));
    const scale=1.38/Math.max(1.38,-point.z);
    point.multiplyScalar(scale).applyQuaternion(eye.quaternion).add(eye.position);
    temp.copy(motion.quaternion).invert();
    weapon.position.copy(point).sub(motion.position).applyQuaternion(temp);
    turn.copy(temp).multiply(eye.quaternion).multiply(inv).multiply(obj.quaternion);
    if (def===throws.cigarettes) turn.multiply(paper);
    const dist=weapon.position.length();
    const leave=.002+.175*(1-Math.exp(-age*30));
    const radius=point.set(leave,0,pad).length();
    temp.setFromUnitVectors(point.normalize(),weapon.position.normalize());
    // First roll past the fingertips. Even looking straight down, the
    // far corner of the pack must clear before the flight changes direction.
    const clear=smoothstep(dist,.042,.084)*smoothstep(age,.008,.025);
    const openPalm=Math.max(smoothstep(age,.023,Math.min(this.join,.048)),clear);
    inv.identity().slerp(temp,openPalm);
    weapon.position.copy(point).applyQuaternion(inv).multiplyScalar(radius+(dist-radius)*openPalm);
    weapon.quaternion.identity().slerp(turn,k*openPalm);
    weapon.scale.setScalar(1).lerp(def.size,k*openPalm).multiplyScalar(scale);
  }

  restore(part) {
    if (part!==this.part) return;
    if (this.pose) open(this.pose,0);
    this.pose=this.part=null;
    const {motion,weapon}=part;
    motion.position.setScalar(0);
    motion.quaternion.identity();
    weapon.position.setScalar(0);
    weapon.quaternion.identity();
    weapon.scale.setScalar(1);
    weapon.visible=true;
  }
}
