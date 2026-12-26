/** Baked steel, rust and enamel. One set for every wreck in the road
 * library, registered to the sheet metal before its doors and wheels move. */
import * as THREE from 'three';
import { scoped } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

const url = new URL('../../assets/textures/fleet/', import.meta.url).href;
// Updated by prepareVehicleArt. Cached shared wrecks can survive a
// transition from snow to the desert without duplicating their maps.
export const armourZone = new THREE.Vector2();

export function oxideMaps(m, deps, family = 'oxide') {
  const key = 'veh:' + family;
  if (typeof document === 'undefined') return;
  let set = sessionCache.get(key);
  if (!set) {
    set = {};
    for (const channel of ['diff', 'nor', 'arm']) {
      const t = loadCompressedTexture(url + family + '_' + channel + '.webp');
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

// Rolled plate and burned-through enamel. Stable metric coordinates
// keep the steel underneath the same chips on both model levels.
export const armourScale = `
  vec3 pigment = vec3(0.), arm = vec3(0.), slope = vec3(0.);
  const float scale = .63/.92;
  vec3 f = (p+vec3(.067,-.091,.24))*scale;
  readScale(f.xy, px.xy*scale, py.xy*scale, weights.z, pigment, arm, slope.xy);
  readScale(f.zx, px.zx*scale, py.zx*scale, weights.y, pigment, arm, slope.zx);
  readScale(f.yz, px.yz*scale, py.yz*scale, weights.x, pigment, arm, slope.yz);
  float ao = diffuseColor.r, edge = diffuseColor.g, heat = diffuseColor.b;
  float low = 1.-smoothstep(.1,1.02,p.y);
  float above = smoothstep(.3,.94,weights.y);
  // A second metre scale sets the *extent* of damage. Sheets of hot gas
  // darken the hatches and streak upwards from the fighting compartment.
  vec2 panelUV = vec2(.086*p.x + .093*p.z, .124*p.y+.088*p.x-.039*p.z);
  float soot = texture2D(uWear,panelUV+.39,3.7).r;
  float temper = texture2D(uWear,panelUV.yx*2.51+.16,2.4).r;
  float runoff = texture2D(uWear,vec2(.48*(p.x-p.z),.119*p.y),1.16).r;
  float scorch = 1.-smoothstep(.13,1.51,abs(p.z+.58*p.y-.64)+.13*abs(p.x));
  // Keep the burn local to the breach, engine deck and turret ring.
  // Discolour the metal progressively beyond the edge of the soot.
  float plume = length(vec2(.84*p.x+.71, p.z+.38*p.y+.135));
  float blister = 1.-smoothstep(.16,.91,plume+.34*(temper-.5));
  float deck = smoothstep(1.04,1.72,-p.z+.29*p.x+.69*(runoff-.5));
  float carbon = .37 + 1.04*(.5-soot)+.38*(.5-temper)+.29*(.5-runoff);
  carbon += .37*heat + .062*low + .15*scorch + .33*blister + .119*deck;
  float dark = smoothstep(.51,.76,carbon+.049*grain);
  float enamel = (1.-smoothstep(.21,.548,carbon-.23*grain)) * (1.-heat);
  float spots = smoothstep(.53,.69,temper+.41*(runoff-.5)-.31*grain);
  float chips = clamp(arm.b*1.21+.86*nick+.38*scratch+edge*.48,0.,1.);
  vec3 oxide = mix(vec3(.109,.069,.043),vec3(.284,.121,.049),spots);
  vec3 steel = mix(vec3(.061,.064,.068),vec3(.158,.179,.195),temper);
  vec3 old = mix(vec3(.122,.153,.175),vec3(.384,.278,.171),uArmourZone.y);
  vec3 colour = mix(steel,oxide,.69*spots+.21*heat);
  colour = mix(colour,old,.87*enamel*(1.-chips));
  colour = mix(colour,vec3(.023,.024,.027),.92*dark);
  colour += vec3(.064,.022,.004)*smoothstep(.16,.42,blister)*(1.-dark);
  colour = mix(colour,vec3(.34,.304,.24),chips*(.13+.28*enamel+.46*edge));
  float flake = smoothstep(.07,.34,arm.b);
  colour *= (.69+pigment*1.31+grain*.52);
  colour += pigment*(.12*enamel+.013*dark+.065*flake);
  float dust = (.19*low+.096*above+.026)*smoothstep(.29,.62,runoff-.47*grain);
  float frost = uArmourZone.x*above*smoothstep(.4,.61,soot+.48*grain);
  colour = mix(colour,mix(vec3(.202,.162,.112),vec3(.392,.287,.154),uArmourZone.y),dust);
  colour = mix(colour,vec3(.55,.58,.64),frost*.6);
  diffuseColor.rgb = colour * (1.24*ao*arm.r) * (.54+.46*smoothstep(.01,.49,p.y));
  metalnessFactor = clamp(.22+.44*arm.b+.32*chips-.16*enamel-.22*dark-.13*dust-.61*frost,.018,.87);
  roughnessFactor = clamp(.21+.56*arm.g+.17*dark+.07*spots+.38*grain-.25*chips,.27,.98);
  vec3 grainSlope = dot(px,slope)*rx + dot(py,slope)*ry;
  grainSlope *= sign(detR)*min(1.12/max(1e-10,abs(detR)),.47/max(length(grainSlope),1e-8));
  normal = normalize(normal - grad - grainSlope*(.85*closePaint));
`;
