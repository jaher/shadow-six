/**
 * Prints of a loaded library GLB as the game holds it (art/snow-winding.js; tests/unit/snow-winding.test.mjs,
 * tools/art/snow-winding-check.mjs): per mesh, in traversal order, a hash of everything the renderer draws from its
 * geometry — the index (type, count, bytes), every attribute (interleaved or not, stride, offset, item size,
 * normalization, type, count and the bytes of its whole buffer), the bounds GLTFLoader set — and of what gameplay
 * measures (the registered gameplay geometry's index, art/gameplay-winding.js). Two loads with equal prints draw and
 * measure byte for byte the same.
 */
import { createHash } from 'node:crypto';
import { readGlbArrayBuffer } from '../glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { restoreSnowWinding } from '../../src/art/snow-winding.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));

/** Parse a GLB (file path, Buffer or ArrayBuffer) with three's GLTFLoader and the meshopt decoder, as the libraries do. */
export function parseGlb(src) {
  const ab = src instanceof ArrayBuffer ? src : readGlbArrayBuffer(src);
  return new Promise((res, rej) => loader.parse(ab, '', res, rej));
}

/**
 * Load a GLB as the libraries do on a map (art/building-library.js / art/vehicle-library.js loadLod): on a snow map
 * (`snow`) master's primitives rebuilt first, then the gameplay record registered. @returns {Promise<{gltf, restored}>}
 */
export async function loadAsGame(src, { snow = false } = {}) {
  const gltf = await parseGlb(src);
  const restored = snow ? restoreSnowWinding(gltf) : 0;
  registerAuthoredWinding(gltf);
  return { gltf, restored };
}

const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const sha = (...parts) => { const h = createHash('sha1'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 16); };
const f = (v) => [v.x, v.y, v.z].map((x) => x.toPrecision(9)).join(',');

/** One mesh's print. */
export function meshPrint(o) {
  const g = o.geometry, parts = [o.name];
  if (g.index) parts.push(`i ${g.index.array.constructor.name} ${g.index.count} ${sha(bytes(g.index.array))}`);
  for (const name of Object.keys(g.attributes).sort()) {
    const A = g.attributes[name];
    if (A.isInterleavedBufferAttribute) parts.push(`${name} il ${A.data.stride} ${A.offset} ${A.itemSize} ${A.normalized} ${A.data.array.constructor.name} ${A.count} ${sha(bytes(A.data.array))}`);
    else parts.push(`${name} ${A.itemSize} ${A.normalized} ${A.array.constructor.name} ${A.count} ${sha(bytes(A.array))}`);
  }
  parts.push(g.boundingBox ? `box ${f(g.boundingBox.min)} ${f(g.boundingBox.max)}` : 'box -');
  parts.push(g.boundingSphere ? `sphere ${f(g.boundingSphere.center)} ${g.boundingSphere.radius.toPrecision(9)}` : 'sphere -');
  const game = gameplayGeometry(g);
  parts.push(game !== g && game.index ? `game ${game.index.array.constructor.name} ${sha(bytes(game.index.array))}` : 'game -');
  return parts.join(' | ');
}

/** Every mesh's print hash, in traversal order. */
export function scenePrint(scene) {
  const out = [];
  scene.traverse((o) => { if (o.isMesh) out.push(sha(meshPrint(o))); });
  return out;
}
