/**
 * Canonical event → sound handlers (the runtime side of sfx-events.js). Each handler resolves the
 * payload to §9.3 SFX ids / §9.4 voice keys and calls the audio object's playSfx / startLoop / say.
 * @module audio/event-map
 */

import { trapFoley } from './trap-foley.js';
import { SFX } from './manifest.js';
import { CRY_KEYS, cryOf, speakerOf } from './voice-lines.js';
import { isAnimal } from '../ai/bcd-ranks.js';
import { gustWhooshGain } from './wind-bed.js';

/** CONFIG.weapons keys (and vehicle weapons) → shot SFX. */
export const WEAPON_SFX = Object.freeze({
  pistol: 'pistol_shot', rifle: 'rifle_shot', sniper: 'sniper_shot', smg: 'smg_burst', thompson: 'smg_burst',
  mp40: 'mp40_burst', mg: 'mg_burst', mg42: 'mg_burst', machinegun: 'mg_burst', harpoon: 'harpoon_fire',
  tank_mg: 'tank_mg', tankmg: 'tank_mg', boat_mg: 'boat_mg', cannon: 'tank_cannon', tank_cannon: 'tank_cannon',
  torpedo: 'torpedo_launch', grenade: 'grenade_throw',
});
export function weaponSfx(w) {
  const k = String(w || 'rifle').toLowerCase();
  return WEAPON_SFX[k] || (k.includes('mg') ? 'mg_burst' : k.includes('pistol') ? 'pistol_shot' : k.includes('sniper') ? 'sniper_shot' : 'rifle_shot');
}

/** Ability id (substring match, first wins) → [start sfx, end sfx]. */
const ABILITY_SFX = [
  ['dig', ['dig_snow', null]], ['bury', ['dig_snow', null]], ['carry', ['body_drag', 'body_drop']], ['drag', ['body_drag', 'body_drop']],
  ['barrel', ['barrel_lift', 'barrel_set']], ['bomb', ['bomb_plant', null]], ['trap', ['trap_set', null]],
  ['cutter', ['cutters_snip', null]], ['wire', ['cutters_snip', null]],
  // (the raft's hiss is not at the start / end of the action: 'raft:hiss' when the cord is pulled / the valve opened)
  ['raft', [null, null]],
  ['syringe', ['syringe', null]], ['inject', ['syringe', null]], ['knife', ['knife_stab', null]], ['grenade', ['grenade_pin', null]],
  ['pistol', ['pistol_draw', 'pistol_holster']], ['decoy', ['decoy_beep', null]], ['switch', ['switch_throw', null]],
  ['valve', ['valve_turn', null]], ['climb', ['climb_scrape', null]],
];
export function abilitySfx(id, phase) {
  const k = String(id || '').toLowerCase();
  const row = ABILITY_SFX.find(([m]) => k.includes(m));
  return row ? row[1][phase === 'end' ? 1 : 0] : null;
}
/** Ability id → role special_* voice key (§9.4). */
const ABILITY_VOICE = { decoy: 'special_decoy', dig: 'special_dig', barrel: 'special_barrel', raft: 'special_raft', dive: 'special_dive',
  detonat: 'special_detonate', drive: 'special_drive', heal: 'special_heal', uniform: 'special_uniform', distract: 'special_distract' };
function abilityVoice(id) {
  const k = String(id || '').toLowerCase();
  const m = Object.keys(ABILITY_VOICE).find((s) => k.includes(s));
  return m ? ABILITY_VOICE[m] : 'ack_act';
}

/** Vehicle type → [start one-shot, idle loop, drive loop]. */
export function vehicleSfx(v) {
  const t = String(v?.type || v?.vehicleType || '').toLowerCase();
  if (t.includes('tank') || t.includes('halftrack')) return [null, 'tank_engine', 'tank_tracks'];
  if (t.includes('boat') || t.includes('launch')) return [null, 'boat_engine', 'boat_engine'];
  if (t.includes('raft')) return [null, null, null];
  if (t.includes('motor') || t.includes('bike')) return [null, 'motorbike', 'motorbike'];
  if (t.includes('autogyro')) return [null, 'autogyro', 'autogyro'];
  if (t.includes('plane')) return [null, 'plane_engine', 'plane_engine'];
  if (v?.vehicleKind === 'emplacement') return [null, null, null];
  return ['truck_start', 'truck_idle', 'truck_drive'];
}

/**
 * Per-vehicle engine audible radius (m) from the mission spawn (`engineAudible`, e.g. M2 pboat 60 m,
 * §7.5 "Engine audible at 60 m"), or undefined → the generic view-width falloff.
 */
export function engineRange(v) {
  const r = Number(v?.spawn?.engineAudible ?? v?.engineAudible);
  return r > 0 ? r : undefined;
}

const STEP_TERRAIN = { snow: 'step_snow', sand: 'step_sand', mud: 'step_grass', grass: 'step_grass', road: 'step_road',
  rock: 'step_road', gravel: 'step_road', concrete: 'step_road', wood: 'step_wood', water: 'step_water', shallow: 'step_water' };
export function stepSfx(terrain, stance) {
  if (stance === 'crawl') return 'crawl_rustle';
  return STEP_TERRAIN[String(terrain || '').toLowerCase()] || 'step_grass';
}

const THEATER_STEP = { snow: 'step_snow', desert: 'step_sand' };
const ROLES = ['greenberet', 'sniper', 'diver', 'sapper', 'driver', 'spy'];
/**
 * What a mission needs decoded (per-mission loading, realism-pipeline v2 §1.5.0): every one-shot the
 * gameplay can emit, footsteps only for the surfaces present, vehicle engines only for the vehicle types
 * present, water foley only with water; beds are streamed and excluded here. `speakers` = voice packs.
 * @returns {{ids:string[], speakers:string[]}}
 */
export function missionAudio(def = {}) {
  const terr = (def.terrain || []).map((t) => String(t.terrain || '').toLowerCase());
  const water = !!def.water || terr.some((t) => t === 'water' || t === 'shallow');
  const ids = new Set();
  for (const [id, d] of Object.entries(SFX)) {
    if (d.bed || /^step_/.test(id) || d.cls === 'vehicle' || (d.bus === 'ambience' && d.loop)) continue; // positional beds: below
    if (!water && /^(underwater|dive_|row_stroke|splash_|raft_|bullet_impact_water|fish_)/.test(id)) continue;
    ids.add(id);
  }
  ids.add(THEATER_STEP[def.theater] || 'step_grass');
  for (const t of terr) { const st = STEP_TERRAIN[t]; if (st) ids.add(st); }
  ['step_road', 'step_wood', 'crawl_rustle'].forEach((i) => ids.add(i));
  if (def.id === 'm15') ids.add('step_metal');
  for (const v of def.vehicles || []) for (const i of vehicleSfx(v)) if (i) ids.add(i);
  for (const [id] of def.ambience || []) if (SFX[id] && !SFX[id].bed) ids.add(id); // mission layers (M3 waterfall)
  if ((def.vehicles || []).some((v) => /train/.test(String(v.type || v.vehicleType)))) ids.add('train_pass');
  const roles = new Set((def.commandos || []).map((c) => c.role).filter((r) => ROLES.includes(r)));
  const speakers = [...(roles.size ? roles : ROLES), 'ger'];
  return { ids: [...ids], speakers };
}

/** Enemy brain state → German bark (§9.4) on entering it. */
export const STATE_BARK = Object.freeze({
  INVESTIGATE: 'ger_suspicious', TRACKS: 'ger_suspicious', DECOY: 'ger_suspicious', COMBAT: 'ger_combat',
  ARREST: 'ger_arrest', DISTRACTED: 'ger_distracted', ALARM_RUN: 'courier',
  suspicious: 'ger_suspicious', investigate: 'ger_suspicious', combat: 'ger_combat',
});
// A trap can spring far from its setter. Leave the guard's cry and the steel alone.
const QUIP_KILLS = new Set(['knife', 'syringe', 'injection', 'strangle', 'garrote', 'harpoon']);
const key = (o, p) => `${p}:${o?.id ?? o?.tag ?? `${Math.round(o?.x ?? 0)},${Math.round(o?.z ?? 0)}`}`;
const isCommando = (u) => u?.kind === 'commando';
const isEnemy = (u) => u?.kind === 'enemy';
/** A German soldier who can cry out (not a dog or a BCD animal). */
const crier = (u) => isEnemy(u) && speakerOf(u) === 'ger' && !isAnimal(u);
/** Seconds a silent killer waits before his quip ("Sleep tight."): the victim's choked cry is heard first. */
export const QUIP_AFTER_CRY = 0.5;

/**
 * Subscribe every SFX/voice handler. Returns the unsubscribe functions.
 * @param {object} a the audio object (createAudio)
 * @param {import('../core/events.js').EventBus} events
 */
export function installHandlers(a, events) {
  const subs = [];
  // (sound only: under a deferring host — Game.step deferVisuals — a sound starts at the next frame, not inside the tick)
  const on = (t, fn) => subs.push(events.onLate ? events.onLate(t, (e = {}) => fn(e, t)) : events.on(t, (e = {}) => fn(e, t)));
  const sfx = (id, pos, event, o) => id && a.playSfx(id, pos, { event, ...o });

  // Wind (step 4w): gust whooshes (ambience bus, gated by "nature sounds"; strong fronts only, one per 45 s at most,
  // soft — wind-bed.js gustWhooshGain) and the halyard clank at flags
  on('wind:gust', (e, t) => {
    if (a.options?.natureSounds === false) return;
    const gain = gustWhooshGain(e, a.now(), a._gustAt);
    if (!gain) return;
    a._gustAt = a.now();
    sfx('wind_gust', null, t, { bus: 'ambience', gain, dedupe: 0 });
  });
  on('wind:flag', (e, t) => sfx('flag_clank', e, t, { gain: 0.6 + 0.4 * Math.min(1, e.gust || 0) }));
  // Ambient ducks (ambience bus, "Nature sounds"): a quiet call now and then (≥ 5 s apart whoever calls, pitch varied a
  // little per bird), and one flurry of wings and splashes when a flock takes off (the members flush a beat apart)
  on('ambient:call', (e, t) => {
    if (a.options?.natureSounds === false) return;
    const id = e.species === 'eider' ? (e.hen ? 'eider_grunt' : 'eider_coo') : e.species === 'mallard' ? 'mallard_quack' : null;
    if (!id || a.now() - (a._duckCallAt ?? -1e9) < 5) return;
    a._duckCallAt = a.now();
    const v = Math.abs(Math.sin((e.x || 0) * 12.9898 + (e.z || 0) * 78.233)) % 1;
    sfx(id, e, t, { bus: 'ambience', dedupe: 0, rate: 0.93 + 0.14 * v });
  });
  on('ambient:fishjump', (e, t) => {
    if (a.options?.natureSounds === false || a.now() - (a._fishJumpAt ?? -1e9) < 2) return;
    a._fishJumpAt = a.now();
    sfx('fish_splash', e, t, { bus: 'ambience', dedupe: 0, rate: Math.max(0.75, Math.min(1.35, 1.25 - (e.size || 0.3))) });
  });
  on('ambient:flush', (e, t) => {
    if (e.kind !== 'duck' || a.options?.natureSounds === false || a.now() - (a._duckFlushAt ?? -1e9) < 1.5) return;
    a._duckFlushAt = a.now();
    sfx('duck_takeoff', e, t, { bus: 'ambience', dedupe: 0 });
  });
  // Movement / bodies
  on('unit:step', (e, t) => { a.lastStepEvent = a.now(); sfx(stepSfx(e.terrain, e.stance ?? e.unit?.stance), e.unit, t); });
  on('footprint', (e, t) => { if (a.now() - a.lastStepEvent > 2) sfx(stepSfx(e.terrain), e, t, { gain: 0.8 }); });
  on('unit:stance', (e, t) => { if ((e.stance ?? e.to) === 'crawl') sfx('crawl_rustle', e.unit, t); });
  on('unit:climb', (e, t) => {
    // Quay contacts follow the soles. Releasing a steering key can
    // reissue the same link without either foot taking another step.
    if (!e.unit?._ladder?.link?.quay) sfx(e.kind === 'ladder' ? 'ladder' : 'climb_scrape', e.unit, t);
  });
  const trap = a._trapFoley = trapFoley(a,events,subs);
  on('ability:start', (e, t) => {
    if (e.id==='trap' && trap.relayed(e)) return;
    sfx(abilitySfx(e.id, 'start'), e.target && Number.isFinite(e.target.x) ? e.target : e.unit, t);
  });
  on('ability:end', (e, t) => sfx(abilitySfx(e.id, 'end'), e.unit, t));
  // the Marine's raft (abilities/raft-actions.js): the CO2 cord pulled — the gas rushing into the chambers — or the
  // valve opened, the air hissing out as the tubes collapse
  on('raft:hiss', (e, t) => sfx(e.kind === 'deflate' ? 'raft_deflate' : 'raft_inflate', e, t));
  // Water
  on('unit:water', (e, t) => {
    const u = e.unit, k = key(u, 'uw');
    if (e.what === 'enter') sfx('splash_in', u, t);
    else if (e.what === 'exit') { sfx('splash_out', u, t); a.stopLoop(k); }
    else if (e.what === 'dive') { sfx('dive_bubbles', u, t); a.startLoop(k, 'underwater_loop', u, { follow: u, event: t }); }
    else if (e.what === 'surface') { a.stopLoop(k); sfx('splash_out', u, t); }
    else if (e.what === 'row') sfx('row_stroke', u, t);
  });
  // Weapons
  on('shot', (e, t) => {
    const pos = e.from || e.shooter;
    const id = weaponSfx(e.weapon);
    if (SFX[id]?.burst && (a.engine?.files?.has(id) ?? false)) a.burst(key(e.shooter || pos, 'burst'), id, pos, { event: t });
    else sfx(id, pos, t);
    if (id === 'sniper_shot') a.after(0.8, () => sfx('sniper_bolt', pos, t));
  });
  on('hit', (e, t) => {
    let id = `bullet_impact_${e.surface || 'dirt'}`;
    if (e.target && (isCommando(e.target) || isEnemy(e.target))) id = 'bullet_impact_flesh';
    if (/raft/.test(e.target?.type || '')) id = 'raft_hit_hiss';
    if (e.weapon === 'harpoon') id = 'harpoon_hit';
    sfx(id, Number.isFinite(e.x) ? e : e.target, t);
  });
  on('projectile:bounce', (e, t) => sfx('grenade_bounce', e, t));
  // Explosives
  on('bomb:armed', (e, t) => {
    const b = e.bomb || e;
    sfx('bomb_plant', b, t);
    if ((e.kind || b.kind) !== 'remote') a.bombs.set(key(b, 'bomb'), { bomb: b, start: a.simNow(), fuse: e.fuse ?? b.fuse ?? 10, next: a.simNow() });
  });
  on('bomb:detonate', (e, t) => sfx('detonator_click', e.unit, t));
  // the Sapper takes a placed charge back (house rule recoverCharges): the latch as the clock / arming switch goes off,
  // then the charge into the knapsack (the plant's leather pouch); a time bomb's tick loop ends with it
  on('bomb:disarmed', (e, t) => {
    a.bombs.delete(key(e.bomb || e, 'bomb'));
    sfx('bomb_disarm', e, t);
    a.after(0.35, () => sfx('bomb_plant', e.unit || e, t));
  });
  on('bomb:exploded', (e, t) => { a.bombs.delete(key(e.bomb || e, 'bomb')); sfx('explosion_big', e, t); });
  on('explosion', (e, t) => {
    const k = String(e.kind || '');
    const id = /grenade|shell|mine/.test(k) ? 'explosion_small' : /barrel/.test(k) ? 'barrel_explode' : 'explosion_big';
    sfx(id, e, t);
    if (id === 'explosion_big') a.after(0.6, () => sfx('debris_rain', e, t));
  });
  on('structure:destroyed', (e, t) => {
    if (e.cause === 'ram') return; // a gate smash: gate:smash plays the splintering, not a collapse boom
    if (e.type === 'fence-gap') return; // a hole cut in the wire: silent (each snip played as a device event)
    const pos = e.x != null ? e : e.structure || e.prop;
    if (/dam/.test(e.type || '') || e.id === 'dam') { sfx('dam_burst', pos, t); a.startLoop(key(e, 'flood'), 'flood_rush', pos, { event: t }); } else sfx('collapse', pos, t);
    // positional ambience that belonged to the structure (the M3 dam's falling water) ends with it
    for (const l of a.ambience || []) if (l.until && l.until === e.id) { l.handle?.stop?.(2.5); l.handle = null; l.ended = true; }
  });
  on('fire', (e, t) => (e.on === false ? a.stopLoop(key(e, 'fire'), 1) : a.startLoop(key(e, 'fire'), 'fire_loop', e, { event: t })));
  // Devices / doors / noises
  on('device', (e, t) => {
    const id = e.sfx;
    if (!id) return;
    if (SFX_LOOP.has(id)) { if (e.on === false) a.stopLoop(key(e, 'dev')); else a.startLoop(key(e, 'dev'), id, e, { event: t }); } else sfx(id, e, t);
  });
  // gate smash (§3.7 ramming addendum)
  on('gate:smash', (e, t) => {
    const metal = e.kind === 'wire';
    sfx(metal ? 'gate_thud_metal' : 'gate_smash', e, t);
    a.after(0.04, () => sfx('gate_hinge_snap', e, t));
    if (e.outcome === 'shatter') a.after(0.11, () => sfx('gate_hinge_snap', e, t));
    a.after(0.22, () => sfx(metal ? 'gate_thud_metal' : 'gate_thud', e, t));
  });
  on('gate:hold', (e, t) => { sfx('gate_thud', e, t); a.after(0.08, () => sfx('gate_creak', e, t)); });
  on('gate:thud', (e, t) => sfx(e.material === 'metal' ? 'gate_thud_metal' : 'gate_thud', e, t));
  on('gate:hinge', (e, t) => sfx('gate_hinge_snap', e, t));
  on('door', (e, t) => sfx(/hangar/.test(String(e.id)) ? 'hangar_door' : 'gate_creak', e.door || e, t));
  on('noise', (e, t) => {
    const id = { decoy: 'decoy_beep', phone: 'telephone_ring', horn: 'horn_car', bark: 'dog_bark', dog: 'dog_bark' }[e.kind];
    sfx(id, e, t);
  });
  // Vehicles
  on('vehicle:enter', (e, t) => {
    const v = e.vehicle, [start, idle] = vehicleSfx(v);
    sfx(start, v, t);
    if (idle) a.startLoop(key(v, 'veh'), idle, v, { follow: v, event: t, fadeIn: start ? 0.8 : 0.2, range: engineRange(v) });
  });
  on('vehicle:move', (e, t) => {
    const v = e.vehicle, [, , drive] = vehicleSfx(v);
    if (drive) a.startLoop(key(v, 'veh'), drive, v, { follow: v, event: t, rate: 0.8 + Math.min(0.6, (e.speed || 0) / 15), range: engineRange(v) });
  });
  // a multi-point turn (entities/vehicle-maneuver.js): the brakes at each change of gear, the engine lower in reverse
  on('vehicle:gear', (e, t) => {
    const v = e.vehicle, [, , drive] = vehicleSfx(v);
    sfx('brakes', v, t);
    if (drive) a.startLoop(key(v, 'veh'), drive, v, { follow: v, event: t, rate: e.reverse ? 0.7 : 0.82, range: engineRange(v) });
  });
  on('vehicle:stop', (e, t) => {
    const v = e.vehicle, [, idle] = vehicleSfx(v);
    if (idle) { sfx('brakes', v, t); a.startLoop(key(v, 'veh'), idle, v, { follow: v, event: t, range: engineRange(v) }); }
  });
  on('vehicle:exit', (e) => { if (!e.vehicle?.crew?.length && !e.vehicle?.operator) a.stopLoop(key(e.vehicle, 'veh'), 0.6); });
  on('vehicle:fire', (e, t) => sfx(weaponSfx(e.weapon), e.vehicle, t));
  on('vehicle:runover', (e, t) => sfx('runover_thud', e.victim || e.vehicle, t));
  on('vehicle:destroyed', (e, t) => { a.stopLoop(key(e.vehicle, 'veh'), 0.1); sfx('explosion_big', e.vehicle, t); a.startLoop(key(e.vehicle, 'fire'), 'fire_loop', e.vehicle, { event: t }); });
  on('train:pass', (e, t) => { sfx('horn_train', e.train, t); sfx('train_pass', e.train, t); });
  // Alarm (§4.9)
  on('alarm:start', (e) => {
    a._sirenStart(e);
    const w = a.world;
    const man = (w?.commandos || []).find((c) => c.alive !== false && c.selected) || (w?.commandos || []).find((c) => c.alive !== false);
    if (man) a.after(1.2, () => a.say(man, 'alarm'));
  });
  on('alarm:end', () => a._sirenStop(1.5));
  // UI / flow
  on('ui:click', (e, t) => sfx(SFX_UI.has(e.sfx) ? e.sfx : 'ui_click', null, t, { dedupe: 0.03 }));
  on('objective:update', (e, t) => sfx('pencil_scratch', null, t));
  on('mission:won', (e, t) => { sfx('stamp', null, t); if (e.promoted || e.rankUp) a.after(0.8, () => sfx('promotion', null, t)); });

  // Voices (§9.4)
  on('bark', (e) => a._bark(e));
  on('unit:selected', (e) => { const u = (e.units || [])[0]; if (isCommando(u) && !e.silent) a.say(u, 'select'); }); // (silent: the replay's own selection)
  on('unit:order', (e) => {
    const o = e.order || {};
    if (o.type === 'move') a.say(e.unit, 'ack_move');
    else if (o.type === 'ability') {
      if (o.id==='trap' && trap.relayed(e)) return;
      if (!a.say(e.unit, abilityVoice(o.id))) a.say(e.unit, 'ack_act');
    }
  });
  // bodies-design §C.7: a downed man's heartbeat follows him (faster once he fades); the carry thumps and drags
  const hb = (u) => `downed:${u?.id}`;
  on('unit:downed', (e, t) => { if (e.unit) a.startLoop(hb(e.unit), 'heartbeat', e.unit, { follow: e.unit, event: t }); });
  on('unit:revived', (e) => a.stopLoop(hb(e.unit), 0.6));
  on('bark', (e) => { if (e?.line === 'hurry' && e.about?.downed) a.startLoop(hb(e.about), 'heartbeat', e.about, { follow: e.about, rate: 1.7 }); });
  on('load:picked', (e, t) => sfx(e.mode === 'drag' ? 'body_drag' : 'barrel_lift', e.carrier, t));
  on('load:dropped', (e, t) => { if (e.how !== 'vehicle') sfx('body_drop', e.load || e.carrier, t); });
  // A hit commando grunts at once in his own voice ('pain', prio 5: cuts a select/ack line; his portrait flinches on
  // the same event, docs/talking-portraits.md §9). His "I'm hit!" ('hurt', 1.5 s cooldown) follows once the grunt
  // has finished, so the two never overlap; a hit inside the grunt's 0.4 s cooldown adds nothing.
  on('unit:damaged', (e) => {
    const u = e.unit;
    if (!u || (u.hp ?? 1) <= 0) return;
    // a wounded German cries out in his own voice (the category of the wound); the lethal hit cries on unit:killed
    if (isEnemy(u)) { if (crier(u)) a.say(u, CRY_KEYS[cryOf(e.cause)]); return; }
    const g = a.say(u, 'pain');
    if (g) a.after(Math.max(0.3, g.duration || 0.6), () => { if (u.alive !== false && (u.hp ?? 1) > 0) a.say(u, 'hurt'); });
  });
  // A dying German's cry, at the moment of the kill (a knife: the stab's hit frame, knife.js) and at his body: positional
  // on the voice bus (voices class: heard within 60 m of the view centre, the voice volume), no subtitle. It is audio
  // only: no world noise is emitted (BEL: a knife kill is silent to the AI; guards only hear world.emitNoise).
  on('unit:killed', (e) => {
    const u = e.unit, silent = QUIP_KILLS.has(String(e.cause || ''));
    // a man held with a hand over his mouth / a needle in his throat (the Spy's injection, abilities/spy.js): choked
    if (crier(u)) {
      const key = CRY_KEYS[cryOf(e.cause)], opts = u.muffledCry ? { force: true, muffle: true } : { force: true };
      if (e.cause==='trap') trap.cry(u, () => a.say(u,key,opts));
      else a.say(u,key,opts);
    }
    else if (isCommando(u) || u?.kind === 'guest') a.say(u, 'death', { force: true });
    if (isEnemy(u) && silent && isCommando(e.killer)) {
      const k = e.killer;
      a.after(QUIP_AFTER_CRY, () => a.say(k, 'act_kill'), { waitForMotion: true });
    }
  });
  // BCD knock-out (bcd-enemy.knockOut): the wind knocked out of him
  on('enemy:ko', (e) => { if (e.fresh !== false && crier(e.enemy)) a.say(e.enemy, CRY_KEYS.ko); });
  on('unit:held', (e) => { if (e.held !== false) a.say(e.unit, 'spotted'); });
  on('unit:captured', (e) => a.say(e.by?.[0] || e.by, 'ger_arrest'));
  on('enemy:challenge', (e) => { a.say(e.enemy, 'ger_halt'); if (isCommando(e.target)) a.after(0.5, () => a.say(e.target, 'spotted')); });
  on('enemy:state', (e) => {
    const k = STATE_BARK[e.to];
    if (k) a.say(e.enemy, k);
    // ("Nichts. Nur der Wind." — not from a man still alarmed: who found a body, heard a mate's man-down cry or alarm)
    else if ((e.to === 'RETURN' || e.to === 'return') && /SEARCH|INVESTIGATE|TRACKS|search|investigate/.test(e.from || '')
      && !e.enemy?.sawBody && !((e.enemy?.alertLevel ?? 0) >= 2)) a.say(e.enemy, 'ger_giveup');
  });
  // the Spy in an officer's tunic gets "Jawohl, Herr Offizier!"; Lark's small talk (lipstick: true) a reply to a young woman
  on('enemy:distracted', (e) => a.say(e.enemy, e.lipstick ? 'ger_smalltalk' : 'ger_distracted'));
  on('enemy:unmasked-spy', (e) => a.say(e.enemy, 'spy_unmask', { force: true }));
  on('reinforcements', (e) => { const u = e.units?.[0] || e.squad?.[0]; if (u) a.say(u, 'sergeant_order'); });
  return subs;
}

const SFX_LOOP = new Set(Object.values(SFX).filter((d) => d.loop).map((d) => d.id));
const SFX_UI = new Set(Object.values(SFX).filter((d) => d.bus === 'ui').map((d) => d.id));
