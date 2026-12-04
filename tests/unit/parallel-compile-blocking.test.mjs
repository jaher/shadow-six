/**
 * engine/parallel-compile.js compileAhead without KHR_parallel_shader_compile (ANGLE on Vulkan, as the GPU tests run
 * since 2026-12-03): by default it steps aside (null, the frame untouched: the real frame compiles as it always did);
 * `blocking` runs the probe anyway — nothing drawn, every new program created there and given its first use (the link
 * waited on) inside compileAhead itself, so the frame that later draws with it links nothing (the walkthrough's scope
 * lens: debug/walkthrough-scope.js warmScope). A lost context still steps aside. A fake renderer stands in for three's:
 * renderBufferDirect acquires the material's program (a new one pushed on renderer.info.programs) and fetches its
 * uniforms, the way three's setProgram does.
 */
import { test, assert } from './lib.mjs';
import { compileAhead } from '../../src/engine/parallel-compile.js';

function fakeRenderer({ ext = false, lost = false } = {}) {
  const programs = [], byMaterial = new Map(), props = new Map(), drawn = [], uses = [];
  const gl = { isContextLost: () => lost, getExtension: (n) => (ext && n === 'KHR_parallel_shader_compile' ? {} : null) };
  const r = {
    info: { programs },
    getContext: () => gl,
    properties: { get: (o) => { if (!props.has(o)) props.set(o, {}); return props.get(o); } },
    initTexture() {},
    renderBufferDirect(camera, scene, geometry, material) {
      let p = byMaterial.get(material);
      if (!p) {
        // three: a new program (compile + link issued) is pushed on the list; without the extension it is ready at once
        p = { program: {}, name: material.name, ready: !ext, isReady() { return this.ready; } };
        p.getUniforms = () => { uses.push(p.name); return {}; };
        p.getAttributes = () => ({});
        byMaterial.set(material, p);
        programs.push(p);
      }
      p.getUniforms(); // (three's setProgram: the program's first use waits for its link)
      drawn.push(material.name);
    },
  };
  return { r, drawn, uses, programs };
}

const frameOf = (f, mats) => () => { for (const m of mats) f.r.renderBufferDirect(null, null, null, m, null, null); };

test('compileAhead without the extension: null by default, the frame never run', async () => {
  const f = fakeRenderer({ ext: false });
  let ran = 0;
  const res = await compileAhead(f.r, () => { ran++; frameOf(f, [{ name: 'lens' }])(); }, { all: true });
  assert.equal(res, null);
  assert.equal(ran, 0);
  assert.equal(f.programs.length, 0);
});

test('compileAhead blocking without the extension: programs created and used in it, nothing drawn', async () => {
  const f = fakeRenderer({ ext: false });
  const mats = [{ name: 'scope-lens' }, { name: 'scope-highlight-skinned' }, { name: 'scope-highlight-static' }];
  const res = await compileAhead(f.r, frameOf(f, mats), { all: true, blocking: true });
  assert.ok(res, 'it ran');
  assert.equal(res.parallel, false);
  assert.equal(res.programs, 3, 'the three new programs');
  assert.equal(res.timedOut, false);
  assert.deepEqual(f.drawn, [], 'every draw skipped (the canvas untouched)');
  assert.deepEqual(f.uses, ['scope-lens', 'scope-highlight-skinned', 'scope-highlight-static'], 'each given its first use (the link waited on) by compileAhead');
  // the real frame later: no new program, nothing more to link
  f.uses.length = 0;
  frameOf(f, mats)();
  assert.equal(f.programs.length, 3, 'no program created by the real frame');
  assert.deepEqual(f.drawn, ['scope-lens', 'scope-highlight-skinned', 'scope-highlight-static']);
});

test('compileAhead blocking with a lost context: steps aside', async () => {
  const f = fakeRenderer({ ext: false, lost: true });
  let ran = 0;
  const res = await compileAhead(f.r, () => { ran++; }, { all: true, blocking: true });
  assert.equal(res, null);
  assert.equal(ran, 0);
});

test('compileAhead with the extension: unchanged (parallel, the links polled before the first use)', async () => {
  const f = fakeRenderer({ ext: true });
  const mats = [{ name: 'a' }, { name: 'b' }];
  // (the driver links them meanwhile: ready a moment after the probe)
  setTimeout(() => { for (const p of f.programs) p.ready = true; }, 15);
  const res = await compileAhead(f.r, frameOf(f, mats), { all: true });
  assert.ok(res);
  assert.equal(res.parallel, true);
  assert.equal(res.programs, 2);
  assert.deepEqual(f.drawn, []);
  assert.deepEqual(f.uses, ['a', 'b']);
});
