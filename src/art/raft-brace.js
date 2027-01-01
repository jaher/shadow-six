// The back of a dry Marine curves away from the boat. In the hood
// and fins, the air bottles sit in that space. Fit the carrier to
// the posed surface in both cases, including halfway down to prone.
import * as T from 'three';
import { visitSkin } from './characters/skin-min.js';
import { braceMaterial } from './raft-webbing.js';

const frame = new T.Matrix4();
const pt = new T.Vector3();

// Take only the patch under the pack. Keep whole triangles at the
// boundary. A sample of just the vertices can miss the top of a
// cylinder or the long faces across the suit between the shoulders.
export function bearingPatch(mesh, rest, tank) {
  if (!mesh) return null;
  const { index, attributes: g } = mesh.geometry;
  const inside = new Uint8Array(g.position.count);
  const id = new Int32Array(inside.length).fill(-1),
    list = [],
    faces = [];
  frame.copy(rest).invert().multiply(mesh.matrixWorld);
  for (let i = 0; i < inside.length; i++) {
    const joint = mesh.skeleton.bones[g.skinIndex.getX(i)].name;
    if (!/^(spine|pelvis|clavicle|upperarm|thigh|neck)/.test(joint)) continue;
    mesh.getVertexPosition(i, pt).applyMatrix4(frame);
    if (joint.startsWith('clavicle') || (Math.abs(pt.x) < 0.42 && Math.abs(pt.z) < 0.29 && pt.y > -0.39)) inside[i] = 1;
  }
  for (let i = 0; i < index.count; i += 3) {
    if (!(inside[index.getX(i)] || inside[index.getX(i + 1)] || inside[index.getX(i + 2)])) continue;
    for (let j = 0; j < 3; j++) {
      const k = index.getX(i + j);
      if (id[k] < 0) {
        id[k] = list.length * 3;
        list.push(k);
      }
      faces.push(id[k]);
    }
  }
  const p = new Float32Array(list.length * 3);
  let i = 0;
  function store(x, y, z) {
    p[i++] = x;
    p[i++] = y;
    p[i++] = z;
  }
  // The pad and waist webs share a small active set. Reject most
  // of the suit once here, before the more expensive per-strip clips.
  const source = new Uint32Array(faces),
    selected = new Uint32Array(faces.length);
  return {
    tank,
    p,
    faces: source,
    selected,
    used: 0,
    read(transform) {
      i = 0;
      visitSkin(mesh, transform, list, store);
      let n = 0;
      for (let j = 0; j < source.length; j += 3) {
        const l = source[j],
          m = source[j + 1],
          r = source[j + 2];
        if (
          Math.min(p[l + 2], p[m + 2], p[r + 2]) > 0.081 ||
          Math.max(p[l + 2], p[m + 2], p[r + 2]) < -0.0581 ||
          Math.max(p[l + 1], p[m + 1], p[r + 1]) < -0.13 ||
          Math.min(p[l], p[m], p[r]) > 0.239 ||
          Math.max(p[l], p[m], p[r]) < -0.204
        )
          continue;
        selected[n++] = l;
        selected[n++] = m;
        selected[n++] = r;
      }
      this.used = n;
    },
  };
}

// Clip to the two long sides of the strap in its local frame, then
// walk the projected polygon edges to find roof heights in short
// strips. Includes vertices, clipped edges and interior crossings.
// Shared scratch is only used while drawing one actor on the CPU.
const a = new Float32Array(24),
  b = new Float32Array(24);
function clip(input, n, output, side, r, axis = 0) {
  let j = 0;
  for (let k = 0, i = n - 3; k < n; i = k, k += 3) {
    const s = input[i + axis] * side,
      t = input[k + axis] * side;
    if (s > r !== t > r) {
      const w = (r - s) / (t - s);
      output[j++] = input[i] + (input[k] - input[i]) * w;
      output[j++] = input[i + 1] + (input[k + 1] - input[i + 1]) * w;
      output[j++] = input[i + 2] + (input[k + 2] - input[i + 2]) * w;
    }
    if (t <= r) {
      output[j++] = input[k];
      output[j++] = input[k + 1];
      output[j++] = input[k + 2];
    }
  }
  return j;
}

function sample(patch, strip) {
  const { p, selected: faces } = patch;
  const { x, z, inv, width, depth } = strip;
  const n = depth.length;
  depth.fill(-0.25);
  for (let j = 0; j < patch.used; j += 3) {
    const l = faces[j],
      m = faces[j + 1],
      h = faces[j + 2];
    if (
      Math.min(p[l], p[m], p[h]) > strip.right ||
      Math.max(p[l], p[m], p[h]) < strip.left ||
      Math.min(p[l + 2], p[m + 2], p[h + 2]) > strip.high ||
      Math.max(p[l + 2], p[m + 2], p[h + 2]) < strip.low
    )
      continue;
    for (let k = 0; k < 3; k++) {
      const i = faces[j + k],
        sx = p[i] - x,
        sz = p[i + 2] - z;
      a[k * 3] = -sz;
      a[k * 3 + 1] = sx * inv;
      a[k * 3 + 2] = p[i + 1];
    }
    const count = clip(b, clip(a, 9, b, 1, width), a, -1, width);
    for (let k = 0, i = count - 3; k < count; i = k, k += 3) {
      const u = a[i + 1],
        v = a[k + 1];
      const lo = Math.min(u, v),
        hi = Math.max(u, v);
      const first = Math.max(0, Math.floor(lo)),
        last = Math.min(n - 1, Math.floor(hi));
      if (first > last) continue;
      const y0 = u <= v ? a[i + 2] : a[k + 2],
        y1 = u <= v ? a[k + 2] : a[i + 2];
      const slope = hi === lo ? 0 : (y1 - y0) / (hi - lo);
      for (let q = first; q <= last; q++) {
        const y = y1 > y0 ? y1 - slope * Math.max(0, hi - q - 1) : y0 + slope * Math.max(0, q - lo);
        depth[q] = Math.max(depth[q], y);
      }
    }
  }
}

// Each closed section has a broad, flat contact face, a rolled
// selvage and a raised welt. Positive Y is away from the body.
const outline = [
  [1, 0.42],
  [0.96, 0.11],
  [0.85, 0.026],
  [0.61, 0],
  [-0.61, 0],
  [-0.85, 0.026],
  [-0.96, 0.11],
  [-1, 0.42],
  [-1, 0.75],
  [-0.92, 0.95],
  [-0.77, 1],
  [0.77, 1],
  [0.92, 0.95],
  [1, 0.75],
];
// Two stuffed rolls and a central bolster. The seam contracts
// between them instead of stretching the weave over a flat panel.
// UV distances around the roll correspond to the *uncompressed* cloth.
const bolster = [
  [1, 0.45],
  [0.935, 0.23],
  [0.785, 0.064],
  [0.5, 0.008],
  [-0.5, 0.008],
  [-0.785, 0.064],
  [-0.935, 0.23],
  [-1, 0.45],
  [-0.95, 0.53],
  [-1, 0.6],
  [-0.87, 0.87],
  [-0.5, 1],
  [0.62, 0.99],
  [1, 0.68],
];
const around = [0.0, 0.013, 0.024, 0.031, 0.054, 0.061, 0.072, 0.085, 0.089, 0.093, 0.109, 0.119, 0.147, 0.165];
const count = outline.length;
function braceMesh() {
  const strips = [],
    index = [],
    pos = [],
    uv = [],
    finish = [],
    color = [];
  function run(x, z, X, width, n, kind, tint) {
    const length = X - x;
    const off = pos.length / 3;
    strips.push({
      x,
      z,
      width,
      n,
      dx: (X - x) / n,
      off,
      kind,
      inv: n / length,
      left: x,
      right: X,
      low: z - width,
      high: z + width,
      depth: new Float32Array(n),
      line: new Float32Array(n + 1),
    });
    const cloth = new T.Color(tint);
    const pad = kind === 'pad';
    for (let j = 0; j <= n; j++) {
      const row = off + j * count;
      for (let k = 0; k < count; ++k) {
        const [u, y] = (pad ? bolster : outline)[k];
        pos.push(0, 0, 0);
        uv.push(pad ? -8 - around[k] : -2 - u, (j * length) / n);
        const tone = (0.54 + 0.46 * y) * (0.94 + 0.06 * Math.cos(j * 0.924 + u * 4));
        const shade = pad ? tone * (k === 8 ? 0.45 : k === 7 || k === 9 ? 1.44 : 1.13) : tone;
        color.push(cloth.r * shade, cloth.g * shade, cloth.b * shade);
        finish.push(0.79, 0);
        if (j === n) continue;
        const q = row + k,
          r = row + ((k + 1) % count);
        index.push(q, q + count, r, r, q + count, r + count);
      }
    }
    const end = off + n * count;
    for (let i = 1; i < count - 1; i++) index.push(off, off + i, off + i + 1, end, end + i + 1, end + i);
  }
  // Stitched longitudinal pads take the pressure between the straps.
  // The two long leather tabs turn down towards belt and shoulders.
  for (let i = 0; i < 3; i++) {
    const z = 0.046 * i - 0.035;
    run(-0.176, z, 0.179, 0.023, 43, 'pad', i === 0 ? 0x393832 : 0x282929);
  }
  run(0.15, -0.0125, 0.28, 0.0125, arc, 'sling', 0x998159);
  run(0.17, 0.062, 0.238, 0.014, 10, 'shoulder', 0x886e4b);
  for (const z of [0.002, 0.06]) run(-0.203, z, -0.162, 0.016, 8, 'belt', 0x796748);
  const g = new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('normal', new T.BufferAttribute(new Float32Array(pos.length), 3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  for (const [name, values, n] of [
    ['uv', uv, 2],
    ['color', color, 3],
    ['finish', finish, 2],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(values, n));
  g.attributes.uv.setUsage(T.DynamicDrawUsage);
  g.boundingSphere = new T.Sphere(new T.Vector3(), 0.65);
  const mesh = new T.Mesh(g, braceMaterial());
  mesh.name = 'raft_carrying_braces';
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, strips };
}
// A single continuous sling passes over the load-bearing shoulder.
// Compute tangent planes to the suit across the width of the sling.
// Adjacent tangents meet OUTSIDE the curved shoulder even where the
// upper arm swings up under it.
let contour = new Float32Array(1536);
const anchorSlope = 0.028;
const arc = 21,
  turn = (Math.PI / 2 + Math.atan(anchorSlope)) / (arc - 1);
const st = Float64Array.from({ length: arc + 1 }, (_, k) => Math.sin(k * turn));
const ct = Float64Array.from(st, (_, k) => Math.cos(k * turn));
const along = new Float64Array(arc + 1);
const h = new Float64Array(arc + 1),
  ax = new Float64Array(arc + 2),
  ay = new Float64Array(arc + 2);
function over(g, s, patch, held) {
  const { p, faces } = patch,
    { z, width, off, n } = s;
  let lo = 0.16,
    hi = 0.16,
    top = 0;
  for (let k = 0; k <= arc; k++) h[k] = 0.158 * st[k] - 0.004 * ct[k];
  for (let j = 0; j < faces.length; j += 3) {
    const l = faces[j],
      m = faces[j + 1],
      r = faces[j + 2];
    if (
      Math.max(p[l], p[m], p[r]) < 0.166 ||
      Math.min(p[l + 2], p[m + 2], p[r + 2]) > z + width ||
      Math.max(p[l + 2], p[m + 2], p[r + 2]) < z - width
    )
      continue;
    for (let k = 0; k < 3; k++) {
      const i = faces[j + k];
      a[k * 3] = p[i + 2] - z;
      a[k * 3 + 1] = p[i];
      a[k * 3 + 2] = p[i + 1];
    }
    // The upper arm can stretch far beyond the shoulder on a swim
    // stroke. Clip its triangles to the collar region as well as to
    // the strap width. Dropping whole triangles here snaps the
    // supporting contour as a vertex passes the shoulder line.
    const slab = clip(b, clip(a, 9, b, 1, width), a, -1, width);
    const pts = clip(b, clip(a, slab, b, 1, 0.399, 1), a, -1, 0.259, 2);
    for (let i = 0; i < pts; i += 3) {
      const z = a[i],
        x = a[i + 1],
        y = a[i + 2];
      if (x < 0.154) continue;
      if (top + 3 > contour.length) {
        const buf = new Float32Array(2 * contour.length);
        buf.set(contour);
        contour = buf;
      }
      contour[top++] = z;
      contour[top++] = x;
      contour[top++] = y;
      // Find the bearing height at both edges. The narrow cone
      // keeps an isolated vertex from switching sides in one frame.
      const m = x - anchorSlope * y;
      hi = Math.max(hi, m - 1.25 * (width - z));
      lo = Math.max(lo, m - 1.25 * (width + z));
    }
  }
  // Work in a sheared frame. The inside edge of the web lies
  // higher on the trapezius than the edge at the outside of the arm.
  const tilt = T.MathUtils.clamp((hi - lo) / (2 * width), -0.84, 0.85);
  for (let j = 0; j < top; j += 3) {
    const x = contour[j + 1] - tilt * contour[j],
      y = contour[j + 2];
    for (let k = 0; k <= arc; k++) {
      const d = st[k] * x + ct[k] * y + 0.00145;
      if (d > h[k]) h[k] = d;
    }
  }
  ax[0] = 0.154;
  ay[0] = h[0];
  const inv = 1 / st[1];
  for (let i = 0; i < arc; i++) {
    ax[i + 1] = (h[i + 1] * ct[i] - h[i] * ct[i + 1]) * inv;
    ay[i + 1] = (h[i] * st[i + 1] - h[i + 1] * st[i]) * inv;
    along[i + 1] = along[i] + Math.hypot(ax[i + 1] - ax[i], ay[i + 1] - ay[i]);
  }
  // Terminate on a supporting point on the front face of the
  // shoulder. Intersecting two distant planes to get a corner would
  // leave a chord hanging over the deltoid. Use a short blend to
  // keep the anchor continuous between adjacent skin triangles.
  const last = arc - 1;
  const cos = ct[last],
    sin = st[last];
  let support = 0,
    sum = 0;
  for (let j = 0; j < top; j += 3) {
    const x = contour[j + 1] - tilt * contour[j],
      y = contour[j + 2];
    const w = Math.max(0, 0.003 - (h[last] - sin * x - cos * y));
    sum += w * w;
    support += w * w * (x * cos - y * sin);
  }
  const mark = sum ? support / sum : 0;
  const q = T.MathUtils.clamp(mark - ax[last] * cos + ay[last] * sin, 0, along[arc] - along[last]);
  const pos = g.attributes.position,
    uv = g.attributes.uv;
  let stop = along[last] + q;
  const edge = 0.39 - width * Math.abs(tilt);
  for (let i = 1; i <= n; i++) {
    const x = ax[i],
      y = ay[i];
    if (x > edge || y < -0.25) {
      const u = x > edge ? (edge - ax[i - 1]) / (x - ax[i - 1]) : 1;
      const v = y < -0.25 ? (-0.25 - ay[i - 1]) / (y - ay[i - 1]) : 1;
      stop = Math.min(stop, along[i - 1] + (along[i] - along[i - 1]) * Math.min(u, v));
      break;
    }
  }
  const end = held * stop;
  for (let i = 0; i <= n; i++) {
    const j = Math.max(0, i - 1),
      len = along[i] - along[j];
    const w = len > 0 ? Math.min(1, Math.max(0, (end - along[j]) / len)) : 0;
    const x = ax[j] + (ax[i] - ax[j]) * w,
      y = ay[j] + (ay[i] - ay[j]) * w;
    const angle = turn * (j + w);
    const dx = Math.sin(angle),
      dy = Math.cos(angle);
    for (let k = 0; k < count; k++) {
      const [u, t] = outline[k];
      const ix = off + i * count + k;
      const depth = 0.0039 * t;
      pos.setXYZ(ix, x + depth * dx - width * u * tilt, y + depth * dy, z - width * u);
      uv.setY(ix, Math.min(end, along[i]));
    }
    // Collapse the unused tail onto the last section.
    if (along[i] >= end) {
      for (let l = i + 1; l <= n; l++) {
        for (let k = 0; k < count; k++) {
          const ix = off + l * count + k;
          pos.copyAt(ix, pos, off + i * count + k);
          uv.setY(ix, end);
        }
      }
      break;
    }
  }
  uv.needsUpdate = true;
}

const ease = T.MathUtils.smoothstep;
function bend(g, s, p, held) {
  const { off, n, line, depth, kind } = s;
  const pad = kind === 'pad';
  const pos = g.attributes.position;
  sample(p, s);
  for (let i = 0; i <= n; i++) {
    let y = Math.max(depth[Math.max(0, i - 1)], depth[Math.min(i, n - 1)]) + 0.001;
    if (pad) {
      // The hooded model carries two oxygen bottles. Its straps are
      // fixed to the upper ends of the bottles rather than the neck.
      const x = s.x + i * s.dx;
      const limit = p.tank
        ? 0.046 + 0.028 * ease(x, 0.074, 0.108)
        : s.z > 0.04
          ? 0.028 + 0.018 * ease(Math.abs(x), 0.035, 0.14)
          : 0.064;
      const hem = 0.008 + (limit - 0.008) * ease(i, 0, 3) * ease(n - i, 0, 4);
      y = Math.max(y, -hem);
    } else {
      const end = kind === 'shoulder' ? i : n - i;
      const d = end / n;
      y = Math.max(y, -0.004 - (p.tank ? 0.113 : 0.115) * ease(d, 0, 0.75));
    }
    line[i] = y;
  }
  // Release the load gradually and limit how tightly a brace can
  // turn. A step in the skin (such as the belt) must lift its
  // neighbours too. Never average down through a high point.
  for (let i = 1; i <= n; i++) line[i] = Math.max(line[i], line[i - 1] - 0.009);
  for (let i = n - 1; i >= 0; i--) line[i] = Math.max(line[i], line[i + 1] - 0.009);
  // A second smooth envelope rounds abrupt changes at a belt edge.
  for (let q = 0; q < 2; q++) {
    for (let i = 1; i < n; i++) line[i] = Math.max(line[i], 0.3 * line[i - 1] + 0.4 * line[i] + 0.3 * line[i + 1]);
  }
  for (let i = 0; i <= n; i++) {
    const base = held * line[i];
    const y = pad
      ? (0.003 - 0.006 * (1 - ease(Math.abs(Math.abs(s.x + i * s.dx) - 0.15), 0.016, 0.026))) * held
      : base + 0.004 * held;
    const x = s.x + i * s.dx,
      z = s.z;
    // Keep the underside on its support. Round off the ends and
    // let the sides bulge slightly between the compression bands.
    const band = Math.abs(Math.abs(x) - 0.15);
    const taper = pad
      ? 0.88 +
        0.085 * ease(i, 0, 4) * ease(n - i, 0, 4) +
        0.022 * Math.cos(59 * x + z * 7) -
        0.18 * (1 - ease(band, 0.012, 0.04))
      : 1;
    for (let k = 0; k < count; k++) {
      const [u, t] = (pad ? bolster : outline)[k];
      const side = u * s.width * taper;
      pos.setXYZ(off + i * count + k, x, base + (y - base) * t, z - side);
    }
  }
}

// Each web is a sweep of one profile. Take the two tangents
// directly on this grid instead of accumulating three normals
// per triangle and normalising the same vertices a second time.
const across = new T.Vector3(),
  alongRow = new T.Vector3();
function normals(g, strip) {
  const { off, n } = strip,
    { position, normal } = g.attributes;
  for (let i = 0; i <= n; i++) {
    const row = off + i * count;
    const f = i === n ? row : row + count,
      b = i === 0 ? row : row - count;
    for (let k = 0; k < count; k++) {
      const left = row + ((k + count - 1) % count),
        right = row + ((k + 1) % count);
      across.fromBufferAttribute(position, right).sub(pt.fromBufferAttribute(position, left));
      alongRow.fromBufferAttribute(position, f + k).sub(pt.fromBufferAttribute(position, b + k));
      alongRow.cross(across).normalize();
      normal.setXYZ(row + k, alongRow.x, alongRow.y, alongRow.z);
    }
  }
}

export function fitBraces(P, patch) {
  const { held, slung } = P;
  if (!patch || held <= 0) {
    if (P.braces) P.braces.mesh.visible = false;
    return;
  }
  if (!P.braces) {
    P.braces = braceMesh();
    P.obj.add(P.braces.mesh);
  }
  const { mesh, strips } = P.braces;
  mesh.visible = true;
  patch.read(frame.copy(P.obj.matrixWorld).invert());
  for (const s of strips) {
    if (s.kind === 'sling') over(mesh.geometry, s, patch, slung);
    else bend(mesh.geometry, s, patch, held);
    normals(mesh.geometry, s);
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.normal.needsUpdate = true;
  mesh.updateMatrixWorld(true);
}
