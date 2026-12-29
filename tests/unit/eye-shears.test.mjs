import { DoubleSide, Group, Matrix4, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { MISSIONS } from '../../src/missions/index.js';
import { buildWireRun, panelGeometry, Parts } from '../../src/art/wire-obstacles.js';
import { cutFrame, snipPoints } from '../../src/art/wire-cut.js';
import { cutView, settlingWire, EyeShears } from '../../src/render/eye-shears.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { makeSim } from './abilsim.mjs';
import { assert, near, test } from './lib.mjs';

const dt = 1/60;
const path = new URL('../../assets/characters/weapons/eye-wire_cutters.glb',import.meta.url);

async function grip() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const {gun,hands} = unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  const part = {weapon:new Mesh(gun),gloves:new Mesh(hands),motion:new Group()};
  part.gloves.scale.setScalar(.001);
  part.motion.add(part.weapon,part.gloves);
  return part;
}

function station(x, crawl=false, electric=false) {
  const sim = makeSim({
    structures:[{type:'fence',id:'testwire',points:[[30,0],[30,60]],electric}],
    commandos:[{role:'sapper',x,z:10,inventory:{wireCutters:1}}]
  },{brains:false});
  const u = sim.cmd('sapper');
  if (crawl) { u.setStance('crawl'); sim.run(1); }
  const arm = {unit:u,yaw:x<30 ? -Math.PI/2 : Math.PI/2,eye:1,raise:1};
  const shears = new EyeShears();
  assert.equal(shears.sample(arm,dt),null);
  assert.ok(u.issue({type:'ability',id:'cutters',target:{x:30,z:10}}));
  assert.ok(sim.run(8,()=>!!u.cutWire));
  // The headless model has no bones. Supply just the socket for the
  // real cutFrame overlay. All tool timing and events come from the sim.
  const shell = {real:{inner:{}}}, model = u.model;
  const pose = () => {
    u.object3d.position.set(u.x,u.y,u.z);
    u.model = shell;
    try { cutFrame(u,dt); } finally { u.model = model; }
    return shears.sample(arm,dt);
  };
  return {arm,sim,shears,pose,u};
}

function lensAt(arm, camera, room=.62) {
  const root = arm.unit.object3d.position, lens = camera.position;
  const low = arm.unit.stance==='crawl', reach = Math.min(room,low ? .68 : .205);
  lens.set(root.x-reach*Math.sin(arm.yaw), root.y+(low ? .305 : 1.575),root.z-reach*Math.cos(arm.yaw));
  const pitch = cutView(arm,lens,root,.16,room);
  assert.ok(Math.hypot(lens.x-root.x,lens.z-root.z)<=room+1e-8);
  camera.rotation.set(-pitch,arm.yaw,0,'YXZ');
  camera.updateMatrixWorld();
  return pitch;
}

function setEye(eye) {
  eye.position.set(.248,.244,-.451);
  eye.lookAt(.056,-.079,.475);
  eye.rotateZ(.188);
}

function gap(p) {
  let lo=1,hi=-1;
  for (let i=0;i<p.count;i++) if (p.getZ(i)>.169) {
    const x=p.getX(i);
    if (x>0) lo=Math.min(x,lo);
    else hi=Math.max(x,hi);
  }
  return (lo-hi)*1000;
}

test('Actual cutter mesh closes at all five sim snips, including a crawl approach and opposite face',async()=>{
  const part = await grip();
  const p = part.weapon.geometry.attributes.position, h = part.gloves.geometry.attributes.position;
  const rest = p.array.slice(), fingers = h.array.slice(), v = new Vector3();
  for (const [start,aspect] of [[28,884/734],[32,16/9]]) {
    const {arm,sim,shears,pose,u} = station(start,start===28);
    const camera = new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,aspect,.008,100);
    const eye = camera.clone();
    const c = u.cutWire, points = snipPoints(5,-c.nz*c.tx+c.nx*c.tz>=0 ? 1 : -1);
    const yaw = arm.yaw;
    let last = 0, widest = 0;
    for (let tick=0;tick<216;tick++) {
      sim.step();
      if (!pose()) break;
      lensAt(arm,camera);
      setEye(eye);
      shears.seat(arm,part,eye,camera);
      eye.updateMatrixWorld();
      const snips = sim.count('device',e=>e.sfx==='cutters_snip');
      const opening = gap(p);
      widest = Math.max(opening,widest);
      if (snips>last) {
        assert.ok(widest>7 && opening<.8,'did the actual steel open and close?');
        const q=points[last], w=u._cutVis.W;
        const wire = new Vector3(c.x+q.u*c.tx,w.gy+q.y,c.z+q.u*c.tz);
        const worldNip = new Vector3(0,0,.162).applyMatrix4(eye.matrixWorldInverse)
          .applyMatrix4(camera.matrixWorld);
        near(worldNip.distanceTo(wire),0,.001,'bite depth on strand '+snips);
        wire.project(camera);
        const nip = new Vector3(0,0,.162).project(eye);
        near(nip.x,wire.x,.001);
        near(nip.y,wire.y,.001);
        assert.ok(Math.max(Math.abs(nip.x),Math.abs(nip.y))<.87);
        let shown = 0;
        for (let i=0;i<h.count;i++) {
          v.fromBufferAttribute(h,i).multiplyScalar(.001).project(eye);
          if (Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))<1) shown++;
        }
        assert.ok(shown>1400,'gripping hand in frame at '+snips);
        last=snips;
        widest=0;
      }
      if (opening>7) {
        assert.ok(h.array.some((x,i)=>Math.abs(x-fingers[i])>2),'fingers follow handles');
        for (let i=0;i<p.count;i++) if (rest[3*i+2]>.092 && rest[3*i+2]<.118)
          assert.equal(p.getX(i),rest[3*i],'solid cheek and rivet');
      }
      for (let i=h.count-120;i<h.count;i++) {
        v.fromBufferAttribute(h,i).multiplyScalar(.001).project(eye);
        assert.ok(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))>1,'open sleeve edge');
      }
      shears.restore(part);
      // Turning left as the hand reaches the top can expose a cut-off
      // forearm on the wider pane. Confirm it stays below the edge.
      if (start===28 && tick>=96 && tick<116) {
        camera.aspect = eye.aspect = 2.36;
        camera.updateProjectionMatrix();
        eye.updateProjectionMatrix();
        for (const turn of [-.48,-.42,-.36,-.30]) {
          arm.yaw = yaw+turn;
          lensAt(arm,camera);
          setEye(eye);
          shears.seat(arm,part,eye,camera);
          eye.updateMatrixWorld();
          for (let i=h.count-120;i<h.count;i++) {
            v.fromBufferAttribute(h,i).multiplyScalar(.001).project(eye);
            assert.ok(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))>1,'exposed cuff on turn');
          }
          shears.restore(part);
        }
        arm.yaw = yaw;
        camera.aspect = eye.aspect = aspect;
        camera.updateProjectionMatrix();
        eye.updateProjectionMatrix();
      }
    }
    assert.equal(last,5);
    assert.equal(arm.yaw,yaw);
    assert.ok(sim.world.grid.fenceHoleCount>0);
    assert.equal(u.cutWire.phase,'done');
    assert.equal(shears.sample(arm,dt),null);
    assert.deepEqual(p.array,rest);
    assert.deepEqual(h.array,fingers);
  }
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

test('The crossing cut clears the lens throughout the lift and sweep',async()=>{
  // E04, prone. The end ring alone can stay outside the pane while the
  // middle of the sleeve passes directly through the lens. Exercise
  // every vertex on the real mesh at 30 Hz including the in-between poses.
  const part = await grip(), h = part.gloves.geometry.attributes.position;
  const q = new Vector3();
  for (const [aspect,turn] of [[16/9,0],[884/734,0],[2.36,-.42],[2.36,.42]]) {
    const {arm,sim,pose,shears,u} = station(28,true);
    arm.yaw += turn;
    const camera = new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,aspect,.008,1.6);
    const eye = camera.clone();
    let prev = null;
    for (let tick=0; tick<69; tick++) {
      sim.step();
      sim.step();
      const t = u.world.time-u.cutWire.t0;
      assert.equal(pose(),'wire_cutters');
      const pitch = lensAt(arm,camera);
      setEye(eye);
      shears.seat(arm,part,eye,camera);
      eye.updateMatrixWorld();
      if (t>=.60 && t<=2.18) {
        const nip = new Vector3(0,0,.162).project(eye);
        const wrist = new Vector3(-.084,.052,-.178).project(eye);
        if (prev) {
          assert.ok(Math.abs(pitch-prev.pitch)<.075,'sudden pitch change at '+t);
          assert.ok(nip.distanceTo(prev.nip)<.32,'jerk at the blades at '+t);
          assert.ok(wrist.distanceTo(prev.wrist)<.40,'jerk at the wrist at '+t);
        }
        prev = {nip,wrist,pitch};
        let closest = Infinity, shown = 0;
        for (let i=0;i<h.count;i++) {
          q.fromBufferAttribute(h,i).multiplyScalar(.001).applyMatrix4(eye.matrixWorldInverse);
          const depth = -q.z;
          q.applyMatrix4(eye.projectionMatrix);
          if (Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z))>=1) continue;
          assert.ok(i<h.count-120,'open sleeve edge on sweep');
          closest = Math.min(closest,depth);
          shown++;
        }
        assert.ok(closest>.14,'sleeve crosses the lens at '+t);
        assert.ok(shown>500,'missing grip at '+t);
      }
      shears.restore(part);
    }
    assert.equal(sim.count('device',e=>e.sfx==='cutters_snip'),5);
  }
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

test('Cutter handles clear the actual fingers throughout the squeeze',async()=>{
  const part = await grip(), {sim,arm,pose,shears} = station(28,true);
  const hand = new MeshBVH(part.gloves.geometry,{indirect:true});
  const cutters = new MeshBVH(part.weapon.geometry,{indirect:true});
  const mm = new Matrix4().makeScale(.001,.001,.001);
  const camera = new PerspectiveCamera(), eye = camera.clone();
  const openings = new Set();
  for (let i=0;i<65;i++) {
    sim.step();
    pose();
    lensAt(arm,camera);
    setEye(eye);
    shears.seat(arm,part,eye,camera);
    const aperture = Math.round(100*shears.open);
    if (!openings.has(aperture)) {
      openings.add(aperture);
      cutters.refit();
      hand.refit();
      const hit = cutters.bvhcast(hand,mm,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
      assert.ok(!hit,'handle entered the hand at '+aperture+'%');
    }
    shears.restore(part);
  }
  assert.ok(openings.has(0) && openings.has(100) && openings.size>8);
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

function fenceStation(id){
  const m = MISSIONS.find(m=>m.id===id), live=id==='m03';
  const def=m.structures.find(f=>f.id===(live?'st_fence':'fence_ne'));
  const [x,z,s,t]=live?[59.3,78,57.6,79]:[156.6,13.4,156.6,14.6];
  const sim = makeSim({size:m.size,structures:[structuredClone(def)],
    commandos:[{role:'sapper',x,z,inventory:{wireCutters:1}}]
  },{brains:false});
  const parts=new Parts();
  buildWireRun('chainlink',def.points??def.segments[0],def,{parts,runKey:'run'});
  const u=sim.cmd('sapper');
  const arm={unit:u,yaw:-Math.PI/2-Math.atan2(t-z,s-x),eye:1,raise:1};
  assert.ok(u.issue({type:'ability',id:'cutters',target:{x:s,z:t}}));
  assert.ok(sim.run(8,()=>!!u.cutWire));
  u.world.game={mapHandle:{wire:{parts}}};
  return {sim,arm,u,parts};
}

test('E04 and M03 cutter jaws land on the actual rendered diamond strands',async()=>{
  const part=await grip(), q=new Vector3(), ray=new Raycaster();
  const h=part.gloves.geometry.attributes.position;
  for (const id of ['e04','m03']) {
    const {arm,u,sim,parts}=fenceStation(id), shears=new EyeShears();
    const wire=new Mesh(panelGeometry(parts.panels));
    wire.material.side=DoubleSide;
    const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.008,1.6);
    const eye=camera.clone(), socket={real:{inner:{}}};
    const c=u.cutWire, original={...c}, normal=new Vector3(c.nx,0,c.nz);
    let hits=0, clearance=Infinity;
    while (u.cutWire===c && hits<5) {
      const t=u.world.time-c.t0;
      u.object3d.position.set(u.x,u.y,u.z);
      const model=u.model;
      try { u.model=socket; cutFrame(u,dt); } finally { u.model=model; }
      shears.sample(arm,dt);
      lensAt(arm,camera);
      setEye(eye);
      shears.seat(arm,part,eye,camera);
      eye.updateMatrixWorld();
      if (Math.abs(t-[.6,.95,1.55,1.85,2.15][hits])<.001) {
        const toWorld=new Matrix4().multiplyMatrices(camera.matrixWorld,eye.matrixWorldInverse);
        const jaw=new Vector3(0,0,.162).applyMatrix4(toWorld);
        ray.set(jaw.clone().addScaledVector(normal,.12),normal.clone().negate());
        const hit=ray.intersectObject(wire)[0];
        assert.ok(hit && hit.point.distanceTo(jaw)<.001,id+' jaw misses panel at '+t);
        const {x,y}=hit.uv, delta=d=>Math.abs(d-Math.round(d));
        assert.ok(Math.min(delta(2*(x+y)),delta(2*(x-y)))<.005,id+' closed between wires at '+t);
        for (let i=0;i<h.count;i++) {
          q.fromBufferAttribute(h,i).multiplyScalar(.001).applyMatrix4(toWorld);
          clearance=Math.min(clearance,q.sub(jaw).dot(normal));
        }
        hits++;
      }
      shears.restore(part);
      sim.step();
    }
    assert.deepEqual(c,original);
    assert.equal(hits,id==='e04'?5:1);
    assert.ok(clearance>.02,id+' glove crosses the wire, clearance '+clearance);
    wire.geometry.dispose();
    wire.material.dispose();
  }
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

test('The crawling ready grip folds before the E04 mesh, and releases across the opening',async()=>{
  const part=await grip(), s=new EyeShears(), {arm,u}=fenceStation('e04');
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.008,1.6);
  const eye=camera.clone(), v=new Vector3(), transform=new Matrix4();
  arm.held='wire_cutters';
  assert.equal(s.sample(arm,dt),null);
  const ready=()=>{
    setEye(eye);
    eye.position.z+=.042*.75;
    eye.rotateX(.125*.75);
    eye.updateMatrixWorld();
  };
  for (const turn of [0,.42,-.42]) {
    camera.rotation.set(-.115,Math.PI+turn,0,'YXZ');
    let prev=null;
    for (let i=0;i<=30;i++) {
      // f84 crawl lens lead ends 225 mm from the visible panel.
      camera.position.set(156.75,.305,13.70+i*.0225);
      camera.updateMatrixWorld();
      ready();
      s.seat(arm,part,eye,camera);
      eye.updateMatrixWorld();
      transform.multiplyMatrices(camera.matrixWorld,eye.matrixWorldInverse);
      const nip=new Vector3(0,0,.162).project(eye);
      assert.ok(!prev || nip.distanceTo(prev)<.16,'ready tool jump on approach');
      prev=nip;
      assert.ok(Math.max(Math.abs(nip.x),Math.abs(nip.y))<.92);
      for (const mesh of part.motion.children) {
        const a=mesh.geometry.attributes.position;
        let clear=1;
        for (let j=0;j<a.count;j++) {
          v.fromBufferAttribute(a,j).multiplyScalar(mesh.scale.x).applyMatrix4(transform);
          clear=Math.min(clear,14.6-v.z);
        }
        assert.ok(clear>.001,'ready tool crossed the visible panel by '+(-clear));
      }
    }
  }
  // After a cut, the same camera pose must have its ordinary reach.
  const wire=u.world.game.mapHandle.wire;
  wire.holes=new Map([['run',[{d:156.75-42.4}]]]);
  u.world.grid.version++;
  ready();
  const before=eye.matrixWorld.clone();
  s.seat(arm,part,eye,camera);
  eye.updateMatrixWorld();
  assert.ok(before.equals(eye.matrixWorld));
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

test('The M03 live bite visibly recoils from the wire and stays in frame',async()=>{
  const part=await grip(), {arm,u,sim}=fenceStation('m03'), s=new EyeShears();
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.008,1.6);
  const eye=camera.clone(), socket={real:{inner:{}}}, model=u.model;
  const h=part.gloves.geometry.attributes.position, q=new Vector3();
  let last=null, shocks=0, recoil=0;
  const hp=u.hp;
  sim.step();
  for (let i=0;i<28;i++) {
    u.object3d.position.set(u.x,u.y,u.z);
    try { u.model=socket; cutFrame(u,dt); } finally { u.model=model; }
    if (!s.sample(arm,2*dt)) break;
    lensAt(arm,camera);
    setEye(eye);
    eye.position.z+=.042*.3;
    eye.rotateX(.125*.3);
    s.seat(arm,part,eye,camera);
    eye.updateMatrixWorld();
    const nip=new Vector3(0,0,.162).project(eye);
    if (u.cutWire.phase==='shock') {
      assert.ok(last && nip.distanceTo(last)<.36,'shock teleports the jaw');
      recoil=Math.max(recoil,last.y-nip.y);
      shocks++;
    }
    assert.ok(Math.abs(nip.y)<.78,'blade through the bottom on bite or recoil');
    let n=0;
    for (let j=0;j<h.count;j++) {
      q.fromBufferAttribute(h,j).multiplyScalar(.001).project(eye);
      if (Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z))<1) n++;
    }
    assert.ok(n>400,'lost hand at '+i+', showing '+n);
    last=nip;
    s.restore(part);
    sim.step();
    sim.step();
  }
  assert.ok(shocks>=4 && recoil>.12);
  assert.equal(hp-u.hp,20);
  for (const m of part.motion.children) { m.geometry.dispose(); m.material.dispose(); }
});

test('Looking away, cancellation and live wire release the local view without changing the order',()=>{
  for (const live of [false,true]) {
    const {arm,sim,shears,pose,u} = station(28,true,live);
    const camera = new PerspectiveCamera();
    sim.run(live ? .55 : 1.9);
    assert.equal(pose(),'wire_cutters');
    const yaw = arm.yaw;
    const pitch = lensAt(arm,camera,.035);
    assert.equal(lensAt(arm,camera,.035),pitch,'paused repaint');
    arm.yaw+=Math.PI;
    near(lensAt(arm,camera),.16);
    arm.yaw=yaw;
    const hp=u.hp;
    if (live) sim.run(.05);
    else assert.ok(u.issue({type:'stop'}));
    assert.equal(u.cutWire.phase,live ? 'shock' : 'abort');
    assert.equal(pose(),'wire_cutters');
    near(lensAt(arm,camera,.035),pitch,.14);
    sim.run(.36);
    assert.equal(pose(),null);
    assert.equal(shears.sample(arm,0),null);
    assert.equal(u.hp,hp-(live ? 20 : 0));
    assert.equal(sim.world.grid.fenceHoleCount,0);
    assert.equal(sim.count('device',e=>e.sfx==='cutters_snip'),live ? 1 : 4);
  }
});

test('A live fence releases the hands before the view settles',()=>{
  const {arm,sim,pose,u}=station(28,false,true);
  const camera=new PerspectiveCamera();
  sim.run(.47);
  let peak=0, tail=0, last=null;
  for (let i=0;i<39;i++) {
    pose();
    const angle=lensAt(arm,camera);
    if (last!==null) peak=Math.max(peak,Math.abs(angle-last));
    if (!u._cutVis?.hooked && settlingWire(arm) && angle>.17) tail++;
    last=angle;
    near(lensAt(arm,camera),angle);
    sim.run(1/60);
  }
  assert.equal(u.cutWire.phase,'shock');
  assert.ok(tail>3);
  assert.ok(peak<.060,'camera snap '+peak);
  near(last,.16);
  assert.equal(settlingWire(arm),false);
});
