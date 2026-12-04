/**
 * Set-piece mechanics for BEL missions 4-20 (design-spec §7.1, §7.7, §8.1). Owned by MISSIONS.
 * Mission authors write data (+ an optional small script); this module runs it:
 *
 *   setpieces: [{type, id, ...}]      one entry per scripted mechanism (types: setpiece-types*.js, SETPIECE_TYPES)
 *   triggers:  [{on, match?, when?, once?, delay?, do:[actions]}]   event → actions (see runAction)
 *   alarmFail: {events:['DETONATE'], message} | {event, message}    §8.1 alarm-fail scripts (M12/M15/M16/M13)
 *              + `zones: ['yard', …]` (any alarm event raised in one of these zones fails too: a hostage set piece) and
 *              `onFail(world, payload)`; every alarm-fail first emits 'mission:alarmFail' {zone, event, cause, x, z,
 *              reason} so a trigger / script can dress it (a volley) during the end grace; `unless(world, payload)`:
 *              while it returns true an alarm costs nothing (a hostage already safe, BCD e08: the officer in handcuffs)
 *   timer: {t, label?, message?, unless?, warn?, warnMessage?}   a visible mission clock (BCD e08 "first light"): at
 *              `t` s the mission fails with `message` unless `unless(world)`; `world.missionTimer` {label, remaining}
 *              feeds the HUD; 'mission:timer' {warn} at `warn` s left, {expired, held, reason} at zero
 *   script(world, director)           optional per-mission hook, called once after the lazy init
 *   script.visuals(world)             optional: the script's scenery alone (idempotent, no sim state; may return a
 *                                     promise — a sliced job), built by Game.loadMission as the load ends; the
 *                                     script's own call then finds it built
 *
 * Every set-piece is an Entity of kind 'setpiece' (no update list): World.serialize saves it by id, so its
 * state survives quick save/load; the director ticks them at 20 Hz on world.onBelTick (§10.1). Ids that point
 * at vehicles/enemies are resolved lazily on the first tick (units spawn after the map is built).
 * A scripted mission failure sets `world.scriptFail = reason` (Game._lossCondition turns it into a loss).
 * @module missions/setpieces
 */

import { SetPiece, SETPIECE_TYPES, registerSetpiece, inPoly, inArea, P } from './setpiece-base.js';
import { installTriggers, runDelayed, TriggerState } from './setpiece-triggers.js';
import './setpieces-transport.js';
import './setpieces-structures.js';
import './setpieces-hazards.js';
import './setpieces-bcd.js'; // BCD: papers on the table (evidence), burned on the alarm

export { SetPiece, SETPIECE_TYPES, registerSetpiece, inPoly, inArea, P };
export { cableCar } from './setpieces-transport.js';
export { Device, addDevice } from './setpiece-device.js';
export { ACTION_VERBS } from './setpiece-actions.js';

/**
 * Build the director for a world (called by map-builder after the grid/registries exist).
 * @returns {object|null} director (also `world.setpieces`)
 */
export function installSetpieces(world, mission, opts = {}) {
  const specs = mission.setpieces || [];
  const trig = mission.triggers || [];
  const af = mission.alarmFail;
  if (!specs.length && !trig.length && !af && !mission.timer && typeof mission.script !== 'function') return null;
  const pieces = [];
  world._spMeshes = opts.meshes !== false;
  for (const s of specs) {
    const Cls = SETPIECE_TYPES[s.type];
    if (!Cls) throw new Error(`[setpieces] unknown set-piece type "${s.type}"`);
    const p = new Cls(s);
    world.add(p);
    pieces.push(p);
    p.build(world, { meshes: opts.meshes !== false });
  }
  // trigger bookkeeping (fired counts, pending delays) is itself a set-piece so it is saved with the game
  const tstate = trig.length ? new TriggerState({ type: '__triggers', id: '__triggers' }) : null;
  if (tstate) { world.add(tstate); pieces.push(tstate); }
  const dir = {
    world, pieces, tstate, triggers: trig.map((t, k) => ({ ...t, k })), started: false,
    get: (id) => pieces.find((p) => p.tag === id) || null,
    /** Scripted mission failure (§8.1 alarm-fail scripts): Game ends the mission after its 5 s grace. */
    fail(reason) {
      if (world.scriptFail) return;
      world.scriptFail = reason || 'MISSION FAILED';
      world.events.emit('message', { text: world.scriptFail, kind: 'warn' });
    },
    /**
     * What the first 20 Hz tick does before it ticks: each piece's lazy init and its restored state (so 'start'
     * triggers see the saved fired counts), then the triggers, the alarm-fail rule and the mission script. A load runs
     * it as soon as the world is restored (save.js restore): the pieces' and triggers' listeners must be there from
     * the first tick after a load — an alarm raised before the director's first tick (a challenge running out on the
     * load's first tick) was missed, and e03's well, kennel and the Oberst's withdrawal never heard it.
     */
    prime() {
      for (const p of pieces) {
        if (p.removed) continue;
        if (!p.inited) { p.inited = true; p.init(); }
        if (p._pendingLoad) { const s = p._pendingLoad; p._pendingLoad = null; p.load(s); }
      }
      if (!dir.started) start();
    },
    tick(dt) {
      dir.prime();
      for (const p of pieces) if (!p.removed) p.tick(dt);
      runDelayed(dir, dt);
    },
  };
  world.setpieces = dir;
  const start = () => {
    dir.started = true;
    installTriggers(dir);
    installAlarmFail(dir, af);
    installTimer(dir, mission.timer);
    if (typeof mission.script === 'function') mission.script(world, dir);
  };
  world.onBelTick((dt20) => dir.tick(dt20));
  return dir;
}

/**
 * §8.1 alarm-fail: listed alarm events (fired by alarm zones or scripted runners) fail the mission; so does any alarm
 * event raised in one of the listed `zones` (zone-linked: an alarm anywhere else does not count).
 */
function installAlarmFail(dir, af) {
  if (!af) return;
  const events = new Set([].concat(af.events || [], af.event || []));
  const zones = new Set([].concat(af.zones || []));
  const msg = af.message || 'MISSION FAILED';
  dir.world.listen('alarm:zone', (p) => {
    if (!events.has(p.event) && !(p.zone != null && zones.has(p.zone))) return;
    if (dir.world.scriptFail) return;
    if (typeof af.unless === 'function' && af.unless(dir.world, p)) return; // (the hostage is already safe)
    if (zones.size || af.onFail) { // (the BEL forms fail exactly as before)
      dir.world.events.emit('mission:alarmFail', { ...p, reason: msg });
      if (typeof af.onFail === 'function') { try { af.onFail(dir.world, p); } catch (err) { console.error('[setpieces] alarmFail.onFail', err); } }
    }
    dir.fail(msg);
  });
}

/**
 * A visible mission clock (BCD e08 "first light"): `world.missionTimer` {label, remaining, t} counts down on the world's
 * time; at zero the mission fails with `message` unless `unless(world)` holds (then it simply stops). `warn` s before the
 * end 'mission:timer' {warn: true} goes out once (with `warnMessage` on the message line). Nothing to save: the end is a
 * fixed time and the state is re-derived from world.time on a quick load (the script re-installs it).
 */
function installTimer(dir, tm) {
  if (!tm || !(tm.t > 0)) return;
  const w = dir.world;
  const st = { label: tm.label || 'TIME', t: tm.t, warn: tm.warn ?? 0, remaining: Math.max(0, tm.t - (w.time ?? 0)), warned: (w.time ?? 0) >= tm.t - (tm.warn ?? -1), done: false, held: false };
  // (a quick load past the end with the clock held: it stays run out and held, not expiring a second time)
  if (st.remaining <= 0 && typeof tm.unless === 'function' && tm.unless(w)) { st.done = true; st.held = true; }
  w.missionTimer = st;
  w.onBelTick(() => {
    if (st.done) return;
    st.remaining = Math.max(0, st.t - w.time);
    if (!st.warned && tm.warn > 0 && st.remaining <= tm.warn) {
      st.warned = true;
      w.events.emit('mission:timer', { warn: true, remaining: st.remaining });
      if (tm.warnMessage) w.events.emit('message', { text: tm.warnMessage, kind: 'warn' });
    }
    if (st.remaining > 0 || w.scriptFail) return;
    st.done = true;
    st.held = typeof tm.unless === 'function' && !!tm.unless(w);
    w.events.emit('mission:timer', { expired: true, held: st.held, reason: st.held ? null : tm.message });
    if (!st.held) dir.fail(tm.message || 'TIME IS UP.');
  });
}
