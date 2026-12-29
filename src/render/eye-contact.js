// The eye rig reads the same strike that the two posed bodies just drew.
// Never pick a target, move a unit or advance an ability here. The unit's
// currentActionTarget outlives many tasks, so require a live task as well.
import { MathUtils, Vector3 } from 'three';
import { CONFIG } from '../config.js';
import { knifeSide } from '../abilities/knife-contact.js';
import { contactMarks } from '../art/knife-kill.js';

const { clamp, smoothstep } = MathUtils;
const contacts = new Set(['knife','syringe','knockoutFist','knockoutClub','knockoutChloroform','handcuff','hanger']);

function pair(world,u,v,id) {
  const list = id==='knife' ? world.knifeKills : id==='syringe' ? world.spyActs : null;
  if (!list) return;
  for (let i=list.length-1; i>=0; --i) {
    const r = list[i];
    if (r.a===u && r.v===v && (id==='knife' || r.kind==='inject')) return r;
  }
}

function position(node,local) {
  if (!node?.matrixWorld) return;
  return local ? local.clone().applyMatrix4(node.matrixWorld) :
    new Vector3().setFromMatrixPosition(node.matrixWorld);
}

function base(world,u,x,z) {
  return (u.y || 0)+(world.drawGroundY?.(x,z) ?? world.groundY?.(x,z) ?? 0);
}

// Use the posed victim, including when his simulated root has already
// moved to his final resting place. Paired poses resolve and cache their
// surface landmarks before writing vis.last. Never start an idle fit here.
function anchors(world,u,v,id,r,side,range) {
  const actor = u.model?.real?.inner;
  const model = v.model, bones = model?.real?.inner?.bones;
  const posed = Number.isFinite(r?.vis?.last);
  const marks = posed && bones ? contactMarks(model) : null;
  const root = (posed && position(model?.root)) || r?.plan?.v || v;
  const x = root.x, z = root.z;
  const source = (posed && position(u.model?.root)) || u;
  const y = base(world,v,x,z);
  // On the event tick the victim can already be marked stunned or prone
  // before the rendered body has fallen. Keep a missing rig at standing
  // height through the blow itself. Cuffs and hangers target men down.
  const blow = id==='knockoutFist' || id==='knockoutClub';
  const low = !r && !blow && (v.ko || v.stance==='crawl' || v.animal || v.soldierType==='dog');
  const up = new Vector3(0,1,0);
  const yaw = r?.plan?.vh ?? root.h ?? v.heading ?? 0;
  const front = posed && model?.root?.matrixWorld ?
    new Vector3(0,0,1).transformDirection(model.root.matrixWorld).setY(0).normalize() :
    new Vector3(Math.cos(yaw),0,Math.sin(yaw));
  if (!front.lengthSq()) front.set(Math.cos(yaw),0,Math.sin(yaw));
  const left = new Vector3().crossVectors(up,front).normalize();
  const neck = position(bones?.neck_01) || new Vector3(x,y+(low ? .27 : 1.49),z);
  const head = position(bones?.Head) || neck.clone().addScaledVector(up,.12);
  const rear = side==='behind';
  const shoulder = position(bones?.upperarm_r) || neck.clone().addScaledVector(left,-.18);
  const collar = position(bones?.clavicle_r) || shoulder.clone();
  if (id==='knife') {
    const actorLeft = posed && u.model?.root?.matrixWorld ?
      new Vector3(1,0,0).transformDirection(u.model.root.matrixWorld) : left.clone().negate();
    collar.lerp(shoulder,.96).addScaledVector(front,.142).addScaledVector(up,.042).addScaledVector(actorLeft,.085);
  } else {
    collar.lerp(shoulder,.5).addScaledVector(front,.06).addScaledVector(up,.05);
  }
  const mouth = position(bones?.Head,marks?.mouth) || head.clone();
  if (marks && rear) {
    const face = marks.face.clone().transformDirection(bones.Head.matrixWorld);
    mouth.lerp(position(bones.Head,marks.chin),id==='knife' ? .30 : .25)
      .addScaledVector(face,id==='knife' ? .037 : .020);
  } else if (!marks) mouth.addScaledVector(front,.09).addScaledVector(up,-.05);
  let point;
  const normal = front.clone();
  let support = rear ? mouth : collar;
  if (id==='syringe') {
    // Same neck frame as spy-actions. Use its surface point, not the
    // far side of the neck or the root where the body will be lowered.
    const axis = head.clone().sub(neck).normalize();
    const forward = marks ? marks.neckFwd.clone().transformDirection(bones.neck_01.matrixWorld) : front;
    normal.crossVectors(axis,forward).normalize().multiplyScalar(rear ? -1 : 1);
    const throat = marks ? position(bones.neck_01,marks.throat) : neck.clone().addScaledVector(front,.075);
    point = neck.clone().lerp(head,.5).lerp(throat,.3).addScaledVector(normal,.052);
  } else if (id==='knife' && rear) {
    if (marks) normal.copy(marks.neckFwd).transformDirection(bones.neck_01.matrixWorld);
    point = marks ? position(bones.neck_01,marks.throat) : neck.clone().addScaledVector(front,.075);
    point.y+=.03;
  } else if (id==='knife') {
    point = marks ? position(bones.spine_02,marks.belly) :
      (position(bones?.spine_02) || neck.clone().addScaledVector(up,-.32)).addScaledVector(front,.14);
    point.addScaledVector(left,.04).y+=.05;
  } else if (id==='handcuff' || id==='hanger') {
    normal.copy(up);
    const trunk = position(bones?.spine_03) || new Vector3(x,y+.20,z);
    point = id==='handcuff' ? position(bones?.hand_r) : position(bones?.clavicle_r);
    support = id==='handcuff' ? position(bones?.hand_l) : position(bones?.clavicle_l);
    point ||= trunk.clone().addScaledVector(left,-.11);
    support ||= trunk.clone().addScaledVector(left,.11);
  } else if (id==='knockoutChloroform') {
    point = mouth;
    support = shoulder;
  } else {
    normal.set(source.x-x,0,source.z-z).normalize();
    point = head.clone().addScaledVector(normal,.085);
    support = shoulder;
  }
  if (!normal.lengthSq()) normal.copy(front);
  const distance = Math.hypot(x-source.x,z-source.z);
  const eye = position(actor?.bones?.upperarm_r);
  const ground = base(world,u,source.x,source.z);
  const height = eye?.y ?? ground+(u.stance==='dive' ? .54 : 1.36);
  const blocked = distance > range+.6 || world.grid?.sightLine?.(
    source.x,source.z,point.x,point.z,{
      eyeY:height-ground+(u.y||0), targetY:point.y-y+(v.y||0),
      viewerY:u.y||0,targetBaseY:v.y||0
    })===false;
  return {point,normal,support,distance,blocked};
}

// Times are seconds on the simulation clock. Reach already includes
// release. Cuff, hanger and chloroform finish on their event tick. Keep
// the last frame in the presentation layer to blend those hands out.
export function eyeContact(u,alpha=1) {
  const id = u?.currentActionId;
  if (!contacts.has(id) || !u.currentAction || u.alive===false || u.downed || u.removed || u.captured) return null;
  const v=u.currentActionTarget, world=u.world, task=u.currentAction;
  if (!world || !v || v.kind!=='enemy' || v.removed || v.carriedBy || v.hidden || v.hiddenBody ||
      !Number.isFinite(u.x+u.z+v.x+v.z+alpha) ||
      (v.alive===false && (v.killer!==u || v.deathCause!==(id==='knife'?'knife':'injection')))) return null;
  const r = pair(world,u,v,id);
  if (r?.missed || r?.cancelled!=null) return null;
  const T = r?.T ?? r;
  const knife = id==='knife', syringe = id==='syringe';
  const grab = id==='knockoutChloroform' || id==='handcuff' || id==='hanger';
  const K = CONFIG.abilities.knife, S=CONFIG.weapons.syringe;
  const dur = T?.dur ?? task.dur ?? (knife ? K.dur : syringe ? S.dur : null);
  const hit = T?.hit ?? (knife ? K.hit : syringe ? S.hit : grab ? dur : CONFIG.bcd.koHit);
  // The classic knife task keeps elapsed time private. Its one-shot
  // animation is the only remaining clock, and counts down.
  const elapsed = r ? world.time-r.t0 : task.t ?? (knife ? dur-(u._animOverride?.t ?? 0) : NaN);
  if (!(dur>0 && hit>0 && hit<=dur) || !Number.isFinite(elapsed+dur)) return null;
  const t=clamp(elapsed-(1-clamp(alpha,0,1))*CONFIG.sim.dt,0,dur);
  const side=r?.side ?? knifeSide(u,v);
  const touch=T?.needle ?? (syringe ? hit-.10 : grab ? Math.min(.40,.33*dur) : hit);
  const ready = Math.max(.04,touch-(syringe ? .15 : .19));
  const lead=smoothstep(t,ready,touch);
  const windup=smoothstep(t,0,ready)*(1-lead);
  const release=grab ? 0 : smoothstep(t,hit+.04,Math.min(dur,hit+(syringe ? .16 : .26)));
  const hold=smoothstep(t,touch-.035,touch)*(1-release);
  const press=syringe ? smoothstep(t,touch+.02,hit-.03) :
    grab ? smoothstep(t,touch,hit) : 0;
  const a=anchors(world,u,v,id,r,side,knife ? K.reach : syringe ? S.range : CONFIG.bcd.koReach);
  // Awareness is a gameplay decision. A committed swing can miss. Do
  // not query AI here or announce an outcome before the hit tick.
  const missed=(id==='knockoutFist' || id==='knockoutClub') && t>=hit-1e-9 && !v.ko;
  const engage=a.blocked ? 0 : 1;
  return {id,target:v,pair:r,t,dur,hit,side,touch,windup,missed,
    reach:engage*lead*(1-release),hold:missed ? 0 : engage*hold,press:engage*press,release,...a};
}
