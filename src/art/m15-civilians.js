/**
 * Photorealistic 1944 Parisian walking civilians & seated Seine anglers for M15 "Paris Burning".
 *
 * Uses Shadow Six's genuine MPFB2 skeletal human templates (`assets/characters/guests/*.glb`) and
 * motion-captured `walk`, `walk_formal`, `idle`, and `sit` clips from `commando_anims.glb` / `guest_anims.glb`,
 * with skin-preserving `_mask.y` cloth-dye shader variants (zero extra texture VRAM, exact same PBR skin SSS
 * and wool fabric sheen as the game's soldiers and commandos).
 *
 * Strictly visual (`block: 0`) and deterministically driven by `world.time`:
 *  - Smooth 60 FPS live walking via `world._onVisualFrame`, with 20 Hz `world.onBelTick` fallback.
 *  - Completely frozen when paused (`dt === 0`), while still updating frustum visibility & LOD if the camera moves.
 *  - All routes are verified against `world.grid` and `world._m15Colliders` (excluding water and the Kommandantur courtyard)
 *    and keep half a metre inside the Seine quay parapets, which the grid does not know (art/m15-quays.js quayClear).
 * @module art/m15-civilians
 */
import * as THREE from 'three';
import { loadCharacter, lodFor } from './characters/guests/charkit.js';
import { loadGuestLib, createGuest } from './characters/guests/guestkit.js';
import { quayClear } from './m15-quays.js';

const ASSET_BASE = new URL('../../assets/characters/guests/', import.meta.url).href;

const ARCHETYPES = [
  'civ_tram_driver',
  'gilbert',
  'prisoner_oldman',
  'prisoner_clerk',
  'prisoner_worker',
  'prisoner_farmhand',
];

// Authentic 1944 Parisian wardrobe variants per archetype (re-dyed strictly via _mask.y cloth mask — skin untouched!)
// Uses ONLY European-clothed 1940s models (tailored wool coats, suits, shirts/ties, leather shoes, 5-finger hands — zero barefoot desert tunics!).
const WARDROBE_PRESETS = [
  // civ_tram_driver (tailored 1940s wool coat & trousers, leather dress shoes, 5-finger hands, sculpted moustache face)
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x4b5e76, mix: 0.48, sat: 0.90, walk: 'walk_formal' }, // classic Parisian marine-slate herringbone wool + beret
  { id: 'civ_tram_driver', hg: 'own',   tint: null,     mix: 0.00, sat: 1.00, walk: 'walk_formal' }, // original dark serge uniform + peaked cap
  // (art pass 1: the two bare-headed tram-driver variants wear the beret too — the template is built for its peaked cap,
  // so without headgear the crown under the cap showed an unpainted pale scalp with a hard brown hair edge)
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x62503e, mix: 0.72, sat: 0.92, walk: 'walk' },        // warm chestnut-brown wool coat
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x76644c, mix: 0.72, sat: 0.90, walk: 'walk_formal' }, // camel herringbone tweed + beret
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x5d393c, mix: 0.70, sat: 0.88, walk: 'walk' },        // deep burgundy wool + beret
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x4b5346, mix: 0.68, sat: 0.88, walk: 'walk_formal' }, // muted olive-loden wool coat
  // gilbert (authentic 1944 Parisian long wool overcoat, lined face & walrus moustache)
  { id: 'gilbert',         hg: 'beret', tint: null,     mix: 0.00, sat: 1.00, walk: 'walk_formal' }, // dark charcoal wool overcoat + beret
  { id: 'gilbert',         hg: 'none',  tint: 0x3a485c, mix: 0.68, sat: 0.90, walk: 'walk_formal' }, // navy French wool overcoat
  { id: 'gilbert',         hg: 'beret', tint: 0x62503e, mix: 0.70, sat: 0.90, walk: 'walk' },        // warm brown tweed overcoat + beret
  { id: 'gilbert',         hg: 'none',  tint: 0x4e5749, mix: 0.66, sat: 0.88, walk: 'walk_formal' }, // olive-slate overcoat
  // prisoner_clerk (tailored suit jacket, collared white shirt, dark necktie, glasses & leather dress shoes)
  { id: 'prisoner_clerk',  hg: 'none',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk_formal' }, // original charcoal wool suit
  { id: 'prisoner_clerk',  hg: 'beret', tint: 0x38475c, mix: 0.68, sat: 0.90, walk: 'walk_formal' }, // dark navy suit + beret
  { id: 'prisoner_clerk',  hg: 'none',  tint: 0x61503e, mix: 0.66, sat: 0.90, walk: 'walk' },        // warm brown tweed suit
  { id: 'prisoner_clerk',  hg: 'beret', tint: 0x56484e, mix: 0.60, sat: 0.86, walk: 'walk_formal' }, // plum-charcoal suit + beret
  // prisoner_oldman (older Parisian with grey moustache & Basque beret or bare-headed)
  { id: 'prisoner_oldman', hg: 'own',   tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // original brown wool + beret
  { id: 'prisoner_oldman', hg: 'own',   tint: 0x3d4a5c, mix: 0.65, sat: 0.88, walk: 'walk_formal' }, // dark navy wool + beret
  // (fix round: wears the beret too - bare-headed, his scalp showed pale and brown patches, as the tram driver's did)
  { id: 'prisoner_oldman', hg: 'beret', tint: 0x4e4c48, mix: 0.62, sat: 0.82, walk: 'walk' },        // charcoal wool + beret
  { id: 'prisoner_oldman', hg: 'own',   tint: 0x585c48, mix: 0.60, sat: 0.86, walk: 'walk' },        // olive-moss tweed + beret
  // prisoner_worker (iconic French bleu de travail indigo work coat & trousers)
  { id: 'prisoner_worker', hg: 'none',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // classic French worker blue
  { id: 'prisoner_worker', hg: 'beret', tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // French worker blue + beret
  { id: 'prisoner_worker', hg: 'none',  tint: 0x4c4e52, mix: 0.68, sat: 0.82, walk: 'walk' },        // weathered charcoal coat
  { id: 'prisoner_worker', hg: 'none',  tint: 0x63503f, mix: 0.68, sat: 0.90, walk: 'walk' },        // warm chestnut work jacket
  // prisoner_farmhand (flat cap, waistcoat/vest & rolled sleeves)
  { id: 'prisoner_farmhand', hg: 'own',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },       // original brown vest + flat cap
  { id: 'prisoner_farmhand', hg: 'own',  tint: 0x495666, mix: 0.62, sat: 0.88, walk: 'walk' },       // slate-blue vest + flat cap
  { id: 'prisoner_farmhand', hg: 'beret', tint: 0x525d47, mix: 0.60, sat: 0.88, walk: 'walk_formal' },// olive waistcoat + beret (fix round: dark scalp marks bare-headed)
];

// Curated Parisian street, boulevard, quay, park & plaza promenades spanning all districts
const PARIS_PROMENADES = [
  // Place de l'Étoile outer circular star promenade (circulating the Arc de Triomphe, Shot 01!)
  [[70.0, 39.0], [67.0, 47.0], [60.0, 53.5], [50.0, 56.2], [40.0, 53.5], [33.0, 46.5], [30.0, 36.0], [33.5, 25.5], [41.0, 19.0], [51.0, 16.2], [61.0, 19.5], [68.0, 27.5], [70.0, 39.0]],
  // Champs-Élysées North & South promenades + Étoile mouths
  [[70, 33], [94, 40], [116, 46], [138, 51], [160, 56.5], [182, 62], [202, 70]],
  [[76, 41], [102, 47], [124, 53], [146, 58.5], [168, 64], [190, 74], [209, 78.5]],
  [[100, 55], [128, 62.5], [156, 68]],
  // Trocadéro & Quai de Passy SW
  [[35, 157], [41.5, 152.5], [48.5, 154]],
  [[7, 209], [14.5, 199], [22, 187], [30, 177.5], [38, 169]],
  // Grenelle SW Quays & Ave de Suffren
  [[49.5, 211.5], [56, 200], [63, 189.5], [70, 183]],
  [[53, 204], [61.5, 204], [71, 200]],
  // Eiffel Tower Esplanade & Champ de Mars walks
  [[69, 185], [78, 174], [84, 166], [89, 159]],
  [[93, 179], [104, 187.5], [116.5, 196]],
  [[99, 183.5], [111, 191.5], [122, 198.5]],
  // Cours Albert 1er (Right Bank Alma promenade)
  [[88.5, 107], [102, 102], [118, 97], [134, 92.5], [148, 90], [160, 88.5]],
  // 7th Arrondissement / Rue Saint-Dominique
  [[126, 137.5], [136.5, 142.5], [148.5, 145.5], [155, 144]],
  [[139, 128.5], [148, 131], [166, 125.5]],
  // Esplanade des Invalides West & East promenades
  [[171.5, 131.5], [179.5, 133], [179.5, 146], [181, 157]],
  [[189.2, 133.5], [189.5, 147], [189.5, 162.5]],
  // Place Vauban & Invalides South Boulevard
  [[156.5, 207.5], [161.5, 216.5], [159, 224], [146, 229.5]],
  [[169.5, 191], [174.5, 199], [184.5, 200], [184, 203]],
  [[152, 236], [167.5, 235], [182.5, 234.5], [196.5, 235]],
  // Place de la Concorde perimeter (south & east sides outside Kommandantur courtyard)
  [[191.5, 77], [201, 71.5], [209, 78.5], [229.5, 75.5]],
  [[231.5, 86], [240.5, 85], [245.5, 84.8]],
  // Quai d'Orsay (Left Bank: Concorde -> Pont Royal)
  [[196.5, 115.5], [206, 112], [216, 112], [229, 115.2], [242, 118.2], [252, 120.5]],
  // Quai des Tuileries & Quai du Louvre (Right Bank)
  [[253.5, 96.5], [262, 98], [271.5, 100.4]],
  [[286.5, 102.8], [299, 100]],
  [[309.5, 110.5], [322, 112], [334, 113.5], [344, 114.8]],
  // Quai Voltaire, Quai Malaquais & Blvd Saint-Germain
  [[256.5, 127], [262.5, 137], [271.5, 148], [283.5, 152.5]],
  [[311.5, 131.5], [322, 133.5], [334, 136]],
  [[338, 175.5], [345.5, 177.5], [354, 179]],
  // Conciergerie Square & Île de la Cité (cleanly separated, non-intersecting flowing promenades!)
  [[363.5, 134.5], [369.0, 130.5], [376.5, 133.5]],
  [[369.5, 108.2], [378.5, 106.0]],
  // Parvis Notre-Dame West Promenade (cleanly west of cathedral steps — does NOT intersect South Quay promenade!)
  [[376.5, 132.5], [383.5, 134.5], [387.5, 140.5], [386.5, 148.0], [380.0, 149.0]],
  // South Cathedral & Square Jean-XXIII Quayside Promenade (spacious >4 m clearance from West Parvis!)
  [[391.5, 149.2], [401.5, 152.2], [413.0, 155.5], [425.0, 157.8], [434.5, 152.5], [434.0, 144.0]],
  // North Rue du Cloître-Notre-Dame Promenade (gives north-side pedestrians their own spacious boulevard!)
  [[388.5, 132.0], [399.0, 129.5], [412.5, 127.5], [426.5, 126.8]],
  // Quai de Montebello (Left Bank Notre-Dame)
  [[355, 151.5], [365, 154], [377, 161.2], [391, 168.2], [403, 173.2], [415, 177.5], [430.5, 182.5]],
  // Marais — Ave Friedland East & Rue de Rivoli East
  [[356.5, 56.5], [365, 61.8], [382, 69.5], [392, 70.2], [401.5, 71.5]],
  [[352, 71.5], [361, 75.8], [372.5, 75.5], [382, 80.5], [397, 81.8], [412, 85]],
  [[364, 91.5], [371, 96.5], [381, 99.5], [392, 104], [407, 106.5]],
];

let cachedAssetsPromise = null;

/** Bake a skinned headgear mesh into static Head-bone local space so it attaches cleanly to any UAL skeleton. */
function bakeHeadgearToHeadBone(tpl) {
  const sc = tpl?.gltf?.scene;
  if (!sc) return null;
  sc.updateMatrixWorld(true);
  let hg = null, headBone = null;
  sc.traverse((o) => {
    if (o.isMesh && o.name === 'headgear') hg = o;
    if (o.isBone && o.name === 'Head') headBone = o;
  });
  if (!hg || !headBone) return null;
  const invHead = headBone.matrixWorld.clone().invert();
  const rel = invHead.multiply(hg.matrixWorld);
  const geo = hg.geometry.clone();
  geo.applyMatrix4(rel);
  geo.deleteAttribute('skinIndex');
  geo.deleteAttribute('skinWeight');
  geo.computeBoundingSphere();
  return { geo, mat: hg.material };
}

/**
 * Enhance a guest's 1024×1024 HD albedo & normal maps on canvas:
 *  1. Synthesize real anatomical facial normal-map relief (sculpted nose bridge & alar wings, recessed nostrils,
 *     brow ridge, recessed eye sockets, upper/lower eyelids, cheekbone planes, cheek hollows, nasolabial folds,
 *     lips/chin crease, ear helix/concha & skin pores) into the flat face region of the MPFB2 normal map,
 *     plus subtle anatomical warm-umber cavity depth on albedo so the face reads as sculpted 3D at 800px.
 *  2. Paint crisp 800px-readable woven herringbone wool twill into the cloth normal & albedo regions.
 */
function enhanceGuestFaceAndClothMaps(albedoImg, normalImg, tplScene = null) {
  if (typeof document === 'undefined' || !albedoImg) return { albedo: null, normal: null };
  const W = 1024, H = 1024;

  // 1. Copy albedo onto 1024x1024 canvas
  const ac = document.createElement('canvas'); ac.width = W; ac.height = H;
  const actx = ac.getContext('2d');
  actx.drawImage(albedoImg, 0, 0, W, H);

  // 2. Copy existing normal map onto 1024x1024 canvas (or neutral blue)
  const nc = document.createElement('canvas'); nc.width = W; nc.height = H;
  const nctx = nc.getContext('2d');
  if (normalImg) nctx.drawImage(normalImg, 0, 0, W, H);
  else { nctx.fillStyle = '#8080ff'; nctx.fillRect(0, 0, W, H); }

  // 3. Build anatomical heightfield over the exact MPFB2 head UV island (x: 110..275, y: 570..895; +X = down face, Y=735 = centerline)
  const x0 = 105, y0 = 565, fw = 180, fh = 340;
  const hf = new Float32Array(fw * fh);
  const addGauss = (cx, cy, sx, sy, amp) => {
    const lx0 = Math.max(0, Math.floor(cx - x0 - sx * 3.2));
    const lx1 = Math.min(fw - 1, Math.ceil(cx - x0 + sx * 3.2));
    const ly0 = Math.max(0, Math.floor(cy - y0 - sy * 3.2));
    const ly1 = Math.min(fh - 1, Math.ceil(cy - y0 + sy * 3.2));
    const isx = 1 / (2 * sx * sx), isy = 1 / (2 * sy * sy);
    for (let ly = ly0; ly <= ly1; ly++) {
      const dy = (y0 + ly) - cy;
      const ey = dy * dy * isy;
      const row = ly * fw;
      for (let lx = lx0; lx <= lx1; lx++) {
        const dx = (x0 + lx) - cx;
        hf[row + lx] += amp * Math.exp(-(dx * dx * isx + ey));
      }
    }
  };
  const addSeg = (ax, ay, bx, by, r, amp, steps = 14) => {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      addGauss(ax + (bx - ax) * t, ay + (by - ay) * t, r, r, amp / (steps * 0.28 + 1));
    }
  };

  // Sculpted forehead & brow ridge
  addGauss(134, 735, 16, 48, 0.35);
  addSeg(152, 686, 154, 722, 5.5, 0.85, 10); // right brow ridge
  addSeg(152, 748, 154, 784, 5.5, 0.85, 10); // left brow ridge
  // Recessed upper orbital hollows (STRICTLY above upper lid so sclera/iris stay bright & readable!) + sculpted upper/lower eyelid folds
  addGauss(153, 706, 4.8, 15, -0.68);        // right upper orbital crease (lifted so lids read open, not heavy)
  addGauss(153, 764, 4.8, 15, -0.68);        // left upper orbital crease
  addSeg(158.5, 694, 159.5, 718, 2.5, 0.58, 8);  // right upper eyelid fold
  addSeg(158.5, 752, 159.5, 776, 2.5, 0.58, 8);  // left upper eyelid fold
  addSeg(175, 695, 175, 717, 2.6, 0.46, 8);  // right lower eyelid rim
  addSeg(175, 753, 175, 775, 2.6, 0.46, 8);  // left lower eyelid rim
  addGauss(180, 706, 4.5, 14, -0.42);        // right under-eye tear trough
  addGauss(180, 764, 4.5, 14, -0.42);        // left under-eye tear trough
  // Prominent sculpted nose bridge, tip, fleshy alar rims, clean central columella & crisp recessed nostrils (above moustache)
  addSeg(160, 735, 196, 735, 7.6, 1.95, 16); // nose bridge ridge
  addGauss(196, 735, 7.4, 8.4, 1.25);        // nose tip bulb
  addGauss(196, 722, 4.2, 4.6, 0.88);        // right alar wing & fleshy rim
  addGauss(196, 748, 4.2, 4.6, 0.88);        // left alar wing & fleshy rim
  addSeg(197, 735, 204, 735, 2.0, 0.65, 5);  // central nasal columella separating nostrils cleanly
  addGauss(201.5, 727.5, 2.0, 2.8, -1.35);   // right recessed nostril cavity (compact & sharp, not a broad smudge)
  addGauss(201.5, 742.5, 2.0, 2.8, -1.35);   // left recessed nostril cavity
  addGauss(204.5, 735, 3.0, 10.5, -0.52);    // subtle sub-nasal underside shadow plane
  // Subtle natural cheekbone planes, gentle sub-malar cheek contour & realistic nasolabial smile folds (ZERO harsh black normal dent on shaded left cheek!)
  addGauss(190, 680, 14, 18, 0.58);          // right malar cheekbone plane
  addGauss(190, 790, 14, 18, 0.58);          // left malar cheekbone plane
  addGauss(219, 675, 15, 17, -0.34);         // right sub-malar cheek hollow (gentle natural shadow)
  addGauss(219, 795, 15, 17, -0.34);         // left sub-malar cheek hollow (no dark crease blotch!)
  addSeg(198, 717, 235, 701, 3.8, -0.44, 12);// right nasolabial fold
  addSeg(198, 753, 235, 769, 3.8, -0.44, 12);// left nasolabial fold
  // Lips, gentle natural mouth contour (NO harsh dark slit!) & sculpted chin/ears
  addGauss(221, 735, 5.2, 14.5, 0.62);        // upper lip fullness
  addSeg(225.5, 723, 225.5, 747, 2.2, -0.16, 10); // very gentle natural lip parting (never a black slit!)
  addGauss(231.5, 735, 5.8, 14.0, 0.86);      // plump rounded lower lip
  addGauss(241, 735, 4.5, 14, -0.52);         // labiomental chin crease
  addGauss(253, 735, 11, 16, 0.85);           // sculpted chin plane
  // Prominent sculpted ears (bold helix rim + recessed concha shadow so ears read clearly!)
  for (const ey of [616, 852]) {
    addGauss(174, ey, 12, 14, 1.15);
    addGauss(175, ey, 5.5, 7.0, -1.65);
  }
  // Natural weathered forehead lines, outer-eye crow's feet & mouth-corner marionette creases
  for (const fx of [133, 142]) addSeg(fx, 690, fx, 780, 2.2, -0.36, 16);
  for (const [ey, sgn] of [[686, -1], [784, 1]]) {
    addSeg(165, ey, 160, ey + sgn * 14, 1.8, -0.34, 6);
    addSeg(170, ey, 173, ey + sgn * 15, 1.8, -0.34, 6);
    addSeg(174, ey + sgn * 2, 179, ey + sgn * 13, 1.6, -0.26, 5);
  }
  for (const [my, sgn] of [[719, -1], [751, 1]]) {
    addSeg(225, my, 240, my + sgn * 7, 2.2, -0.34, 6);
  }
  // Fine organic dermal pores & micro-skin relief in heightfield so 2x close-ups show subtle realistic skin grain (never wax, never pockmarks!)
  {
    let ps = 842173;
    const prnd = () => { ps = (ps * 16807) % 2147483647; return (ps & 0xffff) / 65536; };
    for (let i = 0; i < 4200; i++) {
      const px = 118 + prnd() * 148;
      const py = 638 + prnd() * 194;
      // Keep eyelids/eyeballs, nostril openings, lips & moustache clean
      if (px > 154 && px < 178 && ((py > 688 && py < 722) || (py > 748 && py < 782))) continue;
      if (px > 197 && px < 234 && py > 714 && py < 756) continue;
      // Subtle anatomical pore density: nose, inner cheeks/malar, central forehead & chin
      const onNose = Math.hypot((px - 186) / 18, (py - 735) / 14) < 1.1;
      const onCheek = Math.hypot((px - 198) / 26, (py - 692) / 26) < 1.15 || Math.hypot((px - 198) / 26, (py - 778) / 26) < 1.15;
      const onForehead = px >= 122 && px <= 152 && py >= 675 && py <= 795;
      const onChin = px >= 234 && px <= 264 && py >= 695 && py <= 775;
      const pWeight = onNose ? 1.0 : (onCheek ? 0.90 : (onForehead || onChin ? 0.78 : 0.45));
      const rad = 0.65 + prnd() * 0.48;
      // Gentle 4-6 deg dermal micro-dimple amplitude (subtle skin grain, zero cratering!)
      const amp = -(0.024 + prnd() * 0.020) * pWeight;
      const lx0 = Math.max(1, Math.floor(px - x0 - rad * 2.2));
      const lx1 = Math.min(fw - 2, Math.ceil(px - x0 + rad * 2.2));
      const ly0 = Math.max(1, Math.floor(py - y0 - rad * 2.2));
      const ly1 = Math.min(fh - 2, Math.ceil(py - y0 + rad * 2.2));
      const inv2r2 = 1 / (2 * rad * rad);
      for (let ly = ly0; ly <= ly1; ly++) {
        const dy = (y0 + ly) - py;
        const row = ly * fw;
        for (let lx = lx0; lx <= lx1; lx++) {
          const dx = (x0 + lx) - px;
          const d2 = dx * dx + dy * dy;
          if (d2 > rad * rad * 4.8) continue;
          hf[row + lx] += amp * (Math.exp(-d2 * inv2r2) - 0.14 * Math.exp(-d2 * inv2r2 * 0.35));
        }
      }
    }
  }

  // Paint crisp, 800px-readable human eyes (warm-ivory sclera, hazel iris, black pupil, sky catchlight, eyelid folds),
  // recessed dark nostril openings, sculpted cheek light/shadow planes, nasolabial folds & weathered skin breakup directly on face albedo!
  actx.save();
  // 1) Organic weathered skin breakup & anatomical color zones (ruddy cheeks/nose, cool stubble jaw, warm forehead, soft skin mottling)
  const paintSoftEllipse = (cx, cy, rx, ry, col, rot = 0) => {
    actx.save();
    actx.translate(cx, cy);
    if (rot) actx.rotate(rot);
    const grd = actx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rx, ry));
    grd.addColorStop(0, col);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    actx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    actx.fillStyle = grd;
    actx.beginPath(); actx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2); actx.fill();
    actx.restore();
  };
  // Warm sunlit malar cheekbone planes (lit upper ridge) + ruddy capillary warmth on nose & cheeks
  // Cleanly soften the baked dark MPFB2 cheek soot smudge (especially left cheek y=775..835) with natural warm skin tone!
  paintSoftEllipse(212, 804, 28, 30, 'rgba(222,174,146,0.58)');
  paintSoftEllipse(212, 666, 26, 28, 'rgba(222,174,146,0.34)');
  paintSoftEllipse(189, 682, 18, 22, 'rgba(248,205,176,0.38)');
  paintSoftEllipse(189, 788, 18, 22, 'rgba(248,205,176,0.42)');
  paintSoftEllipse(193, 694, 16, 18, 'rgba(204,114,96,0.18)');
  paintSoftEllipse(193, 776, 16, 18, 'rgba(204,114,96,0.18)');
  paintSoftEllipse(195, 735, 10, 10, 'rgba(252,216,192,0.34)'); // sunlit nose tip highlight
  paintSoftEllipse(178, 735, 16, 5, 'rgba(248,214,190,0.28)');  // nose bridge highlight
  paintSoftEllipse(195, 721, 5, 6, 'rgba(246,206,182,0.30)');   // right alar wing highlight
  paintSoftEllipse(195, 749, 5, 6, 'rgba(246,206,182,0.30)');   // left alar wing highlight
  // Subtle natural sub-malar cheek contour & jaw planes (warm umber, never muddy grey!)
  paintSoftEllipse(224, 672, 18, 18, 'rgba(132,84,64,0.13)');
  paintSoftEllipse(224, 798, 18, 18, 'rgba(132,84,64,0.13)');
  paintSoftEllipse(145, 668, 16, 16, 'rgba(128,84,66,0.14)');    // right temple plane
  paintSoftEllipse(145, 802, 16, 16, 'rgba(128,84,66,0.14)');    // left temple plane
  paintSoftEllipse(248, 704, 16, 22, 'rgba(116,80,66,0.12)');     // right jaw warmth
  paintSoftEllipse(248, 766, 16, 22, 'rgba(116,80,66,0.12)');     // left jaw warmth
  paintSoftEllipse(253, 735, 11, 14, 'rgba(248,208,182,0.28)');  // sunlit chin plane
  // Bold expressive sculpted mouth with parted oral opening, plump sunlit lower-lip volume & warm character smile (kills straight line!)
  paintSoftEllipse(221.5, 735, 5.2, 14.8, 'rgba(166,92,80,0.94)');    // sculpted warm upper lip
  paintSoftEllipse(231.8, 735, 7.8, 15.8, 'rgba(214,132,116,0.97)');  // full plump lower lip pillow
  paintSoftEllipse(233.2, 735, 4.6, 11.4, 'rgba(252,208,186,0.92)');  // crisp sunlit lower-lip roll highlight (readable at proof distance!)
  paintSoftEllipse(219.5, 735, 2.8, 6.4,  'rgba(248,210,186,0.62)');  // cupid's-bow highlight
  // Deep labiomental chin cleft right under the lower lip so lower-lip volume pops in 3D!
  paintSoftEllipse(240.5, 735, 4.2, 13.5, 'rgba(92,50,38,0.52)');
  // Softly parted central mouth opening curving gently UP at corners (warm Parisian character smile, ZERO thin straight slit!)
  actx.fillStyle = 'rgba(64,24,20,0.84)';
  actx.beginPath();
  actx.moveTo(222.5, 721);
  actx.quadraticCurveTo(226.2, 735, 222.5, 749);
  actx.quadraticCurveTo(229.8, 735, 222.5, 721);
  actx.fill();
  for (const my of [720, 750]) {
    paintSoftEllipse(223.2, my, 4.2, 4.4, 'rgba(104,56,42,0.46)');
  }
  // Sculpted sunlit ear rims + warm concha shadow so ears read clearly at proof distance
  for (const ey of [616, 852]) {
    paintSoftEllipse(174, ey, 11, 13, 'rgba(232,184,158,0.55)');
    paintSoftEllipse(176, ey, 5.2, 6.8, 'rgba(112,68,52,0.48)');
  }
  // Soft feathered natural salt-and-pepper temple hair & sideburns (blended wisps, ZERO grid/hatch patch!)
  actx.lineCap = 'round';
  let hs = 194473;
  const hrnd = () => { hs = (hs * 16807) % 2147483647; return (hs & 0xffff) / 65536; };
  for (const [ty0, sgn] of [[634, -1], [836, 1]]) {
    paintSoftEllipse(142, ty0 + sgn * 8, 22, 13, 'rgba(54,48,44,0.46)');
    paintSoftEllipse(158, ty0 + sgn * 5, 16, 9,  'rgba(78,72,68,0.28)');
    for (let hi = 0; hi < 55; hi++) {
      const hx = 116 + hrnd() * 58;
      const hy = ty0 + sgn * (hrnd() * 20 - 3);
      const len = 6 + hrnd() * 10;
      const dy = sgn * (1.2 + hrnd() * 3.4);
      actx.strokeStyle = hrnd() < 0.34 ? `rgba(156,152,146,${(0.28 + hrnd() * 0.26).toFixed(2)})`
                                       : `rgba(46,40,36,${(0.32 + hrnd() * 0.30).toFixed(2)})`;
      actx.lineWidth = 0.8 + hrnd() * 0.8;
      actx.beginPath(); actx.moveTo(hx, hy); actx.quadraticCurveTo(hx + len * 0.5, hy + dy * 0.4, hx + len, hy + dy); actx.stroke();
    }
  }
  // Clean, natural matte human skin-zone color variation (NO orange-brown blotches! Soft rosy cheek warmth, subtle forehead warmth & light 5-o'clock jaw stubble)
  paintSoftEllipse(136, 735, 24, 46, 'rgba(236,204,174,0.14)'); // soft warm forehead tone
  paintSoftEllipse(189, 735, 16, 13, 'rgba(208,132,114,0.16)'); // gentle nose warmth
  paintSoftEllipse(248, 735, 22, 48, 'rgba(92,84,82,0.16)');    // subtle cool weathered 5-o'clock jaw shadow
  for (const [my, sgn] of [[719, -1], [751, 1]]) {
    paintSoftEllipse(227, my, 3.8, 4.2, 'rgba(118,74,58,0.18)');
  }
  // Natural healthy cheek blush & light eye-socket modeling (bright open eyes, never sunken or blotchy!)
  paintSoftEllipse(196, 686, 24, 26, 'rgba(204,126,108,0.18)'); // soft natural cheek blush (right)
  paintSoftEllipse(196, 784, 24, 26, 'rgba(204,126,108,0.18)'); // soft natural cheek blush (left)
  paintSoftEllipse(164, 706, 10, 14, 'rgba(128,88,72,0.06)');   // ultra-light orbital contour (never dark-ringed!)
  paintSoftEllipse(164, 764, 10, 14, 'rgba(128,88,72,0.06)');
  paintSoftEllipse(205, 735, 5.5, 10, 'rgba(110,68,52,0.22)');  // clean sub-nasal shadow
  // Refined subtle nasolabial smile folds & light crow's feet (natural mature character without muddy dark grooves)
  actx.lineCap = 'round';
  for (const [yStart, yEnd, sgn] of [[718, 702, -1], [752, 768, 1]]) {
    actx.strokeStyle = 'rgba(116,74,58,0.28)'; actx.lineWidth = 2.2;
    actx.beginPath(); actx.moveTo(198, yStart); actx.quadraticCurveTo(216, yStart + sgn * 9, 235, yEnd); actx.stroke();
    actx.strokeStyle = 'rgba(248,218,196,0.28)'; actx.lineWidth = 2.2;
    actx.beginPath(); actx.moveTo(196, yStart + sgn * 3.5); actx.quadraticCurveTo(214, yStart + sgn * 12, 233, yEnd + sgn * 3.5); actx.stroke();
  }
  actx.strokeStyle = 'rgba(126,86,68,0.24)'; actx.lineWidth = 1.4;
  for (const fx of [131, 141]) {
    actx.beginPath(); actx.moveTo(fx, 694); actx.quadraticCurveTo(fx - 1.5, 735, fx, 776); actx.stroke();
  }
  actx.strokeStyle = 'rgba(124,84,66,0.24)'; actx.lineWidth = 1.1;
  for (const [ey, sgn] of [[688, -1], [782, 1]]) {
    actx.beginPath(); actx.moveTo(165, ey); actx.lineTo(161, ey + sgn * 12); actx.stroke();
    actx.beginPath(); actx.moveTo(171, ey); actx.lineTo(174, ey + sgn * 12); actx.stroke();
  }
  let ms = 194405;
  const mrnd = () => { ms = (ms * 16807) % 2147483647; return (ms & 0xffff) / 65536; };
  // Ultra-fine matte dermal pore micro-grain & subtle jaw stubble ONLY (ZERO big orange-brown blotches!)
  for (let i = 0; i < 6400; i++) {
    const px = 118 + mrnd() * 150;
    const py = 636 + mrnd() * 198;
    if (px > 152 && px < 179 && ((py > 686 && py < 724) || (py > 746 && py < 784))) continue;
    if (px > 219 && px < 237 && py > 716 && py < 754) continue;
    const isJawStubble = px > 230 && px < 268 && py > 680 && py < 790 && mrnd() < 0.48;
    const rad = isJawStubble ? (0.45 + mrnd() * 0.45) : (0.42 + mrnd() * 0.48);
    if (isJawStubble) {
      actx.fillStyle = mrnd() < 0.25 ? `rgba(176,168,160,${(0.08 + mrnd() * 0.06).toFixed(3)})`
                                     : `rgba(74,62,56,${(0.08 + mrnd() * 0.07).toFixed(3)})`;
    } else if (mrnd() < 0.54) {
      actx.fillStyle = `rgba(138,94,74,${(0.045 + mrnd() * 0.048).toFixed(3)})`;
    } else if (mrnd() < 0.82) {
      actx.fillStyle = `rgba(244,218,196,${(0.036 + mrnd() * 0.038).toFixed(3)})`;
    } else {
      actx.fillStyle = `rgba(164,126,112,${(0.034 + mrnd() * 0.034).toFixed(3)})`;
    }
    actx.beginPath(); actx.arc(px, py, rad, 0, Math.PI * 2); actx.fill();
  }

  // 2) Cleanly defined recessed nostrils with warm inner shadow gradient, crisp fleshy alar rims & central columella (never flat dark smudges!)
  // Erase two tiny grey specks flanking the base of the nostrils in the source albedo with warm natural skin tone
  paintSoftEllipse(205.0, 720.0, 6.5, 5.5, 'rgba(218,174,148,0.88)');
  paintSoftEllipse(205.0, 750.0, 6.5, 5.5, 'rgba(218,174,148,0.88)');
  // Clean lit central nasal columella separating the two nostril openings
  paintSoftEllipse(201.5, 735, 3.8, 2.5, 'rgba(240,198,172,0.82)');
  for (const [ny, sgn] of [[727.5, -1], [742.5, 1]]) {
    // Subtle outer alar wing fold (light & crisp — no dark smudgy halo!)
    actx.strokeStyle = 'rgba(98,58,42,0.30)'; actx.lineWidth = 1.4;
    actx.beginPath(); actx.arc(196, ny + sgn * 3.2, 5.6, sgn < 0 ? Math.PI * 0.78 : -Math.PI * 0.22, sgn < 0 ? Math.PI * 1.62 : Math.PI * 0.62); actx.stroke();
    // Crisp sunlit fleshy nostril rim wrapping the outer/lower lip of the opening
    actx.strokeStyle = 'rgba(250,214,188,0.84)'; actx.lineWidth = 1.75;
    actx.beginPath(); actx.ellipse(201.0, ny + sgn * 0.5, 2.55, 3.95, sgn * 0.30, 0, Math.PI * 2); actx.stroke();
    // Defined teardrop nostril cavity with warm dark-umber inner wall gradient (deep core -> warm recessed wall)
    actx.save();
    actx.translate(201.5, ny);
    actx.rotate(sgn * 0.32);
    const nGrd = actx.createRadialGradient(-0.3, -sgn * 0.4, 0.3, 0, 0, 3.6);
    nGrd.addColorStop(0, 'rgba(22,9,6,0.97)');
    nGrd.addColorStop(0.55, 'rgba(54,24,16,0.92)');
    nGrd.addColorStop(1, 'rgba(118,68,50,0.52)');
    actx.fillStyle = nGrd;
    actx.beginPath(); actx.ellipse(0, 0, 1.95, 3.35, 0, 0, Math.PI * 2); actx.fill();
    // Crisp inner recess core
    actx.fillStyle = 'rgba(16,6,4,0.96)';
    actx.beginPath(); actx.ellipse(0.15, -sgn * 0.25, 1.20, 2.15, 0, 0, Math.PI * 2); actx.fill();
    actx.restore();
  }

  // 2b) Feathered skin-tone upper-lip hair-root & mustache-end stubble transition (strictly below nostrils!) + natural fuller masculine eyebrows
  {
    // Warm skin-matched soft transition wash under the 3D mustache (strictly below nostrils, NO grey nose-wing smudges!)
    paintSoftEllipse(216, 735, 9.5, 22, 'rgba(112,76,60,0.22)');
    // Feathered individual dark-brown hair roots & skin-tone stubble fading smoothly into upper lip and under mustache tips!
    actx.lineCap = 'round';
    for (let si = 0; si < 210; si++) {
      const side = si % 2 === 0 ? -1 : 1;
      const t = mrnd();
      const sy = 735 + side * (3 + t * 24) + (mrnd() - 0.5) * 3.0;
      const sx = 213.5 + t * 9.5 + (mrnd() - 0.5) * 5.0; // strictly on upper lip below nostrils (sx >= 211)!
      const alpha = (0.14 + (1.0 - t * 0.5) * 0.24).toFixed(2);
      actx.strokeStyle = `rgba(66,48,38,${alpha})`;
      actx.lineWidth = 0.7 + mrnd() * 0.7;
      actx.beginPath();
      actx.moveTo(sx, sy);
      actx.lineTo(sx + 2.2 + mrnd() * 2.0, sy + side * (1.8 + mrnd() * 2.4));
      actx.stroke();
    }
    // Fine skin-tone stubble dots directly beneath mustache ends & around mouth corners
    for (let di = 0; di < 150; di++) {
      const side = di % 2 === 0 ? -1 : 1;
      const dy = 735 + side * (14 + mrnd() * 20);
      const dx = 217 + mrnd() * 17;
      actx.fillStyle = mrnd() < 0.20 ? 'rgba(138,118,104,0.18)' : 'rgba(72,54,44,0.22)';
      actx.beginPath(); actx.arc(dx, dy, 0.55 + mrnd() * 0.65, 0, Math.PI * 2); actx.fill();
    }

    // Lowered, fuller, flatter symmetrical masculine eyebrows with dense layered warm dark-brown directional hairs!
    actx.lineCap = 'round';
    for (const [ey, sgn] of [[706, -1], [764, 1]]) {
      // Soft anatomical brow-bone shadow cushion anchoring eyebrows cleanly above eyes
      paintSoftEllipse(154.0, ey, 3.6, 15.0, 'rgba(96,68,52,0.20)');
      for (let bi = 0; bi < 76; bi++) {
        const bt = bi / 75;
        const row = (bi % 3) - 1; // 3 layered hair rows for fuller masculine brow thickness!
        const by = ey - sgn * 15.5 + sgn * bt * 30.5;
        // Deterministic symmetric low flat-arched brow contour (ZERO asymmetric high squiggle!)
        const arch = Math.pow(bt - 0.44, 2) * 5.2 - Math.sin(bt * Math.PI) * 1.1;
        const thickSpread = (1.0 - bt * 0.42) * 1.75;
        const bx = 152.8 + arch + row * thickSpread;
        const isWarm = bi % 5 === 0;
        actx.strokeStyle = isWarm ? 'rgba(84,64,50,0.72)' : 'rgba(42,30,22,0.86)';
        actx.lineWidth = (1.55 - bt * 0.45);
        actx.beginPath();
        actx.moveTo(bx, by);
        actx.lineTo(bx + 1.1 + bt * 0.9, by + sgn * 3.6);
        actx.stroke();
      }
    }
  }

  // 3) Natural mature male eyelids (subtle warm skin-tone modeling — NO bright white painted eyeshadow arcs!)
  for (const ey of [706, 764]) {
    paintSoftEllipse(161.5, ey, 8.5, 14.5, 'rgba(222,182,156,0.24)');
    paintSoftEllipse(174.0, ey, 7.0, 12.5, 'rgba(220,180,154,0.22)');
    // Subtle natural upper eyelid fold crease
    actx.strokeStyle = 'rgba(112,76,58,0.24)'; actx.lineWidth = 1.25;
    actx.beginPath(); actx.moveTo(157.0, ey - 13); actx.quadraticCurveTo(153.8, ey, 157.0, ey + 13); actx.stroke();
    // Soft warm skin lid plane (natural flesh tone, NOT bright cream makeup!)
    actx.strokeStyle = 'rgba(218,176,150,0.30)'; actx.lineWidth = 2.4;
    actx.beginPath(); actx.moveTo(160.2, ey - 12); actx.quadraticCurveTo(157.5, ey, 160.2, ey + 12); actx.stroke();
    // Delicate natural upper lash rim
    actx.strokeStyle = 'rgba(72,48,36,0.34)'; actx.lineWidth = 1.0;
    actx.beginPath(); actx.moveTo(165.4, ey - 9.0); actx.quadraticCurveTo(160.8, ey, 165.4, ey + 9.0); actx.stroke();
    actx.strokeStyle = 'rgba(216,176,152,0.28)'; actx.lineWidth = 1.8;
    actx.beginPath(); actx.moveTo(171.5, ey - 10); actx.quadraticCurveTo(176.2, ey, 171.5, ey + 10); actx.stroke();
  }

  // 3b) Derive EXACT 3D eyeball cornea apex UVs directly from LOD0 geometry (100% consistent parallel gaze on BOTH eyes — NEVER cross-eyed!)
  // Falls back to cluster scan only if tplScene lacks eyeball vertices.
  {
    const eyeTargets = [];
    if (tplScene) {
      tplScene.traverse((o) => {
        if (!o.isMesh || o.name !== 'LOD0' || !o.geometry?.attributes?.position || !o.geometry?.attributes?.uv) return;
        const pos = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
        for (const side of [-1, 1]) {
          let bestZ = -1e9, bestVi = -1;
          for (let vi = 0; vi < pos.count; vi++) {
            const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
            const uy = uv.getY(vi);
            if (vy > 1.55 && vy < 1.67 && vz > 0.05 && uy < 0.44 && vx * side > 0.008 && Math.abs(vx) < 0.065) {
              if (vz > bestZ) { bestZ = vz; bestVi = vi; }
            }
          }
          if (bestVi >= 0) {
            const ax = pos.getX(bestVi), ay = pos.getY(bestVi), az = pos.getZ(bestVi);
            const au = uv.getX(bestVi) * W, av = uv.getY(bestVi) * H;
            // Measure local UV tangent for world +X (character left) & +Y (up) so BOTH eyes share identical world-space gaze & catchlight!
            let uxSum = 0, vxSum = 0, xCnt = 0, uySum = 0, vySum = 0, yCnt = 0;
            for (let vi = 0; vi < pos.count; vi++) {
              const dx = pos.getX(vi) - ax, dy = pos.getY(vi) - ay, dz = pos.getZ(vi) - az;
              if (dx * dx + dy * dy + dz * dz > 0.011 * 0.011) continue;
              const du = uv.getX(vi) * W - au, dv = uv.getY(vi) * H - av;
              if (Math.abs(du) > 16 || Math.abs(dv) > 16) continue;
              if (dx > 0.0018) { uxSum += du; vxSum += dv; xCnt++; }
              if (dy > 0.0018) { uySum += du; vySum += dv; yCnt++; }
            }
            const xL = Math.hypot(uxSum, vxSum) || 1;
            const yL = Math.hypot(uySum, vySum) || 1;
            eyeTargets.push({
              ex: au, ey: av,
              tx: xCnt ? [uxSum / xL, vxSum / xL] : [1, 0],
              ty: yCnt ? [uySum / yL, vySum / yL] : [0, -1],
            });
          }
        }
      });
    }
    if (eyeTargets.length < 2) {
      const scanData = actx.getImageData(0, 0, W, H).data;
      const eyeClusters = [];
      for (let sy = 14; sy < 440; sy += 2) {
        for (let sx = 14; sx < W - 14; sx += 2) {
          const si = (sy * W + sx) * 4;
          const sr = scanData[si], sg = scanData[si + 1], sb = scanData[si + 2];
          if (sr < 72 && sg < 42 && sb < 38 && sr > sg + 6) {
            let scCnt = 0;
            for (const [dx, dy] of [[-7, 0], [7, 0], [0, -7], [0, 7], [-6, -6], [6, 6]]) {
              const ni = ((sy + dy) * W + (sx + dx)) * 4;
              const nr = scanData[ni], ng = scanData[ni + 1], nb = scanData[ni + 2];
              if (nr > 68 && nr < 200 && Math.max(nr, ng, nb) - Math.min(nr, ng, nb) < 22) scCnt++;
            }
            if (scCnt >= 4) {
              let merged = false;
              for (const c of eyeClusters) {
                if (Math.hypot(c.x / c.n - sx, c.y / c.n - sy) < 18) {
                  c.x += sx; c.y += sy; c.n++; merged = true; break;
                }
              }
              if (!merged) eyeClusters.push({ x: sx, y: sy, n: 1 });
            }
          }
        }
      }
      eyeTargets.length = 0;
      for (const c of eyeClusters) eyeTargets.push({ ex: c.x / c.n, ey: c.y / c.n, tx: [1, 0], ty: [0, -1] });
    }
    // Build exact 2D UV clip path from LOD0 eyeball triangles so bright sclera paint NEVER bleeds across UV seams onto adjacent coat/hem islands!
    let hasEyeClip = false;
    actx.save();
    if (tplScene) {
      actx.beginPath();
      tplScene.traverse((o) => {
        if (!o.isMesh || o.name !== 'LOD0' || !o.geometry?.attributes?.position || !o.geometry?.attributes?.uv || !o.geometry?.index) return;
        const pos = o.geometry.attributes.position, uv = o.geometry.attributes.uv, idx = o.geometry.index.array;
        const isEyeV = (vi) => {
          const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi), uy = uv.getY(vi);
          return vy > 1.55 && vy < 1.67 && vz > 0.05 && uy < 0.44 && Math.abs(vx) > 0.008 && Math.abs(vx) < 0.065;
        };
        for (let ti = 0; ti < idx.length; ti += 3) {
          const a = idx[ti], b = idx[ti + 1], c = idx[ti + 2];
          if (isEyeV(a) && isEyeV(b) && isEyeV(c)) {
            actx.moveTo(uv.getX(a) * W, uv.getY(a) * H);
            actx.lineTo(uv.getX(b) * W, uv.getY(b) * H);
            actx.lineTo(uv.getX(c) * W, uv.getY(c) * H);
            actx.closePath();
            hasEyeClip = true;
          }
        }
      });
      if (hasEyeClip) actx.clip();
    }
    for (const t of eyeTargets) {
      const { ex, ey, tx, ty } = t;
      // Clean bright warm-ivory sclera strictly clipped to eyeball UV triangles (ZERO bleed onto coat hem!)
      const scGrd = actx.createRadialGradient(ex, ey, 2.0, ex, ey, 11.5);
      scGrd.addColorStop(0, '#fffdf9');
      scGrd.addColorStop(0.65, '#f5eee4');
      scGrd.addColorStop(1, '#d8c8ba');
      actx.fillStyle = scGrd;
      actx.beginPath(); actx.arc(ex, ey, 11.5, 0, Math.PI * 2); actx.fill();
      // Crisp, mipmap-proof luminous blue-hazel iris (stays clearly blue-hazel at BOTH 05 & 2x!)
      actx.fillStyle = '#3b6478';
      actx.beginPath(); actx.arc(ex, ey, 5.55, 0, Math.PI * 2); actx.fill();
      const irGrd = actx.createRadialGradient(ex, ey, 1.2, ex, ey, 5.15);
      irGrd.addColorStop(0.00, '#f2c86e'); // warm golden-amber inner glow
      irGrd.addColorStop(0.36, '#96d6f0'); // bright luminous sky-blue-grey iris
      irGrd.addColorStop(0.80, '#62a4c2');
      irGrd.addColorStop(1.00, '#365c70');
      actx.fillStyle = irGrd;
      actx.beginPath(); actx.arc(ex, ey, 5.15, 0, Math.PI * 2); actx.fill();
      // Crisp dark pupil
      actx.fillStyle = '#06080a';
      actx.beginPath(); actx.arc(ex, ey, 1.45, 0, Math.PI * 2); actx.fill();
      // Bright unmistakable twin sunlit sky catchlights painted ON TOP on BOTH eyes!
      const cx1 = ex - tx[0] * 1.45 + ty[0] * 1.45, cy1 = ey - tx[1] * 1.45 + ty[1] * 1.45;
      const cx2 = ex + tx[0] * 1.65 - ty[0] * 1.35, cy2 = ey + tx[1] * 1.65 - ty[1] * 1.35;
      actx.fillStyle = '#ffffff';
      actx.beginPath(); actx.arc(cx1, cy1, 2.05, 0, Math.PI * 2); actx.fill();
      actx.fillStyle = 'rgba(255,253,246,0.94)';
      actx.beginPath(); actx.arc(cx2, cy2, 0.95, 0, Math.PI * 2); actx.fill();
    }
    actx.restore();
  }
  // 4) Clear ear helix rim highlight & dark concha recess
  for (const ey of [616, 852]) {
    paintSoftEllipse(175, ey, 6, 7, 'rgba(66,38,28,0.45)');
    actx.strokeStyle = 'rgba(245,204,178,0.42)'; actx.lineWidth = 2.4;
    actx.beginPath(); actx.arc(174, ey, 10, 0, Math.PI * 2); actx.stroke();
  }
  actx.restore();

  // Convert face heightfield to smooth tangent-space normal map & blend directly onto normal canvas
  const nData = nctx.getImageData(0, 0, W, H);
  const nd = nData.data;
  const aData = actx.getImageData(0, 0, W, H);
  const ad = aData.data;
  const strength = 1.35;
  for (let ly = 1; ly < fh - 1; ly++) {
    const gy = y0 + ly;
    for (let lx = 1; lx < fw - 1; lx++) {
      const gx = x0 + lx;
      const idx = (gy * W + gx) * 4;
      // Only sculpt actual skin pixels (skip dark atlas background)
      const r = ad[idx], g = ad[idx + 1], b = ad[idx + 2];
      if (r + g + b < 45) continue;
      // Leave painted eyeball interiors smooth glossy spheres (no noisy normal distortion over sclera/iris!)
      const inEye = gx >= 163 && gx <= 174 && ((gy >= 694 && gy <= 718) || (gy >= 752 && gy <= 776));
      if (inEye) continue;
      const row = ly * fw + lx;
      const dhdx = (hf[row + 1] - hf[row - 1]) * strength;
      const dhdy = (hf[row + fw] - hf[row - fw]) * strength;
      const nx = -dhdx;
      const ny = -dhdy;
      const nz = 1.0;
      const invL = 1 / Math.hypot(nx, ny, nz);
      nd[idx]     = Math.max(0, Math.min(255, Math.round((nx * invL * 0.5 + 0.5) * 255)));
      nd[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * invL * 0.5 + 0.5) * 255)));
      nd[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * invL * 0.5 + 0.5) * 255)));
    }
  }

  // 4. Add anatomical weathered hand/knuckle/finger-crevice shading (kills pale waxy blob hands!) AND subtle worsted wool weave onto cloth!
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Hand skin UV island (x: 40..540, y: 12..262): warm sun-weathered flesh tone + darker inter-finger crevices & knuckle definition!
      if (y >= 12 && y < 262 && x >= 40 && x < 540) {
        const idx = (y * W + x) * 4;
        const r = ad[idx], g = ad[idx + 1], b = ad[idx + 2];
        if (r > 120 && r - b > 20 && g > 78) {
          // Stronger warm weathered skin tone (eliminates pale blob hands!) + crisp finger-crevice & knuckle joint shading
          const fRidge = Math.sin(x * 0.34 + Math.sin(y * 0.16) * 1.2);
          const knuckle = Math.sin(y * 0.26);
          const crevice = fRidge < -0.55 ? 0.76 : (0.86 + fRidge * 0.08 + knuckle * 0.05);
          ad[idx]     = Math.max(0, Math.min(255, Math.round(r * crevice * 0.96)));
          ad[idx + 1] = Math.max(0, Math.min(255, Math.round(g * crevice * 0.87)));
          ad[idx + 2] = Math.max(0, Math.min(255, Math.round(b * crevice * 0.81)));
          const bx = (nd[idx] / 255 - 0.5) * 2.0 + Math.cos(x * 0.34) * 0.22;
          const by = (nd[idx + 1] / 255 - 0.5) * 2.0 + Math.cos(y * 0.26) * 0.18;
          const bz = Math.max(0.45, (nd[idx + 2] / 255 - 0.5) * 2.0);
          const inv = 1 / Math.hypot(bx, by, bz);
          nd[idx]     = Math.max(0, Math.min(255, Math.round((bx * inv * 0.5 + 0.5) * 255)));
          nd[idx + 1] = Math.max(0, Math.min(255, Math.round((by * inv * 0.5 + 0.5) * 255)));
          nd[idx + 2] = Math.max(0, Math.min(255, Math.round((bz * inv * 0.5 + 0.5) * 255)));
        }
        continue;
      }
      // Skip head UV island (x < 340, y > 450), hand + eyeball + temple-hair islands (y < 280 && x < 660), and 3D moustache islands
      if ((x < 340 && y > 450) || (y < 280 && x < 660) || (x >= 910 && y >= 730)) continue;
      const idx = (y * W + x) * 4;
      const r = ad[idx], g = ad[idx + 1], b = ad[idx + 2];
      if (r + g + b < 28) continue;
      // Skip warm skin islands elsewhere in atlas (r significantly warmer than b & high brightness)
      if (r > 135 && r - b > 38 && g > 85) continue;
      // (Do NOT overwrite x:875..968, y:460..630 — that island is civ_tram_driver's built-in grey LOD0 mustache, hidden below!)
      // Subtle tailored 1940s French worsted wool weave (fine 5px scale, gentle ±3% tonal variation — reads as suiting, NOT carpet!)
      const band = Math.floor(x / 5) % 2 === 0 ? 1 : -1;
      const phase = ((x * band + y) * 1.65);
      const twill = Math.sin(phase);
      const cross = Math.sin((x - y * band) * 1.35) * 0.45;
      const wv = twill * 0.60 + cross * 0.40;
      const bx = (nd[idx] / 255 - 0.5) * 2.0 + Math.cos(phase) * 0.08 * band;
      const by = (nd[idx + 1] / 255 - 0.5) * 2.0 + Math.cos(phase) * 0.08;
      const bz = Math.max(0.45, (nd[idx + 2] / 255 - 0.5) * 2.0);
      const inv = 1 / Math.hypot(bx, by, bz);
      nd[idx]     = Math.max(0, Math.min(255, Math.round((bx * inv * 0.5 + 0.5) * 255)));
      nd[idx + 1] = Math.max(0, Math.min(255, Math.round((by * inv * 0.5 + 0.5) * 255)));
      nd[idx + 2] = Math.max(0, Math.min(255, Math.round((bz * inv * 0.5 + 0.5) * 255)));
      const mul = 1.0 + wv * 0.030;
      ad[idx]     = Math.max(0, Math.min(255, Math.round(r * mul)));
      ad[idx + 1] = Math.max(0, Math.min(255, Math.round(g * mul)));
      ad[idx + 2] = Math.max(0, Math.min(255, Math.round(b * mul)));
    }
  }

  actx.putImageData(aData, 0, 0);
  nctx.putImageData(nData, 0, 0);

  const aTex = new THREE.CanvasTexture(ac);
  aTex.flipY = false; aTex.colorSpace = THREE.SRGBColorSpace; aTex.anisotropy = 8; aTex.needsUpdate = true;
  const nTex = new THREE.CanvasTexture(nc);
  nTex.flipY = false; nTex.colorSpace = THREE.NoColorSpace; nTex.anisotropy = 8; nTex.needsUpdate = true;
  return { albedo: aTex, normal: nTex };
}

/**
 * Art pass 1: Gilbert's crop hair (spec grey 0.58, a smooth shell over the skull) rendered as a near-white cap under
 * the Paris sun - a swim cap at close zoom. Re-tint only the hair shell's texels, salt-and-pepper: the shell is the
 * LOD0 component on the crown (bottom above 1.52 m, top over 1.70 m, under 0.2 m across, ~500 tris); its triangles are
 * rasterised into a UV mask (grown 2 px over the island margins) and the albedo under the mask darkened with fine
 * strand streaks. The moustache (its own component on the lip) keeps its grey. One atlas: every LOD follows.
 */
function greyGilbertHair(tpl, canvas) {
  let mesh = null;
  tpl.gltf.scene.traverse((o) => { if (o.isMesh && o.name === 'LOD0') mesh = o; });
  const geo = mesh?.geometry;
  if (!geo?.index || !geo.attributes.uv || typeof document === 'undefined') return;
  const P = geo.attributes.position, I = geo.index, UV = geo.attributes.uv, n = P.count;
  const key = new Map(), weld = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2000)},${Math.round(P.getY(i) * 2000)},${Math.round(P.getZ(i) * 2000)}`;
    let w = key.get(k); if (w === undefined) { w = key.size; key.set(k, w); } weld[i] = w;
  }
  const par = new Int32Array(key.size); for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const T = I.count / 3;
  for (let t = 0; t < T; t++) { const a = find(weld[I.getX(t * 3)]), b = find(weld[I.getX(t * 3 + 1)]), c = find(weld[I.getX(t * 3 + 2)]); par[b] = a; par[find(c)] = a; }
  const box = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(weld[i]); let bb = box.get(r);
    if (!bb) { bb = [1e9, 1e9, -1e9, -1e9, 0]; box.set(r, bb); }
    const x = P.getX(i), y = P.getY(i);
    if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
  }
  const hair = new Set([...box].filter(([, b]) => b[1] > 1.52 && b[3] > 1.70 && b[2] - b[0] < 0.2).map(([r]) => r));
  if (hair.size !== 1) return;
  const S = canvas.width;
  const mask = document.createElement('canvas'); mask.width = mask.height = S;
  const m = mask.getContext('2d');
  m.fillStyle = '#fff'; m.strokeStyle = '#fff'; m.lineWidth = 4; m.lineJoin = 'round';
  let u0 = S, v0 = S, u1 = 0, v1 = 0;
  for (let t = 0; t < T; t++) {
    if (!hair.has(find(weld[I.getX(t * 3)]))) continue;
    m.beginPath();
    for (let q = 0; q < 3; q++) {
      const v = I.getX(t * 3 + q); const x = UV.getX(v) * S, y = UV.getY(v) * S;
      if (q) m.lineTo(x, y); else m.moveTo(x, y);
      u0 = Math.min(u0, x); v0 = Math.min(v0, y); u1 = Math.max(u1, x); v1 = Math.max(v1, y);
    }
    m.closePath(); m.fill(); m.stroke();
  }
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = S;
  const g = tmp.getContext('2d');
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgb(150,146,142)'; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'source-over';
  let seed = 19440825;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 2600; i++) {   // fine strands: darker roots and a few white hairs
    const x = u0 + rnd() * (u1 - u0), y = v0 + rnd() * (v1 - v0), a = rnd() * Math.PI, l = 3 + rnd() * 7, dark = rnd() < 0.7;
    g.strokeStyle = dark ? `rgba(38,36,34,${0.18 + rnd() * 0.2})` : `rgba(220,218,212,${0.12 + rnd() * 0.15})`;
    g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0);
  canvas.getContext('2d').drawImage(tmp, 0, 0);
}

/**
 * Art pass 1, fix round: rasterise the LOD0 body triangles `pick(cx, cy, cz, clothAll)` (rest-pose centroid, all three
 * corners cloth by `_mask.y`) into the atlas at S x S: a coverage mask and, per texel, the body height and depth it
 * shows (so a repaint can follow the body, not the UV island). Returns null without LOD0 / uv.
 */
function rasterBodyTexels(tpl, S, pick) {
  let mesh = null;
  tpl.gltf.scene.traverse((o) => { if (o.isMesh && o.name === 'LOD0') mesh = o; });
  const geo = mesh?.geometry;
  if (!geo?.index || !geo.attributes.uv) return null;
  const P = geo.attributes.position, UV = geo.attributes.uv, M = geo.attributes._mask, I = geo.index;
  const mask = new Uint8Array(S * S), by = new Float32Array(S * S), bz = new Float32Array(S * S), bx = new Float32Array(S * S);
  let u0 = S, v0 = S, u1 = -1, v1 = -1, n = 0;
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2);
    const cloth = !!M && M.getY(a) > 0.05 && M.getY(b) > 0.05 && M.getY(c) > 0.05;
    if (!pick((P.getX(a) + P.getX(b) + P.getX(c)) / 3, (P.getY(a) + P.getY(b) + P.getY(c)) / 3, (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3, cloth)) continue;
    const ua = UV.getX(a) * S, va = UV.getY(a) * S, ub = UV.getX(b) * S, vb = UV.getY(b) * S, uc = UV.getX(c) * S, vc = UV.getY(c) * S;
    const den = (vb - vc) * (ua - uc) + (uc - ub) * (va - vc);
    if (Math.abs(den) < 1e-9) continue;
    const xa = Math.max(0, Math.floor(Math.min(ua, ub, uc) - 1)), xb = Math.min(S - 1, Math.ceil(Math.max(ua, ub, uc) + 1));
    const ya = Math.max(0, Math.floor(Math.min(va, vb, vc) - 1)), yb = Math.min(S - 1, Math.ceil(Math.max(va, vb, vc) + 1));
    for (let py = ya; py <= yb; py++) {
      for (let px = xa; px <= xb; px++) {
        const qx = px + 0.5, qy = py + 0.5;
        const l1 = ((vb - vc) * (qx - uc) + (uc - ub) * (qy - vc)) / den, l2 = ((vc - va) * (qx - uc) + (ua - uc) * (qy - vc)) / den, l3 = 1 - l1 - l2;
        if (l1 < -0.04 || l2 < -0.04 || l3 < -0.04) continue;   // (a hair over the edges: no seam left unpainted)
        const q = py * S + px;
        mask[q] = 1;
        by[q] = l1 * P.getY(a) + l2 * P.getY(b) + l3 * P.getY(c);
        bz[q] = l1 * P.getZ(a) + l2 * P.getZ(b) + l3 * P.getZ(c);
        bx[q] = l1 * P.getX(a) + l2 * P.getX(b) + l3 * P.getX(c);
        if (px < u0) u0 = px; if (px > u1) u1 = px; if (py < v0) v0 = py; if (py > v1) v1 = py; n++;
      }
    }
  }
  return n ? { mask, by, bz, bx, u0, v0, u1, v1 } : null;
}

/**
 * Art pass 1, fix round: the clerk's, the old man's and the worker's albedo carries the blanket's baked shade (pass 1
 * drops the blanket itself): the coat is a third darker over the shoulders and the upper back, down to a hard
 * horizontal line at mid-back, with stepped dark patches on the shoulders in front. Lift it in Paris's own albedo
 * copy: the line is found on the back (the largest drop of the median tone per centimetre of body height), the coat's
 * own tone is read just under it, and every coat-coloured texel above (front and back, sleeves included) is brought up
 * to that tone by its local mean (a small masked blur, so the weave stays), easing in over 4 cm under the line. The tie,
 * the shirt and anything lighter than the coat are left alone (colour / tone tests). Returns the line height or 0.
 */
function liftBlanketShade(id, tpl, canvas) {
  if (!/^prisoner_(clerk|oldman|worker)$/.test(id) || typeof document === 'undefined') return 0;
  const S = canvas.width;
  const R = rasterBodyTexels(tpl, S, (cx, cy, cz, cloth) => cloth && cy > 0.8 && cy < 1.62);
  if (!R) return 0;
  const { mask, by, bz, bx, u0, v0, u1, v1 } = R;
  const W = u1 - u0 + 1, H = v1 - v0 + 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(u0, v0, W, H), D = img.data;
  const lumAt = (q) => 0.299 * D[q * 4] + 0.587 * D[q * 4 + 1] + 0.114 * D[q * 4 + 2];
  // 1. the line: per 1 cm of height, the mean tone of the back's middle (|x| < 13 cm)
  const NB = 52, sum = new Float64Array(NB), cnt = new Uint32Array(NB);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = (v0 + y) * S + u0 + x;
    if (!mask[g] || bz[g] >= 0 || Math.abs(bx[g]) > 0.13) continue;
    const b = Math.floor((by[g] - 0.9) / 0.01);
    if (b < 0 || b >= NB) continue;
    sum[b] += lumAt(y * W + x); cnt[b]++;
  }
  const prof = Array.from(sum, (s, b) => (cnt[b] > 20 ? s / cnt[b] : NaN));
  let line = 0, drop = 0;
  for (let b = 4; b < NB - 4; b++) {
    const lo = (prof[b - 4] + prof[b - 3] + prof[b - 2]) / 3, hi = (prof[b + 2] + prof[b + 3] + prof[b + 4]) / 3;
    if (lo - hi > drop) { drop = lo - hi; line = 0.9 + b * 0.01; }
  }
  if (!(drop > 12)) return 0;
  // 2. the coat's own colour just under it
  let rr = 0, rg = 0, rb = 0, rn = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = (v0 + y) * S + u0 + x, q = (y * W + x) * 4;
    if (!mask[g] || bz[g] >= 0 || Math.abs(bx[g]) > 0.13 || by[g] < line - 0.13 || by[g] > line - 0.03) continue;
    rr += D[q]; rg += D[q + 1]; rb += D[q + 2]; rn++;
  }
  if (rn < 50) return 0;
  rr /= rn; rg /= rn; rb /= rn;
  const refL = 0.299 * rr + 0.587 * rg + 0.114 * rb, rs = rr + rg + rb;
  // 3. coat-coloured texels from 10 cm under the line up, their local mean tone (box blur x2 on tone and weight)
  const like = new Uint8Array(W * H), A = new Float32Array(W * H), Wt = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = (v0 + y) * S + u0 + x, i = y * W + x, q = i * 4;
    if (!mask[g] || by[g] < line - 0.10) continue;
    const s = D[q] + D[q + 1] + D[q + 2] || 1, L = lumAt(i);
    const dc = Math.abs(D[q] / s - rr / rs) + Math.abs(D[q + 1] / s - rg / rs) + Math.abs(D[q + 2] / s - rb / rs);
    if (dc > 0.12 || L > refL * 1.25) continue;
    like[i] = 1; A[i] = L; Wt[i] = 1;
  }
  const blur = (src) => {
    const tmp = new Float32Array(W * H), r = 2;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) { let acc = 0; for (let x = -r; x < W + r; x++) { if (x + r < W) acc += src[y * W + x + r]; if (x - r - 1 >= 0) acc -= src[y * W + x - r - 1]; if (x >= 0 && x < W) tmp[y * W + x] = acc; } }
      for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y < H + r; y++) { if (y + r < H) acc += tmp[(y + r) * W + x]; if (y - r - 1 >= 0) acc -= tmp[(y - r - 1) * W + x]; if (y >= 0 && y < H) src[y * W + x] = acc; } }
    }
  };
  blur(A); blur(Wt);
  for (let i = 0; i < W * H; i++) {
    if (!like[i]) continue;
    const g = (v0 + Math.floor(i / W)) * S + u0 + (i % W);
    const mean = A[i] / Math.max(1e-3, Wt[i]);
    const gain = Math.min(2.4, Math.max(1, refL / Math.max(1, mean)));
    let t = (by[g] - (line - 0.09)) / 0.04; t = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    const k = 1 + (gain - 1) * t;
    if (k <= 1.001) continue;
    const q = i * 4;
    D[q] = Math.min(255, D[q] * k); D[q + 1] = Math.min(255, D[q + 1] * k); D[q + 2] = Math.min(255, D[q + 2] * k);
  }
  ctx.putImageData(img, u0, v0);
  return line;
}

/**
 * Art pass 1, fix round: which cloth is the body's (dyed with the preset's colour, woven, folded) and which belongs to
 * the head (hair shells, eyebrows, moustaches: cloth-flagged too). It was guessed from the body height (under 1.49 m)
 * and, in the head's UV rectangle, under 1.40 m - but body islands are packed in that rectangle too (the tram driver's
 * left shoulder blade, collars), and they stayed undyed and unwoven: the pale crescent on his upper back. Now each
 * piece decides as a whole: a connected cloth shell (vertices welded across UV seams) that reaches below 1.38 m is
 * clothing (coat, shirt, trousers, waistcoat, scarf), one that stays above it is the head's. Per vertex in a
 * `_s6body` attribute (1 / 0) on every LOD of Paris's own template copies; meshes without it read 0 (not dyed).
 */
function flagBodyCloth(tpl) {
  tpl?.gltf?.scene?.traverse((o) => {
    const geo = o.isMesh ? o.geometry : null;
    if (!geo?.index || !geo.attributes._mask || geo.attributes._s6body) return;
    const P = geo.attributes.position, I = geo.index, n = P.count;
    const key = new Map(), weld = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const k = `${Math.round(P.getX(i) * 2000)},${Math.round(P.getY(i) * 2000)},${Math.round(P.getZ(i) * 2000)}`;
      let w = key.get(k); if (w === undefined) { w = key.size; key.set(k, w); } weld[i] = w;
    }
    const par = new Int32Array(key.size); for (let i = 0; i < par.length; i++) par[i] = i;
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < I.count; t += 3) { const a = find(weld[I.getX(t)]), b = find(weld[I.getX(t + 1)]), c = find(weld[I.getX(t + 2)]); par[b] = a; par[find(c)] = a; }
    const minY = new Float32Array(key.size).fill(1e9);
    for (let i = 0; i < n; i++) { const r = find(weld[i]); if (P.getY(i) < minY[r]) minY[r] = P.getY(i); }
    const body = new Float32Array(n);
    for (let i = 0; i < n; i++) body[i] = minY[find(weld[i])] < 1.38 ? 1 : 0;
    geo.setAttribute('_s6body', new THREE.BufferAttribute(body, 1));
  });
}

/** Upgrade a guest GLB template's body PBR textures to enhanced 1024px `hd/` sculpted-face & herringbone-wool maps. */
async function upgradeGuestHdTextures(id, tpl) {
  if (typeof Image === 'undefined' || !tpl?.gltf?.scene) return;
  const loader = new THREE.TextureLoader();
  const loadImg = (suffix) => new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = `${ASSET_BASE}hd/${id}_${suffix}.jpg`;
  });
  const loadTex = (suffix, srgb) => new Promise((res) => {
    loader.load(
      `${ASSET_BASE}hd/${id}_${suffix}.jpg`,
      (t) => {
        t.flipY = false;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 8;
        t.needsUpdate = true;
        res(t);
      },
      undefined,
      () => res(null),
    );
  });
  const [albedoImg, normalImg, orm] = await Promise.all([
    loadImg('albedo'),
    loadImg('normal'),
    loadTex('orm', false),
  ]);
  const { albedo, normal } = enhanceGuestFaceAndClothMaps(albedoImg, normalImg, tpl.gltf.scene);
  if (!albedo && !normal && !orm) return;
  if (id === 'gilbert' && albedo?.image) { greyGilbertHair(tpl, albedo.image); albedo.needsUpdate = true; }
  if (albedo?.image && liftBlanketShade(id, tpl, albedo.image)) albedo.needsUpdate = true;
  const touched = new Set();
  tpl.gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.material || o.name === 'LOD0_alpha') return;
    // Gently open & symmetrize LOD0 upper/lower eyelid margins so eyes read alert, open, and evenly matched (never touches eyeball UVs!)
    if (o.name === 'LOD0' && o.geometry?.attributes?.position && o.geometry?.attributes?.uv && !o.geometry.userData._lidsOpened) {
      o.geometry.userData._lidsOpened = true;
      const pos = o.geometry.attributes.position;
      const uv = o.geometry.attributes.uv;
      let rSum = 0, rCnt = 0, lSum = 0, lCnt = 0;
      for (let vi = 0; vi < pos.count; vi++) {
        const upx = uv.getX(vi) * 1024;
        const vpx = uv.getY(vi) * 1024;
        if (upx >= 161 && upx <= 168.5) {
          if (Math.abs(vpx - 706) < 10) { rSum += pos.getY(vi); rCnt++; }
          else if (Math.abs(vpx - 764) < 10) { lSum += pos.getY(vi); lCnt++; }
        }
      }
      const rMean = rCnt ? rSum / rCnt : 0;
      const lMean = lCnt ? lSum / lCnt : 0;
      const asym = (rCnt && lCnt) ? (lMean - rMean) : 0; // positive if right eye upper lid sits lower than left
      for (let vi = 0; vi < pos.count; vi++) {
        const upx = uv.getX(vi) * 1024;
        const vpx = uv.getY(vi) * 1024;
        if (upx < 155 || upx > 177 || vpx < 690 || vpx > 780) continue;
        const isR = Math.abs(vpx - 706) < 14;
        const isL = Math.abs(vpx - 764) < 14;
        if (!isR && !isL) continue;
        const ey = isR ? 706 : 764;
        const dv = (vpx - ey) / 9.5;
        const wV = Math.exp(-dv * dv);
        // Smooth upward lift on upper lid rim (u_px ~ 165.5) + slight downward ease on lower lid rim (u_px ~ 171.5)
        const duUp = (upx - 165.5) / 3.8;
        const duLo = (upx - 171.5) / 3.2;
        const wUp = Math.exp(-duUp * duUp) * wV;
        const wLo = Math.exp(-duLo * duLo) * wV;
        const symBias = isR ? (0.5 * asym + 0.00050) : (-0.5 * asym);
        const dy = (0.0058 + symBias) * wUp - 0.0022 * wLo;
        if (Math.abs(dy) > 1e-6) pos.setY(vi, pos.getY(vi) + dy);
      }
      // Completely retract EVERY vertex of the built-in LOD0 flat grey moustache mesh island (non-skin, non-oral on upper lip y:1.505..1.605, z>0.070)
      // deep inside the head (-45 mm Z) so ONLY our sculpted 3D chestnut-brown hair locks emerge cleanly from his upper-lip skin!
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        const uy = uv.getY(vi), ux = uv.getX(vi);
        const isFaceSkin = (ux < 0.35 && uy > 0.43);
        const isOralCavity = (ux > 0.71 && ux < 0.96 && uy > 0.41 && uy < 0.66);
        if (vy > 1.505 && vy < 1.605 && Math.abs(vx) < 0.080 && vz > 0.070 && !isFaceSkin && !isOralCavity) {
          pos.setZ(vi, vz - 0.045);
        }
      }
      // Gently sculpt LOD0 mouth geometry: plump lower-lip pillow forward (+4.2 mm Z) & lift mouth corners (+2.4 mm Y) for real parted warmth!
      for (let vi = 0; vi < pos.count; vi++) {
        const upx = uv.getX(vi) * 1024;
        const vpx = uv.getY(vi) * 1024;
        if (upx < 218 || upx > 240 || vpx < 714 || vpx > 756) continue;
        const dCenter = (vpx - 735) / 13.5;
        const wMouth = Math.exp(-dCenter * dCenter);
        // Plump lower lip forward & slightly open at center
        const dLow = (upx - 231.5) / 4.2;
        const wLow = Math.exp(-dLow * dLow) * wMouth;
        if (wLow > 0.05) {
          pos.setZ(vi, pos.getZ(vi) + 0.0042 * wLow);
          pos.setY(vi, pos.getY(vi) - 0.0014 * wLow);
        }
        // Lift mouth corners slightly upward for subtle warm character expression
        const dCor = Math.min(Math.abs(vpx - 720), Math.abs(vpx - 750)) / 5.5;
        const dCorU = (upx - 224.5) / 4.5;
        const wCor = Math.exp(-(dCor * dCor + dCorU * dCorU));
        if (wCor > 0.05) {
          pos.setY(vi, pos.getY(vi) + 0.0024 * wCor);
        }
      }
      pos.needsUpdate = true;
    }
    // Shape tailored coat waist + level & stabilize jacket bottom hem on civ_tram_driver LOD0 (kills straight tube & left-dipping hem!)
    if (id === 'civ_tram_driver' && o.name === 'LOD0' && o.geometry?.attributes?.position && o.geometry?.index && !o.geometry.userData._hemLeveled) {
      o.geometry.userData._hemLeveled = true;
      const pos = o.geometry.attributes.position;
      const idxArr = o.geometry.index.array;
      const skIdx = o.geometry.attributes.skinIndex;
      const skWt  = o.geometry.attributes.skinWeight;

      // 1) Clean continuous straight-tailored 1940s men's suit silhouette on LOD0 jacket + retract hidden under-cloth body skin so it NEVER pokes through the hip hem!
      const uvAttr = o.geometry.attributes.uv;
      const maskAttr = o.geometry.attributes._mask;
      const pelvisIdx = o.skeleton?.bones ? o.skeleton.bones.findIndex((b) => b.name === 'pelvis') : -1;
      const spine1Idx = o.skeleton?.bones ? o.skeleton.bones.findIndex((b) => b.name === 'spine_01') : -1;
      const hemBoneIdx = pelvisIdx >= 0 ? pelvisIdx : spine1Idx;
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        if (vy > 0.50 && vy < 1.38 && Math.abs(vx) < 0.255) {
          const ux = uvAttr ? uvAttr.getX(vi) : 0.5;
          const uy = uvAttr ? uvAttr.getY(vi) : 0.5;
          // In civ_tram_driver rest geometry, hands/forearms start strictly at |vx| >= 0.313 (never inside |vx| < 0.24!);
          // previously `isHandUV = (ux < 0.42 && uy < 0.26)` falsely skipped 46 front coat-hem vertices (u~0.08..0.19, v~0.19..0.24),
          // leaving them bound to thigh_r while neighbors snapped to pelvis and ripping a visible pinhole tear at the right-hip hem!
          const wWaist = Math.exp(-Math.pow((vy - 1.08) / 0.085, 2));
          const wHip   = Math.max(0, Math.min(1, (1.04 - vy) / 0.16)) * Math.max(0, Math.min(1, (vy - 0.72) / 0.12));
          let nx = vx * (1.0 - 0.08 * wWaist - 0.08 * wHip);
          let ny = vy;
          let nz = vz * (1.0 - 0.04 * wWaist - 0.06 * wHip);
          // Identify strictly jacket/coat skirt vertices (excludes trouser UVs ux:0.245..0.705, uy>=0.455; hands are already excluded by |vx| < 0.24!)
          const isTrouserUV = (ux >= 0.245 && ux <= 0.705 && uy >= 0.455);
          if (!isTrouserUV && Math.abs(vx) < 0.24 && vy > 0.54 && vy < 0.93) {
            const wHem = Math.max(0, Math.min(1, (0.93 - vy) / 0.12));
            if (ny < 0.848) ny = 0.848 + (ny - 0.848) * 0.06;
            if (Math.abs(nx) > 0.162) nx = Math.sign(nx) * (0.162 + (Math.abs(nx) - 0.162) * 0.16);
            nx *= (1.0 - 0.060 * wHem);
            nz *= (1.0 - 0.055 * wHem);
            // Bind ALL lower coat hem vertices (including the 46 front-right u~0.08..0.19 vertices!) uniformly to pelvis so ZERO tear or pinhole opens during walk stride!
            if (hemBoneIdx >= 0 && skIdx && skWt && vy < 0.915) {
              skIdx.setXYZW(vi, hemBoneIdx, 0, 0, 0);
              skWt.setXYZW(vi, 1, 0, 0, 0);
            }
          }
          pos.setXYZ(vi, nx, ny, nz);
        }
      }
      if (skIdx) skIdx.needsUpdate = true;
      if (skWt) skWt.needsUpdate = true;
      pos.needsUpdate = true;
    }
    const m = o.material;
    if (touched.has(m)) return;
    if (m.alphaTest > 0 || m.transparent) return;
    touched.add(m);
    if (albedo && m.map) { m.map = albedo; }
    if (normal && m.normalMap) {
      m.normalMap = normal;
      if (m.normalScale) m.normalScale.set(1.55, 1.55);
      else m.normalScale = new THREE.Vector2(1.55, 1.55);
    }
    if (orm) {
      if (m.roughnessMap) m.roughnessMap = orm;
      if (m.metalnessMap) m.metalnessMap = orm;
      if (m.aoMap) m.aoMap = orm;
    }
    // Natural matte skin & worsted wool roughness (kills waxy plastic sheen on close-up face!)
    m.roughness = Math.max(m.roughness ?? 0.85, 0.92);
    m.needsUpdate = true;
  });
}

/**
 * Art pass 1: the M18 prisoner templates (clerk, old man, worker) wear a check wool blanket over the shoulders (guest kit 'blanket', ~900 tris
 * baked into the one atlas mesh). On Paris pedestrians it read as a flat plaid patch slung over one shoulder and the
 * upper back. The blanket is its own closed shell, so each LOD drops it: connected components (vertices welded by
 * position across UV seams), the blanket = the shoulder-wide component between the belt and the neck (0.56-0.72 m
 * across, bottom above 0.95 m, top under 1.6 m), wider than a waistcoat (0.5 m) and narrower than a jacket with its
 * sleeves (~1 m). These templates are m15's own copies (loadCharacter does not cache), so M18 keeps its blankets.
 */
function stripPrisonerBlanket(id, tpl) {
  // (the farmhand keeps his: under it his pale shirt carries the blanket's baked occlusion and dirt as dark camouflage-like
  // blotches, worse than the shawl itself)
  if (!/^prisoner_(clerk|oldman|worker)$/.test(id) || !tpl?.gltf?.scene) return 0;
  let dropped = 0;
  tpl.gltf.scene.traverse((o) => {
    if (!o.isMesh || !/^LOD[0-2]$/.test(o.name) || !o.geometry?.index) return;
    const geo = o.geometry, P = geo.attributes.position, I = geo.index, n = P.count;
    const key = new Map(), weld = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const k = `${Math.round(P.getX(i) * 2000)},${Math.round(P.getY(i) * 2000)},${Math.round(P.getZ(i) * 2000)}`;
      let w = key.get(k); if (w === undefined) { w = key.size; key.set(k, w); } weld[i] = w;
    }
    const par = new Int32Array(key.size); for (let i = 0; i < par.length; i++) par[i] = i;
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const T = I.count / 3;
    for (let t = 0; t < T; t++) {
      const a = find(weld[I.getX(t * 3)]), b = find(weld[I.getX(t * 3 + 1)]), c = find(weld[I.getX(t * 3 + 2)]);
      par[b] = a; par[find(c)] = a;
    }
    const box = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(weld[i]); let bb = box.get(r);
      if (!bb) { bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; box.set(r, bb); }
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (z < bb[2]) bb[2] = z;
      if (x > bb[3]) bb[3] = x; if (y > bb[4]) bb[4] = y; if (z > bb[5]) bb[5] = z;
    }
    const isBlanket = new Set();
    for (const [r, bb] of box) {
      const w = bb[3] - bb[0];
      if (w > 0.56 && w < 0.72 && bb[1] > 0.95 && bb[4] < 1.6 && bb[4] - bb[1] > 0.25 && bb[5] - bb[2] < 0.32) isBlanket.add(r);
    }
    if (isBlanket.size !== 1) return;   // not found unambiguously: leave the mesh as built
    const keep = [];
    for (let t = 0; t < T; t++) {
      if (isBlanket.has(find(weld[I.getX(t * 3)]))) { dropped++; continue; }
      keep.push(I.getX(t * 3), I.getX(t * 3 + 1), I.getX(t * 3 + 2));
    }
    geo.setIndex(keep);
    geo.clearGroups();
  });
  return dropped;
}

async function loadParisCivilianAssets() {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = (async () => {
      const [lib, ...tplList] = await Promise.all([
        loadGuestLib(),
        ...ARCHETYPES.map((id) => loadCharacter(`${ASSET_BASE}${id}.glb`)),
      ]);
      const tpls = {};
      ARCHETYPES.forEach((id, i) => { tpls[id] = tplList[i]; });
      ARCHETYPES.forEach((id) => stripPrisonerBlanket(id, tpls[id]));
      ARCHETYPES.forEach((id) => flagBodyCloth(tpls[id]));
      await Promise.all(ARCHETYPES.map((id) => upgradeGuestHdTextures(id, tpls[id])));
      const beretBaked = bakeHeadgearToHeadBone(tpls.prisoner_oldman);
      return { lib, tpls, beretBaked };
    })().catch((err) => {
      cachedAssetsPromise = null;
      throw err;
    });
  }
  return cachedAssetsPromise;
}

/**
 * Create a shared skin-preserving 1944 Parisian cloth-weave & sculpted-skin PBR material reusing the exact same GPU maps.
 * Modulates ONLY vertices where `_mask.y > 0.05` for tactile woven wool/herringbone twill + dye tint,
 * while preserving crisp directional nose/cheek/brow shadow modeling and natural skin roughness on `_mask.x`.
 */
function makeClothVariantMaterial(baseMat, tintHex, mixAmt, satMul = 1.0, heroEyes = false) {
  const mat = baseMat.clone();
  const hasTint = tintHex != null && mixAmt > 0.001;
  const c = new THREE.Color(hasTint ? tintHex : 0xffffff);
  if (mat.normalScale) mat.normalScale.set(1.75, 1.75);
  else mat.normalScale = new THREE.Vector2(1.75, 1.75);
  mat.userData = { ...(baseMat.userData || {}), s6patched: true };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.s6Wrap = { value: 0.06 };
    sh.uniforms.s6Sheen = { value: 0.30 };
    sh.uniforms.s6ClothTint = { value: c };
    sh.uniforms.s6ClothMix = { value: hasTint ? mixAmt : 0.0 };
    sh.uniforms.s6SatMul = { value: satMul };
    // (art pass 1) the eyeball disks below are UV spots of the civ_tram_driver atlas only: on the other templates the same
    // UVs fall on clothing and drew a glossy, brightened oval (Gilbert's back); a uniform, so one program for all
    sh.uniforms.s6HeroEyes = { value: heroEyes ? 1.0 : 0.0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _mask;\nattribute float _s6body;\nvarying vec2 vS6Mask;\nvarying vec2 vParisUv;\nvarying vec3 vBodyPos;\nvarying float vS6Body;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS6Mask = _mask.xy;\nvParisUv = uv;\nvBodyPos = position;\nvS6Body = _s6body;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float s6Wrap; uniform float s6Sheen; uniform vec3 s6ClothTint; uniform float s6ClothMix; uniform float s6SatMul; uniform float s6HeroEyes;
        varying vec2 vS6Mask; varying vec2 vParisUv; varying vec3 vBodyPos; varying float vS6Body;
        float s6Hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float s6PoreNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(s6Hash2(i), s6Hash2(i + vec2(1.0, 0.0)), u.x),
            mix(s6Hash2(i + vec2(0.0, 1.0)), s6Hash2(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (vS6Mask.x > 0.25 && !(vParisUv.y < 0.27 && vParisUv.x < 0.55)) {
          // Fine matte dermal pore grain without blotchy orange patches (kills waxy/plasticky skin at 2x!)
          float pFine = s6PoreNoise(vParisUv * 780.0) * 0.62 + s6PoreNoise(vParisUv * 1560.0) * 0.38;
          float pMed  = s6PoreNoise(vParisUv * 290.0);
          float poreDip = smoothstep(0.24, 0.68, pFine);
          float skinTone = 0.972 + poreDip * 0.038 + (pMed - 0.5) * 0.024;
          diffuseColor.rgb *= mix(1.0, skinTone, vS6Mask.x * 0.85);
        }
        // (art pass 1, fix round: the body's clothing by its own flag - flagBodyCloth: a whole cloth shell that reaches
        // below 1.38 m - instead of a height limit and the head's UV rectangle, which left the tram driver's left
        // shoulder blade undyed and unwoven, a pale crescent on his back)
        if (vS6Mask.y > 0.05 && vS6Body > 0.5) {
          if (s6ClothMix > 0.001) {
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 dyed = s6ClothTint * (0.30 + lum * 1.52);
            vec3 mixed = mix(diffuseColor.rgb, dyed, s6ClothMix * vS6Mask.y);
            float ml = dot(mixed, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb = mix(vec3(ml), mixed, s6SatMul);
          }
          // Subtle tailored French worsted wool grain (gentle suiting scale, excluded from head/hair UV island!)
          float hBand = mod(floor(vParisUv.x * 165.0), 2.0) * 2.0 - 1.0;
          float twill = sin((vParisUv.x * hBand + vParisUv.y) * 720.0);
          float crossW = sin((vParisUv.x - vParisUv.y * hBand) * 610.0);
          float weave = (twill * 0.60 + crossW * 0.40) * 0.032;
          // Natural worn-wool suit drape folds & tension creases (button pull, waist dart, elbow bend, lower coat drape — kills smooth plastic torso!)
          float inTorso = smoothstep(0.84, 0.90, vBodyPos.y) * smoothstep(1.48, 1.38, vBodyPos.y) * smoothstep(0.26, 0.18, abs(vBodyPos.x));
          float btnDx = abs(vBodyPos.x), btnDy = vBodyPos.y - 1.13;
          float pullAng = atan(btnDy, btnDx + 0.025);
          float btnPull = sin(pullAng * 10.0 + vBodyPos.y * 18.0) * exp(-length(vec2(btnDx * 5.2, btnDy * 7.0))) * 0.11;
          // Crisp vertical tailored front waist-dart seam shadow & subtle highlight flanking torso centerline
          float dartDist = abs(abs(vBodyPos.x) - 0.098);
          float dartMask = smoothstep(0.016, 0.002, dartDist) * smoothstep(0.95, 1.02, vBodyPos.y) * smoothstep(1.30, 1.22, vBodyPos.y) * smoothstep(0.02, 0.08, vBodyPos.z);
          // Subtle waist horizontal shadow contour & lower jacket vertical hanging folds
          float waistBand = exp(-pow((vBodyPos.y - 1.075) / 0.024, 2.0)) * 0.095;
          float skirtDrape = sin(vBodyPos.x * 46.0 + sin(vBodyPos.y * 14.0) * 1.4) * smoothstep(1.06, 0.92, vBodyPos.y) * 0.075;
          // Sleeve elbow-bend creases on outer arms (|x| > 0.18, y ~ 1.04..1.28)
          float inArm = smoothstep(0.17, 0.22, abs(vBodyPos.x)) * smoothstep(0.94, 1.04, vBodyPos.y) * smoothstep(1.34, 1.24, vBodyPos.y);
          float armCrease = sin(vBodyPos.y * 62.0 + vBodyPos.z * 28.0) * inArm * 0.085;
          float foldShade = (btnPull + skirtDrape - waistBand - dartMask * 0.18) * inTorso + armCrease;
          diffuseColor.rgb *= (1.0 + (weave + foldShade) * vS6Mask.y);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // (fix round: the eye disks' 0.022 UV radius reaches past the left eye into the coat's back island packed next to
        // it - those coat texels were made glossy and lit up: the pale crescent on his upper back. Only the head, never cloth)
        bool isEyeballUv = s6HeroEyes > 0.5 && vS6Mask.y < 0.05 && vBodyPos.y > 1.45 && (length(vParisUv - vec2(0.297, 0.195)) < 0.022 || length(vParisUv - vec2(0.471, 0.232)) < 0.022);
        if (isEyeballUv) {
          roughnessFactor = 0.12; // wet glossy living cornea strictly on the 2 eyeball disks!
        } else if (vS6Mask.x > 0.25) {
          // Strictly matte natural human skin on face & hands (kills plasticky sheen at 2x!)
          float pRoughFine = s6PoreNoise(vParisUv * 780.0) * 0.60 + s6PoreNoise(vParisUv * 1560.0) * 0.40;
          float skinRough  = clamp(0.89 + (0.5 - pRoughFine) * 0.12, 0.84, 0.97);
          roughnessFactor  = mix(roughnessFactor, skinRough, vS6Mask.x * 0.94);
        } else if (vS6Mask.y > 0.05) {
          float hBandR = mod(floor(vParisUv.x * 165.0), 2.0) * 2.0 - 1.0;
          float wRough = sin((vParisUv.x * hBandR + vParisUv.y) * 720.0) * 0.05;
          roughnessFactor = mix(roughnessFactor, clamp(0.88 + wRough, 0.78, 0.98), vS6Mask.y * 0.65);
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if (s6HeroEyes > 0.5 && vS6Mask.y < 0.05 && vBodyPos.y > 1.45 && (length(vParisUv - vec2(0.297, 0.195)) < 0.022 || length(vParisUv - vec2(0.471, 0.232)) < 0.022)) {
          // Lift ONLY the 2 eyeball disks out of brow shadow so luminous blue-hazel iris & crisp catchlight sparkle cleanly!
          float eyeLum = dot(diffuseColor.rgb, vec3(0.333));
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (0.55 + smoothstep(0.70, 0.92, eyeLum) * 0.75);
        } else if (vS6Mask.x > 0.25) {
          // Balanced sculptural skin lighting: clear directional nose/cheek/socket modeling WITHOUT blowing out sunlit mid-distance faces (Shot 10!)
          reflectedLight.indirectDiffuse *= mix(1.0, 0.72, vS6Mask.x);
          reflectedLight.directDiffuse *= mix(1.0, 1.04, vS6Mask.x);
        }
        if (vS6Mask.y > 0.10) {
          // Gentle street-shadow bounce lift on wool coats so shadowed pedestrians (Shot 10) keep full silhouette & cloth detail!
          reflectedLight.indirectDiffuse *= mix(1.0, 1.52, vS6Mask.y);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.10, 0.11, 0.13) * vS6Mask.y;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 V = normalize(vViewPosition);
          float fres = pow(1.0 - saturate(dot(normal, V)), 2.6);
          outgoingLight += vS6Mask.x * s6Wrap * diffuseColor.rgb * vec3(0.50, 0.17, 0.11) * (0.10 + 0.90 * fres);
          // Crisp sky-bounce cloth rim light so dark coats in street shadow read with clear 3D form!
          outgoingLight += vS6Mask.y * (s6Sheen * 1.15 * fres) * (diffuseColor.rgb * 0.95 + vec3(0.11, 0.125, 0.145));
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 's6shade_paris_civ_v8';
  return mat;
}

/**
 * Mount photorealistic MPFB2 walking Parisian civilians and seated Seine anglers onto `parentGroup`,
 * build verified collision-free street/quay/park/bridge routes, and wire smooth deterministic updates.
 */
export async function buildParisRealCivilians(
  world,
  parentGroup,
  civSpots,
  anglerSpots,
  { woodOakMat, wickerMat, rodMat },
) {
  const { lib, tpls, beretBaked } = await loadParisCivilianAssets();
  if (!world?.scene || world.disposed) return;

  // Shared 1944 Parisian tailoring materials & geometries (collars, notched herringbone wool lapels, striped shirt & silk necktie — kills jagged chest-V artifact!)
  const makeTailorCanvasTex = (kind, baseHex = 0x3b4a5e) => {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    const ctx = cv.getContext('2d');
    if (kind === 'shirt') {
      // Crisp smooth off-white 1940s French cotton poplin shirt (ultra-fine weave, ZERO ruffled vertical bib stripes!)
      ctx.fillStyle = '#efe9dd'; ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = 'rgba(130,122,110,0.045)';
      for (let y = 0; y < 256; y += 3) ctx.fillRect(0, y, 256, 1);
      for (let x = 0; x < 256; x += 3) ctx.fillRect(x, 0, 1, 256);
    } else if (kind === 'tie') {
      // Classic 1940s Parisian solid deep burgundy-wine silk twill (subtle woven silk texture & sheen — ZERO bold cartoon stripes!)
      ctx.fillStyle = '#48181f'; ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(116,44,54,0.22)'; ctx.lineWidth = 1.5;
      for (let i = -256; i < 512; i += 5) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(24,6,10,0.24)'; ctx.lineWidth = 1.5;
      for (let i = -254; i < 512; i += 5) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
      }
    } else {
      const col = new THREE.Color(baseHex);
      ctx.fillStyle = `#${col.getHexString()}`; ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 2) {
        for (let x = 0; x < 256; x += 2) {
          const band = Math.floor(x / 8) % 2 === 0 ? 1 : -1;
          const v = Math.sin((x * band + y) * 0.95);
          ctx.fillStyle = v > 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  };
  const shirtMat = new THREE.MeshStandardMaterial({ map: makeTailorCanvasTex('shirt'), roughness: 0.88, side: THREE.DoubleSide, name: 'paris:civ_shirt' });
  const tieMat   = new THREE.MeshStandardMaterial({ map: makeTailorCanvasTex('tie'), roughness: 0.56, metalness: 0.05, name: 'paris:civ_tie' });
  const btnMat   = new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.34, metalness: 0.16, name: 'paris:civ_button' });
  const seamMat  = new THREE.MeshStandardMaterial({ color: 0x12161e, roughness: 0.94, side: THREE.DoubleSide, name: 'paris:civ_seam' });
  const lapelMatCache = new Map();
  const wingMatCache = new Map();
  const getWingMat = (m) => {
    if (!wingMatCache.has(m)) { const w = m.clone(); w.side = THREE.FrontSide; w.name = `${m.name}_front`; wingMatCache.set(m, w); }
    return wingMatCache.get(m);
  };
  const getLapelMat = (hex) => {
    const base = new THREE.Color(hex ?? 0x2b3648).multiplyScalar(0.32);
    const key = base.getHex();
    if (lapelMatCache.has(key)) return lapelMatCache.get(key);
    const t = makeTailorCanvasTex('wool', key);
    const m = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 0.005, roughness: 0.90, side: THREE.DoubleSide, name: `paris:civ_lapel_${key}` });
    lapelMatCache.set(key, m);
    return m;
  };
  // Measure EXACT front torso surface zSurf(x, y) in spine_03 bind-local space AND exact eye cornea apexes, upper-lip & crown coords in Head local space!
  const chestPts = [];
  let headLipY = -0.022, headLipZ = 0.114, headCrownY = 0.155, headCrownZ = -0.005;
  // Exact verified Head-bone local cornea centers seated 100% centered on BOTH eyeballs!
  const eyePosR = new THREE.Vector3(-0.0295, 0.0432, 0.1045);
  const eyePosL = new THREE.Vector3( 0.0320, 0.0432, 0.1045);
  if (tpls.civ_tram_driver?.scene) {
    const sc = tpls.civ_tram_driver.scene;
    sc.updateMatrixWorld(true);
    let spineBone = null, headBone = null;
    sc.traverse((o) => {
      if (o.isBone && o.name === 'spine_03') spineBone = o;
      if (o.isBone && o.name === 'Head') headBone = o;
    });
    if (spineBone) {
      const invSpine = new THREE.Matrix4().copy(spineBone.matrixWorld).invert();
      const vTmp = new THREE.Vector3();
      sc.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        const p = o.geometry.attributes.position;
        const mToSpine = new THREE.Matrix4().multiplyMatrices(invSpine, o.matrixWorld);
        for (let i = 0; i < p.count; i++) {
          vTmp.fromBufferAttribute(p, i).applyMatrix4(mToSpine);
          if (Math.abs(vTmp.x) < 0.24 && vTmp.y > -0.28 && vTmp.y < 0.34 && vTmp.z > 0.03) {
            chestPts.push(vTmp.x, vTmp.y, vTmp.z);
          }
        }
      });
    }
    if (headBone) {
      const invHead = new THREE.Matrix4().copy(headBone.matrixWorld).invert();
      const vTmp = new THREE.Vector3();
      let lySum = 0, lzSum = 0, lCnt = 0, maxY = -1e9, cZ = 0;
      let erX = 0, erY = 0, erZ = 0, erN = 0;
      let elX = 0, elY = 0, elZ = 0, elN = 0;
      sc.traverse((o) => {
        if (!o.isMesh || o.name !== 'LOD0' || !o.geometry?.attributes?.position || !o.geometry?.attributes?.uv) return;
        const p = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
        const mToHead = new THREE.Matrix4().multiplyMatrices(invHead, o.matrixWorld);
        for (let i = 0; i < p.count; i++) {
          const upx = uv.getX(i) * 1024, vpx = uv.getY(i) * 1024;
          vTmp.fromBufferAttribute(p, i).applyMatrix4(mToHead);
          if (upx >= 209 && upx <= 220 && vpx >= 726 && vpx <= 744) {
            lySum += vTmp.y; lzSum += vTmp.z; lCnt++;
          }
          if (upx < 340 && vpx > 450 && vTmp.y > maxY) { maxY = vTmp.y; cZ = vTmp.z; }
          // Sub-millimeter exact 3D eye-aperture center measured directly from the upper/lower eyelid ring UVs!
          if (upx >= 162 && upx <= 174) {
            if (Math.abs(vpx - 706) < 9) { erX += vTmp.x; erY += vTmp.y; erZ += vTmp.z; erN++; }
            else if (Math.abs(vpx - 764) < 9) { elX += vTmp.x; elY += vTmp.y; elZ += vTmp.z; elN++; }
          }
        }
      });
      if (lCnt >= 2) { headLipY = lySum / lCnt; headLipZ = lzSum / lCnt; }
      if (maxY > 0.05) { headCrownY = maxY; headCrownZ = cZ; }
      if (erN >= 4) eyePosR.set(erX / erN, erY / erN, erZ / erN);
      if (elN >= 4) eyePosL.set(elX / elN, elY / elN, elZ / elN);
    }
  }
  const chestZ = (x, y, fallback = 0.185) => {
    let best = -1e9, nearZ = fallback, bestD2 = 1e9;
    for (let i = 0; i < chestPts.length; i += 3) {
      const dx = chestPts[i] - x, dy = chestPts[i + 1] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.042 * 0.042 && chestPts[i + 2] > best) best = chestPts[i + 2];
      if (d2 < bestD2) { bestD2 = d2; nearZ = chestPts[i + 2]; }
    }
    return best > -1e8 ? best : nearZ;
  };
  const collarRingGeo = new THREE.CylinderGeometry(0.064, 0.082, 0.060, 18, 1, true);
  // Subtle recessed interior throat plug strictly narrower than real textured LOD0 neck (NEVER sticks out as a separate flesh tube!)
  // (art pass 1: seen from behind, the closed throat plug showed as a flat skin-coloured card on the nape and the collar
  // stand's back half as a dark square below it — the throat plug is now its front half only, the stand only its two
  // sides beside the lapels; the base mesh's own collar already closes the back of the neck)
  const neckBridgeGeo = new THREE.CylinderGeometry(0.044, 0.050, 0.072, 14, 1, true, -Math.PI * 0.5, Math.PI);
  const jacketStandGeo = (() => {
    const a = new THREE.CylinderGeometry(0.080, 0.100, 0.056, 8, 1, true, Math.PI * 0.22, Math.PI * 0.34);
    const b = new THREE.CylinderGeometry(0.080, 0.100, 0.056, 8, 1, true, Math.PI * 1.44, Math.PI * 0.34);
    const pa = a.attributes, pb = b.attributes, na = pa.position.count;
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) {
      const A = pa[k].array, B = pb[k].array, out = new Float32Array(A.length + B.length);
      out.set(A); out.set(B, A.length);
      geo.setAttribute(k, new THREE.BufferAttribute(out, pa[k].itemSize));
    }
    geo.setIndex([...a.index.array, ...Array.from(b.index.array, (i) => i + na)]);
    a.dispose(); b.dispose();
    return geo;
  })();
  const makeNeckGradTex = () => {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0.0, '#78533f'); // soft under-jaw shadow
    gr.addColorStop(0.45, '#9e745b'); // natural shaded MPFB2 neck skin
    gr.addColorStop(1.0, '#724f3c'); // soft shirt-collar shadow
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const neckSkinMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: makeNeckGradTex(), roughness: 0.96, metalness: 0.0, name: 'paris:civ_neck_bridge',
  });
  // Surface-conformed flush tailored hip pocket flap hugging EXACT chestZ(x, y) across 5 sampled points (ZERO floating/sticking out!)
  const makeConformedPocketGeo = (sgn, yTop, yBot, zPad) => {
    const xs = [0.044, 0.062, 0.080, 0.098, 0.114].map((v) => sgn * v);
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const zt = chestZ(x, yTop, 0.172) + zPad;
      const zb = chestZ(x, yBot, 0.170) + zPad;
      positions.push(x, yTop, zt, x, yBot, zb);
      uvs.push(i / (xs.length - 1), 0, i / (xs.length - 1), 1);
    }
    for (let i = 0; i < xs.length - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (sgn > 0) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };
  const pocketFlapL = makeConformedPocketGeo(1, -0.086, -0.114, 0.006);
  const pocketFlapR = makeConformedPocketGeo(-1, -0.086, -0.114, 0.006);
  const pocketShadL = makeConformedPocketGeo(1, -0.112, -0.120, 0.0045);
  const pocketShadR = makeConformedPocketGeo(-1, -0.112, -0.120, 0.0045);
  const waistSeamL  = makeConformedPocketGeo(1, -0.043, -0.050, 0.0045);
  const waistSeamR  = makeConformedPocketGeo(-1, -0.043, -0.050, 0.0045);
  // Real sculpted 3D multi-tuft bushy salt-and-pepper 1940s French handlebar/walrus mustache (replaces flat grey slab forever!)
  const makeMustacheMat = () => {
    if (typeof document === 'undefined') return new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.94 });
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#2d2621'; ctx.fillRect(0, 0, 128, 128);
    let ms = 194499;
    const r = () => { ms = (ms * 16807) % 2147483647; return (ms & 0xffff) / 65536; };
    // High-contrast individual espresso-brown, charcoal & silver-white combed mustache bristles!
    for (let i = 0; i < 420; i++) {
      const y = r() * 128;
      const pick = r();
      ctx.strokeStyle = pick < 0.26 ? 'rgba(218,210,198,0.88)' : pick < 0.58 ? 'rgba(98,84,74,0.85)' : 'rgba(24,18,15,0.92)';
      ctx.lineWidth = 1.2 + r() * 2.2;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y + (r() - 0.5) * 6); ctx.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
    return new THREE.MeshStandardMaterial({
      color: 0xffffff, map: t, bumpMap: t, bumpScale: 0.008, roughness: 0.94, metalness: 0.0, name: 'paris:civ_mustache_3d',
    });
  };
  // Unified organic rich brown hair palette: normalized high-value strand map * warm-brown material tints (prevents double-darkening to black, ZERO zebra stripes!)
  const makeDarkHairTex = () => {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#c2b0a0'; ctx.fillRect(0, 0, 128, 128);
    let ms = 194499;
    const r = () => { ms = (ms * 16807) % 2147483647; return (ms & 0xffff) / 65536; };
    for (let i = 0; i < 520; i++) {
      const y = r() * 128;
      const pick = r();
      ctx.strokeStyle = pick < 0.30 ? 'rgba(232,216,200,0.65)' : pick < 0.68 ? 'rgba(176,154,136,0.72)' : 'rgba(112,92,76,0.78)';
      ctx.lineWidth = 1.0 + r() * 1.8;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y + (r() - 0.5) * 4); ctx.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
    return t;
  };
  const darkHairTex = makeDarkHairTex();
  const mustacheDeepMat = new THREE.MeshStandardMaterial({
    color: 0x483425, map: darkHairTex, bumpMap: darkHairTex, bumpScale: 0.006, roughness: 0.92, metalness: 0.0, name: 'paris:civ_mustache_deep',
  });
  const mustacheBaseMat = new THREE.MeshStandardMaterial({
    color: 0x664b37, map: darkHairTex, bumpMap: darkHairTex, bumpScale: 0.006, roughness: 0.90, metalness: 0.0, name: 'paris:civ_mustache_base',
  });
  const mustacheWarmMat = new THREE.MeshStandardMaterial({
    color: 0x7e6048, map: darkHairTex, bumpMap: darkHairTex, bumpScale: 0.006, roughness: 0.88, metalness: 0.0, name: 'paris:civ_mustache_warm',
  });
  const buildSculptedMustache = () => {
    const mg = new THREE.Group();
    mg.name = 'paris_mustache_3d';
    // 18 organic downward-sweeping chestnut-brown hair locks (9 per side) seated cleanly below the nostrils (ZERO nose-tip poke-through!)
    // with closed natural center philtrum hair, real shadow notches & feathered pointed tips along the lower bristle fringe!
    const lockSpecs = [
      // Center philtrum locks seated cleanly beneath nostrils bridging x=0 smoothly (zero bright center hole!)
      [-0.002, 0.006, 0.005, 0.001,  0.002, 0.011, 0.004, -0.005, 0.008, 0.0048, 1],
      [ 0.001, 0.006, 0.005, 0.006,  0.002, 0.011, 0.011, -0.006, 0.007, 0.0050, 0],
      // Main thick drooping mustache locks with real visible bristle notches & tapered tips along the lower lip!
      [ 0.006, 0.006, 0.004, 0.014,  0.001, 0.010, 0.020, -0.008, 0.005, 0.0052, 2],
      [ 0.012, 0.005, 0.002, 0.021, -0.001, 0.008, 0.028, -0.010, 0.001, 0.0050, 1],
      [ 0.018, 0.003, 0.000, 0.028, -0.004, 0.004, 0.036, -0.013, -0.004, 0.0046, 0],
      // Subtle overlapping top warm-chestnut hair locks for natural layered 3D volume + tapered corner wisps
      [ 0.003, 0.004, 0.007, 0.011,  0.000, 0.012, 0.018, -0.006, 0.008, 0.0038, 2],
      [ 0.010, 0.003, 0.005, 0.019, -0.002, 0.010, 0.026, -0.010, 0.004, 0.0040, 1],
      [ 0.016, 0.001, 0.002, 0.026, -0.005, 0.006, 0.034, -0.014, -0.002, 0.0038, 2],
      [ 0.022, 0.000, -0.001, 0.033, -0.007, 0.001, 0.041, -0.016, -0.008, 0.0034, 1],
    ];
    const mats = [mustacheDeepMat, mustacheBaseMat, mustacheWarmMat];
    for (const sgn of [-1, 1]) {
      for (const [x0, y0, z0, xm, ym, zm, xt, yt, zt, rad, mi] of lockSpecs) {
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(sgn * x0, y0, z0),
          new THREE.Vector3(sgn * xm, ym, zm),
          new THREE.Vector3(sgn * xt, yt, zt),
        );
        const geo = new THREE.TubeGeometry(curve, 8, rad, 6, false);
        const gp = geo.attributes.position;
        for (let vi = 0; vi < gp.count; vi++) {
          const t = Math.min(1, Math.floor(vi / 7) / 8);
          const pt = curve.getPointAt(t);
          // Organic root emerging softly from skin -> full rounded lock -> fine pointed hair tip!
          const taper = t < 0.20 ? (0.44 + (t / 0.20) * 0.56) : (1.0 - Math.pow((t - 0.20) / 0.80, 1.12) * 0.90);
          gp.setXYZ(vi, pt.x + (gp.getX(vi) - pt.x) * taper, pt.y + (gp.getY(vi) - pt.y) * taper, pt.z + (gp.getZ(vi) - pt.z) * taper);
        }
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mats[mi]);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mg.add(mesh);
      }
    }
    // Seated right across the natural upper-lip root zone below the nostrils (built-in grey LOD0 mustache is now retracted!)
    mg.position.set(0, headLipY + 0.011, headLipZ + 0.006);
    mg.scale.set(1.03, 1.14, 1.02);
    return mg;
  };
  // Real 3D living blue-hazel iris corneas + guaranteed pure-white twin specular catchlight beads (100% mipmap-proof & brow-shadow-proof in 05 & 2x!)
  const makeHeroIrisTex = () => {
    if (typeof document === 'undefined') return null;
    const S = 128;
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const c = S * 0.5;
    // Natural grounded Parisian steel-blue / warm-hazel iris (never glowing cyan!) + crisp dark pupil
    const gr = g.createRadialGradient(c, c, 10, c, c, c);
    gr.addColorStop(0.00, '#050608');
    gr.addColorStop(0.36, '#080a0c');
    gr.addColorStop(0.40, '#a6824a'); // subtle warm hazel inner collarette
    gr.addColorStop(0.60, '#507284'); // natural muted steel-blue-grey iris body
    gr.addColorStop(0.84, '#324c5a');
    gr.addColorStop(0.95, '#1a2a34');
    gr.addColorStop(1.00, '#121e26');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      g.strokeStyle = i % 3 === 0 ? 'rgba(168,196,210,0.38)' : 'rgba(24,40,52,0.38)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * 23, c + Math.sin(a) * 23);
      g.lineTo(c + Math.cos(a) * 56, c + Math.sin(a) * 56);
      g.stroke();
    }
    // Crisp dark central pupil + natural soft upper-eyelid cast shadow across top 28% of iris (eliminates glassy wide-eyed stare!)
    g.fillStyle = '#050608'; g.beginPath(); g.arc(c, c, 25, 0, Math.PI * 2); g.fill();
    const lidSh = g.createLinearGradient(0, 0, 0, S * 0.52);
    lidSh.addColorStop(0.0, 'rgba(6,8,12,0.72)');
    lidSh.addColorStop(0.55, 'rgba(8,10,14,0.28)');
    lidSh.addColorStop(1.0, 'rgba(8,10,14,0.0)');
    g.fillStyle = lidSh; g.fillRect(0, 0, S, S * 0.52);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const heroIrisTex = makeHeroIrisTex();
  const heroIrisMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: heroIrisTex, emissiveMap: heroIrisTex, emissive: 0xffffff, emissiveIntensity: 0.05,
    roughness: 0.16, metalness: 0.04, name: 'paris:hero_iris_3d',
  });
  const makeSoftCatchTex = () => {
    if (typeof document === 'undefined') return null;
    const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(S * 0.5, S * 0.5, 2, S * 0.5, S * 0.5, S * 0.5);
    gr.addColorStop(0.0, 'rgba(255,252,244,1.0)');
    gr.addColorStop(0.45, 'rgba(246,242,232,0.58)');
    gr.addColorStop(1.0, 'rgba(240,236,226,0.0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const heroCatchMat = new THREE.MeshBasicMaterial({
    color: 0xf4f0e6, map: makeSoftCatchTex(), transparent: true, opacity: 0.58, depthWrite: false, name: 'paris:hero_catchlight_3d',
  });
  const heroIrisGeo = new THREE.CircleGeometry(0.0065, 18);
  const heroCatchBigGeo = new THREE.CircleGeometry(0.00145, 10);
  const heroCatchSubGeo = new THREE.CircleGeometry(0.00072, 8);
  const buildHeroEyes3D = () => {
    const eg = new THREE.Group();
    eg.name = 'paris_hero_eyes_3d';
    // Calibrated directly from 2x eye-aperture zoom: viewer-left iris (eyePosR) centered at -0.0284, viewer-right iris (eyePosL) centered at +0.0338
    // so BOTH eyes show symmetrical sclera margins and lock cleanly onto one shared forward gaze target!
    const aligned = [
      [eyePosR.x + 0.0011, eyePosR.y + 0.0006, eyePosR.z + 0.0012, -1],
      [eyePosL.x + 0.0018, eyePosL.y + 0.0006, eyePosL.z + 0.0012,  1],
    ];
    for (const [gx, gy, gz, sgn] of aligned) {
      const iris = new THREE.Mesh(heroIrisGeo, heroIrisMat);
      iris.position.set(gx, gy, gz);
      iris.rotation.y = -sgn * 0.04;
      eg.add(iris);
      const c1 = new THREE.Mesh(heroCatchBigGeo, heroCatchMat);
      c1.position.set(gx - 0.0019, gy + 0.0017, gz + 0.0008);
      eg.add(c1);
      const c2 = new THREE.Mesh(heroCatchSubGeo, heroCatchMat);
      c2.position.set(gx + 0.0021, gy - 0.0020, gz + 0.0008);
      eg.add(c2);
    }
    return eg;
  };
  // REBUILT Round 56 Authentic Low Soft-Cloth Basque Beret:
  // - Low flat-crowned profile clearing skull top cleanly (y_head = 0.173 > 0.155 -> ZERO skull poke-through, still HALF the old chef-hat height!)
  // - Front brow band sits LOW down over forehead & ears (y_local = -0.016 -> y_head = 0.073) with oval Z fit (ZERO forehead clip!)
  // - Rim folded INWARD in 3 distinct pinch-tucks so outline is genuinely irregular (ZERO smooth ellipse!)
  // - Pronounced lopsided folded slump on viewer's right (+X temple) sagging BELOW the headband line & curling under (ZERO rigid tilt!)
  const makeBasqueBeretGeo = () => {
    const profile = [
      new THREE.Vector2(0.095, -0.016), // snug oval headband pulled LOW over forehead & ears
      new THREE.Vector2(0.102,  0.000), // brow band fold-under seam
      new THREE.Vector2(0.115,  0.020), // compact soft wool rim (NOT a wide saucer!)
      new THREE.Vector2(0.114,  0.044), // low rounded cloth wall
      new THREE.Vector2(0.098,  0.066), // low slumped shoulder
      new THREE.Vector2(0.070,  0.080), // flat Basque crown ring (clears skull crown cleanly!)
      new THREE.Vector2(0.036,  0.083), // flat soft top cloth
      new THREE.Vector2(0.001,  0.081), // subtle central cloth dimple (clears headCrownY by +1.7 cm!)
    ];
    const geo = new THREE.LatheGeometry(profile, 64);
    const p = geo.attributes.position;
    const cols = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // Oval skull fit (longer front-to-back so brow band wraps cleanly outside forehead without skin poking through!)
      x *= 0.94;
      z *= 1.15;
      const ang = Math.atan2(z, x); // +PI/2 = directly facing front camera (+Z)!
      const crownW = Math.max(0, Math.min(1, (y + 0.006) / 0.030));
      const rimBand = Math.exp(-Math.pow((y - 0.020) / 0.020, 2));
      const r0 = Math.hypot(x, z) || 1e-4;
      // 3 DEEP INWARD RIM PINCH-TUCKS breaking any clean ellipse contour + organic cloth ripple!
      const tuckL = Math.exp(-Math.pow(Math.atan2(Math.sin(ang - 2.08), Math.cos(ang - 2.08)) / 0.28, 2)); // viewer's left temple pinch
      const tuckM = Math.exp(-Math.pow(Math.atan2(Math.sin(ang - 1.44), Math.cos(ang - 1.44)) / 0.24, 2)); // front-center brow tuck
      const tuckR = Math.exp(-Math.pow(Math.atan2(Math.sin(ang - 0.78), Math.cos(ang - 0.78)) / 0.30, 2)); // viewer's right fold crease
      const pinchIn = rimBand * (tuckL * 0.017 + tuckM * 0.012 + tuckR * 0.015);
      const rimRipple = crownW * (Math.sin(ang * 3.0 + 0.8) * 0.006 + Math.cos(ang * 5.0 - 0.4) * 0.004);
      const rScale = (r0 - pinchIn + rimRipple) / r0;
      x *= rScale;
      z *= rScale;
      // TRUE ASYMMETRIC CLOTH FOLD SLUMP (NO rigid rotation! Keep crown top safely above skull while right-temple rim folds & sags LOW!):
      const rightSide = Math.max(0, Math.min(1, (x - 0.008) / 0.095));
      const leftSide  = Math.max(0, Math.min(1, (-x - 0.008) / 0.090));
      const lowerWall = Math.max(0, Math.min(1, (0.042 - y) / 0.044));
      const rimOnly   = Math.max(0, Math.min(1, (0.064 - y) / 0.036)); // keep center skull dome safely above headCrownY!
      // Pull viewer's left snug & compact; drape viewer's right (+X) softly out at mid-fold then sag BELOW headband & curl under!
      x -= crownW * leftSide * 0.014;
      x += crownW * rightSide * (0.018 - lowerWall * 0.026);
      const slumpY = crownW * rimOnly * (-Math.pow(rightSide, 1.2) * 0.032) - crownW * leftSide * rimOnly * 0.004;
      // Extra draped sag below headband on the right temple rim (ang ~ 0.15..0.95)
      const templeSag = Math.exp(-Math.pow(Math.atan2(Math.sin(ang - 0.52), Math.cos(ang - 0.52)) / 0.58, 2)) * rimBand * 0.020;
      // Deep horizontal front brow-fold overhang + diagonal drape crease sweeping across forehead into right temple slump!
      const frontMask = Math.exp(-Math.pow(Math.atan2(Math.sin(ang - 1.48), Math.cos(ang - 1.48)) / 0.95, 2));
      const diagY = y + slumpY * 0.35 + x * 0.22;
      const creaseLow  = Math.exp(-Math.pow((diagY - 0.014) / 0.0095, 2)); // deep shadowed fold directly above headband!
      const pouchMid   = Math.exp(-Math.pow((diagY - 0.034) / 0.0120, 2)); // soft overhanging wool roll casting real shadow!
      const creaseHigh = Math.exp(-Math.pow((diagY - 0.056) / 0.0100, 2)); // subtle upper crown drape crease
      const dzFold = crownW * frontMask * (pouchMid * 0.017 - creaseLow * 0.009 - creaseHigh * 0.007);
      const dyFold = crownW * frontMask * (-pouchMid * 0.005) - templeSag;
      p.setXYZ(i, x, y + slumpY + dyFold, z + dzFold);
      // Crisp baked wool-fold self-shadowing inside pinch-tucks & overhanging fold creases (0.16 dark crease vs 1.22 lit fold crest!)
      const foldAO = 1.0
        - crownW * frontMask * (creaseLow * 0.74 + creaseHigh * 0.48)
        + crownW * frontMask * pouchMid * 0.24
        - rimBand * (tuckL * 0.58 + tuckM * 0.52 + tuckR * 0.62)
        - templeSag * 16.0;
      const browAO = 0.68 + 0.32 * Math.min(1, Math.max(0, (y + 0.016) / 0.036));
      const vShade = Math.max(0.16, Math.min(1.24, foldAO * browAO));
      cols[i * 3] = vShade;
      cols[i * 3 + 1] = vShade;
      cols[i * 3 + 2] = vShade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const basqueBeretGeo = makeBasqueBeretGeo();
  // Build tapered, closed 3D rolled wool lapels (tapering smoothly to 0 at collar stand — ZERO hollow pipe ends!)
  const makeConformedLapelGeo = (sgn, zPad = 0.012, rad = 0.014) => {
    const pts = [
      [sgn * 0.062, 0.304],
      [sgn * 0.074, 0.274],
      [sgn * 0.072, 0.232],
      [sgn * 0.056, 0.184],
      [sgn * 0.034, 0.130],
      [sgn * 0.012, 0.082],
    ].map(([x, y]) => new THREE.Vector3(x, y, chestZ(x, y, 0.185) + zPad));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 18, rad, 8, false);
    const gp = geo.attributes.position;
    for (let vi = 0; vi < gp.count; vi++) {
      const t = Math.min(1, Math.floor(vi / 9) / 18);
      const pt = curve.getPointAt(t);
      // Taper cleanly closed at BOTH top (collar join) and bottom (button meet) so ZERO open dark tube ends show!
      const cap = t < 0.14 ? (t / 0.14) : (t > 0.88 ? (1.0 - t) / 0.12 : 1.0);
      const s = 0.15 + 0.85 * Math.sin(Math.min(1, Math.max(0, cap)) * Math.PI * 0.5);
      gp.setXYZ(vi, pt.x + (gp.getX(vi) - pt.x) * s, pt.y + (gp.getY(vi) - pt.y) * s, pt.z + (gp.getZ(vi) - pt.z) * s * 0.55);
    }
    geo.computeVertexNormals();
    return geo;
  };
  // Surface-conformed notched outer lapel wing extending up into the collar stand (hides ALL jagged V-edge triangles cleanly!)
  const makeNotchWingGeo = (sgn) => {
    const rows = [
      [0.316, 0.062, 0.106],
      [0.280, 0.068, 0.114],
      [0.236, 0.064, 0.118],
      [0.190, 0.052, 0.104],
      [0.142, 0.032, 0.078],
      [0.100, 0.012, 0.042],
      [0.074, 0.004, 0.018],
    ];
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < rows.length; i++) {
      const [y, xIn, xOut] = rows[i];
      const xi = sgn * xIn, xo = sgn * xOut;
      const zi = chestZ(xi, y, 0.185) + 0.014;
      const zo = chestZ(xo, y, 0.182) + 0.011;
      positions.push(xi, y, zi, xo, y, zo);
      uvs.push(0, i / (rows.length - 1), 1, i / (rows.length - 1));
    }
    for (let i = 0; i < rows.length - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (sgn > 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };
  // Surface-conformed single-breasted buttoned front placket + closure overlap shadow seam!
  const makePlacketStripGeo = (x0, x1, zPad) => {
    const ys = [0.092, 0.040, -0.012, -0.064, -0.118, -0.172];
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < ys.length; i++) {
      const y = ys[i];
      const z0 = chestZ(x0, y, 0.185) + zPad;
      const z1 = chestZ(x1, y, 0.185) + zPad;
      positions.push(x0, y, z0, x1, y, z1);
      uvs.push(0, i / (ys.length - 1), 1, i / (ys.length - 1));
    }
    for (let i = 0; i < ys.length - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };
  const lapelRollL  = makeConformedLapelGeo(1, 0.014, 0.017);
  const lapelRollR  = makeConformedLapelGeo(-1, 0.014, 0.017);
  const lapelWingL  = makeNotchWingGeo(1);
  const lapelWingR  = makeNotchWingGeo(-1);
  const placketGeo  = makePlacketStripGeo(-0.008, 0.026, 0.013);
  const plkEdgeGeo  = makePlacketStripGeo(-0.014, -0.007, 0.014);
  // True sculpted 3D rounded volumetric Four-in-Hand necktie knot (puffed rounded cushion volume casting real shadow onto shirt — NOT a flat triangle!)
  const makeTieKnotGeo = () => {
    const profile = [
      new THREE.Vector2(0.001, -0.019),
      new THREE.Vector2(0.011, -0.017),
      new THREE.Vector2(0.016, -0.008),
      new THREE.Vector2(0.021,  0.006),
      new THREE.Vector2(0.022,  0.015),
      new THREE.Vector2(0.014,  0.019),
      new THREE.Vector2(0.001,  0.020),
    ];
    const g = new THREE.LatheGeometry(profile, 14);
    g.scale(1.08, 1.0, 0.85); // real plump 3D knot thickness!
    g.computeVertexNormals();
    return g;
  };
  const tieKnotGeo = makeTieKnotGeo();
  const tieDimpleGeo = new THREE.CylinderGeometry(0.005, 0.008, 0.030, 6);
  const tieBladeGeo = new THREE.CylinderGeometry(0.014, 0.033, 0.190, 6);
  const buttonGeo   = new THREE.CylinderGeometry(0.013, 0.013, 0.011, 10);
  const breastPktGeo  = new THREE.BoxGeometry(0.066, 0.014, 0.012);
  // Real sculpted folded-over 1940s dress shirt collar point (trim classic point-collar framing the tie knot cleanly!)
  const makeCollarPointGeo = (sgn) => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(sgn * 0.042, 0.010);
    sh.lineTo(sgn * 0.036, -0.042);
    sh.lineTo(sgn * 0.008, -0.022);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 });
    g.computeVertexNormals();
    return g;
  };
  const collarPtL = makeCollarPointGeo(1);
  const collarPtR = makeCollarPointGeo(-1);
  const collarBandGeo = new THREE.CylinderGeometry(0.056, 0.062, 0.026, 18, 1, true);
  // Seamless slim-tailored 1940s men's suit-jacket lower skirt (flush with waist sides, razor-level bottom hem!)
  const makeTailoredSkirtGeo = () => {
    const profile = [
      new THREE.Vector2(0.148, -0.220), // crisp level hip-length tailored bottom hem
      new THREE.Vector2(0.146, -0.155),
      new THREE.Vector2(0.140, -0.092),
      new THREE.Vector2(0.132, -0.038), // flush tucked waist join (zero protruding side rim!)
    ];
    const g = new THREE.LatheGeometry(profile, 24);
    g.scale(1.03, 1.0, 0.82);
    g.computeVertexNormals();
    return g;
  };
  const tailoredSkirtGeo = makeTailoredSkirtGeo();

  const attachParisTailoring = (h, preset) => {
    if (preset.id !== 'civ_tram_driver' || !h.bones?.spine_03) return;
    const tg = new THREE.Group();
    tg.name = 'paris_tailoring';
    const woolHex = preset.tint != null ? preset.tint : 0x2b3648;
    const lapelMat = getLapelMat(woolHex);

    // Recessed throat plug (never sticks past real MPFB2 neck!) + snug tailored shirt collar hugging the neck cleanly (ZERO white collar gap!)
    const nBridge = new THREE.Mesh(neckBridgeGeo, neckSkinMat);
    nBridge.position.set(0, 0.320, 0.052); nBridge.rotation.x = 0.16; tg.add(nBridge);
    const cBand = new THREE.Mesh(collarBandGeo, shirtMat);
    cBand.position.set(0, 0.298, 0.056); cBand.rotation.x = 0.14; tg.add(cBand);
    const jStand = new THREE.Mesh(jacketStandGeo, lapelMat);
    jStand.position.set(0, 0.292, 0.058); jStand.rotation.x = 0.14; tg.add(jStand);
    for (const sgn of [-1, 1]) {
      const wing = new THREE.Mesh(sgn > 0 ? collarPtL : collarPtR, shirtMat);
      wing.position.set(sgn * 0.010, 0.314, chestZ(sgn * 0.014, 0.296, 0.152) + 0.016);
      wing.rotation.set(0.16, -sgn * 0.36, 0.0);
      wing.castShadow = true; wing.receiveShadow = true;
      tg.add(wing);
    }

    // Real 3D volumetric Four-in-Hand silk necktie knot with vertical dimple tucked snugly between the folded collar points!
    const knotZ = chestZ(0, 0.284, 0.158) + 0.022;
    const knot = new THREE.Mesh(tieKnotGeo, tieMat);
    knot.position.set(0, 0.286, knotZ); knot.rotation.x = -0.14; knot.castShadow = true; tg.add(knot);
    const dimple = new THREE.Mesh(tieDimpleGeo, seamMat);
    dimple.position.set(0, 0.264, knotZ + 0.002); tg.add(dimple);
    const blade = new THREE.Mesh(tieBladeGeo, tieMat);
    blade.scale.set(1.0, 1.0, 0.28);
    blade.position.set(0, 0.184, chestZ(0, 0.184, 0.175) + 0.016); blade.rotation.x = -0.08; tg.add(blade);

    // Sculpted tapered 3D rolled wool lapels + notched wing wrapping cleanly into the collar stand!
    for (const sgn of [-1, 1]) {
      const roll = new THREE.Mesh(sgn > 0 ? lapelRollL : lapelRollR, lapelMat);
      roll.castShadow = true; roll.receiveShadow = true;
      tg.add(roll);
      // (art pass 1: front faces only — the wing strips' upper ends rise past the shoulder line and showed from behind as
      // dark tabs standing on the shoulders; their fronts face outward, so the front view is unchanged)
      const wing = new THREE.Mesh(sgn > 0 ? lapelWingL : lapelWingR, getWingMat(lapelMat));
      wing.castShadow = true; wing.receiveShadow = true;
      tg.add(wing);
    }

    // Crisp visible single-breasted front button placket + dark closure shadow seam + 3 tortoiseshell horn buttons hugging exact belly curve!
    const plk = new THREE.Mesh(placketGeo, lapelMat);
    tg.add(plk);
    const pEdge = new THREE.Mesh(plkEdgeGeo, seamMat);
    tg.add(pEdge);
    for (let bi = 0; bi < 3; bi++) {
      const by = 0.068 - bi * 0.072;
      const btn = new THREE.Mesh(buttonGeo, btnMat);
      btn.rotation.x = Math.PI * 0.5;
      btn.position.set(0.008, by, chestZ(0.008, by, 0.190) + 0.020);
      tg.add(btn);
    }

    // Breast welt pocket (left chest) + flush tailored hip pocket flaps
    const bPkt = new THREE.Mesh(breastPktGeo, lapelMat);
    bPkt.position.set(0.088, 0.162, chestZ(0.088, 0.162, 0.175) + 0.014);
    bPkt.rotation.set(-0.10, 0.36, 0.05);
    tg.add(bPkt);
    tg.add(new THREE.Mesh(waistSeamL, seamMat));
    tg.add(new THREE.Mesh(waistSeamR, seamMat));
    tg.add(new THREE.Mesh(pocketFlapL, lapelMat));
    tg.add(new THREE.Mesh(pocketFlapR, lapelMat));
    tg.add(new THREE.Mesh(pocketShadL, seamMat));
    tg.add(new THREE.Mesh(pocketShadR, seamMat));
    h.bones.spine_03.add(tg);

    // (Hidden under-cloth hip skin is now retracted cleanly inside the coat & trousers on LOD0 — zero poke-through and zero protruding inner cylinder!)

    // Attach sculpted chestnut-brown 3D mustache AND real 3D living blue-hazel eyes with pure-white twin catchlights onto Head bone!
    if (h.bones?.Head) {
      h.bones.Head.add(buildSculptedMustache());
      h.bones.Head.add(buildHeroEyes3D());
    }
  };

  // Relaxed natural walking-hand pose: deeper loose ergonomic finger curl with relaxed thumb resting near index knuckle (kills mannequin-stiff hands!)
  const FINGER_SPECS = [
    ['thumb_01', 0.92, 0.38,  0.04],  ['thumb_02', 0.90, 0.34, 0.01],  ['thumb_03', 0.88, 0.26, 0.0],
    ['index_01', 0.94, 0.52,  0.03],  ['index_02', 0.92, 0.64, 0.01],  ['index_03', 0.90, 0.46, 0.0],
    ['middle_01',0.94, 0.60,  0.01],  ['middle_02',0.92, 0.74, 0.00],  ['middle_03',0.90, 0.52, 0.0],
    ['ring_01',  0.94, 0.68, -0.02],  ['ring_02',  0.92, 0.82,-0.01],  ['ring_03',  0.90, 0.56, 0.0],
    ['pinky_01', 0.94, 0.74, -0.04],  ['pinky_02', 0.92, 0.88,-0.01],  ['pinky_03', 0.90, 0.60, 0.0],
  ];
  const _qTmp = new THREE.Quaternion();
  const _qPar = new THREE.Quaternion();
  const _qFlex = new THREE.Quaternion();
  const _qIn = new THREE.Quaternion();
  const _qSwing = new THREE.Quaternion();
  const _vAxisX = new THREE.Vector3(1, 0, 0);
  const _vAxisY = new THREE.Vector3(0, 1, 0);
  const _vAxisZ = new THREE.Vector3(0, 0, 1);
  const _eTmp = new THREE.Euler();
  const captureHandRest = (h) => {
    const rests = [];
    const elbows = [];
    const uppers = [];
    const hands = [];
    for (const side of ['_l', '_r']) {
      const sgn = side === '_l' ? 1 : -1;
      // Slim hands cleanly (0.85x) and record upperarm, lowerarm, and hand bones for unmistakable natural walking-arm bend!
      const hb = h.bones?.['hand' + side];
      if (hb) {
        hb.scale.setScalar(0.85);
        hands.push({ bone: hb, sgn });
      }
      const ub = h.bones?.['upperarm' + side];
      if (ub) uppers.push({ bone: ub, sgn });
      const eb = h.bones?.['lowerarm' + side];
      if (eb) elbows.push({ bone: eb, sgn });
      for (const [base, blend, curl, splay] of FINGER_SPECS) {
        const b = h.bones?.[base + side];
        if (!b) continue;
        const target = b.quaternion.clone();
        _eTmp.set(curl, splay * sgn * 0.35, splay * sgn);
        _qTmp.setFromEuler(_eTmp);
        target.multiply(_qTmp);
        rests.push({ bone: b, target, blend });
      }
    }
    h._handRest = rests;
    h._upperArmBones = uppers;
    h._elbowBones = elbows;
    h._handBones = hands;
  };
  const relaxHands = (h) => {
    const rests = h._handRest;
    if (!rests) return;
    for (let i = 0; i < rests.length; i++) {
      const r = rests[i];
      r.bone.quaternion.slerp(r.target, r.blend);
    }
    // Visible natural walking-arm silhouette (bone-roll invariant in character space!):
    // - Subtle asymmetric upper-arm stride swing & slight outward elbow clearance so the bent elbow silhouette reads clearly from the front!
    // - Clear ~42° (right) / ~34° (left) forward elbow flex + inward forearm angle toward hip/pocket!
    // - Natural inward wrist pronation (palms facing thighs, thumbs forward — kills stiff front-facing mannequin hands!)
    const elbows = h._elbowBones;
    if (elbows && elbows.length && h.object) {
      h.object.updateMatrixWorld(true);
      const rootQ = h.object.quaternion;
      const worldX = _vAxisX.set(1, 0, 0).applyQuaternion(rootQ);
      const worldY = _vAxisY.set(0, 1, 0).applyQuaternion(rootQ);
      const worldZ = _vAxisZ.set(0, 0, 1).applyQuaternion(rootQ);
      const uppers = h._upperArmBones;
      if (uppers) {
        for (let i = 0; i < uppers.length; i++) {
          const { bone, sgn } = uppers[i];
          if (!bone.parent) continue;
          bone.parent.getWorldQuaternion(_qPar);
          // Slight natural shoulder counter-swing + outward elbow clearance so BOTH bent elbows read clearly from the front!
          _qSwing.setFromAxisAngle(worldX, sgn > 0 ? 0.03 : -0.18);
          _qIn.setFromAxisAngle(worldZ, sgn * (sgn > 0 ? 0.14 : 0.11));
          _qTmp.copy(_qPar).invert().multiply(_qSwing).multiply(_qIn).multiply(_qPar);
          bone.quaternion.premultiply(_qTmp);
        }
        h.object.updateMatrixWorld(true);
      }
      for (let i = 0; i < elbows.length; i++) {
        const { bone, sgn } = elbows[i];
        if (!bone.parent) continue;
        bone.parent.getWorldQuaternion(_qPar);
        // Matching clearly visible walking elbow bends on BOTH arms (~44° viewer-left, ~48° viewer-right) + inward forearm angle toward hips!
        const bendAng = sgn < 0 ? -0.76 : -0.84;
        const inAng   = -sgn * (sgn < 0 ? 0.28 : 0.36);
        _qFlex.setFromAxisAngle(worldX, bendAng);
        _qIn.setFromAxisAngle(worldZ, inAng);
        _qTmp.copy(_qPar).invert().multiply(_qFlex).multiply(_qIn).multiply(_qPar);
        bone.quaternion.premultiply(_qTmp);
      }
      const hands = h._handBones;
      if (hands) {
        h.object.updateMatrixWorld(true);
        for (let i = 0; i < hands.length; i++) {
          const { bone, sgn } = hands[i];
          if (!bone.parent) continue;
          bone.parent.getWorldQuaternion(_qPar);
          // Natural pronation: rotate palms inward toward thighs + gentle relaxed wrist angle
          _qFlex.setFromAxisAngle(worldY, sgn * 0.42);
          _qIn.setFromAxisAngle(worldZ, -sgn * 0.10);
          _qTmp.copy(_qPar).invert().multiply(_qFlex).multiply(_qIn).multiply(_qPar);
          bone.quaternion.premultiply(_qTmp);
        }
      }
    }
  };

  // Build shared material cache per wardrobe preset (zero duplicate GPU textures!)
  const variantMats = new Map();
  const getVariantMat = (presetIdx, baseMat) => {
    const key = `${presetIdx}:${baseMat.uuid}`;
    if (variantMats.has(key)) return variantMats.get(key);
    const p = WARDROBE_PRESETS[presetIdx];
    const m = makeClothVariantMaterial(baseMat, p.tint, p.mix, p.sat, p.id === 'civ_tram_driver');
    variantMats.set(key, m);
    return m;
  };

  // Authentic readable woven Parisian dark-slate herringbone wool felt beret PBR (bold twill weave + vertex-shaded fold depth surviving 2x render!)
  const makeBeretFeltMat = () => {
    if (typeof document === 'undefined') return beretBaked?.mat;
    const S = 256;
    const cD = document.createElement('canvas'); cD.width = cD.height = S;
    const cN = document.createElement('canvas'); cN.width = cN.height = S;
    const gD = cD.getContext('2d'), gN = cN.getContext('2d');
    let bs = 194409;
    const rnd = () => { bs = (bs * 16807) % 2147483647; return (bs & 0xffff) / 65536; };
    gD.fillStyle = '#333e4e'; gD.fillRect(0, 0, S, S);
    gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
    // Bold coarse woven wool felt herringbone/twill ribs clearly readable at 2x close-up!
    for (let y = 0; y < S; y += 2) {
      for (let x = 0; x < S; x += 2) {
        const band = Math.floor(x / 20) % 2 === 0 ? 1 : -1;
        const w = Math.sin((x * band + y) * 0.44);
        const cross = Math.sin((x - y * band) * 0.36) * 0.35;
        const v = w * 0.74 + cross * 0.26;
        gD.fillStyle = v > 0 ? `rgba(156,174,198,${(v * 0.34).toFixed(2)})` : `rgba(12,16,24,${(-v * 0.42).toFixed(2)})`;
        gD.fillRect(x, y, 2, 2);
        const nx = Math.round(128 + Math.cos((x * band + y) * 0.44) * 68 * band);
        const ny = Math.round(128 + Math.cos((x * band + y) * 0.44) * 68);
        gN.fillStyle = `rgb(${nx},${ny},220)`;
        gN.fillRect(x, y, 2, 2);
      }
    }
    // Fine brushed wool felt micro-fibers layered softly over the twill weave
    for (let i = 0; i < 2200; i++) {
      const x = rnd() * S, y = rnd() * S, ang = rnd() * Math.PI * 2, len = 4.0 + rnd() * 8.5;
      const hi = rnd() > 0.48;
      gD.strokeStyle = hi ? `rgba(152,168,192,${(0.18 + rnd() * 0.16).toFixed(2)})` : `rgba(14,18,26,${(0.20 + rnd() * 0.18).toFixed(2)})`;
      gD.lineWidth = 1.2 + rnd() * 1.2;
      gD.beginPath(); gD.moveTo(x, y); gD.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); gD.stroke();
    }
    const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
    const normalMap = new THREE.CanvasTexture(cN);
    for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); t.anisotropy = 8; }
    return new THREE.MeshStandardMaterial({
      color: 0xffffff, map, normalMap, normalScale: new THREE.Vector2(2.2, 2.2), vertexColors: true,
      roughness: 0.96, metalness: 0.0, emissive: 0x0d121a, emissiveIntensity: 0.10, name: 'paris:beret_felt',
    });
  };
  const beretFeltMat = makeBeretFeltMat();
  // Soft tucked curved wool cabillou tab lying naturally along the crown (with uniform vertex color to match beretFeltMat!)
  const cabillouGeo = new THREE.TubeGeometry(
    new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0.000, 0.000, 0.000),
      new THREE.Vector3(0.008, 0.015, -0.002),
      new THREE.Vector3(0.024, 0.011, -0.004),
    ), 7, 0.0062, 6, false,
  );
  {
    const cc = new Float32Array(cabillouGeo.attributes.position.count * 3);
    cc.fill(1.0);
    cabillouGeo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  }

  const applyWardrobe = (h, presetIdx) => {
    const p = WARDROBE_PRESETS[presetIdx];
    const ownHg = h.parts?.headgear || null;
    if (p.hg === 'none') {
      if (ownHg) ownHg.visible = false;
      h._hg = false;
    } else if (p.hg === 'beret') {
      if (ownHg) ownHg.visible = false;
      h._hg = false;
      if (h.bones?.Head) {
        const bm = new THREE.Mesh(basqueBeretGeo, beretFeltMat || beretBaked?.mat);
        bm.name = 'paris_beret';
        // Seated LOW down over forehead & ears (crown top clears headCrownY cleanly with ZERO poke-through, ZERO rigid Z tilt!)
        bm.position.set(0.004, headCrownY - 0.066, headCrownZ + 0.005);
        bm.rotation.set(0.03, 0.0, 0.0);
        bm.scale.set(1.0, 1.0, 1.0);
        bm.castShadow = true;
        bm.receiveShadow = true;
        const stalk = new THREE.Mesh(cabillouGeo, beretFeltMat || beretBaked?.mat);
        stalk.position.set(0.002, 0.080, -0.005);
        stalk.rotation.set(0.0, 0.25, -0.10);
        bm.add(stalk);
        h.bones.Head.add(bm);
      }
    }
    // Apply tactile wool-weave & sculpted-skin shader to EVERY civilian (including untinted originals!)
    h.object.traverse((o) => {
      if (o.isMesh && o.geometry?.attributes?._mask && o.material) {
        o.material = getVariantMat(presetIdx, o.material);
      }
    });
    attachParisTailoring(h, p);
    captureHandRest(h);
  };

  // --- 1. SEATED SEINE ANGLERS (28 photorealistic MPFB2 fishermen sitting on stools with fishing rods!) ---
  const anglerGroup = new THREE.Group();
  anglerGroup.name = 'm15:seine_anglers';
  const stoolGeo = new THREE.BoxGeometry(0.44, 0.44, 0.36);
  const creelGeo = new THREE.BoxGeometry(0.36, 0.32, 0.26);
  const rodGeo = new THREE.CylinderGeometry(0.013, 0.026, 2.95, 5);
  const anglerPresets = [0, 1, 6, 8, 14, 15, 18, 19, 22, 23]; // berets, peaked cap, wool coats, French worker blue, flat caps
  const anglers = [];

  (anglerSpots || []).forEach(([ax, az, ry], ai) => {
    const ag = new THREE.Group();
    ag.position.set(ax, 0.14, az);
    ag.rotation.y = ry;

    const stool = new THREE.Mesh(stoolGeo, woodOakMat);
    stool.position.set(0, 0.22, -0.04);
    stool.castShadow = true;
    stool.receiveShadow = true;
    ag.add(stool);

    const creel = new THREE.Mesh(creelGeo, wickerMat);
    creel.position.set(0.46, 0.16, -0.02);
    creel.castShadow = true;
    creel.receiveShadow = true;
    ag.add(creel);

    const presetIdx = anglerPresets[ai % anglerPresets.length];
    const preset = WARDROBE_PRESETS[presetIdx];
    const h = createGuest(tpls[preset.id], lib, { id: preset.id, lod: 'LOD1' });
    applyWardrobe(h, presetIdx);
    const sitAct = h.setAnim('sit', { fade: 0, loop: true });
    h.update(0.1 + (ai % 7) * 0.2);
    h.sitOn?.(new THREE.Vector3(0, 0.45, -0.03));
    h.setLOD('LOD1');
    ag.add(h.object);

    // Slender bamboo fishing rod held forward over the Seine waterline
    const rod = new THREE.Mesh(rodGeo, rodMat);
    rod.position.set(0.16, 1.12, 1.32);
    rod.rotation.x = 1.24;
    rod.castShadow = true;
    ag.add(rod);

    anglerGroup.add(ag);
    anglers.push({
      grp: ag, h, sitAct,
      x: ax, z: az,
      dur: sitAct?.getClip()?.duration || 2.0,
      phase: (ai * 0.43) % 2.0,
      lod: 'LOD1',
    });
  });
  parentGroup.add(anglerGroup);

  // --- 2. WALKING PARISIAN CIVILIANS (239 photorealistic MPFB2 pedestrians on verified routes!) ---
  const civGroup = new THREE.Group();
  civGroup.name = 'm15:walking_civilians';
  const civHandles = [];

  for (let idx = 0; idx < civSpots.length; idx++) {
    const [px, pz, ry, deckY] = civSpots[idx];
    const presetIdx = (idx * 7 + (idx % 5)) % WARDROBE_PRESETS.length;
    const preset = WARDROBE_PRESETS[presetIdx];
    const h = createGuest(tpls[preset.id], lib, { id: preset.id, lod: 'LOD1' });
    applyWardrobe(h, presetIdx);

    // Realistic human height variation matching Shadow Six's soldiers & commandos (~1.68-1.82 m)
    const hScale = 0.985 + ((idx * 11) % 5 - 2) * 0.018;
    h.object.scale.setScalar(hScale);
    h.object.position.set(px, deckY != null ? deckY : 0.14, pz);
    h.object.rotation.y = ry;

    // Pre-create walk & idle actions for zero-allocation deterministic phase updates
    const walkClipName = h.clip(preset.walk) ? preset.walk : 'walk';
    const walkClip = h.clip(walkClipName);
    const idleClip = h.clip('idle');
    const walkAct = walkClip ? h.mixer.clipAction(walkClip) : null;
    const idleAct = idleClip ? h.mixer.clipAction(idleClip) : null;
    const walkMeta = lib.meta[walkClipName] || {};
    const groundSpeed = (walkMeta.groundSpeed || 1.35) * (h.info?.pelvisRatio || 1) * hScale;

    if (walkAct) {
      walkAct.setLoop(THREE.LoopRepeat, Infinity);
      walkAct.play();
      walkAct.setEffectiveWeight(1);
    }
    if (idleAct) {
      idleAct.setLoop(THREE.LoopRepeat, Infinity);
      idleAct.play();
      idleAct.setEffectiveWeight(0);
    }
    h.mixer.update(0);
    h.setLOD('LOD1');
    civGroup.add(h.object);

    civHandles.push({
      idx,
      h,
      grp: h.object,
      archetype: preset.id,
      hasBeret: preset.hg === 'beret' || (preset.hg === 'own' && preset.id === 'prisoner_oldman'),
      walkAct,
      idleAct,
      walkDurClip: walkClip?.duration || 1.1,
      idleDurClip: idleClip?.duration || 2.5,
      groundSpeed,
      homeX: px,
      homeZ: pz,
      homeRy: ry,
      deckY: deckY != null ? deckY : null,
      lod: 'LOD1',
      posedAtT: -1,
    });
  }
  parentGroup.add(civGroup);

  // --- 3. ROUTE BUILDER & COLLISION-FREE VERIFIER ---
  const colliders = world._m15Colliders || [];
  const bridgeDecks = world._m15BridgeDecks || [];
  const lawnBoxes = world._m15LawnBoxes || [];
  const groundColliders = colliders.filter((c) => c.kind !== 'skiff' && c.kind !== 'barge' && !c.onBridge);
  const bridgeColliders = colliders.filter((c) => c.onBridge);

  const inLawnBed = (x, z) => {
    for (let i = 0; i < lawnBoxes.length; i++) {
      const lb = lawnBoxes[i];
      const dx = x - lb.cx, dz = z - lb.cz;
      const u = dx * lb.c - dz * lb.s;
      const v = dx * lb.s + dz * lb.c;
      if (Math.abs(u) < lb.hw - 0.82 && Math.abs(v) < lb.hd - 0.82) return true;
    }
    return false;
  };

  // (fix round) the street furniture in a 4 m grid: the walkers ask "is this spot clear" several thousand times a frame
  // and each ask walked every collider on the map. Each collider is filed under every cell its footprint (+0.5 m, the
  // largest pad asked) touches; a query reads one cell. Same answers, a fraction of the work.
  const colliderGrid = (list) => {
    const G = 4, cells = new Map();
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const r = (c.hl != null && c.hw != null ? Math.hypot(c.hl, c.hw) : (c.r || 0.5)) + 0.75;   // (a box corner: pad x sqrt 2)
      for (let gx = Math.floor((c.x - r) / G); gx <= Math.floor((c.x + r) / G); gx++) {
        for (let gz = Math.floor((c.z - r) / G); gz <= Math.floor((c.z + r) / G); gz++) {
          const k = gx * 65536 + gz; const L = cells.get(k); if (L) L.push(c); else cells.set(k, [c]);
        }
      }
    }
    return (x, z) => cells.get(Math.floor(x / G) * 65536 + Math.floor(z / G)) || [];
  };
  const _gridOf = new Map();
  const hitsCollider = (x, z, list0, pad) => {
    let list = list0;
    if (pad <= 0.5 && list0.length > 24) {
      let q = _gridOf.get(list0);
      if (!q || q.n !== list0.length) { q = { n: list0.length, at: colliderGrid(list0) }; _gridOf.set(list0, q); }
      list = q.at(x, z);
    }
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.hl != null && c.hw != null) {
        const dx = x - c.x, dz = z - c.z;
        const ch = Math.cos(c.h || 0), sh = Math.sin(c.h || 0);
        const u = dx * ch + dz * sh;
        const v = -dx * sh + dz * ch;
        if (Math.abs(u) < c.hl + pad && Math.abs(v) < c.hw + pad) return true;
      } else {
        const r = (c.r || 0.5) + pad;
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz < r * r) return true;
      }
    }
    return false;
  };

  const inBridgeFootprint = (x, z, pad = 0.6) => {
    for (let i = 0; i < bridgeDecks.length; i++) {
      const br = bridgeDecks[i];
      const dx = x - br.x, dz = z - br.z;
      const u = dx * br.c + dz * br.s;
      const v = -dx * br.s + dz * br.c;
      if (Math.abs(u) <= br.hw + pad && Math.abs(v) <= br.hd + pad) return true;
    }
    return false;
  };

  const isGroundClear = (x, z, pad = 0.42) => {
    if (x < 4.0 || x > 436.0 || z < 4.0 || z > 236.0) return false;
    if (x > 246.0 && x < 278.0 && z > 71.0 && z < 90.5) return false; // stay out of Kommandantur courtyard
    if (inBridgeFootprint(x, z, 0.5)) return false;
    if (inLawnBed(x, z)) return false;
    // (canal-edges lane, user 12-06: "people seem to cross them") the quay parapet is drawn only: the grid's walkable
    // ground runs on past it to the water, and walkers strolled through it and along the coping outside it. A body
    // keeps half a metre inside the parapet's inner face (art/m15-quays.js), routes, lanes and step-asides alike
    if (!quayClear(x, z)) return false;
    const grid = world.grid;
    if (grid) {
      if (!grid.walkableAt(x, z)) return false;
      if (!grid.walkableAt(x + pad, z) || !grid.walkableAt(x - pad, z)
          || !grid.walkableAt(x, z + pad) || !grid.walkableAt(x, z - pad)) return false;
    }
    if (hitsCollider(x, z, groundColliders, pad)) return false;
    return true;
  };

  const isSegClear = (ax, az, bx, bz, pad = 0.42) => {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 0.20));
    for (let s = 0; s <= steps; s++) {
      const k = s / steps;
      if (!isGroundClear(ax + (bx - ax) * k, az + (bz - az) * k, pad)) return false;
    }
    return true;
  };

  const findNearestClear = (x, z, pad = 0.42) => {
    if (isGroundClear(x, z, pad)) return [x, z];
    for (const r of [0.35, 0.7, 1.1, 1.6, 2.2, 3.0, 4.0, 5.2]) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
        if (isGroundClear(nx, nz, pad)) return [nx, nz];
      }
    }
    return null;
  };

  const compilePath = (pts) => {
    const cum = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      cum.push(total);
    }
    return { pts, cum, total };
  };

  const samplePolyline = (path, dist) => {
    const { pts, cum, total } = path;
    const d = Math.max(0, Math.min(total, dist));
    let lo = 0, hi = cum.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid; else hi = mid;
    }
    const segLen = cum[lo + 1] - cum[lo];
    const t = segLen > 1e-6 ? (d - cum[lo]) / segLen : 0;
    return [
      pts[lo][0] + (pts[lo + 1][0] - pts[lo][0]) * t,
      pts[lo][1] + (pts[lo + 1][1] - pts[lo][1]) * t,
    ];
  };

  const buildClearLeg = (ax, az, bx, bz, pad = 0.42) => {
    if (Math.hypot(bx - ax, bz - az) < 0.8) return null;
    if (isSegClear(ax, az, bx, bz, pad)) return [[ax, az], [bx, bz]];
    if (!world.findPath || !isGroundClear(bx, bz, pad)) return null;
    const raw = world.findPath(ax, az, bx, bz, { noLinks: true, noWalkLinks: true, maxNodes: 2600 });
    if (!raw || raw.length < 2) return null;
    const pts = [[ax, az]];
    for (let i = 1; i < raw.length; i++) {
      const rx = raw[i].x, rz = raw[i].z;
      if (!isGroundClear(rx, rz, pad)) return null;
      pts.push([rx, rz]);
    }
    const out = [pts[0]];
    let cur = 0;
    while (cur < pts.length - 1) {
      let next = cur + 1;
      for (let j = pts.length - 1; j > cur + 1; j--) {
        if (isSegClear(pts[cur][0], pts[cur][1], pts[j][0], pts[j][1], pad)) {
          next = j;
          break;
        }
      }
      if (!isSegClear(pts[cur][0], pts[cur][1], pts[next][0], pts[next][1], pad)) return null;
      out.push(pts[next]);
      cur = next;
    }
    return out;
  };

  // Scan the FULL flat-crown bridge sidewalk [-uLimit, +uLimit] and pick the longest vehicle-clear span!
  const buildBridgeRoute = (ch) => {
    let bestBr = null, bestDist = Infinity;
    for (const br of bridgeDecks) {
      const dx = ch.homeX - br.x, dz = ch.homeZ - br.z;
      const u = dx * br.c + dz * br.s;
      const v = -dx * br.s + dz * br.c;
      if (Math.abs(u) <= br.hw + 1.5 && Math.abs(v) <= br.hd + 1.5) {
        const d = Math.hypot(dx, dz);
        if (d < bestDist) { bestDist = d; bestBr = br; }
      }
    }
    if (!bestBr) return null;
    const br = bestBr;
    const dx = ch.homeX - br.x, dz = ch.homeZ - br.z;
    const vRaw = -dx * br.s + dz * br.c;
    const side = vRaw >= 0 ? 1 : -1;
    // Stay cleanly on the raised outer stone sidewalk on the flat central crown (zero ramp hovering!)
    const vSide = side * Math.min(br.hd - 0.55, Math.max(Math.abs(vRaw), br.hd - 0.90));
    const uLimit = Math.max(2.8, br.hw - br.ramp * 0.98);
    const toWorld = (u, v) => [br.x + u * br.c - v * br.s, br.z + u * br.s + v * br.c];
    const okAt = (u) => {
      const [wx, wz] = toWorld(u, vSide);
      return !hitsCollider(wx, wz, bridgeColliders, 0.58);
    };
    let bestSpan = null;
    let curStart = null;
    const step = 0.25;
    for (let u = -uLimit; u <= uLimit + 1e-6; u += step) {
      if (okAt(u)) {
        if (curStart == null) curStart = u;
        const len = u - curStart;
        if (!bestSpan || len > bestSpan[1] - bestSpan[0]) bestSpan = [curStart, u];
      } else {
        curStart = null;
      }
    }
    if (!bestSpan || bestSpan[1] - bestSpan[0] < 2.6) return null;
    const compiled = compilePath([toWorld(bestSpan[0], vSide), toWorld(bestSpan[1], vSide)]);
    compiled.bridge = br;
    return compiled;
  };

  const buildGroundRoute = (ch, pad = 0.42) => {
    const start = findNearestClear(ch.homeX, ch.homeZ, pad);
    if (!start) return null;
    const [sx, sz] = start;

    let bestP = null, bestIdx = 0, bestD = 18.0;
    for (const pr of PARIS_PROMENADES) {
      for (let i = 0; i < pr.length; i++) {
        const d = Math.hypot(pr[i][0] - sx, pr[i][1] - sz);
        if (d < bestD) { bestD = d; bestP = pr; bestIdx = i; }
      }
    }

    const tryGoalSequence = (goals) => {
      const chain = [[sx, sz]];
      let cx = sx, cz = sz;
      for (const [gx, gz] of goals) {
        const cg = findNearestClear(gx, gz, pad);
        if (!cg) continue;
        if (Math.hypot(cg[0] - cx, cg[1] - cz) < 2.2) continue;
        const leg = buildClearLeg(cx, cz, cg[0], cg[1], pad);
        if (!leg) continue;
        for (let k = 1; k < leg.length; k++) chain.push(leg[k]);
        cx = leg[leg.length - 1][0];
        cz = leg[leg.length - 1][1];
      }
      if (chain.length < 2) return null;
      const compiled = compilePath(chain);
      return compiled.total >= 5.0 ? compiled : null;
    };

    if (bestP) {
      const dir = ch.idx % 2 === 0 ? 1 : -1;
      const span = 3 + (ch.idx % 3);
      const goals = [];
      let k = bestIdx;
      for (let s = 0; s < span; s++) {
        k += dir;
        if (k < 0 || k >= bestP.length) break;
        goals.push(bestP[k]);
      }
      if (goals.length < 2) {
        k = bestIdx;
        for (let s = 0; s < span; s++) {
          k -= dir;
          if (k < 0 || k >= bestP.length) break;
          goals.push(bestP[k]);
        }
      }
      const route = tryGoalSequence(goals);
      if (route && route.total >= 9.0) return route;
    }

    let bestFallback = null;
    const baseAng = ch.homeRy || 0;
    const angles = [
      baseAng, baseAng + Math.PI, baseAng + 0.45, baseAng - 0.45,
      baseAng + Math.PI / 2, baseAng - Math.PI / 2, baseAng + 1.0, baseAng - 1.0,
    ];
    for (const ang of angles) {
      const dx = Math.sin(ang), dz = Math.cos(ang);
      for (const dist of [26, 20, 15, 11, 8.5, 6.0]) {
        const gx = sx + dx * dist, gz = sz + dz * dist;
        if (!isGroundClear(gx, gz, pad)) continue;
        const leg = buildClearLeg(sx, sz, gx, gz, pad);
        if (!leg) continue;
        const comp = compilePath(leg);
        if (!bestFallback || comp.total > bestFallback.total) {
          bestFallback = comp;
          if (comp.total >= 14.0) return bestFallback;
        }
        break;
      }
    }
    return bestFallback;
  };

  const assignRoutes = () => {
    const walkers = [];
    let movingCount = 0, bridgeMoving = 0, minLen = Infinity, maxLen = 0, sumLen = 0;
    for (let i = 0; i < civHandles.length; i++) {
      const ch = civHandles[i];
      let path = null;
      let paired = false;
      if (ch.deckY == null && i > 0 && walkers[i - 1]?.path && civHandles[i - 1].deckY == null) {
        const prev = civHandles[i - 1];
        if (Math.hypot(ch.homeX - prev.homeX, ch.homeZ - prev.homeZ) < 1.35 && walkers[i - 1].path.total >= 10.0) {
          path = walkers[i - 1].path;
          paired = true;
        }
      }
      if (!path) {
        if (ch.deckY != null) path = buildBridgeRoute(ch);
        else path = buildGroundRoute(ch, 0.42) || buildGroundRoute(ch, 0.28) || buildGroundRoute(ch, 0.22);
      }
      const speed = paired
        ? walkers[i - 1].speed
        : 0.98 + ((ch.idx * 17) % 9) * 0.045; // 0.98 - 1.34 m/s natural Parisian stroll
      const pauseDur = paired
        ? walkers[i - 1].pauseDur
        : 1.5 + ((ch.idx * 13) % 6) * 0.42;
      const walkDur = path ? path.total / speed : 0;
      const cycleDur = path ? 2 * (walkDur + pauseDur) : 1;
      const phaseOffset = paired
        ? (walkers[i - 1].phaseOffset + 1.55) % cycleDur
        : ((((ch.idx * 0.3719) % 1) + 1) % 1) * cycleDur;
      if (path) {
        movingCount++;
        if (ch.deckY != null) bridgeMoving++;
        if (path.total < minLen) minLen = path.total;
        if (path.total > maxLen) maxLen = path.total;
        sumLen += path.total;
      }
      walkers.push({ ...ch, path, speed, pauseDur, walkDur, cycleDur, phaseOffset });
    }
    return {
      walkers,
      stats: {
        total: walkers.length,
        moving: movingCount,
        bridgeMoving,
        groundMoving: movingCount - bridgeMoving,
        anglers: anglers.length,
        minLen: Number.isFinite(minLen) ? +minLen.toFixed(2) : 0,
        avgLen: movingCount ? +(sumLen / movingCount).toFixed(2) : 0,
        maxLen: +maxLen.toFixed(2),
      },
    };
  };

  let built = assignRoutes();
  let walkers = built.walkers;
  let revalidatedAfterLoad = false;

  // Re-validate once after late GLB solids (Louvre, Conciergerie, Trocadéro) have been stamped by Game.loadMission!
  const revalidateLateSolids = () => {
    if (revalidatedAfterLoad || !world.grid) return;
    revalidatedAfterLoad = true;
    let fixed = 0;
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      if (w.deckY != null) continue;
      let bad = !w.path;
      if (w.path) {
        const pts = w.path.pts;
        for (let s = 1; s < pts.length && !bad; s++) {
          if (!isSegClear(pts[s - 1][0], pts[s - 1][1], pts[s][0], pts[s][1], 0.30)) bad = true;
        }
      }
      if (!bad) continue;
      let np = buildGroundRoute(w, 0.38) || buildGroundRoute(w, 0.28) || buildGroundRoute(w, 0.22);
      if (!np) {
        // Join the nearest verified clear ground walker's route in the same neighborhood so 100% walk cleanly off lawns/obstacles!
        let best = null, bestD = 32;
        for (const o of walkers) {
          if (o !== w && o.deckY == null && o.path && o.path.total >= 8) {
            const d = Math.hypot(o.homeX - w.homeX, o.homeZ - w.homeZ);
            if (d < bestD) { bestD = d; best = o.path; }
          }
        }
        np = best;
      }
      if (np) {
        w.path = np;
        w.walkDur = np.total / w.speed;
        w.cycleDur = 2 * (w.walkDur + w.pauseDur);
        w.phaseOffset = ((((w.idx * 0.3719) % 1) + 1) % 1) * w.cycleDur;
        w.posedAtT = -1;
        fixed++;
      } else {
        w.path = null;
      }
    }
    if (fixed > 0) {
      let minLen = Infinity, maxLen = 0, sumLen = 0, moving = 0, bridgeMoving = 0;
      for (const w of walkers) {
        if (!w.path) continue;
        moving++;
        if (w.deckY != null) bridgeMoving++;
        if (w.path.total < minLen) minLen = w.path.total;
        if (w.path.total > maxLen) maxLen = w.path.total;
        sumLen += w.path.total;
      }
      built.stats = {
        total: walkers.length, moving, bridgeMoving, groundMoving: moving - bridgeMoving, anglers: anglers.length,
        minLen: Number.isFinite(minLen) ? +minLen.toFixed(2) : 0,
        avgLen: moving ? +(sumLen / moving).toFixed(2) : 0,
        maxLen: +maxLen.toFixed(2),
      };
      if (world._m15Civilians) world._m15Civilians.stats = built.stats;
    }
  };

  // --- 4. DETERMINISTIC POSE & FRUSTUM-CULLED ANIMATION UPDATER ---
  const lerpAngle = (a, b, t) => {
    const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return a + diff * t;
  };
  const tGroundY = () => (typeof world.terrain?.groundY === 'function' ? world.terrain.groundY : null);
  const frustum = new THREE.Frustum();
  const projScreenMat = new THREE.Matrix4();
  const testSphere = new THREE.Sphere(new THREE.Vector3(), 2.8);

  const pickLod = (camera) => {
    if (!camera) return 'LOD1';
    if (camera.isPerspectiveCamera) return 'LOD0';
    // Orthographic camera: vertical world span = (top - bottom) / zoom; approximate CSS px/m at ~960px height
    if (camera.isOrthographicCamera && camera.zoom > 0) {
      const worldH = Math.abs((camera.top - camera.bottom) / camera.zoom);
      const pxPerM = worldH > 0 ? 960 / worldH : 35;
      return pxPerM >= 45 ? 'LOD0' : pxPerM >= 22 ? 'LOD1' : 'LOD2';
    }
    return 'LOD1';
  };

  const N_W = walkers.length;
  const _wPx = new Float64Array(N_W);
  const _wPz = new Float64Array(N_W);
  const _wNomX = new Float64Array(N_W);
  const _wNomZ = new Float64Array(N_W);
  const _wVx = new Float64Array(N_W);
  const _wVz = new Float64Array(N_W);
  const _wHead = new Float64Array(N_W);
  const _wWalk = new Float64Array(N_W);
  const _wTrav = new Float64Array(N_W);
  const _wDx = new Float64Array(N_W);
  const _wDz = new Float64Array(N_W);
  // Persistent temporal smoothing buffers (kills sudden sideways snaps, oscillation & chaotic bouncing around Notre-Dame!)
  const _wOffX = new Float64Array(N_W);
  const _wOffZ = new Float64Array(N_W);
  const _wOvX = new Float64Array(N_W), _wOvZ = new Float64Array(N_W);
  const _wPrevX = new Float64Array(N_W);
  const _wPrevZ = new Float64Array(N_W);
  const _wSmoothHead = new Float64Array(N_W);
  const _obsX = new Float64Array(96), _obsZ = new Float64Array(96), _obsY = new Float64Array(96), _obsR = new Float64Array(96);
  // (art pass 1, fix round) obstacle step-aside state: path point, smoothed path tangent (direction of increasing
  // distance), walking direction (+1 out, -1 back, 0 paused), lane offset along the path normal; the step-aside offset
  // along that normal, its rate, and the side held for the current encounter (+1 / -1 along the normal, 0 none)
  const _wBx = new Float64Array(N_W), _wBz = new Float64Array(N_W);
  const _wTx = new Float64Array(N_W), _wTz = new Float64Array(N_W);
  const _wDir = new Int8Array(N_W), _wDist = new Float64Array(N_W);
  const _wLane = new Float64Array(N_W), _wLaneS = new Float64Array(N_W), _wLaneV = new Float64Array(N_W);
  const _sL = new Float64Array(N_W), _sV = new Float64Array(N_W), _sSide = new Int8Array(N_W);
  let _lastCivT = -1e9;

  const canPlaceWalker = (w, cx, cz) => {
    if (w.deckY != null && w.path?.bridge) {
      const br = w.path.bridge;
      const dx = cx - br.x, dz = cz - br.z;
      const uBr = dx * br.c + dz * br.s;
      const vBr = -dx * br.s + dz * br.c;
      if (Math.abs(uBr) > br.hw - br.ramp * 0.92 || Math.abs(vBr) > br.hd - 0.50) return false;
      return !hitsCollider(cx, cz, bridgeColliders, 0.42);
    }
    return isGroundClear(cx, cz, 0.24);
  };

  const updateCivilians = (t, camera = null, forceAll = false) => {
    const gyFn = tGroundY();
    const useFrustum = !!camera && !forceAll;
    if (useFrustum) {
      camera.updateMatrixWorld?.();
      projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreenMat);
    }
    const wantLod = pickLod(camera);
    const dt = t - _lastCivT;
    // (fix round) a live step integrates the walkers' offsets; a jump in time (load, seek, a long stall) re-solves them
    // from scratch; anything else (paused, or the clock a hair behind the last frame) holds them as they are - a clock
    // that stepped back a sixtieth of a second used to snap every offset to its solved value
    const isSmoothStep = dt > 0 && dt <= 0.45;
    const isJump = !(_lastCivT > -1e8) || dt > 0.45 || dt < -0.1;

    // Pass 1: Compute nominal deterministic positions, headings, velocities & natural Parisian right-hand lane keeping!
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      let px = w.homeX, pz = w.homeZ, heading = w.homeRy, walkAmt = 0, totalTravel = 0;
      let _pathDist = 0, _pathDir = 0;

      if (w.path) {
        const { path, walkDur, pauseDur, cycleDur, phaseOffset, speed } = w;
        const u = ((t + phaseOffset) % cycleDur + cycleDur) % cycleDur;
        let dist = 0, dir = 1;
        if (u < walkDur) {
          dist = u * speed;
          dir = 1;
          totalTravel = dist;
          walkAmt = Math.min(1, u / 0.45, (walkDur - u) / 0.45);
        } else if (u < walkDur + pauseDur) {
          dist = path.total;
          totalTravel = path.total;
          walkAmt = 0;
          const pT = u - walkDur;
          const pA = samplePolyline(path, Math.max(0, path.total - 0.6));
          const pB = samplePolyline(path, path.total);
          const hFwd = Math.atan2(pB[0] - pA[0], pB[1] - pA[1]);
          const tf = Math.max(0, Math.min(1, (pT - (pauseDur - 0.75)) / 0.75));
          heading = lerpAngle(hFwd, hFwd + Math.PI, tf * tf * (3 - 2 * tf));
        } else if (u < 2 * walkDur + pauseDur) {
          const legT = u - (walkDur + pauseDur);
          dist = path.total - legT * speed;
          dir = -1;
          totalTravel = path.total + legT * speed;
          walkAmt = Math.min(1, legT / 0.45, (walkDur - legT) / 0.45);
        } else {
          dist = 0;
          totalTravel = path.total * 2;
          walkAmt = 0;
          const pT = u - (2 * walkDur + pauseDur);
          const pA = samplePolyline(path, 0);
          const pB = samplePolyline(path, Math.min(path.total, 0.6));
          const hFwd = Math.atan2(pB[0] - pA[0], pB[1] - pA[1]);
          const tf = Math.max(0, Math.min(1, (pT - (pauseDur - 0.75)) / 0.75));
          heading = lerpAngle(hFwd + Math.PI, hFwd, tf * tf * (3 - 2 * tf));
        }
        [px, pz] = samplePolyline(path, dist);
        _pathDist = dist; _pathDir = dir;
        if (walkAmt > 0.001) {
          const d0 = Math.max(0, Math.min(path.total, dist - dir * 0.55));
          const d1 = Math.max(0, Math.min(path.total, dist + dir * 0.60));
          const p0 = samplePolyline(path, d0);
          const p1 = samplePolyline(path, d1);
          const tdx = p1[0] - p0[0], tdz = p1[1] - p0[1];
          if (tdx * tdx + tdz * tdz > 1e-6) heading = Math.atan2(tdx, tdz);
        }
      }
      // Natural Parisian right-hand lane keeping (+0.42 m to walker's own right when clear -> automatic orderly 2-way sidewalk lanes!)
      // (art pass 1, fix round: the lane offset was taken or dropped from one frame to the next where the kerb or a
      // bench came within reach - a 0.42 m sideways jump; it now eases in and out at 0.33 m/s along the path normal,
      // dropped already where the lane is blocked a stride ahead)
      const fX = Math.sin(heading), fZ = Math.cos(heading);
      let laneX = px, laneZ = pz;
      _wBx[i] = px; _wBz[i] = pz; _wDir[i] = 0; _wTx[i] = 0; _wTz[i] = 0; _wLane[i] = 0;
      if (w.path && w.path.total > 0.2) {
        const dist = _pathDist;
        const q0 = samplePolyline(w.path, Math.max(0, dist - 0.55)), q1 = samplePolyline(w.path, Math.min(w.path.total, dist + 0.6));
        const tl = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
        if (tl > 1e-4) {
          const Tx = (q1[0] - q0[0]) / tl, Tz = (q1[1] - q0[1]) / tl, Nx = -Tz, Nz = Tx;
          _wTx[i] = Tx; _wTz[i] = Tz;
          _wDir[i] = walkAmt > 0.05 ? _pathDir : 0;
          _wDist[i] = dist;
          let tgt = 0;
          if (w.deckY == null && walkAmt > 0.05) {
            const off = 0.42 * walkAmt * _pathDir, qa = samplePolyline(w.path, dist + _pathDir * 0.9);
            if (canPlaceWalker(w, px + Nx * off, pz + Nz * off) && canPlaceWalker(w, qa[0] + Nx * off, qa[1] + Nz * off)) tgt = off;
          }
          let ls = _wLaneS[i];
          if (isSmoothStep) {
            const vd = Math.max(-0.33, Math.min(0.33, (tgt - ls) * 2.0));
            _wLaneV[i] += Math.max(-1.0 * dt, Math.min(1.0 * dt, vd - _wLaneV[i]));
            ls += _wLaneV[i] * dt;
          } else if (isJump) { ls = tgt; _wLaneV[i] = 0; }
          if (ls && !canPlaceWalker(w, px + Nx * ls, pz + Nz * ls)) {
            const back = ls - Math.sign(ls) * Math.min(Math.abs(ls), 0.33 * Math.max(dt, 1 / 60));
            // (easing back may brush a kerb's margin for a moment, never off walkable ground)
            const okBack = canPlaceWalker(w, px + Nx * back, pz + Nz * back) || (w.deckY == null && isGroundClear(px + Nx * back, pz + Nz * back, 0.05));
            ls = okBack ? back : canPlaceWalker(w, px + Nx * ls * 0.5, pz + Nz * ls * 0.5) ? ls * 0.5 : 0;
            _wLaneV[i] = 0;
          }
          _wLaneS[i] = ls; _wLane[i] = ls;
          laneX = px + Nx * ls; laneZ = pz + Nz * ls;
        }
      }
      _wNomX[i] = laneX;
      _wNomZ[i] = laneZ;
      _wPx[i] = laneX;
      _wPz[i] = laneZ;
      _wHead[i] = heading;
      _wVx[i] = fX * (w.speed || 1.1) * walkAmt;
      _wVz[i] = fZ * (w.speed || 1.1) * walkAmt;
      _wWalk[i] = walkAmt;
      _wTrav[i] = totalTravel;
    }

    // Pass 2: Smart predictive Time-To-Closest-Approach (TTCA) steering, polite overtaking & collision-free personal space!
    const LOOK_DIST = 3.60;
    const PASS_DIST = 2.65;
    const MIN_SEP = 1.08;
    // (art pass 1) the squad, the garrison and their bodies are obstacles too: pedestrians walked straight through a man
    // lying in the street, a crawling commando or a sentry at his post. Read-only (the walkers step round them; the
    // sim never sees the pedestrians). Standing men 0.5 m, men lying or crawling 0.9 m (half a body and a bit).
    let nObs = 0;
    const units = [world.commandos, world.enemies];
    for (const list of units) {
      if (!list) continue;
      for (const u of list) {
        if (!u || u.removed || u.vehicle || u.state === 'inVehicle' || u.underwater || u.stance === 'swim' || u.stance === 'dive') continue;
        if (!Number.isFinite(u.x) || !Number.isFinite(u.z)) continue;
        const lying = !u.alive || u.stance === 'crawl' || u.stance === 'downed' || u.state === 'carried';
        if (u.state === 'carried') continue;
        if (nObs >= _obsX.length) break;
        _obsX[nObs] = u.x; _obsZ[nObs] = u.z; _obsY[nObs] = u.y || 0; _obsR[nObs] = lying ? 0.9 : 0.5; nObs++;
      }
    }
    // a place a walker may stand on that also keeps clear of them (the later passes - walkers making room for each
    // other, the smoothing - must not push a walker back into a man he stepped round)
    const canPlaceAvoid = (w, cx, cz) => {
      if (!canPlaceWalker(w, cx, cz)) return false;
      const yi = w.deckY != null ? w.deckY : 0.14;
      for (let k = 0; k < nObs; k++) {
        const r = _obsR[k] + 0.24, dx = cx - _obsX[k], dz = cz - _obsZ[k];
        if (dx * dx + dz * dz < r * r && Math.abs(_obsY[k] - yi) <= 1.2) return false;
      }
      return true;
    };
    // Pass 1b (art pass 1, fix round): step aside round them. One side per encounter, held until the walker is past
    // (the obstacles in his way decide it once: the smaller step, his right on a tie, a side whose ground is clear along
    // the passage), and the step itself drives a per-walker offset along the path normal limited in rate (0.34 m/s, a
    // drift that starts early) and acceleration (1 m/s^2): no re-picking the side every frame, no snapping (the first
    // version zigzagged). Standing men need 0.5 + 0.36 m centre to centre, men lying or crawling 0.9 + 0.36 m.
    const SA_V = 0.34, SA_A = 1.0;
    const stepAside = (i, wantDt) => {
      const w = walkers[i];
      const Tx = _wTx[i], Tz = _wTz[i], dir = _wDir[i];
      if (!Tx && !Tz) { _sL[i] = 0; _sV[i] = 0; _sSide[i] = 0; return; }
      const Nx = -Tz, Nz = Tx;
      const bx = _wBx[i], bz = _wBz[i], B = _wLane[i];
      const yi = w.deckY != null ? w.deckY : 0.14;
      const spd = w.speed || 1.1;
      let lo = 0, hi = 0, nC = 0, farAhead = 0, nearAhead = 1e9;
      if (dir !== 0) {
        const fX = Tx * dir, fZ = Tz * dir;
        for (let k = 0; k < nObs; k++) {
          const R = _obsR[k] + 0.36;
          const look = R + spd * (R / SA_V + SA_V / SA_A) + 0.5;
          const dx = _obsX[k] - bx, dz = _obsZ[k] - bz;
          if (dx > look || dx < -look || dz > look || dz < -look) continue;
          if (Math.abs(_obsY[k] - yi) > 1.2) continue;
          const ahead = dx * fX + dz * fZ;
          if (ahead > look || ahead < -(R * 0.7 + 0.3)) continue;
          const lat = dx * Nx + dz * Nz - B;           // obstacle across the walker's lane line (along the normal)
          // in his way: within reach of his lane line, or of where he walks now (still easing back from a step)
          if ((lat >= R || lat <= -R) && (lat - _sL[i] >= R || lat - _sL[i] <= -R)) continue;
          const up = lat + R, dn = lat - R;             // offsets that clear it on the + / - side of the normal
          if (!nC || up > hi) hi = up;
          if (!nC || dn < lo) lo = dn;
          if (ahead > farAhead) farAhead = ahead;
          if (ahead < nearAhead) nearAhead = ahead;
          nC++;
        }
      }
      let target = 0;
      if (dir === 0) target = _sL[i];                  // turning at a route end: stay put, keep the side
      else if (!nC) _sSide[i] = 0;
      else {
        if (!_sSide[i]) {
          // choose once: the smaller move from where he is, his own right on a near tie; then the ground along the
          // passage must be clear on that side, else the other, else the side with more clear ground, shortened
          const right = dir || 1;                        // +1: his right is +normal
          const cur = _sL[i];
          let pref = Math.abs(hi - cur) + 0.15 < Math.abs(lo - cur) ? 1 : Math.abs(lo - cur) + 0.15 < Math.abs(hi - cur) ? -1 : right;
          const clearOn = (off) => {
            let ok = 0, n = 0;
            for (let a = 0.4; a <= farAhead + 1.4; a += 0.5) {
              const q = samplePolyline(w.path, _wDist[i] + dir * a);
              n++; if (canPlaceWalker(w, q[0] + Nx * (B + off), q[1] + Nz * (B + off))) ok++;
            }
            return n ? ok / n : 1;
          };
          const cp = clearOn(pref > 0 ? hi : lo);
          if (cp < 1) {
            const co = clearOn(pref > 0 ? lo : hi);
            if (co > cp) pref = -pref;
          }
          _sSide[i] = pref;
        }
        target = _sSide[i] > 0 ? Math.max(0, hi) : Math.min(0, lo);
      }
      // the offset must stay on ground he may stand on a stride or two ahead too: shorten the target early (the rate
      // limit then eases him back in time) instead of snapping back when the route brushes a kerb or a lamp
      if (dir !== 0 && (target || _sL[i])) {
        const okAhead = (L) => {
          for (const a of [0, 0.6, 1.2]) { const q = samplePolyline(w.path, _wDist[i] + dir * a); if (!canPlaceWalker(w, q[0] + Nx * (B + L), q[1] + Nz * (B + L))) return false; }
          return true;
        };
        if (target && !okAhead(target)) { let t2 = 0; for (const f of [0.75, 0.5, 0.25]) if (okAhead(target * f)) { t2 = target * f; break; } target = t2; }
        else if (!target && Math.abs(_sL[i]) > 0.02 && !okAhead(_sL[i])) target = 0;
      }
      if (wantDt && !target && !_sL[i] && !_sV[i]) return;   // nothing to step round, none left to ease out of
      if (!wantDt) {                                    // a jump in time (load, seek): be where he would be
        _sL[i] = target; _sV[i] = 0;
      } else {
        // an obstacle met late (round a corner, just off a route end) gets a quicker step: the speed that still clears
        // it before he is level with it, up to 0.65 m/s
        let VMAX = SA_V, ACC = SA_A;
        if (nC && nearAhead < 1e8 && Math.abs(target - _sL[i]) > 0.02) {
          const tReach = Math.max(0.35, (nearAhead - 0.2) / spd);
          VMAX = Math.min(0.65, Math.max(SA_V, (Math.abs(target - _sL[i]) / tReach) * 1.2));
          ACC = Math.max(SA_A, VMAX * 3);
        }
        const dt = wantDt;
        const vDes = Math.max(-VMAX, Math.min(VMAX, (target - _sL[i]) * 1.6));
        const dv = Math.max(-ACC * dt, Math.min(ACC * dt, vDes - _sV[i]));
        const v = _sV[i] + dv, nL = _sL[i] + v * dt;
        // never onto ground a walker may not stand on: the new offset, else hold the last one, else ease back toward
        // the lane at the same limited rate, else (rare: the route itself moved under him) the largest offset that is
        const ok = (L) => canPlaceWalker(w, _wNomX[i] + Nx * L, _wNomZ[i] + Nz * L);
        if (ok(nL)) { _sL[i] = nL; _sV[i] = v; }
        else {
          _sV[i] = 0;
          if (!ok(_sL[i])) {
            const back = _sL[i] - Math.sign(_sL[i]) * Math.min(Math.abs(_sL[i]), VMAX * dt);
            // (easing back may brush a kerb's margin for a moment, never off walkable ground)
            if (ok(back) || (w.deckY == null && isGroundClear(_wNomX[i] + Nx * back, _wNomZ[i] + Nz * back, 0.05))) _sL[i] = back;
            else {
              let best = 0;
              for (let f = 0.75; f > 0.1; f -= 0.25) if (ok(_sL[i] * f)) { best = _sL[i] * f; break; }
              _sL[i] = best;
            }
          }
        }
      }
      if (_sL[i]) {
        const ox = Nx * _sL[i], oz = Nz * _sL[i];
        _wNomX[i] += ox; _wNomZ[i] += oz; _wPx[i] += ox; _wPz[i] += oz;
      }
    };
    if (isSmoothStep || isJump) {
      const wantDt = isSmoothStep ? dt : 0;
      for (let i = 0; i < walkers.length; i++) stepAside(i, wantDt);
    } else {
      // paused (or the clock a hair behind): the offsets stay as they are
      for (let i = 0; i < walkers.length; i++) {
        if (!_sL[i] || (!_wTx[i] && !_wTz[i])) continue;
        const ox = -_wTz[i] * _sL[i], oz = _wTx[i] * _sL[i];
        _wNomX[i] += ox; _wNomZ[i] += oz; _wPx[i] += ox; _wPz[i] += oz;
      }
    }
    for (let iter = 0; iter < 4; iter++) {
      _wDx.fill(0);
      _wDz.fill(0);
      for (let i = 0; i < walkers.length; i++) {
        const wi = walkers[i];
        const xi = _wPx[i], zi = _wPz[i];
        const onBrI = wi.deckY != null;
        for (let j = i + 1; j < walkers.length; j++) {
          const wj = walkers[j];
          if (onBrI !== (wj.deckY != null)) continue;
          const dx = xi - _wPx[j];
          if (dx > LOOK_DIST || dx < -LOOK_DIST) continue;
          const dz = zi - _wPz[j];
          if (dz > LOOK_DIST || dz < -LOOK_DIST) continue;
          const d2 = dx * dx + dz * dz;
          if (d2 >= LOOK_DIST * LOOK_DIST) continue;
          const d = Math.sqrt(d2);

          // Forward & walker-right vectors: fwd=(sin h, cos h), right=(-cos h, sin h)
          const fiX = Math.sin(_wHead[i]), fiZ = Math.cos(_wHead[i]);
          const fjX = Math.sin(_wHead[j]), fjZ = Math.cos(_wHead[j]);
          const riX = -fiZ, riZ = fiX;
          const rjX = -fjZ, rjZ = fjX;

          // 1) Predictive TTCA early yield & overtaking (iter 0 only -> smooth gradual arcs, NEVER last-second jerks!)
          if (iter === 0 && d > 0.01) {
            const rvx = _wVx[i] - _wVx[j], rvz = _wVz[i] - _wVz[j];
            const rv2 = rvx * rvx + rvz * rvz;
            const tca = rv2 > 1e-4 ? Math.max(0, Math.min(2.6, -(dx * rvx + dz * rvz) / rv2)) : 0;
            const cxD = dx + rvx * tca, czD = dz + rvz * tca;
            const missD = Math.hypot(cxD, czD);
            const headingDot = fiX * fjX + fiZ * fjZ;

            if (missD < 1.28 && (tca > 0.05 || d < PASS_DIST)) {
              const urgency = Math.max(0, Math.min(1, (1.28 - missD) / 0.85))
                * Math.max(0, Math.min(1, (LOOK_DIST - d) / (LOOK_DIST - 0.85)));
              const smooth = urgency * urgency * (3 - 2 * urgency);
              if (headingDot < 0.35) {
                // Approaching head-on or crossing: both pedestrians calmly glide to their own right!
                const step = smooth * 0.52;
                _wDx[i] += riX * step; _wDz[i] += riZ * step;
                _wDx[j] += rjX * step; _wDz[j] += rjZ * step;
              } else {
                // Same-direction overtaking: trailing/faster walker gently passes on the left while leading walker holds right!
                const iAhead = (dx * fiX + dz * fiZ) >= 0;
                const step = smooth * 0.56;
                if (iAhead) {
                  _wDx[i] += riX * (step * 0.35); _wDz[i] += riZ * (step * 0.35);
                  _wDx[j] -= rjX * step;          _wDz[j] -= rjZ * step;
                } else {
                  _wDx[i] -= riX * step;          _wDz[i] -= riZ * step;
                  _wDx[j] += rjX * (step * 0.35); _wDz[j] += rjZ * (step * 0.35);
                }
              }
            }
          }

          // 2) Guaranteed personal-space separation whenever center-to-center < MIN_SEP (1.08 m -> zero shoulder clipping!)
          if (d < MIN_SEP) {
            let nx, nz;
            if (d > 1e-4) {
              nx = dx / d;
              nz = dz / d;
            } else {
              nx = riX;
              nz = riZ;
            }
            const push = (MIN_SEP - d) * 0.54;
            _wDx[i] += nx * push;
            _wDz[i] += nz * push;
            _wDx[j] -= nx * push;
            _wDz[j] -= nz * push;
          }
        }
      }
      // Apply displacements with strict walkability/building/water/bridge-parapet guard (NO erratic -ox sign flipping!)
      for (let i = 0; i < walkers.length; i++) {
        const ox = _wDx[i], oz = _wDz[i];
        if (ox * ox + oz * oz < 1e-8) continue;
        const w = walkers[i];
        const tx = _wPx[i] + ox, tz = _wPz[i] + oz;
        const ex = tx - _wNomX[i], ez = tz - _wNomZ[i];
        const eLen = Math.hypot(ex, ez);
        const cap = eLen > 1.45 ? 1.45 / eLen : 1.0;
        const cx = _wNomX[i] + ex * cap, cz = _wNomZ[i] + ez * cap;
        if (canPlaceAvoid(w, cx, cz)) {
          _wPx[i] = cx;
          _wPz[i] = cz;
        } else if (canPlaceAvoid(w, _wPx[i] + ox * 0.5, _wPz[i] + oz * 0.5)) {
          _wPx[i] += ox * 0.5;
          _wPz[i] += oz * 0.5;
        } else if (canPlaceAvoid(w, _wPx[i] + ox * 0.25, _wPz[i] + oz * 0.25)) {
          _wPx[i] += ox * 0.25;
          _wPz[i] += oz * 0.25;
        }
      }
    }

    // Pass 2b: Exponential temporal smoothing of avoidance offset during live playback (ZERO sideways jitter/snapping!)
    if (isSmoothStep) {
      // (fix round) the solved offset is followed by a second-order filter: speed up to 1.4 m/s, acceleration up to
      // 5 m/s^2 (was a 15 %-a-frame exponential: a solved place that moved 1 m dragged the walker 22 cm in one frame)
      const OV = 1.4, OA = 5.0 * dt;
      for (let i = 0; i < walkers.length; i++) {
        const w = walkers[i];
        const tgtOx = _wPx[i] - _wNomX[i];
        const tgtOz = _wPz[i] - _wNomZ[i];
        let vdx = (tgtOx - _wOffX[i]) * 3.0, vdz = (tgtOz - _wOffZ[i]) * 3.0;
        const vl = Math.hypot(vdx, vdz); if (vl > OV) { vdx *= OV / vl; vdz *= OV / vl; }
        let ax = vdx - _wOvX[i], az = vdz - _wOvZ[i];
        const al = Math.hypot(ax, az); if (al > OA) { ax *= OA / al; az *= OA / al; }
        const nvx = _wOvX[i] + ax, nvz = _wOvZ[i] + az;
        const smOx = _wOffX[i] + nvx * dt, smOz = _wOffZ[i] + nvz * dt;
        const sx = _wNomX[i] + smOx, sz = _wNomZ[i] + smOz;
        if (canPlaceAvoid(w, sx, sz)) {
          _wOffX[i] = smOx; _wOffZ[i] = smOz; _wOvX[i] = nvx; _wOvZ[i] = nvz;
          _wPx[i] = sx; _wPz[i] = sz;
        } else {
          // blocked: by a man he keeps clear of, slide round him (the place pushed out to the edge of his ring); else
          // brake (half the speed), else hold the offset, else let it drift back toward the route a little; only then
          // take the solved place (a hold that alternated with a 10 % drift made walkers shiver beside a commando)
          const cands = [];
          if (canPlaceWalker(w, sx, sz)) {
            for (let k = 0; k < nObs; k++) {
              const r = _obsR[k] + 0.25, ex = sx - _obsX[k], ez = sz - _obsZ[k], el = Math.hypot(ex, ez);
              if (el >= r || el < 1e-4) continue;
              cands.push([_obsX[k] + ex / el * r - _wNomX[i], _obsZ[k] + ez / el * r - _wNomZ[i], 0.5]);
              break;
            }
          }
          cands.push([_wOffX[i] + nvx * 0.5 * dt, _wOffZ[i] + nvz * 0.5 * dt, 0.5], [_wOffX[i], _wOffZ[i], 0], [_wOffX[i] * 0.98, _wOffZ[i] * 0.98, 0]);
          let done = false;
          for (const [ox, oz, kv] of cands) {
            if (!canPlaceAvoid(w, _wNomX[i] + ox, _wNomZ[i] + oz)) continue;
            _wOffX[i] = ox; _wOffZ[i] = oz; _wOvX[i] = nvx * kv; _wOvZ[i] = nvz * kv;
            _wPx[i] = _wNomX[i] + ox; _wPz[i] = _wNomZ[i] + oz; done = true; break;
          }
          if (!done) { _wOffX[i] = tgtOx; _wOffZ[i] = tgtOz; _wOvX[i] = 0; _wOvZ[i] = 0; }
        }
        // Physical step-speed clamp so no walker ever snaps or teleports sideways in a single frame!
        const mx = _wPx[i] - _wPrevX[i], mz = _wPz[i] - _wPrevZ[i];
        const mLen = Math.hypot(mx, mz);
        const maxStep = Math.max(0.28, (w.speed || 1.15) * 1.55 * dt);
        if (mLen > maxStep && mLen < 4.0) {
          const cx = _wPrevX[i] + (mx / mLen) * maxStep;
          const cz = _wPrevZ[i] + (mz / mLen) * maxStep;
          if (canPlaceAvoid(w, cx, cz)) {
            _wPx[i] = cx; _wPz[i] = cz;
            _wOffX[i] = cx - _wNomX[i]; _wOffZ[i] = cz - _wNomZ[i];
          }
        }
      }
      // Final fast post-smooth personal-space guard so damping never allows a momentary overlap
      for (let i = 0; i < walkers.length; i++) {
        const wi = walkers[i], onBrI = wi.deckY != null;
        for (let j = i + 1; j < walkers.length; j++) {
          const wj = walkers[j];
          if (onBrI !== (wj.deckY != null)) continue;
          const dx = _wPx[i] - _wPx[j], dz = _wPz[i] - _wPz[j];
          const d2 = dx * dx + dz * dz;
          if (d2 >= 0.88 * 0.88) continue;
          const d = Math.sqrt(d2) || 1e-4;
          const push = Math.min(0.03, (0.92 - d) * 0.4);   // (fix round: at most 3 cm a frame, was a snap)
          const nx = dx / d, nz = dz / d;
          if (canPlaceAvoid(wi, _wPx[i] + nx * push, _wPz[i] + nz * push)) {
            _wPx[i] += nx * push; _wPz[i] += nz * push;
            _wOffX[i] = _wPx[i] - _wNomX[i]; _wOffZ[i] = _wPz[i] - _wNomZ[i];
            // (and no speed left toward the other: the filter would only pull him back in next frame)
            const vn = _wOvX[i] * nx + _wOvZ[i] * nz; if (vn < 0) { _wOvX[i] -= nx * vn; _wOvZ[i] -= nz * vn; }
          }
          if (canPlaceAvoid(wj, _wPx[j] - nx * push, _wPz[j] - nz * push)) {
            _wPx[j] -= nx * push; _wPz[j] -= nz * push;
            _wOffX[j] = _wPx[j] - _wNomX[j]; _wOffZ[j] = _wPz[j] - _wNomZ[j];
            const vn = _wOvX[j] * nx + _wOvZ[j] * nz; if (vn > 0) { _wOvX[j] -= nx * vn; _wOvZ[j] -= nz * vn; }
          }
        }
      }
    } else if (isJump) {
      for (let i = 0; i < walkers.length; i++) {
        _wOffX[i] = _wPx[i] - _wNomX[i];
        _wOffZ[i] = _wPz[i] - _wNomZ[i];
        _wOvX[i] = 0; _wOvZ[i] = 0;
      }
    } else {
      // held: where the last live frame left them (no snap to the solved places when the game pauses)
      for (let i = 0; i < walkers.length; i++) { _wPx[i] = _wNomX[i] + _wOffX[i]; _wPz[i] = _wNomZ[i] + _wOffZ[i]; }
    }

    // Pass 3: Apply final collision-free positions, natural velocity-aligned heading & LOD/animation pose
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const px = _wPx[i], pz = _wPz[i];
      let heading = _wHead[i];
      const walkAmt = _wWalk[i], totalTravel = _wTrav[i];

      // Orient body smoothly along actual movement vector (zero crab-walking, zero jerky heading snaps!)
      if (isSmoothStep) {
        if (walkAmt > 0.15) {
          const mvx = px - _wPrevX[i], mvz = pz - _wPrevZ[i];
          if (mvx * mvx + mvz * mvz > 1e-5) {
            heading = Math.atan2(mvx, mvz);
          }
        }
        const kHead = 1 - Math.exp(-6.5 * dt);
        heading = lerpAngle(_wSmoothHead[i], heading, kHead);
      } else if (!isJump && !forceAll) {
        heading = _wSmoothHead[i];   // held (paused): as the last live frame left him
      } else if (walkAmt > 0.15) {
        const sx = px - _wNomX[i], sz = pz - _wNomZ[i];
        if (sx * sx + sz * sz > 0.0064) {
          const rightDot = sx * (-Math.cos(heading)) + sz * Math.sin(heading);
          heading += Math.max(-0.26, Math.min(0.26, rightDot * 0.38));
        }
      }
      _wPrevX[i] = px;
      _wPrevZ[i] = pz;
      _wSmoothHead[i] = heading;

      let baseY = w.deckY != null ? w.deckY : 0.14;
      if (w.deckY != null && w.path?.bridge) {
        const br = w.path.bridge;
        const uBr = (px - br.x) * br.c + (pz - br.z) * br.s;
        const k = Math.min(1, Math.max(0, (br.hw - Math.abs(uBr)) / br.ramp));
        baseY = w.deckY * k * k * (3 - 2 * k);
      } else if (w.deckY == null && gyFn) {
        const gY = gyFn(px, pz);
        if (Number.isFinite(gY) && gY + 0.02 > baseY) baseY = gY + 0.02;
      }

      w.grp.position.set(px, baseY, pz);
      w.grp.rotation.y = heading;

      if (useFrustum) {
        testSphere.center.set(px, baseY + 1.0, pz);
        if (!frustum.intersectsSphere(testSphere)) {
          w.grp.visible = false;
          continue;
        }
      }
      w.grp.visible = true;
      if (w.lod !== wantLod) {
        w.h.setLOD(wantLod);
        w.lod = wantLod;
      }

      // Skip redundant mixer re-evaluation when paused at the same timestamp and LOD
      if (w.posedAtT === t && w.posedLod === wantLod) continue;
      w.posedAtT = t;
      w.posedLod = wantLod;

      if (w.walkAct && w.idleAct) {
        w.walkAct.setEffectiveWeight(walkAmt);
        w.idleAct.setEffectiveWeight(1 - walkAmt);
        if (walkAmt > 0.001) {
          w.walkAct.time = ((totalTravel / w.groundSpeed) + w.idx * 0.19) % w.walkDurClip;
        }
        if (walkAmt < 0.999) {
          w.idleAct.time = (t + w.idx * 0.73) % w.idleDurClip;
        }
        w.h.mixer.update(0);
        if (wantLod === 'LOD0') relaxHands(w.h);
      }
    }
    _lastCivT = t;

    // Update visible seated Seine anglers (frustum-culled + auto-LOD + subtle idle breathing)
    for (let i = 0; i < anglers.length; i++) {
      const a = anglers[i];
      if (useFrustum) {
        testSphere.center.set(a.x, 1.0, a.z);
        if (!frustum.intersectsSphere(testSphere)) {
          a.grp.visible = false;
          continue;
        }
      }
      a.grp.visible = true;
      if (a.lod !== wantLod) {
        a.h.setLOD(wantLod);
        a.lod = wantLod;
      }
      if (a.sitAct) {
        a.sitAct.time = (t * 0.65 + a.phase) % a.dur;
        a.h.mixer.update(0);
      }
    }
  };

  // Initial pose at t = 0 across all civilians so first render has every character posed cleanly
  let civTime = world.time || 0;
  updateCivilians(civTime, null, true);

  // Smooth 60 FPS visual frame update:
  //  - Playing (dt > 0): advance civTime synced to world.time + update positions, animations, frustum & LOD.
  //  - Paused (dt === 0): freeze civTime cleanly (0 pixel drift for z-fight audit!), only refresh frustum/LOD if camera moved.
  const prevVisualFrame = world._onVisualFrame;
  world._onVisualFrame = (dt, camera) => {
    prevVisualFrame?.(dt, camera);
    if (!revalidatedAfterLoad && world.grid && world.bodySolids?.list?.length) revalidateLateSolids();
    if (dt > 0) {
      const wt = world.time || 0;
      let next = civTime + dt;
      const err = wt - next;
      if (Math.abs(err) > 0.12) next = wt;
      else next += err * 0.25;
      // (fix round) never a small step back: a visual clock a few frames ahead of the sim waits for it
      if (next < civTime && civTime - next < 0.25) next = civTime;
      civTime = next;
    }
    updateCivilians(civTime, camera || null, false);
  };

  // Keep civTime synced to sim clock on BEL ticks without wasting AnimationMixer updates during logic-only fast-forward
  // (art pass 1, fix round: only when it is far off - the visual frame keeps it in step. Snapping it to the sim time
  // on every 20 Hz tick, between frames that advanced it by the frame time, made every walker stutter in a three-frame
  // cycle: 0.6 / 1.0 / 1.4 of his stride per frame)
  if (world.onBelTick) {
    world.onBelTick(() => {
      if (!revalidatedAfterLoad && world.grid && world.bodySolids?.list?.length) revalidateLateSolids();
      const wt = world.time || 0;
      if (Math.abs(wt - civTime) > 0.25) civTime = wt;
    });
  }

  world._m15Civilians = {
    list: walkers,
    anglers,
    revalidate: revalidateLateSolids,
    update: (t, cam = null) => {
      revalidateLateSolids();
      civTime = t;
      updateCivilians(t, cam, !cam);
    },
    stats: built.stats,
  };
}
