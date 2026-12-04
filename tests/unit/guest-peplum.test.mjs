/**
 * LIGHTS OUT guests r21 (verify-r15 #1, BLOCKING: in the crouch walk the uniformed Lark's jacket peplum stood off her
 * skirt in stiff pointed flaps - across the left hand at t 0.55, a wing at her hip, a shelf with a jagged tip at 0.2).
 * The shipped grethe_aux GLB is posed in node through the game's own guest runtime (createGuest: the library clip
 * adapted and grounded, the skirt rig with the jacket's own peplum bones, skirt_NN_p) and the jacket's hem is measured
 * against the skirt under it, round the body, through the whole crouch-walk cycle.
 * r22 (verify-r16 #1, BLOCKING: the r21 test passed while the front corner still stood out as a stiff pointed wing - it
 * measured only the hem's rise and standoff, and posed the clip without the game's speed): the poses are taken at the
 * game's own crouch-walk speed, and the corner itself is measured in the side view - how far the peplum's front-lower
 * extreme projects past the skirt under it (the wing's projection) and how flat the cloth round that tip is (a flat
 * triangular plate vs a curved drape) - with the r21 rig (every plate riding its skirt spoke, no hem droop) as the
 * negative control that must fail both.
 */
import { test, assert } from './lib.mjs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { createGuest } from '../../src/art/characters/guests/guestkit.js';

const P = (p) => new URL(`../../${p}`, import.meta.url).pathname;
const LOADER = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
LOADER.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
const parse = (f) => new Promise((res, rej) => LOADER.parse(readGlbArrayBuffer(P(f)), '', res, rej));

// the game's guest library (guestkit.loadGuestLib): the commandos' clips and pelvis rest, the guests' clips over them
async function animLib(f) {
  const g = await parse(f);
  let ud = g.scene.userData.shadowSix || null;
  if (!ud) g.scene.traverse((o) => { if (!ud && o.userData && o.userData.shadowSix) ud = o.userData.shadowSix; });
  ud = ud || {};
  return { clips: new Map(g.animations.map((c) => [c.name, c])), meta: ud.clips || {}, srcPelvisRest: ud.pelvisRest ? new THREE.Vector3(...ud.pelvisRest) : null };
}
let _lib = null;
async function guestLib() {
  if (_lib) return _lib;
  const lib = await animLib('assets/characters/anims/commando_anims.glb');
  const ex = await animLib('assets/characters/anims/guest_anims.glb');
  for (const [k, c] of ex.clips) lib.clips.set(k, c);
  Object.assign(lib.meta, ex.meta);
  return (_lib = lib);
}
async function auxGuest() {
  const url = 'assets/characters/guests/grethe_aux.glb';
  const g = await parse(url);
  const tpl = { gltf: g, info: g.scene.userData.shadowSix || {}, url, _clipCache: new Map() };
  return createGuest(tpl, await guestLib(), { id: 'grethe_aux' });
}

// vertices by what moves them and by the garment they belong to: the jacket's peplum (on skirt_NN_p; the jacket's own
// piece, not its buttons) and the skirt (on skirt_NN / skirt_NN_b; the skirt's own piece, not the handbag riding it).
// Pieces: connected through the triangles, UV seams welded by position
function partsOf(h) {
  let lod0 = null;
  h.object.traverse((o) => { if (o.isSkinnedMesh && (!lod0 || o.geometry.attributes.position.count > lod0.geometry.attributes.position.count)) lod0 = o; });
  const bones = lod0.skeleton.bones, geo = lod0.geometry, n = geo.attributes.position.count;
  const isP = bones.map((b) => /^skirt_\d\d_[pq]$/.test(b.name)), isS = bones.map((b) => /^skirt_\d\d(_b)?$/.test(b.name));
  const par = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  const I = geo.index.array;
  for (let k = 0; k < I.length; k += 3) { join(I[k], I[k + 1]); join(I[k + 1], I[k + 2]); }
  const seen = new Map(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(geo.attributes.position, i);
    const k = `${Math.round(v.x * 5000)},${Math.round(v.y * 5000)},${Math.round(v.z * 5000)}`;
    if (seen.has(k)) join(i, seen.get(k)); else seen.set(k, i);
  }
  const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight;
  const pep = new Map(), sk = new Map();   // piece -> its vertices
  for (let i = 0; i < n; i++) {
    let wp = 0, ws = 0;
    for (let c = 0; c < 4; c++) { const j = SI.getComponent(i, c), w = SW.getComponent(i, c); if (isP[j]) wp += w; if (isS[j]) ws += w; }
    const m = wp >= 0.5 ? pep : ws >= 0.5 ? sk : null;
    if (m) { const r = find(i); if (!m.has(r)) m.set(r, []); m.get(r).push(i); }
  }
  const largest = (m) => [...m.entries()].reduce((a, b) => (b[1].length > a[1].length ? b : a), [-1, []]);
  const [, pepV] = largest(pep), [skRoot, skV] = largest(sk);
  const skAll = [];
  for (let i = 0; i < n; i++) if (find(i) === skRoot) skAll.push(i);
  return { lod0, pep: pepV, sk: skV, skAll };
}

// per 10 deg round the body (the skirt rig's frame: x her left, y up, z forward, origin the hip hinge): the jacket's hem
// (its lowest point) and its standoff off the skirt (cm) - the skirt's outer radius at the hem's height, from the skirt's
// vertices within 15 deg (the skirt's columns are ~11 deg apart)
const NB = 36;
function measure(h, parts) {
  const rig = h.skirtRig;
  const { lod0, pep, sk } = parts;
  h.object.updateMatrixWorld(true);
  const O = new THREE.Vector3(), ex = new THREE.Vector3(), ey = new THREE.Vector3(), ez = new THREE.Vector3(), v = new THREE.Vector3();
  rig.toWorld(new THREE.Vector3(0, 0, 0), O);
  rig.toWorld(new THREE.Vector3(1, 0, 0), ex).sub(O).normalize();
  rig.toWorld(new THREE.Vector3(0, 1, 0), ey).sub(O).normalize();
  rig.toWorld(new THREE.Vector3(0, 0, 1), ez).sub(O).normalize();
  const at = (i) => { lod0.getVertexPosition(i, v).applyMatrix4(lod0.matrixWorld).sub(O); return [v.dot(ex), v.dot(ey), v.dot(ez)]; };
  const binOf = (x, z) => ((Math.round(Math.atan2(x, z) / (2 * Math.PI / NB)) % NB) + NB) % NB;
  const hem = Array.from({ length: NB }, () => ({ y: Infinity, r: 0 }));
  for (const i of pep) {
    const [x, y, z] = at(i), b = binOf(x, z);
    if (y < hem[b].y) { hem[b].y = y; hem[b].r = Math.hypot(x, z); }
  }
  // r23: the skirt's surface is its whole piece (skAll) - the band under the jacket rides the jacket's bones down to its
  // hem (r23 band_follow lift 0), so the skirt-weighted vertices alone left no skirt above the hem's height and the
  // radius came from the flared skirt under it (a skirt 'out through the hem' that layercheck.mjs did not find)
  const S = (parts.skAll || sk).map((i) => at(i)).map(([x, y, z]) => ({ y, r: Math.hypot(x, z), a: Math.atan2(x, z) }));
  return hem.map((H, b) => {
    if (H.y === Infinity) return null;
    const a0 = (b * 2 * Math.PI) / NB;
    let ya = Infinity, ra = 0, yb = -Infinity, rb = 0;
    for (const s of S) {
      const da = Math.abs(((s.a - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (da > (15 * Math.PI) / 180) continue;
      const rr = s.r * Math.cos(da);                      // (its radius in this direction)
      if (s.y >= H.y && (s.y < ya - 0.004 || (Math.abs(s.y - ya) <= 0.004 && rr > ra))) { ya = s.y; ra = rr; }
      if (s.y < H.y && (s.y > yb + 0.004 || (Math.abs(s.y - yb) <= 0.004 && rr > rb))) { yb = s.y; rb = rr; }
    }
    if (ya === Infinity && yb === -Infinity) return null;
    const rs = ya === Infinity ? rb : yb === -Infinity ? ra : rb + (ra - rb) * (H.y - yb) / (ya - yb);
    return { a: b * (360 / NB), y: H.y * 100, r: H.r * 100, so: (H.r - rs) * 100 };
  });
}
// the clip at time t (setAnim keeps a playing clip's time: the mixer is rewound, then run on to t) at the game's own speed
// for a locomotion clip (humanoid-real SPEED.player: the crouch walk at 2.25 m/s plays ~2.5 x the clip's ground speed -
// r21 posed it without, at other phases than the game shows); the skirt rig is driven from the scene's matrix update
const SPEED = { walk: 2.25, run: 4.5, crawl: 0.9, crouch_walk: 2.25 };
const pose = (h, clip, t) => {
  h.setAnim(clip, { fade: 0, ...(SPEED[clip] ? { speed: SPEED[clip] } : {}) }); h.mixer.setTime(0); h.update(0.0001); h.update(t);
  for (let i = 0; i < 6; i++) h.object.updateMatrixWorld(true);
};
// r22: the side view of the front (the skirt rig's frame: u forward, v up, w her left): the peplum's front-lower extreme T
// (the most of u - v), how far it projects past the skirt just under it (cm: the skirt within 4 cm under T and 6 cm to its
// side) and the RMS off its best-fit plane of the peplum within 4 cm of T (mm: a stiff flat plate ~2.5, a drape over 3)
function frontTip(h, parts) {
  const rig = h.skirtRig, { lod0, pep, sk } = parts;
  const O = new THREE.Vector3(), ex = new THREE.Vector3(), ey = new THREE.Vector3(), ez = new THREE.Vector3(), v = new THREE.Vector3();
  rig.toWorld(new THREE.Vector3(0, 0, 0), O);
  rig.toWorld(new THREE.Vector3(1, 0, 0), ex).sub(O).normalize();
  rig.toWorld(new THREE.Vector3(0, 1, 0), ey).sub(O).normalize();
  rig.toWorld(new THREE.Vector3(0, 0, 1), ez).sub(O).normalize();
  const at = (i) => { lod0.getVertexPosition(i, v).applyMatrix4(lod0.matrixWorld).sub(O); return [v.dot(ez), v.dot(ey), v.dot(ex)]; };
  const P = pep.map(at), S = sk.map(at);
  let T = P[0];
  for (const p of P) if (p[0] - p[1] > T[0] - T[1]) T = p;
  let su = -Infinity;
  for (const s of S) if (s[1] < T[1] + 0.005 && s[1] > T[1] - 0.04 && Math.abs(s[2] - T[2]) < 0.06) su = Math.max(su, s[0]);
  const near = P.filter((p) => Math.hypot(p[0] - T[0], p[1] - T[1], p[2] - T[2]) < 0.04);
  const c = [0, 1, 2].map((k) => near.reduce((a, p) => a + p[k], 0) / near.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of near) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (p[a] - c[a]) * (p[b] - c[b]);
  for (let it = 0; it < 40; it++) {   // (Jacobi: the covariance's smallest eigenvalue = the squared distance off the plane)
    let p0 = 0, q0 = 1, mx = 0;
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) if (Math.abs(C[a][b]) > mx) { mx = Math.abs(C[a][b]); p0 = a; q0 = b; }
    if (mx < 1e-15) break;
    const th = 0.5 * Math.atan2(2 * C[p0][q0], C[q0][q0] - C[p0][p0]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const x = C[k][p0], y = C[k][q0]; C[k][p0] = cs * x - sn * y; C[k][q0] = sn * x + cs * y; }
    for (let k = 0; k < 3; k++) { const x = C[p0][k], y = C[q0][k]; C[p0][k] = cs * x - sn * y; C[q0][k] = sn * x + cs * y; }
  }
  const rms = Math.sqrt(Math.max(0, Math.min(C[0][0], C[1][1], C[2][2])) / near.length);
  return { over: (T[0] - su) * 100, rms: rms * 1000, lat: T[2] * 100 };
}

test('aux peplum r21/r22: the jacket carries its own ring of peplum bones and a ring of hem bones under it', async () => {
  const h = await auxGuest();
  const names = Object.keys(h.bones);
  const spokes = names.filter((k) => /^skirt_\d\d$/.test(k)).sort();
  const pep = names.filter((k) => /^skirt_\d\d_p$/.test(k)).sort();
  const hem = names.filter((k) => /^skirt_\d\d_q$/.test(k)).sort();
  assert.ok(spokes.length >= 8, `skirt spokes (${spokes.length})`);
  assert.deepEqual(pep, spokes.map((k) => `${k}_p`), 'one peplum bone per skirt spoke');
  assert.deepEqual(hem, spokes.map((k) => `${k}_q`), 'one hem bone per peplum bone (r22)');
  const parts = partsOf(h);
  assert.ok(parts.pep.length > 200 && parts.sk.length > 200, `peplum ${parts.pep.length} / skirt ${parts.sk.length} verts`);
  const rig = h.skirtRig;
  assert.ok(rig && rig.peplum && rig.peplum.bones.length === spokes.length, 'the skirt rig drives the peplum ring');
  assert.ok(rig.peplum.hem && rig.peplum.hem.length === spokes.length, 'and the hem ring (r22)');
});

test('aux peplum r21: through the crouch walk the jacket front lies on the skirt - no lid, no skirt through it (negative control: no drive)', async () => {
  const h = await auxGuest();
  const parts = partsOf(h);
  const rig = h.skirtRig;
  const rest = [...rig.peplum.bones, ...(rig.peplum.hem || [])].map((b) => [b, b.quaternion.clone(), b.position.clone()]);   // (bind: no drive yet)
  const bind = measure(h, parts);
  const front = (b) => b <= 3 || b >= 33;                    // within 30 deg of the front (the cavity over her belly)
  const run = (on) => {
    rig.peplumOn = on;
    let lo = 99, rise = -99;
    for (let k = 0; k <= 13; k++) {
      pose(h, 'crouch_walk', 0.05 * k);
      if (!on) { rest.forEach(([b, q, p]) => { b.quaternion.copy(q); b.position.copy(p); }); h.object.updateMatrixWorld(true); }
      measure(h, parts).forEach((q, b) => {
        if (!q || !bind[b] || !front(b)) return;
        lo = Math.min(lo, q.so); rise = Math.max(rise, q.y - bind[b].y);
      });
    }
    rig.peplumOn = true;
    return { lo, rise };
  };
  const on = run(true), off = run(false);
  if (process.env.PEP_DEBUG) console.log('front: drive', on, 'no drive', off);
  assert.ok(on.rise <= 1.8, `the front hem lifts ${on.rise.toFixed(1)} cm off its rest height (a lid; r20 lifted it 2-5 cm)`);
  assert.ok(on.lo >= -0.5, `the skirt comes ${(-on.lo).toFixed(1)} cm out through the front hem`);
  // negative control: the peplum bones left at rest on the pelvis - the thighs push the skirt out through the jacket
  assert.ok(off.lo < -3, `with no drive the skirt should come through the front hem (${off.lo.toFixed(1)} cm)`);
});

test('aux peplum r21b: the skirt band hidden under the jacket moves with the jacket (its peplum bones), below the hem the skirt keeps its spokes', async () => {
  const h = await auxGuest();
  const { lod0, skAll: sk } = partsOf(h);
  const bones = lod0.skeleton.bones, SI = lod0.geometry.attributes.skinIndex, SW = lod0.geometry.attributes.skinWeight;
  const isP = bones.map((b) => /^skirt_\d\d_[pq]$/.test(b.name));
  const rig = h.skirtRig;
  h.object.updateMatrixWorld(true);
  const O = new THREE.Vector3(), ey = new THREE.Vector3(), v = new THREE.Vector3();
  rig.toWorld(new THREE.Vector3(0, 0, 0), O);
  rig.toWorld(new THREE.Vector3(0, 1, 0), ey).sub(O).normalize();
  const hem = Math.min(...measure(h, partsOf(h)).filter(Boolean).map((q) => q.y)) / 100;   // the jacket hem's lowest point
  let top = 0, topOnP = 0, below = 0, belowOnP = 0;
  for (const i of sk) {
    let wp = 0;
    for (let c = 0; c < 4; c++) if (isP[SI.getComponent(i, c)]) wp += SW.getComponent(i, c);
    const y = lod0.getVertexPosition(i, v).applyMatrix4(lod0.matrixWorld).sub(O).dot(ey);
    // (r22: the band copies the jacket's weights, whose blend from the pelvis still holds ~11 % at the band's top - with the
    // hem bones the four kept influences leave 0.89 there, r21 had 0.90; the band is on the jacket's bones, not the skirt's)
    if (y > hem + 0.02) { top++; if (wp >= 0.85) topOnP++; }
    else if (y < hem - 0.01) { below++; if (wp > 0.01) belowOnP++; }
  }
  assert.ok(top >= 8 && topOnP === top, `the band's top under the jacket on the peplum bones (${topOnP}/${top})`);
  assert.ok(below > 100 && belowOnP === 0, `below the hem the skirt keeps its own spokes (${belowOnP}/${below} on peplum bones)`);
});


test('aux peplum r22: through the crouch walk at game speed the front corner hangs as cloth - no projecting flat tip (negative control: the r21 rig)', async () => {
  const h = await auxGuest();
  const parts = partsOf(h);
  const P = h.skirtRig.P, keep = { ...P };
  const run = (over) => {
    Object.assign(P, over);
    let proj = -99; const rms = [];
    for (let k = 0; k <= 13; k++) {
      pose(h, 'crouch_walk', 0.05 * k);
      const m = frontTip(h, parts);
      proj = Math.max(proj, m.over); rms.push(m.rms);
    }
    for (const k of Object.keys(over)) { if (k in keep) P[k] = keep[k]; else delete P[k]; }
    rms.sort((a, b) => a - b);
    return { proj, rms: rms[rms.length >> 1] };
  };
  const on = run({});
  // the r21 rig the verifier saw: every plate riding its skirt spoke (the drive's check points lost - lam 1), no droop
  const r21 = run({ pepRideFrom: 1, pepRideTo: 2, pepDroop: 0 });
  // and r22 without the hem droop (the plates' drive alone)
  const noDroop = run({ pepDroop: 0 });
  if (process.env.PEP_DEBUG) console.log('front tip: r22', on, 'r21 rig', r21, 'no droop', noDroop);
  assert.ok(on.proj <= 1.5, `the front corner projects ${on.proj.toFixed(1)} cm past the skirt under it (a wing; the r21 rig: 2.5-4.6 cm)`);
  assert.ok(on.rms >= 3, `the cloth round the front corner is a flat plate (median ${on.rms.toFixed(1)} mm off a plane; a drape curls >= 3)`);
  assert.ok(r21.proj > 3 && r21.rms < 3, `negative control: the r21 rig must show the wing (projection ${r21.proj.toFixed(1)} cm, flatness ${r21.rms.toFixed(1)} mm)`);
  assert.ok(noDroop.proj > 1.5, `without the hem droop the corner should still project (${noDroop.proj.toFixed(1)} cm)`);
});
