// All MPFB heads share eye landmarks and retain the skin below the low-LOD
// hair shell. Grow a continuous crop on the *skull* so the ear, nape and
// clipped temples all meet skin, even on the two partial beret shells.
import * as THREE from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';

// Pigment, silvering, length at crown (mm), recession (mm).
const cuts = {
  greenberet: [0x463026,.07,5,1], sniper: [0x503c2d,.11,4.1,8],
  sapper: [0x583d29,.26,6,6], marine: [0x32241a,.04,4,2],
  driver: [0x79573c,.13,6,2], spy: [0x37261e,.06,7,3],
  tonino: [0x5c3a25,.01,6,4], grethe: [0x503323,.02,7,-4],
  civ_tram_driver: [0x574537,.41,8,10], prisoner_clerk: [0x473225,.08,8,5],
  prisoner_oldman: [0x817567,.75,6,15], gilbert: [0x695041,.53,7,11],
};
const recruits = [[0x503c2e,.09,4,2],[0x71543a,.05,5,3],[0x392c23,.18,4,7],[0x593928,.23,5,5]];

const scalp = /* glsl */ `
  uniform vec3 scalpOrigin;
  uniform vec4 haircut;
  uniform vec3 cutSkin;
  varying vec3 scalpP;
  // Signed distance above the hairline. In millimetres relative to the ear.
  float cropLine(vec3 p) {
    float back = -69.+.0025*p.x*p.x+3.*sin(p.x*.09);
    float arch = mix(back,8.,smoothstep(-47.,-5.,p.z));
    float temple = mix(1.,40.+haircut.w,smoothstep(34.,71.,p.z));
    temple += 12.*smoothstep(50.,76.,p.z)*(1.-smoothstep(71.,98.,p.z));
    float forehead = 40.+haircut.w+.004*p.x*p.x+2.7*cos(p.x*.135);
    float side = mix(temple,forehead,smoothstep(63.,96.,p.z));
    float edge = mix(arch,side,smoothstep(-2.,24.,p.z));
    // A narrow taper in front of the ear, with short exposed temples.
    float burn = min(p.y+26.,10.5+min(2.,.11*p.y)-abs(p.z-30.-.028*p.y));
    return max(p.y-edge, burn);
  }
`;

const fit = /* glsl */ `
  scalpP = position*1000.-scalpOrigin;
  if (scalpP.y > -86.) {
    // Ease the old shell into the underlying skull. Eyeballs, spectacles,
    // moustaches and headwear have separate masks/landmarks.
    // A few temple curls on the longer cuts extend further forward
    // than the original military crop. Exclude the arms of glasses.
    bool temple = haircut.x < .5 && abs(scalpP.x)>49. && scalpP.y> -36. && scalpP.z<94.;
    bool oldShell = _mask.x < .5 && (scalpP.y > 27. || temple ||
      (scalpP.z < 59. && (_mask.y > .5 || scalpP.z < 3. || haircut.x < .5 || abs(scalpP.y-3.) > 1.7 || abs(scalpP.x) > 56.)));
    if (oldShell) {
      transformed = mix(transformed, vec3(0.,scalpOrigin.y,scalpOrigin.z)*.001,.35);
    } else if (_mask.x > .5) {
      float growth = smoothstep(0.,28.,cropLine(scalpP));
      float len = mix(1.35,haircut.z,smoothstep(4.,85.,scalpP.y));
      transformed += normal*(.001*len*growth);
    }
  }
`;

const groom = /* glsl */ `
  if (scalpP.y > -132. && vS6Mask.x > .5) {
    vec3 pp = scalpP;

    float crown = smoothstep(28.,88.,pp.y);
    vec3 weights = projectionWeight((pp-vec3(0.,11.,0.))/vec3(78.,101.,99.));
    // Curved growth away from the parting. Warped flow is in rest space,
    // with continuous filtering from individual fibres to distant masses.
    float drift = sin(.073*pp.y+.018*pp.z) * 1.8 + pp.y*.26;
    vec2 sideUv = vec2(pp.z + drift + .003*pp.y*pp.y,pp.y)*vec2(.021,.019);
    vec2 backUv = vec2(pp.x*(1.+pp.y*.002)+2.*sin(pp.y*.055+pp.x*.034),pp.y)*.019;
    vec2 topUv = vec2(pp.x-.32*pp.z+5.*sin(.056*pp.z),pp.z)*.017;
    vec4 comb = texture2D(fibreMap,sideUv)*weights.x +
      texture2D(fibreMap,topUv)*weights.y + texture2D(fibreMap,backUv)*weights.z;
    vec3 big = pp*.006+vec3(.52,.27,.75);
    float tuft = triplanarFibre(big,weights).b-.5;
    float fibre = comb.r-.5;
    #ifdef FIELD_GRAIN
      // Match the direction of the comb at each point, from nape to part.
      // Fade the extra contrast when several hairs land on one pixel.
      float strandDetail = 1.-smoothstep(.65,3.6,length(fwidth(pp)));
      // Draw the coarse locks towards the whorl. Shear the front and rear
      // planes in opposite directions to follow the turn over the crown.
      vec2 fringe = vec2(.11*backUv.y,.58*backUv.y);
      float shaft = texture2D(fieldGrain,sideUv*vec2(1.,.65)).r*weights.x +
        texture2D(fieldGrain,topUv*vec2(1.,.65)).r*weights.y +
        texture2D(fieldGrain,backUv-fringe*vec2(sign(pp.z),1.)).r*weights.z;
      fibre = mix(fibre,shaft-.5,.91*strandDetail);
    #endif
    float lengthFade = smoothstep(.8,5.,haircut.z);
    float strand = mix(comb.b-.5,fibre,.7+.3*lengthFade);
    float boundary = cropLine(pp) + 5.*tuft + 3.*(comb.b-.5) + 12.*strand;
    float nape = (1.-smoothstep(-37.,0.,pp.z))*(1.-smoothstep(-48.,-12.,pp.y));
    float feather = smoothstep(-9.-5.*nape,12.+30.*nape,boundary);
    float bleached = smoothstep(-128.,-63.,pp.y)*(1.-smoothstep(-33.,-10.,pp.z));
    // The skin atlas also contains the dark footprint of the old crop.
    // Restore a clean transition on the skin underneath the new taper.
    diffuseColor.rgb = mix(diffuseColor.rgb,cutSkin*(1.+.23*tuft+.18*(comb.b-.5)),bleached);
    float ear = smoothstep(76.,83.,abs(pp.x))*(1.-smoothstep(11.,20.,abs(pp.z)))*
                (1.-smoothstep(3.,15.,pp.y));
    float density = clamp((.6+.42*lengthFade+.12*crown)*feather*(1.-ear),0.,1.);
    float grey = smoothstep(.08,.35,strand+tuft*.24)*haircut.y;
    float gloss = .4+.6*smoothstep(-.25,.35,strand+tuft*.25);
    vec3 root = mix(cropTint,vec3(.45,.4,.355),grey);
    vec3 hairRgb = root*max(.28,1.+2.38*strand+.91*tuft+.34*(comb.b-.5));
    // Avoid a harsh straight edge or a painted strip reaching the neck.
    float shadow = .13*smoothstep(0.,17.,boundary) + .12*nape;
    diffuseColor.rgb = mix(diffuseColor.rgb*(1.-shadow),hairRgb,density);
    normal = bumped(normal,-vViewPosition,density*(.00028*strand+.00042*tuft));
    roughnessFactor = mix(roughnessFactor,.81-.16*gloss,density);
    // Fibre sheen follows the tangent on the curved surface.
    vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
    float along = mix(pp.y,pp.z,crown);
    vec3 strandDir = cross(dpx*dFdy(along)-dpy*dFdx(along),normal);
    strandDir *= inversesqrt(dot(strandDir,strandDir)+1.e-18);
    vec3 viewDir = normalize(vViewPosition);
    float rim = 1.-max(0.,dot(viewDir,normal));
    float glint = .024*rim*rim;
    #if NUM_DIR_LIGHTS > 0
      vec3 source = directionalLights[0].direction;
      float grazing = dot(strandDir,normalize(viewDir+source))-.15;
      glint += .031*exp(-grazing*grazing*10.)*max(0.,dot(source,normal));
    #endif
    diffuseColor.rgb += vec3(1.,.91,.81)*gloss*glint*density;
  }
`;

export function addHair(shader,id,landmarks) {
  if (!landmarks || id === 'marine_diver') return;
  let seed = 0;
  for (const c of id) seed = (seed*31+c.charCodeAt(0)) >>> 0;
  const [tint,grey,length,age] = cuts[id.replace(/_burns|_disguise|_aux/,'')] || recruits[seed % recruits.length];
  const [,z,y] = landmarks;
  shader.uniforms.fibreMap = { value: fibreMap() };
  shader.uniforms.cropTint = { value: new THREE.Color(tint) };
  shader.uniforms.scalpOrigin = { value: new THREE.Vector3(0,1000*y,44+.48*(-1000*z-140)) };
  const glasses = id.startsWith('spy') || id === 'prisoner_clerk';
  const fair = glasses || id === 'prisoner_oldman';
  shader.uniforms.cutSkin = { value: new THREE.Color(fair ? 0xc5a48d : 0xba8568) };
  shader.uniforms.haircut = { value: new THREE.Vector4(+glasses,grey,length,age) };
  shader.vertexShader = scalp + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + fit);
  shader.fragmentShader = 'uniform vec3 cropTint;\n' + scalp + shader.fragmentShader.replace(
    '#include <lights_physical_fragment>', groom + '\n#include <lights_physical_fragment>');
  if (!shader.fragmentShader.includes('uniform sampler2D fibreMap;')) shader.fragmentShader = fibreShader + shader.fragmentShader;
}
