#!/usr/bin/env node
/**
 * Bake the coplanar separation of the Paris (m15) GLBs (z-fighting fix, user 12-05: "Fix z fighting across all
 * missions", "No two coplanar surfaces with different texture"). The Blender-made Paris models are boxes laid against
 * each other — a cornice strip on a wall, a sill on its ledge, a kerb run doubled where it turns, a pier cap on its pier
 * — and where two of them share a plane the depth buffer cannot order them: they flicker under the game camera. Each
 * GLB is loaded here, offline, as art/m15-paris.js loadParisGLB prepares it (parisGLBGeometry), and
 * tools/art/paris-coplanar-core.mjs separatePieces moves the boxes involved apart, each one WHOLE by one translation
 * along the contact normal (2-8 mm, never more than 12), keeping the side master shows, and only where the move brings
 * the box against nothing else (the model is scanned again until nothing changes). The plan (v2) lists per mesh the
 * offsets and the triangles that take them: assets/models/buildings/paris/coplanar/<file>.json, the files that have
 * one listed in coplanar/index.json. loadParisGLB fetches a file's plan beside the GLB and moves those triangles'
 * vertices on its cached template once (the plan carries the fingerprint of the geometry it was baked on — a rebuilt
 * GLB no longer matches and is left as it is, with a warning). Render only: gameplay keeps measuring the authored
 * geometry.
 *
 *   node tools/art/bake-paris-coplanar.mjs [file.glb …]      (default: every assets/models/buildings/paris/*.glb)
 *   node tools/art/bake-paris-coplanar.mjs --check           (exit 1 when the plans differ from a fresh bake)
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
register(pathToFileURL(join(ROOT, 'tests/unit/resolve-hooks.mjs')).href);

const THREE = await import('three');
const { readGlbArrayBuffer } = await import(pathToFileURL(join(ROOT, 'tools/glb-io.mjs')).href);
const { GLTFLoader } = await import(pathToFileURL(join(ROOT, 'src/engine/glb-gzip.js')).href);
const { modelTriangles, separatePieces, SEP } = await import(pathToFileURL(join(ROOT, 'tools/art/paris-coplanar-core.mjs')).href);
const { PLAN_UNIT, planMeshes, lodPrint } = await import(pathToFileURL(join(ROOT, 'src/art/coplanar-baked.js')).href);
const { parisGLBGeometry, PARIS_COPLANAR_SKIP } = await import(pathToFileURL(join(ROOT, 'src/art/m15-paris.js')).href);

const DIR = join(ROOT, 'assets/models/buildings/paris');
const OUT = join(DIR, 'coplanar');
const args = process.argv.slice(2);
const check = args.includes('--check');
const named = args.filter((a) => !a.startsWith('--'));
const files = named.length ? named : readdirSync(DIR).filter((f) => f.endsWith('.glb') && !PARIS_COPLANAR_SKIP.has(f)).sort();

const loader = new GLTFLoader();
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
const load = (f) => new Promise((res, rej) => loader.parse(readGlbArrayBuffer(join(DIR, f)), '', res, rej));

async function bake(file) {
  const t0 = performance.now();
  const g = await load(file);
  const root = g.scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const origName = Array.isArray(o.material) ? '' : (o.material?.name || '');
    parisGLBGeometry(o, file, origName);
  });
  const print = lodPrint(root);
  const M = modelTriangles(root, planMeshes);
  const { off, stats, left, added } = separatePieces(M);
  if (added.length) throw new Error(`${file}: the moves made ${added.length} contacts that were not there before`);
  // plan v2: per mesh, groups of triangles that move by one offset (a piece moves whole: every one of its triangles,
  // one offset), triangles as their first index slot, delta-coded
  const byMesh = new Map();
  let maxOff = 0, moved = 0;
  off.forEach((o, p) => {
    if (!o) return;
    const d = o.map((x) => Math.round(x / PLAN_UNIT));
    if (!d[0] && !d[1] && !d[2]) return;
    maxOff = Math.max(maxOff, Math.hypot(...d) * PLAN_UNIT);
    const key = M.meshes[M.pieces[p].mesh].key, dk = d.join(',');
    let gm = byMesh.get(key); if (!gm) byMesh.set(key, gm = new Map());
    let l = gm.get(dk); if (!l) gm.set(dk, l = []);
    for (const t of M.pieces[p].tris) { l.push(M.loc[t]); moved++; }
  });
  const meshes = M.meshes.map(({ key }) => key).filter((k) => byMesh.has(k)).map((key) => ({
    key,
    groups: [...byMesh.get(key).entries()].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([dk, l]) => {
      l.sort((p, q) => p - q);
      return { d: dk.split(',').map(Number), t: l.map((x, i) => (i ? x - l[i - 1] : x)) };
    }),
  }));
  console.log(`${file}: ${stats.contacts0} contacts, ${stats.moved} pieces moved (${moved} triangles, max ${(maxOff * 1000).toFixed(1)} mm) in ${stats.rounds} rounds, ${left.length} left, ${added.length} added; ${(performance.now() - t0).toFixed(0)} ms`);
  return moved ? { v: 2, lod: 0, print, cap: SEP.CAP, meshes, left: left.length } : null;
}

mkdirSync(OUT, { recursive: true });
const indexFile = join(OUT, 'index.json');
const listed = new Set(existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')).files : []);
let stale = 0;
for (const f of files) {
  const p = await bake(f);
  const file = join(OUT, `${f}.json`);
  const text = p ? JSON.stringify({ tool: 'tools/art/bake-paris-coplanar.mjs v2', file: f, unit: PLAN_UNIT, ...p }) : null;
  if (check) {
    const now = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (now !== text || (!!p) !== listed.has(f)) { stale++; console.log(`STALE ${f}: its plan differs from a fresh bake`); }
    continue;
  }
  if (p) { writeFileSync(file, text); listed.add(f); } else { if (existsSync(file)) unlinkSync(file); listed.delete(f); }
}
if (check) {
  console.log(stale ? `${stale} stale plans — run node tools/art/bake-paris-coplanar.mjs` : 'plans up to date');
  process.exit(stale ? 1 : 0);
}
writeFileSync(indexFile, JSON.stringify({ tool: 'tools/art/bake-paris-coplanar.mjs v2', files: [...listed].sort() }, null, 1) + '\n');
console.log(`→ ${OUT} (${listed.size} plans)`);
