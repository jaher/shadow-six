import * as THREE from 'three';
import { walkFromKeys } from './key-walk.js';
import { EYE_POWER, RifleMount } from './rifle-mount.js';
import { atUniform, uniformView, linenRoom } from '../render/eye-uniform.js';
import { atRaft, raftView } from '../render/eye-raft.js';
import { inStrike, strikeView } from '../render/eye-strike.js';
import { cutView, settlingWire } from '../render/eye-shears.js';
import { CONFIG } from '../config.js';
import { PlantGesture } from '../render/eye-plant.js';
import { hazeSpan } from './horizon.js';

const EYE_TIME = .58;
const EYES = {greenberet:1.778,sniper:1.632,driver:1.621,sapper:1.575,diver:1.586,spy:1.573,grethe:1.52,tonino:1.446};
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
  // While the feet are below the waterline, raise the view with the
  // shoulders. The simulation stays in swim stance until the dry cell.
  const rail = unit._ladder, q = rail?.link?.quay;
  if (q) return .63 + .92 * Math.min(1, rail.rise * (q.deck - q.foot) / (q.surface - q.foot));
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

// Reserve the lens depth as well as the diagonal near-plane radius.
// At most sqrt(.08² + .09²) m from the eye, even on a wide phone.
const EYE_GAP = .125;
function occupied(grid, x, y, z) {
  return grid.blockAt(x, z) || grid.elevAt?.(x, z) > y - EYE_GAP;
}

// Bound the local sweep and lead by the largest free disc at the pivot.
// Clipping a second full-length ray to get a short offset can retract the
// camera several metres when a grazing wall enters that ray. The same
// disc is available at every yaw so a turn never swings across a wall.
function eyeRoom(grid, x, y, z, need) {
  const cell = grid.cell || .5, half = cell / 2, r = need + EYE_GAP;
  let d2 = r * r;
  for (let j = Math.floor((z-r)/cell); j <= Math.floor((z+r)/cell); j++) {
    for (let i = Math.floor((x-r)/cell); i <= Math.floor((x+r)/cell); i++) {
      const cx = (i+.5)*cell, cz = (j+.5)*cell;
      const dx = Math.max(0, Math.abs(cx-x)-half), dz = Math.max(0, Math.abs(cz-z)-half);
      const k = dx*dx + dz*dz;
      if (k < d2 && occupied(grid, cx, y, cz)) d2 = k;
    }
  }
  return Math.max(0, Math.sqrt(d2) - EYE_GAP);
}

// The pivot can sit on a grid edge (M16 posts) or just inside the lens
// margin (M15). Clear the neighbouring faces first and any free corner
// second. This only positions the drawn camera, never the moving actor.
function clearEye(grid, lens, lift = 0) {
  const cell = grid.cell || .5;
  const cx = (Math.floor(lens.x/cell)+.5)*cell, cz = (Math.floor(lens.z/cell)+.5)*cell;
  const sx = Math.sign(lens.x-cx), sz = Math.sign(lens.z-cz);
  const dx = cell/2 - Math.abs(lens.x-cx), dz = cell/2 - Math.abs(lens.z-cz);
  const x = dx < EYE_GAP && occupied(grid, cx+sx*cell, lens.y + lift, cz);
  const z = dz < EYE_GAP && occupied(grid, cx, lens.y + lift, cz+sz*cell);
  if (x) lens.x -= sx * (EYE_GAP-dx);
  if (z) lens.z -= sz * (EYE_GAP-dz);
  if (!x && !z && dx*dx+dz*dz < EYE_GAP*EYE_GAP &&
      occupied(grid, cx+sx*cell, lens.y + lift, cz+sz*cell)) {
    const d = Math.hypot(dx,dz), corner = EYE_GAP * Math.SQRT1_2;
    lens.x -= sx * (d ? dx * (EYE_GAP/d-1) : corner);
    lens.z -= sz * (d ? dz * (EYE_GAP/d-1) : corner);
  }
}

// The tactical camera continues to own the map clamp, zoom and saved position.
// Blend the height of the visible plane at the subject independently of distance.
export class Shoulder {
  constructor(unit, view) {
    this.unit = unit;
    this.yaw = view.azimuth;
    this.pitch = 0.22;
    this.mix = 0;
    this.eye = this.eyeTime = this.inside = 0;
    this.wantEye = false;
    this.eyePitch = 0;
    this.plant = new PlantGesture();
    this.pathYaw = null;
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

  // A new detent after reaching the shoulder takes us to the eye. Ignore
  // extra ticks while arriving from the map, including trackpad inertia.
  zoom(inward) {
    if (inward) {
      if (!this.leaving && this.mix === 1 && !this.wantEye) {
        if (!this.eyeTime) {
          this.eyePitch = this.pitch - .105;
          this.pathYaw ??= this.yaw;
        }
        this.wantEye = true;
      }
      this.leaving = false;
    } else if (this.wantEye) this.wantEye = false;
    else this.leaving = true;
  }

  orbit(dx, dy) {
    this.yaw -= dx * 0.006;
    if (this.eyeTime || this.wantEye) {
      this.eyePitch = THREE.MathUtils.clamp(this.eyePitch + dy * .004, -1.23, 1.45);
      this.pitch = THREE.MathUtils.clamp(this.eyePitch + .105, .04, .65);
    } else this.pitch = THREE.MathUtils.clamp(this.pitch + dy * .004, .04, .65);
  }

  // Keep forward on the visible heading throughout a dolly back out
  // from a rotated shoulder view, including the wrap through north.
  viewYaw(view) {
    if (!view || this.mix === 1) return this.yaw;
    const d = this.yaw - view.azimuth;
    return view.azimuth + Math.atan2(Math.sin(d), Math.cos(d))*this.mix*this.mix*(3 - 2*this.mix);
  }

  move(input, dt) {
    walkFromKeys(input, dt, this);
  }

  frame(view, dt, grid) {
    // Releasing the subject or resetting the zoom eases back through
    // shoulder level, using any time left over on a long frame.
    if (this.leaving) this.wantEye = false;
    const out = this.leaving ? Math.max(0, dt - this.eyeTime * EYE_TIME) : dt;
    this.eyeTime = THREE.MathUtils.clamp(this.eyeTime + (this.wantEye ? dt : -dt) / EYE_TIME, 0, 1);
    this.eye = this.eyeTime ** 2 * (3 - 2 * this.eyeTime);
    this.mix = THREE.MathUtils.clamp(this.mix + (this.leaving ? -out : out) / .55, 0, 1);
    if (!this.mix) return;
    const t = this.mix ** 2 * (3 - 2*this.mix);
    const u = this.unit.object3d?.position || this.unit, cam = this.camera;
    // The Seine steps and open underpasses are below the grid's datum.
    // Keep blocked cells in both the shoulder sweep and eye clearance.
    const river = u.y < -.05 && this.unit.world?.seineCamera;
    if (river) grid = river;
    // Aim follows each turn immediately. While transitioning, the
    // trailing arm can meet a wall tangentially. A three-degree turn
    // there can require a two-metre retraction. Budget the arm turn
    // separately so reversing mid-turn stays continuous in either
    // direction. A moving obstacle still retracts the boom immediately.
    const back = Math.cos(this.pitch), vertical = Math.sin(this.pitch);
    let path = this.yaw;
    const follow = this.pathYaw != null && this.eye < 1 && this.mix === 1;
    const turn = follow ? Math.atan2(Math.sin(path-this.pathYaw), Math.cos(path-this.pathYaw)) : 0;
    const rate = follow && !this.wantEye ? dt / (1 - this.eye) : 0;
    const stepYaw = THREE.MathUtils.clamp(turn, -3*rate, 3*rate);
    if (stepYaw !== turn) path = this.pathYaw + stepYaw;
    let s = Math.sin(path), c = Math.cos(path);
    const shoulderY = (u.y || 0) + this.height;
    let limit = armLimit(grid, u.x, u.z, s*back + c*SIDE, c*back - s*SIDE, shoulderY, vertical);
    // Only repeat the sweep when a turn would collapse the boom.
    if (stepYaw && this.boom - limit > 3.2*rate) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 8; i++) {
        const k = (lo+hi)/2, test = this.pathYaw + k*stepYaw;
        const a = Math.sin(test), b = Math.cos(test);
        const d = armLimit(grid, u.x, u.z, a*back + b*SIDE, b*back - a*SIDE, shoulderY, vertical);
        if (this.boom - d > 3.2*rate) hi = k;
        else lo = k;
      }
      path = this.pathYaw + lo*stepYaw;
      s = Math.sin(path); c = Math.cos(path);
      limit = armLimit(grid, u.x, u.z, s*back + c*SIDE, c*back - s*SIDE, shoulderY, vertical);
    }
    const catchingUp = follow && this.boom < limit - .01;
    this.pathYaw = this.eye || path !== this.yaw || catchingUp ? path : null;
    // Critically damp the return to full length. The inward limit is a
    // safety constraint, so a moving solid can never overtake the camera.
    if (this.boom == null || this.eye === 1 || limit <= this.boom) {
      this.boom = limit;
      this.velocity = 0;
    } else if (dt > 0) {
      const error = this.boom - limit, w = this.pathYaw == null ? 16 : 4.3, decay = Math.exp(-w * dt);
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
    const wide = view.height / view.pxPerMeter();
    const gap = Math.hypot(view.target.x - u.x, view.target.z - u.z);
    const pan = THREE.MathUtils.smoothstep(gap / wide, .3, 1);
    this.focus.set(u.x + c*side - s*lead, (u.y || 0) + height, u.z - s*side - c*lead)
      .lerp(view.target, (1-t) * (1-pan*t) ** 3);
    const yaw = this.pathYaw == null ? this.viewYaw(view) : path;
    const pitch = THREE.MathUtils.lerp(view.elevation, tilt, t);
    this.offset.set(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
    // An orthographic lens has zero convergence. Starting the perspective
    // dolly at the tactical clipping distance (150 m) shifted a roof edge
    // by 20 px on the first frame. Interpolate from a long lens instead.
    // Cap its distance to keep world coordinates precise on mobile GPUs.
    let distance = 1 / ((1-t)/8192 + t/reach);
    // Widen the short lens enough to keep both the subject and the path
    // in view. Both curves meet the ordinary lens with zero slope.
    const width = THREE.MathUtils.lerp(.94 + .72 * confined, 1.86, prone);
    let span = THREE.MathUtils.lerp(wide, reach * width, t);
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
        const advance = mount.advance * (1 - this.eye) * THREE.MathUtils.smootherstep(t,.6,1)
          * THREE.MathUtils.smootherstep(boom,1.35,2.5) * Math.min(boom, limit);
        this.focus.addScaledVector(d,advance);
        cam.position.addScaledVector(d,advance);
      }
    }
    const mark = this.mount?.request?.target;
    cam.userData.opticActor = mark?.model?.root?.id ?? -1;
    cam.userData.opticZoom = mark ? 1 + (EYE_POWER - 1)*this.eye*this.mount.value : 1;
    this.inside = this.surveyLift = 0;
    this.plant.sample(this);
    cam.userData.placing = !!this.plant.bend;
    // Don't draw sprays through the eye or the working hands. Thin
    // near needles only. Leave the full sight corridor to the sniper.
    const clear = THREE.MathUtils.smoothstep(this.eye, .54, .96) * (1.69 + .45*this.plant.bend);
    cam.userData.sprayCut = THREE.MathUtils.damp(cam.userData.sprayCut || 0,
      t * (aiming ? 13 : clear), 16, dt);
    if (this.eye) {
      const q = this.eye, e = this.unit;
      // Terrain relief moves the drawn feet and lens together. The
      // navigation grid still measures the floor at its authored level.
      // In a hollow (M11, −160 mm) the floor itself would fold the knife
      // out of sight or block a prone turn. Compare like heights while
      // retaining all wall cells and the actual camera position.
      const surface = e.world?.drawGroundY ?? e.world?.groundY;
      const lift = this.surveyLift = surface && !river ? Math.max(0, -surface.call(e.world,u.x,u.z)) : 0;
      const stand = EYES[e.role] ?? 1.59;
      const low = 1 - THREE.MathUtils.smoothstep(this.height, .79, 1.17);
      const h = THREE.MathUtils.lerp(.305, 1.13, 1 - low) +
        (stand - 1.13) * THREE.MathUtils.smoothstep(this.height, 1.17, 1.55);
      const lens = cam.position;
      const w = 1 - q;
      // Retain w² of the swept arm. The remaining q*(2-q) carries
      // the local arc in the plane clear around the moving subject.
      const around = Math.min(1, boom / 2) * .79 * 4 * w;
      const laundry = linenRoom(e, u, this.yaw) * (1-low);
      const leadEye = .205 + low*.475 - .224*laundry;
      const dx = c*around - Math.sin(this.yaw)*leadEye;
      const dz = -s*around - Math.cos(this.yaw)*leadEye;
      const need = Math.max(1e-6, Math.hypot(dx, dz) / (2-q));
      const room = eyeRoom(grid, u.x, (u.y || 0) + h + lift, u.z, q < 1 ? Math.max(need, .97) : need);
      const weight = q * Math.min(1, room/need);
      lens.x = u.x + (lens.x-u.x)*w*w + dx*weight;
      lens.z = u.z + (lens.z-u.z)*w*w + dz*weight;
      // A wall can close the lateral route around the beret. Cross
      // above the crown before the cut at q=.60. In a dive over a
      // crawling unit the helmet projects farther forward, so delay
      // the descent. The two endpoint poses and heading are unchanged.
      const over = (1 - THREE.MathUtils.smoothstep(room, .18, .97))
        * THREE.MathUtils.smoothstep(boom, .35, 1.4);
      const steep = THREE.MathUtils.smoothstep(this.pitch, .22, .58);
      const apex = Math.max(.40*over, .15*low + (.26 + .16*low)*steep);
      lens.y += q * ((u.y || 0) + h + .035*laundry - lens.y) + .154*Math.sin(Math.PI*q) + apex*4*q*w;
      let a = THREE.MathUtils.lerp(pitch, this.eyePitch, q);
      this.contactYaw = null;
      const fitting = atUniform(e);
      if (!fitting) this.fitting = null;
      this.uniformSpan = .56;
      if (this.plant.bend) {
        const reach = this.plant.item==='trap' ? CONFIG.abilities.trap.range : .62;
        const limit = eyeRoom(grid,u.x,(u.y || 0)+.39+lift,u.z,reach);
        a = this.plant.lower(lens,this,u,a,low,limit);
      } else if (e._cutVis?.hooked || settlingWire(this)) {
        a = cutView(this,lens,u,a,eyeRoom(grid,u.x,(u.y || 0)+.9+lift,u.z,.62));
      } else if (atRaft(e)) {
        a = raftView(this,lens,u,a,eyeRoom(grid,u.x,(u.y||0)+.8+lift,u.z,.74));
      } else if (fitting) {
        a = uniformView(this,lens,u,a,fitting,view.width/view.height);
      } else if (inStrike(this)) {
        a = strikeView(this,lens,u,a,eyeRoom(grid,u.x,lens.y+lift,u.z,.62));
      }
      clearEye(grid, lens, lift);
      this.inside = THREE.MathUtils.smoothstep(q,.60,.85);
      const look = this.plant.bend ? this.plant.yaw : (this.contactYaw ?? this.yaw);
      this.offset.set(Math.sin(look)*Math.cos(a), Math.sin(a), Math.cos(look)*Math.cos(a));
      const aperture = THREE.MathUtils.lerp(span/(2*distance), this.uniformSpan, q);
      distance = THREE.MathUtils.lerp(distance, LENGTH, q);
      span = 2 * aperture * distance;
      this.focus.copy(lens).addScaledVector(this.offset,-distance);
    }
    if (!this.eye && path !== this.yaw) {
      clearEye(grid, cam.position);
      this.offset.set(Math.sin(this.yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw)*Math.cos(pitch));
      this.focus.copy(cam.position).addScaledVector(this.offset, -distance);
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
