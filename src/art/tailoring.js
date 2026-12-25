// The Green Beret's authored A-pose, metres in the LOD0 bind frame. These
// landmarks belong to his rig only. Mirror the right limb onto the left.
export const armFrame = /* glsl */ `
  vec3 armCoords(vec3 p) {
    vec3 r = vec3(abs(p.x),p.yz) - vec3(.234,1.6246,.0213);
    vec3 axis = normalize(vec3(.2018,-.2264,.0049));
    return vec3(dot(r,axis),dot(r,vec3(.746,.665,0.)),r.z);
  }
  float bell(float x) { return exp(-x*x); }
  float crease(vec3 p) {
    float a = 91.*p.y + abs(p.x)*20. + p.z*15. + sin(31.*p.x+8.*p.y)*1.42;
    return sin(a+.65*sin(.78*a))*.68+.32*sin(1.74*a+p.x*22.);
  }
`;

// Sculpt before skinning. Taper to zero at the elbow, wrist and finger roots.
// Preserve webbing clearance by carrying it with the underlying chest.
export const sculptBeret = /* glsl */ `
  vec3 arm = armCoords(position);
  float ax = abs(position.x);
  float limb = smoothstep(.172,.245,ax);
  float shoulder = bell((arm.x-.042)/.082);
  float biceps = bell((arm.x-.18)/.076);
  float elbow = 1.-smoothstep(.226,.31,arm.x);
  vec3 a = vec3(ax,position.yz)-vec3(.4358,1.3982,.0262);
  float radius = dot(a,normalize(vec3(.1474,-.1415,.2104)));
  float forearm = bell((radius-.102)/.088)*smoothstep(.28,.43,ax)*smoothstep(.005,.055,radius);
  float seamCap = arm.x-.112+.006*sin(arm.y*51.+arm.z*26.);
  float roll = bell((seamCap+.011)/.011)-.5*bell((seamCap-.004)/.014);
  float bulk = limb*elbow*(.012*shoulder+.003*biceps+.0065*roll)*_mask.x + .003*forearm*_mask.x;
  float chest = bell((position.y-1.516)/.115)*bell((ax-.097)/.086);
  float trap = bell((position.y-1.695)/.064)*bell((ax-.121)/.066);
  float neck = bell((position.y-1.745)/.055)*bell(ax/.083);
  bulk += .012*chest+.009*trap+.006*neck;
  float cap = smoothstep(.109,.19,ax)*smoothstep(1.41,1.59,position.y);
  bulk += cap*(.017*_mask.y-.006*_mask.x);
  // Keep the hidden torso inside the shirt and the raised braces above it.
  float torso = (1.-smoothstep(.153,.22,ax))*smoothstep(1.18,1.28,position.y)*
    (1.-smoothstep(1.60,1.67,position.y));
  bulk -= torso*_mask.x*.021;
  bulk += torso*(1.-_mask.y-_mask.x)*.009;
  float hemFold = crease(position);
  bulk += _mask.y*.005*hemFold*(bell((position.y-1.33)/.084)+bell((position.y-.58)/.085));
  transformed += normal*bulk;
`;

// The original mesh has a broken cap edge. Continue the fabric down the upper
// arm to a rolled cuff, using identical coordinates on both sides of the seam.
export const beretCloth = /* glsl */ `
  vec3 arm = armCoords(fieldPos);
  float ax = abs(fieldPos.x);
  float top = smoothstep(1.37,1.48,fieldPos.y);
  float distanceToHem = arm.x-.112+.006*sin(arm.y*51.+arm.z*26.);
  float sleeve = smoothstep(.15,.204,ax)*top*(1.-smoothstep(0.,.003,distanceToHem));
  float fold = sin(arm.x*162.+arm.z*42.+sin(arm.y*72.+arm.z*49.)*1.4);
  fold *= .31+.68*bell((arm.x-.086)/.039);
  float cuff = bell((distanceToHem+.018)/.015);
  float piping = bell((distanceToHem+.035)/.0025)+bell((distanceToHem+.003)/.002);
  float seam = bell((arm.z+.002)/.003);
  float stitch = smoothstep(.12,.25,sin(arm.y*440.+arm.z*380.));
  vec3 drill = mix(vec3(.043,.054,.027),vec3(.102,.116,.054),.55+.3*fold);
  drill *= 1.+cuff*.37-piping*.42+.37*stitch*piping;
  drill *= 1.-.37*seam;
  // Embroidered rank chevrons on the outside of the short sleeves.
  vec2 patchP = vec2(arm.z-.004,arm.x-.037);
  float patchR = max(abs(patchP.x),abs(patchP.y)+.34*abs(patchP.x));
  float badge = smoothstep(.035,.06,arm.y)*(1.-smoothstep(.032,.035,patchR));
  float chevronY = patchP.y+.48*abs(patchP.x);
  float braid = min(abs(chevronY-.004),abs(chevronY-.018));
  float threadBand = (1.-smoothstep(.002,.004,braid))*(1.-smoothstep(.023,.026,abs(patchP.x)));
  vec3 stripe = mix(vec3(.021,.028,.014),vec3(.47,.387,.174),threadBand);
  drill = mix(drill,stripe,badge);
  diffuseColor.rgb = mix(diffuseColor.rgb,drill,sleeve);
  skin *= 1.-sleeve;
  cloth = max(cloth,sleeve);
  float waist = bell((fieldPos.y-1.33)/.084);
  float knee = bell((fieldPos.y-.58)/.11);
  float drape = crease(fieldPos);
  float fabric = cloth*(waist+.79*knee);
  float pocket = bell((ax-.094)/.052)*bell((fieldPos.y-1.517)/.104);
  float strap = bell((ax-.089)/.028)*smoothstep(.112,.155,fieldPos.z)*smoothstep(1.31,1.43,fieldPos.y);
  diffuseColor.rgb *= 1.+fabric*(.21*drape-.09)-.48*strap*cloth;
  float bicep = bell((arm.x-.184)/.068);
  float groove = bell((arm.y-.008)/.022)*bell((arm.x-.217)/.082);
  float bare = smoothstep(.211,.29,ax)*skin;
  float palm = smoothstep(.55,.614,ax)*skin;
  float wrist = bell((ax-.58)/.018)*skin;
  float creaseSkin = bell((fieldPos.z-.316)/.008)+.64*bell((fieldPos.z-.36)/.007);
  diffuseColor.rgb *= 1.-.23*creaseSkin*palm-.12*wrist;
  diffuseColor.rgb *= mix(vec3(1.),vec3(1.04,.86,.8),palm);
  diffuseColor.rgb *= 1.+bare*(.11*bicep-.18*groove-.59*bell(distanceToHem/.017)-.2*bell(distanceToHem/.04));
  float relief = sleeve*(.002*fold-.002*piping+.005*cuff) + fabric*.003*drape +
    bare*(.009*bicep-.004*groove)+cloth*.006*pocket;
`;

// Other uniforms share the body mask but have separate skeletons. Express
// wrinkle placement as a fraction of stature instead of Beret bone lengths.
export const uniformFolds = /* glsl */ `
  vec3 body = mm/fieldEye.y;
  float elbowBand = smoothstep(.15,.21,abs(body.x))*bell((body.y-.744)/.033);
  float kneeBand = bell((body.y-.305)/.045);
  float waistBand = bell((body.y-.69)/.039);
  float bunch = cloth*(elbowBand+kneeBand+.7*waistBand);
  float fold = crease(fieldPos);
  float relief = .0028*bunch*fold;
  diffuseColor.rgb *= 1.+bunch*(.22*fold-.055);
`;

// Accent the scanned facial planes relative to each model's eye sockets.
// Limit offsets to a few millimetres and keep the eyelid rim on the eyeball.
export const facePlanes = /* glsl */ `
  vec3 qFace = vec3(abs(position.x),position.yz)*1000.-fieldEye;
  if (_mask.x>.5 && abs(qFace.y)<124. && qFace.z > -60.) {
    float outer = smoothstep(2.,21.,abs(qFace.x)) + smoothstep(7.,15.,abs(qFace.y));
    float browArc = bell((qFace.y-16.)/10.)*bell(qFace.x/26.);
    float malar = bell((qFace.y+23.)/14.)*bell((qFace.x-14.)/23.);
    float cheek = bell((qFace.y+48.)/20.)*bell((qFace.x-20.)/17.);
    float chin = bell((qFace.y+94.)/17.)*bell(position.x/.029);
    float jaw = bell((qFace.y+82.)/21.)*bell((qFace.x-22.)/15.);
    float plane = .0024*browArc+.0019*malar+.001*cheek+.0021*chin+.003*jaw;
    transformed += normal*plane*min(1.,outer)*smoothstep(-60.,-11.,qFace.z);
    // Slide the lids over the globe. Offset the phase per head, keeping
    // both eyes in sync and the corners anchored throughout the blink.
    float phase = mod(fieldTime+fract(.127*fieldEye.y)*1.71,4.63);
    float blink = smoothstep(3.5,3.577,phase)*(1.-smoothstep(3.603,3.737,phase));
    float arc = qFace.y+.022*qFace.x*qFace.x;
    float cover = (1.-smoothstep(8.,14.5,abs(qFace.x)))*(1.-smoothstep(4.8,12.,abs(arc)));
    float lid = cover*smoothstep(-1.,4.4,qFace.z);
    float upper = smoothstep(-3.1,.21,arc);
    float line = -3.12+.013*qFace.x*qFace.x;
    float close = line-qFace.y+mix(.31,-.31,upper);
    transformed.y += lid*.001*clamp(close,-7.2,3.1)*blink;
    transformed.z += lid*.00284*blink;
  }
`;
