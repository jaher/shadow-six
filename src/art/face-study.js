import * as THREE from 'three';

// Keep the same landmarks for the same person in different wardrobes.
// The sheets contain local colour and relief, never a photographed eye.
const studies={
  spy:0, sniper:1, driver:2, grethe:3, tonino:4, greenberet:5, sapper:6,
  marine:7, prisoner_farmhand:8, prisoner_worker:9, prisoner_clerk:0,
  mcrae:10, informer:10, gilbert:11, prisoner_oldman:11, colonel_bust:11,
  civ_tram_driver:11, general_schleper:11,
};
export function studyIndex(id) {
  const key=id.replace(/_(burns|disguise|diver|aux)$/,'');
  if (studies[key] != null) return studies[key];
  const n=parseInt(key.split('_v')[1],10)||0;
  const group=key.startsWith('afrika')?[8,10,8,9,5,1]:
    key.startsWith('crew')?[9,5,9,8,6,9]:
    /^(sergeant|officer)/.test(key)?[11,6,0,2,11,5]:[10,8,9,2,5,1,0,11];
  return group[n%group.length];
}

let map;

export async function loadFaceStudy(url) {
  if (map || typeof document==='undefined') return;
  try {
    const t=await new THREE.TextureLoader().loadAsync(url);
    if (t.image.width!==1024 || t.image.height!==768) {
      t.dispose();
      return;
    }
    t.name='expression-studies';
    t.colorSpace=THREE.NoColorSpace;
    t.anisotropy=4;
    map=t;
  } catch {
    // Missing or older offline cache. Retain sculpt and procedural skin.
  }
}

export function addFaceStudy(sh,id) {
  if (!map) return;
  const index=studyIndex(id);
  sh.uniforms.faceStudy={value:map};
  sh.uniforms.studyOrigin={value:new THREE.Vector2(index%4,2-Math.floor(index/4))};
  sh.fragmentShader=/* glsl */ `
    #define FACE_STUDY
    uniform sampler2D faceStudy;
    uniform vec2 studyOrigin;
  `+sh.fragmentShader;
}

export const complexionStudy=/* glsl */ `
    #ifdef FACE_STUDY
      // The image chart is registered to eye spacing, lower septum and
      // lip cleft. Fade on turning into profile and before the mip kernel
      // could exceed the neutral gutter around the study.
      float dist=-y;
      float section=dist*48./features.x;
      section+=max(0.,dist-features.x)*(24./max(11.,features.y-features.x)-48./features.x);
      section+=max(0.,dist-features.y)*(1.-24./max(11.,features.y-features.x));
      vec2 local=vec2(.5+mm.x*(31./168.)/fieldEye.x,.64-section*.005);
      float pixelWidth=length(fwidth(mm));
      float readout=(1.-smoothstep(1.5,6.,pixelWidth))*smoothstep(-24.,4.,q.z);
      vec2 atlas=(studyOrigin+clamp(local,vec2(.038),vec2(.962)))/vec2(4.,3.);
      vec3 sampleSkin=texture2D(faceStudy,atlas).rgb-vec3(128./255.);
      float pigment=sampleSkin.r*readout;
      float redness=sampleSkin.g*readout;
      float linesFine=sampleSkin.b*readout;
      diffuseColor.rgb*=exp(vec3(2.27*pigment)+vec3(.29,-.85,-.72)*redness);
      diffuseColor.rgb*=1.+.41*min(0.,linesFine);
      roughnessFactor=clamp(roughnessFactor-.17*linesFine+.11*abs(pigment),.34,.86);
      relief+=.00043*linesFine+.00047*min(0.,pigment);
    #endif
`;
