/**
 * Headless mission sim for solution scripts (no renderer): World + map grid + units + Alarm + objectives + the
 * scripted extraction, stepped in the Game.step order (src/game.js step). Mirrors tests/unit/abilsim.mjs, but uses
 * the mission's own seed and runs the objective / extraction checks like the game does.
 */
import * as THREE from 'three';
import { World } from '../../src/world/world.js';
import { buildMap } from '../../src/world/map-builder.js';
import { normalizeMission } from '../../src/missions/schema.js';
import { getMission } from '../../src/missions/index.js';
import { Commando } from '../../src/entities/commando.js';
import { Enemy } from '../../src/entities/enemy.js';
import { Vehicle } from '../../src/entities/vehicle.js';
import { Entity } from '../../src/entities/entity.js';
import { admitAtSpawn } from '../../src/entities/interactables.js';
import { Alarm } from '../../src/ai/alarm.js';
import { firstAidCarrier, FIRST_AID_DOSES, defaultInventory } from '../../src/items.js';
import { createObjectives, checkObjectives, updateExtractionVehicle, skipExtractionDrive } from '../../src/core/objectives.js';
import { CONFIG } from '../../src/config.js';
import '../../src/abilities/index.js';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createPhysics } from '../../src/physics/world-physics.js';
import { gunzipSync } from 'node:zlib';
import { importGrid, groundFn, visibilityTerrain } from './grid-snap.mjs';
import { applyExtras, applyVehicleDims, ownStructures } from './world-snap.mjs';

/**
 * The nav cache format (tools/solutions/navcache.mjs). 2: each cache navcache/<name>.json has a print record beside it,
 * navcache/<name>.print.json (printRecord): what it was taken against — every layer of the headless build, the
 * mission's authored data, and every file the browser read to build it. Version 1 caches carried only `fingerprint`
 * (block / navBlock / terrain) and later `elevPrint`, blind to the rest: M21's cache kept a parapet the user had
 * removed (elev only), and on 2026-12-04 every committed cache but E8's differed from a fresh build (canopy, overhang
 * and block-top layers, nav blocks in six) while passing as fresh. A cache without a version 2 record is stale.
 */
export const NAVCACHE_VERSION = 2;

const ROOT = new URL('../../', import.meta.url);
const sha = (x) => createHash('sha1').update(x).digest('hex').slice(0, 16);
/** JSON of anything a grid or mission holds (Sets, Maps, typed arrays as lists; a shared or cyclic object once).
 *  With `round = true` (used by missionPrint), non-integer floats are normalised to 12 significant digits (~1 pm) so
 *  1-ULP Math.sin/cos/atan2 differences across CPU architectures (x86_64 vs arm64) and V8 versions do not falsely
 *  invalidate committed nav caches while any real authored change still flips the hash. */
function plainJSON(v, round = false) {
  const seen = new WeakSet();
  return JSON.stringify(v, (k, x) => {
    if (round && typeof x === 'number' && Number.isFinite(x) && !Number.isInteger(x)) return +x.toPrecision(12);
    if (x && typeof x === 'object') {
      if (seen.has(x)) return '[seen]';
      seen.add(x);
      if (x instanceof Set) return [...x];
      if (x instanceof Map) return [...x];
      if (ArrayBuffer.isView(x)) return Array.from(x);
    }
    return typeof x === 'function' ? undefined : x;
  });
}
// (what moves in play — the vehicles' stamps, fires, cut holes and their counters — and the grid's memos and version
// counters: not what a map is; `overCells` is overLo's own index, rebuilt by importGrid)
const IN_PLAY = new Set(['dynamicBlock', 'fire', 'fenceHole', 'overCells']);
const DIMS = new Set(['width', 'depth', 'cell', 'cols', 'rows', 'size']);
const STAMPS = { _navStamps: 'stamps.nav', _hullStamps: 'stamps.hull', _solidStamps: 'stamps.solid', _overStamps: 'stamps.over' };

/**
 * A short print of each layer of grid `g`, by name: every typed layer the build made (terrain, block, bridge, owner,
 * underpass, elev, naturalElev, navBlock, visBlock, hullBlock, solid, overLo/overHi, softLo/softHi (tree canopy),
 * blockTop, noWalk, flatExtra, crawlStep, runOf, boatBlock… and any layer added later), the sets (levelOwners), the
 * flags (hullDrawn, deckWays) and sizes, the ramps, stair runs and flights, the four stamp tables and the links — all
 * importGrid (grid-snap.mjs) lays over a headless build, and more. A layer the build left null prints 'null' (one that
 * appears changes the print). Not printed: what moves in play (IN_PLAY), the `_` memos, the version counters.
 * One sha1 pass over the build's few MB: cheap next to a headless run.
 */
export function gridLayerPrints(g) {
  const out = {};
  for (const k of Object.keys(g).sort()) {
    const v = g[k];
    if (k in STAMPS) { out[STAMPS[k]] = sha(plainJSON(v)); continue; }
    if (k.startsWith('_') || IN_PLAY.has(k) || typeof v === 'function') continue;
    if (v == null) out[k] = 'null';
    else if (ArrayBuffer.isView(v)) out[k] = `${v.constructor.name}:${sha(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))}`;
    else if (typeof v === 'boolean') out[k] = String(v);
    else if (typeof v === 'number') { if (DIMS.has(k)) out[k] = String(v); } // (other numbers are counters: fireCells, bridgeVer…)
    else if (v instanceof Set) out[k] = sha(JSON.stringify([...v].sort()));
    else out[k] = sha(plainJSON(v));
  }
  return out;
}

/** One print of every layer of grid `g` (gridLayerPrints), tagged with the cache format. */
export function gridPrint(g) {
  return `v${NAVCACHE_VERSION}:${sha(JSON.stringify(gridLayerPrints(g)))}`;
}

/**
 * A print of mission `id`'s authored data (src/missions: getMission(id) as JSON — structures, terrain, trees, props,
 * spawns, vehicles, and its Easy / Hard variants). A cache is taken on the drawn map this data makes, and its spawn
 * spots are its units': any change to it makes the cache stale, even one the mesh-less build does not show (E2–E7's
 * caches were taken on older data that built the same mesh-less grid).
 */
export function missionPrint(id) {
  return sha(plainJSON(getMission(id), true));
}

const fileMemo = new Map();
/** Print of a repo file (path from the repo root; null when it is gone), memoised by its size and mtime. */
export function filePrint(path) {
  const u = new URL(path, ROOT);
  let st;
  try { st = statSync(u); } catch { return null; }
  const m = fileMemo.get(path);
  if (m && m.size === st.size && m.mtimeMs === st.mtimeMs) return m.h;
  const h = sha(readFileSync(u));
  fileMemo.set(path, { size: st.size, mtimeMs: st.mtimeMs, h });
  return h;
}

/**
 * The print record of a nav cache (navcache.mjs writes it beside the cache as <name>.print.json): the cache file's own
 * print, the headless build it applies to (`grid` and per layer `layers`), the mission's data (`data`), and `inputs`:
 * the print of every code, data and model file the browser fetched to build the map the cache was taken on (src/**,
 * vendor/**, assets/** .js/.mjs/.json/.glb…).
 */
export function printRecord({ id, variant, cacheText, grid, inputs }) {
  return { version: NAVCACHE_VERSION, mission: id, variant: variant ?? null, cache: sha(cacheText),
    grid: gridPrint(grid), data: missionPrint(id), layers: gridLayerPrints(grid),
    inputs: Object.fromEntries([...inputs].sort().map((p) => [p, filePrint(p)])) };
}

/**
 * Whether the nav cache in `cacheText` with print record `rec` fits the headless build `g` of mission `id`:
 * { state: 'fresh' } — everything as it was taken;
 * { state: 'unverified', changed } — the build and the mission's data are as they were, but some of the files the
 *   browser built the map from changed since (`changed`: their paths): the game may now measure another grid (a tree's
 *   crown, a model's eaves) or the same — node tools/solutions/navcache.mjs --check <id> tells, and refreshes the record;
 * { state: 'stale', why } — taken on another build, other data, or by an older navcache.mjs: not to be used.
 */
export function cacheState(id, cacheText, rec, g) {
  if (!rec) return { state: 'stale', why: 'it has no print record (made by a navcache.mjs before format 2)' };
  if (rec.version !== NAVCACHE_VERSION) return { state: 'stale', why: `its print record is format ${rec.version}, not ${NAVCACHE_VERSION}` };
  if (rec.cache !== sha(cacheText)) return { state: 'stale', why: 'the cache file is not the one its print record was taken with' };
  const layers = gridLayerPrints(g);
  if (`v${NAVCACHE_VERSION}:${sha(JSON.stringify(layers))}` !== rec.grid) {
    const diff = [...new Set([...Object.keys(layers), ...Object.keys(rec.layers || {})])].filter((k) => layers[k] !== rec.layers?.[k]);
    return { state: 'stale', why: `the mesh-less build changed (${diff.join(', ') || 'its layers'})` };
  }
  if (missionPrint(id) !== rec.data) return { state: 'stale', why: "the mission's data changed" };
  const changed = Object.entries(rec.inputs || {}).filter(([p, h]) => filePrint(p) !== h).map(([p]) => p);
  return changed.length ? { state: 'unverified', changed, of: Object.keys(rec.inputs).length } : { state: 'fresh' };
}

/**
 * How two nav caches (navcache.mjs output, parsed) differ in what they hold — decoded layers, sets, flags,
 * stamp tables, links, spawn spots, extras, ground — not in their gzip bytes or print fields: a list of the parts that
 * differ (a layer with its count of differing bytes), [] when they hold the same.
 */
export function cacheDiff(a, b) {
  const out = [], dec = (x) => gunzipSync(Buffer.from(x, 'base64'));
  const A = a.grid?.arrays || {}, B = b.grid?.arrays || {};
  for (const k of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    if (k.startsWith('_')) continue; // (memos: see grid-snap.mjs exportGrid)
    if (!A[k] || !B[k]) { out.push(`${k} (only in the ${A[k] ? 'old' : 'new'})`); continue; }
    if (A[k].type !== B[k].type) { out.push(`${k} (${A[k].type} → ${B[k].type})`); continue; }
    const x = dec(A[k].data), y = dec(B[k].data);
    if (x.equals(y)) continue;
    let n = Math.abs(x.length - y.length);
    for (let i = 0, m = Math.min(x.length, y.length); i < m; i++) if (x[i] !== y[i]) n++;
    out.push(`${k} (${n} bytes)`);
  }
  const sc = (g) => Object.fromEntries(Object.entries(g?.scalars || {}).filter(([k]) => k !== 'version' && !k.startsWith('_')));
  const sa = sc(a.grid), sb = sc(b.grid), fl = [...new Set([...Object.keys(sa), ...Object.keys(sb)])].filter((k) => sa[k] !== sb[k]);
  if (fl.length) out.push(`flags (${fl.join(', ')})`);
  if (JSON.stringify(a.grid?.sets) !== JSON.stringify(b.grid?.sets)) out.push('sets');
  for (const k of ['nav', 'hull', 'solid', 'over']) if (JSON.stringify(a.grid?.stamps?.[k]) !== JSON.stringify(b.grid?.stamps?.[k])) out.push(`stamps.${k}`);
  if (JSON.stringify(a.grid?.links) !== JSON.stringify(b.grid?.links)) out.push('links');
  for (const k of ['cols', 'rows', 'spawns', 'spawnIds', 'extras']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  const ground = (t) => t && JSON.stringify(t, (k, v) => (typeof v === 'string' && v.length > 64 ? dec(v).toString('base64') : v));
  if (ground(a.ground) !== ground(b.ground)) out.push('ground');
  return out;
}

/**
 * The game's mesh-measured world for mission `id`, if tools/solutions/navcache.mjs cached it against this very headless
 * build: the whole grid, the ground relief and print visibility, the body solids / doors / vehicle dims / spawn spots
 * (grid-snap.mjs, world-snap.mjs), so the headless men path, see, fall and are seen as in the game. Returns whether it
 * was applied; world.navCacheState says how it fits (cacheState: fresh / unverified — applied, with a warning — or
 * stale — not applied, the plain build runs, with a warning). (Only the cached missions: navcache/*.json; the rest run
 * on the plain build as before.)
 * Not mirrored: what the game re-stamps when a structure is destroyed on the strength of its meshes — the head room
 * stamp's listener (map-builder stampHeadroom, made only on a build with meshes) bumps the grid version at every blast
 * even where no cell changes, and every walker then plans his way afresh: after a mission's first blast the two runs
 * can part by centimetres (M21: at the V2s, 4865 s; tools/solutions/headless-diff.mjs shows where). Mirroring it
 * faithfully takes more than the cache holds: the listener's kept cells (navKeepPoints) read the library models' own
 * door approaches, which the mesh-less build has not, and stampHeadroom always makes its first stamp when it registers
 * the listener (the game's was made during the build, before the terrain's relief; one made now over the cached grid
 * would change cells at load). So: the cached grid holds the game's head room stamp as it was at load, and a blast's
 * re-stamp is the game's alone (2026-12-04).
 */
function applyNavCache(world, id, variant = null) {
  // (a BCD mission's Easy variant whose map differs from Hard's — Hard-only structures or mines that stamp the grid —
  // has a cache of its own, navcache/<id>.easy.json: tools/solutions/navcache.mjs <id> --easy; else the Hard one)
  const fv = variant ? new URL(`./navcache/${id}.${variant}.json`, import.meta.url) : null;
  const f = fv && existsSync(fv) ? fv : new URL(`./navcache/${id}.json`, import.meta.url);
  if (!existsSync(f)) return false;
  const rel = `tools/solutions/navcache/${f.pathname.split('/').pop()}`, g = world.grid;
  const redo = `node tools/solutions/navcache.mjs ${id}${variant && f === fv ? ` --${variant}` : ''}`;
  const text = readFileSync(f, 'utf8'), pf = new URL(f.href.replace(/\.json$/, '.print.json'));
  const st = cacheState(id, text, existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')) : null, g);
  world.navCacheState = { ...st, file: rel };
  if (st.state === 'stale') {
    const easy = variant && f !== fv ? ` (an ${variant} run on the Hard cache: if the ${variant} map differs, give it its own: node tools/solutions/navcache.mjs ${id} --${variant})` : '';
    console.warn(`headless ${id}: ${rel} is STALE — ${st.why}; the plain mesh-less build runs instead: re-run ${redo}${easy}`);
    return false;
  }
  if (st.state === 'unverified') {
    console.warn(`headless ${id}: ${rel} is UNVERIFIED — ${st.changed.length} of the ${st.of} files the game built its map from changed since it was taken (${st.changed.slice(0, 4).join(', ')}${st.changed.length > 4 ? ', …' : ''}); the game may measure another grid: ${redo.replace('navcache.mjs', 'navcache.mjs --check')}`);
  }
  const c = JSON.parse(text);
  if (c.cols !== g.cols || c.rows !== g.rows) throw new Error(`${rel}: grid ${c.cols}x${c.rows}, the build's ${g.cols}x${g.rows}`);
  importGrid(g, c.grid, gunzipSync);
  world.cachedSpawns = c.spawns || null;
  world.cachedSpawnIds = c.spawnIds || null;
  world.cachedExtras = c.extras || null;
  if (c.ground) world.terrain = visibilityTerrain(c.ground, gunzipSync); // (the guards follow prints by the ground's material: ai/footprints.js)
  if (c.ground) for (const fn of ['groundY', 'lyingY']) { const f = groundFn(c.ground, fn, gunzipSync, g); if (f) world[fn] = f; }
  return true;
}

/**
 * Where the game stood a unit at load (Game._spawnUnits `placed`: the placement rules over the drawn map, tower decks
 * on the measured surface): the cached spawn point (x, z, y) of unit `i` of kind `kind`, laid over its authored spawn.
 */
function atCachedSpawn(world, kind, i, spawn) {
  // (a cache that names its units — navcache.mjs `spawnIds` — is read by name: an Easy / Hard variant of a BCD mission
  // drops or adds units, so the n-th unit of one list is not the n-th of the other; older caches by order)
  const ids = world.cachedSpawnIds?.[kind], key = spawn.id ?? spawn.tag ?? spawn.role;
  const k = ids ? ids.indexOf(key) : i;
  const p = k >= 0 ? world.cachedSpawns?.[kind]?.[k] : null;
  return p ? { ...spawn, x: p[0], z: p[1], y: p[2] } : spawn;
}

/**
 * @param {{patch?: (def) => def, navCache?: boolean, difficulty?: 'easy'|'hard'}} [o] navCache: lay the game's cached
 *   mesh-measured world over the build (tools/solutions/navcache.mjs; headlessDriver does, for the solutions). Off by
 *   default: the unit tests of the plain build (M3, M13…) were written against it. `difficulty`: a BCD mission's Easy /
 *   Hard data variant (schema.applyVariant, as Game.loadMission's `difficulty`); an Easy run lays navcache/<id>.easy.json
 *   when the mission has one (its Easy map differs: Hard-only structures or mines stamp the grid), else the Hard cache.
 */
export function headlessMission(id, { patch = null, navCache = false, difficulty = null } = {}) {
  Entity.nextId = 1;
  // (`patch`: def → def, a variant of the mission for a test — e.g. M3 with its old start wall back, tests/unit/prone-wall)
  const mission = ownStructures(normalizeMission(patch ? patch(getMission(id)) : getMission(id), { quiet: true, ...(difficulty ? { difficulty } : {}) }));
  const world = new World({ size: mission.size, scene: new THREE.Scene(), mission, seed: mission.seed ?? CONFIG.sim.seed });
  world.alarm = new Alarm(world);
  buildMap(world, mission, { meshes: false });
  // (the game's drawn models close a few more cells to walking: the cached browser stamps, when there are some)
  world.navCached = !patch && navCache && applyNavCache(world, id, difficulty === 'easy' ? 'easy' : null);
  if (world.cachedExtras) applyExtras(world, world.cachedExtras); // (after the map, before the units: the units' own spawn spots are cached)
  world.vehicleFactory = (s) => new Vehicle(s);
  const medic = firstAidCarrier(mission.commandos.map((c) => c.role));
  for (const [i, c] of mission.commandos.entries()) {
    const s = { ...c, campaign: mission.campaign, inventory: c.inventory ? { ...c.inventory } : undefined };
    if (c.role === medic && s.inventory?.firstAid === undefined && mission.firstAid !== false) s.inventory = { ...(s.inventory || defaultInventory(c.role)), firstAid: FIRST_AID_DOSES };
    const cmd = world.add(new Commando(atCachedSpawn(world, 'commandos', i, s))) || world.commandos.at(-1);
    if (c.hideout) admitAtSpawn(world, cmd, c.hideout); // (as Game._spawnUnits: he starts inside his hideout)
    // §7.3 `stance: 'crawl'`: the mission starts him prone (as Game: already down, no stance-change lockout)
    if (c.stance === 'crawl') { cmd.setStance('crawl'); cmd._stanceT = 0; }
  }
  // (a nav cache is taken on the default variant, Hard: an Easy run finds each man's cached spot by his id there)
  const hardIdx = difficulty === 'easy' && world.cachedSpawns
    ? new Map(normalizeMission(getMission(id), { quiet: true, difficulty: 'hard' }).enemies.map((e, k) => [e.id, k])) : null;
  for (const [i, e] of mission.enemies.entries()) {
    const k = hardIdx ? hardIdx.get(e.id) : i;
    world.add(new Enemy(k == null ? e : atCachedSpawn(world, 'enemies', k, e)));
  }
  for (const v of mission.vehicles) world.spawnVehicle(v.vehicleType || 'truck', v);
  applyVehicleDims(world, world.cachedExtras);
  world.objectives = createObjectives(mission.objectives || []);
  if (!world.extraction) world.extraction = mission.extraction || null;
  world.rebuildSpatial();
  const flags = {};
  const dt = CONFIG.sim.dt;
  return {
    world, mission, dt,
    /** §7.6 ESC while the loaded escape vehicle drives off (Game.skipExtraction): true when the drive was skipped */
    skipEscape: () => skipExtractionDrive(world, flags),
    step() {
      const w = world;
      w.rebuildSpatial();
      w.refreshDynamicOccluders();
      const run = (list) => { for (const e of [...list]) if (!e.removed) e.update(dt); };
      run(w.commandos); run(w.enemies); w.runBelTicks(dt); run(w.vehicles); run(w.projectiles); run(w.interactables);
      w.physics.step(dt);
      w.alarm.update(dt);
      checkObjectives(w);
      updateExtractionVehicle(w, flags);
      w.flushRemovals();
      w.time += dt; w.tick++;
    },
  };
}

/**
 * The game's blast / ragdoll physics (Game.loadMission: createPhysics over the finished map, tier from the house rules)
 * on a headless mission: without it the corpses never settle where the game's do, and a man carrying one walks on a
 * different line (the null object is the fallback: gameplay then runs by the rule it can honour, physicsGameplay off).
 */
export async function headlessPhysics(s) {
  const w = s.world;
  // (only over the game's own ground: Rapier on the mesh-less build's flat 0 settles bodies differently from the game and from
  // the null object the other missions' solutions were tuned on; a cached mission (navcache) has the game's ground and doors)
  if (!w.navCached) return null;
  w.physics = (await createPhysics(w, { tier: w.house?.physicsTier })) || w.physics;
  if (w.physics.isNull) w.house.physicsGameplay = false;
  for (const c of w.commandos) c.refreshAbilities?.();
  return w.physics;
}

/** Driver (tools/solutions/driver.mjs) over a headless copy of mission `id` (node only). */
export async function headlessDriver(id, o = {}) {
  const { makeDriver } = await import('./driver.mjs');
  const s = headlessMission(id, { navCache: o.navCache ?? true, difficulty: o.difficulty ?? null });
  await headlessPhysics(s); // (as Game.loadMission: Rapier over the finished map — corpses, props and gates settle as in the game)
  const D = makeDriver(s.world, { step: s.step, dt: s.dt, skipEscape: s.skipEscape, ...o });
  D.sim = s;
  return D;
}
