// Spectacles in the head's bind frame. Millimetres relative to the eye line,
// with absolute Z running from the back of the skull towards the camera.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { measureCap } from './visor-cap.js';

const { abs, sin, cos, PI, max, min }=Math;
const wearers=new Set(['spy','spy_disguise','prisoner_clerk','officer_v05',
  'sentry_v05','rifleman_v05','rifleman_v28','winter_v02','winter_v03','winter_v07']);
export function wearsGlasses(id) { return wearers.has(id); }

// The two eyes and the old frame both use the unpainted atlas channel.
// Keep the eyes. The frame sits in front of both corneas and has two
// straight returns, each 24 mm outboard of the corresponding pupil.
function clearFrame(g,ex,ey,ez) {
  const {position:p,_mask:m,skinIndex:b}=g.attributes;
  if (!g.index || !b || !m) return;
  const tri=g.index.array, remove=new Uint8Array(p.count);
  let head, sides=0;
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)*1000-ey;
    if(abs(y)>23 || m.getX(i)>.1 || m.getY(i)>.1 || m.getZ(i)>.1 || m.getW(i)>.1)continue;
    const x=p.getX(i)*1000, z=p.getZ(i)*1000-ez;
    if(abs(x)>66 || z< -104)continue;
    if(z>14 || (abs(abs(x)-ex-24)<6.2 && abs(y-3)<5.6)){
      remove[i]=1;
      if(z>18) {
        head=b.getX(i);
        sides|=x>12 ? 1 : x< -12 ? 2 : 4;
      }
    }
  }
  if(sides!==7)return;
  const keep=new tri.constructor(tri.length);
  let count=0;
  for(let j=0;j<tri.length;j+=3){
    if(remove[tri[j]] && remove[tri[j+1]] && remove[tri[j+2]])continue;
    keep[count++]=tri[j]; keep[count++]=tri[j+1]; keep[count++]=tri[j+2];
  }
  g.setIndex(new THREE.BufferAttribute(keep.subarray(0,count),1));
  return head;
}

function prepare(g,head,eyeY) {
  g.scale(.001,.001,.001).translate(0,eyeY,0);
  const n=g.attributes.position.count;
  const joints=new Uint16Array(n*4), weights=new Uint8Array(n*4);
  for(let i=0;i<n;i++) { joints[i*4]=head; weights[i*4]=255; }
  g.setAttribute('skinIndex',new THREE.BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4,true));
  return g;
}

// The bowed glass rises just over a millimetre above the inner edge.
// Vary incidence over the lens to move the reflection with the camera.
function glazing(rim) {
  const n=64, rings=5, pts=[...rim(0,0,1.3)],tri=[];
  for(let j=1;j<=rings;j++)for(let i=0;i<n;i++){
    const a=2*PI*i/n, t=j/rings;
    pts.push(...rim(a,t,1.3*(1-t*t)));
    const k=1+(j-1)*n+i,l=1+(j-1)*n+(i+1)%n;
    if(j===1)tri.push(0,k,l);
    else tri.push(k-n,k,l,k-n,l,l-n);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
  g.setIndex(tri);
  g.computeVertexNormals();
  return g;
}

function polish(shader){
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    float incidence=1.-abs(dot(normal,normalize(vViewPosition)));
    float glint=dot(outgoingLight,vec3(.21,.72,.07));
    diffuseColor.a=clamp(.04+1.35*incidence*incidence+.11*glint,.04,.47);
    #include <opaque_fragment>
  `);
}

// Project each pad onto the side of the fitted nose. Broad faces need a
// different stand-off from the narrow Spy and the clerk. The return spring
// runs from the inside rim to the outer tip of this normal.
const padRadii=new THREE.Vector3(1.23,3.9,2.26);
function bridgeSeat(g,side,ey,ez) {
  const aim=new THREE.Vector3(side*9,-6,16);
  const tri=new THREE.Triangle(),q=new THREE.Vector3(),seat=q.clone(),delta=q.clone();
  const {position:p,_mask:m,faceShift:shift}=g.attributes, index=g.index.array;
  function read(v,i){
    v.set(p.getX(i)*1000,p.getY(i)*1000-ey,p.getZ(i)*1000-ez);
    if(shift)v.addScaledVector(delta.fromBufferAttribute(shift,i),10);
  }
  let nearest=Infinity;
  const nose=[];
  for(let j=0;j<index.length;j+=3){
    const i=index[j];
    if(m.getX(i)<.5 || abs(p.getX(i))>.026 || abs(p.getY(i)*1000-ey)>23 || p.getZ(i)*1000<ez)continue;
    read(tri.a,i);read(tri.b,index[j+1]);read(tri.c,index[j+2]);
    tri.closestPointToPoint(aim,q);
    const d=q.distanceToSquared(aim);
    if(d<121)nose.push(tri.clone());
    if(d<nearest){seat.copy(q);nearest=d;}
  }
  const normal=aim.sub(seat).normalize();
  const turn=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(side,0,0),normal);
  // Clearance for the whole pad, including the tips above and below
  // the contact point. In pad space its ellipsoid is a unit sphere.
  const inverse=turn.clone().invert();
  for(const f of nose)for(const v of [f.a,f.b,f.c]){
    v.sub(seat).applyQuaternion(inverse).divide(padRadii);
  }
  let lo=1,hi=3;
  const centre=new THREE.Vector3();
  for(let i=0;i<7;i++){
    const mid=(lo+hi)/2;
    centre.x=side*mid;
    if(nose.some(f=>f.closestPointToPoint(centre,q).distanceToSquared(centre)<1.26))lo=mid;
    else hi=mid;
  }
  const pad=seat.addScaledVector(normal,hi*padRadii.x);
  pad.z+=ez;
  return {turn,pad};
}

export function spectacles(body,eye,id){
  if(!wearsGlasses(id))return;
  const ex=abs(eye[0])*1000,ey=eye[2]*1000,ez=-eye[1]*1000;
  const skull=measureCap(body,eye[2]);
  if(!skull)return;
  const head=clearFrame(body,ex,ey,ez);
  if(head==null)return;
  const metal=[],glass=[];
  const wire=new THREE.Color(id.startsWith('spy')?0x826140:0x877760);
  const shell=new THREE.Color(id==='prisoner_clerk'?0x553321:0x432715);
  const pin=new THREE.Color(0xcead75),horn=new THREE.Color(0xd0af81);
  function plate(g,tint,speckle=false){
    const p=g.attributes.position,rgb=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const t=p.getX(i)*.87+p.getY(i)*.63;
      const f=speckle ? .48+1.55*max(0,sin(t+.9*cos(t*1.32))-.21):1;
      rgb[i*3]=tint.r*f;rgb[i*3+1]=tint.g*f;rgb[i*3+2]=tint.b*f;
    }
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    metal.push(g);
  }
  function tube(nodes,radius,tint,steps,closed=false){
    const path=new THREE.CatmullRomCurve3(nodes.map(x=>new THREE.Vector3(...x)),closed);
    plate(new THREE.TubeGeometry(path,steps,radius,8,closed),tint,tint===shell);
  }
  function oval(x,y,z,sx,sy,sz,tint,roll=0){
    plate(new THREE.SphereGeometry(1,14,10).scale(sx,sy,sz).rotateZ(roll).translate(x,y,z),tint);
  }
  const rx=min(21,ex-8.8),ry=rx*.946;
  const z=ez+26, top=3.5, inner=ex-rx+.95;
  const hinge=max(ex+rx+6,skull.rx-20);
  const temple=skull.rx-2;
  const yoke=skull.centre-20;
  const {position:p,_mask:skin}=body.attributes;
  let arch=8;
  for(let i=0;i<p.count;i++){
    if(skin.getX(i)<.5 || abs(p.getX(i))*1000<temple-1)continue;
    const h=p.getY(i)*1000-ey,reach=p.getZ(i)*1000-yoke;
    if(h<26 && abs(reach)<31)arch=max(arch,h+2.4);
  }
  const zArm=z-4.5;
  tube([[-inner,top,z+.5],[-inner*.55,top+2.8,z+1.4],[0,top+3.2,z+1.7],
    [inner*.55,top+2.8,z+1.4],[inner,top,z+.5]],.79,wire,24);
  for(const side of [-1,1]){
    // A slightly flatter upper arch and rounded cheeks. The optical axis
    // stays under its own eye. Tilt back towards the cheek along the bottom.
    const rim=(a,t=1,h=0)=>{
      const x=cos(a)*rx*t,y=sin(a)*ry*t*(1-.07*max(0,sin(a))*t);
      return [side*ex+x,y-2.2,z-side*x*.072+y*.106+h];
    };
    const ring=Array.from({length:64},(_,i)=>rim(i*2*PI/64));
    tube(ring,1.02,shell,80,true);
    glass.push(glazing(rim));
    const line=(nodes,radius,tint,steps)=>tube(nodes.map(([x,y,z])=>[x*side,y,z]),radius,tint,steps);
    const start=ex+rx-.78;
    line([[start,2,z-1.1],[start+2.2,2.2,z-1.5],[hinge,2,zArm]],.97,wire,12);
    oval(hinge*side,2,zArm,1.28,2.02,1.22,pin);
    oval((hinge+1.2)*side,2,zArm,.32,.73,.73,shell);
    const {turn,pad}=bridgeSeat(body,side,ey,ez);
    const reach=abs(pad.x);
    line([[inner,2,z+1],[inner+.55,1,z-2],[reach+2,-3,pad.z+1],[reach,pad.y,pad.z]],.48,wire,15);
    plate(new THREE.SphereGeometry(1,14,10).scale(...padRadii)
      .applyQuaternion(turn).translate(pad.x,pad.y,pad.z),horn);
    // Open out to full temple breadth before turning over and behind the ear.
    line([[hinge,2,zArm],[hinge+1.8,2,zArm-5],[temple-2,arch*.60,ez-26],[temple,.90*arch,ez-56],
      [temple,arch,yoke+25],[temple,arch+.2,yoke+10],[temple,arch,yoke]],.73,wire,38);
    line([[temple,arch,yoke],[temple-.8,arch-2,yoke-6],[temple-2,-2,yoke-10],
      [temple-5,-16,yoke-14]],1.02,shell,19);
    oval((temple-5)*side,-16,yoke-14,1.06,1.38,1.1,shell);
  }
  const frame=prepare(mergeGeometries(metal),head,eye[2]);
  const lenses=prepare(mergeGeometries(glass),head,eye[2]);
  const mount=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.33,metalness:.46});
  const lens=new THREE.MeshStandardMaterial({color:0x9caeb3,metalness:.28,roughness:.097,transparent:true,
    opacity:.12,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true});
  lens.onBeforeCompile=polish;
  return {
    attach(mesh){
      const pair=new THREE.Group();
      pair.name='Spectacles';
      for(const [g,m,name]of [[frame,mount,'Eyewire'],[lenses,lens,'Glass']]){
        const child=new THREE.SkinnedMesh(g,m);
        child.name=name;
        child.bind(mesh.skeleton,mesh.bindMatrix);
        child.receiveShadow=mesh.receiveShadow;
        child.castShadow=m===mount && mesh.castShadow;
        child.userData.aoExclude=m===lens;
        pair.add(child);
      }
      mesh.add(pair);
      return pair;
    },
    dispose(){frame.dispose();lenses.dispose();mount.dispose();lens.dispose();},
  };
}
