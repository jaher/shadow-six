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
import { armourScale, armourZone, oxidation, oxideMaps, oxideUniforms } from './oxidation.js';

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

// One monochrome emboss die for the fleet. Five independent rows, no
// brands or painted-on highlights. Polar U wraps along the circumference.
const dieKey = 'veh:sidewall-die';
function sidewallDie(deps) {
  deps.push(dieKey);
  const cached = sessionCache.get(dieKey);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ['7.50 - 20', '7.00 - 18', '165 - 400', '5.25 - 16', '6.00 - 16'].forEach((size,i) => {
    const y = 24*i+12;
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(size, 512, y);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(i<2 ? '6  P L Y' : '4  P L Y', 355, y);
    ctx.fillText('C O R D', 672, y);
    ctx.fillText(size, 89, y);
    ctx.fillText('Nº  0 4 1 2', 925, y);
  });
  const pixels = ctx.getImageData(0,0,c.width,c.height).data;
  const a = new Uint8Array(c.width*c.height);
  for (let i = 0; i < a.length; i++) a[i] = pixels[4*i+3];
  const die = new THREE.DataTexture(a,c.width,c.height,THREE.RedFormat);
  die.name = dieKey;
  die.wrapS = THREE.RepeatWrapping;
  die.anisotropy = 8;
  die.magFilter = THREE.LinearFilter;
  die.minFilter = THREE.LinearMipmapLinearFilter;
  die.generateMipmaps = true;
  die.needsUpdate = true;
  return scoped(dieKey, die, { bytes: textureBytes(die)/4, free: t => t.dispose() });
}

const rolling = `
  float code = floor(vPanel.w + .5);
  bool sidewall = code == 4., tyre = sidewall || code == 5.;
  float h = 0.;
  vec2 wx = dFdx(vWheel), wy = dFdy(vWheel), span = abs(wx)+abs(wy);
  float detail = (1.-smoothstep(.009,.038,span.y)) * closePaint;
  float fleck = 0.;
  if (panelSize < .006) {
    vec2 uv0 = vec2(p.z+.41*p.x,p.y-.54*p.x);
    vec2 u0x = vec2(px.z+.41*px.x,px.y-.54*px.x);
    vec2 u0y = vec2(py.z+.41*py.x,py.y-.54*py.x);
    fleck = (textureGrad(uWear,uv0*6.33,u0x*6.33,u0y*6.33).r-.5)
      * (1.-smoothstep(.0015,.006,panelSize));
  }
  if (tyre) {
    float edge = 0., groove = 0.;
    float radial = vWheel.y;
    if (sidewall) {
      float ring = abs(radial-.46);
      vec2 label = vec2(vWheel.x+.5, (uMould.x*24.+12.-(radial-.46)*105.)/128.);
      vec2 slope = vec2(1.,-105./128.);
      float raised = textureGrad(uDie,label,wx*slope,wy*slope).r * (1.-smoothstep(.078,.11,ring));
      // Rolled beads and paired protection ribs around the lettering.
      float distanceToRib = min(abs(ring-.142),min(abs(radial-.137),abs(radial-.644)));
      float rib = 1.-smoothstep(.002,.019,distanceToRib);
      float fine = (.5+.5*cos(6.2831853*radial*32.)) * smoothstep(.16,.21,ring)
        * (1.-smoothstep(.006,.016,span.y));
      edge = detail*(raised+.54*rib+.26*fine);
      h = (.0013*raised + .0011*rib + .00031*fine)*detail;
      groove = smoothstep(.005,.016,distanceToRib)*(1.-smoothstep(.016,.03,distanceToRib))*detail;
    } else {
      float t = abs(radial);
      float channel = min(abs(t-.56),abs(t-.21));
      groove = (1.-smoothstep(.009,.047,channel))*detail;
      h = -.0026*groove;
    }
    float mud = max(0.,.016 + .42*grain + .28*dirt + .56*scratch + .51*fleck);
    // Preserve the occlusion of a recessed tread even under pale dust.
    float cavity = smoothstep(.002,.032,diffuseColor.g);
    diffuseColor.rgb *= 1. + grain*1.12 + .67*edge - .57*groove + fleck*.94;
    diffuseColor.rgb = mix(diffuseColor.rgb, deposit, mud*(sidewall ? .41 : .74)*closePaint*cavity);
    roughnessFactor = clamp(.68 + .36*grain + .14*dirt - .22*edge,.37,.96);
    metalnessFactor = 0.;
  } else {
    float chrome = float(code == 3.);
    float bright = max(float(code == 1.),chrome);
    float worn = max(nick,scratch*.57);
    float dust = dirt*(.172-.12*chrome)*smoothstep(.003,.074,diffuseColor.g);
    metalnessFactor = max(bright,worn)*(.91-dust);
    roughnessFactor = clamp(.47-.15*bright-.2*chrome+.29*grain+dust-.13*worn,.115,.95);
    diffuseColor.rgb *= 1.+grain*1.29 - .21*dirt + .62*fleck;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34,.30,.24), worn*.56);
    diffuseColor.rgb = mix(diffuseColor.rgb, deposit, dust);
  }
  h += fleck*.00048;
  vec3 emboss = dFdx(h)*rx+dFdy(h)*ry;
  emboss *= sign(detR)*min(1./max(1e-10,abs(detR)),.55/max(length(emboss),1e-8));
  normal = normalize(normal - grad*(tyre?1.83:.84) - emboss);
`;

function apply(m, tile, deposit, model, deps) {
  const burnt = model.endsWith('_burnt');
  const iron = burnt && m.name === 'kit:cast_iron';
  const armour = m.name === 'veh:armourShell';
  const scale = (armour || m.name === 'kit:veh_wreck' || iron) && oxideMaps(m, deps, armour ? 'scale' : 'oxide');
  if (iron) m.color.setRGB(.027,.026,.023);
  if (burnt && m.name === 'veh:tar') {
    m.color.setRGB(.084,.068,.057);
    m.roughness = .66;
  }
  const mould = m.userData.mould;
  const die = mould && sidewallDie(deps);
  const glass = /veh:glass/.test(m.name);
  const finish = armour ? armourScale : scale ? oxidation : mould ? rolling : glass ? pane : m.name === 'cab:fittings' ? hardware
    : /veh_paint|limewash/.test(m.name) ? enamel : other;
  if (glass) {
    m.depthWrite = false;
    // Lorry glass is a solid with two faces. Saloon windows are a sheet.
    if (model.startsWith('opel_blitz_')) m.side = THREE.FrontSide;
    m.forceSinglePass = true;
    m.color.setHex(0x283940);
  }
  const previous = m.onBeforeCompile, signature = m.customProgramCacheKey();
  m.customProgramCacheKey = () => signature + '|panel' + [pane, hardware, enamel, other, rolling, oxidation, armourScale].indexOf(finish);
  m.onBeforeCompile = function (sh,r) {
    previous.call(this, sh, r);
    sh.uniforms.uWear = { value: tile };
    sh.uniforms.deposit = { value: deposit };
    if (armour) {
      sh.uniforms.uArmourZone = { value: armourZone };
      sh.fragmentShader = 'uniform vec2 uArmourZone;\n' + sh.fragmentShader;
    }
    if (scale) {
      sh.uniforms.uScaleColour = { value: scale.diff };
      sh.uniforms.uScaleNormal = { value: scale.nor };
      sh.uniforms.uScaleARM = { value: scale.arm };
      sh.fragmentShader = oxideUniforms + sh.fragmentShader;
    }
    const warp = mould ? ' vPanel.xyz += (transformed-position)*uMould.y; vWheel = surfaceUV;'
      : m.userData.rolled ? ' vPanel.xyz += (transformed-position)*uRollScale;' : '';
    if (m.userData.rolled) {
      sh.uniforms.uRollScale = { value: m.userData.rolled };
      sh.vertexShader = 'uniform float uRollScale;\n' + sh.vertexShader;
    }
    sh.vertexShader = 'attribute vec4 panel; varying vec4 vPanel;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvPanel = vec4(panel.xyz/4096.,panel.w);' + warp);
    sh.fragmentShader = 'varying vec4 vPanel; uniform sampler2D uWear; uniform vec3 deposit;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + readWear + finish);
    if (mould) {
      sh.uniforms.uDie = { value: die };
      sh.uniforms.uMould = { value: new THREE.Vector2(mould.type,mould.scale) };
      const code = 'uniform vec2 uMould; varying vec2 vWheel;\n';
      // refinement() supplies the same blended vertex and UV in every pass.
      sh.vertexShader = code + sh.vertexShader;
      sh.fragmentShader = code + 'uniform sampler2D uDie;\n' + sh.fragmentShader;
    }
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
    if (!m.map && !/^(kit:veh_wreck|veh:(glass|black|chrome|gunmetal|leather|wheel)|cab:)/.test(m.name)
        && !(model.endsWith('_burnt') && /^(kit:cast_iron|veh:tar|veh:armourShell)$/.test(m.name))) return;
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
    apply(m, tile, deposit, model, deps);
  });
}
