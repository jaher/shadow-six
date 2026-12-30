// A charge has exactly one owner. Sample the task before the camera sweep,
// then match the visible parcel to the transform the simulation hands over.
// Nothing in this module advances, cancels or creates an order.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { DECOY_PALM, decoyPose, decoyTransfer } from './eye-decoy.js';
import { liftAge } from '../art/trap-stroke.js';
import { TRAP_CONTACT, trapTransfer, trapPose, lowerTrap } from './eye-trap.js';
import { chargeProp } from '../art/unit-anim-map.js';
import { placementPose, placementEye } from './eye-placement.js';

const { smoothstep: ease, lerp, clamp } = MathUtils;
const up = new Vector3(0,1,0);
const chargeCentre = new Vector3(0,-.01,.05);
const turn = new Quaternion().setFromAxisAngle(up,Math.PI);
const right = new Vector3(1,0,0), work = new Vector3();
const ray = new Vector3(), end = new Vector3(), inverse = new Quaternion();
const spot = () => ({ position: new Vector3(), quaternion: new Quaternion() });

// Ramp the turn in and out over a fifth of the stroke. A short
// smoothstep alone swung the lens through more than seven degrees
// in a single tick when reaching down from a skyward view.
function bow(t) {
  const u=clamp(t/.85,0,1);
  if (u<.2) return u*u/.32;
  if (u>.8) return 1-(1-u)*(1-u)/.32;
  return (u-.1)/.8;
}

// An early cancel next to an older charge is not a handoff. Key the
// synchronous event to the actual timed task, not to a map coordinate.
const releases = new WeakMap();
export function recordPlant({unit,bomb}) {
  if (unit?.currentAction && bomb) releases.set(unit.currentAction,{bomb,at:unit.world.time});
}

export class PlantGesture {
  constructor() {
    this.pose = spot();
    this.contact = spot();
    this.goal = new Vector3();
    this.withdraw = new Vector3();
    this.clear();
  }
  clear() {
    this.reversal = null;
    this.drag = this.slide = this.reel = this.phase = 0;
    this.record = this.task = this.bomb = this.item = null;
    this.pick = this.passed = false;
    this.bend = this.touch = this.open = this.away = 0;
    this.low = this.workPitch = 0;
    this.done = this.stowing = false;
  }

  sample(arm) {
    const u = arm.unit;
    if (!u || !arm.eye || !u.alive || u.downed || u.captured || u.vehicle || u.carrying || u.pendingTransport ||
        u._climb || u._ladder || u.buried || u.model?.overlay) {
      this.clear();
      return;
    }
    const task = u.currentAction, id = u.currentActionId;
    const now = arm.poseTime ?? u.world?.time ?? 0;
    const rec = decoyTransfer(u) || trapTransfer(u);
    const trap = rec?.item === 'trap';
    const item = rec?.item || (task && chargeProp(id, u.currentActionTarget));
    // In a bunker, the route, kneel and retreat are one long task. Use
    // only its hand interval, even if the save resumed halfway through.
    const local = item ? task.t - (task.handStart ?? 0) : -1;
    const duration = task?.handDuration ?? task?.dur;
    if (item && local >= 0 && local < duration - 1e-9 &&
        (trap ? trapPose(this.pose,u,rec.entity) : rec ? decoyPose(this.pose,u,rec.entity)
           : placementPose(this.pose,u,id,u.currentActionTarget))) {
      if (this.task !== task) {
        // J or Q and H can follow one another on successive ticks. The view
        // and fingers may already be at the device, even if the transfer
        // itself fell between two draws. Keep the pose while reversing.
        const reverse = rec && rec.item===this.item && this.record?.passed && rec.pick !== this.pick &&
          (!rec.pick || this.record.entity === rec.entity);
        const start = reverse && {
          bend:this.bend, open:this.open, away:this.away,
          reel:this.done ? this.reel : 1,
          touch:this.touch*(1-ease(this.away,.28,1))
        };
        this.clear();
        this.reversal = start;
        this.record = rec;
        const pick = rec ? rec.pick : id === 'takeCharge';
        const bomb = pick ? rec?.entity || u.currentActionTarget : null;
        // Either short end can lead. Bias the ambiguous broadside case
        // towards the same end on the way back, even with a small orbit.
        // Radio and trap face forward in the grip. The charge sits across it.
        const arc = rec ? Math.PI + 2*Math.atan2(this.pose.quaternion.y,this.pose.quaternion.w) - arm.yaw
          : Math.PI - (pick ? bomb.heading : u.heading) - arm.yaw;
        const side = Math.cos(arc);
        this.flip = pick && bomb === this.previous && Math.abs(side) < .22
          ? this.previousFlip : side < -.035;
        const angle = arc + (this.flip ? Math.PI : 0);
        this.angle = Math.atan2(Math.sin(angle),Math.cos(angle));
        this.item = item;
        this.pick = pick;
        this.task = task;
        this.bomb = bomb;
      }
      const lag = Math.max(0,(u.world?.time ?? now) - now);
      this.poseAt(clamp((local-lag)/duration,0,1),0);
    } else if (this.item) {
      // Keep the outgoing hands until they are out of frame. Another
      // order may already be running as ownership changes.
      if (!this.done) {
        this.done = true;
        this.returned = now;
        this.lastBend = this.bend;
        this.lastTouch = this.touch;
        this.lastOpen = this.open;
        this.lastAway = this.away;
        this.lastPhase = this.phase;
        if (this.record) {
          this.passed = this.record.passed;
          if (this.passed) {
            this.bomb = this.previous = this.record.entity;
            this.previousFlip = this.flip;
            this.returned = this.record.at;
          }
        } else if (!this.pick) {
          const event = releases.get(this.task);
          if (event) {
            this.bomb = this.previous = event.bomb;
            this.previousFlip = this.flip;
            this.returned = event.at;
          }
          this.passed = !!this.bomb;
        } else {
          this.passed = !!this.bomb?.taken;
        }
      }
      const elapsed = this.record?.press ? liftAge(this.record,now) : Math.max(0, now-this.returned);
      const release = this.passed && !this.pick;
      const transfer = this.record && this.pick && this.passed;
      const lifting = transfer && this.item==='trap';
      const lead = lifting ? .17*this.drag+.225*this.slide : 0;
      const span = release ? .67 : lifting ? .83+lead : transfer ? .76 : .32;
      // Finish lowering before clearing the end selection. Otherwise
      // a broadside pickup can flip the dial 180° on its last frame.
      this.stowing = elapsed >= span;
      if (this.stowing && arm.held !== this.item) return this.clear();
      if (release) {
        this.poseAt(1,elapsed);
      } else if (lifting) {
        // A pinned camera leaves a final stretch across the ground.
        // Pull the near spring in before the second hand closes.
        this.reel = lead ? 1-ease(elapsed,Math.min(.024,.25*lead),lead) : 0;
        this.bend = 1-ease(elapsed,.165+lead,span-.04);
        this.touch = 1-ease(elapsed,.178+lead,span-.064);
        this.open = TRAP_CONTACT*(1-ease(elapsed,lead,lead+.222));
        this.away = 0;
      } else if (transfer) {
        this.bend = 1-ease(elapsed,.133,.692);
        this.touch = 1-ease(elapsed,.205,.625);
        this.open = .915*(1-ease(elapsed,0,.222));
        this.away = 0;
      } else if (this.pick && this.passed && this.task.t >= (this.task.handStart ?? 0) + (this.task.handDuration ?? this.task.dur) - 1e-9) {
        this.poseAt(1+elapsed/(this.task.handDuration ?? this.task.dur),0);
      } else {
        const k = 1-ease(elapsed,0,span);
        this.phase = this.lastPhase*k;
        this.bend = this.lastBend*k;
        this.touch = this.lastTouch*k;
        this.open = lerp(this.pick && !this.passed ? 1 : 0,this.lastOpen,k);
        this.away = lerp(this.pick && !this.passed ? 1 : 0,this.lastAway,k);
      }
    }
  }
  poseAt(s, elapsed) {
    this.phase = s;
    if (this.record) {
      const from = this.reversal;
      // The world owns a device right up to the pickup tick. Curl
      // around it here, finish the grasp before lifting on recovery.
      if (this.pick && this.item==='trap') {
        this.bend = lerp(from?.bend ?? 0,1,bow(s));
        this.touch = lerp(from?.touch ?? 0,1,ease(s,.03,.655));
        this.away = (from?.away ?? 1)*(1-ease(s,.12,.670));
        this.open = lerp(1,TRAP_CONTACT,ease(s,.670,1));
      } else if (this.pick) {
        this.bend = lerp(from?.bend ?? 0,1,bow(s));
        this.touch = lerp(from?.touch ?? 0,1,ease(s,.03,.61));
        const clear = from?.away ?? 1;
        // Even an immediate reversal carries some momentum outwards
        // as the weight transfers to the ground. Breathe through the
        // change of direction before closing on the same case again.
        const lift = .087*(1-clear)*ease(s,0,.24);
        this.away = (clear+lift)*(1-ease(s,.16,.68));
        this.open = lerp(from?.open ?? 1,.915,ease(s,from ? .21 : .59,1));
      } else {
        this.bend = lerp(from?.bend ?? 0,1,ease(s,.03,.76))*(1-ease(elapsed,.08,.67));
        this.touch = lerp(from?.touch ?? 0,1,ease(s,.18,.69));
        this.open = (from?.open ?? 0)*(1-ease(s,0,.31)) + ease(s,.65,.985);
        this.away = ease(elapsed,0,.32);
      }
    } else if (this.pick) {
      this.bend = ease(s,0,.48)*(1-ease(s,.62,1.18));
      this.touch = ease(s,.04,.42)*(1-ease(s,.67,1.18));
      this.open = 1-ease(s,.5,.685);
      this.away = 1-ease(s,.205,.486);
    } else {
      this.bend = ease(s,.055,.85)*(1-ease(elapsed,.08,.67));
      this.touch = ease(s,.30,.87);
      this.open = ease(s,.715,.98);
      this.away = ease(elapsed,0,.287);
    }
  }
  get carrying() {
    return this.pick ? (this.record ? this.passed : !!this.bomb?.taken) : !(this.done && this.passed);
  }
  get visible() {
    return this.item && !this.stowing && !(this.done && this.passed && !this.pick && this.away===1);
  }

  // Keep the original orbit. Step back from the mark at high incidence
  // instead of whipping the view 180° when the order is behind the player.
  lower(lens, arm, root, pitch, low, reach) {
    if (this.item==='trap') return lowerTrap(this,lens,arm,root,pitch,low,reach);
    const k = this.bend * ease(arm.eye,.58,1);
    const p = this.pose.position;
    this.yaw = arm.yaw + this.angle*.58*k;
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    const a = lerp(.204,.244,low);
    const x = p.x + sx*a - root.x, z = p.z + sz*a - root.z;
    const d = Math.max(.001,Math.hypot(x,z));
    const scale = Math.min(1,reach/d);
    const y = (root.y ?? 0) + lerp(.602,.46,low);
    this.low = low;
    this.goal.set(root.x+x*scale,y,root.z+z*scale);
    lens.lerp(this.goal,k);
    this.workPitch = Math.atan2(y-p.y-.122, a);
    return lerp(pitch, this.workPitch, k);
  }
  seat(eye, camera, part) {
    const centre = this.record ? DECOY_PALM : chargeCentre;
    const c = placementEye(this.contact,camera,this.pose,!this.record);
    if (this.record) c.position.add(centre);
    const k = this.touch;
    if (this.flip) {
      c.position.sub(centre).applyQuaternion(turn).add(centre);
      c.quaternion.premultiply(turn);
      part.weapon.quaternion.copy(turn);
      part.weapon.position.z=centre.z*2;
    }
    // A camera lerp swings straight through the package. Blend the ray
    // to the palm separately from the turn of the wrists around it.
    ray.subVectors(centre,eye.position).applyQuaternion(inverse.copy(eye.quaternion).invert());
    end.subVectors(centre,c.position).applyQuaternion(inverse.copy(c.quaternion).invert());
    // The eye may still be on the opposite side of the mark.
    // Approach with the wrist angle and reach of the lowered pose.
    // Restore the measured endpoint before the fingers release.
    const path = 1-k*k*k*k;
    if (path) {
      const pitch = Math.asin(clamp(camera.matrixWorld.elements[9],-1,1));
      c.quaternion.multiply(inverse.setFromAxisAngle(right,path*(pitch-this.workPitch)));
      end.lerp(work.set(0,-.073,lerp(-.48,-.415,this.low)),path);
    }
    ray.lerp(end,k);
    ray.y += .18*k*(1-k);
    eye.quaternion.slerp(c.quaternion,k);
    eye.position.copy(centre).sub(ray.applyQuaternion(eye.quaternion));
    // Descend only while the palms are braced on the short ends.
    // The reverse stroke closes the hands before the weight comes up.
    eye.position.y -= .080*ease(k,.05,.77)*(1-ease(this.open,.61,.915));
    part.palms.set(ease(k,.05,.74),this.open,this.away);
    part.weapon.visible = this.carrying;
  }
}

// With the head only 305 mm off the ground, the standing carry would
// sink through the floor during the draw and the return. Tuck the
// elbows and bring the whole parcel closer until the actual reach
// takes over. Match the idle and stowed pose on both sides of the task.
export function braceParcel(eye,part,arm) {
  const low=arm.prone || 0;
  if (!low) return;
  const task = arm.plant?.item === arm.held ? arm.plant : null;
  const reach = task?.touch || 0, look = arm.eyePitch || 0;
  const bend = task?.bend || 0, fold = arm.guard || 0;
  const tuck = low*(1-ease(reach,.225,.75));
  const hold = low*(1-bend)*(1-ease(reach,.75,1));
  const down = 1-arm.raise;
  // Bring the aerial in from the right. Bend the elbow just enough
  // to keep the back of the sleeve well outside the lens.
  const elbow = .65-.185*ease(look,.15,.55)*ease(down,.055,.26);
  part.palms.x = Math.max(part.palms.x, low*ease(elbow,.05,.74));
  const extend = ease(reach,.02,.24);
  const side = lerp(.055,.16,extend)*ease(look,.27,.80);
  // Fold the receiver in centrally during a low draw. Let the
  // elbow swing out before bringing the aerial into view.
  const radio=arm.held==='decoy';
  ray.set((radio ? .028 : .333)*down-side,
    (radio ? .079 : .14)+(radio ? .244 : .27)*down,radio ? .088 : .155).applyQuaternion(eye.quaternion);
  eye.position.addScaledVector(ray,-tuck);

  // Let the player look down past the parcel. At a steep angle
  // bring the package toward the chest as in the ordinary wall pose.
  const near = lerp(.078,.128,ease(reach,.02,.15))*ease(look,1,1.45);
  const draw = lerp(.056,.023,extend)*ease(look,.42,1.17);
  eye.rotateX(-Math.max(0,look-.12)*hold+near*(1-fold)*tuck);
  const reachBack = (task?.away || 0)*hold*ease(-look,.3,1.05);
  eye.translateY(-(radio ? .030 : .042)*fold*tuck-.15*reachBack);
  // Leave room for the cuff during the crouch. This term vanishes
  // when either stance settles and never changes the contact pose.
  const crouch = .345*(1-low)*ease(look,.5,1.3);
  eye.translateZ(-draw*hold-(.016*fold+crouch)*tuck);
  // At steep pitch slide the load back along the ground under the
  // gaze, keeping the aerial to one side. Do not sink the sleeves
  // by moving vertically through the view plane.
  const slide = hold*ease(look,.65,1.4)*(1-ease(down,.05,1))*(1-.34*fold);
  if (slide) {
    const pitch = lerp(look,task?.workPitch ?? look,bend);
    const travel = slide*lerp(.29,.245,extend);
    ray.set(-slide*lerp(.168,.212,extend)*ease(look,.7,1.32),travel*Math.sin(pitch),-travel*Math.cos(pitch));
    eye.position.add(ray.applyQuaternion(eye.quaternion));
  }
  if (radio) {
    // Pass the aerial to the right of the lens on a steep look down.
    // Empty palms reach around the opposite side before taking the load.
    // Both corrections vanish as the load lands and the grip seats.
    const empty = task?.away || 0;
    const carry = tuck*(1-ease(empty,0,.45));
    const steep = ease(look,.32,1.11);
    const out = .125*steep+.253*down*Math.max(fold,steep);
    eye.translateX(-carry*out + .72*empty*tuck*ease(-look,.32,1));
    eye.translateZ(.019*carry*steep-.04*empty*tuck);
  }
}
