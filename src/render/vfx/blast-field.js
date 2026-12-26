// Volume in units of the current outer radius. Both views integrate the same field.
// uVol is the periodic 64³ texture already used for the sustained fires.
export const BLAST_FIELD = /* glsl */ `
// Shear the hot centre upwards past the cooler outside. The pattern expands and
// curls with the gas. No screen UVs, spinning planes or moving sample jitter.
vec3 cloudField(vec3 p, vec3 phase, float roll) {
  float r2=dot(p.xz,p.xz);
  vec3 q=p;
  q.y+=r2*roll;
  q.xz*=1.0+roll*(0.24-p.y)*0.47;
  vec4 large=texture(uVol,q*0.42+phase);
  vec3 w=large.rgb-vec3(0.5,0.24,0.5);
  vec4 n=texture(uVol,q*0.92+phase+w*0.21);
  vec4 f=texture(uVol,q*2.45-w*0.14+phase+n.brg*0.055);
  vec3 b=p+0.20*w;
  b.xz*=1.0+0.48*max(-p.y,0.0);
  float mass=0.537-length(b);
  mass+=0.60*(large.a-0.48)+0.34*(n.a-0.5)+0.17*(f.a-0.5);
  mass+=0.26*w.b+0.14*(n.r-0.5)+0.085*(f.r-0.5);
  mass-=smoothstep(0.84,1.0,length(p));
  return vec3(mass,w.x+0.82*(n.b-0.5)+0.64*(f.b-0.5),n.g+0.5*f.g);
}
vec4 burst() {
  vec3 rd=uOrtho>0.5 ? -vF : normalize(vWorld-cameraPosition);
  vec3 ro=(vWorld-vR)/vSize;
  float mid=-dot(ro,rd);
  vec3 centre=ro+rd*mid;
  float chord=1.0-dot(centre,centre);
  if(chord<=0.0) discard;
  float zScale=1.0/(dot(rd,vF)*vSize);
  float opaque=(sceneViewZ(gl_FragCoord.xy/uRes)-vViewZ)*zScale;
  float entry=max(mid-sqrt(chord),(-uNear-vViewZ)*zScale);
  float exitT=min(mid+sqrt(chord),opaque);
  if(exitT<=entry) discard;
  float age=vC.z, heat=age/vB.x, seed=vB.w, x=vB.y;
  float roll=1.1*(1.0-exp(-age*1.5));
  float rise=0.12*log(1.0+age*6.0)+age*0.058;
  vec3 phase=vec3(0.6*seed,1.25*seed-rise,1.8*seed);
  float fade=vA.a*(1.0-smoothstep(0.19,1.0,x));
  float pixels=vSize/(uPxWorld*(uOrtho>0.5?1.0:-vViewZ));
  float detail=smoothstep(13.0,112.0,pixels);
  // Light scatters further into pale mineral dust than oily black smoke.
  float dust=smoothstep(0.4,0.8,vC.x);
  // Keep the sample lattice continuous in front of depth edges. A roof
  // behind the cloud can shorten the last interval, never move earlier ones.
  float stepT=(mid+sqrt(chord)-entry)/uVolSteps;
  float tr=1.0;
  vec3 rgb=vec3(0.0);
  for(int i=0;i<40;i++){
    if(float(i)>=uVolSteps||tr<0.017) break;
    float start=entry+float(i)*stepT;
    if(start>=exitT) break;
    float span=min(stepT,exitT-start);
    float t=start+0.5*span;
    vec3 p=ro+rd*t;
    vec3 field=cloudField(p,phase,roll);
    if(field.x < -0.08) continue;
    // Fine turbulent detail on the surface, filtered out when subpixel.
    vec4 eddy=mix(vec4(0.5),texture(uVol,p*5.8+phase*3.7+field.z*0.19),detail);
    float wrinkle=(eddy.r-0.5)*0.122+(eddy.a-0.5)*0.108;
    float density=smoothstep(-0.039,0.053,field.x+wrinkle-0.24*x*x);
    if(density<0.001) continue;
    float alpha=1.0-exp(-density*span*fade*27.0);
    // Short and long solar paths separate creases from the deep core shadow.
    float nearD=cloudField(p+uSunDir*0.048,phase,roll).x;
    float farD=cloudField(p+uSunDir*0.26,phase,roll).x;
    float exposure=exp(-9.3*max(0.0,nearD+0.018)-10.6*max(0.0,farD+0.038));
    float relief=clamp(0.53+6.8*(field.x+wrinkle-nearD),0.06,1.0);
    vec3 ambient=mix(uGroundColor,uSkyColor,clamp(0.49+0.61*p.y,0.0,1.0));
    vec3 soot=vA.rgb*(ambient*(0.034+0.31*dust+0.37*exposure)
                     +uSunColor*((2.31-0.96*dust)*relief*exposure));
    // Unburned pockets briefly show between dark, sunlit folds. The centre
    // is hotter for longer. The soot picks up orange light from below.
    float fuel=0.67-0.56*length(p)+1.12*field.y+0.52*field.x-0.16*field.z+0.4*(eddy.b-0.5);
    float hot=smoothstep(-0.08,0.56,fuel-heat*0.86);
    // Wide-gamut emission in the same working space as the fireEmit ramp.
    vec3 fire=vec3(1.0,0.014+0.138*hot*hot*hot,-0.128)*hot*hot*5.1;
    vec3 glow=vec3(0.53,0.064,0.002)*exp(-heat*4.5)*max(0.0,1.2-p.y+field.y);
    rgb+=tr*alpha*(soot+fire+glow);
    tr*=1.0-alpha;
  }
  float fog=fogF(-vViewZ);
  return vec4(mix(rgb,uFogColor*(1.0-tr),fog),1.0-tr);
}`;
