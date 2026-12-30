/**
 * Game VFX — the final VFX library (`render/vfx/`, docs/vfx-pipeline.md) wired to the game events. Owned by VEHICLES/FX
 * (docs/ARCHITECTURE.md). Same API as the old stub: `new FX(world, scene)`, `spawn(kind, x, z, opts)`, `update(dt)`
 * (sim tick: fixed-step effect simulation, frozen while paused), `frame()` (per displayed frame: sort/upload),
 * `dispose()`; plus `shakeOffset()` for the camera rig and `vfx` (the library instance, null without WebGL).
 *
 * Event wiring (all 19 library kinds):
 *  - 'explosion'      bomb → explosion_large · shell → explosion_small · grenade → grenade · barrel → barrel_explosion
 *                     (chained drums get the lighter chainFrom look) · structure → explosion_large + burning_wreck
 *                     (fuel tank: fuel_tank_blast → licking fuel_tank_fire) · vehicle → handled by 'vehicle:destroyed'
 *                     · in water → water_splash (the water system spawns it when present)
 *  - 'vehicle:destroyed' explosion_small / tanker_explosion + a burning_wreck until the game's 'fire' off, then a
 *                     smouldering smoke_column for the rest of the mission
 *  - 'shot'           muzzle_flash (weapon-sized, every weapon incl. MG nests / tank MGs) + tracer; at arrival:
 *                     blood_puff (flesh; unless blood off / censored) · sparks (vehicles) · dust_kick · water_splash
 *  - 'vehicle:fire'   cannon muzzle_flash · 'hit' knife/harpoon → blood_puff · wall/metal → sparks · smoke_puff
 *  - 'unit:killed'    blood_puff + pool decal (unless blood off / censored; not for bloodless causes)
 *  - vehicles         vehicle_dust_trail on sand/snow/dirt, mud_spray on mud cells
 *  - structures       chimney_smoke from the models' chimney anchors (ambient smoke: capped + masked for readability,
 *                     vfx/ambient.js) (+ fire_small campfires / smoke_column from mission `fx`)
 * Explosive drums are registered with `vfx.addExplosive` (gameplay stays authoritative: the drum's own `ignite`
 * chain detonates it; the registry hides the prop and gives the chained look).
 * Without a WebGL renderer (node tests) nothing is drawn but every event is still mapped and logged in `items`.
 * @module render/fx
 */

import * as THREE from 'three';
import { createVfx } from './vfx/index.js';
import { takeImpulse } from '../art/impact-pose.js';
import { panPressure } from '../art/trap-timing.js';
import { roundStrike } from '../art/round-surface.js';
import { SniperCamera } from '../engine/sniper-camera.js';
import { ROUND_SPEED } from './vfx/effects.js';
import { shotTargetHeight, shotContacts } from '../abilities/common.js';
import { T } from '../world/grid.js';
import { mgMuzzle } from './mg-mount.js';
import { fuelBlastScale, isFuelStructure } from '../art/fuel-tanks.js';
import { buildingMeta } from '../art/building-library.js';
import { dressingMaterial } from '../art/dressing.js';
import { assetExtents } from '../art/building-props.js';
import { smokePoints, fluedStackGeometry, sootMaterial } from '../art/chimney-flues.js';
import { coneAt } from '../ai/perception.js';
import { due, runSync, runSliced } from '../engine/slice.js';
import { CONFIG } from '../config.js';
// (the fires' sizes and burn times: the simulation's own, world/fires.js — the enemies keep out of the fires drawn here)
import { FIRE } from '../world/fires.js';

/** Theater → default ground surface (dust / clod colours). */
const THEATER_SURF = { desert: 'sand', snow: 'snow', temperate: 'grass', coast: 'dirt', night: 'grass', winter: 'snow' };
const TERRAIN_SURF = { [T.SAND]: 'sand', [T.SNOW]: 'snow', [T.GRASS]: 'grass', [T.MUD]: 'mud', [T.ROAD]: 'dirt', [T.SHALLOW]: 'mud' };
/** Old stub kinds → library kinds. */
const LEGACY = { muzzle: 'muzzle_flash', explosion: 'explosion_small', smoke: 'smoke_column', fire: 'fire_small', blood: 'blood_puff',
  splash: 'water_splash', dust: 'dust_kick', debris: 'explosion_small', tracer: 'tracer', mud: 'mud_spray' };
/** Game weapon id → muzzle size class of the library. */
const MUZZLE = { pistol: 'pistol', luger: 'pistol', sniper: 'sniper', sniperRifle: 'sniper', rifle: 'rifle', leeEnfield: 'rifle',
  smg: 'smg', mp40: 'smg', thompson: 'smg', mg: 'mg', tankMg: 'mg', cannon: 'cannon' };
const NO_FLASH = new Set(['knife', 'injection', 'syringe', 'harpoon', 'dogBite', 'electric', 'fire', 'punch']);
const NO_BLOOD_CAUSE = new Set(['syringe', 'injection', 'drown', 'fire', 'electric', 'explosion', 'grenade', 'bomb', 'barrel', 'vehicle', 'shell', 'train', 'poison', 'punch', 'chloroform']);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const _ray = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0);
// the scene now carries THREE.Sprites (vehicle headlight halos): Sprite.raycast needs raycaster.camera or it throws, so
// the down-rays get a fixed dummy camera (sprite hits are filtered out by the callers anyway)
_ray.camera = new THREE.PerspectiveCamera(); _ray.camera.updateMatrixWorld();

/**
 * The reduced-motion option (ui-config: 'system' | 'on' | 'off'; booleans accepted): 'system' follows the
 * OS prefers-reduced-motion setting, like the menu kit (src/ui/menu-kit.js applyPrefs).
 */
export function reducedMotion(v) {
  if (v === true || v === 'on') return true;
  if (v !== 'system') return false;
  try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export class FX {
  /**
   * @param {import('../world/world.js').World} world
   * @param {THREE.Object3D} scene main scene
   */
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    /** Recent spawns {kind, x, z, t} (tests / debugging; capped). */
    this.items = [];
    this.spawned = 0;
    /** Legacy field (the water adapter sets it); effects draw in their own post pass after the water anyway. */
    this.lateLayer = null;
    this.root = new THREE.Group();
    this.root.name = 'fx';
    scene?.add?.(this.root);
    this.time = 0;
    this.theater = world.mission?.theater || 'temperate';
    const eng = world.game?.renderer;
    /** The VFX library instance (null headless). */
    this.vfx = null;
    if (eng?.renderer && scene && eng.camera) {
      this.vfx = createVfx(scene, eng.camera, eng, { groundHeight: (x, z) => this._y(x, z), wind: this._wind() });
    }
    this._blasts = []; // recent {x, z, t, r} (chain look for drums)
    this._rounds = []; // wait for this frame's skeletal pose
    this._kickAt = -Infinity;
    this._suppress = []; // vehicle hull blasts already drawn by 'vehicle:destroyed'
    this._wrecks = new Map(); // vehicle → {handle, x, z}
    this._trails = new Map(); // vehicle → {proxy, handle, mudAcc}
    this._chimneys = []; // {handle, owner, mesh}
    this._explosives = new Map(); // Barrel entity → registry entry
    this._scanned = false;
    this._tick = 0;
    // (visual only: under a deferring host — Game.step deferVisuals — they run at the next draw, with the effect clocks
    // wound back to the event's moment while they spawn: a spark, a puff, a light is born when the blast went off)
    const sub = typeof world.listenLate === 'function' ? (ev, fn, cap) => world.listenLate(ev, fn, cap) : (ev, fn) => world.listen(ev, fn);
    const on = (ev, fn) => sub(ev, (e, t, at) => {
      try { this._at(at, () => fn(e || {})); } catch (err) { console.error(`[fx] ${ev}`, err); }
    }, () => [this.time, this.vfx ? this.vfx.time : 0]);
    this._unsub = [
      on('explosion', (e) => this.onExplosion(e)),
      on('shot', (e) => this.onShot(e)),
      on('ability:start', ({ id, unit, target }) => {
        if (id !== 'sniper' || unit?.role !== 'sniper' || !this.vfx) return;
        this.bulletCam ||= new SniperCamera(this, reducedMotion);
        this.bulletCam.aim(unit, target);
      }),
      on('unit:killed', (e) => this.onKilled(e)),
      on('trap:sprung', ({trap,victim}) => {
        if (this.vfx && trap && victim) (this._trips ??= new Map()).set(trap,victim);
      }),
      on('vehicle:destroyed', (e) => this.onVehicleDestroyed(e)),
      on('vehicle:fire', (e) => this.onVehicleFire(e)),
      on('fire', (e) => this.onFire(e)),
      on('hit', (e) => this.onHit(e)),
      on('structure:destroyed', (e) => this.onStructureDestroyed(e)),
    ];
    // A walkthrough can queue several simulation ticks before the draw.
    // The unit key lives only inside takeDamage. Carry its flight across
    // that gap by the original event identity, without editing the event.
    if (world.events?.onLate) {
      const capture = e => {
        if (!world.events.deferring) return;
        const contact = shotContacts.get(e?.unit);
        if (contact) shotContacts.set(e, contact);
      };
      this._unsub.push(world.events.on('unit:damaged', capture), world.events.on('unit:killed', capture));
    }
  }

  get count() { return this.items.length; }

  /** Run fn with the effect clocks (this.time, the library's) at `at` = [fx time, vfx time] (EventBus.onLate). */
  _at(at, fn) {
    if (!at || (at[0] === this.time && (!this.vfx || at[1] === this.vfx.time))) return fn();
    const t0 = this.time, v0 = this.vfx ? this.vfx.time : 0;
    this.time = at[0];
    if (this.vfx) this.vfx.time = at[1];
    try { return fn(); } finally { this.time = t0; if (this.vfx) this.vfx.time = v0; }
  }
  /** Default ground surface of the mission theater. */
  get surface() { return THEATER_SURF[this.theater] || 'dirt'; }
  /** Player option: blood effects (§6.8 blood / censored). */
  get bloodOn() { const o = this.world.game?.options; return !o || (o.blood !== false && !o.censored); }

  _y(x, z) { const g = this.world.groundY; return typeof g === 'function' ? (g.call(this.world, x, z) || 0) : 0; }
  _surfAt(x, z) { const g = this.world.grid; const t = g?.terrainAt ? g.terrainAt(x, z) : null; return TERRAIN_SURF[t] || this.surface; }
  _wet(x, z) {
    const g = this.world.grid; if (!g?.terrainAt) return false;
    const t = g.terrainAt(x, z); if (t !== T.WATER && t !== T.SHALLOW) return false;
    const c = g.worldToCell(x, z); return !g.bridge?.[g.idx(c.i, c.j)];
  }
  /** Deck height at (x, z) when the map was built (0 = no deck there). */
  _deckAt(x, z) {
    const g = this.world.grid; if (!this._deck0 || !g?.worldToCell) return 0;
    const c = g.worldToCell(x, z); return g.inBounds?.(c.i, c.j) ? this._deck0[g.idx(c.i, c.j)] : 0;
  }
  /** Wading-depth water when the map was built (the M3 toe ledge is flooded by the very blast that breaks the dam). */
  _wadeable(x, z) {
    const g = this.world.grid; if (!g?.terrainAt) return false;
    if (!this._wade0) return g.terrainAt(x, z) === T.SHALLOW;
    const c = g.worldToCell(x, z); return !!this._wade0[g.idx(c.i, c.j)];
  }
  _wind() {
    const w = this.world.mission?.wind || this.world.mission?.lighting?.wind;
    if (Array.isArray(w)) return V3(w[0] || 0, 0, w[1] || 0);
    return this.theater === 'snow' ? V3(2.2, 0, 0.8) : V3(1.6, 0, 0.6);
  }

  /**
   * Step 4w: smoke, fire, dust and sparks drift with the mission WindField. uWind carries the MEAN ground wind
   * (0.75× the 10 m reference, with the slow lull envelope, low-passed over ~1.2 s); the travelling gust fronts are
   * applied per particle in the shader (vfx/shaders.js gustPush) so a gust rolls through plumes at the same moment it
   * crosses the grass, trees and flags beside them. A legacy `mission.wind` [x, z] array still pins a constant wind.
   */
  _windTick(dt) {
    const W = this.world.wind;
    if (!W?.sample || Array.isArray(this.world.mission?.wind)) return;
    const m = (W.p?.speed ?? 0) * (W.envelope ? W.envelope(this.world.time) : 1) * 0.75;
    const u = this.vfx.u.uWind.value, k = 1 - Math.exp(-dt / 1.2);
    u.x += (W.dx * m - u.x) * k; u.z += (W.dz * m - u.z) * k; u.y = 0;
  }

  _log(kind, x, z, opts) {
    this.spawned++;
    const rec = { kind, x, z, t: this.time, opts };
    this.items.push(rec);
    if (this.items.length > 256) this.items.splice(0, this.items.length - 256);
    return rec;
  }

  /**
   * Spawn an effect at ground point (x, z). kind: any library kind (or alias) or an old stub kind.
   * opts.y overrides the height (default: ground height). Returns the library handle (persistent effects:
   * {stop()}), or the log record headless.
   */
  spawn(kind, x, z, opts = {}) {
    let k = LEGACY[kind] || kind;
    const o = { surface: this._surfAt(x, z), ...opts };
    // legacy stub options (mission scripts): `life` / `duration` (s) bound the fire or smoke (M16's smouldering ruin
    // spawns a 4 s tongue of fire and a 7 s plume every 1.2 s: unbounded they piled up for the rest of the mission)
    if ((kind === 'fire' || kind === 'smoke') && o.dur == null && (o.life ?? o.duration) != null) o.dur = o.life ?? o.duration;
    // a 'fire' with a radius is a burning spill (M18's oil at the gateway, r up to 4.5 m, lethal for its whole burn): a
    // fuel pool fire that size, holding its height for most of the burn (it was drawn as a 1 m campfire)
    if (kind === 'fire' && o.r > 0.8) { k = 'fuel_pool_fire'; o.radius ??= o.r; o.hold ??= 0.8; }
    if (kind === 'splash' && o.scale == null) o.scale = o.big ? clamp((o.radius ?? 3) / 3.5, 0.5, 1.5) : clamp((o.radius ?? 0.5) * 0.45, 0.15, 0.6);
    if (kind === 'explosion' && o.scale == null) o.scale = clamp((o.radius ?? 5) / 7, 0.6, 1.5);
    const rec = this._log(k, x, z, o);
    if (!this.vfx) return rec;
    const y = o.y ?? this._y(x, z);
    if (k === 'tracer') {
      const f = o.from || { x, z }, t = o.to || { x, z };
      return this.vfx.spawn('tracer', V3(f.x, this._y(f.x, f.z) + 1.35, f.z), { to: { x: t.x, y: this._y(t.x, t.z) + 1.0, z: t.z } });
    }
    try { return this.vfx.spawn(k, V3(x, y, z), o); } catch (err) { console.error('[fx] spawn', k, err); return null; }
  }
  // ------------------------------------------------------------------ explosions

  onExplosion(e) {
    const x = e.x, z = e.z, r = e.radius ?? 5, kind = e.kind;
    if (x == null || z == null) return;
    const now = this.time;
    this._blasts = this._blasts.filter((b) => now - b.t < 2.5);
    const prior = this._blasts.slice();
    this._blasts.push({ x, z, t: now, r });
    // hull blasts already drawn by 'vehicle:destroyed' (the 'vehicle' blast and the tanker's silent 'barrel' blast)
    if (kind === 'vehicle' || (kind === 'barrel' && !(e.source && e.source.interactKind === 'barrel'))) {
      if (this._suppress.some((s) => now - s.t < 0.25 && Math.hypot(s.x - x, s.z - z) < 2)) return;
    }
    const deckY = kind === 'bomb' ? this._deckAt(x, z) : 0;
    if (!deckY && this._wet(x, z)) { // water column (drawn by the water system when it exists)
      if (!this.world.water) this.spawn('water_splash', x, z, { scale: clamp(r / 5, 0.5, 1.6) });
      // in open water that is all; a charge on a wading-depth ledge or bank (M3's dam toe) goes up in fire and
      // smoke above the spray like on dry ground
      if (!this._wadeable(x, z) || (kind !== 'bomb' && kind !== 'structure')) return;
    }
    const src = e.source;
    if (kind === 'barrel') {
      const from = prior.find((b) => now - b.t > 0.02 && Math.hypot(b.x - x, b.z - z) < 8);
      const ex = src && this._explosives.get(src);
      if (ex?.obj) ex.obj.visible = false;
      this.spawn('barrel_explosion', x, z, from ? { chainFrom: V3(from.x, 0, from.z) } : {});
      // a rack of oil drums (M8's oil-barrel store) burns on after its blast: a tall fire the size of the rack and its
      // spill, under a black column, for most of a minute (its own seed: every other effect keeps its seed)
      const variant = src?.params?.variant ?? src?.params?.structure?.variant ?? src?.variant ?? '';
      const K = FIRE.rack;
      if (/rack/.test(variant)) this.spawn('fuel_pool_fire', x, z, { radius: K.r, tall: K.tall, dur: K.burn, hold: K.hold, smokeK: K.smokeK, seed: (FX._hash(`rack:${x.toFixed(1)}:${z.toFixed(1)}`) * 1e6) | 0 });
      return;
    }
    if (kind === 'grenade' || kind === 'mine') return void this.spawn('grenade', x, z, { mine: kind === 'mine' });
    if (kind === 'shell') return void this.spawn('explosion_small', x, z, { scale: clamp(r / 5, 0.8, 1.4) });
    if (kind === 'bomb') return void this.spawn('explosion_large', x, z, { scale: clamp(r / 9, 0.7, 1.3), ...(deckY > 0.3 ? { y: deckY } : {}) });
    if (kind === 'structure') return void this._structureBlast(x, z, r, src);
    if (kind === 'vehicle') return void this.spawn('explosion_small', x, z, { scale: 1.2, hull: true });
    // unknown class: by radius
    this.spawn(r < 5 ? 'grenade' : r < 9 ? 'explosion_small' : 'explosion_large', x, z, { scale: r < 9 ? clamp(r / 7, 0.6, 1.5) : clamp(r / 14, 0.6, 1.6) });
  }

  _structureBlast(x, z, r, src) {
    const def = src?.structure || src?.params?.structure || src?.def || {};   // (Interactables keep the mission def in params)
    const type = def.type || src?.type || '';
    // Terrain sampling looks under the raised ground drawn by M05 and M11.
    // The placed model's root includes the plateau. Ignore small differences
    // on normal slopes, where the charge can be offset from the pivot.
    const ground = this._y(x, z), rootY = src?.object3d?.getWorldPosition?.(V3()).y;
    const y = rootY > ground + 0.5 ? rootY : ground;
    if (isFuelStructure({ ...def, type }) || def.explosive === 'fuel') {
      // scaled to the tank (art/fuel-tanks.js): ruptures run along the long axis (local +X = (cos rot, sin rot))
      const k = fuelBlastScale(def), w = def.w ?? (def.r ?? 2) * 2, d = def.d ?? (def.r ?? 2) * 2;
      const long = w >= d, yaw = Math.PI / 2 - (def.rot ?? 0) - (long ? 0 : Math.PI / 2);
      // fireballs bursting along the shell, then licking flame tongues from the rupture and the pool (no spark comets)
      // (its pool bed: half of [short, long] = FIRE.tank.short / long of the footprint)
      this.spawn('fuel_tank_blast', x, z, { y, yaw, dur: FIRE.tank.burn, scale: k.scale, size: [Math.min(w, d) * 0.8, Math.max(w, d) * 0.85],
        h: Math.min(4.2, (def.h ?? 3) * 0.6), roof: def.h ?? 3, poolR: k.fire, smokeK: k.smoke });
      this._afterFire(x, y + 1.2, z, FIRE.tank.burn, Math.min(1.4, 1.2 * k.smoke));
      return;
    }
    if (src?.bunker || type === 'bunker' || type === 'casemate_gun') {
      // concrete does not burn (M3 review: no blazing black hulk): the blast at the charge inside, a small fire in
      // the doorway for half a minute, thick smoke out of the caved-in roof for two minutes, then a thin grey thread
      const c = def.entry?.charge, bx = c ? c[0] : x, bz = c ? c[1] : z, door = def.entry?.path?.at(-1) ?? c ?? [x, z];
      const top = this._y(bx, bz) + Math.max(1.6, (def.h ?? 2.5) * 0.85);
      this.spawn('explosion_large', bx, bz, { scale: clamp(r / 10, 0.7, 1.4), masonry: true });
      this.spawn('fire_small', door[0], door[1], { scale: FIRE.bunker.scale, dur: FIRE.bunker.burn });
      this.spawn('smoke_column', bx, bz, { y: top, color: 'black', rate: 3.6, scale: 1.15, op: 0.8, dur: 120 });
      if (this.vfx) this.vfx.at(118, () => { if (!this.disposed) this.spawn('smoke_column', bx, bz, { y: top, color: 'grey', rate: 1.2, scale: 0.7, op: 0.45, dur: 240 }); });
      return;
    }
    this.spawn('explosion_large', x, z, { y, scale: clamp(r / 10, 0.7, 1.4), masonry: /brick|plaster|stone|concrete/.test(def.mat) });
    const S = FIRE.structure;
    if (S.skip.includes(type)) return;
    const w = def.w ?? (r * 0.9), d = def.d ?? (r * 0.9);
    // timber, plaster and roofing burn with a brown-grey smoke; guns, vehicles, depots and ammunition with an oily black one
    const oily = /gun|tank|truck|vehicle|depot|fuel|ammo|bomb|plane|hangar/i.test(`${type} ${def.variant ?? ''}`);
    // The old 35% of the intact height left a bright horizontal shelf in
    // open ruins. Fuel is on the floor. The roof sets the draw of the fire.
    this.spawn('burning_wreck', x, z, {
      size: [Math.min(w, S.max) * S.k, Math.min(d, S.max) * S.k],
      y, h: 0.08, roof: def.h ?? 3, dur: S.burn, yaw: -(def.rot ?? 0), fuel: oily ? 'oil' : 'wood',
    });
    this._afterFire(x, y + 0.4, z, S.burn, 0.9);
  }

  /** After a fire burns out: a smouldering, thinning column for the rest of the mission. */
  _afterFire(x, y, z, delay, scale) {
    if (!this.vfx) return;
    this.vfx.at(delay, () => {
      if (this.disposed) return;
      this.spawn('smoke_column', x, z, { y, color: 'grey', rate: 1.6, scale, op: 0.55, dur: 1e6, smoulder: true });
    });
  }

  // ------------------------------------------------------------------ vehicles

  onVehicleDestroyed(e) {
    const v = e.vehicle; if (!v) return;
    const def = v.def || {};
    this._suppress = this._suppress.filter((s) => this.time - s.t < 1);
    this._suppress.push({ x: v.x, z: v.z, t: this.time });
    this._stopTrail(v);
    if (def.raft && e.cause === 'deflated') return;
    const [len, wid] = def.size || [4, 2];
    const yaw = Math.PI / 2 - (v.heading ?? 0);
    if (this._wet(v.x, v.z) || def.kind === 'boat') {
      this.spawn('water_splash', v.x, v.z, { scale: clamp(len / 6, 0.6, 1.5) });
      if (!def.raft) this.spawn('explosion_small', v.x, v.z, { scale: clamp(len / 6, 0.7, 1.3) });
      return;
    }
    if (def.kind === 'emplacement') {
      this.spawn('explosion_small', v.x, v.z, { scale: 0.8 });
      this.spawn('smoke_column', v.x, v.z, { color: 'black', rate: 2.5, scale: 0.6, dur: 40 });
      return;
    }
    // the game burns a wreck CONFIG.vehicles.wreckBurn s (§3.6): the fire dies down towards it, the 'fire' off stops it
    const burn = CONFIG.vehicles.wreckBurn;
    // Use the same road/deck height as the hull. A displaced fire socket
    // can already be over the bank or water beside a bridge.
    const y = this._y(v.x, v.z) + (v.y || 0);
    const blast = def.tanker ? this.spawn('tanker_explosion', v.x, v.z, { y, yaw, h: 0.1, dur: 1e6, burn })
      : this.spawn('explosion_small', v.x, v.z, { y, scale: clamp(len / 5, 0.8, 1.5), hull: true });
    const h = def.height ?? (v.model?.library ? Math.min(2.4, (v.model.dims?.h ?? 2) * 0.7) : len > 5.5 ? 1.9 : 1.3);
    const src = v.model?.wreckEmitter?.(v); // the library model's engine-bay / fuel-tank fire point
    const fx0 = src ? (v.x + src.x) / 2 : v.x, fz0 = src ? (v.z + src.z) / 2 : v.z;
    // Wrecks can roll onto their side. Start the fuel bed at road level
    // (blaze sinks it 15 cm) so the flames stay attached to the chassis.
    const handle = def.tanker ? blast : this.spawn('burning_wreck', fx0, fz0, { y, size: [wid, len], h: 0.1, yaw, dur: 1e6, burn });
    this._wrecks.set(v, { handle, x: v.x, z: v.z, sx: src?.x ?? v.x, sz: src?.z ?? v.z, smokeY: y + Math.min(0.9, h * 0.55), tanker: !!def.tanker, len });
  }

  /** Game fire zones: a wreck's fire going out (§3.6 wreck burn) → flames stop, smouldering smoke stays. */
  onFire(e) {
    if (e.on !== false) return;
    for (const [v, w] of this._wrecks) {
      if (Math.hypot(w.x - e.x, w.z - e.z) > 1.5) continue;
      this._wrecks.delete(v);
      w.handle?.stop?.();
      this.spawn('smoke_column', w.sx, w.sz, {
        y: w.smokeY, color: [0.11, 0.10, 0.09],
        rate: 1.8, scale: clamp(w.len / 6, 0.5, w.tanker ? 1.1 : 1), op: 0.6, dur: 1e6, smoulder: true,
      });
    }
  }

  // ------------------------------------------------------------------ weapons

  /** Night lighting (moonlit rig): muzzle flashes light the scene; by day they are small and barely light anything. */
  _night() {
    const L = this.world.game?.renderer?.theater;
    return L ? !!L.night : this.theater === 'night';
  }

  /** Muzzle height (m above ground) of a shooter: stance, emplacement / vehicle mounts. */
  _muzzleY(e) {
    const s = e.shooter || {};
    if (e.weapon === 'tankMg') return 2.0;
    if (s.kind === 'vehicle' || s.vehicle) return s.vehicle?.def?.kind === 'emplacement' || s.def?.kind === 'emplacement' ? 1.1 : 1.8;
    // A kneeling Sniper can still have a 'crawl' stance. When the
    // socket is unavailable, match the raised shoulder instead of firing
    // just above the dirt.
    if (s.role === 'sniper' && s.kneeling && MUZZLE[e.weapon] === 'sniper') return 1.17;
    if (s.stance === 'prone' || s.stance === 'swim' || s.stance === 'crawl') return 0.3;
    if (s.stance === 'crouch' || s.stance === 'crouched') return 0.9;
    return 1.35;
  }

  onShot(e) {
    const f = e.from || e.shooter, t = e.to;
    if (!f || !t || NO_FLASH.has(e.weapon)) return;
    const s = e.shooter;
    const contact = shotContacts.get(e);
    const shown = contact && e.target?.alive === false && this.vfx
      ? e.target.model?.hitPose?.(contact) : null;
    // The event precedes the kneel / recoil pose. Keep its time, but read the bone after renderUpdate.
    if (this.vfx && !e.muzzle && s?.soldierType !== 'mg' && s?.model?.real && s.model.anim === 'shoot'
      && this._rounds.length < 128) {
      this._rounds.push({ e, at: [this.time, this.vfx.time], shown });
    } else this._drawShot(e, shown);
  }

  _drawShot(e, shown) {
    const contact = shotContacts.get(e);
    const f = e.from || e.shooter, t = contact || e.to, s = e.shooter, tgt = e.target;
    const dx = t.x - f.x, dz = t.z - f.z, d = Math.hypot(dx, dz) || 1;
    const weapon = MUZZLE[e.weapon] || 'rifle';
    const floor = this._y(f.x, f.z) + (s?.y || 0);
    // As in Entity.syncTransform, relief is additional to the floor under a man on a roof or walkway.
    const base = e.hit && tgt ? tgt.y : this.world.grid?.elevAt?.(t.x, t.z);
    const ty = contact ? this._y(t.x, t.z) + contact.height
      : t.y ?? (this._y(t.x, t.z) + (base || 0) + (e.hit && tgt ? shotTargetHeight(tgt) : 0.05));
    let mu = e.muzzle || (s?.soldierType === 'mg' ? mgMuzzle(s, t, (x, z) => this._y(x, z)) : null);
    const rig = s?.model?.real;
    if (!mu && weapon === 'sniper' && s?.vehicle?.isOpenBoat) {
      // The passenger's land model is hidden and follows the hull,
      // even when firing abeam. Project from the visible seat instead.
      const seat = s.vehicle._crewFig?.occupants?.get(s);
      const actor = seat?.m;
      if (actor?.root.visible && !seat.out) {
        const gun = actor.real.inner;
        if (gun?.seatAim?.amount > .99 && gun.weapon?.visible) mu = actor.real.getSocket('muzzle')?.getWorldPosition(V3());
        const shoulder = !mu && actor.real.getSocket('upperarm_r')?.getWorldPosition(V3());
        if (shoulder) {
          const aim = V3(t.x, ty, t.z);
          mu = shoulder.lerp(aim, Math.min(.5, 1.12 / shoulder.distanceTo(aim)));
        }
      }
    } else if (!mu && rig?.weaponName?.()) {
      // The enemy kit keeps weapon-local points. Player and guest kits keep socket nodes.
      const socket = rig.getSocket('muzzle');
      const p = socket?.isVector3 ? rig.inner?.weapon?.localToWorld(socket.clone()) : socket?.getWorldPosition?.(V3());
      // A slung gun, stale offscreen rig or a target inside the barrel needs the stance fallback.
      if (p && p.y > floor && p.y < floor + 2.35 && Math.hypot(p.x - f.x, p.z - f.z) < 2) {
        const ahead = ((p.x - f.x) * dx + (p.z - f.z) * dz) / d;
        if (ahead > 0.16 && ahead < d) mu = p;
      }
    }
    const to = { x:t.x, y:ty, z:t.z };
    if (s?.kind === 'commando' && weapon !== 'sniper') {
      const g = this.world.game;
      mu = g?.eyeCarry?.fire(g.cameraController,s,to,weapon) || mu;
    }
    const reach = Math.min(0.7 / d, 0.5);
    const mx = mu?.x ?? f.x + dx * reach, mz = mu?.z ?? f.z + dz * reach, fy = mu?.y ?? floor + this._muzzleY(e);
    const path = V3(t.x - mx, ty - fy, t.z - mz);
    const distance = path.length();
    let flight = distance / ROUND_SPEED, followed = 0;
    if (this.vfx && weapon === 'sniper' && s?.role === 'sniper') {
      this.bulletCam ||= new SniperCamera(this, reducedMotion);
      followed = this.bulletCam.launch(V3(mx, fy, mz), V3(t.x, ty, t.z), tgt);
      if (followed) flight = followed;
    }
    if (shown) tgt.model.meetRound(this.time, flight, shown);
    this.spawn('muzzle_flash', mx, mz, { y: fy, dir: path.normalize(), weapon, to, day: !this._night(),
      ...(followed ? { speed: distance / flight, traceLength: 0.12 } : {}) });
    if (s && weapon === 'sniper' && this.world.game?.cameraController?.shoulder?.unit === s) this._kickAt = this.time;
    // Bursts can resolve twice on the same victim between draws.
    // Tie each mark to its own flight and keep the original damage time.
    const arrival = this.time + flight;
    const marks = contact?.marks;
    if (marks) marks.until = marks.at + flight;
    const impact = () => {
      if (this.disposed) return;
      const dir = V3(dx / d, 0, dz / d);
      const surface = e.surface || tgt?.surface;
      if (surface === 'wood' || surface === 'stone' || surface === 'wall') {
        this.spawn('dust_kick', t.x, t.z, { y: ty, surface: surface === 'wall' ? 'stone' : surface, spoil: true });
      } else if (e.hit && tgt && tgt.kind !== 'vehicle' && tgt.kind !== 'interactable' && tgt.kind !== 'prop') {
        // The camera and tracer keep their original target. At arrival
        // sample only the held rig, never a later frame of the falling body.
        const strike = contact && tgt.model && (shown || tgt.alive) && roundStrike(tgt.model, to, path, true);
        const eye = this.world.game?.cameraController?.shoulder;
        if (strike) {
          const p = strike.point;
          takeImpulse(tgt.model, p, path, arrival);
          if (marks) marks.point = strike.body;
          this.spawn('round_hit', p.x, p.z, { y: p.y, normal: strike.normal, metal: strike.metal,
            body: this.bloodOn ? strike.body : null });
        } else if (eye?.unit === tgt && eye.eye > 0) {
          // Own body is hidden in eye view. A round from the flank can
          // arrive during a paired action, with the lens inside the usual
          // distant mist. Give it the same short cloth response as a close
          // hit on a visible character, at the tracer's actual endpoint.
          this.spawn('round_hit', to.x, to.z, { y: to.y, normal: path.clone().negate(),
            body: this.bloodOn ? to : null });
        } else if (this.bloodOn) {
          this.spawn('blood_puff', to.x, to.z, { y: to.y, dir: dir.multiplyScalar(.6), decal: false });
        }
      } else if (e.hit) this.spawn('sparks', t.x, t.z, { y: ty, dir: dir.negate().setY(0.4) });
      else if (this._wet(t.x, t.z)) this.spawn('water_splash', t.x, t.z, { scale: 0.18 });
      else this.spawn('dust_kick', t.x, t.z, { y: ty });
    };
    if (this.vfx) this.vfx.at(flight, impact); else impact();
  }

  /** Tank / AT cannon: big muzzle blast at the barrel end (the shell itself explodes as 'shell'). */
  onVehicleFire(e) {
    const v = e.vehicle, t = e.target;
    if (!v || !t || e.weapon !== 'cannon') return;
    const m = e.muzzle || (typeof v.muzzleToward === 'function' ? v.muzzleToward(t.x, t.z) : { x: v.x, z: v.z });
    const my = e.muzzle ? e.muzzle.y : this._y(m.x, m.z) + 1.9;
    const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz) || 1;
    this.spawn('muzzle_flash', m.x, m.z, { y: my, dir: V3(dx / d, 0, dz / d), weapon: 'cannon', tracer: false });
    this.spawn('smoke_puff', m.x, m.z, { y: my, dir: V3(dx / d, 0.2, dz / d), size: 2.2, col: [0.55, 0.53, 0.5] });
  }

  // The knife has a paired reaction and a body-local effect. It sends
  // both killed and hit. Adding a metre-wide mist at each event surrounds
  // the same contact with two clouds, one at the victim's final fall spot.
  _knifeContact(weapon, u) {
    return weapon === 'knife' && this.world.blood?.on &&
      (u?.kind === 'enemy' || u?.kind === 'commando' || u?.kind === 'guest');
  }

  /** Surface hits not covered by 'shot': knife / harpoon (flesh), projectiles on walls / hulls. */
  onHit(e) {
    if (e.x == null) return;
    const w = e.weapon;
    if (e.surface === 'flesh' && (w === 'knife' || w === 'harpoon')) {
      if (this.bloodOn && !this._knifeContact(w, e.target)) this.spawn('blood_puff', e.x, e.z, { y: this._y(e.x, e.z) + 1.0, decal: false });
    } else if (e.surface === 'wall' || (e.surface === 'metal' && !MUZZLE[w])) {
      this.spawn('sparks', e.x, e.z, { y: this._y(e.x, e.z) + 1.0 });
    }
  }

  onKilled(e) {
    const u = e.unit; if (!u || u.kind === 'vehicle') return;
    // A pressure pan is at ground level, often half a stride from the
    // root. The boot raises loose soil there, without a chest puff.
    if (e.cause === 'trap') return;
    if (!this.bloodOn || NO_BLOOD_CAUSE.has(e.cause) || this._knifeContact(e.cause, u)) return;
    // Impacts have their own visual clock. Avoid a premature burst
    // at the victim's feet while the round is still in flight.
    if ((this.vfx && (shotContacts.has(e) || shotContacts.has(u))) ||
        (e.cause === 'sniperRifle' && this.bulletCam?.aiming && this.bulletCam.target === u)) return;
    // a restrained blood mist; the pool, spatter and stains belong to render/blood (world.blood, bodies-design §B)
    this.spawn('blood_puff', u.x, u.z, { y: this._y(u.x, u.z) + 0.35, dir: V3(0, -0.2, 0), decal: !this.world.blood });
  }

  onStructureDestroyed(e) {
    for (const c of this._chimneys) {
      const same = (e.id != null && c.id === e.id) || (e.owner > 0 && c.owner === e.owner);
      if (c.dead || !same) continue;
      c.dead = true; c.handle?.stop?.();
      if (c.mesh) c.mesh.visible = false;
    }
  }

  // ------------------------------------------------------------------ persistent sources (props, vehicles)

  /** Once the map is built: explosive drums, chimneys, mission-placed fires/smoke. */
  _scan() { runSync(this._scanG()); }

  /** _scan as a sliced job (engine/slice.js): the same steps in the same order, pausing between houses. */
  *_scanG() {
    const w = this.world;
    this._scanned = true;
    if (w.grid?.terrain) this._wade0 = w.grid.terrain.map((t) => (t === T.SHALLOW ? 1 : 0));
    // walkable decks when the map was built (their height): a charge on a deck the blast itself brings down (the M3
    // crest) still goes up in fire at the deck, not as a water column in the river under it
    if (w.grid?.bridge) this._deck0 = Float32Array.from(w.grid.bridge, (b, k) => (b ? Math.max(0.01, w.grid.elev[k]) : 0));
    this._scanBarrels();
    const houses = [];
    for (const [id, s] of w.structures || []) if (s?.object3d && !s.entity) houses.push([id, s]);
    for (let k = 0; k < houses.length; k++) {
      yield* this._maybeChimneyG(houses[k][0], houses[k][1], k);
      if (due()) yield;
    }
    this._lightChimneys();
    for (const f of w.mission?.fx || []) if (f?.kind && f.x != null) this.spawn(f.kind, f.x, f.z, { ...f });
  }

  _scanBarrels() {
    if (!this.vfx) return;
    for (const b of this.world.interactables || []) {
      if (b.interactKind !== 'barrel' || !b.object3d || this._explosives.has(b) || b.exploded) continue;
      // gameplay is authoritative (Barrel.ignite chain, §3.6): the registry entry is never armed by the VFX blast
      const ex = this.vfx.addExplosive(b.object3d, 'barrel_explosion');
      ex.armed = false; ex.entity = b;
      this._explosives.set(b, ex);
    }
  }

  /**
   * Chimney smoke (E4, ambient): emission points are the chimney tops of the ACTUAL model — the mouths of the flues the
   * load opened at the building library's `chimney` anchors (and a hut's stovepipe `smoke` anchor; art/chimney-flues.js:
   * the smoke rises out of the hole, a stack with pots from one pot; manifest sidecar, transformed by the placed
   * instance, also for instanced repeats), a model child named /chimney/, or the mission's `chimney: {x, z, y}` (`chimney: {activity}`
   * without x/z keeps the model's own anchors and only sets how busy the fire is). Library models without a chimney anchor never smoke (no smoke
   * from bare roofs); ruins / destroyed variants are cold. Only procedural placeholder houses/huts (no library model)
   * get a seeded brick stack, seated on the roof surface under it (raycast) so it never floats.
   * Per-chimney variety (seeded by id): cold / faint / normal / busy, theater-weighted, plus a slow draught variation.
   */
  *_maybeChimneyG(id, s, k) {
    const def = s.def || {}, obj = s.object3d;
    if (def.chimney === false || s.destroyed) return;
    obj.updateMatrixWorld(true);
    let pts = def.chimney && typeof def.chimney === 'object' && def.chimney.x != null
      ? [V3(def.chimney.x, def.chimney.y ?? this._y(def.chimney.x, def.chimney.z) + 6, def.chimney.z)] : FX.chimneyPoints(obj);
    if (pts === null) return; // library model without a chimney (or a ruin): no smoke
    if (pts.length) yield* this._sizeSkinnedG();
    pts = pts.map((q) => (q.mouth ? q : this._seatOnStack(q))); // (a flue's mouth is measured: already in the opening)
    let mesh = null;
    if (!pts.length) {
      if (!['house', 'hut'].includes(s.type) && def.chimney !== true) return;
      const share = this.theater === 'snow' ? 0.75 : 0.45;
      const r = (Math.imul((k + 1) * 2654435761, 97) >>> 0) / 4294967296 + (typeof id === 'string' ? id.length * 0.013 : 0);
      if (def.chimney !== true && (r % 1) > share) return;
      const st = this._placeholderStack(obj, def, k);
      if (!st) return;
      mesh = st.mesh; pts = [st.pos];
    }
    pts.forEach((pos, j) => {
      const act = def.chimney === true || def.chimney?.activity != null ? (def.chimney?.activity ?? 1) : FX.chimneyActivity(`${id}#${j}`, this.theater);
      const rec = { id, owner: s.owner, handle: null, mesh: j === 0 ? mesh : null, pos, activity: act };
      this._chimneys.push(rec);
    });
  }

  /**
   * The first ray through the whole scene (_seatOnStack) sizes every skinned body's bounds (SkinnedMesh
   * computeBoundingSphere: every vertex skinned on the CPU — 0.2–0.6 s on a crowded map): the same spheres, computed
   * first a body at a time (the same pose: nothing moves during the scan).
   */
  *_sizeSkinnedG() {
    const root = this.scene;
    if (this._skinSized || !root?.isObject3D) return;
    this._skinSized = true;
    const todo = [];
    root.traverse((o) => { if (o.isSkinnedMesh && o.material !== undefined && o.boundingSphere === null && o.layers.test(_ray.layers)) todo.push(o); });
    for (const o of todo) {
      if (o.boundingSphere === null) o.computeBoundingSphere();
      if (due()) yield;
    }
  }

  /**
   * The sidecar's chimney anchor floats a few decimetres above the stack (capped stacks): snap the emission point down
   * onto the drawn stack top (+5 cm) with a short ray (instanced repeats are drawn by a batch → ray the whole scene).
   */
  _seatOnStack(q) {
    const root = this.scene;
    if (!root?.isObject3D) return q;
    _ray.set(V3(q.x, q.y + 0.3, q.z), _down); _ray.far = 1.0;
    const hit = _ray.intersectObject(root, true).find((h) => h.object.visible !== false && !h.object.isPoints && !h.object.isSprite && h.object.name !== 'fx-chimney');
    return hit && hit.point.y > q.y - 0.7 ? V3(q.x, hit.point.y + 0.05, q.z) : q;
  }

  /** After the scan: make sure a map with chimneys has at least one lit, then start the emitters. */
  _lightChimneys() {
    const C = this._chimneys;
    if (C.length && !C.some((c) => c.activity > 0)) C[0].activity = 1;
    const snow = this.theater === 'snow' || this.theater === 'winter';
    for (const c of C) {
      if (c.handle || !(c.activity > 0) || c.dead) continue;
      // wood smoke is bluish-grey: over snow a little darker than the snow so it still reads at low opacity
      c.handle = this.spawn('chimney_smoke', c.pos.x, c.pos.z, { y: c.pos.y, activity: c.activity,
        col: snow ? [0.27, 0.3, 0.38] : [0.33, 0.34, 0.38], seed: FX._hash(`${c.id}:${c.pos.x.toFixed(1)}`) * 1e6 | 0 });
    }
  }

  /**
   * World chimney tops of a structure's library model(s): [] when the object carries no library model (procedural),
   * null when it does but the model has no chimney anchor (or is a ruin / destroyed variant).
   */
  static chimneyPoints(obj) {
    const pts = [];
    let lib = false;
    // one point per smoking anchor: its flue's mouth (`.mouth`) once the load opened it, else the anchor itself
    const add = (name, M) => { for (const p of smokePoints(name, buildingMeta(name)?.anchors || [])) { const v = V3(p.pos[0], p.pos[1], p.pos[2]).applyMatrix4(M); if (p.mouth) v.mouth = true; pts.push(v); } };
    obj.traverse((o) => {
      const name = o.userData?.building;
      if (name) {
        lib = true;
        if (/ruin|destroyed/.test(name)) return;
        add(name, o.matrixWorld);
      } else if (!lib && /chimney/i.test(o.name || '') && o.name !== 'fx-chimney') {
        const b = new THREE.Box3().setFromObject(o);
        if (!b.isEmpty()) pts.push(V3((b.min.x + b.max.x) / 2, b.max.y + 0.05, (b.min.z + b.max.z) / 2));
      }
    });
    const asset = obj.userData?.libraryAsset;
    if (!lib && asset) { // instanced repeat: the batch draws it and the library node was disposed → rebuild its matrix
      lib = true;
      const fit = obj.children.find((c) => c.name === 'fit'), turn = fit?.children[0], ext = assetExtents(asset);
      if (turn && ext && !/ruin|destroyed/.test(asset)) {
        add(asset, new THREE.Matrix4().makeTranslation(-ext.cx, 0, -ext.cz).premultiply(turn.matrixWorld));
      }
    }
    return lib && !pts.length ? null : pts;
  }

  /** Seeded chimney state: 0 (cold) · ~0.45 (faint) · 1 (normal) · 1.5 (busy); more fires lit in cold theaters. */
  static chimneyActivity(key, theater) {
    const u = FX._hash(key), cold = theater === 'snow' || theater === 'winter' || theater === 'night';
    const [off, faint, normal] = cold ? [0.15, 0.5, 0.9] : [0.4, 0.7, 0.95];
    return u < off ? 0 : u < faint ? 0.45 : u < normal ? 1 : 1.5;
  }

  static _hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }

  /** Open brick stack (art/chimney-flues.js: a coping round a sooty flue) for a procedural house/hut, seated on the
   * roof surface under it and topping the ridge; the smoke rises out of the flue. */
  _placeholderStack(obj, def, k) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return null;
    const w = def.w ?? (box.max.x - box.min.x), d = def.d ?? (box.max.z - box.min.z);
    const local = V3(w * 0.28 * (k % 2 ? 1 : -1), 0, d * 0.18);
    local.applyAxisAngle(V3(0, 1, 0), obj.rotation?.y ?? 0);
    const cx = (box.min.x + box.max.x) / 2 + local.x, cz = (box.min.z + box.max.z) / 2 + local.z;
    _ray.set(V3(cx, box.max.y + 5, cz), _down); _ray.far = Infinity;
    const hit = _ray.intersectObject(obj, true).find((h) => !h.object.isSprite && !h.object.isPoints);
    const roofY = hit ? hit.point.y : box.max.y, top = Math.max(roofY + 0.9, box.max.y + 0.35), base = roofY - 0.3;
    // placeholder-art pass: a textured stack (brick; rendered mud brick in the desert) under a coping course, open: a
    // flue 0.13 m in from the faces, lined in the stack's material darkened (same program: no compile; the coping is the
    // stack's material now, so still two draws as the stack + concrete cap slab before)
    const stackMat = dressingMaterial(this.theater === 'desert' ? 'mudRender' : 'brick');
    const { outer, liner } = fluedStackGeometry({ w: 0.6, d: 0.6, y0: base, y1: top, cap: 0.08, capH: 0.1, t: 0.13, depth: 0.45, uvScale: 1.2 });
    const mesh = new THREE.Mesh(outer, stackMat), lin = new THREE.Mesh(liner, sootMaterial(stackMat));
    lin.name = 'fx-chimney'; lin.castShadow = false; lin.receiveShadow = true;
    mesh.add(lin);
    mesh.position.set(cx, 0, cz);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'fx-chimney';
    this.root.add(mesh);
    const pos = V3(cx, top - 0.04, cz); pos.mouth = true; // (the smoke leaves the flue just inside its mouth)
    return { mesh, pos };
  }

  _stopTrail(v) { const t = this._trails.get(v); if (t) { t.handle?.stop?.(); this._trails.delete(v); } }

  /** Dust / snow-powder trails behind moving land vehicles; mud spray from the wheels on mud cells. */
  _vehicles(dt) {
    for (const v of this.world.vehicles || []) {
      if (v.def?.kind !== 'land' || v.destroyed || v.removed || v.hiddenRail) { if (this._trails.has(v)) this._stopTrail(v); continue; }
      let tr = this._trails.get(v);
      const moved = tr ? Math.hypot(v.x - tr.x, v.z - tr.z) : 0;
      const speed = moved / Math.max(dt, 1e-3);
      const surf = this._surfAt(v.x, v.z);
      const dusty = surf === 'sand' || surf === 'snow' || surf === 'dirt';
      if (!tr) { tr = { x: v.x, z: v.z, proxy: { position: V3(v.x, this._y(v.x, v.z), v.z) }, handle: null, surf: null, mud: 0 }; this._trails.set(v, tr); }
      tr.x = v.x; tr.z = v.z;
      tr.proxy.position.set(v.x - Math.cos(v.heading ?? 0) * (v.def.size?.[0] ?? 4) * 0.45, this._y(v.x, v.z), v.z - Math.sin(v.heading ?? 0) * (v.def.size?.[0] ?? 4) * 0.45);
      if (dusty && speed > 0.3 && tr.surf !== surf) {
        tr.handle?.stop?.();
        tr.handle = this.spawn('vehicle_dust_trail', v.x, v.z, { target: tr.proxy, surface: surf, width: v.def.size?.[1] ?? 2 });
        tr.surf = surf;
      } else if (!dusty && tr.handle) { tr.handle.stop?.(); tr.handle = null; tr.surf = null; }
      if (surf === 'mud' && speed > 1.2) {
        tr.mud += dt * Math.min(speed, 12) * 0.6;
        if (tr.mud >= 1) {
          tr.mud = 0;
          const bx = -Math.cos(v.heading ?? 0), bz = -Math.sin(v.heading ?? 0);
          this.spawn('mud_spray', tr.proxy.position.x, tr.proxy.position.z, { dir: V3(bx, 0.6, bz), scale: 0.45 });
        }
      }
    }
  }

  // ------------------------------------------------------------------ per tick / per frame

  /**
   * The persistent sources' scan (_scan) at the end of the load instead of in the first tick: chimney tops are seated
   * with rays through the whole scene (and the first ray sizes every skinned body's bounds) — ~0.2 s that otherwise
   * lands on the first frame of play. Same scene, same map: the same sources.
   */
  prescan() {
    if (!this._scanned && this.world.structures) return runSliced(this._scanG()); // (sliced: engine/slice.js)
    return Promise.resolve();
  }

  /** Sim tick (fixed 1/60 s, not called while paused): effect simulation + persistent sources. */
  update(dt) {
    this.time += dt;
    this._tick++;
    if (!this._scanned && this.world.structures) this._scan();
    else if (this._scanned && this._tick % 60 === 0) this._scanBarrels();
    if (this.vfx) this._vehicles(dt);
    if (this.vfx) this._windTick(dt);
    this.vfx?.advance(dt);
  }

  // Resolve posed sockets before preparing reflections and shadows. In
  // a quick pair, the next aim can overlap the previous lens return.
  // Frame the second shot now, even when it has no incoming aim move.
  posedShots() {
    if (!this._rounds.length) return;
    const start = this.bulletCam?.start, aiming = this.bulletCam?.aiming;
    for (const { e, at, shown } of this._rounds) this._at(at, () => this._drawShot(e, shown));
    this._rounds.length = 0;
    const flight = this.bulletCam;
    if (flight?.view && !flight.aiming && (aiming || start !== flight.start)) {
      flight.frame();
      const game = this.world.game;
      game.cameraRig.syncMainCamera?.();
      // A long virtual lens with the previous tactical fog can turn the
      // entire first frame blue when firing uphill from a distant perch.
      game.renderer?.updateHorizon?.(game.cameraController, this.world.time);
    }
  }

  /** Per displayed frame (Game.render): camera-dependent work (sort + GPU upload, lights, decals). */
  frame() {
    const v = this.vfx; if (!v) return;
    this.posedShots();
    if (this._trips?.size) for (const [trap,u] of this._trips) {
      const boot = u.model?._caught, age = this.world.time - u.deathTime;
      const seat = trap.object3d;
      if (!trap.removed && seat && !seat.userData.paved && age < .28) {
        const caught = boot?.trap === trap;
        const elapsed = caught ? age - panPressure(boot) : 0;
        if (elapsed < 0) continue;
        // Use the planted stride, even if the fall has turned the actor.
        // Record the seated plane by value so this kick never retains the rig.
        const dir = caught && boot.dir, up = V3(0,1,0).applyQuaternion(seat.quaternion);
        const mat = this.world.terrain?.materialAt?.(trap.x,trap.z);
        const layer = this.world.roads?.surfaceAt?.(trap.x,trap.z) ?? mat?.name;
        const packed = layer === 'snowpack' || layer === 'snow_packed';
        const pan = { x: dir ? dir.x : Math.cos(u.heading ?? 0), z: dir ? dir.z : Math.sin(u.heading ?? 0),
          dx: -up.x/up.y, dz: -up.z/up.y, height: .032, packed, elapsed };
        const opts = { y: seat.position.y + pan.height, spoil: true, pan };
        if (layer === 'mud' || layer === 'slush' || layer === 'wetsand') opts.surface = 'mud';
        else if (layer === 'sand_road' || layer === 'sand' || layer === 'sand2') opts.surface = 'sand';
        else if (layer === 'dirt' || layer === 'gravel') opts.surface = 'dirt';
        else if (packed || mat?.snow > .5) opts.surface = 'snow';
        this.spawn('dust_kick',trap.x,trap.z,opts);
      }
      this._trips.delete(trap);
    }
    const cam = this.world.game?.renderer?.camera;
    if (cam && v.camera !== cam) v.camera = cam;
    v.frame();
    this._ambientMask();
  }

  /**
   * Readability mask sources for the AMBIENT smoke layer (vfx.ambient, used by the FxPass composite): every unit,
   * enemy (and body), door, pickup and the probe ring as a world cylinder, plus the vision cones on show. Only those
   * near the live ambient smoke are sent (its AABB grown by the ground it can cover on screen at the 40° pitch).
   */
  _ambientMask() {
    const v = this.vfx, A = v.ambient, P = v.amb, w = this.world;
    A.entities.length = 0; A.cones.length = 0;
    if (!P?.liveCount) return;
    const b = P.box, reach = Math.max(0, b.max.y - b.min.y) * 1.3 + P.maxSize + 6;
    const x0 = b.min.x - reach, x1 = b.max.x + reach, z0 = b.min.z - reach, z1 = b.max.z + reach, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const near = (x, z, r = 0) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;
    // units not drawn (garrisoned inside a building, hidden in a vehicle…) leave no hole in the plume
    // screen-space capsule per entity: its upright axis (base → top) in the camera plane, radius r (m)
    const add = (e, r, h) => {
      if (!e || e.removed || e.object3d?.visible === false || !Number.isFinite(e.x) || !near(e.x, e.z, r)) return;
      const y0 = Math.max(e.y || 0, this._y(e.x, e.z));
      // (records reused frame after frame: the mask is read within the frame)
      const o = ((A._pool ||= [])[A.entities.length] ||= { x: 0, z: 0, r: 0, y0: 0, top: 0 });
      o.x = e.x; o.z = e.z; o.r = r; o.y0 = y0; o.top = y0 + h;
      A.entities.push(o);
    };
    for (const u of w.commandos || []) add(u, 0.9, 1.9);   // + selection ring around the feet
    for (const e of w.enemies || []) add(e, 0.85, 1.9);    // standing / prone / bodies
    for (const it of w.interactables || []) {
      const k = it.interactKind;
      if (k === 'door') add(it, 0.9, it.h ?? 2);
      else if (k === 'pickup' || k === 'knapsack' || k === 'extraction' || k === 'switch' || k === 'drawbridgeSwitch') add(it, 0.7, 0.8);
    }
    const cones = w.game?.cones;
    if (cones?.probe) add(cones.probe, 0.8, 0.2);
    if (A.entities.length > A.maxEntities) {
      A.entities.sort((p, q) => Math.hypot(p.x - cx, p.z - cz) - Math.hypot(q.x - cx, q.z - cz));
      A.entities.length = A.maxEntities;
    }
    for (const e of w.enemies || []) {
      if (A.cones.length >= A.maxCones) break;
      if (!(e.coneVisible || cones?.showAll || cones?.forced?.has?.(e)) || e.alive === false) continue;
      const c = coneAt(e);
      if (c && near(c.x, c.z, c.far)) A.cones.push({ x: c.x, z: c.z, heading: c.heading, halfFov: c.halfFov, far: c.far, top: this._y(c.x, c.z) + 2.5 });
    }
  }

  /** Camera-shake offset (m, camera plane) for the camera rig; null with the reduced-motion option. */
  shakeOffset() {
    const age = this.time - this._kickAt;
    if (!this.vfx || (this.vfx.shake < 0.01 && age >= 0.20)) return null;
    if (reducedMotion(this.world.game?.options?.reducedMotion)) return null;
    const sh = this.vfx.shake >= 0.01 ? this.vfx.shakeOffset() : null;
    const follow = this.world.game?.cameraController?.shoulder;
    if (!follow?.mix || age >= 0.20) return sh;
    // A single impulse in the drawn camera plane. Never feed it back to aim, boom or tracking.
    const k = age < 0.04 ? age / 0.04 : (0.20 - age) / 0.16;
    const off = sh || new THREE.Vector2();
    off.y += 0.009 * follow.mix * k * k * (3 - 2 * k);
    return off;
  }

  /** Budget report of the library (null headless). */
  stats() { return this.vfx ? this.vfx.stats() : null; }

  /** Clear transient particles/decals/trails for an in-place mission reset while keeping static chimneys & pools. */
  reset() {
    if (this.bulletCam) { this.bulletCam.clear(); this.bulletCam.skipUntil = 0; }
    this._rounds.length = 0;
    this.vfx?.clear?.();
    this._trails.clear();
    this._wrecks.clear();
    this._explosives.clear();
    this.items.length = 0;
    this.time = 0;
    this._tick = 0;
  }

  dispose() {
    this.disposed = true;
    this._trips?.clear();
    this.bulletCam?.dispose();
    for (const u of this._unsub) if (typeof u === 'function') u();
    this._unsub = [];
    this._rounds.length = 0;
    for (const c of this._chimneys) { c.mesh?.removeFromParent(); c.mesh?.traverse((o) => o.geometry?.dispose?.()); }
    this._chimneys = []; this._trails.clear(); this._wrecks.clear(); this._explosives.clear();
    this.vfx?.dispose();
    this.vfx = null;
    this.root.removeFromParent();
    this.items.length = 0;
  }

}

export default FX;
