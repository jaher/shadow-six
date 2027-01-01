/**
 * Placeholder-art pass: ground-level kit pieces with the shared PBR texture library (art/dressing.js sets) where the
 * audit (tools/audit/placeholder-audit.mjs) found flat-colour slabs —
 *   - railway track (`rail_track`): ballast bed, creosoted sleepers, steel rails (rusty sidings browner)
 *   - trench (`trench`): dug-out floor, earth parapets either side, a few sandbags and revetment stakes
 *   - shell crater (`crater`): scorched floor, thrown-up earth rim, clods and stones
 *   - mission terrain (M8 plateau, M10 shelf, M11 levels, M14 dunes): escarpment prisms with rock sides and a
 *     sand / gravel top, sloped ramps with a gravel track, wadi beds — replacing the flat-colour meshes of the
 *     mission scripts (same shapes and heights: the walk surfaces are unchanged)
 * World-scale UVs everywhere (tile metres per texture repeat). Plain colours in node (unit tests).
 * @module art/kit-terrain
 */
import * as THREE from 'three';
import { fieldCloth, layCourse } from './earthworks.js';
import { trenchRuin, ruinLook } from './ruin-walls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dressingMaterial, boxUV, consolidate, rng, seedOf, boulderGeometry, fbm } from './dressing.js';
import { paintedMaterial, iceFloe, snowCrustMaterial } from './kit-props.js';
import { dressWinterTrack } from './rail-winter.js';
import { winterRailFit } from './terrain/track-approach.js';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { desertSurface } from './terrain/desert.js';
import { bendStations, cutBank, cutRoad } from './terrain/cut-bank.js';
import { craterShape, sst, CRATER_FLOOR, CRATER_SKIRT_LIFT, SKIRT_FROM } from './crater-shape.js';

export { CRATER_FLOOR, CRATER_SKIRT_LIFT };

function mesh(geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
/** Scale a geometry's existing uv attribute (metres → repeats). */
function scaleUV(geo, k) {
  const uv = geo.attributes.uv;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
  return geo;
}
const pts2 = (points) => points.map((p) => (Array.isArray(p) ? p : [p.x, p.z]));

// ------------------------------------------------------------------------------------------ railway track

/**
 * Track along a polyline (world points; the returned group is in world coords at y = 0): ballast trapezoid, sleepers
 * every 0.65 m, two rails at standard gauge. `rusty` sidings: browner rails, sparser ballast.
 */
export function buildRailTrack(points, options = {}) {
  const { width = 2.4, rusty = false, mission, id } = options;
  const fit = winterRailFit(mission, id, points);
  if (fit) {
    const original = buildRailTrack(points, { width, rusty });
    const draw = buildRailTrack(fit.points, { ...options, mission: null, denseUntil: fit.denseUntil });
    return fit.finish(draw, original);
  }
  const raw = pts2(points), cp = [];
  for (const q of raw) if (!cp.length || Math.hypot(q[0] - cp[cp.length - 1][0], q[1] - cp[cp.length - 1][1]) > 1e-6) cp.push(q);
  const g = new THREE.Group(); g.name = 'kit:rail_track';
  if (cp.length < 2) return g;
  const gauge = 1.435, top = 0.03, bw = Math.max(2.6, width + 0.6);   // low bed: rail heads at 0.16 m
  // Interpolating centripetal Catmull-Rom through every centreline point, resampled by arc length.
  // A 0.18 m chord keeps even the tight junction curve faceting below screenshot visibility.
  const curve = new THREE.CatmullRomCurve3(cp.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const L = curve.getLength(); if (!(L > 1e-3)) return g;
  const divisions = Math.max(16, Math.ceil(L / 0.18)), samples = curve.getSpacedPoints(divisions);
  const frames = samples.map((v, i) => {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
    return { x: v.x, z: v.z, tx, tz };
  });
  // Short tangent extensions weld adjoining track ribbons through shared joints instead of butt gaps.
  const joint = 0.38, first = frames[0], last = frames[frames.length - 1];
  const ribbonFrames = [{ x: first.x - first.tx * joint, z: first.z - first.tz * joint, tx: first.tx, tz: first.tz },
    ...frames, { x: last.x + last.tx * joint, z: last.z + last.tz * joint, tx: last.tx, tz: last.tz }];
  const ribbon = (profile) => {
    const pos = [], uv = [];
    const vert = (f, a, y) => [f.x + f.tz * a, y, f.z - f.tx * a];
    for (let i = 0; i + 1 < ribbonFrames.length; i++) for (let j = 0; j + 1 < profile.length; j++) {
      const A = vert(ribbonFrames[i], profile[j][0], profile[j][1]), B = vert(ribbonFrames[i], profile[j + 1][0], profile[j + 1][1]);
      const C = vert(ribbonFrames[i + 1], profile[j + 1][0], profile[j + 1][1]), D = vert(ribbonFrames[i + 1], profile[j][0], profile[j][1]);
      for (const v of [A, D, C, A, C, B]) { pos.push(...v); uv.push(0, 0); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };
  const bal = [boxUV(ribbon([[-bw / 2, 0], [-bw / 2 + 0.3, top], [bw / 2 - 0.3, top], [bw / 2, 0]]), 1.6)], sl = [], rl = [];
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s1 = new THREE.Vector3(1, 1, 1);
  for (let d = 0.3; d < L; d += 0.65) {
    const u = Math.min(1, d / L), pt = curve.getPointAt(u), tn = curve.getTangentAt(u);
    q.setFromAxisAngle(up, -Math.atan2(tn.z, tn.x));
    const geo = new THREE.BoxGeometry(0.24, 0.08, 2.5).toNonIndexed();
    geo.applyMatrix4(M.compose(new THREE.Vector3(pt.x, 0.04, pt.z), q, s1));
    sl.push(boxUV(geo, 0.8));
  }
  for (const s of [-1, 1]) {
    const oc = s * gauge / 2;
    for (const [w, y0, y1] of [[0.12, 0.08, 0.096], [0.03, 0.096, 0.141], [0.065, 0.135, 0.16]])
      rl.push(boxUV(ribbon([[oc - w / 2, y0], [oc - w / 2, y1], [oc + w / 2, y1], [oc + w / 2, y0]]), 1.2));
  }
  const strip = (list) => { for (const q2 of list) for (const a of Object.keys(q2.attributes)) if (!['position', 'normal', 'uv'].includes(a)) q2.deleteAttribute(a); return mergeGeometries(list, false); };
  if (bal.length) g.add(mesh(strip(bal), rusty ? dressingMaterial('gravel') : dressingMaterial('ballast'), false));
  if (sl.length) g.add(mesh(strip(sl), dressingMaterial('creosote')));
  if (rl.length) g.add(mesh(strip(rl), rusty ? paintedMaterial('steel', 0x6b4a36) : paintedMaterial('castIron', 0x8a8780)));
  if (options.winter && sl.length) dressWinterTrack(g, curve, ribbonFrames, L, bw/2, options);
  return g;
}

// ------------------------------------------------------------------------------------------ trench

// Body clearance samples the authored banks, stakes and bag placements,
// including their seed order. Keep them off screen like the ruin walls.
// Never drape or stamp the new dressing in their place.
function trenchProxy(points, { width, theater, id, ruined }) {
  const pts = pts2(points), g = new THREE.Group(); g.name = 'kit:trench';
  const R = rng(seedOf(id)), earth = theater === 'desert' ? 'sand' : 'mud';
  const floor = [], berm = [], stakes = [];
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s1 = new THREE.Vector3(1, 1, 1);
  const bags = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const yaw = -Math.atan2(bz - az, bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    q.setFromAxisAngle(up, yaw);
    const place = (geo, lx, ly, lz, rx = 0) => { if (rx) geo.rotateX(rx); return geo.applyMatrix4(M.compose(new THREE.Vector3(mx, 0, mz).add(new THREE.Vector3(lx, ly, lz).applyQuaternion(q)), q, s1)); };
    floor.push(boxUV(place(new THREE.BoxGeometry(L + width * 0.5, 0.04, width).toNonIndexed(), 0, 0.02, 0), 1.5));
    for (const s of [-1, 1]) {
      // parapet: a low rounded earth mound outside the walkable width (spoil thrown up from the dig)
      const shape = new THREE.Shape([new THREE.Vector2(-0.55, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0.2, ruined ? 0.22 : 0.34), new THREE.Vector2(-0.25, ruined ? 0.25 : 0.38)]);
      const pr = new THREE.ExtrudeGeometry(shape, { depth: L + 0.4, bevelEnabled: false, curveSegments: 1 });
      pr.translate(0, 0, -(L + 0.4) / 2); pr.rotateY(Math.PI / 2);
      berm.push(boxUV(place(pr, 0, 0, s * (width / 2 + 0.55)), 1.5));
      for (let t = 0.4; t < L; t += 1.1 + R() * 0.5) if (R() < (ruined ? 0.35 : 0.7)) stakes.push(boxUV(place(new THREE.BoxGeometry(0.07, 0.55, 0.07).toNonIndexed(), -L / 2 + t, 0.2, s * (width / 2 + 0.05)), 0.6));
      if (s > 0) for (let t = 0.3; t < L; t += 0.6) if (R() < (ruined ? 0.3 : 0.6)) bags.push([mx, mz, yaw, -L / 2 + t, width / 2 + 0.25]);
    }
  }
  const strip = (list) => { for (const q2 of list) for (const a of Object.keys(q2.attributes)) if (!['position', 'normal', 'uv'].includes(a)) q2.deleteAttribute(a); return mergeGeometries(list, false); };
  if (floor.length) g.add(mesh(strip(floor), paintedMaterial(earth, 0x8a7a68), false));
  if (berm.length) g.add(mesh(strip(berm), dressingMaterial(earth)));
  if (stakes.length) g.add(mesh(strip(stakes), dressingMaterial('beam')));
  if (bags.length) {
    const bag = new THREE.SphereGeometry(0.5, 10, 6); const P = bag.attributes.position;
    for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) * 0.58, Math.max(-0.075, Math.min(0.075, P.getY(i) * 0.2)), P.getZ(i) * 0.34);
    bag.computeVertexNormals();
    const inst = new THREE.InstancedMesh(bag, dressingMaterial('burlap'), bags.length * 2);
    let n = 0;
    for (const [mx, mz, yaw, lx, lz] of bags) for (let c = 0; c < 2; c++) {
      const c0 = Math.cos(yaw), s0 = Math.sin(yaw);
      const x = mx + lx * c0 + lz * s0, z = mz - lx * s0 + lz * c0;
      q.setFromAxisAngle(up, yaw + (R() - 0.5) * 0.3);
      inst.setMatrixAt(n++, M.compose(new THREE.Vector3(x, 0.32 + c * 0.14, z), q, s1));
    }
    inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere();
    g.add(inst);
  }
  return g;
}

// Leave a low firing bay where the section starts prone. Both ends
// of the body and the length of a tool beyond the shoulders need room.
export function firingBays(units = []) {
  const bays = units.filter(u => u.stance === 'crawl').map(u => ({
    x: u.x, z: u.z, dx: Math.cos(u.heading || 0), dz: Math.sin(u.heading || 0)
  }));
  return (x, z) => {
    let d = Infinity;
    for (const a of bays) {
      const t = THREE.MathUtils.clamp((x-a.x)*a.dx + (z-a.z)*a.dz, -1.04, 1.71);
      d = Math.min(d, Math.hypot(x - a.x - t*a.dx, z - a.z - t*a.dz));
    }
    return sst(1.12, 1.75, d);
  };
}

function spoilBank(L, side, half, seed, ruined, desert, clear, toWorld) {
  const top = ruined ? .23 : .355;
  // Use the same profile to seat the burlap on the shoulder of the bank.
  const at = (x, z, s, d) => {
    const crest = .46 + .094 * fbm(.97*x, .5, .97*z, seed, 2);
    const t = d < crest ? sst(0, crest, d) : 1 - sst(crest, 1.27, d);
    const ends = sst(-.55, .3, L/2 - Math.abs(s));
    const hill = t * ends * clear(x, z);
    return hill * (top + .044 + .056 * fbm(x*2, 1, z*2, seed, 3)) - .044;
  };
  const bank = new THREE.PlaneGeometry(L + 1.1, 1.27, Math.ceil((L+1.1)/.23), 12);
  const { position: p, uv } = bank.attributes, colors = [];
  for (let i = 0; i < p.count; i++) {
    const s = p.getX(i), d = .635 - side * p.getY(i);
    const { x, z } = toWorld(s, side * (half + d));
    const h = at(x, z, s, d);
    p.setXYZ(i, x, h, z);
    uv.setXY(i, x/3, z/3);
    if (desert) {
      const dust = .74 + .16 * fbm(x, .2, z, seed+41, 3) + .18 * sst(-.03, .17, h);
      colors.push(dust, dust*.99, dust*.96);
    }
  }
  if (desert) bank.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  bank.computeVertexNormals();
  return { bank, at };
}

/** Trench along a polyline (world coords): terrain floor, earth parapets both sides, sandbags, revetment stakes. */
export function buildTrench(points, { width = 1.6, theater = 'temperate', id = 'trench', ruined = false, units = [] } = {}) {
  const pts = pts2(points), g = new THREE.Group(); g.name = 'kit:trench';
  const seed = seedOf(id), R = rng(seed);
  g.userData.drape = true;
  const clear = firingBays(units), desert = theater === 'desert';
  const berm = [], stakes = [], bags = [];
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s1 = new THREE.Vector3(1, 1, 1);
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const yaw = -Math.atan2(bz - az, bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    q.setFromAxisAngle(up, yaw);
    const toWorld = (s, v) => new THREE.Vector3(s, 0, v).applyQuaternion(q).add(new THREE.Vector3(mx, 0, mz));
    // The terrain is the floor. Its grid footprint already carries the
    // surface. A second level sheet can hide the operator and equipment.
    for (const side of [-1, 1]) {
      const { bank, at } = spoilBank(L, side, width/2, seed, ruined, desert, clear, toWorld);
      berm.push(bank);
      for (let t = .4; t < L; t += 1.1 + R()*.5) {
        if (R() >= (ruined ? .35 : .7)) continue;
        const p = toWorld(t - L/2, side * (width/2 + .075));
        if (clear(p.x, p.z) < 1) continue;
        const post = new THREE.BoxGeometry(.07, .55, .07).toNonIndexed();
        stakes.push(boxUV(post.applyMatrix4(M.compose(p.setY(.2), q, s1)), .6));
      }
      if (side > 0) for (let t = .3; t < L; t += .6) {
        if (R() >= (ruined ? .3 : .6)) continue;
        const s = t - L/2, d = .38;
        const { x, z } = toWorld(s, width/2 + d);
        if (clear(x, z) === 1 && t < L-.25) bags.push([x, z, yaw, at(x, z, s, d)]);
      }
    }
  }
  const strip = (list) => { for (const q2 of list) for (const a of Object.keys(q2.attributes)) if (!['position', 'normal', 'uv'].includes(a)) q2.deleteAttribute(a); return mergeGeometries(list, false); };

  if (berm.length) g.add(mesh(mergeGeometries(berm), desert ? desertSurface('pan') : dressingMaterial('mud')));
  if (stakes.length) g.add(mesh(strip(stakes), dressingMaterial('beam')));
  if (bags.length) {
    const bag = new THREE.SphereGeometry(1, 20, 12), P = bag.attributes.position;
    const filled = x => Math.sign(x) * Math.abs(x) ** .62;
    for (let i = 0; i < P.count; i++) {
      const x = filled(P.getX(i)), z = filled(P.getZ(i));
      const crease = .008*Math.sin(19*x+z)*z*z;
      P.setXYZ(i,.30*x,.077*filled(P.getY(i))*(1-.14*x*x),.17*z+crease);
    }
    bag.computeVertexNormals();
    const inst = new THREE.InstancedMesh(bag, fieldCloth(theater), bags.length * 2);
    let n = 0;
    for (const [x, z, yaw, y] of bags) for (let c = 0; c < 2; c++) {
      q.setFromAxisAngle(up, yaw + (R()-.5)*.3);
      inst.setMatrixAt(n++, M.compose(new THREE.Vector3(x, y + .053 + c*.143, z), q, s1));
    }
    layCourse(inst, { n: 1, courses: 2, pitch: .6, seed, trench: true });
    g.add(inst);
  }
  if (ruined) g.add(trenchRuin(pts, { width, id, theater, clear }));
  g.name = 'kit:trench:banks';
  g.userData.clip = false;
  return ruinLook(trenchProxy(points, { width, theater, id, ruined }), g);
}

// ------------------------------------------------------------------------------------------ crater

/** A per-point hash in [0, 1) (vertex grain: no smoothing). */
const hash2 = (x, z, s) => { let h = Math.imul(Math.floor(x) | 0, 374761393) ^ Math.imul(Math.floor(z) | 0, 668265263) ^ s; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Albedo gain per theatre on the crater's earth (temperate: the library's mud — churned, clodded, contrasty — at its
 * own tone, which M6 / M19 read as craters). The desert takes the drawn sand itself (CRATER_DESERT): the mud lifted ×5
 * to the sand's tone read as a soft smudge with a pale, fibrous straw halo (faces audit fix round 1).
 */
const CRATER_GAIN = { temperate: [1.03, 1.0, 0.97] };
/**
 * The desert crater (linear colours over the library's `sand`, the set the shelf / plateau tops are drawn with — the
 * ground's own tone at k = 1): `scorch` the soot-blackened, burnt sand the blast left in the bowl and along its rays;
 * `bake` how far the sun's side of the walls is lifted and the far side dropped (the 0.3–0.4 m lip barely shades
 * itself under a 55° desert sun); `crest` the lit line along the lip's top.
 */
const CRATER_DESERT = { scorch: [0.34, 0.31, 0.3], bake: 2.4, crest: 0.2 };

/**
 * Shell / bomb crater (local frame, heights over the ground: lay it on the drawn terrain with drapeOnGround, which the
 * map builder does once the terrain exists — `userData.drape`). The shape is art/crater-shape.js craterShape: the SAME
 * profile the gameplay ground is made of (the terrain handle's groundY adds craterReliefField under every crater), so
 * the units' feet, a man lying down, the physics heightfield and the vision cones stand on what is drawn here. A
 * heightfield wound up (every triangle's normal y > 0), irregular all round:
 *  - the floor at grade (CRATER_FLOOR over the ground: never a raised disc), scorched, blotched with soot;
 *  - the inner wall steepening to a thrown-up lip whose crest wanders in radius and height, with slumped low notches;
 *  - the ejecta apron outside it, thrown further in a few lobes, scorch rays across it; its outer part a skirt that fades
 *    out into the ground (vertex alpha with a ragged noise edge, CRATER_SKIRT_LIFT over it with a polygon offset:
 *    no hard cut-out edge, nothing flush with the terrain);
 *  - temperate: clods in clumps on the lip and the apron (a big one in each), strays further out, a little spoil on the
 *    floor; desert: the burnt sand with its light and shade baked in (`sun`: the mission's sun, world, toward it) and a
 *    lit crest, a few larger flat stones (weathered ochre rock) instead of the clods; `crater_rocky`: shattered rock.
 * Draws: the body (earth + clods, one mesh, casting: the lip's shadow in the bowl, the clods'), the skirt (blended, no
 * shadow), the rocks / stones. Gameplay measures none of it (engine/gameplay-geometry.js: NO_GAMEPLAY): the relief is
 * in the ground itself; the stones and clods are low (≤ ~0.12 m over the sheet) and nothing stands on them.
 * @param {object} p the crater structure {x, z, r, id, variant}
 * @param {string} [theater] @param {{sun?: number[]}} [o] sun: world direction toward the sun (desert light bake)
 */
export function buildCraterKit(p, theater = 'temperate', o = {}) {
  const S = craterShape(p), { r, H, R, sn, lobes, floorR, crestR, outerR, lobe, heightAt } = S;
  const g = new THREE.Group(); g.name = 'kit:crater';
  const rocky = /rock/.test(String(p.variant || '')), desert = theater === 'desert';
  const earth = desert ? 'sand' : 'mud', gain = desert ? [1, 1, 1] : CRATER_GAIN.temperate;
  // the sun in the kit's frame (its group turns by −rot: local = R(rot)·world)
  const sun = new THREE.Vector3(...(o.sun || [0.3, 0.8, 0.5])).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), p.rot ?? 0);
  /** Tone (a multiplier of the earth's albedo) at local (x, z), polar (ρ, a). */
  const tone = (x, z, rho, a) => {
    const fR = floorR(a), cR = crestR(a), oR = outerR(a);
    const soot = fbm(x * 0.8, 2.5, z * 0.8, sn + 13, 3), fine = fbm(x * 3.1, 4.5, z * 3.1, sn + 19, 2);
    const ray = Math.max(0, fbm(a * 3.2, 3.5, rho * 0.6, sn + 17, 3)) * 1.8;          // scorch rays out from the centre
    const spoil = Math.max(0, fbm(x * 0.55 + 3.1, 5.5, z * 0.55, sn + 29, 3) - 0.12) * 1.6;  // fallen-back earth, lighter
    if (desert) {
      // [k, scorch 0..1]: the bowl burnt black-brown in ragged patches with paler fallen-back spoil between, the wall
      // clearing toward the lip in streaks, the lip lumpy light and dark, the apron the sand itself with the blast's rays
      // across it; grain at the sheet's own scale (~0.3 m): irregular at every scale, never a smooth dish
      const grain = (hash2(x * 3.3, z * 3.3, sn) - 0.5) * 0.2, blot = sst(-0.15, 0.3, fbm(x * 1.25, 8.5, z * 1.25, sn + 31, 3));
      const streak = Math.max(0, fbm(a * 7.5, 9.5, rho * 1.4, sn + 37, 2)) * 1.6;
      let k, s;
      if (rho <= fR) { k = 0.78 + 0.12 * fine + 0.3 * spoil + grain; s = Math.max(0, Math.min(1, 0.42 + 0.5 * blot + 0.15 * soot - 0.6 * spoil)); }
      else if (rho <= cR) {
        const t = (rho - fR) / (cR - fR);
        k = 0.8 + 0.26 * t + 0.1 * fine + grain;
        s = Math.max(0, Math.min(1, (0.4 + 0.45 * blot) * (1 - t) ** 1.1 + 0.45 * streak * t * (1 - t) * 2 + 0.3 * ray * t * (1 - t) - 0.4 * spoil * (1 - t)));
      } else {
        const u = Math.min(1, (rho - cR) / (oR - cR)), lump = fbm(a * 9, 10.5, rho * 2, sn + 43, 2);
        k = 1.04 - 0.05 * u + 0.08 * fine + 0.12 * lump * (1 - u) + grain * (1 - 0.6 * u);
        const spat = sst(0.3, 0.55, fbm(x * 2.2, 11.5, z * 2.2, sn + 47, 2)) * (1 - u);   // spatter: blown-out soot
        s = Math.max(0, Math.min(0.75, (0.5 * ray + 0.3 * streak) * (1 - u) ** 1.2 * (0.6 + 0.4 * soot) + 0.45 * spat));
        k -= 0.05 * (1 - u);
      }
      if (rho > fR && rho < fR + 0.1) k *= 0.86 + 0.14 * ((rho - fR) / 0.1);           // the wall's foot in its own shade
      return [Math.max(0.3, Math.min(1.25, k)), s];
    }
    let k;
    if (rho <= fR) k = 0.4 + 0.16 * soot + 0.1 * fine + 0.3 * spoil;                     // scorched floor, blotched
    else if (rho <= cR) { const t = (rho - fR) / (cR - fR); k = 0.46 + 0.6 * t ** 1.3 + 0.1 * soot + 0.06 * fine - 0.2 * ray * t + 0.2 * spoil * (1 - t); }
    else { const u = Math.min(1, (rho - cR) / (oR - cR)); k = 1.07 - 0.07 * u + 0.05 * fine - 0.22 * ray * (1 - u) * (0.6 + 0.4 * soot); }
    if (rho > fR && rho < fR + 0.1) k *= 0.88 + 0.12 * ((rho - fR) / 0.1);            // the wall's foot in its own shade
    return [Math.max(0.28, Math.min(1.14, k)), 0];
  };
  // ---- the heightfield: a centre vertex, then rings placed on each spoke's own landmarks (the floor's edge and the
  // crest are rings: the profile's kinks are drawn exactly); one sheet (normals across the whole of it: no crease where
  // the body hands over), cut at SKIRT_FROM into the opaque body and the fading skirt (the sheet is draped vertex by
  // vertex on a ground with 0.25 m facets and the desert's nebkha mounds: spaced ~0.3 m over the floor and the wall,
  // ~0.3 m round its rim, its chords never dip under the ground between two vertices — a 5 m crater's floor at 0.8 m
  // spacing did, by up to 3 cm, on M10's mounds: tools/art/zfight.mjs)
  const NA = Math.max(36, Math.min(120, Math.round((2 * Math.PI * r * 1.15) / 0.32)));
  const n0 = Math.max(3, Math.ceil((0.47 * r) / 0.3)), n1 = Math.max(6, Math.ceil((0.39 * r) / 0.3));
  const RINGS = [...Array.from({ length: n0 }, (_, i) => [0, (i + 1) / n0]),
    ...Array.from({ length: n1 }, (_, i) => [1, 1 - (1 - (i + 1) / n1) ** 1.25]),   // (denser toward the crest)
    [2, 0.1], [2, 0.24], [2, SKIRT_FROM], [2, 0.55], [2, 0.7], [2, 0.85], [2, 1]];
  const CUT = RINGS.findIndex(([z, f]) => z === 2 && f === SKIRT_FROM), NS = RINGS.length;
  const ringRho = (a, [zone, f]) => {
    const fR = floorR(a), cR = crestR(a), oR = outerR(a);
    return zone === 0 ? fR * f : zone === 1 ? fR + (cR - fR) * f : cR + (oR - cR) * f;
  };
  const pos = [], tk = [], ts = [], alp = [], pol = [];
  const put = (x, y, z, rho, a, al) => { pos.push(x, y, z); const [k, s] = tone(x, z, rho, a); tk.push(k); ts.push(s); alp.push(al); pol.push(rho, a); };
  put(0, heightAt(0, 0), 0, 0, 0, 1);
  for (let j = 0; j < NA; j++) {
    const a = (j / NA) * Math.PI * 2;
    for (const sp of RINGS) {
      const rho = ringRho(a, sp), x = Math.cos(a) * rho * r, z = Math.sin(a) * rho * r;
      // (the skirt's alpha: 1 where it meets the body, out to 0 at the edge along a ragged, noisy line)
      const t = Math.max(0, (sp[1] - SKIRT_FROM) / (1 - SKIRT_FROM)) * (sp[0] === 2 ? 1 : 0);
      const al = sp[0] === 2 && sp[1] >= 1 ? 0 : Math.max(0, Math.min(1, 1.3 * (1 - t) ** 1.2 + 0.5 * fbm(x * 1.1, 6.5, z * 1.1, sn + 23, 3) * t));
      put(x, heightAt(rho, a), z, rho, a, al);
    }
  }
  const V = (j, i) => 1 + ((j + NA) % NA) * NS + i, idxAll = [], idxBody = [], idxSkirt = [];
  for (let j = 0; j < NA; j++) {
    idxBody.push(0, V(j + 1, 0), V(j, 0));                       // (wound so the normal points up: a heightfield over x-z)
    for (let i = 0; i + 1 < NS; i++) (i < CUT ? idxBody : idxSkirt).push(V(j, i), V(j + 1, i), V(j, i + 1), V(j + 1, i), V(j + 1, i + 1), V(j, i + 1));
  }
  idxAll.push(...idxBody, ...idxSkirt);
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  full.setIndex(idxAll);
  full.computeVertexNormals();
  const N3 = full.attributes.normal.array, nv = pos.length / 3, col = new Float32Array(nv * 4);
  // colours: the tone, the scorch, and (desert) the light baked in — each vertex's normal against the sun, relative to
  // flat ground (the sun's side of the walls lifted, the far side and the wall's foot dropped), and the lit crest line
  const sc = CRATER_DESERT.scorch, upL = sun.y;
  for (let v = 0; v < nv; v++) {
    let k = tk[v];
    if (desert) {
      const rho = pol[2 * v], a = pol[2 * v + 1], cR = crestR(a);
      const nl = N3[3 * v] * sun.x + N3[3 * v + 1] * sun.y + N3[3 * v + 2] * sun.z;
      const toward = Math.cos(a) * sun.x + Math.sin(a) * sun.z;                    // this spoke runs toward the sun
      k *= Math.max(0.55, 1 + CRATER_DESERT.bake * (nl - upL));
      k *= 1 + CRATER_DESERT.crest * Math.exp(-(((rho - cR) * r / 0.16) ** 2)) * (0.55 + 0.45 * Math.max(0, toward + 0.3));
    }
    const s = ts[v];
    col[4 * v] = k * gain[0] * (1 - s + s * sc[0]); col[4 * v + 1] = k * gain[1] * (1 - s + s * sc[1]); col[4 * v + 2] = k * gain[2] * (1 - s + s * sc[2]);
    col[4 * v + 3] = alp[v];
  }
  /** The part of the sheet `idx` uses (its vertices compacted, the sheet's normals kept); colour alpha only if asked. */
  const part = (idx, alpha) => {
    const map = new Map(), P = [], Nn = [], C = [], U = [], I = [];
    for (const v of idx) {
      let w = map.get(v);
      if (w === undefined) {
        w = map.size; map.set(v, w);
        P.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]); Nn.push(N3[3 * v], N3[3 * v + 1], N3[3 * v + 2]);
        C.push(col[4 * v], col[4 * v + 1], col[4 * v + 2]); if (alpha) C.push(col[4 * v + 3]);
        U.push(pos[3 * v] / (desert ? 2.5 : 1.8), pos[3 * v + 2] / (desert ? 2.5 : 1.8));
      }
      I.push(w);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, alpha ? 4 : 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I);
    return geo;
  };
  const body = part(idxBody, false), skirt = part(idxSkirt, true);
  full.dispose();
  // ---- clods / stones: clumps on the lip and the apron (the throw lobes get them), strays further out, spoil on the
  // floor. Low (≤ ~0.12 m over the sheet): nothing stands on them (gameplay measures none of the kit)
  const earthParts = [body], rockParts = [], stoneParts = [];
  const surf = (x, z) => heightAt(Math.hypot(x, z) / r, Math.atan2(z, x));
  const clod = (x, z, s, rock) => {
    const ry = Math.min(0.17, s * (0.5 + R() * 0.25)), geo = boulderGeometry(s * (0.8 + R() * 0.4), ry, s * (0.7 + R() * 0.3), Math.floor(R() * 1e9), s > 0.14 ? 2 : 1);
    geo.rotateY(R() * Math.PI * 2);
    geo.translate(x, surf(x, z) - ry * 0.35, z);                // bedded in: no clod balanced on a point
    if (rock) { rockParts.push(geo); return; }
    const k = 0.62 + R() * 0.4, c = new Float32Array(geo.attributes.position.count * 3); // clods of churned subsoil
    for (let i = 0; i < c.length; i += 3) { c[i] = k * gain[0]; c[i + 1] = k * gain[1]; c[i + 2] = k * gain[2]; }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    earthParts.push(geo);
  };
  if (desert && !rocky) {
    // fewer, larger flat stones: blast-broken caliche and sandstone slabs on the lip and the apron, a couple thrown out
    const stone = (x, z, w) => {
      const ry = Math.min(0.13, w * (0.26 + R() * 0.12)), geo = boulderGeometry(w * (0.8 + R() * 0.35), ry, w * (0.6 + R() * 0.3), Math.floor(R() * 1e9), 2);
      geo.rotateY(R() * Math.PI * 2);
      geo.translate(x, surf(x, z) - ry * 0.4, z);
      stoneParts.push(geo);
    };
    const nClumps = Math.max(2, Math.round(r * 0.55));
    for (let c = 0; c < nClumps; c++) {
      const a = (c < lobes.length ? lobes[c][0] : R() * Math.PI * 2) + (R() - 0.5) * 0.6;
      const d = r * (crestR(a) + 0.02 + R() * 0.3), cx = Math.cos(a) * d, cz = Math.sin(a) * d, n = 2 + Math.floor(R() * 3);
      for (let k = 0; k < n; k++) {
        const b = R() * Math.PI * 2, e = (0.25 + R() * 0.45) * Math.sqrt(R()) * (k ? 1 : 0.2);
        stone(cx + Math.cos(b) * e, cz + Math.sin(b) * e, k ? 0.16 + R() * 0.14 : 0.32 + R() * 0.18);
      }
    }
    for (let k = 0, n = Math.max(2, Math.round(r * 0.5)); k < n; k++) {               // strays, thrown further
      const a = R() * Math.PI * 2, d = r * (1.15 + R() * 0.4) * (1 + lobe(a) * 0.5);
      stone(Math.cos(a) * d, Math.sin(a) * d, 0.14 + R() * 0.12);
    }
    // grit: pebbles and small clods strewn over the bowl, thickest on the lip and thinning out over the apron
    for (let k = 0, n = Math.round(r * 9); k < n; k++) {
      const a = R() * Math.PI * 2, f = R(), d = r * (f < 0.35 ? 0.85 * Math.sqrt(R()) : crestR(a) + (R() - 0.3) * 0.5);
      const w = 0.035 + R() * R() * 0.07, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const geo = boulderGeometry(w, w * (0.45 + R() * 0.3), w * (0.7 + R() * 0.3), Math.floor(R() * 1e9), 1);
      geo.translate(x, surf(x, z) - w * 0.2, z);
      stoneParts.push(geo);
    }
  } else {
    const sizeK = rocky ? 1.55 : 1;
    const nClumps = Math.max(3, Math.round(r * (rocky ? 1.4 : 1.1)));
    for (let c = 0; c < nClumps; c++) {
      const a = (c < lobes.length ? lobes[c][0] : R() * Math.PI * 2) + (R() - 0.5) * 0.6;
      const d = r * (crestR(a) - 0.04 + R() * 0.34), cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      const n = 4 + Math.floor(R() * (rocky ? 6 : 6)), spread = 0.2 + R() * 0.25 + r * 0.05;
      for (let k = 0; k < n; k++) {
        const b = R() * Math.PI * 2, e = spread * Math.sqrt(R()) * (k ? 1 : 0.25), s = (k ? 0.05 + R() * 0.11 : 0.17 + R() * 0.12) * sizeK;
        clod(cx + Math.cos(b) * e, cz + Math.sin(b) * e, s, rocky && (k === 0 || R() < 0.6));
      }
    }
    for (let k = 0, n = Math.round(r * (rocky ? 2 : 1.4)); k < n; k++) { // strays, thrown further
      const a = R() * Math.PI * 2, d = r * (1.1 + R() * 0.5) * (1 + lobe(a) * 0.6);
      clod(Math.cos(a) * d, Math.sin(a) * d, (0.04 + R() * 0.07) * sizeK, rocky && R() < 0.5);
    }
    for (let k = 0, n = Math.max(1, Math.round(r * 0.5)); k < n; k++) { // spoil fallen back onto the floor
      const a = R() * Math.PI * 2, d = r * 0.35 * Math.sqrt(R());
      clod(Math.cos(a) * d, Math.sin(a) * d, (0.04 + R() * 0.05) * sizeK, false);
    }
  }
  const em = mesh(mergeGeometries(earthParts, false), craterMaterial(earth), true); // (the lip's shadow in the bowl, the clods')
  em.geometry.userData.craterSheet = idxBody.length / 3;          // (its first triangles are the heightfield: tests)
  em.name = 'kit:crater';
  g.add(em);
  const sm = mesh(skirt, craterMaterial(earth, true), false);
  sm.name = 'kit:crater_skirt'; sm.renderOrder = -1;
  // (it stays in the AO prepass: left out, the body's edge stood as a step over the ground there and AO drew a dark crease)
  g.add(sm);
  for (const [parts, set] of [[rockParts, 'rockDark'], [stoneParts, 'rockOchre']]) {
    if (!parts.length) continue;
    const rm = mesh(mergeGeometries(parts, false), dressingMaterial(set), set === 'rockOchre');
    rm.name = 'kit:crater';
    g.add(rm);
  }
  for (const q of [...earthParts, ...rockParts, ...stoneParts]) q.dispose();
  // gameplay measures none of it: the crater's relief is the ground itself (art/terrain.js groundY + craterReliefField)
  for (const m of g.children) setGameplayGeometry(m.geometry, NO_GAMEPLAY);
  g.userData.drape = true;
  return g;
}

/** A geometry with nothing for gameplay to measure (a crater's kit: its relief is in the ground, art/crater-shape.js). */
const NO_GAMEPLAY = new THREE.BufferGeometry();

/**
 * Lay a ground-hugging kit (authored as heights over y = 0 in its own frame: a crater) on the drawn ground: every vertex
 * lifted by the ground's height under it (`groundAt(x, z)`, world metres: the terrain's own triangles), its normal
 * sheared with it (the ground's slope there: n' = (n.x − gx·n.y, n.y, n.z − gz·n.y)) — not recomputed, so pieces cut from
 * one sheet (the crater's body and skirt) keep one shading across their seam. Idempotent (a mesh draped once is left).
 */
export function drapeOnGround(root, groundAt) {
  if (!root || typeof groundAt !== 'function') return 0;
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3(), nw = new THREE.Vector3(), base = root.getWorldPosition(new THREE.Vector3()).y, e = 0.2;
  const inv = new THREE.Matrix4();
  const at = (x, z) => { const y = groundAt(x, z); return Number.isFinite(y) ? y : null; };
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.userData.drape === false || o.userData.draped || !o.geometry?.attributes?.position) return;
    if (o.isInstancedMesh) {
      // Move each sandbag with its footprint, never deform shared vertices.
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, inv);
        v.setFromMatrixPosition(inv).applyMatrix4(o.matrixWorld);
        const height = at(v.x, v.z);
        if (height != null) inv.elements[13] += height - base;
        o.setMatrixAt(i, inv);
      }
      o.instanceMatrix.needsUpdate = true;
      o.computeBoundingBox(); o.computeBoundingSphere();
      o.userData.draped = true; n++;
      return;
    }
    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal;
    inv.copy(o.matrixWorld).invert();
    for (let i = o.userData.drapeFrom ?? 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      const gy = at(v.x, v.z);
      if (gy == null) continue;
      P.setY(i, P.getY(i) + gy - base);
      if (!N) continue;
      const gx = ((at(v.x + e, v.z) ?? gy) - (at(v.x - e, v.z) ?? gy)) / (2 * e), gz = ((at(v.x, v.z + e) ?? gy) - (at(v.x, v.z - e) ?? gy)) / (2 * e);
      nw.fromBufferAttribute(N, i).transformDirection(o.matrixWorld);
      nw.set(nw.x - gx * nw.y, nw.y, nw.z - gz * nw.y).normalize().transformDirection(inv);
      N.setXYZ(i, nw.x, nw.y, nw.z);
    }
    P.needsUpdate = true;
    if (N) N.needsUpdate = true; else o.geometry.computeVertexNormals();
    o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    o.userData.draped = true;
    n++;
  });
  return n;
}

const CRATER_MATS = new Map();
/** The crater's earth (vertex colours); `skirt`: its fading edge — blended, no depth write, a polygon offset forward. */
function craterMaterial(set, skirt = false) {
  const key = `${set}|${skirt ? 'skirt' : 'body'}`;
  if (!CRATER_MATS.has(key)) {
    const m = dressingMaterial(set).clone();
    m.vertexColors = true; m.name = `kit:crater:${set}${skirt ? ':skirt' : ''}`;
    // (both a hair forward in depth: the floor and the skirt lie a centimetre or two over the ground)
    Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: skirt ? -4 : -2 });
    if (skirt) Object.assign(m, { transparent: true, depthWrite: false });
    CRATER_MATS.set(key, m);
  }
  return CRATER_MATS.get(key);
}

// ------------------------------------------------------------------------------------------ mission terrain

/** Escarpment / plateau prism of polygon `points` (world x, z), top at y0 + h: rock / sandstone sides, sand top. */
export function terrainPrism(points, h, { y0 = 0, top = 'sand', side = 'sandstone', tile = 3 } = {}) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  geo.rotateX(Math.PI / 2); // shape (x, z) → world (x, ·, z); extrusion along −y
  geo.translate(0, y0 + h, 0);
  scaleUV(geo, 1 / tile);
  const m = new THREE.Mesh(geo, [dressingMaterial(top), dressingMaterial(side)]);
  m.castShadow = true; m.receiveShadow = true; m.name = 'kit:terrain_prism';
  return m;
}

/**
 * Worn ramp tops (faces audit fix round 1: the user rejects smooth, uniform looks — the first pass drew dark, evenly
 * speckled planks with hard rectangular outlines). A ramp's top is the same earth as the ground it runs out of and the
 * plateau it climbs to: the plateau tops' own `sand` set at the plateau's texture scale (world UVs x / 3, z / 3, as
 * terrainPrism), toned by vertex colour from the ground at its foot (`foot`) to the plateau at its head (`head`); on a
 * track two wandering wheel ruts 35–45 % darker with a lighter crown between them, the travelled band in the painted
 * road's tone where a road runs on at the foot (`road`); loose lighter sand at the verges; patches and grain.
 * Its outline is broken: the verges spill 0.1–0.3 m over the side walls and sag (a noisy, wandering lip), a fading
 * skirt runs 1–1.6 m on over the ground at the foot (laid on `groundAt`), a few stones lie along the edges.
 * `drift` (M14's sand drift): no ruts — a trodden path — a crowned section whose shoulders roll over into soft sand
 * sides down to the ground (no rock walls), ragged at the foot. The walk is unchanged: the top's walked width stays on
 * the ramp's plane (world/map-builder.js fits the feet to that slab), only what lies outside it sags.
 */
const RAMP_MATS = new Map();
function rampTrackMaterial(set, skirt = false, double = false) {
  const key = `${set}|${skirt ? 'skirt' : 'top'}|${double ? 2 : 1}`;
  if (!RAMP_MATS.has(key)) {
    const m = dressingMaterial(set).clone();
    m.vertexColors = true; m.name = `kit:track:${set}${skirt ? ':skirt' : ''}${double ? ':double' : ''}`;
    if (double) m.side = THREE.DoubleSide;
    if (skirt) Object.assign(m, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    RAMP_MATS.set(key, m);
  }
  return RAMP_MATS.get(key);
}
/** Linear colour multipliers of a ramp's earth: the ground at the foot, the plateau at the head, a painted road. */
export const RAMP_TONES = {
  sand: [1, 1, 1],
  // M8's painted road (master at the game camera: ~ (144, 124, 99) on sand (182, 155, 120) sRGB → linear ×0.6)
  road: [0.6, 0.62, 0.66],
  // the desert ground at a ramp's foot: the terrain's sand draws ~10 % lighter (sRGB) than the plateau tops' `sand` set
  // under the same sun (M8, M10 at the game camera), so a ramp's foot is lifted to it and its head is the plateau's
  ground: [1.24, 1.23, 1.2],
};
const hashR = (i, j, s) => { let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ s; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * The worn top of a straight ramp a → b ([x, z, y] ends, `width`): {top, skirt, stones} geometries (skirt / stones null
 * when there is none). `o`: {drift, road (rgb), foot (rgb), head (rgb), groundAt(x, z), lift, seed}.
 */
export function wornRampTop(a, b, width, o = {}) {
  const [ax, az, ay] = a, [bx, bz, by] = b, len = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz, nz = dx;      // along a → b; n: the T0 / T3 side
  const lift = o.lift ?? 0.03, drift = !!o.drift, seed = (o.seed ?? seedOf(`${ax},${az},${bx},${bz}`)) & 0xffff, R = rng(seed);
  const footAtB = by <= ay, sFoot = footAtB ? len : 0, out = footAtB ? 1 : -1;
  const headExt = !drift && o.headApron ? (o.headApron.len ?? 0) : 0;
  const headY = o.headApron?.y ?? (Math.max(ay, by) + lift);
  const ends = o.headApron?.ends;
  const fromFoot = (s) => (footAtB ? len - s : s);
  const ySlab = o.headApron?.profile ?? ((s) => ay + (by - ay) * (s / len) + lift);
  const gAt = typeof o.groundAt === 'function' ? (x, z) => { const y = o.groundAt(x, z); return Number.isFinite(y) ? y : 0; } : () => 0;
  const foot = o.foot || RAMP_TONES.sand, head = o.head || RAMP_TONES.sand, road = o.road || null;
  const n1 = (s, k) => Math.min(1, Math.max(0, 0.5 + 0.34 * fbm(s * 0.42, 1.5 + k, 0.5, seed + 3 * k, 2) + 0.28 * fbm(s * 1.9, 2.5 + k, 0.5, seed + 3 * k + 1, 2) + 0.22 * fbm(s * 5.1, 3.5 + k, 0.5, seed + 3 * k + 2, 1)));
  const at = (s, w) => [ax + dx * s + nx * (width / 2 - w), az + dz * s + nz * (width / 2 - w)];
  // lateral layout (w: metres from the T0 / +n edge across to the far edge at `width`), per side the spill outward
  const K = drift || ends ? 6 : 3, nu = Math.max(8, Math.round(width / 0.1)), nv = Math.max(4, Math.round((len + headExt) / 0.15));
  // no spill at the plateau's rim (its face); a drift's sides run on to its head, banked against what it leans on
  // (tapered there, their outer edge rose off the ground and the sides' undersides showed from beyond the head)
  const headTaper = drift ? () => 1 : (s) => sst(0, 1.2, Math.max(0, len - fromFoot(s)));
  const spillW = (s, side) => {
    const n = n1(s, side);
    if (drift) return .45 + .5 * n;
    if (!ends) return .04 + (.02 + .3 * n) * headTaper(s);
    // Widen around the landing, let the shoulders erode independently,
    // and flatten them back into the sand as the cut runs out.
    const join = 1 - sst(0, 2.3, s - ends[side]);
    const wash = .075 * fbm(s * .63, 2 + side, .3, seed + 37, 2);
    return .12 + .33 * n + wash + join * (.46 - .14 * n - wash);
  };
  const dropOf = (s, side) => (drift ? 0.22 + 0.25 * n1(s, side + 4) : 0.05 + 0.26 * n1(s, side + 4)) * headTaper(s);
  const cols = [];
  for (let k = K; k >= 1; k--) cols.push(-k);
  for (let i = 0; i <= nu; i++) cols.push(i / nu);
  for (let k = 1; k <= K; k++) cols.push(10 + k);
  const NC = cols.length;
  /** A grid point (column c, along-distance s from a): [x, y, z, w, region] (region 0 the walked top, else how far out
   * on the spill / side, 0..1). */
  const point = (c, s) => {
    let w, region = 0;
    if (c >= 0 && c <= 1) {
      w = c * width;
    } else {
      const side = c < 0 ? 0 : 1, k = c < 0 ? -c : c - 10, e = k / K, sw = spillW(s, side);
      w = side ? width + e * sw : -e * sw;
      region = e;
    }
    let [x, z] = at(s, w);
    const y0 = ySlab(s);
    let y = y0;
    if (c >= 0 && c <= 1) {
      // the drift's crown: the outer fifth of the walked width rolls over toward its shoulders (≤ 7 cm)
      if (drift) { const e = Math.abs(2 * c - 1); y -= 0.07 * sst(0.6, 1, e) ** 1.5; }
    } else {
      const side = c < 0 ? 0 : 1, e = region, sw = spillW(s, side), g = gAt(x, z);
      // the lip sags over the wall and rolls down; a drift's shoulder runs on down its soft side to the ground
      const room = Math.max(0, y0 - g - 0.035);
      if (drift) {
        const drop = Math.min(room, Math.max(room * sst(0, 1, e) ** 1.1, (0.07 + dropOf(s, side)) * e ** 1.3));
        y = y0 - drop;
        const out = Math.max(e * sw + (e > 0.5 ? (y0 - g) * 0.42 * (e - 0.5) * 2 : 0), drop * 0.85);
        w = side ? width + out : -out;
        [x, z] = at(s, w);
      } else {
        y = y0 - Math.min(room, dropOf(s, side) * e ** 1.6);
        if (ends) {
          // Meet the shelf on each side at its own station. Beyond the
          // crossing the bank rolls away from the wheel track.
          const join = 1 - sst(.06, 1.78, s - ends[side]);
          const roll = .05 + .16 * n1(s, side + 12);
          y -= (1 - join) * Math.min(roll, Math.max(0, y - g - .025)) * e**3;
          y += join * (headY - y) * sst(0, .44, e * sw);
        }
      }
    }
    if (region && drift) y = Math.max(y, gAt(x, z) + 0.02);
    return [x, y, z, w, region];
  };
  // the wheel ruts' lines (centre offsets across, m) and their darkness along the ramp: wandering, broken in places
  const gauge = width >= 4 ? 0.82 : 0.66;
  const wander = (s) => 0.12 * fbm(s * 0.22, 2.5, 0.5, seed + 11, 3) + 0.035 * fbm(s * 1.1, 3.5, 0.5, seed + 12, 2);
  const rutLine = (s, side) => (side ? gauge : -gauge) + wander(s) + 0.03 * fbm(s * 0.8, 4.5 + side, 0.5, seed + 13, 2);
  const rutDark = (s, side) => (0.39 + 0.07 * fbm(s * 0.5, 5.5 + side, 0.5, seed + 19, 2)) * (0.84 + 0.16 * sst(-0.35, 0.15, fbm(s * 0.9, 6.5 + side, 0.5, seed + 21, 2)));
  // colour of the earth: the tone up the ramp, the travelled band (the road's tone), patches, verges, grain
  const colour = (x, z, s, w, region, i, j) => {
    const t = sst(0, len, fromFoot(s)), d = w - width / 2, dw = d - wander(s);
    const patch = fbm(x * 0.55, 3.5, z * 0.55, seed + 23, 3), fine = fbm(x * 2.4, 7.5, z * 2.4, seed + 25, 2);
    let k = 1 - 0.13 * sst(0.08, 0.38, patch) + 0.09 * sst(0.15, 0.45, -patch) + 0.06 * fine + (hashR(i, j, seed) - 0.5) * 0.09;
    let band = 0;
    if (!drift) {
      band = 1 - sst(gauge + 0.1, gauge + 0.6 + 0.2 * fbm(s * 0.7, 8.5, 0.5, seed + 27, 2), Math.abs(dw));
      k *= 1 - 0.07 * band * (0.6 + 0.4 * Math.abs(fbm(dw * 5, s * 0.25, 0.5, seed + 29, 2)));   // the travelled band, streaked along
    } else {
      k *= 1 - 0.12 * Math.exp(-(((d - wander(s) * 2) / 0.45) ** 2));            // a trodden path up the drift
      // wind ripples across it, wandering, fading out where the path has trodden them flat
      const ph = (s * 0.94 + d * 0.34) / 0.62 + 1.3 * fbm(x * 0.35, 12.5, z * 0.35, seed + 41, 2);
      k *= 1 + 0.045 * Math.sin(ph * Math.PI * 2) * (1 - Math.exp(-(((d - wander(s) * 2) / 0.6) ** 2)));
    }
    // loose sand at the verges: a ragged band inside the edge, the spill over the walls
    const toEdge = width / 2 - Math.abs(d) - (0.25 + 0.22 * fbm(s * 1.4, 9.5 + (d > 0 ? 1 : 0), 0.5, seed + 31, 2));
    if (region || toEdge < 0) k *= 1.07 + 0.06 * fine;
    // the spill's droop over the wall: loose earth going over into the wall's own shade, unevenly
    if (region) k *= 1.02 - (drift ? 0.08 : 0.2) * region ** 1.2 * (0.7 + 0.3 * (0.5 + 0.5 * fbm(x * 1.7, 13.5, z * 1.7, seed + 43, 2)));
    const rgb = [0, 1, 2].map((c) => foot[c] + (head[c] - foot[c]) * t);
    if (road) { const f = band * (1 - sst(0.72, 1, t)); for (let c = 0; c < 3; c++) rgb[c] *= 1 + (road[c] - 1) * f; }
    return rgb.map((v) => v * k);
  };
  const pos = [], col = [], uv = [], idx = [], wv = [];
  const sMin = footAtB ? -headExt : 0, sMax = footAtB ? len : len + headExt;
  const sOf = (j) => sMin + (j / nv) * (sMax - sMin);
  for (let j = 0; j <= nv; j++) for (let c = 0; c < NC; c++) {
    const s = sOf(j), [x, y, z, w, region] = point(cols[c], s);
    pos.push(x, y, z); uv.push(x / 3, z / 3); col.push(...colour(x, z, s, w, region, c, j)); wv.push(w);
  }
  const V = (c, j) => j * NC + c;
  for (let j = 0; j < nv; j++) for (let c = 0; c + 1 < NC; c++) idx.push(V(c, j), V(c + 1, j), V(c, j + 1), V(c + 1, j), V(c + 1, j + 1), V(c, j + 1));
  const faceUp = (P, I) => { // every triangle wound to face up (the sheet is a heightfield over the ground plane)
    for (let t = 0; t < I.length; t += 3) {
      const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
      const ux = P[3 * i1] - P[3 * i0], uz = P[3 * i1 + 2] - P[3 * i0 + 2], vx = P[3 * i2] - P[3 * i0], vz = P[3 * i2 + 2] - P[3 * i0 + 2];
      if (uz * vx - ux * vz < 0) { I[t + 1] = i2; I[t + 2] = i1; }
    }
    return I;
  };
  const geoOf = (P, C, U, I, alpha) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, alpha ? 4 : 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(faceUp(P, I));
    g.computeVertexNormals();
    return g;
  };
  const top = geoOf(pos, col, uv, idx, false);
  // ---- the blended layer (vertex alpha): the skirt at the foot — the foot row carried on over the ground, ragged,
  // fading out — optional matching head apron onto the shelf, and the wheel ruts
  const P = [], C = [], U = [], I = [];
  const jF = footAtB ? nv : 0, jH = footAtB ? 0 : nv, SR = 5, skirtOn = !!o.groundAt;
  const reach = (c) => (drift ? 1.6 : 1.1) + 0.6 * (0.5 + 0.5 * fbm(c * 0.21, 7.5, 0.5, seed + 29, 3));
  if (skirtOn) {
    const base = P.length / 3;
    for (let r = 0; r <= SR; r++) for (let c = 0; c < NC; c++) {
      const q = V(c, jF), t = r / SR, L = reach(c) * t, w = wv[q], spread = 0.12 * t;
      const x = r ? pos[3 * q] + dx * out * L - nx * (width / 2 - w) * spread : pos[3 * q], z = r ? pos[3 * q + 2] + dz * out * L - nz * (width / 2 - w) * spread : pos[3 * q + 2];
      const y = r ? gAt(x, z) + 0.016 : pos[3 * q + 1];
      const al = r === SR ? 0 : Math.max(0, Math.min(1, 1.25 * (1 - t) ** 1.3 + 0.45 * fbm(x * 1.2, 8.5, z * 1.2, seed + 33, 3) * t));
      P.push(x, y, z); U.push(x / 3, z / 3); C.push(...colour(x, z, sFoot, w, cols[c] < 0 ? -cols[c] / K : cols[c] > 1 ? (cols[c] - 10) / K : 0, c, nv + r + 7), al);
    }
    for (let r = 0; r < SR; r++) for (let c = 0; c + 1 < NC; c++) { const A = base + r * NC + c; I.push(A, A + 1, A + NC, A + 1, A + NC + 1, A + NC); }
  }
  const headSkirtLen = !drift && o.headApron?.skirt ? o.headApron.skirt : 0;
  if (headSkirtLen > 0) {
    const base = P.length / 3, sHeadEnd = footAtB ? sMin : sMax;
    const hReach = (c) => headSkirtLen * (0.72 + 0.48 * (0.5 + 0.5 * fbm(c * 0.23, 9.1, 0.5, seed + 53, 3)));
    for (let r = 0; r <= SR; r++) for (let c = 0; c < NC; c++) {
      const q = V(c, jH), t = r / SR, L = hReach(c) * t, w = wv[q], spread = 0.14 * t;
      const x = r ? pos[3 * q] - dx * out * L - nx * (width / 2 - w) * spread : pos[3 * q];
      const z = r ? pos[3 * q + 2] - dz * out * L - nz * (width / 2 - w) * spread : pos[3 * q + 2];
      const y = headY;
      const al = r === SR ? 0 : Math.max(0, Math.min(1, 1.22 * (1 - t) ** 1.35 + 0.4 * fbm(x * 1.2, 8.5, z * 1.2, seed + 57, 3) * t));
      P.push(x, y, z); U.push(x / 3, z / 3); C.push(...colour(x, z, sHeadEnd, w, 0, c, r + 19), al);
    }
    for (let r = 0; r < SR; r++) for (let c = 0; c + 1 < NC; c++) { const A = base + r * NC + c; I.push(A, A + 1, A + NC, A + 1, A + NC + 1, A + NC); }
  }
  if (!drift) for (const side of [0, 1]) {
    // a ribbon of 4 vertices across (soft edges, a dark core) every 0.15 m, running onto the foot skirt and (if present) head apron
    const base = P.length / 3, headRun = headExt + (headSkirtLen > 0 ? Math.min(1.0, headSkirtLen * 0.7) : -0.3);
    const sTop = len + headRun, run = sTop + (skirtOn ? 1.3 : 0), n = Math.ceil(run / 0.15);
    for (let q = 0; q <= n; q++) {
      const f = q / n, sAlong = sTop - f * run;       // metres up from the foot (negative: out on the foot skirt; > len: on the head apron)
      const s = footAtB ? len - Math.max(0, sAlong) : Math.max(0, sAlong), over = Math.max(0, -sAlong);
      const hw = 0.06 + 0.035 * fbm(s * 1.3, 10.5 + side, 0.5, seed + 37, 2);
      const fadeTop = headSkirtLen > 0 ? (1 - sst(len + headExt - 0.1, sTop, sAlong)) : (1 - sst(len - 1.2, len - 0.3, sAlong));
      const dk = rutDark(s, side) * (1 - sst(0.2, 1.3, over)) * fadeTop;
      const w0 = width / 2 + rutLine(s, side);
      const rgbBase = colour(...at(s, w0), s, w0, 0, side, q);
      for (const [o2, a2] of [[-2.2, 0], [-1, 1], [1, 1], [2.2, 0]]) {
        let [x, z] = at(s, w0 - o2 * hw);
        x += dx * out * over; z += dz * out * over;
        const y = over > 0 ? gAt(x, z) + 0.02 : ySlab(s) + 0.012;
        // (a dark tone at alpha dk / 0.65 over the top: the rut's core that much darker than the earth beside it)
        P.push(x, y, z); U.push(x / 3, z / 3); C.push(rgbBase[0] * 0.35, rgbBase[1] * 0.35, rgbBase[2] * 0.36, a2 * Math.min(1, dk / 0.65));
      }
      if (q) for (let e = 0; e < 3; e++) { const A = base + (q - 1) * 4 + e, B2 = base + q * 4 + e; I.push(A, A + 1, B2, A + 1, B2 + 1, B2); }
    }
  }
  const blend = I.length ? geoOf(P, C, U, I, true) : null;
  // ---- stones along the verges and a few at the foot
  const stones = [];
  for (let k = 0, n = Math.max(5, Math.round(len * 0.7)); k < n; k++) {
    const side = R() < 0.5 ? 0 : 1, s = len * (0.05 + 0.85 * R()), q = point(side ? 10 + Math.ceil(K * (0.3 + 0.5 * R())) : -Math.ceil(K * (0.3 + 0.5 * R())), s);
    const sz = 0.07 + R() * R() * 0.16, ry = sz * (0.45 + R() * 0.25);
    const geo = boulderGeometry(sz * (0.8 + R() * 0.4), ry, sz * (0.7 + R() * 0.3), Math.floor(R() * 1e9), 1);
    geo.rotateY(R() * Math.PI * 2); geo.translate(q[0], q[1] - ry * 0.3, q[2]);
    stones.push(geo);
  }
  if (o.groundAt) for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) {
    const w = width * (-0.1 + 1.2 * R()), L = 0.3 + R() * 1.1, x = ax + dx * sFoot + dx * out * L + nx * (width / 2 - w), z = az + dz * sFoot + dz * out * L + nz * (width / 2 - w);
    const sz = 0.08 + R() * 0.12, ry = sz * (0.45 + R() * 0.2);
    const geo = boulderGeometry(sz, ry, sz * 0.8, Math.floor(R() * 1e9), 1);
    geo.rotateY(R() * Math.PI * 2); geo.translate(x, gAt(x, z) + ry * 0.4, z);
    stones.push(geo);
  }
  const st = stones.length ? mergeGeometries(stones.map((g) => g.index ? g.toNonIndexed() : g), false) : null;
  for (const g of stones) g.dispose();
  // Start at ground level, follow the actual outer vertices of the
  // spill (both width and drop vary) and cross the high end.
  const rim = () => {
    const edge = [];
    const take = (c, j) => {
      const i = 3 * (footAtB ? V(NC - 1 - c, nv - j) : V(c, j));
      edge.push([pos[i], pos[i + 2], pos[i + 1]]);
    };
    for (let j = 0; j < nv; j++) take(0, j);
    for (let c = 0; c < NC; c++) take(c, nv);
    for (let j = nv - 1; j >= 0; j--) take(NC - 1, j);
    return edge;
  };
  return { top, skirt: blend, stones: st, rim };
}

/**
 * Sloped ramp a → b ([x, z, y]), `width` wide: a worn track on top (wornRampTop), an earth / rock wedge under it to the
 * ground. `faceUp`: the track wound so that it faces up — wound as below (T0 → T1 → T2 in plan always turns the same way,
 * whichever way a → b runs) the track faces DOWN and is drawn from below only, so from the game's camera it is not
 * there at all (faces audit 2026-12-04: M8's two ramps, M10's, M14's sand drift; e08 asked for it first). Every
 * mission ramp passes it (M8, M10, M11, M14, e08); the default stays off only for a caller that wants the old winding.
 * A gravel / sand top with faceUp is a worn track (`wear`: {drift, road, foot, head, groundAt} — wornRampTop); any other
 * set keeps its textured slab (e08's cobbles). A drift has no rock walls: its sand sides run down to the ground.
 */
export function terrainRamp(a, b, width, { top = 'gravel', side = 'sandstone', faceUp = false, noSides = false, wear = {} } = {}) {
  const [ax, az, ay] = a, [bx, bz, by] = b;
  const len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len * (width / 2), nz = (bx - ax) / len * (width / 2);
  const lift = wear.lift ?? 0.03;   // over the ground / escarpment top it meets (no z-fighting)
  const T = [[ax + nx, ay + lift, az + nz], [ax - nx, ay + lift, az - nz], [bx - nx, by + lift, bz - nz], [bx + nx, by + lift, bz + nz]];
  const pos = [], uv = [];
  const quad = (p0, p1, p2, p3, uvs) => { for (const [i, p] of [[0, p0], [1, p1], [2, p2], [0, p0], [2, p2], [3, p3]]) { pos.push(...p); uv.push(...uvs[i]); } };
  const tile = 2.5, W = width / tile, Lt = len / tile;
  // (the track's normal's y: (T1 − T0) × (T2 − T0))
  const upY = (T[1][2] - T[0][2]) * (T[2][0] - T[0][0]) - (T[1][0] - T[0][0]) * (T[2][2] - T[0][2]);
  const worn = faceUp && (top === 'gravel' || top === 'sand'), drift = worn && !!wear.drift;
  const g = new THREE.Group(); g.name = 'kit:ramp';
  let bank;
  if (worn) {
    const set = wear.set || 'sand', w = wornRampTop(a, b, width, { ...wear, lift });
    // (a drift's sand is double-sided: its banked sides end open at its head, against what it leans on — M14's casemate
    // roof — where a look back along the roof met their undersides: faces audit, a 1.6k px see-through sliver)
    const desert = !drift && set === 'sand';
    if (desert && !noSides && side === 'rockOchre') bank = cutBank(w.rim(), wear.headApron ? .015 : .06);
    const tm = new THREE.Mesh(w.top, desert ? desertSurface('pan') : rampTrackMaterial(set, false, drift)); tm.receiveShadow = true; tm.castShadow = drift; tm.name = 'kit:ramp_top'; g.add(tm);
    if (w.skirt) { const sm = new THREE.Mesh(w.skirt, desert ? desertSurface('skirt') : rampTrackMaterial(set, true)); sm.receiveShadow = true; sm.renderOrder = -1; sm.name = 'kit:ramp_skirt'; g.add(sm); }
    if (w.stones) { const st = new THREE.Mesh(w.stones, dressingMaterial('rockOchre')); st.castShadow = true; st.receiveShadow = true; st.name = 'kit:ramp_stones'; g.add(st); }
  } else {
    if (faceUp && upY < 0) quad(T[0], T[3], T[2], T[1], [[0, 0], [0, Lt], [W, Lt], [W, 0]]);
    else quad(T[0], T[1], T[2], T[3], [[0, 0], [W, 0], [W, Lt], [0, Lt]]);
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    topGeo.computeVertexNormals();
    const tm = new THREE.Mesh(topGeo, dressingMaterial(top)); tm.receiveShadow = true; g.add(tm);
  }
  // side walls down to the ground (the low end is open: it meets the ground); a drift has its sand sides instead,
  // and a caller using a sculpted rock-scarp embankment passes `noSides: true`
  if (!noSides) {
    const sp = [], su = [];
    const wall = (p, q2) => {
      const L = Math.hypot(q2[0] - p[0], q2[2] - p[2]) / tile;
      for (const [v, w2] of [[[p[0], 0, p[2]], [0, 0]], [[q2[0], 0, q2[2]], [L, 0]], [q2, [L, q2[1] / tile]], [[p[0], 0, p[2]], [0, 0]], [q2, [L, q2[1] / tile]], [p, [0, p[1] / tile]]]) { sp.push(...v); su.push(...w2); }
    };
    if (!drift) { wall(T[1], T[2]); wall(T[3], T[0]); }
    if (Math.max(ay, by) > 0.05) wall(ay > by ? T[0] : T[2], ay > by ? T[1] : T[3]);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    sg.computeVertexNormals();
    if (bank) setGameplayGeometry(bank, sg);
    g.add(mesh(bank || sg, bank ? desertSurface('face') : sideDouble(drift ? (wear.set || 'sand') : side)));
  }
  return g;
}
/**
 * A chain of joined ramps (each `{a:[x,z,y], b:[x,z,y], width}`, `b` of one = `a` of the next, e.g. M11's switchback up
 * the escarpment) as ONE road: mitred edges at every bend, a landing at each joint wide enough for the joint pads
 * (`pads`: the walkways' `{a, b, width, y}` rectangles round the outer corner), and dry-stone retaining walls with a
 * slight batter down to the ground along both sides — no slabs crossing each other at the joints. The low end is
 * open (it meets the ground), the high end is closed.
 */
export function terrainRampChain(ramps, { top = 'gravel', side = 'fieldstone', pads = [], tile = 2.5, batter = 0.12, surface = null, wear = null } = {}) {
  const n = ramps.length, P = [ramps[0].a, ...ramps.map((r) => r.b)];
  const dirs = ramps.map((r) => { const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; });
  const desert = wear && surface === 'sand';
  const stations = [];
  const L = [], R = [];                      // left / right edge outlines (x, z, y), joints may add landing points
  const nrm = (d) => [-d[1], d[0]];           // left normal
  for (let k = 0; k <= n; k++) {
    const y = P[k][2] + 0.03, hw = (ramps[Math.min(k, n - 1)].width) / 2;
    if (k === 0 || k === n) {
      const d = dirs[k === 0 ? 0 : n - 1], q = nrm(d);
      L.push([P[k][0] + q[0] * hw, P[k][1] + q[1] * hw, y]); R.push([P[k][0] - q[0] * hw, P[k][1] - q[1] * hw, y]);
      if (desert) stations.push([L.at(-1), R.at(-1)]);
      continue;
    }
    const d1 = dirs[k - 1], d2 = dirs[k], n1 = nrm(d1), n2 = nrm(d2);
    const m = [n1[0] + n2[0], n1[1] + n2[1]], ml = Math.hypot(m[0], m[1]) || 1, mu = [m[0] / ml, m[1] / ml];
    const cosh = Math.max(0.45, mu[0] * n1[0] + mu[1] * n1[1]), reach = hw / cosh;
    const turnLeft = d1[0] * d2[1] - d1[1] * d2[0] > 0;   // inner side = the side the road turns to
    const inner = [P[k][0] + (turnLeft ? 1 : -1) * mu[0] * reach, P[k][1] + (turnLeft ? 1 : -1) * mu[1] * reach, y];
    // outer side: the two edge ends and, between them, a landing out to the joint pad
    const s = turnLeft ? -1 : 1, e1 = [P[k][0] + s * n1[0] * hw, P[k][1] + s * n1[1] * hw, y], e2 = [P[k][0] + s * n2[0] * hw, P[k][1] + s * n2[1] * hw, y];
    const pad = pads.find((q) => Math.hypot(q.a[0] - P[k][0], q.a[1] - P[k][1]) < hw + 1);
    let outer = [e1, [P[k][0] + s * mu[0] * reach, P[k][1] + s * mu[1] * reach, y], e2];
    if (pad) {
      const px = pad.b[0] - P[k][0], pz = pad.b[1] - P[k][1], pl = Math.hypot(px, pz) || 1, ux = px / pl, uz = pz / pl, w2 = pad.width / 2 + 0.15;
      const far = pl + 0.15, c1 = [P[k][0] + ux * far - uz * w2, P[k][1] + uz * far + ux * w2, y], c2 = [P[k][0] + ux * far + uz * w2, P[k][1] + uz * far - ux * w2, y];
      const near = (c) => Math.hypot(c[0] - e1[0], c[1] - e1[1]);
      outer = near(c1) < near(c2) ? [e1, c1, c2, e2] : [e1, c2, c1, e2];
    }
    if (desert) stations.push(...bendStations(P[k], inner, outer, d1, d2, turnLeft));
    if (turnLeft) { L.push(inner); R.push(...outer); } else { R.push(inner); L.push(...outer); }
  }
  // top: fan each section between consecutive left / right outline points (the outlines advance together)
  // (`surface`: the top drawn in the plateau's own set at its scale — M11: the escarpment's sand, x / 3 as terrainPrism —
  // so the road reads as the plateau's earth all the way up; its wear is the mission's track network laid over it)
  const tt = surface ? 3 : tile;
  const pos = [], uv = [], add = (p) => { pos.push(p[0], p[2], p[1]); uv.push(p[0] / tt, p[1] / tt); };
  const triUp = (a, b, c) => { const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (cr > 0) { add(a); add(c); add(b); } else { add(a); add(b); add(c); } };
  let i = 0, j = 0;
  // walk both outlines by accumulated length fraction (robust for the extra landing points)
  const cum = (A) => { const c = [0]; for (let k = 1; k < A.length; k++) c.push(c[k - 1] + Math.hypot(A[k][0] - A[k - 1][0], A[k][1] - A[k - 1][1])); const T = c[c.length - 1] || 1; return c.map((v) => v / T); };
  const cl = cum(L), cr = cum(R);
  while (i < L.length - 1 || j < R.length - 1) {
    if (j >= R.length - 1 || (i < L.length - 1 && cl[i + 1] <= cr[j + 1])) { triUp(L[i], L[i + 1], R[j]); i++; } else { triUp(L[i], R[j + 1], R[j]); j++; }
  }
  const dye = wear && chainColour(P, wear);
  const road = desert && cutRoad(stations, P, dye, tt);
  const topGeo = wear ? wornChainTop(pos, road ? null : dye, tt) : new THREE.BufferGeometry();
  if (!wear) {
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
  if (road) setGameplayGeometry(road.top, topGeo);
  else topGeo.computeVertexNormals();
  const g = new THREE.Group(); g.name = 'kit:ramp_chain';
  const material = desert ? desertSurface('pan') : wear ? rampTrackMaterial(surface || 'sand') : dressingMaterial(surface || top);
  const tm = mesh(road ? road.top : topGeo, material, false); tm.name = 'kit:ramp_top'; g.add(tm);
  // retaining walls: each outline down to the ground, battered outward; the high end closed
  const sp = [], su = [];
  const wall = (A, out) => {
    let run = 0;
    for (let k = 0; k + 1 < A.length; k++) {
      const p = A[k], q = A[k + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1e-4 || (p[2] < 0.06 && q[2] < 0.06)) { run += len; continue; }
      const ex = (q[1] - p[1]) / len * out, ez = -(q[0] - p[0]) / len * out;
      const bp = [p[0] + ex * batter * p[2], 0, p[1] + ez * batter * p[2]], bq = [q[0] + ex * batter * q[2], 0, q[1] + ez * batter * q[2]];
      const tp = [p[0], p[2], p[1]], tq = [q[0], q[2], q[1]], u0 = run / tile, u1 = (run + len) / tile;
      for (const [v, w] of [[bp, [u0, 0]], [bq, [u1, 0]], [tq, [u1, q[2] / tile]], [bp, [u0, 0]], [tq, [u1, q[2] / tile]], [tp, [u0, p[2] / tile]]]) { sp.push(...v); su.push(...w); }
      run += len;
    }
  };
  wall(L, -1); wall(R, 1);
  const hiL = L[L.length - 1], hiR = R[R.length - 1];
  if (Math.max(hiL[2], hiR[2]) > 0.06) wall([hiL, hiR], 1);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
  sg.computeVertexNormals();
  const bank = road && cutBank(road.rim, batter);
  if (bank) setGameplayGeometry(bank, sg);
  g.add(mesh(bank || sg, bank ? desertSurface('face') : sideDouble(side)));
  return g;
}

/**
 * A ramp chain's top (the fan triangles `pos`, x y z) cut into ~0.18 m pieces and worn as the plateau roads it runs into
 * (M11's dirt tracks: scripts/m11.js TRACK_SECTION — the band 0.62 of the sand, the ruts at ±0.3 of `width` 0.42, the
 * 0.7 m verges fading out to the plain sand), across its centreline `P` ([x, z, y] joints, corners rounded), with
 * patches, grain and ruts that wander and fade along it: irregular, never a uniform band.
 */
function chainColour(P, wear) {
  const W = wear.width ?? 3.6, seed = seedOf(`chain:${P[0][0]},${P[0][1]}`) & 0xffff;
  let C = P.map((p) => [p[0], p[1]]);
  for (let n = 0; n < 2; n++) { // (Chaikin, ends kept: the line a driver takes round the bends)
    const Q = [C[0]];
    for (let i = 0; i + 1 < C.length; i++) {
      if (i > 0) Q.push([C[i][0] * 0.75 + C[i + 1][0] * 0.25, C[i][1] * 0.75 + C[i + 1][1] * 0.25]);
      if (i < C.length - 2) Q.push([C[i][0] * 0.25 + C[i + 1][0] * 0.75, C[i][1] * 0.25 + C[i + 1][1] * 0.75]);
    }
    Q.push(C[C.length - 1]); C = Q;
  }
  const cum = [0]; for (let i = 1; i < C.length; i++) cum.push(cum[i - 1] + Math.hypot(C[i][0] - C[i - 1][0], C[i][1] - C[i - 1][1]));
  /** (s along the line, d signed across it) of (x, z). */
  const sd = (x, z) => {
    let best = Infinity, bs = 0, bd = 0;
    for (let i = 0; i + 1 < C.length; i++) {
      const ax = C[i][0], az = C[i][1], ex = C[i + 1][0] - ax, ez = C[i + 1][1] - az, L2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), px = ax + ex * u - x, pz = az + ez * u - z, q = px * px + pz * pz;
      if (q < best) { best = q; bs = cum[i] + u * Math.sqrt(L2); bd = Math.sign(ex * (z - az) - ez * (x - ax)) * Math.sqrt(q); }
    }
    return [bs, bd];
  };
  const prof = [[0, 0.62], [0.18, 0.55], [0.3, 0.42], [0.5, 0.62]];
  const colour = (x, z) => {
    const [s, d0] = sd(x, z), d = d0 - 0.12 * fbm(s * 0.22, 2.5, 0.5, seed + 11, 3), f = Math.abs(d) / W;
    let k;
    if (f >= 0.5) k = 0.62 + 0.38 * sst(0, 1, (Math.abs(d) - W / 2) / (0.7 + 0.25 * fbm(s * 1.2, 3.5, 0.5, seed + 13, 2)));
    else { let i = 0; while (i + 2 < prof.length && f > prof[i + 1][0]) i++; const [f0, k0] = prof[i], [f1, k1] = prof[i + 1]; k = k0 + (k1 - k0) * Math.min(1, Math.max(0, (f - f0) / (f1 - f0))); }
    // the ruts fade in and out along the road, the band is streaked; patches and grain over all of it
    const rut = Math.exp(-(((f - 0.3) * W / 0.22) ** 2)), fade = 0.75 + 0.25 * sst(-0.3, 0.2, fbm(s * 0.9, 4.5 + Math.sign(d), 0.5, seed + 17, 2));
    k = k + (1 - fade) * rut * 0.12;
    const patch = fbm(x * 0.55, 5.5, z * 0.55, seed + 19, 3);
    // (grain from smooth noise, not a per-vertex hash: where the chain's fan triangles overlap at a joint — coplanar,
    // as on master — both layers then carry the same colour, so nothing can flicker between them)
    k *= 1 - 0.1 * sst(0.08, 0.38, patch) + 0.08 * sst(0.15, 0.45, -patch) + 0.05 * fbm(x * 2.4, 6.5, z * 2.4, seed + 21, 2) + 0.035 * fbm(x * 7.3, 14.5, z * 7.3, seed + 22, 1);
    return [k, k * 0.97, k * 0.93];
  };
  return colour;
}

// Preserve the exact survey triangles, even under the continuous road.
function wornChainTop(pos, colour, tile) {
  const out = [], col = [], uv = [], v = new Float64Array(9);
  for (let t = 0; t < pos.length; t += 9) {
    for (let i = 0; i < 9; i++) v[i] = pos[t + i];
    const L = Math.max(Math.hypot(v[3] - v[0], v[5] - v[2]), Math.hypot(v[6] - v[3], v[8] - v[5]), Math.hypot(v[0] - v[6], v[2] - v[8]));
    const n = Math.max(1, Math.ceil(L / 0.18));
    const B = (i, j) => { const a = i / n, b = j / n, c = 1 - a - b; return [v[0] * c + v[3] * a + v[6] * b, v[1] * c + v[4] * a + v[7] * b, v[2] * c + v[5] * a + v[8] * b]; };
    const put = (p) => {
      out.push(...p);
      if (colour) { col.push(...colour(p[0], p[2])); uv.push(p[0] / tile, p[2] / tile); }
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      put(B(i, j)); put(B(i + 1, j)); put(B(i, j + 1));
      if (i + j < n - 1) { put(B(i + 1, j)); put(B(i + 1, j + 1)); put(B(i, j + 1)); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  if (colour) {
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
  return g;
}

const DOUBLE = new Map();
function sideDouble(set) {
  if (!DOUBLE.has(set)) { const m = dressingMaterial(set).clone(); m.side = THREE.DoubleSide; m.name = `kit:${set}:double`; DOUBLE.set(set, m); }
  return DOUBLE.get(set);
}

/** Flat wadi / stream bed polygon (world x, z) at y: dark gravel with world UVs. */
export function terrainBed(poly, y = 0.03, set = 'gravel') {
  const geo = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, z))));
  scaleUV(geo, 1 / 2.5);
  const m = new THREE.Mesh(geo, paintedMaterial(set, 0x9a8a74));
  m.rotation.x = Math.PI / 2; m.position.y = y; m.receiveShadow = true; m.name = 'kit:bed';
  m.material.side = THREE.DoubleSide;
  return m;
}

/**
 * Rocky gorge / ravine (`ravine` extra, kind 'gap', local frame, w along X, d across): broken rock slopes falling from
 * a boulder rim to a dark scree floor — the ground mesh stays at y = 0, so the depth is suggested from above.
 */
export function buildGorge(p) {
  const w = p.w ?? 20, d = p.d ?? 6, g = new THREE.Group(); g.name = 'kit:gorge';
  const R = rng(seedOf(p.id ?? 'gorge')), rim = 0.9, fx = w / 2 - 0.2, fz = Math.max(0.6, d * 0.18);
  const pos = [], uv = [];
  const tri = (a, b, c) => { for (const v of [a, b, c]) { pos.push(...v); uv.push(v[0] / 2.5, (v[2] + v[1]) / 2.5); } };
  const quad = (a, b, c, e) => { tri(a, b, c); tri(a, c, e); };
  const W2 = w / 2, D2 = d / 2;
  // long slopes (jagged rim heights), short end slopes
  const n = Math.max(4, Math.round(w / 1.5));
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
    const x0 = -W2 + (w * k) / n, x1 = -W2 + (w * (k + 1)) / n, h0 = rim * (0.7 + 0.5 * R()), h1 = rim * (0.7 + 0.5 * R());
    const a = [x0, h0, s * D2], b = [x1, h1, s * D2], c = [Math.min(fx, Math.max(-fx, x1)), 0.04, s * fz], e = [Math.min(fx, Math.max(-fx, x0)), 0.04, s * fz];
    if (s > 0) quad(a, e, c, b); else quad(a, b, c, e);
  }
  for (const s of [-1, 1]) { if (s > 0) quad([W2, rim, -D2], [fx, 0.04, -fz], [fx, 0.04, fz], [W2, rim, D2]); else quad([-W2, rim, -D2], [-W2, rim, D2], [-fx, 0.04, fz], [-fx, 0.04, -fz]); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const slopes = mesh(geo, paintedMaterial('rock', 0x8a847a)); slopes.material.side = THREE.DoubleSide; g.add(slopes);
  g.add(mesh(scaleUV(new THREE.PlaneGeometry(2 * fx, 2 * fz).rotateX(-Math.PI / 2).translate(0, 0.04, 0), 1 / 2.5), paintedMaterial('rockDark', 0x3a3632), false));
  for (const s of [-1, 1]) for (let x = -W2; x < W2; x += 1.1 + R() * 0.8) {
    const r = 0.3 + R() * 0.45;
    const b = mesh(boulderGeometry(r, r * (0.6 + R() * 0.5), r * 0.8, Math.floor(R() * 1e9), 2), dressingMaterial(R() < 0.5 ? 'rock' : 'rockDark'));
    b.position.set(x, 0, s * (D2 + 0.2 + R() * 0.4)); b.rotation.y = R() * 6.3; g.add(b);
  }
  return consolidate(g);
}

/**
 * M4 art pass (Stokkan): the steel lattice pony-truss girders of the fjord trestle (`rail_trestle_steel`): riveted
 * chords, double-intersecting lattice diagonals and verticals at every panel point, inclined end posts, U-frame knee
 * braces on cross-girders cantilevered past the deck (a pony truss has no overhead bracing). The girders stand
 * outside the mission's 4 m deck, clear of the train's loading gauge (±2.0 m). Under them, dressed granite piers at
 * the mission's `pillars` (world points, here in the local frame): coursed ashlar shafts from the inlet bed, a dark
 * wet band and a ring of pack ice at the waterline, pointed cutwaters with sloped copings up- and downstream; granite
 * abutment wings at both ends.
 */
function buildLatticeSpans(g, p, w, d, tb, steel) {
  const ashlar = paintedMaterial('ashlar', 0x8a8c88), cope = paintedMaterial('ashlar', 0xa9a8a1), wet = paintedMaterial('ashlar', 0x454a48);
  const rivet = paintedMaterial('steel', 0x3c3f38);
  const H = 1.9, y0 = 0.36, y1 = y0 + H, half = w / 2 - 0.15, zg = d / 2 + 0.32, WL = -0.1;
  const R = rng(seedOf(p.id ?? 'lattice'));
  // (`dz`: drawn that far off its authored plane — gameplay measures the authored bar, see `tb`)
  const beam = (ax, ay, bx, by, z, t, mat = steel, dz = 0) => {
    const L = Math.hypot(bx - ax, by - ay), m = tb(L, t, t * 0.8, mat, (ax + bx) / 2, (ay + by) / 2, z, 0.8, dz ? [L, t, t * 0.8, 0, 0, dz] : null);
    m.rotation.z = Math.atan2(by - ay, bx - ax); return m;
  };
  const c = Math.cos(p.rot ?? 0), sn = Math.sin(p.rot ?? 0);
  const piers = (p.pillars || []).map(([px, pz]) => (px - (p.x ?? 0)) * c + (pz - (p.z ?? 0)) * sn);
  const panels = Math.max(4, Math.round((2 * half) / 2.2)), pw = (2 * half - 2 * 1.4) / panels;
  for (let i = 0; i <= panels; i++) {                                         // cross-girders under the deck
    const x = -half + 1.4 + i * pw;
    if (piers.some((lx) => Math.abs(lx - x) < 1.25)) continue;                // the pier coping carries the deck there
    tb(0.2, 0.2, 2 * zg + 0.9, steel, x, 0.18, 0, 0.8);
    for (const s of [-1, 1]) {                                                // U-frame knee brace
      const za = s * (zg + 0.42), zb = s * (zg + 0.1), ya = 0.22, yb = 1.3;
      const kb = tb(0.08, Math.hypot(zb - za, yb - ya), 0.1, steel, x, (ya + yb) / 2, (za + zb) / 2, 0.6);
      kb.rotation.x = Math.atan2(zb - za, yb - ya);
    }
  }
  for (const s of [-1, 1]) {
    const z = s * zg;
    tb(2 * half, 0.32, 0.24, steel, 0, y0 + 0.02, z, 0.8);                     // bottom chord
    tb(2 * half - 2.8, 0.22, 0.3, steel, 0, y1, z, 0.8);                      // top chord
    tb(2 * half - 2.82, 0.03, 0.34, rivet, 0, y1 + 0.12, z, 0.8, [2 * half - 2.8, 0.03, 0.34]); // cover plate (1 cm inside the chord's ends)
    beam(-half, y0 + 0.1, -half + 1.4, y1, z, 0.24);                          // inclined end posts
    beam(half, y0 + 0.1, half - 1.4, y1, z, 0.24);
    for (let i = 0; i <= panels; i++) {
      const x = -half + 1.4 + i * pw;
      tb(0.1, H - 0.1, 0.18, steel, x, (y0 + y1) / 2, z, 0.6);                  // verticals
      if (i < panels) {                                                       // double lattice
        // (the two bars of an X crossed in one plane: one lies 4 mm proud of the other, as riveted lattice bars do —
        // M4's crossings fought, steel × steel)
        beam(x, y0 + 0.1, x + pw, y1 - 0.08, z, 0.09, steel, s * 0.004);
        beam(x, y1 - 0.08, x + pw, y0 + 0.1, z, 0.09);
      }
    }
    for (let x = -half + 0.6; x < half - 0.5; x += 0.55) tb(0.05, 0.05, 0.27, rivet, x, y0 + 0.2, z, 0.5);  // rivet heads
  }
  // granite piers: shaft from the bed, wet band under the deck, coping (deck bearing); up- and downstream a pointed
  // starling carried up past the bearing as a pier head of coursed ashlar (ashlarCutwater), pack ice round its nose
  for (const lx of piers) {
    tb(2.2, 1.31, 2 * zg + 0.5, ashlar, lx, -0.6, 0, 1.1);                     // y -1.25 .. 0.06
    tb(2.26, 0.19, 2 * zg + 0.56, wet, lx, WL - 0.025, 0, 1.1);                // wet, weed-dark band at the waterline
    tb(2.5, 0.12, 2 * zg + 0.8, cope, lx, 0.06, 0, 1.0);                       // coping (deck bearing)
    for (const s of [-1, 1]) {
      const cw = ashlarCutwater(R, 1.1, 1.35, WL);
      cw.position.set(lx, 0, s * (zg + 0.25)); cw.rotation.y = s < 0 ? Math.PI : 0; g.add(cw);
      for (let k = 0; k < 4; k++) {                                            // pack ice jammed against the cutwater
        const a = (k / 3 - 0.5) * 2.2, r = 1.3 + R() * 0.45, hz = zg + 0.25 + Math.cos(a) * r;
        g.add(iceFloe(R, lx + Math.sin(a) * r * 1.25, s * hz, 0.4 + R() * 0.3, 0.32 + R() * 0.25, WL + 0.1, 0.16, { tilt: 0.12, shade: false }));
      }
    }
  }
  for (const e of [-1, 1]) for (const s of [-1, 1]) tb(1.8, 0.9, 0.9, ashlar, e * (w / 2 - 0.6), -0.23, s * (zg + 0.05), 1.1);
}

/**
 * M4 fix round 2: one pointed starling of dressed granite (local frame: back face on the pier at z = 0, nose at +z,
 * half-width hw, length L): a dark mortar core from the bed; above the waterline WL four 0.27 m courses of separate,
 * slightly proud ashlar blocks laid along both faces in broken bond, with a long/short quoin at the nose, the lowest
 * course dark and wet; a projecting granite coping course and a hipped cap under a white snow crust. The blocks are
 * geometry, so the coursing reads under the deck's shadow at the default zoom.
 */
function ashlarCutwater(R, hw, L, WL) {
  const g = new THREE.Group();
  const stones = [0xd6d2c9, 0xc0bcb3, 0xe2ddd3, 0xccc5b8].map((c) => paintedMaterial('graniteFace', c));   // rock-faced
  const wet = paintedMaterial('graniteFace', 0x5c625f), core = paintedMaterial('graniteFace', 0x4e4f4b), cope = paintedMaterial('graniteFace', 0xdcd8ce);
  const ch = 0.27, y0 = WL - 0.12, n = 4, yt = y0 + n * ch, Lf = Math.hypot(hw, L);
  const add = (geo, mat) => { const m = mesh(geo, mat); g.add(m); return m; };
  add(cutwaterGeometry(hw - 0.03, L - 0.05, -1.25, yt, 0, 'body'), core);
  for (let k = 0; k < n; k++) {
    const yb = y0 + k * ch, h = ch - 0.03, f = (k % 2 ? 0.3 : 0.2) + 0.02;    // quoin: alternate long / short
    add(cutwaterGeometry(hw * f + 0.03, L * f + 0.03, yb, yb + h, 0, 'body').translate(0, 0, L * (1 - f)), k === 0 ? wet : stones[k % 4]);
    for (const sx of [-1, 1]) {
      const ux = -sx * hw / Lf, uz = L / Lf, nx = sx * L / Lf, nz = hw / Lf;   // along the face (back -> nose), outward
      const end = Lf * (1 - f) - 0.02;
      let t = 0.04 + (k % 2) * 0.24 * R();
      if (t > 0.06) {                                                         // short closer at the back
        const m = add(boxUV(new THREE.BoxGeometry(t - 0.035, h, 0.24).toNonIndexed(), 1.1), k === 0 ? wet : stones[(k + 1) % 4]);
        m.position.set(sx * hw + ux * t / 2 - nx * 0.095, yb + h / 2, uz * t / 2 - nz * 0.095); m.rotation.y = -Math.atan2(uz, ux);
      }
      while (t < end - 0.1) {
        const l = Math.min(0.42 + R() * 0.24, end - t);
        const mat = k === 0 ? wet : stones[Math.floor(R() * 4)];
        const m = add(boxUV(new THREE.BoxGeometry(l - 0.035, h, 0.24).toNonIndexed(), 1.1), mat);
        const c = t + l / 2;
        m.position.set(sx * hw + ux * c - nx * 0.095, yb + h / 2, uz * c - nz * 0.095); m.rotation.y = -Math.atan2(uz, ux);
        t += l;
      }
    }
  }
  add(cutwaterGeometry(hw + 0.07, L + 0.1, yt, yt + 0.11, 0, 'body'), cope);   // projecting coping course
  const cap = cutwaterGeometry(hw - 0.02, L - 0.03, yt + 0.11, yt + 0.11, 0.12, 'cap'), ty = yt + 0.23;   // shallow weathering
  add(cap, cope);
  // the snow crust: the cap shrunk about its apex (on the cap's planes), lifted 3 cm, so the dressed coping edge
  // shows round it; it takes no shadow, like the pack ice and the floes round the pier
  const crust = cap.clone().translate(0, -ty, 0.05).scale(0.8, 0.8, 0.8).translate(0, ty + 0.03, -0.05);
  add(crust, snowCrustMaterial()).receiveShadow = false;
  return g;
}

/** A pointed pier cutwater (starling) local to the pier face at z = 0, pointing +z: a triangular prism of half-width
 * hw and length L from yb to yt, under a sloped coping that falls from `rise` above yt at the face to yt at the nose
 * (`part`: 'all', 'body' = the prism only, 'cap' = the coping only, lifted by `lift`). */
function cutwaterGeometry(hw, L, yb, yt, rise, part = 'all', lift = 0) {
  const parts = [];
  if (part !== 'cap') {
    const sh = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(0, -L)]);
    const body = new THREE.ExtrudeGeometry(sh, { depth: yt - yb, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, yb, 0);
    body.deleteAttribute('normal');
    const bu = body.attributes.uv; for (let i = 0; i < bu.count; i++) bu.setXY(i, bu.getX(i) / 1.1, bu.getY(i) / 1.1);
    parts.push(body.index ? body.toNonIndexed() : body);
  }
  if (part !== 'body') {
    const y = yt + lift, A = [-hw - 0.1, y, -0.05], B = [hw + 0.1, y, -0.05], N = [0, y, L + 0.12], T = [0, y + rise, -0.05];
    const P = [...A, ...N, ...T, ...T, ...N, ...B, ...A, ...T, ...B];
    const cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const uv = []; for (let i = 0; i < P.length; i += 3) uv.push(P[i] / 1.1, (P[i + 2] + P[i + 1]) / 1.1);
    cap.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    parts.push(cap);
  }
  const geo = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
  geo.computeVertexNormals();
  return geo;
}

/**
 * Railway bridge deck (`rail_bridge` extra, kind 'deck', local frame, w along X): plate girders either side, a timber
 * deck with sleepers and rails on top, steel (or timber) trestle bents below every 6 m.
 */
export function buildRailBridge(p, mission) {
  const w = p.w ?? 40, d = p.d ?? 4, h = p.h ?? 6, steelV = /steel|truss/.test(String(p.variant || ''));
  const g = new THREE.Group(); g.name = 'kit:rail_bridge';
  const steel = paintedMaterial('steel', 0x4e5248), beam = dressingMaterial('beam');
  // (`game` [w, h, d, dx, dy, dz]: a part drawn a few mm off the box it was authored as, so no two faces share a plane —
  // the drawn box is `bw × bh × bd` offset by (dx, dy, dz) from the authored one's centre; gameplay (nav stamps, solids,
  // ground) measures the authored `w × h × d` box exactly as before: engine/gameplay-geometry.js)
  const tb = (bw, bh, bd, mat, x, y, z, tile = 1.5, game = null) => {
    const geo = boxUV(new THREE.BoxGeometry(bw, bh, bd).toNonIndexed(), tile);
    if (game) {
      const [gw, gh, gd, dx = 0, dy = 0, dz = 0] = game;
      if (dx || dy || dz) geo.translate(dx, dy, dz);
      setGameplayGeometry(geo, boxUV(new THREE.BoxGeometry(gw, gh, gd).toNonIndexed(), tile));
    }
    const m = mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m;
  };
  const winter = mission?.theater === 'snow';
  const deck = tb(w, 0.12, d, dressingMaterial(winter ? 'creosote' : 'planks'), 0, 0.34, 0);
  if (winter) {
    // A transverse baulk has one continuous grain across the span, also
    // on the narrow fascia facing the approach. Keep the surveyed UVs.
    const geo = deck.geometry.clone();
    const { normal, uv, position } = geo.attributes;
    for (let i=0;i<uv.count;i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (Math.abs(normal.getX(i))>.5) uv.setXY(i, .11+.6*y, .6*z);
      else if (Math.abs(normal.getZ(i))>.5) uv.setXY(i, .65*x, .33+.62*y);
      else uv.setXY(i, .65*x, .6*z);
    }
    setGameplayGeometry(geo,deck.geometry);
    deck.geometry = geo;
  }
  const lattice = /lattice|trestle_steel/.test(String(p.variant || ''));
  if (lattice) buildLatticeSpans(g, p, w, d, tb, steel);
  // (the girders end 1.5 cm inside the deck's ends: web, flanges and deck all ended at ±w/2, their end faces in one
  // plane — M20's trestle ends fought, planks × steel; the hand-rail posts end under the rail, whose sides they shared)
  const wg = w - 0.03;
  for (const s of lattice ? [] : [-1, 1]) {
    tb(wg - 0.01, 1.1, 0.06, steel, 0, -0.2, s * (d / 2 - 0.1), 1.5, [w, 1.1, 0.06]);  // plate girder web (its ends 5 mm inside the flanges')
    tb(wg, 0.06, 0.4, steel, 0, 0.33, s * (d / 2 - 0.1), 1.5, [w, 0.06, 0.4]);         // top flange
    tb(wg, 0.06, 0.4, steel, 0, -0.75, s * (d / 2 - 0.1), 1.5, [w, 0.06, 0.4]);        // bottom flange
    for (let x = -w / 2 + 0.5; x < w / 2; x += 1.5) tb(0.05, 1.1, 0.14, steel, x, -0.2, s * (d / 2 - 0.05), 0.6); // stiffeners
    tb(w, 0.06, 0.06, dressingMaterial('castIron'), 0, 1.25, s * (d / 2 - 0.05), 0.6);   // hand rail (1.22 .. 1.28)
    for (let x = -w / 2; x <= w / 2; x += 2) tb(0.06, 0.825, 0.06, dressingMaterial('castIron'), x, 0.82, s * (d / 2 - 0.05), 0.6, [0.06, 0.85, 0.06, 0, -0.0125, 0]); // posts 0.395 .. 1.22
  }
  // a mine trestle (M20) carries its rusty track ON the planks (sleepers spiked to the deck), like the line either side
  const mine = /mine/.test(String(p.variant || ''));
  const track = buildRailTrack([[-w / 2, 0], [w / 2, 0]], { width: Math.min(2.4, d - 0.6), rusty: mine, mission, id: p.id, winter: mission?.theater === 'snow', bridge: true });
  track.position.y = mine ? 0.4 : 0.3; track.children[0].visible = false; // no ballast on a bridge deck
  g.add(track);
  if (h > 1 && !lattice) for (let x = -w / 2 + 3; x < w / 2; x += 6) {
    for (const s of [-1, 1]) { const leg = tb(steelV ? 0.3 : 0.4, h, steelV ? 0.3 : 0.4, steelV ? steel : beam, x, -0.8 - h / 2, s * (d / 2 - 0.3), 1.2); leg.rotation.x = s * 0.06; }
    const xb = tb(0.15, Math.hypot(h, d), 0.15, steelV ? steel : beam, x, -0.8 - h / 2, 0, 1.2); xb.rotation.x = Math.atan2(d, h);
  }
  return g;
}
