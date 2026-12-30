import { BufferAttribute, BufferGeometry, Group, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { test, assert } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { headingToRotY } from '../../src/core/math.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { showPortrait } from '../../src/art/portrait.js';
import { fitVisors } from '../../src/art/visor-cap.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { syringeWeapon } from '../../src/art/syringe-prop.js';
import { spyActionsFrame, releaseSpyActions } from '../../src/art/spy-actions.js';
import { wp, wq, frameOf } from '../../src/art/knife-kill.js';
import { clearBrims } from '../../src/art/spy-clearance.js';

function rig(u, h, id) {
  const root = new Group(), body = new Group(), guard = new BoneGuard();
  root.add(body.add(h.object));
  h.setAnim('idle', { loop:true, fade:0 });
  h.setLOD('LOD0');
  u.model = { root, characterId:id, real:{ inner:h, getSocket:n => h.bones[n] }, _guard:guard,
    _body:() => body, _mw:root.matrix.clone(), setAnim(){}, update(){} };
  fitVisors(h,id);
  showPortrait(h,id,true);
  return dt => {
    guard.restore();
    root.position.set(u.x,0,u.z);
    root.rotation.y = headingToRotY(u.heading);
    root.updateMatrixWorld(true);
    h.update(dt);
  };
}

// Keep complete triangles on the selected bones, including the seam at
// the neck. Refit after skinning each pose and applying the portrait shift.
function surface(mesh, bones) {
  const { attributes:a, index } = mesh.geometry;
  const keep = bones && mesh.skeleton.bones.map(b => bones.test(b.name));
  const use = i => !keep || keep[a.skinIndex.getX(i)];
  const ids = new Map(), faces = [];
  for (let i = 0; i < (index?.count ?? a.position.count); i += 3) {
    const x = index ? index.getX(i) : i, y = index ? index.getX(i+1) : i+1, z = index ? index.getX(i+2) : i+2;
    if (keep && Number(use(x)) + Number(use(y)) + Number(use(z)) < 2) continue;
    for (const n of [x,y,z]) {
      if (!ids.has(n)) ids.set(n,ids.size);
      faces.push(ids.get(n));
    }
  }
  assert.ok(faces.length,mesh.name);
  const p = new BufferAttribute(new Float32Array(3*ids.size),3);
  const g = new BufferGeometry().setAttribute('position',p).setIndex(faces);
  const v = new Vector3(), shift = new Vector3();
  return () => {
    for (const [i,j] of ids) {
      v.fromBufferAttribute(a.position,i);
      if (a.faceShift) v.addScaledVector(shift.fromBufferAttribute(a.faceShift,i),.010);
      if (mesh.isSkinnedMesh) mesh.applyBoneTransform(i,v);
      v.applyMatrix4(mesh.matrixWorld);
      p.setXYZ(j,v.x,v.y,v.z);
    }
    g.computeBoundingBox();
    if (g.boundsTree) g.boundsTree.refit();
    else g.boundsTree = new MeshBVH(g);
    return g;
  };
}

function surfaces(h, spy) {
  const out = new Map();
  h.object.traverseVisible(m => {
    if (!m.isMesh) return;
    if (m === h.parts.LOD0) out.set('body',surface(m,spy ? /^(Head|neck_01)$/ : /^(Head|neck_01|spine_03|clavicle|upperarm|lowerarm|hand)/));
    else if (['headgear','Eyewire','Glass'].includes(m.name) || (!spy && (m === h.weapon || m.name === 'prop_rifle_sling'))) {
      out.set(m.name,surface(m));
    }
  });
  return out;
}

const inspect = withActors(async(load,id,level,tag,deg,spy='spy') => {
  const angle = deg*Math.PI/180;
  const s = makeSim({ commandos:[{ role:'spy', x:20-.94*Math.cos(angle), z:20-.94*Math.sin(angle), heading:angle }],
    enemies:[guard(tag,20,20,0)] }, { brains:false });
  const a = s.cmd('spy'), v = s.get(tag), actor = await load(spy), h = await load(id,seedKey(level),tag);
  const drawA = rig(a,actor,spy), drawV = rig(v,h,id);
  equip(actor,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  const same = new Matrix4();
  let dead = false, head, other, left, sleeve, checked = 0;
  try {
    drawA(0); drawV(0);
    assert.ok(a.useAbility('syringe',v));
    const rec = s.world.spyActs[0];
    for (let i = 1; i <= 62; ++i) {
      s.step();
      if (!v.alive && !dead) { h.setAnim('die',{loop:false,fade:0}); dead = true; }
      drawA(1/60); drawV(1/60);
      spyActionsFrame(s.world,1,1/60);
      a.model.root.updateMatrixWorld(true); v.model.root.updateMatrixWorld(true);
      const t = Math.round((s.world.time-rec.t0)*60);
      if (rec.side === 'behind' && t >= 10 && t <= 24) {
        // The mouth hold used to bisect the winter sleeve before the
        // counter-grip. Check the whole reach, including wrist flexion.
        const B = actor.bones, wrist = wp(B.hand_l);
        const bend = wrist.clone().sub(wp(B.lowerarm_l)).angleTo(wp(B.middle_01_l).sub(wrist));
        assert.ok(bend < .89,level+' '+t+' left wrist '+bend);
        left ??= surface(actor.parts.LOD0,/^(upperarm|lowerarm|clavicle)_l$/);
        sleeve ??= surface(h.parts.LOD0,/^(upperarm|lowerarm|clavicle)_l$/);
        assert.ok(!left().boundsTree.intersectsGeometry(sleeve(),same),level+' '+t+' crossed sleeves');
      }
      if (![8,12,18,24,27,30,37,43,49,50,51,54,58,59,60].includes(t)) continue;
      head ??= surfaces(actor,true);
      other ??= surfaces(h,false);
      assert.ok(head.has('body') && head.has('headgear') && head.has('Eyewire') && head.has('Glass'));
      assert.ok(other.has('body') && other.has('headgear') && other.has(h.weapon.name));
      if (deg !== 180) assert.ok(other.has('prop_rifle_sling'));
      assert.ok(actor.parts.headgear.visible && h.parts.headgear.visible && h.weapon.visible);
      ++checked;
      const posed = Array.from(other,([key,draw]) => [key,draw()]);
      for (const [key,draw] of head) {
        const g = draw();
        for (const [name,o] of posed) {
          if (g.boundingBox.intersectsBox(o.boundingBox)) {
            assert.ok(!g.boundsTree.intersectsGeometry(o,same),level+' '+deg+' tick '+t+' '+key+' crossed '+name);
          }
        }
      }
    }
    assert.ok(dead);
    assert.equal(checked,15);
  } finally { releaseSpyActions(s.world); }
});

test('Spy face, spectacles and brim clear the guard, his cap and slung rifle through the hold and bow', async () => {
  await inspect('afrika_v06','m11','e_g1',0,'spy_disguise');
  await inspect('afrika_v06','m11','e_g1',180);
  await inspect('winter_v07','m03','e4',44);
  await inspect('sentry_v07','e08','rp2',44);
});

test('drawing the Spy back preserves both forearm transforms and releases on interruption', withActors(async load => {
  const h = await load('spy'), u = { x:2, z:1, heading:0 };
  const draw = rig(u,h,'spy');
  draw(0);
  const m = u.model, B = h.bones, F = frameOf(m.root);
  const rec = { T:{ close:.15, hit:.5, needle:.3 }, side:'front', vis:{} };
  const bones = [B.lowerarm_l,B.lowerarm_r,B.hand_l,B.hand_r];
  const target = bones.map(b => [wp(b),wq(b).normalize()]);
  const before = wp(B.Head);
  clearBrims(m,B,F,new Group(),rec,.4);
  assert.ok(wp(B.Head).distanceTo(before) > .04);
  for (const [i,b] of bones.entries()) {
    assert.ok(wp(b).distanceTo(target[i][0]) < 1e-5);
    assert.ok(wq(b).normalize().angleTo(target[i][1]) < 1e-5);
  }
  draw(0);
  rec.vis.walkAt = .65;
  clearBrims(m,B,F,new Group(),rec,.81);
  assert.ok(wp(B.Head).distanceTo(before) < 1e-5);
}));

const traceNeedle = withActors(async (load,id,level,tag,degrees,spy='spy') => {
  const yaw = degrees*Math.PI/180;
  const s = makeSim({commandos:[{role:'spy',x:20-.94*Math.cos(yaw),z:20-.94*Math.sin(yaw),heading:yaw}],
    enemies:[guard(tag,20,20,0)]},{brains:false});
  const a=s.cmd('spy'), v=s.get(tag), actor=await load(spy), h=await load(id,seedKey(level),tag);
  const drawA=rig(a,actor,spy), drawV=rig(v,h,id);
  equip(actor,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  const weapon = actor.weapon, bones=actor.bones;
  const needle=surface(weapon.getObjectByName('syringe_needle'));
  const glass=surface(weapon.getObjectByName('syringe_barrel'));
  const hand=surface(actor.parts.LOD0,/^(hand|thumb|index|middle|ring|pinky|lowerarm).*_r$/);
  const coat=surface(actor.parts.LOD0,/^(spine|pelvis|neck|Head)/);
  const same=new Matrix4(), rear=degrees!==180;
  try {
    drawA(0); drawV(0);
    assert.ok(a.useAbility('syringe',v));
    const rec=s.world.spyActs[0];
    let guardKit, prev, checked=0, touches=0, dead=false;
    for(let n=0;n<(rear?102:78);++n){
      s.step();
      if(!v.alive&&!dead){ h.setAnim('die',{loop:false,fade:0}); dead=true; }
      drawA(1/60); drawV(1/60);
      spyActionsFrame(s.world,1,1/60);
      a.model.root.updateMatrixWorld(true); v.model.root.updateMatrixWorld(true);
      const tick=Math.round((s.world.time-rec.t0)*60);
      const at=level+' '+degrees+' tick '+tick;
      const p=wp(bones.hand_r), q=wq(bones.hand_r).normalize();
      const bend=p.clone().sub(wp(bones.lowerarm_r)).angleTo(wp(bones.middle_01_r).sub(p));
      assert.ok(bend<.89,at+' folded wrist '+bend);
      if(prev){
        assert.ok(q.angleTo(prev.q)<.47,at+' wrist flip '+q.angleTo(prev.q));
        assert.ok(p.distanceTo(prev.p)<(tick<18?.20:.115),at+' wrist step '+p.distanceTo(prev.p));
      }
      prev={p,q};
      // Include the sleeve on entry, the contact, the release across
      // the collar and the rear stow beside the helmet.
      if(![6,7,8,10,11,12,18,21,24,27,30,36,42,44,46,48,50,53,56,62,68,74,76,78,80,82,84,86,88,92,96].includes(tick))continue;
      if(!rear && tick>=72)continue;
      assert.ok(weapon.visible,at+' hidden tool');
      guardKit??=surfaces(h,false);
      assert.ok(guardKit.has('headgear') && guardKit.has('body'));
      const arm=hand(), barrel=glass(), shaft=needle();
      for(const [name,draw] of guardKit){
        const part=draw();
        assert.ok(!arm.boundsTree.intersectsGeometry(part,same),at+' hand cuts '+name);
        assert.ok(!barrel.boundsTree.intersectsGeometry(part,same),at+' barrel cuts '+name);
        const seat=name==='body' && tick>=Math.round(rec.T.needle*60) && tick<=30;
        assert.equal(shaft.boundsTree.intersectsGeometry(part,same),seat,at+' shaft vs '+name);
        if(seat)touches++;
      }
      const own=coat();
      assert.ok(!barrel.boundsTree.intersectsGeometry(own,same),at+' barrel cuts coat');
      assert.ok(!shaft.boundsTree.intersectsGeometry(own,same),at+' shaft cuts coat');
      checked++;
    }
    assert.ok(dead && touches>=4 && checked===(rear?31:21),level+' trace '+checked+' pressed '+touches);
  } finally { releaseSpyActions(s.world); }
});

test('Spy draws and stows a visible syringe around the sleeves and cap, with only the shaft meeting the neck',async()=>{
  await traceNeedle('crew_v03','e07','d1',180);
  await traceNeedle('afrika_v06','m11','e_g1',180);
  await traceNeedle('afrika_v06','m11','e_g1',0,'spy_disguise');
  await traceNeedle('winter_v07','m03','e4',44);
  await traceNeedle('sentry_v07','e08','rp2',44);
});

test('a move after the injection releases the routed wrist with the overlay', withActors(async load => {
  const s = makeSim({commandos:[{role:'spy', x:19.06, z:20, heading:0}],
    enemies:[guard('e_g1',20,20,0)]}, {brains:false});
  const a = s.cmd('spy'), v = s.get('e_g1');
  const spy = await load('spy'), h = await load('afrika_v06',seedKey('m11'),'e_g1');
  const drawA = rig(a,spy,'spy'), drawV = rig(v,h,'afrika_v06');
  equip(spy,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  try {
    drawA(0); drawV(0);
    assert.ok(a.useAbility('syringe',v));
    const rec = s.world.spyActs[0];
    let last, moved = false;
    for (let i=0; i<60; ++i) {
      if (i === 42) {
        moved = a.issue({type:'move',x:a.x+2,z:a.z});
        assert.ok(moved && rec.cancelled != null);
      }
      s.step();
      drawA(1/60); drawV(1/60);
      spyActionsFrame(s.world,1,1/60);
      const wrist = a.model.root.worldToLocal(wp(spy.bones.hand_r));
      if (moved && !spy.weapon.visible) {
        assert.ok(last.distanceTo(wrist) < .05,'wrist snapped out of the active reach');
        return;
      }
      last = wrist;
    }
    assert.fail('injection overlay did not release');
  } finally { releaseSpyActions(s.world); }
}));
