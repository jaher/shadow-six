/** River access in Paris. The surface grid is at zero on *both* banks and
 * on the water. Only the view descends to the low water mark. Give the
 * Marine explicit routes across that discontinuity, keeping the channel
 * open to boats and the bridge decks open to pedestrians. */
import { QUAY_CHAINS, quayBlocks, quayOffset } from '../../art/m15-quays.js';
import { SEINE_LEVEL, seineFace, seineFlight } from '../../art/m15-seine.js';
import { T } from '../../world/grid.js';

// Shift a handful of irons along the same straight run. Their old
// landings led into book stalls (149/162), the Louvre kiosk (188),
// moored craft (201/344/409) and the island bench and stall (565/578).
const MOVED = new Map([[149,151], [162,161], [188,187], [201,204], [344,346], [409,410], [565,566], [578,575]]);
const NEW_BAYS = new Set(MOVED.values());

function sealBanks(grid) {
  const cells = [];
  // Visit only the strip around the four polylines. Resolve mitres against
  // the nearer segment once, even where two of these rectangles overlap.
  const seen = new Set(), c = grid.cell;
  for (const { pts } of QUAY_CHAINS) {
    for (let i = 1; i < pts.length; i++) {
      const [x, z] = pts[i - 1], dx = pts[i][0] - x, dz = pts[i][1] - z;
      const steps = Math.ceil(Math.hypot(dx, dz) / 2);
      for (let j = 0; j < steps; j++) {
        const t = (j + .5) / steps, xx = x + t * dx, zz = z + t * dz;
        for (let a = Math.max(0, Math.floor((xx - 4) / c)); a < Math.min(grid.cols, (xx + 4) / c); a++) {
          for (let b = Math.max(0, Math.floor((zz - 4) / c)); b < Math.min(grid.rows, (zz + 4) / c); b++) {
            const k = grid.idx(a, b);
            if (grid.bridge[k] || seen.has(k)) continue;
            seen.add(k);
            const X = (a + .5) * c, Z = (b + .5) * c;
            const q = quayOffset(X, Z);
            if (!q || q.s < -.46) continue;
            // In places the old Left Bank road extends out into the
            // channel. It has no floor on the water side of the wall.
            const wet = grid.terrain[k] === T.WATER || grid.terrain[k] === T.SHALLOW;
            if (wet && (q.s > seineFace(X, Z) + .22 || q.d > 2.4)) continue;
            // The Concorde treads end short of the adjacent wall face.
            // Keep the full width open out into the channel.
            const f = seineFlight(X, Z, 1.5);
            if (f && Math.abs((X - f.x) * f.ux + (Z - f.z) * f.uz) < f.width / 2 - .2) continue;
            cells.push(k);
          }
        }
      }
    }
  }
  grid.navStamp('vis:seine-quay', cells);
}

export function installSeineAccess(grid, parking) {
  sealBanks(grid);
  const fittings = new Map();
  let station = 0;
  for (const { pts, side } of QUAY_CHAINS) {
    for (const { mx: X, mz: Z, sg, par } of quayBlocks(pts, parking)) {
      const id = station++;
      if (!par || MOVED.has(id) || (id % 13 !== 6 && !NEW_BAYS.has(id))) continue;
      const nx = -side * sg.ez, nz = side * sg.ex;
      const at = d => ({ x: X + nx * d, z: Z + nz * d, y: 0 });
      const face = seineFace(X, Z), base = .76;
      const a = at(face + base), b = at(-.94);
      if (!grid.walkableAt(a.x, a.z, { dive: true }) || !grid.walkableAt(b.x, b.z)) continue;
      const link = grid.addLink('ladder', a, b, { roles: ['diver'], cost: 10, climbTime: 8.4 });
      link.quay = {
        station: id, base, foot: SEINE_LEVEL - 1.23, surface: SEINE_LEVEL - .08, deck: .042, standOff: .21, radius: .018,
        halfWidth: .32, pitch: .26, first: .23, above: 1.05,
      };
      fittings.set(id, link);
    }
  }
  grid.quayLadders = fittings;
}
