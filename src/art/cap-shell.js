// Close substitutes for the paired paper-thin bill sheets and the Mk III's
// open steel rim. Keep the tactical dimensions and bind to the original Head.
import * as THREE from 'three';

const { PI, cos, sin, abs } = Math;

export function capShell(cap,eyeY,type,steps=80) {
  const helmet = type === 'mk3', field = type === 'camo_cap';
  if (!helmet && !field && type !== 'flat_cap') return null;
  const head = cap.skeleton.bones.findIndex(b=>b.name==='Head');
  if (head<0) return null;
  const pos=[], color=[], index=[];
  const tint = new THREE.Color(helmet ? 0x475437 : field ? 0x806746 : 0x674635);
  function vertex(x,y,z,ao) {
    pos.push(x*.001,eyeY+y*.001,z*.001);
    color.push(tint.r*ao,tint.g*ao,tint.b*ao);
  }
  const profile = helmet ? [
    // Width, depth, height above eyes, pitch, occlusion.
    [57,69,11,1,.08],[68,87,7,1,.11],[77,99,7,1,.16],[81,101,8,1,.19],
    [84,104,12,1,.14],[104,115,9,1,.25],[113,123,4,1,.48],[127,138,-6,1,.62],
    [131,142,-10,1,.49],[133,144,-10,1,.66],[135,146,-8,1,1.14],
    [135,146,-6,1,1.2],[134,145,-4,1,1.15],[131,142,-4,1,.9],
    [125,137,2,1,1],[116,130,9,1,1],[110,125,17,.98,.88],[107,123,24,.94,.92],
    [106,122,31,.91,1],[104,119,44,.8,1],[101,114,59,.71,1],[97,109,73,.62,1],
    [91,102,87,.51,1],[84,95,98,.42,1],[75,86,108,.36,1],[65,74,117,.30,1],
    [53,61,125,.21,1],[40,47,131,.15,1],[26,31,135,.1,1],[13,15,137,.05,1],[0,0,138,0,1],
  ] : [
    [57,69,14,1,.18],[70,92,14,1,.41],[80,109,10,1,.56],[85,114,10,1,.88],
    [88,117,12,1,1],[89,118,18,1,.89],[90,118,29,1,.95],[91,120,31,.97,.74],
    [92,121,32,.97,1],[96,123,34,.94,.91],[100,125,40,.89,.98],
    [101,126,52,.69,1],[101,125,65,.44,1],[100,123,78,.2,1],
    [99,120,92,-.07,1],[98,117,103,-.35,1],[94,113,114,-.55,1],
    [90,109,122,-.77,1],[84,104,128,-.93,1],[77,98,131,-1,.82],
    [72,95,133,-1,1],[67,89,134,-1,1],[60,78,135,-1,1],
    [50,63,136,-1,1],[38,48,136,-.8,1],[22,30,137,-.55,1],[0,0,138,0,1],
  ];
  for (let i=0; i<profile.length; i++) {
    const [rx,rz,h,tilt,value]=profile[i], top=!rx;
    for (let j=0; j<(top?1:steps); j++) {
      const t=j*PI*2/steps, c=cos(t), s=sin(t);
      const wave = (helmet ? .4 : 1.65)*Math.min(rx/56,1)*(sin(6*t+h*.014)+.62*cos(9*t-h*.017));
      const peak = !helmet && !field ? Math.max(0,c)*Math.max(0,1-abs(h-53)/65) : 0;
      const back = helmet ? -9*Math.max(0,-c) : -5*Math.max(0,-c);
      const crown = helmet ? 0 : Math.max(0,h-61)*(field?.14:.23);
      const x=(rx+wave)*s, z=54+(rz+wave)*c+26*peak;
      let y=h+(c*(helmet?27:18)+back)*tilt+.66*wave-8*peak-crown;
      // Keep the flat cap low at the band and peak, but let its centre
      // drape over the scalp and 7 mm crop. Soften the join over 10 mm.
      if (type==='flat_cap' && h>91) {
        const rest=140-.003*(z-35)**2-.0053*x*x+.28*wave;
        const rise=Math.max(0,rest-y)+Math.max(0,10-abs(rest-y))**2/40;
        y+=rise*THREE.MathUtils.smoothstep(h,91,122);
      }
      vertex(x,y,z,value);
      if (!top) {
        const a=i*steps+j, b=i*steps+(j+1)%steps;
        if (i===profile.length-2) index.push(a,b,(i+1)*steps);
        else index.push(a,b,a+steps,a+steps,b,b+steps);
      }
    }
  }
  if (!helmet) {
    // A solid bent visor with a rolled front hem and curved side sections.
    const first = pos.length/3, sections = steps/2;
    const rim = [[0,2,.67],[.7,2.7,1],[.94,2.6,.87],[.986,2.4,1],
      [1,1.3,1.06],[1,0,.93],[.993,-1.3,.84],[.973,-2,.54],[.7,-2,.65],[0,-2,.63]];
    const n = rim.length;
    for (let i=0; i<=sections; i++) {
      const a=(i/sections-.5)*PI, x=sin(a), w=cos(a);
      for (let j=0; j<n; j++) {
        const [r,bend,ao]=rim[j];
        const y=42-23*x*x-(field?12:9)*r*w;
        const z=76+83*w+(field?75:54)*w*r;
        vertex(x*(82+12*w*r),y+bend*w,z,ao);
        if (i<sections) {
          const u=first+i*n+j, v=first+i*n+(j+1)%n;
          index.push(u,v,u+n,v,v+n,u+n);
        }
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  const joints=new Uint16Array(pos.length/3*4), weights=new Uint8Array(joints.length);
  for (let i=0; i<joints.length; i+=4) {
    joints[i]=head;
    weights[i]=1;
  }
  g.setAttribute('skinIndex',new THREE.BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  g.computeVertexNormals();
  return g;
}
