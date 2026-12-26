/** Baked steel, rust and enamel. One set for every wreck in the road
 * library, registered to the sheet metal before its doors and wheels move. */
import * as THREE from 'three';
import { scoped } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

const url = new URL('../../assets/textures/fleet/', import.meta.url).href;
const key = 'veh:oxide';

export function oxideMaps(m, deps) {
  if (typeof document === 'undefined') return;
  let set = sessionCache.get(key);
  if (!set) {
    set = {};
    for (const channel of ['diff', 'nor', 'arm']) {
      const t = loadCompressedTexture(url + 'oxide_' + channel + '.webp');
      if (channel === 'diff') t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      set[channel] = t;
    }
    scoped(key, set, { bytes: 3 * 1048576, free: s => Object.values(s).forEach(t => t.dispose()) });
  }
  if (!deps.includes(key)) deps.push(key);
  // The old UV set is a baked paint atlas with different islands on
  // each LOD. Do not upload both finishes. The GLB cache owns the old maps.
  m.map = m.normalMap = m.roughnessMap = m.metalnessMap = m.aoMap = null;
  return set;
}

// Sample in metres, using the unposed panel differentials for both the
// mip footprints and tangent-to-view transform. The low-frequency wash
// is independent of the 63 cm flaked paint tile.
export const oxideUniforms = `
uniform sampler2D uScaleColour, uScaleNormal, uScaleARM;
void readScale(vec2 pos, vec2 dx, vec2 dy, float weight,
    inout vec3 pigment, inout vec3 arm, inout vec2 slope) {
  if (weight < .001) return;
  vec2 uv = pos / .63;
  vec2 x = dx / .63, y = dy / .63;
  pigment += textureGrad(uScaleColour, uv, x, y).rgb * weight;
  arm += textureGrad(uScaleARM, uv, x, y).rgb * weight;
  vec3 relief = textureGrad(uScaleNormal, uv, x, y).xyz * 2. - 1.;
  slope -= relief.xy * (weight / max(relief.z, .4));
}
`;

export const oxidation = `
  // Keep the original recess shading, without multiplying another rust
  // colour by the almost black paint baked into the model vertices.
  float recess = smoothstep(.001,.050,diffuseColor.r);
  vec3 pigment = vec3(0.), arm = vec3(0.), slope = vec3(0.);
  vec3 f = p + vec3(.73,-.41,.16);
  readScale(f.xy, px.xy, py.xy, weights.z, pigment, arm, slope.xy);
  readScale(f.zx, px.zx, py.zx, weights.y, pigment, arm, slope.zx);
  readScale(f.yz, px.yz, py.yz, weights.x, pigment, arm, slope.yz);
  vec2 weather = vec2(.28*p.x + .34*p.z, .23*p.y - .14*p.x + .09*p.z);
  vec4 smoke = texture2D(uWear,weather);
  float ash = smoothstep(.37,.72,smoke.r);
  float road = 1.-smoothstep(.05,.78,p.y);
  float carbon = .14 + .39*(1.-ash) + .11*road;
  float dust = (.024 + .15*road + .079*weights.y)*ash;
  float metal = arm.b * (1. - carbon);
  vec3 iron = vec3(.088,.072,.06) + vec3(.068,.079,.091)*ash;
  vec3 oxide = mix(iron,pigment,.53 + .18*grain);
  oxide *= mix(vec3(1.),vec3(.12,.135,.15),carbon);
  oxide = mix(oxide, deposit, dust);
  float code = floor(vPanel.w+.5);
  float edge = float(code == 1. || code == 9.);
  float bowl = float(code == 10.);
  float pressed = float(code == 8.);
  float wire = float(code == 11.);
  oxide *= 1. + .61*edge - .34*pressed - .64*bowl - .52*wire;
  if (code == 12.) {
    float u = p.x + .033*p.y;
    float fins = .5 + .5*cos(u*580.);
    float resolve = 1.-smoothstep(.002,.009,abs(px.x)+abs(py.x));
    oxide *= .17 + .09*resolve*(fins-.5);
    metal *= .48;
  }
  if (code == 13.) {
    oxide = mix(oxide,vec3(.51,.452,.343),clamp(.87 + grain - nick,0.,1.));
    metal *= .19;
  }
  diffuseColor.rgb = oxide * arm.r * (.275 + .72 * recess + .41*edge);
  metalnessFactor = clamp(metal + .23*nick + .32*edge + .39*bowl,0.,.93);
  roughnessFactor = clamp(mix(arm.g,.66,.31) + .15*carbon + .21*grain - .12*nick - .22*(edge+bowl),.32,.96);
  vec3 scaled = dot(px,slope)*rx + dot(py,slope)*ry;
  scaled *= sign(detR)*min(1.32/max(1e-10,abs(detR)),.52/max(length(scaled),1e-8));
  normal = normalize(normal - grad - scaled*(.74*closePaint));
`;
