/** Fuel pallets at Maradah and Bab el Qattara. Keep the original kit
 * paint, normal and roughness maps, draw groups and measurement meshes.
 * Reuse the rolled shells that the player can carry in these missions. */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { Freight } from './freight.js';
import { drum } from './freight-drums.js';

const fitted = new WeakSet();
const ROW = [-.769,-.119,.531];
const WALL = .282 * .967;

// The Maradah rows intersected one another. The tipped drum was almost
// half below ground and missing its bottom. Set a smaller service can
// alongside the pallet, clear of the feet and within the old footprint.
function shells(yellow, level) {
  const batch=new Freight();
  const matrix=new THREE.Matrix4(), scale=new THREE.Vector3();
  const segments=[24,16,12][level];
  function barrel(x,y,z,rx,rz,radius,height,tint) {
    matrix.makeRotationX(rx).multiply(new THREE.Matrix4().makeRotationZ(rz));
    matrix.scale(scale.set(radius,height/.88,radius)).setPosition(x,y,z);
    drum(batch,matrix,tint,segments);
  }
  if (yellow) {
    // The .1 m crossbars pass under the two rolling hoops.
    for (const x of [-1.35,-.70]) barrel(x,.392,1.155,Math.PI/2,0,1,.88,0xc8c2b6);
  } else {
    // The two top drums land on four separate rims apiece.
    for (const x of ROW) for (const z of [-.525,.053]) barrel(x,.185,z,0,0,.967,.8895,0xc2beb6);
    for (const x of [-.449,.211]) barrel(x,1.0745,-.236,0,0,.967,.8895,0xbeb7b2);
    barrel(.36,.292*.72,.586,0,-Math.PI/2,.72,.69,0xb2b4ac);
  }
  const geometry=batch.geometry();
  geometry.deleteAttribute('aFreight'); // These shells retain their kit paint and original stencil sheet.
  // Source AO islands are specific to the old silhouettes. Use a shared
  // light area (206–210/255 on all three levels) and local rim shading.
  const ao=new THREE.Float32BufferAttribute(geometry.attributes.position.count*2,2);
  for (let i=0;i<ao.count;i++) ao.setXY(i,(yellow ? 227.5 : 29.5)/256,(yellow ? 217.5 : 195.5)/256);
  geometry.setAttribute('uv1',ao);
  geometry.computeTangents();
  return geometry;
}

// The old three flat stencils floated clear of the sides. Match the two
// front facets of each curved shell in the plain band between the hoops.
// Preserve the fourth quad (the ground stain) in its original position.
function stencils(mesh) {
  const old=mesh.geometry.attributes, v=new THREE.Vector3();
  const p=[],n=[],uv=[],colour=[],index=[];
  for (const x of ROW) {
    for (let k=-1;k<=1;k++) {
      const s=Math.sin(k*Math.PI/12), c=Math.cos(k*Math.PI/12);
      const i=p.length/3;
      for (const j of [0,1]) {
        p.push(x+s*(WALL+.001),.498+j*.260,.053+c*(WALL+.001));
        n.push(s,0,c);
        uv.push(.625-.125*k,1-.25*j);
        colour.push(255,255,255,147);
      }
      if (k>-1) index.push(i-2,i,i+1,i-2,i+1,i-1);
    }
  }
  const base=p.length/3;
  for (let i=12;i<16;i++) {
    v.fromBufferAttribute(old.position,i).applyMatrix4(mesh.matrixWorld);
    p.push(v.x,v.y,v.z);
    n.push(0,1,0);
    uv.push(old.uv.getX(i),old.uv.getY(i));
    colour.push(255,255,255,153);
  }
  index.push(base,base+1,base+2,base+1,base,base+3);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Uint8BufferAttribute(colour,4,true));
  g.setIndex(index);
  return g;
}

// Lower faces 7.5 mm above the skids, top faces 2.5 mm below the drums.
// The second reduction already receives this correction at export.
function deck(mesh) {
  const src=mesh.geometry, p=src.attributes.position;
  const m=mesh.matrixWorld.elements, g=new THREE.BufferGeometry();
  const next=new THREE.Uint16BufferAttribute(p.count*3,3);
  for (let i=0;i<p.count;i++) {
    const y=p.getY(i)*m[5]+m[13];
    const q=y<.094 ? p.getY(i) : Math.round(((y<.11 ? .09 : .125)-m[13])/m[5]);
    next.setXYZ(i,p.getX(i),q,p.getZ(i));
  }
  Object.assign(g.attributes,src.attributes);
  g.setAttribute('position',next);
  g.setIndex(src.index);
  return g;
}

export function fitDesertDrums(root,name,level) {
  const yellow=name==='drum_dump_yellow_bq';
  if (!yellow && name!=='drum_stack_ms') return false;
  root.updateMatrixWorld(true);
  let changed=false;
  root.traverse(mesh=>{
    if (!mesh.isMesh || fitted.has(mesh.geometry)) return;
    const tag=mesh.material?.name, source=mesh.geometry;
    let g;
    if (tag===(yellow ? 'kit:paint_metal~efc119' : 'kit:paint_metal~566670')) g=shells(yellow,level);
    else if (!yellow && level===0 && tag==='kit:decals_dz' && source.attributes.position.count===16) g=stencils(mesh);
    else if (yellow && level<2 && tag==='kit:boards_weathered~dbc6a8') g=deck(mesh);
    else return;
    if (tag!=='kit:boards_weathered~dbc6a8') g.applyMatrix4(mesh.matrixWorld.clone().invert());
    // The standing stack is the tallest part of this structure. Snap
    // its heights to the kit's own quantisation grid, including the
    // topmost rim used to measure clearance over the whole pallet.
    if (!yellow && tag==='kit:paint_metal~566670' && source.attributes.position.array instanceof Uint16Array) {
      const p=g.attributes.position;
      for (let i=0;i<p.count;i++) p.setY(i,Math.round(p.getY(i)));
    }
    setGameplayGeometry(g,gameplayGeometry(source));
    fitted.add(g);
    mesh.geometry=g;
    changed=true;
  });
  return changed;
}
