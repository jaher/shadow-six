/**
 * Dressed counterscarps. Look along the circuit in (x,z) so that
 * (-dz,dx) points INTO the ditch. This convention is independent of the
 * keep centre, including the re-entrant corners by the west ward.
 */
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function normal(a, b) {
  const l = len(a, b);
  return [(a[1] - b[1]) / l, (b[0] - a[0]) / l];
}

// One common section at a bend. Its projection onto *both* normals
// is one metre, so both the heel and the submerged toe actually meet.
function sections(points, closed) {
  const n = points.length;
  return points.map(([x, z], i) => {
    const p = points[(i + n - 1) % n],
      q = points[(i + 1) % n],
      a = points[i];
    const u = i || closed ? normal(p, a) : normal(a, q);
    const v = i < n - 1 || closed ? normal(a, q) : u;
    const k = 1 / (1 + u[0] * v[0] + u[1] * v[1]);
    return [x, z, (u[0] + v[0]) * k, (u[1] + v[1]) * k];
  });
}

function span(A, B) {
  const L = len(A, B);
  const x = (B[0] - A[0]) / L,
    z = (B[1] - A[1]) / L;
  const m = Math.min(0.72, L * 0.5);
  // Only the two corner stones take a mitre. Interpolating the end
  // normals through an entire run would skew every intervening joint.
  function at(u, w, y) {
    const a = Math.max(0, 1 - u / m),
      b = Math.max(0, 1 - (L - u) / m);
    return [
      A[0] + x * u + w * (a * A[2] + b * B[2] - (1 - a - b) * z),
      y,
      A[1] + z * u + w * (a * A[3] + b * B[3] + (1 - a - b) * x),
    ];
  }
  return { L, at, m };
}

// Clip the coping against the real bridge plan, including the two
// mitres. The counter-scarp runs on *under* the timber at each bearing.
function bearings(F, bridges) {
  const cuts = [];
  for (const b of bridges) {
    const c = Math.cos(b.rot),
      s = Math.sin(b.rot);
    let lo = Infinity,
      hi = -Infinity;
    for (const w of [-0.44, 0, 0.1]) {
      for (const [a, t] of [
        [0, F.m],
        [F.m, F.L - F.m],
        [F.L - F.m, F.L],
      ]) {
        if (t - a < 1e-5) continue;
        const [x, , z] = F.at(a, w, 0),
          [X, , Z] = F.at(t, w, 0);
        let p = 0,
          q = 1;
        for (const [dx, dz, r] of [
          [c, s, b.w / 2 + 1.4],
          [-s, c, b.d / 2 + 0.08],
        ]) {
          const x0 = (x - b.x) * dx + (z - b.z) * dz;
          const v = (X - x) * dx + (Z - z) * dz;
          if (Math.abs(v) < 1e-7) {
            if (Math.abs(x0) > r) q = -1;
            continue;
          }
          const u = (-r - x0) / v,
            e = (r - x0) / v;
          p = Math.max(p, Math.min(u, e));
          q = Math.min(q, Math.max(u, e));
        }
        if (q > p) {
          lo = Math.min(lo, a + p * (t - a));
          hi = Math.max(hi, a + q * (t - a));
        }
      }
    }
    if (hi > lo) cuts.push([lo < 0.18 ? 0 : lo, hi > F.L - 0.18 ? F.L : hi]);
  }
  return cuts.sort((a, b) => a[0] - b[0]);
}

// Use the same granular stone and roughness response as the gate
// reveals. Leave other geometry in a shared fort batch uncoated.
function mark(G, mat) {
  const a = G.parts.get(mat);
  return a?.tone.length ?? 0;
}
function watermark(G, mat, from) {
  const a = G.parts.get(mat);
  if (!a || a.tone.length === from) return;
  a.coatFrom ??= from;
  a.waterlineFrom ??= from;
  a.damp ??= [];
  for (let i = from * 3; i < a.pos.length; i += 3) {
    const x = a.pos[i],
      y = a.pos[i + 1],
      z = a.pos[i + 2];
    const stain = 0.028 * Math.sin(x * 3.3 + z * 1.4) + 0.018 * Math.sin(z * 4.3 - x * 0.76);
    a.damp.push(Math.round(255 * Math.min(1, Math.max(0, (0.105 + stain - y) * 5.4))));
  }
}

// One skin from bed to coping, with a recessed joint between stones.
// No paired end faces inside the run. At a bridge only the head is
// lowered. The facing, including its wet band, continues below the span.
export function moatBank(
  G,
  points,
  { closed = true, ground = () => 0, bridges = [], face = 'rubble', cap = 'dressed', bed = -1.7, seat = -0.1 } = {}
) {
  const dirs = sections(points, closed);
  const runs = [];
  for (let i = 1; i <= dirs.length - (closed ? 0 : 1); i++) {
    const F = span(dirs[i - 1], dirs[i % dirs.length]);
    runs.push({ ...F, cuts: bearings(F, bridges) });
  }
  const faceStart = mark(G, face),
    capStart = mark(G, cap);
  let origin = 0;
  for (const [index, F] of runs.entries()) {
    const { L, at, cuts } = F;
    const prev = runs[index - 1] || (closed && runs.at(-1));
    const next = runs[index + 1] || (closed && runs[0]);
    const underStart = prev && prev.cuts.at(-1)?.[1] === prev.L;
    const underEnd = next && next.cuts[0]?.[0] === 0;

    // U follows the circuit in metres. V is measured round each
    // profile, including the bevel. This also covers diagonal runs.
    function section(u, h, lip, edge) {
      const profile = [
        [-0.44, bed],
        [0.25, bed],
        [0.145, -0.27],
        [lip, -0.208],
        [lip, h - edge],
        [lip - edge, h],
        [-0.411, h + 0.004],
        [-0.44, h - 0.021],
      ];
      const v = [0];
      for (let j = 1; j <= profile.length; j++)
        v.push(v[j - 1] + len(profile[j - 1], profile[j % profile.length]));
      return { p: profile.map(([w, y]) => at(u, w, y)), uv: v.map((t) => [origin + u, t]) };
    }
    function mortar(u) {
      const socket = (u === 0 && underStart) || (u === L && underEnd) || cuts.some(([a, b]) => u >= a && u <= b);
      const [x, , z] = at(u, -0.3, 0);
      const h = socket ? seat - 0.005 : 0.041 + Math.min(0.09, Math.max(0, ground(x, z)));
      return section(u, h, 0.045, 0.014);
    }
    function join(a, b, tone, mat) {
      const shade = [0.52, 0.93, 0.85, 0.83, 1.05, 1, 0.72, 0.62];
      for (let i = 0; i < a.p.length; i++) {
        const j = (i + 1) % a.p.length;
        G.quadUV(
          i < 3 ? face : mat,
          a.p[i],
          b.p[i],
          b.p[j],
          a.p[j],
          [a.uv[i], b.uv[i], b.uv[i + 1], a.uv[i + 1]],
          tone * shade[i]
        );
      }
    }
    function end(a, reverse) {
      const v = reverse ? a.p.slice().reverse() : a.p;
      // Fan from inside, clear of the slight recess above the footing.
      const c = at(reverse ? L : 0, -0.2, -0.22);
      for (let i = 0; i < v.length; i++) G.tri(face, c, v[i], v[(i + 1) % v.length], 0.72);
    }
    let last = mortar(0),
      u = 0;
    if (!prev) end(last, false);
    function course(stop, low) {
      const distance = stop - u;
      if (distance < 1e-6) return;
      if (low) {
        const q = mortar(stop);
        join(last, q, 0.86, face);
        last = q;
        u = stop;
        return;
      }
      const n = Math.max(1, Math.round(distance / 0.94));
      const weights = Array.from({ length: n }, () => 0.71 + 0.58 * G.R());
      const pitch = distance / weights.reduce((a, b) => a + b);
      for (let k = 0; k < n; k++) {
        const v = k + 1 === n ? stop : u + weights[k] * pitch;
        const right = mortar(v);
        // Take a broader return at mitres so even a thick lip cannot
        // fold past the shared corner section.
        const d = 0.011 + 0.009 * G.R();
        const margin = (side) => Math.min((v - u) * 0.26, side ? 0.105 : d);
        const h = (q) => Math.max(0.041, q.p[5][1]) + 0.032 + 0.031 * G.R();
        const a = section(u + margin(!k), h(last), 0.057 + 0.009 * G.R(), 0.013 + 0.031 * G.R());
        const b = section(v - margin(k === n - 1), h(right), 0.057 + 0.009 * G.R(), 0.013 + 0.031 * G.R());
        const tone = 0.79 + 0.32 * G.R();
        join(last, a, tone * 0.41, cap);
        // Occasional broken arris, inset into the block. The back of
        // the stone remains bedded even where the river face has spalled.
        if (G.R() < 0.46 && v - u > 0.45) {
          const fract = 0.27 + 0.46 * G.R(),
            m = u + (v - u) * fract;
          const head = h(last) - 0.006;
          const chip = section(m, head, 0.049 + 0.025 * G.R(), 0.026 + 0.051 * G.R());
          join(a, chip, tone * 0.93, cap);
          join(chip, b, tone, cap);
        } else join(a, b, tone, cap);
        join(b, right, tone * 0.45, cap);
        last = right;
        u = v;
      }
    }
    for (const [a, b] of cuts) {
      course(a, false);
      course(b, true);
    }
    course(L, false);
    if (!next) end(last, true);
    origin += L;
  }
  watermark(G, cap, capStart);
  watermark(G, face, faceStart);
}

/** Battered toe of an existing high wall. Same common mitres as the
 * counterscarp. The west end no longer trails out across the north ditch. */
export function moatFoot(G, points, { bed = -1.7 } = {}) {
  const dirs = sections(points, false);
  const origins = { field: mark(G, 'field'), rubble: mark(G, 'rubble') };
  let u = 0;
  for (let i = 1; i < dirs.length; i++) {
    const F = span(dirs[i - 1], dirs[i]),
      n = Math.ceil(F.L / 1.45);
    const stone = i <= 2 ? 'rubble' : 'field';
    for (let j = 0; j < n; j++) {
      const a = (F.L * j) / n,
        b = (F.L * (j + 1)) / n,
        s = F.at;
      const p = s(a, 0.059, 0.84),
        q = s(b, 0.059, 0.84),
        r = s(b, 0.78, bed),
        t = s(a, 0.78, bed);
      const pitch = Math.hypot(0.84 - bed, 0.78 - 0.059);
      G.quadUV(
        stone,
        t,
        r,
        q,
        p,
        [
          [u + a, -pitch],
          [u + b, -pitch],
          [u + b, 0],
          [u + a, 0],
        ],
        0.87 + 0.22 * G.R()
      );
      G.quad(stone, p, q, s(b, -0.47, 0.84), s(a, -0.47, 0.84), 0.94);
      G.quad(stone, s(a, -0.47, 0.84), s(b, -0.47, 0.84), s(b, -0.47, bed), s(a, -0.47, bed), 0.74);
      G.quad(stone, s(a, -0.47, bed), s(b, -0.47, bed), r, t, 0.55);
      if (!j && i === 1) G.quad(stone, t, p, s(a, -0.47, 0.84), s(a, -0.47, bed), 0.72);
      if (j === n - 1 && i === dirs.length - 1) G.quad(stone, r, s(b, -0.47, bed), s(b, -0.47, 0.84), q, 0.72);
    }
    u += F.L;
  }
  for (const [mat, from] of Object.entries(origins)) watermark(G, mat, from);
}
