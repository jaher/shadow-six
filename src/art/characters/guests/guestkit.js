// Copied from scratchpad chars/guests/pipeline/web/guestkit.js by tools/characters/consolidate/copy_runtime.py (imports/URLs rewritten; moved to src/art/characters in art integration 2). CC0 project code.
// guestkit.js - SHADOW SIX runtime for the GUESTS (McRae, Informer, Gilbert + 4 M18 prisoners, tram driver).
// Built on charkit.js (rework commandos_b: gait variants by speed, per-character grounding, prone death) with:
//  * lib = shared rework anims (commandos_b/out/anims.glb) + guests/out/guest_anims.glb overlay (guest clips win)
//  * per-guest abilities (design-spec §3.5 / §3.1 table): M18 prisoners cannot crawl -> crawl/crawl_idle map to the
//    crouched walk/idle so a stray order never lies them down
//  * states: tied (bible §6: hands tied until freed) and following (single file behind Gilbert, 1.0 m spacing)
//    re-route the generic names: idle/walk/run -> tied_* / follow_*
//  * posture-aware transitions: standing <-> prone goes through go_prone / get_up (no 0.2 s cross-fade teleport);
//    run -> die uses die_run (stumble forward) and longer fades between very different poses
import * as THREE from 'three';
import { fitCuffs } from '../cuff-fit.js';
import { loadAnimLibrary, createHumanoid, VARIANTS, PRONE } from './charkit.js';
import { attachSkirtRig, SKIRT_RIG } from './skirt-rig.js';

export const BASE_LIB = new URL('../../../../assets/characters/anims/commando_anims.glb', import.meta.url).href;
export const GUEST_LIB = new URL('../../../../assets/characters/anims/guest_anims.glb', import.meta.url).href;

const LARK_ALIAS = { idle: 'idle_grethe', walk: 'walk_lark', run: 'run_lark', sprint: 'run_lark', throw: 'throw_lark', throw_stone: 'throw_lark',
  die: 'die_lark', dead: 'dead_lark', crawl: 'crawl_lark', crawl_unarmed: 'crawl_lark', crawl_knife: 'crawl_lark',
  crawl_idle: 'crawl_idle_lark', crawl_idle_unarmed: 'crawl_idle_lark',
  crouch_walk: 'crouch_walk_lark', crouch_fast: 'crouch_walk_lark', crouch_idle: 'crouch_idle_lark' };
// r12 (verify-r7 #1): the aux uniform's skirt is a narrow one that fits her thighs closely. Lying (face down: the crawl,
// the end of her fall, the corpse) it keeps the shape it has standing - the legs fill it, nothing hangs - and only the
// legs push it (their capsules as fitted to the standing cloth); the r10/r11 gravity on its bones and the full-size
// capsules folded its side panels round the thighs and the stockings came through them
const SNUG_LYING = { lyingUpperHold: 1, lyingLowerHold: 1, lyingFat: 0, legGapLying: 0.006 };
// r12 (verify-r7 #7): the uniformed Lark tosses with her hips square (lo_clips throw_lark_aux): the source throw's pelvis
// tilt read as a raised thigh to her narrow skirt's rig, which swung its front out into a faceted blob
// r17 (verify-r11 #1): and rests her left hand on her own bag, which rides 4 cm higher on the narrow skirt than the
// civilian bag on the coat: her own idle, small talk and crouch idle (lo_clips larkIdles); her walk and crouch walk keep
// the swinging left hand out of her own bag (lo_clips keepOutOfBag)
const AUX_ALIAS = { ...LARK_ALIAS, throw: 'throw_lark_aux', throw_stone: 'throw_lark_aux',
  idle: 'idle_grethe_aux', crouch_idle: 'crouch_idle_lark_aux', smalltalk: 'smalltalk_aux', smalltalk_idle: 'smalltalk_idle_aux',
  walk: 'walk_lark_aux', crouch_walk: 'crouch_walk_lark_aux', crouch_fast: 'crouch_walk_lark_aux' };
// r12b: the inside of a LIGHTS OUT guest's clothes (back faces of cloth: a skirt's or coat's lining seen up the hem in the
// crawl, the kneel or the crouch, a cap's crown from below) is lit at this fraction - before, double-sided cloth lit its
// inside like its outside and an open hem read as a pale glassy sheet (charkit patchShading, material.userData.s6Back)
const BACK_SHADE = 0.42;
export const GUESTS = {
  mcrae: { canCrawl: true, mission: 10 }, informer: { canCrawl: true, mission: 12 }, civ_tram_driver: { canCrawl: true, mission: 15 },
  gilbert: { canCrawl: false, mission: 17, leader: true }, prisoner_farmhand: { canCrawl: false, mission: 17 }, prisoner_worker: { canCrawl: false, mission: 17 },
  prisoner_oldman: { canCrawl: false, mission: 17 }, prisoner_clerk: { canCrawl: false, mission: 17 },
  // LIGHTS OUT player guests (keys 7 / 8): their own idles; tied / following / prone exactly as every guest
  // r13: and throws his cigarette packs with his own street throw (throw_tonino = throw_stone's motion, his hand closed
  // round the pack: weapons.js); stones keep throw_stone (unit-anim-map)
  // r17 (verify-r11 #1b): his idle stands with his fists on his hips (the r16 hands 'in his pockets' ran his forearms
  // through his cord and cigarette packs); he walks with his left arm a little out, clear of his stone pouch
  // (walk_tonino -> walk_fast_tonino by speed: charkit VARIANTS)
  // r20 (verify-r14's prone check): dying from the crawl (charkit die / dead -> die_prone / dead_prone) the six's prone
  // death laid his left hand on his cap with the fingers 37 mm into it; his own takes keep the hand 16.5 cm from the
  // middle of his head (lo_clips die_prone_tonino / dead_prone_tonino), played under the library names (clipOverride)
  tonino: { canCrawl: true, alias: { idle: 'idle_tonino', throw: 'throw_tonino', walk: 'walk_tonino', crouch_idle: 'crouch_idle_tonino' }, backShade: BACK_SHADE,
    clipOverride: { die_prone: 'die_prone_tonino', dead_prone: 'dead_prone_tonino' } },
  // Lark runs with her own short-step run (lo_clips run_lark): the six's lunge spread her feet a metre apart in a 1943
  // coat or skirt and tented the hem between the knees (verify-r1); and walks with her own civilian step (walk_lark:
  // verify-r2, both Larks marched with the six's long military stride)
  // r11 (verify-r6 #1-#3): and throws, dies and crawls with her own clips (lo_clips throw_lark, die_lark / dead_lark,
  // crawl_lark / crawl_idle_lark): the six's spread her legs where a coat or a narrow skirt cannot follow (the bowling
  // lunge of the throw, Death01's knees-apart squat, the frog crawl). die / dead from a stand, from the run (r11b: no
  // die_run stumble for her), tied or following; prone she dies prone (charkit die_prone)
  // r12 (verify-r7 #2): and crouches with her own knees-together crouch (crouch_walk_lark / crouch_idle_lark)
  // r12b: her coat keeps the r11 leg capsules (capMinVerts 0: the aux's calf-capsule repair moved the coat's thigh
  // fits and the throw's lunge put the slacks through the coat front) and kneeling the hem rides 6 cm over her calves
  // r18 (verify-r12): lying face down her coat's front lies flat between her and the ground (groundUnder: skirt-rig.js) -
  // pushed out round her thighs it stood beside her hips as flat flaps in the crawl
  grethe: { canCrawl: true, alias: LARK_ALIAS, ownDie: true, backShade: BACK_SHADE, skirt: { capMinVerts: 0, kneelShinGap: 0.06, groundUnder: 1 } },
  // r12b: kneeling (die_lark 0.45-0.85 s) the along-spoke push only for short moves (pushAlongMax: a thigh point needing
  // more went the whole thigh down and the skirt ballooned round her knees) and the hem 6 cm clear of the calves lying back
  // r20 (verify-r14 #5, the peplum in the walk / throw / crouch walk): her narrow skirt is pushed out by the thighs from
  // the hip down instead of turned about the hinge - leg samples up to the hip (legPts 0.15 / 0.25, their reach from the
  // leg capsule: capReach) shift the spokes out, so the jacket's peplum riding on them moves forward with the skirt
  // without tipping up into a flap; a leg point is pushed by how much nearer it comes than at bind (restRelative), the
  // turn spread round the ring (needSpread), less of the legs' swing as a turn (gain) and 12 mm round the legs (legGap)
  // r21 (verify-r15 #1, BLOCKING: in the crouch walk - and the walk, run and crouch idle - the jacket's front stood off
  // the skirt in stiff pointed flaps): her jacket's peplum has its own bones (skirt-rig.js drivePeplum). Where it lies
  // close on the skirt (the sides, the back) it rides the skirt as before; over the 7 cm cavity in front of her lower
  // belly it hangs from the waist toward the world's down (pepHang, at most pepHangMax rad: the crouch tips her pelvis
  // 12-17 deg back and the front, riding the pelvis, rose 3.5 cm like a lid) and is pushed out only by the skirt under it
  // r22 (verify-r16 #1, BLOCKING: the front corner still a stiff pointed wing): the jacket's hem band droops off that
  // plate toward the world's down (pepDroop of the turn between them, at most pepDroopMax rad) until it rests on the
  // skirt - the hem bones skirt_NN_q - so where the thighs lift the plate its edge rolls over instead of sticking out
  // r23 (verify-r17 #14: the crawl's limbclear 65 -> 67, her right fingertips 6-10 mm into the jacket under her chest):
  // prone-fit lays a body by its lowest torso vertex; with the r22 jacket (its hem band on the hem bones, out of the
  // torso set) that is her chest, 1.1-1.3 cm under r21's, and every hand-under-chest frame of the crawl went deeper
  // alike - her trunk keeps r21's height: the lowest torso vertex at the ground instead of 1 cm into it
  grethe_aux: { canCrawl: true, alias: AUX_ALIAS, ownDie: true, backShade: BACK_SHADE, proneTrunkClear: 0.0,
    skirt: { ...SNUG_LYING, hemOwn: 1, pushAlong: 1, pushAlongMax: 0.03, kneelShinGap: 0.06, restRelative: 1, needSpread: 0.9, capReach: 1,
      gain: 0.4, legGap: 0.012, legPts: [0.15, 0.25, 0.35, 0.5, 0.65, 0.8, 0.9, 1.0, 1.1, 1.25, 1.45],
      pepHang: 1, pepHangMax: 0.44, pepSpread: 0.75, pepSpread2: 0.5, pepDroop: 0.7, pepDroopMax: 0.8,
      // r22b: lying, 12 mm over the leg capsules (SNUG_LYING's 6 mm): the r22 skirt tube (its top 8 mm higher under the
      // softened peplum, its pivots up to 1 cm out) let the stockings through its back panel face down in die_prone
      legGapLying: 0.012 } },
};

export async function loadGuestLib(base = BASE_LIB, extra = GUEST_LIB) {
  const lib = await loadAnimLibrary(base);
  const ex = await loadAnimLibrary(extra);
  for (const [k, c] of ex.clips) lib.clips.set(k, c);
  Object.assign(lib.meta, ex.meta);
  return lib;
}

// gait variants for the guest-only locomotion clips (speed in m/s picks the clip; timeScale matches groundSpeed)
Object.assign(VARIANTS, {
  tied_walk: [['tied_walk', 1.45], ['tied_walk_fast', 1e9]],
  follow_walk: [['follow_walk', 1e9]],
});
PRONE.add('go_prone'); PRONE.add('crawl_lark'); PRONE.add('crawl_idle_lark');

const POSTURE = (n) => /^(crawl|die_prone|dead_prone|go_prone)/.test(n) ? 'prone' : /^(dead|die)/.test(n) ? 'down'
  : /^(sit|drive|boat_sit|board_)/.test(n) ? 'seat' : /^crouch|^follow_idle/.test(n) ? 'crouch' : 'stand';

export function createGuest(tpl, lib, opts = {}) {
  fitCuffs(tpl);
  const id = opts.id || (tpl.url || '').split('/').pop().replace('.glb', '');
  const cfg = GUESTS[id] || { canCrawl: true };
  if (cfg.backShade && !tpl._s6Back) {   // once per template: its materials are shared by every instance
    tpl._s6Back = true;
    tpl.gltf.scene.traverse((o) => { if (o.isMesh && o.material?.userData?.s6patched) { o.material.userData.s6Back = cfg.backShade; o.material.needsUpdate = true; } });
  }
  if (cfg.clipOverride && !tpl.clipOverride) tpl.clipOverride = cfg.clipOverride;   // r20: before the first clip is adapted (per template)
  if (cfg.proneTrunkClear !== undefined && tpl.proneTrunkClear === undefined) tpl.proneTrunkClear = cfg.proneTrunkClear;   // r23: prone-fit's trunk clearance (per template)
  const h = createHumanoid(tpl, lib, opts);
  attachSkirtRig(h, cfg.skirt ? { ...SKIRT_RIG, ...cfg.skirt } : SKIRT_RIG);   // LIGHTS OUT r8: Lark's skirts on spokes pushed by the legs (skirt-rig.js); no-op without skirt_NN bones
  const base = h.setAnim;
  h.guest = { id, ...cfg }; h.tied = false; h.following = false;
  h.setTied = (on) => { h.tied = !!on; };
  h.setFollowing = (on) => { h.following = !!on; };
  let queued = null;
  h.ownTransitions = true;   // go_prone / get_up handled here (unit-model does not insert them again)
  // played over the game's stance-change time when the host sets h.trDur (unit-model: CONFIG.units.stanceDown / Up)
  const trScale = (tr) => { const want = h.trDur && h.trDur[tr], d = h.clip(tr)?.duration; return want && d ? d / want : 1; };
  h.setAnim = (name, o = {}) => {
    if (h._settled && h._settled !== h.animClip) h._settled = null;
    let n = name;
    if (!cfg.canCrawl && /^crawl/.test(n)) n = /^crawl_idle/.test(n) ? 'crouch_idle' : 'crouch_walk';   // crawl, crawl_unarmed, crawl_idle(_unarmed)
    if (h.tied) { n = { idle: 'tied_idle', walk: 'tied_walk', run: 'tied_walk' }[n] || n; if (o.speed > 2.3) o = { ...o, speed: 2.3 }; }   // tied: no running (the game caps the move speed too)
    else if (h.following) n = { idle: 'follow_idle', walk: 'follow_walk' }[n] || n;
    else if (cfg.alias && cfg.alias[n] && lib.clips.has(cfg.alias[n]) && n !== 'die' && n !== 'dead') n = cfg.alias[n];   // a guest's own idle (Tonino, Grethe)
    const from = h.animClip || h.anim || 'idle', pf = POSTURE(from);
    if (h.animClip === 'go_prone' && queued && /^crawl/.test(n)) { queued = { n, o }; return; }
    // posture change stand -> prone: play go_prone first, then the requested prone clip
    if (o.fade !== 0 && pf !== 'prone' && pf !== 'down' && /^crawl/.test(n) && lib.clips.has('go_prone')) {
      queued = { n, o }; const a = base('go_prone', { loop: false, fade: 0.08, timeScale: trScale('go_prone') }); h._prone = true; return a;   // short fade: no toe dip
    }
    if (o.fade !== 0 && pf === 'prone' && /^crawl/.test(from) && !/^(crawl|die|dead)/.test(n) && lib.clips.has('get_up')) {
      queued = { n, o }; return base('get_up', { loop: false, fade: 0.1, timeScale: trScale('get_up') });
    }
    if ((lib.meta[h.animClip] || {}).travel && h._settled !== h.animClip && (n === 'dead' || n === (lib.meta[h.animClip] || {}).next)) { settle(); if (n === 'dead') return; }
    queued = null;
    if (n === 'die' && /^(run|walk_fast|sprint)/.test(from) && lib.clips.has('die_run') && !(cfg.ownDie && !h._prone)) {   // phase-matched forward fall
      const a = h.mixer.existingAction(h.clip(from)); const ph = a ? (a.time / a.getClip().duration) % 1 : 0;
      const k = Math.round(ph * 4) % 4; n = k ? 'die_run_' + k * 25 : 'die_run'; if (!lib.clips.has(n)) n = 'die_run';
    } else if ((n === 'die' || n === 'dead') && !h._prone && cfg.alias && cfg.alias[n] && lib.clips.has(cfg.alias[n])) n = cfg.alias[n];   // r11: Lark's own fall (r11b: from the run, tied or following too - die_run's stumble and Death01's squat both spread her knees through the skirt)
    const fade = o.fade ?? (/^die_run/.test(n) ? 0.15 : pf !== POSTURE(n) ? 0.35 : 0.2);
    return base(n, { ...o, fade });
  };
  // clips that end displaced (meta.travel / travelYaw: die_run, board_*): when they finish, move/turn the root by that
  // amount and continue with meta.next at no fade -> the body stays exactly where the clip left it
  const settle = () => {
    const cn = h.animClip, m = lib.meta[cn] || {}; if (!m.travel || h._settled === cn) return false;
    h._settled = cn;
    const obj = h.object; obj.updateMatrixWorld(true);
    const d = new THREE.Vector3(...m.travel).multiplyScalar(h.info.pelvisRatio || 1);   // clip pelvis motion is scaled by pelvisRatio (adaptClip)
    d.applyQuaternion(obj.quaternion); obj.position.add(d);
    if (m.travelYaw) obj.rotateY(THREE.MathUtils.degToRad(m.travelYaw));
    if (m.next) { base(m.next, { loop: (lib.meta[m.next] || {}).loop !== false, fade: 0 }); if (m.prone) h._prone = true; }
    return true;
  };
  h.settle = settle;
  const upd = h.update;
  h.update = (dt) => {
    upd(dt);
    const cn = h.animClip; if (!cn) return;
    const a = h.mixer.existingAction(h.clip(cn)); if (!a) return;
    const left = a.getClip().duration - a.time;
    if (queued && (cn === 'go_prone' || cn === 'get_up') && left <= 0.12) { const q = queued; queued = null; base(q.n, { ...q.o, fade: 0.12 }); }
    else if ((lib.meta[cn] || {}).travel && left <= 1e-3) { settle(); h.mixer.update(0); }
  };
  return h;
}
