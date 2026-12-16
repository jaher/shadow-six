/**
 * Sapper: Inferno (design-spec §3.3, §3.4) — owned by ABILITIES.
 *   trap       J  bear trap on a walkable cell within 1.5 m (1.0 s); silent kill of the first enemy within 0.5 m
 *   timeBomb   B  at his feet (1.0 s); explodes 10.0 s after release (class `bomb`)
 *   remoteBomb B  at his feet (1.0 s); the knapsack gains the detonator
 *   detonate   A  the OLDEST planted remote bomb goes off after 0.2 s
 *   grenade    E  arc throw to a point within 13.5 m, over walls; flight 1.0 s; class `grenade`, friendly fire on
 *   cutters    W  3.0 s: a man-sized opening (~1.0 × 1.95 m from the ground) a man walks through upright (grid
 *                 fenceHole: open to everyone on foot; the rest of the fence stands); `reinforced` wire is immune; a
 *                 powered `electric` fence shocks him at the first snip (20 damage) and the cut fails
 *   takeCharge    (SHADOW SIX house rule recoverCharges) H, or a click / tap on the charge: he walks to one of the placed
 *                 time / remote bombs, kneels and takes it back (1.0 s; at 0.5 s the clock stops and it goes into his
 *                 knapsack, ready to set again); one set inside a bunker: he goes in again for it
 * Missions never give both time and remote bombs (items.js normalizeSapperInventory).
 * @module abilities/sapper
 */

import { registerAbility } from './registry.js';
import { CONFIG } from '../config.js';
import { B } from '../world/grid.js';
import { timedTask, freeToAct, inReach, say, bark } from './common.js';
import { pathLength } from '../world/pathfinding.js';
import { Bomb, Trap, Grenade } from './charges.js';
import { bunkerEntryNear, bunkerApproach, entryTask, entryOf, ENTRY_REACH } from './bunker-entry.js';
import { explosionDestroysStructure } from './explosions.js';

const A = CONFIG.abilities;
const W = CONFIG.weapons;

function onFoot(c) {
  const f = freeToAct(c);
  if (f !== true) return f;
  if (c.stance === 'swim' || c.stance === 'dive') return 'Not in the water.';
  return true;
}

registerAbility({
  id: 'trap', label: 'Trap', icon: '⊓', hotkey: 'j', roles: ['sapper'], item: 'bearTrap', targeting: 'point', cursor: 'trap',
  order: 30, visibleToEnemies: true, range: A.trap.range, ranged: true,
  canUse(c, t, world) {
    const f = onFoot(c);
    if (f !== true) return f;
    if (!t || !world.grid.walkableAt(t.x, t.z) || world.groundAt(t.x, t.z).water || world.groundAt(t.x, t.z).shallow) return 'Not there.';
    return inReach(world, c, t, A.trap.range);
  },
  start(c, t, world) {
    c.playAction('plant', A.trap.set);
    return timedTask({ dur: A.trap.set, steps: [{ at: A.trap.set, fn: () => {
      if (!c.consume('bearTrap')) return false;
      const d = Math.hypot(t.x - c.x, t.z - c.z);
      const p = d <= A.trap.range ? t : { x: c.x + ((t.x - c.x) / d) * A.trap.range, z: c.z + ((t.z - c.z) / d) * A.trap.range };
      world.add(new Trap({ x: p.x, z: p.z, owner: c, heading: d > 1e-3 ? Math.atan2(t.x - c.x, t.z - c.z) : 0 })); // jaws open towards him
      return true;
    } }] });
  },
});

let bombSeq = 0;

/**
 * A charge set where it cannot bring its demolition target down — near a target bound to a demolition marker (§7.6 M3
 * `dam_charge`, M4 `villa_steps`, M7 U-boats) but off that marker: say so at once, while it can still be taken back
 * (house rule recoverCharges), instead of only when it goes off (applyExplosion's "still stands" warning).
 * @returns {boolean} a hint was given
 */
export function offMarkHint(world, c, bomb) {
  for (const it of world.interactables || []) {
    if (!it.marker || it.destroyed || it.removed || it.kind !== 'interactable') continue;
    const d = Math.hypot(it.x - bomb.x, it.z - bomb.z);
    if (!explosionDestroysStructure('bomb', it, d, { ignoreMarker: true })) continue; // nowhere near it
    if (explosionDestroysStructure('bomb', it, d, { world, x: bomb.x, z: bomb.z })) continue; // on the mark
    say(world, c, `off the mark — that charge won't bring it down.${world.house?.recoverCharges ? ' Take it back (H) and set it on the mark.' : ''}`);
    return true;
  }
  return false;
}

function plantBomb(kind) {
  const item = kind === 'time' ? 'timeBomb' : 'remoteBomb';
  const place = (c, world, x, z, y, insideOf = null) => {
    if (!c.consume(item)) return false;
    // per-mission time-bomb fuse (M4's retail file: 7.5 s); default CONFIG.weapons.timeBomb.fuse
    const mf = world.mission?.timeBombFuse;
    const bomb = world.add(new Bomb({ x, z, y, heading: c.heading, bombKind: kind, owner: c, seq: ++bombSeq, insideOf,
      ...(kind === 'time' && Number.isFinite(mf) ? { fuse: mf } : {}) }));
    world.events.emit('bomb:armed', { bomb, kind, fuse: Number.isFinite(bomb.fuse) ? bomb.fuse : null, unit: c });
    if (insideOf == null) offMarkHint(world, c, bomb);
    return true;
  };
  const start = function start(c, t, world) {
    // at a bunker's entrance (structure `entry`): he goes in and sets the charge inside (abilities/bunker-entry.js)
    const near = bunkerEntryNear(world, c);
    if (near) return entryTask(c, world, near.it, near.entry, (x, z) => place(c, world, x, z, 0, near.it.tag ?? near.it.id));
    const plant = (kind === 'time' ? W.timeBomb : W.remoteBomb).plant;
    c.playAction('plant', plant);
    return timedTask({ dur: plant, steps: [{ at: plant, fn: () => place(c, world, c.x + Math.cos(c.heading) * 0.4, c.z + Math.sin(c.heading) * 0.4, c.y || 0) }] });
  };
  start.place = place;
  return start;
}

/** Save / load: a charge being set inside a bunker is picked up again where it was (plain plants are not resumed). */
function resumeBomb(kind) {
  const start = plantBomb(kind);
  return (c, t, world, a) => {
    const id = a?.data?.bunker;
    const it = id != null ? world.interactables.find((i) => (i.tag ?? i.id) === id) : null;
    const entry = it && !it.destroyed ? it.params?.structure?.entry : null;
    if (!entry) return null;
    return entryTask(c, world, it, entry, (x, z) => start.place(c, world, x, z, 0, it.tag ?? it.id), { t0: a.t ?? 0, data: a.data });
  };
}

registerAbility({
  id: 'timeBomb', label: 'Time bomb', icon: '⏲', hotkey: 'b', roles: ['sapper'], item: 'timeBomb', targeting: 'self',
  order: 31, visibleToEnemies: true, noiseRadius: W.timeBomb.noise, noiseKind: 'explosion',
  canUse: (c) => onFoot(c),
  // next to a bunker with an entrance (abilities/bunker-entry.js): he walks round to it first and sets it inside
  selfApproach: (c, world) => bunkerApproach(world, c), range: ENTRY_REACH - 0.2,
  start: plantBomb('time'),
  resume: resumeBomb('time'),
});

registerAbility({
  id: 'remoteBomb', label: 'Remote bomb', icon: '📡', hotkey: 'b', roles: ['sapper'], item: 'remoteBomb', targeting: 'self',
  order: 32, visibleToEnemies: true,
  canUse: (c) => onFoot(c),
  // next to a bunker with an entrance (abilities/bunker-entry.js): he walks round to it first and sets it inside
  selfApproach: (c, world) => bunkerApproach(world, c), range: ENTRY_REACH - 0.2,
  start: plantBomb('remote'),
  resume: resumeBomb('remote'),
});

/** Remote bombs planted by `c` still waiting (not gone off, taken back or already fired), oldest first. */
export function plantedRemotes(world, c) {
  return world.interactables.filter((b) => b.interactKind === 'bomb' && b.bombKind === 'remote' && b.placed && b.planter === c && b.fuse === Infinity)
    .sort((a, b) => a.seq - b.seq);
}

registerAbility({
  id: 'detonate', label: 'Detonator', icon: '⚡', hotkey: 'a', roles: ['sapper'], item: 'detonator', targeting: 'none',
  order: 33, visibleToEnemies: false, noiseRadius: W.remoteBomb.noise, noiseKind: 'explosion',
  canUse: (c, t, world) => (plantedRemotes(world, c).length ? true : 'No bombs planted.'),
  start(c, t, world) {
    const [bomb] = plantedRemotes(world, c);
    if (!bomb) return null;
    bomb.detonate(A.remoteDelay);
    world.events.emit('bomb:detonate', { unit: c });
    return null; // instant (the charge keeps its own 0.2 s radio delay)
  },
});

// ---------------------------------------------------------------- taking a charge back (house rule recoverCharges)

const TK = A.chargeTake;
/** m: he kneels this far short of the charge, facing it (as at a bunker's charge spot, bunker-entry KNEEL_OFF). */
const TAKE_KNEEL = 0.45;
/** s: his short shuffle onto the kneeling spot, inside the take (cutters: 0.35 s). */
const TAKE_SETTLE = 0.3;

/** A placed charge (the Bomb interactable) or null. */
export const chargeOf = (t) => (t?.kind === 'interactable' && t.interactKind === 'bomb' ? t : null);

/** The bunker a charge was set inside and its entry, while the bunker stands; null for a charge in the open. */
export function chargeBunker(world, bomb) {
  if (bomb?.insideOf == null || !world) return null;
  const it = (world.interactables || []).find((i) => i.bunker && !i.destroyed && !i.removed && (i.tag ?? i.id) === bomb.insideOf);
  const entry = it ? entryOf(it) : null;
  return entry ? { it, entry } : null;
}

/** Why `c` cannot take charge `b` back (now, or by walking there), or true. */
export function takeAllowed(c, b, world = c.world) {
  if (!chargeOf(b)) return 'Nothing to take.';
  const f = onFoot(c);
  if (f !== true) return f;
  if (c.carrying) return 'Drop it first.';
  const u = b.canUse(c); // only the Sapper, only under recoverCharges, only while it is there and not going off
  if (u !== true) return u;
  // right below / above it (a charge on the dam crest, he at its foot): not from here
  if (!chargeBunker(world, b) && Math.hypot(b.x - c.x, b.z - c.z) <= TK.reach + 0.3 && Math.abs((b.y || 0) - (c.y || 0)) > 1.0) return "Can't reach it from here.";
  return true;
}

/** The charge is back in his knapsack: the HUD line and his "Sorted, that." (the sound: audio bomb:disarmed). */
function recovered(world, c, bomb) {
  say(world, c, `${bomb.bombKind === 'time' ? 'time bomb back in the knapsack — the clock is stopped' : 'remote charge back in the knapsack'}.`, 'info');
  bark(world, c, 'act_ok');
}

/** Take it now (the grab frame): false when it went (off) in the meantime. */
function grab(c, bomb, world) {
  const ok = takeAllowed(c, bomb, world);
  if (ok !== true) {
    if (bomb.placed) say(world, c, ok);
    return false;
  }
  if (!bomb.take(c)) return false;
  recovered(world, c, bomb);
  return true;
}

/**
 * The take in the open (or resumed at `t0`): he shuffles onto a spot TAKE_KNEEL short of the charge, square to it,
 * kneels (`take_charge`: the plant played back), takes it at TK.grab — the clock stops, it leaves the ground and goes
 * into his knapsack in the same instant — and stands up again by TK.dur. Interrupted before the grab, it stays (ticking).
 */
function takeTask(c, bomb, world, t0 = 0) {
  const from = { x: c.x, z: c.z, h: c.heading };
  const dx = bomb.x - c.x, dz = bomb.z - c.z, d = Math.hypot(dx, dz);
  let to = { x: c.x, z: c.z };
  if (d > TAKE_KNEEL + 0.05) {
    const p = { x: bomb.x - (dx / d) * TAKE_KNEEL, z: bomb.z - (dz / d) * TAKE_KNEEL };
    if (world.grid.walkableAt(p.x, p.z) && Math.hypot(p.x - c.x, p.z - c.z) <= 0.8) to = p;
  }
  const face = d > 1e-3 ? Math.atan2(dz, dx) : c.heading;
  if (t0 < TK.dur) c.playAction('take_charge', TK.dur - t0);
  return timedTask({
    dur: TK.dur, t0,
    tick: (dt, tt) => {
      if (tt > TAKE_SETTLE + 0.05) return undefined;
      const k = Math.min(1, tt / TAKE_SETTLE), e = k * k * (3 - 2 * k);
      if (from.x !== to.x || from.z !== to.z) { c.x = from.x + (to.x - from.x) * e; c.z = from.z + (to.z - from.z) * e; }
      const dh = Math.atan2(Math.sin(face - from.h), Math.cos(face - from.h));
      c.heading = from.h + dh * e;
      return undefined;
    },
    steps: [{ at: TK.grab, fn: () => grab(c, bomb, world) }],
    save: () => ({ charge: bomb.id }),
  });
}

/** A charge set inside a bunker: he goes in again the way he went in to set it, kneels, takes it and comes out. */
function bunkerTakeTask(c, bomb, world, b, { t0 = 0, data = null } = {}) {
  return entryTask(c, world, b.it, b.entry, () => {
    if (!grab(c, bomb, world) && !bomb.taken) say(world, c, 'nothing to take — it is gone.');
    return true; // whatever he found, he walks back out
  }, { t0, data, anim: 'take_charge', actAt: TK.grab, actDur: TK.dur, save: () => ({ charge: bomb.id }) });
}

registerAbility({
  id: 'takeCharge', label: 'Take back charge', icon: '✋', hotkey: null, roles: ['sapper'], houseRule: 'recoverCharges', notOriginal: true,
  targeting: 'interactable', cursor: 'hand', order: 36, group: 'hand',
  // taking a charge back is handling explosives, as visible as setting one (a held man doing it attacks, §4.5)
  visibleToEnemies: true,
  // in the open: to the charge (his hands within reach of it); set inside a bunker: to the outer end of its entry path
  range: (c, t, world) => (chargeBunker(world ?? c.world, t) ? ENTRY_REACH - 0.2 : TK.reach),
  hipsReach: true, // a crawler comes up with his hips to it (he kneels beside it, not 0.8 m short of his hands' reach)
  approachPoint(c, t, world) {
    if (!t?.placed) return { x: c.x, z: c.z }; // gone off (or taken) on his way: he stops there, and canUse says why
    const b = chargeBunker(world, t);
    return b ? { x: b.entry.path[0][0], z: b.entry.path[0][1] } : t;
  },
  canUse: (c, t, world) => takeAllowed(c, t, world ?? c.world),
  start(c, t, world) {
    const b = chargeBunker(world, t);
    return b ? bunkerTakeTask(c, t, world, b) : takeTask(c, t, world);
  },
  // save / load: a take inside a bunker resumes its walk (he must not be left in there); in the open it resumes too,
  // before the grab (after it the charge is already in the knapsack)
  resume(c, t, world, a) {
    const bomb = chargeOf(a?.data?.charge != null ? world.byId(a.data.charge) : t);
    if (a?.data?.bunker != null) {
      const it = world.interactables.find((i) => (i.tag ?? i.id) === a.data.bunker);
      const entry = it && !it.destroyed ? entryOf(it) : null;
      if (!entry) return null;
      // (taken before the save: the step is past, he only walks back out)
      return entryTask(c, world, it, entry, () => {
        if (bomb?.placed) grab(c, bomb, world);
        return true;
      }, { t0: a.t ?? 0, data: a.data, anim: 'take_charge', actAt: TK.grab, actDur: TK.dur, save: () => ({ charge: a.data.charge }) });
    }
    if (!bomb?.placed || (a.t ?? 0) >= TK.grab) return null;
    return takeTask(c, bomb, world, a.t ?? 0);
  },
});

registerAbility({
  id: 'grenade', label: 'Grenade', icon: '💣', hotkey: 'e', roles: ['sapper'], item: 'grenade', targeting: 'point', cursor: 'grenade',
  order: 34, visibleToEnemies: true, noiseRadius: W.grenade.noise, noiseKind: 'explosion', range: W.grenade.range, ranged: true,
  canUse(c, t, world) {
    const f = onFoot(c);
    if (f !== true) return f;
    if (!t) return 'Pick a spot.';
    return inReach(world, c, t, W.grenade.range); // lobbed over walls: range only, no LOS
  },
  start(c, t, world) {
    const T = W.grenade.throwTime;
    c.playAction('throw', T);
    return timedTask({ dur: T, steps: [{ at: T, fn: () => {
      if (!c.consume('grenade')) return false;
      world.add(new Grenade({ from: { x: c.x, z: c.z }, to: { x: t.x, z: t.z }, thrower: c }));
      return true;
    } }] });
  },
});

/** Fence cells (B.FENCE) within `r` of (x, z): [{k, i, j}]. */
function fenceCells(grid, x, z, r) {
  const out = [];
  const c0 = grid.worldToCell(x - r, z - r), c1 = grid.worldToCell(x + r, z + r);
  for (let j = c0.j; j <= c1.j; j++) for (let i = c0.i; i <= c1.i; i++) {
    if (!grid.inBounds(i, j)) continue;
    const k = grid.idx(i, j);
    if (grid.block[k] !== B.FENCE) continue;
    const p = grid.cellCenter(i, j);
    if (Math.hypot(p.x - x, p.z - z) <= r) out.push({ k, i, j, x: p.x, z: p.z });
  }
  return out;
}

/** The mission structure (def) owning grid cell k, via world.structures (map-builder). */
export function structureAtCell(world, k) {
  const owner = world.grid.owner[k];
  if (!owner || !world.structures) return null;
  for (const [id, s] of world.structures) if (s.owner === owner) return { id, ...s };
  return null;
}

/** The fence cell nearest the clicked point (within 0.9 m). */
function fenceAt(world, t) {
  const cells = fenceCells(world.grid, t.x, t.z, 0.9);
  cells.sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z));
  return cells[0] || null;
}

/** Sign of a horizontal normal, the same whichever code computes it: by x, else by z (grid fenceHole side 1 / 2). */
export const normalSign = (nx, nz) => (nx > 1e-3 ? 1 : nx < -1e-3 ? -1 : nz >= 0 ? 1 : -1);

/**
 * Where the cutters go in: the wire's line through the fence cells within 1.5 m of `cell` (principal axis), the
 * clicked point projected on it (the hole's centre), and the normal pointing to `from` (his side).
 * @returns {{x, z, tx, tz, nx, nz}}
 */
export function holeSite(world, cell, click, from) {
  const near = fenceCells(world.grid, cell.x, cell.z, 1.5);
  let cx = 0, cz = 0;
  for (const f of near) { cx += f.x; cz += f.z; }
  cx /= near.length || 1; cz /= near.length || 1;
  let sxx = 0, sxz = 0, szz = 0;
  for (const f of near) { const dx = f.x - cx, dz = f.z - cz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  let tx, tz;
  if (near.length >= 3 && sxx + szz > 1e-6) {
    const a = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    tx = Math.cos(a); tz = Math.sin(a);
  } else { // a lone cell: across his line to it
    const dx = cell.x - from.x, dz = cell.z - from.z, d = Math.hypot(dx, dz) || 1;
    tx = -dz / d; tz = dx / d;
  }
  const p = click || cell, u = (p.x - cx) * tx + (p.z - cz) * tz;
  const x = cx + tx * u, z = cz + tz * u;
  let nx = -tz, nz = tx;
  if ((from.x - x) * nx + (from.z - z) * nz < 0) { nx = -nx; nz = -nz; }
  return { x, z, tx, tz, nx, nz };
}

/**
 * Where the hole goes and which fence cells it opens. The site (holeSite) moves along the wire, at most 1 m, until no
 * fence post (world.fencePosts {x, z, r, clear}: the wire layer's posts, map-builder) stands within the hole or where
 * its flaps fold back (the post's `clear`, else A.cutHole.postClear, of its centre). The hole opens the fence cell nearest the site; it is then centred on that
 * cell, so a man walking through on his path (through the cell) stays inside the drawn opening, ~1 m wide.
 * @returns {{site: {x, z, tx, tz, nx, nz}, cells: {k, x, z}[]}} cells: nearest first
 */
export function planHole(world, cell, click, from) {
  const g = world.grid, H = A.cutHole;
  let site = holeSite(world, cell, click, from);
  const s0 = site;
  const posts = (world.fencePosts || []).map((p) => ({ u: (p.x - site.x) * site.tx + (p.z - site.z) * site.tz, v: (p.x - site.x) * site.nx + (p.z - site.z) * site.nz, c: (p.clear ?? H.postClear) + (p.r ?? 0.05) }))
    .filter((p) => Math.abs(p.v) < 0.35 && Math.abs(p.u) < p.c + 1.2);
  // the free stretch of wire round the site (along the wire from it): between the nearest posts below and above it
  const lo = Math.max(-Infinity, ...posts.filter((p) => p.u <= 0).map((p) => p.u + p.c));
  const hi = Math.min(Infinity, ...posts.filter((p) => p.u > 0).map((p) => p.u - p.c));
  if (posts.length) {
    const du = lo <= hi ? Math.min(Math.max(0, lo), hi) : (lo + hi) / 2;
    const shift = Math.max(-1, Math.min(1, du));
    if (shift) site = { ...site, x: site.x + site.tx * shift, z: site.z + site.tz * shift };
  }
  const uOf = (c) => (c.x - s0.x) * s0.tx + (c.z - s0.z) * s0.tz;
  const cells = fenceCells(g, site.x, site.z, 1.0).sort((a, b) => Math.hypot(a.x - site.x, a.z - site.z) - Math.hypot(b.x - site.x, b.z - site.z));
  // (the nearest cell still on the free stretch, when there is one: the hole is centred on it)
  const i = lo <= hi ? cells.findIndex((c) => uOf(c) >= lo - 1e-6 && uOf(c) <= hi + 1e-6) : -1;
  if (i > 0) cells.unshift(...cells.splice(i, 1));
  if (cells.length) {   // centred on that cell (projected on the wire)
    const c = cells[0], u = (c.x - site.x) * site.tx + (c.z - site.z) * site.tz;
    site = { ...site, x: site.x + site.tx * u, z: site.z + site.tz * u };
  }
  return { site, cells };
}

/**
 * Open the hole in the nav grid: the planned fence cells (planHole), nearest first, become fenceHole cells — open to
 * anyone on foot — until a man walks upright from one side to the other (one cell, most often; never more than three).
 * Side 1 / 2 = which way the flaps were folded (normalSign of the normal towards him: he pulls them aside;
 * art/wire-obstacles.js).
 * @returns {number[]} the cells opened
 */
export function cutHoleCells(world, site, cells = null) {
  const g = world.grid, side = normalSign(site.nx, site.nz) > 0 ? 1 : 2, opened = [];   // (pulled aside towards him)
  const list = cells || fenceCells(g, site.x, site.z, 1.0).sort((a, b) => Math.hypot(a.x - site.x, a.z - site.z) - Math.hypot(b.x - site.x, b.z - site.z));
  for (const f of list.slice(0, 3)) {
    if (g.block[f.k] !== B.FENCE) continue;
    g.setFenceHole(f.k, side); opened.push(f.k);
    g.version++;
    const a = { x: site.x + site.nx * 1.1, z: site.z + site.nz * 1.1 }, b = { x: site.x - site.nx * 1.1, z: site.z - site.nz * 1.1 };
    const p = world.findPath(a.x, a.z, b.x, b.z, { maxNodes: 4000, nearRadius: 0.8 });
    if (p && pathLength(p) < 3.5) break;
  }
  return opened;
}

/** The cut seen by the visuals (art/wire-cut.js): plain data, the sim never reads it back. */
function cutState(c, world, phase, site, extra = {}) {
  if (world && phase === 'done') world._irreversibleVisual = true;
  c.cutWire = { phase, t0: world.time ?? 0, dur: A.cutters, x: site.x, z: site.z, nx: site.nx, nz: site.nz, tx: site.tx, tz: site.tz,
    prone: c.stance === 'crawl', ...extra };
  return c.cutWire;
}

registerAbility({
  id: 'cutters', label: 'Wire cutters', icon: '✂', hotkey: 'w', roles: ['sapper'], item: 'wireCutters', targeting: 'point', cursor: 'cutters',
  order: 35, visibleToEnemies: true,
  // walks (crawls) up to the wire on his own side, where he kneels to it (CONFIG cutHole.standoff), never round to the
  // far side
  approachPoint(c, t, world) {
    const f = t && fenceAt(world, t);
    if (!f) return t;
    const s = planHole(world, f, t, c).site;
    for (let o = A.cutHole.standoff; o <= 2; o += 0.25) {
      const p = { x: s.x + s.nx * o, z: s.z + s.nz * o };
      if (world.grid.walkableAt(p.x, p.z)) return p;
    }
    return { x: f.x, z: f.z };
  },
  range: 0.45,
  hipsReach: true,   // a crawler too comes up with his hips to the spot (no 0.8 m hand reach, Commando._updatePending)
  canUse(c, t, world) {
    const f = onFoot(c);
    if (f !== true) return f;
    const cell = t && fenceAt(world, t);
    if (!cell) return 'Pick a wire fence.';
    const s = structureAtCell(world, cell.k);
    if (s?.def?.reinforced) return 'Reinforced wire: the cutters are useless.';
    return true;
  },
  // He settles at the wire and kneels (or comes up onto his knees if he crawled up), snips the lower strands, stands
  // up for the top ones — the first snip finds out whether it is live — and pulls the cut flaps aside: the hole opens
  // then, an opening a man walks through upright (grid fenceHole). The rest of the fence stands.
  start(c, t, world) {
    const dur = A.cutters, H = A.cutHole;
    const cell = fenceAt(world, t);
    const plan = planHole(world, cell, t, c), site = plan.site;
    const prone = c.stance === 'crawl';
    const off = H.standoff;
    const from = { x: c.x, z: c.z, h: c.heading };
    // (the nearest walkable spot square to the hole: the wire's grid cells can be a cell thick each side of it; the
    // kneeling body is drawn the last bit in, art/wire-cut.js)
    let to = { x: c.x, z: c.z };
    for (let o = off; o <= off + 0.8; o += 0.05) {
      const p = { x: site.x + site.nx * o, z: site.z + site.nz * o };
      if (world.grid.walkableAt(p.x, p.z) && Math.hypot(p.x - c.x, p.z - c.z) <= 1.2) { to = p; break; }
    }
    const face = Math.atan2(-site.nz, -site.nx);
    cutState(c, world, 'cut', site, { prone });
    c.playAction('use', dur);
    let shocked = false;
    const snip = (i) => () => {
      world.events.emit('device', { id: 'cutters', sfx: 'cutters_snip', x: site.x, z: site.z, on: true });
      if (i > 0) return true;
      const s = structureAtCell(world, cell.k);
      const fenceId = s?.id;
      const live = (s?.def?.electric || s?.def?.variant === 'electric') && (world.fencePower?.get(fenceId) ?? s.def.powered !== false);
      if (!live) return true;
      shocked = true;
      c.takeDamage(A.electricDmg, null, 'electric');
      world.events.emit('device', { id: fenceId, sfx: 'electric_zap', x: cell.x, z: cell.z, on: true });
      world.events.emit('bark', { unit: c, line: 'hurt' });
      return false;
    };
    return timedTask({
      dur,
      // settling in (0.35 s): a short shuffle to the wire, square to it
      tick: (dt, tt) => {
        const k = Math.min(1, tt / 0.35), e = k * k * (3 - 2 * k);
        if (tt <= 0.4 && (from.x !== to.x || from.z !== to.z)) { c.x = from.x + (to.x - from.x) * e; c.z = from.z + (to.z - from.z) * e; }
        if (tt <= 0.4) { const dh = Math.atan2(Math.sin(face - from.h), Math.cos(face - from.h)); c.heading = from.h + dh * e; }
      },
      onCancel: () => { if (c.cutWire?.phase === 'cut') cutState(c, world, 'abort', c.cutWire); },
      onEnd: (r) => { if (r === 'failed' && c.cutWire?.phase === 'cut') cutState(c, world, shocked ? 'shock' : 'abort', c.cutWire); },
      steps: [
        ...H.snips.map((at, i) => ({ at, fn: snip(i) })),
        { at: H.peel, fn: () => {
          const s = structureAtCell(world, cell.k);
          cutHoleCells(world, site, plan.cells);
          // (no `owner`: the fence stands — its nav, overhead, standing and body stamps stay; map-builder clears an
          // owner's stamps on structure:destroyed. The hole's cells are open whatever the stamps: grid.isWalkable)
          world.events.emit('structure:destroyed', { id: s?.id ?? 'fence', type: 'fence-gap', hole: true, x: site.x, z: site.z });
          return true;
        } },
        { at: dur, fn: () => { cutState(c, world, 'done', c.cutWire); return true; } },
      ],
    });
  },
});
