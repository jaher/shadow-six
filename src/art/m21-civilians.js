/**
 * Photorealistic 1944 Parisian walking civilians & seated Seine anglers for M21 "Paris Burning".
 *
 * Uses Shadow Six's genuine MPFB2 skeletal human templates (`assets/characters/guests/*.glb`) and
 * motion-captured `walk`, `walk_formal`, `idle`, and `sit` clips from `commando_anims.glb` / `guest_anims.glb`,
 * with skin-preserving `_mask.y` cloth-dye shader variants (zero extra texture VRAM, exact same PBR skin SSS
 * and wool fabric sheen as the game's soldiers and commandos).
 *
 * Strictly visual (`block: 0`) and deterministically driven by `world.time`:
 *  - Smooth 60 FPS live walking via `world._onVisualFrame`, with 20 Hz `world.onBelTick` fallback.
 *  - Completely frozen when paused (`dt === 0`), while still updating frustum visibility & LOD if the camera moves.
 *  - All routes are verified against `world.grid` and `world._m21Colliders` (excluding water and the Kommandantur courtyard).
 * @module art/m21-civilians
 */
import * as THREE from 'three';
import { nearHead } from './head-form.js';
import { guestFace, profile } from './face.js';
import { loadCharacter, lodFor } from './characters/guests/charkit.js';
import { loadGuestLib, createGuest } from './characters/guests/guestkit.js';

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
  { id: 'civ_tram_driver', hg: 'none',  tint: 0x62503e, mix: 0.72, sat: 0.92, walk: 'walk' },        // warm chestnut-brown wool coat
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x76644c, mix: 0.72, sat: 0.90, walk: 'walk_formal' }, // camel herringbone tweed + beret
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x5d393c, mix: 0.70, sat: 0.88, walk: 'walk' },        // deep burgundy wool + beret
  { id: 'civ_tram_driver', hg: 'none',  tint: 0x4b5346, mix: 0.68, sat: 0.88, walk: 'walk_formal' }, // muted olive-loden wool coat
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
  { id: 'prisoner_oldman', hg: 'none',  tint: 0x4e4c48, mix: 0.62, sat: 0.82, walk: 'walk' },        // charcoal wool
  { id: 'prisoner_oldman', hg: 'own',   tint: 0x585c48, mix: 0.60, sat: 0.86, walk: 'walk' },        // olive-moss tweed + beret
  // prisoner_worker (iconic French bleu de travail indigo work coat & trousers)
  { id: 'prisoner_worker', hg: 'none',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // classic French worker blue
  { id: 'prisoner_worker', hg: 'beret', tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // French worker blue + beret
  { id: 'prisoner_worker', hg: 'none',  tint: 0x4c4e52, mix: 0.68, sat: 0.82, walk: 'walk' },        // weathered charcoal coat
  { id: 'prisoner_worker', hg: 'none',  tint: 0x63503f, mix: 0.68, sat: 0.90, walk: 'walk' },        // warm chestnut work jacket
  // prisoner_farmhand (flat cap, waistcoat/vest & rolled sleeves)
  { id: 'prisoner_farmhand', hg: 'own',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },       // original brown vest + flat cap
  { id: 'prisoner_farmhand', hg: 'own',  tint: 0x495666, mix: 0.62, sat: 0.88, walk: 'walk' },       // slate-blue vest + flat cap
  { id: 'prisoner_farmhand', hg: 'none', tint: 0x525d47, mix: 0.60, sat: 0.88, walk: 'walk_formal' },// olive waistcoat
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

/** Upgrade a guest GLB template's body PBR textures to enhanced 1024px `hd/` sculpted-face & herringbone-wool maps. */
async function upgradeGuestHdTextures(id, tpl) {
  if (typeof Image === 'undefined' || !tpl?.gltf?.scene) return;
  const loader = new THREE.TextureLoader();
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
  // Keep each atlas intact. The parametric face layer fits landmarks
  // on the mesh, so separate UV layouts need no canvas repaint.
  const [albedo, normal, orm] = await Promise.all([
    loadTex('albedo', true), loadTex('normal', false), loadTex('orm', false),
  ]);
  if (!albedo && !normal && !orm) return;
  const touched = new Set();
  tpl.gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.material || o.name === 'LOD0_alpha') return;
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

async function loadParisCivilianAssets() {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = (async () => {
      const [lib, ...tplList] = await Promise.all([
        loadGuestLib(),
        ...ARCHETYPES.map((id) => loadCharacter(`${ASSET_BASE}${id}.glb`)),
      ]);
      const tpls = {};
      ARCHETYPES.forEach((id, i) => { tpls[id] = tplList[i]; });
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
function makeClothVariantMaterial(baseMat, tintHex, mixAmt, satMul, head) {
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
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _mask;\nvarying vec2 vS6Mask;\nvarying vec2 vParisUv;\nvarying vec3 vBodyPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS6Mask = _mask.xy;\nvParisUv = uv;\nvBodyPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float s6Wrap; uniform float s6Sheen; uniform vec3 s6ClothTint; uniform float s6ClothMix; uniform float s6SatMul;
        varying vec2 vS6Mask; varying vec2 vParisUv; varying vec3 vBodyPos;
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
        if (vS6Mask.y > 0.05 && vBodyPos.y < 1.49 && !(vParisUv.x < 0.36 && vParisUv.y > 0.44)) {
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
        if (vS6Mask.x > 0.25) {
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
        if (vS6Mask.x > 0.25) {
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
    if (head) guestFace(sh,head.id,head.eyeL,head.measure);
  };
  mat.customProgramCacheKey = () => head ? 's6shade_paris_civ_crop' : 's6shade_paris_civ_v7';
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
  const getLapelMat = (hex) => {
    const base = new THREE.Color(hex ?? 0x2b3648).multiplyScalar(0.32);
    const key = base.getHex();
    if (lapelMatCache.has(key)) return lapelMatCache.get(key);
    const t = makeTailorCanvasTex('wool', key);
    const m = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 0.005, roughness: 0.90, side: THREE.DoubleSide, name: `paris:civ_lapel_${key}` });
    lapelMatCache.set(key, m);
    return m;
  };
  // Measure EXACT front torso surface zSurf(x, y) in spine_03 bind-local space and crown coords in Head local space!
  const chestPts = [];
  let headCrownY = 0.155, headCrownZ = -0.005;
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
      let maxY = -1e9, cZ = 0;
      sc.traverse((o) => {
        if (!o.isMesh || o.name !== 'LOD0' || !o.geometry?.attributes?.position || !o.geometry?.attributes?.uv) return;
        const p = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
        const mToHead = new THREE.Matrix4().multiplyMatrices(invHead, o.matrixWorld);
        for (let i = 0; i < p.count; i++) {
          const upx = uv.getX(i) * 1024, vpx = uv.getY(i) * 1024;
          vTmp.fromBufferAttribute(p, i).applyMatrix4(mToHead);
          if (upx < 340 && vpx > 450 && vTmp.y > maxY) { maxY = vTmp.y; cZ = vTmp.z; }
        }
      });
      if (maxY > 0.05) { headCrownY = maxY; headCrownZ = cZ; }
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
  const neckBridgeGeo = new THREE.CylinderGeometry(0.044, 0.050, 0.072, 14);
  const jacketStandGeo = new THREE.CylinderGeometry(0.080, 0.100, 0.056, 18, 1, true, Math.PI * 0.22, Math.PI * 1.56);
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
      const wing = new THREE.Mesh(sgn > 0 ? lapelWingL : lapelWingR, lapelMat);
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
  const getVariantMat = (presetIdx, baseMat, info, geometry) => {
    const key = `${presetIdx}:${baseMat.uuid}:${!!info}`;
    if (variantMats.has(key)) return variantMats.get(key);
    const p = WARDROBE_PRESETS[presetIdx];
    const head = info?.eyeL && {id:info.id, eyeL:info.eyeL, measure:profile(geometry,info.eyeL,info.id)};
    const m = makeClothVariantMaterial(baseMat, p.tint, p.mix, p.sat, head);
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
        o.material = getVariantMat(presetIdx, o.material, o === h.parts.LOD0 ? h.info : null, o.geometry);
      }
    });
    attachParisTailoring(h, p);
    captureHandRest(h);
  };

  // --- 1. SEATED SEINE ANGLERS (28 photorealistic MPFB2 fishermen sitting on stools with fishing rods!) ---
  const anglerGroup = new THREE.Group();
  anglerGroup.name = 'm21:seine_anglers';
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
  civGroup.name = 'm21:walking_civilians';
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
  const colliders = world._m21Colliders || [];
  const bridgeDecks = world._m21BridgeDecks || [];
  const lawnBoxes = world._m21LawnBoxes || [];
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

  const hitsCollider = (x, z, list, pad) => {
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
      if (world._m21Civilians) world._m21Civilians.stats = built.stats;
    }
  };

  // --- 4. DETERMINISTIC POSE & FRUSTUM-CULLED ANIMATION UPDATER ---
  const lerpAngle = (a, b, t) => {
    const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return a + diff * t;
  };
  const tGroundY = () => world.drawGroundY ?? (typeof world.terrain?.groundY === 'function' ? world.terrain.groundY : null);
  const frustum = new THREE.Frustum();
  const projScreenMat = new THREE.Matrix4();
  const testSphere = new THREE.Sphere(new THREE.Vector3(), 2.8);

  function closeHead(person, camera, x, z) {
    const fitted = camera?.isPerspectiveCamera &&
      (camera.position.x-x)**2+(camera.position.z-z)**2 < (person.nearHead ? 6*6 : 5*5);
    if (!!person.nearHead===!!fitted) return;
    person.nearHead=fitted;
    const h=person.h;
    if (h.parts.LOD0) nearHead(h.parts.LOD0,h.info.eyeL,fitted);
  }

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
  const _wPrevX = new Float64Array(N_W);
  const _wPrevZ = new Float64Array(N_W);
  const _wSmoothHead = new Float64Array(N_W);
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
    const isSmoothStep = dt > 1e-4 && dt <= 0.45;

    // Pass 1: Compute nominal deterministic positions, headings, velocities & natural Parisian right-hand lane keeping!
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      let px = w.homeX, pz = w.homeZ, heading = w.homeRy, walkAmt = 0, totalTravel = 0;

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
      const fX = Math.sin(heading), fZ = Math.cos(heading);
      const rX = -fZ, rZ = fX;
      let laneX = px, laneZ = pz;
      if (w.deckY == null && walkAmt > 0.05) {
        const laneOff = 0.42 * walkAmt;
        if (canPlaceWalker(w, px + rX * laneOff, pz + rZ * laneOff)) {
          laneX = px + rX * laneOff;
          laneZ = pz + rZ * laneOff;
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
        if (canPlaceWalker(w, cx, cz)) {
          _wPx[i] = cx;
          _wPz[i] = cz;
        } else if (canPlaceWalker(w, _wPx[i] + ox * 0.5, _wPz[i] + oz * 0.5)) {
          _wPx[i] += ox * 0.5;
          _wPz[i] += oz * 0.5;
        } else if (canPlaceWalker(w, _wPx[i] + ox * 0.25, _wPz[i] + oz * 0.25)) {
          _wPx[i] += ox * 0.25;
          _wPz[i] += oz * 0.25;
        }
      }
    }

    // Pass 2b: Exponential temporal smoothing of avoidance offset during live playback (ZERO sideways jitter/snapping!)
    if (isSmoothStep) {
      const kOff = 1 - Math.exp(-5.0 * dt);
      for (let i = 0; i < walkers.length; i++) {
        const w = walkers[i];
        const tgtOx = _wPx[i] - _wNomX[i];
        const tgtOz = _wPz[i] - _wNomZ[i];
        const smOx = _wOffX[i] + (tgtOx - _wOffX[i]) * kOff;
        const smOz = _wOffZ[i] + (tgtOz - _wOffZ[i]) * kOff;
        const sx = _wNomX[i] + smOx, sz = _wNomZ[i] + smOz;
        if (canPlaceWalker(w, sx, sz)) {
          _wOffX[i] = smOx;
          _wOffZ[i] = smOz;
          _wPx[i] = sx;
          _wPz[i] = sz;
        } else {
          // Hold previous smooth offset gently scaled back toward nominal (NEVER snap sideways on obstacle edge!)
          const hOx = _wOffX[i] * 0.72, hOz = _wOffZ[i] * 0.72;
          if (canPlaceWalker(w, _wNomX[i] + hOx, _wNomZ[i] + hOz)) {
            _wOffX[i] = hOx; _wOffZ[i] = hOz;
            _wPx[i] = _wNomX[i] + hOx; _wPz[i] = _wNomZ[i] + hOz;
          } else {
            _wOffX[i] = tgtOx; _wOffZ[i] = tgtOz;
          }
        }
        // Physical step-speed clamp so no walker ever snaps or teleports sideways in a single frame!
        const mx = _wPx[i] - _wPrevX[i], mz = _wPz[i] - _wPrevZ[i];
        const mLen = Math.hypot(mx, mz);
        const maxStep = Math.max(0.28, (w.speed || 1.15) * 1.55 * dt);
        if (mLen > maxStep && mLen < 4.0) {
          const cx = _wPrevX[i] + (mx / mLen) * maxStep;
          const cz = _wPrevZ[i] + (mz / mLen) * maxStep;
          if (canPlaceWalker(w, cx, cz)) {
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
          const push = (0.92 - d) * 0.52;
          const nx = dx / d, nz = dz / d;
          if (canPlaceWalker(wi, _wPx[i] + nx * push, _wPz[i] + nz * push)) {
            _wPx[i] += nx * push; _wPz[i] += nz * push;
            _wOffX[i] = _wPx[i] - _wNomX[i]; _wOffZ[i] = _wPz[i] - _wNomZ[i];
          }
          if (canPlaceWalker(wj, _wPx[j] - nx * push, _wPz[j] - nz * push)) {
            _wPx[j] -= nx * push; _wPz[j] -= nz * push;
            _wOffX[j] = _wPx[j] - _wNomX[j]; _wOffZ[j] = _wPz[j] - _wNomZ[j];
          }
        }
      }
    } else {
      for (let i = 0; i < walkers.length; i++) {
        _wOffX[i] = _wPx[i] - _wNomX[i];
        _wOffZ[i] = _wPz[i] - _wNomZ[i];
      }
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
      closeHead(w,camera,px,pz);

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
      closeHead(a,camera,a.x,a.z);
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
      civTime += dt;
      const wt = world.time || 0;
      const err = wt - civTime;
      if (Math.abs(err) > 0.12) civTime = wt;
      else civTime += err * 0.25;
    }
    updateCivilians(civTime, camera || null, false);
  };

  // Keep civTime synced to sim clock on BEL ticks without wasting AnimationMixer updates during logic-only fast-forward
  if (world.onBelTick) {
    world.onBelTick(() => {
      if (!revalidatedAfterLoad && world.grid && world.bodySolids?.list?.length) revalidateLateSolids();
      civTime = world.time || 0;
    });
  }

  world._m21Civilians = {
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
