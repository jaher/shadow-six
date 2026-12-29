import { readFileSync } from 'node:fs';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { parisGLBGeometry, applyParisCoplanarPlan } from '../../src/art/m15-paris.js';
import { paintShutter, fitParisShutters } from '../../src/art/paris-shutters.js';

test('Paris shutters use sRGB paint and directional relief for each slat, bevel and hinge', () => {
  const colour = new Uint8ClampedArray(256 * 512 * 4), normal = colour.slice();
  const at = (x, y) => (y * 256 + x) * 4;
  for (const [hex, seed] of [[0x526b56, 194414], [0x46505a, 194413], [0xc4b8a0, 194412], [0x648298, 194411]]) {
    paintShutter(hex, seed, colour, normal);
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let x = 8; x < 29; x++) sum += colour[at(x, 300) + c];
      near(sum / 21, (hex >>> (16 - c * 8)) & 255, 5);
    }
    for (let i = 0; i < 9; i++) {
      const y = 36 + i * 22;
      assert.ok(colour[at(114, y)] < colour[at(114, y + 17)]);
      assert.ok(normal[at(114, y + 16) + 1] > 128);
      if (i > 0) assert.ok(normal[at(114, y) + 1] < 92);
    }
    assert.ok(normal[at(33, 310)] > 140 && normal[at(222, 310)] < 116);
    assert.ok(colour[at(16, 68)] > colour[at(23, 68)]);
    assert.ok(normal[at(16, 66) + 1] > 140);
  }
});

test('Paris shutters keep all panels upright and adjacent hinges on their jambs after the coplanar plan', async () => {
  const loader = new GLTFLoader(), base = new URL('../../assets/models/buildings/paris/', import.meta.url);
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  // West includes shutters touching at welded corners. The smaller building
  // has taller leaves and a different GLB scale.
  for (const [file, pairs] of [['paris_ilots_west.glb', 1671], ['haussmann_kommandantur.glb', 48]]) {
    const { scene } = await new Promise((ok, fail) => loader.parse(readGlbArrayBuffer(new URL(file, base)), '', ok, fail));
    scene.traverse(m => {
      if (!m.isMesh) return;
      parisGLBGeometry(m, file, m.material.name);
      m.material.name = 'paris:' + m.material.name;
    });
    const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
    await applyParisCoplanarPlan(scene, file, plan);
    const before = new Map();
    scene.traverse(m => { if (m.isMesh) before.set(m, [m.geometry, m.geometry.attributes.uv?.version]); });
    await fitParisShutters(scene, file);
    let leaves = 0;
    for (const [m, [g, version]] of before) {
      assert.equal(m.geometry, g);
      const { position: p, uv } = g.attributes;
      if (!m.material.name.includes('shutter')) { assert.equal(uv?.version, version); continue; }
      const i = g.index.array;
      const u = k => uv.getX(i[k]), v = k => uv.getY(i[k]);
      for (let k = 0; k < i.length; k += 6) {
        const width = Math.hypot(p.getX(i[k]) - p.getX(i[k + 2]), p.getZ(i[k]) - p.getZ(i[k + 2])) * m.scale.x;
        const height = (p.getY(i[k + 2]) - p.getY(i[k])) * m.scale.y;
        if (width < .18 || height < .45) {
          for (let j = 0; j < 6; j++) assert.ok(u(k + j) >= .899 && u(k + j) <= .961);
          continue;
        }
        leaves++;
        near(Math.abs(u(k + 2) - u(k)), .98);
        near(v(k + 1) - v(k), .98);
        near(u(k), u(k + 1));
        near(u(k + 2), u(k + 5));
        const mate = k % 72 < 36 ? k + 36 : k - 36;
        const hinge = i[u(k) < .5 ? k : k + 5], free = i[u(k) < .5 ? k + 5 : k];
        const distance = id => Math.hypot(p.getX(id) - p.getX(i[mate]), p.getZ(id) - p.getZ(i[mate]));
        assert.ok(distance(hinge) < distance(free));
      }
    }
    assert.equal(leaves, pairs * 4); // two leaves, front and back
  }
});
