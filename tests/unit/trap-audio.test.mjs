import { test, assert, near } from './lib.mjs';
import { EventBus } from '../../src/core/events.js';
import { installHandlers } from '../../src/audio/event-map.js';
import { SFX } from '../../src/audio/manifest.js';
import { synth, synthJob } from '../../src/audio/synth.js';

test('Sapper • sound on set, spring and recovery even when H and J finish in the same draw',()=>{
  const events=new EventBus(),heard=[];
  const off=installHandlers({playSfx:(key,p)=>heard.push([key,p]),now:()=>0},events);
  const sap={role:'sapper',inventory:new Map([['bearTrap',1]])};
  const item={x:12,z:7}, next={x:14,z:6};
  function use(unit,id,target,after,result='done'){
    events.emit('ability:start',{unit,id,target});
    unit.inventory.set('bearTrap',after);
    events.emit('ability:end',{unit,id,result});
  }
  events.deferring=true;
  use(sap,'trap',item,0);
  events.emit('trap:sprung',{trap:item});
  use(sap,'hand',item,1);
  use(sap,'trap',next,0);
  assert.equal(heard.length,0);
  events.deferring=false;
  events.flushLate();
  assert.deepEqual(heard,[['trap_set',item],['trap_seat',item],['trap_snap',item],
    ['trap_lift',item],['trap_seat',next]]);
  heard.length=0;
  use(sap,'hand',next,0,'cancelled');
  use(sap,'hand',next,0);
  use({...sap,role:'greenberet'},'hand',next,1);
  use(sap,'trap',next,1,'cancelled');
  assert.deepEqual(heard.map(a=>a[0]),['trap_set']);
  for(const fn of off)fn();
  use(sap,'trap',item,0);
  assert.equal(heard.length,1);
});

test('Sapper • separate pan and stop grains render deterministically at full and sliced rate',()=>{
  for(const name of ['trap_seat','trap_lift','trap_open','trap_pan','trap_snap']){
    const r=SFX[name].recipe,sr=22050;
    const signal=synth(r,sr,1986),it=synthJob(r,sr,1986);
    let job;
    do{job=it.next()}while(!job.done);
    assert.deepEqual(job.value,signal);
    assert(signal.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
    const peak=(a,b)=>signal.subarray(Math.round(sr*a),Math.round(sr*b))
      .reduce((m,x)=>Math.max(m,Math.abs(x)),0);
    if (name==='trap_snap') {
      assert(peak(0,.019)>.35);
      assert(peak(.035,.056)>.45);
    } else assert(peak(.01,.09)>.26);
    assert(peak(signal.length/sr-.035,signal.length/sr)<.01);
  }
});

import { makeSim, guard } from './abilsim.mjs';
import { MockAudioContext } from './audio-mock.mjs';
import { createAudio } from '../../src/audio/audio.js';

function rig(events, world, jitter = false) {
  const ctx = new MockAudioContext();
  const a = createAudio(events, { createContext: () => ctx, now: () => ctx.currentTime,
    jitter, rand: () => .1, storage: null, autoUnlock: false, loadAssets: false });
  a.unlock();
  a.world = world;
  const heard = (id) => ctx.started.filter(s => s.buffer === a.engine.cache.get('sfx:' + id));
  return { ctx, a, heard };
}

// In-game orders and the real inventory. Model a close, centred listener and
// a pulled-back listener by the same target/width/yaw input Game gives audio.
for (const stance of ['stand', 'crawl']) test('Trap • ' + stance + ' pickup straight into J stays one handling sound', () => {
  const sim = makeSim({
    commandos: [{role:'sapper', x:9, z:10, inventory:{bearTrap:1}}],
    enemies: [guard('g', 19, 10)],
  }, {brains:false});
  const events = sim.world.events, u = sim.cmd('sapper');
  u.stance = stance;
  const { ctx, a, heard } = rig(events, sim.world);
  const target = {x:9.67, z:10};
  const listener = stance === 'crawl' ? [9,10,5,.6] : [4,10,28,1.2];
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      ctx.currentTime = sim.world.time;
      sim.step();
      if (!events.deferring) a.update(...listener);
    }
  };
  const order = (id, mark) => assert.ok(u.issue({type:'ability', id, target:mark}));
  a.update(...listener);
  order('trap',target);
  run(60);
  const trap = sim.world.interactables.find(e => e.interactKind === 'trap');
  sim.get('g').x = target.x;
  run(60);
  assert.ok(trap.sprung);
  assert.equal(sim.count('trap:sprung'), 1);
  assert.equal(sim.count('noise'), 0);
  assert.equal(a.log.filter(e => e.name === 'ger_cry_stab').length, 1);
  assert.ok(!a.log.some(e => e.name === 'act_kill'));
  order('hand',trap);
  run(34);
  events.deferring = true;
  run(2);
  assert.ok(trap.removed && u.has('bearTrap'));
  order('trap',target);
  run(2);
  assert.equal(heard('trap_lift').length, 0);
  events.deferring = false;
  events.flushLate();
  run(58);
  assert.ok(!u.has('bearTrap'));
  assert.equal(a.log.filter(e => e.name === 'ack_act').length, 2, 'original J and H only');
  assert.deepEqual(a.log.filter(e => e.name.startsWith('trap_')).map(e => e.name),
    ['trap_set', 'trap_open', 'trap_seat', 'trap_drag_grit', 'trap_snap', 'trap_drag_grit',
      'trap_lift', 'trap_drag_grit', 'trap_open', 'trap_seat', 'trap_drag_grit']);
  for (const id of ['trap_seat', 'trap_lift', 'trap_snap']) {
    const sources = heard(id);
    assert.equal(sources.length, id === 'trap_seat' ? 2 : 1);
    for (const s of sources) {
      assert.equal(ctx.busOf(s, a.engine.bus), 'sfx');
      const distance = target.x - listener[0];
      const gain = SFX[id].gain * (id === 'trap_snap' ? 1 : .79) * Math.min(1, (id === 'trap_snap' ? 8 : 3) / distance);
      near(s.outputs[0].gain.value, gain);
      assert.ok(s.buffer.getChannelData(0).some(v => Math.abs(v * gain) > .1));
    }
  }
  a.dispose();
});

test('Trap • contact follows the top surface, keeps the distant spring, and obeys the mix', () => {
  const events = new EventBus(), at = {x:12, z:7};
  let name, hard;
  const w = {
    roads: {trailInfo: (x,z) => { assert.deepEqual([x,z], [12,7]); return hard ? {hard:true} : null; }},
    terrain: {materialAt: () => ({name})},
  };
  const { ctx, a, heard } = rig(events, w);
  a.setVolume('master', .48);
  a.setVolume('sfx', .33);
  a.setVolume('ambience', .15);
  a.update(12,7,5);
  const sap = {role:'sapper', inventory:new Map()};
  for (const [surface, paved, layer, g, rate] of [
    ['snowpack', false, 'snow', .96, 1], ['snow', false, 'snow', .82, .81],
    ['sand2', false, 'grit', .86, .91], ['snow', true, 'stone', 1, 1],
  ]) {
    name = surface;
    hard = paved;
    ctx.currentTime += 1;
    sap.inventory.set('bearTrap', 1);
    events.emit('ability:start', {unit:sap, id:'trap', target:at});
    sap.inventory.set('bearTrap', 0);
    events.emit('ability:end', {unit:sap, id:'trap', result:'done'});
    const seat = heard('trap_seat').at(-1);
    const grain = heard('trap_drag_' + layer).at(-1);
    near(seat.outputs[0].gain.value, .31*g);
    near(grain.started, ctx.currentTime);
    near(grain.offset, 0);
    near(grain.playbackRate.value, rate);
    assert.equal(ctx.busOf(grain, a.engine.bus), 'sfx');
  }
  ctx.currentTime++;
  events.emit('trap:sprung', {trap:at});
  near(heard('trap_snap')[0].outputs[0].gain.value, .58);
  near(heard('trap_drag_stone').at(-1).offset, 0);
  near(a.engine.master.gain.value, .48);
  near(a.engine.bus.sfx.gain.value, .33);
  near(a.engine.bus.ambience.gain.value, .15);
  a.update(52,7,40);
  ctx.currentTime++;
  events.emit('trap:sprung', {trap:at});
  assert.equal(heard('trap_drag_stone').length, 2, 'drag drops out beyond 30 m');
  near(heard('trap_snap')[1].outputs[0].gain.value, .58*8/40);
  a.dispose();
});

test('Trap • short-range rustle, constrained steel and end stop use the shipped render seed', () => {
  const sr = 22050;
  const samples = id => synth(SFX[id].recipe, sr,
    [...id].reduce((h,c) => (h*31+c.charCodeAt(0))>>>0, 7));
  const rms = (pcm,x,y) => {
    const a = pcm.subarray(Math.round(sr*x), Math.round(sr*y));
    return Math.sqrt(a.reduce((s,v) => s + v*v, 0)/a.length);
  };
  const pan = samples('trap_pan'), snap = samples('trap_snap');
  const check = rms(pan,.028,.06);
  assert.ok(check > .18);
  const held = rms(pan,.065,.153);
  assert.ok(held > .1*check && held < .58*check);
  assert.ok(rms(pan,.247,.32)<.001);
  assert.ok(rms(snap,.035,.051) > .14);
  assert.ok(rms(samples('trap_lift'),.17,.25) > .065);
  for (const id of ['trap_drag_snow', 'trap_drag_grit', 'trap_drag_stone']) {
    const pcm = samples(id);
    assert.ok(rms(pcm,.015,.145) > .08);
    assert.ok(pcm.length < .33*sr && Math.abs(pcm.at(-1)) < .01);
  }
});

function catchRig({land=.102,visible=true,boot=true,defer=false}={}) {
  const bus=new EventBus();
  const world={time:0,terrain:{materialAt:()=>({name:'mud'})}};
  const mix=rig(bus,world,true);
  const model={real:{inner:{object:{visible:true,parent:{visible}},bones:{ball_l:{},ball_r:{}}}}};
  const bot={id:'watch',kind:'enemy',soldierType:'rifleman',x:6,z:5,stance:'stand',model,world,deathTime:0};
  const trap={x:6,z:5,object3d:{userData:{sprung:0,paved:true}}};
  mix.a.setVolume('voice', .35);
  mix.a.setOption('laconic', true);
  const frame=(tick,open)=>{
    world.time=tick/60;
    mix.ctx.currentTime=world.time;
    trap.object3d.userData.sprung=open;
    mix.a.update(4,5,10);
  };
  frame(0,0);
  bus.deferring=defer;
  bus.emit('unit:killed',{unit:bot,cause:'trap',killer:{kind:'commando',role:'sapper'}});
  if (boot) model._caught={trap,land};
  bus.emit('trap:sprung',{trap,victim:bot});
  bus.deferring=false;
  return {...mix,bus,frame,trap,bot};
}

test('Trap • pressure takes the cry and the step together on a short or glancing stride', () => {
  for (const land of [.102,.148]) for (const stride of [1,2,3]) {
    const {bus,ctx,a,heard,frame}=catchRig({land,defer:true});
    const cries=()=>a.log.filter(v=>v.name==='ger_cry_stab');
    bus.flushLate();
    for (let t=stride;t<=48;t+=stride) {
      const angle=t<26?.12:t<29?.54:1;
      frame(t,angle);
      frame(t,angle);
      const down=t/60>=land-.006;
      assert.equal(cries().length,+down);
      assert.equal(heard('trap_pan').length,+down);
      assert.equal(heard('trap_drag_stone').length,+down);
      assert.equal(heard('trap_drag_grit').length,0,'paving over mud');
      assert.equal(heard('trap_snap').length,+(t>=26));
    }
    const step=heard('trap_pan')[0];
    near(cries()[0].t,step.started,.001);
    const guard=a.director.enemy.find(v=>v.key==='ger_cry_stab');
    assert.equal(ctx.busOf(guard.handle.src,a.engine.bus),'voice');
    near(a.engine.bus.voice.gain.value,.35);
    assert.deepEqual(guard.handle.pos,{x:6,z:5});
    assert.equal(a.log.some(v=>v.name==='act_kill'),false);
    const stop=heard('trap_snap')[0];
    assert.ok(stop.started-step.started>.24);
    assert.ok(stop.started+.035/stop.playbackRate.value<.50);
    a.dispose();
  }
});

test('Trap • unposed and hidden victims retain immediate voices, no animal voice or double cry', () => {
  const {a,frame}=catchRig({visible:false});
  assert.equal(a.log.filter(v=>v.name==='ger_cry_stab').length,1);
  frame(8,.2); frame(28,.8);
  assert.equal(a.log.filter(v=>v.name==='ger_cry_stab').length,1);
  a.dispose();
  const none=catchRig({boot:false,visible:false});
  assert.equal(none.heard('trap_snap').length,1);
  assert.equal(none.heard('trap_pan').length,0);
  none.bus.emit('unit:killed',{unit:{...none.bot,id:'dog',soldierType:'dog'},cause:'trap'});
  assert.equal(none.a.log.filter(v=>v.name==='ger_cry_stab').length,1);
  none.a.dispose();
});

test('Trap • pause, early withdrawal, skip, removal and mission change retire pending strikes once', () => {
  for (const cut of ['pause','gone','lift','late','leave']) {
    const {bus,a,heard,frame,trap,bot}=catchRig();
    if (cut==='pause') {
      a.gameState='paused';
      frame(8,.1);
      assert.equal(heard('trap_pan').length,0);
      a.gameState='playing';
      frame(8,.1);
      assert.equal(heard('trap_pan').length,1);
    } else if (cut==='gone') trap.removed=true;
    else if (cut==='lift') bot.model._caught=null;
    else if (cut==='late') frame(45,1);
    else bus.emit('game:state',{to:'lost'});
    frame(28,.8);
    frame(34,1);
    assert.equal(heard('trap_pan').length,+(cut==='pause'),cut);
    assert.equal(heard('trap_snap').length,+(cut==='pause'||cut==='lift'),cut);
    assert.equal(a.log.filter(v=>v.name==='ger_cry_stab').length,+(cut==='pause'||cut==='lift'),cut);
    a.dispose();
  }
});

test('Trap • actual cancelled J/H and an immediate relay of an already open trap',()=>{
  const sim=makeSim({commandos:[{role:'sapper',x:8,z:8,inventory:{bearTrap:1}}]});
  const u=sim.cmd('sapper'),{a,ctx,heard}=rig(sim.world.events,sim.world);
  const run=n=>{ for(let i=0;i<n;++i) { sim.step();ctx.currentTime=sim.world.time;a.update(8,8,10); } };
  const order=(id,target)=>assert.ok(u.issue({type:'ability',id,target}));
  const mark={x:8.67,z:8};
  order('trap',mark);run(12);
  assert.ok(u.cancelAction());run(46);
  assert.equal(heard('trap_open').length,0);
  assert.equal(heard('trap_seat').length,0);
  order('trap',mark);run(60);
  const old=sim.world.interactables.find(v=>v.interactKind==='trap');
  assert.ok(old && !old.sprung);
  order('hand',old);run(23);
  assert.ok(u.cancelAction());run(17);
  assert.equal(heard('trap_lift').length,0);
  order('hand',mark);run(36);
  assert.ok(old.removed);
  run(18); // still in the hand, even after 300ms
  order('trap',mark);run(60);
  assert.equal(heard('trap_lift').length,1);
  assert.equal(heard('trap_seat').length,2);
  assert.equal(heard('trap_open').length,1);
  assert.equal(heard('trap_set').length,2,'first draw, then the retry');
  assert.equal(sim.count('noise'),0);
  a.dispose();
});

test('Trap • a high instep finishes settling before pressure, with no early cry when a frame repeats', () => {
  for (const pad of [.0001, .004]) {
    const {a, heard, frame, bot} = catchRig();
    Object.assign(bot.model._caught, { sample:.10, pad });
    frame(6,.02);
    frame(6,.02);
    const first = pad < .001 ? 1 : 0;
    assert.equal(heard('trap_pan').length,first);
    assert.equal(a.log.filter(e=>e.name==='ger_cry_stab').length,first);
    frame(7,.04);
    assert.equal(heard('trap_pan').length,1);
    assert.equal(a.log.filter(e=>e.name==='ger_cry_stab').length,1);
    a.dispose();
  }
});

import { RoadIndex, normalizeRoadNetwork } from '../../src/world/roads.js';
import { buildPavement } from '../../src/art/pavement/index.js';

test('Trap • the first seat hears visible paving outside the authored road index',()=>{
  const sim=makeSim({commandos:[{role:'sapper',x:9.33,z:8,inventory:{bearTrap:1}}]});
  const world=sim.world, c=sim.cmd('sapper'), target={x:10,z:8};
  world.roads=new RoadIndex(normalizeRoadNetwork({roads:[{
    surface:'setts',points:[[0,25],[30,25]],width:6,art:{points:[[1,8],[29,8]]}
  }]}),60,60);
  const p=buildPavement(world.roads.net), {a,ctx,heard}=rig(world.events,world);
  try {
    a.update(9,8,5);
    assert.equal(world.roads.at(10,8),null);
    assert.ok(c.issue({type:'ability',id:'trap',target}));
    for(let i=0;i<60;i++) {
      sim.step();
      ctx.currentTime=world.time;
      const at=world.interactables.find(e=>e.interactKind==='trap');
      if (at) {
        assert.equal(at.object3d.userData.paved,undefined);
        at.syncTransform();
        assert.equal(at.object3d.userData.paved,true);
      }
      a.update(9,8,5);
    }
    a.update(9,8,5);
    assert.equal(heard('trap_seat').length,1);
    assert.equal(heard('trap_drag_stone').length,1);
    assert.equal(heard('trap_drag_grit').length,0);
    near(heard('trap_drag_stone')[0].started,world.time);
  } finally { a.dispose(); p.dispose(); }
});
