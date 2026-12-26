// The visible portion of the cornea is defined by the eyelid geometry.
// Use each rig's own eye landmarks, including the narrower civilian heads.
import * as THREE from 'three';
import { shapeNose } from './head-form.js';
import { addHair } from './scalp.js';
import { addPortraitGrain, skinGrain } from './portrait-grain.js';

export const spotFunction = /* glsl */ `
  float spot(vec2 p, vec2 scale) {
    vec2 a = p / scale;
    return exp(-dot(a,a));
  }
`;

// Sample just the centre strip in bind space. The overhang of the nose
// varies by over a centimetre across the cast. The two lips face one
// another either side of a narrow cleft. Ignore the inside of the mouth.
export function profile(geometry, eye, id) {
  const {position:p, normal:n, _mask:mask} = geometry.attributes;
  let base = 0, lip = 0, count = 0;
  for (let i=0; i<p.count; i++) {
    if (!mask.getX(i) || Math.abs(p.getX(i))>.006) continue;
    const down = (eye[2]-p.getY(i))*1000, front = (eye[1]+p.getZ(i))*1000;
    if (front>30 && down>32 && down<59) base = Math.max(base,down);
    if (front>16 && front<23 && down>62 && down<83 && Math.abs(n.getY(i))>.72) {
      lip+=down;
      count++;
    }
  }
  const maturity = {sniper:.91,driver:.7,greenberet:.62,sapper:.86,marine:.44,
    spy:.73,civ_tram_driver:.65,prisoner_oldman:1,gilbert:1};
  return new THREE.Vector3(base || 49, count ? lip/count : 72, maturity[id] ?? .46);
}

export const eyes = /* glsl */ `
    // Cover the entire curved patch including the canthi. A distance to the
    // centre alone leaves crescents of the baked iris beside the new one.
    eye = (1.-max(skin,cloth))*(1.-smoothstep(15.,18.,length(q)));
    if (eye > .01) {
      float beat = fieldTime*.83;
      float gaze = mix(sin(floor(beat)*7.),sin((floor(beat)+1.)*7.),smoothstep(.90,.99,fract(beat)));
      vec2 d = vec2(sign(mm.x)*q.x-.49*gaze,q.y+1.04);
      float r = length(d);
      float iris = 1.-smoothstep(5.24,5.76,r);
      float spoke = sin(atan(d.y,d.x)*37.+grit*11.+.6*r);
      vec3 white = mix(vec3(.37,.32,.277),vec3(.218,.096,.075),smoothstep(7.,15.,r));
      vec3 color = mix(white,irisColor*(.98+.18*spoke+.72*grit-.08*d.y),iris);
      color *= .059+.94*smoothstep(2.09,2.46,r);
      color *= 1.-.8*spot(vec2(r-5.29,0.),vec2(.75,1.));
      float lid = q.y+.021*q.x*q.x;
      color *= .18+.82*(1.-smoothstep(-2.5,3.,lid));
      color *= 1.-.67*smoothstep(7.,13.,abs(q.x));
      sparkle = spot(d-vec2(-1.46,1.25),vec2(.56,.54))+.12*spot(d-vec2(1.,-2.1),vec2(1.46,.33));
      diffuseColor.rgb = mix(diffuseColor.rgb,color,eye);
      normal = normalize(mix(normal,nonPerturbedNormal,eye*.96));
      roughnessFactor = mix(roughnessFactor,.22,eye);
      metalnessFactor = 0.;
    }
`;

// Creases follow the orbital rim, nasolabial fold and mouth corners.
// The same surface drives occlusion and normal relief under moving light.
export const complexion = /* glsl */ `
  if (skin>.5) {
    float age = features.z;
    float x = abs(mm.x), y = q.y;
    float front = smoothstep(-38.,-3.,q.z);
    float browY = y-14.5-.13*q.x+.0084*q.x*q.x-.017*mm.x;
    vec2 archUv = vec2(browY-.39*q.x,q.x)*.041;
    float archHair = texture2D(fibreMap,archUv).r;
    float brow = spot(vec2(q.x,browY+(archHair-.5)*4.7),vec2(24.,4.25));
    float socket = spot(q.xy,vec2(23.,14.));
    float cheek = spot(q.xy+vec2(-7.,28.),vec2(24.,21.));
    float eyelid = spot(vec2(q.x,y-4.8+.021*q.x*q.x),vec2(14.,1.));
    float lash = spot(vec2(q.x,y-2.6+.017*q.x*q.x),vec2(15.,1.08));
    float tear = spot(vec2(q.x,y+7.-.009*q.x*q.x),vec2(15.,.93));
    float bag = spot(vec2(q.x,y+12.-.013*q.x*q.x),vec2(16.,1.45));
    float corner = q.x-15.;
    float lines = y+3.9+corner*.235+grit*2.7+.44*cos(.45*q.x);
    float crowsFeet = spot(vec2(corner-5.,lines),vec2(9.,.59))+
                      spot(vec2(corner-6.,lines-3.-.32*corner),vec2(10.,.71))+
                      spot(vec2(corner-7.,lines+2.+.33*corner),vec2(8.,.84));
    float browFurrow = spot(vec2(x-4.+.007*browY*browY+grit,y-18.),vec2(1.73,11.));
    float forehead = y-29.-cos(mm.x*.097)*1.31-.0028*x*x+grit*2.41;
    float worry = spot(vec2(mm.x+5.,forehead),vec2(35.,.93))+
                  spot(vec2(mm.x-7.,forehead-7.-.59*sin(.21*mm.x)),vec2(25.,.65));
    float creaseAge = age*(.31*crowsFeet+.29*worry+.55*browFurrow+.56*bag);
    float noseY = y+features.x;
    float nx=30.*x/fieldEye.x;
    float wing=spot(vec2(nx-11.4,noseY-5.2),vec2(4.96,4.7));
    float radix=spot(vec2(nx,y+13.),vec2(5.5,19.));
    float point=spot(vec2(nx,noseY-6.1),vec2(8.46,5.7));
    float septum=spot(vec2(nx,noseY),vec2(2.83,5.5));
    // Limit the opening along the depth axis as well. A projection
    // through the whole tip leaves a dark streak in profile.
    float passage=smoothstep(10.,17.,q.z)*(1.-smoothstep(24.,34.,q.z));
    float nostril = spot(vec2(nx-8.1,noseY-2.3+(nx-8.)*.38),vec2(4.4,2.56))*passage;
    float alar = spot(vec2(nx-15.4+.083*(noseY-4.)*(noseY-4.),noseY-4.),vec2(1.82,6.3));
    float bridge = spot(vec2(mm.x,noseY-10.),vec2(13.,23.));
    float lipsY = y+features.y+.0033*x*x+.62*cos(.29*x)+.022*mm.x;
    float lip = spot(vec2(mm.x,lipsY),vec2(21.,1.46));
    float corners = spot(vec2(x-23.,lipsY+.3),vec2(2.8,2.));
    float mouth = spot(vec2(mm.x,lipsY),vec2(20.,6.7));
    float chin = spot(vec2(mm.x,lipsY+11.),vec2(15.,2.7));
    float cheekbone = spot(q.xy-vec2(11.,-19.),vec2(17.,10.));
    float hollow = spot(q.xy-vec2(15.,-46.),vec2(16.,17.));
    float crease = x-17.+noseY*.54+.006*noseY*noseY+.82*grit;
    float foldNose = spot(vec2(crease,noseY+10.),vec2(1.76,16.));
    float orbital = .6*eyelid+.72*lash+.32*tear;
    float ao = 1.64*nostril+.49*alar+.73*lip+.49*corners+.18*hollow+.19*chin+.45*foldNose;
    diffuseColor.rgb *= 1.-.39*socket;
    diffuseColor.rgb *= max(.081,1.+front*(.18*point+.11*wing+.18*radix+.13*cheekbone-ao-orbital-.63*creaseAge));
    diffuseColor.rgb *= 1.-vec3(.03,.47,.38)*mouth;
    diffuseColor.rgb *= 1.-vec3(.01,.29,.21)*(cheek+.73*bridge+.28*wing);
    diffuseColor.rgb *= 1.-clamp(brow*(1.27-1.06*archHair),0.,.923);
    vec3 weights = projectionWeight(vec3(mm.x,mm.y-fieldEye.y,mm.z-44.));
    vec4 shave = triplanarFibre(mm*vec3(.087,.082,.085),weights);
    float whisker = smoothstep(.47,.73,shave.r+grit*.43+shave.a);
    float jaw = smoothstep(61.,84.,-y+x*.55+grit*7.)*smoothstep(-87.,-48.,q.z);
    float upper = spot(vec2(mm.x,lipsY-10.),vec2(24.,6.))*smoothstep(-3.,3.,-noseY);
    float stubble = beard*max(jaw,upper)*(1.-mouth)*smoothstep(-130.,-111.,y);
    diffuseColor.rgb *= 1.-vec3(1.,.92,.8)*stubble*(.32+.58*whisker+.49*grit);
    roughnessFactor += .11*stubble-.13*mouth-.12*bridge-.056*cheekbone;
    relief += .001*front*(.62*brow-.38*orbital-.46*creaseAge-.81*lip-.56*foldNose-.6*nostril-.31*chin);
    relief += .001*front*(1.72*wing+1.39*point+1.45*radix-.92*alar+.77*septum-.95*nostril);
    relief += .00009*stubble*(whisker-.46);
  }
`;

export const chevron = /* glsl */ `
  if (apron>.5 && abs(mm.x)<45. && q.y < -28. && q.y > -82. && q.z > -15. && skin>.5) {
    // The Sapper's chevron moustache grows down and out from the philtrum.
    // Follow the upper lip and wrap the ends down the corners of the mouth.
    float x = abs(mm.x);
    float outer = smoothstep(15.,34.,x);
    float base = q.y+54.-.11*x+.0105*x*x;
    float radius = 10.5-5.*outer;
    vec2 comb = vec2(x+q.y*.29+.009*base*base,q.y)*vec2(.023,.019);
    float whiskers = texture2D(fibreMap,comb).r-.5;
    float edge = min((radius-abs(base)),33.-x);
    float cover = smoothstep(-2.1,3.1,edge+whiskers*5.+grit*2.);
    cover *= smoothstep(8.,14.,q.z)*(1.-smoothstep(29.,39.,q.z));
    float glint = max(0.,whiskers+.093);
    vec3 hair = mix(vec3(.056,.029,.016),vec3(.38,.335,.263),silver)*(.84+1.19*whiskers+1.45*glint+grit);
    diffuseColor.rgb = mix(diffuseColor.rgb,hair,cover);
    roughnessFactor = mix(roughnessFactor,.71-.29*glint,cover);
    relief += cover*(.00016*whiskers+.00019*grit+.00063);
  }
`;

export const cornea = /* glsl */ `
  // Suppress IBL in the shadow of the brow. Keep the small wet glints.
  vec3 shine = reflectedLight.indirectSpecular + reflectedLight.directSpecular;
  outgoingLight = max(vec3(0.),outgoingLight-.77*eye*shine);
  outgoingLight += eye * sparkle * (.59 + .8*min(1.,length(outgoingLight)*6.));
`;

// No extra meshes on the head. Use the same silk, iris and stubble
// coordinates in all wardrobe variants even when their UV layouts differ.
export function guestFace(sh,id,landmarks,measure) {
  if (!landmarks) return;
  addPortraitGrain(sh);
  addHair(sh,id,landmarks);
  const [x,z,y]=landmarks;
  const whiskers=['gilbert','civ_tram_driver','prisoner_oldman'].includes(id);
  sh.uniforms.fieldEye={value:new THREE.Vector3(Math.abs(x),y,-z).multiplyScalar(1000)};
  sh.uniforms.features={value:measure};
  sh.uniforms.beard={value:whiskers ? .32 : .23};
  sh.uniforms.silver={value:id==='prisoner_oldman' ? .72 : id==='gilbert' ? .39 : .065};
  sh.uniforms.apron={value:+whiskers};
  sh.uniforms.irisColor={value:new THREE.Color(id==='civ_tram_driver' ? 0x5d665e : 0x60452f)};
  sh.vertexShader='uniform float apron; uniform vec3 fieldEye;\n'+sh.vertexShader.replace(
    '#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 face=position*1000.-vec3(0.,fieldEye.y,fieldEye.z);
      if (apron>.5 && _mask.y>.5 && abs(face.x)<65. && face.y < -22. &&
          face.y > -100. && face.z > -45.) transformed.z -= .046;
    `);
  sh.fragmentShader=`uniform vec3 fieldEye, irisColor, features; uniform float apron, beard, silver;\n${spotFunction}`+
    sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      float eye=0., sparkle=0.;
      vec3 mm=vBodyPos*1000.;
      vec3 q=vec3(abs(mm.x),mm.yz)-fieldEye;
      if (abs(q.x)<62. && q.y<58. && q.y> -132. && q.z> -88.) {
        float skin=vS6Mask.x, cloth=vS6Mask.y;
        vec4 grain=texture2D(fibreMap,mm.xy*.042);
        float grit=grain.b-.5;
        diffuseColor.rgb*=1.+grit*.34;
        normal=normalize(mix(nonPerturbedNormal,normal,.47));
        float fieldTime=0., relief=.00019*grit;
        #ifdef FIELD_GRAIN
          vec4 swatch=scanGrain(vBodyPos*11.7647,projectionWeight(scalpP));
          if (skin>.5) {
            ${skinGrain}
          }
        #endif
        ${eyes}
        ${complexion}
        ${chevron}
        normal=bumped(normal,-vViewPosition,relief);
      }
    `).replace('#include <opaque_fragment>',`
      ${cornea}
      #include <opaque_fragment>
    `);
  shapeNose(sh);
}
