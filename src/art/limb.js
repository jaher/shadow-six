// Project onto the actual humerus and radius of each rig, in the bind pose.
// Coordinate x runs down the limb, y faces out, z towards the crook of the
// elbow. Normalise lengths to 300 mm. The mirrored coordinates work for
// either arm while the elbow angle follows the two individual bone pairs.
import * as THREE from 'three';

export function limbUniforms(mesh) {
  const {bones,boneInverses} = mesh.skeleton;
  const links = ['upperarm_r','lowerarm_r','upperarm_l','lowerarm_l','hand_r']
    .map(name=>bones.findIndex(b=>b.name===name));
  const inv = mesh.bindMatrix.clone().invert();
  const at = i => {
    const v = new THREE.Vector3();
    if (i>=0) v.setFromMatrixPosition(boneInverses[i].clone().invert()).applyMatrix4(inv);
    v.x = Math.abs(v.x);
    return v.multiplyScalar(1000);
  };
  const [s,e,w]=[links[0],links[1],links[4]].map(at);
  if (s.distanceTo(e)<100 || w.distanceTo(e)<100 || links.includes(-1)) {
    // A bust or a partial rig never enters the arm projection.
    s.set(1e5,0,0); e.set(1e5+200,-200,0); w.set(1e5+340,-330,210);
  }
  return {
    shoulderRoot:{value:s}, elbowRoot:{value:e}, wristRoot:{value:w},
    limbBones:{value:new THREE.Vector4(...links)},
  };
}

export const limbFrame = /* glsl */ `
  uniform vec3 shoulderRoot, elbowRoot, wristRoot;
  uniform vec4 limbBones;
  varying float armBend;
  vec3 section(vec3 p,vec3 a,vec3 span) {
    vec3 along=normalize(span);
    vec3 side=normalize(vec3(-along.y,along.x,0.));
    return vec3(dot(p-a,along),dot(p-a,side),dot(p-a,cross(along,side)))*(300./length(span));
  }
  float armMask(vec3 p,vec3 u,vec3 f) {
    float limb=smoothstep(.61,.96,p.x/shoulderRoot.x)*smoothstep(-49.,18.,u.x);
    float offAxis=min(length(u.yz),length(f.yz));
    return limb*(1.-smoothstep(101.,143.,offAxis))*(1.-smoothstep(252.,318.,f.x));
  }
  // Two posterior heads with a common central tendon, lateral brachialis,
  // flexing biceps and the pad over the point of the elbow.
  vec4 armVolume(vec3 u,vec3 f,float bend) {
    float t=u.x;
    float d=f.x;
    vec2 a=normalize(u.yz+vec2(.001));
    vec2 b=normalize(f.yz+vec2(.001));
    float outer=smoothstep(-.3,.73,a.x);
    float back=1.-smoothstep(-.95,.21,a.y);
    float front=smoothstep(.0,.89,a.y);
    float deltoid=bell((t-68.+25.*abs(a.y)) / 64.)*(.35+.63*outer);
    float innerHead=bell((a.x+.39-.0009*(t-156.))/.55)*bell((t-166.)/83.);
    float sideHead=bell((a.x-.61+.0018*(t-154.))/.53)*bell((t-152.)/69.);
    float horseshoe=(innerHead+sideHead)*back;
    float tendon=bell((t-249.)/62.)*back*bell((a.x-.15)/.43);
    float ridge=bell((t-219.)/58.)*outer*bell((a.y-.077)/.48);
    float peak=bell((t-185.+21.*bend)/(72.-14.*bend))*front;
    float hollow=bell((t-124.+29.*abs(a.y))/16.)*outer;
    hollow+=bell((t-205.)/68.)*bell((a.y-.48+.001*(t-210.))/.12)*outer;
    hollow+=bell((t-181.)/69.)*bell((a.x-.075)/.18)*back;
    hollow+=bell((t-235.)/56.)*bell((a.y+.39+.001*(t-202.))/.14)*outer;
    float upper=11.*deltoid+(12.-3.*bend)*horseshoe+5.*ridge+(8.+9.*bend)*peak;
    float stop=t-300.+d;
    float point=bell((stop-10.)/49.)*back*bell((a.x+.04)/.51);
    float pit=bell((stop-6.+a.x*9.)/15.)*front;
    // The extensor group spirals towards the thumb. Leave the wrist tendons
    // between the thinner distal end of the forearm and the hand.
    float fore=bell((d-86.)/76.);
    float line=b.y-.43+.0038*d;
    float radial=bell(line/.41)*smoothstep(.13,.72,b.x);
    float extensor=bell((line+.94)/.54)*smoothstep(-.22,.56,b.x);
    float flexor=bell((b.x+.72)/.54);
    float taper=bell((d-235.)/43.);
    float groove=bell((line+.44)/.13)*smoothstep(.3,.83,b.x);
    float lower=fore*(9.5*radial+7.*extensor+5.5*flexor-2.4*groove)-taper*2.6;
    float transition=smoothstep(-65.,73.,stop);
    float bulk=mix(upper-3.*hollow-2.*tendon,lower,transition)+7.*point-(2.+3.*bend)*pit;
    float insertion=bell((t-214.+64.*a.x*a.x+14.*a.x)/26.)*back;
    float cleft=mix(hollow+.42*tendon+.56*insertion,groove*fore,transition)+pit*(.49+.37*bend);
    return vec4(bulk,cleft,point,fore*radial);
  }
`;

export const limbShape = /* glsl */ `
  armBend = 0.;
  if (handP.x>.61*shoulderRoot.x && handP.y>wristRoot.y-170. && handP.y<shoulderRoot.y+129.) {
    vec3 humerus = elbowRoot-shoulderRoot;
    vec3 forearm = wristRoot-elbowRoot;
    vec3 upper = section(handP,shoulderRoot,humerus);
    vec3 lower = section(handP,elbowRoot,forearm);
    float coverage = armMask(handP,upper,lower);
    if (coverage>.0) {
      vec2 links = position.x<0. ? limbBones.xy : limbBones.zw;
      vec3 mirror = vec3(sign(position.x),1.,1.);
      vec3 a = mat3(getBoneMatrix(links.x)*bindMatrix)*(humerus*mirror);
      vec3 b = mat3(getBoneMatrix(links.y)*bindMatrix)*(forearm*mirror);
      armBend = 1.-smoothstep(-.38,.97,dot(normalize(a),normalize(b)));
      vec4 muscle = armVolume(upper,lower,armBend);
      float rise=muscle.x*(_mask.x+.42*_mask.y);
      float gather=sin(lower.x*.19+lower.z*.051)*bell((lower.x-12.)/48.);
      rise += _mask.y*gather*(1.4+2.7*armBend);
      transformed += normal*(coverage*rise*.001);
    }
  }
`;

export const limbSkin = /* glsl */ `
  if (hp.x>.61*shoulderRoot.x && hp.y>wristRoot.y-170. && hp.y<shoulderRoot.y+129.) {
    vec3 u = section(hp,shoulderRoot,elbowRoot-shoulderRoot);
    vec3 f = section(hp,elbowRoot,wristRoot-elbowRoot);
    float area=armMask(hp,u,f);
    if (area>0.) {
      vec4 volume=armVolume(u,f,armBend);
      float outer = smoothstep(-28.,36.,f.y);
      float fore = smoothstep(0.,62.,f.x)*(1.-smoothstep(244.,302.,f.x));
      float inside = smoothstep(13.,54.,u.z);
      float elbow = bell((u.x+f.x-300.)/83.);
      float back = 1.-smoothstep(-72.,5.,u.z);
      float fold = elbow*back*bell((u.x+f.x-298.-7.*sin(u.y*.06))/3.7);
      float tendon = smoothstep(151.,254.,f.x)*outer;
      float path = f.z+.19*f.x-41.+2.7*sin(f.x*.071)+4.*cos(f.x*.031);
      float fork = f.z-.37*f.x+46.+5.1*sin(f.x*.052);
      float join = 1.-smoothstep(133.,166.,f.x);
      float vein = max(bell(path/3.1),.71*bell(fork/2.8)*join)*outer*fore;
      vein += .68*bell((u.z-.17*u.x-8.+2.7*sin(u.x*.073))/2.9)
        *bell((u.x-191.)/79.)*smoothstep(7.,52.,u.y);
      float cord = (bell((f.z+9.)/5.1)+bell((f.z-4.)/4.))*tendon;
      // Short weathered hairs follow the limb in bind space. Two smooth
      // charts overlap at the elbow. No angle seam at the back of an arm.
      vec2 along = vec2(u.y+u.z*.52+sin(.038*u.x)*3.,u.x);
      vec2 down = vec2(f.z-.43*f.y+f.x*.24+sin(f.x*.064)*1.8,f.x);
      float hair = mix(texture2D(fibreMap,along*vec2(.017,.043)).r,
                       texture2D(fibreMap,down*vec2(.02,.041)).r,smoothstep(-19.,50.,f.x));
      hair = (hair-.47)*fine*(.42+.52*fore+.21*back)*(1.-.62*inside);
      float fleck = smoothstep(.61,.83,stain.b)*smoothstep(.37,.64,pattern.b);
      float soil = fleck*(.35+.69*elbow+.29*fore);
      float sun = .44+.33*outer+.24*back;
      vec3 tan = mix(vec3(.96,.84,.775),vec3(.88,.71,.613),sun);
      tan *= 1.-vec3(.04,.26,.23)*(volume.z+.32*elbow);
      tan *= 1.-vec3(.13,.04,.055)*vein;
      float heads = (1.-smoothstep(232.,295.,u.x))*back;
      float plane = (.010+.008*heads)*volume.x-(.105+.13*heads)*volume.y+.05*cord-.12*fold;
      tan *= max(.26,1.+plane-.36*soil-.66*hair+.39*grit+.25*(stain.b-.5));
      diffuseColor.rgb *= mix(vec3(1.),tan,area);
      roughnessFactor += area*(.19*soil-.078*outer-.057*volume.w+.14*hair);
      relief += .001*area*((.49+.2*heads)*volume.x-1.04*volume.y+.44*vein+.58*cord-.23*fold-.24*hair);
    }
  }
`;
