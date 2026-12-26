// The game beret has open, intersecting triangles at the temples. Knit one
// continuous near surface, including the rolled leather edge. Coordinates
// are relative to the Green Beret's eyes in his own bind frame, in mm.
import * as THREE from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';
import { addPortraitGrain } from './portrait-grain.js';

export function beretGeometry(cap, eyeY, steps = 96) {
  const head = cap.skeleton.bones.findIndex(b => b.name === 'Head');
  if (head < 0) return null;
  const pos = [], mask = [], joints = [], weights = [], triangles = [];
  // y above eyes, half width, depth radius, right-hand fullness, droop,
  // influence of the sloping brow line, felt (vs leather), cavity value.
  const profile = [
    [5,71,94,0,0,1,0,.4], [1,79,102,0,0,1,0,.5], [0,85,110,0,0,1,0,.75],
    [1,87,112,0,0,1,0,1], [3,88,113,0,0,1,0,1], [5,87,112,0,0,1,0,.86],
    [10,87,112,0,0,1,0,.65], [13,87,113,0,0,1,0,.5], [14,88,114,0,0,1,1,.52],
    [13,90,117,5,4,1,1,.74], [15,94,121,14,12,.98,1,.92],
    [19,96,123,23,16,.94,1,.97], [25,97,125,28,17,.90,1,1],
    [40,98,126,31,18,.82,1,1], [55,98,127,30,17,.72,1,1],
    [66,97,126,28,15,.62,1,1], [77,95,123,25,14,.5,1,1],
    [87,91,118,21,13,.4,1,1], [96,86,111,18,11,.3,1,1],
    [102,79,102,13,9,.2,1,1], [107,69,90,10,7,.12,1,1],
    [111,56,74,8,5,.09,1,1], [115,39,51,6,4,.04,1,1],
    [118,20,26,3,2,0,1,1], [119,0,0,0,0,0,1,1],
  ];
  for (let i=0; i<profile.length; i++) {
    const [h,rx,rz,bulge,fall,slope,felt,ao] = profile[i];
    const tip = i === profile.length-1;
    for (let k=0; k<(tip ? 1 : steps); k++) {
      const t = k * Math.PI*2 / steps, s = Math.sin(t), c = Math.cos(t);
      const pull = Math.max(0,-s)**1.5;
      const v = h*.018;
      const rumple = Math.sin(5*t+v)+.5*Math.sin(9*t-v)+.38*Math.sin(15*t+2*v);
      const ripples = rumple*(felt ? 1.65 : .4)*Math.min(1,rx/70);
      const bend = (12+21*c-6*c*c)*slope;
      const y = h+bend-fall*pull+ripples;
      const x = (rx+bulge*pull+ripples)*s;
      const z = 53+(rz+ripples)*c+(13+14*s*s)*Math.min(1,Math.max(0,c)*1.8)*slope;
      pos.push(x*.001,eyeY+y*.001,z*.001);
      mask.push(felt,ao,(x-53)*.84-(z-174)*.55,y-66);
      joints.push(head,0,0,0);
      weights.push(1,0,0,0);
      if (!tip) {
        const a = i*steps+k, b = i*steps+(k+1)%steps;
        if (i === profile.length-2) triangles.push(a,b,(i+1)*steps);
        else triangles.push(a,b,a+steps,a+steps,b,b+steps);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(triangles);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(weights,4));
  g.setAttribute('tailor',new THREE.Float32BufferAttribute(mask,4));
  g.computeVertexNormals();
  return g;
}

export const beretColour = 0x28442e;

export function beretMaterial(detail = { value:1 }) {
  const mat = new THREE.MeshStandardMaterial({ color:beretColour, roughness:.89 });
  mat.customProgramCacheKey = () => 'field-beret';
  mat.onBeforeCompile = sh => {
    sh.uniforms.fibreMap = { value: fibreMap() };
    sh.uniforms.capDetail = detail;
    const varyings = 'varying vec3 capPos, capNormal; varying vec4 band;\n';
    sh.vertexShader = varyings + 'attribute vec4 tailor;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncapPos = position; capNormal = normal; band = tailor;');
    sh.fragmentShader = fibreShader + varyings + 'uniform float capDetail;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 w = projectionWeight(capNormal);
      vec4 nap = triplanarFibre(capPos*41.,w);
      float wear = triplanarFibre(capPos*7.,w).b-.5;
      float felt = band.x;
      float fluff = dot(nap.rgb-.5,vec3(.8,.27,.68));
      #ifdef FIELD_GRAIN
        fluff = mix(fluff,scanGrain(capPos*8.3333,w).g,.76*felt);
      #endif
      vec3 leather = vec3(.019,.013,.009);
      vec3 wool = vec3(.025,.069,.037);
      diffuseColor.rgb = mix(leather,wool,felt)*band.y*(1.+.92*wear+.93*fluff);
      roughnessFactor = mix(.5,.86,felt)+.13*fluff;
      float bump = (fluff*.00017+wear*.00089)*(.45+.55*felt);
      // Raised oval backing and die-stamped dagger, guard and laurel.
      vec2 p = band.zw;
      float r = length(p*vec2(1.,.79));
      float badge = (1.-smoothstep(14.5,15.5,r))*step(.10,capPos.z);
      float dart = abs(p.x)+.17*p.y;
      float blade = (1.-smoothstep(1.8,2.45,dart))*step(-3.,p.y);
      float guard = (1.-smoothstep(.7,1.3,abs(p.y+3.)))*step(abs(p.x),6.);
      float grip = (1.-smoothstep(.85,1.43,abs(p.x)))*step(-12.,p.y)*step(p.y,-3.);
      float stem = abs(p.x)-9.+.05*p.y*p.y;
      float leaf = (1.-smoothstep(.3,1.,abs(stem+.57*sin(1.66*p.y))))*step(abs(p.y),10.);
      float ring = 1.-smoothstep(.45,1.1,abs(r-13.));
      float brass = badge*max(max(max(blade,guard),grip),max(leaf,ring));
      diffuseColor.rgb = mix(diffuseColor.rgb,leather*(.76+fluff),badge);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.56,.38,.135)*(.84+.54*fluff),brass);
      metalnessFactor = brass*.88;
      roughnessFactor = mix(roughnessFactor,.37+.14*fluff,brass);
      bump += badge*.0014+brass*.00092;
      diffuseColor.rgb = mix(diffuse,diffuseColor.rgb,capDetail);
      roughnessFactor = mix(.89,roughnessFactor,capDetail);
      metalnessFactor *= capDetail;
      normal = bumped(normal,-vViewPosition,bump*capDetail);
    `);
    addPortraitGrain(sh);
  };
  return mat;
}

// The Paris civilians' cap and stalk share one felt material. Use physical
// distances instead of compressing rows of cloth into the pole of the lathe.
export function townBeret() {
  const mat = new THREE.MeshStandardMaterial({
    color:0x404a59, vertexColors:true, roughness:.87, name:'paris:beret_felt',
  });
  mat.onBeforeCompile = sh => {
    sh.uniforms.fibreMap = { value:fibreMap() };
    const vars = 'varying vec3 woolP, woolN;\n';
    sh.vertexShader = vars + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nwoolP = position; woolN = normal;');
    sh.fragmentShader = fibreShader + vars + sh.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 w = projectionWeight(woolN);
      vec4 nap = triplanarFibre(woolP*22.,w);
      float twill = nap.g-.5;
      #ifdef FIELD_GRAIN
        twill = scanGrain(woolP*8.3333,w).g;
      #endif
      float felt = 1.03*twill+.69*(nap.b-.5);
      diffuseColor.rgb *= max(.45,1.+felt);
      roughnessFactor -= .21*felt;
      normal = bumped(normal,-vViewPosition,.00056*felt);
    `);
    addPortraitGrain(sh);
  };
  return mat;
}
