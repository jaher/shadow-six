/**
 * Back-face / see-through detector, the in-game side (loaded into the test page by tools/art/faces.mjs:
 * `const F = await import('/tools/art/faces-page.mjs')`). The pure rules live in faces-core.mjs.
 * User: "look at scenery from multiple angles and check there are no missing surfaces or we see triangles from the back
 * and see through objects".
 *
 * Per view (the game's own orthographic camera, set through the camera rig: pitch, yaw, zoom, target — the real clamp):
 *
 *  a  ORIENTATION pass. Every opaque material is cloned (its own onBeforeCompile chained, so vertex displacement, wind,
 *     instancing, alpha-test discards and clipping stay exactly as in the game) and its fragment output replaced by
 *     R = face class, G·B·A = a 24-bit draw id (mesh × material). Two draws into one depth buffer:
 *       a1  the materials with their own side: front faces (1); DoubleSide back faces (3, allowed); BackSide faces (4,
 *           allowed); nothing = the clear colour (0, a void candidate);
 *       a2  the single-sided (FrontSide) materials again as BackSide, pushed back by a small polygon offset: a back face
 *           nearer than every front face there wins (2 = FAULT: the player sees that triangle from behind — or, as the
 *           game culls it, sees through it). The offset keeps a back face that coincides with a front face (two-sided
 *           sheets built as two opposite quads, the honest way to make a thin wall single-sided) from counting.
 *     Transparent materials (glass, water, decals with depthWrite off, additive fx) are left out: the player sees what
 *     lies behind them, which is what we test.
 *  b  SEE-THROUGH pass (only where a found something): the real materials with fog off and a magenta clear colour, then
 *     again with every single-sided opaque material DoubleSide; the pixels that differ are where the player currently
 *     sees through a surface. A third real render is the control (nondeterministic pixels are not counted). A fault
 *     cluster's `visible` share is the part of it that differs here (0 when it hides under water or glass, or the back
 *     face happens to look like what is behind it).
 *  v  VOID: clear-colour pixels of pass a (nothing opaque drawn: a hole in the ground or in everything) and how much of
 *     them shows the magenta in the real render.
 * Each cluster: the draw ids under it (mesh path, material, source: GLB library asset / building / vehicle library /
 * kit dressing builder / scene group), the world point (depth read back and unprojected), its size, the view.
 *
 *   prepare(game)                    hide the units and transient layers (zfight-page prepare)
 *   plan(game, o)                    the views: [{pitch, yaw, zoom, x, z}]
 *   sweep(game, views, o)            run a batch of views → {clusters, voids, stats}
 *   allowed()                        the allowed (DoubleSide / BackSide) pixels per draw item
 *   describe(defects)                ray-cast each merged defect's triangle (normal, facing, instance, mirrored)
 *   shoot(game, d, o)                a crop at a defect: game frame | face classes | with back faces drawn
 *   inspect(game, d, o)              a triage close-up: game | classes | the faulty mesh alone | alone from yaw + 180
 *   analyzeView(renderer, scene, cam) one view's passes (any scene: the synthetic test uses it directly)
 *   synthetic(renderer, o)           the negative-control scene of tests/faces-audit.test.mjs
 *   sheet(tiles, o)                  contact sheet (zfight-page sheet)
 * @module tools/art/faces-page
 */
import * as THREE from 'three';
import * as C from './faces-core.mjs';
import { classifyMesh, toPerceptual } from './zfight-core.mjs';
import { prepare as zPrepare, sheet as zSheet } from './zfight-page.mjs';

const ST = (window.__faces ||= {});
export const sheet = zSheet;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The back faces' push in a2 (polygonOffset factor, units): coincident front / back pairs resolve to the front. */
export const OFFSET = { factor: 1, units: 4 };
/** Real-render diff threshold (perceptual 0..255) for "the player sees a change". */
const DIFF_T = 10;
const CLEAR = new THREE.Color(1, 0, 1);

// ------------------------------------------------------------------ scene preparation

/** Hide the units, effects and particles (zfight-page prepare). */
export function prepare(game) {
  const r = zPrepare(game);
  ST.roots = r.roots;
  return { hidden: r.roots.size };
}

function reg() {
  return (ST.reg ||= { recs: new Map(), info: [null], ds: new Map(), meshInfo: new Map(), fallbacks: 0, patchFail: 0, allowed: new Float64Array(4096), excluded: {} });
}
const INVISIBLE = new THREE.MeshBasicMaterial({ visible: false });
INVISIBLE.name = 'faces:invisible';
const DS_DUMMY = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/** Path, userData tags (nearest ancestor's libraryAsset / building / library), class and source of a mesh. */
function meshInfo(o) {
  const R = reg();
  let mi = R.meshInfo.get(o);
  if (mi) return mi;
  const names = [], tags = {};
  for (let p = o; p && !p.isScene; p = p.parent) {
    names.push(p.name || '(-)');
    const ud = p.userData || {};
    for (const k of ['libraryAsset', 'building', 'library']) if (tags[k] == null && typeof ud[k] === 'string') tags[k] = ud[k];
  }
  const path = names.reverse().join('/');
  const cls = classifyMesh(o, path);
  mi = { path, tags, cls, source: C.sourceOf(path, tags) };
  R.meshInfo.set(o, mi);
  return mi;
}

/** Why a material is left out of pass a (the player sees through it by design), or null. */
function excluded(m, mi) {
  if (mi.cls === 'water' || mi.cls === 'skip') return mi.cls;
  if (m.visible === false) return 'invisible';
  if (m.depthTest === false) return 'overlay';
  if ((m.transmission ?? 0) > 0) return 'glass';
  if (m.blending !== THREE.NormalBlending && m.blending !== THREE.NoBlending) return 'blend';
  if (m.transparent && (m.opacity < 0.98 || m.depthWrite === false || m.alphaMap)) return 'transparent';
  return null;
}

export const patchFrag = C.patchFrag;

/**
 * A clone of `orig` for a pass: 'a1' (own side, class output), 'a2' (BackSide + offset, FAULT output), 'ds' (DoubleSide,
 * real output). Chains the original's onBeforeCompile and extends its program cache key. null when it cannot be cloned.
 */
function cloneOf(orig, mode, U, side) {
  const own = (k) => Object.prototype.hasOwnProperty.call(orig, k);
  let c = null;
  const ud = orig.userData;
  try { orig.userData = {}; c = orig.clone(); } catch { c = null; } finally { orig.userData = ud; }
  if (!c) return null;
  c.userData = { ...ud };
  c.name = orig.name;
  if (own('onBeforeRender')) c.onBeforeRender = orig.onBeforeRender;
  if (orig.isShaderMaterial) c.uniforms = mode === 'ds' ? orig.uniforms : { ...orig.uniforms };
  const prev = own('onBeforeCompile') ? orig.onBeforeCompile : null;
  let key;
  try { key = String(orig.customProgramCacheKey()); } catch { key = orig.uuid; }
  let rCode = null;
  if (mode === 'a1') rCode = side === 'double' ? '(gl_FrontFacing ? 1.0 : 3.0)' : side === 'back' ? '4.0' : '(gl_FrontFacing ? 1.0 : 2.0)';
  if (mode === 'a2') {
    rCode = '2.0';
    c.side = THREE.BackSide;
    c.polygonOffset = true;
    c.polygonOffsetFactor = (orig.polygonOffset ? orig.polygonOffsetFactor : 0) + OFFSET.factor;
    c.polygonOffsetUnits = (orig.polygonOffset ? orig.polygonOffsetUnits : 0) + OFFSET.units;
  }
  if (mode === 'ds') c.side = THREE.DoubleSide;
  if (rCode) {
    c.blending = THREE.NoBlending;
    c.transparent = false;
    if (c.alphaToCoverage) { c.alphaToCoverage = false; if (!(c.alphaTest > 0)) c.alphaTest = 0.5; }
    if (orig.isShaderMaterial) c.uniforms.facesId = U;
  }
  c.onBeforeCompile = function facesCompile(shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    if (rCode) {
      const f = patchFrag(shader.fragmentShader, rCode);
      if (f) { shader.fragmentShader = f; shader.uniforms.facesId = U; } else reg().patchFail++;
    }
  };
  c.customProgramCacheKey = () => `${key}|faces:${mode}:${rCode ?? ''}`;
  return c;
}

/** The pass records of a mesh × material: {a1, a2, id, ex}. */
function recOf(o, m) {
  const R = reg();
  let byMat = R.recs.get(o);
  if (!byMat) R.recs.set(o, (byMat = new Map()));
  let r = byMat.get(m);
  if (r) return r;
  const mi = meshInfo(o);
  const ex = excluded(m, mi);
  r = { a1: INVISIBLE, a2: INVISIBLE, id: 0, ex };
  if (ex) R.excluded[ex] = (R.excluded[ex] || 0) + 1;
  else {
    const id = R.info.length;
    const U = { value: new THREE.Vector4(0, ...C.idBytes(id).map((v) => v / 255)) };
    const side = m.side === THREE.DoubleSide ? 'double' : m.side === THREE.BackSide ? 'back' : 'front';
    const a1 = cloneOf(m, 'a1', U, side);
    if (a1) {
      r.a1 = a1; r.id = id;
      if (side === 'front') r.a2 = cloneOf(m, 'a2', U, side) || INVISIBLE;
      R.info.push({ id, mesh: o, mat: m, side, ...mi });
    } else { R.fallbacks++; r.ex = 'clone-failed'; (R.fallbackNames ||= []).length < 20 && R.fallbackNames.push(`${mi.path} ${m.type} ${m.name}`); }
  }
  byMat.set(m, r);
  return r;
}

/** DoubleSide clone of a single-sided opaque material (pass b), else the material itself. */
function dsOf(o, m) {
  const r = recOf(o, m);
  if (r.ex || m.side !== THREE.FrontSide) return m;
  const R = reg();
  let c = R.ds.get(m);
  if (c === undefined) { c = cloneOf(m, 'ds', null, 'front') || m; R.ds.set(m, c); }
  return c;
}

/** Swap every visible mesh's material(s) through `pick`; returns the undo. */
function swapIn(scene, pick) {
  const saved = [];
  scene.traverseVisible((o) => {
    if (!o.isMesh || !o.material) return;
    const m = o.material;
    saved.push(o, m);
    o.material = Array.isArray(m) ? m.map((x) => (x ? pick(o, x) : x)) : pick(o, m);
  });
  return () => { for (let i = 0; i < saved.length; i += 2) saved[i].material = saved[i + 1]; };
}

// ------------------------------------------------------------------ render targets and passes

let RT = null;
function targets(w, h) {
  if (RT && RT.w === w && RT.h === h) return RT;
  const mk = (type, depth) => {
    const t = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: true, stencilBuffer: !!depth, samples: 0, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    if (depth) {
      t.depthTexture = new THREE.DepthTexture(w, h);
      t.depthTexture.format = THREE.DepthStencilFormat;
      t.depthTexture.type = THREE.UnsignedInt248Type;
    }
    return t;
  };
  const N = w * h;
  RT = {
    w, h, N, faces: mk(THREE.UnsignedByteType, true), dpack: mk(THREE.UnsignedByteType, false), color: mk(THREE.HalfFloatType, false),
    u8: new Uint8Array(N * 4), u8d: new Uint8Array(N * 4), u16: new Uint16Array(N * 4),
    real: new Uint8Array(N * 3), ds: new Uint8Array(N * 3), ctrl: new Uint8Array(N * 3), reg3: new Uint8Array(N * 3),
    fault: new Uint8Array(N), voidm: new Uint8Array(N), diff: new Uint8Array(N), noise: new Uint8Array(N), dec: {},
  };
  return RT;
}

let PACK = null;
/** Full-screen pass packing the depth texture into RGBA8 (24 bits). */
function packDepth(r, T) {
  if (!PACK) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform highp sampler2D tDepth; varying vec2 vUv;
        void main() { highp float d = texture2D(tDepth, vUv).x; highp float v = floor(d * 16777215.0 + 0.5);
          highp float a = floor(v / 65536.0); highp float b = floor((v - a * 65536.0) / 256.0); highp float c = v - a * 65536.0 - b * 256.0;
          gl_FragColor = vec4(a / 255.0, b / 255.0, c / 255.0, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    q.frustumCulled = false;
    const s = new THREE.Scene();
    s.add(q);
    PACK = { mat, scene: s, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }
  PACK.mat.uniforms.tDepth.value = T.faces.depthTexture;
  r.setRenderTarget(T.dpack);
  r.render(PACK.scene, PACK.cam);
  r.readRenderTargetPixels(T.dpack, 0, 0, T.w, T.h, T.u8d);
}

/** Depth (0..1) of top-down pixel (x, y) from the packed read-back. */
function depthAt(T, x, y) {
  const s = ((T.h - 1 - y) * T.w + x) * 4;
  return ((T.u8d[s] << 16) | (T.u8d[s + 1] << 8) | T.u8d[s + 2]) / 16777215;
}
const V3 = new THREE.Vector3();
/** World point of a top-down pixel. */
function worldOf(T, cam, x, y) {
  const d = depthAt(T, x, y);
  V3.set(((x + 0.5) / T.w) * 2 - 1, 1 - ((y + 0.5) / T.h) * 2, d * 2 - 1).unproject(cam);
  return [r3(V3.x), r3(V3.y), r3(V3.z)];
}

/** Session state around our renders: no fog, no background, no shadow-map updates, frozen matrices. */
function session(renderer, scene) {
  const r = renderer;
  const saved = { rt: r.getRenderTarget(), autoClear: r.autoClear, cc: r.getClearColor(new THREE.Color()), ca: r.getClearAlpha(), smAuto: r.shadowMap.autoUpdate, smNeeds: r.shadowMap.needsUpdate, mwa: scene.matrixWorldAutoUpdate, bg: scene.background, fog: scene.fog, ovr: scene.overrideMaterial };
  scene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
  r.autoClear = false;
  r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false;
  scene.background = null; scene.fog = null; scene.overrideMaterial = null;
  return () => {
    r.setRenderTarget(saved.rt); r.autoClear = saved.autoClear; r.setClearColor(saved.cc, saved.ca);
    r.shadowMap.autoUpdate = saved.smAuto; r.shadowMap.needsUpdate = saved.smNeeds;
    scene.matrixWorldAutoUpdate = saved.mwa; scene.background = saved.bg; scene.fog = saved.fog; scene.overrideMaterial = saved.ovr;
  };
}

/** Pass a (a1 + a2) into T.faces; reads it back. */
function renderFaces(r, scene, cam, T) {
  r.setRenderTarget(T.faces);
  r.setClearColor(0x000000, 0);
  r.clear(true, true, true);
  let undo = swapIn(scene, (o, m) => recOf(o, m).a1);
  try { r.render(scene, cam); } finally { undo(); }
  undo = swapIn(scene, (o, m) => recOf(o, m).a2);
  try { r.render(scene, cam); } finally { undo(); }
  r.readRenderTargetPixels(T.faces, 0, 0, T.w, T.h, T.u8);
}

/**
 * A real render (perceptual RGB, top-down, into the full-size `out`) — `ds`: single-sided opaque materials DoubleSide.
 * `rect` [x0, y0, x1, y1] (top-down, inclusive) limits the draw (scissor) and the read-back to that region; only its
 * pixels of `out` are written.
 */
function renderReal(r, scene, cam, T, out, ds = false, rect = null) {
  const [x0, y0, x1, y1] = rect || [0, 0, T.w - 1, T.h - 1];
  const rw = x1 - x0 + 1, rh = y1 - y0 + 1, gy = T.h - 1 - y1;
  T.color.scissor.set(x0, gy, rw, rh);
  T.color.scissorTest = !!rect;
  r.setRenderTarget(T.color);
  r.setClearColor(CLEAR, 1);
  r.clear(true, true, true);
  const undo = ds ? swapIn(scene, dsOf) : null;
  try { r.render(scene, cam); } finally { undo?.(); T.color.scissorTest = false; }
  const u16 = T.u16.subarray(0, rw * rh * 4);
  r.readRenderTargetPixels(T.color, x0, gy, rw, rh, u16);
  const reg3 = toPerceptual(u16, rw, rh, T.reg3.subarray(0, rw * rh * 3));
  if (!rect) { out.set(reg3); return out; }
  for (let y = 0; y < rh; y++) out.set(reg3.subarray(y * rw * 3, (y + 1) * rw * 3), ((y0 + y) * T.w + x0) * 3);
  return out;
}

/** Region diff: pixels of rect where max-channel |a − b| > T into mask (cleared first in the rect). */
function diffRect(a, b, Tq, mask, rect, w) {
  const [x0, y0, x1, y1] = rect;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x, p = i * 3;
    mask[i] = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])) > Tq ? 1 : 0;
  }
}

/**
 * Analyse one view (camera `cam`, the scene as drawn now). @param {{minPx?, minVoid?, real?:boolean, view?:object}} o
 * @returns {{faults:object[], voids:object[], counts:number[], real:boolean}}
 */
export function analyzeView(renderer, scene, cam, o = {}) {
  const T = targets(o.w ?? 1280, o.h ?? 800);
  const R = reg();
  const AP = (ST.aprof ||= {});
  const tick = (k, t) => { AP[k] = (AP[k] || 0) + performance.now() - t; return performance.now(); };
  let tt = performance.now();
  renderFaces(renderer, scene, cam, T);
  tt = tick('faces', tt);
  const F = C.decodeFaces(T.u8, T.w, T.h, T.dec);
  T.dec = F;
  const { cls, id } = F;
  T.fault.fill(0); T.voidm.fill(0);
  for (let i = 0; i < T.N; i++) {
    const c = cls[i];
    if (c === 2) T.fault[i] = 1;
    else if (c === 0) T.voidm[i] = 1;
    else if (c === 3 || c === 4) {
      const k = id[i];
      if (k >= R.allowed.length) { const a = new Float64Array(Math.max(k + 1, R.allowed.length * 2)); a.set(R.allowed); R.allowed = a; }
      R.allowed[k]++;
    }
  }
  tt = tick('decode', tt);
  const fc = C.clusters(T.fault, T.w, T.h, { grow: 1, minPx: o.minPx ?? 4 });
  const vc = o.void === false ? [] : C.clusters(T.voidm, T.w, T.h, { grow: 1, minPx: o.minVoid ?? 4 });
  tt = tick('cluster', tt);
  const res = { faults: [], voids: [], counts: F.counts, real: false };
  if (!fc.length && !vc.length) return res;
  packDepth(renderer, T);
  tt = tick('depth', tt);
  let real = null;
  if (o.real !== false) {
    // the region of the clusters only (scissored draws, partial read-back)
    const rect = C.unionRect([...fc, ...vc], T.w, T.h, 4);
    real = renderReal(renderer, scene, cam, T, T.real, false, rect);
    // the control (the same render again: nondeterministic pixels do not count) — the first views of a page, and every
    // view once one showed noise
    T.noise.fill(0);
    ST.ctrlLeft ??= 12;
    if (ST.ctrlAlways || ST.ctrlLeft-- > 0) {
      renderReal(renderer, scene, cam, T, T.ctrl, false, rect);
      diffRect(T.real, T.ctrl, 2, T.noise, rect, T.w);
      let nz = 0;
      for (const c of fc) for (const i of c.pixels) nz += T.noise[i];
      if (nz > 0) { ST.ctrlAlways = true; ST.noiseViews = (ST.noiseViews || 0) + 1; }
    }
    renderReal(renderer, scene, cam, T, T.ds, true, rect);
    diffRect(T.real, T.ds, DIFF_T, T.diff, rect, T.w);
    res.real = true;
    res.rect = rect;
    tt = tick('real', tt);
  }
  const sampleBox = (c) => {
    const step = Math.max(1, Math.floor(c.pixels.length / 48));
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < c.pixels.length; k += step) {
      const i = c.pixels[k], x = i % T.w, y = (i - x) / T.w;
      const p = worldOf(T, cam, x, y);
      for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
    }
    return { min: lo.map(r3), max: hi.map(r3), size: r3(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])) };
  };
  for (const c of fc.slice(0, o.maxPerView ?? 40)) {
    const top = C.idsOf(c, id, 4);
    const main = top[0][0];
    const rep = C.representative(c, T.w, id, main), x = rep % T.w, y = (rep - x) / T.w;
    res.faults.push({
      id: main, key: `id:${main}`, px: c.n, ids: top, rep: [x, y], point: worldOf(T, cam, x, y), box: sampleBox(c),
      visible: real ? r3(C.overlap(c, T.diff, T.noise)) : null, bbox: [c.x0, c.y0, c.x1, c.y1],
    });
  }
  for (const c of vc.slice(0, o.maxPerView ?? 40)) {
    const rep = C.representative(c, T.w), x = rep % T.w, y = (rep - x) / T.w;
    // the ground under a void pixel: the clear colour has no depth — the y = 0 plane along the view
    const a = new THREE.Vector3(((x + 0.5) / T.w) * 2 - 1, 1 - ((y + 0.5) / T.h) * 2, -1).unproject(cam);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const t = -a.y / dir.y;
    let magenta = 0;
    if (real) for (const i of c.pixels) { const p = i * 3; if (real[p] > 150 && real[p + 2] > 150 && real[p + 1] < 60) magenta++; }
    res.voids.push({ key: 'void', px: c.n, rep: [x, y], point: [r3(a.x + dir.x * t), 0, r3(a.z + dir.z * t)], visible: real ? r3(magenta / c.n) : null, bbox: [c.x0, c.y0, c.x1, c.y1] });
  }
  return res;
}

// ------------------------------------------------------------------ the game views

/** Put the game's view at (x, z), zoom, yaw, pitch (the rig's own setters and clamp) and draw one real frame. */
export function gameView(game, v) {
  const cc = game.cameraController, rig = game.cameraRig;
  if (v.pitch != null && Math.abs(cc.pitchDeg - v.pitch) > 1e-6) (rig?.setPitch ? rig.setPitch(v.pitch) : cc.setPitch(v.pitch));
  if (v.yaw != null && Math.abs(cc.yawDeg - v.yaw) > 1e-6) (rig?.setYaw ? rig.setYaw(v.yaw) : cc.setYaw(v.yaw));
  cc.setZoom(v.zoom, true);
  cc.centerOn(v.x, v.z);
  game.render(0, 1);
  const cam = cc.camera.clone();
  cam.updateMatrixWorld(true);
  return { cam, target: cc.target.clone(), zoom: cc.zoom, pitch: cc.pitchDeg, yaw: cc.yawDeg };
}

/**
 * The views covering the map: for each {pitch, zooms} set, every yaw, a screen-aligned grid at the zoom the camera
 * really reaches (the floor may raise 0.5). @param {{sets?:{pitch:number, zooms:number[]}[], yaws?:number[]}} o
 */
export function plan(game, o = {}) {
  const cc = game.cameraController, rig = game.cameraRig;
  const [W, D] = game.missionDef?.size || [game.world?.width ?? 100, game.world?.depth ?? 100];
  const sets = o.sets || [{ pitch: 40, zooms: [0.5, 1, 2] }, { pitch: 25, zooms: [1] }, { pitch: 60, zooms: [1] }];
  const yaws = o.yaws || [15, 60, 105, 150, 195, 240, 285, 330];
  const out = [];
  for (const s of sets) {
    (rig?.setPitch ? rig.setPitch(s.pitch) : cc.setPitch(s.pitch));
    for (const yaw of yaws) {
      (rig?.setYaw ? rig.setYaw(yaw) : cc.setYaw(yaw));
      for (const z0 of s.zooms) {
        cc.setZoom(z0, true);
        const zoom = cc.zoom;
        const ppm = (cc.cfg.pxPerMeterAt1x ?? 40) * zoom;
        const pts = C.viewGrid({ W, D, vpW: cc.width || 1280, vpH: cc.height || 800, ppm, yawDeg: yaw, pitchDeg: s.pitch, overlap: 0.08 });
        for (const [x, z] of pts) out.push({ pitch: s.pitch, yaw, zoom: z0, x, z });
      }
    }
  }
  return out;
}

/**
 * Run a batch of views. Views whose clamped target repeats one already done (same pitch / yaw / zoom) are skipped.
 * @returns {{clusters:object[], voids:object[], stats:object}}
 */
export function sweep(game, views, o = {}) {
  const scene = game.renderer.scene, r = game.renderer.renderer;
  const seen = (ST.seen ||= new Set());
  const clusters = [], voids = [];
  const stats = { views: 0, skipped: 0, real: 0, ms: 0, faultPx: 0, voidPx: 0, allowedPx: 0, frontPx: 0 };
  const t0 = performance.now();
  const prof = (ST.prof ||= { game: 0, analyze: 0, n: 0 });
  for (const v of views) {
    const tg = performance.now();
    const g = gameView(game, v);
    prof.game += performance.now() - tg;
    const key = `${v.pitch}|${v.yaw}|${v.zoom}|${g.target.x.toFixed(1)}|${g.target.z.toFixed(1)}`;
    if (seen.has(key)) { stats.skipped++; continue; }
    seen.add(key);
    const restore = session(r, scene);
    let res;
    const ta = performance.now();
    try { res = analyzeView(r, scene, g.cam, { ...o, w: game.cameraController.width || 1280, h: game.cameraController.height || 800 }); } finally { restore(); }
    prof.analyze += performance.now() - ta; prof.n++;
    stats.views++;
    if (res.real) stats.real++;
    stats.faultPx += res.counts[2]; stats.voidPx += res.counts[0]; stats.allowedPx += res.counts[3] + res.counts[4]; stats.frontPx += res.counts[1];
    const view = { pitch: v.pitch, yaw: v.yaw, zoom: v.zoom, realZoom: r3(g.zoom), target: [r3(g.target.x), r3(g.target.z)] };
    for (const c of res.faults) { c.view = view; clusters.push(c); }
    for (const c of res.voids) { c.view = view; voids.push(c); }
  }
  stats.ms = Math.round(performance.now() - t0);
  // (mean ms per analysed view on this page so far: the game frame, the analysis, and its parts)
  const pn = Math.max(1, prof.n);
  stats.prof = { game: Math.round(prof.game / pn), analyze: Math.round(prof.analyze / pn), ...Object.fromEntries(Object.entries(ST.aprof || {}).map(([k, v]) => [k, Math.round(v / pn)])) };
  // name the ids (plain data for the CLI)
  const R = reg();
  for (const c of clusters) {
    c.info = brief(R.info[c.id]);
    c.ids = c.ids.map(([k, n]) => ({ path: R.info[k]?.path ?? '?', mat: matName(R.info[k]?.mat), px: n }));
  }
  return { clusters, voids, stats };
}

const matName = (m) => (m ? m.name || `${m.type}#${m.uuid.slice(0, 6)}` : '?');
function brief(inf) {
  if (!inf) return { path: '?', mesh: '?', mat: '?', side: '?', source: { key: '?', kind: '?', name: '?' } };
  const o = inf.mesh, m = inf.mat;
  return {
    path: inf.path, mesh: o.name || '(mesh)', mat: matName(m), matType: m.type, side: inf.side, source: inf.source, cls: inf.cls, tags: inf.tags,
    instanced: !!o.isInstancedMesh, instances: o.isInstancedMesh ? o.count : 0, tris: Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3),
    shader: m.isShaderMaterial ? (m.isRawShaderMaterial ? 'raw' : 'shader') : 'builtin', alphaTest: m.alphaTest || 0,
    ud: Object.keys(o.userData || {}).filter((k) => typeof o.userData[k] !== 'object').slice(0, 8),
  };
}

/** Allowed (DoubleSide back faces, BackSide faces) pixels per draw item, summed over the views. */
export function allowed() {
  const R = reg(), out = [];
  for (let k = 1; k < R.info.length && k < R.allowed.length; k++) if (R.allowed[k] > 0) out.push({ px: R.allowed[k], ...brief(R.info[k]) });
  return { items: out.sort((p, q) => q.px - p.px), draws: R.info.length - 1, excluded: R.excluded, fallbacks: R.fallbacks, fallbackNames: R.fallbackNames || [], patchFail: R.patchFail, noiseViews: ST.noiseViews || 0 };
}

/** The view direction (camera → target) at a pitch / yaw. */
function viewDir(pitch, yaw) {
  const a = (yaw * Math.PI) / 180, e = (pitch * Math.PI) / 180;
  return new THREE.Vector3(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/**
 * Ray-cast each defect's mesh along its best view through its point: the triangle hit (back-facing first), its world
 * normal, the instance (and whether its matrix mirrors), the object's mirroring. @param {object[]} ds {id, point, best}
 */
export function describe(ds) {
  const R = reg(), rc = new THREE.Raycaster();
  const out = [];
  for (const d of ds) {
    const inf = R.info[d.id];
    if (!inf || !d.point) { out.push(null); continue; }
    const o = inf.mesh, dir = viewDir(d.best.pitch, d.best.yaw);
    const P = new THREE.Vector3(...d.point);
    rc.set(P.clone().addScaledVector(dir, -4), dir);
    rc.near = 0; rc.far = 8;
    const saved = o.material;
    o.material = Array.isArray(saved) ? saved.map(() => DS_DUMMY) : DS_DUMMY;
    const hits = [];
    try { o.raycast(rc, hits); } catch { /* skinned / odd geometry */ } finally { o.material = saved; }
    hits.sort((p, q) => p.distance - q.distance);
    const objDet = o.matrixWorld.determinant();
    let best = null;
    for (const h of hits) {
      if (!h.face) continue;
      const pos = o.geometry.attributes.position, M = o.matrixWorld.clone();
      let instDet = 1;
      if (o.isInstancedMesh && h.instanceId != null) { const im = new THREE.Matrix4(); o.getMatrixAt(h.instanceId, im); instDet = im.determinant(); M.multiply(im); }
      const a = new THREE.Vector3().fromBufferAttribute(pos, h.face.a).applyMatrix4(M), b = new THREE.Vector3().fromBufferAttribute(pos, h.face.b).applyMatrix4(M), c = new THREE.Vector3().fromBufferAttribute(pos, h.face.c).applyMatrix4(M);
      const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
      if (objDet < 0) n.negate(); // three flips the front face for a mirroring object matrix (not per instance)
      const facing = n.dot(dir); // > 0: the triangle faces away from the camera = seen from behind
      const rec = { dist: r3(h.distance - 4), faceIndex: h.faceIndex, instanceId: h.instanceId ?? null, instanceMirrored: instDet < 0, objectMirrored: objDet < 0, normal: [r3(n.x), r3(n.y), r3(n.z)], facing: r3(facing), point: [r3(h.point.x), r3(h.point.y), r3(h.point.z)] };
      if (!best || (facing > 0 && !(best.facing > 0))) best = rec;
      if (facing > 0) break;
    }
    out.push(best);
  }
  return out;
}

// ------------------------------------------------------------------ crops

/**
 * The zoom of a defect's crop: 2 for a small one, else 1 — on the level of detail it was seen at (library buildings and
 * vehicles draw LOD1 at zoom ≤ 0.8: a defect seen only at 0.5 is LOD1's, one seen at 1 or 2 is LOD0's).
 */
function cropZoom(d) {
  if (d.zooms?.length && !d.zooms.some((z) => z >= 1)) return 0.5;
  if (!d.zooms?.length && d.best?.zoom < 1) return 0.5;
  return (d.box?.size ?? 1) < 1.6 ? 2 : 1;
}

/** Project a world point into a camera's top-down pixel coordinates. */
function toPx(cam, p, w, h) {
  const q = new THREE.Vector3(...p).project(cam);
  return [((q.x + 1) / 2) * w, ((1 - q.y) / 2) * h];
}

/**
 * A crop at a defect, at its best pitch / yaw and a zoom that frames it: the game's own frame | the face classes (front
 * grey from the real render, FAULT red, DoubleSide back blue, BackSide cyan, void magenta) | the real render with the
 * single-sided materials DoubleSide (what the back faces look like drawn). @returns {{url, zoom, faultPx, at:[x,y]}}
 */
export function shoot(game, d, o = {}) {
  const zoom = o.zoom ?? cropZoom(d);
  const pitch = d.best.pitch, yaw = d.best.yaw;
  const dir = viewDir(pitch, yaw);
  const P = d.point;
  const k = P[1] / -dir.y; // the ground target (y = 0) along the view through the point
  const g = gameView(game, { pitch, yaw, zoom, x: P[0] + dir.x * k, z: P[2] + dir.z * k });
  // the game frame (drawn last by gameView)
  const src = game.renderer.renderer.domElement;
  const W = o.w ?? 300, H = o.h ?? 200;
  const vw = game.cameraController.width || 1280, vh = game.cameraController.height || 800;
  const kk = src.width / vw;
  const at = toPx(g.cam, P, vw, vh);
  const x0 = Math.round(Math.max(0, Math.min(vw - W, at[0] - W / 2))), y0 = Math.round(Math.max(0, Math.min(vh - H, at[1] - H / 2)));
  const out = document.createElement('canvas');
  out.width = W * 3 + 8; out.height = H + 20;
  const cx = out.getContext('2d');
  cx.fillStyle = '#111'; cx.fillRect(0, 0, out.width, out.height);
  cx.drawImage(src, x0 * kk, y0 * kk, W * kk, H * kk, 0, 0, W, H);
  const scene = game.renderer.scene, r = game.renderer.renderer;
  const restore = session(r, scene);
  let faultPx = 0;
  try {
    const T = targets(vw, vh);
    renderFaces(r, scene, g.cam, T);
    const F = C.decodeFaces(T.u8, T.w, T.h, T.dec); T.dec = F;
    const real = renderReal(r, scene, g.cam, T, T.real);
    const ds = renderReal(r, scene, g.cam, T, T.ds, true);
    const im1 = cx.createImageData(W, H), im2 = cx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y0 + y) * T.w + (x0 + x), p = i * 3, q = (y * W + x) * 4;
      const lum = (real[p] + real[p + 1] + real[p + 2]) / 3;
      const c = F.cls[i];
      let col = [lum * 0.7, lum * 0.7, lum * 0.7];
      if (c === 2) { col = [255, 30, 20]; faultPx++; } else if (c === 3) col = [40, 90, 255]; else if (c === 4) col = [0, 220, 220]; else if (c === 0) col = [255, 0, 255];
      im1.data[q] = col[0]; im1.data[q + 1] = col[1]; im1.data[q + 2] = col[2]; im1.data[q + 3] = 255;
      im2.data[q] = ds[p]; im2.data[q + 1] = ds[p + 1]; im2.data[q + 2] = ds[p + 2]; im2.data[q + 3] = 255;
    }
    cx.putImageData(im1, W + 4, 0);
    cx.putImageData(im2, 2 * W + 8, 0);
  } finally { restore(); }
  game.render(0, 1);
  cx.strokeStyle = '#ffd400'; cx.lineWidth = 1.5;
  for (const ox of [0, W + 4, 2 * W + 8]) { cx.beginPath(); cx.arc(ox + at[0] - x0, at[1] - y0, 10, 0, Math.PI * 2); cx.stroke(); }
  cx.font = '11px sans-serif'; cx.fillStyle = '#eee';
  cx.fillText(`${o.label ?? ''} pitch ${pitch} yaw ${yaw} zoom ${zoom} (${P.map((v) => v.toFixed(1)).join(', ')}) — game | faces (red = back face seen) | back faces drawn`.slice(0, 150), 4, H + 14);
  return { url: out.toDataURL('image/png'), zoom, faultPx, at: [Math.round(at[0] - x0), Math.round(at[1] - y0)] };
}

// ------------------------------------------------------------------ the negative control (tests/faces-audit.test.mjs)

/**
 * A tiny scene at the game camera (ortho, pitch 40, yaw 15, zoom 2: 80 px/m): an open box (top missing: we look into
 * it, its inner faces are back faces), a quad with inverted winding (facing away from the camera), a correct closed
 * box, a DoubleSide leaf card turned away, and a two-sided sheet built as two opposite quads (coincident). Runs the
 * view analysis and reports the fault / allowed pixels per object. Uses the game's WebGLRenderer.
 */
export function synthetic(renderer, o = {}) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
  const std = (c, side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color: c, side, roughness: 0.8 });
  const put = (mesh, name, x, z) => { mesh.name = name; mesh.position.x += x; mesh.position.z += z; scene.add(mesh); return mesh; };
  // ground (front-facing, closed from above)
  put(new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), std(0x667755)), 'ground', 0, 0);
  // 1 open box: a box without its top (+y) face group
  const ob = new THREE.BoxGeometry(2, 2, 2);
  const idx = ob.index.array, keep = [];
  for (const gr of ob.groups) if (gr.materialIndex !== 2) for (let k = gr.start; k < gr.start + gr.count; k++) keep.push(idx[k]);
  ob.setIndex(keep); ob.clearGroups(); ob.translate(0, 1, 0);
  put(new THREE.Mesh(ob, std(0xaa7744)), 'open_box', -4, 0);
  // 2 inverted-winding quad: a vertical wall facing the camera, its triangles' winding reversed
  const iq = new THREE.PlaneGeometry(2.5, 2).translate(0, 1, 0);
  iq.setIndex([...iq.index.array].reverse());
  const yaw = ((o.yaw ?? 15) * Math.PI) / 180;
  const inv = put(new THREE.Mesh(iq, std(0x4477aa)), 'inverted_quad', -0.5, 0);
  inv.rotation.y = yaw; // faces the camera's direction (the plane's +z normal turned to the camera; reversed: away)
  // 3 correct closed box
  put(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2).translate(0, 1, 0), std(0x999999)), 'closed_box', 3, 0);
  // 4 DoubleSide leaf card turned away from the camera
  const leaf = put(new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6).translate(0, 0.8, 0), std(0x448833, THREE.DoubleSide)), 'leaf_card', 6.5, 0);
  leaf.rotation.y = yaw + Math.PI;
  // 5 two-sided sheet: two coincident opposite quads (single-sided), the honest thin wall
  const s1 = new THREE.PlaneGeometry(2, 1.5).translate(0, 0.75, 0), s2 = s1.clone();
  s2.setIndex([...s2.index.array].reverse());
  const sheetA = put(new THREE.Mesh(s1, std(0xbb5555)), 'sheet_front', 2.5, 4);
  const sheetB = put(new THREE.Mesh(s2, std(0xbb5555)), 'sheet_back', 2.5, 4);
  sheetA.rotation.y = sheetB.rotation.y = yaw;
  scene.updateMatrixWorld(true);
  // the game camera: orthographic, pitch 40, yaw 15, zoom 2 (80 px/m) on a 1280×800 view, distance 150
  const w = 1280, h = 800, ppm = 80, e = (40 * Math.PI) / 180;
  const cam = new THREE.OrthographicCamera(-w / 2 / ppm, w / 2 / ppm, h / 2 / ppm, -h / 2 / ppm, 1, 700);
  const target = new THREE.Vector3(o.tx ?? 1, 0, o.tz ?? 1);
  cam.position.copy(target).add(new THREE.Vector3(Math.sin(yaw) * Math.cos(e), Math.sin(e), Math.cos(yaw) * Math.cos(e)).multiplyScalar(150));
  cam.lookAt(target);
  cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  ST.reg = null; // fresh ids
  const restore = session(renderer, scene);
  let res;
  try { res = analyzeView(renderer, scene, cam, { w, h, minPx: 4 }); } finally { restore(); }
  const R = reg();
  const per = {};
  const T = RT;
  for (let i = 0; i < T.N; i++) {
    const c = T.dec.cls[i];
    if (c < 1) continue;
    const name = R.info[T.dec.id[i]]?.mesh.name ?? '?';
    const e2 = (per[name] ||= { front: 0, fault: 0, allowed: 0 });
    if (c === 1) e2.front++; else if (c === 2) e2.fault++; else e2.allowed++;
  }
  const faults = res.faults.map((f) => ({ name: R.info[f.id]?.mesh.name, px: f.px, visible: f.visible, point: f.point }));
  const desc = describe(res.faults.map((f) => ({ id: f.id, point: f.point, best: { pitch: 40, yaw: o.yaw ?? 15 } })));
  ST.reg = null;
  return { per, faults, voidPx: res.counts[0], describe: desc };
}

// ------------------------------------------------------------------ triage close-ups

/** Faces pass with only `mesh` drawn (everything else hidden): RGBA image data of the classes (FAULT red, front grey). */
function isolatedFaces(game, mesh, cam, T) {
  const scene = game.renderer.scene, r = game.renderer.renderer;
  const hidden = [];
  scene.traverseVisible((o) => { if (o.isMesh && o !== mesh) hidden.push(o); });
  for (const o of hidden) o.visible = false;
  const restore = session(r, scene);
  try { renderFaces(r, scene, cam, T); } finally { restore(); for (const o of hidden) o.visible = true; }
  return C.decodeFaces(T.u8, T.w, T.h, {});
}

/**
 * A triage close-up of a defect (its draw id `d.id` from this page's sweep, or found again by `d.path` + `d.mat`): a
 * 2 × 2 sheet — the game frame | the face classes of the whole scene (best pitch / yaw) | the faulty mesh alone at
 * that view | the faulty mesh alone from the opposite yaw (front faces shaded by their facing, back faces red).
 * @returns {{url:string, mesh:string, path:string}}
 */
export function inspect(game, d, o = {}) {
  const R = reg();
  let inf = d.id != null ? R.info[d.id] : null;
  if (!inf || (d.path && inf.path !== d.path)) {
    // find the mesh by path (+ material name) in the current scene
    game.renderer.scene.traverse((x) => {
      if (inf || !x.isMesh) return;
      const mi = meshInfo(x);
      if (mi.path !== d.path) return;
      const ms = Array.isArray(x.material) ? x.material : [x.material];
      const m = ms.find((mm) => !d.mat || matName(mm) === d.mat || mm.name === d.mat) || ms[0];
      const rec = recOf(x, m);
      inf = R.info[rec.id] || { mesh: x, mat: m, path: mi.path };
    });
  }
  if (!inf) return { url: null, mesh: null, path: d.path };
  const zoom = o.zoom ?? cropZoom(d);
  const pitch = o.pitch ?? d.best.pitch, yaw = o.yaw ?? d.best.yaw;
  const W = o.w ?? 420, H = o.h ?? 280;
  const vw = game.cameraController.width || 1280, vh = game.cameraController.height || 800;
  const T = targets(vw, vh);
  const at = (cam) => toPx(cam, d.point, vw, vh);
  const crop = (cam) => { const p = at(cam); return [Math.round(Math.max(0, Math.min(vw - W, p[0] - W / 2))), Math.round(Math.max(0, Math.min(vh - H, p[1] - H / 2))), p]; };
  const viewAt = (yw) => {
    const dir = viewDir(pitch, yw), P = d.point, k = P[1] / -dir.y;
    return gameView(game, { pitch, yaw: yw, zoom, x: P[0] + dir.x * k, z: P[2] + dir.z * k });
  };
  const out = document.createElement('canvas');
  out.width = W * 2 + 6; out.height = H * 2 + 40;
  const cx = out.getContext('2d');
  cx.fillStyle = '#111'; cx.fillRect(0, 0, out.width, out.height);
  const paint = (F, real, x0, y0, ox, oy, mode) => {
    const im = cx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y0 + y) * T.w + (x0 + x), q = (y * W + x) * 4, c = F.cls[i];
      let col;
      if (mode === 'scene') { const p = i * 3, lum = (real[p] + real[p + 1] + real[p + 2]) / 3; col = c === 2 ? [255, 30, 20] : c === 3 ? [40, 90, 255] : c === 4 ? [0, 220, 220] : c === 0 ? [255, 0, 255] : [lum * 0.7, lum * 0.7, lum * 0.7]; }
      else col = c === 2 ? [255, 30, 20] : c === 1 ? [170, 175, 185] : c === 3 ? [40, 90, 255] : c === 4 ? [0, 220, 220] : [24, 24, 28];
      im.data[q] = col[0]; im.data[q + 1] = col[1]; im.data[q + 2] = col[2]; im.data[q + 3] = 255;
    }
    cx.putImageData(im, ox, oy);
  };
  // 1 + 2: the game frame and the scene's classes at the best view
  let g = viewAt(yaw);
  const src = game.renderer.renderer.domElement, kk = src.width / vw;
  let [x0, y0, p] = crop(g.cam);
  cx.drawImage(src, x0 * kk, y0 * kk, W * kk, H * kk, 0, 0, W, H);
  const scene = game.renderer.scene, r = game.renderer.renderer;
  let restore = session(r, scene);
  try {
    renderFaces(r, scene, g.cam, T);
    const F = C.decodeFaces(T.u8, T.w, T.h, {});
    const real = renderReal(r, scene, g.cam, T, T.real);
    paint(F, real, x0, y0, W + 6, 0, 'scene');
  } finally { restore(); }
  const ring = (ox, oy, pp, xx, yy) => { cx.strokeStyle = '#ffd400'; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(ox + pp[0] - xx, oy + pp[1] - yy, 10, 0, Math.PI * 2); cx.stroke(); };
  ring(0, 0, p, x0, y0); ring(W + 6, 0, p, x0, y0);
  // 3: the mesh alone at the best view
  const F3 = isolatedFaces(game, inf.mesh, g.cam, T);
  paint(F3, null, x0, y0, 0, H + 20, 'iso');
  ring(0, H + 20, p, x0, y0);
  // 4: the mesh alone from the opposite yaw
  g = viewAt((yaw + 180) % 360);
  [x0, y0, p] = crop(g.cam);
  const F4 = isolatedFaces(game, inf.mesh, g.cam, T);
  paint(F4, null, x0, y0, W + 6, H + 20, 'iso');
  ring(W + 6, H + 20, p, x0, y0);
  game.render(0, 1);
  cx.font = '11px sans-serif'; cx.fillStyle = '#eee';
  cx.fillText(`${o.label ?? ''} ${inf.path}`.slice(0, 120), 4, H + 13);
  cx.fillText(`${matName(inf.mat)} (${inf.side}) — pitch ${pitch} yaw ${yaw} zoom ${zoom} | alone | alone from yaw ${(yaw + 180) % 360}  (${d.point.map((v) => v.toFixed(1)).join(', ')})`.slice(0, 150), 4, 2 * H + 34);
  return { url: out.toDataURL('image/png'), mesh: inf.mesh.name, path: inf.path };
}
