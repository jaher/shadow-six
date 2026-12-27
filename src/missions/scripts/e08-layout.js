/**
 * LIGHTS OUT mission 8 "Lights Out" (docs/expansion/e08.md): the map's shared geometry, pure data (no three.js), read by
 * the mission def (src/missions/expansion/e08_lights_out.js), its runtime glue (scripts/e08.js), its art
 * (art/e08-dressing.js), the solution (tools/solutions/e08.solution.mjs) and the tests.
 *
 * Marinesignalschule Rüdeholm on the Rüdeholmer Noor, Schleswig (a fictional school and inlet on a real coast). The map
 * is 200 × 160 m, x east, z south. North half: the bluff (y 8, `cliff` + walkway strips) with the red-brick school
 * quadrangle, its signal tower (the duty room on its ground floor, a signal deck at y 14), the cadet barracks, the flak
 * point on the south-west nose and the gate on the north road. South: the harbour at the bluff's foot (y 0: the naval
 * quay with the S-boat, the generator house, the boat sheds, the coal quay with the Italian gang, the mole) and the Noor.
 * The west shore (the team's start) climbs to the bluff by the shore path, cut into the cliff; the cliff stair comes down
 * from the terrace along the cliff face; the road ramp comes down a cutting in the east.
 * @module missions/scripts/e08-layout
 */

/** Bluff top (the school level). */
export const Y = 8;
/** The signal tower's deck (tw1, tw2): 16 m over the bluff, above the ranges' ridges. */
export const DECK_Y = 24;
/** The flak bastion's gun floor: a concrete drum 2.5 m over the bluff on its south-west nose. */
export const FLAK_Y = 10.5;
/** The mole's walk (stone pier) and the naval quay's coping. */
export const MOLE_Y = 0.6;

const r2 = (v) => +v.toFixed(2);

/** A w × d rectangle centred on (x, z), turned `rot` rad, as a polygon [[x, z], …]. */
export function rect(x, z, w, d, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [r2(x + u * c - v * s), r2(z + u * s + v * c)]);
}
/** An axis-aligned box x0–x1, z0–z1 as a polygon. */
export const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

// ------------------------------------------------------------------------------------------ the bluff and its ways down

/** The shore path: a cutting up the bluff's south face from the reeds (x 8) to the bluff top, 3 m wide. */
export const SHORE_PATH = { a: [8, 74.4, Y], b: [8, 94.4, 0], width: 3, steps: 20 };
/** The road ramp: a cutting from the bluff top by the barracks down to the coal quay, 5 m wide. */
export const ROAD_RAMP = { a: [140, 66.4, Y], b: [140, 86.6, 0], width: 5, steps: 20 };
/** Paving spans the space between each cut and its first descending tread. */
function landing({ a: [x, z], width }, start) {
  return box(x - width/2, start, x + width/2, z);
}
export const ROAD_HEAD = landing(ROAD_RAMP, 64.8);
export const SHORE_HEAD = landing(SHORE_PATH, 73.4);
export const RETAINERS = [-1, 1].map(side => {
  const width = .5, x = ROAD_RAMP.a[0] + side * (ROAD_RAMP.width + width) / 2;
  return { points: [[x, 66], [x, 86.4]], width, h: Y + .8 };
});
/** The cliff stair: from the terrace's balustrade gap east down the cliff face to the naval quay, 2.4 m wide. */
export const CLIFF_STAIR = { a: [79.4, 87.3, Y], b: [97.6, 87.3, 0], width: 2.4, steps: 20 };

// The turn from the balustrade is level right across the opening.
// The patrol and its route through the checkpoint retain their anchors.
export const QUAY_HEAD = box(79.4, 86, 81.5, 88.5);
export const QUAY_RUN = { ...CLIFF_STAIR, a: [81.5, 87.3, Y] };

/** The bluff (T2): the whole north half, its south edge the cliff at z 86, two cuttings (the shore path, the ramp). */
export const BLUFF = [
  [0, 0], [200, 0], [200, 86],
  [142.5, 86], [142.5, 66], [137.5, 66], [137.5, 86], // the road ramp's cutting
  [9.5, 86], [9.5, 74], [6.5, 74], [6.5, 86], // the shore path's cutting
  [0, 86],
];

/**
 * The bluff as its rock is drawn (the engine's cliff draws this outline, `artPoints`; gameplay keeps BLUFF): east of the
 * road ramp, where no terrace or stair stands on the crest, the face wanders back from the line in bays and gullies —
 * spurs at the line, bays up to a metre behind it, four gullies cut deeper — so neither the crest nor the face is a
 * straight wall (review r2). Never in front of the line: the coal quay's back keeps its width. Deterministic.
 */
export const BLUFF_ART = (() => {
  const x0 = 143.4, x1 = 196.2, gullies = [[151.3, 0.45], [163.8, 0.38], [177.6, 0.5], [188.2, 0.32]];
  const fr = (k) => { const v = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
  const recess = (x) => {
    const env = Math.min(1, (x - x0) / 2.5, (x1 - x) / 2.5);
    let r = 0.44 + 0.27 * Math.sin(0.53 * x + 1.1) + 0.17 * Math.sin(1.31 * x + 2.7) + 0.08 * Math.sin(2.9 * x + 0.3);
    for (const [g, d] of gullies) r += d * Math.max(0, 1 - Math.abs(x - g) / 1.5);
    return Math.max(0, Math.min(1.35, r * Math.max(0, env)));
  };
  const edge = [];
  for (let x = x1, k = 0; x > x0 + 0.6; k++) { x -= 1.15 + 0.85 * fr(k); if (x > x0 + 0.6) edge.push([r2(x), r2(86 - recess(x))]); }
  const at = BLUFF.findIndex(([x, z]) => x === 200 && z === 86);
  return [...BLUFF.slice(0, at + 1), [x1, 86], ...edge, [x0, 86], ...BLUFF.slice(at + 1)];
})();

// ------------------------------------------------------------------------------------------ the school (on the bluff)

/** The school's four ranges round the parade (three storeys of red brick under slate) and the signal tower. */
export const RANGES = {
  north: box(52, 28, 98, 38), // instruction rooms; the arched gateway from the north road (x 73–79)
  west: box(42, 28, 52, 58), // the commandant's wing
  east: box(98, 28, 108, 74), // the instructors' range
  south: box(66, 64, 98, 74), // the signals wing (the telephone exchange)
};
/** The commandant's court west of the tower (its main door's forecourt): open to the bluff on the west, a garden wall on
 * the south (z1) hiding the terrace from the door. */
export const COURT = { x0: 42.5, x1: 51, z0: 58.5, z1: 72.6 };
/** The north range's gateway passage (an archway through the range: the north road enters the parade). */
export const GATEWAY = box(73, 28, 79, 38);
/** The signal tower: a 10 m brick square, the duty room on its ground floor, the signal deck on top (y 14). */
export const TOWER = { x: 56, z: 66, w: 10, d: 10, h: 22, wall: 0.6 };
/** The duty room's two doors: the main door W (the Gestapo outside), the stair-hall door E (the back way in). */
export const DUTY_DOOR_W = { x: 51, z: 66 };
export const DUTY_DOOR_E = { x: 61, z: 66 };
/** The stair hall: the walled yard between the tower and the signals wing, open onto the terrace, a door to the parade. */
export const STAIR_HALL = box(61, 62, 66, 74);
/** The parade (T3 pavements). */
export const PARADE = box(52, 38, 98, 64);
/** The terrace (lamps, a balustrade over the harbour, the cliff stair's head). */
export const TERRACE = box(42, 74, 112, 86);
/** The cadet barracks (garrisons; doors W onto the barracks lane). */
export const BARRACKS = { bar1: { x: 135, z: 40, w: 28, d: 8, door: [120.4, 40] }, bar2: { x: 135, z: 56, w: 28, d: 8, door: [120.4, 56] } };
/** The gatehouse (the Gestapo detachment's pass office) inside the main gate. */
export const GATEHOUSE = { x: 104, z: 22, w: 10, d: 6, h: 5 };
/** The perimeter wall's runs (2.4 m brick with an iron railing): N with the gate gap, W, E. The south is the cliff. */
export const WALL_RUNS = [
  [[4, 86], [4, 12], [87, 12]],
  [[93, 12], [196, 12], [196, 86]],
];
/** The main gate on the north road. */
export const GATE = { x: 90, z: 12, w: 6 };
/** The flak bastion on the bluff's south-west nose: a concrete drum, the quad 20 mm and the searchlight on it. */
export const FLAK = { x: 22, z: 80, r: 4.2 };

// ------------------------------------------------------------------------------------------ the harbour (y 0)

/** The Noor (T1): everything south of the quay line, the west shore cut back to a sand strip. */
export const NOOR = [[15, 103.5], [40, 100], [130, 100], [200, 100], [200, 160], [0, 160], [0, 143], [8, 140], [11, 132], [12.5, 121], [11.5, 110]];
/** The naval quay (granite coping, the S-boat's berth) and the coal quay. */
export const QUAY = box(40, 92, 130, 100);
export const COAL_QUAY = box(130, 92, 190, 100);
/** The mole: a solid stone arm from the quay south into the Noor (land, not a deck: no boat passes it), the unlit beacon
 * at its end. */
export const MOLE = { x0: 118, x1: 122, z0: 100, z1: 148 };
export const BEACON = { x: 120, z: 146.5 };
/** The S-boat (moored bow west at the naval quay) and its engine-room hatch (the Sapper's loud answer). */
export const SBOAT = { x: 90, z: 105.2, rot: Math.PI, w: 34, d: 5.2, deckY: 1.3 };
export const SBOAT_HATCH = { x: 97, z: 103.4 };
/** The S-boat's gangway on the quay (where Ansbach boards her at first light). */
export const SBOAT_GANGWAY = [88.6, 99.3];
/** Ansbach's walk to his boat at the first-light warning: out of his main door, round the court, along the terrace to
 * the cliff stair's head and down it (the path finder takes the flights). */
export const ANSBACH_WALK = [[47.5, 66], [40.5, 70], [40.5, 79], [CLIFF_STAIR.a[0] - 2, CLIFF_STAIR.a[1] - 3], [CLIFF_STAIR.b[0] + 1, CLIFF_STAIR.b[1]]];
/** The generator house at the bluff's foot (open E onto the quay) and its main switch (o3): a lever box on the house's
 * back (west) wall, out of sight of the quay — the generator's own panel is inside, where its minder stands. */
export const GENHOUSE = { x: 40, z: 93, w: 8, d: 6, h: 4 };
export const GEN_LEVER = { x: 35.4, z: 91.6 };
/** The boat sheds. */
export const SHEDS = [{ id: 'shed_w', x: 51.6, z: 91.5 }, { id: 'shed_e', x: 60.4, z: 91.5 }];
/** The internees' hut at the bluff's foot, east of the ramp. */
export const IT_HUT = { x: 172, z: 89, w: 12, d: 5, h: 3.5 };
/** The coal lighter alongside the coal quay. */
export const LIGHTER = { x: 170, z: 105, rot: 0, w: 20, d: 5.5 };
/** The coal gang's lamp. */
export const COAL_LAMP = { x: 160, z: 93.5 };

// ------------------------------------------------------------------------------------------ the flying boat

/** Where the flying boat comes from, where it stops (alongside the mole's end: its door 1.5 m off the mole's tip) and
 * where it goes (the take-off run west along the Noor). */
export const FLYING_BOAT = {
  // (she comes in from far out over the Baltic: about 90 s from the lights going out to her stop at the mole, design §11)
  spawn: { x: 835, z: 150.4, heading: Math.PI },
  land: { x: 175, z: 150.4 }, // touch-down: on the water, slowing
  stop: { x: 131, z: 150.4 }, // the hull's centre: its starboard side 0.4 m off the mole's tip (boarding reach 1.8 m)
  exit: { x: 30, z: 150.4, r: 10 },
  leave: { x: -40, z: 150.4 },
};

// ------------------------------------------------------------------------------------------ the team's start

export const START = { x: 8, z: 120 };
