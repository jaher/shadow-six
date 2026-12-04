/**
 * A man at work with a long-handled shovel (visual only — the sim never reads any of it): an internee of a coal gang
 * (a mission spawn's `work: 'shovel'`, enemy or guest), drawn shovelling at his place — the blade in, the lever, the
 * lift, the load thrown to his left — in bouts with a rest leaning on the shovel between them, each man at his own
 * tempo and phase. Leaving his work (walking off with the gang, joining the team, knocked down) he lets the shovel fall
 * where he worked; it lies there for good (after a quick load too: a man no longer at work leaves his shovel at his
 * spawn spot, the only place anyone works).
 *
 * The man and the shovel come from the Green Beret's dig rig (art/shovel-dig.js): the same cycle keys, skeleton
 * overlay (UnitModel `overlay` hook, after the mixer: spine bend and twist, pelvis drop on planted feet, both arms on
 * the shaft) and shovel model; this module only times the keys. Everything is a function of the sim clock (the frames
 * between two ticks show the tick's pose), so stepping the game deterministically gives the same frames. Cost: the
 * overlay's IK for each man at work in view (none off screen: his body is not drawn there).
 * @module art/shovel-work
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cycleKey, mixKey, makeShovel, applyDigPose } from './shovel-dig.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/** Deterministic 0..1 per man and key. */
const hash = (s, k) => { const v = Math.sin(s * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/** A string's seed (fnv-1a). */
function seedOf(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
  return (h % 100000) / 100000 * 1000;
}

/**
 * A gang man's shovel: the Green Beret's (art/shovel-dig.js makeShovel: the same five parts in the same places, the
 * same picture) with its wooden parts merged into one mesh and its steel ones into another, on materials every man's
 * shares. makeShovel gives each shovel materials of its own, for it fades on and off the Green Beret's pack; nobody here
 * slings his (workPose's alpha is always 1). Two draws a pass for a shovel, not five: drawn in every pass (colour,
 * shadow, depth, reflection), the seven men's shovels came to 66 draw calls more with the coal quay in view.
 */
let WORK_SHOVEL = null;
export function makeWorkShovel() {
  if (!WORK_SHOVEL) {
    const src = makeShovel(), parts = { wood: [], steel: [] }, mats = {};
    for (const o of src.children) {
      const k = o.material.metalness > 0 ? 'steel' : 'wood';
      parts[k].push(o.geometry);
      mats[k] ||= o.material;
    }
    WORK_SHOVEL = ['wood', 'steel'].map((k) => [mergeGeometries(parts[k]), mats[k]]);
  }
  const g = new THREE.Group(); g.name = 'prop_shovel';
  for (const [geo, mat] of WORK_SHOVEL) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m);
  }
  return g;
}

/** Leaning on the shovel between bouts: the blade down by his right foot, both hands on the top of the shaft. */
const REST = Object.freeze({ G: [-0.2, 1.04, 0.3], T: [-0.3, 0.0, 0.46], bend: 0.07, twist: -0.04, drop: 0.03, roll: 0 });
/** Blend between the rest and the first stroke of a bout (s). */
const BLEND = 0.5;

/**
 * The bout timing of the man of seed `seed`: a stroke every `period` s (1.8–2.5: a tired man, not the Green Beret's
 * quick dig), `strokes` of them a bout (3–5), `rest` s leaning between bouts (2–4.5), his phase in the loop `offset`.
 */
export function workTiming(seed) {
  const period = 1.8 + 0.7 * hash(seed, 1), strokes = 3 + Math.floor(3 * hash(seed, 2)), rest = 2 + 2.5 * hash(seed, 3);
  const loop = BLEND + strokes * period + BLEND + rest;
  return { period, strokes, rest, loop, offset: hash(seed, 4) * loop };
}

/**
 * The man's pose keys at sim time `t` (art/shovel-dig.js manPose's shape: G/T root-local, bend, twist, drop, roll; w,
 * base, alpha, slung for applyDigPose).
 */
export function workPose(t, timing) {
  const { period, strokes, loop, offset } = timing;
  const tt = (((t + offset) % loop) + loop) % loop, bout = strokes * period;
  let p;
  if (tt < BLEND) p = mixKey(REST, cycleKey(0), smooth(tt / BLEND));
  else if (tt < BLEND + bout) p = cycleKey((tt - BLEND) / period);
  else if (tt < 2 * BLEND + bout) p = mixKey(cycleKey(0), REST, smooth((tt - BLEND - bout) / BLEND));
  else p = mixKey(REST, REST, 0);
  return { w: 1, ...p, sink: 0, show: true, alpha: 1, slung: 0, base: 1 };
}

/** States a man of the enemy side works in: at his post, not alerted. */
const WORK_STATES = new Set(['IDLE']);
/**
 * Is `u` at work now? An enemy: alive, standing at his spawn spot, idle (not knocked down, carried, fleeing, alerted);
 * a guest of the team: still among the gang (held off-play until a commando reaches him: bcd-enemy `joinsAt`).
 */
export function working(u) {
  if ((u.spawn?.work ?? u.work) !== 'shovel' || !u.alive || u.removed || u.downed || u.carriedBy || u.state === 'carried') return false;
  if (u.kind === 'commando') return u.state === 'jailed' && !!u._joinsAt;
  if (u.ko || u.vehicle || !WORK_STATES.has(u.brain?.state) || u.isMoving || u.path) return false;
  return Math.hypot(u.x - u.spawn.x, u.z - u.spawn.z) < 0.6;
}

/** The shovel let fall where he worked: flat on the ground, a little in front of him and to his right. */
function layDown(u, V) {
  const w = u.world, scene = w?.scene;
  if (!scene || V.laid) return;
  const sh = V.shovel || makeWorkShovel();
  V.shovel = null;
  sh.removeFromParent();
  const s = V.seed, x0 = u.spawn?.x ?? u.x, z0 = u.spawn?.z ?? u.z, h = u.spawn?.heading ?? u.heading ?? 0;
  // (the sim heading: 0 = +x, π/2 = +z; the shovel's shaft is its −Y axis, laid along the ground)
  const fx = Math.cos(h), fz = Math.sin(h), rx = -fz, rz = fx;
  const x = x0 + fx * 0.5 + rx * 0.35, z = z0 + fz * 0.5 + rz * 0.35;
  const y = (w.groundY ? w.groundY(x, z) || 0 : 0) + (u.y || 0) + 0.03;
  sh.position.set(x, y, z);
  sh.rotation.set(0, 0, 0);
  // yawed (its +Z along the sim heading h, turned a little across his line of work), then tipped flat: the shaft (−Y)
  // along the ground from the grip, the blade's face (+Z) up
  sh.rotateY(Math.PI / 2 - h + (hash(s, 7) - 0.5) * 1.4);
  sh.rotateX(-Math.PI / 2);
  sh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  sh.updateMatrixWorld(true);
  scene.add(sh);
  V.laid = sh;
}

/**
 * Per rendered frame (Enemy / Commando renderUpdate, before the model update): the shovel in his hands and the
 * overlay hook while he works; the shovel laid down when he stops. Visual state in `u._workVis`.
 */
export function workFrame(u, dt) { // eslint-disable-line no-unused-vars
  const m = u.model;
  let V = u._workVis;
  if (!V) V = u._workVis = { seed: seedOf(String(u.spawn?.id ?? u.tag ?? u.role ?? 'w')), timing: null, shovel: null, pose: null, laid: null };
  V.timing ||= workTiming(V.seed);
  const on = working(u) && !!m?.real;
  if (on && !V.laid) {
    const body = m._body?.() || m.root;
    V.shovel ||= makeWorkShovel();
    if (V.shovel.parent !== body) body.add(V.shovel);
    V.pose = workPose(u.world?.time ?? 0, V.timing);
    if (!m.overlay) {
      // (off screen his body is not drawn: no pose to work out)
      m.overlay = (mm, _dt, guard) => (m._body?.()?.visible === false ? false : applyDigPose(mm, V.pose, V.shovel, guard));
      m._weaponFor?.(m._ctx());
    }
    return;
  }
  if (m?.overlay && V.pose) { m.overlay = null; m._weaponFor?.(m._ctx()); }
  V.pose = null;
  // (a man who never worked in this world — a guard, a quick load after the gang left — lays his at his spot all the same)
  if (!V.laid) layDown(u, V);
}

/** Drop the visuals of `u` (mission unloaded / unit removed): the laid shovel goes with the scene. */
export function workDispose(u) {
  const V = u._workVis;
  if (!V) return;
  V.shovel?.removeFromParent();
  u._workVis = null;
}

export const _test = { REST, BLEND, seedOf, hash };
