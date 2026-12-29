// Rigid eye props. All shape and wear here are packed into the existing
// single indexed weapon in millimetres before the hand contact pass.
import { BoxGeometry, CylinderGeometry, TorusGeometry } from 'three';
import { contour } from '../../src/art/rifle-stock.js';
import { softBox } from '../../src/art/surface.js';

const dark=0x262728, blue=0x444c4f, steel=0x858985, gilt=0x966f37;
const {PI}=Math;
const across=(r,h,n=16)=>new CylinderGeometry(r,r,h,n);
const plate=(w,h,d,r=.65)=>softBox(w,h,d,r,0,1);

export function knifeTrim(g) {
  // Recessed pommel stud with a chamfered brass keeper.
  g.turn(24,[[-63.4,0],[-63.4,3.7,dark],[-63.3,4.1,steel,.32],
    [-62.9,4.4,blue,.18],[-62.8,5.9,gilt,.12],[-62.4,7.2,0xb3925f,.3],
    [-61.6,7.5,gilt,.1],[-61.6,0,gilt]]);
  g.addPart(new BoxGeometry(5.7,.95,.34).rotateZ(.66).translate(0,0,-63.47),dark,.03);
  // Shouldered collar on the long brass ferrule. Darker rings at the
  // base wear more slowly than the ridges that touch the palm.
  for(const z of [-57.1,-54])g.addPart(new TorusGeometry(10,.53,5,24).translate(0,0,z),0x59452e,.17);
  g.turn(24,[[62.05,0],[62.05,5.3,blue],[63.1,4.9,steel,.38],
    [64.4,4.4,blue,.12],[65,3.4,dark],[65,0,dark]],2.54);
}

export function cutterTrim(g) {
  // Rolled heels and an oval shoulder narrowing into the shank. The
  // centre of each grip keeps the original 16 x 14 mm palm section.
  for (const side of [-1,1]) {
    const x=side*12;
    g.addPart(contour([
      [-211,-4.5,4.5,6,3,3],[-209,-7.4,7.4,8.5,5,5],
      [-206,-8.2,8.2,9.2,5.8,5.8],[-199,-8.1,8.1,9.1,5.7,5.7],
      [-185,-6.6,6.6,7.5,4.4,4.4],[-149,-7,7,8,4.95,4.95],
      [-37,-7,7,8,4.95,4.95],[21,-6.5,6.5,7.6,5.2,4.2],
      [42,-7.6,7.6,8.3,4.4,4.4],[51,-8.2,8.2,8.6,4.5,4.5],
      [56,-6.8,6.8,7.8,4,4]
    ],2,3).translate(x,0,0),0x603329,.08,4);
    // Flush heel pin and forged collars. Butt caps are visible under
    // the little finger when the Sapper holds the pliers at rest.
    g.addPart(across(3.9,2.4).rotateX(PI/2).translate(x,0,-210.35),dark,.12);
    g.addPart(across(2.7,1.4).rotateX(PI/2).translate(x,0,-211.36),steel,.19);
    g.addPart(new BoxGeometry(4,.82,.39).rotateZ(side*.69).translate(x,0,-212.11),dark,.01);
    for(const z of [-202,-198,44,49,54]) {
      const r=z<0?9.52:z===49?8.94:8.84;
      const round=z<0?5.64:4.4;
      const collar=[-1,1].map(s=>[z+s*(z===54?2.5:1.15),.68-r,r-.68,r,round,round]);
      g.addPart(contour(collar,1,3).translate(x,0,0),
        z===54?blue:z===-202?0x413327:dark,z===54?.27:.07);
    }
    g.addPart(plate(13,3,34,1.1).translate(x,4.32,79),0x68716f,.22);
    g.addPart(across(2.85,1.1).translate(x,5.92,71),dark,.1);
    g.addPart(across(1.9,1.24).translate(x,6.18,71),steel,.3);
  }
  // The rounded cheeks taper into the ground jaws.
  g.addPart(contour([
    [84,-5,5,15,5,4],[87,-7.5,7.5,20,5.5,4.5],
    [93,-9.8,9.8,22.6,6.5,5],[101,-10,10,22.1,6,5],
    [108,-8.7,8.7,19,5,4.5],[115,-7.5,7.5,17.7,4,4],
    [118,-5.8,5.8,15,4,4]
  ],2,2),blue,.14);
  for (const side of [-1,1])
    g.addPart(new TorusGeometry(11,.72,5,22).rotateX(PI/2).translate(0,10.54*side,100),0x666865,.28);
}

export function millsTrim(g) {
  // The long stamped lever is one swept pressing, with turned edges
  // instead of four disconnected-looking rectangular strips.
  g.addPart(contour([
    [-22,31,33.7,5.5,1.6,1.25],[-20,29.6,34.5,6.5,1.8,1.9],
    [21,29.5,34.5,6.5,1.8,1.9],[28,29,34.1,6.45,1.65,1.8],
    [43,24.5,29.7,6.2,1.6,1.8],[49,21.2,27,6.2,1.5,1.8],
    [55,14.8,22.6,6.15,1.3,1.8],[58,7,19,6.05,1.4,1.9],
    [60,-3.2,15.6,6,1.35,1.8],[63,-3,7.2,5.8,1.25,1.7],
    [64,-2.7,3.6,5.4,1.2,1.6]
  ],2,3),0x656a67,.09);
  for (const side of [-1,1]) {
    g.addPart(across(.61,39,7).rotateX(PI/2).translate(5.2*side,34.23,2),steel,.22);
    g.addPart(across(3.45,4,18).rotateZ(PI/2).translate(10*side,2,52),blue,.12);
    g.addPart(across(2.63,1.18,16).rotateZ(PI/2).translate(12*side,2,52),steel,.34);
  }
  for(const [z,r] of [[-50,12],[-46,12],[48,11],[55,9.8]]) {
    g.addPart(new TorusGeometry(r,.73,5,20).translate(0,0,z),z<0?0x67482b:blue,.18);
  }
  g.addPart(across(8.7,1.6,22).rotateX(PI/2).translate(0,0,-53.2),0x674e2a,.13);
  g.addPart(new BoxGeometry(13.4,1.7,.6).rotateZ(.34).translate(0,0,-54.04),dark,.09);
}

export function packetTrim(g) {
  // Unbranded paper packet. Turned corners, narrow foil slit and a
  // small pressed lozenge in the band, away from the resting thumb.
  for(const s of [-1,1]) {
    g.addPart(new BoxGeometry(51,.48,1.35).translate(0,10.04*s,34.8),0x836a46,.02);
    g.addPart(new BoxGeometry(51,.43,1.25).translate(0,10.11*s,36.2),0xe0cd9d,.04);
    for(const u of [-1,1]) {
      g.addPart(new BoxGeometry(11,.47,1.1).rotateY(.73*u).translate(21*u,10.23*s,38.1),0xa38a64,.02);
      g.addPart(new BoxGeometry(8,.56,8).rotateY(PI/4).translate(13.8*u,11.07*s,22),0xcca86b,.01);
      g.addPart(new BoxGeometry(5,.49,5).rotateY(PI/4).translate(13.8*u,11.41*s,22),0x5f311c,.01);
    }
  }
}
