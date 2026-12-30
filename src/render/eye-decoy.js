// While held, the transmitter's counterpart uses its actual world shell.
// The ground object keeps the live indicator, toggle and pulse clock.
import { Group, MathUtils, Vector3 } from 'three';
import { headingToRotY } from '../core/math.js';
import { activator } from '../art/eye-activator.js';
import { ABILITIES } from '../abilities/registry.js';
import { deviceGroundY } from '../art/device-ground.js';
import { makeDecoy } from '../art/decoy.js';
import { forearm } from '../art/bare-grip.js';
import { displaySightHands } from '../art/sight-hands.js';
import { parcelGrasp } from './eye-palm.js';

export const DECOY_PALM = new Vector3(0,-.010,.012);
const up = new Vector3(0,1,0);
const observed = new WeakMap();
const presses = new WeakMap();

export function prepareDecoy(part,hands,gun,landmarks) {
  gun.dispose();
  forearm(hands,2);
  const gloves=part.gloves=displaySightHands(null,hands,landmarks);
  gloves.scale.setScalar(.001);
  gloves.receiveShadow=true;
  const radio=makeDecoy();
  radio.position.copy(DECOY_PALM);
  // Both the hold and the release use the live sun. Otherwise the
  // case casts on the right palm only while the world owns it.
  // Only the jewel belongs to this instance. All geometries and the
  // remaining materials are shared by world decoys as well.
  const jewel=radio.getObjectByName('decoy_lamp').material;
  gloves.material.addEventListener('dispose',()=>jewel.dispose());
  part.weapon=new Group();
  part.weapon.add(radio);
  parcelGrasp(part,true);
}

// Match Decoy.syncTransform. The live radio stays vertical on slopes.
export function decoyPose(out,unit,entity=null) {
  if (!unit || (entity && entity.interactKind!=='decoy')) return null;
  const h=(entity || unit).heading;
  const x=entity ? entity.x : unit.x+.4*Math.cos(h);
  const z=entity ? entity.z : unit.z+.4*Math.sin(h);
  out.position.set(x,(entity?.y ?? 0)+deviceGroundY.call(unit.world,x,z),z);
  out.quaternion.setFromAxisAngle(up,headingToRotY(h));
  return out;
}

// The hand order accepts a clicked point as well as an entity. Resolve
// its target once while the object is present and keep it through removal.
export function decoyTransfer(unit) {
  const task=unit?.currentAction, id=unit?.currentActionId;
  if (!task || unit.role!=='greenberet' || (id!=='decoyDrop' && id!=='hand')) return null;
  const old=observed.get(unit);
  if (old?.task===task) return old.item ? old : null;
  const pick=id==='hand';
  // The registered hand resolver returns the actual pickup when the
  // cursor is on open ground. Keep ability registration out of the view.
  const entity=pick ? ABILITIES.hand?.approachPoint(unit,unit.currentActionTarget,unit.world) : null;
  if (pick && entity?.interactKind!=='decoy') {
    observed.set(unit,{task});
    return null;
  }
  const rec={task,pick,entity,item:'decoy',passed:false,at:0,
    before:unit.inventory.get('decoy') ?? 0};
  observed.set(unit,rec);
  return rec;
}

// Listen to ability:end. Commando has cleared its action by this point.
// A cancelled task has no completion signal, even beside another decoy.
export function recordDecoy({unit,id,result}) {
  if (!unit) return;
  if (result!=='done') {
    if (id==='decoyDrop' || id==='hand') observed.delete(unit);
    return;
  }
  if (id==='decoyToggle' || id==='detonate') {
    const at=unit.world.time, old=presses.get(unit);
    const sapper=id==='detonate';
    // A restored level may have only the radio's planter link.
    const radio=!sapper && (unit.decoy || unit.world.interactables.find(o=>
      o.interactKind==='decoy' && !o.removed && o.planter===unit));
    const on=sapper || !!radio?.on;
    const from=old && old.at+.48>at ? position(old,at-old.at) : Number(!on);
    presses.set(unit,{at,from,on,sapper,item:sapper ? 'detonator' : 'decoy_activator'});
    return;
  }
  if (id!=='decoyDrop' && id!=='hand') return;
  const rec=observed.get(unit);
  if (!rec?.item || rec.passed || rec.pick!==(id==='hand') ||
      rec.task.t<rec.task.dur-1e-9) return;
  if (rec.pick) {
    if (!rec.entity.removed || !unit.has('decoy',rec.before+1)) return;
  } else {
    if (!unit.decoy || unit.decoy.planter!==unit || unit.decoy.removed || unit.has('decoy')) return;
    rec.entity=unit.decoy;
  }
  rec.at=unit.world.time;
  rec.passed=true;
  observed.delete(unit);
}

// Reuse the rectangular paper-pack grip. A single morph follows the
// guarded switch. Keep the wrist, nail coordinates and the four fingers.
export function prepareActivator(part,hands,gun,landmarks,item) {
  const sapper=item==='detonator';
  gun.dispose();
  if (!sapper) forearm(hands);
  const {position:p,cloth}=hands.attributes;
  // Ease the cigarette grip into the visible wrist. Keep the finger
  // cage fixed and blend back to the long axis under the sleeve.
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const reach=-x-y-.25*z;
    const load=MathUtils.smoothstep(reach,83,194)*
      (1-MathUtils.smoothstep(reach,201,420));
    p.setXYZ(i,x+12*load,y-13*load,z+3*load);
  }
  const raised=p.clone();
  for(let i=0;i<p.count && cloth.getW(i)===0;i++) {
    const thumb=MathUtils.smoothstep(cloth.getX(i),-523,-495)*
      MathUtils.smoothstep(p.getX(i),-40,-3);
    p.setZ(i,p.getZ(i)-thumb);
    raised.setXYZ(i,p.getX(i),p.getY(i)+7*thumb,p.getZ(i));
  }
  hands.deleteAttribute('normal');
  hands.setAttribute('position',raised);
  hands.computeVertexNormals();
  hands.morphAttributes.position=[raised];
  hands.morphAttributes.normal=[hands.attributes.normal];
  hands.deleteAttribute('normal');
  hands.setAttribute('position',p);
  hands.computeVertexNormals();
  hands.boundingBox=hands.boundingSphere=null;
  part.gloves=displaySightHands(null,hands,landmarks);
  part.gloves.scale.setScalar(.001);
  const {group,key,lamp}=activator(sapper);
  part.weapon=group;
  part.key=key;
  part.lamp=lamp.material;
  part.gloves.material.addEventListener('dispose',()=>{
    key.material.dispose();
    lamp.material.dispose();
  });
}

const {smoothstep,lerp}=MathUtils;
function position(event,age) {
  const pressure=lerp(event.from,Number(event.on),smoothstep(age,.095,.175));
  return event.sapper ? pressure*(1-smoothstep(age,.192,.248)) : pressure;
}

// Activation is instantaneous. Follow only accepted commands, on the
// displayed clock. The radio and the Sapper's delay run independently.
export class EyeActivator {
  sample(arm) {
    const unit=arm?.unit, event=presses.get(unit);
    if (!event || !(arm.eye || arm.wantEye) || !unit.alive || unit.removed ||
        unit.vehicle || unit.downed || unit.buried || unit.captured ||
        unit.carrying || unit.pendingTransport || unit._climb || unit._ladder || unit.model?.overlay) {
      this.item=null;
      return null;
    }
    if (unit.currentAction) this.interrupted=event;
    // An instant toggle can arrive while both palms still straddle
    // the live set. Let them withdraw before raising the switch.
    const plant=arm.plant;
    if (this.event!==event) {
      const release=!event.sapper && plant?.item==='decoy' && plant.done &&
        plant.passed && !plant.pick;
      this.start=release ? Math.max(event.at,plant.returned+.204) : event.at;
    }
    const age=Math.max(arm.poseTime ?? unit.world.time,event.at)-this.start;
    this.age=Math.max(0,age);
    this.arm=arm;
    this.event=event;
    this.item=event.item;
    return this.interrupted!==event && age>=0 && age<.49 ? event.item : null;
  }

  seat(arm,part) {
    if (arm!==this.arm || !this.item || arm.held!==this.item) return;
    const t=this.age, q=position(this.event,t);
    part.key.rotation.x=lerp(-.35,.35,q);
    part.gloves.morphTargetInfluences[0]=q;
    part.lamp.emissiveIntensity=.05+q*1.7;
    // The thumb rolls first. The wrist yields under pressure then
    // rebounds in the opposite direction before the hand withdraws.
    const lean=smoothstep(t,.075,.178)*(1-smoothstep(t,.178,.32));
    const ease=smoothstep(t,.19,.29)*(1-smoothstep(t,.29,.45));
    const turn=lean-.25*ease;
    part.motion.rotation.set(-.043*turn,.052*turn,.074*turn);
    part.motion.position.set(.004*turn,-.008*turn,.012*turn);
  }

  restore(part) {
    if (!part.key) return;
    part.motion.position.setScalar(0);
    part.motion.quaternion.identity();
    part.key.rotation.x=-.35;
    part.gloves.morphTargetInfluences[0]=0;
    part.lamp.emissiveIntensity=.05;
  }
}
