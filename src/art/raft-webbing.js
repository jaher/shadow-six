// Woven cotton braces, leather grip and brass fasteners. UVs on the
// webbing run in metres from one sewn return to the other, independent
// of whether the Marine is carrying his gear ashore or underwater.
import * as THREE from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';

let stock;
export function braceMaterial() {
  if (stock) return stock;
  const m = (stock = new THREE.MeshStandardMaterial({ vertexColors: true }));
  m.name = 'raft_webbing';
  m.userData.shared = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.fibreMap = { value: fibreMap() };
    sh.vertexShader =
      'attribute vec2 finish; varying vec4 cotton;\n' +
      sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\ncotton=vec4(uv,finish);');
    sh.fragmentShader =
      'varying vec4 cotton;\n' +
      fibreShader +
      sh.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
    #include <normal_fragment_maps>
    roughnessFactor=cotton.b;
    metalnessFactor=cotton.a;
    if(cotton.x>=0. && cotton.a<.1){
      // Worn leather grip and the sleeved cord. The lathed grip
      // unwraps around U, the tubular parts along it.
      vec2 st = cotton.rg * vec2(.67,1.3);
      vec4 threads = texture2D(fibreMap,st);
      normal=bumped(normal,-vViewPosition, .00026*threads.g+.00024*threads.b);
      roughnessFactor=clamp(roughnessFactor+.25*(threads.g-.5),.43,.94);
      diffuseColor.rgb*=.83+.52*threads.g+.28*(threads.b-.5);
    }
    if(cotton.x<0.){
      bool pad=cotton.x<-6.;
      float lateral=pad ? (-cotton.x-8.) : -cotton.x-2.;
      vec2 web=vec2(lateral*(pad?14.:.28),cotton.y*14.);
      float pixel=max(length(dFdx(web)),length(dFdy(web)));
      float crisp=1.-smoothstep(.04,.15,pixel);
      vec4 dye=texture2D(fibreMap,web);
      float border=pad ? abs(lateral-.085)*48. : abs(abs(lateral)-.77);
      float welt=1.-smoothstep(.0,.1+pixel,border);
      float stitch=welt*crisp*smoothstep(.10,.30,abs(fract(cotton.y*218.)-.5));
      float edge=pad?0.:smoothstep(.76,1.,abs(lateral));
      float height=.00042*dye.g+.00029*dye.b+.00026*stitch-.00065*welt;
      normal=bumped(normal,-vViewPosition,height);
      diffuseColor.rgb*=.57+.74*dye.b+.25*edge+.51*stitch-.16*welt+.34*(dye.g-.5);
      roughnessFactor=clamp(roughnessFactor+.13*dye.b-.09*edge,.54,.94);
    }`
      );
  };
  return m;
}
