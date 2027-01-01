// One draw for all the leaded panes on a building. The three values in
// the colour stream are width, height in metres and style + house seed.
// The view of the room stays behind the physical stone opening, including
// in the depth prepass. There is no alpha sorting or second scene camera.
import { MeshStandardMaterial, SRGBColorSpace } from 'three';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';

const rooms = new Map();
function backWalls() {
  return scopedMemo(
    'fort:glass',
    rooms,
    'rooms',
    () => {
      const image = loadCompressedTexture(new URL('../../assets/textures/fort/rooms.webp', import.meta.url).href, (t) =>
        sessionCache.updateBytes('fort:glass:rooms', textureBytes(t))
      );
      image.flipY = false;
      image.colorSpace = SRGBColorSpace;
      image.anisotropy = 8;
      return image;
    },
    { bytes: pendingTextureBytes, free: (t) => t.dispose() }
  );
}

// Physical sizes for the lead cames. The pattern and rolled edges share
// the same footprint filter, so the grid averages into glass at distance.
// The view-dependent offsets belong to the room and reflections only.
const READ = `
  vec2 dim = vColor.xy;
  float style = floor(vColor.z+.0001);
  float seed = floor(fract(vColor.z)*8192.+.5)/8192.;
  vec2 xy = vMapUv*dim;
  vec3 fn = normalize(vNormal);
  vec3 viewDir = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
  vec3 fv = normalize(mat3(viewMatrix)[1]);
  vec3 fu = normalize(cross(fv,fn));
  float incidence = clamp(dot(viewDir,fn),.01,1.);
  vec2 faceDir = vec2(dot(viewDir,fu),dot(viewDir,fv));
  vec2 dx = dFdx(xy), dy = dFdy(xy);

  bool abbey = style>=2.;
  bool diamond = abbey || style<1.;
  vec2 pitch = diamond ? (abbey ? vec2(.129,.178) : vec2(.152,.207)) : vec2(.172,.214);
  vec2 base = xy - vec2(.5*dim.x,0.);
  vec2 grid = base/pitch;
  if (diamond) grid = vec2(grid.x+grid.y,grid.y-grid.x);
  grid += vec2(.5,.5);
  vec2 fw = max(fwidth(grid),vec2(.0001));
  vec2 coord = fract(grid)-.5;
  vec2 pane = floor(grid);
  vec3 hash = fract(vec3(pane,pane.y+seed)*vec3(.1031,.11369,.13787) + seed);
  hash += dot(hash,hash.yzx+19.19);
  hash = fract((hash.xxy+hash.yzz)*hash.zyx);
  vec2 edge = min(vMapUv,1.-vMapUv)*dim;
  float filmEdge = exp(-39.*min(edge.x,edge.y));
  float fine = 1.-smoothstep(.055,.41,max(fw.x,fw.y));
  vec2 dist = .5-abs(coord);
  vec2 halfLead = diamond ? vec2(.031) : vec2(.019,.016);
  halfLead += vec2(.009*smoothstep(.33,.46,min(abs(coord.x),abs(coord.y))));
  halfLead *= 1.+.064*sin(dot(xy,vec2(93.,113.)));
  vec2 band = 1.-smoothstep(halfLead-.53*fw,halfLead+.53*fw,dist);
  float lead = mix(diamond ? .117 : .068, max(band.x,band.y),fine);
  vec2 st = xy*1.39 + vec2(seed*3.1,seed*7.3);
  vec3 grit = textureGrad(oldARM,st,dx*1.39,dy*1.39).rgb;
  vec2 wear = textureGrad(oldNormal,st,dx*1.39,dy*1.39).xy*2.-1.;
  vec2 wave = vec2(sin(18.*st.x+sin(22.*st.y)),sin(33.*st.y+sin(11.*st.x)));
  vec2 slope = ((hash.xy-.5)*.064 + wave*.012 + coord*.022)*fine + wear*.17;
  vec2 roll = sign(coord)*band*(1.-band)*.68;
  slope += fine * (diamond ? vec2(roll.x-roll.y,roll.y+roll.x)*.71 : roll);

  // Refract towards the far wall. Bound the ray in each recessed room
  // instead of pulling pixels through the adjacent room at an oblique view.
  vec2 axis = faceDir * inversesqrt(1.52*1.52-1.+incidence*incidence);
  // A narrow opening shows a slice of one interior. Keep the room's
  // scale, including on the paired lancets, and vary the wall it faces.
  float wall=fract(29.*seed);
  vec2 scale=clamp(dim/vec2(2.28,3.65),vec2(.18,.24),vec2(.63,.82));
  vec2 eye=vec2(.21+.58*wall,.45+.26*fract(3.81*seed));
  // A casement in a low house is closer to the far side of its one
  // room. Keep the floor and the hanging cloth in the view through it.
  if (!diamond) {
    eye = mix(vec2(.48,.6),eye,.42);
    scale = max(vec2(.43,.46),scale);
  }
  vec2 roomUV = eye + vec2(1.,-1.) *
    ((vMapUv-.5)*scale - .29*axis + slope*.073);
  float room = abbey ? 0. : 1.+floor(2.999*seed);
  vec2 roomCell = vec2(mod(room,2.),floor(room*.5));
  vec2 shift = (roomCell + clamp(roomUV,.044,.956))*.5;
  vec3 interior = textureGrad(map,shift,dFdx(vMapUv)*scale*.5,dFdy(vMapUv)*scale*.5).rgb;
  float dirt = clamp(.07 + .47*filmEdge + .21*exp(-13.*xy.y) + .31*(grit.g-.45),0.,.78);
  vec3 tint = mix(vec3(.86,.92,.78),vec3(.69,.86,.9),seed);
  if (abbey) {
    float border = 1.-smoothstep(.064,.085,edge.x);
    vec3 dye = hash.r<.3 ? vec3(.58,.18,.092) : vec3(.12,.28,.48);
    tint = mix(vec3(.71,.82,.76),dye,max(border*.84,fine*step(.83,hash.g)*.46));
  }
  float shade = (1.-.68*filmEdge) * smoothstep(-.45,.44,incidence);
  float backing=mix(.25,.49,fract(5.47*seed))*(abbey ? .62 : (diamond ? 1. : 1.17));
  vec3 through = (.043 + interior*backing)*tint*(1.+.43*fine*(hash.z-.5));
  vec3 paneBase = mix(through,vec3(.172,.167,.134),dirt*.68);
  diffuseColor.rgb = mix(paneBase,vec3(.038,.033,.028)*(.69+grit.r*.31+.42*hash.z*fine),lead)*shade;
`;

export function oldGlass(getTexture) {
  const m = new MeshStandardMaterial({
    name: 'castle:leaded',
    roughness: 0.18,
    metalness: 0,
    color: 0xffffff,
    vertexColors: true,
    envMapIntensity: 0.76,
  });
  if (typeof document === 'undefined') return m;
  const film = getTexture('glass_dirty_arm.jpg', false);
  const normal = getTexture('glass_dirty_nor.jpg', false);
  m.map = backWalls();
  m.customProgramCacheKey = () => 'fort:leaded';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.oldARM = { value: film };
    sh.uniforms.oldNormal = { value: normal };
    sh.fragmentShader =
      'uniform sampler2D oldARM, oldNormal;\n' +
      sh.fragmentShader
        .replace('#include <map_fragment>', READ)
        .replace('#include <color_fragment>', '')
        .replace(
          '#include <roughnessmap_fragment>',
          `
        float roughnessFactor = mix(roughness+.45*dirt+.072*fine*hash.g,.58,lead);
      `
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=.52*lead;')
        .replace(
          '#include <normal_fragment_maps>',
          `
        normal = normalize(normal+fu*slope.x+fv*slope.y);
      `
        );
  };
  return m;
}
