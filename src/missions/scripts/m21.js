/**
 * BEL Bonus Mission (m21) "Paris Burning" — original 1944 Paris geography & Resistance setpieces:
 *  - o1 `eiffel_jammer` (under the Eiffel Tower arch on Champ de Mars, 76.0, 174.5):
 *      Wehrmacht radio-jammer console blocking FFI Resistance comms; sabotaging it turns the jammer
 *      beacon green, breaks German radio silence across Paris, and completes o1.
 *  - o2 `bridge_switch` (Hôtel Meurice Kommandantur courtyard on Rue de Rivoli, 263.5, 82.5):
 *      Master Seine bridge detonator switch; throwing it extinguishes the blinking red Pont Royal
 *      demolition charges and completes o2.
 *  - o3 `notre_dame_bell` (West Portal of Notre-Dame de Paris on Île de la Cité, 398.5, 144.0):
 *      Once Oberstleutnant Kremer is eliminated, ringing the Great Bourdon Bell rope hoists a 3D
 *      French Tricolore banner in front of Notre-Dame, rings the liberation signal across Paris,
 *      and completes o3!
 * @module missions/scripts/m21
 */
import * as THREE from 'three';
import { addDevice } from '../setpiece-device.js';
import { buildM21ParisArt } from '../../art/m21-paris.js';

export const EIFFEL_JAMMER_AT = { x: 76.0,  z: 174.5 };
export const SWITCH_AT        = { x: 263.5, z: 82.5  };
export const NOTRE_DAME_BELL  = { x: 396.2, z: 137.8 };

const objective = (w, id) => (w.objectives || []).find((o) => o.id === id) || null;
const done = (w, id) => !!objective(w, id)?.done;

function setDone(w, id) {
  const o = objective(w, id);
  if (!o || o.done) return false;
  o.done = true;
  o.hidden = false;
  w.events.emit('objective:update', { objective: o });
  return true;
}

const say = (w, text, kind = 'info') => w.events.emit('message', { text, kind });

/** Hoist a visible 3D French Tricolore flag at the West Portal of Notre-Dame when the Bourdon rings! */
function hoistNotreDameTricolore(w) {
  if (!w.scene || w._m21Tricolore) return;
  const g = new THREE.Group();
  g.name = 'm21:tricolore_notre_dame';
  g.position.set(396.8, 0.05, 135.4);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.07, 6.2, 8),
    new THREE.MeshStandardMaterial({ color: 0xd6cfc0, roughness: 0.5, metalness: 0.35 }),
  );
  pole.position.y = 3.1;
  pole.castShadow = true;
  g.add(pole);
  const stripeColors = [0x1c3c8a, 0xeee9dc, 0xb8242a];
  for (let i = 0; i < 3; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 1.32, 0.06),
      new THREE.MeshStandardMaterial({ color: stripeColors[i], roughness: 0.78 }),
    );
    seg.position.set(0.36 + i * 0.68, 5.45, 0);
    seg.castShadow = true;
    g.add(seg);
  }
  w.scene.add(g);
  w._m21Tricolore = g;
}

function installEiffelJammer(w) {
  if (w.byId?.('eiffel_jammer')) return;
  const already = done(w, 'o1');
  addDevice(w, {
    id: 'eiffel_jammer',
    tag: 'eiffel_jammer',
    x: EIFFEL_JAMMER_AT.x,
    z: EIFFEL_JAMMER_AT.z,
    label: 'Eiffel Tower radio-jammer',
    sfx: 'switch_throw',
    activation: 1.0,
    light: true,
    blink: !already,
    on: already,
    onUse: (c, d) => {
      if (done(w, 'o1')) {
        say(w, 'The Eiffel Tower radio-jammer is already dead.');
        return false;
      }
      d.on = true;
      d.blink = false;
      const lamp = d.object3d?.userData?.lamp;
      if (lamp) {
        lamp.material.color.setHex(0x186622);
        lamp.material.emissive.setHex(0x20dd44);
        lamp.material.emissiveIntensity = 1.2;
      }
      setDone(w, 'o1');
      say(w, `${c.nickname || 'Commando'}: Eiffel Tower radio-jammer smashed — FFI channels are open across Paris!`, 'objective');
      return true;
    },
  });
}

function installDemolitionSwitch(w) {
  if (w.byId?.('bridge_switch')) return;
  const already = done(w, 'o2');
  addDevice(w, {
    id: 'bridge_switch',
    tag: 'bridge_switch',
    x: SWITCH_AT.x,
    z: SWITCH_AT.z,
    label: 'Bridge demolition switch',
    sfx: 'switch_throw',
    activation: 1.0,
    light: true,
    blink: !already,
    on: already,
    onUse: (c, d) => {
      if (done(w, 'o2')) {
        say(w, 'The Seine bridge charges are already disarmed.');
        return false;
      }
      d.on = true;
      d.blink = false;
      const lamp = d.object3d?.userData?.lamp;
      if (lamp) {
        lamp.material.color.setHex(0x186622);
        lamp.material.emissive.setHex(0x20dd44);
        lamp.material.emissiveIntensity = 1.2;
      }
      if (w._m21Charges?.userData?.lampMat) {
        w._m21Charges.userData.lampMat.emissive.setHex(0x000000);
        w._m21Charges.userData.lampMat.emissiveIntensity = 0;
      }
      setDone(w, 'o2');
      say(w, `${c.nickname || 'Commando'}: Master detonators cut — Pont Royal and the Seine bridges are safe.`, 'objective');
      return true;
    },
  });
}

function installNotreDameBell(w) {
  if (w.byId?.('notre_dame_bell')) return;
  const already = done(w, 'o3');
  if (already) hoistNotreDameTricolore(w);
  addDevice(w, {
    id: 'notre_dame_bell',
    tag: 'notre_dame_bell',
    x: NOTRE_DAME_BELL.x,
    z: NOTRE_DAME_BELL.z,
    label: 'Bourdon Bell of Notre-Dame',
    sfx: 'switch_throw',
    activation: 1.0,
    light: true,
    blink: !already,
    on: already,
    onUse: (c, d) => {
      if (done(w, 'o3')) {
        say(w, 'The Great Bourdon of Notre-Dame is already ringing across Paris.');
        return false;
      }
      const kremer = w.byId?.('kremer');
      if (kremer && kremer.alive) {
        say(w, 'Eliminate Oberstleutnant Kremer before ringing the Bourdon of Notre-Dame!', 'warn');
        return false;
      }
      d.on = true;
      d.blink = false;
      const lamp = d.object3d?.userData?.lamp;
      if (lamp) {
        lamp.material.color.setHex(0x186622);
        lamp.material.emissive.setHex(0x20dd44);
        lamp.material.emissiveIntensity = 1.2;
      }
      hoistNotreDameTricolore(w);
      setDone(w, 'o3');
      say(w, `${c.nickname || 'Commando'}: The Bourdon of Notre-Dame tolls across Paris — the Tricolore flies over Île de la Cité!`, 'objective');
      return true;
    },
  });
}

function tickCharges(w) {
  const mat = w._m21Charges?.userData?.lampMat;
  if (!mat) return;
  if (done(w, 'o2')) {
    mat.emissiveIntensity = 0;
    return;
  }
  mat.emissiveIntensity = Math.floor((w.time || 0) * 2.5) % 2 ? 2.2 : 0.25;
}

/**
 * Keep the Marine from diving or swimming through the moored Paris patrol boat (`pboat`):
 *  - Stamp `pboat`'s full visual hull (11.4 × 3.2 m, matching paris_patrol_boat.glb) onto grid.dynamicBlock.
 *  - Honor grid.dynamicBlock on the Marine's path queries so water routes pass cleanly around the hull.
 */
function installBoatAvoidance(w) {
  let stamped = false;
  const boat = w.byId?.('pboat');
  if (boat && !boat._m21HullStamp) {
    boat._m21HullStamp = true;
    boat.stampOccluder = function stampM21Boat(grid) {
      if (!this.def?.occludes || this.removed || this.hiddenRail || this.wreckBaked) return;
      grid.stampDynamic(this.x, this.z, 11.4, 3.2, this.heading);
    };
    stamped = true;
  }
  const diver = (w.commandos || []).find((c) => c.role === 'diver');
  if (diver && !diver._m21BoatAvoid) {
    diver._m21BoatAvoid = true;
    const baseQuery = diver.pathQuery.bind(diver);
    diver.pathQuery = function m21DiverQuery() {
      const q = baseQuery();
      q.dynamic = true;
      return q;
    };
  }
  if (stamped) w.refreshDynamicOccluders?.();
}

/** mission.script: installed once per world (re-runs on quick load). */
export function m21Script(w) {
  installEiffelJammer(w);
  installDemolitionSwitch(w);
  installNotreDameBell(w);
  installBoatAvoidance(w);
  if (!w._m21Ticks) {
    w._m21Ticks = true;
    w.onBelTick(() => tickCharges(w));
  }
  if (w.scene) buildM21ParisArt(w);
}

m21Script.visuals = (w) => buildM21ParisArt(w);
