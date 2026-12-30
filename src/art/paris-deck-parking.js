/** One-time fitting for the parked vehicles on the M15 bridges. */
import * as THREE from 'three';
import { parisDeckAt } from './paris-bridges.js';

// Park on a sample common to both detail levels. An arbitrary wheel phase
// leaves the coarse tread floating as much as 5 mm above the road. Rotate
// the entire wheel assembly around the axle, keeping the shared mesh intact.
function wheelPhase(car) {
  const { radius } = car.userData;
  const tyre = car.children.find(o => o.isInstancedMesh && o.name === 'veh:tyre');
  const v = tyre.geometry.attributes.coarsePoint;
  let bottom = 0;
  for (let i = 1; i < v.count; i++) if (v.getY(i) < v.getY(bottom)) bottom = i;
  const phase = Math.atan2(v.getZ(bottom), radius - v.getY(bottom));
  return new THREE.Matrix4().makeTranslation(0, radius, 0)
    .multiply(new THREE.Matrix4().makeRotationX(phase))
    .multiply(new THREE.Matrix4().makeTranslation(0, -radius, 0));
}

function fitContacts(car, road, pitch) {
  const phase = wheelPhase(car), m = new THREE.Matrix4(), tilt = new THREE.Matrix4();
  const horizontal = Math.cos(pitch);
  car.traverse(o => {
    if (!o.isInstancedMesh) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      if (o.name === 'veh:contact') {
        // Each tyre stamp lies on the local tangent. Left and right
        // wheel instances face opposite ways along the same axle.
        const z = m.elements[14] * horizontal;
        const slope = Math.atan2(road(z + .25) - road(z - .25), .5);
        m.multiply(tilt.makeRotationX((-slope - pitch) * m.elements[10]));
      } else m.multiply(phase);
      o.setMatrixAt(i, m);
    }
    o.instanceMatrix.needsUpdate = true;
    o.boundingSphere = o.boundingBox = null;
  });

  // Drape the existing underbody shade along the road. Sampling down the
  // centre keeps it flat across the lane where a kerb masks its soft edge.
  const shade = car.children.find(o => !o.isInstancedMesh && o.name === 'veh:contact');
  const bounds = new THREE.Box3().setFromBufferAttribute(shade.geometry.attributes.position);
  const { x, z } = bounds.getSize(new THREE.Vector3());
  const strip = new THREE.PlaneGeometry(x, z * horizontal, 1, Math.ceil(z / .45)).rotateX(-Math.PI / 2);
  const v = strip.attributes.position;
  for (let i = 0; i < v.count; i++) v.setY(i, road(v.getZ(i)) + bounds.min.y);
  shade.geometry = strip.rotateX(-pitch);
  return () => strip.dispose();
}

/** Call after parkedCars.place, while the holder still has its authored
 * heading and deck datum. Returns a disposer for the unique shade, if any. */
export function seatParisCar(holder, decks, asset) {
  if (!decks?.length) return;
  const car = holder.children[0], axles = car?.userData.axles;
  // The R75 visual loads asynchronously. Both rear contacts share the
  // same station in the r75_sidecar_grey wheel metadata.
  if (!axles && asset !== 'r75_sidecar') return;
  const front = axles ? axles[0][1] : .8, rear = axles ? axles[1][1] : -.644;
  const { x, z } = holder.position, yaw = holder.rotation.y;
  // Keep the sloping bumpers and the R75's asymmetric bars inside the
  // authored collision rectangles, with a common scale at either LOD.
  const size = asset === 'r75_sidecar' ? .946 : asset === 'citroen11' ? .996 : 1;
  const dx = size * Math.sin(yaw), dz = size * Math.cos(yaw);
  const road = t => parisDeckAt(decks, x + dx * t, z + dz * t);

  // The tread lines all run parallel to the kerbs. Fit the axle chord
  // twice to account for the projected wheelbase shortening with pitch.
  let pitch = 0, y;
  for (let i = 0; i < 2; i++) {
    const horizontal = Math.cos(pitch);
    const a = road(front * horizontal), b = road(rear * horizontal);
    if (a == null || b == null) return;
    const rise = (a - b) / (size * (front - rear));
    pitch = -Math.asin(rise);
    y = a - front * size * rise;
  }
  holder.scale.setScalar(size);
  holder.rotation.set(pitch, yaw, 0, 'YXZ');
  holder.position.y = y;
  if (axles) {
    const localHeight = t => ((road(t) ?? y) - y) / size;
    return fitContacts(car, localHeight, pitch);
  }
}
