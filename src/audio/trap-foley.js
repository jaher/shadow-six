// Game emits the result inside a sim tick. The foot that actually tripped
// the pan finishes its stride a few frames afterwards (art/trap-step).
// Read the caught pose and the seated surface without moving either.
import { panPressure, endStop } from '../art/trap-timing.js';

function surface(world, at) {
  if (!world || !Number.isFinite(at?.x) || !Number.isFinite(at?.z)) return null;
  const { x, z } = at;
  const road = world.roads?.trailInfo?.(x,z);
  // The visual seat wins at a torn kerb or where a deck crosses a road.
  if (at.object3d?.userData?.paved ?? road?.hard) return ['trap_drag_stone', 1, 1];
  const m = world.terrain?.materialAt?.(x,z);
  const k = m?.name ?? road?.surface ?? world.groundAt?.(x,z)?.terrain ?? world.mission?.theater;
  if (k === 'rock' || k === 'ice') return ['trap_drag_stone', 1, 1];
  if (k === 'snowpack' || road?.surface === 'snow_packed') return ['trap_drag_snow', .96, 1];
  if (k === 'snow' || k === 'snowold' || k === 'slush' || m?.snow > .5) return ['trap_drag_snow', .82, .81];
  if (k === 'sand' || k === 'sand2' || k === 'desert' || k === 'sand_road') return ['trap_drag_grit', .86, .91];
  if (k === 'gravel' || k === 'dirt' || k === 'road') return ['trap_drag_grit', .94, 1.09];
  if (k === 'ground' || k === 'mud' || k === 'wetsand' || k === 'grass' || k === 'grassdry' || k === 'leaves')
    return ['trap_drag_grit', .79, .75];
  return null;
}

// Query on the exact ownership tick, before the removal queue drains.
// A crate containing a spare trap is not a trap being lifted from the ground.
function device(unit, mark, lift) {
  const items = unit.world?.interactables;
  if (!items) return mark;
  if (lift && mark?.interactKind === 'trap') return mark.removed ? mark : null;
  let best = null, d = Infinity;
  for (let i=items.length-1; i>=0; --i) {
    const it = items[i];
    if (it.interactKind !== 'trap') continue;
    if (!lift && it.setter === unit && !it.removed) return it;
    if (lift && it.removed) {
      const r = (it.x-mark.x)**2 + (it.z-mark.z)**2;
      if (r<d) { d=r; best=it; }
    }
  }
  return best;
}

export function trapFoley(a, events, subs) {
  const held = new WeakMap(), lifted = new WeakMap(), relay = new WeakSet();
  const drawing = new Map(), catches = new Map(), voices = new Map(), seats = new Set();
  const hear = (name, at, event, gain=1, rate=1) => a.playSfx(name, at, {event, gain, rate, dedupe:0});
  function contact(name, at, event) {
    const bed = surface(a.world, at);
    if (name === 'trap_pan' && bed?.[0] === 'trap_drag_snow') {
      // A loaded boot crushes the crust faster than the spring dragged by
      // hand. Even at -3% pitch jitter the 227 ms take ends in 223 ms.
      if (hear(name, at, event, .94, .94)) hear(bed[0], at, event, 1.86, 1.05);
      return true;
    }
    const hit = hear(name, at, event, event === 'trap:sprung' || !bed ? 1 : bed[1]);
    if (hit && bed) hear(bed[0], at, event, name === 'trap_seat' ? .78 : .94, bed[2]);
  }
  const later = (fn, ...args) => events.later ? events.later(fn, ...args) : fn(...args);
  const time = u => u.world?.time ?? a.now();
  // Match workTrap's hand-to-hand relay. The order and its start may
  // share a deferred frame with the pickup or follow it after a pause.
  function rearm(unit, e) {
    const pick = lifted.get(unit);
    if (!pick || pick.stance !== unit.stance || time(unit)-pick.t > .42 || unit._moving) return null;
    relay.add(e);
    return pick;
  }
  subs.push(events.on('unit:order', e => {
    if (e.order?.type==='ability' && e.order.id==='trap') {
      // In range, issue() emits the start *before* the order.
      if (held.get(e.unit)?.relay) relay.add(e);
      else rearm(e.unit,e);
    } else lifted.delete(e.unit);
  }));
  subs.push(events.on('ability:start', e => {
    const {unit, id, target} = e;
    if (unit?.role !== 'sapper' || (id !== 'trap' && id !== 'hand')) return;
    const pick = id === 'trap' && rearm(unit,e);
    lifted.delete(unit);
    const task = {id, target:target || unit, relay:!!pick, n:unit.inventory?.get('bearTrap') ?? 0};
    held.set(unit,task);
    drawing.delete(unit);
    if (id === 'trap' && (!pick || pick.closed)) drawing.set(unit,task);
  }));
  // Read inventory here. On the next draw it may already have changed again.
  subs.push(events.on('ability:end', ({unit,id,result}) => {
    const task = held.get(unit);
    if (!task || task.id !== id) return;
    held.delete(unit);
    drawing.delete(unit);
    const lift = id === 'hand';
    const delta = (unit.inventory?.get('bearTrap') ?? 0) - task.n;
    if (result !== 'done' || delta !== (lift ? 1 : -1)) return;
    const at = device(unit,task.target,lift);
    if (!at) return;
    if (lift) lifted.set(unit,{t:time(unit),stance:unit.stance,closed:at.sprung});
    // World.add precedes the first visual seat. Trap.syncTransform
    // resolves the actual paving before this same draw's audio update.
    if (!lift && at.object3d?.userData?.cover) seats.add(at);
    else later(contact, lift ? 'trap_lift' : 'trap_seat', at, 'ability:end');
  }));
  subs.push(events.on('trap:sprung', ({trap,victim}) => {
    const boot = victim?.model?._caught;
    if (boot?.trap !== trap || !boot || !victim.world) {
      // Unrigged or prone target. The ordinary jaw closes in 80 ms.
      later(contact,'trap_snap',trap || victim,'trap:sprung');
      return;
    }
    catches.set(trap,{victim,boot,start:victim.deathTime ?? victim.world.time,pressed:false});
  }));

  // unit:killed runs just before trap:sprung. Let the registered foot
  // finish that step, retaining the same voice request and position.
  function cry(unit, play) {
    const h = unit.model?.real?.inner;
    if (!h?.bones?.ball_l || !h.bones.ball_r || unit.stance!=='stand') return play();
    for (let o=h.object; o; o=o.parent) if (o.visible===false) return play();
    voices.set(unit,play);
  }

  // Audio updates after the model poses. Advancing the sound in mission
  // time keeps the two hits distinct across pauses, skipped and repeat draws.
  function frame() {
    if (a.gameState === 'paused') return;
    if (seats.size) {
      for (const at of seats) contact('trap_seat',at,'ability:end');
      seats.clear();
    }
    if (drawing.size) for (const [unit,task] of drawing) {
      // A player cancellation clears currentAction without an ability:end.
      if (unit.currentActionId !== 'trap' || !unit.currentAction) drawing.delete(unit);
      else if (unit.currentAction.t >= .425) {
        drawing.delete(unit);
        if (unit.currentAction.t < .55) hear('trap_open',task.target,'ability:start');
      }
    }
    if (catches.size) for (const [trap,c] of catches) {
      const age = c.victim.world.time - c.start;
      if (trap.removed || age > .67) { catches.delete(trap); voices.delete(c.victim); continue; }
      const free = c.victim.model?._caught !== c.boot;
      if (!free && !c.pressed && age >= panPressure(c.boot)) {
        c.pressed = true;
        if (age < .28) c.snow = contact('trap_pan',trap,'trap:sprung');
      }
      // The end stop rings after the withdrawing heel has cleared.
      // The angle can be stale for an off-screen, throttled model.
      if (free || endStop(c.boot,age,trap.object3d?.userData.sprung)) {
        catches.delete(trap);
        // Snow under the frame damps the ringing after the same end stop.
        hear('trap_snap',trap,'trap:sprung', c.snow ? .91 : 1, c.snow ? 1.04 : 1);
      }
    }
    if (voices.size) for (const [unit,play] of voices) {
      const c = catches.get(unit.model?._caught?.trap);
      if (c && !c.pressed) continue;
      voices.delete(unit);
      play();
    }
  }
  const clear = () => { drawing.clear(); catches.clear(); voices.clear(); seats.clear(); };
  subs.push(clear);
  return { frame, clear, cry, relayed:e => relay.has(e) };
}
