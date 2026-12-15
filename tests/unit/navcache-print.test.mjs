/**
 * Nav cache staleness (tools/solutions/headless.mjs cacheState, navcache.mjs): a cache is applied only while what it was
 * taken against is as it was. Negative controls: a change in any one layer of the headless build (each typed layer, a
 * layer that appears where the build had none, the sets, flags, stamp tables, links, ramps, runs, flights), in the
 * mission's data, in the cache file or its record's format makes it stale; a change in a file the browser built the map
 * from makes it unverified. And every committed cache fits the build and the data it is played on (a mission or map
 * change without `node tools/solutions/navcache.mjs <id>` fails here, not later as a headless run that parts from the
 * game's — M21's cache of 2026-11-23 kept a parapet the user had removed).
 */
import { test, assert } from './lib.mjs';
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { headlessMission, gridLayerPrints, printRecord, cacheState, NAVCACHE_VERSION } from '../../tools/solutions/headless.mjs';
import { getMission } from '../../src/missions/index.js';

const NAV = new URL('../../tools/solutions/navcache/', import.meta.url);
const TEXT = '{"mission":"m21"}';

/** Each way of changing grid field `k` (and putting it back): every kind of layer the print reads. */
function mutate(g, k) {
  const v = g[k];
  if (k.startsWith('stamps.')) {
    const key = { 'stamps.nav': '_navStamps', 'stamps.hull': '_hullStamps', 'stamps.solid': '_solidStamps', 'stamps.over': '_overStamps' }[k];
    const m = g[key];
    m.set('test:probe', k === 'stamps.over' ? { cells: new Map([[7, [1, 2]]]), soft: false } : new Set([7]));
    return () => m.delete('test:probe');
  }
  if (v == null) { g[k] = k === 'ramps' || k === 'runs' ? [{ id: 'probe' }] : new Uint8Array(g.size); return () => { g[k] = v; }; }
  if (ArrayBuffer.isView(v)) { const i = v.length >> 1, o = v[i]; v[i] = o ? 0 : 1; return () => { v[i] = o; }; }
  if (typeof v === 'boolean') { g[k] = !v; return () => { g[k] = v; }; }
  if (typeof v === 'number') { g[k] = v + 1; return () => { g[k] = v; }; }
  if (v instanceof Set) { v.add(987654); return () => v.delete(987654); }
  if (Array.isArray(v)) { v.push({ id: 'probe' }); return () => v.pop(); }
  if (typeof v === 'object') { v.probe = 1; return () => { delete v.probe; }; }
  throw new Error(`no way to change ${k}`);
}

test('navcache: a change in any one layer of the headless build makes a cache stale (negative control)', () => {
  const { world: w } = headlessMission('m21');
  const g = w.grid;
  const rec = printRecord({ id: 'm21', cacheText: TEXT, grid: g, inputs: [] });
  assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh', 'the record fits the build it was taken on');
  const keys = Object.keys(gridLayerPrints(g));
  for (const k of ['terrain', 'block', 'navBlock', 'elev', 'owner', 'softLo', 'softHi', 'overLo', 'overHi', 'blockTop', 'solid', 'visBlock', 'hullBlock',
    'naturalElev', 'bridge', 'underpass', 'noWalk', 'levelOwners', 'hullDrawn', 'deckWays', 'links', 'flights', 'stamps.nav', 'stamps.over', 'cols']) {
    assert.ok(keys.includes(k), `the print reads ${k}`);
  }
  for (const k of keys) {
    const undo = mutate(g, k);
    try {
      const st = cacheState('m21', TEXT, rec, g);
      assert.equal(st.state, 'stale', `a change in ${k} makes the cache stale`);
      assert.ok(st.why.includes(k), `the warning names ${k}: ${st.why}`);
    } finally { undo(); }
    assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh', `${k} put back: fresh again`);
  }
  // what moves in play is not the map: a vehicle's stamp, a fire, a cut fence, the version counter
  for (const k of ['dynamicBlock', 'fire', 'fenceHole']) { const undo = mutate(g, k); try { assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh', `${k} is play, not map`); } finally { undo(); } }
  g.version += 5;
  assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh', 'a version bump alone');
});

test("navcache: the mission's data, the cache file and the record's format make it stale; a browser input, unverified", () => {
  const { world: w } = headlessMission('m21');
  const g = w.grid;
  const dir = fileURLToPath(new URL('../out/navcache-print/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  const probe = 'tests/out/navcache-print/probe.js';
  writeFileSync(new URL(`../../${probe}`, import.meta.url), 'export const a = 1;\n');
  try {
    const rec = printRecord({ id: 'm21', cacheText: TEXT, grid: g, inputs: [probe] });
    assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh');
    // a spawn moved 1 cm in the authored data (no layer of the mesh-less build changes): stale
    const m = getMission('m21'), e = m.enemies[0], x = e.x;
    e.x = x + 0.01;
    try {
      assert.deepEqual(gridLayerPrints(headlessMission('m21').world.grid), rec.layers, 'the mesh-less build is the same');
      const st = cacheState('m21', TEXT, rec, g);
      assert.equal(st.state, 'stale');
      assert.match(st.why, /data/);
    } finally { e.x = x; }
    // a 1-ULP (~1e-15) libm trig difference across CPU architectures / V8 versions stays fresh
    const h0 = e.heading;
    e.heading = (h0 || 0.5) + 1e-15;
    try {
      assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh', '1-ULP trig jitter stays fresh');
    } finally { e.heading = h0; }
    assert.equal(cacheState('m21', TEXT, rec, g).state, 'fresh');
    assert.equal(cacheState('m21', `${TEXT} `, rec, g).state, 'stale', 'another cache file than the record was taken with');
    assert.equal(cacheState('m21', TEXT, { ...rec, version: 1 }, g).state, 'stale', 'a format 1 record');
    assert.equal(cacheState('m21', TEXT, null, g).state, 'stale', 'no record (a cache made before format 2)');
    assert.equal(NAVCACHE_VERSION, 2);
    // a file the browser read to build the map changed: applied, but unverified, naming the file
    writeFileSync(new URL(`../../${probe}`, import.meta.url), 'export const a = 2;\n');
    const st = cacheState('m21', TEXT, rec, g);
    assert.equal(st.state, 'unverified');
    assert.deepEqual(st.changed, [probe]);
    rmSync(new URL(`../../${probe}`, import.meta.url));
    assert.deepEqual(cacheState('m21', TEXT, rec, g).changed, [probe], 'a file gone: unverified too');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('navcache: every committed cache fits the headless build and the mission data it is played on', () => {
  const files = existsSync(NAV) ? readdirSync(NAV).filter((f) => /^[a-z]\d\d(\.[a-z]+)?\.json$/.test(f) && !f.endsWith('.print.json')) : [];
  const bad = [];
  for (const f of files) {
    const [id, variant] = f.replace(/\.json$/, '').split('.');
    const pf = new URL(f.replace(/\.json$/, '.print.json'), NAV);
    const rec = existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')) : null;
    const { world: w } = headlessMission(id, { difficulty: variant ?? null });
    const st = cacheState(id, readFileSync(new URL(f, NAV), 'utf8'), rec, w.grid);
    if (st.state === 'stale') bad.push(`${f}: ${st.why} — node tools/solutions/navcache.mjs ${id}${variant ? ` --${variant}` : ''}`);
  }
  assert.deepEqual(bad, [], `stale nav caches:\n  ${bad.join('\n  ')}`);
});
