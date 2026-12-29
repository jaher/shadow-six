// The weapon and its seated grip form a single rigid part. Only the
// syringe thumb follows the separate moving disc. All transforms belong
// to this pane and are undone even if a render is interrupted.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { setSyringeFill, SYRINGE, TIP_Z } from '../art/syringe-prop.js';
import { CONFIG } from '../config.js';
import { eyeContact } from './eye-contact.js';

const { clamp, smoothstep } = MathUtils;
const mm = .001;
const thumbFit = new WeakMap();
const bladeFit = new WeakMap();
const lean = new WeakMap();

// Coordinates in the shipped syringe grip are millimetres. Below the
// flange only the thumb extends behind z = -18. Retain the original rest
// coordinates for the skin, nail and cuticle shaders on this moving pad.
function thumbRows(g) {
  const {position:p, normal:n} = g.attributes;
  const rows = [];
  for (let i=0; i<p.count; ++i) {
    const y=p.getY(i), z=p.getZ(i);
    if (z>=-18) continue;
    const w=smoothstep(-z,18,32);
    const tip=w*smoothstep(-z-.30*(y+30),20,65);
    rows.push({i,y,z,ny:n.getY(i),nz:n.getZ(i),base:w-tip,tip});
  }
  return {p,n,rows,k:0};
}

function changed(attr,rows) {
  const data=attr.isInterleavedBufferAttribute ? attr.data : attr;
  const stride=data.stride || attr.itemSize;
  data.clearUpdateRanges();
  data.addUpdateRange(rows[0].i*stride,(1+rows[rows.length-1].i-rows[0].i)*stride);
  data.needsUpdate=true;
}

// Solve in the thumb's flexion plane. The arc bows away from the palm;
// a linear translation leaves the knuckle inside the first finger.
// Bind the proximal link at (y,z)=(-31,-6), the bend at (-32,-49)
// and the pad against the 9.5 mm radius thumb disc at (-8.4,-74.5).
function plunger(part,k) {
  setSyringeFill(part.weapon,1-k);
  const g=part.gloves?.geometry;
  if (!g) return;
  let fit=thumbFit.get(g);
  if (!fit && k) thumbFit.set(g,fit=thumbRows(g));
  if (!fit || fit.k===k) return;
  const {p,n,rows}=fit;
  fit.k=k;
  if (!rows.length) return;
  // Roll the pad onto the disc as it moves towards the flange. Stop
  // just short of the nickel, including the arc between end poses.
  const yTip=-8.4+.48*k, zTip=-74.5+(SYRINGE.travel/mm+1.02)*k;
  const y=yTip+31, z=zTip+6, span=Math.hypot(y,z);
  const a2=1+43*43, b2=23.6**2+25.5**2;
  const along=(span*span+a2-b2)/(2*span);
  const bow=Math.sqrt(Math.max(0,a2-along*along));
  const by=(y*along+z*bow)/span, bz=(z*along-y*bow)/span;
  const a=Math.atan2(by,-bz)-Math.atan2(-1,43);
  const b=Math.atan2(y-by,bz-z)-Math.atan2(23.6,25.5);
  const ca=Math.cos(a), sa=Math.sin(a), cb=Math.cos(b), sb=Math.sin(b);
  for (const row of rows) {
    const {i,y,z,base,tip,ny,nz}=row;
    const stay=1-base-tip;
    const yy=stay*y + base*(-31+ca*(y+31)-sa*(z+6)) + tip*(yTip+cb*(y+8.4)-sb*(z+74.5));
    const zz=stay*z + base*(-6+sa*(y+31)+ca*(z+6)) + tip*(zTip+sb*(y+8.4)+cb*(z+74.5));
    p.setY(i,k ? yy : y);
    p.setZ(i,k ? zz : z);
    const c=stay+ca*base+cb*tip, s=sa*base+sb*tip, d=Math.hypot(c,s);
    n.setY(i,k ? (ny*c-nz*s)/d : ny);
    n.setZ(i,k ? (ny*s+nz*c)/d : nz);
  }
  changed(p,rows);
  changed(n,rows);
}

// The local steel is drawn over the world, in a separate depth buffer.
// Hide only the inserted length. The physical socket stays on its axis
// and the visible edge tracks the skin, never across the face.
function needle(weapon,depth) {
  const shaft=weapon.getObjectByName('syringe_needle');
  const bevel=weapon.getObjectByName('syringe_bevel');
  const tip=3*mm, stem=SYRINGE.needle-tip;
  const exposed=stem-Math.max(0,depth-tip);
  shaft.scale.z=exposed/stem;
  shaft.position.z=TIP_Z-SYRINGE.needle+exposed*.5;
  bevel.scale.z=Math.max(0,1-depth/tip);
  bevel.position.z=TIP_Z-tip+.5*tip*bevel.scale.z;
  bevel.visible=depth<tip;
}

const edge = 260*mm;

// Only close the final tapered rings where the point is behind the
// uniform. Their common plane is the visible edge. Tangential metal,
// the guard, the handle and the fingers stay exactly where they were.
function blade(weapon,depth) {
  const g=weapon?.geometry;
  if (!g) return;
  let rows=bladeFit.get(g);
  const p=g.attributes.position;
  if (!rows && depth>0) {
    rows=[];
    for (let i=0; i<p.count; i++) if (p.getZ(i)>.152) rows.push({i,z:p.getZ(i)});
    bladeFit.set(g,rows);
  }
  if (!rows?.length || depth===rows.depth) return;
  rows.depth=depth;
  for (const {i,z} of rows) p.setZ(i,Math.min(z,edge-depth));
  changed(p,rows);
}

function alpha(arm) {
  if (Number.isFinite(arm.alpha)) return arm.alpha;
  const lag=arm.unit.world?.time-arm.poseTime;
  return Number.isFinite(lag) ? clamp(1-lag/CONFIG.sim.dt,0,1) : 1;
}

function eligible(arm) {
  const u=arm?.unit;
  return arm?.eye && u?.alive && !u.captured && !u.downed && !u.removed &&
    !u.vehicle && !u._ladder && !u._climb && !u.carrying &&
    !u.buried && !u.pendingTransport && !u.model?.overlay;
}

export function inStrike(arm) {
  const id=arm.unit.currentActionId;
  return id==='knife' || id==='syringe' || lean.has(arm);
}

// Eye only. Keep the input angles, unit and world completely untouched.
// The held front pose pulls the victim close enough that his tunic is
// *behind* the usual 205 mm lens lead. Lean back, or sight around the
// shoulder on a rear approach. Use the pose clock, not the prior frame's
// moving head, so repeated draws and interrupted releases stay stable.
export function strikeView(arm,lens,root,pitch,room=.62) {
  arm.contactYaw=null;
  if (!eligible(arm) || arm.eye<=.77) {
    lean.delete(arm);
    return pitch;
  }
  const u=arm.unit, id=u.currentActionId;
  const time=arm.poseTime ?? u.world?.time;
  const c=(id==='syringe'||id==='knife') && eyeContact(u,alpha(arm));
  let save=lean.get(arm);
  if (!c || c.blocked) {
    // An alarm, an interrupted injection or a different killer can
    // end the task before the usual back-out. Keep those frames smooth.
    if (!save) return pitch;
    const t=time-save.at;
    if (save.actor!==u || !(t>=0 && t<.24)) {
      lean.delete(arm);
      return pitch;
    }
    // A short reverse grip completes before the lens straightens. Keep
    // its exact release velocity across the last simulation tick.
    const tail=save.tail ? (1-smoothstep(save.t+t,save.begin,save.end))/save.tail : 1-smoothstep(t,0,.24);
    const k=tail*smoothstep(arm.eye,.77,.99);
    lens.x+=save.x*k;
    lens.z+=save.z*k;
    const d=Math.hypot(lens.x-root.x,lens.z-root.z);
    if (d>room) {
      lens.x=root.x+(lens.x-root.x)*room/d;
      lens.z=root.z+(lens.z-root.z)*room/d;
    }
    lens.y+=save.y*k;
    arm.contactYaw=arm.yaw+save.turn*k;
    return pitch+save.pitch*k;
  }
  if (!save || save.task!==u.currentAction) {
    save={actor:u,task:u.currentAction,low:c.target.animal || c.target.soldierType==='dog' ||
      (!c.target.alive ? false : c.target.stance==='crawl'||c.target.ko)};
    lean.set(arm,save);
  }
  save.at=NaN;
  const plan=c.pair?.plan;
  const shot=id==='syringe', back=c.side==='behind';
  const t=c.t;
  const s=arm.unit.world?.game?.hud?.kit?.reducedMotion;
  const posed=!!c.target.model?.real?.inner?.bones?.neck_01;
  const enter=Math.min(shot ? .36 : .42,c.touch-.015);
  const begin=c.hit+(shot && posed && plan ? .275 : .025);
  const end=begin+(shot ? .425 : .44);
  const unwind=smoothstep(t,begin,end);
  const ease=smoothstep(t,0,enter)*(1-unwind);
  if (!ease) return pitch;
  const yaw=-Math.PI/2-(plan?.to?.h ?? u.heading), diff=yaw-arm.yaw;
  // The last sideways step can turn him by 70 degrees. Admit only a
  // view already following this encounter, measured before that turn.
  const approach=plan ? -Math.PI/2-Math.atan2(plan.v.z-plan.from.z,plan.v.x-plan.from.x) : yaw;
  const start=approach-arm.yaw;
  const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
  const follow=1-smoothstep(Math.abs(Math.atan2(Math.sin(start),Math.cos(start))),.50,1.01);
  const k=ease*smoothstep(arm.eye,.77,.99)*follow*(1-smoothstep(Math.abs(pitch-.20),.53,1.15));
  if (!k) return pitch;
  const low=save.low;
  // The cap overhang obscures the image from directly above. Keep
  // oblique approaches within the old turn budget and ease around
  // that overhang only when the player already faces the encounter.
  const profile=back && !low && !s && posed;
  const side=profile ? 1-smoothstep(Math.abs(turn),.26,.93) : 0;
  const right=low ? .105 : shot ? .20+.155*side : back ? .225+.150*side : .095;
  const advance=low ? .060 : shot ? .019+.185*side : back ? .105+.198*side : -.165;
  const fit=clamp(room/Math.hypot(right,advance),0,1);
  const sin=Math.sin(yaw), cos=Math.cos(yaw);
  const bias=low ? 0 : shot ? .23+.410*side : back ? .54+.370*side : -.136;
  const limit=s ? .26 : 1.21;
  save.turn=k*clamp(turn+fit*bias,-limit,limit);
  const height=lens.y-root.y;
  const bind=low ? .79 : shot ? .12 : (back ? .14 : .65)+.64*clamp(height-1.6,0,.19);
  save.pitch=k*(MathUtils.lerp(bind,shot ? -.079 : .194,side*fit)-pitch);
  // The peak derivative of the cubic ease is 1.5. Keep the combined
  // pan and dip below 210 degrees/second even on oblique approaches.
  const angle=Math.hypot(save.turn,save.pitch);
  const budget=2.36*Math.min(enter,end-begin)*k;
  if (angle>budget) {
    save.turn*=budget/angle;
    save.pitch*=budget/angle;
  }
  // If the sideways step asked for more rotation than can be shown
  // before contact, shift the viewing point along the same arc.
  let r=right, a=advance;
  if (profile) {
    const slip=clamp(turn+fit*bias-save.turn/k,0,.87);
    const ca=Math.cos(slip), sa=Math.sin(slip);
    // Rotate around the collar in the paired pose, in metres from
    // the leaning actor. These are optical pivots, never hit points.
    const dx=right-(shot ? .07 : -.04), dz=advance-(shot ? .46 : .50);
    r+=(ca-1)*dx + sa*dz;
    a+=(ca-1)*dz - sa*dx;
    if (shot) {
      // Keep the stock outside the view on the crossing step.
      a-=.125*smoothstep(slip,0,.35);
      r+=.126*smoothstep(turn,.42,.87);
    }
  }
  const x=cos*r-sin*a, z=-sin*r-cos*a;
  save.at=time;
  save.x=k*(root.x+fit*x-lens.x);
  save.z=k*(root.z+fit*z-lens.z);
  save.t=t;
  save.begin=begin;
  save.end=end;
  save.tail=t>c.dur-.086 && t>begin ? 1-unwind : 0;
  // Don't travel along the chord between the standoff and the contact.
  // Rock back while the feet close in, then circle outside the slung
  // rifle before leaning towards the exposed side of the neck. The
  // front takedown tips the helmet towards us just before he falls.
  if (plan && posed && !low) {
    const arc=4*k*(1-ease)*(s ? .4 : 1);
    const dip=shot && !back ? .15*smoothstep(t,c.hit+.12,c.hit+.30)*k : 0;
    // As the guard pushes his hand away, ease off the shoulder in step
    // with the plunger release. Hold the viewing angle until the slung
    // rifle is down. Turning with the hand brings the stock into frame.
    const release=shot && back ? .107*side*(s ? .4 : 1)*smoothstep(t,c.hit+.013,c.hit+.143)*k**5 : 0;
    const pull=.242*arc+dip+release, out=(shot || back ? .071*side : .125)*arc;
    save.x+=sin*pull+cos*out;
    save.z+=cos*pull-sin*out;
    const dx=lens.x+save.x-root.x, dz=lens.z+save.z-root.z;
    const d=Math.hypot(dx,dz);
    if (d>room) {
      save.x=root.x+dx*room/d-lens.x;
      save.z=root.z+dz*room/d-lens.z;
    }
  }
  const dip=low ? .18 : shot ? .032 : back ? .035 : .09;
  const dipSide=profile ? (shot ? .75+.25*side : 1) : 0;
  save.y=-k*MathUtils.lerp(dip,clamp(height-(shot ? 1.475 : 1.535),0,.30),dipSide*fit);
  lens.x+=save.x;
  lens.z+=save.z;
  lens.y+=save.y;
  arm.contactYaw=arm.yaw+save.turn;
  return pitch+save.pitch;
}

const axis = new Vector3(), up = new Vector3(), tip = new Vector3(), target = new Vector3();
const axisTurn = new Quaternion(), roll = new Quaternion(), inv = new Quaternion();

export class EyeStrike {
  constructor() {
    this.actor = this.last = this.record = null;
    this.exit=new Vector3();
    this.surface=new Vector3();
    this.force = 0;
    this.refill = -Infinity;
  }

  // Called once per presentation step. Continue a release across a
  // cancelled order. Do not transfer it to another actor or a replay.
  sample(arm,dt) {
    const unit=arm?.unit, now=arm?.poseTime ?? unit?.world?.time;
    const active=eligible(arm);
    if (!active || this.actor!==unit || this.now>now) {
      this.actor=null;
      this.last=null;
      this.force=0;
      this.refill=-Infinity;
      if (!active) return null;
      this.actor=unit;
    }
    const id=unit.currentActionId;
    const c=(id==='knife' || id==='syringe') && eyeContact(unit,alpha(arm));
    const step=Number.isFinite(now-this.now) ? clamp(now-this.now,0,.18) : clamp(dt,0,.1);
    this.now=now;
    if (c && !c.blocked) {
      this.last=c;
      this.force=1;
      // A missed frame can skip most of the press. Anchor the exchange
      // to the same simulated hit, not to the number of rendered frames.
      this.refill=id==='syringe' && c.press>=1 ? now-(c.t-c.hit) : -Infinity;
    } else {
      this.force=c && this.last?.id!==id ? 0 : Math.max(0,this.force-step/.17);
      if (!this.force) this.last=null;
    }
    return this.last?.id ?? null;
  }

  // At eye=1 both cameras have a vertical half slope of .56. Keep the
  // point on its exact world ray while choosing a reachable depth for the
  // local grip. This also keeps the open sleeve rim behind the near lens
  // or clear of the picture while two close bodies are stepping together.
  seat(arm,part,eye,camera) {
    const c=this.last;
    if (arm.unit!==this.actor) return;
    if (arm.held==='syringe' && Number.isFinite(this.refill)) {
      const age=this.now-this.refill;
      if (age>=.17) {
        this.engaged=part;
        // Lower the empty dose and regrip below the field of view. A
        // newly selected item can still take the hand immediately.
        const down=smoothstep(age,.17,.40)*(1-smoothstep(age,.48,.76));
        plunger(part,age<.44 ? 1 : 0);
        part.motion.position.set(0,-.43*down,0).applyQuaternion(eye.quaternion);
        return;
      }
    }
    if (!c || c.id!==arm.held) return;
    this.engaged=part;
    const injection=c.id==='syringe';
    const strength=smoothstep(this.force,0,1)*smoothstep(arm.raise ?? 1,0,1);
    const loaded=1-smoothstep(arm.guard || 0,.04,.57);
    const k=c.reach*strength*loaded;
    if (injection) plunger(part,c.press);
    if (!k && !c.windup) return;

    inv.copy(camera.quaternion).invert();
    this.surface.copy(c.point);
    if (injection && c.side!=='behind' && c.target.model?.real?.inner?.bones?.neck_01 && Number.isFinite(c.pair?.vis?.last)) {
      // Aim a little above the seam of the open collar on the near side.
      this.surface.y+=.022;
    } else if (c.side==='behind' && c.target.model?.real?.inner?.bones?.neck_01) {
      const posed=Number.isFinite(c.pair?.vis?.last);
      if (posed && !injection) {
        // The physical mark is the frontmost throat sample. Seen in
        // profile it may project beyond the silhouette of a high collar.
        // Start the visible edge one blade width above that fold and
        // follow the same inward line as the paired pose.
        this.surface.addScaledVector(c.normal,-.010);
        // From right behind him a raised mark would instead meet the
        // back of the cap. Fade the lift below its rim.
        const through=axis.copy(c.point).sub(camera.position).normalize().dot(c.normal);
        this.surface.y+=.022*(1-smoothstep(through,.76,.89));
      } else if (posed) {
        // The physical tip lies just under the rear collar. Keep the
        // anatomical point in c.point and use the exposed side only
        // for this oblique view of a paired pose.
        const angle=up.copy(camera.position).sub(c.point).normalize().dot(c.normal);
        // On the dressed mesh include the rolled upper edge of the
        // collar. Winter smocks rise another centimetre above the tunic.
        const outfit=c.target.model.real.inner.info?.outfit;
        const lip=outfit==='winter_smock' ? 14 : outfit ? 4 : 0;
        this.surface.y+=mm*smoothstep(angle,-.16,.14)*(17+lip+8*smoothstep(angle,.33,.56));
      }
    }
    target.copy(this.surface).sub(camera.position).applyQuaternion(inv);
    // Once the grip releases, retract from the contact just shown. Do
    // not drag the point all the way to the floor with the falling man.
    if (this.record!==arm.unit.currentAction || !c.release) {
      this.record=arm.unit.currentAction;
      this.exit.copy(target);
    } else target.copy(this.exit);
    const z=-target.z, sx=target.x/Math.max(.09,z), sy=target.y/Math.max(.09,z);
    // A tall guard's neck can be a quarter-slope above the lens from
    // behind. Keep that mark inside the tracking cone. Start letting go
    // before the tool leaves the field as the player looks away.
    const side=c.side==='behind';
    const high=side ? .32 : .16;
    const shown=smoothstep(z,.09,.23)*(1-smoothstep(Math.abs(sx),side ? .38 : .29,.57))
      *(1-smoothstep(sy,high,high+.19))*smoothstep(sy,-.62,-.40);
    const depth=injection ? clamp(z,.353,.394) : clamp(z,.49,.53);
    target.set(sx*depth,sy*depth,-depth);

    const inSkin=c.hold*strength*loaded*shown;
    const insert=(injection ? 12 : side ? 12 : 34)*mm*inSkin;
    // Over the shoulder, the contact on the far side of the neck is
    // screened by the nearer arc. Hide that length from this view only.
    // At an oblique angle the near cheek covers less of the blade.
    // Measure against the actual ray, not the optical axis. Recede
    // the mask completely as the camera clears the jaw in profile.
    let mask=0;
    if (side && !injection) {
      const hidden=up.copy(c.point).sub(camera.position).normalize().dot(c.normal);
      mask=smoothstep(hidden,.42,.97);
    }
    inv.copy(eye.quaternion).invert();
    if (injection) needle(part.weapon,insert);
    else blade(part.weapon, insert+inSkin*mask*.077);
    const length=(injection ? TIP_Z : edge)-insert;
    tip.set(0,0,length).sub(eye.position).applyQuaternion(inv);
    const back=c.windup*strength*loaded;
    const reach=k*shown;
    // The wrist turns about the handle on the way in. A front approach
    // keeps the blade steeper, the reverse brings it around the shoulder.
    if (injection) axis.set(-.72,-.55,-.44);
    else axis.set(side ? -.77 : -.60,side ? .184 : .36,-.73);
    axis.normalize();
    up.set(0,0,1).applyQuaternion(inv);
    axisTurn.setFromUnitVectors(up,axis);
    // Supinate about the needle, leaving the pad in profile and the
    // wrist in line with the forearm instead of hiding the dose.
    roll.setFromAxisAngle(axis,injection ? (side ? -.31 : -.42) : -.07);
    axisTurn.premultiply(roll);
    const motion=part.motion;
    motion.quaternion.identity().slerp(axisTurn,reach)
      .multiply(roll.setFromAxisAngle(up,back*(injection ? .17 : -.23))).multiply(inv);

    // A short arc leads the hand out of the line of sight on retraction.
    tip.lerp(target,reach);
    tip.x+=back*.060 + .037*reach*(1-reach);
    tip.y+=back*(injection ? .029 : -.043);
    tip.z+=back*.035 - .041*k*(1-shown);
    motion.position.set(0,0,-length).applyQuaternion(motion.quaternion).add(tip)
      .applyQuaternion(eye.quaternion).add(eye.position);
    // Keep a frontal approach in low guard. Rotate about the occupied
    // handle rather than moving the fingers relative to the metal.
    if (!injection && !side) {
      const fold=smoothstep(c.t,0,.16)*(1-smoothstep(c.t,.22,c.touch-.04))*strength;
      up.set(0,1,0);
      motion.quaternion.premultiply(roll.setFromAxisAngle(up,-.357*fold));
      up.set(1,0,0);
      motion.quaternion.premultiply(roll.setFromAxisAngle(up,-.153*fold));
    }
    motion.quaternion.premultiply(eye.quaternion);
  }

  restore(part) {
    if (!part || this.engaged!==part) return;
    this.engaged=null;
    part.motion.position.set(0,0,0);
    part.motion.quaternion.identity();
    if (part.weapon?.name==='syringe') {
      plunger(part,0);
      needle(part.weapon,0);
    } else blade(part.weapon,0);
  }
}
