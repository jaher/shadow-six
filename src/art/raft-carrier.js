// The Marine carries the boat as a stack of folded cotton with a
// continuous sleeve, two webbing straps and a hand loop. The pile
// runs up his spine so the narrow side clears his elbows.
import * as THREE from 'three';
import { clothFrame, sealRubber } from './raft-fabric.js';
import { fittings, cast } from './raft-valve.js';

export const PACK = Object.freeze({ w: 0.475, h: 0.15, d: 0.217 });
// The sleeve points outboard on the left to leave room for his wrist.
export const LOOP = Object.freeze({ x: 13, y: 193, z: -55 });
const X = PACK.w * 500,
  Y = PACK.h * 500,
  Z = PACK.d * 500;
const hw = 32,
  canvas = 0x938671,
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

function bundle() {
  const layers = 5;
  const unit = (2 * Y) / layers;
  const g = hoops(
    hw,
    1 + 6 * layers,
    (k, row) => {
      const d = row / 6;
      const end = row === 0 || row === 6 * layers;
      const y = d * unit;
      const dip = 7 * (0.5 + 0.5 * Math.cos(d * Math.PI * 2)) + (end ? 8 : 0);
      const [x, z] = corner(k, X - dip, Z - dip, 31);
      const fold = Math.sin(x * 0.039 + z * 0.013 + d * 0.9) + 0.4 * Math.sin(z * 0.079 - d);
      return [x + 2 * fold, y + (end ? 0.52 : 2.4) * fold, z + 1.1 * fold];
    },
    true
  );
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
  return hoops(hw, cross.length + 1, (i, j) => {
    const [w, d] = cross[j % cross.length];
    const [z, y] = corner(i, Z + d, Y + d, 14);
    return [x + w, Y + y, z];
  });
}

function tackle() {
  const parts = [];
  for (const x of [-150, 150]) {
    const z = -55,
      y = Y * 2 + 6;
    parts.push(cast(band(x), canvas, 0.82, 0));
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
      new THREE.CylinderGeometry(9.2, 9.2, 87, 14).rotateZ(Math.PI * 0.49).translate(-LOOP.x, LOOP.y, -LOOP.z),
      0x60422c,
      0.58,
      0
    )
  );
  const wrap = fittings(parts, 'webbing_and_fasteners');
  wrap.geometry.rotateY(Math.PI);
  return wrap;
}

export function makePack() {
  if (!template) {
    const mat = sealRubber(
      new THREE.MeshStandardMaterial({
        name: 'raft_pack_rubber',
        color: 0x444743,
        roughness: 0.7,
      })
    );
    mat.userData.shared = true;
    const body = new THREE.Mesh(bundle(), mat);
    body.castShadow = body.receiveShadow = true;
    template = new THREE.Group();
    template.name = 'raft_pack';
    template.add(body, tackle());
  }
  return template.clone();
}
