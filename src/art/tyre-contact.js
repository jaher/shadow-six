/**
 * Fit static wheels to the triangles drawn by the pavement renderer. The
 * spline used for game logic has no gutters, kerb bevels or shell holes.
 * Sample the tread itself so the tyre rests ON a step under its shoulder.
 * Index the small set of contact points, then scan the pavement once.
 */
export function seatTyres(pavement, park, cars, stones = []) {
  const cells = new Map();
  // Coping stones above the quay extend beyond the splined pavement.
  const quay = stones.map(({ rotation, geometry, position }) => ({
    c: Math.cos(rotation.y), s: Math.sin(rotation.y), x: position.x, z: position.z,
    w: geometry.parameters.width / 2, d: geometry.parameters.depth / 2,
    h: position.y + geometry.parameters.height / 2,
  }));
  for (const { holder, wheels, car } of cars) {
    const c = Math.cos(holder.rotation.y), s = Math.sin(holder.rotation.y);
    const r = car.userData.radius * holder.scale.x;
    for (const wheel of wheels) {
      wheel.h = .016; // top of the city ground overlay
      for (let j = -8; j <= 8; j++) for (let i = -1; i <= 1; i++) {
        const u = wheel.x + i * r * .17, dz = j * r * .105;
        const x = holder.position.x + c * u + s * (wheel.z + dz);
        const z = holder.position.z - s * u + c * (wheel.z + dz);
        const rise = r - Math.sqrt((i ? .9875 : 1) ** 2 * r * r - dz * dz);
        if (park) wheel.h = Math.max(wheel.h, park(x, z, true) - rise);
        for (const q of quay) {
          const dx = x - q.x, dz2 = z - q.z;
          if (Math.abs(dx * q.c - dz2 * q.s) < q.w && Math.abs(dx * q.s + dz2 * q.c) < q.d) {
            wheel.h = Math.max(wheel.h, q.h - rise);
          }
        }
        const key = Math.floor(x) + 1024 * Math.floor(z);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push({ x, z, wheel, rise });
      }
    }
  }
  // Hard ribbons and the mitred kerb profiles are built in world metres.
  for (const mesh of pavement.children) {
    if (!mesh.userData.pavement || !mesh.geometry?.index) continue;
    const { position: p, aPave: edge } = mesh.geometry.attributes;
    const idx = mesh.geometry.index.array;
    for (let n = 0; n < idx.length; n += 3) {
      const a = idx[n], b = idx[n + 1], d = idx[n + 2];
      const x0 = p.getX(a), z0 = p.getZ(a), x1 = p.getX(b), z1 = p.getZ(b), x2 = p.getX(d), z2 = p.getZ(d);
      const det = (x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0);
      if (Math.abs(det) < 1e-8) continue;
      const left = Math.floor(Math.min(x0, x1, x2)), right = Math.floor(Math.max(x0, x1, x2));
      const back = Math.floor(Math.min(z0, z1, z2)), front = Math.floor(Math.max(z0, z1, z2));
      for (let i = left; i <= right; ++i) for (let j = back; j <= front; ++j) {
        const list = cells.get(i + 1024 * j);
        if (!list) continue;
        for (const { x, z, wheel, rise } of list) {
          const u = ((x - x0) * (z2 - z0) - (z - z0) * (x2 - x0)) / det;
          const v = ((z - z0) * (x1 - x0) - (x - x0) * (z1 - z0)) / det;
          const w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          if (edge && edge.getZ(a) * w + edge.getZ(b) * u + edge.getZ(d) * v < 0) continue;
          wheel.h = Math.max(wheel.h, p.getY(a) * w + p.getY(b) * u + p.getY(d) * v - rise);
        }
      }
    }
  }
}
