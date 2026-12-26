// A vehicle has two authored models (0 and 2). Keep the two passes on
// complementary pixels only during a change. Opaque panels, glass, the
// shadow map and GTAO must all see just one owner of a given sample.
import * as THREE from 'three';
import { nearer } from './detail-bands.js';

const SECONDS = .2;
const depth = new THREE.MeshDepthMaterial();
const normal = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });

// Project the *nearest face* of the oriented box. A coach or a ship can
// reach the lens while its origin is still a long way down the track.
// Like cabDetail, use a 960-line reference in perspective, independent
// of pixel ratio, resolution governor and secondary render passes.
export function vehicleScale(c, camera) {
  const e = camera.matrixWorldInverse.elements, m = c.root.matrixWorld.elements;
  let z = e[2]*m[12] + e[6]*m[13] + e[10]*m[14] + e[14];
  let back = z;
  const b = c.meta?.bbox;
  if (b) for (let i = 0; i < 3; i++) {
    const k = i*4;
    const v = e[2]*m[k] + e[6]*m[k+1] + e[10]*m[k+2];
    z += v * (v > 0 ? b.max[i] : b.min[i]);
    back += v * (v > 0 ? b.min[i] : b.max[i]);
  }
  // Behind the eye, keep nearby shadow casters detailed, without
  // promoting the whole yard as soon as the player faces away.
  return (480 / 40) * camera.projectionMatrix.elements[5] / Math.max(.25, -z, back);
}

// Interleaved gradient noise, stationary in the current render target.
// A different object can have a different fraction, even when the two
// share a paint atlas. A distinct material id forces three to upload the
// fraction for both draws. Textures, geometry and programs stay shared.
const mask = `
  if (uVehicleLod.y != 0.) {
    float hVehicle = fract(52.982 * fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    if (uVehicleLod.y > 0. ? hVehicle >= uVehicleLod.x : hVehicle < uVehicleLod.x) discard;
  }
`;

// Colour programs are expensive. Compile just one per original program,
// in the normal vehicle warm-up. Steady-state copies bypass the mask.
const full = { value: new THREE.Vector2(1, 0) };
const prepared = new WeakSet();
function prepare(m, uniform = full) {
  if (prepared.has(m)) return;
  const key = m.customProgramCacheKey(), previous = m.onBeforeCompile;
  // A canvas or wreck's own shader can wrap a prepared paint shader.
  // Reuse that program and replace only the uniform on a fading copy.
  const signature = key.includes('|vehicleLod') ? key : key + '|vehicleLod';
  m.customProgramCacheKey = () => signature;
  m.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    if (shader.uniforms.uVehicleLod) {
      shader.uniforms.uVehicleLod = uniform;
      return;
    }
    shader.uniforms.uVehicleLod = uniform;
    // Keep texture and screen derivatives valid through the whole quad.
    const fs = shader.fragmentShader, end = fs.lastIndexOf('}');
    shader.fragmentShader = 'uniform vec2 uVehicleLod;\n' + fs.slice(0, end) + mask + fs.slice(end);
  };
  prepared.add(m);
}

export function prepareVehicleLod(root) {
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.material) return;
    if (Array.isArray(o.material)) o.material.forEach(m => prepare(m));
    else prepare(o.material);
  });
}

/** A model with its own vertex deformation already provides both passes.
 * Keep those programs through the vehicle fade, just like its colour. */
export function prepareVehicleDetail(detail) {
  prepare(detail.shadow);
  prepare(detail.normal);
}

function masked(base, uniform, cache) {
  let m = cache.get(base);
  if (m) return m;
  m = base.clone();
  m.customProgramCacheKey = base.customProgramCacheKey;
  m.onBeforeCompile = base.onBeforeCompile;
  m.onBeforeRender = base.onBeforeRender; // advance cloth wind for the same canvas object
  // Depth and AO are renderer-owned. Patch only our private copies.
  prepare(m, uniform);
  cache.set(base, m);
  return m;
}

// Borrow one caster per depth layout during the existing vehicle warm-up.
// Retain these few programs until mission unload. No extra scene pass and
// no need to clone the entire hidden fleet just to warm shadow and AO.
export function warmVehiclePasses(scene) {
  const variants = new Map(), restore = [];
  return {
    visit(o) {
      const m = o.material;
      if (!o.isMesh || !o.visible || !o.castShadow || !m || Array.isArray(m) || o.isSkinnedMesh || o.customDepthMaterial) return;
      const key = [m.shadowSide ?? 's'+m.side, +!!m.map, +!!m.alphaMap].join('/');
      if (variants.has(key)) return;
      // A reserve vehicle can be outside the scene or hidden by its parent.
      let p = o.parent;
      while (p && p !== scene && p.visible) p = p.parent;
      if (p !== scene) return;
      const d = depth.clone();
      prepare(d);
      variants.set(key, d);
      const prev = o.customDepthMaterial;
      o.customDepthMaterial = d;
      restore.push(() => { o.customDepthMaterial = prev; });
      if (!variants.has('ao') && !o.userData.aoMaterial && !o.userData.aoExclude) {
        const n = normal.clone();
        prepare(n);
        variants.set('ao', n);
        o.userData.aoMaterial = n;
        restore.push(() => { delete o.userData.aoMaterial; });
      }
    },
    restore() { for (const fn of restore) fn(); restore.length = 0; },
    dispose() { for (const m of variants.values()) m.dispose(); variants.clear(); },
  };
}

function bindings(lod, near) {
  const uniform = { value: new THREE.Vector2(0, near ? 1 : -1) }, cache = new Map();
  const variant = m => masked(m, uniform, cache);
  const slots = [];
  lod.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.material) return;
    const m = o.material;
    slots.push({ o, m, tint: Array.isArray(m) ? m.map(variant) : variant(m),
      ao: o.userData.aoMaterial, normals: variant(o.userData.aoMaterial || m.userData?.aoMaterial || normal),
      shadow: variant(o.customDepthMaterial || depth) });
  });
  return {
    uniform, cache,
    apply(on) {
      for (const s of slots) {
        const o = s.o;
        if (on) {
          // The renderer may have selected a new depth variant since the last zoom.
          s.old = o.customDepthMaterial;
          o.customDepthMaterial = s.shadow;
          o.material = s.tint;
          o.userData.aoMaterial = s.normals;
        } else {
          o.customDepthMaterial = s.old;
          o.material = s.m;
          if (s.ao) o.userData.aoMaterial = s.ao;
          else delete o.userData.aoMaterial;
        }
      }
    },
  };
}

function finish(c) {
  if (c.fading) for (const b of c.masks) b.apply(false);
  c.fading = false;
  c.weight = c.lod === 0 ? 1 : 0;
  for (const [i, lod] of c.lods) lod.visible = i === c.lod;
}

// A cut, initial reveal, explicit setZoom or destruction is immediate.
// A reversal in flight goes back from the current fraction, never from
// the opposite endpoint. Holding on the boundary leaves one level drawn.
export function selectVehicleLod(c, scale, edge, dt) {
  if (!c.lods.size) return; // renderer-free simulation
  const near = c.lods.get(0), far = c.lods.get(2);
  const fine = nearer(scale, edge, c.lod < 0 ? null : c.lod === 0);
  const want = fine && near ? 0 : far ? 2 : c.lods.keys().next().value;
  if (c.lod === want && !c.fading) return;
  const cut = c.lod < 0 || !near || !far || dt == null || (!dt && c.lod !== want);
  c.lod = want;
  if (cut) return finish(c);
  // Invisible reserves such as the aircraft pool have no pixels to blend.
  if (!c.fading) for (let p = c.root; p; p = p.parent) if (!p.visible) return finish(c);
  if (!dt) return;
  c.weight += (fine ? dt : -dt) / SECONDS;
  if (c.weight < .00001 || c.weight > .99999) return finish(c);
  if (!c.fading) {
    c.masks ??= [bindings(near, true), bindings(far, false)];
    for (const b of c.masks) b.apply(true);
    near.visible = far.visible = c.fading = true;
  }
  for (const b of c.masks) b.uniform.value.x = c.weight;
}

export function releaseVehicleLod(c) {
  if (!c?.masks) return;
  if (c.fading) finish(c);
  for (const b of c.masks) for (const m of b.cache.values()) m.dispose();
  c.masks = null;
}
