/**
 * Back-face / see-through detector, the pure rules (no three.js, no DOM): shared by the in-game side
 * (tools/art/faces-page.mjs), the CLI (tools/art/faces.mjs) and the unit test (tests/unit/faces.test.mjs).
 * User: "look at scenery from multiple angles and check there are no missing surfaces or we see triangles from the back
 * and see through objects".
 *
 * The orientation pass writes one RGBA8 pixel per fragment: R = the face class, G·B·A = a 24-bit draw id (one per mesh ×
 * material). Face classes:
 *   0  nothing drawn (the clear colour: a void candidate)
 *   1  a front face
 *   2  a BACK face of a single-sided (FrontSide) material nearer than every front face there: the player sees a triangle
 *      from behind / through a surface (missing front surface, inverted winding, open mesh, missing cap) — a fault
 *   3  a back face of a DoubleSide material (leaf cards, cloth, flags, wire …): allowed by design
 *   4  a face of a BackSide material (drawn from behind by design: inverted hulls, domes): allowed
 * @module tools/art/faces-core
 */

export const FACE = Object.freeze({ VOID: 0, FRONT: 1, FAULT: 2, DOUBLE: 3, BACKSIDE: 4 });

/** Draw id → the 3 bytes the shader writes in G, B, A (0..255 each). */
export const idBytes = (id) => [(id >> 16) & 255, (id >> 8) & 255, id & 255];

/**
 * Decode an RGBA8 read-back (bottom-up rows, as gl.readPixels returns it) into top-down class and id arrays.
 * @returns {{cls: Uint8Array, id: Uint32Array, counts: number[]}} counts[c] = pixels of class c
 */
export function decodeFaces(u8, w, h, out = {}) {
  const N = w * h;
  const cls = out.cls && out.cls.length === N ? out.cls : new Uint8Array(N);
  const id = out.id && out.id.length === N ? out.id : new Uint32Array(N);
  const counts = [0, 0, 0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4, dst = y * w;
    for (let x = 0; x < w; x++) {
      const s = src + x * 4, c = u8[s] > 5 ? 5 : u8[s];
      cls[dst + x] = c;
      id[dst + x] = (u8[s + 1] << 16) | (u8[s + 2] << 8) | u8[s + 3];
      counts[c]++;
    }
  }
  return { cls, id, counts };
}

/** Flip an RGBA8 read-back to top-down RGB (3 bytes per pixel). */
export function rgbTopDown(u8, w, h, out = new Uint8Array(w * h * 3)) {
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4, dst = y * w * 3;
    for (let x = 0; x < w; x++) { const s = src + x * 4, d = dst + x * 3; out[d] = u8[s]; out[d + 1] = u8[s + 1]; out[d + 2] = u8[s + 2]; }
  }
  return out;
}

/** Pixels where max-channel |a − b| > T (RGB top-down buffers) into `mask` (OR). @returns {number} newly set */
export function diffMask(a, b, T, mask) {
  let n = 0;
  for (let i = 0, p = 0; i < mask.length; i++, p += 3) {
    if (mask[i]) continue;
    const d = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]));
    if (d > T) { mask[i] = 1; n++; }
  }
  return n;
}

/** Pixels of an RGB buffer within `tol` of colour `c` ([r, g, b] 0..255) into `mask`. @returns {number} */
export function colourMask(rgb, c, tol, mask) {
  let n = 0;
  for (let i = 0, p = 0; i < mask.length; i++, p += 3) {
    if (Math.abs(rgb[p] - c[0]) <= tol && Math.abs(rgb[p + 1] - c[1]) <= tol && Math.abs(rgb[p + 2] - c[2]) <= tol) { mask[i] = 1; n++; }
  }
  return n;
}

/** Square dilation of a 0/1 mask by r pixels (separable max). */
export function dilate(mask, w, h, r) {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let run = -1e9;
    for (let x = 0; x < w; x++) { if (mask[row + x]) run = x; if (x - run <= r) tmp[row + x] = 1; }
    run = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (mask[row + x]) run = x; if (run - x <= r) tmp[row + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let run = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) run = y; if (y - run <= r) out[y * w + x] = 1; }
    run = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) run = y; if (run - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

/**
 * Clusters of a 0/1 mask: pixels closer than 2·grow + 1 px (Chebyshev) are linked (the components of the mask grown by
 * `grow` px, so a speckle of one defect is one cluster), each listing the mask's own pixels. Sparse: costs a scan of the
 * mask plus the set pixels' neighbourhoods. Clusters under `minPx` pixels are dropped.
 * @returns {{pixels:number[], n:number, x0:number, y0:number, x1:number, y1:number, cx:number, cy:number}[]} largest first
 */
export function clusters(mask, w, h, o = {}) {
  const grow = o.grow ?? 1, minPx = o.minPx ?? 4, R = 2 * grow + 1;
  const set = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) set.push(i);
  if (!set.length) return [];
  const lab = new Map();
  const out = [];
  const stack = [];
  for (const s of set) {
    if (lab.has(s)) continue;
    const c = { pixels: [], n: 0, x0: w, y0: h, x1: -1, y1: -1, cx: 0, cy: 0 };
    const L = out.length;
    lab.set(s, L); stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      c.pixels.push(i); c.n++; c.cx += x; c.cy += y;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) {
        for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) {
          const j = yy * w + xx;
          if (mask[j] && !lab.has(j)) { lab.set(j, L); stack.push(j); }
        }
      }
    }
    out.push(c);
  }
  const kept = out.filter((c) => c.n >= minPx);
  for (const c of kept) { c.cx /= c.n; c.cy /= c.n; }
  return kept.sort((p, q) => q.n - p.n);
}

/** Union pixel rectangle of clusters grown by `m` px, clipped to the view: [x0, y0, x1, y1] (inclusive) or null. */
export function unionRect(cs, w, h, m = 4) {
  if (!cs.length) return null;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const c of cs) { x0 = Math.min(x0, c.x0); y0 = Math.min(y0, c.y0); x1 = Math.max(x1, c.x1); y1 = Math.max(y1, c.y1); }
  return [Math.max(0, x0 - m), Math.max(0, y0 - m), Math.min(w - 1, x1 + m), Math.min(h - 1, y1 + m)];
}

/** Pixel of a cluster nearest its centroid among those with id `id` (or any). */
export function representative(c, w, ids = null, id = null) {
  let best = c.pixels[0], bd = Infinity;
  for (const i of c.pixels) {
    if (ids && id != null && ids[i] !== id) continue;
    const x = i % w, y = (i - x) / w, d = (x - c.cx) ** 2 + (y - c.cy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Ids under a cluster's pixels, most frequent first: [[id, px], …]. */
export function idsOf(c, ids, top = 4) {
  const m = new Map();
  for (const i of c.pixels) m.set(ids[i], (m.get(ids[i]) || 0) + 1);
  return [...m.entries()].sort((p, q) => q[1] - p[1]).slice(0, top);
}

/** Share of a cluster's pixels set in `mask` (minus `except`). */
export function overlap(c, mask, except = null) {
  let n = 0, d = 0;
  for (const i of c.pixels) { if (except && except[i]) continue; d++; if (mask[i]) n++; }
  return d ? n / d : 0;
}

/**
 * Source of a drawn mesh, from its scene path and the userData tags met on the way down: the GLB library asset, the
 * building / vehicle library entry, the kit dressing builder, else the first meaningful path segment.
 * @param {string} path  scene path ('props/prop:hut:sbox/fit/(-)/building:guard_hut_b_snow:sbox/…')
 * @param {object} tags  {libraryAsset?, building?, library?}
 * @returns {{kind:string, name:string, key:string}}
 */
export function sourceOf(path, tags = {}) {
  const seg = path.split('/');
  if (tags.libraryAsset) return { kind: 'library', name: tags.libraryAsset, key: `library:${tags.libraryAsset}` };
  if (tags.building) return { kind: 'library', name: tags.building, key: `library:${tags.building}` };
  if (tags.library) return { kind: 'vehicle', name: tags.library, key: `vehicle:${tags.library}` };
  const dress = seg.find((s) => /^dressing:/.test(s));
  if (dress) { const n = dress.replace(/^dressing:/, ''); return { kind: 'dressing', name: n, key: `dressing:${n}` }; }
  const veh = seg.find((s) => /^(static-)?vehicle:/.test(s));
  if (veh) { const n = veh.replace(/^(static-)?vehicle:/, ''); return { kind: 'vehicle', name: n, key: `vehicle:${n}` }; }
  if (/^terrain:ground/.test(seg[0])) {
    const sub = seg[1] || 'terrain';
    return { kind: 'terrain', name: sub.replace(/:chunk.*$/, ''), key: `terrain:${sub.replace(/:chunk.*$/, '')}` };
  }
  const named = seg.find((s) => s && !/^(props|scenery|\(-\)|fit|lod\d*|mesh_\d+|group|root|Scene)$/i.test(s)) || seg[0] || '?';
  const base = named.replace(/[:_-]?\d+$/, '').replace(/#\d+$/, '');
  return { kind: 'scene', name: base, key: `scene:${base}` };
}

/** Distance between two [x, y, z] points. */
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Merge per-view clusters into defects: same draw item (mesh path + instance + material) and world points within `r`
 * metres. Each cluster: {key, point:[x,y,z]|null, px, visible, view:{pitch,yaw,zoom,target}, …}.
 * @returns {object[]} defects {key, point, views, maxPx, sumPx, best, visibleViews, yaws:Set→[], pitches, zooms, …}
 */
export function mergeDefects(list, r = 2) {
  const byKey = new Map();
  for (const c of list) {
    let arr = byKey.get(c.key);
    if (!arr) byKey.set(c.key, (arr = []));
    const p = c.point;
    let d = p ? arr.find((x) => x.point && dist(x.point, p) <= r) : arr.find((x) => !x.point);
    if (!d) {
      d = { key: c.key, id: c.id ?? null, info: c.info, point: p ? [...p] : null, box: c.box ?? null, views: 0, maxPx: 0, sumPx: 0, visibleViews: 0, maxVisible: 0, best: null, yaws: new Set(), pitches: new Set(), zooms: new Set(), normalDot: c.normalDot ?? null, pts: [] };
      arr.push(d);
    }
    d.views++; d.sumPx += c.px;
    if (c.box && (!d.box || c.box.size > d.box.size)) d.box = c.box;
    if (c.visible >= 0.25) d.visibleViews++;
    d.maxVisible = Math.max(d.maxVisible, c.visible ?? 0);
    d.yaws.add(c.view.yaw); d.pitches.add(c.view.pitch); d.zooms.add(c.view.zoom);
    if (p && d.pts.length < 24) d.pts.push(p);
    // the best view: the most pixels the player sees changed (visible share × pixels), at the default pitch first
    const score = c.px * (0.25 + (c.visible ?? 0)) * (c.view.pitch === 40 ? 1.2 : 1);
    if (!d.best || score > d.best.score) d.best = { ...c.view, px: c.px, visible: c.visible, score, rep: c.rep, normalDot: c.normalDot ?? null };
    if (c.px > d.maxPx) d.maxPx = c.px;
  }
  const out = [];
  for (const arr of byKey.values()) for (const d of arr) {
    if (d.pts.length) { // centroid of the sightings
      const s = [0, 0, 0];
      for (const q of d.pts) { s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; }
      d.point = s.map((v) => Math.round((v / d.pts.length) * 100) / 100);
    }
    d.yaws = [...d.yaws].sort((a, b) => a - b); d.pitches = [...d.pitches].sort((a, b) => a - b); d.zooms = [...d.zooms].sort((a, b) => a - b);
    out.push(d);
  }
  return out.sort((p, q) => q.sumPx - p.sumPx);
}

/**
 * Group defects by source + material (one row per cause candidate): counts, pixels, examples.
 * @returns {object[]} {source, mat, kind, defects, sumPx, maxPx, visible, meshes:[], examples:[defect…]}
 */
export function groupDefects(defects) {
  const g = new Map();
  for (const d of defects) {
    const k = `${d.info.source.key}|${d.info.mat}`;
    let e = g.get(k);
    if (!e) g.set(k, (e = { source: d.info.source.key, mat: d.info.mat, kind: d.kind, defects: 0, sumPx: 0, maxPx: 0, visible: 0, meshes: new Set(), examples: [] }));
    e.defects++; e.sumPx += d.sumPx; e.maxPx = Math.max(e.maxPx, d.maxPx);
    if (d.visibleViews) e.visible++;
    e.meshes.add(d.info.mesh);
    if (e.examples.length < 3) e.examples.push(d);
  }
  return [...g.values()].map((e) => ({ ...e, meshes: [...e.meshes].slice(0, 8) })).sort((p, q) => q.sumPx - p.sumPx);
}

/**
 * View targets covering a W×D map (plus `margin` m) at a zoom, yaw and pitch: a screen-aligned grid with `overlap`
 * of each footprint shared with its neighbour. Orthographic camera: the footprint is vpW/ppm wide and
 * vpH/ppm/sin(pitch) deep on the ground.
 * @returns {[number, number][]}
 */
export function viewGrid({ W, D, vpW, vpH, ppm, yawDeg, pitchDeg, overlap = 0.1, margin = 0 }) {
  const a = (yawDeg * Math.PI) / 180, pitch = (pitchDeg * Math.PI) / 180;
  const fw = vpW / ppm, fd = vpH / ppm / Math.sin(pitch);
  const r = [Math.cos(a), -Math.sin(a)], u = [-Math.sin(a), -Math.cos(a)];
  const corners = [[-margin, -margin], [W + margin, -margin], [-margin, D + margin], [W + margin, D + margin]];
  const pr = corners.map(([x, z]) => x * r[0] + z * r[1]), pu = corners.map(([x, z]) => x * u[0] + z * u[1]);
  const out = [];
  const sx = fw * (1 - overlap), sz = fd * (1 - overlap);
  const r0 = Math.min(...pr), r1 = Math.max(...pr), u0 = Math.min(...pu), u1 = Math.max(...pu);
  const nx = Math.max(1, Math.ceil((r1 - r0 - fw) / sx) + 1), nz = Math.max(1, Math.ceil((u1 - u0 - fd) / sz) + 1);
  for (let i = 0; i < nx; i++) {
    const ci = nx === 1 ? (r0 + r1) / 2 : r0 + fw / 2 + i * ((r1 - r0 - fw) / (nx - 1));
    for (let j = 0; j < nz; j++) {
      const cj = nz === 1 ? (u0 + u1) / 2 : u0 + fd / 2 + j * ((u1 - u0 - fd) / (nz - 1));
      const x = ci * r[0] + cj * u[0], z = ci * r[1] + cj * u[1];
      // keep a view whose footprint can reach the map: its centre within the footprint's half diagonal of the map
      // rectangle (a turned footprint reaches a corner from outside the map's x / z range)
      const dx = Math.max(-margin - x, 0, x - W - margin), dz = Math.max(-margin - z, 0, z - D - margin);
      if (Math.hypot(dx, dz) > Math.hypot(fw, fd) / 2) continue;
      out.push([Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
    }
  }
  return out;
}

/**
 * Insert the class / id output at the end of a fragment shader's main(): `uniform vec4 facesId;` just before main (after
 * any precision statement of a raw shader) and `<out> = vec4(rCode / 255, facesId.yzw)` before main's closing brace,
 * <out> = the shader's declared `out vec4` (GLSL 3 materials) else gl_FragColor (three maps it). null when the source
 * has no recognisable main().
 */
export function patchFrag(src, rCode) {
  const m = /\bout\s+(?:highp\s+|mediump\s+|lowp\s+)?vec4\s+(\w+)\s*;/.exec(src);
  const out = m ? m[1] : 'gl_FragColor';
  const mi = src.search(/void\s+main\s*\(/);
  const end = src.lastIndexOf('}');
  if (mi < 0 || end < mi) return null;
  return `${src.slice(0, mi)}uniform vec4 facesId;\n${src.slice(mi, end)}\n\t${out} = vec4((${rCode}) / 255.0, facesId.yzw);\n${src.slice(end)}`;
}
