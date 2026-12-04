#!/usr/bin/env node
// zfight.mjs - z-fighting check for characters through the GAME runtime (src/art/humanoid-real.js), at the game camera
// (orthographic, pitch 40°, near 1 / far 700 like engine/camera.js, 24-bit depth) and at close / portrait zooms.
// Per character × pose × view × yaw, three renders of the same frame:
//   A  the camera at its distance
//   B  the camera dollied along its own view axis (orthographic: the projection is identical, only the depth values
//      the rasteriser compares change). Any pixel that differs between A and B was decided by depth precision: that is
//      z-fighting by definition. The count must be 0.
//   C  a sub-degree camera jitter (yaw +0.35°, pitch +0.2° at up to 2.6 px/mm, scaled down above that so nothing in
//      the frame slides more than ~1.5 px). Static surfaces move by a fraction of a pixel; a pixel that flips by a lot
//      inside a flat region (no edge and no background in either image) is flicker. Reported as a count + heat map.
// And D, a depth-peel gap map (tight near/far): per pixel the distance from the visible surface to the next FRONT-facing
// surface behind it (A.peelSide = 'double' counts back faces too: the far side of a thin closed band always lies within
// a hair of its top at the edge, which is not a second layer). Visible pixels with a gap under `gapMm` are layers lying
// (nearly) on each other: z-fight candidates on a lower-precision depth buffer even when A/B is clean. The alpha cards
// (brows) are left out of D (alpha-tested).
// Each count comes with `dense` (pixels with >= 8 flagged in their 5x5: patches, not the 1 px contact lines where two
// surfaces meet) and, for D, `area` (>= 30 in the 9x9). Every new instance's programs are linked before the first grab.
//   export CHROME=<chromium with WebGL>; node tools/characters/guests/lo_clips/zfight.mjs <outPrefix> '<json>'
//   json: { chars:[{label, role|id}], poses:[[clip, t]], views:['z1','z2','close','head','lod1','lod2'],
//           yaws:[15,105,195,285], headYaws:[0,90,180,270], gapMm:0.3, heat:true, keepFrames:false }
//   views: z1 / z2 = the game's zoom 1 / 2 (40 / 80 px/m, LOD by px/m like the game), close = 260 px/m, head = 1.8 px/mm
//   at the head, lod1 / lod2 = the decimated LODs seen at 260 px/m. Writes <prefix>_<case>_heat{AB,C,D}.png and
//   <prefix>_summary.json; the console line per case: A/B n (dense), jitter n (dense), gap n (dense/area).
import { writeFileSync, readFileSync } from 'node:fs';
import { startHarness } from '../../../../tests/harness.mjs';

const [outPrefix, json = '{}'] = process.argv.slice(2);
const A = JSON.parse(json);
// r9: chars[].parts = '<build out dir>/<id>' -> <id>_parts.png / _parts.json from the build (bake.part_map): every pixel's
// part is named on the visible surface (P1, back faces flagged) and on the next front face behind it (P2), so a gap
// patch or a shard reads as "outfit_coat_details over outfit_coatskirt" instead of a cyan blot
for (const c of A.chars || []) if (c.parts) {
  c.partsUrl = 'data:image/png;base64,' + readFileSync(`${c.parts}_parts.png`).toString('base64');
  c.partsLegend = JSON.parse(readFileSync(`${c.parts}_parts.json`, 'utf8')).parts;
  delete c.parts;
}
const W = A.W || 900, H = A.H || 700;
const h = await startHarness({ headless: true, viewport: { width: W, height: H } });
const page = await h.newPage({ width: W, height: H });
page.on('console', (m) => { const t = m.text(); if (/error|warn/i.test(m.type()) && !/GPU stall/.test(t)) console.log('[page]', t.slice(0, 300)); });
await page.goto(`${h.url}/tools/characters/guests/lo_clips/review.html`);
await page.waitForFunction(() => window.__ready);
const res = await page.evaluate(async ({ A, W, H }) => {
  const THREE = await import('three');
  const HR = await import('/src/art/humanoid-real.js');
  await HR.loadCharacterLibrary();
  const canvas = document.getElementById('c');
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(W, H, false);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8a8f94);
  try { const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'); const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45; } catch { /* no env map */ }
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.6); sun.position.set(-4, 8, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfd8e6, 0x5a5040, 0.55));
  // the frame is rendered off screen into a 24-bit depth + stencil target like the game's composer (renderer.js)
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 0 });
  rt.depthTexture = new THREE.DepthTexture(W, H); rt.depthTexture.format = THREE.DepthStencilFormat; rt.depthTexture.type = THREE.UnsignedInt248Type;
  const px = new Uint8Array(W * H * 4);
  const grab = (cam) => { r.setRenderTarget(rt); r.render(scene, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); return px.slice(); };
  // depth peel (D): first-surface depth, then the nearest surface strictly behind it; RGBA-packed depth in 8-bit targets
  const dA = new THREE.WebGLRenderTarget(W, H), dB = new THREE.WebGLRenderTarget(W, H);
  // front faces only by default: the far side of a closed cloth band (its underside, 0.3 mm from its top at the thin
  // edge) is not a second layer; set A.peelSide = 'double' to count back faces too
  const peelSide = A.peelSide === 'double' ? THREE.DoubleSide : THREE.FrontSide;
  const first = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: peelSide });
  const peel = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: peelSide });
  const U = { tFirst: { value: dA.texture }, res: { value: new THREE.Vector2(W, H) }, eps: { value: 0 } };
  peel.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.fragmentShader = 'uniform sampler2D tFirst; uniform vec2 res; uniform float eps;\n' + s.fragmentShader.replace('void main() {',
      'void main() {\n  float dFirst = unpackRGBAToDepth(texture2D(tFirst, gl_FragCoord.xy / res));\n  if (gl_FragCoord.z <= dFirst + eps) discard;');
  };
  peel.customProgramCacheKey = () => 'zfight-peel';
  const dpx1 = new Uint8Array(W * H * 4), dpx2 = new Uint8Array(W * H * 4);
  // r9 part passes: unlit part map (nearest, linear data), alpha = 1 front face / 0.5 back face; the peel variant drops
  // everything at or in front of the first front face (the same rule as the D peel)
  const partTex = {}, partPal = {};
  for (const c of A.chars) if (c.partsUrl) {
    const tex = await new THREE.TextureLoader().loadAsync(c.partsUrl);
    tex.flipY = false; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
    partTex[c.label] = tex;
    partPal[c.label] = Object.entries(c.partsLegend).map(([k, v]) => ({ id: +k, name: v.name, rgb: v.rgb }));
  }
  const partMat = (tex, side, peelIt) => {
    const mt = new THREE.MeshBasicMaterial({ map: tex, side, toneMapped: false });
    mt.onBeforeCompile = (s) => {
      if (peelIt) {
        Object.assign(s.uniforms, U);
        s.fragmentShader = '#include <packing>\nuniform sampler2D tFirst; uniform vec2 res; uniform float eps;\n' + s.fragmentShader.replace('void main() {',
          'void main() {\n  float dFirst = unpackRGBAToDepth(texture2D(tFirst, gl_FragCoord.xy / res));\n  if (gl_FragCoord.z <= dFirst + eps) discard;');
      }
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.a = gl_FrontFacing ? 1.0 : 0.5;');
    };
    mt.customProgramCacheKey = () => `zfight-part-${side}-${peelIt ? 1 : 0}`;
    return mt;
  };
  const pRT = new THREE.WebGLRenderTarget(W, H);
  const ppx1 = new Uint8Array(W * H * 4), ppxF = new Uint8Array(W * H * 4), ppx2 = new Uint8Array(W * H * 4);
  const decode = (pal, b, i) => {
    if (b[i + 3] === 0) return 0;
    let best = 0, bd = 40;
    for (const e of pal) { const d = Math.abs(b[i] - e.rgb[0]) + Math.abs(b[i + 1] - e.rgb[1]) + Math.abs(b[i + 2] - e.rgb[2]); if (d < bd) { bd = d; best = e.id; } }
    return best;
  };
  const unpack = (b, i) => b[i] / 256 + b[i + 1] / 65536 + b[i + 2] / 16777216 + b[i + 3] / 255 / 16777216;   // three r186 packDepthToRGBA: R most significant
  const made = [];
  const clear = () => { for (const m of made.splice(0)) { m.root.removeFromParent(); m.dispose?.(); } };
  const mk = async (c, clip, t, ppm) => {
    const m = HR.createRealHumanoid({ faction: 'player', role: c.role, outfit: c.outfit, ...(c.id ? { id: c.id } : {}) }); await m.ready; scene.add(m.root); made.push(m);
    m.setLOD(ppm);
    m.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    m.setAnim(clip, { loop: !/^(die|throw_stone|smalltalk)$/.test(clip), fade: 0 }); m.update(0.0001); m.update(t);
    return m;
  };
  const VIEWS = {   // px per metre (the game: 40 × zoom), camera pitch, aim height; LOD follows ppm like the game
    z1: { ppm: 40, pitch: 40, aim: 0.9 }, z2: { ppm: 80, pitch: 40, aim: 0.9 }, close: { ppm: 260, pitch: 40, aim: 1.0 },
    head: { ppm: 1800, pitch: 8, aim: 'head', lodPx: 400 },
    // the decimated LODs seen up close (the game shows LOD1 at zoom 1 and LOD2 at zoom 0.5, at 2-4 px per cm; here
    // the same meshes at 2.6 px per mm, so interpenetrating layers and coplanar patches show as areas)
    lod1: { ppm: 260, pitch: 40, aim: 1.0, lodPx: 40 }, lod2: { ppm: 260, pitch: 40, aim: 1.0, lodPx: 20 },
    // r9 (the verify-r4 sweep): close crops at ~1.15 px/mm, near-level camera, aimed at the chest (spine_03), the hips
    // (pelvis) and the hem (12 cm above the knees); LOD0
    chest: { ppm: 1150, pitch: 8, aim: 'spine_03', lodPx: 400 }, hip: { ppm: 1150, pitch: 8, aim: 'pelvis', lodPx: 400 },
    hem: { ppm: 1150, pitch: 8, aim: 'hem', lodPx: 400 },
    // r11: lying poses (the deaths, the crawl) seen from above at ~0.6 px/mm, aimed at the hips
    down: { ppm: 600, pitch: 55, aim: 'pelvis', lodPx: 400 },
    // r22: the shoes at ~1.6 px/mm from just above the ground (the welt, the waist, the heel breast, the seams), aimed
    // between the feet 4 cm up
    feet: { ppm: 1600, pitch: 6, aim: 'feet', lodPx: 400 },
  };
  const camAt = (v, yawDeg, pitchDeg, aim, dist, near, far) => {
    const cam = new THREE.OrthographicCamera(-W / 2 / v.ppm, W / 2 / v.ppm, H / 2 / v.ppm, -H / 2 / v.ppm, near, far);
    const yw = THREE.MathUtils.degToRad(yawDeg), pt = THREE.MathUtils.degToRad(pitchDeg);
    const dir = new THREE.Vector3(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt));
    cam.position.copy(aim).addScaledVector(dir, dist); cam.up.set(0, 1, 0); cam.lookAt(aim); cam.updateMatrixWorld(true);
    return cam;
  };
  const out = [];
  const heat = (base, mask, color) => {   // base image dimmed, flagged pixels painted (flipped vertically: GL rows)
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const im = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4, f = mask[(H - 1 - y) * W + x];
      if (f) { im.data[o] = color[0]; im.data[o + 1] = color[1]; im.data[o + 2] = color[2]; }
      else { im.data[o] = base[i] * 0.55; im.data[o + 1] = base[i + 1] * 0.55; im.data[o + 2] = base[i + 2] * 0.55; }
      im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c.toDataURL('image/png');
  };
  const isBg = (b, i) => Math.abs(b[i] - b[0]) + Math.abs(b[i + 1] - b[1]) + Math.abs(b[i + 2] - b[2]) < 3;
  for (const c of A.chars) for (const [clip, t] of A.poses || [['idle', 0.4]]) for (const vn of A.views || ['z1', 'z2', 'close', 'head']) {
    const v = VIEWS[vn];
    clear(); const m = await mk(c, clip, t, v.lodPx ?? v.ppm);
    m.root.updateMatrixWorld(true);
    const wp = (n) => m.getSocket(n).getWorldPosition(new THREE.Vector3());
    const aim = v.aim === 'head' ? wp('Head').add(new THREE.Vector3(0, 0.06, 0))
      : v.aim === 'hem' ? wp('calf_l').add(wp('calf_r')).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.12, 0))
      : v.aim === 'feet' ? ((p) => p.set(p.x, 0.04, p.z))(wp('foot_l').add(wp('foot_r')).multiplyScalar(0.5))
      : typeof v.aim === 'string' ? wp(v.aim) : new THREE.Vector3(0, v.aim, 0);
    for (const yaw of (vn === 'head' ? (A.headYaws || [0, 45, 90, 135, 180, 270]) : (A.yaws || [15, 105, 195, 285]))) {
      const camA = camAt(v, yaw, v.pitch, aim, 150, 1, 700);
      if (r.compileAsync) await r.compileAsync(scene, camA);
      // every visible mesh's program linked before the first grab (a new skinned instance can skip a frame or two)
      for (let k = 0; k < 30; k++) {
        let ok = true;
        scene.traverseVisible((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) { const pg = r.properties.get(mt).currentProgram; if (!pg || (pg.isReady && !pg.isReady())) ok = false; } });
        grab(camA); if (ok && k >= 1) break;
        await new Promise((res) => setTimeout(res, 100));
      }
      grab(camA); await new Promise((res) => setTimeout(res, 30));
      const a = grab(camA);
      const b = grab(camAt(v, yaw, v.pitch, aim, 187.7, 38.7, 737.7));          // same projection, other depth values
      // sub-degree jitter, scaled so nothing in the frame moves more than ~1.5 px (at the head view's 1.8 px/mm a
      // 0.35 deg turn slid the arms at the frame edge by 5-7 px: flat cloth next to a patch read as 'flicker')
      const jk = Math.min(1, 260 / v.ppm);
      const cc = grab(camAt(v, yaw + 0.35 * jk, v.pitch + 0.2 * jk, aim, 150, 1, 700));
      let nAB = 0, nC = 0, fig = 0;
      const mAB = new Uint8Array(W * H), mC = new Uint8Array(W * H);
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        if (!isBg(a, i)) fig++;
        const dab = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        if (dab > 6) { mAB[p] = 1; nAB++; }
      }
      // C: a big change in a pixel whose 3x3 neighbourhood is flat in BOTH images (no edge, no texture step) and holds
      // no background in either (a silhouette moving under the jitter is not flicker)
      const flat = (img, x, y) => {
        let lo = 765, hi = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = ((y + dy) * W + (x + dx)) * 4, s = img[j] + img[j + 1] + img[j + 2];
          if (isBg(img, j)) return false;
          if (s < lo) lo = s; if (s > hi) hi = s;
        }
        return hi - lo < 60;
      };
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = (y * W + x) * 4;
        if (isBg(a, i)) continue;
        const d = Math.abs(a[i] - cc[i]) + Math.abs(a[i + 1] - cc[i + 1]) + Math.abs(a[i + 2] - cc[i + 2]);
        if (d > 90 && flat(a, x, y) && flat(cc, x, y)) { mC[y * W + x] = 1; nC++; }
      }
      // D: depth peel with a tight depth range round the figure (sub-micron steps), gap in mm per visible pixel
      const camD = camAt(v, yaw, v.pitch, aim, 150, 147, 153);
      const alpha = []; m.root.traverse((o) => { if (o.isMesh && (o.material?.alphaTest > 0 || o.material?.transparent) && o.visible) { alpha.push(o); o.visible = false; } });
      const bgS = scene.background; scene.background = null;
      r.setClearColor(0xffffff, 1);
      scene.overrideMaterial = first; r.setRenderTarget(dA); r.clear(); r.render(scene, camD); r.readRenderTargetPixels(dA, 0, 0, W, H, dpx1);
      U.eps.value = 2e-6;   // 6 m range: 0.012 mm, so a surface's own depth never peels itself
      scene.overrideMaterial = peel; r.setRenderTarget(dB); r.clear(); r.render(scene, camD); r.readRenderTargetPixels(dB, 0, 0, W, H, dpx2);
      scene.overrideMaterial = null; r.setRenderTarget(null); scene.background = bgS;
      let partsOn = false;
      if (partTex[c.label]) {
        // P1: the visible surface's part (both sides, back faces flagged); PF: the first FRONT face (the D peel's first
        // surface); P2: the next front face behind it
        const t = partTex[c.label], bgP = scene.background; scene.background = null;
        r.setClearColor(0x000000, 0);
        for (const [mat, buf] of [[partMat(t, THREE.DoubleSide, false), ppx1], [partMat(t, THREE.FrontSide, false), ppxF], [partMat(t, THREE.FrontSide, true), ppx2]]) {
          scene.overrideMaterial = mat; r.setRenderTarget(pRT); r.clear(); r.render(scene, camD); r.readRenderTargetPixels(pRT, 0, 0, W, H, buf);
          mat.dispose();
        }
        scene.overrideMaterial = null; r.setRenderTarget(null); scene.background = bgP; partsOn = true;
      }
      r.setClearColor(0xffffff, 1);
      for (const o of alpha) o.visible = true;
      const gapMm = A.gapMm ?? 0.3, mD = new Uint8Array(W * H);
      let nD = 0; const hist = [0, 0, 0, 0];   // gaps < 0.1, < 0.3, < 1, < 3 mm
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        if (dpx1[i] === 255 && dpx1[i + 1] === 255 && dpx1[i + 2] === 255 && dpx1[i + 3] === 255) continue;   // no surface
        if (dpx2[i] === 255 && dpx2[i + 1] === 255 && dpx2[i + 2] === 255 && dpx2[i + 3] === 255) continue;   // nothing behind
        const g = (unpack(dpx2, i) - unpack(dpx1, i)) * 6000;   // mm
        if (g < 0.1) hist[0]++; else if (g < 0.3) hist[1]++; else if (g < 1) hist[2]++; else if (g < 3) hist[3]++;
        if (g < gapMm) { mD[p] = 1; nD++; }
      }
      // dense = flagged pixels with >= 7 flagged pixels in their 5x5 window: an AREA flipping (z-fighting) rather than the
      // 1-px dotted line every intersection of two surfaces leaves (that line flips with depth precision too)
      const dense = (mk) => { let n = 0; for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { if (!mk[y * W + x]) continue;
        let k = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) k += mk[(y + dy) * W + x + dx]; if (k >= 8) n++; } return n; };
      // area = flagged pixels with >= 30 flagged in their 9x9 window: a 2-D patch of near-coincident layers (a contact
      // line where cloth meets cloth is 1-2 px wide and stays well under it)
      const area = (mk, out) => { let n = 0; for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) { if (!mk[y * W + x]) continue;
        let k = 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) k += mk[(y + dy) * W + x + dx]; if (k >= 30) { n++; if (out) out[y * W + x] = 1; } } return n; };
      const mArea = new Uint8Array(W * H);
      const rec = { char: c.label, clip, t, view: vn, yaw, figPx: fig, ab: nAB, abDense: dense(mAB), jitter: nC, jitterDense: dense(mC), gap: nD, gapDense: dense(mD), gapArea: area(mD, mArea), gapHist: hist };
      if (partsOn) {
        const pal = partPal[c.label], nm = Object.fromEntries(pal.map((e) => [e.id, e.name]));
        const pairs = {}, back = {}, vis = {}, pairsA = {};
        const mB = new Uint8Array(W * H);
        for (let p = 0, i = 0; p < W * H; p++, i += 4) {
          const a1 = ppx1[i + 3];
          if (a1) {
            const id = decode(pal, ppx1, i); vis[nm[id] || '?'] = (vis[nm[id] || '?'] || 0) + 1;
            if (a1 < 200) { back[nm[id] || '?'] = (back[nm[id] || '?'] || 0) + 1; mB[p] = 1; }
          }
          if (mD[p]) { const k = `${nm[decode(pal, ppxF, i)] || '?'} > ${nm[decode(pal, ppx2, i)] || '?'}`; pairs[k] = (pairs[k] || 0) + 1;
            if (mArea[p]) pairsA[k] = (pairsA[k] || 0) + 1; }
        }
        const top = (o, n) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n);
        rec.pairs = top(pairs, 8); rec.pairsArea = top(pairsA, 6); rec.back = top(back, 8); rec.backPx = Object.values(back).reduce((q, x) => q + x, 0); rec.backDense = dense(mB);
        if (A.partsImg !== false && (A.partsImg === 'all' || rec.backDense || rec.gapArea || A.partsImg === true)) {
          const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); const im = g.createImageData(W, H);
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const i = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4;
            const bk = ppx1[i + 3] && ppx1[i + 3] < 200, stripe = ((x + y) >> 2) & 1;
            im.data[o] = bk && stripe ? 255 : ppx1[i]; im.data[o + 1] = bk && stripe ? 0 : ppx1[i + 1]; im.data[o + 2] = bk && stripe ? 255 : ppx1[i + 2];
            if (mD[(H - 1 - y) * W + x]) { im.data[o] = 255; im.data[o + 1] = 255; im.data[o + 2] = 255; }
            im.data[o + 3] = 255;
          }
          g.putImageData(im, 0, 0); rec.partsPng = cv.toDataURL('image/png');
        }
      }
      if (A.heat !== false && (nAB || nC > (A.jitterMin ?? 6) || nD > (A.gapMin ?? 20))) {
        rec.heatAB = nAB ? heat(a, mAB, [255, 0, 255]) : null;
        rec.heatC = nC > (A.jitterMin ?? 6) ? heat(a, mC, [255, 220, 0]) : null;
        rec.heatD = nD > (A.gapMin ?? 20) ? heat(a, mD, [0, 255, 255]) : null;
      }
      if (A.keepFrames) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); const im = g.createImageData(W, H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4; im.data[o] = a[i]; im.data[o + 1] = a[i + 1]; im.data[o + 2] = a[i + 2]; im.data[o + 3] = 255; }
        g.putImageData(im, 0, 0); rec.frame = cv.toDataURL('image/png'); }
      out.push(rec);
    }
  }
  return out;
}, { A, W, H });
const summary = [];
for (const s of res) {
  const tag = `${s.char}_${s.clip}${String(s.t).replace('.', 'p')}_${s.view}_y${s.yaw}`;
  for (const k of ['heatAB', 'heatC', 'heatD', 'frame', 'partsPng']) if (s[k]) { const f = `${outPrefix}_${tag}_${k}.png`; writeFileSync(f, Buffer.from(s[k].split(',')[1], 'base64')); delete s[k]; s[k] = f; }
  summary.push(s);
  console.log(`${tag.padEnd(46)} fig ${String(s.figPx).padStart(6)}  A/B ${String(s.ab).padStart(4)} (${s.abDense})  jitter ${String(s.jitter).padStart(4)} (${s.jitterDense})  gap<${A.gapMm ?? 0.3}mm ${String(s.gap).padStart(5)} (${s.gapDense}/${s.gapArea})  hist ${s.gapHist.join('/')}`
    + (s.pairs ? `  back ${s.backPx} (${s.backDense})  pairs ${s.pairs.slice(0, 3).map(([k, n]) => `${k}:${n}`).join(', ')}` : ''));
}
writeFileSync(`${outPrefix}_summary.json`, JSON.stringify(summary, null, 1));
const tot = summary.reduce((q, s) => ({ ab: q.ab + s.ab, abDense: q.abDense + s.abDense, jitter: q.jitter + s.jitter, jitterDense: q.jitterDense + s.jitterDense, gap: q.gap + s.gap, gapDense: q.gapDense + s.gapDense, gapArea: q.gapArea + s.gapArea }),
  { ab: 0, abDense: 0, jitter: 0, jitterDense: 0, gap: 0, gapDense: 0, gapArea: 0 });
console.log('TOTAL', JSON.stringify(tot), 'cases', summary.length);
await h.close?.();
process.exit(0);
