#!/usr/bin/env node
// limbclear.mjs - r17 (verify-r11 #1 / #1b, BLOCKING: in the idle - the most-seen pose - Lark's raised forearm ran inside
// her bust and jacket, only the fist poking out of the chest; Tonino's hanging forearm passed through his rope belt and
// cigarette packs). A forearm or hand inside the body, or a piece of the body / kit inside the forearm, checked on the
// geometry the game draws: each character posed through the GAME runtime (src/art/humanoid-real.js), its LOD0 skinned on
// the CPU (SkinnedMesh.getVertexPosition), every vertex named by its dominant bone.
//   LIMB  = lowerarm_* + hand_* + the fingers of that side (the forearm and the hand)
//   BODY  = every other vertex except the same side's upper arm (the torso, the clothes and the kit on it, the legs, the
//           other arm)
// A vertex P of one set is INSIDE the other when the ray from P straight away from that set's axis (BODY: the spine
// polyline pelvis..neck, the thighs; LIMB: the forearm bone, then the hand) meets the other set's surface from behind
// first (its face normal along the ray): P lies under that surface. The depth is that distance. Contact (<= tolMm) is
// allowed - a hand resting on cloth.
//   export CHROME=<chromium with WebGL>; node tools/characters/guests/lo_clips/limbclear.mjs <out.json> '<json>'
//   json: { chars:[{label, role, outfit?}], clips:[[clip, samples]] | poses:[[clip, t]], tolMm: 2.0, sides:['l','r'] }
// Prints one line per character x clip x side (vertices inside, worst depth, where) and a TOTAL of samples with any.
import { writeFileSync } from 'node:fs';
import { startHarness } from '../../../../tests/harness.mjs';

const [outJson, json = '{}'] = process.argv.slice(2);
const A = JSON.parse(json);
const h = await startHarness({ headless: true, viewport: { width: 400, height: 300 } });
const page = await h.newPage({ width: 400, height: 300 });
page.on('console', (m) => { const t = m.text(); if (/error/i.test(m.type())) console.log('[page]', t.slice(0, 300)); });
await page.goto(`${h.url}/tools/characters/guests/lo_clips/review.html`);
await page.waitForFunction(() => window.__ready);
const res = await page.evaluate(async ({ A }) => {
  const THREE = await import('three');
  const HR = await import('/src/art/humanoid-real.js');
  await HR.loadCharacterLibrary();
  const scene = new THREE.Scene();
  const out = [];
  const tol = (A.tolMm ?? 2.0) / 1000;
  for (const c of A.chars) {
    const m = HR.createRealHumanoid({ faction: 'player', role: c.role, outfit: c.outfit }); await m.ready; scene.add(m.root);
    m.setLOD(400);
    let lod0 = null;
    m.root.traverse((o) => { if (o.isSkinnedMesh && o.visible && (!lod0 || o.geometry.attributes.position.count > lod0.geometry.attributes.position.count)) lod0 = o; });
    const geo = lod0.geometry, idx = geo.index, n = geo.attributes.position.count;
    const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, bones = lod0.skeleton.bones;
    const dom = new Array(n);
    for (let i = 0; i < n; i++) {
      let bi = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } }
      dom[i] = bones[bi] ? bones[bi].name : '';
    }
    const W = new Float32Array(n * 3), v3 = new THREE.Vector3();
    const posed = () => {
      m.root.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) { lod0.getVertexPosition(i, v3); v3.applyMatrix4(lod0.matrixWorld); W[i * 3] = v3.x; W[i * 3 + 1] = v3.y; W[i * 3 + 2] = v3.z; }
    };
    const bonePos = (name) => { const b = bones.find((x) => x.name === name); return b ? b.getWorldPosition(new THREE.Vector3()) : null; };
    // nearest point on a polyline
    const nearestOn = (pts, x, y, z) => {
      let best = null, bd = Infinity;
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], b = pts[k + 1];
        const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, L2 = abx * abx + aby * aby + abz * abz || 1e-9;
        let t = ((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / L2; t = Math.max(0, Math.min(1, t));
        const px = a.x + abx * t, py = a.y + aby * t, pz = a.z + abz * t;
        const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
        if (d < bd) { bd = d; best = [px, py, pz]; }
      }
      return best;
    };
    // nearest hit of a ray among triangles T (indices into W): [t, facing] (facing = dot(face normal, dir))
    const ray = (ox, oy, oz, dx, dy, dz, T, maxT) => {
      let best = maxT, facing = 0, hit = false;
      for (let k = 0; k < T.length; k += 3) {
        const a = T[k] * 3, b = T[k + 1] * 3, d = T[k + 2] * 3;
        const e1x = W[b] - W[a], e1y = W[b + 1] - W[a + 1], e1z = W[b + 2] - W[a + 2];
        const e2x = W[d] - W[a], e2y = W[d + 1] - W[a + 1], e2z = W[d + 2] - W[a + 2];
        const px_ = dy * e2z - dz * e2y, py_ = dz * e2x - dx * e2z, pz_ = dx * e2y - dy * e2x;
        const det = e1x * px_ + e1y * py_ + e1z * pz_;
        if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det, tx = ox - W[a], ty = oy - W[a + 1], tz = oz - W[a + 2];
        const u = (tx * px_ + ty * py_ + tz * pz_) * inv; if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-6 && t < best) {
          best = t; hit = true;
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
          facing = (nx * dx + ny * dy + nz * dz) / (Math.hypot(nx, ny, nz) || 1);
        }
      }
      return hit ? [best, facing] : null;
    };
    const samples = [];
    const sides = A.sides || ['l', 'r'];
    const isLimb = (s) => (b) => new RegExp(`^(lowerarm_${s}|hand_${s}|(thumb|index|middle|ring|pinky)_\\d+_${s})$`).test(b);
    const isUpper = (s) => (b) => b === `upperarm_${s}`;
    const list = (A.clips || []).length ? A.clips : (A.poses || []).map(([cl, t]) => [cl, [t]]);
    for (const [clip, ns] of list) {
      const loop = !/^(die|throw_stone|smalltalk|throw)$/.test(clip);
      m.setAnim(clip, { loop, fade: 0 }); m.update(0.0001);
      const inn = m.inner, dur = (inn && inn.animClip && inn.clip(inn.animClip)?.duration) || 1.0;
      const ts = Array.isArray(ns) ? ns : Array.from({ length: ns }, (_, k) => (k + 0.5) * dur / ns);
      let tPrev = 0;
      m.setAnim(clip, { loop, fade: 0 }); m.update(0.0001);
      for (const t of ts) {
        m.update(Math.max(0, t - tPrev)); tPrev = t;
        posed();
        const spine = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01'].map(bonePos).filter(Boolean);
        const rec = { clip, t: +t.toFixed(3), dur: +dur.toFixed(3), sides: {} };
        for (const s of sides) {
          const limb = isLimb(s), upper = isUpper(s);
          const L = [], B = [];
          for (let i = 0; i < n; i++) { if (limb(dom[i])) L.push(i); else if (!upper(dom[i])) B.push(i); }
          const Ls = new Set(L);
          // the limb's box, grown 6 cm: only body triangles there can meet it
          let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          for (const i of L) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], W[i * 3 + a]); hi[a] = Math.max(hi[a], W[i * 3 + a]); }
          lo = lo.map((x) => x - 0.06); hi = hi.map((x) => x + 0.06);
          const inBox = (i) => W[i * 3] >= lo[0] && W[i * 3] <= hi[0] && W[i * 3 + 1] >= lo[1] && W[i * 3 + 1] <= hi[1] && W[i * 3 + 2] >= lo[2] && W[i * 3 + 2] <= hi[2];
          const TL = [], TB = [];
          for (let k = 0; k < idx.count; k += 3) {
            const a = idx.getX(k), b = idx.getX(k + 1), d = idx.getX(k + 2);
            const nl = Ls.has(a) + Ls.has(b) + Ls.has(d);
            if (nl >= 2) TL.push(a, b, d);
            else if (nl === 0 && !upper(dom[a]) && !upper(dom[b]) && !upper(dom[d]) && (inBox(a) || inBox(b) || inBox(d))) TB.push(a, b, d);
          }
          const TLa = Int32Array.from(TL), TBa = Int32Array.from(TB);
          // the limb's axis: elbow -> wrist -> middle knuckle
          const ax = [bonePos(`lowerarm_${s}`), bonePos(`hand_${s}`), bonePos(`middle_01_${s}`) || bonePos(`hand_${s}`)].filter(Boolean);
          const thighs = [['thigh_l', 'calf_l'], ['thigh_r', 'calf_r']].map((p) => p.map(bonePos));
          let nIn = 0, worst = 0, at = null, nOut = 0, worstOut = 0, atOut = null;
          // 1. limb vertices inside the body: away from the spine (or the nearer thigh, if nearer)
          for (const i of L) {
            const x = W[i * 3], y = W[i * 3 + 1], z = W[i * 3 + 2];
            let q = nearestOn(spine, x, y, z), qd = (x - q[0]) ** 2 + (y - q[1]) ** 2 + (z - q[2]) ** 2;
            for (const th of thighs) { if (!th[0] || !th[1]) continue; const q2 = nearestOn(th, x, y, z), d2 = (x - q2[0]) ** 2 + (y - q2[1]) ** 2 + (z - q2[2]) ** 2; if (d2 < qd) { q = q2; qd = d2; } }
            let dx = x - q[0], dy = y - q[1], dz = z - q[2]; const r = Math.hypot(dx, dy, dz); if (r < 1e-4) continue;
            dx /= r; dy /= r; dz /= r;
            const hit = ray(x, y, z, dx, dy, dz, TBa, 0.12);
            if (!hit || hit[1] <= 0.1) continue;           // first body surface outward seen from outside, or none: clear
            if (hit[0] <= tol) continue;
            nIn++;
            if (hit[0] > worst) { worst = hit[0]; at = { bone: dom[i], p: [x, y, z].map((v) => +v.toFixed(3)) }; }
          }
          // 2. body / kit vertices inside the limb: away from the limb's axis
          for (const i of B) {
            if (!inBox(i)) continue;
            const x = W[i * 3], y = W[i * 3 + 1], z = W[i * 3 + 2];
            const q = nearestOn(ax, x, y, z);
            let dx = x - q[0], dy = y - q[1], dz = z - q[2]; const r = Math.hypot(dx, dy, dz);
            if (r < 1e-4 || r > 0.07) continue;
            dx /= r; dy /= r; dz /= r;
            const hit = ray(x, y, z, dx, dy, dz, TLa, 0.08);
            if (!hit || hit[1] <= 0.1) continue;
            if (hit[0] <= tol) continue;
            nOut++;
            if (hit[0] > worstOut) { worstOut = hit[0]; atOut = { bone: dom[i], p: [x, y, z].map((v) => +v.toFixed(3)) }; }
          }
          rec.sides[s] = { limbIn: nIn, limbWorstMm: +(worst * 1000).toFixed(1), limbAt: at, bodyIn: nOut, bodyWorstMm: +(worstOut * 1000).toFixed(1), bodyAt: atOut };
        }
        samples.push(rec);
      }
    }
    out.push({ char: c.label, samples });
    m.root.removeFromParent(); m.dispose?.();
  }
  return out;
}, { A });
let total = 0;
for (const c of res) {
  const by = {};
  for (const s of c.samples) for (const [side, r] of Object.entries(s.sides)) {
    const k = `${s.clip} ${side}`;
    const b = by[k] || (by[k] = { n: 0, bad: 0, wl: 0, wb: 0, tl: null, tb: null, al: null, ab: null });
    b.n++;
    if (r.limbIn || r.bodyIn) { b.bad++; total++; }
    if (r.limbWorstMm > b.wl) { b.wl = r.limbWorstMm; b.tl = s.t; b.al = r.limbAt; }
    if (r.bodyWorstMm > b.wb) { b.wb = r.bodyWorstMm; b.tb = s.t; b.ab = r.bodyAt; }
  }
  for (const [k, b] of Object.entries(by)) {
    console.log(`${c.char.padEnd(7)} ${k.padEnd(22)} samples ${String(b.n).padStart(3)}  bad ${String(b.bad).padStart(3)}  limb-in ${b.wl.toFixed(1).padStart(5)} mm${b.al ? ` (t ${b.tl} ${b.al.bone})` : ''}  body-in ${b.wb.toFixed(1).padStart(5)} mm${b.ab ? ` (t ${b.tb} ${b.ab.bone} ${b.ab.p})` : ''}`);
  }
}
console.log('TOTAL samples with a limb clip:', total);
writeFileSync(outJson, JSON.stringify(res, null, 1));
await h.close?.();
