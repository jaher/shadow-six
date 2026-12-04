#!/usr/bin/env node
/**
 * The game's mesh-measured world for one mission, cached for the headless sim (tools/solutions/headless.mjs).
 *   node tools/solutions/navcache.mjs m07        (CHROME=<a GPU chrome> as for any browser tool)
 *   node tools/solutions/navcache.mjs e06 --easy (a BCD mission's Easy variant, when its map differs from Hard's:
 *                                                 navcache/<id>.easy.json, read by headless.mjs for --easy runs)
 *   node tools/solutions/navcache.mjs m07 e06:easy …  (several; `all`: every cache in navcache/)
 *   node tools/solutions/navcache.mjs --check all     (the same, and exit 3 when a cache's content changed)
 *
 * The headless sim builds the map without meshes; the game measures a good deal on its drawn art, and a headless man
 * that walked, saw or fell on the mesh-less build left the game's run within seconds (M3, M4, M13, M18, M20 never won
 * headless). This loads the mission in the real game (headless GPU Chromium), and writes to
 * tools/solutions/navcache/<id>.json what the game has that the headless build lacks:
 *   - the whole NavGrid (grid-snap.mjs: every layer, stamp tables, links) — nav stamps, visibility, hulls, overhead, tops;
 *   - where the placement rules put every unit at load (the spawn spots);
 *   - the body solids men path round, water obstacles, doors, the measured vehicle dims, small structure moves (world-snap.mjs);
 *   - the ground relief the physics reads (groundY / lyingY: the terrain's 0.25 m lattice + residuals) and the print
 *     visibility by ground material (what the guards' track-following reads);
 * and beside it, navcache/<id>.print.json (headless.mjs printRecord): what it was taken against — every layer of the
 * headless build it applies to, the mission's authored data, and every code, data and model file the browser fetched
 * to build the map. headlessMission() applies the cache while the build and the data are as they were (else it is
 * stale: the plain build runs, with a warning), and warns that it is UNVERIFIED when some of those files changed since:
 * re-run this then (--check). Each run says whether the cache's content changed (and which layers): a cache that
 * changed means the solutions on it have to be played again. Headless physics (Rapier) runs only over a cached mission.
 * tools/solutions/headless-diff.mjs plays a solution in both and shows where they first part.
 */
import { startHarness } from '../../tests/harness.mjs';
import { writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffExtras } from './world-snap.mjs';
import { headlessMission, printRecord, cacheDiff } from './headless.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..'), dir = join(here, 'navcache');
const argv = process.argv.slice(2), check = argv.includes('--check');
// (ids as `m07`, `e06:easy`, or `e06 --easy` for the one id given; `all` = every cache there is)
let specs = argv.filter((a) => !a.startsWith('--'));
if (argv.includes('--easy') && specs.length === 1 && !specs[0].includes(':')) specs = [`${specs[0]}:easy`];
if (specs.includes('all')) {
  specs = readdirSync(dir).filter((f) => /^[a-z]\d\d(\.[a-z]+)?\.json$/.test(f) && !f.endsWith('.print.json')).sort().map((f) => f.replace(/\.json$/, '').replace('.', ':'));
}
if (!specs.length) specs = ['m07'];
// (what the browser reads to build a map: code, data and models — not textures, sound, fonts or pages)
const INPUT = /\.(m?js|json|glb|gltf|bin|wasm)$/;

const h = await startHarness();
let failed = 0, changed = 0;
try {
  for (const spec of specs) {
    const [id, variant = null] = spec.split(':');
    const name = variant ? `${id}.${variant}.json` : `${id}.json`;
    try {
      const s = headlessMission(id, { navCache: false, difficulty: variant });
      const g = s.world.grid;
      const page = await h.newPage({ width: 640, height: 360 });
      page.setDefaultTimeout(0);
      const inputs = new Set();
      page.context().on('request', (r) => { // (the page's and its workers': the tree generator runs in one)
        const u = new URL(r.url());
        if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return;
        const p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
        if (INPUT.test(p) && existsSync(join(root, p))) inputs.add(p);
      });
      await h.openGame(page, '?test=1');
      const b = await page.evaluate(async ([mid, variant]) => {
        const G = window.__game;
        if (variant) G.game.difficulty = variant; // (the BCD Easy variant: built before the load, as the career's Skill)
        await G.loadMission(mid); G.start();
        const { exportGrid, exportGround } = await import('/tools/solutions/grid-snap.mjs');
        const { browserExtras } = await import('/tools/solutions/world-snap.mjs');
        const w = G.game.world, gr = w.grid;
        return { cols: gr.cols, rows: gr.rows, grid: await exportGrid(gr), extras: browserExtras(w), ground: await exportGround(w),
          spawns: { commandos: w.commandos.map((u) => [u.x, u.z, u.y]), enemies: w.enemies.map((u) => [u.x, u.z, u.y]) },
          // (the units by name too: a BCD mission's Easy variant has other units than the Hard one this cache is taken on)
          spawnIds: { commandos: w.commandos.map((u) => u.spawn?.id ?? u.tag ?? u.role), enemies: w.enemies.map((u) => u.spawn?.id ?? u.tag) } };
      }, [id, variant]);
      await page.close();
      if (b.cols !== g.cols || b.rows !== g.rows) throw new Error(`grid size differs: browser ${b.cols}x${b.rows}, headless ${g.cols}x${g.rows}`);
      const out = { mission: id, ...(variant ? { variant } : null), cols: g.cols, rows: g.rows, grid: b.grid, spawns: b.spawns, spawnIds: b.spawnIds, ground: b.ground, extras: diffExtras(s.world, b.extras) };
      const f = join(dir, name), text = JSON.stringify(out);
      const old = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
      const diff = old ? cacheDiff(old, out) : null;
      mkdirSync(dir, { recursive: true });
      writeFileSync(f, text);
      writeFileSync(f.replace(/\.json$/, '.print.json'), `${JSON.stringify(printRecord({ id, variant, cacheText: text, grid: g, inputs }), null, 1)}\n`);
      if (!diff || diff.length) changed++;
      console.log(`${id}${variant ? ` (${variant})` : ''}: whole grid snapshot (${Object.keys(b.grid.arrays).length} layers, ${b.grid.links.length} links, ${inputs.size} browser inputs) → tools/solutions/navcache/${name}: ${
        !diff ? 'new' : diff.length ? `CONTENT CHANGED: ${diff.join(', ')} — play its solutions again` : 'content unchanged'}`);
    } catch (e) {
      failed++;
      console.error(`${spec}: ${e.stack || e}`);
    }
  }
} finally {
  await h.close();
}
process.exit(failed ? 1 : check && changed ? 3 : 0);
