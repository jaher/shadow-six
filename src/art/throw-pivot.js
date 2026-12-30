import { Vector3, MathUtils } from 'three';
import { soleVertices, contactWorld } from './stair-gait.js';
import { twoBoneIK } from './characters/pipeline/weapons.js';
import { walkingGround } from './pavement/footing.js';
import { angleDiff, headingToRotY } from '../core/math.js';

const { smoothstep } = MathUtils;
const ankle = new Vector3(), ball = new Vector3(), thigh = new Vector3(), aim = new Vector3();
const sole = new Vector3(), up = new Vector3(0,1,0), temp = new Vector3();

function support(m,h,side,d,step,hold,load) {
  const b = h.bones, root = m.root, f = b['foot_'+side], c = b['calf_'+side], a = b['thigh_'+side];
  if (!a || !c || !f) return;
  const u = m.unit, ground = walkingGround(u.world);
  f.getWorldPosition(ankle);
  a.getWorldPosition(thigh);
  b['ball_'+side].getWorldPosition(ball);
  const rim = h['throwSole_'+side] ??= soleVertices(h,b,side,{A:ankle,Bl:ball},'roll') || [];
  if (!rim.length) return;
  c.getWorldPosition(temp);
  const len = thigh.distanceTo(temp)+ankle.distanceTo(temp);
  aim.copy(ankle);
  const remaining = d.turn*smoothstep(step,0,1);
  let lift = 0;
  if (side==='r') {
    // Pivot forward on the right toe when turning in, and around
    // the heel on the opposite turn. Store this contact in the
    // entry frame so a retarget can reconstruct the outgoing pose.
    ball.lerp(ankle,d.turn>0 ? -.34 : 1.08);
    d.anchor ||= ball.clone().sub(root.position).applyAxisAngle(up,-root.rotation.y);
    const w = d.reach*(1-smoothstep(step,.69,1.59));
    temp.copy(d.anchor).applyAxisAngle(up,root.rotation.y-remaining);
    aim.x += (temp.x+root.position.x-ball.x)*w;
    aim.z += (temp.z+root.position.z-ball.z)*w;
  } else {
    const k = smoothstep(step,.035,.75);
    temp.set(.215,0,.328).multiplyScalar(len/.87).applyAxisAngle(up,root.rotation.y+d.turn-remaining).add(root.position);
    const w = d.reach*k*hold;
    aim.x += (temp.x-ankle.x)*w;
    aim.z += (temp.z-ankle.z)*w;
    lift = Math.sin(Math.PI*k)*.078*d.amount;
  }
  // Tuck in the knees through a fast half-turn. Keep each ankle on
  // its own side of the centre line as the actor comes round.
  const tuck = .30*d.reverse*Math.sin(Math.PI*Math.min(1,step));
  aim.x += (root.position.x-aim.x)*tuck;
  aim.z += (root.position.z-aim.z)*tuck;
  const cs = Math.cos(root.rotation.y), sn = Math.sin(root.rotation.y);
  const localX = (aim.x-root.position.x)*cs-(aim.z-root.position.z)*sn;
  const adjust = side==='r' ? Math.min(0,-.045-localX) : Math.max(0,.115-localX);
  aim.x += adjust*cs;
  aim.z -= adjust*sn;
  // The IK keeps the boot orientation. Sweep the skinned rim at its
  // translated position so the uphill toe or outside edge can bear load.
  let gap = Infinity;
  for (const sample of rim) {
    const p = contactWorld(sample,sole);
    const y = ground ? ground.call(u.world,p.x+aim.x-ankle.x,p.z+aim.z-ankle.z,true)+(u.y||0) : root.position.y;
    if (!Number.isFinite(y) || Math.abs(y-root.position.y)>.26) continue;
    gap = Math.min(gap,p.y-y);
  }
  if (gap===Infinity) return;
  aim.y += .002+lift-gap;
  const reach = Math.sqrt(Math.max(0,(len*.997)**2-(aim.y-thigh.y)**2));
  const radius = Math.hypot(aim.x-thigh.x,aim.z-thigh.z);
  if (radius>reach) {
    aim.x=thigh.x+(aim.x-thigh.x)*reach/radius;
    aim.z=thigh.z+(aim.z-thigh.z)*reach/radius;
  }
  m._guard.touch(a); m._guard.touch(c); m._guard.touch(f);
  twoBoneIK(a,c,f,aim.lerp(ankle,1-load));
}

export function throwStep(m,s,phase,age,stop) {
  const h = m.real.inner, u = m.unit, b = h.bones;
  if (!b.ball_l || !b.ball_r || u.stance!=='stand' || m._sg?.w>0) return;
  // Same clock as windup in world-throw. The left boot takes the
  // load before the back foot comes around for the follow-through.
  const step = (phase*s.dur+age)/Math.min(.36,.84*s.dur);
  const hold = 1-smoothstep(age,.12,.33);
  const load = smoothstep(step,0,.14)*(1-smoothstep(age,.42,.56))*stop;
  if (!load) return;
  if (!s.feet) {
    const turn = angleDiff(s.facing,headingToRotY(u.heading));
    const angle = Math.abs(turn), amount = smoothstep(angle,.08,.65);
    // On a near-reversal let the foot travel with the pelvis once
    // keeping the pivot would force the knees across each other.
    const reverse = smoothstep(angle,1.63,2.68);
    s.feet = {turn,amount,reverse,reach:amount*(1-.5*reverse)};
  }
  support(m,h,'r',s.feet,step,hold,load);
  support(m,h,'l',s.feet,step,hold,load);
}
