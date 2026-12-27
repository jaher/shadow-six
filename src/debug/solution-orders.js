/**
 * Re-play the inputs of a successful, tick-zero solution. The expensive part
 * of a solution is the author's search for the right moment to click. Those
 * searches can take seconds, during which a live planner must hold the clock.
 * Here the answers are just player orders and presentation cues on a timeline.
 * Every tick still goes through the driver's step, visibility checks and game.
 */
import { hashBytes, hashStr } from './gameplay-fingerprint.js';

const LAYERS = ['terrain', 'block', 'bridge', 'underpass', 'elev', 'navBlock', 'visBlock', 'hullBlock', 'noWalk', 'solid'];
// Firefox and Chromium disagree by up to 2.85e-14 m on the position
// of an M03 rotated hull. Compare measured dimensions in micrometres
// (angles in microradians), without touching the world or its exact
// diagnostic fingerprint. The small bias stabilizes half-unit ties.
const measured = (x) => typeof x === 'number' ? Math.round(x * 1e6 + 1e-5) : x;

/** A cheap tick-zero check. Ignore art LOD, render tier and floating-point
 * noise in the spawn positions. Include the actual measured walk/cover maps. */
export function orderKey(start, fields, solids) {
  const { id, seed, state, house, dims, goals, commands, enemies, vehicles } = start;
  const rules = Object.keys(house).sort().filter((k) => k !== 'physicsTier').map((k) => [k, house[k]]);
  const positions = (actors) => actors.map((r) => [...r.slice(0, -2), measured(r.at(-2)), measured(r.at(-1))]);
  const hulls = solids.map(({ owner, R, gone }) => [owner, gone, Object.entries(R).map(([k, v]) => [k, measured(v)])]);
  return hashStr(JSON.stringify([id, seed, state, rules, dims, goals, hulls, positions(commands), positions(enemies), positions(vehicles),
    LAYERS.map((k) => fields['grid.' + k] || 'null')]));
}

export function matchesOrders(w, dt, orders) {
  // A headless navcache lacks the live headroom restamp after destruction.
  // On M21 the V2 blasts otherwise leave a measurably different tank shot.
  return !!orders && !!w.game?.mapHandle && w.tick === 0 && w.time === 0 && dt === orders.dt && w.mission?.id === orders.id && orders.key === startKey(w);
}

export function startKey(w) {
  // Different hulls can occupy identical grid cells and still change a tank's
  // clearance or line of fire. Never reuse a click sequence on such a map.
  const fields = {};
  for (const k of LAYERS) if (w.grid[k]) fields['grid.' + k] = hashBytes(w.grid[k]);
  return orderKey({
    id: w.mission.id, seed: w.rng.seed, state: w.rng.state, house: w.house, dims: [w.width, w.depth],
    commands: w.commandos.map((c) => [c.role, c.tag, c.id, c.x, c.z]),
    enemies: w.enemies.map((e) => [e.tag, e.id, e.x, e.z]),
    vehicles: w.vehicles.map((v) => [v.tag, v.id, v.vehicleType, v.x, v.z]),
    goals: w.objectives.map((o) => o.id),
  }, fields, w.bodySolids?.list || []);
}

/** Decode an order at the tick it is issued. Entities may have spawned or
 * moved since tick zero, so resolve the reference on the live map now. */
function resolveOrder(w, order) {
  const ref = order.target;
  if (ref == null) return { ...order };
  if (typeof ref === 'object') return { ...order, target: { ...ref } };
  const target = w.byId(ref);
  if (!target || target.removed) throw new Error(`missing solution target ${ref} at tick ${w.tick}`);
  return { ...order, target };
}

/** Replay in order, including simultaneous actions and failed clicks which
 * can cancel an old move. Progress, win state and exposure are never supplied. */
export async function playOrders(D, orders, onStage, stopped) {
  let tick = 0;
  for (const [at, kind, a, b, quiet] of orders.rows) {
    if (at > tick) await D.waitTicks(at - tick);
    if (stopped?.()) return;
    tick = at;
    switch (kind) {
      case 'order': D.order(a, resolveOrder(D.world, b), !!quiet); break;
      case 'wait': D.waitNote(a); break;
      case 'stage': onStage(a, b); break;
      case 'checkpoint': D.checkpoint(a); break;
      case 'watchIdleRafts': D.watchIdleRafts(); break;
      case 'watchCrewedRafts': D.watchCrewedRafts(); break;
      case 'skip':
        if (!D.skipEscape()) throw new Error(`escape not available at tick ${at}`);
        break;
      // Direct orders in M02/M04 are not camera cues.
      case 'stop': D.c(a).stop(); break;
      case 'issued':
      case 'refused':
        if (!!D.c(a).issue(resolveOrder(D.world, b)) !== (kind === 'issued')) {
          throw new Error(`solution order changed at tick ${at} (${a} ${b.type})`);
        }
        break;
      default: throw new Error(`unknown solution event ${kind}`);
    }
  }
  if (tick < orders.ticks) await D.waitTicks(orders.ticks - tick);
}
