/**
 * A continuous cap across both pitches, including the rolled underside of the
 * lip. Coordinates u, v run parallel and perpendicular to the ridge in metres.
 * The roof bearing is the outer plane of the slates, below the ridge flashing.
 */
import * as THREE from 'three';

// Measured from the structural kit, *without* the old snow. Keep one section
// through all LODs. Some roofs extend beyond the footprint (e.g. the cabins).
// Distance along the ridge, half span, height and slope of the supporting
// roof. "centre" is the offset along the transverse axis (+Z, or -X when
// turned). The dimensions are local to each mesh, before placement/scaling.
function roof(lo, hi, span, ridge, pitch, opts) {
  return { lo, hi, span, ridge, pitch, center: 0, ...opts };
}

const SECTIONS = {
  barn_a: [
    roof(-8.4, 8.4, 5.3, 10.21, .843, { cupola: [2.5, 0] }),
    // The vent has an open end. Carry snow past the exposed slate arris.
    roof(1.6, 3.4, .7, 11.35, .786, { verge: .20 }),
  ],
  barracks_a: [roof(-8.3, 8.3, 3.8, 4.6, .397, { gutter: .156 })],
  barracks_b: [roof(-6.3, 6.3, 3.3, 4.402, .399)],
  barracks_c: [
    roof(-6.3, 6.3, 3.3, 4.446, .48),
    roof(3.25, 4.35, .35, 5.014, .635),
  ],
  guard_hut_a: [roof(-2.15, 2.15, 1.8, 3.555, .62)],
  jail_guardhouse_no: [roof(-2.8, 2.8, 2.35, 3.56, .514)],
  log_cabin_a: [roof(-2.9, 2.9, 2.41, 3.65, .518)],
  log_cabin_b: [roof(-3.9, 5.7, 2.91, 4.11, .516)],
  relay_station_no: [roof(-2.75, 2.15, 2.85, 3.988, .527)],
  stabbur_no: [roof(-2, 2, 1.85, 4.51, .72)],
  house_timber_a: [roof(-5.35, 5.35, 4.05, 8.56, .728, { gutter: .156 })],
  house_timber_b: [roof(-4.85, 4.85, 3.95, 7.28, .915, { gutter: .12 })],
  house_timber_c: [roof(-5.85, 5.85, 4.25, 8.61, .681, { gutter: .156 })],
  cable_station_lower: [roof(-6.2, 6.2, 3.95, 7.36, .586, { turn: true, gutter: .156 })],
  cable_station_upper: [roof(-6.2, 6.2, 3.95, 9.36, .586, { turn: true })],
  fishing_shed_a: [roof(-4.3, 4.3, 3.35, 6.02, .789, { turn: true })],
  fishing_shed_b: [roof(-3.85, 3.85, 2.91, 5.11, .54, { turn: true })],
  naust_a: [roof(-4.8, 4.8, 3.05, 5, .906, { turn: true })],
  lighthouse: [roof(-4.85, 4.85, 3.25, 5.68, .837, { center: -6.5, gutter: .156 })],
  guard_hut_b: [roof(-.8, .8, .8, 2.97, .7, { hip: .8 })],
  watchtower: [roof(-2.115, 2.085, 2.1, 8.24, .55, { hip: 2.1, center: -.097 })],
  henhouse_no: [roof(-1.85, .8, 1.35, 1.79, .156, { mono: true, center: .05 })],
  villa_hq: [
    roof(-8.415, 7.585, 6, 12.12, .843, { hip: 5.75, center: -1.662, gutter: .156 }),
    roof(-1.262, 5.538, 2.95, 10.62, 1.20, { turn: true, center: .415 }),
    roof(4.135, 8.635, 2.25, 14.8, 2.075, { hip: 2.25, center: 2.638 }),
  ],
};

// These kits have no snow twin. Do not alter a shared summer template.
const WINTER = {
  nissen_hut: [roof(-5.56, 6.20, 2.11, 3.13, .52, { radius: 3.04 })],
  nissen_hut_b: [roof(-4.55, 5.20, 2.11, 3.13, .52, { radius: 3.04 })],
  lean_to_canopy: [roof(-2.85, 2.85, 2.75, 2.8, .145, { turn: true, mono: true })],
  tent_ridge_field: [roof(-1.8, 1.8, 1.43, 2.15, .94)],
  station_rail_goods: [roof(-3.159, 7.641, 4.2, 6.35, .414, { center: -.356 })],
  shed_tarred_be: [roof(-1.95, 1.95, 2, 3.3, .67)],
  house_halftimber_a: [roof(-5.6, 5.3, 3.675, 10.97, 1.423)],
  house_halftimber_c: [roof(-5.63, 5.27, 3.75, 9.292, 1.117, { gutter: .145 })],
  house_halftimber_e: [roof(-5.53, 5.17, 4.05, 10.03, 1.2, { gutter: .145 })],
  church_village_b: [
    roof(-9.068, 8.132, 4.55, 12.8, 1.275, { center: -1.056 }),
    roof(7.682, 13.682, 3.4, 10.22, 1.29, { center: -1.056 }),
    roof(-3.956, 1.844, 3.15, 21.93, 1.42, { turn: true, center: 11.668 }),
    roof(2.644, 6.444, 1.9, 5.016, 1.11, { turn: true, center: 2.768 }),
  ],
  townhouse_row_a: [
    roof(-3.8, 5.4, 2.967, 13.77, 1.29, { turn: true, center: 5.76 }),
    roof(-2.765, 3.257, 4.8, 17.18, 1.48, { center: .95 }),
    roof(3.257, 8.942, 4.8, 15.70, 1.195, { center: .95 }),
  ],
  townhouse_row_b: [
    roof(-8.758, -2.765, 4.8, 15.34, 1.195, { center: 1.07, gutter: .128 }),
    roof(-2.765, 3.257, 4.8, 15.62, 1.195, { center: 1.07, gutter: .128 }),
    roof(3.257, 8.942, 4.8, 17.25, 1.48, { center: 1.07, gutter: .128 }),
  ],
};

export function driftSections(name, winter = false) {
  if (name.endsWith('_snow')) return SECTIONS[name.slice(0, -5)];
  if (winter) return WINTER[name];
}

// Use the same bearing for removing the old apron and building its successor.
// A hipped roof loses height towards the ends as well as the sides. The
// arched Nissen sheds accumulate mainly above the springing of the vault.
export function bearing({ lo, hi, span, ridge, pitch, hip, mono, radius }, u, v) {
  if (mono) return ridge - pitch * v;
  if (radius) return ridge - radius + sqrt(max(0, radius * radius - v * v));
  const end = hip ? span * max(0, 1 - min(u - lo, hi - u) / hip) : 0;
  return ridge - pitch * max(abs(v), end);
}

const { sin, cos, abs, sqrt, min, max, exp, PI } = Math;
const bell = x => exp(-x * x);
const saturate = x => min(1, max(0, x));
const ease = x => { const t = saturate(x); return t * t * (3 - 2 * t); };

// Join two adjacent rows along the same u axis. The eave is sampled at
// 9 cm, but the broad field below the ridge needs only every other point.
// Shared indices at the boundary avoid T-junctions and duplicate normals.
function stitch(indices, i0, j0, cols, nextCols) {
  let a = 0, b = 0;
  while (a < cols || b < nextCols) {
    const i = i0 + a, j = j0 + b;
    if (b === nextCols || (a + .5) * nextCols <= (b + .5) * cols) {
      indices.push(i, j, i + 1);
      a++;
    } else {
      indices.push(i, j, j + 1);
      b++;
    }
  }
}

export function buildDrift(section, anchors = []) {
  const { lo, hi, span, pitch, turn, center, hip, mono, radius, verge = .148, gutter = 0 } = section;
  const seed = lo * 3.877 + span * 4.92 + (section.phase ?? 0);
  const length = hi - lo, incline = Math.sqrt(1 + pitch * pitch);
  const vents = anchors.filter(a => a.kind === 'chimney' || a.name === 'smoke')
    .map(({ pos: [x, , z] }) => turn ? [z, -x - center] : [x, z - center]);
  if (section.cupola) vents.push(section.cupola);
  const pos = [], colors = [], uv = [], idx = [];
  function point(u, y, v, a, b, r, g, blue) {
    if (turn) pos.push(-v - center, y, u); else pos.push(u, y, v + center);
    uv.push(a / 1.2, -b / 1.2);
    colors.push(r, g, blue);
  }
  const cols = Math.max(12, Math.ceil(length / .188)), rows = Math.max(8, Math.ceil(span * incline / .34));
  // Six extra rows turn down over each verge and eave. Roll past
  // vertical, then return into the slate so a view from below is closed.
  const shoulder = 6;
  let previous;
  const melt = [];
  const depth = min(1, .34 + span / 3);
  for (let j = -rows - shoulder; j <= rows + shoulder; j++) {
    const side = j < 0 ? -1 : 1;
    const t = min(1, abs(j) / rows), fv = max(0, abs(j) - rows) / shoulder;
    const fine = abs(j) >= rows;
    const steps = fine ? 2 * cols : cols;
    const current = { start: pos.length / 3, cols: steps };
    for (let i = -shoulder; i <= steps + shoulder; i++) {
      const fu = max(0, -i, i - steps) / shoulder;
      const roll = sqrt(fu * fu + fv * fv - fu * fu * fv * fv);
      const drop = (1 - cos(PI * roll)) * .5;
      const u0 = lo + length * saturate(i / steps);
      // The outer lip of an iron trough can extend 16 cm past the tiles.
      // Pack the trough before rolling over it, then turn back into the
      // same support as a roof without a gutter.
      const v0 = t * (span - .066 + gutter) * side;
      const n = sin(4.41 * u0 + 1.2 * v0 + seed) + .43 * cos(u0 * 10.5 - 2.3 * v0);
      // Keep a continuous rolled eave. Wind and melt change thickness and
      // reach, never the contact line under the roll. A shared arc around
      // both axes rounds the gable corners rather than mitring the ends.
      const p = u0 + seed * side;
      const run = .5 * sin(.84 * p) + .31 * cos(2.31 * p) + .19 * sin(8.1 * p);
      const width = (.256 + .094 * run + .027 * n) / max(1, pitch * .74);
      const corner = roll ? sin(PI * roll) / sqrt(fu * fu + fv * fv) : 0;
      const du = (i < 0 ? -1 : 1) * ((verge + .014 * n) * fu * corner - .028 * fu);
      const dv = side * (width * fv * corner - .048 * fv - gutter * fv ** 4);
      const u = u0 + du + (.069 + .01 * cos(v0 * 3 + seed)) * (1 - 2 * (u0 - lo) / length);
      const v = v0 + dv;
      // Wind bends the snow into alternating tongues and scoured hollows.
      // Vary the length along the slope to avoid parallel contour bands.
      const wind = u + seed + .54 * v + .34 * cos(1.93 * v + .65 * u);
      const pool = .5 + .5 * sin(.84 * wind + .73 * cos(1.03 * v + seed));
      const crest = bell(2.1 * sin(1.32 * wind + .29 * sin(1.9 * u + .91 * v)));
      // Old wind slabs are buried under finer blown snow. Their fronts
      // are round on the upwind side and fall off sharply on the lee.
      const sheet = abs(v) - span * (.57 + .091 * sin(.89 * u + seed) + .055 * cos(1.56 * u))
        + .086 * sin(3.92 * u + 1.93 * v);
      const gather = bell((wind - lo - seed - .53 * length) / (length * .26));
      const fold = (.24 + .76 * gather) * (bell(sheet / (sheet < 0 ? .88 : .39))
        - .34 * bell((sheet - .54) / .25));
      const drift = .176 * fold + .222 * pool ** 2 + .155 * crest * (.41 + .59 * pool)
        + .061 * sin(1.7 * u + .89 * v + seed) + .036 * cos(3.2 * v - 2.53 * u) - .114;
      const wave = .015 * n + .021 * cos(6.1 * v + 3.12 * u) + .014 * sin(10.1 * u - 5.53 * v);
      const ridgeLine = v - .33 - .28 * cos(1.06 * u) + .098 * sin(u * 2.63);
      const lee = mono || radius ? 0 : (.175 + .125 * cos(.75 * u + .51)) * bell(ridgeLine / .69) + .046 * bell(v / .4);
      let bank = 0, soot = 0;
      for (const [x, z] of vents) {
        const dx = u - x, dz = v - z;
        const tail = bell((dx - .42 * dz) / .86) * bell((dz - .44) / 1.36);
        bank += .36 * tail + .146 * bell(dx / 1.42) * bell((dz + .28) / .53);
        soot += bell(dx / .83) * bell(dz / .89);
      }
      const rim = ease((t - .72) / .28);
      const base = bearing(section, u, v) + gutter * (1 - drop) * rim * pitch;
      // At the four hip seams a triangle chord can cut through the
      // corner of the slates. Thicken the crest across one grid cell,
      // scaled by the local rise, so it rounds over the arris.
      const seam = hip ? span * max(0, 1 - min(u - lo, hi - u) / hip) : 0;
      const cornice = seam > 0 ? .104 * pitch * bell((abs(v0) - seam) / .30) : 0;
      const taper = hip ? ease(min(u0 - lo, hi - u0) / hip) : 1;
      const scour = rim * (.46 - .37 * run);
      const build = depth * (.441 - .202 * pitch + drift + wave + lee * taper + bank
        + rim * (.064 * n + .083 * run + .063 - .062 * scour));
      let mass = cornice + .148 + .60 * Math.tanh(max(0, build - .148) / .60);
      // The hotel's sunlit slope loses snow in long, uneven slides. Melt
      // through the shingles only inside the field, away from the rolled
      // border. Leave the loaded lee side and both chimney banks intact.
      if (section.south && v > 0) {
        const line = v - .23 * n + .18 * sin(2.4 * u + .28 * v);
        const left = bell((u + 5.2 - .27 * v) / 2.96) * bell((line - 1.2) / .83);
        const right = bell((u - 5.6 + .19 * n) / (.93 + .26 * v)) * bell((line - 1.8) / 1.6);
        const thaw = max(left, right) * ease(2.7 * v) * (1 - rim);
        // Sink the two slide channels only a few centimetres into the
        // timber. Do not let them come through its 18 cm underside.
        mass -= (mass + .032) * ease((thaw - .04) / .86);
      }
      // The transverse arc follows the pitch right through to the underside.
      // End 11 cm inboard, under the slates. This also closes the shadow
      // silhouette when looking back from the doorway.
      const sag = max(0, .066 + .072 * run + .036 * n + .018 * sin(14.4 * u));
      let y = base + mass * (1 - drop) - (.074 + rim * .062) * drop - sag * sin(PI * fv);
      // The return should end inside the timber, even at the four corners
      // where the eave and gable rolls meet over E07's thin plank decks.
      if (section.deck) y = max(base - section.deck + .025, y);
      // Dense blue depressions scatter less light than the loose crests.
      const shade = min(1.05, .921 + .71 * drift + .83 * wave + .24 * lee - .43 * soot - .082 * scour);
      const edge = drop * (1.10 + .085 * n) + .147 * rim + .265 * (1 - pool);
      const arc = radius ? radius * Math.asin(v0 / radius) : v0 * incline;
      point(u, y, v, u0 + (i < 0 ? -1 : 1) * .48 * fu, arc + side * .55 * fv,
        max(.205, shade - .395 * edge), max(.28, shade - .296 * edge), max(.41, shade + .021 - .173 * edge));
      if ((!mono || side > 0) && fv === .5 && !fu && i > 1 && i + 1 < steps && run > -.21) {
        melt.push([u, y, v, side]);
      }
    }
    if (previous) {
      // Both verges have the same number of rings whatever the spacing
      // of the middle. Join them separately so the folds line up.
      const a = previous.start, b = current.start;
      stitch(idx, a, b, shoulder, shoulder);
      stitch(idx, a + shoulder, b + shoulder, previous.cols, steps);
      stitch(idx, a + shoulder + previous.cols, b + shoulder + steps, shoulder, shoulder);
    }
    previous = current;
  }
  const iceStart = pos.length / 3;
  // Place short runs of spindles at the actual melting edge. Each root
  // starts inside the cornice and follows the lip if a slide recedes.
  const around = 9;
  for (const [u, y, v, side] of melt) {
    const p = seed + u * side;
    if (sin(2.1 * p) + cos(6.7 * p) + .7 * sin(18 * p) < 1.505) continue;
    const l = depth * (.157 + .372 * (.5 + .5 * sin(p * 37)) ** 2);
    const start = pos.length / 3;
    for (let j = 0; j <= 5; j++) {
      const t = j / 5, rad = (.018 + l * .040) * (1 - .98 * t) * (.84 + .11 * cos(17 * t + p));
      for (let k = 0; k < around; k++) {
        const a = 2 * PI * k / around, i = start + j * around + k, next = i + (k === around - 1 ? 1 - around : 1);
        const x = u + rad * cos(a) + .009 * t * sin(u * 8), z = v - side * .051 + rad * sin(a);
        point(x, y + .041 - t * (l + .041), z, x, t * l, .42 + .16 * t, .63 + .13 * t, .9);
        if (j) idx.push(i - around, next - around, i, next - around, next, i);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.iceStart = iceStart;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
