// A real recess in the visible skin. Keep a closed back at the lights:
// the rooms are not traversable and this must not open a sight line.
// Collect cuts until all the masonry (including later infill) exists.
// The new stonework goes in a separate accumulator until after clipping.
const openings = new WeakMap();

export function aperture(G, origin, normal, y, outline, depth, front) {
  let holes = openings.get(G);
  if (!holes) {
    holes = { batch: new G.constructor('window'), cuts: [] };
    openings.set(G, holes);
  }
  const [x, z] = origin,
    [nx, nz] = normal;
  const world = (u, v, w) => [x + nz * u + nx * w, y + v, z - nx * u + nz * w];
  // Positive distances lie inside the pocket. First separate the long
  // horizontal courses, then the jambs and finally the arch segments.
  const planes = [];
  const plane = (a, b, c, d) => {
    const i = a * nz + c * nx,
      k = -a * nx + c * nz;
    planes.push([i, b, k, d - x * i - y * b - z * k]);
  };
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < outline.length; i++) {
    const [u, v] = outline[i],
      [r, s] = outline[(i + 1) % outline.length];
    const len = Math.hypot(r - u, s - v);
    if (len < 1e-7) continue;
    const a = (v - s) / len,
      b = (r - u) / len;
    // Cut several mm into the surround. Neither a strip of wall nor
    // a through-gap should appear between the stones at grazing angles.
    plane(a, b, 0, 0.008 - u * a - v * b);
    for (const w of [-depth, front]) {
      const p = world(u, v, w);
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k] - 0.02);
        hi[k] = Math.max(hi[k], p[k] + 0.02);
      }
    }
  }
  plane(0, 0, 1, depth);
  plane(0, 0, -1, front);
  holes.cuts.push({ lo, hi, planes });
  return holes.batch;
}

const distance = (n, p) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] + n[3];

function subtract(poly, planes, pieces) {
  // Disjoint even at a single face? Leave the original triangle intact.
  for (const n of planes) {
    if (!poly.some((p) => distance(n, p) > 1e-7)) {
      pieces.push(poly);
      return;
    }
  }
  for (const n of planes) {
    const kept = [],
      cut = [];
    let a = poly[poly.length - 1],
      u = distance(n, a);
    for (const b of poly) {
      const v = distance(n, b);
      if ((u < 0 && v > 0) || (v < 0 && u > 0)) {
        const t = u / (u - v);
        const p = a.map((q, k) => q + t * (b[k] - q));
        kept.push(p);
        cut.push(p);
      }
      if (v <= 0) kept.push(b);
      if (v >= 0) cut.push(b);
      a = b;
      u = v;
    }
    if (kept.length > 2) pieces.push(kept);
    if (cut.length < 3) break;
    poly = cut;
  }
}

function cutPart(src, cuts) {
  const { pos, uv, tone } = src;
  const out = { pos: [], uv: [], tone: [] };
  // Work on convex polygons until the last opening. Triangulating each
  // intermediate piece repeatedly subdivides the whole length of the wall.
  for (let i = 0; i < pos.length; i += 9) {
    const l = i / 3;
    let faces;
    const x0 = Math.min(pos[i], pos[i + 3], pos[i + 6]),
      x1 = Math.max(pos[i], pos[i + 3], pos[i + 6]);
    const y0 = Math.min(pos[i + 1], pos[i + 4], pos[i + 7]),
      y1 = Math.max(pos[i + 1], pos[i + 4], pos[i + 7]);
    const z0 = Math.min(pos[i + 2], pos[i + 5], pos[i + 8]),
      z1 = Math.max(pos[i + 2], pos[i + 5], pos[i + 8]);
    for (const { lo, hi, planes } of cuts) {
      if (x1 < lo[0] || x0 > hi[0] || z1 < lo[2] || z0 > hi[2] || y1 < lo[1] || y0 > hi[1]) continue;
      if (!faces)
        faces = [[0, 1, 2].map((k) => [pos[i + k * 3], pos[i + k * 3 + 1], pos[i + k * 3 + 2], tone[l + k], ...(uv[l + k] || [])])];
      const next = [];
      for (const poly of faces) subtract(poly, planes, next);
      faces = next;
      if (!faces.length) break;
    }
    if (!faces) {
      for (let k = 0; k < 9; k++) out.pos.push(pos[i + k]);
      for (let k = l; k < l + 3; k++) {
        out.uv.push(uv[k]);
        out.tone.push(tone[k]);
      }
      continue;
    }
    for (const poly of faces)
      for (let k = 1; k + 1 < poly.length; k++) {
        const [a, b, c] = [poly[0], poly[k], poly[k + 1]];
        const x = b[0] - a[0],
          y = b[1] - a[1],
          z = b[2] - a[2],
          u = c[0] - a[0],
          v = c[1] - a[1],
          w = c[2] - a[2];
        if (Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) < 1e-8) continue;
        for (const p of [a, b, c]) {
          out.pos.push(p[0], p[1], p[2]);
          out.tone.push(p[3]);
          out.uv.push(p.length > 4 ? [p[4], p[5]] : null);
        }
      }
  }
  return out;
}

// In the keep, the rear gable and roof continue into the adjoining
// drum. Trim only their buried portions before fitting the interior.
// The tangent polygon is inset within the outer skin on every side.
export function clearGallery(G, x, z, r, floor, ceiling) {
  const lo = [x - r, floor, z - r],
    hi = [x + r, ceiling, z + r];
  const planes = [
    [0, 1, 0, -floor],
    [0, -1, 0, ceiling],
  ];
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const a = (Math.PI * 2 * i) / steps,
      u = Math.cos(a),
      v = Math.sin(a);
    planes.push([u, 0, v, r * Math.cos(Math.PI / steps) - u * x - v * z]);
  }
  for (const mat of ['ashlar', 'slate']) {
    const part = G.parts.get(mat);
    if (part) G.parts.set(mat, cutPart(part, [{ lo, hi, planes }]));
  }
}

export function windowParts(G) {
  const job = openings.get(G);
  if (!job) return G.parts;
  const parts = new Map(G.parts);
  for (const [key, value] of G.parts) {
    if (/^(ashlar|rubble|field|dressed|timber|boards|oak|plaster|planks|slate|daub)$/.test(key))
      parts.set(key, cutPart(value, job.cuts));
  }
  for (const [key, add] of job.batch.parts) {
    const orig = parts.get(key);
    parts.set(
      key,
      orig
        ? {
            pos: orig.pos.concat(add.pos),
            uv: orig.uv.concat(add.uv),
            tone: orig.tone.concat(add.tone),
          }
        : { ...add }
    );
    if (key === 'iron' || key === 'dressed') {
      const p = parts.get(key);
      p.coatFrom = orig?.tone.length || 0;
      p.damp = add.damp;
    }
  }
  // Keep the glazing with the ironwork that carries it. Use a second
  // material group, so the measured object (including its name, order
  // and exact triangle buffer) remains the original structure.
  if (parts.has('leaded') && parts.has('iron')) {
    const a = parts.get('iron'),
      b = parts.get('leaded');
    parts.set('iron', {
      ...a,
      pos: a.pos.concat(b.pos),
      uv: a.uv.concat(b.uv),
      tone: a.tone.concat(b.tone),
      glassFrom: a.tone.length,
    });
    parts.delete('leaded');
  }
  return parts;
}
