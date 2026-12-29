import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { letterBoard } from './paris-windows.js';
import { fitParisFrontage } from './paris-awning.js';
import { due, runSliced } from '../engine/slice.js';

// Upper field of makeParisShopfrontWoodPBR, then the two complete raised mouldings.
const plain = [.06, .69, .13, .82];
const flute = [8 / 512, 12 / 512, 146 / 512, 292 / 512];
const panel = [156 / 512, 12 / 512, 502 / 512, 292 / 512];
const along = (p, s) => (p.x - s.x) * s.nz - (p.z - s.z) * s.nx;
const depth = (p, s) => (p.x - s.x) * s.nx + (p.z - s.z) * s.nz;

// Painted faces and returns all sample continuous grain. The texture repeat
// on the authored assets is 2.5 m and its V axis runs down the face.
function grain(mesh) {
  const { position, uv } = mesh.geometry.attributes;
  const m = mesh.matrixWorld.elements;
  for (let i = 0; i < uv.count; i++) {
    const y = position.getY(i) * m[5] + m[13];
    uv.setXY(i, uv.getX(i) * (2.5 / 1.1), .618 + .126 * y);
  }
  uv.needsUpdate = true;
}

// Box fronts are BR TR TL BR TL BL. Lettering and display decals have
// explicit vertices BL BR TR BL TR TL. Work in unplaced template metres.
function openings(mesh, key, store) {
  const { index, attributes: { position } } = mesh.geometry;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const count = index?.count ?? position.count;
  const read = (v, i) => v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
  for (let i = 0; i + 5 < count; i += 6) {
    read(a, i); read(b, i + 1); read(c, i + 2);
    const h = c.y - a.y;
    if (h < .3 || a.y > 2.5) continue;
    const dx = index ? a.x - c.x : b.x - a.x, dz = index ? a.z - c.z : b.z - a.z;
    const w = Math.hypot(dx, dz);
    if (w < .35) continue;
    const face = { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, nx: -dz / w, nz: dx / w, y: a.y, w, h, key };
    if (key.startsWith('sign_')) store.signs.push({ ...face, mesh, i });
    else if (key === 'glass_shop') store.cases.push(face);
    else if (w > 2.4 && h > 2 && Math.abs(a.y - .07) < .014) store.panels.push(face);
    else if (key === 'wood_oak' && Math.abs(a.y - .04) < .014 && Math.abs(h - 1.915) < .05) store.doors.push(face);
  }
}

// At most a few thousand independent quads per paint colour. Write flat
// faces straight into typed buffers and compute the normal only once per quad.
function geometry() {
  let count = 0, capacity = 0, xyz, normals, tex, indices;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  function grow() {
    capacity = capacity ? capacity * 2 : 128;
    function resize(old, next) { if (old) next.set(old); return next; }
    xyz = resize(xyz, new Float32Array(capacity * 12));
    normals = resize(normals, new Float32Array(capacity * 12));
    tex = resize(tex, new Float32Array(capacity * 8));
    indices = resize(indices, new Uint16Array(capacity * 6));
  }
  return {
    face(o, vertices, crop = plain) {
      if (count === capacity) grow();
      const k = count * 4;
      for (let i = 0; i < 4; i++) {
        const [x, y, z] = vertices[i], j = (k + i) * 3;
        xyz[j] = o.x + o.nz * x + o.nx * z;
        xyz[j + 1] = y;
        xyz[j + 2] = o.z - o.nx * x + o.nz * z;
        tex[(k + i) * 2] = crop[i === 1 || i === 2 ? 2 : 0];
        tex[(k + i) * 2 + 1] = crop[i < 2 ? 1 : 3];
      }
      a.fromArray(xyz, k * 3);
      b.fromArray(xyz, k * 3 + 3).sub(a);
      c.fromArray(xyz, k * 3 + 6).sub(a);
      b.cross(c).normalize();
      for (let i = 0; i < 4; i++) b.toArray(normals, (k + i) * 3);
      indices.set([k, k + 1, k + 2, k, k + 2, k + 3], count++ * 6);
    },
    build() {
      if (!count) return null;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(xyz.subarray(0, count * 12), 3));
      g.setAttribute('normal', new BufferAttribute(normals.subarray(0, count * 12), 3));
      g.setAttribute('uv', new BufferAttribute(tex.subarray(0, count * 8), 2));
      g.setIndex(new BufferAttribute(indices.subarray(0, count * 6), 1));
      return g;
    },
  };
}

function rect(x, y, w, h, z) {
  const l = x - w * .5, r = x + w * .5, b = y - h * .5, t = y + h * .5;
  return [[l, b, z], [r, b, z], [r, t, z], [l, t, z]];
}

function rim(g, o, a, b) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    g.face(o, [a[i], a[j], b[j], b[i]]);
  }
}

// Mitred sides tuck slightly into the backing. Each face samples a whole motif.
function plaque(g, o, x, y, w, h, z, bevel, motif) {
  const front = rect(x, y, w - 2 * bevel, h - 2 * bevel, z);
  rim(g, o, rect(x, y, w, h, -.002), front);
  g.face(o, front, motif);
}

// Below the first balcony on the shortest shopfronts the original
// lettering crossed the door, cornice and projecting stone supports.
// Use the space between the top rail of the door and underside of the
// fabric roller. Keep the old geometry for nav, vision and roof probes.
function mount(sign) {
  const { mesh, i } = sign;
  const projected = sign.y < 2.1;
  sign.panelTop = Math.min(1.935, sign.y - .044);
  if (projected) {
    const low = sign.y < 1.9;
    sign.y = low ? 2.025 : 1.99;
    sign.h = low ? .240 : .325;
    sign.w = Math.min(sign.w, 13.6 * sign.h);
    sign.back = -.327;
  }
  const trimmed = fitParisFrontage(sign);
  if (sign.w < sign.h * 5.75) {
    // A small inset plate on the backing at the return of a round corner.
    const height = sign.w / 5.75;
    sign.y += (sign.h - height) * .5;
    sign.h = height;
  }
  letterBoard(sign);
  if (!trimmed && !projected) return;
  if (projected) {
    sign.x += sign.nx * .258;
    sign.z += sign.nz * .258;
  }
  const half = sign.w / 2, pos = mesh.geometry.attributes.position;
  const inv = mesh.matrixWorld.clone().invert(), point = new Vector3();
  for (let j = 0; j < 6; j++) {
    const x = (j === 1 || j === 2 || j === 4) ? half : -half;
    const y = sign.y + (j === 2 || j >= 4 ? sign.h : 0);
    point.set(sign.x + x * sign.nz, y, sign.z - x * sign.nx).applyMatrix4(inv);
    pos.setXYZ(i + j, point.x, point.y, point.z);
  }
  pos.needsUpdate = true;
  mesh.geometry.boundingSphere = null;
  mesh.geometry.boundingBox = null;
}

// Mitred bead and small round-over. Side returns close the space to
// the original shopfront even where only the ends of the sign are visible.
function moulding(paint, sign) {
  const y = sign.y + sign.h / 2;
  const frame = (x, dy, z) => rect(0, y, sign.w + x*2, sign.h + dy*2, z);
  const bead = frame(.026, .017, .014);
  const cap = frame(.016, .009, .022);
  rim(paint, sign, frame(.018, .010, sign.back ?? -.023), bead);
  rim(paint, sign, bead, cap);
  rim(paint, sign, cap, frame(-.003, -.003, -.002));
}

function joinery(paint, s, p, holes) {
  const top = s.panelTop, foot = .398;
  let left = -p.w * .5;
  for (const hole of holes) {
    const x = along(hole, p), w = hole.w + (hole.key === 'glass_shop' ? .10 : 0);
    pier(x - w / 2);
    left = x + w / 2;
  }
  pier(p.w / 2);

  function pier(right) {
    const gap = right - left;
    if (gap < .16) return;
    const n = Math.ceil(gap / 1.10), pitch = gap / n;
    const w = pitch - Math.min(.112, pitch * .29);
    for (let k = 0; k < n; k++) {
      plaque(paint, p, left + pitch * (k + .5), (top + foot) * .5, w, top - foot, .016, .014, w < .31 ? flute : panel);
    }
  }
}

// A mitred top light and projecting sill. The raked outer stile meets the
// backboard 1 cm behind the glass. Stop the inner rebate just inside the seal.
function showcase(g, p) {
  const w = p.w, h = p.h, y = p.y + h * .5;
  const outer = rect(0, y, w + .078, h + .074, -.021);
  const crest = rect(0, y, w + .047, h + .040, .033);
  const seal = rect(0, y, w - .021, h - .022, -.004);
  rim(g, p, outer, crest);
  rim(g, p, crest, seal);
  const x = w * .5 + .069;
  const sill = rect(0, p.y - .028, x*2, .061, .082);
  rim(g, p, rect(0, p.y - .034, x*2 + .014, .076, -.034), sill);
  g.face(p, sill);
}

function entrance(paint, s, d) {
  // The window projects 45–50 mm from the oak leaf. Its two sizes are the
  // chamfer and regular doors in build_exact_paris.py, ground floor section C.
  const corner = d.h > 1.92, y = corner ? 1.42 : 1.38;
  const w = corner ? .78 : Math.min(.72, d.w * .40 / .58), h = corner ? .90 : .85;
  if (s.y > y + h / 2 + .06) {
    const crown = rect(0, y, w + .029, h + .029, .063);
    rim(paint, d, rect(0, y, w + .067, h + .067, -.002), crown);
    rim(paint, d, crown, rect(0, y, w - .016, h - .016, .039));
  }
  plaque(paint, d, 0, .602, d.w * .77, .502, .018, .018, panel);
}

// A single 1.05 m leaf template per block. Only the width varies. The pull
// rests on the latch stile, a few centimetres below the projecting glass.
function fittings(doors, material) {
  const brass = geometry(), d = { x: 0, z: 0, nx: 0, nz: 1 };
  // The escutcheon and kickplate are sheets of brass. Reserve the detail
  // for the polished dome, which needs twice as many facets as its neck.
  const x = -(1.05 + .72) / 4, handle = .893;
  brass.face(d, rect(0, .245, 1.05 * .90, .084, .002));
  brass.face(d, rect(x, handle, .054, .134, .002));
  const pos = [x, handle, .062], norm = [0, 0, 1], uv = [.37, .43], indices = [];
  function ring(n, r, z, nz) {
    const scale = Math.sqrt(1 - nz*nz);
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n, u = Math.cos(a), v = Math.sin(a);
      pos.push(x + r*u, handle + r*v, z);
      uv.push(.37 + r*u*2.6, .43 + r*v*2.6);
      norm.push(u*scale, v*scale, nz);
    }
  }
  ring(18, .031, .039, .048);
  ring(9, .010, .001, -.66);
  for (let i = 0; i < 9; i++) {
    const a = 1 + 2*i, b = a+1, c = 1+(2*i+2)%18;
    const u = 19+i, v = 19+(i+1)%9;
    indices.push(0,a,b, 0,b,c, u,b,a, u,v,b, v,c,b);
  }
  const grip = new BufferGeometry();
  grip.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  grip.setAttribute('normal', new BufferAttribute(new Float32Array(norm), 3));
  grip.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  grip.setIndex(indices);
  const m = new InstancedMesh(mergeGeometries([brass.build(), grip]), material, doors.length);
  m.name = 'paris:shop_hardware';
  m.userData.clip = false;
  m.receiveShadow = true;
  const matrix = new Matrix4();
  doors.forEach(({ x, z, w, nx, nz }, i) => {
    const scale = w / 1.05;
    matrix.set(nz * scale, 0, nx, x, 0, 1, 0, 0, -nx * scale, 0, nz, z, 0, 0, 0, 1);
    m.setMatrixAt(i, matrix);
  });
  return m;
}

/** Once per GLB, after the coplanar corrections. All 446 doors stay on their
 * authored bays. The Marais butcher already has its own pull and kickplate. */
export function fitShopfronts(root, file, material, mergeOverlay) {
  if (!file.startsWith('paris_ilots_')) return;
  const city = !file.includes('apron'), paint = new Map(), doors = [];
  const store = { signs: [], doors: [], panels: [], cases: [] };
  root.updateMatrixWorld(true);
  return runSliced((function* () {
    const meshes = [];
    root.traverse(m => { if (m.isMesh && m.geometry?.attributes.uv) meshes.push(m); });
    for (const m of meshes) {
      const key = m.material?.name?.replace(/^paris:/, '') || '';
      if (city && key.startsWith('sign_')) {
        const original = m.geometry;
        m.geometry = original.clone();
        setGameplayGeometry(m.geometry, gameplayGeometry(original));
      }
      if (key.startsWith('shop_')) {
        grain(m);
        paint.set(key, { g: geometry(), material: m.material });
      }
      if (city && (paint.has(key) || key.startsWith('sign_') || key === 'glass_shop' || key === 'wood_oak')) openings(m, key, store);
      if (due()) yield;
    }
    if (!city) return;
    for (const s of store.signs) {
      if (due()) yield;
      const same = q => q.nx * s.nx + q.nz * s.nz > .999;
      const p = store.panels.find(q => same(q) && Math.abs(along(q, s)) < .015 && Math.abs(depth(q, s) + .06) < .015);
      if (!p) continue;
      const inside = q => same(q) && Math.abs(along(q, p)) < p.w * .5 && Math.abs(depth(q, p) - .055) < .017;
      const d = store.doors.find(inside);
      const border = paint.get(p.key) ?? paint.get(s.key === 'sign_pharmacie' ? 'shop_green' :
        s.key === 'sign_librairie' || s.key === 'sign_hotel' ? 'shop_navy' : 'shop_burgundy');
      mount(s);
      if (border) moulding(border.g, s);
      if (!d) continue;
      const bay = border;
      if (bay) {
        const holes = store.cases.filter(inside);
        for (const c of holes) showcase(bay.g, c);
        holes.push(d);
        holes.sort((a, b) => along(a, p) - along(b, p));
        joinery(bay.g, s, p, holes);
      }
      if (file === 'paris_ilots_east.glb' && Math.hypot(d.x - 434, d.z - 72.56) < .25) continue;
      const doorPaint = bay || paint.get('shop_burgundy');
      if (doorPaint) entrance(doorPaint.g, s, d);
      doors.push(d);
    }
    for (const item of paint.values()) {
      const g = item.g.build();
      if (g) mergeOverlay(root, new Group().add(new Mesh(g, item.material)));
      if (due()) yield;
    }
    if (doors.length) root.add(fittings(doors, material('gold_gilt')));
  })());
}
