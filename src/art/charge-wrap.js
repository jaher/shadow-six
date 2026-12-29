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
      // The outer canvas has a separate code from the sewn label and
      // straps. Compress its stain range before the wear and nap terms.
      float cover=1.-step(-2.5,trim.x);
      float fabric=1.-step(0.,trim.x), tape=1.-step(-1.5,trim.x)-cover;
      dirt=mix(dirt,.494+.62*(dirt-.5),cover);
      // Double-turned hems and a narrower row of stitches on each strap.
      float edge=min(abs(abs(p.y-22.5)-14.),abs(abs(p.y-65.)-12.));
      float web=abs(abs(p.x)-75.);
      float along=dot(w,vec3(p.z,p.x,p.x));
      float d=mix(edge,abs(web-4.6),tape);
      float line=(1.-smoothstep(.18,1.5,d))*(1.-w.y*(1.-tape))*fabric;
      float path=mix(along,mix(p.y,p.z,w.y),tape);
      float stitch=line*mix(smoothstep(-.45,.12,cos(1.52*path)),.55,smoothstep(.55,1.65,fwidth(path)));
      // The binding follows the turned edge of the upper wrapping.
      vec2 flapXY=abs(mat2(.9992,.04,-.04,.9992)*p.xz);
      float hem=min(111.-flapXY.x,57.5-flapXY.y);
      float top=cover*w.y*smoothstep(74.,84.,p.y);
      // A tonal turn avoids the specular step of a subpixel bump.
      float welt=top*(1.-smoothstep(.5,3.8,abs(hem)));
      float lip=top*(1.-smoothstep(.5,3.,abs(hem-3.9)));
      float overlap=(1.-smoothstep(.1,10.,abs(p.y-44.8)))*(1.-w.y);
      float scuff=smoothstep(.43,.74,twill.b)*smoothstep(.31,.68,dirt);
      float patina=smoothstep(.19,.58,.82*twill.b+.41*dirt);
      // Ribbed webbing and a softer cross-grain below the straps.
      float rows=cos(path*4.8)*(1.-smoothstep(.30,.66,fwidth(path)));
      float leather=step(1.5,trim.x);
      float footRub=1.-smoothstep(3.,17.,p.y+3.5*(twill.r-.5));
      // Match the panel rim or circular timer foot. The quarter step
      // in the fabric code identifies the panel without a second shader.
      float panel=step(.125,abs(trim.x-floor(trim.x+.5)));
      vec2 foot=abs(p.xz+vec2(50.,0.));
      float border=mix(length(p.xz+vec2(50.,5.))-48.,max(foot.x-43.5,foot.y-35.),panel);
      float seat=(1.-smoothstep(-2.,6.,border))*smoothstep(75.,84.,p.y);
      float cavity=fabric*(.55*overlap*(1.-tape)+.58*seat);
      float mark=smoothstep(.10,.55,twill.a);
      float wear=max(smoothstep(.55,.81,twill.b-.35*(dirt-.5)),mark);
      float worn=.5-.5*smoothstep(.12,.54,dirt);
      float dry=.35+1.27*dirt+.8*(twill.g-.47)-worn+.18*rows*tape;
      float pressure=1.-.57*(1.-tape)*(1.-smoothstep(5.,18.-5.*cover,web));
      dry+=cover*(.045+.11*(twill.r-.5))+.07*welt-.08*lip;
      diffuseColor.rgb*=mix(.74+.52*twill.b,max(.12,dry*pressure-.46*line+1.14*stitch),fabric);
      diffuseColor.rgb*=1.-cavity;
      diffuseColor.rgb+=vec3(.17,.14,.10)*mark*(1.-fabric);
      diffuseColor.rgb*=mix(vec3(1.),vec3(.69,.53,.41),worn*fabric);
      diffuseColor.rgb*=mix(.51,1.,patina)*(1.-.26*footRub*fabric);
      diffuseColor.rgb+=vec3(.084,.065,.04)*scuff;
      diffuseColor.rgb+=vec3(.15,.116,.07)*wear*leather;
      metalnessFactor=clamp(trim.x+.19*mark,0.,1.)*(1.-leather);
      roughnessFactor=clamp(trim.y+.27*(twill.b-.5)+.12*(dirt-.5)-.13*wear,.18,.96);
      normal=bumped(normal,-vViewPosition,mix(.00012*(twill.b-mark)+.00028*leather*twill.g,
         .00065*twill.g+.00058*dirt+.00061*(stitch-line*.92)+.00014*rows*tape,fabric));`);
  };
  return cloth;
}

// Rounded corners with extra subdivisions across the broad faces. Keep
// the underside flat where the actual fingertips support the load.
function parcel(length,height,depth,y,tie) {
  const nx=tie ? 6:40,ny=tie ? 16:11,nz=tie ? 16:24;
  const g=new THREE.BoxGeometry(2,2,2,nx,ny,nz);
  const {position:p,normal:n}=g.attributes;
  const radius=tie ? [1.6,8.4,7.6] : y<25 ? [7,7.75,9] : [12.3,9.5,11.6];
  const width=[length,height,depth], inner=[nx,ny,nz].map(k=>1-4/k);
  const point=new THREE.Vector3(), delta=new THREE.Vector3();
  const smooth=THREE.MathUtils.smoothstep;
  // Turn the folds into the straps. Keep the bearing surfaces, fasteners
  // and the undersides resting on the fingertips.
  function tuck(x,t,z) {
    const web=abs(abs(x)-75), atBand=1-smooth(web,6,32);
    const outside=smooth(abs(z),41,72);
    const side=smooth(abs(x),102,121);
    const seam=1-smooth(abs(t-44.8),2,15);
    const crown=smooth(t,75,84);
    const panel=smooth(Math.hypot(x+50,z),44,64);
    const bias=.65*sin(.084*x+.061*t+.025*z)
      +.38*cos(.052*z-.058*t+.039*x)+.23*sin(.095*z+.12*x);
    const draw=sin(.221*x+.148*t+.062*z+bias)+.6*cos(.242*t-.152*z+bias);
    const pleat=Math.exp(-((web-14-.18*t)**2)/54);
    const palm=smooth(abs(x),84,98)*(1-smooth(t,41,65))*(1-smooth(z,-67,-40));
    const wrap=1.1+1.42*bias+.36*draw+atBand*(1.26+.85*draw)+pleat*2.7;
    const cover=max(.04,wrap)*(1-.95*palm)*(outside+.6*side+crown*panel)*(1-.84*atBand)
      *(1-.58*seam)*smooth(t,5,18);
    if(t<52 || y<25)return cover;
    // Turn the fold pattern into the webbing frame. Both control feet,
    // the sewn patch, thumb pads and the underside retain their seats.
    const u=.9992*x+.04*z, v=.9992*z-.04*x;
    const mount=smooth(Math.hypot(u+50,v+5),50,64)
      *smooth(max(abs(u+50)-44,abs(v)-35),2,14);
    const open=mount*smooth(t,52,65)*smooth(max(abs(u-98),abs(v-20)),15,29)
      *smooth(max(abs(u-4),t-44,97+v),31,41);
    if(!open)return cover;
    // Opposing, shallow folds radiate from the two tension points.
    // Use broad strips so even the grazing silhouette remains smooth.
    const dx=abs(u)-75;
    const press=1-smooth(abs(dx),6,13);
    const corner=smooth(abs(x),87,122);
    const front=1-smooth(abs(dx+12+.38*(v+62)+1.8*bias),1,13);
    const rear=1-smooth(abs(dx-13+.26*(v-56)-1.5*bias),1,12);
    const twist=1-smooth(abs(.41*u-v+14+1.8*bias),1,15);
    const gather=3.9*front+3.65*rear+3.2*twist;
    // Gather next to each tie. Let the cloth bunch against its edges
    // while retaining the controller seat beneath the opposite band.
    const drawIn=gather+corner*(1.6+.95*bias+.29*draw);
    const pull=(.53*cover+smooth(t,53,71)*drawIn)*(1-press)+press*(1.36-2.26*crown);
    return cover+(pull-cover)*open;
  }
  const tmp=new THREE.Vector3();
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
      const t=point.y, fold=tuck(x,t,z);
      point.addScaledVector(delta,-fold);
      // Differentiate the same deformation on both sides of each corner.
      tmp.set(tuck(x+.4,t,z)-tuck(x-.4,t,z),tuck(x,t+.4,z)-tuck(x,t-.4,z),
        tuck(x,t,z+.4)-tuck(x,t,z-.4)).divideScalar(.8);
      tmp.addScaledVector(delta,-tmp.dot(delta));
      delta.add(tmp).normalize();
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

const pointer = () => plate(0,0,-11.8,2.8,1.8,41,.66);
function dial(add, active){
  const x=-50,z=-5;
  add(cylinder(48,2.25,x,84.75,z,40),0x483c27,0,.81);
  add(cylinder(47.5,20,x,95,z,48),0x99723d,.78,.43);
  for(const y of [88,102])add(ring(47.3,1.65,x,y,z),brass,.86,.33);
  add(ring(41.5,2,x,106,z),brass,.78,.29);
  if (!active) add(cylinder(40,2,x,106,z,48),0xf1e5bd);
  scaleMarks(add,x,107.15,z,38,60,2*PI);
  add(ring(30,.47,x,107,z),0x89652e,.58,.4);
  if (!active) add(pointer().translate(x,108.4,z),0x971e16,.28,.39,true);
  // The hub seats in the enamel face and holds the hand clear of
  // the printed marks. Offset its two shoulders from the hand faces.
  add(cylinder(3.65,3.16,x,108.17,z),brass,.73,.28);
  add(cylinder(1.95,1.48,x,109.35,z,16),ink,.53,.34);
  for (let i=0;i<12;i++) {
    const cardinal=i%3===0;
    const baton=new THREE.BoxGeometry(cardinal?2.55:1.45,.38,cardinal?6.1:3.8)
      .translate(0,0,24.4).rotateY(i*PI/6).translate(x,107.06,z);
    add(baton,cardinal?0x502829:0x76654b,.21,.55);
  }
  for (let i=0;i<16;i++) {
    const rib=new THREE.BoxGeometry(8.2,1.15,1.33).translate(0,6.55,0)
      .rotateX(i*PI/8).translate(4.3,95,z);
    add(rib,0x90662b,.68,.48);
  }
  add(cylinder(6.6,12,0,0,0).rotateZ(PI/2).translate(3,95,z),brass,.7,.44);
}
function panel(add, active){
  add(softBox(87,2.25,70,.9,0,1).translate(-50,84.75,0),0x463d26,0,.81);
  add(softBox(85,50,68,3.8,0,2).translate(-50,110,0),0x556044,.19,.65);
  add(softBox(86.4,3.8,69.4,1.6,0,2).translate(-50,130,0),0x373a2b,.35,.51);
  for(const x of [-87,-13])for(const z of [-28,28]){
    add(cylinder(2.3,1.1,x,135,z,14),steel,.8,.35);
    add(new THREE.BoxGeometry(3.8,.28,.78).translate(x,135.62,z),ink);
  }
  scaleMarks(add,-72,135.16,12,15,10,PI*1.7);
  add(cylinder(9,8.7,-72,138.65,12),ink,.08,.39);
  for(let i=0;i<16;i++) add(new THREE.BoxGeometry(1.2,5.6,1.5)
    .translate(0,0,8.85).rotateY(i*PI/8).translate(-72,139.2,12),0x423c33,.2,.46);
  // Framed pressed-metal escutcheon on the face visible in the hand.
  add(plate(-54,108,-34,49,19,2,.8),0x3c3b2f,.34,.47);
  add(plate(-54,108,-35,44.7,14,1.12,.5),0x887957,.32,.61);
  for(const x of [-73,-35]) add(cylinder(1.52,1.1,0,0,0,10)
    .rotateX(PI/2).translate(x,108,-35.6),steel,.76,.38);
  for(const off of [-3,0,3]) add(new THREE.BoxGeometry(off?24:16,1,.72)
    .translate(-54,108+off,-35.55),0x3e3627,.03,.64);
  add(plate(-72,143.1,16,1.7,.5,6,.14),0xece0bd);
  add(ring(9,1.6,-46,135,-16),brass,.8,.34);
  if (!active) add(new THREE.SphereGeometry(8.5,20,12).translate(-46,137,-16),0xa32519,.04,.26);
  const base=new THREE.Quaternion().setFromEuler(new THREE.Euler(.08,0,-.12));
  const pole=g=>add(g.applyQuaternion(base).translate(-24,135,20),steel,.8,.32);
  pole(cylinder(6,12,0,6,0));
  pole(new THREE.CylinderGeometry(2.2,3.4,240,16).translate(0,132,0));
  pole(new THREE.SphereGeometry(5,16,8).translate(0,255,0));
  pole(cylinder(8,4,0,1.4,0,14));
  pole(cylinder(4,5.8,0,99,0,14));
  pole(cylinder(3.3,5.2,0,183,0,14));
}

// Attach two sliding buckles and a sewn stores patch to the near fold.
// The closed parcel fills roughly 350 pixels in the carry. Keep the
// stamping physical, with breaks between the worn segments of each digit.
function rigging(add) {
  const olive=0x655b37, bronze=0x9b7844;
  for(const sign of [-1,1]) {
    const x=75*sign, y=61+sign*2;
    add(plate(x,y-11,-75.4,15.8,40,3.4,1.4),0x49341f,2,.5);
    add(plate(x,y-8,-77.6,13.3,28,1.63,.7),olive,-2,.77);
    // Rounded slide and the folded end of the tape.
    for(const a of [-1,1]) add(plate(x+9.1*a,y,-79.1,2.7,16,3.9,1.23),bronze,.69,.43);
    for(const a of [-1,0,1]) add(plate(x,y+6.88*a,-79.51,18.3,2.65,3.55,1.27),a?brass:bronze,.76,.36);
    for(const a of [-1,1]) {
      add(plate(x+a*4.8,y-15,-78.48,.81,8.4,.48,.21),0xc1a677,.01,.81);
      add(plate(0,0,0,12,.81,.58,.25)
        .rotateZ(a*.72).translate(x,y-15,-78.56),0x98815e,.01,.8);
    }
  }
  add(plate(4,62,-71.5,59,30,7.2,3.1),0x4e3826,2,.59);
  add(plate(4,62,-75.5,55,26,2.37,1.07),0xa68a5b,-1,.81);
  for(const s of [-1,1]) {
    add(plate(4,62+s*11,-76.79,49,.87,.41,.16),0x615136,.01,.76);
    add(plate(4+s*25,62,-76.79,.83,22,.41,.16),0x615136,.01,.76);
  }
  // The unit's S6 stores stamp seen from negative Z.
  for(const x of [13,-4]) {
    for(const t of [-1,0,1]) add(plate(x,62+t*7.1,-76.79,10.4,2.48,.59,.25),0x393226,.01,.74);
    for(const sign of [-1,1]) add(plate(x+5.16*sign,62+sign*3.52,-76.79,2.13,5.84,.53,.24),ink,.01,.84);
  }
  add(plate(1.16,58.43,-76.79,2.13,5.84,.53,.24),ink,.01,.84);
}

function wrapGeometry(root, active) {
  const body=root.getObjectByName('charge_body'), pieces=[];
  let needle;
  const add=(g,color,metal=0,rough=.56,hand=false)=>{
    if (hand) needle={start:pieces.reduce((n,p)=>n+p.attributes.position.count,0),count:g.attributes.position.count};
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
  const timed=body.parent.userData.charge.kind==='time';
  const panelMark=timed?0:.25;
  add(parcel(L*1000,H1*1000,W*1000,500*H1),0x8d7452,-3,.82);
  add(parcel(L*1000-12,H2*1000,W*1000-8,1000*H1+500*H2).rotateY(.04),0x9e845c,-3-panelMark,.84);
  for(const x of [-75,75])add(parcel(12,90,156,44,true).translate(x,0,0),0x767148,-2-panelMark,.86);
  // One low brass adjuster. The other tie passes under the fitting.
  for(const x of [67,83])add(plate(x,89.5,-41,2.1,2.6,15,.95),brass,.75,.42);
  for(const z of [-47,-41,-35])add(plate(75,89.5,z,16,2.6,2.25,.9),brass,.75,.39);
  rigging(add);
  if(timed) dial(add,active);
  else panel(add,active);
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
  tube(8,4.8,23,0x594c35,.56);
  tube(7.2,2.6,44.6,brass,.78);
  tube(7.5,10,53,0x99211c,.18);
  const geometry=mergeGeometries(pieces).scale(.001,.001,.001);
  if (needle) geometry.userData.needle=needle;
  geometry.deleteAttribute('uv'); // fibreMap uses local triplanar coordinates
  for (const g of pieces) g.dispose();
  return geometry;
}

// On recovery the timer stops where it was pointing in the world.
// Update just the hand of the player's own mesh, once per pickup.
const handFrame = new THREE.Vector3();
export function setPointer(root,angle) {
  const mesh=root.getObjectByName('Bound parcel');
  const range=mesh?.geometry.userData.needle;
  if (!range || angle===(range.angle ?? 0)) return;
  const {start,count}=range;
  const {position,normal}=mesh.geometry.attributes;
  if (!range.rest) range.rest=[position,normal].map(a=>a.array.slice(start*3,(start+count)*3));
  for (const [a,i] of [[position,0],[normal,1]]) {
    const x=i ? 0 : -.05, z=i ? 0 : -.005;
    const c=cos(angle), s=sin(angle);
    for (let j=0;j<count;j++) {
      const p=handFrame.fromArray(range.rest[i],3*j);
      a.setXYZ(start+j,x+c*(p.x-x)+s*(p.z-z),p.y,z-s*(p.x-x)+c*(p.z-z));
    }
    a.addUpdateRange(3*start,3*count);
    a.needsUpdate=true;
  }
  range.angle=angle;
}

export function dressCharge(root) {
  const body=root.getObjectByName('charge_body');
  const mesh=new THREE.Mesh(wrapGeometry(root,false),finish());
  mesh.name='Bound parcel';
  body.clear().add(mesh);
  return root;
}

// Only a live placed charge has a moving hand and a flashing lamp. Leave
// those meshes on their original pivots while sharing the binding, board
// and clockwork across charges of the same type.
const wraps = new Map();
const installed = new WeakMap();
const indicators = new Map();
function closeIndicator(name) {
  if (!indicators.has(name)) {
    const g=name==='watch_hand' ? pointer().rotateY(-PI/2).translate(0,23.4,0)
      : name==='watch_dial' ? cylinder(40,2,0,21,0,48)
      : new THREE.SphereGeometry(8.5,20,12).translate(4,52,-16);
    g.userData.shared=true;
    indicators.set(name,g.scale(.001,.001,.001));
  }
  return indicators.get(name);
}
export function groundParcel(root, camera) {
  if (!camera?.position) return;
  let rec=installed.get(root);
  const near=camera.isPerspectiveCamera && camera.position.distanceToSquared(root.position)<(rec?.high?196:121);
  if (!!rec?.high===near) return;
  if (!rec) {
    const body=root.getObjectByName('charge_body');
    const kind=root.userData.charge.kind;
    let geo=wraps.get(kind);
    if (!geo) {
      geo=wrapGeometry(root,true);
      geo.userData.shared=true;
      wraps.set(kind,geo);
    }
    const panel=new THREE.Mesh(geo,finish());
    panel.castShadow=panel.receiveShadow=true;
    panel.name='Bound charge';
    const standard=[], live=[];
    body.traverse(o=>{
      if (!o.isMesh) return;
      if (['watch_dial','watch_hand','rx_lamp'].includes(o.name)) live.push({o,low:o.geometry});
      else standard.push(o);
    });
    body.add(panel);
    rec={panel,standard,live,high:false};
    installed.set(root,rec);
  }
  rec.high=rec.panel.visible=near;
  for(const o of rec.standard) o.visible=!near;
  for(const {o,low} of rec.live) o.geometry=near ? closeIndicator(o.name) : low;
}
