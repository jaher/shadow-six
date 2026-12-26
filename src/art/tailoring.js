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

// Draw in the fabric on either side of flexing joints. Advect the fold
// vertices with their original skin weights. A small inward bias leaves
// clearance for the raised webbing and the second layer of a greatcoat.
export const gatherCloth = /* glsl */ `
  if (_mask.y>.5 && position.y<fieldEye.y*.00091) {
    vec3 body = position*(1000./fieldEye.y);
    float elbow = smoothstep(.15,.21,abs(body.x))*bell((body.y-.744)/.033);
    float knees = bell((body.y-.305)/.045);
    float waist = bell((body.y-.69)/.039);
    float pull = min(1.,elbow+knees+.55*waist);
    transformed += normal*detailWeight*pull*(.0036*crease(position)-.0018);
  }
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

// The field smock and driver's battledress have a plain front panel. The
// armoury coats, civilian lapels and jerkin already have their own closures.
// Model overlapping flaps, box pleats and horn buttons in millimetres. Their
// colour, contact shade, roughness and relief share one set of edges.
export const smock = /* glsl */ `
  if (fieldCut>.5 && cloth>.5 && y>.64 && y<.905 && z>45. && x<191.) {
    float wool = smoothstep(45.,107.,z)*(1.-smoothstep(159.,191.,x));
    wool *= smoothstep(.64,.681,y)*(1.-smoothstep(.868,.905,y));
    float crossChest = mm.x+1.7*sin(.018*mm.y+.011*z);
    float flapX = abs(crossChest-3.);
    float welt = bell((flapX-18.)/2.7);
    float rib = 1.-smoothstep(12.,19.,flapX);
    float tack = bell((flapX-13.8)/1.05);
    float line = mm.y-.843*fieldEye.y;
    float fastenerY = mod(line+35.,70.)-35.;
    float radius = length(vec2(crossChest-3.,fastenerY));
    float press = bell(radius/15.);
    // Left breast. Stay clear of the diagonal bandolier on the other side.
    vec2 p = vec2(crossChest+92.,line+82.+crossChest*.048);
    float width = fieldCut>1.5 ? 49. : 55.;
    p.y += 1.7*sin(.041*p.x+.8)+.8*sin(.103*p.x);
    float u = abs(p.x+.014*p.y+.92*cos(.058*p.y));
    float flapEnd = p.y-18.-.17*u;
    vec2 margin = vec2(u-width,max(p.y-59.,-p.y-67.+.14*u))+6.;
    float outer = length(max(margin,0.))+min(0.,max(margin.x,margin.y))-6.;
    float pocketCloth = 1.-smoothstep(-3.,1.5,outer);
    float pleat = (1.-smoothstep(11.,16.,u))*pocketCloth;
    float flap = smoothstep(-3.,2.,flapEnd)*pocketCloth;
    float edge = bell((outer-1.)/2.6)+pocketCloth*bell((flapEnd+2.)/2.);
    float tuck = (1.-flap)*pocketCloth*bell((u-14.)/2.3);
    float border = bell((outer+4.)/1.1)+pocketCloth*bell((flapEnd-4.)/1.2);
    float fastening = length(p-vec2(0.,33.));
    float r = min(radius,fastening);
    float stud = wool*(1.-smoothstep(6.4,7.9,r));
    float ring = bell((r-5.9)/1.2);
    vec2 button = radius<fastening ? vec2(crossChest-3.,fastenerY) : p-vec2(0.,33.);
    float perforation = bell((abs(button.x)-1.75)/.85)*bell(button.y/1.1)*fine;
    float stitch = fine*(border+tack)*smoothstep(-.24,.25,sin(mm.y*1.68+mm.x*1.57));
    float draw = sin(line*.17952+crossChest*.031)*bell(flapX/47.);
    diffuseColor.rgb *= 1.+wool*(.09*rib+.11*pocketCloth+.15*flap+.09*pleat+
      .085*draw-.39*welt-.41*edge-.24*tuck-.24*press-.42*bell(r/10.));
    diffuseColor.rgb += wool*.072*vec3(1.,.79,.54)*stitch;
    height += wool*(.0023*rib-.0016*welt-.0017*press+.0012*draw+.003*pocketCloth+
      .0028*flap+.0015*pleat-.0015*(edge+tuck)+.0005*stitch);
    vec3 horn = vec3(.087,.063,.036)*(1.+.64*grit+.69*ring-.81*perforation);
    diffuseColor.rgb = mix(diffuseColor.rgb,horn,stud);
    height += stud*(.0032+.0011*ring-.0012*perforation);
    roughnessFactor = mix(roughnessFactor,.42+.17*grit,stud);
  }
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
