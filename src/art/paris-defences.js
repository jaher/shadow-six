/** M15. The game uses circular pitches at the barrier, yard and church.
 * The drawings have to clear the shaft, rails, kerbs and cart wheels.
 * Keep the names, positions and iteration order of the game pitches. */
import * as THREE from 'three';
import { parisDeckAt } from './paris-bridges.js';
import { LIFT } from './pavement/road-mesh.js';
import { streetSacks } from './street-sacks.js';
import { ironFinish, rolledSections } from './wire-stock.js';

export const checkpoints = [
  [67.56, 170.91, 0.58, 'iena'],
  [111.83, 96.99, -0.26, 'alma'],
  [179.5, 115.5, -0.06, 'alexandre'],
  [200.42, 85.18, 0.14, 'tuileries'],
  [144, 58, 0.23, 'champs'],
  [290, 75.5, 0.14, 'rivoli'],
  [334, 82.8, 0.30, 'palais'],
  [318, 58.2, 0.22, 'friedland'],
  [354, 90, 0.34, 'louvre'],
  [82, 43, 0.23, 'etoile'],
];

export const watchPosts = [
  [204, 65, 0.35, 'kerb'], [233, 84, -0.2, 'carts'],
  [176, 166, 0.05, 'monument'], [190, 118, 0.05, 'lawn'],
  [295, 99.5, 0.2, 'market'], [348.5, 105, 0.25, 'watch'],
  [44, 160, 0.55, 'square'], [122, 206, 0.56, 'bed'],
];

function at(x, z, heading, u, v) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return [x + c * u - s * v, z + s * u + c * v];
}

// At the checkpoints the old stretched stud decal hovered over the
// setts and drew cream discs on the mud below the sacks. Each head has
// a metric diameter, a shaded skirt and a worn, slightly domed top.
export function crossingStuds(world, crossings) {
  const points = [];
  for (const [x, z, length, depth, turn] of crossings) {
    for (const side of [-1, 1]) for (let i = -6; i <= 6; i++) {
      const [u, v] = at(x, z, turn, length * (38 * i - 4) / 512, depth * side * 0.3125);
      const road = world.roads?.at(u, v);
      if (road?.zone !== 'road' || parisDeckAt(world._m15BridgeDecks, u, v) != null) continue;
      const y = (world.terrain?.groundY?.(u, v) || 0) + LIFT;
      points.push([u, y, v]);
    }
  }
  if (!points.length) return null;
  const ring = [[0.071, -0.021], [0.071, 0.002], [0.054, 0.01], [0, 0.013]];
  const g = new THREE.LatheGeometry(ring.map(([x, y]) => new THREE.Vector2(x, y)), 16);
  // Remove the degenerate half of the last strip at the axis.
  const faces = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i), b = g.index.getX(i + 1), c = g.index.getX(i + 2);
    if ([a, b, c].filter(j => j % ring.length === ring.length - 1).length < 2) faces.push(a, b, c);
  }
  g.setIndex(faces);
  const c = [];
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const k = [0.05, 0.19, 0.71, 1][i % ring.length];
    c.push(k, k * 0.95, k * 0.85);
    uv.setXY(i, position.getX(i), position.getZ(i));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const m = ironFinish('ibeam', false);
  m.name = 'paris:crossing_cloute';
  m.vertexColors = true;
  const line = new THREE.InstancedMesh(g, m, points.length);
  const mat = new THREE.Matrix4();
  for (let i = 0; i < points.length; i++) {
    line.setMatrixAt(i, mat.makeRotationY(i * 2.76).setPosition(...points[i]));
  }
  line.receiveShadow = true;
  line.userData.clip = line.userData.surface = false;
  line.raycast = () => {};
  return line;
}

export function parisDefences(decks, ground) {
  const shade = new Footings();
  const walls = streetSacks(ground, shade);
  const supports = [];
  const floor = (x, z) => parisDeckAt(decks, x, z) ?? ground(x, z);
  // The two bridgeheads have a slab at the base of the tower and a
  // raised garden rim at the foot of the barrier, respectively.
  // The tower's paving has a gravel bed at 72 mm plus a translucent slab
  // inlay at 88 mm. The walking height also sees the stone pier.
  const slabs = (x, z) => Math.max(0.072, parisDeckAt(decks, x, z) ?? 0);
  const gravel = () => 0.016;
  const road = () => 0.035;
  const garden = () => 0.156;

  function checkpoint(cx, cz, turn, site) {
    const point = (u, v) => at(cx, cz, turn, u, v);
    const surface = site === 'iena' ? slabs : floor;
    // Run behind the pivot. At Alma the fence runs diagonally across the
    // pitch. Step the returns down onto the paving either side of the post.
    if (site === 'alma') {
      walls.add(...point(-0.66, -3.10), turn + 0.54, 0.65, 0.33, 0.62, 4, 0, gravel);
      walls.add(...point(0.5, -3.66), turn + 0.54, 0.85, 0.36, 0.5, 3, 0, garden);
    } else {
      walls.add(...point(0, -3.67), turn, 1.76, 0.37, 0.67, 4, 0, surface);
    }
    const mount = site === 'alma' ? 0.228 : surface(...point(0, -3.2));
    // The north kerbs are higher than the carriageway. Leave a hand's
    // breadth to the kerb instead of projecting a sack through the stone.
    let end = [0, 3.4, 0, 1.94];
    if (site === 'champs') end = [-0.12, 3.36, -0.16, 1.65];
    if (site === 'rivoli') end = [0, 3.025, -0.026, 1.86];
    if (site === 'friedland') end = [0, 2.94, -0.026, 1.8];
    if (site === 'tuileries') end = [0, 3.53, -0.14, 1.88];
    const [dx, dz, steer, length] = end;
    walls.add(...point(dx, dz), turn + steer, length, 0.39, 0.68, 4, 0,
      site === 'rivoli' || site === 'friedland' ? road : surface);

    for (const side of [-1, 1]) {
      // Bias the west obstacle away from the Colonne Morris. Keep all
      // three feet on the carriageway at the junction with the promenade.
      let x = 1.1, z = side * 2.4;
      if (site === 'louvre' && side < 0) { x = 0.41; z = -2.6; }
      if (site === 'alma' && side < 0) { x = 0.96; z = -1.94; }
      if (site === 'tuileries' && side > 0) { x = 1.09; z = 1.6; }
      if (site === 'champs' && side > 0) { x = 1.22; z = 2.34; }
      if (side > 0 && dz < 3.2) z = 2.06;
      const [ax, az] = point(x, z);
      supports.push({ x: ax, z: az, turn, surface });
      walls.add(...point(x - 0.45, z), turn - side * 0.095, 0.51, 0.303, 0.29, 2, 0, surface);
    }
    const [x, z] = point(0, -3.2);
    supports.push({ x, z, turn, surface: () => mount, pivot: true });
    shade.add(x, z, turn, mount, 0.38, 0.38);
    return mount;
  }

  function watch(x, z, turn, type) {
    // The boxes and half-circle are independent. At the garden the tree
    // grew through the crates and the lawn edge used to bisect both courses.
    let r = 1.33, length = 2.69, base = ground;
    if (type === 'parvis') { r = 1.08; length = 2.18; }
    if (type === 'kerb') { r = 1.08; length = 2.14; }
    if (type === 'carts') { r = 1.10; length = 2.02; }
    if (type === 'monument') { x += 0.85; length = 1.78; }
    if (type === 'lawn') { x += 1.43; z += 0.27; turn = 0.045; r = 1.27; length = 1.88; base = garden; }
    if (type === 'bed') { x -= 0.12; r = 1.16; length = 1.05; }
    if (type === 'market') { r = 1.24; length = 2.18; }
    // The stone inlays are translucent, with their own small reveal.
    // The bearing should reach the opaque deck under this top course.
    if (type === 'monument' || type === 'market') base = gravel;
    if (type === 'square') base = road;
    walls.add(x, z, turn, length, 0.373, 0.65, 4, r, base);
  }
  function partition() {
    walls.add(259.2, 82, Math.PI / 2, 1.46, 0.445, 0.625, 4);
  }
  function finish(parent) {
    walls.finish(parent);
    obstacles(parent, supports, shade);
    shade.finish(parent);
  }
  return { checkpoint, partition, watch, finish };
}


// Three rolled sections meet at a hub. Pin the bottom edge of each
// flange to its own foot, particularly where the setts start to climb.
// The old square rails missed their independent ground pads by up to 22 cm.
function obstacles(parent, supports, shade) {
  const { ibeam, square } = rolledSections();
  const head = new THREE.CylinderGeometry(1, 1, 1, 10);
  const mat = ironFinish('ibeam', false);
  mat.name = 'paris:hedgehog_steel';
  mat.vertexColors = true;
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  for (const { x, z, turn, surface, pivot } of supports) {
    const position = [], normal = [], uv = [], index = [], color = [];
    const y = surface(x, z);
    const phase = (x * 47.6 + z * 0.83) % 1;
    const core = new THREE.Vector3(0, 0.522, 0);
    function member(g, start, axis, w, h, d, light, seat) {
      const { position: pos, normal: N, uv: tex } = g.attributes;
      const offset = position.length / 3;
      q.setFromUnitVectors(up, axis);
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i) * w, pos.getY(i) * h, pos.getZ(i) * d).applyQuaternion(q).add(start);
        // A mitred lower end seats both flanges. Merely translating
        // the beam to the height of the shoe leaves two corners in air.
        if (seat !== undefined && pos.getY(i) === 0) v.addScaledVector(axis, (seat - v.y) / axis.y);
        position.push(v.x, v.y, v.z);
        const mud = Math.max(0, 1 - v.y * 4);
        const hub = Math.max(0, 1 - v.distanceTo(core) * 4.3);
        const k = light * (1 - 0.22 * mud - 0.37 * hub);
        color.push(k, k * (0.97 - mud * 0.14), k * (0.91 - mud * 0.25));
        v.set(N.getX(i) / w, N.getY(i) / h, N.getZ(i) / d).normalize().applyQuaternion(q);
        normal.push(v.x, v.y, v.z);
        uv.push(phase + tex.getX(i) * w / 0.3, 1.3 * phase + tex.getY(i) * h / 0.3);
      }
      for (const j of g.index.array) index.push(offset + j);
    }
    if (pivot) {
      // Two cheeks support the axle either side of the striped lifting
      // arm, leaving its first section clear through the full throat.
      const axle = new THREE.Vector3(1, 0, 0);
      const post = (u, v, w) => new THREE.Vector3(u, v, w);
      member(square, post(0, -0.006, 0), up, 0.35, 0.05, 0.35, 0.89);
      member(ibeam, post(0, 0.044, 0), up, 0.18, 0.794, 0.21, 0.98);
      member(square, post(0, 0.838, 0), up, 0.223, 0.032, 0.24, 0.92);
      member(head, post(0, 1.011, 0), axle, 0.035, 0.282, 0.035, 0.91);
      for (const side of [-1, 1]) {
        member(square, post(side * 0.081, 0.87, 0), up, 0.038, 0.237, 0.19, 1);
        member(head, post(side * 0.11, 1.011, 0), axle, 0.068, 0.022, 0.068, 1.28);
        for (const w of [-0.127, 0.127]) {
          member(head, post(side * 0.127, 0.055, w), up, 0.021, 0.022, 0.021, 1.22);
        }
      }
    } else {
      for (let j = 0; j < 3; j++) {
        const a = j * Math.PI * 2 / 3 + (phase - 0.5) * 0.13;
        const u = Math.cos(a) * 0.51, w = Math.sin(a) * 0.51;
        const foot = at(x, z, turn, u, w);
        const bottom = surface(...foot) - y;
        shade.add(...foot, turn, bottom + y, 0.22, 0.22);
        // Cut through the 9 mm translucent gravel tint on unpaved
        // streets. On a slope the centre of each plate is independent.
        const shoe = new THREE.Vector3(u, bottom - (bottom + y < 0.02 ? 0.011 : 0.006), w);
        member(square, shoe, up, 0.192, 0.044, 0.188, 0.76);
        shoe.y += 0.043;
        const axis = core.clone().sub(shoe);
        const length = axis.length();
        axis.normalize();
        member(ibeam, shoe, axis, 0.094, length * 2, 0.108, 0.91 + 0.13 * Math.sin(17 * a + phase), shoe.y);
      }
      member(square, new THREE.Vector3(0, 0.406, 0), up, 0.222, 0.232, 0.239, 0.84);
      for (const side of [-1, 1]) {
        member(square, new THREE.Vector3(0, 0.389, side * 0.125), up, 0.252, 0.266, 0.015, 0.94);
        const axis = new THREE.Vector3(0, 0, side);
        for (const u of [-0.09, 0.09]) for (const h of [-0.093, 0.093]) {
          member(head, new THREE.Vector3(u, core.y + h, side * 0.139), axis, 0.015, 0.018, 0.015, 1.15);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [key, data] of Object.entries({ position, normal, color, uv })) {
      g.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
    }
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = -turn;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = pivot ? 'paris:barrier_pivot' : 'paris:obstacle';
    mesh.userData.clip = mesh.userData.surface = false;
    mesh.raycast = () => {};
    parent.add(mesh);
  }
}


// Diffuse sky occlusion at the feet and along the wrinkles pressing
// against the pavement. One indexed draw also works on Low without GTAO.
class Footings {
  p = [];
  c = [];
  idx = [];
  add(x, z, turn, y, length, depth) {
    // The hardware rests on the opaque stone, but the pressure mark
    // belongs above any translucent inlay, including the one at Iéna.
    if (Math.hypot(x - 76, z - 174) < 13) y = Math.max(0.088, y);
    if (Math.hypot(x - 176, z - 166) < 3 || Math.hypot(x - 295, z - 99.5) < 3 ||
        Math.hypot(x - 44, z - 160) < 3 || Math.hypot(x - 383.2, z - 136.5) < 3) {
      y = Math.max(0.073, y);
    }
    const n = 16, o = this.p.length / 3;
    // Use a rounded rectangle so only the shadow beneath a straight
    // seam is shared. The pressure fades independently at the corners.
    for (const [skirt, alpha] of [[-0.068, 216], [0.008, 109], [length < 0.26 ? 0.091 : 0.155, 0]]) {
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n;
        const squircle = v => Math.sign(v) * Math.sqrt(Math.abs(v));
        const [u, v] = at(x, z, turn, (0.5 * length + skirt) * squircle(Math.cos(a)),
          (0.5 * depth + skirt) * squircle(Math.sin(a)));
        const j = this.p.length / 3;
        this.p.push(u, y + 0.003, v);
        this.c.push(2, 2, 1, alpha);
        const k = i === n - 1 ? j + 1 - n : j + 1;
        if (j >= o + n) this.idx.push(j - n, k, j, j - n, k - n, k);
        else if (i > 1) this.idx.push(o, j, j - 1);
      }
    }
  }
  finish(parent) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(this.c, 4, true));
    g.setIndex(this.idx);
    const m = new THREE.MeshBasicMaterial({ name: 'paris:pressure', transparent: true, depthWrite: false,
      vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const mesh = new THREE.Mesh(g, m);
    mesh.userData.clip = mesh.userData.surface = false;
    mesh.userData.aoExclude = true;
    mesh.raycast = () => {};
    mesh.renderOrder = 6;
    parent.add(mesh);
  }
}
