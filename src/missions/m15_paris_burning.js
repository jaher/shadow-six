/**
 * BEL Standalone Bonus Mission (m15) — "Paris Burning" (buildable layout: docs/missions/m15.md).
 * Paris, France · 22 August 1944 (between M14 Normandy, 25 May 1944 and M16 Compiègne, 26 August 1944).
 *
 * EXACT CONFORMAL REAL-PARIS STREET PLAN (440 × 240 m, 1 map m = 12.2 real Paris m, rot = +12° CCW, ZERO GRASS):
 *   Projected directly from true WGS-84 coordinates of Central Paris — zero landmark compression:
 *   - Arc de Triomphe / Place de l'Étoile (50, 36): ~1.72 km NW across the Seine from Eiffel Tower, 9 radial wedge îlots.
 *   - Trocadéro / Palais de Chaillot (32, 150) → Pont d'Iéna (59, 163) → Eiffel Tower (76, 174) at the NW end of the
 *     76 m paved Champ de Mars stretching SE to École Militaire (141, 214).
 *   - Hôtel des Invalides & Golden Dome (188, 182): ~1.4–1.5 km East of Eiffel Tower (6 full 7th Arr. blocks between!),
 *     aligned due south of Pont Alexandre III (177, 101) & Esplanade des Invalides.
 *   - Axe Historique: Grande-Armée → Étoile (50, 36) → Champs-Élysées → Place de la Concorde & Luxor Obelisk (219, 76)
 *     → Rue de Rivoli & Gross-Paris Kommandantur / Hôtel Meurice (261, 72) → Palais du Louvre (325, 100).
 *   - Real Seine River Arch: enters East around Île de la Cité — Notre-Dame de Paris (411, 153, 4.1 km East of Eiffel Tower!)
 *     & La Conciergerie (380, 132) — sweeps past Pont Neuf (354, 127), Pont Royal (281, 115), Pont Concorde (214, 98),
 *     Pont Alexandre III (177, 101), Pont de l'Alma (108, 114), and SW past Pont d'Iéna (59, 163) & the Eiffel Tower (76, 174).
 * @module missions/m15_paris_burning
 */
import { joinStructures } from './schema.js';
import { m15Script } from './scripts/m15.js';

const deg = (d) => (d * Math.PI) / 180;
const P = (x, z, wait = 0, look = null) => ({ x, z, wait, look });

function circlePoly(cx, cz, r, n = 28) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([+(cx + Math.cos(a) * r).toFixed(2), +(cz + Math.sin(a) * r).toFixed(2)]);
  }
  return pts;
}

// ---------------------------------------------------------------- terrain: EXACT REAL CURVING SEINE ARCH & ÎLE DE LA CITÉ (ZERO GRASS!)
const TERRAIN = [
  // Main Seine: sweeps SW past Pont d'Iéna (59,163) & Eiffel Tower (76,174) -> northern apex at Alma/Alexandre III/Concorde -> Pont Royal -> Pont Neuf!
  { type: 'poly', terrain: 'water', points: [
    [0, 224], [14, 210], [34, 184], [54, 155], [78, 120], [105, 106], [142, 96], [177, 93],
    [214, 90], [252, 99], [282, 107], [312, 113], [354, 119],
    [354, 134], [310, 127], [280, 122], [250, 114], [213, 105], [178, 108], [145, 112],
    [112, 121], [91, 134], [66, 169], [46, 204], [25, 240], [0, 240],
  ] },
  // Grand Bras (North Seine channel north of Île de la Cité: Conciergerie & Notre-Dame!)
  { type: 'poly', terrain: 'water', points: [
    [352, 118], [384, 110], [418, 119], [440, 127],
    [440, 137], [416, 129], [384, 120], [354, 127],
  ] },
  // Petit Bras (South Seine channel south of Île de la Cité: widened 3 m south around Notre-Dame so cathedral sits 100% on dry stone!)
  { type: 'poly', terrain: 'water', points: [
    [352, 131], [376, 145], [404, 157], [440, 169],
    [440, 180], [402, 168], [372, 154], [350, 136],
  ] },
  // Boat-shaped Île de la Cité paved stone island (between Grand Bras & Petit Bras — parallel to Notre-Dame WNW->ESE axis!)
  { type: 'poly', terrain: 'road', points: [
    [358, 128], [384, 121], [416, 130], [440, 138], [440, 168], [404, 156], [376, 144], [360, 133],
  ] },
  // Stone shallow water-steps for Marine Seine infiltration (on water side of granite quays!)
  { type: 'rect', terrain: 'shallow', x: 222,   z: 106.5, w: 7.0, d: 2.8 }, // Left Bank Quai d'Orsay steps (Marine entry)
  { type: 'rect', terrain: 'shallow', x: 219.0, z: 90.5,  w: 4.0, d: 3.0 }, // Right Bank Concorde boat dock steps (west of pboat bow)
  { type: 'rect', terrain: 'shallow', x: 356,   z: 128.0, w: 3.5, d: 5.0 }, // Square du Vert-Galant prow steps
];

// ---------------------------------------------------------------- REAL PARIS BOULEVARD NETWORK (440 × 240 m — Cleanly Trimmed Intersections, Zero Crossing Overlaps!)
const KERB_MAIN = { h: 0.16, w: 0.28, gutter: true, drains: 22 };
const KERB_SIDE = { h: 0.14, w: 0.24, gutter: true, drains: 26 };

// The district meshes carry a dressed curb around each walk. Where one
// turns across the road kerb, terminate that kerb at the actual three
// faces of the stone, including the diagonal cut. Draw only. The road
// widths, drainage, raised surface underfoot and collision stay intact.
// grain = point on the rim, road station in metres, U there, tiles/m.
const FRIEDLAND_KERB = { ...KERB_MAIN, stops: { right: [
  { shoulder: .19270, grain: [1, 67.926, .18526, .67474], ring: [[129.923934, 21.109648], [137.718987, 22.908855], [137.880884, 22.807688], [139.680514, 15.012732]] },
  { shoulder: .19313, grain: [1, 121.325, .18735, .65326], ring: [[183.349773, 26.274293], [191.144444, 28.075156], [191.306374, 27.974005], [193.106979, 20.179275]] },
] } };
const RIVOLI_KERB = { ...KERB_MAIN, stops: { right: [
  { shoulder: .19313, grain: [1, 55.390, .18320, .69666], ring: [[276.077152, 67.840827], [283.872129, 69.640363], [284.034055, 69.539159], [285.832390, 61.743905]] },
  { shoulder: .19463, grain: [2, 138.949, .31332, .66006], ring: [[367.421734, 82.134196], [365.620828, 89.928857], [365.722025, 90.090819], [373.517155, 91.889695]] },
] } };

const ROADS = [
  // ---- AXE HISTORIQUE: Grande-Armée -> Place de l'Étoile (trimmed at r=20.5 rim!) -> Champs-Élysées -> Place de la Concorde (trimmed at r=13.0 rim!)
  { id: 'ave_grande_armee', surface: 'pave_fan', width: 10.6, kerb: KERB_MAIN,
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, manholes: 26,
    points: [[0, 24], [30.2, 31.3]] },
  { id: 'axe_champs', surface: 'pave_fan', width: 10.6, kerb: KERB_MAIN,
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, manholes: 26,
    points: [[69.8, 40.7], [134, 56], [208.8, 70.8]] },
  // ---- RUE DE RIVOLI: Concorde rim -> Kommandantur / Hôtel Meurice -> Louvre -> Châtelet (patched 1944 cracked tar macadam!)
  { id: 'rue_rivoli', surface: 'asphalt', width: 9.0, kerb: RIVOLI_KERB,
    wear: 0.56, cracks: 0.16, patches: 0.34, puddles: 0.30, weeds: 0, manholes: 26,
    craters: [[242, 74, 1.3], [302, 78, 1.5]],
    points: [[228.2, 71.0], [261, 72], [325, 80], [384, 102], [440, 120]] },
  // ---- Radiating Haussmannian Boulevards from Place de l'Étoile (all trimmed cleanly at r=20.4 plaza rim & river quay curbs!)
  { id: 'ave_foch',       surface: 'pave_fan', width: 8.2, kerb: KERB_SIDE, wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, manholes: 28, points: [[29.8, 39.2], [0, 44]] },
  { id: 'ave_kleber',     surface: 'setts',    width: 7.8, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, manholes: 28, points: [[46.6, 56.1], [38, 106], [33.5, 136]] },
  { id: 'ave_marceau',    surface: 'setts',    width: 7.4, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, manholes: 28, points: [[62.5, 52.1], [84, 80], [99.5, 98.5]] },
  { id: 'ave_wagram',     surface: 'pave_fan', width: 7.4, kerb: KERB_SIDE, wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, points: [[53.4, 15.9], [56, 0]] },
  { id: 'ave_friedland',  surface: 'asphalt',  width: 7.6, kerb: FRIEDLAND_KERB, wear: 0.54, cracks: 0.14, patches: 0.30, puddles: 0.28, weeds: 0, manholes: 28, points: [[70.2, 32.9], [116, 26], [220, 36], [336, 62], [440, 88]] },
  { id: 'ave_carnot',     surface: 'setts',    width: 6.8, kerb: KERB_SIDE, wear: 0.45, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, points: [[39.4, 18.6], [28, 0]] },

  // ---- Right Bank & Left Bank Cobbled Seine Quays (continuous uninterrupted embankment boulevards!)
  { id: 'quai_rive_droite', surface: 'belgian', width: 5.2, kerb: { h: 0.15, w: 0.26, side: 'left', gutter: true, drains: 22 },
    wear: 0.48, cracks: 0, patches: 0, puddles: 0.28, weeds: 0, manholes: 26,
    craters: [[154, 92, 1.3], [334, 112, 1.4]],
    points: [[0, 217], [30, 179], [50, 151], [75, 116], [104, 101], [142, 91], [177, 88], [214, 85], [252, 94], [282, 102], [312, 108], [352, 113], [376, 106.8]] },
  { id: 'quai_rive_gauche', surface: 'belgian', width: 5.2, kerb: { h: 0.15, w: 0.26, side: 'right', gutter: true, drains: 22 },
    wear: 0.48, cracks: 0, patches: 0, puddles: 0.28, weeds: 0, manholes: 26,
    craters: [[246, 117, 1.3], [332, 137, 1.5]],
    points: [[28, 240], [50, 205], [70, 172], [95, 137], [115, 125], [148, 117], [178, 113], [213, 111.5], [250, 119], [280, 127], [312, 132], [350, 141], [374, 159], [402, 172], [440, 184]] },

  // ---- Secondary Parisian Streets framing Champ de Mars, Esplanade des Invalides & 7th/8th Arr. (clean granite pavé!)
  { id: 'ave_bourdonnais', surface: 'setts', width: 5.8, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[90.5, 164.8], [150, 202]] },
  { id: 'ave_suffren',     surface: 'setts', width: 5.8, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[62.5, 188.8], [126, 228]] },
  { id: 'rue_fabert',      surface: 'setts', width: 5.6, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[160.2, 118.2], [164, 174]] },
  { id: 'rue_constantine', surface: 'setts', width: 5.6, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[204.2, 115.6], [206, 172]] },
  { id: 'ave_montaigne',   surface: 'asphalt', width: 6.0, kerb: KERB_SIDE, wear: 0.52, cracks: 0.14, patches: 0.28, puddles: 0.26, weeds: 0, points: [[113.0, 97.0], [147.2, 62.8]] },
  { id: 'rue_st_dominique', surface: 'belgian', width: 5.6, kerb: KERB_SIDE, wear: 0.48, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[98.0, 138.0], [157.0, 141.7]] },

  // ---- Champ de Mars & Esplanade des Invalides: Crisp Parisian Pale Gravel Promenades & Formal Garden Allées!
  { id: 'champ_de_mars_gravel', surface: 'gravel', width: 6.6, points: [[86, 180], [109, 194], [141, 214]] },
  { id: 'champ_de_mars_dirt_1', surface: 'gravel', width: 3.4, points: [[72, 182], [94, 188], [120, 206], [136, 212]] },
  { id: 'champ_de_mars_dirt_2', surface: 'gravel', width: 3.2, points: [[86, 172], [102, 196], [118, 194], [134, 218]] },
  { id: 'esplanade_invalides',  surface: 'pave_fan', width: 8.8, kerb: KERB_MAIN,
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, manholes: 24,
    points: [[179.4, 116.8], [183, 144], [186, 170]] },
  { id: 'invalides_dirt_w',     surface: 'gravel', width: 3.4, points: [[164, 120], [174, 142], [168, 168]] },
  { id: 'invalides_dirt_e',     surface: 'gravel', width: 3.4, points: [[198, 118], [192, 144], [199, 168]] },

  // ---- Left Bank Boulevard Saint-Germain & Pont Royal Approaches (clean Parisian Belgian cobbles & setts!)
  { id: 'blvd_st_germain_w', surface: 'belgian', width: 7.4, kerb: KERB_MAIN,
    wear: 0.48, cracks: 0, patches: 0, puddles: 0.28, weeds: 0, manholes: 26,
    points: [[208.5, 124.2], [256, 140], [280.6, 147.3]] },
  { id: 'blvd_st_germain_e', surface: 'belgian', width: 7.4, kerb: KERB_MAIN,
    wear: 0.48, cracks: 0, patches: 0, puddles: 0.28, weeds: 0, manholes: 26,
    craters: [[322, 159, 1.4], [362, 169, 1.4]],
    points: [[288.6, 149.7], [310, 156], [366, 170], [402, 179], [440, 191]] },
  { id: 'axe_pont_royal_s', surface: 'setts', width: 7.0, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, manholes: 24, points: [[294, 240], [286, 160], [283.5, 148.5]] },
  { id: 'axe_pont_royal_n', surface: 'setts', width: 7.0, kerb: KERB_SIDE, wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0, points: [[279.6, 100.8], [274.2, 93.4]] },
];

const PAVEMENTS = [
  // ---- RIGHT BANK BUILT-UP DISTRICTS (Y-tier 1: raise: -0.028 -> y=0.007 m — extended cleanly under granite quay walls so ZERO tan dirt peeks out!)
  { id: 'rb_west_setts', surface: 'setts', tint: [0.80, 0.81, 0.84],
    wear: 0.40, cracks: 0, patches: 0, puddles: 0.22, weeds: 0, raise: -0.028,
    points: [
      [0, 0], [220, 0], [220, 90.5], [214, 90.5], [177, 93.5], [142, 96.5], [105, 106.5], [78, 120.5], [54, 155.5], [34, 184.5], [14, 210.5], [0, 224.5],
    ] },
  { id: 'rb_east_belgian', surface: 'belgian', tint: [0.82, 0.81, 0.82],
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, raise: -0.028,
    points: [
      [220, 0], [440, 0], [440, 127.5], [418, 119.5], [384, 110.5], [352, 118.5], [312, 113.5], [282, 107.5], [252, 99.5], [220, 90.5],
    ] },

  // ---- LEFT BANK BUILT-UP DISTRICTS & FORMAL PARK PROMENADES (strictly disjoint, Y-tier 1: raise: -0.028 — ZERO bare dirt anywhere!)
  { id: 'lb_grenelle_setts', surface: 'setts', tint: [0.81, 0.81, 0.84],
    wear: 0.40, cracks: 0, patches: 0, puddles: 0.22, weeds: 0, raise: -0.028,
    points: [[25, 240], [46, 204], [60, 184], [134, 228], [130, 240]] },
  { id: 'lb_champ_de_mars_gravel', surface: 'flags', tint: [0.73, 0.77, 0.80],
    wear: 0.24, cracks: 0, patches: 0, puddles: 0.12, weeds: 0, raise: -0.028,
    points: [[60, 184], [68, 172.5], [84, 162], [148, 204], [162, 198], [162, 240], [130, 240], [134, 228]] },
  { id: 'lb_arr7_belgian', surface: 'belgian', tint: [0.82, 0.81, 0.83],
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, raise: -0.028,
    points: [[68, 172.5], [90, 136], [113, 121.5], [146, 112.5], [160, 110.5], [162, 198], [148, 204], [84, 162]] },
  { id: 'lb_invalides_esplanade', surface: 'flags', tint: [0.73, 0.77, 0.80],
    wear: 0.26, cracks: 0, patches: 0, puddles: 0.14, weeds: 0, raise: -0.028,
    points: [[160, 110.5], [178, 108.5], [205, 106.5], [204, 240], [162, 240], [162, 198]] },
  { id: 'lb_stgermain_belgian', surface: 'belgian', tint: [0.81, 0.80, 0.82],
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.24, weeds: 0, raise: -0.028,
    points: [
      [205, 106.5], [213, 106.0], [250, 113.5], [280, 121.5], [310, 126.5], [350, 135.5], [372, 153.5], [402, 167.5], [440, 179.5],
      [440, 240], [204, 240],
    ] },

  // ---- ICONIC PARISIAN PLAZAS, APRONS & COURTYARDS (Y-tier 3: raise: +0.022 -> y=0.057 m — large pale limestone slabs 'flags' & crisp fan-cobbles, ZERO crackle!)
  { id: 'plaza_etoile', surface: 'pave_fan', tint: [0.84, 0.84, 0.86],
    wear: 0.38, cracks: 0, patches: 0, puddles: 0.18, weeds: 0,
    points: circlePoly(50, 36, 20.5, 28), kerb: true, raise: 0.022 },
  { id: 'plaza_concorde', surface: 'flags', tint: [0.92, 0.90, 0.86],
    wear: 0.30, cracks: 0, patches: 0, puddles: 0.18, weeds: 0,
    points: circlePoly(218.5, 70.5, 9.8, 8), kerb: true, raise: 0.022 },
  { id: 'plaza_eiffel_apron', surface: 'flags', tint: [0.89, 0.87, 0.84],
    wear: 0.34, cracks: 0, patches: 0, puddles: 0.20, weeds: 0,
    points: [[72, 160], [90, 170], [80, 188], [62, 178]], kerb: true, raise: 0.022 },
  { id: 'court_hq', surface: 'belgian', tint: [0.76, 0.76, 0.78],
    wear: 0.46, cracks: 0, patches: 0, puddles: 0.26, weeds: 0,
    x: 260, z: 83, w: 28, d: 13, kerb: true, raise: 0.022 },
  { id: 'court_cafe', surface: 'setts', tint: [0.83, 0.82, 0.82],
    wear: 0.42, cracks: 0, patches: 0, puddles: 0.22, weeds: 0,
    x: 292, z: 141, w: 26, d: 18, raise: 0.022 },
  // Parvis Notre-Dame & Île de la Cité large pale Lutetian limestone slabs ("dalles de pierre", extended cleanly under granite quays!)
  { id: 'parvis_nd', surface: 'flags', tint: [0.92, 0.90, 0.85],
    wear: 0.28, cracks: 0, patches: 0, puddles: 0.16, weeds: 0,
    quay: { edges: [0, 1, 2, 5, 6], bollards: 0, coping: true, rings: true },
    points: [
      [358, 128], [384, 121], [416, 130], [440, 138], [440, 168], [404, 156], [376, 144], [360, 133],
    ], raise: 0.022 },
];

// ---------------------------------------------------------------- Parisian street furniture
const FURNITURE = [
  // Parisian cast-iron candelabra lamps strictly along dry Right Bank & Left Bank stone quay curbs (ZERO in water or bridge abutments!)
  ...[[126, 95], [148, 91], [196, 87], [238, 93], [266, 99], [304, 108], [340, 113], [372, 108]].map(([x, z]) => ({
    type: 'lamp', variant: 'paris_single', x, z, rot: deg(-90), block: false,
  })),
  ...[[128, 121], [152, 116], [198, 112], [240, 117], [268, 124], [306, 130], [344, 139], [384, 163]].map(([x, z]) => ({
    type: 'lamp', variant: 'paris_single', x, z, rot: deg(90), block: false,
  })),
  // Period-accurate German occupation signage (no swastikas / SS runes)
  { type: 'sign', variant: 'wehrmacht', x: 275.0, z: 104.0, rot: deg(90), text: 'KOMMANDANTUR GROSS-PARIS\nZUTRITT VERBOTEN', block: false },
  { type: 'sign', variant: 'wehrmacht', x: 286.0, z: 126.0, rot: deg(90), text: 'HALT! AUSWEISKONTROLLE\nBRÜCKE VERMINT', block: false },
  { type: 'sign', variant: 'wehrmacht', x: 382.0, z: 160.0, rot: deg(90), text: 'SPERRGEBIET\nILE DE LA CITE', block: false },
];

// ---------------------------------------------------------------- structures (EXACT REAL-PROPORTION 440 × 240 m PARIS!)
const STRUCTURES = [
  // ---- HERO MONUMENT 1: ARC DE TRIOMPHE — Place de l'Étoile (50, 36), ~1.72 km NW across the Seine from Eiffel Tower!
  { id: 'arc_de_triomphe', type: 'house', variant: 'paris_custom', label: 'Arc de Triomphe', x: 50, z: 36, rot: deg(13), w: 18, d: 9, h: 20, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 2: TROCADÉRO / PALAIS DE CHAILLOT (32, 150) curved wings opening SE toward Pont d'Iéna & Eiffel Tower!
  { id: 'trocadero_palace', type: 'house', variant: 'paris_custom', label: 'Palais de Chaillot', x: 32, z: 150, rot: deg(-58), w: 28, d: 10, h: 11, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 3: THE EIFFEL TOWER — Left Bank, NW end of Champ de Mars (76, 174), just SE of Pont d'Iéna!
  { id: 'eiffel_tower', type: 'house', variant: 'paris_custom', label: 'Eiffel Tower', x: 76, z: 174, rot: deg(32), w: 4, d: 4, h: 52, block: 0, fixed: true, nav: false, chimney: false, flag: false },
  { id: 'eiffel_pier_n', type: 'crates', variant: 'paris_custom', x: 71.2, z: 166.1, w: 3.4, d: 3.4, h: 2.0, block: 2, fixed: true },
  { id: 'eiffel_pier_s', type: 'crates', variant: 'paris_custom', x: 81.2, z: 182.2, w: 3.8, d: 3.8, h: 2.0, block: 2, fixed: true },
  { id: 'eiffel_pier_w', type: 'crates', variant: 'paris_custom', x: 67.8, z: 179.2, w: 3.8, d: 3.8, h: 2.0, block: 2, fixed: true },
  { id: 'eiffel_pier_e', type: 'crates', variant: 'paris_custom', x: 84.2, z: 168.8, w: 3.8, d: 3.8, h: 2.0, block: 2, fixed: true },

  // ---- HERO MONUMENT 4: ÉCOLE MILITAIRE — closing the SE end of the Champ de Mars (141, 214), facing NW toward Eiffel Tower!
  { id: 'ecole_militaire', type: 'house', variant: 'paris_custom', label: 'École Militaire', x: 141, z: 214, rot: deg(122), w: 28, d: 14, h: 16, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 5: HÔTEL DES INVALIDES & GOLDEN DOME (188, 182 — ~1.5 km East of Eiffel Tower, south of Pont Alexandre III!)
  { id: 'invalides_dome', type: 'house', variant: 'paris_custom', label: 'Hôtel des Invalides', x: 188, z: 182, rot: deg(5), w: 26, d: 22, h: 28, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 6: PLACE DE LA CONCORDE & LUXOR OBELISK (218.5, 70.5)
  { id: 'concorde_obelisk', type: 'crates', variant: 'paris_custom', label: 'Obélisque de Louxor', x: 218.5, z: 70.5, rot: deg(13), w: 3.6, d: 3.6, h: 17.5, block: 2, fixed: true },

  // ---- HERO MONUMENT 7: HÔTEL MEURICE / GROSS-PARIS KOMMANDANTUR (Rue de Rivoli, 261, 72)
  { id: 'kommandantur', type: 'barracks', variant: 'paris_custom', label: 'Kommandantur Gross-Paris', x: 261, z: 72, rot: 0, w: 22.0, d: 10.8, h: 14.0,
    garrison: true, door: [261, 78.8], fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 8: PALAIS DU LOUVRE (Cour Carrée + Denon & Richelieu U-wings, 325, 100)
  { id: 'louvre_palace', type: 'house', variant: 'paris_custom', label: 'Palais du Louvre', x: 325, z: 100, rot: deg(12), w: 40, d: 17, h: 14, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 9: LA CONCIERGERIE (Île de la Cité North Quay, 380, 132)
  { id: 'conciergerie', type: 'house', variant: 'paris_custom', label: 'La Conciergerie', x: 380, z: 132, rot: deg(14), w: 17, d: 6.5, h: 18.0, block: 2, fixed: true, nav: false, chimney: false },

  // ---- HERO MONUMENT 10: NOTRE-DAME DE PARIS (Île de la Cité East Anchor, 413, 142.5 — exact WNW->ESE axis parallel to both Seine arms, Square Jean-XXIII garden cleanly behind East Apse!)
  { id: 'notre_dame', type: 'house', variant: 'paris_custom', label: 'Notre-Dame de Paris', x: 413.0, z: 142.5, rot: deg(108), w: 14, d: 31, h: 32, block: 2, fixed: true, nav: false, chimney: false },

  // ---- CAFÉ DE LA SEINE (Left Bank Quai Voltaire / Saint-Germain insertion block!)
  { id: 'cafe_seine', type: 'house', variant: 'paris_custom', label: 'Café de la Seine', x: 287, z: 136, rot: 0, w: 14.0, d: 10.6, h: 13.0,
    enterable: true, door: [287, 130.0], fixed: true, nav: false, chimney: false },

  // ---- KOMMANDANTUR COURTYARD WALLS, PARTITION & EXPLOSIVE FUEL DRUMS (Hôtel Meurice, Rue de Rivoli!)
  { id: 'hq_wall_w', type: 'wall', variant: 'wall_brick_railing', points: [[250.0, 77.6], [248.0, 77.6], [248.0, 86.2], [259.5, 90.0]], h: 1.4, width: 0.45, mat: 'stone', low: true },
  { id: 'hq_wall_e', type: 'wall', variant: 'wall_brick_railing', points: [[272.0, 77.6], [274.5, 77.6], [274.5, 90.0], [267.5, 90.0]], h: 1.4, width: 0.45, mat: 'stone', low: true },
  { id: 'hq_yard_div', type: 'wall', points: [[258.0, 78.2], [258.0, 89.2]], h: 2.2, width: 0.45, mat: 'stone', block: 2 },
  { id: 'drum_1', type: 'barrels', label: 'Fuel drum', x: 251.4, z: 84.2, explosive: 'barrel', carriable: true, block: 1 },
  { id: 'drum_2', type: 'barrels', label: 'Fuel drum', x: 256.0, z: 84.2, explosive: 'barrel', carriable: true, block: 1 },

  // ---- LEFT BANK COURTYARD SHIELDING UNIFORM CLOTHESLINE BEHIND CAFÉ DE LA SEINE
  { id: 'sw_wall_n', type: 'wall', points: [[294.2, 135.0], [306.0, 135.0]], h: 2.0, width: 0.45, mat: 'stone', block: 2 },
  { id: 'sw_wall_e', type: 'wall', points: [[306.0, 135.0], [306.0, 152.0]], h: 2.0, width: 0.45, mat: 'stone', block: 2 },

  // ---- ALL 8 REAL HIGH-CLEARANCE ARCHED PARISIAN STONE BRIDGES OVER THE SEINE (exact bank-to-bank perpendicular spans, ZERO floating ends or clipping!)
  { id: 'pont_iena',      type: 'bridge', variant: 'paris_custom', label: 'Pont d\'Iéna',        x: 58.0,  z: 162.8, w: 20.6, d: 8.5, rot: deg(34),  h: 0.1, fixed: true },
  { id: 'pont_alma',      type: 'bridge', variant: 'paris_custom', label: 'Pont de l\'Alma',     x: 116.0, z: 112.1, w: 22.4, d: 8.2, rot: deg(75),  h: 0.1, fixed: true },
  { id: 'pont_alexandre', type: 'bridge', variant: 'paris_custom', label: 'Pont Alexandre III',  x: 177.4, z: 101.0, w: 21.0, d: 9.2, rot: deg(86),  h: 0.1, fixed: true },
  { id: 'pont_concorde',  type: 'bridge', variant: 'paris_custom', label: 'Pont de la Concorde', x: 213.8, z: 98.3,  w: 21.4, d: 8.4, rot: deg(94),  h: 0.1, fixed: true },
  { id: 'pont_cite',      type: 'bridge', variant: 'paris_custom', label: 'Pont Royal',          x: 279.0, z: 114.2, w: 20.4, d: 8.6, rot: deg(103), h: 0.1, fixed: true },
  { id: 'pont_neuf',      type: 'bridge', variant: 'paris_custom', label: 'Pont Neuf',           x: 353.5, z: 127.0, w: 25.4, d: 8.2, rot: deg(102), h: 0.1, fixed: true },
  { id: 'pont_change',    type: 'bridge', variant: 'paris_custom', label: 'Pont au Change',      x: 393.6, z: 117.6, w: 15.6, d: 6.6, rot: deg(105), h: 0.1, fixed: true },
  { id: 'pont_double',    type: 'bridge', variant: 'paris_custom', label: 'Pont au Double',      x: 393.0, z: 158.0, w: 16.4, d: 6.4, rot: deg(106), h: 0.1, fixed: true },

  // ---- ICONIC 1940s PARIS STREET PROPS
  { id: 'metro_latin', type: 'crates', variant: 'paris_custom', label: 'Métro Saint-Michel', x: 374.0, z: 164.0, rot: deg(18), w: 4.4, d: 4.8, h: 4.5, block: 1, fixed: true },
  { id: 'wallace_1',   type: 'crates', variant: 'paris_custom', label: 'Wallace Fountain',   x: 274.0, z: 136.0, rot: 0, w: 1.2, d: 1.2, h: 2.8, block: 1, fixed: true },
  { id: 'wallace_2',   type: 'crates', variant: 'paris_custom', label: 'Wallace Fountain',   x: 372.0, z: 136.0, rot: 0, w: 1.2, d: 1.2, h: 2.8, block: 1, fixed: true },
  { id: 'bouq_1',      type: 'crates', variant: 'paris_custom', label: 'Bouquiniste', x: 260.0, z: 120.5, rot: deg(16), w: 4.0, d: 0.8, h: 1.4, block: 1, fixed: true },
  { id: 'bouq_2',      type: 'crates', variant: 'paris_custom', label: 'Bouquiniste', x: 267.5, z: 122.4, rot: deg(16), w: 4.0, d: 0.8, h: 1.4, block: 1, fixed: true },
  { id: 'bouq_3',      type: 'crates', variant: 'paris_custom', label: 'Bouquiniste', x: 296.8, z: 128.6, rot: deg(16), w: 4.0, d: 0.8, h: 1.4, block: 1, fixed: true },
  { id: 'bouq_4',      type: 'crates', variant: 'paris_custom', label: 'Bouquiniste', x: 303.0, z: 130.0, rot: deg(16), w: 4.0, d: 0.8, h: 1.4, block: 1, fixed: true },

  // ---- WWII GERMAN CHECKPOINTS, SANDBAGS & VEHICLES
  { id: 'sb_bridge_sw', type: 'sandbags', variant: 'roadblock_sandbag_arc', x: 276.0, z: 126.5, rot: deg(16), w: 3.0, d: 0.9, h: 1.0, block: 1 },
  { id: 'sb_bridge_ne', type: 'sandbags', variant: 'roadblock_sandbag_arc', x: 286.0, z: 104.5, rot: deg(196), w: 3.0, d: 0.9, h: 1.0, block: 1 },
  // (moved onto flat cobblestones beside sb_bridge_sw: at (275.0, 123.5) it overlapped pont_cite's sloped bridge foot)
  { id: 'hh_1', type: 'sandbags', variant: 'czech_hedgehog', x: 272.6, z: 126.2, w: 1.3, d: 1.3, h: 1.1, block: 1 },
  // (canal-edges lane: hh_2 stood across the Quai des Tuileries parapet, 0.8 m out over the coping; now behind it, E of the sandbags)
  { id: 'hh_2', type: 'sandbags', variant: 'czech_hedgehog', x: 288.7, z: 106.0, w: 1.3, d: 1.3, h: 1.1, block: 1 },
  { id: 'sb_hq_gate', type: 'sandbags', variant: 'roadblock_sandbag_arc', x: 272.0, z: 92.0, rot: 0, w: 3.0, d: 0.9, h: 1.0, block: 1 },
  { id: 'kubel_hq', type: 'crates', variant: 'parked_car', x: 272.5, z: 84.0, rot: deg(90), w: 3.8, d: 1.6, h: 1.6, block: 1, vehicleArt: 'kubelwagen', paint: 'grey_top', fixed: true },
  // (canal-edges lane: its sidecar stood in the island's south quay parapet; 0.7 m in)
  { id: 'r75_cite', type: 'crates', variant: 'parked_motorcycle', x: 374.4, z: 140.45, rot: deg(-18), w: 2.4, d: 1.7, h: 1.1, block: 1, vehicleArt: 'r75_sidecar', fixed: true },
];

// ---------------------------------------------------------------- vehicles
const VEHICLES = [
  // Objective o3: German Opel Blitz demolition munitions truck in the Hôtel Meurice / Kommandantur motor yard
  { id: 'demo_truck', vehicleType: 'truck', label: 'Demolition munitions truck', x: 253.8, z: 84.2, heading: deg(90), driveable: false, hits: 50 },
  // Objective o4: Escape patrol boat moored at the Right Bank Place de la Concorde dock (sails west down the Seine past Eiffel Tower!)
  { id: 'pboat', vehicleType: 'patrolboat', label: 'Escape patrol boat', x: 224.0, z: 96.8, heading: deg(174), driveable: true, boardAny: true, seats: 6, hits: 80, escape: true },
];

// ---------------------------------------------------------------- commandos (BEL classic 4-man Paris team — split insertion across real Paris geography!)
const COMMANDOS = [
  { role: 'greenberet', x: 106.0, z: 175.0, heading: deg(150), inventory: {} },                 // Ave de la Bourdonnais beside Champ de Mars & Eiffel Tower!
  { role: 'sniper',     x: 282.0, z: 146.0, heading: deg(0),   inventory: { sniperRifle: 6 } }, // Left Bank Café de la Seine
  { role: 'diver',      x: 222.0, z: 112.0, heading: deg(270), inventory: {} },                 // Quai d'Orsay beside Pont de la Concorde
  { role: 'spy',        x: 288.5, z: 145.0, heading: deg(0),   inventory: {} },                 // Left Bank Café de la Seine
];

// ---------------------------------------------------------------- enemies (19 German occupation guards spanning Eiffel Tower, Invalides, Concorde, Kommandantur & Île de la Cité!)
const ENEMIES = [
  // --- West Paris: Eiffel Tower Radio-Jammer garrison (Champ de Mars) & Esplanade des Invalides
  { id: 'e_eiffel1', soldierType: 'soldier', x: 89.0, z: 182.5, heading: deg(32),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(89.0, 182.5, 3, 212), P(101.0, 190.0, 3, 32)] } },
  { id: 'e_eiffel2', soldierType: 'sentry', x: 72.5, z: 171.8, heading: deg(212), post: { heading: deg(212), sweep: 18 } },
  { id: 'e_inv1',    soldierType: 'soldier', x: 179.5, z: 150.0, heading: deg(270),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(179.5, 150.0, 3, 270), P(179.5, 130.0, 3, 90)] } },

  // --- Left Bank: Café de la Seine uniform courtyard, Quai Voltaire & Blvd Saint-Germain
  { id: 'e1', soldierType: 'soldier', x: 298.5, z: 137.0, heading: deg(90),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(298.5, 137.0, 3, 270), P(298.5, 145.5, 4, 90)] } },
  { id: 'e2', soldierType: 'sentry', x: 275.5, z: 129.0, heading: deg(0), post: { heading: deg(0), sweep: 20 } },
  { id: 'e3', soldierType: 'sentry', x: 281.0, z: 126.5, heading: deg(90), post: { heading: deg(90), sweep: 22 } },
  { id: 'e4', soldierType: 'soldier', x: 344.0, z: 162.0, heading: deg(0),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(344.0, 162.0, 3, 90), P(358.0, 165.0, 3, 0)] } },
  { id: 'e5', soldierType: 'sentry', x: 396.0, z: 171.5, heading: deg(90), post: { heading: deg(90), sweep: 20 } },

  // --- Pont Royal north bridgehead & Kommandantur (Hôtel Meurice) courtyard
  { id: 'e6', soldierType: 'sentry', x: 282.5, z: 103.5, heading: deg(90), post: { heading: deg(90), sweep: 20 } },
  { id: 'e7', soldierType: 'sentry', x: 270.0, z: 91.5, heading: deg(90), post: { heading: deg(90), sweep: 18 } },
  { id: 'e8', soldierType: 'soldier', x: 260.0, z: 86.2, heading: deg(0),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(260.0, 86.2, 3, 180), P(271.0, 86.2, 3, 0)] } },
  { id: 'e9', soldierType: 'sentry', x: 266.5, z: 82.5, heading: deg(120), post: { heading: deg(120), sweep: 18 } },
  { id: 'e10', soldierType: 'sentry', x: 250.0, z: 83.5, heading: deg(0), post: { heading: deg(0), sweep: 16 } },

  // --- Right Bank Boat Dock (Place de la Concorde), Champs-Élysées & Pont au Change
  { id: 'e11', soldierType: 'sentry', x: 235.5, z: 90.5, heading: deg(0), post: { heading: deg(0), sweep: 18 } },
  { id: 'e12', soldierType: 'soldier', x: 96.0, z: 47.0, heading: deg(13),
    route: { type: 'PINGPONG', vel: 1.0, points: [P(96.0, 47.0, 3, 193), P(130.0, 55.0, 3, 13)] } },
  { id: 'e13', soldierType: 'sentry', x: 382.0, z: 108.0, heading: deg(90), post: { heading: deg(90), sweep: 22 } },

  // --- Île de la Cité: La Conciergerie & Parvis Notre-Dame
  { id: 'e14', soldierType: 'sentry', x: 376.0, z: 138.0, heading: deg(270), post: { heading: deg(270), sweep: 18 } },
  // TARGET o3a: Oberstleutnant Kremer pacing the open stone Parvis Notre-Dame in front of the cathedral's West Facade!
  { id: 'kremer', soldierType: 'officer', label: 'Oberstleutnant Kremer', x: 392.5, z: 139.0, heading: deg(90),
    route: { type: 'PINGPONG', vel: 0.95, points: [P(392.5, 139.0, 4, 270), P(392.5, 146.5, 5, 180)] } },
  // (canal-edges lane: e16 stood on the island's south quay parapet line; 0.95 m in, behind it)
  { id: 'e16', soldierType: 'sentry', x: 399.4, z: 153.1, heading: deg(225), post: { heading: deg(225), sweep: 18 } },
];

// ---------------------------------------------------------------- alarm zones & barracks garrison
const ZONES = [
  { id: 'z_hq',   poly: [[244, 66], [278, 66], [278, 96], [244, 96]], onSeen: 'RINT', onHeard: 'RINT', siren: true },
  { id: 'z_cite', poly: [[358, 120], [436, 120], [436, 166], [358, 166]], onSeen: 'RINT_CITE', onHeard: 'RINT_CITE', siren: false },
];

const BARRACKS = {
  kommandantur: {
    pool: 4,
    squads: [
      { event: 'RINT', size: 2, exitRoute: [[261, 79], [261, 88]], loop: [P(261, 88, 2, 90), P(253, 88, 2, 180), P(269, 88, 2, 0)] },
    ],
  },
};

export default {
  id: 'm15',
  campaign: 'BEL',
  title: 'Paris Burning',
  subtitle: 'Paris, France · 22 August 1944',
  date: '1944-08-22',
  place: 'Paris, France',
  pin: { lat: 48.856, lon: 2.352 },
  theater: 'temperate',
  coneColors: 'green',
  size: [440, 240],
  seed: 1944_0822,
  vegetation: { reeds: false, farmland: { crops: 'none', orchards: 0 } },
  apron: { trees: 0 },
  briefing: {
    historical: 'August 1944. Paris has risen against four years of occupation while General Leclerc’s 2nd Armored Division races toward the gates. Berlin has ordered the Gross-Paris Kommandantur at Hôtel Meurice to jam FFI radios from the Eiffel Tower, blow every Seine bridge, and silence the cathedral bells of Notre-Dame.',
    text: 'Your team inserts across three quarters of occupied Paris, officer. On the Champ de Mars, the Green Beret slips under the Eiffel Tower arch to sabotage the Wehrmacht radio-jammer blocking Resistance comms, then fights east past Les Invalides to Pont de la Concorde. Behind Café de la Seine, the Spy secures a German officer uniform to cross Pont Royal into Hôtel Meurice and cut the master bridge detonator switch. Down on the Quai d’Orsay, the Marine dives beneath the Seine to seize the moored patrol boat at Place de la Concorde. East down Boulevard Saint-Germain, the Sniper eliminates Oberstleutnant Kremer across the Petit Bras, crosses Pont au Double onto Île de la Cité to ring the Great Bourdon Bell of Notre-Dame and hoist the Tricolore, then blows the Kommandantur demolition truck before all four escape west down the Seine past the Eiffel Tower.',
    objectivesSummary: 'Sabotage the Eiffel Tower radio-jammer, cut the Kommandantur master bridge switch, silence Oberstleutnant Kremer and ring the Bourdon of Notre-Dame, destroy the demolition munitions truck, and escape down the Seine past the Eiffel Tower.',
    hints: [
      'The Green Beret can walk right underneath the Eiffel Tower arch between its four piers to cut the German radio-jammer, then follow Rue Saint-Dominique and Esplanade des Invalides east to Pont de la Concorde.',
      'Behind Café de la Seine, the Spy can silently inject alley patrol e1 and don the German officer uniform hanging on the clothesline.',
      'From the Left Bank quay opposite Parvis Notre-Dame, the Sniper can shoot Kremer across the Petit Bras, then cross Pont au Double onto Île de la Cité to ring the Bourdon Bell of Notre-Dame.',
      'The Marine can dive from the Quai d’Orsay water-steps beside Pont de la Concorde and swim unseen beneath the Seine to clear the patrol boat dock.',
      'Fuel drums stand right beside the demolition munitions truck inside the Kommandantur courtyard — one sniper shot through the iron railing will take the lot.',
    ],
  },
  lighting: { sunElevDeg: 36, sunAzimuthDeg: 235, kelvin: 5400, hdri: 'clear', fog: { color: 0x98b6d0, near: 280, far: 920 }, lut: 'temperate_day' },
  water: {
    velocity: 1.25, angleDeg: 195, turbulence: 0.95,
    preset: 'harbor',
    absorb: [0.85, 0.72, 0.68], scatter: [0.032, 0.038, 0.038],
    turbidity: 0.42, roughness: 0.062,
    caustics: 0.65, slopeScale: 1.25, detailScale: 0.14, reflDistort: 0.055,
    shoreFoam: 0.58, foam: 0.90, reflUnbias: true,
    // Downstream Seine centerline (East -> West) so flow, ripples, caustics, and pier streaks curve with the river
    centerline: [
      [455, 137.0], [417, 124.0], [384, 115.0], [353, 126.5],
      [311, 120.0], [281, 114.5], [251, 106.5], [214, 97.5],
      [178, 100.5], [144, 104.0], [108, 113.0], [82, 128.0],
      [59.5, 164.5], [39.5, 195.5], [13.5, 227.5], [-10, 246.0],
    ],
    // Stone bridge cutwater piers for real hydrodynamic flow deflection and trailing lace foam streaks
    obstacles: [
      { x: 55.6, z: 159.4, r: 1.45 }, { x: 60.8, z: 166.0, r: 1.45 },
      { x: 115.0, z: 106.8, r: 1.45 }, { x: 117.0, z: 117.4, r: 1.45 },
      { x: 176.8, z: 95.8, r: 1.45 }, { x: 177.8, z: 106.2, r: 1.45 },
      { x: 213.4, z: 93.0, r: 1.45 }, { x: 214.2, z: 103.6, r: 1.45 },
      { x: 278.0, z: 109.2, r: 1.45 }, { x: 280.0, z: 119.2, r: 1.45 },
      { x: 352.4, z: 121.4, r: 1.45 }, { x: 354.6, z: 132.4, r: 1.45 },
    ],
  },
  vehicleArtExtra: ['opel_blitz_cargo', 'opel_blitz_tanker', 'horch901', 'citroen11', 'kubelwagen', 'r75_sidecar', 'sdkfz251_c', 'rowboat', 'fishing_boat'],
  shoreShallowWidth: 0,
  baseTerrain: 'road',
  terrain: TERRAIN,
  roads: ROADS,
  pavements: PAVEMENTS,
  furniture: FURNITURE,
  structures: joinStructures(STRUCTURES, [
    ['kommandantur', 'hq_wall_w'], ['kommandantur', 'hq_wall_e'],
    ['cafe_seine', 'sw_wall_n'],
  ]),
  items: [],
  interactables: [
    { id: 'uniform_line', interactKind: 'clothesline', x: 301.5, z: 144.0 },
  ],
  vehicles: VEHICLES,
  commandos: COMMANDOS,
  enemies: ENEMIES,
  zones: ZONES,
  jails: [],
  barracks: BARRACKS,
  climbLinks: [],
  ladders: [],
  triplines: [],
  objectives: [
    { id: 'o1', text: 'Sabotage the Wehrmacht radio-jammer beneath the Eiffel Tower', type: 'script', targets: ['eiffel_jammer'], required: true },
    { id: 'o2', text: 'Cut the master bridge demolition switch at Hôtel Meurice Kommandantur', type: 'script', targets: ['bridge_switch'], required: true },
    { id: 'o3', text: 'Eliminate Oberstleutnant Kremer and ring the Bourdon of Notre-Dame', type: 'script', targets: ['kremer', 'notre_dame_bell'], required: true },
    { id: 'o4', text: 'Destroy the demolition munitions truck in the Kommandantur yard', type: 'destroy', targets: ['demo_truck'], required: true },
    { id: 'o5', text: 'Escape west down the Seine past the Eiffel Tower in the patrol boat', type: 'escape', vehicleId: 'pboat', required: true },
  ],
  setpieces: [],
  triggers: [
    { on: 'vehicle:destroyed', match: { vehicle: 'demo_truck' }, do: [{ message: 'The demolition munitions truck is gone!', kind: 'objective' }] },
    { on: 'vehicle:destroyed', match: { vehicle: 'pboat' },
      do: [{ fail: 'THE PATROL BOAT IS SUNK. THERE IS NO WAY OUT OF PARIS.' }] },
  ],
  script: m15Script,
  extraction: {
    vehicleId: 'pboat',
    exit: { x: 42.0, z: 190.0, r: 12.0 },
    spawnWhen: [],
  },
  par: { time: 780 },
  cameraStart: { x: 96, z: 186, zoom: 0.72 },
  startDisguised: [],
};
