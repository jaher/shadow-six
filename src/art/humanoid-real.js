/**
 * Realistic character library (MPFB bodies on the Quaternius UAL rig, CC0): the drop-in successor of art/humanoid.js.
 * Wired into the game through art/unit-model.js (Unit models, gameplay anim mapping, placeholder fallback).
 *
 *   await loadCharacterLibrary();                       // manifest + runtimes + animation libraries (+ optional preload)
 *   assignEnemyLooks(missionId, spawns);                // optional: squad-aware face/variant picks for a whole mission
 *   const m = createRealHumanoid({ faction: 'enemy', soldierType: 'sentry', seed: 'm3:e12', missionId: 3 });
 *   scene.add(m.root); m.setAnim('walk', { moveSpeed: 0.9 }); m.update(dt);   // ARCHITECTURE model interface
 *   setCharacterView({ camera, pxPerMetre: 40 * zoom });                     // once per frame: LOD + off-screen throttling
 *
 * createRealHumanoid() is synchronous like createHumanoid(): `root` is returned at once and the skinned body is added
 * to it when its GLB is ready (`m.ready` resolves; the last setAnim/setColors/setDisguise is replayed then).
 *
 * Assets: assets/characters/manifest.json (ids, LOD files, sockets, headgear, variants, seeds); runtimes are the
 * verified group runtimes in src/art/characters/ (copied from the character pipeline, see tools/characters/).
 *   commandos_a  greenberet, sniper, marine (+marine_diver in water)  ca_runtime: shouldered long-gun rig, go_prone/get_up
 *   commandos_b  sapper, driver (+driver_burns from M8), spy (+disguise) charkit: gait by speed, grounding, sitOn, carryBody
 *   enemies      99 variants (11 looks, 16 face archetypes)               squadkit over enemykit: jitter, posture, face fixes
 *   guests       McRae, Informer, Gilbert, 4 prisoners, tram driver      guestkit: tied / following / boarding clips
 *   dogs         3 Alsatians                                              dogkit
 *   animals      e03's circus animals: 2 lions, a lioness, ostrich cock + hen, brown + white hen   dogkit (runtime 'dogs')
 *
 * Pooling for 60+ soldiers: one parsed template (GLB, geometry, atlas, adapted clips) per character id shared by every
 * instance; one AnimationMixer per instance, stepped by update(dt) at full rate on screen and every 4th call off
 * screen (dt accumulated, so the pose is right when it comes back), frozen once a corpse has settled.
 * Full detail at the default zoom, cheap (perf/characters-detail): a man's skinned meshes share one skeleton, skinned
 * once per drawn frame (engine/pose-frame.js); bones carrying nothing are skipped by the render walks (pruneBones);
 * the Germans' kit extras and guns are drawn instanced across the platoon (art/kit-batch.js); breathing idles step
 * at 15 Hz up to IDLE_RATE_PX.
 * @module art/humanoid-real
 */
import * as THREE from 'three';
import { addBodyClipsG } from './body-clips.js';
import { runSliced } from '../engine/slice.js';
import { scoped, touch, sceneBytes, disposeScene } from '../engine/scoped-assets.js';
import { syringeWeapon } from './syringe-prop.js';
import { chargeWeapon } from './demolition-charge.js';
import { poseOncePerFrame } from '../engine/pose-frame.js';
import { fitWeapon, releaseWeapons, fitDisplay, clearLooseStock } from './field-arms.js';
import { loadGrip } from './stock-seat.js';
import { clearHeadCache } from './head-form.js';
import { projectedBand, showPortrait, portraitReady } from './portrait.js';
import { loadPortraitGrain } from './portrait-grain.js';
import { loadFaceStudy } from './face-study.js';
import { flightBand, portraitRadius, tacticalBand } from './detail-bands.js';
import { fitVisors } from './visor-cap.js';
import { fitUniform } from './squad-uniform.js';
import { registerKit, unregisterKit, disposeKit } from './kit-batch.js';
import { onDepthPass } from '../engine/depth-merge.js';
import { assignShadowVariant } from '../engine/program-variants.js';
import { PERF } from '../engine/perf-flags.js';
import { depthLodParts, depthSwapOn, depthSwapOff } from './depth-lod.js';
import { seedKey } from '../core/mission-ids.js';

const ROOT = new URL('../../assets/characters/', import.meta.url);
const url = (p) => new URL(p, ROOT).href;
/** Runtimes live next to this module (moved from assets/characters/runtime in art integration 2). */
// Character runtimes, loaded lazily. Literal import() specifiers (not computed URLs) so a bundler can split them
// into lazy chunks for the web build while the unbundled dev server keeps loading them as plain modules.
const RUNTIMES = {
  'commandos_a/ca_runtime.js': () => import('./characters/commandos_a/ca_runtime.js'),
  'pipeline/charkit.js': () => import('./characters/pipeline/charkit.js'),
  'pipeline/weapons.js': () => import('./characters/pipeline/weapons.js'),
  'commandos_b/charkit.js': () => import('./characters/commandos_b/charkit.js'),
  'commandos_b/weapons.js': () => import('./characters/commandos_b/weapons.js'),
  'commandos_b/squadkit.js': () => import('./characters/commandos_b/squadkit.js'),
  'enemies/enemykit.js': () => import('./characters/enemies/enemykit.js'),
  'guests/guestkit.js': () => import('./characters/guests/guestkit.js'),
  'guests/charkit.js': () => import('./characters/guests/charkit.js'),
  'guests/dogkit.js': () => import('./characters/guests/dogkit.js'),
  'guests/weapons.js': () => import('./characters/guests/weapons.js'),
};
const loadRuntime = (p) => RUNTIMES[p]();

/** Animation names the ARCHITECTURE contract requires (missing ones fall back to idle). */
export const ANIMS = ['idle', 'walk', 'run', 'crawl_idle', 'crawl', 'swim', 'dive', 'aim', 'shoot', 'stab',
  'throw', 'punch', 'plant', 'climb', 'carry_idle', 'carry_walk', 'die', 'dead', 'surrender', 'salute',
  'look_around', 'use'];
const WATER = new Set(['swim', 'swim_idle', 'dive']);
// (barrel_turn: steps round on the spot — full rate when zoomed out, like the walks; no ground speed of its own)
const LOCO = new Set(['walk', 'run', 'sprint', 'crawl', 'swim', 'crouch_walk', 'carry_walk', 'barrel_walk', 'barrel_turn', 'drag', 'tied_walk', 'follow_walk', 'downed_crawl', 'drag_walk']);
// design-spec §3.1 / §4.1 ground speeds (m/s) used when the caller gives none; keeps the feet planted at game speed
const SPEED = {
  player: { walk: 2.25, run: 4.5, crawl: 0.9, swim: 1.8, crouch_walk: 2.25, carry_walk: 1.6, barrel_walk: 1.4, drag: 0.8, drag_walk: 0.8, downed_crawl: 0.3 },
  fast: { run: 5.4 },   // greenberet, driver
  enemy: { walk: 0.9, run: 3.8, crouch_walk: 0.9 },
  neutral: { walk: 2.25, run: 4.5, crawl: 0.9, tied_walk: 1.1, follow_walk: 2.25 },
};
// ARCHITECTURE roster colours are irrelevant for textured bodies; the ARCHITECTURE roles map through manifest.roles
const DEFAULT_WEAPON = { greenberet: 'colt1911', sniper: 'no4_sniper', marine: 'harpoon_gun', marine_diver: 'harpoon_gun',
  sapper: 'walther_p38', driver: 'thompson', driver_burns: 'thompson', spy: 'walther_p38',
  // LIGHTS OUT guests carry nothing in hand: Grethe's pocket pistol stays in her bag until Q (unit-anim-map actionWeapon)
  tonino: null, grethe: null, grethe_aux: null };

let LIB = null, loading = null;
/** Below this many px/m mixers step every 2nd frame with the accumulated dt, and applyLOD strips kit extras /
 * posture / GTAO (the far state). 40 = the default 1x density: the strip now engages only at the 0.5x wide
 * view (20 px/m); at 50 it fired in the default view and stripped every soldier in normal play. */
const HALF_RATE_PX = 40;
const CRAWLING = /^crawl(_unarmed|_knife)?$/;
/** Idle loops that step at a quarter rate when zoomed out (breathing: nothing moves against the ground). */
const IDLE_LOOP = /^(idle|crawl_idle|carry_idle|barrel_idle|drag_idle|downed_idle)$/;
/**
 * The breathing loops also step at a quarter rate (15 Hz, dt accumulated) below this many px/m — at the default 1x
 * view too, as before 583a851bb moved HALF_RATE_PX (that commit was about the far strip: the kit, posture and AO stay
 * on at 1x). A 15 Hz breathing pose lags the 60 Hz one by at most 0.29 px at 40 px/m at the joints (head, hands,
 * elbows; measured on the characters-perf platoon: idle 0.25-0.29, idle_hands_back 0.22-0.26, fold_arms 0.19-0.23 px)
 * and 0.32 px on the skinned body surface (idle 0.32, idle_hands_back 0.30), so the frames look the same, and the
 * standing men no longer cost a full mixer + posture solve each frame.
 */
const IDLE_RATE_PX = 50;
/**
 * Idle variants that move more than that (body surface: sampled skinned vertices, 3D distance at 40 px/m, an upper
 * bound of the screen motion): look_around turns the head 1.67 px in 3 frames, full rate from 40 px/m; fold_arms
 * moves 0.65 px in 3 frames, so it steps at 30 Hz (lag one frame: 0.23 px, within the breathing loops' 15 Hz lag).
 */
const BUSY_IDLE = new Set(['look_around']);
const HALF_IDLE = new Set(['fold_arms']);
const live = new Set();
const view = { px: 40, frustum: null, tick: 0 };

/**
 * Depth LOD: the depth passes (the sun shadow map and the GTAO normal/depth prepass, engine/depth-merge.js inDepthPass)
 * draw each man one LOD coarser than his colour pass: LOD2 at the default 1x view, LOD1 zoomed in or at ?debug's
 * full-detail density. They only need his shape at the shadow map's and the AO's resolution, where the next LOD's
 * silhouette and normals give the same picture (M16's default view, 1280x720: 44 pixels differ by more than 16 levels,
 * single edge pixels, at most 67; at zoom 2 46 pixels, at most 44; side by side no difference to see), while the skinned
 * triangles and vertices of those passes halve (M16: 51k of a 1.49 M frame). Which parts to hide and show is asked of
 * his runtime (its setLOD one step down, then back: the visibility diff) outside any render, whenever his LOD, outfit or
 * body changed; a depth pass only flips those flags and leaves a man alone whose parts are not as they were found then
 * (a warm frame hiding duplicates, a part shown since). PERF.depthLod off = the colour LOD everywhere.
 */
const dlOn = []; // the men flipped for the current depth pass
onDepthPass(() => {
  if (PERF.depthLod === false) return;
  for (const m of live) if (m._depthSwap(true)) dlOn.push(m);
}, () => {
  for (let i = 0; i < dlOn.length; i++) dlOn[i]._depthSwap(false);
  dlOn.length = 0;
});
const _m4 = new THREE.Matrix4(), _sph = new THREE.Sphere(new THREE.Vector3(), 1.3);

/** fnv1a 32-bit (same hash as the pipeline's variety.js). */
function fnv1a(str) { let h = 0x811c9dc5; for (const c of new TextEncoder().encode(String(str))) { h ^= c; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

/**
 * bodies-design §C.10: derived drag / carry / downed clips on every kit's library (before any clip is adapted), a clip
 * per slice (engine/slice.js: 0.1–0.16 s per kit in one task otherwise).
 */
async function bodyClips(lib, kit) {
  try { lib._bodyClips = await runSliced(addBodyClipsG(lib)); } catch (e) { console.warn('[humanoid-real] body clips for', kit, 'failed', e); }
}

// The two breaths in the 2.5 s action idle move the head by four cm.
// Retain their relative timing and hand/foot coordination at a resting
// cadence. Do this once per commando library, before retargeting and IK.
// No second animation layer to fight a weapon handover or an aim fade.
export function restingIdle(source) {
  const clip = source.clone();
  clip.duration *= 3;
  for (const track of clip.tracks) {
    track.scale(3);
    const a = track.values, n = track.getValueSize();
    for (let i = n; i < a.length; i += n) {
      if (i === a.length - n) a.copyWithin(i, 0, n);
      else if (track.ValueTypeName === 'quaternion') THREE.Quaternion.slerpFlat(a, i, a, 0, a, i, .16);
      else for (let j = 0; j < n; j++) a[i+j] = THREE.MathUtils.lerp(a[j], a[i+j], .16);
    }
  }
  return clip;
}

async function initCommandos(L) {
  const [CA, PK, PW, CB, CBW] = await Promise.all(['commandos_a/ca_runtime.js', 'pipeline/charkit.js',
    'pipeline/weapons.js', 'commandos_b/charkit.js', 'commandos_b/weapons.js'].map(loadRuntime));
  const cbLib = async () => {   // commandos_b verified library: own clips + enemy/guest clips it lacks (rw/common.js loadLib)
    const lib = await CB.loadAnimLibrary(url('anims/commando_anims.glb'));
    for (const u of ['anims/enemy_anims.glb', 'anims/guest_anims.glb']) {
      try {
        const ex = await CB.loadAnimLibrary(url(u));
        for (const [k, c] of ex.clips) if (!lib.clips.has(k)) lib.clips.set(k, c);
        for (const [k, m] of Object.entries(ex.meta)) if (!lib.meta[k]) lib.meta[k] = m;
      } catch (e) { console.warn('[humanoid-real] optional anim library failed', u, e); }
    }
    return lib;
  };
  const [caLib, caW, bLib, bW] = await Promise.all([CA.loadCALib(), PW.loadWeapons(url('weapons/weapons.glb')), cbLib(),
    CBW.loadWeapons(url('weapons/weapons_b.glb'))]);
  // Both squads use the same UAL skeleton. The Beret, Marine and
  // Sniper have no folded shoulder clip in their own library and
  // would otherwise ride straight across the carrier's head.
  if (!caLib.clips.has('carried') && bLib.clips.has('carried')) {
    caLib.clips.set('carried', bLib.clips.get('carried'));
    caLib.meta.carried ||= bLib.meta.carried;
  }
  await bodyClips(caLib, 'commandos_a'); await bodyClips(bLib, 'commandos_b');
  for (const lib of [caLib, bLib]) {
    const idle = lib.clips.get('idle');
    if (idle) lib.clips.set('idle', restingIdle(idle));
  }
  // the Spy's syringe: the detailed glass-and-nickel model with a moving plunger (art/syringe-prop.js)
  try { if (bW) bW.syringe = syringeWeapon(); } catch (e) { console.warn('[humanoid-real] syringe prop', e); }
  // the Sapper's charges in his hand (plant / take_charge): the same models as on the ground (art/demolition-charge.js)
  try { if (bW) { bW.time_bomb = chargeWeapon('time'); bW.remote_bomb = chargeWeapon('remote'); } } catch (e) { console.warn('[humanoid-real] charge props', e); }
  L.rt.commandos_a = {
    load: (e) => PK.loadCharacter(url(e.glb)),
    create: (tpl) => CA.createCommando(tpl, caLib),
    equip: (h, w) => CA.equipCA(h, caW, w), lib: caLib,
  };
  L.rt.commandos_b = {
    throwable: name => bW?.[name]?.root.clone(true),
    load: (e) => CB.loadCharacter(url(e.glb)),
    create: (tpl, o) => CB.createHumanoid(tpl, bLib, { disguise: o.disguiseTpl || null }),
    equip: (h, w) => CBW.equip(h, bW, w), lib: bLib,
    prop: (h, n) => CBW.equipProp(h, bW, n),   // clip-bound props: time_bomb on plant, mills_bomb on throw, wire_cutters on cut_wire
  };
}

async function initEnemies(L) {
  const [EK, SK] = await Promise.all([loadRuntime('enemies/enemykit.js'), loadRuntime('commandos_b/squadkit.js')]);
  const E = await EK.loadEnemySet(url('enemies/'), { anims: url('anims/base_anims.glb'), weapons: url('weapons/weapons.glb'),
    enemyAnims: url('anims/enemy_anims.glb') });
  try {   // clips the enemy set lacks but the game needs on Germans too (same UAL rig): a body on a commando's shoulder
    const PK = await loadRuntime('pipeline/charkit.js');
    const ca = await PK.loadAnimLibrary(url('anims/commando_anims.glb'));
    for (const n of ['carried']) if (!E.lib.clips.has(n) && ca.clips.has(n)) { E.lib.clips.set(n, ca.clips.get(n)); E.lib.meta[n] ||= ca.meta[n]; }
  } catch (e) { console.warn('[humanoid-real] carried clip for enemies unavailable', e); }
  await bodyClips(E.lib, 'enemies');
  L.rt.enemies = { EK, SK, E, picks: new Map() };
}

async function initGuests(L) {
  const [GK, GC, GW] = await Promise.all([loadRuntime('guests/guestkit.js'), loadRuntime('guests/charkit.js'), loadRuntime('guests/weapons.js')]);
  // LIGHTS OUT's guests hold things (Grethe's pocket pistol, Tonino's stone, the cigarette packs): the commandos_b props
  // (weapons_b.glb; the shared-fetch window above downloads it once for both runtimes)
  const [lib, gW] = await Promise.all([GK.loadGuestLib(),
    GW.loadWeapons(url('weapons/weapons_b.glb')).catch((e) => { console.warn('[humanoid-real] guest props unavailable', e); return null; })]);
  await bodyClips(lib, 'guests');
  L.rt.guests = {
    load: (e) => GC.loadCharacter(url(e.glb)),
    create: (tpl, o) => GK.createGuest(tpl, lib, { id: o.id }), lib,
    equip: (h, w) => GW.equip(h, gW, w),          // weapon in hand (null when weapons_b lacks it)
    prop: (h, n) => GW.equipProp(h, gW, n),       // clip-bound props: stone on throw_stone, cig_pack on the throws (held in the palm, the hand closed round it)
  };
}

async function initDogs(L) {
  const DK = await loadRuntime('guests/dogkit.js');
  L.rt.dogs = { load: (e) => DK.loadDog(url(e.glb)), create: (tpl) => DK.createDog(tpl) };
}

/**
 * Run `fn` with three's file Cache on, then drop what it added: the four runtimes each parse the shared anims GLBs
 * (commando / enemy / guest / base) with their own GLTFLoader, and without this every copy downloaded them again
 * (≈ 5 MB per first mission load). Entries that existed before are kept; the Cache's previous state is restored.
 */
async function withSharedFetches(fn) {
  const C = THREE.Cache, was = C.enabled, before = new Set(Object.keys(C.files));
  C.enabled = true;
  try { return await fn(); } finally {
    for (const k of Object.keys(C.files)) if (!before.has(k)) C.remove(k);
    C.enabled = was;
  }
}

/**
 * Load the manifest, the runtimes and the shared animation libraries. Safe to call repeatedly.
 * @param {{groups?:string[], preload?:string[]}} [opts] groups: commandos|enemies|guests|dogs; preload: character ids
 * @returns {Promise<{manifest:object, rt:object}>}
 */
export async function loadCharacterLibrary({ groups = ['commandos', 'enemies', 'guests', 'dogs'], preload = [] } = {}) {
  if (!loading) loading = withSharedFetches(async () => {
    const manifest = await (await fetch(url('manifest.json'))).json();
    const L = { manifest, rt: {}, tpl: new Map() };
    const init = { commandos: initCommandos, enemies: initEnemies, guests: initGuests, dogs: initDogs };
    await Promise.all([...groups.map(g => init[g](L)), loadPortraitGrain(url('tex/field-grain.webp'), url('tex/knuckle.webp'), url('tex/armoury.webp')),
      loadFaceStudy(url('tex/faces.webp'))]);
    return L;
  });
  LIB = await loading;
  await Promise.all(preload.map(id => template(id)));
  return LIB;
}

/** Library state (null before loadCharacterLibrary resolves). */
export function characterLibrary() { return LIB; }

function template(id) {
  const e = LIB.manifest.characters[id];
  if (!e) return Promise.reject(new Error('unknown character ' + id));
  if (e.group === 'enemies') return Promise.resolve(null);   // enemykit caches its own templates (E.templates)
  const ck = `chr:${id}`;
  if (!LIB.tpl.has(id)) {
    const raw = LIB.rt[e.runtime].load(e);
    const p = id === 'sniper' ?
      Promise.all([raw, loadGrip(url('weapons/field-grip.bin'))]).then(([tpl, rifleGrip]) => Object.assign(tpl, { rifleGrip })) :
      raw;
    LIB.tpl.set(id, p);
    // mission-scoped (engine/scoped-assets.js): a body no kept mission uses is freed after the next mission loads
    p.then((tpl) => scoped(ck, tpl, { bytes: sceneBytes(tpl.gltf.scene) + (tpl.rifleGrip?.byteLength || 0), free: (t) => {
      if (LIB.tpl.get(id) === p) LIB.tpl.delete(id);
      disposeScene(t.gltf.scene);
    } }), () => { if (LIB.tpl.get(id) === p) LIB.tpl.delete(id); });
  } else touch(ck);
  return LIB.tpl.get(id);
}

function enemyType(soldierType = 'soldier', theatre = null) {
  const man = LIB.manifest; let t = soldierType;
  const th = theatre && man.theatres[theatre]; if (th && th[t]) t = th[t];
  if (!man.enemyTypes[t] && man.enemyAliases[t]) t = man.enemyAliases[t];
  return t;
}

/**
 * Squad-aware variant picks for a whole mission (bible §5.2: no two alike within 30 m / same squad, unique faces per
 * squad). Later createRealHumanoid({faction:'enemy', missionId, spawnId}) calls use these picks.
 * @param {string|number} missionId
 * @param {{id:string, soldierType?:string, type?:string, x:number, z:number, squad?:string, theatre?:string}[]} spawns
 * @returns {Map<string, string>} spawnId -> character id
 */
export function assignEnemyLooks(missionId, spawns) {
  const R = LIB && LIB.rt.enemies; if (!R) throw new Error('[humanoid-real] enemies not loaded');
  const sp = spawns.map(s => ({ id: String(s.id), type: enemyType(s.soldierType || s.type, s.theatre), x: s.x || 0, z: s.z || 0, squad: s.squad || null }))
    .filter(s => R.E.variantsByType[s.type]);
  // (seeded with the id the mission had before the 2026-12 renumbering: the same men as always, core/mission-ids.js)
  const picks = R.SK.assignSquadVariants(seedKey(missionId), sp, R.E.variantsByType);
  const out = new Map();
  for (const [sid, v] of picks) { R.picks.set(`${missionId}:${sid}`, v); out.set(sid, v.id); }
  return out;
}

/**
 * The body GLBs a mission's men will be built from, for the load's early downloads (engine/early-fetch.js): the
 * enemies' looks assigned by assignEnemyLooks (its picks) and the squad's bodies (resolve()'s own role → character
 * choice, + the Marine's wetsuit body). The loaders fetch exactly these when the men spawn.
 * @param {string|number} missionId @param {{roles?: string[], mission?: number, ids?: string[]}} [o] the squad's roles,
 *   mission number, other bodies by character id
 * @returns {string[]}
 */
export function missionCharacterUrls(missionId, { roles = [], mission, ids = [] } = {}) {
  if (!LIB) return [];
  const C = LIB.manifest.characters, out = new Set();
  // (a body whose template this page already holds is not fetched again)
  const add = (id) => { const g = id && C[id]?.glb; if (g && C[id].group !== 'enemies' && !LIB.tpl.has(id)) out.add(url(g)); };
  for (const id of ids) add(id);   // bodies named by id (the circus animals: art/unit-model.js prepareCharacters)
  for (const role of new Set(roles)) {
    try { const r = resolve({ faction: 'player', role, mission, missionId }); add(r.id); add(r.water); add(r.disguise); } catch { /* unknown role: built as before */ }
  }
  const pre = `${missionId}:`;
  const E = LIB.rt.enemies?.E;
  for (const [k, v] of LIB.rt.enemies?.picks || []) if (k.startsWith(pre) && v?.url && !E?.templates.has(v.id)) out.add(v.url);
  return [...out];
}

let autoSeed = 0, stagger = 0;
/**
 * LIGHTS OUT: does this player role wear its uniform body (manifest roles.<role>.uniform, e.g. Grethe's signals-auxiliary
 * grey)? From expansion mission `uniformFrom` on (default 6: after Hammerø, e05), unless the spawn says otherwise
 * (`outfit: 'uniform' | 'civilian'`).
 * @param {{uniformFrom?:number}} r @param {{outfit?:string, missionId?:string|number}} opts
 */
export function wearsUniform(r, opts) {
  if (opts.outfit === 'uniform') return true;
  if (opts.outfit === 'civilian') return false;
  const m = String(opts.missionId ?? '').match(/^e0*(\d+)/i);
  return !!m && +m[1] >= (r.uniformFrom ?? 6);
}
function resolve(opts) {
  const man = LIB.manifest, C = man.characters;
  if (opts.id && C[opts.id]) return { id: opts.id, disguise: opts.id === 'spy' ? man.roles.spy.disguise : null };
  const faction = opts.faction || 'player';
  if (faction === 'player') {
    const r = man.roles[opts.role] || man.roles.greenberet;
    let id = r.burns && (opts.burns || (opts.mission ?? 0) >= 8) ? r.burns : r.default;
    if (r.uniform && C[r.uniform] && wearsUniform(r, opts)) id = r.uniform;   // Grethe's signals-auxiliary grey (e06, e08)
    return { id, water: r.water || null, disguise: r.disguise || null };
  }
  if (faction !== 'enemy') return { id: C[opts.role] ? opts.role : C[opts.guestId] ? opts.guestId : 'prisoner_worker' };
  const key = `${opts.missionId ?? 0}:${opts.spawnId ?? opts.seed ?? 'auto' + autoSeed++}`;
  const type = enemyType(opts.soldierType, opts.theatre);
  if (type === 'dog') { const d = Object.keys(C).filter(k => C[k].group === 'dogs'); return { id: d[fnv1a(seedKey(key)) % d.length] }; }
  const pick = opts.variantId || (LIB.rt.enemies && LIB.rt.enemies.picks.get(key) || {}).id;
  const list = man.enemyTypes[type] || man.enemyTypes.rifleman;
  return { id: pick || list[fnv1a(seedKey(key)) % list.length], key };
}

function inView(root, radius = 1.3) {
  if (!view.frustum) return true;
  _sph.center.setFromMatrixPosition(root.matrixWorld); _sph.center.y += 0.9; _sph.radius = radius;
  return view.frustum.intersectsSphere(_sph);
}
/** Off-screen bodies farther than this (m) from the view are not drawn at all (covers their long evening shadows). */
const DRAW_MARGIN = 9;

function hasClip(h, n) {
  if (!h.clip) return true;                        // dogs: the runtime ignores unknown names itself
  return !!((h.clipAlias && h.clipAlias[n]) || h.clip(n));
}

/** Meshes of a built character + its small static kit (squad extras: canteens, pouches, bread bags, bands). */
function kitOf(h) {
  if (h._kit) return h._kit;
  const meshes = [], extras = [];
  h.object.traverse((o) => {
    if (!o.isMesh) return;
    meshes.push(o);
    if (o.isSkinnedMesh) return;
    for (let p = o; p && p !== h.object; p = p.parent) if (/^(weapon_|prop_)/.test(p.name)) return;
    extras.push(o);
  });
  return (h._kit = { meshes, extras });
}

/**
 * Skinning work of a built character (perf/characters-detail): meshes whose skeletons have the same bones and the
 * same inverse bind matrices (LOD bodies, headgear, outfit of one clone) share one Skeleton — the bone matrices are
 * identical, so one update and one bone texture serve them all (the enemy runtime's perfSetup does this for the
 * Germans) — and every skeleton skins once per drawn frame (engine/pose-frame.js).
 */
function shareSkeletons(h) {
  const first = [];
  h.object.traverse((m) => {
    if (!m.isSkinnedMesh || !m.skeleton) return;
    const sk = m.skeleton;
    const same = first.find((f) => f === sk || (f.bones.length === sk.bones.length && f.bones.every((b, i) => b === sk.bones[i])
      && f.boneInverses.every((bi, i) => bi.equals(sk.boneInverses[i]))));
    if (same) m.skeleton = same;
    else first.push(sk);
    poseOncePerFrame(m.skeleton);
  });
}

/**
 * Render walks (main pass + shadow map, GTAO prepass, x-ray, water mirror…) visit every node of a visible subtree, and a
 * man's ~65 bones are most of his ~100 nodes. A bone whose subtree holds nothing but bones draws nothing, so it is
 * marked invisible: the walks skip it, while skinning still reads its world matrix (updateMatrixWorld ignores
 * `visible`). A bone that gets something attached later (a gun in the hand, a prop, kit: Object3D 'childadded') is
 * shown again with its ancestors. Nothing else reads a bone's `visible`.
 */
function pruneBones(h) {
  const mark = (b) => {
    let any = false;
    for (const c of b.children) any = (c.isBone ? mark(c) : true) || any;
    b.visible = any;
    return any;
  };
  const show = (e) => {
    const c = e.child;
    let carries = !c.isBone;
    if (!carries) c.traverse((o) => { if (!o.isBone) carries = true; });
    if (carries) for (let b = e.target; b && b.isBone && !b.visible; b = b.parent) b.visible = true;
  };
  const tops = [];
  h.object.traverse((o) => {
    if (!o.isBone) return;
    o.addEventListener('childadded', show);
    if (!o.parent?.isBone) tops.push(o);
    // the mixer writes ~65 bone quaternions a step and three re-derives each bone's Euler `rotation` from it (a matrix +
    // asin/atan2 per write): nothing reads a bone's Euler angles (poses are quaternions), so the copy is not kept
    o.quaternion._onChange(NO_EULER);
  });
  for (const b of tops) mark(b);
}
const NO_EULER = () => {};

/** A German's rigid kit for art/kit-batch.js: his squad extras and his gun (the rest of his meshes are skinned). */
function batchKit(h) {
  const out = [...kitOf(h).extras];
  h.weapon?.traverse((o) => { if (o.isMesh) out.push(o); });
  return out;
}

function findBone(h, name) {
  const b = h.bones || {}; if (b[name]) return b[name];
  const lc = name.toLowerCase(); for (const k in b) if (k.toLowerCase() === lc) return b[k];
  return null;
}

/**
 * Create a realistic humanoid behind the ARCHITECTURE model interface.
 * @param {{faction?:'player'|'enemy'|'neutral', role?:string, soldierType?:string, seed?:string|number, disguise?:boolean,
 *   id?:string, missionId?:string|number, spawnId?:string, squad?:string, x?:number, z?:number, theatre?:'desert'|'winter',
 *   variantId?:string, mission?:number, burns?:boolean, weapon?:string|null, posture?:boolean, extras?:boolean}} opts
 * @returns {{root:THREE.Group, object:THREE.Group, ready:Promise, characterId:string, entry:object, anim:string,
 *   setAnim:Function, update:Function, setColors:Function, setDisguise:Function, setLOD:Function, show:Function,
 *   setWeapon:Function, getSocket:Function, dispose:Function, inner:object|null}}
 */
export function createRealHumanoid(opts = {}) {
  if (!LIB) throw new Error('[humanoid-real] await loadCharacterLibrary() first');
  const R = resolve(opts);
  const entry = LIB.manifest.characters[R.id];
  const faction = entry.faction;
  const root = new THREE.Group(); root.name = `real:${R.id}`;
  const body = new THREE.Group(); body.name = 'body'; root.add(body);   // built bodies live here (culling toggles it)
  // (h: the reduced-rate step counter, staggered over the men so their 15 / 30 Hz steps spread over the frames)
  const st = { anim: 'idle', o: {}, colors: null, disguise: !!opts.disguise, lodPx: null, acc: 0, n: 0, h: (stagger++ & 3), deadT: 0, frozen: false };
  let land = null, water = null, cur = null;
  const both = () => [land, water].filter(Boolean);
  // depth LOD (module doc above): the parts of `dl.h` (his body when found) the depth passes hide / show
  // (assignShadowVariant: the shadow scan never meets a shown-only-in-depth part, art/depth-lod.js)
  const dl = { h: null, hide: [], show: [], stale: true };
  const depthLists = () => { dl.stale = false; dl.h = cur; depthLodParts(cur, dl.hide, dl.show, assignShadowVariant); };

  const build = async (id, disguiseTpl) => {
    const e = LIB.manifest.characters[id];
    if (e.group === 'enemies') {
      const { E, SK } = LIB.rt.enemies;
      const variant = E.variantsByType[e.soldierType].find(v => v.id === id);
      const spawn = { id: String(opts.spawnId ?? opts.seed ?? R.key ?? id), type: e.soldierType, x: opts.x || 0, z: opts.z || 0, squad: opts.squad || null };
      return SK.spawnSquadMember(E, seedKey(opts.missionId ?? 0), spawn, variant, { posture: opts.posture !== false, extras: opts.extras !== false });
    }
    const rt = LIB.rt[e.runtime]; const tpl = await template(id);
    const h = rt.create(tpl, { id, disguiseTpl });
    if (tpl.rifleGrip) h.rifleGrip = tpl.rifleGrip;
    const w = opts.weapon === undefined ? DEFAULT_WEAPON[id] : opts.weapon;
    if (w && rt.equip) rt.equip(h, w);
    return h;
  };
  const defSpeed = (n) => {
    const t = SPEED[faction === 'player' ? 'player' : faction] || SPEED.player;
    if (faction === 'player' && n === 'run' && /greenberet|driver/.test(R.id)) return SPEED.fast.run;
    return t[n] ?? null;
  };
  const play = (name, o = {}) => {
    if (water) {                                  // the Marine swaps to the wetsuit body in water (manifest.roles.diver)
      // (setWet: the host says when he is in the water — an action there, the harpoon shot, keeps the wetsuit on)
      const next = (st.wet ?? WATER.has(name)) ? water : land;
      if (next !== cur) {
        cur.object.visible = false;
        // The dormant rig can still have the stock in its crawling hand.
        // Its last pose never led into this one. Start the new clip from
        // the shared mount instead of replaying a second draw in the air.
        next._ho = next._homeBlend = next._wLast = null;
        next.object.visible = true;
        cur = model.inner = next;
        applyLOD();
      }
    }
    const n = hasClip(cur, name) ? name : 'idle';
    const opt = { loop: o.loop !== false };
    if (o.fade != null) opt.fade = o.fade;
    if (o.transition === false) opt.transition = false;
    const ms = o.moveSpeed ?? (LOCO.has(n) ? (model.moveSpeed ?? defSpeed(n)) : null);
    if (ms != null) opt.speed = ms; else if (o.speed != null) opt.timeScale = o.speed;   // stub semantics: speed = playback rate
    const previous = cur.bodyBlend?.target;
    const act = cur.setAnim(n, opt);
    // Idle time accumulated before a new clip began must never advance
    // its fade. Otherwise a sprint can start 3 frames into its first step.
    if (cur.bodyBlend?.target !== previous) st.acc = 0;
    if (o.restart && o.loop === false && act && typeof act.reset === 'function') act.reset().play();   // replay a one-shot
    st.deadT = 0; st.frozen = false;
  };
  const applyLOD = () => {
    const px = st.lodPx ?? st.band ?? view.px, far = px < HALF_RATE_PX;
    dl.stale = true;
    for (const h of both()) {
      h.autoLOD ? h.autoLOD(px) : h.setLOD && h.setLOD(px >= 60 ? 'LOD0' : px >= 28 ? 'LOD1' : 'LOD2');
      showPortrait(h, R.id, st.band === 160 && h === cur && px >= 60, view.snow, view.dust, st.passing);
      if (h._far === far) continue;
      // zoomed out: posture overlay off (1-2 px at this size, but 2 subtree matrix updates per frame), small kit off,
      // no GTAO prepass draw (contact AO of a 70 px figure is not visible)
      h._far = far;
      if (h.posture) h.posture.enabled = !far;
      const k = kitOf(h);
      for (const m of k.extras) m.visible = !far;
      for (const m of k.meshes) m.userData.aoExclude = far;
    }
  };

  const model = {
    root, object: root, characterId: R.id, entry, faction, anim: 'idle', disguised: st.disguise, moveSpeed: null, inner: null,
    // Presentation only. Follow the portrait playing the same voice line.
    voiceLine(active) { st.voicing = !!active; },
    setAnim(name, o = {}) {
      if (name === model.anim && !o.restart && o.moveSpeed == null && cur) return;
      model.anim = name; st.anim = name; st.o = o;
      if (cur) play(name, o);
    },
    /**
     * In the water or not (the Marine's wetsuit body, manifest.roles.diver): overrides the clip-name rule (swim / dive
     * clips → wetsuit), so an action played in the water (the harpoon shot, the knife, gear on / off) keeps it on.
     * null = back to the clip-name rule.
     */
    setWet(on) {
      const v = on == null ? null : !!on;
      if (v === (st.wet ?? null)) return;
      st.wet = v;
      if (cur && water) play(st.anim, { ...st.o, fade: 0 });
    },
    /** Step the animation. @returns {boolean} true when the pose changed (the mixer stepped) */
    update(dt) {
      if (!cur) return false;
      st.acc += dt;
      body.visible = inView(root, DRAW_MARGIN);   // render culling of the whole skeleton subtree (all passes)
      if (st.frozen) return false;
      if (!inView(root) && (++st.n & 3)) return false;   // off screen: every 4th call, same total time
      // zoomed out (LOD1/2): 30 Hz, same total time. Not while moving (walk, run, crawl…): the planted feet / elbows
      // move against the root every frame, and a pose that only catches up every other frame makes the planted foot
      // slide on alternate frames — the walk reads as a jerk (playtest)
      // (a standing idle — a breathing loop — at 15 Hz: it pays for the walkers' full rate)
      const px = st.lodPx ?? st.band ?? view.px;
      // A change to idle can still contain an almost full-strength run.
      // Keep that short interval at the moving rate, including an IK fade
      // at the edge of the tactical posture band.
      const p = cur.posture;
      if (!cur.bodyBlend?.duration && (!p || p.strength === Number(p.enabled))) {
        if (px < HALF_RATE_PX && !LOCO.has(model.anim) && !CRAWLING.test(model.anim) && (++st.h & (IDLE_LOOP.test(model.anim) ? 3 : 1))) return false;
        if (px >= HALF_RATE_PX && px < IDLE_RATE_PX && IDLE_LOOP.test(model.anim) && !BUSY_IDLE.has(cur._anim) && (++st.h & (HALF_IDLE.has(cur._anim) ? 1 : 3))) return false;
      }
      const step = st.acc; st.acc = 0;
      cur.update(step);
      if (cur.portrait) {
        const {clock,speech}=cur.portrait;
        const t=clock.value+=step;
        const active=st.voicing || /^(talk|speak|converse)/.test(model.anim);
        const amount=active && !model.anim.startsWith('dead') ? .52+.28*Math.sin(26*t)+.17*Math.sin(41*t+.6) : 0;
        speech.value+=(amount-speech.value)*(1-Math.exp(-31*step));
      }
      if ((model.anim === 'dead' || model.anim === 'dead_prone') && (st.deadT += step) > 1.5) st.frozen = true;   // settled corpse: stop stepping its mixer
      return true;
    },
    setColors(c = {}) {
      st.colors = c;
      const pass = {}; for (const k of ['tint', 'skin', 'cloth']) if (Array.isArray(c[k])) pass[k] = c[k];   // stub hex keys are ignored
      if (Object.keys(pass).length) for (const h of both()) h.setColors && h.setColors(pass);
    },
    setDisguise(on) {
      st.disguise = !!on; model.disguised = st.disguise; dl.stale = true;
      if (R.disguise && land && land.setDisguise) {
        land.setDisguise(st.disguise);
        if (land.portrait?.active) showPortrait(land, R.id, true, view.snow, view.dust, st.passing);
      }
    },
    /** LOD override in CSS px per metre (null = follow setCharacterView). */
    setLOD(pxPerMetre) { st.lodPx = pxPerMetre; applyLOD(); },
    // Same materials as the flight close-up, on native LOD0.
    _portraitPreview(on) { if (st.band !== 160) showPortrait(cur, R.id, on, view.snow, view.dust, true); },
    _view(camera, focal) {
      const loose = cur?._looseStock;
      if (loose?.mesh.visible) {
        const pos = _sph.center.setFromMatrixPosition(loose.mesh.matrixWorld);
        _sph.radius = 1;
        const e = focal && camera.matrixWorldInverse.elements;
        const seen = focal && (!view.frustum || view.frustum.intersectsSphere(_sph));
        const distance = seen && -(e[2]*pos.x + e[6]*pos.y + e[10]*pos.z + e[14]);
        const previous = loose.look.held ? 160 : 18;
        const next = seen ? projectedBand(distance, focal, previous) : 18;
        const near = flightBand(next, previous, camera?.userData?.flightTarget, root.id) === 160;
        if (near !== !!loose.look.held) fitDisplay(loose.look, near ? loose.mesh : null);
      }
      let band, depth;
      if (focal) {
        // A seated figure is in its socket's frame. Its local coordinates
        // near (0, 0, 0) say nothing about its distance from the lens.
        const e = camera.matrixWorldInverse.elements;
        const p = root.userData.vehicleFigure ? _sph.center.setFromMatrixPosition(root.matrixWorld) : root.position;
        // A seated figure borrows the same scratch vector as inView().
        const x = p.x, y = p.y + 1, z = p.z;
        depth = -(e[2]*x + e[6]*y + e[10]*z + e[14]);
        if (camera.userData?.opticActor === root.id) focal *= camera.userData.opticZoom;
        // During the brief glance down, a distant man at the margin
        // can cross the portrait threshold solely because the lens tilts.
        // Use slant range for new arrivals until the ordinary view returns.
        const placing = camera.userData?.placing;
        const margin = portraitRadius(st.band, placing, st.passing);
        let next = inView(root, margin) ? projectedBand(depth, focal, st.band) : 18;
        if (placing && next === 160 && st.band !== 160) {
          const w = camera.matrixWorld.elements;
          const range = Math.hypot(x-w[12], y-w[13], z-w[14]);
          if (projectedBand(range, focal, st.band) !== 160) next = 64;
        }
        band = flightBand(next, st.band, camera.userData?.flightTarget, root.id);
      } else band = tacticalBand(view.px, st.band);
      // A cold impact keeps native LOD0 geometry and all material detail.
      // Never simplify an actor already seen at shoulder distance. Re-evaluate
      // on returning to ordinary play even if the numerical band stays near.
      const passing = band === 160 && camera?.userData?.flightTarget === root.id &&
        (st.band === 160 ? !!st.passing : !portraitReady(cur, R.id));
      if (band !== st.band || passing !== !!st.passing) {
        st.band = band; st.passing = passing; applyLOD();
      }
      if (band === 160 && cur?.portrait) {
        // Ramp from the tactical atlas to fibres, weathering and skin
        // detail. The 5 m fallback also works on short phone viewports.
        const scale = Math.max(focal,520) / Math.max(.25,depth);
        cur.portrait.intensity.value = THREE.MathUtils.smoothstep(scale,104,145);
      }
    },
    /** Depth LOD: find his parts again if anything changed (outside renders: setCharacterView). */
    _depthPrep() { if (dl.stale || dl.h !== cur) depthLists(); },
    /** Depth LOD: flip him to his depth parts (on: only if they are as found; @returns {boolean} flipped) or back. */
    _depthSwap(on) {
      if (!on) { depthSwapOff(dl.hide, dl.show); return false; }
      if (!dl.hide.length || dl.stale || dl.h !== cur || !root.visible || !body.visible) return false;
      if (depthSwapOn(dl.hide, dl.show)) return true;
      dl.stale = true; // (changed since they were found: again before the next frame)
      return false;
    },
    show(part, v) { dl.stale = true; for (const h of both()) h.show && h.show(part, v); },
    /** Equip a weapon prop by name (weapons.glb); a falsy name hides the current one (hands free). */
    setWeapon(name) {
      const rt = LIB.rt[entry.runtime]; if (!rt || !rt.equip) return null;
      return both().map((h) => {
        if (!name) { if (h.weapon) h.weapon.visible = false; return null; }
        if (h.weapon && h.weaponName === name) { h.weapon.visible = true; return h.weapon; }
        const w = rt.equip(h, name); if (w) w.visible = true;
        if (h.portrait?.active) fitWeapon(h);
        return w;
      })[0] || null;
    },
    /** Name of the weapon in hand ('' when hidden or none). */
    weaponName() { return cur && cur.weapon && cur.weapon.visible !== false ? cur.weaponName || '' : ''; },
    /** True when the built character has this clip (false before `ready`). */
    hasAnim(name) { return !!cur && hasClip(cur, name); },
    /** The three throwable props share the commando library across kits. */
    throwable(name) { return LIB.rt.commandos_b?.throwable(name); },
    /** Clip-bound hand prop (commandos_b runtime: time_bomb, remote_bomb, mills_bomb, wire_cutters); null elsewhere. */
    equipProp(name) {
      const rt = LIB.rt[entry.runtime]; if (!rt || !rt.prop || !land) return null;
      return rt.prop(land, name);
    },
    /** Bone (hand_r, hand_l, head, spine_03, pelvis, ...) or equipped-weapon socket (muzzle, grip_r, grip_l, butt, ...). */
    getSocket(name) {
      if (!cur) return null;
      const ws = cur.weapon && cur.weapon.userData.sockets;
      return (ws && ws[name]) || findBone(cur, name);
    },
    dispose() {
      live.delete(model); root.removeFromParent();
      for (const h of both()) {
        if (h.portrait) showPortrait(h, R.id, false);
        h.visor?.dispose();
        h.uniform?.dispose();
        for (const layer of h.portrait?.layers || []) {
          layer.mat.dispose();
          if (layer.custom) layer.custom.dispose();
        }
        for (const m of h.portrait?.kit || []) {
          m.removeFromParent();
          if (!m.userData.sharedGeometry) m.geometry.dispose();
          m.material.dispose();
        }
        clearLooseStock(h);
        releaseWeapons(h.portrait);
        if (h._kitBatched) unregisterKit(h._kitBatched);
        if (h.mixer) { h.mixer.stopAllAction(); h.mixer.uncacheRoot(h.object); }
        h.object.removeFromParent();
        // each clone has its own Skeleton: free its bone texture (the template's geometry / materials stay shared)
        h.object.traverse((n) => { if (n.isSkinnedMesh) n.skeleton?.dispose(); });
      }
      land = water = cur = null; model.inner = null;
    },
  };
  model.ready = (async () => {
    const disguiseTpl = R.disguise ? await template(R.disguise) : null;
    land = await build(R.id, disguiseTpl);
    if (R.water) water = await build(R.water, null);
    for (const h of both()) { h.object.visible = false; body.add(h.object); shareSkeletons(h); pruneBones(h); }
    if (!live.has(model)) { for (const h of both()) h.object.removeFromParent(); return model; }   // disposed while loading
    cur = land; cur.object.visible = true; model.inner = cur;
    if (st.colors) model.setColors(st.colors);
    model.setDisguise(st.disguise);
    if (faction === 'player') kitOf(land); // legacy belt extras may be hidden, the pack must remain
    // The farmhand shares the Spy's flat-cap cut. Keep its tactical brim
    // on the same pattern as the portrait, including in a guest outfit.
    if (faction === 'player' || land.info?.headgear?.type==='flat_cap') fitUniform(land,R.id);
    fitVisors(land,R.id);
    applyLOD();
    // the Germans' kit extras and guns draw batched across the platoon (art/kit-batch.js)
    if (entry.group === 'enemies') for (const h of both()) { h._kitBatched = batchKit(h); registerKit(h._kitBatched); }
    play(st.anim, { ...st.o, fade: 0 });
    cur.update(0);
    return model;
  })().catch((e) => { console.error('[humanoid-real] failed to build', R.id, e); return model; });
  live.add(model);
  return model;
}

/**
 * Per-frame view state shared by every live character: frustum for off-screen throttling, px/m for LOD
 * (40 × zoom for the game camera; LOD0 >= 60, LOD1 >= 28 px/m; enemies use their own 120/50 thresholds).
 * @param {{camera?:THREE.Camera|false, pxPerMetre?:number,height?:number,snow?:boolean,dust?:boolean}} v camera false = disable culling / throttling
 */
export function setCharacterView({ camera = null, pxPerMetre = null, height = 0, snow = false, dust = false } = {}) {
  if (camera === false) view.frustum = null;   // several views (camera rig split screen): no frustum culling
  else if (camera) {
    camera.updateMatrixWorld();
    _m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    (view.frustum || (view.frustum = new THREE.Frustum())).setFromProjectionMatrix(_m4);
  }
  view.snow = snow;
  view.dust = dust;
  const changed = pxPerMetre != null && pxPerMetre !== view.px;
  if (changed) view.px = pxPerMetre;
  const focal = camera?.isPerspectiveCamera ? height * camera.projectionMatrix.elements[5] / 2 : 0;
  if (changed || focal || view.focal) for (const m of live) m._view(camera, focal);
  view.focal = focal;
  if (PERF.depthLod !== false) for (const m of live) m._depthPrep(); // (depth LOD parts found again where they changed)
}

/** Dispose every live character (mission unload). */
export function disposeAllCharacters() { for (const m of [...live]) m.dispose(); clearHeadCache(); disposeKit(); }

/** Live character count (debug / perf overlay). */
export function liveCharacterCount() { return live.size; }

export default createRealHumanoid;
