import { MathUtils } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { prepareTrap } from '../../src/render/eye-trap.js';

export async function loadTrapGrip(bare=false) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const data=readGlbArrayBuffer(new URL('../../assets/characters/weapons/eye-time_bomb.glb',import.meta.url));
  const {hands,gun,landmarks}=unpackAssembly(await loader.parseAsync(data,''));
  const part={};
  prepareTrap(part,hands,gun,landmarks,bare);
  return part;
}

// Independent, millimetre-space evaluation of the vertex shader. Use
// circular radii here instead of the shader's small-angle form.
const S=MathUtils.smoothstep;
export function poseHand(rest,normal,positions,normals,settle,jaw,guide,leaf,tuck=0) {
  for (const sign of [-1,1]) {
    const push=Math.max(0,sign*(guide?.w || 0));
    const touch=settle.x,open=MathUtils.lerp(settle.y,.72,push),away=settle.z*(1-push);
    const relax=S(open,.22,.66), palm=relax*(1-push), roll=.925*relax-.31*palm;
    const peel=S(open,.72,1), bend=1-S(open,.03,.60);
    const rotate=(y,z,a)=>[y*Math.cos(a)-z*Math.sin(a),y*Math.sin(a)+z*Math.cos(a)];
    const wrist=(y,z,a=roll)=>{
      if (!a || z>=5) return [y,z];
      const h=Math.min(43,5-z), pivot=27+43/a;
      const [v,w]=rotate(y-pivot,z-5+h,h*a/43);
      return [v+pivot,w+5];
    };
    const [wy,wz]=wrist(40,-93);
    for (let i=0;i<positions.count;i++) {
      const px=rest.getX(i),py=rest.getY(i),pz=rest.getZ(i);
      const side=Math.sign(px), pull=away-side*.52*away*(1-away);
      if (side!==sign) continue;
      const arm=(Math.abs(px)-116)*.39-(py+40)*.37-(pz+93)*.84;
      const span=guide ? Math.hypot(guide.x,guide.z) : 0;
      const stroke=push*S(span,35,340);
      const hover=Math.max(0,-side*(guide?.w || 0))*Math.min(9,.22*span);
      const carry=.12*stroke*(1-S(arm,45,180));
      const drawIn=Math.max(0,side*tuck);
      const hinge=S(arm,-28,45)*(.23*touch-.10*pull-.445*roll-carry)-(.27+.34*roll)*S(arm,20,260)
        -.32*drawIn*S(arm,3,112);
      const tail=S(arm,65,350);
      const tilt=roll+.21*palm*MathUtils.clamp((py+20)/58,0,1);
      const heel=tilt*MathUtils.clamp((5-pz)/43,0,1);
      let across=side*px, web=py;
      const h=MathUtils.clamp(py+8,0,35), curl=(.28-.239*peel)*palm,joint=curl*h/35;
      if (joint) {
        const pivot=132-35/curl;
        [across,web]=rotate(across-pivot,py+8-h,joint);
        across+=pivot;
        web-=8;
      }
      let x=side*(428-across+8*peel-38*pull+34*tail);
      let y=-web,z=pz,angle=0;
      const fan=.195*palm*peel;
      if(fan && h) {
        const radius=35/fan;
        [y,z]=rotate(web+8-h,pz+55-radius,h/radius);
        y=8-y;
        z+=radius-55;
        angle-=h/radius;
      }
      if (z>14 && bend) {
        const d=z-14,arc=Math.min(d,61*(1-.5*S(jaw,0,.17)));
        const radius=61/Math.PI*(1/bend-1);
        angle=Math.PI*arc*bend/61;
        [y,z]=rotate(y+1.7*bend*S(z,14,28)+radius,d-arc,angle);
        y-=radius;
        z+=14;
      }
      if (pz>28 && open>.48) {
        const id=+(across>82)+ +(across>110)+ +(across>136);
        const flex=[.21,.173,.143,.125][id]*S(open,.48,.63)*(1-push)*(1+2.3*peel*(1-push));
        const flexAt=(center,span,theta)=>{
          if (pz<=center || !theta) return;
          const length=Math.min(span,pz-center);
          const radians=theta*length/span;
          const axis=17-span/theta;
          [y,z]=rotate(y-axis,z-center-length,radians);
          y+=axis;
          z+=center;
          angle+=radians;
        };
        flexAt([53,70,75,69][id]-7,14,flex*.49);
        flexAt([37,46,49,46][id]-8,16,flex);
      }
      if (pz< -17) z+=4.25*S(py,-12,7)*(1-relax);
      [y,z]=wrist(y,z,tilt);
      [y,z]=rotate(y-wy,z-wz,hinge);
      y+=wy+48*peel+96*pull+hover;
      z+=wz-32*peel-395*pull-(112+42*roll)*tail;
      const turn=side*((.71*stroke+.31*palm)*(1-.49*tail)-.31*drawIn*S(arm,28,155));
      if (turn || push) {
        const draw=stroke*(1-S(arm,135,265)), sleeve=S(arm,30,161), cuff=S(-pz,46,138);
        z-=draw*(58*sleeve+28*cuff);
        y-=draw*(33*sleeve+8*cuff);
        [x,z]=rotate(x-side*313,z,turn);
        x+=side*313;
      }
      const angleY=push*(leaf?.x || 0);
      [x,z]=rotate(x-313*side,z+8.5,-angleY);
      const hingeX=side*(157-push*(leaf?.y || 0));
      [x,y]=rotate(x-hingeX,y-1.6,-side*.125*jaw);
      [x,z]=rotate(x+hingeX,z,angleY);
      x+=313*side;
      z-=8.5;
      y+=1.6;
      if (push) {
        const k=push*(1-(.325+.214*S(guide.z,650,910))*tail);
        const drop=MathUtils.clamp(.32*guide.z,0,184)*S(arm,220,350);
        x+=k*guide.x;
        y+=push*(guide.y-drop);
        z+=k*guide.z;
      }
      positions.setXYZ(i,x,y,z);
      const [ux0,uy0]=rotate(-normal.getX(i),-normal.getY(i),joint*side);
      const [ny,nz]=rotate(uy0,normal.getZ(i),angle+heel+hinge);
      const [dx,dz]=rotate(ux0,nz,turn-angleY);
      const [ux,uy]=rotate(dx,ny,-side*.125*jaw);
      const [nx,turned]=rotate(ux,dz,angleY);
      normals.setXYZ(i,nx,uy,turned);
    }
  }
}
