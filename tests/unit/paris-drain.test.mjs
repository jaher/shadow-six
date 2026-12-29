import { readFileSync } from 'node:fs';
import { Line3, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { applyParisCoplanarPlan, parisGLBGeometry } from '../../src/art/m15-paris.js';
import { fitParisBalustrades } from '../../src/art/paris-balustrade.js';
import { fitParisCurbs } from '../../src/art/paris-curb.js';
import { fitParisDrains } from '../../src/art/paris-drain.js';
import { buildPavement } from '../../src/art/pavement/index.js';
import { normalizeRoadNetwork } from '../../src/world/roads.js';
import mission from '../../src/missions/m15_paris_burning.js';

const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
const down = new Vector3(0, -1, 0);
function at(mesh, offset) {
  const g = mesh.geometry;
  return new Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(offset)).applyMatrix4(mesh.matrixWorld);
}

// Match against actual fascia edges, including the short diagonal.
function faces(curb, segments) {
  for (let i = 0; i < curb.geometry.index.count; i += 3) {
    const v = [0, 1, 2].map(k => at(curb, i + k));
    const top = v.filter(p => p.y > .18);
    if (top.length !== 2) continue;
    const a = top[0], b = top[1];
    if (Math.min(...v.map(p => p.y)) < 0 && a.y < .20) segments.push({ y: a.y, line: new Line3(a.setY(0), b.setY(0)) });
  }
}

// The original iron boxes had no inlets. Cast through every slot, the
// central tie and three ribs, and check the cut-out in the stone below.
function covers(iron, gutter, count) {
  const g = iron.geometry, p = g.attributes.position;
  const rim = [];
  for (let i = 0; i < gutter.geometry.index.count; i++) {
    const v = at(gutter, i);
    if (v.y > .03 && v.y < .08) rim.push(v);
  }
  const ray = new Raycaster(), { start, count: length } = g.drawRange;
  const n = 42 * 3, first = g.index.count - n * count;
  for (let i = first; i < g.index.count; i += n) {
    g.setDrawRange(i, n);
    const [a, b, c, d] = [0, 1, 13, 25].map(j => at(iron, i + j));
    const u = b.clone().sub(a).normalize(), w = c.clone().sub(b).setY(0).normalize();
    near(a.distanceTo(b), .696, .00005);
    near(c.distanceTo(d), .696, .00005);
    for (const v of [a, b, c, d]) assert.ok(rim.some(p => p.distanceToSquared(v) < .00004 ** 2), 'flush seat in gutter');
    const center = a.clone().lerp(c, .5);
    const rise = center.x >= 292 && center.x <= 318 && center.z >= 141 && center.z <= 159 ? .039 : 0;
    near(center.y, .037 + rise, .00005);
    const hit = (s, t) => {
      ray.set(center.clone().addScaledVector(u, s).addScaledVector(w, t).setY(.32), down);
      return ray.intersectObject(iron, false)[0]?.point.y;
    };
    for (const x of [-.13, .13]) {
      for (const d of [-.085, -.028, .028, .085]) near(hit(x, d), .023 + rise, .00005, 'sump through opening');
      for (const d of [-.055, 0, .055]) near(hit(x, d), .042 + rise, .00005, 'crown');
    }
    const tie = at(iron, i + n - 18).lerp(at(iron, i + n - 16), .5);
    near(hit(tie.sub(center).dot(u), .026), .038 + rise, .00005, 'transverse brace');
    for (let j = i; j < i + n; j++) {
      const pt = new Vector3().fromBufferAttribute(p, g.index.getX(j));
      assert.ok(g.boundingBox.containsPoint(pt) && g.boundingSphere.containsPoint(pt));
    }
  }
  g.setDrawRange(start, length);
}

function joints(segments) {
  const net = normalizeRoadNetwork(mission);
  const roads = net.roads.filter(r => ['rue_rivoli','ave_friedland'].includes(r.id));
  const paving = buildPavement({ ...net, roads, areas: [] });
  const stone = paving.group.children.filter(m => m.material.name === 'paris:stone_curb');
  assert.equal(stone.length, 2);
  const v = new Vector3(), sites = [[137, 22], [190, 28], [282, 69], [366, 90]];
  const hits = [0, 0, 0, 0], level = [0, 0, 0, 0];
  for (const m of stone) {
    assert.equal(m.material.polygonOffset, false);
    // Cancel internal pairs. Every free edge on the newly cut surface
    // has to lie against stone. This catches T-junctions under the lip.
    const open = new Map(), g = m.geometry;
    for (let i = 0; i < g.index.count; i += 3) {
      const p = [0, 1, 2].map(k => at(m, i + k));
      for (let j = 0; j < 3; j++) {
        const a = p[j], b = p[(j + 1) % 3], A = a.toArray().join(), B = b.toArray().join();
        if (!open.delete(B + '/' + A)) open.set(A + '/' + B, [a, b]);
      }
    }
    for (const [a, b] of open.values()) {
      if (Math.max(a.y, b.y) < .01) continue;
      const k = sites.findIndex(([x, z]) => Math.hypot(a.x - x, a.z - z) < 6);
      if (k < 0) continue;
      const nearFace = (p, s) => s.closestPointToPoint(p, true, v).distanceTo(p) < .00004;
      const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
      a.y = b.y = 0;
      const face = segments.find(({ line }) => nearFace(a, line) && nearFace(b, line));
      assert.ok(face, 'unseated kerb end');
      assert.ok(hi <= face.y + .00004, 'lip above the stone');
      // The four shallow approaches ran a second bevel along the cap.
      // The perpendicular returns keep their full chamfer.
      const { start, end } = face.line;
      if (lo > .18 && Math.abs(start.x - end.x) > face.line.distance() * .9) {
        near(lo, face.y, .001, 'level shoulder');
        level[k]++;
      }
      hits[k]++;
    }
  }
  assert.ok(hits.every(n => n >= 8), 'both sides of each corner');
  assert.ok(level.every(n => n >= 2), 'each shallow approach');
  paving.dispose();
}

test('Paris streets seat 700 open grilles and terminate the two curved road kerbs against four real corners', async () => {
  const loader = new GLTFLoader(), segments = [];
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  for (const [zone, n] of [['west', 208], ['central', 244], ['east', 248]]) {
    const file = 'paris_ilots_' + zone + '.glb';
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(new URL(file, base)), '');
    const get = name => scene.children.find(m => m.material?.name === name);
    const iron = get('iron_wrought'), gutter = get('stone_dark'), curb = get('stone_curb');
    scene.traverse(m => { if (m.isMesh) parisGLBGeometry(m, file, m.material.name); });
    const measured = iron.geometry, bed = gutter.geometry, material = iron.material;
    const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
    await applyParisCoplanarPlan(scene, file, plan);
    await fitParisCurbs(scene, file);
    await fitParisBalustrades(scene, file);
    const original = iron.geometry.index, size = scene.children.length;
    const p = iron.geometry.attributes.position, before = p.array.slice();
    await fitParisDrains(scene, 'paris_ilots_apron_e.glb');
    assert.equal(iron.geometry.index, original);
    await fitParisDrains(scene, file);
    const draw = iron.geometry.index;
    assert.equal(iron.material, material);
    assert.equal(scene.children.length, size);
    assert.equal(gameplayGeometry(iron.geometry), measured);
    assert.equal(gameplayGeometry(gutter.geometry), bed);
    assert.equal(draw.count, original.count + n * 18 * 3);
    const M = iron.matrixWorld.elements;
    for (let j = 0; j < p.count; j++) {
      if (before[3 * j + 1] * M[5] + M[13] < .18) continue;
      for (let c = 0; c < 3; c++) assert.equal(before[3 * j + c], p.array[3 * j + c]);
    }
    faces(curb, segments);
    covers(iron, gutter, n);
    await fitParisDrains(scene, file);
    assert.equal(iron.geometry.index, draw);
  }
  joints(segments);
});
