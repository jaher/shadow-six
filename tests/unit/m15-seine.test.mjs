// M15: the launch, camera and shore move together; the game and other
// rivers still use the original simulation level.
import { assert, near, test } from './lib.mjs';
import mission from '../../src/missions/m15_paris_burning.js';
import { NavGrid, terrainCode } from '../../src/world/grid.js';
import { levelAt, lineAt } from '../../src/world/stairs.js';
import { gameplayWaterLevel, WATER_LEVEL, waterBodyDescriptors } from '../../src/art/water.js';
import { waterBodiesFromGrid } from '../../src/art/water/grid.js';
import { waterOf } from '../../src/art/boat-rest.js';
import { buildMaskedWater } from '../../src/art/terrain.js';
import { LAUNCH_Y, seineHullY, SEINE_LEVEL, SEINE_STAIRS, flightHeight, seineFloor, seineSurface } from '../../src/art/m15-seine.js';
import { mountSeine, settleSeine } from '../../src/art/m15-landing.js';
import { waterColumn, wadeOffset } from '../../src/art/swim-pose.js';
import { armLimit } from '../../src/engine/shoulder.js';

function basin() {
  const grid = new NavGrid(...mission.size);
  grid.terrain.fill(terrainCode(mission.baseTerrain));
  for (const f of mission.terrain) {
    const value = terrainCode(f.terrain);
    if (f.type === 'poly') grid.fillPoly(f.points, 'terrain', value);
    if (f.type === 'rect') grid.fillRect(f.x, f.z, f.w, f.d, 'terrain', value);
  }
  const world = { grid, terrain: { heightAt: () => -1.2, surfaceAt: () => -3.9 } };
  mountSeine(world);
  return world;
}

test('M15: one surface joins the isolated Neuf steps to the Seine without changing which cells are swimmable', () => {
  const w = basin(), g = w.grid;
  const levels = gameplayWaterLevel(w, g, mission);
  const original = waterBodyDescriptors(g, mission, 'temperate', waterBodiesFromGrid);
  const drawn = seineSurface(original);
  assert.equal(drawn.length, 1);
  near(drawn[0].level, -2.8);
  near(LAUNCH_Y, -2.75);
  assert.ok(original.every(b => b.level === WATER_LEVEL));
  for (const [x,z] of [[224,96.8], [356.5,129], [222,107]]) {
    assert.ok(drawn[0].mask(x,z));
    near(levels(x,z), -.1);
  }
  assert.equal(levels(224,85), null);
  assert.equal(drawn[0].mask(224,85), false);
  // The dry sliver between components is drawn beneath the dressed steps.
  // Keeping it above water produces an exposed black ledge at Pont Neuf.
  for (const [x,z] of [[354.5,129.5],[355,128.5],[356.5,127.8]])
    assert.ok(seineFloor(x,z,0,-1.6) < SEINE_LEVEL);
  near(seineFloor(224,85,.07,-3), .07);
  near(seineFloor(224,96.8,-1.2,3), -3.9);
  const sheet = buildMaskedWater(g, 'temperate', mission);
  try {
    near(sheet.geometry.attributes.position.getY(0), SEINE_LEVEL);
    const i = g.idx(Math.floor(354.5/g.cell), Math.floor(129.5/g.cell));
    assert.equal(sheet.material.alphaMap.image.data[4*i+1], 255);
  } finally {
    sheet.material.alphaMap.dispose(); sheet.material.dispose(); sheet.geometry.dispose();
  }
});

test('M15: tread, foot IK and visible support agree on all three flights, a deck above keeps its own grade', () => {
  const w = basin(), g = w.grid;
  for (const f of SEINE_STAIRS) {
    for (let j=0; j<f.count; j++) {
      const d = f.start + (j+.5)*f.depth, x = f.x+d*f.nx, z = f.z+d*f.nz;
      const r = w.renderFlights.flightAtP(x,z,0);
      assert.ok(r && w.shelfRoadAt(x,z,0)?.flight === r.f);
      near(lineAt(r.f,r.s), flightHeight(f,x,z));
      near(levelAt(r.f,r.s), flightHeight(f,x,z,true));
      near(w.seineCamera.elevAt(x,z), levelAt(r.f,r.s));
      assert.ok(seineFloor(x,z,0,-1) < levelAt(r.f,r.s));
    }
    const { x, z } = f;
    const k = g.idx(Math.floor(x/g.cell), Math.floor(z/g.cell));
    g.bridge[k] = 1;
    assert.equal(w.shelfRoadAt(x,z,0), null);
    assert.equal(w.renderFlights.flightAtP(x,z,0), null);
  }
});

test('M15: swimmer, dry bridge, open underpass and submerged camera use different support at one point', () => {
  const world = basin(), g = world.grid, x = 224, z = 99;
  const position = {x,z,y:0}, object3d = {position};
  const unit = {x,z,y:0,world,stance:'dive',diving:true,object3d,_m15SwimPinned:true};
  settleSeine(world,unit);
  near(position.y, SEINE_LEVEL-.45);
  near(wadeOffset({root:object3d},unit),0);
  near(unit.y,0);
  near(waterColumn(world,x,z).level, SEINE_LEVEL);
  const k = g.idx(x/g.cell,z/g.cell);
  g.bridge[k] = g.underpass[k] = 1;
  assert.equal(waterColumn(world,x,z),null);
  near(waterColumn(world,x,z,true).bed,-3.9);
  assert.equal(armLimit(g,x,z,1,0,-2.4),0);
  near(armLimit(world.seineCamera,x,z,1,0,-2.4),3.6);
  position.y=.7;
  settleSeine(world,{...unit,diving:false,stance:'stand'});
  near(position.y,.7);
  assert.ok(world.seineCamera.elevAt(247,97.3)>0);
});

test('M15: apply the river drop once on a replacement hull and on both launch fallback paths', () => {
  const world = basin(), v = { world, vehicleType: 'patrolboat', model: { library: true } };
  for (const water of [null, { level: SEINE_LEVEL }]) {
    world.water = water;
    // The original boat computes its own vertical offset via boatPose.
    const body = waterOf(world)(224, 96.8);
    assert.ok(Number.isFinite(body));
    near(seineHullY(v) + body, SEINE_LEVEL);
    v.model.displayHull = {};
    near(seineHullY(v), LAUNCH_Y);
    delete v.model.displayHull;
  }
});
