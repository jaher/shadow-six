import { Box3, InstancedMesh, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { MISSIONS } from '../../src/missions/index.js';
import { buildSandbags } from '../../src/art/dressing.js';
import { cutCanvas, edgeTargets } from '../../src/art/sandbag-cut.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { test, assert, near } from './lib.mjs';

const make = p => buildSandbags(p).children.find(c => c.isInstancedMesh);

test('earthworks: matching end stations, shared bearing and original gameplay shape throughout the campaign', () => {
  const lengths = [],
    widths = [[], []],
    twists = new Set();
  let rings = 0,
    walls = 0;
  for (const m of MISSIONS)
    for (const p of m.structures ?? []) {
      if (p.type !== 'sandbags') continue;
      if (p.ring) rings++;
      else walls++;
      const mesh = make(p),
        g = mesh.geometry;
      const { bed, press, form, twist } = g.attributes;
      const courses = Math.max(2, Math.round((p.h ?? 1) / 0.15));
      const radius = p.ring?.r;
      const run = radius ? (radius * (p.ring.arc ?? 270) * Math.PI) / 180 : p.w;
      const n = Math.max(2, Math.round(run / 0.56));
      assert.equal(mesh.count, n * courses);
      const game = gameplayGeometry(g);
      assert.notEqual(game, g);
      assert.equal(game.attributes.position.count, 13 * 9);
      assert.equal(game.index.count, 168 * 3);
      const control = new InstancedMesh(game, mesh.material, mesh.count);
      control.instanceMatrix.copy(mesh.instanceMatrix);
      assert.deepEqual(new Box3().setFromObject(mesh), new Box3().setFromObject(control));
      for (let i = 0; i < mesh.count; i++) {
        const row = Math.floor(i / n);
        const pitch = (run / n) * (radius ? 1 - (row * 0.0175) / radius : 1);
        near(press.getX(i), row / courses);
        near(press.getY(i), (row + 1) / courses);
        near(mesh.instanceMatrix.array[i * 16 + 13], 0.075 + row * 0.145);
        if (row) near(form.getZ(i) - form.getZ(i - n), 1.91, 1e-5);
        // Both sacks meet at the same seam with a 5 mm return on each side.
        if (i % n) near(bed.getY(i - 1) - bed.getX(i), pitch + 0.01);
        lengths.push(bed.getY(i) - bed.getX(i));
        if (!row || row === courses - 1) widths[row ? 1 : 0].push(Math.abs(press.getZ(i)));
        twists.add(Math.round(1e4 * twist.getX(i)));
      }
    }
  assert.deepEqual([rings, walls, lengths.length], [24, 46, 4483]);
  assert.ok(twists.size > 1000);
  assert.ok(Math.min(...lengths) < 0.4 && Math.max(...lengths) > 0.85);
  assert.ok(lengths.every(l => l > 0.23 && l < 1.08));
  const average = v => v.reduce((a, b) => a + b) / v.length;
  assert.ok(average(widths[0]) > 1.15 * average(widths[1]));
});

test('earthworks: every cut has nonzero cloth area, valid UVs and outward normals', () => {
  const g = cutCanvas(),
    a = g.index.array;
  const { position: p, normal: n, uv } = g.attributes;
  const u = v => new Vector3().fromBufferAttribute(p, v);
  const v = j => new Vector3().fromBufferAttribute(n, j);
  for (let i = 0; i < a.length; i += 3) {
    const j = a[i],
      k = a[i + 1],
      l = a[i + 2];
    const area =
      (uv.getX(k) - uv.getX(j)) * (uv.getY(l) - uv.getY(j)) - (uv.getY(k) - uv.getY(j)) * (uv.getX(l) - uv.getX(j));
    assert.ok(Math.abs(area) > 1e-9);
    const cross = u(k)
      .sub(u(j))
      .cross(u(l).sub(u(j)));
    assert.ok(cross.dot(v(j).add(v(k)).add(v(l))) > 0);
  }
});

test('earthworks: folding every edge leaves exactly the triangles drawn in the next band', () => {
  const g = cutCanvas(),
    { bands } = g.userData;
  const { anchors, tailor } = g.attributes;
  const { data: table } = edgeTargets().image;
  const triangles = (i, fold) => {
    const { start, count } = bands[i],
      seen = [];
    for (let t = start; t < start + count; t += 3) {
      const a = g.index.array.slice(t, t + 3);
      // The tie and loose twine shrink to a single point before the swap.
      if (tailor.getW(a[0])) continue;
      if (fold)
        for (let k = 0; k < 3; k++) {
          const j = i ? anchors.getY(a[k]) : anchors.getX(a[k]);
          if (j < 0) continue;
          assert.equal(table[j * 12], g.attributes.position.getX(j));
          assert.equal(table[j * 12 + 3], g.attributes.uv.getX(j));
          a[k] = j;
        }
      if (new Set(a).size === 3) seen.push(a.join('/'));
    }
    return seen.sort();
  };
  for (const i of [0, 1]) assert.deepEqual(triangles(i, true), triangles(i + 1, false));
});

test('earthworks: hysteresis on approach and withdrawal, independent draw ranges and shared fabric', () => {
  const a = make({ w: 3 }),
    b = make({ ring: { r: 2 } });
  assert.equal(a.geometry.attributes.position, b.geometry.attributes.position);
  assert.equal(a.material, b.material);
  assert.equal(a.customDepthMaterial, b.customDepthMaterial);
  assert.ok(a.customDepthMaterial.isMeshDepthMaterial);
  assert.ok(a.userData.aoMaterial.isMeshNormalMaterial);
  assert.equal(a.userData.aoMaterial, b.userData.aoMaterial);
  assert.notEqual(a.geometry.attributes.bed, b.geometry.attributes.bed);
  const camera = new OrthographicCamera();
  const at = scale => {
    camera.projectionMatrix.elements[5] = scale;
    a.onBeforeRender(null, null, camera);
    return a.userData.cut;
  };
  for (const [lo, hover, hi, base] of [
    [0.16, 0.19, 0.25, 2],
    [0.6, 0.74, 0.87, 1],
  ]) {
    assert.equal(at(lo), base);
    assert.equal(at(hover), base);
    assert.equal(at(hi), base - 1);
    assert.equal(at(hover), base - 1);
  }
  assert.ok(b.geometry.drawRange.count < a.geometry.drawRange.count);
  const lens = new PerspectiveCamera(42);
  lens.position.z = 36;
  lens.updateMatrixWorld();
  a.onBeforeRender(null, null, lens);
  assert.equal(a.userData.cut, 2);
});
