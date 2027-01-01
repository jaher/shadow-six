// The charge-plant clip leaves two fingers closed. Open them to the
// radius of the tube and curl them around the pull only while under load.
// Set a direction per joint, retaining the phalanges and their lengths.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { setWQ } from './knife-kill.js';

const curl = [0, 0.715, 1.86, 2.84];
const fingers = ['index', 'middle', 'ring', 'pinky', 'thumb'];
const v = new Vector3(),
  origin = new Vector3(),
  want = new Vector3();
const z = new Vector3(),
  x = new Vector3(),
  y = new Vector3();
const here = new Quaternion(),
  q = new Quaternion();

export function spreadFingers(m, B, side, w, f, palm, squeeze, cup) {
  if (w < 0.001) return;
  z.copy(f).normalize();
  x.crossVectors(palm, z)
    .normalize()
    .multiplyScalar(side === 'l' ? 1 : -1);
  y.copy(palm).addScaledVector(z, -palm.dot(z)).normalize();
  for (let i = 0; i < fingers.length; i++) {
    const name = fingers[i] + '_0';
    const thumb = i === 4;
    for (let j = 1; j <= 3; j++) {
      const b = B[name + j + '_' + side];
      const next = B[name + (j === 3 ? '4_leaf' : j + 1) + '_' + side];
      if (!b || !next) continue;
      origin.setFromMatrixPosition(b.matrixWorld);
      v.setFromMatrixPosition(next.matrixWorld).sub(origin).normalize();
      if (thumb) {
        const open = MathUtils.lerp(0.92, 0.4, j * 0.32);
        want
          .copy(z)
          .multiplyScalar(0.5 + 0.12 * j - MathUtils.smoothstep(squeeze, 0, 0.72) * (0.38 + 0.045 * j))
          .addScaledVector(x, open - squeeze * 0.66)
          .addScaledVector(y, 0.05 + squeeze * (0.8 - 0.16 * j) + cup * 0.09);
      } else {
        const base = 0.045 * (j - 1) + 0.012 * i + cup * (0.07 + 0.15 * j);
        const arc = MathUtils.lerp(base, curl[j], squeeze);
        want
          .copy(z)
          .multiplyScalar(Math.cos(arc))
          .addScaledVector(x, (0.115 - 0.088 * i) * (1 - 0.8 * squeeze))
          .addScaledVector(y, Math.sin(arc));
      }
      b.getWorldQuaternion(here);
      q.setFromUnitVectors(v, want.normalize()).multiply(here);
      setWQ(m, b, here.slerp(q, w));
    }
  }
}
