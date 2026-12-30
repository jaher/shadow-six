// A throw on the actor's own skeleton. The first person stage owns
// its own arm. Neither pose writes a projectile or advances the order.
import { Box3, Matrix4, MathUtils, Quaternion, Vector3 } from 'three';
import { proneClear } from '../world/placement.js';
import { bodyGap, hullsNear } from '../world/body-clearance.js';
import { CONFIG } from '../config.js';
import { mapAnim } from './unit-anim-map.js';
import { capturePose, clipPose, mixPose } from './pose-blend.js';
import { angleDiff, headingToRotY, lerpAngle, rotYToHeading } from '../core/math.js';
import { throwStep } from './throw-pivot.js';
import { proneMount, proneStock, proneSupport, proneThrow, recoverStock } from './prone-throw.js';
import { bindLocal } from './characters/guests/weapons.js';
import { handFrame } from './characters/commandos_a/ca_ik.js';

const { smoothstep, clamp } = MathUtils;
const kinds = { grenade:'mills_bomb', stone:'stone', cigarettes:'cig_pack' };
const casts = new WeakMap(), held = new WeakMap();
const q = new Quaternion();
const local = new Vector3(), endQ = new Quaternion();
const tick = CONFIG.sim.dt;

// Offline finger contact samples from solveGrip on the shipped rig and
// prop boxes. Each XYZ triplet is a joint rotation vector in degrees,
// from the knuckle out. The unit test recomputes the live reference.
const fists = {
  mills_bomb: {
    sapper:[93,-73,48,12,0,0,0,0,0, 81,-63,64,8,0,-5,2,0,0, 70,-59,70,5,0,-6,2,0,0, 42,-70,62,35,-1,-6,19,0,-1, 29,-102,-103,56,8,14,66,0,-6],
  },
  stone: {
    sapper:[94,-73,48,51,1,-9,30,0,-7, 83,-61,66,47,-1,-11,34,0,-5, 74,-55,73,34,-1,-9,48,0,-5, 70,-49,82,113,-4,-7,80,0,-2, -85,144,39,26,3,16,41,0,-7],
    greenberet:[94,-74,46,113,3,-28,77,0,-20, 84,-62,63,52,-2,-13,38,0,-6, 75,-56,70,50,-2,-11,34,0,-4, 72,-50,79,112,-4,-10,80,0,-5, -84,143,32,22,2,17,38,0,-5],
    sniper:[94,-73,47,53,1,-11,29,0,-7, 84,-61,64,50,-1,-12,31,0,-5, 75,-55,72,37,-1,-10,45,0,-5, 71,-49,80,113,-4,-8,80,0,-4, -84,143,37,22,2,17,37,0,-6],
    diver:[95,-73,47,53,1,-11,29,0,-8, 85,-61,64,49,-1,-12,31,0,-5, 76,-55,72,34,-1,-9,48,0,-6, 72,-49,81,112,-4,-9,80,0,-4, -85,142,38,22,2,17,37,0,-7],
    spy:[93,-73,50,51,1,-9,30,0,-7, 83,-61,67,48,-1,-10,34,0,-5, 73,-55,74,34,-1,-8,46,0,-4, 69,-49,83,113,-4,-5,80,0,-1, -85,143,38,24,2,17,39,0,-6],
    driver:[94,-73,48,53,1,-10,31,0,-8, 83,-61,65,50,-1,-11,31,0,-5, 74,-55,73,37,-1,-9,45,0,-5, 71,-49,81,113,-4,-7,80,0,-3, -85,142,33,14,0,19,32,0,-5],
    tonino:[90,-74,52,36,1,-3,22,0,-4, 79,-62,68,33,-1,-7,37,0,-3, 70,-56,76,16,0,-6,39,0,-2, 66,-49,84,49,-2,-3,28,0,1, -84,147,56,40,6,13,40,0,-9],
  },
  cig_pack: {
    sapper:[94,-73,48,46,1,-8,43,0,-11, 83,-61,66,45,-1,-10,47,0,-7, 74,-55,73,12,0,-6,80,0,-8, 46,-67,65,40,-1,-6,48,0,-2, 40,-99,-107,56,7,27,65,0,13],
    greenberet:[94,-74,46,58,1,-12,32,0,-8, 84,-62,63,57,-2,-13,36,0,-6, 75,-56,70,42,-2,-10,56,0,-7, 68,-53,76,8,0,-5,80,0,-5, 40,-102,-107,56,6,27,65,0,13],
    sniper:[94,-73,47,51,1,-10,37,0,-9, 84,-61,64,50,-1,-12,41,0,-7, 75,-55,72,20,-1,-8,79,0,-10, 51,-65,67,35,-1,-6,59,0,-3, 39,-100,-108,56,6,26,65,0,12],
    diver:[95,-73,47,48,1,-10,40,0,-11, 85,-61,64,47,-1,-12,44,0,-7, 76,-55,72,14,0,-7,79,0,-10, 50,-66,66,37,-1,-6,56,0,-3, 40,-101,-106,56,7,26,65,0,11],
    spy:[93,-73,50,46,1,-8,43,0,-10, 83,-61,67,43,-1,-9,51,0,-7, 73,-55,74,9,0,-6,80,0,-7, 43,-68,64,45,-1,-5,34,0,-1, 43,-102,-105,56,7,26,65,0,12],
    driver:[94,-73,48,51,1,-9,37,0,-9, 83,-61,65,50,-1,-11,41,0,-6, 74,-55,73,19,-1,-7,80,0,-9, 50,-65,68,38,-1,-6,56,0,-2, 42,-102,-106,56,7,26,65,0,12],
    grethe:[94,-74,47,20,0,-2,66,0,-17, 84,-62,64,5,0,-5,79,0,-13, 67,-61,67,12,0,-7,80,0,-9, 30,-76,53,40,-2,-7,28,0,-1, 38,-103,-105,58,7,21,48,0,4],
    tonino:[90,-74,52,21,0,-1,66,0,-12, 79,-62,68,11,0,-4,80,0,-8, 63,-60,71,8,0,-6,80,0,-4, 25,-78,51,44,-1,-3,27,0,1, 45,-107,-101,55,8,24,48,0,5],
  },
};

function contact(h,role,name) {
  const angles = fists[name][role], curl = [];
  if (!angles) return curl;
  const axis = new Vector3();
  const bind = bindLocal(h);
  const retained = [.035,.055,.145,.21,.14];
  let i = 0;
  for (const digit of ['index','middle','ring','pinky','thumb']) {
    for (let j=1;j<=3;j++,i+=3) {
      const bone = h.bones[digit+'_0'+j+'_r'];
      if (!bone) continue;
      axis.fromArray(angles,i);
      const turn = MathUtils.degToRad(axis.length());
      const q = new Quaternion().setFromAxisAngle(axis.normalize(),turn);
      const row = Math.floor(i/9);
      const open = (bind.get(bone) || bone.quaternion).clone().slerp(q,retained[row]);
      curl.push({bone,q,open,lag:row===4 ? -.016 : row*.0025+(j-1)*.003});
    }
  }
  return curl;
}

// Fit once per rig and prop, sharing all materials and geometry.
function item(m,h,name,role) {
  let kit = held.get(h);
  if (!kit) held.set(h,kit={});
  if (kit[name]) return kit[name];
  const obj = m.real.throwable?.(name);
  if (!obj) return null;
  const hand = h.bones.hand_r, frame = handFrame(h.bones,'r',-1);
  const cup = name==='stone';
  const z = cup ? frame.f : frame.n, y = cup ? frame.n : new Vector3().crossVectors(frame.f,frame.n);
  const x = new Vector3().crossVectors(y,z).normalize();
  const box = new Box3().setFromObject(obj), base = box.getCenter(new Vector3());
  const center = hand.getWorldPosition(new Vector3()).lerp(h.bones.middle_01_r.getWorldPosition(local),.55);
  center.addScaledVector(frame.n,cup ? .031 : name==='cig_pack' ? .029 : .049);
  const anchor = hand.worldToLocal(center);
  const basis = new Matrix4().makeBasis(x,y,z);
  obj.quaternion.setFromRotationMatrix(basis).premultiply(hand.getWorldQuaternion(q).invert());
  obj.position.copy(base).applyQuaternion(obj.quaternion).negate().add(anchor);
  obj.name = 'prop_'+name;
  obj.traverse(o => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.userData.noXray = true;
  });
  hand.add(obj);
  obj.visible = false;
  return kit[name] = { obj,anchor,base,box,curl:contact(h,role,name) };
}

// Use fixed samples so arbitrary subframes do not fill the pose cache.
function body(m,clip,t,k) {
  const f = 30*t, i = Math.floor(f), b = (f-i)*k;
  mixPose(m,clipPose(m,clip,i/30),(k-b)/(1-b),m._guard);
  mixPose(m,clipPose(m,clip,(i+1)/30),b,m._guard);
}

const flat = new Matrix4(), inv = new Matrix4(), unit = new Vector3(1,1,1);
const up = new Vector3(0,1,0);

function pose(s,u,phase,age,weight,show,stop) {
  const m = u.model, h = m.real.inner, b = h.bones, guard = m._guard;
  const { low,kind } = s;
  const part = s.part ||= item(m,h,kind,u.role);
  if (low) proneThrow(m,part,phase,age,weight,s.releasePoint);
  else {
    // The throwing clock is different for stones and grenades. Let
    // the shoulder gather slowly, then drive through the release key.
    const t = s.mark*phase-s.gather*phase*(1-phase)+.35*Math.tanh(age*s.speed/.35);
    body(m,s.clip,t,weight);
  }
  if (part) part.obj.visible = show;
  // A second throw can start before the first follow-through ends.
  // Ease out of the last stroke instead of flashing the native clip.
  const carry = s.from ? stop*(1-smoothstep(phase,0,low ? .72 : .55)) : 0;
  if (carry) mixPose(m,s.from,carry,guard);
  else s.from = null;
  // The thumb relaxes first. Keep the ring and little finger softly
  // hooked, letting the finger pads trail each knuckle by a few ms.
  const close = weight*smoothstep(phase,0,.23)*(1-smoothstep(age,.17,.37));
  if (close && part?.curl) {
    const at = age-(1-phase)*s.dur;
    for (const g of part.curl) {
      guard.touch(g.bone);
      q.copy(g.q).slerp(g.open,smoothstep(at,g.lag-.043,g.lag+.047));
      g.bone.quaternion.slerp(q,close);
    }
  }
  h.object.updateMatrixWorld(true);
  if (!low) throwStep(m,s,phase,age,stop);
  if (part && phase===1 && !age) {
    part.at = s.end;
    part.obj.getWorldQuaternion(part.release ||= new Quaternion());
    b.hand_r.localToWorld((part.start ||= new Vector3()).copy(part.anchor));
  }
  if (low) proneStock(m,phase,stop*(1-smoothstep(age,.426,.56)),carry);
  m._mwValid = false;
}


// On the ground there may not be room to face the order. Sweep the
// whole lie, including the knees and the muzzle, before turning into
// it. Use the same 5° intervals as a crawler changing direction.
function lieYaw(u,from,to,returning=null,dt=0) {
  const {world} = u, {x,z} = returning || u;
  const delta = angleDiff(from,to);
  if (!world.grid?.block || !delta) return to;
  const n = Math.ceil(Math.abs(delta)/(Math.PI/36));
  const nearby = hullsNear(world,x,z,1.8);
  function fits(yaw) {
    const h = rotYToHeading(yaw);
    return proneClear(world.grid,x,z,h) && (!nearby.length || bodyGap(world,x,z,h,'crawl')>=0);
  }
  // The sweep locates a blocked interval. On recovery the hips slide
  // past the obstacle. Resolve the moving contact edge to < 0.04°,
  // keeping the clear endpoint so a receding stock cannot cut a corner.
  function edge(clear,blocked) {
    for (let i=0;i<7;i++) {
      const mid = (clear+blocked)*.5;
      if (fits(mid)) clear = mid;
      else blocked = mid;
    }
    return clear;
  }
  // Only ease towards more room. If the last pose is no longer
  // available, return the tested edge directly on this same draw.
  function advance(goal) {
    if (!returning) return goal;
    // Keep the short arc continuous across ±π for bisection.
    const turn = angleDiff(from,goal);
    const step = Math.min(dt*5,Math.abs(turn)*(1-Math.exp(-dt*10)));
    const next = from+clamp(turn,-step,step);
    if (fits(next)) return next;
    // An intermediate draw found a corner between sweep samples.
    // Keep that limit until the position or the target changes.
    returning.still = true;
    return edge(from,next);
  }
  // As the hips translate alongside the obstacle the best lie can
  // change too. Stay on this side of the wall even on a feet-first move.
  if (!fits(from)) {
    for (let i=1;i<=18;i++) {
      const d = Math.sign(delta)*i*Math.PI/36;
      if (fits(from+d)) return returning ? edge(from+d,from) : from+d;
      if (fits(from-d)) return returning ? edge(from-d,from) : from-d;
    }
    return returning ? from : to;
  }
  for (let i=1;i<=n;i++) {
    const a = from+delta*i/n;
    if (fits(a)) continue;
    const clear = from+delta*(i-1)/n;
    if (!returning || i===1) return clear;
    // A single free sample can be a one-tick opening between two
    // corners. Leave one sweep interval in reserve before advancing.
    const rest = edge(clear,a)-delta/n;
    return advance(fits(rest) ? rest : clear);
  }
  return advance(to);
}

// The order retains its heading after release. A blocked hand must
// not be returned through a wall along with the stock. Stay braced
// until moving clear, then catch up at the pace of the gather.
function keepLie(u,m,now) {
  const lie = m._lieCast;
  if (u.stance!=='crawl' || !u.alive || u.downed || u.vehicle || u.currentAction || u._ladder || u._climb || u.captured) {
    m._lieCast = null;
    return;
  }
  const to = m.root.rotation.y;
  const {x,z} = m.root.position;
  if (lie.x!==x || lie.z!==z || lie.to!==to || !lie.still) {
    // Move can interrupt the gather before the aimed yaw was drawn.
    const from = m._castYaw ?? lie.yaw, dt = Math.max(0,now-lie.at);
    lie.x = x; lie.z = z; lie.to = to; lie.still = false;
    lie.yaw = lieYaw(u,from,to,lie,dt);
    lie.still ||= dt>0 && lie.yaw===from;
  }
  lie.at = now;
  if (Math.abs(angleDiff(lie.yaw,to))<.0001) m._lieCast = null;
  else windup(m,lie.yaw,lie.yaw,0);
}

function begin(u,m,h,task,kind,prior) {
  const boy = u.role==='tonino', guest = boy || u.role==='grethe';
  const low = u.stance==='crawl';
  const clip = !guest ? 'throw_stone'
    : boy ? (kind==='stone' ? 'throw_stone' : 'throw_tonino')
    : m.characterId==='grethe_aux' ? 'throw_lark_aux' : 'throw_lark';
  const dur = Math.max(tick,task.dur-tick);
  const mark = guest && !boy ? .433 : .392;
  const gather = kind==='mills_bomb' ? .129 : 0;
  const speed = (mark+gather)/dur;
  const facing = m._castYaw ?? headingToRotY(u.prevHeading ?? u.heading);
  const to = headingToRotY(u.heading);
  const aim = low ? lieYaw(u,facing,to) : to;
  m._lieCast = aim===to ? null : {yaw:aim,at:u.world.time};
  return { kind,task,h,guest,low,mark,clip,facing,dur,gather,speed,aim,
    mount:low ? proneMount(h,prior) : null,
    releasePoint:low ? new Vector3() : null,end:u.world.time-task.t+dur };
}

// A sim order can change heading by half a turn in one tick.
// Turn through it during the gather, independently of redraw rate.
function windup(m,from,to,k,follow=0) {
  if (k>=1 && !m._lieCast) return;
  const root = m.root;
  root.rotation.y = follow+lerpAngle(from,to,smoothstep(k,0,1));
  // UnitModel skips repeated scene updates. updateWorldMatrix alone
  // bypasses SkinnedMesh.updateMatrixWorld and leaves the inverse bind
  // in the old facing after recovery, turning the skin a second time.
  root.updateWorldMatrix(true,false);
  for (const child of root.children) child.updateMatrixWorld(true);
  m._mwValid = false;
}

// A late draw can skip the last held tick entirely. Sample it before
// continuing through the rest of the stroke on this same skeleton.
function takeoff(s,u) {
  if (s.part?.at!==s.end) pose(s,u,1,0,1,false,1);
}

function standDown(u,s) {
  if (s.part) s.part.obj.visible = false;
  casts.delete(u);
}

// Stop and Move retire the task immediately, but the unit's throw
// clip keeps playing into release and a prone caster also has to wait
// out go_prone. Ease the last displayed pose to his own stance while
// those clips finish. Work only on the visual rig.
function withdraw(s,u,now) {
  const m = u.model, h = s.h, guard = m._guard;
  if (h!==m.real.inner || now-s.end>.69) return standDown(u,s);
  if (!s.withdraw) {
    pose(s,u,s.phase,s.age,s.weight,false,s.stop);
    const pick = name => mapAnim(name,{stance:u.stance,weapon:h.weaponName,role:u.role})
      .map(n => h.guest?.alias?.[n] || n).find(n => h.clip(n));
    s.withdraw = {
      pose:capturePose(m), at:Math.min(now,s.at+tick), move:0, idle:pick('idle'),
      step:pick(s.low ? 'crawl' : u.moveMode==='run' ? 'run' : 'walk'),
    };
  }
  const w = s.withdraw, time = now-w.at;
  const rest = 1-smoothstep(now-s.end,s.low ? .39 : s.guest ? .52 : .19,s.low || s.guest ? .68 : .36);
  const old = 1-smoothstep(time,0,s.low ? .38 : .30);
  w.move = clamp(w.move+(u._moving ? 1 : -1)*Math.max(0,now-s.at)*6,0,1);
  s.at = now;
  s.weight = Math.max(old,rest);
  if (!s.weight) return standDown(u,s);
  if (rest && w.idle) mixPose(m,clipPose(m,w.idle),rest,guard);
  if (rest && w.move && w.step) body(m,w.step,time % h.clip(w.step).duration,rest*smoothstep(w.move,0,1));
  const carry = s.mount;
  if (carry && carry.weapon===h.weapon) {
    recoverStock(m,s,time,rest);
  } else if (s.low) {
    mixPose(m,w.pose,old,guard);
    proneSupport(m,Math.max(old,rest));
  } else {
    mixPose(m,w.pose,old,guard);
    h.object.updateMatrixWorld(true);
  }
  m._mwValid = false;
}

function frame(u,s,kind,lag) {
  const m = u.model, h = m?.real?.inner;
  // A single generic clip also triggers the Sapper's Mills bomb on a
  // stone or pack. Retire clip props even on a delayed first draw.
  if (h?.props) for (const p of h.props) {
    if (p.name==='mills_bomb' || p.name==='cig_pack' || p.name==='stone') p.obj.visible = false;
  }
  if (!h?.bones?.hand_r || !m._guard || !u.alive || u.downed || u.vehicle || u.captured || u.removed ||
      u.buried || u._climb || u._ladder || u.carrying || u.pendingTransport || m.overlay || m._br ||
      u.stance==='dive' || u.stance==='swim' || (u.currentAction && !kind)) {
    if (s) standDown(u,s);
    return;
  }
  const now = u.world.time-lag, task = u.currentAction;
  if (kind && task && (task!==s?.task || s?.h!==h)) {
    let from;
    if (s) {
      if (s.h===h && s.task.t>=s.task.dur-1e-9) takeoff(s,u);
      if (s.h===h && s.weight>0 && now-s.at<.12 && task.t<task.dur*.55) {
        // Rebuild once on re-order, avoiding per-frame pose snapshots.
        if (s.withdraw) withdraw(s,u,s.at);
        else pose(s,u,s.phase,s.age,s.weight,false,s.stop);
        from = capturePose(m);
      }
      standDown(u,s);
    }
    s = begin(u,m,h,task,kind,s?.mount);
    s.from = from;
    casts.set(u,s);
  }
  if (!s) return;
  const active = task===s.task && !!kind;
  const abort = !active && s.task.t<s.task.dur-1e-9;
  if (abort) {
    // Resolve the short arc once. A retreat can turn the running
    // heading across the opposite meridian during the same recovery.
    const to = headingToRotY(u.heading);
    const off = s.off ||= {at:now, yaw:m._castYaw, to, limited:!!m._lieCast};
    // keepLie already turned from the visible pose on a blocked
    // retreat. Blending its result a second time can cross the stamp.
    if (!off.limited) {
      if (s.low) windup(m,off.yaw,off.to,(now-off.at)/.55,to-off.to);
      else windup(m,off.yaw,to,(now-off.at)/.23);
    }
    return withdraw(s,u,now);
  }
  const age = active ? 0 : Math.max(0,now-s.end);
  if (active) s.phase = clamp((task.t-lag)/Math.max(tick,task.dur-tick),0,1);
  else s.phase = 1;
  if (active) {
    windup(m,s.facing,s.aim,s.phase*s.dur/Math.min(.36,.84*s.dur));
    if (m._lieCast) m._lieCast.at = now;
  } else if (age<.35) takeoff(s,u);
  if (!active && u._moving) s.cancel ??= now;
  const fade = 1-smoothstep(age,s.low || s.guest ? .26 : .148,.56);
  // The moving rig runs go_prone after a successful cast, too. Keep
  // the wrist snap, then return into a crawl while that transition runs.
  if (s.low && s.cancel!=null && age>=.085 && (s.withdraw || age<.56)) return withdraw(s,u,now);
  const stop = s.cancel==null || s.low ? 1 : 1-smoothstep(now-s.cancel,0,.19);
  const w = fade*stop*smoothstep(s.phase,0,.25);
  s.at = now;
  s.age = age;
  s.stop = stop;
  s.weight = w;
  if (w>0 || s.from && active) pose(s,u,s.phase,age,w,active && s.phase>=(s.low ? .29 : .22),stop);
  else if (!active && s.low && age<.69) {
    // The carry clip has both hands again. Ease the fitted grade back
    // only after the palm has cleared the turning stock.
    proneSupport(m,1-smoothstep(age,.56,.69));
    m._mwValid = false;
  } else if (!active) standDown(u,s);
}

export function worldThrowFrame(world,alpha=1) {
  const lag = (1-clamp(alpha,0,1))*tick;
  for (const u of world.commandos) {
    const kind = kinds[u.currentActionId], s = casts.get(u);
    if (u.model?._lieCast && !kind) keepLie(u,u.model,world.time-lag);
    if (kind || s || u.model?.clip?.startsWith('throw')) frame(u,s,kind,lag);
    if (u.model?.root) u.model._castYaw = u.model.root.rotation.y;
  }
}

// The tactical pebble is a 100 mm sphere, the handheld one 35 mm.
// Retain the palm mesh in the air for the stone and packet. Both
// have plain simulation markers. The grenade has its own detailed
// flight model. Match all three axes and the centre on exit.
const airborne = { grenade:'mills_bomb', pack:'cig_pack', stone:'stone' };
const zAxis = new Vector3(0,0,1), launches = new WeakMap();
const masked = [];

function fitFlight(part,o,pack) {
  const mesh = part.obj.clone(true), box = new Box3(), child = new Box3();
  const align = new Quaternion();
  o.updateWorldMatrix(true,true);
  inv.copy(o.matrixWorld).invert();
  o.traverse(node => {
    if (!node.isMesh) return;
    child.setFromBufferAttribute(node.geometry.attributes.position);
    box.union(child.applyMatrix4(flat.multiplyMatrices(inv,node.matrixWorld)));
  });
  const offset = box.getCenter(new Vector3()).multiply(o.scale);
  const scale = box.getSize(new Vector3()).multiply(o.scale);
  if (pack) {
    // The atlas pack stands upright in the hand and flies flat.
    scale.set(scale.z,scale.x,scale.y);
    align.setFromAxisAngle(local.set(1,1,1).normalize(),-2*Math.PI/3);
  }
  scale.divide(part.box.getSize(local));
  return {mesh,align,offset,scale};
}

export function maskFlight(world,camera,alpha=1,fromEye=null) {
  if (masked.length || !world?.projectiles?.length) return;
  const lag = (1-clamp(alpha,0,1))*tick;
  for (const shot of world.projectiles) {
    const name = airborne[shot.projKind], mills = shot.projKind==='grenade';
    const o = shot.object3d;
    if (!name || !shot.alive || !o?.parent || (!o.visible && shot!==fromEye) ||
        (mills && shot.t>=.35+lag)) continue;
    let launch = launches.get(shot);
    if (!launch) {
      const part = held.get(shot.thrower?.model?.real?.inner)?.[name];
      if (!part?.release || Math.abs(world.time-part.at-shot.t)>tick*.5) continue;
      const {x,z} = shot.from, floor = world.groundY?.(x,z) || 0;
      const gap = part.start.clone().sub(local.set(x,floor+(shot.y0 ?? 1.4),z));
      launch = { part,gap,release:part.release.clone() };
      launches.set(shot,launch);
    }
    // The eye has already joined this shot to the exact live position
    // and orientation. Never apply the world-hand correction a second time.
    if (shot===fromEye) launch.eye = true;
    if (!o.visible || (launch.eye && mills)) continue;
    const {part} = launch;
    const age = Math.max(0,shot.t-lag);
    const distance = camera?.position?.distanceTo(o.position) ?? 8;
    const far = smoothstep(distance,2.45,5.6);
    const k = launch.eye ? 1 : Math.max(smoothstep(age,.235,.35),far*smoothstep(age,0,.225));
    if (k>=1 && mills) continue;
    // More than one packet can be in flight. Reuse the geometry and
    // materials but retain an independent transform per active projectile.
    const fit = launch.fit ||= fitFlight(part,o,shot.projKind==='pack');
    const {mesh,align,offset,scale} = fit;
    // Ease in the co-rotating frame. Interpolating to a moving
    // quaternion directly can reverse the Mills spin at a half-turn.
    q.setFromAxisAngle(up,o.rotation.y).invert().multiply(launch.release).slerp(align,k);
    mesh.quaternion.copy(o.quaternion);
    if (o.rotation.z && shot.t>0) {
      mesh.quaternion.multiply(endQ.setFromAxisAngle(zAxis,-o.rotation.z*(1-k)*(1-age/shot.t)));
    }
    mesh.quaternion.multiply(q);
    mesh.scale.copy(unit).lerp(scale,k);
    // Ease the distance between the simulated origin and this
    // thrower's palm to zero without bending any simulated path.
    mesh.position.copy(o.position).addScaledVector(launch.gap,launch.eye ? 0 : 1-smoothstep(age,0,.225))
      .addScaledVector(local.copy(offset).applyQuaternion(o.quaternion),k)
      .sub(local.copy(part.base).multiply(mesh.scale).applyQuaternion(mesh.quaternion));
    masked.push(fit);
    fit.source = o;
    o.visible = false;
    mesh.visible = true;
    o.parent.add(mesh);
    mesh.updateMatrixWorld(true);
  }
}

export function unmaskFlight() {
  while (masked.length) {
    const fit = masked.pop();
    fit.mesh.removeFromParent();
    fit.source.visible = true;
    fit.source = null;
  }
}
