// The glass and the marked character's projected detail use one optical scale.
export const EYE_POWER = 2.32;

// Once the eye is at the shoulder the close rig owns the hands and
// receiver. The world actor is still posed for the mirror, shots and
// neighbouring cameras. Restore only a root that this pass hid.
export function takeSight(view, lens = false) {
  const arm = view?.shoulder;
  if (!arm?.mount || arm.mix !== 1 || arm.leaving || !arm.unit.alive) return null;
  if (!(lens && arm.inside) && !arm.mount.atEye && !(arm.mount.passing && view.bulletCam?.aiming === arm.unit)) return null;
  if (view.bulletCam?.mix && view.bulletCam.aiming !== arm.unit) return null;
  const actor = arm.unit.model?.root;
  if (!actor?.visible) return null;
  actor.visible = false;
  return actor;
}

// Integrate the approach once per camera update. Turn the velocity
// through zero on a quick cancel so the hands follow the same arc back.
export class RifleMount {
  constructor() {
    this.t = this.speed = this.value = 0;
    this.right = this.up = 0;
    this.request = this.last = null;
    this.reduce = this.seating = this.passing = this.over = false;
  }

  // Dolly along the original pick ray. Advancing down the middle of
  // the view instead moves a close guard out from under a still finger.
  // Freeze this offset during the stroke, even as a player changes marks.
  ask(s, pointer, view) {
    if (s && !this.request && !this.t) {
      const r = view.rect;
      const dx = (pointer?.x ?? s.x) - (r?.x || 0) - view.width*.5;
      const dy = (r?.y || 0) + view.height*.5 - (pointer?.y ?? s.y);
      const scale = 2*Math.tan(view.camera.fov*Math.PI/360)/view.height;
      this.right = Math.max(-.04, Math.min(.04, dx*scale));
      this.up = Math.max(-.06, Math.min(.06, dy*scale));
    }
    this.request = s;
  }

  // One reversible motion, with the outside hand reaching for the sling
  // before the eye comes forward. The ocular clears the bottom of the
  // frame only once the shouldered stock has left the back.
  get lift() {
    const reach = Math.min(1, this.t / .5);
    const pull = Math.min(1, Math.max(0, (this.t - .58) / .4));
    return .25*reach*reach*(3-2*reach) + .75*pull*pull*(3-2*pull);
  }

  get advance() {
    const x = Math.min(1, this.t / .64);
    return x*x*(3-2*x);
  }

  get ocular() {
    const x = Math.max(0, (this.t - .35) / .65);
    return x*x*(3 - 2*x);
  }

  get atEye() { return this.t >= .56; }

  // The final fraction of the raise can overlap a quick click. Use the
  // existing action clock and start coming clear well before launch.
  follow(shot, unit) {
    if (shot?.aiming !== unit || shot.cancelAt != null) {
      this.seating = this.passing = this.over = false;
      return;
    }
    // Once we've cleared the shooter's head the camera follows the
    // bullet. Don't put the head back between the eye and the muzzle
    // as the stock comes down. The shot owns its own clock throughout.
    if (this.atEye) this.passing = true;
    this.seating = !!(this.last?.target && !this.last.bad &&
      shot.target === this.last.target && shot.fx.time - shot.start < .258);
    if (this.seating && this.t === 1) this.over = true;
  }

  step(dt, armed, reduce) {
    const goal = armed ? 1 : 0;
    this.reduce = reduce;
    if (reduce || (this.t === goal && !this.speed)) {
      this.speed = 0;
      this.t = this.value = goal;
    } else if (dt > 0) {
      const top = armed ? 1/.397 : -1/.345;
      const acc = Math.sign(top - this.speed) * 94;
      const ramp = Math.min(dt, Math.abs(top - this.speed) / 94);
      this.t += (this.speed + acc * ramp * .5)*ramp + top*(dt - ramp);
      this.speed = dt > ramp ? top : this.speed + acc * ramp;
      if (this.t <= 0 || this.t >= 1) {
        this.t = this.t <= 0 ? 0 : 1;
        this.speed = 0;
      }
      const v = this.t;
      this.value = v*v*v*(10 + v*(6*v - 15));
    }
    return this.value;
  }
}
