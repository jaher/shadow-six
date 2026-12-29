import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { actorEye } from '../../src/art/actor-eye.js';
import { eachCast, withActors } from './actor-fixture.mjs';
import { assert, near, test } from './lib.mjs';

function posed(h, clip) {
  h.setAnim(clip, { loop:true, fade:0, transition:false });
  for (let i=0; i<24; i++) h.update(1/60);
  h.object.updateMatrixWorld(true);
  return { alive:true, stance:'stand', model:{root:h.object, real:{inner:h}} };
}

function lens(pitch=-1.45) {
  const camera = new PerspectiveCamera(58.5, 16/9, .0788, 300);
  camera.position.set(.205,1.63,0);
  camera.rotation.set(pitch, -Math.PI / 2, 0, 'YXZ');
  camera.updateMatrixWorld();
  return camera;
}

function draw(mesh, camera) {
  const g=mesh.geometry, world=mesh.matrixWorld.clone(), index=g.index, count=g.drawRange.count;
  const args=[null,null,camera,g,mesh.material,null];
  mesh.onBeforeRender(...args);
  const result = {
    index:g.index, count:g.drawRange.count,
    move:new Matrix4().multiplyMatrices(mesh.matrixWorld,world.clone().invert()),
  };
  mesh.onAfterRender(...args);
  assert.equal(g.index,index);
  assert.equal(g.drawRange.count,count);
  assert.ok(world.equals(mesh.matrixWorld));
  return result;
}

test('eye | real lower body retains both planted boots and no duplicate hands, even in reduced meshes', async () => {
  const ids = ['greenberet','marine','marine_diver','spy','spy_disguise','sniper',
    'driver','driver_burns','sapper','grethe','grethe_aux','tonino'];
  const camera=lens();
  await eachCast(ids, async (actor,id) => {
    const h=await actor(id), unit=posed(h,'idle');
    const release=actorEye(unit,camera,1,true);
    try {
      for (const name of ['LOD0','LOD1','LOD2']) {
        const mesh=h.parts[name], g=mesh.geometry, {index,move}=draw(mesh,camera);
        const foot = new Vector3(.1,h.object.matrixWorld.elements[13],.1);
        near(foot.clone().applyMatrix4(move).distanceTo(foot),0);
        assert.ok(index.count>0 && index.count<g.index.count,id+' '+name);
        const joints=new Set(), skin=g.attributes.skinIndex;
        for (const k of index.array) joints.add(mesh.skeleton.bones[skin.getX(k)].name);
        assert.ok(joints.has('foot_l') && joints.has('foot_r'),id+' '+name);
        for (const bone of joints) assert.doesNotMatch(bone,/^(Head|hand_|thumb_|index_|pinky_)/);
        if (id==='grethe' && name==='LOD0') assert.ok([...joints].some(b=>b.startsWith('skirt_')));
      }
      if (h.weapon) assert.equal(draw(h.weapon,camera).count,0);
    } finally { release(); }
  });
});

test('eye | full lamp and mirror caster, rigid wrist–grip transform, restore after interrupted render', withActors(async actor=>{
  const h=await actor('sniper','m11'), unit=posed(h,'aim'), camera=lens(-.1), other=lens();
  const mesh=h.parts.LOD0, g=mesh.geometry, index=g.index, count=g.drawRange.count;
  const before=mesh.onBeforeRender, after=mesh.onAfterRender, cull=mesh.frustumCulled;
  const world=mesh.matrixWorld.clone(), handle=h.weapon.userData.sockets.grip_r.matrixWorld.clone();
  assert.equal(actorEye(unit,camera,0),null);
  assert.equal(actorEye({...unit,alive:false},camera,1),null);
  const release=actorEye(unit,camera,1);
  try {
    assert.equal(g.index,index);
    assert.equal(draw(mesh,other).index,index);
    const arms=draw(mesh,camera), gun=draw(h.weapon,camera);
    assert.ok(arms.index.count>0 && arms.index.count<index.count && gun.count>0);
    assert.equal(draw(mesh,camera).index,arms.index);
    near(arms.move.determinant(),1);
    for (let i=0;i<16;i++) near(arms.move.elements[i],gun.move.elements[i]);
    assert.ok(handle.equals(h.weapon.userData.sockets.grip_r.matrixWorld));
    mesh.onBeforeRender(null,null,camera,g,mesh.material,null);
    assert.notEqual(g.index,index);
  } finally { release(); }
  assert.equal(mesh.onBeforeRender,before);
  assert.equal(mesh.onAfterRender,after);
  assert.equal(mesh.frustumCulled,cull);
  assert.equal(g.index,index);
  assert.equal(g.drawRange.count,count);
  assert.ok(mesh.matrixWorld.equals(world));
}));

test('eye | a blocked prone lens preserves the wrists, elbow heights and weapon shadow', withActors(async actor=>{
  const h=await actor('driver'), unit=posed(h,'crawl_idle'), camera=lens(-.7);
  unit.stance='crawl';
  const frame=[];
  for (const reach of [.68, .3]) {
    camera.position.set(reach,.305,0);
    camera.updateMatrixWorld();
    const release=actorEye(unit,camera,1);
    try {
      const {move,index}=draw(h.parts.LOD0,camera);
      assert.ok(index.count);
      const joints=[];
      for (const arm of ['lowerarm_r','lowerarm_l','hand_l','hand_r']) {
        const elbow=new Vector3().setFromMatrixPosition(h.bones[arm].matrixWorld);
        const pulled=elbow.clone().applyMatrix4(move);
        near(pulled.y,elbow.y);
        joints.push(pulled.applyMatrix4(camera.matrixWorldInverse));
      }
      frame.push(joints);
    } finally { release(); }
  }
  for (const [i,point] of frame[0].entries()) near(point.distanceTo(frame[1][i]),0);
  const overlay=actorEye(unit,camera,1,true);
  try {
    assert.equal(draw(h.parts.LOD0,camera).count,0);
    assert.equal(draw(h.weapon,camera).count,0);
    assert.ok(draw(h.weapon,lens()).count>0);
  } finally { overlay(); }
}));

test('eye | a stand order lifts the lens before the Green Beret can rise, without exposing a cut shoulder', withActors(async actor=>{
  const h=await actor('greenberet'), unit=posed(h,'crawl_idle_unarmed');
  if (h.weapon) h.weapon.visible=false;
  assert.ok(h.bones.Head.matrixWorld.elements[13]<.5);
  const camera=lens();
  camera.position.set(0,.925,.32);
  camera.rotation.y=Math.PI;
  camera.updateMatrixWorld();
  const m=h.parts.LOD0, g=m.geometry;
  const release=actorEye(unit,camera,1);
  try {
    const {move,index}=draw(m,camera);
    const active=new Uint8Array(g.attributes.position.count);
    for (const i of index.array) active[i]=1;
    const p=new Vector3(), full=g.index.array;
    const matrix=move.multiply(m.matrixWorld);
    let boundary=0;
    for (let j=0;j<full.length;j+=3) {
      if (active[full[j]] && active[full[j+1]] && active[full[j+2]]) continue;
      for (let i=j;i<j+3;i++) if (active[full[i]]) {
        m.getVertexPosition(full[i],p).applyMatrix4(matrix).project(camera);
        assert.ok(Math.abs(p.x)>1 || Math.abs(p.y)>1 || Math.abs(p.z)>1);
        boundary++;
      }
    }
    assert.ok(boundary>0);
  } finally { release(); }
}));
