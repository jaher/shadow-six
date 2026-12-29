import { test, assert, near } from './lib.mjs';
import * as THREE from 'three';
import { Shoulder } from '../../src/engine/shoulder.js';

const view = { azimuth: 0, elevation: .7, target: new THREE.Vector3(), width: 1280, height: 720, pxPerMeter: () => 26 };
const wall = { cell: .5, blockAt: (x, z) => z >= 7 };
const rad = Math.PI / 180;
function start(x, z, stance, yaw, grid) {
  const f = new Shoulder({ x, z, role: 'greenberet', stance }, view);
  f.yaw = yaw * rad;
  f.frame(view, .6, grid);
  f.zoom(true);
  return f;
}

const corner = new THREE.Vector3(), direction = new THREE.Vector3();
function advance(f, grid, degrees, limit) {
  const cam = f.camera, last = cam.position.clone();
  f.orbit(-degrees * rad / .006, 0);
  f.frame(view, 1/60, grid);
  const step = last.distanceTo(cam.position);
  assert.ok(step < limit, 'camera step ' + step + ' at ' + f.yaw/rad);
  cam.getWorldDirection(direction);
  const yaw = Math.atan2(-direction.x, -direction.z);
  near(Math.sin(yaw - f.yaw), 0);
  near(Math.cos(yaw - f.yaw), 1);
  assert.ok(!grid.blockAt(cam.position.x, cam.position.z));
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    corner.set(x, y, -1).unproject(cam);
    assert.ok(!grid.blockAt(corner.x, corner.z), 'near corner met a wall');
  }
}

test('M03 the last zoom follows the snow wall smoothly at a grazing angle and on a rapid turn', () => {
  for (const stance of ['stand', 'crawl']) for (const speed of [0, 3]) {
    const f = start(103.5, 6.75, stance, speed ? -105 : stance === 'stand' ? -105 : -110, wall);
    for (let i = 0; i < 36; i++) advance(f, wall, speed, .26);
    near(f.eye, 1);
    // One full turn at 240 degrees per second, then a slow return.
    for (let i = 0; i < 90; i++) advance(f, wall, 4, .02);
    for (let i = 0; i < 360; i++) advance(f, wall, -1, .006);
  }
});

test('M15 yard and M16 post clear the near plane even with the pivot at the corner', () => {
  const yard = (x,z) => x >= 255.5 && x < 256.5 && z >= 89.5 && z < 91;
  const post = (x,z) => x >= 24 && x < 24.5 && z >= 35.5 && z < 36;
  for (const [x,z,blockAt] of [[255.4,90,yard],[24.5,35.5,post]]) {
    const grid = { cell: .5, blockAt };
    for (const stance of ['stand', 'crawl']) for (const yaw of [-65, 110, 150]) {
      const f = start(x, z, stance, yaw, grid);
      for (let i = 0; i < 36; i++) advance(f, grid, 0, .26);
      for (let i = 0; i < 90; i++) advance(f, grid, -4, .02);
    }
  }
});

test('a reversed eye zoom keeps the new aim while the trailing camera rounds the wall', () => {
  for (const yaw of [-110, 55]) for (const frames of [6, 13, 21]) {
    const f = start(103.5, 6.75, 'crawl', yaw, wall);
    for (let i = 0; i < frames; i++) advance(f, wall, 3, .26);
    f.zoom(false);
    const last = f.camera.matrixWorld.clone();
    f.frame(view, 0, wall);
    assert.ok(last.equals(f.camera.matrixWorld), 'a paused redraw changed the lens');
    for (let i = 0; i < 90; i++) advance(f, wall, 0, .28);
    near(f.eye, 0);
    near(f.mix, 1);
    near(f.yaw, (yaw + 3*frames)*rad);
    assert.ok(!f.leaving);
  }
});


test('M03 camera clears the real beret and helmet before switching to the inside view', async () => {
  const { eachCast } = await import('./actor-fixture.mjs');
  const { showPortrait } = await import('../../src/art/portrait.js');
  const grid = { cell: .5, blockAt: (x,z) => z >= 7 || x < 101.5 };
  await eachCast(['greenberet', 'sapper'], async (actor, role) => {
    const h = await actor(role, 'm03');
    h.setLOD('LOD0');
    showPortrait(h, role, true);
    h.setAnim('idle', { fade: 0, loop: true });
    for (let i = 0; i < 6; i++) h.update(1/60);
    h.object.updateMatrixWorld(true);
    const beret = role === 'greenberet';
    const unit = { x: beret ? 103.5 : 108.5, y: 0, z: 6.75, role, stance: 'stand' };
    const point = new THREE.Vector3(), origin = new THREE.Vector3(unit.x, 0, unit.z);
    for (const pitch of [.04, .22, .45, .65]) {
      const f = new Shoulder(unit, view);
      f.yaw = (beret ? -105 : -180) * rad;
      f.pitch = pitch;
      f.frame(view, .6, grid);
      f.zoom(true);
      // At 320 ms the eye blend is .577. The original head is drawn
      // until .60, including the final visible frame on high refresh.
      f.frame(view, .32, grid);
      assert.ok(f.eye > .55 && f.eye < .60 && !f.inside);
      let n = 0, top = -Infinity;
      for (const mesh of [h.parts.LOD0, h.parts.headgear]) {
        const { position, skinIndex } = mesh.geometry.attributes;
        for (let i = 0; i < position.count; i++) {
          if (mesh.skeleton.bones[skinIndex.getX(i)].name !== 'Head') continue;
          mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).add(origin).project(f.camera);
          assert.ok(Number.isFinite(point.y));
          if (Math.abs(point.z) <= 1 && Math.abs(point.x) <= 1) top = Math.max(top, point.y);
          n++;
        }
      }
      assert.ok(n > 1000 && Number.isFinite(top) && top < -1, role + ' crown still visible at ' + pitch + ' rad, y=' + top);
    }
  });
});

test('M11 prone in a hollow keeps the knife up until the hand reaches a real obstacle', async () => {
  const { FieldCarry } = await import('../../src/render/field-eye.js');
  for (const floor of [0, -.16048, -.273]) {
    let obstacle = 'none';
    const grid = {cell:.5, blockAt:(x,z)=>obstacle==='gate' && x>9.5,
      elevAt:(x,z)=>obstacle==='deck' && x>9.5 ? 1.25 : 0};
    const f = start(8.7, 63, 'crawl', -94, grid);
    const u = f.unit;
    u.alive = true;
    u.readyTool = 'knife';
    u.object3d = {position:new THREE.Vector3(u.x, floor, u.z)};
    u.world = {grid, drawGroundY:()=>floor};
    const equipment = new FieldCarry({});
    equipment.parts.set('knife-bare',{motion:new THREE.Group()});
    const lens = {shoulder:f, camera:f.camera};
    for (obstacle of ['none','gate','none','deck','none']) {
      for (let i=0; i<40; i++) {
        f.frame(view,1/60,grid);
        equipment.update(lens,1/60);
      }
      near(f.eye,1);
      near(f.camera.position.y, floor+.305);
      assert.equal(f.held,'knife');
      if (obstacle==='none') {
        assert.ok(f.guard<.001);
        assert.ok(f.camera.position.x>9.36);
      } else {
        assert.ok(f.guard>.95);
        assert.ok(f.camera.position.x<=9.375);
      }
    }
    equipment.dispose();
  }
});

test('a zero-time repaint cannot spend a crawl step before the next real draw', async () => {
  const { FieldCarry } = await import('../../src/render/field-eye.js');
  const grid={cell:.5,blockAt:()=>false};
  const arm=start(50,50,'crawl',0,grid);
  const u=arm.unit;
  u.alive=true;
  u.role='driver';
  u.world={grid};
  arm.frame(view,1,grid);
  const equipment = new FieldCarry({});
  equipment.parts.set('thompson',{motion:new THREE.Group()});
  const lens = {shoulder:arm, camera:arm.camera};
  equipment.update(lens,.25);
  near(arm.swayX,0);
  u.x+=.1;
  equipment.update(lens,0);
  near(arm.swayX,0);
  equipment.update(lens,.1);
  near(equipment.travel,.1);
  assert.ok(Math.abs(arm.swayX)>.005);
  const moved=arm.swayX;
  equipment.update(lens,0);
  near(arm.swayX,moved);
  equipment.dispose();
});
