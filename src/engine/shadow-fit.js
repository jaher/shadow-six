/** Fit a directional shadow to the play area. Scratch vectors belong to
 * this synchronous calculation. Only the caller retains the result. */
import * as THREE from 'three';

const SHADOW_REACH = 45;

// Limit any perspective lens, including one looking entirely above the
// horizon. During a dolly keep the focus in reach even at the far end.
export function shadowReach(view) {
  const lens = view.nearView;
  if (lens?.mix) return Math.max(SHADOW_REACH, view.camera.position.distanceTo(lens.focus) + 22);
  return view.camera.isPerspectiveCamera ? SHADOW_REACH : Infinity;
}

// The near view looks up as well as down. The projection of a high wall can lie
// outside both ground slices even when the player can see it. Include just the
// local receivers in reach. Enter gradually *before* a receiver enters the image.
const _receiverProjection = new THREE.Matrix4();
const _receiverFrustum = new THREE.Frustum();
const _receiverBox = new THREE.Box3();
const _support = new THREE.Vector3();

// Extra height above a rising view need not take resolution from the feet.
// A ray in camera space has direction (u, v, -1). Its lowest possible
// world Y is bounded by the lower corner at full reach, or by the eye.
// Use depth rather than ray length for a conservative bound at the edges.
function receiverFloor(rig, height) {
  if ((rig.count ?? 1) > 1) return 0;
  const view = rig.active ?? rig;
  const cam = view.camera;
  if (!cam?.isPerspectiveCamera) return 0;
  const e = cam.matrixWorld.elements, p = cam.projectionMatrix.elements;
  const slope = -e[9] + (p[8] * e[1] - Math.abs(e[1])) / p[0] +
    (p[9] * e[5] - Math.abs(e[5])) / p[5];
  return THREE.MathUtils.clamp(cam.position.y + Math.min(0, slope) * shadowReach(view) - 1, 0, height);
}

function receiverWeight(box, outside) {
  const { min, max } = box;
  for (let i = 0; i < 6 && outside < 8; i++) {
    const plane = _receiverFrustum.planes[i], n = plane.normal;
    _support.set(n.x > 0 ? max.x : min.x, n.y > 0 ? max.y : min.y, n.z > 0 ? max.z : min.z);
    outside = Math.max(outside, -plane.distanceToPoint(_support));
  }
  return 1 - THREE.MathUtils.smoothstep(outside, 1, 8);
}

const _ground = new THREE.Box3();
const _point = new THREE.Vector3();

function columns(out, list, floor, height, view) {
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    out.expandByPoint(_point.set(p.x, floor, p.z).applyMatrix4(view));
    out.expandByPoint(_point.set(p.x, height, p.z).applyMatrix4(view));
  }
}

// A horizon cut by distance forms an arc. Both corner rays can end short
// of the point under the reticle. Include the centre ray too, clipped to the
// occupied heights so we don't waste texels on a distant eye during a dolly.
function sightline(out, cam, reach, floor, ceiling, view) {
  const p = cam.position;
  const aim = _support.setFromMatrixColumn(cam.matrixWorld, 2).negate();
  const bottom = (floor - p.y) / (aim.y || 1e-9);
  const top = (ceiling - p.y) / (aim.y || 1e-9);
  const near = Math.max(0, Math.min(bottom, top));
  const far = Math.min(reach, Math.max(bottom, top));
  if (near > far) return;
  out.expandByPoint(_point.copy(p).addScaledVector(aim, near).applyMatrix4(view));
  out.expandByPoint(_point.copy(p).addScaledVector(aim, far).applyMatrix4(view));
}

/** Write the light-space bounds. Return a lower bound on the span for
 * a steady texel pitch near tall structures. Ordinary maps keep the two
 * ground slices and their exact footprint. */
export function fitShadowBounds(out, rig, height, view, receivers) {
  const floor = receivers?.length ? receiverFloor(rig, height) : 0;
  const base = rig.groundFootprint(0);
  const top = rig.groundFootprint(height);
  out.makeEmpty();
  columns(out, base, floor, height, view);
  if (top.length && top[0].y === height) columns(out, top, floor, height, view);
  if (!receivers?.length) return 0;

  // Blend every box against the same ground bounds. A second view and
  // a different traversal order must produce the same union.
  _ground.copy(out);
  let localSpan = 0, ceiling = height;
  for (let i = 0; i < (rig.count ?? 1); i++) {
    const v = rig.views?.[i] ?? rig;
    const cam = v.camera;
    if (!cam) continue;
    _receiverProjection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _receiverFrustum.setFromProjectionMatrix(_receiverProjection, cam.coordinateSystem, cam.reversedDepth);
    const reach = shadowReach(v);
    // Reserve extra space for eaves as the camera rises above the canopy.
    const span = SHADOW_REACH + height * 0.5 * THREE.MathUtils.smoothstep(cam.position.y, height, height * 1.5);
    for (let j = 0; j < receivers.length; j++) {
      const box = receivers[j], d = box.distanceToPoint(cam.position);
      ceiling = Math.max(ceiling, box.max.y);
      const k = receiverWeight(box, d - reach);
      if (!k) continue;
      // A varying map width can make shadows crawl over a lintel even
      // when translations are snapped. Keep the close turn at a fixed scale.
      if (cam.isPerspectiveCamera) {
        localSpan = Math.max(localSpan, span * k * (1 - THREE.MathUtils.smoothstep(d, 18, 32)));
      }
      const { min, max } = _receiverBox.copy(box).applyMatrix4(view);
      out.min.min(_point.lerpVectors(_ground.min, min, k));
      out.max.max(_point.lerpVectors(_ground.max, max, k));
    }
    if (cam.isPerspectiveCamera) sightline(out, cam, reach, floor, ceiling, view);
  }
  return localSpan;
}
