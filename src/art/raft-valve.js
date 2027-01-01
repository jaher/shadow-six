// Portable inflator on the crown of the working cell. The toggle and
// its lanyard use the solved fingers, including while the tube moves.
// The valve, toggle and cord each take one batch. Dimensions in mm.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { Vector3, Matrix4, MathUtils, Mesh, BufferAttribute } = THREE;
const seat = 0x292421,
  boot = 0x493e30,
  brass = 0xb28b51,
  edge = 0xe2bc7b;
const vec = () => new Vector3();
const work = vec(),
  first = vec(),
  grip = vec(),
  pull = vec();
const axis = vec(),
  up = vec(),
  shaft = vec(),
  mat = new Matrix4();
let stock;

// Two more vertex channels give the stamped head, vulcanised skirt
// and oiled wood different responses to light with one material.
export function cast(g, tint, rough = 0.41, metal = 0.78) {
  const p = g.attributes.position;
  const rgb = new Float32Array(3 * p.count);
  const mr = new Uint8Array(2 * p.count);
  const c = new THREE.Color(tint);
  for (let i = 0; i < p.count; ++i) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const patina = Math.sin(0.14 * x + 0.31 * z) * Math.cos(y * 0.34 - z * 0.16);
    work
      .set(c.r, c.g, c.b)
      .multiplyScalar(0.96 + patina * 0.22)
      .toArray(rgb, i * 3);
    mr[i * 2] = 255 * (rough + 0.08 * patina);
    mr[i * 2 + 1] = 255 * metal;
  }
  g.setAttribute('color', new BufferAttribute(rgb, 3));
  g.setAttribute('finish', new BufferAttribute(mr, 2, true));
  return g;
}

function turned(p, n = 36) {
  return new THREE.LatheGeometry(
    p.map(([r, y]) => new THREE.Vector2(r, y)),
    n
  );
}

function combine(bits) {
  const g = mergeGeometries(bits);
  g.scale(0.001, 0.001, 0.001);
  g.userData.shared = true;
  return g;
}

function tooling() {
  if (stock) return stock;
  const alloy = new THREE.MeshStandardMaterial({ vertexColors: true });
  alloy.onBeforeCompile = (sh) => {
    sh.vertexShader =
      'attribute vec2 finish; varying vec2 wear;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nwear=finish;');
    sh.fragmentShader =
      'varying vec2 wear;\n' +
      sh.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor=wear.g; roughnessFactor=wear.r;'
      );
  };
  alloy.userData.shared = true;
  const gasket = turned([
    [0, -24],
    [51, -24],
    [64, -14],
    [63, -7],
    [53, 0],
    [43, 5],
    [42, 8],
    [34, 11],
    [0, 12],
  ]);
  const stem = turned([
    [28, 4],
    [31, 9],
    [31, 14],
    [29, 16],
    [23, 16],
    [22, 19],
    [22, 30],
    [0, 30],
  ]);
  const top = turned(
    [
      [24, 21],
      [27, 22],
      [28, 24],
      [28, 31],
      [26, 34],
      [20, 34],
      [19, 32],
      [10, 32],
      [8, 37],
      [0, 37],
    ],
    64
  );
  const pos = top.attributes.position;
  for (let i = 0; i < pos.count; ++i) {
    if (Math.floor(i / 10) % 2 && (i % 10 === 2 || i % 10 === 3))
      pos.setXYZ(i, pos.getX(i) * 0.934, pos.getY(i), pos.getZ(i) * 0.934);
  }
  top.computeVertexNormals();
  const pieces = [
    cast(gasket, boot, 0.74, 0.02),
    cast(stem, brass),
    cast(top, edge, 0.28),
    cast(
      turned([
        [8, 34],
        [8, 39],
        [6, 40],
        [0, 40],
      ]),
      brass
    ),
    cast(new THREE.BoxGeometry(10, 0.3, 2).translate(0, 40, 0), seat),
    cast(
      turned([
        [50, -5],
        [50, 2],
        [48, 3],
        [45, 2],
        [43, -4],
      ]),
      seat,
      0.6,
      0.13
    ),
    cast(
      turned([
        [24, 16],
        [25, 17],
        [25, 20],
        [23, 21],
      ]),
      seat,
      0.54,
      0.09
    ),
    cast(new THREE.TorusGeometry(20, 1, 6, 32).rotateX(Math.PI / 2).translate(0, 33, 0), brass),
    cast(new THREE.TorusGeometry(7, 2.6, 8, 20).translate(0, 24, -31), edge),
  ];
  for (let i = 0; i < 6; ++i) {
    const a = (i * Math.PI) / 3;
    pieces.push(
      cast(
        turned(
          [
            [3, 4],
            [3.4, 9],
            [2.3, 11],
            [0, 12],
          ],
          10
        ).translate(37 * Math.sin(a), 0, 37 * Math.cos(a)),
        brass,
        0.48
      )
    );
  }
  const spindle = turned(
    [
      [0, -46],
      [7, -46],
      [10, -42],
      [12, -32],
      [10, -12],
      [10, 12],
      [12, 32],
      [10, 42],
      [7, 46],
      [0, 46],
    ],
    16
  );
  const toggle = combine([
    cast(spindle.rotateZ(Math.PI / 2), 0x985131, 0.58, 0),
    ...[-37, 0, 37].map((x) =>
      cast(
        turned(
          [
            [9, -4],
            [12, -3],
            [12, 3],
            [9, 4],
          ],
          16
        )
          .rotateZ(Math.PI / 2)
          .translate(x, 0, 0),
        brass
      )
    ),
  ]);
  const wire = cast(new THREE.CylinderGeometry(2.55, 2.55, 1, 7, 10, true), 0xb69965, 0.65, 0.08);
  return (stock = { alloy, valve: combine(pieces), toggle, wire });
}

function part(g, label, parent) {
  const m = new Mesh(g, stock.alloy);
  m.name = label;
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function fittings(pieces, label) {
  const m = new Mesh(combine(pieces), tooling().alloy);
  m.name = label;
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function inflator(scene) {
  const { valve, toggle, wire } = tooling();
  const root = new THREE.Group();
  root.name = 'portable_inflator';
  const plate = part(valve, 'charging_port', root);
  const peg = part(toggle, 'ripcord', root);
  const line = part(wire.clone(), 'lanyard', root);
  line.frustumCulled = false;
  scene.add(root);
  return {
    root,
    plate,
    peg,
    line,
    dispose() {
      root.removeFromParent();
      line.geometry.dispose();
    },
  };
}

const v = vec(),
  cross = vec(),
  side = vec(),
  d = vec(),
  a = vec(),
  b = vec();
function cord(g, from, to, f, scale, load) {
  const base = stock.wire.attributes.position;
  const { position, normal } = g.attributes;
  d.subVectors(to, from);
  for (let j = 0; j <= 10; j++) {
    const s = 0.1 * j;
    const slack = 0.009 * scale * (1 - load);
    v.lerpVectors(from, to, s).addScaledVector(f, -slack * Math.sin(Math.PI * s));
    a.copy(d)
      .addScaledVector(f, -Math.PI * slack * Math.cos(Math.PI * s))
      .normalize();
    cross.set(0, 1, 0);
    if (Math.abs(a.y) > 0.95) cross.set(1, 0, 0);
    side.crossVectors(cross, a).normalize();
    cross.crossVectors(a, side);
    for (let k = 0; k < 8; k++) {
      const i = j * 8 + k;
      b.copy(side).multiplyScalar(base.getX(i)).addScaledVector(cross, base.getZ(i)).normalize();
      normal.setXYZ(i, b.x, b.y, b.z);
      b.multiplyScalar(0.00255 * scale).add(v);
      position.setXYZ(i, b.x, b.y, b.z);
    }
  }
  normal.needsUpdate = position.needsUpdate = true;
}

export function workValve(unit, B, F, pose) {
  const { root, plate, peg, line } = unit;
  const { pos, offset, squeeze, twist, scale, tug } = pose;
  root.visible = scale > 0.001;
  if (!root.visible) return;
  plate.position.copy(pos).addScaledVector(F.u, offset);
  plate.scale.setScalar(scale);
  plate.quaternion.setFromRotationMatrix(mat.makeBasis(F.l, F.u, F.f));
  plate.rotateY(0.81 * twist - 0.46);
  first.set(0, 0.024, -0.034).applyQuaternion(plate.quaternion).multiplyScalar(scale).add(plate.position);

  // The pull rests against the skirt. As his fingers close the cord
  // stretches to the first joint, then drops back when he lets go.
  grip.setFromMatrixPosition(B.middle_01_l.matrixWorld);
  axis.setFromMatrixPosition(B.pinky_01_l.matrixWorld);
  work.setFromMatrixPosition(B.index_01_l.matrixWorld);
  axis.sub(work).normalize();
  const carry = MathUtils.smoothstep(squeeze, 0.05, 0.7);
  shaft.copy(F.l).addScaledVector(F.f, 0.45).normalize().lerp(axis, carry).normalize();
  up.crossVectors(F.f, shaft).normalize();
  work.crossVectors(shaft, up);
  grip
    .addScaledVector(up, -0.036 - 0.058 * (1 - squeeze))
    .addScaledVector(work, (-0.031 - 0.005 * tug) * MathUtils.smoothstep(squeeze, 0.78, 0.975));
  peg.position
    .copy(plate.position)
    .addScaledVector(F.l, -0.014 * scale)
    .addScaledVector(F.f, -0.083 * scale)
    .addScaledVector(F.u, 0.019 * scale)
    .lerp(grip, carry)
    .addScaledVector(F.l, 0.021 * carry * (1 - MathUtils.smoothstep(squeeze, 0.59, 0.898)))
    .addScaledVector(F.f, 0.033 * Math.sin(Math.PI * carry));
  peg.quaternion.setFromRotationMatrix(mat.makeBasis(shaft, up, work));
  peg.scale.set(scale, 0.751 * scale, 0.751 * scale);
  cord(
    line.geometry,
    first,
    pull
      .copy(peg.position)
      .addScaledVector(shaft, -0.044 * scale)
      .addScaledVector(work, 0.004 * scale),
    F.f,
    scale,
    tug
  );
  root.updateMatrixWorld(true);
}
