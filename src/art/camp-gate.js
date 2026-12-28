/** Wire leaves for a full-width camp entrance. The library gate includes
 * opaque wall wings, but the game's entire opening is an iron mesh gate.
 * Keep that GLB's measurement geometry, door timing and loading hooks. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layoutOf } from '../world/breakables.js';
import { navProxy } from './ruin-kit.js';
import { WireBuffer, wireMaterial, wireMesh } from './barbed-wire.js';
import { ironFinish, footingFinish } from './wire-stock.js';
import { dressingMaterial } from './dressing.js';

function batch(root, name, parts, material) {
  const mesh = new THREE.Mesh(mergeGeometries(parts), material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  for (const g of parts) g.dispose();
}

// 30 cm rolled stock. Use an integer number of turns round the pipe.
// V is continuous along it, even when the door swings.
function tube(a, b, r, sides = 12) {
  const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), len = v.length();
  const g = new THREE.CylinderGeometry(r, r, len, sides);
  const { uv, normal } = g.attributes;
  for (let i = 0; i < uv.count; i++) {
    const cap = Math.abs(normal.getY(i)) > .99, t = uv.getY(i) * (cap ? 2 * r : len) / .30;
    uv.setXY(i, uv.getX(i) * (cap ? 2 * r / .30 : 1) + t * .13, t + a[0] + a[1]);
  }
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

// Opposed galvanized strands on either side of the lacing. Use the
// perimeter wire's cylinder lighting and pixel coverage, never a solid card.
function weave(w, h) {
  const buf = new WireBuffer(), pitch = .114, slope = .68;
  for (const sign of [-1, 1]) {
    for (let off = -slope * h + pitch * .5; off < w; off += pitch) {
      const y0 = Math.max(0, -off / slope), y1 = Math.min(h, (w - off) / slope);
      const end = y => [sign * (off + slope * y - w / 2), y - h / 2, sign * .0017];
      buf.strand([end(y0), end(y1)], { r: .0017, rust: .31, sway: 0, arc0: off });
    }
  }
  return wireMesh(buf.geometry(), wireMaterial('desert', { local: true }), 'camp:diamond');
}

function leaf(layout, slot, steel) {
  const g = new THREE.Group(), members = [];
  const x = layout.hinges.find(h => h.leaf === slot).at[0];
  g.name = 'camp:wing:' + slot;
  g.position.x = x;
  const side = Math.sign(x);
  for (const p of layout.pieces) {
    if (p.leaf !== slot) continue;
    const [u, y, z] = p.c, [a, b, r] = p.h, cx = u - x;
    if (p.kind === 'mesh') {
      const sheet = weave(2 * a + .018, 2 * b + .018);
      sheet.position.set(cx, y, z);
      g.add(sheet);
      for (const s of [-1, 1]) {
        // The braces sit on opposite faces of the lacing.
        members.push(tube([cx - a, y - b * s, s * .015], [cx + a, y + b * s, s * .015], .011));
      }
    } else if (a > b) members.push(tube([cx - a, y, z], [cx + a, y, z], r));
    else members.push(tube([cx, y - b - .025, z], [cx, y + b + .025, z], r));
  }
  for (const h of layout.hinges.filter(j => j.leaf === slot)) {
    const y = h.at[1];
    members.push(tube([0, y - .058, 0], [0, y + .058, 0], .024));
    members.push(tube([0, y, .024], [-side * .24, y, .024], .014));
  }
  const latch = -x + side * .072;
  members.push(tube([latch, 1, .038], [latch, 1.22, .038], .024));
  members.push(tube([latch - side * .066, 1.11, .041], [latch + side * .16, 1.11, .041], .021));
  batch(g, 'camp:frame', members, steel);
  return g;
}

// A chamfered concrete shoe extends back into the broken wall. Its
// inner face stays outside the clear opening, including when fully open.
function shoe(x, width) {
  const g = new THREE.CylinderGeometry(.89, 1, .88, 8, 1, false, Math.PI / 8);
  const { position: a, uv } = g.attributes, col = [];
  const side = Math.sign(x);
  for (let i = 0; i < a.count; i++) {
    const u = a.getX(i) * width * .54, y = a.getY(i) + .31, z = a.getZ(i) * .272;
    a.setXYZ(i, x + side * (width * .5 - .024) + u, y, z);
    const shade = y < 0 ? .49 : .9;
    col.push(shade, shade * .91, shade * .72);
    uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * .88);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function dressCampGate(lib, p) {
  const layout = layoutOf({ ...p, type: 'gate' }), root = lib.object3d;
  const asset = root.getObjectByProperty('name', 'building:' + lib.asset + ':' + p.id);
  if (!asset || layout?.kind !== 'wire' || layout.leaves !== 2) return;
  navProxy(asset);
  const prior = asset.userData.onLodAttached;
  asset.userData.onLodAttached = (n, level) => { prior?.(n, level); navProxy(level); };
  const gate = new THREE.Group();
  gate.name = 'camp:portal';
  gate.userData.clip = false;
  const steel = ironFinish('pipe', true), concrete = footingFinish(), fixed = [], feet = [];
  steel.userData.shared = concrete.userData.shared = false;
  const wings = [leaf(layout, 0, steel), leaf(layout, 1, steel)];
  gate.add(...wings);
  const posts = layout.pieces.filter(q => q.kind === 'post');
  for (const q of posts) {
    const [x, y] = q.c, [r, half] = q.h;
    fixed.push(tube([x, -.16, 0], [x, y + half, 0], r, 16));
    feet.push(shoe(x, x < 0 ? .84 : .27));
    for (const joint of layout.hinges.filter(j => Math.sign(j.at[0]) === Math.sign(x))) {
      const [u, h] = joint.at;
      fixed.push(tube([x, h - .034, 0], [x, h + .034, 0], r + .009));
      fixed.push(tube([x, h - .072, 0], [u, h - .072, 0], .018));
    }
  }
  const left = posts[0].c[0], right = posts[1].c[0], bottom = p.h + .139, top = bottom + .324;
  for (const y of [bottom, top]) fixed.push(tube([left, y, 0], [right, y, 0], .045));
  for (let i = 0; i < 24; i++) {
    const x = left + (right - left) * i / 24;
    fixed.push(tube([x, i % 2 ? top : bottom, 0], [x + (right - left) / 24, i % 2 ? bottom : top, 0], .015, 8));
  }
  batch(gate, 'camp:header', fixed, steel);
  batch(gate, 'camp:footings', feet, concrete);
  const roof = new THREE.BoxGeometry(right - left + .15, .036, .66).rotateX(.08).translate(0, top + .06, 0);
  const uv = roof.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (right - left), uv.getY(i) * .66);
  batch(gate, 'camp:coping', [roof], dressingMaterial('corrGalv'));
  root.add(gate);
  const original = lib.setDoorOpen;
  lib.setDoorOpen = root.userData.setDoorOpen = (id, t, sign) => {
    original(id, t, sign);
    const angle = Math.PI / 2 * THREE.MathUtils.clamp(t, 0, 1);
    wings[0].rotation.y = angle;
    wings[1].rotation.y = -angle;
  };
}

// Compress only the rendered return into the adjoining west footing.
// Preserve its climb line, contact between courses and every proxy.
export function fitCampReturn(root, p, mission) {
  const gate = mission?.structures?.find(g => g.variant === 'mesh_iron_roofed' && p.clipAllow?.includes(g.id));
  if (!gate) return;
  const c = Math.cos(gate.rot), s = Math.sin(gate.rot);
  const along = (a, i) => (a.getX(i) - gate.x) * c + (a.getZ(i) - gate.z) * s;
  const start = -gate.w / 2 - 2.3, finish = -gate.w / 2 - .11;
  const affected = [];
  let max = -Infinity;
  root.traverse(n => {
    if (!n.isMesh || n.userData.clip !== false || n.userData.navProxy) return;
    const a = n.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) max = Math.max(max, along(a, i));
    affected.push(n.geometry);
  });
  if (max <= finish) return;
  const k = (finish - start) / (max - start) - 1;
  for (const g of affected) {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const step = k * Math.max(0, along(a, i) - start);
      a.setXYZ(i, a.getX(i) + step * c, a.getY(i), a.getZ(i) + step * s);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
}
