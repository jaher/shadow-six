// The Marine carries the boat as a stack of folded cotton with a
// continuous sleeve, two webbing straps and a hand loop. The pile
// runs up his spine so the narrow side clears his elbows.
import * as THREE from 'three';
import { clothFrame, sealRubber } from './raft-fabric.js';
import { braceMaterial } from './raft-webbing.js';
import { fittings, cast } from './raft-valve.js';

export const PACK = Object.freeze({ w: 0.475, h: 0.15, d: 0.217 });
// The sleeve points outboard on the left to leave room for his wrist.
export const LOOP = Object.freeze({ x: 13, y: 193, z: -55 });
const X = PACK.w * 500,
  Y = PACK.h * 500,
  Z = PACK.d * 500;
const hw = 32,
  canvas = 0x887556,
  brass = 0xbd9658;
let template;

// Rows follow a rounded rectangle. Share the corner normals where
// the same strip turns the corner. Coordinates in mm.
function hoops(count, rows, position, close) {
  const geo = new THREE.BufferGeometry();
  const ij = [],
    point = [],
    uv = [];
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < count; k++) {
      point.push(...position(k, i));
      uv.push(k / count, i / (rows - 1));
      if (i === rows - 1) continue;
      const a = i * count + k,
        b = i * count + ((k + 1) % count);
      ij.push(a, a + count, b, b, a + count, b + count);
    }
  if (close) {
    for (const off of [0, (rows - 1) * count])
      for (let i = 1; i < count - 1; i++) {
        if (off === 0) ij.push(off, off + i, off + i + 1);
        else ij.push(off, off + i + 1, off + i);
      }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(point, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(ij);
  geo.computeVertexNormals();
  return geo;
}

function corner(k, a, b, r) {
  const q = Math.floor(k / 8);
  const th = (q + (k % 8) / 7) * Math.PI * 0.5;
  return [(a - r) * (q === 0 || q === 3 ? 1 : -1) + r * Math.cos(th), (b - r) * (q < 2 ? 1 : -1) + r * Math.sin(th)];
}

// Rounded rectangle contours with samples across the long edges as
// well as the corners. The two girths pinch the folds at x = ±150.
// Return a little rubber into each valley, staggering the folds
// below the overlapping outer flap. The edges curl into the faces.
function contour(k) {
  const u = k % 64,
    sign = k < 64 ? 1 : -1;
  const a = X - 30,
    b = Z - 30;
  function turn(t) {
    return [sign * (a + 30 * Math.cos(t)), b + 30 * Math.sin(t)];
  }
  if (u < 6) {
    const [x, z] = turn((Math.PI * u) / 12);
    return [x, z * sign];
  }
  if (u < 40) return [sign * a * (1 - (2 * (u - 6)) / 34), sign * Z];
  if (u < 46) {
    const [x, z] = turn((Math.PI * (46 - u)) / 12);
    return [-x, sign * z];
  }
  return [-sign * X, sign * b * (1 - (2 * (u - 46)) / 18)];
}

const peak = (x, s) => Math.exp((-x * x) / (s * s));
const ease = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);

function bundle() {
  const rim = [];
  // Keep the rolled corners and both binding recesses dense.
  // Share longer facets across the straight sections of each fold.
  for (let k = 0; k < 128; k++) {
    const [x, z] = contour(k);
    const u = k % 64;
    if (k % 2 && (u > 46 || (u > 6 && u < 40 && Math.abs(x) < 97))) continue;
    rim.push([x, z]);
  }
  const returns = [0, 0.226, 0.515, 0.701, 1];
  // Round both ends back towards the middle of the bag. Store a
  // cavity term in the same mesh so it stays put as the kit turns.
  const lid = [0.013, 0.25, 0.46, 0.64, 0.76, 0.86, 0.93, 0.963, 0.988];
  const valleys = [];
  const steps = 8,
    sides = (returns.length - 1) * steps;
  const g = hoops(
    rim.length,
    lid.length * 2 + sides + 1,
    (k, row) => {
      const id = row - lid.length;
      const u = THREE.MathUtils.clamp(id, 0, sides);
      const q = Math.min(returns.length - 2, Math.floor(u / steps));
      const phase = (u - q * steps) / steps;
      const scale = id < 0 ? lid[row] : id > sides ? lid[lid.length + sides - id] : 1;
      const [a, b] = rim[k],
        x = a * scale,
        z = b * scale;
      const strap = Math.abs(Math.abs(x) - 150);
      const pull = 1 - ease(strap, 17, 45);
      const outer = 1 - pull;
      const nearX = ease(Math.abs(a), 208, X);
      const away = peak(x + 56, 135);
      const curled = 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
      const roll = Math.sin(phase * Math.PI);
      const t = returns[q] + phase * (returns[q + 1] - returns[q]);
      const w = Math.sin(0.035 * x + z * 0.011 + t * 3.9) + 0.58 * Math.sin(0.051 * z + x * 0.008 - t * 9);
      const tuck = (f) =>
        4.6 * Math.sin(x * 0.023 - z * 0.052 + f * 3) + 1.9 * Math.sin(z * 0.11 + f * 0.88 + 0.031 * x);
      const stagger = THREE.MathUtils.lerp(tuck(q), tuck(q + 1), phase);
      // A narrower inner fold is partly hidden behind its neighbours.
      const corner = nearX * 0.74 + 0.32;
      const notch = (q === 2 ? 3 : 0) + Math.max(0, 1 - roll * 2.55) * (9 + 5 * corner + 1.9 * w);
      const hollow = roll * 2.7 + 1.9 * w + corner * (curled * 2 + Math.sin(q * 4.2)) - notch;
      const depth = outer * hollow + pull * (-5.3 - 0.6 * (1 - curled));
      const rx = x * (1 + depth / X),
        rz = z * (1 + depth / Z);
      // A folded flap covers the crown. Its lengthwise gathers deflect
      // around the leather grip and the two straps.
      let y = 12.55 + 124 * t + Math.sin(t * Math.PI) * stagger * (1 - 0.65 * pull);
      if (id < 0 || id > sides || id === 0 || id === sides) {
        const tip = id >= sides;
        const bend = peak(1 - scale, 0.041) * (tip ? 11 : 10);
        const seam = z + 9 * Math.sin(0.023 * x) + 0.021 * x;
        const crease = -2.8 * peak(seam - 53, 5.2) + 1.6 * peak(seam - 44, 6.4) - 1.5 * peak(seam + 24, 9);
        // The wrist strap draws the rubber down under the grip.
        // Leave the recess open for a thumb from either side.
        const relief = 1 + 2.3 * w + crease + 3.4 * away + 0.85 * Math.sin(z * 0.125 + x * 0.059);
        const recess = (1 - ease(Math.abs(x + 15), 72, 130)) * (1 - ease(z, -20, 18));
        const top = 148.45 + outer * THREE.MathUtils.lerp(relief, -2.6 + 0.88 * w, recess);
        y = tip ? top - bend : 1.5 + outer * (1.6 + 0.84 * w) + bend;
      }
      valleys.push(
        THREE.MathUtils.clamp(
          0.86 +
            curled * 0.11 +
            outer * (w * 0.062 - 0.36 * peak(strap, 22)) -
            0.36 * peak(strap, 17) -
            Math.max(0, 1 - roll * 2.6) * 0.43,
          0.21,
          1.08
        )
      );
      if (id <= 0 || id >= sides) valleys[valleys.length - 1] = 0.92 + 0.05 * w - 0.28 * peak(strap, 22);
      return [rx, y, rz];
    },
    true
  );
  const colors = new Float32Array(valleys.length * 3);
  for (let i = 0; i < valleys.length; i++) colors.fill(valleys[i], i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.scale(0.001, 0.001, 0.001);
  clothFrame(g, new THREE.Matrix4(), true);
  g.userData.shared = true;
  return g;
}

// Webbing encircles the stack, leaving the two short sides open.
// A rolled return along the edges catches the light across the weave.
function band(x) {
  const cross = [
    [-17, -1.6],
    [-18.2, 0],
    [-18, 2.2],
    [-16, 3],
    [-14, 2.6],
    [14, 2.6],
    [16, 3],
    [18, 2.2],
    [18.2, 0],
    [17, -1.6],
  ];
  const g = hoops(hw, cross.length + 1, (i, j) => {
    const [w, d] = cross[j % cross.length];
    const [z, y] = corner(i, Z - 3.65 + d, Y + d, 14);
    return [x + w, Y + y, z];
  });
  const p = g.attributes.position;
  for (let j = 0; j <= cross.length; j++) {
    let l = 0;
    // Put the texture seam underneath, where the yoke joins the band.
    for (let s = 0; s < hw; s++) {
      const i = j * hw + ((s + 24) % hw);
      const prev = j * hw + ((s + 23) % hw);
      if (s) l += Math.hypot(p.getY(i) - p.getY(prev), p.getZ(i) - p.getZ(prev));
      g.attributes.uv.setXY(i, -2 - cross[j % cross.length][0] / 18.2, l * 0.001);
    }
  }
  return g;
}

function tackle() {
  const parts = [];
  for (const x of [-150, 150]) {
    const z = -55,
      y = Y * 2 + 6;
    parts.push(cast(band(x), canvas, 0.78, 0));
    // Stitched, folded tabs enclose the ends of the carrying loop.
    const tab = new THREE.BoxGeometry(32, 3.1, 19, 1, 1, 1);
    parts.push(cast(tab.translate(x, 153, 55), 0x554631, 0.81, 0));
    for (const edge of [-1, 1]) {
      parts.push(cast(new THREE.CylinderGeometry(2.7, 2.8, 1.2, 14).translate(x + edge * 11, 155, 55), brass));
    }
    const bar = (x0, z0, r, h, across, tint) => {
      const rod = new THREE.CylinderGeometry(r, r, h, 10);
      if (across) rod.rotateZ(Math.PI / 2);
      else rod.rotateX(Math.PI / 2);
      parts.push(cast(rod.translate(x0, y, z0), tint));
    };
    for (const s of [-1, 1]) {
      bar(x + 21 * s, z, 3.2, 36, false, brass);
      bar(x, z + s * 16, 3.2, 42, true, brass);
      parts.push(cast(new THREE.BoxGeometry(2, 0.6, 121).translate(x + s * 14, y - 3, 40), 0x594832, 0.74, 0));
    }
    bar(x, z + 2, 3, 42, true, 0x88663b);
    bar(x, z - 7, 2.3, 23, false, brass);
    for (const dz of [34, 58, 82]) {
      const at = z + dz;
      parts.push(cast(new THREE.TorusGeometry(3.6, 0.95, 5, 12).rotateX(Math.PI / 2).translate(x, y - 3, at), brass));
      parts.push(cast(new THREE.CylinderGeometry(3, 3, 0.5, 12).translate(x, y - 3.2, at), 0x211d14, 0.78, 0));
    }
  }
  const loop = new THREE.CatmullRomCurve3(
    [
      [-150, 150],
      [-114, 159],
      [-65, 190],
      [35, 193],
      [89, 179],
      [127, 155],
      [150, 150],
    ].map(([x, y]) => new THREE.Vector3(x, y, -LOOP.z))
  );
  parts.push(cast(new THREE.TubeGeometry(loop, 27, 5.5, 10), canvas, 0.8, 0));
  parts.push(
    cast(
      new THREE.LatheGeometry(
        [
          [5, -43],
          [7.75, -43],
          [8.9, -42],
          [9.15, -40],
          [8.4, -39],
          [8.4, -37],
          [9.1, -36],
          [9.15, -33],
          [8.45, -23],
          [8.8, 9],
          [8.6, 23],
          [9.12, 33],
          [9.12, 36],
          [8.4, 37],
          [8.4, 39],
          [9.15, 40],
          [8.9, 42],
          [7.75, 43],
          [5, 43],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        16
      )
        .rotateZ(Math.PI * 0.49)
        .translate(-LOOP.x, LOOP.y, -LOOP.z),
      0x633a24,
      0.54,
      0
    )
  );
  const wrap = fittings(parts, 'webbing_and_fasteners');
  wrap.material = braceMaterial();
  wrap.geometry.rotateY(Math.PI);
  return wrap;
}

export function makePack() {
  if (!template) {
    const mat = sealRubber(
      new THREE.MeshStandardMaterial({
        name: 'raft_pack_rubber',
        color: 0x424341,
        vertexColors: true,
        roughness: 0.7,
      })
    );
    mat.userData.shared = true;
    const body = new THREE.Mesh(bundle(), mat);
    body.name = 'raft_folded_sheet';
    body.castShadow = body.receiveShadow = true;
    template = new THREE.Group();
    template.name = 'raft_pack';
    template.add(body, tackle());
  }
  return template.clone();
}
