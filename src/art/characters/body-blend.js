import { LoopOnce, LoopRepeat } from 'three';

// A short path can end with one frame of walking between running and
// standing. AnimationAction.crossFadeTo starts the outgoing action at
// full strength, even if the previous fade only gave it 1/12. Keep one
// envelope for the whole pose. Leave separately mixed upper-body clips
// (shooting while running) entirely under their own controller.
export class BodyBlend {
  constructor() {
    this.layers = [];
    this.target = null;
    this.duration = this.elapsed = 0;
  }

  play(action, loop, fade) {
    const layers = this.layers;
    const mix = fade > 0 && layers.length > 0;
    let next;
    for (const layer of layers) {
      layer.from = layer.action.getEffectiveWeight();
      if (layer.action === action) next = layer;
    }
    // Turning back into an unfinished loop should keep the planted foot
    // in phase. Explicit cuts and one-shots still start at the beginning.
    if (!next || !mix || !loop || action.loop !== LoopRepeat) action.reset();
    if (!next) {
      next = { action, from: 0 };
      layers.push(next);
    }
    action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
    action.clampWhenFinished = !loop;
    action.setEffectiveWeight(mix ? next.from : 1).play();
    this.target = next;
    this.elapsed = 0;
    this.duration = mix ? fade : 0;
    if (!mix) this.finish();
  }

  finish() {
    for (const { action } of this.layers) {
      if (action !== this.target.action) action.setEffectiveWeight(0).stop();
    }
    this.target.action.setEffectiveWeight(1);
    this.layers[0] = this.target;
    this.layers.length = 1;
    this.duration = 0;
  }

  advance(dt) {
    if (!this.duration) return;
    this.elapsed += dt;
    const t = this.elapsed / this.duration;
    if (t >= 1 - 1e-7) return this.finish();
    for (const layer of this.layers) {
      layer.action.setEffectiveWeight(layer.from * (1 - t) + (layer === this.target ? t : 0));
    }
  }

  weightOf(names) {
    let sum = 0;
    for (const { action } of this.layers) {
      if (names.has(action.getClip().name)) sum += action.getEffectiveWeight();
    }
    return Math.min(1, sum);
  }
}
