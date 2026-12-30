// A single pair of hands carries the actual bear trap by its two outer
// springs. Only the simulation sets the trap, snaps it or retrieves it.
import { Group, MathUtils, Quaternion, Vector3 } from 'three';
import { onPaving } from '../art/pavement/footing.js';
import { headingToRotY } from '../core/math.js';
import { makeBearTrap, hangTrap } from '../art/bear-trap.js';
import { fitTrapPads, trapHands } from '../art/trap-pads.js';
import { forearm } from '../art/bare-grip.js';
import { displaySightHands } from '../art/sight-hands.js';
import { carriedJaw, drawStart, heldReach, heldStroke, liftAge } from '../art/trap-stroke.js';
export { trapTransfer, trapPose, recordTrap } from '../art/trap-transfer.js';

const {smoothstep:ease, lerp}=MathUtils;
const groundTurn=new Quaternion(), groundYaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),headingToRotY(0));
export const TRAP_PALM=new Vector3(0,-.0104,-.0085);
export const TRAP_CONTACT=.72;
// A trap may be a full 1.5 m away. The requested step around its side
// can stop short at the edge of the clear disc. Aim from that attainable
// point, preserving the player's yaw on withdrawal and the chosen end.
export function lowerTrap(g,lens,arm,root,pitch,low,reach) {
  const p=g.pose.position, k=g.bend*ease(arm.eye,.58,1);
  const turn=g.angle*.70, side=arm.yaw+turn;
  const sx=Math.sin(side), sz=Math.cos(side);
  const a=lerp(.204,.244,low);
  const x=p.x+sx*a-root.x, z=p.z+sz*a-root.z;
  const r=Math.min(1,reach/Math.max(.001,Math.hypot(x,z)));
  const y=(root.y ?? 0)+lerp(.588,.46,low);
  g.goal.set(root.x+x*r,y,root.z+z*r);
  // The camera can be pinned by a wall to one side of the actor.
  // Shift the weight to the nearer spring and slide the last span.
  // The actor may come back from the opposite direction.
  centre.set(1,0,0).applyQuaternion(g.pose.quaternion);
  g.near=centre.x*(root.x-p.x)+centre.z*(root.z-p.z)<0 ? -1 : 1;
  const span=Math.hypot(g.goal.x-p.x,g.goal.z-p.z);
  g.slide=span-a>1e-5 ? span-a+.07*ease(span-a,0,.45) : 0;
  g.drag=ease(g.slide,.004,.24);
  const dx=g.goal.x-p.x, dz=g.goal.z-p.z;
  // Bound the correction as the mark passes directly under the eye.
  // A target behind the player must not spin the lens by half a turn.
  const correction=Math.atan2(dx*sz-dz*sx,Math.max(.08,dx*sx+dz*sz));
  g.yaw=arm.yaw+k*MathUtils.clamp(turn+correction,-1.34,1.34);
  g.low=low;
  g.workPitch=Math.atan2(y-p.y-.065,Math.max(.10,Math.hypot(dx,dz)));
  lens.lerp(g.goal,k);
  // As soon as the captured boot clears the pan, rock back with
  // the spring, before the falling shin can drop on the chain.
  // The slide already accounts for any reach lost to a pinned lens.
  if (g.pick && g.carrying && g.record?.press) {
    const age=liftAge(g.record,arm.poseTime ?? arm.unit.world.time);
    const dx=root.x-p.x, dz=root.z-p.z, d=Math.hypot(dx,dz);
    const back=heldReach(low)+g.slide;
    const pull=d>back ? (1-back/d)*drawStart(age,g.record) : 0;
    g.withdraw.set(dx*pull,0,dz*pull);
    lens.addScaledVector(g.withdraw,k);
  } else g.withdraw?.set(0,0,0);
  return lerp(pitch,g.workPitch,k);
}

export function prepareTrap(part,hands,gun,landmarks,bare=false) {
  gun.dispose();
  fitTrapPads(hands);
  if (bare) forearm(hands,2);
  const gloves=part.gloves=displaySightHands(null,hands,landmarks);
  gloves.scale.setScalar(.001);
  gloves.receiveShadow=true;
  // The vertex shader can carry a palm into the picture long before
  // the bind-pose bounds enter. Only the active pair is rendered.
  gloves.frustumCulled=false;
  const root=part.trap=makeBearTrap({compact:true});
  const {cover,tail,links,peg}=root.userData;
  part.tail=tail;
  part.links=links;
  part.peg=peg;
  gloves.material.addEventListener('dispose',()=>cover.userData.mat.dispose());
  part.weapon=new Group();
  part.weapon.add(root);
  root.position.copy(TRAP_PALM);
  trapHands(part);
  seatTrap(part,null);
}

// The loose heap is part of the ground. Compress it under the palms,
// then let it rise behind them. It never rides along with the steel.
function press(open,jaw) {
  const contact=.26-.16*ease(jaw,0,.15);
  return lerp(contact,1,ease(open,.80,1));
}
let masked=null, previous=1, carry=null;

// Fingers uncurl before the wrist unloads, even on a short reach.
// Drive both copies from the departing palm. Otherwise the snow can
// rise through the iron, collapse on handoff, then rise a second time.
function pressure(g,open,jaw) {
  const released=g?.pick ? 1 : g?.away ?? 1;
  return press(Math.min(open,lerp(TRAP_CONTACT,1,released)),jaw);
}

// Only for a single-pane draw of the active placement. Restore in finally,
// including skipped frames, interruptions and failed draws.
export function maskTrap(g,proxy) {
  unmaskTrap();
  // The pair of hands in the eye view carries its own iron, with
  // world shadows. actorEye cuts the other model out of the main
  // camera but would leave a second shadow from its springs.
  if (proxy?.visible) {
    carry=proxy;
    carry.visible=false;
  }
  const entity=g?.bomb;
  if (g?.item!=='trap' || g.carrying || entity?.removed) return;
  const cover=entity?.object3d?.userData.cover;
  if (!cover?.visible) return;
  const scale=pressure(g,g.open,entity.jaw || 0);
  if (scale===1) return;
  masked=cover;
  previous=cover.scale.y;
  cover.scale.y=Math.min(previous,scale);
  cover.updateMatrixWorld(true);
}

export function unmaskTrap() {
  if (carry) {
    carry.visible=true;
    carry=null;
  }
  if (!masked) return;
  masked.scale.y=previous;
  masked.updateMatrixWorld(true);
  masked=null;
}

// Call after the lens has been aligned to the body. Return the remaining
// lift in metres. Pickup reaches TRAP_CONTACT as the hand task completes.
function gripProgress(g) {
  const reach=g?.touch || 0;
  const start=g?.reversal?.touch || 0;
  return g?.pick ? reach : lerp(reach,lerp(start,1,ease(g?.phase || 0,.124,.51)),g?.drag || 0);
}
export function seatTrap(part,g,unit) {
  const root=part.trap, u=root.userData;
  const press=g?.record?.press;
  const time=press ? (unit?.world?.time ?? g.record.at) : 0;
  const jaw=press ? carriedJaw(g.record,time) : g?.pick ? g.bomb?.jaw || 0 : 0;
  const touch=part.reach=gripProgress(g);
  const t=Math.max(g?.open || 0,g?.pick && !g.carrying ? TRAP_CONTACT : 0);
  const drag=g?.drag || 0;
  const early=ease(drag,.78,1);
  const returned=g?.reversal?.reel || 0;
  const slide=g?.pick ? (g.carrying ? g.reel || 0 : 1)
    : returned*(1-ease(g?.phase || 0,.02,.34))+ease(g?.phase || 0,.905-.395*early,.978-.022*early);
  const open=g?.pick ? t : lerp(t,Math.max(t,ease(g?.phase || 0,.389,.523)),drag);
  // Bring the free arm in before its fingers descend. Keep the other
  // palm in contact until the steel reaches the two-handed grip.
  const returning=g?.pick && g.carrying;
  const free=drag*ease(slide,0,returning ? .245 : .16);
  const spread=returning ? drag*ease(slide,0,.115) : free;
  const lift=.080*ease(touch,.05,.77)*(1-ease(open,.27,TRAP_CONTACT));
  part.palms.set(ease(touch,.05,.74),lerp(open,1,spread),Math.max(g?.away || 0,.62*free));
  part.slide=slide;
  part.guide.set(0,0,0,0);
  part.leaf.set(0,0);
  root.position.copy(TRAP_PALM);
  part.jaw.value=jaw;
  // A broadside pickup can put the far elbow in the falling man's
  // stride. Steer the sleeve inwards while the palm bears on the
  // spring. Work in the grip frame so taking either end mirrors it.
  const victim=g?.pick && g.bomb?.victim;
  const age=victim ? (unit?.world?.time ?? 0)-victim.deathTime : 0;
  let tuck=0;
  if (age>0 && age<.78) {
    centre.set(-Math.cos(victim.heading),0,-Math.sin(victim.heading))
      .applyQuaternion(target.copy(g.pose.quaternion).invert());
    if (g.flip) centre.negate();
    tuck=Math.sign(centre.x)*ease(Math.abs(centre.x),.14,.55)*ease(-centre.z,.13,.55)
      *ease(age,.055,.242)*(1-ease(age,.555,.78));
  }
  if (part.tuck) part.tuck.value=tuck;
  heldStroke(u,jaw,g?.record,time);
  part.weapon.visible=g ? g.carrying : true;
  part.weapon.rotation.set(0,g?.flip ? Math.PI : 0,0);
  part.weapon.position.set(0,0,g?.flip ? 2*TRAP_PALM.z : 0);
  hangTrap(part,lift);
  part.lift=lift;
  const cover=u.cover;
  cover.visible=part.weapon.visible && jaw<.5 && open>.28 && touch>.99;
  if (cover.visible) {
    const world=unit?.world || g.bomb?.world;
    const {x,y,z}=g.pose.position;
    if (onPaving(world,x,z,y)) {
      cover.visible=false;
      return lift;
    }
    const theater=unit?.world?.mission?.theater || g.bomb?.world?.mission?.theater || 'temperate';
    if (theater!==u.theater) u.setGround(theater);
    // The world heap is a sibling of the rotated trap_body.
    const up=centre.copy(upAxis).applyQuaternion(g.pose.quaternion);
    groundTurn.setFromUnitVectors(upAxis,up).multiply(groundYaw);
    target.copy(g.pose.quaternion).invert();
    cover.quaternion.copy(target).multiply(groundTurn);
    cover.position.set(0,-lift,0).applyQuaternion(target);
    const spread=ease(open,.28,TRAP_CONTACT)*ease(touch,.99,1)*lerp(1,ease(slide,.77,1),drag);
    cover.scale.set(spread,pressure(g,open,jaw)*spread,spread);
  }
  return lift;
}

// Keep the pan almost level while the player kneels. The two wide leaf
// springs need a draw along the chest. A sideways sweep as on the radio
// would take the closer cuff through the lens in a crawl.
const body=new Quaternion(), centre=new Vector3();
const start=new Vector3(), shove=new Vector3(), grip=new Quaternion();
export function braceTrap(eye,part,arm,camera) {
  const g=arm.plant?.item==='trap' ? arm.plant : null;
  const k=part.reach, low=arm.prone || 0;
  const d=camera.matrixWorld.elements;
  const slope=Math.max(.001,Math.hypot(d[8],d[10]));
  const sx=d[8]/slope, sz=d[10]/slope;
  const down=1-arm.raise;
  const steep=ease(arm.eyePitch,.15,1.36);
  const ground=g?.pose.position.y ?? (arm.unit.y || 0);
  // Keep a closed trap below the face while stowing in a crawl.
  // Turn it outboard only after drawing it in past the lens.
  const snapped=g?.pick && g.carrying ? low*ease(part.jaw.value,.15,.75) : 0;
  const tuck=snapped*ease(down,0,.95);
  const hip=g?.flip ? 1 : -1;
  const depth=lerp(.464,.395,low)-lerp(.214,.315,low)*down
    -(steep*lerp(.345,.52,down)+.096*arm.guard)*(1-snapped)+(.315*down-.27*ease(down,0,.58))*snapped;
  const height=lerp(.245+.286*down,.161+.057*down,low);
  const floor=ground+lerp(.148,.083,down);
  const y=Math.max(ground+.071,Math.max(floor,camera.position.y-height)-.016*snapped-.04*ease(tuck,.10,.58));
  const angle=Math.atan2(-sx,-sz);
  grip.setFromAxisAngle(upAxis,angle+.85*hip*tuck);
  start.set(.48*hip*tuck*tuck,0,depth).applyQuaternion(grip).add(camera.position);
  start.y=y;
  if (k) {
    const cross=g.pick ? k*k*ease(k,.38,.88) : k*k;
    start.lerp(g.pose.position,cross);
    // Both hands and the bar travel with the pull. Only the motion
    // not already supplied by the camera belongs in this blend.
    if (g.withdraw) start.addScaledVector(g.withdraw,cross);
    if (g.slide) {
      shove.subVectors(g.goal,g.pose.position);
      shove.y=0;
      shove.setLength(g.slide*cross);
      start.add(shove);
    }
    const lag=Math.max(0,camera.position.y-g.goal.y)*(1-ease(k,.655,1));
    start.y=lerp(y,g.pose.position.y+part.lift+lag*(g.pick ? 1 : 1-g.drag),k);
    // On approach a sprung arch can stand 25 cm above the bar.
    // Reach over it before settling the palm on the near leaf.
    if (g.pick && !g.carrying) start.y+=.115*part.jaw.value*ease(k,0,.4)*ease(g.away,.05,.26);
    target.copy(g.pose.quaternion);
    if (g.flip) target.multiply(halfTurn);
    const approach=g.pick && !g.carrying ? low*ease(g.away,.05,.44) : 0;
    grip.slerp(target,k*k*(1-.83*g.drag)*(1-.76*approach));
    // Enter with fingertips leading. Otherwise a broadside pickup
    // brings the sleeve between the eye and the near fingertips.
    if (g.pick && !g.carrying) {
      const lead=ease(k,0,.29)*ease(g.away,.03,.39)*(1-low)*(1-g.drag);
      grip.multiply(target.setFromAxisAngle(across,-.19*lead));
    }
    if (g.slide) {
      body.copy(grip);
      if (g.flip) body.multiply(halfTurn);
      body.slerp(g.pose.quaternion,part.slide);
      target.copy(grip).invert();
      part.weapon.quaternion.multiplyQuaternions(target,body);
      part.weapon.position.copy(TRAP_PALM).sub(centre.copy(TRAP_PALM)
        .applyQuaternion(part.weapon.quaternion));
      part.weapon.position.addScaledVector(centre.copy(shove).applyQuaternion(target),-part.slide);
      // When a wall costs us the step, keep one palm pressed to
      // the near spring as the steel travels across the last span.
      const near=g.near || 1;
      const side=(g.flip ? -1 : 1)*near;
      const pulling=g.reversal && !g.pick && g.phase<.38;
      const reel=pulling || (g.pick && g.carrying);
      const weight=reel ? ease(part.slide,0,.012)
        : g.pick ? lerp(g.reversal ? 1-g.reversal.away : 0,1,ease(g.phase,.475,1))
        : ease(g.drag,.78,1)*ease(g.phase,.397,.478)*(1-(g.away || 0));
      const palm=side*.313;
      const shift=.016*ease(part.slide,0,.35);
      if (part.jaw.value) {
        const {y,w}=part.weapon.quaternion;
        const d=g.flip ? -1 : 1;
        part.leaf.set(Math.atan2(-2*y*w*d,(1-2*y*y)*d),shift*1000);
      }
      centre.set(near*(.313+shift),0,0).add(TRAP_PALM)
        .applyQuaternion(part.weapon.quaternion).add(part.weapon.position);
      const up=1000*(centre.y-TRAP_PALM.y)+3*ease(part.slide,.04,.39)+part.jaw.value*ease(part.slide,.12,.6)*1.2+(reel ? 0 : 88*(1-weight));
      part.guide.set((centre.x-palm)*1000,up,(centre.z-TRAP_PALM.z)*1000,side*weight*g.drag);
      const earth=part.trap.userData.cover;
      if (earth.visible) {
        const b=body.invert();
        earth.quaternion.copy(b).multiply(groundTurn);
        earth.position.subVectors(g.pose.position,start).addScaledVector(shove,part.slide).applyQuaternion(b);
      }
    }
  }
  // Convert the displaced trap and its flip into the field frame
  // before sampling the support beneath the loose chain.
  centre.copy(TRAP_PALM).applyQuaternion(part.weapon.quaternion)
    .add(part.weapon.position).sub(TRAP_PALM).applyQuaternion(grip).add(start);
  body.multiplyQuaternions(grip,part.weapon.quaternion);
  hangTrap(part,centre.y-ground,g?.carrying && arm.unit?.world,centre,body);
  eye.position.subVectors(camera.position,start).applyQuaternion(grip.invert()).add(TRAP_PALM);
  eye.quaternion.copy(grip).multiply(camera.quaternion);
}
const upAxis=new Vector3(0,1,0), across=new Vector3(1,0,0), target=new Quaternion();
const halfTurn=new Quaternion().setFromAxisAngle(upAxis,Math.PI);
