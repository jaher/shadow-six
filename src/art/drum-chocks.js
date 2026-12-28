/**
 * Oldenburg conveyor. Two timber bearings per horizontal drum. The four
 * old end blocks were suspended above the standing drums and ran into
 * the ends of the upper ones. Reuse that one timber draw and its maps.
 */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

// Kit metres. Each cradle spans the two rolling hoops. The lid-to-shell
// distance (mm) at x = centre ± 190 mm is measured against the actual
// exported triangles. The two lower LODs have different hoop profiles.
// The support test intersects every bearing line in all three GLBs.
const STATIONS = [-1.39, -.43, .585, 1.575];
const LIDS = 1.02;
const RAILS = [-.54, -.16, .16, .54];
const BEARINGS = [
  [[73.88,73.88,73.88,73.88], [76.41,76.41,76.41,76.41], [73.95,73.95,73.95,73.95], [76.45,76.45,76.45,76.45]],
  [[70.62,76.24,76.24,70.62], [67.32,68.85,68.85,67.32], [82.64,82.64,82.64,82.64], [75.83,75.83,75.83,75.83]],
  [[76.24,76.24,76.24,76.24], [60.60,73.56,73.56,60.60], [82.64,82.64,82.64,82.64], [73.56,76.10,84.07,84.07]],
];
const fitted = new WeakSet();

// The inspection neck and the flange are one assembly next to the
// receiver. Its inner end originally stopped 21–80 mm short of the shell.
// Bring the whole fitting into its seat so its authored UVs remain intact.
function seatInspectionPort(mesh) {
  const old=mesh.geometry, p=old.attributes.position;
  mesh.updateWorldMatrix(true,false);
  const m=mesh.matrixWorld.elements;
  if (!(p.array instanceof Uint16Array) || m[10]<=0 || m[10]>.001) return false;
  const next=new THREE.Uint16BufferAttribute(p.count*3,3);
  const inset=Math.round(.095/m[10]);
  let moved=0;
  for (let i=0; i<p.count; i++) {
    const y=m[13]+p.getY(i)*m[5], z=m[14]+p.getZ(i)*m[10];
    const neck=y>1.14 && y<1.46 && z>.77;
    if (neck) moved++;
    next.setXYZ(i,p.getX(i),p.getY(i),p.getZ(i)-(neck ? inset : 0));
  }
  if (!moved) return false;
  const drawn=new THREE.BufferGeometry();
  Object.assign(drawn.attributes, old.attributes);
  drawn.setAttribute('position',next);
  drawn.setIndex(old.index);
  return install(mesh,drawn);
}

function install(mesh,geometry) {
  setGameplayGeometry(geometry,gameplayGeometry(mesh.geometry));
  fitted.add(geometry);
  mesh.geometry=geometry;
  return true;
}

export function fitDrumChocks(root, name, level) {
  const receiver=name==='rust_tank_de';
  if (!receiver && name!=='drum_stack_de') return false;
  if (!BEARINGS[level]) return false;
  let target;
  const material = receiver ? 'kit:cast_iron~51382b' : 'kit:timber_beam~7f705b';
  root.traverse(o => { if (o.material?.name === material) target = o; });
  if (!target || fitted.has(target.geometry)) return false;
  if (receiver) return level===0 && seatInspectionPort(target);
  // The old unsupported blocks use a black AO patch on two levels.
  // Use a light island shared by all three baked atlases (206–210/255).
  // Contact under the steel is local to each sleeper via vertex colour.
  const pos=[], uv=[], uv1=[], colour=[], index=[];
  function face(vertices, shade, end=false) {
    const start=pos.length/3;
    for (const [x,y,z,s] of vertices) {
      pos.push(x,y,z);
      // One 1.5 m tile. The grain runs along the sleeper.
      uv.push((end ? x : z)/1.5, (end ? y : s)/1.5);
      uv1.push(69.5/256,186.5/256);
      const k=shade * (y===LIDS ? .75 : 1);
      colour.push(k,k,k);
    }
    for (let i=2; i<vertices.length; i++) index.push(start,start+i-1,start+i);
  }
  for (const [lane, x] of RAILS.entries()) for (const [row,z] of STATIONS.entries()) {
    const sign=lane%2 ? 1 : -1, height=BEARINGS[level][lane][row]/1000;
    // A small arris under the steel and a worn bevel on the outer edge.
    const profile=[[0,height],[.067,height],[.072,height-.005],[.072,.004],
      [.068,0],[.001,0],[-.003,.004],[-.003,height-.007]];
    if (sign<0) profile.reverse();
    const front=[], back=[];
    let v=(lane*4+row)*.137;
    for (let i=0; i<=profile.length; i++) {
      const [a,b]=profile[i%profile.length];
      if (i) v+=Math.hypot(a-profile[i-1][0],b-profile[i-1][1]);
      front.push([x+sign*a,LIDS+b,z-.456,v]);
      back.push([x+sign*a,LIDS+b,z+.456,v]);
      if (i) face([front[i-1],back[i-1],back[i],front[i]],.91+.018*row);
    }
    face(front.slice(0,-1),.83,true);
    face(back.slice(0,-1).reverse(),.83,true);
  }
  const g = new THREE.BufferGeometry();
  for (const [key,values,stride] of [['position',pos,3],['uv',uv,2],['uv1',uv1,2],['color',colour,3]]) {
    g.setAttribute(key,new THREE.Float32BufferAttribute(values,stride));
  }
  g.setIndex(index);
  target.updateWorldMatrix(true,false);
  g.applyMatrix4(target.matrixWorld.clone().invert());
  g.computeVertexNormals();
  g.computeTangents();
  return install(target,g);
}
