/**
 * Back-face / see-through detector core (tools/art/faces-core.mjs; GPU side tools/art/faces-page.mjs, CLI
 * tools/art/faces.mjs, synthetic negative control tests/faces-audit.test.mjs). The pure rules: decoding the orientation
 * pass, clustering, merging sightings across views, naming the source, the view grid covering a map.
 */
import { test, assert } from './lib.mjs';
import { FACE, idBytes, decodeFaces, clusters, unionRect, mergeDefects, groupDefects, sourceOf, viewGrid, overlap, patchFrag } from '../../tools/art/faces-core.mjs';

/** An RGBA8 read-back (bottom-up rows) from a top-down list of [class, id] per pixel. */
function readback(w, h, px) {
  const u8 = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [c, id] = px(x, y), s = ((h - 1 - y) * w + x) * 4, b = idBytes(id);
    u8[s] = c; u8[s + 1] = b[0]; u8[s + 2] = b[1]; u8[s + 3] = b[2];
  }
  return u8;
}

test('faces: decode the orientation pass (classes, 24-bit ids, rows flipped to top-down)', () => {
  const w = 4, h = 3;
  const u8 = readback(w, h, (x, y) => (y === 0 ? [FACE.FAULT, 70000 + x] : y === 1 ? [FACE.FRONT, 5] : [x < 2 ? FACE.DOUBLE : FACE.VOID, x < 2 ? 9 : 0]));
  const d = decodeFaces(u8, w, h);
  assert.equal(d.cls[0], FACE.FAULT);
  assert.equal(d.id[3], 70003);
  assert.equal(d.cls[w + 1], FACE.FRONT);
  assert.equal(d.id[2 * w], 9);
  assert.deepEqual(d.counts.slice(0, 5), [2, 4, 4, 2, 0]);
});

test('faces: clusters link speckles within 2·grow+1 px, split distant ones, drop small ones', () => {
  const w = 40, h = 20, m = new Uint8Array(w * h);
  const set = (x, y) => { m[y * w + x] = 1; };
  for (let x = 2; x < 8; x += 2) for (let y = 2; y < 6; y += 2) set(x, y); // a speckle (1 px gaps): one cluster of 6
  for (let x = 25; x < 30; x++) for (let y = 10; y < 12; y++) set(x, y); // a block of 10, far away
  set(38, 18); // a lone pixel
  const cs = clusters(m, w, h, { grow: 1, minPx: 4 });
  assert.equal(cs.length, 2);
  assert.equal(cs[0].n, 10);
  assert.equal(cs[1].n, 6);
  assert.deepEqual([cs[1].x0, cs[1].y0, cs[1].x1, cs[1].y1], [2, 2, 6, 4]);
  assert.equal(clusters(m, w, h, { grow: 0, minPx: 1 }).filter((c) => c.n === 1).length, 7); // no growth: speckle pixels stand alone
  assert.deepEqual(unionRect(cs, w, h, 4), [0, 0, 33, 15]);
  const mask = new Uint8Array(w * h);
  for (const i of cs[0].pixels.slice(0, 5)) mask[i] = 1;
  assert.equal(overlap(cs[0], mask), 0.5);
});

test('faces: sightings merge per draw item within 2 m; the best view prefers visible, large, default-pitch ones', () => {
  const info = { path: 'props/a', mesh: 'a', mat: 'kit:wood', source: { key: 'library:hut', kind: 'library', name: 'hut' } };
  const v = (pitch, yaw, zoom) => ({ pitch, yaw, zoom, target: [0, 0] });
  const list = [
    { key: 'id:1', id: 1, info, px: 40, visible: 0.1, point: [10, 1, 10], view: v(40, 15, 1), box: { size: 0.5 } },
    { key: 'id:1', id: 1, info, px: 90, visible: 0.8, point: [10.5, 1, 10.2], view: v(40, 60, 2), box: { size: 0.7 } },
    { key: 'id:1', id: 1, info, px: 100, visible: 0, point: [30, 1, 10], view: v(25, 15, 1) }, // another instance
    { key: 'id:2', id: 2, info: { ...info, mat: 'kit:snow' }, px: 12, visible: 1, point: [10, 1, 10], view: v(60, 15, 1) },
  ];
  const ds = mergeDefects(list, 2);
  assert.equal(ds.length, 3);
  const a = ds.find((d) => d.key === 'id:1' && d.point[0] < 20);
  assert.equal(a.views, 2);
  assert.equal(a.sumPx, 130);
  assert.equal(a.maxPx, 90);
  assert.equal(a.visibleViews, 1);
  assert.equal(a.best.yaw, 60);
  assert.equal(a.box.size, 0.7);
  assert.deepEqual(a.yaws, [15, 60]);
  assert.deepEqual(a.point, [10.25, 1, 10.1]);
  const gs = groupDefects(ds.map((d) => ({ ...d, kind: 'fault' })));
  assert.equal(gs.length, 2);
  assert.equal(gs[0].defects, 2);
  assert.equal(gs[0].visible, 1);
});

test('faces: source of a mesh from its path and tags', () => {
  assert.equal(sourceOf('props/prop:hut:sbox/fit/(-)/building:x/mesh_0_6', { libraryAsset: 'guard_hut_b_snow' }).key, 'library:guard_hut_b_snow');
  assert.equal(sourceOf('vehicle:truck/body/vehicle:opel_blitz_cargo/x', { library: 'opel_blitz_cargo' }).key, 'vehicle:opel_blitz_cargo');
  assert.equal(sourceOf('props/prop:wall:wall_s/dressing:wall:drystone_leanto/m').key, 'dressing:wall:drystone_leanto');
  assert.equal(sourceOf('props/prop:crates:moto/static-vehicle:r75_sidecar/vehicle:r75_sidecar/m').key, 'vehicle:r75_sidecar');
  assert.equal(sourceOf('terrain:ground/vegetationB/vegBark').key, 'terrain:vegetationB');
  assert.equal(sourceOf('furniture/furniture:wires').key, 'scene:furniture');
});

test('faces: the view grid covers every map point at every yaw / pitch / zoom', () => {
  for (const [W, D] of [[65, 171], [200, 160]]) {
    for (const yaw of [15, 60, 195, 330]) for (const pitch of [25, 40, 60]) for (const zoom of [0.5, 1, 2]) {
      const ppm = 40 * zoom, vpW = 1280, vpH = 800;
      const g = viewGrid({ W, D, vpW, vpH, ppm, yawDeg: yaw, pitchDeg: pitch, overlap: 0.08 });
      const a = (yaw * Math.PI) / 180, fw = vpW / ppm, fd = vpH / ppm / Math.sin((pitch * Math.PI) / 180);
      const r = [Math.cos(a), -Math.sin(a)], u = [-Math.sin(a), -Math.cos(a)];
      // (centres are rounded to 1 cm: the extreme corner sits on a footprint edge, hence 5 cm of slack)
      for (let x = 0; x <= W; x += W / 7) for (let z = 0; z <= D; z += D / 9) {
        const inside = g.some(([cx, cz]) => Math.abs((x - cx) * r[0] + (z - cz) * r[1]) <= fw / 2 + 0.05 && Math.abs((x - cx) * u[0] + (z - cz) * u[1]) <= fd / 2 + 0.05);
        assert.ok(inside, `${W}x${D} yaw ${yaw} pitch ${pitch} zoom ${zoom}: (${x}, ${z}) in no view`);
      }
    }
  }
});

test('faces: the fragment patch writes class + id at the end of main (gl_FragColor or the declared output)', () => {
  const a = patchFrag('uniform float k;\nvoid main() {\n\tgl_FragColor = vec4(k);\n}\n', '1.0');
  assert.match(a, /uniform vec4 facesId;\nvoid main/);
  assert.match(a, /gl_FragColor = vec4\(\(1\.0\) \/ 255\.0, facesId\.yzw\);\n}\n$/);
  const b = patchFrag('precision highp float;\nout vec4 fragColor;\nvoid main() { if (x) { fragColor = vec4(1); } }', '(gl_FrontFacing ? 1.0 : 3.0)');
  assert.match(b, /fragColor = vec4\(\(\(gl_FrontFacing \? 1\.0 : 3\.0\)\) \/ 255\.0, facesId\.yzw\);\n}$/);
  assert.ok(b.indexOf('uniform vec4 facesId') > b.indexOf('precision highp float'));
  assert.equal(patchFrag('no main here', '1.0'), null);
});
