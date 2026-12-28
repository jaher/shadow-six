/**
 * LIGHTS OUT mission 8 "Lights Out": the mission's own art (docs/expansion/e08.md §13), built by the mission script
 * (scripts/e08.js) in the browser only. The gameplay structures are `visual: false`; this draws them where they stand,
 * the bluff's level at y 8 included:
 *   - the bluff's grassed top (the cliff mass itself is the engine's rock cliff), the parade's setts, the terrace's
 *     flags, the school's gravel ways, the north road;
 *   - the red-brick school (four ranges, the gateway arch), the signal tower (its duty room open to view while a man is
 *     in it or at its doors: the upper tower fades), the stair hall's walls, the gatehouse and gate, the perimeter
 *     wall, the cadet barracks, the flak bastion, the terrace's balustrade, the flagpole with its signal hoist;
 *   - the three ways down (the shore path, the road ramp, the cliff stair);
 *   - the harbour: quay and mole copings, the beacon, the generator house, the boat sheds, the internees' hut, the
 *     boathouse, the coal heaps and trolleys, the lighter, the S-boat (she casts off when the mission is lost to her);
 *   - lights out (o3): the school circuit's lamps go dark (render/street-lights setCircuit), the searchlight's lens too;
 *   - the dawn (art/e08-dawn.js): over the first-light clock the night rig goes over to grey first light — a shadowless
 *     first light up in the low east-north-east, every light brighter and greyer, the grade from 'night' towards
 *     'temperate'.
 * Visual only: nothing here reads or writes the simulation.
 * @module art/e08-dressing
 */
import { schoolIron } from './custom-rails.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  Y, DECK_Y, FLAK_Y, BLUFF_ART, RANGES, TOWER, STAIR_HALL, BARRACKS, GATEHOUSE, WALL_RUNS, GATE, FLAK, SHORE_PATH, ROAD_RAMP,
  SHORE_HEAD, ROAD_HEAD, RETAINERS,
  QUAY_RUN, QUAY_HEAD, MOLE, BEACON, SBOAT, GENHOUSE, GEN_LEVER, SHEDS, IT_HUT, LIGHTER, PARADE, TERRACE, FLYING_BOAT, box,
} from '../missions/scripts/e08-layout.js';
import { dressingMaterial, consolidate, boulderGeometry, rng } from './dressing.js';
import { DepotLoads } from './depot-loads.js';
import { ambientLifeOf } from '../render/ambient-life.js';
import { resolveLighting } from '../engine/lighting.js';
import { StairField } from '../world/stairs.js';
import { harbourRoad, stoneFlight } from './terrain/harbour-cut.js';
import { groundPoly, wornRibbon, vcMat, wayProfile, sodColor, distToLine } from './e08-ground.js';
import { paintedMaterial } from './kit-props.js';
import { makeFlag, FLAG_UNIFORMS } from './flags.js';
import { resolveWind } from '../world/wind.js';
import { LIFT as PAVE_LIFT } from './pavement/road-mesh.js';
import {
  E08M, bx, ab, cyl, beam, flatPoly, hipRoofGeo, schoolRange, signalTower, brickWall, balustrade, stairFlight,
  bollard, quayEdge, timberShed, coalHeap, schnellboot, coalLighter, generatorSet, setLit, flyingBoat, trainingCutter, trailerBowser, weatheredBrick, shoreSpur, coalSpill,
} from './e08-kit.js';
import { flakPoint } from './e08-flak.js';
import { E08_DAWN, dawnKey, dawnFactor, dawnRig, lerpGrade, lightDir } from './e08-dawn.js';
import { GRADES, gradeFor, bakeLUTData } from '../engine/grade.js';

const Y1 = Y + 0.03; // the bluff's paving / grass over the cliff's top
/** The moon-fill light's strength: the sky and the pale setts opposite the moon throw light back onto the walls in its
 * shadow — the faces the camera looks at. Low and neutral (review r2: at 0.3, bluish, the camera-facing brick read black,
 * RGB ~5,1,8): it lifts the walls far more than the ground. */
const FILL_I = 1.3;

/** Grow / shrink an orthogonal-ish polygon by `d` (positive: outwards) with mitred corners. */
function offsetPoly(pts, d) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx2, bz2] = pts[(i + 1) % pts.length]; area += ax * bz2 - bx2 * az; }
  const sgn = area > 0 ? 1 : -1, n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], c = pts[i], q = pts[(i + 1) % n];
    const e1 = norm([c[0] - p[0], c[1] - p[1]]), e2 = norm([q[0] - c[0], q[1] - c[1]]);
    const n1 = [e1[1] * sgn, -e1[0] * sgn], n2 = [e2[1] * sgn, -e2[0] * sgn];
    const m = norm([n1[0] + n2[0], n1[1] + n2[1]]), k = d / Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
    out.push([c[0] + m[0] * k, c[1] + m[1] * k]);
  }
  return out;
}
const norm = ([x, z]) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

/** The bluff's top: its drawn outline (BLUFF_ART: the crest's bays east of the ramp) carried past the map's north, west
 * and east edges (the cliff mass goes on over the apron there: dressing buildCliff `edge`), pulled in from the faces. */
function bluffTop() {
  const ext = 70;
  const P = BLUFF_ART.map(([x, z]) => [x <= 0 ? -ext : x >= 200 ? 200 + ext : x, z <= 0 ? -ext : z]);
  return offsetPoly(P, -0.32);
}

/** Build the whole scenery (sync). */
export function buildE08Art(w) {
  if (!w.scene || w._e08Art) return w._e08Art;
  setLit(!(w.objectives || []).some((o) => o.id === 'o3' && o.done));
  const root = new THREE.Group(); root.name = 'e08:art';
  const parts = new THREE.Group(); parts.name = 'e08:parts';
  root.add(parts);
  // ---- the bluff's surfaces
  // (the ways — the north road from the gate to the gateway, the perimeter road the dogs walk, the west lane, the
  // barracks lane, the gatehouse's way — and the desire lines the school's men have trodden across the grass between
  // its doors and the ways; heights: the sod 1.5 cm over the bluff, the desire lines 0.8 cm over the sod, the paving
  // (parade, terrace) 3 cm, the ways from 4 cm a centimetre apart: no two surfaces within a centimetre of a plane)
  const WAYS = [
    { pts: [[90, -40], [90, 12], [83, 20], [76, 26.4]], w: 5, mat: E08M.cobble(), ruts: true, tile: 2.2 }, // (stops short of the gateway's own floor)
    { pts: [[12, 20], [188, 20], [188, 62], [114, 62], [114, 80]], w: 3.2, ruts: true },
    { pts: [[12, 20], [12, 52], [28, 66], [40, 78]], w: 3.0 },
    { pts: [[116, 32], [116, 70]], w: 3.2, ruts: true },
    { pts: [[103, 25], [80, 26]], w: 2.4 },
  ];
  const DESIRE = [
    [[108.5, 55], [112, 55.4], [114.6, 55.8]], // the instructors' range → the barracks lane
    [[108.5, 55], [111.5, 50], [114.5, 42.5]],
    [[117.4, 40.1], [120.6, 40]], [[117.4, 56.1], [120.6, 56]], // the lane → the barracks doors
    [[41.6, 37], [32, 39.5], [14, 43.5]], // the commandant's wing → the west lane
    [[59, 27.6], [58.2, 24.2], [57.5, 21.6]], // the north range's back door → the perimeter road
    [[42.5, 66], [35.5, 67.2], [29.6, 66.4]], // the commandant's court → the west lane
    [[30, 69], [26.5, 75], [24.5, 77.5]], // the west lane → the flak point
  ];
  const WALLS = [...Object.values(RANGES), box(TOWER.x - TOWER.w / 2, TOWER.z - TOWER.d / 2, TOWER.x + TOWER.w / 2, TOWER.z + TOWER.d / 2),
    ...Object.values(BARRACKS).map((b) => box(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2)),
    box(GATEHOUSE.x - GATEHOUSE.w / 2, GATEHOUSE.z - GATEHOUSE.d / 2, GATEHOUSE.x + GATEHOUSE.w / 2, GATEHOUSE.z + GATEHOUSE.d / 2)];
  const halo = [...WAYS.map((q) => ({ pts: q.pts, w: q.w * 1.15, halo: 1.5, k: 0.75 })), ...DESIRE.map((pts) => ({ pts, w: 0.5, halo: 1.3, k: 1 }))];
  const fine = (x, z) => x > -2 && x < 202 && z > -2 && z < 88;
  const nearLine = (x, z) => halo.some((L) => distToLine(x, z, L.pts) < L.w / 2 + L.halo + 1.5);
  const grass = groundPoly(bluffTop(), Y + 0.015, vcMat(E08M.sod()), { tile: 4.5, color: sodColor(halo, WALLS),
    maxLen: (x, z) => (!fine(x, z) ? 10 : nearLine(x, z) ? 1.5 : 3) });
  grass.name = 'e08:bluff-grass'; root.add(grass);
  // (the parade's setts stop at the stair hall: the hall's north end lies inside the parade's box, and its granite floor
  // there at the same height fought the setts — the parade is notched round it instead)
  {
    const [[px0, pz0], , [px1, pz1]] = PARADE, [[hx0, hz0], , [hx1]] = STAIR_HALL;
    root.add(flatPoly([[px0, pz0], [px1, pz0], [px1, pz1], [hx1, pz1], [hx1, hz0], [hx0, hz0], [hx0, pz1], [px0, pz1]], Y1, E08M.cobble(), 2.2));
  }
  root.add(flatPoly(box(TERRACE[0][0] + 4, TERRACE[0][1], TERRACE[2][0] - 2, 85.4), Y1, E08M.granite(), 1.8));
  root.add(flatPoly(box(52, 28, 98, 38.2), Y1 - 0.005, E08M.cobble(), 2.2)); // (under the north range: the gateway's floor)
  root.add(flatPoly(box(61, 62, 66, 74), Y1, E08M.granite(), 1.6)); // the stair hall
  // the desire lines: a bare, trodden strip down the middle of each (the sod's colour browns the grass either side)
  const earth = vcMat(paintedMaterial('mud', 0x8f8068));
  for (const [k, pts] of DESIRE.entries()) {
    const m = wornRibbon(pts, Y + 0.023, 0.55, earth, { seed: 40 + k, wander: 0.35, rag: 0.14, step: 0.8, tile: 2, across: [-1, -0.4, 0, 0.4, 1],
      profile: (v) => (Math.abs(v) > 0.9 ? 0.86 : 1) });
    m.name = 'e08:desire'; root.add(m);
  }
  // the ways: ribbons that wander in width, with ragged verges, the lorry ways' two ruts and their paler crown; the
  // gravel ways (review r2: "a flat ribbon") wander more, their verges torn deeper by the grass, the gravel patchy along
  // them — thinned to the earth in places, fresh and pale where it was last spread
  for (const [k, q] of WAYS.entries()) {
    const base = wayProfile(q.ruts), gravel = !q.mat;
    const patchy = (v, s) => base(v) * (0.86 + 0.14 * Math.sin(s * 0.83 + v * 1.7 + k) * Math.sin(s * 0.31 + 2.1 * k) + 0.1 * Math.sin(s * 2.3 - v * 3.1));
    const m = wornRibbon(q.pts, Y + 0.04 + k * 0.01, q.w, vcMat(q.mat ?? E08M.gravel()), { seed: 7 + k, tile: q.tile ?? 2.5,
      profile: gravel ? patchy : base, ...(gravel ? { wander: 0.22, rag: 0.45, step: 0.8 } : {}) });
    m.name = 'e08:way'; root.add(m);
  }
  // ---- the school
  const S = new THREE.Group(); S.name = 'e08:school';
  const R = RANGES;
  // (where two ranges meet: each one's bands a little prouder than its neighbour's, no quoins on the inside corners,
  // and the roofs at slightly different pitches, so no two eaves share a plane)
  S.add(schoolRange({ id: 'range_n', x0: 52, z0: 28, x1: 98, z1: 38, y0: Y, arch: [73, 79], doors: [{ side: 'S', u: -12 }, { side: 'S', u: 12 }, { side: 'N', u: -16 }], dormerSides: [1, -1],
    bandOff: 0.015, noQuoins: [[52, 28], [52, 38], [98, 28], [98, 38]], skip: ['W', 'E'] }));
  S.add(schoolRange({ id: 'range_w', x0: R.west[0][0], z0: R.west[0][1], x1: R.west[2][0], z1: R.west[2][1], y0: Y, doors: [{ side: 'E', u: 0 }, { side: 'W', u: -6 }], skip: [], pitch: 0.45 }));
  S.add(schoolRange({ id: 'range_e', x0: R.east[0][0], z0: R.east[0][1], x1: R.east[2][0], z1: R.east[2][1], y0: Y, doors: [{ side: 'W', u: -8 }, { side: 'E', u: 4 }], bandOff: 0.03, pitch: 0.4 }));
  S.add(schoolRange({ id: 'range_s', x0: R.south[0][0], z0: R.south[0][1], x1: R.south[2][0], z1: R.south[2][1], y0: Y, doors: [{ side: 'N', u: 0 }, { side: 'S', u: 2 }], skip: ['W', 'E'],
    bandOff: 0.045, noQuoins: [[98, 64], [98, 74]], pitch: 0.44 }));
  // the gatehouse (the Gestapo's pass office), the barracks, the gate hut
  S.add(schoolRange({ id: 'gatehouse', x0: GATEHOUSE.x - GATEHOUSE.w / 2, z0: GATEHOUSE.z - GATEHOUSE.d / 2, x1: GATEHOUSE.x + GATEHOUSE.w / 2, z1: GATEHOUSE.z + GATEHOUSE.d / 2, y0: Y,
    floors: 1, floorH: 3.6, doors: [{ side: 'N', u: -2.5 }, { side: 'S', u: 1 }], pitch: 0.5, dormers: false }));
  for (const [id, b] of Object.entries(BARRACKS)) {
    S.add(schoolRange({ id, x0: b.x - b.w / 2, z0: b.z - b.d / 2, x1: b.x + b.w / 2, z1: b.z + b.d / 2, y0: Y, floors: 2, floorH: 3.1, doors: [{ side: 'W', u: 0 }], pitch: 0.38, dormers: false }));
  }
  const hut = new THREE.Group();
  ab(hut, E08M.brick(), 93.9, Y, 14.6, 96.5, Y + 2.4, 17.0);
  const hr = new THREE.Mesh(hipRoofGeo(2.6, 2.4, 1.0, 0.25), E08M.slate()); hr.position.set(95.2, Y + 2.4, 15.8); hut.add(hr);
  ab(hut, E08M.glass(), 93.86, Y + 1.1, 15.2, 93.9, Y + 1.9, 16.4); ab(hut, E08M.door(), 94.6, Y, 16.98, 95.6, Y + 2.0, 17.04);
  S.add(consolidate(hut));
  // ---- the signal tower: the lower storey whole, the upper part fades while a man is at it
  const tw = signalTower({ x: TOWER.x, z: TOWER.z, y0: Y, deckY: DECK_Y, size: TOWER.w, wall: TOWER.wall });
  S.add(tw.lower);
  const upper = tw.upper;
  // (its own materials: they fade alone. Each keeps its own depth write: the brick's lime washes and grime runs are see-
  // through films that never write depth — forced on, their overlapping strips fought each other on the cabin's walls)
  const fadeMats = [];
  upper.traverse((o) => {
    if (!o.isMesh) return;
    const dw = o.material.depthWrite !== false;
    o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 1; o.material.depthWrite = dw;
    o.material.userData.fadeDepthWrite = dw;
    fadeMats.push(o.material);
  });
  S.add(upper);
  // the stair hall: brick walls, its door to the parade, a lamp bracket
  S.add(brickWall([[STAIR_HALL[0][0], STAIR_HALL[0][1] + 0.3], [62.6, STAIR_HALL[0][1] + 0.3]], { y0: Y, h: 3.6, railing: 0, pierEvery: 9, weather: { seed: 71 } }));
  S.add(brickWall([[64.4, STAIR_HALL[0][1] + 0.3], [STAIR_HALL[1][0], STAIR_HALL[1][1] + 0.3]], { y0: Y, h: 3.6, railing: 0, pierEvery: 9, weather: { seed: 73 } }));
  S.add(brickWall([[61.25, TOWER.z + TOWER.d / 2], [61.25, 74]], { y0: Y, h: 3.6, railing: 0, pierEvery: 9, weather: { seed: 75 } }));
  const hd = new THREE.Group(); ab(hd, E08M.door(), 62.7, Y, 62.2, 64.3, Y + 2.4, 62.4); ab(hd, E08M.trim(), 62.4, Y + 2.4, 62.0, 64.6, Y + 2.7, 62.6); S.add(consolidate(hd));
  // the perimeter wall and the gate
  for (const [k, run] of WALL_RUNS.entries()) S.add(brickWall(run, { y0: Y, h: 1.8, railing: 0.6, opening: GATE, weather: { seed: 81 + k, du: 0.6, damp: 0.7 } }));
  const gate = new THREE.Group();
  for (const px of [GATE.x - GATE.w / 2 - 0.45, GATE.x + GATE.w / 2 + 0.45]) {
    ab(gate, E08M.brick(), px - 0.45, Y, GATE.z - 0.45, px + 0.45, Y + 3.1, GATE.z + 0.45);
    ab(gate, E08M.trim(), px - 0.55, Y + 3.1, GATE.z - 0.55, px + 0.55, Y + 3.3, GATE.z + 0.55);
  }
  for (const sg of [-1, 1]) { // the two iron leaves, open inwards
    const hx = GATE.x + sg * GATE.w / 2, rot = Math.PI / 2 + sg * 0.15;
    const c = Math.cos(rot), s = Math.sin(rot), L = GATE.w / 2;
    for (const yy of [Y + 0.15, Y + 1.25, Y + 2.25]) beam(gate, E08M.iron(), [hx, yy, GATE.z], [hx + c * L * -sg * 0 + s * 0, yy, GATE.z + L], 0.06);
    for (let k = 0.15; k < L; k += 0.16) beam(gate, E08M.iron(), [hx + c * 0, Y + 0.1, GATE.z + k], [hx, Y + 2.35, GATE.z + k], 0.025);
  }
  consolidate(gate);
  const leaves = [-1,1].map(sg => {
    const x = GATE.x+sg*GATE.w/2;
    return [[x,GATE.z],[x,GATE.z+GATE.w/2]];
  });
  schoolIron(gate,E08M.iron(),leaves,{ base:Y, gate:true });
  S.add(gate);
  // the flak point (review r3: master's Flakvierling, searchlight and sandbags on a weathered, cast drum)
  const fl = flakPoint({ x: FLAK.x, z: FLAK.z, y0: Y, r: FLAK.r, h: FLAK_Y - Y });
  S.add(fl.group);
  // the terrace's balustrade (its gap is the cliff stair's head) and the flagpole with a signal hoist
  S.add(balustrade([[10.5, 85.5], [78.6, 85.5]], Y, {joinEnd:true}));
  S.add(balustrade([[81.6, 85.5], [136.5, 85.5]], Y));
  const pole = new THREE.Group();
  ab(pole, E08M.trim(), 77.2, Y, 50.2, 78.8, Y + 0.5, 51.8);
  cyl(pole, E08M.white(), 78, Y + 0.5, 51, 0.13, 13, 8, 0.07);
  beam(pole, E08M.white(), [76.6, Y + 10.2, 51], [79.4, Y + 10.2, 51], 0.07);
  cyl(pole, E08M.white(), 78, Y + 13.5, 51, 0.09, 0.08, 8, 0.07); // the truck at the masthead
  S.add(consolidate(pole));
  // the ensign at the masthead: the enemy's flag from the historical flag system (art/flags.js — Options → Insignia),
  // cloth on the mission's wind (review r3: the pole carried only the signal hoist); the hoist stays on the yard
  const wind = resolveWind(w.mission || {}), wdir = THREE.MathUtils.degToRad(wind.dirDeg ?? 25);
  const ensign = makeFlag({ w: 2.0, theater: w.mission?.theater || 'temperate' });
  ensign.position.set(78.07, Y + 13.42, 51); ensign.name = 'e08:ensign';
  S.add(ensign);
  S.add(signalHoist([79.36, Y + 10.12, 51], [0xd8b02a, 0x23366e, 0xb3241e, 0xe8e4da, 0x23366e, 0xd8b02a], -wdir));
  // a sail-training cutter on its cradle, bicycle racks, the notice board, the coal bunker
  const props = new THREE.Group();
  // the cutter's cradle: three sleepers on the ground, a stack of keel blocks on each under her keel and a pair of
  // shores to a side, raked in to her bilges (a V of chocks) — low, rough-sawn, each set a little out of true
  const KEEL_Y = Y + 0.95; // (her keel: on the keel blocks)
  for (const [k, dx] of [-2.4, 0, 2.4].entries()) {
    const x = 70 + dx, sk = (k - 1) * 0.04;
    ab(props, E08M.timber(), x - 0.13, Y, 43.0 + sk, x + 0.13, Y + 0.2, 45.0 + sk); // the sleeper
    ab(props, E08M.timber(), x - 0.2, Y + 0.2, 43.82, x + 0.2, Y + 0.58, 44.18); // the keel blocks, stacked crosswise
    ab(props, E08M.timber(), x - 0.16 + sk, Y + 0.58, 43.86, x + 0.16 + sk, KEEL_Y + 0.02, 44.14);
    // (the hull's half-beam at this station — narrower towards the bow, +x — sets where each shore bears)
    const hb = dx > 0 ? 0.52 : 0.64;
    for (const sg of [-1, 1]) beam(props, E08M.timber(), [x + sk, Y + 0.2, 44 + sg * 0.98], [x, KEEL_Y + 0.22, 44 + sg * hb], 0.11, 0.13);
  }
  for (let k = 0; k < 6; k++) { // bicycles leaning in their rack
    const bxp = 60.4 + k * 0.65;
    for (const dz of [-0.45, 0.45]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 4, 14), E08M.iron()); wh.position.set(bxp, Y + 0.34, 39.6 + dz); wh.rotation.y = Math.PI / 2; props.add(wh); }
    beam(props, E08M.iron(), [bxp, Y + 0.4, 39.15], [bxp, Y + 0.85, 40.05], 0.04);
  }
  ab(props, E08M.timber(), 88.9, Y, 39.4, 91.1, Y + 2.0, 39.8); ab(props, E08M.paper(), 89.1, Y + 0.8, 39.33, 90.9, Y + 1.8, 39.38);
  ab(props, E08M.brick(), 34.5, Y, 43, 37.5, Y + 1.3, 45); ab(props, E08M.coal(), 34.8, Y + 1.3, 43.3, 37.2, Y + 1.45, 44.7);
  S.add(consolidate(props));
  // (the cutter herself on the cradle's chocks, bow to the east: laid up under her canvas)
  const cutter = trainingCutter();
  cutter.position.set(70, Y + 0.95, 44); cutter.rotation.y = Math.PI / 2; cutter.scale.set(1, 1, 0.88); // (within the cradle's block)
  S.add(cutter);
  root.add(S);
  // ---- the ways down
  const ways = new THREE.Group(); ways.name = 'e08:ways';
  const path = stoneFlight(SHORE_PATH, SHORE_HEAD);
  const quay = stoneFlight(QUAY_RUN, QUAY_HEAD);
  const road = harbourRoad(ROAD_RAMP, ROAD_HEAD, w.terrain);
  ways.add(path.mesh, road.mesh, shoreSpur(SHORE_PATH.a, SHORE_PATH.b, SHORE_PATH.width, path.height, (x,z) => w.terrain?.surfaceAt?.(x,z) ?? 0));
  w.renderFlights = new StairField([path.flight, quay.flight]);
  w.shelfRoadAt = (x, z, level) => road.support(x, z, level) || path.support(x, z, level) || quay.support(x, z, level);
  for (const { points, width, h } of RETAINERS) {
    // (weathered, review r3: the damp at the foot follows the ramp's slope down the cutting, the coping's drip, mottle)
    const rampY = (x, z) => Y * Math.min(1, Math.max(0, (ROAD_RAMP.b[1] - z) / (ROAD_RAMP.b[1] - ROAD_RAMP.a[1])));
    ways.add(brickWall(points, { y0: 0, h, railing: 0, pierEvery: 5, t: width, weather: { seed: 91 + Math.round(points[0][0]), foot: rampY, dv: 0.3, damp: 1.2 } }));
  }
  // Masonry below the landing runs into the pier of the stair wall.
  const landing = new THREE.Group();
  const [x,z] = QUAY_HEAD[0], [x1,z1] = QUAY_HEAD[2];
  ab(landing, E08M.brickDark(), x, -.035, z-.02, x1+.01, Y-.18, z1+.27, 1.45);
  ab(landing, E08M.trim(), x-.08, Y-.26, z-.04, x1+.04, Y-.06, z1+.29, 1.45);
  landing.add(balustrade([[78.6,85.5],[x,z+.18],[x,z1+.15],[x1,z1+.15]], Y));
  ways.add(landing, quay.mesh, stairFlight(QUAY_RUN.a, QUAY_RUN.b, QUAY_RUN.width));
  // the bluff's crest east of the ramp (review r2, finding 10): its rock drawn on BLUFF_ART (bays and gullies behind
  // the line), and along its rim a broken line of outcrops — lumps of the same rock half sunk in the top, some leaning
  // out over the face — so the crest reads as a ragged edge, not a smooth band
  {
    const edge = BLUFF_ART.filter(([x, z]) => z > 84 && x >= 142.5 && x <= 200).sort((a, b) => a[0] - b[0]);
    const rimZ = (x) => { let i = 0; while (i + 2 < edge.length && edge[i + 1][0] < x) i++; const [x0, z0] = edge[i], [x1, z1] = edge[i + 1]; return z0 + ((z1 - z0) * (x - x0)) / Math.max(1e-6, x1 - x0); };
    // (low, flat slabs lying along the rim — their long axis with it — in clusters of two or three, half sunk: a lip
    // of the bedrock showing through the turf, not boulders set on it)
    const R = rng(8611), parts = [];
    for (let x = 145.4; x < 195.0; x += 2.2 + 3.2 * R()) {
      const n = 1 + Math.floor(R() * 3);
      for (let q = 0; q < n; q++) {
        const xx = x + q * (0.7 + 0.6 * R()), s = 0.4 + 0.7 * R() * R(), z = rimZ(xx) - 0.2 + 0.45 * R();
        const b = boulderGeometry(s * (1.3 + 0.8 * R()), s * (0.2 + 0.16 * R()), s * (0.6 + 0.35 * R()), Math.floor(R() * 1e9), 2);
        b.rotateY((R() - 0.5) * 0.7); b.rotateZ((R() - 0.5) * 0.25); b.translate(xx, Y - 0.1 - 0.08 * s, z);
        parts.push(b.index ? b.toNonIndexed() : b);
      }
    }
    const geo = mergeGeometries(parts, false);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    const m = new THREE.Mesh(geo, dressingMaterial('rock')); m.castShadow = true; m.receiveShadow = true; m.name = 'e08:crest-rocks';
    ways.add(m);
  }
  root.add(ways);
  // ---- the harbour
  const H = new THREE.Group(); H.name = 'e08:harbour';
  // (the quays and the mole are paved by the mission's `pavements`: granite flags, quay walls, copings, bollards)
  const bc = new THREE.Group(); // the beacon: a short iron tower, its lantern dark tonight
  cyl(bc, E08M.white(), BEACON.x, 0, BEACON.z, 0.7, 3.2, 12, 0.55);
  cyl(bc, E08M.red(), BEACON.x, 3.2, BEACON.z, 0.62, 0.3, 12);
  cyl(bc, E08M.lampOff(), BEACON.x, 3.5, BEACON.z, 0.4, 0.7, 10);
  cyl(bc, E08M.red(), BEACON.x, 4.2, BEACON.z, 0.5, 0.22, 10, 0.15);
  H.add(consolidate(bc));
  // the generator house: three brick walls open to the east, a tarred roof, the set and its panel with the lever
  // (review r2: "a featureless box" — its brick weathered (a damp foot, soot over the exhaust, the drip under the eaves);
  // on its quay face two timber louvres and the exhaust's silencer and stack; its two leaves slid back on their rails
  // along the walls' outer faces; on the back wall the main switch's cable run from the lever box — the interactable's
  // marker — up to a junction box under the eaves, a downpipe at the corner)
  const gh = new THREE.Group();
  const gx0 = GENHOUSE.x - GENHOUSE.w / 2, gx1 = GENHOUSE.x + GENHOUSE.w / 2, gz0 = GENHOUSE.z - GENHOUSE.d / 2, gz1 = GENHOUSE.z + GENHOUSE.d / 2;
  const SX = GENHOUSE.x - 1.5; // the exhaust: through the quay wall, its silencer and stack outside
  H.add(weatheredBrick([
    // (the long walls run over the back wall's ends — full corners —, the back wall and the lintel stop a centimetre
    // inside them: no end face in the plane of a wall's inner face)
    [gx0 - 0.25, 0, gz0 - 0.25, gx1, GENHOUSE.h, gz0 + 0.25], [gx0 - 0.25, 0, gz1 - 0.25, gx1, GENHOUSE.h, gz1 + 0.25],
    // (the back wall 6 mm inside the long walls' outer face and under their top, its ends 5 cm into them: no face of
    // its in a long wall's plane, the strip where they overlap inside the brick)
    [gx0 - 0.244, 0, gz0 + 0.2, gx0 + 0.25, GENHOUSE.h - 0.006, gz1 - 0.2], [gx1 - 0.3, GENHOUSE.h - 0.9, gz0 + 0.24, gx1 + 0.1, GENHOUSE.h - 0.01, gz1 - 0.24],
  ], { ground: 0, eave: GENHOUSE.h, soot: [{ x: SX, y: 3.3, z: gz1 + 0.25, k: 0.55, w: 0.3 }, { x: SX + 0.2, y: 1.9, z: gz1 + 0.25, k: 0.25, w: 0.5 }], seed: 31, tint: [0.97, 0.93, 0.9] }));
  const ghr = new THREE.Mesh(hipRoofGeo(GENHOUSE.w + 0.2, GENHOUSE.d + 0.5, 1.4, 0.35), E08M.tar()); ghr.position.set(GENHOUSE.x, GENHOUSE.h, GENHOUSE.z); gh.add(ghr);
  ab(gh, E08M.concrete(), gx0 + 0.25, 0.01, gz0 + 0.25, gx1, 0.06, gz1 - 0.25);
  ab(gh, E08M.navyDark(), gx0 + 0.25, 0.9, GENHOUSE.z + 0.1, gx0 + 0.45, 2.1, GENHOUSE.z + 1.6); // the switch panel
  beam(gh, E08M.red(), [gx0 + 0.5, 1.5, GENHOUSE.z + 0.6], [gx0 + 0.85, 1.8, GENHOUSE.z + 0.6], 0.06); // the lever
  // the quay face (z = gz1 + 0.25): two louvred vents, high, each a timber frame round six slanted slats over a dark recess
  const QF = gz1 + 0.25;
  for (const lx of [gx0 + 1.1, GENHOUSE.x + 0.15]) {
    const lw = 0.95, ly = 2.35, lh = 0.7;
    // (everything set on the wall sunk 4-5 mm into it: no back face in the wall's plane)
    ab(gh, E08M.blind(), lx - lw / 2, ly, QF - 0.004, lx + lw / 2, ly + lh, QF + 0.012); // the dark opening behind the slats
    ab(gh, E08M.timber(), lx - lw / 2 - 0.07, ly - 0.07, QF - 0.005, lx + lw / 2 + 0.07, ly, QF + 0.09); // frame: sill
    ab(gh, E08M.timber(), lx - lw / 2 - 0.07, ly + lh, QF - 0.005, lx + lw / 2 + 0.07, ly + lh + 0.07, QF + 0.09); // head
    for (const sg of [-1, 1]) ab(gh, E08M.timber(), lx + sg * (lw / 2 + 0.035) - 0.035, ly - 0.001, QF - 0.005, lx + sg * (lw / 2 + 0.035) + 0.035, ly + lh + 0.001, QF + 0.091);
    for (let k = 0; k < 6; k++) { const sl = bx(gh, E08M.timber(), lx, ly + 0.05 + k * 0.11, QF + 0.05, lw - 0.01, 0.022, 0.12, 0, 0.8); sl.rotation.x = 0.62; }
  }
  // the exhaust: a stub out of the wall into a silencer drum on two brackets, the stack up past the eaves to a rain cap
  {
    const sz = QF + 0.42;
    beam(gh, E08M.iron(), [SX, 2.62, QF - 0.02], [SX, 2.62, sz - 0.2], 0.12, 0.12);
    cyl(gh, E08M.iron(), SX, 2.05, sz, 0.23, 1.1, 14, 0.23);
    cyl(gh, E08M.iron(), SX, 1.98, sz, 0.25, 0.07, 14); cyl(gh, E08M.iron(), SX, 3.15, sz, 0.25, 0.07, 14);
    for (const yy of [2.2, 2.95]) ab(gh, E08M.iron(), SX - 0.03, yy, QF - 0.01, SX + 0.03, yy + 0.05, sz);
    cyl(gh, E08M.iron(), SX, 3.22, sz, 0.075, 3.3, 10);
    for (const yy of [3.6]) ab(gh, E08M.iron(), SX - 0.02, yy, QF - 0.01, SX + 0.02, yy + 0.04, sz); // a stay to the wall
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 12), E08M.iron()); cap.position.set(SX, 6.75, sz); gh.add(cap);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; beam(gh, E08M.iron(), [SX + Math.cos(a) * 0.07, 6.5, sz + Math.sin(a) * 0.07], [SX + Math.cos(a) * 0.15, 6.68, sz + Math.sin(a) * 0.15], 0.015); }
    // (soot round the stack's mouth on the cap)
    const soot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 10), E08M.coal()); soot.position.set(SX, 6.5, sz); gh.add(soot);
  }
  // the doors: two ledged and braced leaves slid back along the walls' outer faces on top rails (the opening is open)
  for (const [zw, sg] of [[gz1 + 0.25, 1], [gz0 - 0.25, -1]]) {
    const zf = zw + sg * 0.03, zo = zw + sg * 0.09, xa = gx1 - 2.75, xb = gx1 - 0.02, ht = 3.0;
    ab(gh, E08M.doorFaded(), xa, 0.05, Math.min(zf, zo), xb, ht, Math.max(zf, zo), 1.2);
    const zi = zo - sg * 0.004; // (the ledges, braces, hangers and handle sunk 4 mm into the leaf)
    for (const yy of [0.35, 1.5, 2.6]) ab(gh, E08M.doorFaded(), xa + 0.06, yy, Math.min(zi, zo + sg * 0.03), xb - 0.06, yy + 0.16, Math.max(zi, zo + sg * 0.03), 1.2); // ledges
    for (const [y0, y1] of [[0.51, 1.5], [1.66, 2.6]]) beam(gh, E08M.doorFaded(), [xa + 0.25, y0, zo + sg * 0.012], [xb - 0.25, y1, zo + sg * 0.012], 0.03, 0.12); // braces
    // the top rail: run on over the wall to the west far enough for the leaf to slide clear, and stopping a centimetre
    // inside the corner (review r3: it ran 35 cm past the corner into the air), a stop bolted on at each end
    const ra = xa - 2.45, rb = gx1 - 0.01, rz0 = Math.min(zw - sg * 0.005, zw + sg * 0.12), rz1 = Math.max(zw - sg * 0.005, zw + sg * 0.12);
    ab(gh, E08M.iron(), ra, ht + 0.13, rz0, rb, ht + 0.21, rz1); // (1 cm over the east louvre's head, which it now runs above)
    for (const sx of [ra + 0.03, rb - 0.06]) ab(gh, E08M.iron(), sx, ht + 0.07, Math.min(zw - sg * 0.004, zw + sg * 0.135), sx + 0.03, ht + 0.235, Math.max(zw - sg * 0.004, zw + sg * 0.135));
    // (the hangers' straps run up behind the rail's face and stop under its top: no shared face with it)
    for (const hx of [xa + 0.3, xb - 0.3]) { ab(gh, E08M.iron(), hx - 0.04, ht - 0.12, Math.min(zi, zo + sg * 0.026), hx + 0.04, ht + 0.19, Math.max(zi, zo + sg * 0.026)); cyl(gh, E08M.iron(), hx, ht + 0.2, zw + sg * 0.1, 0.06, 0.05, 8); }
    ab(gh, E08M.iron(), xa + 1.2, 1.25, Math.min(zi, zo + sg * 0.05), xa + 1.32, 1.6, Math.max(zi, zo + sg * 0.05)); // the handle
  }
  // the back wall (x = gx0 - 0.25): the main switch's armoured cable from the lever box up to a junction box under the
  // eaves and in; the downpipe at the quay corner
  {
    const BW = gx0 - 0.25;
    ab(gh, E08M.planks(), BW - 0.04, 0.9, GEN_LEVER.z - 0.45, BW + 0.005, 2.0, GEN_LEVER.z + 0.45, 0.8); // a backing board
    cyl(gh, E08M.iron(), BW - 0.07, 1.35, GEN_LEVER.z + 0.3, 0.03, 2.3, 6); // the conduit
    ab(gh, E08M.navyDark(), BW - 0.18, 3.55, GEN_LEVER.z + 0.12, BW + 0.005, 3.85, GEN_LEVER.z + 0.48); // the junction box
    beam(gh, E08M.iron(), [BW - 0.07, 3.85, GEN_LEVER.z + 0.3], [BW - 0.01, 3.95, GEN_LEVER.z + 0.3], 0.05);
    cyl(gh, E08M.iron(), BW - 0.07, 0.15, gz1 + 0.1, 0.055, 3.9, 8); // the downpipe
    beam(gh, E08M.iron(), [BW - 0.07, 0.15, gz1 + 0.1], [BW - 0.3, 0.05, gz1 + 0.12], 0.1); // its shoe
  }
  H.add(consolidate(gh));
  H.add(generatorSet(GENHOUSE.x - 0.5, GENHOUSE.z - 1.4, 0.06, GENHOUSE.h - 0.35));
  for (const s of SHEDS) H.add(timberShed({ x: s.x, z: s.z, w: 7, d: 5, h: 3.6 }));
  H.add(timberShed({ x: IT_HUT.x, z: IT_HUT.z, w: IT_HUT.w, d: IT_HUT.d, h: IT_HUT.h }));
  H.add(timberShed({ x: 5.5, z: 107, w: 7, d: 6, h: 3.4, rot: -Math.PI / 2 }));
  for (const [k, [x, z, ww, dd]] of [[136, 95.5, 5, 3.5], [146, 94.5, 4, 3], [183, 95.5, 5, 4]].entries()) H.add(coalHeap(x, z, ww, dd, 1.3, 400 + k));
  // the setts' top: the pavement hugs the terrain (art/pavement road-mesh: the highest ground under a 0.3 m cross, LIFT
  // 3.5 cm over it) — a spill at a fixed height sank under them where the staithe swells and floated where it dips (r3)
  const hAt = w.terrain?.heightAt, tY = (x, z) => { const v = hAt ? hAt.call(w.terrain, x, z) : 0; return Number.isFinite(v) ? v : 0; };
  const settsY = (x, z) => Math.max(tY(x, z), tY(x + 0.3, z), tY(x - 0.3, z), tY(x, z + 0.3), tY(x, z - 0.3)) + PAVE_LIFT;
  // coal spilt over the staithe's setts (review r2, finding 3; the setts themselves tinted coal-dark: the mission's
  // pavement `tint`): aprons round the heaps, along the trolleys' track and along the coping where the lighter is worked
  for (const [k, [x, z, r, sx, sz]] of [[137.2, 97.6, 2.3, 1.35, 0.62], [146.6, 96.7, 1.8, 1.3, 0.6], [183.2, 98.1, 2.2, 1.3, 0.6],
    [148.5, 98.6, 3.6, 2.0, 0.16], [159.5, 98.6, 3.8, 2.0, 0.16], [170.5, 98.6, 3.4, 2.0, 0.16], [164.5, 99.4, 3.2, 2.4, 0.11], [176.5, 99.4, 2.6, 2.4, 0.11],
    [151.6, 95.9, 3.3, 1.5, 0.8], [140.5, 94.6, 2.6, 1.6, 0.7]].entries()) { // (the last two: the trodden dust under the flood and by the gate)
    // (each apron's rim 4–12 mm above any it overlaps — where two overlap their rims cross, never lie in one plane)
    const dy = 0.001 * [0, 4, 8, 12, 0, 4, 8, 12, 8, 12][k];
    H.add(coalSpill(x, z, r, 501 + k, { ground: (px, pz) => settsY(px, pz) + dy, stretch: [sx, sz], lumps: k >= 8 ? 6 : sz < 0.2 ? 8 : 16, crown: k >= 8 ? 0.014 : sz < 0.2 ? 0.025 : 0.05 }));
  }
  // the dust trodden and blown over the whole staithe between the heaps: broad thin films, blotchy, the setts' joints
  // and crowns showing through (review r3: between the aprons the setts still read as a clean, even grid)
  // (each kept on the staithe: its outer rim, 1.35 × the lobed radius, short of the coping at z 100 and the sand at z 92)
  for (const [k, [x, z, r, sx, sz, f]] of [[141.6, 96.8, 4.2, 1.5, 0.38, 0.5], [153.8, 96.2, 4.8, 1.6, 0.4, 0.42], [165.6, 95.8, 4.4, 1.7, 0.42, 0.46],
    [177.4, 96.4, 4.2, 1.5, 0.42, 0.44], [187.4, 96.8, 2.4, 0.6, 0.6, 0.5], [134.5, 96.2, 2.4, 1.0, 0.8, 0.4], [159.8, 94, 3.6, 1.8, 0.3, 0.3]].entries()) {
    const dy = 0.001 * [2, 6, 10, 14, 2, 6, 14][k];
    H.add(coalSpill(x, z, r, 541 + k, { ground: (px, pz) => settsY(px, pz) + dy, stretch: [sx, sz], lumps: 0, crown: 0, film: f }));
  }
  // the spill each man of the gang shovels from (art/shovel-work.js: his blade goes in 0.7 m ahead of him), low and
  // ragged: the trolleys take it away as fast as the lighter's men tip it out
  const workers = [...(w.enemies || []).filter((e) => e.spawn?.work === 'shovel').map((e) => e.spawn),
    ...(w.commandos || []).filter((c) => c.work === 'shovel').map((c) => ({ x: c.x, z: c.z, heading: c.heading }))];
  for (const [k, sp] of workers.entries()) {
    const h = sp.heading ?? 0, x = sp.x + Math.cos(h) * 0.78, z = sp.z + Math.sin(h) * 0.78;
    H.add(coalHeap(x, z, 1.1 + 0.25 * ((k * 0.37) % 1), 0.85, 0.3, 430 + k));
  }
  const tro = new THREE.Group(); // coal trolleys on a light track
  for (const dx of [-1.1, 1.1]) {
    ab(tro, E08M.iron(), 156 + dx - 0.75, 0.35, 98.1, 156 + dx + 0.75, 1.05, 99.1); ab(tro, E08M.coal(), 156 + dx - 0.68, 1.05, 98.2, 156 + dx + 0.68, 1.2, 99.0);
    for (const ex of [-0.5, 0.5]) for (const ez of [98.05, 99.15]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 10), E08M.iron()); wh.rotation.x = Math.PI / 2; wh.position.set(156 + dx + ex, 0.22, ez); tro.add(wh); }
  }
  for (const zz of [98.05, 99.15]) ab(tro, E08M.iron(), 140, 0.02, zz - 0.03, 175, 0.07, zz + 0.03);
  H.add(consolidate(tro));
  const lighter = coalLighter({ len: LIGHTER.w, w: LIGHTER.d, deckY: 1.0 }); lighter.position.set(LIGHTER.x, 0, LIGHTER.z); H.add(lighter);
  const sboat = schnellboot({ len: SBOAT.w, beam: SBOAT.d, deckY: SBOAT.deckY }); sboat.position.set(SBOAT.x, 0, SBOAT.z); sboat.rotation.y = -SBOAT.rot; H.add(sboat);
  // (she casts off: the water's bed capture leaves her out — no shore line drawn round her berth, none left behind)
  sboat.userData.waterIgnore = true;
  const misc = new THREE.Group(); // the fuel point, Ansbach's trunk, a gangway, the crates by the sheds
  const supplies = new DepotLoads();
  for (const [dx, dz, yaw] of [[0, 0, .52], [.7, .2, 2.82], [-.6, .3, -.73]]) {
    supplies.drum(112 + dx, 93.2 + dz, 0x942e1f, yaw, { height: .90 });
  }
  supplies.attach(H, 'e08:fuel-point');
  ab(misc, E08M.iron(), 111.2, 0, 92.6, 111.6, 1.5, 93.0);
  ab(misc, paintedMat(0x5b3a24), 85.9, 0, 98.25, 87.1, 0.75, 98.95); ab(misc, E08M.iron(), 85.85, 0.72, 98.2, 87.15, 0.78, 99.0);
  beam(misc, E08M.planks(), [90, 0.2, 99.6], [90, SBOAT.deckY + 0.1, SBOAT.z - SBOAT.d / 2 + 0.2], 1.0, 0.08);
  H.add(consolidate(misc));
  root.add(H);
  // ---- the flying boat's model, built now and kept hidden at her stop by the mole (`warmShow`: the load's warm-up
  // frame draws it, so its programs are linked then); her spawn only moves it onto the vehicle. (Built at the spawn,
  // her painted hull's program was the one linked in play: a 100 ms frame as she came into view.)
  const fbModel = flyingBoat();
  fbModel.position.set(FLYING_BOAT.stop.x, 0, FLYING_BOAT.stop.z);
  fbModel.rotation.y = Math.PI / 2 - Math.PI; // (heading west, as at her stop: rotation.y = π/2 − heading)
  fbModel.visible = false;
  fbModel.userData.warmShow = true;
  root.add(fbModel);
  // ---- the quay's bowser (the pushable tank): its trailer model, built now beside its spot and hidden (warmShow: linked
  // in the load's warm-up frame), moved onto the pushable's object at the first tick (it rolls and turns with it; the
  // pushable's placeholder box is hidden, and a tank shot to pieces hides its object, the model with it)
  const bwSpec = (w.mission?.interactables || []).find((q) => q.id === 'bowser') || { x: 108, z: 96.6 };
  const bwModel = trailerBowser();
  bwModel.position.set(bwSpec.x, 0, bwSpec.z);
  bwModel.visible = false;
  bwModel.userData.warmShow = true;
  root.add(bwModel);
  // the moon's fill: the sky and the pale setts and slates opposite the moon throw a little of it back onto the walls in
  // its shadow — the faces the camera looks at (no shadows of its own; it greys away with the dawn below)
  const ML = resolveLighting(w.mission?.theater || 'temperate', w.mission?.lighting);
  const faz = THREE.MathUtils.degToRad((ML.sunAzimuth ?? 135) + 180), fel = THREE.MathUtils.degToRad(12);
  const fill = new THREE.DirectionalLight(0xbfc0c8, FILL_I);
  fill.name = 'e08:moon-fill'; fill.castShadow = false;
  fill.target.position.set(100, 0, 75);
  fill.position.set(100 + Math.sin(faz) * Math.cos(fel) * 200, Math.sin(fel) * 200, 75 - Math.cos(faz) * Math.cos(fel) * 200);
  root.add(fill, fill.target);
  // the first light over the far shore (the dawn, below: art/e08-dawn.js): a shadowless light from the low east-north-
  // east, dark at 03:10 — built with the scene so the lit materials' programs count it from the start (a light added
  // mid-mission would rebuild every one of them)
  const glow = new THREE.DirectionalLight(0xffffff, 0);
  glow.name = 'e08:first-light'; glow.castShadow = false;
  glow.target.position.set(100, 0, 75);
  glow.position.copy(lightDir(E08_DAWN.glow.az, E08_DAWN.glow.el).multiplyScalar(200).add(glow.target.position));
  root.add(glow, glow.target);
  w.scene.add(root);

  // ---- runtime (visual only)
  const dawn = dawnLight(w, fill, glow);
  let fade = 1, castT = null;
  const art = {
    root, upper, sboat, lens: fl.lens,
    /** The first-light key the dawn runs to (art/e08-dawn.js E08_DAWN, a copy: the media probes tune it in place). */
    dawn: dawn?.key ?? null,
    /** o3: the school's circuit goes dark. */
    lightsOut() {
      const sl = w.scene.getObjectByName('street-lights')?.userData?.streetLights;
      sl?.setCircuit?.('school', false);
      setLit(false); // the school's windows go dark with it
      art.dark = true;
    },
    /** The S-boat casts off (alarm-fail / first light): she slides off the quay in the end grace. */
    castOff() { if (castT == null) castT = 0; },
    /** The flying boat (spawned once the lights are out and the flak is silent): her model over the placeholder. */
    dressBoat() {
      const v = w.byId?.('sunderland');
      if (!v?.object3d || v.object3d.userData.e08Boat) return v?.object3d?.userData?.e08Boat ?? null;
      for (const c of v.object3d.children) c.visible = false;
      const fb = fbModel;
      fb.removeFromParent();
      fb.position.set(0, 0, 0); fb.rotation.set(0, 0, 0);
      fb.visible = true; delete fb.userData.warmShow;
      v.object3d.add(fb);
      v.object3d.userData.e08Boat = fb;
      return fb;
    },
    /** The bowser's trailer model over the pushable's placeholder (once its object exists). */
    dressBowser() {
      const o = w.byId?.('bowser')?.object3d;
      if (!o || o.userData.e08Bowser) return;
      if (o.userData.inner) o.userData.inner.visible = false;
      bwModel.removeFromParent();
      bwModel.position.set(0, 0, 0); bwModel.rotation.set(0, 0, 0);
      bwModel.visible = true; delete bwModel.userData.warmShow;
      o.add(bwModel);
      o.userData.e08Bowser = bwModel;
    },
    /** Per tick (20 Hz): the tower's fade, the cast-off, the dawn, the flying boat's props. */
    tick(dt) {
      art.dressBowser();
      const fb = art.dressBoat();
      if (fb) for (const [k, p] of fb.userData.props.entries()) p.rotation.z += dt * (14 + k * 0.7);
      // a man in the duty room, in its doors or in the stair hall: the tower above him fades to a ghost
      const near = (w.commandos || []).some((c) => c.alive !== false && c.state !== 'jailed' && c.x > TOWER.x - TOWER.w / 2 - 2.2 && c.x < STAIR_HALL[1][0] + 0.5
        && c.z > TOWER.z - TOWER.d / 2 - 1 && c.z < TOWER.z + TOWER.d / 2 + 1.5 && (c.y ?? 0) > Y - 1);
      const want = near ? 0.12 : 1;
      if (Math.abs(fade - want) > 1e-3) {
        fade += (want - fade) * Math.min(1, dt * 6);
        if (Math.abs(fade - want) < 0.01) fade = want;
        for (const m of fadeMats) { m.opacity = fade; m.depthWrite = m.userData.fadeDepthWrite && fade > 0.98; }
      }
      if (castT != null) {
        castT += dt;
        sboat.position.z = SBOAT.z + Math.min(6, castT * castT * 0.25);
        sboat.position.x = SBOAT.x - Math.max(0, castT - 1.5) ** 2 * 0.6;
      }
      // the dawn: the first-light clock brings the grey light up over the night (cosmetic, diegetic)
      const T = w.missionTimer;
      if (T && T.t > 0 && dawn) {
        const f = dawn.tick(T);
        // the harbour's gulls sit out the dark hours on the water and the mole's posts (ambient `roost`); they take
        // wing as it greys
        if (f >= 0.6) { const L = ambientLifeOf(w); if (L?.birds?.roost) L.birds.roost = false; }
      }
    },
  };
  w._e08Art = art;
  w.onBelTick?.((dt) => art.tick(dt));
  return art;
}

/**
 * The dawn (art/e08-dawn.js): reads the night rig off the scene as the mission set it — the engine's key light (the
 * moon) and its direction, the sky fill, the moon's fill, the image light, the exposure, the fog, the grade, the
 * Noor's sky — and each tick sets the rig at the first-light clock's progress: the first light (`glow`) up in the low
 * east-north-east, every light brighter and greyer, the grade from 'night' towards 'temperate'. At the clock's start the
 * rig is the night's exactly (the mission opens as it always did). The grade is re-baked in steps of 1/48 of the dawn,
 * a few slices a tick (engine/grade.js bakeLUTData), into the renderer's blend texture (renderer.setLUTData).
 * @returns {{key: object, tick: (timer: {t: number, remaining: number}) => number}|null}
 */
function dawnLight(w, fill, glow) {
  const R = w.game?.renderer || null;
  const sun = R?.sun || w.scene.getObjectByName('sun');
  let hemi = R?.hemi || null;
  if (!hemi) w.scene.traverse((o) => { if (!hemi && o.isHemisphereLight) hemi = o; });
  if (!sun || !hemi) return null;
  const sunDir = R?.sunDir || sun.position.clone().sub(sun.target.position);
  const night = {
    sunI: sun.intensity, sunC: sun.color.clone(), sunDir: sunDir.clone().normalize(),
    hemiI: hemi.intensity, hemiC: hemi.color.clone(), hemiG: hemi.groundColor.clone(),
    fillI: fill.intensity, fillC: fill.color.clone(),
    env: w.scene.environmentIntensity ?? 1, exposure: R?.renderer?.toneMappingExposure ?? 1,
    fog: w.scene.fog?.color?.clone?.() || null, far: w.scene.fog?.far ?? null,
    grade: gradeFor((typeof R?.theater?.lut === 'string' && R.theater.lut) || 'night'), // (the mission's grade id, not the live lut's)
  };
  const key = dawnKey(E08_DAWN), rig = {};
  const LUT_N = 32, LUT_STEPS = 48, LUT_SLICES = 8; // (8 blue slices a tick: a step's lattice in 4 ticks, ~0.6 ms each)
  let lutStep = 0, bake = null, lutBuf = null, waterEnvTex, waterSky0 = null, waterEnv0 = null;
  return {
    key,
    tick(timer) {
      const f = dawnFactor(timer, key.shape);
      const r = dawnRig(night, f, key, rig);
      sun.intensity = r.sunI; sun.color.copy(r.sunC);
      if (R?.sunDir) R.sunDir.copy(r.sunDir); // (the engine places the sun and its shadow on sunDir every frame)
      hemi.intensity = r.hemiI; hemi.color.copy(r.hemiC); hemi.groundColor.copy(r.hemiG);
      fill.intensity = r.fillI; fill.color.copy(r.fillC);
      glow.intensity = r.glowI; glow.color.copy(r.glowC);
      glow.position.copy(r.glowDir).multiplyScalar(200).add(glow.target.position);
      if (w.scene.environmentIntensity !== r.env) { // (the bound materials are walked only when it moves)
        if (R?.setEnvironmentIntensity) R.setEnvironmentIntensity(r.env); else w.scene.environmentIntensity = r.env;
      }
      if (key.exposure != null) R?.setExposure?.(r.exposure); // (null: the mission's exposure stays as set)
      const fog = w.scene.fog;
      if (fog && r.fog) {
        fog.color.copy(r.fog);
        if (r.far != null) fog.far = r.far;
        if (w.scene.background?.isColor) w.scene.background.copy(r.fog).multiplyScalar(0.07); // (renderer.setFog's off-map surround)
      }
      // the grade: night → temperate in steps, each baked a few slices a tick, then uploaded at once
      const step = Math.round(r.f * LUT_STEPS);
      if (R?.setLUTData && (bake || step !== lutStep)) {
        if (!bake) bake = { step, g: lerpGrade(night.grade, GRADES[key.grade] || GRADES.temperate, (step / LUT_STEPS) * (key.gradeMix ?? 1)), b: 0, buf: lutBuf ||= new Uint8Array(LUT_N ** 3 * 4) };
        bakeLUTData(bake.g, LUT_N, bake.buf, bake.b, bake.b + LUT_SLICES);
        bake.b += LUT_SLICES;
        if (bake.b >= LUT_N) { R.setLUTData(bake.buf, LUT_N, 'e08-dawn'); lutStep = bake.step; bake = null; }
      }
      // the Noor: its sky reflection and sky light pale with the sky (art/water: the system's envIntensity option and
      // its measured sky irradiance, taken as they were set from the night sky)
      const ws = w.water?.system;
      if (ws?.opts && ws.shared?.skyIrr?.value) {
        const env = ws.shared.envTex?.value;
        if (waterEnv0 == null) waterEnv0 = ws.opts.envIntensity ?? 1;
        if (env !== waterEnvTex || !waterSky0) {
          // (the water measures its sky light when its sky changes, scaled by the envIntensity then in force — the
          // dawn's once it has begun: taken back to the mission's own)
          const e = ws.opts.envIntensity ?? 1;
          waterEnvTex = env;
          waterSky0 = ws.shared.skyIrr.value.clone().multiplyScalar(e > 0 ? waterEnv0 / e : 1);
        }
        ws.opts.envIntensity = waterEnv0 * r.waterEnv;
        ws.shared.skyIrr.value.copy(waterSky0).multiplyScalar(r.waterSky);
      }
      return r.f;
    },
  };
}

/**
 * A signal hoist (review r3: "six flat, rigid code-flag rectangles"): code flags bent on one under another down a
 * halyard from the yard's arm at `top` ([x, y, z]), each painted on one small canvas (a strip of designs: bands,
 * halves, a chequer, crosses) and cut in cells, flying downwind (`yaw`: the hoist's turn about the halyard) on the
 * flags' shared clock — a travelling ripple that grows towards the fly, a droop when the wind falls light (shader waves,
 * FLAG_UNIFORMS: no cloth simulation). One mesh with the halyard line.
 */
function signalHoist(top, cols, yaw) {
  const n = cols.length, FW = 0.72, FH = 0.5, GAP = 0.1, NU = 8, NV = 4;
  const pos = [], uv = [], aH = [], idx = [];
  for (let k = 0; k < n; k++) {
    const y0 = -0.12 - k * (FH + GAP), base = pos.length / 3;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV;
      // (a little set of its own: the fly sags and twists off the halyard, never a flat card)
      pos.push(u * FW, y0 - FH + v * FH - 0.05 * u * u, 0.03 * Math.sin(u * 2.4 + k) * u);
      uv.push((k + u) / n, v); aH.push(u, k * 1.37);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = base + j * (NU + 1) + i; idx.push(a, a + 1, a + NU + 2, a, a + NU + 2, a + NU + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aHoist', new THREE.Float32BufferAttribute(aH, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  let map = null;
  if (typeof document !== 'undefined') { // the designs, side by side (64 × 48 each)
    const cv = document.createElement('canvas'); cv.width = 64 * n; cv.height = 48;
    const x = cv.getContext('2d'), hex = (c) => `#${c.toString(16).padStart(6, '0')}`, R = rng(4471);
    cols.forEach((c, k) => {
      const ox = k * 64, alt = cols[(k + 2) % n] === c ? 0xe8e4da : cols[(k + 2) % n];
      x.fillStyle = hex(c); x.fillRect(ox, 0, 64, 48);
      x.fillStyle = hex(alt);
      if (k % 3 === 0) x.fillRect(ox, 16, 64, 16); // a band across
      else if (k % 3 === 1) x.fillRect(ox + 32, 0, 32, 48); // halves
      else for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) if ((a + b) % 2) x.fillRect(ox + a * 16, b * 16, 16, 16); // a chequer
      x.fillStyle = 'rgba(40,36,30,0.18)'; for (let q = 0; q < 40; q++) x.fillRect(ox + R() * 64, R() * 48, 2, 1); // grime
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(ox, 0, 3, 48); // the tabling at the hoist
    });
    map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  }
  const mat = new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x8a6a3a, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, name: 'e08:signal_flags' });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FLAG_UNIFORMS);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aHoist; uniform float uFlagTime; uniform float uFlagWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float u = aHoist.x; float a = (0.05 + 0.16 * uFlagWind) * u; float ph = u * 6.0 - uFlagTime * (2.6 + 3.5 * uFlagWind) + aHoist.y;
  transformed.z += sin(ph) * a + sin(ph * 2.1 + 1.3) * a * 0.3; transformed.x -= abs(sin(ph)) * a * 0.25;
  transformed.y -= (1.0 - uFlagWind) * u * u * 0.22; }`);
  };
  mat.customProgramCacheKey = () => 'e08_signal_hoist_v1';
  const g = new THREE.Group(); g.name = 'e08:signal-hoist';
  const flags = new THREE.Mesh(geo, mat); flags.castShadow = true; flags.receiveShadow = true;
  flags.position.set(0.02, 0, 0); g.add(flags);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, n * (FH + GAP) + 0.3, 4), E08M.iron());
  line.position.y = -(n * (FH + GAP) + 0.3) / 2; g.add(line);
  g.position.set(top[0], top[1], top[2]); g.rotation.y = yaw;
  return g;
}

const PMAT = new Map();
function paintedMat(c) {
  if (!PMAT.has(c)) PMAT.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 }));
  return PMAT.get(c);
}

/** For the tests: the builders exist and the layout constants they read are the mission's. */
export const E08_ART_PARTS = Object.freeze(['school', 'tower', 'ways', 'harbour']);
export { dressingMaterial };
