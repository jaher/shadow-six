/** Visual clearance against the original Paris parking bays. Keep both
 * placement lists intact. Collision ownership and stamping order matter. */
export function parkingClearance(placements, dimensions) {
  const bays = [], posts = [], stones = [];
  for (const [id, x, z, angle, , deck] of placements) {
    if (!dimensions[id] || deck != null) continue;
    const [length, width] = dimensions[id];
    bays.push({ x, z, c: Math.cos(angle), s: Math.sin(angle), l: length / 2, w: width / 2 });
  }
  // SAT, with the vehicle and the stone tested on both pairs of axes.
  function landing(x, z, length, rotation) {
    const u = Math.cos(rotation), v = -Math.sin(rotation);
    const a = length / 2 + .03, b = .27;
    return bays.some(({ x: cx, z: cz, c, s, l, w }) => {
      const dx = cx - x, dz = cz - z;
      const along = Math.abs(u * c + v * s), across = Math.abs(v * c - u * s);
      return Math.abs(dx * u + dz * v) < a + along * l + across * w
          && Math.abs(dx * v - dz * u) < b + across * l + along * w
          && Math.abs(dx * c + dz * s) < l + along * a + across * b
          && Math.abs(dx * s - dz * c) < w + across * a + along * b;
    });
  }
  function occupied(x, z, gap = 0) {
    return bays.some(({ x: cx, z: cz, c, s, l, w }) => {
      const dx = cx - x, dz = cz - z;
      return Math.abs(dx * c + dz * s) < l + gap && Math.abs(dx * s - dz * c) < w + gap;
    });
  }
  function spaceForSeat({ x, z, ry }) {
    const u = Math.cos(ry), v = -Math.sin(ry);
    if (![-.79, -.4, 0, .4, .79].some(t => occupied(x + u * t, z + v * t, .32))) return true;
    // Rounded stops stay within the same 72 cm radius. A seat entirely
    // contained in the vehicle footprint needs no additional dressing.
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4 - ry;
      const px = x + Math.cos(angle) * .59, pz = z + Math.sin(angle) * .59;
      if (occupied(px, pz, .106)) continue;
      if (!posts.some(p => Math.hypot(px - p.x, pz - p.z) < .56)) posts.push({ x: px, z: pz });
    }
    return false;
  }
  return { occupied, landing, spaceForSeat, posts, stones };
}
