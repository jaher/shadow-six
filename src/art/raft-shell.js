// Near canvas of the 2.7 m assault boat. Use the same centreline as
// chamber inflation. Equal arc lengths give the long straight sides
// as many seams per metre as the tight turns round the bow.
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { tubeLoop, HULL } from './raft-hull.js';
import { fittings, cast } from './raft-valve.js';

const tau = 2 * Math.PI;

function sectioning() {
  const L = tubeLoop(),
    length = [0],
    point = (i) => new THREE.Vector3().fromArray(L.P, i * 3);
  for (let i = 0; i < L.n; ++i) length.push(length[i] + point(i).distanceTo(point((i + 1) % L.n)));
  return (s) => {
    const arc = length[L.n] * (s % 1);
    let i = 0;
    while (i < L.n - 1 && length[i + 1] < arc) i++;
    const j = (i + 1) % L.n,
      d = (arc - length[i]) / (length[i + 1] - length[i]);
    function outward(k) {
      return new THREE.Vector3(L.N[k * 2], 0, L.N[k * 2 + 1]);
    }
    return { a: point(i).lerp(point(j), d), side: outward(i).lerp(outward(j), d).normalize() };
  };
}

// Keep the ramped floor (including its authored rim) and the thwart.
// This particular export orders the 40×12 skin first, then the floor,
// thwart and individual rectangular rubbing strips. Other exports keep
// their source mesh, including the lightweight distant boat.
function skin(o, sample) {
  const g = o.geometry,
    p = g.attributes.position;
  const start = 40 * 12 * 4,
    end = start + 40 + 60;
  if (p.count !== 3172 || g.index?.count !== 4830) return;
  const pos = [],
    uv = [],
    col = [],
    indices = [];
  const v = new THREE.Vector3(),
    inv = o.matrixWorld.clone().invert();
  const steps = 112,
    sides = 24;
  for (let i = 0; i < steps; i++) {
    const { a, side } = sample(i / steps);
    for (let j = 0; j < sides; j++) {
      const phi = (tau * j) / sides,
        r = Math.cos(phi),
        y = Math.sin(phi);
      const strake = j === sides - 1;
      v.copy(a).addScaledVector(side, r * (HULL.R + (strake ? 0.009 : 0)));
      v.y += y * HULL.R;
      v.applyMatrix4(inv);
      pos.push(...v.toArray());
      uv.push((i * 9) / steps, j / sides);
      const ao = (strake ? 0.53 : 1) * (0.89 - 0.32 * Math.max(0, -r) * Math.max(0, 0.45 - y));
      col.push(0.99 * ao, 0.95 * ao, 0.9 * ao);
      const next = (i + 1) % steps,
        h = (j + 1) % sides;
      const x = i * sides + j,
        w = next * sides + j,
        e = i * sides + h,
        n = next * sides + h;
      indices.push(x, w, e, e, w, n);
    }
  }
  const off = pos.length / 3 - start;
  const { color: c, uv: t } = g.attributes;
  for (let i = start; i < end; i++) {
    pos.push(p.getX(i), p.getY(i), p.getZ(i));
    col.push(c.getX(i), c.getY(i), c.getZ(i));
    uv.push(t.getX(i), t.getY(i));
  }
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i);
    if (a < start || a >= end) continue;
    indices.push(off + a, off + g.index.getX(i + 1), off + g.index.getX(i + 2));
  }
  const canvas = new THREE.BufferGeometry();
  canvas.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  canvas.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  canvas.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  canvas.setIndex(indices);
  canvas.computeVertexNormals();
  replace(o, canvas);
  // The baked UV2 on the 40-panel tube no longer applies. The
  // continuous reference-space coating supplies the normal variation.
  o.material.aoMap = null;
}

function replace(o, g) {
  g.userData.shared = true;
  setGameplayGeometry(g, gameplayGeometry(o.geometry));
  o.geometry = g;
}

function seats(o) {
  // Reserve the central bay for the removable CO2 manifold. The two
  // check valves sit clear of the hand rests and splash line.
  const pieces = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Vector3(0.434 * s, 0.297, -0.66 * s);
    const stem = (profile, tint, m, r) => {
      const g = new THREE.LatheGeometry(
        profile.map(([x, y]) => new THREE.Vector2(x, y)),
        20
      );
      pieces.push(cast(g.translate(p.x * 1000, p.y * 1000, p.z * 1000), tint, r, m));
    };
    stem(
      [
        [0, -24],
        [39, -23],
        [42, -6],
        [38, 3],
        [27, 9],
        [0, 10],
      ],
      0x413729,
      0.05,
      0.74
    );
    stem(
      [
        [19, 7],
        [21, 9],
        [20, 14],
        [16, 16],
        [0, 16],
      ],
      0xb69558,
      0.81,
      0.34
    );
    stem(
      [
        [12, 14],
        [12, 21],
        [11, 23],
        [0, 23],
      ],
      0x443e32,
      0.42,
      0.56
    );
  }
  const caps = fittings(pieces, 'valve caps');
  replace(o, caps.geometry.applyMatrix4(o.matrixWorld.clone().invert()));
  o.material = caps.material;
}

// Suspend the hemp line from stitched keepers. The same loop describes
// the cord and the mouths of the keepers, including on the lifted bow.
function lifeline(rope, pads, at) {
  const anchors = 10;
  function loop(t) {
    const ring = at(t);
    const drop = Math.sin(Math.PI * (t * anchors - 0.5)) ** 2;
    const phi = 0.87 - 0.436 * drop;
    ring.axis = ring.side.clone().multiplyScalar(Math.cos(phi));
    ring.axis.y = Math.sin(phi);
    ring.tip = ring.a.clone().addScaledVector(ring.axis, HULL.R + 0.018 + 0.01 * drop);
    return ring;
  }
  const path = Array.from({ length: anchors * 12 }, (_, j) => loop(j / (anchors * 12)).tip);
  const yarn = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, true), anchors * 16, 0.0074, 7, true);
  const p = yarn.attributes.position,
    uv = yarn.attributes.uv;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const strand = uv.getX(i) * 103 + uv.getY(i) * 3;
    const shadow = 0.69 + 0.16 * Math.cos(tau * strand);
    colors.push(shadow, 0.83 * shadow, 0.57 * shadow);
    uv.setXY(i, uv.getX(i) * 16, uv.getY(i) * 0.4);
  }
  yarn.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  replace(rope, yarn.applyMatrix4(rope.matrixWorld.clone().invert()));
  rope.material.aoMap = null;

  const taps = [];
  for (let j = 0; j < anchors; j++) {
    const { axis, tip, side } = loop((j + 0.5) / anchors);
    const tangent = new THREE.Vector3(-side.z, 0, side.x);
    const basis = new THREE.Matrix4().makeBasis(tangent, axis, tangent.clone().cross(axis));
    basis.setPosition(tip.multiplyScalar(1000));
    const patch = new THREE.LatheGeometry(
      [
        [0, -43],
        [45, -33],
        [43, -24],
        [37, -16],
        [25, -13],
        [15, -11],
        [0, -10],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      16
    ).scale(1, 1, 1.14);
    const eye = new THREE.TorusGeometry(13, 5, 6, 14).rotateY(Math.PI * 0.5);
    taps.push(cast(patch.applyMatrix4(basis), 0x433d32, 0.74, 0), cast(eye.applyMatrix4(basis), 0x9a8156, 0.51, 0.75));
  }
  const cleats = fittings(taps, 'line keepers');
  replace(pads, cleats.geometry.applyMatrix4(pads.matrixWorld.clone().invert()));
  pads.material = cleats.material;
}

export function fitCells(root) {
  let sample, rope, pads;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name;
    if (name?.startsWith('kit:canvas')) skin(o, (sample ||= sectioning()));
    if (name?.startsWith('kit:hessian') && o.geometry.attributes.position.count === 664) rope = o;
    if (name === 'kit:veh_paint' && o.geometry.attributes.position.count === 24) pads = o;
    if (name === 'veh:black' && o.geometry.attributes.position.count === 96) seats(o);
  });
  if (rope && pads && sample) lifeline(rope, pads, sample);
}
