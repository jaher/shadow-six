/**
 * World — container for one running mission: entities, NavGrid, events, RNG, spatial queries,
 * noise and area damage. Deliberately free of three.js imports (the scene is passed in), so the
 * simulation can run in Node tests with a stub scene.
 * See docs/ARCHITECTURE.md § World.
 * @module world/world
 */

import { NavGrid, T_NAMES, T, B } from './grid.js';
import { findPath } from './pathfinding.js';
import { EventBus } from '../core/events.js';
import { Rng } from '../core/math.js';
import { CONFIG, rulesFor } from '../config.js';
import { resolveHouseRules } from '../core/house-rules.js';
import { NULL_PHYSICS } from '../physics/null-physics.js';
import { WindField } from './wind.js';
import { doubleFields, anyFields } from '../core/shapes.js';
import { FireField } from './fires.js';

/** Spatial hash bucket size (m). */
const HASH_CELL = 4;

/**
 * The 'noise' event (World.emitNoise). Its `source` is whoever made the noise — a man, a barrel, a vehicle, a structure —
 * and its numbers are whole or not: two throwaway events here give every field all its kinds before play (core/shapes.js),
 * where a blast's first structure after a mission of men's shots widened `source` mid-tick and threw away the optimised
 * hearing code (EnemyBrain.hears, _onNoise). Nothing reads them. (Without `extra`, a plain literal: one shape for this
 * site from its first run — a spread's cold first runs build their objects another way, another shape.)
 */
function noiseEvent(extra, x, z, radius, kind, level, source) {
  return extra ? { ...extra, x, z, radius, kind, level, source } : { x, z, radius, kind, level, source };
}
noiseEvent(null, 0, 0, 0, '', 0, {});
noiseEvent(null, 0.5, 0.5, 0.5, '', 0.5, []);

/** Nobody near: one shared, frozen empty list (World.entitiesInRadius). */
const NO_ENTITIES = Object.freeze([]);
/** A path's own copy (its points and their link records): an answer given twice is never shared. */
function copyPath(p) {
  return p ? p.map((q) => (q.link ? { ...q, link: { ...q.link } } : { ...q })) : p;
}

export class World {
  /**
   * @param {object} opts
   * @param {object} [opts.game]      owning Game (null in unit tests)
   * @param {{add:Function, remove:Function}} [opts.scene] THREE.Scene (or a stub with add/remove)
   * @param {EventBus} [opts.events]  shared bus (created when omitted)
   * @param {[number, number]} opts.size [W, D] metres
   * @param {number} [opts.seed]
   * @param {object} [opts.mission]  mission definition this world was built from
   */
  constructor({ game = null, scene = null, events = null, size, seed = CONFIG.sim.seed, mission = null }) {
    this.game = game;
    this.scene = scene;
    this.events = events || new EventBus();
    this.mission = mission;
    /** Campaign id ('BEL' | 'BCD') and its ruleset (CONFIG.rulesets); systems check world.rules.* flags. */
    this.campaign = mission?.campaign || 'BEL';
    this.rules = rulesFor(this.campaign);
    /** House rules (bodies-design §0.3): not in the 1998 original; the Game re-resolves it with the options. */
    this.house = resolveHouseRules({ mission });
    /** Blast / ragdoll physics (src/physics): a null object until Game.loadMission awaits createPhysics(). */
    this.physics = NULL_PHYSICS;
    this.width = size[0];
    this.depth = size[1];
    this.grid = new NavGrid(size[0], size[1]);
    this.rng = new Rng(seed);
    doubleFields(this, 0, 'time'); // (fractional from the first tick: a double-valued field from the start — core/shapes.js)
    this.tick = 0;
    /** Mission wind (step 4w): pure function of (x, z, sim time) — deterministic, frozen while paused. */
    this.wind = WindField.forMission(mission || {}, { W: size[0], D: size[1], seed: (seed >>> 0) % 997 + 1 });
    this.wind.events = this.events; // 'wind:flag' (halyard clank) etc.
    /** Mission clock (s) for scoring (§8.2): sim time spent in 'playing'; saved with the game. */
    doubleFields(this, 0, 'clock');
    /** Number of 20 Hz tick-integer rule ticks run so far (§10.1). */
    this.belTick = 0;
    doubleFields(this, 0, '_belAcc');
    this._belSubs = [];

    /** @type {import('../entities/entity.js').Entity[]} */
    this.entities = [];
    this.commandos = [];
    this.enemies = [];
    this.vehicles = [];
    this.projectiles = [];
    this.interactables = [];
    this.props = [];
    /** Mission objectives with runtime state: {...def, done, failed}. */
    this.objectives = [];
    this.stats = { kills: 0, alarms: 0, shots: 0, shotsHit: 0, startTime: 0, damageTaken: 0, knifeKills: 0 };
    this.stats.alarms = 1; this.stats.alarms = 0; // (changes — the first alarm came in a blast's tick)
    /** Systems attached by the Game (may be null in unit tests). */
    this.fx = null;
    this.alarm = null;
    /** (spawn) → Vehicle; installed by the Game (see spawnVehicle). */
    this.vehicleFactory = null;
    this.extraction = null;

    this._byId = new Map();
    this._hash = new Map();
    this._subs = [];
    anyFields(this, [], '_removals'); // (rewritten at each tick's removals: written to from the start, core/shapes)
    /** What burns (world/fires.js): the sim's fires, stamped on grid.fire while they burn (the enemies keep out). */
    this.fires = new FireField(this);
    this.fires.addMissionFx(mission); // (campfires the mission lights: they burn all mission)

    // (caches and transient records other modules keep on the world — placement, avoidance, body clearance, the AI's
    // per-tick budgets, knife / raft / spy acts, flyovers, set pieces — declared here, undefined until first used as when
    // absent: the world keeps one hidden-class shape; a field first added in play threw away the optimised code of
    // everything that reads the world)
    this._ownerH = undefined; this._shiftFr = undefined; this._bodyMovers = undefined; this._avoidCache = undefined;
    this._shotThrough = undefined; this._boomLines = undefined; this._vehicleAI = undefined;
    this._investBudget = undefined; this._routeBudget = undefined; this.knifeKills = undefined;
    this.raftActs = undefined; this.spyActs = undefined; this.flyovers = undefined; this.setpieces = undefined; this._pathMemos = undefined;
    this._spMeshes = undefined;
    anyFields(this, undefined, '_investBudget'); // (set by the first investigation — a blast's: known to change)
  }

  // ------------------------------------------------------------ events

  /**
   * Subscribe to the event bus for the lifetime of this world (auto-unsubscribed by dispose()).
   * @returns {() => void}
   */
  listen(type, fn) {
    const off = this.events.on(type, fn);
    this._subs.push(off);
    return off;
  }

  /** listen() for a handler that only draws or sounds (EventBus.onLate: may run at the next frame's draw). */
  listenLate(type, fn, capture = null) {
    const off = this.events.onLate ? this.events.onLate(type, fn, capture) : this.events.on(type, fn);
    this._subs.push(off);
    return off;
  }

  // ------------------------------------------------------------ entities

  /**
   * Add an entity: registers it in the typed lists, the id map and adds `entity.object3d` to the scene.
   * @template {import('../entities/entity.js').Entity} E
   * @param {E} entity
   * @returns {E}
   */
  add(entity) {
    entity.world = this;
    this.entities.push(entity);
    this._listFor(entity.kind)?.push(entity);
    this._byId.set(entity.id, entity);
    if (entity.tag) this._byId.set(entity.tag, entity);
    if (entity.object3d && this.scene) this.scene.add(entity.object3d);
    entity.onAdded?.(this);
    this._hashInsert(entity);
    return entity;
  }

  /**
   * Remove an entity immediately (object3d leaves the scene, entity.dispose() is called).
   * During a tick prefer `removeLater()`.
   */
  remove(entity) {
    const i = this.entities.indexOf(entity);
    if (i >= 0) this.entities.splice(i, 1);
    const list = this._listFor(entity.kind);
    if (list) {
      const j = list.indexOf(entity);
      if (j >= 0) list.splice(j, 1);
    }
    this._byId.delete(entity.id);
    if (entity.tag) this._byId.delete(entity.tag);
    if (entity.object3d && this.scene) this.scene.remove(entity.object3d);
    entity.dispose?.();
    entity.removed = true;
  }

  /** Queue removal at the end of the current tick. */
  removeLater(entity) {
    entity.removed = true;
    this._removals.push(entity);
  }

  /** Flush queued removals (called by the Game at the end of each tick). */
  flushRemovals() {
    if (!this._removals.length) return;
    const list = this._removals;
    this._removals = [];
    for (const e of list) this.remove(e);
  }

  _listFor(kind) {
    switch (kind) {
      case 'commando': return this.commandos;
      case 'enemy': return this.enemies;
      case 'vehicle': return this.vehicles;
      case 'projectile': return this.projectiles;
      case 'interactable': return this.interactables;
      case 'prop': return this.props;
      default: return null;
    }
  }

  /**
   * Look up an entity by numeric id or by mission tag (string id from mission data).
   * @param {number|string} id
   */
  byId(id) {
    return this._byId.get(id) ?? (typeof id === 'string' && /^\d+$/.test(id) ? this._byId.get(Number(id)) : undefined) ?? null;
  }

  // ------------------------------------------------------------ spatial hash

  /** Collision-free bucket key (XOR hashing could merge buckets and report an entity twice). */
  // (a small-integer key, ±16 km of 4 m cells: the old (ix + 32768) · 65536 + … was past V8's small-integer range, a
  // boxed number per bucket asked for, for every query of every man every tick)
  _key(ix, iz) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  _hashInsert(e) {
    const k = this._key(Math.floor(e.x / HASH_CELL), Math.floor(e.z / HASH_CELL));
    let b = this._hash.get(k);
    if (!b) this._hash.set(k, (b = { a: [], n: 0, hi: 0 }));
    b.a[b.n++] = e;
  }

  /** Rebuild the coarse spatial hash (once per tick, before entity updates). */
  rebuildSpatial() {
    // (each bucket keeps its array and a fill count: emptying the arrays freed their store and every tick grew it again)
    for (const b of this._hash.values()) { b.hi = Math.max(b.hi, b.n); b.n = 0; }
    for (const e of this.entities) if (!e.removed) this._hashInsert(e);
    for (const b of this._hash.values()) { for (let q = b.n; q < b.hi; q++) b.a[q] = null; b.hi = b.n; } // (no stale references)
  }

  /**
   * Entities whose position is within r of (x, z). Positions are as of the last rebuildSpatial()
   * bucket assignment, distances use current positions.
   * @param {(e: any) => boolean} [filterFn]
   * @returns {any[]}
   */
  entitiesInRadius(x, z, r, filterFn) {
    // (a list only once someone is found — one shared, frozen empty list otherwise: asked for every man every tick, and
    // its callers only read, filter or sort it)
    let out = NO_ENTITIES;
    const r2 = r * r;
    const pad = 1; // entities may have moved up to a bucket since the last rebuild
    const i0 = Math.floor((x - r) / HASH_CELL) - pad, i1 = Math.floor((x + r) / HASH_CELL) + pad;
    const j0 = Math.floor((z - r) / HASH_CELL) - pad, j1 = Math.floor((z + r) / HASH_CELL) + pad;
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.entities.length * 2) {
      for (const e of this.entities) {
        const dx = e.x - x, dz = e.z - z;
        if (!e.removed && dx * dx + dz * dz <= r2 && (!filterFn || filterFn(e))) { if (out === NO_ENTITIES) out = []; out.push(e); }
      }
      return out;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const b = this._hash.get(this._key(i, j));
        if (!b) continue;
        for (let q = 0, a = b.a; q < b.n; q++) {
          const e = a[q], dx = e.x - x, dz = e.z - z;
          if (!e.removed && dx * dx + dz * dz <= r2 && (!filterFn || filterFn(e))) { if (out === NO_ENTITIES) out = []; out.push(e); }
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------ spawning

  /**
   * Spawn a vehicle / emplacement (VEHICLES API). Uses `world.vehicleFactory(spawn)` (set by the Game
   * from entities/vehicle.js createVehicle/Vehicle; the world itself stays free of three.js imports).
   * @param {string} type VEHICLE_DEFAULTS key ('truck', 'tank', 'patrolboat', 'mgNest', 'cannon', …)
   * @param {object} [opts] mission vehicle spawn fields {x, z, heading, id, crew, driveable, …}
   * @returns {import('../entities/vehicle.js').Vehicle}
   */
  spawnVehicle(type, opts = {}) {
    if (!this.vehicleFactory) throw new Error('world.vehicleFactory not set');
    const v = this.vehicleFactory({ ...opts, vehicleType: type });
    this.add(v);
    return v;
  }

  // ------------------------------------------------------------ time base (§10.1)

  /**
   * Subscribe to the BEL tick-integer scheduler: `fn(dt20, belTick)` runs once every 1/belTickHz s of
   * sim time (every 3rd step at 60 Hz / 20 Hz) with dt20 = 0.05, AFTER enemies/perception update in
   * Game.step. Use it for the nervousness update (§4.5), N decay and decoy pulse cadence.
   * @param {(dt20: number, belTick: number) => void} fn
   * @returns {() => void} unsubscribe
   */
  onBelTick(fn) {
    this._belSubs.push(fn);
    this._belSnap = null;
    return () => {
      const i = this._belSubs.indexOf(fn);
      if (i >= 0) { this._belSubs.splice(i, 1); this._belSnap = null; }
    };
  }

  /** Advance the BEL tick scheduler by one sim step (called by Game.step). @returns {number} ticks run */
  runBelTicks(dt) {
    const dt20 = 1 / CONFIG.sim.belTickHz;
    this._belAcc += dt;
    let n = 0;
    while (this._belAcc >= dt20 - 1e-9) {
      this._belAcc -= dt20;
      this.belTick++;
      n++;
      const subs = this._belSnap || (this._belSnap = this._belSubs.slice());
      for (let i = 0; i < subs.length; i++) {
        try { subs[i](dt20, this.belTick); } catch (err) { console.error('[world] belTick handler failed', err); }
      }
    }
    return n;
  }

  /**
   * Rewrite the grid's dynamic occluder layer (§4.2 OCLU): clear it, then every vehicle/entity with
   * `stampOccluder(grid)` stamps its footprint (grid.stampDynamic). Called by Game.step before any update.
   */
  refreshDynamicOccluders() {
    this.grid.clearDynamic();
    for (const e of this.entities) if (!e.removed && e.stampOccluder) e.stampOccluder(this.grid);
    this.fires.update(); // (fires that caught / burned down since the last tick: before anyone moves)
  }

  // ------------------------------------------------------------ queries

  /**
   * Path from (fromX, fromZ) to (toX, toZ) on the NavGrid.
   * @param {{swim?: boolean, allowWater?: boolean, maxNodes?: number, role?: string, dynamic?: boolean, noLinks?: boolean, noWalkLinks?: boolean, avoid?: Uint8Array, fire?: Uint8Array, nearRadius?: number}} [opts]
   *   avoid: keep-out cell mask (body clearance around vehicle hulls, world/body-clearance.js avoidMask)
   *   fire: grid.fire — keep out of the burning cells (the enemies: Enemy.pathQuery, world/fires.js)
   *   role: who walks (off-grid climb/ladder links are role-gated, see NavGrid.linkAllowed)
   *   noLinks: no climbing over off-grid links (e.g. a commando carrying a body, §3.4); the walked ones (stair links,
   *   planks) stay open unless noWalkLinks
   * @returns {{x:number, z:number, y?:number, link?:{id:number, kind:string}}[] | null}
   */
  findPath(fromX, fromZ, toX, toZ, opts = {}) {
    // (the same query twice in one tick — a guard swung round by the shot, the shell and the shout of one moment, a file
    // of men told the same way — is answered from the first: the grid has not moved. Not the dynamic layer's searches.)
    const memo = opts.dynamic ? null : this._pathMemo(opts.avoid);
    // (fire: the burning cells, world/fires.js — the enemies' searches, keyed by what burns)
    const fire = opts.fire && this.grid.fireCells > 0 ? opts.fire : null;
    const key = memo ? `${fromX},${fromZ},${toX},${toZ},${opts.role},${!!opts.noLinks},${!!opts.noWalkLinks},${!!(opts.swim || opts.allowWater)},${!!opts.dive},${opts.maxNodes},${opts.smooth},${!!opts.taut},${opts.nearRadius},${!!opts.lying}${fire ? `,f${this.grid.fireVersion}` : ''}` : null;
    if (memo && memo.has(key)) return copyPath(memo.get(key));
    const p = findPath(this.grid, fromX, fromZ, toX, toZ, {
      role: opts.role,
      dynamic: !!opts.dynamic,
      noLinks: !!opts.noLinks,
      noWalkLinks: !!opts.noWalkLinks,
      swim: !!(opts.swim || opts.allowWater),
      dive: !!opts.dive,
      maxNodes: opts.maxNodes ?? Math.max(40000, this.grid.size),
      smooth: opts.smooth,
      taut: !!opts.taut,
      avoid: opts.avoid,
      fire,
      nearRadius: opts.nearRadius,
      lying: !!opts.lying,
      // (failed searches are remembered for the rest of this tick: pathfinding failMemo — the same answers, at once)
      memo: this.tick,
    });
    if (memo) memo.set(key, copyPath(p));
    return p;
  }

  /** This tick's answered path queries for an avoid mask (by identity; null: none), cleared as the tick or grid moves. */
  _pathMemo(avoid) {
    let M = this._pathMemos;
    if (!M || M.tick !== this.tick || M.version !== this.grid.version) M = this._pathMemos = { tick: this.tick, version: this.grid.version, none: new Map(), byMask: new WeakMap() };
    if (!avoid) return M.none;
    let m = M.byMask.get(avoid);
    if (!m) M.byMask.set(avoid, (m = new Map()));
    return m;
  }

  /**
   * Ground info at a world point.
   * @returns {{terrain: string, terrainCode: number, block: number, walkable: boolean, water: boolean,
   *   shallow: boolean, bridge: boolean, height: number}}
   */
  groundAt(x, z) {
    const g = this.grid;
    const i = Math.floor(x / g.cell), j = Math.floor(z / g.cell);
    if (!g.inBounds(i, j)) {
      return { terrain: 'ground', terrainCode: T.GROUND, block: B.HIGH, walkable: false, water: false, shallow: false, bridge: false, height: 0 };
    }
    const k = g.idx(i, j);
    const t = g.terrain[k];
    const bridge = !!g.bridge[k];
    return {
      terrain: T_NAMES[t],
      terrainCode: t,
      block: g.block[k],
      walkable: g.isWalkable(i, j),
      water: t === T.WATER && !bridge,
      shallow: t === T.SHALLOW && !bridge,
      bridge,
      height: bridge ? (this.mission?.bridgeDeckHeight ?? 0) : 0,
    };
  }

  // ------------------------------------------------------------ noise & damage

  /**
   * Emit a noise event (§4.4). Perception decides who hears it (distance only, no occlusion).
   * Payload: {x, z, radius, kind, level, source}. `level` (1..3) defaults from CONFIG.stealth.noise[kind]
   * (legacy kinds: 'shot' → 2, 'explosion' → 3, others → 1).
   * @param {number} x
   * @param {number} z
   * @param {number} radius metres (MAP_WIDE for explosions)
   * @param {string} kind a CONFIG.stealth.noise key: 'pistol'|'rifle'|'smg'|'mg'|'explosion'|'decoy'|'halt'|
   *   'mandown'|'alarmShout'|'bark'|'spyUnmask'|'phone'|'horn' (legacy: 'shot', 'footsteps', …)
   * @param {any} [source] entity that made the noise
   * @param {number} [level]
   * @param {object} [extra] extra payload fields (e.g. `about` {x, z}: what an alarm shout is about)
   */
  emitNoise(x, z, radius, kind, source = null, level, extra = null) {
    const lv = level ?? CONFIG.stealth.noise[kind]?.level ?? (kind === 'explosion' ? 3 : kind === 'shot' ? 2 : 1);
    this.events.emit('noise', noiseEvent(extra, x, z, radius, kind, lv, source));
  }

  /**
   * Apply area damage (explosions). Linear falloff from full damage at the centre to 25% at the edge.
   * Affects living units, vehicles and destructible interactables/props with takeDamage().
   * @returns {any[]} entities damaged
   */
  damageRadius(x, z, radius, damage, source = null, kind = 'explosion') {
    const hit = this.entitiesInRadius(x, z, radius, (e) => typeof e.takeDamage === 'function' && e.alive !== false);
    for (const e of hit) {
      const d = Math.hypot(e.x - x, e.z - z);
      const amount = damage * (1 - 0.75 * Math.min(1, d / radius));
      e.takeDamage(amount, source, kind);
    }
    return hit;
  }

  // ------------------------------------------------------------ lifecycle

  /** Snapshot every entity for save games. */
  serialize() {
    return {
      campaign: this.campaign,
      time: this.time,
      tick: this.tick,
      clock: this.clock,
      belTick: this.belTick,
      belAcc: this._belAcc,
      rng: this.rng.snapshot,
      stats: { ...this.stats },
      objectives: this.objectives.map((o) => ({ id: o.id, done: !!o.done, failed: !!o.failed })),
      entities: this.entities.filter((e) => e.kind !== 'prop').map((e) => e.serialize()),
      grid: this.grid.serialize(),
      fires: this.fires.serialize(),
    };
  }

  /** Dispose every entity and unsubscribe world-scoped listeners. */
  dispose() {
    try { this.physics?.dispose?.(); } catch { /* presentation layer */ }
    this.physics = NULL_PHYSICS;
    for (const off of this._subs) off();
    this._subs.length = 0;
    for (const e of [...this.entities]) this.remove(e);
    this._hash.clear();
  }
}
