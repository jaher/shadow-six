// Particle shaders. Translucent pool: lit smoke / blackbody fire puffs / procedural flame tongues,
// premultiplied into the offscreen FX target, soft against the engine depth texture.
// Hot pool: sparks, flashes, muzzle petals, tracers — HDR at full resolution after the
// composite, manually depth-tested, with a minimum on-screen size so they read at game zoom.
import { NOISE, BLACKBODY, DEPTH, FOG } from './glsl.js';
import { BLAST_FIELD } from './blast-field.js';
import { ASH } from './pool.js';
import { WIND_GLSL } from '../../world/wind.js';

const FETCH = /* glsl */ `
attribute float pidx;
uniform sampler2D uData; uniform float uTime; uniform vec3 uWind;
${WIND_GLSL}
// Review P3: uWind is the MEAN ground wind; gust fronts of the shared WindField roll through each plume locally
// (the part of a plume inside a travelling gust band is pushed further downwind, then relaxes) so smoke reads the
// same field as grass, trees, flags and water. Pure function of the particle's analytic position → no state.
vec3 gustPush(vec3 p, float age, float wk){
  if (wk <= 0.0 || uWindA.z <= 0.0) return vec3(0.0);
  vec4 w = windSample(p.xz);
  float ex = min(uWindA.z * uWindC.z * 1.5 * w.z * 0.75, 12.0);   // gust excess over the mean (m/s, ground level)
  return vec3(uWindA.x, 0.0, uWindA.y) * ex * wk * 0.6 * (1.0 - exp(-age * 0.8));
}
vec4 fetchD(int i,int k){ return texelFetch(uData, ivec2((i-(i/256)*256)*7+k, i/256), 0); }
vec3 R_, U_, F_;
void camAxes(){
  R_=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
  U_=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  F_=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
}`;

export const SMOKE_VERT = /* glsl */ `
precision highp float;
${FETCH}
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying vec3 vWorld; varying vec3 vR; varying vec3 vU; varying vec3 vF;
varying vec2 vRot; varying float vSize; varying float vViewZ; varying vec4 vC;
${NOISE}
uniform float uOrtho, uNear;
void main(){
  camAxes();
  int i=int(pidx+0.5);
  vec4 d0=fetchD(i,0), d1=fetchD(i,1), d2=fetchD(i,2), d3=fetchD(i,3), d4=fetchD(i,4), d5=fetchD(i,5), d6=fetchD(i,6);
  float age=max(uTime-d0.w,0.0), life=d1.w, x=clamp(age/life,0.0,1.0);
  int mode=int(d5.x+0.5); float seed=d5.y;
  float k=max(d2.z,1e-3), e=exp(-k*age), f1=(1.0-e)/k, f2=(age-f1)/k;
  vec3 acc=vec3(k*uWind.x*d5.w, d2.w, k*uWind.z*d5.w);
  vec3 pos=d0.xyz+d1.xyz*f1+acc*f2;
  vec3 vel=d1.xyz*e+acc*f1;
  pos+=gustPush(pos,age,d5.w);
  // ambient wisps (aux flag) share ONE coherent turbulence field (no per-particle offset, ~3 m eddies) so neighbours
  // meander together and the plume reads as a sinuous ribbon that tears, instead of averaging into a uniform veil;
  // the meander grows slowly with age, so the plume leaves the stack as a narrow column and only then wanders
  bool ambW = mode==0 && d6.w>0.5;
  // a fire's plume (blaze.js plume(): aux 2) takes no curl offset at all (its wisps carry noise 0): an offset field at
  // a patch's scale made patches orbit; the column's meander is in the wisps' own smooth paths (blaze.js)
  bool plumeW = ambW && d6.w>1.5;
  // lingering smoke (a blast's puffs and the like, past LINGER = 2.5 s of age) stops swirling: its curl offset eases
  // (2.5–6 s) onto the one it had at LINGER — where and when it was then — so it drifts on along its own smooth path
  // instead of looping round it as the field slides past (the user: "not just textures circling around", "rather than
  // multiple patches circling around"); younger puffs — the blast itself — are untouched
  float lingK = mode<=1 && !ambW ? smoothstep(2.5,6.0,age) : 0.0;
  if(d4.z>0.0){
    if(ambW) pos+=d4.z*curlNoise(pos*0.32+vec3(seed*0.6,-uTime*0.2,seed*0.4))*(1.0-exp(-age*0.35));
    else {
      vec3 cn=curlNoise(pos*0.16+vec3(seed*17.0,-uTime*0.12,seed*5.0));
      if(lingK>0.0){
        float eL=exp(-k*2.5), f1L=(1.0-eL)/k, f2L=(2.5-f1L)/k;
        cn=mix(cn,curlNoise((d0.xyz+d1.xyz*f1L+acc*f2L)*0.16+vec3(seed*17.0,-(d0.w+2.5)*0.12,seed*5.0)),lingK);
      }
      pos+=d4.z*cn*(1.0-exp(-age*0.7));
    }
  }
  float grow = mode==1 ? 1.0-pow(1.0-x,4.0) : (mode==0 ? 1.0-pow(1.0-x,2.2) : sqrt(x));
  float size=mix(d2.x,d2.y,grow);
  float fin=clamp(age/max(min(d6.z,life*0.3),1e-3),0.0,1.0);
  float fout = mode==0 ? pow(1.0-x, ambW ? 1.4 : 1.3) : (mode==1 ? (1.0-smoothstep(0.45,1.0,x)) : (1.0-smoothstep(0.55,1.0,x)));
  float T = 300.0+(d4.x-300.0)*exp(-age/max(d4.y,1e-3));
  vec2 c=position.xy; vec3 wp;
  if(mode==3){
    // Conservative projected sphere. At the near plane use the visible piece of
    // the frustum, even if the eye is already inside the expanding cloud.
    float r=mix(d2.x,d2.y,1.0-0.56*exp(-11.0*age)-0.44*exp(-0.94*age))*0.5;
    vec3 vc=(viewMatrix*vec4(pos,1.0)).xyz;
    float z=-vc.z;
    if(z+r<uNear){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
    float dz=max(uNear+0.001,z);
    vec2 plane=vc.xy+2.0*c*r;
    if(uOrtho<0.5){
      vec2 lo=vc.xy-vec2(r), hi=vc.xy+vec2(r);
      float a=dz/max(uNear,z-r), b=dz/(z+r);
      plane=mix(min(lo*a,lo*b),max(hi*a,hi*b),c+0.5);
    }
    wp=cameraPosition+R_*plane.x+U_*plane.y-F_*dz;
    vWorld=wp; vR=pos; vF=F_; vSize=r; vViewZ=-dz;
    vA=vec4(d3.rgb,d3.a*fin); vB=vec4(d4.x,x,3.0,seed); vC=vec4(d6.xy,age,0.0);
    vUv=c; vRot=vec2(0.0); vU=U_;
    gl_Position=projectionMatrix*vec4(plane,-dz,1.0);
    return;
  }
  if(mode==4){
    // The fuel stays put. d1 is its curve (world/fires.js), d4.y the
    // elapsed fire time at handover. Only the first particle fades in.
    pos=d0.xyz;
    float ageF=age+d4.y, lv=min(1.0,0.25+0.75*ageF/max(d1.x,1e-3)), burn=d1.z;
    float opacity=d3.a*(d6.z>0.0?fin:1.0);
    if(burn>0.0){
      float end=burn*0.86, hold=min(d1.y,end-1e-3);
      if(ageF>=end) lv*=max(0.08,0.12-0.04*(ageF-end)/max(burn-end,1e-3));
      else if(ageF>hold) lv*=1.0-0.88*pow((ageF-hold)/max(end-hold,1e-3),0.85);
      opacity*=1.0-smoothstep(max(0.0,burn-1.5),burn,ageF);
    }else if(seed>0.75) opacity*=1.0-smoothstep(max(0.0,life-1.5),life,age);
    float yaw=d4.w, rx=size, rz=size*d5.z, height=size*d6.w*(0.40+0.60*lv);
    vec3 ex=vec3(cos(yaw),0.0,-sin(yaw)), ez=vec3(sin(yaw),0.0,cos(yaw));
    vec3 lean=(vec3(uWind.x,0.0,uWind.z)+gustPush(pos,9.0,1.0))*0.08*d6.y;
    lean*=min(1.0,0.45/max(length(lean),0.001));

    // Project *each* corner onto a common plane. The orthographic
    // bounds cropped the front and top of the volume at shoulder range.
    float dz=max(uNear+0.001,dot(cameraPosition-pos,F_));
    vec2 lo=vec2(1e9), hi=-lo;
    float front=1e9, back=-1e9;
    for(int k=0;k<8;k++){
      vec3 q=pos+ex*(rx*((k&1)==1?1.0:-1.0))+ez*(rz*((k&2)==2?1.0:-1.0));
      if((k&4)==4) q+=(vec3(0.0,1.0,0.0)+lean)*height;
      vec3 v=(viewMatrix*vec4(q,1.0)).xyz;
      front=min(front,-v.z); back=max(back,-v.z);
      vec2 p=uOrtho>0.5?v.xy:v.xy*(dz/max(-v.z,uNear));
      lo=min(lo,p); hi=max(hi,p);
    }
    if(back<=uNear){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
    if(uOrtho<0.5 && front<uNear){
      // A clipped edge can out-project both endpoints. March only
      // through the visible interval below, including from inside.
      hi=dz/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
      lo=-hi;
    }
    vec2 plane=mix(lo,hi,c+0.5);
    float ft=d3.r*uTime, ph=d3.g;
    float puff=0.5*sin(6.2832*ft+ph)+0.3*sin(10.9*ft+2.3*ph)+0.2*sin(3.1*ft+0.6*ph);
    vWorld=cameraPosition+R_*plane.x+U_*plane.y-F_*dz;
    vViewZ=-dz; vSize=height; vRot=vec2(rx,rz);
    vA=vec4(d3.rgb,opacity); vB=vec4(d4.x,x,4.0,seed); vC=vec4(d6.x,ageF,0.0,d6.w);
    vR=pos; vU=vec3(lean.xz,yaw); vF=vec3(lv,puff,size*d6.w/1.6); vUv=c;
    gl_Position=projectionMatrix*vec4(plane,-dz,1.0);
    return;
  }
  if(mode==2){
    // flame tongue: anchored at its base, tall, leaning with the wind (quadratic bend)
    float h01=c.y+0.5, H=size*max(d6.w,1.0);
    vec3 lean=(vec3(uWind.x,0.0,uWind.z)+gustPush(pos,9.0,1.0)*1.2)*0.16*d5.w; float ll=length(lean); if(ll>0.9) lean*=0.9/ll;
    wp=pos+R_*c.x*size*(1.0-0.35*h01)+vec3(0.0,1.0,0.0)*h01*H+U_*0.0+lean*h01*h01*H;
    wp+=R_*c.x*0.0;
  } else {
    // puffs: billboard, optionally stretched along screen-space velocity (dirt jets, fast smoke)
    vec2 sv=vec2(dot(vel,R_),dot(vel,U_)); float sl=length(sv);
    vec2 ax= sl>1e-3 ? sv/sl : vec2(0.0,1.0);
    // Ballistic sprays narrow then disperse rather than forming curtains on descent.
    if(mode==0 && d6.w==-2.0){
      size*=0.30+0.35*seed;
      fout*=0.36*(1.0-smoothstep(0.14,0.47,age));
      pos.xz+=(pos.xz-d0.xz)*0.44;
    }
    if(mode==0 && d6.w==-1.0){
      // The dust outruns the column then hugs the surface.
      pos.y=mix(d0.y,pos.y,0.38);
      size=mix(d2.x,d2.y,1.0-exp(-3.0*age));
      // A low bank seen from the shoulder, its footprint from overhead.
      sl=0.0; ax=vec2(0.0,1.0);
    }
    float len=size*(1.0+d5.z*sl);
    if(d6.w==-1.0) len=size*mix(0.37+0.16*seed,1.0,abs(F_.y));
    if(plumeW) len=size*(1.0+d5.z*sl*(1.0-x)*(1.0-x)); // (a fire's plume: drawn out along its rise near the fire only)
    // Pan grains land on the fitted plane, which can lie below world zero.
    // Keep the same optical response as other impact particles.
    if (d6.w==${ASH.PRESSURE}.0) d6.w=${ASH.IMPACT}.0;
    else pos.y=max(pos.y,size*0.12);
    vec2 off=ax*c.y*len+vec2(ax.y,-ax.x)*c.x*size;
    wp=pos+R_*off.x+U_*off.y;
  }
  float ang=seed*6.2831+d4.w*(mode<=1 && !ambW ? min(age,2.5) : age); // (lingering smoke stops spinning: LINGER)
  vRot=vec2(cos(ang),sin(ang));
  if(d6.w<0.0) vRot=2.0*vec2(dot(wp-pos,R_),dot(wp-pos,U_))/max(size,0.001);
  vUv=c; vA=vec4(d3.rgb, d3.a*fin*fout); vB=vec4(T,x,float(mode),seed);
  vC=vec4(d6.x, d6.y, age, d6.w);
  vWorld=wp; vR=R_; vU=U_; vF=F_; vSize=size;
  vec4 mv=viewMatrix*vec4(wp,1.0); vViewZ=mv.z;
  gl_Position=projectionMatrix*mv;
}`;

export const SMOKE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPuff; uniform sampler2D uDetail; uniform float uTime;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyColor; uniform vec3 uGroundColor;
uniform vec4 uLightPos[6]; uniform vec3 uLightCol[6]; uniform float uFireGain; uniform float uSoftK; uniform float uFlameGain;
uniform highp sampler3D uVol; uniform float uVolSteps, uPxWorld;
${DEPTH}
${FOG}
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying vec3 vWorld; varying vec3 vR; varying vec3 vU; varying vec3 vF;
varying vec2 vRot; varying float vSize; varying float vViewZ; varying vec4 vC;
${BLACKBODY}
${BLAST_FIELD}
float softFade(float fadeDist){
  float sz=sceneViewZ(gl_FragCoord.xy/uRes);
  return clamp((vViewZ-sz)/max(fadeDist,0.05),0.0,1.0);
}
vec3 fxLights(vec3 N, float wrapK){
  vec3 fl=vec3(0.0);
  for(int i=0;i<6;i++){
    vec3 d=uLightPos[i].xyz-vWorld; float r=uLightPos[i].w;
    float att=1.0/(1.0+dot(d,d)/(r*r));
    float wrap=clamp(dot(N,normalize(d))*0.5+wrapK,0.0,1.0);
    fl+=uLightCol[i]*att*wrap;
  }
  return fl;
}
void main(){
  int mode=int(vB.z+0.5); float x=vB.y, seed=vB.w, T=vB.x;
  if(mode==3){ gl_FragColor=burst(); return; }
  float fogK=fogF(-vViewZ);
  if(mode==2){
    // procedural flame tongue: tapering body distorted by upward-scrolling noise; the noise also
    // cuts the top into separate licks. Hot core, cooler orange/red rim, thin soot above.
    float u=vUv.x, h=vUv.y+0.5, age=vC.z;
    float spd=1.4+seed*0.9;
    vec2 q=vec2(u*1.1+seed*7.3, h*0.45-age*spd*0.6);
    float n1=texture2D(uDetail,q).r, n2=texture2D(uDetail,q*2.3+vec2(0.37+seed,-age*1.3)).g;
    float n=n1*0.62+n2*0.38;
    float xo=u+(n-0.5)*0.55*h*h+sin(age*6.0+seed*20.0+h*4.0)*0.035*h;
    float w=0.27*pow(max(1.0-h,0.0),0.7)+0.012;
    float prof=1.0-abs(xo)/w;
    float cut=h+(n-0.5)*0.95*h;
    float top=1.0-smoothstep(0.38,0.9,cut);
    float body=smoothstep(0.0,0.35,prof)*top*smoothstep(0.0,0.07,h);
    float a=vA.a*body;
    float soft=softFade(uSoftK*vSize*0.6);
    if(a*soft<0.003) discard;
    float core=smoothstep(0.25,0.9,prof)*(1.0-smoothstep(0.15,0.85,cut));
    float Tl=mix(1500.0,T+150.0,clamp(core*(0.8+0.3*n),0.0,1.0));
    vec3 em=fireEmit(Tl)*uFireGain*uFlameGain*a*soft*(1.0-fogK);
    gl_FragColor=vec4(em, 0.0);
    return;
  }
  if(mode==4){
    // Intersect the sheared, oriented fuel box in metres along the eye ray.
    // Start at the near plane when the lens enters the plume. Never sample
    // through an opaque roof, even for the last partial step of a ray.
    vec3 fw=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
    vec3 ray=uOrtho>0.5?-fw:normalize(vWorld-cameraPosition);
    float toRay=1.0/min(-1e-5,dot(ray,fw)), yaw=vU.z;
    vec3 base=vWorld-vR, dir=ray;
    base.xz-=vU.xy*base.y; dir.xz-=vU.xy*dir.y;
    mat2 axes=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
    vec3 ro=base, rd=dir; ro.xz=axes*base.xz; rd.xz=axes*dir.xz;
    rd=(step(0.0,rd)*2.0-1.0)*max(abs(rd),vec3(1e-5));
    vec3 ext=vec3(vRot.x,vSize,vRot.y);
    vec3 a=(vec3(-vRot.x,0.0,-vRot.y)-ro)/rd, b=(ext-ro)/rd;
    vec3 nearT=min(a,b), farT=max(a,b);
    float enter=max(max(nearT.x,nearT.z),max(nearT.y,(-uNear-vViewZ)*toRay));
    float leave=min(min(farT.x,farT.z),farT.y);
    float stop=min(leave,(sceneViewZ(gl_FragCoord.xy/uRes)-vViewZ)*toRay);
    if(stop<=enter || vA.a<=0.0) discard;

    float level=vF.x, puff=vF.y, L=vF.z, soot=vA.b;
    float scale=vC.x, lit=smoothstep(0.08,0.82,level);
    float lift=L*(0.14+0.86*level)*(1.0+0.12*puff);
    float stride=max(min(0.045/scale,0.07),(stop-enter)/uVolSteps);
    // Anchor the two hotter regions to the long axis of the wreck.
    float oil=smoothstep(0.55,1.0,soot);
    vec2 axis=vRot.x>vRot.y?vec2(1.0,0.0):vec2(0.0,1.0);
    float spread=smoothstep(0.3,4.3,vC.y);
    // Each layer wraps at its own integer texture period. The old 50 s
    // time reset jumped half a turn in the slow eddies of a long burn.
    vec3 phase=fract(uTime*vec3(0.225,0.540,1.098));
    vec3 ambient=uSkyColor*0.82+uSunColor*0.22;
    vec3 color=vec3(0.0);
    float trans=1.0, t=enter;
    for(int i=0;i<40;i++){
      if(t>=stop || trans<0.015 || float(i)>=uVolSteps) break;
      float ds=min(stride,stop-t), mid=t+ds*0.5;
      t+=ds;
      vec3 p=base+dir*mid;
      vec2 uv=(axes*p.xz)/vRot;
      float border=max(max(abs(uv.x),abs(uv.y)),p.y/vSize);
      if(border>=1.0) continue;
      float fade=1.0-smoothstep(0.62,1.0,border);
      // Slow billows carry faster sheets. All eddies and the pockets of
      // fuel are defined at the sample point, independent of camera yaw.
      float y=max(0.0,p.y), h=y/lift;
      vec2 q=(vR.xz+p.xz)*scale;
      float rise=scale*(0.6*log(1.0+1.25*y)+0.24*y);
      vec4 w=texture(uVol,vec3(q*0.24,rise*0.43-phase.x))-0.5;
      vec2 warp=(w.rb+0.29*w.ga)*(0.58+0.40*min(h,1.0));
      vec4 n=texture(uVol,vec3(q*0.54+warp,rise*0.71-phase.y+0.27*w.g));
      float eddy=n.r-0.5;
      float seam=n.g-0.32;
      if(uVolSteps>16.0){
        vec3 sub=vec3(q*1.14+warp*2.06,rise*1.28-phase.z);
        vec4 fine=texture(uVol,sub+0.19*n.brg);
        eddy+=0.42*(fine.b-0.5);
        seam+=0.55*(fine.g-0.32);
      }
      // Lateral entrainment leaves gaps, especially above the hot bed.
      // Compress to a few isolated tongues in the last stage.
      float radius=length(uv+0.13*w.rb);
      vec2 source=uv+0.36*w.rb;
      vec2 d0=source-axis*0.39;
      vec2 d1=source+axis*0.38;
      float feed=max(1.0-dot(d0,d0)*4.2,spread-dot(d1,d1)*4.5);
      float body=0.426+0.087*oil-0.715*radius-0.67*h+0.315*max(0.0,feed);
      body+=0.62*w.r+0.58*w.b+0.19*w.a;
      float heat=body+0.86*eddy-0.26*seam-0.24*(1.0-lit);
      float flame=smoothstep(0.005,0.23,heat);
      float gas=smoothstep(-0.13,0.46,body+0.56*h+0.32*n.a-0.21);
      float ash=gas*soot*smoothstep(0.02,0.52,h)*(1.0-flame);
      float extinction=flame*3.8+ash*4.4;
      if(extinction<0.002) continue;
      float alpha=1.0-exp(-extinction*ds*fade*scale);
      float core=clamp(0.124+1.43*heat+0.19*n.a-0.22*h-0.31*seam,0.0,1.0);
      float Tl=mix(1120.0,T,mix(0.12,1.0,lit)*core)+210.0*w.b;
      vec3 emission=fireEmit(Tl)*uFireGain*uFlameGain;
      emission.b*=1.0-0.72*smoothstep(2340.0,2770.0,Tl);
      vec3 dark=vec3(0.049,0.041,0.035)*ambient;
      vec3 scatter=dark+vec3(0.16,0.032,0.004)*level*(1.0-smoothstep(0.35,1.05,h));
      color+=trans*alpha*mix(scatter,emission,flame*3.8/extinction);
      trans*=1.0-alpha;
    }
    float k=vA.a*(1.0-fogK);
    gl_FragColor=vec4(mix(color,uFogColor*(1.0-trans),fogK)*k,(1.0-trans)*k);
    return;
  }
  // Airborne fragments of the blast. Sample the moving gas at the near cap
  // of each particle. Keep the pattern tied to the moving surface
  // as the front passes the eye.
  if(vC.w<0.0){
    float rad2=4.0*dot(vUv,vUv);
    if(rad2>=1.0) discard;
    float h=sqrt(1.0-rad2);
    float soft=softFade(vSize*(vC.w>-1.5?0.14:0.33));
    if(uOrtho<0.5) soft*=smoothstep(0.26,1.35,-vViewZ/vSize);
    if(soft<=0.0) discard;
    vec3 N=normalize(vR*vRot.x+vU*vRot.y+vF*h);
    // Perspective interpolation can leave even a constant varying a few
    // ulps off. Exact float equality produced stripes across nearby dust.
    int ash=int(0.5-vC.w);
    bool wave=ash==1, jet=ash==2, fuel=ash==4;
    vec3 q=N*0.29+vec3(2.3*seed,seed-0.10*vC.z,0.71*seed);
    vec4 n=texture(uVol,q);
    vec4 f=texture(uVol,q*2.8+0.27*n.brg);
    float mass=(1.0-rad2)+0.73*(n.a-0.5)+0.46*(f.r-0.5)-0.27*x;
    float alpha=h*smoothstep(0.02,0.75,mass)*soft*vA.a;
    float ndl=max(0.0,0.46+dot(N,uSunDir)*0.54+0.37*(n.r-0.5));
    vec3 col=vA.rgb*(mix(uGroundColor,uSkyColor,0.59)+uSunColor*ndl*ndl+fxLights(N,0.71));
    if(wave){
      // Break the front into wind-shredded crests. Most of the suspended
      // material falls out quickly, leaving the longer-lived centre clear.
      alpha*=smoothstep(0.10,0.77,f.a+0.7*(n.r-0.45))*1.82*(1.0-smoothstep(0.12,0.54,x));
      col*=0.78+0.76*f.r;
    } else if(fuel) {
      float flame=smoothstep(820.0,1690.0,T);
      col=col*0.63+fireEmit(min(2020.0,T*(0.68+0.38*n.a+0.21*f.b)))*uFireGain*flame;
      alpha*=0.21;
    } else if(!jet){
      alpha*=ash==5?0.68:0.29;
    }
    gl_FragColor=vec4(mix(col,uFogColor,fogK)*alpha,alpha);
    return;
  }
  // SMOKE / FIRE puffs
  vec2 ruv=vec2(vRot.x*vUv.x-vRot.y*vUv.y, vRot.y*vUv.x+vRot.x*vUv.y);
  ruv=clamp(ruv,-0.49,0.49);
  float cell=floor(fract(seed*7.13)*8.0)+(vC.x>0.5?8.0:0.0);
  bool plumeW = mode==0 && vC.w>1.5; // a fire's plume (blaze.js plume())
  if(plumeW) cell=floor(fract(seed*7.13)*8.0); // (its bodies are the billow cells: cauliflower relief, each wisp its own)
  vec2 cxy=vec2(mod(cell,4.0),floor(cell/4.0));
  vec4 tx=texture2D(uPuff,(cxy+ruv+0.5)/4.0,plumeW ? 0.9 : 0.0);
  float dt=texture2D(uDetail, vUv*0.55+vec2(seed*3.1,seed*7.7)+vec2(0.0,-uTime*0.03)).r;
  float dt2=texture2D(uDetail, vUv*1.3+vec2(seed*5.3,seed*1.7)+vec2(uTime*0.02,0.0)).g;
  float ero = (mode==1 ? mix(0.05,0.5,x) : mix(0.05,0.45,x)) + vC.y*(0.2+0.5*x);
  float cov = tx.a*(vC.x>0.5 ? (vC.w>0.5 && mode==0 ? 1.3 : 1.7) : 1.0); // ambient wisps: softer edges (no hard rims that pop as they drift)
  // a fire's plume: soft bodies with no opaque core — a smooth bump (no plateau, no rim) carved by the billow cell's
  // relief (medium billows) and by fine wisps of detail noise scrolling along the wisp's flow axis (vUv.y runs along its
  // velocity), so overlapping wisps blend into one textured body instead of reading as stamped discs; all of it moves
  // with the smoke and none of it turns
  float r2=min(dot(vUv,vUv)*4.0,1.0), bump=(1.0-r2)*sqrt(1.0-r2);
  // ambient wisps: softer, less grainy body (fine detail reads as dirt from the game camera), torn only as they age
  float dens=vC.w>0.5 && mode==0 ? smoothstep(ero,1.0,cov*(0.78+(0.22+0.3*x)*dt+0.1*dt2)) : smoothstep(ero,1.0,cov*(0.62+0.5*dt+0.25*dt2));
  float fw=0.5;
  if(plumeW){
    fw=texture2D(uDetail, vUv*vec2(1.8,1.25)+vec2(seed*3.7,seed*5.1)+vec2(0.0,-uTime*0.09)).b;
    dens=min(pow(bump,0.7)*smoothstep(0.1,0.8,tx.a*(0.7+0.6*dt)+0.15*(fw-0.5))*1.3,1.0);
  }
  float alpha=dens*vA.a;
  if(plumeW) alpha=min(alpha,0.9); // (a plume wisp never quite opaque: no near-black core where knots pile up)
  alpha*=softFade(uSoftK*vSize);
  if(alpha<0.002) discard;
  vec2 nxy=tx.rg*2.0-1.0; nxy=vec2(vRot.x*nxy.x+vRot.y*nxy.y, -vRot.y*nxy.x+vRot.x*nxy.y);
  if(plumeW){ nxy*=2.6; float nl=length(nxy); if(nl>0.92) nxy*=0.92/nl; } // (a plume's billows in relief)
  vec3 N=normalize(nxy.x*vR+nxy.y*vU+sqrt(max(1.0-dot(nxy,nxy),0.0))*vF + (dt-0.5)*0.4*vU);
  float ndl=dot(N,uSunDir);
  float diff=pow(clamp(ndl*0.5+0.5,0.0,1.0),2.2);
  float selfSh=mix(1.0,0.35,tx.b*vA.a);
  vec3 amb=mix(uGroundColor,uSkyColor,N.y*0.5+0.5);
  vec3 fl=fxLights(N,0.65);
  float Tl=300.0+(T-300.0)*(0.42+0.58*tx.b)*(0.7+0.6*dt);
  vec3 alb=mix(vA.rgb, vec3(0.13,0.12,0.11), mode==0 ? x*0.3 : x*0.2);
  // (a fire's plume: dark and a little warmer — browner — fresh off the fire, greying, lightening and cooling as it climbs)
  if(plumeW) alb=mix(vA.rgb*mix(vec3(1.18,1.0,0.82),vec3(1.0),smoothstep(0.0,0.3,x)), vec3(0.2,0.205,0.225), smoothstep(0.04,0.75,x)*0.6);
  // burning gas is optically thick soot: suppress the sky/snow-lit grey where it glows so the flame
  // colour is not washed towards salmon; it reappears as the puff cools into smoke
  // (the flash light sitting inside the fireball would otherwise light that soot peach-white too)
  float hot = mode==1 ? smoothstep(800.0,1600.0,Tl) : 0.0;
  alb*=mix(1.0,0.3,hot);
  vec3 col=alb*(uSunColor*diff*selfSh+amb+fl*(1.0-0.9*hot));
  if(mode==0 && vC.w>0.5){
    // AMBIENT wood smoke (chimneys, smoulder): fine particles → strong forward scattering. Thin edges glow warm on the
    // sun side when the view looks towards the sun (Henyey-Greenstein g=0.55), the optically thick core stays darker
    // and the underside takes the darker ground bounce; fresh smoke near the stack is denser/greyer, old smoke bluer.
    // Smooth shading only: a wisp is a few dozen pixels on screen, so the atlas normal / thickness detail turns into
    // per-pixel grain that boils as the wisps drift (reads as dirt, not smoke) → a soft dome normal, density self-shadow.
    vec2 q=vUv*2.0; vec3 Nd=normalize(q.x*vR+q.y*vU+sqrt(max(1.0-dot(q,q),0.0))*vF);
    vec3 Na=normalize(mix(Nd,N,0.15)); float ndA=dot(Na,uSunDir);
    float mu=dot(-uSunDir,normalize(vF));
    float g=0.55, hg=(1.0-g*g)/pow(max(1.0+g*g-2.0*g*mu,1e-3),1.5)*0.25;
    float thin=1.0-smoothstep(0.25,0.9,dens);
    float sh=mix(1.0,0.6,smoothstep(0.2,0.85,dens)*vA.a);         // optically thick core: self-shadowed, darker
    float wrapD=clamp(ndA*0.6+0.4,0.0,1.0);                        // soft wrap: a plume is lit through its body
    if(plumeW){
      // a fire's plume is big enough on screen (20–170 px a wisp) for its billows' relief to read (the user: "The smoke
      // feel monochromatic add more nuanced texture"): lit tops and shadowed undersides (the billow normal half and half
      // with the wisp's dome), the sun side lighter and warmer, the core darker (self-shadow by density), thin edges
      // lighter and translucent (sky light through them, forward scatter); near the fire the underside takes the
      // flames' light — the fire's own light, flickering with it and fading over a few metres — warm orange-brown.
      // (it takes the fire light already summed above: its many overlapping wisps run one light loop per pixel)
      vec3 Np=normalize(mix(Nd,N,0.55)); float ndP=dot(Np,uSunDir), lit=clamp(ndP*0.7+0.3,0.0,1.0);
      // (the self-shadow of a dense body darkens its side away from the sun — near-black — not the side the sun is on)
      float core=smoothstep(0.35,0.95,dens)*vA.a*(1.0-0.75*lit), under=clamp(0.35-0.8*Np.y,0.0,1.0)*(1.0-x)*(1.0-x);
      col=alb*(uSunColor*(lit*mix(1.0,0.4,core)*1.25+hg*thin*1.1)
              +mix(uGroundColor,uSkyColor,Np.y*0.5+0.5)*mix(0.5,1.15,Np.y*0.5+0.5)*mix(1.0,0.55,core)+fl*(1.0+2.4*under))
         +alb*uSkyColor*thin*0.4
         // (the first metres over the flames glow with their light, whatever the soot's albedo — warm orange, flickering
         // with the fire's own light, gone a few metres up)
         +fl*(0.035*under+0.05*(1.0-smoothstep(0.0,0.2,x)));
      col*=mix(vec3(1.0),vec3(0.93,0.97,1.07),smoothstep(0.2,0.9,x));
    } else {
      col=alb*(uSunColor*(wrapD*sh*0.9+hg*thin*0.8)+mix(uGroundColor,uSkyColor,Na.y*0.5+0.5)*mix(0.6,1.1,Na.y*0.5+0.5)*sh+fxLights(Na,0.65));
      col*=mix(vec3(1.0),vec3(0.94,0.98,1.06),x);
    }
  }
  col=mix(col,uFogColor,fogK);
  // cooling fire only glows in the dense interior of a puff (red pockets inside soot); thin fringes over
  // snow would otherwise tint pink. Hot puffs glow through their whole body.
  float cool1 = 1.0-smoothstep(1300.0,2100.0,T);
  float emA = mode==1 ? pow(dens,mix(0.8,2.6,cool1))*mix(smoothstep(0.0,0.2,vA.a),vA.a,cool1) : dens*vA.a;
  vec3 em=fireEmit(Tl)*uFireGain*emA*(1.0-fogK);
  gl_FragColor=vec4(col*alpha+em, alpha);
}`;

export const HOT_VERT = /* glsl */ `
precision highp float;
${FETCH}
uniform float uPxWorld, uOrtho, uNear;
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying float vViewZ; varying float vLen;
varying vec4 vTrace; varying vec2 vTwist;
float metresPerPixel(float z){ return uPxWorld*(uOrtho>0.5?1.0:max(0.01,-z)); }
// Extrude the actual muzzle-to-hit segment perpendicular to its projection. Carry metres across
// and along it with perspective-correct interpolation, including when one end is behind the eye.
void traceVertex(vec3 start, vec3 delta, vec2 times, float age, float seed, float streak, float power){
  vec3 a=(viewMatrix*vec4(start,1.0)).xyz, d=mat3(viewMatrix)*delta;
  float k=position.y+0.5;
  if(uOrtho<0.5 && a.z+d.z*k > -uNear){
    if(min(a.z,a.z+d.z)>=-uNear){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
    k=(-uNear-a.z)/d.z;
  }
  vec3 p=a+k*d;
  vec2 axis=uOrtho>0.5 ? d.xy : d.xy*(-a.z)+a.xy*d.z;
  vec2 n=vec2(-axis.y,axis.x)/max(length(axis),1e-6);
  float pixel=metresPerPixel(p.z);
  float across=position.x*2.0*(0.11+0.32*min(age,1.0)+pixel*4.0);
  p.xy+=n*across;
  gl_Position=projectionMatrix*vec4(p,1.0);
  vViewZ=p.z; vLen=length(d);
  vUv=vec2(across,k*vLen);
  vA=vec4(pixel,times.y,streak,power);
  vB=vec4(age,times.x,3.0,seed);
  // Project rotating eddies in a fixed shot frame rather than the camera frame.
  vec3 front=normalize(delta);
  vec3 side=normalize(cross(front,abs(front.y)<0.98?vec3(0,1,0):vec3(1,0,0)));
  vec3 normal=vec3(n,0.0)*mat3(viewMatrix);
  vTwist=vec2(dot(normal,side),dot(normal,cross(front,side)));
  vTrace=vec4(start+k*delta, dot(n,(mat3(viewMatrix)*uWind).xy));
}
void main(){
  camAxes();
  int i=int(pidx+0.5);
  vec4 d0=fetchD(i,0), d1=fetchD(i,1), d2=fetchD(i,2), d3=fetchD(i,3), d4=fetchD(i,4), d5=fetchD(i,5), d6=fetchD(i,6);
  float age=max(uTime-d0.w,0.0), life=d1.w, x=clamp(age/life,0.0,1.0);
  int mode=int(d5.x+0.5); float seed=d5.y;
  if(mode==3){ traceVertex(d0.xyz,d1.xyz,d2.xy,age,seed,d5.z,d3.a); return; }
  vTrace=vec4(0.0); vTwist=vec2(0.0);
  float k=max(d2.z,1e-3), e=exp(-k*age), f1=(1.0-e)/k, f2=(age-f1)/k;
  vec3 acc=vec3(k*uWind.x*d5.w, d2.w, k*uWind.z*d5.w);
  vec3 pos=d0.xyz+d1.xyz*f1+acc*f2;
  vec3 vel=d1.xyz*e+acc*f1;
  if(d4.z>0.0) pos+=d4.z*vec3(sin(uTime*3.1+seed*40.0),0.5*sin(uTime*2.3+seed*17.0),cos(uTime*2.7+seed*29.0))*0.3*(1.0-exp(-age));
  float size=mix(d2.x,d2.y,x);
  float T = 300.0+(d4.x-300.0)*exp(-age/max(d4.y,1e-3));
  float pixel=metresPerPixel((viewMatrix*vec4(pos,1.0)).z);
  vec2 c=position.xy; vec3 wp; float minW=d6.x*pixel; // d6.x = min width in pixels
  if(mode==1){ // flash glow (billboard)
    float s=max(size,minW); wp=pos+(R_*c.x+U_*c.y)*s; vLen=s;
  } else {
    vec3 dir = mode==2 ? d1.xyz : vel;
    if(mode==0) pos.y=max(pos.y,0.03);
    vec2 sv=vec2(dot(dir,R_),dot(dir,U_)); float sl=length(sv); vec2 ax= sl>1e-4 ? sv/sl : vec2(1.0,0.0);
    float w=max(size,minW), len;
    if(mode==2) len=max(size*d5.z*sl, d6.y*pixel); // muzzle petal foreshortened along the barrel
    else len=max(size+sl*d5.z, w*2.0);              // spark: motion streak
    float along = mode==0 ? c.y : c.y+0.5;
    vec2 off=ax*along*len+vec2(-ax.y,ax.x)*c.x*w;
    wp=pos+R_*off.x+U_*off.y; vLen=len/max(w,1e-4);
  }
  vUv=c; vA=vec4(d3.rgb, d3.a); vB=vec4(T,x,float(mode),seed);
  vec4 mv=viewMatrix*vec4(wp,1.0); vViewZ=mv.z;
  gl_Position=projectionMatrix*mv;
}`;

export const HOT_FRAG = /* glsl */ `
precision highp float;
uniform float uFireGain;
uniform vec3 uSunColor, uSkyColor;
uniform vec4 uLightPos[6]; uniform vec3 uLightCol[6];
${DEPTH}
${FOG}
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying float vViewZ; varying float vLen;
varying vec4 vTrace; varying vec2 vTwist;
${BLACKBODY}
float bell(float r){ return exp(-r*r); }
// Measure age from the nose crossing this exact section of the flight.
// Near the round two thin rims of moisture peel away from the pressure core.
// Broaden only the older parcel, in world metres, without moving the shot.
vec4 traceColor(float visibility){
  float s=vUv.y, pixel=vA.x, since=vB.x-vB.y*s/vLen;
  float t=clamp(since/vA.y,0.0,1.0);
  float span=clamp(fwidth(s),0.0002,2.0);
  float behind=since*vLen/vB.y;
  float mask=visibility*smoothstep(-0.5*span,0.5*span,behind)*vA.w;
  float phase=s+vB.w*35.0;
  float curl=sin(phase*2.7-4.5*t)+0.55*sin(phase*6.4+5.0*t)*(1.0-smoothstep(0.12,0.7,span));
  float drift=clamp(vTrace.w*0.054,-0.16,0.16);
  float u=clamp(behind,0.0,1.0);
  // At wide angles the two sides resolve into one antialiased strand.
  // Suppress individual eddies before a camera can undersample them.
  float detail=(1.0-smoothstep(0.018,0.16,span))*(1.0-smoothstep(0.002,0.011,pixel));
  float mixIn=smoothstep(0.028,0.19,u);
  float spiral=phase*33.0-5.0*t+1.7*curl;
  vec2 rolls=vec2(cos(spiral),sin(spiral));
  float pull=dot(rolls,vTwist);
  float y=vUv.x-t*(t*drift+0.047*curl);
  y-=detail*mixIn*(0.0013+0.0019*u)*pull;
  float radius=(0.0018+0.0048*sqrt(u)+0.016*t)*(1.0+0.12*detail*pull);
  float width=0.0016+0.0025*u+0.025*t+0.74*pixel;
  float sep=radius*detail*(1.0-smoothstep(0.045,0.45,t));
  float body=bell(y/width);
  float rim=bell((abs(y)-sep)/width);
  float lace=0.5+0.5*dot(rolls,vec2(vTwist.y,-vTwist.x));
  float shape=mix(body,0.32*body+0.68*rim,detail);
  float fringe=bell((y+(curl+0.75)*width*1.4)/(width*1.8));
  float density=0.78+0.15*sin(phase*1.15+3.2*t)+0.17*curl;
  float thin=(1.0-smoothstep(0.0,1.0,t)) * (1.0-0.68*detail*smoothstep(0.0,0.14,t));
  float alpha=mask*thin*density*(0.40*shape+0.10*fringe)*smoothstep(0.0,0.40+1.7*t,s);
  alpha*=mix(1.0,mixIn*(0.38+0.35*lace),detail);
  // Let the last eddies dissipate before the impact point.
  alpha*=smoothstep(0.0,0.40+t*0.54,vLen-s);
  vec3 light=vec3(0.16,0.19,0.24)+uSkyColor*0.8+uSunColor*0.63;
  for(int i=0;i<6;i++){
    vec3 d=(uLightPos[i].xyz-vTrace.xyz)/uLightPos[i].w;
    light+=uLightCol[i]*3.0/(1.0+dot(d,d));
  }
  // In close pursuit, show the jacket ahead of the vapour. At game scale
  // retain a luminous glint so a fast pistol shot still reads at 30 Hz.
  float r=vUv.x/(0.0035+0.88*pixel);
  float tip=min(0.4,0.5*vA.z);
  float head=mask*bell((behind-tip)/vA.z)*smoothstep(0.0,1.2*tip,behind)*(bell(r)+0.16*bell(r*0.4));
  head*=1.0-0.88*detail;
  return vec4(light*alpha+vec3(4.2,1.82,0.49)*head,alpha);
}
void main(){
  // manual depth test against the opaque scene (the hot pass draws after the composite)
  float gap=vViewZ-sceneViewZ(gl_FragCoord.xy/uRes);
  int mode=int(vB.z+0.5); float x=vB.y, seed=vB.w, T=vB.x;
  float fade=1.0-fogF(-vViewZ);
  if(mode==3){
    float lens=uOrtho>0.5 ? 0.72 : smoothstep(0.12,0.5,-vViewZ);
    gl_FragColor=traceColor(fade*lens*smoothstep(0.0,0.10,gap)); return;
  }
  if(gap < -0.15) discard;
  vec3 em;
  if(mode==1){ // flash glow: albedo = HDR colour
    float r2=dot(vUv,vUv)*4.0; float g=(exp(-r2*7.0)+0.18*exp(-r2*2.2))*(1.0-smoothstep(0.6,1.0,r2));
    em=vA.rgb*g*pow(1.0-x,1.5)*vA.a;
  } else if(mode==2){ // muzzle petal: hot white core at the muzzle, orange tip, ragged edge
    float u=vUv.y+0.5, v=abs(vUv.x)*2.0;
    float r=sin(28.0*u+seed*43.0)*sin(10.0*v+seed*26.0+x*4.0);
    float w=(0.30+0.48*sin(3.14159*pow(u,0.63)))*(1.0+0.22*r);
    float core=bell(1.9*v/w)*smoothstep(0.0,0.04,u)*(1.0-smoothstep(0.12,1.0,u+0.085*r));
    vec3 c0=vec3(9.0,5.6,2.0), c1=vec3(2.5,0.6,0.06);
    em=mix(c0,c1,pow(u,0.42))*core*vA.a*(1.0-x);
  } else { // spark / ember: hot capsule
    float v=abs(vUv.x)*2.0, u=vUv.y+0.5;
    float g=(1.0-smoothstep(0.0,0.55+0.45*u,v))*smoothstep(0.0,0.82,u)*(1.0-smoothstep(0.85,1.0,u));
    em=blackbody(T)*bbRadiance(T)*uFireGain*(0.8+seed*0.9)*g*vA.a*(1.0-smoothstep(0.64,1.0,x));
  }
  em*=fade;
  if(dot(em,vec3(1.0))<1e-4) discard;
  gl_FragColor=vec4(em,0.0);
}`;
