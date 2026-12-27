/**
 * LIGHTS OUT mission 8 "Lights Out" (docs/expansion/e08.md): a full stealth solution, played only with player orders.
 * Driver API: tools/solutions/driver.mjs; sneaking helpers: tools/solutions/sneak.mjs. Walkthrough: e08.walkthrough.mjs;
 * GPU test: tests/e08-solution.test.mjs (Hard and Easy).
 *
 * The bluff (y 8) and the harbour (y 0) cannot see each other (the roof rule: more than 2 m apart), so every stage
 * works one level at a time; the shore path's cutting, the cliff stair and the road ramp are the only ways between
 * them, and a man half-way down any of them is out of sight of both.
 */
import { clearFor, routeClear, routeClearGen, unwitnessed, bodySeen, predict, walking, viewersOf, dummyAt, sneak as sneakPlan, planSneakAsync, waitTold } from './sneak.mjs';
import { canSee, coneAt, pointInCone } from '../../src/ai/perception.js';
import { CONFIG } from '../../src/config.js';
import { CLIFF_STAIR, FLYING_BOAT } from '../../src/missions/scripts/e08-layout.js';

const DBG = !!globalThis.process?.env?.E08DBG;
/** (debug: E08PLAN=<regex> prints each shelterOut plan whose label matches, as it is taken) */
const PLANDBG = globalThis.process?.env?.E08PLAN ? new RegExp(globalThis.process.env.E08PLAN) : null;
let dbgN = 0;
function dbg(D, why, label) { if (DBG && dbgN++ % 120 === 0) D.log(`DBG ${D.t.toFixed(1)} ${label}: [${why.join(' ')}]`); return false; }

/** The flak drum's crew (o4) and, on Hard, its gun commander, in the order no survivor sees a man fall: fk3 (whom
 * nobody faces), fk1, fk2, then the commander (he faces south, away from all of them). */
const FLAK_CREW = ['fk3', 'fk1', 'fk2', 'fkg'];
/** The shore path: its foot on the beach, a spot in its cutting out of sight of both levels (below y 5.9: the roof
 * rule), the climb to its top, its top on the bluff. */
const PATH_FOOT = [8, 95.2], PATH_HIDE = [8, 83], PATH_CLIMB = [[8, 80], [8, 78], [8, 76.4]], PATH_TOP = [8, 75.2];
/** Where the men wait in the cutting (y 2.5–5.4: out of sight of both levels), along its west side so that another can
 * pass them on its east side. Step in one cell at the second and third
 * stops, where the rocks narrow the usable ledge. Front to back. */
const CUT = [[7.15, 81.2], [7.65, 82.6], [7.65, 84.0], [7.15, 85.4], [7.15, 86.8], [7.15, 88.2]];
/** Where the nose sentry's body is laid, in the cutting below the bluff's line of sight (y < 6). */
const OB1_STASH = [8.6, 80.4];

/**
 * sneak.mjs `sneak` with the walkers' timing slack sized in seconds, not planner steps: each walker is also tried where
 * he will be WALKER_SLACK s earlier and later than predicted (a guard halts a stride short of his waypoint, or sets off
 * a moment early: the planner's default ±5 steps is ±0.5 s on a 0.1 s plan, too little for that).
 */
const WALKER_SLACK = 1.2;
/**
 * (tried every WALKER_SLACK_STEP s between, not only at both ends: a walker setting off from a halt turns his whole
 * body to his next leg in well under a second, his eyes sweeping everything between (sneakTurns, ± 0.4 s), and a
 * turn foreseen up to 1.2 s off is then judged at every moment it may come. Tried only 1.2 s early and late, a cell's
 * verdict had single-step holes in such a turn: on Easy the bluff's walker, halted a stride short of the south end of
 * his beat, sets off back north 0.4 s before his foreseen moment, and the plan judged a cell on the shore path's climb
 * clear for a step inside his turn.)
 */
const WALKER_SLACK_STEP = 0.2;
const walkerSlackSteps = (dt) => {
  const k = Math.round(WALKER_SLACK / dt), s = Math.max(1, Math.round(WALKER_SLACK_STEP / dt)), out = [0];
  for (let j = s; j < k; j += s) out.push(-j, j);
  out.push(-k, k);
  return out;
};
/** (and a mate standing still is passed at a body's width, not 1.2 m off: the shore path's cutting is 2 m wide, and the
 * men waiting in it stand to its west side while another goes by) */
/** (and a man lying stunned or cuffed where he was put down is a cell nobody plans to step on: the game's own avoidance
 * walks round him as round a man standing — entities/avoidance.js `blocks`; his stance is still 'stand' — so a move onto
 * him halts short. C2: the Green Beret's way off the cliff stair began on the cell st1 lay in, and he stood stuck) */
const LYING_R = 0.6;
const lying = (D) => D.world.enemies.filter((e) => e.alive && !e.removed && e.ko && !e.carriedBy && e.state !== 'carried').map((e) => [e.x, e.z, LYING_R]);
/**
 * (and no move a plan orders may end within a body's width of one: the game's avoidance stops a man sent to a spot
 * within 0.9 m of a man standing there — the cuffed one counts, avoidance `blocks` — beside him at once (Unit
 * `claim`). G: the Sniper's first step down the road ramp from his place in its cutting was a cell 0.8 m from the
 * ramp's foot sentry laid there in E2; ordered there again and again, he stood 400 s. The way down keeps this far off.)
 */
const CUFFED_CLEAR = 1.0;
/**
 * (the ways down the road ramp past its foot and out along the mole: every cone widened 5° and 0.4 m and every cell
 * judged half a metre round its centre too, as the ways out of the shore path's cutting. Below the ramp's foot the
 * informer's line of sight into the cutting grazes the end of its east wall: on Hard, with jittered orders, the plan
 * walked the Sniper down the cells' centres at x 140.5 while the informer stood at the west end of his beat sweeping
 * his head — the sweep did not reach those centres; the game walked him down x 140.25, which it did. Seen for two
 * ticks, the informer walked to a guard and the barracks turned out.)
 */
const RAMP_FOOT_MARGINS = { coneMargin: [5, 0.4], spread: 0.5 };
/**
 * (the ways out to a take in the open — behind st1 at the stair's head, behind rp2 at the ramp's — with the posts' cones
 * reaching 0.8 m further and a degree wider: Easy with jittered orders, rp2's head at the south-west end of its sweep
 * caught the Green Beret for a tick at the very tip of its far band, 16 m out on his way behind him. Not the ramp foot's
 * 5°: rp2's sweep ends 5° short of the lane along the barracks wall, and that much shut it for good)
 */
const TAKE_MARGINS = { postMargin: [1, 0.8] };
const cuffedClear = (D) => D.world.enemies.filter((e) => e.alive && !e.removed && e.ko && !e.carriedBy && e.state !== 'carried').map((e) => [e.x, e.z, CUFFED_CLEAR]);
/**
 * The cliff stair's lower flight (from x ~90.25 down to its foot) lies in the S-boat deck watch's eye line: the rooftop
 * rule (ai/perception levelHides) no longer hides a man on it from her deck, and she sweeps the stair. A plan judges a
 * cell at its centre while the man walking it strays half a cell or more off it (the dash compile cuts the corners), so
 * a plan between two places up on the bluff (or the upper flight) keeps a cell clear of it — east of x 89 — while she
 * watches (Easy: a man waiting out the dogs half-way down the stair stepped onto the edge of her sight). A plan that
 * starts or ends below the bluff (the lower flight, the quay, the shore) is not held back. (Where it starts: its `from`
 * when it has one — a plan made from the top of a climb for when he gets there, while he still waits at its foot.)
 */
const LOWER_STAIR = [[89, 85.6], [97.8, 85.6], [97.8, 88.6], [89, 88.6]];
const belowBluff = (x, z) => z > 88.6 || (z > 85.6 && x >= 89);
const deckWatch = (D) => D.world.enemies.some((e) => e.tag === 'sb1' && e.alive && !e.removed && !e.ko);
const planOpts = (D, o, tx, tz) => {
  const u = D.c(o.role), at = o.from ? { x: o.from[0], z: o.from[1] } : u;
  const held = tx != null && u && deckWatch(D) && !belowBluff(tx, tz) && !belowBluff(at.x, at.z);
  return { mateR: 0.6, ...o, avoid: [...(o.avoid || []), ...lying(D)], forbid: [...(o.forbid || []), ...(held ? [LOWER_STAIR] : [])],
    walkerSlack: o.walkerSlack ?? walkerSlackSteps(o.dt ?? 0.2) };
};
function sneak(D, tx, tz, o = {}) { return sneakPlan(D, tx, tz, planOpts(D, o, tx, tz)); }
/**
 * A whole-way sneak (`noWait`) from a hidden spot: when the walk goes wrong half-way (a guard not where he was foreseen,
 * and no way on from there) the planner gives up wherever the man then stands; he walks straight back to the spot he
 * set off from, the way he came a moment ago, and waits there again — not out in the open. → false when he did not
 * get there.
 */
async function sneakOrBack(D, tx, tz, o) {
  const u = D.c(o.role), p0 = [u.x, u.z];
  const r = await sneak(D, tx, tz, o);
  if (r === false && Math.hypot(u.x - p0[0], u.z - p0[1]) > 0.6) {
    // (a man he put down himself may lie next to the spot: the game's avoidance halts him a step short of it, still
    // in the shelter he left — near enough)
    try { await D.go(o.role, p0[0], p0[1], { tol: 0.3 }); } catch (e) { if (D.failed() || Math.hypot(u.x - p0[0], u.z - p0[1]) > 2) throw e; }
  }
  return r;
}
/** The same options for a plan worked out without walking it (sneakWhole's and the takes' look ahead). */
function planAsync(D, tx, tz, o = {}) { return planSneakAsync(D, tx, tz, planOpts(D, o, tx, tz)); }

/** A player's hesitation before a click (the --jitter probe: 0–0.6 s before each D.go). */
const LAG = 0.6;
/**
 * Nobody sees `role` walk `pts` from where he stands, setting off at any moment within the next LAG s (a click's
 * hesitation), at about `speed` (the farther along, the less sure the timing: `rate` s per s), then stand at the last
 * point `hold` s.
 */
function wayClear(D, role, pts, { speed = 1.9, rate = 0.12, hold = 0, slack = 0.4, why = null, except = null, mode = 'walk', from = null, after = 0 } = {}) {
  const u = D.c(role);
  return routeClear(D, pts, { mode, from: from ?? [u.x, u.z], speed, delay: after + LAG / 2, slack: LAG / 2 + slack, slackRate: rate, hold, why, except });
}

const KO_ID = { greenberet: 'knockoutFist', driver: 'knockoutClub', spy: 'knockoutChloroform' };
/** The man as the guards see him standing (a blow, a stand-up). */
const bare = (u) => ({ x: u.x, z: u.z, y: u.y || 0, isLow: false, isVisibleToEnemies: true, alive: true, kind: 'commando' });
const alive = (e) => !!e && e.alive && !e.removed;

/** Does `e` have `man` in his cone now or over the next `ahead` s (his predicted beat or sweep)? */
function eyesOn(D, e, man, ahead = 1.2) {
  const w = D.world;
  for (let t = 0; t <= ahead + 1e-6; t += 0.2) {
    const q = walking(e) ? predict(e, t) : { x: e.x, z: e.z, heading: e.heading };
    const g = Object.create(e); g.x = q.x; g.z = q.z; g.heading = q.heading;
    if (canSee(g, man, w, { cone: coneAt(g, w.time + t) }) !== 'none') return true;
  }
  return false;
}

/**
 * `role` knocks `victim` out from behind once `ready()` holds, he is within `reach`, the victim's cone will not hold
 * him for `ahead` s, nobody else sees the blow, and the man down lies unseen for `quiet` s (`later`: men who will be
 * down by then). With `cuffer`, that man (the Green Beret or the Spy) cuffs him at once.
 */
async function knockOut(D, role, victim, { ready = () => true, reach = 2.6, ahead = 1.8, quiet = 20, later = [], maxSec = 300, cuffer = 'greenberet', label = '' } = {}) {
  const u = D.c(role), why = [];
  if (typeof victim === 'string') victim = D.get(victim);
  later = later.map((t) => (typeof t === 'string' ? D.get(t) : t)).filter(Boolean);
  await D.until(() => {
    why.length = 0;
    if (!ready()) return dbg(D, ['not ready'], `ko ${victim.tag}`);
    if (Math.hypot(victim.x - u.x, victim.z - u.z) > reach) return dbg(D, [`far ${Math.hypot(victim.x - u.x, victim.z - u.z).toFixed(1)}`], `ko ${victim.tag}`);
    const me = bare(u);
    if (eyesOn(D, victim, me, ahead)) return dbg(D, ['victim looks'], `ko ${victim.tag}`);
    if (!unwitnessed(D, victim, me, { ahead, strict: true, why })) return dbg(D, why, `ko ${victim.tag}`);
    const finders = quiet > 0 ? bodySeen(D, victim.x, victim.z, quiet, { except: [victim, ...later] }) : [];
    if (finders.length) return dbg(D, [`body seen by ${finders.join(',')}`], `ko ${victim.tag}`);
    return true;
  }, maxSec, `knock out ${victim.tag}${label ? ' ' + label : ''}`);
  D.ability(role, KO_ID[role], victim);
  await D.until(() => victim.ko === 'stunned' || !victim.alive || victim.brain?.state === 'COMBAT', 10, `${victim.tag} out cold`);
  if (victim.ko !== 'stunned') throw new Error(`${victim.tag} was not knocked out (${victim.brain?.state})`);
  await D.idle(role, 5);
  if (cuffer) await cuffMan(D, cuffer, victim);
}

/** `role` (the Green Beret or the Spy) cuffs the stunned `victim` (a suspicious act: unwitnessed). */
async function cuffMan(D, role, victim, { maxSec = 40 } = {}) {
  const u = D.c(role), why = [];
  if (typeof victim === 'string') victim = D.get(victim);
  await D.until(() => {
    why.length = 0;
    if (victim.ko !== 'stunned') throw new Error(`${victim.tag} no longer stunned (${victim.ko})`);
    if (Math.hypot(victim.x - u.x, victim.z - u.z) > 3.5) { if (!u.path && !u.isMoving) D.order(role, { type: 'move', x: victim.x, z: victim.z }); return false; }
    if (!unwitnessed(D, victim, bare(u), { ahead: 2.2, strict: true, why })) return dbg(D, why, `cuff ${victim.tag}`);
    return true;
  }, maxSec, `cuff ${victim.tag}`);
  D.ability(role, 'handcuff', victim);
  await D.until(() => victim.ko === 'bound', 8, `${victim.tag} cuffed`);
  await D.idle(role, 5);
}

/** `role` (GB or Spy) shoulders bound / dead `tag`, carries him along `pts` and puts him down at the last one, unseen. */
async function carryMan(D, role, tag, pts, { maxWait = 180, quiet = 600, label = '', pickOnly = false, tol = 0.5 } = {}) {
  const u = D.c(role), e = typeof tag === 'string' ? D.get(tag) : tag, why = [];
  const end = pts[pts.length - 1];
  await D.until(() => {
    why.length = 0;
    if (!clearFor(D, [[u.x, u.z], ...pts], 6, { mode: 'walk', why })) return dbg(D, why, `carry ${e.tag}`);
    const f = quiet > 0 ? bodySeen(D, end[0], end[1], quiet, { step: 1, except: [e] }) : [];
    if (f.length) return dbg(D, [`at the end seen by ${f.join(',')}`], `carry ${e.tag}`);
    return true;
  }, maxWait, `window to carry ${e.tag}${label ? ' ' + label : ''}`);
  await D.stance(role, 'stand');
  // (BCD §1.5: the first hand on a man who still has his pack takes the pack; the next one shoulders him)
  for (let k = 0; k < 3 && u.carrying !== e; k++) {
    D.ability(role, 'hand', e);
    await D.until(() => u.carrying === e || (!u.currentAction && !u.pendingAbility && !u.path && !u.isMoving && !((e.cigs ?? 0) > 0)), 10, `${role} at ${e.tag}`);
    await D.idle(role, 5);
  }
  if (u.carrying !== e) throw new Error(`${role} could not shoulder ${e.tag}`);
  if (pickOnly) return;
  // (`tol`: how near each point he must come — a man put down 0.6 m ahead of his carrier lies where the last leg's
  // heading lays him only when that leg is walked to its end)
  for (const p of pts) await D.go(role, p[0], p[1], { tol });
  D.ability(role, 'drop');
  await D.until(() => !u.carrying, 5, `${e.tag} put down`);
  await D.idle(role);
}

/** A look-ahead run to its answer: sliced in a live replay (the game stands still while it hands the frame back),
 * straight through in a logic-only run. */
const settle = (D, it) => (D.runSliced ? D.runSliced(it) : Promise.resolve(drain(it)));
function drain(it) { for (;;) { const r = it.next(); if (r.done) return r.value; } }
/** A carrier's pace for the look-ahead (CONFIG.units.carry 1.6 m/s, a little under: the turns, the start). */
const CARRY_V = 1.45;
/** How much nearer each watcher the carry's way is tried as well (m): the walk may stray a little off its legs. */
const CARRY_PAD = 0.25;
/** The pick-up (s): up on his feet if he is not, a hand for the man's packet of cigarettes if he still has it (BCD
 * §1.5: the first hand takes the pack), a hand to shoulder him, and a moment's slack. */
const pickTime = (u, victim, cigs = victim?.cigs ?? 0) => (u.stance === 'stand' ? 0 : CONFIG.units.stanceUp) + (cigs > 0 ? 2 : 1) * CONFIG.abilities.carry.pick + 0.3;

/**
 * A halted walker's head tried every `n`-th of his watch sweep while the look-ahead runs (`w.sneakSweepSteps`), not
 * only at its middle, halves and ends: an elliptical band is longest straight ahead, so a man standing between two
 * tried heads may be in it while neither tried cone reaches him. The world is left as it was between slices.
 */
function* sweepFine(w, gen, n = 8) {
  const s0 = w.sneakSweepSteps;
  w.sneakSweepSteps = Math.max(n, s0 ?? 0);
  try {
    for (;;) {
      const r = gen.next();
      if (r.done) return r.value;
      w.sneakSweepSteps = s0;
      yield;
      w.sneakSweepSteps = Math.max(n, s0 ?? 0);
    }
  } finally { w.sneakSweepSteps = s0; }
}

/**
 * Will a carry go unseen, judged at the carrier's own pace? `role`, beside `victim` (dead or bound, lying), gets up and
 * shoulders him (pickTime), walks him along `pts` at a carrier's pace and puts him down at the last point (`hold` s):
 * the spot he picks him up from through the pick-up, then every point of the way at the moment he passes it, with a
 * slack that grows the further ahead it looks. `plan` (judged before he gets there): the very look the carry will make
 * `plan.t0` s from now, `role` then standing at `plan.from` beside the man lying at `plan.at`. `ticks` (routeClearGen):
 * the moments tried are the world's own ticks, so a look made earlier with the wider slack tries every moment the
 * carry's own look will. (A3, Hard started 2700-3300 or 10500-12000 ticks late: the carry was judged at 1.1 m/s six
 * seconds after he got to the nose sentry's body — the hoist takes under two, and he walks at 1.6 — and then only
 * where he would stand for the next six seconds: carrying the body up to the cutting's top he passed the bluff
 * walker's far band seconds before either look had him there.)
 */
function* carryClearGen(D, role, victim, pts, { hold = 1.5, why = null, plan = null, ticks = false, except = [] } = {}) {
  const u = D.c(role);
  const t0 = plan?.t0 ?? 0, from = plan?.from ?? [u.x, u.z], at = plan?.at ?? [victim.x, victim.z];
  const pick = plan ? CONFIG.abilities.carry.pick * ((victim.cigs ?? 0) > 0 ? 2 : 1) + 0.3 : pickTime(u, victim);
  const ex = [victim, ...except];
  // (the hand walks him in to arm's reach of the man — no nearer — and he shoulders him there: the carry sets off from
  // that spot, not from where the man lies)
  const reach = CONFIG.abilities.hand.reach, dx = from[0] - at[0], dz = from[1] - at[1], d = Math.hypot(dx, dz);
  const stand = d > reach ? [at[0] + (dx * reach) / d, at[1] + (dz * reach) / d] : from;
  const step = d > reach ? (d - reach) / CONFIG.units.walk : 0;
  const here = yield* sweepFine(D.world, routeClearGen(D, d > reach ? [stand] : [], { mode: 'walk', from, speed: CONFIG.units.walk, delay: t0, hold: pick + 0.5, slack: 0.5, except: ex, why, ticks }));
  if (!here) return false;
  return yield* sweepFine(D.world, routeClearGen(D, pts, { mode: 'walk', from: stand, speed: CARRY_V, delay: t0 + step + pick, hold, slack: 0.8, slackRate: 0.06, pad: CARRY_PAD, except: ex, why, ticks }));
}

/**
 * `role` shoulders `victim` (dead or bound) where he stands beside him and carries him along `pts`, putting him down at
 * the last point, once the whole carry is unseen at his own pace (carryClearGen, on the world's ticks), looked at every
 * quarter second; meanwhile he waits down on his belly beside the man (a man standing over a body is a man to be
 * looked at). `at` (optional): the moment (D.t) the carry was planned for — a man there early holds to it, so the look
 * made then is the one the plan made.
 */
async function carryClear(D, role, victim, pts, { at = null, hold = 1.5, maxSec = 120, label = '' } = {}) {
  const u = D.c(role), e = typeof victim === 'string' ? D.get(victim) : victim, why = [];
  if (at != null && D.t < at - 1e-9) await D.until(() => D.t >= at - 1e-9, at - D.t + 1, `${role} holds for ${e.tag}'s carry window`);
  const ok = async () => { why.length = 0; return (await settle(D, carryClearGen(D, role, e, pts, { hold, why, ticks: true }))) || dbg(D, why, `carry ${e.tag} ${label}`); };
  if (!(await ok())) {
    await D.stance(role, 'crawl');
    let next = -1;
    await D.untilAsync(async () => {
      if (D.t < next - 1e-9) return false;
      next = D.t + 0.25;
      return ok();
    }, maxSec, `window to carry ${e.tag}${label ? ' ' + label : ''}`);
  }
  await D.stance(role, 'stand');
  for (let k = 0; k < 3 && u.carrying !== e; k++) {
    D.ability(role, 'hand', e);
    await D.until(() => u.carrying === e || (!u.currentAction && !u.pendingAbility && !u.path && !u.isMoving && !((e.cigs ?? 0) > 0)), 10, `${role} at ${e.tag}`);
    await D.idle(role, 5);
  }
  if (u.carrying !== e) throw new Error(`${role} could not shoulder ${e.tag}`);
  for (const p of pts) await D.go(role, p[0], p[1], { tol: 0.5 });
  D.ability(role, 'drop');
  await D.until(() => !u.carrying, 5, `${e.tag} put down`);
  await D.idle(role);
}

/**
 * Which post (a man at his place, his head on its sweep — a sine of the world's clock) would see `victim` drop as the
 * round lands `from`–`to` s from now, or the man who fires it (`killer`, as a man standing there) for the first
 * `exposed` s? Every tick is tried, each cone a degree wider and 0.3 m longer (a tick either way of the round), the line
 * of sight asked only where the man is inside one. → the post's tag, or null. The Sniper's round lands `aim` (0.6 s)
 * after the order; the Marine's harpoon 0.2 s after it, the Marine up out of the water meanwhile (0.4 s). (Easy started
 * 750 ticks late, and every 1500 ticks after: fk1's sweep carried fk3 into the edge of his cone for a third of a second,
 * between two of the three looks `unwitnessed` makes, and the round landed in it — the drum's alarm, Ansbach sailed.)
 */
function killSeenByPost(D, victim, { killer = null, from = 0.4, to = 0.85, exposed = 0, margin = [1, 0.3] } = {}) {
  const w = D.world, body = { x: victim.x, z: victim.z, y: victim.y || 0, kind: 'body', falling: true };
  const da = (margin[0] * Math.PI) / 180, dt = D.dt || 1 / 60, end = Math.max(to, killer ? exposed : 0);
  for (const e of viewersOf(w)) {
    if (e === victim || walking(e) || !e.vision) continue; // (walkers: unwitnessed's own looks)
    const reach = (e.vision.far ?? e.vision.range ?? 36) + margin[1] + 1;
    const nearBody = Math.hypot(e.x - body.x, e.z - body.z) <= reach, nearKiller = killer && Math.hypot(e.x - killer.x, e.z - killer.z) <= reach;
    if (!nearBody && !nearKiller) continue;
    for (let t = nearKiller ? 0 : from; t <= end + 1e-9; t += dt) {
      const c = coneAt(e, w.time + t);
      if (!c) break;
      c.halfFov += da; c.far += margin[1]; c.near += margin[1];
      if (nearBody && t >= from - 1e-9 && t <= to + 1e-9 && pointInCone(c, body.x, body.z) && canSee(e, body, w, { cone: c }) !== 'none') return e.tag ?? e.id;
      if (nearKiller && t <= exposed + 1e-9 && pointInCone(c, killer.x, killer.z) && canSee(e, killer, w, { cone: c, ignoreDisguise: true }) !== 'none') return e.tag ?? e.id;
    }
  }
  return null;
}

/** The Sniper shoots `victim` (silent) once `ready()` holds, nobody sees him at it and nobody would see the man fall. */
async function snipe(D, victim, { ready = () => true, quiet = 60, maxSec = 180, later = [] } = {}) {
  if (typeof victim === 'string') victim = D.get(victim);
  if (!alive(victim)) return;
  const tag = victim.tag ?? victim.id, sn = D.c('sniper'), why = [];
  later = later.map((t) => (typeof t === 'string' ? D.get(t) : t)).filter(Boolean);
  await D.until(() => {
    why.length = 0;
    if (!ready()) return dbg(D, ['not ready'], `snipe ${tag}`);
    if (D.world.time < (sn._boltT ?? -1)) return dbg(D, ['bolt'], `snipe ${tag}`);
    if (!unwitnessed(D, victim, bare(sn), { ahead: 1.2, strict: false, why })) return dbg(D, why, `snipe ${tag}`);
    const post = killSeenByPost(D, victim);
    if (post) return dbg(D, [`${post} sees the round land`], `snipe ${tag}`);
    const f = quiet > 0 ? bodySeen(D, victim.x, victim.z, quiet, { except: [victim, ...later] }) : [];
    if (f.length) return dbg(D, [`body seen by ${f.join(',')}`], `snipe ${tag}`);
    return true;
  }, maxSec, `shot at ${tag}`);
  D.ability('sniper', 'sniper', victim);
  await D.until(() => !victim.alive, 6, `${tag} shot`);
  await D.idle('sniper', 3);
}

/**
 * The Marine, under water at `at`, harpoons `victim` (silent, 9 m) once he is in reach, nobody would see him fall and
 * (`quiet` s) nobody would come on the body.
 */
async function harpoon(D, victim, at, { ready = () => true, quiet = 60, maxSec = 240, later = [] } = {}) {
  if (typeof victim === 'string') victim = D.get(victim);
  if (!alive(victim)) return;
  const dv = D.c('diver'), tag = victim.tag ?? victim.id, why = [];
  later = later.map((t) => (typeof t === 'string' ? D.get(t) : t)).filter(Boolean);
  D.order('diver', { type: 'move', x: at[0], z: at[1] });
  await D.until(() => !dv.path && !dv.isMoving, 150, `the Marine at his mark for ${tag}`);
  await D.until(() => {
    why.length = 0;
    if (Math.hypot(victim.x - dv.x, victim.z - dv.z) > 8.4) return dbg(D, ['out of reach'], `harpoon ${tag}`);
    if (!ready()) return dbg(D, ['not ready'], `harpoon ${tag}`);
    if (!unwitnessed(D, victim, bare(dv), { ahead: 1.2, strict: false, why })) return dbg(D, why, `harpoon ${tag}`);
    // (the harpoon lands 0.2 s after the order, the Marine up out of the water for 0.4 s: every tick of it, every post)
    const post = killSeenByPost(D, victim, { killer: bare(dv), from: 0.05, to: 0.4, exposed: 0.5 });
    if (post) return dbg(D, [`${post} sees the harpoon`], `harpoon ${tag}`);
    const f = quiet > 0 ? bodySeen(D, victim.x, victim.z, quiet, { except: [victim, ...later] }) : [];
    if (f.length) return dbg(D, [`body seen by ${f.join(',')}`], `harpoon ${tag}`);
    return true;
  }, maxSec, `harpoon at ${tag}`);
  D.ability('diver', 'harpoon', victim);
  await D.until(() => !victim.alive, 6, `${tag} harpooned`);
  await D.wait(3.6); // (the harpoon reloads)
}

/** The ramp foot's sentry rp1 (he looks up the ramp, north): where Grethe talks to him from (south, on the quay), a
 * step behind him on the ramp, and where he is laid in the cutting (y ~2.8, out of sight of both levels). */
const RP1_TALK = [140.8, 92.6], BEHIND_RP1 = [140.2, 86.2], RP1_STASH = [139.2, 79.2];

/** The coal quay: where the Spy talks to cq1 from (north of him, the bluff's foot: he turns his back on the gang),
 * where Grethe talks to cq2 from (north-east of him: he looks up the quay, away from the gang), the spot within reach
 * of Tonino (r 4 at (162, 96)) out of the hut sentry's sweep, and the mole's far end. */
const CQ1_TALK = [152.1, 91.5], CQ2_TALK = [184.8, 92.4], GB_JOIN = [158.4, 95.0], MOLE_END = [120, 146];
/** Out of everyone's reach at the quay's end (past the informer's 18 m); the boy's and the Green Beret's ways from the
 * gang along the water's edge and out along the mole. */
const GB_WAIT = [130, 99.4];
const TONINO_OUT = [[158.5, 97.4], [150, 98.6], [140, 98.9], [130, 99.6], [121.6, 101.6], [120.4, 112], [119.6, 137]];
const GB_OUT = [[150, 98.4], [140, 98.6], [130, 99.4], [121.6, 101.4], [120.6, 112], [120.6, 135]];

/** The generator house's blind back: where the Marine steps ashore and where he stands to pull the switch; his mark
 * in the Noor by the flying boat's door. */
const LEVER_SPOT = [34.4, 91.9], MA_BOARD = [124.4, 147.2];
/** The Marine's way from the boathouse's lee along the bluff's foot to the switch (out of the quay's and the shore
 * sentry's sight all the way). */
const LEVER_WAY = [[8.4, 109.8], [8.0, 102], [9.0, 96.5], [14, 91], [20, 89], [26, 88.8], [31, 89.6], LEVER_SPOT];

/** The Marine's marks in the Noor (deep water east of the mole): by the mole's south end, by the beacon, by the root. */
const MA_SHALLOWS = [12.6, 113.6], MA_M1 = [124.6, 139.2], MA_M2 = [124.6, 143.6], MA_MG = [125.2, 104.2], MA_WAIT = [126, 124];

/** The adjutant's beat: the duty room (wait 40) ↔ the exchange's terrace door (wait 20, facing the door, north). */
const EXCH_DOOR = [80, 76.2];
/** The stair hall: its terrace opening and a spot inside it out of every cone; the duty room's east door. */
const HALL_MOUTH = [63.6, 75.4], HALL_IN = [64.6, 71.6], DUTY_E = [61, 66];
/** Half-way down the road ramp's cutting (y ~4.5): out of sight of the bluff and of the quay alike (the roof rule). */
const RAMP_MID = [140.6, 75.6];
/** The cliff stair's head sentry st1 (he looks out east and south-east from the balustrade): a step behind him, and a
 * spot half-way down the stair (y ~5.5) where a body lies out of sight of the terrace and of the quay alike. */
const BEHIND_ST1 = [79.5, 83.2], STAIR_MID = [85.6, 87.3];
/**
 * Where st1 lies half-way down the cliff stair: against the flight's north side (the cliff face), at the top of the
 * stretch nobody above or below can see (x > 85: more than 2 m under the terrace), not across its middle — a cuffed
 * man lying there is a man the game's avoidance walks round (entities/avoidance.js `blocks`: 0.9 m), and C2's way off
 * the stair began on his cell (the Green Beret stood stuck, then went down the flight into the S-boat's view). Here he
 * is 1.4 m and more from the way up and down (z 88.0) and from the crossing men's places (STAIR_SLOTS, from x 86.7).
 * The Green Beret walks the last steps of the carry west along the cliff face and puts him down ahead of him there
 * (0.6 m: abilities/common.js dropSpot), then steps out onto the way down.
 */
const ST1_LIE = [85.3, 86.6];
const ST1_CARRY = [[79.6, 86.4], [81.6, 87.3], [86.4, 87.4], [86.3, ST1_LIE[1]], [ST1_LIE[0] + 0.6, ST1_LIE[1]]];
const ST1_OFF = [86.3, 87.6];
/** Stage D's halfway house on the cliff stair (the Green Beret's, both ways and with Ansbach on his shoulder): two
 * metres below st1, short of the flight the S-boat's deck sees (LOWER_STAIR). */
const GB_STAIR = [87.6, 87.6];
/** The ramp head's sentry rp2 (he looks down the ramp, south): a step behind him (west, along the barracks wall). */
const BEHIND_RP2 = [137.6, 63.2], RP2_WALL = [127.5, 61.0];
/** In the duty room: behind sf1 (he faces his desk, north), behind Ansbach (he faces the main door, west), behind sf2
 * (south); the room's south-east corner, out of the main door's line, where the adjutant is laid bound. */
const BEHIND_SF1 = [59.4, 64.1], BEHIND_AN = [58.3, 66.2], BEHIND_SF2 = [57.2, 67.7], CASE = [54.2, 64.2];
const DUTY_SE = [59.7, 69.8];
/** Where the cuffed Ansbach lies until he is carried out: the duty room's north-west part, out of both doors' lines. */
const AN_LIE = [53.6, 62.8];
/** Just inside the duty room's east door, behind all three of its men (out of their cones, 4 m from each): where a man
 * coming in from the cutting stops, out of sight of the stair hall and the terrace. */
const ROOM_E = [60.2, 66];
/** The Sniper's spot for the signal deck: the bluff's south edge in the flak drum's lee (the deck 32-36 m off, in
 * range), and a step back from it out of every cone on the bluff, where he waits. */
const DECK_SHOT = [25.4, 84.6], DECK_WAIT = [23.8, 84.5];

/** The Spy takes `victim`'s uniform with the hanger (2 s, a suspicious act: unwitnessed) and puts it on (U). */
async function hangerAndDress(D, victim, { dress = true, maxSec = 60 } = {}) {
  const spy = D.c('spy'), why = [];
  if (typeof victim === 'string') victim = D.get(victim);
  await D.until(() => {
    why.length = 0;
    if (Math.hypot(victim.x - spy.x, victim.z - spy.z) > 3.5) { if (!spy.path && !spy.isMoving) D.order('spy', { type: 'move', x: victim.x, z: victim.z }); return false; }
    if (!unwitnessed(D, victim, bare(spy), { ahead: 2.6, strict: true, why })) return dbg(D, why, `hanger ${victim.tag}`);
    return true;
  }, maxSec, `hanger ${victim.tag}`);
  D.ability('spy', 'hanger', victim);
  await D.until(() => victim.uniformTaken, 8, `${victim.tag}'s uniform taken`);
  await D.idle('spy', 5);
  if (dress) await dressSpy(D);
}

/** U: the Spy cycles to the uniform `want` (default: the last taken), out of every cone. */
async function dressSpy(D, want = null, { maxSec = 90 } = {}) {
  const spy = D.c('spy');
  const target = want ?? spy.wardrobe?.[spy.wardrobe.length - 1];
  for (let k = 0; k < 6 && !(spy.disguised && spy.uniformType === target); k++) {
    await D.until(() => clearFor(D, [[spy.x, spy.z]], 2.2, { mode: 'walk' }), maxSec, 'a quiet moment to change');
    D.ability('spy', 'uniform');
    await D.idle('spy', 4);
  }
  if (!(spy.disguised && spy.uniformType === target)) throw new Error(`the Spy could not put on the ${target} (${spy.uniformType})`);
}

/** `role` walks `pts` (a short way, every leg in plain sight of something) once nobody would see him on it. */
async function goClear(D, role, pts, { mode = 'walk', maxSec = 300, label = '' } = {}) {
  const u = D.c(role), why = [];
  const legs = () => [[u.x, u.z], ...pts];
  const eta = () => { let d = 0, p = [u.x, u.z]; for (const q of pts) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } return d / (mode === 'crawl' ? 0.8 : 2.0) + 2; };
  await D.until(() => { why.length = 0; return clearFor(D, legs(), eta(), { mode, why }) || dbg(D, why, `go ${role} ${label}`); }, maxSec, `${role} ${label || 'clear to go'}`);
  for (const q of pts) await D.go(role, q[0], q[1], { tol: 0.35 });
}

/**
 * The duty room's quiet corners: behind all three of its men (their backs to the room's east half) and out of both
 * doors' lines — the main door looks out over the court and the bluff's west end, where the dog patrols come round and
 * the Gestapo chief halts, and the east door into the stair hall. Where a man waits inside the room between two takes.
 */
const ROOM_HAVENS = [[59.7, 63.5], [59.7, 68.5], [59.9, 62.3], [59.9, 69.7]];
/** The blow, the man's fall, the cuffs and a moment's slack (s): how long a man stands behind his victim for a take. */
const TAKE_HOLD = 5.5;
/**
 * A short step inside the duty room judged finely: every quarter metre of it, at every tick of the world's clock (a
 * sweeping post) or every sixth (a walker), a quarter metre nearer each watcher too. Through a doorway only a sliver
 * of such a step is in sight from outside, and only while a head's sweep crosses it: judged every 0.75 m and every
 * half second, the step behind Ansbach went ahead while the terrace dog's head glanced through the main door at the
 * very moment the Green Beret crossed the door's line (Hard, 13000 ticks late).
 */
const FINE_STEP = { mode: 'walk', step: 0.25, ticks: true, pad: 0.25 };
/**
 * Might a walker see a man standing at any of `pts` at any moment of the next `dur` s, wherever on his way he really is
 * — up to `lagBack` s behind where he is foreseen, or `lagFwd` ahead — and his head turned anywhere it may turn (his
 * walking glance or his halt's sweep, a little more), at his cone's full reach? → the first such watcher's tag, or null.
 * Through a doorway only a sliver of a room is in sight from outside, and which sliver turns on where the watcher
 * stands to half a metre: a dog at heel, which walks in stops and starts, is half a metre behind its foreseen place
 * after a few seconds (Hard, 13000 ticks late: the terrace dog's glance through the duty room's main door caught the
 * Green Beret stepping behind Ansbach, where the look-ahead had the dog half a metre further on and the door's jamb in
 * the way). The line of sight is asked once per place and point, with the head turned as near the point as it can.
 */
function* wideWatchGen(D, pts, dur, { lagBack = 1.2, lagFwd = 0.4, step = 0.2, except = [] } = {}) {
  const w = D.world;
  const dummies = pts.map(([x, z]) => dummyAt(w, 'walk', x, z));
  let looks = 0;
  for (const e of viewersOf(w)) {
    if (except.includes(e) || !walking(e)) continue;
    const v = e.vision, a = v.far ?? v.range ?? 36;
    // (as far as his feet may carry him in the window, plus his reach: none of the points nearer than that → skip him)
    const reachW = a + (e.speed ?? 1.5) * (dur + lagFwd) + 1;
    if (!dummies.some((d) => Math.hypot(d.x - e.x, d.z - e.z) < reachW)) continue;
    const walkAmp = e.soldierType === 'dog' ? (w.sneakDogWalkAmp ?? 0.72) : (w.sneakWalkAmp ?? 0.25);
    const haltAmp = ((e.vision.sweep ?? CONFIG.stealth.vision.patrolWatch?.sweep ?? 50) * Math.PI) / 180;
    const amp = Math.max(walkAmp, haltAmp, e.sweepAmp ?? 0) + (10 * Math.PI) / 180;
    for (let t = 0; t <= dur + 1e-6; t += step) {
      for (let dl = -lagBack; dl <= lagFwd + 1e-6; dl += 0.4) {
        const tt = Math.max(0, t + dl), q = predict(e, tt);
        for (const d of dummies) {
          if ((++looks & 31) === 0) yield;
          const dx = d.x - q.x, dz = d.z - q.z, dist = Math.hypot(dx, dz);
          if (dist > a + 0.5) continue;
          let off = Math.atan2(dz, dx) - q.heading;
          off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
          const hOff = Math.max(-amp, Math.min(amp, off)); // (his head turned as near the point as it may turn)
          const g = Object.create(e); g.x = q.x; g.z = q.z; g.heading = q.heading + hOff; g.sweepActive = false; g.headOffset = 0; g.headCarry = 0;
          const cone = coneAt(g, w.time + t);
          cone.far = a; cone.near = Math.max(cone.near, a / 2); // (the full reach, whichever way the head is turned)
          if (!pointInCone(cone, d.x, d.z)) continue;
          if (canSee(g, d, w, { cone }) !== 'none') return e.tag ?? e.id;
        }
      }
    }
  }
  return null;
}

/** A man standing at (x, z), as the guards would see him there. */
const manAt = (D, [x, z]) => ({ x, z, y: D.world.grid.elevAt?.(x, z) ?? 0, isLow: false, isVisibleToEnemies: true, alive: true, kind: 'commando' });

/**
 * `role` waits where he stands while that spot stays unseen for the next few seconds, else steps into the first of
 * `havens` that will stay unseen a while (none of the team in it); each look a quarter second apart, `ready()` ends it.
 */
async function waitSafe(D, role, havens, ready, { maxSec = 900, settle = false, label = '' } = {}) {
  const u = D.c(role), t0 = D.t, walk = CONFIG.units.walk * 0.85;
  // (`settle`: into a haven at once, not only when where he stands turns unsafe)
  let move = settle && !havens.some((h) => Math.hypot(h[0] - u.x, h[1] - u.z) < 0.5);
  for (;;) {
    if (await ready()) return;
    if (D.t - t0 > maxSec) throw new Error(`${role} ${label}: waited ${maxSec} s`);
    if (!u.path && !u.isMoving && (move || !clearFor(D, [[u.x, u.z]], 4, { mode: 'walk' }))) {
      const free = (h) => !D.world.commandos.some((m) => m !== u && m.alive && Math.hypot(m.x - h[0], m.z - h[1]) < 1.1);
      const h = havens.filter(free).sort((a, b) => Math.hypot(a[0] - u.x, a[1] - u.z) - Math.hypot(b[0] - u.x, b[1] - u.z))
        .find((p) => routeClear(D, [p], { ...FINE_STEP, from: [u.x, u.z], speed: walk, delay: LAG / 2, slack: LAG / 2 + 0.4, hold: 8 }));
      if (h) { move = false; dbg(D, [`to the haven (${h[0]},${h[1]})`], `${role} ${label}`); await D.go(role, h[0], h[1], { tol: 0.3 }); continue; }
    }
    await waitTold(D, 0.25, `${role} ${label}`);
  }
}

/**
 * A take inside the duty room (its two clerks and Ansbach, one by one from behind): `role` steps behind `victim` only
 * when the step, the blow and the cuffs (TAKE_HOLD s there) will all go unseen, the victim will not look round, nobody
 * else will see the blow, and (`quiet` s) nobody will see the man down — and strikes at once. Until then he waits out
 * of every door's line (waitSafe). (Hard, started 13000 ticks late: waiting behind Ansbach for the dog patrol to pass
 * the court before the blow, the Green Beret stood in the main door's line for half a minute, and the dog handler
 * coming round on the bluff saw him through it.)
 */
async function roomTake(D, role, victim, behind, { reach = 2.6, ahead = 1.0, quiet = 30, later = [], maxSec = 900, label = '' } = {}) {
  const u = D.c(role), why = [];
  if (typeof victim === 'string') victim = D.get(victim);
  later = later.map((t) => (typeof t === 'string' ? D.get(t) : t)).filter(Boolean);
  const walk = CONFIG.units.walk * 0.85, t0 = D.t;
  const goNow = async () => {
    why.length = 0;
    const eta = Math.hypot(behind[0] - u.x, behind[1] - u.z) / walk + LAG;
    if (!routeClear(D, [behind], { ...FINE_STEP, from: [u.x, u.z], speed: walk, delay: LAG / 2, slack: LAG / 2 + 0.4, hold: TAKE_HOLD, why, except: [victim] })) return dbg(D, why, `${role} to ${victim.tag}`);
    const me = manAt(D, behind);
    if (eyesOn(D, victim, me, eta + ahead + 0.5)) return dbg(D, ['victim looks'], `${role} to ${victim.tag}`);
    if (!unwitnessed(D, victim, me, { at: Math.max(0, eta - LAG), ahead: LAG + ahead + 0.5, strict: true, why })) return dbg(D, why, `${role} to ${victim.tag}`);
    const f = quiet > 0 ? bodySeen(D, victim.x, victim.z, quiet + eta, { except: [victim, ...later] }) : [];
    if (f.length) return dbg(D, [`body seen by ${f.join(',')}`], `${role} to ${victim.tag}`);
    // (and no walker who might see into the room — wherever he really is on his way, his head turned anywhere it may
    // turn — over the step and the take: wideWatchGen)
    const line = [[u.x, u.z], [(u.x + behind[0]) / 2, (u.z + behind[1]) / 2], behind];
    const watcher = await settle(D, wideWatchGen(D, line, eta + TAKE_HOLD, { except: [victim] }));
    if (watcher) return dbg(D, [`${watcher} may glance in`], `${role} to ${victim.tag}`);
    return true;
  };
  for (;;) {
    await waitSafe(D, role, ROOM_HAVENS, goNow, { maxSec: Math.max(30, maxSec - (D.t - t0)), label: `for the take on ${victim.tag}` });
    await D.go(role, behind[0], behind[1], { tol: 0.35 });
    try {
      await knockOut(D, role, victim, { reach, ahead, quiet, later, maxSec: 2.5, label });
      return;
    } catch (e) {
      // (the window shut on the way in — a guard not where he was foreseen: back out of the doors' lines to wait again)
      if (D.failed() || victim.ko || !/timeout|waiting/i.test(String(e?.message))) throw e;
      dbg(D, [`no blow: ${e.message}`], `${role} ${victim.tag}`);
    }
  }
}

/**
 * Grethe walks `pts` in plain sight (BCD §1.8: her civilian cover is a uniform only the Gestapo see through, the dogs
 * included): she sets off when no Gestapo man will look at any point of the way as she passes it (a Gestapo man who
 * catches sight of her, however far, blows her cover for good).
 */
async function walkUnknown(D, role, pts, { maxSec = 600, label = '', speed = 2.2, knows = (e) => e.soldierType === 'gestapo' } = {}) {
  const u = D.c(role), why = [];
  const others = D.world.enemies.filter((e) => !knows(e));
  // (each click of the walk may hesitate LAG s: the later along the way, the later he may be — up to LAG a click)
  const lagRate = (LAG * pts.length) / Math.max(1, routeLen([u.x, u.z], pts) / speed);
  await D.until(() => {
    why.length = 0;
    return routeClear(D, pts, { mode: 'walk', from: [u.x, u.z], speed, delay: LAG / 2, slack: 1.5 + LAG / 2, slackRate: 0.03 + lagRate, pad: 1, except: others, why })
      || dbg(D, why, `${role} ${label}`);
  }, maxSec, `${role} ${label || 'unwatched by the Gestapo'}`);
  await D.path(role, pts);
}
/** The length of the way from `from` through `pts`. */
function routeLen(from, pts) { let d = 0, p = from; for (const q of pts) { d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } return d; }
/** The leg of polyline `pts` nearest (x, z): {i: its first point's index, d: the distance to it}. */
function nearestLeg(pts, x, z) {
  let best = { i: 0, d: Math.hypot(x - pts[0][0], z - pts[0][1]) };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const s = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const d = Math.hypot(x - (ax + s * dx), z - (az + s * dz));
    if (d < best.d) best = { i, d };
  }
  return best;
}

/**
 * How long a man waiting in hiding for a gap waits before he looks again (s): a second, and the longer the more times in
 * a row the look was a heavy search (HEAVY states or more: sneak.mjs `stats`) — one that runs towards its cap of 300 000
 * states takes seconds of planning, and in a live walkthrough the game stands still meanwhile (sneak.mjs runSliced). A
 * way the guards have shut for a minute is shut much the same a second later: on Hard from 4100 ticks late, the three
 * men waiting out the dog patrol on the bluff ran such a search every second for minutes. A light look (the start in
 * sight at once, a few states) costs nothing and resets the count. Up to 4 s: the gaps waited for stay open for tens of
 * seconds (sneak.mjs's own shelter wait backs off the same way).
 */
const HEAVY = 100000;
const retryIn = (fails) => 1 + Math.min(3, Math.floor(fails / 3));
const heavy = (st) => (st.expanded ?? 0) >= HEAVY;

/**
 * `role` waits where he is (a place nobody can see) until the planner has a whole way to (x, z) unseen, then takes it:
 * he never sets off to shelter half-way where a passing dog would find him.
 */
async function sneakWhole(D, x, z, o = {}, maxSec = 600) {
  const t0 = D.t;
  let n = 0, fails = 0;
  for (;;) {
    const st = {};
    if (DBG && /back down/.test(o.label || '')) { const pl = await planAsync(D, x, z, o); if (pl) { D.log(`DBG ${D.t.toFixed(2)} plan ${o.label}: ${pl.filter((_, i) => i % 3 === 0 || i === pl.length - 1).map((p) => `(${p[0].toFixed(1)},${p[1].toFixed(1)})@${p[2].toFixed(2)}`).join(' ')}`); pl.ctx.release(); } }
    if ((await sneakOrBack(D, x, z, { ...o, noWait: true, stats: st })) !== false) return;
    if (DBG && n++ % 30 === 0) { const why = []; (await planAsync(D, x, z, { ...o, why }))?.ctx.release(); D.log(`DBG ${D.t.toFixed(1)} no whole way ${o.label}: [${why.join(' ')}]`); }
    if (D.t - t0 > maxSec) throw new Error(`no whole way for ${o.role} ${o.label || ''} after ${maxSec}s`);
    fails = heavy(st) ? fails + 1 : 0;
    await waitTold(D, retryIn(fails), `${o.label || o.role}: a gap in the cones`);
  }
}

/**
 * A take on open ground, from a hidden spot: `role` waits where he stands (out of everyone's sight) until he can sneak
 * the whole way to (tx, tz), stand there `o.hold` s (the blow, the cuffs, the hoist onto his shoulder) and then walk
 * `back` — home from there at `speed`, a man on his shoulder — all unseen; only then does he set off. The way back is
 * checked here and walked by the caller. → the moment (s from now) the plan has him there.
 */
async function sneakForTake(D, tx, tz, o, back, { speed = 1.3, slack = 1.2, rate = 0.08, maxSec = 900, except = null, gate = null, onGo = null } = {}) {
  const t0 = D.t, why = [];
  let fails = 0;
  for (;;) {
    // (`gate`: may he go at all now — another of the team out on the same ground waits him out; `onGo`: he goes)
    const st = {}, plan = !gate || gate() ? await planAsync(D, tx, tz, { ...o, stats: st }) : null;
    if (plan) {
      const arrive = plan[plan.length - 1][2] - D.world.time;
      plan.ctx.release();
      why.length = 0;
      const homeFree = !back?.length || routeClear(D, back, { mode: 'walk', from: [tx, tz], speed, delay: arrive + (o.hold ?? 3), slack, slackRate: rate, why, except });
      if (!homeFree) dbg(D, why, `${o.label} (the way home)`);
      else { onGo?.(); if ((await sneakOrBack(D, tx, tz, { ...o, noWait: true })) !== false) return arrive; }
    }
    if (D.t - t0 > maxSec) throw new Error(`no take for ${o.role} ${o.label || ''} after ${maxSec}s`);
    fails = heavy(st) ? fails + 1 : 0;
    await waitTold(D, retryIn(fails), `${o.label || o.role}: a gap in the cones`);
  }
}

/** Does `e` (a post: his head on its own clock) have `man` in his cone at any moment from `from` to `from + dur` s? */
function postEyesOn(D, e, man, from, dur) {
  const w = D.world;
  for (let t = from; t <= from + dur + 1e-6; t += 0.1) {
    const g = Object.create(e); g.x = e.x; g.z = e.z; g.heading = e.heading;
    if (canSee(g, man, w, { cone: coneAt(g, w.time + t) }) !== 'none') return true;
  }
  return false;
}

/**
 * The shore path's cutting is a stepped ramp the planner does not walk well (its 0.4 m treads): a man goes up or down it
 * by the path finder (D.go), out of the planner's hands, and the planner takes over at its top. The climb's upper half
 * (y over 5.9) is in sight of the bluff; its foot and below are not.
 */
const TOP = [PATH_TOP[0], PATH_TOP[1] - 0.8];
const CLIMB_FOOT = [7.8, 80.3];
const CLIMB = [[8, 78.2], [8, 76.4], TOP];
/**
 * Walking up or down the treads (m/s): a man walks them at his own pace (CONFIG.units.walk 2.25 m/s, a little under for
 * the start and the stop), and `CLIMB_SLOW` is the slow end, should the path finder take him round a mate standing in
 * the cutting. A climb is judged at both, and a plan made from its top for the moment he gets there at the walking pace:
 * judged at 1.5 m/s alone, he got there seconds before either look had him there (Hard started 15000 ticks late: the
 * Green Beret at the top of the shore path's climb 2.4 s before the plan from it began, as the terrace dog looked that
 * way).
 */
const CLIMB_SPEED = 2.1, CLIMB_SLOW = 1.5;
/** A shelter out of sight of both levels and the climb out of it onto the bluff: its foot (where he waits), the climb
 * (the path finder's way up, as the guards would see it), its top (where the planner takes over); `speed` / `slow` as
 * CLIMB_SPEED / CLIMB_SLOW. */
const SHORE = { foot: CLIMB_FOOT, climb: CLIMB, top: TOP, speed: CLIMB_SPEED, slow: CLIMB_SLOW };
/**
 * The cliff stair half-way down (its treads 0.4 m a metre: y 3.8–5.0 at x 86–89.5) is out of sight of the bluff (more
 * than 2 m below it), of the quay and of the S-boat's bridge (y 1.3: more than 2 m above it) alike: where the men
 * crossing the bluff wait between the shore path's cutting and the ramp's. Their places along the flight's north side
 * (st1 lies there too, a metre and a half west of the last: ST1_LIE); the way up and down keeps to its south side.
 */
// Turn on the open paving, clear of the inside corner of the new landing.
const STAIR_HEAD = [80.25, 86.3];
/**
 * (the first man down takes the lowest place, so nobody passes another on the way down; the way up and down keeps to
 * the flight's south side, 1.05 m off the men waiting along its north side.) Each place is where the game stands a man
 * sent there — z 86.95, the 0.45 m a goal keeps off the cliff face's cells (world/pathfinding GOAL_CLEARANCE); the
 * places were once asked for at z 86.45, inside those cells, and the game stood each man where it could, up to a
 * quarter metre along the flight from his place — and 1.35 m apart: a man sent to a spot within 0.9 m of a man
 * standing there stops a body's width short of it (entities/avoidance `claim`). They were 0.9 m apart: on Easy, started
 * late with jittered orders, the Sniper stood 0.2 m west of his place and the Sapper, walking up to his, stopped 1.2 m
 * short of it in the middle of the flight. The lowest is x 89.4 (y 3.8: 2.5 m over the deck watch's eye line; she sees
 * the flight from x 90, y 3.0), the highest 1.45 m from st1.
 */
const STAIR_SLOTS = [[89.4, 86.95], [88.05, 86.95], [86.7, 86.95]];
const STAIR_LANE = 88.0;
const stairDownTo = (slot) => [[82.0, STAIR_LANE], [slot[0], STAIR_LANE], slot];
/** (up the flight point by point at a walking pace — 2.2 m/s on its treads, a moment lost at each point — or slower round
 * a man in the way) */
const stairShelter = (k) => ({ foot: STAIR_SLOTS[k], climb: [[STAIR_SLOTS[k][0], STAIR_LANE], [82.0, STAIR_LANE], STAIR_HEAD], top: STAIR_HEAD, speed: 2.0, slow: 1.4, walk: true });

/**
 * `role` (in a shelter `sh`, out of everyone's sight) climbs out onto the bluff and sneaks on to (tx, tz): he waits at
 * its foot until the climb itself (with a click's hesitation) and a whole way on from the top, planned as it will be
 * when he gets there, are both unseen. `then` (optional): a check of what follows his arrival there (the moment, s from
 * now, the plan has him there) — he goes only when it holds too; `gate` / `onGo` as sneakForTake's; `onBack`: he went
 * back down into the shelter to wait again.
 */
async function shelterOut(D, role, sh, tx, tz, o = {}, { maxSec = 900, then = null, gate = null, onGo = null, onBack = null } = {}) {
  const u = D.c(role), t0 = D.t, why = [];
  let start = -Infinity;
  // (the clicks of the climb: one order to the top, or one per point of a flight walked point by point; each may come
  // with a player's hesitation, LAG: the plan from the top is made for the middle of it, and he holds at the top for the
  // plan's start should he get there early — the climb's look had him standing there a second)
  const clicks = sh.walk ? sh.climb.length : 1;
  const up = () => routeLen(sh.foot, sh.climb) / sh.speed + (clicks * LAG) / 2 + 0.2;
  const climbClear = (why) => wayClear(D, role, sh.climb, { hold: 1.2, why, speed: sh.speed, slack: 0.4 + ((clicks - 1) * LAG) / 2 })
    && (!sh.slow || wayClear(D, role, sh.climb, { hold: 1.2, why, speed: sh.slow, slack: 0.4 + ((clicks - 1) * LAG) / 2 }));
  let fails = 0;
  for (let tries = 0; ; tries++) {
    await D.go(role, sh.foot[0], sh.foot[1], { tol: 0.4 });
    await D.stance(role, 'stand');
    for (let n = 0; ; n++) {
      why.length = 0;
      const st = {};
      if (gate && !gate()) why.push('another of the team out on the bluff');
      else if (climbClear(why)) {
        start = D.t + up();
        const plan = await planAsync(D, tx, tz, { ...o, role, from: sh.top, startDelay: up(), stats: st });
        if (plan && PLANDBG && PLANDBG.test(o.label || '')) D.log(`PLAN ${D.t.toFixed(2)} ${o.label}: ${plan.filter((_, k) => k % 5 === 0 || k === plan.length - 1).map((p) => `(${p[0].toFixed(1)},${p[1].toFixed(1)})@${p[2].toFixed(1)}`).join(' ')}`);
        if (plan) {
          const arrive = plan[plan.length - 1][2] - D.world.time;
          plan.ctx.release();
          if (!then || (await then(arrive))) break;
        } else if (DBG && n % 30 === 0) dbg(D, ['no way on from the top'], `${role} ${o.label || ''}`);
      } else dbg(D, why, `${role} the climb`);
      if (D.t - t0 > maxSec) throw new Error(`${role} ${o.label || ''}: no way out of the shelter after ${maxSec} s`);
      fails = heavy(st) ? fails + 1 : 0;
      await waitTold(D, retryIn(fails), `${o.label || role}: a gap in the cones`);
    }
    onGo?.();
    if (sh.walk) await D.path(role, sh.climb); // (a flight others wait on: up its free side, point by point)
    else await D.go(role, sh.top[0], sh.top[1], { tol: 0.4 });
    if (D.t < start - 1e-9) await D.until(() => D.t >= start - 1e-9, start - D.t + 1, `${role} at the top: the plan's moment`);
    if ((await sneak(D, tx, tz, { ...o, role, noWait: true })) !== false) return;
    // (no way on after all — a guard not where he was foreseen): back down into the shelter while he can — at the top
    // or anywhere on the climb, where the planner's own way may have taken him back down to wait for its gap — and
    // wait there again; out on the bluff already, he goes on with the planner's shelter instead. (Easy, late start: the
    // way into the duty room took the Green Beret three metres back down the shore path's climb to wait, gave out
    // there, and the planner's shelter found no one cell clear for its hold in the narrow cutting: he stood where he
    // was, on the climb's upper half, and the bluff's walker turning at the end of his beat saw him.)
    // (the way back down judged first, as the way up was: at the top a moment too soon, a look back down the climb into
    // a dog's eyes is no better than standing there — then the planner's own way, waits and all)
    const lane = [sh.foot, ...sh.climb], seg = nearestLeg(lane, u.x, u.z);
    const downPts = lane.slice(0, seg.i + 1).reverse();
    if ((Math.hypot(u.x - sh.top[0], u.z - sh.top[1]) < 2.5 || seg.d < 1.5) && tries < 4
      && wayClear(D, role, downPts, { speed: sh.speed, slack: 0.4 }) && (!sh.slow || wayClear(D, role, downPts, { speed: sh.slow, slack: 0.4 }))) {
      if (sh.walk) await D.path(role, downPts); else await D.go(role, sh.foot[0], sh.foot[1], { tol: 0.4 });
      onBack?.();
      continue;
    }
    await sneak(D, tx, tz, { ...o, role });
    return;
  }
}
/** shelterOut from the shore path's cutting. */
const climbOut = (D, role, tx, tz, o = {}, opts = {}) => shelterOut(D, role, SHORE, tx, tz, o, opts);

/**
 * `role` (on the bluff) comes back into the cutting to (sx, sz): the way to the top of the climb planned whole, held
 * there for the step down, and the climb down unseen at the moment he will take it; then down by the path finder.
 */
async function intoCutting(D, role, sx, sz, o = {}, maxSec = 900) {
  const down = [...CLIMB].reverse().slice(1).concat([CLIMB_FOOT]);
  await sneakForTake(D, TOP[0], TOP[1], { ...o, role, hold: LAG + 0.6 }, down, { speed: CLIMB_SPEED, slack: 0.8, maxSec });
  await D.go(role, CLIMB_FOOT[0], CLIMB_FOOT[1], { tol: 0.4 });
  await D.go(role, sx, sz, { tol: 0.3 });
}

/**
 * The signal deck's watch (stage B): the Sniper, waiting in the shore path's cutting, goes out to the bluff's south
 * edge by the flak drum (DECK_SHOT, 32–36 m from the deck), drops tw1 at a moment tw2 will not look west at him for the
 * next two seconds, tw2 after the bolt, and comes back down into the cutting. He leaves the cutting only when the way
 * out, the stand for both shots and the way back to the top of the climb are all planned unseen (the bluff's walker
 * halts at the south end of his beat looking out along the edge; the Gestapo chief's halt at the duty room's door
 * looks south-west over it).
 */
async function deckShots(D) {
  const tw1 = D.get('tw1'), tw2 = D.get('tw2');
  const lowAt = (e) => ({ x: e.x, z: e.z, y: e.y || 0, isLow: true, isVisibleToEnemies: true, alive: true, kind: 'commando' });
  // (each cone widened 5° and 0.4 m, each cell judged half a metre round: on Hard 14 700 ticks late the way home
  // halted the Sniper by the top of the climb at 36.0 m from the bluff's walker coming up his beat — the far end of his
  // look, a hair inside it in the game and a hair outside it in the plan)
  const opts = { mode: 'walk', box: 18, dt: 0.1, coneMargin: [5, 0.4], spread: 0.5 };
  if (!alive(tw1) && !alive(tw2)) return;
  await climbOut(D, 'sniper', DECK_SHOT[0], DECK_SHOT[1], { ...opts, hold: 10, label: 'Sniper to the drum\'s lee for the deck' }, {
    then: async (arrive) => {
      // the first shot: the first moment after he is there that tw2 will not look west at tw1 for 2.2 s
      let shot = null;
      for (let t = arrive + 0.6; t <= arrive + 5 && shot == null; t += 0.1) if (!postEyesOn(D, tw2, lowAt(tw1), t, 2.2)) shot = t;
      if (shot == null) return false;
      // and the way home from the drum's lee to the top of the climb after the second shot
      const home = await planAsync(D, TOP[0], TOP[1], { ...opts, role: 'sniper', from: DECK_SHOT, startDelay: shot + 2.8 + 1.0, hold: LAG + 0.6 });
      if (!home) return false;
      home.ctx.release();
      return true;
    },
  });
  await D.stance('sniper', 'stand');
  await snipe(D, tw1, { quiet: 0, maxSec: 8, ready: () => !postEyesOn(D, tw2, lowAt(tw1), 0, 1.8) });
  await snipe(D, tw2, { quiet: 0, maxSec: 8 });
  await intoCutting(D, 'sniper', CUT[0][0], CUT[0][1], { ...opts, label: 'Sniper back to the path' });
}

export const STAGES = [
  ['A', 'The shore path and the flak drum', async (D) => {
    const w = D.world;
    // the Sniper and the Green Beret along the beach in the boathouse's lee to the shore path's foot, then up its
    // cutting: half-way up a man is out of sight of the beach and of the bluff alike
    await D.parallel(
      () => sneak(D, PATH_FOOT[0], PATH_FOOT[1], { mode: 'crawl', role: 'sniper', label: 'Sniper to the shore path' }),
      () => sneak(D, PATH_FOOT[0] - 0.8, PATH_FOOT[1] + 1.6, { mode: 'crawl', role: 'greenberet', label: 'GB to the shore path' }),
    );
    await D.parallel(
      () => D.go('sniper', CUT[0][0], CUT[0][1], { tol: 0.3 }),
      () => D.go('greenberet', CUT[1][0], CUT[1][1], { tol: 0.3 }),
    );
    D.checkpoint('A1 the Sniper and the Green Beret half-way up the shore path, out of sight of both levels');
    // the Sniper climbs to the top of the path when nobody on the bluff will see him on the way or there for the four
    // or five shots (the bolt: 2.5 s), and shoots (on Hard) the bluff's west nose, then the flak crew
    const targets = ['ob1', ...FLAK_CREW].map((t) => D.get(t)).filter(alive);
    // (on Hard the nose sentry's sweep crosses the climb's upper half a second or so in every 5; the top itself is out
    // of his cone: the Sniper waits in the cutting, still out of sight, and goes up between two passes — the climb and
    // the stand at the top for every shot planned as one way, and the way back down too)
    const shots = 6 + targets.length * 3.2, up = [...CLIMB.slice(0, -1), PATH_TOP], down = [[8, 76.4], [8, 78.2], CLIMB_FOOT];
    const upT = routeLen(CLIMB_FOOT, up) / CLIMB_SPEED;
    await D.go('sniper', CLIMB_FOOT[0], CLIMB_FOOT[1], { tol: 0.4 });
    await D.stance('sniper', 'stand');
    const why = [];
    await D.until(() => { why.length = 0; return (wayClear(D, 'sniper', up, { hold: shots, speed: CLIMB_SPEED, why })
      // (the way back down after the shots: the men shot by then do not look)
      && wayClear(D, 'sniper', down, { from: PATH_TOP, after: upT + shots + LAG, speed: CLIMB_SPEED, why, except: targets })) || dbg(D, why, 'the path top for the shots'); }, 600, 'the climb and the path top clear for the shots');
    await D.go('sniper', PATH_TOP[0], PATH_TOP[1], { tol: 0.3 });
    for (const e of targets) await snipe(D, e, { quiet: 0, maxSec: 20 });
    await D.go('sniper', CLIMB_FOOT[0], CLIMB_FOOT[1], { tol: 0.4 });
    await D.go('sniper', CUT[0][0], CUT[0][1], { tol: 0.3 });
    D.checkpoint('A2 the Sniper silences the flak drum from the top of the path (o4)');
    if (!w.objectives.find((o) => o.id === 'o4')?.done) throw new Error('o4 not done');
    // (on Hard) the nose sentry lies on the open bluff where the dog patrol's southward leg would find him: the Green
    // Beret climbs out and carries him down into the cutting, where nobody above or below can see a man
    const ob1 = D.get('ob1');
    if (ob1 && !ob1.alive && !ob1.removed) {
      // (up to the body, its hoist and the carry back down: one window, planned from the cutting — the carry judged as
      // it will be made the moment he is there, at a carrier's pace from his first step: carryClearGen; he holds to
      // that moment if he is early, and goes down on his belly beside the body should the window have shut)
      const at = [ob1.x - 1, ob1.z - 1.5], home = [TOP, [8, 76.4], [8, 78.2], CLIMB_FOOT, OB1_STASH];
      let carryAt = null;
      await climbOut(D, 'greenberet', at[0], at[1], { mode: 'walk', label: 'GB to the nose sentry\'s body', box: 14, dt: 0.1, hold: 6 }, {
        then: async (arrive) => {
          const ok = await settle(D, carryClearGen(D, 'greenberet', ob1, home, { plan: { t0: arrive, from: at, at: [ob1.x, ob1.z] }, ticks: true }));
          if (ok) carryAt = D.t + arrive;
          return ok;
        } });
      await carryClear(D, 'greenberet', ob1, home, { at: carryAt, maxSec: 120, label: 'into the cutting' });
      await D.go('greenberet', CUT[1][0], CUT[1][1], { tol: 0.3 });
      D.checkpoint('A3 the Green Beret carries the nose sentry down into the shore path\'s cutting');
    }
  }],
  ['B', 'The deck watch, the adjutant, the duty room and the case', async (D) => {
    const adj = D.get('adj'), gr = D.c('grethe');
    await D.parallel(
      // the Sniper out of the cutting along the bluff's edge to the flak drum's lee: the signal deck's watch (36 m,
      // 16 m above: nobody below can see them, or see them fall) never looks round from the Noor
      () => deckShots(D),
      // Grethe (a signals auxiliary going on shift: only the Gestapo know her face) along the harbour, up the cliff
      // stair past its sentry and across the terrace to the exchange's terrace door; the Spy along the beach into the
      // cutting. (Not across the bluff: the two Gestapo men at the tower door look past the court's corner over the
      // bluff's west end, and the chief's walk to the door looks down it; nobody up there sees the quay.)
      () => walkUnknown(D, 'grethe', [[PATH_FOOT[0] + 1, PATH_FOOT[1] + 3], [24, 97.2], [60, 99], [92, 90.6], [CLIFF_STAIR.b[0] + 1, CLIFF_STAIR.b[1]],
        [CLIFF_STAIR.a[0] - 2, CLIFF_STAIR.a[1] - 3], [EXCH_DOOR[0] + 4.5, EXCH_DOOR[1] + 1.4]], { label: 'by the harbour and the cliff stair to the exchange door' }),
      async () => {
        await sneak(D, PATH_FOOT[0] + 0.8, PATH_FOOT[1] + 1.6, { mode: 'crawl', role: 'spy', label: 'Spy to the shore path' });
        await D.go('spy', CUT[2][0], CUT[2][1], { tol: 0.3 });
      },
    );
    D.checkpoint('B1 the signal deck is silent; Grethe at the exchange\'s terrace door, the Spy in the cutting');
    // two things at once from here: the bluff party (Grethe, the Green Beret, the Spy) waits on the adjutant and on
    // the cones, and meanwhile the rest of the team moves up (teamForward: nothing of it waits on the bluff). The Spy
    // no longer waits in the cutting for the duty room to be cleared: he climbs out right behind the Green Beret, on
    // his own way planned whole, as soon as the Green Beret has gone (his way may have to wait for the room's three men
    // to be down: they face their desks and the main door, and the way's end is behind them all), and waits in the
    // room's quiet corner for the tunic
    await D.parallel(async () => {
      // the adjutant comes out to the exchange door: Grethe engages him in small talk (he turns to her, his back to the
      // terrace's west end) and keeps him there
      await D.until(() => Math.hypot(adj.x - EXCH_DOOR[0], adj.z - EXCH_DOOR[1]) < 1.2 && !adj.isMoving && Math.hypot(adj.x - gr.x, adj.z - gr.z) < 5.5, 400, 'the adjutant at the exchange door');
      D.ability('grethe', 'lipstick', adj);
      await D.until(() => adj.brain?.state === 'LIPSTICK', 5, 'small talk with the adjutant');
      D.checkpoint('B2 Grethe keeps the adjutant talking at the exchange door');
      let gbOut = false, roomDown = false, adjIn = false;
      await D.parallel(
        async () => {
          // the Green Beret, from the cutting, across the bluff's south edge, along the terrace and in at the duty room's
          // east door by the stair hall — one way planned whole: he sets off only when every step of it is unseen (the dog
          // patrols walk the terrace past the hall's open end) and stops inside the room, out of every door's line. Then the
          // two clerks at their desks and Ansbach facing his main door, one by one from behind, each cuffed before the next
          // (nobody in the room faces another)
          await climbOut(D, 'greenberet', ROOM_E[0], ROOM_E[1], { mode: 'walk', label: 'GB into the duty room', box: 26, dt: 0.1, hold: 4, coneMargin: [5, 0.4], spread: 0.5 }, { onGo: () => { gbOut = true; } });
          // (each take waited for out of the doors' lines, and made only when it fits a window whole: roomTake)
          await roomTake(D, 'greenberet', 'sf1', BEHIND_SF1, { reach: 2.6, ahead: 1.0, quiet: 30, maxSec: 600, label: 'at his desk' });
          await roomTake(D, 'greenberet', 'ansbach', BEHIND_AN, { reach: 2.6, ahead: 1.0, quiet: 30, maxSec: 600, label: 'facing his door' });
          await roomTake(D, 'greenberet', 'sf2', BEHIND_SF2, { reach: 2.6, ahead: 1.0, quiet: 30, maxSec: 600, label: 'at his desk' });
          if (D.get('ansbach').ko !== 'bound') throw new Error('Ansbach is not bound');
          roomDown = true;
          // (Ansbach, cuffed, lies where he sat: in the main door's line, and a dog handler on his round past the court sees
          // him through it from 35 m. He is laid in the room's north-west part, which no door's line reaches)
          await carryMan(D, 'greenberet', 'ansbach', [AN_LIE], { maxWait: 60, quiet: 300, label: 'out of the main door\'s line' });
          D.checkpoint('B3 the Green Beret knocks out and cuffs Ansbach and his two clerks in the duty room');
          // the case off the map table (o2)
          await goClear(D, 'greenberet', [[CASE[0] + 1.2, CASE[1] + 0.2]], { label: 'to the map table' });
          D.ability('greenberet', 'hand', D.item('case'));
          await D.until(() => D.world.objectives.find((o) => o.id === 'o2')?.done, 20, 'the case in hand');
          D.checkpoint('B4 the Green Beret takes the key-table case off the map table (o2)');
          // the adjutant, still talking to Grethe at the exchange door: from the duty room the Green Beret goes out by the
          // stair hall and along the terrace behind him only when the way there, the fist, the cuffs and the way back with
          // him on his shoulder are all unseen (the terrace is the dogs' beat), and carries him into the duty room
          const home = [HALL_MOUTH, [DUTY_E[0] + 1.2, DUTY_E[1] + 1.6], [DUTY_E[0] - 0.6, DUTY_E[1] + 1.0], DUTY_SE];
          await sneakForTake(D, EXCH_DOOR[0] - 2.6, EXCH_DOOR[1] + 0.4, { mode: 'walk', role: 'greenberet', label: 'GB behind the adjutant', box: 24, dt: 0.1, hold: 9 }, home, { except: [adj] });
          await knockOut(D, 'greenberet', adj, { reach: 3.6, ahead: 1.2, quiet: 8, maxSec: 8, label: 'at the exchange door' });
          await carryMan(D, 'greenberet', adj, home, { maxWait: 10, quiet: 0, label: 'into the duty room' });
          adjIn = true;
          D.checkpoint('B5 the Green Beret fists the adjutant at the exchange door, cuffs him and carries him into the duty room');
        },
        async () => {
          // the Spy, right behind him: the same climb the moment the Green Beret is up it, and his own way in
          await D.until(() => gbOut, 1800, 'the Green Beret out of the cutting');
          // (and up the climb only once the Green Beret is off it: he may stand a moment at its top for his plan's start,
          // and the cutting is one man wide there)
          const gb = D.c('greenberet'), offClimb = () => Math.hypot(gb.x - TOP[0], gb.z - TOP[1]) > 3 && gb.z < TOP[1] + 0.5;
          // (every cell of his way unseen from 0.4 s before he is there to 0.8 s after — `margin` [4, 8] steps of 0.1 s,
          // the planner's own is [2, 3]: he walks right behind the Green Beret, whose straight walk may halt on the bluff
          // walk for its plan's moment, and the game's walkers step round each other. On Easy with jittered orders (seed
          // 97) the Spy came up behind him halted there, lost half a second stepping round him, and the Gestapo man at
          // the court door, sweeping his head, caught him at the edge of his look where the plan had him half a second
          // earlier)
          await shelterOut(D, 'spy', SPY_SHORE, SPY_IN[0], SPY_IN[1], { mode: 'walk', label: 'Spy into the duty room', box: 26, dt: 0.1, hold: 4, coneMargin: [5, 0.4], spread: 0.5, margin: [4, 8] }, { gate: offClimb });
          // (while the room's men are taken he waits in its south-east corner, out of both doors' lines and clear of the
          // Green Beret's way round them; then — out of the way of the carry in from the stair hall — in its north-east
          // corner: waitSafe, every moment of either wait unseen)
          if (!adjIn) {
            await waitSafe(D, 'spy', SPY_HAVENS_S, () => roomDown || adjIn, { maxSec: 900, settle: true, label: 'while the room is taken' });
            if (!adjIn) await waitSafe(D, 'spy', SPY_HAVENS_N, () => adjIn, { maxSec: 900, settle: true, label: 'while the adjutant is fetched' });
          }
        },
      );
      // the Spy takes the adjutant's tunic: an officer
      await goClear(D, 'spy', [[DUTY_SE[0] - 1.2, DUTY_SE[1] - 0.6]], { label: 'to the adjutant' });
      await hangerAndDress(D, adj);
      // (the room's south-east corner is out of the line of both doors: the two wait there)
      await D.parallel(() => D.go('spy', DUTY_SE[0] - 1.4, DUTY_SE[1] + 0.4, { tol: 0.4 }), () => D.go('greenberet', DUTY_SE[0] - 0.2, DUTY_SE[1] - 1.3, { tol: 0.4 }));
      D.checkpoint('B6 in the duty room the Spy takes the adjutant\'s tunic with the hanger: an officer');
    }, () => teamForward(D));
  }],
  ['C', 'The stair head and the ramp head', async (D) => {
    // the Green Beret out of the duty room by the stair hall and along the terrace's south edge behind st1 at the
    // cliff stair's head (he watches the harbour, east and south): the fist, the cuffs, and he is carried a few steps
    // down his own stair, where nobody above or below can see a man
    // (the dog patrols walk the terrace: he leaves the duty room only when the way there, the blow, the cuffs and the
    // carry down the stair are all unseen)
    const st1 = D.get('st1');
    // (both approaches planned with the posts' cones reaching a little further: TAKE_MARGINS)
    await sneakForTake(D, BEHIND_ST1[0], BEHIND_ST1[1], { mode: 'walk', role: 'greenberet', label: 'GB behind st1', box: 26, dt: 0.1, hold: 9, ...TAKE_MARGINS }, ST1_CARRY, { except: [st1] });
    await knockOut(D, 'greenberet', st1, { reach: 3.8, ahead: 1.2, quiet: 8, maxSec: 8, label: 'at the stair head' });
    await carryMan(D, 'greenberet', st1, ST1_CARRY, { maxWait: 10, quiet: 0, label: 'down the cliff stair', tol: 0.15 });
    await D.go('greenberet', ST1_OFF[0], ST1_OFF[1], { tol: 0.3 });
    D.checkpoint('C1 the Green Beret fists st1 at the cliff stair\'s head, cuffs him and lays him half-way down the stair');
    // then from half-way down the stair (out of sight of both levels) east along the terrace and up the barracks lane
    // behind rp2 at the ramp's head (he looks down it, sweeping from south-east to south-west: the planner keeps the
    // last stretch behind his shoulder): the fist, the cuffs, and he is carried half-way down his ramp — again only
    // when the whole of it is unseen
    const rp2 = D.get('rp2');
    const rampDown = [[140, 67.5], [140.2, 71.5], [141.2, 74.2]];
    await sneakForTake(D, BEHIND_RP2[0], BEHIND_RP2[1], { mode: 'walk', role: 'greenberet', label: 'GB behind rp2', box: 26, dt: 0.1, hold: 9, ...TAKE_MARGINS }, rampDown, { except: [rp2] });
    await knockOut(D, 'greenberet', rp2, { reach: 3.8, ahead: 1.2, quiet: 8, maxSec: 8, label: 'at the ramp head' });
    await carryMan(D, 'greenberet', rp2, rampDown, { maxWait: 10, quiet: 0, label: 'down the ramp' });
    D.checkpoint('C2 the Green Beret fists rp2 at the ramp\'s head, cuffs him and lays him half-way down the ramp');
  }],
  ['D', 'Ansbach down the road ramp; the mole\'s sentries', async (D) => {
    // two parties at once. The Green Beret goes back up the ramp and along the bluff to the duty room (from the ramp's
    // cutting, out of sight of both levels, he sets off only on a way that is unseen all the way in), shoulders the
    // cuffed Ansbach and carries him the same way out by the stair hall, along the terrace and the barracks lane, and
    // half-way down the ramp (from the room: again a whole way or none). A disguised Spy may not carry a man: whoever
    // saw it would know him. The Spy, an officer, walks to the cliff stair. Meanwhile the Marine, under water off the
    // mole since stage B: the walking sentry at its south end (he turns there looking out down the Noor), the beacon
    // man, and (on Hard) the MG at its root, each from the water at his back.
    const gb = D.c('greenberet'), an = D.get('ansbach'), dv = D.c('diver');
    await D.parallel(
      async () => {
        await harpoon(D, 'm1', MA_M1, { ready: () => D.get('m1').z > 136, later: ['m2'] });
        D.checkpoint('D1 the Marine harpoons the mole\'s walking sentry at its south end');
        await harpoon(D, 'm2', MA_M2);
        D.checkpoint('D2 the Marine harpoons the beacon sentry at the mole\'s end');
        if (alive(D.get('mg_m'))) {
          await harpoon(D, 'mg_m', MA_MG);
          D.checkpoint('D3 the Marine harpoons the MG gunner at the mole\'s root');
        }
        D.order('diver', { type: 'move', x: MA_WAIT[0], z: MA_WAIT[1] });
        await D.until(() => !dv.path && !dv.isMoving, 90, 'the Marine waits off the mole');
      },
      async () => {
        // (each way in two halves, by the cliff stair: half-way down it he is out of sight of both levels, and a half of
        // the way wants a shorter gap in the dogs' beat than the whole — Hard's two dog patrols on the terrace left a
        // whole way only every few minutes)
        await sneakWhole(D, GB_STAIR[0], GB_STAIR[1], { mode: 'walk', role: 'greenberet', label: 'GB back along the bluff to the cliff stair', box: 30, hold: 4, dt: 0.1 }, 900);
        await sneakWhole(D, an.x + 1.0, an.z + 0.5, { mode: 'walk', role: 'greenberet', label: 'GB back to the duty room', box: 26, hold: 4, dt: 0.1 }, 900);
        await carryMan(D, 'greenberet', an, [], { maxWait: 60, quiet: 0, label: 'Ansbach', pickOnly: true });
        await sneakWhole(D, GB_STAIR[0], GB_STAIR[1], { mode: 'walk', role: 'greenberet', speed: 1.6 * 0.85, label: 'GB carries Ansbach to the cliff stair', box: 26, hold: 4, dt: 0.1 }, 900);
        await sneakWhole(D, RAMP_MID[0] - 0.4, RAMP_MID[1] - 1.6, { mode: 'walk', role: 'greenberet', speed: 1.6 * 0.85, label: 'GB carries Ansbach to the ramp', box: 30, hold: 6, dt: 0.1 }, 900);
        D.ability('greenberet', 'drop');
        await D.until(() => !gb.carrying, 5, 'Ansbach put down');
        D.checkpoint('D4 the Green Beret carries Ansbach out of the duty room and half-way down the road ramp');
        // (he waits in the room until neither dog on the terrace nor a Gestapo man will look at any step of the way: an
        // officer's tunic fools a soldier, never a dog)
        await walkUnknown(D, 'spy', [[DUTY_E[0] - 0.6, DUTY_E[1] + 0.4], [63.4, 68], HALL_MOUTH, [CLIFF_STAIR.a[0] - 2, CLIFF_STAIR.a[1] - 3], [STAIR_MID[0] - 1.0, STAIR_MID[1] + 0.6]],
          { label: 'out by the stair hall to the cliff stair', knows: (e) => e.soldierType === 'gestapo' || e.soldierType === 'dog' });
        D.checkpoint('D5 the Spy (an officer: only a dog or the Gestapo would know him) walks out to the cliff stair');
      },
    );
  }],
  ['E', 'The ramp\'s foot', async (D) => {
    // Grethe walks east along the terrace and down the road ramp past its foot's sentry (he looks up it: an auxiliary
    // going down to the quay), turns and engages him in small talk from the quay side: he turns his back on the ramp;
    // the Green Beret comes down from the ramp's middle, fists and cuffs him and carries him up into the cutting.
    const gr = D.c('grethe'), rp1 = D.get('rp1');
    await walkUnknown(D, 'grethe', [[100, 80.5], [118, 72], [134, 64.4], [139.6, 66.2], [141.2, 76], [141.6, 85.5], RP1_TALK], { label: 'down the road ramp' });
    await D.until(() => Math.hypot(gr.x - rp1.x, gr.z - rp1.z) < 5.5 && !gr.isMoving, 10, 'Grethe by the ramp\'s foot');
    D.ability('grethe', 'lipstick', rp1);
    await D.until(() => rp1.brain?.state === 'LIPSTICK', 5, 'small talk with rp1');
    D.checkpoint('E1 Grethe walks down the road ramp and keeps its foot\'s sentry talking, his back to the ramp');
    // (he waits in the cutting until the whole take — down, the fist, the cuffs, back up with the man — is out of
    // every cone, each click's hesitation included: the informer among the coal gang walks to within 18 m of the
    // ramp's foot every minute)
    const why = [];
    await D.until(() => { why.length = 0; return clearFor(D, [[140.6, 80.5], [140.4, 84], BEHIND_RP1, [rp1.x, rp1.z], [140.4, 84], RP1_STASH], 34 + 4 * LAG, { mode: 'walk', why, except: [rp1] }) || dbg(D, why, 'the ramp foot'); },
      400, 'the ramp\'s foot clear for the take');
    await D.path('greenberet', [[140.6, 80.5], BEHIND_RP1]);
    await knockOut(D, 'greenberet', rp1, { reach: 3.2, ahead: 1.2, quiet: 0, maxSec: 20, label: 'at the ramp\'s foot' });
    await carryMan(D, 'greenberet', rp1, [[140.4, 84], RP1_STASH], { maxWait: 20, quiet: 0, label: 'up into the cutting' });
    D.checkpoint('E2 the Green Beret fists and cuffs the ramp\'s foot sentry and lays him in the cutting');
  }],
  ['F', 'The coal quay and Tonino', async (D) => {
    // the Spy, an officer, comes down the cliff stair and along the quay (nobody down there knows him) to the coal
    // gang's west guard and talks to him from the bluff's side: the guard turns his back on the gang and the water.
    // Grethe walks along the coal quay past the gang to its east guard and talks to him from beyond him: he looks
    // away up the quay. The Green Beret carries Ansbach down the ramp, along the quay's end and out along the mole,
    // then comes back to the gang behind the talking west guard when the informer is walking away: Tonino joins (o5)
    // and walks out along the mole with him
    const spy = D.c('spy'), cq1 = D.get('cq1'), cq2 = D.get('cq2'), gr = D.c('grethe'), to = D.c('tonino'), gb = D.c('greenberet');
    await D.parallel(
      async () => {
        await D.path('spy', [[STAIR_MID[0] + 1.2, STAIR_MID[1] + 0.6], [CLIFF_STAIR.b[0] + 1.2, CLIFF_STAIR.b[1] + 0.6], [112, 90.2], [128, 90.4], [146, 89.4], CQ1_TALK]);
        D.ability('spy', 'distract', cq1);
        await D.until(() => cq1.brain?.state === 'DISTRACTED', 15, 'the Spy talking to cq1');
      },
      async () => {
        // (wide of the boy: within 4 m of him he joins, and he must not join before the guards look away)
        await D.path('grethe', [[146, 89.6], [160, 90.6], [165.5, 92.4], [169, 93.6], [176, 93.6], CQ2_TALK]);
        await D.until(() => Math.hypot(gr.x - cq2.x, gr.z - cq2.z) < 5.5 && !gr.isMoving, 10, 'Grethe by cq2');
        D.ability('grethe', 'lipstick', cq2);
        await D.until(() => cq2.brain?.state === 'LIPSTICK', 5, 'small talk with cq2');
      },
    );
    D.checkpoint('F1 the Spy (an officer) and Grethe keep the coal gang\'s two guards talking, both looking away from the gang');
    const an = D.get('ansbach');
    await carryMan(D, 'greenberet', an, [], { maxWait: 60, quiet: 0, label: 'Ansbach', pickOnly: true });
    await sneak(D, MOLE_END[0] + 0.4, MOLE_END[1] - 6, { mode: 'walk', role: 'greenberet', speed: 1.6 * 0.85, label: 'GB carries Ansbach out along the mole', box: 14, hold: 4, ...RAMP_FOOT_MARGINS });
    D.ability('greenberet', 'drop');
    await D.until(() => !gb.carrying, 5, 'Ansbach put down on the mole');
    D.checkpoint('F2 the Green Beret carries Ansbach down the ramp and out to the mole\'s far end');
    // (he waits by the quay's end out of everyone's reach, and goes in only when his walk to the boy, the boy's walk
    // out to the mole from the moment he joins and his own walk back will all pass unseen: the informer, the hut's
    // sentry's sweep)
    await sneak(D, GB_WAIT[0], GB_WAIT[1], { mode: 'walk', role: 'greenberet', label: 'GB to the quay\'s end', box: 12, hold: 4 });
    const why = [];
    await D.until(() => {
      why.length = 0;
      const tIn = Math.hypot(GB_JOIN[0] - gb.x, GB_JOIN[1] - gb.z) / 2.0 + 0.5;
      return (routeClear(D, [GB_JOIN], { mode: 'walk', from: [gb.x, gb.z], speed: 2.0, slack: 1, slackRate: 0.03, hold: 1.5, why })
        && routeClear(D, TONINO_OUT, { mode: 'walk', from: [to.x, to.z], delay: tIn, speed: 2.0, slack: 1.2, slackRate: 0.03, hold: 0, why })
        && routeClear(D, GB_OUT, { mode: 'walk', from: GB_JOIN, delay: tIn + 1.5, speed: 2.0, slack: 1.2, slackRate: 0.03, hold: 0, why }))
        || dbg(D, why, 'the gang');
    }, 600, 'the boy and the way out unwatched');
    await D.go('greenberet', GB_JOIN[0], GB_JOIN[1], { tol: 0.3 });
    await D.until(() => to.state === 'active', 5, 'Tonino joins');
    D.checkpoint('F3 the Green Beret reaches Tonino among the coal gang: he joins (o5)');
    await D.parallel(
      () => D.path('tonino', TONINO_OUT),
      async () => { await D.wait(1.5); await D.path('greenberet', GB_OUT); },
    );
    D.checkpoint('F4 Tonino and the Green Beret walk out to the mole\'s far end behind the talking guards');
  }],
  ['G', 'The rest of the team over the bluff', async (D) => {
    // the Sniper, the Sapper and the Driver (in the shore path's cutting since stage B), one by one, across the bluff
    // the way Ansbach went, down the ramp past the talking guard and out along the mole
    // three men, three legs each, each leg in the same order for all (a man sets off on a leg once the man before him is
    // through it): out of the shore path's cutting along the bluff's edge and the terrace and half-way down the cliff
    // stair; from the stair along the terrace and up the barracks lane into the ramp's cutting; down the ramp and out
    // along the mole. Two shorter crossings instead of one long one: each wants a smaller gap in the bluff's walkers and
    // dogs, and while one man waits for his, another may be on his way — on the other leg too: while one man goes on
    // from the stair to the ramp the next may set off from the cutting (one man out on the whole bluff at a time, the
    // last of the three waited out the man before him and reached the stair as the dog patrol came round to the
    // barracks lane: on Easy with jittered orders he waited there two minutes, nobody given an order). The flight is
    // where the two legs meet: a man on the first leg books it from a few seconds before he is due at its head until
    // he is down it (`stair`), and nobody climbs out of it to go on east meanwhile. Every leg starts in a shelter out of
    // sight of both levels and goes only on a whole way planned unseen (posts' cones kept a few degrees off:
    // `coneMargin`); the first, past the Gestapo chief's court door, with each cell judged half a metre round its centre
    // too (`spread`: a wait at the corner by the bluff walk's drop stood the man 0.45 m off it, in the chief's sight).
    // The way down keeps a body's width off the men cuffed in the ramp's cutting (`cuffedClear`).
    const stair = { from: Infinity };
    const CLIMB_UP = 8; // (s: from his place on the flight up to its head and away east, a click's hesitation included)
    const flightFree = () => D.t + CLIMB_UP < stair.from;
    const done = [[], [], []];
    const turn = (leg, k, role) => D.until(() => k === 0 || done[leg][k - 1], 3000, `${role}: the man before him on that leg`);
    const arrived = {
      sniper: () => D.checkpoint('G1 the Sniper across the bluff, down the ramp and out along the mole'),
      sapper: () => D.checkpoint('G2 the Sapper across the bluff, down the ramp and out along the mole'),
      driver: () => D.checkpoint('G3 the Driver across the bluff, down the ramp and out along the mole'),
    };
    const cross = async (k, role) => {
      const slot = STAIR_SLOTS[k], down = stairDownTo(slot);
      await turn(0, k, role);
      let due = Infinity;
      await shelterOut(D, role, SHORE, STAIR_HEAD[0], STAIR_HEAD[1], { mode: 'walk', label: `${role} along the bluff to the cliff stair`, box: 22, hold: LAG + 0.6, dt: 0.1, coneMargin: [5, 0.4], spread: 0.5 },
        { maxSec: 1500, onGo: () => { stair.from = due - 12; }, onBack: () => { stair.from = Infinity; },
          then: (arrive) => { due = D.t + arrive; return routeClear(D, down, { mode: 'walk', from: STAIR_HEAD, speed: 1.4, delay: arrive + LAG + 0.6, slack: 0.8, slackRate: 0.1 }); } });
      await D.path(role, down);
      stair.from = Infinity; done[0][k] = true;
      await turn(1, k, role);
      await shelterOut(D, role, stairShelter(k), RAMP_MID[0] - 1.2 + k * 1.1, RAMP_MID[1] + 2.4, { mode: 'walk', label: `${role} from the cliff stair to the ramp`, box: 26, hold: 4, dt: 0.1, coneMargin: [5, 0.4] },
        { maxSec: 1500, gate: flightFree });
      done[1][k] = true;
      await turn(2, k, role);
      await sneakWhole(D, MOLE_END[0] + (k - 1) * 0.9, MOLE_END[1] - 12 - k, { mode: 'walk', role, label: `${role} down the ramp and out along the mole`, box: 14, hold: 4, avoid: cuffedClear(D), ...RAMP_FOOT_MARGINS }, 900);
      done[2][k] = true;
      arrived[role]();
    };
    await D.parallel(() => cross(0, 'sniper'), () => cross(1, 'sapper'), () => cross(2, 'driver'));
  }],
  ['H', 'Lights out and the flying boat', async (D) => {
    // Grethe leaves the east guard to his coal quay and walks out along the mole; the Marine swims back west under
    // water to the generator house's blind back, steps ashore when nobody on the quay looks that way and pulls the
    // main switch (o3): the school goes dark and the flying boat comes in from the Baltic. Back under water and out to
    // the mole's end. When she stops beside it the Green Beret puts Ansbach on strings and walks him in at her door;
    // everyone boards, the Spy last, leaving the west guard to wake from his chat to an empty quay
    const w = D.world, dv = D.c('diver'), an = D.get('ansbach'), why = [];
    await D.path('grethe', [[176, 93.6], [169, 93.6], [165.5, 92.4], [160, 90.6], [146, 89.6], [140, 93], [130, 99.4], [121.6, 101.6], [120.6, 112], [MOLE_END[0] - 0.8, MOLE_END[1] - 14]]);
    D.checkpoint('H1 Grethe leaves the east guard to his quay and walks out to the mole\'s end');
    // (the shallows south of the generator house lie in the quay's sight: the Marine comes ashore where he went in, in
    // the west boathouse's lee, and walks the bluff's foot behind the shore sentry's back to the generator house's
    // blind back — the house itself hides him from the quay)
    D.order('diver', { type: 'move', x: MA_SHALLOWS[0] + 0.3, z: MA_SHALLOWS[1] });
    await D.until(() => !dv.path && !dv.isMoving, 150, 'the Marine back in the boathouse\'s lee');
    await D.until(() => { why.length = 0; return routeClear(D, LEVER_WAY, { mode: 'walk', from: [dv.x, dv.z], delay: 1.6, speed: 1.8, slack: 1, hold: 2, why }) || dbg(D, why, 'to the switch'); },
      400, 'the bluff\'s foot unwatched');
    D.ability('diver', 'dive'); // (the diving gear off in the shallows)
    await D.until(() => !dv.underwater && !dv.diving, 5, 'the Marine surfaced');
    await D.path('diver', LEVER_WAY);
    D.ability('diver', 'use', D.item('gen_lever'));
    await D.until(() => w.objectives.find((o) => o.id === 'o3')?.done, 10, 'the lights out');
    D.checkpoint('H2 the Marine pulls the generator house\'s main switch from its blind back: the school goes dark (o3)');
    const wayBack = [...LEVER_WAY].reverse().slice(1).concat([[MA_SHALLOWS[0] + 0.3, MA_SHALLOWS[1]]]);
    await D.until(() => { why.length = 0; return routeClear(D, wayBack, { mode: 'walk', from: [dv.x, dv.z], speed: 1.8, slack: 1, hold: 2, why }) || dbg(D, why, 'back from the switch'); },
      60, 'the way back unwatched');
    await D.path('diver', wayBack);
    D.ability('diver', 'dive');
    await D.until(() => dv.underwater, 5, 'the Marine under water');
    D.order('diver', { type: 'move', x: MA_BOARD[0], z: MA_BOARD[1] });
    const boat = () => w.byId?.('sunderland');
    await D.until(() => { const v = boat(); return v && !v.path && !v.goal && Math.hypot(v.x - FLYING_BOAT.stop.x, v.z - FLYING_BOAT.stop.z) < 2.5; }, 200, 'the flying boat at the mole\'s end');
    D.checkpoint('H3 the flying boat comes down the dark Noor and stops at the mole\'s end');
    const v = boat();
    D.ability('greenberet', 'puppet', an);
    await D.until(() => an.puppetOf === D.c('greenberet'), 5, 'Ansbach on strings');
    D.ability('greenberet', 'puppet', v);
    await D.until(() => an.vehicle === v || an.state === 'inVehicle', 30, 'Ansbach aboard');
    for (const r of ['greenberet', 'sniper', 'sapper', 'driver', 'tonino', 'grethe']) D.ability(r, 'enterVehicle', v);
    await D.parallel(
      async () => { await D.until(() => !dv.path && !dv.isMoving, 60, 'the Marine by her door'); D.ability('diver', 'enterVehicle', v); },
      async () => {
        await D.path('spy', [[147.5, 90.4], [140, 91.6], [131, 98.8], [121.6, 101.6], [120.6, 112], [MOLE_END[0], MOLE_END[1] - 1.5]]);
        D.ability('spy', 'enterVehicle', v);
      },
    );
    await D.until(() => w.commandos.every((c) => !c.alive || c.vehicle === v), 40, 'all aboard');
    D.checkpoint('H4 everyone aboard: six, Grethe, Tonino and Oberst Ansbach');
    await D.until(() => w.objectives.every((o) => !o.required || o.done), 120, 'mission complete');
  }],
];

/** Where the Spy, come in behind the Green Beret, first stands in the room while its three men are still at their desks
 * (behind all three, clear of the Green Beret's way round them); then he waits in its quiet corners (SPY_HAVENS_S, _N). */
const SPY_IN = [ROOM_E[0], ROOM_E[1] + 1.2];
/** (the Spy's quiet corners: the south-east ones while the room's men are taken — off the Green Beret's way round them
 * and his take spots — the north-east ones while the adjutant is carried in to the south-east corner) */
const SPY_HAVENS_S = [[59.9, 69.7], [59.7, 68.5]], SPY_HAVENS_N = [[59.9, 62.3], [59.7, 63.5]];
/** The Spy's place at the climb's foot while the Green Beret's is taken (a step south-east of it, on the cutting's
 * free side: should the Green Beret come back down to wait again, both stand). */
const SPY_SHORE = { ...SHORE, foot: [8.5, 81.3] };

/** The Marine's swim from the boathouse's lee to his mark off the mole's south end, in legs (the mole's end rounded
 * in the last: the Noor is open from the reeds to the mole, the mole itself is land). */
const MA_SWIM = [[40, 128], [70, 136], [100, 146], MA_M1];
/**
 * Stage B, meanwhile (nothing of it waits on the bluff, and nobody on the bluff waits on it): the Marine wades in in
 * the west boathouse's lee, dives and swims the length of the Noor under water, round the mole's end, to his mark off
 * its south end, where he waits under water for stage D; then the Sapper and the Driver crawl along the beach in the
 * boathouse's lee to the shore path and up into its cutting, where they wait for stage G.
 */
async function teamForward(D) {
  const dv = D.c('diver');
  await sneak(D, MA_SHALLOWS[0], MA_SHALLOWS[1], { mode: 'walk', role: 'diver', label: 'Marine into the shallows in the boathouse\'s lee', box: 12, hold: 2 });
  await D.go('diver', MA_SHALLOWS[0] + 0.3, MA_SHALLOWS[1], { tol: 0.15 });
  D.ability('diver', 'dive');
  await D.until(() => dv.underwater, 5, 'the Marine under water');
  for (const [x, z] of MA_SWIM) {
    D.order('diver', { type: 'move', x, z });
    await D.until(() => !dv.path && !dv.isMoving, 120, 'the Marine swims the Noor under water');
  }
  await D.parallel(
    () => sneak(D, PATH_FOOT[0], PATH_FOOT[1], { mode: 'crawl', role: 'sapper', label: 'Sapper to the shore path' }),
    async () => { await D.wait(4); await sneak(D, PATH_FOOT[0] - 0.8, PATH_FOOT[1] + 1.6, { mode: 'crawl', role: 'driver', label: 'Driver to the shore path' }); },
  );
  await D.parallel(
    () => D.go('sapper', CUT[3][0], CUT[3][1], { tol: 0.3 }),
    () => D.go('driver', CUT[4][0], CUT[4][1], { tol: 0.3 }),
  );
}

export async function solve(D, ctx = {}) {
  const w = D.world;
  D.straightDashes = true;
  w.sneakTurns = true; w.sneakHeel = true; w.sneakDogWalkAmp = 0.72; w.sneakHeld = true; w.sneakHeldLipstick = true; // (a dog at heel is predicted behind its handler)
  w.sneakHeelWalk = true; // (and walks with him when he walks, even caught standing a moment at his heel)
  // (each walker's legs along the way the game's nav makes him take — the Gestapo chief round the tower's corner into
  // the court, the dog patrols round the barracks and down the terrace — and a sweeping head tried every tenth of its
  // swing, not only at half and full: a bluff walker halted at the end of his beat looks far along the south edge at
  // the extreme of his sweep)
  w.sneakPaths = true; w.sneakSweepSteps = 5;
  const failed0 = D.failed.bind(D);
  D.failed = () => failed0() || (w.scriptFail ? `mission failed: ${w.scriptFail}` : null) || (w.commandos.find((c) => c.downed) ? `${w.commandos.find((c) => c.downed).role} down` : null);
  for (const [id, title, fn] of STAGES) {
    if (ctx.from && id < ctx.from) continue;
    ctx.onStage?.(id, title, D.t);
    await fn(D, ctx);
    if (ctx.until && id >= ctx.until) break;
  }
  return D.checkpoints;
}
