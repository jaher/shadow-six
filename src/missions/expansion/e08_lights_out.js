/**
 * LIGHTS OUT mission 8: "Lights Out" (docs/expansion/e08.md). The campaign's finale.
 * Marinesignalschule Rüdeholm on the Rüdeholmer Noor, Schleswig (a fictional school on a real coast), 4 May 1945,
 * 03:10 to first light. Oberst Viktor Ansbach, head of Referat N, waits in the signal tower's duty room for the S-boat at
 * the quay below, which sails for Norway at first light, or at once if the school or the harbour raises the alarm, unless
 * Ansbach is already bound (alarmFail + `unless`). All six and both guests: take Ansbach alive and walk him on strings down
 * his own cliff stair, take the key-table case, cut the generator (the quay floods and the searchlight die), silence the
 * flak point, reach Tonino among the Italian coal gang, and leave aboard a flying boat that lands on the dark Noor and
 * waits a minute at the mole's end.
 *
 * Conventions: dossier headings in DEGREES (0 = E, 90 = S), converted with deg(); route `look` and `post.sweep` stay in
 * degrees. The map's geometry is shared with the script, the art and the solution: scripts/e08-layout.js. Bespoke pieces
 * (the school, the tower, the bluff, the stair, the S-boat, the mole, the coal staithe) are gameplay-only here
 * (`visual: false`) and drawn by art/e08-dressing.js through the mission script. Briefing text is our own.
 */
import { registerExpansionMission } from './registry.js';
import { joinStructures } from '../schema.js';
import {
  Y, DECK_Y, FLAK_Y, SHORE_PATH, ROAD_RAMP, BLUFF, BLUFF_ART, RANGES, GATEWAY, TOWER, STAIR_HALL, BARRACKS, GATEHOUSE,
  WALL_RUNS, GATE, FLAK, COURT, NOOR, QUAY, COAL_QUAY, MOLE, SBOAT, SBOAT_HATCH, GENHOUSE, GEN_LEVER, SHEDS, IT_HUT, LIGHTER,
  FLYING_BOAT, rect, box, ROAD_HEAD, SHORE_HEAD, RETAINERS, QUAY_HEAD, QUAY_RUN,
} from '../scripts/e08-layout.js';
import { levelStrips } from '../scripts/m11.js';
import { rampWalkways } from '../scripts/m08.js';
import { e08Script, ansbachSafe, E08_TIMER } from '../scripts/e08.js';

const deg = (d) => (d * Math.PI) / 180;
const P = (x, z, wait = 0, look = null) => ({ x, z, wait, look }); // `look` in DEGREES
const UP = { y: Y };

// ---------------------------------------------------------------- terrain (design §4.1)
const TERRAIN = [
  { type: 'poly', terrain: 'grass', points: BLUFF },
  { type: 'rect', terrain: 'road', x: 52, z: 38, w: 46, d: 26 }, // T3 the parade (paved: drawn by the art on the bluff)
  { type: 'path', terrain: 'road', points: [[90, 0], [90, 12], [76, 26], [76, 38]], width: 5 }, // the north road to the gateway
  { type: 'poly', terrain: 'road', points: box(40, 92, 130, 100) }, // T4 the naval quay
  { type: 'poly', terrain: 'ground', points: box(130, 86, 190, 100) }, // T5 the coal quay, black with coal
  { type: 'poly', terrain: 'ground', points: box(31, 86, 130, 92) }, // the harbour's back under the bluff
  { type: 'poly', terrain: 'sand', points: [[0, 86], [31, 86], [36, 92], [38, 99.5], [24, 101.5], [15, 103.5], [11.5, 110], [12.5, 121], [11, 132], [8, 140], [0, 143]] }, // T6 the west shore
  { type: 'poly', terrain: 'road', points: box(MOLE.x0, MOLE.z0, MOLE.x1, MOLE.z1) }, // the mole's walk
  { type: 'poly', terrain: 'water', points: [...NOOR.slice(0, 2), [118, 100], [118, 148.5], [122, 148.5], [122, 100], ...NOOR.slice(3)] }, // T1 the Noor (the mole cut out)
];

// ---------------------------------------------------------------- structures (design §4.2)
/** Everything standing on the bluff keeps its block: holes in the bluff's walkway strips. */
const holeOf = (s) => (s.w != null && s.d != null ? { poly: rect(s.x, s.z, s.w, s.d, s.rot ?? 0) } : { x: s.x, z: s.z, r: s.r ?? 0.6 });
const polyBox = (poly) => {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
};
const range = (id, poly, extra = {}) => ({ id, type: 'house', variant: 'naval_school_brick', ...polyBox(poly), rot: 0, h: 12, mat: 'brick',
  block: 2, visual: false, baseY: Y, ...extra });

/** The four ranges (the north one in two halves either side of its gateway passage). */
const SCHOOL = [
  range('range_n_w', box(52, 28, 73, 38)),
  range('range_n_e', box(79, 28, 98, 38)),
  range('range_w', RANGES.west),
  range('range_e', RANGES.east),
  range('range_s', RANGES.south),
  // the gateway's arch over the passage: drawn, walked under (no block)
  { id: 'gateway', type: 'crates', variant: 'e08_gateway', ...polyBox(GATEWAY), rot: 0, h: 12, block: 0, nav: false, visual: false, baseY: Y },
];

/** The signal tower: four walls round the duty room (doors W and E), drawn whole by the art. */
const TW = TOWER, T0x = TW.x - TW.w / 2, T1x = TW.x + TW.w / 2, T0z = TW.z - TW.d / 2, T1z = TW.z + TW.d / 2;
const towerWall = (id, segments) => ({ id, type: 'wall', variant: 'e08_tower_wall', segments, h: 6, width: TW.wall, block: 2, visual: false });
const TOWER_WALLS = [
  towerWall('tower_n', [[[T0x, T0z + 0.3], [T1x, T0z + 0.3]]]),
  towerWall('tower_s', [[[T0x, T1z - 0.3], [T1x, T1z - 0.3]]]),
  towerWall('tower_w', [[[T0x + 0.3, T0z], [T0x + 0.3, TW.z - 0.8]], [[T0x + 0.3, TW.z + 0.8], [T0x + 0.3, T1z]]]), // the main door W
  towerWall('tower_e', [[[T1x - 0.3, T0z], [T1x - 0.3, TW.z - 0.8]], [[T1x - 0.3, TW.z + 0.8], [T1x - 0.3, T1z]]]), // the stair-hall door E
];
/** The stair hall: the walled yard between the tower and the signals wing, a door to the parade, open onto the terrace. */
const HALL = STAIR_HALL;
const STAIR_HALL_WALLS = [
  // (as built: no door to the parade — with one, the parade's south side saw through it and the duty room's east door
  // into the room; the hall is reached from the terrace only)
  { id: 'hall_n', type: 'wall', variant: 'e08_brick_wall', segments: [[[HALL[0][0], HALL[0][1] + 0.3], [HALL[1][0] + 0.25, HALL[1][1] + 0.3], [HALL[1][0] + 0.25, RANGES.south[0][1] + 0.25]]],
    h: 4, width: 0.5, block: 2, visual: false },
  { id: 'hall_w', type: 'wall', variant: 'e08_brick_wall', points: [[61.25, T1z], [61.25, 74]], h: 4, width: 0.5, block: 2, visual: false }, // tower's SE corner → terrace
  // the commandant's court west of the tower (the main door's forecourt): open to the bluff on its west side, its south
  // garden wall shuts the terrace off from the Gestapo pair at the door (they look along the tower's face, north and south)
  // (its east end turns north to meet the tower's south-west corner: no slot between the court and the terrace)
  { id: 'court_s', type: 'wall', variant: 'e08_brick_wall', points: [[COURT.x0, COURT.z1], [T0x + 0.3, COURT.z1], [T0x + 0.3, T1z - 0.3]], h: 2.6, width: 0.45, block: 2, visual: false },
];

/** The perimeter wall (2.4 m brick, iron railing on top) and the main gate with its hut. */
const PERIMETER = [
  ...WALL_RUNS.map((points, k) => ({ id: `wall_${k + 1}`, type: 'wall', variant: 'wall_brick_railing', points, h: 2.4, width: 0.5, block: 2, visual: false })),
  { id: 'gate', type: 'gate', variant: 'gate_iron_double', x: GATE.x, z: GATE.z, rot: 0, w: GATE.w, open: true, visual: false },
  { id: 'gate_hut', type: 'hut', variant: 'e08_gate_hut', x: 95.2, z: 15.8, rot: 0, w: 2.6, d: 2.4, h: 2.6, block: 2, visual: false, baseY: Y },
  { id: 'gatehouse', type: 'house', variant: 'e08_gatehouse', x: GATEHOUSE.x, z: GATEHOUSE.z, rot: 0, w: GATEHOUSE.w, d: GATEHOUSE.d, h: GATEHOUSE.h,
    block: 2, visual: false, baseY: Y },
];
/** The cadet barracks (garrisons). */
const CADET_BARRACKS = Object.entries(BARRACKS).map(([id, b]) => ({ id, type: 'barracks', variant: 'e08_barracks_brick', x: b.x, z: b.z, rot: 0, w: b.w, d: b.d, h: 7,
  block: 2, visual: false, baseY: Y, garrison: true, flag: false, door: b.door }));
/** The flak bastion: a concrete drum 2.5 m high on the bluff's nose (the crew stand on it; nobody climbs it). */
const FLAK_BASTION = { id: 'flak', type: 'crates', variant: 'e08_flak_bastion', x: FLAK.x, z: FLAK.z, rot: 0, w: FLAK.r * 2, d: FLAK.r * 2, h: FLAK_Y - Y,
  block: 2, visual: false, baseY: Y };
/** The terrace's balustrade over the harbour (low: blocks walking, not sight), the cliff stair's head in its gap. */
const BALUSTRADE = [
  { id: 'balustrade_w', type: 'wall', variant: 'e08_balustrade', points: [[10.5, 85.5], [78.6, 85.5]], h: 1.0, width: 0.4, block: 1, visual: false },
  { id: 'balustrade_e', type: 'wall', variant: 'e08_balustrade', points: [[81.6, 85.5], [136.5, 85.5]], h: 1.0, width: 0.4, block: 1, visual: false },
];
/** Props on the bluff (drawn by the art at y 8; gameplay blocks here). */
const BLUFF_PROPS = [
  { id: 'flagpole', type: 'crates', variant: 'e08_flagpole', x: 78, z: 51, rot: 0, w: 0.8, d: 0.8, h: 12, block: 1, visual: false, baseY: Y },
  { id: 'cutter_cradle', type: 'crates', variant: 'e08_cutter', x: 70, z: 44, rot: 0, w: 7.5, d: 2.2, h: 2.4, block: 1, visual: false, baseY: Y },
  { id: 'bikes_n', type: 'crates', variant: 'e08_bicycles', x: 62, z: 39.6, rot: 0, w: 4, d: 0.8, h: 1.0, block: 1, visual: false, baseY: Y },
  { id: 'notice_board', type: 'crates', variant: 'e08_notice_board', x: 90, z: 39.6, rot: 0, w: 2, d: 0.5, h: 2.0, block: 1, visual: false, baseY: Y },
  { id: 'coal_bunker', type: 'crates', variant: 'e08_coal_bunker', x: 36, z: 44, rot: 0, w: 3, d: 2, h: 1.4, block: 1, visual: false, baseY: Y },
];
const BLUFF_HOLES = [
  ...SCHOOL.filter((s) => s.block), ...PERIMETER.filter((s) => s.type !== 'wall' && s.type !== 'gate'), ...CADET_BARRACKS, FLAK_BASTION, ...BLUFF_PROPS,
].map(holeOf);
// (the bluff's trees: declared below, their trunks holed through the walk as well — hoisted for the strips)

/** The bluff trees' trunks (see TREES below). */
const TREE_HOLES = [[26, 20], [22, 44], [60, 17.5], [118, 20], [162, 30], [180, 44], [174, 70], [36, 64], [152, 74], [186, 76]].map(([x, z]) => ({ x, z, r: 0.45 }));

/** The bluff (T2) as a raised level; the shore path, the road ramp (cuttings) and the cliff stair come down from it. */
const LEVELS = [
  // (its top is the school's ground: the trees on it stand rooted in it, their trunks a hand's breadth below the top)
  // (the road ramp's cutting is walled in brick on both sides, x 137.0–137.5 and 142.5–143.0: there the rock stands plumb
  // half a metre behind the outline, behind the walls — its relief never pushes through them into the cutting)
  // (its rock drawn on BLUFF_ART: east of the ramp the crest wanders back from the line in bays and gullies)
  { id: 'bluff', type: 'cliff', variant: 'e08_bluff', points: BLUFF, artPoints: BLUFF_ART, h: Y, block: 2, rockMat: 'rock', clipAllow: ['trunk'],
    // Keep the extra level strips off the graded roads. Their descent starts at the far edge of the paving.
    walkways: [...levelStrips(BLUFF, [...BLUFF_HOLES, ...TREE_HOLES], Y),
      ...levelStrips(ROAD_HEAD, [], Y), ...levelStrips(SHORE_HEAD, [], Y),
      ...RETAINERS.map(({ points, width }) => ({ points, width, y: Y }))],
    abut: [[[ROAD_RAMP.a[0] - ROAD_RAMP.width / 2, 66], [ROAD_RAMP.a[0] - ROAD_RAMP.width / 2, 86], 0.55], [[ROAD_RAMP.a[0] + ROAD_RAMP.width / 2, 86], [ROAD_RAMP.a[0] + ROAD_RAMP.width / 2, 66], 0.55]] },
  { id: 'shore_path', type: 'road', variant: 'e08_shore_path', points: [SHORE_PATH.a.slice(0, 2), SHORE_PATH.b.slice(0, 2)], width: SHORE_PATH.width, visual: false,
    walkways: rampWalkways(SHORE_PATH.a, SHORE_PATH.b, SHORE_PATH.width, SHORE_PATH.steps) },
  { id: 'road_ramp', type: 'road', variant: 'e08_road_ramp', points: [ROAD_RAMP.a.slice(0, 2), ROAD_RAMP.b.slice(0, 2)], width: ROAD_RAMP.width, visual: false,
    walkways: rampWalkways(ROAD_RAMP.a, ROAD_RAMP.b, ROAD_RAMP.width, ROAD_RAMP.steps) },
  { id: 'cliff_stair', type: 'road', variant: 'e08_cliff_stair', points: [[QUAY_HEAD[0][0], QUAY_RUN.a[1]], QUAY_RUN.b.slice(0, 2)], width: QUAY_RUN.width, visual: false,
    walkways: [{ points: [[QUAY_HEAD[0][0], QUAY_RUN.a[1]], QUAY_RUN.a.slice(0, 2)], width: QUAY_RUN.width, y: Y },
      ...rampWalkways(QUAY_RUN.a, QUAY_RUN.b, QUAY_RUN.width, QUAY_RUN.steps)] },
];

/** The harbour at the bluff's foot (y 0). */
const HARBOUR = [
  // the generator house: three brick walls and a roof, open to the east (the panel and its lever inside)
  { id: 'genhouse', type: 'wall', variant: 'e08_genhouse', segments: [
    [[GENHOUSE.x + 4, GENHOUSE.z - 3], [GENHOUSE.x - 4, GENHOUSE.z - 3], [GENHOUSE.x - 4, GENHOUSE.z + 3], [GENHOUSE.x + 4, GENHOUSE.z + 3]],
  ], h: 4, width: 0.5, block: 2, visual: false },
  { id: 'generator', type: 'crates', variant: 'e08_generator', x: GENHOUSE.x - 0.5, z: GENHOUSE.z - 1.4, rot: 0, w: 3.2, d: 1.4, h: 1.6, block: 1, visual: false },
  ...SHEDS.map((s) => ({ id: s.id, type: 'hut', variant: 'e08_boat_shed', x: s.x, z: s.z, rot: 0, w: 7, d: 5, h: 4, block: 2, visual: false })),
  { id: 'it_hut', type: 'hut', variant: 'e08_pow_hut', x: IT_HUT.x, z: IT_HUT.z, rot: 0, w: IT_HUT.w, d: IT_HUT.d, h: IT_HUT.h, block: 2, visual: false },
  { id: 'boathouse_w', type: 'hut', variant: 'e08_boathouse', x: 12.5, z: 106, rot: 0, w: 7, d: 6, h: 4.5, block: 2, visual: false },
  // the S-boat: a deck at water level (its men stand on it), the engine-room hatch takes a time bomb from the quay
  { id: 'sboat', type: 'battleship', variant: 'e08_schnellboot', label: 'S-boat', x: SBOAT.x, z: SBOAT.z, rot: SBOAT.rot, w: SBOAT.w, d: SBOAT.d, h: 3.2,
    deck: true, deckY: SBOAT.deckY, visual: false, destructible: true, bombOnly: true, targetAt: [-(SBOAT_HATCH.x - SBOAT.x), -(SBOAT_HATCH.z - SBOAT.z)] /* local (the hull lies bow west, rot π) */, marker: 'sboat_hatch', hp: 100,
    destroyFx: ['explode', 'removeCrest'] },
  { id: 'lighter', type: 'battleship', variant: 'e08_coal_lighter', label: 'Coal lighter', x: LIGHTER.x, z: LIGHTER.z, rot: LIGHTER.rot, w: LIGHTER.w, d: LIGHTER.d, h: 2,
    deck: true, deckY: 1.0, visual: false },
  // coal heaps on the coal quay (crouch cover) and the trolleys
  ...[[136, 95.5, 5, 3.5], [146, 94.5, 4, 3], [183, 95.5, 5, 4]].map(([x, z, w, d], k) => ({ id: `coal_${k + 1}`, type: 'crates', variant: 'e08_coal_heap', x, z, rot: 0, w, d, h: 1.3, block: 1, visual: false })),
  { id: 'trolleys', type: 'crates', variant: 'e08_coal_trolleys', x: 156, z: 98.6, rot: 0, w: 3.6, d: 1.2, h: 1.2, block: 1, visual: false },
  // the fuel point and Ansbach's trunk on the naval quay, the crates by the sheds
  { id: 'fuel_point', type: 'crates', variant: 'e08_fuel_point', x: 112, z: 93.2, rot: 0, w: 2.4, d: 1.4, h: 1.6, block: 1, visual: false },
  { id: 'trunk', type: 'crates', variant: 'e08_trunk', x: 86.5, z: 98.6, rot: 0, w: 1.2, d: 0.7, h: 0.8, block: 1, visual: false },
  { id: 'crates_sheds', type: 'crates', variant: 'crates', x: 67.5, z: 90.5, rot: 0, w: 2.2, d: 1.6, h: 1.2, block: 1 },
  // the mole's beacon (unlit) at its tip
  { id: 'beacon', type: 'crates', variant: 'e08_beacon', x: 120, z: 147, rot: 0, w: 1.4, d: 1.4, h: 4.5, block: 2, visual: false },
];

/** Trees (3D, drawn by the vegetation in the round): horse chestnuts and planes in the school's grounds (on the bluff:
 * `baseY`, their trunks keep their block through the walk), alders and willows on the shore, scrub in the reeds. */
const tree = (id, species, x, z, h, extra = {}) => ({ id, type: 'tree', species, x, z, r: 0.45, h, ...extra });
const BLUFF_TREES = [
  ['chestnut_1', 'horse_chestnut', 26, 20, 11], ['chestnut_2', 'horse_chestnut', 22, 44, 12], ['chestnut_3', 'horse_chestnut', 60, 17.5, 10],
  ['chestnut_4', 'horse_chestnut', 118, 20, 11], ['plane_1', 'plane', 162, 30, 13], ['plane_2', 'plane', 180, 44, 12], ['ash_1', 'ash', 174, 70, 11],
  ['beech_1', 'beech', 36, 64, 12], ['chestnut_5', 'horse_chestnut', 152, 74, 10], ['beech_2', 'beech', 186, 76, 11],
].map(([id, sp, x, z, h]) => tree(id, sp, x, z, h, { baseY: Y }));
const SHORE_TREES = [
  tree('alder_1', 'alder', 22, 90, 8), tree('alder_2', 'alder', 28, 96.5, 7), tree('willow_1', 'willow', 3, 145, 7), tree('alder_3', 'alder', 2.5, 100, 7.5),
  { id: 'scrub_1', type: 'bush', species: 'hawthorn', x: 14, z: 89, r: 0.8, h: 2.4 }, { id: 'scrub_2', type: 'bush', species: 'sea_buckthorn', x: 25, z: 87.6, r: 0.8, h: 1.8 },
  { id: 'scrub_3', type: 'bush', species: 'sea_buckthorn', x: 3, z: 132, r: 0.7, h: 1.6 },
];
const TREES = [...BLUFF_TREES, ...SHORE_TREES];

const STRUCTURES = joinStructures([
  ...LEVELS, ...SCHOOL, ...TOWER_WALLS, ...STAIR_HALL_WALLS, ...PERIMETER, ...CADET_BARRACKS, FLAK_BASTION, ...BALUSTRADE, ...BLUFF_PROPS, ...HARBOUR, ...TREES,
  // At bluff level the parapet blocks walking but does not screen a standing man.
  ...RETAINERS.map((wall, i) => ({ id: 'retaining_' + i, type: 'wall', variant: 'e08_balustrade',
    ...wall, baseY: Y, h: wall.h - Y, block: 1, visual: false })),
], [['range_n_w', 'range_w'], ['range_n_e', 'range_e'], ['range_e', 'range_s']]); // the quadrangle's ranges meet at its corners

// ---------------------------------------------------------------- the team (design §5)
const COMMANDOS = [
  { role: 'greenberet', x: 8, z: 120, heading: deg(270), inventory: { knife: 1, pistol: 1, decoy: 1, shovel: 1 } },
  { role: 'sniper', x: 5, z: 122, heading: deg(270), inventory: { sniperRifle: 8, pistol: 1, firstAid: 2 } },
  { role: 'diver', x: 9.5, z: 124.5, heading: deg(270), inventory: { knife: 1, pistol: 1, harpoon: 1, divingGear: 1 } },
  { role: 'sapper', x: 6.5, z: 125, heading: deg(270), inventory: { pistol: 1, timeBomb: 2, grenade: 3, wireCutters: 1, bearTrap: 2, cigarettes: 3 } }, // (the kit never mixes time and remote charges: the S-boat's loud answer is a time bomb)
  { role: 'driver', x: 10, z: 121.5, heading: deg(270), inventory: { pistol: 1, smg: 100, firstAid: 2 } },
  { role: 'spy', x: 4.5, z: 118, heading: deg(270), inventory: { pistol: 1, lethalInjection: 1, firstAid: 6 } },
  { role: 'grethe', x: 7, z: 117.5, heading: deg(270), inventory: { beretta: 1, lipstick: 1, cigarettes: 2 } },
  // Tonino: one of the Italian internees on the coal quay, playable when a commando reaches him
  { role: 'tonino', x: 162, z: 96, heading: deg(90), joinsAt: { x: 162, z: 96, r: 4 }, work: 'shovel', inventory: { stones: 50, cigarettes: 3 } },
];

// ---------------------------------------------------------------- enemies (design §7; base = Easy, `only: 'hard'` extras)
const sentry = (id, x, z, h, sweep, extra = {}) => ({ id, soldierType: 'sentry', x, z, heading: deg(h), post: { heading: deg(h), sweep }, flags: { holdsPost: true, investigates: false }, ...extra });
const post = (id, type, x, z, h, sweep, extra = {}) => ({ id, soldierType: type, x, z, heading: deg(h), post: { heading: deg(h), sweep }, ...extra });
const walker = (id, pts, extra = {}, type = 'PINGPONG') => {
  const [a, b] = pts;
  return { id, soldierType: 'soldier', x: a.x, z: a.z, heading: Math.atan2(b.z - a.z, b.x - a.x), flags: { investigates: true }, route: { type, vel: 1.0, points: pts }, ...extra };
};
/** The cadet NCO's parade patrol (sergeant + 2 in file). */
const squad = (ids, pts) => ids.map((id, k) => ({
  id, soldierType: k ? 'trooper' : 'sergeant', x: pts[0].x - 1.2 * k, z: pts[0].z, heading: 0, ...UP,
  squad: { id: 'parade', leader: ids[0], columns: 1 }, flags: { investigates: true }, route: { type: 'LOOP', vel: 1.0, points: pts },
}));
/** The perimeter road's dog patrol: handler (a soldier) + his dog heeling behind. */
const DOG_LOOP = [P(12, 20, 10), P(188, 20, 10), P(188, 62, 10), P(114, 62), P(114, 80, 10), P(40, 80), P(28, 66), P(12, 52, 10)];
const dogPatrol = (h, d, pts, extra = {}) => [
  { id: h, soldierType: 'soldier', x: pts[0].x, z: pts[0].z, heading: 0, ...UP, flags: { investigates: true }, route: { type: 'LOOP', vel: 1.0, points: pts }, ...extra },
  { id: d, soldierType: 'dog', x: pts[0].x - 1.5, z: pts[0].z, heading: 0, ...UP, handler: h, flags: { investigates: true }, ...extra },
];
/** An internee of the coal gang: a prisoner's body (no uniform, no rifle: ai/bcd-enemy.js `body`), shovelling coal at his
 * place (art/shovel-work.js `work`). */
const pow = (id, x, z, h, body) => ({ id, soldierType: 'pow', x, z, heading: deg(h), post: { heading: deg(h), sweep: 0 }, body, work: 'shovel' });

const ENEMIES = [
  // ===== the gate (z_gate)
  sentry('ng1', 88, 8.5, 270, 25, UP), sentry('ng2', 92, 8.5, 270, 25, UP),
  post('gh1', 'soldier', 94.4, 17.7, 180, 0, { ...UP, flags: { holdsPost: true, investigates: false } }),
  post('ge3', 'gestapo', 101.5, 18.4, 270, 0, { ...UP, flags: { holdsPost: true } }),
  post('ge4', 'gestapo', 106.5, 18.4, 270, 0, { ...UP, flags: { holdsPost: true } }),
  // ===== the perimeter (z_school)
  ...dogPatrol('dp1', 'kd1', DOG_LOOP),
  walker('pw1', [P(14, 24, 6, 270), P(30, 66, 6, 90)], UP),
  walker('pw2', [P(160, 22, 6, 270), P(188, 58, 6, 90)], UP),
  // ===== the tower: the signal deck (y 24: its men's bodies, like the flak drum's, lie where nobody below can see them —
  // `quietBody`), the Gestapo at the main door, the duty room
  post('tw1', 'soldier', 54, 69.3, 90, 90, { y: DECK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }),
  post('tw2', 'soldier', 58, 69.3, 90, 90, { y: DECK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }),
  post('ge1', 'gestapo', 49.4, 64.2, 270, 30, { ...UP, flags: { holdsPost: true } }),
  post('ge2', 'gestapo', 49.4, 67.8, 90, 30, { ...UP, flags: { holdsPost: true } }),
  // the Gestapo chief: from the gatehouse to the duty room's door and back by the parade's west side
  { id: 'ge5', soldierType: 'gestapo', x: 103, z: 26, heading: deg(180), ...UP, flags: { investigates: true },
    route: { type: 'PINGPONG', vel: 1.0, points: [P(103, 26, 60, 270), P(80, 26), P(76, 40), P(56, 58), P(47.8, 59.6), P(47.8, 62.6, 30, 180)] } },
  post('ansbach', 'officer', 56, 66, 180, 0, { ...UP, skin: 'general', name: 'Oberst Viktor Ansbach', flags: { holdsPost: true } }),
  post('sf1', 'soldier', 57.6, 62.9, 270, 0, { ...UP, flags: { holdsPost: true, investigates: false } }),
  post('sf2', 'soldier', 57.6, 69.1, 90, 0, { ...UP, flags: { holdsPost: true, investigates: false } }),
  // the adjutant (the Spy's officer tunic): duty room ↔ the telephone exchange's terrace door, through the stair hall
  { id: 'adj', soldierType: 'lieutenant', x: 58.5, z: 66, heading: 0, ...UP, flags: { investigates: true },
    route: { type: 'PINGPONG', vel: 1.0, points: [P(58.5, 66, 40, 180), P(63.6, 66), P(63.6, 75.5), P(80, 76.2, 20, 270)] } },
  // ===== the parade
  sentry('so1', 78, 62.8, 270, 50, UP),
  sentry('ps1', 78, 49.6, 90, 60, UP),
  ...squad(['cp1', 'cp2', 'cp3'], [P(60, 40), P(96, 40, 6), P(96, 61, 6), P(60, 61, 6)]),
  sentry('cb1', 119.2, 40, 180, 20, UP), sentry('cb2', 119.2, 56, 180, 20, UP), // (the barracks doors: they watch the lane, not the terrace)
  sentry('st1', 81.8, 84.4, 30, 50, UP), // the cliff stair's head, looking down the flight
  sentry('rp2', 140, 63.6, 90, 50, UP), // the ramp's head, looking down it
  sentry('ck1', 37, 38, 270, 40, UP), // the commandant's kitchen yard
  // ===== the flak bastion (y 10.5): the quad 20 mm's crew and the searchlight man, over the Noor
  post('fk1', 'soldier', 20.4, 81.2, 45, 70, { y: FLAK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }),
  post('fk2', 'soldier', 23.6, 81.6, 45, 70, { y: FLAK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }),
  post('fk3', 'soldier', 22.6, 77.6, 45, 60, { y: FLAK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }),
  // ===== the harbour (z_harbour, y 0)
  walker('q1', [P(46, 97.6, 6, 90), P(84, 97.6, 6, 90)]), // the quay's edge from the generator house to the S-boat's bow
  sentry('gh2', 44.9, 93, 0, 50), // the generator house's door, east along the quay's back
  post('gn1', 'soldier', 37.3, 93.6, 180, 0, { flags: { holdsPost: true, investigates: false } }), // at the panel, back to the door
  sentry('sh1', 56, 88.4, 90, 40), // between the boat sheds
  post('sb1', 'soldier', 86, SBOAT.z, 270, 60, { y: SBOAT.deckY, flags: { holdsPost: true, investigates: false } }), // the S-boat's bridge, the deck watch
  post('sk1', 'truckDriver', 93, SBOAT.z + 0.6, 0, 0, { y: SBOAT.deckY }), // the skipper, asleep in his wheelhouse
  sentry('sb2', 90, 99.2, 90, 40), // the gangway
  walker('m1', [P(120, 103, 8, 90), P(120, 140, 8, 90)]), // the mole
  sentry('m2', 120, 145.6, 90, 60), // the beacon: the flying boat stops beside him
  sentry('rp1', 140, 88.6, 270, 50), // the ramp's foot, looking up it
  post('cq1', 'soldier', 151, 92.6, 90, 50, { flags: { holdsPost: true, investigates: true } }), // the coal gang's guards
  post('cq2', 'soldier', 180, 94, 180, 50, { flags: { holdsPost: true, investigates: true } }),
  post('cl1', 'soldier', 170, LIGHTER.z + 1.2, 90, 50, { y: 1.0, flags: { holdsPost: true, investigates: false } }), // the lighter's anchor watch, out over the Noor
  sentry('lh1', 172, 92.2, 90, 25), // the internees' hut door: he watches the quay in front of the hut
  sentry('wb1', 21, 96.5, 90, 15), // the shore below the flak point, south over the reeds (the west boathouse hides the beach behind it; the bluff's foot west of him is his back)
  // the Italian internees shovelling coal (civilians; they wait in their hut once both guards are down)
  pow('pow1', 150.5, 96.5, 90, 'prisoner_worker'), pow('pow2', 154, 97.4, 80, 'prisoner_farmhand'), pow('pow3', 157.5, 96.4, 100, 'prisoner_clerk'),
  pow('pow4', 165.5, 97.2, 90, 'prisoner_farmhand'), pow('pow5', 168.6, 96.2, 70, 'prisoner_worker'), pow('pow6', 159.8, 98, 110, 'prisoner_clerk'),
  // ===== Hard only (design §12)
  ...dogPatrol('dp2', 'kd2', [...DOG_LOOP].reverse(), { only: 'hard' }),
  { ...walker('cb3', [P(115, 34, 4, 90), P(115, 62, 4, 270)], UP), only: 'hard' },
  { ...sentry('st2', 99.4, 89, 180, 50), only: 'hard' }, // the stair's foot, up the flight
  { ...sentry('ob1', 13, 84, 165, 40, UP), only: 'hard' }, // the bluff's west nose, over the reeds
  { ...post('fkg', 'soldier', 22, 83.4, 90, 40, { y: FLAK_Y, elevated: true, quietBody: true, flags: { holdsPost: true, investigates: false } }), only: 'hard' }, // the gun commander on the drum
  { ...walker('q2', [P(84, 94, 0), P(46, 94, 0)]), only: 'hard' }, // the quay's back, opposite phase
  { ...sentry('sb3', 104, 99.2, 270, 40), only: 'hard' }, // the stern bollard
  { ...sentry('bw1', 110.6, 95.4, 180, 50), only: 'hard' }, // the fuel point
  { id: 'mg_m', soldierType: 'mg', x: 123, z: 101.6, heading: deg(90), emplacement: 'mgn_mole', only: 'hard',
    post: { heading: deg(90), sweep: 60, giro: 120 } }, // the mole root's MG
  { id: 'sn1', soldierType: 'snitch', x: 150, z: 95.6, heading: 0, only: 'hard', flags: { investigates: false }, body: 'prisoner_oldman',
    route: { type: 'PINGPONG', vel: 0.8, points: [P(150, 95.6, 4), P(170, 95.6, 4)] } }, // the informer among the gang
];

/** The school's lights (one circuit off the generator: o3 cuts it): the quay floods, the coal gang's lamp, the terrace's
 * lamps and the gate's floods on the bluff (`y`: their base on the level). Street furniture: no block. */
const lamp = (type, x, z, rot, extra = {}) => ({ type, x, z, rot, circuit: 'school', block: false, ...extra });
const QUAY_POOL = { fwd: 1.95, scale: 0.75, long: 0.75 };
const FURNITURE = [
  // (the quay floods' ground pools drawn nearer the lamps and smaller: centred 5.5 m out and reaching 15 m along the
  // beam they lay over the water by the S-boat, and the water pass showed them through the surface as a beige band at
  // her waterline — review r2; their bright middle now falls on the quay. Each is 15 m wide and 11 m deep, centred 2 m
  // ahead of its heads (0.6 m out from the pole) and ending at z 99.4, short of the copings (inner edge z 99.5): one
  // reaching in under a coping lay 4 cm below its top, the polygon offset pulled it level with it at the closest zoom,
  // and the two fought — r3. The z 92.2 flood's pool starts 1 m nearer its heads to end there too.) Over the coal quay the setts are black with
  // coal dust, and its flood's and the gang's lamp's pools are a fifth as bright: a pool is additive light, the same over
  // any ground, and at r2's half strength it still washed the dust out to a smooth beige sheet — review r3; the lamps'
  // real lights, which light the coal by its own dark albedo, are unchanged)
  ...[[47, 91.2], [74, 91.2], [104, 91.2], [127, 92.2]].map(([x, z]) => lamp('floodlight', x, z, Math.PI / 2,
    { poolOpts: { ...QUAY_POOL, fwd: QUAY_POOL.fwd - (z - 91.2) } })),
  lamp('floodlight', 150, 91.2, Math.PI / 2, { poolOpts: { ...QUAY_POOL, gain: 0.15 } }),
  lamp('lamp_post', 160, 93.4, Math.PI / 2, { variant: 'harbour', poolOpts: { gain: 0.2 } }),
  ...[[50, 84.4], [68, 84.4], [92, 84.4], [108, 84.4]].map(([x, z]) => lamp('lamp_post', x, z, Math.PI / 2, { variant: 'harbour', y: Y })),
  lamp('floodlight', 86.2, 11.2, -Math.PI / 2, { y: Y }), lamp('floodlight', 93.8, 11.2, -Math.PI / 2, { y: Y }),
];

/** The harbour's paving (step 3p pavements, visual): the naval quay and the mole in granite flags with their quay walls,
 * copings, bollards and rings on the water faces; the coal quay in setts. */
const PAVEMENTS = [
  // (the mole's root corners are chamfered 0.4 m: square inside corners doubled the quay's kerb stones there)
  { id: 'quay_naval', surface: 'quay', points: [[40, 92], [130, 92], [130, 100], [122.4, 100], [122, 100.4], [122, 148], [118, 148], [118, 100.4], [117.6, 100], [40, 100]], edge: 'hard', grid: false,
    // (no repair patches: the shader's tar-over-stone patch is a hard-edged near-black rectangle on these pale flags — 6 by
    // 2 m by the mole's root, another by the bowser — that read as holes or shadows; review r3)
    quay: { edges: [2, 3, 4, 5, 6, 7, 8], bollards: 9, rings: true }, wear: 0.45, cracks: 0.35, patches: 0, weeds: 0.2, puddles: 0.15 },
  // (the coal quay's setts dark with coal dust — review r2: they were the brightest surface in the harbour; review r3: their
  // joints packed black with it and its grime smears coal, `dirt` — the theatre's pale earth in the joints had kept the
  // clean tile grid showing through the tint; few puddles or pale repairs on a staithe)
  { id: 'quay_coal', surface: 'setts', points: [[130, 92], [190, 92], [190, 100], [130, 100]], edge: 'hard', grid: false,
    quay: { edges: [2], bollards: 12, rings: true }, wear: 0.7, cracks: 0.4, patches: 0, weeds: 0.1, puddles: 0,
    tint: [0.22, 0.215, 0.21], dirt: [0.03, 0.029, 0.028] },
];

const VEHICLES = [
  { id: 'mgn_mole', vehicleType: 'mgNest', x: 123, z: 101.6, heading: deg(90), gunner: 'mg_m', driveable: true, only: 'hard' },
];

const INTERACTABLES = [
  { kind: 'lever', id: 'gen_lever', x: GEN_LEVER.x, z: GEN_LEVER.z },
  { kind: 'pushable', id: 'bowser', variant: 'tank', x: 108, z: 96.6 },
  // the last key-table case on the map table in the duty room (o2): any commando takes it with the hand
  { kind: 'documents', id: 'case', label: 'Key-table case', x: 54.2, z: 64.2 },
];

// ---------------------------------------------------------------- alarm zones and garrisons (design §8)
const Z_GATE = box(60, 0, 120, 28);
const ZONES = [
  { id: 'z_shore', poly: [[0, 86], [31, 86], [31, 100], [12, 100], [12, 160], [0, 160]], onSeen: null, onHeard: null },
  { id: 'z_gate', poly: Z_GATE, onSeen: 'RG', onHeard: 'RG' },
  { id: 'z_school', poly: [[0, 0], [60, 0], [60, 28], [120, 28], [120, 0], [200, 0], [200, 86], [0, 86]], onSeen: 'RSCH', onHeard: 'RSCH' },
  { id: 'z_harbour', poly: [[31, 86], [200, 86], [200, 160], [12, 160], [12, 100], [31, 100]], onSeen: 'RHARB', onHeard: 'RHARB' },
];
const pts = (list) => list.map(([x, z]) => P(x, z));
const GARRISONS = {
  bar1: { pool: 6, squads: [
    { id: 'b1a', event: 'RSCH', size: 3, leader: 'sergeant', exitVel: 2.7, loopVel: 1.8, door: BARRACKS.bar1.door,
      exitRoute: pts([[119, 40], [112, 46], [96, 44]]), loop: pts([[96, 44], [62, 44], [62, 60], [46, 62], [46, 80], [110, 80], [110, 62]]) },
  ] },
  bar2: { pool: 6, squads: [
    { id: 'b2a', event: 'RHARB', size: 3, leader: 'sergeant', exitVel: 2.7, loopVel: 1.8, door: BARRACKS.bar2.door,
      exitRoute: pts([[119, 56], [130, 63], [140, 64], [140, 90], [126, 96]]), loop: pts([[120, 102], [120, 144], [120, 102], [60, 97], [120, 97]]) },
    { id: 'b2b', event: 'RSCH', size: 3, leader: 'sergeant', exitVel: 2.7, loopVel: 1.8, door: BARRACKS.bar2.door,
      exitRoute: pts([[119, 56], [130, 63], [140, 64], [140, 90], [150, 94]]), loop: pts([[150, 94], [186, 96], [150, 94], [70, 94]]) },
  ] },
};

// ---------------------------------------------------------------- the mission
const def = {
  id: 'e08', campaign: 'BCD', number: 8,
  title: 'Lights Out', place: 'Marinesignalschule Rüdeholm, Schleswig, Germany', date: '1945-05-04',
  pin: { lat: 54.70, lon: 9.75 },
  context: 'Berlin has fallen, and the men who ran the secret war are looking for ships. Oberst Viktor Ansbach of Referat N waits at a naval signals school on the Schleswig coast for an S-boat that sails for Norway at first light.',
  subtitle: 'Marinesignalschule Rüdeholm, Schleswig · 4 May 1945',
  theater: 'temperate',
  coneColors: 'green',
  size: [200, 160],
  seed: 1945_0504,
  briefing: {
    historical: 'May 1945. Berlin has fallen, and what is left of the government sits in a naval school at Flensburg. The men who ran the secret war are looking for ships. Oberst Viktor Ansbach has brought the last of Referat N to the signals school at Rüdeholm, on the Noor, fifteen kilometres down the coast.',
    text: 'All six of you, and both our friends. Grethe grew up in Flensburg; her auxiliary\'s uniform walks into any signals office in the Reich. The gang shovelling coal on the quay are Italians taken in Naples in September; Tonino is one of them, and he comes home with you. At first light, twenty to five, the S-boat at the school\'s quay sails for Norway with Ansbach and his case aboard, and if the alarm sounds first she sails at once. So Ansbach is bound, in your hands, before anything else happens. He is in the signal tower\'s duty room, two Gestapo men at its door. Then the lights: a flying boat will not land on a lit fjord, so the school\'s generator must stop, and the flak point on the bluff must be quiet. When the Noor is dark and the gun silent, a Sunderland taxis to the end of the mole and waits one minute. Everyone aboard, and the man who kept the index.',
    objectivesSummary: 'Take Oberst Ansbach alive and put him aboard the flying boat. Take the key-table case. Cut the school\'s generator. Silence the flak point. Reach Tonino on the coal quay. Everyone aboard the flying boat.',
    hints: [
      'The sky is Ansbach\'s clock. When you can see the far shore and he is still free, you are too late.',
      'Nothing loud, nothing seen, until Ansbach is in handcuffs. After that an alarm costs you only the school\'s garrison.',
      'A cuffed officer on strings walks like a free man. Ansbach can walk down his own stair to his own quay.',
      'The Gestapo see through every uniform and will not stop to talk. Their backs are like anyone else\'s.',
      'The flying boat will not wait long at the end of the mole: have everyone there when she stops.',
    ],
  },
  // the night rig with a strong moon (the player must read the school by it), greying to first light over the clock (art)
  // (the fill: a moonlit sky and the pale setts and slates throwing the moon back — the walls in the moon's shadow, the
  // ones the camera faces, read as dim brick, not black: hemisphere sky/ground and environment lifted)
  lighting: { hdri: 'night', lut: 'night', kelvin: 8200, sunElevDeg: 42, sunIntensity: 1.15, hemiSky: 0x3a4c70, hemiGround: 0x2c2e34,
    hemiIntensity: 1.05, envIntensity: 1.0, exposure: 1.6, fog: { color: 0x1a2230, near: 90, far: 440 } },
  water: { velocity: 0.05, angleDeg: 180, turbulence: 0.15 },
  ambient: { habitat: 'fjord', birds: true, roost: true }, // (the gulls sit out the night: they take wing as it greys — art/e08-dressing.js)
  vegetation: { reeds: false }, // (a naval quay and a mole: no reed stands along their walls)
  baseTerrain: 'grass',
  terrain: TERRAIN,
  structures: STRUCTURES,
  furniture: FURNITURE,
  pavements: PAVEMENTS,
  commandos: COMMANDOS,
  enemies: ENEMIES,
  vehicles: VEHICLES,
  interactables: INTERACTABLES,
  items: [],
  // the S-boat falls only to a charge at her engine-room hatch, set from the quay's edge beside it
  markers: [{ id: 'sboat_hatch', x: SBOAT_HATCH.x, z: 100.2, r: 2.6, target: 'sboat' }],
  objectives: [
    { id: 'o1', text: 'Take Oberst Ansbach alive and put him aboard the flying boat', type: 'deliver', targets: ['ansbach'], required: true },
    { id: 'o2', text: 'Take the last key-table case', type: 'script', required: true },
    { id: 'o3', text: 'Lights out: cut the school\'s generator', type: 'script', required: true },
    { id: 'o4', text: 'Silence the flak point', type: 'kill', targets: ['fk1', 'fk2', 'fk3'], required: true },
    { id: 'o5', text: 'Reach Tonino among the coal gang', type: 'script', required: true },
    { id: 'o6', text: 'Everyone, Grethe, Tonino and Ansbach aboard the flying boat', type: 'escape', vehicleId: 'sunderland', required: true },
  ],
  extraction: {
    vehicleId: 'sunderland', vehicleType: 'sunderland', friendly: true, spawnAt: FLYING_BOAT.spawn, spawnWhen: ['o3', 'o4'],
    spawn: { operators: [], boardAny: true },
    arrive: { x: FLYING_BOAT.stop.x, z: FLYING_BOAT.stop.z, speed: 8 },
    exit: FLYING_BOAT.exit, leave: { x: FLYING_BOAT.leave.x, z: FLYING_BOAT.leave.z, speed: 12 },
    requires: ['o1', 'o2', 'o5'], // (she takes off once Ansbach is aboard, the case is in hand and Tonino with us)
  },
  zones: ZONES,
  barracks: GARRISONS,
  alarmFail: { zones: ['z_school', 'z_harbour'], unless: (w) => ansbachSafe(w), message: 'ANSBACH HAS SAILED FOR NORWAY.' },
  triggers: [
    { on: 'device', match: { id: 'gen_lever' }, once: true, do: [{ objective: 'o3', set: 'done' }, { message: 'The school goes dark.', kind: 'objective' }] },
    { on: 'unit:freed', match: { unit: 'tonino' }, once: true, do: [{ objective: 'o5', set: 'done' }, { message: 'Tonino: "Finalmente. Where is the boat?"', kind: 'objective' }] },
    { on: 'objective', match: { id: 'o4', status: 'done' }, once: true, do: [{ message: 'The flak point is silent.', kind: 'objective' }] },
  ],
  script: e08Script,
  timer: E08_TIMER,
  // the script's own state (the gang sent home, the flying boat's clocks) is saved with the game
  setpieces: [{ type: 'e08_state', id: 'e08_state' }],
  climbLinks: [],
  ladders: [],
  jails: [],
  rules: {},
  par: { time: 1260 },
  cameraStart: { x: 14, z: 112 },
  startDisguised: [],
  variants: {
    easy: {
      par: { time: 1380 }, routeSpeedMul: 0.8, pauseMul: 2.5,
      enemyPatch: { so1: { post: { heading: deg(270), sweep: 30 } }, m2: { post: { heading: deg(90), sweep: 40 } },
        cq1: { post: { heading: deg(90), sweep: 30 } }, cq2: { post: { heading: deg(180), sweep: 30 } } },
      timer: { ...E08_TIMER, t: 1700 },
      flyingBoatWait: 90, towerAlarmDelay: 40,
    },
    hard: {
      par: { time: 1260 }, timer: { ...E08_TIMER, t: 1500 }, flyingBoatWait: 60, towerAlarmDelay: 20,
      // (design §12) the Gestapo chief spends less time in his office, the stair head sweeps wider, and the mole's
      // walker glances back up the mole from its far end
      enemyPatch: {
        ge5: { route: { type: 'PINGPONG', vel: 1.0, points: [P(103, 26, 40, 270), P(80, 26), P(76, 40), P(56, 58), P(47.8, 59.6), P(47.8, 62.6, 30, 180)] } },
        st1: { post: { heading: deg(30), sweep: 70 } },
        m1: { route: { type: 'PINGPONG', vel: 1.0, points: [P(120, 103, 8, 90), P(120, 140, 8, 270)] } },
      },
    },
  },
};

registerExpansionMission(def);
export default def;
