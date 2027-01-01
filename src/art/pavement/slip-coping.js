// Hand-set lip of the two canal landings. The French stone curb scan
// wraps from the damp arris up over a whole course. One stone per UV
// island, with the two joints in the scan at the two *ends* of the block.
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial, TorusGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { curbStone } from './dressed-curb.js';

export function slipCoping(id, points, random, add, mats) {
  const east = id === 'slip_s2';
  const [ax, az] = points[east ? 1 : 0], [bx, bz] = points[east ? 2 : 1];
  const length = Math.hypot(bx-ax,bz-az);
  const tx = (bx-ax)/length, tz = (bz-az)/length;
  const count = Math.ceil(length/.78), anchors = east ? [2, count-6] : [1];
  const pos = [], idx = [], uv = [], rgb = [], iron = [];
  const depth = .395;
  let s = .018;
  // The staple is bedded into the stone. Its eye traps the loose ring.
  function fitting(at, y) {
    const plate = new CylinderGeometry(.040,.047,.022,28).scale(1,1,.86);
    const hoop = new TorusGeometry(.088,.012,10,42).rotateX(-Math.PI/2);
    const eye = new TorusGeometry(.027,.010,10,28).rotateY(Math.PI/2);
    const twist = random()*.22-.11;
    for (const [part, h, dz] of [[plate,-.008,0],[eye,.024,0],[hoop,.014,.088]]) {
      part.translate(0,h,dz).rotateY(twist).translate(at,y,-.272);
      const p = part.attributes.position, stain = [];
      for (let j=0;j<p.count;j++) {
        const x=p.getX(j), z=p.getZ(j), height=p.getY(j)-y;
        const patina=.5+.5*Math.sin(x*139+Math.sin(z*90)*4.5+height*159);
        const k = .3 + .7*Math.max(0,Math.min(1,height*55));
        stain.push(k*(.06+.098*patina),k*(.046+.026*patina),k*(.044-.012*patina));
      }
      part.setAttribute('color',new Float32BufferAttribute(stain,3));
      part.rotateY(-Math.atan2(tz,tx)).translate(ax,0,az);
      iron.push(part);
    }
  }
  for (let i=0;i<count;i++) {
    const from=s, to=(i+1===count ? length-.018 : (i+1)*length/count + (random()-.5)*.13);
    const at=(from+to)/2, w=to-from;
    const y=.048+random()*.004, k=.69+.29*random();
    const joint=anchors.includes(i);
    const base=pos.length/3;
    const rows=[[-depth,-.046,.97],[-depth,y-.018,.9],[-depth+.005,y-.006,.88],
      [-depth+.018,y,.85],[-.3,y,.74],[-.18,y,.60],[-.086,y,.51],[-.012,y-.005,.413],
      [.002,y-.012,.39],[.01,y-.025,.356],[.012,-.14,.075]];
    const cuts=[0,.008,.023,.095,w*.26,w*.37,w*.5,w*.63,w*.74,w-.095,w-.023,w-.008,w];
    for (let j=0;j<cuts.length;j++) {
      const cut=cuts[j], u=from+cut;
      const bevel=j===0||j===cuts.length-1 ? .021 : j===1||j===cuts.length-2 ? .005 : 0;
      const wear=(random()-.5)*.005;
      for (let l=0;l<rows.length;l++) {
        const [d,h,v]=rows[l], q=pos.length/3;
        const r=d+wear*.55+(l>6 ? -bevel*.51 : 0);
        pos.push(ax+tx*u-tz*r,h+wear-bevel,az+tz*u+tx*r);
        uv.push(i%2*.5+.003+.494*cut/w,v);
        const grime = k*(1-bevel*20)*(1-Math.max(0,r+.14)*2.35);
        const shade = joint ? 1-.62*Math.exp(-((u-at)**2+(d+.205)**2)/.0098) : 1;
        rgb.push(grime*shade,grime*.92*shade,grime*.79*shade);
        if(j && l) {
          const a=q-rows.length-1;
          idx.push(a,a+1,q,q,q-1,a);
        }
      }
    }
    for (let j=1;j<rows.length-1;j++) {
      const b=pos.length/3-rows.length;
      idx.push(base,base+j+1,base+j,b,b+j,b+j+1);
    }
    if(joint) fitting(at,y);
    s=to+.006+random()*.004;
  }
  const course = new BufferGeometry();
  course.setAttribute('position',new Float32BufferAttribute(pos,3));
  course.setAttribute('uv',new Float32BufferAttribute(uv,2));
  course.setAttribute('color',new Float32BufferAttribute(rgb,3));
  course.setIndex(idx);
  course.computeVertexNormals();
  const stone = curbStone().clone();
  stone.vertexColors = true;
  const metal = new MeshStandardMaterial({vertexColors:true,metalness:.63,roughness:.47});
  mats.push(stone,metal);
  const eyes = mergeGeometries(iron);
  eyes.userData.fineFooting = course.userData.fineFooting = true;
  add(course,stone,{shadow:true});
  add(eyes,metal,{shadow:true});
  for (const g of iron) g.dispose();
}
