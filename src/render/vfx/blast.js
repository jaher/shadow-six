// The transient gas around the existing ejecta, sparks, ground wave and persistent fires.
// One expanding volume in the sorted pool per detonation. Motion is integrated by the
// same drag law as the fragments. The gas cools in place rather than changing sprites.
import { Color, Vector3 } from 'three';
import { MODE } from './pool.js';
import { SURFACE, sparks } from './effects.js';

// Final diameter in metres, seconds to burn through, seconds to disperse, entrained dust.
const CLOUDS = {
  explosion_small: [8.6, 0.29, 4.1, 0.55],
  explosion_large: [16, 0.57, 6, 0.31],
  barrel_explosion: [11, 0.67, 5.6, 0.05],
  fuel_tank_blast: [18, 0.87, 6.4, 0.04],
  tanker_explosion: [17, 0.83, 6.2, 0.04],
  grenade: [5.5, 0.16, 2.8, 0.72],
};
const ENGINE = [11.3, 0.65, 5.6, 0.08];
const MINE = [7.4, 0.15, 3.1, 0.86];
const STEEL = [[0.035, 0.026, 0.019], [0.091, 0.082, 0.073], [0.25, 0.29, 0.32]];

// Fragments clearing the original soil/glass spray. Use the normal instanced
// debris pool, including its bounce, ground test, smoke trails and budget.
function shrapnel(vfx, pos, diameter, seed, metal, clod) {
  const rng = vfx.rand(Math.floor(seed * 65536));
  const n = vfx.n(Math.round(diameter * 1.45));
  const speed = Math.sqrt(diameter);
  for (let i = 0; i < n; i++) {
    const a = (i + rng()) * 2 * Math.PI / n;
    const r = (1.3 + 2.7 * rng()) * speed;
    const sheet = metal && i % 4 !== 0;
    const c = sheet ? STEEL[i % STEEL.length] : clod;
    const size = (0.022 + 0.048 * rng()) * speed;
    const it = vfx.debris.add({
      pos, vel: new Vector3(r * Math.cos(a), (1.6 + 2.4 * rng()) * speed, r * Math.sin(a)),
      spin: new Vector3(28 * rng() - 14, 26 * rng() - 13, 36 * rng() - 18), size,
      color: new Color(...c).multiplyScalar(0.65 + 0.48 * rng()),
      trail: i % 7 === 1, burnTime: sheet && i % 7 === 1 ? 1.3 : 0,
    });
    if (it && sheet) it.sheet = new Vector3(1 + rng(), 0.18, 0.42 + 0.52 * rng());
  }
  if (metal) sparks(vfx, pos, rng, Math.round(diameter * 2.9), {
    vmin: speed * 1.8, vmax: speed * 4.8, lmin: 1.4, lmax: 2.7,
    tmin: 1700, tmax: 2380, size: 0.026, stretch: 0.017, cool: 2.3,
  });
}

export function addBlastCloud(vfx, kind, pos, o) {
  const recipe = CLOUDS[kind];
  if (!recipe) return;
  const [diameter, burn, life, dust] = o.hull ? ENGINE : o.mine ? MINE : recipe;
  const s = Math.max(0.25, (o.scale ?? 1) * (o.chainFrom ? 0.82 : 1));
  const d = diameter * s, heat = burn * Math.sqrt(s);
  const { dust: material, clod } = (o.masonry ? SURFACE.stone : SURFACE[o.surface]) || SURFACE.dirt;
  const soot = [0.135, 0.127, 0.119].map((c, i) => c + (material[i] - c) * dust);
  const seed = (pos.x * 0.37 + pos.z * 0.69 + vfx.time * 0.79) % 1;
  const y = pos.y + d * 0.065;
  const origin = pos.clone().setY(y);
  const metal = o.hull || (kind === 'grenade' && !o.mine) || kind === 'barrel_explosion';
  vfx.at(0.05, () => shrapnel(vfx, origin, d, seed, metal, clod));
  vfx.emit({
    mode: MODE.BURST, x: pos.x, y, z: pos.z, vy: 1.64 * Math.sqrt(d), drag: 2.35, buoy: 2.65,
    s0: d * 0.10, s1: d, life: life * Math.sqrt(s), wind: 0.7, seed, temp: heat,
    r: soot[0], g: soot[1], b: soot[2], op: 1, fin: 0.025, shape: dust,
  });

  // The initial white detonation already has a light. This is its expanding, cooling
  // afterglow. It competes in the existing light pool, including for nearby smoke.
  const color = new Color();
  vfx.light({ pos: pos.clone().setY(y + 0.08 * d), color, radius: 0.86 * d, dur: heat * 1.6,
    fn(age) {
      const t = age / heat;
      color.setRGB(1, 0.45 * Math.exp(-t * 2.7), 0.13 * Math.exp(-t * 6));
      return d * d * 0.84 * Math.min(1, age * 15) * Math.exp(-t * 3.2);
    } });
}
