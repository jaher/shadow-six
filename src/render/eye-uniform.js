// Stand back from the pegs, then follow the weight of the wool down
// to the left arm. Both views share the posed hands and the real line.
import { MathUtils } from 'three';
import { lineFrame, lineY } from '../abilities/spy-actions.js';

const { smoothstep, lerp } = MathUtils;
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// Turn along the line before changing. The feet and the path still
// take the original step to cover. If she ducks through, her hips
// already turn halfway round so counter-turn above the waist.
export function fittingTurn(rec, t) {
  const { plan, T } = rec;
  if (!plan?.cover) return 0;
  const scale = rec.abort == null ? 1 : 1 - smoothstep(t, rec.abort, rec.abort + 0.21);
  if (rec.abort != null) t = Math.min(t, rec.abort);
  const { take, cover } = plan,
    step = smoothstep(t, T.take - 0.14, T.d0 + 0.04);
  const hip = wrap(take.h - cover.h);
  const toward = cover.duck ? -Math.sign(hip) : take.side;
  return scale * toward * 1.28 * step * (1 - smoothstep(t, T.dur - 0.36, T.dur));
}

export function atUniform(unit) {
  if (unit.role !== 'spy' || unit.vehicle) return null;
  const list = unit.world?.spyActs;
  if (list)
    for (let i = list.length - 1; i >= 0; i--) {
      const rec = list[i];
      if (rec.kind === 'dress' && rec.a === unit) return rec;
    }
  return null;
}

// The standard eye leads the root by 205 mm. With a 420 mm stand-off
// that puts the camera inside a shirt in a crosswind, even after the
// action. Give the linen room to swing, only when facing the line.
export function linenRoom(unit, u, yaw) {
  const pieces = unit.world?.interactables;
  if (!pieces || unit.role !== 'spy') return 0;
  for (let i = 0; i < pieces.length; i++) {
    const item = pieces[i];
    if (item.interactKind !== 'clothesline' || item.destroyed) continue;
    const F = lineFrame(item);
    const x = u.x - F.x,
      z = u.z - F.z;
    const off = x * F.nx + z * F.nz;
    if (Math.abs(off) > 0.91 || Math.abs(lineY(unit.world, item, F) - (u.y || 0)) > 0.6) continue;
    const along = Math.abs(x * F.ax + z * F.az);
    const toward = (Math.sin(yaw) * F.nx + Math.cos(yaw) * F.nz) * Math.sign(off);
    return (
      smoothstep(toward, 0.33, 0.88) *
      (1 - smoothstep(along, 1.56, 2.02)) *
      (1 - smoothstep(Math.abs(off), 0.43, 0.91))
    );
  }
  return 0;
}

export function uniformView(arm, lens, u, pitch, rec, aspect) {
  const t = (arm.poseTime ?? arm.unit.world.time) - rec.t0;
  const { T, plan } = rec;
  const done = Math.min(
    T.dur,
    rec.abort == null ? Infinity : rec.abort + 0.23,
    rec.cancelled == null ? Infinity : rec.cancelled + 0.16
  );
  const weight =
    smoothstep(arm.eye, 0.45, 1) *
    smoothstep(t, 0, plan ? 0.35 : 0.23) *
    (1 -
      smoothstep(t, Math.min(done - 0.06, T.dur - 0.36, rec.abort ?? Infinity, rec.cancelled ?? Infinity), done));
  if (!(weight > 0)) return pitch;
  const d = t - T.d0;
  const h = plan ? plan.take.h : arm.unit.heading;
  let yaw = -Math.PI / 2 - h;
  let down = 0.85;
  if (plan) {
    const drop = smoothstep(t, 0.73, 1.18);
    const cap = smoothstep(t, 1.28, 1.58) * (1 - smoothstep(t, 1.57, 1.86));
    const rise = 0.27 * smoothstep(t, 1.61, 1.86) + 0.73 * smoothstep(t, 1.79, 2.16);
    const side = plan.take.side;
    yaw -= side * (0.3 * cap + 0.21 * smoothstep(t, 1.9, 2.13) * (1 - smoothstep(t, 2.13, 2.5)));
    down = 0.12 - 0.14 * smoothstep(t, 0.25, 0.54) + 0.91 * drop - 0.8 * rise + 0.85 * smoothstep(t, 2.17, 2.62);
    const drape = smoothstep(t, 0.81, 1.03) * (1 - smoothstep(t, 1.31, 1.51));
    down += 0.3 * drape - 0.49 * cap + 0.23 * smoothstep(t, 2.3, 2.53) * (1 - smoothstep(t, 2.63, 2.86));
    yaw += fittingTurn(rec, t);
    if (plan.cover?.duck) {
      yaw += wrap(plan.take.h - plan.cover.h) * smoothstep(t, T.take, T.d0);
      down += 0.19 * smoothstep(t, T.take - 0.1, T.take) * (1 - smoothstep(d, 0, 0.3));
    }
  }
  // Watch the collar and buttons, then look up as the visor comes on.
  down += (1.13 - down) * smoothstep(d, -0.36, 0.06);
  down -= 0.54 * smoothstep(d, plan ? 1.13 : 0.82, plan ? 1.34 : 1.17);
  let turn = yaw - arm.yaw;
  if (rec.t0 !== arm.fitting) {
    arm.fitting = rec.t0;
    arm.fittingTurn = wrap(-Math.PI / 2 - h - arm.yaw);
  }
  turn = arm.fittingTurn += wrap(turn - arm.fittingTurn);
  arm.contactYaw = arm.yaw + weight * turn;
  const height =
    1.624 -
    (plan?.cover?.duck ? 0.24 * smoothstep(t, T.take - 0.1, T.take + 0.15) * (1 - smoothstep(d, -0.16, 0.1)) : 0);
  const bend = smoothstep(down, 0.15, 0.91);
  const forward = 0.006 + 0.184 * bend - 0.05 * smoothstep(down, 1.15, 1.29);
  lens.x = lerp(lens.x, u.x - Math.sin(yaw) * forward, weight);
  lens.z = lerp(lens.z, u.z - Math.cos(yaw) * forward, weight);
  lens.y = lerp(lens.y, (u.y || 0) + height, weight);
  arm.uniformSpan = lerp(0.56, lerp(MathUtils.clamp(1.13 / aspect, 0.755, 1.1), 0.527, bend), weight);
  return lerp(pitch, down, weight);
}
