// The suspension runs once per simulation step. A turn of the hull
// in the Marine's hands belongs to a single draw. A second draw (slow
// motion, pause, or a fast screen) must start from the same waterline.
const supports = new WeakMap();

export function beginRaftPose(body) {
  let rest = supports.get(body);
  if (!rest) {
    rest = { p: body.position.clone(), r: body.rotation.clone(), active: false };
    supports.set(body, rest);
  } else if (rest.active) {
    body.position.copy(rest.p);
    body.rotation.copy(rest.r);
  } else {
    rest.p.copy(body.position);
    rest.r.copy(body.rotation);
  }
  rest.active = true;
}

// Return the unladen boat to the suspension, cancellation or boarding.
// Keep the snapshot on the body for reuse at the next step.
export function restoreRaftPose(body) {
  const rest = supports.get(body);
  if (!rest?.active) return;
  body.position.copy(rest.p);
  body.rotation.copy(rest.r);
  rest.active = false;
}
