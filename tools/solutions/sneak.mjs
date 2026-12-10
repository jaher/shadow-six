/**
 * Sneaking helpers for solution scripts (tools/solutions/*.solution.mjs), on top of the driver (driver.mjs): the way
 * a player times a dash between two sweeps. Engine-agnostic like the driver (node or the page); every look-ahead reads
 * the AI's own §4.2 rule (perception.canSee / coneAt) at a predicted moment:
 *   - predict(e, t)          where a guard will be and face t s from now (his route, halts and their looks, a squad
 *                            man's lag behind his leader, a man walking to a lure stops where his path ends);
 *   - planSneak(D, tx, tz, o) the fastest chain of 1 m cells to (tx, tz) that no cone covers while he is in it
 *                            (space-time A*: he waits only where nobody will look) — on foot ('crawl' / 'walk') or
 *                            aboard a boat ('boat': the men sitting in an open boat are seen in both bands);
 *   - sneak(D, tx, tz, o)    go there on such a plan, re-planning whenever he falls behind it;
 *   - clearFor(D, pts, dur)  nobody will see a man (or a boat) at these points for the next dur s;
 *   - bodySeen(D, x, z, dur) a body left at (x, z) would be seen within dur s (and by whom).
 * The planner is a port of the M3 raft planner (fix/boat-occupants-seen) made boat-agnostic (any open boat, the
 * Marine at the oars), so it runs on any mission with a raft or a rowboat.
 * @module tools/solutions/sneak
 */
import { takeHeap, giveHeap, takeSet, giveSet, takeScratch, giveScratch } from './state-heap.mjs';
import { mirrorOf, ghostOn, ghost, protoOf } from './ghost.mjs';
import { canSee as canSee0, coneAt, pointInCone, ellipseFar, newCone, targetClass } from '../../src/ai/perception.js';
import { CONFIG } from '../../src/config.js';
import { T } from '../../src/world/grid.js';
import { viewerFor } from '../../src/ai/vehicle-ai.js';
import { goalReachableGen, seesAnyHeads, headsSummary } from './driver.mjs';
import { compileDashGen, routeFor } from './dash.mjs';
import { hypot2 } from '../../src/core/math.js';

/** A dash compile run the sliced way when the driver can (D.runSliced: the live replay keeps its frames), else through. */
function runDash(D, it) {
  if (D.runSliced) return D.runSliced(it);
  for (;;) { const r = it.next(); if (r.done) return Promise.resolve(r.value); }
}

/** (tools/perf: every planSneak result handed to a checker, which plans it again with a reference copy) */
let __verify = null;
export function __setVerify(fn) { __verify = fn; }

const TAU = Math.PI * 2; // (as perception.js: walkerSees works out a head's cone exactly as pointInCone does)
const TURN = 3; // s: at a halt he turns to its look over a couple of seconds (until then he may face the way he came)

/** The guards whose cones count (alive, seeing, not knocked out, reacting). */
/**
 * canSee, and for a rowed boat's hull probe (dummyAt 'boat'): seen whenever it lies in the cone, any band, in the
 * line of sight (ai/director _rowedBoats → vehicle-ai canSeeVehicle), whoever sits in it.
 * (`w.sneakOpen`, opt-in: a Set of grid owner ids — the doors a solution will have opened by the moment it looks at,
 * set by it for that one look-ahead — whose cells do not block a sight line: perception's `passOwners`. The game's own
 * grid is not touched; unset, every look is as before.)
 */
function canSee(e, d, w, o = {}) {
  const open = w.sneakOpen;
  if (open) o = { ...o, passOwners: open }; // (a copy: callers refill one options object, some frozen)
  const r = canSee0(e, d, w, o);
  if (r !== 'none' || !d?.hull) return r;
  const cone = o.cone ?? coneAt(e, w.time);
  if (!cone || !pointInCone(cone, d.x, d.z)) return 'none';
  return w.grid.lineOfSight(e.x, e.z, d.x, d.z, { viewerElevated: !!e.vision?.elevated, ownHull: e.ownHull, passOwners: open ?? undefined }) ? 'far' : 'none';
}

/**
 * Run `fn` with the line-of-sight layer stamped without the vehicles that will not stay where they are (rail
 * vehicles on their schedule, anything under way or ordered somewhere): the planners look ahead, and a tram standing
 * between a guard and a man now may be gone when the guard looks. The game's layer put back as it was afterwards.
 * (A rail vehicle's own path / goal are its track: it is a mover by its schedule, unless it stands `keep` s more.)
 */
export function withoutMovers(w, fn, { keep = 0 } = {}) {
  const off = moversOff(w, { keep });
  if (!off) return fn();
  off.enter();
  try { return fn(); } finally { off.leave(); }
}

/**
 * withoutMovers in two halves, for a check sliced over frames (driver runSliced `around`): `enter` stamps the
 * line-of-sight layer without the movers (chosen now), `leave` puts the game's back; null when nothing moves.
 */
export function moversOff(w, { keep = 0 } = {}) {
  // (`keep` s: a rail vehicle standing at a stop that long yet still hides what is behind it)
  const stays = (v) => keep > 0 && (v.speed || 0) < 0.05 && (v.waitT || 0) >= keep;
  const movers = new Set((w.vehicles || []).filter((v) => (v.def?.rail && !stays(v)) || (!v.def?.rail && ((v.speed || 0) > 0.05 || v.goal || v.path))));
  if (!movers.size || !w.grid?.clearDynamic) return null;
  // (`leave` puts back the very layer `enter` found — the stamps of the tick's start, its signature and dirty flag —
  // not a restamp: World.refreshDynamicOccluders between two ticks drew the vehicles where they had moved since the
  // tick's stamp and ticked the fires (a fire caught a tick early, react()'s every-15th-tick sweep run once more), so
  // what a later look in the same moment saw, and the world, depended on how often the solution had looked)
  const g = w.grid;
  let saved = null, sig = 0, dirty = false;
  return {
    enter() {
      saved = g.dynamicBlock.slice(); sig = g._dynSig; dirty = g._dynamicDirty;
      g.clearDynamic();
      for (const e of w.entities) if (!e.removed && e.stampOccluder && !movers.has(e)) e.stampOccluder(g);
    },
    leave() {
      if (!saved) return;
      g.dynamicBlock.set(saved); g._dynSig = sig; g._dynamicDirty = dirty;
      saved = null;
    },
  };
}

export function viewersOf(w) {
  const out = w.enemies.filter((e) => e.alive && !e.removed && e.vision && !e.incapacitated && e.brain?.arch?.reacts !== false);
  // (`w.sneakVehicleEyes`, opt-in) an armed crewed vehicle with its own cone (M2's patrol boat: vehicle-ai spotCommando)
  // sees too: its eye (viewerFor) is a viewer, predicted along its route (predictVehicle)
  if (w.sneakVehicleEyes) for (const v of w.vehicles || []) if (v.vision && !v.removed && !v.destroyed && !v.driver && v.crewed && v.def?.weapons?.length) out.push(vehicleEye(v));
  return out;
}

/** A vehicle's eye as a viewer: the live proxy (vehicle-ai viewerFor) plus a tag and a stable id for the planners. */
function vehicleEye(v) {
  return Object.assign(Object.create(viewerFor(v)), { tag: v.tag ?? v.spawn?.id ?? `veh${v.id}`, id: `veh${v.id}`, vehEye: true, vehicle: v });
}

/**
 * Where vehicle `v` driving its route will be (and face) `t` s from now: the rest of its wait, then waypoint to
 * waypoint (its path, then the route on: PINGPONG / LOOP as its brain advances it), pivoting at its turn rate where the
 * route turns sharply, at its route speed, with each waypoint's wait. Approximate (no acceleration, bends taken on the
 * spot): about a metre off on a 2.5 m/s boat — callers pad.
 */
export function predictVehicle(v, t) {
  const b = v.brain, R = b?.route;
  const sp = v.maxSpeed || R?.speed || v.def?.slow || 2.5, rate = v.def?.turn || Math.PI / 4; // (def.turn: rad/s)
  let x = v.x, z = v.z, h = v.heading, left = t;
  const wt = Math.max(0, v.waitT || 0);
  if (left <= wt) return { x, z, heading: h };
  left -= wt;
  const queue = v.path ? v.path.slice(v.pathIndex ?? 0) : [];
  if (R && b?.state === 'route') {
    let dir = b.dir ?? 1;
    for (let k = 0; k < 4; k++) {
      if (R.type === 'PINGPONG') { dir = -dir; queue.push(...(dir > 0 ? R.points : [...R.points].reverse()).slice(1)); }
      else if (R.type === 'LOOP') queue.push(...R.points);
    }
  }
  for (const p of queue) {
    const dx = p.x - x, dz = p.z - z, L = hypot2(dx, dz);
    if (L > 1e-3) {
      const want = Math.atan2(dz, dx), dh = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const tt = Math.abs(dh) > 0.35 ? Math.abs(dh) / rate : 0;
      // (an about-turn may go either way round: `alt`, the other way)
      if (left <= tt) return { x, z, heading: h + Math.sign(dh) * rate * left, ...(Math.abs(dh) > 2.8 ? { alt: h - Math.sign(dh) * rate * left } : null) };
      left -= tt; h = want;
      if (left * sp <= L) return { x: x + (dx / L) * left * sp, z: z + (dz / L) * left * sp, heading: h };
      left -= L / sp; x = p.x; z = p.z;
    }
    if (p.wait > 0) { if (left <= p.wait) return { x, z, heading: h }; left -= p.wait; }
  }
  return { x, z, heading: h };
}

/** Metres left on a walking unit's current path. */
function pathLeft(u) {
  let L = 0, x = u.x, z = u.z;
  for (const p of u.path ? u.path.slice(u.pathIndex ?? 0) : []) { L += hypot2(p.x - x, p.z - z); x = p.x; z = p.z; }
  return L;
}

/** Where a walking unit will be after `dist` m along its current path (then straight on, or stopped at its end). */
function alongPath(u, dist, stopAtEnd = false) {
  let x = u.x, z = u.z, h = u.heading;
  const pts = u.path ? u.path.slice(u.pathIndex ?? 0) : [];
  for (const p of pts) {
    const dx = p.x - x, dz = p.z - z, L = hypot2(dx, dz);
    if (L < 1e-6) continue;
    h = Math.atan2(dz, dx);
    if (dist <= L) return { x: x + (dx / L) * dist, z: z + (dz / L) * dist, heading: h };
    dist -= L; x = p.x; z = p.z;
  }
  if (stopAtEnd) return { x, z, heading: h };
  return { x: x + Math.cos(h) * dist, z: z + Math.sin(h) * dist, heading: h };
}

/**
 * The leader's predicted places, memoised per sim time in 1/20 s steps (trailPoint walks back along them in 0.1 s steps):
 * `pts[k]` where he will be k/20 s from now (k <= 0: where he is), `seg[k]` the length from step k back to step k - 2
 * (NaN until asked: the same hypot a walk would take there) — a step of a walk back is a lookup and an add.
 */
const leadMemo = new WeakMap();
function leadTable(lead) {
  const now = lead.world?.time ?? 0;
  let m = leadMemo.get(lead);
  if (!m || m.now !== now) leadMemo.set(lead, (m = { now, pts: [], seg: new Float64Array(0), here: null }));
  return m;
}
function leadPt(m, lead, k) {
  if (k <= 0) return (m.here ??= { x: lead.x, z: lead.z, heading: lead.heading });
  const P = m.pts;
  while (P.length <= k) P.push(undefined);
  let q = P[k];
  if (q === undefined) P[k] = (q = predict(lead, k / 20, 1));
  return q;
}
function leadSeg(m, lead, k) {
  if (k >= m.seg.length) { const n = new Float64Array(Math.max(k + 1, 2 * m.seg.length, 256)).fill(NaN); n.set(m.seg); m.seg = n; }
  let v = m.seg[k];
  if (v !== v) { const a = leadPt(m, lead, k), p = leadPt(m, lead, k - 2); m.seg[k] = (v = hypot2(p.x - a.x, p.z - a.z)); }
  return v;
}
/** the leader's predicted place `s` s from now (to the 1/20 s) */
function leadAt(lead, s) { return leadPt(leadTable(lead), lead, Math.round(s * 20)); }

/**
 * Where file man `e` will be `t` s from now (`w.sneakTrail`): his slot, rank × squadSpacing behind the leader along
 * the way the leader will have walked (his predicted beat, then the squad's recorded breadcrumbs), facing the way the
 * file walks there. Null when his rank is unknown. (The walk back: each step's length from the leader's table when it
 * is the table's 0.1 s step — the same hypot of the same points —, worked out here otherwise.)
 */
function trailPoint(e, lead, t) {
  const rank = mateIndex(e, lead);
  if (rank < 0) return null;
  const w = e.world, want = (rank + 1) * (CONFIG.ai?.squadSpacing ?? 1.2);
  const m = leadTable(lead);
  let kp = Math.round(t * 20);
  const q = leadPt(m, lead, kp);
  let acc = 0, px = q.x, pz = q.z;
  const hit = (p, seg) => {
    const f = seg > 0 ? (want - acc) / seg : 0;
    return { x: px + (p.x - px) * f, z: pz + (p.z - pz) * f, heading: seg > 1e-6 ? Math.atan2(pz - p.z, px - p.x) : q.heading, halt: q.halt };
  };
  // back along the leader's predicted way to now (at most 30 s of it: a long halt of his only bunches the file up)
  for (let s = t - 0.1; s > Math.max(0, t - 30) - 1e-9; s -= 0.1) {
    const k = Math.round(s * 20), p = leadPt(m, lead, k);
    const seg = kp - k === 2 && kp >= 2 ? leadSeg(m, lead, kp) : hypot2(p.x - px, p.z - pz);
    if (!(acc + seg < want)) return hit(p, seg);
    acc += seg; px = p.x; pz = p.z; kp = k;
  }
  if (t > 30) return { x: px, z: pz, heading: q.heading };
  // then where he stands, then the breadcrumbs he has left (newest first)
  const sq = w?.ai?.squads?.get(e.squad.id);
  for (const p of [{ x: lead.x, z: lead.z }, ...(sq?.trail || [])]) {
    const seg = hypot2(p.x - px, p.z - pz);
    if (!(acc + seg < want)) return hit(p, seg);
    acc += seg; px = p.x; pz = p.z;
  }
  return { x: px - Math.cos(lead.heading) * (want - acc), z: pz - Math.sin(lead.heading) * (want - acc), heading: lead.heading };
}

/** e's index among his leader's file — enemy-brain _mates(lead).indexOf(e) — without its arrays (several a look). */
function mateIndex(e, lead) {
  if (typeof e.brain?._mates !== 'function') return -1;
  const sq = e.world?.ai?.squads?.get(e.squad.id);
  if (!sq) return e.brain._mates(lead).indexOf(e); // (as before: whatever _mates makes of it)
  let n = 0, pos = -1;
  for (const m of sq.members) if (m.alive && m !== lead && !m.removed) { if (m === e) pos = n; n++; }
  return pos < 0 ? -1 : sq.flip ? n - 1 - pos : pos;
}

/**
 * Per-walker records of this planner (his legs' ways, where he was seen halting), kept beside him, not on him: a field
 * first added to an enemy mid-walkthrough reshaped him (V8) and threw away the optimised code of everything that
 * handles units. Read as a field would be: a ghost of him (ghost.mjs: protoOf leads from his mirror to him) sees his
 * record until it gets its own.
 */
const LEGS = new WeakMap(), HALTS = new WeakMap();
const sideOf = (M, e) => { for (let o = e; o && typeof o === 'object'; o = protoOf(o)) if (M.has(o)) return M.get(o); return undefined; };

/**
 * Where enemy `e` will be (and face) `t` s from now. A man on his route (IDLE / REINFORCE / RETURN) is walked along it
 * — the rest of his current path, then waypoint to waypoint with each halt's wait and look (LOOP / PINGPONG as the
 * brain advances it); at a halt he may still face the way he came for its first seconds (`alt`). A squad member keeps
 * his offset to his leader and reaches each turn as far behind him as he walks now. Anyone else walking keeps to his
 * path and stops at its end (a lure, a body, a noise); a man standing still keeps his place and heading.
 */
/**
 * (`w.sneakPaths`) The way walker `e` takes to route point `i`: from route point `from` (null: from where he is now —
 * the rest of his present path when it ends there), as [[x, z]...] ending where the way ends (on the point, or as near
 * it as the nav lets him: where he halts), or null (straight). Legs
 * between route points are planned once per grid version (World.findPath with his own path query).
 */
function legWay(e, from, i) {
  const r = e.route, wp = r[i], w = e.world;
  if (from == null) {
    const P = e.path, end = P?.[P.length - 1];
    if (!P || !end || hypot2(end.x - wp.x, end.z - wp.z) > 1.2) return null;
    return P.slice(e.pathIndex ?? 0).map((p) => [p.x, p.z]);
  }
  const ver = w.grid?.version ?? 0;
  let L = sideOf(LEGS, e);
  if (!L || L.ver !== ver) LEGS.set(e, (L = { ver, m: new Map() }));
  const k = `${from}>${i}`;
  if (!L.m.has(k)) {
    const a = r[from], q = e.pathQuery?.() ?? {};
    // (`w.sneakOwnPaths`, opt-in: the way his own move order plans — Unit.planFrom: round the clearance masks of the
    // solids the game draws, which the plain search walks through: in the game M21's Patrol 57 went round a wagon)
    const p = w.sneakOwnPaths && typeof e.planFrom === 'function' ? e.planFrom(a.x, a.z, wp.x, wp.z) : w.findPath?.(a.x, a.z, wp.x, wp.z, q);
    // (ending where the way ends: a point the nav keeps him off — a mesh's clearance — he halts short of, WP_NEAR)
    L.m.set(k, p && p.length > 1 ? p.slice(1).map((n) => [n.x, n.z]) : null);
  }
  return L.m.get(k);
}

export function predict(e, t, depth = 0) {
  if (e.vehEye) { // a vehicle's eye: along its route, `mount` m ahead of its centre (viewerFor)
    const q = predictVehicle(e.vehicle, t), m = e.vehicle.def?.turret ? 0 : (e.vehicle.def?.mount || 0);
    return { x: q.x + Math.cos(q.heading) * m, z: q.z + Math.sin(q.heading) * m, heading: q.heading, alt: q.alt };
  }
  const b = e.brain, r = e.route;
  // (`w.sneakHeel`, opt-in) a dog heeling its living handler keeps 1.5 m behind him (enemy-brain _heel), not straight on
  const hd = e.world?.sneakHeel && e.spawn?.handler != null && depth < 2 ? e.world.byId?.(e.spawn.handler) : null;
  if (hd?.alive && b?.state === 'IDLE') {
    const q = predict(hd, t, depth + 1);
    return { x: q.x - Math.cos(q.heading) * 1.5, z: q.z - Math.sin(q.heading) * 1.5, heading: q.heading, alt: q.alt, halt: q.halt };
  }
  const lead = depth === 0 && b?._leader?.();
  // (`w.sneakTrail`, opt-in) a file man walks the leader's breadcrumbs (enemy-brain _followPoint): he will be his
  // rank × squadSpacing behind the leader ALONG the leader's way — round a corner too, where the present offset is off
  if (lead && lead !== e && lead.alive && b.state !== 'DISTRACTED' && b.state === lead.brain?.state && e.world?.sneakTrail
    && (e.squad?.columns || 1) === 1 && ['IDLE', 'REINFORCE', 'RETURN'].includes(b.state)) {
    const q = trailPoint(e, lead, t);
    if (q) return q;
  }
  if (lead && lead !== e && lead.alive && b.state !== 'DISTRACTED' && b.state === lead.brain?.state) {
    const lag = hypot2(e.x - lead.x, e.z - lead.z) / (lead.speed ?? 1.0);
    const q = predict(lead, t, 1), ql = t > lag ? predict(lead, t - lag, 1) : { heading: e.heading };
    // (`w.sneakFileHalt`, opt-in) a file man walking behind his walking leader looks ahead as the leader does (only at
    // a halt does his head sweep: walkerViews' amplitude follows the leader's halt flag, not the man's own sweep)
    return { x: q.x + (e.x - lead.x), z: q.z + (e.z - lead.z), heading: ql.heading, ...(e.world?.sneakFileHalt ? { halt: q.halt } : {}) };
  }
  const ROUTE_STATES = ['IDLE', 'REINFORCE', 'RETURN'];
  // a file whose leader is off his beat (drawn to a lure, searching...) holds round him: where he goes, they go
  if (lead && lead !== e && lead.alive && ROUTE_STATES.includes(b.state) && !ROUTE_STATES.includes(lead.brain?.state)) {
    if (e.isMoving || e.path) return alongPath(e, (e.speed ?? 1.0) * t, true); // still closing up on him
    const q = predict(lead, t, 1);
    return { x: q.x + (e.x - lead.x), z: q.z + (e.z - lead.z), heading: e.heading };
  }
  const sp = e.speed ?? 1.0;
  const onRoute = r && r.length > 1 && b && ROUTE_STATES.includes(b.state) && !b.distractedBy;
  // (`w.sneakReturnOn`) a man on his beat or round whose path leads elsewhere (a squad running to an alarm, a patrol
  // sent to a blast) follows that path, at his pace (running), and stops at its end
  if (onRoute && e.world?.sneakReturnOn && b.state !== 'RETURN' && (e.isMoving || e.path) && e.path?.length) {
    const end = e.path[e.path.length - 1], wp = r[b.routeIndex ?? 0];
    if (wp && hypot2(end.x - wp.x, end.z - wp.z) > 2) return alongPath(e, sp * t, true);
  }
  // walking back to his beat (RETURN) he follows his path to it first; then (`w.sneakReturnOn`) on along his beat
  let t0 = 0, p0 = null;
  if (b?.state === 'RETURN' && (e.isMoving || e.path)) {
    const Lp = pathLeft(e);
    if (!onRoute || !e.world?.sneakReturnOn || sp * t <= Lp) return alongPath(e, sp * t, true);
    p0 = alongPath(e, Lp, true); t0 = Lp / sp;
  }
  if (!onRoute) {
    if (e.isMoving || e.path) return alongPath(e, sp * t, b && b.state !== 'IDLE' && b.state !== 'REINFORCE' && b.state !== 'RETURN');
    return { x: e.x, z: e.z, heading: e.heading };
  }
  const x = p0?.x ?? e.x, z = p0?.z ?? e.z, h = p0?.heading ?? e.heading, i = b.routeIndex ?? 0;
  let left = t - t0;
  const waitLeft = b.atWait && !p0 ? Math.max(0, b.waitT ?? 0) : 0;
  if (waitLeft > 0) {
    const wp = r[i];
    if (left <= waitLeft) return haltAt(wp, left + Math.max(0, (wp?.wait ?? 0) - waitLeft), x, z, h);
    left -= waitLeft;
  }
  // (`w.sneakPaths`, opt-in) he walks each leg along the pathfinder's way (his present path on this one), not straight
  // from point to point: round the corners the game's nav makes him take (its mesh clearances in the browser)
  const paths = !!e.world?.sneakPaths;
  // (and halts where he was last seen halting at that point: the game's own planner may stop him a little short of it)
  if (paths && b.atWait && hypot2(e.x - r[b.routeIndex ?? 0].x, e.z - r[b.routeIndex ?? 0].z) < 1.5) { let hs = sideOf(HALTS, e); if (hs == null) HALTS.set(e, (hs = {})); hs[b.routeIndex ?? 0] = [e.x, e.z]; }
  // the rest of his beat from here, laid out once per guard and sim time (routeOf) and walked for `left` s
  const R = routeOf(e, b, r, x, z, h, i, waitLeft, paths, sp, !!p0);
  const ops = R.ops;
  for (let k = 0, n = R.n; k < n; k++) {
    const o = ops[k];
    if (o.wait === undefined) {
      if (left * sp <= o.L) return { x: o.x + o.dxL * left * sp, z: o.z + o.dzL * left * sp, heading: o.h, halt: false, turnFrom: o.h0, turnT: left };
      left -= o.dec;
    } else {
      if (left <= o.wait) return haltAt(o.wp, left, o.x, o.z, o.h);
      left -= o.wait;
    }
  }
  return { x: R.x, z: R.z, heading: R.h };
}

/** A man halted at route point `wp` (`into` s into the halt) at (x, z), having walked in heading h. */
function haltAt(wp, into, x, z, h) {
  // (`hs`: the halt's own head sweep, degrees each side, when the route point sets one — enemy-brain _route)
  return wp?.look != null ? { x, z, heading: (wp.look * Math.PI) / 180, alt: into <= TURN ? h : undefined, halt: true, hs: wp.sweep } : { x, z, heading: h, halt: true, hs: wp?.sweep };
}

/**
 * predict's walk along walker `e`'s beat from (x, z, heading h) at route point i (after the halt he stands at, if any),
 * laid out as the steps it takes — for each stretch of way its start, length, headings and the time it takes; for each
 * halt where, how long and its look — once per guard and sim time (and start), and walked for each look-ahead `left`:
 * the same numbers (each stretch's L / sp and dx / L worked out the same way), the same tests in the same order as
 * walking it afresh, at a fraction of the cost (a look along a crawl asks every guard where he is hundreds of times).
 */
const ROUTES = new WeakMap();
/** Step `n` of record R, refilled (a stretch of way or a halt: one shape for both; predict reads a halt's own fields). */
function opAt(R, n) {
  let o = R.ops[n];
  if (o === undefined) o = R.ops[n] = { wait: undefined, wp: null, x: 0, z: 0, L: 0, h: 0, h0: 0, dxL: 0, dzL: 0, dec: 0 };
  return o;
}
function routeOf(e, b, r, x, z, h, i, waitLeft, paths, sp, fromP0) {
  const now = e.world?.time ?? 0, gv = e.world?.grid?.version ?? 0;
  let R = ROUTES.get(e);
  if (R && R.now === now && R.gv === gv && R.x0 === x && R.z0 === z && R.h0 === h && R.i0 === i && R.w0 === waitLeft
    && R.paths === paths && R.sp === sp && R.p0 === fromP0 && R.dir0 === (b.routeDir ?? 1) && R.r === r) return R;
  // (laid out afresh into his own record, its steps refilled: nothing keeps a record past the predict that walks it — a
  // beat laid out anew for every walker at every tick was the largest share of a look-ahead's garbage. Marked stale
  // until it is whole: an error half-way leaves no record answering for the old key)
  if (!R) ROUTES.set(e, (R = { now: NaN, gv: 0, x0: 0, z0: 0, h0: 0, i0: 0, w0: 0, paths: false, sp: 0, p0: false, dir0: 1, r: null, ops: [], n: 0, x: 0, z: 0, h: 0 }));
  else R.now = NaN;
  const x0 = x, z0 = z, hh0 = h, i0 = i, dir0 = b.routeDir ?? 1;
  let n = 0;
  let dir = b.routeDir ?? 1;
  const loop = (b._routeType || e.spawn?.route?.type || e.routeMode || 'PINGPONG').toUpperCase() === 'LOOP' || e.routeMode === 'loop';
  const loopStart = b._loopStart ?? 0;
  const nextIdx = (k) => {
    if (loop) return k + 1 < r.length ? k + 1 : Math.min(loopStart, r.length - 1);
    if (k + dir >= r.length || k + dir < 0) dir *= -1;
    return k + dir;
  };
  let prevWait = null;
  if (waitLeft > 0) {
    const wp = r[i];
    if (wp?.look != null) h = (wp.look * Math.PI) / 180;
    prevWait = i; i = nextIdx(i);
  }
  let prev = null;
  for (let guard = 0; guard < 64; guard++) {
    const wp = r[i];
    const pts = paths ? legWay(e, guard === 0 ? prevWait : prev, i) : null;
    if (pts) {
      let h0 = h, tLeg = 0;
      for (const [px, pz] of pts) {
        const dx = px - x, dz = pz - z, L = hypot2(dx, dz);
        if (L <= 1e-6) continue;
        const hp = h; h = Math.atan2(dz, dx);
        if (tLeg > 0) h0 = hp; // (at a corner of the way he turns from the last stretch's heading)
        const o = opAt(R, n++);
        o.wait = undefined; o.wp = null; o.x = x; o.z = z; o.L = L; o.h = h; o.h0 = h0; o.dxL = dx / L; o.dzL = dz / L; o.dec = L / sp;
        tLeg += L / sp; x = px; z = pz;
      }
      const hs = sideOf(HALTS, e)?.[i];
      if (hs && hypot2(hs[0] - x, hs[1] - z) < 1.5) { x = hs[0]; z = hs[1]; }
    } else {
      const dx = wp.x - x, dz = wp.z - z, L = hypot2(dx, dz);
      if (L > 1e-6) {
        // (setting off on a leg he turns to it at his body's rate: `turnFrom`, `turnT` s into the leg — walkerSees)
        const h0 = h;
        h = Math.atan2(dz, dx);
        const o = opAt(R, n++);
        o.wait = undefined; o.wp = null; o.x = x; o.z = z; o.L = L; o.h = h; o.h0 = h0; o.dxL = dx / L; o.dzL = dz / L; o.dec = L / sp;
        x = wp.x; z = wp.z;
      }
    }
    prev = i;
    if (wp.wait > 0) { const o = opAt(R, n++); o.wait = wp.wait; o.wp = wp; o.x = x; o.z = z; o.h = h; if (wp.look != null) h = (wp.look * Math.PI) / 180; }
    i = nextIdx(i);
  }
  R.x = x; R.z = z; R.h = h; R.n = n;
  R.gv = gv; R.x0 = x0; R.z0 = z0; R.h0 = hh0; R.i0 = i0; R.w0 = waitLeft; R.paths = paths; R.sp = sp; R.p0 = fromP0; R.dir0 = dir0; R.r = r;
  R.now = now;
  return R;
}

/**
 * A cry (`w.sneakCries`: [{t: sim time, x, z, r}]): every man within earshot turns to it from then on, the short way
 * round (both ways for an about-turn), his eyes sweeping whatever lies between: the headings to try for him.
 */
function cryHeadings(q, w, tAbs) {
  const out = [];
  for (const c of w.sneakCries || []) {
    if (tAbs < c.t || hypot2(q.x - c.x, q.z - c.z) > c.r) continue;
    const to = Math.atan2(c.z - q.z, c.x - q.x), d = Math.atan2(Math.sin(to - q.heading), Math.cos(to - q.heading)), ad = Math.abs(d);
    for (const sg of ad > Math.PI - 0.3 ? [1, -1] : [Math.sign(d) || 1]) {
      const full = Math.sign(d) === sg ? ad : 2 * Math.PI - ad;
      for (let a = 0.2; a < full; a += 0.2) out.push(q.heading + sg * a);
    }
    out.push(to);
  }
  return out;
}

/** An enemy's body turns at units.enemyTurnRate (rad/s), the short way round. */
const TURN_RATE = CONFIG.units?.enemyTurnRate ?? Math.PI;
/**
 * The headings a walker setting off on a new leg may face while he turns to it (`q.turnFrom` → q.heading, `q.turnT` s
 * into the leg, ± 0.4 s of timing): from a halt facing away he swings his eyes across everything in between (e31 turning
 * north at the east end of his beat; e39 south at the west end of his). Both ways round for an about-turn. Opt-in
 * (`w.sneakTurns`: true for everyone, or a Set of the guards' tags it applies to): the stages planned without it were
 * proven with it off.
 */
function turnHeadings(q, w = null) {
  if (q.turnFrom == null) return [];
  const d = Math.atan2(Math.sin(q.heading - q.turnFrom), Math.cos(q.heading - q.turnFrom)), ad = Math.abs(d);
  if (ad < 0.15 || q.turnT > ad / TURN_RATE + 0.4) return [];
  const out = [], a0 = Math.max(0, q.turnT - 0.4) * TURN_RATE, a1 = (q.turnT + 0.4) * TURN_RATE;
  // (a body turns the short way round; within `w.sneakTurnTie` rad of an about-turn (default 0.1) either way is tried)
  for (const sg of ad > Math.PI - (w?.sneakTurnTie ?? 0.1) ? [1, -1] : [Math.sign(d)]) {
    const full = Math.sign(d) === sg ? ad : 2 * Math.PI - ad;
    for (let a = a0; a <= Math.min(full, a1) + 1e-6; a += 0.2) out.push(q.turnFrom + sg * a);
  }
  return out;
}

/**
 * Could walking enemy `e`, predicted at `q` (x, z, heading[, alt]) at sim time `tAbs`, see `dummy`? Conservative: his
 * head is tried at the predicted heading and at both ends of his sweep (and at the heading he came with, at a halt).
 */
export function walkerSees(e, q, dummy, w, tAbs, mc = null) {
  const v = e.vision, a = v ? v.far ?? v.range : NaN, ratio = v?.ellipseRatio === undefined ? CONFIG.stealth.ellipseRatio : v.ellipseRatio;
  if (e.vehEye || !(a > 0) || (v.elliptical && !(ratio > 0))) return seesAny(walkerViews(e, q, w, tAbs), dummy, w);
  // (the same heads in the same order as walkerViews, each built — a viewer copy and its cone — only when the point lies
  // in its cone, that cone's reach and aperture worked out first exactly as coneAt / pointInCone do for that head: most
  // heads face elsewhere, and building every one was most of a look-ahead's time — M12's "way to the car", ~5 ms a tick)
  const dx = dummy.x - q.x, dz = dummy.z - q.z, d2 = dx * dx + dz * dz;
  // (past the longest reach any head has — an elliptical far a·b/√((b cos θ)² + (a sin θ)²) is at most max(a, b), give or
  // take its rounding — no head's cone holds the point)
  const R = (v.elliptical ? Math.max(a, a * ratio) : a) * (1 + 1e-9);
  if (d2 > R * R) return false;
  const { hds, offs } = headsOf(e, q, w, tAbs);
  const half = v.fov / 2, bear = d2 > 1e-12 ? Math.atan2(dz, dx) : 0;
  // (each head offset's reach squared, worked out the first time a head with that offset needs it: most looks have no
  // heading near the point and never need one — the same numbers as working them all out first)
  let far2 = null;
  let maxOff = 0;
  for (const off of offs) maxOff = Math.max(maxOff, Math.abs((off || 0) + 0));
  const lim = half + maxOff + 1e-6;
  // (his mirror, refreshed at the first head that needs a ghost: ghost.mjs; `mc` {m}: one the caller refreshed for
  // this look-ahead — routeClearGen, while the world stands still — shared by its looks with him)
  let m = null;
  for (const hd of hds) {
    // (a body heading whose every head offset leaves the point outside the aperture: none of its heads can see it)
    if (d2 > 1e-12) { let an = bear - hd; an -= TAU * Math.round(an / TAU); if (Math.abs(an) > lim) continue; } // (NaN: tried, as pointInCone would)
    for (let k = 0; k < offs.length; k++) {
      let f2 = (far2 ??= new Array(offs.length))[k];
      if (f2 === undefined) { const f = v.elliptical ? ellipseFar(a, (offs[k] || 0) + 0, v.ellipseRatio) : a; f2 = far2[k] = f * f; }
      if (d2 > f2) continue;
      const off = offs[k];
      if (d2 > 1e-12) {
        let an = bear - (hd + ((off || 0) + 0));
        an -= TAU * Math.round(an / TAU);
        if (Math.abs(an) > half) continue;
      }
      const g = ghostOn(m ??= (mc ? (mc.m ??= mirrorOf(e)) : mirrorOf(e)));
      g.x = q.x; g.z = q.z; g.heading = hd; g.sweepActive = false; g.headOffset = off; g.headCarry = 0;
      if (seesWith(g, dummy, w, tAbs, true)) return true;
    }
  }
  return false;
}

/**
 * `seesAny(walkerViews(e, q, w, tAbs, m), dummy, w, mg)` — every head's cone widened by `mg` ([deg, m]: inflateCone) —
 * the same answer, asked the cheap way: the heads in walkerViews' order, a head's viewer copy and cone built only when
 * the point lies in its widened cone, that cone's reach and aperture worked out first exactly as coneAt, inflateCone
 * and pointInCone do (the same arithmetic). Most heads face elsewhere: a solution's route check at a hundred moments
 * built ~20 ghosts and ~40 cones per look (M21's moment searches: ~0.3-0.9 s each, every 2 s of a wait). `m`: his
 * mirror, refreshed (mirrorOf) — once per guard for a whole check while the world stands still.
 */
const _wideFar = [];
export function walkerSeesWide(e, q, dummy, w, tAbs, mg, m = null) {
  const v = e.vision;
  if (e.vehEye || !v || !mg) return seesAny(walkerViews(e, q, w, tAbs, m ?? mirrorOf(e)), dummy, w, mg);
  const { hds, offs } = headsOf(e, q, w, tAbs);
  const a = v.far ?? v.range, half = v.fov / 2 + (mg[0] * Math.PI) / 180;
  const dx = dummy.x - q.x, dz = dummy.z - q.z, d2 = dx * dx + dz * dz, bear = d2 > 1e-12 ? Math.atan2(dz, dx) : 0;
  // (coneAt's far for each head offset — it does not depend on the heading — widened as inflateCone widens it)
  const fars = _wideFar;
  for (let k = 0; k < offs.length; k++) fars[k] = (v.elliptical ? ellipseFar(a, (offs[k] || 0) + 0, v.ellipseRatio) : a) + mg[1];
  for (const hd of hds) {
    for (let k = 0; k < offs.length; k++) {
      const off = offs[k], th = (off || 0) + 0, far = fars[k];
      // (pointInCone's tests on this head's widened cone — NaN: tried)
      if (d2 > far * far) continue;
      if (d2 > 1e-12) { let an = bear - (hd + th); an -= TAU * Math.round(an / TAU); if (Math.abs(an) > half) continue; }
      const g = ghostOn(m ??= mirrorOf(e));
      g.x = q.x; g.z = q.z; g.heading = hd; g.sweepActive = false; g.headOffset = off; g.headCarry = 0;
      const cone = inflateCone(coneAt(g, tAbs), mg);
      if (pointInCone(cone, dummy.x, dummy.z) && canSee(g, dummy, w, { cone }) !== 'none') return true;
    }
  }
  return false;
}

/**
 * The heads walkerSees tries for walking enemy `e` predicted at `q` at time `tAbs`, in its order: [viewer, cone, …]
 * (they do not depend on the target, so a planner works them out once per guard and moment). Rules as walkerSees:
 * a vehicle's eye at its predicted heading ± a little; a halted man under `w.sneakHaltExact` where his sweep puts his
 * head; anyone else at the predicted heading and both ends of his sweep (and at a halt the heading he came with).
 */
export function walkerViews(e, q, w, tAbs, m = mirrorOf(e)) {
  const L = [];
  L._oneEye = true; // (seesAny: one guard at one eye)
  const add = (hd, off, sweepless) => {
    const g = ghostOn(m);
    g.x = q.x; g.z = q.z; g.heading = hd;
    if (sweepless) { g.sweepActive = false; g.headOffset = off; g.headCarry = 0; }
    L.push(g, coneAt(g, tAbs));
  };
  if (e.vehEye) { // a vehicle's eye sweeps on its own clock (phase known): its predicted heading, ± a little
    for (const hd of q.alt != null ? [q.heading, q.alt] : [q.heading]) for (const dh of [0, 0.15, -0.15]) add(hd + dh, 0, false);
    return L;
  }
  const { hds, offs } = headsOf(e, q, w, tAbs);
  for (const hd of hds) for (const off of offs) add(hd, off, true);
  return L;
}

/**
 * The sweepless heads walkerViews tries for a man on foot: every body heading of `hds` with every head offset of `offs`
 * (in that order: heading by heading).
 */
function headsOf(e, q, w, tAbs) {
  // a man walking his beat looks straight ahead (the brain sweeps his head only at a halt: patrolWatch); one walking
  // anywhere else, or halted, is tried at both ends of his sweep too (walking men glance about). With
  // `w.sneakHaltExact` (s) a halted man's head is where his sweep puts it at tAbs (its phase is his own and the clock's),
  // ± that much time
  const pw = CONFIG.stealth.vision.patrolWatch;
  if (q.halt && w.sneakHaltExact != null && pw && e.vision) {
    const A = ((q.hs ?? pw.sweep) * Math.PI) / 180, P = pw.period, ph = e.vision.phase || 0, dt = w.sneakHaltExact;
    const offs = [0, -dt, dt, -dt / 2, dt / 2].map((tau) => A * Math.sin((2 * Math.PI * (tAbs + tau + ph)) / P));
    return { hds: [q.heading, ...(q.alt != null ? [q.alt] : []), ...cryHeadings(q, w, tAbs)], offs };
  }
  // (`w.sneakDogWalkAmp` rad, opt-in: a dog on its round casts its nose about as it goes — its head sweeps while it walks,
  // not only at a halt (E08's terrace dogs: ±39°))
  const walkAmp = (w.sneakDogWalkAmp != null && e.soldierType === 'dog') ? w.sneakDogWalkAmp : (w.sneakWalkAmp ?? 0.25);
  const amp = (q.halt === false ? walkAmp : (q.halt ? (q.hs ?? CONFIG.stealth.vision.patrolWatch?.sweep ?? 50) * Math.PI / 180 : e.sweepAmp ?? e.vision?.sweep ?? 0))
    + (w.sneakMargin ?? 0);
  // (`w.sneakSweepSteps`, opt-in: the head tried at that many even steps each side of the heading, not just half and
  // full sweep — an elliptical cone's near band is longest straight ahead, so a man between two tried heads may be
  // in it while neither tried cone reaches him)
  const n = w.sneakSweepSteps ?? 2, offs = [0];
  if (amp) for (let k = 1; k <= n; k++) offs.push((amp * k) / n, (-amp * k) / n);
  // (the headings in the same order as [heading, alt?, ...turns, ...cries], pushed: no temporary arrays — asked for
  // every walker at every look of a look-ahead; cryHeadings is [] without cries)
  const hds = [q.heading];
  if (q.alt != null) hds.push(q.alt);
  if (w.sneakTurns === true || w.sneakTurns?.has?.(e.tag)) for (const h of turnHeadings(q, w)) hds.push(h);
  if (w.sneakCries) for (const h of cryHeadings(q, w, tAbs)) hds.push(h);
  return { hds, offs };
}

/** Does any of walkerViews' heads see `d`? (a point outside a cone's geometry is never seen by it: canSee not asked)
 * `m` (optional): every cone inflated by inflateCone(cone, m). */
export function seesAny(L, d, w, m = null) {
  if (L._oneEye && !m) return seesAnyHeads(L, d, w, canSee); // (walkerViews' heads: one guard at one eye, asked once)
  for (let i = 0; i < L.length; i += 2) { const cone = m ? inflateCone(L[i + 1], m) : L[i + 1]; if (pointInCone(cone, d.x, d.z) && canSee(L[i], d, w, { cone }) !== 'none') return true; }
  return false;
}

/**
 * A cone widened by `m` = [deg, metres] (half-aperture + deg, both bands + metres): planners sample the cones every
 * 0.1–0.2 s, and a fast sweep's edge (an elliptical band shrinking as the head swings out) crosses a spot in a tick or
 * two between samples; the widened cone covers what the real one sweeps over meanwhile.
 */
export function inflateCone(cone, m) {
  if (!cone || !m) return cone;
  return { ...cone, halfFov: cone.halfFov + (m[0] * Math.PI) / 180, near: cone.near + m[1], far: cone.far + m[1] };
}

/**
 * A plan's walker heads as numbers (planSneakGen): what `seesAny(walkerViews(e, q, w, tAbs, m), d, w, cm)` asks of a
 * guard's heads at one step — each head's cone (reach, aperture, bands, eye), the summary seesAnyHeads works from, and
 * how its viewer was made — in one Float64Array (a pooled scratch buffer: state-heap takeScratch), instead of a list of
 * ghosts and cones per guard and step kept for the whole plan. A plan ran over many frames and kept those lists
 * (some 60 000 cones and ghosts for a long crawl in a wide box) until it ended: they were promoted, and most of what the
 * next major GC had to deal with (LIGHTS OUT e06 stage A: 1 GB, a 50 ms pause near t 196). Here a list is made, read in
 * and dropped at once (it dies young); a head's viewer and cone are made again only for a head whose cone the point
 * lies in, as canSee needs them — the viewer a ghost on the same mirror with the same own fields walkerViews gave it,
 * the cone with the same fields and values coneAt gave it — so every answer is the one the list gave
 * (tests/unit/sneak-view-table.test.mjs). A list's slot: HDR numbers (heads, summary) and HW per head.
 */
const VT_HDR = 9, VT_HW = 16, NO_OPTS = Object.freeze({});
export class ViewTable {
  constructor() { this.f = takeScratch(Float64Array, 1 << 15, null); this.n = 0; this._o = { cone: null }; this._p = { x: 0.5, z: 0.5, heading: 0.5, halfFov: 0.5, near: 0.5, far: 0.5 }; }

  /** Read list L (walkerViews' heads: [viewer, cone, …]) in; its offset in the table. */
  add(L) {
    const nh = L.length >> 1, end = this.n + VT_HDR + nh * VT_HW;
    if (end > this.f.length) { const f = takeScratch(Float64Array, Math.max(end, 2 * this.f.length), null); f.set(this.f.subarray(0, this.n)); giveScratch(this.f); this.f = f; }
    const F = this.f, o = this.n, S = headsSummary(L);
    F[o] = nh;
    F[o + 1] = S ? 1 : 0;
    if (S) { F[o + 2] = S.x; F[o + 3] = S.z; F[o + 4] = S.far2; F[o + 5] = S.h0; F[o + 6] = S.arc ? 1 : 0; if (S.arc) { F[o + 7] = S.arc[0]; F[o + 8] = S.arc[1]; } }
    for (let j = 0; j < nh; j++) {
      const g = L[2 * j], c = L[2 * j + 1], h = o + VT_HDR + j * VT_HW;
      // (the viewer: walkerViews' own fields — x, z, heading, and a sweepless head's sweepActive / headOffset / headCarry)
      const sl = Object.prototype.hasOwnProperty.call(g, 'sweepActive');
      F[h + 11] = g.x; F[h + 12] = g.z; F[h + 13] = g.heading; F[h + 14] = sl ? 1 : 0; F[h + 15] = sl ? g.headOffset : 0;
      F[h] = c ? 1 : 0;
      if (c) {
        F[h + 1] = c.x; F[h + 2] = c.z; F[h + 3] = c.y; F[h + 4] = c.vy; F[h + 5] = c.heading; F[h + 6] = c.theta;
        F[h + 7] = c.halfFov; F[h + 8] = c.near; F[h + 9] = c.far; F[h + 10] = (c.elevated ? 1 : 0) | (c.overlooks ? 2 : 0) | (c.overWalls ? 4 : 0);
      }
    }
    this.n = end;
    return o;
  }

  /** Head j of the list at o: its viewer made again on mirror m (walkerViews' add: the same own fields, the same values). */
  viewer(m, o, j) {
    const F = this.f, h = o + VT_HDR + j * VT_HW, g = ghostOn(m);
    g.x = F[h + 11]; g.z = F[h + 12]; g.heading = F[h + 13];
    if (F[h + 14]) { g.sweepActive = false; g.headOffset = F[h + 15]; g.headCarry = 0; }
    return g;
  }

  /** Head j's cone made again (coneAt's literal: its fields in its order), or null. */
  cone(o, j) {
    const F = this.f, h = o + VT_HDR + j * VT_HW;
    if (!F[h]) return null;
    const fl = F[h + 10];
    return { x: F[h + 1], z: F[h + 2], y: F[h + 3], vy: F[h + 4], heading: F[h + 5], theta: F[h + 6], halfFov: F[h + 7], near: F[h + 8], far: F[h + 9],
      elevated: (fl & 1) !== 0, overlooks: (fl & 2) !== 0, overWalls: (fl & 4) !== 0 };
  }

  /** canSee(head j's viewer, d, w, {cone}) — one options object refilled (canSee only reads it while it runs). */
  _see(m, o, j, d, w, cone) {
    this._o.cone = cone;
    try { return canSee(this.viewer(m, o, j), d, w, this._o); } finally { this._o.cone = null; }
  }

  /** seesAny(list at o, d, w, cm) — the list's viewers made on mirror m. */
  sees(m, o, d, w, cm = null) {
    const F = this.f, nh = F[o];
    if (!cm && F[o + 1]) {
      // (seesAnyHeads, driver.mjs: one guard at one eye, on the summary and the heads' numbers — its arithmetic as is)
      const dx = d.x - F[o + 2], dz = d.z - F[o + 3], d2 = dx * dx + dz * dz;
      if (d2 > F[o + 4]) return false;
      const bear = d2 > 1e-12 ? Math.atan2(dz, dx) : 0;
      if (F[o + 6] && d2 > 1e-12) {
        let b = bear - F[o + 5];
        b -= TAU * Math.round(b / TAU);
        const a0 = F[o + 7], a1 = F[o + 8], bp = b + TAU, bm = b - TAU;
        if (!(b >= a0 && b <= a1) && !(bp >= a0 && bp <= a1) && !(bm >= a0 && bm <= a1)) return false;
      }
      let cls;
      for (let j = 0; j < nh; j++) {
        const h = o + VT_HDR + j * VT_HW;
        if (!F[h]) continue;
        const far = F[h + 9];
        if (d2 > far * far) continue;
        if (d2 > 1e-12) { let a = bear - F[h + 5]; a -= TAU * Math.round(a / TAU); if (Math.abs(a) > F[h + 7]) continue; }
        const near = F[h + 8];
        if (!(d2 <= near * near)) { if (cls === undefined) cls = targetClass(d, NO_OPTS, this.viewer(m, o, j)); if (cls === 'near') continue; } // (far band: not for a crawler)
        return this._see(m, o, j, d, w, this.cone(o, j)) !== 'none';
      }
      return false;
    }
    // (head by head: seesAny with the cones widened by cm — inflateCone — or a list that is not one eye)
    const P = this._p;
    for (let j = 0; j < nh; j++) {
      const h = o + VT_HDR + j * VT_HW;
      if (!F[h]) continue;
      P.x = F[h + 1]; P.z = F[h + 2]; P.heading = F[h + 5];
      if (cm) { P.halfFov = F[h + 7] + (cm[0] * Math.PI) / 180; P.near = F[h + 8] + cm[1]; P.far = F[h + 9] + cm[1]; }
      else { P.halfFov = F[h + 7]; P.near = F[h + 8]; P.far = F[h + 9]; }
      if (!pointInCone(P, d.x, d.z)) continue;
      const c = this.cone(o, j);
      if (this._see(m, o, j, d, w, cm ? inflateCone(c, cm) : c) !== 'none') return true;
    }
    return false;
  }

  /** The table's buffer back to the pool (nothing reads the table again). */
  release() { if (this.f) { giveScratch(this.f); this.f = null; } }
}

/** A guard on the move, or one with a route he walks (a man staring at a lure stands still). */
const lastMoved = new WeakMap();
/**
 * Opt-in (a solution calls it once, in solve): every guard looked at by `walking` every tick, before it runs. When a man
 * last moved is only as fresh as the last look at him: a walker whose halt ended between two looks, on the tick before
 * he sets off again, otherwise passes for a man stuck where he stands for 3 s and more — a post facing his halt's way
 * (M5's e3, leaving the W end of his lane, turned up the field at the Spy) — and whether he did depends on when the
 * solution last happened to look, which a player's hesitations change. Looking changes nothing in the world.
 */
export function watchWalkers(D) {
  D.meanwhile(() => { for (const e of D.world.enemies) if (e.alive && !e.removed) walking(e); return false; });
}

export function walking(e) {
  if (e.vehEye) return true;
  const b = e.brain, now = e.world?.time ?? 0;
  if (e.isMoving || e.path || b?.atWait || !lastMoved.has(e)) lastMoved.set(e, now);
  // (opt-in `w.sneakStillStatic`: a posted man (no beat) standing still on his post again — back from a look, a few
  // steps off his spot, a stale path left over — is a post: his own sweep, not a walker's glances)
  if (e.world?.sneakStillStatic && !e.isMoving && !(e.route?.length > 1) && b?.state === 'IDLE') return false;
  if (e.isMoving || e.path) return true;
  // (`w.sneakHeelWalk`, opt-in: a dog at heel walks when its handler walks — standing a moment at his heel, its round
  // has no route of its own, but it is no post: it goes where he goes, predicted behind him (predict, `sneakHeel`).
  // E08's terrace dogs: a plan made while kd1 stood at dp1's heel left it at the barracks corner for a minute while it
  // came along the terrace, and it found the Green Beret in the stair hall)
  if (e.world?.sneakHeelWalk && e.spawn?.handler != null && b?.state === 'IDLE') {
    const hd = e.world.byId?.(e.spawn.handler);
    if (hd && hd !== e && hd.alive) return walking(hd);
  }
  // a file man standing by his leader while the leader is off the beat (at a lure...): he stands, his cone is his own
  const lead = b?._leader?.();
  if (lead && lead !== e && lead.alive && !['IDLE', 'REINFORCE', 'RETURN'].includes(lead.brain?.state)) return false;
  // standing still with no path and no halt on his beat: stuck (a man held up at a wire's end): he stands, as he is
  if (b && !b.atWait && now - lastMoved.get(e) > 3) return false;
  return !!(e.route?.length > 1 && ['IDLE', 'REINFORCE', 'RETURN'].includes(b?.state) && !b?.distractedBy);
}

/**
 * A post turned aside (by a noise, a lure, a turn under way) may swing back to his post meanwhile, or on to where he is
 * turning: the headings to try for him (just his own when he stands square to his post).
 */
export function postHeadings(e) {
  const ph = e.post?.heading;
  if (ph == null) return null;
  // (opt-in `w.sneakHeld`: a post held by the Spy's talk — DISTRACTED — faces him until the talk ends, and the solution
  // ends it itself: his heading now, not his post's — abilities/spy.js distractTask turns him round and holds him there)
  if (e.world?.sneakHeld && e.brain?.state === 'DISTRACTED') return [e.heading];
  // (opt-in `w.sneakHeldLipstick`: the same for a post Grethe keeps in small talk — BCD LIPSTICK — he faces her)
  if (e.world?.sneakHeldLipstick && e.brain?.state === 'LIPSTICK') return [e.heading];
  // (opt-in `w.sneakLures`: a post turned to a decoy still pulsing within his hearing keeps facing it — each pulse
  // holds him round for another 8 s; he turns back only once it stops)
  if (e.world?.sneakLures && e.brain?.noiseTurnT > 0 && !e.brain?.turn
    && e.world.interactables?.some((d) => d.interactKind === 'decoy' && d.on && !d.removed && hypot2(d.x - e.x, d.z - e.z) <= 13.5)) return [e.heading];
  const tg = e.brain?.turn ? e.brain._turnGoal?.() : null;
  const off = Math.abs(Math.atan2(Math.sin(e.heading - ph), Math.cos(e.heading - ph)));
  if (tg == null && !(e.brain?.noiseTurnT > 0) && off <= 0.1) return null;
  const mid = (a, b) => Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b));
  return [e.heading, ph, mid(e.heading, ph), ...(tg != null ? [tg, mid(e.heading, tg)] : [])];
}

/** canSee for a standing (not walking) viewer at time t, every heading a turned post may face. */
export function staticSees(e, d, w, t, mc = null) {
  const ch = cryHeadings(e, w, w.time + t), hs = postHeadings(e);
  return staticAim(e, d, ch, hs) && staticLook(e, d, w, t, ch, hs, mc);
}

/**
 * staticSees' first part, which the moment does not change but through the cries (`ch`: cryHeadings at that moment;
 * `hs`: postHeadings): false when no heading he may face brings `d` within his reach and aperture, at any moment of his
 * sweep — then he cannot see it (routeClearGen asks it once per point of a way, not at each moment it tries).
 */
function staticAim(e, d, ch, hs) {
  // (past the longest reach his cone has at any head offset — see walkerSees — no heading of his sees the point)
  const v = e.vision, a = v ? v.far ?? v.range : NaN, ratio = v?.ellipseRatio === undefined ? CONFIG.stealth.ellipseRatio : v.ellipseRatio;
  if (a > 0 && (!v.elliptical || ratio > 0)) {
    const R = (v.elliptical ? Math.max(a, a * ratio) : a) * (1 + 1e-9), dx = d.x - e.x, dz = d.z - e.z, d2 = dx * dx + dz * dz;
    if (d2 > R * R) return false;
    // (nor when no heading he may face — his post's, a turn's, a cry's — brings the point within his aperture, however
    // his head sweeps: the cone's heading is that heading + his head offset ± his sweep's amplitude)
    const half = v.fov / 2, base = (e.headOffset || 0) + (e.headCarry || 0);
    const sw = e.sweepActive ? Math.abs((e.sweepW ?? 1) * (e.sweepAmp ?? v.sweep ?? 0)) : 0;
    if (d2 > 1e-12 && Number.isFinite(half + base + sw)) {
      const bear = Math.atan2(dz, dx), lim = half + sw + 1e-6;
      const within = (h, l) => { let an = bear - h; an -= TAU * Math.round(an / TAU); return !(Math.abs(an) > l); }; // (NaN: within, as pointInCone)
      if (!ch.some((h) => within(h, half + 1e-6)) && !(hs ? hs.some((h) => within(h + base, lim)) : within(e.heading + base, lim))) return false;
    }
  }
  return true;
}

/** staticSees' second part: his cone at the moment `t`, for each heading he may face (ch, hs as staticAim's). */
function staticLook(e, d, w, t, ch, hs, mc = null) {
  // (his ghosts read him through a mirror: ghost.mjs; `mc` {m}: one the caller refreshed for this look-ahead)
  const m = ch.length || hs ? (mc ? (mc.m ??= mirrorOf(e)) : mirrorOf(e)) : null;
  if (ch.length && ch.some((h) => { const g = ghostOn(m); g.heading = h; g.sweepActive = false; g.headOffset = 0; g.headCarry = 0; return seesWith(g, d, w, w.time + t); })) return true;
  if (!hs) return seesWith(e, d, w, w.time + t);
  return hs.some((h) => { const g = ghostOn(m); g.heading = h; return seesWith(g, d, w, w.time + t); });
}
/**
 * canSee(g, d, w, {cone: coneAt(g, tAbs)}) !== 'none' (`inCone`: only when the point lies in that cone, as walkerSees
 * asks) with one cone and one options object refilled (coneAt's `out`: the same fields and values as its literal; canSee
 * only reads them while it runs): walkerSees and staticLook ask it for every head of every look of a look-ahead.
 */
function seesWith(g, d, w, tAbs, inCone = false) {
  const cone = coneAt(g, tAbs, _cone);
  if (inCone && !pointInCone(cone, d.x, d.z)) return false;
  _coneOpt.cone = cone;
  return canSee(g, d, w, _coneOpt) !== 'none';
}
const _cone = newCone(), _coneOpt = { cone: null };
/** cryHeadings with no cries (w.sneakCries unset or empty): no heading, whatever the moment. */
const NO_CRIES = Object.freeze([]);

/** A deck over water (a pier, a moored hull's deck, a bridge): dry footing for a man, whatever the terrain under it. */
function onDeck(g, x, z) { const { i, j } = g.worldToCell(x, z); return g.inBounds(i, j) && !!g.bridge?.[g.idx(i, j)]; }

/** Target dummies: a man ('crawl' low, 'walk'/'stand' upright), a boat (open, the men seated in it), a body. */
export function dummyAt(w, mode, x, z) {
  if (mode === 'boat') return { x, z, y: 0, state: 'inVehicle', vehicle: { isOpenBoat: true, def: { seated: true, occludes: false } }, isVisibleToEnemies: true, alive: true, hull: true };
  if (mode === 'body') return { x, z, y: w.grid.elevAt?.(x, z) ?? 0, kind: 'body' };
  return { x, z, y: w.grid.elevAt?.(x, z) ?? 0, isLow: mode === 'crawl', isVisibleToEnemies: true, alive: true, kind: 'commando' };
}

/** Half the boat's length + a margin: a guard sees a rowed boat by its hull edge nearest him (ai/director _rowedBoats). */
export const HULL = 2.1;
/** The target dummy for viewer position (vx, vz): a boat's is its hull edge nearest the viewer. */
function dummyFor(w, mode, x, z, vx, vz) {
  if (mode !== 'boat') return dummyAt(w, mode, x, z);
  const d = hypot2(vx - x, vz - z) || 1, f = Math.min(HULL, d * 0.5) / d;
  return dummyAt(w, mode, x + (vx - x) * f, z + (vz - z) * f);
}

/** A band-edge probe keeps the height of the point it stands for (a step nearer, not up on a roof edge). */
function padded(d, y0) { if (d.state !== 'inVehicle') d.y = y0; return d; }

/** Is a squad man wheeling round at time step `t` (his leader's heading turns > 1 rad within ±3 s)? */
export function wheeling(e, t) {
  if (e.squad?.id == null || e.brain?._leader?.() === e) return false;
  // (`w.sneakPaths`) at the leader's halt the file men step up beside him (enemy-brain _besidePoint), facing any way
  const L = e.brain?._leader?.();
  if (e.world?.sneakPaths && L && L !== e && L.alive && [0, -2, 2].some((o) => predict(L, Math.max(0, t + o)).halt)) return true;
  const a = predict(e, Math.max(0, t - 3)).heading, b = predict(e, t + 3).heading;
  let dh = Math.abs(a - b) % (2 * Math.PI); if (dh > Math.PI) dh = 2 * Math.PI - dh;
  return dh > 1;
}

/**
 * Will nobody see a man (mode 'crawl' / 'walk'), a boat ('boat') or a body ('body') at any of `pts` during the next
 * `dur` s? Posted men by their predicted sweep, walkers along their predicted beat (every glance of the head), squad
 * men wheeling round at a turn at any heading. `except`: guards left out (the victim of a kill); `why`: who sees.
 */
export function clearFor(D, pts, dur = 2, o = {}) {
  const it = clearForGen(D, pts, dur, o);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** clearFor as a generator (the same answer; it yields every few looks: a sliced wait hands the frame back). */
export function* clearForGen(D, pts, dur = 2, { mode = 'walk', except = null, why = null, step = 0.1, keepWalker = 0 } = {}) {
  const w = D.world;
  let looks = 0;
  for (const e of viewersOf(w)) {
    if (except?.includes?.(e)) continue;
    const far = (e.vision.far ?? 36) + 1;
    const moving = walking(e);
    for (const [x, z] of pts) {
      if (hypot2(e.x - x, e.z - z) > far + (mode === 'boat' ? HULL : 0) + (moving ? (e.vehEye ? 3 : 1.2) * dur + 2 : 0)) continue;
      for (let t = 0; t <= dur + 1e-6; t += step) {
        if ((++looks & 15) === 0) yield;
        let seen;
        if (moving) {
          const q = predict(e, t), d = dummyFor(w, mode, x, z, q.x, q.z);
          seen = (keepWalker && hypot2(q.x - x, q.z - z) < keepWalker) || walkerSees(e, q, d, w, w.time + t)
            || (wheeling(e, t) && [0, 1, 2, 3, 4, 5, 6, 7].some((r) => walkerSees(e, { ...q, heading: (r * Math.PI) / 4 }, d, w, w.time + t)));
        } else seen = staticSees(e, dummyFor(w, mode, x, z, e.x, e.z), w, t);
        if (seen) { if (why) why.push(`${e.tag}${moving ? '~' : ''}@+${t.toFixed(1)}(${x.toFixed(1)},${z.toFixed(1)})`); return false; }
      }
    }
  }
  return true;
}

/**
 * Would a man (mode 'crawl' / 'walk') or a boat ('boat') going along `pts` from `from` (default: where he is) at
 * `speed` m/s, setting off in `delay` s, stay unseen? Each sample is tried at the moment he passes it (± `slack` s).
 * `wheel: false` drops the squad men's any-heading turn at the corners of their rounds (for a caller that has checked
 * how a given squad really turns).
 */
export function routeClear(D, pts, o = {}) {
  const it = routeClearGen(D, pts, o);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * The box every place predict gives walker `e` lies in, at any moment ahead — [x0, z0, x1, z1] — or null when that is
 * not known simply. A man on his beat (no file leader, no paths, not walking back to it, no opt-ins that walk him
 * elsewhere) goes from where he stands straight from point to point of his beat and halts on them: every place lies on
 * those legs. (b._leader() is asked as predict asks it first: it may promote a new leader once.)
 */
const BEAT_STATES = ['IDLE', 'REINFORCE', 'RETURN'];
function reachBox(e) {
  const w = e.world, b = e.brain, r = e.route;
  if (e.vehEye || !w || !b || w.sneakPaths || w.sneakReturnOn || w.sneakHeel || w.sneakTrail) return null;
  const lead = b._leader?.();
  if (lead && lead !== e) return null;
  if (!(r && r.length > 1 && BEAT_STATES.includes(b.state) && !b.distractedBy) || b.state === 'RETURN') return null;
  let x0 = e.x, x1 = e.x, z0 = e.z, z1 = e.z;
  for (const p of r) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z; }
  return Number.isFinite(x0 + x1 + z0 + z1) ? [x0, z0, x1, z1] : null;
}

/** The point `pad` m nearer the viewer at (vx, vz) than (sx, sz) — null when pad is 0 or he stands within it. */
function nearPad(vx, vz, sx, sz, pad) {
  const d = hypot2(vx - sx, vz - sz);
  return pad && d > pad ? [sx + ((vx - sx) * pad) / d, sz + ((vz - sz) * pad) / d] : null;
}
/** The eight headings (× 45°) a squad man wheeling round at a corner may face. */
const WHEEL = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7]);

/** With routeClearGen's `ticks`: a walker is tried every this many ticks of the world's clock (0.1 s). */
const TICK_WALK = 6;

/**
 * routeClear as a generator (the same answer; it yields every few looks: a sliced wait hands the frame back).
 * `ticks` (opt-in): the moments tried are ticks of the world's own clock — a sweeping post's head at every tick (the
 * game's perception rate), a walker every TICK_WALK-th tick counted from tick 0 — not steps from each window's start.
 * Two look-aheads made at different moments for the same plan then try the very same moments wherever their windows
 * meet, so an earlier look with the wider window covers every moment the later one will try; and the far band's tip
 * (longest straight ahead) crossing a point at the edge of a post's reach for a few ticks of each half sweep is not
 * stepped over between two 0.15 s steps (LIGHTS OUT e07: the take's look and the carry's look sampled h1's half
 * sweeps at different phases, one caught his tip on the press lorry's tail and the other did not). Unset: as before.
 */
export function* routeClearGen(D, pts, { mode = 'walk', from, speed, delay = 0, step = 0.75, slack = 0.5, slackRate = 0, hold = 0, why = null, except = null, keepWalker = 4, pad = 0, hint = null, wheel = true, ticks = false } = {}) {
  const w = D.world;
  const tick = ticks ? (D.dt ?? CONFIG.sim.dt) : 0, tick0 = ticks ? (w.tick ?? 0) : 0;
  const sp = speed ?? (mode === 'boat' ? 2.5 : mode === 'crawl' ? 0.9 : 1.5);
  let [x, z] = from ?? (() => { throw new Error('routeClear: from'); })();
  let t = delay;
  const samples = [[x, z, t]];
  for (const [px, pz] of pts) {
    const L = hypot2(px - x, pz - z), n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) samples.push([x + ((px - x) * k) / n, z + ((pz - z) * k) / n, t + (L * k) / n / sp]);
    t += L / sp; x = px; z = pz;
  }
  // (`hold` s: he lies on at the end of the way that long, waiting for what comes next)
  for (let h = 0.5; h <= hold + 1e-6; h += 0.5) samples.push([x, z, t + h]);
  /** Where viewer `e` sees him (the `why` entry), or null. */
  // (The same looks in the same order, with what does not change between them worked out once: while these looks run
  // the world stands still — between two yields nothing else runs; after a yield, a sliced look-ahead's frames may have
  // run, so all of it is worked out afresh. His mirror (ghost.mjs) is refreshed once for his looks, not at every one;
  // a post's headings (postHeadings) and the target dummies of a point are made once; and without cries whether a point
  // lies within a post's reach and aperture at all (staticAim) does not depend on the moment: a point outside it is not
  // tried at each of the 9 moments a sweeping post is asked at.)
  let looks = 0, epoch = 0;
  const hull = mode === 'boat' ? HULL : 0;
  const seenBy = function* seenBy(e, moving) {
    const far = (e.vision.far ?? 36) + 1;
    // (a post sweeping his head may swing his cone across a point within half a second: finer steps for him)
    const ostep = Math.min(!moving && e.sweepActive ? 0.15 : 0.5, Math.max(0.1, slack));
    // (`ticks`: a sweeping post every tick, a walker every TICK_WALK-th; a still post's cone does not change: as before)
    const fine = tick > 0 && (moving || !!e.sweepActive), every = moving ? TICK_WALK : 1;
    const mc = { m: null };
    let ep = -1, noCries = true, hs = null, box = null;
    const fresh = () => { ep = epoch; mc.m = null; noCries = !w.sneakCries?.length; hs = moving ? null : postHeadings(e); box = moving ? reachBox(e) : null; };
    for (const [sx, sz, st] of samples) {
      // (`slackRate`: the farther ahead, the less sure the timing: slack + slackRate s per s ahead)
      const sl = slack + slackRate * st;
      if (ep !== epoch) fresh();
      // (a walker whose every place ahead lies in `box` (reachBox) farther than his reach from the point: out of it at
      // every moment, as each look would find — not asked where he will be at each)
      if (box && hypot2(Math.max(0, box[0] - sx, sx - box[2]), Math.max(0, box[1] - sz, sz - box[3])) > far + hull + pad + 1e-6) continue;
      // (a post: the point out of his reach is out of it at every moment; the point and the one `pad` m nearer him
      // — a man at the very edge of a band may be a step nearer than planned — as dummies, once)
      let d1 = null, d2 = null, aim1 = true, aim2 = true, sep = -1;
      if (!moving) {
        if (hypot2(e.x - sx, e.z - sz) > far + hull + pad) continue;
        const p2 = nearPad(e.x, e.z, sx, sz, pad);
        d1 = dummyFor(w, mode, sx, sz, e.x, e.z);
        d2 = p2 && padded(dummyFor(w, mode, p2[0], p2[1], e.x, e.z), w.grid.elevAt?.(sx, sz) ?? 0);
      }
      // (the moments: from st - sl in ostep steps; `fine`, every `every`-th tick of the world's clock within [st - sl, st + sl])
      let o = -sl, k = 0, k1 = -1;
      if (fine) {
        k = Math.max(0, Math.ceil((st - sl) / tick - 1e-6)); k1 = Math.floor((st + sl) / tick + 1e-6);
        if (every > 1) k += (every - ((tick0 + k) % every)) % every;
      }
      for (;;) {
        let tt;
        if (fine) { if (k > k1) break; tt = k * tick; k += every; } else { if (o > sl + 1e-6) break; tt = Math.max(0, st + o); o += ostep; }
        if ((++looks & 15) === 0) { yield; epoch++; }
        if (ep !== epoch) fresh();
        let seen;
        if (moving) {
          const q = predict(e, tt), dd = hypot2(q.x - sx, q.z - sz);
          if (dd > far + hull + pad) continue;
          const p2 = nearPad(q.x, q.z, sx, sz, pad), dq = dummyFor(w, mode, sx, sz, q.x, q.z);
          seen = dd < keepWalker || walkerSees(e, q, dq, w, w.time + tt, mc)
            || (p2 && walkerSees(e, q, padded(dummyFor(w, mode, p2[0], p2[1], q.x, q.z), w.grid.elevAt?.(sx, sz) ?? 0), w, w.time + tt, mc))
            // a squad man wheeling round at a corner of its round may face any way
            || (wheel && wheeling(e, tt) && WHEEL.some((r) => walkerSees(e, { ...q, heading: (r * Math.PI) / 4 }, dq, w, w.time + tt, mc)));
        } else if (noCries) {
          // (staticSees = staticAim && staticLook; with no cries staticAim is the same at every moment)
          if (sep !== ep) { sep = ep; aim1 = staticAim(e, d1, NO_CRIES, hs); aim2 = !!d2 && staticAim(e, d2, NO_CRIES, hs); }
          if (!aim1 && !aim2) break;
          seen = (aim1 && staticLook(e, d1, w, tt, NO_CRIES, hs, mc)) || (aim2 && staticLook(e, d2, w, tt, NO_CRIES, hs, mc));
        } else seen = staticSees(e, d1, w, tt, mc) || (!!d2 && staticSees(e, d2, w, tt, mc));
        if (seen) return `${e.tag}@(${sx.toFixed(1)},${sz.toFixed(1)})+${tt.toFixed(1)}`;
      }
    }
    return null;
  };
  if (!hint) {
    for (const e of viewersOf(w)) {
      if (except?.includes?.(e)) continue;
      const r = yield* seenBy(e, walking(e));
      if (r) { why?.push(r); return false; }
    }
    return true;
  }
  // `hint` ({e}: kept by the caller from one call to the next): the guard who saw him last time is asked first — a wait
  // for a gap re-asks the same question every tick, and its answer is the same whoever is asked first (every guard is
  // looked at — walking(): his last-moved time — before any is asked, so that bookkeeping does not depend on who saw).
  // A tick of M12's "way to the car" was a full pass over every guard but the one who sees, ~4 ms.
  const views = viewersOf(w).filter((e) => !except?.includes?.(e)), moving = new Map();
  for (const e of views) moving.set(e, walking(e));
  if (w.sneakPaths) for (const e of views) if (moving.get(e)) predict(e, 0); // (and where each walker halts: predict's halt record)
  if (hint.e && moving.has(hint.e)) { const r = yield* seenBy(hint.e, moving.get(hint.e)); if (r) { why?.push(r); return false; } }
  for (const e of views) {
    if (e === hint.e) continue;
    const r = yield* seenBy(e, moving.get(e));
    if (r) { hint.e = e; why?.push(r); return false; }
  }
  return true;
}

/**
 * Would killing `victim` now go unseen? Nobody else sees him fall (the §4.3 kill check: a body, falling, full cone) or
 * sees the killer, now and `ahead` s from now (the blow lands a moment after the order).
 */
export function unwitnessed(D, victim, killer, { ahead = 0.4, at = 0, why = null, except = [], strict = false } = {}) {
  const w = D.world;
  for (const e of viewersOf(w)) {
    if (e === victim || except.includes(e)) continue;
    if (hypot2(e.x - victim.x, e.z - victim.z) > (e.vision.far ?? 36) + 2 && hypot2(e.x - killer.x, e.z - killer.z) > (e.vision.far ?? 36) + 2) continue;
    // (`strict`: every 0.2 s, and a walker's head tried at every glance he may give: walkerSees)
    const ts = strict ? Array.from({ length: Math.ceil(ahead / 0.2) + 1 }, (_, k) => at + Math.min(ahead, k * 0.2)) : [at, at + ahead / 2, at + ahead];
    for (const t of ts) {
      const mv = walking(e), q = mv ? predict(e, t) : { x: e.x, z: e.z, heading: e.heading };
      const body = { x: victim.x, z: victim.z, y: victim.y || 0, kind: 'body', falling: true };
      // (`strict`: a post turned aside by a noise may swing back to his post meanwhile: both headings, and half-way)
      const ph = e.post?.heading, tg = strict && !mv && e.brain?.turn ? e.brain._turnGoal?.() : null;
      const turned = strict && !mv && ph != null && (tg != null || e.brain?.noiseTurnT > 0 || Math.abs(Math.atan2(Math.sin(e.heading - ph), Math.cos(e.heading - ph))) > 0.1);
      const mid = (a, b) => Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b));
      const heads = turned ? [q.heading, ph, mid(q.heading, ph), ...(tg != null ? [tg, mid(q.heading, tg)] : [])] : [q.heading];
      const me = mirrorOf(e); // (his ghosts read him through a mirror: ghost.mjs)
      const seenBy = heads.some((h) => {
        const g = ghostOn(me); g.x = q.x; g.z = q.z; g.heading = h;
        const cone = coneAt(g, w.time + t);
        return canSee(g, body, w, { cone }) !== 'none' || (killer.alive !== false && canSee(g, killer, w, { cone, ignoreDisguise: true }) !== 'none');
      });
      if (seenBy || (strict && mv && (walkerSees(e, q, body, w, w.time + t) || (killer.alive !== false && walkerSees(e, q, killer, w, w.time + t))))) {
        if (why) why.push(`${e.tag}+${t.toFixed(1)}`);
        return false;
      }
    }
  }
  return true;
}

/** Guards that would see a body left at (x, z) within `dur` s (sampled every `step` s); [] = safe. */
export function bodySeen(D, x, z, dur = 120, o = {}) {
  const it = bodySeenGen(D, x, z, dur, o);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** bodySeen as a generator (the same answer; it yields every few looks: a sliced wait hands the frame back). */
export function* bodySeenGen(D, x, z, dur = 120, { step = 0.5, except = [] } = {}) {
  const w = D.world, out = new Set();
  const d = dummyAt(w, 'body', x, z);
  let looks = 0;
  for (const e of viewersOf(w)) {
    if (except.includes(e) || e.vehEye) continue; // (a vehicle's eye looks for men only: vehicle-ai spotCommando)
    const moving = walking(e), far = (e.vision.far ?? 36) + 1;
    for (let t = 0; t <= dur; t += step) {
      if ((++looks & 15) === 0) yield;
      if (moving) { const q = predict(e, t); if (hypot2(q.x - x, q.z - z) > far) continue; if (walkerSees(e, q, d, w, w.time + t)) { out.add(e.tag); break; } }
      else {
        if (hypot2(e.x - x, e.z - z) > far) break;
        if (canSee(e, d, w, { cone: coneAt(e, w.time + t) }) !== 'none') { out.add(e.tag); break; }
        const gc = glanceCone(e, t); // (`w.sneakGlances`: a paired sentry turning to his partner)
        if (gc && pointInCone(gc, x, z) && canSee(e, d, w, { cone: gc }) !== 'none') { out.add(e.tag); break; }
      }
    }
  }
  return [...out];
}

/**
 * (opt-in `w.sneakGlances`) §4.6 partner glance: a sentry with a partner turns to him for CONFIG.ai.partnerGlance.dur s
 * every `.every` s (enemy-brain _partnerGlance; its countdown is brain.glanceT). His cone `t` s from now while he glances
 * (± `pad` s: the turn there and back), else null.
 */
export function glanceCone(e, t, pad = 0.6, m = null) {
  const w = e.world, b = e.brain, G = CONFIG.ai?.partnerGlance;
  if (!w?.sneakGlances || !e.partner || !b || b.glanceT == null || !G || b.state !== 'IDLE') return null;
  const p = w.byId?.(e.partner);
  if (!p || !p.alive) return null;
  const cyc = G.every + G.dur;
  // the next glance starts at glanceT (≤ 0: one is on now, it started -glanceT s ago)
  let s0 = b.glanceT;
  let rel = t - s0;
  rel -= Math.floor(rel / cyc) * cyc; // time since the latest glance start (0 ≤ rel < cyc), once t ≥ s0
  if (t < s0 - pad) return null;
  if (!(rel <= G.dur + pad || rel >= cyc - pad)) return null;
  // (`m`: his mirror, already refreshed — mirrorOf — by a caller asking many moments while the world stands still)
  const g = m ? ghostOn(m) : ghost(e);
  g.heading = Math.atan2(p.z - e.z, p.x - e.x); g.sweepActive = false; g.headOffset = 0; g.headCarry = 0;
  return coneAt(g, w.time + t);
}

/**
 * When would a body left at (x, z) raise the alarm, at the earliest (s from now; Infinity: not within `horizon`)? A man
 * holding a post kneels where he stands and cries out ~2 s after he sees it; one on his feet walks over to it first.
 */
/**
 * When the cry would go up over a body left at (x, z) (s from now; Infinity: not within `horizon`), and where from: the
 * finder kneels by it (a post where he stands, anyone else walks to it first), {t, x, z, tag}.
 */
export function alarmEtaInfo(D, x, z, horizon = 30, { step = 0.5, except = [] } = {}) {
  const w = D.world, d = dummyAt(w, 'body', x, z);
  let best = { t: Infinity, x, z, tag: null };
  for (const e of viewersOf(w)) {
    if (except.includes(e) || e.vehEye) continue;
    const moving = walking(e), far = (e.vision.far ?? 36) + 1, post = e.flags?.holdsPost || !e.flags?.investigates;
    for (let t = 0; t <= Math.min(horizon, best.t); t += step) {
      let seen = false, q = null;
      if (moving) { q = predict(e, t); if (hypot2(q.x - x, q.z - z) <= far) seen = walkerSees(e, q, d, w, w.time + t); }
      else { if (hypot2(e.x - x, e.z - z) > far) break; seen = canSee(e, d, w, { cone: coneAt(e, w.time + t) }) !== 'none'; }
      if (seen) {
        const at = q ?? e, eta = t + 2.2 + (post ? 0 : hypot2(at.x - x, at.z - z) / 1.8);
        if (eta < best.t) best = { t: eta, x: post ? at.x : x, z: post ? at.z : z, tag: e.tag };
        break;
      }
    }
  }
  return best;
}
export function alarmEta(D, x, z, horizon = 30, o = {}) { return alarmEtaInfo(D, x, z, horizon, o).t; }

/** Is (x, z) inside polygon `poly` ([[x, z], …])? */
function inPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The open boat the team rows (the first player boat on the map: raft, rowboat). */
export function teamBoat(w) {
  return (w.vehicles || []).find((v) => !v.removed && !v.destroyed && v.isBoat && !v.crewed && !v.def?.enclosed && v.vehicleType !== 'patrolboat');
}

/**
 * Space-time sneak plan: the fastest chain of 1 m cells from where the man (or the boat) is to (tx, tz) that no cone
 * covers while he is in it — a cell is entered only when it stays clear from `margin[0]` steps before to `margin[1]`
 * after, and he WAITS only where nobody will look. Posted men by their sweep at the future time, walkers along their
 * predicted beat (every glance: walkerSees), never closer than `keepWalker` m (`keepFrom` {tag: r}: than r m to those
 * men). mode: 'boat' (rowed by the Marine),
 * 'crawl' (near band only), 'walk'.
 * @returns {Array<[number, number, number]>|null} [x, z, absolute time] per cell, or null (no way within `horizon` s)
 */
export function planSneak(D, tx, tz, o = {}) {
  const it = planSneakGen(D, tx, tz, o);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** planSneak sliced: the live replay hands the frame back between slices (driver `runSliced`); straight through else. */
export function planSneakAsync(D, tx, tz, o = {}) {
  return D.runSliced ? D.runSliced(planSneakGen(D, tx, tz, o)) : Promise.resolve(planSneak(D, tx, tz, o));
}

/** Bit masks of a 32-step word: steps lo..31 (WORD_FROM[lo]) and 0..hi (WORD_UPTO[hi]) — stepMemo's clear(). */
const WORD_FROM = Int32Array.from({ length: 32 }, (_, i) => -1 << i);
const WORD_UPTO = Int32Array.from({ length: 32 }, (_, i) => (i === 31 ? -1 : ~(-1 << (i + 1))));

/**
 * planSneakGen's memo of `fresh(c, k)` (is cell c seen at step k?) for `cells` cells × `KS` steps: seen(c, k) — the
 * answer worked out once — and clear(c, k0, k1) — no step k0..k1 (from 0) seen. Two bits a step (known, seen) in words of
 * 32 steps: a window whose steps are all known is one test a word; else its steps are asked in order up to the first one
 * seen, exactly as asking seen() step by step — fresh() is called for the same steps in the same order, the answers and
 * the memo after are the same. A step k ≥ KS has the memo slot of cell c + ⌊k / KS⌋ at step k mod KS, as the byte per
 * (cell, step) it replaces had (planSneakGen's own steps stay below KS). (perf/m13: M13's crawl into the crates' shadow
 * fails ~40 times, each search ~10 M memo lookups.)
 */
export function stepMemo(cells, KS, fresh, take = null) {
  // (`take`: (Type, n) → a zeroed Type array of n — a pooled scratch view, planSneakGen — instead of a fresh one)
  const KW = (KS + 31) >> 5, sBits = take ? take(Int32Array, cells * KW) : new Int32Array(cells * KW), eBits = take ? take(Int32Array, cells * KW) : new Int32Array(cells * KW);
  const seen = (c, k) => {
    const sc = k < KS ? c : c + Math.floor(k / KS), sk = k < KS ? k : k % KS;
    const wd = sc * KW + (sk >> 5), bit = 1 << (sk & 31);
    if (eBits[wd] & bit) return (sBits[wd] & bit) !== 0;
    const s = fresh(c, k);
    eBits[wd] |= bit; if (s) sBits[wd] |= bit;
    return s;
  };
  const clear = (c, k0, k1) => {
    let k = Math.max(0, k0);
    if (k1 >= KS) { for (; k <= k1; k++) if (seen(c, k)) return false; return true; }
    while (k <= k1) {
      const wd = c * KW + (k >> 5), lo = k & 31, hi = Math.min(31, lo + k1 - k), m = WORD_FROM[lo] & WORD_UPTO[hi];
      const e = eBits[wd];
      if ((e & m) === m) { if (sBits[wd] & m) return false; }
      else for (let q = lo; q <= hi; q++) if (e & (1 << q) ? sBits[wd] & (1 << q) : seen(c, k + q - lo)) return false;
      k += hi - lo + 1;
    }
    return true;
  };
  return { seen, clear, sBits, eBits };
}

/** planSneak's search as a generator (it yields every few hundred states). */
export function* planSneakGen(D, tx, tz, o = {}) {
  // (`o.disguise`, opt-in: a Spy in that uniform — 'soldier', 'sergeant', 'officer' — is a man only to those who see
  // through it (BCD ranks: ai/bcd-ranks recognises; canSee's target class); everyone else's cones let him by)
  const dummyOf = (x, z) => { const d = dummyAt(D.world, o.mode || 'boat', x, z); if (o.disguise) { d.disguised = true; d.uniformType = o.disguise; } return d; };
  const t0v = __verify ? performance.now() : 0;
  const w = D.world, mode = o.mode || 'boat', boat = mode === 'boat' ? (o.boat || teamBoat(w)) : null, u = boat || D.c(o.role);
  if (!u) throw new Error(`planSneak: no ${mode === 'boat' ? 'boat' : o.role}`);
  const DT = o.dt ?? 0.2, [ma, mb] = o.margin ?? [2, 3], HS = Math.round((o.horizon ?? 180) / DT);
  const boatSpeed = CONFIG.vehicles?.[boat?.def?.speed]?.slow ?? 2.5;
  const speed = o.speed ?? (mode === 'boat' ? boatSpeed * 0.7 : mode === 'crawl' ? 0.9 * 0.85 : 2.25 * 0.85);
  const box = o.box ?? 18, keep = o.keep ?? 3, keepWalker = o.keepWalker ?? 7, walkerPad = o.walkerPad ?? (mode === 'boat' ? 2.5 : 0);
  const walkerSlack = o.walkerSlack ?? [0, -5, 5];
  const edgePad = o.edgePad ?? 2, crawlPad = o.crawlPad ?? 3.5;
  const [ux, uz] = o.from ?? [u.x, u.z];
  const x0 = Math.floor(Math.min(ux, tx) - box), z0 = Math.floor(Math.min(uz, tz) - box);
  const W = Math.ceil(Math.max(ux, tx) + box) - x0 + 1, H = Math.ceil(Math.max(uz, tz) + box) - z0 + 1;
  const cx = (c) => x0 + (c % W) + 0.5, cz = (c) => z0 + Math.floor(c / W) + 0.5;
  const cellOf = (x, z) => { const i = Math.floor(x) - x0, j = Math.floor(z) - z0; return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const g = w.grid, now = w.time;
  const views = viewersOf(w).filter((e) => !o.ignore?.includes(e.tag));
  const statics = [], walkers = [];
  for (const e of views) (walking(e) ? walkers : statics).push(e);
  const walkOpt = { crawl: mode === 'crawl' };
  // (opt-in `w.sneakRunAxis`: a crawler keeps to a stair or ramp run's axis — pathfinding alignRuns centres him on it,
  // he comes on and goes off it head-on — so a cell on a run's band more than 0.6 m off its axis is none he can lie in)
  const axisRuns = mode === 'crawl' && w.sneakRunAxis ? (g.runs || []).filter((R) => R.align) : null;
  const offAxis = (x, z) => axisRuns.some((R) => {
    if (x < R.box[0] || x > R.box[2] || z < R.box[1] || z > R.box[3]) return false;
    const q = g.runLocal(R, x, z), v = Math.abs(q.v);
    return q.s >= 0 && q.s <= R.L && v <= R.w / 2 && v > 0.6;
  });
  // (the plan's tables are pooled scratch buffers — state-heap takeScratch: ten-odd MB of memory outside the JS heap a
  // plan, plan after plan, made V8 run major GCs for it — handed back when the plan is done with: `release` below)
  const passMemo = takeScratch(Int8Array, W * H);
  const mates = w.commandos.filter((m) => m !== u && m.alive && !m.vehicle);
  // (`o.mateR` m, opt-in: how close he may pass a mate standing still — default 1.2; a solution whose men queue in a
  // 2 m cutting passes them at a body's width, the way the game's avoidance lets them by)
  const mateR = o.mateR ?? 1.2;
  const pass = (c) => {
    if (passMemo[c]) return passMemo[c] > 0;
    const x = cx(c), z = cz(c);
    let ok;
    if (mode === 'boat') ok = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].every(([a, b]) => boat.passableAt(x + a, z + b));
    else { const t = g.terrainAt(x, z); ok = g.walkableAt(x, z, walkOpt) && (o.wade || (t !== T.WATER && t !== T.SHALLOW) || onDeck(g, x, z)); }
    if (ok && axisRuns?.length && offAxis(x, z)) ok = false;
    if (ok) ok = !statics.some((e) => hypot2(e.x - x, e.z - z) < keep) && !(o.avoid || []).some(([ax, az, r]) => hypot2(ax - x, az - z) < r)
      && !(o.forbid || []).some((poly) => inPoly(poly, x, z)) // (`forbid`: polygons [[x, z], …] never entered, as driver.planSneak)
      && (mode === 'boat' || !mates.some((m) => hypot2(m.x - x, m.z - z) < mateR));
    passMemo[c] = ok ? 1 : -1;
    return ok;
  };
  const edgeMemo = new Map();
  const edge = (a, b) => {
    const key = a < b ? a * W * H + b : b * W * H + a;
    let ok = edgeMemo.get(key);
    if (ok !== undefined) return ok;
    const ax = cx(a), az = cz(a), bx = cx(b), bz = cz(b), n = Math.ceil(hypot2(bx - ax, bz - az) / 0.25);
    if (mode === 'boat') { ok = boat.straightReach(bx, bz, ax, az) >= hypot2(bx - ax, bz - az) - 0.05; edgeMemo.set(key, ok); return ok; }
    let pk = -1;
    ok = true;
    for (let s = 0; s <= n && ok; s++) {
      const x = ax + ((bx - ax) * s) / n, z = az + ((bz - az) * s) / n, i = Math.floor(x / g.cell), j = Math.floor(z / g.cell);
      if (!g.isWalkable(i, j, walkOpt)) { ok = false; break; }
      const k = g.idx(i, j);
      if (pk >= 0 && k !== pk && !g.canStep(pk, k)) ok = false;
      pk = k;
    }
    edgeMemo.set(key, ok);
    return ok;
  };
  // (memos — the world stands still while he plans: a walker's predicted place per step, a post's cone per step, the
  // answer per (cell, step) as a byte; a point outside a cone's geometry is not seen by it, so canSee is asked only
  // inside one. The same answers as asking afresh, a fraction of the cost.)
  const wIdx = new Map(walkers.map((e, i) => [e, i])), qMemo = walkers.map(() => []), wheelMemo = walkers.map(() => []);
  const predAt = (e, k) => { const a = qMemo[wIdx.get(e)]; let q = a[k]; if (q === undefined) q = a[k] = predict(e, k * DT); return q; };
  const wheels = (e, k) => { const a = wheelMemo[wIdx.get(e)]; let r = a[k]; if (r === undefined) r = a[k] = wheeling(e, k * DT); return r; };
  // (`o.subSteps` n, opt-in: a post's cone is also tried n − 1 times between two steps — a fast sweep's band edge crosses
  // a spot in a tick or two, between the samples; k is then a fractional step; the cell itself only, not edgePad nearer)
  const SUB = Math.max(1, o.subSteps ?? 1);
  const sCones = statics.map(() => []);
  const sCone = (i, k) => { const a = sCones[i], j = Math.round(k * SUB); let c = a[j]; if (c === undefined) c = a[j] = coneAt(statics[i], now + k * DT); return c; };
  // (a post's cone widened by `coneMargin` — and by `postMargin` on top — once per post and step as sCone: the same
  // values as widening it again for every cell asked, no copy per cell)
  const sConesW = statics.map(() => []), sConesP = statics.map(() => []);
  const sConeW = (i, k) => {
    if (!o.coneMargin) return sCone(i, k);
    const a = sConesW[i], j = Math.round(k * SUB); let c = a[j]; if (c === undefined) c = a[j] = inflateCone(sCone(i, k), o.coneMargin); return c;
  };
  const sConeP = (i, k) => { const a = sConesP[i], j = Math.round(k * SUB); let c = a[j]; if (c === undefined) c = a[j] = inflateCone(sConeW(i, k), o.postMargin); return c; };
  // (a cell's target dummy, once per cell: on foot it does not depend on who looks — dummyFor — and the world stands
  // still while he plans; a boat's is its hull edge nearest each viewer)
  const cDummy = mode === 'boat' ? null : new Array(W * H);
  // (`o.spread` m, opt-in: the man the plan puts in a cell may stand up to this far from its centre — the game keeps a man
  // off a wall or a drop by half a metre, so a move ordered to a centre on a cell's corner by one ends that far on, and a
  // walk between centres strays as far — so a cell is seen when its centre or any of the four points that far along the
  // axes is: in e08 a wait planned in the shadow of a corner by the Gestapo chief's door stood the man 0.45 m on, in his
  // sight. The four points' dummies are made once per cell, as the centre's.)
  const spread = mode === 'boat' ? 0 : (o.spread ?? 0), sDummy = spread ? new Array(W * H * 4) : null;
  const SPREAD = [[spread, 0], [-spread, 0], [0, spread], [0, -spread]];
  // (a point he cannot stand on — in a wall, down a drop: another level — is none he is at: null)
  const spreadDummy = (c, p) => {
    const kk = c * 4 + p;
    let d = sDummy[kk];
    if (d !== undefined) return d;
    const x = cx(c) + SPREAD[p][0], z = cz(c) + SPREAD[p][1];
    d = g.walkableAt(x, z, walkOpt) && Math.abs(g.elevAt(x, z) - g.elevAt(cx(c), cz(c))) < 1 ? dummyOf(x, z) : null;
    return (sDummy[kk] = d);
  };
  // (each walker's ghosts read his fields through his mirror — ghost.mjs: never through him — refreshed once a plan)
  const wMirror = walkers.map(mirrorOf);
  // (walkerViews of walker wi at step kk — heading r·45° when r ≥ 0, as the wheeling check tries it — read into the
  // plan's ViewTable once: its offset per walker and (step, heading))
  const VT = walkers.length ? new ViewTable() : null, vOff = walkers.map(() => new Map());
  const viewSees = (wi, kk, r, d, cm) => {
    const M = vOff[wi], key = kk * 9 + r + 1;
    let off = M.get(key);
    if (off === undefined) {
      const e = walkers[wi], q = predAt(e, kk);
      M.set(key, off = VT.add(walkerViews(e, r < 0 ? q : { ...q, heading: (r * Math.PI) / 4 }, w, now + kk * DT, wMirror[wi])));
    }
    return VT.sees(wMirror[wi], off, d, w, cm);
  };
  // (the answer per (cell, step) memoised — stepMemo: two bits a step, a window of steps asked a word at a time)
  const KS = HS + 256;
  // (which posts can reach a cell at all — the same test as below, `dd > far + 1 + hull`, once per cell instead of once
  // per cell and step: the posts stand still while he plans — and, per walker and block of 32 steps, the box his
  // predicted places keep to: a cell beyond his reach of that box is out of his reach at every step of the block)
  const hullR = mode === 'boat' ? HULL : 0, sCand = new Array(W * H);
  const statCand = (c) => {
    let L = sCand[c];
    if (L) return L;
    const x = cx(c), z = cz(c);
    L = [];
    for (let i = 0; i < statics.length; i++) { const e = statics[i], far = e.vision?.far ?? 36; if (!(hypot2(e.x - x, e.z - z) > far + 1 + hullR)) L.push(i); }
    return (sCand[c] = L);
  };
  const BLK = 32, wBox = walkers.map(() => []);
  const wReach = walkers.map((e) => (e.vision?.far ?? 36) + walkerPad + 3 + hullR + 1e-6);
  const boxOf = (wi, b) => {
    let B = wBox[wi][b];
    if (B) return B;
    const e = walkers[wi];
    B = [Infinity, -Infinity, Infinity, -Infinity];
    for (let kk = b * BLK; kk < (b + 1) * BLK; kk++) { const q = predAt(e, kk); if (!(q.x >= B[0])) B[0] = q.x; if (!(q.x <= B[1])) B[1] = q.x; if (!(q.z >= B[2])) B[2] = q.z; if (!(q.z <= B[3])) B[3] = q.z; }
    return (wBox[wi][b] = B);
  };
  /** Can walker `wi` reach cell (x, z) at step kk? (false: the look there is skipped below) */
  const walkerNearAt = (wi, kk, x, z) => {
    const R = wReach[wi], B = boxOf(wi, Math.floor(kk / BLK));
    return !(x < B[0] - R || x > B[1] + R || z < B[2] - R || z > B[3] + R);
  };
  let work = 0; // (cells × steps worked out afresh since the last yield: a slice is so many of them, not so many states)
  // (the walkers' verdict per (cell, step): seen() asks it at k and at k + each walkerSlack offset, the same look up to
  // three times — once each now; a step past the table is asked afresh)
  const KSW = KS + Math.max(0, ...walkerSlack), wsMemo = walkers.length ? takeScratch(Uint8Array, W * H * KSW) : null;
  const walkersSee = (c, kk, x, z, hull) => {
    const key = kk < KSW ? c * KSW + kk : -1, m = key >= 0 ? wsMemo[key] : 0;
    if (m) return m === 2;
    let s = false;
    walk: for (let wi = 0; wi < walkers.length; wi++) {
      const e = walkers[wi];
      if (!walkerNearAt(wi, kk, x, z)) continue; // (out of his reach at this step)
      const q = predAt(e, kk), dd = hypot2(q.x - x, q.z - z), far = e.vision?.far ?? 36;
      if (dd > far + walkerPad + 3 + hull) continue;
      const d = cDummy ? (cDummy[c] ??= dummyOf(x, z)) : dummyFor(w, mode, x, z, q.x, q.z);
      // (`o.keepFrom`: {tag: r} — never within r m of these men, whichever way they face: a patrol file whose men
      // fall out of step and swing round at its turns is not predicted well enough to slip past its cones)
      if (dd < keepWalker || (o.keepFrom?.[e.tag] && dd < o.keepFrom[e.tag]) || viewSees(wi, kk, -1, d, o.coneMargin)) { s = true; break walk; }
      if (wheels(e, kk) && [0, 1, 2, 3, 4, 5, 6, 7].some((r) => viewSees(wi, kk, r, d, o.coneMargin))) { s = true; break walk; }
      const near = e.vision?.near ?? far / 2, sq = e.squad?.id != null && mode === 'boat' ? 2 : 0;
      const pad = (walkerPad ? walkerPad + sq : 0) || (mode === 'crawl' && dd > near - 3 && dd < near + crawlPad + 0.5 ? crawlPad : 0);
      if (pad > 0 && dd > pad) {
        const f = pad / dd, d2 = dummyOf(x + (q.x - x) * f, z + (q.z - z) * f);
        if (viewSees(wi, kk, -1, d2, null)) { s = true; break walk; }
      }
    }
    if (!s && spread) {
      spreadWalk: for (let wi = 0; wi < walkers.length; wi++) {
        const e = walkers[wi];
        if (!walkerNearAt(wi, kk, x, z)) continue;
        const q = predAt(e, kk), dd = hypot2(q.x - x, q.z - z), far = e.vision?.far ?? 36;
        if (dd > far + walkerPad + 3 + hull + spread) continue;
        for (let p = 0; p < 4; p++) {
          const d = spreadDummy(c, p);
          if (!d) continue;
          if (viewSees(wi, kk, -1, d, o.coneMargin) || (wheels(e, kk) && [0, 1, 2, 3, 4, 5, 6, 7].some((r) => viewSees(wi, kk, r, d, o.coneMargin)))) { s = true; break spreadWalk; }
        }
      }
    }
    if (key >= 0) wsMemo[key] = s ? 2 : 1;
    return s;
  };
  const fresh = (c, k) => {
    work++;
    const x = cx(c), z = cz(c), hull = mode === 'boat' ? HULL : 0, dc = cDummy ? (cDummy[c] ??= dummyOf(x, z)) : null;
    let s = false;
    for (const i of statCand(c)) {
      if (s) break;
      const e = statics[i];
      const dd = hypot2(e.x - x, e.z - z), far = e.vision?.far ?? 36, near = e.vision?.near ?? far / 2;
      for (let sub = 0; sub < SUB; sub++) {
        const ks = k + sub / SUB;
        const cone = sConeW(i, ks), d = dc ?? dummyFor(w, mode, x, z, e.x, e.z);
        // (`o.postMargin` [deg, m], opt-in: posts' cones only widened, for the cell itself — he is between two cell
        // centres as he moves on, a fraction of a metre aside)
        const pc = o.postMargin ? sConeP(i, ks) : cone;
        if (pointInCone(pc, d.x, d.z) && canSee(e, d, w, { cone: pc }) !== 'none') { s = true; break; }
        // at the edge of the band that matters the unit's own path may wander a little: the cell `edgePad` m nearer too
        const bandEdge = mode === 'crawl' ? near : far;
        if (sub === 0 && dd > bandEdge - edgePad && dd < bandEdge + edgePad) {
          const f = edgePad / dd, d2 = dummyOf(x + (e.x - x) * f, z + (e.z - z) * f);
          if (pointInCone(cone, d2.x, d2.z) && canSee(e, d2, w, { cone }) !== 'none') { s = true; break; }
        }
      }
    }
    if (!s && spread) {
      spreadPost: for (const i of statCand(c)) {
        const e = statics[i];
        for (let sub = 0; sub < SUB; sub++) {
          const ks = k + sub / SUB, pc = o.postMargin ? sConeP(i, ks) : sConeW(i, ks);
          for (let p = 0; p < 4; p++) {
            const d = spreadDummy(c, p);
            if (d && pointInCone(pc, d.x, d.z) && canSee(e, d, w, { cone: pc }) !== 'none') { s = true; break spreadPost; }
          }
        }
      }
    }
    if (!s && wsMemo) for (const dk of walkerSlack) if (walkersSee(c, Math.max(0, k + dk), x, z, hull)) { s = true; break; }
    return s;
  };
  const { seen, clear, sBits, eBits } = stepMemo(W * H, KS, fresh, takeScratch);
  const s0 = cellOf(ux, uz);
  let s1 = cellOf(tx, tz);
  if (s0 < 0 || s1 < 0) throw new Error(`planSneak: (${tx},${tz}) outside the box`);
  if (!pass(s1)) { // (a boat's landing click on the bank: the nearest cell it can lie in)
    let best = -1, bd = 2.6;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const c = s1 + dj * W + di, d = hypot2(di, dj);
      if (c >= 0 && c < W * H && d < bd && pass(c)) { bd = d; best = c; }
    }
    if (best >= 0) { s1 = best; tx = cx(best); tz = cz(best); }
  }
  passMemo[s0] = 1; passMemo[s1] = 1;
  // (the heuristic per cell, once: the same quotient every push)
  const hMemo = o.shelter ? null : takeScratch(Float64Array, W * H, NaN);
  const hfun = o.shelter ? () => 0 : (c) => { let v = hMemo[c]; if (v !== v) v = hMemo[c] = hypot2(cx(c) - tx, cz(c) - tz) / speed / DT; return v; };
  // (a cell's moves — the neighbours he may step to, in the order the search tries them: passable, both corners of a
  // diagonal passable, a walkable straight line — with their steps, worked out once per cell: the world stands still)
  const STEP1 = Math.max(1, Math.ceil(1 / speed / DT)), STEP2 = Math.max(1, Math.ceil(Math.SQRT2 / speed / DT)), movesOf = new Array(W * H);
  const moves = (c) => {
    let M = movesOf[c];
    if (M) return M;
    M = [];
    const i = c % W, j = Math.floor(c / W);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nc = nj * W + ni;
      if (!pass(nc)) continue;
      if (di && dj && (!pass(j * W + ni) || !pass(nj * W + i))) continue;
      if (!edge(c, nc)) continue;
      M.push(nc, di && dj ? STEP2 : STEP1);
    }
    return (movesOf[c] = M);
  };
  // (the open list and the reached states in typed arrays, reused plan after plan — state-heap.mjs: no [f, c, k] array
  // per push, no Map and Set of tens of thousands of entries to outlive the young generation; given back at every return)
  const heap = takeHeap(), prev = takeSet();
  // (the plan's tables: given back by `release` — at once when no plan comes out, else once the caller is done with
  // the plan's ctx, which reads them: sneak0 after its dash compile; a plan nobody releases leaves them to the GC)
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    giveScratch(passMemo); giveScratch(wsMemo); giveScratch(sBits); giveScratch(eBits); giveScratch(hMemo); VT?.release();
  };
  const give = () => { giveHeap(heap); giveSet(prev); };
  const push = (f, c, k, from) => {
    const key = c * (HS + 256) + k;
    if (prev.has(key)) return; prev.set(key, from);
    heap.push(f, c, k);
  };
  const k0 = o.startDelay ? Math.round(o.startDelay / DT) : 0, holdK = Math.round((o.hold ?? 3) / DT);
  // (no goal state can ever be accepted — every cell he may stop at stays watched within every `hold` window up to the
  // last step a search can reach: it would only grind to its cap and fail. The same null, now: driver.mjs goalReachable)
  // (with `o.goalOk`, a stay counts only from a step the search would accept: the same test the search ends on)
  const okAt = o.goalOk ? (c, k) => o.goalOk(cx(c), cz(c), now + k * DT) : null;
  if (!o.shelter && !(yield* goalReachableGen({ s1, tx, tz, W, H, x0, z0, cx, cz, k0, holdK, seen, raft: mode === 'boat', kMax: Math.max(k0, HS - 1 + Math.max(1, Math.ceil(Math.SQRT2 / speed / DT))), ok: okAt }))) {
    if (o.why) o.why.push(`goal (${tx},${tz}) never unseen for ${(holdK * DT).toFixed(1)} s within the horizon`);
    if (o.stats) { o.stats.expanded = 0; o.stats.capped = false; }
    __verify?.(D, tx, tz, o, null, performance.now() - t0v);
    give(); release();
    return null;
  }
  push(k0 + hfun(s0), s0, k0, -1);
  let found = null, n = 0;
  const maxN = o.maxExpand ?? 300000;
  while (heap.length && n < maxN) {
    heap.pop();
    const c = heap.topC, k = heap.topK;
    const key = c * (HS + 256) + k;
    if (prev.isDone(key)) continue;
    prev.markDone(key); n++;
    // (each state asks seen() of its neighbours, and fresh cells × steps cost more: a slice stays within PLAN_SLICE_MS)
    if ((n & 15) === 0 || work >= 16) { work = 0; yield; }
    const atGoal = o.shelter || c === s1 || (mode !== 'boat' && hypot2(cx(c) - tx, cz(c) - tz) <= 0.55);
    if (atGoal && clear(c, k, k + holdK) && (!o.goalOk || o.goalOk(cx(c), cz(c), now + k * DT))) { found = [c, k]; break; }
    if (k >= HS) continue;
    if (clear(c, k + 1 - ma, k + 1 + mb)) push(k + 1 + hfun(c), c, k + 1, key);
    // (his moves from this cell in their order, and the cell kept clear while he leaves it, once per step count)
    const M = moves(c), first = c === s0 && k === k0;
    let src1, src2;
    for (let mi = 0; mi < M.length; mi += 2) {
      const nc = M[mi], steps = M[mi + 1];
      if (!first && !(steps === STEP1 ? (src1 ??= clear(c, k - ma, k + steps)) : (src2 ??= clear(c, k - ma, k + steps)))) { if (work >= 16) { work = 0; yield; } continue; }
      if (!clear(nc, k - ma, k + steps + mb)) { if (work >= 16) { work = 0; yield; } continue; }
      push(k + steps + hfun(nc), nc, k + steps, key);
      if (work >= 16) { work = 0; yield; }
    }
  }
  // (`o.stats`, opt-in: how the search went — states expanded, and whether it ran to its cap without a way: the
  // costly kind of failure, seconds of planning, that a caller waiting for a gap may look again for less often)
  if (o.stats) { o.stats.expanded = n; o.stats.capped = !found && n >= maxN; }
  if (!found) {
    if (o.why) { let bc = s0, bd = Infinity; for (const key of prev.doneKeys()) { const c = Math.floor(key / (HS + 256)), d = hypot2(cx(c) - tx, cz(c) - tz); if (d < bd) { bd = d; bc = c; } } o.why.push(`closest (${cx(bc)},${cz(bc)}) ${bd.toFixed(1)} m, ${n} expanded`); }
    give(); release();
    __verify?.(D, tx, tz, o, null, performance.now() - t0v);
    return null;
  }
  const out = [];
  for (let key = found[0] * (HS + 256) + found[1]; key >= 0; key = prev.get(key)) {
    const c = Math.floor(key / (HS + 256)), k = key % (HS + 256);
    out.push([cx(c), cz(c), now + k * DT]);
  }
  give();
  out.reverse();
  out[0][0] = ux; out[0][1] = uz;
  if (!o.shelter) { out[out.length - 1][0] = tx; out[out.length - 1][1] = tz; }
  // (what the dash compiler re-checks a straighter, quicker way with: the same memoised cones, cells and margins)
  Object.defineProperty(out, 'ctx', { value: { seen, pass, cellOf, DT, now, ma, mb, holdK, KS, mode, goalOk: o.goalOk || null, release }, enumerable: false });
  __verify?.(D, tx, tz, o, out, performance.now() - t0v);
  return out;
}

/** sneak: how long the same click may leave him where he lies before he tries one beside it (unstick) */
const STALL_SEC = 20;
/**
 * sneak's way out of a stall (see there): the spots 0.5 / 1 m round the click (cx, cz) that leaves him lying where he is,
 * nearest first, that the game's own order walks him to (Unit.planFrom: its path ends there) a good half metre nearer
 * (gx, gz), with nobody seeing him on that path as he goes and lies there 2 s (routeClear); clicked, and walked out.
 * @returns {Promise<boolean>} a click given
 */
async function unstick(D, u, o, mode, cx, cz, gx, gz, go, stopped) {
  const w = D.world, d0 = hypot2(u.x - gx, u.z - gz), cands = [];
  for (const r of [0.5, 1.0]) for (let k = 0; k < 8; k++) cands.push([cx + r * Math.cos((k * Math.PI) / 4), cz + r * Math.sin((k * Math.PI) / 4)]);
  cands.sort((a, b) => hypot2(a[0] - cx, a[1] - cz) - hypot2(b[0] - cx, b[1] - cz) || hypot2(a[0] - gx, a[1] - gz) - hypot2(b[0] - gx, b[1] - gz));
  for (const [x, z] of cands) {
    if (!w.grid.walkableAt(x, z)) continue;
    const p = u.planFrom?.(u.x, u.z, x, z);
    const end = p?.[p.length - 1];
    if (!end || p.length < 2 || hypot2(end.x - x, end.z - z) > 0.6 || hypot2(end.x - gx, end.z - gz) > d0 - 0.5) continue;
    const pts = p.slice(1).map((q) => [q.x, q.z]);
    const g = routeClearGen(D, pts, { mode, from: [u.x, u.z], slack: 0.5, hold: 2, except: o.except, keepWalker: o.keepWalker ?? 4 });
    if (!(await (D.runSliced ? D.runSliced(g) : Promise.resolve(routeClear(D, pts, { mode, from: [u.x, u.z], slack: 0.5, hold: 2, except: o.except, keepWalker: o.keepWalker ?? 4 }))))) continue;
    D.log?.(`WARN sneak ${o.label || ''}: the click (${cx.toFixed(1)},${cz.toFixed(1)}) leaves him lying at (${u.x.toFixed(2)},${u.z.toFixed(2)}): (${x.toFixed(1)},${z.toFixed(1)}) instead`);
    try { go(x, z); } catch { continue; }
    for (let n = 0; n < 1800 && !stopped(); n++) await D.wait(D.dt);
    return true;
  }
  return false;
}

/**
 * D.wait(sec) told to video mode as a wait (`label`: AUTO runs it fast under a "⏩ waiting" tag — D.wait tells it only
 * from 2 s): the same number of ticks, round(sec / dt).
 */
export async function waitTold(D, sec, label) {
  // (by the clock, not by the condition's calls: a solution may try its waits' conditions less often than every tick —
  // M21 every tenth of a second — and a count of calls then ran six times too long, past the wait's own timeout)
  const end = D.t + Math.round(sec / D.dt) * D.dt - 1e-6;
  await D.until(() => D.t >= end, sec + 1, label);
}

/**
 * Go to (tx, tz) on a planSneak plan, like a player timing each dash: wait where the plan waits, click each straight
 * run of cells at its planned moment, and plan again from where he is whenever he falls behind. mode as planSneak
 * ('boat' rows the boat: the order goes to the Marine at the oars).
 */
/** (debug: SNEAK_PLAN=<regex> logs each plan a sneak whose label matches walks, as it sets off) */
const SNEAK_PLAN = globalThis.process?.env?.SNEAK_PLAN ? new RegExp(globalThis.process.env.SNEAK_PLAN) : null;
export async function sneak(D, tx, tz, o = {}) {
  const ctx = globalThis.__trailCtx; // (tools/solutions/trail-rec.mjs: which helper gave an order)
  ctx?.push('sneak');
  try { return await sneak0(D, tx, tz, o); } finally { ctx?.pop(); }
}
async function sneak0(D, tx, tz, o) {
  const w = D.world, mode = o.mode || 'boat', boat = mode === 'boat' ? (o.boat || teamBoat(w)) : null, u = boat || D.c(o.role);
  const tol = o.tol ?? (mode === 'boat' ? 0.9 : 0.4), slack = o.slack ?? (mode === 'boat' ? 0.8 : 0.5), t0 = D.t, maxWait = o.maxWait ?? 400;
  if (mode === 'crawl') await D.stance(o.role, 'crawl');
  if (mode === 'walk') await D.stance(o.role, 'stand');
  const who = mode === 'boat' ? 'diver' : o.role;
  const go = (x, z) => D.order(who, { type: 'move', x, z });
  const stopped = () => mode === 'boat' ? (boat.speed || 0) < 0.1 && !boat.goal : !u.path && !u.isMoving;
  let plans = 0, fails = 0, gx = tx, gz = tz, noted = false, stall = null, stallSeg = null;
  try {
    while (hypot2(u.x - gx, u.z - gz) > tol) {
      if (D.t - t0 > maxWait) {
        const why = []; planSneak(D, tx, tz, { ...o, why })?.ctx.release();
        throw new Error(`sneak ${o.label || ''} → (${tx},${tz}): no way after ${maxWait}s, at (${u.x.toFixed(1)},${u.z.toFixed(1)}) [${why.join(' ')}]`);
      }
      if (!stopped()) { await D.wait(D.dt); continue; }
      const plan = await planSneakAsync(D, tx, tz, o);
      plans++;
      if (!plan) {
        if (o.noWait) return false;
        const sb = o.shelterBox ?? 6, sh = o.shelterHorizon ?? 30;
        let here = await planSneakAsync(D, u.x, u.z, { ...o, shelter: true, hold: o.shelterHold ?? 8, box: sb, horizon: sh, maxExpand: 60000 });
        // (`w.sneakFlee`, opt-in: no shelter near him and where he lies seen within seconds — a patrol coming his way — then
        // one twice as far, held for less long, rather than lying on: in the game Patrol 57 walked onto a man who had
        // nowhere left to go)
        let fled = null;
        if (!here && w.sneakFlee && !(await (D.runSliced ? D.runSliced(routeClearGen(D, [], { mode, from: [u.x, u.z], hold: 4, slack: 0.3 })) : routeClear(D, [], { mode, from: [u.x, u.z], hold: 4, slack: 0.3 })))) {
          fled = { box: sb * 2, hold: 3 };
          here = await planSneakAsync(D, u.x, u.z, { ...o, shelter: true, hold: fled.hold, box: fled.box, horizon: sh, maxExpand: 150000 });
        }
        here?.ctx.release(); // (only its last point is read: the plan's tables go back to the pool)
        if (here && here.length > 1) { await sneak(D, here[here.length - 1][0], here[here.length - 1][1], { ...o, hold: fled?.hold ?? o.shelterHold ?? 8, label: `${o.label || ''} (shelter)`, noWait: true, box: fled?.box ?? sb, horizon: sh }); fails = 0; }
        else await waitTold(D, o.retry ?? (here ? Math.min(0.5 + 0.25 * fails++, 2.5) : 0.5), `${o.label || 'a man'}: a gap in the cones`);
        continue;
      }
      fails = 0;
      [gx, gz] = plan[plan.length - 1];
      if (SNEAK_PLAN && SNEAK_PLAN.test(o.label || '')) D.log?.(`SNEAKPLAN ${D.t.toFixed(2)} ${o.label}: ${plan.filter((_, k) => k % 5 === 0 || k === plan.length - 1).map((p) => `(${p[0].toFixed(1)},${p[1].toFixed(1)})@${p[2].toFixed(1)}`).join(' ')}`);
      // on foot: the plan as the fewest straight legs he walks one after the other at his own pace, halting only where
      // he must wait for a gap in the cones (dash.mjs; user 2026-10-15: "making it more straight and decisive")
      // (opt-in per solution: D.straightDashes, or o.straight)
      const legs = mode !== 'boat' && (o.straight ?? D.straightDashes) && D._walkLegs ? await runDash(D, compileDashGen(plan, { speed: u.speed, route: routeFor(u), pad: (o.straight ?? D.straightDashes)?.pad })) : null;
      plan.ctx.release(); // (the dash compiled — or none: nothing reads the plan's memos again; its tables go back to the pool)
      if (legs) {
        const r = await D._walkLegs(legs, { role: o.role, u, tol, slack, label: o.label });
        if (r === 'done' && !legs.partial) break;
        if (r === 'done') continue; // (the legs end short of the goal: plan again from there)
        if (hypot2(u.x - gx, u.z - gz) < 0.9 && stopped() && plans > 3) break;
        try { D.order(who, { type: 'stop' }); } catch { /* already still */ }
        continue;
      }
      const segs = [];
      let a = 0;
      while (a < plan.length - 1) {
        const [ax, az, at] = plan[a];
        if (hypot2(plan[a + 1][0] - ax, plan[a + 1][1] - az) < 1e-6) {
          let b = a + 1; while (b < plan.length - 1 && hypot2(plan[b + 1][0] - ax, plan[b + 1][1] - az) < 1e-6) b++;
          segs.push({ wait: true, until: plan[b][2] }); a = b; continue;
        }
        const dx = Math.sign(plan[a + 1][0] - ax), dz = Math.sign(plan[a + 1][1] - az);
        let b = a + 1;
        while (b < plan.length - 1 && b - a < (o.run ?? 4)) {
          const [bx, bz] = plan[b], [nx, nz] = plan[b + 1];
          if (hypot2(nx - bx, nz - bz) < 1e-6 || Math.sign(nx - bx) !== dx || Math.sign(nz - bz) !== dz) break;
          b++;
        }
        segs.push({ x: plan[b][0], z: plan[b][1], start: at, end: plan[b][2] });
        a = b;
      }
      let late = false;
      const p0x = u.x, p0z = u.z;
      for (const s of segs) {
        if (s.wait) {
          // (lying or standing still for a gap in the cones: told to video mode as a wait — AUTO runs it fast under a
          // "⏩ waiting" tag, as it does the straight dashes' waits (D._walkLegs) — the same ticks either way)
          // (`w.sneakRecheck` s, opt-in: a long wait is looked at again that often — the walkers as they walk now, not as
          // they were foreseen when he planned (in the game a patrol's way round a wagon came onto a man waiting): seen
          // there before the wait is out, he plans afresh)
          const re = w.sneakRecheck;
          let stale = false;
          while (D.t < s.until - 1e-6) {
            const stop = re ? Math.min(s.until, D.t + re) : s.until;
            if (stop - D.t >= 0.5) await D.until(() => D.t >= stop - 1e-6, stop - D.t + 1, `${o.label || 'a man'}: a gap in the cones`);
            else while (D.t < stop - 1e-6) await D.wait(D.dt);
            if (re && s.until - D.t > 0.3) {
              const hold = s.until - D.t + 1;
              const ok = await (D.runSliced ? D.runSliced(routeClearGen(D, [], { mode, from: [u.x, u.z], hold, slack: 0.3, except: o.except })) : routeClear(D, [], { mode, from: [u.x, u.z], hold, slack: 0.3, except: o.except }));
              if (!ok) { stale = true; break; }
            }
          }
          if (stale) { late = true; break; }
          continue;
        }
        if (s.start - D.t >= 0.5) await D.until(() => D.t >= s.start - 1e-6, s.start - D.t + 1, `${o.label || 'a man'}: a gap in the cones`);
        else while (D.t < s.start - 1e-6) await D.wait(D.dt);
        try { go(s.x, s.z); } catch {
          let ok = false;
          for (const q of segs.slice(segs.indexOf(s) + 1)) { if (q.wait || ok) continue; try { go(q.x, q.z); ok = true; } catch { /* next */ } }
          if (!ok && mode === 'boat') {
            const h = boat.heading;
            for (const dd of [-1.6, 1.6]) { if (ok) break; try { go(boat.x + Math.cos(h) * dd, boat.z + Math.sin(h) * dd); ok = true; } catch { /* other way */ } }
          }
          await D.wait(D.dt);
          if (ok) { for (let n = 0; n < 90 && !stopped(); n++) await D.wait(D.dt); }
          late = true; break;
        }
        const ts = D.t;
        while (hypot2(u.x - s.x, u.z - s.z) > tol && D.t < s.end + slack + 1) {
          await D.wait(D.dt);
          if (D.t > ts + 0.5 && stopped() && hypot2(u.x - s.x, u.z - s.z) > tol) break;
        }
        const f = D.failed(); if (f) throw new Error(`FAILED sneaking ${o.label || ''}: ${f}`);
        if (D.t > s.end + slack || hypot2(u.x - s.x, u.z - s.z) > tol) { late = true; stallSeg = s; break; }
      }
      // (a plan whose legs got him nowhere — a cell the game will not take him to, by a parked hull — is planned again
      // until the guards' places give another: he lies still meanwhile, a wait for video mode; no tick changes)
      const still = hypot2(u.x - p0x, u.z - p0z) < 0.2;
      if (late && still) { D.waitNote?.(`${o.label || 'a man'}: a gap in the cones`); noted = true; } // (again: an until in between said null)
      else if (noted) { D.waitNote?.(null); noted = false; }
      // (`o.unstick`, opt-in: the same click that leaves him where he lies, plan after plan, for STALL_SEC: a cell the
      // game will not take a crawler to from the spot where he lies — a parked hull's corner beside the line: the order's
      // body-clearance plan ends where he is — while nothing moves that would give another plan; he clicks a spot by it
      // the game does walk him to, unseen on the way, as a player does. E04's GB a few centimetres off his usual spot
      // behind lorry_b: lying still 400 s by it. Never sooner than STALL_SEC. Opt-in: on by default it also took M11's
      // Sapper and E07's Spy (Easy) off stalls their runs wait out, and changed those runs)
      if (o.unstick && late && still && mode !== 'boat' && stallSeg && !stallSeg.wait) {
        if (!stall || hypot2(u.x - stall.x, u.z - stall.z) > 0.05 || hypot2(stallSeg.x - stall.sx, stallSeg.z - stall.sz) > 0.3) stall = { x: u.x, z: u.z, sx: stallSeg.x, sz: stallSeg.z, t: D.t };
        else if (D.t - stall.t >= STALL_SEC && stopped()) {
          const ok = await unstick(D, u, o, mode, stall.sx, stall.sz, gx, gz, go, stopped);
          stall = null;
          if (ok) continue;
        }
      } else if (!late || !still) stall = null;
      if (!late) break;
      if (hypot2(u.x - gx, u.z - gz) < 0.9 && stopped() && plans > 3) break;
      try { D.order(who, { type: 'stop' }); } catch { /* already still */ }
    }
    return true;
  } finally { if (noted) D.waitNote?.(null); }
}
