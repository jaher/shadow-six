/**
 * Engine post passes (realism-pipeline §3.3, design-spec §2.4):
 *  - SanitizePass: rgb = isnan||isinf ? 0 : clamp(rgb, -0.3·max(rgb), 64) (bounded wide-gamut negatives kept). Guard against NaN/Inf black frames spreading
 *    through bloom (~0.05 ms). Runs on the linear HDR buffer before bloom and tone mapping.
 *  - XRayPass: commandos hidden behind roofs/trees/walls drawn as a flat muted team-colour silhouette at 35 %
 *    (a second draw of their meshes with depthFunc GreaterDepth against the world depth). Enemies are never
 *    x-rayed. Runs in the world buffer right after the world/decal render (depth still bound). It first draws
 *    the XRAY_LAYER objects of the decal scene with their own materials (the muted selection-ring/path ghosts
 *    of render/selection.js, GreaterDepth + margin), so a hidden selected commando keeps a visible ring. Each
 *    unit's silhouette draw is wrapped in a GPU occlusion query → isHidden(root) (is he x-rayed right now?), which
 *    arms his ring ghost only while he is actually hidden. A commando with any part directly visible gets no
 *    silhouette at all: a probe draw (writes off, LessEqual depth against the same world depth, same queries)
 *    records per root whether any fragment reaches the visible surface, and the silhouette is reserved for a
 *    commando the player cannot see at all — a partly visible commando reads as himself in every mode.
 *  - makeLUTTexture: RGBA8 Data3DTexture for the display-referred grade inside OutputPass.
 * @module engine/post-passes
 */
import * as THREE from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const SanitizeShader = {
  name: 'SanitizeShader',
  uniforms: {
    tDiffuse: { value: null }, uMax: { value: 64.0 },
    tFx: { value: null }, fxArea: { value: new THREE.Vector4() },
    tDepth: { value: null }, haze: { value: 0 }, air: { value: new THREE.Color() },
    invProjection: { value: new THREE.Matrix4() }, toWorld: { value: new THREE.Matrix3() },
    toSun: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv;
    uniform highp sampler2D tDepth;
    uniform sampler2D tFx; uniform vec4 fxArea;
    uniform float haze;
    uniform vec3 air, toSun;
    uniform mat4 invProjection;
    uniform mat3 toWorld;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      bvec3 bad = bvec3(isnan(c.r) || isinf(c.r), isnan(c.g) || isinf(c.g), isnan(c.b) || isinf(c.b));
      if (any(bad)) c.rgb = vec3(0.0);
      float a = (isnan(c.a) || isinf(c.a)) ? 1.0 : c.a;
      // keep a bounded negative component (<= 30 % of the brightest one): wide-gamut emission (the VFX fire
      // ramp) is authored slightly outside sRGB so AgX, which works in Rec.2020, keeps it saturated
      float hi = max(max(c.r, c.g), c.b);
      c.rgb = clamp(c.rgb, -0.3 * max(hi, 0.0), uMax);
      // Low mist above the ground, thinning towards rooftops. Derive height
      // relative to the local horizon so it also works on raised plateaux.
      // Never veil the sky, the nearby squad, or bright fire and lamps.
      if (haze > 0.) {
        float depth = texture2D(tDepth,vUv).r;
        if (depth < 1.) {
          vec4 v = invProjection*vec4(vUv*2.-1.,depth*2.-1.,1.);
          vec3 offset = toWorld*(v.xyz/v.w);
          float along = max(0.,dot(normalize(offset),toSun));
          float low = 1.-smoothstep(-2.,10.,offset.y);
          float weight = haze*low*smoothstep(9.,55.,-v.z/v.w)*(1.-smoothstep(.85,2.,hi));
          // This depth belongs to the opaque background. A roof behind a smoke
          // cloud must not stamp its silhouette onto the front of the cloud.
          if (all(greaterThanEqual(vUv,fxArea.xy)) && all(lessThan(vUv,fxArea.zw))) {
            weight *= 1.-texture2D(tFx,vUv).a;
          }
          vec3 glow = air * (vec3(.86,.95,1.1)+vec3(.68,.38,.08)*pow(along,8.));
          c.rgb = mix(c.rgb, glow, weight);
        }
      }
      gl_FragColor = vec4(c.rgb,a);
    }`,
};

/** NaN/Inf guard + HDR clamp (realism §3.3 step 5). */
export class SanitizePass extends ShaderPass {
  constructor(max = 64, engine = null) {
    super(SanitizeShader);
    this.material.uniforms.uMax.value = max;
    this.engine = engine;
  }

  render(renderer, write, read, dt, mask) {
    const r = this.engine, cam = r?.camera, u = this.uniforms;
    u.haze.value = 0;
    u.tDepth.value = null;
    u.tFx.value = null;
    u.fxArea.value.set(0, 0, 0, 0);
    if (cam?.isPerspectiveCamera && r.scene.fog) {
      // A GTAO swap discards depth. Its in-place blend keeps world depth
      // and WaterPass also restores depth after the surface draw.
      const p = r.passes;
      const depth = p.ao?.enabled && p.ao.needsSwap && !p.lateDecals ? p.ao.depthTexture : read.depthTexture;
      if (depth) {
        u.tDepth.value = depth;
        const fx = p.vfx;
        if (fx?.enabled && fx.drawn && fx.hasSmoke) {
          const area = fx.rect;
          u.tFx.value = fx.fxRT.texture;
          u.fxArea.value.set(area.x / read.width, area.y / read.height,
            (area.x + area.z) / read.width, (area.y + area.w) / read.height);
        }
        u.haze.value = .23 * THREE.MathUtils.smoothstep(cam.fov, 18, 48);
        u.air.value.copy(r.scene.fog.color);
        u.toSun.value.copy(r.sunDir);
        u.invProjection.value.copy(cam.projectionMatrixInverse);
        u.toWorld.value.setFromMatrix4(cam.matrixWorld);
      }
    }
    super.render(renderer, write, read, dt, mask);
  }
}

/** Camera layer reserved for the x-ray draw (meshes of x-rayed units get it enabled). */
export const XRAY_LAYER = 7;

function chainVisible(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * Silhouettes for occluded friendly units. getTargets() → Object3D roots (the commandos' render proxies).
 * Only a root with no directly visible part is silhouetted (visibility probe in render()); a partly visible
 * commando keeps his real materials everywhere — the ghost is for a man the player cannot see at all.
 * `margin` (m): parts less than this far behind the visible surface are not drawn (the unit's own limbs,
 * feet in uneven ground), implemented as a depth polygon offset toward the camera.
 * Look (art review): a dark team-green fill with a bright rim (matcap on the view-space normal), so the
 * silhouette reads on white snow roofs *and* on dark roofs / brick; a flat pale tint vanished on snow.
 */
export class XRayPass extends Pass {
  constructor(scene, camera, getTargets, { color = 0x1d3d12, rim = 0xc8ff90, opacity = 0.95, margin = 0.6 } = {}, decalScene = null) {
    super();
    this.scene = scene;
    /** Ground-decal scene whose XRAY_LAYER objects (selection ring/path ghosts) are drawn first, with their own materials. */
    this.decalScene = decalScene;
    this.camera = camera;
    this.getTargets = getTargets;
    this.margin = margin;
    this.needsSwap = false;
    this.material = new THREE.MeshMatcapMaterial({
      matcap: xrayMatcap(color, rim), transparent: true, opacity, depthTest: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
      fog: false, toneMapped: true, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8000,
    });
    this.material.name = 'xray-silhouette';
    // visibility probe: the same meshes drawn with every write off and LessEqual depth — a fragment that reaches
    // the stored world depth is a part of the commando the player can actually see (see render()).
    this.probeMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false,
    });
    this.probeMaterial.name = 'xray-visibility-probe';
    this.drawn = 0;
    /** root → true when some of it was drawn as a silhouette in the last resolved frame (see isHidden). */
    this.hidden = new WeakMap();
    /** root → true when the visibility probe found part of it at the visible surface in the last resolved frame. */
    this.seenVisible = new WeakMap();
    this._pending = [];
    this._pool = [];
    this._probe = null;
    this._noQueries = false;
    this._roots = new WeakMap(); // mesh → target root
    this._hooked = new WeakSet();
  }

  render(renderer, writeBuffer, readBuffer) {
    this.drawn = 0;
    // The margin is linear in the tactical depth buffer. In perspective it
    // can reveal a squadmate through the followed man's face. Retire the
    // layer via the normal removal path, including outstanding query state.
    const tactical = !this.camera.isPerspectiveCamera;
    const friends = tactical ? this.getTargets?.() || [] : [];
    const orders = tactical ? this.getOrders?.() : null;
    const roots = orders?.length ? friends.concat(orders) : friends;
    // a root dropped from the targets (dead, buried, a Sapper in a bunker's open trench) leaves the x-ray layer: the
    // layer bit set on his meshes would draw him on (the pass renders by layer, not by the target list)
    const now = new Set();
    for (const r of roots) if (r) now.add(r);
    if (this._live) for (const r of this._live) if (!now.has(r)) {
      r.traverse(o => { if (o.isMesh) o.layers.disable(XRAY_LAYER); });
      this.hidden.delete(r);
      this.seenVisible.delete(r);
      // A room order may end while queries for the last view are outstanding.
      // Retire those samples even if the player immediately selects him again.
      for (const batch of this._pending) for (const sample of batch.list)
        if (sample.root === r) sample.root = null;
    }
    this._live = now;
    let n = 0;
    for (const r of roots) {
      if (!r || !chainVisible(r)) continue;
      // `userData.noXray`: rigid props on characters (weapons, kit) — a shouldered rifle held in front of the chest
      // shows as a green silhouette through its own owner in some poses
      r.traverse((o) => {
        if (!o.isMesh || o.userData.noXray) return;
        o.layers.enable(XRAY_LAYER);
        this._roots.set(o, r); // not userData: clones (character LOD/instancing) would copy / serialise it
        if (!this._hooked.has(o)) this._hookProbe(o);
      });
      n++;
    }
    const gl = (this._gl = renderer.getContext());
    this._resolveProbes(gl);
    if (!n) return;
    // the scene lights join the x-ray layer: a light set that differs from the main pass bumps three's lights-state
    // version, and every lit material then recomputes its program parameters in the next pass (per frame, per material)
    if (!this._lightScan || ++this._lightScan > 30 || this.scene.children.length !== this._lightKids) {
      this._lightScan = 1;
      this._lightKids = this.scene.children.length;
      const lit = (this._litTops ||= new Set());
      lit.clear();
      for (const top of this.scene.children) top.traverse((o) => { if (o.isLight) { o.layers.enable(XRAY_LAYER); lit.add(top); } });
    }
    const cam = this.camera;
    // margin in depth-buffer units (24-bit, linear depth for the orthographic game camera)
    const range = Math.max(1, (cam.far ?? 1000) - (cam.near ?? 0.1));
    this.material.polygonOffsetUnits = -Math.min(1e6, (this.margin / range) * 16777216 * (cam.isOrthographicCamera ? 1 : 0.02));
    const s = this.scene;
    const prevMask = cam.layers.mask, prevOverride = s.overrideMaterial, prevBg = s.background;
    const prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.autoUpdate;
    cam.layers.set(XRAY_LAYER);
    s.background = null;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    // only the targets' top-level subtrees (and those holding lights: same light set as the main pass) are walked:
    // three would otherwise visit every node of the scene to find the few on the x-ray layer
    const keep = (this._keep ||= new Set()), hid = (this._hid ||= []);
    keep.clear(); hid.length = 0;
    for (const r of roots) { let t = r; while (t?.parent && t.parent !== s) t = t.parent; if (t?.parent === s) keep.add(t); }
    for (const top of s.children) if (top.visible && !keep.has(top) && !top.isLight && !this._litTops?.has(top)) { top.visible = false; hid.push(top); }
    const gated = [], tinted = this._tinted ||= [];
    try {
      // visibility probe first (writes off, LessEqual depth): any fragment reaching the visible surface marks its
      // root as seen — results resolve a frame or two later, like isHidden's. A seen commando leaves the silhouette
      // draw for this frame, so wherever part of him can be seen he renders with his real materials; only a
      // commando with no visible part at all keeps the ghost (his silhouette queries still run, below).
      if (!this._noQueries) {
        this._probe = { gl, list: [], active: null };
        s.overrideMaterial = this.probeMaterial;
        try { renderer.render(s, cam); } finally { this._collectProbe(true); }
      }
      for (const r of roots) {
        if (this.seenVisible.get(r) !== true) continue;
        this.hidden.set(r, false); // a gated root draws no silhouette: isHidden must not go stale-true off old queries
        r.traverse((o) => { if (o.isMesh && o.layers.isEnabled(XRAY_LAYER)) { o.layers.disable(XRAY_LAYER); gated.push(o); } });
      }
      // decal ghosts first (the selection ring under a hidden commando), so his silhouette draws over them
      if (this.decalScene?.children.length) renderer.render(this.decalScene, cam);
      if (!this._noQueries) this._probe = { gl, list: [], active: null };
      s.overrideMaterial = this.material;
      // Render the marked captive in the order colour, using the same
      // depth margin and visibility queries as the squad. No extra scene
      // pass. Leave the original surfaces on anyone even partly in view.
      if (orders?.length) {
        if (!this.orderMaterial) {
          const m = this.orderMaterial = this.material.clone();
          m.name = 'xray-captive';
          m.matcap = xrayMatcap(0x12314f, 0x85eaff);
          m.allowOverride = false;
        }
        this.orderMaterial.polygonOffsetUnits = this.material.polygonOffsetUnits;
        for (const r of orders) r.traverseVisible(o => {
          if (o.isMesh && o.layers.isEnabled(XRAY_LAYER)) {
            tinted.push(o, o.material);
            o.material = this.orderMaterial;
          }
        });
      }
      renderer.render(s, cam);
    } finally {
      while (tinted.length) {
        const old = tinted.pop();
        tinted.pop().material = old;
      }
      for (const o of gated) o.layers.enable(XRAY_LAYER);
      gated.length = 0;
      for (const top of hid) top.visible = true;
      hid.length = 0;
      renderer.shadowMap.autoUpdate = prevShadow;
      renderer.autoClear = prevAuto;
      s.background = prevBg;
      s.overrideMaterial = prevOverride;
      cam.layers.mask = prevMask;
      this._collectProbe(false);
    }
    this.drawn = n;
  }

  /**
   * Is (part of) this unit currently drawn as an x-ray silhouette, i.e. hidden behind something by more than the
   * margin? From GPU occlusion queries on the silhouette draws (results lag a frame or two; WebGL 1: always true).
   * The selection ring's x-ray ghost is shown only then (render/selection.js), so a ring whose commando stands in
   * plain view is covered by a truck/roof in front of it like any ground decal.
   * @param {THREE.Object3D} root
   */
  isHidden(root) {
    return this._noQueries ? true : this.hidden.get(root) === true;
  }

  /** Wrap a mesh's render hooks: while the pass draws it, its silhouette draw is bracketed by an occlusion query. */
  _hookProbe(o) {
    const pass = this, before = o.onBeforeRender, after = o.onAfterRender;
    this._hooked.add(o);
    o.onBeforeRender = function (...a) {
      before.apply(this, a);
      const p = pass._probe, root = p && pass._roots.get(this);
      if (!root || p.active) return;
      const q = pass._pool.pop() || p.gl.createQuery();
      p.gl.beginQuery(p.gl.ANY_SAMPLES_PASSED_CONSERVATIVE, q);
      p.active = q;
      p.list.push({ q, root });
    };
    o.onAfterRender = function (...a) {
      const p = pass._probe;
      if (p?.active) { p.gl.endQuery(p.gl.ANY_SAMPLES_PASSED_CONSERVATIVE); p.active = null; }
      after.apply(this, a);
    };
  }

  /** Close out the armed probe batch (vis = the visibility probe, otherwise the silhouette draw) and queue it. */
  _collectProbe(vis) {
    const p = this._probe;
    if (!p) return;
    if (p.active) p.gl.endQuery(p.gl.ANY_SAMPLES_PASSED_CONSERVATIVE); // a draw threw between the hooks
    if (p.list.length) this._pending.push({ list: p.list, vis });
    this._probe = null;
    while (this._pending.length > 6) for (const e of this._pending.shift().list) p.gl.deleteQuery(e.q);
  }

  /** Read back finished query batches (oldest first) into `hidden` (silhouette) / `seenVisible` (probe). */
  _resolveProbes(gl) {
    if (typeof gl.createQuery !== 'function') { this._noQueries = true; return; }
    const seen = new Map(), seenVis = new Map();
    while (this._pending.length) {
      const batch = this._pending[0], list = batch.list;
      if (!gl.getQueryParameter(list[list.length - 1].q, gl.QUERY_RESULT_AVAILABLE)) break;
      this._pending.shift();
      const acc = batch.vis ? seenVis : seen;
      for (const e of list) {
        this._pool.push(e.q);
        if (!e.root) continue;
        const any = !!gl.getQueryParameter(e.q, gl.QUERY_RESULT);
        acc.set(e.root, (acc.get(e.root) || false) || any);
      }
    }
    for (const [root, v] of seen) this.hidden.set(root, v);
    for (const [root, v] of seenVis) this.seenVisible.set(root, v);
  }

  dispose() {
    const gl = this._gl;
    if (gl) for (const q of [...this._pending.flatMap((b) => b.list).map((e) => e.q), ...this._pool]) gl.deleteQuery(q);
    this._pending = []; this._pool = [];
    this.material.matcap?.dispose();
    this.orderMaterial?.matcap.dispose();
    this.orderMaterial?.dispose();
    this.material.dispose();
    this.probeMaterial.dispose();
  }
}

/**
 * Rim matcap for the x-ray silhouette: `fill` inside, blending to `rim` (and to full alpha) toward the
 * silhouette edge (matcap radius = view-space normal xy). Colours are sRGB hex like the config. @returns {THREE.DataTexture}
 */
export function xrayMatcap(fill, rim, { size = 64, a0 = 0.75, edge = 0.55 } = {}) {
  const d = new Uint8Array(size * size * 4);
  const f = new THREE.Color(fill), r = new THREE.Color(rim), c = new THREE.Color(), rgb = { r: 0, g: 0, b: 0 };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const t = Math.min(1, Math.hypot(((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1));
      const k = Math.pow(Math.max(0, (t - edge) / (1 - edge)), 1.5);
      c.copy(f).lerp(r, k).getRGB(rgb, THREE.SRGBColorSpace);
      const o = (j * size + i) * 4;
      d[o] = Math.round(rgb.r * 255); d[o + 1] = Math.round(rgb.g * 255); d[o + 2] = Math.round(rgb.b * 255);
      d[o + 3] = Math.round(255 * (a0 + (1 - a0) * k));
    }
  }
  const tex = new THREE.DataTexture(d, size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** RGBA8 lattice (red fastest) → Data3DTexture for the output shader. */
export function makeLUTTexture(data, size) {
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
