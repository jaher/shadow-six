/** Indexed lofts in bridge coordinates. One draw per finish, including
 * the many small castings. UVs follow the longitudinal section in metres. */
import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three';

export function steps(lo, hi, n) {
  return Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n);
}

// A section goes up the near face and back down the far one. Keep a
// crisp change of plane at a real arris, a short chamfer on the skyline.
export function course(bottom, top, z0, z1, cut = 0) {
  if (!cut) return [[bottom, z0], [top, z0], [top, z1], [bottom, z1]];
  const r = Math.min(cut, (top - bottom) * .35, (z1 - z0) * .35);
  return [
    [bottom, z0 + r], [bottom + r, z0], [top - r, z0], [top, z0 + r],
    [top, z1 - r], [top - r, z1], [bottom + r, z1], [bottom, z1 - r],
  ];
}

export class Stonework {
  constructor(name, repeat) {
    this.name = name;
    this.repeat = repeat;
    this.p = [];
    this.uv = [];
    this.rgb = [];
    this.indices = [];
    this.seams = [];
  }

  vertex(x, y, z, u, v, tint) {
    this.p.push(x, y, z);
    this.uv.push(u / this.repeat, v / this.repeat);
    if (typeof tint === 'number') this.rgb.push(tint, tint, tint);
    else this.rgb.push(tint[0], tint[1], tint[2]);
  }

  // Adjacent sections share normals along the run, never across a
  // return. Use the same arc length mapping on the floor of each vault.
  loft(xs, section, tint, caps = true) {
    const rings = xs.map(section);
    const last = rings.length - 1, n = rings[0].length;
    for (let i = 0; i < n; ++i) {
      const j = (i + 1) % n;
      const [a, b] = rings[0][i], [c, d] = rings[0][j];
      const horizontal = Math.abs(b - d) > Math.abs(a - c);
      const sign = horizontal ? Math.sign(b - d) : Math.sign(a - c);
      let dist = xs[0];
      for (let k = 0; k <= last; ++k) {
        const ring = rings[k], x = xs[k];
        if (k && horizontal) {
          dist += Math.hypot(x - xs[k - 1], ring[i][0] - rings[k - 1][i][0]);
        }
        for (const p of [i, j]) {
          const [y, z] = ring[p];
          this.vertex(x, y, z, horizontal ? dist : sign * x, horizontal ? sign * z : y, tint);
        }
        if (k) {
          const v = this.p.length / 3 - 4;
          this.indices.push(v, v + 1, v + 3, v, v + 3, v + 2);
        }
      }
    }
    if (caps) for (const k of [0, last]) {
      const base = this.p.length / 3;
      for (const [y, z] of rings[k]) this.vertex(xs[k], y, z, k ? -z : z, y, tint);
      for (let i = 1; i < n - 1; ++i) {
        if (k) this.indices.push(base, base + i, base + i + 1);
        else this.indices.push(base, base + i + 1, base + i);
      }
    }
  }

  // Lathe a shaded profile around vertical. Repeat the first vertex
  // of each ring to close the texture, then join their normals below.
  turn(x, y, z, profile, tint, count = 12, depth = 1) {
    const stride = count + 1;
    const radius = Math.max(...profile.map(p => p[1]));
    const ring = steps(0, Math.PI * 2, count);
    let dist = 0;
    for (let j = 0; j < profile.length; ++j) {
      const [h, r] = profile[j];
      if (j) dist += Math.hypot(profile[j - 1][0] - h, profile[j - 1][1] - r);
      const a = this.p.length / 3;
      this.seams.push(a, a + count);
      for (const angle of ring) {
        this.vertex(x + r * Math.cos(angle), y + h, z + depth * r * Math.sin(angle),
          x + angle * radius, dist, tint);
      }
      if (j) for (let v = a; v < a + count; ++v) {
        this.indices.push(v - stride, v, v + 1, v - stride, v + 1, v + 1 - stride);
      }
    }
    for (const k of [0, profile.length - 1]) {
      const [h, r] = profile[k], a = this.p.length / 3;
      for (let i = 0; i < count; ++i) {
        const u = Math.cos(ring[i]) * r, v = Math.sin(ring[i]) * depth * r;
        this.vertex(x + u, y + h, z + v, x + u, k ? -v : v, tint);
      }
      for (let i = 1; i < count - 1; ++i) {
        if (k) this.indices.push(a, a + i + 1, a + i);
        else this.indices.push(a, a + i, a + i + 1);
      }
    }
  }

  mesh(parent, mat, walkSurface = false) {
    if (!this.indices.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(this.rgb, 3));
    if (mat.name.startsWith('paris:quay_')) {
      g.setAttribute('seating', new Float32BufferAttribute(new Float32Array(this.p.length / 3).fill(1), 1));
    }
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const normal = g.attributes.normal;
    for (let i = 0; i < this.seams.length; i += 2) {
      const a = this.seams[i], b = this.seams[i + 1];
      const x = normal.getX(a) + normal.getX(b);
      const y = normal.getY(a) + normal.getY(b);
      const z = normal.getZ(a) + normal.getZ(b);
      const length = Math.hypot(x, y, z);
      normal.setXYZ(a, x / length, y / length, z / length);
      normal.setXYZ(b, x / length, y / length, z / length);
    }
    g.computeBoundingBox();
    const mesh = new Mesh(g, mat);
    mesh.name = 'paris:' + this.name;
    mesh.receiveShadow = mesh.castShadow = true;
    // The ground-height provider owns the walkable surface. Measuring
    // it in the horizontal body band turns the ramps into solid walls.
    if (walkSurface) mesh.userData.clip = false;
    parent.add(mesh);
    return mesh;
  }
}
