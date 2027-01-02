/** Heights for selection decals and dashes. The navigation column below a
 * crossing can be a different storey, even a different side of a cliff. */
import { MathUtils } from 'three';
import { unitClimbTrack } from '../world/placement.js';
import { lineAt } from '../world/stairs.js';

/** Follow the small relief under a boot. Ease back to the centre plane
 * at a drop, before a vertex can stretch up a wall or down to a river. */
export function floorOffset(dy) {
  return dy * (1 - MathUtils.smoothstep(Math.abs(dy), .13, .30));
}

/** The mixer can place the pelvis a body length away from the simulation
 * route as the climber finds purchase on the face. Blend with precisely
 * that pose, including its short handoff to and from locomotion. */
export function climbMarker(out, unit, origin) {
  const model = unit.model;
  const weight = model?._lc?.w;
  const bones = weight > 0 && model.real?.inner?.bones;
  if (!bones?.pelvis || !bones.ball_l || !bones.ball_r) return origin;
  const pelvis = bones.pelvis.matrixWorld.elements;
  const left = bones.ball_l.matrixWorld.elements, right = bones.ball_r.matrixWorld.elements;
  const S = model._lc;
  // When both feet clear the lip the toe sockets can settle just below
  // the stone. Use the measured landing there and the lower toe in air.
  const deck = S.state?.feet?.l.zone === 'deck' && S.state.feet.r.zone === 'deck';
  const y = Math.min(left[13], right[13]) - .035;
  const floor = deck ? Math.max(y, S.F.deckSurf ?? S.F.top.y) : y;
  const lean = .22 * (S.state?.onRungs || 0);
  out.set(MathUtils.lerp(pelvis[12], (left[12] + right[12]) * .5, lean), floor,
    MathUtils.lerp(pelvis[14], (left[14] + right[14]) * .5, lean));
  return out.lerp(origin, 1 - MathUtils.smoothstep(weight, 0, 1));
}

// On steep rock the artist's measured hold plane can turn away from the
// straight simulation route. Build a ground → holds → crest → deck guide
// once per command. An over-and-down wall owns two such legs.
function holdGuide(plan) {
  const points = [];
  for (const { F, T } of plan.segs) {
    const at = (h, y) => {
      const d = F.s0 + F.k * h - .13;
      return { x: F.foot.x + d * F.fx, y, z: F.foot.z + d * F.fz };
    };
    const low = at(0, F.footSurf ?? F.foot.y);
    const high = at(F.over, F.foot.y + F.over);
    if (T.up) points.push(F.foot, low, high, F.top);
    else points.push(F.top, high, low, F.foot);
  }
  return points;
}

function faceLine(points, active, pos, n, lift) {
  const x = pos.getX(n - 1), y = pos.getY(n - 1) - lift, z = pos.getZ(n - 1);
  // Trim the travelled part against the ring, including when the body has
  // already pulled over the lip while the root is still below the ledge.
  let start = 1, best = Infinity;
  for (let i = 1; active && i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-6) continue;
    const t = MathUtils.clamp(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / len2, 0, 1);
    const d = (a.x + dx * t - x) ** 2 + (a.y + dy * t - y) ** 2 + (a.z + dz * t - z) ** 2;
    if (d < best) { best = d; start = i; }
  }
  for (let i = start; i < points.length && n < pos.count; i++) {
    const a = pos.getX(n - 1), b = pos.getY(n - 1), c = pos.getZ(n - 1);
    const dx = points[i].x - a, dy = points[i].y + lift - b, dz = points[i].z - c;
    const steps = Math.ceil(Math.hypot(dx, dy, dz));
    for (let j = 1; j <= steps && n < pos.count; j++) {
      const t = j / steps;
      pos.setXYZ(n++, a + dx * t, b + dy * t, c + dz * t);
    }
  }
  return n;
}

// A command owns these waypoints. Cache the upcoming wall profile only
// for the lifetime of the command and refresh after changes to solids.
const profiles = new WeakMap();
function preview(world, to, active) {
  const grid = world.grid;
  const cached = profiles.get(to);
  if (cached?.grid === grid && cached.frames === world.climbFrames && cached.version === grid.version)
    return cached.guide || !active ? cached : active;
  const link = grid.links?.find(l => l.id === to.link.id);
  if (!link?.a || !link.b) return active;
  const forward = Math.hypot(to.x - link.b.x, to.z - link.b.z) <= Math.hypot(to.x - link.a.x, to.z - link.a.z);
  const from = forward ? link.a : link.b;
  const plan = world.climbFrames?.get(`${link.id}:${forward ? 'ab' : 'ba'}`);
  const guide = plan?.segs.length ? holdGuide(plan) : null;
  const entry = { grid, frames: world.climbFrames, version: grid.version, x: from.x, z: from.z, guide,
    T: guide ? null : active?.T ?? unitClimbTrack(world, from, to) };
  profiles.set(to, entry);
  return guide || !active ? entry : active;
}

/** Keep both edges of each vertical step of the simulation's wall
 * envelope. On the long faces sample the actual gorge bed at intervals
 * instead of sending hundreds of 5 cm collision samples to the GPU. */
export function climbLine(world, waypoint, live, pos, n, lift) {
  const active = live?.wp === waypoint && live.T ? live : null;
  const leg = preview(world, waypoint, active);
  if (leg?.guide) return faceLine(leg.guide, active, pos, n, lift);
  if (!leg?.T.L) return n;
  const { T, x, z } = leg;
  const dx = (waypoint.x - x) / T.L, dz = (waypoint.z - z) / T.L;
  const start = leg === live ? leg.s / (leg.Leff || T.L) * T.len : 0;
  let last = 0;
  for (let i = 1; i < T.pts.length && n < pos.count; i++) {
    const p = T.pts[i], next = T.pts[i + 1], prev = T.pts[i - 1];
    if (next && p.s - last < .40 && !(p.d === prev.d && Math.abs(p.y - prev.y) > .08) &&
        !(p.d === next.d && Math.abs(p.y - next.y) > .08)) continue;
    last = p.s;
    if (next && p.s <= start) continue;
    const px = x + p.d * dx, pz = z + p.d * dz;
    pos.setXYZ(n++, px, p.y + (world.groundY?.(px, pz) ?? 0) + lift, pz);
  }
  return n;
}

/** Don't run an x-ray dash up the climber's uniform. Leave room for
 * the head and reaching hand on ascent and the trailing boot on descent.
 * Only shorten the climbing leg. Keep its landing and the next order. */
export function clearClimber(pos, n, pose) {
  if (!pose?.state?.onRungs || n < 2) return n;
  const weight = pose.state.onRungs * pose.w;
  let room = (pose.C.up ? 2.05 : .48) * weight;
  let i = 0;
  for (; i < n - 1; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const dx = pos.getX(i + 1) - x, dy = pos.getY(i + 1) - y, dz = pos.getZ(i + 1) - z;
    const d = Math.hypot(dx, dy, dz);
    if (d > room) {
      const t = room / d;
      pos.setXYZ(i, x + dx * t, y + dy * t, z + dz * t);
      break;
    }
    room -= d;
  }
  if (i) pos.array.copyWithin(0, i * 3, n * 3);
  return n - i;
}

/** Planar ladder and plank lines connect their real ends. A stair has
 * nosings and flat landings, so sample the same run as linkWalkY. */
export function ladderLine(world, waypoint, pos, n, lift, interval) {
  const { x, z, y, link } = waypoint;
  const sx = pos.getX(n - 1), sy = pos.getY(n - 1), sz = pos.getZ(n - 1);
  const end = y + (world.groundY?.(x, z) ?? 0) + lift;
  const stair = link.walk === 'stairs' && world.grid?.flights?.ofLink(link.id);
  const steps = Math.max(1, Math.ceil(Math.hypot(x - sx, end - sy, z - sz) / interval));
  for (let j = 1; j < steps && n < pos.count; j++) {
    const t = j / steps, px = sx + t * (x - sx), pz = sz + t * (z - sz);
    const h = stair ? lineAt(stair, (px - stair.ox) * stair.ux + (pz - stair.oz) * stair.uz) + lift
      : sy + t * (end - sy);
    pos.setXYZ(n++, px, h, pz);
  }
  if (n < pos.count) pos.setXYZ(n++, x, end, z);
  return n;
}
