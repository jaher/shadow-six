#!/usr/bin/env node
// review.mjs - review renders of characters through the GAME runtime (src/art/humanoid-real.js: every runtime, LODs,
// props, guests' idles), in the test harness browser (export CHROME=<a Chromium with WebGL> on hosts without one).
//   node tools/characters/guests/lo_clips/review.mjs <outPrefix> '<json>'
//   json: { chars:[{label, role|id|soldierType, faction?}], views:['turn','heads','game1x','game2x','strip','gstrip','lineup'],
//           clips:['throw_stone'], lineClips:['idle','walk'], frames:6, W:1600, H:900, bg:'#8a8f94', props:{label:['stone']} }
import { writeFileSync } from 'node:fs';
import { startHarness } from '../../../../tests/harness.mjs';

const [outPrefix, json = '{}'] = process.argv.slice(2);
const A = JSON.parse(json);
const W = A.W || 1600, H = A.H || 900;
const h = await startHarness({ headless: true, viewport: { width: W, height: H } });
const page = await h.newPage({ width: W, height: H });
page.on('console', (m) => { const t = m.text(); if (/error|warn/i.test(m.type()) && !/GPU stall/.test(t)) console.log('[page]', t.slice(0, 300)); });
await page.goto(`${h.url}/tools/characters/guests/lo_clips/review.html`);
await page.waitForFunction(() => window.__ready);
const shots = await page.evaluate(async ({ A, W, H }) => {
  const THREE = await import('three');
  const HR = await import('/src/art/humanoid-real.js');
  await HR.loadCharacterLibrary();
  const canvas = document.getElementById('c');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(W, H, false);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(A.bg || 0x8a8f94);
  try { const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'); const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45; } catch { /* no env map */ }
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.6); sun.position.set(-4, 8, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.5, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfd8e6, 0x5a5040, 0.55));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: A.ground || 0x6f6a55, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const made = [];
  const mk = async (c, clip = 'idle', t = 0.4) => {
    const opts = c.soldierType ? { faction: 'enemy', soldierType: c.soldierType, seed: c.label, missionId: 0 } : c.id ? { id: c.id } : { faction: 'player', role: c.role, missionId: c.missionId, outfit: c.outfit };
    const m = HR.createRealHumanoid(opts); await m.ready; scene.add(m.root); made.push(m);
    m.setLOD(c.lodPx ?? 400);
    m.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });   // close-ups: a skinned mesh's bind-pose sphere misses the head frame
    for (const p of (A.props?.[c.label] || [])) m.equipProp(p);
    if (c.weapon !== undefined) m.setWeapon(c.weapon);
    m.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    // r17 diagnosis: dbg 'nonormal' drops the baked normal maps, 'grey' also the colour maps (geometry shading only)
    // r23 diagnosis: dbg 'uv' draws every mesh unlit with a texture that encodes its own texel (R = x & 255, G = y & 255,
    // B = x >> 8 | (y >> 8) << 4 of a 1024 atlas, nearest, linear output) - a pixel of the shot names the atlas texel
    // it shows (the "pale strip under the peplum hem" of verify-r17 #4 traced to its texels this way)
    if (A.dbg === 'uv') {
      const N = 1024, px = new Uint8Array(N * N * 4);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; px[i] = x & 255; px[i + 1] = y & 255; px[i + 2] = (x >> 8) | ((y >> 8) << 4); px[i + 3] = 255; }
      const tx = new THREE.DataTexture(px, N, N); tx.magFilter = tx.minFilter = THREE.NearestFilter; tx.generateMipmaps = false; tx.flipY = false; tx.needsUpdate = true;
      r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
      m.root.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, side: THREE.DoubleSide }); });
    } else if (A.dbg) m.root.traverse((o) => {
      if (!o.isMesh) return;
      if (A.dbg === 'normals') { o.material = new THREE.MeshNormalMaterial(); return; }
      // r27 diagnosis: dbg 'wire' / 'greywire' overlays each skinned mesh's triangles (same skeleton, black lines) on its
      // shaded surface ('greywire' without the colour and normal maps) - the patch borders and folds in the game pose
      if ((A.dbg === 'wire' || A.dbg === 'greywire') && o.isSkinnedMesh && !o.userData._wire) {
        const wm = new THREE.MeshBasicMaterial({ color: 0x000000, wireframe: true, transparent: true, opacity: 0.55, depthFunc: THREE.LessEqualDepth });
        const w = new THREE.SkinnedMesh(o.geometry, wm); w.userData._wire = true; w.bind(o.skeleton, o.bindMatrix); w.frustumCulled = false;
        w.renderOrder = 1; o.parent.add(w); w.position.copy(o.position); w.quaternion.copy(o.quaternion); w.scale.copy(o.scale);
      }
      for (const mt of [].concat(o.material)) {
        if (!mt) continue;
        mt.normalMap = null;
        if (A.dbg === 'grey' || A.dbg === 'greywire') { mt.map = null; mt.color?.setRGB(0.6, 0.6, 0.6); }
        mt.needsUpdate = true;
      }
    });
    m.setAnim(clip, { loop: clip !== 'die' && clip !== 'throw_stone' && clip !== 'smalltalk', fade: 0 }); m.update(0.0001); m.update(t);
    return m;
  };
  const clear = () => { for (const m of made.splice(0)) { m.root.removeFromParent(); m.dispose?.(); } };
  const ortho = (w, hh) => new THREE.OrthographicCamera(-w / 2, w / 2, hh / 2, -hh / 2, 0.05, 200);
  // r10 (verify-r5 #16/#24): a frame read back right after its draws could come out without a whole figure (the 3rd turn
  // figure, a close-up's only figure: never the same one twice, also the base Sapper), on this host's GPU stack; a
  // one-pixel read after every render waits for the GPU and the figures are always there. Every shot is also checked
  // after it is taken (figPixels): each figure must cover what it covers drawn alone, or the shot is taken again.
  const _px1 = new Uint8Array(4);
  const sync = () => { const gl = r.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, _px1); };
  // pixels that differ from the background, in vertical bands (one per figure of a row) or whole: from the last frame
  const figPixels = (bands = 1) => {
    const gl = r.getContext(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const bg = scene.background.clone().convertLinearToSRGB(), out = new Array(bands).fill(0);
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const i = (y * W + x) * 4;
      if (Math.abs(px[i] - bg.r * 255) + Math.abs(px[i + 1] - bg.g * 255) + Math.abs(px[i + 2] - bg.b * 255) > 40) out[Math.min(bands - 1, Math.floor(x * bands / W))] += 4;
    }
    return out;
  };
  // render, let async uploads / program compiles settle, render again: a single render right after an instance is made
  // can miss its body (the r3 Spy and Tonino side views drew only the brows / cap)
  const shot = async (cam, label) => {
    // programs compile in parallel (KHR_parallel_shader_compile): a mesh whose program is not linked yet is skipped,
    // so wait for every program of the scene first
    if (r.compileAsync) await r.compileAsync(scene, cam);
    // ... and still a new instance's skinned body could miss a frame or two (r7 heads: only the brows drawn), so render
    // until two frames 150 ms apart are identical (at most ~3 s)
    const ready = () => {   // every visible mesh's material has a linked program
      let ok = true;
      scene.traverseVisible((o) => {
        if (!o.isMesh) return;
        for (const mt of [].concat(o.material)) { const p = r.properties.get(mt).currentProgram; if (!p || (p.isReady && !p.isReady())) ok = false; }
      });
      return ok;
    };
    let prev = null, url = null;
    for (let i = 0; i < 40; i++) {
      r.render(scene, cam); sync(); await new Promise((res) => requestAnimationFrame(res));
      r.render(scene, cam); sync(); url = canvas.toDataURL('image/png');
      if (url === prev && i >= 3 && ready()) break;
      if (i === 39) console.warn('shot', label, 'programs still not ready after 40 tries');
      prev = url; await new Promise((res) => setTimeout(res, 150));
    }
    return { label, url };
  };
  const out = [];
  for (const view of A.views || []) {
    if (view === 'turn') for (const c of A.chars) {
      clear(); const yaws = A.turnYaws || [0, 45, 90, 135, 180];
      for (const [k, y] of yaws.entries()) { const m = await mk(c, A.turnClip || 'idle', 0.3); m.root.position.set((k - (yaws.length - 1) / 2) * 0.95, 0, 0); m.root.rotation.y = THREE.MathUtils.degToRad(y); m.update(0); }
      const w = yaws.length * 0.95 + 0.25, cam = ortho(w, w * H / W); cam.position.set(0, 0.95, 20); cam.lookAt(0, 0.95, 0);
      // every figure drawn whole: each one alone must cover at least half the median figure's pixels (r7: one turn figure
      // of five drew only its kerchief once in a run; the state of such a figure is logged and the figure made again)
      for (let pass = 0; pass < 3; pass++) {
        const figPx = []; const gl = r.getContext(); const px = new Uint8Array(W * H * 4); const bg = scene.background.clone().convertLinearToSRGB();
        for (const m of made) {
          for (const o of made) o.root.visible = o === m;
          r.render(scene, cam); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let n = 0; for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - bg.r * 255) + Math.abs(px[i + 1] - bg.g * 255) + Math.abs(px[i + 2] - bg.b * 255) > 40) n++;
          figPx.push(n);
        }
        for (const o of made) o.root.visible = true;
        const med = [...figPx].sort((a, b) => a - b)[figPx.length >> 1];
        const bad = figPx.map((n, k) => (n < 0.5 * med ? k : -1)).filter((k) => k >= 0);
        if (!bad.length) break;
        for (const k of bad) {
          const m = made[k], st = [];
          m.root.traverse((o) => {
            if (!o.isMesh) return;
            let vis = true; for (let a = o; a; a = a.parent) vis = vis && a.visible;
            const p = r.properties.get([].concat(o.material)[0]).currentProgram;
            const bm = o.skeleton?.boneMatrices; let fin = true, mx = 0; if (bm) for (const v of bm) { if (!Number.isFinite(v)) fin = false; mx = Math.max(mx, Math.abs(v)); }
            st.push(`${o.name} vis=${vis} skinned=${!!o.isSkinnedMesh} prog=${p ? (p.isReady ? p.isReady() : 'n/a') : 'none'} boneTex=${o.skeleton ? !!o.skeleton.boneTexture : '-'} bones=${fin ? mx.toFixed(2) : 'NaN'}`);
          });
          console.warn('turn', c.label, 'figure', k, 'drew', figPx[k], 'px of', med, '|', st.join(' ; '));
          const yaw = (A.turnYaws || [0, 45, 90, 135, 180])[k];
          m.root.removeFromParent(); m.dispose?.();
          const m2 = await mk(c, A.turnClip || 'idle', 0.3); made.splice(made.indexOf(m2), 1); made[k] = m2;
          m2.root.position.set((k - (made.length - 1) / 2) * 0.95, 0, 0); m2.root.rotation.y = THREE.MathUtils.degToRad(yaw); m2.update(0);
        }
        if (r.compileAsync) await r.compileAsync(scene, cam);
      }
      // the final shot checked too (the check above passed while the shot still missed the yaw-90 figure, verify-r5):
      // each figure's band must hold at least half of what the figure covers alone, else the shot is taken again
      const alone = [];
      for (const m of made) { for (const o of made) o.root.visible = o === m; r.render(scene, cam); sync(); alone.push(figPixels(yaws.length)[made.indexOf(m)]); }
      for (const o of made) o.root.visible = true;
      let turnShot = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        turnShot = await shot(cam, `${c.label}_turn`);
        const band = figPixels(yaws.length), miss = band.map((n, k) => (n < 0.5 * alone[k] ? k : -1)).filter((k) => k >= 0);
        if (!miss.length) break;
        console.warn('turn', c.label, 'shot', attempt, 'missed figure(s)', miss.join(','), '| band px', band.join(','), '| alone', alone.join(','));
      }
      out.push(turnShot);
    }
    // r8: close-ups of one part (hands, collar, pockets, hem...) through the game runtime: an orthographic frame `w`
    // metres wide centred on a bone (+ offset, metres in the figure's frame) or a height, at yaw (deg) and clip time
    //   close: [{tag, bone:'hand_r', off:[0,0,0], y:1.0, w:0.3, yaw:0, pitch:0, clip:'idle', t:0.3}]
    if (view === 'close') for (const c of A.chars) for (const q of A.close || []) {
      clear(); const m = await mk(c, q.clip || 'idle', q.t ?? 0.3);
      m.root.updateMatrixWorld(true);
      const p = new THREE.Vector3();
      if (q.bone) { const b = m.getSocket(q.bone); b.getWorldPosition(p); } else p.set(0, q.y ?? 1.0, 0);
      if (q.off) p.add(new THREE.Vector3(...q.off));
      const w = q.w || 0.3, cam = ortho(w, w * H / W), a = THREE.MathUtils.degToRad(q.yaw || 0), e = THREE.MathUtils.degToRad(q.pitch || 0);
      cam.position.set(p.x + Math.sin(a) * Math.cos(e) * 3, p.y + Math.sin(e) * 3, p.z + Math.cos(a) * Math.cos(e) * 3); cam.lookAt(p);
      ground.visible = !!q.ground;
      let cs = await shot(cam, `${c.label}_close_${q.tag}`);
      for (let attempt = 1; attempt < 4 && figPixels(1)[0] < 0.01 * W * H; attempt++) {   // r10: nothing drawn: again
        console.warn('close', c.label, q.tag, 'drew nothing, attempt', attempt);
        cs = await shot(cam, `${c.label}_close_${q.tag}`);
      }
      out.push(cs); ground.visible = true;
    }
    if (view === 'heads') for (const c of A.chars) for (const [tag, yaw] of (A.headViews || [['front', 0], ['q34', 35], ['side', 90]])) {
      clear(); const m = await mk(c, A.headClip || 'idle', 0.05);
      const hb = m.getSocket('Head'); m.root.updateMatrixWorld(true);
      const p = hb.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.07, 0));
      const cam = ortho((A.headFrame || 0.42) * W / H, A.headFrame || 0.42); const a = THREE.MathUtils.degToRad(yaw);
      cam.position.set(p.x + Math.sin(a) * 3, p.y, p.z + Math.cos(a) * 3); cam.lookAt(p);
      ground.visible = false; out.push(await shot(cam, `${c.label}_head_${tag}`)); ground.visible = true;
    }
    for (const [tag, ppm] of [['game1x', 40], ['game2x', 80]]) {
      if (view !== tag) continue;
      clear(); const clips = A.lineClips || ['idle', 'walk', 'run', 'crouch_walk', 'crawl', 'die'];
      for (const [i, c] of A.chars.entries()) for (const [k, cl] of clips.entries()) {
        const m = await mk({ ...c, lodPx: ppm }, cl, 0.37); m.root.position.set((k - (clips.length - 1) / 2) * 1.6, 0, i * -2.2 + (A.chars.length - 1) * 1.1); m.root.rotation.y = /^crawl/.test(cl) ? -0.6 : 0.4; m.update(0);
      }
      const cam = ortho(W / ppm, H / ppm), pitch = THREE.MathUtils.degToRad(40);
      cam.position.set(0, Math.sin(pitch) * 30, Math.cos(pitch) * 30); cam.lookAt(0, 0.5, 0);
      out.push(await shot(cam, tag));
    }
    if (view === 'lineup') {   // everyone side by side at the game camera (readability: height, head dot, body block)
      for (const ppm of A.lineupPpm || [40, 80]) {
        clear();
        for (const [k, c] of A.chars.entries()) { const m = await mk({ ...c, lodPx: ppm }, c.clip || 'idle', 0.4); m.root.position.set((k - (A.chars.length - 1) / 2) * 1.0, 0, 0); m.root.rotation.y = 0.35; m.update(0); }
        const w = W / ppm, cam = ortho(w, H / ppm), pitch = THREE.MathUtils.degToRad(40);
        cam.position.set(0, Math.sin(pitch) * 30, Math.cos(pitch) * 30); cam.lookAt(0, 0.6, 0);
        out.push(await shot(cam, `lineup_${ppm}`));
      }
    }
    if (view === 'gstrip') for (const c of A.chars) for (const cl of A.clips || ['walk']) {   // a clip strip at the game camera (pitch 40°)
      clear(); const F = A.frames || 6, ppm = A.ppm || 80, dur = A.durations?.[cl] || 1.0;
      for (let f = 0; f < F; f++) { const m = await mk({ ...c, lodPx: ppm }, cl, (f / (F - 1)) * dur * 0.999); m.root.position.set((f - (F - 1) / 2) * 1.0, 0, 0); m.root.rotation.y = A.stripYaw ?? 0.9; m.update(0); }
      const w = F * 1.0 + 0.4, cam = ortho(w, w * H / W), pitch = THREE.MathUtils.degToRad(40);
      cam.position.set(0, 0.6 + Math.sin(pitch) * 30, Math.cos(pitch) * 30); cam.lookAt(0, 0.6, 0);
      out.push(await shot(cam, `${c.label}_gstrip_${cl}`));
    }
    if (view === 'strip') for (const c of A.chars) for (const cl of A.clips || ['walk']) {
      clear(); const F = A.frames || 6;
      const probe = await mk(c, cl, 0); const dur = A.durations?.[cl] || 1.0; probe.root.removeFromParent();
      for (let f = 0; f < F; f++) { const m = await mk(c, cl, (f / (F - 1)) * dur * 0.999); m.root.position.set((f - (F - 1) / 2) * 1.15, 0, 0); m.root.rotation.y = A.stripYaw ?? 0.9; m.update(0); }
      const w = F * 1.15 + 0.3, cam = ortho(w, w * H / W), pitch = THREE.MathUtils.degToRad(12);
      cam.position.set(0, 0.95 + Math.sin(pitch) * 20, Math.cos(pitch) * 20); cam.lookAt(0, 0.9, 0);
      out.push(await shot(cam, `${c.label}_strip_${cl}`));
    }
  }
  return out;
}, { A, W, H });
for (const s of shots) { const f = `${outPrefix}_${s.label}.png`; writeFileSync(f, Buffer.from(s.url.split(',')[1], 'base64')); console.log('wrote', f); }
await h.close?.();
process.exit(0);
