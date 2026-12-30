import { Group, Quaternion, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { test, assert, near } from './lib.mjs';
import { eachCast, withActors } from './actor-fixture.mjs';
import { makeBearTrap } from '../../src/art/bear-trap.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { catchBoot, stepOverTrap, trapStep } from '../../src/art/trap-step.js';

async function approach(actor, id, turn, run, clip='walk') {
  const h=await actor(id);
  const root=new Group(), b=h.bones;
  root.position.set(3,.23,4);
  root.add(h.object);
  h.setLOD('LOD0');
  h.setAnim(clip, { fade:0, transition:false });
  for(let i=0; i<run; ++i) h.update(1/60);
  root.updateMatrixWorld(true);
  const model={root,real:{inner:h},_guard:new BoneGuard()};
  const world={time:4,groundY:()=>.23,interactables:[]};
  const victim={x:3,z:4,model,world,heading:Math.PI/2,stance:'stand',alive:true};
  const trap={x:3,z:4.44,trapHeading:turn,alive:true,removed:false,jaw:0,
    interactKind:'trap',object3d:makeBearTrap({compact:true,heading:turn})};
  world.interactables.push(trap);
  const t=trap.object3d;
  t.rotation.y=Math.PI/2;
  t.position.set(trap.x,.23,trap.z);
  t.updateMatrixWorld(true);
  return {h,b,root,world,victim,model,trap};
}

function pressure(h,side,centre,angle,level) {
  const body=h.parts.LOD0, ids=body.geometry.attributes.skinIndex;
  const foot=h.bones['foot_'+side];
  const boots=body.skeleton.bones.map(b=>b===foot || b.parent===foot || b.parent?.parent===foot);
  const v=new Vector3();
  let low=Infinity;
  for(let i=0;i<ids.count;i++){
    if(!boots[ids.getX(i)])continue;
    body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld).sub(centre);
    if (level) v.applyQuaternion(level);
    if(Math.hypot(v.x,v.z)<.065) low=Math.min(low,v.y-.036+.012*angle);
  }
  return low;
}

test('A moving guard loads the trap before it closes and lifts the heel before the jaws meet',async()=>{
  await eachCast([['rifleman_v25',.47,19],['sergeant_v01',1.61,51],['rifleman_v26',-2.34,41]],async(actor,[id,turn,tick])=>{
    const {h,root,world,victim,model,trap}=await approach(actor,id,turn,tick);
    const where=root.position.clone(), at=world.time;
    const state=JSON.stringify([victim.x,victim.z,victim.heading,trap.x,trap.z]);
    stepOverTrap(model,victim);
    victim.alive=false; victim.deathTime=at; victim.state='dead';
    catchBoot({trap,victim});
    const {side,centre}=model._caught;
    const pan=trap.object3d.userData;
    h.setAnim('die',{fade:.18,transition:false});
    let last=0;
    for(let i=1;i<=68;i++){
      model._guard.restore();
      world.time=at+i/60;
      trap.jaw=Math.min(1,i/4.8);
      pan.setSprung(trap.jaw);
      h.update(1/60);
      root.updateMatrixWorld(true);
      if (model._caught) trapStep(model,victim);
      root.updateMatrixWorld(true);
      const f=pan.sprung;
      assert.ok(f>=last-1e-6);
      last=f;
      near(trap.jaw,Math.min(1,i/4.8),1e-7);
      if (i<=5) assert.equal(f,0);
      if (i===10 || i===15) {
        const gap=pressure(h,side,centre,f);
        assert.ok(gap>=-.0001 && gap<.005,id+' @'+i+' gap '+gap);
        assert.ok(f>0 && f<.25);
      }
      if (i===26) assert.ok(pressure(h,side,centre,f)>.125);
      if (i>=31) near(f,1,1e-7);
    }
    assert.equal(model._caught,null);
    assert.deepEqual(root.position,where);
    assert.equal(JSON.stringify([victim.x,victim.z,victim.heading,trap.x,trap.z]),state);
  });
});

test('Releasing the trap or transferring the body gives control back to the mixer',withActors(async actor=>{
  const {world,victim,model,trap}=await approach(actor,'rifleman_v11',-.8,7);
  assert.equal(stepOverTrap(model,{...victim,stance:'crawl'}),false);
  assert.equal(stepOverTrap(model,{...victim,x:100}),false);
  const time=world.time;
  victim.alive=false; victim.state='dead';victim.deathTime=time;
  catchBoot({trap,victim:{...victim,vehicle:{}}});
  assert.ok(!model._caught);
  for (const how of ['carriedBy','removed','_rd','bodyPose']) {
    catchBoot({trap,victim});
    world.time=time+.12;
    trap.jaw=1;
    assert.ok(trapStep(model,victim));
    const target=how==='removed'?trap:victim;
    target[how]=true;
    model._guard.restore();
    assert.equal(trapStep(model,victim),false);
    assert.equal(model._caught,null);
    if (!trap.removed) assert.equal(trap.object3d.userData.sprung,1);
    target[how]=false;
  }
}));


test('A long glancing step clears the steel and presses the pan on a slope',async()=>{
  await eachCast([['rifleman_v22',51,.032,-.018],['sentry_v05',50,-.024,.027]],async(actor,[id,tick,gx,gz])=>{
    const {h,b,root,world,victim,model,trap}=await approach(actor,id,.47,tick);
    const pan=trap.object3d, at=world.time;
    world.groundY=(x,z)=>.23+gx*(x-3)+gz*(z-4);
    const up=new Vector3(0,1,0), normal=new Vector3(-gx,1,-gz).normalize();
    const tilt=new Quaternion().setFromUnitVectors(up,normal);
    trap.x=3.35; trap.z=4.32;
    pan.position.set(trap.x,world.groundY(trap.x,trap.z),trap.z);
    pan.quaternion.premultiply(tilt);
    pan.updateMatrixWorld(true);
    const level=tilt.invert();
    stepOverTrap(model,victim);
    victim.alive=false; victim.deathTime=at; victim.state='dead';
    catchBoot({trap,victim});
    const foot=b['foot_'+model._caught.side], prev=foot.getWorldPosition(new Vector3());
    const now=new Vector3(), mesh=h.parts.LOD0, shape=mesh.geometry.clone();
    const xyz=shape.attributes.position, tree=new MeshBVH(shape,{indirect:true});
    const body=pan.getObjectByName('trap_body');
    h.setAnim('die',{fade:.18,transition:false});
    for (let i=1;i<=60;i++) {
      model._guard.restore();
      world.time=at+i/60;
      trap.jaw=Math.min(1,i/4.8);
      pan.userData.setSprung(trap.jaw);
      h.update(1/60);
      root.updateMatrixWorld(true);
      trapStep(model,victim);
      root.updateMatrixWorld(true);
      foot.getWorldPosition(now);
      if (i<=10) assert.ok(now.distanceTo(prev)<.1,id+' step '+i+' moved '+now.distanceTo(prev));
      prev.copy(now);
      if (i===10 || i===15) {
        const d=pressure(h,model._caught.side,pan.position,pan.userData.sprung,level);
        assert.ok(d>=-.0001 && d<.005,id+' pan gap '+d);
      }
      if (i===31) near(pan.userData.sprung,1,1e-7);
      if ([6,10,15,20,25,36,50,59].includes(i)) {
        // Check the real skinned shape at pressure, lift and withdrawal.
        pan.updateMatrixWorld(true);
        for (let j=0;j<xyz.count;j++) {
          mesh.getVertexPosition(j,now).applyMatrix4(mesh.matrixWorld);
          xyz.setXYZ(j,now.x,now.y,now.z);
        }
        tree.refit();
        body.traverse(o=>{
          if (o.isMesh) assert.ok(!tree.intersectsGeometry(o.geometry,o.matrixWorld),id+' @'+i+' crosses '+o.parent.name);
        });
      }
    }
    shape.dispose();
  });
});

test('Either of two traps supports a passing foot independently of deployment order and floor',withActors(async actor=>{
  const {b,model,root,trap,victim,world}=await approach(actor,'rifleman_v25',0,19);
  const l=b.ball_l.getWorldPosition(new Vector3()), r=b.ball_r.getWorldPosition(new Vector3());
  const foot=l.y<r.y ? b.foot_l:b.foot_r;
  const p=l.y<r.y ? l:r;
  trap.x=p.x; trap.z=p.z;
  trap.object3d.userData.setSprung(1);
  const other={...trap,x:1.52,z:4};
  const base=foot.getWorldPosition(new Vector3());
  let support;
  for (const items of [[other,trap],[trap,other]]) {
    world.interactables=items;
    world.time+=1/60;
    model._guard.restore();
    root.updateMatrixWorld(true);
    assert.ok(stepOverTrap(model,victim));
    const seated=foot.getWorldPosition(new Vector3());
    assert.ok(seated.y>base.y+.04);
    if (support) near(seated.distanceTo(support),0,1e-6);
    support=seated;
  }
  model._guard.restore();
  root.updateMatrixWorld(true);
  world.groundY=()=>2.6;
  assert.equal(stepOverTrap(model,victim),false);
}));

test('A running guard plants the trailing boot, holds on pause and releases through skipped frames',withActors(async actor=>{
  const {h,b,model,root,trap,victim,world}=await approach(actor,'afrika_v07',0,29,'run');
  trap.z=4.482;
  trap.object3d.position.z=trap.z;
  const at=world.time;
  stepOverTrap(model,victim);
  victim.alive=false; victim.state='dead'; victim.deathTime=at;
  catchBoot({trap,victim});
  const {side,other,centre}=model._caught;
  const loc=s=>b['foot_'+s].getWorldPosition(new Vector3());
  const feet=()=>[loc(side),loc(other)];
  let prev=feet();
  h.setAnim('die',{fade:.18,transition:false});
  const draw=dt=>{
    model._guard.restore();
    if (dt) h.update(dt);
    root.updateMatrixWorld(true);
    trapStep(model,victim);
    root.updateMatrixWorld(true);
    return feet();
  };
  for (let i=1;i<=15;i++) {
    world.time=at+i/60;
    trap.jaw=Math.min(1,i/4.8);
    trap.object3d.userData.setSprung(trap.jaw);
    const step=draw(1/60), again=draw(0);
    step.forEach((p,k)=>{
      near(p.distanceTo(again[k]),0,1e-6);
      assert.ok(p.distanceTo(prev[k])<.1);
    });
    prev=step;
  }
  const gap=pressure(h,side,centre,trap.object3d.userData.sprung);
  assert.ok(gap>=0 && gap<.005,'pan gap '+gap);
  const mesh=h.parts.LOD0, index=mesh.geometry.attributes.skinIndex;
  const p=new Vector3();
  let min=Infinity;
  for(let i=0;i<index.count;i++){
    const name=mesh.skeleton.bones[index.getX(i)].name;
    if (!name.endsWith('_'+other)||!/^(foot|ball)_/.test(name)) continue;
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    min=Math.min(min,p.y-world.groundY(p.x,p.z));
  }
  assert.ok(min>=0 && min<.009,'trailing boot gap '+min);
  world.time=at+.8;
  draw(.55);
  near(trap.object3d.userData.sprung,1,1e-7);
}));

test('The jaws follow pressure, clear the boot and hit the end-stop cue even on a skipped paint',async()=>{
  await eachCast([['rifleman_v22',1.57,51],['sergeant_v01',.08,40],['afrika_v07',.47,29]],async(actor,[id,turn,tick])=>{
    const {h,root,model,world,trap,victim}=await approach(actor,id,turn,tick);
    stepOverTrap(model,victim);
    const at=world.time, pan=trap.object3d.userData;
    victim.alive=false; victim.state='dead'; victim.deathTime=at;
    catchBoot({trap,victim});
    const {snapAge,side,centre}=model._caught;
    assert.ok(snapAge>.31 && snapAge<.38);
    h.setAnim('die',{fade:.18,transition:false});
    let previous=0;
    const draw=t=>{
      model._guard.restore();
      world.time=at+t;
      trap.jaw=Math.min(1,t/.08);
      pan.setSprung(trap.jaw);
      if (t>previous) h.update(t-previous);
      previous=t;
      root.updateMatrixWorld(true);
      trapStep(model,victim);
      root.updateMatrixWorld(true);
      return pan.sprung;
    };
    draw(.15); // First loaded sample before the settling ramp.
    const pressed=draw(.18);
    const gap=pressure(h,side,centre,pressed);
    assert.ok(pressed>0 && pressed<.25 && gap>=0 && gap<.005,id+' loaded gap '+gap);
    assert.ok(draw(snapAge-.001)<.33);
    near(draw(snapAge),.33,1e-7);
    near(draw(snapAge),.33,1e-7);
    assert.ok(pressure(h,side,centre,pan.sprung)>.12);
    assert.ok(draw(snapAge+.001)>.33);
    near(draw(.46),1,1e-7);
    assert.equal(trap.jaw,1);
  });
});

test('A diagonal spring clears the instep between pressure and recoil',async()=>{
  await eachCast([['rifleman_v11','walk',25,-25,18],['rifleman_v22','run',38,0,20.5]],async(actor,[id,gait,tick,degrees,pass])=>{
    const {h,root,world,victim,model,trap}=await approach(actor,id,degrees*Math.PI/180,tick,gait);
    const pan=trap.object3d, at=world.time;
    world.groundY=(x,z)=>.23+.04*(x-3)-.03*(z-4);
    trap.z=4.481;
    pan.position.set(trap.x,world.groundY(trap.x,trap.z),trap.z);
    const tilt=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.04,1,.03).normalize());
    pan.quaternion.premultiply(tilt);
    stepOverTrap(model,victim);
    victim.alive=false; victim.deathTime=at; victim.state='dead';
    catchBoot({trap,victim});
    h.setAnim('die',{fade:.18,transition:false});
    const body=h.parts.LOD0, shape=body.geometry.clone(), xyz=shape.attributes.position;
    const tree=new MeshBVH(shape,{indirect:true}), p=new Vector3();
    for(let i=1;i<=4*pass+2;i++){
      model._guard.restore();
      world.time=at+i/240;
      trap.jaw=Math.min(1,i/19.2);
      pan.userData.setSprung(trap.jaw);
      h.update(1/240);
      root.updateMatrixWorld(true);
      trapStep(model,victim);
      if (i<4*pass-2) continue;
      root.updateMatrixWorld(true);
      pan.updateMatrixWorld(true);
      for(let j=0;j<xyz.count;j++){
        body.getVertexPosition(j,p).applyMatrix4(body.matrixWorld);
        xyz.setXYZ(j,p.x,p.y,p.z);
      }
      tree.refit();
      for(const jaw of pan.userData.jaws) jaw.traverse(o=>{
        if(o.isMesh) assert.ok(!tree.intersectsGeometry(o.geometry,o.matrixWorld),id+' boot clips '+o.material.name+' at '+i/240);
      });
    }
    shape.dispose();
  });
});

test('A flat trailing boot still bears weight when the caught foot recoils',withActors(async actor=>{
  const {h,model,victim,world,trap,root}=await approach(actor,'mg_v03',Math.PI/2,32);
  const at=world.time;
  trap.z=4.481; trap.object3d.position.z=trap.z;
  stepOverTrap(model,victim);
  victim.alive=false; victim.state='dead'; victim.deathTime=at;
  catchBoot({trap,victim});
  const {other}=model._caught;
  const body=h.parts.LOD0, ids=body.geometry.attributes.skinIndex, p=new Vector3();
  const boot=body.skeleton.bones.map(b=>/^(foot|ball|ball_leaf)_/.test(b.name)&&b.name.endsWith('_'+other));
  h.setAnim('die',{fade:.18,transition:false});
  for (let i=1;i<=24;i++) {
    model._guard.restore();
    world.time=at+i/60;
    trap.jaw=Math.min(1,i/4.8);
    trap.object3d.userData.setSprung(trap.jaw);
    h.update(1/60);
    root.updateMatrixWorld(true);
    trapStep(model,victim);
    if (i<16) continue;
    root.updateMatrixWorld(true);
    let low=Infinity;
    for (let j=0;j<ids.count;j++) {
      if (!boot[ids.getX(j)]) continue;
      body.getVertexPosition(j,p).applyMatrix4(body.matrixWorld);
      low=Math.min(low,p.y-world.groundY(p.x,p.z));
    }
    assert.ok(low>=0 && low<.018,'trailing sole at '+i+' gap '+low);
  }
}));

// A toe seen obliquely can pass the point but strike one side of a
// tooth. Probe the skinned triangles at weight transfer and withdrawal,
// with an independent check that the wedges really approach the boot.
test('A running toe loads the inner face of a tooth on a bank',withActors(async actor=>{
  const {root,h,victim,world,model,trap}=await approach(actor,'rifleman_v10',-1.9187508064,47,'run');
  victim.x=victim.z=0;
  victim.heading=-.15095533;
  root.position.set(0,.23,0);
  root.rotation.y=Math.PI/2-victim.heading-.0688112;
  root.updateMatrixWorld(true);
  const pan=trap.object3d;
  const gx=.0311397384,gz=-.04882146216;
  world.groundY=(x,z)=>.23+gx*x+gz*z;
  trap.x=.203784916; trap.z=-.430147537;
  pan.position.set(trap.x,world.groundY(trap.x,trap.z),trap.z);
  pan.quaternion.premultiply(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),new Vector3(-gx,1,-gz).normalize()));
  pan.updateMatrixWorld(true);
  stepOverTrap(model,victim);
  victim.alive=false; victim.state='dead'; victim.deathTime=world.time;
  catchBoot({trap,victim});
  assert.equal(model._caught.side,'l');
  h.setAnim('die',{loop:false,fade:.18,transition:false});
  const body=h.parts.LOD0,shape=body.geometry.clone(),point=new Vector3();
  const tree=new MeshBVH(shape,{indirect:true}), xyz=shape.attributes.position;
  let gap=Infinity;
  for (let i=1;i<=19;i++){
    model._guard.restore();
    h.update(1/60);
    world.time=victim.deathTime+i/60;
    trap.jaw=Math.min(1,i/4.8);
    pan.userData.setSprung(trap.jaw);
    root.updateMatrixWorld(true);
    trapStep(model,victim);
    if (i<11)continue;
    root.updateMatrixWorld(true);
    pan.updateMatrixWorld(true);
    for(let j=0;j<xyz.count;j++) {
      body.getVertexPosition(j,point).applyMatrix4(body.matrixWorld);
      xyz.setXYZ(j,point.x,point.y,point.z);
    }
    tree.refit();
    pan.traverseVisible(o=>{
      if (!o.isMesh || o.material.name==='trap:cover')return;
      assert.ok(!tree.intersectsGeometry(o.geometry,o.matrixWorld),i+' '+o.parent.name+' '+o.material.name);
      if (i===13 && o.material.name==='trap:teeth') {
        const nearest=tree.closestPointToGeometry(o.geometry,o.matrixWorld,{},null,0,.008);
        if (nearest) gap=Math.min(gap,nearest.distance);
      }
    });
  }
  shape.dispose();
  assert.ok(gap>0 && gap<.006,'tooth gap '+gap);
}));
