/**
 * The burned keep and the gate warden's lodge. Their roof fittings
 * belong to the intact structures. Here the stones in a broken course
 * have an actual bed and the broken rafters have two points of support.
 * Heights in RuinKit are relative to the room floor, even on the crag.
 */
import * as THREE from 'three';
import { aperture } from './castle-apertures.js';
import { Geo, archHead, castleMaterial, localFrame, segBox } from './castle-kit.js';
import { fbm } from './dressing.js';
import { RuinKit } from './ruin-kit.js';

// Follow the fracture down through the cross-walls. The reference
// levels are metres along the run, height above the flagged floor.
function breach(kit, a, b, width, levels, options = {}) {
  const R = kit.R,
    phase = 2 + R() * 13;
  const profile = () => ({
    hi: Math.max(...levels.map((e) => e[1])) + 0.24,
    lo: 0.32,
    top(u) {
      for (let i = 1; i < levels.length; ++i) {
        const [x, y] = levels[i - 1],
          [end, high] = levels[i];
        if (u > end) continue;
        // Arrest the break at bedding joints. Short shelves then a
        // shear instead of a uniform staircase or a sawtooth ridge.
        const t = Math.max(0, (u - x) / (end - x));
        const drift = 0.21 * Math.sin(Math.PI * t) * fbm(phase, u, 1, 404, 2);
        const v = Math.min(1, Math.max(0, t + drift));
        return y + (high - y) * v * v * (3 - 2 * v) + (0.18 + 0.047 * y) * fbm(u * 1.24, phase, 2, 712, 3);
      }
      return levels.at(-1)[1];
    },
  });
  const [s] = kit.wallRun([a, b], {
    h: profile().hi,
    width,
    ends: ['flush', 'flush'],
    profile,
    plumb: true,
    crestUnits: 0,
    base0: -0.21,
    inner: 1,
    ...options,
  }).segments;
  // Seat loose stones on the broken *centre* course, never on an
  // interpolated peak. Keep the bedding point within the host block.
  for (const [index, c] of s.cols.entries()) {
    if (c.u1 - c.u0 < 0.12) continue;
    const along = (c.u1 + c.u0) / 2 + (c.u1 - c.u0) * (R() - 0.5) * 0.35;
    const h = 0.119 + 0.25 * R(),
      span = Math.min(0.65, (c.u1 - c.u0) * (0.74 + 0.61 * R()));
    kit.unit(
      s.ax + s.tx * along,
      c.ym + 0.18 * h,
      s.az + s.tz * along,
      [span, h, width * (0.27 + 0.37 * R())],
      Math.atan2(-s.tz, s.tx) + (R() - 0.5) * 0.42,
      0.21 - R() * 0.42,
      R() * 0.34 - 0.17,
      kit.unitColour(0.36, 0.27),
      0.34,
      true
    );
    // A few facing stones remain keyed to the core on either side.
    // The shifts of the mortar bed break up the flat vertical risers.
    for (const side of [-1, 1]) {
      const edge = side > 0 ? c.yA : c.yB;
      const left = s.cols[index - 1];
      const dy = left ? edge - (side > 0 ? left.yA : left.yB) : 0;
      const steps = Math.round(Math.max(0, dy) / 0.31) + 1;
      for (let k = 0; k < steps; k++) {
        if (R() < 0.27) continue;
        const u = k ? c.u0 + 0.053 : along;
        const p = side * (width * 0.5 - 0.076),
          y = edge - 0.31 * k - 0.035 + (R() - 0.5) * 0.18;
        if (y < 0.24 || (y < 2.18 && side < 0)) continue;
        kit.unit(
          s.ax + s.tx * u + s.nx * p,
          y,
          s.az + s.tz * u + s.nz * p,
          [Math.min(0.61, span + 0.19), 0.19 + 0.153 * R(), 0.28 + 0.1 * R()],
          Math.atan2(-s.tz, s.tx) + 0.4 * (R() - 0.5),
          0.28 * (R() - 0.5),
          0.27 * (R() - 0.5),
          kit.unitColour(0.29, 0.54),
          0.31,
          true
        );
      }
    }
  }
}

// Scatter on the actual triangles. The analytic noise field used to
// design a mound can stand tens of cm clear of its coarse triangulation.
function fall(kit, x, z, w, d, h, rot, count) {
  const R = kit.R,
    p = kit.face.p,
    start = p.length;
  kit.mound({ x, z, w, d, h: 0.62 * h, rot, density: 0, flat: 0.56 });
  const end = p.length;
  for (let i = 0; i < count * 1.28; ++i) {
    const k = start + 9 * Math.floor(((end - start) * R()) / 9);
    const u = R(),
      v = (1 - u) * R();
    const at = (n) => p[k + n] * (1 - u - v) + p[k + n + 3] * u + p[k + n + 6] * v;
    const size = 0.14 + 0.69 * R() ** 1.24;
    const thickness = size * (0.35 + 0.33 * R());
    kit.unit(
      at(0),
      Math.max(0, at(1)) + thickness * 0.21,
      at(2),
      [size, thickness, size * (0.55 + R() * 0.41)],
      rot + Math.PI * R(),
      R() * 0.82 - 0.41,
      R() * 1.24 - 0.62,
      kit.unitColour(0.22 + 0.63 * R(), 0.18 + R() * 0.57),
      0.33,
      true
    );
  }
}

// Use the very same stone and timber maps as the standing structures.
// Only build extra batches under the hidden ruin. No new texture sets.
function assemble(G, kit, name, baseY, beams) {
  // The gallery's two ashlar walls face each other at the inner corner.
  // Give only the exposed ruin this shadow pass, leaving the intact
  // castle and the colour pass single-sided.
  const out = G.build(name, { ground: baseY, moss: 0, shadowSides: { ashlar: THREE.DoubleSide } });
  const add = (bucket, material, suffix) => {
    // Let the sun meet the outside of a breached wall. Casting from
    // the room side alone leaks a line of light along the return.
    const side = bucket === kit.face ? THREE.DoubleSide : null;
    const mesh = new THREE.Mesh(
      bucket.geometry().translate(0, baseY, 0),
      castleMaterial(material, false, side)
    );
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name + ':' + suffix;
    out.add(mesh);
  };
  add(kit.face, 'rubble', 'core');
  const joists = new RuinKit({ id: name + ':trusses' });
  for (const [a, b, size] of beams) {
    const first = joists.face.p.length;
    joists.beam(a, b, size, size * 1.21);
    const p = joists.face.p,
      c = joists.face.c;
    for (let i = first; i < p.length; i += 3) {
      const k = 2.2 + fbm(p[i], p[i + 1], p[i + 2], 17, 3);
      c[i] *= k;
      c[i + 1] *= k;
      c[i + 2] *= k;
    }
  }
  add(joists.face, 'timber', 'trusses');
  return out;
}
function brokenTower(G, kit, x, z, radius, base, bed) {
  G.cyl('rubble', x, bed, z, radius + 0.75, radius, 3.6, 48, 0.74, { caps: false });
  G.cyl('ashlar', x, bed + 3.6, z, radius, radius, base - bed - 3.6, 48, 0.75);
  // Pair the outer and inner courses with a local return through
  // the rubble core. Give the exposed faces their own corners.
  const span = 48,
    R = kit.R,
    courses = [];
  for (let i = 0; i < span; i++) {
    const a = (Math.PI * 2 * i) / span;
    const standing = (1 + Math.cos(a + 2.62)) * 0.5;
    courses.push(Math.round((1.16 + 4.35 * standing ** 2 + 0.43 * Math.sin(a * 5) + 0.37 * R()) * 4) / 4);
  }
  for (let i = 0; i < span; i++) {
    const angle = (i) => (2 * Math.PI * i) / span;
    const pt = (j, inside, y) => [
      x + (radius - inside) * Math.cos(angle(j)),
      base + y,
      z + (radius - inside) * Math.sin(angle(j)),
    ];
    const a = courses[i],
      b = courses[(i + 1) % span],
      t = 0.84;
    const shade = 0.56 + R() * 0.22;
    G.quad('ashlar', pt(i, 0, 0), pt(i, 0, a), pt(i + 1, 0, a), pt(i + 1, 0, 0), shade);
    G.quad('rubble', pt(i, t, a), pt(i, t, 0), pt(i + 1, t, 0), pt(i + 1, t, a), shade * 0.62);
    G.quad('rubble', pt(i, 0, a), pt(i, t, a), pt(i + 1, t, a), pt(i + 1, 0, a), 0.81);
    if (a !== b) G.quad('rubble', pt(i + 1, 0, b), pt(i + 1, 0, a), pt(i + 1, t, a), pt(i + 1, t, b), 0.65);
    if (R() < 0.52) {
      const [u, , v] = pt(i + 0.5, t * 0.55, a);
      kit.unit(u, a + 0.063, v, [0.37, 0.22, 0.33], -angle(i), 0.06, -0.13, kit.unitColour(), 0.36, true);
    }
  }
}

// Scorch the edge exposed to the fire and trap dirt under the parapet.
// Vary vertex colours on the actual walk, not on a second decal plane.
function landing(G, kit, x0, x1, base, z) {
  const y = base + 6.98;
  const flags = G.parts.get('flags');
  const start = flags.tone.length;
  const at = (i, j) => [x0 + ((x1 - x0) * i) / 19, y, z - (4.22 * j) / 13];
  for (let i = 0; i < 19; i++)
    for (let j = 0; j < 13; j++) G.quad('flags', at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
  for (let i = start; i < flags.tone.length; i++) {
    const u = flags.pos[i * 3] - x0,
      v = z - flags.pos[i * 3 + 2];
    const grain = fbm(u * 1.82, 0.5, v * 1.82, 701, 3);
    const soot = Math.max(0, 1 - Math.min(u, 4.22 - v) / 1.43 + grain * 0.49);
    const ao = Math.max(0, 1 - Math.abs(v - 0.45) * 2.17);
    flags.tone[i] = Math.max(0.12, 0.89 + grain * 0.24 - 0.54 * soot - 0.42 * ao);
  }
  // Broken stone on the scorched lip outside the 3 m walk. Keep the
  // clear route between both ladders free even at the west end.
  for (let i = 0; i < 57; i++) {
    const x = x0 + 0.24 + (x1 - x0 - 0.56) * kit.R();
    const chip = 0.042 + 0.262 * kit.R() ** 2;
    const w = 0.16 + 0.318 * kit.R() ** 2;
    const h = chip * (0.29 + 0.31 * kit.R());
    kit.unit(
      x,
      6.98 + h * 0.23,
      z - 4.22 + w,
      [chip, h, chip * 0.62],
      Math.PI * kit.R(),
      kit.R() * 0.45 - 0.225,
      0.28 * kit.R() - 0.14,
      kit.unitColour(0.31, 0.66),
      0.39,
      true
    );
  }
}

// Retain the vault under the one roof walk you can still reach.
// Its floor and both ladder openings stay at their original heights.
function gallery(G, o) {
  const { x1, z1, y0 } = o,
    xm = o.xm ?? 19.5,
    top = y0 + 7;
  const S = localFrame(0, z1, 0);
  segBox(G, 'ashlar', S, xm, x1, -1, 0, y0 - 0.4, top - 0.43, 0.67);
  segBox(G, 'ashlar', S, xm, xm + 0.99, -4.22, -2.5, y0 - 0.4, top - 0.43, 0.59);
  segBox(G, 'ashlar', S, xm, xm + 0.381, -2.5, -1, y0 - 0.4, top - 0.43, 0.59);
  segBox(G, 'ashlar', S, x1 - 0.99, x1, -4.22, -1, y0 - 0.4, top - 0.43, 0.56);
  archHead(G, S, (xm + x1) * 0.5, (x1 - xm) * 0.5 - 0.99, -4.22, -3.25, y0 + 3.1, 2.17, top - 0.43);
  segBox(G, 'flags', S, xm, x1, -4.22, 0, top - 0.43, top - 0.02, 0.55, { bottom: true, noTop: true });
  for (const u of [20.7, 23]) {
    for (const s of [-1, 1]) shell(G, u + s * 0.41, y0 + 2.7, z1);
    segBox(G, 'dressed', S, u - 0.91, u + 0.91, -0.18, 0.084, y0 + 2.54, y0 + 2.7, 0.64, { bottom: true });
  }
  // The south coping remains intact at the climb. Drop the returns
  // on the broken, inboard edge so they cannot bridge either ladder.
  segBox(G, 'ashlar', S, xm, x1, -0.45, 0.08, top - 0.02, top + 1.05, 0.77, { bottom: true });
  segBox(G, 'dressed', S, xm, x1, -0.5, 0.12, top + 1.05, top + 1.15, 0.89, { bottom: true });
  for (const left of [xm + 0.2, xm + 1.95, xm + 3.7])
    segBox(G, 'ashlar', S, left, left + 1, -0.45, 0.08, top + 1.15, top + (left > 23 ? 1.52 : 1.9), 0.81);
  segBox(G, 'ashlar', S, x1 - 0.45, x1, -1.5, -0.45, top - 0.02, top + 1.04, 0.73);
  segBox(G, 'dressed', S, x1 - 0.5, x1 + 0.12, -1.5, -0.5, top + 1.04, top + 1.15, 0.78, { bottom: true });
}

// A pair of scorched reveals with the lead and glazing blown out.
// The cut passes through one metre of wall into the shaded vault.
function shell(G, x, y, z) {
  const points = [
    [-0.325, 0],
    [0.325, 0],
  ];
  for (let i = 0; i <= 14; i++) {
    const a = (Math.PI * i) / 14;
    points.push([0.325 * Math.cos(a), 1.55 + 0.45 * Math.sin(a)]);
  }
  const B = aperture(G, [x, z], [0, 1], y, points, 1.02, 0.15);
  const point = (i, w, s = 1) => [x + points[i][0] * s, y + 1 + (points[i][1] - 1) * s, z + w];
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const tone = 0.52 + 0.19 * G.R();
    B.quad('dressed', point(i, 0.035), point(j, 0.035), point(j, -1), point(i, -1), tone * 0.69);
    for (const [w, side] of [
      [0.035, 1],
      [-1, -1],
    ]) {
      const a = side > 0 ? i : j,
        b = side > 0 ? j : i;
      B.quad('dressed', point(a, w), point(a, w, 1.11), point(b, w, 1.11), point(b, w), tone);
    }
    B.quad(
      'dressed',
      point(i, 0.035, 1.11),
      point(i, -0.008, 1.11),
      point(j, -0.008, 1.11),
      point(j, 0.035, 1.11),
      tone * 0.72
    );
  }
}
export function breachedHall(G, o, bed) {
  const { x0, x1, z0, z1, y0 } = o,
    xm = o.xm ?? 19.5,
    zh = o.zh ?? 53;
  const [tx, tz, tr] = o.tower ?? [5.9, 59.6, 2.8];
  const kit = new RuinKit({ kind: 'rubbleStone', id: 'valhalla:keep', soot: 0.54 });
  // The floor was omitted under the enclosed rooms. The blast exposes
  // the flags all the way back to the foundations above the moat.
  segBox(G, 'flags', localFrame(0, 0, 0), x0, x1, z0, z1, y0 - 0.48, y0, 0.6);
  brokenTower(G, kit, tx, tz, tr, y0, bed);
  gallery(G, o);
  const a = x0 + 0.56,
    b = x1 - 0.55,
    c = z0 + 0.56;
  // The west gable and the stair corner remain high. The hall has
  // broken across the door and along the line of the gallery windows.
  breach(kit, [a, z1 - 0.97], [a, c], 1.12, [
    [0, 3],
    [4, 2],
    [7, 7.4],
    [9, 7],
    [12, 3],
    [14, 2.8],
    [17, 7.6],
    [20, 9],
    [22, 9.2],
  ]);
  breach(kit, [x0 + 0.16, c], [x1, c], 1.09, [
    [0, 9.4],
    [5, 9.2],
    [7, 6],
    [10, 4.7],
    [13, 7.6],
    [15, 7.4],
    [17, 2.2],
    [21, 3.1],
  ]);
  breach(kit, [b, z0 + 0.41], [b, z1 - 4.2], 1.06, [
    [0, 3.2],
    [4, 3],
    [6, 1.7],
    [11, 2.8],
    [15, 1.2],
    [17, 4.1],
    [19, 5.8],
  ]);
  breach(kit, [xm + 0.107, z1 - 0.503], [tx, z1 - 0.503], 1.006, [
    [0, 6.91],
    [1, 6.3],
    [2.5, 3.1],
    [4.5, 2.8],
    [6.2, 1.1],
    [8.4, 0.68],
    [9.2, 2.8],
    [11, 3.8],
    [13, 3],
  ]);
  breach(kit, [xm - 0.54, z0 + 0.96], [xm - 0.54, zh], 1, [
    [0, 6.9],
    [3, 7.5],
    [5, 4.6],
    [9, 2.9],
    [11, 4],
    [12, 6.2],
    [14, 5.9],
  ]);
  breach(kit, [xm - 0.95, zh - 0.5], [a + 0.4, zh - 0.5], 0.92, [
    [0, 5.6],
    [2, 4],
    [4, 0.87],
    [7, 0.62],
    [9, 2.7],
    [12, 3.3],
  ]);
  // The vault lost its outer corner, but the haunch still bears
  // against the battered return at the edge of the former hall.
  breach(kit, [xm + 0.329, z1 - 4.17], [xm + 0.329, zh - 0.63], 0.84, [
    [0, 5.8],
    [1.6, 4.2],
    [3, 1.35],
    [5.4, 2.2],
  ]);
  for (const mound of [
    [11, 45.1, 10.2, 8.6, 3.48, -0.33, 155],
    [17.41, 48.1, 6.1, 7.5, 1.82, -0.08, 95],
    [11.2, 53.2, 8.3, 8.2, 2.28, 0.81, 114],
    [14.5, 59.46, 7.1, 4.2, 1.36, -0.11, 93],
    [22.6, 42, 5.3, 5.5, 1.12, 0.7, 58],
    [22.3, 54.2, 4.6, 5.4, 1.52, -0.63, 64],
    [17, 55.6, 4.65, 4.75, 0.91, 0.75, 80],
    [18.4, 58.82, 2.39, 3.57, 1.5, 0.18, 28],
    [7.3, 50.1, 3.1, 5.9, 0.97, -0.32, 64],
  ])
    fall(kit, ...mound);
  landing(G, kit, xm, x1, y0, z1);
  return assemble(G, kit, (o.name || 'm21:keep') + ':ruin', y0, [
    [[14, 4.19, 38.72], [11.2, -0.075, 45.12], 0.31],
    [[18.89, 3.91, 42.67], [12.02, -0.067, 44.85], 0.24],
    [[10.11, -0.05, 44], [6.58, -0.05, 51.3], 0.32],
    [[14.92, -0.05, 51.7], [17.59, 1.86, 52.62], 0.21],
    [[16.5, -0.045, 49.3], [10.97, -0.045, 54.72], 0.28],
    [[17.23, -0.04, 60.35], [20.11, 2.32, 57.95], 0.23],
    [[10.22, 1.96, 61.22], [15.38, -0.035, 58.27], 0.31],
    [[8.63, -0.035, 58.11], [11.56, -0.035, 53.89], 0.23],
    [[25.84, 1.73, 47.6], [21.14, -0.055, 44.12], 0.25],
    [[21.1, -0.035, 56.2], [24.21, -0.035, 49.6], 0.19],
  ]);
}

export function breachedLodge(s, p) {
  const G = new Geo('valhalla:lodge');
  const kit = new RuinKit({ kind: 'stoneGrey', id: 'valhalla:lodge', soot: 0.74 });
  const { u0: a, u1: b, w0: c, w1: d } = p;
  segBox(G, 'flags', localFrame(0, 0, 0), a, b, c, d, -0.16, 0.022, 0.58);
  breach(kit, [a, c + 0.29], [b, c + 0.29], 0.58, [
    [0, 1.85],
    [2, 2],
    [4, 1.2],
    [6.5, 0.43],
    [8.15, 1.43],
    [10.4, 1.8],
    [11.8, 1.74],
  ]);
  breach(kit, [b - 0.3, c + 0.41], [b - 0.3, d - 0.41], 0.56, [
    [0, 1.71],
    [1, 1.43],
    [2.6, 2.33],
    [4.1, 0.55],
    [5.4, 0.6],
    [6.6, 1.14],
  ]);
  breach(kit, [b, d - 0.28], [a, d - 0.28], 0.56, [
    [0, 1.4],
    [1.2, 1.27],
    [3.75, 0.41],
    [6.2, 1.04],
    [7.5, 0.93],
    [8.6, 0.29],
    [10.6, 2.21],
    [11.8, 2.45],
  ]);
  breach(kit, [a + 0.28, d - 0.4], [a + 0.28, c + 0.41], 0.55, [
    [0, 2.35],
    [1.1, 1.25],
    [3, 1.03],
    [5, 2.36],
    [6.6, 1.82],
  ]);
  for (const hill of [
    [-3.43, -0.6, 3, 5.2, 1.08, 0.34, 62],
    [1.7, 1.57, 5, 2.79, 0.89, -0.13, 57],
    [3.38, -2, 3.47, 2, 0.78, 0.17, 36],
  ])
    fall(kit, ...hill);
  const out = assemble(G, kit, 'm21:bk_s:ruin', 0.022, [
    [[-5.4, 0.91, 0.62], [-1.34, -0.042, 2.01], 0.18],
    [[-4.13, -0.033, -1.04], [-0.67, -0.038, -2.47], 0.17],
    [[3.35, 1.2, -3.32], [0.31, -0.033, -0.93], 0.19],
    [[5.54, 1.12, -0.99], [1.03, -0.034, 0.42], 0.16],
    [[-0.78, -0.038, 1.04], [2.3, -0.033, 2.68], 0.18],
  ]);
  for (const child of out.children) child.geometry.rotateY(-(s.rot ?? 0)).translate(s.x, s.baseY ?? 0, s.z);
  return out;
}
