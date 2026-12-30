import { Object3D, Scene, Vector3, Quaternion } from 'three';
import { test, assert, near } from './lib.mjs';
import { World } from '../../src/world/world.js';
import { Unit } from '../../src/entities/unit.js';
import { Selection } from '../../src/render/selection.js';
import { UnitModel } from '../../src/art/unit-model.js';
import { normalizeRoadNetwork, RoadIndex } from '../../src/world/roads.js';
import { buildPavement } from '../../src/art/pavement/index.js';
import { onPaving, registerFooting, walkingGround } from '../../src/art/pavement/footing.js';
import { snowControls } from '../../src/engine/snow-layers.js';
import { LIFT } from '../../src/art/pavement/road-mesh.js';
import { Trap, Bomb } from '../../src/abilities/charges.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';
import { placementPose } from '../../src/render/eye-placement.js';
import m13 from '../../src/missions/m13_david_and_goliath.js';
import m16 from '../../src/missions/m16_the_end_of_the_butcher.js';

function street(def, heightAt = () => 0) {
  const w = new World({ size: def.size || [40,40] });
  w.roads = new RoadIndex(normalizeRoadNetwork(def), w.grid.width, w.grid.depth);
  w.groundY = (x,z) => heightAt(x,z) + w.roads.raiseAt(x,z);
  return w;
}
const at = (w,x,z) => walkingGround(w).call(w,x,z);

test('Pavement footing seats the M16 driver on the loaded setts, including paused and prone views', () => {
  const { x, z, role } = m16.commandos.find(c => c.role === 'driver');
  const w = street(m16), base = w.groundY, road = w.roads.at(x,z);
  assert.equal(road.id, 'setts_s');
  const u = new Unit({ x, z, faction: 'player', role, model: { root: new Object3D() } });
  u.world = w;
  u.snap();
  near(u.object3d.position.y, 0);
  u.selected = true;
  w.commandos.push(u);
  const selection = new Selection(new Scene());
  selection.world = w;
  const p = buildPavement(w.roads.net);
  try {
    for (const stance of ['stand','crawl','downed']) {
      u.stance = stance;
      u.syncTransform();
      near(u.object3d.position.y, LIFT);
      assert.deepEqual([u.x, u.y, u.z, w.time], [x,0,z,0]);
    }
    const prone = UnitModel.prototype._proneGround.call({}, w, u, 0);
    near(prone.groundY(x,z-.85), LIFT);
    selection.update(0);
    const ring = selection.rings[0];
    assert.ok(ring.visible);
    near(ring.position.x, x);
    near(ring.position.z, z);
    near(ring.position.y, LIFT + .01);
    for (const stance of ['swim','dive']) {
      u.stance = stance;
      u.syncTransform();
      near(u.object3d.position.y, 0);
    }
    assert.equal(w.groundY, base);
    assert.equal(w.groundY(x,z), 0);
    assert.deepEqual(w.roads.at(x,z), road);
  } finally { selection.dispose(); p.dispose(); }
  assert.equal(walkingGround(w), base);
});

test('Pavement footing follows rendered road overrides, gutter and both sides of a kerb', () => {
  const w = street({ roads: [{ surface: 'setts', points: [[0,25],[30,25]], width: 6,
    art: { points: [[1,8],[29,8]] }, sidewalk: true, kerb: { paint: 'blackout' } }] });
  const p = buildPavement(w.roads.net);
  try {
    near(at(w,10,25),0);
    near(at(w,10,8),LIFT);
    assert.equal(w.roads.at(10,8),null);
    for (const side of [-1,1]) {
      near(at(w,10,8+2.9*side), LIFT - .03 * .25/.35);
      near(at(w,10,8+3.01*side), LIFT + .14 - .008);
      near(at(w,10,8+3.14*side), LIFT + .14);
      near(at(w,10,8+3.95*side), LIFT + .14);
    }
  } finally { p.dispose(); }
});

test('Pavement footing uses the raised top once and keeps existing decks, park and rail support', () => {
  const w = street({ pavements: [{ x: 2, z: 2, w: 20, d: 20, surface: 'flags', raise: .21, kerb: true }] });
  const p = buildPavement(w.roads.net);
  const top = .21 + .14 + LIFT;
  try {
    near(at(w,5,2.1), top + .025); // inward mitred profile
    near(at(w,5,21.9), top + .025);
    near(at(w,5,4), top);
    w.drawGroundY = function(x,z) { return x > 6 ? .65 : this.groundY(x,z); };
    near(at(w,7,4), .65);
    near(at(w,5,4), top);
    const draw = w.drawGroundY;
    w.grid.elevAt = () => 5;
    w.groundY = () => 0;
    near(at(w,5,4), 0);
    assert.equal(w.drawGroundY, draw);
  } finally { p.dispose(); }
  assert.equal(walkingGround(w), w.drawGroundY);
});

test('Pavement footing interpolates the polygon edge, clip and two triangles of each lattice cell', () => {
  const w = street({ pavements: [{ x: 2, z: 2, w: 10, d: 10, surface: 'flags' }] });
  const p = buildPavement(w.roads.net);
  try {
    const g = p.group.children[0].geometry;
    const { position, aPvCut } = g.attributes;
    const a = Array.from({ length: position.count }, (_,i) => i).find(i => position.getX(i) === 5 && position.getZ(i) === 5);
    const b = a+1, c = a+g.userData.pavementGrid.nx, d = c+1;
    position.setY(a, .05); position.setY(b, .15); position.setY(c, .25); position.setY(d, .45);
    near(at(w,5.125,5.125), .125);
    near(at(w,5.375,5.375), .325);
    aPvCut.setX(a,-1);
    near(at(w,5.100,5.100),0);
    near(at(w,5.150,5.150),.14);
    near(at(w,1.99,4),0);
  } finally { p.dispose(); }
});

test('Pavement footing leaves soft roads alone and retires only the owning build', () => {
  const w = street({ roads: [{ points: [[0,5],[30,5]], width: 4, surface: 'mud' }] });
  const p = buildPavement(w.roads.net);
  try { assert.equal(walkingGround(w), w.groundY); } finally { p.dispose(); }
  const m = street({ pavements: [{ x: 1, z: 1, w: 12, d: 12, surface: 'brick_herringbone' }] });
  const first = buildPavement(m.roads.net);
  const second = buildPavement(m.roads.net, { heightAt: x => .04*x });
  first.dispose();
  try { near(at(m,3,4), LIFT + .04*3.3); } finally { second.dispose(); }
  assert.equal(walkingGround(m), m.groundY);
});

test('Pavement footing preserves unit movement, saved state and nav cells through a kerbed crossing', () => {
  const w = street({ roads: [{ points: [[2,10],[20,10]], width: 4, surface: 'setts', sidewalk: true }] });
  const block = w.grid.block.slice(), elev = w.grid.elev.slice();
  function move(every) {
    const u = new Unit({ x: 10, z: 7, heading: Math.PI/2, faction: 'player', model: { root: new Object3D() } });
    w.time = 0;
    w.tick = 0;
    u.world = w;
    u.snap();
    assert.ok(u.moveTo(10,13));
    const states = [];
    for (let i = 0; i < 270 && u.path; ++i) {
      u.savePrev();
      u.update(1/60);
      w.time += 1/60;
      ++w.tick;
      if (!(i % every)) { u.syncTransform(.5); u.syncTransform(); }
      const { id, ...state } = u.serialize();
      states.push(state);
    }
    near(u.z,13);
    return states;
  }
  const control = move(1);
  const p = buildPavement(w.roads.net);
  try {
    for (const every of [1,2,3]) assert.deepEqual(move(every), control);
    assert.deepEqual(w.grid.block, block);
    assert.deepEqual(w.grid.elev, elev);
  } finally { p.dispose(); }
});

test('Pavement footing follows winter displacement and keeps solid paving under a ragged edge', () => {
  const w = street({ pavements: [
    { x: 2, z: 2, w: 12, d: 12, surface: 'flags' },
    { x: 4, z: 4, w: 6, d: 6, surface: 'setts' },
  ] });
  const p = buildPavement(w.roads.net);
  const [lower, upper] = p.group.children;
  // The Node material has no shader. Supply both flags read from its browser equivalent.
  lower.material.defines.WINTER_PAVE = 1;
  upper.material.userData.pavement = { uPvKind: { value: { x: 1 } } };
  const old = snowControls.snowCover.value;
  const release = registerFooting(w.roads.net, p.group);
  try {
    snowControls.snowCover.value = 0;
    near(at(w,5,2.5),LIFT);
    near(at(w,5,4.01),LIFT);
    snowControls.snowCover.value = 1;
    assert.ok(at(w,5,2.5) > LIFT);
    near(at(w,3.5,6),LIFT + .000094189); // Last snow lip, 1.5 m inside the lower patch.
    near(at(w,5,6),LIFT);
  } finally {
    snowControls.snowCover.value = old;
    release();
    p.dispose();
  }
});

test('Pavement footing keeps the M13 quay plate and first-person steel together without a sand heap', () => {
  const w = street(m13), x=65, z=34.45;
  const u = {world:w, x:x-.75,z,heading:0};
  const trap = new Trap({x,z,heading:Math.PI/2});
  trap.world = w;
  trap.syncTransform();
  const data=trap.object3d.userData;
  assert.ok(data.cover.visible);
  const p=buildPavement(w.roads.net);
  try {
    const pose=placementPose(new Object3D(),u,'trap',{x,z});
    near(pose.position.y,LIFT);
    const body=trap.object3d.getObjectByName('trap_body');
    for (const f of [0,.07,.22,.5,1,0]) {
      data.setSprung(f);
      trap.syncTransform();
      near(body.getWorldPosition(new Vector3()).distanceTo(pose.position),0);
      near(body.getWorldQuaternion(new Quaternion()).angleTo(pose.quaternion),0,1e-7);
      assert.equal(data.cover.visible,false);
    }
    const shadows = new ContactShadows();
    shadows._trap(w,pose.position,Math.PI,.8);
    assert.equal(shadows.count,4);
    assert.equal(onPaving(w,x,z,.8),false);
    w.drawGroundY=()=>.8;
    trap.syncTransform();
    near(trap.object3d.position.y,.8);
    assert.ok(data.cover.visible);
    shadows.geometry.dispose();
    shadows.material.dispose();
  } finally {
    p.dispose();
    data.cover.userData.mat.dispose();
  }
});

test('Pavement footing follows a planted charge and the parcel in hand over the same gutter', () => {
  const w = street({roads:[{surface:'setts',points:[[3,12],[34,12]],width:6,sidewalk:true,kerb:{}}]});
  const u = {world:w,x:10,z:14.72,y:0,heading:0};
  const bomb = new Bomb({x:10.4,z:u.z,bombKind:'time'});
  bomb.world=w;
  const match = () => {
    bomb.syncTransform();
    for (const [id,target] of [['timeBomb'],['remoteBomb'],['takeCharge',bomb]]) {
      const pose=placementPose(new Object3D(),u,id,target);
      near(bomb.object3d.position.distanceTo(pose.position),0);
      near(bomb.object3d.quaternion.angleTo(pose.quaternion),0,1e-7);
    }
    assert.equal(bomb.y,0);
  };
  match();
  assert.equal(bomb._tilt,null);
  const p=buildPavement(w.roads.net);
  try {
    match();
    assert.ok(bomb._tilt);
    assert.ok(bomb.object3d.position.y>0);
    match();
  } finally { p.dispose(); }
  match();
  assert.equal(bomb._tilt,null);
});
