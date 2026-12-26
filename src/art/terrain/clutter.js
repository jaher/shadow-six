/**
 * Ground clutter: pebbles/stones (per-layer density), wildflowers (Normandy poppies, daisies, buttercups, clover)
 * in noise-driven patches by season, broad-leaf weeds (3D dock/plantain rosettes). All instanced, seeded, per-instance
 * colour. Desert plants live in scrub.js (3D archetypes), not here.
 * @module terrain-b/clutter
 */
import * as THREE from 'three';
import { WIND_GLSL } from '../../world/wind.js';
import { rng, fbm } from './noise.js';
import { makeBuf, leaf, blade, panicle } from './grass-arch.js';
import { onDryLand, GROUND_SHORE_MARGIN } from '../../world/veg-shore.js';
import { due, runSync } from '../../engine/slice.js';

/** Keep the 80-triangle budget. A shared ring, including its wrap edge,
 * erodes as one surface instead of pulling adjacent facets apart. The
 * submerged foot sits below the lowest point of the exposed stone. */
export function stoneGeo(seed) {
  const ring = 16, r = rng(seed), g = new THREE.BufferGeometry();
  const sx = 0.7 + 0.6 * r(), sz = 0.7 + 0.6 * r(), sy = 0.35 + 0.3 * r();
  const phase = r() * 6.28, pos = [0, sy, 0], color = [1.04, 1.02, 1], index = [];
  for (const angle of [.53, 1.03, 1.87]) {
    const start = pos.length / 3;
    for (let i = 0; i < ring; ++i) {
      const a = i * Math.PI * 2 / ring;
      const ridge = Math.sin(a * 3 + phase + .6 * angle);
      const radius = Math.sin(angle) * (.98 + ridge * .086 + .04 * Math.sin(a * 5));
      const y = sy * (Math.cos(angle) + ridge * .064);
      pos.push(sx * radius * Math.cos(a), y, -sz * radius * Math.sin(a));
      const shade = .62 + .38 * Math.max(0, y / sy) + .14 * r();
      color.push(shade, shade, shade * (1 - ridge * .042));
      const j = start + i, k = start + (i + 1) % ring;
      if (start === 1) index.push(0, j, k);
      else index.push(j - ring, j, k, j - ring, k, k - ring);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function flowerGeo(petals, stemH, headR) {
  const stem = new THREE.CylinderGeometry(0.004, 0.005, stemH, 6, 1, true);
  stem.translate(0, stemH / 2, 0);
  stem.deleteAttribute('uv');
  stem.setAttribute('aHead', new THREE.BufferAttribute(new Float32Array(stem.attributes.position.count), 1));
  // A domed centre, cupped poppies and buttercups, shallower rays on
  // daisies and yarrow. The small flowers still use a single triangle fan.
  const cup = petals < 7, lobes = petals === 16 ? 10 : petals;
  const stride = cup ? 9 : petals === 8 ? 6 : 5;
  const sides = lobes * stride, head = new THREE.BufferGeometry();
  const centre = cup ? 0 : headR * 0.42;
  const positions = [0, centre, 0], pigment = [0.25], index = [];
  for (const row of cup ? [0.54, 1] : [1]) {
    const start = pigment.length;
    for (let i = 0; i < sides; i++) {
      const a = Math.PI * 2 * i / sides;
      const lip = Math.sin(Math.PI * (i % stride) / stride);
      const depth = petals === 12 ? 0.58 : cup ? 0.24 : 0.17;
      const radius = headR * row * (1 - depth * (1 - lip ** 0.58) * row) * (1 + 0.06 * Math.cos(3 * a));
      const y = headR * (cup ? 0.68 * row * row : 0.14) * (0.82 + lip * 0.18 + 0.12 * Math.sin(2 * a));
      positions.push(Math.cos(a) * radius, y, -Math.sin(a) * radius);
      pigment.push(0.25 + 0.75 * row * (0.79 + 0.21 * lip));
      const j = start + i, k = start + (i + 1) % sides;
      if (start === 1) index.push(0, j, k);
      else index.push(j - sides, j, k, j - sides, k, k - sides);
    }
  }
  head.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  head.setAttribute('aHead', new THREE.Float32BufferAttribute(pigment, 1));
  head.setIndex(index);
  head.rotateX(0.28); head.translate(0, stemH, 0); head.computeVertexNormals();
  // Bring the tip of the stem right up under the tilted receptacle.
  const tip = stem.attributes.position;
  for (let i = 0; i < tip.count; i++) {
    if (tip.getY(i) > stemH * 0.5) tip.setXYZ(i, tip.getX(i), stemH + centre * Math.cos(0.28), tip.getZ(i) + centre * Math.sin(0.28));
  }
  // A curved lanceolate pair. The negative range shades the leaf tips.
  const leaves = new THREE.BufferGeometry(), lv = [], marks = [], li = [];
  for (const [y, a] of [[0.25, 0.4], [0.5, 3.6]]) {
    const c = Math.cos(a), sn = Math.sin(a), L = stemH * 0.36;
    const first = marks.length;
    for (let j = 0; j <= 4; j++) {
      const t = j / 4, w = Math.sin(t * Math.PI) * (headR * 0.46 + 0.005) + 0.0008;
      for (const side of [-1, 1]) {
        lv.push(c * L * t - sn * w * side, stemH * (y + 0.13 * t + 0.1 * t * t) + w * side * 0.16, sn * L * t + c * w * side);
        marks.push(-t);
      }
      const i = first + 2 * j;
      if (j) li.push(i - 2, i - 1, i, i, i - 1, i + 1);
    }
  }
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(lv, 3));
  leaves.setAttribute('aHead', new THREE.Float32BufferAttribute(marks, 1));
  leaves.setIndex(li); leaves.computeVertexNormals();
  return mergeSimple([stem, head, leaves]);
}

/**
 * Dock / plantain rosette: cupped, ovate leaves on short petioles rising 30–60° and arching over (grass-arch leaf()),
 * optionally an upright seed spike. Real volume: height ≥ 0.25 × width (no flat star cut-out).
 */
function rosetteGeo(seed, spike) {
  const r = rng(seed), B = makeBuf();
  const n = 5 + ((r() * 3) | 0);
  for (let k = 0; k < n; k++) {
    leaf(B, { a: (k / n) * 6.283 + r() * 0.5, L: 0.11 + 0.08 * r(), W: 0.03 + 0.015 * r(), elev: 0.6 + 0.45 * r(), curl: 0.18 + 0.15 * r(), cup: 0.45 });
  }
  leaf(B, { a: r() * 6.283, L: 0.1, W: 0.022, elev: 1.25, curl: 0.12 });
  if (spike) { // seed spike: a stem with spikelets (dock / plantain)
    const tip = blade(B, { bx: 0, bz: 0, a: r() * 6.283, h: 0.32 + 0.12 * r(), w: 0.004, lean: 0.06, seg: 3, taper: 0.5 });
    panicle(B, tip, 8, 0.02, r, 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
  g.setIndex(B.idx);
  const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) { const l = Math.hypot(nn.getX(i), nn.getY(i), nn.getZ(i)) || 1; nn.setXYZ(i, nn.getX(i) / l, nn.getY(i) / l, nn.getZ(i) / l); }
  return g;
}

function mergeSimple(geos) {
  const out = new THREE.BufferGeometry(), attrs = {};
  let off = 0; const idx = [];
  for (const g of geos) {
    const gi = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
    for (const i of gi) idx.push(i + off);
    for (const k of Object.keys(g.attributes)) (attrs[k] ||= []).push(...g.attributes[k].array);
    off += g.attributes.position.count;
  }
  for (const k of Object.keys(attrs)) out.setAttribute(k, new THREE.Float32BufferAttribute(attrs[k], geos[0].attributes[k].itemSize));
  out.setIndex(idx);
  return out;
}

const STONE_DENS = { gravel: 1.4, road: 0.8, rock: 1.6, sand: 0.12, sand2: 0.2, ice: 0, slush: 0.1, dirt: 0.3, mud: 0.08, grass: 0.03, grassdry: 0.08, snow: 0.015, snowold: 0.06, snowpack: 0.05, wetsand: 0.1, leaves: 0.1 };
const STONE_COL = { desert: [0xa8906c, 0x8c7458, 0xc0a888, 0x6e5e4c], temperate: [0x8a8680, 0x6e6a64, 0xa09a90, 0x5a5650], snow: [0x5c5e62, 0x707274, 0x4a4c50, 0x88898c] };

/**
 * @param {object} ctx terrain context @param {{clutter:number}} q quality @param {THREE.Group} group parent
 * @param {object} U grass uniforms (unused; kept for API symmetry)
 */
/**
 * Wind + brushing for the flowers and the dock / plantain rosettes (critic: frozen next to swaying grass): the shared
 * wind field bends each plant from its base (∝ height², stem stiffness uClAmp), gusts add lean, and the trail /
 * flatten RT (walkers brushing through) presses the stems over and splays them like the grass tufts.
 */
const CLUTTER_PROJECT = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  vec3 ip = instanceMatrix[3].xyz;
#else
  vec3 ip = vec3(0.0);
#endif
{
  vec3 rel = mvPosition.xyz - ip;
  float hh = max(rel.y, 0.0), t = clamp(hh / uClH, 0.0, 1.2);
  vec2 uvT = ip.xz * uMapG.zw;
  float inMap = step(0.0, uvT.x) * step(uvT.x, 1.0) * step(0.0, uvT.y) * step(uvT.y, 1.0);
  float fl = clamp(texture(tFlatG, uvT).r + texture(tTrail, uvT).r * 0.8, 0.0, 1.0) * inMap;
  vec2 pd = normalize(vec2(sin(ip.x * 12.9 + ip.z * 4.1), cos(ip.x * 3.7 - ip.z * 9.3)) + 1e-3);
  mvPosition.xz += pd * hh * fl * 0.8;                        // brushed / trodden: pressed over, splayed
  mvPosition.y -= hh * fl * 0.72;
  vec4 wS = windSample(ip.xz);
  float ws = windStr(wS) * uWindStr;
  vec2 wd = length(wS.xy) > 1e-3 ? wS.xy / length(wS.xy) : uWindA.xy;
  float ph = uWindA.w * (2.0 + 0.6 * fract(ip.x * 3.17)) + dot(ip.xz, vec2(0.37, 0.21)) * 3.0;
  float lean = ws * ws * 0.9 + wS.z * uWindStr * 0.5;
  float osc = (sin(ph) * 0.6 + sin(ph * 2.7 + 1.1) * 0.25 + wS.w * 0.15) * (0.12 + 0.6 * ws) * uWindStr;
  vec2 off = (wd * (lean + osc * 0.5) + vec2(-wd.y, wd.x) * osc * 0.3) * t * t * uClAmp * (1.0 - fl);
  mvPosition.xz += off;
  mvPosition.y -= dot(off, off) * 0.5 / max(hh, 0.05);         // the stem keeps its length as it bends
}
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;
const CLUTTER_PARS = 'uniform float uWindStr;\nuniform float uClAmp;\nuniform float uClH;\nuniform sampler2D tTrail;\nuniform sampler2D tFlatG;\nuniform vec4 uMapG;\n';
/** Patch a clutter material (or its depth material) with the wind bend. U: the grass uniforms (wind, trail RT). */
function windClutter(m, U, amp, h, key) {
  if (!U) return m;
  const own = { uClAmp: { value: amp }, uClH: { value: h } };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, U, own);
    sh.vertexShader = WIND_GLSL + CLUTTER_PARS + sh.vertexShader.replace('#include <project_vertex>', CLUTTER_PROJECT);
  };
  m.customProgramCacheKey = () => key;
  m.userData.windAmp = own.uClAmp; // tests / tuning
  return m;
}

export function createClutter(ctx, q, group, U = null) { return runSync(createClutterG(ctx, q, group, U)); }

/** createClutter() as a sliced job (engine/slice.js): the same draws of the same random stream, pausing between. */
export function* createClutterG(ctx, q, group, U = null) {
  const { W, D, heightAt, materialAt, src } = ctx;
  const dens = q.clutter * (ctx.opts.clutter === false ? 0 : 1);
  const excl = ctx.opts.exclude || null; // step 3p: nothing on / through hard pavement
  // shell craters (art/terrain.js craterCover): nothing drawn there — but every random draw taken as without them (the
  // item is dropped only as it is emitted), so every stone, flower and weed elsewhere on the map stays where it was
  const cov = ctx.opts.cover || null, covered = (x, z) => !!(cov && cov(x, z));
  // flowers and weed rosettes never stand in the water (world/veg-shore.js; the river / lake bed's mud and dry-grass
  // splat once planted them there): 1 / 0 so the counts add up
  const dry = (x, z) => (ctx.waterSD && !onDryLand(ctx.waterSD, x, z, GROUND_SHORE_MARGIN) ? 0 : 1);
  const r = rng(4242);
  const meshes = [];
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const col = new THREE.Color();
  if (dens <= 0) return { update() {}, dispose() {} };

  // --- stones -----------------------------------------------------------------------------------------
  const stoneMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, vertexColors: true });
  if (src === 'snow' && ctx.addSnowCover) ctx.addSnowCover(stoneMat, { amount: 0.8 });
  const stones = [[], [], [], []];
  const tries = Math.round(W * D * 1.6 * dens);
  for (let i = 0; i < tries; i++) {
    if ((i & 1023) === 1023 && due()) yield;
    const x = r() * W, z = r() * D;
    if (excl && excl(x, z)) continue;
    const m = materialAt(x, z);
    let d = 0; for (let k = 0; k < 8; k++) d += m.weights[k] * (STONE_DENS[ctx.P.layers[k]] ?? 0.05);
    if (r() * 1.6 > d) continue;
    const big = r() < 0.06 ? 3.5 : 1;
    const s = (0.025 + 0.07 * r() * r()) * big;
    stones[(r() * 4) | 0].push([x, heightAt(x, z) - s * 0.25, z, s, r(), covered(x, z)]);
  }
  const pal = STONE_COL[src] || STONE_COL.temperate;
  for (const [v, list] of stones.entries()) {
    if (!list.length) continue;
    const n = list.reduce((k, q) => k + (q[5] ? 0 : 1), 0);
    const geo = stoneGeo(31 + v), im = n ? new THREE.InstancedMesh(geo, stoneMat, n) : null;
    let i = 0;
    list.forEach(([x, y, z, s, c, cv]) => {
      e.set((r() - 0.5) * 0.4, r() * 6.28, (r() - 0.5) * 0.4); qt.setFromEuler(e);
      col.set(pal[(c * pal.length) | 0]).multiplyScalar(0.8 + 0.4 * r());
      if (cv) return; // (in a crater: its draws taken, drawn nowhere)
      im.setMatrixAt(i, m4.compose(ps.set(x, y, z), qt, sc.set(s, s, s)));
      im.setColorAt(i++, col);
    });
    if (!im) { geo.dispose(); continue; }
    im.castShadow = true; im.receiveShadow = true; im.name = 'clutterStones';
    group.add(im); meshes.push(im);
    if (due()) yield;
  }

  // --- wildflowers (temperate) + weeds -------------------------------------------------------------------
  const prof = ctx.veg || { flowers: 1, season: 'summer' };
  if (src === 'temperate' && prof.flowers > 0) {
    const FL = [
      { name: 'poppy', col: [0xb81c10, 0xd02818], petals: 4, h: [0.28, 0.45], r: 0.03 },
      { name: 'daisy', col: [0xe8e4d8, 0xf0ece0], petals: 12, h: [0.08, 0.16], r: 0.014 },
      { name: 'buttercup', col: [0xd8b418, 0xe8c420], petals: 5, h: [0.18, 0.32], r: 0.012 },
      { name: 'clover', col: [0xa86890, 0xc088a8], petals: 8, h: [0.06, 0.12], r: 0.012 },
      { name: 'yarrow', col: [0xe0dcc8, 0xd8d0c0], petals: 16, h: [0.3, 0.5], r: 0.03 },
    ];
    // season mix (docs/vegetation.md §3.9): May buttercups / daisies / clover; late summer yarrow, fewer poppies
    const SEAS = { spring: [1, 1.2, 1.5, 1.1, 0.3], summer: [1, 1, 1, 1, 1], late: [0.4, 0.6, 0.5, 0.8, 1.6], autumn: [0.1, 0.5, 0.2, 0.4, 0.6] }[prof.season] || [1, 1, 1, 1, 1];
    const fMat = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
    fMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aHead;\nvarying float vHead;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = aHead;');
      sh.fragmentShader = 'varying float vHead;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 stalk = mix(vec3(0.037, 0.070, 0.012), vec3(0.15, 0.24, 0.038), -vHead);
        vec3 pollen = mix(vec3(0.074, 0.021, 0.006), vec3(0.68, 0.34, 0.022), smoothstep(0.02, 0.34, diffuseColor.g));
        vec3 ray = diffuseColor.rgb * (0.65 + 0.49 * vHead);
        diffuseColor.rgb = vHead <= 0.0 ? stalk : mix(pollen, ray, smoothstep(0.39, 0.51, vHead));`);
    };
    windClutter(fMat, U, 0.16, 0.4, 'clutterFlowerW'); // thin stems: a soft bend
    const nF = Math.round(W * D * 2.2 * dens);
    for (const [fi, f] of FL.entries()) {
      const list = [];
      for (let i = 0; i < nF; i++) {
        if ((i & 1023) === 1023 && due()) yield;
        const x = r() * W, z = r() * D;
        if (excl && excl(x, z)) continue;
        const patch = fbm(x / 7 + fi * 13.1, z / 7 - fi * 7.7, 3, 900 + fi);
        const m = materialAt(x, z);
        const g = m.weights[0] + m.weights[1] * 0.6;
        if (r() > g * Math.max(0, (patch - 0.55) * 4) * (fi === 0 ? 0.25 : 0.12) * SEAS[fi] * prof.flowers) continue;
        list.push([x, z, dry(x, z) && !covered(x, z) ? 1 : 0, dry(x, z)]);
      }
      if (!list.reduce((k, q) => k + q[3], 0)) continue; // (as without the craters: none on dry land, no draws)
      const n = list.reduce((k, q) => k + q[2], 0);
      const hm = (f.h[0] + f.h[1]) / 2;
      const im = n ? new THREE.InstancedMesh(flowerGeo(f.petals, hm, f.r * 1.14 / 0.6, 0.9), fMat, n) : null;
      let i = 0;
      list.forEach(([x, z, ok]) => {
        const h = f.h[0] + (f.h[1] - f.h[0]) * r();
        e.set((r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.3); qt.setFromEuler(e);
        const c = col.set(f.col[(r() * 2) | 0]).multiplyScalar(0.85 + 0.3 * r());
        if (!ok) return; // in the water or a crater: drawn nowhere (its random draws are still taken, so the rest stay put)
        im.setMatrixAt(i, m4.compose(ps.set(x, heightAt(x, z) - 0.01, z), qt, sc.set(0.6, h / hm, 0.6)));
        im.setColorAt(i++, c);
      });
      if (!im) continue;
      im.name = 'clutterFlowers_' + f.name; im.receiveShadow = true;
      group.add(im); meshes.push(im);
    }
  }
  // broad-leaf weeds: 3D dock / plantain rosettes (cupped leaves rising 30–60°, a seed spike on some) along verges
  // and in the sward. The desert no longer gets weeds here: its plants are the 3D scrub archetypes (scrub.js).
  if (src === 'temperate') {
    const wMat = windClutter(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), U, 0.05, 0.25, 'clutterWeedW'); // stiff rosette leaves
    const wDepth = windClutter(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), U, 0.05, 0.25, 'clutterWeedWd');
    const winter = prof.season === 'winter' || prof.season === 'thaw';
    const lists = [[], []];
    for (let i = 0; i < W * D * 0.5 * dens; i++) {
      if ((i & 1023) === 1023 && due()) yield;
      const x = r() * W, z = r() * D, m = materialAt(x, z);
      if (excl && excl(x, z)) continue;
      const g = (m.weights[0] * 0.5 + m.weights[2] * 0.6 + m.weights[1] * 0.4) * (1 - m.weights[7]); // not on beach sand
      if (r() < g * (winter ? 0.5 : 1)) lists[r() < 0.5 ? 0 : 1].push([x, z, dry(x, z) && !covered(x, z) ? 1 : 0, dry(x, z)]);
    }
    lists.forEach((list, v) => {
      if (!list.reduce((k, q) => k + q[3], 0)) return; // (as without the craters: none on dry land, no draws)
      const n = list.reduce((k, q) => k + q[2], 0);
      const im = n ? new THREE.InstancedMesh(rosetteGeo(7 + v, v === 1), wMat, n) : null;
      let i = 0;
      list.forEach(([x, z, ok]) => {
        const s = 0.7 + 0.7 * r();
        e.set((r() - 0.5) * 0.15, r() * 6.28, (r() - 0.5) * 0.15); qt.setFromEuler(e);
        const sy = s * (0.8 + 0.4 * r());
        if (winter) col.setRGB(0.09 + 0.05 * r(), 0.075 + 0.03 * r(), 0.035); // frost-browned
        else col.setRGB(0.045 + 0.03 * r(), 0.085 + 0.045 * r(), 0.022 + 0.01 * r());
        if (!ok) return; // in the water or a crater (random draws still taken: the other rosettes stay put)
        im.setMatrixAt(i, m4.compose(ps.set(x, heightAt(x, z) - 0.005, z), qt, sc.set(s, sy, s)));
        im.setColorAt(i++, col);
      });
      if (!im) return;
      im.name = 'clutterWeeds'; im.receiveShadow = true; im.castShadow = true; if (U) im.customDepthMaterial = wDepth;
      group.add(im); meshes.push(im);
    });
  }
  return {
    meshes,
    get count() { return meshes.reduce((s, m) => s + m.count, 0); },
    update() {},
    dispose() { for (const m of meshes) { group.remove(m); m.geometry.dispose(); m.dispose?.(); } },
  };
}
