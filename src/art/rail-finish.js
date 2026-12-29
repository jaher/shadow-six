/** Worn steel, tarred sleepers and broken winter ballast. Shares the
 * roof scan, material maps, sky light and the ground's live trail field. */
import * as THREE from 'three';
import { scopedMemo } from '../engine/scoped-assets.js';
import { snowControls } from '../engine/snow-layers.js';
import { dressingMaterial } from './dressing.js';
import { snowScan } from './snow-crust.js';
import { SNOW_LIGHT } from './terrain/snow-light.js';

const finishes = new Map(), deformation = new WeakMap();
// A track can be on a moving link span or on the map extension. Read
// boot impressions only inside the playable field, in world space.
export function stampRails(root, terrain, grid) {
  const tex = terrain?.trails?.rtDef?.texture, links = new Set();
  if (!tex) return;
  root.traverse(o => {
    const u = deformation.get(o.material);
    if (u) links.add(u);
  });
  for (const u of links) {
    u.railHistory.value = tex;
    u.railScale.value.set(1/grid.width,1/grid.depth);
  }
  return () => {
    for (const u of links) if (u.railHistory.value === tex) {
      u.railHistory.value = null; u.railScale.value.set(0,0);
    }
  };
}

const METAL = /* glsl */ `
  // A thin running strip on the crown. The web keeps the oxidised
  // cast-iron colours and the spike heads get a dull rubbed highlight.
  float lateral = abs(vRail.y);
  float width = fwidth(vRail.y);
  float head = 1. - smoothstep(.019, .042, lateral);
  // Band-limit the rubbed highlight in the distance. The oxidised side
  // of each head and the foot remain rough even on the busiest tracks.
  float polish = head * (1. - .65*smoothstep(.017, .10, width));
  float wear = smoothstep(.004, .038, dot(diffuseColor.rgb,vec3(.333)));
  #ifdef SIDING
    polish *= .52 + .36*wear;
  #endif
  vec3 scale = mix(vec3(.049,.029,.019), vec3(.196,.103,.053), wear);
  float stain = .84 + .11*sin(vRail.x*1.1) + .05*sin(vRail.x*9.43);
  vec3 edge = vec3(.46,.49,.50) * (.82 + .25*wear);
  diffuseColor.rgb = mix(scale * stain, edge, polish);
  if (vRail.y > .30) diffuseColor.rgb *= .65;
`;
const CLOUD = /* glsl */ `
  uniform sampler2D railCrust, railSurface, railIce, railHistory;
  uniform vec2 railScale;
  uniform float snowCover, snowPrint;
`;
const LAY = /* glsl */ `
  vec3 p = cameraPosition - mat3(transpose(viewMatrix))*vViewPosition;
  vec3 basis = transformDirectionByInverseViewMatrix(normalize(vNormal),viewMatrix);
  vec2 u = p.xz*railScale;
  float rut = 0.;
  if(all(greaterThan(u,vec2(0.))) && all(lessThan(u,vec2(1.)))) {
    vec2 trace = textureLod(railHistory,u,0.).rg;
    rut = smoothstep(.018,.55,trace.r+.38*trace.g) * snowPrint;
  }
  vec2 st = vec2(p.x,-p.z);
  vec2 crustUV = st*.91 + .055*sin(st.yx*1.63);
  vec4 crust = texture(railSurface,crustUV);
  vec3 arm = texture(railIce,crustUV).rgb;
  vec2 slope = texture(railCrust,crustUV).xy*2.-1.;
  float gust = .5 + .28*sin(p.x*4.2+sin(p.z*3.13)) + .22*sin(p.z*1.11+p.x*2.02);
  float small = dot(crust.rgb,vec3(.3333))-.79;
  // Snow packed under a boot stays damp and dark. Disturb the crust on
  // a finer length scale around the edges of a load-bearing sleeper.
  float loose = gust + small*2.35 + (.77-arm.r)*.33;
  float occlusion = 1.;
  #ifdef SLEEPERS
    float dose = smoothstep(.60,.91,loose) * .92;
    diffuseColor.rgb *= vec3(1.29,1.25,1.17);
  #else
    float side = abs(vRail.y);
    float ridge = smoothstep(.88,1.24,side);
    float seat = abs(fract((vRail.x-.30)/.65+.5)-.5)*.65;
    occlusion = (.64 + .36*smoothstep(.086,.18,seat))
              * (.66 + .34*smoothstep(.057,.17,abs(side-.7175)));
    occlusion = mix(occlusion,1.,ridge);
    // The edges of the ballast banks are drifted in. The crushed centre
    // has occasional high stones poking through and crevices full of ice.
    float rock = dot(diffuseColor.rgb,vec3(.3333));
    float dose = smoothstep(.36,.82,loose + ridge*.45 + .15 - rock*.84);
    // Shade the shoulder like loose snow instead of an extruded curb.
    dose = mix(dose,1.,ridge);
    diffuseColor.rgb *= .71;
  #endif
  float cover = snowCover * dose * smoothstep(.17,.78,basis.y) * (1.-.86*rut);
  diffuseColor.rgb *= mix(1.,.59,rut);
  diffuseColor.rgb = mix(diffuseColor.rgb, crust.rgb * (.84+.13*gust), cover);
`;
const ROUGH = /* glsl */ `
  roughnessFactor = mix(roughnessFactor,arm.g,cover) * (1.-.36*rut);
`;
const NORMAL = /* glsl */ `
  vec3 normalW = normalize(basis + vec3(slope.x,0.,-slope.y)*(.75-.24*snowWrap)*snowCrust);
  normal = normalize(mix(normal,mat3(viewMatrix)*normalW,cover));
`;
const LIGHT = /* glsl */ `
  reflectedLight.indirectDiffuse *= occlusion * mix(1.,arm.r,cover);
  frostLight(p.xz,basis,geometryViewDir,cover,.73,reflectedLight.directDiffuse,
    reflectedLight.indirectDiffuse, reflectedLight.directSpecular);
`;

function patch(m,kind,base,siding) {
  const iron = kind === 'iron', wood = kind === 'wood';
  m.name = 'track:' + kind + ':' + base.name;
  m.userData.snowCover = true;
  if (wood) m.defines.SLEEPERS = 1;
  if (siding) m.defines.SIDING = 1;
  const U = {};
  if (!iron && typeof document !== 'undefined') {
    U.railSurface = { value:snowScan('diff') };
    U.railCrust = { value:snowScan('nor') };
    U.railIce = { value:snowScan('arm') };
    U.railHistory = { value:null };
    U.railScale = { value:new THREE.Vector2() };
    deformation.set(m,U);
  }
  m.onBeforeCompile = (sh) => {
    if (!iron) Object.assign(sh.uniforms,snowControls,U);
    sh.vertexShader = 'varying vec2 vRail;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRail=uv;');
    sh.fragmentShader = 'varying vec2 vRail;\n' + sh.fragmentShader
      .replace('void main() {', (iron ? '' : SNOW_LIGHT + CLOUD) + '\nvoid main() {')
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (iron ? METAL : LAY))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (iron
        ? 'normal=normalize(mix(normal,nonPerturbedNormal,.37+.57*polish));' : NORMAL))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (iron
        ? 'roughnessFactor=mix(.49+.32*roughnessFactor,.216+.124*roughnessFactor,polish);' : ROUGH))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (iron
        ? 'metalnessFactor=mix(.16,.89,polish);' : 'metalnessFactor*=1.-cover;'))
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + (iron ? '' : LIGHT));
  };
  m.customProgramCacheKey = () => 'track:' + kind;
  return m;
}

export function winterRailFinish(kind, rusty) {
  const name = kind === 'bed' ? (rusty ? 'gravel' : 'ballast') : kind === 'wood' ? 'creosote' : 'castIron';
  const base = dressingMaterial(name);
  const siding = kind === 'iron' && !!rusty;
  return scopedMemo('winter-rail',finishes,base.uuid + (siding ? '-rust' : ''),() => patch(base.clone(),kind,base,siding),{ free: m=>m.dispose() });
}
