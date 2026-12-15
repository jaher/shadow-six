/**
 * Load-time roof UV repair for building-library GLBs (LOD0 authored UV errors and LOD1/LOD2 decimation UV shredding).
 *
 * Blender's Decimate modifier merges vertices across roof UV seams and subdivisions when producing LOD1/LOD2 meshes,
 * leaving ~200 pitched-roof buildings with 2x–40x stretched, diagonally sheared, oversized roof tiles whenever zoomed
 * out below 0.8 (or at all zooms on the low preset). A smaller set of LOD0 assets also shipped with 90°-rotated
 * corrugated/thatch/slate slopes or stretched snow/slate triangles (e.g. hangar_a, tank_shed_de, fuel_depot,
 * station_rail_a/b, lighthouse, lean_to_mud_bq, barn_a_snow).
 *
 * For each roof-material mesh group whose roof faces have bad UVs (stretch, skew, degenerate UV, rotated courses on
 * directional finishes, or scale far off canonical), connected coplanar slope components containing bad triangles are
 * reprojected onto the slope's exact physical frame:
 *   hDir   = normalize(up × N)          (horizontal along the eave)
 *   uSlope = normalize(N × hDir)        (upslope from eave to ridge, uSlope.y > 0)
 *   u = dot(p, hDir)   * scale / repX
 *   v = dot(p, uSlope) * scale / repY
 * Only vertices where adjacent triangles disagree on UV (ridges, hips, valleys, eaves) are split; every other vertex
 * attribute — including baked AO on uv1 (channel 1) — is copied verbatim. Clean meshes incur zero mutations.
 *
 * @module art/roof-uv-fix
 */
import * as THREE from 'three';

/**
 * Canonical tiling density (repeats per metre) and directionality for shared library roof finishes.
 * Values match the exact LOD0 median across the 425-asset building library.
 * @type {Array<[RegExp, number, boolean]>}
 */
export const ROOF_SCALES = [
  [/roof_slate_b/, 1 / 1.5, true],
  [/roof_slate/, 1 / 3.0, true],
  [/roof_terracotta/, 1 / 2.5, true],
  [/roof_tile_flat/, 1 / 2.6, true],
  [/roof_pantile_black/, 1 / 2.0, true],
  [/roof_shingle/, 1 / 1.4, true],
  [/roof_thatch/, 1 / 2.5, true],
  [/corrugated_galv/, 1 / 1.8, true],
  [/corrugated_rust/, 1 / 2.0, true],
  [/corrugated_zinc/, 1 / 2.7, true],
  [/tar_paper_batten/, 1 / 3.6, true],
  [/tar_paper/, 1 / 2.5, false],
  [/bitumen_felt/, 1 / 2.5, false],
  [/snow_soft/, 1 / 3.0, false],
  [/\bsnow\b|^kit:snow(~|$)/, 1 / 3.0, false],
  [/\bsod\b|turf_grass/, 1 / 2.0, false],
];

/**
 * Match a Three.js material to its canonical roof UV spec, or null if not an eligible tiling roof material.
 * Never touches materials without a diffuse map, materials with rotated KHR_texture_transform, or materials whose
 * baked aoMap reads UV channel 0.
 * @returns {{ scale: number, directional: boolean, repX: number, repY: number } | null}
 */
export function roofMaterialSpec(mat) {
  if (!mat || !mat.map) return null;
  if (mat.aoMap && (mat.aoMap.channel ?? 0) === 0) return null;
  if (Math.abs(mat.map.rotation ?? 0) > 1e-4) return null;
  const tag = `${mat.name || ''} ${mat.map.name || ''} ${mat.map.userData?.uri || ''}`;
  for (const [re, scale, directional] of ROOF_SCALES) {
    if (re.test(tag)) {
      const repX = mat.map.repeat?.x || 1;
      const repY = mat.map.repeat?.y || 1;
      const vSign = mat.map.flipY ? 1 : -1; // glTF flipY=false: v=0 top (ridge), v=1 bottom (eave) -> v increases downslope
      return { scale, directional, repX, repY, vSign };
    }
  }
  return null;
}

const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _N = new THREE.Vector3();
const _hDir = new THREE.Vector3(), _uSlope = new THREE.Vector3();
const _gU = new THREE.Vector3(), _gV = new THREE.Vector3();
const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Inspect and repair broken roof UVs on a single mesh (in place). Returns the number of reprojected triangles.
 */
function fixMeshRoofUVs(mesh) {
  const geo = mesh.geometry;
  if (!geo) return 0;
  const pos = geo.getAttribute('position');
  const uvAttr = geo.getAttribute('uv');
  if (!pos || !uvAttr) return 0;

  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const idx = geo.index;
  const totalIndices = idx ? idx.count : pos.count;
  const groups = geo.groups?.length ? geo.groups : [{ start: 0, count: totalIndices, materialIndex: 0 }];

  // Quick check: does any material group have an eligible roof material?
  const groupSpecs = groups.map((g) => roofMaterialSpec(mats[g.materialIndex] || mats[0]));
  if (!groupSpecs.some(Boolean)) return 0;

  const M = mesh.matrixWorld;
  const toReproject = []; // { triStart, i0, i1, i2, nx, ny, nz, flat, spec, p0x..p2z }

  for (let gi = 0; gi < groups.length; gi++) {
    const spec = groupSpecs[gi];
    if (!spec) continue;
    const grp = groups[gi];
    const { scale: canon, directional, repX, repY } = spec;

    // Gather all roof triangles in this material group
    const roofTris = [];
    let roofArea = 0;
    let badArea = 0;

    for (let i = grp.start; i + 2 < grp.start + grp.count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;

      _p0.fromBufferAttribute(pos, i0).applyMatrix4(M);
      _p1.fromBufferAttribute(pos, i1).applyMatrix4(M);
      _p2.fromBufferAttribute(pos, i2).applyMatrix4(M);
      _e1.subVectors(_p1, _p0);
      _e2.subVectors(_p2, _p0);
      _N.crossVectors(_e1, _e2);
      const twiceA = _N.length();
      if (twiceA < 1e-5) continue;
      const area = 0.5 * twiceA;
      _N.divideScalar(twiceA);
      if (_N.y <= 0.15) continue;

      const flat = _N.y >= 0.985;
      const u0 = uvAttr.getX(i0) * repX, v0 = uvAttr.getY(i0) * repY;
      const u1 = uvAttr.getX(i1) * repX, v1 = uvAttr.getY(i1) * repY;
      const u2 = uvAttr.getX(i2) * repX, v2 = uvAttr.getY(i2) * repY;
      const du1 = u1 - u0, du2 = u2 - u0, dv1 = v1 - v0, dv2 = v2 - v0;

      _t1.crossVectors(_N, _e2);
      _t2.crossVectors(_e1, _N);
      _gU.copy(_t1).multiplyScalar(du1).addScaledVector(_t2, du2).divideScalar(twiceA);
      _gV.copy(_t1).multiplyScalar(dv1).addScaledVector(_t2, dv2).divideScalar(twiceA);

      const guLen = _gU.length(), gvLen = _gV.length();
      const det = (0.5 * Math.abs(du1 * dv2 - du2 * dv1)) / area;

      let bad = false;
      if (det < 1e-5 || guLen < 1e-4 || gvLen < 1e-4) {
        bad = true;
      } else {
        const a11 = guLen * guLen, a22 = gvLen * gvLen, a12 = _gU.dot(_gV);
        const tr = a11 + a22;
        const disc = Math.sqrt(Math.max(0, (a11 - a22) * (a11 - a22) + 4 * a12 * a12));
        const sMax = Math.sqrt(Math.max(0, 0.5 * (tr + disc)));
        const sMin = Math.sqrt(Math.max(0, 0.5 * (tr - disc)));
        const stretch = sMin > 1e-6 ? sMax / sMin : 999;
        const skew = Math.abs(a12) / (guLen * gvLen);
        const sc = Math.sqrt(det);

        if (flat) {
          if (stretch > 1.65 || skew > 0.28 || (directional && (sc < canon * 0.55 || sc > canon * 1.8))) bad = true;
        } else {
          if (stretch > 1.45 || skew > 0.22) {
            bad = true;
          } else if (directional) {
            _hDir.crossVectors(_up, _N).normalize();
            _uSlope.crossVectors(_N, _hDir).normalize();
            const angU = (Math.atan2(Math.abs(_gU.dot(_uSlope)), Math.abs(_gU.dot(_hDir))) * 180) / Math.PI;
            if (angU > 12 || sc < canon * 0.58 || sc > canon * 1.75) bad = true;
          }
        }
      }

      roofArea += area;
      if (bad) badArea += area;
      roofTris.push({
        triStart: i, i0, i1, i2,
        nx: _N.x, ny: _N.y, nz: _N.z,
        area, flat, bad,
        p0x: _p0.x, p0y: _p0.y, p0z: _p0.z,
        p1x: _p1.x, p1y: _p1.y, p1z: _p1.z,
        p2x: _p2.x, p2y: _p2.y, p2z: _p2.z,
      });
    }

    // Leave clean meshes completely untouched
    if (badArea < 0.4 && (roofArea < 1e-3 || badArea / roofArea < 0.05)) continue;

    // Group roof triangles into connected coplanar slope components so an entire damaged slope is reprojected
    // seamlessly without internal UV seams between fixed and marginally-passing triangles.
    const nT = roofTris.length;
    const par = new Int32Array(nT);
    for (let k = 0; k < nT; k++) par[k] = k;
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) par[ra] = rb; };

    const byPos = new Map();
    const qKey = (x, y, z) => `${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)}`;
    for (let k = 0; k < nT; k++) {
      const t = roofTris[k];
      for (const key of [qKey(t.p0x, t.p0y, t.p0z), qKey(t.p1x, t.p1y, t.p1z), qKey(t.p2x, t.p2y, t.p2z)]) {
        let list = byPos.get(key);
        if (!list) byPos.set(key, list = []);
        for (let j = 0; j < list.length; j++) {
          const o = roofTris[list[j]];
          if (o.flat === t.flat && o.nx * t.nx + o.ny * t.ny + o.nz * t.nz > 0.96) union(k, list[j]);
        }
        list.push(k);
      }
    }

    const compStats = new Map();
    for (let k = 0; k < nT; k++) {
      const r = find(k), t = roofTris[k];
      let cs = compStats.get(r);
      if (!cs) compStats.set(r, cs = { area: 0, badArea: 0, nx: 0, ny: 0, nz: 0 });
      cs.area += t.area;
      if (t.bad) cs.badArea += t.area;
      cs.nx += t.nx * t.area; cs.ny += t.ny * t.area; cs.nz += t.nz * t.area;
    }

    for (let k = 0; k < nT; k++) {
      const t = roofTris[k];
      const cs = compStats.get(find(k));
      if (!t.bad && cs.badArea < 0.25 && cs.badArea / Math.max(1e-6, cs.area) < 0.08) continue;
      // Use the component's area-weighted average normal only on truly planar slopes (both 3D normal and horizontal
      // eave azimuth within ~5 deg), so gently-curved/shallow organic roofs (thatch canopies) keep exact per-facet frames.
      const len = Math.hypot(cs.nx, cs.ny, cs.nz);
      const ax = len > 1e-5 ? cs.nx / len : t.nx, ay = len > 1e-5 ? cs.ny / len : t.ny, az = len > 1e-5 ? cs.nz / len : t.nz;
      const hlA = Math.hypot(ax, az), hlT = Math.hypot(t.fx ?? t.nx, t.fz ?? t.nz);
      const azDot = hlA > 1e-5 && hlT > 1e-5 ? (ax * t.nx + az * t.nz) / (hlA * hlT) : 1;
      const useAvg = len > 1e-5 && ax * t.nx + ay * t.ny + az * t.nz > 0.996 && azDot > 0.996;
      t.fx = useAvg ? ax : t.nx;
      t.fy = useAvg ? ay : t.ny;
      t.fz = useAvg ? az : t.nz;
      t.spec = spec;
      toReproject.push(t);
    }
  }

  if (!toReproject.length) return 0;

  // Apply new UVs, splitting vertices only where two triangles disagree on UV (ridges, hips, valleys, eaves).
  const oldCount = pos.count;
  const newUV = new Float32Array(oldCount * 2);
  for (let i = 0; i < oldCount; i++) {
    newUV[i * 2] = uvAttr.getX(i);
    newUV[i * 2 + 1] = uvAttr.getY(i);
  }

  // Track which vertices are used by untouched triangles so we never overwrite an untouched triangle's UV.
  const reprojectSet = new Set(toReproject.map((t) => t.triStart));
  const locked = new Uint8Array(oldCount);
  for (let i = 0; i + 2 < totalIndices; i += 3) {
    if (reprojectSet.has(i)) continue;
    const a = idx ? idx.getX(i) : i;
    const b = idx ? idx.getX(i + 1) : i + 1;
    const c = idx ? idx.getX(i + 2) : i + 2;
    locked[a] = 1; locked[b] = 1; locked[c] = 1;
  }

  const assigned = new Uint8Array(oldCount);
  // Ensure we work with a mutable index array (if non-indexed, create 0..count-1)
  const newIndices = new Uint32Array(totalIndices);
  if (idx) {
    for (let i = 0; i < totalIndices; i++) newIndices[i] = idx.getX(i);
  } else {
    for (let i = 0; i < totalIndices; i++) newIndices[i] = i;
  }

  // Extra vertices created by UV seam splits: store source vertex index + new (u, v)
  const extras = []; // { src, u, v }
  const splitLookup = new Map(); // `${src}|${qU}|${qV}` -> newVertexIndex

  const assignVert = (vi, u, v) => {
    if (!locked[vi]) {
      if (!assigned[vi]) {
        newUV[vi * 2] = u;
        newUV[vi * 2 + 1] = v;
        assigned[vi] = 1;
        return vi;
      }
      if (Math.abs(newUV[vi * 2] - u) < 1e-4 && Math.abs(newUV[vi * 2 + 1] - v) < 1e-4) return vi;
    } else if (Math.abs(newUV[vi * 2] - u) < 1e-4 && Math.abs(newUV[vi * 2 + 1] - v) < 1e-4) {
      return vi;
    }
    const key = `${vi}|${Math.round(u * 2000)}|${Math.round(v * 2000)}`;
    const cached = splitLookup.get(key);
    if (cached !== undefined) return cached;
    const nv = oldCount + extras.length;
    extras.push({ src: vi, u, v });
    splitLookup.set(key, nv);
    return nv;
  };

  for (const t of toReproject) {
    const { scale, repX, repY, vSign } = t.spec;
    let hx, hy, hz, sx, sy, sz;
    if (t.flat) {
      hx = 1; hy = 0; hz = 0;
      sx = 0; sy = 0; sz = 1;
    } else {
      // hDir = normalize(up × N) = (nz, 0, -nx) / hypot(nx, nz)
      const hl = Math.hypot(t.fx, t.fz);
      if (hl < 1e-6) {
        hx = 1; hy = 0; hz = 0;
        sx = 0; sy = 0; sz = 1;
      } else {
        hx = t.fz / hl; hy = 0; hz = -t.fx / hl;
        // uSlope = N × hDir = (-nx*ny/hl, hl, -nz*ny/hl), uSlope.y = hl > 0 (upslope)
        sx = ((-t.fx * t.fy) / hl) * vSign;
        sy = hl * vSign;
        sz = ((-t.fz * t.fy) / hl) * vSign;
      }
    }
    const u0 = ((t.p0x * hx + t.p0y * hy + t.p0z * hz) * scale) / repX;
    const v0 = ((t.p0x * sx + t.p0y * sy + t.p0z * sz) * scale) / repY;
    const u1 = ((t.p1x * hx + t.p1y * hy + t.p1z * hz) * scale) / repX;
    const v1 = ((t.p1x * sx + t.p1y * sy + t.p1z * sz) * scale) / repY;
    const u2 = ((t.p2x * hx + t.p2y * hy + t.p2z * hz) * scale) / repX;
    const v2 = ((t.p2x * sx + t.p2y * sy + t.p2z * sz) * scale) / repY;

    newIndices[t.triStart] = assignVert(t.i0, u0, v0);
    newIndices[t.triStart + 1] = assignVert(t.i1, u1, v1);
    newIndices[t.triStart + 2] = assignVert(t.i2, u2, v2);
  }

  const newCount = oldCount + extras.length;
  if (extras.length > 0) {
    // Extend every geometry attribute cleanly (de-interleaving any InterleavedBufferAttribute)
    for (const [attrName, attr] of Object.entries(geo.attributes)) {
      if (attrName === 'uv') continue;
      const isz = attr.itemSize;
      const arr = new Float32Array(newCount * isz);
      for (let i = 0; i < oldCount; i++) {
        for (let k = 0; k < isz; k++) arr[i * isz + k] = attr.getComponent(i, k);
      }
      for (let e = 0; e < extras.length; e++) {
        const src = extras[e].src, dst = oldCount + e;
        for (let k = 0; k < isz; k++) arr[dst * isz + k] = attr.getComponent(src, k);
      }
      geo.setAttribute(attrName, new THREE.BufferAttribute(arr, isz));
    }
    const fullUV = new Float32Array(newCount * 2);
    fullUV.set(newUV);
    for (let e = 0; e < extras.length; e++) {
      const dst = oldCount + e;
      fullUV[dst * 2] = extras[e].u;
      fullUV[dst * 2 + 1] = extras[e].v;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(fullUV, 2));
    geo.setIndex(newCount > 65535 ? new THREE.Uint32BufferAttribute(newIndices, 1) : new THREE.Uint16BufferAttribute(newIndices, 1));
  } else {
    geo.setAttribute('uv', new THREE.BufferAttribute(newUV, 2));
  }

  return toReproject.length;
}

/**
 * Repair broken roof UVs across all meshes of a loaded building scene.
 * @param {THREE.Object3D} root
 * @returns {number} total roof triangles reprojected
 */
export function fixRoofUVs(root) {
  let fixed = 0;
  root.updateMatrixWorld?.(true);
  root.traverse((o) => {
    if (o.isMesh) fixed += fixMeshRoofUVs(o);
  });
  return fixed;
}
