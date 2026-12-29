/**
 * A visual camera for a resolved Sniper shot. The normal view keeps its own
 * projection, pan, follow arm, input and replay director. We borrow the lens
 * for the flight and ease back into that live view, including on reversal.
 * Neither the shot nor the simulation waits for this camera.
 */
import * as THREE from 'three';
import { B, LOW_TOP } from '../world/grid.js';
import { ownerHeight } from '../world/placement.js';

const UP = new THREE.Vector3(0, 1, 0);
const { clamp, smootherstep, lerp } = THREE.MathUtils;

// Short acceleration ramps leave the middle of a long turn at constant speed.
function travel(t) {
  const ramp = 0.12;
  if (t > 1 - ramp) return 1 - travel(1 - t);
  return (t < ramp ? t * t / (2 * ramp) : t - ramp * 0.5) / (1 - ramp);
}

const TRAIL = 0.75, SIDE = 0.14, RISE = 0.10;
const DWELL = 0.055, RETURN = 0.50, INTERRUPT = 0.20;
const HEIGHT_MARGIN = 0.18, RAIL_STEP = 0.15;
const FUEL_SPRAY = 0.30; // existing upper bloom in RECIPES.barrel_explosion

function roundMesh() {
  // A 7.7 mm copper-jacketed rifle round. The nose is at the same point as
  // the front of the vapour trail. No environment or lighting of its own.
  // Seen almost end-on. Turn in the foot and catch the light on its
  // rolled edge. Use the metal colours from the copper-jacket study.
  const profile = [
    [0, -31.8, 0x72412e], [2.9, -31.9, 0x96533a], [3.36, -32, 0xaf6944],
    [3.63, -31.89, 0xf4b57d], [3.84, -31.57, 0xdc9763], [3.9, -31.1, 0xa2623c],
    [3.9, -30.8, 0x8e5236], [3.9, -30.55, 0xe5a171], [3.9, -17, 0xd08c5e],
    [3.75, -13, 0xd5966c], [3.4, -10, 0xe1a674], [2.75, -7, 0xc88453],
    [1.75, -4, 0xe6a675], [0.45, -0.5, 0xd59464], [0, 0, 0xe3a16f],
  ];
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r / 1000, y / 1000)), 24);
  const tint = profile.map(([, , hex]) => new THREE.Color(hex));
  const colors = new THREE.BufferAttribute(new Float32Array(3 * g.attributes.position.count), 3);
  for (let i = 0; i < colors.count; i++) tint[i % tint.length].toArray(colors.array, i * 3);
  g.setAttribute('color', colors);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.32, metalness: 0.77,
  }));
  mesh.name = 'Sniper round';
  mesh.visible = false;
  return mesh;
}

/** Conservative lens envelope. Use the measured map (including shot-through
 * fences), raised decks, overhanging eaves and men along the rail. The round
 * itself stays on the original line, depth tested, even behind cover. */
function minEye(world, heights, x, y, z, actors, host) {
  const g = world.grid, c = g.cell;
  if (x < 0 || z < 0 || x >= g.cols * c || z >= g.rows * c) return -Infinity;
  const ground = world.groundY?.(x, z) || 0;
  let h = ground;
  for (let j = Math.floor((z - 0.15) / c); j <= Math.floor((z + 0.15) / c); j++) {
    for (let i = Math.floor((x - 0.15) / c); i <= Math.floor((x + 0.15) / c); i++) {
      if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) continue;
      const k = j * g.cols + i, base = (g.elev?.[k] || 0) + ground;
      h = Math.max(h, base);
      if (g.block[k] || g.visBlock?.[k]) {
        const top = g.blockTop?.[k];
        // A low rail can share its owner with an entire bridge truss.
        // A measured cell top wins over the owner's full bounding height.
        const nominal = g.block[k] === B.LOW ? LOW_TOP : heights(k) ?? 2;
        h = Math.max(h, top > 0 ? top + Math.max(0, ground) : base + nominal);
      }
      if (g.dynamicBlock?.[k]) h = Math.max(h, base + 2.65);
      if (g.overLo?.[k] <= y + HEIGHT_MARGIN) h = Math.max(h, g.overHi[k]);
    }
  }
  if (g.solidAt?.(x, z)) h = Math.max(h, ground + (g.elevAt(x, z) || 0) + 1.25);
  for (const list of actors || [world.commandos, world.enemies, world.cameraExtras]) {
    if (!list) continue;
    for (const u of list) {
      if (u === host || u.removed || u.vehicle || u.inGround || (x - u.x) ** 2 + (z - u.z) ** 2 > 0.52 ** 2) continue;
      // Crowd roots are live world positions. Simulation actors carry
      // their own floor elevation in addition to local terrain relief.
      const foot = (u.y || 0) + (u.isVector3 ? 0 : ground);
      h = Math.max(h, foot + (u.alive === false ? 0.42 : u.isLow ? 1.1 : 1.97));
    }
  }
  return h + HEIGHT_MARGIN;
}

export class SniperCamera {
  constructor(fx, reducedMotion) {
    this.fx = fx;
    this.world = fx.world;
    this.reduced = reducedMotion;
    this.camera = new THREE.PerspectiveCamera();
    this.camera.name = 'Sniper flight';
    this.focus = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.dir = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.nose = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.axis = new THREE.Vector3();
    this.local = new THREE.Vector3();
    this.mix = this.weight = this.skipUntil = 0;
  }

  safeArea(view) {
    const replay = this.world.game.debug?.mode?.replay;
    // Walkthrough receives the same ability event just after FX. Its
    // scope may still be down on the tick that starts the shot.
    if (!(replay?.isWalkthrough || replay?.scope?.on) || !replay.safeRect) return null;
    const r = replay.safeRect();
    return {
      left: Math.max(0.1, 1 - 2 * r.x / view.width),
      right: Math.max(0.1, 2 * (r.x + r.w) / view.width - 1),
      above: Math.max(0.1, 1 - 2 * r.y / view.height),
      below: Math.max(0.1, 2 * (r.y + r.h) / view.height - 1),
    };
  }

  allowed() {
    const g = this.world.game, rig = g?.cameraRig, replay = g?.debug?.mode?.replay;
    // F9 Play attaches the same Director as Walkthrough, but its CAM
    // button sets follow. Only Walkthrough exposes the free getter.
    const tracking = replay?.isWalkthrough || replay?.director?.on;
    return rig?.count === 1 && (!rig.scripted || tracking) &&
      !replay?.pacer?.turbo && !replay?.free && replay?.follow !== false &&
      (g.state === 'playing' || g.state === 'paused') && !this.reduced(g.options?.reducedMotion);
  }

  /** Begin the move as the man shoulders his rifle. The scripted scope
   * retains its original orthographic search and lock until discharge. */
  aim(unit, target) {
    const g = this.world.game, view = g.cameraController;
    if (!view || !target || !this.allowed()) return;
    // A retry can arrive before the old aim times out, even while a
    // pointer press is releasing that lens. A committed flight keeps it.
    if (this.view && (this.view !== view || this.aiming !== unit)) return;
    const dx = target.x - unit.x, dz = target.z - unit.z, d = Math.hypot(dx, dz);
    if (!(d > 1.5)) return;
    this.aimEntry = this.aiming ? this.weight : 0;
    this.aimLead = this.aiming && this.lead ? { position: this.lead.position.clone(), zoom: this.lead.zoom } : null;
    const retry = this.aimEntry && !this.lead
      ? { nose: this.nose.clone(), offset: this.eye.clone().sub(this.nose) } : null;
    this.start = this.fx.time;
    this.skipUntil = 0;
    this.cancelAt = null;
    this.heights = ownerHeight(this.world);
    this.aiming = unit;
    this.length = d;
    this.drop = 0;
    this.scope = this.safeArea(view);
    this.target = target;
    this.lead = this.scope ? view.tactical.clone() : null;
    this.view = view;
    view.bulletCam = this;
    this.nose.set(unit.x + 0.7 * dx / d, (unit.y || 0) + (this.world.groundY?.(unit.x, unit.z) || 0) + 1.25, unit.z + 0.7 * dz / d);
    this.dir.set(dx / d, 0, dz / d);
    this.right.crossVectors(this.dir, UP);
    this.side = this.nearSide(view);
    this.eye.copy(this.nose).addScaledVector(this.dir, -TRAIL).addScaledVector(this.right, this.side);
    this.eye.y += RISE;
    this.retry = retry;
    if (retry) {
      retry.to = this.nose.clone();
      const yaw = Math.atan2(retry.offset.x, retry.offset.z);
      const turn = Math.atan2(this.eye.x - this.nose.x, this.eye.z - this.nose.z) - yaw;
      retry.turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    }
  }

  // The walkthrough's magnifier requires an orthographic source. Use the
  // aiming time to fit the shot in its background without touching the
  // director's zoom, which continues following patrols under the flight.
  search(view, t) {
    const c = this.lead.copy(view.tactical);
    const muzzle = this.local.copy(this.nose).project(c);
    const mx = muzzle.x, my = muzzle.y;
    const feet = this.local.set(this.target.x, this.target.y || 0, this.target.z).project(c);
    const box = this.scope, dx = mx - feet.x, dy = my - feet.y;
    const scale = Math.max(1,
      dx / (0.84 + box.left), -dx / (0.84 + box.right),
      dy / (0.84 + box.below), -dy / (0.84 + box.above));
    c.zoom = Math.max(view.apronMinZoom(), view.minZoomForMap(), c.zoom / lerp(1, scale, t));
    const sx = mx - clamp(mx, -0.86 * scale, 0.86 * scale);
    const sy = my - clamp(my, -0.86 * scale, 0.86 * scale);
    const k = view.zoom / c.zoom;
    c.translateX(clamp(sx * t, feet.x - box.right * k, feet.x + box.left * k) * c.right / view.zoom);
    c.translateY(clamp(sy * t, feet.y - box.above * k, feet.y + box.below * k) * c.top / view.zoom);
    if (this.aimLead) {
      const mix = travel(clamp((this.fx.time - this.start) / 0.50, 0, 1));
      c.position.lerpVectors(this.aimLead.position, c.position, mix);
      c.zoom = lerp(this.aimLead.zoom, c.zoom, mix);
      if (mix >= 1) this.aimLead = null;
    }
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.weight = t;
  }

  nearSide(view) {
    const yaw = view.shoulder?.mix ? view.shoulder.yaw : view.azimuth;
    return this.right.x * Math.sin(yaw) + this.right.z * Math.cos(yaw) >= 0 ? SIDE : -SIDE;
  }

  /** Called by FX after the shooter's current pose has resolved the muzzle.
   * This duration drives the existing tracer and impact on the same FX clock. */
  launch(from, to, target) {
    const view = this.world.game?.cameraController;
    // The next shot may be delivered before the previous return's last
    // frame (several ticks on a single draw at higher playback speed).
    if (this.view && !this.aiming && this.fx.time - this.start >= this.flight + DWELL + RETURN) this.clear();
    if (!view || !this.allowed() || this.cancelAt != null || (this.view && !this.aiming) || this.fx.time < this.skipUntil) return 0;
    const d = from.distanceTo(to);
    if (!Number.isFinite(d) || d < 1) return 0;
    this.from.copy(from);
    this.to.copy(to);
    this.target = target;
    this.scope = target && this.safeArea(view);
    this.length = d;
    // Direct fuel hits detonate immediately in the sim. Start opening
    // for the existing third spray (+0.30 s, 4 m up) without retiming it.
    this.fuel = target?.interactKind === 'barrel';
    this.recede = Math.min(this.fuel ? 7.3 : 2.55, 0.45 * d);
    // A fuel burst needs a wide view. The firing rail can be clear but
    // the return arc can put a tall mast or rocket right across the lens.
    // Survey the full orbit once, before the first piece of scenery falls.
    this.sprayPitch = 0.35;
    if (this.fuel) {
      const radius = TRAIL + this.recede;
      for (const s of this.world.structures?.values?.() || []) {
        const def = s.def;
        if (!def || !(def.h > 3)) continue;
        const gap = Math.hypot(def.x - to.x, def.z - to.z) -
          (def.r || Math.hypot(def.w || 0, def.d || 0) * 0.5);
        if (!Number.isFinite(gap) || gap > radius + 5) continue;
        const top = def.h + (def.baseY || 0) - to.y;
        const angle = Math.atan2(top, Math.max(2, gap));
        this.sprayPitch = Math.max(this.sprayPitch, Math.min(1.03, angle + 0.16));
      }
    }
    this.dir.subVectors(to, from).normalize();
    this.right.crossVectors(this.dir, UP).normalize();
    if (!this.right.lengthSq()) return 0;
    this.heights = ownerHeight(this.world);
    // Check the live actors near the shot for both rails. While the camera
    // is moving a single final clearance check still includes everyone.
    const nearby = [];
    for (const group of [this.world.commandos, this.world.enemies, this.world.cameraExtras]) for (const u of group || []) {
      if (u.x >= Math.min(from.x, to.x) - 4 && u.x <= Math.max(from.x, to.x) + 4 &&
          u.z >= Math.min(from.z, to.z) - 4 && u.z <= Math.max(from.z, to.z) + 4) nearby.push(u);
    }
    const n = Math.max(8, Math.ceil(d / RAIL_STEP));
    const side = this.aiming ? this.side : this.nearSide(view);
    this.handoff = this.aiming ? { offset: this.nose.clone().sub(this.from), angle: this.eye.clone().sub(this.nose) } : null;
    const groups = [nearby];
    const a = this.rail(side, n, d, groups), b = this.rail(-side, n, d, groups);
    this.clearance = a.cost <= b.cost ? a : b;
    this.entry = this.aiming && !this.lead ? this.weight : 0;
    this.aiming = null;
    this.round ||= roundMesh();
    if (!this.round.parent) this.fx.root.add(this.round);
    this.round.quaternion.setFromUnitVectors(UP, this.dir);
    this.start = this.fx.time;
    this.flight = clamp(0.30 + d * 0.0035, 0.35, 0.46);
    this.cancelAt = null;
    this.view = view;
    view.bulletCam = this;
    return this.flight;
  }

  // Open the framing at impact. Stay back from the struck man on the
  // straight rail before composing an oblique or reverse approach.
  railPoint(t) {
    const back = TRAIL + this.recede * smootherstep(t, this.fuel ? 0.08 : 0.50, 1);
    return this.eye.lerpVectors(this.from, this.to, t).addScaledVector(this.dir, -back);
  }

  /** One sweep when fired. Pad each rise forward and backward so a high
   * obstacle lifts the camera gradually before it can intersect a cell. */
  rail(side, n, d, groups) {
    const lift = new Float32Array(n + 1);
    let cost = 0;
    for (let i = 0; i <= n; i++) {
      const p = this.railPoint(i / n).addScaledVector(this.right, side);
      const y = p.y + RISE;
      lift[i] = Math.max(0, minEye(this.world, this.heights, p.x, y, p.z, groups) - y);
      cost += lift[i] * lift[i];
    }
    // A height ramp alone can still whip the lens down as its pitch nears
    // horizontal. Bound both the vertical and angular change per metre.
    const step = d / n, base = RISE - this.dir.y * TRAIL;
    const run = Math.hypot(SIDE, TRAIL * Math.hypot(this.dir.x, this.dir.z));
    const next = (h) => Math.max(h - 0.35 * step, run * Math.tan(Math.atan2(base + h, run) - 0.034 * step) - base);
    for (let i = 1; i <= n; i++) lift[i] = Math.max(lift[i], next(lift[i - 1]));
    for (let i = n - 1; i >= 0; i--) lift[i] = Math.max(lift[i], next(lift[i + 1]));
    return { lift, side, cost };
  }

  /** Let deliberate input take over without consuming the event. */
  interrupt() {
    if (!this.view || this.cancelAt != null) return;
    if (this.aiming) this.skipUntil = this.start + 0.85;
    if (this.world.game.state === 'paused' || this.world.game.debug?.mode?.replay?.paused) return this.clear();
    this.cancelAt = this.fx.time;
    this.cancelWeight = this.weight;
    // A reverse shot may still face 108° away from the player's view.
    // Keep the short release for small corrections. Never restart or
    // prolong a return that is already nearly back at the controls.
    const home = this.view.shoulder?.mix ? this.view.shoulder.camera : this.view.tactical;
    const angle = this.view.camera.quaternion.angleTo(home.quaternion);
    const remaining = this.aiming ? RETURN : this.start + this.flight + DWELL + RETURN - this.cancelAt;
    const homePitch = Math.asin(clamp(home.matrixWorld.elements[9], -1, 1));
    const pitchGap = Math.abs((this.lastPitch ?? homePitch) - homePitch);
    this.release = Math.min(remaining, Math.max(INTERRUPT, angle * .25, pitchGap / 2.3));
  }

  // The posed muzzle resolves after CameraRig.update. Place the mesh
  // and lens on the original shot clock, including that first draw.
  placeRound(age) {
    const progress = clamp(age / this.flight, 0, 1);
    this.nose.lerpVectors(this.from, this.to, progress);
    this.round.visible = progress < 1;
    this.round.position.copy(this.nose);
    this.round.updateMatrixWorld();
    return progress;
  }

  frame() {
    const v = this.view;
    if (!v) return;
    const age = this.fx.time - this.start;
    if (!this.allowed() || age < 0 || (this.cancelAt != null && this.fx.time - this.cancelAt >= this.release)) return this.clear();
    const interrupted = () => this.cancelWeight * travel(clamp(1 - (this.fx.time - this.cancelAt) / this.release, 0, 1));
    if (this.aiming) {
      // cancelAction clears the action directly. A successful shot may
      // already be waiting for its posed muzzle on this exact draw.
      const id = this.aiming.currentActionId;
      const ended = id !== undefined && id !== 'sniper' && !this.fx._rounds?.some((r) => r.e.shooter === this.aiming);
      if (ended || age > 0.72 || this.aiming.removed || this.aiming.alive === false) this.interrupt();
      if (!this.view) return;
      if (this.retry) {
        const a = this.retry, k = travel(clamp(age / 0.50, 0, 1));
        this.nose.lerpVectors(a.nose, a.to, k);
        this.eye.copy(a.offset).applyAxisAngle(UP, a.turn * k).add(this.nose);
        if (k >= 1) this.retry = null;
      }
      if (this.lead) this.search(v, this.cancelAt != null ? interrupted() : lerp(this.aimEntry, 1, smootherstep(age, 0, 0.38)));
      else this.compose(v, this.cancelAt != null ? interrupted() : lerp(this.aimEntry, 0.65, smootherstep(age, 0, 0.58)));
      return;
    }
    const end = this.flight + DWELL;
    if (age >= end + RETURN) return this.clear();
    const progress = this.placeRound(age);
    const turnIn = Math.max(progress / (this.entry ? 0.82 : 0.94), this.fuel ? 0.95 * age / FUEL_SPRAY : 0);
    const arrive = lerp(this.entry, 1, travel(Math.min(1, turnIn)));
    const weight = this.cancelAt != null ? interrupted() : arrive * travel(clamp(1 - (age - end) / RETURN, 0, 1));
    const { side, lift } = this.clearance;
    const at = progress * (lift.length - 1), i = Math.min(lift.length - 2, Math.floor(at));
    this.railPoint(progress).addScaledVector(this.right, side);
    const spray = this.fuel ? smootherstep(age, 0.13, FUEL_SPRAY) : 0;
    // Frame the nose in the lower third during the chase. Settle onto
    // the target's chest at contact and follow the fall on the way out.
    this.drop = this.fuel ? -1.7 * spray : -0.18 * smootherstep(progress, 0.13, 0.45)
      + 0.46 * smootherstep(progress, 0.63, 1) + 0.48 * smootherstep(age - this.flight, 0, 0.31);
    this.eye.y += RISE + 1.9 * spray + lerp(lift[i], lift[i + 1], at - i);
    this.compose(v, weight, this.handoff ? 1 - travel(Math.min(1, age / 0.24)) : 0);
  }

  // The transition can swing past a tree even when the straight rail is
  // clear. Move along the line to the subject and compensate the FOV first.
  // This keeps the optical axis and apparent round size continuous.
  clearEye(reach, min = reach * 0.72) {
    const p = this.camera.position;
    const owner = this.view.shoulder;
    const host = owner?.inside > .18 && this.weight < .32 ? owner.unit : null;
    const floor = minEye(this.world, this.heights, p.x, p.y, p.z, undefined, host);
    if (p.y >= floor) return reach;
    // At first try shifts of a handspan. A wall beside a reverse shot
    // can span the entire first few metres in both directions. Widen
    // the remaining search along the optical axis before pitching up.
    for (let i = 1; i <= 64; i++) {
      const step = Math.ceil(i / 2);
      const d = reach + (i % 2 ? 1 : -1) * (0.2 * step + 0.052 * Math.max(0, step - 16) ** 2);
      if (d < min) continue;
      p.copy(this.focus).addScaledVector(this.axis, d);
      if (p.y >= minEye(this.world, this.heights, p.x, p.y, p.z, undefined, host)) return d;
    }
    p.copy(this.focus).addScaledVector(this.axis, reach);
    p.y = floor;
    return p.distanceTo(this.focus);
  }

  /** Blend size logarithmically and angle about world up. Orthographic views
   * start at a distant virtual lens as in the normal shoulder dolly. */
  compose(view, w, handoff = 0) {
    this.weight = w;
    const near = view.shoulder?.mix ? view.shoulder : null;
    const leading = this.lead && this.fx.time < this.start + this.flight;
    const base = near?.camera || (leading ? this.lead : view.tactical);
    const home = near?.focus || (leading
      ? this.local.subVectors(this.lead.position, view.tactical.position).add(view.target) : view.target);
    const span = near ? 2 * home.distanceTo(base.position) * Math.tan(THREE.MathUtils.degToRad(base.fov * 0.5))
      : (base.top - base.bottom) / base.zoom;
    const entry = near ? home.distanceTo(base.position) : 8192;
    const angle = this.axis.subVectors(base.position, home);
    const yaw = Math.atan2(angle.x, angle.z), pitch = Math.atan2(angle.y, Math.hypot(angle.x, angle.z));
    angle.subVectors(this.eye, this.nose);
    // Blend pitch and distance, not the Cartesian offset. On a high
    // ledge the latter can rotate almost the full climb in one frame.
    const flightPitch = Math.atan2(angle.y + this.drop, Math.hypot(angle.x, angle.z));
    let pitchGoal = flightPitch, distance = Math.max(0.1, angle.length());
    if (handoff) {
      const a = this.handoff.angle;
      pitchGoal = lerp(flightPitch, Math.atan2(a.y, Math.hypot(a.x, a.z)), handoff);
      distance = Math.exp(lerp(Math.log(distance), Math.log(a.length()), handoff));
      angle.lerp(a, handoff);
    }
    // The optical axis needs some downward pitch even on an uphill
    // shot. Otherwise an oblique approach can graze the next terrace.
    pitchGoal = Math.max(this.aiming ? 0.35 : this.fuel ? this.sprayPitch : 0.23, pitchGoal);
    // A tall obstacle can lift the camera far above the physical round.
    // Spending that entire lift as down-pitch loses the target in a view
    // of the ground. Keep a third of the field above the shot direction
    // until contact. The same optical-axis sweep still clears obstacles.
    if (!this.aiming && !this.fuel && !this.scope) {
      const progress = (this.fx.time - this.start) / this.flight;
      const dip = Math.asin(clamp(-this.dir.y, -1, 1));
      const settle = smootherstep(progress, 0.62, 1.05);
      pitchGoal = Math.min(pitchGoal, Math.max(0.23, dip + 0.25) + 0.09 * settle);
      distance = Math.max(distance, Math.min(distance + 1.9, (angle.y + this.drop) / Math.sin(pitchGoal)));
    }
    let turn = Math.atan2(angle.x, angle.z) - yaw;
    turn += 2 * Math.PI * Math.round(((this.turn || 0) - turn) / (2 * Math.PI));
    this.turn = turn;
    // A reverse shot tracks obliquely. The scope and a quick follow-up
    // have no approach before discharge, so allow half the usual turn.
    const limit = this.aiming || this.entry ? 1.88 : 0.94;
    const swing = clamp(turn, -limit, limit);
    const y = yaw + swing * w;
    // Ease above the ground on the way back to a ground-level shoulder,
    // instead of flying backwards at head height through all the cover.
    const returning = !this.aiming && (this.cancelAt ?? this.fx.time) >= this.start + this.flight + DWELL;
    // Give the first recoil time to register before translating back
    // across the range. Keep yaw and the control hand-off on their own
    // original clock. Cancellation should always respond immediately.
    let homeMix = w;
    if (returning && !this.fuel && !this.scope) {
      const left = this.cancelAt == null ? w : this.cancelWeight;
      if (left > 0) homeMix = (1 - smootherstep(1 - left, 0.09, 1)) * (w / left);
    }
    const crane = near && returning ? Math.sin(Math.PI * homeMix) ** 2 : 0;
    const lift = crane * Math.min(14, this.length * 0.43);
    let p = lerp(lerp(pitch, pitchGoal, w), 0.56, crane);
    // A ledge can rotate the offset much faster than the lens should
    // tilt. Bound pitch in radians per effect second, including a pause.
    if (this.lastPitch != null) {
      const max = Math.max(0, this.fx.time - this.lastPose) * 2.3;
      p = clamp(p, this.lastPitch - max, this.lastPitch + max);
    }
    if (!this.aiming || this.cancelAt != null) {
      // Budget the remaining pitch travel against the live lens. On a
      // high uphill shot the sight can be looking almost straight down
      // at the ledge and must start easing out before the usual return.
      const finish = this.cancelAt != null ? this.cancelAt + this.release : this.start + this.flight + DWELL + RETURN;
      const time = Math.max(0, finish - this.fx.time);
      // At a three-metre focus, a constant final pitch rate can carry
      // the eye over a decimetre in its last 60 Hz frame. Reserve a
      // 120 ms brake on a normal eye return. Leave interrupted releases
      // on their own schedule and respect the preceding pitch budget.
      let room = 2.3 * time;
      if (near?.eye && this.cancelAt == null && this.lastPitch != null) {
        const tail = Math.min(1, time / .12);
        const eased = room - near.eye * 2.3 * .06 * tail * (2 - tail);
        const spent = 2.3 * Math.max(0, this.fx.time - this.lastPose);
        const previous = Math.abs(this.lastPitch - pitch);
        room = Math.min(room, Math.max(previous - spent, eased));
      }
      p = clamp(p, pitch - room, pitch + room);
    }
    this.lastPose = this.fx.time;
    this.lastPitch = p;
    let reach = lift + Math.exp(lerp(Math.log(entry), Math.log(distance), homeMix));
    let size = lift + Math.exp(lerp(Math.log(span), Math.log(distance * 0.86), homeMix));
    this.focus.copy(this.nose);
    this.focus.y -= this.drop;
    if (handoff) this.focus.addScaledVector(this.handoff.offset, handoff);
    this.focus.lerp(home, near && returning ? 1 - homeMix : (1 - homeMix) ** 3);
    const c = this.camera;
    // Share just a numeric model id with character LOD, including on a
    // direct release without a preceding aim. A barrel has no actor id.
    c.userData.sprayCut = Math.max(near?.camera.userData?.sprayCut || 0, 13 * smootherstep(w, 0, .6));
    c.userData.flightTarget = this.target?.model?.root?.id ?? -1;
    c.position.copy(this.focus).addScaledVector(angle.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)), reach);
    reach = this.clearEye(reach);
    c.lookAt(this.focus);
    c.aspect = view.width / view.height;
    c.near = Math.max(0.025, reach - 70);
    c.far = reach + 1120;
    // The bolt can be worked during a return. On rapid follow-up
    // shots there is no incoming aim move, so keep the round in the
    // frame independently of any magnifier (including portrait play).
    const inFlight = !this.aiming && this.fx.time - this.start < this.flight;
    if (this.scope || inFlight) {
      c.updateMatrixWorld();
      const p = this.local;
      let half = 0, depth = Infinity;
      if (this.scope) {
        // Keep the struck man clear of the walkthrough controls.
        const box = this.scope, feet = this.target;
        p.set(feet.x, feet.y || 0, feet.z).applyMatrix4(c.matrixWorldInverse);
        const yLimit = p.y > 0 ? box.above : box.below;
        const xLimit = p.x > 0 ? box.right : box.left;
        half = Math.max(Math.abs(p.x) / (xLimit * c.aspect), Math.abs(p.y) / yLimit);
        depth = -p.z;
      }
      if (this.fuel && inFlight && this.drop < 0) {
        // At an oblique approach the third spray can be off the
        // narrow side of a portrait screen even with a centered round.
        const spray = -this.drop / 1.7;
        p.lerpVectors(this.nose, this.to, spray);
        p.y += 4.7 * spray;
        p.applyMatrix4(c.matrixWorldInverse);
        half = Math.max(half, Math.abs(p.x) / (0.92 * c.aspect), Math.abs(p.y) / 0.92);
        depth = Math.min(depth, -p.z);
      }
      p.copy(this.nose).applyMatrix4(c.matrixWorldInverse);
      const glint = Math.max(Math.abs(p.x) / c.aspect, Math.abs(p.y)) / 0.95;
      let retreat = Math.max(0, half / 0.64 - depth, 0.1 - depth, glint / 0.64 + p.z, 0.1 + p.z);
      if (retreat > 0) {
        this.axis.subVectors(c.position, this.focus).normalize();
        c.translateZ(retreat);
        const atLeast = Math.max(0, half - depth, 0.1 - depth, glint + p.z, 0.1 + p.z);
        retreat = this.clearEye(reach + retreat, reach + atLeast) - reach;
      }
      size = Math.max(size, 2 * reach * Math.max(half / (retreat + depth), glint / (retreat - p.z)));
    }
    c.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size * 0.5 / reach));
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    // At t=0 a fold view may already need the flight lens to fit both endpoints.
    this.mix = Math.max(this.scope || inFlight ? 1e-6 : 0, lerp(near?.mix || 0, 1, w));
  }

  clear() {
    if (this.view?.bulletCam === this) this.view.bulletCam = null;
    if (this.round) this.round.visible = false;
    this.lead = this.view = this.aiming = null;
    this.lastPitch = this.turn = this.cancelAt = this.target = this.scope = null;
    this.mix = this.weight = 0;
  }

  dispose() {
    this.clear();
    this.round?.removeFromParent();
    this.round?.geometry.dispose();
    this.round?.material.dispose();
    this.round = null;
  }
}
