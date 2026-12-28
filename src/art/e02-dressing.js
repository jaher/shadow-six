/**
 * LIGHTS OUT e02 "Curfew" (Quartiere Scirocco, Naples, 29 September 1943, blackout): the quarter's set dressing as
 * mission data (props that stand on the map: what blocks is drawn and what is drawn blocks) and the variant names the
 * mission's own art draws (missions/scripts/e02.js → art/e02-art.js), kept off the building library here so a Naples
 * tufa house never turns into a Norman farmhouse fitted onto its footprint.
 * @module art/e02-dressing
 */
import { LIFT } from './pavement/road-mesh.js';
import { VARIANT_HINTS } from './building-props.js';

const deg = (d) => (d * Math.PI) / 180;
const Y_B = 4, Y_C = 8, Y_ROOF = 16; // == e02_curfew.js Y

/** Every variant the mission's art module draws itself (the catalogue placeholder is hidden, no library pick). */
export const E02_VARIANTS = {
  house: ['tufa_townhouse', 'palazzo_wing', 'palazzo_screen', 'palazzo_rear_gate', 'church_baroque_med'],
  flat_roof_house: ['tufa_low_terrace', 'tufa_stair_landing'],
  watchtower: ['campanile_tufa', 'roof_platform'],
  ruins: ['aqueduct_stairhead'],
  wall: ['sea_wall_tufa', 'tufa_yard_wall'],
  crates: ['tram_burning', 'barricade_junk', 'motor_pool_tent', 'kennel_plank', 'handcart_naples', 'fish_stall', 'rifles_leaning', 'van_loop_rack'],
  well: ['fountain_statue'],
  generator: ['genset_wehrmacht'],
};
for (const [type, list] of Object.entries(E02_VARIANTS)) {
  VARIANT_HINTS[type] ||= {};
  for (const v of list) VARIANT_HINTS[type][v] = null;
}

const piece = (id, variant, label, x, z, rot, w, d, h, extra = {}) => ({ id, type: 'crates', variant, label, x, z, rot, w, d, h, block: 0, fixed: true, ...extra });

/**
 * Props that stand on the map. Positions keep clear of every beat, post and the shipped solution's walks; B.LOW pieces
 * are cover for a man lying behind them.
 */
export const E02_PROPS = [
  // --- level B: the generator in the courtyard's NW corner (its lever: scripts/e02.js), the fountain in the piazza
  { id: 'genset', type: 'generator', variant: 'genset_wehrmacht', label: 'Generator', x: 17.6, z: 53.2, rot: 0, w: 1.6, d: 1.1, h: 1.3, block: 1, level: 'B', baseY: Y_B },
  { id: 'fountain', type: 'well', variant: 'fountain_statue', label: 'Fountain', x: 50, z: 77, rot: 0, r: 2, h: 1.0, block: 1, level: 'B', baseY: Y_B },
  // --- level C: the motor pool (two lorries and a staff car parked, the crews' tent, the kennel)
  piece('mp_lorry1', 'opel_canvas', 'Lorry', 90, 4.6, deg(180), 6.6, 2.4, 2.9, { block: 2, vehicleArt: 'opel_blitz_cargo', level: 'C', baseY: Y_C }),
  piece('mp_lorry2', 'opel_canvas', 'Lorry', 90, 9.8, deg(180), 6.6, 2.4, 2.9, { block: 2, vehicleArt: 'opel_blitz_cargo', level: 'C', baseY: Y_C }),
  piece('mp_tent', 'motor_pool_tent', 'Tent', 82.6, 6, 0, 4, 5, 2.6, { block: 2, level: 'C', baseY: Y_C }),
  piece('mp_kennel', 'kennel_plank', 'Kennel', 98, 13.6, 0, 1.4, 1.4, 1.1, { block: 1, level: 'C', baseY: Y_C }),
  // --- level A: the insurgents' rifles against the tram, a handcart and a fish stall on Via Marina
  piece('barr_rifles', 'rifles_leaning', 'Rifles', 12.9, 127.5, 0, 0.5, 2.2, 1.2, { level: 'A' }),
  piece('cart_marina', 'handcart_naples', 'Handcart', 68.5, 119.4, deg(5), 2.4, 1.2, 1.0, { block: 1, level: 'A' }),
  piece('stall_marina', 'fish_stall', 'Stall', 40.5, 119.6, 0, 2.6, 1.3, 1.6, { block: 1, level: 'A' }),
];

/** Street furniture (world/roads.js): unlit lamps (blackout), the gate's two floodlights, a Morris column. */
export const E02_FURNITURE = [
  // Via Marina: unlit cast-iron lamps along the port wall, their glass painted blue
  ...[[32, 136.4], [56, 136.4], [74, 136.4]].map(([x, z], k) => ({ id: `lamp_m${k}`, type: 'lamp_post', variant: 'paris_single', x, z, rot: deg(270), lit: false, hooded: true, block: 0 })),
  // the piazza and Via Alta: dark lamps
  ...[[36.6, 88.8], [63.4, 66.2], [63.4, 88.8]].map(([x, z], k) => ({ id: `lamp_p${k}`, type: 'lamp_post', variant: 'paris_single', x, z, y: Y_B, rot: 0, lit: false, hooded: true, block: 0 })),
  ...[[33, 16.4], [60, 16.4]].map(([x, z], k) => ({ id: `lamp_a${k}`, type: 'lamp_post', variant: 'paris_single', x, z, y: Y_C, rot: deg(90), lit: false, hooded: true, block: 0 })),
  // the palazzo gate's floodlights (lit; the generator's lever puts them out)
  { id: 'flood_gn', type: 'floodlight', x: 36.9, z: 54.2, y: Y_B, rot: deg(150), lit: true, block: 0 },
  { id: 'flood_gs', type: 'floodlight', x: 36.9, z: 61.8, y: Y_B, rot: deg(210), lit: true, block: 0 },
  { id: 'morris_marina', type: 'morris_column', x: 30.5, z: 119.6, rot: 0 },
];

/** Searchlight on the palazzo's roof platform (c4's post; visual). */
export const E02_SEARCHLIGHT = { x: 31, z: 46.4, y: Y_ROOF };

// ---------------------------------------------------------------- builders (art/e02-art.js draws them in place of the placeholders)
/** The burning tram across Via Marina: a Naples motor coach, ochre below the windows and green above, charred by the
 *  fire, its windows gone, a trolley pole askew; laid along z (its footprint w × d, h). G: castle-kit Geo. */
export function buildTram(G, s) {
  const x = s.x, z = s.z, L = s.d, W = s.w, y = 0.62, len2 = L / 2;
  // bogies and wheels
  for (const k of [-1, 1]) {
    G.box('np_iron', x, 0.36, z + k * (len2 - 2.2), W * 0.7, 0.42, 2.6, 0, 0.7);
    for (const j of [-0.65, 0.65]) for (const sx of [-1, 1]) G.cyl('np_iron', x + sx * 0.62, 0.42, z + k * (len2 - 2.2) + j, 0.42, 0.42, 0.12, 10, 0.6);
  }
  // floor, lower panels (ochre, scorched), the window band (no glass left), upper panels and the roof (green)
  G.box('np_iron', x, y - 0.06, z, W, 0.12, L, Math.PI / 2, 0.6);
  for (const sx of [-1, 1]) {
    G.box('np_tramO', x + sx * (W / 2 - 0.03), y + 0.55, z, 0.06, 1.1, L, 0, 0.8);
    for (let k = 0; k < 7; k++) G.box('np_char', x + sx * (W / 2 - 0.02), y + 0.6 + (k % 3) * 0.2, z - len2 + 1 + k * 1.6, 0.07, 0.5 + (k % 2) * 0.3, 1.1 + (k % 3) * 0.3, 0, 0.9);
    for (let k = 0; k <= 8; k++) G.box('np_tramG', x + sx * (W / 2 - 0.03), y + 1.65, z - len2 + 0.4 + (k * (L - 0.8)) / 8, 0.08, 1.0, 0.16, 0, 0.75); // window posts
    G.box('np_tramG', x + sx * (W / 2 - 0.03), y + 2.4, z, 0.06, 0.5, L, 0, 0.7);
  }
  for (const k of [-1, 1]) {
    // (the ends between the sides: their corners were in the sides' outer planes)
    G.box('np_tramO', x, y + 0.55, z + k * len2, W - 0.12, 1.1, 0.06, 0, 0.75);
    G.box('np_char', x, y + 1.65, z + k * len2, W * 0.8, 1.0, 0.05, 0, 0.6);
    G.box('np_tramG', x, y + 2.4, z + k * len2, W - 0.12, 0.5, 0.06, 0, 0.7);
  }
  G.box('np_char', x, y + 2.72, z, W + 0.1, 0.14, L + 0.1, 0, 0.7); // roof, burned through in places
  G.box('np_tramG', x, y + 2.84, z - len2 * 0.4, W * 0.6, 0.1, L * 0.35, 0, 0.6);
  // the trolley pole fallen across the roof, the lamp in its dash
  slab3s(G, 'np_iron', [x, y + 2.95, z + 2], [x + 1.6, y + 3.3, z - 3.5], 0.06, 0.06);
  // the inside: charred seats and the dark of it
  G.box('np_char', x, y + 0.35, z, W - 0.3, 0.7, L - 0.4, 0, 0.5);
}

/** A slab3 without importing naples-kit at module scope (the dressing data stay node-light). */
function slab3s(G, mat, a, b, w, t) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-3;
  const n = Math.max(1, Math.ceil(L / 0.6));
  for (let i = 0; i < n; i++) {
    const f0 = i / n, f1 = (i + 1) / n;
    // (every other piece 1 cm thicker: consecutive pieces overlap at their ends, their sides in one plane)
    G.box(mat, a[0] + dx * (f0 + f1) / 2, a[1] + dy * (f0 + f1) / 2, a[2] + dz * (f0 + f1) / 2, Math.hypot(dx, dz) / n + 0.02, Math.max(t, Math.abs(dy) / n) + (i % 2) * 0.01, w + (i % 2) * 0.01, Math.atan2(dz, dx), 0.75);
  }
}

/** The two tram barricades. A prone wardrobe supports the top row.
 * Random centres and independent heights used to hang crates above
 * Via Marina or sink them into the stones. */
export function buildBarricade(G, s) {
  const {at, box, crate} = joinery(G,s), wide = s.w > 3;
  const x = wide ? -.13 : 0, z = wide ? .43 : .263;
  box('np_door', x,LIFT+.235,z,1.85,.47,.71,.68);
  for (const sign of [-1,1]) {
    box('np_door',x+sign*.46,LIFT+.485,z,.915,.03,.69,.83);
    box('np_iron',x+sign*.07,LIFT+.508,z-.245,.035,.016,.045,.8);
  }

  function sack(u,h,v,w,d,depth,fabric='np_sack') {
    const loop = (sy,width) => Array.from({length:24}, (_,i)=>{
      const a=i*Math.PI/12;
      const round = p => Math.sign(p)*Math.sqrt(Math.abs(p));
      return at(u+w*.5*width*round(Math.cos(a)),h+sy*depth,v+d*.5*width*round(Math.sin(a)));
    });
    const rim = cloth(G, fabric, [loop(0,.72), loop(.18,.94), loop(.63,1), loop(.96,.84)], .8,.014);
    for (let i=0; i<24; i++) G.tri(fabric,at(u,h+depth,v),rim[(i+1)%24],rim[i],.87);
  }

  if (!wide) {
    crate(-.52,LIFT,-.397,.84,.745,.54);
    crate( .52,LIFT,-.397,.84,.80,.54);
    sack(.24,LIFT+.5,z,.76,.41,.345);
    return;
  }
  crate(.50,LIFT,-.49,.83,.735,.83);
  crate(1.48,LIFT,-.49,.83,.641,.83);
  for(const offset of [-.45,.45]) sack(x+offset,LIFT+.5,z,.79,.43,.345);
  sack(-1.57,LIFT,.24,.82,.35,.32);
  sack(-1.62,LIFT,.69,.85,.35,.28);
  sack(-.47,LIFT,-.45,.80,.55,.31);
  sack(1.54,LIFT,.43,1.14,.78,.32,'np_cloth');
  for(const u of [-1.78,-1.23]) box('np_basalt',u,LIFT+.125,-.494,.49,.25,.68,.8);
}

/** The piazza's fountain: a piperno basin on two steps, dark water, a pedestal with a stucco figure pouring a jar. */
export function buildFountain(G, s, y) {
  const r = s.r ?? 2;
  G.cyl('np_piperno', s.x, y, s.z, r + 0.15, r + 0.15, 0.18, 24, 0.9);
  G.cyl('np_piperno', s.x, y + 0.18, s.z, r, r - 0.05, 0.62, 24, 0.95, { caps: false });
  G.cyl('np_marble', s.x, y + 0.8, s.z, r + 0.05, r + 0.05, 0.12, 24, 0.95, { caps: false });
  G.cyl('np_glass', s.x, y + 0.55, s.z, r - 0.15, r - 0.15, 0.02, 24, 0.5); // the water
  G.cyl('np_piperno', s.x, y + 0.55, s.z, 0.55, 0.42, 1.4, 10, 0.9);
  G.cyl('np_marble', s.x, y + 1.95, s.z, 0.6, 0.6, 0.18, 10, 0.95);
  // the figure: a woman pouring from a jar (stacked forms, stucco white, weathered)
  G.cyl('np_marble', s.x, y + 2.13, s.z, 0.26, 0.2, 0.75, 8, 0.95);
  G.cyl('np_marble', s.x, y + 2.88, s.z, 0.2, 0.16, 0.55, 8, 0.95);
  G.cyl('np_marble', s.x, y + 3.43, s.z, 0.11, 0.11, 0.2, 8, 0.95);
  G.cyl('np_marble', s.x + 0.02, y + 3.55, s.z, 0.13, 0.04, 0.24, 8, 0.95);
  G.box('np_marble', s.x + 0.2, y + 3.05, s.z, 0.12, 0.42, 0.12, 0.6, 0.9);
  G.cyl('np_marble', s.x + 0.32, y + 3.15, s.z + 0.1, 0.15, 0.1, 0.3, 8, 0.9); // the jar
}

/** A Wehrmacht field generator on its two-wheeled trailer, the lever box on its frame (field grey). */
export function buildGenerator(G, s, y) {
  const c = Math.cos(s.rot ?? 0), sn = Math.sin(s.rot ?? 0);
  G.box('np_paint', s.x, y + 0.75, s.z, s.w * 0.85, 0.85, s.d * 0.8, s.rot ?? 0, 0.85);
  G.box('np_iron', s.x - c * s.w * 0.36, y + 0.78, s.z - sn * s.w * 0.36, 0.06, 0.6, s.d * 0.6, s.rot ?? 0, 0.6); // radiator grille
  G.box('np_paint', s.x, y + 1.25, s.z, s.w * 0.9, 0.12, s.d * 0.85, s.rot ?? 0, 0.8);
  for (const k of [-1, 1]) G.cyl('np_iron', s.x - sn * k * s.d * 0.48, y + 0.32, s.z + c * k * s.d * 0.48, 0.32, 0.32, 0.14, 10, 0.6);
  G.cyl('np_iron', s.x + c * s.w * 0.3, y + 1.31, s.z + sn * s.w * 0.3, 0.05, 0.05, 0.5, 6, 0.6); // exhaust
}

/** A ridge tent of field canvas on poles (the motor pool's crew tent). */
export function buildTent(G, s, y) {
  const w = s.w, d = s.d, h = s.h, x = s.x, z = s.z;
  const e = [[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]];
  const r0 = [x, y + h, z - d / 2], r1 = [x, y + h, z + d / 2];
  // both windings: the canvas is seen from outside and, through the open flap, from inside
  for (const [p, tone] of [[[e[0], r0, r1, e[3]], 0.62], [[e[2], r1, r0, e[1]], 0.58]]) { G.quad('np_cloth', ...p, tone); G.quad('np_cloth', p[3], p[2], p[1], p[0], tone * 0.8); }
  for (const [p, tone] of [[[e[1], r0, e[0]], 0.55], [[e[3], r1, e[2]], 0.55]]) { G.tri('np_cloth', ...p, tone); G.tri('np_cloth', p[2], p[1], p[0], tone * 0.8); }
  for (const zz of [z - d / 2, z + d / 2]) G.box('np_timber', x, y + h / 2, zz, 0.06, h, 0.06, 0, 0.7);
}

/** A plank kennel with a pitched roof and a chain staple. */
export function buildKennel(G, s, y) {
  G.box('np_timber', s.x, y + 0.35, s.z, s.w * 0.9, 0.7, s.d * 0.9, 0, 0.8);
  G.box('np_glass', s.x - s.w * 0.45, y + 0.3, s.z, 0.03, 0.45, 0.4, 0, 0.3);
  const r0 = [s.x - s.w / 2, y + 0.7, s.z], r1 = [s.x + s.w / 2, y + 0.7, s.z];
  for (const sz of [-1, 1]) {
    const p = [[s.x - s.w / 2, y + 0.65, s.z + sz * s.d / 2], [s.x - s.w / 2, y + 1.05, s.z], [s.x + s.w / 2, y + 1.05, s.z], [s.x + s.w / 2, y + 0.65, s.z + sz * s.d / 2]];
    G.quad('np_timber', ...p, 0.7); G.quad('np_timber', p[3], p[2], p[1], p[0], 0.6);
  }
  void r0; void r1;
}

// Unwrap in metres, with one seam on the back. Box projection swapped
// axes within a single fold on bent canvas and around sack corners.
function cloth(G, mat, rows, shade, gain) {
  const mid = rows[1], u = [0];
  function length(a, b) { return Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]); }
  for (let i=0; i<mid.length; i++) u.push(u[i] + length(mid[i], mid[(i+1)%mid.length]));
  let v=0;
  for (let k=1; k<rows.length; k++) {
    const a=rows[k-1], b=rows[k], w=v+length(a[0], b[0]);
    for (let i=0; i<a.length; i++) {
      const j=(i+1)%a.length;
      G.quadUV(mat, a[i], b[i], b[j], a[j],
        [[u[i],v],[u[i],w],[u[i+1],w],[u[i+1],v]], shade+gain*k);
    }
    v=w;
  }
  return rows.at(-1);
}

// The lower quarter is on the raised basoli. Build in each prop's frame
// and use the Naples timber, iron and canvas batches already in the scene.
function joinery(G, s) {
  const angle = s.rot || 0, c = Math.cos(angle), n = Math.sin(angle);
  const at = (u, y, v) => [s.x + c*u - n*v, y, s.z + n*u + c*v];
  const box = (mat, x, y, z, w, h, d, tone) => G.box(mat, ...at(x, y, z), w, h, d, angle, tone);
  function strut(a, h, b, y, z, width, depth, tone) {
    const k = width / (2 * Math.hypot(b-a, y-h)), dx = (y-h)*k, dy = (a-b)*k;
    const end = t => [at(a+t*dx, h+t*dy, z-depth/2), at(a+t*dx, h+t*dy, z+depth/2),
      at(b+t*dx, y+t*dy, z+depth/2), at(b+t*dx, y+t*dy, z-depth/2)];
    G.hexa('np_timber', [...end(1), ...end(-1)], tone, {bottom:true});
  }
  function crate(x, y, z, w, h, d) {
    const step = (h-.045)/3;
    for (let i=0; i<3; i++) box('np_timber', x, y+(i+.5)*step, z, w-.02, step, d-.02, .66+.074*i);
    for (const k of [-1,1]) {
      const u = x + k*w*.33;
      box('np_timber', u, y+h-.0225, z, .058, .045, d-.02, .94);
      for (const q of [-1,1]) box('np_iron', u, y+(h-.045)/2, z+q*(d-.01)/2, .039, h-.045, .01, .68);
    }
  }
  return {at, box, strut, crate};
}

/** A two-wheeled cart on Via Marina, with both shafts resting on the stones. */
export function buildHandcart(G, s) {
  const {at, box, strut, crate} = joinery(G, s);
  const x = -.3, r = (1-LIFT)/2, y = r+LIFT;
  for (let i=0; i<6; i++) box('np_timber', x,.71,(i-2.5)*.15, 1.62,.06,.15, .70+.04*i);
  G.quad('np_timber', at(x-.81,.68,-.45), at(x+.81,.68,-.45), at(x+.81,.68,.45), at(x-.81,.68,.45), .56);
  box('np_iron',x,y,0, .054,.054,1.19,.67);
  // A turned iron tyre around a wood felloe. The ring UV runs around
  // the circumference so the grain does not swap axes on the diagonals.
  function ring(z, section, n) {
    const turn = Math.PI*2, step = turn/n;
    const P = ([radius, v], a) => at(x+radius*Math.cos(a), y+radius*Math.sin(a), z+v);
    for (let i=0; i<n; i++) for (let j=1; j<section.length; j++) {
      const a=i*step, b=a+step, p=section[j-1], q=section[j];
      const k=Math.hypot(p[0]-q[0], p[1]-q[1]), u=turn * section[2][0] / n;
      G.quadUV(q[2] ? 'np_iron' : 'np_timber', P(p,a), P(p,b), P(q,b), P(q,a),
        [[u*i,0],[u*(i+1),0],[u*(i+1),k],[u*i,k]], q[2] ? .76 : .82);
    }
  }
  for (const k of [-1,1]) {
    const z = k*.534;
    ring(z, [[r-.061,-.035],[r-.008,-.035],[r,-.029,1],[r,.029,1],[r-.008,.035,1],[r-.061,.035],[r-.061,-.035]], 40);
    ring(z, [[.026,-.059],[.074,-.059,1],[.081,-.052,1],[.081,.052],[.074,.059,1],[.026,.059,1]], 24);
    for (let j=0; j<12; j++) {
      const c=Math.cos(j*Math.PI/6), n=Math.sin(j*Math.PI/6);
      strut(x+.078*c, y+.078*n, x+(r-.059)*c, y+(r-.059)*n, z, .036,.042,.86);
    }
    box('np_timber', x,(.68+y+.027)/2,k*.33,.176,.68-y-.027,.12,.57);
    box('np_timber', x,.824,k*.426,1.62,.168,.048,.88);
    for (const l of [-1,1]) box('np_iron',x+l*.664,.81,k*.463,.04,.244,.026,.65);
    // The shoulders meet the bed. Fit the flat end shoes to the ground.
    const shoe = .066;
    const mortise = (u,h) => [at(u-.054,h,k*.33-.031), at(u-.054,h,k*.33+.031),
      at(u+.054,h,k*.33+.031), at(u+.054,h,k*.33-.031)];
    G.hexa('np_timber', [...mortise(1.13,shoe), ...mortise(.285,.68)], .81, {top:false});
    box('np_iron',1.13,(shoe+LIFT)/2,k*.33,.116,shoe-LIFT,.073,.78);
  }
  crate(x,.74,0,.67,.36,.55);
}

/** A closed fish stall. A short oilcloth skirt falls over the tabletop. */
export function buildStall(G, s) {
  const {at, box, crate} = joinery(G, s);
  const w=s.w/2-.07, d=s.d/2-.07;
  // The square corners of full-width planks would poke through the hem.
  const end = z => w-.29 + Math.sqrt(.298**2 - Math.max(0,Math.abs(z)-d+.29)**2);
  for (let i=0; i<8; i++) {
    const a=(i-4)*d/4, b=a+d/4;
    const plank = y => [at(-end(a),y,a), at(-end(b),y,b), at(end(b),y,b), at(end(a),y,a)];
    G.hexa('np_timber',[...plank(.82),...plank(.88)],.67+.04*(i%3),{bottom:true});
  }
  for (const k of [-1,1]) {
    const x=k*.4*s.w;
    box('np_timber',x,.77,0,.112,.1,d*1.88,.61);
    for (const q of [-1,1]) box('np_timber',x,(.72+LIFT)/2,q*(d-.116),.084,.72-LIFT,.084,.74);
    box('np_timber',x,.228,0,.068,.072,2*d-.316,.66);
  }
  crate(.60,LIFT,.10,.56,.4,.45);
  box('np_timber',0,1.029,0,w*1.5,.298,d*1.06,.67); // covered tray resting on the table
  const profile = [[.052,.836],[.036,.927],[.015,1.05],[-.023,1.13],[-.11,1.185],[-.25,1.195]];
  const loops = profile.map(([off,y],i)=>{
    const pts = [];
    function corner(k) { return [(k===0||k===3?1:-1)*(w-.29), (k<2?1:-1)*(d-.29)]; }
    for (let k=0; k<4; k++) {
      const [x,z] = corner(k), [xx,zz] = corner((k+1)%4), knots=k%2 ? 4 : 10;
      for (let j=0; j<7+knots; j++) {
        const t=Math.max(0,j-7)/knots, a=(k+Math.min(1,j/7))*Math.PI/2;
        const fold = Math.sin(5*a+Math.PI*i/10 + t*Math.PI*(k%2 ? 4 : 8));
        const radius=.29+off+.012*fold;
        pts.push(at(x+(xx-x)*t+radius*Math.cos(a),y+(.005+.017*(1-i/5)*Math.sin(t*Math.PI))*fold,
          z+(zz-z)*t+radius*Math.sin(a)));
      }
    }
    return pts;
  });
  const rim = cloth(G,'np_clothB',loops,.59,.047);
  for(let i=0;i<rim.length;i++) G.tri('np_clothB',at(0,1.178,0),rim[(i+1)%rim.length],rim[i],.87);
}

/** Rifles leaning against the tram (the insurgents'): a few thin stocks and barrels. */
export function buildRifles(G, s) {
  for (let k = 0; k < 4; k++) {
    const zz = s.z - s.d / 2 + 0.3 + k * (s.d - 0.6) / 3;
    slab3s(G, 'np_timber', [s.x, 0.02, zz], [s.x + 0.32, 1.05, zz + 0.05], 0.05, 0.05);
  }
}
