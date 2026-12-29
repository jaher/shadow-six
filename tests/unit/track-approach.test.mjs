import { readFileSync } from 'node:fs';
import { Group, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { buildProp } from '../../src/art/props.js';
import { buildExtraProp } from '../../src/art/props-extra.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { winterRailFit, mountWinterRailDisplay } from '../../src/art/terrain/track-approach.js';
import { trackCentreline } from '../../src/missions/rail-clearance.js';
import { measureTop, planCells, lowSurfaces } from '../../src/world/placement-visual.js';

const mission = MISSIONS.find(m => m.id === 'm04');
const get = id => mission.structures.find(s => s.id === id);
const bridge = get('bridge_rail'), main = get('rail_main'), siding = get('siding_a'), H = bridge.w / 2;
const c = Math.cos(bridge.rot), s = Math.sin(bridge.rot);
const pt = (u, l = 0) => [bridge.x+c*u+s*l, bridge.z+s*u-c*l];
const station = (x,z) => c*(x-bridge.x)+s*(z-bridge.z);
const expected = u => {
  const t = Math.min(1, Math.max(0, 1-(Math.abs(u)-H)/16));
  return 0.4*t*t*(3-2*t);
};
function pieces(live) {
  const ctx = {theater:'snow',world:{mission:live ? mission : null}};
  const pieces = [
    buildExtraProp(bridge.type, bridge, ctx),
    ...main.segments.map(points => buildProp(main.type, { ...main, points }, ctx)),
    buildProp(siding.type, siding, ctx),
  ];
  const tracks = pieces.map(({object3d:o},i) => {
    o.updateMatrixWorld(true);
    return i ? o : o.getObjectByName('kit:rail_track');
  });
  return {pieces,tracks};
}

test('M04 trestle: the drawn grade preserves every bridge, line and siding gameplay triangle and walk surface', () => {
  const a = pieces(false), b = pieces(true);
  for (const [i,t] of b.tracks.entries()) {
    const old = a.tracks[i];
    assert.deepEqual(t.matrixWorld.elements, old.matrixWorld.elements);
    assert.deepEqual(b.pieces[i].footprints,a.pieces[i].footprints);
    for (let k = 0; k < 3; k++) {
      const g = t.children[k].geometry, ref = gameplayGeometry(old.children[k].geometry);
      assert.notEqual(g,gameplayGeometry(g));
      assert.deepEqual(gameplayGeometry(g).attributes.position.array, ref.attributes.position.array);
      assert.deepEqual(gameplayGeometry(g).index?.array,ref.index?.array);
      for (const v of Object.values(g.attributes)) {
        assert.equal(v.count,g.attributes.position.count);
        assert.ok(v.array.every(Number.isFinite));
      }
    }
  }
  const base = a.pieces[0].object3d, fit = b.pieces[0].object3d;
  for (const [minY,maxY] of [[0.12,0.30],[0.30,1.8],[0.6,1.8]]) {
    const opts = {minY,maxY,cell:0.25,close:0};
    assert.deepEqual(planCells(base,opts),planCells(fit,opts));
  }
  const options = {maxY:2.5,cell:0.25,flat:0.8};
  assert.deepEqual(lowSurfaces(base, options),lowSurfaces(fit,options));
  for (const u of [-17,-7,0,7,17]) for (const l of [-0.7175,0,0.7175]) {
    const [x,z] = pt(u,l);
    near(measureTop(base,x,z,0,1),measureTop(fit,x,z,0,1));
  }
  assert.equal(winterRailFit(mission,'siding_b',get('siding_b').points),null);
  assert.equal(winterRailFit(mission,'rail_main:edge0',main.segments[0]),null);
  assert.equal(winterRailFit({...mission,id:'m20'},'bridge_rail',[]),null);
});

// Project actual upward-facing triangles into 0.5 m cells. Query all
// hits, so two coplanar crowns fail even if the highest one is right.
function surface(meshes) {
  const cells = new Map(), key = (x,z) => x*4096+z;
  for (const mesh of meshes) {
    const g = mesh.geometry, p = g.attributes.position;
    const vertex = i => new Vector3().fromBufferAttribute(p,g.index ? g.index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
      const a = vertex(i), b = vertex(i+1), d = vertex(i+2);
      const x1 = b.x-a.x, z1 = b.z-a.z, x2 = d.x-a.x, z2 = d.z-a.z, area = x1*z2-x2*z1;
      if (area >= -1e-10) continue;
      const test = (x,z) => {
        const u = ((x-a.x)*z2-(z-a.z)*x2)/area;
        const v = (x1*(z-a.z)-z1*(x-a.x))/area;
        if (u >= -1e-8 && v >= -1e-8 && u+v <= 1+1e-8) return a.y+(b.y-a.y)*u+(d.y-a.y)*v;
      };
      for (let x = Math.floor(2*Math.min(a.x,b.x,d.x)); x <= 2*Math.max(a.x,b.x,d.x); x++)
        for (let z = Math.floor(2*Math.min(a.z,b.z,d.z)); z <= 2*Math.max(a.z,b.z,d.z); z++) {
          const k = key(x,z);
          if (!cells.has(k)) cells.set(k,[]);
          cells.get(k).push(test);
        }
    }
  }
  return (x,z) => (cells.get(key(Math.floor(2*x),Math.floor(2*z))) ?? []).map(fn => fn(x,z)).filter(Number.isFinite);
}

test('M04 trestle: uninterrupted single rail tops over both abutments, crossing and points, seated sleepers every 650 mm', () => {
  const {tracks} = pieces(true);
  const heads = surface(tracks.flatMap(t => t.children.filter((m,k) => k === 2 || m.userData.railCrown)));
  const ties = surface(tracks.map(t => t.children[1]));
  const bed = surface(tracks.slice(1).map(t => t.children[0]));
  assert.equal(tracks[0].children[0].visible,false);
  const crown = (x,z) => {
    const y = expected(station(x,z))+0.16;
    const hits = heads(x,z).filter(v => Math.abs(v-y)<0.0003);
    assert.equal(hits.length,1,`head at ${x}, ${z}, y = ${y} received ${hits}`);
  };
  for (let u = -H-19.311; u < H+19.31; u += 0.021) {
    for (const l of [-0.7175,0.7175]) crown(...pt(u,l));
  }
  for (const side of [-1,1]) for (const off of [-0.0001,0.0001])
    for (const l of [-0.7175,0.7175]) crown(...pt(side*(H+off),l));
  const line = trackCentreline(siding.points,0.06);
  for (let i = 1; i < line.length-1; i++) {
    const [x,z] = line[i],[x0,z0] = line[i-1],[x1,z1] = line[i+1];
    const d = -station(x,z)-H;
    if (d < 6.56 || d > 20) continue;
    const k = 0.7175/Math.hypot(x1-x0,z1-z0);
    for (const sign of [-1,1]) crown(x+sign*k*(z1-z0),z-sign*k*(x1-x0));
  }
  for (let u = -H+0.325-26*0.65; u <= H+17; u += 0.65) {
    const pos = pt(u,0.719), y = expected(u);
    near(Math.max(...ties(...pos)),y+0.08,0.0003,'supported rail foot');
    if (Math.abs(u)>H) near(Math.max(...bed(...pos)),y+0.03,0.0003,'supported sleeper');
  }
});

test('M04 trestle: boot heights and all seven car poses use visual grade alone, including the run-out', () => {
  const base = () => 0, world = {groundY:base}, dismount = mountWinterRailDisplay(world, mission);
  assert.equal(world.groundY,base);
  near(world.drawGroundY(...pt(H+0.5)),expected(H+0.5)+0.03);
  near(world.drawGroundY(...pt(-H-1)),expected(-H-1)+0.03);
  near(world.drawGroundY(...pt(H+1,3)),0);
  near(world.drawGroundY(...pt(H+19)),0);
  const read = path => JSON.parse(readFileSync(new URL('../../assets/models/vehicles/'+path,import.meta.url)));
  const manifest = read('manifest.json');
  let q = 0;
  const cars = manifest.types.train.consist.map((asset,i) => {
    const meta = read(Object.values(manifest.models).find(m => m.asset === asset && !m.destroyed).meta);
    const object3d = new Group();
    if (i) q -= meta.bbox.max[2];
    object3d.position.z = q; q += meta.bbox.min[2];
    return {meta,object3d};
  });
  assert.equal(cars.length,7);
  const root = new Group();
  root.rotation.y = Math.PI/2 - bridge.rot - Math.PI;
  for (let u = 55; u > -140; u -= 0.31) {
    const [x,z] = pt(u);
    root.position.set(x,u%1,z);
    const before = root.position.clone();
    world.drawRailPose(root,cars);
    assert.deepEqual(root.position,before);
    for (const {meta,object3d:o} of cars) {
      const axles = meta.contacts.map(k => k.pos[2]);
      for (const a of [Math.min(...axles),Math.max(...axles)]) {
        const actual = root.position.y + o.position.y - Math.sin(o.rotation.x)*a;
        const want = expected(u-o.position.z-a)+0.16;
        near(actual,want,1e-6);
      }
    }
  }
  dismount();
  assert.equal(world.groundY,base);
  assert.equal(world.drawGroundY,undefined);
  assert.equal(world.drawRailPose,null);
});

test('winter rails: boots follow the drawn snow on ground alone and leave the authored deck and E06 alone', () => {
  const m07 = MISSIONS.find(m => m.id === 'm07'), e06 = MISSIONS.find(m => m.id === 'e06');
  const base = x => x > 0 ? 0.18 : 0.4, world = {groundY:base};
  const ground = {heightAt:() => 0.18, trackDeltaAt:() => -0.18};
  const release = mountWinterRailDisplay(world,m07,ground);
  near(world.drawGroundY(1,0),0);
  near(world.drawGroundY(-1,0),0.4);
  near(world.groundY(1,0),0.18);
  assert.equal(world.drawRailPose,undefined);
  release();
  assert.equal(mountWinterRailDisplay(world,e06,ground),null);
  assert.equal(world.drawGroundY,undefined);
});
