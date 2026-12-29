import { Group, Vector3, Line3 } from 'three';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { wp, wq, palmNormal } from '../../src/art/knife-kill.js';
import { spyActionsFrame } from '../../src/art/spy-actions.js';
import { headingToRotY } from '../../src/core/math.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { syringeWeapon } from '../../src/art/syringe-prop.js';

function rig(id,h) {
  const root=new Group(), body=new Group();
  root.add(body);
  body.add(h.object);
  h.setAnim('idle',{loop:true,fade:0});
  return {root,characterId:id,real:{inner:h,getSocket:n=>h.bones[n]},
    _guard:new BoneGuard(),_body:()=>body,_mw:root.matrix.clone(),setAnim(){},update(){}};
}

function draw(u) {
  const m=u.model;
  m._guard.restore();
  m.root.position.set(u.x,0,u.z);
  m.root.rotation.y=headingToRotY(u.heading);
  m.root.updateMatrixWorld(true);
  m.real.inner.update(1/60);
}

// A hanging palm left in world space folded back over its own raised
// forearm. Both hands also used to chase the same side of the Spy.
const brace=withActors(async(load,id,angle)=>{
  const s=makeSim({
    commandos:[{role:'spy',x:20+.94*Math.cos(angle),z:20+.94*Math.sin(angle),heading:angle+Math.PI}],
    enemies:[guard('g',20,20,0)]
  },{brains:false});
  const spy=s.cmd('spy'), guardUnit=s.get('g');
  const a=await load('spy'), g=await load(id);
  spy.model=rig('spy',a);
  guardUnit.model=rig(id,g);
  equip(a,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  draw(spy);
  draw(guardUnit);
  assert.ok(spy.useAbility('syringe',guardUnit));
  const prev={};
  let contacts=0, settled=false;
  for(let tick=0;tick<66;++tick){
    s.step();
    const rec=s.world.spyActs[0];
    if (!rec) continue;
    if (!guardUnit.alive && !settled) {
      g.setAnim('die',{loop:false,fade:0});
      settled=true;
    }
    draw(spy);
    draw(guardUnit);
    spyActionsFrame(s.world,1,1/60);
    const t=s.world.time-rec.t0, B=g.bones, A=a.bones;
    if (t<.12 || t>.89) continue;
    assert.equal(rec.side,'front');
    for(const side of ['l','r']){
      const h=B['hand_'+side], p=wp(h), q=wq(h), elbow=wp(B['lowerarm_'+side]);
      const middle=wp(B['middle_01_'+side]), delta=p.clone().sub(elbow);
      const flex=delta.angleTo(middle.clone().sub(p))*180/Math.PI;
      const msg=id+' '+side+' tick '+tick;
      assert.ok(flex<53,msg+' bend '+flex);
      const old=prev[side];
      if (old) {
        assert.ok(p.distanceTo(old.p)<.085,msg+' wrist step');
        assert.ok(q.angleTo(old.q)<.48,msg+' hand rotation');
      }
      prev[side]={p,q};
      if(t>rec.T.hit-.065 && t<=rec.T.hit+1e-6){
        const arm=side==='l'?'r':'l';
        const sleeve=new Line3(wp(A['lowerarm_'+arm]),wp(A['hand_'+arm]));
        const outward=palmNormal(B,side);
        const palm=p.clone().lerp(middle,.55).addScaledVector(outward,.012);
        const toSleeve=sleeve.closestPointToPoint(palm,true,new Vector3()).sub(palm);
        assert.ok(toSleeve.length()>.077 && toSleeve.length()<.12,msg+' palm to sleeve axis '+toSleeve.length());
        assert.ok(toSleeve.normalize().dot(outward)>.66,msg+' palm facing away');
        contacts++;
      }
      if (t>rec.T.hit+.34) assert.ok(p.y<wp(B['upperarm_'+side]).y-.22,msg+' lingering brace');
    }
  }
  assert.ok(settled && contacts>=6);
});

test('front injection braces both arms with open wrists and releases into the fall',async()=>{
  await brace('afrika_v06',0);
  await brace('winter_v07',.45);
});
