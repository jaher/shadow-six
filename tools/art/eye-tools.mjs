// Optional first-person tools, offline only. Dimensions in the +Z weapon
// frame, with x positive to the wearer's left and y up, all millimetres.
import { millsBody } from './eye-mills.mjs';
import { cutterTrim, knifeTrim, millsTrim, packetTrim } from './eye-trim.mjs';
import { softBox } from '../../src/art/surface.js';
import { SphereGeometry, TorusGeometry, CylinderGeometry, BufferGeometry, Color, Float32BufferAttribute, MathUtils, Vector3 } from 'three';
import { grasp } from '../../src/art/field-grip.js';
import { eyeSyringe } from '../../src/art/eye-syringe.js';
import { chargeWeapon } from '../../src/art/demolition-charge.js';
import { makeEyeHands, press } from './sight-fit.mjs';

const v = (...a) => new Vector3(...a);
const { abs, cos, sin, PI, hypot, min, max } = Math;
const steel=0x888e92, blued=0x474b4b, brass=0x947547, bevel=0xc7b283, edge=0xb7babd;

function metalwork() {
  const p=[], normals=[], tint=[], alloy=[], idx=[];
  const col=new Color(), a=v(), b=v();
  function add(pos,n,hex,polish,mat=0) {
    p.push(...pos); normals.push(...n);
    col.setHex(hex); tint.push(col.r,col.g,col.b);
    alloy.push(mat,polish);
  }
  function face(points,hex,polish) {
    const s=p.length/3;
    const [A,B,C]=points;
    a.set(...B).sub(b.set(...A));
    b.set(C[0]-A[0],C[1]-A[1],C[2]-A[2]);
    const n=a.cross(b).normalize().toArray();
    for (const q of points) add(q,n,hex,polish);
    idx.push(s,s+1,s+2);
    if (points.length===4) idx.push(s,s+2,s+3);
  }
  // Axial section, with an optional elliptical guard. Keep breaks in the
  // profile instead of averaging the bevel normal across a hard shoulder.
  function turn(sides,profile,sx=1) {
    for(let j=1;j<profile.length;j++) {
      const [z,r]=profile[j-1], [Z,R,hex=brass,w=.1]=profile[j];
      const base=p.length/3;
      for(let i=0;i<sides;i++) {
        const t=i*2*PI/sides, c=cos(t), s=sin(t);
        const n=a.set((Z-z)*c/sx,(Z-z)*s,r-R).normalize().toArray();
        add([sx*r*c,r*s,z],n,hex,w);
        add([sx*R*c,R*s,Z],n,hex,w);
        const k=base+i*2,l=base+((i+1)%sides)*2;
        if(r)idx.push(k,l,k+1);
        if(R)idx.push(k+1,l,l+1);
      }
    }
  }
  function finish() {
    const g=new BufferGeometry();
    for(const [name,data,size] of [['position',p,3],['normal',normals,3],['color',tint,3],['alloy',alloy,2]]) {
      g.setAttribute(name,new Float32BufferAttribute(data,size));
    }
    g.setIndex(idx);
    return g;
  }
  function addPart(g,hex,polish,mat=0) {
    const {position:P,normal:N}=g.attributes,base=p.length/3;
    for(let i=0;i<P.count;i++)add(a.fromBufferAttribute(P,i).toArray(),b.fromBufferAttribute(N,i).toArray(),hex,polish,mat);
    for(const j of g.index.array)idx.push(base+j);
    g.dispose();
  }
  return { turn,face,finish,addPart };
}

// Bottle handle from our own tools/blender/icons/models/blades.py.
// Match the existing weapons.glb grip origin and +260 mm tip socket.
function handle(z) {
  const u=max(0,min(.87,(57-z)/108));
  return 7.9 + 5.2*max(0,sin(PI*min(1,1.15*u)))**.8;
}

function knife() {
  const g=metalwork();
  const profile=[[-62,0],[-61.7,7.8,brass,.17],[-60.1,9.7,bevel,.34],
    [-58,10.1,brass],[-53,10.1,brass],[-52,9.8,bevel],[-50,8.8,brass],
    [-46,8.2,brass],[-38,8.1,brass]];
  for(let i=13;i>0;i--) {
    const h=57-i*7.2;
    for(const [offset,dr,polish] of [[-2.7,0,.07],[-1.2,.43,.1],[-.4,1.15,.2],[.4,1.15,.28],[1.2,.43,.14],[2.7,0,.09]]) {
      profile.push([h+offset,handle(h+offset)+dr,dr ? brass : 0x6a4a2c,polish]);
    }
  }
  profile.push([54,8.8,brass],[55,9.4,bevel,.32],[57.3,9.4,brass],[58,7.9,bevel,.34],[58.4,5.95,brass],[58.4,0,brass]);
  g.turn(20,profile);
  g.turn(40,[[58,0],[58,6.3,blued],[58.4,6.9,steel,.26],[59.1,7,blued],
    [61.4,7,blued],[62,6.78,steel,.28],[62.3,6.3,blued],[62.3,0,blued]],4.8);
  // Four distinct grind planes. The edge bevel and the ridge run all the
  // way to the point, so a turn of the wrist picks out the moving glint.
  const ring=(z,r,t)=>[[r,0,z],[.91*r,.145*t,z],[.042*r,t,z],[-.042*r,t,z],
    [-.91*r,.145*t,z],[-r,0,z],[-.91*r,-.145*t,z],[-.042*r,-t,z],
    [.042*r,-t,z],[.91*r,-.145*t,z]];
  let rear=ring(62,12.2,3.3);
  for(const [z,r,t] of [[71,12.2,3.3],[78,12.1,3.28],[115,10.4,2.9],[178,6.7,2.23],
    [224,3.5,1.48],[247,1.54,.8],[260,0,0]]) {
    const next=ring(z,r,t);
    for(let i=0;i<rear.length;i++) {
      const j=(i+1)%rear.length, k=i%5;
      const seam=k===0||k===4, ridge=k===2;
      const q=[rear[i],rear[j],next[j]];
      if(r)q.push(next[i]);
      g.face(q,z===71 ? blued : seam ? edge : ridge ? 0x979b9c : steel,seam ? .38 : ridge ? .19 : .08);
    }
    rear=next;
  }
  knifeTrim(g);
  return g.finish();
}

function radial(p,r) {
  const d=hypot(p.x,p.y);
  if (d<r) {
    if(d<1e-5){ p.x=r;p.y=0; }
    else {p.x*=r/d;p.y*=r/d;}
  }
}
function seatKnife(p) {
  if(p.z < -63 || p.z > 82 || abs(p.x)>42 || abs(p.y)>35)return;
  if(p.z>57.4 && (p.x/34)**2+(p.y/7.4)**2<1) p.z=57.4;
  radial(p,(p.z>53 ? 9.4 : p.z<-49 ? 10.1 : handle(p.z)+1.15)+.97);
}

function grip(wrist, paths, elbow, seat) {
  // Keep the little props in their original sockets. When the handle
  // curls into the hand, ease the wrist towards the elbow and point
  // the forearm back along the knuckles without moving a finger pad.
  const root=v(...wrist), base=v(...paths[1][0]).lerp(v(...paths[2][0]),.5);
  const axis=v(...elbow).sub(root);
  const length=axis.length(), reach=base.distanceTo(root);
  axis.normalize();
  // The uncompressed wrist-to-knuckle span of this rig is 112 mm.
  if(reach<88 || root.clone().sub(base).angleTo(axis)>=.7) {
    root.addScaledVector(axis,min(20,max(0,95-reach)));
    const back=root.clone().sub(base).normalize();
    const bend=back.angleTo(axis);
    if(bend>.53) axis.lerp(back,1-.53/bend).normalize();
  }
  return {
    one:true,
    grasp(side) {return side==='r' ? {wrist:root.clone(),paths} : grasp('l','no4_sniper');},
    elbow(side) {return side==='r' ? root.clone().addScaledVector(axis,length) : v(125,-263,40);},
    seat,
  };
}

function holdKnife() {
  return grip([-65,44,-52],[
    [[-25,-13,35],[4,-27,35],[23,-9,34],[14,15,34]],
    [[-25,-16,13],[7,-28,13],[27,-6,12],[13,19,12]],
    [[-25,-15,-10],[7,-27,-10],[24,-7,-11],[11,17,-12]],
    [[-24,-11,-31],[1,-22,-31],[17,-11,-32],[14,11,-33]],
    [[-31,29,-33],[-9,31,-12],[4,38,17],[2,14,46]],
  ],[-177,72,-287],seatKnife);
}

// The hand bake needs the same geometry for contact and ambient occlusion
// as the separate glass and canvas props. Keep all original materials intact.
export function reference(root) {
  const p=[],norm=[],idx=[],tint=[],alloy=[],q=v();
  root.updateMatrixWorld(true);
  root.traverse(m=>{
    if(!m.isMesh||!m.visible)return;
    const g=m.geometry, {position:P,normal:N}=g.attributes, base=p.length/3;
    const {r,g:G,b}=m.material.color;
    for(let i=0;i<P.count;i++){
      q.fromBufferAttribute(P,i).applyMatrix4(m.matrixWorld).multiplyScalar(1000);
      p.push(q.x,q.y,q.z);
      q.fromBufferAttribute(N,i).transformDirection(m.matrixWorld);
      norm.push(q.x,q.y,q.z);
      tint.push(r,G,b);
      alloy.push(0,.1);
    }
    for(let i=0;i<(g.index?.count??P.count);i++)idx.push(base+(g.index?g.index.getX(i):i));
  });
  const out=new BufferGeometry();
  for(const [k,a,w] of [['position',p,3],['normal',norm,3],['color',tint,3],['alloy',alloy,2]]) {
    out.setAttribute(k,new Float32BufferAttribute(a,w));
  }
  out.setIndex(idx);
  return out;
}

// The barrel leaves the fist on the little-finger side. Grip the middle
// of the glass just beyond the flange, with the thumb on the drawn disc.
function holdSyringe(rest=false) {
  // At rest the elbow can hang below the fist. Keep the thumb on
  // the disc as the grip turns out to clear the other shoulder.
  const shift=rest?3:0;
  return grip(rest?[-65,44,-51]:[-79,44,12],[
    [[-24,-12,13-shift],[3,-23,13-shift],[22,-8,13-shift],[10,14,13-shift]],
    [[-23,-15,-9-shift],[6,-24,-9-shift],[24,-6,-9-shift],[11,17,-9-shift]],
    [[-29,-18,-30-shift],[-4,-24,-30-shift],[12,-15,-30-shift],[14,6,-30-shift]],
    [[-31,-15,-51-shift],[-12,-22,-51-shift],[6,-20,-51-shift],[12,-6,-51-shift]],
    [[-32,32,-10],[-23,30,23],[-15,35,55],[2,1,84]],
  ],rest?[-177,72,-286]:[-243,242,70],p=>{
    p.y*=-1; p.z*=-1;
    if(p.z>-32&&p.z<30) radial(p,9.25);
    if(p.z>=30&&p.z<40.6) radial(p,4.9-.2*(p.z-30));
    if(p.z>=40.6&&p.z<71) radial(p,2.05);
    press(p,0,0,-27,21.6,2.5,6,.65);
    press(p,0,0,-49,3.15,3.15,22,2);
    if(p.z< -56) p.z=min(p.z,-74.17+max(0,hypot(p.x,p.y)-10.8)*2);
    p.y*=-1; p.z*=-1;
  });
}

function holdCutters() {
  return grip([-79,47,-150],[
    [[-32,-14,-64],[0,-20,-64],[25,-15,-65],[29,9,-66]],
    [[-33,-15,-86],[3,-20,-86],[31,-13,-87],[28,15,-88]],
    [[-32,-15,-109],[2,-21,-109],[30,-11,-110],[26,12,-111]],
    [[-31,-12,-130],[-4,-19,-130],[17,-16,-131],[26,3,-131]],
    [[-37,29,-132],[-12,39,-111],[9,35,-81],[15,10,-52]],
  ],[-184,75,-378],p=>{
    const s=((p.x/21.45)**6 + (p.y/8.7)**6)**(1/6);
    if(s<1&&s>0&&p.z>-212&&p.z<92){p.x/=s;p.y/=s;}
  });
}
// The common charge body lies flat on both palms during approach.
// The thumbs brace its corners and leave the controls fully exposed.
function holdBundle() {
  return {
    grasp(side) {
      const s=side==='r' ? -1:1;
      const digit=(x,z,x1,z1)=>[[s*x,-26,z],[s*x1,-20,z+31],
        [s*x1,-19,z1-26],[s*(x1-2),-20,z1]];
      return {
        wrist:v(s*116,-40,-93),
        paths:[
          digit(149,10,148,95),digit(123.67,13,122.67,109),
          digit(97.33,10,96.33,99),digit(73,2,71,75),
          [[s*144,-30,-64],[s*151,-2,-58],
            [s*139,24,-52],[s*(s>0?121:124),s>0?48:45,-46]],
        ],
      };
    },
    elbow(side) { return v(side==='r'?-245:245,-163,-333); },
    seat(p) {
      press(p,0,17,50,156,27,90,1);
      press(p,0,68,50,152,24,92,1);
      if(abs(abs(p.x)-90)<12)press(p,90*Math.sign(p.x),42.8,50,7.2,54,93.6,.5);
    },
  };
}

// Scaled from the equipped weapons_b.glb pliers. The two insulated 16 x 14
// grips run from -210 to +90 around the same -100 mm right-hand socket.
function cutters() {
  const g=metalwork();
  function box(x,y,z,w,h,d,r,hex,mat=0) {
    const q=softBox(w,h,d,r,0,1).translate(x,y,z);
    g.addPart(q,hex,.11,mat);
  }
  for(const s of [-1,1]) {
    // A visible metal shank enters both rolled handle collars. The
    // rounded jaws continue to meet at the original +180 mm socket.
    const x=12*s;
    box(x,0,74,12.6,9,41,2.2,blued);
    box(x,0,60,13.3,9.7,1.5,.5,steel);
    // The exposed face of each jaw is shallowly ground toward the seam.
    const jaw=(z,x,w,t)=>[[x-w,0,z],[x-.66*w,-t,z],[x+.72*w,-t,z],
      [x+w,-.7*t,z],[x+w,.7*t,z],[x+.72*w,t,z],[x-.66*w,t,z]];
    let rear=jaw(108,9,8.6,6.8);
    for(const [z,w,t] of [[125,8.2,6.7],[136,7,6.1],[158,7.3,6.1],[173,8,5.5],[180,7,4]]) {
      const next=jaw(z,w+.35,w,t);
      for(let i=0;i<rear.length;i++){
        const j=(i+1)%rear.length, grind=i===0||j===0;
        const q=[rear[i],rear[j],next[j],next[i]];
        if(s===-1){for(let k=0;k<q.length;k++) q[k]=[-q[k][0],q[k][1],q[k][2]];q.reverse();}
        g.face(q,grind?steel:blued,grind?.29:.1);
      }
      rear=next;
    }
    for(let i=1;i<rear.length-1;i++){
      const q=[rear[0],rear[i],rear[i+1]].map(([x,y,z])=>[s*x,y,z]);
      if(s===-1)q.reverse();
      g.face(q,steel,.26);
    }
  }
  cutterTrim(g);
  for(const s of [-1,1]) {
    g.addPart(new CylinderGeometry(11,11,1.8,22).translate(0,s*10.5,100),0x343536,.19);
    g.addPart(new CylinderGeometry(8.5,8.5,2,20).translate(0,s*12,100),steel,.31);
    g.addPart(new CylinderGeometry(6.5,6.5,2.4,6).translate(0,s*14,100),0x575952,.23);
    box(0,s*15.24,100,8,.32,1.4,.14,0x232527);
  }
  return g.finish();
}

// Readied Sapper hand prop. Follow the eight-lobed silhouette and cast
// recesses of our existing inventory art in tools/blender/icons/models/misc.py.
// Keep this unscaled hand model separate from the enlarged airborne model.
function castRadius(z) {
  return 30.5*max(0,1-((z-2)/50)**2)**.45;
}
function mills() {
  const g=metalwork();
  const paint=0x5c6545, dark=0x394029;
  g.turn(24,[[-53,0],[-53,10,brass],[-52,12,bevel,.24],[-43,12,brass],[-43,0,brass]]);
  g.turn(24,[[43,0],[43,15,dark],[45,14,paint],[47,11,blued],[54,11,steel],
    [55,10,blued],[56,9,blued],[60,9,steel],[60,0,blued]]);
  millsTrim(g);
  g.addPart(new CylinderGeometry(1.65,1.65,30,12).rotateZ(PI/2).translate(0,2,52),steel,.25);
  g.addPart(new TorusGeometry(11.2,1.3,8,28).rotateX(.44).rotateY(.17).translate(23,2,50),steel,.39);
  return millsBody(g.finish(),castRadius).rotateX(-PI/2);
}

function holdMills() {
  return grip([-82,57,-46],[
    [[-40,-19,33],[-6,-36,33],[18,-30,32],[32,-8,32]],
    [[-43,-21,9],[-3,-41,9],[23,-34,8],[36,-7,8]],
    [[-40,-20,-13],[-4,-40,-13],[20,-32,-14],[34,-8,-14]],
    [[-34,-17,-34],[-7,-31,-33],[12,-28,-35],[25,-11,-36]],
    [[-48,36,-28],[-13,55,-6],[18,49,12],[28,17,30]],
  ],[-202,86,-273],p=>{
    if(abs(p.z)>=45)return;
    radial(p,castRadius(p.z)+1.28);
    if(p.y>0&&abs(p.x)<18&&p.z>-31) {
      const guard=p.z<28?35.9:35.9-.285*(p.z-28);
      p.y=max(p.y,guard-.060*max(0,abs(p.x)-5.5)**2-.2*max(0,-p.z-22)**2);
    }
  });
}

// LIGHTS OUT palm props. Preserve the two-colour, unlabelled pack and
// small river pebble from the weapons_b.glb source. The cast's airborne
// props retain their own scales for tactical readability.
function packet() {
  const g=metalwork();
  const part=(x,y,z,w,h,d,r,c)=>g.addPart(softBox(w,h,d,r,0,2).translate(x,y,z),c,0);
  part(0,0,0,55,20,85,1.7,0xccbf9e);
  part(0,0,22,57,22,18,1.2,0x752b1f);
  part(0,0,29,57.9,22.9,1,.25,0xb98b55);
  part(0,0,15,57.9,22.9,1,.25,0xb98b55);
  part(0,0,-40,54,20.9,1.6,.35,0x997956);
  packetTrim(g);
  return g.finish().rotateX(-PI/2);
}

function pebble() {
  const g=metalwork(), rock=new SphereGeometry(1,25,18), p=rock.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const wear=.034*sin(7*x+3*y-4*z)*cos(5*y+z)+.013*sin(15*z+9*x);
    const shape=1+wear+.047*x*z-.08*y*z;
    p.setXYZ(i,17.5*x*shape,14.35*y*shape,19.6*z*shape);
  }
  rock.computeVertexNormals();
  g.addPart(rock,0x807566,0);
  return g.finish().rotateX(-PI/2);
}

function holdPacket() {
  // Oppose the thumb across the pack. Keep the web open and the cuff
  // clear as the wrist flexes behind the heel of the palm.
  return grip([-85,41,-37],[
    [[-42,-17,33],[-8,-24,32],[20,-27,32],[38,-6,31]],
    [[-43,-18,11],[-4,-23,10],[24,-25,9],[40,1,7]],
    [[-43,-18,-11],[-6,-24,-11],[23,-25,-12],[39,1,-12]],
    [[-42,-15,-32],[-11,-23,-32],[15,-23,-33],[34,-8,-34]],
    [[-40,29,-14],[-21,42,-1],[-2,37,7],[19,8,13]],
  ],[-168,104,-272],p=>{
    if(abs(p.z)>47)return;
    const t=max(0,min(1,(p.z-1)/10,(39-p.z)/6));
    const d=((p.x/(29.11+1.68*t))**20+(p.y/(11.6+(1.2+.56*max(0,min(1,(abs(p.x)-20)/6)))*t))**20)**.05;
    if(d>0&&d<1) { p.x/=d; p.y/=d; }
  });
}

function holdStone() {
  return grip([-68,43,-61],[
    [[-28,-14,12],[3,-24,12],[21.5,-7,12],[15,13,11]],
    [[-28,-16,-11],[6,-25,-11],[23.5,-5,-12],[15,16,-12]],
    [[-27,-16,-33],[4,-25,-33],[21.5,-8,-34],[11,13,-35]],
    [[-25,-12,-53],[-3,-21,-53],[14.5,-11,-54],[10,8,-55]],
    [[-38,32,-34],[-15,37,-16],[3,33,-2],[16,10,13]],
  ],[-155,119,-293],p=>{
    const d=hypot(p.x/19,p.y/15.85,p.z/21.1);
    if(d>0&&d<1)p.multiplyScalar(1/d);
  });
}


export function toolGeometry(name) {
  if(name==='stone')return pebble();
  if(name==='cig_pack')return packet();
  if(name==='mills_bomb')return mills();
  if(name==='syringe')return reference(eyeSyringe());
  if(name==='time_bomb'||name==='remote_bomb')return reference(chargeWeapon(name.split('_')[0]).root);
  if(name==='wire_cutters')return cutters();
  if(name==='knife')return knife();
  throw Error('No tool model for '+name);
}
export function toolFit(name) {
  if(name==='stone')return holdStone();
  if(name==='cig_pack')return holdPacket();
  if(name==='mills_bomb')return holdMills();
  if(name==='syringe')return holdSyringe();
  if(name==='time_bomb'||name==='remote_bomb')return holdBundle();
  if(name==='wire_cutters')return holdCutters();
  if(name==='knife')return holdKnife();
  throw Error('No grip data for '+name);
}
// Preserve the curl around the hub while the wrist draws back. Expand
// the undersized faces in their own plane, anchored at each centroid.
function syringeCurl(g) {
  const h=31,k=.565;
  const {position:p,cloth:c}=g.attributes;
  const a=v();
  for(let i=0;i<p.count;i++)if(p.getZ(i)>h)p.setZ(i,h+k*(p.getZ(i)-h));
  // Keep the thumb narrower behind the flange than the metacarpal
  // pad. Leave the contacting edge on the plunger in place.
  const ramp=(x,a,b)=>{const t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=-p.getZ(i);
    if (c.getW(i) || z<18 || x<-40 || y>=0) continue;
    const u=ramp(z,18,44),f=ramp(z,41,81);
    const w=.22*u*ramp(x,-40,-20);
    // Bend the dorsal outline over the interphalangeal joint and
    // turn it in toward the nail. The pressing pad remains at rest.
    const dorsal=ramp(-y,15,29)*ramp(x,-40,-20);
    const ridge=1.85*Math.exp(-(((z-46)/7)**2))-.92*Math.exp(-(((z-55)/4.6)**2));
    const pinch=.061*dorsal*ramp(z,30,53)*(1-ramp(z,63,83));
    p.setX(i,x-(w+pinch)*(x+12-17*f));
    p.setY(i,y-w*ramp(-y,9,18)*(y+30-14*f)-dorsal*ridge);
  }
  // Flex the wrist toward the radial side, carrying the cuff with it.
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const t=ramp(-x,39,127);
    // Cup the edge by the little finger toward the palm. Carry
    // the soft side of the sleeve behind the guard's nearer shoulder.
    const edge=ramp(-x,0,50)*ramp(z,-18,34);
    const roll=ramp(-x,60,116)*ramp(z,-43,16);
    const arch=3.7*ramp(y,5,15)*ramp(z,32,49);
    const height=c.getZ(i);
    const seam=c.getW(i) ? 7*ramp(height,32,68)*(1-ramp(height,90,148))*ramp(z,-48,-9) : 0;
    p.setXYZ(i,x+t,y-36*t,z+6*t-16*edge*(1-ramp(-x,82,138))-arch-20*roll-seam);
  }
  // Bend the distal thumb over the nickel face. Retain the
  // underlying hinge length, then relax with the rest of the skin.
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    if (c.getW(i) || z>=-38 || x<-50) continue;
    const f=ramp(-z,38,68), dy=y+9, dz=z+74.2;
    const b=sin(.95), a=cos(.95)-1;
    p.setXYZ(i,x,y+f*(6.8+a*dy-b*dz),z+f*(.59+b*dy+a*dz));
  }
  // The rotated instrument grip squeezes the carpal volume along both
  // diagonals. Restore it in forearm cross sections, carrying the turned
  // cuff on the same taper. Retain the tendons and the little-finger edge.
  const root=v(-95,-92,-19), axis=v(-61,-88,-18).normalize();
  const cross=v(0,0,1).cross(axis).normalize(), radial=axis.clone().cross(cross);
  for (let i=0;i<p.count;i++) {
    a.fromBufferAttribute(p,i).sub(root);
    const t=axis.dot(a);
    if (t < -95 || t > 62) continue;
    const u=a.dot(cross), w=a.dot(radial);
    const k=ramp(t,-95,-55)*(1-ramp(t,-25,62))*ramp(-p.getX(i),37,58);
    const lip=ramp(-t,54,72);
    const width=.43*u+2+6*lip, breadth=.54*w+4-11*lip;
    const heel=ramp(-t,15,58);
    a.addScaledVector(cross,k*(width-5*heel)).addScaledVector(radial,k*(breadth-12*heel)).add(root);
    p.setXYZ(i,a.x,a.y,a.z);
  }
  // Carry the carpal volume into the concealed cut, and leave room
  // for the wrist as it rotates inside the cuff. Guide the wrist and
  // cloth together past the raised collar on the approach.
  for(let i=0;i<p.count;i++) {
    a.fromBufferAttribute(p,i).sub(root);
    const t=axis.dot(a), h=c.getZ(i), u=a.dot(cross), w=a.dot(radial);
    if(t < -42 || t > 80) continue;
    const cloth=c.getW(i);
    const volume=cloth ? .90*(1-ramp(h,27,67)) : ramp(t,-16,9);
    const ease=cloth ? (3.56*ramp(w,7,18)+1.25*ramp(-w,16,26))*(1-ramp(h,40,82)) : 0;
    const turn=ramp(t,-42,-11)*(1-ramp(t,15,65))*ramp(u+w,10,44);
    a.addScaledVector(cross,volume*.115*u-turn)
      .addScaledVector(radial,volume*(.17*w+.9)+ease-3.8*turn).add(root);
    p.setXYZ(i,a.x,a.y,a.z);
  }
  relaxGrip(g);
}

// Relax the carry mesh against several intermediate keys. Only move the
// carry vertices, since the thumb must still arrive at its fitted seat.
function relaxGrip(g, locked=null) {
  const {position:p,cloth:c}=g.attributes,index=g.index.array;
  const a=v(),b=v(),d=v();
  const carry=locked && p.clone(), grip=locked?.attributes.position;
  const keys=locked ? [1,.72,.48,.28,.16,.4,.9,.6] : [1];
  const faces=[];
  const A=(s,i,j,l)=>{
    a.fromBufferAttribute(s,i); b.fromBufferAttribute(s,j); d.fromBufferAttribute(s,l);
    return b.sub(a).cross(d.sub(a)).length();
  };
  for (let i=0;i<index.length;i+=3) {
    const x=index[i],y=index[i+1],z=index[i+2];
    if(c.getW(x)||c.getW(y)||c.getW(z))continue;
    a.fromBufferAttribute(c,x);
    b.fromBufferAttribute(c,y).sub(a);d.fromBufferAttribute(c,z).sub(a);
    const E=b.lengthSq(),F=b.dot(d),G=d.lengthSq();
    faces.push({x,y,z,E,F,G,area0:Math.sqrt(E*G-F*F)});
  }
  const e1=a.clone(), e2=a.clone(), u=a.clone(),j=a.clone(),w=a.clone(),n=a.clone();
  const passes=locked ? 45*keys.length : 77;
  for(let pass=0;pass<passes;pass++) {
    const k=keys[pass%keys.length];
    if(carry) for(let i=0;i<p.array.length;i++)
      p.array[i]=grip.array[i]*(1-k)+carry.array[i]*k;
    g.computeVertexNormals();
    for(const {x,y,z,E,F,G,area0} of faces){
      a.fromBufferAttribute(p,x);
      b.fromBufferAttribute(p,y).sub(a);d.fromBufferAttribute(p,z).sub(a);
      const sum=G*b.lengthSq()+E*d.lengthSq()-2*F*b.dot(d);
      const min=Math.max(.329*area0,sum/(3.99*area0));
      const area=A(p,x,y,z);
      n.copy(b).normalize();
      let deficit=min-area;
      if(deficit<=0) {
        // Preserve the rounded back side of each bent knuckle.
        const norms=g.attributes.normal;
        const limit=.614;
        let lowest=limit;
        let joint;
        for(const i of [x,y,z]) {
          const v=e1.fromBufferAttribute(norms,i).dot(n);
          if(v<lowest){lowest=v;joint=i;}
        }
        if(joint==null)continue;
        deficit=area*(limit-lowest);
        n.multiplyScalar(-lowest).add(e1.fromBufferAttribute(norms,joint));
      }
      a.fromBufferAttribute(p,x);b.fromBufferAttribute(p,y);d.fromBufferAttribute(p,z);
      u.subVectors(b,d).cross(n);j.subVectors(d,a).cross(n);w.subVectors(a,b).cross(n);
      if(min>area && min>.329*area0){
        const inv=2*min/sum;
        e1.subVectors(b,a);e2.subVectors(d,a);
        j.addScaledVector(e1,-inv*G).addScaledVector(e2,inv*F);
        w.addScaledVector(e2,-inv*E).addScaledVector(e1,inv*F);
        u.addVectors(j,w).negate();
      }
      const step=.76*deficit/(u.lengthSq()+j.lengthSq()+w.lengthSq());
      a.addScaledVector(u,step);b.addScaledVector(j,step);d.addScaledVector(w,step);
      p.setXYZ(x,a.x,a.y,a.z);p.setXYZ(y,b.x,b.y,b.z);p.setXYZ(z,d.x,d.y,d.z);
      if(carry) {
        // Project the correction back into the carry key. Limit the
        // amplification near the end where the locked pose dominates.
        const delta=step/max(.28,k);
        for(const [id,dir] of [[x,u],[y,j],[z,w]]) {
          a.fromBufferAttribute(carry,id).addScaledVector(dir,delta);
          // Allow for the glass collar below the curled little finger.
          if(a.z>14 && a.z<29) radial(a,9.58);
          carry.setXYZ(id,a.x,a.y,a.z);
        }
      }
    }
  }
  if(carry) p.copyArray(carry.array);
}

// Same indexed skin in both poses. Keep the pad on the disc and the
// little finger around the narrow socket throughout the turn.
function pendingGrip(mesh,g) {
  const rest=makeEyeHands(mesh,holdSyringe(true)).rotateX(PI);
  const a=v(), b=v(), {smoothstep:ramp}=MathUtils;
  const q=rest.attributes.position, {position:p,cloth}=g.attributes;
  for(let i=0;i<q.count;i++) {
    a.fromBufferAttribute(q,i);
    if(cloth.getW(i)) {
      // Leave 4 mm of room at the inner wrist fold and ease it back
      // into the existing cuff, keeping the opening at the same depth.
      const shear=.86*(a.x+80)-.14*(a.y+54)+.43*(a.z-84);
      const press=4.0*ramp(shear,14,22)*(1-ramp(cloth.getZ(i),33,76));
      a.addScaledVector(b.set(.86,-.14,.43),press);
      const depth=1-ramp(cloth.getZ(i),33,76);
      const trim=2.55*depth*ramp(a.z,95,106)*ramp(shear+press,14,26);
      const fold=1.65*depth*ramp(-a.x,72,88)*ramp(a.z,92,98);
      q.setXYZ(i,a.x-.86*trim,a.y+.14*trim+.89*fold,a.z-.43*trim+.42*fold);
      continue;
    }
    b.fromBufferAttribute(p,i);
    const pad=ramp(-b.z,18,55)*ramp(b.x,-42,-18);
    const little=ramp(b.x,-12,8)*ramp(b.z,9,26)*(1-ramp(b.z,34,61));
    a.lerp(b,max(pad,little));
    q.setXYZ(i,a.x,a.y,a.z);
  }
  relaxGrip(rest,g);
  g.setAttribute('carry',q);
  rest.dispose();
}

export function toolHands(mesh,name) {
  const g=makeEyeHands(mesh,toolFit(name));
  if(name==='syringe'){
    g.rotateX(PI);
    syringeCurl(g);
    pendingGrip(mesh,g);
  }
  if(name==='mills_bomb'||name==='stone'||name==='cig_pack')g.rotateX(-PI/2);
  return g;
}
