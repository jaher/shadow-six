/**
 * Game — state machine (title/briefing/playing/paused/won/lost), fixed-step simulation loop with an
 * accumulator + max substeps, mission loading and the per-frame render. See ARCHITECTURE.md § Game.
 *
 * Tick order in step(dt): input commands → commandos → enemies → vehicles → projectiles →
 * interactables → alarm → objectives → fx → world.time += dt.
 * In test mode (`?test=1`, or opts.manualTick) the sim only advances through step()/advance().
 * @module game
 */

import { normalizeMission } from './missions/schema.js';
import { placeSpawn } from './world/placement.js';

/** Spawn def after the placement rules, standing on the measured surface (tower decks: grid elev, not the authored y). */
const placed = (world, spawn) => {
  const s = placeSpawn(spawn, world.placement, spawnFree(world));
  const e = world.grid?.elevAt?.(s.x, s.z) ?? 0;
  return (s.y ?? 0) > 0 && e > 0 && Math.abs(e - s.y) < 0.5 && e !== s.y ? { ...s, y: e } : s;
};

/** Spawn-placement test (world/placement.js placeSpawn): walkable at the spawn's own elevation. */
const spawnFree = (world) => (x, z, s) => {
  const g = world.grid;
  return !!g && g.walkableAt(x, z) && Math.abs((g.elevAt?.(x, z) ?? 0) - (s.y ?? 0)) < 0.3;
};
import { Flow } from './core/flow.js';
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EventBus } from './core/events.js';
import { checkObjectives, createObjectives, extractionStatus, skipExtractionDrive, updateExtractionVehicle } from './core/objectives.js';
import { Renderer } from './engine/renderer.js';
import { CameraRig } from './engine/camera.js';
import { Input } from './engine/input.js';
import { assets } from './engine/assets.js';
import { World } from './world/world.js';
import { Commando } from './entities/commando.js';
import { admitAtSpawn } from './entities/interactables.js';
import { Enemy } from './entities/enemy.js';
import { Entity } from './entities/entity.js';
import { Alarm } from './ai/alarm.js';
import { Selection } from './render/selection.js';
import { FIRST_AID_DOSES, firstAidCarrier, defaultInventory, spawnInventory } from './items.js';
import * as MapBuilder from './world/map-builder.js';
import { prepareMissionArt } from './art/building-props.js';
import { createPhysics } from './physics/world-physics.js';
import { NULL_PHYSICS } from './physics/null-physics.js';
import { PhysicsVisuals } from './render/physics-visuals.js';
import { BlastMarks } from './render/blast-marks.js';
import { BloodSystem } from './render/blood/index.js';
import { resolveHouseRules, tierFromPreset } from './core/house-rules.js';
import { nobodyLeftToHelp } from './entities/downed.js';
import { beginDrawnFrame, endDrawnFrame } from './engine/pose-frame.js';
import { uploadQueued, clearGeometryUploads, geometryUploadsPending } from './engine/geometry-warm.js';
import { kitBegin, kitEnd } from './art/kit-batch.js';
import { prepareCharacters, acceptLateCharacters, awaitUnitModels, warmUnitModels, warmUnitModelsG, queueIdleWarm, queueAheadModels, charactersFrame, transportFrame, releaseCharacters } from './art/unit-model.js';
import { idleWarm } from './engine/idle-warm.js';
import { awaitGameplayInput } from './engine/gameplay-inputs.js';
import { knifeKillFrame, queueContactMarks } from './art/knife-kill.js';
import { barrelCarryFrame } from './art/barrel-carry.js';
import { maskFlight, unmaskFlight, worldThrowFrame } from './art/world-throw.js';
import { warmAvoidMasks, rewarmAvoidMasks } from './world/body-clearance.js';
import { warmAreas, rewarmAreas, warmPathCosts, warmSearchCode } from './world/pathfinding.js';
import { digWarmObjects } from './art/shovel-dig.js';

/** The briefing's still page (Game._frame): ms of engine/idle-warm.js work a frame, one task at least (no draw then). */
const BRIEF_WARM_MS = 10;

/** Let the page paint once (a frame, then a task: the DOM drawn), at most ~50 ms (a hidden tab draws no frames). */
function paintOnce() {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, 50);
    requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); res(); }, 0));
  });
}
import { releaseSpyActions, spyActionsFrame, spyWarmObjects } from './art/spy-actions.js';
import { raftActionsFrame, raftPassWanted, raftWarmObjects, releaseRaftActions } from './art/raft-actions.js';
import { switchStationsFrame } from './art/switch-station.js';
import { prepareVehicleArt, warmVehicleArt, tickVehicles, releaseVehicles, createVehicleLamps, vehicleDecalWarm } from './art/vehicle-model.js';
import { staticVehicleAssets, dressStaticVehicles } from './art/static-vehicles.js';
import { charWarmClone, resetCharSpots } from './art/wreck-char.js';
import { flyoverAssets, createFlyovers } from './render/flyovers.js';
import { createLoadProgress, loadBudget } from './engine/load-progress.js';
import { DownloadMeter } from './engine/download-meter.js';
import { openMissionPack } from './engine/mission-pack.js';
import { earlyFetch, dropEarlyFetches, earlyFetchSlots, MAX_ACTIVE as MAX_EARLY } from './engine/early-fetch.js';
import { loadScreenUp, loadScreenDown } from './engine/post-load.js';
import { startHdTextures, resumeHdTextures } from './engine/hd-textures.js';
import { terrainLoadRes } from './art/terrain.js';
import { terrainLayerUrls } from './art/terrain/terrain.js';
import { loadRapier } from './physics/rapier-loader.js';
import * as Missions from './missions/index.js';
import * as VehicleMod from './entities/vehicle.js';
import * as FxMod from './render/fx.js';
import * as ConeMod from './render/vision-cone.js';
import * as HudMod from './ui/hud.js';
import * as AudioMod from './audio/audio.js';
import { quickSave, quickLoad, saveSlot, loadSlot, autoSave, snapshot, restoreWorld, restoreFencePower, restorePhysicsLayer } from './save.js';
import { probe as probeCone } from './ai/perception.js';
import { mgMountFrame } from './render/mg-mount.js';
import { groundParcel } from './art/charge-wrap.js';
import { makeBearTrap } from './art/bear-trap.js';
import { catchBoot } from './art/trap-step.js';
import { recordTrap, maskTrap, unmaskTrap } from './render/eye-trap.js';
import { recordDecoy } from './render/eye-decoy.js';
import { recordPlant } from './render/eye-plant.js';
import { FieldCarry } from './render/field-eye.js';
import { atShoulder, loweringSight, sightPoint } from './render/shoulder-sight.js';
import { ScopeMagnifier } from './render/scope-magnifier.js';
import { chunkLargeMeshes, chunkLargeMeshesG, releaseAllChunks } from './engine/chunking.js';
import { DynamicResolution } from './engine/dynamic-res.js';
import { sessionCache, isMobileDevice } from './engine/asset-cache.js';
import { deferMaterialDisposal, flushMaterialDisposal, holdingMaterials } from './engine/program-keeper.js';
import { TextureWarmer, releaseUnloadTextures, releaseIdleBitmaps, texturesLoading, texturesLoaded } from './engine/texture-memory.js';
import { compileAhead, framesInParts, firstUseAll } from './engine/parallel-compile.js';
import { splitInstancedMaterials } from './engine/program-variants.js';
import { runSliced, runSync, due, nextTask } from './engine/slice.js';
import { fitLadders, fitLaddersG } from './art/ladder-frame.js';

/** Resolve the first function/class export among candidate names (stub modules may vary). */
function pick(mod, ...names) {
  for (const n of names) if (typeof mod?.[n] === 'function') return mod[n];
  return null;
}

/** Ordered mission list from missions/index.js. */
export function missionList() {
  const m = Missions.MISSIONS || Missions.missions || Missions.default;
  return Array.isArray(m) ? m : [];
}

/**
 * `p`, or after `ms` ms, whichever first; the timer is cleared once `p` settles. An armed timer keeps its promise's
 * reactions — the whole load's async context, its world included — alive until it fires: a reload inside the window
 * held the previous world too (tests/memory, M1 → M1 → M1 grew ~30 MB a load).
 */
function settleWithin(p, ms) {
  let t;
  return Promise.race([p, new Promise((ok) => { t = setTimeout(ok, ms); })]).finally(() => clearTimeout(t));
}

export class Game {
  /**
   * @param {HTMLElement} container element that receives the canvas (#view)
   * @param {{manualTick?: boolean, preset?: string, hudRoot?: HTMLElement, preserveDrawingBuffer?: boolean, surface?: object}} [opts]
   */
  constructor(container, opts = {}) {
    this.container = container;
    /** @type {'title'|'briefing'|'playing'|'paused'|'won'|'lost'} */
    this.state = 'title';
    /** True while paused by the player's own P (not a menu/notes/dialog pause); saved with the game (§8.4). */
    this.playerPaused = false;
    /** Single event bus for the whole game; every World uses it as world.events. */
    this.events = new EventBus();
    this.events.on('bomb:armed',recordPlant);
    this.events.on('ability:end',recordDecoy);
    this.events.on('ability:end',recordTrap);
    this.events.on('trap:sprung',catchBoot);
    /** @type {World|null} */
    this.world = null;
    this.missionDef = null;
    this.missionIndex = -1;
    /** ?debug only (debug/debug-mode.js): {flags: {invulnerable, noDetect}, transformDef(def)}; null otherwise. */
    this.debug = null;
    this.manualTick = !!opts.manualTick;
    this.accumulator = 0;
    this.timeScale = CONFIG.sim.timeScale;
    this.frameTime = 0;
    this._queue = [];
    this.cones = null;
    this._raf = 0;
    this._last = 0;
    this.fps = 0;

    /** Player options (§2.3, §5, §6.8). activePause: orders allowed while paused (⚑ option, off = faithful). */
    this.options = { activePause: false, edgeScroll: true, edgeScrollOverHud: true, warnings: true, cheats: false, ...(opts.options || {}) };
    this.renderer = new Renderer(container, { surface: opts.surface, preset: opts.preset, preserveDrawingBuffer: opts.preserveDrawingBuffer });
    /** Multi-view camera rig (§2.3); `cameraController` is its active view. */
    this.cameraRig = new CameraRig({ domElement: this.renderer.domElement, uiScale: () => this.hud?.uiScale || 1, hudTop: () => this.hud?.topBarHeight || 0 });
    this.cameraRig.edgeScroll = this.options.edgeScroll;
    this.cameraRig.edgeOverHud = this.options.edgeScrollOverHud;
    // Keep the ortho frustums in sync with the canvas (else the view is stretched horizontally).
    this.renderer.onResize = (w, h) => this.cameraRig.resize(w, h);
    this.renderer.setCamera(this.cameraRig.mainCamera);
    /** Dynamic resolution controller (engine/dynamic-res.js) or null; see setDynamicResolution. */
    this.dynres = null;
    this.mobileDevice = !!opts.mobile;
    this.setDynamicResolution(CONFIG.render.dynamicResolution?.enabled ?? 'auto');
    // explosion camera shake (VFX), off with the reduced-motion option (FX.shakeOffset returns null)
    this.cameraRig.shake = () => (this.world?.fx?.shakeOffset ? this.world.fx.shakeOffset() : null);
    this.input = new Input(this, this.renderer.domElement);
    this.cameraRig.input = this.input;
    this.cameraRig.onChange = (rig) => this.events.emit('camera:views', { count: rig.count, layout: rig.layout, active: rig.activeIndex });
    /** §8.1 pending end state: {won, reason, t} (grace countdown) | null. */
    this.pendingEnd = null;
    this.selection = new Selection(this.renderer.decalScene);
    this.selection.xrayHidden = (o) => this.renderer.passes?.xray?.isHidden(o) ?? true;
    safe(() => this.selection.decoyWaves.install(this.renderer), 'decoy refraction pass'); // (a post pass after the world: the bent air of a beeping decoy)
    assets.init(this.renderer.renderer, this.events);
    /**
     * A still screen over a running game (debug video mode: the walkthrough's title card, a chapter card held, a jump's
     * fast-forward — debug/walkthrough.js sets it): nothing moves that a hitch would show, so the HD upgrades go on at
     * the briefing's pace there, not play's (perf/m02: the title card is up while the state is already 'playing' — the
     * terrain arrays' GPU compression then landed in the first seconds of play, 70–120 ms frames). null: none.
     * @type {(() => boolean)|null}
     */
    this.stillScreen = null;
    // the bodies' HD textures stream in after each loading screen (engine/hd-textures.js, perf/download-speed-2)
    // (video mode's still screens — its title card, a held chapter card, a jump's fast-forward: Walkthrough._stillScreen —
    // count as the briefing: the upgrades at its pace —
    // M12's walkthrough had ~175 of them left at Start, each holding a frame 60-100 ms in the first minute of play)
    const card = () => { const r = this.debug?.mode?.replay; return (!!r && !r.stopped && !!r._stillScreen?.()) || !!this.stillScreen?.(); };
    // (the encodes go in play's small bands whenever the live map shows — play, video mode's cards over the world, the
    // briefing's tour —, in larger ones only behind the briefing's opaque first page: an encode under chapter card A
    // held M12's first frames of play 100-135 ms, the GPU behind it)
    const played = () => this.state === 'playing' && !card();
    safe(() => startHdTextures({ renderer: this.renderer.renderer, playing: played, onScreen: () => this.state === 'playing' || (this.state === 'briefing' && !this._viewCovered()), active: () => !!this.world }), 'hd textures');

    const createAudio = pick(AudioMod, 'createAudio', 'default');
    this.audio = safe(() => createAudio?.(this.events), 'audio') || null;
    const createHud = pick(HudMod, 'createHud', 'default');
    const HudClass = !createHud && pick(HudMod, 'HUD', 'Hud');
    const hudRoot = opts.hudRoot || document.getElementById('hud') || container;
    this.hud = safe(() => (createHud ? createHud(this, hudRoot) : HudClass ? new HudClass(this, hudRoot) : null), 'hud');
    /**
     * Campaign flows / scoring / passwords (CORE2, src/core/flow.js): one career per campaign, BEL and LIGHTS OUT ('BCD',
     * a Major's career with the Skill choice), each under its own storage key. `flow` is the active one: the campaign of
     * the mission started last (useFlow), BEL at boot.
     */
    const career = { persist: !this.manualTick };
    this.flows = { BEL: new Flow(this, Missions.CAMPAIGNS?.BEL || [], 'BEL', career) };
    this.flow = this.flows.BEL; // (before the BCD career loads: its stored Skill is not this load's difficulty)
    this.flows.BCD = new Flow(this, Missions.CAMPAIGNS?.BCD || [], 'BCD', career);

    this._onVisibility = () => {
      if (document.hidden && this.state === 'playing' && !this.manualTick) this.pause(true);
    };
    document.addEventListener('visibilitychange', this._onVisibility);
    // §5.1: F5 is suppressed in-game; if the browser reloads anyway, an auto-save protects the player.
    this._onUnload = () => {
      if (this.world && (this.state === 'playing' || this.state === 'paused') && !this.manualTick) autoSave(this);
    };
    window.addEventListener('beforeunload', this._onUnload);
    /** Inside a sim tick (step): see there. (Declared here: a field first added in play reshaped the game object.) */
    this.inStep = false;
  }

  /** The active camera view (CameraController) of the multi-view rig. */
  get cameraController() {
    return this.cameraRig.active;
  }

  // ------------------------------------------------------------ campaigns

  /** The flow (career) of a campaign id: 'BEL' | 'BCD' (LIGHTS OUT); BEL's for anything else. */
  flowFor(campaign) {
    return this.flows?.[campaign] || this.flows?.BEL || this.flow;
  }

  /** The flow of mission `id`'s campaign (null for an unknown id). */
  flowForMission(id) {
    const def = missionList().find((m) => m.id === id);
    return def ? this.flowFor(def.campaign || 'BEL') : null;
  }

  /**
   * Make `campaign`'s flow game.flow (every mission load does: debrief, next, retry, continue and the last operation
   * follow the campaign being played). The menu / campaign layer has one state: the newly active flow takes it over and
   * the other one rests at 'title' (no event: nothing changed on screen).
   * @returns {import('./core/flow.js').Flow}
   */
  useFlow(campaign) {
    const f = this.flowFor(campaign);
    if (f && f !== this.flow) {
      const prev = this.flow;
      if (prev) {
        f.state = prev.state;
        prev.state = 'title';
      }
      this.flow = f;
    }
    return this.flow;
  }

  // ------------------------------------------------------------ state machine

  _setState(s) {
    if (this.state === s) return;
    const from = this.state;
    this.state = s;
    if (s !== 'paused') this.playerPaused = false;
    if (s === 'playing') loadScreenDown(); // (no loading screen closed first: a link, a test) what waited for it starts
    this.events.emit('game:state', { from, to: s });
  }

  /** Queue a closure (orders from input/UI) to run at the start of the next sim tick. */
  enqueue(fn) {
    this._queue.push(fn);
    // BEL lets you give orders while paused: apply immediately when the sim is frozen.
    if (this.state !== 'playing') this._flushQueue();
  }

  _flushQueue() {
    const q = this._queue;
    this._queue = [];
    for (const fn of q) {
      try {
        fn();
      } catch (err) {
        console.error('[game] queued command failed', err);
      }
    }
  }

  // ------------------------------------------------------------ missions

  /**
   * Build a World from a mission definition (id string, index, or def object). → state 'briefing'.
   * @param {string|number|object} idOrIndex
   */
  async loadMission(idOrIndex = 0) {
    // `building`: the frame loop does not draw while a world is being built (cleared by the latest load only)
    const token = (this._buildToken = {});
    this.building = true;
    loadScreenUp(); // downloads that wait for the loading screen to close (engine/post-load.js) wait for this one's
    try {
      return await this._loadMission(idOrIndex);
    } finally {
      if (this._buildToken === token) { this.building = false; earlyFetchSlots(MAX_EARLY); } // (a load cut short keeps no limit)
    }
  }

  async _loadMission(idOrIndex) {
    const list = missionList();
    let def = idOrIndex;
    if (typeof idOrIndex === 'number') def = list[idOrIndex];
    else if (typeof idOrIndex === 'string') def = list.find((m) => m.id === idOrIndex);
    if (!def || typeof def !== 'object') throw new Error(`unknown mission "${idOrIndex}"`);
    this.useFlow(def.campaign || 'BEL'); // its campaign's career is the active one from now on
    this.events.emit('mission:loading', { id: def.id }); // UI releases the menu diorama (menus-art-direction §1.10)
    this.unloadMission();
    this.missionIndex = list.indexOf(def);
    // a reload of a mission this page has built (a restart, a walkthrough jump back): its programs were kept
    // (engine/program-keeper.js), so the warm-ups draw for real at once (a compile probe would only cost its traversal)
    this._warmReload = sessionCache.missions.includes(def.id);
    sessionCache.beginMission(def.id); // asset cache: tag what this load uses; the last mission's data stays until settle()
    if (this.debug?.transformDef) def = this.debug.transformDef(def); // ?debug inspection options (debug/debug-options.js)
    def = normalizeMission(def, { difficulty: this.difficulty ?? null }); // design-spec §7.3 defaults (throws on invalid data); BCD Easy/Hard variant
    this.missionDef = def;
    Entity.nextId = 1; // deterministic ids (save/load, tests)

    const r = this.renderer;
    // real progress for the loading screen: stages + bytes received vs the mission's budget (engine/load-progress.js)
    const dlMeter = new DownloadMeter(); // the loading screen's live download figures (engine/download-meter.js)
    const prog = createLoadProgress({ events: this.events, id: def.id, preset: r.presetName, budget: await loadBudget(), dlMeter });
    this.loadProgress = prog;
    // mission asset pack + audio sprites (engine/mission-pack.js, audio/sprite-source.js): when the packs were
    // built (tools/packs/build-packs.mjs) the mission's ~1,000 files arrive as a few archive parts + sprite fetches
    // and every loader is served from memory; without packs this resolves null and the load is exactly as before
    const pack = await openMissionPack(def.id, r.presetName, (f) => prog.stage('lighting', f), dlMeter);
    this.missionPack = pack;
    // early downloads (engine/early-fetch.js): files a later stage will ask for start downloading now, behind what the
    // stages ahead of it wait for, so the link works through the CPU-bound map build (a pack already holds them all)
    dropEarlyFetches(30000);
    earlyFetchSlots(0); // (the HDRI below has the link to itself; one slot while the art libraries load, all from the map build)
    if (!pack) {
      safe(() => earlyFetch(terrainLayerUrls(def.theater || 'temperate', terrainLoadRes(r.presetName, def.theater)), { rank: 0 }), 'early fetch: terrain');
      safe(() => this.hud?.prefetchMission?.(def), 'early fetch: portraits');
      safe(() => this.audio?.prefetchMission?.(def)?.catch?.(() => 0), 'early fetch: sounds');
    }
    this.audio?.setMissionSprites?.(pack ? { mission: def.id, preset: r.presetName } : null, dlMeter);
    prog.stage('lighting');
    // per-mission lighting from the mission file (sun, kelvin, HDRI, fog, LUT — design-spec §2.4)
    if (r.applyMissionLighting) await safeAsync(() => r.applyMissionLighting(def, { assets }), 'lighting');
    else r.setTheater?.(def.theater || 'temperate', def.lighting || null);
    const world = new World({ game: this, scene: r.scene, events: this.events, size: def.size, seed: def.seed ?? CONFIG.sim.seed, mission: def });
    this.world = world;
    world.alarm = new Alarm(world);
    world.debug = this.debug?.flags || null; // ?debug: {invulnerable, noDetect} read by Unit.takeDamage / perception
    const FX = pick(FxMod, 'FX', 'Fx', 'default');
    world.fx = safe(() => (FX ? new FX(world, r.scene) : null), 'fx');

    // x-ray: live commandos only (enemies are never x-rayed)
    r.xrayOrders = () => this.world === world && (this.cameraRig.count ?? 1) === 1 ? this.hud?.cursor?.orderRoots?.() : null;
    r.xrayTargets = () => (this.world === world ? world.commandos.filter((c) => c.alive && c.object3d && !c.inGround && !c.scripted?.noXray).map((c) => c.object3d) : []);
    r.setMapBounds?.(def.size[0], def.size[1]);
    this.cameraRig.reset();
    this.cameraRig.setBounds(def.size[0], def.size[1]);
    this.cameraRig.setApron(null); // set again once the map's scenery apron is built (below)
    this.pendingEnd = null;
    this._endFlags = {};

    // realistic buildings & bridges (art/building-props.js): manifest + this mission's GLBs before the map builds
    // the three art libraries load side by side (perf/download-speed: their downloads and parses overlap instead of
    // waiting on each other; each fills only its own library, and the map build below starts once all three are in,
    // as before). The bar still walks buildings → characters → vehicles, each stage closing when its library is in.
    prog.stage('buildings');
    earlyFetchSlots(1);
    // (+ the raft a Marine carries in his kit: inflated on screen, art/raft-actions.js, it must not wait on its GLB)
    const kitRaft = (def.commandos || []).some((c) => c.role === 'diver' && (spawnInventory('diver', c.inventory, def.campaign || 'BEL').inflatableBoat ?? 0) > 0);
    let vehFrac = 0, vehStage = false;
    const artJobs = [
      safeAsync(() => prepareMissionArt(def, { assets, quality: r.presetName === 'ultra' ? 'ultra' : r.presetName === 'low' ? 'low' : 'default', preset: r.presetName }), 'buildings'),
      // realistic characters (art/unit-model.js): library + squad-aware enemy looks; placeholder capsules on failure
      safeAsync(() => prepareCharacters(def), 'characters'),
      // realistic vehicle library (art/vehicle-model.js): every vehicle type of the mission in the theater paint + its wreck
      safeAsync(() => prepareVehicleArt(def, { assets, quality: r.presetName, extra: [...staticVehicleAssets(def), ...(kitRaft ? ['raft'] : [])], ambient: flyoverAssets(def), canon: VehicleMod.canonicalType,
        onProgress: (d, n) => { vehFrac = d / Math.max(1, n); if (vehStage) prog.stage('vehicles', vehFrac); } }), 'vehicles'),
    ];
    await artJobs[0];
    prog.stage('characters');
    await artJobs[1];
    vehStage = true;
    prog.stage('vehicles', vehFrac);
    await artJobs[2];
    if (this.world !== world) return prog.cancel(), world; // unloaded / replaced while loading
    prog.stage('terrain');
    earlyFetchSlots(MAX_EARLY); // the map build is CPU work: the background downloads have the link
    // the physics module (Rapier, ~1.7 MB): fetched and compiled while the map builds; createPhysics awaits the same load
    loadRapier();
    await paintOnce(); // (the map build and the warm-up frame are long: a loading bar shows where the load is first)
    const build = pick(MapBuilder, 'buildMap', 'buildMission', 'build', 'default');
    // the map builds in slices (engine/slice.js): the same build, the loading screen drawing between them. What it starts
    // loading takes effect once the gate opens — after the steps below, where a synchronous build had returned
    let openGate = null;
    const mapOpts = { theater: def.theater, renderer: r, scene: r.scene, assets, gate: new Promise((ok) => { openGate = ok; }) };
    let handle, dressed = [];
    try {
      handle = MapBuilder.buildMapGen ? await safeAsync(() => runSliced(MapBuilder.buildMapGen(world, def, mapOpts)), 'map-builder')
        : build ? safe(() => build(world, def, mapOpts), 'map-builder') : null;
      if (this.world !== world) { safe(() => handle?.dispose?.(), 'map dispose'); return prog.cancel(), world; } // replaced meanwhile
      this.mapHandle = handle;
      dressed = safe(() => dressStaticVehicles(world, def), 'static vehicles') || []; // parked wagons / aircraft / flak: library models
      safe(() => createFlyovers(world, def, { renderer: r, seed: def.seed ?? CONFIG.sim.seed }), 'flyovers'); // ambient aircraft overhead
      safe(() => createVehicleLamps(r.scene, { preset: r.presetName }), 'vehicle lamps'); // night: real headlamp lights (fixed pool)
    } finally { openGate(); }
    // ground textures, grass and trees build asynchronously (decode + splat + tree workers): wait, bounded
    const ready = this.mapHandle?.ready;
    if (ready) await safeAsync(() => settleWithin(ready, 20000), 'terrain');
    // …but what the gameplay world measures on the art (the trees' branches: gun arcs; library buildings that were
    // still loading; the decks' calibration) is in before play, however slow the rest (a weak machine or a slow link
    // past the 20 s above) — and however slow it is itself: never raced, never a stamp landing mid-game, so a cold link
    // plays the tested run (engine/gameplay-inputs.js; it used to give up after 60 s and play on)
    const gp = this.mapHandle?.gameplayReady;
    if (gp) await safeAsync(() => awaitGameplayInput(gp, 'the gameplay stamps (tree branches, late library buildings, decks)'), 'gameplay stamps');
    // the body solids men path and stand clear of (world/body-clearance.js) are what is drawn: a prop dressed as a
    // library vehicle is measured on its model, so they are measured again here, once every static vehicle's model is
    // in (awaited: the map's own re-stamp ran when the library buildings were in, before or after a vehicle's model —
    // M14's parked lorry was a 2.3 m or a 6.2 m solid depending on which came first)
    if (dressed.length && this.mapHandle?.restampBodySolidsG) {
      // (however long they take — a failed one settles to its placeholder, measured as drawn: engine/gameplay-inputs.js;
      // it used to give up after 60 s and measure a model still loading, the solid then differing from the tested run's)
      await awaitGameplayInput(Promise.allSettled(dressed.map((d) => d.ready)), 'the static vehicles\' models');
      if (this.world !== world) return prog.cancel(), world;
      const owners = new Set(dressed.map((d) => world.structures?.get(d.id)?.owner).filter((o) => o != null));
      await safeAsync(() => runSliced(this.mapHandle.restampBodySolidsG(owners)), 'body solids');
      for (const d of dressed) safe(() => d.merge?.(), 'parked model merge'); // (draw-call cut, after the solids: static-vehicles.js)
      if (this.world !== world) return prog.cancel(), world;
    }
    await nextTask(); // (the steps below start on their own task, not on the one that finished the terrain)
    if (this.world !== world) return prog.cancel(), world; // unloaded / replaced while waiting
    // every climbed ladder measured on the built map, the missing ones built (art/ladder-frame.js)
    this.ladders = await safeAsync(() => runSliced(fitLaddersG(world, r.scene)), 'ladders'); // (a ladder at a time)
    if (this.world !== world) return prog.cancel(), world;
    // ruins waiting for their blast (art/building-props.js prepareDestroy: bunkers, dams): built now, off the scene —
    // their models load while the rest does; the warm-up frame draws them; the blast only moves them into place.
    // On mobile devices, defer ruin staging until blast so unused destroyed GLBs/textures do not inflate initial RAM/VRAM.
    const mobile = isMobileDevice();
    const ruins = [], staged = new Set();
    // (+ the ruins of the buildings a destroy objective names: their blast is the shot too — M11's four rigs)
    const targets = new Set((def.objectives || []).filter((o) => o.type === 'destroy').flatMap((o) => o.targets || []));
    const stageRuins = async () => {
      if (mobile) return;
      for (const it of world.interactables || []) {
        if (staged.has(it)) continue;
        const ud = it.object3d?.userData, tag = it.tag ?? it.spawn?.id ?? it.id;
        // (a target only a mission set-piece can bring down — M19's bridge, `indestructible` to anything but its three
        // charges together: multi_charge — is staged too: its ruin was built in the blast's tick, ~0.7 ms of it)
        const f = !it.destroyed && ((it.destructible && ud?.stageAlways) || targets.has(tag)) ? ud?.prepareDestroy : null;
        const rr = f ? safe(() => f(), 'ruin staging') : null;
        if (rr) { staged.add(it); ruins.push(rr); await nextTask(); } // (a ruin a task: a bunker's wreck is ~100 ms of geometry)
      }
    };
    await stageRuins();
    if (this.world !== world) return prog.cancel(), world;
    // scenery apron past the map edges (art/apron.js): the camera keeps its true footprint inside it at every zoom
    const apron = this.mapHandle?.terrain?.apron;
    if (apron) this.cameraRig.setApron(apron.field.A, apron.range);
    // big static meshes (terrain, apron ring…) → culled spatial chunks: the view draws only the part it sees
    const ck = CONFIG.render.chunking;
    if (ck?.enabled !== false) this.chunkStats = await safeAsync(() => (chunkLargeMeshesG ? runSliced(chunkLargeMeshesG(r.scene, ck)) : chunkLargeMeshes(r.scene, ck)), 'chunking');
    if (this.world !== world) return prog.cancel(), world;
    prog.stage('units');
    safe(() => acceptLateCharacters(def), 'late character library');
    await safeAsync(() => runSliced(this._spawnUnitsG(world, def)), 'spawn'); // (a unit at a time: engine/slice.js)
    if (this.world !== world) return prog.cancel(), world;
    await safeAsync(() => awaitUnitModels(world.entities.filter((e) => e.model?.ready)), 'character bodies');
    // (a clip at a time, the loading screen drawing between them: engine/slice.js)
    this.warmMs = await safeAsync(() => (warmUnitModelsG ? runSliced(warmUnitModelsG(world.entities.filter((e) => e.model?.real))) : warmUnitModels(world.entities.filter((e) => e.model?.real))), 'character grounding');
    // (the rest of the bodies' clip fits: on still screens — the walkthrough's cards — engine/idle-warm.js)
    safe(() => {
      idleWarm.clear();
      // (the walk areas the first tick's plans ask for — the guards' patrol routes, the squad's first orders: first in line)
      for (const u of [...world.commandos, ...world.enemies]) idleWarm.add('walk areas', () => { if (this.world === world) warmAreas(world.grid, u.pathQuery?.() || {}); });
      idleWarm.add('path costs', () => { if (this.world === world) warmPathCosts(world.grid); }); // (the searches' cost layers: the first orders')
      // (the search's rarely run parts, once a page: met first in play they threw its optimized code out mid-tick)
      idleWarm.add('path code', () => { if (this.world === world) warmSearchCode(world.grid); });
      // (the ground a blast's head room re-stamp asks for, a few ms at a time)
      const headroom = () => { if (this.world === world && !MapBuilder.warmHeadroom(world)) idleWarm.add('head room ground', headroom); };
      idleWarm.add('head room ground', headroom);
      queueIdleWarm(world.entities.filter((e) => e.model?.real)); queueAheadModels(world);
      queueContactMarks([...world.commandos, ...world.enemies], idleWarm); // (the first knife kill's landmarks)
    }, 'idle warm queue');
    // vehicles, wrecks, lamps, scorch: shaders + textures + vertex buffers on the GPU now, not on the first pan / wreck swap
    // (+ the vehicles the mission brings on later, e.g. M3's escape truck: drawn now, kept off the scene — VehicleMod.laterVehicleModels)
    const later = safe(() => VehicleMod.laterVehicleModels?.(def), 'later vehicles') || [];
    for (const m of later) r.scene.add(m.root);
    // (their models complete — a covered lorry's canvas and rear straps are built after its GLB, a slice at a time —
    // before their frames are drawn: the straps' programs too)
    const vehReady = [...later, ...world.entities.map((e) => e.model)].map((m) => m?.ready).filter((p) => p && typeof p.then === 'function');
    if (vehReady.length) await safeAsync(() => settleWithin(Promise.all(vehReady), 8000), 'vehicle models');
    // (its programs linked aside first and its frames drawn a share of the scene per task: engine/parallel-compile.js)
    // (the natural rock faces' own program — art/rock-scarp.js, vertex colours — linked first, on tasks of its own)
    await safeAsync(() => this._warmRockFaces(), 'rock face programs');
    this.vehicleWarm = await safeAsync(() => warmVehicleArt(r.renderer, r.scene, r.camera, () => this.cameraRig.render(this.renderer, 0),
      { skipWrecks: mobile, skipFrames: CONFIG.render.warmFrame === false || mobile, precompile: (f) => this._compileAhead(f, { parts: false }) }), 'vehicle warm-up');
    for (const m of later) m.root.removeFromParent();
    // (the boats' underside samples for their rest pose: now, not in the first tick — art/vehicle-model.js warmRest)
    for (const v of world.vehicles) safe(() => v.model?.warmRest?.(), 'boat rest warm-up');
    // (the static solids' avoid masks every stance's plans start from: now, not in the first tick's patrol plans)
    safe(() => warmAvoidMasks(world), 'avoid masks warm-up');
    if (this.world !== world) return prog.cancel(), world;
    // house rules (bodies-design §0.3) + blast/ragdoll physics (§A): Rapier over the finished map, null object on failure
    world.house = resolveHouseRules({ options: this.options, mission: def, tier: tierFromPreset(r.presetName) });
    world.physics = (await safeAsync(() => createPhysics(world, { tier: world.house.physicsTier }), 'physics')) || NULL_PHYSICS;
    // no physics on this machine: play by the rule the null object can honour (saved, so a load keeps it)
    if (world.physics.isNull) world.house.physicsGameplay = false;
    // the men were spawned under the default layer: their house-rule actions follow the one resolved now (drag,
    // takeCharge — a CLASSIC 1998 Sapper must not keep SHADOW SIX's takeCharge)
    for (const c of world.commandos) c.refreshAbilities?.();
    if (this.world !== world) { world.physics.dispose(); return prog.cancel(), world; }
    this.physicsVisuals = safe(() => new PhysicsVisuals(world, r.scene), 'physics visuals');
    world.marks = safe(() => new BlastMarks(world, r.scene), 'blast marks'); // craters / scorch (saved, visual only)
    world.blood = safe(() => new BloodSystem(world, r.scene), 'blood'); // pools, spatter, stains, smears (saved, visual only)
    const trails = world.terrain?.terrain?.trails;
    if (trails && world.blood) trails.onStep = (e) => world.blood?.onStep(e); // bloody boot prints on the real footfalls
    // first-hit hitch: compile the stain / spatter programs now (bounded; a slow driver just finishes later)
    if (world.blood?.warm) await safeAsync(() => settleWithin(world.blood.warm(r.renderer, r.camera), 4000), 'blood warm-up');
    if (world.marks?.warm) await safeAsync(() => settleWithin(world.marks.warm(r.renderer, r.camera), 4000), 'blast marks warm-up'); // crater decal program + atlas
    if (world.fx?.vfx?.warm) await safeAsync(() => settleWithin(world.fx.vfx.warm(r.renderer, r.camera), 4000), 'vfx warm-up'); // smoke / fire / debris programs
    // the blood's drawn layers come from a lazily loaded module: in the scene by now, whatever the network and the
    // machine's speed (the warm-up frame below raced them: the wind particles and the fish joined the scene before or
    // after them, depending on how long the warm-ups above took)
    if (world.blood?.layersReady) await safeAsync(() => settleWithin(world.blood.layersReady, 4000), 'blood layers');
    // what the map builds on its first frame (the dam's water: rays down its face and a flow bake, ~1.7 s on M3), now,
    // a slice at a time; the warm-up frame below is that first frame and puts it in the scene as it always did
    if (this.mapHandle?.prepareG) await safeAsync(() => runSliced(this.mapHandle.prepareG()), 'map first-frame build');
    if (this.world !== world) return prog.cancel(), world;
    // the mission's own scenery (its script's `visuals`: M11's ramps, portals and oil crater, M12's platform…): built
    // now, before the warm-up frame below draws the map — not by the script's first run on the first tick of play (its
    // textures still loading: dark surfaces for the first frames), and not after the warm-up either (its programs then
    // compiled during play, the first time the camera saw them: M11's crater wellhead, a 167 ms frame in video mode).
    // The script finds it built (missions/setpieces.js; idempotent, no sim state)
    // Track each structure's Y before script.visuals() so structures lifted onto raised plateaus/terraces (M5 summit,
    // M8 plateau, M10 shelf, M11 mesa, M12 rooftops, M21 castle terraces, E7 ridge) automatically re-stamp visual nav,
    // standing solids, body solids and low surfaces at their real lifted elevation.
    const yBeforeVisuals = new Map();
    for (const s of world.structures?.values?.() || []) if (s?.object3d && s.owner != null) yBeforeVisuals.set(s.owner, s.object3d.position.y);
    await safeAsync(() => def.script?.visuals?.(world), 'mission visuals'); // (may be a sliced job: M21's castle)
    if (this.world !== world) return prog.cancel(), world;
    await safeAsync(() => this._warmRockFaces(), 'rock face programs'); // (M8 / M10 / M11's scarps: the visuals' own)
    // (and the ruins of what those visuals swapped in — M21's V2s, a library model in place of the placeholder: their
    // wrecks were built, their models fetched, in the second blast's tick)
    await stageRuins();
    if (this.world !== world) return prog.cancel(), world;
    // what that art drew in place of a structure's placeholder (`userData.artSwapped`: M21's masonry over its levels'
    // rock) or lifted onto a raised level is what units collide with and stand on: measured again (map-builder restampStandingG)
    // (measured once all of it is drawn: a library model swapped in may still be loading — M21's V2s over a slow link
    // were measured with nothing drawn yet, and played unstamped: engine/gameplay-inputs.js)
    const artReady = [...(world.structures?.values?.() || [])].map((s) => s?.object3d?.userData?.artSwapped && s.object3d.userData.artReady).filter((p) => p && typeof p.then === 'function');
    if (artReady.length) await safeAsync(() => awaitGameplayInput(Promise.allSettled(artReady), 'the mission art\'s library models'), 'mission art');
    if (this.world !== world) return prog.cancel(), world;
    const swapped = new Set(
      [...(world.structures?.values?.() || [])]
        .filter((s) => s?.owner != null && (s.object3d?.userData?.artSwapped || (s.object3d && Math.abs(s.object3d.position.y - (yBeforeVisuals.get(s.owner) ?? 0)) > 0.1)))
        .map((s) => s.owner),
    );
    if (swapped.size && this.mapHandle?.restampStandingG) await safeAsync(() => runSliced(this.mapHandle.restampStandingG(swapped)), 'standing visuals');
    if (this.world !== world) return prog.cancel(), world;
    // (and what a model builds on its first update: `model.prepare(entity)` — the cable car's line)
    for (const e of world.entities) if (typeof e.model?.prepare === 'function') safe(() => e.model.prepare(e), 'model prepare');
    // every pass's programs for everything on the map (shadow depth, AO normals, mirror, x-ray variants): compiled now,
    // not as first-sight hitches when the camera reaches them during play
    if (ruins.length) await safeAsync(() => settleWithin(Promise.all(ruins.map((rr) => rr.ready)), 8000), 'ruins');
    if (this.world !== world) return prog.cancel(), world;
    await paintOnce();
    if (this.world !== world) return prog.cancel(), world;
    // (+ a dig site and a shovel where the Green Beret stands: art/shovel-dig.js keeps their programs from then on)
    const gb = world.commandos.find((c) => c.role === 'greenberet');
    const dig = gb ? safe(() => digWarmObjects(gb.x, gb.z, (world.groundY?.(gb.x, gb.z) || 0) + (gb.y || 0)), 'dig warm-up') : null;
    safe(() => world.blood?.layers?.pools?.warmMesh?.(), 'blood pools warm-up'); // (drawn by the warm-up frame only)
    safe(() => this.selection?.noise?.prewarm?.(), 'noise ring warm-up'); // (the first running step's ring)
    safe(() => this.selection?.prewarmBcd?.(world), 'BCD overlay warm-up'); // (the first puppet's disc, the first knock-out's arc)
    const wireWarm = safe(() => this.mapHandle?.wire?.warmObjects?.(), 'wire warm-up') || []; // (a cut's flaps and hollow)
    // (+ the raft deflated / inflating and the strapped pack, where the Marine can inflate or pack one: art/raft-actions.js)
    const diver = world.commandos.find((c) => c.role === 'diver'), rv = world.vehicles.find((v) => v.vehicleType === 'raft') || diver;
    const raftWarm = rv && (kitRaft || world.vehicles.some((v) => v.vehicleType === 'raft'))
      ? await safeAsync(() => raftWarmObjects({ x: rv.x, z: rv.z, y: world.groundY?.(rv.x, rv.z) || 0 }), 'raft warm-up') : null;
    if (this.world !== world) { safe(() => raftWarm?.done(), 'raft warm-up'); return prog.cancel(), world; }
    // (+ the Spy's take and dressing props: her caps as loose props, the officer's cap, U's bundle — art/spy-actions.js)
    const spyWarm = safe(() => spyWarmObjects(world), 'spy warm-up');
    // (+ what the mission puts on later — a look its script gives buildings at a blast, M16's ruined wing: the def's
    // `warmObjects(world)` → {objects, done}, drawn in this frame only)
    const missionWarm = safe(() => def.warmObjects?.(world), 'mission warm-up');
    // (+ a fuel blast's flying drum shell: render/vfx warmObjects)
    const vfxWarm = def.size ? safe(() => world.fx?.vfx?.warmObjects?.(def.size[0] / 2, def.size[1] / 2), 'vfx hero warm-up') : null;
    // (+ the ambient aircraft, built at load: shown over the middle of the map for the warm-up frame — render/flyovers.js)
    if (world.flyovers?.ready) await safeAsync(() => settleWithin(world.flyovers.ready, 4000), 'flyover models');
    const flyWarm = def.size ? safe(() => world.flyovers?.warmShow?.(def.size[0] / 2, 20, def.size[1] / 2), 'flyover warm-up') : null;
    // (+ a wreck's scorch decal in the ground-decal scene, where wrecks draw it — art/vehicle-model.js)
    const scorchWarm = def.size && r.decalScene ? safe(() => vehicleDecalWarm(), 'scorch warm-up') : null;
    if (scorchWarm) { scorchWarm.position.x = def.size[0] / 2; scorchWarm.position.z = def.size[1] / 2; r.decalScene.add(scorchWarm); }
    // a material drawn by plain and instanced meshes alike: its own variant for the instanced ones (no program
    // re-derived at every switch between the two kinds — engine/program-variants.js)
    safe(() => splitInstancedMaterials(r.scene), 'instanced material variants');
    // (+ the burnt look of every destructible without a modelled wreck: a copy drawing its materials' charred variants —
    // art/wreck-char.js — so a blast links no program; after the instanced split, whose variants it chars)
    // (and its wrecked shape, art/char-ruin.js: built off the scene now, a structure a task — the blast only swaps it in)
    safe(() => resetCharSpots(world), 'char spots');
    const charWarm = [];
    if (!mobile) {
      for (const it of world.interactables || []) {
        if (!it.destructible || it.destroyed || it.wreckLook?.() !== 'char') continue;
        const ruin = safe(() => it.prepareCharWreck?.(), 'char ruin');
        const c = safe(() => charWarmClone(it.object3d, { double: !!ruin?.double }), 'char warm-up');
        if (c) charWarm.push(c);
        if (ruin) charWarm.push(...(safe(() => ruin.warm(), 'char ruin warm-up') || []));
        await nextTask();
        if (this.world !== world) return prog.cancel(), world;
      }
    }
    if (CONFIG.render.warmFrame !== false && !mobile) {
      // Prime the working steel with the existing all-map frame. The
      // next copy shares the buffers and programs, including shadows.
      const setter = world.commandos.find(u=>u.role==='sapper' && u.has('bearTrap'));
      const steel = setter && safe(() => makeBearTrap({compact:true}), 'trap warm-up');
      if (steel) steel.position.set(setter.x, world.groundY(setter.x,setter.z), setter.z);
      const extra = [...ruins.flatMap((rr) => rr.roots), ...(dig?.objects || []), ...wireWarm, ...(steel ? [steel] : []), ...(raftWarm?.objects || []), ...(spyWarm?.objects || []), ...(missionWarm?.objects || []), ...(vfxWarm?.objects || []), ...charWarm];
      const xray = [...(dig?.xray || []), ...(raftWarm?.xray || []), ...(spyWarm?.xray || [])];
      const frame = () => this._warmFrame(extra, xray, 'world'), close = () => this._warmFrame(extra, xray, 'close');
      // the driver links the frames' programs aside first (engine/parallel-compile.js): the frames themselves never wait
      this.warmCompile = await safeAsync(() => this._compileAhead(frame, { parts: true, extra }), 'program warm-up (parallel compile)');
      // (`all`: its submerged-mask, trail and ripple passes render their own scenes — warm-ups too: skipped in the probe)
      if (this.world === world) await safeAsync(() => this._compileAhead(close, { all: true }), 'program warm-up, close-ups (parallel compile)');
      // (the whole-map frame drawn a share of the scene per task: engine/parallel-compile.js framesInParts; the men's
      // close-up / stained passes once, on a task of their own)
      const tw = performance.now();
      if (this.world === world) await safeAsync(() => this._framesInParts(frame, extra), 'program warm-up frame');
      if (this.world === world) { await nextTask(); safe(() => close(), 'program warm-up close-ups'); }
      this.warmFrameMs = Math.round(performance.now() - tw);
      steel?.userData.cover.userData.mat.dispose();
    }
    for (const o of wireWarm) o.userData.warmDispose?.();
    for (const c of charWarm) c.removeFromParent?.();
    charWarm.length = 0;
    safe(() => dig?.done(), 'dig warm-up');
    safe(() => raftWarm?.done(), 'raft warm-up');
    safe(() => spyWarm?.done(), 'spy warm-up');
    safe(() => missionWarm?.done?.(), 'mission warm-up');
    safe(() => vfxWarm?.done?.(), 'vfx hero warm-up');
    safe(() => flyWarm?.done(), 'flyover warm-up');
    scorchWarm?.removeFromParent();
    if (this.world !== world) return prog.cancel(), world;
    await safeAsync(() => world.fx?.prescan?.(), 'fx scan'); // chimneys, drums, mission fx: now, not in the first tick of play
    if (this.world !== world) return prog.cancel(), world;
    prog.stage('finish');
    world.objectives = createObjectives(def.objectives || []);
    if (!world.extraction) world.extraction = def.extraction || null;
    world.stats.startTime = world.time;
    world.rebuildSpatial();
    for (const e of world.entities) e.snap?.();

    const cs = def.cameraStart || world.commandos[0] || { x: def.size[0] / 2, z: def.size[1] / 2 };
    // §2.3 mission start: cameraStart {x, z, zoom} (zoom defaults to 1×)
    this.cameraController.setZoom(def.cameraStart?.zoom || CONFIG.camera.defaultZoom);
    this.cameraController.centerOn(cs.x, cs.z);
    this.selection.attach(world);
    this.input.reset?.();
    const first = world.commandos.find((c) => c.alive);
    if (first) this.input.select([first]);
    this.accumulator = 0;
    // (the mission's own scenery was built before the warm-up frame: see 'mission visuals' above)
    // (the ladders measured again over that scenery — what _laddersFrame did on the first tick of play — sliced)
    if (def.script?.visuals && this.ladders) {
      safe(() => this.ladders.dispose(), 'ladders dispose');
      this.ladders = (await safeAsync(() => runSliced(fitLaddersG(world, r.scene)), 'ladders')) || null;
      if (this.ladders) this.ladders.late = true;
    }
    if (this.world !== world) return prog.cancel(), world;
    // every texture loading in the background (engine/texture-memory.js: the dressing / castle / pavement finishes made
    // by the scans above) decoded and compressed before the loading screen goes: none draws empty in the first view
    const tt = performance.now(), tn = texturesLoading();
    if (tn) await safeAsync(() => texturesLoaded(20000), 'textures');
    this.textureWait = { textures: tn, ms: Math.round(performance.now() - tt) };
    if (this.world !== world) return prog.cancel(), world;
    // the first frame itself (the start view, its LODs, the selection, the cones): whatever program it still lacks is
    // linked aside now, not in that frame (engine/parallel-compile.js; a render with dt 0 advances nothing)
    if (CONFIG.render.warmFrame !== false) await safeAsync(() => this._compileAhead(() => this.render(0, 1, true)), 'first frame programs');
    // every program linked by the warm-ups above but not drawn yet (the effects', compiled ahead: the first blast's fire
    // pass, its smoke) has its first use now, not in the frame of the first effect that draws with it (render-only)
    if (CONFIG.render.warmFrame !== false && !mobile && this.world === world) this.firstUses = await safeAsync(() => firstUseAll(r.renderer), 'program first use');
    if (this.world !== world) return prog.cancel(), world;
    const lp = prog.done();
    // the world is built: free what earlier missions loaded and this one does not use (GPU textures, templates…)
    sessionCache.settle();
    // what the first view does not draw is uploaded a few textures per frame during the briefing (desktop only: on mobile
    // unified RAM, keep off-screen textures un-uploaded until the camera actually views them to prevent OOM on heavy maps)
    this.textureWarmer ||= new TextureWarmer(r.renderer);
    this.textureWarmer.clear();
    if (!mobile) this.textureWarmer.add(r.scene);
    // close any remaining un-uploaded ImageBitmaps on hidden LODs, staged ruins, and off-scene templates
    releaseIdleBitmaps(r.scene);
    this.lastLoad = { id: def.id, preset: r.presetName, ...lp };
    // Capture clean tick-0 snapshot + listener baselines so Debug Video / replay can reset in place without reloading
    world._irreversibleVisual = false;
    world._dirtyT0 = false;
    this._t0SubsLen = world._subs.length;
    this._t0BelLen = world._belSubs.length;
    this._t0Difficulty = this.difficulty ?? null;
    this._t0DebugSig = this.debug?.defOptionsSig?.() ?? '';
    this._t0WorldKeys = new Set(Object.keys(world));
    this._t0SnapJson = safe(() => JSON.stringify(snapshot(this)), 't0 snapshot') || null;
    if (!this.manualTick) console.info(`[load] ${def.id} (${r.presetName}): ${(lp.bytes / 1e6).toFixed(1)} MB in ${lp.files} files, ${(lp.ms / 1000).toFixed(1)} s`);
    this._setState('briefing');
    resumeHdTextures(); // (full-size textures queued — by this load or the menu's diorama — once the loading screen is down)
    this.hud?.onMissionLoaded?.(world, def);
    this.events.emit('mission:loaded', { mission: def, world });
    return world;
  }

  /**
   * One frame of the whole map (load time): the frame camera keeps the game's orientation with its frustum widened to
   * the map and a margin, the sun shadow fitted to the whole map, the characters all on screen, the water mirror
   * updated for it. Every material then acquires its programs in every pass now (three compiles on first use).
   * Restores the view; the next real frame refits everything. `only`: 'world' the whole-map frame alone (drawn in
   * parts at load: engine/parallel-compile.js framesInParts), 'close' the characters' close-up / stained passes and the
   * render-to-texture warms alone (once: they draw the men only — repeated per part they were most of each part's
   * cost); both by default. @returns {number} ms
   */
  _warmFrame(extra = [], xrayExtra = [], only = null) {
    const t0 = performance.now(), r = this.renderer, rig = this.cameraRig, def = this.missionDef, w = this.world;
    let restoreWarm = null;
    if (!r.camera || !w || !def?.size) return 0;
    const [W, D] = def.size, m = 12, cam = rig.mainCamera, saved = cam.clone();
    cam.copy(rig.active?.camera || cam);
    cam.updateMatrixWorld();
    const v = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [-m, W + m]) for (const z of [-m, D + m]) for (const y of [-3, 24]) {
      v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    cam.left = x0; cam.right = x1; cam.bottom = y0; cam.top = y1; cam.zoom = 1; cam.clearViewOffset?.();
    cam.updateProjectionMatrix();
    const corners = (y) => [[-m, -m], [W + m, -m], [W + m, D + m], [-m, D + m]].map(([x, z]) => ({ x, y, z }));
    const scene = r.scene, autoMW = scene.matrixWorldAutoUpdate, few = [], lods = [], seen = new Set();
    // (`extra`: objects kept off the scene until something happens — staged ruins: drawn in this frame only)
    for (const o of extra) scene.add(o);
    try {
      safe(() => charactersFrame(cam, 40), 'warm characters'); // all on screen, the zoom-1 LOD
      // (the water's mirror waits for this frame's one world-matrix update below, as in Game.render: drawn inside the
      // terrain frame it updated the whole scene's matrices once more per part — before the first Game.render of a
      // fresh water system nothing had set mirrorLater)
      const ws = w.water?.system;
      if (ws) ws.mirrorLater = true;
      safe(() => this.mapHandle?.frame?.(0, cam), 'warm terrain / water');
      r.fitShadowToView({ groundFootprint: corners });
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      // programs are acquired before the instance count matters: one instance each (grass, trees, clutter…) keeps the
      // whole-map frame light on a phone GPU. Bounds a cull computes during this frame (the shadow reach test asks for
      // an instanced mesh's box lazily) would cover that one instance and be kept: the instanced grass, trench pieces,
      // tents and hedgehogs then lost their shadows whenever it was off screen. Bounds not computed yet go back to
      // unset with the count, and are computed over every instance the next time a cull asks.
      const oneInstance = (o) => {
        if (o.boundingBox === null) few.push(o, 'boundingBox', null);
        if (o.boundingSphere === null) few.push(o, 'boundingSphere', null);
        few.push(o, 'count', o.count); o.count = 1;
      };
      scene.traverse((o) => {
        if (o.isInstancedMesh && o.count > 1) oneInstance(o);
        else if (o.geometry?.isInstancedBufferGeometry && o.geometry.instanceCount > 1) { few.push(o.geometry, 'instanceCount', o.geometry.instanceCount); o.geometry.instanceCount = 1; }
        // what stays hidden until something happens (`userData.warmShow`: the M3 dam's burst, a ruin waiting for its
        // blast, blood decals before the first wound) is drawn in this frame too: its programs exist before it first
        // shows (the blast is the shot in video mode)
        if (o.userData?.warmShow) {
          if (!o.visible) { few.push(o, 'visible', false); o.visible = true; }
          if (o.isInstancedMesh && o.count === 0) oneInstance(o);
        }
        // every level of detail of the characters and of the buildings (the director zooms in and out: each LOD's own
        // program variants — M12's flat-roofed rows: LOD1/LOD2 without the vertex colours of LOD0, compiled in play)
        if (!o.visible && /^(LOD|lod)\d$/.test(o.name)) lods.push(o);
      });
      // (one of each program signature among them: programSignature)
      scene.traverseVisible((o) => { if (o.isMesh) seen.add(programSignature(o)); });
      for (const g of lods) {
        const dup = [];
        let fresh = false;
        for (const o of drawnMeshes(g)) { const k = programSignature(o); if (seen.has(k)) dup.push(o); else { seen.add(k); fresh = true; } }
        if (!fresh) continue;
        few.push(g, 'visible', false); g.visible = true;
        for (const o of dup) { few.push(o, 'visible', true); o.visible = false; }
      }
      // (the ground decals' scene too: the selection's noise rings…)
      r.decalScene?.traverse((o) => { if (o.userData?.warmShow && !o.visible) { few.push(o, 'visible', false); o.visible = true; } });
      // (and the decoy's refraction pass, in the composer: its copies and its shell draw, a few pixels each)
      const refr = this.selection?.decoyWaves?.pass;
      if (refr) { few.push(refr, 'warm', false); refr.warm = true; }
      // a vision cone (one guard's: the cones come and go with video mode's steps) and the selection's path line
      // (the cones are made by the first frame that draws one: at load none has run yet — made here, or the warm cone was
      // never drawn and the first cone of play compiled its program: M14's walkthrough at t≈8, its first step shows none)
      const cones = this._ensureCones(), forced0 = cones?.forced, foe = w.enemies.find((e) => e.alive && e.vision);
      if (cones && 'forced' in cones && foe) { cones.forced = new Set([foe]); cones.deferForced = false; safe(() => cones.update(), 'warm cone'); cones.deferForced = true; }
      const path = safe(() => this.selection?._pathLine?.(0), 'warm path');
      if (path) path.visible = true; // (made once, hidden again below: shown on every call — a warm-up frame runs in parts)
      // (and a selection ring with its x-ray ghost: the ghost draws only while the selected man is wholly hidden — the
      // Marine under water, M19's dive — so its program came first mid-play; XRayPass draws it here with the path's)
      const ringNew = !this.selection?.rings?.[0], ring = safe(() => this.selection?._ring?.(0), 'warm ring'), ringGhost = ring?.children?.[0];
      if (ring) { few.push(ring, 'visible', ringNew ? false : ring.visible); ring.visible = true; }
      if (ringGhost) { few.push(ringGhost, 'visible', ringGhost.visible); ringGhost.visible = true; }
      // (and the x-ray pass over `xrayExtra` too: props carried on a man, the shovel, draw their own silhouette variant)
      const xt = r.xrayTargets;
      if (xrayExtra.length) r.xrayTargets = () => [...(xt?.() || []), ...xrayExtra];
      restoreWarm = () => {
        r.xrayTargets = xt;
        if (path) path.visible = false;
        if (cones && 'forced' in cones && foe) { cones.forced = forced0; safe(() => cones.update(), 'warm cone'); }
      };
      if (only !== 'close') {
        // (the kit batches' instanced programs; the close-ups below draw the kit meshes themselves: clean and stained)
        safe(() => kitBegin(scene, true), 'warm kit batches'); // (and the kit meshes' own programs: keep)
        try {
          safe(() => w.water?.system?.renderMirror?.(), 'warm water mirror'); // (deferred by Game.render's mirrorLater)
          // (the shadow casters' depth variants assigned over what this frame shows — hidden LODs, staged ruins — not
          // over the last scan's: engine/program-variants.js; each variant links its depth program in this frame)
          r._variantScan = -1;
          r.render(0);
        } finally { kitEnd(); }
      }
      if (only === 'world') return Math.round(performance.now() - t0); // (the finally below restores)
      // the men again with blood on them (blood/stains.js: the stained variant of every character material compiles at
      // the first wound — a kill in video mode): only their subtrees and the lights (the same light set), every LOD;
      // then close up, clean and stained (the director's close shots: the full-detail LOD and the small kit — mess
      // tins, rolled Zeltbahns, pouches — that humanoid-real's applyLOD hides zoomed out, with its AO prepass draw)
      safe(() => {
        const units = w.entities.filter((e) => e.model?.root && e.alive !== false);
        if (!units.length) return;
        const stains = w.blood?.layers?.stains;
        const tops = new Set(), hid = [];
        for (const u of units) { let t = u.model.root; while (t?.parent && t.parent !== scene) t = t.parent; if (t?.parent === scene) tops.add(t); }
        const lit = (top) => { let l = false; top.traverse((o) => { if (o.isLight) l = true; }); return l; };
        for (const top of scene.children) if (top.visible && !tops.has(top) && !top.isLight && !lit(top)) { top.visible = false; hid.push(top); }
        const stained = () => { const undo = stains?.preview?.(units); if (undo) try { r.render(0); } finally { undo(); } };
        const dup = [];
        // The whole-map camera is orthographic. Even at 400 px/m that
        // selects tactical LOD0 without the portrait materials. Link
        // those once for a knife pair in the existing desktop pass.
        // Otherwise the first strike links both men's close variants.
        const attacker = stains && w.commandos.find(u => u.alive && u.has?.('knife'));
        const target = attacker && w.enemies.find(e => e.alive && e.soldierType === 'soldier');
        const models = target ? [attacker.model?.real, target.model?.real] : [];
        try {
          stained();
          charactersFrame(cam, 400);
          for (const real of models) real?._portraitPreview?.(true);
          scene.updateMatrixWorld();
          for (const top of tops) for (const o of drawnMeshes(top)) { const k = programSignature(o); if (seen.has(k)) { o.visible = false; dup.push(o); } else seen.add(k); }
          r.render(0);
          stained();
        } finally {
          for (const o of dup) o.visible = true;
          for (const real of models) safe(() => real?._portraitPreview?.(false), 'restore portrait');
          for (const t of hid) t.visible = true;
          charactersFrame(cam, 40);
        }
      }, 'warm close-up / stained characters');
      // the water's mask of a submerged man (the Marine diving: its own override programs)
      safe(() => {
        const sys = w.water?.system, diver = w.commandos.find((c) => c.role === 'diver') || w.commandos[0], root = diver?.model?.root;
        if (!sys?.renderSubmergedMask || !root) return;
        sys.setSubmerged([{ root, sel: false, x: root.position.x, y: root.position.y, z: root.position.z }]);
        try { sys.renderSubmergedMask(r.renderer, { width: 256, height: 144 }); } finally { sys.setSubmerged(null); }
      }, 'warm submerged mask');
      // render-to-texture programs of the map's systems (footprint trails, water ripples)
      safe(() => w.terrain?.terrain?.trails?.warm?.(), 'warm trails');
      safe(() => w.water?.system?.ripples?.warm?.(), 'warm ripples');
    } finally {
      for (let i = few.length - 3; i >= 0; i -= 3) few[i][few[i + 1]] = few[i + 2];
      safe(() => restoreWarm?.(), 'warm restore');
      for (const o of extra) scene.remove(o);
      scene.matrixWorldAutoUpdate = autoMW;
      cam.copy(saved);
      cam.updateProjectionMatrix();
    }
    return Math.round(performance.now() - t0);
  }

  /**
   * Compile the programs a warm-up frame will use without freezing the page: `frame` runs once as a probe (its new
   * programs are created and linked by the driver in parallel; their draws skipped), the wait polls between tasks
   * (engine/parallel-compile.js). The caller then draws the frame for real. Without KHR_parallel_shader_compile: no-op.
   * @param {() => void} frame synchronous, repeatable (it restores what it changes)
   */
  _compileAhead(frame, { cancelled = () => !this.building, always = false, parts = false, extra = null, all = false } = {}) {
    if (this._warmReload && this.building && !always) return Promise.resolve(null);
    const r = this.renderer;
    // (`parts`: a whole-map frame, probed a share of the scene at a time: engine/parallel-compile.js framesInParts;
    // `extra`: what the frame adds to the scene for itself — staged ruins… — split among the parts too)
    // (`all`: a frame of warm-up draws only — its own render-to-texture scenes too — every draw may be skipped)
    return compileAhead(r.renderer, frame, { scenes: [r.scene, r.decalScene, r.overlayScene], composer: r.composer, cancelled, scene: parts ? r.scene : null, extra, all });
  }

  /**
   * The natural rock faces and tops (art/rock-scarp.js scarpMaterial: vertex colours, their own anti-tiling; capMaterial:
   * the rock drawn from both sides — programs the map's other materials do not share) linked before the first warm-up
   * frame, on tasks of their own: the frame drawn with those meshes alone, probed (engine/parallel-compile.js,
   * `blocking`: without KHR_parallel_shader_compile too), each first use a task later. Without it the programs linked
   * inside the first part of the first whole-map frame (cliffs verify r1: E05's 330 ms task grew to 480 ms). Nothing to
   * do once linked. Render-only.
   */
  async _warmRockFaces() {
    const r = this.renderer, gl = r?.renderer;
    if (!gl || CONFIG.render.warmFrame === false) return;
    const mine = new Set();
    r.scene.traverse((o) => { if (o.isMesh && o.visible && /~(scarp|cap)$/.test(o.material?.name || '') && !gl.properties.get(o.material)?.currentProgram) mine.add(o); });
    if (!mine.size) return;
    const restore = [];
    r.scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
      restore.push([o, o.visible, o.frustumCulled]);
      if (mine.has(o)) o.frustumCulled = false; else o.visible = false;
    });
    try {
      await compileAhead(gl, () => this.cameraRig.render(this.renderer, 0), { scenes: [r.scene, r.decalScene, r.overlayScene], composer: r.composer, blocking: true, textures: false });
    } finally {
      for (const [o, v, fc] of restore) { o.visible = v; o.frustumCulled = fc; }
      if (gl.shadowMap) gl.shadowMap.needsUpdate = true;
    }
  }

  /** A whole-map warm-up frame drawn for real, a share of the scene per task (engine/parallel-compile.js). */
  _framesInParts(frame, extra = null) {
    return framesInParts(this.renderer.scene, frame, { extra });
  }

  /** Spawn commandos (with BEL first-aid kit rule), enemies and vehicles from the mission def. */
  _spawnUnits(world, def) { return runSync(Game.prototype._spawnUnitsG.call(this, world, def)); }

  /** _spawnUnits as a sliced job (engine/slice.js): the same spawns in the same order, pausing between units. */
  *_spawnUnitsG(world, def) {
    const roles = (def.commandos || []).map((c) => c.role);
    const medic = firstAidCarrier(roles);
    for (const spawn of def.commandos || []) {
      // keep `inventory` absent when the mission gives none (→ typical kit); otherwise it is the
      // mission's exact extras on top of the fixed kit (items.js spawnInventory)
      const s = { ...spawn, campaign: world.campaign, inventory: spawn.inventory ? { ...spawn.inventory } : undefined };
      // BEL: one 6-dose first-aid kit per mission, carried by Driver → Spy → Sniper (first present).
      if (s.role === medic && s.inventory?.firstAid === undefined && def.firstAid !== false) {
        s.inventory = { ...(s.inventory || defaultInventory(s.role)), firstAid: FIRST_AID_DOSES };
      }
      const c = new Commando(placed(world, s));
      world.add(c);
      // §7.3 `hideout`: he starts inside that structure's door, hidden from the first tick (M12 GB and Sniper)
      if (spawn.hideout) admitAtSpawn(world, c, spawn.hideout);
      // §7.3 `stance: 'crawl'`: the mission starts him prone (already down: no stance-change lockout)
      if (spawn.stance === 'crawl') { c.setStance('crawl'); c._stanceT = 0; }
      if (due()) yield;
    }
    for (const spawn of def.enemies || []) { world.add(new Enemy(placed(world, spawn))); if (due()) yield; }
    const Vehicle = pick(VehicleMod, 'Vehicle', 'default');
    const createVehicle = pick(VehicleMod, 'createVehicle');
    world.vehicleFactory = (spawn) => (createVehicle ? createVehicle(spawn) : new Vehicle(spawn));
    for (const spawn of def.vehicles || []) {
      safe(() => world.spawnVehicle(spawn.vehicleType || 'truck', spawn), 'vehicle');
      if (due()) yield;
    }
  }

  /** Dispose the current world and all per-mission render objects. */
  unloadMission() {
    this.renderer?.clearCurves?.();
    // keep the shader programs warm: the next mission's first frame reuses them (engine/program-keeper.js)
    if (this.world) deferMaterialDisposal();
    this.events?.dropLate?.(); // (the visual handlers still waiting for a draw: their world is going)
    this.textureWarmer?.clear();
    clearGeometryUploads();
    safe(() => this.cones?.dispose?.(), 'cones dispose');
    this.cones = null;
    this.selection.detach();
    this._queue = [];
    if (this.world) {
      // chunk rows first (engine/chunking.js): the map's dispose takes the chunked meshes out of the scene
      safe(() => releaseAllChunks(this.renderer.scene), 'chunk rows');
      safe(() => releaseUnloadTextures(), 'module textures'); // GPU copies of session-long module textures
      safe(() => this.mapHandle?.dispose?.(), 'map dispose');
      safe(() => this.ladders?.dispose?.(), 'ladders dispose');
      this.ladders = null;
      safe(() => this.world.fx?.dispose?.(), 'fx dispose');
      safe(() => this.physicsVisuals?.dispose?.(), 'physics visuals dispose');
      safe(() => this.world.marks?.dispose?.(), 'blast marks dispose');
      safe(() => this.world.blood?.dispose?.(), 'blood dispose');
      this.physicsVisuals = null;
      safe(() => releaseRaftActions(this.world), 'release raft');
      this.world.dispose();
      idleWarm.clear();
      safe(() => releaseCharacters(), 'characters dispose');
      safe(() => releaseVehicles(), 'vehicles dispose');
      // Anything the map builder added directly to the scene (terrain, props) is removed here.
      const keep = new Set(['sun', 'hemi']);
      for (const o of [...this.renderer.scene.children]) {
        if (keep.has(o.name) || o === this.renderer.sun.target || o.userData?.persistent) continue;
        this.renderer.scene.remove(o);
        o.traverse?.((n) => {
          n.geometry?.dispose?.();
        });
      }
    }
    this.world = null;
    this.mapHandle = null;
    this._t0SnapJson = null;
  }

  /**
   * Reset the currently loaded mission back to pristine tick 0 IN PLACE, reusing the loaded static scene, terrain,
   * water, buildings, textures, shaders, and spatial chunks instead of tearing down and reloading the mission.
   * Returns false if no tick-0 snapshot is available, difficulty / def-transform debug options changed, or an
   * irreversible visual mutation occurred (destroyed building/prop or cut barbed wire), signalling the caller to
   * fall back to a warm full reload.
   * @returns {boolean}
   */
  resetMissionInPlace() {
    const w = this.world, def = this.missionDef;
    if (!w || !def || !this._t0SnapJson || w._irreversibleVisual) return false;
    if ((this.difficulty ?? null) !== this._t0Difficulty) return false;
    if ((this.debug?.defOptionsSig?.() ?? '') !== this._t0DebugSig) return false;

    const resetViewAndSelection = () => {
      this._queue = [];
      this.accumulator = 0;
      this.pendingEnd = null;
      this._endFlags = {};
      this.playerPaused = false;
      this.cameraRig.reset();
      this.cameraRig.setBounds(def.size[0], def.size[1]);
      const apron = this.mapHandle?.terrain?.apron;
      if (apron) this.cameraRig.setApron(apron.field.A, apron.range);
      const cs = def.cameraStart || w.commandos[0] || { x: def.size[0] / 2, z: def.size[1] / 2 };
      this.cameraController.setZoom(def.cameraStart?.zoom || CONFIG.camera.defaultZoom);
      this.cameraController.centerOn(cs.x, cs.z);
      this.input.reset?.();
      const first = w.commandos.find((c) => c.alive);
      if (first) this.input.select([first]);
    };

    // Fast path: mission is already at pristine tick 0 (e.g. clicking Video right after mission load)
    if (w.tick === 0 && w.time === 0 && !w._dirtyT0 && !this.pendingEnd && !w.scriptFail && !this._queue.length && !w.setpieces?.started) {
      this.events?.dropLate?.();
      resetViewAndSelection();
      return true;
    }

    let snap;
    try { snap = JSON.parse(this._t0SnapJson); } catch { return false; }
    if (!snap?.world) return false;
    // restoreWorld assumes the original mission was built first. A consumed
    // pickup or exploded fuel drum needs its missing model and authored id.
    for (const { id } of snap.world.entities) {
      const e = w.byId(id);
      if (!e || e.removed) return false;
    }

    this.events?.dropLate?.();

    // These queues are fields at tick zero, so dropping later world keys
    // cannot cancel an action whose timestamp is now back in the future.
    if (w.knifeKills) w.knifeKills.length = 0;
    safe(() => releaseSpyActions(w), 'spy reset');
    safe(() => releaseRaftActions(w), 'raft reset');

    // 1. Unsubscribe event & 20 Hz belTick listeners registered after tick 0 (setpieces, triggers, alarmFail, mission.script)
    while (w._subs.length > (this._t0SubsLen ?? 0)) {
      const off = w._subs.pop();
      try { off?.(); } catch { /* ignore */ }
    }
    if (w._belSubs.length > (this._t0BelLen ?? 0)) {
      w._belSubs.length = this._t0BelLen ?? 0;
      w._belSnap = null;
    }
    if (w.setpieces) {
      w.setpieces.started = false;
      for (const p of w.setpieces.pieces || []) { p.inited = false; p._pendingLoad = null; }
    }
    // Remove any post-tick-0 ad-hoc properties stamped onto world by solutions/scripts (e.g. sneakTurns, _m19Car*)
    if (this._t0WorldKeys) {
      for (const k of Object.keys(w)) {
        if (!this._t0WorldKeys.has(k)) delete w[k];
      }
    }
    w.scriptFail = null;
    w.missionTimer = null;

    // 2. Clear transient projectiles, VFX, trails, ripples, and vision cones
    for (const pr of [...(w.projectiles || [])]) w.remove(pr);
    safe(() => w.fx?.reset?.(), 'fx reset');
    safe(() => w.terrain?.terrain?.trails?.clear?.(), 'trails reset');
    safe(() => w.water?.system?.ripples?._clear?.(), 'ripples reset');
    if (this.cones) {
      safe(() => this.cones.forced?.clear?.(), 'cones reset');
      safe(() => this.cones.update?.(), 'cones update');
    }

    // 3. Restore deterministic tick-0 simulation state (entities, grid, RNG, stats, objectives, alarm, fences, physics)
    // Tick zero precedes the first occluder refresh and every drum's first
    // update. Remove only their runtime stamps and let tick one rebuild them
    // in order. A stale navBlock changes the playback key (M02 has 11 cells).
    w.grid.clearDynamic();
    for (const b of w.interactables) {
      if (b.interactKind === 'barrel') {
        if (b._navAt) w.grid.navStamp(`barrel:${b.id}`, []);
        b._navAt = b.pendingLift = b.pendingDrop = b.igniter = null;
      } else if (b.interactKind === 'ladder') b.lowerStart = null;
      else if (b.interactKind === 'pickup' && b.id >= snap.world.nextId) b._pickupNav?.(w, false);
    }
    // Break transient links before deserialize relinks the authored occupants.
    // A stale hold can pull a guard to his last death or refuse a later lift.
    for (const u of [...w.commandos, ...w.enemies]) {
      u.carriedBy = null;
      u.pendingLift = u.boardFrom = u.carryDrop = u._rdCarried = undefined;
    }
    for (const e of w.enemies) e.knifeHold = e.stepAside = e.hiddenUnderBarrel = undefined;
    for (const v of w.vehicles) {
      v.volley = null;
      v.seats?.clear();
      // CableFerry.snap() runs during restore, before the first 20 Hz tick.
      // Release both ends so it cannot turn the punt to the uninitialised
      // cable heading, then skip the fresh heading and speed in init().
      if (v._cableFerry) {
        v._cableFerry.v = null;
        v._cableFerry = null;
      }
    }
    // A fresh spawn has neither a shot in progress nor a weapon on cooldown.
    // Without this, jumping back leaves the M02 rifle reloading until after
    // the last shot from the *previous* run, missing a whole patrol interval.
    for (const c of w.commandos) {
      c._lastShotT = c._burstT = c._boltT = c._harpoonT = c._rifleT = undefined;
      c.currentActionId = null;
      c.hideout = null;
      c.kneeling = c._deedT = c.knifeShow = c.pendingTransport = undefined;
      c._stanceT = 0;
      c._lieDown = undefined;
    }
    Entity.nextId = 1;
    restoreWorld(w, snap.world);
    w.flushRemovals();
    if (snap.alarm) w.alarm?.deserialize?.(snap.alarm);
    restoreFencePower(w, snap.fencePower);
    restorePhysicsLayer(w, snap);
    w.rebuildSpatial();
    for (const e of w.entities) {
      if (e.interactKind === 'clothesline' && e.count > 0 && e.object3d) {
        (e.object3d.getObjectByName?.('clothesline_uniform') || e.object3d).visible = true;
      }
      e.snap?.();
    }
    w._dirtyT0 = false;

    resetViewAndSelection();
    this.events.emit('mission:reset', { mission: def, world: w });
    return true;
  }

  /** briefing → playing. */
  start() {
    if (!this.world) return;
    if (this.state === 'briefing' || this.state === 'paused') {
      this.audio?.unlock?.();
      this._setState('playing');
      this.audio?.music?.(this.missionDef?.theater || 'mission');
    }
  }

  /**
   * Mission start (briefing tour finished or skipped): centre the active view on the squad — its centroid (else the
   * centre of its screen bounding box) when every live commando then fits clear of the screen edges and the HUD top
   * bar (48 px inset, feet and head), else the selected commando (else the first live one). Clamped
   * like any recentre (camera.focusTarget). @returns {{x:number, z:number}|null} the point looked at
   */
  focusSquad() {
    const w = this.world, cc = this.cameraController;
    if (!w || !cc) return null;
    const alive = w.commandos.filter((c) => c.alive);
    if (!alive.length) return null;
    const sel = alive.filter((c) => c.selected);
    // whole body (feet and head) clear of the screen edges and of the HUD top bar
    const seen = (c) => cc.isVisible(c.x, c.z, 48, 0) && cc.isVisible(c.x, c.z, 48, 1.8);
    cc.untrack?.();
    const x = alive.reduce((s, c) => s + c.x, 0) / alive.length, z = alive.reduce((s, c) => s + c.z, 0) / alive.length;
    const IN = 0.5; // keep the squad in the middle half of the play view where the clamp allows (apron past the edge)
    cc.centerOn(x, z, IN);
    if (alive.every(seen)) return { x, z };
    // a lopsided squad: the centre of its screen-space bounding box fits more of it than the centroid
    const ca = Math.cos(cc.azimuth), sa = Math.sin(cc.azimuth);
    const us = alive.map((c) => c.x * ca - c.z * sa), vs = alive.map((c) => c.x * sa + c.z * ca);
    const mu = (Math.min(...us) + Math.max(...us)) / 2, mv = (Math.min(...vs) + Math.max(...vs)) / 2;
    const bx = mu * ca + mv * sa, bz = -mu * sa + mv * ca;
    cc.centerOn(bx, bz, IN);
    if (alive.every(seen)) return { x: bx, z: bz };
    const c = sel[0] || alive[0];
    cc.centerOn(c.x, c.z, IN);
    return { x: c.x, z: c.z };
  }

  pause(on = true) {
    if (on && this.state === 'playing') this._setState('paused');
    else if (!on && this.state === 'paused') this._setState('playing');
  }

  /** The player's own pause (P). Sets `playerPaused`, which a save records (§8.4: a load resumes unless saved paused). */
  togglePause() {
    const on = this.state === 'playing';
    this.pause(on);
    if (on && this.state === 'paused') this.playerPaused = true;
  }

  /** Back to the title screen. */
  quitToTitle() {
    this.unloadMission();
    this.missionDef = null;
    this._setState('title');
  }

  // ------------------------------------------------------------ simulation

  /** ONE fixed simulation tick (tests call this directly). */
  step(dt = CONFIG.sim.dt) {
    if (!this.world) return;
    // (`inStep`: the HUD's event handlers leave layout reads for its next update — ui/messages.js _placeSoon)
    this.inStep = true;
    // `deferVisuals` (a host that draws after its ticks, debug/solution-replay.js): the handlers that only draw or
    // sound (EventBus.onLate: effects, crater marks, blast-front visuals, blood) wait for the next frame's draw
    // (Game.render flushes them) — a blast's sparks, debris and scorch are built where they are first drawn, not in the
    // tick that blew it (M3's bunker blast: ~5 ms of its tick). The simulation is the same tick for tick.
    const ev = this.events, defer = !!this.deferVisuals && !!ev?.onLate;
    if (defer) ev.deferring = true;
    try { this._step(dt); } finally { this.inStep = false; if (defer) ev.deferring = false; }
  }

  _step(dt) {
    const shoulder = this.cameraController?.shoulder;
    if (shoulder) shoulder.move(this.input, dt);
    else this.input?.walk?.(dt);
    const w = this.world;
    this._flushQueue();
    const ents = w.entities;
    for (let i = 0; i < ents.length; i++) ents[i].savePrev?.();
    w.rebuildSpatial();
    // (the guarded calls written out — safe(() => …) and the list runner were closures made every tick; the same calls
    // in the same order, a failure logged and skipped as safe() does)
    try { w.refreshDynamicOccluders(); } catch (err) { stepFailed('occluders', err); }
    runUpdates(w.commandos, dt);
    runUpdates(w.enemies, dt);
    try { w.runBelTicks(dt); } catch (err) { stepFailed('belTick', err); } // §10.1 tick-integer rules (nervousness…) at 20 Hz
    runUpdates(w.vehicles, dt);
    runUpdates(w.projectiles, dt);
    runUpdates(w.interactables, dt);
    try { w.physics.step(dt); } catch (err) { stepFailed('physics', err); } // bodies-design §1 tick order: after interactables, before objectives
    w.alarm?.update(dt);
    const res = checkObjectives(w);
    try { updateExtractionVehicle(w, (this._endFlags ||= {})); } catch (err) { stepFailed('extraction', err); } // §7.6 scripted escape vehicle
    try { w.fx?.update?.(dt); } catch (err) { stepFailed('fx', err); }
    if (w.blood) { try { w.blood.update(dt); } catch (err) { stepFailed('blood', err); } }
    try { if (this.mapHandle?.update) this.mapHandle.update(dt); else this.mapHandle?.terrain?.update?.(dt); } catch (err) { stepFailed('map', err); }
    w.flushRemovals();
    w.time += dt;
    w.tick++;
    if (this.state === 'playing') {
      w.clock += dt; // §8.2 mission clock
      this._checkEnd(res || {}, dt);
    }
  }

  // ------------------------------------------------------------ end conditions (§8.1)

  /** Current loss condition, or null. @returns {{code:string, reason:string}|null} */
  _lossCondition(res) {
    const w = this.world;
    // §8.1 alarm-fail scripts (M13 sub shelled, M16 general escaped, M17 bridge blown …): src/missions/setpieces.js
    if (w.scriptFail) return { code: 'script', reason: w.scriptFail };
    const cmds = w.commandos, nCmd = cmds.length;
    if (nCmd) {
      let anyFree = false, anyDead = false;
      for (let i = 0; i < nCmd; i++) {
        const c = cmds[i];
        if (c.alive === false) anyDead = true;
        else if (!c.removed && c.state !== 'jailed' && c.state !== 'captured') anyFree = true;
      }
      if (!anyFree) return { code: 'allLost', reason: 'ALL YOUR MEN HAVE DIED OR HAVE BEEN CAPTURED.' };
      if (CONFIG.mission.failOnCommandoDeath && anyDead) return { code: 'died', reason: 'ONE OR MORE OF YOUR MEN DIED…' };
    }
    // bodies-design §C.8: every man down / captured and nobody able to help → no 60 s wait
    if (w.house?.buddyRescue && nobodyLeftToHelp(w)) return { code: 'died', reason: 'NOBODY LEFT TO HELP.' };
    const ex = w.mission?.extraction;
    if (ex?.vehicleId != null) {
      const v = w.byId(ex.vehicleId);
      if (v && (v.destroyed || v.removed)) {
        const objs = w.objectives;
        let escDone = false;
        if (objs) for (let i = 0; i < objs.length; i++) if (objs[i].type === 'escape' && objs[i].done) { escDone = true; break; }
        if (!escDone) {
          const t = String(v.vehicleType || v.type || 'vehicle').toLowerCase();
          const label = /ju|plane/.test(t) ? 'JU-52' : /boat|launch/.test(t) ? 'BOAT' : 'TRUCK';
          return { code: 'vehicle', reason: `YOU DESTROYED THE ${label}, BUT YOU NEEDED IT TO ESCAPE.` };
        }
      }
    }
    if (res.lost) {
      const objs = w.objectives;
      let o = null;
      if (objs) for (let i = 0; i < objs.length; i++) if (objs[i].failed && objs[i].required) { o = objs[i]; break; }
      return { code: 'objective', reason: res.reason || (o ? `MISSION FAILED: ${o.text || o.id}` : 'MISSION FAILED') };
    }
    return null;
  }

  /**
   * §8.1: win at once (objective-only missions: after a 5 s grace with no one dead); losses start a 5 s grace countdown and fire only if the condition still holds
   * when it ends. Also: "ALL YOUR MEN MUST ESCAPE." (refused, once) and the "escaped, targets not done"
   * dialog (Continue gives pending timers 15 s).
   */
  _checkEnd(res, dt) {
    const w = this.world;
    const M = CONFIG.mission;
    const f = (this._endFlags ||= {});
    if (res.won) {
      const ex = w.extraction ?? w.mission?.extraction ?? null;
      // a won extraction never overrides a loss (e.g. a dead commando: the escape objective counts only the living)
      if (ex && !this._lossCondition(res)) {
        this.pendingEnd = null;
        this._endMission(true, 'MISSION COMPLETED');
        return;
      }
      // §7.4/§8.1 objective-only win (M1, extraction:null): fires 5 s after the objective completes,
      // provided no commando is dead; a loss condition during the grace takes over below.
      if (!this._lossCondition(res)) {
        const pw = this.pendingEnd;
        if (!pw?.won) {
          this.pendingEnd = { won: true, code: 'objectives', reason: 'MISSION COMPLETED', t: M.objectiveWinDelay };
          return;
        }
        pw.t -= dt;
        if (pw.t <= 1e-9) this._endMission(true, 'MISSION COMPLETED');
        return;
      }
    }
    if (this.pendingEnd?.won) this.pendingEnd = null;
    const p = this.pendingEnd;
    if (p) {
      p.t -= dt;
      if (p.t > 1e-9) return;
      this.pendingEnd = null;
      const again = this._lossCondition(res);
      if (again) this._endMission(false, again.reason);
      else this.events.emit('mission:countdown', { reason: null, t: 0 });
      return;
    }
    const loss = this._lossCondition(res);
    if (loss) {
      this.pendingEnd = { won: false, code: loss.code, reason: loss.reason, t: M.lostDelay };
      this.events.emit('mission:countdown', { reason: loss.reason, t: M.lostDelay });
      return;
    }
    if (f.continueUntil != null) {
      if (w.clock >= f.continueUntil) this._endMission(false, "YOU MANAGED TO ESCAPE, BUT YOU DIDN'T DESTROY THE TARGETS…");
      return;
    }
    const ex = extractionStatus(w);
    if (!ex.hasExtraction) return;
    if (ex.anyEscaped && ex.jailed > 0 && !f.refused) {
      f.refused = true;
      const reason = 'ALL YOUR MEN MUST ESCAPE.';
      this.events.emit('mission:refused', { reason });
      this.events.emit('message', { text: reason, kind: 'warn' });
    }
    if (ex.allEscaped && !ex.othersDone && !f.escapedAsked) {
      f.escapedAsked = true;
      this.pause(true);
      this.events.emit('mission:escaped', { reason: "YOU MANAGED TO ESCAPE, BUT YOU DIDN'T DESTROY THE TARGETS…", choices: ['continue', 'quickload'] });
    }
  }

  /** §7.6 ESC while the loaded escape vehicle drives off: skip the drive (escape completes next tick). */
  skipExtraction() {
    if (!this.world || this.state !== 'playing') return false;
    return !!safe(() => skipExtractionDrive(this.world, (this._endFlags ||= {})), 'extraction');
  }

  /** "(C)ONTINUE" on the escaped-early dialog: resume; the objectives have 15 s to complete (§8.1). */
  continueEscape() {
    if (!this.world) return;
    const f = (this._endFlags ||= {});
    f.continueUntil = this.world.clock + CONFIG.mission.escapeContinueWindow;
    this.pause(false);
  }

  _endMission(won, reason) {
    if (this.state === 'won' || this.state === 'lost') return; // idempotent: one mission:won/lost per run
    this.pendingEnd = null;
    const w = this.world;
    const stats = { ...w.stats, time: w.time - (w.stats.startTime || 0), mission: this.missionDef?.id };
    const score = safe(() => this.flow?.onMissionEnd(won, w, this.missionDef), 'flow') || { stars: null, merit: 0, rank: null, password: null };
    this._setState(won ? 'won' : 'lost');
    this.events.emit(won ? 'mission:won' : 'mission:lost', { reason, stats, ...score });
  }

  /**
   * Run up to round(seconds/dt) ticks synchronously (tests). Only ticks while state === 'playing'
   * (stops early on won/lost/pause). @returns {number} ticks actually run
   */
  advance(seconds) {
    const dt = CONFIG.sim.dt;
    const n = Math.max(0, Math.round(seconds / dt));
    let ran = 0;
    for (; ran < n; ran++) {
      if (this.state !== 'playing') break;
      this.step(dt);
    }
    this.render(0, 1);
    return ran;
  }

  // ------------------------------------------------------------ frame loop

  /** Start the requestAnimationFrame loop. */
  run() {
    if (this._raf) return;
    this._last = performance.now();
    const frame = (now) => {
      this._raf = requestAnimationFrame(frame);
      let dt = (now - this._last) / 1000;
      this._last = now;
      if (!(dt > 0)) dt = 0;
      dt = Math.min(dt, CONFIG.render.maxDelta);
      this.fps = this.fps * 0.95 + (dt > 0 ? 1 / dt : 0) * 0.05;
      this.frame(dt);
    };
    this._raf = requestAnimationFrame(frame);
  }

  stop() {
    cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  /**
   * Dynamic resolution on / off: true, false, or 'auto' (phones and tablets only; never in test mode unless forced).
   * @param {boolean|'auto'} mode
   */
  setDynamicResolution(mode) {
    const on = mode === true || (mode === 'auto' && this.mobileDevice && !this.manualTick);
    if (on && !this.dynres) this.dynres = new DynamicResolution(CONFIG.render.dynamicResolution || {});
    if (!on && this.dynres) { this.dynres = null; this._dynScale = null; this.renderer.setDynamicScale(1); }
    this.dynresMode = mode;
    return !!this.dynres;
  }

  /** One displayed frame (rAF): run it, then feed its timing to the dynamic resolution controller. */
  frame(dt) {
    const t0 = performance.now();
    // a resolution step the controller decided after the last frame is taken before this one draws: resizing the canvas
    // clears its drawing buffer, and a resize after the frame was drawn presented that frame black — a black flash at
    // every step on phones (M2's opening: 1048 -> 891 -> 734 px wide, a black frame each, user 2026-11-08)
    if (this._dynScale != null) { const s = this._dynScale; this._dynScale = null; this.renderer.setDynamicScale(s); }
    this._frame(dt);
    const d = this.dynres;
    if (!d) return;
    // only frames that drew a playing / paused world count: menus, loads and covered views say nothing about the GPU
    if (this.building || !this.world || this._coveredFrames > 2) { this._dynLast = 0; return; }
    const now = performance.now();
    if (this._dynLast) {
      const s = d.sample(now - this._dynLast, now - t0);
      if (s != null) this._dynScale = s;
    }
    this._dynLast = now;
  }

  /** One displayed frame: accumulate sim ticks (unless manualTick), then render. */
  _frame(dt) {
    const simDt = CONFIG.sim.dt;
    // (a clock granted from outside — the debug replays: debug/solution-replay.js — may say where between its last two
    // ticks this frame falls: `renderAlpha`, so the entities are drawn interpolated as in the game's own loop)
    let alpha = this.manualTick && Number.isFinite(this.renderAlpha) ? Math.max(0, Math.min(1, this.renderAlpha)) : 1;
    if (this.world && this.state === 'playing' && !this.manualTick) {
      this.accumulator += dt * this.timeScale;
      let steps = 0;
      while (this.accumulator >= simDt && steps < CONFIG.sim.maxStepsPerFrame && this.state === 'playing') {
        this.step(simDt);
        this.accumulator -= simDt;
        steps++;
      }
      if (steps >= CONFIG.sim.maxStepsPerFrame) this.accumulator = Math.min(this.accumulator, simDt);
      alpha = this.accumulator / simDt;
    }
    // a world being built is hidden by the loading screen (or holds the last frame of an instant restart): drawing
    // it half-built only competes with the load for the main thread (and compiles programs one frame at a time)
    if (!this.building) {
      // the page's first frame (post passes, the menus' scene): its programs linked aside first, the view waits for
      // them (engine/parallel-compile.js: ~17 programs blocked the boot 0.3–0.8 s)
      if (this._bootWarm !== true && !this.manualTick && CONFIG.render.warmFrame !== false) {
        this._bootWarm ||= this._compileAhead(() => this.render(0, 1, true), { cancelled: () => false })
          .catch(() => null).finally(() => { this._bootWarm = true; });
        if (this._bootWarm !== true) { safe(() => this.hud?.update?.(dt), 'hud'); return; }
      }
      // the view hidden behind an opaque menu layer (the menus' backdrop, its live diorama off): no GPU work for it
      const covered = this._viewCovered();
      this._coveredFrames = covered ? (this._coveredFrames || 0) + 1 : 0;
      this.render(dt, alpha, this._coveredFrames <= 2);
      // the briefing behind its opaque first page: a still screen for the work engine/idle-warm.js keeps for one (the
      // bodies' clip fits, the first plans' walk areas, the first knife kill's landmarks: 20-80 ms each at first use
      // mid-play otherwise — the walkthrough does them on its title card)
      if (covered && this.state === 'briefing' && idleWarm.pending) idleWarm.runFor(BRIEF_WARM_MS);
      // the first frame after a (re)load has acquired its programs: the previous mission's materials may go now
      if (holdingMaterials()) flushMaterialDisposal();
      // textures not drawn yet go to the GPU a few per frame, and their decoded page copy goes (engine/texture-memory.js)
      if (this.textureWarmer?.queue.length) this.textureWarmer.step(3); // ms a frame
    }
  }

  /**
   * Draw a frame: interpolated entity transforms, camera, cones, overlays, HUD. Never advances the sim.
   * @param {number} [dt] real frame delta (visual animation)
   * @param {number} [alpha] interpolation factor between the previous and current tick
   * @param {boolean} [draw] false: update everything but skip the GPU frame (view covered by a menu, see frame())
   */
  render(dt = 0, alpha = 1, draw = true) {
    const w = this.world;
    // (the visual handlers the last ticks left for this draw: Game.step deferVisuals)
    this.events.flushLate?.();
    // (a walk-area labelling the next plans will ask for, built between ticks once the grid holds still: rewarmAreas)
    // (and a static avoid mask a blast's lost solid left to rebuild: rewarmAvoidMasks) — one or the other a frame
    if (w?.grid && this.state === 'playing' && !rewarmAreas(w.grid)) rewarmAvoidMasks(w);
    const animDt = this.state === 'playing' ? dt : 0;
    const follow = this.cameraController.shoulder;
    let poseDt = animDt;
    if (follow && w) {
      // Sample the displayed transform once, including the unit's ground
      // lift. Both the arm collision sweep and the body use this position.
      follow.unit.syncTransform(alpha);
      // Pose and root share one clock. A capture can draw the same instant
      // several times (advance, explicit draw, browser repaint).
      const now = w.time - (1 - alpha) * CONFIG.sim.dt;
      if (this.state === 'playing') {
        poseDt = Math.min(CONFIG.render.maxDelta, Math.max(0, now - (follow.poseTime ?? now)));
      }
      follow.poseTime = now;
    }
    // §6.8: faithful pause freezes scrolling (arrows, edge, middle-drag); the ⚑ active-pause option allows it. The
    // Colonel's tour flies the camera itself (ui/briefing.js sets rig.scripted): no scrolling may fight it either.
    this.cameraRig.panLocked = (this.state === 'paused' && !this.options.activePause) || !!this.cameraRig.scripted;
    this.cameraRig.update(dt);
    // keep renderer.camera (mainCamera) synced to the active view BEFORE water / shadow / terrain frame passes,
    // otherwise a camera cut or rotation renders the water planar reflection from the previous frame's camera pose.
    this.cameraRig.syncMainCamera?.();
    if (w) {
      const cc0 = this.cameraController;
      this.renderer.updateHorizon?.(cc0, w.time);
      // step 4w: publish the wind at the interpolated SIM time (frozen while paused, deterministic) before anything samples it
      if (w.wind) safe(() => w.wind.frame(Math.max(0, w.time - (1 - Math.min(1, alpha)) * CONFIG.sim.dt), cc0.target), 'wind');
      const rig = this.cameraRig, cam = (rig.count ?? 1) > 1 ? false : rig.active?.camera || this.renderer.camera;
      // ?debug inspects the men: the character view runs at the full-detail density (the warm close-up's
      // 400 px/m), so bodies stay on the full-detail LOD with their kit at any inspection zoom.
      safe(() => charactersFrame(cam, this.debug ? 400 : (cc0.pxPerMeter?.() ?? 40), cc0.height, this.missionDef?.theater === 'snow'), 'characters view'); // LOD + off-screen culling/throttling
      safe(() => tickVehicles(animDt, cam || this.renderer.camera, w.wind ?? null, dt), 'vehicles view'); // LOD by zoom, windsocks
      for (const e of w.entities) {
        if (e !== follow?.unit) e.syncTransform?.(alpha);
        if (e.interactKind==='bomb' && e.placed) groundParcel(e.object3d,cam);
        if (e.soldierType === 'mg' && e.spawn?.tower != null) mgMountFrame(e); // platform MG laid along his facing (hand IK reads it)
        e.renderUpdate?.(e === follow?.unit ? poseDt : animDt);
      }
      safe(() => transportFrame(), 'transport poses'); // carried / dragged men after both skeletons updated (§C.10)
      safe(() => barrelCarryFrame(w), 'barrel carry'); // a drum on the Green Beret's hands (after his skeleton updated)
      safe(() => worldThrowFrame(w, alpha), 'throw poses');
      if (w.knifeKills?.length) safe(() => knifeKillFrame(w, alpha, CONFIG.sim.dt), 'knife kill poses'); // contact knife kills: both men posed together
      if (w.spyActs?.length) safe(() => spyActionsFrame(w, alpha, CONFIG.sim.dt), 'spy action poses'); // the Spy's injection / dressing
      // the Marine inflating / packing the raft, and the packed raft on his back (art/raft-actions.js)
      if (raftPassWanted(w)) safe(() => raftActionsFrame(w, alpha, CONFIG.sim.dt), 'raft actions');
      if (w.switchStations?.length) safe(() => switchStationsFrame(w, alpha, CONFIG.sim.dt), 'switch stations'); // levers + the operator's hand
      if (this.physicsVisuals) safe(() => this.physicsVisuals.frame(), 'physics visuals'); // props, vehicle rock, censored bodies
      if (w.fx) safe(() => w.fx.posedShots?.(), 'posed shots');
      // trails, grass, trees; the water's offscreen passes (FFT, caustics, ripples) only for a drawn frame — its mirror
      // waits for the frame's one world-matrix update below (WaterSystem.mirrorLater / renderMirror)
      const ws = w.water?.system;
      if (ws) ws.mirrorLater = true;
      w.nearDressing?.(this.renderer.camera, w.time, animDt);
      safe(() => this.mapHandle?.frame?.(animDt, this.renderer.camera, draw), 'terrain frame');
      if (this.ladders) safe(() => this._laddersFrame(w), 'ladders');
      this._updateCones();
      this.renderer.fitShadowToView?.(this.cameraRig, w.shadowReceivers);
      const cc = this.cameraController;
      // §9 listener = view centre, maxDistance ∝ view width (screen width in ground metres); pan along screen-right (yaw)
      safe(() => this.audio?.update?.(cc.target.x, cc.target.z, cc.pxPerMeter ? cc.width / cc.pxPerMeter() : 40, cc.azimuth || 0), 'audio');
    }
    if (w?.fx) safe(() => w.fx.frame?.(), 'fx frame'); // VFX sort/upload, lights, decals (sim runs in step())
    if (w?.blood) safe(() => w.blood.frame(), 'blood frame'); // pool flow sims + atlas uploads, stain uniforms
    const shoulder = this.cameraController.shoulder;
    this.selection.update(dt, alpha, shoulder?.unit, shoulder?.mix);
    this.input.update?.(dt);
    // world matrices once per frame, not once per render pass (main, GTAO normals, x-ray, water, …): with 46 skinned
    // characters (~100 nodes each) the per-pass scene.updateMatrixWorld was the single largest CPU cost
    const scene = this.renderer.scene, autoMW = scene.matrixWorldAutoUpdate;
    if (draw) {
      scene.updateMatrixWorld();
      this.selection.feet.update(w, shoulder?.unit, shoulder?.mix, shoulder?.plant); // final boot matrices, including IK
      scene.matrixWorldAutoUpdate = false;
      beginDrawnFrame(); // every pose is final: each skeleton skins once for all the passes below (engine/pose-frame.js)
      safe(() => kitBegin(scene), 'kit batches'); // the Germans' kit and guns: one instanced draw per item for the platoon (art/kit-batch.js)
      try {
        if (w?.water?.system?.renderMirror) safe(() => w.water.system.renderMirror(), 'water mirror');
        if (shoulder?.wantEye || shoulder?.eye) this.eyeCarry ||= new FieldCarry(this.renderer);
        this.eyeCarry?.update(this.cameraController, dt, this.scopeMagnifier?.sight?.rifle);
        const work = this.cameraRig.count === 1 && this.eyeCarry?.ground(this.cameraController,scene);
        const single = this.cameraRig.count === 1 && !this.cameraController.bulletCam?.mix;
        const toss = single ? this.eyeCarry?.throwing : null;
        try {
          toss?.mask(shoulder);
          maskFlight(w,single ? this.cameraRig.active?.camera || this.renderer.camera : null,alpha,toss?.bridge ? toss.shot : null);
          const prop=shoulder?.unit?.model?._trapProp;
          if (work?.trap) {
            maskTrap(shoulder.plant,prop);
            if (work.weapon.visible) this.selection.feet.carryTrap(w,work.trap,shoulder.mix);
          } else if (prop?.visible) this.selection.feet.carryTrap(w,prop,shoulder.mix);
          this.cameraRig.render(this.renderer, dt);
        } finally {
          if (work?.trap) unmaskTrap();
          unmaskFlight();
          toss?.unmask();
          if (work) this.eyeCarry.stow(work);
        }
        if (!work && shoulder?.raise) safe(() => this.eyeCarry.draw(this.cameraController), 'hand equipment');
        if (w) safe(() => this._scopeFrame(), 'scope magnifier'); // §5.3 sniper scope: 2× lens into the same canvas
      } finally { kitEnd(); endDrawnFrame(); scene.matrixWorldAutoUpdate = autoMW; }
      // (vertex buffers drawn soon but not yet — a ruin's other levels of detail — a few a frame: engine/geometry-warm.js)
      if (geometryUploadsPending()) safe(() => uploadQueued(this.renderer.renderer, this.renderer.camera), 'geometry uploads');
    }
    safe(() => this.hud?.update?.(dt), 'hud');
  }

  /**
   * Is the 3D view hidden behind an opaque full-screen layer? The boot screens (ui/boot.js) and the menus' backdrop
   * (ui/backdrop.js: fixed, opaque, above the canvas: the front end's theatre still or B2's frozen frame).
   */
  _viewCovered() {
    // the boot screens (disclaimer, ident, title splash: fixed, opaque black) until their fade-out starts
    const bt = this.hud?.boot?.root;
    if (bt?.isConnected && !bt.hidden && !bt.classList.contains('leaving')) return true;
    // the briefing's first page (the slideshow and the dispatch, ui/briefing.js part 1: opaque black over the whole view;
    // the Colonel's tour, part 2, flies over the live map)
    const br = this.hud?.briefing;
    if (br?.part === 1 && br.root?.isConnected && !br.root.hidden) return true;
    const bd = this.hud?.backdrop;
    return !!(bd?.root && !bd.root.hidden && bd.root.isConnected);
  }

  /** §5.3 sniper scope 2× magnifier: drawn into the canvas after the frame while the scope cursor is up. */
  _scopeFrame() {
    const view = this.cameraController, arm = view?.shoulder;
    if (arm && arm.unit?.role === 'sniper' && !arm.leaving && arm.mix > 0) {
      this.scopeMagnifier ||= new ScopeMagnifier(this.renderer);
      this.scopeMagnifier.prepareSight(arm.unit);
    }
    // A stale cursor during zoom, a borrowed round camera or an overview
    // walkthrough can never present a rifle over the tactical world.
    const next = this.hud?.cursor?.lensState?.() || null;
    const active = atShoulder(view);
    let s = active ? next : null;
    const mount = arm?.mount;
    if (mount) {
      mount.ask(s && this.scopeMagnifier?.sight?.rifle ? s : null, this.hud?.cursor?.pos, view);
      if (s) mount.last = s;
      else if (!mount.value) mount.last = null;
      else if (active || loweringSight(view)) {
        s = mount.last;
        if (s && (mount.seating || mount.over)) {
          const p = sightPoint(view,this.world,s.target,true);
          if (p) { s.x=p.x; s.y=p.y; }
        }
      }
    }
    if (!s || (!active && !loweringSight(view)) || (mount && !mount.value)) {
      if (this.scopeMagnifier) {
        const stats = this.scopeMagnifier.stats;
        stats.drawn = stats.rifle = stats.settled = false;
        stats.target = null;
        if (arm?.held === 'no4_sniper' && active) this.scopeMagnifier.sight?.carry(this.renderer.renderer,view);
      }
      return;
    }
    this.scopeMagnifier ||= new ScopeMagnifier(this.renderer);
    if (!next && !mount?.seating) {
      this.scopeMagnifier.lower(view,s);
      return;
    }
    const one = (this.cameraRig.count ?? 1) === 1; // one view: the frame's camera (with shake); several: the active view's
    this.scopeMagnifier.frame(s, { view: this.cameraController, camera: one ? this.renderer.camera : null, water: this.world?.water?.system || null });
  }

  // ------------------------------------------------------------ vision cones

  /** Toggle an enemy's vision-cone display (BEL: click an enemy / eye button). */
  toggleCone(enemy, on = !enemy.coneVisible) {
    if (!enemy) return;
    enemy.coneVisible = !!on;
  }

  /**
   * Built ladders follow their links (a raised ladder shows once lowered). A mission script draws its own scenery on
   * its first tick: the ladders are measured again then, once (a script with `.visuals` — M21's castle — had its
   * scenery built and the ladders measured again as the load ended: `late` already).
   */
  _laddersFrame(w) {
    if (!this.ladders.late && w.tick >= 1 && this.missionDef?.script) {
      this.ladders.dispose();
      this.ladders = fitLadders(w, this.renderer.scene);
      this.ladders.late = true;
    }
    this.ladders.frame();
  }

  /** The world's vision cones (made at the first frame that needs them — or the load's warm-up frame, whichever comes first). */
  _ensureCones() {
    if (!this.cones) {
      const Cones = pick(ConeMod, 'VisionCones', 'default');
      this.cones = safe(() => (Cones ? new Cones(this.world, this.renderer.decalScene || this.renderer.overlayScene) : null), 'vision-cones') || { update() {}, dispose() {} };
    }
    return this.cones;
  }

  _updateCones() {
    this._ensureCones();
    // (one view: its camera as CameraRig.update has just set it — not renderer.camera, the copy the last draw made of it,
    // a frame behind — cones off the screen wait; several views: every cone)
    const rig = this.cameraRig;
    safe(() => this.cones.update((rig?.count ?? 1) > 1 ? null : rig?.active?.camera || this.renderer.camera), 'vision-cones');
  }

  // ------------------------------------------------------------ save / load

  quickSave() {
    if (!this.world) return false;
    const ok = quickSave(this);
    this.events.emit('message', { text: ok ? 'Game saved.' : 'Save failed.', kind: ok ? 'info' : 'warn' });
    return ok;
  }

  async quickLoad() {
    const ok = await quickLoad(this);
    this.events.emit('message', { text: ok ? 'Game loaded.' : 'No quicksave.', kind: ok ? 'info' : 'warn' });
    return ok;
  }

  /** Save into named slot 0..9 (§8.4, Esc menu). */
  saveSlot(i, name) {
    if (!this.world) return false;
    const ok = saveSlot(this, i, name);
    this.events.emit('message', { text: ok ? 'Game saved.' : 'Save failed.', kind: ok ? 'info' : 'warn' });
    return ok;
  }

  async loadSlot(i) {
    const ok = await loadSlot(this, i);
    this.events.emit('message', { text: ok ? 'Game loaded.' : 'Empty slot.', kind: ok ? 'info' : 'warn' });
    return ok;
  }

  // ------------------------------------------------------------ probe marker (§4.2, §5.2 Shift+click ground)

  /**
   * Place the red probe marker: the first enemy whose cone covers (x, z) gets its cone shown (one at a
   * time — any cone shown by an earlier probe/Shift+click is hidden). @returns {number|null} enemy id
   */
  probe(x, z) {
    const w = this.world;
    if (!w) return null;
    this.probeMarker = { x, z };
    const e = safe(() => probeCone(w, x, z), 'probe');
    this.showOnlyCone(e || null);
    safe(() => this.cones?.setProbe?.(x, z, e || null), 'probe-ring'); // found now: the ring is triggered at once
    this.events.emit('ui:probe', { x, z, enemy: e || null });
    return e ? e.id : null;
  }

  /** Show one enemy's (or vehicle's/bunker's) cone and hide the others (§5.2 "one at a time"). */
  showOnlyCone(target) {
    const w = this.world;
    if (!w) return;
    for (const e of w.enemies) if (e !== target && e.coneVisible) e.coneVisible = false;
    if (target) this.toggleCone(target, true);
  }

  dispose() {
    this.stop();
    this.unloadMission();
    flushMaterialDisposal();
    document.removeEventListener('visibilitychange', this._onVisibility);
    window.removeEventListener('beforeunload', this._onUnload);
    safe(() => this.hud?.dispose?.(), 'hud');
    this.selection.dispose();
    this.input.dispose?.();
    this.cameraRig.dispose();
    for (const f of new Set([...Object.values(this.flows || {}), this.flow])) f?.dispose?.();
    this.eyeCarry?.dispose();
    this.eyeCarry = null;
    this.scopeMagnifier?.dispose();
    this.renderer.dispose?.();
  }
}

/**
 * What decides the program three links for a mesh (its WebGLPrograms key, over-split on purpose): the material's kind,
 * features and maps, the mesh's attributes, skinning, morphs and the passes it takes part in — not which man it is.
 * The warm-up frame draws hidden levels of detail and the close-up kit once per signature: their programs link at
 * load, while every other man's vertex buffers stay off the GPU until the camera gets there (uploads are cheap,
 * programs are not).
 */
const SIG_TEX = ['map', 'alphaMap', 'normalMap', 'bumpMap', 'displacementMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'lightMap', 'envMap', 'specularMap', 'specularIntensityMap', 'specularColorMap', 'clearcoatMap', 'clearcoatNormalMap',
  'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap', 'iridescenceMap',
  'iridescenceThicknessMap', 'anisotropyMap', 'matcap', 'gradientMap'];
function programSignature(o) {
  const g = o.geometry, at = g?.attributes || {};
  const mat = (m) => (!m ? '-' : [m.type, m.customProgramCacheKey?.(), JSON.stringify(m.defines || null), m.vertexColors, m.alphaTest > 0, m.alphaHash,
    m.side, m.flatShading, m.fog, m.toneMapped, m.wireframe, m.transparent, m.premultipliedAlpha, m.dithering, m.clippingPlanes?.length || 0,
    m.normalMapType, m.envMap?.mapping, SIG_TEX.map((k) => (m[k] ? `${k}${m[k].channel}${m[k].colorSpace}` : '')).join('')].join(','));
  return [o.type, !!o.instanceColor, Object.keys(at).sort().map((k) => `${k}${at[k].itemSize}`).join('.'),
    Object.entries(g?.morphAttributes || {}).map(([k, v]) => `${k}${v.length}`).join('.'), g?.morphTargetsRelative, o.receiveShadow, o.castShadow,
    o.layers.mask, !!o.userData.aoExclude, !!o.userData.noXray, ...[].concat(o.material).map(mat)].join('|');
}
/** The meshes a subtree draws (its root counted visible): no hidden branch below it. */
function drawnMeshes(root) {
  const out = [];
  const walk = (o) => { if (o !== root && !o.visible) return; if (o.isMesh) out.push(o); for (const c of o.children) walk(c); };
  walk(root);
  return out;
}

/** Run fn, logging (as a warning, so tests don't fail on optional systems) and returning null on error. */
/** One tick's update of every live entity of a list (Game._step); a failure is logged and the next one runs. */
function runUpdates(list, dt) {
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.removed) continue;
    try {
      e.update(dt);
    } catch (err) {
      console.error(`[game] ${e.kind} #${e.id} update failed`, err);
    }
  }
}
/** safe()'s report, for the calls Game._step guards inline. */
function stepFailed(label, err) { console.warn(`[game] ${label} failed:`, err); }

function safe(fn, label) {
  try {
    return fn();
  } catch (err) {
    console.warn(`[game] ${label} failed:`, err);
    return null;
  }
}

/** Async variant of safe(). */
async function safeAsync(fn, label) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[game] ${label} failed:`, err);
    return null;
  }
}
