import { Group, BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { test, assert } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { showPortrait } from '../../src/art/portrait.js';
import { fitVisors } from '../../src/art/visor-cap.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { syringeWeapon } from '../../src/art/syringe-prop.js';
import { spyActionsFrame, releaseSpyActions } from '../../src/art/spy-actions.js';
import { headingToRotY } from '../../src/core/math.js';
import { wp, wq } from '../../src/art/knife-kill.js';

function rig(u, h, id) {
  const root=new Group(), body=new Group();
  root.add(body.add(h.object));
  h.setAnim('idle',{loop:true,fade:0});
  h.setLOD('LOD0');
  const guard=new BoneGuard();
  u.model={root,characterId:id,real:{inner:h,getSocket:n=>h.bones[n]},_guard:guard,
    _body:()=>body,_mw:root.matrix.clone(),setAnim(){},update(){}};
  return ()=>{
    guard.restore();
    root.position.set(u.x,0,u.z);
    root.rotation.y=headingToRotY(u.heading);
    root.updateMatrixWorld(true);
    h.update(1/60);
  };
}

// Dominant-weight triangles of each skinned hand or sleeve. The sleeve
// axis alone used to pass right through the palm, wrist folded in two.
function surface(mesh,s,part) {
  const {attributes:a,index}=mesh.geometry;
  const include=mesh.skeleton.bones.map(b=>(!s || b.name.endsWith('_'+s)) && part.test(b.name));
  const shift=a.faceShift && !s ? a.faceShift : null;
  const ok=i=>include[a.skinIndex.getX(i)] && (!shift || a._mask.getX(i)>.5);
  const points=a.position.clone(), faces=[], v=new Vector3();
  for (let i=0;i<points.count;i++) {
    if (ok(i)) {
      v.fromBufferAttribute(a.position,i);
      if (shift) {
        v.x+=.010*shift.getX(i);
        v.y+=.010*shift.getY(i);
        v.z+=.010*shift.getZ(i);
      }
      mesh.applyBoneTransform(i,v).applyMatrix4(mesh.matrixWorld);
      points.setXYZ(i,v.x,v.y,v.z);
    }
  }
  for (let i=0;i<index.count;i+=3) {
    const x=index.getX(i),y=index.getX(i+1),z=index.getX(i+2);
    if (ok(x)&&ok(y)&&ok(z)) faces.push(x,y,z);
  }
  assert.ok(faces.length>100);
  const g=new BufferGeometry().setAttribute('position',points).setIndex(faces);
  g.boundsTree=new MeshBVH(g);
  return g;
}

const rear=withActors(async(load,id,level,tag,portrait=false)=>{
  const s=makeSim({commandos:[{role:'spy',x:19.06,z:20,heading:0}],
    enemies:[guard(tag,20,20,0)]},{brains:false});
  const a=s.cmd('spy'),v=s.get(tag), actor=await load('spy'), h=await load(id,seedKey(level),tag);
  const drawA=rig(a,actor,'spy'),drawV=rig(v,h,id);
  if (portrait) {
    fitVisors(h,id);
    showPortrait(h,id,true);
  }
  equip(actor,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  const prev={};
  try {
    drawA(); drawV();
    assert.ok(a.useAbility('syringe',v));
    let settled=false, count=0;
    for (let i=0;i<60;i++) {
      s.step();
      const rec=s.world.spyActs[0];
      if (!rec) continue;
      if (!v.alive&&!settled) {
        h.setAnim('die',{loop:false,fade:0});
        settled=true;
      }
      drawA(); drawV(); spyActionsFrame(s.world,1,1/60);
      const tick=Math.round((s.world.time-rec.t0)*60);
      assert.equal(rec.side,'behind');
      for (const side of ['l','r']) {
        const pos=k=>wp(h.bones[k+'_'+side]);
        const p=pos('hand'), q=wq(h.bones['hand_'+side]).normalize();
        const message=id+' '+side+' tick '+tick;
        const axis=p.clone().sub(pos('lowerarm'));
        assert.ok(axis.angleTo(pos('middle_01').sub(p))<.8,message+' folded wrist');
        if (prev[side]) {
          assert.ok(p.distanceTo(prev[side].p)<.09,message+' wrist jump');
          assert.ok(q.angleTo(prev[side].q)<.46,message+' palm flip');
        }
        prev[side]={p,q};
        const bones=actor.bones, hand=bones['hand_'+side];
        const wrist=wp(hand), palm=wq(hand).normalize(), prior=prev['spy'+side];
        const forearm=wrist.clone().sub(wp(bones['lowerarm_'+side]));
        const fingers=wp(bones['middle_01_'+side]).sub(wrist);
        assert.ok(forearm.angleTo(fingers)<.89,message+' Spy wrist bent backwards');
        if (prior) {
          const stride=tick<18 ? .20 : .115;
          assert.ok(wrist.distanceTo(prior.wrist)<stride,message+' Spy wrist jump');
          assert.ok(palm.angleTo(prior.palm)<.47,message+' Spy wrist snap');
        }
        prev['spy'+side]={wrist,palm};
        if (tick===24 || tick===27 || tick===30) {
          const hand=surface(h.parts.LOD0,side,/^(hand|thumb|index|middle|ring|pinky)_/);
          const arm=surface(actor.parts.LOD0,side,/^(clavicle|upperarm|lowerarm)_/);
          const other=surface(h.parts.LOD0,side,/^(clavicle|upperarm|lowerarm)_/);
          assert.ok(!arm.boundsTree.intersectsGeometry(other,new Matrix4()),message+' crossing sleeves');
          if (side==='l') {
            if (portrait) {
              // Include the fitted head and cap. Bone centres alone missed
              // an overlap at the nose and another at the officer's brim.
              const hand=surface(actor.parts.LOD0,'l',/^(hand|thumb|index|middle|ring|pinky)_/);
              const face=surface(h.parts.LOD0,null,/^(Head|neck_)/);
              const contact=hand.boundsTree.closestPointToGeometry(face,new Matrix4(),{},null,.00001,.012);
              assert.ok(contact?.distance > 0 && contact.distance < .012,message+' palm to skin '+contact?.distance);
              const cap=h.parts.headgear;
              if (cap?.visible) {
                assert.ok(!hand.boundsTree.intersectsGeometry(surface(cap,null,/.*/),new Matrix4()),message+' cap');
              }
            }
            // A straight upper arm through the shoulder can still leave
            // the palm at the right world point.
            const {upperarm_l:a,lowerarm_l:b,hand_l:c}=actor.bones;
            const elbow=wp(b);
            const bend=elbow.clone().sub(wp(a)).angleTo(wp(c).sub(elbow));
            assert.ok(bend>.45 && bend<2.2,message+' locked supporting elbow');
          }
          const nearest=hand.boundsTree.closestPointToGeometry(arm,new Matrix4(),{},null,.00001,.01);
          assert.ok(nearest?.distance>0 && nearest.distance<.01,message+' hold '+nearest?.distance);
          count++;
        }
      }
    }
    assert.equal(v.deathCause,'injection');
    assert.equal(count,6);
  } finally { releaseSpyActions(s.world); }
});

test('rear injection separates clasped hands, braces both sleeves and releases smoothly', async()=>{
  await rear('afrika_v06','m11','e_g1');
  await rear('sentry_v07','e08','rp2');
  await rear('general_schleper','m11','e_g1');
  await rear('trooper_v00','m11','e_g1');
  await rear('sentry_v02','m11','e_g1');
});

test('rear hold clears the posed face and brim at portrait scale',async()=>{
  await rear('afrika_v08','m11','e_g1',true);
  await rear('rifleman_v02','m11','e_g1',true);
  await rear('officer_v02','m11','e_g1',true);
});
