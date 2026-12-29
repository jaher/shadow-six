import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { GpuCompressor, blockBytes, mipLevels } from '../../src/engine/gpu-compress.js';
import { compressedRefillsIdle, loadCompressedTexture, texturesLoaded } from '../../src/engine/texture-memory.js';
import { loadScreenDown } from '../../src/engine/post-load.js';

// A separate upgrade queue keeps this fixture independent of other tests'
// simulated idle callbacks. Keep the game's public counters in place.
const counters = globalThis.__ssHdTextures;
const { hdTexturesIdle, hdTextureStats, registerHdTexture, resetHdTextures, startHdTextures } =
  await import('../../src/engine/hd-textures.js?bindings');
globalThis.__ssHdTextures = counters;

const image = width => ({ width, height:width });

// Keep the real compressor's in-place conversion, shared mip records and
// release hooks. Only the encoder output and image decode are simulated.
function compressor() {
  const c = new GpuCompressor({ getContext:() => ({}) }, { codec:null });
  c.codec = 'bc7';
  c.format = THREE.RGBA_BPTC_Format;
  c.encodeImage = async ({width:w}) => Array.from({length:mipLevels(w,w)}, (_,i) =>
    new Uint8Array(blockBytes(w>>i,w>>i)));
  return c;
}

async function upgrade(t,c,decode) {
  resetHdTextures();
  loadScreenDown();
  const sent = [];
  let old;
  registerHdTexture(t,'file:///fixtures/1k_diff.jpg',{ size:[1024,1024], onSwap:(_,s) => { old = s; } });
  const renderer = { initTexture(tex) {
    // This is the dataReady branch of three's compressedTexSubImage2D.
    if (tex.isCompressedTexture && tex.source.dataReady) {
      for (const m of tex.mipmaps) sent.push(ArrayBuffer.isView(m.data) ? m.data.byteLength : null);
    }
    tex.onUpdate?.(tex);
  } };
  try {
    startHdTextures({renderer,deps:{fetch:async () => ({}),decode,idle:async () => {},
      compress:tmp => c.compress(tmp,{reload:async () => image(1024)})}});
    await hdTexturesIdle();
    assert.equal(hdTextureStats.upgraded,1);
    return {sent,old};
  } finally { resetHdTextures(); }
}

test('HD decode overlapping the base upload sends a complete compressed chain',async () => {
  const t = new THREE.Texture(image(512)), c = compressor();
  let base;
  const {sent,old} = await upgrade(t,c,async () => {
    await c.compress(t,{reload:async () => image(512)});
    base = t.source;
    t.onUpdate(t); // a first draw releases all ten half-size levels
    return image(1024);
  });
  assert.equal(sent.filter(n => n === null).length,0,'null compressed levels at the HD upload');
  assert.deepEqual(sent,Array.from({length:11},(_,i) => blockBytes(1024>>i,1024>>i)));
  assert.equal(old,base);
  assert.equal(t.image.width,1024);
  assert.equal(t.source.dataReady,false,'release the new levels too');
});

for (const before of [true,false]) {
  test('a base refill finishing '+(before?'before':'after')+' the HD swap serves and releases only the old sampler',async () => {
    const t = new THREE.Texture(image(512)), c = compressor();
    const gate = Promise.withResolvers();
    await c.compress(t,{reload:() => gate.promise});
    t.onUpdate(t);
    const sibling = t.clone();
    sibling.wrapS = THREE.RepeatWrapping;
    t.onUpdate(t); sibling.onUpdate(sibling); // both wait on the released source
    if (before) { gate.resolve(image(512)); await compressedRefillsIdle(); }
    await upgrade(t,c,async () => image(1024));
    const v = t.version;
    if (!before) { gate.resolve(image(512)); await compressedRefillsIdle(); }
    assert.equal(t.version,v,'base refill scheduled an HD upload');
    assert.ok(!t.source.dataReady && t.mipmaps.every(m => m.data === null));
    assert.ok(sibling.source.dataReady && sibling.mipmaps.every(m => m.data?.byteLength === blockBytes(m.width,m.height)));
    sibling.onUpdate(sibling);
    assert.equal(sibling.source.dataReady,false,'a stale waiter held the base chain open');
  });
}

test('a late base image cannot replace an already uploaded HD source',async () => {
  let finish, t, loaded;
  const proto = THREE.ImageLoader.prototype, load = proto.load;
  try {
    proto.load = (_,done) => { finish = done; };
    t = loadCompressedTexture('file:///fixtures/512_diff.jpg',tex => { loaded = tex; });
  } finally { proto.load = load; }
  try { await upgrade(t,compressor(),async () => image(1024)); }
  finally { finish(image(512)); await texturesLoaded(); }
  assert.equal(loaded,t);
  assert.equal(t.image.width,1024);
});

test('HD registration after compression preserves the original image orientation and alpha', async () => {
  for (const [flipY, premultiplyAlpha] of [[true,false],[false,true],[false,false]]) {
    const t = new THREE.Texture(image(512)), c = compressor(), flags = [];
    t.flipY = flipY;
    t.premultiplyAlpha = premultiplyAlpha;
    const encode = c.encodeImage;
    c.encodeImage = (img,p) => {
      flags.push([p.flipY,p.premultiplyAlpha]);
      return encode(img,p);
    };
    await c.compress(t,{ reload:async () => image(512) });
    assert.ok(!t.flipY && !t.premultiplyAlpha,'compressed blocks already include both transforms');
    let usedBitmap;
    await upgrade(t.clone(),c,async (_,bitmap) => { usedBitmap = bitmap; return image(1024); });
    assert.deepEqual(flags,[[flipY,premultiplyAlpha],[flipY,premultiplyAlpha]]);
    assert.equal(usedBitmap,!flipY && !premultiplyAlpha);
  }
});
