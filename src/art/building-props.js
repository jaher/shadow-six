/**
 * Catalogue → building library bridge (ART integration 2). props.js `buildProp` asks this module for the realistic
 * GLB visuals of every catalogue type the library covers; GAMEPLAY footprints stay the catalogue/mission ones (the
 * visual is centred, rotated and scaled onto them, mismatches are logged in `buildingLog()`).
 *
 *   await prepareMissionArt(missionDef, { assets, quality });  // manifest + preload the mission's assets (browser only)
 *   const v = libraryVisual('barracks', params, ctx);            // null → keep the placeholder
 *
 * Variant choice: the mission's `variant` hint (VARIANT_HINTS) → candidate assets, theater-filtered, ranked by how well
 * their main footprint fits `w × d`, then a pick seeded by hash(mission id, structure id) → deterministic per mission.
 * @module art/building-props
 */

import * as THREE from 'three';
import { loadBuildingLibrary, preloadBuildings, createBuilding, buildingMeta, setBuildingZoom, expandBuildingNames } from './building-library.js';
import { setWindingMap } from './snow-winding.js';
import { clearDamBreach } from './dam-remnants.js';
import { keepApronOnFloor } from './roof-snow.js';
import { awaitGameplayInput } from '../engine/gameplay-inputs.js';
import { makeFlag, dressFlags, tickFlags } from './flags.js';
import { wreckBunker } from './bunker-ruin.js';
import { B, T } from '../world/grid.js';
import { fuelTankAsset, isFuelStructure, FUEL_VARIANTS } from './fuel-tanks.js';
import { pipeRunPairs, buildPipeRun } from './fuel-pipes.js';
import { attachFuelHooks, tickFuelHooks, resetFuelHooks } from './fuel-hooks.js';
import { setLibPreset } from './lib-tiers.js';
import { ruinRecipe, dressRuin } from './ruin-dress.js';
import { seedKey } from '../core/mission-ids.js';

/** Catalogue type → library type (same name unless listed). `null` = no library visual (placeholder). */
export const LIB_TYPE = { generator: null, telegraph_pole: null, radio_mast: null, sign: null, searchlight: null, lamp_post: null };

/**
 * Mission `variant` hints (design-spec §7.6 / building-inventory names) → preferred library assets.
 * `null` = the hint names something the library does not model yet → keep the placeholder.
 */
export const VARIANT_HINTS = {
  barracks: {
    timber_long: ['barracks_a', 'barracks_b', 'barracks_c'], log_garrison: ['barracks_b', 'barracks_c', 'barracks_a'],
    // M21 (Germany): German plank barrack huts; the range barracks is a Fachwerk house (Breisgau / Alsatian)
    hut_timber_barrack: ['hut_timber_barrack_a', 'hut_timber_barrack_b', 'hut_timber_barrack_c'],
    house_half_timber_turret: ['house_halftimber_d'],
  },
  hut: {
    sentry_box: ['guard_hut_b'], log_cabin: ['log_cabin_a', 'log_cabin_b'], relay_station: ['guard_hut_a', 'log_cabin_a'],
    guard_hut: ['guard_hut_a'], fishing_shed: ['fishing_shed_a', 'fishing_shed_b'], boathouse: ['naust_a', 'naust_b'],
    hut_timber_barrack: ['hut_timber_barrack_a', 'hut_timber_barrack_b', 'hut_timber_barrack_c', 'hut_timber_barrack_d'],
    open_shed_bench: null, // M21's range bench: drawn by its art module (the outhouses of M5 / M20 keep their library pick)
    sentry_box_m21: null, // M21's painted sentry boxes (art/m21-occupation.js buildSentryBox, swapped in by scripts/m21-art.js)
  },
  house: {
    timber_2storey: ['house_timber_a', 'house_timber_b', 'house_timber_c'], admin_brick: ['dam_house_a', 'dam_house_b', 'house_timber_c'],
    house_half_timber_steeple: ['house_halftimber_e'], house_half_timber_turret: ['house_halftimber_d'],
    // M21 castle masonry drawn by the mission's art module (missions/scripts/m21-art.js → art/castle-kit.js)
    castle_range_block: null, stair_tower: null, stair_block: null, chateau_wing: null, house_turret_small: null, castle_church: null,
    chateau_hq: ['chateau_hq'], // the Neo-Gothic chateau HQ (tools/blender/military/scripts/chateau_hq.py)
  },
  bunker: { surveillance: ['bunker'], mg_nest: ['mg_nest'] },
  watchtower: { timber_mg: ['watchtower'], turret_round_crenellated: null, bartizan_round_decor: null, mg_platform: null }, // mg_platform: art/mg-platform.js (procedural)
  hangar: { shed: ['barn_b', 'barn_a'] },
  ruins: { rubble: null, wall_ruin: null },
  bridge: { bridge_timber_moat: null, bridge_timber_moat_lanterns: null, footbridge_timber: null }, // (M21's: art/m21-castle.js)
  dam: { concrete_arch: ['dam_arch'] },
  gate: { barrier_boom: null, chainlink: null, plank_gate: null, // plank_gate: a pen's own leaf (M20), never the stockade gatehouse
    plank_double_gate: null, // M20's 4 m palisade gate: its own two plank leaves (props.js gateModel), not the 12 m gatehouse
    // squeezed to a third (a 1.8 m beam over a 1.4 m passage the base lorry could never drive through)
    jail_door_mesh: null }, // M10's cage door: the mesh leaf model (props.js gateModel), not a shrunken gatehouse
  fueltank: {}, // the fuel-tank family resolves its own variants (art/fuel-tanks.js)
  tent: {}, well: { well_village: null }, // well_village: M8's plateau village well, the kit's own (art/kit-props.js) on its r 0.9
  // Atlantic Wall (M14 art pass; reusable by M6/M7/M8/M10/M11/M16): the fit ranks the sizes, so one hint list
  // serves the small H612-type and the wide H679-type casemate
  casemate_gun: {
    casemate_embrasure: ['casemate_h612', 'casemate_h679'], gun_turret_block: ['gun_turret_block'], gun_pit_open: ['gun_pit_open'],
  },
  flat_roof_house: { barracks_concrete_2st: ['barracks_concrete_2st'] },
  sea_wall: { at_wall_segment: ['at_wall_segment'] },
  sign: { buoy_red: ['buoy_red'], sign_minen: ['sign_minen'], sign_sperrgebiet: ['sign_sperrgebiet'] },
  crates: {
    beach_tetrahedron: ['beach_tetrahedron'], dragons_teeth: ['dragons_teeth'], czech_hedgehog: ['czech_hedgehog'],
    // M14 art pass 2: battery ammunition dumps (cases, wicker shell baskets, cartridge containers) sized 6x4 / 3x2 / 4x3
    battery_stores: ['battery_stores_a', 'battery_stores_b', 'battery_stores_c'],
  },
};
Object.assign(VARIANT_HINTS.barracks, { barracks_concrete_2st: ['barracks_concrete_1st', 'barracks_concrete_2st'] });
// M18 art pass: the prison camp's iron back gate and the cage's mesh door are drawn by art/iron-gates.js (props.js gate),
// never the castle gatehouse the generic `gate` pick fitted onto them
Object.assign(VARIANT_HINTS.gate, { iron: null, jail_door_mesh: null });
VARIANT_HINTS.mobile_bridge = { mobile_bridge_sliding: null }; // M18: missions/scripts/m18-art.js draws the rolling bridge
Object.assign(VARIANT_HINTS.hut, { shed_concrete: ['shed_concrete'] });
// M5 art pass: the village privy is drawn by missions/scripts/m05-art.js (castle-kit plank privy), never the sentry box
VARIANT_HINTS.hut.outhouse_plank = null;
// LIGHTS OUT e07: the hamlet's dog kennel is drawn by art/e07-dressing.js (the library's kennel is M20's)
VARIANT_HINTS.hut.dog_kennel_tyrol = null;
// M21 art pass 2: the set dressing missions/scripts/m21-art.js draws (art/m21-dressing.js), never a library crate stack
Object.assign(VARIANT_HINTS.crates, { log_pile_spruce: null, sandbag_point: null, target_rack: null, flak_ammo_pallet: null,
  rangefinder_tripod: null, barrel_cases: null, ls_fire_point: null, wayside_cross: null });
// M7 art pass: missions/scripts/m07-art.js draws the burnt timber frames, the fish-drying racks and the slipway's timber
// gantry (never a brick townhouse ruin or four MG nests)
Object.assign(VARIANT_HINTS.ruins, { burned_timber: null, fish_drying_racks: null, tower_ruin: null, wall_dry_ruin: null }); // (M3's start ruin: art/ruin-tower.js)
VARIANT_HINTS.bunker.gantry_timber = null;
VARIANT_HINTS.ruins.brick_heap = null; // M16 art pass 2: a heap of bomb-broken brickwork (art/brick-rubble.js), never a whole ruined house
VARIANT_HINTS.house.hq_garage_range_brick = null; // M16 (10-29): the HQ's one-storey service range on the tram street, a kit brick range (every library house stands 9 m+)
VARIANT_HINTS.house.house_norse_compound = null; // the L-shaped tarred house, the red double house: m07-art.js parts
Object.assign(VARIANT_HINTS.house, { house_concrete_2st: ['house_coastal_normandy'], paris_custom: null });
Object.assign(VARIANT_HINTS.barracks, { paris_custom: null });
Object.assign(VARIANT_HINTS.bridge, { paris_custom: null });
Object.assign(VARIANT_HINTS.crates, { paris_custom: null });
Object.assign(VARIANT_HINTS.bunker, { blockhouse_small: ['blockhouse_small'] });
// M12 art pass (Tunis, manifest-tunis.json + the M12 desert set): the harbour HQ is a French-protectorate office block, the
// NW shed a corrugated dock warehouse, the minaret the Zitouna-style square shaft; the backdrop medina houses along the
// N edge (not walkable) take the lime-washed Tunis houses. Walkable medina houses keep the kit body (art/medina-kit.js).
Object.assign(VARIANT_HINTS.barracks, { barracks_desert_hq: ['hq_colonial_tunis'] });
Object.assign(VARIANT_HINTS.house, { warehouse_corrugated: ['warehouse_harbour_tunis'] });
VARIANT_HINTS.minaret = { minaret_octagonal: ['minaret_tunis'] };
Object.assign(VARIANT_HINTS.flat_roof_house, {
  medina_block_qubba: ['house_flat_white_c'], medina_facade_shutters: ['house_flat_white_a', 'house_flat_white_b'],
  medina_facade_awning: ['house_flat_white_b', 'house_flat_white_a'],
});
// Le Havre docks (M13 art pass, manifest-le-havre): Nissen huts, the brick tank garage, the brick lock-control shacks,
// the riveted sea-lock gate leaves and the dockside jib crane (a lattice pillar keeps the mission's 1.2 m crane foot)
Object.assign(VARIANT_HINTS.barracks, { nissen_hut: ['nissen_hut', 'nissen_hut_b'] });
VARIANT_HINTS.garage = { garage_brick: ['garage_brick'] };
VARIANT_HINTS.control_shack = { lock_control_shack: ['lock_control_shack', 'lock_control_shack_b'] };
VARIANT_HINTS.lock_gate = { sea_lock_gate: ['sea_lock_gate'] };
Object.assign(VARIANT_HINTS.bunker, { crane_dock_portal: ['crane_pillar'] });
// Tell el Eisa (M8 art pass, manifest-tell-el-eisa + -bridge): the red-tile adobe row houses (door N / door W builds),
// the squat riveted water reservoir (with its burst ruin) and the desert timber trestle over the wadi
Object.assign(VARIANT_HINTS.house, { house_adobe_redtile: ['house_adobe_redtile_n1', 'house_adobe_redtile_n2', 'house_adobe_redtile_n3', 'house_adobe_redtile_w1', 'house_adobe_redtile_w2'] });
Object.assign(VARIANT_HINTS.fueltank, { water_reservoir_round: ['water_reservoir_round'] });
Object.assign(VARIANT_HINTS.bridge, { bridge_timber_trestle: ['bridge_timber_trestle'] });
Object.assign(VARIANT_HINTS.crates, { supply_dump_desert: ['supply_dump_desert_a', 'supply_dump_desert_b'] });
Object.assign(VARIANT_HINTS.crates, { dock_cargo: ['dock_cargo_a', 'dock_cargo_b', 'dock_cargo_c', 'dock_cargo_d', 'dock_cargo_e', 'dock_cargo_f'], crates_barrels_row: ['dock_cargo_row'],
  boat_on_cradle: ['boat_on_cradle'] });

/**
 * Placeholder-art pass (tools/audit/placeholder-audit.mjs): mission variants that drew as grey catalogue boxes and
 * whose real-world counterpart the library models at a fitting size. Their gameplay nav stays the mission's
 * (footprints, walk heights): the asset's own roofs / ladders / climb edges are not added (world/map-library.js
 * `navOverridden`). Flat-roofed walkable houses keep the kit visual (art/kit-buildings.js): a library house of
 * another height would put the roof walkers inside it.
 */
export const PLACEHOLDER_HINTS = {
  villa: { hq_villa_brick: ['villa_hq'], mansion_hq_mansard: ['villa_hq_b', 'villa_hq'], mansion_hq_mansard_wing: ['villa_hq', 'villa_hq_b'] },
  cable_car_station: { lower: ['cable_station_lower'], upper_blockhouse: ['cable_station_upper'] },
  // a station's plank platform beside the rails (M17 / M19): the plain plank deck on its footprint, not the library's
  // T-pier — fitted onto a platform its T head stood out 4 m either side, over the track (rails clear, user 10-28)
  pier: { station_platform_planks: null },
  watermill: { watermill: ['watermill_a', 'watermill_b'] },
  lock_gate: { lock_gates: ['lock_gates'] },
  control_shack: { guard_hut_a: ['guard_hut_a'] },
  truss_bridge: { truss_bridge_maas: ['bridge_truss_maas'] },
  radio_mast: { wurzburg_dish: ['radar_dish_a'] },
  // Compiegne (M16 art pass, manifest-compiegne): the Second-Empire corner block in its three gameplay parts (W part
  // with the y 4.5 terrace, flat-roofed E part, round turret), the cream townhouse with its wine shop, the cemetery's
  // family chapel and chest tombs. Visual only: the balcony, roof R, ladders and doors stay the mission's
  house: { townhouse_corner_turret: ['townhouse_corner_w'], townhouse_round_turret: ['townhouse_corner_turret'],
    townhouse_stucco_shopfront: ['townhouse_fr_stucco'], mausoleum_chapel: ['mausoleum_chapel'] },
  flat_roof_house: { townhouse_corner_flat_roof: ['townhouse_corner_flat'] },
  crates: { sarcophagus: ['tomb_chest_a', 'tomb_chest_b', 'tomb_chest_c'] },
  // Oldenburg (M20 art pass, manifest-oldenburg): the coal mine's stilted timber office, the brick boiler house, the
  // base's corrugated-iron barracks, tall brick house and timber hut, the coal hopper, the round surveillance bunker,
  // the privy and the dog kennel; the three V-2 pads as their gameplay pieces (A4 rocket on the firing-table ring,
  // the Brennstand on its pad, the servicing tower). Visual only: footprints, doors, the deck and roofs stay the mission's
  barracks: { mining_office: ['mine_office_de'], barracks_corrugated_iron: ['barracks_corr_a', 'barracks_corr_b'] },
  hut: { coal_hopper: ['coal_hopper_de'], outhouse_privy: ['outhouse_de'], dog_kennel_box: ['kennel_de'] },
  bunker: { bunker_concrete_round: ['bunker_obs_de'] },
  v2_rocket: { v2_pad_gantry: ['v2_rocket_a4'] },
  launch_pad: { v2_firing_table: ['v2_table_de'] },
  rocks: { coal_heap: ['coal_heap_de'] },
  mine_building: { timber_adit: ['pithead_adit_de'] },
};
Object.assign(PLACEHOLDER_HINTS.crates, { pit_props: ['pit_props_de'] });
// (M20 second art pass: the open brick-and-board vehicle shed over the Panzer II, the narrow-gauge buffer stop and the
// cable-drum store by the pads; M9's tank shed names its own asset, so its look is unchanged)
PLACEHOLDER_HINTS.tank_shed = { tank_shed_open: ['tank_shed_de'] };
Object.assign(PLACEHOLDER_HINTS.crates, { rail_buffer: ['rail_buffer_de'], crates_cable_drums: ['cable_drums_de'] });
Object.assign(PLACEHOLDER_HINTS.house, { boiler_house: ['boiler_house_de'], house_tall_narrow_brick: ['house_tall_brick_de'], hut_timber_bigroof: ['hut_timber_de'] });
Object.assign(PLACEHOLDER_HINTS.radio_mast, { v2_service_gantry: ['v2_gantry_de'], crane_jib_yard: ['crane_jib_de'] });
for (const [type, hints] of Object.entries(PLACEHOLDER_HINTS)) {
  VARIANT_HINTS[type] ??= {};
  for (const [v, list] of Object.entries(hints)) if (!Object.prototype.hasOwnProperty.call(VARIANT_HINTS[type], v)) VARIANT_HINTS[type][v] = list;
}
/** Did this structure get its library visual through the placeholder-art hints (nav stays the mission's)? */
export const placeholderHinted = (type, p = {}) => !p.asset && !!PLACEHOLDER_HINTS[type]?.[p.variant];

/**
 * Does the mission opt this structure into a library visual by name (an explicit `asset`, or a `variant` the hints
 * map to assets)? Extra (§7.7) props only switch to the library on such an opt-in (art/props-extra.js).
 */
export function libraryHinted(type, p = {}) {
  if (p.asset) return true;
  const h = VARIANT_HINTS[type];
  return !!(h && p.variant != null && Object.prototype.hasOwnProperty.call(h, p.variant) && h[p.variant]);
}

/** Footprint kinds that describe the structure's body (used to fit the visual onto the gameplay footprint). */
const MAIN_KINDS = new Set(['building', 'bunker', 'sentry_box', 'tower_leg', 'tent', 'curtain_wall', 'wall', 'wire_fence',
  'gatehouse', 'bridge_deck', 'turret', 'tower', 'well', 'tank', 'hut', 'pier', 'dolphin', 'abutment', 'gate_passage']);

const S = { ready: false, failed: false, mission: null, structures: [], log: [], live: new Set(), quality: 'default' };

/** FNV-1a string hash → [0, 1). */
export function hash01(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ((h >>> 0) % 1000003) / 1000003;
}

/** Is the library loaded (manifest in memory)? Node / unit tests: never. */
export const libraryReady = () => S.ready;
/** Fit/variant log of the current mission (strings). */
export const buildingLog = () => S.log.slice();

/** Local extents of an asset's body: {w, d, cx, cz} in sidecar coords (x east, z south). */
export function assetExtents(name, deck = false) {
  const a = buildingMeta(name);
  if (!a) return null;
  if (deck === 'bridge' && a.bridge?.deck?.length >= 3) { // bridges / dams / piers: fit the walkable deck
    const xs = a.bridge.deck.map((q) => q[0]), zs = a.bridge.deck.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    return { w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
  }
  if (deck && a.walkableRoofs?.length) { // raised deck structures (watchtowers): fit the deck, legs may splay out
    const pts = a.walkableRoofs.flatMap((r) => r.points);
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    return { w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, deckY: Math.max(...a.walkableRoofs.map((r) => r.elev)) };
  }
  let fps = a.footprints.filter((f) => MAIN_KINDS.has(f.kind));
  if (!fps.length) fps = a.footprints;
  let pts = fps.flatMap((f) => f.points || []);
  if (a.bridge?.deck && !pts.length) pts = a.bridge.deck;
  if (!pts.length) pts = [[a.bbox.min[0], a.bbox.min[2]], [a.bbox.max[0], a.bbox.max[2]]];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { w: Math.max(0.2, x1 - x0), d: Math.max(0.2, z1 - z0), cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}

/** Does asset `name` suit the theater (its own tags, or a snow variant for snow maps)? */
function suits(name, theater) {
  const a = buildingMeta(name);
  if (!a || a.destroyed || a.snow) return false;
  if (!theater) return true;
  const th = theater === 'night' ? 'temperate' : theater;
  return a.theaters.includes(theater) || a.theaters.includes(th) || (theater === 'snow' && (!!a.snowVariant || a.theaters.includes('temperate')));
}

/** Catalogue type for the library (or null). */
export function libTypeOf(type) {
  if (!S.ready || S.disabled) return null;
  if (Object.prototype.hasOwnProperty.call(LIB_TYPE, type)) return LIB_TYPE[type];
  return S.manifest.types[type] ? type : null;
}

/**
 * Choose the library asset for a structure.
 * @param {string} type catalogue type
 * @param {object} p structure params ({id, variant, w, d, r, x, z, asset?})
 * @param {{theater?: string, missionId?: string}} [ctx]
 * @returns {{name: string, turn: number, ext: object, fit: number}|null} turn = extra 90° turns (0 | 1)
 */
export function pickAsset(type, p = {}, ctx = {}) {
  if (!S.ready || S.disabled) return null;
  // a structure drawn as a library vehicle (`vehicleArt`, art/static-vehicles.js) never takes a building as well
  // (M17's burnt car was a shrunken bombed house with ladders and roofs before the vehicle hid it)
  if (p.vehicleArt) return null;
  const M = S.manifest, theater = ctx.theater;
  let cands;
  const fuel = !p.asset && isFuelStructure({ ...p, type }) ? fuelTankAsset({ ...p, type }, { theater, structures: ctx.structures ?? S.structures, has: (n) => !!M.assets[n] }) : null;
  if (p.asset && M.assets[p.asset]) cands = [p.asset];                      // explicit asset name (mission override)
  else if (fuel) cands = [fuel];                                            // fuel-tank family (docs/fuel-tanks.md)
  else if (isFuelStructure({ ...p, type }) && FUEL_VARIANTS.includes(p.variant)) return null; // modelled family, asset not shipped
  else {
    const lt = libTypeOf(type);
    const hints = VARIANT_HINTS[type];
    const hinted = hints && p.variant != null && Object.prototype.hasOwnProperty.call(hints, p.variant);
    if (!lt && !(hinted && hints[p.variant])) return null; // catalogue types the library lacks: hinted variants only
    if (hinted) {
      if (hints[p.variant] === null) return null;
      cands = hints[p.variant].filter((n) => M.assets[n]);
      const th = cands.filter((n) => suits(n, theater));
      if (th.length) cands = th;
    } else if (typeof p.variant === 'string' && M.assets[p.variant]) cands = [p.variant];
    else cands = M.types[lt].variants.filter((n) => suits(n, theater));
  }
  if (!cands.length) return null;
  const w = p.w ?? (p.r != null ? p.r * 2 : null), d = p.d ?? (p.r != null ? p.r * 2 : null);
  const deckFit = /^(bridge|dam|pier|rail_bridge|truss_bridge|mobile_bridge)$/.test(type) ? 'bridge' : p.deckY != null || type === 'watchtower';
  const scored = cands.map((name) => scoreOf(name, w, d, deckFit, theater));
  let best = Math.min(...scored.map((s) => s.fit));
  // size fallback: no candidate within ±25 % per axis → a related, better-sized building of the same function
  const alts = !p.asset && w && d && Math.min(...scored.map((s) => s.err)) > FIT_OK ? (SIZE_ALTS[type] || []).filter((n) => M.assets[n] && !cands.includes(n) && suits(n, theater)) : [];
  if (alts.length) {
    const more = alts.map((name) => scoreOf(name, w, d, deckFit, theater)).filter((s) => s.fit + 0.12 < best);
    if (more.length) {   // the badly-sized hinted assets leave the pool
      const keep = scored.filter((s) => s.err <= FIT_OK);
      scored.length = 0; scored.push(...keep, ...more);
      best = Math.min(...scored.map((s) => s.fit));
    }
  }
  const pool = scored.filter((s) => s.fit <= best + 0.18);
  const key = `${ctx.missionId ?? S.mission ?? ''}|${p.id ?? `${type}@${p.x ?? 0},${p.z ?? 0}`}`;
  return pool[Math.floor(hash01(seedKey(key)) * pool.length)]; // (the id the mission had before the 2026-12 renumbering)
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Fit score of an asset on a w × d footprint: |ln| scale error summed over both axes (+ snow penalty). */
function scoreOf(name, w, d, deckFit, theater) {
  const ext = assetExtents(name, deckFit);
  let fit = 0, turn = 0;
  if (w && d) {
    const a = Math.abs(Math.log(w / ext.w)) + Math.abs(Math.log(d / ext.d));
    const b = Math.abs(Math.log(w / ext.d)) + Math.abs(Math.log(d / ext.w));
    // only turn when the aspect clearly asks for it (turning moves the doors to another face)
    if (b + 0.25 < a) { fit = b; turn = 1; } else fit = a;
  }
  const err = fit;
  if (theater === 'snow' && !buildingMeta(name).snowVariant) fit += 0.3; // prefer assets with a real snow version
  return { name, turn, ext, fit, err };
}

/** Summed |ln scale| above which the size fallback looks at related buildings (~ one axis off by 40 %). */
const FIT_OK = 0.33;
/**
 * Related buildings of the same function tried when no hinted asset is near the footprint's size (review: an 8 × 6 m
 * "timber barracks" squeezed a 12 m barracks to 0.67 × and its doors to 1.7 m).
 */
export const SIZE_ALTS = {
  barracks: ['log_cabin_b', 'house_timber_b', 'house_timber_a'],
  hut: ['log_cabin_a', 'log_cabin_b', 'guard_hut_a'],
  house: ['log_cabin_b', 'house_halftimber_b', 'house_timber_b'],
  hangar: ['barn_b', 'barn_a', 'station_rail_goods'],
};

/**
 * Real-world scale rules for a fitted building (review: soldiers are 1.8 m, doors must stay door-sized and windows
 * square): one near-uniform plan scale u (per-axis deviation ≤ 12 %, u within 0.72–1.4), height follows u but never
 * shrinks a door under 1.9 m (or its native height when lower) and never grows one past +15 %. Where the footprint is
 * further off, the visual overhangs / falls short of it slightly instead of distorting.
 * @returns {{sx: number, sy: number, sz: number}}
 */
export function fitScale(rawX, rawZ, maxDoorH = 0) {
  const u = clamp(Math.sqrt(rawX * rawZ), 0.72, 1.4);
  const sx = clamp(clamp(rawX, u / 1.12, u * 1.12), 0.72, 1.4), sz = clamp(clamp(rawZ, u / 1.12, u * 1.12), 0.72, 1.4);
  const lo = maxDoorH > 0 ? clamp(1.9 / maxDoorH, 0.85, 1) : 0.8;
  const sy = clamp(Math.sqrt(sx * sz), lo, maxDoorH > 0 ? 1.15 : 1.25);
  return { sx, sy, sz };
}

/** A structure's `artFill` as [along w, along d] (1, 1 when unset). */
export function artFillOf(p = {}) {
  const f = p.artFill;
  return Array.isArray(f) ? [f[0] ?? 1, f[1] ?? 1] : [f ?? 1, f ?? 1];
}

/**
 * Realistic visual for a catalogue structure, fitted onto its gameplay footprint.
 * @param {string} type catalogue type
 * @param {object} p structure params (x, z, rot, id, variant, w, d, r, flag, destructible, asset)
 * @param {{theater?: string, missionId?: string}} [ctx]
 * @returns {null|{object3d: THREE.Group, asset: string, scale: number[], doors: object[], ladders: object[],
 *   roofs: object[], climbEdges: object[], anchors: object[], bridge: object|null, piers: object[], ready: Promise<void>,
 *   setDoorOpen: (id: string, t: number) => void, dispose: () => void}}
 */
export function libraryVisual(type, p = {}, ctx = {}) {
  // `assetPart` (M3 `dam_shack`): one part of another asset (its `asset`, a sidecar box) is this structure's visual
  const part = p.assetPart?.box ? p.assetPart : null;
  let pick = pickAsset(type, part ? { ...p, asset: part.asset ?? p.asset } : p, ctx);
  if (!pick) return null;
  if (part) { const [x0, z0, x1, z1] = part.box; pick = { ...pick, turn: 0, ext: { w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 } }; }
  // `artTurn: 0|1` overrides the aspect-driven quarter turn (keeps the model's door on the face the mission's door uses)
  else if (p.artTurn === 0 || p.artTurn === 1) pick = { ...pick, turn: p.artTurn };
  const theater = ctx.theater;
  // `artOffset: [dx, dz]` (m): the model only, nudged off a neighbour it would clip (the gameplay footprint stays);
  // `artRot` (rad, a half turn on a w × d footprint): the model only, turned so its door faces the mission's door
  const x = (p.x ?? 0) + (p.artOffset?.[0] ?? 0), z = (p.z ?? 0) + (p.artOffset?.[1] ?? 0), rot = (p.rot ?? 0) + (p.artRot ?? 0);
  const b = createBuilding(pick.name, { x: 0, z: 0, rot: 0, id: p.id, theater, destroyed: !!p.destroyed });
  if (!b) return null;
  const outer = new THREE.Group();
  outer.name = `prop:${type}${p.id ? ':' + p.id : ''}`;
  // `elev`: the visual stands that high (m) — a dam whose crest is a raised deck (M3: the downstream face shows)
  outer.position.set(x, p.elev ?? 0, z);
  outer.rotation.y = -rot;
  const fit = new THREE.Group(); fit.name = 'fit';
  const turnG = new THREE.Group(); turnG.rotation.y = -pick.turn * Math.PI / 2;
  const { ext } = pick;
  const ew = pick.turn ? ext.d : ext.w, ed = pick.turn ? ext.w : ext.d;
  const w = p.w ?? (p.r != null ? p.r * 2 : null), d = p.d ?? (p.r != null ? p.r * 2 : null);
  // `artFill` (a share of the footprint, or [x, z] along w and d): the model fitted to that much of it — a house drawn
  // smaller on its gameplay footprint, its eaves and porches off the street (breathing room between neighbours); the
  // footprint, its doors and its nav stay
  const [fx, fz] = artFillOf(p);
  const rawX = w ? (w * fx) / ew : 1, rawZ = d ? (d * fz) / ed : 1;
  // raised decks (watchtowers) match the gameplay deck height (units stand at deckY); bridges/dams keep the plain
  // footprint fit (their spans must meet the banks); buildings follow the real-world scale rules (fitScale)
  const deckY = p.deckY ?? (type === 'watchtower' ? p.h : null);
  const doorsH = (buildingMeta(pick.name)?.doors || []).filter((dd) => dd.kind !== 'gate' && dd.height < 3.2).map((dd) => dd.height);
  const spanFit = /^(bridge|dam|pier|rail_bridge|truss_bridge|mobile_bridge|wall|fence|gate|castle_wall|moat|lock_gate|water_gate)$/.test(type);
  let sx, sy, sz;
  if (spanFit || (ext.deckY && deckY)) {
    sx = clamp(rawX, 0.55, 1.8); sz = clamp(rawZ, 0.55, 1.8);
    sy = ext.deckY && deckY ? clamp(deckY / ext.deckY, 0.7, 1.4) : clamp(Math.sqrt(sx * sz), 0.8, 1.25);
  } else ({ sx, sy, sz } = fitScale(rawX, rawZ, doorsH.length ? Math.max(...doorsH) : 0));
  fit.scale.set(sx, sy, sz);
  // `artMirror: 'x' | 'z'`: the model mirrored across that structure-frame axis (a door moved to the other end of a face
  // or to the opposite face; three.js flips the winding for a negative-determinant matrix)
  if (p.artMirror === 'x') fit.scale.x = -sx; else if (p.artMirror === 'z') fit.scale.z = -sz;
  b.object3d.position.set(-ext.cx, 0, -ext.cz);
  outer.add(fit); fit.add(turnG); turnG.add(b.object3d);
  // a ruined model (art/ruin-dress.js): the ruin kit's visual-only dressing in the model's frame — broken heads,
  // rubble, charred timbers, soot (userData.clip = false: never measured); on the first LOD to arrive if none is in yet
  if (ctx.dressing !== false && ruinRecipe(b.asset)) {
    const dressNow = () => { const d = dressRuin(b, { id: p.id ?? `${type}@${p.x ?? 0},${p.z ?? 0}`, theater }); if (d) b.object3d.add(d); return !!d; };
    if (!dressNow()) {
      const prev = b.object3d.userData.onLodAttached;
      let done = false;
      b.object3d.userData.onLodAttached = (...args) => { prev?.(...args); if (!done) done = dressNow(); };
    }
  }
  if (w && d && (rawX < 0.8 || rawX > 1.25 || rawZ < 0.8 || rawZ > 1.25)) {
    S.log.push(`fit ${p.id ?? type}: ${b.asset} ${ew.toFixed(1)}×${ed.toFixed(1)} m → ${w}×${d} m (scale ${rawX.toFixed(2)}×${rawZ.toFixed(2)}${rawX !== sx || rawZ !== sz ? ', clamped' : ''})`);
  }
  outer.updateMatrixWorld(true);
  const M = b.object3d.matrixWorld.clone();
  const v = new THREE.Vector3();
  const pt = (q) => { v.set(q[0], 0, q[1]).applyMatrix4(M); return [v.x, v.z]; };
  const p3 = (q) => { v.set(q[0], q[1], q[2]).applyMatrix4(M); return { x: v.x, y: v.y, z: v.z }; };
  const hd = (h) => { v.set(Math.cos(h ?? 0), 0, Math.sin(h ?? 0)).transformDirection(M); return Math.atan2(v.z, v.x); };
  // the part's own sidecar entries only (no bridge: a part is no deck); `hideParts`: everything but those parts
  const hides = Array.isArray(p.hideParts) && p.hideParts.length ? p.hideParts : null;
  let a = b.meta;
  if (part) a = partMeta(a, [part], true);
  if (hides) a = partMeta(a, hides, false);
  const doors = a.doors.map((dd) => ({ id: dd.id, kind: dd.kind, node: dd.node, heading: hd(dd.heading), width: dd.width * sx, height: dd.height * sy,
    ...p3(dd.pos), approach: dd.approach ? (([ax, az]) => ({ x: ax, z: az }))(pt(dd.approach)) : null }));
  const ladders = a.ladders.map((l) => ({ a: pt(l.a), b: pt(l.b), y: l.y * sy }));
  const roofs = a.roofs.map((r) => ({ ...r, points: r.points.map(pt), elev: (r.elev ?? 0) * sy }));
  const climbEdges = a.climbEdges.map((c) => ({ ...c, a: pt(c.a), b: pt(c.b), y: c.y != null ? c.y * sy : c.y, top: c.top != null ? c.top * sy : c.top }));
  const anchors = a.anchors.map((an) => ({ ...an, pos: p3(an.pos), heading: hd(an.heading) }));
  const bridge = a.bridge ? { ...a.bridge, deck: a.bridge.deck ? a.bridge.deck.map(pt) : null, crest: a.bridge.crest_poly ? a.bridge.crest_poly.map(pt) : null } : null;
  const piers = a.footprints.filter((f) => /^(pier|bent|dolphin|gate_pier)$/.test(f.kind)).map((f) => {
    const q = f.points.map(pt), cx = q.reduce((s, e) => s + e[0], 0) / q.length, cz = q.reduce((s, e) => s + e[1], 0) / q.length;
    return { x: cx, z: cz, r: Math.max(0.3, Math.max(...q.map((e) => Math.hypot(e[0] - cx, e[1] - cz))) * 0.8), points: q };
  });
  // sidecar footprints in world coords (props.js format) — used for types outside the catalogue only
  const footprints = a.footprints.map((f) => {
    const fp = { shape: 'poly', points: f.points.map(pt), kind: f.kind };
    if (/^water/.test(f.kind)) fp.terrain = T.WATER;
    else if (/^(bridge_deck|drawbridge|quay|footboard|landing)$/.test(f.kind)) fp.bridge = 1;
    else fp.block = B[f.block] ?? B.NONE;
    return fp;
  });
  const state = { b, disposed: false };
  const flags = dressFlags(b.object3d, b.asset, { flag: !!p.flag, stripPole: p.flagPole === false, flagShift: p.flagShift, theater });
  if (p.flag && !flags.length) {
    // garrison marker (§ barracks flags) on an asset without its own pole: a pole at the east gable
    const pole = makeFlag({ pole: true, h: 6.5, theater });
    pole.position.set(ew / 2 + 1.8, 0, ed / 2 + 0.4); // SE corner: faces the camera
    pole.scale.set(1 / sx, 1 / sy, 1 / sz);
    fit.add(pole);
  }
  let dressDam = null;
  if (type === 'dam') {
    // the mission's own cliffs/terrain make the gorge: the asset's rock walls and rim crags would float on flat ground
    // …and the snow draped over those crags goes with them (else it floats as sheets over the gorge)
    // …and (raised dam, `elev`: the drape pieces float in the air) every snow triangle not lying on the concrete
    dressDam = (bb) => {
      const hideRock = () => {
        bb.object3d.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => /rock_cliff|scree/.test(m.name))) o.visible = false; });
        // the ruin's static released-water sheet and boils: a dam with water FX draws its burst itself (render/dam-breach.js)
        if (p.waterFx && /_destroyed/.test(bb.asset || '')) {
          bb.object3d.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => /water_flow/.test(m?.name || ''))) o.visible = false; });
        }
        stripDrape(bb.object3d, /rock_cliff|scree/, /snow/);
        if (p.elev > 0) keepDrapeOnHosts(bb.object3d, /snow/, /rock_cliff|scree|decal|glass/);
      };
      hideRock();
      const prev = bb.object3d.userData.onLodAttached;
      bb.object3d.userData.onLodAttached = (...args) => { prev?.(...args); hideRock(); };
    };
    dressDam(b);
  }
  // asset parts: keep only `assetPart` (its source asset's natural rock and the snow on it left out), drop `hideParts`
  // (geometry per LOD, door nodes; late LODs and the destroyed variant too)
  const dressParts = part || hides ? (bb) => {
    const run = () => {
      if (part) {
        stripDrape(bb.object3d, /rock_cliff|scree/, /snow/);
        bb.object3d.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => /rock_cliff|scree/.test(m?.name || ''))) o.visible = false; });
        cutParts(bb.object3d, [part], true);
      }
      if (hides) cutParts(bb.object3d, hides, false);
    };
    run();
    const prev = bb.object3d.userData.onLodAttached;
    bb.object3d.userData.onLodAttached = (...args) => { prev?.(...args); run(); };
  } : null;
  dressParts?.(b);
  if (b.asset === 'dam_arch_destroyed') clearDamBreach(b);
  // `hideMats` (a material-name regex source): the asset's meshes in those materials hidden and the snow lying on them
  // stripped, per LOD (M5's g2_bunker: the snow twin's garnished camouflage net on poles drew as a shredded white sheet
  // with dark holes from the default camera); hidden before the body clearance is measured, so the nav follows it.
  // `keepSnowOn` (a material-name regex source): the snow lying right on those surfaces (the bunker's earth berm) stays
  // where the net's own snow goes, so the berm is not left a bare brown ribbon along the net's old skirt: drawn by a twin
  // of the snow mesh that is no nav / clip-audit geometry (userData.clip = false), so the walk grid is what hideMats left.
  // `dropAo` (a material-name regex source): those materials' baked ambient-occlusion map switched off, on this
  // building's own copies of them: the twin's AO atlas was baked with the net over it, so once the net is hidden its
  // shadow stays in the roof, the roof's lip and the berm (near-black wherever the sun does not reach)
  if (p.hideMats) {
    const rx = new RegExp(p.hideMats), keepOn = p.keepSnowOn ? new RegExp(p.keepSnowOn) : null;
    hideAssetMats(b.object3d, rx, keepOn);
    const prev = b.object3d.userData.onLodAttached;
    b.object3d.userData.onLodAttached = (...args) => { prev?.(...args); hideAssetMats(b.object3d, rx, keepOn); };
  }
  if (p.dropAo) {
    const rx = new RegExp(p.dropAo);
    dropAssetAo(b.object3d, rx);
    const prev = b.object3d.userData.onLodAttached;
    b.object3d.userData.onLodAttached = (...args) => { prev?.(...args); dropAssetAo(b.object3d, rx); };
  }
  // `artFloor` (m, in the model's own frame: its ground at 0): every vertex below it raised to it, per LOD — a waterside model
  // drawn on dry land (M7's h_6 rorbu: its quay deck's piles and ladder ran 2.6 m into the ground, the clip audit's
  // 'buried'). Only what lies under the ground moves: what is drawn above it, and so the walk grid, is unchanged.
  if (Number.isFinite(p.artFloor)) {
    floorAsset(b.object3d, p.artFloor);
    const prev = b.object3d.userData.onLodAttached;
    b.object3d.userData.onLodAttached = (...args) => { prev?.(...args); floorAsset(b.object3d, p.artFloor); };
  }
  if (/^oil_tank_column/.test(b.asset)) {
    // M11: the pale pipe run with red flanges and valves to the neighbouring column(s) (art/fuel-pipes.js)
    const same = (q) => q === p || (q.id != null && q.id === p.id && q.x === p.x && q.z === p.z);
    outer.updateMatrixWorld(true);
    const inv = outer.matrixWorld.clone().invert();
    for (const run of pipeRunPairs(ctx.structures ?? S.structures)) {
      if (!same(run.owner)) continue;
      const g = buildPipeRun(run);
      g.applyMatrix4(inv);
      outer.add(g);
    }
  }
  outer.userData.libraryAsset = b.asset;
  attachFuelHooks(outer, b, p, anchors);
  outer.userData.setDoorOpen = (id, t, sign = 1) => state.b.setDoorOpen(id, t, sign);
  // explosiveTarget destroyed → swap to the modelled destroyed variant when there is one (else the caller burns it)
  // bunkers, blockhouses, casemates: blown up they are a ruin with a caved-in roof, slabs, rebar, rubble and soot round
  // the blast and the openings (art/bunker-ruin.js) — on the modelled ruin when there is one, else on the model itself
  const ruinable = /^(bunker|blockhouse|casemate)/.test(b.asset) && !part; // (an MG nest is sandbags: its modelled ruin only)
  const wreck = (bb, reskin, host = outer) => {
    outer.updateMatrixWorld(true);
    const openings = [...doors.map((dd) => [dd.x, 1.0, dd.z]), ...anchors.filter((an) => an.kind === 'embrasure').map((an) => [an.pos.x, an.pos.y, an.pos.z])];
    const mm = buildingMeta(bb.asset), H = ((mm?.roofElev > 0 ? mm.roofElev : null) ?? mm?.height ?? 3) * sy; // its roof slab
    const r = wreckBunker(bb.object3d, host, { id: p.id ?? `${type}@${p.x},${p.z}`, centre: p.entry?.charge ?? [x, z], x0: x, z0: z,
      w: w ?? ew * sx, d: d ?? ed * sz, rot, openings, theater, height: H, reskin, groundY: ctx.world?.groundY ? (gx, gz) => ctx.world.groundY(gx, gz) : null });
    const prev = bb.object3d.userData.onLodAttached;
    bb.object3d.userData.onLodAttached = (...args) => { prev?.(...args); r.deform(args[1]); };
    return r;
  };
  /**
   * The modelled ruin (+ its bunker wreck: caved-in roof, soot, slabs, rubble), built and dressed: in place (`stage`
   * null: under turnG / outer) or STAGED — under two detached groups carrying turnG's and outer's world matrices, so
   * every corner it deforms lands exactly where it would in place, while nothing that measures the structure's own
   * meshes (nav stamps, low surfaces, body solids) ever meets it before the blast. @returns {{nb, wrecked}|null}
   */
  const buildRuin = (stage = null) => {
    // a snow / desert / camouflaged variant without its own ruin (dam_arch_snow, bunker_snow, bunker_desert) falls back
    // on its base asset's (dam_arch_destroyed, bunker_destroyed): never the burnt-black slump of a model with no ruin
    const dn = ruinVariant(b.asset, a);
    // the ruin of a temperate model on snow / sand: its turf is snow / sand (an untextured copy of the turf material,
    // keeping its baked vertex AO; the intact model's drape materials read uv channels the ruin's turf lacks)
    // Best: the intact model's own textured cover material (bunker_snow `kit:snow`), so the ruin's apron reads like the
    // intact one's and the snow round it — a flat untextured white sheet read as a slab round the wreck (M3 review)
    const cover = { snow: 0xe9edf2, desert: 0xcdb48a }[theater];
    const coverRe = { snow: /^kit:snow/, desert: /^kit:(sand|desert)/ }[theater];
    let coverMat = null;
    if (coverRe) state.b.object3d.traverse((o) => {
      for (const m of [].concat(o.material || [])) if (!coverMat && m?.map && coverRe.test(m.name || '')) coverMat = m;
    });
    const turfs = new Map();
    const reskin = cover != null && !buildingMeta(dn)?.theaters?.includes(theater) ? (m) => {
      if (!/^kit:(sod|grass|turf)/.test(m?.name || '')) return m;
      if (!turfs.has(m)) {
        let t;
        if (coverMat) {
          // its texture set, with the ruin's own baked AO (uv1 atlas: the intact model's AO map is laid out for the
          // intact mesh — on the ruin's uv1 it painted the apron black in patches) and vertex colours
          t = coverMat.clone(); t.name = `${m.name}#${theater}`; t.vertexColors = m.vertexColors;
          t.aoMap = m.aoMap ?? null; t.aoMapIntensity = m.aoMapIntensity ?? 1; t.lightMap = m.lightMap ?? null;
        }
        else { t = m.clone(); t.name = `${m.name}#${theater}`; t.map = null; t.normalMap = null; t.color.setHex(cover); t.roughness = 0.92; }
        t.userData.shared = false;
        turfs.set(m, t);
      }
      return turfs.get(m);
    } : null;
    const nb = createBuilding(dn, { x: 0, z: 0, rot: 0, id: p.id, theater });
    if (!nb) return null;
    nb.object3d.position.copy(state.b.object3d.position);
    if (stage) stage.turn.add(nb.object3d);
    else { state.b.dispose(); turnG.add(nb.object3d); S.live.delete(state.b); S.live.add(nb); state.b = nb; outer.userData.libraryAsset = nb.asset; }
    dressFlags(nb.object3d, nb.asset, { flag: false });
    dressDam?.(nb);
    dressParts?.(nb);
    if (nb.asset === 'dam_arch_destroyed') clearDamBreach(nb);
    return { nb, wrecked: ruinable ? wreck(nb, reskin, stage ? stage.host : outer) : null };
  };
  const hasRuin = () => { const dn = ruinVariant(b.asset, a); return !!(dn && buildingMeta(dn)); };
  // explosiveTarget destroyed → swap to the modelled destroyed variant when there is one (else the caller burns it)
  outer.userData.hasWreck = () => hasRuin() || ruinable;
  outer.userData.destroy = () => {
    if (!hasRuin()) {
      if (!ruinable || state.wrecked) return false;
      state.wrecked = wreck(state.b, null);
      return true;
    }
    const pre = state.pre;
    if (!pre) {
      const r = buildRuin();
      if (!r) return false;
      if (ruinable) state.wrecked = r.wrecked;
      return true;
    }
    // the staged ruin (prepareDestroy) takes the intact model's place: the same meshes, moved in now
    state.pre = null;
    S.live.delete(pre.release);
    state.b.dispose();
    turnG.add(pre.nb.object3d);
    if (pre.wrecked) outer.add(pre.wrecked.group);
    S.live.delete(state.b); S.live.add(pre.nb);
    state.b = pre.nb;
    outer.userData.libraryAsset = pre.nb.asset;
    if (ruinable) state.wrecked = pre.wrecked;
    return true;
  };
  /**
   * Build the ruin now, staged off the scene (bunkers and dams: their blast is the shot — a bunker's wreck is ~100 ms of
   * geometry and its soot a handful of new programs, a dam's ruin a new model): the load awaits `ready` and draws
   * `roots` in its program warm-up frame, so the blast only moves meshes. Once the intact model is in (its turf
   * material is read). @returns {{roots: THREE.Object3D[], ready: Promise<void>}|null}
   */
  // (bunkers and dams always; any other building with a modelled ruin when the load asks — a mission's objective
  // targets, whose blast is the shot in video mode: M11's drilling rigs)
  outer.userData.stageAlways = !!(ruinable || p.waterFx);
  if (!p.destroyed) outer.userData.prepareDestroy = () => {
    if (state.pre !== undefined || state.disposed || !hasRuin()) return state.pre ? { roots: state.pre.roots, ready: state.pre.ready } : null;
    outer.updateMatrixWorld(true);
    const mk = (m, name) => { const g = new THREE.Group(); g.name = name; g.matrixAutoUpdate = false; g.matrix.copy(m); g.updateMatrixWorld(true); return g; };
    const stage = { turn: mk(turnG.matrixWorld, `ruin-stage:${p.id ?? type}`), host: mk(outer.matrixWorld, `ruin-stage-host:${p.id ?? type}`) };
    const r = buildRuin(stage);
    if (!r) { state.pre = null; return null; }
    const roots = [stage.turn, stage.host];
    // (never blown up: its geometry copies and soot materials go with the mission — walked before nb.dispose() takes
    // the ruin's model off its stage group)
    const release = { dispose: () => { for (const o of roots) { o.removeFromParent(); o.traverse((n) => { if (n.geometry && !n.geometry.userData?.shared) n.geometry.dispose(); for (const m of [].concat(n.material || [])) if (m?.userData?.shared === false) m.dispose(); }); } r.nb.dispose(); } };
    S.live.add(release);
    state.pre = { ...r, roots, release, ready: r.nb.ready };
    return { roots, ready: r.nb.ready };
  };
  S.live.add(b);
  const dispose = () => { if (state.disposed) return; state.disposed = true; if (state.pre) { S.live.delete(state.pre.release); state.pre.release.dispose(); state.pre = null; } state.b.dispose(); S.live.delete(state.b); outer.removeFromParent(); };
  return { object3d: outer, asset: b.asset, scale: [sx, sy, sz], matrix: M, footprints, doors, ladders, roofs, climbEdges, anchors, bridge, piers,
    ready: b.ready, setDoorOpen: outer.userData.setDoorOpen, dispose };
}

/**
 * The modelled ruin of library asset `name` (meta `a`): its own `destroyedVariant`, else its base asset's (the snow
 * version of a temperate model), else that of the plain asset its name extends (bunker_desert → bunker,
 * casemate_camo → casemate). null when the family has none.
 */
export function ruinVariant(name, a = buildingMeta(name)) {
  if (!a) return null;
  if (a.destroyedVariant) return a.destroyedVariant;
  const base = a.base && a.base !== name ? buildingMeta(a.base) : null;
  if (base?.destroyedVariant) return base.destroyedVariant;
  const plain = String(name).replace(/_(snow|desert|camo)$/, '');
  return plain !== name ? buildingMeta(plain)?.destroyedVariant ?? null : null;
}

/**
 * Asset part test (sidecar coords: x east, z south, y up): `{box: [x0, z0, x1, z1], pad?: m (default 0.5),
 * y?: [y0, y1]}` → in2(x, z) / in3(x, y, z).
 */
function partTest(part) {
  const [x0, z0, x1, z1] = part.box, m = part.pad ?? 0.5, [y0, y1] = part.y ?? [-Infinity, Infinity];
  const in2 = (x, z) => x >= x0 - m && x <= x1 + m && z >= z0 - m && z <= z1 + m;
  return { in2, in3: (x, y, z) => y >= y0 && y <= y1 && in2(x, z) };
}

/**
 * Sidecar entries of asset meta `a` inside (`keep`) or outside (!keep) the parts: doors, ladders, roofs, climb edges,
 * anchors and footprints (all their points); a kept part carries no bridge / deck. @returns {object} a shallow copy
 */
export function partMeta(a, parts, keep) {
  const T = parts.map(partTest), inside = (x, z) => T.some((t) => t.in2(x, z));
  const sel = (yes) => (keep ? yes : !yes);
  const all = (pts) => pts.length > 0 && pts.every((q) => inside(q[0], q[1]));
  return {
    ...a,
    doors: (a.doors || []).filter((d) => sel(inside(d.pos[0], d.pos[2]))),
    ladders: (a.ladders || []).filter((l) => sel(all([l.a, l.b]))),
    roofs: (a.roofs || []).filter((r) => sel(all(r.points || []))),
    climbEdges: (a.climbEdges || []).filter((c) => sel(all([c.a, c.b]))),
    anchors: (a.anchors || []).filter((an) => sel(inside(an.pos[0], an.pos[2]))),
    footprints: (a.footprints || []).filter((f) => sel(all(f.points || []))),
    bridge: keep ? null : a.bridge,
  };
}

/** A new indexed geometry holding only the vertices `tri` (old indices, 3 per triangle) uses (attributes copied raw). */
function subsetGeometry(g, tri) {
  const remap = new Map(), order = [];
  const idx = new (tri.length > 65535 || g.attributes.position.count > 65535 ? Uint32Array : Uint16Array)(tri.length);
  tri.forEach((v, k) => { let n = remap.get(v); if (n === undefined) { n = order.length; remap.set(v, n); order.push(v); } idx[k] = n; });
  const ng = new THREE.BufferGeometry();
  for (const [name, at] of Object.entries(g.attributes)) {
    const size = at.itemSize, il = !!at.isInterleavedBufferAttribute;
    const src = il ? at.data.array : at.array, stride = il ? at.data.stride : size, off = il ? at.offset : 0;
    const out = new src.constructor(order.length * size);
    order.forEach((v, k) => { for (let c = 0; c < size; c++) out[k * size + c] = src[v * stride + off + c]; });
    ng.setAttribute(name, new THREE.BufferAttribute(out, size, at.normalized));
  }
  ng.setIndex(new THREE.BufferAttribute(idx, 1));
  ng.userData = { ...g.userData };
  ng.computeBoundingBox(); ng.computeBoundingSphere();
  return ng;
}

/**
 * Keep (`keep`) or drop (!keep) the parts of a library building (`root` = createBuilding's group, sidecar frame), per
 * LOD (each once): a triangle belongs to a part when its three vertices do (box + y range); a door node by its pivot.
 * Meshes left empty are hidden; geometries are new (the shared GLB caches stay intact). @returns {number} LODs cut
 */
export function cutParts(root, parts, keep) {
  const T = parts.map(partTest), inside = (x, y, z) => T.some((t) => t.in3(x, y, z));
  const key = `cut:${keep ? 'keep' : 'drop'}:${parts.map((q) => q.box.join(',')).join(';')}`;
  const lods = [];
  root.traverse((n) => { if (/^lod\d$/.test(n.name)) lods.push(n); });
  if (!lods.length) lods.push(root);
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  let n = 0;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const lod of lods) {
    if (lod.userData[key]) continue;
    lod.userData[key] = true; n++;
    const doors = [], meshes = [];
    lod.traverse((o) => { if (o !== lod && /^door_/.test(o.name || '')) doors.push(o); });
    lod.traverse((o) => { if (o.isMesh && !doors.some((d) => { let q = o; while (q && q !== lod) { if (q === d) return true; q = q.parent; } return false; })) meshes.push(o); });
    for (const d of doors) {
      v.setFromMatrixPosition(m.multiplyMatrices(inv, d.matrixWorld));
      if (inside(v.x, v.y, v.z) !== keep) d.visible = false;
    }
    for (const o of meshes) {
      if (!o.visible) continue; // (hidden rock, emptied drape)
      const g = o.geometry, pos = g.attributes.position, idx = g.index, count = idx ? idx.count : pos.count;
      m.multiplyMatrices(inv, o.matrixWorld);
      const kept = [];
      for (let t = 0; t + 2 < count; t += 3) {
        let ins = true;
        for (let k = 0; k < 3 && ins; k++) { v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m); ins = inside(v.x, v.y, v.z); }
        if (ins === keep) for (let k = 0; k < 3; k++) kept.push(idx ? idx.getX(t + k) : t + k);
      }
      if (kept.length === count) continue;
      if (!kept.length) { o.visible = false; continue; }
      o.geometry = subsetGeometry(g, kept);
    }
  }
  return n;
}

/**
 * Hide the meshes of a library building (`root`, every LOD) drawn in a material whose name matches `rx`, and strip the
 * snow (kit:snow) lying on them (stripDrape) — the snow lying right on the surfaces matching `keepOn` is kept as a
 * visual-only twin mesh (no nav, no clip audit). @returns {number} meshes newly hidden
 */
export function hideAssetMats(root, rx, keepOn = null) {
  let n = 0;
  root.traverse((o) => { if (o.isMesh && o.visible && [].concat(o.material).some((m) => rx.test(m?.name || ''))) { o.visible = false; n++; } });
  if (n) stripDrape(root, rx, /snow/, 0.35, keepOn);
  return n;
}

/**
 * Switch the baked ambient-occlusion map off the materials of a library building (`root`, every LOD) whose name
 * matches `rx`: each mesh's material is replaced by a copy of its own (aoMapIntensity 0: the same program, so no new
 * shader; textures shared; never the library's shared material, which another mission's building of the asset keeps).
 * @returns {number} meshes newly switched
 */
/**
 * Raise every vertex of a library model (`root`, every LOD) lying below `y0` (m, in root's own frame) to `y0` (artFloor). A mesh
 * is changed once, on its own copy of the geometry (the template's stays as it is).
 */
export function floorAsset(root, y0) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), toRoot = new THREE.Matrix4(), back = new THREE.Matrix4(), v = new THREE.Vector3();
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.userData.artFloor === y0 || !o.geometry?.attributes?.position) return;
    toRoot.multiplyMatrices(inv, o.matrixWorld); back.copy(toRoot).invert();
    const P = o.geometry.attributes.position, low = [];
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(toRoot); if (v.y < y0) low.push(i); }
    o.userData.artFloor = y0;
    if (!low.length) return;
    const src = o.geometry;
    o.geometry = src.clone();
    keepApronOnFloor(src, o.geometry);
    const Q = o.geometry.attributes.position;
    for (const i of low) { v.fromBufferAttribute(Q, i).applyMatrix4(toRoot); v.y = y0; v.applyMatrix4(back); Q.setXYZ(i, v.x, v.y, v.z); }
    Q.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    n += low.length;
  });
  return n;
}

export function dropAssetAo(root, rx) {
  const copies = new Map();
  const has = (m) => m?.aoMap && m.aoMapIntensity !== 0 && rx.test(m.name || '');
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || ![].concat(o.material).some(has)) return;
    const swap = (m) => {
      if (!has(m)) return m;
      let c = copies.get(m);
      if (!c) {
        c = m.clone();
        // Material#copy leaves the shader hooks out (anti-tiling's patch and its program key): the same shader source
        if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) c.onBeforeCompile = m.onBeforeCompile;
        if (Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) c.customProgramCacheKey = m.customProgramCacheKey;
        c.aoMapIntensity = 0;
        copies.set(m, c);
      }
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    n++;
  });
  return n;
}

/**
 * Highest surface of `meshes` over each `cell`-metre cell of the plan (LOD frame: `inv` maps world to it): `at(x, z)`
 * is its y, or null where there is none. (Cells whose centre a triangle covers, and every vertex's own cell.)
 */
function topField(meshes, inv, cell = 0.2) {
  const top = new Map(), key = (i, j) => (i + 4096) * 8192 + (j + 4096);
  const put = (i, j, y) => { const k = key(i, j); if (!(top.get(k) >= y)) top.set(k, y); };
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], m = new THREE.Matrix4();
  for (const o of meshes) {
    const pos = o.geometry.attributes.position, idx = o.geometry.index, count = idx ? idx.count : pos.count;
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let t = 0; t + 2 < count; t += 3) {
      for (let k = 0; k < 3; k++) P[k].fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m);
      const [a, b, c] = P, d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      for (const q of P) put(Math.round(q.x / cell), Math.round(q.z / cell), q.y);
      if (Math.abs(d) < 1e-9) continue;
      const i0 = Math.ceil(Math.min(a.x, b.x, c.x) / cell), i1 = Math.floor(Math.max(a.x, b.x, c.x) / cell);
      const j0 = Math.ceil(Math.min(a.z, b.z, c.z) / cell), j1 = Math.floor(Math.max(a.z, b.z, c.z) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = i * cell, z = j * cell;
        const l1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d, l3 = 1 - l1 - l2;
        if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) put(i, j, l1 * a.y + l2 * b.y + l3 * c.y);
      }
    }
  }
  return { at: (x, z) => { const y = top.get(key(Math.round(x / cell), Math.round(z / cell))); return y === undefined ? null : y; } };
}

/**
 * Remove the triangles of `drape` meshes (snow cover) lying on hidden `host` meshes (crags) of the same LOD: a drape
 * triangle whose three vertices are within 0.35 m of a host vertex is dropped (geometry cloned, never shared) — unless
 * its three vertices lie on a visible `keepRe` surface of the LOD (within a skin of it: the drape's own layer on that
 * ground, which the hosts only stood over): those are drawn by a twin of the drape mesh that is no nav / clipping
 * geometry (`userData.clip = false`), so what the stripped mesh leaves the nav and the clip audit is what they measured
 * without the spared snow.
 */
export function stripDrape(root, hostRe, drapeRe, tol = 0.35, keepRe = null) {
  const lods = [];
  root.traverse((n) => { if (/^lod\d$/.test(n.name)) lods.push(n); });
  if (!lods.length) lods.push(root);
  const matOf = (o, re) => [].concat(o.material).some((m) => re.test(m?.name || ''));
  const v = new THREE.Vector3();
  for (const lod of lods) {
    const hosts = [], drapes = [], grounds = [], twins = [];
    lod.traverse((o) => { if (o.isMesh && !o.userData.drapeStripped) { if (matOf(o, hostRe)) hosts.push(o); else if (matOf(o, drapeRe)) drapes.push(o); else if (keepRe && o.visible && matOf(o, keepRe)) grounds.push(o); } });
    if (!hosts.length || !drapes.length) continue;
    lod.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(lod.matrixWorld).invert();
    const ground = grounds.length ? topField(grounds, inv) : null;
    // cells as numbers (exact: three indices packed in 12 bits each) when every vertex of the LOD falls within the
    // packable range (checked on the meshes' boxes), else as "i,j,k" strings: the same cells, the same test
    const box = new THREE.Box3(), bb = new THREE.Box3();
    for (const o of [...hosts, ...drapes]) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(bb.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
    }
    const lim = Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.y), Math.abs(box.max.y), Math.abs(box.min.z), Math.abs(box.max.z)) / tol + 4;
    const P = lim < 2000;
    const pack = P ? (i, j, k) => ((i + 2048) * 4096 + (j + 2048)) * 4096 + (k + 2048) : (i, j, k) => `${i},${j},${k}`;
    const cell = new Set(), key = (x, y, z) => pack(Math.round(x / tol), Math.round(y / tol), Math.round(z / tol));
    for (const h of hosts) {
      const pos = h.geometry.attributes.position, m = new THREE.Matrix4().multiplyMatrices(inv, h.matrixWorld);
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); cell.add(key(v.x, v.y, v.z)); }
    }
    const near = (x, y, z) => { const i = Math.round(x / tol), j = Math.round(y / tol), k = Math.round(z / tol);
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let e = -1; e <= 1; e++) if (cell.has(pack(i + a, j + c, k + e))) return true; return false; };
    for (const d of drapes) {
      const g = d.geometry, pos = g.attributes.position, idx = g.index, m = new THREE.Matrix4().multiplyMatrices(inv, d.matrixWorld);
      const count = idx ? idx.count : pos.count, keep = [], spared = [];
      const onHost = (i) => { v.fromBufferAttribute(pos, i).applyMatrix4(m); return near(v.x, v.y, v.z); };
      // (a vertex within 0.25 m over / 0.35 m under the ground's top in its 0.2 m cell: its slope's rise across a cell)
      const onGround = (i) => { v.fromBufferAttribute(pos, i).applyMatrix4(m); const h = ground.at(v.x, v.z); return h !== null && v.y - h < 0.25 && v.y - h > -0.35; };
      for (let t = 0; t + 2 < count; t += 3) {
        const a = idx ? idx.getX(t) : t, b2 = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
        if (!(onHost(a) && onHost(b2) && onHost(c))) keep.push(a, b2, c);
        else if (ground && onGround(a) && onGround(b2) && onGround(c)) spared.push(a, b2, c);
      }
      if (keep.length === count) continue;
      const ng = g.clone();
      ng.setIndex(keep);
      d.geometry = ng; d.userData.drapeStripped = true;
      if (!keep.length) d.visible = false;
      if (spared.length) {
        const tg = new THREE.BufferGeometry();
        for (const k of Object.keys(ng.attributes)) tg.setAttribute(k, ng.attributes[k]);
        tg.setIndex(spared);
        const tw = new THREE.Mesh(tg, d.material);
        tw.name = `${d.name}#spared`; tw.matrixAutoUpdate = d.matrixAutoUpdate; tw.matrix.copy(d.matrix);
        tw.position.copy(d.position); tw.quaternion.copy(d.quaternion); tw.scale.copy(d.scale);
        tw.castShadow = d.castShadow; tw.receiveShadow = d.receiveShadow; tw.renderOrder = d.renderOrder; tw.layers.mask = d.layers.mask;
        tw.userData.clip = false; tw.userData.drapeStripped = true;
        twins.push([d.parent, tw]);
      }
    }
    for (const [parent, tw] of twins) { parent?.add(tw); tw.updateMatrixWorld(true); } // (matrices current for whoever measures next)
  }
}

/**
 * Keep only the `drape` triangles (snow cover) that lie on a visible host mesh of the same LOD: a triangle is dropped
 * unless the top of some host triangle within one `cell` (plan) lies between `dy` m under and 0.6 m over its centroid
 * (geometry cloned).
 */
export function keepDrapeOnHosts(root, drapeRe, skipRe, cell = 0.5, dy = 0.8) {
  const lods = [];
  root.traverse((n) => { if (/^lod\d$/.test(n.name)) lods.push(n); });
  if (!lods.length) lods.push(root);
  const matOf = (o, re) => [].concat(o.material).some((m) => re.test(m?.name || ''));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const lod of lods) {
    const hosts = [], drapes = [];
    lod.traverse((o) => { if (o.isMesh && !o.userData.drapeKept) { if (matOf(o, drapeRe)) drapes.push(o); else if (o.visible && !matOf(o, skipRe)) hosts.push(o); } });
    if (!hosts.length || !drapes.length) continue;
    lod.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(lod.matrixWorld).invert(), top = new Map();
    // plan cells as numbers (exact for |i|, |j| < 2^20: half a cell is 0.25 m, far past any map), "i,j" strings else
    const ck = (i, j) => (Math.abs(i) < 1048576 && Math.abs(j) < 1048576 ? (i + 1048576) * 2097152 + (j + 1048576) : `${i},${j}`);
    const tri = (g, m, t, idx) => { const pos = g.attributes.position;
      for (const [v, k] of [[a, 0], [b, 1], [c, 2]]) v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m); };
    for (const h of hosts) {
      const g = h.geometry, idx = g.index, n = idx ? idx.count : g.attributes.position.count, m = new THREE.Matrix4().multiplyMatrices(inv, h.matrixWorld);
      for (let t = 0; t + 2 < n; t += 3) {
        tri(g, m, t, idx);
        const y = Math.max(a.y, b.y, c.y);
        for (let i = Math.floor(Math.min(a.x, b.x, c.x) / cell); i <= Math.floor(Math.max(a.x, b.x, c.x) / cell); i++)
          for (let j = Math.floor(Math.min(a.z, b.z, c.z) / cell); j <= Math.floor(Math.max(a.z, b.z, c.z) / cell); j++) {
            const k = ck(i, j), l = top.get(k); if (l) l.push(y); else top.set(k, [y]);
          }
      }
    }
    for (const d of drapes) {
      const g = d.geometry, idx = g.index, n = idx ? idx.count : g.attributes.position.count, m = new THREE.Matrix4().multiplyMatrices(inv, d.matrixWorld), keep = [];
      for (let t = 0; t + 2 < n; t += 3) {
        tri(g, m, t, idx);
        const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3, i0 = Math.floor(x / cell), j0 = Math.floor(z / cell);
        let ok = false;
        for (let i = i0 - 1; i <= i0 + 1 && !ok; i++) for (let j = j0 - 1; j <= j0 + 1 && !ok; j++) { const l = top.get(ck(i, j)); if (l && l.some((h) => h >= y - dy && h <= y + 0.6)) ok = true; }
        if (ok) keep.push(idx ? idx.getX(t) : t, idx ? idx.getX(t + 1) : t + 1, idx ? idx.getX(t + 2) : t + 2);
      }
      d.userData.drapeKept = true;
      if (keep.length === n) continue;
      const ng = g.clone(); ng.setIndex(keep); d.geometry = ng;
      if (!keep.length) d.visible = false;
    }
  }
}

/**
 * Load the library manifest and preload every asset the mission's structures resolve to (browser only).
 * Safe to call repeatedly; resolves false when the library is unavailable (node, fetch failure) → placeholders.
 * @param {object} mission normalized mission def
 * @param {{assets?: object, quality?: string, timeoutMs?: number}} [o]
 */
export async function prepareMissionArt(mission, o = {}) {
  S.mission = mission?.id ?? null;
  setWindingMap(S.mission); // a snow map draws the library files as master did (art/snow-winding.js)
  if (o.preset) setLibPreset(o.preset); // per-map library texture tiers for this preset (art/lib-tiers.js)
  S.structures = mission?.structures || [];
  S.log = [];
  if (typeof fetch !== 'function' || typeof document === 'undefined' || S.failed) return false;
  // ?buildings=0 → placeholder boxes (A/B perf checks, fallback on weak machines)
  S.disabled = o.enabled === false || /[?&]buildings=0\b/.test(globalThis.location?.search || '');
  if (S.disabled) return false;
  try {
    if (!S.ready) {
      const lib = await loadBuildingLibrary(o.assets ?? null, { quality: o.quality ?? 'default' });
      S.manifest = lib.manifest; S.ready = true;
    }
  } catch (e) {
    console.warn('[building-props] library unavailable, keeping placeholders:', e?.message || e);
    S.failed = true;
    return false;
  }
  const theater = mission?.theater || 'temperate', names = new Set(), placed = new Set();
  for (const s of mission?.structures || []) {
    const pk = pickAsset(s.type, s.assetPart?.asset ? { ...s, asset: s.assetPart.asset } : s, { theater, missionId: S.mission });
    if (!pk) continue;
    const a = buildingMeta(pk.name);
    const n = theater === 'snow' && a.snowVariant ? a.snowVariant : pk.name; // the variant createBuilding will use
    names.add(n);
    // (…and the model it draws: a structure in ruins from the start draws the ruin, art/building-library.js resolveBuilding)
    const dv = s.destroyed ? buildingMeta(n)?.destroyedVariant : null;
    placed.add(dv && S.manifest.assets[dv] ? dv : n);
  }
  // `artAssets`: models a mission's art script places itself (M7: the village compounds' parts, the drying racks)
  for (const n of mission?.artAssets || []) if (S.manifest.assets[n]) { names.add(n); placed.add(n); }
  const t0 = performance.now();
  // + their destroyed variants; the placed models' LOD0 at every preset (the gameplay stamps measure it: never 'low' only)
  const job = preloadBuildings([...names], { theater, placed: [...placed] });
  // the placed models' LOD0 are in before the map builds, however slow the link (engine/gameplay-inputs.js): the map
  // stamps its visual nav, eaves / head room, levelled bases, crawl steps, body solids, doors and deck heights on them.
  // Raced against the clock, a slow link built the map on buildings still loading and the late re-stamp did not give
  // the same world (M2, GLBs 30 s late: 10 gameplay fields differed at tick 0 and the run drifted off the tested one).
  // (the same loads as job's first ones: loadLod shares a pending load)
  await awaitGameplayInput(preloadBuildings([], { theater, placed: [...placed], lods: [] }), 'the placed buildings\' models');
  // (the coarser LODs and the ruins are drawing only: bounded as before)
  await Promise.race([job, new Promise((ok) => setTimeout(ok, o.timeoutMs ?? 25000))]);
  let bytes = 0;
  for (const n of expandBuildingNames([...names], theater)) for (const l of buildingMeta(n).lods) bytes += l.bytes || 0;
  S.log.push(`preload ${names.size} assets (${(bytes / 1048576).toFixed(1)} MB GLB, all LODs) in ${Math.round(performance.now() - t0)} ms`);
  return true;
}

/** Use an already parsed manifest (node tests / tools): variant choice and fitting without loading any GLB. */
export async function useManifest(manifest, missionId = null, structures = []) {
  S.structures = structures;
  if (!manifest) { S.ready = false; S.manifest = null; return; } // back to placeholders
  const lib = await loadBuildingLibrary(null, { manifest });
  S.manifest = lib.manifest; S.ready = true; S.disabled = false; S.mission = missionId;
}

/** Per displayed frame: LOD by camera zoom (orthographic) + flag cloth animation. */
export function tickBuildings(dt, camera, wind = null) {
  if (camera && camera.zoom !== S.zoom) { S.zoom = camera.zoom; setBuildingZoom(camera.zoom); }
  tickFlags(dt, wind, camera);
  tickFuelHooks(dt);
}

/** The live library instances now (a menu diorama's sliced build notes them, to dispose its own if it is cancelled). */
export const liveBuildings = () => new Set(S.live);

/** Dispose the live library instances made since `before` (a cancelled diorama build: no map handle to do it). */
export function disposeBuildingsSince(before) {
  for (const b of [...S.live]) if (!before.has(b)) { S.live.delete(b); b.dispose(); }
}

/** Dispose every live library instance (mission unload). */
export function disposeMissionBuildings() {
  for (const b of S.live) b.dispose();
  S.live.clear();
  S.zoom = undefined;
  resetFuelHooks();
}
