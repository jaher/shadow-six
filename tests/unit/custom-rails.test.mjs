import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { brickWall, E08M, balustrade } from '../../src/art/e08-kit.js';
import { balustrade as piazza, Geo } from '../../src/art/naples-kit.js';
import { schoolIron, concordeRail, piazzaRails } from '../../src/art/custom-rails.js';
import { buildVeranda } from '../../src/art/e03-kit.js';
import { E03 } from '../../src/missions/expansion/e03-layout.js';
import { GATE, Y, QUAY_HEAD } from '../../src/missions/scripts/e08-layout.js';
import { modelTriangles, scanContacts } from '../../tools/art/paris-coplanar-core.mjs';
import { planMeshes } from '../../src/art/coplanar-baked.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

function check(mesh,pad=.0001) {
  const g = mesh.geometry, old = gameplayGeometry(g);
  assert.notEqual(g,old);
  assert.ok(g.index);
  const {uv,position:p} = g.attributes;
  assert.equal(p.count,uv.count);
  for (let t=0; t<g.index.count; t+=3) {
    const i=g.index.getX(t), j=g.index.getX(t+1), k=g.index.getX(t+2);
    const area=(uv.getX(j)-uv.getX(i))*(uv.getY(k)-uv.getY(i))
              -(uv.getX(k)-uv.getX(i))*(uv.getY(j)-uv.getY(i));
    assert.ok(Math.abs(area)>1e-10, 'non-singular texture chart');
  }
  const root = new THREE.Group();
  root.add(mesh.clone());
  assert.equal(scanContacts(modelTriangles(root,planMeshes)).length,0);
  g.computeBoundingBox();
  old.computeBoundingBox();
  assert.ok(old.boundingBox.clone().expandByScalar(pad).containsBox(g.boundingBox));
  return g.boundingBox;
}

test('custom rails: the school iron seats inside its gate pier and the open leaves stay clear', () => {
  const x=GATE.x-GATE.w/2;
  const wall=brickWall([[x-8,GATE.z],[x,GATE.z]],{y0:Y,opening:GATE});
  const box=check(wall.children.find(m=>m.material.name==='rail:forged'));
  near(box.max.x,x-.90+.018,1e-5);
  near(box.min.y,Y+1.8+.10,1e-5);
  near(box.max.y,Y+1.8+.78,1e-5);
  const group=new THREE.Group(), original=new THREE.BoxGeometry(6.06,2.26,3.01);
  original.translate(GATE.x,Y+1.225,GATE.z+1.5);
  const leaf=new THREE.Mesh(original,E08M.iron());
  group.add(leaf);
  const lines=[x,x+GATE.w].map(cx=>[[cx,GATE.z],[cx,GATE.z+GATE.w/2]]);
  schoolIron(group,E08M.iron(),lines,{base:Y,gate:true});
  check(leaf);
  assert.equal(gameplayGeometry(leaf.geometry),original);
  const p=leaf.geometry.attributes.position;
  for (let i=0; i<p.count; i++) assert.ok(Math.abs(p.getX(i)-GATE.x)>=GATE.w/2-.031);
});

test('custom rails: veranda posts keep the entry clear and the full original batch measured', () => {
  const g=buildVeranda(E03.VERANDA,E03.VERANDA_RAILS,{wallX:114});
  const rail=g.getObjectByName('e03:veranda:e03_cream');
  check(rail);
  const p=rail.geometry.attributes.position, c=rail.geometry.attributes.color;
  assert.equal(c.count,p.count);
  for (let i=0; i<p.count; i++) if (p.getY(i)<1.1 && p.getX(i)<109) {
    assert.ok(p.getZ(i)<60.8 || p.getZ(i)>63.2);
    assert.ok(p.getY(i)>=.1199);
  }
});

test('custom rails: Concorde turned stone leaves openings inside the original box', () => {
  const old=new THREE.BoxGeometry(2*8.9*Math.sin(Math.PI/8)-2,.86,.42);
  const rail=new THREE.Mesh(old,new THREE.MeshStandardMaterial());
  concordeRail(rail);
  check(rail);
  assert.equal(gameplayGeometry(rail.geometry),old);
  const hit = (x,y) => new THREE.Raycaster(new THREE.Vector3(x,y,1),new THREE.Vector3(0,0,-1)).intersectObject(rail).length;
  assert.ok(hit(0,.06)>0 && hit(.15,-.2)>0 && hit(.15,.4)>0);
  assert.equal(hit(.15,.06),0);
});


test('custom rails: west, east and stair landing at E08 clear the stair and share one end post', () => {
  const [x,z] = QUAY_HEAD[0], [a,b] = QUAY_HEAD[2];
  const west = balustrade([[10.5,85.5],[78.6,85.5]],Y,{joinEnd:true});
  const east = balustrade([[81.6,85.5],[136.5,85.5]],Y);
  const turn = balustrade([[78.6,85.5],[x,z+.18],[x,b+.15],[a,b+.15]],Y);
  const root = new THREE.Group();
  root.add(west,east,turn);
  for (const {children:[m]} of [west,east,turn]) {
    check(m,.089);
    near(m.geometry.boundingBox.max.y,Y+1.05,1e-5);
  }
  assert.equal(scanContacts(modelTriangles(root,planMeshes)).length,0);
  const at = (x,z) => new THREE.Raycaster(new THREE.Vector3(x,Y+2,z),new THREE.Vector3(0,-1,0));
  assert.ok(at(78.6,85.5).intersectObject(turn).length);
  assert.equal(at(78.6,85.5).intersectObject(west).length,0);
  for (let z=85.6; z<=b-.15; z+=.1) assert.equal(at((x+a)/2,z).intersectObject(root).length,0);
});

test('custom rails: Naples keeps adjacent trim, turned stems and entrance clear', () => {
  const batch = new Geo('e02:levels');
  batch.box('np_marble',50,4.5,80,.4,1,.4);
  for (const [a,b] of [[36,46],[54,86]]) piazza(batch,[a,91.75],[b,91.75],4,{h:1.05,t:.4});
  const root = batch.build('e02:levels');
  piazzaRails(root,batch._balusters);
  const m = root.getObjectByName('e02:levels:np_marble');
  check(m);
  assert.equal(m.geometry.attributes.color.count,m.geometry.attributes.position.count);
  const ray = (x,z) => new THREE.Raycaster(new THREE.Vector3(x,6,z),new THREE.Vector3(0,-1,0));
  assert.ok(ray(50,80).intersectObject(root).length);
  assert.equal(ray(50,91.75).intersectObject(root).length,0);
  for (const [,,x,y,z,h] of batch._balusters) {
    const hit = new THREE.Raycaster(new THREE.Vector3(x,y+.29*h,z-1),new THREE.Vector3(0,0,1));
    near(hit.intersectObject(m)[0].distance,.916,2e-5);
  }
});
