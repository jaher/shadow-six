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
  if (hp.x>wristPos.x-120. && length(hp-wristPos)<245.) {
    vec3 dorsal = vec3(fieldNormal.x*sign(mm.x),fieldNormal.yz);
    vec3 distal = normalize(fingerBase[1]-wristPos);
    vec3 crossHand = normalize(cross(handNormal,distal));
    vec3 fromWrist = hp-wristPos;
    float back = smoothstep(-.33,.55,dot(dorsal,handNormal));
    float alongHand = dot(fromWrist,distal);
    float acrossHand = dot(fromWrist,crossHand);
    float edge = smoothstep(-44.,-1.,alongHand);
    float cover = edge*(1.-smoothstep(226.,245.,length(fromWrist)));
    // 46 mm area scan. Rest coordinates make every fold follow its finger.
    // Weight by the bind normal, including where a grip rolls a thumb over.
    vec3 natural = vec3(grit,stain.b-.5,grit);
    float detailMM = length(fwidth(mm));
    float poresMM = 1.-smoothstep(.8,3.2,detailMM);
    #ifdef HAND_GRAIN
      vec3 h = (mm + wristPos*.11)*(.001/.046);
      vec3 hw = projectionWeight(fieldNormal);
      natural = (texture2D(handGrain,h.zy).rgb*hw.x +
                 texture2D(handGrain,h.xz).rgb*hw.y +
                 texture2D(handGrain,h.xy).rgb*hw.z) - .5;
    #endif
    // Branching veins over the metacarpals and broad flexion at the
    // wrist. Vary their paths with hand size, avoiding mirrored stripes.
    float av = alongHand;
    float section = acrossHand+sign(mm.x)*4.1;
    float trunk = section + 8.4 - .17*av +
                  2.9*sin(av*.104 + wristPos.x*.041) + .38*natural.g;
    float branch = section + 18. - .46*av + 1.86*sin(1.+av*.18);
    float network = max(bell(trunk/2.46), .82*bell(branch/1.78)*smoothstep(34.,65.,av));
    float ceiling = bell((av-48.)/49.)*back;
    float vein = network*ceiling;
    float t = av + sin(acrossHand*.104)*1.4 + .15*acrossHand + .6*natural.g;
    float folds = (.42*bell((t-6.)/1.35) + .31*bell(t/1.16) + .19*bell((t+4.)/1.3))*bell(section/27.);
    float crescent = 0., ridge = 0., nailEdge = 0.;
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
      float bend = along-.39*len+.041*crossD*crossD+.62*natural.g;
      float atRoot = along+.019*crossD*crossD+.36*natural.g;
      float arcs = bell(bend/.87)+.68*bell((bend+2.54)/.80)+.42*bell((bend-2.)/.69);
      float root = (bell(atRoot/1.3)+.53*bell((atRoot+3.1)/.92)) * bell(crossD/9.);
      indent += stripe*(.67*arcs+.46*bell((joint-2.5)/1.05)+.56*root);
      ridge = max(ridge,back*root*bell(around/16.));
      knuckle += stripe*bell(joint/5.);
      float groove = bell((abs(crossD)-radius*1.14)/3.3)*bell((along+5.)/25.);
      dirt = max(dirt,groove*back+.5*stripe*(1.-top));
      #ifndef FIXED_GRIP
      vec2 tip = vec2(crossD/(radius*.68),(along-len+10.)/7.8);
      float plate = pow(dot(tip*tip,tip*tip),.25);
      float exposed = top*(1.-smoothstep(10.,15.,around));
      float keratin = exposed*(1.-smoothstep(.91,1.06,plate));
      nail = max(nail,keratin);
      crescent = max(crescent,keratin*bell((tip.y+.86+.18*tip.x*tip.x)*5.));
      nailEdge = max(nailEdge,keratin*smoothstep(.54,.88,tip.y));
      cuticle = max(cuticle,exposed*bell((plate-1.04)/.13));
      #endif
    }
    float wristD = dot(hp-wristPos,normalize(fingerBase[1]-wristPos));
    float cuffShadow = bell((wristD+5.)/17.);
    float red = min(1.,knuckle+.2*tendon+.16*ridge);
    float palmSkin = (1.-nail)*cover;
    float furrows = clamp(folds + .72*indent+.26*ridge, 0.,1.);
    float soil = smoothstep(.09,.49,.31*furrows+.58*dirt-.36*natural.g+.24*grit);
    float reliefMM = .047*natural.r + .065*natural.g;
    float shade = min(0.,natural.g)*.15;
    float dry = .18*natural.r+.073*natural.g;
    float blush = natural.b*.49;
    vec3 tone = vec3(.99,.932,.88) + (dry+shade) +
                vec3(.22,-.15,-.23)*blush - vec3(.21,.073,.095)*vein;
    tone *= 1.-vec3(.044,.31,.27)*(red+.16*weather.x);
    tone *= 1.+.16*tendon-.31*furrows-.24*soil-.16*dirt;
    // Slightly warmer edges and short scattering length in thin skin.
    float grazing = 1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    tone += vec3(.168,.053,.022)*grazing*grazing;
    diffuseColor.rgb *= mix(vec3(1.),clamp(tone,vec3(.29),vec3(1.39)),palmSkin);
    diffuseColor.rgb *= 1.-.26*cuffShadow-.36*cuticle;
    diffuseColor.rgb *= 1.+vec3(.16,.14,.17)*nail+.28*nailEdge+.105*crescent;
    roughnessFactor += (.115*soil-.085*natural.r+.07*natural.g-.075*red+.035*dirt)*palmSkin-.19*nail;
    relief += .001*(.52*tendon-.28*furrows-.24*cuticle+.19*nail+.47*knuckle-.25*dirt+
              .29*vein + reliefMM*poresMM*palmSkin);
  }
`;
