import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { due, runSliced } from '../engine/slice.js';

// build_exact_paris puts a square pavilion or 12-sided rotunda across a few
// shop corners. Measure the vertical faces of their projecting stone bands.
// The edge from BR to BL leaves the exterior on its right in ground plan.
function* cornerBands(m, walls) {
  const p = m.geometry.attributes.position, ids = m.geometry.index?.array;
  if (!ids) return;
  const a = new Vector3(), b = new Vector3(), e = m.matrixWorld.elements;
  for (let i = 0; i + 5 < ids.length; i += 6) {
    if ((i & 4095) === 0 && due()) yield;
    const y0 = p.getY(ids[i]), y = y0 * e[5] + e[13];
    if (y < 2.11 || y > 2.61) continue;
    const h = (p.getY(ids[i + 1]) - y0) * e[5];
    if (Math.abs(h - .18) > .009 && Math.abs(h - .22) > .009) continue;
    a.fromBufferAttribute(p, ids[i]).applyMatrix4(m.matrixWorld);
    b.fromBufferAttribute(p, ids[i + 5]).applyMatrix4(m.matrixWorld);
    if (Math.abs(b.y - y) > .008) continue;
    const length = h < .20 ? 3.76 : 2 * 2.20 * Math.sin(Math.PI / 12);
    if (Math.abs(a.distanceTo(b) - length) > .012) continue;
    walls.push({ x: a.x, z: a.z, dx: b.x - a.x, dz: b.z - a.z });
  }
}

// Intersect each band with the strip from the boiserie to the leading edge.
// Retain the largest usable part of the original opening with room for trim.
function clearSpan(s, walls, front) {
  let left = -s.w / 2, right = s.w / 2;
  for (const wall of walls) {
    const x = wall.x - s.x, z = wall.z - s.z;
    if (Math.abs(x) > s.w / 2 + 5 || Math.abs(z) > s.w / 2 + 5) continue;
    const d = x * s.nx + z * s.nz, dd = wall.dx * s.nx + wall.dz * s.nz;
    if (Math.abs(dd) < 1e-5) continue;
    const t = (.12 - d) / dd, u = (front - d) / dd;
    const a = Math.max(0, Math.min(t, u)), b = Math.min(1, Math.max(t, u));
    if (a > b) continue;
    const l = x * s.nz - z * s.nx, dl = wall.dx * s.nz - wall.dz * s.nx;
    const lo = l + Math.min(a * dl, b * dl), hi = l + Math.max(a * dl, b * dl);
    if (hi < left - .075 || lo > right + .075) continue;
    if (dd > 0) left = Math.max(left, hi + .075);
    else right = Math.min(right, lo - .075);
  }
  const w = right - left;
  if (w >= .6 && w < s.w) return { w, shift: (left + right) * .5 };
}

function trim(s, limit) {
  if (!limit) return false;
  s.x += s.nz * limit.shift;
  s.z -= s.nx * limit.shift;
  s.w = Math.min(s.w, limit.w);
  return true;
}

// Mesh and six-vertex offset also identify the same sign after a draw-buffer
// clone. Weak keys let the template and its measurements leave the cache together.
const limits = new WeakMap();
export function fitParisFrontage(sign) {
  return trim(sign, limits.get(sign.mesh)?.get(sign.i));
}

// Read the original letter boards before their trim is fitted. The painted
// faces stand 215 mm proud of the wall plus 5 mm of coplanar separation.
function signs(m, list, walls) {
  const spans = new Map();
  const p = m.geometry.attributes.position, a = new Vector3(), b = new Vector3();
  for (let i = 0; i + 5 < p.count; i += 6) {
    a.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
    b.fromBufferAttribute(p, i + 1).applyMatrix4(m.matrixWorld);
    const w = a.distanceTo(b), nx = (a.z - b.z) / w, nz = (b.x - a.x) / w;
    const s = { x: (a.x + b.x) / 2 - .22 * nx, z: (a.z + b.z) / 2 - .22 * nz, w, nx, nz };
    s.limit = clearSpan(s, walls, .57);
    if (s.limit) spans.set(i, s.limit);
    list.push(s);
  }
  if (spans.size) limits.set(m, spans);
}

function mount(p, boards) {
  let best, distance = 4;
  for (const s of boards) {
    const x = s.x - p.x, z = s.z - p.z;
    if (s.nx * p.nx + s.nz * p.nz < .999 || Math.abs(x * p.nx + z * p.nz) > .024) continue;
    const d = Math.abs(x * p.nz - z * p.nx);
    if (d < distance) { best = s; distance = d; }
  }
  return best;
}

// Each piece is a cross-section [projection from wall, height, V], extruded
// along the shop. Carry each stripe continuously over the nose and the hem.
function fabric(m) {
  const pos = [], uv = [], idx = [], v = new Vector3(), inv = m.matrixWorld.clone().invert();
  const stripe = !m.material.name.endsWith('cafe_awning');
  const repeat = m.material.map?.repeat.x || (stripe ? 2 : 1);
  function cut(s, path, roll) {
    const pairs = Math.round(s.w / .286);
    const span = (stripe ? pairs / 8 : s.w / 1.4) / repeat;
    function put(side, [depth, y, t], u = side * span) {
      const offset = (side - .5) * s.w;
      v.set(s.x + depth * s.nx - offset * s.nz, y, s.z + depth * s.nz + offset * s.nx).applyMatrix4(inv);
      pos.push(v.x, v.y, v.z);
      uv.push(u, t);
    }
    const n = path.length;
    for (let i = 0; i < (roll ? n : n - 1); i++) {
      const a = path[i], b = path[i + 1] ?? [path[0][0], path[0][1], 0], k = pos.length / 3;
      put(0, a); put(1, a); put(1, b); put(0, b);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    if (roll) {
      for (let side = 0; side < 2; side++) {
        const base = pos.length / 3;
        for (const [d, y] of path) put(side, [d, y, .5 + (y - path[0][1]) * 2], .012 + (d - .45) * .1);
        for (let i = 1; i + 1 < n; i++) {
          if (side) idx.push(base, base + i + 1, base + i);
          else idx.push(base, base + i, base + i + 1);
        }
      }
    }
  }
  function finish() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.userData.parisAwning = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    setGameplayGeometry(g, gameplayGeometry(m.geometry));
    m.geometry = g;
  }
  return { cut, finish };
}

function fit(m, far, boards, walls) {
  // add_sloped_awning exports four indexed quads per shade, top first.
  const p = m.geometry.attributes.position, ids = m.geometry.index?.array;
  if (!ids || ids.length % 24) return;
  const a = new Vector3(), b = new Vector3(), cloth = fabric(m);
  for (let i = 0; i < ids.length; i += 24) {
    a.fromBufferAttribute(p, ids[i]).applyMatrix4(m.matrixWorld);
    b.fromBufferAttribute(p, ids[i + 1]).applyMatrix4(m.matrixWorld);
    const w = a.distanceTo(b), nx = (b.z - a.z) / w, nz = (a.x - b.x) / w;
    if (w < 1 || Math.abs(b.y - a.y) > .01) return;
    const bay = { x: (a.x + b.x) / 2 - .07 * nx, z: (a.z + b.z) / 2 - .07 * nz, w, nx, nz };
    if (!far && a.y < 2.1) {
      // Low and medium shops have insufficient headroom under the lettering.
      // Seat the rolled canvas on its upper moulding, just under the slab.
      const board = mount(bay, boards);
      if (!board) return;
      const s = { ...board };
      trim(s, s.limit);
      const low = a.y < 1.9, y = low ? 2.31 : 2.36;
      const width = Math.min(w, s.w - .06, 13.6 * (low ? .240 : .325) - .06);
      // Keep the underside on the front bead at .492 m, ahead of the
      // tapered corbels. Close both ends above the sign returns.
      cloth.cut({ ...s, w: width }, [
        [.489, y + .010, 1], [.508, y + .028, .875], [.533, y + .030, .75],
        [.552, y + .014, .625], [.552, y - .011, .5], [.532, y - .029, .375],
        [.491, y - .032, .25], [.478, y - .015, .125],
      ], true);
    } else {
      // Both faces use the original DoubleSide cloth. Keep the front bar
      // short of the lamp shafts at 0.68 m and above the raised pavement.
      const top = far ? a.y - .026 : 2.181, hem = far ? 2.106 + (a.y - 2.17) * .25 : 2.112;
      const front = far ? .765 : .558, lip = hem + (far ? .028 : .035);
      trim(bay, clearSpan(bay, walls, front + .012));
      cloth.cut(bay, [[.140, top, .99], [front - .016, lip, .24],
        [front, lip - .011, .16], [front - .003, hem, .01]], false);
    }
  }
  cloth.finish();
}

/** Once per district, after the coplanar plan and before refitting the signs.
 * Replace only the visible canvas. Keep the original gameplay mesh and material. */
export function fitParisAwnings(root, file) {
  if (!file.startsWith('paris_ilots_')) return;
  root.updateMatrixWorld(true);
  const far = file.startsWith('paris_ilots_apron_');
  const walls = [], stone = [], boards = [], letters = [], shades = [];
  root.traverse(m => {
    if (!m.isMesh) return;
    const name = m.material?.name?.replace(/^paris:/, '');
    if ((name?.startsWith('awning_') || name === 'cafe_awning') && !m.geometry.userData.parisAwning) shades.push(m);
    else if (name?.startsWith('sign_')) letters.push(m);
    else if (name === 'stone_trim') stone.push(m);
  });
  if (!shades.length) return;
  return runSliced((function* () {
    for (const m of stone) yield* cornerBands(m, walls);
    for (const m of letters) {
      if (due()) yield;
      signs(m, boards, walls);
    }
    for (const m of shades) {
      if (due()) yield;
      fit(m, far, boards, walls);
    }
  })());
}
