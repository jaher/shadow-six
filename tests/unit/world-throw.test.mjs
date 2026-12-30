import { Box3, Group, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { angleDiff, rotYToHeading } from '../../src/core/math.js';
import { proneClear } from '../../src/world/placement.js';
import { Commando } from '../../src/entities/commando.js';
import { maskFlight, unmaskFlight, worldThrowFrame } from '../../src/art/world-throw.js';
import { UnitModel, charactersFrame } from '../../src/art/unit-model.js';
import { equipProp } from '../../src/art/characters/commandos_b/weapons.js';
import { equipProp as guestProp, solveGrip } from '../../src/art/characters/guests/weapons.js';
import '../../src/abilities/bcd-throw.js';
import { makeSim } from './abilsim.mjs';
import { inspectThrow } from './throw-camera.mjs';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

const items = { grenade:'mills_bomb', stone:'stone', cigarettes:'cig_pack' };
async function library() {
  const load = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  load.register(() => ({ name:'geometry-only', loadTexture:()=>Promise.resolve(null) }));
  const file = new URL('../../assets/characters/weapons/weapons_b.glb',import.meta.url);
  const g = await load.parseAsync(readGlbArrayBuffer(file),'');
  return Object.fromEntries(g.scene.children.map(root => [root.name,{root}]));
}

// The distributed rig and clip-bound props still run their post hooks.
// Drive the order and projectile through the usual simulation and mixer.
async function setup(actor,lib,id,action,low=false,heading=0) {
  const h = await actor(id), root = new Group(), body = new Group();
  body.name = 'body';
  root.add(body);
  body.add(h.object);
  const role = id.startsWith('marine') ? 'diver' : id.split('_')[0];
  const campaign = action==='grenade' ? 'BEL' : 'BCD';
  const sim = makeSim({campaign},{brains:false}), {world} = sim;
  const u = new Commando({campaign,role,x:10,z:10,heading,inventory:{stones:3,cigarettes:3,grenade:3}});
  const guest = role==='tonino' || role==='grethe';
  const real = {
    root, inner:h, characterId:id, entry:{group:'commandos'}, ready:Promise.resolve(),
    hasAnim:n => !!h.clip(n),
    setAnim(n,o={}) {
      h.setAnim(n,{loop:o.loop!==false,fade:o.fade,timeScale:o.speed ?? 1,transition:o.transition});
    },
    setWeapon:() => h.weapon, weaponName:() => h.weaponName, getSocket:n => h.bones[n],
    throwable:n => lib[n].root.clone(true),
    equipProp:n => guest ? guestProp(h,lib,n) : equipProp(h,lib,n),
    update(dt) { h.update(dt); return true; },
  };
  const model = u.model = new UnitModel(real,{faction:'player',role});
  u.object3d = root;
  model.unit = u;
  world.add(u);
  await model.ready;
  function frame(dt=1/60,alpha=1) {
    charactersFrame(false);
    u.syncTransform(alpha);
    u.renderUpdate(dt);
    root.updateMatrixWorld(true);
    for (const s of world.projectiles) s.syncTransform(alpha);
    worldThrowFrame(world,alpha);
  }
  function step() {
    u.savePrev();
    for (const s of world.projectiles) s.savePrev();
    sim.step();
  }
  function start(distance=9) {
    const target = {x:u.x+.6*distance,z:u.z+.8*distance};
    assert.ok(u.issue({type:'ability',id:action,target}),id+' '+action);
  }
  if (low) u.setStance('crawl');
  for (let i=0;i<(low ? 90 : 15);i++) { step(); frame(); }
  const props = () => h.bones.hand_r.children.filter(o=>o.visible && /^prop_/.test(o.name));
  return {u,h,world,step,start,frame,props,real};
}

function gap(gun,groundY) {
  const p = new Vector3();
  let min = Infinity;
  gun.traverse(o => {
    if (!o.isMesh) return;
    const v = o.geometry.attributes.position;
    for (let i=0;i<v.count;i++) {
      p.fromBufferAttribute(v,i).applyMatrix4(o.matrixWorld);
      min = Math.min(min,p.y-groundY(p.x,p.z));
    }
  });
  return min;
}

// Use the centre of the actual held mesh in its local axes. The GLB's
// object origin is a socket on some kits.
function center(obj) {
  const box = new Box3(), inv = obj.matrixWorld.clone().invert(), frame = new Matrix4();
  obj.traverse(m => {
    if (!m.isMesh) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(frame.multiplyMatrices(inv,m.matrixWorld)));
  });
  return box.getCenter(new Vector3()).applyMatrix4(obj.matrixWorld);
}

function firstFlight(world,shot,last,label) {
  const scene = new Group(), o = shot.object3d;
  scene.add(o);
  const pos = o.position.clone();
  try {
    maskFlight(world,null,0);
    assert.equal(o.visible,false,label+' missed visual flight');
    const delta = last.distanceTo(center(scene.children[1]));
    assert.ok(delta<.001,label+' palm gap '+delta);
  } finally {
    unmaskFlight();
  }
  assert.ok(o.visible && pos.equals(o.position));
}

test('world throws keep the right item through the last tick and launch at the palm',async () => {
  const lib = await library();
  const kits = ['sapper','greenberet','sniper','marine','marine_diver','driver','driver_burns','spy','spy_disguise','grethe','grethe_aux','tonino'];
  const cases = [];
  for (const id of kits) {
    const kinds = id.startsWith('grethe') ? ['cigarettes'] : ['cigarettes','stone'];
    if (id==='sapper') kinds.push('grenade');
    for (const kind of kinds) cases.push([id,kind,false],[id,kind,true]);
  }
  await eachCast(cases,async (actor,[id,action,low]) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,id,action,low,Math.atan2(.8,.6));
    const armed = low && !!h.weapon?.visible && ['sniper','marine','marine_diver','driver','driver_burns'].includes(id);
    const grade = id==='sniper' || id==='marine_diver' ? (x,z)=>.08*(x-10)-.127*(z-10) : ()=>0;
    if (armed) world.groundY = grade;
    start();
    const task = u.currentAction, n = Math.round(task.dur*60);
    const inspect = inspectThrow(u,h);
    let held, elbow, wrist;
    const stock = armed ? h.weapon : null;
    if (armed) assert.ok(stock,id+' issued stock');
    let rest;
    for (let i=1;i<=n+35;i++) {
      step();
      const time = world.time, order = u.currentAction;
      frame();
      const label = id+' '+action+' '+u.stance+' tick '+i;
      inspect(label);
      assert.equal(world.time,time,label);
      assert.equal(u.currentAction,order,label);
      if (stock && i>=7 && i<=n+18) {
        if (!rest) rest = stock.getWorldPosition(new Vector3());
        assert.ok(stock.getWorldPosition(new Vector3()).distanceTo(rest)<.001,label+' threw the long gun');
        if (i===n-1) {
          const lift = gap(stock,grade);
          assert.ok(stock.visible && lift>=0 && lift<.005,label+' stock off ground '+lift);
        }
      }
      const visible = props();
      if (i>n*.3 && i<n) {
        assert.deepEqual(visible.map(o=>o.name),['prop_'+items[action]],label);
        if (i===n/2) {
          const grip = solveGrip(h,visible[0]);
          assert.equal(grip.length,15,label);
          for (const {bone,q} of grip) {
            assert.ok(bone.quaternion.angleTo(q)<Math.PI/180,label+' '+bone.name+' lost finger contact');
          }
        }
        if (i===n-1) held = center(visible[0]);
      }
      if (i>=n) assert.equal(visible.length,0,label+' duplicate item');
      if (i===n) {
        const [shot] = world.projectiles;
        assert.equal(shot.thrower,u);
        assert.equal(shot.projKind,action==='cigarettes' ? 'pack' : action);
        shot.syncTransform(0);
        firstFlight(world,shot,held,label);
      }
      const e = h.bones.lowerarm_r.getWorldPosition(new Vector3());
      const w = h.bones.hand_r.getWorldPosition(new Vector3());
      if (i>2) {
        assert.ok(elbow.distanceTo(e)<.2,label+' elbow flips');
        assert.ok(wrist.distanceTo(w)<.205,label+' wrist jumps');
      }
      elbow=e; wrist=w;
    }
    if (stock) {
      assert.equal(stock.parent,h.bones.hand_r);
      assert.ok(gap(stock,grade)>.02,id+' never lifted the gun');
    }
  });
});

test('world throw can first render near release, pause at a subframe and skip past recovery',async () => {
  const lib = await library();
  await eachCast(['sapper','tonino'],async (actor,id) => {
    const {world,step,start,frame,props} = await setup(actor,lib,id,'stone');
    start(.5);
    for (let i=1;i<=23;i++) step();
    frame(23/60,.7);
    const first = center(props()[0]);
    frame(0,.7);
    assert.ok(first.distanceTo(center(props()[0]))<1e-5,id+' paused drift');
    frame(0,1);
    const last = center(props()[0]);
    step();
    frame(1/60,0);
    assert.equal(props().length,0);
    firstFlight(world,world.projectiles[0],last,id+' short throw');
    for (let i=0;i<45;i++) step();
    frame(.75);
    assert.equal(props().length,0);
  });
});

test('world throw retires the item on cancellation, even during native clip playout',async () => {
  const lib = await library();
  await eachCast(['sapper','grethe'],async (actor,id) => {
    const {u,world,step,start,frame,props} = await setup(actor,lib,id,'cigarettes');
    start();
    for (let i=0;i<12;i++) { step(); frame(); }
    assert.deepEqual(props().map(p=>p.name),['prop_cig_pack']);
    assert.ok(u.cancelAction());
    for (let i=0;i<48;i++) {
      step(); frame();
      assert.equal(props().length,0,id+' reappeared after cancellation');
      assert.equal(world.projectiles.length,0);
    }
  });
});

test('an immediate second throw and a replaced order keep the displayed stroke',async () => {
  const lib = await library();
  await eachCast(['greenberet','sapper'],async (actor,id) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,id,'stone',id==='greenberet');
    start();
    const n = Math.round(u.currentAction.dur*60);
    let wrist, elbow;
    for (let i=1;i<=3*n;i++) {
      if (i===n+1 || i===2*n-7) start();
      step(); frame();
      const w = h.bones.hand_r.getWorldPosition(new Vector3());
      const e = h.bones.lowerarm_r.getWorldPosition(new Vector3());
      if (wrist) {
        assert.ok(w.distanceTo(wrist)<.205,id+' jumped at '+i);
        assert.ok(e.distanceTo(elbow)<.2,id+' elbow at '+i);
      }
      assert.ok(props().length<=1);
      if (i===n || i===3*n-8) {
        const shot = world.projectiles.at(-1);
        assert.equal(shot.thrower,u);
        assert.ok(shot.t<=1/60+.0001);
        assert.equal(props().length,0);
      }
      wrist=w; elbow=e;
    }
  });
});

test('Stop and Move cancel the throw without the old clip firing an empty hand',async () => {
  const lib = await library();
  await eachCast([
    ['greenberet','stone'], ['sapper','cigarettes'], ['sapper','grenade',true], ['sniper','stone',true],
  ],async (actor,[id,action,low]) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,id,action,low);
    const wrist = () => h.bones.hand_r.getWorldPosition(new Vector3());
    const elbow = () => h.bones.lowerarm_r.getWorldPosition(new Vector3());
    for (const [fraction,move] of [[.5,false],[.85,true]]) {
      start();
      const cut = Math.floor(u.currentAction.dur*60*fraction);
      for (let i=0;i<cut;i++) { step(); frame(); }
      let w = wrist(), e = elbow();
      assert.equal(props().length,1,id+' winding');
      const x = u.x, z = u.z;
      assert.ok(u.issue(move ? {type:'move',x:x+.48,z:z+.64} : {type:'stop'}));
      const label = id+' '+action+' '+(move ? 'move' : 'stop');
      for (let i=0;i<80;i++) {
        step(); frame();
        const next = wrist(), arm = elbow();
        assert.equal(u.currentAction,null,label);
        assert.equal(props().length,0,label+' cancelled prop');
        assert.equal(world.projectiles.length,0,label+' cancelled launch');
        assert.ok(w.distanceTo(next)<.205,label+' wrist jumped at '+i+' '+w.distanceTo(next));
        assert.ok(e.distanceTo(arm)<.20,label+' elbow jumped at '+i+' '+e.distanceTo(arm));
        if (i===4) {
          frame(0);
          assert.ok(next.distanceTo(wrist())<.001,label+' drift on pause');
        }
        w=next; e=arm;
      }
      assert.ok(Math.abs(Math.hypot(u.x-x,u.z-z)-(move ? .8 : 0))<.01,label+' movement');
    }
  });
});

test('a shoulder release keeps the exact held mesh, then hands off to the flight and restores on draw exit',async () => {
  const lib = await library();
  await eachCast([
    ['sapper','grenade'], ['greenberet','stone',true], ['tonino','cigarettes'],
  ],async (actor,[id,action,low]) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,id,action,low);
    const scene = new Group();
    const camera = {position:new Vector3(u.x-3,1.4,u.z-4)};
    start();
    const n = Math.round(u.currentAction.dur*60);
    for (let i=1;i<n;i++) { step(); frame(); }
    const [held] = props();
    const last = new Box3().setFromObject(held,true);
    const original = held.matrixWorld.clone();
    step(); frame(1/60,0);
    const shot = world.projectiles[0], o = shot.object3d;
    scene.add(o);
    const draw = (view,alpha,expected,check) => {
      const pos = o.position.clone(), scale = o.scale.clone(), q = o.quaternion.clone(), t = shot.t;
      try {
        maskFlight(world,view,alpha);
        assert.equal(o.visible,!expected,id+' flight visibility');
        assert.equal(scene.children.length,expected ? 2 : 1);
        if (expected) check(scene.children[1]);
      } finally {
        unmaskFlight();
      }
      assert.ok(o.visible && scene.children.length===1 && scene.children[0]===o);
      assert.ok(o.position.equals(pos) && o.scale.equals(scale) && o.quaternion.equals(q));
      assert.equal(shot.t,t);
    };
    o.visible = false;
    maskFlight(world,camera,0);
    unmaskFlight();
    assert.ok(!o.visible && scene.children.length===1,id+' first-person mask lost');
    o.visible = true;
    const delta = center(held).sub(o.position);
    let shown;
    draw(camera,0,true,mesh=>{
      assert.equal(mesh.geometry,held.geometry);
      assert.equal(mesh.material,held.material);
      const b = new Box3().setFromObject(mesh,true);
      assert.ok(b.min.distanceTo(last.min)<.005 && b.max.distanceTo(last.max)<.005,id+' release pop');
      const v = new Vector3(), w = new Vector3();
      const points = mesh.geometry.attributes.position;
      for (let i=0;i<points.count;i++) {
        v.fromBufferAttribute(points,i);
        w.copy(v).applyMatrix4(original);
        assert.ok(v.applyMatrix4(mesh.matrixWorld).distanceTo(w)<.005,id+' vertex '+i);
      }
      shown = mesh;
    });
    draw(camera,0,true,mesh=>assert.equal(mesh,shown));
    for (let j=1;j<=14;j++) {
      step(); frame(1/60,0);
      draw(camera,0,j<14 || action!=='grenade',mesh=>{
        assert.equal(mesh,shown);
        const p = Math.min(1,j/13.5);
        const expected = o.position.clone().addScaledVector(delta,1-p*p*(3-2*p));
        assert.ok(center(mesh).distanceTo(expected)<.011,id+' drift');
        if (j===13) {
          const b = new Box3().setFromObject(mesh,true), end = new Box3().setFromObject(o,true);
          assert.ok(b.min.distanceTo(end.min)<.025 && b.max.distanceTo(end.max)<.025,id+' exit pop');
        }
      });
    }
    // A front view may bring the shot within a metre of the lens.
    // At this instant it must still have its original size.
    camera.position.copy(o.position).addScalar(.4);
    draw(camera,0,true,mesh=>assert.ok(mesh.scale.distanceTo(new Vector3(1,1,1))<.001));
    assert.throws(()=>draw(camera,0,true,()=>{throw Error('interrupted draw');}),/interrupted draw/);
    assert.ok(o.visible && scene.children.length===1);
    for (let j=0;j<12;j++) { step(); frame(); }
    draw(camera,1,action!=='grenade',mesh=>{
      assert.equal(mesh.material,held.material);
      o.updateMatrixWorld(true);
      assert.ok(center(mesh).distanceTo(center(o))<.002,id+' landing drift');
    });
    assert.equal(props().length,0);
    assert.equal(shown.parent,null);
    assert.ok(h.bones.hand_r.children.includes(held));
  });
});


test('a cross-body order turns the whole visible rig, including digits, at the same instant',async () => {
  const lib = await library();
  await eachCast([
    ['sapper','grenade'], ['driver','stone',true], ['spy_disguise','cigarettes'],
    ['grethe_aux','cigarettes',true], ['tonino','stone'],
  ],async (actor,[id,action,low]) => {
    const aim = Math.atan2(.8,.6);
    const {u,h,step,start,frame,world} = await setup(actor,lib,id,action,low,aim+Math.PI-.02);
    const { root } = u.model;
    let last = root.quaternion.clone();
    const position = new Matrix4(), native = new Vector3(), current = new Vector3();
    start();
    const n = Math.round(u.currentAction.dur*60);
    for (let j=0;j<=n+25;j++) {
      step();
      for (const alpha of [.15,.81,1]) {
        frame(alpha===.15 ? 1/60 : 0,alpha);
        // Do not call getWorldPosition. It would update the stale
        // parents we need to catch before the renderer skins the mesh.
        for (const b of Object.values(h.bones)) {
          if (!b.parent) continue;
          native.setFromMatrixPosition(position.multiplyMatrices(b.parent.matrixWorld,b.matrix));
          current.setFromMatrixPosition(b.matrixWorld);
          assert.ok(current.distanceToSquared(native)<1e-10,id+' '+b.name+' stale on '+j);
        }
        assert.ok(root.quaternion.angleTo(last)<.19,id+' snapped turn at '+j);
        last.copy(root.quaternion);
      }
      if (j===n-2) {
        assert.ok(Math.abs(root.rotation.y-(Math.PI/2-aim))<.0001,id+' missed facing');
        assert.ok(Math.abs(u.heading-aim)<.0001,id+' gameplay direction');
      }
    }
    assert.equal(world.projectiles.length,1,id);
  });
});

test('moving on a prone release keeps the low stroke, then returns to the real crawl',async () => {
  const lib = await library();
  const aim = Math.atan2(.8,.6);
  await eachCast([['driver_burns','stone',1],['sapper','grenade',-1]],async (actor,[id,action,direction]) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,id,action,true,aim);
    const point = name => h.bones[name].getWorldPosition(new Vector3()).sub(u.model.root.position);
    start();
    const release = Math.round(u.currentAction.dur*60);
    for (let i=1;i<=release;i++) { step(); frame(); }
    assert.equal(world.projectiles.length,1);
    let wrist = point('hand_r'), knee = point('calf_l');
    const x = u.x, z = u.z;
    assert.ok(u.issue({type:'move',x:x+.9*direction,z:z+1.2*direction}));
    for (let i=0;i<85;i++) {
      step(); frame();
      const w = point('hand_r'), k = point('calf_l');
      if (h.weaponName==='thompson') assert.ok(gap(h.weapon,()=>0)>=0,id+' receiver sank after release at '+i);
      assert.ok(point('Head').y<.4,id+' rose on frame '+i);
      assert.ok(k.distanceTo(knee)<.10,id+' knee popped on frame '+i);
      assert.ok(w.distanceTo(wrist)<.12,id+' wrist popped on frame '+i);
      assert.equal(props().length,0);
      if (i===10) {
        frame(0);
        assert.ok(point('hand_r').distanceTo(w)<.001,id+' drifted on pause');
      }
      wrist=w;
      knee=k;
    }
    assert.ok(Math.hypot(u.x-x,u.z-z)>1,id+' stopped moving');
    assert.ok(!u.currentAction && u.stance==='crawl');
  });
});

test('a reversed crawl order can cross the opposite heading during throw cancellation',async () => {
  const lib = await library(), aim = Math.atan2(.8,.6);
  await eachCast([-2.85,2.85],async (actor,angle) => {
    const {u,h,world,step,start,frame,props} = await setup(actor,lib,'driver_burns','stone',true,aim-angle);
    const root = u.model.root;
    const pos = obj => obj.getWorldPosition(new Vector3()).sub(root.position);
    // The ordinary crawl animates the gun in hand. Use the same route
    // without the cancelled throw as the moving reference.
    const control = await setup(actor,lib,'driver_burns','stone',true,aim-angle);
    start();
    step(); frame();
    control.step(); control.frame();
    const retreat = aim-2*angle, x = u.x, z = u.z;
    const move = {type:'move',x:x+1.25*Math.cos(retreat),z:z+1.25*Math.sin(retreat)};
    assert.ok(u.issue(move));
    assert.ok(control.u.issue({...move}));
    let yaw = root.quaternion.clone(), hand = pos(h.bones.hand_r), stock = pos(h.weapon);
    for (let i=1;i<=120;i++) {
      step(); frame();
      control.step(); control.frame();
      const now = pos(h.bones.hand_r), gun = pos(h.weapon);
      assert.ok(gap(h.weapon,()=>0)>=0,'receiver sank after cancellation at '+i);
      assert.ok(root.quaternion.angleTo(yaw)<.19,'changed turn direction at '+i);
      assert.ok(now.distanceTo(hand)<.19 && gun.distanceTo(stock)<.19,'lost grip at '+i);
      assert.ok(pos(h.bones.Head).y<.4,'stood up at '+i);
      assert.equal(props().length,0,'showed the cancelled stone');
      assert.equal(world.projectiles.length,0);
      if (i===7) {
        frame(0);
        assert.ok(pos(h.weapon).distanceTo(gun)<.001,'shifted weapon on paused draw');
      }
      yaw.copy(root.quaternion); hand=now; stock=gun;
    }
    assert.ok(Math.hypot(u.x-x,u.z-z)>1 && u.stance==='crawl');
    const held = control.h.weapon;
    assert.ok(h.weapon.parent===h.bones.hand_r && h.weapon.position.distanceTo(held.position)<.001);
    assert.ok(h.weapon.quaternion.angleTo(held.quaternion)<.001,'leaked weapon rotation');
  });
});

test('eye handoff keeps the live centre, even with a second throw in flight',async () => {
  const lib = await library();
  await eachCast([
    ['grethe','cigarettes'], ['greenberet','stone',true], ['sapper','grenade'],
  ],async (actor,[id,action,low]) => {
    const {u,world,step,start,frame,props} = await setup(actor,lib,id,action,low);
    const scene = new Group();
    start();
    const n = Math.round(u.currentAction.dur*60);
    for (let i=1;i<n;i++) { step(); frame(); }
    const [held] = props();
    step(); frame();
    const [first] = world.projectiles;
    const o = first.object3d;
    scene.add(o);
    o.visible = false;
    try {
      maskFlight(world,null,1,first);
      assert.equal(scene.children.length,1,id+' eye duplicate');
    } finally {
      unmaskFlight();
    }
    assert.ok(!o.visible,id+' original visibility');
    o.visible = true;
    start();
    const mills = action==='grenade';
    let last;
    for (let i=1;i<=(mills ? 10 : n);i++) {
      step(); frame();
      const also = i===n;
      if (also) {
        assert.equal(world.projectiles.length,2,id);
        scene.add(world.projectiles[1].object3d);
      }
      try {
        maskFlight(world,null,1);
        if (mills) {
          assert.ok(o.visible && scene.children.length===1,'detailed Mills already in flight');
        } else {
          assert.ok(!o.visible && scene.children.length===(also ? 4 : 2),id+' visible '+i);
          const visual = scene.children[also ? 2 : 1];
          if (last) assert.equal(visual,last);
          last = visual;
          assert.equal(visual.geometry,held.geometry);
          assert.equal(visual.material,held.material);
          o.updateMatrixWorld(true);
          assert.ok(center(visual).distanceTo(center(o))<.001,id+' second correction');
          if (also) {
            const other = scene.children[3];
            assert.equal(other.geometry,held.geometry);
            assert.ok(center(other).distanceTo(center(visual))>2,id+' two distinct flights');
          }
        }
      } finally {
        unmaskFlight();
      }
      assert.equal(scene.children.length,also ? 2 : 1);
      for (const s of scene.children) assert.ok(s.visible);
    }
  });
});

test('the first step of a standing throw follows its visible turn through new orders and stops',async () => {
  const lib = await library(), aim = Math.atan2(.8,.6);
  await eachCast([
    ['sapper','grenade',1], ['greenberet','stone',-1], ['tonino','cigarettes',1],
  ],async (actor,[id,action,sign]) => {
    const {u,h,step,start,frame,world,props} = await setup(actor,lib,id,action,false,aim+sign*Math.PI/2);
    const root = u.model.root, b = h.bones;
    const read = () => [b.foot_l,b.foot_r,b.calf_l,b.calf_r].map(j=>j.getWorldPosition(new Vector3()));
    let before = read();
    start();
    const n = Math.round(u.currentAction.dur*60);
    for (let i=1;i<=n+87;i++) {
      if (i===n+1 || i===n+8) {
        // Reissue at release, then redirect that second wind-up.
        const turn = aim+sign*(i===n+1 ? 1.8 : -.6);
        assert.ok(u.issue({type:'ability',id:action,target:{x:u.x+8*Math.cos(turn),z:u.z+8*Math.sin(turn)}}));
      }
      if (i===n+14) assert.ok(u.issue({type:'stop'}));
      step(); frame();
      const now = read(), label = id+' tick '+i;
      const side = now[0].clone().sub(now[1]).applyQuaternion(root.quaternion.clone().invert());
      assert.ok(side.x>.12,label+' crossed feet');
      for (let j=0;j<4;j++) {
        const distance = now[j].distanceTo(before[j]);
        assert.ok(distance<(i===1 ? .055 : .11),label+' leg jump '+j+' '+distance);
      }
      if (i===4 || i===n+10 || i===n+18) {
        frame(0);
        read().forEach((p,j)=>assert.ok(p.distanceTo(now[j])<.001,label+' pause drift'));
      }
      if (i===n) assert.equal(world.projectiles.length,1);
      if (i>=n+14) {
        assert.ok(!u.currentAction && !props().length,label+' late throw');
        assert.ok(world.projectiles.length<=1,label+' second projectile');
      }
      before = now;
    }
    assert.ok(u.stance==='stand' && !u.model._turnStep?.feet);
  });
});

test('a side throw beside the E06 church steps keeps the arm and the returning stock on the near side',async () => {
  const lib = await library();
  await eachCast(['driver','greenberet','marine_diver'],async (actor,id) => {
    const {u,h,world,step,frame,props} = await setup(actor,lib,id,'stone',true,Math.PI/3);
    // A local copy of the quarter-metre standing stamp with the same
    // offset from the Driver as the near face of the granite stair cheek.
    const cells=[];
    for (let i=42;i<=46;i++) for (let j=22;j<40;j++) cells.push(i+','+j);
    world.grid.solidStamp('church',cells);
    const x = u.x = u.prevX = 9.82322330470336;
    const z = u.z = u.prevZ = 9.67677669529664;
    const target = {x:15,z:9.5}, root = u.model.root;
    const visible = h.parts.LOD0, v = new Vector3(), bind = new Matrix4();
    const moving = id==='marine_diver', stop = id==='greenberet';
    function outside(mesh,tick) {
      if (!mesh.isMesh || !mesh.visible) return;
      const pos = mesh.geometry.attributes.position;
      for (let j=0;j<pos.count;j++) {
        mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld);
        if (v.y<1.035 && v.z<10.0803 && v.x>10.80446 && v.x<10.95786)
          assert.fail(id+' '+mesh.name+' through stone at '+tick);
      }
    }
    frame(0);
    let hand = h.bones.hand_r.getWorldPosition(new Vector3());
    assert.ok(u.issue({type:'ability',id:'stone',target}));
    for (let i=0;i<=79;i++) {
      if (i===12 && (stop || moving)) u.issue(stop ? {type:'stop'} : {type:'move',x,z:z-3});
      step();
      const heading=u.heading;
      frame();
      assert.equal(u.heading,heading);
      const p=h.bones.hand_r.getWorldPosition(new Vector3());
      assert.ok(hand.distanceTo(p)<.16,id+' snapped hand at '+i);
      hand=p;
      // A stale bind can leave the hand bone in the right place and
      // send the drawn skin through the wall a second time after recovery.
      bind.multiplyMatrices(visible.matrixWorld,visible.bindMatrixInverse);
      assert.ok(bind.elements.every((v,i)=>Math.abs(v-(i%5===0 ? 1 : 0))<.0001),id+' stale bind at '+i);
      if (id==='driver' || (i>=61 && i%3===0)) outside(visible,i);
      if (h.weapon?.visible) h.weapon.traverseVisible(o=>outside(o,i));
      for (const item of props()) item.traverseVisible(o=>outside(o,i));
      if (i===23 && !moving && !stop) {
        assert.equal(world.projectiles.length,1);
        assert.equal(u.x,x); assert.equal(u.z,z);
        assert.ok(Math.abs(heading-Math.atan2(target.z-z,target.x-x))<1e-5);
      }
    }
    assert.equal(props().length,0);
  });
});

test('a prone turn along the stair cheek tracks the closing edge without a one-frame rebound',async () => {
  const lib = await library(), rad = Math.PI/180;
  // E06 Driver, first crawl waypoint after Move. A single 5° probe
  // opens at step 23, closes again on 24 and retreats on 28. Exercise
  // both turn directions, early interruption and a completed throw.
  await eachCast([[12,1,1],[1,1,1],[12,2,-1],[30,3,1]],async (actor,[after,stride,side]) => {
    const {u,h,world,step,frame,props} = await setup(actor,lib,'driver','stone',true,Math.PI/2-side*Math.PI/6);
    const cells = [], root = u.model.root;
    for (let i=42;i<=44;i++) for (let j=22;j<=40;j++) cells.push((side>0 ? i : 79-i)+','+j);
    world.grid.solidStamp('stair',cells);
    u.x = u.prevX = 10-side*Math.SQRT2/8;
    u.z = u.prevZ = 9.5+Math.SQRT2/8;
    frame(0);
    assert.ok(u.issue({type:'ability',id:'stone',target:{x:10+side*5,z:9.5}}));
    for (let i=0;i<after;i++) { step(); frame(); }
    let last = root.rotation.y, stock = h.weapon.getWorldPosition(new Vector3());
    assert.ok(u.issue({type:'move',x:10-side*.25,z:9.25}));
    for (let i=1;i<=30;i++) {
      step();
      if (i%stride) continue;
      const heading = u.heading, label = 'move after '+after+' at '+i;
      frame(stride/60);
      const yaw = root.rotation.y, p = h.weapon.getWorldPosition(new Vector3());
      const turn = side*angleDiff(last,yaw)/rad;
      assert.ok(Math.abs(turn)<1.5*stride,label+' turned '+turn+'°');
      if (after>=12) assert.ok(turn<.001,label+' reversed at the corner');
      assert.ok(proneClear(world.grid,u.x,u.z,rotYToHeading(yaw)),label+' crossed stair');
      assert.ok(stock.distanceTo(p)<.055*stride,label+' stock jumped');
      assert.equal(u.heading,heading);
      assert.equal(props().length,0);
      frame(0);
      assert.ok(Math.abs(angleDiff(yaw,root.rotation.y))<1e-8,label+' repeated draw');
      stock = p;
      last = yaw;
    }
    assert.ok(u.z<9.27 && side*last<30*rad,'did not follow the narrowing gap');
    assert.equal(u.inventory.get('stones'),after===30 ? 2 : 3);
  });
});

test('the recovering muzzle keeps the near edge of a corner across the yaw wrap',() => {
  const {world} = makeSim(), root = new Group(), rad = Math.PI/180;
  // The outside muzzle sample clips this cell from 181.4° to 181.6°.
  // Both ends of the coarse interval are clear. An intermediate draw
  // hits the corner after crossing the ±π seam.
  const from = 178.5*rad, to = 198.5*rad;
  root.position.set(10.335,0,10.0045);
  world.grid.solidStamp('corner',['42,34']);
  const model = {root,_castYaw:from,_lieCast:{yaw:from,at:0}};
  world.commandos.push({world,model,stance:'crawl',alive:true});
  const {x,z} = root.position;
  assert.ok(!proneClear(world.grid,x,z,rotYToHeading(181.5*rad)));
  for (let i=1;i<=90;i++) {
    world.time = i/60;
    if (i===6) root.position.x -= .5;
    root.rotation.y = to;
    worldThrowFrame(world);
    if (i<6) {
      const turn = angleDiff(from,root.rotation.y);
      assert.ok(turn>0 && turn<3*rad,'cut across corner at '+i);
      assert.ok(proneClear(world.grid,x,z,rotYToHeading(root.rotation.y)));
    }
  }
  assert.ok(!model._lieCast && Math.abs(angleDiff(root.rotation.y,to))<1e-6);
});

test('a standing turn loads one boot while the other arcs once through the throw',async () => {
  const lib = await library(), aim = Math.atan2(.8,.6);
  await eachCast([
    ['sapper','grenade',1], ['greenberet','stone',-1], ['tonino','cigarettes',1],
    ['marine_diver','stone',1,3],
  ],async (actor,[id,action,sign,interval=1]) => {
    const {u,h,step,start,frame,world} = await setup(actor,lib,id,action,false,aim+sign*Math.PI/2);
    const floor = id==='greenberet' ? (x,z)=>.08*(x-10)-.127*(z-10) : ()=>0;
    world.groundY = floor;
    const mesh = h.parts.LOD0, indices = mesh.geometry.attributes.skinIndex;
    const boot = {l:[],r:[]}, p = new Vector3();
    for (let i=0;i<indices.count;i++) {
      const name = mesh.skeleton.bones[indices.getX(i)].name;
      if (/^(foot|ball|calf)_/.test(name)) boot[name.at(-1)]?.push(i);
    }
    function bottom(side) {
      let y = Infinity;
      for (const i of boot[side]) {
        mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
        y = Math.min(y,p.y-floor(p.x,p.z));
      }
      return y;
    }
    start();
    const n = Math.round(u.currentAction.dur*60);
    const pivot = sign>0 ? h.bones.ball_r : h.bones.foot_r;
    let high = false, peaks = 0, height = 0, contact;
    for (let i=1;i<=n+12;i++) {
      step();
      if (i%interval) continue;
      frame(interval/60);
      if (i<3) continue;
      const label = id+' tick '+i, l = bottom('l'), r = bottom('r');
      assert.ok(Math.abs(r)<.008 && l>-.008,label+' boot clearance '+l+' / '+r);
      if (l>.025 && !high) ++peaks;
      high = l>.025;
      height = Math.max(height,l);
      if (i<=8) {
        pivot.getWorldPosition(p);
        contact ??= p.clone();
        assert.ok(Math.hypot(contact.x-p.x,contact.z-p.z)<.035,label+' slipping support');
      }
    }
    assert.ok(peaks===1 && !high && height>.05 && height<.11,id+' lifted '+peaks+' times to '+height);
  });
});
