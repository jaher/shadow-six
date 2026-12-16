/**
 * M5 "Blind Justice" art pass (visual only; docs/missions/m05.md §4, §5): the granite massif as a real sloped rock face
 * (scree foot, steep fractured upper face with snow ledges, a climbing gully up the east face), the summit plateau and
 * the massif carried on past the N / E map edges, the valley drop's rock lip on the village side, and the props the
 * library has no model for (the village privy).
 * Nothing here touches the nav grid: the massif / plateau / valley footprints stay the mission's (cliff structures).
 * @module missions/scripts/m05-art
 */
import * as THREE from 'three';
import { dressingMaterial, fbm, boulderGeometry, seedOf } from '../../art/dressing.js';
import { addSnowCover } from '../../art/terrain/snowfx.js';
import { propSnowAmount, coverPropsWithSnow } from '../../art/terrain.js';
import { setGameplayGeometry } from '../../engine/gameplay-geometry.js';

const EMPTY_GAME = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([], 3)); return g; })();
const emptyGameplay = () => EMPTY_GAME;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1)); return t * t * (3 - 2 * t); };

/** Resample a polyline to n + 1 points evenly spaced by arc length. */
export function resample(line, n) {
  const seg = [], acc = [0];
  for (let i = 1; i < line.length; i++) { const L = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); seg.push(L); acc.push(acc[i - 1] + L); }
  const total = acc[acc.length - 1], out = [];
  for (let k = 0, i = 0; k <= n; k++) {
    const s = (total * k) / n;
    while (i < seg.length - 1 && acc[i + 1] < s) i++;
    const t = seg[i] ? (s - acc[i]) / seg[i] : 0;
    out.push([lerp(line[i][0], line[i + 1][0], t), lerp(line[i][1], line[i + 1][1], t)]);
  }
  return out;
}

/**
 * Height profile of the face over u ∈ [0, 1] (0 = foot on the field, 1 = the rim): a scree apron over the first third
 * that gains ~18 % of the height, then the steep upper face. Concave (under the straight foot→rim line), so the Green
 * Beret's climb line (a straight segment) runs outside the rock.
 */
export function faceProfile(u) {
  return u < 0.38 ? 0.16 * Math.pow(u / 0.38, 1.25) : 0.16 + 0.84 * Math.pow((u - 0.38) / 0.62, 0.78);
}

/**
 * The massif face between the rim polyline (at y = h) and the foot polyline (y = 0), lofted station by station.
 * The foot row stays exactly on the foot line (never bulging onto the walkable field), the rim row on the rim.
 * @param {number[][]} rim  [x, z] W → E along the plateau edge
 * @param {number[][]} foot [x, z] W → E along the massif's foot
 * @param {{h?:number, n?:number, rows?:number, gully?:number[], seed?:string}} [o] gully: [x, halfWidth, depth] of the
 *   climbing gully cut into the face
 */
export function massifFace(rim, foot, o = {}) {
  const h = o.h ?? 16, n = o.n ?? 140, rows = o.rows ?? 26, seed = seedOf(o.seed ?? 'm05:massif') & 0xffff;
  const R = resample(rim, n), F = resample(foot, n);
  const pos = [], uv = [], idx = [];
  let arc = 0;
  for (let i = 0; i <= n; i++) {
    if (i) arc += Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]) * 0.5 + Math.hypot(F[i][0] - F[i - 1][0], F[i][1] - F[i - 1][1]) * 0.5;
    const [fx, fz] = F[i], [rx, rz] = R[i];
    const run = Math.hypot(rx - fx, rz - fz) || 1, dx = (rx - fx) / run, dz = (rz - fz) / run; // into the rock (plan)
    let slope = 0;
    for (let r = 0; r <= rows; r++) {
      const u = r / rows, env = Math.sin(Math.PI * u);              // no displacement on the foot and rim rows
      let x = lerp(fx, rx, u), z = lerp(fz, rz, u), y = h * faceProfile(u);
      // fracture columns (plan, along the run) + strata benches (each ~2.2 m band leans back: snow ledges)
      const col = fbm(x * 0.21 + z * 0.06, y * 0.05, z * 0.21 - x * 0.04, seed, 4);
      const fine = fbm(x * 1.05, y * 0.8, z * 1.05, seed + 7, 2);
      const band = (y / 2.2) % 1;
      let d = (1.5 * col + 0.3 * fine) * env + (u > 0.36 && u < 0.97 ? 0.55 * (band - 0.5) : 0);
      if (o.gully) { const [gx, gw, gd] = o.gully; d += gd * Math.exp(-(((x - gx) / gw) ** 2)) * env; }
      d = Math.max(-0.9 * env, d);                                      // outward bulges stay small
      d = Math.min((1 - u) * run - 0.05 * env, Math.max(-u * run + 0.05 * env, d)); // never past the rim or the foot
      x += dx * d; z += dz * d;
      if (r > 0 && r < rows) y += 0.25 * fine * env;
      const pr = pos.length / 3 - 1;
      if (r) slope += Math.hypot(x - pos[pr * 3], y - pos[pr * 3 + 1], z - pos[pr * 3 + 2]);
      pos.push(x, y, z); uv.push(arc / 4, slope / 4);
    }
    slope = 0;
  }
  const W = rows + 1;
  for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
    const a = i * W + r, b = (i + 1) * W + r;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // the loft winds one way or the other depending on the lines' order: face the normals outward (towards the field)
  const nrm = geo.getAttribute('normal'), mid = Math.floor(n / 2) * W + Math.floor(rows / 2);
  const out = [F[n >> 1][0] - R[n >> 1][0], F[n >> 1][1] - R[n >> 1][1]];
  if (nrm.getX(mid) * out[0] + nrm.getZ(mid) * out[1] < 0) { geo.setIndex(idx.map((_, k) => idx[k - (k % 3) + [0, 2, 1][k % 3]])); geo.computeVertexNormals(); }
  // soften the top 3 face rows' normals upward so lighting and snow cover roll over the granite crest smoothly
  const nAttr = geo.getAttribute('normal');
  for (let i = 0; i <= n; i++) {
    for (let k = 0; k < 3; k++) {
      const r = rows - k, vi = i * W + r;
      const wUp = k === 0 ? 0.56 : k === 1 ? 0.30 : 0.14;
      const nx = nAttr.getX(vi) * (1 - wUp), ny = nAttr.getY(vi) * (1 - wUp) + wUp, nz = nAttr.getZ(vi) * (1 - wUp);
      const L = Math.hypot(nx, ny, nz) || 1;
      nAttr.setXYZ(vi, nx / L, ny / L, nz / L);
    }
  }
  nAttr.needsUpdate = true;
  const mat = dressingMaterial('graniteFace');
  if (!mat.userData.snowCover && mat.isMeshStandardMaterial) {
    // snow on the ledges and the scree only (up-facing beyond ~45°): the steep granite stays bare
    addSnowCover(mat, { uniforms: { uSnowAmt: propSnowAmount(), uSnowBias: { value: -0.3 } } });
    mat.userData.snowCover = true;
  }
  const m = new THREE.Mesh(geo, mat);
  m.name = 'm05:massif_face'; m.castShadow = true; m.receiveShadow = true;
  return m;
}

/**
 * Eroded alpine crest transition along the summit massif rim (visual only):
 *  - `m05:massif_cornice`: a lumpy, wind-packed snow cornice and drift apron that rises smoothly out of the summit
 *    plateau (its inland toe tucked steeply 9 cm under the snow slab to avoid z-fighting), rolls softly over the
 *    plateau's straight edge, and spills in scalloped snow tongues down onto the upper granite face with wind-scoured
 *    notches;
 *  - `m05:massif_crest_rock`: merged weathered granite caprock slabs and rim crags breaking through the snow lip
 *    (especially along wind-scoured gaps), so the cliff top reads as eroded mountain rock rather than a sharp box edge.
 * Clears the upper cable-car station masonry abutment and eases cleanly across the east climbing gully.
 */
export function massifCrest(rim, foot, o = {}) {
  const g = new THREE.Group(); g.name = 'm05:massif_crest';
  const h = o.h ?? 16, n = o.n ?? 160, seed = seedOf(o.seed ?? 'm05:crest') & 0xffff;
  const R = resample(rim, n), F = resample(foot, n);
  const topY = h - 0.02; // matches terrainPrism(art.plateau, SUMMIT_Y - 0.02 + ...)

  // 1. Sculpted snow cornice & drift apron along the rim (1 merged mesh)
  const profN = 9;
  const pos = [], uv = [], idx = [];
  let arc = 0;
  for (let i = 0; i <= n; i++) {
    if (i) arc += Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]);
    const [rx, rz] = R[i], [fx, fz] = F[i];
    const run = Math.hypot(rx - fx, rz - fz) || 1;
    // (dx, dz) points inward onto the plateau; (-dx, -dz) points outward over the cliff drop
    const dx = (rx - fx) / run, dz = (rz - fz) / run;
    // Taper off cleanly right at the cable-car upper station brick abutment (x ~ 64.5, z ~ 52.8) and very ends
    const endFade = sstep(0, 2.5, i) * sstep(0, 2.5, n - i);
    const pierDist = Math.hypot((rx - 64.6) * 0.95, (rz - 52.6) * 0.9);
    const pierClear = sstep(0.9, 2.3, pierDist);
    // Ease gently across the east climbing gully so the climb notch stays natural and clear
    let gullyFactor = 1;
    if (o.gully) {
      const [gx, gw] = o.gully;
      gullyFactor = 0.32 + 0.68 * sstep(gw * 0.45, gw * 1.45, Math.abs(rx - gx));
    }
    const env = endFade * pierClear * gullyFactor;

    // Multi-scale organic drift / wind-scour modulation
    const f01 = (v) => clamp01(0.5 + 0.62 * v);
    const broad = f01(fbm(arc * 0.14, 1.3, 2.7, seed, 3));
    const lobe = Math.abs(Math.sin(arc * 0.48 + 1.9 * fbm(arc * 0.12, 3.1, 0.4, seed + 5, 2))) ** 0.7;
    const lump = 0.16 * fbm(arc * 0.85, 0.7, 1.1, seed + 9, 2) + 0.06 * fbm(arc * 2.1, 2.3, 0.5, seed + 13, 1);
    // Occasional wind-scoured thin spots where granite caprock ribs show through
    const scour = 0.45 + 0.55 * sstep(-0.22, 0.32, fbm(arc * 0.22, 4.1, 0.9, seed + 17, 2));

    const back = (1.55 + 1.25 * broad + 0.40 * lobe) * Math.max(0.3, env);
    const crestH = (0.16 + 0.28 * broad * scour + Math.max(0, lump) * 0.5) * env;
    const over = (0.38 + 0.52 * broad + 0.36 * lobe) * env * scour;
    const spill = (0.68 + 0.95 * broad * scour + 0.40 * lobe) * Math.max(0.25, env);

    // 9 cross-section stations: [inlandOffset (+ into plateau, - out over cliff), y]
    // Station 0 dives 9 cm below topY over 0.35 m so the snow blanket meets the plateau with zero z-fighting
    const sec = [
      [back + 0.38, topY - 0.10],
      [back, topY + 0.018 * env],
      [back * 0.58, topY + crestH * 0.74],
      [back * 0.16, topY + crestH],
      [-over * 0.24, topY + crestH * 0.56],
      [-over * 0.72, topY - 0.08 * env - 0.10 * spill],
      [-over * 1.02, topY - spill * 0.48],
      [-over * 0.62, topY - spill],
      [0.35, topY - spill - 0.28],
    ];
    let sAcc = 0;
    for (let r = 0; r < profN; r++) {
      let [inOff, py] = sec[r];
      // Organic 3D wind-carved snow lumpiness along the brow (zero at buried ends so edges stay tucked)
      if (r >= 2 && r <= 7 && env > 0.05) {
        const wgt = Math.sin(Math.PI * ((r - 1) / 7)) * env;
        const n3 = 0.11 * fbm((rx + dx * inOff) * 0.65, py * 0.5, (rz + dz * inOff) * 0.65, seed + 29, 2);
        py += n3 * wgt;
        inOff -= 0.14 * n3 * wgt;
      }
      const px = rx + dx * inOff, pz = rz + dz * inOff;
      if (r > 0) {
        const pr = pos.length / 3 - 1;
        sAcc += Math.hypot(px - pos[pr * 3], py - pos[pr * 3 + 1], pz - pos[pr * 3 + 2]);
      }
      pos.push(px, py, pz);
      // World-scale plan/unfolded UVs matching terrainPrism tile: 4
      uv.push((px - dx * sAcc * 0.25) / 4, (pz - dz * sAcc * 0.25) / 4);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < profN - 1; r++) {
      const a = i * profN + r, b = (i + 1) * profN + r;
      if ((i + r) % 2) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const cGeo = new THREE.BufferGeometry();
  cGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  cGeo.setIndex(idx);
  cGeo.computeVertexNormals();
  // Ensure the cornice crest normals face up/outward (consistent regardless of rim polyline direction)
  const cN = cGeo.getAttribute('normal'), cMid = Math.floor(n / 2) * profN + 3;
  if (cN.getY(cMid) < 0) {
    cGeo.setIndex(idx.map((_, k) => idx[k - (k % 3) + [0, 2, 1][k % 3]]));
    cGeo.computeVertexNormals();
  }
  setGameplayGeometry(cGeo, emptyGameplay());
  const cMesh = new THREE.Mesh(cGeo, dressingMaterial('snow'));
  cMesh.name = 'm05:massif_cornice'; cMesh.castShadow = true; cMesh.receiveShadow = true;
  g.add(cMesh);

  // 2. Eroded granite caprock outcrops & rim slabs breaking through the snow lip (1 merged mesh)
  let s = (seed ^ 0x51a7c3) >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const rPos = [], rNorm = [], rUv = [], rIdx = [];
  let vOff = 0;
  const pushBoulder = (px, py, pz, rxS, ryS, rzS, yaw, pitch, roll, bSeed) => {
    const bg = boulderGeometry(rxS, ryS, rzS, bSeed, 2);
    bg.rotateX(pitch); bg.rotateY(yaw); bg.rotateZ(roll);
    bg.translate(px, py, pz);
    const P = bg.attributes.position, Nm = bg.attributes.normal, U = bg.attributes.uv, I = bg.index;
    for (let k = 0; k < P.count; k++) {
      rPos.push(P.getX(k), P.getY(k), P.getZ(k));
      rNorm.push(Nm.getX(k), Nm.getY(k), Nm.getZ(k));
      rUv.push(U ? U.getX(k) : 0, U ? U.getY(k) : 0);
    }
    if (I) for (let k = 0; k < I.count; k++) rIdx.push(I.getX(k) + vOff);
    else for (let k = 0; k < P.count; k++) rIdx.push(k + vOff);
    vOff += P.count;
    bg.dispose();
  };
  // Sparse, irregular, low-profile weathered granite ledges embedded into the upper shoulder (never a uniform necklace
  // of round boulders along the rim): clusters break through wind-scoured gaps with wide clean snow stretches between
  for (let i = 6; i < n - 4;) {
    i += 6 + Math.floor(rnd() * 11);
    if (i >= n - 4) break;
    const [rx, rz] = R[i], [fx, fz] = F[i];
    // Skip right on the cable-car masonry abutment
    if (Math.hypot((rx - 64.6) * 0.95, (rz - 52.6) * 0.9) < 3.4) continue;
    // Skip inside the climbing gully core (keep rocks flanking its shoulders!)
    if (o.gully && Math.abs(rx - o.gully[0]) < o.gully[1] * 1.05) continue;
    const run = Math.hypot(rx - fx, rz - fz) || 1;
    const dx = (rx - fx) / run, dz = (rz - fz) / run;
    const tx = -dz, tz = dx;
    const rimYaw = Math.atan2(tx, tz);
    const cluster = 1 + (rnd() < 0.55 ? 1 : 0);
    for (let k = 0; k < cluster; k++) {
      const big = k === 0;
      // Elongated stratified slabs oriented roughly along the rim, embedded deep into the cliff brow
      const sx = big ? 0.55 + rnd() * 0.55 : 0.26 + rnd() * 0.32;
      const sy = sx * (0.28 + rnd() * 0.22);
      const sz = sx * (1.15 + rnd() * 0.65);
      const inOff = big ? -0.22 - rnd() * 0.38 : -0.10 - rnd() * 0.55;
      const along = (k === 0 ? 0 : (rnd() < 0.5 ? -1 : 1) * (0.8 + rnd() * 0.9));
      const px = rx + dx * inOff + tx * along, pz = rz + dz * inOff + tz * along;
      const py = topY - (big ? 0.46 + rnd() * 0.42 : 0.36 + rnd() * 0.48);
      pushBoulder(px, py, pz, sx, sy, sz, rimYaw + (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25, Math.floor(rnd() * 1e9));
    }
  }
  if (rIdx.length) {
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setAttribute('normal', new THREE.Float32BufferAttribute(rNorm, 3));
    rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rGeo.setIndex(rIdx);
    setGameplayGeometry(rGeo, emptyGameplay());
    const mat = dressingMaterial('graniteFace');
    if (!mat.userData.snowCover && mat.isMeshStandardMaterial) {
      addSnowCover(mat, { uniforms: { uSnowAmt: propSnowAmount(), uSnowBias: { value: -0.3 } } });
      mat.userData.snowCover = true;
    }
    const rMesh = new THREE.Mesh(rGeo, mat);
    rMesh.name = 'm05:massif_crest_rock'; rMesh.castShadow = true; rMesh.receiveShadow = true;
    g.add(rMesh);
  }
  return g;
}

/** Scree boulders on the massif's apron and rugged rim outcrops (strictly inside the massif slope: field and plateau stay clear). */
export function screeBoulders(rim, foot, o = {}) {
  const g = new THREE.Group(); g.name = 'm05:scree';
  const n = Math.max(96, o.count ?? 96), h = o.h ?? 16, R = resample(rim, n), F = resample(foot, n);
  let s = seedOf(o.seed ?? 'm05:scree') >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const place = (i, u, r, flat, mat) => {
    const idx = Math.max(0, Math.min(n, i));
    const x = lerp(F[idx][0], R[idx][0], u), z = lerp(F[idx][1], R[idx][1], u), y = h * faceProfile(u);
    const b = new THREE.Mesh(boulderGeometry(r, r * flat, r * (0.65 + rnd() * 0.55), Math.floor(rnd() * 1e9), 2), dressingMaterial(mat));
    b.position.set(x, y - r * flat * 0.38, z);
    b.rotation.set((rnd() - 0.5) * 0.45, rnd() * 6.28, (rnd() - 0.5) * 0.45);
    b.castShadow = true; b.receiveShadow = true;
    g.add(b);
  };
  // clustered scree piles along the foot apron (irregular spacing and multi-size clumping, never a uniform single-file line)
  for (let i = 1; i < n;) {
    const gap = 3 + Math.floor(rnd() * 6);
    i += gap;
    if (i >= n) break;
    const run = Math.hypot(R[i][0] - F[i][0], R[i][1] - F[i][1]) || 1;
    const cluster = 2 + Math.floor(rnd() * 4);
    for (let k = 0; k < cluster; k++) {
      const ci = i + Math.round((rnd() - 0.5) * 3);
      const big = k === 0 && rnd() < 0.65;
      const r = big ? 0.65 + rnd() * 0.75 : 0.22 + rnd() * 0.45;
      const uMin = Math.min(0.32, (r + 0.35) / run);
      const u = Math.min(0.38, uMin + (big ? 0.04 + rnd() * 0.16 : rnd() * 0.26));
      place(ci, u, r, 0.5 + rnd() * 0.35, rnd() < 0.55 ? 'rockDark' : 'rock');
    }
  }
  return g;
}

const inPoly = (x, z, pts) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

/**
 * The valley's rim lip on the village side: granite outcrops and slabs breaking through the snow along the top of the
 * carved bank, with fallen blocks part-way down, so the 14 m drop reads as an edge from the default camera. Every block
 * stands inside the carve outline (the blocked `valley_rim` cliff), never on the walkable village ground.
 * @param {number[][]} edge  the rim polyline (on the carve outline)
 * @param {number[][]} outline the carve polygon
 * @param {(x:number, z:number) => number} ground terrain height (the carve field)
 * @param {{count?:number, seed?:string, avoid?:number[][]}} [o] avoid: [x, z, r] trunks the blocks keep clear of
 */
export function rimLip(edge, outline, ground, o = {}) {
  const g = new THREE.Group(); g.name = 'm05:valley_lip';
  const n = o.count ?? 90, E = resample(edge, n);
  let s = seedOf(o.seed ?? 'm05:lip') >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const avoid = o.avoid || [];
  const add = (x, z, r, flat, mat) => {
    if (!inPoly(x, z, outline) || avoid.some(([ax, az, ar]) => Math.hypot(ax - x, az - z) < ar + r)) return;
    const b = new THREE.Mesh(boulderGeometry(r, r * flat, r * (0.6 + rnd() * 0.5), Math.floor(rnd() * 1e9), 2), dressingMaterial(mat));
    b.position.set(x, ground(x, z) - r * flat * 0.3, z); b.rotation.set((rnd() - 0.5) * 0.5, rnd() * 6.28, (rnd() - 0.5) * 0.5);
    b.castShadow = true; b.receiveShadow = true;
    g.add(b);
  };
  for (let i = 0; i <= n; i++) {
    const a = E[Math.max(0, i - 1)], b = E[Math.min(n, i + 1)];
    let nx = -(b[1] - a[1]), nz = b[0] - a[0];
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    if (!inPoly(E[i][0] + nx, E[i][1] + nz, outline)) { nx = -nx; nz = -nz; } // into the valley
    // the lip: granite crags breaking out of the bank top right at the edge (their dark flanks show from above)
    if (rnd() < 0.85) { const r = 0.7 + rnd() * 1.0, t = 0.35 + r * 0.55 + rnd() * 0.3; add(E[i][0] + nx * t, E[i][1] + nz * t, r, 0.85 + rnd() * 0.5, 'graniteFace'); } // (snow on its tops only)
    // blocks fallen down the bank face
    if (rnd() < 0.5) { const r = 0.5 + rnd() * 0.9, t = 2.4 + rnd() * 3.2; add(E[i][0] + nx * t, E[i][1] + nz * t, r, 0.7 + rnd() * 0.3, 'rockDark'); }
  }
  return g;
}

/** Hide a structure's placeholder meshes and hang a procedural visual (built in world coordinates) under it. */
export function swapVisual(world, id, visual) {
  const o = world.structures?.get?.(id)?.object3d;
  if (!o || !visual) return false;
  for (const c of o.children) c.visible = false;
  o.visible = true;
  o.updateMatrixWorld(true);
  visual.applyMatrix4(o.matrixWorld.clone().invert());
  visual.name = `m05art:${id}`;
  o.add(visual);
  o.userData.m05Art = true;
  return true;
}

/**
 * The village privy (the library has no Norwegian one; the Oldenburg privy is M20's own): a plank box with a mono-pitch
 * roof and a stone step, from the castle kit's privy builder.
 * @param {object} world
 * @param {string[]} ids the privy structures (variant `outhouse_plank`: no library pick, building-props VARIANT_HINTS)
 */
export async function buildPrivies(world, ids) {
  if (!ids?.length) return 0;
  const { buildOuthouse } = await import('../../art/castle-kit.js');
  let n = 0;
  for (const id of ids) {
    const s = world.structures?.get?.(id)?.def;
    if (!s) continue;
    const v = buildOuthouse({ x: s.x, z: s.z, rot: s.rot ?? 0, w: s.w, d: s.d, seed: s.id });
    coverPropsWithSnow(v, propSnowAmount().value || 1); // built after the scene's prop snow pass: give its roof the same snow
    if (swapVisual(world, s.id, v)) n++;
  }
  return n;
}
