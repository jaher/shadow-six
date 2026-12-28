// Kneel and crawl both plant a boot, but a straight blend rotates the
// advancing leg *through* the floor. Work in the actor's local ground
// plane before proneGround / stairGait fit it to the actual surface.
import { Matrix4, Vector3, MathUtils } from 'three';
import { skinnedMinY } from '../skin-min.js';
import { BoneGuard } from '../../pose-blend.js';
import { twoBoneIKPole, wpos } from './ca_ik.js';

const boots = new WeakMap();
const frame = new Matrix4();
const { smoothstep } = MathUtils;

function soles(body) {
  const g = body.geometry;
  let saved = boots.get(g);
  if (saved) return saved;
  saved = { l: [], r: [] };
  const indices = g.attributes.skinIndex;
  for (let i = 0; i < indices.count; i++) {
    const name = body.skeleton.bones[indices.getX(i)].name;
    const side = /^(?:foot|ball)_([lr])$/.exec(name)?.[1];
    if (side) saved[side].push(i);
  }
  boots.set(g, saved);
  return saved;
}

export function kneeGround(h) {
  let weight = 0;
  for (const [action, clip] of h._acts) {
    if (clip === 'kneel_shoot' && action.enabled && action.isScheduled()) weight += action.getEffectiveWeight();
  }
  if (weight <= 0 || !h.parts.LOD0) return;
  const k = Math.min(weight, 1), body = h.parts.LOD0;
  const guard = h._proneGuard || (h._proneGuard = new BoneGuard());
  const root = h.object.matrixWorld;
  h.object.updateMatrixWorld(true);
  frame.copy(root).invert();
  const legs = soles(body);
  for (const s of ['l', 'r']) {
    const a = h.bones['thigh_' + s], b = h.bones['calf_' + s], c = h.bones['foot_' + s];
    const target = wpos(c).applyMatrix4(frame);
    const pole = wpos(b).applyMatrix4(frame);
    const boot = skinnedMinY(body, { list: legs[s], frame });
    target.y += Math.max(0, .005 - boot);
    if (s === 'r') {
      // Ease the rear toe backwards as the loaded knee folds, so it
      // comes to rest on the cloth rather than through the kneecap.
      if (h._lowKnee) target.z -= .034 * smoothstep(k, .38, .71) * (1 - smoothstep(k, .86, 1));
      target.z -= .011 * smoothstep(k, .74, .94);
    } else if (h._lowKnee) {
      // Swing the free boot outside the hip. Lead with the knee until
      // it points forward again, then plant the full sole.
      const bow = 4 * k * (1 - k);
      target.x += .144 * bow;
      target.y += .053 * bow;
      const out = wpos(a).applyMatrix4(frame).add(new Vector3(.55, .09, .51));
      pole.lerp(out, smoothstep(k, 0, .13) * (1 - smoothstep(k, .62, .97)));
    }
    guard.touch(a);
    guard.touch(b);
    guard.touch(c);
    twoBoneIKPole(a, b, c, target.applyMatrix4(root), pole.applyMatrix4(root));
  }
}
