import * as THREE from 'three';
import { HAZE_RANGE } from './horizon.js';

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
    const u = this.unit, cam = this.camera;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let boom = 3.6;
    for (let i = 0.3; i < boom; i += 0.15) {
      if (grid.blockAt(u.x + s*i, u.z + c*i)) { boom = Math.max(0.65, i - 0.25); break; }
    }
    const side = boom * 0.16;
    this.focus.set(u.x + c*side, (u.y || 0) + 1.55, u.z - s*side).lerp(view.target, 1-t);
    const yaw = view.azimuth + Math.atan2(Math.sin(this.yaw-view.azimuth), Math.cos(this.yaw-view.azimuth))*t;
    const pitch = THREE.MathUtils.lerp(view.elevation, this.pitch, t);
    this.offset.set(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
    const distance = 1 / ((1-t)/view.distance + t/boom);
    const span = THREE.MathUtils.lerp(view.height/view.pxPerMeter(), boom*0.94, t);
    cam.position.copy(this.focus).addScaledVector(this.offset, distance);
    cam.lookAt(this.focus);
    cam.aspect = view.width/view.height;
    cam.fov = THREE.MathUtils.radToDeg(2*Math.atan(span/(2*distance)));
    cam.near = Math.max(0.08, distance - 25);
    // Keep a six metre guard beyond fully opaque fog. Fitting to the
    // tactical range in Paris submitted whole blocks hidden by haze.
    cam.far = distance + THREE.MathUtils.lerp(220, HAZE_RANGE + 6, t);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
