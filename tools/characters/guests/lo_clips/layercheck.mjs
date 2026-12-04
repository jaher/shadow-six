#!/usr/bin/env node
// layercheck.mjs - r9 (verify-r4): garment layers never come through the layer over them, checked on the geometry the game
// draws. Each character is posed through the GAME runtime (src/art/humanoid-real.js, the skirt rig included), its LOD0 is
// skinned on the CPU (SkinnedMesh.getVertexPosition) and every vertex is named by the build's part map (<id>_parts.png,
// bake.part_map) at its UV. For each [outer, inner] pair, every inner vertex casts a horizontal ray out from the body's
// vertical axis (through the pelvis) and one back in towards it: an inner vertex whose inward ray meets an OUTWARD-facing
// face of the outer part before the axis lies outside that layer - it has come through it. The depth is that distance.
//   export CHROME=<chromium with WebGL>; node tools/characters/guests/lo_clips/layercheck.mjs <out.json> '<json>'
//   json: { chars:[{label, role, outfit?, parts:'<out dir>/<id>', pairs:[[outer, inner], ...]}],
//           clips:[[clip, samples]] (t over the whole clip) | poses:[[clip, t]], tolMm: 0.0 }
// Prints one line per character x clip (worst depth, how many samples / vertices came through, where) and a TOTAL.
import { writeFileSync, readFileSync } from 'node:fs';
import { startHarness } from '../../../../tests/harness.mjs';

const [outJson, json = '{}'] = process.argv.slice(2);
const A = JSON.parse(json);
for (const c of A.chars || []) {
  c.partsUrl = 'data:image/png;base64,' + readFileSync(`${c.parts}_parts.png`).toString('base64');
  c.legend = JSON.parse(readFileSync(`${c.parts}_parts.json`, 'utf8')).parts;
  delete c.parts;
}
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
  for (const c of A.chars) {
    // the part map, decoded once: id per texel
    const img = new Image(); img.src = c.partsUrl; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, img.width, img.height).data, S = img.width;
    const pal = Object.entries(c.legend).map(([k, v]) => ({ id: +k, name: v.name, rgb: v.rgb }));
    const idOf = (u, v) => {
      // glTF UV (v down) on an image saved by Blender (top row = v 1 in Blender = v 0 in glTF)
      const x = Math.min(S - 1, Math.max(0, Math.floor(u * S))), y = Math.min(S - 1, Math.max(0, Math.floor(v * S)));
      const i = (y * S + x) * 4;
      let best = 0, bd = 40;
      for (const e of pal) { const d = Math.abs(px[i] - e.rgb[0]) + Math.abs(px[i + 1] - e.rgb[1]) + Math.abs(px[i + 2] - e.rgb[2]); if (d < bd) { bd = d; best = e.id; } }
      return best;
    };
    const nameOf = Object.fromEntries(pal.map((e) => [e.id, e.name]));
    const m = HR.createRealHumanoid({ faction: 'player', role: c.role, outfit: c.outfit }); await m.ready; scene.add(m.root);
    m.setLOD(400);
    let lod0 = null;
    m.root.traverse((o) => { if (o.isSkinnedMesh && o.visible && (!lod0 || o.geometry.attributes.position.count > lod0.geometry.attributes.position.count)) lod0 = o; });
    const geo = lod0.geometry, P = geo.attributes.position, UV = geo.attributes.uv, idx = geo.index;
    const n = P.count, part = new Int32Array(n);
    for (let i = 0; i < n; i++) part[i] = idOf(UV.getX(i), UV.getY(i));
    const pid = (name) => +(pal.find((e) => e.name === name) || {}).id;
    const pairs = (c.pairs || []).map(([o, i, rx]) => ({ outer: o, inner: i, po: pid(o), pi: pid(i), rx: rx ? new RegExp(rx) : null }));
    // the outer part's height range at bind (mesh space, y up): an inner vertex above its top edge (less 3 cm) is not
    // under it at all (the slacks' waistband under the bodice and belt, a body vertex under the jacket)
    for (const pr of pairs) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) if (part[i] === pr.po) { const y = P.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
      pr.yTop = hi - (A.topMargin ?? 0.03);
    }
    // dominant bone per vertex (a pair can keep only the inner vertices of some bones: the legs under a skirt, not the hands)
    const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, bones = lod0.skeleton.bones;
    const domBone = new Array(n);
    for (let i = 0; i < n; i++) {
      let bi = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } }
      domBone[i] = bones[bi] ? bones[bi].name : '';
    }
    // triangles of each outer part (by majority vertex part)
    const tris = {};
    for (const pr of pairs) if (!tris[pr.po]) {
      const L = [];
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b = idx.getX(t + 1), d = idx.getX(t + 2);
        const k = (part[a] === pr.po) + (part[b] === pr.po) + (part[d] === pr.po);
        if (k >= 2) L.push(a, b, d);
      }
      tris[pr.po] = Int32Array.from(L);
    }
    const W = new Float32Array(n * 3), v3 = new THREE.Vector3();
    const posed = () => {
      m.root.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) { lod0.getVertexPosition(i, v3); v3.applyMatrix4(lod0.matrixWorld); W[i * 3] = v3.x; W[i * 3 + 1] = v3.y; W[i * 3 + 2] = v3.z; }
    };
    // Moller-Trumbore, returns [t, facing] of the nearest hit within maxT (facing = dot(face normal, dir))
    const ray = (ox, oy, oz, dx, dy, dz, T, maxT) => {
      let best = maxT, facing = 0, hit = false;
      for (let k = 0; k < T.length; k += 3) {
        const a = T[k] * 3, b = T[k + 1] * 3, d = T[k + 2] * 3;
        const e1x = W[b] - W[a], e1y = W[b + 1] - W[a + 1], e1z = W[b + 2] - W[a + 2];
        const e2x = W[d] - W[a], e2y = W[d + 1] - W[a + 1], e2z = W[d + 2] - W[a + 2];
        const px_ = dy * e2z - dz * e2y, py_ = dz * e2x - dx * e2z, pz_ = dx * e2y - dy * e2x;
        const det = e1x * px_ + e1y * py_ + e1z * pz_;
        if (Math.abs(det) < 1e-12) continue;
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
    const pel = m.getSocket('pelvis');
    let shotsLeft = A.shot ? (A.shot.max ?? 6) : 0;
    let R = null, tex = null;
    const shoot = (flagged, pw) => {
      const sz = A.shot.size || 700, ppm = A.shot.ppm || 1100;
      if (!R) {
        const canvas = document.createElement('canvas'); canvas.width = sz; canvas.height = sz;
        R = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true }); R.setPixelRatio(1); R.setSize(sz, sz, false);
        tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.NoColorSpace;
      }
      const shots = [];
      for (const yaw of A.shot.yaws || [0, 90, 180, 270]) {
        const sc = new THREE.Scene(); sc.background = new THREE.Color(0x000000);
        sc.overrideMaterial = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false });
        sc.add(m.root);
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(flagged, 3));
        const pts = new THREE.Points(g2, new THREE.PointsMaterial({ color: 0xff0000, size: 5, sizeAttenuation: false, depthTest: false }));
        pts.renderOrder = 9; pts.material.toneMapped = false;
        const cam = new THREE.OrthographicCamera(-sz / 2 / ppm, sz / 2 / ppm, sz / 2 / ppm, -sz / 2 / ppm, 0.1, 20);
        const a = yaw * Math.PI / 180;
        cam.position.set(pw.x + Math.sin(a) * 5, pw.y + (A.shot.dy ?? -0.15) + 0.4, pw.z + Math.cos(a) * 5); cam.lookAt(pw.x, pw.y + (A.shot.dy ?? -0.15), pw.z);
        const holder = new THREE.Scene(); holder.add(pts);
        R.autoClear = true; R.render(sc, cam); R.autoClear = false; R.render(holder, cam); R.autoClear = true;
        shots.push(R.domElement.toDataURL('image/png'));
        sc.remove(m.root); scene.add(m.root); g2.dispose(); pts.material.dispose(); sc.overrideMaterial.dispose();
      }
      return shots;
    };
    const samples = [];
    for (const [clip, ns] of (A.clips || []).length ? A.clips : (A.poses || []).map(([cl, t]) => [cl, [t]])) {
      m.setAnim(clip, { loop: !/^(die|throw_stone|smalltalk)$/.test(clip), fade: 0 }); m.update(0.0001);
      const inn = m.inner, dur = (inn && inn.animClip && inn.clip(inn.animClip)?.duration) || 1.0;
      const ts = Array.isArray(ns) ? ns : Array.from({ length: ns }, (_, k) => (k + 0.5) * dur / ns);
      let tPrev = 0;
      m.setAnim(clip, { loop: !/^(die|throw_stone|smalltalk)$/.test(clip), fade: 0 }); m.update(0.0001);
      for (const t of ts) {
        m.update(Math.max(0, t - tPrev)); tPrev = t;
        posed();
        const pw = pel.getWorldPosition(new THREE.Vector3());
        const rec = { clip: `${clip}`, t: +t.toFixed(3), dur: +dur.toFixed(3), pairs: [] };
        const flagged = [];
        for (const pr of pairs) {
          const T = tris[pr.po];
          let cnt = 0, worst = 0, at = null;
          for (let i = 0; i < n; i++) {
            if (part[i] !== pr.pi || (pr.rx && !pr.rx.test(domBone[i])) || P.getY(i) > pr.yTop) continue;
            const x = W[i * 3], y = W[i * 3 + 1], z = W[i * 3 + 2];
            let dx = x - pw.x, dz = z - pw.z; const r = Math.hypot(dx, dz);
            if (r < 1e-4) continue;
            dx /= r; dz /= r;
            // facing = dot(face normal, ray direction): the inward ray meets the OUTSIDE of an outward-facing sheet with
            // facing < 0; the outward ray meets the inside of a sheet over the vertex with facing > 0
            const hin = ray(x, y, z, -dx, 0, -dz, T, r);
            if (!hin || hin[1] >= -0.05) continue;         // no outward-facing sheet between it and the axis: it is inside
            const hout = ray(x, y, z, dx, 0, dz, T, 0.25);
            if (hout && hout[1] > 0.05) continue;          // still under another sheet of the outer part (a fold over it)
            const d = hin[0] * 1000;
            if (d <= (A.tolMm ?? 0)) continue;
            cnt++; flagged.push(x, y, z);
            if (d > worst) { worst = d; at = { y: +(y - pw.y).toFixed(3), ang: Math.round(Math.atan2(dx, dz) * 180 / Math.PI) }; }
          }
          rec.pairs.push({ outer: pr.outer, inner: pr.inner, n: cnt, worstMm: +worst.toFixed(1), at });
        }
        if (A.shot && flagged.length && shotsLeft-- > 0) rec.png = shoot(flagged, pw);
        samples.push(rec);
      }
    }
    out.push({ char: c.label, samples, partCounts: Object.fromEntries(pairs.flatMap((p) => [[p.outer, part.filter((q) => q === p.po).length], [p.inner, part.filter((q) => q === p.pi).length]])) });
    m.root.removeFromParent(); m.dispose?.();
  }
  return out;
}, { A });
let total = 0;
for (const c of res) for (const s of c.samples) if (s.png) {
  s.png = s.png.map((d, k) => { const f = outJson.replace(/\.json$/, '') + `_${c.char}_${s.clip}_${String(s.t).replace('.', 'p')}_${k}.png`; writeFileSync(f, Buffer.from(d.split(',')[1], 'base64')); return f; });
}
for (const c of res) {
  console.log(`${c.char}: part verts ${JSON.stringify(c.partCounts)}`);
  const byClip = {};
  for (const s of c.samples) for (const p of s.pairs) {
    const k = `${s.clip} ${p.outer}>${p.inner}`;
    const b = byClip[k] || (byClip[k] = { n: 0, bad: 0, worst: 0, at: null, t: null });
    b.n++; if (p.n) { b.bad++; total++; } if (p.worstMm > b.worst) { b.worst = p.worstMm; b.at = p.at; b.t = s.t; }
  }
  for (const [k, b] of Object.entries(byClip)) console.log(`  ${k.padEnd(48)} samples ${String(b.n).padStart(3)}  through ${String(b.bad).padStart(3)}  worst ${b.worst.toFixed(1).padStart(6)} mm${b.at ? ` at t ${b.t} y ${b.at.y} ang ${b.at.ang}` : ''}`);
}
console.log('TOTAL samples with a layer through:', total);
writeFileSync(outJson, JSON.stringify(res, null, 1));
await h.close?.();
process.exit(0);
