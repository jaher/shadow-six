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
import { loadCharacter, lodFor } from './characters/guests/charkit.js';
import { loadGuestLib, createGuest } from './characters/guests/guestkit.js';

const ASSET_BASE = new URL('../../assets/characters/guests/', import.meta.url).href;

const ARCHETYPES = [
  'civ_tram_driver',
  'informer',
  'prisoner_oldman',
  'prisoner_clerk',
  'prisoner_worker',
  'prisoner_farmhand',
];

// Authentic 1944 Parisian wardrobe variants per archetype (re-dyed strictly via _mask.y cloth mask — skin untouched!)
const WARDROBE_PRESETS = [
  // civ_tram_driver (tailored dark coat & trousers; peaked cap or bare-headed)
  { id: 'civ_tram_driver', hg: 'own',   tint: null,     mix: 0.00, sat: 1.00, walk: 'walk_formal' },
  { id: 'civ_tram_driver', hg: 'none',  tint: 0x5c4a38, mix: 0.72, sat: 0.92, walk: 'walk' },        // warm brown wool
  { id: 'civ_tram_driver', hg: 'none',  tint: 0x3b424c, mix: 0.65, sat: 0.85, walk: 'walk_formal' }, // charcoal-slate coat
  { id: 'civ_tram_driver', hg: 'none',  tint: 0x5d3538, mix: 0.70, sat: 0.88, walk: 'walk' },        // deep burgundy wool
  { id: 'civ_tram_driver', hg: 'beret', tint: 0x736148, mix: 0.70, sat: 0.90, walk: 'walk_formal' }, // camel tweed + beret
  // informer (light summer linen coat & dark trousers; red chechia replaced with French Basque beret!)
  { id: 'informer',        hg: 'beret', tint: 0x9c8e78, mix: 0.35, sat: 0.90, walk: 'walk_formal' }, // warm stone linen
  { id: 'informer',        hg: 'beret', tint: 0x62707a, mix: 0.62, sat: 0.85, walk: 'walk' },        // French slate-blue linen
  { id: 'informer',        hg: 'beret', tint: 0x6f5b48, mix: 0.64, sat: 0.90, walk: 'walk_formal' }, // camel-taupe summer coat
  { id: 'informer',        hg: 'beret', tint: 0x5b614e, mix: 0.62, sat: 0.86, walk: 'walk' },        // muted olive-sage linen
  // prisoner_oldman (older Parisian with grey moustache & Basque beret or bare-headed)
  { id: 'prisoner_oldman', hg: 'own',   tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // original brown wool + beret
  { id: 'prisoner_oldman', hg: 'own',   tint: 0x3d4858, mix: 0.65, sat: 0.88, walk: 'walk_formal' }, // dark navy wool + beret
  { id: 'prisoner_oldman', hg: 'none',  tint: 0x4c4a46, mix: 0.62, sat: 0.82, walk: 'walk' },        // charcoal wool
  { id: 'prisoner_oldman', hg: 'own',   tint: 0x565946, mix: 0.60, sat: 0.86, walk: 'walk' },        // olive-moss tweed + beret
  // prisoner_clerk (young Parisian clerk in suit jacket, shirt, necktie & glasses)
  { id: 'prisoner_clerk',  hg: 'none',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk_formal' }, // original charcoal suit
  { id: 'prisoner_clerk',  hg: 'none',  tint: 0x354357, mix: 0.68, sat: 0.90, walk: 'walk_formal' }, // dark navy suit
  { id: 'prisoner_clerk',  hg: 'none',  tint: 0x5e4d3c, mix: 0.65, sat: 0.90, walk: 'walk' },        // warm brown tweed suit
  { id: 'prisoner_clerk',  hg: 'beret', tint: 0x54454a, mix: 0.60, sat: 0.86, walk: 'walk_formal' }, // plum-charcoal suit + beret
  // prisoner_worker (iconic French bleu de travail indigo work coat & trousers)
  { id: 'prisoner_worker', hg: 'none',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // classic French worker blue
  { id: 'prisoner_worker', hg: 'beret', tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },        // French worker blue + beret
  { id: 'prisoner_worker', hg: 'none',  tint: 0x494b4d, mix: 0.68, sat: 0.82, walk: 'walk' },        // weathered charcoal coat
  { id: 'prisoner_worker', hg: 'none',  tint: 0x614e3d, mix: 0.68, sat: 0.90, walk: 'walk' },        // warm chestnut work jacket
  // prisoner_farmhand (flat cap, waistcoat/vest & rolled sleeves)
  { id: 'prisoner_farmhand', hg: 'own',  tint: null,     mix: 0.00, sat: 1.00, walk: 'walk' },       // original brown vest + flat cap
  { id: 'prisoner_farmhand', hg: 'own',  tint: 0x475361, mix: 0.62, sat: 0.88, walk: 'walk' },       // slate-blue vest + flat cap
  { id: 'prisoner_farmhand', hg: 'none', tint: 0x4f5a44, mix: 0.60, sat: 0.88, walk: 'walk_formal' },// olive waistcoat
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
  // Conciergerie Square & Île de la Cité
  [[364.5, 134], [369, 130.5], [374.5, 138]],
  [[369.5, 108.2], [375, 106.4]],
  // Parvis Notre-Dame west facade promenade & Square Jean-XXIII (Shot 13 & 14!)
  [[385.5, 136.5], [391.0, 135.5], [394.0, 141.5], [392.5, 147.0], [387.0, 147.8]],
  [[393.5, 145.5], [399, 149.5], [409, 152.8], [420.5, 156.5], [429.5, 157.2], [435.5, 149]],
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

async function loadParisCivilianAssets() {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = (async () => {
      const [lib, ...tplList] = await Promise.all([
        loadGuestLib(),
        ...ARCHETYPES.map((id) => loadCharacter(`${ASSET_BASE}${id}.glb`)),
      ]);
      const tpls = {};
      ARCHETYPES.forEach((id, i) => { tpls[id] = tplList[i]; });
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
 * Create a shared skin-preserving cloth-dyed PBR material reusing the exact same GPU maps (zero extra VRAM).
 * Modulates ONLY vertices where `_mask.y > 0.05` (cloth), leaving skin/face/eyes/hair completely untouched.
 */
function makeClothVariantMaterial(baseMat, tintHex, mixAmt, satMul = 1.0) {
  if (tintHex == null || mixAmt <= 0.001) return baseMat;
  const mat = baseMat.clone();
  const c = new THREE.Color(tintHex);
  mat.userData = { ...(baseMat.userData || {}), s6patched: true };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.s6Wrap = { value: 0.35 };
    sh.uniforms.s6Sheen = { value: 0.22 };
    sh.uniforms.s6ClothTint = { value: c };
    sh.uniforms.s6ClothMix = { value: mixAmt };
    sh.uniforms.s6SatMul = { value: satMul };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _mask;\nvarying vec2 vS6Mask;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS6Mask = _mask.xy;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float s6Wrap; uniform float s6Sheen; uniform vec3 s6ClothTint; uniform float s6ClothMix; uniform float s6SatMul; varying vec2 vS6Mask;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (vS6Mask.y > 0.05 && s6ClothMix > 0.001) {
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 dyed = s6ClothTint * (0.28 + lum * 1.45);
          vec3 mixed = mix(diffuseColor.rgb, dyed, s6ClothMix * vS6Mask.y);
          float ml = dot(mixed, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(vec3(ml), mixed, s6SatMul);
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 V = normalize(vViewPosition);
          float fres = pow(1.0 - saturate(dot(normal, V)), 3.0);
          outgoingLight += vS6Mask.x * s6Wrap * diffuseColor.rgb * vec3(0.55, 0.16, 0.10) * (0.35 + 0.65 * fres);
          outgoingLight += vS6Mask.y * s6Sheen * fres * (diffuseColor.rgb * 0.6 + 0.08);
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 's6shade_paris_civ';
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

  // Build shared material cache per wardrobe preset (zero duplicate GPU textures!)
  const variantMats = new Map();
  const getVariantMat = (presetIdx, baseMat) => {
    const key = `${presetIdx}:${baseMat.uuid}`;
    if (variantMats.has(key)) return variantMats.get(key);
    const p = WARDROBE_PRESETS[presetIdx];
    const m = makeClothVariantMaterial(baseMat, p.tint, p.mix, p.sat);
    variantMats.set(key, m);
    return m;
  };

  const applyWardrobe = (h, presetIdx) => {
    const p = WARDROBE_PRESETS[presetIdx];
    const ownHg = h.parts?.headgear || null;
    if (p.hg === 'none') {
      if (ownHg) ownHg.visible = false;
      h._hg = false;
    } else if (p.hg === 'beret') {
      if (ownHg) ownHg.visible = false;
      h._hg = false;
      if (beretBaked && h.bones?.Head) {
        const bm = new THREE.Mesh(beretBaked.geo, beretBaked.mat);
        bm.name = 'paris_beret';
        bm.castShadow = true;
        bm.receiveShadow = true;
        h.bones.Head.add(bm);
      }
    }
    if (p.tint != null && p.mix > 0.001) {
      h.object.traverse((o) => {
        if (o.isMesh && o.geometry?.attributes?._mask && o.material) {
          o.material = getVariantMat(presetIdx, o.material);
        }
      });
    }
  };

  // --- 1. SEATED SEINE ANGLERS (28 photorealistic MPFB2 fishermen sitting on stools with fishing rods!) ---
  const anglerGroup = new THREE.Group();
  anglerGroup.name = 'm21:seine_anglers';
  const stoolGeo = new THREE.BoxGeometry(0.44, 0.44, 0.36);
  const creelGeo = new THREE.BoxGeometry(0.36, 0.32, 0.26);
  const rodGeo = new THREE.CylinderGeometry(0.013, 0.026, 2.95, 5);
  const anglerPresets = [9, 10, 17, 18, 21, 22, 0, 12]; // berets, French worker blue, flat caps, navy coats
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
      const span = 2 + (ch.idx % 2);
      const goals = [];
      let k = bestIdx;
      for (let s = 0; s < span; s++) {
        k += dir;
        if (k < 0 || k >= bestP.length) break;
        goals.push(bestP[k]);
      }
      if (!goals.length) {
        k = bestIdx;
        for (let s = 0; s < span; s++) {
          k -= dir;
          if (k < 0 || k >= bestP.length) break;
          goals.push(bestP[k]);
        }
      }
      const route = tryGoalSequence(goals);
      if (route && route.total >= 8.0) return route;
    }

    let bestFallback = null;
    const baseAng = ch.homeRy || 0;
    const angles = [
      baseAng, baseAng + Math.PI, baseAng + 0.45, baseAng - 0.45,
      baseAng + Math.PI / 2, baseAng - Math.PI / 2, baseAng + 1.0, baseAng - 1.0,
    ];
    for (const ang of angles) {
      const dx = Math.sin(ang), dz = Math.cos(ang);
      for (const dist of [24, 18, 13, 9, 6, 4.5]) {
        const gx = sx + dx * dist, gz = sz + dz * dist;
        if (!isGroundClear(gx, gz, pad)) continue;
        const leg = buildClearLeg(sx, sz, gx, gz, pad);
        if (!leg) continue;
        const comp = compilePath(leg);
        if (!bestFallback || comp.total > bestFallback.total) {
          bestFallback = comp;
          if (comp.total >= 12.0) return bestFallback;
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
        ? (walkers[i - 1].phaseOffset + 0.90) % cycleDur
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
  const tGroundY = () => (typeof world.terrain?.groundY === 'function' ? world.terrain.groundY : null);
  const frustum = new THREE.Frustum();
  const projScreenMat = new THREE.Matrix4();
  const testSphere = new THREE.Sphere(new THREE.Vector3(), 2.8);

  const pickLod = (camera) => {
    if (!camera) return 'LOD1';
    // Orthographic camera: vertical world span = (top - bottom) / zoom; approximate CSS px/m at ~960px height
    if (camera.isOrthographicCamera && camera.zoom > 0) {
      const worldH = Math.abs((camera.top - camera.bottom) / camera.zoom);
      const pxPerM = worldH > 0 ? 960 / worldH : 35;
      return pxPerM >= 52 ? 'LOD0' : pxPerM >= 22 ? 'LOD1' : 'LOD2';
    }
    return 'LOD1';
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

    // Update walking civilians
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
          walkAmt = Math.min(1, u / 0.35, (walkDur - u) / 0.35);
        } else if (u < walkDur + pauseDur) {
          dist = path.total;
          totalTravel = path.total;
          walkAmt = 0;
          const pT = u - walkDur;
          const pA = samplePolyline(path, Math.max(0, path.total - 0.6));
          const pB = samplePolyline(path, path.total);
          const hFwd = Math.atan2(pB[0] - pA[0], pB[1] - pA[1]);
          const tf = Math.max(0, Math.min(1, (pT - (pauseDur - 0.65)) / 0.65));
          heading = lerpAngle(hFwd, hFwd + Math.PI, tf * tf * (3 - 2 * tf));
        } else if (u < 2 * walkDur + pauseDur) {
          const legT = u - (walkDur + pauseDur);
          dist = path.total - legT * speed;
          dir = -1;
          totalTravel = path.total + legT * speed;
          walkAmt = Math.min(1, legT / 0.35, (walkDur - legT) / 0.35);
        } else {
          dist = 0;
          totalTravel = path.total * 2;
          walkAmt = 0;
          const pT = u - (2 * walkDur + pauseDur);
          const pA = samplePolyline(path, 0);
          const pB = samplePolyline(path, Math.min(path.total, 0.6));
          const hFwd = Math.atan2(pB[0] - pA[0], pB[1] - pA[1]);
          const tf = Math.max(0, Math.min(1, (pT - (pauseDur - 0.65)) / 0.65));
          heading = lerpAngle(hFwd + Math.PI, hFwd, tf * tf * (3 - 2 * tf));
        }
        [px, pz] = samplePolyline(path, dist);
        if (walkAmt > 0.001) {
          const d0 = Math.max(0, Math.min(path.total, dist - dir * 0.40));
          const d1 = Math.max(0, Math.min(path.total, dist + dir * 0.45));
          const p0 = samplePolyline(path, d0);
          const p1 = samplePolyline(path, d1);
          const tdx = p1[0] - p0[0], tdz = p1[1] - p0[1];
          if (tdx * tdx + tdz * tdz > 1e-6) heading = Math.atan2(tdx, tdz);
        }
      }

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

      // Skip redundant mixer re-evaluation when paused at the same timestamp
      if (w.posedAtT === t) continue;
      w.posedAtT = t;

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
      }
    }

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
