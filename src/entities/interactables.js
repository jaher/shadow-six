/**
 * Interactable world objects — owned by ABILITIES (docs/ARCHITECTURE.md, design-spec §3.2, §3.4, §3.6).
 *
 * interactKind:
 *   door            gate/door: open/close toggles its grid cells; `enterable:true` = hideout (§3.2 hiding)
 *   pickup          item on the ground (`itemId`, `count`); who may take it is role-gated (items.js PICKUP_ROLES)
 *   explosiveTarget demolition objective marker (destroyed by explosions only, §3.6)
 *   climbable       watchtower ladder (legacy art marker)
 *   switch          toggles `on`; `targets` = fence structure ids (electric power) / door ids / ladder ids
 *   lever / valve   same as switch (device)
 *   phone           rings for CONFIG.abilities.phoneRing s: phone noise pulses lure guards (§4.4)
 *   ladder          raised ladder (grid link disabled); lowered from the top (§3.2)
 *   clothesline     German uniform for the Spy (§3.4; the Spy takes it piece by piece and dresses: abilities/spy.js dressTask)
 *   ammo            sniper ammo box (+3 rounds, §3.4) — a pickup with itemId 'sniperRifle'
 *   crate           air-drop crate: `contents` {itemId: count}, each role takes what it may carry
 *   barrel          explosive fuel drum (Barrel subclass): carried by the Green Beret, chain reactions (§3.6)
 *   jail            jail door: frees jailed guests/commandos (§4.10)
 *   extraction      extraction zone
 * Static interactables keep their object3d where the prop builder placed it (syncTransform is a no-op
 * unless `dynamic`).
 * @module entities/interactables
 */

import * as THREE from 'three';
import { wreckBunker } from '../art/bunker-ruin.js';
import { queueGeometryUpload } from '../engine/geometry-warm.js';
import { Entity } from './entity.js';
import { doubleFields, anyFields } from '../core/shapes.js';
import { B, T } from '../world/grid.js';
import { CONFIG } from '../config.js';
import { canPickUp } from '../items.js';
import { canSee } from '../ai/perception.js';
import { wardrobeOf, addToWardrobe } from './wardrobe.js';
import { smashGate } from '../world/breakables.js';
import { makeClothesline } from '../art/clothesline.js';
import { RULES } from '../world/placement.js';
import { fuelWreckNav, inLocalQuarter } from '../art/fuel-tanks.js';
import { buildExplosiveDrum, buildMarkerProp } from '../art/kit-props.js';
import { gripBones } from '../art/barrel-carry.js';
import { rng, seedOf } from '../art/dressing.js';
import { freightFinish } from '../art/freight.js';
import { dispatchCase, landedPacket } from '../art/freight-cases.js';
import { charObject, addCharSpots, structureSpots } from '../art/wreck-char.js';
import { prepareCharRuin } from '../art/char-ruin.js';

/** The breakable gate model under a structure group (art/breakable-gates.js userData.gate) or null. */
const gateModelOf = (o) => o?.userData?.gate || o?.children?.find?.((c) => c.userData?.gate)?.userData.gate || null;

/**
 * Structure types whose destruction opens the way (their cells are cleared): what stands across a path — gates,
 * barriers, fences, walls, wire, hedgehogs — and what is blown apart or falls away: drums, sandbags, crates, bridges, signs
 * and poles. Every other structure's wreck stands where it stood (user: "Wrecks stay solid": men walk round the shell).
 */
export const OPENS_WHEN_DESTROYED = new Set(['gate', 'barrier', 'fence', 'wall', 'barbed_wire', 'wire', 'hedgehog', 'barrels', 'sandbags',
  'crates', 'bridge', 'truss_bridge', 'sign', 'lamp_post', 'telegraph_pole', 'crater', 'road', 'river']);

/** Causes that can damage an explosive target (BEL: only explosives destroy structures). */
const NON_EXPLOSIVE = new Set(['pistol', 'rifle', 'sniperRifle', 'sniper', 'smg', 'knife', 'harpoon', 'injection', 'syringe', 'bullet', 'punch', 'mg', 'shot', 'electric']);

/** §3.2 activation durations (s) by interactKind [rec]. */
export const ACTIVATION = Object.freeze({
  door: 0.5, switch: 1.0, lever: 1.0, valve: 1.0, phone: 1.0, gate: 1.0, ladder: 1.0, clothesline: 1.5,
  jail: CONFIG.abilities.jailOpen, pickup: 0.6, ammo: 0.6, crate: 0.6, barrel: 1.0,
});

/** Extra interactable kinds registered by other modules: kind → (spec, opts) => Interactable (BCD §1.10). */
export const INTERACTABLE_KINDS = {};

/** Kinds operated with the activation (lever) cursor. */
export const ACTIVATABLE = new Set(['door', 'switch', 'lever', 'valve', 'phone', 'ladder', 'clothesline', 'jail']);
/** BCD devices operated with Use (filled by bcd-interactables.js; only honoured in a BCD world). */
export const BCD_ACTIVATABLE = new Set();

/** §4.10: does any enemy currently see `unit` (disguise respected, like AIDirector.witnesses)? */
function seenByEnemy(world, unit) {
  if (!world || !unit) return false;
  if (world.ai?.witnesses) return world.ai.witnesses(unit).length > 0;
  return (world.enemies || []).some((e) => e.alive && !e.removed && e.vision && canSee(e, unit, world) !== 'none');
}

export class Interactable extends Entity {
  /**
   * @param {object} o {interactKind, x, z, heading?, tag?, object3d?, destructible?, hp?, owner?, radius?,
   *   structure? (mission structure def: flags bombOnly/grenadeDestructible/indestructible/light/bunker), ...kind fields}
   */
  constructor(o = {}) {
    super({ kind: 'interactable', x: o.x, z: o.z, heading: o.heading ?? 0, tag: o.tag ?? o.id ?? null });
    this.interactKind = o.interactKind || 'switch';
    const S = o.structure || {};
    this.destructible = (!!o.destructible || this.interactKind === 'explosiveTarget') && !S.indestructible && !o.indestructible;
    this.bombOnly = !!(o.bombOnly || S.bombOnly);
    this.grenadeDestructible = !!(o.grenadeDestructible || S.grenadeDestructible);
    this.light = !!(o.light || S.light);
    /** §3.7 ramming: a barrier / light gate breaks under a fast vehicle (mission `rammable:true`, boom barriers). */
    this.barrier = !!(o.barrier || S.barrier || S.rammable || S.variant === 'barrier_boom' || S.type === 'barrier');
    this.bunker = !!(o.bunker || S.bunker || S.type === 'bunker');
    this.indestructible = !!(o.indestructible || S.indestructible);
    doubleFields(this, o.hp ?? 100, 'hp'); // (a double that changes: an explosion's fractional damage, then 0 when destroyed)
    this.maxHp = this.hp;
    this.destroyed = true; this.destroyed = false; // (changes — the first structure destroyed was in a blast's tick)
    anyFields(this, undefined, 'blastDoomed'); // (explosions.js marks it, then clears it: declared, never added in play)
    this.radius = o.radius ?? (this.barrier && o.w ? o.w / 2 : 1);
    /** Grid owner id whose cells are cleared when destroyed / opened. */
    this.owner = o.owner ?? 0;
    this.object3d = o.object3d || null;
    this.dynamic = !!o.dynamic;
    /** Hook: (interactable, world) → void, called once after destruction. */
    this.onDestroyed = o.onDestroyed || null;
    this.params = o;
    // kind-specific state
    this.open = !!o.open; // door
    this.locked = !!o.locked; // door
    this.enterable = !!o.enterable; // door hideout (§3.2)
    /** Units hidden inside (enterable doors). */
    this.occupants = [];
    this.itemId = o.itemId ?? null; // pickup
    this.count = o.count ?? 1; // pickup
    this.contents = o.contents ? { ...o.contents } : null; // crate
    this.elevation = o.elevation ?? 0; // climbable
    this.top = o.top ?? null; // climbable / ladder: standing point on top {x, z, y}
    this.linkId = o.linkId ?? null; // ladder: grid link id
    this.on = !!o.on; // switch / lever
    this.targets = o.targets ? [...o.targets] : []; // switch: ids it controls
    this.ringing = 0; // phone: seconds of ringing left
    this.r = o.r ?? 0; // extraction radius
    /** Roles allowed to use it (null = anyone the kind allows). */
    this.roles = o.roles ?? null;
    this.carriedBy = null;
    this._savedCells = null;
    this._pulseT = 0;
  }

  syncTransform(alpha, surface) {
    if (this.dynamic) super.syncTransform(alpha, surface);
  }

  /** Player-facing name ("Relay station", "Radio mast"): an explicit label, else the humanized structure variant/type; never a raw id. */
  get displayName() {
    const S = this.params?.structure || {};
    const lbl = this.params?.label ?? S.label ?? S.name;
    if (lbl) return String(lbl);
    const raw = S.variant || S.type || (this.interactKind !== 'explosiveTarget' ? this.interactKind : '') || '';
    const s = String(raw).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
    return s ? s[0].toUpperCase() + s.slice(1) : 'Target';
  }

  /** Activation time (s) for this kind (§3.2). */
  get activationTime() {
    return this.params.activation ?? ACTIVATION[this.interactKind] ?? 1.0;
  }

  /** Explosion damage; ignored for non-explosive causes. */
  takeDamage(amount, source, cause) {
    if (!this.destructible || this.destroyed || NON_EXPLOSIVE.has(cause)) return;
    this.hp -= amount;
    if (this.hp <= 0) this.destroy(source, cause);
  }

  /** Destroy: clear grid cells, darken the mesh, secondary explosion for fuel/ammo, notify objectives. */
  destroy(source = null, cause = 'explosion') {
    if (this.destroyed) return;
    this._applyDestroyedState();
    const w = this.world;
    if (w) {
      for (const u of [...this.occupants]) { this.release(u); u.takeDamage?.(1e5, source, 'explosion'); }
      // a post's crew (enemy spawn `structure`, e.g. M18's bunker gunner) goes with the post, wherever the blast was,
      // and lies buried in its rubble: nobody comes upon that body
      const sid = this.tag ?? this.id;
      for (const e of [...(w.enemies || [])]) {
        if (e.soldierType !== 'crew' || e.spawn?.structure == null || (e.spawn.structure !== sid && e.spawn.structure !== this.id)) continue;
        if (e.alive) e.takeDamage?.(1e5, source, 'explosion');
        if (!e.alive) e.hiddenBody = true;
      }
      // anyone standing on a collapsing crest goes down with it
      if (this._crestCells?.length || this._deckFell) this._killOnCrest(source);
      // (`blastR`, structure def: the shock wave's own radius — physics/blast-apply's reach is 2.5x it — where twice the
      // structure's radius is no blast: M19's 85 m bridge falling into the river threw every guard on the map)
      const blastR = this.params?.blastR ?? this.params?.structure?.blastR;
      w.events.emit('explosion', { x: this.x, z: this.z, radius: Math.max(4, this.radius * 2), kind: 'structure', source: this, ...(blastR != null ? { blastR } : {}) });
      // `silentDestroy` (structure def): the charges that bring it down are its noise — heard map-wide in that same tick
      // (M19's bridge: the span's own 40 m noise sent seven guards on a second search in the third charge's tick)
      if (!(this.params?.silentDestroy || this.params?.structure?.silentDestroy)) w.emitNoise?.(this.x, this.z, 40, 'explosion', this);
      // (`standing`: its wreck keeps the structure's stamps — visual nav, solids, body solids: world/map-builder.js)
      w.events.emit('structure:destroyed', { id: this.tag ?? this.id, type: this.interactKind, owner: this.owner, ...(this._standing ? { standing: true } : null) });
      // `quietDestroy` (structure def): the mission announces this one itself (M14 review: two messages per gun)
      if (!(this.params?.quietDestroy || this.params?.structure?.quietDestroy)) w.events.emit('message', { text: `${this.displayName} destroyed.`, kind: 'info' });
    }
    this.onDestroyed?.(this, w, source, cause);
  }

  /**
   * A walkable deck that goes with the structure (§7.6 dam: destroyFx 'removeCrest'): remember its bridge cells
   * while the grid still carries them (mission build, and a load rebuilds the mission before restoring the grid).
   */
  onAdded(world) {
    if (this.interactKind === 'pickup' && this.object3d) this._pickupNav(world, true);
    this._recordWreckDeck(world);
    const fx = this.params?.structure?.destroyFx;
    if (!Array.isArray(fx) || !fx.includes('removeCrest') || !this.owner || !world?.grid) return;
    const g = world.grid, cells = [];
    for (let k = 0; k < g.size; k++) if (g.owner[k] === this.owner && g.bridge[k]) cells.push(k);
    this._crestCells = cells;
  }

  /**
   * Placement rule (e): a pickup's crate on the ground is walked round (nav-only block over it + the body clearance),
   * and its taker reaches it from the edge (approachFrom); picked up, the way is free again.
   */
  _pickupNav(world, on) {
    const g = world?.grid;
    if (!g?.navStamp) return;
    const m = 2 * BODY_NAV;
    g.navStamp(`pick:${this.id}`, on ? g.rectCells(this.x, this.z, PICKUP_SIZE[0] + m, PICKUP_SIZE[1] + m, 0) : []);
  }

  /** Where a unit at `u` stands to take a pickup: just outside its crate on its side (other kinds: undefined). */
  approachFrom(u) {
    if (this.interactKind !== 'pickup' || !this.object3d) return { x: this.x, z: this.z };
    const dx = u.x - this.x, dz = u.z - this.z, d = Math.hypot(dx, dz) || 1, r = PICKUP_SIZE[0] / 2 + BODY_NAV + 0.1;
    return d <= r ? { x: u.x, z: u.z } : { x: this.x + (dx / d) * r, z: this.z + (dz / d) * r };
  }

  /** Destroyed state only (flags, grid, burnt look) with no events/noise/callbacks — used by destroy() and deserialize(). */
  _applyDestroyedState() {
    this.destroyed = true;
    this.alive = false;
    this.hp = 0;
    const w = this.world;
    if (w) w._irreversibleVisual = true;
    const wreck = w && this.owner ? fuelWreckNav(this.params?.structure) : null;
    // a standing wreck (user: "Wrecks stay solid"): its footprint blocks exactly as the intact structure's did — its
    // cells untouched — so men walk round the burnt shell and sight lines stay as they were
    this._standing = !wreck && !!(w && this.owner) && this.wreckStands();
    if (wreck) this._stampWreck(w.grid, wreck); // §7 fuel tanks: the wreck still stands there (docs/fuel-tanks.md)
    else if (!this._standing && w && this.owner) w.grid.clearOwner(this.owner);
    if (w && this._crestCells?.length) {
      // the crest is gone: its cells become the breach (deep water), so the two banks are split again and
      // every path over the dam is invalidated (replay m03: troops walked over the destroyed dam)
      const g = w.grid;
      for (const k of this._crestCells) { g.terrain[k] = T.WATER; g.bridge[k] = 0; g.elev[k] = 0; } // a raised crest (M3) too
      g.bridgeVer++;
      // 'flood': the surge drowns the wadeable toe ledge below the dam (mission `floodPoly`)
      const S = this.params?.structure;
      if (S?.destroyFx?.includes('flood') && Array.isArray(S.floodPoly)) g.fillPoly(S.floodPoly, 'terrain', T.WATER);
      g.version++;
    }
    // library buildings swap to their modelled destroyed variant (art/building-props.js), static vehicles to their
    // wreck (art/static-vehicles.js); breakable gates break apart (render/gate-smash-visuals.js); others burn in place
    if (gateModelOf(this.object3d)) { /* smash visuals */ } else if (this.object3d?.userData?.destroy?.()) { /* swapped */ } else if (this.object3d && this.bunker) {
      // a procedural bunker / casemate: a ruin of the model itself (caved-in roof, rubble, soot at the blast), not black
      const S = this.params?.structure || {};
      if (!this.object3d.userData.wrecked) {
        this.object3d.userData.wrecked = true;
        wreckBunker(this.object3d, this.object3d, { id: S.id ?? this.tag ?? String(this.id), centre: S.entry?.charge ?? [this.x, this.z], x0: this.x, z0: this.z,
          w: S.w ?? this.radius * 2, d: S.d ?? this.radius * 2, rot: S.rot ?? 0, theater: w?.mission?.theater, height: S.h,
          groundY: w?.groundY ? (gx, gz) => w.groundY(gx, gz) : null });
      }
    } else if (this.object3d && !this.object3d.userData.charred) {
      // no modelled wreck: the model itself, burnt where it stands (art/wreck-char.js) — every material its charred
      // copy (cached per material, shared by every wreck: no new material per mesh or per blast, its programs linked
      // at load: Game.loadMission's warm-up), the soot heaviest round the blast and the fire and climbing above them.
      // It keeps its shape: it used to turn one flat black and slump to a third of its height.
      // Its shape wrecked too (art/char-ruin.js: a roof sagged and holed with charred rafters over a gutted inside, a
      // mast buckled with its top snapped off, a soot skirt round its foot): built at load, swapped in now.
      this.object3d.userData.charred = true;
      const ruin = this.prepareCharWreck();
      ruin?.apply();
      charObject(this.object3d, { double: !!ruin?.double });
      const S = this.params?.structure || {}, x = S.x ?? this.x, z = S.z ?? this.z;
      if (w) {
        const gy = this._groundAt(x, z);
        addCharSpots(w, structureSpots({ ...S, x, z, r: S.r ?? this.radius, h: ruin?.H ?? S.h }, gy, String(S.id ?? this.tag ?? this.id)));
      }
    }
    // (the ruin's levels of detail it does not show yet: their buffers go up a few a frame from now on, not all in the
    // frame the camera first sees them — engine/geometry-warm.js; visual only)
    if (this.object3d) queueGeometryUpload(this.object3d);
  }

  /** Ground height under (x, z) for the wreck's look (the world's drawn ground, else the model's foot). */
  _groundAt(x, z) {
    const w = this.world, gy = typeof w?.groundY === 'function' ? w.groundY(x, z) : this.object3d?.getWorldPosition(new THREE.Vector3()).y;
    return Number.isFinite(gy) ? gy : 0;
  }

  /**
   * The destroyed shape of a model without a modelled wreck (art/char-ruin.js), prepared off the scene — at load
   * (Game.loadMission, with its warm-up copies) or, failing that, at the blast. Visual only. @returns {object|null}
   */
  prepareCharWreck() {
    if (this._charRuin !== undefined) return this._charRuin;
    if (!this.object3d || this.wreckLook() !== 'char') return (this._charRuin = null);
    const S = this.params?.structure || {}, x = S.x ?? this.x, z = S.z ?? this.z;
    const r = (S.r ?? this.radius ?? 1) * 2;
    this._charRuin = prepareCharRuin(this.object3d, { id: String(S.id ?? this.tag ?? this.id), x, z, w: S.w ?? r, d: S.d ?? r, rot: S.rot ?? 0, gy: this._groundAt(x, z), type: S.type, theater: this.world?.mission?.theater }) || null;
    const subs = this.world?._subs, ruin = this._charRuin;
    if (ruin && Array.isArray(subs)) subs.push(() => ruin.dispose());
    return ruin;
  }

  /**
   * Does its wreck stand where it stood, blocking as the intact structure did (user: "Wrecks stay solid")? From its
   * definition alone — the same answer with or without a drawn model (the logic-only runs). Not: a door, gate or
   * barrier, a drum, an OPENS_WHEN_DESTROYED type, a dam crest or a boat that sinks (destroyFx removeCrest / flood /
   * sink*), a fuel tank (its own wreck nav: art/fuel-tanks.js), a structure marked `wreckOpen`.
   */
  wreckStands() {
    const S = this.params?.structure;
    if (!S || !this.destructible || this.interactKind === 'door' || this.interactKind === 'barrel' || this.barrier || S.wreckOpen) return false;
    if (OPENS_WHEN_DESTROYED.has(S.type)) return false;
    if ((S.destroyFx || []).some((f) => f === 'removeCrest' || f === 'flood' || /^sink/.test(f))) return false;
    return !fuelWreckNav(S);
  }

  /**
   * The look this destructible's destroyed state takes (_applyDestroyedState): 'gate' (smashed apart), 'model' (a
   * modelled wreck: a library ruin, a vehicle's wreck), 'bunker' (wrecked in place), 'char' (its own model burnt:
   * art/wreck-char.js) — null without a model. Asked at load to link the charred programs ahead (Game.loadMission).
   */
  wreckLook() {
    const o = this.object3d;
    if (!o) return null;
    if (gateModelOf(o)) return 'gate';
    const ud = o.userData || {};
    if (typeof ud.destroy === 'function' && (typeof ud.hasWreck === 'function' ? ud.hasWreck() : true)) return 'model';
    return this.bunker ? 'bunker' : 'char';
  }

  /**
   * Fuel structures with a walkable deck (M8's mission walkways, a library deck such as M18's elevated grating):
   * remember the raised cells over the footprint (cells standing > 1 m above the surrounding ground), so the deck goes
   * with the tanks (§7).
   */
  _recordWreckDeck(world) {
    const S = this.params?.structure, nav = fuelWreckNav(S);
    if (!nav || !world?.grid || this._wreckDeck) return;
    const g = world.grid, rot = S.rot ?? 0;
    const w = S.w ?? (S.r ?? 2) * 2, d = S.d ?? (S.r ?? 2) * 2, inner = [], ring = [];
    for (let k = 0; k < g.size; k++) {
      const x = (k % g.cols + 0.5) * g.cell, z = (Math.floor(k / g.cols) + 0.5) * g.cell;
      const dx = x - S.x, dz = z - S.z, lx = Math.abs(dx * Math.cos(rot) + dz * Math.sin(rot)), lz = Math.abs(-dx * Math.sin(rot) + dz * Math.cos(rot));
      if (lx <= w / 2 && lz <= d / 2) inner.push(k);
      else if (lx <= w / 2 + 1.5 && lz <= d / 2 + 1.5) ring.push(g.elev[k]);
    }
    ring.sort((a, b) => a - b);
    const ground = ring.length ? ring[ring.length >> 1] : 0;
    const cells = inner.filter((k) => g.elev[k] > ground + 1.0);
    if (cells.length) this._wreckDeck = { cells, ground };
  }

  /** Destroyed fuel structure: keep its footprint blocked; a deck's raised cells fall to the ground (§7). */
  _stampWreck(g, nav) {
    const S = this.params.structure, cls = B[nav.block] ?? B.HIGH, O = g.owner, own = this.owner;
    // (the owner's cells by TypedArray indexOf, as grid.clearOwner: not a test of every cell of the map in the blast's
    // tick; the same cells lowered. Their rows go with the version bump below — NavGrid.dirtyRowsSince — so the caches
    // kept per grid version (pathfinding's static layers, the gun arcs) redo those rows only)
    let j0 = Infinity, j1 = -Infinity;
    for (let k = O.indexOf(own); k >= 0 && k < g.size; k = O.indexOf(own, k + 1)) {
      if (g.block[k] > cls) { g.block[k] = cls; const j = (k / g.cols) | 0; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    }
    const deck = this._wreckDeck;
    if (deck?.cells.length) {
      this._deckFell = true; // anyone on the deck goes down with it (destroy → _killOnCrest)
      const set = new Set(deck.cells);
      for (const k of deck.cells) {
        const x = (k % g.cols + 0.5) * g.cell, z = (Math.floor(k / g.cols) + 0.5) * g.cell;
        g.elev[k] = deck.ground;
        g.bridge[k] = 0;
        g.owner[k] = this.owner;
        g.block[k] = nav.lowQuarter && inLocalQuarter(S, x, z, nav.lowQuarter) ? B.LOW : cls;
      }
      g.bridgeVer++;
      // the ladders up to the deck (mission or library) lead nowhere now
      for (const l of g.links || []) if (l.enabled && (set.has(l.ka) || set.has(l.kb))) g.setLinkEnabled(l.id, false);
      g.version++; // (the deck's ground, bridge cells and ladders change too: a plain bump, every per-version cache redone)
      return;
    }
    if (g._bumpRows) g._bumpRows(j0, j1); else g.version++; // (no cell lowered: an empty range, still a new version)
  }

  _killOnCrest(source) {
    const w = this.world, g = w.grid, set = new Set([...(this._crestCells || []), ...(this._deckFell ? this._wreckDeck.cells : [])]);
    for (const u of [...w.commandos, ...w.enemies]) {
      if (!u.alive || u.state === 'inVehicle') continue;
      const i = Math.floor(u.x / g.cell), j = Math.floor(u.z / g.cell);
      if (set.has(j * g.cols + i)) u.takeDamage?.(1e5, source, 'explosion');
    }
  }

  /** Open/close a door or gate: toggles the grid cells it owns between blocked and free. */
  setOpen(open, quiet = false) {
    if (this.interactKind !== 'door' || this.locked) return false;
    if (this.destroyed && !open) return false; // a rammed-through gate stays broken open
    const g = this.world?.grid;
    this.open = !!open;
    if (g && this.owner && !this.enterable) {
      if (this.open) {
        this._savedCells = [];
        for (let k = 0; k < g.size; k++) if (g.owner[k] === this.owner) this._savedCells.push(k, g.block[k]);
        for (let q = 0; q < this._savedCells.length; q += 2) g.block[this._savedCells[q]] = B.NONE;
      } else if (this._savedCells) {
        for (let q = 0; q < this._savedCells.length; q += 2) g.block[this._savedCells[q]] = this._savedCells[q + 1];
      }
      g.version++;
    }
    const gm = gateModelOf(this.object3d); // breakable gate model: swing the leaves / raise the boom (§3.7 addendum)
    if (this.object3d && !this.enterable && !this._smashing) { if (gm) gm.setOpen(this.open, quiet); else this.object3d.visible = !this.open; }
    if (!quiet) this.world?.events.emit('door', { id: this.tag ?? this.id, open: this.open });
    return true;
  }

  /**
   * §3.7 ramming: a fast vehicle smashes through this barrier / light gate. Gates are forced open (even
   * locked) and stay broken; the grid cells clear. A crash (noise), never an explosion.
   * @returns {boolean} true when it broke now
   */
  ramBreak(source = null) {
    if (this.destroyed) return false;
    const w = this.world;
    this._smashing = true; // the smash visuals own a breakable gate's model (render/gate-smash-visuals.js)
    if (this.interactKind === 'door') { this.locked = false; this.setOpen(true, true); }
    this._applyDestroyedState();
    this._smashing = false;
    if (this.object3d && this.interactKind === 'door' && !gateModelOf(this.object3d)) this.object3d.visible = false;
    if (w) {
      // gate smash (world/breakables.js): impact → outcome; the physics breaks the pre-fractured model
      if (source?.kind === 'vehicle') this.smash = smashGate(this, source);
      w.grid.version++;
      w.emitNoise?.(this.x, this.z, CONFIG.vehicles.ramNoise, 'crash', source);
      w.events.emit('structure:destroyed', { id: this.tag ?? this.id, type: 'barrier', owner: this.owner, cause: 'ram', source });
    }
    this.onDestroyed?.(this, w, source, 'ram');
    return true;
  }

  // ------------------------------------------------------------ hideouts (§3.2)

  /** Hide a unit inside an enterable door: state 'hidden', invisible to all. */
  admit(unit) {
    if (!this.enterable || this.destroyed || this.occupants.includes(unit)) return false;
    this.occupants.push(unit);
    unit.stop?.();
    unit.state = 'hidden';
    unit.hidden = true;
    unit.hideout = this;
    unit.setPosition?.(this.x, this.z);
    if (unit.object3d) unit.object3d.visible = false;
    this.world?.events.emit('door', { id: this.tag ?? this.id, open: true, unit, enter: true });
    return true;
  }

  /** Let a hidden unit out beside the door. */
  release(unit) {
    const k = this.occupants.indexOf(unit);
    if (k < 0) return false;
    this.occupants.splice(k, 1);
    unit.state = unit.alive ? 'active' : 'dead';
    unit.hidden = false;
    unit.hideout = null;
    const out = this.params.exit || null;
    const p = out ? { x: out[0], z: out[1] } : this.world?.grid.nearestWalkable?.(this.x, this.z, 3) || { x: this.x, z: this.z };
    unit.setPosition?.(p.x, p.z);
    // he stands on the ground outside the door: a door on a roof (M12's rooftop shack) lets him out at roof height (a
    // unit's y only follows the ground while he walks a path; a man let out at y 0 on the roof was taken for a man in
    // the street below by the roof rule, and planned his first crawl as one)
    const g = this.world?.grid;
    if (g?.elevAt) unit.y = g.surfaceY ? g.surfaceY(p.x, p.z) : g.elevAt(p.x, p.z);
    if (unit.object3d) unit.object3d.visible = true;
    this.world?.events.emit('door', { id: this.tag ?? this.id, open: true, unit, enter: false });
    return true;
  }

  /**
   * BCD captive stowing (docs/expansion/MECHANICS.md): the cuffed captive `c` carries is put inside this enterable
   * building — hidden like a man in a hideout (state 'hidden', out of every cone; bcd-brain bcdScan never finds him),
   * still cuffed. The carrier stays outside. He stays in there (only the building's destruction brings him out).
   */
  stow(c) {
    const u = c.carrying;
    if (!stowable(u, this.world) || !this.enterable || this.destroyed) return false;
    const mode = c.carryMode || null;
    c.carrying = null; c.carryMode = null; c.carryTransition = null;
    u.carriedBy = null;
    u.state = 'bound';
    if (!this.admit(u)) { u.state = 'carried'; u.carriedBy = c; c.carrying = u; c.carryMode = mode; return false; }
    c.refreshAbilities?.();
    this.world?.events.emit('load:dropped', { carrier: c, load: u, how: 'stowed', mode, door: this });
    return true;
  }

  // ------------------------------------------------------------ activation

  /** Can `commando` operate / pick this up? @returns {true|string} reason when not */
  canUse(commando) {
    if (this.destroyed || this.removed) return 'Nothing there.';
    const role = commando?.role;
    if (this.roles && !this.roles.includes(role)) return "Can't use that.";
    // (BCD: a cuffed captive on his shoulder goes inside an enterable building — stow)
    if (this.interactKind === 'door' && this.enterable && commando?.carrying && stowable(commando.carrying, this.world)) return true;
    switch (this.interactKind) {
      case 'door':
        if (this.enterable) return commando.carrying ? "Can't take that inside." : true;
        if (this.locked) return 'Locked.';
        // BCD `door: 'enemy'` on a gate structure (LIGHTS OUT e05's radio casemate): from outside only the garrison opens
        // it — a puppet works it through interact(), which never asks canUse (abilities/bcd-puppet.js). From the inside
        // (the side of the structure's `inside` point) it opens to anyone, and an open leaf is pulled to from either side
        if (this.params?.structure?.door === 'enemy' && this.world?.rules?.puppet && !this.open && !onDoorInside(this, commando)) return 'Locked from their side.';
        return true;
      case 'pickup': case 'ammo':
        if (this.count <= 0) return 'Empty.';
        return canPickUp(role, this.itemId) ? true : "Can't pick that up.";
      case 'crate':
        return Object.entries(this.contents || {}).some(([id, n]) => n > 0 && canPickUp(role, id)) ? true : 'Nothing for me in there.';
      case 'clothesline':
        if (role !== 'spy') return 'Only the Spy can wear it.';
        if (this.count <= 0) return 'No uniform left.';
        if (this.world?.rules?.spyUniformFromCaptives) { // BCD §1.6: adds a typed entry to the wardrobe
          return wardrobeOf(commando).includes(this.params.uniform ?? 'soldier') ? 'Already has that uniform.' : true;
        }
        if (commando.disguised || commando.has?.('uniform')) return 'Already has a uniform.';
        return true;
      case 'ladder':
        if (!this.linkId) return 'No ladder.';
        if (this.lowered) return 'Already down.';
        if (this.top && Math.abs((commando.y || 0) - (this.top.y ?? 0)) > 0.6) return 'Lower it from the top.';
        return true;
      case 'jail':
        if (!this.jailed().length) return 'Nobody inside.';
        // §4.10 rescue only "while no enemy sees him" — checked at the order and again at the 1.5 s completion.
        if (seenByEnemy(this.world, commando)) return 'They can see you.';
        return true;
      case 'switch': case 'lever': case 'valve': case 'phone':
        return true;
      default:
        return "Can't use that.";
    }
  }

  /** Units jailed behind this jail door. */
  jailed() {
    const w = this.world;
    if (!w) return [];
    const id = this.tag ?? this.id;
    return w.commandos.filter((c) => c.alive && c.state === 'jailed' && (c.jailId == null || c.jailId === id || c.jailId === this.params.jailId));
  }

  /** Give `n` of an item to a commando (gainItem refreshes his ability list). */
  static give(commando, id, n) {
    if (commando.gainItem) commando.gainItem(id, n);
    else commando.inventory.set(id, (commando.inventory.get(id) || 0) + n);
  }

  /** A commando uses this interactable (pickup / door / switch …). Returns true on success. */
  interact(commando) {
    const w = this.world;
    const id = this.tag ?? this.id;
    switch (this.interactKind) {
      case 'door':
        if (this.enterable) return commando.carrying ? this.stow(commando) : this.admit(commando);
        return this.setOpen(!this.open);
      case 'switch': case 'lever': case 'valve': {
        const live = () => this.targets.filter((k) => w?.fencePower?.get(k)).length;
        const was = live();
        this.on = !this.on;
        this._applyTargets();
        w?.events.emit('device', { id, sfx: this.interactKind === 'valve' ? 'valve_turn' : 'switch_throw', x: this.x, z: this.z, on: this.on });
        if (live() < was) w?.events.emit('device', { id, sfx: 'power_down', x: this.x, z: this.z, on: true }); // a fence goes dead: its hum dies
        w?.events.emit('message', { text: `${this.interactKind === 'switch' ? 'Switch' : 'Lever'} ${this.on ? 'on' : 'off'}.`, kind: 'info' });
        return true;
      }
      case 'phone':
        this.ringing = CONFIG.abilities.phoneRing ?? 10;
        this._pulseT = 0;
        w?.events.emit('device', { id, sfx: 'telephone_ring', x: this.x, z: this.z, on: true });
        return true;
      case 'ladder':
        w?.grid.setLinkEnabled(this.linkId, true);
        this.lowered = true;
        w?.events.emit('device', { id, sfx: 'gate_creak', x: this.x, z: this.z, on: true });
        return true;
      case 'clothesline':
        this.count = 0;
        if (w?.rules?.spyUniformFromCaptives) addToWardrobe(commando, this.params.uniform ?? 'soldier'); // BCD §1.6
        else Interactable.give(commando, 'uniform', 1);
        if (this.object3d) { // the uniform leaves the line; posts and the rest of the laundry stay
          const u = this.object3d.getObjectByName?.('clothesline_uniform');
          if (u) u.visible = false; else this.object3d.visible = false;
        }
        return true;
      case 'jail':
        for (const u of this.jailed()) {
          u.state = 'active';
          if (u.object3d) u.object3d.visible = true;
          const p = w?.grid.nearestWalkable?.(this.x, this.z, 3) || { x: this.x, z: this.z };
          u.setPosition?.(p.x, p.z);
          if (w?.grid?.elevAt) u.y = w.grid.surfaceY ? w.grid.surfaceY(p.x, p.z) : w.grid.elevAt(p.x, p.z); // (as release)
          w?.events.emit('unit:freed', { unit: u, jailId: id, by: commando });
        }
        return true;
      case 'pickup': case 'ammo': {
        if (!commando?.inventory || this.count <= 0) return false;
        if (this.itemId === 'uniform' && w?.rules?.spyUniformFromCaptives) addToWardrobe(commando, this.params.uniform ?? 'soldier'); // BCD §1.6 (M5 UNIFORME: officer)
        else Interactable.give(commando, this.itemId, this.count);
        w?.events.emit('message', { text: `${commando.nickname || 'Commando'} picked up ${this.itemId}.`, kind: 'info', unit: commando });
        this.count = 0;
        this.alive = false;
        this._pickupNav(w, false);
        w?.removeLater?.(this);
        return true;
      }
      case 'crate': {
        let took = false;
        for (const [item, n] of Object.entries(this.contents || {})) {
          if (n > 0 && canPickUp(commando.role, item)) {
            Interactable.give(commando, item, n);
            this.contents[item] = 0;
            took = true;
          }
        }
        if (took && Object.values(this.contents).every((n) => !(n > 0))) { this.alive = false; w?.removeLater?.(this); }
        return took;
      }
      default: return false;
    }
  }

  /** Switch targets: electric fence power (world.fencePower), doors (open), ladders (enable). */
  _applyTargets() {
    const w = this.world;
    if (!w) return;
    for (const id of this.targets) {
      // electric fence: the switch cuts the power when turned (on = power off unless `powers:true`)
      if (w.fencePower?.has(id)) { w.fencePower.set(id, this.params.powers ? this.on : !this.on); continue; }
      const t = w.byId(id);
      if (t?.interactKind === 'door') t.setOpen(this.on);
      else if (t?.interactKind === 'ladder') { w.grid.setLinkEnabled(t.linkId, this.on); t.lowered = this.on; }
    }
  }

  update(dt) {
    if (this.interactKind === 'phone' && this.ringing > 0) {
      this.ringing -= dt;
      this._pulseT -= dt;
      const N = CONFIG.stealth.noise.phone;
      if (this._pulseT <= 0) {
        this._pulseT = N.pulse;
        this.world?.emitNoise(this.x, this.z, N.radius, 'phone', this, N.level);
      }
      if (this.ringing <= 0) this.world?.events.emit('device', { id: this.tag ?? this.id, sfx: 'telephone_ring', x: this.x, z: this.z, on: false });
    }
  }

  /** True when (x, z) is inside the extraction zone. */
  contains(x, z) {
    return Math.hypot(x - this.x, z - this.z) <= (this.r || this.radius);
  }

  serialize() {
    return {
      ...super.serialize(), interactKind: this.interactKind, hp: this.hp, destroyed: this.destroyed, open: this.open, on: this.on,
      count: this.count, contents: this.contents, lowered: !!this.lowered, ringing: this.ringing,
      occupants: this.occupants.map((u) => u.id),
      ...(this.params?.pack ? { itemId: this.itemId, pack: true } : null), // BCD cigarette pack thrown in play (respawned)
      ...(this.smash ? { smash: this.smash } : null), // gate smash record (world/breakables.js)
      // an open door's shut-state cells: the saved grid holds them open, so they cannot be re-read on load
      ...(this.open && this._savedCells ? { savedCells: this._savedCells.slice() } : {}),
    };
  }

  deserialize(d) {
    super.deserialize(d);
    this.hp = d.hp ?? this.hp;
    if (d.smash) this.smash = d.smash;
    if (d.destroyed && !this.destroyed) this._applyDestroyedState(); // no side effects on load
    if (d.open !== this.open) { // grid cells + visibility only, quiet on load; a lock refuses hands, not a load
      const lk = this.locked;
      this.locked = false;
      this.setOpen(!!d.open, true);
      this.locked = lk;
    }
    if (this.open && Array.isArray(d.savedCells)) this._savedCells = d.savedCells.slice();
    this.on = !!d.on;
    this.count = d.count ?? this.count;
    if (this.interactKind === 'clothesline' && this.count <= 0) { // a load after she took it: the line stays bare
      const u = this.object3d?.getObjectByName?.('clothesline_uniform');
      if (u) u.visible = false;
    }
    if (d.contents) this.contents = { ...d.contents };
    this.lowered = !!d.lowered;
    this.ringing = d.ringing ?? 0;
    const w = this.world;
    this.occupants = (d.occupants || []).map((uid) => w?.byId(uid)).filter(Boolean);
    for (const u of this.occupants) u.hideout = this;
  }
}

/**
 * Explosive fuel drum (§3.4 carry, §3.6 `barrel` class). Carried by the Green Beret (`carriedBy`), explodes when
 * shot by any bullet (takeDamage) or ignited by a nearby explosion (`ignite(delay)`, chain 0.2 s).
 * `hidesBody`: the body hidden under it (§3.4 body-in-barrel).
 */
export class Barrel extends Interactable {
  constructor(o = {}) {
    super({ ...o, interactKind: 'barrel', radius: o.radius ?? 0.4, dynamic: true });
    // (fields that change, first in a blast's chain: from the start — core/shapes.js)
    this.exploded = true; this.exploded = false;
    doubleFields(this, -1, 'fuse');
    anyFields(this, null, 'igniter');
    this.hidesBody = null;
    /** Its turn about its own axis in the carrier's hands: its heading less his when he took it (rad). */
    this.carrySpin = 0;
    /** Visual pairing while it changes hands (art/barrel-carry.js; not saved): {by, t, dur, spot}. */
    this.pendingLift = null;
    this.pendingDrop = null;
    this.pickRadius = 0.6;
    this.pickHeight = 0.5;
    if (o.keepWreck) {                                   // a process column (M11): the whole tank is the target
      this.pickRadius = o.structure?.r ?? 1.5;
      this.pickHeight = 3;
    }
    if (!this.object3d) {
      // a red-painted 200 l steel drum (art/kit-props.js; placeholder-art pass: was a plain red cylinder)
      const g = buildExplosiveDrum(o.variant ?? o.structure?.variant, seedOf(o.id ?? `${this.x},${this.z}`));
      g.position.set(this.x, 0, this.z);
      this.object3d = g;
    }
  }

  /** Any bullet or explosion sets it off (§3.6 "Shooting a barrel with any bullet or vehicle weapon detonates it"). */
  takeDamage(amount, source) {
    if (this.exploded || amount <= 0) return;
    this.ignite(0, source);
    // a bullet sets it off at once: the blast resolves before the shot's own noise is heard, so guards
    // killed by it never react to the shot first (replay m01: e11 'spotted' the Driver in the same tick)
    if (this.world) this.explode();
  }

  /** Explode after `delay` s (0 = next update). */
  ignite(delay = 0, by = null) {
    if (this.exploded) return;
    if (this.fuse < 0 || delay < this.fuse) this.fuse = delay;
    this.igniter = this.igniter || by;
  }

  explode() {
    if (this.exploded) return;
    this.exploded = true;
    this.alive = false;
    const w = this.world;
    const carrier = this.carriedBy;
    if (carrier) { carrier.carrying = null; this.carriedBy = null; }
    if (this.hidesBody) { this.hidesBody.hiddenUnderBarrel = false; this.hidesBody = null; }
    if (this.params.keepWreck && this.object3d) {       // the column's wreck stays (library destroyed variant)
      const o = this.object3d;
      this.object3d = null;
      o.userData.destroy?.();
    }
    if (w) {
      this._navRest();
      explodeHook.fn?.(w, this.x, this.z, 'barrel', this, this.igniter);
      w.removeLater(this);
    }
  }

  /** A standing drum is solid for walkers (grid nav-only block, placement rule e); carried or gone it is not. */
  _navRest() {
    const g = this.world?.grid;
    if (!g?.navStamp) return;
    const rest = !this.exploded && !this.carriedBy && !this.removed;
    g.navStamp(`barrel:${this.id}`, rest ? g.rectCells(this.x, this.z, 0.7, 0.7, 0) : []);
    this._navAt = rest ? { x: this.x, z: this.z } : null;
  }

  update(dt) {
    const rest = !this.exploded && !this.carriedBy;
    if (rest ? (this._navAt?.x !== this.x || this._navAt?.z !== this.z) : this._navAt) this._navRest();
    if (this.exploded) return;
    if (this.carriedBy) {
      const c = this.carriedBy;
      this.x = c.x + Math.cos(c.heading) * 0.35;
      this.z = c.z + Math.sin(c.heading) * 0.35;
      this.y = (c.y || 0) + 0.9;
    } else if (this.hidesBody) {
      this.y = 0;
    }
    if (this.fuse >= 0) {
      this.fuse -= dt;
      if (this.fuse <= 0) this.explode();
    }
  }

  /**
   * A carried drum rides the carrier's hands (art/barrel-carry.js barrelCarryFrame, after every model's update) while
   * he plays the barrel clips. Without them (a placeholder body, a kit without the clips) it rides his BODY instead: the
   * pelvis' live offset from its rest spot over his root — the bob, the sway, the lean — moves the drum placed from his
   * sim transform (Barrel.update has no gait in it), lagged a touch so the load feels heavy. Visual only.
   * The rest spot is taken once he stands with the load (no pick-up clip playing: the first carried frame still had
   * him crouched from the pick-up, pelvis 0.55 m against 1.06 standing, and the drum rode 0.47 m high for the whole
   * carry — capture 2026-10-22) and then follows his mean pose; every offset is clamped (up/down too).
   */
  renderUpdate(dt) {
    const o = this.object3d, c = this.carriedBy;
    if (!o) return;
    if (!c || this.exploded || !c.model?.root || !c.object3d || gripBones(c)) {
      if (this._ride) { this._ride = null; if (!this._drumPosed) { o.rotation.x = 0; o.rotation.z = 0; } }
      return;
    }
    let R = this._ride;
    if (!R || R.carrier !== c) {
      let pelvis = null;
      c.model.root.traverse((n) => { if (!pelvis && (n.isBone || n.type === 'Bone') && n.name === 'pelvis') pelvis = n; });
      if (!pelvis) { this._ride = null; return; }
      R = this._ride = { carrier: c, pelvis, rest: null, y: 0, f: 0, s: 0 };
    }
    R.pelvis.updateWorldMatrix(true, false);
    const e = R.pelvis.matrixWorld.elements, root = c.object3d.position;
    const dx = e[12] - root.x, dy = e[13] - root.y, dz = e[14] - root.z;
    const fx = Math.cos(c.heading), fz = Math.sin(c.heading);
    const fwd = dx * fx + dz * fz, side = dz * fx - dx * fz;   // the pelvis in his frame (fwd / his left)
    if (!R.rest) {                                            // baseline once he stands with the load
      if (c._animOverride) return;
      R.rest = { y: dy, f: fwd, s: side };
    }
    const kr = dt > 0 ? Math.min(1, dt / 1.5) : 0;            // the rest follows his mean pose (1.5 s)
    R.rest.y += (dy - R.rest.y) * kr; R.rest.f += (fwd - R.rest.f) * kr; R.rest.s += (side - R.rest.s) * kr;
    const k = dt > 0 ? Math.min(1, dt / 0.12) : 0;            // a heavy load lags the body a little
    R.y += ((dy - R.rest.y) * 0.92 - R.y) * k;
    R.f += ((fwd - R.rest.f) * 0.92 - R.f) * k;
    R.s += ((side - R.rest.s) * 0.92 - R.s) * k;
    const cl = (v) => Math.max(-0.07, Math.min(0.07, v));
    o.position.y += cl(R.y);
    o.position.x += fx * cl(R.f) - fz * cl(R.s);
    o.position.z += fz * cl(R.f) + fx * cl(R.s);
    o.rotation.x = cl(-R.f * 1.1);
    o.rotation.z = cl(R.s * 1.1);
  }

  canUse(commando) {
    if (this.exploded) return 'Nothing there.';
    if (this.carriedBy) return 'Already carried.';
    if (this.params.carriable === false) return 'Too heavy to move.';     // a fixed tank that bursts like a drum (M11)
    return canPickUp(commando?.role, 'barrel') ? true : "Can't pick that up.";
  }

  serialize() {
    return { ...super.serialize(), exploded: this.exploded, fuse: this.fuse, carriedBy: this.carriedBy?.id ?? null, hidesBody: this.hidesBody?.id ?? null,
      ...(this.carrySpin ? { carrySpin: this.carrySpin } : null) };
  }

  deserialize(d) {
    super.deserialize(d);
    this.exploded = !!d.exploded;
    this.fuse = d.fuse ?? -1;
    const w = this.world;
    this.carriedBy = d.carriedBy != null ? w?.byId(d.carriedBy) || null : null;
    if (this.carriedBy) this.carriedBy.carrying = this;
    this.carrySpin = d.carrySpin || 0;
    this.hidesBody = d.hidesBody != null ? w?.byId(d.hidesBody) || null : null;
  }
}

/**
 * Late-bound explosion function (abilities/explosions.js registers applyExplosion here, so this module has
 * no import cycle with the abilities package). Signature (world, x, z, cls, sourceEntity, killer).
 */
export const explodeHook = { fn: null };

/** Pickup marker mesh (small crate). */
/** Pickup crate (m, w × d) and the body clearance kept round it (placement RULES.bodyNav). */
const PICKUP_SIZE = [0.5, 0.4], BODY_NAV = RULES.bodyNav;

/**
 * BCD captive stowing (docs/expansion/MECHANICS.md): may `u` be put inside an enterable building? A live enemy who is
 * cuffed (`ko: 'bound'`, not on strings) in a world whose ruleset has handcuffs. Off under BEL (bodies never go inside:
 * "Can't take that inside.").
 */
/**
 * Is `c` on the inside of a `door: 'enemy'` gate (BCD): the side of the door's plane its structure's `inside` point is on?
 * The plane runs along the leaf (the gate's `rot`). No `inside` given: no side opens to a commando (both are "outside").
 */
export function onDoorInside(door, c) {
  const S = door?.params?.structure, ins = S?.inside;
  if (!ins || !c) return false;
  const r = S.rot ?? door.params?.rot ?? 0, nx = -Math.sin(r), nz = Math.cos(r);
  const side = (x, z) => (x - door.x) * nx + (z - door.z) * nz;
  const a = side(ins[0], ins[1]), b = side(c.x, c.z);
  return a !== 0 && Math.sign(a) === Math.sign(b);
}

export function stowable(u, world) {
  return !!(u && u.kind === 'enemy' && u.alive && u.ko === 'bound' && !u.puppetOf && world?.rules?.handcuffs);
}

/**
 * §7.3 `hideout` (dossier D1, M12): a commando whose spawn names a structure starts inside its enterable door
 * ("<structureId>:door"), hidden from the first tick — the same `admit` a door click uses. Called right after the
 * commando is added (the map's doors exist by then). Returns true when he was let in.
 */
export function admitAtSpawn(world, unit, structureId) {
  if (!structureId || !unit || unit.hidden) return false;
  const door = (world.interactables || []).find((i) => i.interactKind === 'door' && i.enterable && (i.tag === `${structureId}:door` || i.id === `${structureId}:door`));
  return !!door && door.admit(unit);
}

export function createPickup(itemId, x, z, count = 1, extra = {}) {
  const [w, d] = PICKUP_SIZE;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, .35, d).toNonIndexed(), freightFinish('fir'));
  // M19 packs the remote charges inside a chest turned thirty degrees.
  const depth = itemId === 'remoteBomb' ? .365 : d;
  if (extra.pack) landedPacket(m);
  else dispatchCase(m, { w, d: depth, h: .355, y: -.18, olive: itemId === 'documents' }, rng(seedOf(`${itemId}:${x},${z}`)));
  m.position.set(x, 0.18, z);
  m.castShadow = true;
  return new Interactable({ interactKind: 'pickup', x, z, itemId, count, object3d: m, tag: extra.id ?? null, ...extra });
}

/** Extraction zone (flat translucent ring on the ground). */
export function createExtraction(x, z, r) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 48), new THREE.MeshBasicMaterial({ color: 0x7fd07f, transparent: true, opacity: 0.45, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.04, z);
  return new Interactable({ interactKind: 'extraction', x, z, r, object3d: ring, tag: 'extraction' });
}


/** Clothesline with the uniform on it (art/clothesline.js; Verlet laundry in the wind). */
function clotheslineMesh(spec) {
  const g = makeClothesline({ uniform: true });
  // (visual only: `visualAt` [x, z] / `visualY` / `visualRot` stand the rack where the mission's art puts it, e.g. on
  // M16's balcony B at 4.5 m against the wall; the use point stays the spec's x, z)
  g.position.set(spec.visualAt?.[0] ?? spec.x, spec.visualY ?? 0, spec.visualAt?.[1] ?? spec.z);
  g.rotation.y = -(spec.visualRot ?? spec.rot ?? spec.heading ?? 0);
  return g;
}

/** Small placeholder marker mesh for a device (art replaces it through the prop interfaces). */
function markerMesh(kind, x, z, snow) {
  const m = buildMarkerProp(kind, snow, 13 * x + 19 * z);
  m.position.set(x, 0, z);
  m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return m;
}

/**
 * Create an interactable from a mission `interactables[]` spec:
 * {interactKind|kind, x, z, id?, ...} — barrel | switch | lever | valve | phone | clothesline | ammo | crate |
 * jail | ladder | door (enterable hideout) | pickup.
 * @param {object} spec
 * @param {{meshes?: boolean, snow?: boolean}} [opts]
 */
export function createInteractable(spec, opts = {}) {
  const kind = spec.interactKind || spec.kind;
  const meshes = opts.meshes !== false;
  const base = { ...spec, interactKind: kind, tag: spec.id ?? null };
  if (INTERACTABLE_KINDS[kind]) return INTERACTABLE_KINDS[kind](base, opts); // registered kinds (BCD mechanics)
  switch (kind) {
    case 'barrel': return new Barrel(base);
    case 'ammo': return new Interactable({ ...base, itemId: 'sniperRifle', count: spec.count ?? CONFIG.abilities.ammoBox ?? 3, object3d: meshes ? markerMesh(kind, spec.x, spec.z, opts.snow) : null });
    case 'pickup': return createPickup(spec.itemId, spec.x, spec.z, spec.count ?? 1, { id: spec.id, ...(spec.uniform ? { uniform: spec.uniform } : null) });
    case 'clothesline': return new Interactable({ ...base, count: 1, object3d: meshes ? clotheslineMesh(spec) : null });
    default: return new Interactable({ ...base, object3d: meshes ? markerMesh(kind, spec.x, spec.z, opts.snow) : null });
  }
}

/**
 * World-space [x, z] of a structure's door (§7.3). `s.door` may be an [x, z] point, an {x, z} point, or a number:
 * the door side in radians local to `rot` (map-builder doorPoint convention: 0 = +x face, +90° = +z face, the default).
 * @returns {[number, number]}
 */
export function structureDoorPoint(s, pad = 0.6) {
  const door = s.door;
  if (Array.isArray(door)) return [door[0], door[1]];
  if (door && typeof door === 'object' && Number.isFinite(door.x)) return [door.x, door.z];
  const rot = s.rot ?? 0, side = typeof door === 'number' && Number.isFinite(door) ? door : Math.PI / 2;
  const across = Math.abs(Math.sin(side)) > 0.5;
  const reach = ((across ? s.d : s.w) ?? (s.r ? s.r * 2 : 6)) / 2 + pad;
  return [s.x + Math.cos(rot + side) * reach, s.z + Math.sin(rot + side) * reach];
}

/**
 * Add a normalized mission's interactables to the world: `mission.interactables[]`, a hideout door for every
 * structure with `enterable:true` (§3.2), a ladder device for every raised ladder (§3.2: lowered from the top),
 * and the electric-fence power table (`world.fencePower`: fence structure id → powered).
 * Called by map-builder after the grid links exist. Link ids follow map-builder addMissionLinks
 * (climbLinks first, then ladders).
 * @returns {Interactable[]}
 */
export function spawnMissionInteractables(world, mission, opts = {}) {
  const out = [];
  const add = (it) => { world.add(it); out.push(it); return it; };
  world.fencePower = world.fencePower || new Map();
  for (const s of mission.structures || []) {
    if ((s.electric || s.variant === 'electric') && s.id != null) world.fencePower.set(s.id, s.powered !== false);
    if (s.enterable) {
      // explicit mission door (point or side) → the building-library asset's main door (map-builder, when close) → south face
      const door = (s.door == null && world.structureDoors?.get?.(s.id)) || structureDoorPoint(s);
      add(new Interactable({ interactKind: 'door', enterable: true, x: door[0], z: door[1], id: s.id != null ? `${s.id}:door` : null, structure: s }));
    }
  }
  // raised ladders: prefer the map-builder's snapped registry (world.ladders: linkId + snapped top)
  if (Array.isArray(world.ladders)) {
    for (const l of world.ladders) {
      if (!l.raised) continue;
      const top = { x: l.top.x, z: l.top.z, y: l.top.y ?? 0 };
      add(new Interactable({ interactKind: 'ladder', x: top.x, z: top.z, top, linkId: l.linkId, id: l.id, tag: l.id, lowerTime: l.def?.lowerTime ?? 1.0 }));
    }
  }
  for (const l of Array.isArray(world.ladders) ? [] : mission.ladders || []) {
    if (!l.raised) continue;
    const top = { x: l.top[0], z: l.top[1], y: l.top[2] ?? 0 };
    const link = world.grid.links.find((g) => g.kind === 'ladder' && Math.hypot(g.b.x - top.x, g.b.z - top.z) < 0.01 && Math.hypot(g.a.x - l.x, g.a.z - l.z) < 0.01);
    add(new Interactable({ interactKind: 'ladder', x: top.x, z: top.z, top, linkId: l.linkId ?? link?.id ?? null, id: l.id ?? null }));
  }
  const appearance = mission.theater === 'snow' ? { ...opts, snow: true } : opts;
  for (const spec of mission.interactables || []) add(createInteractable(spec, appearance));
  return out;
}

export default Interactable;
