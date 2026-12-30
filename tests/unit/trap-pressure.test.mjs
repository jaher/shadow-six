import { Scene } from 'three';
import { maskTrap, unmaskTrap } from '../../src/render/eye-trap.js';
import { test, assert } from './lib.mjs';
import { makeSim, guard } from './abilsim.mjs';
import { Trap } from '../../src/abilities/charges.js';
import { BloodSystem } from '../../src/render/blood/index.js';
import { FX } from '../../src/render/fx.js';
import { endStop, panPressure } from '../../src/art/trap-timing.js';

test('A pan mark waits for the loaded boot even if several steps share a frame', async () => {
  for (const [blood,late,side,paved] of [[true,true,'l',true],[true,false,'r',false],[false,true,'r',false]]) {
    const sim = makeSim({commandos:[{role:'sapper',x:6,z:8}],enemies:[guard('e1',20,20,0)]},{brains:false});
    const w = sim.world, u = sim.get('e1'), sapper = sim.cmd('sapper');
    const trap = new Trap({x:20.42,z:20,owner:sapper});
    w.add(trap);
    w.game = {options:{blood}};
    const fx = w.fx = new FX(w,null);
    const marks = w.blood = new BloodSystem(w,new Scene(),{visual:true});
    fx.vfx = {time:0, spawn(){}, frame(){}, dispose(){}};
    fx._ambientMask = () => {};
    const boot = {trap,side,land:.13,release:late ? .25 : undefined};
    const stop = w.events.on('trap:sprung',e=>{
      assert.equal(e.victim,u);
      u.model = {_caught:boot};
    });
    try {
      await marks.layersReady;
      w.events.deferring = late;
      trap.update();
      assert.equal(u.alive,false);
      w.events.deferring = false;
      if (late) assert.ok(w.events.flushLate()>0);
      const view = trap.object3d.userData;
      view.paved = paved;
      const frame = age => {
        const dt = age-marks.time;
        w.time = u.deathTime+age;
        marks.update(dt);
        fx.frame();
        marks.frame();
      };
      assert.equal(marks.decals.length>0,blood);
      if (blood) assert.ok(marks.decals.every(m=>Math.hypot(m.x-trap.x,m.z-trap.z)<=.501));
      assert.ok(!JSON.stringify(marks.serialize()).includes('_shot'));
      frame(.1);
      Object.assign(boot,{sample:.132,pad:.007});
      frame(.132);
      assert.deepEqual(fx.items,[]);
      assert.equal(marks.layers.decals.mesh.count,0);
      frame(.15);
      frame(.15);
      if (late) {
        // A visible boot must wedge first, even with the pan down.
        assert.equal(marks.layers.decals.mesh.count,0);
        frame(.196);
        assert.equal(marks.layers.decals.mesh.count,0);
        frame(.2);
      }
      assert.equal(marks.layers.decals.mesh.count,marks.decals.length);
      assert.deepEqual(fx.items.map(q=>q.kind),paved?[]:['dust_kick']);
      if (!paved) {
        const dust = fx.items[0];
        assert.deepEqual([dust.x,dust.z,dust.opts.spoil],[trap.x,trap.z,true]);
      }
      if (blood) {
        assert.equal(marks.stains.get(u.id)[0].bone,'foot_'+side);
        assert.equal(marks.bleeders.get(u.id).bone,'foot_'+side);
      }
      assert.ok(!marks._pans?.size && !fx._trips?.size);
    } finally {stop(); fx.dispose(); marks.dispose();}
  }
});

test('Pan fallback and steel end stop use pose times, including skipped contact samples', () => {
  const boot = {land:.124,snapAge:.353};
  assert.equal(panPressure(boot),.121);
  assert.equal(endStop(boot,.35,1),false);
  assert.equal(endStop(boot,.36,.34),true);
  assert.equal(endStop(boot,.36,0),false);
  assert.equal(endStop(boot,.40,0),true);
});

test('The cover packs down and disperses before the pan is hidden', () => {
  const t = new Trap({x:20,z:20}), v = t.object3d.userData, m = v.cover.userData.mat;
  v.setSprung(.14);
  assert.ok(m.opacity>.65 && m.opacity<1 && v.cover.scale.y<.6);
  v.setSprung(.46);
  assert.ok(v.cover.scale.y<.1 && m.opacity===0);
  v.setSprung(0);
  assert.equal(v.cover.scale.y,1);
  assert.equal(m.opacity,1);
});

test('One spring shadow during the eye draw, including interrupted transfers', () => {
  const proxy={visible:true}, off={visible:false}, hand={item:'trap',carrying:true};
  try {
    maskTrap(hand,proxy);
    assert.equal(proxy.visible,false);
    maskTrap(null,off);
    assert.equal(proxy.visible,true);
    maskTrap(hand,proxy);
    assert.equal(off.visible,false);
    assert.equal(proxy.visible,false);
  } finally { unmaskTrap(); }
  assert.equal(proxy.visible,true);
  assert.equal(off.visible,false);
});
