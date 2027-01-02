// One draw for all the leaded panes on a building. The three values in
// the colour stream are width, height in metres and style + house seed.
// The view of the room stays behind the physical stone opening, including
// in the depth prepass. There is no alpha sorting or second scene camera.
import { DoubleSide, MeshStandardMaterial, SRGBColorSpace } from 'three';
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

// The glass_dirty scan has unlike edges. Reflect the grime field
// within a narrow margin of the scan, with derivatives from before
// the fold. Preserve the orientation of the anisotropic footprint.
const FILM = `
  float dirtFilm(sampler2D film, vec2 p) {
    vec2 q = fract(.5*p)*2.-1.;
    vec2 uv = .5+.932*(.5-abs(q));
    vec2 grad = mix(vec2(.932),vec2(-.932),step(vec2(0.),q));
    return textureGrad(film,uv,dFdx(p)*grad,dFdy(p)*grad).g;
  }
`;

// Spun panes, each held in a rolled lead ring with the offcuts between
// them glazed too. Unlike the blind lights above, the HQ has a real
// chamber. Render both sides of the one thin sheet in a single pass.
export function crownGlass(getTexture) {
  const m = new MeshStandardMaterial({
    name: 'castle:roundels',
    transparent: true,
    side: DoubleSide,
    // Keep the surface in depth. A later pass can otherwise wash the
    // horizon straight through opaque lead in the view out of the room.
    depthWrite: true,
    vertexColors: true,
    envMapIntensity: 1.79,
    roughness: 0.15,
  });
  m.forceSinglePass = true;
  if (typeof document === 'undefined') return m;
  m.normalMap = getTexture('glass_dirty_nor.jpg', false);
  m.roughnessMap = getTexture('glass_dirty_arm.jpg', false);
  m.customProgramCacheKey = () => 'fort:roundels';
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = (FILM + sh.fragmentShader)
      .replace(
        '#include <color_fragment>',
        `
      vec2 mm=(vNormalMapUv-.5)*vColor.xy*1000.;
      // Screen footprint in millimetres in the pane. Derivatives
      // precede folding into cells to keep the ring filter continuous.
      float px=max(length(dFdx(mm)),length(dFdy(mm)));
      float nearGlass=1.-smoothstep(9.,55.,px);
      vec2 cell=floor(mm / 140. + vec2(0.,.5));
      vec2 disk = mm - (cell+vec2(.5,0.))*140.;
      float seed= floor(vColor.z*8192.+.5)/8192.;
      vec3 key=fract((cell.xyx+vec3(13.,27.,51.)*seed)*vec3(.4287,.3221,.519));
      key+=dot(key,key.yzx+7.38);
      key=fract((key.xxy+key.yzz)*key.zyx);
      vec2 filmUV = mm*.0016 + vec2(.5) + (fract(seed*vec2(7.,13.))-.5)*.19;
      vec3 grime=texture2D(roughnessMap,filmUV).rgb;
      vec2 scar=disk-(key.xy-.5)*15.;
      float r=length(scar);
      float t=length(disk)-66.4+2.1*(key.y-.5)+.65*sin(.139*disk.x+.09*disk.y)*nearGlass;
      float dist=abs(t);
      float aa=max(.4,px*.56);
      float edge=min(140.-abs(mm.x),210.-abs(mm.y));
      float halfWidth=2.43+key.x*1.12+.47*sin(.17*disk.y)*nearGlass;
      float came=mix(.111,1.-smoothstep(halfWidth-aa,halfWidth+aa,dist),nearGlass);
      // Short runs of putty and lead join the tips of the offcuts
      // at every four-way intersection and run to the rebate.
      float border=1.-smoothstep(3.-aa,3.+aa,edge);
      float between=smoothstep(-aa,aa,t);
      came=max(came,nearGlass*max(border,(1.-smoothstep(6.-aa,6.+aa,min(abs(disk.x),abs(disk.y))))*between));
      float bull=(1.-smoothstep(2.,5.5+5.*key.x+aa,r))*nearGlass;
      // A second, smaller patch of the existing film scan breaks up
      // broad reflections. Keep offcuts continuous across cell edges.
      vec2 stipple=mat2(.8,.6,-.6,.8)*filmUV*3.67+seed;
      float ripple=nearGlass*(dirtFilm(roughnessMap,stipple)-.21);
      float drag=nearGlass*(dirtFilm(roughnessMap,stipple.yx*2.78+.13)-.21);
      float dirt=clamp(.15+.74*grime.g+.71*exp(-.055*max(0.,edge))+.54*nearGlass*exp(-dist*.092)-.21,0.,1.);
      vec3 Vglass=isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
      float glancing=pow(1.-min(1.,abs(dot(normalize(vNormal),Vglass))),3.);
      vec3 tint=mix(vec3(.016,.047,.042),vec3(.207,.237,.091),key.y);
      float green=between*nearGlass;
      tint=mix(tint,vec3(.199,.194,.137),green);
      tint=mix(vec3(.087,.107,.085),tint,nearGlass);
      tint=mix(tint,vec3(.094,.098,.085),.41*dirt);
      vec3 putty=vec3(.25,.236,.186)*(.83+.43*grime.g+.22*key.z*nearGlass);
      float roll = (1.-smoothstep(1.,7.,dist))*nearGlass;
      tint*=1.+.58*ripple+.27*drag+.29*bull;
      diffuseColor.rgb=mix(tint,putty*(1.+.53*ripple+.24*drag),came);
      diffuseColor.a=mix(clamp(.28+.3*dirt+.58*glancing+.1*bull+mix(.21*key.g,.31,green)*nearGlass+.135*ripple,0.,1.),1.,came);
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor=mix(.254+.18*dirt+.142*bull+.081*key.x*nearGlass+.06*drag,.58,came);'
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=.41*came;')
      .replace(
        '#include <normal_fragment_maps>',
        `
      vec3 upGlass=normalize(mat3(viewMatrix)[1]);
      vec3 rightGlass=normalize(cross(upGlass,normalize(vNormal)));
      vec2 variation=texture2D(normalMap,filmUV).rg*2.-1.;
      // Spun glass curves towards its lip. A constant radial tilt
      // would turn every disc into a cone with triangular sun flares.
      float turn=.055+.076*key.x+.046*drag+.03*ripple;
      vec2 slope=variation*.37+nearGlass*(mix((key.xz-.5)*.33,vec2(.091,-.078),green)+vec2(.2*ripple,.12*drag)
        +scar*(turn/68.+(.014+.012*key.z)*bull)
        +disk/max(15.,length(disk))*roll*.29*clamp(t,-1.,1.));
      normal=normalize(normal+faceDirection*(rightGlass*slope.x+upGlass*slope.y));
    `
      );
  };
  return m;
}
