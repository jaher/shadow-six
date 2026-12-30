import { test, assert, near } from './lib.mjs';
import { EventBus } from '../../src/core/events.js';
import { trapFoley } from '../../src/audio/trap-foley.js';
import { SFX } from '../../src/audio/manifest.js';
import { synth } from '../../src/audio/synth.js';

function strike(name, gap, {paved=false,skip=false,culled=false}={}) {
  const world = {time:0,terrain:{materialAt:()=>({name})}};
  const trap = {x:1,z:2,object3d:{userData:{paved,sprung:0}}};
  const boot = {trap,land:.103,snapAge:(6+gap)/60};
  const victim = {model:{_caught:boot},world,deathTime:0};
  const events = new EventBus(), log = [];
  const player = {world,playSfx:(id,at,o)=>{
    assert.equal(at,trap);
    assert.equal(o.event,'trap:sprung');
    assert.equal(o.dedupe,0);
    log.push({id,t:world.time,gain:o.gain*SFX[id].gain,rate:o.rate});
    return !culled;
  }};
  const foley = trapFoley(player,events,[]);
  events.emit('trap:sprung',{trap,victim});
  for (let i=skip?26:0; i<=32; ++i) {
    world.time=i/60;
    trap.object3d.userData.sprung=i>=6+gap ? .5 : 0;
    foley.frame();
    foley.frame();
  }
  return log;
}

test('Trap • snow crunch rests between one pressure tap and one end stop, including packed snow',()=>{
  for (const ground of ['snow','snowpack','slush']) for (const ticks of [14,15,16]) {
    const log=strike(ground,ticks);
    assert.deepEqual(log.map(x=>x.id),['trap_pan','trap_drag_snow','trap_snap']);
    const [pan,crust,stop]=log;
    near(pan.t,.1);
    near(crust.t,pan.t);
    near(stop.t-pan.t,ticks/60);
    // Worst permitted pitch and gain jitter. No overlap into the shortest
    // end stop and no full-scale transient even if both peaks coincide.
    const len=synth(SFX[crust.id].recipe,22050).length/22050;
    assert.ok(len/(crust.rate*.97)<stop.t-pan.t);
    assert.ok((pan.gain+crust.gain)*10**(1.5/20)<1);
    assert.ok(crust.gain>pan.gain);
    assert.ok(stop.gain>crust.gain);
  }
});

test('Trap • paved snow and misses preserve the ordinary stop, no orphan crunch',()=>{
  const stone=strike('snow',15,{paved:true});
  assert.deepEqual(stone.map(x=>x.id),['trap_pan','trap_drag_stone','trap_snap']);
  near(stone[0].gain,SFX.trap_pan.gain);
  near(stone[1].gain,SFX.trap_drag_stone.gain*.94);
  near(stone[2].gain,SFX.trap_snap.gain);
  const snow=strike('snow',15);
  assert.ok(snow[0].rate<stone[0].rate);
  assert.ok(snow[2].gain<stone[2].gain && snow[2].rate>stone[2].rate);
  const skipped=strike('snow',15,{skip:true});
  assert.deepEqual(skipped.map(x=>x.id),['trap_snap']);
  near(skipped[0].gain,SFX.trap_snap.gain);
  assert.deepEqual(strike('snow',15,{culled:true}).map(x=>x.id),['trap_pan','trap_snap']);
});
