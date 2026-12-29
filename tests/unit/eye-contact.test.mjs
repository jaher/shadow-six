import { Group, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { bcdSim, post } from './bcd-sim.mjs';
import { CONFIG } from '../../src/config.js';
import { eyeContact } from '../../src/render/eye-contact.js';

const dt = CONFIG.sim.dt;

function approach(id, x=19) {
  const role = id==='syringe' ? 'spy' : 'greenberet';
  const s = makeSim({ commandos:[{role,x,z:20}], enemies:[guard('e1',20,20,0)] }, { brains:false });
  return { s, a:s.cmd(role), v:s.get('e1') };
}

test('eye contact follows the live pair clock and the held guard, including the kill tick', () => {
  for (const id of ['knife','syringe']) for (const x of [19,21]) {
    const { s,a,v } = approach(id,x);
    assert.equal(eyeContact(a),null);
    assert.ok(a.useAbility(id,v));
    s.step();
    const r = (s.world.knifeKills ?? s.world.spyActs)[0];
    const T = r.T ?? r;
    const first = eyeContact(a);
    near(first.t,0);
    assert.equal(first.id,id);
    assert.equal(first.target,v);
    assert.equal(first.side,x<20?'behind':'front');
    near(first.dur,T.dur);
    near(first.hit,T.hit);
    s.step();
    near(eyeContact(a,.25).t,.25*dt);
    const middle = first.touch + .5*(first.hit-first.touch);
    assert.ok(s.run(1,()=>s.world.time-r.t0>=middle-dt));
    const pre = eyeContact(a);
    assert.ok(pre.reach>.9 && !pre.blocked);
    if (id==='syringe') assert.ok(pre.press>0 && pre.press<1);
    assert.ok(s.run(.2,()=>s.world.time-r.t0>=T.hit));
    const hit = eyeContact(a);
    assert.equal(v.alive,false);
    near(pre.point.distanceTo(hit.point),0);
    near(hit.normal.length(),1);
    near(hit.hold,1);
    if (id==='syringe') near(hit.press,1);
    const at = [a.x,a.z,v.x,v.z,a.currentAction,s.world.time];
    for (const alpha of [1,0,.5,1]) eyeContact(a,alpha);
    assert.deepEqual([a.x,a.z,v.x,v.z,a.currentAction,s.world.time],at);
    s.run(.21);
    const end = eyeContact(a);
    assert.ok(end.release>.8 && end.reach<.2);
    s.run(2);
    assert.equal(eyeContact(a),null);
  }
});

test('classic short jab preserves its own wind-up and uses no stale pair', () => {
  for (const id of ['knife','syringe']) {
    const {s,a,v} = approach(id);
    v.stance='crawl';
    assert.ok(a.useAbility(id,v));
    s.run(.10);
    assert.ok(!s.world.knifeKills?.length && !s.world.spyActs?.length);
    const c=eyeContact(a);
    near(c.t,.1);
    near(c.hit,id==='knife'?.3:.5);
    assert.ok(c.windup>0);
    assert.ok(c.point.y<.60);
    s.run(c.hit-.1);
    assert.ok(eyeContact(a).hold>.99);
    if (id==='syringe') near(eyeContact(a).press,1);
  }
});

test('eye knock-outs, cuffs and coat use the expansion tasks, including final-tick actions', () => {
  for (const [id,role,hit] of [['knockoutFist','greenberet',.3],['knockoutClub','driver',.3],
      ['knockoutChloroform','spy',1.2],['handcuff','greenberet',1.5],['hanger','spy',2]]) {
    const s=bcdSim({commandos:[{role,x:19,z:20}],enemies:[post('e1',20,20,0)]});
    const a=s.cmd(role), v=s.get('e1');
    const down=id==='hanger' || id==='handcuff';
    if (down) {
      assert.ok(a.useAbility(role==='spy'?'knockoutChloroform':'knockoutFist',v));
      s.run(1.6);
      assert.equal(v.ko,'stunned');
    }
    assert.ok(a.useAbility(id,v));
    s.run(hit-dt);
    const c=eyeContact(a);
    near(c.hit,hit);
    near(c.t,hit-dt);
    assert.ok(!c.blocked && c.reach>.95);
    assert.ok(down ? c.point.y<.45 : c.point.y>1.2);
    s.step();
    if (hit===.3) near(eyeContact(a).point.y,c.point.y);
    else assert.equal(eyeContact(a),null);
    s.run(.7);
    assert.equal(eyeContact(a),null);
    assert.equal(v.ko,id==='handcuff'?'bound':'stunned');
  }
});

test('eye tool reads loaded wrists and never reaches through cover, through a removed target or across the map', () => {
  const l=new Group(), r=new Group();
  l.position.set(8,.12,10); r.position.set(9,.14,10);
  l.updateMatrixWorld(); r.updateMatrixWorld();
  const v={kind:'enemy',x:8.5,z:10,ko:'stunned',model:{real:{inner:{bones:{hand_l:l,hand_r:r}}}}};
  const u={x:8.5,z:9,currentActionId:'handcuff',currentAction:{t:1.4,dur:1.5},currentActionTarget:v,world:{}};
  const c=eyeContact(u);
  near(c.point.distanceTo(r.position)+c.support.distanceTo(l.position),0);
  near(c.normal.dot(new Vector3(0,1,0)),1);
  u.world.grid={sightLine:()=>false};
  const cut=eyeContact(u);
  assert.ok(cut.blocked);
  near(cut.reach+cut.hold+cut.press,0);
  delete u.world.grid;
  u.z=-5;
  assert.ok(eyeContact(u).blocked);
  v.removed=true;
  assert.equal(eyeContact(u),null);
  v.removed=false;
  u.currentActionId='pistol';
  assert.equal(eyeContact(u),null);
});


test('an aware guard still sees the swing but the camera never awards a knockout', () => {
  const s=bcdSim({commandos:[{role:'greenberet',x:19,z:20}],enemies:[post('e1',20,20,Math.PI)]});
  const a=s.cmd('greenberet'), v=s.get('e1');
  assert.ok(a.useAbility('knockoutFist',v));
  s.run(CONFIG.bcd.koHit-dt);
  assert.equal(eyeContact(a).missed,false);
  s.step();
  const c=eyeContact(a);
  assert.equal(s.count('enemy:ko-missed'),1);
  assert.ok(c.missed && c.reach>.98 && !c.hold);
  assert.equal(v.ko,null);
  assert.equal(eyeContact(a,.5).missed,false);
});
