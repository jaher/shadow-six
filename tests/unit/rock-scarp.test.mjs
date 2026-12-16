/** Cliffs lane r1 (art/rock-scarp.js): natural rock faces leave gameplay and the snow maps exactly as they were. */
import { test, assert } from './lib.mjs';
import { buildCliff } from '../../src/art/dressing.js';
import { terrainScarp, rockRelief, stationsOf, ccw, rampGuards, scarpRampEmbankment } from '../../src/art/rock-scarp.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { getMission } from '../../src/missions/index.js';

const hashPos = (g) => {
  const a = g.attributes.position.array;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < a.length; i++) { h ^= Math.round(a[i] * 1e4) | 0; h = Math.imul(h, 16777619) >>> 0; }
  return `${a.length}:${g.index ? g.index.count : 0}:${h.toString(16)}`;
};
const cliffOf = (mid, id) => {
  const m = getMission(mid), s = m.structures.find((q) => q.id === id);
  return { m, p: { ...s, x: 0, z: 0, rot: 0, edge: { W: m.size[0], D: m.size[1], out: 102 } } };
};

test('rock-scarp: a natural massif registers the legacy massif, vertex for vertex, as what gameplay measures', () => {
  for (const [mid, id] of [['m03', 'rim_s'], ['m04', 'cliff_hq'], ['m04', 'cliff_ne_e'], ['m07', 'ridge_n'], ['e07', 'spur_w'], ['m13', 'rocks_se'], ['m14', 'ridge'], ['m20', 'cliff_w'], ['e05', 'cliff_nw'], ['e08', 'bluff'], ['m08', 'drop_s']]) {
    const { m, p } = cliffOf(mid, id);
    const legacy = buildCliff(p).children[0].geometry;
    const nat = buildCliff({ ...p, theater: m.theater });
    const mesh = nat.children[0];
    assert.notEqual(mesh.geometry, legacy, `${mid} ${id}: drawn natural`);
    assert.equal(hashPos(gameplayGeometry(mesh.geometry)), hashPos(legacy), `${mid} ${id}: gameplay = legacy`);
    assert.equal(nat.children.length, 2, `${mid} ${id}: two draws (the face with its fallen stone, the top)`);
    assert.equal(gameplayGeometry(nat.children[1].geometry).attributes.position.count, 0, `${mid} ${id}: the top measured by nobody`);
    assert.ok(nat.children[1].geometry.attributes.color?.count === nat.children[1].geometry.attributes.position.count, `${mid} ${id}: cap carries blended rim vertex colours`);
  }
});

test('rock-scarp: unthemed massifs and natural:false keep the legacy mesh untouched', () => {
  const { p } = cliffOf('m04', 'cliff_ne_e');
  const a = buildCliff(p).children[0].geometry, b = buildCliff({ ...p, theater: 'snow', natural: false });
  assert.equal(b.children.length, 1);
  assert.equal(hashPos(b.children[0].geometry), hashPos(a));
  assert.equal(gameplayGeometry(b.children[0].geometry), b.children[0].geometry, 'no stand-in on the legacy path');
  const { p: q } = cliffOf('m13', 'rocks_se');
  const c = buildCliff({ ...q, theater: 'coast', natural: false });
  assert.equal(hashPos(c.children[0].geometry), hashPos(buildCliff(q).children[0].geometry));
});

test('rock-scarp: a scarp keeps its walkable top at h on the outline, its face never forward of it near the foot', () => {
  const poly = [[0, 0], [79, 0], [76, 6], [70, 13], [66, 20], [60, 22], [42, 23], [38, 27], [20, 27], [18, 29], [11, 33], [6, 38], [0, 43]];
  const H = 3.98, g = terrainScarp(poly, H, { id: 't', theater: 'desert', keepParts: true });
  assert.deepEqual(g.children.map((m) => m.name), ['kit:scarp_rock', 'kit:scarp_top', 'kit:scarp_drift'], 'three draws: rock, the top\'s ground, the sand banked at the foot (in the ground\'s tone)');
  for (const m of g.children) assert.equal(gameplayGeometry(m.geometry).attributes.position.count, 0, `${m.name}: measured by nobody`);
  const top = g.userData.parts.top.attributes.position;
  for (let i = 0; i < top.count; i++) assert.ok(Math.abs(top.getY(i) - H) < 1e-5);
  // signed distance to the outline (> 0 outside)
  const P = ccw(poly);
  const inside = (x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  const dist = (x, z) => { let d = Infinity; for (let i = 0; i < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return inside(x, z) ? -d : d; };
  const face = g.userData.parts.face.attributes.position;
  let worst = -Infinity, rimMin = Infinity;
  for (let i = 0; i < face.count; i++) {
    const y = face.getY(i), d = dist(face.getX(i), face.getZ(i));
    if (y < 2.0) worst = Math.max(worst, d);
    if (y > H - 0.2) rimMin = Math.min(rimMin, d);
  }
  assert.ok(worst <= 0.06, `face forward of the outline near the foot: ${worst.toFixed(3)} m`);
  assert.ok(rimMin >= -0.27, `the rim behind a walkable edge: ${rimMin.toFixed(3)} m (convex corners rounded ≤ 0.25 m in)`);
});

test('rock-scarp: relief is deterministic, irregular, and a ramp head keeps the face plumb', () => {
  const a = rockRelief(42, 100, 4), b = rockRelief(42, 100, 4);
  assert.deepEqual(a.blocks, b.blocks);
  const ws = a.blocks.slice(1).map((s, i) => s - a.blocks[i]);
  assert.ok(Math.max(...ws) - Math.min(...ws) > 0.8, 'joint blocks of varied widths');
  assert.ok(a.gullies.length >= 3, 'gullies along a 100 m face');
  const st = stationsOf(ccw([[0, 0], [10, 0], [10, 10], [0, 10]]), 0.5, 0.9);
  assert.ok(Math.abs(st.L - 40) < 1.6, `rounded square perimeter ${st.L}`);
  const { plumb, keepOff } = rampGuards([{ a: [5, 10, 4], b: [5, 20, 0], width: 4 }]);
  assert.ok(plumb.some((q) => q[0] === 5 && q[1] === 10));
  assert.ok(keepOff(5, 15) && !keepOff(12, 15));
});

test('rock-scarp: a scarp face\'s rows climb in order (no inverted quad under the rim) for any height', () => {
  for (const H of [3.98, 4, 5, 5.98, 6, 7.3, 12, 13.2]) {
    const g = terrainScarp([[0, 0], [12, 0], [12, 9], [0, 9]], H, { id: `rows${H}`, theater: 'desert', walkable: H < 6, keepParts: true });
    const F = g.userData.parts.face.attributes.position, I = g.userData.parts.face.index.array;
    for (let t = 0; t < I.length; t += 6) {   // quads (a, b, d2, a, d2, c): c is a's upper neighbour
      const a = I[t], c = Math.min(I[t + 4], I[t + 5]);   // (a + W: the same column one row up, whichever way the quad is wound)
      assert.ok(F.getY(c) > F.getY(a) - 1e-6, `H ${H}: row above lower than row below at quad ${t / 6}`);
    }
  }
});

test('rock-scarp: a massif\'s top is one sheet over its rim — no slivers, no overlap, every triangle up (cliffs r2)', () => {
  // (r1's tops: earcut over the rim with interior points as holes laid long thin fans across a ridge — the rolling height
  // on them drew ruled grooves and terraces, and two of them overlapped on M14's spit: a flicker. verify of art/cliffs-r1)
  for (const [mid, id] of [['m04', 'cliff_hq'], ['m04', 'cliff_ne_w'], ['m07', 'ridge_n'], ['e07', 'spur_w'], ['m14', 'rk_spit_ene'], ['m14', 'rk_ridge_ns'], ['m13', 'rocks_se'], ['m20', 'cliff_w'], ['e05', 'cliff_w1']]) {
    const { m, p } = cliffOf(mid, id);
    const G = buildCliff({ ...p, theater: m.theater }).children[1].geometry, P = G.attributes.position, I = G.index.array;
    const T = [];
    let thin = 0, area = 0;
    for (let t = 0; t < I.length; t += 3) {
      const q = [0, 1, 2].map((k) => [P.getX(I[t + k]), P.getZ(I[t + k])]);
      const cr = (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]);   // y of the normal (×2)
      assert.ok(cr > -1e-9, `${mid} ${id}: triangle ${t / 3} faces down`);
      area += Math.abs(cr) / 2;
      const ang = [0, 1, 2].map((k) => { const a = q[k], b = q[(k + 1) % 3], c = q[(k + 2) % 3], ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - a[0], vz = c[1] - a[1]; return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1)))); });
      if (Math.min(...ang) < Math.PI / 18) thin++;
      T.push(q);
    }
    assert.ok(thin / T.length < 0.05, `${mid} ${id}: ${thin} of ${T.length} triangles under 10° (slivers)`);
    // no triangle's centre inside another one (two triangles over one spot: a z-fight inside the top)
    const inT = (x, z, [a, b, c]) => { const s1 = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]), s2 = (c[0] - b[0]) * (z - b[1]) - (c[1] - b[1]) * (x - b[0]), s3 = (a[0] - c[0]) * (z - c[1]) - (a[1] - c[1]) * (x - c[0]); return (s1 > 1e-7 && s2 > 1e-7 && s3 > 1e-7) || (s1 < -1e-7 && s2 < -1e-7 && s3 < -1e-7); };
    T.forEach((q, i) => {
      const cx = (q[0][0] + q[1][0] + q[2][0]) / 3, cz = (q[0][1] + q[1][1] + q[2][1]) / 3;
      for (let j = 0; j < T.length; j++) if (j !== i) assert.ok(!inT(cx, cz, T[j]), `${mid} ${id}: triangles ${i} and ${j} overlap`);
    });
    assert.ok(area > 1, `${mid} ${id}: a top`);
  }
});

test('rock-scarp: a massif built ahead as a sliced job is the very one the prop build hands out', async () => {
  const { runSync } = await import('../../src/engine/slice.js');
  const { buildProp, prepareProp } = await import('../../src/art/props.js');
  const m = getMission('m14'), s = m.structures.find((q) => q.id === 'rk_spit_s');
  const { type, ...params } = s;
  const p2 = params.points.map((q) => (Array.isArray(q) ? q : [q.x, q.z]));
  if (params.x == null) { params.x = p2.reduce((a, q) => a + q[0], 0) / p2.length; params.z = p2.reduce((a, q) => a + q[1], 0) / p2.length; }
  const ctx = { theater: m.theater, world: { width: m.size[0], depth: m.size[1] }, hidden: new Set() };
  const fresh = buildProp('cliff', params, ctx).object3d;
  runSync(prepareProp('cliff', params, ctx));
  const a = buildProp('cliff', params, ctx).object3d, b = buildProp('cliff', params, ctx).object3d;
  const meshes = (o) => { const l = []; o.traverse((x) => { if (x.isMesh) l.push(x); }); return l; };
  assert.equal(meshes(a).length, 2, 'face + top');
  assert.ok(meshes(a)[0] !== meshes(b)[0], 'taken once: the next build builds its own');
  assert.equal(hashPos(meshes(a)[0].geometry), hashPos(meshes(fresh)[0].geometry), 'the same face as built at once');
  assert.equal(hashPos(meshes(a)[1].geometry), hashPos(meshes(fresh)[1].geometry), 'the same top as built at once');
});

test('rock-scarp: nothing of the new rock lies along or slants through the ground — it meets it plumb', () => {
  // (user 2026-12-05: "No two coplanar surfaces with different texture" — a stone's flat foot, a drift's thin skin or a
  // face's foot slanting through the ground at 30–60° made bands of contact with the terrain: zfight.mjs kind c, which
  // samples every face steeper than 0.25 in its normal's y within reach of the terrain)
  const crossing = (G, y0) => {
    const P = G.attributes.position, I = G.index ? G.index.array : null, n = I ? I.length : P.count;
    let bad = 0;
    for (let t = 0; t < n; t += 3) {
      const q = [0, 1, 2].map((k) => { const i = I ? I[t + k] : t + k; return [P.getX(i), P.getY(i) - y0, P.getZ(i)]; });
      const ys = q.map((v) => v[1]);
      if (Math.min(...ys) > 0.065 || Math.max(...ys) < -0.35) continue;   // (clear of the ground, or deep under it)
      const ux = q[1][0] - q[0][0], uy = q[1][1] - q[0][1], uz = q[1][2] - q[0][2], vx = q[2][0] - q[0][0], vy = q[2][1] - q[0][1], vz = q[2][2] - q[0][2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
      if (L > 1e-9 && Math.abs(ny / L) >= 0.25) bad++;
    }
    return bad;
  };
  const g = terrainScarp([[0, 0], [60, 0], [60, 30], [0, 30]], 4, { id: 'clear', theater: 'desert' });
  for (const m of g.children) if (m.name !== 'kit:scarp_top') assert.equal(crossing(m.geometry, 0), 0, `${m.name}: triangles slanting through the ground`);
  for (const [mid, id] of [['m04', 'cliff_hq'], ['m07', 'ridge_n'], ['e07', 'spur_w'], ['m14', 'rk_spit_s'], ['m08', 'drop_s'], ['e05', 'cliff_w1']]) {
    const { m, p } = cliffOf(mid, id);
    const face = buildCliff({ ...p, theater: m.theater }).children[0].geometry;
    assert.equal(crossing(face, 0), 0, `${mid} ${id}: the face or its fallen stone slanting through the ground`);
  }
});

test('rock-scarp: scarp top lip produces unit normals even along buried or plumb neighbour edges', () => {
  const poly = [[0, 0], [30, 0], [30, 20], [0, 20]];
  const nb = [{ poly: [[30, -2], [40, -2], [40, 22], [30, 22]], top: 6 }];
  const g = terrainScarp(poly, 6, { id: 'buried_lip', theater: 'desert', neighbours: nb, plumb: [[0, 10, 4]] });
  const topMesh = g.children.find((m) => m.name === 'kit:scarp_top');
  assert.ok(topMesh, 'scarp top present');
  const Nm = topMesh.geometry.attributes.normal;
  let bad = 0;
  for (let i = 0; i < Nm.count; i++) {
    const l = Math.hypot(Nm.getX(i), Nm.getY(i), Nm.getZ(i));
    if (!Number.isFinite(l) || Math.abs(l - 1) > 1e-3) bad++;
  }
  assert.equal(bad, 0, `${bad} degenerate normals on kit:scarp_top`);
});

test('rock-scarp: capMaterial clears stale snowCover flag inherited from cloned base material', async () => {
  const { dressingMaterial } = await import('../../src/art/dressing.js');
  const { capMaterial } = await import('../../src/art/rock-scarp.js');
  const base = dressingMaterial('rockDark');
  const prev = base.userData.snowCover;
  base.userData.snowCover = true;
  try {
    const cap = capMaterial('rockDark');
    assert.ok(!cap.userData.snowCover, 'capMaterial must not inherit snowCover flag without the snow shader patch');
    assert.equal(cap.vertexColors, true, 'capMaterial enables rim-blended vertex colours');
  } finally {
    if (prev === undefined) delete base.userData.snowCover; else base.userData.snowCover = prev;
  }
});

test('rock-scarp: scarpRampEmbankment meets the ground plumb (zero z-fight crossings) and is visual-only', () => {
  const g = scarpRampEmbankment([73, 49, 5], [67.5, 64, 0], 5, { id: 'm10:test_emb', theater: 'desert', headLen: 1.25, cliffZ: 49 });
  assert.ok(g.children.some((m) => m.name === 'kit:scarp_rock'), 'sculpted rock embankment');
  assert.ok(g.children.some((m) => m.name === 'kit:scarp_drift'), 'foot sand drifts');
  for (const m of g.children) {
    assert.equal(gameplayGeometry(m.geometry).attributes.position.count, 0, `${m.name}: visual only`);
    const P = m.geometry.attributes.position, I = m.geometry.index ? m.geometry.index.array : null, n = I ? I.length : P.count;
    let bad = 0;
    for (let t = 0; t < n; t += 3) {
      const q = [0, 1, 2].map((k) => { const i = I ? I[t + k] : t + k; return [P.getX(i), P.getY(i), P.getZ(i)]; });
      const ys = q.map((v) => v[1]);
      if (Math.min(...ys) > 0.065 || Math.max(...ys) < -0.35) continue;
      const ux = q[1][0] - q[0][0], uy = q[1][1] - q[0][1], uz = q[1][2] - q[0][2], vx = q[2][0] - q[0][0], vy = q[2][1] - q[0][1], vz = q[2][2] - q[0][2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
      if (L > 1e-9 && Math.abs(ny / L) >= 0.25) bad++;
    }
    assert.equal(bad, 0, `${m.name}: ${bad} triangles slanting through the ground band`);
  }
});

test('rock-scarp: cliff-top crest transitions weld rim normals across face/cap and carry vertex-coloured lip feathering', async () => {
  const { scarpTopMaterial } = await import('../../src/art/rock-scarp.js');
  // 1. naturalCliffG: rim ring normals between gFace and gCap are welded (no 90° shading crease)
  const { m, p } = cliffOf('m13', 'rocks_se');
  const nat = buildCliff({ ...p, theater: m.theater });
  const gFace = nat.children[0].geometry, gCap = nat.children[1].geometry;
  const fP = gFace.attributes.position, fN = gFace.attributes.normal;
  const cP = gCap.attributes.position, cN = gCap.attributes.normal;
  // Find matching rim vertices between gCap's first 16 rim vertices and gFace
  let matched = 0, welded = 0;
  for (let i = 0; i < Math.min(24, cP.count); i++) {
    const cx = cP.getX(i), cy = cP.getY(i), cz = cP.getZ(i);
    for (let j = 0; j < fP.count; j++) {
      if (Math.hypot(fP.getX(j) - cx, fP.getY(j) - cy, fP.getZ(j) - cz) < 1e-4) {
        matched++;
        const dot = fN.getX(j) * cN.getX(i) + fN.getY(j) * cN.getY(i) + fN.getZ(j) * cN.getZ(i);
        if (dot > 0.99) welded++;
        break;
      }
    }
  }
  assert.ok(matched >= 10 && welded === matched, `naturalCliffG rim normals welded (${welded}/${matched})`);

  // 2. terrainScarpG: scarpTopMaterial enables vertex colours and kit:scarp_top carries colour feathering on its 5-row lip
  assert.equal(scarpTopMaterial('sand', 'desert').vertexColors, true, 'scarpTopMaterial enables vertexColors');
  const sc = terrainScarp([[0, 0], [30, 0], [30, 20], [0, 20]], 4, { id: 'lip_feather', theater: 'desert' });
  const topMesh = sc.children.find((q) => q.name === 'kit:scarp_top');
  const col = topMesh.geometry.attributes.color;
  assert.ok(col && col.count === topMesh.geometry.attributes.position.count, 'kit:scarp_top carries vertex colours');
  let minR = 1, maxR = 0;
  for (let i = 0; i < col.count; i++) { const r = col.getX(i); if (r < minR) minR = r; if (r > maxR) maxR = r; }
  assert.ok(maxR > 0.98 && minR < 0.92, `lip feathers top ground (${maxR.toFixed(2)}) into caprock (${minR.toFixed(2)})`);
});
