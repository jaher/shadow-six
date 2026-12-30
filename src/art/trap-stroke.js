// The simulation releases the trap immediately. A stride can still
// be landing on it when the Sapper completes a queued hand order.
// Both the carried models and the leg follow the same visible stroke.
import {MathUtils} from 'three';

const {smoothstep:S}=MathUtils;
export const STROKE=.107, TAKEUP=.01;

export function closingJaw({land,release,latch,limit},t) {
  if (t>=latch+STROKE) return 1;
  const bite=S(t,land-.013,land+.06);
  return limit*bite+TAKEUP*S(t,release+.048,latch)+(1-TAKEUP-limit)*S(t,latch,latch+STROKE);
}

export function collectStroke(rec) {
  const victim=rec.entity.victim;
  const caught=victim?.model?._caught;
  if (caught?.trap!==rec.entity) return;
  const {land,release,latch,limit}=caught;
  const start=victim.deathTime;
  const end=start+latch+STROKE;
  // Copy numbers only. No disposed object, renderer or body retained.
  if (end>rec.at) rec.press={land,release,latch,limit,start,end};
}

export function liftAge(rec,now) {
  return Math.max(0,now-(rec.press?.end ?? rec.at));
}

// The hands slide along the ground before the elbows rise. Use
// the same timing and held distance for both sides of an eye cut.
export const drawStart=(age,rec)=>rec.press ? S(age,0,.35) : S(age,.02,.42);
export const heldReach=low=>MathUtils.lerp(.62,.92,low);

export function carriedJaw(rec,now) {
  return rec?.press ? closingJaw(rec.press,now-rec.press.start) : rec?.entity?.jaw || 0;
}

// The plate yields to the sole before the jaws close. Keep the same
// travel on the two hands' prop and the first-person copy.
export function heldStroke(data,jaw,rec,now) {
  if (jaw!==data.sprung) data.setSprung(jaw);
  const p=rec?.press;
  if (p && now<p.end) {
    const press=S(now-p.start,p.land-.045,p.land);
    data.pan.position.y=.032-Math.max(.012*jaw,.011*press);
  }
}
