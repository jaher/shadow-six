import * as THREE from 'three';
import { hazeSpan } from './horizon.js';

const LENGTH = 3.6, SIDE = .16;

// Follow the pose, never the head bone. Breathing, recoil and the crawl
// cycle must move relative to a stable lens. A kneeling shot can start
// while the simulation stance is still 'crawl'.
function sightHeight(unit) {
  if (unit.kneeling) return 1.17;
  switch (unit.stance) {
    case 'swim': case 'dive': return .63;
    case 'crawl': case 'downed': return .79;
    default: return 1.55;
  }
}

// Sweep the actual camera arm, including its lateral offset. Project the
// nearby cells onto the arm and its perpendicular. A grazing corner starts
// to shorten the arm before it reaches the near plane. In particular, a
// ray parallel to a grid line cannot alternate between two rows in Paris.
export function armLimit(grid, x, z, dx, dz) {
  const cell = grid.cell || .5, half = cell / 2, margin = .23;
  const speed = Math.hypot(dx, dz), radius = half * (Math.abs(dx) + Math.abs(dz));
  const i0 = Math.floor((x + Math.min(0, dx * LENGTH) - margin) / cell);
  const i1 = Math.floor((x + Math.max(0, dx * LENGTH) + margin) / cell);
  const j0 = Math.floor((z + Math.min(0, dz * LENGTH) - margin) / cell);
  const j1 = Math.floor((z + Math.max(0, dz * LENGTH) + margin) / cell);
  let limit = LENGTH;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = (i + .5) * cell, cz = (j + .5) * cell;
    if (!grid.blockAt(cx, cz)) continue;
    const rx = cx - x, rz = cz - z;
    const gap = (Math.abs(rx * dz - rz * dx) - radius) / speed;
    if (gap >= margin || rx * dx + rz * dz + radius <= 0) continue;
    // Slab entry in metres of boom travel. The expanded box also covers
    // the lens when the unit turns towards a wall on a long frame.
    const tx = (Math.sign(dx) * rx - half - margin) / Math.max(1e-6, Math.abs(dx));
    const tz = (Math.sign(dz) * rz - half - margin) / Math.max(1e-6, Math.abs(dz));
    // Keep a direction for lookAt even when the lens is directly above.
    const hit = Math.max(.001, tx, tz);
    limit = Math.min(limit, THREE.MathUtils.lerp(hit, LENGTH, THREE.MathUtils.smoothstep(gap, .09, margin)));
  }
  return limit;
}

// The tactical camera continues to own the map clamp, zoom and saved position.
// Blend the height of the visible plane at the subject independently of distance.
export class Shoulder {
  constructor(unit, view) {
    this.unit = unit;
    this.yaw = view.azimuth;
    this.pitch = 0.22;
    this.mix = this.cooldown = 0;
    this.camera = new THREE.PerspectiveCamera();
    this.focus = new THREE.Vector3();
    this.offset = new THREE.Vector3();
    this.lastX = unit.x;
    this.lastZ = unit.z;
    this.velocity = 0;
    this.height = sightHeight(unit);
    this.lift = 0;
  }

  orbit(dx, dy) {
    this.yaw -= dx * 0.006;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, 0.04, 0.65);
  }

  move(input, dt) {
    const u = this.unit;
    if (this.leaving || !input.canOrder || !u.selected || u.vehicle || u.captured || input.selection.length !== 1) return;
    const key = k => Number(input.held.has('Key' + k));
    const x = key('D') - key('A'), z = key('S') - key('W');
    const length = Math.hypot(x, z);
    if (!length || input.mods?.ctrl || input.targeting) {
      // Stop only our own outstanding step. A subsequent click owns its path.
      if (this.destination && this.destination === u.moveTarget && !u.currentAction) u.issue({ type: 'stop' });
      this.destination = null;
      this.cooldown = 0;
      return;
    }
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    this.cooldown = 0.14;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const dx = (x*c + z*s) / length, dz = (z*c - x*s) / length;
    // Short, walkable destinations only. The simulation still resolves the
    // actual path, dynamic collisions, stance, detection and action locks.
    let d = 0;
    for (let i = 1; i <= 5; i++) {
      if (!input.world.grid.walkableAt(u.x + dx*i*0.16, u.z + dz*i*0.16)) break;
      d = i * 0.16;
    }
    if (d >= 0.32) {
      input.orderMove(u.x + d*dx, u.z + d*dz);
      input.game.enqueue(() => { this.destination = u.moveTarget; });
    }
  }

  frame(view, dt, grid) {
    this.mix = THREE.MathUtils.clamp(this.mix + (this.leaving ? -dt : dt) / 0.55, 0, 1);
    if (!this.mix) return;
    const t = this.mix ** 2 * (3 - 2*this.mix);
    const u = this.unit.object3d?.position || this.unit, cam = this.camera;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const back = Math.cos(this.pitch);
    const limit = armLimit(grid, u.x, u.z, s*back + c*SIDE, c*back - s*SIDE);
    // Critically damp the return to full length. The inward limit is a
    // safety constraint, so a moving solid can never overtake the camera.
    if (this.boom == null || limit <= this.boom) {
      this.boom = limit;
      this.velocity = 0;
    } else if (dt > 0) {
      const error = this.boom - limit, w = 16, decay = Math.exp(-w * dt);
      const step = (this.velocity + w * error) * dt;
      this.boom = Math.min(limit, limit + (error + step) * decay);
      this.velocity = (this.velocity - w * step) * decay;
    }
    const boom = this.boom, side = boom * SIDE;
    // Keep the head at a similar screen height as the arm retracts.
    // In the last metre take the lens up over the shoulder instead of
    // through the backpack, keeping the horizontal sweep above exact.
    // Analytic critical damping keeps the same half-second transition
    // through an uneven frame rate and preserves velocity on reversal.
    const goal = sightHeight(this.unit);
    const error = this.height - goal, decay = Math.exp(-12 * dt);
    const step = (this.lift + 12 * error) * dt;
    this.height = goal + (error + step) * decay;
    this.lift = (this.lift - 12 * step) * decay;
    const height = this.height + .06 * (LENGTH - boom);
    const rise = boom * Math.sin(this.pitch) + .9 * (1 - THREE.MathUtils.smoothstep(boom, .1, 1.1));
    const reach = Math.hypot(back * boom, rise);
    // At the map border the tactical clamp can leave the selected unit
    // outside the viewport. Pan towards him before the lens narrows.
    const wide = view.height / view.pxPerMeter();
    const gap = Math.hypot(view.target.x - u.x, view.target.z - u.z);
    const pan = THREE.MathUtils.smoothstep(gap / wide, .3, 1);
    this.focus.set(u.x + c*side, (u.y || 0) + height, u.z - s*side)
      .lerp(view.target, (1-t) * (1-pan*t) ** 3);
    const yaw = view.azimuth + Math.atan2(Math.sin(this.yaw-view.azimuth), Math.cos(this.yaw-view.azimuth))*t;
    const pitch = THREE.MathUtils.lerp(view.elevation, Math.atan2(rise, back * boom), t);
    this.offset.set(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
    // An orthographic lens has zero convergence. Starting the perspective
    // dolly at the tactical clipping distance (150 m) shifted a roof edge
    // by 20 px on the first frame. Interpolate from a long lens instead.
    // Cap its distance to keep world coordinates precise on mobile GPUs.
    const distance = 1 / ((1-t)/8192 + t/reach);
    const span = THREE.MathUtils.lerp(wide, reach*0.94, t);
    cam.position.copy(this.focus).addScaledVector(this.offset, distance);
    cam.lookAt(this.focus);
    cam.aspect = view.width/view.height;
    cam.fov = THREE.MathUtils.radToDeg(2*Math.atan(span/(2*distance)));
    cam.near = Math.max(0.08, distance - 25);
    // Start beyond the longest mission fog (1040 m at M16). Clipping to
    // 220 m immediately turned the M13 quay blue. At the shoulder cull
    // everything beyond opaque haze plus a six metre guard.
    cam.far = distance + hazeSpan(1100, t) + 6;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
