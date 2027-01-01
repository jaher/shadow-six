// The raft is a full-size prop in the scene. Follow the kneel in the
// eye view, with a little room behind the actual eyes for the optic.
// Leave shoulder, tactical, the other players and the aim ray alone.
import { MathUtils } from 'three';
import { RAFT } from '../abilities/raft-actions.js';

const { smoothstep, lerp } = MathUtils;

export function atRaft(u) {
  if (u.role !== 'diver' || u.vehicle || !u.world?.raftActs) return null;
  const rows = u.world.raftActs;
  for (let i = rows.length - 1; i >= 0; --i) {
    const rec = rows[i];
    if (rec.a === u && !rec.superseded) return rec;
  }
  return null;
}

export function raftView(arm, lens, u, pitch, room) {
  const rec = atRaft(arm.unit);
  if (!rec) return pitch;
  const now = arm.poseTime ?? arm.unit.world.time;
  const t = now - rec.t0,
    pack = rec.kind === 'pack';
  const k =
    arm.eye *
    smoothstep(t, 0, pack ? 0.42 : 0.48) *
    (1 - smoothstep(t, pack ? 3.16 : 3.59, rec.T.dur)) *
    (rec.cancelled == null ? 1 : 1 - smoothstep(now - rec.cancelled, 0, 0.22));
  if (!(k > 0)) return pitch;
  const pull = RAFT.deploy.pull;
  const round = pack ? 1 - smoothstep(t, RAFT.pack.open, RAFT.pack.flat) : smoothstep(t, pull, pull + 0.63);
  const h = rec.from.h;
  const delta = -Math.PI / 2 - h - arm.yaw;
  const wade = MathUtils.clamp(-(arm.unit.model?.root.position.y || 0), 0, 0.35);
  // Tip his gaze toward the carrying arm just as the bundle clears the shoulder.
  const turn = pack
    ? smoothstep(t, 3.045, 3.294) * (1 - smoothstep(t, 3.294, 3.578))
    : smoothstep(t, 0.15, 0.415) * (1 - smoothstep(t, 0.415, 0.66));
  const forward = Math.min(room, 0.673 - 0.177 * round - 0.016 * turn);
  const across = 0.196 * turn * smoothstep(room, 0.68, 0.735);
  arm.contactYaw = arm.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * k + 0.06 * k * turn;
  lens.x = lerp(lens.x, u.x + Math.cos(h) * forward + Math.sin(h) * across, k);
  lens.z = lerp(lens.z, u.z + Math.sin(h) * forward - Math.cos(h) * across, k);
  lens.y = lerp(lens.y, (u.y || 0) + 0.739 + 0.107 * turn + 0.133 * round - wade * (0.57 - 0.39 * round), k);
  return lerp(pitch, 1.56 - 0.31 * round - 0.059 * turn, k);
}
