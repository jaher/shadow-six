// One counter or apartment per street opening. Only the room beyond
// the pane moves with the refracted ray. Keep the glazing bars, imperfect
// surface and contact under the frame in the window's own coordinates.
import { DoubleSide, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { sessionCache } from '../engine/asset-cache.js';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';

const BASE = new URL('../../assets/textures/paris/', import.meta.url).href;
const images = new Map(), panes = new Map();

export function reflectedStreet() { return image('street'); }

function image(file) {
  if (typeof document === 'undefined') return null;
  return scopedMemo('paris:interior', images, file, () => {
    const t = loadCompressedTexture(BASE + file + '.webp', loaded =>
      sessionCache.updateBytes('paris:interior:' + file, textureBytes(loaded)));
    t.flipY = false;
    t.anisotropy = 8;
    t.colorSpace = SRGBColorSpace;
    if (file === 'street') t.wrapS = RepeatWrapping;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

// For a view from the right the eye sees more of the left wall. Bound
// the offset inside the cell. The outer 2% margin also protects the mips.
const VIEW = `
  vec3 pN = inverseTransformDirection(normalize(vNormal), viewMatrix);
  vec3 pV = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 horizontal = cross(vec3(0.,1.,0.),pN);
  vec3 pT = refract(-pV, pN, .662);
  vec2 paneRay = vec2(dot(pT, horizontal), -pT.y) / max(.66, -dot(pT, pN));
  // U above one looks along the aisle, beyond the display.
  bool door = vMapUv.x > 1.;
  vec2 count = door ? vec2(3., 2.) : paneCount;
  vec2 raw = (vMapUv - vec2(door ? 1. : 0., 0.)) * count;
  vec2 tile = floor(raw), face = raw - tile;
  float incidence = clamp(abs(dot(pV, pN)), 0., 1.);
  vec2 see = .5 + (face - .5) * roomWidth + paneRay * roomDepth;
  vec2 coord = (tile + clamp(see, .021, .979)) / count;
  vec2 dx = dFdx(vMapUv) * roomWidth, dy = dFdy(vMapUv) * roomWidth;
  vec3 room = door ? textureGrad(doorStock, coord, dx, dy).rgb : textureGrad(map, coord, dx, dy).rgb;
  vec2 edge = min(face, 1. - face);
  float film = .14 * exp(-38. * edge.x) + .33 * smoothstep(.77,.98,face.y);
  float casing = 0.;
`;

// Skyline flats lack the projecting bars on the playable streets.
const SASH = `
  vec2 pixel = max(fwidth(raw), vec2(.0001));
  vec2 band = min(abs(face - vec2(.5, .33)) - vec2(.017,.012), edge - .052);
  vec2 paneMask = smoothstep(-pixel * .6, pixel * .6, band);
  casing = 1. - paneMask.x * paneMask.y;
`;

// Street-level reflection probe on a vertical plane facing each pane.
// The incident direction and world hit point are live. No second scene draw.
// This represents the buildings across the road, not moving people or cars.
const FINISH = `
  vec3 wp = cameraPosition - mat3(transpose(viewMatrix)) * vViewPosition;
  vec3 pR = reflect(-pV,pN);
  float wobble = sin(dot(wp,vec3(10.1,1.2,-9.1))) * .002;
  float distanceAcross = 10.6 / max(.17, incidence);
  vec3 hit = wp + distanceAcross * (pR + wobble * horizontal);
  vec2 probe = vec2(dot(hit,horizontal), -hit.y * 1.8) / 36. + vec2(.21,.91);
  vec3 street = texture2D(pStreet,probe).rgb;
  street = mix(street,vec3(.51,.63,.75),1.-smoothstep(-.18,.04,probe.y));
  street *= 1.-.77*smoothstep(.91,1.12,probe.y);
  float fresnel = .044 + .956 * pow(1.-incidence, 5.);
  float glaze = 1. - casing;
  float cavity = smoothstep(.02, .185, min(edge.x,face.y));
  room *= .35 + .65 * cavity;
  // The back of the case and end caps have no view into an apartment.
  if (vMapUv.x < 0.) {
    room = vec3(0.);
    film = .035;
    casing = 0.;
  }
  float daylight = 1. - fresnel;
  vec3 light = street * min(fresnel * 2.1, .66) * (.76 + .24 * cavity);
  diffuseColor.rgb = mix(vec3(.14,.14,.12),
    vec3(.004, .009,.012) + .017 * film + room * (door ? .32 : roomGain) * daylight, glaze);
  totalEmissiveRadiance += (room * (door ? .18 : roomBounce) * daylight + light) * glaze;
`;

// The lamp's six panes are only 14 cm across. A daylight milk-glass
// mantle, suspended from its top, stays continuous across the six faces.
const LAMP = `
  vec2 lampPixel = fwidth(vMapUv);
  if (vMapUv.x < -1.5) {
    vec2 p = vMapUv + vec2(3., 0.);
    vec2 rail = smoothstep(-lampPixel * .6, max(vec2(.001), lampPixel * .6),
      min(p, 1.-p) - vec2(.049,.035));
    casing = 1. - rail.x * rail.y;
    float lamp = 1. - smoothstep(.09,.29, abs(p.y-.39));
    vec3 shade = vec3(.07,.089,.099);
    diffuseColor.rgb = mix(shade + lamp * vec3(.33,.29,.213), vec3(.016,.023,.019), casing);
    totalEmissiveRadiance = light * (1. - casing);
  }
`;

export function parisPane(name, skyline = false) {
  const key = name + (skyline ? ':rim' : '');
  return scopedMemo('paris:window', panes, key, () => {
    const shop = name === 'glass_shop', warm = name === 'glass_warm';
    const probe = image('street'), stock = image('aisles');
    const m = new MeshStandardMaterial({
      name: 'paris:' + name, map: image(shop ? 'shops' : 'interiors'), roughness: shop ? .135 : .18,
      envMapIntensity: shop ? .52 : .61,
    });
    const config = shop ? `
      const vec2 paneCount = vec2(3., 2.);
      const float roomWidth = .86, roomDepth = .106, roomGain = .46, roomBounce = .23;
    ` : `
      const vec2 paneCount = vec2(2.);
      const float roomWidth = .82, roomDepth = .112;
      const float roomGain = ${warm ? '.15' : '.10'}, roomBounce = ${warm ? '.21' : '.102'};
    `;
    if (m.map) {
      m.customProgramCacheKey = () => 'paris-window:' + key;
      m.onBeforeCompile = sh => {
        sh.uniforms.pStreet = { value: probe };
        sh.uniforms.doorStock = { value: stock };
        sh.fragmentShader = 'uniform sampler2D pStreet, doorStock;\n' + sh.fragmentShader
          .replace('#include <map_fragment>', config + VIEW + (skyline && !shop ? SASH : '') + FINISH + (name === 'glass_dark' ? LAMP : ''))
          .replace('#include <roughnessmap_fragment>', `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor + film * .33, .76, casing);
          `);
      };
    }
    return m;
  }, { bytes: 0, free: m => m.dispose() });
}

export function newsprint() {
  return scopedMemo('paris:window', panes, 'newsprint', () => new MeshStandardMaterial({
    name: 'paris:newsprint', map: image('press'), roughness: .89, color: 0xecebe4,
  }), { bytes: 0, free: m => m.dispose() });
}

// Each sign shares one sRGB atlas. Alpha is the linear finish mask from
// the lettering plate, with abrasion in both the bronze and the enamel.
export function parisSign(name) {
  return scopedMemo('paris:window', panes, name, () => {
    const m = new MeshStandardMaterial({ name: 'paris:' + name, map: image('signs'), roughness: .63 });
    // A sign is an outward quad. The default back-face shadow leaves
    // only the narrow underside in the depth map and leaks light in teeth.
    m.shadowSide = DoubleSide;
    if (m.map) {
      m.customProgramCacheKey = () => 'paris:letterpress';
      m.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <map_fragment>', `
            #include <map_fragment>
            float foil = sampledDiffuseColor.a;
            diffuseColor.a = 1.;
          `)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = .73 - foil * .44;')
          .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = .42 * smoothstep(.51, .96, foil);');
      };
    }
    return m;
  }, { bytes: 0, free: m => m.dispose() });
}
