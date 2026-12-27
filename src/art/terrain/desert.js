/** Wind-scoured gravel and cross-bedded stone. All coordinates are metres.
 * The apron, dunes and raised roads share the same hardpan. */
import * as THREE from 'three';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../../engine/scoped-assets.js';
import { sessionCache } from '../../engine/asset-cache.js';
import { loadCompressedTexture } from '../../engine/texture-memory.js';
import { antiTile } from '../anti-tiling.js';

const root = new URL('../../../assets/textures/desert/', import.meta.url).href;
const maps = new Map(), surfaces = new Map();

function texture(name) {
  return scopedMemo('desert:map', maps, name, () => {
    const t = loadCompressedTexture(root + name + '.webp', (m) => {
      sessionCache.updateBytes('desert:map:' + name, textureBytes(m));
    });
    t.name = root + name + '.webp';
    if (name.endsWith('_diff')) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }, { bytes: pendingTextureBytes, free: (t) => t.dispose() });
}

// The base already has eight splatted layers providing AO, roughness,
// height and trail response. Reuse the scarp's maps on carved banks.
export function desertGravel(gorge) {
  const u = { tPan: { value: texture('pan_diff') }, tPanNormal: { value: texture('pan_nor') } };
  if (gorge) {
    u.tBeds = { value: texture('beds_diff') };
    u.tBedsNormal = { value: texture('beds_nor') };
  }
  return u;
}

// M11's plateau roads overlap at different angles. Store the nearest
// wheel line in the ground itself instead of stacking raised ribbons.
// Ten samples per metre over the northern 64 m. No runtime readback.
export function plateauWear(tracks) {
  const w = 1024, h = 640;
  const data = new Uint8Array(w*h);
  const smooth = THREE.MathUtils.smoothstep;
  for (const { points, width } of tracks) {
    const r = width*.5 + .78;
    for (let j = 1; j < points.length; j++) {
      const [a,b] = points[j-1], [c,d] = points[j];
      const dx = c-a, dz = d-b, length2 = dx*dx+dz*dz;
      if (length2 < .0001) continue;
      const x0 = Math.max(0, Math.floor(10*(Math.min(a,c)-r))), x1 = Math.min(w, Math.ceil(10*(Math.max(a,c)+r)));
      const z0 = Math.max(0, Math.floor(10*(Math.min(b,d)-r))), z1 = Math.min(h, Math.ceil(10*(Math.max(b,d)+r)));
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
        const u = (x+.5)*.1-a, v = (z+.5)*.1-b;
        const t = THREE.MathUtils.clamp((u*dx + v*dz)/length2,0,1);
        const distance = Math.sqrt((u-t*dx)**2 + (v-t*dz)**2);
        // Store coverage monotonically so rounded junctions don't
        // accumulate a ring of darker pixels at every segment end.
        const cover = 1 - smooth(distance, .04, r);
        data[z*w+x] = Math.max(data[z*w+x], Math.round(255*cover));
      }
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** The face keeps its bedding parallel. On top, break up the beds among loose gravel. */
export function desertSurface(part, tracks = null) {
  return scopedMemo('desert:surface', surfaces, part, () => {
    const stone = part === 'face';
    const cap = part === 'cap';
    const skirt = part === 'skirt';
    const m = new THREE.MeshStandardMaterial({
      color: stone ? 0xd6c7b8 : cap ? 0xb6ada5 : 0xffffff, vertexColors: !cap,
      side: stone ? THREE.DoubleSide : THREE.FrontSide,
    });
    // The warm-up pass finds the two bespoke cliff programs by suffix.
    m.name = stone ? 'desert~scarp' : cap ? 'desert~cap' : skirt ? 'kit:track:sand:skirt' : 'kit:track:sand';
    m.userData.dressing = true;
    if (skirt) Object.assign(m, {
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    if (typeof document === 'undefined') return m;
    const prefix = stone ? 'beds' : 'pan';
    m.map = texture(prefix + '_diff');
    m.normalMap = texture(prefix + '_nor');
    m.roughnessMap = m.aoMap = m.metalnessMap = texture(prefix + '_arm');
    m.normalScale.setScalar(stone ? 1.13 : 1.2);
    const wear = tracks && scopedMemo('desert:map', maps, 'm11-wear', () => plateauWear(tracks),
      { bytes: (t) => t.image.data.byteLength * 4/3, free: (t) => t.dispose() });
    antiTile(m, { kind: stone ? 'shift' : 'iso', rot: stone ? 0 : .95, grime: stone ? .75 : .18 });
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.customProgramCacheKey = () => key.call(m) + (stone ? ':beds' : wear ? ':ruts' : ':pan');
    m.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      // The vertical faces use the distances along the cut. The top and
      // its verges all have continuous xz UVs, including the wheel ruts.
      if (wear) {
        shader.uniforms.tPlateauWear = { value: wear };
        shader.fragmentShader = 'uniform sampler2D tPlateauWear;\n' + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
        (wear ? TRAIL : '#include <color_fragment>\n') + (stone ? WEATHER : PAN));
    };
    return m;
  }, { free: (m) => m.dispose() });
}

const TRAIL = /* glsl */ `
{
  vec2 p = vAtW.xz;
  vec3 silt = texture(tAtNoise, p*.15).rgb;
  vec2 uv = (p + .26*(silt.rg-.5))/vec2(102.4,64.);
  float k = texture(tPlateauWear,uv).r;
  float rut = 1.-smoothstep(.03,.20,abs(k-.58));
  float wear = (.37+.15*(silt.b-.5))*smoothstep(.02,.39,k) + .19*rut;
  vec3 road = vec3(1.) - wear*vec3(1.,1.04,1.11);
  diffuseColor.rgb *= mix(vColor.rgb,road,smoothstep(5.,5.72,vAtW.y));
}
`;

const WEATHER = /* glsl */ `
{
  vec3 p = vAtW;
  vec3 wash = texture(tAtNoise,vec2(p.x+p.z*.71,p.y*.43)*.27).rgb;
  float stain = smoothstep(.32,.69,wash.g+.08*wash.b);
  float dust = 1.-smoothstep(.05,.32+.8*wash.r,p.y);
  diffuseColor.rgb *= mix(vec3(.74,.67,.63),vec3(1.1,1.08,1.04),stain);
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.52,.36,.215),dust*.58);
}
`;
const PAN = /* glsl */ `
{
  vec2 p = vAtW.xz;
  vec3 m = texture(tAtNoise, p/29.).rgb;
  vec3 a = texture(tAtNoise, mat2(.91,-.414,.414,.91)*p*.145).rgb;
  float lag = smoothstep(.38,.61,m.r*.57 + a.g*.43 + .28*(m.b-.5));
  float pocket = smoothstep(.23,.54,a.r*.62 + m.b*.38);
  diffuseColor.rgb *= mix(vec3(.78,.666,.592), vec3(1.22,1.18,1.15), lag);
  float dune = smoothstep(.40,.63,m.g-.11*(a.b-.5));
  diffuseColor.rgb *= mix(vec3(.88,.89,.91), vec3(1.07,1.035,.98), dune);
  diffuseColor.rgb *= .76 + .26*pocket;
}
`;
