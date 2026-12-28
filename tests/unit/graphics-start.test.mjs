import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWebGPU, openSurface, startupChoices } from '../../src/engine/startup-graphics.js';

function driver(...responses) {
  const requests = [];
  function create() {
    return { getContext(api, attrs) {
      assert.equal(api, 'webgl2');
      requests.push(attrs);
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return value;
    } };
  }
  return { requests, create };
}
const gl = { getContextAttributes: () => ({ stencil: true, depth: true }), isContextLost: () => false };
const fakeGPU = adapter => ({ gpu: { requestAdapter: async () => adapter } });

test('the WebGL 2 game canvas is retained with split-view stencil and test capture flags', () => {
  const { requests, create } = driver(gl);
  const r = openSurface({ mode: 'auto', preserveDrawingBuffer: true }, create);
  assert.equal(requests.length, 1);
  assert.ok(r.canvas);
  assert.equal(r.fallback, false);
  const a = requests[0];
  assert.equal(a.powerPreference, 'high-performance');
  assert.ok(a.preserveDrawingBuffer && a.depth && a.stencil && !a.antialias && !a.failIfMajorPerformanceCaveat);
});

test('a blocked or denied adapter can fall back to the system without rerequesting it', () => {
  for (const failure of [null, new Error('blocked')]) {
    const system = driver(failure, gl);
    assert.equal(openSurface({ mode: 'auto' }, system.create).fallback, true);
    assert.deepEqual(system.requests.map(o => o.powerPreference), ['high-performance', 'default']);
    const power = driver(failure, gl);
    assert.equal(openSurface({ mode: 'low-power' }, power.create).powerPreference, 'default');
    assert.deepEqual(power.requests.map(o => o.powerPreference), ['low-power', 'default']);
    const legacy = driver(failure, gl);
    assert.deepEqual(openSurface({ mode: 'webgl2' }, legacy.create), { reason: 'blocked' });
    assert.equal(legacy.requests.length, 1);
  }
});

test('lost contexts and missing stencil are refused and discarded', () => {
  let drops = 0;
  for (const [actual, reason] of [[null, 'lost'], [{ depth: true, stencil: false }, 'buffers']]) {
    const rejected = { ...gl, getContextAttributes: () => actual, getExtension: () => ({ loseContext() { drops++; } }) };
    assert.equal(openSurface({ mode: 'webgl2' }, driver(rejected).create).reason, reason);
  }
  const lost = driver({ ...gl, isContextLost: () => true });
  assert.deepEqual(openSurface({ mode: 'webgl2' }, lost.create), { reason: 'lost' });
  assert.equal(drops, 2);
});

test('startup switches cannot select an unsupported preset or pretend WebGPU is active', () => {
  const setup = p => startupChoices(new URLSearchParams(p));
  assert.deepEqual(setup('mission=m15&preset=ultra'), { mode: 'auto', quality: 'ultra', setup: false });
  assert.deepEqual(setup('graphics&renderer=low-power'), { mode: 'low-power', quality: 'auto', setup: true });
  assert.deepEqual(setup('renderer=webgpu&preset=constructor'), { mode: 'auto', quality: 'auto', setup: true });
});

test('WebGPU checks every stage and releases diagnostic devices with and without a queue', async () => {
  assert.equal(await checkWebGPU({}), 'unavailable');
  assert.equal(await checkWebGPU(fakeGPU(null)), 'adapter');
  assert.equal(await checkWebGPU({ gpu: { requestAdapter() { throw Error('denied'); } } }), 'adapter');
  assert.equal(await checkWebGPU(fakeGPU({ requestDevice: async () => { throw Error('lost'); } })), 'device');
  let closed = 0;
  for (const queue of [null, {}]) {
    const browser = fakeGPU({ requestDevice: async () => ({ queue, destroy() { closed++; } }) });
    assert.equal(await checkWebGPU(browser), queue ? 'ready' : 'device');
  }
  assert.equal(closed, 2);
});

test('a late WebGPU adapter is ignored and a late device is destroyed', async () => {
  let grant, calls = 0;
  const stalled = new Promise(resolve => { grant = resolve; });
  assert.equal(await checkWebGPU(fakeGPU(stalled), 2), 'timeout');
  grant({ requestDevice: () => { calls++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
  const late = new Promise(resolve => { grant = resolve; });
  assert.equal(await checkWebGPU(fakeGPU({ requestDevice: () => late }), 2), 'timeout');
  grant({ queue: {}, destroy: () => { calls++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
});
