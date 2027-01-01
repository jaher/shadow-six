/**
 * The Marine's raft, drawn (abilities/raft-actions.js; user 2026-10-14: "animate better how [...] the marine very
 * quickly deflated and folds the raft. Also when the raft is inflated it should be very clear it gets inflated").
 * Visual only: a post pass after every model's own update (Game.render → raftActionsFrame, after the Spy's pass), its
 * bone writes through the model's BoneGuard like the other contact poses, everything a function of the sim record and
 * the interpolated sim time.
 *
 *  INFLATE (T, 4.0 s)  take the strapped carrier over the right shoulder, unfold the sheet at the waterline, pull
 *  the toggle at the CO2 hiss, brace on the rising sections and stand clear. The sim adopts the same model.
 *  PACK (H, 3.6 s)  step off the raft, bring the closest side around, unscrew the valve and press the air out.
 *  A removed raft (2.0 s) retains its model until the folded sheet goes back onto his spine.
 *
 * Measurements for tests / tools: raftMetrics(marine) (hull volume fraction drawn, pack attached, hand distances).
 * @module art/raft-actions
 */
import * as THREE from 'three';
import { RAFT, chamberLevel, bounceAt, hullVolume } from '../abilities/raft-actions.js';
import { skinnedMinY } from './characters/skin-min.js';
import { bearingPatch, fitBraces } from './raft-brace.js';
import { PACK, makePack } from './raft-carrier.js';
export { PACK, makePack };
import { inflator, workValve } from './raft-valve.js';
import { pressureLift, pressurePatch, treadPatch, soleClearance } from './raft-pressure.js';
import { beginRaftPose, restoreRaftPose } from './raft-support.js';
import { placePack, swing, gripPack } from './raft-lift.js';
import { spreadFingers } from './raft-grip.js';
import { RaftHull, hullState, tubeLoop, SHEET, HULL } from './raft-hull.js';
import { realBody, turn, setPelvisWorld, limbIK, frameOf, handQ, wp, wq, finish } from './knife-kill.js';
import { clipPose, capturePose, mixPose } from './pose-blend.js';
import { createLibraryVehicleModel } from './vehicle-model.js';
import { vehicleDef } from '../entities/vehicle.js';
import { headingToRotY } from '../core/math.js';
import { groundOf, waterOf } from './boat-rest.js';
import { HULL_PLANS } from './water/hulls.js';

const { Vector3, Quaternion, Matrix4, Object3D } = THREE;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / Math.max(1e-6, b - a));
const bump = (t, a, b) => { const x = clamp((t - a) / Math.max(1e-6, b - a), 0, 1); return Math.sin(Math.PI * x); };
const BASE_UMW = Object3D.prototype.updateMatrixWorld;
const upd = (o) => BASE_UMW.call(o, true);
const bonesOf = (m) => m?.real?.inner?.bones || null;

/** Visual marks (s from the action start) beyond the sim's phases. */
export const RV = Object.freeze({
  aIn: 0.15, aOut: 0.3,
  // deploy: the pack off his back to the ground, swapped for the hull's own pleat stack once the straps are off
  packDown: [0.05, 0.42], swapIn: 0.6, press: [0.605, 0.835], unfoldL: [1.0, 1.17], unfoldR: [1.12, 1.29],
  slide: [0.6, 1.1], paddlesIn: 1.1, rowlocks: [3.62, 3.92], valveTwist: [3.62, 3.74], pat: [3.66, 3.8], riseD: [3.7, 4.0],
  // pack
  foldL: [2.05, 2.27], foldR: [2.3, 2.52], gather: [2.5, 3.05], pressP: [3, 3.134], swapOut: 3.134, packUp: [3.134, 3.578], riseP: [3.3, 3.6],
  kneelFrac: 0.45,     // the 'plant' clip's frame used as the kneel
});

// ------------------------------------------------------------------ the pack prop

// Find the space beside the slung harpoon once per rig, in its idle pose.
const BACKS = new WeakMap();
function backFrame(m) {
  const actor = m.real.inner;
  // Zooming through portrait distance swaps the skin's triangle list.
  // Both the bearing points and the sewn straps must follow that choice.
  let frames = BACKS.get(actor);
  if (!frames) BACKS.set(actor, frames = new WeakMap());
  const B = bonesOf(m),
    root = m.root;
  let mesh = actor.parts?.LOD0;
  if (!mesh) actor.object?.traverse((o) => {
    if (!mesh && o.isSkinnedMesh && /^LOD0$/.test(o.name)) mesh = o;
  });
  const key = mesh?.geometry || actor;
  if (frames.has(key)) return frames.get(key);
  const keep = capturePose(m),
    idle = clipPose(m, 'idle', 0);
  if (idle) {
    for (const [k, q] of idle.q) if (B[k]) B[k].quaternion.copy(q);
    if (idle.pelvis) B.pelvis.position.copy(idle.pelvis);
  }
  upd(root);
  const s1 = root.worldToLocal(wp(B.spine_01)),
    s2 = root.worldToLocal(wp(B.spine_02));
  const y0 = s1.y + 0.02,
    y1 = s2.y + 0.06;
  let back = -0.12;
  if (mesh) {
    const pos = mesh.geometry.attributes.position,
      v = new Vector3();
    const local = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    back = 1;
    for (let i = 0; i < pos.count; i += 1) {
      mesh.getVertexPosition(i, v).applyMatrix4(local);
      if (Math.abs(v.x - s1.x) < 0.12 && v.y > y0 && v.y < y1 && v.z < back) back = v.z;
    }
    if (back > 0.5) back = -0.12;
  }
  // Carry the folded boat beside the harpoon, its long axis almost
  // parallel to the barrel. Leave the shoulder and crawl draw path
  // unchanged, including on missions where he has no inflatable.
  const c = new Vector3(s1.x + 0.082, (y0 + y1) / 2 + 0.06, back - PACK.h / 2 - 0.035);
  const basis = new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, -1), new Vector3(-1, 0, 0));
  const Wpack = root.matrixWorld
    .clone()
    .multiply(new Matrix4().makeTranslation(c.x, c.y, c.z).multiply(basis))
    .multiply(new Matrix4().makeTranslation(0, -PACK.h / 2, 0));
  const marks = supports(mesh, Wpack);
  const patch = bearingPatch(mesh, Wpack, actor.info?.id === 'marine_diver');
  const high = B.spine_03.matrixWorld.clone().invert().multiply(Wpack);
  for (const [k, q] of keep.q) if (B[k]) B[k].quaternion.copy(q);
  if (keep.pelvis) B.pelvis.position.copy(keep.pelvis);
  upd(root);
  const out = { high, mesh, marks, patch, x: new Float32Array(marks.length), y: new Float32Array(marks.length) };
  frames.set(key, out);
  return out;
}

// The upper strap follows the shoulder blade, away from the
// harpoon. Record bearing points along the suit, seat and air
// bottles. Only the most exposed vertex in each patch is needed
// once the Marine starts to move.
function supports(mesh, Wpack) {
  if (!mesh) return [];
  const local = new Matrix4().copy(Wpack).invert().multiply(mesh.matrixWorld);
  const patch = new Map(),
    v = new Vector3();
  const g = mesh.geometry.attributes;
  const bones = mesh.skeleton.bones;
  for (let i = 0; i < g.position.count; ++i) {
    const bone = bones[g.skinIndex.getX(i)];
    if (!/^(spine|thigh|clavicle|pelvis|neck|upperarm_l|lowerarm_l)/.test(bone.name)) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(local);
    if (Math.abs(v.x) > 0.36 || Math.abs(v.z) > 0.38 || v.y < -0.352) continue;
    const cell = Math.floor(v.x * 30) * 32 + Math.floor(v.z * 30);
    if ((patch.get(cell)?.y ?? -1) < v.y) patch.set(cell, { i, y: v.y });
  }
  return Array.from(patch.values(), (p) => p.i);
}

const toPack = new Matrix4(),
  home = new Matrix4(),
  tilt = new Matrix4();
const contact = new Vector3();
function restPack(B, frame, leave = 0) {
  const high = B.spine_03.matrixWorld;
  toPack.multiplyMatrices(high, frame.high);
  const { mesh, marks, x, y } = frame;
  if (marks.length && leave < 1) {
    // Estimate the pitch from the two ends of the load, then move
    // its underside out along the normal to the highest support.
    // Fade the influence outside the pack, especially at the hip
    // pouch on +Z. A hard cutoff there would jerk it clear each stride.
    home.copy(toPack).invert().multiply(mesh.matrixWorld);
    let top = -0.25,
      base = -0.25;
    for (let i = 0; i < marks.length; i++) {
      mesh.getVertexPosition(marks[i], contact).applyMatrix4(home);
      const u = contact.x;
      const v =
        contact.y - Math.max(0, (Math.abs(u) - 0.244) * 1.6, (contact.z - 0.117) * 4.4, (-contact.z - 0.114) * 1.5);
      x[i] = u;
      y[i] = v;
      base = Math.max(base, v - Math.max(0, u + 0.081) * 0.38);
      top = Math.max(top, v - Math.max(0, 0.081 - u) * 0.38);
    }
    const slope = (1 - leave) * clamp((top - base) * 2.93, -0.37, 0.365);
    let rest = -0.18;
    for (let i = 0; i < marks.length; i++) rest = Math.max(rest, y[i] - slope * x[i]);
    // Allow 11mm for the ridges, webbing and the moving sleeve.
    tilt.makeRotationZ(Math.atan(slope)).setPosition(0, (1 - leave) * (rest + 0.011), 0);
    toPack.multiply(tilt);
  }
  return toPack.premultiply(home.copy(B.spine_01.matrixWorld).invert());
}

/** The diver's pack (one per Marine, kept on the unit). */
function packOf(c) {
  if (!c._raftPack) {
    const obj = makePack();
    obj.visible = false;
    c._raftPack = { obj, bone: null, mode: 'hidden' };
  }
  return c._raftPack;
}
/** Put the pack on his back (attached to spine_01, re-attached when his body changes, e.g. the wetsuit). */
function packOnBack(c, m) {
  const P = packOf(c), B = bonesOf(m);
  if (!B?.spine_01) return P;
  if (P.bone !== B.spine_01 || P.mode !== 'back') {
    B.spine_01.add(P.obj);
    P.bone = B.spine_01; P.mode = 'back';
  }
  const frame = backFrame(m);
  restPack(B, frame).decompose(P.obj.position, P.obj.quaternion, P.obj.scale);
  P.obj.updateMatrixWorld(true);
  P.held = P.slung = 1;
  P.obj.visible = true;
  return P;
}
/** Take the pack in hand: a scene object posed in world space by the action. */
function packFree(c, scene) {
  const P = packOf(c);
  if (P.mode !== 'free') { scene.attach(P.obj); P.mode = 'free'; P.bone = null; }
  P.obj.visible = true;
  return P;
}
function packHide(c) {
  const P = c._raftPack;
  if (P) P.obj.visible = false;
}
const _m4b = new Matrix4(), _q1 = new Quaternion();
const _v0 = new Vector3(), _v2 = new Vector3(), _v3 = new Vector3();

// ------------------------------------------------------------------ the pass

/** Is the pass needed this frame: a raft action under way, or a Marine in the mission (his pack)? */
export function raftPassWanted(world) {
  if (world?.raftActs?.length) return true;
  const list = world?.commandos;
  if (!list) return false;
  if (world._raftDiverN !== list.length) { world._raftDiverN = list.length; world._raftDiver = list.some((c) => c.role === 'diver'); }
  return world._raftDiver;
}

/**
 * Pose every raft action under way and keep each Marine's pack where it belongs (Game.render, after the Spy's pass).
 * @param {object} world @param {number} [alpha] sim interpolation of this frame @param {number} [simDt]
 */
export function raftActionsFrame(world, alpha = 1, simDt = 1 / 60) {
  const now = world.time - (1 - clamp(alpha, 0, 1)) * simDt;
  const list = world.raftActs;
  const busy = _busy; busy.clear();
  if (list?.length) {
    for (let i = list.length - 1; i >= 0; i--) {
      const rec = list[i];
      // Within the first interpolated tick the actor can still be standing
      // on the raft. Keep the normal two-foot support until the step starts.
      if (!rec.superseded && now < rec.t0) continue;
      let keep = false;
      try { keep = rec.superseded ? false : rec.kind === 'inflate' ? inflateFrame(world, rec, now) : packFrame(world, rec, now); } catch (e) { console.warn('[raft-actions]', e?.stack || e); }
      if (keep) busy.add(rec.a);
      else { try { endRecord(world, rec); } catch { /* best effort */ } list.splice(i, 1); }
    }
  }
  // the pack on the back of every Marine who carries the raft
  for (const c of world.commandos || []) {
    if (c.role !== 'diver' || busy.has(c)) continue;
    const m = c.model;
    const want = c.alive !== false && !c.removed && c.has?.('inflatableBoat') && realBody(m);
    if (want) packOnBack(c, m); else packHide(c);
    if (c.alive && !c.removed && !c.vehicle && !c.underwater && realBody(m) && world.vehicles) {
      for (const v of world.vehicles) {
        if(v.vehicleType!=='raft'||v.destroyed||v.removed||v.occupants?.length||
           !v.model?.root?.visible||Math.hypot(c.x-v.x,c.z-v.z)>1.94)continue;
        const body=bodyOf(v.model);
        if(body && overRail(m,body)>0) {
          const B=bonesOf(m);
          brace(m,B,frameOf(m.root),body,1);
          finish(m);
          break;
        }
      }
    }
  }
  // Only the final pose has the belt in the right place. In particular
  // the recovery solver straightens the spine after the pack changes
  // parent and the step over a gunwale can lift one shoulder.
  for (const c of world.commandos || []) {
    const P = c._raftPack;
    if (!P?.obj.visible || !realBody(c.model)) continue;
    // A culled carrier follows the spine in local space. Refit
    // its padding on its first visible frame, including in a cut.
    if (P.mode === 'back' && (c.model.root.visible === false || c.model._body?.()?.visible === false)) continue;
    P.obj.updateWorldMatrix(true, false);
    fitBraces(P, backFrame(c.model).patch);
  }
}
const _busy = new Set();

// An in-place replay drops the transient action records. Detach their
// materials and any loose floor before the records go out of reach.
export function releaseRaftActions(world) {
  // Only the fitted carrier belongs to this actor. The rubber and
  // fittings share their buffers and material with the next mission.
  for (const c of world?.commandos || []) {
    const pack = c._raftPack;
    if (!pack) continue;
    pack.obj.removeFromParent();
    pack.braces?.mesh.geometry.dispose();
    c._raftPack = undefined;
  }
  const list = world?.raftActs;
  if (!list) return;
  for (const rec of list) endRecord(world,rec);
  list.length = 0;
}

function endRecord(world, rec) {
  const v = rec.vis;
  if (!v) return;
  v.inflator?.dispose();
  if (rec.kind === 'inflate') {
    if (!v.handed && v.model) { v.hull?.dispose(); v.model.root.removeFromParent(); v.model.dispose?.(); }
  } else if (v.hull) {
    const raft = rec.raft;
    if (raft && !raft.removed) { v.hull.dispose(); restoreBody(v); } // cut short before it was in his kit: the raft as it was
    else { v.hull.dispose(); raft?.model?.root?.removeFromParent(); raft?.model?.dispose?.(); }
  }
  v.hull = null;
}

/** Overlay weight of the Marine's pose: in from the start, out after `end` (or quickly once he walks off). */
function overlayW(rec, t, end) {
  const vis = rec.vis, a = rec.a;
  if (vis.walkAt == null && (rec.cancelled != null || (t > end && (a.path || a._moving)))) vis.walkAt = Math.max(t, rec.cancelled != null ? rec.cancelled - rec.t0 : 0);
  return ramp(t, 0, RV.aIn) * (1 - ramp(t, end, end + RV.aOut)) * (vis.walkAt != null ? 1 - ramp(t, vis.walkAt, vis.walkAt + 0.2) : 1);
}

/** Surface height (world y) at x, z: the drawn ground, or the water over it (art/boat-rest.js, as the boats rest). */
function surfaceAt(world, x, z) {
  const g = groundOf(world)(x, z), l = waterOf(world)(x, z);
  const v = Math.max(Number.isFinite(g) ? g : -Infinity, l ?? -Infinity);
  return Number.isFinite(v) ? v : (typeof world.groundY === 'function' ? world.groundY(x, z) || 0 : 0);
}

// ------------------------------------------------------------------ the water kept out

/**
 * The water cut out of the rafts drawn here outside the sim (art/water/hulls.js; user 2026-10-15: "When the inflatable
 * raft is inflated there should not be water or the ground inside it"): the hull inflating before it is handed to the
 * raft the sim spawns, and the flat sheet left after the raft went into his kit (2.0 s) until it is gathered into the
 * pack. Without it the sea's swell washed over the spread sheet and over the floor of the hull filling on it (the sim's
 * raft has its own: art/water.js). The plan is the raft's own (inside the tube's centreline) while the sides lie out,
 * the middle band once they are folded in, over the part of the strip not yet gathered into the stack.
 * @param {object} world
 * @param {(o: THREE.Object3D, plan: object, dz: number) => void} add called with each hull's model space (the visual),
 *   its plan and the plan's centre along +z
 */
export function raftDryHulls(world, add) {
  const list = world?.raftActs;
  if (!list?.length) return;
  const P0 = HULL_PLANS.raft;
  for (const rec of list) {
    const vis = rec.vis, S = vis?.S;
    if (!S || !vis.hull || rec.superseded) continue;
    const model = rec.kind === 'inflate' ? (vis.handed ? null : vis.model) : (rec.raft?.removed || rec.gone != null ? rec.raft?.model : null);
    if (!model?.isReady || !model.root.visible || !model.root.parent || !model.visual?.object3d) continue;
    const P = (vis.dry ||= { ...P0 });
    P.b = Math.max(S.foldL, S.foldR) > 0.02 ? SHEET.hinge - 0.03 : P0.b;
    let dz = 0;
    if (S.gather > 0) {
      // (art/raft-hull.js foldGather: the stack at the near end, the rest of the strip lying flat beyond it)
      const Lt = 2 * SHEET.near, G = S.gather * Lt, a0 = Math.min(G, SHEET.pleat) + 0.1, a1 = Math.min(G, SHEET.pleat) + Lt - G - 0.25;
      if (a1 - a0 < 0.3) continue;
      dz = S.near * SHEET.near - S.near * (a0 + a1) / 2;
      P.aF = P.aA = (a1 - a0) / 2;
    } else { P.aF = P0.aF; P.aA = P0.aA; }
    add(model.visual.object3d, P, dz);
  }
}

// ------------------------------------------------------------------ inflate

function inflateFrame(world, rec, now) {
  const a = rec.a, m = a?.model, T = rec.T;
  const t = now - rec.t0;
  if (t < 0) return true;
  const vis = (rec.vis ||= { now: null });
  const dt = vis.now != null ? Math.max(0, now - vis.now) : 0;
  vis.now = now;
  const cancelled = rec.cancelled != null ? rec.cancelled - rec.t0 : null;
  const end = cancelled ?? T.dur;
  const done = rec.raft || rec.ended != null;
  if (t > end + RV.aOut + 0.3 || a.alive === false || a.removed || (vis.walkAt != null && t > vis.walkAt + 0.45)) return false;
  // the hull: the raft's own library model, built now (handed to the raft the sim spawns at the end)
  if (!vis.model && !vis.noModel && cancelled == null) setupInflateModel(world, rec);
  if (cancelled != null && vis.model && !vis.handed) {
    // cut short: the hull gathered up again (shrinking in to his knees over 0.3 s), the pack back on his back
    const k = ramp(t, cancelled, cancelled + 0.3), root = vis.model.root;
    if (k < 1 && vis.hull) { root.scale.setScalar(Math.max(0.02, 1 - k)); root.updateMatrixWorld(true); }
    else { vis.hull?.dispose(); vis.hull = null; root.removeFromParent(); vis.model.dispose?.(); vis.model = null; }
  }
  const S = vis.S ||= hullState();
  deployState(S, cancelled != null ? Math.min(t, cancelled) : t);
  if (vis.model && !vis.handed) poseInflateHull(world, rec, cancelled != null ? Math.min(t, cancelled) : t, dt, S);
  // the Marine
  if (!realBody(m)) return t < end + RV.aOut;
  const P = packOf(a);
  const B = bonesOf(m);
  const packCtl = t < RV.swapIn && cancelled == null && (a.has?.('inflatableBoat') || !done);
  if (packCtl) packFree(a, world.scene || m.root.parent); else if (cancelled != null && a.has?.('inflatableBoat')) packOnBack(a, m); else packHide(a);
  workFrame(world, rec, m, B, t, end, S, P, packCtl);
  finish(m);
  return true;
}

function setupInflateModel(world, rec) {
  const vis = rec.vis;
  let model = null;
  try { model = createLibraryVehicleModel('raft', vehicleDef('raft'), {}); } catch { model = null; }
  if (!model || !world.scene) { vis.noModel = true; return; }
  vis.model = model;
  const L = rec.L, root = model.root;
  const gy = typeof world.groundY === 'function' ? world.groundY(L.x, L.z) || 0 : 0;
  root.position.set(L.x, gy, L.z);
  root.rotation.y = headingToRotY(L.heading);
  root.visible = false;
  world.scene.add(root);
  vis.fakeV = { world, x: L.x, z: L.z, heading: L.heading, y: 0, speed: 0, reversing: false, driver: null, crew: [], occupants: [], spawn: {}, def: vehicleDef('raft') };
  // handed to the raft spawned at the end: the library raft again (its own geometry, paddles in the rowlocks)
  rec.handoff = () => {
    if (!vis.model || vis.handed) return null;
    vis.hull?.dispose(); vis.hull = null;
    const body = model.root.children.find((c) => c.name === 'body');
    if (body) restoreRaftPose(body);
    model.root.visible = true;
    vis.handed = true;
    return model;
  };
}

/** The deploy's hull state at t (abilities/raft-actions.js RAFT.deploy). */
function deployState(S, t) {
  for (let k = 0; k < 4; k++) S.fill[k] = chamberLevel(k, t);
  S.bounce = bounceAt(t);
  S.front = 1;
  S.near = -1;
  S.gather = 1 - ramp(t, RAFT.deploy.spread[0], RAFT.deploy.spread[1]);
  S.press = 1 - ramp(t, RV.press[0], RV.press[1]);
  S.foldL = 1 - ramp(t, RV.unfoldL[0], RV.unfoldL[1]);
  S.foldR = 1 - ramp(t, RV.unfoldR[0], RV.unfoldR[1]);
  S.paddle = ramp(t, RV.rowlocks[0], RV.rowlocks[1]);
  S.paddleShow = t >= RV.paddlesIn ? 1 : 0;
}

/** The body group of a library vehicle model (root → body → visual). */
const bodyOf = (model) => model.root.children.find((c) => c.name === 'body') || null;

function poseInflateHull(world, rec, t, dt, S) {
  const vis = rec.vis, model = vis.model;
  if (!model.isReady) return;
  const root = model.root, body = bodyOf(model);
  if (!vis.hull) {
    vis.hull = new RaftHull(model.visual);
    // where the stack starts: at his knees (raft-local z), and how high the ground is there (the bank)
    const L = rec.L, f = rec.from, d = Math.hypot(L.x - f.x, L.z - f.z);
    vis.zKnee = -d + 0.49;
    vis.work = 1.728 - d;
    vis.dz0 = vis.zKnee + SHEET.near - 0.02;   // the stack's near edge at his knees
    const kx = f.x + Math.cos(f.h) * .49, kz = f.z + Math.sin(f.h) * .49;
    vis.yKnee = surfaceAt(world, kx, kz);
    // one boat-pose step with the library geometry first: the rest pose samples its underside once (art/boat-rest.js)
    model.update(1 / 60, vis.fakeV);
  }
  if (body) restoreRaftPose(body);
  if (dt > 0) model.update(dt, vis.fakeV);   // the raft's own boat pose (afloat: the bob) — as it will be once handed over
  root.visible = t >= RV.swapIn;
  vis.hull.apply(S);
  // the stack slides out from his knees to where it floats as the pleats open out; on the bank it lies on the ground
  if (body) {
    beginRaftPose(body);
    const k = ramp(t, RV.slide[0], RV.slide[1]);
    // Keep the near tube ahead of his knees. Bring it alongside for
    // boarding only as he stands up and takes his hands off it.
    body.position.z = vis.dz0 * (1 - k) + vis.work * k * (1-ramp(t,3.76,RAFT.deploy.close[1]));
    const land = 1 - ramp(t, RV.slide[0] + 0.1, RV.slide[1] - 0.1);
    // While the roll is open, prop the working end on the actual bank.
    // Pivot about the bow rather than raising the far end out of the water.
    const rest = (vis.yKnee-root.position.y - body.position.y - 1.15*Math.sin(body.rotation.x));
    if(rest>0 && S.fill[0]<1) {
      const raise = rest*(1-S.fill[0]);
      body.position.y+=raise*.5;
      body.rotation.x+=raise/2.3;
    }
    if (land > 0) {
      const want = vis.yKnee - root.position.y;
      // The carried roll lands on this same patch. The floating bow can be
      // higher in a swell, but cannot lift the folded roll through his fingers.
      body.position.y += (want - body.position.y) * land;
      body.rotation.x *= 1 - land; body.rotation.z *= 1 - land;
    }
  }
  root.updateMatrixWorld(true);
}

// ------------------------------------------------------------------ pack

function packFrame(world, rec, now) {
  const a = rec.a, m = a?.model, T = rec.T;
  const t = now - rec.t0;
  if (t < 0) return true;
  const vis = (rec.vis ||= { now: null });
  vis.now = now;
  const cancelled = rec.cancelled != null ? rec.cancelled - rec.t0 : null;
  const end = cancelled ?? T.dur;
  if (t > end + RV.aOut + 0.3 || a.alive === false || a.removed || (vis.walkAt != null && t > vis.walkAt + 0.45)) return false;
  const raft = rec.raft, gone = raft?.removed || rec.gone != null;
  // cut short (a new order): before the raft was in his kit it fills out again where it lies (it never left the sim);
  // after, the fold runs on fast to the pack, which goes onto his back
  const cutBefore = cancelled != null && !gone, cutAfter = cancelled != null && gone;
  const tv = cutAfter && t > cancelled ? Math.min(RV.swapOut + 0.01, cancelled + (t - cancelled) * Math.max(1, (RV.swapOut - cancelled) / 0.3)) : t;
  const S = vis.S ||= hullState();
  packState(S, cutBefore ? Math.min(t, cancelled) : tv, rec);
  if (cutBefore) {
    const k = ramp(t, cancelled, cancelled + 0.3);
    for (let i = 0; i < 4; i++) S.fill[i] += (1 - S.fill[i]) * k;
    vis.undrag = k;
    if (vis.hull && raft?.model?.isReady && k < 1) poseDeflateHull(world, rec, cancelled, S);
    else if (vis.hull) { vis.hull.dispose(); vis.hull = null; restoreBody(vis); }
  } else if (raft?.model?.library && raft.model.isReady && tv < RV.swapOut + 0.02) poseDeflateHull(world, rec, tv, S);
  else if (vis.hull && tv >= RV.swapOut) { raft.model.root.visible = false; }
  if (!realBody(m)) return t < end + RV.aOut;
  const B = bonesOf(m);
  // the pack: made at swapOut (in place of the stack), lifted onto his back; cut short after 2.0 s: onto it once made
  let packCtl = false;
  if (gone && tv >= RV.swapOut) {
    if (cancelled == null && t < RV.packUp[1]) { packFree(a, world.scene || m.root.parent); packCtl = true; }
    else if (a.has?.('inflatableBoat')) packOnBack(a, m);
    if (vis.hull && raft?.model?.root) raft.model.root.visible = false;
  } else packHide(a);
  workFrame(world, rec, m, B, t, end, S, packOf(a), packCtl);
  finish(m);
  return true;
}

/** The pack's hull state at t (abilities/raft-actions.js RAFT.pack). */
function packState(S, t, rec) {
  for (let k = 0; k < 4; k++) S.fill[k] = chamberLevel(k, t, true);
  S.bounce = 0;
  S.front = -1;
  S.near = rec.vis?.near ?? -1;
  S.foldL = ramp(t, RV.foldL[0], RV.foldL[1]);
  S.foldR = ramp(t, RV.foldR[0], RV.foldR[1]);
  S.gather = ramp(t, RV.gather[0], RV.gather[1]);
  S.press = ramp(t, RV.pressP[0], RV.pressP[1]);
  const lo = Math.min(S.fill[0], S.fill[1], S.fill[2]);
  S.paddle = ramp(lo, 0.25, 0.85);
  S.paddleShow = t < RV.gather[0] + 0.04 ? 1 : 0;
}

function restoreBody(vis) {
  if (vis.body) restoreRaftPose(vis.body);
}

// An empty raft is walkable in the simulation. The deck and the top
// of the near tube support the boots while he pushes off it to kneel.
function overRail(m, body) {
  if (!body || !m?.root) return 0;
  const point = body.worldToLocal(_v0.copy(m.root.position));
  const z = Math.max(0, point.z - 0.5);
  const top = 0.36 + 0.14 * clamp(z / 0.53, 0, 1) ** 2;
  const w = (1 - ramp(Math.abs(point.x), 0.834, 1.05)) * (1 - ramp(Math.abs(point.z), 1.574, 1.833));
  point.y = top;
  return w * Math.max(0, body.localToWorld(point).y - m.root.position.y);
}

// Recover from any heading. Pick the part of the tube in front of
// his shoulders, even when he disembarked inside the hull's footprint.
// Measure along the facing line in the raft's bind space. Choose the
// working valve and the other handhold on the same side of the boat.
function across(f, root) {
  const src = root.worldToLocal(new Vector3(f.x, root.position.y, f.z));
  const df = root
    .worldToLocal(new Vector3(f.x + Math.cos(f.h), root.position.y, f.z + Math.sin(f.h)))
    .sub(src)
    .normalize();
  const yaw = Math.atan2(df.x, df.z);
  const cardinal = Math.round(yaw / (Math.PI * 0.5)) * (Math.PI * 0.5);
  const turn = yaw - cardinal;
  const along = new Vector3(Math.sin(cardinal), 0, Math.cos(cardinal));
  const side = new Vector3(along.z, 0, -along.x),
    P = tubeLoop();
  function station(target) {
    let best = -Infinity,
      q = null,
      d = 0;
    for (let i = 0; i < P.n; i++) {
      const p = new Vector3().fromArray(P.P, i * 3);
      const l = side.dot(p);
      // Outermost tube on his side, at the required lateral offset.
      const val = -along.dot(p) - 3 * Math.abs(l - target);
      if (val > best) {
        best = val;
        q = p;
        d = l;
      }
    }
    return { p: q, d };
  }
  const a = station(0.14),
    b = station(-0.18);
  const middle = a.p.clone().lerp(b.p, 0.5);
  const bow = along.z < -0.5;
  const rest = src
    .clone()
    .addScaledVector(df, 0.61)
    .sub(middle.applyAxisAngle(new Vector3(0, 1, 0), turn));
  const seat = (p) => RaftHull.handle(p.x, p.y + HULL.R, p.z);
  return { x: rest.x, z: rest.z, turn, bow, side: along.x, valve: seat(a.p), stern: seat(b.p) };
}

function poseDeflateHull(world, rec, t, S) {
  const vis = rec.vis, raft = rec.raft, model = raft.model, root = model.root, body = bodyOf(model);
  if (!vis.hull) {
    vis.hull = new RaftHull(model.visual);
    vis.body = body;
    vis.stepOff=overRail(rec.a.model,body);
    vis.b0 = { x: body?.position.x ?? 0, z: body?.position.z ?? 0, yaw: body?.rotation.y ?? 0 };
    // which end is near him: the drag swings the sheet round so it lies straight out in front of his knees
    root.updateMatrixWorld(true);
    const f = rec.from, lp = root.worldToLocal(new Vector3(f.x, root.position.y, f.z));
    vis.near = lp.z < 0 ? -1 : 1;
    vis.reach = across(f,root);
    S.near = vis.near;
    const kx = f.x + Math.cos(f.h) * .49, kz = f.z + Math.sin(f.h) * .49;
    vis.knee = new Vector3(kx, surfaceAt(world, kx, kz), kz);
    vis.far = new Vector3(kx + Math.cos(f.h) * 2.6, 0, kz + Math.sin(f.h) * 2.6);
    vis.far.y = surfaceAt(world, vis.far.x, vis.far.z);
  }
  if (raft.removed && !root.parent && world.scene) { world.scene.add(root); }
  S.rail=vis.reach.side;
  S.feather = ramp(t,0,.15)*(1-ramp(t,.37,.636))*ramp(-vis.reach.turn*S.rail,.094,.296);
  S.drawIn=ramp(t,0,.279)*(1-ramp(t,1.025,1.32));
  vis.hull.apply(S);
  if (!body) return;
  beginRaftPose(body);
  // settle flat on the surface as it empties; dragged to his knees (2.0 s: the raft gone, the sheet still drawn)
  const lo = Math.min(S.fill[0], S.fill[1], S.fill[2]);
  body.rotation.x *= lo; body.rotation.z *= lo;
  const k = ramp(t, RAFT.pack.drag[0], RAFT.pack.drag[1]) * (1 - (vis.undrag ?? 0));
  const draw = ramp(t,0,RAFT.pack.valve[1]-.21) * (1-(vis.undrag ?? 0));
  body.position.x = vis.b0.x + vis.reach.x * draw;
  body.position.z = vis.b0.z + vis.reach.z * draw;
  body.rotation.y = vis.b0.yaw + vis.reach.turn * draw;
  if(vis.reach.bow)body.rotation.x+=.104*draw*lo;
  if (k > 0 || raft.removed) {
    // target (root-local): the near end at his knees, the strip straight out ahead of him — the hull's +z along
    // -near × his facing — tilted from the knees down to the surface 2.6 m out
    const f = rec.from, near = vis.near;
    if (!vis.drag) {
      root.updateMatrixWorld(true);
      const kl = root.worldToLocal(vis.knee.clone());
      const fl = root.worldToLocal(vis.knee.clone().add(new Vector3(Math.cos(f.h), 0, Math.sin(f.h)))).sub(kl);
      const ry = Math.atan2(-near * fl.x, -near * fl.z);
      const nz = near * SHEET.near;
      let dy = ry - vis.b0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const pitch = Math.atan2(vis.far.y - vis.knee.y, 2.6);
      vis.drag = { ry: vis.b0.yaw + dy, px: kl.x - Math.sin(ry) * nz, pz: kl.z - Math.cos(ry) * nz, rx: near * pitch,
        py: (vis.knee.y + vis.far.y) / 2 - root.position.y };
    }
    const D = vis.drag;
    body.position.x += (D.px - body.position.x) * k;
    body.position.z += (D.pz - body.position.z) * k;
    body.rotation.y += (D.ry - body.rotation.y) * k;
    body.rotation.x += (D.rx - body.rotation.x) * k;
    body.position.y += (D.py + 0.004 - body.position.y) * k;
  }
  root.updateMatrixWorld(true);
}

// ------------------------------------------------------------------ the Marine

/** The pose he was shown in before the action (the action clip's first frame jumps), captured once. */
function pose0Of(m, vis) {
  if (vis.pose0 === undefined) { vis.pose0 = m._preKnife || capturePose(m); m._preKnife = null; }
  return vis.pose0;
}

const soles = new WeakMap();
function sole(mesh) {
  let pair = soles.get(mesh.geometry);
  if (!pair) {
    const bones = mesh.skeleton.bones,
      attr = mesh.geometry.attributes.skinIndex;
    pair = { l: [], r: [] };
    const foot = bones.map((b) => /^(?:ball|foot|toe)_([lr])/.exec(b?.name)?.[1]);
    for (let i = 0; i < attr.count; i++) {
      const side = foot[attr.getX(i)];
      if (side) pair[side].push(i);
    }
    soles.set(mesh.geometry, pair);
  }
  return pair;
}

// Step backwards off the thwart. Each foot can be on a separate
// part of the hull. Test both soles, then load the lower foot and
// bend the other knee over the crown.
function brace(m, B, F, body, w) {
  const mesh = m.real.inner.parts?.LOD0;
  if (!mesh?.isSkinnedMesh || w <= 0) return;
  const list = sole(mesh);
  treadPatch(body, F, m.root.position);
  const dl = soleClearance(mesh, list.l),
    dr = soleClearance(mesh, list.r);
  const y = m.root.position.y;
  const at = (s) => wp(B['foot_' + s]);
  const goal = (s, h) => Math.max(h + 0.015, y + 0.003 - skinnedMinY(mesh, { list: list[s], compact: true }));
  const l = goal('l', dl),
    r = goal('r', dr);
  const gl = at('l'),
    gr = at('r');
  gl.y += l * w;
  gr.y += r * w;
  const shift = Math.max(Math.min(l, r), Math.max(l, r) - 0.39);
  setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, shift * w));
  for (const s of ['l', 'r']) {
    const foot = B['foot_' + s],
      calf = B['calf_' + s],
      leg = B['thigh_' + s];
    const pole = wp(calf)
      .addScaledVector(F.f, 0.3)
      .addScaledVector(F.l, s === 'l' ? 0.083 : -0.083);
    limbIK(m, leg, calf, foot, s === 'l' ? gl : gr, pole, 1, wq(foot));
  }
}

// Blending the two local ankle rotations swings the right toes in
// an arc below the floor. Roll over the actual lowest part of the boot.
function plant(m, B, F, wk, back, rise) {
  const mesh = m.real.inner.parts?.LOD0;
  if (!mesh?.isSkinnedMesh) return;
  const footprints = sole(mesh);
  const y = m.root.position.y + rise;
  for (const side of ['l', 'r']) {
    const foot = B['foot_' + side],
      calf = B['calf_' + side];
    if (!footprints[side].length) continue;
    const mark = wp(foot);
    const min = skinnedMinY(mesh, { list: footprints[side], compact: true });
    const left = side === 'l';
    mark.addScaledVector(F.f, -(left ? 0.085 : 0.047) * wk - (left ? back * wk : 0));
    mark.y += y + 0.002 - min;
    const pole = wp(calf);
    if (left) pole.addScaledVector(F.l, 0.12 * wk).addScaledVector(F.f, -0.39 * wk);
    limbIK(m, B['thigh_' + side], calf, foot, mark, pole, 1, wq(foot));
  }
}

// Brace on one knee while the tube rises or collapses. The arms stay
// attached to it, including during the changes between grasp and push.
function poseMarine(m, B, F, wk, targets) {
  const root = m.root;
  const idle = clipPose(m, 'idle', 0);
  if (idle) mixPose(m, idle, 1, m._guard);
  const kneel = clipPose(m, 'plant', RV.kneelFrac, true);
  if (kneel && wk > 1e-3) mixPose(m, kneel, wk, m._guard);
  upd(root);

  // The plant clip is for a charge on dry land. The stern can be
  // anywhere from a sheet on the floor to a taut tube at chest level.
  // Transfer the weight through the hips, not by folding the neck.
  const h = targets.height;
  const high = ramp(h, 0.045, 0.44);
  if (wk > 0) {
    setPelvisWorld(
      m,
      B,
      wp(B.pelvis)
        .addScaledVector(F.u, 0.053 * wk)
        .addScaledVector(F.f, (0.08 - 0.04 * high) * wk)
    );
    const lean = (0.63 - 0.56 * high) * wk;
    turn(m, B.spine_01, F.l, lean * 0.64);
    turn(m, B.spine_02, F.l, lean * 0.3);
    turn(m, B.spine_03, F.l, lean * 0.06 - 0.16 * wk);
    turn(m, B.neck_01, F.l, (-0.35 + 0.285 * high) * wk);
    turn(m, B.Head, F.l, -0.1 * wk);
  }
  if (targets.over) setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, targets.over));
  const step = targets.back;
  if (step > 0) setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.f, -step));
  plant(m, B, F, wk, targets.plant, targets.over || 0);
}
function solveMarine(m, B, F, targets, W, src) {
  const root = m.root;
  const err = (m._raftHandErr ||= {});
  for (const s of ['l', 'r']) {
    const { p, n, f, w } = targets[s];
    const dir = s === 'l' ? 1 : -1;
    const ua = B['upperarm_' + s],
      fore = B['lowerarm_' + s],
      hand = B['hand_' + s];
    const pose = handQ(B, s, f, n);
    const goal = p.clone().sub(pose.off.applyQuaternion(pose.q));
    const pole = wp(ua)
      .addScaledVector(F.l, dir * (0.37 + (targets.tuck || 0)))
      .addScaledVector(F.u, -0.15)
      .addScaledVector(F.f, -0.49);
    if (targets.drop && s === 'l' && !targets.pole)
      pole.lerp(
        wp(ua).addScaledVector(F.l, 0.43).addScaledVector(F.u, 0.052).addScaledVector(F.f, -0.291),
        targets.drop
      );
    if (s === 'l' && targets.pole) pole.copy(wp(ua)).add(targets.pole);
    limbIK(m, ua, fore, hand, goal, pole, w, pose.q);
    spreadFingers(m, B, s, w, f, n, targets[s].squeeze || 0, targets[s].cup || 0, targets[s].loop || 0);
    if (targets.patch && w > 0.75) {
      const d = pressureLift(m.real.inner.parts?.LOD0, s, targets[s].press);
      if (d !== 0) {
        goal.y += d;
        limbIK(m, ua, fore, hand, goal, pole, w, pose.q);
      }
    }
    err[s] = w > 0.99 && W > 0.99 ? wp(hand).distanceTo(goal) : null;
  }
  if (W < 0.999 && src) {
    mixPose(m, src, 1 - W, m._guard);
    if (targets.over) setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, targets.over * (1 - W)));
  }
  upd(root);
  const portrait = m.real.inner.portrait;
  if (portrait?.sling?.marine) portrait.updateSling?.();
}

function handleW(vis, h, S, out) {
  RaftHull.handleAt(h, S, out);
  return out.applyMatrix4(vis.space.matrixWorld);
}

function tubeTop(s) {
  const L = tubeLoop(),
    i = Math.round((((s % 1) + 1) % 1) * L.n) % L.n;
  return [L.P[i * 3], L.P[i * 3 + 1] + HULL.R, L.P[i * 3 + 2]];
}

// Gestures use metres in the Marine's frame. Lift the wrist between
// successive contacts rather than blending through the folded sheet.
function gesture(F, origin, s) {
  const l = s === 'l' ? 1 : -1;
  const p = origin
    .clone()
    .addScaledVector(F.f, 0.56)
    .addScaledVector(F.l, l * 0.16)
    .addScaledVector(F.u, 0.2);
  const f = F.f.clone().addScaledVector(F.l, -l * 0.15);
  const n = F.u.clone().negate();
  return { p, f, n, w: 1 };
}

function workFrame(world, rec, m, B, t, end, S, P, packCtl) {
  const vis = rec.vis,
    root = m.root,
    pack = rec.kind === 'pack';
  const W = overlayW(rec, t, end);
  const pose0 = pose0Of(m, vis),
    src = t < end * 0.5 ? pose0 : capturePose(m);
  const F = frameOf(root),
    { f, l, u } = F;
  const dz = root.position;
  const knee = vis.knee || dz.clone().addScaledVector(f, 0.49);
  if (!vis.knee) knee.y = surfaceAt(world, knee.x, knee.z);
  const round = pack ? 1 - ramp(t, 0.54, 1.64) : ramp(t, 1.44, 2.09);
  const wade = clamp((knee.y - dz.y - 0.026) * 0.851, 0, 0.29) * (0.43 + 0.57 * round);
  const wk = (1 - wade) * ramp(t, 0, pack ? 0.405 : 0.455) * (1 - ramp(t, pack ? 3.18 : 3.615, pack ? 3.59 : 4));
  const targets = { l: gesture(F, knee, 'l'), r: gesture(F, knee, 'r') };
  targets.plant = pack ? 0 : 0.052;
  targets.over = pack ? (vis.stepOff || 0) * (1 - ramp(t, 0.298, 0.456)) : 0;
  targets.back = pack ? 0 : Math.max(0, 0.375 - (1.728 - (vis.work || 0) - 1.35)) * 0.78 * ramp(t, 3.745, 3.985);
  targets.height =
    knee.y -
    dz.y +
    (pack ? 0.05 : 0.055) +
    0.32 * round +
    0.125 * (pack ? ramp(t, 2.5, 3.05) : 1 - ramp(t, 0.4, 1.13)) -
    1.47 * wade;
  poseMarine(m, B, F, wk, targets);
  const bag = pack ? ramp(t, 2.942, 3.134) : 1 - ramp(t, 0.6, 0.772);
  const seat = knee.clone().addScaledVector(f, SHEET.pleat / 2 - 0.05);
  // Ease the loaded shoulder past the ear, then straighten on the lowering stroke.
  const stroke = clamp(pack ? (3.506 - t) / (3.506 - RV.packUp[0]) : (t - 0.16) / 0.393, 0, 1);
  const lift = stroke - 0.039 * ramp(stroke, 0.035, 0.472) * (1 - ramp(stroke, 0.58, 0.923));
  // Keep the bearing surface fixed in spine space while the approach
  // blends in. Sampling after the reach would count his palm as support.
  let bound;
  if (packCtl) {
    const base = _m4b.multiplyMatrices(B.spine_01.matrixWorld, restPack(B, backFrame(m), ramp(lift, 0, 0.063)));
    if (!lift && W < 1) bound = B.spine_03.matrixWorld.clone().invert().multiply(base);
    swing(P, F, seat, base, lift, wp(B.upperarm_l), targets);
  }
  if (vis.inflator) vis.inflator.root.visible = false;
  const model = pack ? rec.raft?.model : vis.model;
  if (vis.hull && model && bag < 1) {
    vis.space = model.visual.object3d;
    vis.space.updateWorldMatrix(true, false);
    const hs = (vis.handles ||= vis.reach || {
      valve: RaftHull.handle(...tubeTop(-0.036)),
      stern: RaftHull.handle(...tubeTop(0.048)),
    });
    const left = handleW(vis, hs.valve, S, _v2);
    const right = handleW(vis, hs.stern, S, _v3);
    const tug = pack ? 0 : ramp(t, 1.36, 1.493) * (1 - ramp(t, 1.511, 1.818));
    const twist = pack ? bump(t, 0.37, 0.66) : bump(t, 3.3, 3.61);
    const work = pack ? 1 - ramp(t, 1.47, 1.93) : ramp(t, 1.098, 1.348);
    const gather = S.gather;
    targets.patch = bag < 0.99;
    if (targets.patch) pressurePatch(vis.hull, F, knee);
    const grab = pack
      ? ramp(t, 0.29, 0.47) * (1 - ramp(t, 0.59, 0.822))
      : ramp(t, 1.19, 1.35) * (1 - ramp(t, 1.73, 2.05));
    const scale =
      (pack ? ramp(t, 0.08, 0.42) * (1 - ramp(t, 1.463, 1.748)) : ramp(t, 0.921, 1.177) * (1 - ramp(t, 3.624, 3.95))) *
      W;
    const offset = 0.009 * (1 - round);
    targets.tuck = pack ? 0.222 * bump(t, 2.51, 3.109) : 0;
    if (scale > 0 && world.scene && B.middle_01_l) {
      vis.inflator ||= inflator(world.scene);
      targets.valve = { pos: left.clone(), offset, scale, tug, squeeze: grab, twist };
    }
    for (const s of ['l', 'r']) {
      const a = targets[s],
        sg = s === 'l' ? 1 : -1;
      const flap = pack
        ? bump(t, ...(s === 'l' ? RV.foldL : RV.foldR))
        : bump(t, ...(s === 'l' ? RV.unfoldL : RV.unfoldR));
      const pull = pack ? Math.sin(Math.PI * 2 * 2.6 * (t - 2.5)) * bump(t, 2.45, 3.15) * sg : -bump(t, 0.62, 1.05);
      const cushion = pack ? bump(t, 1.94, 2.79) : bump(t, 0.875, 1.351);
      a.p
        .copy(knee)
        .addScaledVector(f, 0.157 + 0.085 * pull + 0.055 * flap)
        .addScaledVector(l, sg * (0.16 + 0.185 * flap))
        .addScaledVector(
          u,
          0.103 +
            0.206 * gather +
            0.221 * flap +
            0.095 * Math.abs(pull) +
            0.176 * cushion +
            0.059 * (pack ? bump(t, 2.95, 3.136) : bump(t, 1.1, 1.253))
        );
      const q = s === 'l' ? left : right;
      const reach = q.clone();
      if (pack && t < 0.36) {
        const arrive = ramp(t, 0.254, 0.373);
        const rest = dz
          .clone()
          .addScaledVector(f, 0.581)
          .addScaledVector(l, sg * 0.14)
          .addScaledVector(u, 0.668 + targets.over);
        reach.lerp(rest, 1 - arrive);
      }
      if (s === 'l') {
        a.squeeze = ramp(grab, 0.612, 0.975);
        reach
          .addScaledVector(l, 0.156 - 0.054 * grab + 0.045 * tug)
          .addScaledVector(u, 0.046 + 0.06 * Math.sin(grab * Math.PI) + 0.03 * grab + 0.105 * tug + offset)
          .addScaledVector(f, -0.074 * tug - 0.055 - 0.05 * grab);
        a.f.addScaledVector(l, 0.52 * twist + 0.1 - 0.09 * grab).addScaledVector(u, -0.2 * tug);
      } else {
        reach
          .addScaledVector(f, -0.064)
          .addScaledVector(
            u,
            0.038 -
              0.009 * round +
              (pack ? 0.007 * round : 0) +
              0.025 * (pack ? 0 : bump(t, 1.47, 2.13)) +
              0.081 * (pack ? 0 : bump(t, 3.39, 3.67))
          );
        a.f.addScaledVector(u, -0.045 * round);
      }
      a.press =
        work *
        (1 - (a.squeeze || 0)) *
        (pack ? 1 - ramp(t, 1.36, 1.6) : 1 - ramp(t, 3.32, 3.45)) *
        (pack ? ramp(t, 0.27, 0.54) : 1);
      a.cup = (1 - (a.squeeze || 0)) * work * round * (s === 'r' ? 0.83 : 1);
      const clear = pack ? bump(t, 0.034, 0.456) : bump(t, 3.495, 3.88);
      a.p
        .lerp(reach, work)
        .addScaledVector(
          u,
          0.055 * Math.sin(work * Math.PI) + 0.195 * clear + (pack ? 0.033 * bump(t, 0.14, 0.314) : 0)
        );
    }
  }
  if (bag > 0) gripPack(F, targets, P, { packCtl, pack, t, wk, dz, seat, lift, bag });
  for (const s of ['l', 'r']) {
    const a = targets[s];
    a.w = pack
      ? ramp(t, 0.03, 0.412) * (1 - ramp(t, s === 'l' ? 3.516 : 3.34, s === 'l' ? 3.69 : 3.58))
      : ramp(t, s === 'r' ? 0.08 : 0.012, s === 'r' ? 0.404 : 0.158) * (1 - ramp(t, 3.575, 3.924));
  }
  solveMarine(m, B, F, targets, W, src);
  if (bound) {
    const base = _m4b.multiplyMatrices(B.spine_03.matrixWorld, bound);
    placePack(P, _v0.setFromMatrixPosition(base), _q1.setFromRotationMatrix(base));
  }
  if (packCtl) {
    P.held = 1 - ramp(lift, 0, 0.063);
    // Slip the long brace off first. The short tabs leave with
    // the load, and engage first on the way back.
    P.slung = pack ? ramp(t, 3.483, RV.packUp[1]) : 1 - ramp(t, 0.023, 0.184);
  }
  if (pack && vis.stepOff && t < 0.32) brace(m, B, F, vis.body, 1 - ramp(t, 0.078, 0.21));
  if (targets.valve) workValve(vis.inflator, B, F, targets.valve);
}

/**
 * Program warm-up objects for a mission where the raft can be inflated or packed (Game.loadMission hands them to its
 * whole-map warm-up frame, Game._warmFrame: every pass — shadow depth, AO, mirror, x-ray): a library raft deformed half
 * full (its creasing material clones: art/raft-hull.js keeps them, so their programs stay compiled) and the strapped
 * pack (x-rayed with the Marine who carries it). Without it the first inflation stalled ~1 s on the compile.
 * @param {{x:number, z:number, y?:number}} at where to stand them (by the water: the mirror pass sees them)
 * @returns {Promise<{objects: THREE.Object3D[], xray: THREE.Object3D[], done: () => void}|null>}
 */
export async function raftWarmObjects(at) {
  let model = null;
  try { model = createLibraryVehicleModel('raft', vehicleDef('raft'), {}); } catch { model = null; }
  if (!model) return null;
  await model.ready;
  if (!model.isReady) { model.dispose?.(); return null; }
  const hull = new RaftHull(model.visual), S = hullState();
  S.fill.fill(0.5);
  hull.apply(S);
  model.root.position.set(at.x, at.y ?? 0, at.z);
  const pack = makePack();
  pack.position.set(at.x + 1.5, (at.y ?? 0) + 0.5, at.z);
  const tools = inflator(pack);
  for (const r of [model.root, pack]) { r.updateMatrixWorld(true); r.traverse((o) => { if (o.isMesh) o.frustumCulled = false; }); }
  return {
    objects: [model.root, pack], xray: [pack],
    done: () => { tools.dispose(); hull.dispose(); model.root.removeFromParent(); model.dispose?.(); pack.removeFromParent(); },
  };
}

// ------------------------------------------------------------------ measurement (tests / tools)

/**
 * What a raft action draws now, for the Marine `c`: {kind, t, phase, volume (the hull's inflated fraction:
 * abilities/raft-actions.js hullVolume), hullScale (the drawn hull's world bounding-box height, m), pack ('back' |
 * 'free' | 'hidden'), packOnMarine (its bone is one of his), handTo (left / right hand → its target, m)}.
 */
export function raftMetrics(c) {
  const w = c?.world, rec = (w?.raftActs || []).find((r) => r.a === c && !r.superseded) || null;
  const P = c?._raftPack;
  const out = { kind: rec?.kind ?? null, pack: P ? (P.obj.visible ? P.mode : 'hidden') : 'none', packOnMarine: false };
  if (P && P.mode === 'back' && P.obj.visible) {
    const B = bonesOf(c.model);
    out.packOnMarine = !!B && Object.values(B).includes(P.obj.parent);
    out.packAt = wp(P.obj).toArray();
  }
  if (!rec) return out;
  const t = w.time - rec.t0;
  out.t = t;
  out.volume = hullVolume(t, rec.kind === 'pack');
  const vis = rec.vis;
  out.meanY = vis?.hull?.meanY?.() ?? null;
  const he = c.model?._raftHandErr;
  if (he) out.handErr = { l: he.l, r: he.r };
  const model = rec.kind === 'inflate' ? vis?.model : rec.raft?.model;
  if (model?.root && vis?.hull) {
    const box = new THREE.Box3();
    let any = false;
    for (const md of vis.hull.meshes) {
      if (!md.mesh.visible || !md.on) continue;
      let shown = true;
      for (let a = md.mesh; a; a = a.parent) if (a.visible === false) { shown = false; break; }
      if (!shown) continue;
      md.mesh.updateWorldMatrix(true, false);
      md.geo.computeBoundingBox();
      box.union(md.geo.boundingBox.clone().applyMatrix4(md.mesh.matrixWorld)); any = true;
    }
    if (any) { out.hullH = box.max.y - box.min.y; out.hullTop = box.max.y; out.hullMin = box.min.toArray(); out.hullMax = box.max.toArray(); }
  }
  return out;
}
