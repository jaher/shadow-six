// The same skinned No. 4 hands as in portrait view, posed once in the
// weapon's millimetre frame. No actor, animation clock or live GLB is edited.
import * as THREE from 'three';
import { gripFrames } from '../../src/art/field-grip.js';
import { peopleCurves, curvedMesh } from '../../src/art/curved-mesh.js';
import { measureHand } from '../../src/art/knuckles.js';
import { displaySightHands } from '../../src/art/sight-hands.js';

const v = (...a) => new THREE.Vector3(...a);
const { smoothstep, clamp } = THREE.MathUtils;

// Pull the first finger through the guard. The others wrap the small of
// the stock behind it. The support thumb lies outside the front band.
export { grasp as shoulderGrip };
function grasp(side,carry=false) {
  if (side==='r' && carry) {
    // The sling swivel narrows the grip while crawling.
    const paths=[
      [[-21,-37,376],[-36,-12,381],[-34,12,383],[-19,28,389]],
      [[-21,-36,353],[-36,-10,358],[-34,15,359],[-18,33,365]],
      [[-21,-36,330],[-35,-12,335],[-34,12,336],[-20,27,341]],
      [[-21,-36,308],[-35,-14,313],[-33,4,317],[-20,17,317]],
      [[37,-23,280],[37,1,302],[30,15,328],[25,22,362]],
    ].map(chain=>chain.map(([x,y,z])=>[-x,y-6,z+169]));
    return {wrist:v(-34,-66,391),paths};
  }
  if (side==='l') {
    // Stagger the distal joints and shorten the little finger.
    // Leave room to slide the hand between the two steel bands.
    return {wrist:v(54,-57,263),paths:[
      [[-19,-35,372],[-39,-11,377],[-34,9,377],[-18,23,380]],
      [[-19,-38,347],[-40,-12,352],[-34,13,354],[-17,30,359]],
      [[-18,-38,325],[-39,-16,330],[-34,9,333],[-18,27,337]],
      [[-17,-36,303],[-36,-21,307],[-33,-2,310],[-17,13,317]],
      [[37,-24,282],[34,1,304],[29,18,331],[22,32,370]],
    ]};
  }
  return {wrist:v(-61,8,-102),paths:[
    [[-48,-17,-12],[-34,-22,18],[-15,-36,29],[7,-36,20.6]],
    [[-37,-32,-38],[-15,-49,-37],[15,-43,-40],[27,-3,-43]],
    [[-34,-42,-58],[-11,-57,-57],[17,-49,-60],[28,-13,-64]],
    [[-28,-51,-77],[-9,-62,-75],[14,-58,-78],[27,-26,-84]],
    [[-37,15,-83],[-8,19,-76],[18,16,-63],[28,0,-27]],
  ]};
}

function arm(side,carry=false,fit=null) {
  if (fit) {
    const {wrist}=fit.grasp(side);
    return {wrist,axis:fit.elbow(side).clone().sub(wrist).normalize()};
  }
  const {wrist} = grasp(side,carry);
  const axis = (side==='l' ? v(138,-265,56) : carry ? v(-125,-245,246) : v(-242,-136,-189)).sub(wrist).normalize();
  return {wrist, axis};
}

// Deflect the soft pads along the rounded section of the wood. Independent
// of the game meshes, whose weapon may currently be stowed or in another LOD.
export function press(p, x, y, z, hw, hh, hd, r, tilt=0) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const dx=p.x-x, dy=c*(p.y-y)+s*(p.z-z), dz=c*(p.z-z)-s*(p.y-y);
  const u=Math.abs(dx)-hw+r, w=Math.abs(dy)-hh+r, t=Math.abs(dz)-hd+r;
  let a=Math.max(0,u), b=Math.max(0,w), d=Math.max(0,t);
  const h=Math.hypot(a,b,d);
  if (h>r+1) return;
  let push=(r+1-h)/h;
  if (h<1e-5) {
    const m=Math.max(u,w,t);
    a=u===m?1:0; b=w===m?1:0; d=t===m?1:0;
    push=r+1-m;
  }
  a*=push*Math.sign(dx); b*=push*Math.sign(dy); d*=push*Math.sign(dz);
  p.x+=a; p.y+=c*b-s*d; p.z+=s*b+c*d;
}

function stockContact(p) {
  if (p.z>130) {
    press(p,0,3,429,20,23.5,286.5,16);
    press(p,0,28,482,13,13,346.5,13);
    press(p,0,8,292,22,33,22,8);
  } else {
    press(p,0,-52,-233,20,41.5,112.5,18,-.12);
    press(p,0,-17,-75,18,25.5,66,16,-.35);
    press(p,0,0,78,19.5,23.5,108.5,15);
    if(p.z>-34) press(p,0,29,73,19,19,127,19);
  }
}

function smooth(pos, tri, n, seat=stockContact) {
  const accum = new Float32Array(pos.length), count = new Uint16Array(pos.length/3);
  const p=v();
  for (let i=0;i<tri.length;i++) count[tri[i]]++;
  for (let j=0;j<n;j++) {
    accum.fill(0);
    for(let i=0;i<tri.length;i++) {
      const a=3*tri[i], b=3*tri[i+(i%3===2?-2:1)];
      for(let k=0;k<3;k++)accum[a+k]+=pos[b+k];
    }
    for(let i=0;i<count.length;i++) {
      if(!count[i])continue;
      for(let k=3*i;k<3*i+3;k++) pos[k]+=(accum[k]/count[i]-pos[k])*.54;
      p.fromArray(pos,3*i);
      seat(p);p.toArray(pos,3*i);
    }
  }
}

function bulge(b,x,y,z,w,h,d) {
  return Math.exp(-(((b.x-x)/w)**2+((b.y-y)/h)**2+((b.z-z)/d)**2));
}

// Preserve the fleshy radius lost when the web between thumb and palm
// is smoothed. Work on the posed mesh, in millimetres. Contact with the
// stock takes priority over joint volume.
function fingertip(g,mesh,seat=stockContact) {
  const {position:p,cloth:rest} = g.attributes, n = g.attributes.normal;
  const hand=measureHand(mesh), {tips,roots}=hand, N=v();
  const axes=tips.map((tip,j)=>tip.clone().sub(roots[j]).normalize());
  const d=axes[4], f=v();
  const a=v(), b=v(), c=v(), normal=v();
  g.computeVertexNormals();
  for (let i=0;i<p.count;i++) {
    a.fromBufferAttribute(rest,i); a.x=Math.abs(a.x);
    a.sub(tips[4]);
    const t=-a.dot(d), radial=a.addScaledVector(d,t).length();
    N.fromBufferAttribute(g.attributes.faceDir,i);N.x*=Math.sign(rest.getX(i));N.normalize();
    // Retain the fingertip pads as the fingers bend around the wood.
    b.fromBufferAttribute(p,i);
    normal.fromBufferAttribute(n,i);
    for (let j=0;j<4;j++) {
      const dir=axes[j];
      f.fromBufferAttribute(rest,i);
      f.x=Math.abs(f.x);
      f.sub(tips[j]);
      const u=-f.dot(dir), dist=f.addScaledVector(dir,u).length();

      // Stagger the heads of the metacarpals and the smaller joints.
      // Use the bind distance down each digit so creases follow the curl.
      const length=tips[j].distanceTo(roots[j]), at=1-u/length;
      const bone=(x,w)=>Math.exp(-(((at-x)/w)**2));
      const proximity=1-smoothstep(dist,9,14.5);
      const dorsal=Math.max(0,N.dot(hand.up));
      const mass=2.66*bone(.40,.108)+1.28*bone(.68,.08)-1.03*bone(.57,.088)-.52*bone(.806,.044);
      const head=2.5*bone(.043,.117)+.98*bone(.39,.054);
      const round=mass*(.27+.73*dorsal*dorsal)+head*dorsal;
      b.addScaledVector(normal,proximity*round);
      const pad=(1-smoothstep(dist,9,14))*(1-smoothstep(u,51,74));
      if (pad && (b.z>130 || j>0)) {
        const tip=1-smoothstep(u,12,34);
        b.addScaledVector(normal,pad*(b.z<130 ? 1.+2.32*tip : (1.-smoothstep(u,24,45))*(.8+1.8*tip)));
      }
    }
    if (b.z<0 && seat===stockContact) {
      // Ease the thumb web into the wrist instead of stretching the root
      // of the thumb across a single fold.
      b.y-=6*bulge(b,-33,34,-101,24,23,22);
      b.addScaledVector(normal,3.7*bulge(b,-24,14,-63,28,19,31));
      // Model the heel and web of the thumb.
      const pad=bulge(b,-24,5,-77,23,16,28);
      const thumbBase=bulge(b,-1,19,-68,13,20,30);
      const heel=bulge(b,-39,3,-88,22,16,22);
      b.x += pad*6;
      b.y -= Math.max(0,Math.min(1,-normal.y))*pad*3.5;
      b.z -= 5*thumbBase + 5*heel;
      b.addScaledVector(normal,3.75*pad+2*thumbBase+2*heel);
    }
    seat(b);p.setXYZ(i,b.x,b.y,b.z);
    const thumb=(1-smoothstep(radial,12,22))*(1-smoothstep(t,56,85));
    if(!thumb)continue;
    b.fromBufferAttribute(p,i);
    normal.fromBufferAttribute(n,i);
    const tip=1-smoothstep(t,17,39), ip=Math.exp(-(((t-34)/7)**2));
    const pinch=Math.exp(-(((t-28)/2.8)**2));
    b.addScaledVector(normal,thumb*(2.1+2.8*tip+3.75*ip-1.4*pinch));
    if (b.z<130 && seat===stockContact) {
      const roll = Math.exp(-(((t-66)/15)**2));
      b.addScaledVector(normal,thumb*roll);
      // Let the distal pad wrap down the far cheek of the stock.
      c.set(0.,-1.,1.);
      b.addScaledVector(c,thumb*tip);
    }
    seat(b);p.setXYZ(i,b.x,b.y,b.z);
  }
  g.computeVertexNormals();
}

// Preserve triangle proportions in the hand mesh while closing the fingers.
// Fit the rotation of each triangle in the local tangent plane. A round of
// length relaxation can then restore shape without straightening a joint.
function restore(g,raw,seat=stockContact) {
  const {position:p,cloth:rest}=g.attributes, index=g.index.array;
  const a=v(),b=v(),t=v(),u=v(),w=v(),n=v(),e=v(),f=v(),d=v(),s=v();
  const fixed=p.array.slice(), mass=new Uint16Array(p.count), target=new Float32Array(p.array.length);
  // Store each reference triangle as (0,0), (x,0), (y,h) in its own
  // tangent frame and the desired linear scale after compression.
  const ref=new Float32Array(index.length/3*4);
  // The field mesh stores the bind position on the rounded surface.
  // Match that frame too, so the small, curved tips get the same strain
  // limit in motion as the flat atlas used by the scope.
  const source=raw.attributes.cloth, bind=new THREE.BufferGeometry();
  const coords=new Float32Array(3*source.count);
  for (let i=0;i<source.count;i++) t.fromBufferAttribute(source,i).toArray(coords,3*i);
  bind.setAttribute('position',new THREE.BufferAttribute(coords,3));
  bind.setAttribute('normal',raw.attributes.faceDir);
  bind.setIndex(raw.index);
  const fine=curvedMesh(bind,4.5), extra=new Float32Array(ref.length);
  function frame(pos,i,j,l) {
    s.fromBufferAttribute(pos,i);
    a.fromBufferAttribute(pos,j).sub(s);b.fromBufferAttribute(pos,l).sub(s);
    const x=a.length(), y=a.dot(b)/x, h=Math.sqrt(Math.max(0,b.lengthSq()-y*y));
    if(!(x>.01 && h>.01)) throw Error('Degenerate bind triangle on fitted hand');
    return [x,y,h];
  }
  for(let k=0;k<index.length;k+=3){
    const i=index[k],j=index[k+1],l=index[k+2];
    const [x,y,h]=frame(rest,i,j,l);
    extra.set(frame(fine.attributes.position,i,j,l),k/3*4);
    const q=k/3*4;
    ref[q]=x;ref[q+1]=y;ref[q+2]=h;
    s.fromBufferAttribute(p,i);
    a.fromBufferAttribute(p,j).sub(s);b.fromBufferAttribute(p,l).sub(s);
    const area=a.cross(b).length()/(x*h);
    ref[q+3]=clamp(Math.sqrt(area),.68,1.13);
    mass[i]++;mass[j]++;mass[l]++;
  }
  fine.dispose();bind.dispose();
  function add(i,p){target[3*i]+=p.x;target[3*i+1]+=p.y;target[3*i+2]+=p.z;}
  g.computeVertexNormals();
  const N=g.attributes.normal;
  for(let pass=0;pass<24;pass++) {
    target.fill(0);
    for(let k=0;k<index.length;k+=3) {
      const q=k/3*4,x=ref[q],y=ref[q+1],h=ref[q+2];
      const i=index[k],j=index[k+1],l=index[k+2];
      s.fromBufferAttribute(p,i);
      a.fromBufferAttribute(p,j).sub(s);b.fromBufferAttribute(p,l).sub(s);
      u.copy(a).divideScalar(x);w.copy(b).addScaledVector(u,-y).divideScalar(h);
      n.fromBufferAttribute(N,i).add(d.fromBufferAttribute(N,j)).add(t.fromBufferAttribute(N,l)).normalize();
      u.addScaledVector(n,-n.dot(u));
      e.crossVectors(w,n).add(u).normalize();
      f.crossVectors(n,e);
      const size=ref[q+3];
      t.copy(e).multiplyScalar(x*size);
      d.copy(e).multiplyScalar(y*size).addScaledVector(f,h*size);
      s.addScaledVector(a.sub(t).add(b.sub(d)),1/3);
      add(i,s);add(j,t.add(s));add(l,d.add(s));
    }
    for(let j=0;j<p.count;j++) {
      if(!mass[j])continue;
      t.fromArray(target,3*j).divideScalar(mass[j]).sub(a.fromArray(fixed,3*j));
      n.fromBufferAttribute(N,j);
      t.addScaledVector(n,-.85*t.dot(n));
      t.multiplyScalar(.91).clampLength(0,3.5).add(a);
      seat(t);p.setXYZ(j,t.x,t.y,t.z);
    }
  }

  // Relax strain under pressure without letting one triangle turn over
  // in the web of the thumb or between the roots of two fingers.
  const delta=target, count=new Uint16Array(p.count);
  function fix(i,v,k) {
    delta[3*i]+=v.x*k; delta[3*i+1]+=v.y*k; delta[3*i+2]+=v.z*k; count[i]++;
  }
  // Offline only. Do not run this solve when loading the scene.
  for(let pass=0;pass<168;pass++) {
    delta.fill(0);count.fill(0);
    g.computeVertexNormals();
    for(let k=0;k<index.length;k+=3) {
      const i=index[k],j=index[k+1],l=index[k+2];
      s.fromBufferAttribute(p,i);
      a.fromBufferAttribute(p,j).sub(s);b.fromBufferAttribute(p,l).sub(s);
      d.crossVectors(a,b);
      n.fromBufferAttribute(N,i);e.fromBufferAttribute(N,j);f.fromBufferAttribute(N,l);
      if(e.dot(d)<n.dot(d))n.copy(e);
      if(f.dot(d)<n.dot(d))n.copy(f);
      const m=4*k/3;
      let x=ref[m],y=ref[m+1],h=ref[m+2];
      u.copy(a).divideScalar(x);w.copy(b).addScaledVector(u,-y).divideScalar(h);
      // In-plane stretch ratio c satisfies c+1/c = ||F||² / det(F).
      // Bound it while protecting signed area and angular smoothness.
      let rate=.302;
      let strain=(u.lengthSq()+w.lengthSq())*rate*x*h;
      const limit=Math.max(x*h*.35,d.length()*.73);
      const X=extra[m],Y=extra[m+1],H=extra[m+2];
      const fieldStrain=.292*(a.lengthSq()*(Y*Y+H*H)+b.lengthSq()*X*X-2*a.dot(b)*X*Y)/(X*H);
      if(fieldStrain>strain){
        strain=fieldStrain;rate=.292;x=X;y=Y;h=H;
        u.copy(a).divideScalar(x);w.copy(b).addScaledVector(u,-y).divideScalar(h);
      }
      const gap=Math.max(limit,strain)-n.dot(d);
      if(gap<=0)continue;
      // Project a signed-area constraint against the worst corner normal.
      // When anisotropy dominates, include the deformation gradient too.
      e.crossVectors(b,n);
      f.crossVectors(n,a);
      if(strain>limit) {
        e.addScaledVector(u,-2*rate*h).addScaledVector(w,2*rate*y);
        f.addScaledVector(w,-2*rate*x);
      }
      t.addVectors(e,f).negate();
      const q=gap/Math.max(.01,t.lengthSq()+e.lengthSq()+f.lengthSq());
      fix(i,t,q);fix(j,e,q);fix(l,f,q);
    }
    for(let j=0;j<p.count;j++) if(count[j]) {
      t.fromBufferAttribute(p,j).addScaledVector(a.fromArray(delta,3*j),.55/Math.sqrt(count[j]));
      t.sub(a.fromBufferAttribute(p,j)).clampLength(0,.21).add(a);seat(t);p.setXYZ(j,t.x,t.y,t.z);
    }
  }
}

export function stockSkin(mesh, g, carry=false, record=null, fit=null) {
  const seat = fit?.seat ?? stockContact;
  const sk=mesh.skeleton, data=gripFrames(sk,'no4_sniper',carry,side=>fit ? fit.grasp(side) : grasp(side,carry));
  if (!data) return null;
  const frames=sk.bones.map((_,i)=>data[16*i+15] ? new THREE.Matrix4().fromArray(data,16*i) : null);
  const joints=sk.bones.map((bone,i)=>!frames[i]?null:v().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).multiplyScalar(1000));
  const pose=(i,point)=>point.clone().multiplyScalar(.001).applyMatrix4(frames[i]).multiplyScalar(1000);
  const controls=sk.bones.map(({name},i)=>{
    if(!joints[i])return null;
    const hand=/^(hand|lowerarm)/.test(name);
    const links=hand? sk.bones.map((b,k)=>b.name.endsWith(name.slice(-2))&&/^(hand_|.+_01_[lr]$)/.test(b.name)?k:-1).filter(k=>joints[k]) :
      (name.includes('leaf')?[]:[i+1]);
    return {hand,offsets:links.map(k=>({
      p:joints[k],d:pose(k,joints[k]).sub(pose(i,joints[k])),
      axis:joints[k].clone().sub(joints[i]).divideScalar(joints[k].distanceToSquared(joints[i])||1),
    }))};
  });
  const restPos=v(),shift=v();
  const turn=['l','r'].map(side=>{
    const {axis,wrist}=arm(side,carry,fit);
    const i=sk.bones.findIndex(b=>b.name==='lowerarm_'+side);
    const elbow=v().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).applyMatrix4(frames[i]).multiplyScalar(1000);
    const back=elbow.sub(wrist).normalize();
    return {back,wrist,q:new THREE.Quaternion().setFromUnitVectors(back,axis)};
  });
  const {position,normal,skinIndex,skinWeight,_mask}=g.attributes;
  const index=new Int32Array(position.count).fill(-1);
  const body=v(), limb=v(), point=v(), rel=v(), N=v(), spin=new THREE.Quaternion();
  const pos=[], rest=[], norm=[], tri=[];
  const seen=new Map();
  for (let i=0;i<position.count;i++) {
    if (_mask.getX(i)<.5) continue;
    point.set(0,0,0);
    body.fromBufferAttribute(position,i);
    if (fit?.one && body.x>0) continue;
    limb.copy(body).applyMatrix4(mesh.bindMatrix);
    let weight=0;
    for (let j=0;j<4;j++) {
      const w=skinWeight.getComponent(i,j), m=frames[skinIndex.getComponent(i,j)];
      if (!w || !m) continue;
      weight+=w;
      const k=skinIndex.getComponent(i,j), {hand,offsets}=controls[k];
      rel.copy(limb).applyMatrix4(m).multiplyScalar(1000);
      restPos.copy(limb).multiplyScalar(1000);
      if(hand) {
        shift.set(0,0,0); let count=0;
        for(const {p,d} of offsets){
          const f=1/(65+p.distanceToSquared(restPos))**2;
          count+=f; shift.addScaledVector(d,f);
        }
        rel.addScaledVector(shift,1/count);
      }else if(offsets.length){
        const {axis,d}=offsets[0];
        rel.addScaledVector(d,clamp(restPos.sub(joints[k]).dot(axis),0,1));
      }
      point.addScaledVector(rel,w);
    }
    if (weight<.999) continue;
    const key=body.x+','+body.y+','+body.z;
    if (seen.has(key)) { index[i]=seen.get(key); continue; }
    point.multiplyScalar(1/weight);
    const {wrist,back,q}=turn[body.x>0?0:1];
    rel.subVectors(point,wrist);
    const k=smoothstep(rel.dot(back),-24,54);
    if (k>0) point.copy(rel.applyQuaternion(spin.identity().slerp(q,k))).add(wrist);

    if (carry && body.x<0) {
      // Give the swivel room under the heel of the palm before smoothing.
      const hollow=(1-smoothstep(Math.abs(point.z-450),7,56))*(1-smoothstep(Math.abs(point.x),14,52));
      point.y-=37*hollow*(1-smoothstep(point.y,-14,8));
    }
    index[i]=pos.length/3;
    seen.set(key,index[i]);
    pos.push(point.x,point.y,point.z);
    rest.push(1000*body.x,1000*body.y,1000*body.z,0);
    N.fromBufferAttribute(normal,i);
    norm.push(N.x,N.y,N.z);
  }
  const I=g.index.array;
  for (let i=0;i<I.length;i+=3) {
    const a=index[I[i]], b=index[I[i+1]], c=index[I[i+2]];
    if (a>=0 && b>=0 && c>=0 && a!==b && b!==c && c!==a) tri.push(a,b,c);
  }
  if (!tri.length) return null;
  smooth(pos,tri,2,seat);
  const raw=new THREE.BufferGeometry();
  raw.setIndex(tri);
  raw.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  raw.setAttribute('cloth',new THREE.Float32BufferAttribute(rest,4));
  raw.setAttribute('faceDir',new THREE.Float32BufferAttribute(norm,3));
  raw.computeVertexNormals();
  const result=curvedMesh(raw,2);
  smooth(result.attributes.position.array,result.index.array,4,seat);
  fingertip(result,mesh,seat);
  smooth(result.attributes.position.array,result.index.array,2,seat);
  restore(result,raw,seat);
  result.computeVertexNormals();
  record?.(index,result);
  if (raw!==result) raw.dispose();
  return result;
}

// The Sniper's real skin ends in two 40-edge open rings just inside
// the smock. Sew each ring into a turned cuff, gathered at the elbow.
function sleeves(g,fit) {
  const P=g.attributes.position, I=g.index.array;
  const index=Array.from(I), pos=Array.from(P.array);
  const rest=Array.from(g.attributes.cloth.array), norm=Array.from(g.attributes.faceDir.array);
  const edges=new Map();
  for (let i=0;i<I.length;i++) {
    const a=I[i], b=I[i+(i%3===2?-2:1)], k=Math.min(a,b)*P.count+Math.max(a,b);
    if (!edges.delete(k)) edges.set(k,[a,b]);
  }
  const open=new Map(edges.values());
  for (const side of (fit?.one ? ['r'] : ['l','r'])) {
    const left=side==='l', {axis,wrist}=arm(side,false,fit);
    const u=v(0,1,0).cross(axis).normalize(), w=axis.clone().cross(u);
    const centre=wrist.clone().addScaledVector(u,left?1:-5).addScaledVector(w,4);
    const start=[...open.keys()].find(i=>(fit ? g.attributes.cloth.getX(i)>0 : P.getZ(i)>130)===left);
    if (start==null) return null;
    const lip=[];
    let a=start;
    do {
      lip.push(a);
      a=open.get(a);
      if (a==null || lip.length>100) return null;
    } while(a!==start);
    const n=lip.length, step=-2*Math.PI/n;
    let c=0,s=0;
    const d=v();
    for (let i=0;i<n;i++) {
      d.fromBufferAttribute(P,lip[i]).sub(centre);
      const t=Math.atan2(d.dot(w),d.dot(u))-i*step;
      c+=Math.cos(t); s+=Math.sin(t);
    }
    const phase=Math.atan2(s,c);
    // Tailor the turned edge around the loaded wrist, whose centre and
    // width change with the grip. Follow its convex section with a few
    // millimetres of ease, fading into the full sleeve before the folds.
    const contour=lip.map((_,i)=>{
      const a=phase+i*step;
      const dir=v().addScaledVector(u,Math.cos(a)).addScaledVector(w,.95*Math.sin(a));
      const width=dir.length();
      dir.normalize();
      let edge=0;
      for (let j=0;j<P.count;j++) {
        if ((g.attributes.cloth.getX(j)>0)!==left) continue;
        d.fromBufferAttribute(P,j).sub(centre);
        if (Math.abs(d.dot(axis)-21)<7) edge=Math.max(edge,d.dot(dir));
      }
      return clamp((edge+3.4)/width-32,-12,5);
    });
    // Smooth across neighbours to avoid imprinting the angular envelope
    // of an individual wrist vertex on the outer seam.
    const opening=contour.map((r,i)=>(6*r+
      4*(contour[(i+1)%n]+contour[(i+n-1)%n])+
      contour[(i+2)%n]+contour[(i+n-2)%n])/16);
    // A tucked elbow stacks the cloth more tightly than an extended
    // arm. Overlap short buckles on the inside, leave long valleys on
    // the taut side. Use the fitted elbow for length, never move it.
    const reach=clamp(fit.elbow(side).distanceTo(wrist),249,339);
    const flex=1-smoothstep(reach,249,339);
    const buckle=(z,width)=>{
      const f=z/width;
      return Math.exp(-f*f)-.78*Math.exp(-1.7*(f-1.4)*(f-1.4));
    };
    let prev=lip;
    const ring=(t,r,shade,gather=0)=>{
      const next=Array.from({length:n},(_,i)=>{
        const ang=phase+i*step, x=Math.cos(ang), y=Math.sin(ang);
        const wave=.91*Math.sin(5*ang+.34)+.54*Math.cos(3*ang+t*.014);
        const arm=left ? x : -x;
        const inside=.5+.4*y+.18*arm, load=.3+.7*inside;
        const fold=.93*buckle(t-83+7*arm+6*y,11)+
          (.76+.36*arm)*buckle(t-121+19*arm-14*y,14)+
          (.67-.32*arm)*buckle(t-156-24*arm-12*y,15)+
          buckle(t-.73*reach+23*y-21*arm,17)+
          (1+flex*.28)*buckle(t-.94*reach+26*arm+16*y,13);
        const ridge=.44*Math.sin(3*ang+.012*t)+.28*Math.cos(5*ang-.019*t);
        const ease=1-smoothstep(t,25,64);
        const R=r+opening[i]*ease+wave*(1-.57*ease)+
          gather*(fold*load*(1+.44*flex)+ridge);
        const h=t+1.7*x-1.35*y+gather*(.67*Math.cos(3*ang)+.33*arm);
        d.copy(centre).addScaledVector(u,x*R).addScaledVector(w,.95*y*R).addScaledVector(axis,h);
        const k=pos.length/3;
        pos.push(d.x,d.y,d.z);
        norm.push(x,y,0);
        rest.push(36*x,36*y,t,shade);
        return k;
      });
      for (let i=0;i<n;i++) {
        const j=(i+1)%n;
        index.push(prev[j],prev[i],next[i], prev[j],next[i],next[j]);
      }
      prev=next;
    };
    ring(50,24,.24);
    ring(51,29,.32);
    ring(43,31,.38);
    ring(25,31.5,.50);
    ring(21,32,.69);
    ring(19.4,34,.94);
    ring(20,36,1.08);
    ring(22,37,1.05);
    ring(26,37.5,.87);
    ring(41,38,.98);
    ring(57,40,1.04);
    ring(61,39,.77);
    ring(64,39,.52);
    ring(68,43,.79,.65);
    for (let i=0;i<=48;i++) {
      const t=72+6*i;
      const gathering=(2.5+2.1*smoothstep(t,85,236))*(1-.69*smoothstep(t,278,335));
      // Cloth first compresses at the crook, then fills out towards
      // the upper arm. Preserve the turned silhouette to the end ring.
      const crook=(t-reach-6)/31;
      ring(t,46+20*smoothstep(t,80,352)-2.4*Math.exp(-crook*crook),.96,gathering);
    }
  }
  const out=new THREE.BufferGeometry();
  out.setIndex(index);
  out.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  out.setAttribute('cloth',new THREE.Float32BufferAttribute(rest,4));
  out.setAttribute('faceDir',new THREE.Float32BufferAttribute(norm,3));
  out.computeVertexNormals();
  return out;
}

// The stock rests near the shoulder in this view. Let the elbow trail
// the trigger hand and uncompress the heel of the palm. Preserve the
// fitted fingers, thumb and support grip, and the separate field rig.
const shoulder = {
  grasp(side) {
    const hold=grasp(side);
    if (side==='r') hold.wrist.set(-64,-12,-149);
    return hold;
  },
  elbow:side=>side==='l' ? v(138,-265,56) : v(-207,-87,-365)
};

export function makeEyeHands(mesh,fit=shoulder) {
  const g=mesh && (peopleCurves.active.get(mesh) ?? mesh.geometry);
  if (!g?.attributes?._mask || !mesh.skeleton || !g.index) return null;
  const bare=stockSkin(mesh,g,false,null,fit);
  if (!bare) return null;
  const hands=sleeves(bare,fit);
  bare.dispose();
  return hands;
}

export function makeSightHands(mesh) {
  const fit=makeEyeHands(mesh);
  return fit && displaySightHands(mesh,fit);
}
