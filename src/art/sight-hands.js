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
    sh.fragmentShader=(landmarks?'':'#define FIXED_GRIP\n')+'uniform vec3 serge; uniform vec2 weather;\n'+frame+handFrame+fibreShader+'float bell(float x) { return exp(-x*x); }\n'+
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
          // Median bare-hand albedo of the Sniper's own atlas.
          diffuseColor.rgb*=vec3(.579,.304,.184)*(1.+.35*grit+.82*(stain.b-.5));
          diffuseColor.rgb*=vec3(1.,1.-.14*weather.x,1.-.086*weather.x);
          roughnessFactor=.56+.12*grit;
          relief=.000044*grit;
          ${skinGrain}
          #ifndef FIXED_GRIP
          if (surfaceMM.w>.035) {
            float along=mm.z;
            float across=mm.x-.09*along;
            float vein=bell((across+4.1*sin(.044*along))/2.4);
            diffuseColor.rgb*=vec3(.96,.90,.87)*(1.-vec3(.16,.07,.05)*vein-.044*thread);
            relief+=.00026*vein;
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
          diffuseColor.rgb*=vec3(.97,.935,.92)*(1.-vec3(.07,.285,.26)*bend-.24*crease-.35*soil);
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
            (1.+.84*thread+fade+.17*under-.32*seam+.94*stitch);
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
      `);
    addPortraitGrain(sh);
    addHandGrain(sh);
  };
  return mat;
}
