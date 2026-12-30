// A low sidearm throw. The actor keeps the hips and legs in the crawl,
// braces on the opposite forearm, rolls onto it and leads with the elbow.
import { bindLocal } from './characters/guests/weapons.js';
import { driverRoll } from './characters/commandos_a/prone-stock.js';
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { angleDiff, headingToRotY } from '../core/math.js';
import { clipPose, mixPose } from './pose-blend.js';
import { handQuat, rotWorld, setWorldQuat, twoBoneIKPole } from './characters/commandos_a/ca_ik.js';

const { smoothstep } = MathUtils;
const DOWN = .186;
const RELEASE_GRIP = .31;
const LIFT_OFF = .426;
const CARRY = .56;
const yaw = new Quaternion(), turn = new Quaternion(), end = new Quaternion(), hold = new Quaternion();
const up = new Vector3(0,1,0), axis = new Vector3(), dir = new Vector3(), normal = new Vector3();
const point = new Vector3(), pole = new Vector3(), live = new Vector3(), elbow = new Vector3();

const slope = new Quaternion(), angle = new Quaternion(), seat = new Quaternion(), fore = new Quaternion();
const floorUp = new Vector3(), arm = new Vector3(), anchor = new Vector3();

// Skin contact offsets (mm) measured on the distributed crawl idle.
// Lift the belt pouch, load the two knees and toes, then seat the left
// elbow and palm. The Diver's fins hold the ankles higher than boots.
const fit = {
  sapper:       [38, -56,-35, -91,-28,-21,-24],
  greenberet:   [32, -18,-15, -60,-10, -2,-11],
  sniper:       [18, -34,-10, -74,-13,-16,-14],
  marine:       [14, -22, -9, -61,-11,-14,-14],
  marine_diver: [16,-115, -2,-162, -2,-35,-34],
  driver:       [19, -24, -9, -60, -9,-10,-13],
  spy:          [19, -46,-12, -82,-12,-18,-18],
  spy_disguise: [17, -35, -6, -76,-12,-18,-18],
  grethe:       [16,   2,-19,   1,-23, -4,-15],
  grethe_aux:   [10,  -8, -5,  -6, -5, -5,-13],
  tonino:       [18, -12,  0, -44, -2, -3, -9],
};
fit.driver_burns = fit.driver;
// Each grip uses the actual weapon from the crawl clip. The wrist target
// stays in the same plane as the barrel, in body metres. For the opposite
// forearm the three rises are loaded, unweighted and passing over the
// fore-end. The last two rows are millimetres of wrist rise during the
// roll onto the weapon's side and the reverse pick-up.
const grips = {
  driver: {
    // Roll the support palm onto the fore-end behind the muzzle.
    wrist:[-.13226,.101982,.829605], support:-.004, free:-.014, lift:.18, turn:.55, twist:1.31,
    lower:[0,56,75,32,8,0], raise:[0,18,35,36,6,0],
  },
  marine: {
    wrist:[-.235,.093,.79], support:.015, free:.005, lift:.13, turn:.475,
    lower:[0,61,69,46,8,0], raise:[0,75,66,42,8,0],
  },
  marine_diver: {
    wrist:[-.235,.089,.779], support:.011, free:-.019, lift:.102, turn:.403,
    lower:[0,63,55,40,12,0], raise:[0,76,63,35,4,0],
  },
  sniper: {
    wrist:[-.24,.124,.8], support:.041, free:.032, lift:.125, turn:.55,
    lower:[0,45,32,14,2,0], raise:[0,59,40,24,5,0],
  },
};
grips.driver_burns = grips.driver;

// Wrist rise, in millimetres over each stock as it rolls onto its side.
// Cubic tangents vanish where the palm meets the resting and held poses.
function wristRise(curve,t) {
  if (t<=0 || t>=1) return 0;
  const x=t*5, i=Math.floor(x), f=x-i, g=1-f;
  const a=curve[i], b=curve[i+1];
  const u=i ? .5*(b-curve[i-1]) : 0, v=i<4 ? .5*(curve[i+2]-a) : 0;
  return .001*(a+(b-a)*f*f*(1+2*g)+f*g*(g*u-f*v));
}

// Turn a segment towards its contact height without scaling a bone.
function bendTo(a,b,dy) {
  b.getWorldPosition(arm).sub(a.getWorldPosition(axis));
  const len = arm.length(), y = arm.dot(floorUp);
  const z = MathUtils.clamp(y+dy,-len+.0001,len-.0001);
  axis.copy(arm).addScaledVector(floorUp,-y).setLength(Math.sqrt(len*len-z*z)).addScaledVector(floorUp,z);
  rotWorld(a,angle.setFromUnitVectors(arm.normalize(),axis.normalize()));
}
function leg(a,b,c,rise,knee,sole) {
  c.getWorldQuaternion(seat);
  b.getWorldQuaternion(fore);
  bendTo(a,b,knee-rise);
  setWorldQuat(b,fore);
  bendTo(b,c,sole-knee);
  setWorldQuat(c,seat);
}

function span(b) {
  return (b.lowerarm_r.position.length()+b.hand_r.position.length())/.52;
}

// The visual first point of the arc, also available independently when
// a draw skips the final held tick. No dependency on live bone rotations.
export function proneLaunch(m,out) {
  yaw.setFromAxisAngle(up,m.root.rotation.y);
  const u = m.unit, {x,z} = anchor.copy(m.root.position);
  const ground = m._proneGround?.(u.world,u,u.y||0)?.groundY;
  slope.identity();
  if (ground) {
    const s = Math.sin(m.root.rotation.y), c = Math.cos(m.root.rotation.y);
    const g0 = ground(x,z), gf = ground(x+s*.45,z+c*.45), gb = ground(x-s*.85,z-c*.85);
    const gl = ground(x+c*.3,z-s*.3), gr = ground(x-c*.3,z+s*.3);
    const rise = gf-gb, roll = gl-gr;
    // A smooth incline can trigger the same root lift as a low step.
    // Fit the visual body to that plane once. Keep a real ledge's lift.
    if (Math.abs(g0-anchor.y)<.16 && Math.abs(gl+gr-2*g0)<.012 &&
        Math.abs(gb+rise*.85/1.3-g0)<.012) anchor.y = g0;
    const limit = Math.PI*2/15;
    slope.setFromAxisAngle(axis.set(1,0,0),MathUtils.clamp(-Math.atan2(rise,1.3),-limit,limit));
    slope.multiply(turn.setFromAxisAngle(axis.set(0,0,1),MathUtils.clamp(Math.atan2(roll,.6*Math.hypot(1,rise/1.3)),-limit,limit)));
    yaw.multiply(slope);
  }
  floorUp.copy(up).applyQuaternion(yaw);
  slope.copy(m.root.quaternion).invert().multiply(yaw);
  return out.set(-.424,.405,.91).multiplyScalar(span(m.real.inner.bones))
    .applyQuaternion(yaw).add(anchor);
}

// Retain the same ground frame when the throw is interrupted and the
// last pose captured by the caller contains only the bones.
export function proneSupport(m,holdLow,releasePoint) {
  proneLaunch(m,releasePoint || point);
  const body = m._body?.();
  if (body && body!==m.root) {
    m._guard.touch(body);
    body.quaternion.slerp(slope,holdLow);
    axis.copy(anchor).sub(m.root.position).applyQuaternion(turn.copy(m.root.quaternion).invert());
    body.position.lerp(axis,holdLow);
    body.updateMatrixWorld(true);
  } else m.real.inner.object.updateMatrixWorld(true);
}

export function proneThrow(m,part,phase,age,weight,releasePoint,retreat=false) {
  const h = m.real.inner, b = h.bones, guard = m._guard;
  const idle = h.weapon?.visible ? 'crawl_idle' : 'crawl_idle_unarmed';
  const rest = clipPose(m,h.guest?.alias?.[idle] || idle) || clipPose(m,'crawl_idle');
  // The mixer still runs get_up and then go_prone beneath a prone throw.
  // Keep the brace to the end of that transition as the gesture relaxes.
  const holdLow = smoothstep(phase,0,.096)*(1-smoothstep(age,.465,.56));
  mixPose(m,rest,Math.max(weight,holdLow),guard);
  proneSupport(m,1,releasePoint);
  // Turn the gaze and the snap toward the target even if the legs
  // must remain parallel to cover. Keep both elbows within reach.
  const reach = m._lieCast ? MathUtils.clamp(angleDiff(m._lieCast.yaw,headingToRotY(m.unit.heading)),-.85,.85) : 0;
  const brace = weight*smoothstep(phase,0,.61)*(1-smoothstep(age,.04,.43));
  const start = .62;
  const drive = Math.max(0,(phase-start)/(1-start));
  const follow = Math.min(1,age/.085);
  const send = drive*drive*(1.5-.5*drive)+.206*follow*(2-follow);
  const grip = h.weapon?.visible && h.weapon.parent===b.hand_r && gunBed[h.weaponName] && grips[h.info?.id];
  const clasp = grip ? smoothstep(phase,0,DOWN)*(1-smoothstep(age,.414,.56)) : 0;
  if (brace || clasp) {
    // Plant the support forearm first. Move its shoulder about the
    // collarbone while the ribs turn over that fixed elbow.
    const cut = fit[h.info?.id] || fit[m.characterId] || fit.driver;
    const planted = weight*(1-smoothstep(age,.21,.44)), k = .001*planted;
    const rise = cut[0]*k;
    b.lowerarm_l.getWorldPosition(point);
    b.hand_l.getWorldPosition(arm).sub(point);
    point.addScaledVector(floorUp,cut[5]*k);
    axis.copy(arm).addScaledVector(floorUp,(cut[6]-cut[5])*k);
    if (clasp) {
      if (grip.twist) point.addScaledVector(floorUp,.003*clasp);
      const rise = MathUtils.lerp(grip.free,grip.support,planted)+grip.lift*(1-clasp);
      axis.addScaledVector(floorUp,rise*clasp).applyAxisAngle(floorUp,-grip.turn*clasp);
    }
    hold.setFromUnitVectors(arm.normalize(),axis.normalize()).multiply(b.lowerarm_l.getWorldQuaternion(seat));
    if (clasp && grip.twist) hold.premultiply(angle.setFromAxisAngle(axis,grip.twist*clasp));
    b.pelvis.position.addScaledVector(axis.copy(floorUp).applyQuaternion(b.pelvis.parent.getWorldQuaternion(turn).invert()),rise);
    b.pelvis.updateMatrixWorld(true);
    leg(b.thigh_l,b.calf_l,b.foot_l,rise,cut[1]*k,cut[2]*k);
    leg(b.thigh_r,b.calf_r,b.foot_r,rise,cut[3]*k,cut[4]*k);
    axis.set(0,0,1).applyQuaternion(yaw);
    end.setFromAxisAngle(axis,-.37*brace);
    axis.set(1,0,0).applyQuaternion(yaw);
    end.premultiply(turn.setFromAxisAngle(axis,-.136*brace+rise/.47));
    end.premultiply(turn.setFromAxisAngle(floorUp,brace*(.071-.108*send)));
    rotWorld(b.spine_01,end);
    b.upperarm_l.getWorldPosition(pole);
    twoBoneIKPole(b.clavicle_l,b.upperarm_l,b.lowerarm_l,point,pole,hold);
    if (clasp && grip.twist) {
      // Open before making contact. Keep a slight curl over the tube
      // and leave the thumb clear of the forward pistol grip.
      const bind = bindLocal(h);
      const k = smoothstep(clasp,0,.88);
      for (const digit of ['index','middle','ring','pinky','thumb']) {
        for (let j=1; j<=3; ++j) {
          const bone = b[digit+'_0'+j+'_l'];
          if (!bone || !bind.has(bone)) continue;
          guard.touch(bone);
          bone.quaternion.slerp(bind.get(bone),k*(digit==='thumb' ? .98 : .81));
        }
      }
      b.hand_l.updateMatrixWorld(true);
    }
    if (b.neck_01) {
      turn.identity().slerp(end.invert(),.82);
      if (reach) turn.premultiply(end.setFromAxisAngle(floorUp,reach*brace*.83));
      rotWorld(b.neck_01,turn);
    }
  }

  const load = smoothstep(phase,.02,start);
  const w = weight*(1-smoothstep(age,.065,.408));
  const seatK = grip ? smoothstep(phase,0,.14)*(1-smoothstep(phase,.11,RELEASE_GRIP))
    + smoothstep(age,.22,.386)*(1-smoothstep(age,.432,.56)) : 0;
  if (!w && !seatK) return;
  const origin = anchor, size = span(b);
  b.hand_r.getWorldPosition(live);
  b.lowerarm_r.getWorldPosition(elbow);
  b.hand_r.getWorldQuaternion(hold);
  const bow = Math.sin(Math.PI*load);
  const sweep = 1.98*load-1.64*send;
  dir.set(-.69*bow-.47*load+.40*send,Math.sin(sweep),Math.cos(sweep)).applyQuaternion(yaw);
  normal.set(1,.25,.15).applyQuaternion(yaw);
  const bend = reach*Math.min(1,send);
  if (bend) {
    dir.applyAxisAngle(floorUp,.48*bend);
    normal.applyAxisAngle(floorUp,.48*bend);
  }
  end.copy(handQuat(b,'r',-1,dir,normal));
  hold.slerp(end,w*(1-seatK));
  point.set(-.235-.27*load+.081*send-.105*bow-.066*send*(1-send),
    .195+.235*load-.025*send+.042*bow-.128*send*(1-send), .935-.586*load+.561*send);
  // Finish the snap across the body so the elbow never locks.
  if (send>1) point.x += 1.06*(send-1)**1.48;
  point.x += .153*bend;
  point.z -= .048*Math.abs(bend);
  point.multiplyScalar(size).applyQuaternion(yaw).add(origin);
  if (part) point.sub(axis.copy(part.anchor).applyQuaternion(hold));
  point.lerp(live,1-w);
  pole.set(-.635,.084,.59-.095*send).multiplyScalar(size).applyQuaternion(yaw).add(origin).lerp(elbow,1-w);
  if (seatK) {
    point.lerp(axis.fromArray(grip.wrist).applyQuaternion(yaw).add(origin),seatK);
    if (grip.twist) point.addScaledVector(floorUp,.105*seatK*(1-seatK));
    // Break the wrist clear of a rolling stock entering a moving carry.
    if (retreat) point.addScaledVector(floorUp,.020*smoothstep(clasp,0,.09)*(1-smoothstep(clasp,.28,.68)));
    point.addScaledVector(floorUp, age ? wristRise(grip.raise,(.56-age)/(.56-.414)) : wristRise(grip.lower,phase/DOWN));
  }
  twoBoneIKPole(b.upperarm_r,b.lowerarm_r,b.hand_r,point,pole,hold);
}

// A parked long gun rests on one broad side with the left hand on the
// fore-end. Its contact plane follows the braced elbow through a turn.
// Measured XYZ, quaternion and carried clearance from each crawl GLB.
// Guard the existing weapon instead of spawning a second prop.
const gunBed = {
  no4_sniper:[-.534,.053,.748,.3409,.4791,.4447,.6755,.034],
  harpoon_gun:[-.45,.02,.796,.4419,.4423,.5508,.5528,.1],
  marine_diver:[-.451,.02,.794,.4392,.4397,.553,.5549,.072],
  thompson:[-.29726,.024982,.815605,.3712,-.3831,.5891,-.6076,.04],
  // The near drum is wider. Seat its rim and the far end of the stock.
  thompsonDetail:[-.29726,.043,.815605,-.354192,.399025,-.599605,.596491,.04],
};
const flat = new Matrix4(), inv = new Matrix4(), scaled = new Vector3(), unit = new Vector3(1,1,1);
const by = new Quaternion(), q = new Quaternion(), endQ = new Quaternion();
const target = new Vector3(), local = new Vector3();

export function proneStock(m,phase,weight=1,carry=0) {
  const h = m.real.inner, w = h.weapon;
  const k = weight*Math.max(carry,smoothstep(phase,0,DOWN));
  if (!w?.visible || w.parent!==h.bones.hand_r || k<=0) return;
  const diver = h.weaponName==='harpoon_gun' && h.info?.id==='marine_diver';
  const detail = h.weaponName==='thompson' && w.geometry?.attributes.alloy;
  const basis = detail ? gunBed.thompsonDetail : gunBed[diver ? 'marine_diver' : h.weaponName];
  if (!basis) return;
  m._guard.touch(w);
  const body = m._body?.() || m.root;
  body.getWorldQuaternion(by);
  local.fromArray(basis);
  q.fromArray(basis,3).normalize().premultiply(by);
  target.copy(local).applyQuaternion(by).add(body.getWorldPosition(scaled));
  normal.copy(up).applyQuaternion(by);
  flat.compose(target,q,unit).premultiply(inv.copy(w.parent.matrixWorld).invert());
  flat.decompose(local,q,scaled);
  w.position.lerp(local,k);
  w.quaternion.slerp(q,k);
  // During set-down the changing hand axis can briefly lever the butt
  // back up. Seat its lowest vertex on the same local plane as the parked
  // weapon and keep that end clear during the return to the carrying clip.
  if (k<1 && w.geometry?.attributes.position) {
    const vertices = w.geometry.attributes.position;
    const floor = target.dot(normal)-basis[1];
    local.copy(normal).applyQuaternion(w.parent.getWorldQuaternion(q).invert());
    target.copy(local).applyQuaternion(endQ.copy(w.quaternion).invert()).multiply(w.scale);
    let low = Infinity;
    for (let i=0;i<vertices.count;i++) low = Math.min(low,scaled.fromBufferAttribute(vertices,i).dot(target));
    const lift = low + normal.dot(scaled.copy(w.position).applyMatrix4(w.parent.matrixWorld))-floor;
    const clearance = detail ? .0006 : .002;
    const goal = clearance+(basis[7]-clearance)*(1-k);
    w.position.addScaledVector(local,goal-lift);
  }
  w.updateMatrixWorld(true);
}

// The native get_up clip moves the stock inside its own wrist socket.
// Remember the carry on this cast only, without modifying the clip.
export function proneMount(h,prior) {
  const w = h.weapon;
  if (prior && prior.weapon===w && w.visible) return prior;
  return w?.visible && w.parent===h.bones.hand_r && gunBed[h.weaponName] && grips[h.info?.id]
    ? {weapon:w, p:w.position.clone(), q:w.quaternion.clone()} : null;
}

// A canceled order blends back through the raw crawl clip. Recover
// the same height, forward grip and angle as the fitted moving hand.
function regrip(m,weight) {
  const h = m.real.inner, gun = h.weapon, b = h.bones;
  if (h.weaponName!=='thompson' || gun.parent!==b.hand_r || !weight) return;
  const guard = m._guard, body = m._body?.() || m.root;
  body.getWorldQuaternion(by);
  body.getWorldPosition(target);
  b.hand_r.getWorldPosition(point);
  normal.copy(up).applyQuaternion(by);
  const height = point.dot(normal)-target.dot(normal);
  const rise = Math.max(0,.177-height);
  const stride = 1-smoothstep(body.worldToLocal(point.clone()).z,.8,.91);
  if (rise>0 || stride) {
    for (const part of [b.upperarm_r,b.lowerarm_r,b.hand_r]) guard.touch(part);
    b.lowerarm_r.getWorldPosition(pole);
    point.addScaledVector(dir.set(-.24,1,0).applyQuaternion(by),rise*smoothstep(weight,0,.225));
    point.addScaledVector(dir.set(1,0,0).applyQuaternion(by),-.046*stride*weight);
    twoBoneIKPole(b.upperarm_r,b.lowerarm_r,b.hand_r,point,pole);
  }
  driverRoll(h,q).premultiply(by).premultiply(b.hand_r.getWorldQuaternion(seat).invert());
  gun.quaternion.slerp(q,weight);
  gun.position.lerp(local.set(.101,.022,-.187).applyQuaternion(q),weight);
  gun.updateMatrixWorld(true);
}

export function recoverStock(m,s,time,rest) {
  const h = m.real.inner, guard = m._guard, gun = h.weapon;
  const w = s.withdraw, carry = s.mount;
  guard.touch(gun);
  if (w.move) {
    w.legs ||= ['thigh_l','calf_l','foot_l','ball_l','thigh_r','calf_r','foot_r','ball_r']
      .map(name=>h.bones[name]).filter(Boolean).map(bone=>({bone,q:new Quaternion()}));
    for (const leg of w.legs) leg.q.copy(leg.bone.quaternion);
  }
  const elapsed = s.age+time;
  const early = s.phase<RELEASE_GRIP && !s.age;
  const duration = .12+s.phase*.65;
  const recenter = early ? 1-smoothstep(time,duration,duration+.21) : 1-smoothstep(elapsed,CARRY,.68);
  if (w.idle && recenter) mixPose(m,clipPose(m,w.idle),recenter,guard);
  gun.position.lerp(carry.p,Math.max(rest,recenter));
  gun.quaternion.slerp(carry.q,Math.max(rest,recenter));
  // Before the palm leaves the gun, simply roll the stock back into
  // the original carry. Once it is free, gather the hand onto the
  // parked fore-end and finish the same supported recovery.
  const phase = early ? s.phase*(1-smoothstep(time,0,duration)) : s.phase;
  const age = early ? 0 : elapsed;
  if (early ? phase>0 : age<CARRY) {
    const weight = smoothstep(phase,0,.25)*(1-smoothstep(age,.26,.56));
    proneThrow(m,s.part,phase,age,weight,s.releasePoint,true);
    mixPose(m,w.pose,1-smoothstep(time,0,.11),guard);
    h.object.updateMatrixWorld(true);
    const lift = 1-smoothstep(age,LIFT_OFF,CARRY);
    const k = lift*smoothstep(phase,0,DOWN);
    if (k<.5) regrip(m,1-smoothstep(k,0,.5));
    proneStock(m,phase,lift);
  } else {
    proneSupport(m,rest);
    regrip(m,Math.max(rest,recenter));
  }
  // A move starts immediately even while both arms are occupied.
  // Keep the actual stride instead of sliding the braced lower body.
  if (!w.move) return;
  const kick = smoothstep(w.move,0,1);
  for (const leg of w.legs) {
    guard.touch(leg.bone);
    leg.bone.quaternion.slerp(leg.q,kick);
  }
  h.object.updateMatrixWorld(true);
}
