// Fit one blink to each open eye, in millimetres in the head's bind
// pose. Displacements share the existing signed byte with the skin
// sculpt. Only the sparse result survives the first close-up. A later
// approach to the same template reuses it without keeping meshes alive.
import { MathUtils } from 'three';

const { abs, round, floor, ceil, min, max } = Math;
const { smoothstep } = MathUtils;
export const lidLine = -2.12, overlap = 0.18, cornerRise = 0.022;
export const lidSlope = -.11;
// The upper lid rides in front of the lower rim. Close on an oblique
// plane in this frame so the crease wraps around the eye in projection.
export const foldHeight = (x, y, z) => lidLine + cornerRise * x - overlap * (z - lidSlope * y);

function aperture() {
  return Array.from({ length: 65 }, (_, i) => {
    const x = i / 2 - 16;
    return { mid: -1.65 - .004 * x * x, front: .8 - .041 * x * x, top: 17, bottom: -17 };
  });
}

// Measure the opening every half millimetre. Only use the front lips
// of the eyelids. The inner wall curves back around the eyeball.
function edge(samples, a, b) {
  if (a.x >= b.x) return;
  const u = a.x * 2 + 32, v = b.x * 2 + 32;
  for (let k = max(0, ceil(u)); k <= min(64, floor(v)); ++k) {
    const s = samples[k], t = (k - u) / (v - u);
    if (a.z + (b.z - a.z) * t < s.front) continue;
    const y = a.y + (b.y - a.y) * t;
    if (y >= s.mid) s.top = min(s.top, y);
    else s.bottom = max(s.bottom, y);
  }
}

function place(samples, p) {
  const j = round(p.x * 2 + 32);
  const shut = foldHeight(p.x, p.y, p.z);
  p.unit = (shut - p.y) / 127;
  if (j < 0 || j > 64 || abs(p.y0) >= 18 || p.zz <= -11) return;
  let gap = 0, mid = 0;
  for (let i = -2; i <= 2; ++i) {
    const s = samples[max(0, min(64, j + i))], w = (3 - abs(i)) / 9;
    const span = s.top - s.bottom;
    gap += (span > 12 ? 0 : span) * w;
    mid += (span > 12 ? s.mid : .5 * (s.top + s.bottom)) * w;
  }
  const depth = p.z - samples[j].front;
  const outside = max(0, abs(p.y - mid) - gap * .5);
  const fade = smoothstep(depth, -6, -.5) * (1 - smoothstep(abs(p.x), 13, 16)) *
    (1 - smoothstep(outside, 1.8, 8));
  // Upper lid takes 71% of the travel. A fraction of a millimetre of
  // overlap in projection seals the wet rim. The upper rides forward.
  const reach = gap + 2.3 * smoothstep(gap, 0, 1);
  const extra = p.y > shut ? .71 : 1 - .71;
  const travel = min(1, reach * extra / max(.03, abs(p.y - shut)));
  p.d = min(127, round(travel * fade * 127));
  p.flex = p.d ? .13 + smoothstep(outside, 0, 1.8) : 0;
}

// All vertices travel parallel to (0, 1, lidSlope). Projected triangle
// area is therefore affine in their three shifts. Keep its sign even
// on narrow folds and leave room for half a byte of rounding per corner.
function limit(a, b, c, limits) {
  if (!(a.d || b.d || c.d)) return;
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
  const u = c.x - a.x, v = c.y - a.y, w = c.z - a.z;
  const i = y * w - z * v, j = z * u - x * w, k = x * v - y * u;
  const area = i * i + j * j + k * k;
  if (area < .0005) return;
  const m = w * i - u * k + lidSlope * (u * j - v * i);
  const l = k * x - i * z + lidSlope * (i * y - j * x);
  const p = (-m - l) * a.unit, q = m * b.unit, r = l * c.unit;
  const n = a.flex * p * p + b.flex * q * q + c.flex * r * r;
  if (!(n > 1e-12)) return;
  const reserve = min(.72 * area, .5 * (abs(p) + abs(q) + abs(r)));
  limits.push({ a, b, c, d: a, p, q, r, s: 0, n, floor: reserve - .92 * area, strict: -.98 * area });
}

// A lid sweeps parallel to a single vector, so the projection onto
// (x, z - lidSlope * y) is stationary. Preserve depth order wherever
// two non-neighbouring triangles overlap in that projection.
function separate(limits, a, b, c, d, i, j, k, l) {
  const gap = a.y * i + b.y * j + c.y * k + d.y * l;
  if (abs(gap) < .00001) return;
  const sign = Math.sign(gap);
  const p = a.unit * i * sign, q = b.unit * j * sign, r = c.unit * k * sign, s = d.unit * l * sign;
  const reserve = min(.87 * abs(gap), .5 * (abs(p) + abs(q) + abs(r) + abs(s)));
  const floor = reserve - .95 * abs(gap);
  const worst = (min(0, p) + min(0, q) + min(0, r) + min(0, s)) * 127;
  if (worst > floor) return;
  const n = a.flex * p * p + b.flex * q * q + c.flex * r * r + d.flex * s * s;
  if (n > 1e-12) limits.push({ a, b, c, d, p, q, r, s, n, floor, strict: -.995 * abs(gap) });
}

export function avoid(points, triangles, limits, slope = lidSlope, pair = separate) {
  const vertices = [], lines = [], seen = new Set();
  const cells = .56;
  for (const p of points) {
    p.z0 = p.z - slope * p.y;
    p.u = floor((p.x + 24) * cells) + 48 * p.side;
    p.v = floor((p.z0 + 21) * cells);
    (vertices[p.u * 64 + p.v] ??= []).push(p);
  }
  // A pair of edges can share several grid squares. Each pair only
  // contributes once, even along the tessellated corners of the eye.
  function add(a, b) {
    const key = min(a.id, b.id) * points.length + max(a.id, b.id);
    if (seen.has(key)) return;
    seen.add(key);
    const x = b.x - a.x, z = b.z0 - a.z0;
    const lo = min(a.x, b.x), hi = max(a.x, b.x), near = min(a.z0, b.z0), far = max(a.z0, b.z0);
    const line = { a, b, x, z, lo, hi, near, far, seen: -1 };
    const right = max(a.u, b.u), top = max(a.v, b.v);
    for (let u = min(a.u, b.u); u <= right; ++u) {
      for (let v = min(a.v, b.v); v <= top; ++v) {
        const list = lines[u * 64 + v] ??= [];
        for (const other of list) {
          if (other.seen === key) continue;
          other.seen = key;
          if (hi < other.lo || lo > other.hi || near > other.far || far < other.near) continue;
          const c = other.a, d = other.b;
          if (a === c || a === d || b === c || b === d) continue;
          if (!(a.d || b.d || c.d || d.d)) continue;
          const h = other.x, w = other.z, det = x * w - h * z;
          if (abs(det) < 1e-7) continue;
          const i = ((c.x - a.x) * w - (c.z0 - a.z0) * h) / det;
          if (i < 0 || i > 1) continue;
          const j = ((c.x - a.x) * z - (c.z0 - a.z0) * x) / det;
          if (j >= 0 && j <= 1) pair(limits, a, b, c, d, 1 - i, i, j - 1, -j);
        }
        list.push(line);
      }
    }
  }
  for (let f = 0; f < triangles.length; f += 3) {
    const a = triangles[f], b = triangles[f + 1], c = triangles[f + 2];
    add(a, b); add(b, c); add(c, a);
    const x = b.x - a.x, z = b.z0 - a.z0, h = c.x - a.x, w = c.z0 - a.z0;
    const det = x * w - z * h;
    if (abs(det) < 1e-7) continue;
    const right = max(a.u, b.u, c.u), top = max(a.v, b.v, c.v);
    for (let u = min(a.u, b.u, c.u); u <= right; ++u) {
      for (let v = min(a.v, b.v, c.v); v <= top; ++v) {
        const list = vertices[u * 64 + v];
        if (!list) continue;
        for (const d of list) {
          if (d === a || d === b || d === c || !(a.d || b.d || c.d || d.d)) continue;
          const j = ((d.x - a.x) * w - (d.z0 - a.z0) * h) / det;
          if (j < 0 || j > 1) continue;
          const k = (x * (d.z0 - a.z0) - z * (d.x - a.x)) / det;
          if (k >= 0 && j + k <= 1) pair(limits, a, b, c, d, 1 - j - k, j, k, -1);
        }
      }
    }
  }
}

const safety = .15;

// Keep the vertex sculpt from turning narrow creases inside out after
// quantisation. Move one corner on the original triangle's inward normal.
export function stayOpen(a, b, c, sweep = false) {
  const x = b.x0 - a.x0, y = b.y0 - a.y0, z = b.zz - a.zz;
  const u = c.x0 - a.x0, v = c.y0 - a.y0, w = c.zz - a.zz;
  const i = y * w - z * v, j = z * u - x * w, k = x * v - y * u;
  const area = i * i + j * j + k * k;
  if (area < 1e-8) return false;
  let X = b.x - a.x, Y = b.y - a.y, Z = b.z - a.z;
  let U = c.x - a.x, V = c.y - a.y, W = c.z - a.z;
  let score = i * (Y * W - Z * V) + j * (Z * U - X * W) + k * (X * V - Y * U);
  let t = 1;
  if (sweep) {
    // Corners of a lip move in all three axes as the portrait fades
    // in. Check the interior minimum of the quadratic in blend weight.
    const mid = .5 * (i * (y*W-z*V + Y*w-Z*v) + j * (z*U-x*W + Z*u-X*w) + k * (x*V-y*U + X*v-Y*u));
    if (mid < min(score, area)) {
      t = (area - mid) / (area - 2*mid + score);
      score = area + (mid - area) * t;
      X = x + (X-x)*t; Y = y + (Y-y)*t; Z = z + (Z-z)*t;
      U = u + (U-u)*t; V = v + (V-v)*t; W = w + (W-w)*t;
    }
  }
  if (score >= safety * area) return false;
  const bx = V * k - W * j, by = W * i - U * k, bz = U * j - V * i;
  const cx = j * Z - k * Y, cy = k * X - i * Z, cz = i * Y - j * X;
  let winner, gain = 0, axis;
  function test(p, q, l, m) {
    if (abs(q) > abs(gain)) { winner = p; gain = q; axis = 'x'; }
    if (abs(l) > abs(gain)) { winner = p; gain = l; axis = 'y'; }
    if (abs(m) > abs(gain)) { winner = p; gain = m; axis = 'z'; }
  }
  test(a, -bx - cx, -by - cy, -bz - cz);
  test(b, bx, by, bz);
  test(c, cx, cy, cz);
  if (!winner) return false;
  const n = ceil((safety * area - score) * 12.7 / (t * abs(gain)));
  winner[axis] += min(6, n) * Math.sign(gain) / 12.7;
  winner.moved = true;
  return true;
}

const fitted = new WeakMap();

export function fitLids(source, id, delta) {
  const words = new Uint32Array(delta.array.buffer, delta.array.byteOffset, delta.count);
  const saved = fitted.get(source);
  if (saved && id === saved.id && delta.count === saved.count) {
    for (const packed of saved.blink) delta.array[4 * (packed >>> 7) + 3] = packed & 127;
    // The static sculpt writes XYZ only. Reapply the rare full words
    // for corrected creases after it has filled those three bytes.
    return {
      active: false,
      finish() {},
      save() {
        for (let i = 0; i < saved.repair.length; i += 2) {
          words[saved.repair[i]] = saved.repair[i + 1];
        }
      },
    };
  }
  const blink = [], repair = [];
  const eyes = [aperture(), aperture()], points = [], triangles = [];
  return {
    active: true,
    point(side, x0, y0, zz, dx, dy, dz) {
      const p = { id: points.length, side, x0, y0, zz, moved: false, x: x0 + dx, y: y0 + dy, z: zz + dz, d: 0, flex: 0, z0: 0, u: 0, v: 0 };
      points.push(p);
      return p;
    },
    bind(i, p) {
      if (p.moved) {
        const dir = p.side ? 1 : -1;
        delta.setXYZW(i, dir * (p.x - p.x0) * .1, (p.y - p.y0) * .1, (p.z - p.zz) * .1, p.d / 127);
        repair.push(i, words[i]);
        return;
      }
      if (!p.d) return;
      delta.array[4 * i + 3] = p.d;
      // High 25 bits store the vertex, low seven the closing fraction.
      blink.push((i << 7) | p.d);
    },
    save() {
      fitted.set(source, { id, count: delta.count, blink: Uint32Array.from(blink), repair: Uint32Array.from(repair) });
    },
    face(a, b, c) {
      const samples = eyes[a.side];
      edge(samples, a, b);
      edge(samples, b, c);
      edge(samples, c, a);
      triangles.push(a, b, c);
    },
    finish() {
      for (let pass = 0; pass < 4; ++pass) {
        let adjusted = false;
        for (let i = 0; i < triangles.length; i += 3) {
          if (stayOpen(triangles[i], triangles[i + 1], triangles[i + 2])) adjusted = true;
        }
        if (!adjusted) break;
      }
      for (const p of points) place(eyes[p.side], p);
      const limits = [];
      for (let i = 0; i < triangles.length; i += 3) {
        limit(triangles[i], triangles[i + 1], triangles[i + 2], limits);
      }
      avoid(points, triangles, limits);
      // Limit the continuous solve to nearby constraints. Test them all
      // again after quantization, including pairs that were far apart.
      const active = limits.filter(({ a, b, c, d, p, q, r, s, floor }) =>
        a.d * p + b.d * q + c.d * r + d.d * s < floor + .2);
      // A correction is divided across the touching vertices according
      // to flexibility. The free rim moves less than the surrounding fold.
      for (let pass = 0; pass < 10; ++pass) {
        let adjusted = false;
        for (const { a, b, c, d, p, q, r, s, n, floor } of active) {
          const step = (floor - a.d * p - b.d * q - c.d * r - d.d * s) / n;
          if (step <= 0) continue;
          a.d = min(127, max(0, a.d + step * p * a.flex));
          b.d = min(127, max(0, b.d + step * q * b.flex));
          c.d = min(127, max(0, c.d + step * r * c.flex));
          if (s) d.d = min(127, max(0, d.d + step * s * d.flex));
          adjusted ||= step * max(abs(p), abs(q), abs(r), abs(s)) > .001;
        }
        if (!adjusted) break;
      }
      for (const p of points) p.d = round(p.d);
      // Quantizing an almost closed seam can use up the last fraction
      // of a millimetre of clearance. Release an integer number of
      // clicks at the most effective vertex. Each pass only relaxes.
      for (let pass = 0; pass < 96; ++pass) {
        let adjusted = false;
        for (const { a, b, c, d, p, q, r, s, strict } of limits) {
          const gap = strict - a.d * p - b.d * q - c.d * r - d.d * s;
          if (gap < 0) continue;
          let v, gain = 0;
          if (a.d && p < gain) { v = a; gain = p; }
          if (b.d && q < gain) { v = b; gain = q; }
          if (c.d && r < gain) { v = c; gain = r; }
          if (d.d && s < gain) { v = d; gain = s; }
          if (v) {
            v.d = max(0, v.d - ceil(-gap / gain));
            adjusted = true;
          }
        }
        if (!adjusted) break;
      }
    },
  };
}
