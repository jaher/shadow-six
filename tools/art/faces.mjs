#!/usr/bin/env node
/**
 * Back-face / see-through / void audit (GPU, headless, through the browser test harness). User: "look at scenery from
 * multiple angles and check there are no missing surfaces or we see triangles from the back and see through objects".
 *
 * Loads each mission in the real game, hides the units and effects, and sweeps the whole map at the player's camera
 * (orthographic, the rig's own pitch / yaw / zoom setters and clamp): by default pitch 40 (the default) at zoom 0.5, 1
 * and 2, plus the camera dial's flattest (25) and steepest (60) pitch at zoom 1, each at 8 yaws (15 + k·45: the camera
 * turns freely), on a screen-aligned grid of views covering the map. Per view (tools/art/faces-page.mjs):
 *   a  the orientation pass: every opaque material cloned with its own shader chain, writing the face class + a draw id;
 *      single-sided back faces nearer than any front face = FAULT (a triangle seen from behind / a see-through hole);
 *      DoubleSide / BackSide materials' back faces = allowed (counted apart);
 *   b  the see-through pass: the real materials (fog off, magenta clear) vs the same with the single-sided ones
 *      DoubleSide; the share of a fault cluster that differs = what the player really sees changed (`visible`);
 *   v  void: nothing opaque drawn (the clear colour) on the map.
 * Clusters are merged across views per draw item and position (2 m) into defects, ray-cast for their triangle (normal,
 * facing, instance mirroring), grouped by source (GLB library asset / building or vehicle library / kit dressing / scene
 * group) and material, and the largest get a crop: the game frame | the face classes | the back faces drawn.
 *
 *   CHROME=…/chrome-nv.sh node tools/art/faces.mjs --mission m01[,m02|all|base|expansion] [--out DIR]
 *       [--sets 40:0.5/1/2,25:1,60:1] [--yaws 15,60,105,150,195,240,285,330] [--min-px 4] [--shots 24]
 *       [--batch 60] [--max-views N] [--quick] [--skip-done]
 *   CHROME=… node tools/art/faces.mjs --reshoot --mission m01   the crops + sheet of a finished mission again
 *   CHROME=… node tools/art/faces.mjs --inspect --mission m01 (--pick 1,5 | --groups 8 | --find <path>) [--pitches]
 *       triage close-ups: game frame | face classes | the faulty mesh alone | alone from the opposite yaw
 *   node tools/art/faces.mjs --summary [--out DIR]       counts per mission + groups across missions → summary-auto.{md,json}
 *
 * Writes <out>/<mission>/findings.json (defects, voids, groups, allowed, stats), <out>/<mission>/<mission>-<n>.png
 * crops and <out>/<mission>/faces-<mission>.jpg (contact sheet < 2 MB). Default --out ../commandos-shots/faces-audit
 * (tests/out/faces without that folder). --quick = pitch 40 zoom 1 at 4 yaws (a smoke run). One browser, one page at a
 * time. Exit code 0 (an audit, not a gate); --strict exits 1 on any visible fault.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const C = await import(pathToFileURL(join(ROOT, 'tools/art/faces-core.mjs')).href);

const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : argv[i + 1]; };
const flag = (name) => argv.includes(`--${name}`);
const list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);
const shotsRoot = resolve(ROOT, '../commandos-shots');
const OUTROOT = resolve(arg('out', existsSync(shotsRoot) ? join(shotsRoot, 'faces-audit') : join(ROOT, 'tests/out/faces')));
const BASE = ['m00', ...Array.from({ length: 21 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`)];
const EXP = Array.from({ length: 8 }, (_, i) => `e${String(i + 1).padStart(2, '0')}`);
const pick = (s) => list(s).flatMap((x) => (x === 'all' ? [...BASE, ...EXP] : x === 'base' ? BASE : x === 'expansion' ? EXP : [x]));
const commit = (() => { try { return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { return '?'; } })();
const pngOut = (file, url) => writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));

if (flag('summary')) { summary(); process.exit(0); }

const missions = pick(arg('mission', 'm01'));
const quick = flag('quick');
const sets = quick ? [{ pitch: 40, zooms: [1] }] : list(arg('sets', '40:0.5/1/2,25:1,60:1')).map((s) => { const [p, z] = s.split(':'); return { pitch: +p, zooms: z.split('/').map(Number) }; });
const yaws = arg('yaws', null) ? list(arg('yaws')).map(Number) : quick ? [15, 105, 195, 285] : [15, 60, 105, 150, 195, 240, 285, 330];
const minPx = +arg('min-px', 4);
const nShots = +arg('shots', 24);
const batch = +arg('batch', 60);
const maxViews = arg('max-views', null) != null ? +arg('max-views') : Infinity;
const VIEW = { width: 1280, height: 800 };

const { startHarness } = await import(pathToFileURL(join(ROOT, 'tests/harness.mjs')).href);
const h = await startHarness({ viewport: VIEW });
let strictFail = false;
try {
  if (flag('inspect')) for (const id of missions) await inspectMission(id);
  else if (flag('reshoot')) for (const id of missions) await reshoot(id);
  else for (const id of missions) {
    try { await audit(id); } catch (e) { console.log(`\n${id}: FAILED ${String(e?.stack || e).slice(0, 600)}`); strictFail = true; }
  }
} finally {
  await h.close();
}
process.exit(flag('strict') && strictFail ? 1 : 0);

async function audit(id) {
  const t0 = Date.now();
  const OUT = join(OUTROOT, id);
  if (flag('skip-done') && existsSync(join(OUT, 'findings.json'))) { console.log(`${id}: done already (--skip-done)`); return; }
  mkdirSync(OUT, { recursive: true });
  const page = await h.newPage(VIEW);
  page.setDefaultTimeout(0);
  await h.openGame(page);
  await page.evaluate((m) => window.__game.loadMission(m), id);
  await page.evaluate(() => Promise.resolve(window.__game.game.mapHandle?.ready).then(() => true));
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__game.game.mapHandle?.gameplayReady).catch(() => {});
  const errs0 = h.errors(page).length;
  const prep = await page.evaluate(async () => { const F = await import('/tools/art/faces-page.mjs'); return F.prepare(window.__game.game); });
  const views = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.plan(window.__game.game, o); }, { sets, yaws });
  const todo = views.slice(0, maxViews);
  console.log(`${id}: loaded in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${prep.hidden} unit roots hidden, ${todo.length} views planned`);
  const clusters = [], voids = [];
  const stats = { views: 0, skipped: 0, real: 0, ms: 0, faultPx: 0, voidPx: 0, allowedPx: 0, frontPx: 0 };
  for (let i = 0; i < todo.length; i += batch) {
    const r = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.sweep(window.__game.game, o.views, { minPx: o.minPx }); }, { views: todo.slice(i, i + batch), minPx });
    clusters.push(...r.clusters); voids.push(...r.voids);
    for (const k of Object.keys(stats)) stats[k] += r.stats[k] ?? 0;
    const v = todo[Math.min(i + batch, todo.length) - 1];
    process.stdout.write(`\r${id}: ${Math.min(i + batch, todo.length)}/${todo.length} views (pitch ${v.pitch} yaw ${v.yaw} zoom ${v.zoom}), ${clusters.length} fault clusters, ${voids.length} void clusters, ${(stats.ms / Math.max(1, stats.views)).toFixed(0)} ms/view ${JSON.stringify(r.stats.prof)}   `);
  }
  process.stdout.write('\n');
  const allowed = await page.evaluate(async () => { const F = await import('/tools/art/faces-page.mjs'); return F.allowed(); });
  // ------------------------------------------------------------ merge, describe, group
  const defects = C.mergeDefects(clusters, 2);
  const vds = C.mergeDefects(voids.map((v) => ({ ...v, info: { path: 'void', mesh: 'void', mat: 'void', source: { key: 'void', kind: 'void', name: 'void' } } })), 3);
  const desc = await page.evaluate(async (ds) => { const F = await import('/tools/art/faces-page.mjs'); return F.describe(ds); }, defects.slice(0, 800).map((d) => ({ id: d.id, point: d.point, best: d.best })));
  desc.forEach((x, i) => { defects[i].tri = x; });
  for (const d of defects) {
    d.kind = 'fault';
    d.mission = id;
    d.visibleShare = d.maxVisible;
    d.seen = d.visibleViews > 0 ? 'visible' : 'masked'; // masked: never differs in the real render (under water / glass, or looks the same)
  }
  const groups = C.groupDefects(defects);
  const groupsVisible = C.groupDefects(defects.filter((d) => d.seen === 'visible'));
  // allowed: per source + material
  const ag = new Map();
  for (const a of allowed.items) {
    const k = `${a.source.key}|${a.mat}`;
    const e = ag.get(k) || { source: a.source.key, mat: a.mat, side: a.side, px: 0, items: 0 };
    e.px += a.px; e.items++;
    ag.set(k, e);
  }
  const allowedGroups = [...ag.values()].sort((p, q) => q.px - p.px);
  await crops(page, id, OUT, defects, vds, groupsVisible);
  const errs = h.errors(page).slice(errs0);
  const slim = (d) => ({ ...d, pts: undefined, info: d.info, best: d.best && { ...d.best, score: undefined } });
  const report = {
    mission: id, date: new Date().toISOString(), commit, tool: 'tools/art/faces.mjs', viewport: VIEW, sets, yaws, minPx,
    stats: { ...stats, msPerView: Math.round(stats.ms / Math.max(1, stats.views)), seconds: Math.round((Date.now() - t0) / 1000), draws: allowed.draws, excluded: allowed.excluded, cloneFallbacks: allowed.fallbacks, fallbackNames: allowed.fallbackNames, patchFail: allowed.patchFail, noiseViews: allowed.noiseViews },
    summary: { defects: defects.length, visible: defects.filter((d) => d.seen === 'visible').length, masked: defects.filter((d) => d.seen === 'masked').length, voids: vds.length, voidPx: vds.reduce((s, d) => s + d.sumPx, 0), allowedItems: allowed.items.length, allowedPx: allowed.items.reduce((s, a) => s + a.px, 0) },
    groups: groups.map((g) => ({ ...g, examples: g.examples.map((d) => ({ point: d.point, maxPx: d.maxPx, views: d.views, seen: d.seen, shot: d.shot ?? null })) })),
    defects: defects.map(slim), voids: vds.map(slim), allowed: allowedGroups, pageErrors: errs.slice(0, 20),
  };
  writeFileSync(join(OUT, 'findings.json'), JSON.stringify(report, null, 1));
  const s = report.summary;
  console.log(`${id}: ${s.defects} defects (${s.visible} visible, ${s.masked} masked), ${s.voids} voids, allowed ${s.allowedItems} items / ${s.allowedPx} px; ${stats.views} views (${stats.real} with the real pass) at ${report.stats.msPerView} ms in ${report.stats.seconds} s → ${OUT}`);
  for (const g of groupsVisible.slice(0, 12)) console.log(`   ${g.defects} × ${g.source} | ${g.mat}: ${g.sumPx} px (max ${g.maxPx}) ${g.meshes.slice(0, 3).join(', ')}`);
  if (errs.length) console.log('   page errors:', errs.slice(0, 3).join(' | '));
  if (s.visible) strictFail = true;
  await page.close();
}

/** Crops of the largest defect of each of the top visible groups, then the largest defects, then the voids; the sheet. */
async function crops(page, id, OUT, defects, vds, groupsVisible) {
  for (const old of readdirSync(OUT).filter((f) => /^(.*-\d+\.png|.*-V\d+\.png|faces-.*\.jpg)$/.test(f))) unlinkSync(join(OUT, old));
  for (const d of [...defects, ...vds]) { delete d.shot; delete d.shotLabel; delete d.shotFaultPx; }
  const shots = [];
  const chosen = new Set();
  for (const g of groupsVisible.slice(0, nShots)) { const d = g.examples[0]; if (d && !chosen.has(d)) { chosen.add(d); shots.push(d); } }
  for (const d of defects.filter((x) => x.seen === 'visible')) { if (shots.length >= nShots + 8) break; if (!chosen.has(d)) { chosen.add(d); shots.push(d); } }
  for (const d of vds.slice(0, 6)) { d.kind = 'void'; shots.push(d); }
  const tiles = [];
  let n = 0;
  for (const d of shots) {
    n++;
    const label = d.kind === 'void' ? `V${n}` : `#${n}`;
    const file = join(OUT, d.kind === 'void' ? `${id}-V${n}.png` : `${id}-${n}.png`);
    try {
      const r = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.shoot(window.__game.game, o.d, { label: o.label }); }, { d: { point: d.point, best: d.best, box: d.box, zooms: d.zooms }, label });
      pngOut(file, r.url);
      d.shot = file; d.shotLabel = label; d.shotFaultPx = r.faultPx;
      const cap = d.kind === 'void' ? `${label} VOID ${d.sumPx} px at (${d.point?.map((v) => v.toFixed(0)).join(', ')})`
        : `${label} ${d.info.source.key} | ${d.info.mat} | ${d.info.mesh} — ${d.maxPx} px max, ${d.views} views, vis ${Math.round(d.maxVisible * 100)}%`;
      tiles.push({ url: 'data:image/png;base64,' + readFileSync(file).toString('base64'), caption: cap, color: d.kind === 'void' ? '#f8f' : '#ddd' });
    } catch (e) { console.log(`   shot ${label} failed: ${String(e.message).slice(0, 200)}`); }
  }
  if (tiles.length) {
    const url = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.sheet(o.tiles, o); }, { tiles, title: `faces audit ${id} (${commit}): ${defects.filter((d) => d.seen === 'visible').length} visible back-face defects, ${defects.length} total, ${vds.length} voids`, cols: 2, tileW: 908, maxBytes: 1.9e6 });
    pngOut(join(OUT, `faces-${id}.jpg`), url);
  }
}

/** --reshoot: the crops and the sheet of a finished mission again (from its findings.json; no sweep). */
async function reshoot(id) {
  const OUT = join(OUTROOT, id), f = join(OUT, 'findings.json');
  if (!existsSync(f)) { console.log(`${id}: no findings.json`); return; }
  const rep = JSON.parse(readFileSync(f, 'utf8'));
  const page = await h.newPage(VIEW);
  page.setDefaultTimeout(0);
  await h.openGame(page);
  await page.evaluate((m) => window.__game.loadMission(m), id);
  await page.evaluate(() => Promise.resolve(window.__game.game.mapHandle?.ready).then(() => true));
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(async () => { const F = await import('/tools/art/faces-page.mjs'); F.prepare(window.__game.game); });
  const defects = rep.defects, vds = rep.voids;
  const groupsVisible = C.groupDefects(defects.filter((d) => d.seen === 'visible'));
  await crops(page, id, OUT, defects, vds, groupsVisible);
  rep.reshot = { date: new Date().toISOString(), commit };
  rep.groups = C.groupDefects(defects).map((g) => ({ ...g, examples: g.examples.map((d) => ({ point: d.point, maxPx: d.maxPx, views: d.views, seen: d.seen, shot: d.shot ?? null })) }));
  writeFileSync(f, JSON.stringify(rep, null, 1));
  console.log(`${id}: reshot ${defects.filter((d) => d.shot).length} crops → ${OUT}`);
  await page.close();
}

/**
 * Triage close-ups (faces-page inspect) of a finished mission's defects: --pick 1,5,V2 (crop labels) or --groups N (the
 * first example of the N largest visible groups) or --find <path substring> → <out>/<mission>/inspect/*.png.
 */
async function inspectMission(id) {
  const OUT = join(OUTROOT, id), IN = join(OUT, 'inspect');
  const rep = JSON.parse(readFileSync(join(OUT, 'findings.json'), 'utf8'));
  mkdirSync(IN, { recursive: true });
  let picks = [];
  if (arg('pick', null)) { const want = new Set(list(arg('pick')).map((x) => (/^V/.test(x) ? x : `#${x}`))); picks = rep.defects.filter((d) => want.has(d.shotLabel)); }
  if (arg('groups', null)) {
    const seen = new Set();
    for (const d of rep.defects.filter((x) => x.seen === 'visible')) {
      const k = `${d.info.source.key}|${d.info.mat}`;
      if (seen.has(k)) continue;
      seen.add(k); picks.push(d);
      if (seen.size >= +arg('groups')) break;
    }
  }
  if (arg('find', null)) picks.push(...rep.defects.filter((d) => d.info.path.includes(arg('find'))).slice(0, +arg('max', 6)));
  const page = await h.newPage(VIEW);
  page.setDefaultTimeout(0);
  await h.openGame(page);
  await page.evaluate((m) => window.__game.loadMission(m), id);
  await page.evaluate(() => Promise.resolve(window.__game.game.mapHandle?.ready).then(() => true));
  await page.waitForTimeout(1500);
  await page.evaluate(async () => { const F = await import('/tools/art/faces-page.mjs'); F.prepare(window.__game.game); });
  let k = 0;
  const tiles = [];
  for (const d of picks) {
    k++;
    const label = d.shotLabel || `x${k}`;
    for (const extra of [{}, ...(flag('pitches') ? [{ pitch: 25 }, { pitch: 60 }] : [])]) {
      const r = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.inspect(window.__game.game, o.d, o.o); },
        { d: { path: d.info.path, mat: d.info.mat, point: d.point, best: d.best, box: d.box }, o: { label, ...extra, ...(arg('zoom', null) ? { zoom: +arg('zoom') } : {}) } });
      if (!r.url) { console.log(`${id} ${label}: mesh not found (${d.info.path})`); continue; }
      const file = join(IN, `${id}-i${label.replace('#', '')}${extra.pitch ? `-p${extra.pitch}` : ''}.png`);
      pngOut(file, r.url);
      tiles.push({ url: r.url, caption: `${label} ${d.info.source.key} | ${d.info.mat} | ${d.info.mesh}: ${d.maxPx} px max, ${d.views} views, vis ${Math.round((d.maxVisible ?? 0) * 100)}%` });
      console.log(`${id} ${label}: ${d.info.source.key} | ${d.info.mat} | ${r.path} → ${file}`);
    }
  }
  if (tiles.length) {
    const url = await page.evaluate(async (o) => { const F = await import('/tools/art/faces-page.mjs'); return F.sheet(o.tiles, o); }, { tiles, title: `faces audit ${id}: triage close-ups (game | face classes | the mesh alone | alone from the opposite yaw)`, cols: 3, tileW: 600, maxBytes: 1.9e6 });
    pngOut(join(IN, `inspect-${id}.jpg`), url);
  }
  await page.close();
}

/** Counts per mission and groups across missions → <out>/summary-auto.{json,md}. */
function summary() {
  const rows = [], cross = new Map();
  for (const id of [...BASE, ...EXP, 'b00']) {
    const f = join(OUTROOT, id, 'findings.json');
    if (!existsSync(f)) continue;
    const r = JSON.parse(readFileSync(f, 'utf8'));
    rows.push({ id, ...r.summary, views: r.stats.views, seconds: r.stats.seconds, commit: r.commit });
    for (const d of r.defects) {
      const k = `${d.info.source.key}|${d.info.mat}`;
      const e = cross.get(k) || { source: d.info.source.key, mat: d.info.mat, missions: new Set(), defects: 0, visible: 0, sumPx: 0, meshes: new Set() };
      e.missions.add(id); e.defects++; if (d.seen === 'visible') e.visible++; e.sumPx += d.sumPx; e.meshes.add(d.info.mesh);
      cross.set(k, e);
    }
  }
  const groups = [...cross.values()].map((e) => ({ ...e, missions: [...e.missions], meshes: [...e.meshes].slice(0, 6) })).sort((p, q) => q.missions.length - p.missions.length || q.sumPx - p.sumPx);
  writeFileSync(join(OUTROOT, 'summary-auto.json'), JSON.stringify({ commit, rows, groups }, null, 1));
  const md = ['# faces audit (auto counts)', '', '| mission | defects | visible | masked | voids | allowed items | views | s |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.defects} | ${r.visible} | ${r.masked} | ${r.voids} | ${r.allowedItems} | ${r.views} | ${r.seconds} |`), '',
    '| source | material | missions | defects (visible) | px | meshes |', '|---|---|---|---|---|---|',
    ...groups.slice(0, 120).map((g) => `| ${g.source} | ${g.mat} | ${g.missions.length}: ${g.missions.join(' ')} | ${g.defects} (${g.visible}) | ${g.sumPx} | ${g.meshes.join(', ')} |`)];
  writeFileSync(join(OUTROOT, 'summary-auto.md'), md.join('\n') + '\n');
  console.log(`summary: ${rows.length} missions, ${groups.length} source × material groups → ${join(OUTROOT, 'summary-auto.md')}`);
}
