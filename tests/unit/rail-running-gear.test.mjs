import { readFileSync } from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { test, assert, near } from './lib.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { buildProp } from '../../src/art/props.js';
import { mountWinterRailDisplay } from '../../src/art/terrain/track-approach.js';
import { parkedRailFit } from '../../src/art/rail-running-gear.js';
import { fitOnFootprint, staticVehicleAsset } from '../../src/art/static-vehicles.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { measureTop, planCells, planHull, lowSurfaces } from '../../src/world/placement-visual.js';

const file = path => new URL('../../assets/models/vehicles/'+path,import.meta.url);
const read = path => JSON.parse(readFileSync(file(path)));
const manifest = read('manifest.json'), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
const m04 = MISSIONS.find(m=>m.id==='m04'), e06 = MISSIONS.find(m=>m.id==='e06');
async function visual(asset) {
  const model = Object.values(manifest.models).find(m=>m.asset===asset && !m.destroyed);
  const object3d = new Group(), root = new Group();
  object3d.add(root);
  for (const [i,path] of model.lods.entries()) if (path) {
    const lod = (await loader.parseAsync(readGlbArrayBuffer(file(path)), '')).scene;
    lod.name = asset+'_lod'+i;
    root.add(lod);
  }
  return {asset,object3d,root,meta:read(model.meta)};
}

// Intersect the actual indexed tyre with a vertical plane through the
// centre of the steel. Nominal radii and sidecar contacts can both pass
// with the whole tyre hanging outside the rail.
function tread(mesh,x,radius) {
  const {index,attributes} = mesh.geometry, points = [];
  const vertices = Array.from({length:attributes.position.count},(_,i)=>
    new Vector3().fromBufferAttribute(attributes.position,i).applyMatrix4(mesh.matrix));
  for (let i=0; i<index.count; i++) {
    const a = vertices[index.getX(i)], b = vertices[index.getX(i%3===2 ? i-2 : i+1)];
    if (a.x>x || b.x<=x) continue;
    const p = a.clone().lerp(b,(x-a.x)/(b.x-a.x));
    if (Math.hypot(p.y,p.z)>radius-.01) points.push(p);
  }
  assert.ok(points.length>=24);
  return points;
}

test('M04 train: all twenty wheelsets roll on both rails through both grades in both LODs', async () => {
  const b = m04.structures.find(s=>s.id==='bridge_rail'), c = Math.cos(b.rot), s = Math.sin(b.rot);
  const top = u => {
    const t = Math.max(0,Math.min(1,1-(Math.abs(u)-b.w/2)/16));
    return .16+.4*t*t*(3-2*t);
  };
  const root = new Group(), world = {}, release = mountWinterRailDisplay(world,m04);
  root.rotation.y = Math.PI/2-b.rot-Math.PI;
  const cars = await Promise.all(manifest.types.train.consist.map(visual));
  let q = 0;
  for (const [i,car] of cars.entries()) {
    const box = car.meta.bbox;
    if (i) q -= box.max[2];
    root.add(car.object3d);
    car.object3d.position.z = q;
    q += box.min[2];
  }
  const twin = {...cars[0],object3d:cars[0].object3d.clone()};
  root.position.set(300,0,-100);
  world.drawRailPose(root,cars);
  world.drawRailPose(root,[twin]);
  for (const [name,shared] of [['ws3',true],['rod_c_r',false]]) {
    const geometry = car=>car.object3d.getObjectByName(name).children[0].geometry;
    assert.equal(geometry(twin)===geometry(cars[0]),shared);
  }
  const wheels = [], links = [];
  for (const car of cars) for (const lod of car.root.children) for (const d of car.meta.parts) {
    const node = lod.getObjectByName(d.node);
    if (d.kind==='wheel') {
      const r = d.radius, mesh = node.children[0];
      const sections = [-.7175,.7175].map(x=>tread(mesh,x,r));
      wheels.push({node,r,sections,far:lod.name.endsWith('_lod2')});
    } else if (d.kind==='rod_coupling') {
      const side = d.node.slice(-2), other = name => lod.getObjectByName(name+side);
      links.push({d,node,big:other('rod_m'),slide:other('xhead'),axle:lod.getObjectByName('ws3')});
    }
  }
  assert.equal(wheels.length,40);
  assert.equal(links.length,4);
  const v = new Vector3(), worst = [0,0];
  for (let u=45; u> -125; u-=.31) {
    root.position.set(b.x+u*c,u%1,b.z+u*s);
    for (const a of wheels) a.node.rotation.x = -u/a.r;
    for (const {node,d,axle} of links) {
      const sn = Math.sin(axle.rotation.x), cs = Math.cos(axle.rotation.x);
      const y = d.pivot[1]-d.axle[1], z = d.pivot[2]-d.axle[2];
      node.position.y = d.axle[1]+cs*y-sn*z;
      node.position.z = d.axle[2]+sn*y+cs*z;
    }
    world.drawRailPose(root,cars);
    root.updateMatrixWorld(true);
    for (const {node,sections,far} of wheels) for (const points of sections) {
      let low = Infinity;
      for (const p of points) {
        v.copy(p).applyMatrix4(node.matrixWorld);
        const station = (v.x-b.x)*c+(v.z-b.z)*s;
        low = Math.min(low,v.y-top(station));
      }
      worst[+far] = Math.max(worst[+far],Math.abs(low));
    }
    for (const {node,big,slide,axle,d} of links) {
      near(big.position.y-node.position.y,axle.position.y-d.axle[1],1e-6);
      near(big.position.z,node.position.z);
      near(Math.hypot(slide.position.y-big.position.y,slide.position.z-big.position.z),3.25);
    }
  }
  assert.ok(worst[0]<.0016 && worst[1]<.0061,JSON.stringify(worst));
  const first = wheels[0].node.children[0].geometry;
  let disposed = 0;
  first.addEventListener('dispose',()=>disposed++);
  release();
  assert.equal(disposed,1);
});

test('parked rail stock: eight E06 wagons and M04 trolley seat on the drawn steel without changing solids', async () => {
  let count = 0;
  for (const mission of [m04,e06]) {
    const world = {mission,structures:new Map()}, ctx = {theater:'snow',world};
    for (const def of mission.structures) {
      if (!/^siding_[abc]$/.test(def.id)) continue;
      const {object3d} = buildProp(def.type,def,ctx);
      object3d.updateMatrixWorld(true);
      world.structures.set(def.id,{def,type:def.type,object3d});
    }
    for (const def of mission.structures) {
      if (mission===m04 ? def.id!=='handcar_y' : def.type!=='train_car') continue;
      const id = def.id, asset = staticVehicleAsset(def.type,def.variant,def), vis = await visual(asset);
      const {bbox,dims} = vis.meta;
      const scale = fitOnFootprint([dims.length ?? bbox.max[2]-bbox.min[2],dims.width],[def.w,def.d]);
      const car = new Group(), holder = new Group();
      world.structures.set(id,{def,object3d:car});
      car.position.set(def.x,0,def.z);
      car.rotation.y = -def.rot;
      holder.rotation.y = Math.PI/2;
      holder.scale.setScalar(scale);
      car.add(holder); holder.add(vis.object3d);
      car.updateMatrixWorld(true);
      const original = new Map();
      const stamps = ()=>[measureTop(car,def.x,def.z,0,5),planCells(car),planHull(car),lowSurfaces(car)];
      const before = stamps();
      assert.ok(before[0]>0,id);
      vis.root.traverse(o=>{ if (o.isMesh) original.set(o,{g:o.geometry,m:o.matrixWorld.clone()}); });
      const rec = {id,asset,scale,vis};
      assert.equal(parkedRailFit({id:'m07'},world,rec),null);
      const fit = parkedRailFit(mission,world,rec), release = fit();
      assert.equal(fit(),undefined);
      car.updateMatrixWorld(true);
      assert.deepEqual(stamps(),before);
      for (const [mesh,{g,m}] of original) {
        assert.equal(gameplayGeometry(mesh.geometry),g);
        assert.deepEqual(mesh.matrixWorld,m);
      }
      const track = world.structures.get('siding_'+(mission===m04 ? 'b' : id[6])).object3d;
      for (const lod of vis.root.children) for (const part of vis.meta.parts.filter(p=>p.kind==='wheel')) {
        const tyre = lod.getObjectByName(part.node).children[0];
        const angle = def.rot+(mission===m04 ? .112 : 0), sn=Math.sin(angle), cs=Math.cos(angle);
        for (const side of [-1,1]) {
          const lateral = side*.7175 + (mission===m04 ? .0125 : 0);
          const x = def.x+part.pivot[2]*scale*cs+lateral*sn;
          const z = def.z+part.pivot[2]*scale*sn-lateral*cs;
          const steel = new Raycaster(new Vector3(x,.2,z),new Vector3(0,-1,0)).intersectObject(track.children[2])[0];
          const hit = new Raycaster(new Vector3(x,.08,z),new Vector3(0,1,0)).intersectObject(tyre)[0];
          near(steel?.point.y,.16,.0001,id);
          near(hit?.point.y,steel.point.y,.0003,id);
        }
      }
      release();
      count++;
    }
  }
  assert.equal(count,9);
});
