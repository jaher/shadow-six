// The visible portion of the cornea is defined by the eyelid geometry.
// Use each rig's own eye landmarks, including the narrower civilian heads.
import * as THREE from 'three';
import { wearsGlasses } from './spectacles.js';
import { animateHead } from './facial-relief.js';
import { addFaceStudy, complexionStudy } from './face-study.js';
import { shapeNose } from './head-form.js';
import { addHair } from './scalp.js';
import { addPortraitGrain, skinGrain } from './portrait-grain.js';

export const spotFunction = /* glsl */ `
  float spot(vec2 p, vec2 scale) {
    vec2 a = p / scale;
    return exp(-dot(a,a));
  }
`;

export { profile } from './facial-relief.js';

// Follow the low band in bind space, leaving skin outside the cap alone.
export const capContact = /* glsl */ `
  if (wearingSpecs>.5 && skin>.5 && q.y>-29. && q.y<20. && q.z> -16.) {
    vec2 pad=vec2(abs(mm.x)-9.+.29*(q.y+5.),q.y+6.);
    float rim=abs(length(vec2(q.x,(q.y+3.)*1.07))-20.);
    diffuseColor.rgb *= 1.-.21*spot(pad,vec2(3.4,6.9))-.066*exp(-.027*rim*rim);
  }
  if (visor>.5 && skin>.5 && q.y>-20.) {
    float brow = (mm.z-52.)*.2+18.;
    diffuseColor.rgb *= 1.-.39*smoothstep(brow-15.,brow+1.,q.y);
  }
`;

export const eyes = /* glsl */ `
    // Cover the entire curved patch including the canthi. A distance to the
    // centre alone leaves crescents of the baked iris beside the new one.
    eye = (1.-max(skin,cloth))*(1.-smoothstep(15.,18.,length(q)));
    if (eye > .01) {
      float beat = fieldTime*.83;
      float gaze = mix(sin(floor(beat)*7.),sin((floor(beat)+1.)*7.),smoothstep(.90,.99,fract(beat)));
      vec2 d = vec2(sign(mm.x)*q.x-.49*gaze,q.y+1.04);
      float r = length(d);
      float iris = 1.-smoothstep(5.58,6.06,r);
      float spoke = sin(atan(d.y,d.x)*37.+grit*11.+.6*r);
      vec3 white = mix(vec3(.31,.276,.245),vec3(.218,.096,.075),smoothstep(7.,15.,r));
      vec3 color = mix(white,irisColor*(.98+.18*spoke+.72*grit-.08*d.y),iris);
      color *= .046+.954*smoothstep(2.21,2.58,r);
      float waterLine = spot(vec2(d.x,q.y+4.35-.011*q.x*q.x),vec2(13.,.53));
      float duct = spot(vec2(q.x+11.2,q.y+1.6),vec2(3.16,2.76));
      color = mix(color,vec3(.27,.088,.068),duct*.93);
      color *= 1.-.8*spot(vec2(r-5.29,0.),vec2(.75,1.));
      float lid = q.y+.021*q.x*q.x;
      color *= .11+.89*(1.-smoothstep(-1.65,3.,lid));
      color *= 1.-.67*smoothstep(7.,13.,abs(q.x));
      sparkle = spot(d-vec2(-1.46,1.25),vec2(.56,.54))+.12*spot(d-vec2(1.,-2.1),vec2(1.46,.33));
      sparkle += .15*waterLine+.14*duct;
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
    float mouth = spot(vec2(mm.x,lipsY),vec2(21.,8.4))*smoothstep(6.,17.,q.z);
    float chin = spot(vec2(mm.x,lipsY+11.),vec2(15.,2.7));
    float cheekbone = spot(q.xy-vec2(11.,-19.),vec2(17.,10.));
    float hollow = spot(q.xy-vec2(15.,-46.),vec2(16.,17.));
    float crease = x-17.+noseY*.54+.006*noseY*noseY+.82*grit;
    float foldNose = spot(vec2(crease,noseY+10.),vec2(1.76,16.));
    float orbital = .81*eyelid+.92*lash+.5*tear;
    float creaseLid=spot(vec2(q.x,y-7.4+.022*q.x*q.x),vec2(14.,.91));
    float lashLine=spot(vec2(q.x,y-3.9+.021*q.x*q.x+(archHair-.5)*1.95),vec2(14.5,1.3));
    diffuseColor.rgb*=max(.12,1.-front*(.55*creaseLid+.84*lashLine));
    relief+=.001*front*(.87*lashLine-.5*creaseLid);
    float ao = 1.26*nostril+.42*alar+.65*lip+.49*corners+.18*hollow+.19*chin+.45*foldNose;
    diffuseColor.rgb *= 1.-.33*socket;
    diffuseColor.rgb *= max(.081,1.+front*(.18*point+.11*wing+.18*radix+.13*cheekbone-ao-orbital-.63*creaseAge));
    diffuseColor.rgb *= 1.-vec3(.08,.59,.46)*mouth;
    diffuseColor.rgb *= 1.-vec3(.01,.29,.21)*(cheek+.73*bridge+.28*wing);
    diffuseColor.rgb *= 1.-clamp(brow*(1.47-1.18*archHair),0.,.955);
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
    ${complexionStudy}
  }
`;

export const chevron = /* glsl */ `
  if (apron>.5 && abs(mm.x)<45. && q.y < -28. && q.y > -82. && q.z > -15. && skin>.5) {
    // Sweep the whiskers down and out from the philtrum.
    // Follow the upper lip and wrap the ends down the corners of the mouth.
    float x = abs(mm.x);
    float reach = clamp(fieldEye.x*1.07,28.,35.);
    float outer = smoothstep(15.,reach,x);
    float base = q.y+features.y-11.8-.074*x+.0125*x*x+.012*mm.x;
    float radius = clamp(.38*(features.y-features.x),6.,10.)-4.5*outer;
    vec2 comb = vec2(x+q.y*.32+.012*base*base+.84*sign(mm.x),q.y)*vec2(.019,.011);
    float whiskers = texture2D(fibreMap,comb).r-.5;
    float edge = min(radius-abs(base),reach-x);
    float cover = smoothstep(-2.1,3.1,edge+whiskers*5.+grit*2.);
    cover *= smoothstep(1.,11.,q.z)*(1.-smoothstep(27.,35.,q.z));
    float glint = max(0.,whiskers+.093);
    vec3 hair = mix(vec3(.056,.029,.016),vec3(.36,.332,.289),silver)*(.84+1.19*whiskers+1.45*glint+grit);
    diffuseColor.rgb = mix(diffuseColor.rgb,hair,cover);
    roughnessFactor = mix(roughnessFactor,.71-.29*glint,cover);
    relief += cover*(.00032*whiskers+.00014*grit+.00077);
  }
`;

export const cornea = /* glsl */ `
  // Suppress IBL in the shadow of the brow. Keep the small wet glints.
  vec3 shine = reflectedLight.indirectSpecular + reflectedLight.directSpecular;
  outgoingLight = max(vec3(0.),outgoingLight-.77*eye*shine);
  outgoingLight += eye * sparkle * (.59 + .8*min(1.,length(outgoingLight)*6.));
`;

// Pull the old solid moustache below the face. Keep skin, glasses and
// equipment in place. The replacements use the deformed lip coordinates.
export function facialHair(sh,id,enemy) {
  const density={sapper:.09,prisoner_oldman:.82,civ_tram_driver:.31,
    gilbert:.56,colonel_bust:.72,informer:.12,mcrae:.16};
  const uniform=enemy?.facialHair==='moustache';
  const whiskers=density[id]!=null || uniform;
  sh.uniforms.silver={value:density[id] ?? (uniform ? .041+.014*(enemy.archetype%8) : .05)};
  sh.uniforms.apron={value:+whiskers};
  sh.vertexShader='uniform float apron;\n'+sh.vertexShader.replace(
    '#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 face=position*1000.-vec3(0.,fieldEye.y,fieldEye.z);
      if (apron>.5 && _mask.y>.5 && abs(face.x)<65. && face.y < -22. &&
          face.y > -100. && face.z > -45.) transformed.z -= .046;
    `);
}

// No extra meshes on the head. Use the same silk, iris and stubble
// coordinates in all wardrobe variants even when their UV layouts differ.
export function guestFace(sh,id,landmarks,measure,clock,visor) {
  if (!landmarks) return;
  addFaceStudy(sh,id);
  addPortraitGrain(sh);
  addHair(sh,id,landmarks);
  const [x,z,y]=landmarks;
  sh.uniforms.fieldEye={value:new THREE.Vector3(Math.abs(x),y,-z).multiplyScalar(1000)};
  sh.uniforms.features={value:measure};
  sh.uniforms.visor={value:visor ? 1 : 0};
  sh.uniforms.wearingSpecs={value:+wearsGlasses(id)};
  facialHair(sh,id);
  sh.uniforms.beard={value:sh.uniforms.apron.value ? .32 : .23};
  sh.uniforms.irisColor={value:new THREE.Color(id==='civ_tram_driver' ? 0x5d665e : 0x60452f)};
  sh.vertexShader='uniform vec3 fieldEye;\n'+sh.vertexShader;
  sh.fragmentShader=`uniform vec3 fieldEye, irisColor, features; uniform float apron, beard, silver, visor, wearingSpecs;\n${spotFunction}`+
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
        ${capContact}
        ${chevron}
        normal=bumped(normal,-vViewPosition,relief);
      }
    `).replace('#include <opaque_fragment>',`
      ${cornea}
      #include <opaque_fragment>
    `);
  shapeNose(sh);
  animateHead(sh,null,clock);
}
