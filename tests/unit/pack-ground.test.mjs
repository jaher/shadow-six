import { Group, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { UnitModel, charactersFrame } from '../../src/art/unit-model.js';
import { showPortrait } from '../../src/art/portrait.js';
import { createPhysics } from '../../src/physics/world-physics.js';
import { makeSim } from './abilsim.mjs';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';

const wearers = ['sapper','driver','greenberet','sniper'];

// Run UnitModel's actual blast timers, body mixer and ground passes over
// the loaded rigs. Leave the asset loader and camera out of the fixture.
async function survivor(h,id,ground) {
  const root = new Group();
  root.add(h.object);
  const real = {
    root, inner:h, characterId:id, entry:{group:'commandos'}, ready:Promise.resolve(),
    hasAnim:name => !!h.clip(name),
    setAnim(name,o={}) {
      return h.setAnim(name,{loop:o.loop,fade:o.fade,timeScale:o.speed ?? 1,transition:o.transition});
    },
    setWeapon:() => h.weapon, weaponName:() => h.weaponName, getSocket:name => h.bones[name],
    equipProp() {}, update(dt) { h.update(dt); return true; },
  };
  const model = new UnitModel(real,{faction:'player',role:id});
  const world = {time:0,groundY:ground,lyingY:ground};
  const u = model.unit = {role:id,state:'active',alive:true,stance:'stand',x:0,z:0,y:0,world};
  await model.ready;
  return {model,root,u,world};
}

const p = new Vector3();
function clearance(pack,ground) {
  const v = pack.geometry.attributes.position;
  let gap = Infinity;
  for (let i=0; i<v.count; i++) {
    p.fromBufferAttribute(v,i).applyMatrix4(pack.matrixWorld);
    gap = Math.min(gap,p.y-ground(p.x,p.z));
  }
  return gap;
}

// Include the rolled blanket, attached hardware and both skinned braces.
function probe(mesh,pack) {
  const bag = new MeshBVH(pack.geometry.clone());
  const body = new MeshBVH(mesh.geometry.clone());
  const pos = body.geometry.attributes.position, frame = new Matrix4(), identity = new Matrix4();
  // Match the shader's homogeneous coordinate. Some quantised weights
  // sum to 254/255. Using w=1 at the inverse bind would move those
  // vertices by 118 mm at the Rapier fixture's 30 m world offset.
  const w = mesh.geometry.attributes.skinWeight, bias = new Vector3();
  const predicate = {intersectsTriangles:(a,b)=>a.intersectsTriangle(b)};
  return label => {
    bias.setFromMatrixPosition(mesh.bindMatrixInverse);
    frame.copy(pack.matrixWorld).invert().multiply(mesh.matrixWorld);
    for (let i=0; i<pos.count; i++) {
      mesh.getVertexPosition(i,p)
        .addScaledVector(bias,w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)-1)
        .applyMatrix4(frame);
      pos.setXYZ(i,p.x,p.y,p.z);
    }
    body.refit();
    assert.ok(!bag.bvhcast(body,identity,predicate),label+' intersects wearer');
  };
}

test('blast survivors release the load and its stock through the standing blend',async () => {
  await eachCast(wearers,async (actor,id) => {
    const h = await actor(id), ground = (x,z) => .13*x-.16*z;
    const {model,root,u,world} = await survivor(h,id,ground);
    root.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.13,1,.16).normalize());
    const rotation = root.quaternion.clone(), compact = h.uniform.kit[0];
    const scale = compact.scale.clone(), at = compact.position.clone();
    const tactical = probe(h.parts.LOD0,compact);
    for (let i=0; i<12; i++) model.update(1/60,u);
    u.blastReact = {t0:0,dur:3,off:0,dx:0,dz:0,kind:'fall'};
    let close, stock, returned = false;
    for (let i=0; i<192; i++) {
      world.time = i/60;
      if (i===90) {
        showPortrait(h,id,true);
        close = probe(h.parts.LOD0,h.portrait.kit[0]);
      }
      charactersFrame(false); model.update(1/60,u);
      const pack = (h.portrait || h.uniform).kit[0], label = id+' tick '+i;
      const gap = clearance(pack,ground);
      assert.ok(gap>=0,label+' pack below ground '+gap);
      if (i===79 || i===105) assert.ok(gap < .018,label+' pack detached from ground '+gap);
      if ([66,79,96,105,111,117,123,129].includes(i)) (close || tactical)(label);
      if ((id==='driver' || id==='sniper') && model._br?.clip==='stand_up') {
        const w = h.weapon, c = model._kitCarry;
        assert.ok(w.visible && w.parent===h.bones.spine_03,label+' stowed weapon');
        assert.ok(clearance(w,ground)>=0,label+' weapon below ground');
        if (c?.active) {
          assert.ok(c.strap.visible && clearance(c.strap,ground)>=0,label+' stay below ground');
          if ([110,119,123,126,130,134,137].includes(i)) {
            stock ||= probe(h.parts.LOD0,w);
            stock(label+' stock');
          }
        } else if (stock) {
          assert.ok(!c.strap.visible,label+' loose stay');
          returned = true;
        }
      }
      assert.ok(root.position.lengthSq()===0 && root.quaternion.equals(rotation),label+' moved root');
    }
    assert.ok(compact.scale.equals(scale) && compact.position.equals(at),id+' compression persisted');
    if (id==='driver' || id==='sniper') assert.ok(returned,id+' stock never returned to the hooks');
    assert.equal(u.blastReact,null);
    assert.equal(u.alive,true);
  });
});

test('face-up deaths keep the load grounded after settling and prone deaths preserve their authored mount',async () => {
  await eachCast(wearers,async (actor,id) => {
    for (const prone of [false,true]) {
      const h = await actor(id), ground = () => 0;
      const {model,u,world} = await survivor(h,id,ground);
      const pack = h.uniform.kit[0], check = probe(h.parts.LOD0,pack);
      const at = pack.position.clone(), scale = pack.scale.clone();
      if (prone) { u.stance = 'crawl'; model.setAnim('crawl'); }
      for (let i=0; i<30; i++) model.update(1/30,u);
      Object.assign(u,{alive:false,state:'dead',deathTime:0});
      model.setAnim('die');
      let settled;
      for (let i=0; i<94; i++) {
        world.time = i/30;
        if (i===36) model.setAnim('dead');
        charactersFrame(false); model.update(1/30,u);
        const gap = clearance(pack,ground), label = id+' '+model.clip+' '+i;
        assert.ok(gap>=0,label+' below ground '+gap);
        if (prone) assert.ok(pack.position.equals(at) && pack.scale.equals(scale),label+' altered prone mount');
        if (i===67 || i===90) {
          check(label);
          if (!prone) assert.ok(gap < .018,label+' no ground contact '+gap);
          if (settled) assert.ok(pack.matrixWorld.equals(settled),label+' shifted at rest');
          settled = pack.matrixWorld.clone();
        }
      }
    }
  });
});

test('a fatal sideways blast rolls the shoulder around the pack without changing its physics pose',async () => {
  await eachCast(['sapper','greenberet'],async (actor,id) => {
    const h = await actor(id), ground = () => 0;
    const {model,root} = await survivor(h,id,ground);
    const sim = makeSim({size:[60,60],commandos:[{id:'subject',role:id,x:30,z:30}]},{brains:false});
    const world = sim.world, u = model.unit = sim.cmd(id);
    world.groundY = world.lyingY = ground;
    world.physics = await createPhysics(world);
    try {
      u.heading = Math.PI/2;
      root.position.set(u.x,0,u.z);
      if (id==='sapper') showPortrait(h,id,true);
      const pack = (h.portrait || h.uniform).kit[0], check = probe(h.parts.LOD0,pack);
      for (let i=0; i<50; i++) {
        world.time = (i-50)/60;
        charactersFrame(false);
        model.update(1/60,u);
      }
      Object.assign(u,{alive:false,state:'dead',deathTime:0});
      model.setAnim('die');
      world.time = 0;
      assert.ok(world.physics.startRagdoll(u,'blast',{vel:{x:1.90,y:1.3,z:-.35}}));
      for (let i=0; i<160; i++) {
        world.time = i/60;
        if (i===72) model.setAnim('dead');
        world.physics.step(1/60);
        root.position.set(u.x,u.y || 0,u.z);
        const before = [u.x,u.y,u.z,u.heading], at = root.position.clone();
        charactersFrame(false);
        model.update(1/60,u);
        const label = id+' blast tick '+i;
        assert.ok(clearance(pack,ground)>=0,label+' pack below ground');
        if ([0,9,24,38,45,52,58,62,83,91,99,108,123,153].includes(i)) check(label);
        assert.ok(root.position.equals(at),label+' moved root');
        assert.deepEqual([u.x,u.y,u.z,u.heading],before,label+' moved unit');
      }
    } finally {
      world.physics.dispose();
    }
  });
});

test('a grounded load shades the slope behind the feet and never reveals a hidden wearer', async () => {
  const { ContactShadows } = await import('../../src/render/contact-shadows.js');
  const shadows = new ContactShadows(), m = new Matrix4();
  const pack = new Group();
  pack.rotation.x = -Math.PI / 2;
  pack.position.set(0,.30,-.85);
  pack.updateMatrixWorld();
  const slope = (x,z) => .1*x - .06*z;
  const model = { real:{inner:{uniform:{kit:[pack]}}}, _cgGround:slope, _pressedPack:.32 };
  const u = {model, object3d:new Group(), alive:true, heading:0};
  const world = {commandos:[u], enemies:[], vehicles:[], groundY:slope};
  shadows.update(world,u);
  assert.equal(shadows.count,2);
  shadows.getMatrixAt(0,m);
  assert.ok(m.elements[14] < -.8);
  assert.ok(Math.abs(m.elements[13]-slope(m.elements[12],m.elements[14])-.013) < 1e-5);
  assert.ok(Math.abs(m.elements[1]/m.elements[2]+.06) < 1e-5);
  assert.ok(Math.abs(m.elements[9]/m.elements[8]-.1) < 1e-5);
  u.hidden = true;
  shadows.update(world,u);
  assert.equal(shadows.count,0);
  u.hidden = false;
  u.alive = false;
  u.state = 'dead';
  shadows.update(world);
  assert.equal(shadows.count,2);
  model._pressedPack = 0;
  shadows.update(world);
  assert.equal(shadows.count,0);
  u.alive = true;
  shadows.update(world);
  assert.equal(shadows.count,1);
  shadows.geometry.dispose();
  shadows.material.dispose();
  shadows.dispose();
});

test('a fatal hit interrupts the survivor brace and frees the temporary sling', async () => {
  await eachCast(['sniper'],async (actor,id) => {
    const h = await actor(id), ground = () => 0;
    const {model,u,world} = await survivor(h,id,ground);
    for (let i=0; i<15; i++) model.update(1/60,u);
    u.blastReact = {t0:0,dur:3,off:0,dx:0,dz:0,kind:'fall'};
    for (let i=0; i<124; i++) {
      world.time = i/60;
      charactersFrame(false);
      model.update(1/60,u);
    }
    const carry = model._kitCarry;
    assert.ok(carry?.active && carry.strap.visible);
    Object.assign(u,{alive:false,state:'dead',deathTime:world.time});
    model.setAnim('die');
    for (let i=0; i<34; i++) {
      world.time += 1/60;
      charactersFrame(false);
      model.update(1/60,u);
      assert.ok(!model._br && !carry.active && !carry.strap.visible);
    }
    assert.ok(!u.alive);
  });
});

for (const close of [false,true]) test('a survivor retains the long gun clear of the pack and arm, '+(close ? 'close' : 'tactical'),async () => {
  await eachCast(['driver','sniper'],async (actor,id) => {
    // The left elbow has the least space on an uphill cross-slope.
    const h = await actor(id), ground = (x,z) => .2*(x-z);
    const {model,u,world} = await survivor(h,id,ground);
    // Close walnut and the field model differ at the sling attachment.
    if (close) showPortrait(h,id,true);
    const pack = (h.portrait || h.uniform).kit[0], w = h.weapon;
    for (let i=0; i<8; i++) model.update(1/30,u);
    const pose = w.matrix.clone();
    const centre = new Vector3(), previous = new Vector3();
    const bag = new MeshBVH(pack.geometry.clone()), stock = new MeshBVH(w.geometry.clone());
    const wearer = probe(h.parts.LOD0,w), frame = new Matrix4();
    const overlap = {intersectsTriangles:(a,b)=>a.intersectsTriangle(b)};
    u.blastReact = {t0:0,dur:3.4,off:0,dx:0,dz:0,kind:'fall'};
    let stays = false, strips;
    for (let i=0; i<109; i++) {
      world.time = i/30;
      charactersFrame(false);
      model.update(1/30,u);
      const label = id+' retained '+i;
      assert.ok(w.visible && w.parent===h.bones.spine_03,label+' missing stock');
      assert.ok(clearance(w,ground)>0,label+' grounded stock');
      frame.copy(pack.matrixWorld).invert().multiply(w.matrixWorld);
      assert.ok(!bag.bvhcast(stock,frame,overlap),label+' through pack');
      centre.setFromMatrixPosition(w.matrixWorld);
      if (i) assert.ok(centre.distanceTo(previous)<.30,label+' jumped');
      previous.copy(centre);
      const strap = model._kitCarry?.strap;
      if (strap?.visible) {
        assert.ok(clearance(strap,ground)>0,label+' buried stay');
        const n = strap.geometry.attributes.normal;
        for (let j=0; j<n.count; j++) {
          const length = n.getX(j)**2+n.getY(j)**2+n.getZ(j)**2;
          assert.ok(Math.abs(length-1)<1e-5,label+' collapsed stay');
        }
        // Each stay must contact both the leather pad and the stock.
        const indices = strap.geometry.index.array;
        const half = indices.length/2;
        strips ||= [0,half].map(start=>{
          const g = strap.geometry.clone();
          g.setAttribute('position',strap.geometry.attributes.position);
          g.setIndex(Array.from(indices.subarray(start,start+half)));
          return new MeshBVH(g);
        });
        for (const strip of strips) {
          strip.refit();
          frame.copy(pack.matrixWorld).invert().multiply(strap.matrixWorld);
          assert.ok(bag.bvhcast(strip,frame,overlap),label+' off pad');
          frame.copy(w.matrixWorld).invert().multiply(strap.matrixWorld);
          assert.ok(stock.bvhcast(strip,frame,overlap),label+' off gun');
        }
        if (model._br?.clip==='die') stays = true;
      }
      if ([29,30,31,32,34,36,65,71,73,74].includes(i)) wearer(label);
    }
    assert.ok(stays && !model._kitCarry.active,id+' failed to latch');
    assert.ok(pose.equals(w.matrix),id+' changed sling transform');
    assert.ok(!model._br && u.alive);
  });
});

test('a lethal hit during the borrowed death clip hides the released gun immediately',async () => {
  await eachCast(['sniper','driver'],async (actor,id) => {
    const h = await actor(id);
    const {model,u,world} = await survivor(h,id,()=>0);
    for (let i=0; i<8; i++) model.update(1/30,u);
    u.blastReact = {t0:0,dur:3.4,off:0,dx:0,dz:0,kind:'fall'};
    for (let i=0; i<40; i++) {
      world.time = i/30;
      charactersFrame(false);
      model.update(1/30,u);
    }
    const c = model._kitCarry;
    assert.ok(c?.strap.visible && h.weapon.visible);
    Object.assign(u,{alive:false,state:'dead',deathTime:world.time});
    model.setAnim('die');
    for (let i=0; i<5; i++) {
      world.time += 1/30;
      charactersFrame(false);
      model.update(1/30,u);
      assert.ok(!h.weapon.visible && !c.active && !c.strap.visible && !model._br,id+' kept sling after death');
    }
  });
});

test('the scope, drum and rolled sleeve separate across a rut and through a zoom',async () => {
  const rut = (x,z)=>.18*(x-z)+.05*Math.sin(x*3.1)*Math.cos(z*2.3)+.02*Math.sin(z*7.9+x);
  const shoulder = (x,z)=>.23*x+.11*z;
  const level = ()=>0;
  const overlap = {intersectsTriangles:(a,b)=>a.intersectsTriangle(b)};
  await eachCast(['sniper','driver'],async (actor,id) => {
    for (const ground of [rut,id==='sniper' ? shoulder : level]) {
      const h = await actor(id), {model,u,world} = await survivor(h,id,ground);
      const w = h.weapon, frame = new Matrix4();
      const close = id==='sniper' || ground===level;
      if (close) showPortrait(h,id,true);
      for (let i=0; i<15; i++) model.update(1/60,u);
      u.blastReact = {t0:0,dur:3.4,off:0,dx:0,dz:0,kind:'fall'};
      let stock, bag, body;
      for (let i=0; i<173; i++) {
        world.time = i/60;
        if (i===100 || i===130) {
          showPortrait(h,id,i===130 ? close : !close);
          stock = null;
        }
        charactersFrame(false);
        model.update(1/60,u);
        assert.ok(w.visible && w.parent===h.bones.spine_03,id+' lost at '+i);
        if (![62,64,77,103,108,143,147,148,150].includes(i)) continue;
        const p = (h.portrait?.active ? h.portrait : h.uniform).kit[0];
        if (!stock) {
          stock = new MeshBVH(w.geometry.clone());
          bag = new MeshBVH(p.geometry.clone());
          body = probe(h.parts.LOD0,w);
        }
        const label = id+' banks at '+i;
        frame.copy(p.matrixWorld).invert().multiply(w.matrixWorld);
        assert.ok(!bag.bvhcast(stock,frame,overlap),label+' through roll');
        assert.ok(clearance(w,ground)>0,label+' through ground');
        body(label);
      }
    }
  });
});

test('a zoom between posing and drawing keeps both stock shapes off the ground',async () => {
  await eachCast(['driver','sniper'],async (actor,id) => {
    const h = await actor(id), ground = ()=>0;
    const {model,u,world} = await survivor(h,id,ground);
    const w = h.weapon;
    for (let i=0; i<15; i++) model.update(1/60,u);
    showPortrait(h,id,true);
    const detail = w.geometry;
    showPortrait(h,id,false);
    const field = w.geometry;
    assert.notEqual(detail,field);
    u.blastReact = {t0:0,dur:3.4,off:.6,dx:0,dz:1,kind:'fall'};
    for (let i=0; i<166; i++) {
      world.time = i/60;
      charactersFrame(false);
      model.update(1/60,u);
      if (i<50) continue;
      for (const close of [true,false]) {
        // The render pass can select its mesh after the solver runs.
        showPortrait(h,id,close);
        assert.equal(w.geometry,close ? detail : field);
        assert.ok(clearance(w,ground)>0,id+' switched below ground at '+i);
      }
    }
  });
});
