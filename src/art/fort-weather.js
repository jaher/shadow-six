/**
 * Fit stains to the visible, already pierced stone and slate. The measured
 * structures are uncut and would put washes straight back over the glass.
 * Bin once at assembly, discard after the atlas mesh has been written.
 */
import { Matrix4 } from 'three';

// Clip a receiving triangle in patch coordinates. Interpolate the world
// position and stone normal at every cut, including along tower facets.
function clip(poly, axis, bound, side) {
  const next = [];
  let a = poly[poly.length - 1], da = side * (a[axis] - bound);
  for (const b of poly) {
    const db = side * (b[axis] - bound);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const f = da / (da - db);
      next.push(a.map((v, i) => v + f * (b[i] - v)));
    }
    if (db >= 0) next.push(b);
    a = b;
    da = db;
  }
  return next;
}

// The clipping planes can coincide with a course edge. Weld the two
// copies at the precision actually submitted to WebGL, and never emit a
// zero-area fan at a grazing cut.
function stamp(out, poly, w, h, u0, u1, v0, v1) {
  const base = out.pos.length / 3;
  const a = poly[0];
  let previous;
  for (const q of poly) {
    for (let i = 0; i < 3; i++) q[i] = Math.fround(q[i]);
    if (previous && q[0] === previous[0] && q[1] === previous[1] && q[2] === previous[2]) continue;
    previous = q;
    out.pos.push(q[0], q[1], q[2]);
    out.nrm.push(q[3], q[4], q[5]);
    out.uv.push(u0 + (u1-u0)*(.5 + q[6]/(2*w)), v0 + (v1-v0)*(.5 + q[7]/(2*h)));
    const k = out.pos.length / 3 - 1;
    if (k < base+2) continue;
    const x = out.pos[3*k-3]-a[0], y = out.pos[3*k-2]-a[1], z = out.pos[3*k-1]-a[2];
    const u = q[0]-a[0], v = q[1]-a[1], s = q[2]-a[2];
    if (Math.hypot(y*s-z*v, z*u-x*s, x*v-y*u) > 1e-8) out.idx.push(base, k-1, k);
  }
}

const cell = x => Math.floor(x / 4);
const key = (i, j) => i * 4096 + j;
const dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;

export function wallWeather(scene) {
  const bins = new Map(), identity = new Matrix4();
  let pass = 0;
  scene.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !/^castle:(ashlar|plaster|rubble|slate)$/.test(mesh.material.name)) return;
    if (mesh.material.visible === false) return;
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.matrixWorld.equals(identity) ? mesh.geometry : mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const p = geo.attributes.position.array, normal = geo.attributes.normal.array;
    const roof = mesh.material.name === 'castle:slate';
    // Geo builds unindexed triangle soup. Keep only the outward slopes,
    // never the flat tops or the frames, lintels and shutters set into them.
    for (let i = 0; i < p.length; i += 9) {
      if (Math.abs(normal[i + 1]) > .96) continue;
      const x0 = Math.min(p[i], p[i+3], p[i+6]), x1 = Math.max(p[i], p[i+3], p[i+6]);
      const z0 = Math.min(p[i+2], p[i+5], p[i+8]), z1 = Math.max(p[i+2], p[i+5], p[i+8]);
      const y0 = Math.min(p[i+1], p[i+4], p[i+7]), y1 = Math.max(p[i+1], p[i+4], p[i+7]);
      const tri = { x0, x1, y0, y1, z0, z1, p, normal, i, roof, seen: 0 };
      for (let x = cell(x0); x <= cell(x1); x++) for (let z = cell(z0); z <= cell(z1); z++) {
        const id = key(x, z);
        if (!bins.has(id)) bins.set(id, []);
        bins.get(id).push(tri);
      }
    }
  });

  return (out, centre, right, up, n, w, h, u0, u1, v0, v1, roof) => {
    pass++;
    const [x, y, z] = centre;
    const reach = k => Math.abs(right[k]) * w + Math.abs(up[k]) * h + Math.abs(n[k]) * .22;
    const dx = reach(0), dy = reach(1), dz = reach(2);
    for (let a = cell(x-dx); a <= cell(x+dx); a++) for (let b = cell(z-dz); b <= cell(z+dz); b++) {
      const bin = bins.get(key(a, b));
      if (!bin) continue;
      for (const t of bin) {
        if (t.seen === pass || t.roof !== roof) continue;
        t.seen = pass;
        if (t.x0 > x+dx || t.x1 < x-dx || t.y0 > y+dy || t.y1 < y-dy || t.z0 > z+dz || t.z1 < z-dz) continue;
        const { i, p, normal: N } = t;
        if (dot(n, N[i], N[i+1], N[i+2]) < .88) continue;
        let poly = [];
        for (let j = i; j < i+9; j += 3) {
          const u = p[j]-x, v = p[j+1]-y, s = p[j+2]-z;
          poly.push([p[j], p[j+1], p[j+2], N[j], N[j+1], N[j+2], dot(right,u,v,s), dot(up,u,v,s), dot(n,u,v,s)]);
        }
        // Only the nearby outer skin, not the back of an alcove or a
        // parallel wall. Keep the receiver's winding and exact depth.
        for (const [axis, lo, hi] of [[8,-.22,.07],[6,-w,w],[7,-h,h]]) {
          poly = clip(poly, axis, lo, 1);
          if (poly.length < 3) break;
          poly = clip(poly, axis, hi, -1);
          if (poly.length < 3) break;
        }
        if (poly.length < 3) continue;
        stamp(out, poly, w, h, u0, u1, v0, v1);
      }
    }
  };
}
