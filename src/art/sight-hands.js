import * as THREE from 'three';
import { measureHand, handFrame, handSurface } from './knuckles.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { addHandGrain, addPortraitGrain, skinGrain } from './portrait-grain.js';

// A baked pose owns its geometry and material. Only borrow the rig's rest
// measurements for nail and knuckle placement. No bones run in this scene.
export function displaySightHands(mesh,fit,landmarks=null) {
  if (!fit || (!landmarks && !mesh?.skeleton)) return null;
  const out=new THREE.Mesh(fit,finish(mesh,landmarks));
  out.name=landmarks ? 'Eye:wrists' : 'No4:smock';
  return out;
}

// Down on the forearm, in the measured rest frame. Two axial projections
// meet around the arm without an unwrap seam. Integrate the width of
// each hair over a fragment and taper it out before it aliases.
const forearm = /* glsl */ `
  float downHair(vec2 p, float pixel) {
    p /= vec2(3.6,7.3);
    vec2 cell=floor(p);
    vec3 seed=fract(vec3(cell.xyx)*vec3(.1031,.11369,.13787));
    seed+=dot(seed,seed.yzx+19.19);
    seed=fract((seed.xxy+seed.yzz)*seed.zyx);
    vec2 d=fract(p)-vec2(.24+.52*seed.x,.13+.33*seed.y);
    float t=d.y*1.98;
    float width=.043+.10*clamp(1.-t,0.,1.);
    float strand=abs(d.x+t*(.31*seed.z-.14)+.085*t*t)*3.6;
    return (1.-smoothstep(.0,pixel+width,strand))*(width/(pixel+width))*
      smoothstep(-.13,.04,t)*(1.-smoothstep(.28,1.,t))*smoothstep(.17,.52,seed.z);
  }
`;

function finish(mesh,landmarks) {
  const v=landmarks?.map(p=>new THREE.Vector3(...p));
  const hand=v ? {palm:v[0],up:v[1],roots:v.slice(2,7),tips:v.slice(7)} : measureHand(mesh);
  const mat=new THREE.MeshStandardMaterial({ name:'No4:serge', roughness:.76 });
  mat.userData.weather=new THREE.Vector2();
  mat.userData.serge=new THREE.Color(.034,.045,.021);
  mat.customProgramCacheKey=()=>landmarks?'carry-palm':'no4-hand-and-sleeve';
  mat.onBeforeCompile=sh=>{
    sh.uniforms.serge={value:mat.userData.serge};
    sh.uniforms.weather={value:mat.userData.weather};
    sh.uniforms.wristPos={value:hand.palm};
    sh.uniforms.handNormal={value:hand.up};
    sh.uniforms.fingerBase={value:hand.roots};
    sh.uniforms.fingerTip={value:hand.tips};
    sh.uniforms.fibreMap={value:fibreMap()};
    const frame='varying vec3 gripMM; varying vec4 surfaceMM; varying vec3 fieldNormal; varying float metres, openSky;\n';
    sh.vertexShader=frame+'attribute vec4 cloth; attribute vec4 faceDir;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      gripMM=position;
      surfaceMM=cloth;
      fieldNormal=faceDir.xyz;
      openSky=faceDir.w;
      metres=1000.*length(modelViewMatrix[0].xyz);
    `);
    sh.fragmentShader='#define EYE_RELIEF\n'+(landmarks?'':'#define FIXED_GRIP\n')+'uniform vec3 serge; uniform vec2 weather;\n'+frame+handFrame+fibreShader+forearm+'float bell(float x) { return exp(-x*x); }\n'+
      sh.fragmentShader.replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 mm=surfaceMM.xyz;
        vec3 localP=mm*.001;
        bool skin=surfaceMM.w<.08;
        vec3 w=projectionWeight(normalize(fieldNormal));
        vec4 pattern=triplanarFibre(localP*27.,w);
        vec4 stain=triplanarFibre(localP*5.7,w);
        float grit=pattern.b-.5, relief=0.;
        float thread=pattern.g-.5;
        #ifdef FIELD_GRAIN
          vec4 swatch=scanGrain(localP*(skin?11.7647:8.3333),w);
          thread=mix(thread,swatch.g,.84);
        #endif
        if (skin) {
          // Start from the glove-free atlas and vary exposure along the arm.
          diffuseColor.rgb*=vec3(.49,.236,.134)*(1.+.41*grit+.89*(stain.b-.5));
          diffuseColor.rgb*=vec3(1.,1.-.14*weather.x,1.-.086*weather.x);
          roughnessFactor=.56+.12*grit;
          relief=.000044*grit;
          ${skinGrain}
          // All fine detail lives in mm in the same rest frame as the
          // glove cut. Damp pores and sweat together as the sight lifts.
          float pixel=length(fwidth(mm));
          float close=1.-smoothstep(.55,2.6,pixel);
          float dust=smoothstep(.15,.48,grit+.71*(stain.b-.5));
          diffuseColor.rgb*=1.-vec3(.38,.28,.23)*dust*(.62+.35*weather.y);
          #ifdef FIELD_GRAIN
            diffuseColor.rgb*=1.+close*(vec3(.28,.36,.38)*pores+
              vec3(.22,-.13,-.17)*capillary-.28*poreShade);
            roughnessFactor+=.08*dust-.10*pores*close;
            relief+=.000072*pores*close;
          #endif
          #ifndef FIXED_GRIP
          if (surfaceMM.w>.035) {
            float t=mm.z-34.;
            float along=smoothstep(0.,17.,t);
            float x=mm.x-.039*t+2.1*sin(.053*t+.14*mm.y);
            float outside=smoothstep(-.68,.44,fieldNormal.y);
            float root=x+3.1*sin(t*.049)+.82*thread+1.8*sin(.119*t);
            float branch=x-.29*(t-63.)+1.7*cos(t*.125);
            float vein=max(bell(root/1.92),.76*bell(branch/1.72)*smoothstep(61.,80.,t));
            vein*=bell((t-84.)/95.)*outside;
            float tendon=(bell((x-13.)/5.)+.73*bell((x+6.)/3.5))*bell((t-12.)/56.);
            float hollow=bell((x-7.)/4.9)*bell((t-13.)/24.)*outside;
            float down=(w.y*downHair(mm.xz,pixel)+w.x*downHair(mm.yz,pixel))*
              outside*close*smoothstep(7.,56.,t);
            diffuseColor.rgb*=1.-along*(vec3(.169,.061,.048)*vein+vec3(.10,.108,.15)*outside
              +.13*thread-.084*tendon+1.84*down+.13*hollow);
            relief+=along*(.00034*vein+.00052*tendon-.00018*hollow+.000028*thread+.00018*down);
            roughnessFactor+=.073*down-.034*tendon;
          } else
          #endif
          {
            ${handSurface}
          }
          #ifdef FIXED_GRIP
          // Nail plates live on the outward face of each distal joint.
          // The swept fingers turn through nearly 180 degrees in this
          // pose, so use their measured axes here rather than the palm.
          vec3 a = gripMM;
          bool support = a.z > 130.;
          bool thumb = support ? a.x>0. : a.y > -13.;
          vec3 span;
          vec4 tip=no4Nail(a,span);
          float side=span.x, along=span.y, depth=span.z;
          // Soft compression folds at the thumb and the heel of the hand.
          float arch=along+(thumb?15.:12.)+.031*side*side+.89*thread;
          float bend=bell(arch/6.)*bell(side/10.)*smoothstep(-3.,4.,depth);
          float lines=bell(arch*1.24)+.6*bell((arch-2.1)*1.73)+.38*bell((arch+1.85)*1.87);
          float crease=lines*bend;
          if (!support) {
            vec3 w=a-vec3(-37.,4.,-88.);
            float u=w.x-.54*w.z+.12*w.y;
            float foldY=w.y-.71*u+.006*u*u+.29*thread+.80*sin(.081*w.z);
            float skinPatch=bell((w.z+7.)/21.)*bell((w.x+4.)/23.);
            float lines=bell((foldY-4.)/1.6)+.63*bell((foldY-9.)/1.22)+.32*bell((foldY-13.)/1.);
            crease+=skinPatch*lines;
            float arc=a.x+3.+.53*(a.z+78.)+.014*(a.y-13.)*(a.y-13.)+.61*thread;
            float fold=(.51*bell(arc/1.04)+.64*bell((arc-3.2)/.91)+.55*bell((arc+2.3)/1.13));
            crease+=fold*bell((a.y-19.)/15.)*bell((a.z+78.)/17.);
            float cord=a.y-17.+.32*a.x+.28*(a.z+75.);
            relief+=.00061*bell(cord/4.45)*bell((a.x+22.)/18.);
            float h=w.x-23.+.22*w.z+.52*thread;
            crease+=bell((w.z-12.)/28.)*smoothstep(2.,17.,w.y)*
              (.59*bell(h/1.06)+.45*bell((h+3.1)/.91)+.37*bell((h-3.8)/.71));
            float vein=bell((u+4.-4.*sin(w.z*.095))/2.68)*smoothstep(1.,16.,w.y);
            diffuseColor.rgb*=1.-vec3(.204,.068,.08)*vein;
            relief+=vein*.00042;
          }
          float soil=smoothstep(.015,.4,(stain.b-.53)+.58*grit);
          diffuseColor.rgb*=vec3(.97,.935,.92)*(1.-vec3(.07,.31,.28)*bend-.34*crease-.38*soil);
          roughnessFactor+=.068*soil-.042*bend;
          relief+=.000026*thread-.000153*crease;
          float ridges=1.-smoothstep(.14,.66,length(fwidth(mm)));
          nailPlate(tip,grit,thread,ridges,diffuseColor.rgb,roughnessFactor,relief);
          #endif
        } else {
          float a=atan(mm.y,mm.x), z=mm.z;
          float under=bell((z-21.)/4.7)+bell((z-61.)/5.6);
          float seam=bell((z-27.4)/1.55)+bell((z-55.)/1.35);
          float fine=1.-smoothstep(1.3,4.7,length(fwidth(mm)));
          float stitch=seam*smoothstep(-.11,.33,cos(a*54.))*fine;
          float fade=clamp(.37*(stain.b-.5)+.22*grit,-.26,.25);
          diffuseColor.rgb*=serge*surfaceMM.w*
            (1.+.97*thread+fade+.17*under-.36*seam+1.04*stitch);
          float dust=weather.y*smoothstep(.43,.68,stain.b);
          float frost=weather.x*smoothstep(.54,.77,pattern.b)*max(0.,fieldNormal.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.176,.112,.058),.27*dust);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.67,.73),.17*frost);
          roughnessFactor=.83-.16*thread+.05*grit;
          relief=.00062*thread-.00072*seam+.00114*stitch;
        }
        roughnessFactor=clamp(roughnessFactor,.28,.96);
        diffuseColor.rgb*=.115+.885*openSky;
        normal=bumped(normal,-vViewPosition/metres,relief);
      `).replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        // A little of the wrapped skylight returns through the thin skin
        // at the silhouette. In shadow the available irradiance limits it.
        if (skin) {
          float edge=1.-max(0.,dot(normal,normalize(vViewPosition)));
          reflectedLight.indirectDiffuse*=1.+vec3(.32,.073,.039)*edge*edge*openSky;
        }
      `);
    addPortraitGrain(sh);
    addHandGrain(sh);
  };
  return mat;
}
