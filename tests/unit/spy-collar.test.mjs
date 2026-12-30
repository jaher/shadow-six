import { BufferAttribute, BufferGeometry, Group, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { makeSim, guard } from './abilsim.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { headingToRotY } from '../../src/core/math.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { syringeWeapon } from '../../src/art/syringe-prop.js';
import { showPortrait } from '../../src/art/portrait.js';
import { spyActionsFrame, releaseSpyActions } from '../../src/art/spy-actions.js';
import { wp } from '../../src/art/knife-kill.js';

function wearer(unit,h,id) {
  const root=new Group(), body=new Group(), restore=new BoneGuard();
  root.add(body.add(h.object));
  h.setLOD('LOD0');
  showPortrait(h,id,true);
  h.setAnim('idle',{loop:true,fade:0});
  unit.model={root,characterId:id,real:{inner:h,getSocket:n=>h.bones[n]},
    _guard:restore,_body:()=>body,_mw:root.matrix.clone(),setAnim(){},update(){}};
  return ()=>{
    restore.restore();
    root.position.set(unit.x,0,unit.z);
    root.rotation.y=headingToRotY(unit.heading);
    root.updateMatrixWorld(true);
    h.update(1/60);
  };
}

// Keep faces straddling the wrist/cuff boundary. A wrist centre can
// clear the cloth while the thumb comes out the far side of the tunic.
function posed(mesh,pattern) {
  const {attributes:a,index}=mesh.geometry;
  const include=mesh.skeleton.bones.map(b=>pattern.test(b.name));
  const keep=i=>include[a.skinIndex.getX(i)];
  const indices=[], vertices=new Map(), v=new Vector3();
  for(let i=0;i<index.count;i+=3){
    if(!keep(index.getX(i))&&!keep(index.getX(i+1))&&!keep(index.getX(i+2)))continue;
    for(let j=i;j<i+3;j++){
      const point=index.getX(j);
      if(!vertices.has(point))vertices.set(point,vertices.size);
      indices.push(vertices.get(point));
    }
  }
  assert.ok(vertices.size>100);
  const positions=new BufferAttribute(new Float32Array(vertices.size*3),3);
  const geometry=new BufferGeometry().setIndex(indices).setAttribute('position',positions);
  return ()=>{
    for(const [i,r] of vertices){
      mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
      positions.setXYZ(r,v.x,v.y,v.z);
    }
    if(!geometry.boundsTree)geometry.boundsTree=new MeshBVH(geometry);
    else {
      geometry.boundsTree.refit();
      geometry.computeBoundingBox();
    }
    return geometry;
  };
}

const braced=withActors(async(load,id,mission,mark)=>{
  const s=makeSim({commandos:[{role:'spy',x:20.94,z:20,heading:Math.PI}],
    enemies:[guard(mark,20,20,0)]},{brains:false});
  const a=s.cmd('spy'), v=s.get(mark), spy=await load('spy'), enemy=await load(id,seedKey(mission),mark);
  const drawA=wearer(a,spy,'spy'), drawV=wearer(v,enemy,id);
  equip(spy,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  const A=spy.parts.LOD0,V=enemy.parts.LOD0;
  const facing=V.getObjectByName('Shirt facing');
  const shirt=facing && posed(facing,/.*/);
  const pairs=[
    ['shoulder',posed(A,/^(hand|thumb|index|middle|ring|pinky).*_l$/),posed(V,/^(spine|clavicle|upperarm|neck|Head)/)],
    ['left',posed(V,/^(hand|thumb|index|middle|ring|pinky).*_l$/),posed(A,/^(lowerarm|hand)_r$/)],
    ['right',posed(V,/^(hand|thumb|index|middle|ring|pinky).*_r$/),posed(A,/^(lowerarm|hand)_l$/)]
  ];
  const I=new Matrix4();
  try {
    drawA();drawV();
    assert.ok(a.useAbility('syringe',v));
    let checked=0;
    for(let i=0;i<45;++i){
      s.step();
      const rec=s.world.spyActs[0];
      if(!rec)continue;
      drawA();drawV();spyActionsFrame(s.world,1,1/60);
      const k=Math.round((s.world.time-rec.t0)*60);
      if(k!==24&&k!==27&&k!==30)continue;
      assert.equal(rec.side,'front');
      const wrist=wp(spy.bones.hand_l), forearm=wrist.clone().sub(wp(spy.bones.lowerarm_l));
      assert.ok(forearm.angleTo(wp(spy.bones.middle_01_l).sub(wrist))<.89,id+' folded collar wrist');
      for(const [name,one,other]of pairs){
        const bvh=one().boundsTree, garment=[other()];
        if(name==='shoulder'&&shirt)garment.push(shirt());
        const label=id+' '+name+' on press tick '+k;
        let gap=Infinity;
        for(const cloth of garment){
          assert.ok(!bvh.intersectsGeometry(cloth,I),label+' cuts cloth');
          const hit=bvh.closestPointToGeometry(cloth,I,{},null,.001,.02);
          if(hit)gap=Math.min(gap,hit.distance);
        }
        assert.ok(gap<.02,label+' fails to reach, gap '+gap);
        checked++;
      }
      if(k===30)break;
    }
    assert.equal(checked,9);
  } finally {
    releaseSpyActions(s.world);
  }
});

test('front injection supports the outer shoulder and both sleeves without passing through the cloth',async()=>{
  await braced('afrika_v06','m11','e_g1');
  await braced('crew_v03','e07','d1');
  await braced('sentry_v07','e08','rp2');
  await braced('winter_v07','m03','e4');
});
