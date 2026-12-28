// Fit the skirt and crown independently. The old shell scaled the entire
// flare with the head morph, so wide faces got a wider helmet twice over.
// The M35 in the DHM (U 62/33) is 240 x 290 mm. Keep a small range of
// issue sizes. Measure in mm from the eyes, looking along +Z.
import * as THREE from 'three';
import { visorCap } from '../visor-cap.js';
import { measureHead } from './head-fit.js';

const { sin, cos, PI, max, min } = Math;

// Each row gives side radius, longitudinal radius, rise, rim influence
// and occlusion. A liner, rounded return under the lip and swept back
// skirt make a continuous surface from inside to out.
const steel = [
  [62,84,16,.46,.11],[80,103,14,.48,.22],[87,108,13,.66,.19],
  [99,119,7,.87,.22],[114,137,1,.99,.54],[117,141,-1,1,.69],
  [119,143,-.5,1,1.22],[120,144,1,1,1.36],[119,143,2,1,1.15],
  [115,137,4,.99,.93],[109,129,11,.81,1],[104,124,21,.56,1],
  [102,122,32,.39,1],[101,121,44,.22,1],[99,119,58,.12,1],
  [96,116,72,.07,1],[91,111,85,.05,1],[84,104,97,.04,1],
  [75,96,108,.03,1],[64,84,117,.02,1],[51,69,124,.02,1],
  [38,53,129,.01,1],[25,36,132,.005,1],[12,18,134,0,1],[0,0,135,0,1]
];
const tropical = [
  [65,82,21,.32,.13],[85,109,17,.46,.19],[95,119,13,.65,.21],
  [119,148,4,.87,.48],[131,168,0,1,.64],[134,170,0,1,.85],
  [135,171,2,1,.95],[135,170,5,1,.91],[133,168,6,1,.7],
  [128,164,7,.98,1],[111,138,21,.64,1],[103,127,29,.46,.68],
  [104,128,31,.45,.38],[103,127,36,.39,.44],[101,125,43,.32,.34],
  [99,123,45,.3,.75],[96,121,54,.19,1],[92,116,69,.11,1],
  [85,109,86,.06,1],[76,99,100,.04,1],[64,85,113,.02,1],
  [51,70,122,.02,1],[33,46,130,.01,1],[17,24,133,0,.84],
  [14,20,134,0,.5],[16,21,138,0,.68],[13,18,141,0,1],[0,0,143,0,1]
];

function shell(fit, head, { pith, pigment, goggles }, close) {
  const { eyeY, centre, sx, sy }=fit;
  const width=(fit.width*sx-152)/200;
  const depth=(fit.rz-108)/200;
  const rise=max(119,(fit.top-12)*sy+20);
  const profile=pith ? tropical : steel;
  const segments=close ? 80 : 20;
  const omit=pith ? [2,4,6,9,13,16,18,20,22,24,26] : [2,4,6,8,10,12,14,16,18,20,22];
  const points=[],colors=[],index=[],finish=[];
  const rubber=new THREE.Color(0x28241f), glass=new THREE.Color(0x354546);
  function point(p,ao,material=0) {
    const tint=material===1 ? rubber : material===2 ? glass : pigment;
    points.push(p.x*.001/sx,eyeY+p.y*.001/sy,(p.z+centre)*.001);
    colors.push(tint.r*ao,tint.g*ao,tint.b*ao);
    if (goggles && close) finish.push(material===1 ? 1 : 0,material===2 ? 1 : 0,0,0);
  }
  function at(row,t) {
    const [x,z,y,k]=profile[row], c=cos(t),s=sin(t);
    const brow=THREE.MathUtils.smoothstep(c,.24,.86);
    const sweep=pith ? 13*c+5*s*s : -20+55*brow-18*THREE.MathUtils.smoothstep(-c,0,1);
    const wave=pith ? 1.05*sin(6*t)*k : 0;
    return new THREE.Vector3(s*x*(1+width), y*rise/135+k*sweep+wave, c*z*(1+depth));
  }
  function connect(start,next,n,end) {
    for (let i=0;i<n;i++) {
      const a=start+i,b=start+(i+1)%n;
      if (end) index.push(a,b,next);
      else index.push(a,b,a+n, a+n,b,b+n);
    }
  }
  let prev;
  for (let j=0;j<profile.length;j++) {
    // The coarser skinned mesh keeps the same brim, break and apex.
    if (!close && omit.includes(j)) continue;
    const start=points.length/3, end=!profile[j][0];
    for (let i=0;i<(end?1:segments);i++) point(at(j,2*PI*i/segments),profile[j][4]);
    if (j) connect(prev,start,segments,end);
    prev=start;
  }
  // Recessed eyelets and rounded split pins on the stamped steel dome.
  // Use a local tangent frame so each pin meets its size of shell flush.
  function fitting(row,t,vent,lens=false) {
    const org=at(row,t);
    const u=at(row,t+.01).sub(at(row,t-.01)).normalize();
    const n=u.clone().cross(at(row+1,t).sub(at(row-1,t))).normalize();
    const v=n.clone().cross(u);
    const studs=vent ? [[6,-1,.68],[5,.4,.9],[4,1.3,1.4],[3,1,1.1],[2,.3,.16],[0,.2,.08]]
                     : [[6,-1,.39],[5,.4,.79],[4,1.4,1],[2,2,1.07],[0,2.2,1.09]];
    const rings=!lens ? studs : close ? [
      [21,-7,.34,1],[23,-1,.8,1],[23,3,1,1],[21,12,1,1],[21,15,.75,1],
      [22,16,.94,1],[22,17,1.4,1],[20,19,1.35,1],[18,19,1.1,1],
      [17,18,.66,1],[17,16,.35,1],[16.9,16,.9,2],[14,17,1,2],[8,17.5,1,2],[0,17.7,1,2],
    ] : [[23,-7,.48,1],[21,19,1.3,1],[17,18,.67,1],[15,16,.88,2],[0,18,1,2]];
    const first=points.length/3, steps=lens ? (close?32:10) : 16;
    for (const [radius,height,value,material] of rings) {
      const start=points.length/3;
      for (let i=0;i<(radius?steps:1);i++) {
        const a=PI*2*i/steps;
        point(org.clone().addScaledVector(u,radius*cos(a)).addScaledVector(v,radius*sin(a)*(lens ? .82 : 1))
          .addScaledVector(n,height),value,material);
      }
      if (start!==first) connect(start-steps,start,steps,!radius);
    }
  }
  if (close && !pith) {
    for (const sign of [-1,1]) {
      fitting(14,sign*1.35,true);
      fitting(12,sign*.98,false);
    }
    fitting(12,PI,false);
  }
  // Keep the dust goggles supplied to two tropical steel helmets. The
  // continuous strap follows the compound curvature above the folded lip.
  if (goggles) {
    const belt=[[12,-1,.6],[12,3,.8],[13,3,1],[14,3,1],[14,-1,.6]];
    for (const [row,offset,value] of belt) {
      const start=points.length/3;
      for (let i=0;i<segments;i++) {
        const a=2*PI*i/segments;
        const p=at(row,a);
        p.x+=offset*sin(a);
        p.z+=offset*cos(a);
        point(p,value,1);
      }
      if (row!==12 || offset>0) connect(start-segments,start,segments,false);
    }
    for (const side of [-1,1]) fitting(14,side*.27,false,true);
  }
  const g=new THREE.BufferGeometry();
  g.setIndex(index);
  if (finish.length) g.setAttribute('capFinish',new THREE.Uint8BufferAttribute(finish,4));
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const bones=new Uint16Array(points.length/3*4), weights=new Uint8Array(bones.length);
  for (let i=0;i<bones.length;i+=4) {
    bones[i]=head;
    weights[i]=1;
  }
  g.setAttribute('skinIndex',new THREE.BufferAttribute(bones,4));
  g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  g.computeVertexNormals();
  return g;
}

export function issuedHelmet(h) {
  const type=h.info.headgear?.type;
  if (!['m35','pith','officer_cap'].includes(type)) return null;
  const fit=measureHead(h.parts.LOD0?.geometry,h.info.eyeL);
  const cap=h.parts.headgear, head=cap?.skeleton.bones.indexOf(h.bones.Head) ?? -1;
  if (!fit || head<0) return null;
  // The officer cap is fitted by fitVisors for close views. Use its
  // actual shape in the merged tactical draw, not the GLB placeholder.
  if (type==='officer_cap') return { tactical:visorCap(fit,head,h.info.id,false) };
  const pith=type==='pith', id=h.info.id;
  const paint=pith ? 0xb7a574 : id.startsWith('afrika') ? 0xa18f64 : id.startsWith('winter') ? 0xb0afa2 : 0x5a5d50;
  const issue={ pith, pigment:new THREE.Color(paint), goggles:h.info.headgear.extras?.includes('goggles') };
  const tactical=shell(fit,head,issue,false);
  return { tactical, detail:()=>shell(fit,head,issue,true) };
}

// The body uses a baked atlas. The helmet has fitted vertex colour.
// Pack its colour into the existing four byte mask (W=1 on the shell)
// to preserve one skinned draw and avoid an extra buffer per body.
export function packedHelmet(shell, body) {
  const g=new THREE.BufferGeometry();
  const {position,normal,color,skinIndex}=shell.attributes;
  const n=position.count;
  g.setIndex(shell.index);
  g.setAttribute('position',position);
  // GLTFLoader can interleave compressed attributes, notably normals.
  // mergeGeometries checks that both the CPU and GPU types match.
  for (const name of ['normal','_mask','uv','skinIndex','skinWeight']) {
    const a=body.attributes[name];
    const attr=new THREE.BufferAttribute(new a.array.constructor(n*a.itemSize),a.itemSize,a.normalized);
    attr.gpuType=a.gpuType;
    g.setAttribute(name,attr);
  }
  for (let i=0;i<n;i++) {
    g.attributes.normal.setXYZ(i,normal.getX(i),normal.getY(i),normal.getZ(i));
    g.attributes._mask.setXYZW(i,min(1,color.getX(i)),min(1,color.getY(i)),min(1,color.getZ(i)),1);
    g.attributes.skinIndex.setX(i,skinIndex.getX(i));
    g.attributes.skinWeight.setX(i,1);
  }
  return g;
}
