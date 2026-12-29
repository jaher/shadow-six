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

// The small one-handed bakes are rigid. Only move the digits, never the
// cut wrist or the sleeve. Their rest x separates the thumb even on the
// pebble where the pads meet. Keep the original bytes for the next paint.
const poses = new WeakMap();
function fingers(g,def) {
  if (poses.has(g)) return poses.get(g);
  const { position:p, normal:n, cloth } = g.attributes;
  const stone=def===throws.stone;
  let count=0;
  while (count<p.count && cloth.getW(count)===0) ++count;
  const stride=n.data?.stride || n.itemSize;
  const pos=p.array.slice(0,3*count), normal=n.array.slice(0,stride*count);
  const bend=new Float32Array(3*count);
  for (let i=0,j=0;i<count;i++,j+=3) {
    const side=cloth.getX(i), thumb=side>-523;
    const web=thumb ? smoothstep(side,-523,stone ? -505 : -495) : 1-smoothstep(side,-544,-523);
    const depth=def.hinge, x=pos[j];
    const hinge=thumb ? -32 : def===throws.grenade ? -29 : -17;
    const a=thumb ? (stone ? -.39 : -.47) : stone ? .52 : .428;
    bend[j]=hinge;
    bend[j+1]=thumb ? -depth-10 : depth;
    bend[j+2]=a*web*smoothstep(x,hinge-12,hinge+(stone ? 24 : 42));
  }
  const pose={p,n,pos,normal,bend,stride};
  poses.set(g,pose);
  return pose;
}

function open({p,n,pos,normal,bend,stride},amount) {
  if (amount===0) {
    p.array.set(pos);
    n.array.set(normal);
  } else {
    for (let j=0,k=n.offset||0;j<pos.length;j+=3,k+=stride) {
      const angle=bend[j+2]*amount;
      if (!angle) continue;
      const x=pos[j]-bend[j], z=pos[j+2]-bend[j+1];
      const c=Math.cos(angle), s=Math.sin(angle);
      p.array[j]=bend[j]+c*x-s*z;
      p.array[j+2]=bend[j+1]+s*x+c*z;
      n.array[k]=c*normal[k]-s*normal[k+2];
      n.array[k+2]=s*normal[k]+c*normal[k+2];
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
        this.previous=latest(u,def);
        const target=u.currentActionTarget;
        const dx=target.x-u.x,dz=target.z-u.z,d=Math.hypot(dx,dz)||1;
        this.toX=dx/d;
        this.toZ=dz/d;
      }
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
    if (this.masked || !o?.visible || this.age>=this.join || arm!==this.arm ||
        arm.held!==this.def.item || arm.eye<.995 || arm.raise<.98) return;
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
    const x=.039+clamp(.36*aim.x,-.16,.16);
    const y=(this.unit.role==='tonino' ? .092 : .054)+clamp(.14*aim.y,-.08,.044);
    center.copy(eye.position).negate().applyQuaternion(inv.copy(eye.quaternion).invert());
    center.multiplyScalar(1-drive-lift);
    center.addScaledVector(point.set(.207,-.015-.042*low,-.268-.019*low),lift);
    center.addScaledVector(point.set(x,y,-.422),drive);
    if (this.bridge) aim.copy(center);
    const collect=s || this.spent ? reset*(1-this.returning) : this.collect*keep;
    center.x+=swing*(-.082+.036*down)+.038*collect;
    center.y-=swing*((.17*follow-.052)+.326*down)+.405*collect;
    center.z+=swing*(-.078+.112*down)+.034*collect;
    // The wrist turns after the shoulder commits, then continues past
    // release as the empty hand drops out of view.
    const yaw=.18*lift-def.yaw*drive-.18*swing;
    turn.setFromAxisAngle(yAxis,yaw)
      .premultiply(temp.setFromAxisAngle(zAxis,.33*lift-.16*drive-.26*swing))
      .premultiply(temp.setFromAxisAngle(xAxis,.04*drive-.22*swing));
    motion.position.copy(center).applyQuaternion(eye.quaternion).add(eye.position);
    motion.quaternion.copy(eye.quaternion).multiply(turn).multiply(inv);
    // Roll over the pads before the prop leaves the palm. The pebble
    // sits deeper, under the curled index, than either larger prop.
    const roll=keep*this.roll, pad=def===throws.stone ? -.009 : -.002;
    const spread=.84*roll+.16*keep*smoothstep(age,0,.025)-.19*keep*smoothstep(age,.045,.18);
    weapon.position.set(.002*roll,0,pad*roll);
    if (spread>0) {
      this.pose=fingers(part.gloves.geometry,def);
      open(this.pose,spread);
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
    point.lerp(aim,1-k);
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
    const openPalm=Math.max(smoothstep(age,.023,Math.min(this.join,.048)),smoothstep(dist,.08,.16));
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
