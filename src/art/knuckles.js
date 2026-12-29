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

  #if defined(FIXED_GRIP) || defined(SEATED_STOCK)
  // Measured distal joints of the pressure fit, in rifle millimetres.
  // The elbow and wrist move after these coordinates are recorded.
  // The alternate hold wraps from the far side of the fore-end.
  vec4 no4Nail(vec3 a,out vec3 span) {
    bool carry=a.z>417.;
    if (carry) a=vec3(-a.x,a.y+4.,a.z-174.);
    bool support=a.z>130.;
    bool thumb=support ? a.x>0. : a.y> -10.;
    vec3 pole,dorsal,joint;
    float width,halfLen;
    if (thumb) {
      pole=normalize(support ? vec3(-.36,.31,.88) : vec3(.06,-.62,.78));
      dorsal=support ? vec3(.94,.32,.19) : vec3(.96,.21,.04);
      joint=support ? (carry?vec3(25.,20.,340.):vec3(21.5,28.,349.)) : vec3(26.6,-.6,-45.);
      width=6.06; halfLen=7.;
    } else if (support) {
      float z=a.z>366.?376.:a.z>343.?355.:a.z>322.?333.:312.;
      float y=z>366.?16.:z>343.?20.:z>322.?17.6:5.7;
      pole=normalize(vec3(.52,.83,.12));
      dorsal=vec3(-.84,.51,.08);
      joint=vec3(-25.6,y,z);
      if (carry) joint+=vec3(-.6,z>366.?1.8:0.,z>366.?2.:z>343.?0.:-1.5);
      width=z<322.?4.1:5.03; halfLen=z<322.?5.6:6.72;
    } else if (a.z> -10.) {
      // The index turns inward under the trigger bow.
      pole=normalize(vec3(.99,-.16,-.13));
      dorsal=vec3(-.16,-.94,.25);
      joint=vec3(-5.,-32.,24.);
      width=4.9; halfLen=5.3;
    } else {
      float z=a.z> -52.?-42.:a.z> -72.?-63.:-81.;
      pole=normalize(vec3(.28,.95,-.1));
      dorsal=vec3(.95,-.3,-.06);
      joint=vec3(z> -52.?21.6:z> -72.?22.8:20.9,z> -52.?-20.:z> -72.?-29.3:-40.3,z);
      width=z< -72.?4.27:5.1; halfLen=z< -72.?6.:6.67;
    }
    dorsal=normalize(dorsal-pole*dot(dorsal,pole));
    vec3 r=a-joint-pole*(thumb?1.5:support?1.38:2.12);
    span=vec3(dot(r,cross(pole,dorsal)),dot(r,pole),dot(r,dorsal));
    vec2 uv=span.xy/vec2(width,halfLen);
    // A curved root leads to a straighter, slightly tapered free edge.
    uv.x*=1.+.075*smoothstep(.12,.88,uv.y);
    uv.y+=(.068+.12*smoothstep(-.21,.46,uv.y))*uv.x*uv.x;
    float border=mix(length(uv),pow(dot(uv*uv,uv*uv),.25),.58);
    float visible=smoothstep(1.,4.,span.z)*(1.-smoothstep(12.,15.,span.z));
    return vec4(uv,border,visible);
  }
  #endif
  // UV runs from the curved root (−1) to the projecting free edge (+1).
  // Use the same nail bed in the living hand and the rifle camera. All
  // relief stays in the skin height field so it follows the bent joint.
  void nailPlate(vec4 tip, float grain, float fleck, float fine,
                 inout vec3 albedo, inout float rough, inout float relief) {
    if (tip.w <= .001 || tip.z >= 1.45) return;
    vec2 uv=tip.xy;
    float bed=1.-smoothstep(.86,1.06,tip.z);
    float root=uv.y+.66-.13*uv.x*uv.x;
    float halfMoon=1.-smoothstep(-.11,.10,root);
    float margin=uv.y-.79+.11*uv.x*uv.x+.057*fleck;
    float ivory=smoothstep(-.069,.068,margin);
    float grime=1.-smoothstep(.01,.112,abs(margin+.037));
    float trench=(1.-smoothstep(.005,.119,abs(tip.z-1.016)))*
      (1.-smoothstep(.34,.81,uv.y)*.65);
    float fold=1.-smoothstep(.017,.17,abs(tip.z-1.172));
    // Keratin grows along the finger. Suppress the tiny longitudinal
    // variation as the plate falls below a few pixels.
    float rib=sin(uv.x*53.+uv.y*.7+grain*1.67)+.38*sin(uv.x*93.-uv.y);
    float striae=fine*rib;
    float cover=tip.w*bed;
    float rim=min(1.,uv.x*uv.x+.21*uv.y*uv.y);
    vec3 colour=vec3(.63,.276,.235)*(1.+.05*fleck+.021*striae-.16*rim);
    colour=mix(colour, vec3(.79,.492,.407), .73*halfMoon);
    colour=mix(colour, vec3(.84,.643,.435), .8*ivory);
    colour*=1.-.21*grime*(1.+grain);
    #ifdef EYE_RELIEF
      // The nail rolls into the cuticle. Keep a short pale, worn edge,
      // with a fine shaded line below it. Both follow the moving finger.
      float edge=1.-smoothstep(.03,.155,abs(margin));
      colour=mix(colour,vec3(.76,.52,.37),edge*.51);
      albedo*=1.-tip.w*(.29*trench+.19*exp(-64.*(root+.22)*(root+.22))*bed);
      relief+=.000064*fold*tip.w;
    #endif
    albedo=mix(albedo,colour,.81*cover);
    albedo*=1.+tip.w*(.065*fold-.22*trench);
    rough=mix(rough,.318+.047*grain+.093*ivory+.015*striae,cover);
    relief*=1.-.9*cover;
    relief+=tip.w*(bed*(.000105-.000090*rim+.000002*striae)
                 +.000032*fold-.000049*trench-.000017*grime*bed);
  }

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
    float ridge = 0.;
    vec4 plateUV = vec4(0.,0.,2.,0.);
    #ifndef FIXED_GRIP
      float spanMM = clamp(length(fingerTip[1]-wristPos)-207.,-23.,23.);
      float sizeK = 1.+.0025*spanMM;
    #endif
    float tendon = 0., indent = 0., knuckle = 0., dirt = 0.;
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
      // The marker at each bone tip projects past the actual fingertip
      // by 2–11 mm on the median rig. Fit each bed in the distal plane.
      // Components are lateral and axial setbacks, half-width and half-length.
      vec4 fitMM = i==0 ? vec4(1.25,14.4,4.68,6.32) :
                   i==1 ? vec4(.72,17.8,5.32,6.84) :
                   i==2 ? vec4(1.7,12.4,4.95,6.23) :
                   i==3 ? vec4(.6,15.8,4.06,5.7) : vec4(1.35,22.35,5.55,6.7);
      #ifdef EYE_RELIEF
      if (i==4) fitMM+=vec4(0.,-.32,.70,.62);
      #endif
      float lateral = crossD+fitMM.x*sizeK;
      vec2 tip = vec2(lateral,along-len+fitMM.y-.109*spanMM)/(fitMM.zw*sizeK);
      tip.x *= 1.+.075*smoothstep(.12,.88,tip.y);
      tip.y += (.068+.12*smoothstep(-.21,.46,tip.y))*tip.x*tip.x;
      vec3 nailUp = cross(axis,dir);
      float depthMM = dot(d,nailUp)+(i==4 ? 8. : 3.);
      float rim = length(vec2(lateral,depthMM))/sizeK;
      float exposed = smoothstep(.06,.65,dot(dorsal,nailUp))*(1.-smoothstep(10.,14.,rim));
      float margin = mix(length(tip),pow(dot(tip*tip,tip*tip),.25),.58);
      if (margin<plateUV.z && exposed>.03) plateUV=vec4(tip,margin,exposed);
      #endif
    }
    #ifdef SEATED_STOCK
    if (seatedFinger.w>0.) {
      // A gripping thumb twists well past the rest-pose palm normal.
      // Use one set of nail beds for the live and sight poses.
      vec3 segment;
      vec4 tip=no4Nail(seatedFinger.xyz,segment);
      float blend=seatedFinger.w;
      if (blend>.5) {
        plateUV=tip;
        plateUV.w*=smoothstep(.5,.84,blend);
      } else plateUV.w*=1.-smoothstep(.16,.5,blend);
      // Warm extensor creases follow the bend alongside each nail.
      float arch=segment.y+12.+.031*segment.x*segment.x+.64*natural.g;
      float bend=bell(arch/6.)*bell(segment.x/10.)*smoothstep(-3.,4.,segment.z);
      float lines=bell(arch*1.24)+.59*bell((arch-2.1)*1.73)+.38*bell((arch+1.85)*1.87);
      knuckle+=.64*blend*bend;
      indent+=.57*lines*blend*bend;
    }
    #endif
    float wristD = dot(hp-wristPos,normalize(fingerBase[1]-wristPos));
    float cuffShadow = bell((wristD+5.)/17.);
    float red = min(1.,knuckle+.2*tendon+.16*ridge);
    // The two palmar creases sweep around the thumb mound and under
    // the knuckles. Use hand coordinates, never a world projection.
    float thumbCurve=acrossHand+18.-.25*av+.009*(av-46.)*(av-46.)+.81*natural.g;
    float graspLine=av+.18*acrossHand+.006*acrossHand*acrossHand-76.+.7*natural.g;
    float life=bell(thumbCurve/1.08)*bell((av-43.)/35.);
    folds+=(1.-back)*(.65*life+bell(section/40.)*(.52*bell(graspLine/1.22)
          +.44*bell((graspLine+15.-.4*acrossHand)/1.46)));
    float palmSkin = cover;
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
    #ifdef EYE_RELIEF
      // Pressure rides the grip's landmarks. Leave the colour and cost
      // of the tactical cast alone when the hands are a few pixels wide.
      float exposed=poresMM*back;
      tone*=1.-vec3(.19,.07,.061)*vein-.20*furrows-.11*red+
        (.34*natural.r+.19*natural.g+.09*tendon)*exposed;
      reliefMM+=.026*natural.r+.042*natural.g;
      roughnessFactor-=.051*palmSkin*red;
    #endif
    // Slightly warmer edges and short scattering length in thin skin.
    float grazing = 1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    tone += vec3(.168,.053,.022)*grazing*grazing;
    diffuseColor.rgb *= mix(vec3(1.),clamp(tone,vec3(.29),vec3(1.39)),palmSkin);
    diffuseColor.rgb *= 1.-.26*cuffShadow;
    roughnessFactor += (.115*soil-.085*natural.r+.07*natural.g-.075*red+.035*dirt)*palmSkin;
    relief += .001*(.52*tendon-.28*furrows+.47*knuckle-.25*dirt+
              .29*vein + reliefMM*poresMM*palmSkin);
    #ifndef FIXED_GRIP
      float ridges=1.-smoothstep(.14,.66,length(fwidth(mm)));
      nailPlate(plateUV,grit,natural.g,ridges,diffuseColor.rgb,roughnessFactor,relief);
    #endif
  }
`;
