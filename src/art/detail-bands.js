// Select using display scale. A change to the render buffer (resolution
// governor, mirror or shadow pass) must never choose a different mesh.

// Keep the authored boundaries for an initial draw. On subsequent visits
// use a 10% band centred on the boundary, including on a reversed zoom.
export function nearer(value, edge, previous) {
  if (previous == null) return value >= edge;
  return value >= edge * (previous ? .95 : 1.05);
}

// The animation and kit use two additional rungs between LOD1 and LOD0.
// Enter at the original CSS px/m including at the default 40 px/m. Hold
// the finer band another 3–5 px on the way down. Step across any number
// of bands immediately on a camera cut or save restore.
export function tacticalBand(px, previous) {
  if (px >= (previous >= 60 ? 55 : 60)) return 64;
  if (px >= (previous >= 50 ? 46 : 50)) return 50;
  if (px >= (previous >= 40 ? 37 : 40)) return 40;
  if (px >= (previous >= 28 ? 25 : 28)) return 36;
  return 18;
}

// In a single rifle flight the whole starting squad can cross 104 px/m
// together, leave the frame and come back. Keep existing portraits attached,
// admit the subject at the usual threshold, and use native LOD0 for anyone
// else passing the lens. The ordinary shoulder view has no focus marker.
export function flightBand(next, previous, focus, id) {
  if (focus == null) return next;
  if (previous === 160) return previous;
  return next === 160 && focus !== id ? 64 : next;
}

// The Paris crowd uses a reference height of 960 for the tactical view.
// Carry that convention through perspective, measuring depth at the chest
// of each pedestrian. Using distance to the lens includes lateral offset
// and changes the level as someone walks across a street at constant depth.
export function crowdLod(camera, position, previous) {
  if (!camera) return 'LOD1';
  let scale = 480 * camera.projectionMatrix.elements[5];
  if (camera.isPerspectiveCamera) {
    const e = camera.matrixWorldInverse.elements;
    const depth = -(e[2]*position.x + e[6]*(position.y+1) + e[10]*position.z + e[14]);
    if (depth < -1) return 'LOD2';
    scale /= Math.max(.25,depth);
  }
  if (nearer(scale, 45, previous && previous === 'LOD0')) return 'LOD0';
  return nearer(scale, 22, previous && previous !== 'LOD2') ? 'LOD1' : 'LOD2';
}

// A placement or recovery glances down and back in less than a second.
// Keep the already fitted neighbours near the edge of the resting view.
// Only the exit radius changes. The depth bands and portrait budget hold.
export function portraitRadius(previous, placing, passing) {
  return previous === 160 && placing && !passing ? 4 : 1.3;
}
