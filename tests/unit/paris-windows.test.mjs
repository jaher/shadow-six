import { readFileSync } from 'node:fs';
import { Texture, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { parisGLBGeometry, applyParisCoplanarPlan } from '../../src/art/m15-paris.js';
import { fitParisWindows } from '../../src/art/paris-windows.js';

const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
const loader = new GLTFLoader();
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));

async function block(file) {
  const { scene } = await new Promise((ok, fail) => loader.parse(readGlbArrayBuffer(new URL(file, base)), '', ok, fail));
  scene.traverse(m => {
    if (!m.isMesh) return;
    const key = m.material.name;
    parisGLBGeometry(m, file, key);
    m.material.name = 'paris:' + key;
    if (!key.startsWith('glass_')) return;
    const t = m.material.map = new Texture();
    t.flipY = false;
  });
  const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
  await applyParisCoplanarPlan(scene, file, plan);
  return scene;
}

// Counts from the fascia above each display and the solid window surrounds.
// Café, butcher, baker, bookseller, chemist, hotel. The apron has no signs.
const samples = [
  ['west', 8224, [55, 49, 29, 29, 12, 20]],
  ['central', 8246, [25, 34, 28, 29, 27, 28]],
  ['east', 8152, [36, 30, 39, 23, 25, 11]],
  ['apron_e', 9390, 243],
  ['haussmann_corner_cafe', 144],
  ['haussmann_kommandantur', 206],
];

test('Paris windows keep the right shop behind each fascia and a single upright room in each sash', async () => {
  for (const [zone, rooms, signs] of samples) {
    const file = (zone.startsWith('haussmann_') ? zone : 'paris_ilots_' + zone) + '.glb';
    const scene = await block(file);
    const before = new Map();
    scene.traverse(m => {
      if (!m.isMesh || !m.material.name.startsWith('paris:glass_')) return;
      const g = m.geometry;
      before.set(m, { g, pos: g.attributes.position.array.slice(), uv: g.attributes.uv.array.slice() });
    });
    await fitParisWindows(scene, file);
    const counts = [0, 0, 0, 0, 0, 0];
    let fitted = 0, doors = 0, lamps = 0;
    for (const [m, old] of before) {
      const { index, attributes: { position: p, uv } } = m.geometry;
      assert.equal(m.geometry, old.g);
      assert.deepEqual(p.array, old.pos);
      const shop = m.material.name.endsWith('_shop');
      const a = new Vector3(), b = new Vector3(), c = new Vector3();
      for (let i = 0; i < (index?.count ?? p.count); i += 6) {
        const vertex = k => index ? index.getX(i + k) : i + k;
        const bl = vertex(shop ? 0 : 5), br = vertex(shop ? 1 : 0), tr = vertex(shop ? 2 : 1);
        a.fromBufferAttribute(p, bl).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(p, br).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(p, tr).applyMatrix4(m.matrixWorld);
        const width = a.distanceTo(b), height = c.y - b.y;
        const opening = shop || (height > .45 && height < 2.7 && width > .3 && width < 1.8);
        if (!opening) {
          if (uv.getX(bl) === -3) {
            assert.ok(height > .425 && height < .45 && width < .225);
            assert.equal(uv.getX(br), -2);
            assert.equal(uv.getY(br), 1);
            assert.equal(uv.getY(tr), 0);
            lamps++;
          } else {
            assert.equal(uv.getX(bl), -1);
            assert.equal(uv.getY(bl), -1);
          }
          continue;
        }
        const door = uv.getX(bl) > 1;
        const cols = shop || door ? 3 : 2, rows = 2;
        const ru = m.material.map.repeat.x * cols, rv = m.material.map.repeat.y * rows;
        const offset = door ? 1 : 0;
        const left = (uv.getX(bl) - offset) * ru, right = (uv.getX(br) - offset) * ru;
        const low = uv.getY(bl) * rv, high = uv.getY(tr) * rv;
        const u = Math.floor(left), v = Math.floor(low);
        assert.ok(left < right && low > high);
        assert.ok(u >= 0 && u < cols && v >= 0 && v < rows);
        for (let j = 0; j < 6; j++) {
          const k = vertex(j), x = (uv.getX(k) - offset) * ru - u, y = uv.getY(k) * rv - v;
          assert.ok(x > .034 && x < .966 && y > .034 && y < .966);
        }
        if (door) {
          assert.ok(height > .83 && height < .92 && a.y > .92 && a.y < 1);
          near((right - left) / (low - high), width / height, .001);
          doors++;
        }
        if (!shop) { fitted++; continue; }
        near((right - left) / (low - high), width / height, .001);
        const trade = v * cols + u;
        counts[trade]++;
        if (zone === 'west') {
          if (i === 1062 || i === 1056) assert.equal(trade, 3); // both sides of the bookseller's corner
          if (i === 732) assert.equal(trade, 5);
          if (i === 402) assert.equal(trade, 1);
          if (i === 270) { // two adjacent bays in a single café
            assert.equal(trade, 0);
            near(uv.getX(271), uv.getX(264));
            near(uv.getY(271), uv.getY(264));
          }
        }
        if (zone === 'east' && i === 300) assert.equal(trade, 1); // Marais 3D vitrine
      }
    }
    const street = { west: [147, 606], central: [152, 702], east: [147, 672] };
    assert.deepEqual([doors, lamps], street[zone] ?? [0, 0]);
    assert.equal(fitted, rooms);
    if (typeof signs === 'number') {
      assert.equal(counts.reduce((a, b) => a + b), signs);
      assert.ok(counts.every(n => n > 0));
    } else assert.deepEqual(counts, signs ?? [0, 0, 0, 0, 0, 0]);
  }
});
