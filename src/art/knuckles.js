// Measure each character's rig, not one reference hand. Positions are in
// the rest pose and mirror about x, so the detail follows individual bones.
import * as THREE from 'three';

const digits = ['index','middle','ring','pinky','thumb'];

export function measureHand(mesh) {
  const sk = mesh.skeleton;
  const inverse = mesh.bindMatrix.clone().invert();
  const landmark = (name) => {
    const index = sk.bones.findIndex(b=>b.name === name + '_r');
    if (index < 0) return new THREE.Vector3();
    const p = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[index].clone().invert())
      .applyMatrix4(inverse).multiplyScalar(1000);
    p.x = Math.abs(p.x);
    return p;
  };
  const roots = digits.map(name => landmark(name+'_01'));
  const tips = digits.map(name => landmark(name+'_04_leaf'));
  const palm = landmark('hand');
  const side = roots[0].clone().sub(roots[3]);
  const along = tips[1].clone().sub(roots[1]);
  const up = side.cross(along).normalize();
  if (up.x < 0) up.negate();
  if (!up.lengthSq() || tips.some(t=>!t.lengthSq())) palm.x = 1e5;
  return { palm, up, roots, tips };
}

export const handFrame = /* glsl */ `
  uniform vec3 wristPos, handNormal;
  uniform vec3 fingerBase[5], fingerTip[5];
  float pad(vec3 d,float radius) {
    return exp(-dot(d,d)/(radius*radius));
  }
`;

export const handShape = /* glsl */ `
  vec3 handP = vec3(abs(position.x),position.yz)*1000.;
  if (_mask.x>.5 && handP.x>wristPos.x-40. && length(handP-wristPos)<245.) {
    float knuckles = 0.;
    for (int i=0; i<5; ++i) {
      vec3 joint = fingerBase[i];
      knuckles += pad(handP-joint-handNormal*12.,11.);
      knuckles += .64*pad(handP-mix(joint,fingerTip[i],.39)-handNormal*8.,9.);
    }
    transformed += normal*(knuckles*.003);
  }
`;

export const handSurface = /* glsl */ `
  vec3 hp = vec3(abs(mm.x),mm.yz);
  if (hp.x>wristPos.x-42. && length(hp-wristPos)<245.) {
    vec3 dorsal = vec3(fieldNormal.x*sign(mm.x),fieldNormal.yz);
    float back = smoothstep(-.33,.55,dot(dorsal,handNormal));
    float tendon = 0., indent = 0., knuckle = 0., cuticle = 0., nail = 0., dirt = 0.;
    for (int i=0; i<5; ++i) {
      vec3 mid = fingerBase[i];
      vec3 dir = fingerTip[i]-mid;
      float len = length(dir);
      dir /= max(1.,len);
      vec3 up = i==4 ? normalize(vec3(-.27,.83,.57)) : handNormal;
      vec3 axis = normalize(cross(dir,up));
      vec3 d = hp-mid;
      float crossD = dot(d,axis);
      float along = dot(d,dir);
      float radius = i==3 ? 6.6 : i==4 ? 10. : 8.6;
      float around = length(d-dir*along);
      float top = smoothstep(.05,.8,dot(dorsal,up));
      float knuck = pad(d-up*13.,12.);
      knuckle += knuck;
      float reach = length(wristPos-mid);
      vec3 towards = normalize(wristPos-mid);
      float armD = dot(d,towards);
      float across = dot(d,cross(up,towards));
      float extensor = bell((across-.8)/4.6)*bell((armD-.27*reach)/(.48*reach));
      tendon = max(tendon,back*extensor);
      float stripe = smoothstep(-16.,6.,along)*bell(around/(1.65*radius));
      float joint = min(abs(along-.39*len),abs(along-.685*len));
      indent += stripe*(bell(joint/1.25)+.38*bell((joint-2.5)/1.05));
      knuckle += stripe*bell(joint/5.);
      float groove = bell((abs(crossD)-radius*1.14)/3.3)*bell((along+5.)/25.);
      dirt = max(dirt,groove*back+.5*stripe*(1.-top));
      vec2 tip = vec2(crossD/(radius*.68),(along-len+10.)/7.8);
      float plate = pow(dot(tip*tip,tip*tip),.25);
      float exposed = top*(1.-smoothstep(10.,15.,around));
      nail = max(nail,exposed*(1.-smoothstep(.91,1.06,plate)));
      cuticle = max(cuticle,exposed*bell((plate-1.04)/.12));
    }
    float wristD = dot(hp-wristPos,normalize(fingerBase[1]-wristPos));
    float cuffShadow = bell((wristD+5.)/17.);
    float red = min(1.,knuckle+.2*tendon);
    diffuseColor.rgb *= 1.-vec3(.035,.32,.26)*(red+.22*weather.x);
    diffuseColor.rgb *= 1.+.24*tendon-.36*indent-.39*dirt-.35*cuticle-.29*cuffShadow;
    diffuseColor.rgb *= mix(vec3(1.),vec3(1.21,1.17,1.15),nail);
    roughnessFactor += .12*dirt-.22*nail;
    relief += .001*(.94*tendon-.56*indent-.57*cuticle+.46*nail+.86*knuckle-.89*dirt);
  }
`;
