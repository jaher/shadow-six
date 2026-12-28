// The same skinned No. 4 hands as in portrait view, posed once in the
// weapon's millimetre frame. No actor, animation clock or live GLB is edited.
import * as THREE from 'three';
import { gripFrames } from './field-grip.js';
import { peopleCurves, curvedMesh } from './curved-mesh.js';
import { measureHand, handFrame, handSurface } from './knuckles.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { addHandGrain, addPortraitGrain, skinGrain } from './portrait-grain.js';

const v = (...a) => new THREE.Vector3(...a);
const { smoothstep, clamp } = THREE.MathUtils;

// Pull the first finger through the guard. The others wrap the small of
// the stock behind it. The support thumb lies outside the front band.
function grasp(side,carry=false) {
  if (side==='r' && carry) {
    // The right hand wraps the fore-end by the forward sling loop
    // while crawling. The little finger goes just ahead of the loop.
    const paths=grasp('l').paths.map(chain=>chain.map(([x,y,z])=>[-x,y-6,z+169]));
    return {wrist:v(-34,-66,391),paths};
  }
  if (side === 'l') {
    const finger = (z,y,x) => [[-22,y-.5,z],[-35,y+27,z-2],[-33.5,y+52,z+1],[x+5,y+68,z+6]];
    return { wrist:v(54,-57,262), paths:[
      finger(375,-37,-20), finger(352,-36,-19), finger(329,-36,-21), finger(308,-36,-21),
      [[37,-23,280],[36,0,299],[30,14,324],[26,22,366]],
    ]};
  }
  const finger = (z,y) => [[-32,y,z],[-18,y-22,z+4],[16,y-18,z+4],[31,y+17,z+5]];
  return { wrist:v(-51,-2,-87), paths:[
    [[-34,-21,1],[-28,-32,26],[-12,-36,29],[7,-36,20.6]],
    finger(-43,-24), finger(-63,-30), finger(-83,-38),
    [[-29,10,-80],[-7,22,-72],[17,23,-57],[31,-7,-28]],
  ]};
}

function arm(side,carry=false) {
  const {wrist} = grasp(side,carry);
  const axis = (side==='l' ? v(138,-265,56) : carry ? v(-125,-245,246) : v(-242,-136,-189)).sub(wrist).normalize();
  return {wrist, axis};
}

// Deflect the soft pads along the rounded section of the wood. Independent
// of the game meshes, whose weapon may currently be stowed or in another LOD.
function press(p, x, y, z, hw, hh, hd, r, tilt=0) {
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

function seat(p) {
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

function smooth(pos, tri, n) {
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
function fingertip(g,mesh) {
  const {position:p,cloth:rest} = g.attributes, n = g.attributes.normal;
  const {tips,roots} = measureHand(mesh);
  const axes=tips.map((tip,j)=>tip.clone().sub(roots[j]).normalize());
  const d=axes[4], f=v();
  const a=v(), b=v(), c=v(), normal=v();
  g.computeVertexNormals();
  for (let i=0;i<p.count;i++) {
    a.fromBufferAttribute(rest,i); a.x=Math.abs(a.x);
    a.sub(tips[4]);
    const t=-a.dot(d), radial=a.addScaledVector(d,t).length();
    // Retain the fingertip pads as the fingers bend around the wood.
    b.fromBufferAttribute(p,i);
    normal.fromBufferAttribute(n,i);
    for (let j=0;j<4;j++) {
      const dir=axes[j];
      f.fromBufferAttribute(rest,i);
      f.x=Math.abs(f.x);
      f.sub(tips[j]);
      const u=-f.dot(dir), dist=f.addScaledVector(dir,u).length();
      const pad=(1-smoothstep(dist,9,14))*(1-smoothstep(u,51,74));
      if (pad && (b.z>130 || j>0)) {
        const tip=1-smoothstep(u,12,34);
        b.addScaledVector(normal,pad*(b.z<130 ? 1.+2.32*tip : (1.-smoothstep(u,24,45))*(.8+1.8*tip)));
      }
    }
    if (b.z<0) {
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
    if (b.z<130) {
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

export function stockSkin(mesh, g, carry=false, record=null) {
  const sk=mesh.skeleton, data=gripFrames(sk,'no4_sniper',carry,side=>grasp(side,carry));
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
    const {axis,wrist}=arm(side,carry);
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
  smooth(pos,tri,2);
  const raw=new THREE.BufferGeometry();
  raw.setIndex(tri);
  raw.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  raw.setAttribute('cloth',new THREE.Float32BufferAttribute(rest,4));
  raw.setAttribute('faceDir',new THREE.Float32BufferAttribute(norm,3));
  raw.computeVertexNormals();
  const result=curvedMesh(raw,2);
  smooth(result.attributes.position.array,result.index.array,4);
  fingertip(result,mesh);
  smooth(result.attributes.position.array,result.index.array,2);
  result.computeVertexNormals();
  record?.(index,result);
  if (raw!==result) raw.dispose();
  return result;
}

// The Sniper's real skin ends in two 40-edge open rings just inside
// the smock. Sew each ring into a turned cuff, gathered at the elbow.
function sleeves(g) {
  const P=g.attributes.position, I=g.index.array;
  const index=Array.from(I), pos=Array.from(P.array);
  const rest=Array.from(g.attributes.cloth.array), norm=Array.from(g.attributes.faceDir.array);
  const edges=new Map();
  for (let i=0;i<I.length;i++) {
    const a=I[i], b=I[i+(i%3===2?-2:1)], k=Math.min(a,b)*P.count+Math.max(a,b);
    if (!edges.delete(k)) edges.set(k,[a,b]);
  }
  const open=new Map(edges.values());
  for (const side of ['l','r']) {
    const left=side==='l', {axis,wrist}=arm(side);
    const u=v(0,1,0).cross(axis).normalize(), w=axis.clone().cross(u);
    const centre=wrist.clone().addScaledVector(u,left?1:-5).addScaledVector(w,4);
    const start=[...open.keys()].find(i=>(P.getZ(i)>130)===left);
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
    let prev=lip;
    const ring=(t,r,shade,gather=0)=>{
      const next=Array.from({length:n},(_,i)=>{
        const ang=phase+i*step, x=Math.cos(ang), y=Math.sin(ang);
        const wave=.96*Math.sin(5*ang+.3)+.46*Math.cos(3*ang+t*.014);
        const fold=Math.sin(t*.13+1.4*x-.7*y)+.68*Math.cos(4*ang+t*.058);
        const R=r+wave*(1+gather*.33)+fold*gather;
        const h=t+1.7*x-1.35*y+gather*Math.cos(3*ang);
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
      ring(t,46+20*smoothstep(t,80,282),.96,2.4+1.9*smoothstep(t,90,252));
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

export function makeSightHands(mesh) {
  const g=mesh && (peopleCurves.active.get(mesh) ?? mesh.geometry);
  if (!g?.attributes?._mask || !mesh.skeleton || !g.index) return null;
  const bare=stockSkin(mesh,g);
  if (!bare) return null;
  const fit=sleeves(bare);
  bare.dispose();
  return displaySightHands(mesh,fit);
}

// A baked pose owns its geometry and material. Only borrow the rig's rest
// measurements for nail and knuckle placement. No bones run in this scene.
export function displaySightHands(mesh,fit) {
  if (!fit || !mesh?.skeleton) return null;
  const out=new THREE.Mesh(fit,finish(mesh));
  out.name='No4:smock';
  return out;
}

function finish(mesh) {
  const hand=measureHand(mesh);
  const mat=new THREE.MeshStandardMaterial({ name:'No4:serge', roughness:.76 });
  mat.userData.weather=new THREE.Vector2();
  mat.customProgramCacheKey=()=>'no4-hand-and-sleeve';
  mat.onBeforeCompile=sh=>{
    sh.uniforms.weather={value:mat.userData.weather};
    sh.uniforms.wristPos={value:hand.palm};
    sh.uniforms.handNormal={value:hand.up};
    sh.uniforms.fingerBase={value:hand.roots};
    sh.uniforms.fingerTip={value:hand.tips};
    sh.uniforms.fibreMap={value:fibreMap()};
    const frame='varying vec3 gripMM; varying vec4 surfaceMM; varying vec3 fieldNormal; varying float metres, openSky;\n';
    sh.vertexShader=frame+'attribute vec4 cloth; attribute vec4 faceDir;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      gripMM=position;
      surfaceMM=cloth;
      fieldNormal=faceDir.xyz;
      openSky=faceDir.w;
      metres=1000.*length(modelViewMatrix[0].xyz);
    `);
    sh.fragmentShader='#define FIXED_GRIP\nuniform vec2 weather;\n'+frame+handFrame+fibreShader+'float bell(float x) { return exp(-x*x); }\n'+
      sh.fragmentShader.replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 mm=surfaceMM.xyz;
        vec3 localP=mm*.001;
        bool skin=surfaceMM.w<.08;
        vec3 w=projectionWeight(normalize(fieldNormal));
        vec4 pattern=triplanarFibre(localP*27.,w);
        vec4 stain=triplanarFibre(localP*5.7,w);
        float grit=pattern.b-.5, relief=0.;
        float thread=pattern.g-.5;
        #ifdef FIELD_GRAIN
          vec4 swatch=scanGrain(localP*(skin?11.7647:8.3333),w);
          thread=mix(thread,swatch.g,.84);
        #endif
        if (skin) {
          // Median bare-hand albedo of the Sniper's own atlas.
          diffuseColor.rgb*=vec3(.579,.304,.184)*(1.+.35*grit+.82*(stain.b-.5));
          diffuseColor.rgb*=vec3(1.,1.-.14*weather.x,1.-.086*weather.x);
          roughnessFactor=.56+.12*grit;
          relief=.000044*grit;
          ${skinGrain}
          ${handSurface}
          // Nail plates live on the outward face of each distal joint.
          // The swept fingers turn through nearly 180 degrees in this
          // pose, so use their measured axes here rather than the palm.
          vec3 a = gripMM;
          bool support = a.z > 130.;
          bool thumb = support ? a.x>0. : a.y > -13.;
          vec3 pole, dorsal, joint;
          float width, halfLen;
          if (thumb) {
            pole = normalize(support ? vec3(-.21,.26,.96) : vec3(.31,-.69,.65));
            dorsal = support ? vec3(.94,.25,.08) : vec3(.58,.21,-.88);
            joint = support ? vec3(23.,21.,344.) : vec3(26.,4.,-48.);
            width=6.68; halfLen=7.43;
          } else if (support) {
            float z = a.z>365. ? 377. : a.z>342.?354.:a.z>321.?330.:311.;
            pole=normalize(vec3(.56,.81,.08));
            dorsal=vec3(-.81,.56,.12);
            joint=vec3(z<320.?-24.:-21.,23.,z);
            width=z<320.?4.6:5.6; halfLen=6.;
          } else {
            float z = a.z> -50.?-39.:a.z> -72.?-62.:-81.;
            pole=normalize(vec3(.45,.9,.03));
            dorsal=vec3(.88,-.42,.12);
            joint=vec3(23., z> -50.?-21.:z> -72.?-26.:-34.,z);
            width=z< -72.?4.7:5.73; halfLen=6.34;
          }
          dorsal=normalize(dorsal-pole*dot(dorsal,pole));
          vec3 edge = cross(pole,dorsal), r=a-joint;
          float depth=dot(r,dorsal), side=dot(r,edge), along=dot(r,pole);
          vec2 uv=(vec2(side,along)-vec2(-.15,.35))/vec2(width,halfLen);
          // Rounded cut free edge, lunula, worn lateral nail folds.
          uv.y+=.18*uv.x*uv.x;
          float border=mix(length(uv),pow(dot(uv*uv,uv*uv),.25),.39);
          float visible=smoothstep(1.,4.,depth)*(1.-smoothstep(12.,15.,depth));
          float plate=1.-smoothstep(.89,1.03,border);
          float fold=bell((border-1.05)*9.)*(1.-.66*smoothstep(-.35,.74,uv.y));
          float crescent=bell((uv.y+.73-.14*uv.x*uv.x)*5.);
          float freeEdge=smoothstep(.45,.77,uv.y-.076*thread);
          float pink=clamp(.49+.24*crescent+.46*freeEdge+.12*grit,0.,1.);
          float nail=plate*visible;
          vec3 nailBed=mix(vec3(.519,.209,.149),vec3(.887,.604,.501),pink);
          nailBed*=1.-.28*bell((uv.y-.74)*13.)*(.8+grit);
          diffuseColor.rgb=mix(diffuseColor.rgb,nailBed,nail);
          diffuseColor.rgb*=1.-visible*.41*fold;
          roughnessFactor=mix(roughnessFactor,.314+.049*thread+.09*freeEdge,nail);
          relief*=1.-.90*nail;
          relief+=visible*(.00016*plate-.000121*fold-.00015*plate*min(1.,uv.x*uv.x));

          // Soft compression folds at the thumb and the heel of the hand.
          float arch=along+(thumb?15.:12.)+.031*side*side+.89*thread;
          float bend=bell(arch/6.)*bell(side/10.)*smoothstep(-3.,4.,depth);
          float lines=bell(arch*1.24)+.6*bell((arch-2.1)*1.73)+.38*bell((arch+1.85)*1.87);
          float crease=lines*bend;
          if (!support) {
            vec3 w=a-vec3(-37.,4.,-88.);
            float u=w.x-.54*w.z+.12*w.y;
            float foldY=w.y-.71*u+.006*u*u+.29*thread+.80*sin(.081*w.z);
            float skinPatch=bell((w.z+7.)/21.)*bell((w.x+4.)/23.);
            float lines=bell((foldY-4.)/1.6)+.63*bell((foldY-9.)/1.22)+.32*bell((foldY-13.)/1.);
            crease+=skinPatch*lines;
            float arc=a.x+3.+.53*(a.z+78.)+.014*(a.y-13.)*(a.y-13.)+.61*thread;
            float fold=(.51*bell(arc/1.04)+.64*bell((arc-3.2)/.91)+.55*bell((arc+2.3)/1.13));
            crease+=fold*bell((a.y-19.)/15.)*bell((a.z+78.)/17.);
            float cord=a.y-17.+.32*a.x+.28*(a.z+75.);
            relief+=.00061*bell(cord/4.45)*bell((a.x+22.)/18.);
            float h=w.x-23.+.22*w.z+.52*thread;
            crease+=bell((w.z-12.)/28.)*smoothstep(2.,17.,w.y)*
              (.59*bell(h/1.06)+.45*bell((h+3.1)/.91)+.37*bell((h-3.8)/.71));
            float vein=bell((u+4.-4.*sin(w.z*.095))/2.68)*smoothstep(1.,16.,w.y);
            diffuseColor.rgb*=1.-vec3(.204,.068,.08)*vein;
            relief+=vein*.00042;
          }
          float soil=smoothstep(.015,.4,(stain.b-.53)+.58*grit);
          diffuseColor.rgb*=vec3(.97,.935,.92)*(1.-vec3(.07,.285,.26)*bend-.24*crease-.35*soil);
          roughnessFactor+=.068*soil-.042*bend;
          relief+=.000026*thread-.000153*crease;
        } else {
          float a=atan(mm.y,mm.x), z=mm.z;
          float under=bell((z-21.)/4.7)+bell((z-61.)/5.6);
          float seam=bell((z-27.4)/1.55)+bell((z-55.)/1.35);
          float fine=1.-smoothstep(1.3,4.7,length(fwidth(mm)));
          float stitch=seam*smoothstep(-.11,.33,cos(a*54.))*fine;
          float fade=clamp(.37*(stain.b-.5)+.22*grit,-.26,.25);
          diffuseColor.rgb*=vec3(.034,.045,.021)*surfaceMM.w*
            (1.+.84*thread+fade+.17*under-.32*seam+.94*stitch);
          float dust=weather.y*smoothstep(.43,.68,stain.b);
          float frost=weather.x*smoothstep(.54,.77,pattern.b)*max(0.,fieldNormal.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.176,.112,.058),.27*dust);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.67,.73),.17*frost);
          roughnessFactor=.83-.16*thread+.05*grit;
          relief=.00062*thread-.00072*seam+.00114*stitch;
        }
        roughnessFactor=clamp(roughnessFactor,.28,.96);
        diffuseColor.rgb*=.115+.885*openSky;
        normal=bumped(normal,-vViewPosition/metres,relief);
      `);
    addPortraitGrain(sh);
    addHandGrain(sh);
  };
  return mat;
}
