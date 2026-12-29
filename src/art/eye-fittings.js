// The exposed faces and silhouette of the close props. Built at bake time,
// in the existing millimetre frame. No separate materials or draw calls.
import { BoxGeometry, CylinderGeometry, LatheGeometry, Vector2 } from 'three';
import { contour } from './rifle-stock.js';
import { softBox } from './surface.js';

const blue=0x343a3f, steel=0x505659, black=0x1d2125, bright=0x737473;
const {PI}=Math;

export function eyeFittings(name,add) {
  const sides=[-1,1];
  function seat(x,y,z,w,h,d,r,finish=blue,tilt=0) {
    add(softBox(w,h,d,r,0,1).rotateX(tilt).translate(x,y,z),finish,0,-1);
  }
  // Turned rings with distinct rolled edges. Leave the bore open.
  function rim(x,y,z,ro,ri,depth,finish,n=20) {
    const edge=Math.min((ro-ri)*.34,depth*.22,.67), h=depth*.5;
    const profile=[[ri,-h+edge],[ri+edge,-h],[ro-edge,-h],[ro,-h+edge],
      [ro,h-edge],[ro-edge,h],[ri+edge,h],[ri,h-edge],[ri,-h+edge]];
    add(new LatheGeometry(profile.map(p=>new Vector2(...p)),n)
      .rotateX(PI*.5).translate(x,y,z),finish,0,.23);
  }
  // A slotted cold-blued head. Rotation around Y chooses the side of
  // the housing. Turn the slot independently to break up mirror pairs.
  function slotted(x,y,z,r,angle,side=0) {
    const q=-side*PI/2;
    const disc=new CylinderGeometry(r,r,.87,16).rotateX(PI/2);
    const cut=new BoxGeometry(1.56*r,.26*r,.26).rotateZ(angle).translate(0,0,-.48);
    add(disc.rotateY(q).translate(x,y,z),bright,0,.27);
    add(cut.rotateY(q).translate(x,y,z),black);
  }
  if (name==='weapon_thompson') {
    // Folded leaf sight. Sloping protective wings frame the open rear
    // aperture in silhouette, above an exposed hinge and the keeper.
    seat(0,55.1,-35,26,3.4,51,1.2,black);
    seat(0,58.2,-43,9,6.7,5.2,1.2,steel);
    rim(0,63.5,-43,5.1,3.05,3.8,steel,24);
    add(new CylinderGeometry(2.9,2.9,29,20).rotateZ(PI/2).translate(0,56.8,-52),steel);
    for (const s of sides) {
      add(contour([
        [-62,55,63,1.3,.8,1.2],[-59,54,68,1.86,1.2,2],
        [-54,53.5,69,1.92,1,1.3],[-24,53.5,68.8,1.9,1,1.2],
        [-18,53,66,1.92,1,1.7],[-9,53,56,1.64,1,.8]
      ],2,3).translate(12*s,0,0),blue,0,-1);
      seat(s*5.4,57,-28,2.4,2.2,33,.75,steel);
      slotted(s*14.5,56.8,-52,2.4,s*.6,s);
      // Rails of the sliding top cover and its split thumb piece.
      seat(s*6.4,50.7,81,2.25,2.6,119,.91,blue);
      seat(s*5.1,55.5,119,5.2,8.8,9.5,2.2,steel);
      for (let j=-1;j<=1;j++) seat(s*5.1,57+j*1.3,114.3,3.85,.56,.72,.23,black);
      // Narrow seams and blued pins across the lower receiver.
      seat(21.94*s,8.8,57,1.8,5.3,229,.83,blue);
      slotted(s*26.96,29,-61,3.55,s*.64,s);
      slotted(s*22.05,33,164,3.28,s*1.12,s);
    }
    seat(0,50,80,11,2.1,111,.73,black);
    seat(0,52,119,14,3.5,9,1.2,blue);
    // A shouldered end plate, with an inset lower tongue instead of the
    // square exposed end of the stock. The lower lip meets the socket.
    add(contour([[-77.7,8,42,15,3,3],[-77,6,44,16.8,3.6,3.7],
      [-76.3,5.9,44.1,16.85,3.3,3.4],[-73,5,45,17.6,3.6,3.6]],1,4),blue,0,-1);
    seat(0,10.7,-77,22,8.5,3.2,1.38,black);
    seat(0,10.3,-78.2,15,4.4,2.8,.86,steel);
    slotted(0,32,-77.78,3.95,-.91);
    return;
  }
  if (name==='weapon_harpoon_gun') {
    // A dark-lipped cap, inset flange and short guide sleeves break the
    // three flat circular ends. Retain both existing shaft landmarks.
    rim(0,30,.25,17.9,13.3,6.8,blue,28);
    rim(0,30,-.75,11.7,9.3,3.3,steel,24);
    slotted(0,30,-.6,5.1,.24);
    seat(0,14.5,3,23,12,20,3.4,blue);
    for (const s of sides) {
      slotted(11.7*s,14.6,2,3.2,.74*s,s);
      rim(14*s,48,81,6.15,4,10,blue);
      rim(14*s,48,100,5.68,4.7,3.4,steel);
      seat(12.3*s,43,87,9.6,11,9.4,2,blue);
      for(const z of [24,174,362,629]) slotted(19.8*s,30,z,2.85,.0015*z+s*.44,s);
    }
    return;
  }
  if (name==='weapon_colt1911' || name==='weapon_walther_p38' || name==='weapon_beretta') {
    const colt=name==='weapon_colt1911', small=name==='weapon_beretta';
    // A full-length round slide, an exposed barrel and an open-top
    // slide need different silhouettes even when the hand covers most
    // of the grip. Keep the slide stop and barrel on the same axes.
    if (!colt) {
      const nose=small?30:56;
      add(contour([
        [-30,11,31,11,3,4],[-27,9,37.3,14.5,6,7],
        [13,9,39,14.5,6.6,8],[nose-5,10,38.4,14.2,5.9,8],
        [nose,10,35.3,13.6,4.7,7]
      ],1,4),blue,0,-1);
      // The muzzle bridge on the shorter pistol encloses the barrel.
      // A separate chamber protrudes from the long pistol's shoulders.
      if (small) {
        add(new CylinderGeometry(8.76,8.76,80,24).rotateX(PI/2).translate(0,24,65),steel);
        add(contour([[146,9,31,12.1,3,6],[151,9.8,34.3,13,3,8],
          [162,10.1,34,12.7,3,8],[164,11,32,11.3,3,7]],1,4),blue,0,-1);
        seat(0,11,135,17,9,52,4,black);
      } else {
        add(contour([[41,13,34,11.7,3,4],[58,12,35,12.2,3,3.5],
          [87,12,34.5,11.9,3,4],[92,13,30,10.7,4,5]],1,3),steel,0,-1);
        add(new CylinderGeometry(8.79,8.79,32,24).rotateX(PI/2).translate(0,24,96),blue);
      }
      for (const side of sides) {
        const end=small?154:110;
        add(contour([
          [21,8,31,2.52,1,1.4],[nose+3,8,small?25:28,2.5,1,1.4],
          [end-7,9,small?25:28,2.3,.86,1.24],[end,10,23,2,.8,1]
        ],1,3).translate(side*11.8,0,0),blue,0,-1);
        if (!small) {
          seat(side*14.3,28,23,1.8,6,16,.86,black);
          seat(side*15.2,28,25,1.3,4.7,9,.52,steel);
        }
      }
    }
    // Separate the radiused crown of the slide from its tapered cheeks.
    // Keep the back of the frame clear of the thumb and hammer serrations.
    const lip=small?-39:colt?-48:-43;
    add(contour([
      [-32,14,31,10.3,1.8,3.4],[-30,12,33,12.7,1.9,3.5],
      [-26,10,33.4,13,1.7,3.8],[-20,10,33.6,12.8,1.9,3.2]
    ],1,3),black,0,-1);
    add(contour([
      [lip,35,38.5,3.9,1,1],[lip+2,32,39.3,4.2,1.2,1.4],
      [-35,24,36.3,3.75,1,2.4],[-29,22,34,4.15,1.1,2.3]
    ],2,3),steel,0,-1);
    const cuts=small?3:5;
    for(let i=0;i<cuts;i++) seat(0,35.7+i*.72,lip-.02,5.6,.44,.6,.14,black);
    for(const s of sides) {
      slotted(s*5.25,28,-31.8,2.55,s*.68,s);
      seat(14.15*s,12.1,small?57:42,1.5,2.6,small?159:129,.54,black);
      seat(13.7*s,30.8,colt?63:small?0:12,1.37,2.1,colt?173:small?41:67,.54,blue);
      // The notched rear blade is a different profile on each pistol.
      const offset=small?5.8:colt?7.5:6.8;
      const top=small?45.3:colt?47.4:46.5;
      add(contour([
        [-22,39,top-.25,offset-3,.56,1.3],[-21.4,38.4,top,offset-2.6,.86,1.8],
        [-16,38,top-.43,offset-2.61,.78,1.45],[-12,38.5,42.2,offset-2.7,.68,1.04]
      ],1,3).translate(s*offset,0,0),blue,0,-1);
    }
    seat(0,39.2,-16.4,small?16.8:colt?26:20.4,4.9,14,1.4,steel);
    slotted(10,23,-32.12,2.35,-.41);
    // Blued thumb paddle with a worn ribbed rim. Keep the profile low
    // enough to clear the wrist on the borrowed pistol grip.
    const pivot=colt?18.5:small?22.5:25.3;
    seat(15.6,pivot,-7,3.8,6.3,23,1.5,blue,-.22);
    slotted(17.47,pivot-1.88,1,2.37,.6,1);
    for(let i=-1;i<=1;i++) seat(17.26,pivot+.86+i*1.18,-11,.91,.62,9,.2,steel,.22);
    if (!colt) {
      rim(0,24,small?163.5:108.7,10.9,8.1,8.2,blue);
      rim(0,24,small?43:119,9.44,8,4.8,steel);
    }
    return;
  }
  if (name==='weapon_no4_sniper' || name==='weapon_lee_enfield') {
    // The curved wooden upper handguard follows the much lower wrist
    // and stock profile. Leave a visible seam before the ferrules.
    for(const [a,b] of [[182,284],[301,580],[598,697]]) {
      add(contour([[a-1,23.6,41,12.9,9,8],[a+2,24.2,43,14.6,12,8.7],
        // Scallop the web of the left thumb around the turned barrel.
        ...(a===301 ? [[319,25,43,13.4,11.9,8.4],[331,28,43,11.5,10.8,6.8],
          [372,28,43,11.5,10.8,6.8],[406,24.2,42.9,14.3,11.8,8.6]] : []),
        [b-2,24.1,42.7,14.4,11,8.5],[b+1,23.6,41.3,13.1,9,8.4]],2,4),0x805133,1,-1);
    }
    for(const z of [174,292,589,706]) {
      add(contour([[z-7,28,43,14.6,12,7],[z-5.5,28,44.6,15.9,13,8],
        [z+5.5,28,44.6,15.9,13,8],[z+7,28,43,14.6,12,7]],1,4),steel,0,-1);
    }
    // Chamfered crown of the bolt and the pair of closing lugs.
    rim(0,34,-45.84,8.5,6.2,2.95,steel,24);
    for(const s of sides) {
      seat(12.3*s,32,-31,3.1,18.5,13,1.1,blue);
      seat(12.4*s,36,-17,6.4,14,24,2.2,steel);
      seat(11*s,39.5,88,2.5,3.6,74,1.12,blue);
    }
  }
}
