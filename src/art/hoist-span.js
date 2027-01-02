// Cold Iron. The whole deck rotates about the top arris of its inboard
// end. Coordinates in the pivot frame are across, up, out over the ditch.
import * as THREE from 'three';
import { deckBoards } from './bridge-deck.js';
import { castleMaterial, Geo } from './castle-kit.js';

const LINK = 0.14;
const UP = new THREE.Vector3(0, 1, 0);

function block(g, mat, x, y, z, w, h, d, shade) {
  g.box(mat, x, y, z, w, h, d, 0, shade, 0, { bottom: true });
}

// A housed bearing takes the free end. The height is the actual walk
// surface returned by Drawbridge.heightAt, including the fixed sill.
function sockets(g, L, W, sill, chainTo) {
  if (sill > 0) block(g, 'e05_dressed', 0, -0.2, -sill / 2, W, 0.4, sill, 0.95);
  block(g, 'field_granite_dk', 0, -0.994, L + 0.055, W + 0.22, 1.388, 0.82, 0.91);
  block(g, 'e05_dressed', 0, -0.15, L + 0.208, W + 0.1, 0.3, 0.38, 0.84);
  for (const s of [-1, 1]) {
    // Iron cheeks, pivot block and hood over the chain slot.
    const x = s * (W / 2 + 0.136);
    block(g, 'e05_dressed', x, -0.788, -0.145, 0.314, 1.69, 0.546, 0.85);
    block(g, 'iron', x, 0.107, -0.082, 0.241, 0.101, 0.29, 0.72);
    block(g, 'iron', x, chainTo, -0.014, 0.37, 0.56, 0.57, 0.76);
    block(g, 'iron', x, chainTo + 0.312, 0.077, 0.44, 0.067, 0.762, 0.96);
    for (const dx of [-0.139, 0.139]) {
      block(g, 'iron', x + dx, chainTo, 0.34, 0.068, 0.436, 0.146, 0.92);
    }
  }
}

function oak(g, L, W) {
  for (const x of [-W / 2 + 0.22, -0.7, 0.7, W / 2 - 0.22]) {
    block(g, 'timber', x, -0.195, L / 2, 0.254, 0.21, L, 0.71);
  }
  deckBoards(g, (u, w, y) => [-w, y, u], 0, L, W / 2, 0, 0.09);
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.057);
    // The outboard rub rails leave both outer lines of foot traffic on
    // the planking. Recess the hinge end for clearance at full lift.
    block(g, 'timber', x, -0.023, (L + 0.34) / 2, 0.114, 0.199, L - 0.34, 0.77);
    for (let i = 0; i < 5; i++) {
      const z = 0.49 + ((L - 0.75) * i) / 4;
      block(g, 'iron', x, -0.024, z, 0.139, 0.224, 0.084, 0.74);
      block(g, 'iron', s * (W / 2 - 0.139), -0.099, z, 0.4, 0.018, 0.086, 0.68);
    }
    // Straps shackle the hoist to the ends of both outside stringers.
    for (const y of [-0.317, -0.134]) {
      block(g, 'iron', s * (W / 2 - 0.061), y, L - 0.26, 0.401, 0.034, 0.16, 0.93);
    }
    for (let i = 0; i <= 6; i++)
      g.cyl('iron', s * (W / 2 - 0.16), -0.002, 0.16 + (i * (L - 0.33)) / 6, 0.023, 0.018, 0.009, 10, 0.95);
  }
}

// Oval links in alternating planes. Clip the link count inside the
// socket instead of stretching a pair of rods as the leaf swings.
function links() {
  const geo = new THREE.TorusGeometry(0.043, 0.012, 6, 16);
  const p = geo.attributes.position,
    tint = [],
    coat = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Duplicate vertices at theta=0 and 2π must land on the same
    // straight. Math.sin(2π) is just below zero.
    p.setY(i, y + 0.039 * THREE.MathUtils.clamp(y / 0.012, -1, 1));
    tint.push(0.92, 0.88, 0.81);
    coat.push(255, 72);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setAttribute('coat', new THREE.Uint8BufferAttribute(coat, 2, true));
  return geo;
}

function hoist(g, pivot, geo, mat, L, W, chainTo, s) {
  const x = s * (W / 2 + 0.057);
  const eye = new THREE.Mesh(geo, mat);
  eye.name = 'drawbridge:eye';
  eye.position.set(x, 0.148, L - 0.26);
  eye.castShadow = eye.receiveShadow = true;
  pivot.add(eye);
  const exit = new THREE.Vector3(s * (W / 2 + 0.136), chainTo, 0.308);
  const count = Math.ceil(Math.hypot(L, chainTo) / LINK) + 2;
  const c = new THREE.InstancedMesh(geo, mat, count);
  c.name = 'drawbridge:chain';
  c.castShadow = c.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    matrix.makeRotationY(i % 2 ? 0 : Math.PI / 2).setPosition(0, (i + 1) * LINK, 0);
    c.setMatrixAt(i, matrix);
  }
  // Bound with every link paid out. The live draw count only shrinks.
  c.computeBoundingSphere();
  g.add(c);
  return { chain: c, eye, exit };
}

function finish(g, name) {
  const iron = g.parts.get('iron');
  iron.coatFrom = 0;
  iron.damp = iron.tone.map((_, i) => Math.round(36 + 145 * Math.max(0, 1 - Math.abs(iron.pos[3 * i + 1]))));
  return g.build(name, { ground: -0.1, damp: 0.36, moss: 0.08 });
}

export function buildDrawbridgeSpan(rect, { hingeAtMinZ = true, chainTo = 6.3, sill = 0 } = {}) {
  const L = rect.w,
    W = rect.d;
  const pivot = new THREE.Group(),
    group = new THREE.Group();
  pivot.name = 'drawbridge:pivot';
  group.name = 'drawbridge_fort';
  const moving = new Geo('drawbridge_fort'),
    fixed = new Geo('drawbridge:stone');
  oak(moving, L, W);
  sockets(fixed, L, W, sill, chainTo);
  pivot.add(finish(moving, 'drawbridge:span'));
  group.add(pivot, finish(fixed, 'drawbridge:sockets'));
  group.position.set(rect.x, 0.03, rect.z + (hingeAtMinZ ? -L : L) / 2);
  if (!hingeAtMinZ) group.rotation.y = Math.PI;
  const geo = links(),
    mat = castleMaterial('iron', true);
  const hoists = [-1, 1].map((s) => hoist(group, pivot, geo, mat, L, W, chainTo, s));
  const span = { group, pivot, hoists };
  poseDrawbridge(span, 0);
  return span;
}

export function poseDrawbridge({ group, pivot, hoists }, angle) {
  pivot.rotation.x = -angle;
  pivot.updateMatrix();
  for (const { chain, eye, exit } of hoists) {
    // Both ends of this vector live in the parent frame. Transform
    // the full lug, including its height above the planks.
    chain.position.copy(eye.position).applyMatrix4(pivot.matrix);
    const dir = exit.clone().sub(chain.position);
    chain.count = Math.ceil(dir.length() / LINK);
    chain.quaternion.setFromUnitVectors(UP, dir.normalize());
  }
  group.updateMatrixWorld(true);
}
