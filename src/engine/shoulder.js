import * as THREE from 'three';
import { RifleMount } from './rifle-mount.js';
import { hazeSpan } from './horizon.js';

const LENGTH = 3.6, SIDE = .16, CLEARANCE = .23, LENS_RADIUS = .09;

// The sweep can start within the lens margin at a wall. When travelling
// away from the face, count the separation gained in the first 33 cm.
// Taper this at an exposed end where the separating face may change.
// Join consecutive wall cells so the camera doesn't pulse at each seam.
function faceClearance(grid, gap, across, travel, nextX, nextZ, eyeY) {
  if (gap < 0 || travel <= 0) return 0;
  if (gap >= CLEARANCE) return gap;
  const taper = Math.max(gap, -across);
  if (gap + taper >= CLEARANCE || travel <= taper || grid.blockAt(nextX, nextZ) || grid.elevAt?.(nextX, nextZ) > eyeY - CLEARANCE) return gap + travel;
  return gap + taper;
}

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
export function armLimit(grid, x, z, dx, dz, eyeY = Infinity, rise = 0) {
  const cell = grid.cell || .5, half = cell / 2, margin = CLEARANCE;
  const speed = Math.hypot(dx, dz), radius = half * (Math.abs(dx) + Math.abs(dz));
  const travel = .33 / speed;
  const i0 = Math.floor((x + Math.min(0, dx * LENGTH) - margin) / cell);
  const i1 = Math.floor((x + Math.max(0, dx * LENGTH) + margin) / cell);
  const j0 = Math.floor((z + Math.min(0, dz * LENGTH) - margin) / cell);
  const j1 = Math.floor((z + Math.max(0, dz * LENGTH) + margin) / cell);
  let limit = LENGTH;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = (i + .5) * cell, cz = (j + .5) * cell;
    // A walkable level above us can still contain the eye (M21's 7 m
    // terrace behind a man on the 4 m one). Sweep it like a wall, easing
    // out vertically when the lens clears the crown of a ramp.
    const top = grid.blockAt(cx, cz) ? Infinity : grid.elevAt?.(cx, cz);
    if (!(top > eyeY - margin || top === Infinity)) continue;
    const rx = cx - x, rz = cz - z;
    let gap = (Math.abs(rx * dz - rz * dx) - radius) / speed;
    if (gap >= margin) continue;
    // Ease away from a cell when the pivot itself is inside the margin.
    // Rejecting the whole cell the moment it passes behind the pivot
    // releases up to 3.6 m in a single frame next to a lamp or a wall.
    const xGap = Math.abs(rx) - half, zGap = Math.abs(rz) - half;
    if (xGap < 0 && zGap < 0) return 0;
    const awayX = -Math.sign(rx) * dx * travel;
    const awayZ = -Math.sign(rz) * dz * travel;
    gap = Math.max(gap,
      faceClearance(grid, xGap, zGap, awayX, cx, cz - Math.sign(rz) * cell, eyeY),
      faceClearance(grid, zGap, xGap, awayZ, cx - Math.sign(rx) * cell, cz, eyeY),
      Math.min(awayX, awayZ));
    if (gap >= margin) continue;
    // Slab entry in metres of boom travel. The expanded box also covers
    // the lens when the unit turns towards a wall on a long frame.
    const tx = (Math.sign(dx) * rx - half - margin) / Math.max(1e-6, Math.abs(dx));
    const tz = (Math.sign(dz) * rz - half - margin) / Math.max(1e-6, Math.abs(dz));
    const hit = Math.max(0, tx, tz);
    if (top !== Infinity) gap = Math.max(gap, eyeY + rise * hit - top);
    limit = Math.min(limit, THREE.MathUtils.lerp(hit, LENGTH, THREE.MathUtils.smoothstep(gap, LENS_RADIUS, margin)));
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
    if (unit.role === 'sniper') this.mount = new RifleMount();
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
    const limit = armLimit(grid, u.x, u.z, s*back + c*SIDE, c*back - s*SIDE,
      (u.y || 0) + this.height, Math.sin(this.pitch));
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
    // Analytic critical damping keeps the same half-second transition
    // through an uneven frame rate and preserves velocity on reversal.
    const goal = sightHeight(this.unit);
    const error = this.height - goal, decay = Math.exp(-12 * dt);
    const step = (this.lift + 12 * error) * dt;
    this.height = goal + (error + step) * decay;
    this.lift = (this.lift - 12 * step) * decay;
    const height = this.height + .06 * (LENGTH - boom);
    // Against cover the arm can have just a few millimetres to travel.
    // Raise the eye above the pack and look past the head. Adding the
    // same lead to the horizontal reach cancels the shift at the lens,
    // so the eye stays inside the swept clearance even in a corner.
    const close = Math.max(0, 1 - boom / 1.65);
    const confined = close * close * (2 - close);
    const lead = .65 * confined;
    // Interpolate the angle, not the eye height. A fixed height change
    // produces an abrupt tilt as the arm gets short.
    const run = back * boom + lead;
    const standingTilt = THREE.MathUtils.lerp(this.pitch, Math.atan2(1.55, .65), confined);
    // A prone soldier extends almost a metre behind the pivot when he
    // turns towards us. Frame both ends using the blended stance height
    // so a turn or a crawl stroke cannot push the camera back and forth.
    const prone = (1 - THREE.MathUtils.smoothstep(this.height, .79, 1.17))
      * (1 - THREE.MathUtils.smoothstep(boom, .45, 2.4));
    const tilt = THREE.MathUtils.lerp(standingTilt, Math.atan2(1.95, run), prone);
    const rise = confined || prone ? run * Math.tan(tilt) : boom * Math.sin(this.pitch);
    const reach = Math.hypot(run, rise);
    // At the map border the tactical clamp can leave the selected unit
    // outside the viewport. Pan towards him before the lens narrows.
    const aiming = this.unit.role === 'sniper' &&
      (this.unit.world?.game?.input?.targeting?.abilityId === 'sniper' || this.unit.currentActionId === 'sniper');
    cam.userData.sprayCut = THREE.MathUtils.damp(cam.userData.sprayCut || 0,
      t * (aiming ? 13 : 0), 16, dt);
    const wide = view.height / view.pxPerMeter();
    const gap = Math.hypot(view.target.x - u.x, view.target.z - u.z);
    const pan = THREE.MathUtils.smoothstep(gap / wide, .3, 1);
    this.focus.set(u.x + c*side - s*lead, (u.y || 0) + height, u.z - s*side - c*lead)
      .lerp(view.target, (1-t) * (1-pan*t) ** 3);
    const yaw = view.azimuth + Math.atan2(Math.sin(this.yaw-view.azimuth), Math.cos(this.yaw-view.azimuth))*t;
    const pitch = THREE.MathUtils.lerp(view.elevation, tilt, t);
    this.offset.set(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
    // An orthographic lens has zero convergence. Starting the perspective
    // dolly at the tactical clipping distance (150 m) shifted a roof edge
    // by 20 px on the first frame. Interpolate from a long lens instead.
    // Cap its distance to keep world coordinates precise on mobile GPUs.
    const distance = 1 / ((1-t)/8192 + t/reach);
    // Widen the short lens enough to keep both the subject and the path
    // in view. Both curves meet the ordinary lens with zero slope.
    const width = THREE.MathUtils.lerp(.94 + .72 * confined, 1.86, prone);
    const span = THREE.MathUtils.lerp(wide, reach * width, t);
    cam.position.copy(this.focus).addScaledVector(this.offset, distance);
    // At an exact cell edge even the roundoff in cancelling the lead can
    // put a retracted eye on the wrong side of the wall.
    if (t === 1 && boom === 0) {
      cam.position.x = u.x;
      cam.position.z = u.z;
    }
    // Move up the sight side of the shoulder. Slide the pivot with
    // the eye so the shot camera borrows the same yaw, pitch and reach.
    if (this.mount) {
      const mount = this.mount;
      const shot = view.bulletCam;
      mount.follow(shot, this.unit);
      const up = this.mix === 1 && !this.leaving && (shot ? mount.seating : !!mount.request);
      const pose = mount.step(dt, up, this.unit.world?.game?.hud?.kit?.reducedMotion);
      if (pose && !mount.reduce && t > .6) {
        const { x, y, z } = cam.position, d = this.offset;
        const across = mount.right, up = mount.up, down = Math.sin(pitch);
        d.set(-d.x + c*across - s*down*up, -d.y + Math.cos(pitch)*up,
          -d.z - s*across - c*down*up);
        const limit = armLimit(grid, x, z, d.x, d.z, y, d.y);
        const advance = mount.advance * THREE.MathUtils.smootherstep(t,.6,1)
          * THREE.MathUtils.smootherstep(boom,1.35,2.5) * Math.min(boom, limit);
        this.focus.addScaledVector(d,advance);
        cam.position.addScaledVector(d,advance);
      }
    }
    cam.lookAt(this.focus);
    cam.aspect = view.width/view.height;
    const halfSlope = span / (2*distance);
    cam.fov = THREE.MathUtils.radToDeg(2*Math.atan(halfSlope));
    // Even on a wide phone keep the near-plane corners within the
    // radius used by the sweep when the field of view widens.
    const near = Math.min(.08, LENS_RADIUS / (halfSlope * Math.hypot(1, cam.aspect)));
    cam.near = Math.max(near, distance - 25);
    // Start beyond the longest mission fog (1040 m at M16). Clipping to
    // 220 m immediately turned the M13 quay blue. At the shoulder cull
    // everything beyond opaque haze plus a six metre guard.
    cam.far = distance + hazeSpan(1100, t) + 6;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
