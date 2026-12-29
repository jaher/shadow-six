import {
  BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshStandardMaterial, RepeatWrapping, Vector3,
} from 'three';
import { gameplayGeometry } from '../engine/gameplay-geometry.js';
import { scopedMemo, textureBytes } from '../engine/scoped-assets.js';
import { due, runSliced } from '../engine/slice.js';

// Repeating half-metre wrought panel. Only the fine stems and scrolls use
// a cutout. The rail, posts and wall anchors retain their solid sections.
// The same little height field gives a raised edge to the painted iron.
const materials = new Map();

function scrollwork() {
  const data = new Uint8Array(256 * 256 * 4);
  function line(x, y, u, v, r) {
    const dx = u - x, dy = v - y, len = dx * dx + dy * dy || 1;
    const x0 = Math.max(0, Math.floor(Math.min(x, u) - r - 1)), x1 = Math.min(256, Math.max(x, u) + r + 1);
    const y0 = Math.max(0, Math.floor(Math.min(y, v) - r - 1)), y1 = Math.min(256, Math.max(y, v) + r + 1);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const a = i + .5 - x, b = j + .5 - y;
      const t = Math.min(1, Math.max(0, (a * dx + b * dy) / len));
      const d = Math.sqrt((a - t * dx) ** 2 + (b - t * dy) ** 2);
      if (d > r + .5) continue;
      const k = (j * 256 + i) * 4;
      const light = 104 + 151 * Math.sqrt(Math.max(0, 1 - (d / r) ** 2));
      if (light > data[k]) data[k] = data[k + 1] = data[k + 2] = light;
      data[k + 3] = Math.max(data[k + 3], Math.min(255, (r + .5 - d) * 255));
    }
  }
  for (const x of [0, 128, 256]) line(x, 0, x, 256, 4.4);
  for (const y of [14, 153, 222]) line(0, y, 256, y, 3.6);
  for (const x of [64, 192]) {
    line(x, 0, x, 256, 3.3);
    for (const y of [15, 153, 222]) line(x - 5, y, x + 5, y, 6);
    for (const sign of [-1, 1]) {
      // Paired volutes curl back to a round terminal.
      let a = x, b = 16;
      for (let j = 0; j <= 32; j++) {
        const t = j / 32, angle = -.25 + t * Math.PI * 2.36, radius = 29 - 23 * t;
        const u = x + sign * (30 - Math.cos(angle) * radius), v = 98 + Math.sin(angle) * radius * 1.7;
        line(a, b, u, v, 3.2);
        a = u; b = v;
      }
      line(a, b, a, b, 5.8);
      line(x, 81, x + sign * 32, 19, 3);
      line(x + sign * 32, 19, x + sign * 64, 81, 3);
    }
  }
  const map = new DataTexture(data, 256, 256);
  map.wrapS = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return new MeshStandardMaterial({
    name: 'paris:balustrade', map, bumpMap: map, bumpScale: .002,
    color: 0x424951, roughness: .49, metalness: .58, side: DoubleSide, alphaTest: .33,
  });
}

// Local axes along the front, up, out from the house. Blind ends of
// the solids terminate inside existing stonework or horizontal rails.
function metalwork() {
  const pos = [], uv = [], normals = [], idx = [];
  function balcony(a, b, count) {
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / span, uz = (b.z - a.z) / span;
    const y = (a.y + b.y) / 2 - .60, depth = count ? .57 : .73;
    function corner(s, h, d, u, v) {
      pos.push(a.x + s * ux + (d + .02) * uz, y + h, a.z + s * uz - (d + .02) * ux);
      uv.push(u, v);
    }
    function quad(nx, ny, nz) {
      for (let i = 0; i < 4; i++) normals.push(nx, ny, nz);
      const k = pos.length / 3 - 4;
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    // Solid bars sample the crown of a stem. A fine panel spans whole
    // repeats between the posts so that no scroll terminates halfway.
    function upright(x0, d0, x1, d1, low, high, n = 0) {
      corner(x0, low, d0, .5, n ? 0 : .5);
      corner(x0, high, d0, .5, n ? 1 : .5);
      corner(x1, high, d1, .5 + n, n ? 1 : .5);
      corner(x1, low, d1, .5 + n, n ? 0 : .5);
      const s = x1 - x0, d = d1 - d0, scale = 127 / Math.sqrt(s * s + d * d);
      quad((s * uz - d * ux) * scale, 0, (-s * ux - d * uz) * scale);
    }
    for (const x of [0, span]) {
      // A diamond section sheds water. Its lower ridge seats the cast
      // panel and extends through projecting bays into the wall behind.
      const rear = -depth - .294;
      function flange(s, height, w, l, h, front) {
        const y0 = height + w * h, y1 = height - w * l;
        corner(s + w * l, y0, rear, .5, .5);
        corner(s + w * h, y1, rear, .5, .5);
        corner(s + w * h, y1, front, .5, .5);
        corner(s + w * l, y0, front, .5, .5);
        quad((l + h) * ux * 90, (h - l) * 90, (l + h) * uz * 90);
      }
      const edge = [0, -1, 0, 1];
      for (let k = 0; k < 4; k++) flange(x, .66, .024, edge[k], edge[(k + 1) % 4], .006);
      if (count) {
        // An iron angle supports the side scrolls edge-on, where a
        // pierced return can project to less than a pixel of coverage.
        const side = x ? x - .012 : x + .012;
        upright(side, -.006, side, rear, .178, .655, 1.5);
        flange(side, .165, .014, -1, 0, -.006);
        flange(side, .165, .014, 0, 1, -.006);
      }
    }
    // The 1930s stepped buildings have plain horizontal rails. Supply
    // a square post at each end and at most 2.2 m between supports.
    const n = count || 1 + Math.ceil(span / 2.2);
    // A very long run has room for another half-panel before the post.
    // Otherwise close the return with the post, leaving no cut-off stems.
    const margin = .04 * (span + .10) - .05;
    const inset = count ? (margin > .24 ? margin : .012) : 0;
    let prev = 0;
    function panel(x) {
      if (count && x - prev > .24) {
        upright(prev, -.008, x, -.008, .168, .652, Math.max(1, Math.round((x - prev) / .49)));
      }
      prev = x;
    }
    for (let j = 0; j < n; j++) {
      const x = inset + (span - 2 * inset) * j / (n - 1), w = count ? .019 : .023;
      upright(x, .016, x + w, 0, .037, .655);
      upright(x + w, 0, x, -.016, .037, .655);
      upright(x, -.016, x - w, 0, .037, .655);
      upright(x - w, 0, x, .016, .037, .655);
      panel(x);
    }
    panel(span);
  }
  function* finish() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    g.setAttribute('normal', new BufferAttribute(new Int8Array(normals), 3, true));
    if (due()) yield;
    const mat = scopedMemo('paris:iron', materials, 'scrolls', scrollwork, {
      bytes: m => textureBytes(m.map), free: m => { m.map.dispose(); m.dispose(); },
    });
    if (due()) yield;
    const m = new Mesh(g, mat);
    m.name = mat.name;
    m.userData.clip = false;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  return { balcony, finish };
}

// build_exact_paris writes the two short wall returns together, followed
// by the sparse uprights. Meshopt interleaves the long rails with other
// ironwork. Leave those, the mullions and the street hardware untouched.
function* rails(root, mesh) {
  const g = mesh.geometry, src = gameplayGeometry(g);
  const p = src.attributes.position, ids = src.index.array;
  const a = new Vector3(), b = a.clone(), v = a.clone();
  const point = i => v.fromBufferAttribute(p, ids[i]).applyMatrix4(mesh.matrixWorld);
  function height(i) {
    return (p.getY(ids[i + 1]) - p.getY(ids[i])) * mesh.matrixWorld.elements[5];
  }
  function anchor(i, out) {
    if (i + 36 > ids.length || Math.abs(height(i) - .042) > .007) return;
    out.copy(point(i));
    const length = out.distanceTo(point(i + 5));
    if (Math.abs(length - .48) > .009 && Math.abs(length - .64) > .009) return;
    out.copy(point(i + 5)).lerp(point(i + 8), .5);
    for (let j = 0; j < 36; j += 6) {
      if (point(i + j + 5).distanceToSquared(out) > .43) return;
    }
    return length;
  }
  const work = metalwork(), regions = [], runs = [];
  // Some individual window guards share part of one ledge, and a
  // chamfer can have both an individual and a full-width guard.
  function addRun(a, b, count) {
    const span = a.distanceTo(b), ux = (b.x - a.x) / span, uz = (b.z - a.z) / span;
    for (const r of runs) {
      if (!count || !r.count || Math.abs(a.y - r.a.y) > .01) continue;
      const dx = r.a.x - a.x, dz = r.a.z - a.z;
      if (Math.abs(dx * uz - dz * ux) > .018 ||
          Math.abs((r.b.x - a.x) * uz - (r.b.z - a.z) * ux) > .018) continue;
      const x0 = dx * ux + dz * uz, x1 = (r.b.x - a.x) * ux + (r.b.z - a.z) * uz;
      if (x0 >= span || x1 <= 0) continue;
      if (x0 > 0) r.a.copy(a);
      if (x1 < span) r.b.copy(b);
      if (x0 * (x1 - span) > 0) r.count += count - 1;
      return;
    }
    runs.push({ a: a.clone(), b: b.clone(), count });
  }
  let kept = ids.length;
  for (let i = 0; i + 72 <= ids.length; i += 6) {
    if ((i & 2047) === 0 && due()) yield;
    const depth = anchor(i, a);
    if (!depth || Math.abs((anchor(i + 36, b) || 0) - depth) > .012 || Math.abs(a.y - b.y) > .01) continue;
    const span = a.distanceTo(b);
    if (span < 1 || span > 26) continue;
    let end = i + 72;
    while (end + 36 <= ids.length && Math.abs(height(end) - .44) < .008) end += 36;
    const count = (end - i - 72) / 36;
    if (depth > .56 ? count : count < 3 || count > 7) continue;
    addRun(a, b, count);
    regions.push(i, end);
    kept -= end - i;
    i = end - 6;
  }
  if (!regions.length) return;
  for (const r of runs) {
    work.balcony(r.a, r.b, r.count);
    if (due()) yield;
  }
  const old = g.index.array, idx = new old.constructor(kept);
  let cursor = 0, out = 0;
  for (let j = 0; j < regions.length; j += 2) {
    idx.set(old.subarray(cursor, regions[j]), out);
    out += regions[j] - cursor;
    cursor = regions[j + 1];
  }
  idx.set(old.subarray(cursor), out);
  if (due()) yield;
  const addition = yield* work.finish();
  g.setIndex(new BufferAttribute(idx, 1));
  root.add(addition);
}

// The original .20 x .20 x .36 m blocks stop .02 m below the slab and
// .08 m short of the wall. Seat the top, taper the nose and key the rear
// into the masonry. Some faces of two blocks are interleaved at export,
// so check all 24 private vertices spatially before reshaping a bracket.
function* brackets(mesh) {
  const g = mesh.geometry, p = g.attributes.position, normal = g.attributes.normal;
  const ids = g.index.array, M = mesh.matrixWorld, scale = M.elements[5];
  const a = new Vector3(), b = a.clone(), v = a.clone();
  const vertices = new Uint32Array(24), blocks = [];
  for (let i = 0; i + 5 < ids.length; i += 6) {
    if ((i & 4095) === 0 && due()) yield;
    const start = ids[i];
    if (start > ids[i + 5] || Math.abs((p.getY(ids[i + 1]) - p.getY(start)) * scale - .20) > .01) continue;
    a.fromBufferAttribute(p, start).applyMatrix4(M);
    b.fromBufferAttribute(p, ids[i + 5]).applyMatrix4(M);
    const d = a.distanceTo(b);
    if (Math.abs(d - .36) > .009 || Math.abs(a.y - b.y) > .002) continue;
    const nx = (b.x - a.x) / d, nz = (b.z - a.z) / d;
    const x = (a.x + b.x) / 2 - nz * .1, z = (a.z + b.z) / 2 + nx * .1;
    let count = 0;
    for (let j = Math.max(0, start - 24); j <= start + 24 && j < p.count; j++) {
      v.fromBufferAttribute(p, j).applyMatrix4(M);
      const dx = v.x - x, dz = v.z - z;
      if (Math.abs(Math.abs(dx * nx + dz * nz) - .18) < .012 &&
          Math.abs(Math.abs(dx * nz - dz * nx) - .10) < .012 &&
          Math.abs(Math.abs(v.y - a.y - .10) - .10) < .012) vertices[count++] = j;
    }
    if (count !== 24) continue;
    // Where adjacent ledges overlap, separate their paired supports
    // before tapering the flanks. Keep each on its original ledge.
    const s = { nx, nz, x, z, y: a.y, start, shift: 0, vertices: vertices.slice() };
    for (const t of blocks) {
      if (Math.abs(x - t.x) > .25 || Math.abs(z - t.z) > .25 || Math.abs(a.y - t.y) > .01) continue;
      const gap = (t.x - x) * -nz + (t.z - z) * nx;
      if (nx * t.nx + nz * t.nz < .998 || Math.abs(gap) > .22) continue;
      t.shift = (gap < 0 ? -.118 : .118) - gap / 2;
      s.shift = -t.shift;
    }
    blocks.push(s);
  }
  for (const { nx, nz, start, shift, vertices } of blocks) {
    if (due()) yield;
    const x0 = p.getX(start), y0 = p.getY(start), z0 = p.getZ(start);
    for (const j of vertices) {
      v.fromBufferAttribute(p, j);
      const top = v.y > y0 + .10 / scale;
      const front = (v.x - x0) * nx + (v.z - z0) * nz > .18 / scale;
      const side = (v.z - z0) * nx - (v.x - x0) * nz > .10 / scale ? 1 : -1;
      const rise = top ? .04 : front ? .020 : -.025;
      const taper = shift - side * (top ? .005 : .035 - (rise + .025) * .030 / .265);
      const delta = front ? (top ? .076 : -.092) : -.121;
      p.setXYZ(j, v.x + (delta * nx - taper * nz) / scale, v.y + rise / scale,
        v.z + (delta * nz + taper * nx) / scale);
      if (normal.getX(j) * nx + normal.getZ(j) * nz > .96) {
        v.set(nx, -.168 / .220, nz).normalize();
        normal.setXYZ(j, v.x, v.y, v.z);
      } else if (normal.getY(j) < -.96) {
        v.set(.045 * nx, -.389, .045 * nz).normalize();
        normal.setXYZ(j, v.x, v.y, v.z);
      } else if (Math.abs(normal.getZ(j) * nx - normal.getX(j) * nz) > .96) {
        v.set(-nz * side, -.030 / .265, nx * side).normalize();
        normal.setXYZ(j, v.x, v.y, v.z);
      }
    }
  }
}

export function fitParisBalustrades(root, file) {
  if (!/^paris_ilots_(west|central|east)\.glb$/.test(file) || root.getObjectByName('paris:balustrade')) return;
  root.updateMatrixWorld(true);
  let iron, stone;
  root.traverse(m => {
    if (!m.isMesh || !m.geometry.index || m.geometry.groups.length) return;
    // The coplanar bake already isolated the draw buffers. Do nothing on
    // missing plans, changed exports or a rotated, non-uniform node.
    const g = m.geometry, src = gameplayGeometry(g), e = m.matrixWorld.elements;
    if (g === src || g.index.count !== src.index?.count || e[0] !== e[5] || e[5] !== e[10] || e[5] <= 0) return;
    if (/^(?:paris:)?iron_wrought$/.test(m.material?.name)) iron = m;
    if (/^(?:paris:)?stone_trim$/.test(m.material?.name) && g.attributes.position !== src.attributes.position &&
        g.attributes.normal !== src.attributes.normal) stone = m;
  });
  return runSliced((function* () {
    if (iron) yield* rails(root, iron);
    if (stone) yield* brackets(stone);
  })());
}
