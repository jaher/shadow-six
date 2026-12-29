/** Level the visible snow under the ballast. The ungraded heights stay
 * in the terrain's gameplay lattice for movement, sight and saved games. */
import { CatmullRomCurve3, Vector3 } from 'three';
import { dataKey } from '../../engine/asset-cache.js';
import { T } from '../../world/grid.js';

/** One byte of coverage per terrain vertex. A value of 255 brings the
 * snow to the ballast toe at y = 0. Apply only when writing mesh positions. */
export function winterTrackBed(mission, grid, sx, sz, wetAt) {
  if (mission?.theater !== 'snow') return null;
  const tracks = mission.structures?.filter((s) => s.type === 'rail_track' && !s.flatBed &&
    s.y == null && !s.deck && !s.elev && s.visual !== false && !s.placementDropped);
  if (!tracks?.length) return null;
  const dx = grid.width / sx, dz = grid.depth / sz, stride = sx + 1;
  const weight = new Uint8Array(stride * (sz + 1));
  for (const track of tracks) {
    // Include each triangle touching a toe, even on a diagonal. Blend
    // back to the surrounding drifts over the next two metres.
    const half = Math.max(2.6, (track.width ?? 2.4) + 0.6) / 2;
    const inner = half + Math.hypot(dx, dz), outer = inner + 2;
    for (const run of track.visualRuns ?? track.segments ?? [track.points]) {
      // Same centripetal spline as buildRailTrack. The elliptical ends
      // include its short tangent extensions and taper into the verges.
      const points = [];
      for (const p of run ?? []) {
        const v = new Vector3(p.x ?? p[0], 0, p.z ?? p[1]);
        if (!points.length || v.distanceTo(points.at(-1)) > 1e-6) points.push(v);
      }
      if (points.length < 2) continue;
      const curve = new CatmullRomCurve3(points, false, 'centripetal');
      const line = curve.getSpacedPoints(Math.max(16, Math.ceil(curve.getLength() / 0.65)));
      for (let i = 1; i < line.length; i++) {
        const { x, z } = line[i - 1], { x: u, z: v } = line[i];
        const tx = u - x, tz = v - z, len2 = tx * tx + tz * tz;
        if (len2 < 1e-12) continue;
        // A track crossing a map edge continues into the apron. Carry
        // its full width through the boundary, including oblique exits.
        const edge = (a,b) => a === 0 || b === 0 || a === grid.width || b === grid.depth;
        const first = i === 1 && edge(x,z), last = i === line.length-1 && edge(u,v);
        const pad = first || last ? 2.4 / Math.sqrt(len2) : 0;
        const reach = i === 1 || i === line.length - 1 ? outer * 1.25 + (pad ? 2.4 : 0) : outer;
        const a = Math.max(0, Math.ceil((Math.min(x, u) - reach) / dx));
        const b = Math.min(sx, Math.floor((Math.max(x, u) + reach) / dx));
        const c = Math.max(0, Math.ceil((Math.min(z, v) - reach) / dz));
        const d = Math.min(sz, Math.floor((Math.max(z, v) + reach) / dz));
        for (let j = c; j <= d; j++) for (let k = a; k <= b; k++) {
          const p = j * stride + k;
          if (weight[p] === 255) continue;
          const rx = k * dx - x, rz = j * dz - z;
          const along = (rx * tx + rz * tz) / len2;
          let end = along - Math.max(0, Math.min(1, along));
          if (end < 0 && i === 1) end = Math.min(0, end + (first ? pad : 0)) / 1.25;
          if (end > 0 && i === line.length-1) end = Math.max(0, end - (last ? pad : 0)) / 1.25;
          const r2 = (rx * tz - rz * tx) ** 2 / len2 + end * end * len2;
          if (r2 >= outer * outer) continue;
          // Union of overlapping runs. A junction must not leave a ridge.
          const s = Math.min(1, (outer - Math.sqrt(r2)) / (outer - inner));
          weight[p] = Math.max(weight[p], Math.round(255 * s * s * (3 - 2 * s)));
        }
      }
    }
  }
  // Keep the authored shore carve (including the slipway), bridges
  // and raised landings intact. The signature includes these cutouts.
  for (let p = 0; p < weight.length; p++) if (weight[p]) {
    const x = (p % stride) * dx, z = Math.floor(p / stride) * dz;
    const i = Math.min(grid.cols - 1, Math.floor(x / grid.cell));
    const j = Math.min(grid.rows - 1, Math.floor(z / grid.cell));
    const k = j * grid.cols + i, code = grid.terrain[k];
    if (grid.bridge?.[k] || grid.elev?.[k] || code === T.WATER || code === T.SHALLOW || wetAt(x, z) > -0.4) weight[p] = 0;
  }
  return { weight, key: dataKey((h) => h.words(weight)), drawY: (p, y) => y * (1 - weight[p] / 255) };
}

/** Sample the visible lattice at the same resolution as the terrain.
 * Read positions directly so the cached simulation lattice is never
 * copied or changed. Clamp at the actual edge vertex for the apron. */
export function trackSurface(position, grid, sx, sz, original) {
  const { width, depth } = grid;
  return (x, z, delta = false) => {
    const fx = Math.min(sx, Math.max(0, x / width * sx)), fz = Math.min(sz, Math.max(0, z / depth * sz));
    const i = Math.min(sx - 1, Math.floor(fx)), j = Math.min(sz - 1, Math.floor(fz));
    const u = fx - i, v = fz - j, k = i + j * (sx + 1);
    const a = position.getY(k), b = position.getY(k + 1), c = position.getY(k + sx + 1), d = position.getY(k + sx + 2);
    const y = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    if (!delta) return y;
    const A = original[k], B = original[k+1], C = original[k+sx+1], D = original[k+sx+2];
    if (a === A && b === B && c === C && d === D) return 0;
    return y - ((A*(1-u)+B*u)*(1-v) + (C*(1-u)+D*u)*v);
  };
}

/** The apron has 1 m cells near the map and 2 m cells beyond 24 m.
 * Match the map's quarter-metre vertices at a rail exit. Apply the
 * final grade after the apron's seam blend, which otherwise carries
 * an ungraded hillside sideways across a diagonal track. */
export function trackApron(game, trackY, field, lines, shore, step) {
  if (!trackY || !shore || !lines?.some(l => l.rail)) return game;
  const { W, D } = field;
  const exits = lines.filter(l => l.rail).map(({points: [[ax,az],[bx,bz]]}) => {
    const len = Math.hypot(bx-ax, bz-az);
    return { ax, az, tx: (bx-ax)/len, tz: (bz-az)/len };
  });
  const ease = t => {
    t = Math.max(0, Math.min(1, t));
    return t*t*(3-2*t);
  };
  const heightAt = (x,z) => {
    const y = game.heightAt(x,z);
    const d = Math.max(-x, -z, x-W, z-D, 0);
    if (!d) return exits.some(({ax,az}) => (x-ax)**2+(z-az)**2 < 7**2) ? trackY(x,z) : y;
    let distance = Infinity;
    for (const {ax,az,tx,tz} of exits) {
      const dx = x-ax, dz = z-az;
      if (dx*tx+dz*tz > -5) distance = Math.min(distance, Math.abs(dx*tz-dz*tx));
    }
    const radius = 1.5 + Math.SQRT2 * step * (0.25 + 0.75*ease(d/step) + ease((d-20)/4));
    if (distance >= radius+2) return y;
    const dry = ease((-shore.wetAt(x,z)-1.9)/0.75);
    return y * (1-dry*ease((radius+2-distance)/2));
  };
  const fineAt = (x0,z0,x1,z1) => {
    if (game.fineAt(x0,z0,x1,z1)) return true;
    const x = (x0+x1)/2, z = (z0+z1)/2;
    return Math.min(Math.abs(x),Math.abs(z),Math.abs(W-x),Math.abs(D-z)) < 1.1*step &&
      exits.some(({ax,az}) => (x-ax)**2+(z-az)**2 < 7**2);
  };
  return { ...game, heightAt, fineAt, get range() { return game.range; } };
}
