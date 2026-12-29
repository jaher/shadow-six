import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Matrix4, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { buildRailTrack } from '../../src/art/kit-terrain.js';
import { fitLinkSpan } from '../../src/art/rail-winter.js';
import { BerthCar } from '../../src/art/ferry-wheels.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { MISSIONS } from '../../src/missions/index.js';

const HALF = .7175;
const e06 = MISSIONS.find(m => m.id === 'e06');
function close(a,b,msg) { near(a,b,1e-5,msg); }

test('Winter rail drawing retains its three batches, survey and original measurements on all stock lines', () => {
  let n = 0;
  for (const mission of MISSIONS) {
    if (mission.theater !== 'snow') continue;
    for (const s of mission.structures.filter(o => o.type === 'rail_track')) {
      for (const points of s.segments || [s.points]) {
        const p = { width:s.width, rusty:s.variant === 'rusty', id:s.id };
        const summer = buildRailTrack(points,p);
        const winter = buildRailTrack(points,{ ...p, winter:true, mission });
        assert.equal(winter.children.length,3);
        for (let i=0;i<3;i++) {
          const part = winter.children[i];
          assert.match(part.material.name,/^track:/);
          assert.ok(part.material.userData.snowCover);
          const g = part.geometry;
          for (const name of ['position','uv','normal']) {
            assert.deepEqual(gameplayGeometry(g).attributes[name].array,summer.children[i].geometry.attributes[name].array);
            assert.ok(g.attributes[name].array.every(Number.isFinite));
          }
        }
        n++;
      }
    }
  }
  assert.equal(n,9);
});

test('Winter ties run lengthwise within one board, rail UVs carry across the crown, both feet have pins', () => {
  const [bed,wood,iron] = buildRailTrack([[0,0],[10,0]],{winter:true}).children;
  const {position:p,uv} = wood.geometry.attributes;
  // Top corners of the first sleeper. Board boundaries in the scan are at every fifth of U.
  close(uv.getX(3),uv.getX(11));
  assert.equal(Math.floor(uv.getX(3)*5),Math.floor(uv.getX(4)*5));
  assert.ok(Math.abs(uv.getY(3)-uv.getY(11))>1);
  close(Math.abs(p.getZ(3)-p.getZ(11)),2.5);
  const a = iron.geometry.attributes.position, s = iron.geometry.attributes.uv;
  let pins = 0;
  for (let i=0;i<a.count;i++) {
    const offset = Math.abs(a.getZ(i))-HALF;
    if (a.getY(i)>.15999) {
      close(Math.abs(s.getY(i)),Math.abs(offset));
      assert.ok(Math.abs(offset)<.033);
    }
    if (Math.abs(a.getY(i)-.119)<1e-5) {
      close(Math.abs(offset),.052);
      pins++;
    }
  }
  assert.equal(pins,4*15);
  const h = bed.geometry.attributes.position;
  let min = Infinity, max = -Infinity;
  for (let i=0;i<h.count;i++) {
    if (Math.abs(h.getZ(i))>.5) continue;
    min = Math.min(min,h.getY(i)); max = Math.max(max,h.getY(i));
  }
  assert.ok(max-min>.05 && max<.15);
});

test('Deck and freight siding agree with the quay head height and gauge, including just across the pivot', () => {
  const deck = new Group(), original = new BoxGeometry(.07,.11,13.9);
  const rail = new Mesh(original,new MeshStandardMaterial());
  rail.name = 'e06:span:e6_rail';
  deck.add(rail);
  fitLinkSpan(deck,14);
  assert.equal(gameplayGeometry(rail.geometry),original);
  const p = rail.geometry.attributes.position;
  for (const angle of [0,11,22]) {
    const M = new Matrix4().makeRotationX(angle*Math.PI/180);
    for (let k=0; k<p.count; k++) {
      const v = new Vector3().fromBufferAttribute(p,k).applyMatrix4(M);
      assert.ok(v.z < 0, 'track never penetrates the quay');
      if (!angle && p.getY(k)>.15999) {
        close(v.y,.16);
        assert.ok(Math.abs(Math.abs(v.x)-HALF)<.033);
      }
    }
  }
  const siding = e06.structures.find(s => s.id === 'siding_a');
  const head = buildRailTrack(siding.points,{id:siding.id,mission:e06,winter:true}).children[2].geometry.attributes.position;
  for (let k=0;k<head.count;k++) if (head.getX(k)<144 && head.getY(k)>.15999) {
    assert.ok(Math.abs(Math.abs(head.getZ(k)-92)-HALF)<.033);
  }
});


test('E06 wagon and shunter roll from the ground onto the link span without the 30 mm deck step', () => {
  const pose = new Matrix4(), v = new Vector3();
  for (const rods of [null,new Group()]) {
    const root = new Group(), car = new BerthCar(new Group(),rods);
    root.rotation.y = Math.PI;
    root.add(car);
    car.carrier = root;
    car.startZ = 63;
    const wheels = car.wheels, p = wheels.geometry.attributes.position;
    for (let i=0;i<=100;i++) {
      const dz = .125*i;
      root.position.set(168, dz>7 ? .03 : 0, car.startZ-dz);
      root.updateMatrixWorld(true);
      const a = dz/car.radius;
      if (rods) {
        close(rods.position.y,.15*Math.cos(a));
        close(rods.position.z,.15*Math.sin(a));
      }
      for (let j=0;j<wheels.count;j++) {
        wheels.getMatrixAt(j,pose);
        close(pose.elements[6],Math.sin(a));
        pose.premultiply(wheels.matrixWorld);
        let lowest = Infinity, flange = Infinity;
        for (let k=0;k<p.count;k++) {
          v.fromBufferAttribute(p,k).applyMatrix4(pose);
          const fromCentre = Math.abs(v.x-168);
          if (Math.abs(fromCentre-HALF)<.0325) lowest = Math.min(lowest,v.y);
          if (fromCentre<.685) flange = Math.min(flange,v.y);
        }
        near(lowest,.16,.0007);
        assert.ok(flange < .142);
      }
    }
    const dock = new Group();
    dock.attach(car);
    car.position.y -= 1.5;
    dock.updateMatrixWorld(true);
    close(car.position.y,-1.5,'do not reset a dropped wagon to deck height');
  }
});
