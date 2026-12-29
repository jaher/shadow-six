/**
 * World-space deformable-ground trail system (terrain final).
 *  - GPU: deformation RT (RG16F: R rut depth, G berm) over the whole map + a quarter-resolution flatten RT (R16F,
 *    grass push-down). Stamps = instanced oriented quads, MAX blending. Fading = in-place multiply blend every
 *    `fadeInterval` s with per-layer lives from the splat (no ping-pong copy): 4.1 B/px instead of 16 B/px.
 *  - CPU: ring buffer of trail records for gameplay (guards following footprints in snow/sand).
 *  - High-level API (grafted from T-A): 'vehicle' stamps every wheel / track (dual rear tyres, half-tracks),
 *    'walker' auto-alternates boot prints, onSpray hook for dust / mud / snow spray VFX.
 * Heading: facing = (cos h, sin h) in (x, z) (docs/ARCHITECTURE.md).
 * @module terrain-final/trails
 */
import * as THREE from 'three';
import { STAMP_VERT, STAMP_FRAG, FADE_VERT, FADE_FRAG } from './trails-glsl.js';
import { due, runSync } from '../../engine/slice.js';

export const TRAIL_KINDS = { tire: 0, track: 1, foot: 2, crawl: 3, drag: 4, crater: 5, flatten: 6, melt: 5, paw: 7 }; // melt = a soft bowl, no berm (blood on snow)
// defaults per kind: feature width (m), quad width factor, depth, berm, min spacing for CPU records (m)
const KIND_DEF = {
  tire: { fw: 0.26, qw: 1.9, depth: 0.85, berm: 0.8, rec: 0.6 },
  track: { fw: 0.52, qw: 1.8, depth: 1.1, berm: 0.9, rec: 0.6 },
  foot: { fw: 0.2, qw: 1.0, len: 0.34, depth: 0.75, berm: 0.5, rec: 0 },
  crawl: { fw: 0.6, qw: 1.7, depth: 0.55, berm: 0.4, rec: 0.4 },
  drag: { fw: 0.42, qw: 1.7, depth: 0.7, berm: 0.4, rec: 0.4 },
  crater: { fw: 2.0, qw: 1.8, depth: 1.4, berm: 1.0, rec: 0 },
  flatten: { fw: 0.8, qw: 1.0, depth: 0, berm: 0, rec: 1e9 },
  melt: { fw: 0.5, qw: 1.8, depth: 0.1, berm: 0, rec: 1e9 },
  paw: { fw: 0.06, qw: 1.5, len: 0.07, depth: 0.7, berm: 0.4, rec: 0 },
};
/**
 * Animal prints (kind 'paw'; user: "Dog is leaving human footprints"). Style → the shader's print shape (trails-glsl.js):
 * 1 dog (four oval toe pads + claw marks round a rounded-triangle main pad), 2 big cat (no claws, three-lobed main
 * pad, wider than long), 3 bird (three thin toes forward, a hind toe), 4 ostrich (two toes).
 */
export const PAW_STYLE = { dog: 1, lion: 2, cat: 2, bird: 3, chicken: 3, crow: 3, gull: 3, ostrich: 4 };
/**
 * Gaits of the animals that have no measured skeleton (the BCD placeholders; a dog before its GLB is built): one cycle
 * of `L` m, each footfall [cycle phase, right offset (m), forward offset (m) of the print from the body centre, fore],
 * and the print size (m, width × length; fore / hind). The dog's are its real clips' (dogkit measurePawContacts on
 * dog_a: the walk's hind paw lands ~13 cm past its fore print, the trot in diagonal pairs with each hind paw ~8 cm
 * behind its fore print, the gallop's four in a group).
 */
export const ANIMAL_GAITS = {
  dog: {
    walk: { L: 0.51, feet: [[0.01, -0.074, -0.155, 0], [0.43, 0.068, 0.27, 1], [0.51, 0.076, -0.155, 0], [0.93, -0.065, 0.269, 1]] },
    trot: { L: 0.86, feet: [[0.04, 0.076, -0.149, 0], [0.07, -0.065, 0.331, 1], [0.54, -0.074, -0.151, 0], [0.57, 0.068, 0.331, 1]] },
    run: { L: 1.35, feet: [[0, 0.076, -0.169, 0], [0.06, -0.074, -0.147, 0], [0.49, 0.068, 0.364, 1], [0.56, -0.065, 0.377, 1]] },
    fore: [0.055, 0.068], hind: [0.062, 0.066], trotAt: 0.8, runAt: 2,
  },
  lion: {
    walk: { L: 1.05, feet: [[0, -0.13, -0.3, 0], [0.27, 0.12, 0.6, 1], [0.5, 0.13, -0.3, 0], [0.77, -0.12, 0.6, 1]] },
    run: { L: 3.2, feet: [[0, -0.13, -0.15, 0], [0.42, 0.12, 0.8, 1], [0.5, -0.12, 0.8, 1], [0.92, 0.13, -0.15, 0]] },
    fore: [0.125, 0.115], hind: [0.11, 0.105],
  },
  ostrich: { walk: { L: 1.8, feet: [[0, -0.12, 0, 1], [0.5, 0.12, 0, 1]] }, run: { L: 5, feet: [[0, -0.1, 0, 1], [0.5, 0.1, 0, 1]] }, fore: [0.11, 0.19] },
  chicken: { walk: { L: 0.26, feet: [[0, -0.035, 0, 1], [0.5, 0.035, 0, 1]] }, run: { L: 0.5, feet: [[0, -0.03, 0, 1], [0.5, 0.03, 0, 1]] }, fore: [0.06, 0.065] },
};
/** Quad margin round an animal print (its berm), × the print size. */
const PAW_PAD = 1.5;
const MAX_BATCH = 4096;
/** 0 → 1 smoothstep of a clamped ramp (pre-trampled lines fading in / out over their ends). */
const smoothRamp = (t) => { const u = t <= 0 ? 0 : t >= 1 ? 1 : t; return u * u * (3 - 2 * u); };
/** Mulberry32 (pre-trampled walkers: the same prints every load, and after a lost context). */
function seededRandom(seed) {
  let a = (Math.floor(seed) >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/**
 * Visual life multiplier per splat layer for the fade pass: layer 5 is every palette's road (the snow palette's
 * compacted road slush): wheel ruts there last 4× longer than in the open (a road keeps its ruts; the pre-trampled lanes
 * stay readable through the mission). The gameplay records keep the material's own life (materialAt).
 */
const ROAD_KEEP = [1, 1, 1, 1, 1, 4, 1, 1];
/** Vehicle layouts: track (m, wheel centre to centre), wheelbase, tyre width, rear dual tyres, tracked rear. */
export const VEHICLE_TYPES = {
  car: { track: 1.45, wb: 2.6, tire: 0.2, load: 0.7 },
  jeep: { track: 1.25, wb: 2.05, tire: 0.2, load: 0.6 },
  truck: { track: 1.8, wb: 3.6, tire: 0.26, dualRear: true, load: 1 },
  motorcycle: { track: 0, wb: 1.4, tire: 0.12, load: 0.45 },
  halftrack: { track: 1.75, wb: 3.2, tire: 0.26, rearTrack: 0.32, load: 1.05 },
  tank: { track: 2.3, wb: 0, trackW: 0.52, tracked: true, load: 1.25 },
};

export class TrailSystem {
  /**
   * @param {THREE.WebGLRenderer} gl
   * @param {{width:number, depth:number, pxPerM?:number, splatA:THREE.Texture, splatB:THREE.Texture,
   *   tau:number[], materialAt:(x:number,z:number)=>{soft:number, visible:number, tau:number, name:string}}} o
   */
  constructor(gl, o) {
    this.gl = gl;
    this.W = o.width; this.D = o.depth;
    this.pxPerM = o.pxPerM || 16;
    this.materialAt = o.materialAt;
    this.onSpray = o.onSpray || null;
    /** Visual footfall hook ({id, x, z, yaw, side, length, width, material, snow}): bloody boot prints (render/blood). */
    this.onStep = null;
    const w = Math.min(4096, Math.ceil(this.W * this.pxPerM)), h = Math.min(4096, Math.ceil(this.D * this.pxPerM));
    const mk = (ww, hh, fmt) => new THREE.WebGLRenderTarget(ww, hh, {
      type: THREE.HalfFloatType, format: fmt, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    this.rtDef = mk(w, h, THREE.RGFormat);                                   // must-fix 10: RG16F, single buffer
    this.rtFlat = mk(Math.ceil(w / 4), Math.ceil(h / 4), THREE.RedFormat);  // grass flatten at 1/4 res
    this.texel = new THREE.Vector2(1 / w, 1 / h);
    this.memoryBytes = w * h * 4 + Math.ceil(w / 4) * Math.ceil(h / 4) * 2;
    this._clearTargets();

    // stamp batch
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BATCH * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BATCH * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aParam = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BATCH * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aExtra = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BATCH * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPosDir', this.aPos); g.setAttribute('iSize', this.aSize); g.setAttribute('iParam', this.aParam); g.setAttribute('iExtra', this.aExtra);
    g.instanceCount = 0;
    this.stampMat = new THREE.ShaderMaterial({
      vertexShader: STAMP_VERT, fragmentShader: STAMP_FRAG,
      // uTexelM: the RT texel (m, coarser axis): an animal print smaller than a few texels is stamped as its outline
      uniforms: { uMapSize: { value: new THREE.Vector2(this.W, this.D) }, uFlat: { value: 0 }, uTexelM: { value: Math.max(this.W / w, this.D / h) } },
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    this.stampMesh = new THREE.Mesh(g, this.stampMat);
    this.stampMesh.frustumCulled = false;
    this.stampScene = new THREE.Scene();
    this.stampScene.add(this.stampMesh);
    this.cam = new THREE.Camera();
    this.nBatch = 0;

    // fade pass: in-place multiply (dst *= src)
    const tau = (o.tau || new Array(8).fill(600)).map((t, k) => t * (o.keep?.[k] ?? ROAD_KEEP[k]));
    this.fadeMat = new THREE.ShaderMaterial({
      vertexShader: FADE_VERT, fragmentShader: FADE_FRAG, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: {
        tSplatA: { value: o.splatA }, tSplatB: { value: o.splatB },
        uTauA: { value: new THREE.Vector4(...tau.slice(0, 4)) }, uTauB: { value: new THREE.Vector4(...tau.slice(4, 8)) },
        uDt: { value: 1 }, uFlatTau: { value: 0 },
      },
    });
    this.flatTau = o.flatTau ?? 420;
    const fq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fadeMat);
    fq.frustumCulled = false;
    this.fadeScene = new THREE.Scene();
    this.fadeScene.add(fq);
    this.fadeAcc = 0;
    this.fadeInterval = o.fadeInterval ?? 6; // half-float multiply needs k <= ~0.998 per step to make progress
    this.timeScale = 1; // >1 to preview fading

    // CPU records
    this.cap = o.capacity || 8192;
    this.rec = new Array(this.cap);
    this.recN = 0; this.recHead = 0;
    this.sources = new Map(); // id → {x, z, odo, lastRecX, lastRecZ, stepAcc, side}
    this.time = 0;
    this.stats = { stamps: 0, frameStamps: 0 };
    // a restored WebGL context brings the targets back empty: stamp the recorded marks again
    this._onRestored = () => { try { this.replayRecords(); } catch (e) { console.warn('[trails] replay after a restored context', e); } };
    gl.domElement?.addEventListener?.('webglcontextrestored', this._onRestored);
  }

  /**
   * Pre-age a road / track at mission start: `passes` vehicles driven along the polyline with lateral wander,
   * plus optional foot traffic. No gameplay records are written. Gives slush on snow roads, puddled ruts on muddy
   * roads, and worn wheel lines on desert pistes. (Kept — a few points — to be stamped again after a lost context.)
   * @param {number[][]} pts polyline [[x, z], …] @param {{passes?:number, spread?:number, type?:string, walkers?:number, seed?:number, load?:number}} [o]
   */
  preTrample(pts, o = {}) {
    (this._pre ||= []).push([pts, o]);
    this._preTrample(pts, o);
  }

  /** preTrample() as a sliced job (engine/slice.js): the same stamps in the same order, pausing between them. */
  *preTrampleG(pts, o = {}) {
    (this._pre ||= []).push([pts, o]);
    yield* this._preTrampleG(pts, o);
  }

  _preTrample(pts, o) { runSync(this._preTrampleG(pts, o)); }

  *_preTrampleG(pts, o) {
    if (o.lines || o.walkers?.length || o.flatten) { yield* this._preLinesG(o); return; }
    const passes = o.passes ?? 6, spread = o.spread ?? 0.7;
    let sd = o.seed ?? 1;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let p = 0; p < passes + (o.walkers ?? 0); p++) {
      const walker = p >= passes, id = 'pre' + p + '_' + (o.seed ?? 1);
      const off0 = (rnd() - 0.5) * 2 * spread, ph = rnd() * 6.28, type = o.type ?? (rnd() < 0.3 ? 'jeep' : 'truck');
      let s = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az), h = Math.atan2(bz - az, bx - ax);
        for (let t = 0; t < L; t += walker ? 0.3 : 0.25) {
          s += walker ? 0.3 : 0.25;
          const off = off0 + Math.sin(s / 9 + ph) * spread * 0.5 + (walker ? (rnd() - 0.5) * 0.3 : 0);
          const x = ax + (bx - ax) * t / L - Math.sin(h) * off, z = az + (bz - az) * t / L + Math.cos(h) * off;
          if (walker) this.stamp('walker', x, z, h, { id, record: false });
          else this.stamp('vehicle', x, z, h, { id, type, record: false, load: (o.load ?? 1.25) * (0.85 + 0.3 * rnd()) });
          if (due()) yield;
        }
      }
      this.endSource(id);
    }
    this.update(0);
  }

  /**
   * The road model's pre-trample job (world/roads.js pretrampleRoads): explicit wheel lines (each a polyline stamped as
   * one continuous 'tire' / 'track' / 'drag' strip whose depth ramps in and out over `fade` [start, end] m — the ruts
   * stop short of open ends instead of ending in a cap), a packed centre ('flatten' quads), walkers along the verge
   * (seeded prints: the same marks every load). No gameplay record is written.
   */
  *_preLinesG(o) {
    const job = (this._lineJob = (this._lineJob || 0) + 1);
    let n = 0;
    for (const [li, ln] of (o.lines || []).entries()) {
      const P = ln.pts;
      if (!P || P.length < 2) continue;
      const id = `pl${job}_${li}`, kind = ln.kind || 'tire', d = KIND_DEF[kind] || KIND_DEF.tire;
      let L = 0;
      const cum = [0];
      for (let k = 1; k < P.length; k++) cum.push((L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])));
      const f0 = Math.max(0.05, ln.fade?.[0] ?? 0.5), f1 = Math.max(0.05, ln.fade?.[1] ?? 0.5);
      for (let k = 0; k < P.length; k++) {
        const s = cum[k], ramp = smoothRamp(s / f0) * smoothRamp((L - s) / f1), lk = ln.loads?.[k] ?? 1;
        // (a stretch with no load — the line runs over a hard surface — breaks the strip: no quad bridges the gap)
        if (lk <= 0.002) { this.endSource(id); continue; }
        const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)];
        const h = Math.atan2(b[1] - a[1], b[0] - a[0]);
        // (`berm` scales the pushed-up lip: a packed road's ruts are troughs without ridges, a lone rut across grass or
        //  sand keeps its berm; it fades with the load where a line runs out onto a hard surface)
        this.stamp(kind, P[k][0], P[k][1], h, { id, record: false, width: ln.width ?? d.fw, load: (ln.load ?? 1) * lk * ramp, berm: d.berm * (ln.berm ?? 1) * Math.min(1, ramp * 1.2) * Math.min(1, lk), worn: ln.worn ?? 0 });
        if ((++n & 31) === 0 && due()) yield;
      }
      this.endSource(id);
    }
    if (o.flatten?.pts?.length) {
      const P = o.flatten.pts, wd = o.flatten.width ?? 1.2;
      for (let k = 0; k < P.length; k++) {
        const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)];
        this.stamp('flatten', P[k][0], P[k][1], Math.atan2(b[1] - a[1], b[0] - a[0]), { record: false, width: wd, length: 1.6 });
        if ((++n & 31) === 0 && due()) yield;
      }
    }
    for (const [wi, wk] of (o.walkers || []).entries()) {
      const P = wk.pts;
      if (!P || P.length < 2) continue;
      const id = `pw${job}_${wi}`, rnd = seededRandom(wk.seed ?? wi + 1), kind = wk.kind === 'drag' ? 'drag' : 'walker';
      // each walker its own stride, depth and phase (a file of walkers started in step leaves its prints in ranks)
      const stride = wk.stride ?? 0.72;
      if (kind === 'walker') this.sources.set(id, { x: P[0][0], z: P[0][1], acc: (wk.phase ?? 1) * stride, side: rnd() < 0.5 ? 1 : -1 });
      const prm = { id, record: false, rnd, stride, depth: wk.depth };
      for (let k = 0; k < P.length; k++) {
        const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)];
        this.stamp(kind, P[k][0], P[k][1], Math.atan2(b[1] - a[1], b[0] - a[0]), prm);
        if ((++n & 31) === 0 && due()) yield;
      }
      this.endSource(id);
    }
    this.update(0);
  }

  /**
   * After a lost context (the GPU targets come back empty; the CPU records, which gameplay reads, do not): clear the
   * targets, trample the mission's roads again and fade them by the time since (the fade pass, per surface), then
   * stamp the records at the depth their age has faded them to — boot / paw prints, craters and melt bowls as they
   * were; crawl, drag, wheel and track lines through their recorded points (vehicles record their wheels as 'vehicle'
   * points: redrawn as tyre lines). Close to what was there; marks never recorded are not.
   */
  replayRecords() {
    this._clearTargets();
    this.nBatch = 0;
    this.sources.clear();
    if (this._pre?.length) {
      for (const [pts, o] of this._pre) this._preTrample(pts, o);
      const U = this.fadeMat.uniforms, gl = this.gl, prev = gl.getRenderTarget(), auto = gl.autoClear;
      gl.autoClear = false;
      U.uDt.value = this.time; U.uFlatTau.value = 0; gl.setRenderTarget(this.rtDef); gl.render(this.fadeScene, this.cam);
      U.uFlatTau.value = this.flatTau; gl.setRenderTarget(this.rtFlat); gl.render(this.fadeScene, this.cam);
      gl.setRenderTarget(prev); gl.autoClear = auto;
    }
    const ends = new Map(); // owner|kind → open line ends [{id, x, z}]
    let lines = 0;
    for (let n = 0; n < this.recN; n++) {
      const r = this.rec[(this.recHead - this.recN + n + this.cap) % this.cap];
      if (!r || !(r.strength > 0)) continue;
      const f = Math.exp(-(this.time - r.t) / Math.max(1, r.tau || 600));
      if (f < 0.03) continue;
      const kind = r.kind === 'vehicle' ? 'tire' : r.kind;
      if (this.nBatch > MAX_BATCH - 64) this.update(0);
      if (kind === 'foot') {
        const c = Math.cos(r.heading), sn = Math.sin(r.heading), side = r.side ?? 1;
        this._push(2, r.x, r.z, c, sn, 0.34, 0.2, 0.2, 0, 0.75 * f, 0.5 * f, side, 0.7, (n * 7.3) % 97);
      } else if (kind === 'paw') {
        const d = KIND_DEF.paw, style = PAW_STYLE[r.foot] ?? 1, c = Math.cos(r.heading), sn = Math.sin(r.heading);
        this._push(7, r.x, r.z, c, sn, d.len * PAW_PAD, d.fw * PAW_PAD, d.fw, 0, d.depth * f, d.berm * f, (r.side < 0 ? -1 : 1) * style, 0.7, (n * 7.3) % 97);
      } else if (kind === 'crater' || kind === 'melt') {
        const d = KIND_DEF[kind];
        this.stamp(kind, r.x, r.z, r.heading, { record: false, depth: d.depth * f, berm: d.berm * f });
      } else if (KIND_DEF[kind] && TRAIL_KINDS[kind] <= 4) {
        // a line: continue the nearest open end of this owner's lines within reach, else start a new one
        const key = `${r.id}|${kind}`, list = ends.get(key) || [];
        let best = null, bd = 1.6;
        for (const e of list) { const dd = Math.hypot(r.x - e.x, r.z - e.z); if (dd < bd) { bd = dd; best = e; } }
        if (!best) { best = { id: `replay:${lines++}` }; list.push(best); ends.set(key, list); }
        best.x = r.x; best.z = r.z;
        const d = KIND_DEF[kind];
        this.stamp(kind, r.x, r.z, r.heading, { record: false, id: best.id, depth: d.depth * f, berm: d.berm * f });
      }
    }
    this.sources.clear();
    this.update(0);
  }

  /** Deformation texture (RG: rut, berm). */
  get texture() { return this.rtDef.texture; }
  /** Grass flatten texture (R). */
  get flatTexture() { return this.rtFlat.texture; }

  _push(kind, x, z, cos, sin, len, qw, fw, odo, depth, berm, side, coh = 0.7, seed = 0, worn = 0) {
    if (this.nBatch >= MAX_BATCH) return;
    const e = this.nBatch * 3;
    this.aExtra.array[e] = coh; this.aExtra.array[e + 1] = seed; this.aExtra.array[e + 2] = worn;
    const i = this.nBatch++ * 4;
    const P = this.aPos.array, S = this.aSize.array, Q = this.aParam.array;
    P[i] = x; P[i + 1] = z; P[i + 2] = cos; P[i + 3] = sin;
    S[i] = len; S[i + 1] = qw; S[i + 2] = fw; S[i + 3] = odo;
    Q[i] = kind; Q[i + 1] = depth; Q[i + 2] = berm; Q[i + 3] = side;
  }

  _record(kind, x, z, heading, id, mat, extra) {
    if (this._noRecord) return;
    const r = { kind, x, z, heading, id, t: this.time, strength: mat.visible, tau: mat.tau, material: mat.name, ...extra };
    this.rec[this.recHead] = r;
    this.recHead = (this.recHead + 1) % this.cap;
    this.recN = Math.min(this.cap, this.recN + 1);
  }

  /**
   * Stamp a trail mark. Low-level kinds: tire, track, foot, crawl, drag, crater, flatten. Continuous kinds
   * (tire, track, crawl, drag) with `params.id` are joined into a seamless strip from the previous call of the
   * same id (odometer keeps tread patterns continuous).
   * High-level kinds (T-A API): 'vehicle' {id, type, speed?, track?, wheelbase?} stamps every wheel / track;
   * 'walker' | 'walk' | 'run' | 'crouch' {id, run?, stride?} auto-place alternating boot prints at stride length.
   * @returns {{material:string, soft:number, wet:number, visible:number}} surface info for dust/mud-spray VFX hooks
   */
  stamp(kind, x, z, heading = 0, params = {}) {
    if (params.record === false) { this._noRecord = true; try { return this.stamp(kind, x, z, heading, { ...params, record: true }); } finally { this._noRecord = false; } }
    if (this.nBatch > MAX_BATCH - 64) this.update(0); // flush long scripted stamping runs
    const mat = this.materialAt(x, z);
    if (x < 0 || z < 0 || x > this.W || z > this.D) return mat;
    if (kind === 'vehicle') return this._vehicle(x, z, heading, params, mat);
    if (kind === 'walker' || kind === 'walk' || kind === 'run' || kind === 'crouch') {
      return this._steps(params.run ? 'run' : kind === 'walker' ? 'walk' : kind, x, z, heading, params, mat);
    }
    if (kind === 'paw') return this._paw(x, z, heading, params, mat);
    if (kind === 'animal') return this._animalSteps(x, z, heading, params, mat);
    const d = KIND_DEF[kind];
    if (!d) throw new Error('unknown trail kind ' + kind);
    const k = TRAIL_KINDS[kind];
    const fw = params.width ?? d.fw;
    const depth = (params.depth ?? d.depth) * (params.load ?? 1);
    const berm = params.berm ?? d.berm;
    const coh = mat.coh ?? 0.7;
    const seed = params.seed ?? (typeof params.id === 'string' ? (params.id.length * 7.31 + params.id.charCodeAt(params.id.length - 1)) % 97 : (params.id ?? 0) % 97);
    let c = Math.cos(heading), s = Math.sin(heading);
    if (k <= 4 && k !== 2 && params.id != null) {
      const src = this.sources.get(params.id);
      if (src && Math.hypot(x - src.x, z - src.z) < 4) {
        const dx = x - src.x, dz = z - src.z, dist = Math.hypot(dx, dz);
        if (dist < 0.015) return mat;
        c = dx / dist; s = dz / dist;
        this._push(k, (x + src.x) / 2, (z + src.z) / 2, c, s, dist + fw * 0.3, fw * d.qw, fw, src.odo + dist / 2, depth, berm, seed, coh, seed, params.worn ?? 0);
        src.odo += dist; src.x = x; src.z = z;
        if (Math.hypot(x - src.rx, z - src.rz) >= d.rec) { src.rx = x; src.rz = z; this._record(params.recordKind || kind, x, z, Math.atan2(s, c), params.owner ?? params.id, mat); }
        this.stats.stamps++;
        return mat;
      }
      this.sources.set(params.id, { x, z, odo: 0, rx: x, rz: z });
    }
    const len = params.length ?? d.len ?? fw;
    this._push(k, x, z, c, s, len, fw * d.qw, fw, 0, depth, berm, params.side ?? 1, coh, seed, params.worn ?? 0);
    this._record(params.recordKind || kind, x, z, heading, params.owner ?? params.id ?? null, mat, params.side ? { side: params.side } : undefined);
    this.stats.stamps++;
    return mat;
  }

  /** Every wheel / track of a vehicle at (x, z) facing `heading` (T-A graft; wheel ids are `${id}:w…`). */
  _vehicle(x, z, h, p, mat) {
    const V = VEHICLE_TYPES[p.type || 'truck'] || VEHICLE_TYPES.truck;
    const id = p.id ?? 'veh', c = Math.cos(h), s = Math.sin(h);
    const track = p.track ?? V.track, wb = p.wheelbase ?? V.wb, load = (p.load ?? 1) * V.load;
    const at = (a, b) => [x + c * a - s * b, z + s * a + c * b]; // along a (forward), side b (right = (-sin, cos))
    const o = { owner: id, recordKind: 'vehicle', load, seed: p.seed };
    if (V.tracked) {
      for (const side of [-1, 1]) { const [px, pz] = at(0, side * track / 2); this.stamp('track', px, pz, h, { ...o, id: `${id}:t${side}`, width: p.trackWidth ?? V.trackW }); }
    } else if (!track) {                                   // motorcycle: one line, rear slightly deeper
      const [fx, fz] = at(wb / 2, 0), [rx, rz] = at(-wb / 2, 0);
      this.stamp('tire', fx, fz, h, { ...o, id: `${id}:f`, width: V.tire });
      this.stamp('tire', rx, rz, h, { ...o, id: `${id}:r`, width: V.tire * 1.15, load: load * 1.1 });
    } else {
      for (const side of [-1, 1]) {
        const [fx, fz] = at(wb / 2, side * track / 2);
        this.stamp('tire', fx, fz, h, { ...o, id: `${id}:f${side}`, width: p.tireWidth ?? V.tire, load: load * 0.85 });
        const [rx, rz] = at(-wb / 2, side * track / 2);
        if (V.rearTrack) this.stamp('track', rx, rz, h, { ...o, id: `${id}:r${side}`, width: V.rearTrack, load });
        else this.stamp('tire', rx, rz, h, { ...o, id: `${id}:r${side}`, width: (p.tireWidth ?? V.tire) * (V.dualRear ? 1.9 : 1), load: load * 1.1 });
      }
    }
    if (this.onSpray && (p.speed ?? 0) > 0.5 && mat.soft > 0.01) this.onSpray({ x, z, heading: h, material: mat.name, wet: mat.wet, snow: mat.snow, speed: p.speed, type: p.type || 'truck', id });
    return mat;
  }

  _steps(kind, x, z, heading, params, mat) {
    const id = params.id ?? 'anon', rand = params.rnd || Math.random;
    const stride = params.stride ?? (kind === 'run' ? 1.05 : kind === 'crouch' ? 0.5 : 0.72);
    let src = this.sources.get(id);
    if (!src || Math.hypot(x - src.x, z - src.z) > 4) {
      src = { x, z, acc: stride, side: 1 };
      this.sources.set(id, src);
    }
    src.acc += Math.hypot(x - src.x, z - src.z);
    src.x = x; src.z = z;
    if (src.acc >= stride) {
      src.acc = 0;
      src.side = -src.side;
      const c = Math.cos(heading), s = Math.sin(heading);
      const j = rand();
      const off = (0.1 + 0.02 * j) * src.side; // right vector = (-sin, cos)
      const px = x - s * off, pz = z + c * off;
      const yaw = heading + src.side * (0.06 + 0.06 * j) + (rand() - 0.5) * 0.08; // toes out + gait noise
      const depth = (params.depth ?? 0.75) * (kind === 'run' ? 1.1 : 1) * (0.9 + 0.2 * rand());
      // art review: in deep soft snow a boot sinks and the walls collapse outward — the hole is ~1.5x the sole,
      // which also keeps prints resolvable on the ~20–30 texel/m trail RT (a 10 cm sole is 2–3 texels wide)
      const sc = 1 + 0.5 * Math.min(1, (mat.snow ?? 0) * Math.min(1, (mat.soft ?? 0) / 0.12));
      this._push(2, px, pz, Math.cos(yaw), Math.sin(yaw), (params.length ?? 0.34) * sc, 0.2 * sc, 0.2 * sc, 0, depth, 0.5, src.side, mat.coh ?? 0.7, rand() * 97);
      this._record('foot', px, pz, heading, id, mat, { side: src.side });
      this.stats.stamps++;
      this.onStep?.({ id, x: px, z: pz, yaw, side: src.side, length: (params.length ?? 0.34) * sc, width: 0.2 * sc, material: mat.name, snow: mat.snow ?? 0 });
    }
    return mat;
  }

  /**
   * One animal print (kind 'paw') where a paw / foot touches down: {id, foot: 'dog'|'lion'|'ostrich'|'chicken'|'crow'…,
   * side: +1 right / −1 left, width, length (m), yaw?: offset from `heading`, depth?}. In deep soft snow the paw sinks
   * and the walls collapse outward: the hole grows to 1.5× the pad (as a boot's, _steps). The real dog stamps one per
   * measured footfall of its clip (art/unit-model.js); animals without a skeleton step by ANIMAL_GAITS (_animalSteps).
   */
  _paw(x, z, heading, p, mat) {
    const side = p.side < 0 ? -1 : 1, style = PAW_STYLE[p.foot] ?? 1, d = KIND_DEF.paw;
    const sc = 1 + 0.5 * Math.min(1, (mat.snow ?? 0) * Math.min(1, (mat.soft ?? 0) / 0.12));
    const len = (p.length ?? d.len) * sc, w = (p.width ?? d.fw) * sc;
    const yaw = heading + (p.yaw ?? 0) + (Math.random() - 0.5) * 0.12;   // a paw lands a little askew
    const depth = (p.depth ?? d.depth) * (0.9 + 0.2 * Math.random());
    this._push(7, x, z, Math.cos(yaw), Math.sin(yaw), len * PAW_PAD, w * PAW_PAD, w, 0, depth, d.berm, side * style, mat.coh ?? 0.7, Math.random() * 97);
    this._record('paw', x, z, heading, p.owner ?? p.id ?? null, mat, { side, foot: p.foot ?? 'dog' });
    this.stats.stamps++;
    this.onStep?.({ id: p.id, x, z, yaw, side, length: len, width: w, material: mat.name, snow: mat.snow ?? 0, foot: p.foot ?? 'dog' });
    return mat;
  }

  /**
   * Prints of an animal with no measured paw contacts, stepped by its ANIMAL_GAITS table along the distance it walks
   * ({id, foot, run?, speed?}): each footfall of the cycle at its phase, offset from the body centre (a dog: walk, trot
   * or gallop by speed).
   */
  _animalSteps(x, z, heading, p, mat) {
    const G = ANIMAL_GAITS[p.foot] || ANIMAL_GAITS.dog, id = p.id ?? 'anon';
    const sp = p.speed ?? 0, gait = (p.run || (G.runAt && sp >= G.runAt)) && G.run ? G.run : G.trot && sp >= (G.trotAt ?? Infinity) ? G.trot : G.walk;
    let src = this.sources.get(id);
    if (!src || Math.hypot(x - src.x, z - src.z) > 4) { src = { x, z, ph: 0 }; this.sources.set(id, src); }
    const d = Math.hypot(x - src.x, z - src.z), o0 = src.ph, o1 = src.ph + d / gait.L;   // cycles walked (a gait change keeps the phase)
    src.ph = o1; src.x = x; src.z = z;
    if (!(d > 0)) return mat;
    const c = Math.cos(heading), s = Math.sin(heading);
    for (const [ph, right, fwd, fore] of gait.feet) {
      if (Math.floor(o1 - ph) <= Math.floor(o0 - ph)) continue;     // this footfall's phase not crossed
      const back = (o1 - ph - Math.floor(o1 - ph)) * gait.L;          // m walked since it touched down
      const a = fwd - back, [w, len] = (fore ? G.fore : G.hind) || G.fore;
      this._paw(x + c * a - s * right, z + s * a + c * right, heading, { ...p, side: right < 0 ? -1 : 1, width: w, length: len }, mat);
    }
    return mat;
  }

  /**
   * Gameplay-only record (no visual stamp), e.g. from the unit 'footprint' event while visuals are stamped per frame
   * with record:false. `aiVisible:false` records are kept but never returned to AI queries that pass `aiOnly`.
   */
  record(kind, x, z, heading, id, extra) {
    const mat = this.materialAt(x, z);
    this._record(kind, x, z, heading, id, mat, extra);
    return mat;
  }

  /** Forget the joining state of a source (e.g. vehicle teleported / unit died). Vehicle ids clear all wheels. */
  endSource(id) { for (const k of [...this.sources.keys()]) if (k === id || String(k).startsWith(id + ':')) this.sources.delete(k); }

  /**
   * Gameplay query: trail records within r of (x, z), newest first. `visibility` (= strength) is 0..1:
   * material print visibility (snow 1, sand .95, mud .9, grass .45, road .15, rock .02) × exp(-age / material life).
   * @param {{maxAge?:number, minStrength?:number, minVisibility?:number, kinds?:string[], excludeId?:any}} [o]
   * @returns {{x:number,z:number,heading:number,kind:string,id:any,age:number,strength:number,visibility:number,material:string,side?:number}[]}
   */
  query(x, z, r, o = {}) {
    const out = [], r2 = r * r, maxAge = o.maxAge ?? Infinity, minS = o.minVisibility ?? o.minStrength ?? 0.05;
    for (let n = 0; n < this.recN; n++) {
      const e = this.rec[n];
      const dx = e.x - x, dz = e.z - z;
      if (dx * dx + dz * dz > r2) continue;
      const age = this.time - e.t;
      if (age > maxAge) continue;
      if (o.kinds && !o.kinds.includes(e.kind)) continue;
      if (o.excludeId != null && e.id === o.excludeId) continue;
      if (o.aiOnly && e.aiVisible === false) continue;
      const strength = e.strength * Math.exp(-age / e.tau);
      if (strength < minS) continue;
      out.push({ x: e.x, z: e.z, heading: e.heading, kind: e.kind, id: e.id, age, strength, visibility: strength, material: e.material, side: e.side, aiVisible: e.aiVisible !== false });
    }
    out.sort((a, b) => a.age - b.age);
    return out;
  }

  update(dt, refill = true) {
    const gl = this.gl;
    this.time += dt;
    const prevRT = gl.getRenderTarget(), prevAuto = gl.autoClear;
    gl.autoClear = false;
    this.stats.frameStamps = this.nBatch;
    if (this.nBatch > 0) {
      const g = this.stampMesh.geometry;
      g.instanceCount = this.nBatch;
      for (const a of [this.aPos, this.aSize, this.aParam, this.aExtra]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.nBatch * a.itemSize); a.needsUpdate = true; }
      this.stampMat.uniforms.uFlat.value = 0;
      gl.setRenderTarget(this.rtDef); gl.render(this.stampScene, this.cam);
      this.stampMat.uniforms.uFlat.value = 1;
      gl.setRenderTarget(this.rtFlat); gl.render(this.stampScene, this.cam);
      this.nBatch = 0;
    }
    // Debugging the visible infill must never stop the track clock used by patrols.
    if (refill) this.fadeAcc += dt * this.timeScale;
    if (this.fadeAcc >= this.fadeInterval) {
      const U = this.fadeMat.uniforms;
      U.uDt.value = this.fadeAcc; this.fadeAcc = 0;
      U.uFlatTau.value = 0; gl.setRenderTarget(this.rtDef); gl.render(this.fadeScene, this.cam);
      U.uFlatTau.value = this.flatTau; gl.setRenderTarget(this.rtFlat); gl.render(this.fadeScene, this.cam);
    }
    gl.setRenderTarget(prevRT);
    gl.autoClear = prevAuto;
  }

  /**
   * Compile the stamp and fade programs now (mission load) for the targets they draw into: the first footprint batch
   * and the first fade otherwise link them mid-play. Nothing is drawn.
   */
  warm() {
    const gl = this.gl, prev = gl.getRenderTarget();
    try {
      gl.setRenderTarget(this.rtDef);
      gl.compile(this.stampScene, this.cam);
      gl.compile(this.fadeScene, this.cam);
    } finally { gl.setRenderTarget(prev); }
  }

  /**
   * warm() without waiting on the driver: the same programs, compiled in parallel (KHR_parallel_shader_compile) while
   * the page goes on drawing; resolves once they are linked. The first stamps then never wait for a link.
   * @returns {Promise<void>}
   */
  warmAsync() {
    const gl = this.gl, prev = gl.getRenderTarget();
    if (typeof gl.compileAsync !== 'function') { this.warm(); return Promise.resolve(); }
    let p;
    try {
      gl.setRenderTarget(this.rtDef);
      p = Promise.all([gl.compileAsync(this.stampScene, this.cam), gl.compileAsync(this.fadeScene, this.cam)]);
    } finally { gl.setRenderTarget(prev); }
    // …and their first use (uniform tables: a few queries each) a task apart, not in the first stamping draw
    const first = (m) => new Promise((ok) => setTimeout(() => {
      try { const pr = gl.properties.get(m)?.currentProgram; pr?.getUniforms?.(); pr?.getAttributes?.(); } catch { /* three reports it at its own first use */ }
      ok();
    }, 0));
    return p.then(() => first(this.stampMat)).then(() => first(this.fadeMat));
  }

  /** Zero both render targets, restoring the renderer's target and clear colour (the game's composer relies on them). */
  _clearTargets() {
    const gl = this.gl, prev = gl.getRenderTarget(), cc = gl.getClearColor(new THREE.Color()), ca = gl.getClearAlpha();
    for (const r of [this.rtDef, this.rtFlat]) { gl.setRenderTarget(r); gl.setClearColor(0x000000, 0); gl.clear(true, false, false); }
    gl.setRenderTarget(prev);
    gl.setClearColor(cc, ca);
  }

  clear() {
    this._clearTargets();
    this.recN = 0; this.recHead = 0; this.sources.clear();
  }

  dispose() {
    this.gl.domElement?.removeEventListener?.('webglcontextrestored', this._onRestored);
    this.rtDef.dispose(); this.rtFlat.dispose();
    this.stampMesh.geometry.dispose(); this.stampMat.dispose(); this.fadeMat.dispose();
  }
}
