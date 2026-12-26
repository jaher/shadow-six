/**
 * Gameplay → character-library mapping (pure data + functions, no three.js): which clip plays for a gameplay
 * animation name (docs/ARCHITECTURE.md model contract), which weapon prop a commando holds for an action, which enemy
 * look a spawn gets per theater, which guest body a guest role uses. Used by art/unit-model.js; unit-tested in node.
 * @module art/unit-anim-map
 */

import { seedKey } from '../core/mission-ids.js'; // (the coat hash takes the id a mission had before the 2026-12 renumbering)

/** Clip candidates (first one the character has wins) per gameplay name, for humans. */
const HUMAN = {
  idle: ['idle'], walk: ['walk'], run: ['run'], crawl_idle: ['crawl_idle'], crawl: ['crawl'], swim: ['swim', 'swim_idle'],
  dive: ['dive', 'swim'], aim: ['aim'], shoot: ['shoot'], stab: ['stab'], throw: ['throw'], punch: ['punch'],
  plant: ['plant'], climb: ['climb'], carry_idle: ['carry_idle'], carry_walk: ['carry_walk'], die: ['die'], dead: ['dead'],
  surrender: ['surrender', 'handsup_held'], salute: ['salute'], look_around: ['look_around', 'idle'], use: ['use'],
  // bodies-design §C.10 (derived clips: art/body-clips.js; the fallbacks keep a kit without them working)
  drag_walk: ['drag_walk', 'drag', 'walk'], drag_idle: ['drag_idle', 'crouch_idle', 'idle'], drag_grab: ['drag_grab', 'pickup', 'plant'],
  drag_release: ['drag_release', 'plant'], lift_to_shoulder: ['lift_to_shoulder', 'pickup', 'plant'],
  drag_to_shoulder: ['drag_to_shoulder', 'lift_to_shoulder', 'pickup'], shoulder_to_drag: ['shoulder_to_drag', 'put_down', 'plant'],
  put_down: ['put_down', 'plant'], downed_fall: ['downed_fall', 'die'], downed_idle: ['downed_idle', 'crawl_idle'],
  downed_crawl: ['downed_crawl', 'crawl'], revive_give: ['revive_give', 'use'], revive_receive: ['downed_idle', 'crawl_idle'],
  stand_up: ['stand_up', 'idle'], revive_up: ['get_up', 'stand_up', 'idle'], blast_fall: ['blast_fall', 'knockback', 'hit'], hit: ['hit', 'idle'],
  // the Sapper takes a placed charge back (house rule recoverCharges): the plant played back (art/body-clips.js)
  take_charge: ['take_charge', 'kneel_reach', 'plant'],
  // the Green Beret's explosive drum hugged in front of him (tools/characters/barrel, commandos_a library; the drum rides
  // his hands: art/barrel-carry.js): its walk, turning round on the spot, its stand, the pick-up and the set-down
  carry_barrel: ['barrel_walk', 'carry_walk'], carry_barrel_turn: ['barrel_turn', 'barrel_idle', 'carry_idle'],
  carry_barrel_idle: ['barrel_idle', 'carry_idle'], barrel_lift: ['barrel_lift', 'plant'], barrel_put_down: ['barrel_put_down', 'plant'],
};

/** Gameplay names a transported man plays whatever he was doing (dead, dying or downed). */
const LOAD_NAMES = new Set(['dead', 'die', 'downed_idle', 'downed_crawl', 'downed_fall', 'revive_receive', 'idle', 'crawl_idle']);
/** Dogs (dogkit clips: idle walk sniff_walk trot run sniff bark attack die dead sit). */
const DOG = {
  idle: ['idle'], walk: ['walk'], run: ['run'], crawl: ['sniff_walk'], crawl_idle: ['sit'], aim: ['bark'], shoot: ['bark'],
  punch: ['attack'], stab: ['attack'], die: ['die'], dead: ['dead'], look_around: ['sniff'], use: ['sniff'],
};
/** The circus animals (assets/characters/animals on the dog runtime; clips idle walk trot run attack die dead): the
 *  animal brain strikes with 'stab' (ai/animal-brain.js); walk / run pick walk, trot or run by ground speed. */
const ANIMAL = {
  idle: ['idle'], walk: ['walk'], run: ['run'], crawl: ['walk'], crawl_idle: ['idle'], aim: ['idle'], shoot: ['attack'],
  punch: ['attack'], stab: ['attack'], attack: ['attack'], die: ['die'], dead: ['dead'], look_around: ['idle'], use: ['idle'],
};
/** Locomotion names whose playback rate follows the unit's ground speed (feet planted). */
export const LOCOMOTION = new Set(['walk', 'run', 'crawl', 'swim', 'dive', 'carry_walk', 'carry_barrel', 'drag_walk', 'downed_crawl']);

const LONG = new Set(['kar98k', 'no4_sniper', 'harpoon_gun', 'mg34', 'mg42']);
const SMG = new Set(['thompson', 'mp40']);
const PISTOLS = new Set(['colt1911', 'walther_p38', 'luger', 'beretta']);
/** Carry class of a weapon prop: long | smg | pistol | knife | none (docs/crawl-animation.md §3.5). */
export function weaponClass(name) {
  return LONG.has(name) ? 'long' : SMG.has(name) ? 'smg' : PISTOLS.has(name) ? 'pistol' : name === 'knife' ? 'knife' : 'none';
}
/**
 * Prone clip candidates (stance 'crawl'): the low crawl / prone idle per carry class (a pistol stays holstered, so
 * pistol carriers crawl unarmed), prone aim and shoot per weapon, prone death.
 */
function proneAnim(name, wc, c) {
  const gun = wc === 'long' || wc === 'smg';
  switch (name) {
    case 'crawl': return gun ? ['crawl'] : wc === 'knife' ? ['crawl_knife', 'crawl_unarmed', 'crawl'] : ['crawl_unarmed', 'crawl'];
    case 'crawl_idle': case 'idle': case 'look_around': return gun ? ['crawl_idle'] : ['crawl_idle_unarmed', 'crawl_idle'];
    case 'aim': return wc === 'pistol' ? ['prone_pistol_aim', 'crawl_idle_unarmed', 'crawl_idle'] : gun ? ['prone_aim', 'crawl_idle'] : ['crawl_idle_unarmed', 'crawl_idle'];
    case 'shoot':
      if (wc === 'pistol') return ['prone_pistol_shoot', 'prone_pistol_aim', 'crawl_idle'];
      if (wc === 'smg') return ['prone_shoot_smg', 'prone_aim', 'crawl_idle'];
      return gun ? ['prone_shoot', 'prone_aim', 'crawl_idle'] : ['crawl_idle_unarmed', 'crawl_idle'];
    case 'die': return ['die_prone', 'die'];
    case 'dead': return ['dead_prone', 'dead'];
    // a device worked lying down (the M2 camp ladder lowered flat on the wall walk, a door): he stays down — the
    // standing 'use' clip drew him upright, in plain view, while the game had him lying hidden
    case 'use': return !c.actionId || c.actionId === 'use' ? (gun ? ['crawl_idle'] : ['crawl_idle_unarmed', 'crawl_idle']) : null;
    default: return null;
  }
}

/**
 * Clip candidates for a gameplay animation.
 * @param {string} name gameplay name (ARCHITECTURE contract)
 * @param {{dog?:boolean, animal?:string|null, faction?:string, role?:string, actionId?:string|null, stance?:string, carried?:boolean,
 *   load?:'shoulder'|'drag'|null, weapon?:string|null, weaponClass?:string, mounted?:boolean, waterLayer?:boolean}} [c]
 *   mounted: at a platform MG; waterLayer: the swim layer poses him in the water (art/swim-pose.js); load: how this man is being transported
 *   (bodies-design §C.10) — overrides his own clip; weapon: prop in hand (prone clips follow its carry class)
 * @returns {string[]} ordered candidates; the caller plays the first the character has (else 'idle')
 */
export function mapAnim(name, c = {}) {
  if (c.animal) return ANIMAL[name] || ['idle'];
  if (c.dog) return DOG[name] || ['idle'];
  if (c.load === 'drag' && LOAD_NAMES.has(name)) return ['being_dragged', 'dead'];
  if ((c.load === 'shoulder' || (c.carried && c.load == null)) && LOAD_NAMES.has(name)) return ['carried', 'dead'];
  const a = c.actionId || null;
  // the Marine's swim / dive pose is procedural (art/swim-pose.js): under it the mixer holds the upright treading
  // loop (its fingers, the harpoon gun on his back), not the UAL front crawl
  if (c.waterLayer && (name === 'swim' || name === 'dive')) return ['swim_idle', name];
  const prone = c.stance === 'crawl';
  if (prone) { const p = proneAnim(name, c.weaponClass || weaponClass(c.weapon), c); if (p) return p; }
  // a gunner at a platform MG (render/mg-mount.js) kneels behind its butt, hands on the grips, whatever he is doing there
  if (c.mounted && !/^(die|dead|hit|knockback)/.test(name)) return ['mg_kneel', 'kneel_shoot', 'idle'];
  // a wall climb posed on the face he climbs (art/wall-climb.js): the walk under the pose, not the one-metre mantle
  // (it froze on its last frame while he went up; the pose starts with the walk to the face)
  if (c.wallPose && name === 'climb') return ['walk', 'idle'];
  // LIGHTS OUT guests (tools/characters/guests clips): Tonino's own street throw for stones; Grethe's small talk, the
  // step-in when it starts and the held conversation while a soldier's eyes stay on her (Unit._lipstickTarget)
  if (name === 'throw' && c.role === 'tonino' && a === 'stone') return ['throw_stone', 'throw'];
  if (name === 'smalltalk') return ['smalltalk', 'talk', 'idle'];
  if (c.luring && (name === 'idle' || name === 'look_around')) return ['smalltalk_idle', 'idle'];
  switch (name) {
    case 'die': return ['die'];
    case 'dead': return ['dead'];
    case 'stab': return a === 'syringe' ? ['syringe', 'stab'] : ['stab'];
    case 'plant': return a === 'trap' ? ['set_trap', 'plant'] : a === 'decoyDrop' ? ['pickup', 'plant'] : ['plant'];
    case 'aim':
    case 'shoot': return c.role === 'sniper' && a === 'sniper' ? ['kneel_shoot', name] : HUMAN[name];
    case 'use':
      if (c.faction === 'enemy') return ['crouch_idle', 'use'];   // body check kneel (enemy-brain 'kneel' phase)
      if (a === 'shovel') return ['dig', 'bury', 'use'];
      if (a === 'uniform') return ['change_clothes', 'use'];
      if (a === 'cutters') return ['cut_wire', 'use'];
      if (a === 'enterVehicle' || a === 'leaveVehicle') return ['open', 'use'];
      if (a === 'detonate') return ['detonate', 'use'];
      return ['use'];
    default: return HUMAN[name] || [name, 'idle'];
  }
}

/** The pistol each commando draws (BEL: every commando carries one). */
const PISTOL = { spy: 'walther_p38', sapper: 'walther_p38', default: 'colt1911' };
/** Weapon a commando carries when no action asks for another (humanoid-real DEFAULT_WEAPON keys by character). */
export const CARRY_WEAPON = { greenberet: 'colt1911', sniper: 'no4_sniper', diver: 'harpoon_gun', sapper: 'walther_p38',
  driver: 'thompson', spy: 'walther_p38', guest: null, tonino: null, grethe: null };

/**
 * Weapon prop in hand for a commando action (null = keep the carry weapon; false = hands empty).
 * @param {string} role
 * @param {string|null} actionId abilities registry id
 * @returns {string|null|false}
 */
export function actionWeapon(role, actionId) {
  switch (actionId) {
    case 'knife': return 'knife';
    case 'syringe': return 'syringe';
    case 'pistol': return PISTOL[role] || PISTOL.default;
    case 'beretta': return 'beretta';   // Grethe's pocket pistol, out of the bag only for the Q shot (BCD)
    case 'sniper': return 'no4_sniper';
    case 'smg': return 'thompson';
    case 'harpoon': return 'harpoon_gun';
    case 'grenade': case 'timeBomb': case 'remoteBomb': case 'trap': case 'cutters': case 'shovel': case 'uniform':
    case 'firstAid': case 'decoyDrop': case 'detonate': case 'takeCharge': return false;   // clip-bound props (commandos_b) or empty hands
    default: return null;
  }
}

/**
 * The charge prop (commandos_b clip-bound: plant / take_charge) a Sapper's action puts in his hand: the time or remote
 * charge he sets (timeBomb / remoteBomb) or takes back (takeCharge: the kind of its target); null for anything else
 * (the bear trap is set with the same plant clip, empty-handed).
 * @param {string|null} actionId @param {any} [target] @returns {'time_bomb'|'remote_bomb'|null}
 */
export function chargeProp(actionId, target = null) {
  if (actionId === 'timeBomb') return 'time_bomb';
  if (actionId === 'remoteBomb') return 'remote_bomb';
  if (actionId === 'takeCharge') return target?.bombKind === 'remote' ? 'remote_bomb' : 'time_bomb';
  return null;
}

/** fnv1a 32-bit (same as the character pipeline's variety.js). */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

const LINE = new Set(['soldier', 'sentry', 'rifleman', 'tutorial']);
/**
 * Enemy look (manifest enemyTypes key or alias) for a mission spawn: desert line troops wear the Afrika Korps drill;
 * snow maps dress about half of the line troops in greatcoats / snow smocks (bible §5: Norway winter troops).
 * @param {{id?:string, soldierType?:string}} spawn
 * @param {string} theater mission theater ('temperate' | 'snow' | 'desert' | …)
 * @param {string|number} missionId
 */
export function lookType(spawn, theater, missionId) {
  const t = spawn.soldierType || 'soldier';
  if (!LINE.has(t)) return t;
  if (theater === 'desert') return 'afrika';
  if (theater === 'snow' || theater === 'winter') return fnv1a(`${seedKey(missionId)}:${spawn.id}:coat`) % 100 < 50 ? 'winter' : t;
  return t;
}

const GUESTS = ['mcrae', 'informer', 'gilbert', 'civ_tram_driver', 'prisoner_worker', 'prisoner_clerk', 'prisoner_farmhand', 'prisoner_oldman'];
const PRISONERS = GUESTS.filter((g) => g.startsWith('prisoner_'));
/**
 * Guest body for a guest id (McRae, the Informer, Gilbert, the tram driver; any other → one of the 4 prisoners, seeded).
 * @param {string|null} guestId
 */
export function guestCharacter(guestId) {
  const g = String(guestId || '').toLowerCase();
  const hit = GUESTS.find((k) => g === k || g.includes(k.replace('civ_', '').replace('prisoner_', '')));
  if (hit && !PRISONERS.includes(hit)) return hit;
  if (/tram/.test(g)) return 'civ_tram_driver';
  return hit || PRISONERS[fnv1a(g) % PRISONERS.length];
}

/** Mission number from a mission id ('m08' → 8, 'm12_x' → 12); 0 when none. */
export function missionNumber(id) {
  const m = String(id ?? '').match(/(\d+)/);
  return m ? +m[1] : 0;
}
