// The shared field boots were shaped around individual toes. Fit the
// existing skin to a single broad leather cap. Keep the atlas, index
// order, sole datum, toe reach and all animation weights intact.
import { MathUtils, Vector3 } from 'three';

const { smoothstep } = MathUtils;
const fitted = new WeakSet();

function fit(g, side, level) {
  const { position: p, normal, _mask: mask } = g.attributes;
  // Weld atlas splits virtually. Even the hidden valley between the
  // original toes has to participate in the new surface.
  const points = new Map(), lookup = Array(p.count).fill(null);
  let heel = Infinity, tip = -Infinity, floor = Infinity, inner = Infinity, outer = -Infinity;
  for (let i = 0; i < p.count; ++i) {
    const y = p.getY(i), x = p.getX(i) * side;
    if (y > .148 || x < 0 || mask.getX(i) + mask.getY(i) > .5) continue;
    const z = p.getZ(i), key = x + ',' + y + ',' + z;
    let q = points.get(key);
    if (!q) {
      q = { x, y, z, ids: [], near: new Set() };
      points.set(key, q);
      heel = Math.min(heel, z);
      tip = Math.max(tip, z);
      floor = Math.min(floor, y);
      inner = Math.min(inner, x);
      outer = Math.max(outer, x);
    }
    q.ids.push(i);
    lookup[i] = q;
  }
  if (!points.size) return;
  const indices = g.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = lookup[indices[i]], b = lookup[indices[i + 1]], c = lookup[indices[i + 2]];
    if (!a || !b || !c || a === b || b === c || a === c) continue;
    a.near.add(b).add(c);
    b.near.add(a).add(c);
    c.near.add(a).add(b);
  }
  const length = tip - heel, center = (inner + outer) / 2;
  const coarse = level === 'LOD2';
  const start = heel + length * (coarse ? .72 : .68);
  if (length < .225 || length > .345) return;
  const width = (coarse ? .206 : .19) * length, height = .074 * length, active = [];
  for (const q of points.values()) {
    q.s = (q.z - start) / (tip - start);
    if (q.s > 0 && q.near.size) active.push(q);
    const a = (q.x - center) / width, b = (q.y - height) / (q.y > height ? .145 * length : height);
    const t = Math.max(0, q.s), k = 1 / (Math.hypot(a, b, t) + t || 1);
    q.u = a * k;
    q.v = b * k;
  }
  if (!active.length) return;

  // Map the forefoot to a disk with a fixed opening at the vamp.
  // Equal barycentric weights resolve the clefts between the toes.
  // The low mesh has a coarser last intact ring.
  for (const q of active) q.near = Array.from(q.near);
  // A sparse cap needs fewer steps. A longer relaxation collapses
  // vertices at the medial edge into the same point.
  const passes = coarse ? 2 : 24;
  for (let pass = 0; pass < passes; ++pass) {
    for (const q of active) {
      let u = 0, v = 0;
      for (const point of q.near) {
        u += point.u;
        v += point.v;
      }
      q.u = u / q.near.length;
      q.v = v / q.near.length;
    }
  }

  // A slightly medial tip, shallow hollow behind the crown and a small
  // toe spring. Flatten the underside while keeping rounded shoulders.
  function arc(r) {
    const k = r ** 2.2;
    return (1 - k) / (1 + k);
  }
  const peak = Math.max(...active.map(q => arc(Math.hypot(q.u, q.v))));
  if (peak <= 0) return;
  function profile(u, v, target) {
    const r = Math.max(1e-7, Math.hypot(u, v)), t = arc(r);
    const x = u / r * Math.sqrt(1 - t ** (coarse ? 7 : 5)), y = v / r * Math.sqrt(1 - t ** 8);
    const top = length * (.254 - .046 * smoothstep(t, 0, .5) + .02 * smoothstep(t, .42, .82));
    const bottom = floor + length * (.002 + .027 * smoothstep(t, .28, 1));
    const rise = y >= 0 ? (top - height) * y : (height - bottom) * y * (2 + y);
    return target.set(side * (center + width * x - (coarse ? .014 : .024) * length * t * t),
      height + rise, start + (tip - start) * (coarse ? Math.max(0, t) ** .75 : t) / peak);
  }

  // Take both tangents on the continuous surface, including at seams.
  const target = new Vector3(), du = new Vector3(), dv = new Vector3();
  let low = Infinity, far = -Infinity;
  // Keep each authored heel and forefoot support height independently.
  const sole = Math.min(...active.map(q => q.y));
  for (const q of active) {
    const { u, v } = q, blend = smoothstep(q.s, 0, coarse ? .19 : .22);
    profile(u, v, target);
    profile(u + .00001, v, du).sub(target);
    profile(u, v + .00001, dv).sub(target);
    du.cross(dv).normalize().multiplyScalar(side);
    q.n = new Vector3().fromBufferAttribute(normal, q.ids[0]).lerp(du, blend).normalize();
    q.at = new Vector3(side * q.x, q.y, q.z).lerp(target, blend);
    low = Math.min(low, q.at.y);
    far = Math.max(far, q.at.z);
  }
  for (const q of active) {
    const { at, n } = q;
    at.z = start + (at.z - start) * (tip - start) / (far - start);
    if (at.y < height) at.y += (sole - low) * (height - at.y) / (height - low);
    for (const i of q.ids) {
      p.setXYZ(i, at.x, at.y, at.z);
      normal.setXYZ(i, n.x, n.y, n.z);
    }
  }
}

// Fit each shared template once, before subdivision and upload. The
// diver uses a fin and the three guests below have separate outsoles.
export function fitBoots(tpl) {
  if (!tpl || fitted.has(tpl)) return;
  fitted.add(tpl);
  if (['marine_diver', 'tonino', 'grethe', 'grethe_aux'].includes(tpl.info?.id)) return;
  tpl.gltf.scene.traverse(m => {
    if (!m.isSkinnedMesh || !/^LOD[012]$/.test(m.name)) return;
    const g = m.geometry;
    if (!g?.index || !g.attributes._mask || !g.attributes.normal) return;
    for (const side of [1, -1]) fit(g, side, m.name);
  });
}
