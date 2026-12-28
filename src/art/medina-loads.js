// Render only, after consolidate has made the original measured batches.
// Keep the karrossa, axle, wheels and load on their authored draw calls.
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';
import { appendCask } from './freight-cask.js';
import { paintedMaterial } from './kit-props.js';

const tau = 2*Math.PI, plain = {r:1,g:1,b:1};

// A padded sack, with a flat contact patch, rounded ends and two ties.
// UVs unwrap round the load and switch to a planar mapping on its ends.
function parcel(b,x,y,z,w,h,d,rot,light) {
  const c=Math.cos(rot), s=Math.sin(rot);
  function point(u,v,t,i,j,k,a,e,shade) {
    return b.vertex(x+u*c+t*s,y+v+h/2,z+t*c-u*s,i*c+k*s,j,k*c-i*s,a,e,plain,shade*light);
  }
  const r=Math.min(d,h)*.185, ring=[];
  let arc=0;
  for (let i=0; i<=4; i++) for (let j=0; j<3; j++) {
    const a=(i+j/2)*Math.PI/2;
    const ny=Math.cos(a), nz=Math.sin(a);
    const dy=(i%4===0 || i%4===3 ? 1 : -1)*(h/2-r)+r*ny;
    const dz=(i%4<2 ? 1 : -1)*(d/2-r)+r*nz;
    if (ring.length) arc+=Math.hypot(dy-ring.at(-1).dy,dz-ring.at(-1).dz);
    ring.push({ny,nz,dy,dz,arc});
    if (i===4) break;
  }
  const count=ring.length;
  const sections = [[-.5,.79,-.89,.66],[-.431,1,-.38,.91],[-.253,1,0,.93],
    [-.235,.94,0,.41],[-.208,.94,0,.39],[-.19,1,0,.93],[0,1,0,1],
    [.19,1,0,.93],[.208,.94,0,.39],[.235,.94,0,.41],[.253,1,0,.93],
    [.431,1,.38,.91],[.5,.79,.89,.66]];
  for (const [u,f,nx,shade] of sections) {
    const p=Math.sqrt(1-nx*nx);
    for (const [j,q] of ring.entries()) {
      const v=point(u*w,q.dy*f,q.dz*f,nx,q.ny*p,q.nz*p,u*w/.55,q.arc/arc*2,shade*(.87+.13*q.ny));
      if (j && u>-.5) b.quad(v-count-1,v-count,v,v-1);
    }
  }
  for (const sign of [-1,1]) {
    const u=sign*w/2, o=point(u,0,0,sign,0,0,0,0,.83);
    for (const [j,q] of ring.entries()) {
      const v=point(u,q.dy*.79,q.dz*.79,sign,0,0,q.dy/.55,q.dz/.55,.66);
      if (j) b.index.push(o,sign>0?v-1:v,sign>0?v:v-1);
    }
  }
}

function beam(b,x1,y1,x2,y2,z,t) {
  const start=b.p.length;
  const length=Math.hypot(x2-x1,y2-y1), c=(x2-x1)/length, s=(y2-y1)/length;
  b.board(0,0,z,length,t,t,0,.68);
  for (let i=start; i<b.p.length; i+=3) {
    for (const v of [b.p,b.n]) {
      const x=v[i], y=v[i+1];
      v[i]=x*c-y*s; v[i+1]=x*s+y*c;
    }
    b.p[i]+=(x1+x2)/2;
    b.p[i+1]+=(y1+y2)/2;
  }
}

// Sweep an annulus about a horizontal axle. The iron tyre meets y = 0
// on both sides. The inner ring captures the twelve spoke ends.
function hoop(b,x,z,r,R,t) {
  const w=t/2, e=.009;
  const profile = [[r,-w],[R-e,-w],[R,e-w],[R,w-e],[R-e,w],[r,w],[r,-w]];
  const n=R>.25 ? 32 : 12;
  for (let j=1; j<profile.length; j++) {
    const [a,h]=profile[j-1], [u,v]=profile[j];
    const l=Math.hypot(u-a,v-h);
    const iron=R>.25 && j>=2 && j<=4, side=iron ? .896 : .39;
    for (let k=0; k<=n; k++) {
      const c=Math.cos(k*tau/n), s=Math.sin(k*tau/n);
      const at=(d,p) => b.vertex(x+d*c,.62+d*s,z+p,c*(v-h)/l,s*(v-h)/l,(a-u)/l,
        side+(d-R+p*.48)*.91,k*Math.max(1,Math.round(R*tau/.58))/n,plain,iron ? .48 : .63);
      const i=at(a,h); at(u,v);
      if (k) b.quad(i-2,i,i+1,i-1);
    }
  }
}

function karrossa(wood,running,iron,bales,p,top) {
  const x=-.19*p.w, axle=x+.1, bed=.6*p.w;
  for (let i=0; i<8; i++) wood.board(x,.85,(i-3.5)*.16,bed,.08,.16,0,.63+.05*Math.sin(i*7));
  iron.board(axle,.62,0,.08,.08,1.59,2,.58,true);
  for (const s of [-1,1]) {
    for (let i=0; i<2; i++) wood.board(x,.95125+i*.1225,.607*s,bed,.1225,.05,0,.72+i*.07);
    for (const sign of [-1,1]) wood.board(x+sign*.638,.967,s*.65,.062,.316,.036,1,.62);
    running.board(axle,.713,.449*s,.185,.194,.102,1,.52);
    const z=.735*s;
    for (let k=0; k<6; k++) {
      const dx=.564*Math.cos(k*Math.PI/6), dy=.564*Math.sin(k*Math.PI/6);
      beam(running,axle-dx,.62-dy,axle+dx,.62+dy,z,.037);
    }
    hoop(running,axle,z,.552,.62,.074);
    hoop(running,axle,z,.037,.091,.124);
    beam(running,.175,.791,1.26,.390,s*.449,.072);
  }
  running.board(1.13,.37,0,.082,.07,.97,2,.53);
  running.board(1.13,.1675,0,.082,.335,.082,1,.55);

  if (bales) {
    // Three touching the deck. Turn the end bale across the cart instead
    // of pushing its corners through the two longitudinal bundles.
    const h=(top-.89)/2;
    const bale = (a,y,z,rot,l) => parcel(bales,x+a,.89+y,z,.87,h,.50,rot,l);
    bale(-.30,0,-.28,0,.95);
    bale(-.30,0, .28,0,.88);
    bale(.46,0,0,Math.PI/2,.95);
    bale(-.25,h,0,.06,1);
  } else {
    const base=wood.p.length, hoops=iron.p.length;
    for (const [a,z] of [[-.42,-.292],[-.42,.292],[.295,0]]) {
      appendCask(wood,iron,x+a,z,.255,.70,3.4*z+.53,12);
    }
    for (let i=base+1; i<wood.p.length; i+=3) wood.p[i]+=.89;
    for (let i=hoops+1; i<iron.p.length; i+=3) iron.p[i]+=.89;
  }
}

export function medinaLoads(group,p,R) {
  const stack=p.variant==='crates_sacks';
  if (!stack && p.variant!=='bale_cart' && p.variant!=='barrel_cart') return group;
  const wood=new Freight(), running=new Freight(), iron=new Freight();
  const cloth=p.variant==='barrel_cart'?null:new Freight();
  const meshes=group.children.filter(m=>m.isMesh);
  // Use the kit's authored coarse indices for sub-centimetre handle,
  // lid and hoop details. The crests, wheel profiles and load tops stay.
  wood.coarse=[]; iron.coarse=[];
  const cargo=meshes.at(-1).geometry;
  cargo.computeBoundingBox();
  const top=cargo.boundingBox.max.y;
  if (stack) {
    const normal=meshes[0].geometry.attributes.normal;
    const cases=[[-.30,-.20],[.05,.25]].map(([x,z],i)=>({
      x:x*p.w,y:0,z:z*p.d,w:.75,d:.60,h:.60,rot:-Math.atan2(normal.getZ(36*i),normal.getX(36*i)),
    }));
    appendCases(wood,cases,R);
    for (const dx of [-.342,.342]) for (const row of [-1,1,0]) {
      const x=.17*p.w+dx, z=-.19*p.d+.212*row;
      parcel(cloth,x,row ? 0 : top/2,z,.65,top/2,.398,.016*(R()-.5),.81+.18*R());
    }
  } else karrossa(wood,running,iron,cloth,p,top);
  const batches=stack ? [wood,cloth] : [wood,running,iron,cloth];
  meshes.forEach((m,i)=>{
    const b=batches[i];
    if (b.coarse) {
      const tri=b.index.map(v=>b.coarse[v] ?? v);
      b.index.length=0;
      for (let j=0; j<tri.length; j+=3) {
        const x=tri[j], y=tri[j+1], z=tri[j+2];
        if (x!==y && x!==z && y!==z) b.index.push(x,y,z);
      }
    }
    b.finish(m);
    m.material=b===cloth ? paintedMaterial('burlap',0xc9b27a,{vertexColors:true}) : freightFinish('fir');
  });
  return group;
}
