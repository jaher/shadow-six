/**
 * LIGHTS OUT mission 8 "Lights Out": mission-local glue (docs/expansion/e08.md §9). Installed once by `mission.script`
 * (after the set-pieces' lazy init; again on a quick load), everything read from `world.mission`:
 *
 *  - `ansbachSafe(world)`: the alarm-fail / first-light `unless` — Ansbach bound (cuffed), on strings, carried or aboard,
 *    or the S-boat wrecked. Read off the world each time (a comrade who frees him clears it).
 *  - the case (o2): done once a commando takes the key-table case off the duty room's map table.
 *  - first light: 120 s before the clock runs out a free Ansbach walks down to the S-boat's gangway (the visible
 *    warning); at zero she sails with him unless he is safe (missions/setpieces.js `timer`).
 *  - the gang: once both coal-quay guards are down (dead or out), the six internees walk to their hut and sit.
 *  - the flying boat (the extraction vehicle, spawned once o3 and o4 are done): the signal deck's watch (tw1 / tw2) sees
 *    her come down the Noor and raises the school `towerAlarmDelay` s after she lands (20 Hard, 40 Easy) unless both are
 *    down; the beacon sentry (m2) sees her stop beside him and raises the harbour at once unless he is down or held by
 *    Grethe's small talk; she waits `flyingBoatWait` s at the mole's end (60 Hard, 90 Easy) for the whole roster and
 *    Ansbach, then she has to go: the mission fails.
 *  - losses: Ansbach, Grethe or Tonino killed fails the mission.
 *  - the cast-off (design §9): when the S-boat sails (alarm-fail or first light) she slides off the quay in the 5 s end
 *    grace (art only).
 * The script's own state (the gang sent home, the flying boat's clocks, Ansbach's walk) is a set-piece (`e08_state`), so
 * a quick save keeps it and a load plays on from it.
 * Visuals (browser only, art/e08-dressing.js): the bluff, the school, the tower and its duty room, the harbour, the
 * S-boat, lights out, the dawn over the clock.
 * @module missions/scripts/e08
 */

import { FLYING_BOAT, SBOAT_GANGWAY, IT_HUT, ANSBACH_WALK } from './e08-layout.js';
import { runActions } from '../setpiece-actions.js';
import { SetPiece, registerSetpiece } from '../setpiece-base.js';
import { registerVehicleType } from '../../entities/vehicle.js';

/**
 * The flying boat (the extraction vehicle): it lands on the Noor and taxis to the mole's end on the extraction's
 * scripted drive (nobody steers it: spawned with `operators: []`), anyone boards it (`boardAny`), its men sit inside the
 * hull (`enclosed`), and nothing on the map can hurt it (`hits: 0`). The mission draws the aircraft over the placeholder
 * (art/e08-dressing.js), as e03 draws its ferry punt.
 */
registerVehicleType('sunderland', {
  kind: 'boat', model: 'raft', speed: 'plane', hits: 0, armor: 'heavy', size: [26, 3.6], occludes: false, enclosed: true,
  boardAny: true, seated: true, seats: 12,
});

/** First light (design §9): the visible clock. `t` per variant (1500 s Hard, 1700 s Easy). */
export const E08_TIMER = Object.freeze({
  t: 1500, label: 'FIRST LIGHT', message: 'ANSBACH HAS SAILED FOR NORWAY.', unless: (w) => ansbachSafe(w),
  warn: 120, warnMessage: 'The sky is greying over the Noor. The S-boat is warming her engines.',
});

/** The fail lines (design §6). */
export const E08_FAIL = Object.freeze({
  sailed: 'ANSBACH HAS SAILED FOR NORWAY.',
  ansbach: 'ANSBACH IS DEAD. THE INDEX DIES WITH HIM.',
  grethe: 'LARK IS DEAD.',
  tonino: 'TONINO IS DEAD. HE WAS GOING HOME.',
  boat: 'THE FLYING BOAT COULD NOT WAIT ANY LONGER.',
});

const alive = (u) => !!u && u.alive !== false && !u.removed;
/** Down for good or for now: dead, knocked out, cuffed, carried. */
export const down = (u) => !alive(u) || !!u.ko || !!u.carriedBy || u.state === 'carried';

/** Is the S-boat wrecked (the Sapper's charge at her engine hatch)? */
export function sboatWrecked(w) {
  const s = w.byId?.('sboat');
  return !!s && (!!s.destroyed || s.removed || (typeof s.hp === 'number' && s.hp <= 0));
}

/**
 * The S-boat cannot sail with him (design §9 `ansbachSafe`): Ansbach bound (cuffed), on strings, carried or aboard a
 * vehicle — or the S-boat wrecked. A knocked-out Ansbach who is not cuffed is not safe (his staff would carry him aboard).
 */
export function ansbachSafe(w) {
  if (sboatWrecked(w)) return true;
  const a = w.byId?.('ansbach');
  if (!alive(a)) return false;
  return a.ko === 'bound' || !!a.puppetOf || !!a.carriedBy || a.state === 'carried' || a.state === 'inVehicle';
}

/** Does a commando hold the case (o2)? */
export function caseHeld(w) {
  return (w.commandos || []).some((c) => c.documents?.includes('case'));
}

/** The script state's fields saved with the game. */
const SAVED = ['gangFled', 'landedT', 'towerRaised', 'stopT', 'beaconRaised', 'ansbachRun'];
const freshState = () => ({ gangFled: false, landedT: null, towerRaised: false, stopT: null, beaconRaised: false, ansbachRun: false });

/**
 * The script's saved state (mission `setpieces: [{type: 'e08_state', id: 'e08_state'}]`): World.serialize keeps it with
 * the game; a load hands it back to the script (which installs after the set-pieces' restored state on a quick load).
 */
export class E08State extends SetPiece {
  constructor(spec) { super(spec); this.st = null; }
  save() {
    const S = this.world?._e08 ?? this.st ?? freshState(), o = {};
    for (const k of SAVED) if (S[k] !== undefined) o[k] = S[k];
    return JSON.parse(JSON.stringify(o));
  }
  load(s) {
    this.st = { ...freshState(), ...(s || {}) };
    if (this.world?._e08) Object.assign(this.world._e08, JSON.parse(JSON.stringify(this.st)));
  }
}
registerSetpiece('e08_state', E08State);

/** Mark objective `id` done (once), with its line. */
function complete(w, id, text) {
  const o = (w.objectives || []).find((q) => q.id === id);
  if (!o || o.done) return;
  o.done = true; o.hidden = false;
  w.events.emit('objective:update', { objective: o });
  if (text) w.events.emit('message', { text, kind: 'objective' });
}

/** The gang walks to its hut once both its guards are down (design §9): they sit by its door and wait. */
function gangStep(w, st, dir) {
  if (st.gangFled) return;
  if (!down(w.byId('cq1')) || !down(w.byId('cq2'))) return;
  st.gangFled = true;
  const door = [IT_HUT.x, IT_HUT.z + IT_HUT.d / 2 + 1.4];
  let k = 0;
  for (const e of w.enemies) {
    if (e.soldierType !== 'pow' || !alive(e)) continue;
    if (dir) runActions(dir, [{ flee: [e.tag ?? e.id], to: [door[0] - 4.5 + (k++ % 6) * 1.8, door[1]], leave: false }]);
  }
}

/** First light's warning (design §9): a free Ansbach walks down to his boat (a visible warning, the end follows). */
function ansbachRun(w, st) {
  if (st.ansbachRun) return;
  st.ansbachRun = true;
  const a = w.byId('ansbach');
  if (!alive(a) || a.ko || a.puppetOf || a.carriedBy || a.vehicle || ansbachSafe(w)) return;
  const pts = [...ANSBACH_WALK, SBOAT_GANGWAY].map(([x, z]) => ({ x, z }));
  a.brain?.reinforce?.(pts, [pts.at(-1)]);
}

/** A sentry held by a distraction (Grethe's small talk, a stone, a pack): he is looking at it, not at the water. */
const HELD = new Set(['LIPSTICK', 'STONE', 'CIGS']);
const held = (u) => !!u?.brain && HELD.has(u.brain.state);

/** The flying boat (design §9): the watch on the tower, the beacon sentry, the wait at the mole's end. */
function boatStep(w, st, dir) {
  const v = w.byId?.('sunderland');
  if (!v || v.destroyed || v.removed) return;
  const m = w.mission || {};
  // she is down on the water once she has run past her touch-down point (the deck watch sees her land)
  if (st.landedT == null && v.x <= FLYING_BOAT.land.x) st.landedT = w.time;
  if (st.landedT != null && !st.towerRaised && w.time - st.landedT >= (m.towerAlarmDelay ?? 20)) {
    st.towerRaised = true;
    const watch = ['tw1', 'tw2'].map((id) => w.byId(id)).filter((u) => !down(u));
    if (watch.length && !w.scriptFail) {
      w.events.emit('message', { text: 'The signal deck has seen the flying boat!', kind: 'warn' });
      w.alarm?.raise('z_school', 'flyingBoat', watch[0].x, watch[0].z, { sensor: 'seen' });
    }
  }
  // stopped at the mole's end
  const stopped = Math.hypot(v.x - FLYING_BOAT.stop.x, v.z - FLYING_BOAT.stop.z) < 2.5 && !v.path && !v.goal;
  if (!stopped) return;
  if (st.stopT == null) st.stopT = w.time;
  // the beacon sentry, 8 m from her door: any moment he is free (not down, not held by a distraction) he raises the harbour
  if (!st.beaconRaised) {
    const m2 = w.byId('m2');
    if (!down(m2) && !held(m2) && !w.scriptFail) {
      st.beaconRaised = true;
      w.events.emit('message', { text: 'The beacon sentry shouts at the flying boat!', kind: 'warn' });
      w.alarm?.raise('z_harbour', 'flyingBoat', m2.x, m2.z, { sensor: 'seen' });
    }
  }
  if (w.time - st.stopT > (m.flyingBoatWait ?? 60) && !w.scriptFail) dir?.fail?.(E08_FAIL.boat);
}

/** mission.script: installed once per world (a quick load re-runs it on the rebuilt world). */
export function e08Script(w, dir) {
  const piece = dir?.get?.('e08_state') ?? null;
  const saved = piece?.st ? JSON.parse(JSON.stringify(piece.st)) : freshState();
  const st = w._e08 = { ...freshState(), ...saved };
  // o2: the case off the map table (or already in a commando's hands: a save taken after)
  w.listen('documents:taken', (p) => { if (p?.by?.kind === 'commando' && (p.item?.tag ?? p.item?.id) === 'case') complete(w, 'o2', 'The case: the last of Referat N\'s key tables.'); });
  if (caseHeld(w)) complete(w, 'o2');
  // losses that end the mission
  w.listen('unit:killed', (p) => {
    const u = p?.unit;
    if (!u || w.scriptFail) return;
    if (u.tag === 'ansbach' || u.spawn?.id === 'ansbach') dir?.fail?.(E08_FAIL.ansbach);
    else if (u.role === 'grethe') dir?.fail?.(E08_FAIL.grethe);
    else if (u.role === 'tonino') dir?.fail?.(E08_FAIL.tonino);
  });
  // first light's warning: a free Ansbach goes down to his boat
  w.listen('mission:timer', (p) => {
    if (p?.warn) ansbachRun(w, st);
    if (p?.expired && !p.held) castOff();
  });
  w.onBelTick(() => {
    gangStep(w, st, dir);
    boatStep(w, st, dir);
  });
  // the S-boat casts off when Ansbach sails (alarm-fail, first light): dressed by the art in the end grace
  function castOff() { st.castOff = w.time; w._e08Art?.castOff?.(w); }
  w.listen('mission:alarmFail', castOff);
  w.listen('objective:update', ({ objective: o }) => { if (o?.id === 'o3' && o.done) w._e08Art?.lightsOut?.(w); });
  if (w.scene && !w._e08Visuals) e08Visuals(w);
}

/** The mission's scenery (browser only; idempotent). */
function e08Visuals(w) {
  w._e08Visuals = true;
  return import('../../art/e08-dressing.js').then(({ buildE08Art }) => buildE08Art(w));
}
e08Script.visuals = (w) => (w.scene && !w._e08Visuals ? e08Visuals(w) : null);
