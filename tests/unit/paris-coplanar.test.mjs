/**
 * Paris (m15) z-fighting fixes (user 12-05: "Fix z fighting across all missions", "No two coplanar surfaces with
 * different texture"):
 *  - the baked coplanar plans of the Paris GLBs (tools/art/bake-paris-coplanar.mjs, v2): every plan matches the GLB it
 *    was baked on (a rebuilt model fails here until it is baked again), never moves anything more than its cap, and moves
 *    boxes WHOLE (every triangle of a piece by one offset, or none of them); applied (art/m15-paris.js
 *    applyParisCoplanarPlan) each moved triangle's corners sit exactly its offset away, every other corner where it was
 *    (vertices shared with a moved box copied for it), gameplay measuring the authored geometry and the bounds the
 *    authored ones; and the moves part contacts without making new ones;
 *  - the quay blocks' joint cuts (cutBlockGeometry): a cut block ends on its joint plane and keeps the old block's UVs.
 */
import { test, assert, near } from './lib.mjs';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { lodPrint, planMeshes } from '../../src/art/coplanar-baked.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { quaySlab, quayUV } from '../../src/art/quay-stone.js';
import { parisGLBGeometry, applyParisCoplanarPlan, cutBlockGeometry, mergeParisOverlay } from '../../src/art/m15-paris.js';
import { modelTriangles, scanContacts, SEP } from '../../tools/art/paris-coplanar-core.mjs';

const D = new URL('../../assets/models/buildings/paris/', import.meta.url);
const loader = new GLTFLoader();
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
/** A Paris GLB as loadParisGLB prepares its geometry. */
async function scene(file) {
  const g = await new Promise((res, rej) => loader.parse(readGlbArrayBuffer(new URL(file, D)), '', res, rej));
  g.scene.traverse((o) => { if (o.isMesh) parisGLBGeometry(o, file, Array.isArray(o.material) ? '' : (o.material?.name || '')); });
  return g.scene;
}
const planOf = (file) => JSON.parse(readFileSync(new URL(`coplanar/${file}.json`, D), 'utf8'));
const index = JSON.parse(readFileSync(new URL('coplanar/index.json', D), 'utf8'));
/** plan → Map mesh key → Map triangle slot → [dx, dy, dz] (metres) */
function moves(plan) {
  const out = new Map();
  for (const m of plan.meshes) {
    const tm = new Map();
    for (const gr of m.groups) { let t = 0; for (const dt of gr.t) { t += dt; tm.set(t, gr.d.map((x) => x * plan.unit)); } }
    out.set(m.key, tm);
  }
  return out;
}

test('paris coplanar plans: each matches its GLB, moves nothing more than its cap', async () => {
  assert.ok(index.files.length >= 20, `plans listed: ${index.files.length}`);
  for (const f of index.files) {
    assert.ok(existsSync(new URL(f, D)), `${f}: no such GLB`);
    const plan = planOf(f);
    assert.equal(plan.v, 2, `${f}: plan format`);
    assert.equal(plan.file, f);
    assert.ok(plan.cap <= 0.012 + 1e-9, `${f}: cap ${plan.cap}`);
    for (const m of plan.meshes) for (const gr of m.groups) assert.ok(Math.hypot(...gr.d) * plan.unit <= plan.cap + plan.unit, `${f} ${m.key}: an offset of ${(Math.hypot(...gr.d) * plan.unit * 1000).toFixed(1)} mm`);
    assert.equal(lodPrint(await scene(f)), plan.print, `${f}: the GLB changed since its plan was baked (node tools/art/bake-paris-coplanar.mjs ${f})`);
  }
});

test('paris coplanar plans: boxes move whole, applied each vertex lands its offset away, no new contact', async () => {
  // (the corner café and the Arc hold boxes laid one into the other, sharing vertices: split, the moved one gets copies)
  for (const f of ['pont_paris_3arch.glb', 'paris_barge.glb', 'trocadero_palace.glb', 'haussmann_shop.glb', 'haussmann_corner_cafe.glb', 'arc_de_triomphe.glb']) {
    const plan = planOf(f), mv = moves(plan);
    const root = await scene(f), M = modelTriangles(root, planMeshes);
    // whole pieces: every triangle of a piece takes the same offset, or none does
    for (const pc of M.pieces) {
      const offs = pc.tris.map((t) => mv.get(M.meshes[M.mesh[t]].key)?.get(M.loc[t]));
      const moved = offs.filter(Boolean);
      if (!moved.length) continue;
      assert.equal(moved.length, offs.length, `${f}: a piece of ${pc.tris.length} triangles moved in part (${moved.length})`);
      for (const o of moved) assert.ok(Math.hypot(o[0] - moved[0][0], o[1] - moved[0][1], o[2] - moved[0][2]) < 1e-9, `${f}: one piece, two offsets`);
    }
    // applied: corners where the plan puts them, bounds and gameplay geometry the authored ones
    const before = new Map(), applied = await scene(f);
    applied.updateMatrixWorld(true);
    applied.traverse((o) => { if (o.isMesh) before.set(o, o.geometry); });
    await applyParisCoplanarPlan(applied, f, plan);
    const inv = new THREE.Matrix4().copy(applied.matrixWorld).invert(), v = new THREE.Vector3(), w = new THREE.Vector3();
    let worst = 0, changed = 0;
    for (const { o, key } of planMeshes(applied)) {
      const g0 = before.get(o), g = o.geometry, Mx = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), tm = mv.get(key);
      if (g !== g0) {
        changed++;
        assert.equal(gameplayGeometry(g), gameplayGeometry(g0), `${f} ${key}: gameplay geometry`);
        assert.ok(g.boundingSphere.equals(g0.boundingSphere) && g.boundingBox.equals(g0.boundingBox), `${f} ${key}: bounds`);
      }
      const I0 = g0.index, I = g.index, n = I ? I.count : g.getAttribute('position').count;
      assert.equal(n, I0 ? I0.count : g0.getAttribute('position').count, `${f} ${key}: triangles`);
      for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(g0.getAttribute('position'), I0 ? I0.getX(t + k) : t + k).applyMatrix4(Mx);
        w.fromBufferAttribute(g.getAttribute('position'), I ? I.getX(t + k) : t + k).applyMatrix4(Mx);
        const d = tm?.get(t) || [0, 0, 0];
        worst = Math.max(worst, Math.hypot(w.x - v.x - d[0], w.y - v.y - d[1], w.z - v.z - d[2]));
      }
    }
    assert.ok(worst < 5e-4, `${f}: a corner ${(worst * 1000).toFixed(2)} mm off its planned place`);
    assert.ok(changed > 0, `${f}: nothing moved`);
    // the moved model touches nothing the authored one did not (by piece pair and facing; the same pieces)
    const Ma = modelTriangles(applied, planMeshes);
    Ma.piece = M.piece; Ma.pieces = M.pieces;
    const key = (MM, c) => { const f2 = (t) => [0, 1, 2].map((s) => Math.round(MM.nrm[t * 3 + s] * 20)).join(','); const pa = MM.piece[c.a], pb = MM.piece[c.b]; return `${Math.min(pa, pb)}|${Math.max(pa, pb)}|${f2(c.a)}`; };
    const had = new Set(scanContacts(M).map((c) => key(M, c)));
    const added = scanContacts(Ma).filter((c) => !had.has(key(Ma, c)));
    assert.equal(added.length, 0, `${f}: ${added.length} new contacts within ${SEP.T * 1000} mm`);
  }
});

test('Notre-Dame chevet (pass-1 overlay): merged into the authored meshes, gameplay measures the authored apse, no contact', async () => {
  // user 12-06: "Notre dam the walls that make a semicircle are not as well textured as the remaining structure"
  const root = await scene('notre_dame.glb');
  await applyParisCoplanarPlan(root, 'notre_dame.glb', planOf('notre_dame.glb'));
  const over = await scene('notre_dame.pass1.glb');
  // (loadParisGLB hands every Paris mesh its cached material: the twins share one object)
  const mats = new Map(), tris = (g) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  for (const r of [root, over]) r.traverse((o) => { if (o.isMesh) { const n = o.material.name; if (!mats.has(n)) mats.set(n, new THREE.MeshBasicMaterial({ name: n })); o.material = mats.get(n); } });
  const before = new Map(), extra = new Map();
  root.traverse((o) => { if (o.isMesh) before.set(o, o.geometry); });
  over.traverse((o) => { if (o.isMesh) extra.set(o.material, tris(o.geometry)); });
  const overlay = new THREE.Group();
  over.traverse((o) => { if (o.isMesh) { const c = o.clone(); c.name = `overlay:${o.name}`; overlay.add(c); } });
  const left = mergeParisOverlay(root, over);
  let meshes = 0, added = 0;
  over.traverse((o) => { if (o.isMesh) meshes++; });
  assert.equal(meshes, 0, `${meshes} overlay meshes left unmerged (each would be a draw call more)`);
  assert.ok(left.length === 0);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g0 = before.get(o), g = o.geometry;
    assert.ok(g0, `${o.name}: a mesh more`);
    assert.equal(gameplayGeometry(g), gameplayGeometry(g0), `${o.name}: gameplay measures the authored geometry`);
    assert.equal(tris(g), tris(g0) + (extra.get(o.material) || 0), `${o.name}: triangles`);
    added += extra.get(o.material) || 0;
  });
  assert.ok(added > 4000, `chevet triangles merged: ${added}`);
  // the authored apse is still what gameplay measures (hidden, not removed): stone_limestone keeps its 3048 triangles
  root.traverse((o) => { if (o.isMesh && o.material.name === 'stone_limestone') assert.equal(tris(gameplayGeometry(o.geometry)), 3048); });
  // no face of the chevet lies in a plane with a face of the cathedral it was laid against, nor with another of its own
  const both = await scene('notre_dame.glb');
  both.add(overlay);
  const M = modelTriangles(both, planMeshes);
  const isOver = (t) => M.meshes[M.mesh[t]].o.name.startsWith('overlay:');
  const hits = scanContacts(M).filter((c) => isOver(c.a) || isOver(c.b));
  assert.equal(hits.length, 0, `${hits.length} coplanar contacts of the chevet within ${SEP.T * 1000} mm`);
});

test('paris coplanar plans: a plan baked on other geometry is left alone', async () => {
  const root = await scene('paris_barge.glb'), before = new Map();
  root.traverse((o) => { if (o.isMesh) before.set(o, o.geometry); });
  await applyParisCoplanarPlan(root, 'paris_barge.glb', { ...planOf('paris_barge.glb'), print: 'not-this-geometry' });
  root.traverse((o) => { if (o.isMesh) assert.equal(o.geometry, before.get(o), o.name); });
});

test('quay block joint cuts: a straight joint and a turn end on their planes, the UVs stay the old block\'s', () => {
  // straight run: a 2.45 m block cut to its 2.2 m step (both ends): the ends at ±1.1, u where the old box had it
  const g = cutBlockGeometry(2.45, 1, 2, { a: -1.1, b: 0 }, { a: 1.1, b: 0 });
  const P = g.attributes.position, U = g.attributes.uv;
  for (let i = 0; i < P.count; i++) assert.ok(Math.abs(Math.abs(P.getX(i)) - 1.1) < 1e-6, `vertex ${i} x ${P.getX(i)}`);
  for (let i = 8; i < 20; i++) assert.ok(Math.abs(U.getX(i) - (P.getX(i) / 2.45 + 0.5)) < 1e-6, `top / front face u at vertex ${i}`);
  // a turn: the plane x = 1.1 + 0.3 z leaves the block at z = 0.4167 (beyond: the old square end stays)
  const k = cutBlockGeometry(2.45, 1, 2, null, { a: 1.1, b: 0.3 });
  const K = k.attributes.position;
  let kink = 0;
  for (let i = 0; i < K.count; i++) {
    const x = K.getX(i), z = K.getZ(i);
    if (x < 0) { assert.ok(Math.abs(x + 1.225) < 1e-6, 'the uncut end stays'); continue; }
    assert.ok(Math.abs(x - Math.min(1.225, 1.1 + 0.3 * z)) < 1e-6, `vertex ${i} (${x}, ${z}) on the cut`);
    if (Math.abs(z - 0.125 / 0.3) < 1e-6) kink++;
  }
  assert.ok(kink >= 4, 'an extra vertex column where the plane leaves the block');
  // no cut at all: the plain box
  assert.equal(cutBlockGeometry(2.45, 1, 2, null, null).attributes.position.count, 24);
});

test('quay slab: a rounded coping stays between both mitres, including the water-side overhang', () => {
  const left = { a: -1.05, b: -.22 }, right = { a: 1.05, b: .18 };
  for (const [h, d, edge] of [[2.46, 2.5, .017], [.12, 1.75, .012], [.12, 2.725, .012], [.16, .48, .022]]) {
    const g = quaySlab(2.32, h, d, left, right, 53, edge);
    const { position: p, normal: n, uv } = g.attributes;
    let start = 0, end = 0, rounded = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const a = x - left.a - left.b * z, b = right.a + right.b * z - x;
      assert.ok(a >= -1e-6 && b >= -1e-6);
      if (Math.abs(a) < 1e-6) start++;
      if (Math.abs(b) < 1e-6) end++;
      if (n.getY(i) > .01 && n.getY(i) < .99) rounded++;
      near(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), 1);
      assert.ok(Number.isFinite(uv.getX(i) + uv.getY(i)));
    }
    assert.ok(start && end && rounded);
    assert.equal(g.parameters.depth, d);
    g.dispose();
  }
});

test('quay UV: 40 cm of parapet shows two courses at the same scale on either side of a joint', () => {
  const u = [[], []];
  for (const [k, len] of [[0, 2], [1, 1.72]]) {
    const end = len / 2;
    const box = cutBlockGeometry(len + .08, .4, .436, { a: -end, b: 0 }, { a: end, b: 0 });
    const { position: p, normal: n, uv } = quayUV(box, k * 2 + end, 4).attributes;
    for (let i = 0; i < p.count; i++) {
      const face = n.getZ(i);
      if (!face) continue;
      near(uv.getY(i) * 8, p.getY(i) > 0 ? 6 : 4);
      near(uv.getX(i) * 1.6, face * (k * 2 + end + p.getX(i)));
      if (p.getX(i) * (k ? -1 : 1) > 0) u[k].push(uv.getX(i));
    }
    box.dispose();
  }
  assert.equal(u[0].length, 4);
  assert.deepEqual(u[0], u[1]);
});
