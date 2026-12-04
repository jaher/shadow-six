/**
 * Ambient life director (PROGRESS step 4f), one per mission, created by map-builder once the water is built:
 * fish schools under the surface (src/world/fish-sim.js + src/art/fish-model.js) and birds — gulls over harbours,
 * coasts and fjords, crows in the fields, ducks on ponds and quiet rivers (src/world/bird-sim.js +
 * src/art/bird-model.js). Runs per displayed frame on the interpolated SIM time (frozen while paused), no gameplay
 * effect, nothing saved.
 *
 * Wiring: divers / swimmers / waders / boats in the water are continuous fish threats; splashes (WakeTracker),
 * dives, grenades bouncing into the water and missed shots are fright impulses; explosions in the water stun a few
 * fish (belly-up, floating, then recover); gunshots and loud noises flush the birds; people and vehicles walking up
 * make sitting birds nervous; duck take-offs / landings splash and paddling ducks leave faint ripples. Everything
 * reads the mission WindField (flight through the air mass, settling into the wind, surface drift).
 * @module render/ambient-life
 */
import * as THREE from 'three';
import { T } from '../world/grid.js';
import { FishSim, fishPlan, FISH_SPECIES } from '../world/fish-sim.js';
import { BirdSim, birdPlan } from '../world/bird-sim.js';
import { createFishMesh, writeFish, createFishShadows, writeFishShadows } from '../art/fish-model.js';
import { createBirdMesh, writeBirds } from '../art/bird-model.js';
import { createDuckWakes } from '../art/duck-wake.js';

/** Water bodies of the map as sim inputs: open-water sample spots (every other cell) + area, per water body. */
export function lifeBodies(grid, water) {
  const bodies = (water?.bodies || []).map((b) => ({ type: b.o?.type, preset: b.o?.preset, frozen: !!b.o?.frozen, raised: !!b.o?.raised,
    velocity: Math.hypot(...(b.o?.flow?.dir || [0, 0])) * (b.o?.flow?.speed || 0), spots: [], area: 0, ref: b }));
  if (!grid?.terrain || !bodies.length) return bodies;
  const idx = new Map(bodies.map((b, i) => [b.ref, i])), c = grid.cell;
  for (let j = 0; j < grid.rows; j++) for (let i = 0; i < grid.cols; i++) {
    const t = grid.terrain[j * grid.cols + i];
    if (t !== T.WATER && t !== T.SHALLOW) continue;
    const x = (i + 0.5) * c, z = (j + 0.5) * c, s = water.sample(x, z);
    const k = s ? idx.get(s.body) : undefined;
    if (k == null) continue;
    bodies[k].area += c * c;
    if (!(i & 1) && !(j & 1) && s.depth > 0.35 && !s.ice) bodies[k].spots.push([x, z]);
  }
  return bodies;
}

/** Open land for crows: snow / grass / ground / mud cells with no obstacle nearby, away from the water (2 m grid). */
export function lifeFields(grid) {
  const out = [];
  if (!grid?.terrain) return out;
  const st = Math.max(1, Math.round(2 / grid.cell)), ok = (i, j) => {
    if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) return false;
    const k = j * grid.cols + i, t = grid.terrain[k];
    return (t === T.SNOW || t === T.GRASS || t === T.GROUND || t === T.MUD) && !(grid.block?.[k] > 0);
  };
  for (let j = st; j < grid.rows - st; j += st) for (let i = st; i < grid.cols - st; i += st) {
    if (ok(i, j) && ok(i - 3 * st, j) && ok(i + 3 * st, j) && ok(i, j - 3 * st) && ok(i, j + 3 * st)) out.push([(i + 0.5) * grid.cell, (j + 0.5) * grid.cell]);
  }
  return out;
}

/** Gull perches along the piers / jetties of the mission (deck edges and the pier head), y from the deck. */
export function lifePerches(mission, groundY) {
  const out = [];
  for (const s of mission?.structures || []) {
    if (s.type !== 'pier' && s.type !== 'jetty') continue;
    const L = s.w ?? 7, D = s.d ?? 2.5, ca = Math.cos(s.rot || 0), sa = Math.sin(s.rot || 0);
    for (const a of [-0.35, -0.1, 0.15, 0.42]) for (const sd of [-1, 1]) {
      const along = a * L, side = sd * D * 0.38;
      const x = s.x + ca * along - sa * side, z = s.z + sa * along + ca * side;
      let y = typeof groundY === 'function' ? groundY(x, z) : 0;
      if (!(y > 0.15)) y = 0.55;
      out.push({ x, y, z, bird: null });
    }
  }
  return out;
}

const QUALITY = { low: 'low', medium: 'medium', high: 'high', ultra: 'ultra' };
/** Fish threat radii (m) by what is in the water. */
export const FISH_THREAT = { dive: 4.5, swim: 3.5, wade: 2.5, boat: 6 };

/** Bird print size (m, width × length, toes to hind toe). */
const BIRD_PRINT = { crow: [0.045, 0.06], gull: [0.055, 0.06] };

/**
 * @param {import('../world/world.js').World} world (world.water = the water handle, world.wind, world.grid)
 * @param {object} [renderer] engine Renderer (presetName, scene) — null → sims only (tests)
 * @param {{scene?:THREE.Object3D, seed?:number, quality?:string}} [o]
 */
/** The ambient life made for `world` (visual only), once its first frame has built it: undefined before. */
const LIVES = new WeakMap();
export function ambientLifeOf(world) { return LIVES.get(world); }

export function createAmbientLife(world, renderer = null, o = {}) {
  const water = world.water || null, mission = world.mission || {};
  const theater = mission.theater || 'temperate', quality = o.quality || QUALITY[renderer?.presetName] || 'high';
  const seed = ((mission.seed ?? 4242) >>> 0) % 100003 + 3;
  const gY = (x, z) => (typeof world.groundY === 'function' ? world.groundY(x, z) : 0) ?? 0;
  // optional mission override `ambient: {fish?: false, birds?: false, habitat?, density?}` (e.g. M13 harbour → 'sea')
  const A = mission.ambient || {};
  const bodies = water ? lifeBodies(world.grid, water).map((b) => (A.habitat ? { ...b, habitat: A.habitat } : b)) : [];
  const plan = A.fish === false ? [] : fishPlan(bodies, theater, seed, quality, A.density);
  const fish = water && plan.length ? new FishSim(plan, water, seed + 1) : null;
  const night = (mission.lighting?.sunElevDeg ?? 30) < 0 || theater === 'night';
  const W = world.wind, wv = { x: 0, z: 0, speed: 0, gust: 0, turb: 0 };
  const env = {
    wind: (x, z, out) => { if (W?.sample) { W.sample(x, z, W.t, wv); out[0] = wv.x; out[1] = wv.z; } else { out[0] = out[1] = 0; } },
    water: (x, z) => (water ? water.sample(x, z) : null),
    ground: gY,
    // obstacles a crow must not walk into: blocked cells (walls, palisades, rocks) and standing visuals
    blocked: (x, z) => { const G = world.grid; return !!G?.block && (G.blockAt(x, z) > 0 || !!G.solidAt?.(x, z)); },
    fields: lifeFields(world.grid),
    // the playable map (birds that sit on the water keep inside it, off the apron beyond the edge)
    bounds: world.grid?.cols ? [0, 0, world.grid.cols * world.grid.cell, world.grid.rows * world.grid.cell] : null,
    perches: lifePerches(mission, gY),
    splash: (x, z, s) => water?.wakes?.splash?.(x, z, s),
    ripple: (x, z, s) => water?.disturb?.(x, z, s, 0.35, 0.02),
    disturb: (x, z, s, r, foam) => water?.disturb?.(x, z, s, r, foam),
    flush: (b) => world.events?.emit?.('ambient:flush', { x: b.x, z: b.z, species: b.sp, kind: b.kind }),
    call: (b) => world.events?.emit?.('ambient:call', { x: b.x, z: b.z, species: b.sp, hen: !!b.hen }),
    // a crow / gull walking on snow, sand or mud leaves its small three-toed prints (visual only, art/terrain/trails.js)
    // (`ambient.roost`: a night mission's gulls sit out the dark hours — bird-sim.js `roost`; the mission's art lifts it
    // at its dawn: ambientLifeOf(world).birds.roost = false)
    roost: !!A.roost,
    // (where everyone stands as the birds are made: roosting gulls are sat down out of their reach — bird-sim.js)
    startThreats: A.roost ? (world.entities || []).filter((e) => e != null && e.x != null && e.kind !== 'projectile' && e.kind !== 'item'
      && e.alive !== false && !e.removed && (e.kind === 'vehicle' || (e.state !== 'inVehicle' && e.state !== 'carried'))).map((e) => ({ x: e.x, z: e.z, moving: false })) : null,
    footfall: (x, z, yaw, sp, side) => {
      const T = world.terrain, [w, l] = BIRD_PRINT[sp] || BIRD_PRINT.crow;
      if (T?.terrain && T.stampTrail) T.stampTrail('paw', x, z, yaw, { foot: 'bird', side, width: w, length: l, depth: 0.45, record: false, id: null });
    },
  };
  const birds = new BirdSim(A.birds === false ? [] : birdPlan({ theater, night, bodies, fields: env.fields, perches: env.perches }, seed + 2, quality), env, seed + 3);
  const stats = { fish: fish?.fish.length || 0, birds: birds.birds.length, drawnFish: 0, drawnBirds: 0, rings: 0, ms: 0, schools: fish?.schools.length || 0 };
  // meshes: one InstancedMesh per species present
  const scene = o.scene || renderer?.scene || world.scene || null, meshes = [], fishH = [], birdH = [];
  const ducks = birds.birds.filter((b) => b.kind === 'duck');
  let shadowH = null, wakes = null;
  // clear-sky share of the bed light (soft, centred fish shadows under an overcast sky)
  const direct = /overcast|fog|storm/.test(String(mission.lighting?.hdri || '')) ? 0.15 : Math.min(1, Math.max(0.2, ((mission.lighting?.sunElevDeg ?? 35) - 2) / 25));
  if (scene && renderer) {
    const root = new THREE.Group(); root.name = 'ambientLife'; root.userData.waterIgnore = true; root.userData.dynamic = true;
    const count = (arr) => arr.reduce((m, a) => m.set(a.sp, (m.get(a.sp) || 0) + 1), new Map());
    const shadows = false; // fish: no shadow-map casting (the map ignores refraction: underwater sun is far steeper, shadows soft)
    // small shoal fish get a lighter body (7 × 6 rings: at 3–5 px long nobody sees more); the mirror flanks get the
    // environment at 0.65 so a turning shoal flashes silver at game zoom
    for (const [sp, n] of count(fish?.fish || [])) {
      const small = FISH_SPECIES[sp]?.small, h = createFishMesh(sp, n, { shadows, envMap: scene.environment || null, envIntensity: o.fishEnv ?? 0.65, segs: small ? 7 : 12, ring: small ? 6 : 8 });
      h.list = fish.fish.filter((f) => f.sp === sp); fishH.push(h); root.add(h.mesh);
    }
    if (fish?.fish.length) { shadowH = createFishShadows(fish.fish.length); root.add(shadowH.mesh); }
    for (const [sp, n] of count(birds.birds)) { const h = createBirdMesh(sp, n, { shadows: quality !== 'low' }); h.list = birds.birds.filter((b) => b.sp === sp); birdH.push(h); root.add(h.mesh); }
    if (ducks.length) { // V wakes behind the swimming ducks (late FX layer, over the water)
      wakes = createDuckWakes(ducks.length);
      const sky = water?.system?.shared?.skyIrr?.value;
      wakes.setLight(sky ? [sky.x, sky.y, sky.z] : [0.8, 0.85, 0.9], night ? 0.25 : 1);
      root.add(wakes.mesh);
    }
    scene.add(root); meshes.push(root);
  }
  // ---- events → fright / stun / flush
  const wet = (x, z) => !!(water && water.sample(x, z));
  const offs = [], on = (ev, fn) => { const off = world.listen?.(ev, fn); if (typeof off === 'function') offs.push(off); };
  on('explosion', (e) => {
    if (fish && wet(e.x, e.z)) fish.impulse(e.x, e.z, Math.max(6, (e.radius || 3) * 2), 1, { blast: true, stun: 2 + ((e.x * 7 + e.z * 13) & 1) + ((e.radius || 3) > 4 ? 1 : 0) });
    else if (fish) fish.impulse(e.x, e.z, Math.max(5, (e.radius || 3) * 1.5), 0.8);
    birds.noise(e.x, e.z, 90);
  });
  on('shot', (e) => {
    if (e.weapon === 'knife' || e.weapon === 'injection') return;
    const f = e.from || e.shooter; if (f) birds.noise(f.x, f.z, 55);
    const t = e.to; if (fish && t && !e.hit && wet(t.x, t.z)) fish.impulse(t.x, t.z, 2.5, 0.9);
  });
  on('noise', (n) => { if ((n.radius || 0) >= 10 && n.kind !== 'footsteps') birds.noise(n.x, n.z, Math.min(70, n.radius * 1.3)); });
  on('projectile:bounce', (e) => { if (fish && wet(e.x, e.z)) fish.impulse(e.x, e.z, 3.5, 1); });
  // a dam breached (M3): the burst stuns a few fish by the breach and scatters the rest; the reservoir then drains
  on('structure:destroyed', (e) => {
    if (!fish || !water?.drains?.some((d) => d.id === e?.id)) return;
    const S = world.byId?.(e.id) || e; if (S?.x == null) return;
    fish.impulse(S.x, S.z, 16, 1, { blast: true, stun: 3 });
  });
  on('unit:water', (e) => { const u = e.unit; if (fish && u && (e.what === 'dive' || e.what === 'surface')) fish.impulse(u.x, u.z, 4, 1); });
  const wk = water?.wakes, prevSplash = wk?.onSplash;
  if (wk) wk.onSplash = (x, z, s) => { prevSplash?.(x, z, s); fish?.impulse(x, z, 2 + 2.5 * s, 1); };
  const last = new WeakMap(), drift = (x, z) => { const w = [0, 0]; env.wind(x, z, w); return [w[0] * 0.03, w[1] * 0.03]; };
  const ftPool = [], btPool = []; // threat records, refilled each frame (threats()): the sims read them only in the step that follows
  let lastT = null;
  const api = { fish, birds, stats, meshes, fishH, birdH, env, get wakes() { return wakes; }, frame: (dt, camera) => frame(camera), dispose };
  LIVES.set(world, api); // (a mission's art reaches its birds: ambientLifeOf)
  return api;

  function dispose() {
    offs.forEach((f) => f()); offs.length = 0;
    if (wk && prevSplash !== undefined) wk.onSplash = prevSplash;
    for (const r of meshes) { r.parent?.remove(r); r.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial?.dispose(); } }); }
    meshes.length = 0;
  }

  function threats(step) {
    const ft = [], bt = [], G = world.grid;
    for (const e of world.entities || []) {
      if (e == null || e.x == null || e.kind === 'projectile' || e.kind === 'item' || e.alive === false || e.removed) continue;
      const p = last.get(e), moving = p ? Math.hypot(e.x - p[0], e.z - p[1]) / step > 0.3 : false;
      if (p) { p[0] = e.x; p[1] = e.z; } else last.set(e, [e.x, e.z]);
      const boat = e.kind === 'vehicle' && e.def?.kind === 'boat';
      if (e.kind !== 'vehicle' && (e.state === 'inVehicle' || e.state === 'carried')) continue;
      const tb = btPool[bt.length] || (btPool[bt.length] = { x: 0, z: 0, moving: false });
      tb.x = e.x; tb.z = e.z; tb.moving = moving; bt.push(tb);
      if (!fish || !(boat || (e.kind !== 'vehicle' && G && wetAtGrid(G, e.x, e.z)))) continue;
      const cls = boat ? 'boat' : e.stance === 'dive' || e.underwater ? 'dive' : e.stance === 'swim' ? 'swim' : 'wade';
      const tf = ftPool[ft.length] || (ftPool[ft.length] = { x: 0, z: 0, r: 0, s: 0 });
      tf.x = e.x; tf.z = e.z; tf.r = FISH_THREAT[cls] * (moving || cls === 'dive' ? 1 : 0.6); tf.s = moving || cls === 'dive' ? 1 : 0.6; ft.push(tf);
    }
    return [ft, bt];
  }

  function viewRect(camera) {
    if (!camera?.isOrthographicCamera || (world.game?.cameraRig?.count ?? 1) > 1) return null;
    camera.updateMatrixWorld();
    camera.getWorldDirection(dir);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      tmp.set(a, b, -1).unproject(camera);
      const t = (Y0 - tmp.y) / (Math.abs(dir.y) > 1e-3 ? dir.y : -1e-3);
      const x = tmp.x + dir.x * t, z = tmp.z + dir.z * t;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const m = 2;
    rect.x0 = x0 - m; rect.x1 = x1 + m; rect.z0 = z0 - m; rect.z1 = z1 + m; rect.dx = dir.x / dir.y; rect.dz = dir.z / dir.y;
    return rect;
  }

  function frame(camera) {
    const t0 = performance.now();
    const t = W?.t ?? world.time ?? 0, step = lastT == null ? 0 : t - lastT;
    lastT = t;
    if (step > 0 && step <= 5) { // long gaps (tools advancing seconds between renders) are caught up in ≤0.5 s chunks
      const [ft, bt] = threats(step);
      if (fish) {
        fish.setThreats(ft);
        // simulation LOD: schools more than 12 m outside the view are stepped at 5 Hz (fish-sim setFocus)
        const V = viewRect(camera);
        fish.setFocus(V ? (x, z) => x > V.x0 - 12 && x < V.x1 + 12 && z > V.z0 - 12 && z < V.z1 + 12 : null);
        for (let r = step; r > 1e-6; r -= 0.5) fish.step(Math.min(r, 0.5), drift);
        // rises / dimples → faint rings in the ripple sim (normals only), capped per frame
        for (let k = 0; k < fish.rings.length && k < 6; k++) { const q = fish.rings[k]; water?.disturb?.(q.x, q.z, -0.035 * q.s, 0.22 + 0.2 * q.s, 0.04); stats.rings++; }
        fish.rings.length = 0;
        // leaps: a small splash out, a bigger one back in (the FX spray + a ripple ring), and a quiet plop
        for (const q of fish.splashes) {
          if (q.out) water?.disturb?.(q.x, q.z, -0.06, 0.3, 0.55);
          else water?.wakes?.splash?.(q.x, q.z, q.s);
          if (!q.out) world.events?.emit?.('ambient:fishjump', { x: q.x, z: q.z, species: q.fish.sp, size: q.s });
        }
        fish.splashes.length = 0;
      }
      birds.setThreats(bt);
      for (let r = step; r > 1e-6; r -= 0.5) birds.step(Math.min(r, 0.5));
    }
    const R = viewRect(camera);
    const inView = R ? (x, z, y = Y0) => { const k = Y0 - y, px = x + R.dx * k, pz = z + R.dz * k; return px > R.x0 && px < R.x1 && pz > R.z0 && pz < R.z1; } : null;
    let nf = 0, nb = 0;
    for (const h of fishH) nf += writeFish(h, h.list, inView);
    for (const h of birdH) nb += writeBirds(h, h.list, inView);
    if (wakes) stats.wakeTris = wakes.update(ducks, birds.t, water?.level ?? -0.1, inView);
    if (shadowH) writeFishShadows(shadowH, fish.fish, inView, renderer?.sunDir || SUN, direct);
    stats.drawnFish = nf; stats.drawnBirds = nb;
    stats.ms = performance.now() - t0;
  }
}

const SUN = { x: 0.3, y: 0.7, z: 0.6 }, Y0 = -0.5, dir = new THREE.Vector3(), tmp = new THREE.Vector3(), rect = { x0: 0, x1: 0, z0: 0, z1: 0, dx: 0, dz: 0 };
const wetAtGrid = (g, x, z) => {
  const i = Math.floor(x / g.cell), j = Math.floor(z / g.cell);
  if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) return false;
  const t = g.terrain[j * g.cols + i];
  return t === T.WATER || t === T.SHALLOW;
};
