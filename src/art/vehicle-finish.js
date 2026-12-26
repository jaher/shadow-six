/**
 * Weathering for moving coachwork. The exporter quantizes coordinates
 * independently of the texture atlas. Bake the metre positions with the
 * doors closed and wheels at rest, once on the shared mesh. The same fleck
 * stays on the same panel as it turns, including across atlas seams.
 */
import * as THREE from 'three';
import { sessionCache } from '../engine/asset-cache.js';
import { scoped, textureBytes } from '../engine/scoped-assets.js';
import { hash2, pfbm, rng } from './terrain/noise.js';

const key = 'veh:enamel-grain';
const smooth = THREE.MathUtils.smoothstep;

/** One linear tile shared by all paint, fittings and glass. The channels
 * carry surface variation, fine scratches, exposed metal and relief. */
export function paintWear() {
  const n = 256, data = new Uint8ClampedArray(4 * n * n), rand = rng(396);
  const scuffs = new Float32Array(n * n);
  for (let c = 0; c < 87; c++) {
    const x = n * rand(), y = n * rand(), a = rand() * Math.PI;
    const l = 3 + rand() ** 4 * 42, dx = Math.cos(a), dy = Math.sin(a);
    for (let i = 0; i < l; i += .52) {
      const s = i / l, xx = x + i * dx, yy = y + i * dy + s * s * 2;
      const strength = Math.sin(Math.PI * s) * (.55 + .45 * rand());
      for (let j = Math.floor(yy); j <= yy + 1; ++j) for (let k = Math.floor(xx); k <= xx + 1; ++k) {
        const idx = (j & 255) * n + (k & 255);
        scuffs[idx] = Math.max(scuffs[idx], (1 - Math.abs(j - yy)) * (1 - Math.abs(k - xx)) * strength);
      }
    }
  }
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
    const grain = hash2(x, y, 4) - .5;
    const speckle = pfbm(x, y, n, 34, 3, 205);
    const stain = pfbm(x, y, n, 5, 5, 611);
    const chip = smooth(speckle + .21 * grain + .37 * (stain - .5), .82, .93);
    const scratch = scuffs[i];
    data[i * 4] = 20 + 111 * stain + 104 * speckle + 62 * grain;
    data[i * 4 + 1] = 255 * scratch;
    data[i * 4 + 2] = 255 * chip;
    data[i * 4 + 3] = 103 + 66 * speckle + 56 * grain - 105 * chip - 89 * scratch;
  }
  const t = new THREE.DataTexture(new Uint8Array(data.buffer), n, n);
  t.name = key;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** 0.25 mm coordinate resolution, plus a material code on the interior
 * fittings. A 16 m cube covers a road vehicle including its wheel pivots. */
export function panelCoordinates(g, matrix) {
  const p = g.attributes.position, pt = new THREE.Vector3();
  const arr = new Int16Array(p.count * 4), finish = g.attributes.finish;
  for (let i = 0; i < p.count; i++) {
    pt.fromBufferAttribute(p, i).applyMatrix4(matrix);
    arr[4 * i] = Math.round(pt.x * 4096);
    arr[4 * i + 1] = Math.round(pt.y * 4096);
    arr[4 * i + 2] = Math.round(pt.z * 4096);
    arr[4 * i + 3] = finish ? finish.getX(i) : 0;
  }
  g.setAttribute('panel', new THREE.Int16BufferAttribute(arr, 4));
  if (finish) g.deleteAttribute('finish');
}

// Use the derivatives of position in the rest frame, rather than the
// view-space normal, to blend the three projections around a rolled edge.
const readWear = `
  vec3 p = vPanel.xyz;
  vec3 px = dFdx(p), py = dFdy(p);
  float panelSize = max(length(px), length(py));
  float closePaint = 1. - smoothstep(.009, .043, panelSize);
  float nick = 0., scratch = 0., grain = 0., dirt = 0., relief = 0.;
  vec3 weights = abs(cross(px,py));
  weights /= max(1e-12, max(weights.x,max(weights.y,weights.z)));
  weights *= weights;
  weights *= weights;
  weights /= max(1e-5,weights.x + weights.y + weights.z);
  if (closePaint > 0.) {
    vec3 f = p*1.93;
    vec4 micro = textureGrad(uWear,f.xy,px.xy*1.93,py.xy*1.93)*weights.z
               + textureGrad(uWear,f.zx,px.zx*1.93,py.zx*1.93)*weights.y
               + textureGrad(uWear,f.yz,px.yz*1.93,py.yz*1.93)*weights.x;
    // An oblique second scale breaks the tile and draws streaks in the
    // direction of runoff. No camera-relative or time-varying offsets.
    mat3x2 basis = mat3x2(.64,.12, .05,.292, -.57,.143);
    vec4 stain = textureGrad(uWear,basis*p,basis*px,basis*py);
    float noise = stain.x-.5;
    nick = closePaint*micro.z;
    scratch = closePaint*micro.y;
    grain = closePaint*(micro.x-.5);
    dirt = closePaint*clamp(.23 + 2.9*noise - grain + .5*(1.-smoothstep(.25,.97,p.y)),0.,1.);
    relief = closePaint*(micro.w-.53);
  }
  // Differentials in the tangent plane. The fade removes the sub-pixel
  // normal before it can become a moving specular highlight.
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 rx = cross(sy, normal), ry = cross(normal, sx);
  float detR = dot(sx,rx);
  vec3 grad = dFdx(relief)*rx + dFdy(relief)*ry;
  grad *= sign(detR)*min(.00039/max(1e-10,abs(detR)),.19/max(length(grad),1e-8));
`;

const enamel = `
  float damp = smoothstep(.05, .62, dirt);
  float rust = nick * damp;
  float wear = nick - rust;
  vec3 pigment = diffuseColor.rgb;
  pigment *= 1. + .92*grain - .23*dirt + .47*scratch;
  pigment = mix(pigment, vec3(.32,.29,.237), .60*wear);
  pigment = mix(pigment, vec3(.123,.047,.016), .72*rust);
  float road = 1. - smoothstep(.35,1.18,p.y);
  float over = smoothstep(.1,.89, weights.y);
  // Dust builds up above sills, splash marks on the lower panels.
  float sediment = (.1 + .38*road + .19*over)*dirt;
  diffuseColor.rgb = mix(pigment, deposit, sediment);
  float r = .26 + .32*roughnessFactor + .28*grain + .18*dirt - .12*scratch;
  roughnessFactor = clamp(mix(roughnessFactor, r, closePaint) + rust*.18 - wear*.17, .23, 1.);
  metalnessFactor = mix(metalnessFactor, .84, wear*(1.-sediment));
  normal = normalize(normal-grad);
`;

const hardware = `
  // One draw for the instrument glass, brightwork, rubber seals, seat
  // fabric and painted liners. Sharp trim is the only exposed metal.
  float code = floor(vPanel.w + .5);
  float bright = float(code == 1.);
  float fabric = float(code == 2.);
  float polished = float(code == 3.);
  float rig = max(polished,bright);
  metalnessFactor = rig*(.89-.32*dirt);
  roughnessFactor = clamp(.56 + .32*fabric - .27*bright - .445*polished
      + grain*.38 + .13*dirt + .08*scratch,.09,.98);
  diffuseColor.rgb *= 1. + .94*grain - .19*dirt + .55*scratch;
  normal = normalize(normal - grad*(.89 + fabric*.91 - .75*rig));
`;

const pane = `
  normal = normalize(normal - grad*.057);
  float smudge = (dirt*.23 + .31*abs(grain))*closePaint;
  roughnessFactor = clamp(.064 + smudge*.49 + .14*scratch,.05,.52);
  float grazing = 1.-abs(dot(normal,normalize(vViewPosition)));
  float reflectance = pow(grazing,3.);
  // Keep the environment highlight in the clear part of thin glass
  // when the scene composites it over the opaque cab.
  diffuseColor.a = min(.88, diffuseColor.a*.62 + .54*reflectance + .32*smudge + .135*scratch);
  diffuseColor.rgb += deposit * (.41*smudge + .25*scratch);
`;

const other = `
  diffuseColor.rgb *= 1. + .79*grain - .16*dirt + .19*scratch;
  roughnessFactor = clamp(roughnessFactor + .24*grain + .1*dirt,.12,1.);
  normal = normalize(normal - grad*.89);
`;

function apply(m, tile, deposit, truck) {
  const glass = /veh:glass/.test(m.name);
  const finish = glass ? pane : m.name === 'cab:fittings' ? hardware
    : /veh_paint|limewash/.test(m.name) ? enamel : other;
  if (glass) {
    m.depthWrite = false;
    // Lorry glass is a solid with two faces. Saloon windows are a sheet.
    if (truck) m.side = THREE.FrontSide;
    m.forceSinglePass = true;
    m.color.setHex(0x283940);
  }
  const previous = m.onBeforeCompile, signature = m.customProgramCacheKey();
  m.customProgramCacheKey = () => signature + '|panel' + [pane, hardware, enamel, other].indexOf(finish);
  m.onBeforeCompile = function (sh,r) {
    previous.call(this, sh, r);
    sh.uniforms.uWear = { value: tile };
    sh.uniforms.deposit = { value: deposit };
    sh.vertexShader = 'attribute vec4 panel; varying vec4 vPanel;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvPanel = vec4(panel.xyz/4096.,panel.w);');
    sh.fragmentShader = 'varying vec4 vPanel; uniform sampler2D uWear; uniform vec3 deposit;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + readWear + finish);
    if (glass) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight += reflectedLight.indirectSpecular * 2.35;\n#include <opaque_fragment>');
  };
}

export function vehicleFinish(root, model, deps) {
  const used = new Set();
  const snow = model.includes('winter'), desert = model.includes('dak');
  const deposit = new THREE.Color(snow ? 0xd2d3cf : desert ? 0xb4996b : 0x75685a);
  let tile;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || !o.material?.isMeshStandardMaterial) return;
    const m = o.material;
    if (m.transparent && !/veh:glass/.test(m.name)) return;
    if (!m.map && !/^(veh:(glass|black|chrome|gunmetal|leather)|cab:)/.test(m.name)) return;
    panelCoordinates(o.geometry, o.matrixWorld);
    if (used.has(m)) return;
    if (!tile) {
      tile = sessionCache.get(key);
      if (!tile) {
        tile = paintWear();
        scoped(key, tile, { bytes: textureBytes(tile), free: t => t.dispose() });
      }
      deps.push(key);
    }
    used.add(m);
    apply(m, tile, deposit, model.startsWith('opel_blitz_'));
  });
}
