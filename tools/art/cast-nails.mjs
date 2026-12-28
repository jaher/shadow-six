// Check exposed fingers in the LOD0 bind mesh. Run from the project root.
// The stock hold and sight pose have separate pressure-space checks.
// Geometry here uses m × 1000. Weighted areas are square millimetres.
import { register } from 'node:module';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const root = pathToFileURL(process.cwd()+'/');
register(new URL('tests/unit/resolve-hooks.mjs',root));
const T=await import('three');
const {eachCast}=await import(new URL('tests/unit/actor-fixture.mjs',root));
const {measureHand,handSurface}=await import(new URL('src/art/knuckles.js',root));
const {characters}=JSON.parse(fs.readFileSync('assets/characters/manifest.json'));
const fits={sniper:'no4_sniper',marine:'harpoon_gun',marine_diver:'harpoon_gun',spy_disguise:'walther_p38',driver:'thompson',driver_burns:'thompson',greenberet:'colt1911',sapper:'walther_p38',spy:'walther_p38'};
const names=['index','middle','ring','pinky','thumb'];
const ids=Object.keys(characters).filter(id=>characters[id].runtime!=='dogs'&&new RegExp(process.env.WHO||'.').test(id));
const v=(...x)=>new T.Vector3(...x);
const sm=T.MathUtils.smoothstep, n=(x,p=2)=>+x.toFixed(p), fmt=p=>p.toArray().map(x=>n(x,3)).join(',');
const ang=(a,b)=>T.MathUtils.radToDeg(a.angleTo(b));
// Read the uniform-free distal fits from the material being reviewed.
const plane=handSurface.split('vec4 fitMM = ')[1].split(';')[0];
const fit=[...plane.matchAll(/vec4\(([^()]+)\)/g)].map(m=>m[1].split(',').map(Number));
if (fit.length!==5 || fit.flat().some(x=>!Number.isFinite(x))) throw Error('Cannot read the five fitted plate frames');
function plate(x,y,z,dorsal,j,sc,delta){
 const a=fit[j],lateral=x+a[0]*sc;
 let u=lateral/(a[2]*sc),w=(z+a[1]-.109*delta)/(a[3]*sc);
 u*=1+.075*sm(w,.12,.88);
 w+=(.068+.12*sm(w,-.21,.46))*u*u;
 const rim=Math.hypot(lateral,y+(j===4?8:3))/sc;
 const exposed=sm(dorsal,.06,.65)*(1-sm(rim,10,14));
 const margin=.42*Math.hypot(u,w)+.58*(u**4+w**4)**.25;
 return exposed>.03 ? exposed*(1-sm(margin,.86,1.06)) : 0;
}
const out=[];
function append(measures){
  if(!out.length)console.log(Object.keys(measures).join('\t'));
  console.log(Object.values(measures).join('\t'));
  out.push(measures);
}
await eachCast(ids,async (actor,id)=>{
 const h=await actor(id), mesh=h.parts.LOD0, {skeleton:sk,geometry:g}=mesh, info=characters[id];
 const inv=mesh.bindMatrix.clone().invert();
 const {position:P,normal:N,skinIndex:J,skinWeight:W,_mask:M}=g.attributes,I=g.index.array;
 const point=(name)=>{
  const i=sk.bones.findIndex(b=>b.name===name);
  if(i===-1)throw Error(name+' '+id);
  return v().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).applyMatrix4(inv).multiplyScalar(1000);
 };
 const hand=measureHand(mesh);
 for (const side of ['r','l']){
  const handJoint=joint=>point(joint+'_'+side);
  const palm=handJoint('hand'),knuckle=i=>handJoint(names[i]+'_01');
  const f=knuckle(1).sub(palm).normalize(),s=knuckle(0).sub(knuckle(3)).normalize();
  const normal=f.clone().cross(s).normalize();if(normal.y>0)normal.negate();
  const up=normal.clone().negate();up.x*=Math.sign(palm.x);
  const sig=Math.sign(palm.x);
  const oriented=x=>{x.x*=sig;return x};
  const span=palm.distanceTo(handJoint('middle_04_leaf'));
  const delta=T.MathUtils.clamp(span-207,-23,23),sc=1+.0025*delta;
  const bases=names.map((name,i)=>{
   const digits=['01','02','03','04_leaf'].map(j=>oriented(handJoint(name+'_'+j)));
   const [base,,b,tip]=digits;
   const base0=hand.roots[i],tip0=hand.tips[i];
   const dir=tip0.clone().sub(base0).normalize(),dist=tip.clone().sub(b).normalize();
   const ref=i===4?v(-.27,.83,.57).normalize():hand.up;
   const axis=dir.clone().cross(ref).normalize(), radius=i===3?6.6:i===4?10:8.6;
   return {name,index:i,plateUp:axis.clone().cross(dir),was:0,now:0,before:0,after:0,wrong:0,base,tip,b,ref,dist,base0,tip0,dir,axis,radius,bend:ang(dir,dist),len:b.distanceTo(tip)};
  });
  const locate=i=>oriented(v().fromBufferAttribute(P,i).multiplyScalar(1000));
  let skinVerts=0,clothVerts=0;
  const used=Array.from({length:P.count},(_,i)=>{
    if(P.getX(i)*sig<.3)return null;
    const pp=locate(i);
    if(pp.distanceTo(hand.palm)>245||pp.x<hand.palm.x-120)return null;
    if(M.getX(i)>.5)skinVerts++;else clothVerts++;
    return [pp,oriented(v().fromBufferAttribute(N,i)),M.getX(i)>.5?1:0];
  });
  const group=sk.bones.map(b=>names.findIndex(d=>b.name.startsWith(d+'_')));
  for(let t=0;t<I.length;t+=3){
   const [a,b,c]=[used[I[t]],used[I[t+1]],used[I[t+2]]];if(!a||!b||!c)continue;
   const x=b[0].clone().sub(a[0]),y=c[0].clone().sub(a[0]),area=x.cross(y).length()/8;
   const center=v().add(a[0]).add(b[0]).add(c[0]).divideScalar(3);
   const reach=42+Math.max(...[a,b,c].map(pt=>center.distanceTo(pt[0])));
   const candidate=bases.filter(f=>center.distanceToSquared(f.tip0)<reach*reach);
   if(!candidate.length)continue;
   if(!a[2]&&!b[2]&&!c[2])continue;
   const member=[I[t],I[t+1],I[t+2]].map(i=>group[J.getX(i)]);
   const fine=Math.max(2,Math.ceil(Math.sqrt(area*4/.39)));
   const da=area*4/(fine*fine),point=v(),norm=v(),r=v();
   function measure(wb,wc){
    const wa=1-wb-wc;
    if(a[2]*wa+b[2]*wb+c[2]*wc<=.5)return;
    point.copy(a[0]).multiplyScalar(wa).addScaledVector(b[0],wb).addScaledVector(c[0],wc);
    norm.copy(a[1]).multiplyScalar(wa).addScaledVector(b[1],wb).addScaledVector(c[1],wc);
    const own=member[wa>=wb&&wa>=wc?0:wb>wc?1:2];
    for(const f of candidate){
     r.copy(point).sub(f.tip0);if(r.lengthSq()>42*42)continue;
     const x=f.axis.dot(r),y=f.plateUp.dot(r),z=f.dir.dot(r);
     const up=norm.dot(f.plateUp);
     const oldExposure=sm(norm.dot(f.ref),.05,.8)*(1-sm(Math.hypot(x,y),10,15));
     const old=Math.pow((x/(f.radius*.68))**4+((z+10)/7.8)**4,.25);
     const prev=oldExposure*(1-sm(old,.91,1.06))*da;
     const next=plate(x,y,z,up,f.index,sc,delta)*da;
     f.was+=prev;f.now+=next;
     f.before+=up*prev;f.after+=up*next;
     if(own!==f.index)f.wrong+=next;
    }
   }
   for(let a=0;a<fine;a++)for(let b=0;b<fine-a;b++) {
    measure((a+1/3)/fine,(b+1/3)/fine);
    if(a+b+1<fine)measure((a+2/3)/fine,(b+2/3)/fine);
   }
  }
  for(const f0 of bases) {
    const ftip=f0.tip.clone().sub(f0.b).normalize();
    append({id,group:info.runtime,primary:info.weapon?.primary||'unarmed',fieldFit:fits[id]||'bone',side,digit:f0.name,
     eye:Number(!!h.info?.eyeL),skinVerts,clothVerts,span:n(palm.distanceTo(handJoint('middle_04_leaf'))),
     bindF:fmt(f),bindPalm:fmt(normal),digitUp:fmt(f0.ref),tipForward:fmt(ftip),tipBase:fmt(f0.b),
     dorsalMatch:n(ang(hand.up,up)),tipError:n(f0.tip.distanceTo(f0.tip0)),axisDeg:n(f0.bend),distalLength:n(f0.len),
     beforeMM2:n(f0.was),afterMM2:n(f0.now),wrongMM2:n(f0.wrong,4),Nbefore:n(f0.before/f0.was,4),Nafter:n(f0.after/f0.now,4)});
  }
 }
});
const range=out.map(r=>r.afterMM2);
const lo=Math.min(...range), hi=Math.max(...range);
const bad=out.filter(r=>r.wrongMM2>0);
console.error(out.length,'distal masks,',lo,'to',hi,'mm²,',bad.length,'on the wrong digit');
if(out.length!==ids.length*10 || !(lo>=50 && hi<180) || bad.length) process.exitCode=1;
