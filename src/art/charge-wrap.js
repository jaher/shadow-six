// The close hand prop is a static draw. Keep the world actor's sockets,
// shape envelope and materials separate from the timer used on the map.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHARGE_SIZE } from './demolition-charge.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { softBox } from './surface.js';

const {abs, sin, cos, PI, max, min} = Math;
let cloth;
function finish() {
  if (cloth) return cloth;
  cloth = new THREE.MeshStandardMaterial({name:'Bound canvas and hardware',vertexColors:true});
  cloth.userData.shared=true;
  cloth.customProgramCacheKey=()=>'charge-weave';
  cloth.onBeforeCompile=sh=>{
    sh.uniforms.fibreMap={value:fibreMap()};
    const attrs='varying vec3 parcelPos, parcelNormal; varying vec2 trim;\n';
    sh.vertexShader=attrs+'attribute vec2 finish;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      parcelPos=position;
      parcelNormal=normal;
      trim=finish;`);
    sh.fragmentShader=attrs+fibreShader+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 p=parcelPos*1000.;
      vec3 w=projectionWeight(parcelNormal);
      vec4 twill=triplanarFibre(parcelPos*17.,w);
      // Eight texels per warp at 17 repeats per metre. Let the irregular
      // nap take over when a warp or weft crosses the pixel limit.
      vec3 pitch=fwidth(parcelPos*544.)*(vec3(1.)-w);
      float fade=smoothstep(.38,.82,max(max(pitch.x,pitch.y),pitch.z));
      twill.g=mix(twill.g,.47+.34*(twill.r-.5)+.25*(twill.b-.5),fade);
      float dirt=triplanarFibre(parcelPos*3.8,w).b;
      float fabric=1.-step(0.,trim.x), tape=1.-step(-1.5,trim.x);
      // Double-turned hems and a narrower row of stitches on each strap.
      float edge=min(abs(abs(p.y-22.5)-16.),abs(abs(p.y-65.)-14.));
      float web=abs(abs(p.x)-75.);
      float along=dot(w,vec3(p.z,p.x,p.x));
      float d=mix(edge,abs(web-4.),tape);
      float line=(1.-smoothstep(.18,1.5,d))*(1.-w.y*(1.-tape))*fabric;
      float path=mix(along,mix(p.y,p.z,w.y),tape);
      float stitch=line*smoothstep(-.45,.12,cos(1.32*path));
      float mark=smoothstep(.10,.55,twill.a);
      float worn=.35-.35*smoothstep(.04,.41,dirt);
      float dry=.51+.98*dirt+.61*(twill.g-.47)-worn;
      float pressure=1.-.33*(1.-tape)*(1.-smoothstep(4.,14.,web));
      diffuseColor.rgb*=mix(.88+.25*twill.b,max(.17,dry*pressure-.37*line+.72*stitch),fabric);
      diffuseColor.rgb+=vec3(.17,.14,.10)*mark*(1.-fabric);
      metalnessFactor=clamp(trim.x+.19*mark,0.,1.);
      roughnessFactor=clamp(trim.y+.22*(twill.b-.5)-.11*mark,.2,.96);
      normal=bumped(normal,-vViewPosition,mix(.00009*(twill.b-mark),
         .00047*twill.g+.00036*dirt+.00047*(stitch-line*.75),fabric));`);
  };
  return cloth;
}

// Rounded corners with extra subdivisions across the broad faces. Keep
// the underside flat where the actual fingertips support the load.
function parcel(length,height,depth,y,tie) {
  const nx=tie ? 6:22,ny=tie ? 10:8,nz=tie ? 10:14;
  const g=new THREE.BoxGeometry(2,2,2,nx,ny,nz);
  const {position:p,normal:n}=g.attributes;
  const radius=tie ? [1.5,5.8,5.8] : [4.6,4.6,4.6];
  const width=[length,height,depth], inner=[nx,ny,nz].map(k=>1-4/k);
  const point=new THREE.Vector3(), delta=new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i);
    for(let k=0;k<3;k++) {
      const t=point.getComponent(k),s=inner[k];
      delta.setComponent(k,Math.sign(t)*max(0,abs(t)-s)/(1-s));
      point.setComponent(k,THREE.MathUtils.clamp(t/s,-1,1)*(width[k]*.5-radius[k]));
    }
    delta.normalize();
    for(let k=0;k<3;k++){
      const component=delta.getComponent(k);
      point.setComponent(k,point.getComponent(k)+component*radius[k]);
      delta.setComponent(k,component/radius[k]);
    }
    delta.normalize();
    point.y+=y;
    const {x,z}=point;
    if(tie){
      // Follow the narrower second wrapping up to its folded shoulder.
      const inboard=THREE.MathUtils.smoothstep(point.y,38,78);
      point.z-=Math.sign(z)*inboard*min(4,abs(z));
    } else if(point.y>6){
      const span=abs(abs(x)-75);
      const folds=sin(.19*x+.32*z+point.y*.49)+.5*cos(.25*x-.5*z+point.y*.28);
      const tension=max(0,1-span/25);
      const gather=.21*folds*(1+tension)+.42*tension;
      point.addScaledVector(delta,-max(0,gather));
    }
    p.setXYZ(i,point.x,point.y,point.z);
    n.setXYZ(i,delta.x,delta.y,delta.z);
  }
  return g;
}

const steel=0xbab7a7, brass=0xc89e55, ink=0x272722;
const cylinder=(r,h,x,y,z,n=24)=>new THREE.CylinderGeometry(r,r,h,n).translate(x,y,z);
const ring=(r,w,x,y,z)=>new THREE.TorusGeometry(r,w,6,42).rotateX(-PI/2).translate(x,y,z);
const plate=(x,y,z,w,h,d,r)=>softBox(w,h,d,r,0,1).translate(x,y,z);
function scaleMarks(add,cx,y,cz,r,number,sweep) {
  for(let i=0;i<number;i++) {
    const angle=i*sweep/(sweep===2*PI ? number:number-1);
    const major=number!==60 || i%5===0;
    const length=major?5:2.6;
    const bar=new THREE.BoxGeometry(major?1.6:.86,.36,length)
      .translate(0,0,r-length/2).rotateY(angle).translate(cx,y,cz);
    add(bar,number===60?ink:0xe3d4ac);
  }
}

function dial(add){
  const x=-50,z=-5;
  add(cylinder(48,2.25,x,84.75,z,40),0x483c27,0,.81);
  add(cylinder(47.5,20,x,95,z,48),0x99723d,.78,.43);
  for(const y of [88,102])add(ring(47.3,1.65,x,y,z),brass,.86,.33);
  add(ring(41.5,2,x,106,z),brass,.78,.29);
  add(cylinder(40,2,x,106,z,48),0xf1e5bd);
  scaleMarks(add,x,107.15,z,38,60,2*PI);
  add(ring(30,.47,x,107,z),0x89652e,.58,.4);
  add(plate(x,108.4,z-11.8,2.8,1.8,41,.66),0x971e16,.28,.39);
  add(cylinder(3.65,2.5,x,108.75,z),brass,.73,.28);
  add(cylinder(6.6,12,0,0,0).rotateZ(PI/2).translate(3,95,z),brass,.7,.44);
}
function panel(add){
  add(softBox(87,2.25,70,.9,0,1).translate(-50,84.75,0),0x463d26,0,.81);
  add(softBox(85,50,68,3.8,0,2).translate(-50,110,0),0x556044,.19,.65);
  add(softBox(86.4,3.8,69.4,1.6,0,2).translate(-50,130,0),0x373a2b,.35,.51);
  for(const x of [-87,-13])for(const z of [-28,28]){
    add(cylinder(2.3,1.1,x,135,z,14),steel,.8,.35);
    add(new THREE.BoxGeometry(3.8,.28,.78).translate(x,135.62,z),ink);
  }
  scaleMarks(add,-72,135.16,12,15,10,PI*1.7);
  add(cylinder(9,8,-72,139,12),ink,.08,.39);
  add(plate(-72,143.1,16,1.7,.5,6,.14),0xece0bd);
  add(ring(9,1.6,-46,135,-16),brass,.8,.34);
  add(new THREE.SphereGeometry(8.5,20,12).translate(-46,137,-16),0xa32519,.04,.26);
  const base=new THREE.Quaternion().setFromEuler(new THREE.Euler(.08,0,-.12));
  const pole=g=>add(g.applyQuaternion(base).translate(-24,135,20),steel,.8,.32);
  pole(cylinder(6,12,0,6,0));
  pole(new THREE.CylinderGeometry(2.2,3.4,240,16).translate(0,132,0));
  pole(new THREE.SphereGeometry(5,16,8).translate(0,255,0));
}

export function dressCharge(root) {
  const body=root.getObjectByName('charge_body'), pieces=[];
  const add=(g,color,metal=0,rough=.56)=>{
    const c=new THREE.Color(color), count=g.attributes.position.count;
    const shade=new Float32Array(count*3), coat=new Float32Array(count*2);
    for(let i=0;i<count;i++) {
      shade[i*3]=c.r; shade[i*3+1]=c.g; shade[i*3+2]=c.b;
      coat[i*2]=metal; coat[i*2+1]=rough;
    }
    g.setAttribute('color',new THREE.BufferAttribute(shade,3));
    g.setAttribute('finish',new THREE.BufferAttribute(coat,2));
    pieces.push(g);
  };
  const {L,W,H1,H2}=CHARGE_SIZE;
  add(parcel(L*1000,H1*1000,W*1000,500*H1),0x89774f,-1,.82);
  add(parcel(L*1000-12,H2*1000,W*1000-8,1000*H1+500*H2).rotateY(.04),0x998458,-1,.84);
  for(const x of [-75,75])add(parcel(12,90,156,44,true).translate(x,0,0),0xc5ad79,-2,.86);
  // One low brass adjuster. The other tie passes under the fitting.
  for(const x of [67,83])add(plate(x,89.5,-41,2.1,2.6,15,.95),brass,.75,.42);
  for(const z of [-47,-41,-35])add(plate(75,89.5,z,16,2.6,2.25,.9),brass,.75,.39);
  if(body.parent.userData.charge.kind==='time') dial(add);
  else panel(add);
  for(const part of body.children) if(part.geometry?.type==='TubeGeometry'){
    const points=part.geometry.parameters.path.points.map(p=>p.clone().multiplyScalar(1000));
    points.push(new THREE.Vector3(121,96,20));
    const lead=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),26,2.75,8);
    // The round replacement must stay within the silhouette of the
    // earlier three-sided cord at the crown of the arc.
    const ceiling=new THREE.Box3().setFromBufferAttribute(part.geometry.attributes.position).max.y*1000;
    lead.computeBoundingBox();
    lead.scale(1,ceiling/lead.boundingBox.max.y,1);
    add(lead,part.material.color);
  }
  const tube=(r,h,y,paint,metal)=>add(cylinder(r,h,0,y,0).rotateZ(-.7)
    .translate(98,67,20),paint,metal,.32);
  tube(6.5,50,25,steel,.75);
  tube(7.5,10,53,0x99211c,.18);
  const geometry=mergeGeometries(pieces).scale(.001,.001,.001);
  geometry.deleteAttribute('uv'); // fibreMap uses local triplanar coordinates
  for (const g of pieces) g.dispose();
  const mesh=new THREE.Mesh(geometry,finish());
  mesh.name='Bound parcel';
  body.clear().add(mesh);
  return root;
}
