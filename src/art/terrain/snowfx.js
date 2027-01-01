/**
 * Snow effects: (1) top-facing snow accumulation shader patch usable on ANY MeshStandard/Physical material
 * (roofs, props, vehicles, trees); (2) falling + ground-blowing snow particles that follow the camera.
 * @module terrain-b/snowfx
 */
import * as THREE from 'three';
import { snowControls } from '../../engine/snow-layers.js';
import { WIND_GLSL, WIND_UNIFORMS } from '../../world/wind.js';

export const SNOW_COVER_GLSL = /* glsl */ `
uniform float uSnowAmt;
uniform float uSnowBias, snowCover, snowSky, snowCrust, snowWrap;
varying vec3 vScWP;
varying vec3 vScWN;
float scHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float scNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(scHash(i), scHash(i + vec3(1, 0, 0)), f.x), mix(scHash(i + vec3(0, 1, 0)), scHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(scHash(i + vec3(0, 0, 1)), scHash(i + vec3(1, 0, 1)), f.x), mix(scHash(i + vec3(0, 1, 1)), scHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// amount 0..1: how much of the up-facing surface is covered; returns coverage
float snowCoverage(vec3 wN, vec3 wP, float amt) {
  float n = scNoise(wP * 1.7) * 0.55 + scNoise(wP * 7.3) * 0.3 + scNoise(wP * 23.0) * 0.15;
  float up = clamp(wN.y, -1.0, 1.0);
  return smoothstep(0.42, 0.62, up * (0.55 + 0.6 * amt) + (n - 0.5) * 0.55 + uSnowBias + amt * 0.25 - 0.1) * step(0.001, amt);
}
`;

/**
 * Patch a material so up-facing surfaces receive snow (keeps any existing onBeforeCompile).
 * @param {THREE.Material} material MeshStandardMaterial/MeshPhysicalMaterial
 * @param {{amount?:number, bias?:number}} [o]
 * @returns {{uniforms:{uSnowAmt:{value:number}, uSnowBias:{value:number}}}} set .uniforms.uSnowAmt.value to animate
 */
export function addSnowCover(material, o = {}) {
  const U = o.uniforms || { uSnowAmt: { value: o.amount ?? 1 }, uSnowBias: { value: o.bias ?? 0 } }; // o.uniforms: shared set
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    Object.assign(sh.uniforms, U, snowControls);
    sh.vertexShader = 'varying vec3 vScWP;\nvarying vec3 vScWN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      {
        vec4 scp = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          scp = batchingMatrix * scp;
        #endif
        #ifdef USE_INSTANCING
          scp = instanceMatrix * scp;
        #endif
        vScWP = (modelMatrix * scp).xyz;
        // Three has already applied inverse scale and the normal matrix.
        // A position transform would turn a tall post's sides towards the sky.
        vScWN = transformDirectionByInverseViewMatrix(transformedNormal, viewMatrix);
      }`);
    sh.fragmentShader = SNOW_COVER_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float scCov = snowCover * snowCoverage(normalize(vScWN), vScWP, uSnowAmt);
        #ifdef SNOW_EXPOSURE
          scCov *= SNOW_EXPOSURE;
        #endif
        float frostPx = max(length(dFdx(vScWP)), length(dFdy(vScWP)));
        float scGrain = 0.;
        if (scCov > 0. && frostPx < .022) {
          scGrain = (scNoise(vScWP * 21.)-.5) * snowCrust * (1. - smoothstep(.008,.022,frostPx));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82,.85,.89) + scGrain*.09, scCov);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .70 + scGrain * .18, scCov);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1.0 - scCov;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= 1. + scCov * (vec3(-.04,.09,.29) * snowSky + .09 * snowWrap);`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|snowcover';
  material.needsUpdate = true;
  return { uniforms: U };
}

const FLAKE_VERT = WIND_GLSL + /* glsl */ `
uniform vec2 uOff;            // integrated mean wind displacement (m), step 4w
attribute vec4 aSeed;         // xyz in [0,1), w size/type random
uniform float uTime;
uniform vec3 uOrigin;         // box min corner (follows the camera target)
uniform vec3 uBox;            // box size
uniform sampler2D uFieldHeight;
uniform vec4 uFieldUV;
uniform float snowFall, snowBlow, snowPowder;
uniform float uPxPerM;
uniform float uGround;        // gust envelope
varying float vA;
void main() {
  // A particle never switches between falling and drifting in a gust.
  float drift = 1. - step(.24, aSeed.w);
  float fall = mix(0.9 + aSeed.w * 0.9, 0.12, drift);
  vec3 p = aSeed.xyz * uBox + vec3(uOff.x, 0.0, uOff.y) * mix(1.0, 1.35, drift) + vec3(0.0, -fall * uTime, 0.0);
  // gusts: local deviation from the mean wind swirls the flakes (bounded offset, no teleporting when it changes)
  vec4 wS = windSample(mod(p.xz - uOrigin.xz, uBox.xz) + uOrigin.xz);
  p.xz += (wS.xy - uWindA.xy * uWindA.z * uWindC.z) * (0.35 + 0.5 * drift);
  p.x += sin(uTime * (0.7 + aSeed.w) + aSeed.y * 40.0) * 0.35;
  p.z += cos(uTime * (0.6 + aSeed.w) + aSeed.x * 40.0) * 0.35;
  p = mod(p - uOrigin, uBox) + uOrigin;
  vec3 local = (p-uOrigin) / uBox;
  vec2 side = min(local.xz, 1.-local.xz);
  float alpha = smoothstep(0.,.16,min(side.x,side.y));
  float floorY = texture2D(uFieldHeight, p.xz * uFieldUV.xy + uFieldUV.zw).r;
  float size = fract(aSeed.w * 13.7);
  float dust = drift * step(.68, size);
  if (drift > .5) {
    float eddy = .5 + .5*sin(uTime*1.75 + aSeed.x*50. + wS.z*1.3);
    float lift = aSeed.y * aSeed.y * (.17 + .64*eddy);
    p.y = floorY + .045 + lift + dust*.045;
    alpha *= uGround * (1. + eddy) * mix(.42 * snowBlow, .21 * snowPowder, dust);
  } else {
    alpha *= .74 * snowFall * smoothstep(.0,.17,p.y-floorY) * smoothstep(0.,.11,1.-local.y);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Use view depth, not intersection with y=0. Looking up used to shrink
  // all flakes, and looking down blew up a wall of screen-sized circles.
  float px = isOrthographic ? uPxPerM : uPxPerM / max(1.,-mv.z);
  float sz = mix(mix(.012,.038,size*size), .013 + dust*.17, drift) * px;
  gl_PointSize = clamp(sz,1.3,mix(5.5,23.,dust));
  if (!isOrthographic) alpha *= smoothstep(1.2,4.7,-mv.z);
  vA = alpha * clamp(sz / 1.3,.19,1.);
}`;
const FLAKE_FRAG = /* glsl */ `
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = (1. - smoothstep(.065,.5,length(d))) * vA;
  if (a < .002) discard;
  gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * 1.2, a);
}`;

/**
 * Falling/blowing snow particles.
 * @param {object} ctx terrain ctx ({scene, W, D, windDir, opts}) @param {{snowFlakes:number}} Q
 */
export function createSnowFx(ctx, Q) {
  // One linearly filtered half-float height sample per particle. Bounded
  // independently of ground tessellation or map size, no depth copy.
  const nx = Math.min(255, Math.ceil(ctx.W * 1.5));
  const nz = Math.min(255, Math.ceil(ctx.D * 1.5));
  const h = new Uint16Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    h[j*(nx+1)+i] = THREE.DataUtils.toHalfFloat(ctx.heightAt(i*ctx.W/nx,j*ctx.D/nz));
  }
  const field = new THREE.DataTexture(h, nx + 1, nz + 1, THREE.RedFormat, THREE.HalfFloatType);
  field.magFilter = field.minFilter = THREE.LinearFilter;
  field.unpackAlignment = 1;
  field.needsUpdate = true;
  const { scene } = ctx;
  let pts = null;
  const U = {
    uTime: { value: 0 }, uOrigin: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(70, 22, 50) },
    uFieldHeight: { value: field },
    uFieldUV: { value: new THREE.Vector4(nx/((nx+1)*ctx.W),nz/((nz+1)*ctx.D),.5/(nx+1),.5/(nz+1)) },
    snowFall: snowControls.snowFall, snowPowder: snowControls.snowPowder, snowBlow: snowControls.snowBlow,
    uPxPerM: { value: 20 }, uGround: { value: 0.22 }, uOff: { value: new THREE.Vector2() }, ...WIND_UNIFORMS,
  };
  let lastWt = null;
  const mat = new THREE.ShaderMaterial({ vertexShader: FLAKE_VERT, fragmentShader: FLAKE_FRAG, uniforms: U, transparent: true, depthWrite: false });
  function build(n) {
    n = Math.round(n * (ctx.opts.snowfall ?? 1));
    if (pts?.geometry.attributes.aSeed.count === n) return;
    if (pts) { scene.remove(pts); pts.geometry.dispose(); }
    const a = new Float32Array(n * 4);
    // Retain the same particles when changing preset. A different draw
    // budget appends or removes a suffix, leaving the shared prefix intact.
    let state = ctx.opts.seed ?? 7;
    for (let i = 0; i < a.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      a[i] = state / 4294967296;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('aSeed', new THREE.BufferAttribute(a, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    pts = new THREE.Points(g, mat);
    pts.frustumCulled = false; pts.renderOrder = 5; pts.name = 'snowfall';
    scene.add(pts);
  }
  build(Q.snowFlakes);
  const tgt = new THREE.Vector3(), dir = new THREE.Vector3();
  return {
    points: () => pts,
    update(dt, camera, time) {
      U.uTime.value = time;
      // step 4w: integrate the mean mission wind (sim time → frozen while paused); ground drift grows with the wind
      const A = WIND_UNIFORMS.uWindA.value, env = WIND_UNIFORMS.uWindC.value[2] || 1;
      const dw = lastWt == null ? 0 : Math.min(0.5, Math.max(0, A[3] - lastWt));
      lastWt = A[3];
      const sp = A[2] * env * (ctx.opts.snowWind ?? 1);
      U.uOff.value.x += A[0] * sp * dw; U.uOff.value.y += A[1] * sp * dw;
      U.uGround.value = .23 + .77 * Math.min(1, Math.max(0, (sp - 3) / 9));
      if (!camera) return;
      camera.getWorldDirection(dir);
      // Centre on the visible field through the long-lens zoom. Once the
      // eye is low, keep it inside the box even looking along the horizon.
      const above = camera.position.y, ground = above / Math.max(0.1, -dir.y);
      const aerial = THREE.MathUtils.smoothstep(above, 9, 19) * THREE.MathUtils.smoothstep(-dir.y, .1, .32);
      const t = camera.isOrthographicCamera ? ground : THREE.MathUtils.lerp(10, ground, aerial);
      tgt.copy(camera.position).addScaledVector(dir, t);
      const B = U.uBox.value;
      U.uOrigin.value.set(tgt.x - B.x / 2, -0.5, tgt.z - B.z / 2);
      if (camera.isOrthographicCamera) U.uPxPerM.value = (ctx.gl.domElement.height / ((camera.top - camera.bottom) / camera.zoom));
      else U.uPxPerM.value = ctx.gl.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    },
    setQuality(Q2) { build(Q2.snowFlakes); },
    dispose() { if (pts) { scene.remove(pts); pts.geometry.dispose(); } field.dispose(); mat.dispose(); },
  };
}
