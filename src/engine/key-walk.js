import { clearOfWalls, GOAL_CLEARANCE } from '../world/pathfinding.js';

// Screen-relative walking uses the same short move orders as a ground
// click. The simulation owns body clearance, turning rate, stance and
// arrival. Only an order issued here can be stopped by releasing a key.
const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function isWalkKey(code) {
  return arrows.includes(code) || /^Key[WASD]$/.test(code);
}

function allowed(input, u) {
  const g = input.game, replay = g.debug?.mode?.replay;
  return input.canOrder && g.state === 'playing' && !g.cameraRig?.scripted && !(replay && !replay.stopped)
    && !input.targeting && !input.mode && !input.mods?.ctrl && !input.mods?.alt
    && u?.selected && u.alive && !u.cannotWalk && (!u.state || u.state === 'active' || u.state === 'busy')
    && !u.vehicle && !u.captured && !u.hidden && !u.puppet;
}

// Choose walk or pan at the first keydown of a chord. Moving the camera
// past a selected man must never send him walking under a held pan key.
export function claimArrows(input, code) {
  if (!arrows.includes(code) || hasArrows(input)) return;
  if (!isDirection(input, code)) return;
  const view = input.game.cameraController;
  const [u, second] = input.selection;
  if (!view || second || !allowed(input, u)) return;
  if (!view.shoulder && (input.game.cameraRig?.count > 1 || (view.tracking && view.tracking !== u) ||
      !view.isVisible(u.x, u.z, 0, u.y))) return;
  input.arrowUnit = u;
}

function isDirection(input, code) {
  return input.bindings['pan' + code.slice(5)]?.includes(code);
}

export function hasArrows(input) {
  return arrows.some(code => input.held.has(code) && isDirection(input, code));
}

function release(input) {
  const step = input.walkStep;
  if (!step) return;
  input.walkStep = null;
  const { unit, target } = step;
  if (target && unit.moveTarget === target && !unit.currentAction && !unit.vehicle && unit.world === input.world) {
    input.game.enqueue(() => {
      if (unit.moveTarget === target && !unit.currentAction && !unit.vehicle) unit.issue({ type: 'stop' });
    });
  }
}

export function walkFromKeys(input, dt, shoulder) {
  const unit = shoulder?.unit || input.arrowUnit;
  if (!unit || !input.held.size || !allowed(input, unit) || input.selection.length !== 1) return release(input);
  const held = input.held, cursor = input.arrowUnit === unit;
  const down = (arrow, key) => Number((cursor && held.has(arrow) && isDirection(input, arrow)) || (!!shoulder && held.has(key)));
  const x = down('ArrowRight', 'KeyD') - down('ArrowLeft', 'KeyA');
  const z = down('ArrowDown', 'KeyS') - down('ArrowUp', 'KeyW');
  if (!x && !z) return release(input);

  if (input.walkStep && input.walkStep.unit !== unit) release(input);
  const step = input.walkStep ||= { unit, age: 0 };
  const view = input.game.cameraController;
  const yaw = shoulder ? shoulder.viewYaw(view) : view.azimuth;
  // A new chord must steer on the next tick. When orbiting, sample more
  // frequently than the straight-ahead stride, at most 20 times a second.
  step.age += dt;
  if (x === step.x && z === step.z && step.age < .14 &&
      (step.age < .05 || Math.abs(yaw - step.yaw) < Math.PI / 60)) return;
  step.age = 0;
  step.x = x;
  step.z = z;
  step.yaw = yaw;
  const s = Math.sin(yaw), c = Math.cos(yaw), length = Math.hypot(x, z);
  const dx = (x*c + z*s) / length, dz = (z*c - x*s) / length;
  const grid = input.world.grid, opts = unit.pathQuery?.();
  // A direct stride ends short of a quay wall. Commit to the ordinary
  // climb order only at its mouth and looking across the parapet.
  if (unit._ladder?.link?.quay) return;
  if (grid.quayLadders && unit.role === 'diver' && !unit.diving && !opts?.noLinks &&
      takeQuayLadder(input, step, grid, opts, dx, dz)) return;
  // Aim from the planner's clearance line when a mission starts closer to
  // a wall than a click would put us (M03 starts just 25 cm away). Check
  // the actual segment from the feet. Reject a destination the planner
  // would nudge again, or a held key into a wall could slide sideways.
  let startX = unit.x, startZ = unit.z;
  if (!grid.walkableAt(startX, startZ, opts)) {
    // The E06 Driver and M20 Sapper start exactly on the grid seam
    // beside a stamped prop. Sample the outgoing cell on that seam
    // without moving the character or ignoring any blocked distance.
    if (grid.blockAt(startX, startZ) || !grid.navBlock?.[Math.floor(startZ / grid.cell)*grid.cols + Math.floor(startX / grid.cell)]) {
      return release(input);
    }
    if (dx < 0 && startX % grid.cell === 0) startX -= 1e-7;
    if (dz < 0 && startZ % grid.cell === 0) startZ -= 1e-7;
    if (!grid.walkableAt(startX, startZ, opts)) return release(input);
  }
  const origin = grid.cell ? clearOfWalls(grid, startX, startZ, undefined, undefined, GOAL_CLEARANCE) : unit;
  // A clear line for the feet can still take a crawler's shoulders too
  // close to a prop (M20). Preview the ordinary route so a shorter stride
  // can win on this tick. On a crossing the order plans from its landing.
  const preview = unit.planFrom && !unit.currentAction && !unit._ladder &&
    !unit._climb && !unit.path?.[unit.pathIndex]?.link;
  for (let i = 5; i >= 2; --i) {
    const tx = origin.x + i*.16*dx, tz = origin.z + i*.16*dz;
    if (!grid.walkableAt(tx, tz, opts) || grid.walkableLine?.(startX, startZ, tx, tz, opts) === false) continue;
    if (grid.cell) {
      const goal = clearOfWalls(grid, tx, tz, undefined, undefined, GOAL_CLEARANCE);
      if (goal.x !== tx || goal.z !== tz) continue;
    }
    if (preview) {
      const path = unit.planFrom(unit.track.x, unit.track.z, tx, tz);
      if (!path || diverts(unit, path.at(-1), dx, dz) ||
          (path.length > 2 && diverts(unit, path[1], dx, dz))) continue;
    }
    const previous = unit.moveTarget;
    input.orderMove(tx, tz, false, true);
    input.game.enqueue(() => {
      const target = unit.moveTarget;
      if (target === previous) return;
      step.target = target;
      // A click can pick a nearby endpoint or detour around a body. In
      // direct control reject a route that sets off in another direction.
      const next = unit.path?.[unit.pathIndex];
      if (target && !unit.currentAction && !unit.vehicle &&
          (diverts(unit, target, dx, dz) || (next && diverts(unit, next, dx, dz)))) {
        unit.issue({ type: 'stop' });
        step.target = null;
      }
    });
    return;
  }
  // A wall across a new heading should stop the previous step at once.
  release(input);
}

function takeQuayLadder(input, step, grid, opts, dx, dz) {
  const u = step.unit;
  for (const link of grid.quayLadders.values()) {
    const { a, b } = link;
    const up = (b.x - a.x) * dx + (b.z - a.z) * dz > 0;
    const from = up ? a : b, to = up ? b : a;
    const x = from.x - u.x, z = from.z - u.z;
    if (x*x + z*z > .8*.8 || Math.abs(x*dz - z*dx) > .45) continue;
    if (diverts(from, to, dx, dz) || !grid.walkableLine(u.x, u.z, from.x, from.z, opts) ||
        !grid.walkableAt(to.x, to.z, opts)) continue;
    if (step.target && u.moveTarget === step.target && u.path?.some(p => p.link?.id === link.id)) return true;
    const prev = u.moveTarget;
    input.orderMove(to.x, to.z, false, true);
    input.game.enqueue(() => {
      if (u.moveTarget === prev) return;
      step.target = u.moveTarget;
      // A boat or cart may have blocked the intended landing. Never
      // accept a detour via another ladder in direct control.
      if (step.target && !u.vehicle && !u.currentAction && !u.path?.some(p => p.link?.id === link.id)) {
        u.issue({ type: 'stop' });
        step.target = null;
      }
    });
    return true;
  }
  return false;
}

function diverts(unit, point, dx, dz) {
  const x = point.x - unit.x, z = point.z - unit.z;
  return x*dx + z*dz < Math.hypot(x, z) * .75;
}
