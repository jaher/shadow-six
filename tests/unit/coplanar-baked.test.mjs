/**
 * Baked coplanar plans (art/coplanar-baked.js, tools/art/bake-coplanar.mjs): every plan matches the GLB it was baked
 * on (a rebuilt asset fails here until it is baked again), and a plan applied to a placed instance's LOD puts every
 * triangle where the separation itself puts it, on the instance's own geometry copies — the shared template stays
 * untouched; a geometry other than the baked one is left alone.
 */
import { test, assert } from './lib.mjs';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BAKE_OPTS, lodPrint, applyLodPlan, planMeshes } from '../../src/art/coplanar-baked.js';
import { applyAssetFixups, COPLANAR_SPLIT, NUDGE_BAKED, NUDGE_OPTS } from '../../src/art/building-fixups.js';
import { nudgeCoplanar } from '../../src/art/coplanar-nudge.js';
import { applyNudgePlan } from '../../src/art/coplanar-nudge-baked.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { separateCoplanar } from '../../src/art/coplanar-split.js';
import { BAKED_FLAG, prepareScene } from '../../src/art/building-library.js';
import { BAKED_SPLIT } from '../../src/missions/expansion/e06_thin_ice.js';
import { restoreSnowWinding } from '../../src/art/snow-winding.js';
import { SNOW_WINDING_FILES } from '../../src/art/snow-winding-files.js';

const B = new URL('../../assets/models/buildings/', import.meta.url);
const MAN = {};
for (const f of readdirSync(B).filter((x) => /^manifest.*\.json$/.test(x))) Object.assign(MAN, JSON.parse(readFileSync(new URL(f, B), 'utf8')).assets || {});
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
/** The load's fixups in node: building-fixups' camo-net pass loads its textures unconditionally — an image stub for
 *  that synchronous call only (a DOM left behind would change what other test modules do at import). */
function fixups(root, name, i, o) {
  const had = 'document' in globalThis;
  if (!had) globalThis.document = { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {}, set src(v) { /* never loads */ } }) };
  try { return applyAssetFixups(root, name, i, 'assets/', MAN[name], o); } finally { if (!had) delete globalThis.document; }
}
/** A LOD scene as the building library prepares it (flags dropped, the load's fixups) — on e06, the map whose own
 *  instances take the plans: a snow map, which draws a released file as master did (art/snow-winding.js). */
async function lodScene(name, i) {
  const g = await new Promise((res, rej) => loader.parse(readGlbArrayBuffer(new URL(`../${MAN[name].lods[i].url}`, B)), '', res, rej));
  if (SNOW_WINDING_FILES.has(MAN[name].lods[i].url)) restoreSnowWinding(g);
  const root = g.scene, flags = [];
  root.traverse((x) => { if (BAKED_FLAG.test(x.name)) flags.push(x); });
  for (const f of flags) f.removeFromParent();
  fixups(root, name, i);
  return root;
}
const planOf = (name) => JSON.parse(readFileSync(new URL(`coplanar/${name}.json`, B), 'utf8'));
/** Every triangle corner in root space, by mesh key. */
function corners(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), out = new Map(), v = new THREE.Vector3();
  for (const { o, key } of planMeshes(root)) {
    const g = o.geometry, P = g.getAttribute('position'), I = g.index, n = I ? I.count : P.count, a = [];
    const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let t = 0; t < n; t++) { v.fromBufferAttribute(P, I ? I.getX(t) : t).applyMatrix4(M); a.push(v.x, v.y, v.z); }
    out.set(key, a);
  }
  return out;
}
/** The bake's stages (tools/art/bake-coplanar.mjs runStage), on a scene of its own. */
function stages(root, opts) {
  for (const st of opts.stages) {
    const o = { ...st };
    if (st.fixedRx) o.fixed = new RegExp(st.fixedRx);
    delete o.fixedRx; delete o.only;
    const parked = [];
    if (st.only) {
      const rx = new RegExp(st.only);
      for (const { o: m } of planMeshes(root)) if (!(Array.isArray(m.material) ? m.material : [m.material]).some((x) => rx.test(x?.name || ''))) parked.push([m, m.parent]);
      for (const [m, p] of parked) p.remove(m);
    }
    try { separateCoplanar(root, o); } finally { for (const [m, p] of parked) p.add(m); }
  }
}

test('coplanar-baked: every asset in BAKE_OPTS has a plan, baked with its options, for every LOD, on the geometry the game loads', async () => {
  for (const name of Object.keys(BAKE_OPTS)) {
    assert.ok(existsSync(new URL(`coplanar/${name}.json`, B)), `${name}: a plan (node tools/art/bake-coplanar.mjs ${name})`);
    assert.equal(COPLANAR_SPLIT.has(name), false, `${name}: not split at load as well`);
    const plan = planOf(name);
    assert.deepEqual(plan.opts, BAKE_OPTS[name], `${name}: baked with its BAKE_OPTS (re-bake after changing them)`);
    assert.equal(plan.lods.length, MAN[name].lods.length, `${name}: a plan per LOD`);
    for (const lp of plan.lods) assert.equal(lodPrint(await lodScene(name, lp.lod)), lp.print, `${name} lod${lp.lod}: the GLB is the one baked (re-run tools/art/bake-coplanar.mjs ${name})`);
  }
});

test('coplanar-baked: e06 opts its own instances in — every one with a baked plan', () => {
  for (const { asset } of BAKED_SPLIT) assert.ok(BAKE_OPTS[asset], `${asset} baked`);
});

test('coplanar-baked: a plan puts every triangle where the separation puts it, on the instance\'s own geometry copies', async () => {
  for (const [name, lod] of [['church_village_b', 2], ['house_halftimber_c', 2], ['fishing_shed_a_snow', 2]]) {
    const plan = planOf(name), lp = plan.lods.find((q) => q.lod === lod);
    const template = await lodScene(name, lod);
    const shared = new Map(planMeshes(template).map(({ o, key }) => [key, o.geometry]));
    const inst = template.clone(true); // (as createBuilding attaches a LOD: geometries shared with the template)
    const moved = applyLodPlan(inst, lp, { name, warn: null });
    assert.equal(moved, lp.meshes.reduce((s, m) => s + m.tris.length, 0), `${name} lod${lod}: every planned triangle moved`);
    for (const { o, key } of planMeshes(inst)) {
      const own = lp.meshes.some((m) => m.key === key);
      assert.equal(o.geometry !== shared.get(key), own, `${name} ${key}: ${own ? 'its own copy' : 'still the shared geometry'}`);
    }
    assert.equal(lodPrint(template), lp.print, `${name}: the template untouched`);
    // the separation run afresh on another copy: the same corners (to the plan's 0.1 mm and the GLB's quantisation)
    const ref = await lodScene(name, lod);
    stages(ref, plan.opts);
    const a = corners(inst), b = corners(ref);
    let worst = 0;
    for (const [key, xs] of a) { const ys = b.get(key); for (let k = 0; k < xs.length; k++) worst = Math.max(worst, Math.abs(xs[k] - ys[k])); }
    assert.ok(worst < 0.0015, `${name} lod${lod}: every corner where the separation puts it (worst ${(worst * 1000).toFixed(2)} mm)`);
  }
});

test('coplanar-baked: a geometry other than the baked one is left alone (a stale plan never moves the wrong triangles)', async () => {
  const name = 'church_village_b', plan = planOf(name), lp = plan.lods.find((q) => q.lod === 2);
  const inst = (await lodScene(name, 2)).clone(true);
  const m = planMeshes(inst).find(({ key }) => key === lp.meshes[0].key).o;
  m.geometry = m.geometry.clone();
  const P = m.geometry.getAttribute('position');
  P.setX(0, P.getX(0) + 7); // (the "rebuilt" asset: a raw quantised step of 7)
  const warned = [];
  assert.equal(applyLodPlan(inst, lp, { name, warn: (s) => warned.push(s) }), 0);
  assert.equal(warned.length, 1);
});

/** A LOD as art/building-library.js loadLod builds the template: authored winding registered, prepareScene, fixups(o). */
async function libScene(name, i, o) {
  const g = await new Promise((res, rej) => loader.parse(readGlbArrayBuffer(new URL(`../${MAN[name].lods[i].url}`, B)), '', res, rej));
  registerAuthoredWinding(g);
  prepareScene(g.scene);
  fixups(g.scene, name, i, o);
  return g.scene;
}
const rawPos = (A) => (A.isInterleavedBufferAttribute ? { arr: A.data.array, st: A.data.stride, of: A.offset } : { arr: A.array, st: 3, of: 0 });

test('coplanar-nudge-baked: every NUDGE_BAKED asset has a plan for every LOD; applied at load it writes what the nudge writes, value for value, and gameplay keeps the authored geometry', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    for (const name of NUDGE_BAKED) {
      assert.ok(!COPLANAR_SPLIT.has(name), `${name}: one mechanism`);
      const file = new URL(`nudge/${name}.json`, B);
      assert.ok(existsSync(file), `${name}: a nudge plan (node tools/art/bake-coplanar.mjs ${name})`);
      const plan = JSON.parse(readFileSync(file, 'utf8'));
      assert.equal(plan.lods.length, MAN[name].lods.length, `${name}: a plan for every LOD`);
      for (let i = 0; i < MAN[name].lods.length; i++) {
        const ran = await libScene(name, i, { nudge: (r) => nudgeCoplanar(r, { ground: true, ...NUDGE_OPTS[name] }) });
        const baked = await libScene(name, i, { nudgePlan: plan });
        const authored = await libScene(name, i, { nudge: () => {} });
        const A = planMeshes(ran), Bm = planMeshes(baked), C = planMeshes(authored);
        assert.equal(A.length, Bm.length, `${name} lod${i}: meshes`);
        for (let k = 0; k < A.length; k++) {
          const a = A[k].o.geometry, b = Bm[k].o.geometry, c = C[k].o.geometry, where = `${name} lod${i} ${A[k].key}`;
          const pa = rawPos(a.getAttribute('position')), pb = rawPos(b.getAttribute('position'));
          assert.ok(pa.arr.constructor === pb.arr.constructor && pa.st === pb.st && pa.of === pb.of && pa.arr.length === pb.arr.length, `${where}: the nudge's storage`);
          for (let j = 0; j < pa.arr.length; j++) if (pa.arr[j] !== pb.arr[j]) assert.fail(`${where}: position value ${j}: ${pb.arr[j]} (plan) vs ${pa.arr[j]} (nudge)`);
          assert.deepEqual(Array.from(b.index?.array || []), Array.from(a.index?.array || []), `${where}: the nudge's index`);
          // gameplay: the authored positions and index (the authored winding where the GLB records one)
          const gb = gameplayGeometry(b), gc = gameplayGeometry(c), qb = rawPos(gb.getAttribute('position')), qc = rawPos(gc.getAttribute('position'));
          assert.ok(qb.arr.length === qc.arr.length && qb.arr.every((v, j) => v === qc.arr[j]), `${where}: gameplay measures the authored positions`);
          assert.deepEqual(Array.from(gb.index?.array || []), Array.from(gc.index?.array || []), `${where}: gameplay measures the authored triangles`);
        }
      }
    }
  } finally { console.warn = warn; }
});

test('coplanar-nudge-baked: a geometry other than the baked one is left alone', async () => {
  const name = [...NUDGE_BAKED][0], plan = JSON.parse(readFileSync(new URL(`nudge/${name}.json`, B), 'utf8'));
  const root = await libScene(name, 0, { nudge: () => {} });
  const lp = { ...plan.lods[0], print: `${plan.lods[0].print}x` };
  const before = planMeshes(root).map(({ o }) => [o.geometry, o.geometry.getAttribute('position')]);
  let warned = 0;
  assert.equal(applyNudgePlan(root, lp, { name, warn: () => warned++ }), 0);
  assert.equal(warned, 1);
  planMeshes(root).forEach(({ o }, k) => assert.ok(o.geometry === before[k][0] && o.geometry.getAttribute('position') === before[k][1], 'untouched'));
});

test('coplanar-nudge-baked: a missing plan (its file a 404) or a LOD without one is said aloud, not drawn silently without its nudge', async () => {
  const name = [...NUDGE_BAKED][0], plan = JSON.parse(readFileSync(new URL(`nudge/${name}.json`, B), 'utf8'));
  const warn = console.warn, said = [];
  console.warn = (s) => said.push(String(s));
  try {
    for (const [what, nudgePlan] of [['no plan', null], ['no LOD 0', { ...plan, lods: plan.lods.filter((q) => q.lod !== 0) }]]) {
      said.length = 0;
      const g = await new Promise((res, rej) => loader.parse(readGlbArrayBuffer(new URL(`../${MAN[name].lods[0].url}`, B)), '', res, rej));
      registerAuthoredWinding(g); prepareScene(g.scene);
      const out = fixups(g.scene, name, 0, { nudgePlan });
      assert.ok(!out.includes('coplanar-nudge'), `${what}: no nudge`);
      assert.ok(said.some((s) => s.includes('[coplanar-nudge-baked]') && s.includes(name)), `${what}: a warning (${said.join(' | ')})`);
    }
    said.length = 0;
    await libScene(name, 0, { nudgePlan: plan });
    assert.ok(!said.some((s) => s.includes('[coplanar-nudge-baked]')), 'its plan: no warning');
  } finally { console.warn = warn; }
});
