import { BufferAttribute, BufferGeometry, Color, InstancedMesh, Mesh, MeshStandardMaterial, Sphere, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { due, runSliced } from '../engine/slice.js';

// One open ring, fitted between the original pane and its existing stonework.
// X/Y are fractions of the aperture, Z metres from the glass. The slightly
// splayed reveal runs under the transom ends, then over the projecting sill.
function casing(house, far, ground) {
  const g = new BufferGeometry(), pos = [], rgb = [], idx = [];
  const paint = new Color(0xc7baa4);
  function rim(x, y, z, sill) {
    return [[-x, -y, sill], [x, -y, sill], [x, y, z], [-x, y, z]];
  }
  function strip(a, b, lightA, lightB) {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, k = pos.length / 3;
      pos.push(...a[i], ...b[i], ...b[j], ...a[j]);
      for (const L of [lightA, lightB, lightB, lightA]) rgb.push(paint.r * L, paint.g * L, paint.b * L);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  if (far) {
    strip(rim(.5, .5, 0, 0), rim(.541, .53, -.095, -.095), .87, .25);
  } else {
    const lip = rim(house ? .474 : .466, house ? .48 : .464, .081, .09);
    const bead = rim(house ? .534 : .545, house ? .534 : ground ? .551 : .59, .089, .118);
    strip(rim(house ? .47 : .452, house ? .478 : .443, -.006, -.006), lip, .28, .91);
    strip(lip, bead, 1.09, .75);
    // Timber-framed medieval façades overhang their ground storey by 28 cm.
    const back = ground ? -.44 : -.155;
    strip(bead, rim(house ? .544 : .502, house ? .542 : .499, back, back), .64, .16);
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(rgb), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The Blender exporter interleaves some blocks' first boxes and street
// lanterns. Remove hidden faces only on a verified loop and two caps.
function complete(p, ids, i) {
  if (i < 0 || i + 36 > ids.length) return false;
  function same(a, b) {
    return p.getX(a) === p.getX(b) && p.getY(a) === p.getY(b) && p.getZ(a) === p.getZ(b);
  }
  for (let j = 0; j < 24; j += 6) {
    if (!same(ids[i + j + 5], ids[i + (j + 6) % 24])) return false;
  }
  return same(ids[i + 24], ids[i + 6]) && same(ids[i + 30], ids[i + 13]);
}

function* frames(mesh, house, far, cells, lower) {
  const g = mesh.geometry, p = g.attributes.position, ids = g.index?.array;
  if (!p || !ids || ids.length % 6 || g.groups.length) return;
  const a = new Vector3(), b = new Vector3(), d = new Vector3();
  const skip = new Uint8Array(ids.length / 6);
  let kept = ids.length;
  for (let i = 0; i < ids.length; i += 6) {
    if ((i & 2047) === 0 && due()) yield;
    const br = ids[i], tr = ids[i + 1], bl = ids[i + 5];
    if (ids[i + 3] !== br || ids[i + 4] !== ids[i + 2]) continue;
    a.fromBufferAttribute(p, br).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(p, tr).applyMatrix4(mesh.matrixWorld);
    const h = b.y - a.y;
    if (h < .45 || h > 2.7) continue;
    const y = (a.y + b.y) * .5;
    if (y < 2 && h < 1) continue; // the glazed shop doors already have fitted oak frames
    d.fromBufferAttribute(p, bl).applyMatrix4(mesh.matrixWorld);
    const dx = a.x - d.x, dz = a.z - d.z, w = Math.hypot(dx, dz);
    if (w < .48 || w > 1.8) continue;
    const x = (a.x + d.x) * .5, z = (a.z + d.z) * .5, nx = -dz / w, nz = dx / w;
    // build_exact_paris walks each parcel CCW. Its -Z box side has increasing
    // BR→BL vertex IDs. Round towers and the Z faces of square corner towers
    // instead face +Z. The standalone Haussmann blocks are origin-centred.
    const reverse = (w > .60 && w < .64) || (w > .82 && w < .86 && h > .8 && Math.abs(nz) > .99);
    if (house ? x * nx + z * nz <= 0 : (br > bl) !== reverse) continue;
    const ground = !house && y < 2;
    const depth = ground && far ? 4.6 : 1;
    const batches = ground && !far ? lower : cells;
    const key = house || batches === lower ? 0 : Math.floor(x / 48) + Math.floor(z / 48) * 128;
    let data = batches.get(key);
    if (!data) batches.set(key, data = []);
    data.push(dx, 0, dz, 0, 0, h, 0, 0, nx * depth, 0, nz * depth, 0, x, y, z, 1);

    const start = i - (house && Math.abs(nx) > .99 ? 0 : 6) - (br > bl ? 12 : 0);
    if (!complete(p, ids, start)) continue;
    skip.fill(1, start / 6, start / 6 + 6);
    skip[i / 6] = 0;
    kept -= 30;
  }
  if (kept === ids.length) return;

  // Reuse the original UVs, bounds and quantized position storage. Preserve
  // the entire authored solid for nav, sight, cover and placement measurements.
  const idx = new ids.constructor(kept);
  let n = 0;
  for (let i = 0; i < ids.length; i += 6) {
    if (skip[i / 6]) continue;
    for (let j = i; j < i + 6; j++) idx[n++] = ids[j];
  }
  const drawn = new BufferGeometry();
  for (const name in g.attributes) drawn.setAttribute(name, g.attributes[name]);
  drawn.setIndex(new BufferAttribute(idx, 1));
  drawn.boundingBox = g.boundingBox?.clone() ?? null;
  drawn.boundingSphere = g.boundingSphere?.clone() ?? null;
  drawn.userData = { ...g.userData };
  setGameplayGeometry(drawn, gameplayGeometry(g));
  mesh.geometry = drawn;
}

// A template and its clones have the same immutable local matrices. A normal
// InstancedMesh clone duplicates all 60,000 transforms on each district load.
class FixedFrames extends InstancedMesh {
  clone(recursive) {
    const m = new FixedFrames(this.geometry, this.material, 0);
    Mesh.prototype.copy.call(m, this, recursive);
    m.instanceMatrix = this.instanceMatrix;
    m.count = this.count;
    m.boundingBox = this.boundingBox.clone();
    m.boundingSphere = this.boundingSphere.clone();
    return m;
  }
}

export function fitParisReveals(root, file) {
  const house = file.startsWith('haussmann_'), far = file.startsWith('paris_ilots_apron_');
  if (!house && !file.startsWith('paris_ilots_')) return;
  root.updateMatrixWorld(true);
  const panes = [], cells = new Map(), lower = new Map();
  root.traverse(m => {
    if (m.isMesh && /^(?:paris:)?glass_(dark|warm|dormer)$/.test(m.material?.name)) panes.push(m);
  });
  return runSliced((function* () {
    for (const m of panes) yield* frames(m, house, far, cells, lower);
    if (!cells.size && !lower.size) return;
    const material = new MeshStandardMaterial({ name: 'paris:casement', vertexColors: true, roughness: .71 });
    for (const batches of [cells, lower]) {
      if (!batches.size) continue;
      const geometry = casing(house, far, batches === lower);
      for (const data of batches.values()) {
        if (due()) yield;
        const m = new FixedFrames(geometry, material, data.length / 16);
        m.name = 'paris:casement';
        m.userData.clip = false;
        m.receiveShadow = true;
        m.instanceMatrix.array.set(data);
        m.computeBoundingBox();
        m.boundingSphere = m.boundingBox.getBoundingSphere(new Sphere());
        root.add(m);
      }
    }
  })());
}
