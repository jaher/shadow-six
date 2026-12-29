// The upper half of the scan carries sawn stone. The lower half
// carries hand-laid mastic asphalt. Read the enamelled shopfronts and
// the street from the same environment in the damp film.
import { ShaderChunk, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2 } from 'three';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { sessionCache } from '../engine/asset-cache.js';
import { scopedMemo, textureBytes, pendingTextureBytes } from '../engine/scoped-assets.js';
import { SURFACE, GRAIN_GLSL, grainField } from './surface-detail.js';
import { reflectedStreet } from './paris-glazing.js';

const base = new URL('../../assets/textures/paris/', import.meta.url).href;
const finishes = new Map(), textures = new Map();
function atlas(kind) {
  return scopedMemo('paris:pave', textures, kind, () => {
    const t = loadCompressedTexture(base + 'walk_' + kind + '.webp', loaded =>
      sessionCache.updateBytes('paris:pave:' + kind, textureBytes(loaded)));
    if (kind === 'diff') t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

const MAP = /* glsl */ `
  vec2 q = vCut.xy;
  vec3 wp = vec3(vBed.x, .175, vBed.y);
  vec3 groundN = vec3(0.,1.,0.);
  Relief wear = surfaceRelief(wp, groundN, 1.33, grainAmount * .91);
  float stone = step(0., vBed.z);
  float pitch = mix(2.38, .76 + .23*abs(vBed.z), stone);
  vec2 change = max(fwidth(q), vec2(.0001));
  bool apron = vCut.z < 0.;
  float row = floor(q.y/.48);
  float s = q.x/pitch + .48*row*stone + 1.31*abs(vBed.z);
  float r = fract(s+.5) - .5;
  float t = apron ? mod(q.y+.24,.48) - .24 : q.y - .48;
  float along = apron ? .5 : min(vCut.w, vCut.z - vCut.w);
  float u = abs(r)*pitch;
  float v = mix(.4,abs(t),stone);
  // A chipped arris follows the same cavity that makes it rough.
  float chip = .0025 * wear.tone - .003 * wear.pit;
  float joint = max(0.,min(min(u,v),along) + chip);
  float scale = max(change.x,change.y);
  float halfWidth = (.0014 + .0024*stone) * (1. + 1.18*wear.pit + .39*wear.tone);
  float avoid = 1. - smoothstep(.025,.15, scale);
  float seam = (1. - smoothstep(halfWidth-.5*scale, halfWidth+.5*scale, joint)) * avoid;
  float chamfer = (1. - smoothstep(.0,.013+.5*scale, joint)) * avoid;
  float hue = fract(52.982 * fract(.06711*floor(s) + .0058*stone*row + 3.85*vBed.z));
  vec2 slope = (u<=v ? vec2(sign(r),0.) : vec2(0.,sign(t))) * (chamfer-seam) * .78;
  vec2 damp = texture2D(grainField, (wp.xz+13.01)/19.).rg;
  float patchy = texture2D(grainField, wp.zx/6.17).r;
  float film = .6*damp.r + .29*patchy + .11*wear.tone;
  float setback = apron ? .82 : q.y;
  float edge = 1. - smoothstep(.015,.29,setback);
  float aisle = smoothstep(.2,.47,setback)*(1.-smoothstep(.47,.75,setback));
  // Water collects first at the joint, then bridges worn flags in
  // the lee of the curb. Feather the meniscus at grazing angles.
  float hollow = .09*edge + .041*(1.-smoothstep(.0,.07,joint));
  float wet = smoothstep(.40,.56,film+hollow) * (1.-.61*aisle);
  float d = film + hollow - .524 - .15*aisle;
  float rim = clamp(fwidth(d),.008,.087);
  float pool = smoothstep(-rim,rim,d) * (1.-smoothstep(.19,.46,setback));
  float stain = .79 + .27*hue + .16*(patchy-.5) + .15*(damp.r-.5);
  float polish = 1. + .085*aisle - .15*edge - .20*smoothstep(.65,.84,setback);
  // A darker, finer binder between polished grains on mastic asphalt.
  vec3 binder = mix(vec3(.119,.111,.102),diffuseColor.rgb,.73);
  diffuseColor.rgb = mix(binder,diffuseColor.rgb,stone)
      * mix(vec3(.91,.95,1.),vec3(1.04,1.,.961),hue)
      * stain * polish * (1. + .46*wear.tone - .14*wear.pit)
      * (1. - .43*wet - .23*pool) * (1. - .69*seam -.17*chamfer);
`;

const NORMAL = /* glsl */ `
  vec3 lane = normalize(dFdx(wp) * dFdy(q.y) - dFdy(wp) * dFdx(q.y) + vec3(1e-9));
  lane *= sign(dFdx(q.x)*dFdy(q.y)-dFdy(q.x)*dFdx(q.y));
  vec3 fall = cross(lane,vec3(0.,1.,0.));
  vec3 abrasion = wear.bump * .5 - slope.x*lane - slope.y*fall;
  normal = normalize(mix(normal + mat3(viewMatrix) * abrasion, mat3(viewMatrix) * groundN, .94*pool));
`;

// The horizon uses the same scan on a fixed asphalt strip. Do not put
// metre-long mortar seams on subpixel paving beside the distant roofs.
function tailor(sh, town) {
  const attr = 'varying vec4 vCut; varying vec3 vBed;\n';
  sh.vertexShader = (town ? 'attribute vec4 cut; attribute float bed;\n' : '') + attr +
    sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec2 site = (modelMatrix * vec4(position, 1.)).xz;
      ${town ? 'vCut = cut; vBed = vec3(site, bed);' :
        'vCut=vec4(site.x,.3,2.,1.); vBed=vec3(site,-.2);'}
    `);
  if (!town) {
    sh.fragmentShader = attr + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 apronUV = vBed.xy/2.4;
      diffuseColor *= textureGrad(map,vec2(apronUV.x,.04+.42*fract(apronUV.y/.42)),dFdx(apronUV),dFdy(apronUV));
    `);
    return;
  }
  grainField();
  Object.assign(sh.uniforms, SURFACE);
  sh.uniforms.tShopLight = { value: reflectedStreet() };
  // Wrap the courtyard's metre coordinates within its atlas strip
  // without folding the gradients at the wrap (including normals).
  function sample(name) {
    return ShaderChunk[name].replace(/texture2D\( (\w+), v\w+Uv \)/g,
      'textureGrad($1, stoneUV, stoneDx, stoneDy)');
  }
  const coords = `
    vec2 stoneUV = vMapUv;
    vec2 stoneDx = dFdx(stoneUV), stoneDy = dFdy(stoneUV);
    if (vCut.z < 0.) {
      stoneUV.y = .04 + .415*fract(stoneUV.y/.415) + step(0.,vBed.z)*.5;
    }
  `;
  sh.fragmentShader = attr + GRAIN_GLSL + '\nuniform sampler2D tShopLight;\n' + sh.fragmentShader
    .replace('#include <map_fragment>', coords + sample('map_fragment') + MAP)
    .replace('#include <aomap_fragment>', sample('aomap_fragment'))
    .replace('#include <normal_fragment_maps>', sample('normal_fragment_maps') + NORMAL)
    .replace('#include <roughnessmap_fragment>', `
      ${sample('roughnessmap_fragment')}
      roughnessFactor = mix(clamp(roughnessFactor + .19*chamfer - .072*aisle
        - .38*wet + .08*wear.pit, .29, .95),.105,pool);
    `).replace('#include <opaque_fragment>', `
      float shadowed = 1. - .21*chamfer - .11*wear.pit;
      outgoingLight *= shadowed;
      vec3 look = inverseTransformDirection(-normalize(vViewPosition), viewMatrix);
      vec3 reflection = reflect(look,inverseTransformDirection(normal,viewMatrix));
      vec2 pos = vec2(.5+atan(reflection.x,reflection.z)*.15915,.91-reflection.y*1.63);
      vec3 sky = texture2D(tShopLight, pos).rgb;
      sky = mix(sky,vec3(.56,.68,.78),1.-smoothstep(-.16,.06,pos.y));
      float fresnel = .036 + .89 * pow(1. - clamp(-look.y,0.,1.), 5.);
      outgoingLight = mix(outgoingLight,sky*.91, (.89*pool+.09*wet)*fresnel);
      #include <opaque_fragment>
    `);
}

export function footwayFinish(town) {
  return scopedMemo('paris:pave', finishes, town ? 'street' : 'outskirts', () => {
    const mat = new MeshStandardMaterial({
      name: 'paris:sidewalk_pave', roughness: town ? 1 : .86,
      normalScale: new Vector2(1.12,1.12),
    });
    if (typeof document !== 'undefined') {
      mat.map = atlas('diff');
      if (town) {
        mat.normalMap = atlas('nor');
        mat.aoMap = mat.roughnessMap = atlas('arm');
      }
      mat.onBeforeCompile = sh => tailor(sh,town);
      mat.customProgramCacheKey = () => 'paris:paving:' + town;
    }
    return mat;
  }, { bytes: 0, free: mat => mat.dispose() });
}
