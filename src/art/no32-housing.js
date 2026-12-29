// The No.32 close assembly, in millimetres. Keep both rotations and the
// glass seating surface in the No.4's original frame. One indexed batch.
import { BoxGeometry, Color, CylinderGeometry, LatheGeometry, Vector2, Vector3 } from 'three';
import { softBox } from './surface.js';

const {PI,cos,sin}=Math;
const dark=0x181b1b, blue=0x383f45, steel=0x555b5f, grey=0x80817d;
const line=profile=>profile.map(([r,z])=>new Vector2(r,z));

// Cut the flutes in a continuous rolled edge. Sink the first and last
// stations into the supporting sleeve. Keep a narrow flat on each rib.
function knurl(inner,depth,lo,hi,teeth) {
  const stations=[[inner,lo],[inner+depth,lo+.42],[inner+depth,hi-.42],[inner,hi]];
  const g=new LatheGeometry(line(stations),teeth*4);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    if((i%4===1 || i%4===2) && Math.floor(i/4)%4<2) {
      const k=1-.57*depth/(inner+depth);
      p.setXYZ(i,p.getX(i)*k,p.getY(i),p.getZ(i)*k);
    }
  }
  g.computeVertexNormals();
  return g;
}

function ocular(add) {
  // Radius, axial station, colour and local burnish. The internal recess
  // fits the 18.65 x 3.991 mm live convex glass. The clear radius at
  // the field stop stays 17 mm. A shallow slope across the face draws
  // a broad, moving reflection around the rim.
  const shell=[
    [14,-54],[17.27,-66],[17.3,-89],[19,-91.3],[19,-94.8],[18.5,-95.5],
    [17.45,-96.35],[17,-99.65],[17.1,-100.14,blue,.18],
    [17.36,-100.42,steel,.43],[17.56,-100.42,blue,.25],
    [17.68,-100.25],[18.18,-100.25],
    [18.32,-100.72,blue,.24],[18.52,-100.91,steel,.44],
    [18.76,-100.97,blue,.21],[19.45,-101.15,blue,.33],
    [20.26,-101.29,blue,.25],[20.46,-101.21,steel,.53],
    [20.61,-101.02,grey,.61],[20.64,-100.48],[20.77,-100.29],
    [20.97,-100.29],[21.14,-100.64,blue,.25],
    [21.28,-101.28,steel,.38],[21.63,-101.52,blue,.32],
    [22.04,-101.69,blue,.26],[22.49,-101.66,steel,.42],
    [22.8,-101.52,0x947b5a,.63],[22.96,-101.24,steel,.53],
    [22.96,-95.7,blue,.17],[22.81,-95.4,steel,.31],[22.57,-95.28],
    [22.45,-94.94],[22.46,-94.56],[22.66,-94.43,steel,.34],
    [22.7,-93.66,blue,.18],[22.31,-93.41],[22.31,-92.94],
    [22.61,-92.67,steel,.28],[22.65,-77,blue,.16],
    [22.25,-76,steel,.23],[21.7,-75.5,blue,.18],[21.7,-63,blue,.13],
    [21.35,-60,blue,.21],[20.5,-58,blue,.12],[17.8,-53,blue,.23],
    [16,-52,steel,.34],[15.5,-51,blue,.07]
  ];
  const g=new LatheGeometry(line(shell),120);
  const p=g.attributes.position, c=new Color();
  add(g,dark,6);
  const {alloy,color}=g.attributes;
  for(let i=0;i<p.count;i++) {
    const j=i%shell.length;
    const [radius,z,tint=dark,polish=.025]=shell[j];
    const sector=Math.floor(i/shell.length);
    // Two opposed notches for the retaining tool. Give each a dark
    // floor and a warm rubbed edge, with no coplanar overlay.
    const t=sector%60;
    const slot=j>=13 && j<=19 && t>=49 && t<=50;
    const nick=j>=14 && j<=18 && t===48;
    if(t>=48 && t<=51) {
      const inset=[.73,.05,-.05,-.73][t-48];
      const a=(sector+inset)*PI/60;
      p.setXYZ(i,radius*sin(a),z+(slot?.54:0),radius*cos(a));
    }
    c.setHex(slot?0x221d18:nick?0x755940:tint);
    color.setXYZ(i,c.r,c.g,c.b);
    alloy.setXY(i,6,slot?.06:nick?.48:polish);
  }
  g.computeVertexNormals();
  g.rotateX(PI/2).translate(0,95,0);
  const seal=[[17.59,-100.21],[17.65,-100.52],[17.8,-100.66],
    [18.03,-100.66],[18.18,-100.5],[18.2,-100.2]];
  add(new LatheGeometry(line(seal),96).rotateX(PI/2).translate(0,95,0),0x222322,5);
  add(knurl(22.8,.63,-101.14,-95.38,116).rotateX(PI/2).translate(0,95,0),steel,6,.31);
  stamp(add);
}

// A small, plain No.32 on the instrument tube, away from the eye.
// Each struck line follows the barrel and seats into the metal.
function stamp(add) {
  const paths=[
    [[0,0],[0,2.9],[1.65,0],[1.65,2.9]],
    [[2.45,1.2],[2.45,.23],[3.56,.23],[3.56,1.2],[2.45,1.2]],
    [[4.23,.05],[4.23,.26]],
    [[5.21,2.9],[6.75,2.9],[6.92,2.58],[6.92,1.87],[6.62,1.48],
      [6.92,1.15],[6.92,.28],[6.6,0],[5.18,0]],
    [[6.62,1.48],[5.88,1.48]],
    [[7.72,2.49],[8.02,2.9],[9.03,2.9],[9.36,2.57],[9.36,1.88],
      [7.72,.29],[7.72,0],[9.42,0]]
  ];
  for(const path of paths)for(let j=1;j<path.length;j++) {
    const [a,b]=path[j-1], [x,y]=path[j];
    const angle=Math.atan2(y-b,x-a), len=Math.hypot(y-b,x-a);
    add(new BoxGeometry(len+.06,.25,.28).rotateZ(angle)
      .translate(.5*(a+x)-4.71,.5*(b+y)-1.4,-21.71)
      .rotateY(-PI/2).rotateZ(.72).translate(0,95,-69.16),0xaea48c,0,.06);
  }
}

function dials(add) {
  for(const side of [false,true]) {
    const put=(g,c,wear=0)=>{
      if(side)g.rotateZ(PI/2);
      add(g.translate(0,95,80),c,0,wear);
    };
    put(knurl(14.81,.86,25.3,30.7,44),blue,.14);
    for(let i=0;i<28;i++) {
      const long=i%4===0;
      put(new BoxGeometry(long?.72:.48,long?3.62:1.88,.29)
        .translate(0,long?21.82:22.56,11.02).rotateY(i*PI/14),0xc4b995);
    }
    const profile=[[0,33.66],[10.78,33.66],[11.23,33.42],[11.51,32.89],[11.51,32.65]];
    put(new LatheGeometry(line(profile.reverse()),28),blue,.14);
    for(let i=0;i<3;i++) {
      const a=i*PI*2/3;
      put(new CylinderGeometry(1.62,1.85,.7,12).translate(0,33.77,7.4).rotateY(a),grey,.23);
      put(new BoxGeometry(2.86,.31,.49).rotateY(.47).translate(0,34.12,7.4).rotateY(a),dark);
    }
  }
}

function action(add) {
  const block=(x,y,z,w,h,d,r,c)=>add(softBox(w,h,d,r,0,1).translate(x,y,z),c,0,-1);
  const disc=(r,depth,z,c)=>add(new CylinderGeometry(r,r,depth,32)
    .rotateX(PI/2).translate(0,34,z),c,0,.18);
  // Cocking piece and recessed screw within the No.4's existing ring.
  add(new CylinderGeometry(14,14,9,24).rotateX(PI/2).translate(0,28,-30),blue);
  block(0,32.5,-35,24,27,20.5,3.45,blue);
  disc(6.68,2.41,-45.39,dark);
  disc(5.36,1.71,-46.54,steel);
  block(0,34,-47.47,9.1,1.35,.45,.16,dark);
  for(let i=0;i<4;i++)block(0,45.28-1.32*i,-44.45,16,.96,2.8,.34,steel);
  block(-20,34,-5,6,30,50,3,blue);
  add(new CylinderGeometry(5,5,4,18).rotateZ(PI/2).translate(-24,36,-12),grey);
  add(new BoxGeometry(1.2,1.4,7).rotateX(.55).translate(-26,36,-12),dark);
  // Folded sight, pivot and shoulders under the mount.
  block(0,42.7,-10,31,5,28,1.7,steel);
  block(0,46.1,-9,19,3.2,22,1.1,blue);
  block(0,47.64,-8,8,.86,17,.32,dark);
  add(new CylinderGeometry(3,3,34,16).rotateZ(PI/2).translate(0,45,-19),dark);
  for(const s of [-1,1]) {
    block(12.95*s,45,-10,4.43,9.9,19,1.5,blue);
    add(new CylinderGeometry(2.3,2.74,1.9,14).rotateZ(s*PI/2).translate(17*s,45,-19),grey);
    block(11.1*s,44.55,-20,2.1,6.8,2.9,.71,steel);
  }
  // Turned ferrule follows the swept stem into the round bolt knob.
  const axis=new Vector3(-16,-7,-8).normalize();
  const collar=(r,h,k,c)=>{
    const g=new CylinderGeometry(r,r,h,24);
    g.rotateX(PI/2).lookAt(axis);
    add(g.translate(-42+k*axis.x,29.7+k*axis.y,2+k*axis.z),c,0,.18);
  };
  collar(6.88,6,0,blue);
  collar(7.12,1.23,2.31,steel);
  collar(7.03,.93,-1.55,dark);
}

export function no32Housing(add) {
  ocular(add);
  dials(add);
  action(add);
}
