/**
 * A half sack is cut as a rectangle with rounded corners. The cloth turns
 * down over the fill, into the crease at a welt, then out over the rolled
 * seam allowance. The two sets of UVs meet inside that return.
 */
import * as THREE from 'three';

const RAD = 0.059,
  X = 0.28,
  Z = 0.163,
  H = 0.0725,
  SPAN = 64;
// Inset, lift, distance along the cut from the join and occlusion.
// The first and last pairs at the seam are intentionally very close.
const CUT = [
  [0.003, 0, 0, 0.82],
  [0.006, 0.002, 0.004, 0.88],
  [0.009, 0.004, 0.012, 0.61],
  [0.006, 0.014, 0.022, 0.89],
  [0.007, 0.042, 0.051, 1],
  [0.014, 0.056, 0.067, 0.98],
  [0.043, 0.072, 0.101, 0.88],
  [0.112, H, 0.17, 0.81],
];

// From the middle of the long edge towards a short end, then back
// along the other face. Keep the same vertices on both sides of a dart.
function panel(i) {
  const a = i / 16,
    q = Math.floor(a);
  const j = (q & 1 ? 1 - (a - q) : a - q) * 16;
  const sx = q < 2 ? 1 : -1,
    sz = q === 0 || q === 3 ? 1 : -1;
  const phi = (Math.min(1, Math.max(0, (j - 8) / 4)) * Math.PI) / 2;
  const nx = sx * Math.sin(phi),
    nz = sz * Math.cos(phi);
  const x = sx * Math.min(1, j / 8) * (X - RAD) + nx * RAD;
  const z = sz * Math.min(1, (16 - j) / 4) * (Z - RAD) + nz * RAD;
  return { x, z, nx, nz };
}

// The mouth gathers under two turns of hemp. Four darts open again
// beyond the binding and fold back on themselves, hiding the cut edge.
function gatheredEnd(p, uv, stitch, index) {
  const at = p.length / 3;
  const rings = [
    [-0.042, 0.049, 0.026],
    [0.005, 0.024, 0.016],
    [0.012, 0.014, 0.009],
    [0.015, 0.017, 0.011],
    [0.019, 0.017, 0.011],
    [0.022, 0.012, 0.008],
    [0.025, 0.015, 0.01],
    [0.035, 0.023, 0.012],
    [0.039, 0.018, 0.008],
    [0.034, 0.011, 0.004],
    [0.029, 0.003, 0.002],
  ];
  let path = 0;
  for (const [i, [length, w, h]] of rings.entries()) {
    if (i) {
      const [d, a, b] = rings[i - 1];
      path += Math.hypot(length - d, w - a, h - b);
    }
    const turn = Math.PI * (w + h);
    const hem = i >= 7 ? 1 : 0,
      draw = i === 3 || i === 4;
    for (let j = 0; j <= 20; j++) {
      const a = (Math.PI * (j - 5)) / 10;
      const r = 1 + (draw ? 0.036 : 0.15) * Math.sin(4 * a + 0.5) + 0.09 * Math.sin(3 * a + 1.14);
      const d = length + hem * (0.005 * Math.cos(3 * a) + 0.007 * Math.cos(a));
      p.push(0.47 * d + w * Math.cos(a) * r, -0.48 * d + h * Math.sin(a) * r, d);
      uv.push(((j / 20 - 0.5) * (0.02 + turn)) / 0.22, path / 0.22);
      stitch.push(0, 0, i >= 9 ? 0.44 : draw ? 1.19 : 0.83, 1);
      if (!i || !j) continue;
      const k = at + i * 21 + j;
      index.push(k - 22, k - 21, k, k - 22, k, k - 1);
    }
  }
  const tied = p.length / 3;
  const cord = new THREE.CatmullRomCurve3(
    [
      [0.014, 0.001, 0.014],
      [0.021, -0.01, 0.023],
      [0.017, -0.024, 0.026],
      [0.009, -0.044, 0.03],
      [0.004, -0.052, 0.038],
      [0.002, -0.062, 0.04],
    ].map(q => new THREE.Vector3(...q))
  );
  const b = new THREE.TubeGeometry(cord, 10, 0.00185, 5);
  const a = b.attributes;
  p.push(...a.position.array);
  for (let i = 0; i < a.position.count; i++) {
    uv.push(a.uv.getX(i) * 0.36, a.uv.getY(i) * 0.06);
    stitch.push(0, 0, 0.96, 2);
  }
  for (const k of b.index.array) index.push(tied + k);
  return { at, tied };
}

// Collapse each new edge into an existing edge before removing its
// triangles. Both sides of the fold use the same columns. The small
// shared atlas lets the vertex shader follow the position, normal, UV
// and stitching together without a second draw or extra instance data.
function collapses(g, half, levels) {
  const { position, normal, uv, tailor } = g.attributes;
  const next = new Int16Array(position.count * 2).fill(-1);
  const table = new Float32Array(half * 2 * 12);
  for (let i = 0; i < 2 * half; ++i) {
    const base = i >= half ? half : 0;
    const v = i - base;
    if (v === half - 1) continue;
    let column = v % (SPAN + 1),
      row = (v - column) / (SPAN + 1);
    for (const [band, { step, rows }] of levels.entries()) {
      const x = step * Math.round(column / step);
      const y = rows.reduce((a, b) => (Math.abs(row - a) < Math.abs(row - b) ? a : b));
      const id = base + y * (SPAN + 1) + x;
      if (id !== i) next[i * 2 + band] = id;
      column = x;
      row = y;
    }
    const offset = 12 * i;
    table.set([position.getX(i), position.getY(i), position.getZ(i), uv.getX(i)], offset);
    table.set([normal.getX(i), normal.getY(i), normal.getZ(i), uv.getY(i)], offset + 4);
    table.set(tailor.array.subarray(i * 4, i * 4 + 4), offset + 8);
  }
  g.setAttribute('anchors', new THREE.Int16BufferAttribute(next, 2));
  const tex = new THREE.DataTexture(table, 3, half * 2, THREE.RGBAFormat, THREE.FloatType);
  tex.name = 'Canvas edge collapses';
  tex.needsUpdate = true;
  return tex;
}
export function edgeTargets() {
  return template().targets;
}

let web;
function template() {
  if (web) return web;
  const g = new THREE.BufferGeometry();
  const p = [],
    uv = [],
    stitch = [],
    index = [];
  const k = CUT.length,
    sections = Array.from({ length: SPAN }, (_, i) => panel(i));
  let run = 0;
  const length = sections.map(({ x, z }, i) => {
    const b = sections[(i + 1) % SPAN],
      u = run;
    run += Math.hypot(x - b.x, z - b.z);
    return u;
  });
  const stride = SPAN + 1;
  const half = stride * k + 1;
  for (const face of [1, -1]) {
    for (const [inset, rise, path, occlusion] of CUT) {
      for (let i = 0; i <= SPAN; i++) {
        const { x, z, nx, nz } = sections[i % SPAN];
        const corner = Math.abs(nx * nz) * 2;
        const a = Math.min(inset, 0.02),
          t = (inset - a) / (Z - 0.02);
        // The corners of a real bag come to ears where the cloth
        // folds back. Gather them rather than shrinking a sphere.
        const contact = Math.min(1, Math.max(0, (0.147 - Math.abs(z)) / 0.04));
        const load = inset < 0.06 ? contact : 0;
        const u = (x - nx * a) * (1 - 0.55 * t) * (1 - load) + x * load * 1.002;
        const v = (z - nz * a) * (1 - t);
        const edge = 1 - Math.min(1, path / 0.1);
        const welt =
          (Math.sin((i * Math.PI * 12) / SPAN) * 0.005 +
            Math.sin((i * Math.PI * 32) / SPAN) * 0.001 -
            corner * 0.011) *
          edge;
        p.push(u, face * rise + welt, v);
        // Grade the panels in metres. The seam allowance takes up
        // actual cloth width around the sides, not just plan area.
        const extra = Math.max(0, 0.073 - path),
          inner = Math.max(0, path - 0.073);
        uv.push((x * (1 - inner / X) + nx * extra) / 0.22, ((z * (1 - inner / Z) + nz * extra) * face) / 0.22);
        stitch.push(length[i] ?? run, path * face, occlusion, 0);
      }
    }
    p.push(0, face * H, 0);
    uv.push(0, 0);
    stitch.push(0.5, face * 0.22, 0.8, 0);
  }
  const bands = [];
  let mouth;
  function weave({ step: stride, rows }) {
    const start = index.length;
    for (const base of [0, half]) {
      for (let j = 0; j < rows.length; j++)
        for (let i = 0; i < SPAN; i += stride) {
          const v = i + stride;
          const a = base + rows[j] * (SPAN + 1);
          const l = base ? v : i,
            r = base ? i : v;
          if (j + 1 === rows.length) index.push(a + l, a + r, base + half - 1);
          else {
            const b = base + rows[j + 1] * (SPAN + 1);
            index.push(a + l, a + r, b + r, a + l, b + r, b + l);
          }
        }
    }
    if (stride === 1) mouth = gatheredEnd(p, uv, stitch, index);
    bands.push({ start, count: index.length - start });
  }
  const fine = { step: 1, rows: [0, 1, 2, 3, 4, 5, 6, 7] };
  const middle = { step: 2, rows: [0, 2, 4, 6, 7] };
  const far = { step: 4, rows: [0, 4, 6, 7] };
  for (const lod of [fine, middle, far]) weave(lod);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tailor', new THREE.Float32BufferAttribute(stitch, 4));
  g.setIndex(index.slice(0, bands[0].count));
  g.computeVertexNormals();
  const N = g.attributes.normal,
    a = new THREE.Vector3(),
    b = new THREE.Vector3();
  function join(i, end) {
    a.fromBufferAttribute(N, i).add(b.fromBufferAttribute(N, end)).normalize();
    N.setXYZ(i, a.x, a.y, a.z);
    N.setXYZ(end, a.x, a.y, a.z);
  }
  for (const base of [0, half])
    for (let j = 0; j < k; j++) {
      const i = base + j * stride;
      join(i, i + SPAN);
    }
  for (let i = mouth.at; i < mouth.tied; i += 21) join(i, i + 20);
  g.setIndex(index);
  web = { g, bands, targets: collapses(g, half, [middle, far]) };
  return web;
}

/** One draw per pile. No geometry creation or attribute upload on zoom. */
export function cutCanvas() {
  const { g: mesh, bands } = template();
  const g = new THREE.BufferGeometry();
  Object.assign(g.attributes, mesh.attributes);
  g.setIndex(mesh.index);
  g.setDrawRange(bands[2].start, bands[2].count);
  g.userData.bands = bands;
  return g;
}
