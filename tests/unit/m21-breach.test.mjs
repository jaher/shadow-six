// Compare visible, single-sided rays and the original play surfaces.
// A missing underside is invisible from the usual above-roof probe.
import { measureFrame, collectParts } from '../../src/art/ladder-frame.js';
import { Box3, DoubleSide, Group, Raycaster, Scene, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { faced } from '../../src/art/castle-faces.js';
import { buildRoundTower, castleMaterial } from '../../src/art/castle-kit.js';
import { buildKeepRuin, buildGuardRuin } from '../../src/art/m21-castle.js';
import { buildChurch } from '../../src/art/m21-church.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { buildM21Art } from '../../src/missions/scripts/m21-art.js';

const m = getMission('m21');
const get = (id) => m.structures.find((s) => s.id === id);
const h = get('hq');
const box = {
  x0: h.x - h.w / 2,
  x1: h.x + h.w / 2,
  z0: h.z - h.d / 2,
  z1: h.z + h.d / 2,
  y0: h.baseY,
  seed: 'hq',
};

function ray(group, from, dir, far) {
  const r = new Raycaster(new Vector3(...from), new Vector3(...dir).normalize(), 0, far);
  return r.intersectObject(group, true).find((q) => q.object.material.visible);
}

test('Valhalla: the small ladder has a covered head, the turret has a real underside and the slit clears the climb', () => {
  const t = get('turret'),
    radius = t.w / 2;
  const pieces = faced(buildRoundTower, {
    x: t.x,
    z: t.z,
    y0: 13,
    deckY: 26,
    r: radius,
    door: Math.PI / 2,
    climb: Math.PI * 0.75,
  });
  pieces.updateMatrixWorld();
  for (let i = 0; i < 80; ++i) {
    const a = (i * Math.PI) / 40;
    const pt = [t.x + (radius + 0.223) * Math.cos(a), 24.6, t.z + (radius + 0.223) * Math.sin(a)];
    const hit = ray(pieces, pt, [0, 1, 0], 0.324);
    assert.ok(hit && hit.face.normal.y < -0.97, 'open annulus at ' + a);
    // Just under the parapet, the edge of the flags used to sit
    // directly on a second outward-facing skin of ashlar.
    const outward = new Vector3(Math.cos(a + 0.01), 0, Math.sin(a + 0.01));
    const start = new Vector3(t.x, 25.976, t.z).addScaledVector(outward, radius + 0.7);
    const hits = new Raycaster(start, outward.negate(), 0, 0.6)
      .intersectObject(pieces, true)
      .filter((q) => q.object.material.visible);
    assert.equal(hits.length, 1, 'coplanar top edge at ' + a);
  }
  const l = m.ladders.find((l) => l.id === 'L_hq2');
  const link = { id: l.id, a: { x: l.x, y: l.y, z: l.z }, b: { x: l.top[0], z: l.top[1], y: l.top[2] } };
  const parts = collectParts(pieces, new Box3(new Vector3(21, 16, 53), new Vector3(33, 31, 65)), new Set());
  const frame = measureFrame(link, parts);
  near(frame.over, frame.H + 1.1, 0.005);
  assert.ok(frame.topClear && frame.railTop > frame.over);
  const dir = Math.SQRT1_2;
  for (const spread of [-0.28, 0, 0.28]) {
    const h = ray(pieces, [t.x - (3 - spread) * dir, 24, t.z + (3 + spread) * dir], [dir, 0, -dir], 1);
    assert.ok(h?.object.name.endsWith('ashlar'));
    near(h.distance, 0.5, 0.03);
  }
});

test('Valhalla: the HQ remains floored after the blast, all four splayed windows open into the vault', () => {
  const pieces = faced(buildKeepRuin, box);
  pieces.updateMatrixWorld();
  for (let z = 58.5; z <= 61.5; z += 0.25)
    for (let x = 19.51; x <= 26; x += 0.25) {
      const hit = ray(pieces, [x, 20.29, z], [0, -1, 0], 0.4);
      assert.ok(hit, 'missing roof walk at ' + [x, z]);
      near(hit.point.y, 19.98, 1e-4);
    }
  for (let x = 5; x < 26; x += 1.37)
    for (let z = 38.5; z < 61; z += 1.27) {
      assert.ok(ray(pieces, [x, 13.04, z], [0, -1, 0], 0.06), 'missing floor at ' + [x, z]);
    }
  for (const u of [20.7, 23])
    for (const sign of [-1, 1]) {
      const x = u + sign * 0.41;
      for (const edge of [-0.29, 0.29]) {
        assert.equal(
          ray(pieces, [x + edge, 16.54, 62.18], [0, 0, -1], 2.6),
          undefined,
          'masonry across clear opening'
        );
        assert.equal(ray(pieces, [x + edge, 16.54, 59.6], [0, 0, 1], 2.6), undefined, 'blocked view out');
      }
      assert.ok(ray(pieces, [x, 16.54, 61.7], [0, 1, 0], 1.21), 'missing curved soffit');
      assert.ok(ray(pieces, [x, 16.54, 61.7], [0, -1, 0], 1), 'missing sill');
    }
});

test('Valhalla: sunlight is stopped by the far face of the shattered wall at the vault return', () => {
  const pieces = faced(buildKeepRuin, box);
  pieces.updateMatrixWorld();
  const face = ray(pieces, [19.495, 16.49, 60.99], [-0.33, 0.259, 0.908], 1.6);
  assert.ok(face && face.distance < 0.01 && face.object.name.endsWith('core'));
  assert.equal(face.object.material.shadowSide, DoubleSide);
  assert.notEqual(castleMaterial('rubble').shadowSide, DoubleSide);
  // The opposite corner of the same gallery is intact ashlar. The
  // inner faces meet at x=25.51, z=61. Neither can leak at the join.
  for (const y of [13.2, 16.49, 19.33]) {
    for (const dir of [[1, 0, 0], [0, 0, 1]]) {
      const q = ray(pieces, [25.5, y, 60.99], dir, 0.02);
      assert.ok(q?.object.name.endsWith(':ashlar'));
      assert.equal(q.object.material.shadowSide, DoubleSide);
    }
  }
  assert.notEqual(castleMaterial('ashlar').shadowSide, DoubleSide);
});

test('Valhalla: the apse and the two pitches have eaves from below', () => {
  const s = get('church');
  const church = faced(buildChurch, { ...s, y0: s.baseY, seed: 'church' });
  church.updateMatrixWorld();
  for (const side of [-1, 1]) {
    const x = 108.6 + side * 2.483;
    const end = ray(church, [x, 9.67, 35.78], [0, 0, -1], 0.4);
    assert.ok(end, 'bare apse return');
    near(end.point.z, 35.4, 1e-4);
    for (const z of [37.3, 39.18, 41.37]) {
      const hit = ray(church, [108.6 + side * 3.26, 10.08, z], [0, 1, 0], 1.2);
      assert.ok(hit?.object.name.endsWith('timber'), 'nave: ' + z);
    }
  }
});

test('Valhalla: broken masonry keeps the exact old stamping geometry through the visible rebuild', () => {
  for (const [make, arg] of [
    [buildKeepRuin, box],
    [buildGuardRuin, m],
  ]) {
    const old = make(arg),
      drawn = faced(make, arg);
    for (const mesh of old.children) {
      const next = drawn.getObjectByName(mesh.name);
      assert.deepEqual(
        gameplayGeometry(next.geometry).attributes.position.array,
        mesh.geometry.attributes.position.array
      );
    }
    for (const mesh of drawn.children) {
      if (!old.getObjectByName(mesh.name))
        assert.equal(gameplayGeometry(mesh.geometry).attributes.position.count, 0);
    }
  }
});

function state() {
  const scene = new Scene(),
    structures = new Map();
  for (const s of m.structures) {
    const o = new Group();
    scene.add(o);
    structures.set(s.id, { object3d: o });
  }
  buildM21Art({
    scene,
    structures,
    mission: m,
    groundY: () => 0,
    interactables: [],
    onBelTick() {},
    setpieces: new Map(),
  });
  const find = (name) => scene.getObjectByName('m21art:' + name);
  const wires = find('wires').geometry,
    decals = find('age').geometry;
  const count = (p, indices) => {
    let n = 0;
    if (indices) {
      for (let i = 0; i < indices.length; i += 3) if (indices[i] !== indices[i + 1]) n++;
    } else {
      for (let i = 0; i < p.length; i += 9)
        if (p[i] !== p[i + 3] || p[i + 1] !== p[i + 4] || p[i + 2] !== p[i + 5]) n++;
    }
    return n;
  };
  return {
    scene,
    read: () => ({
      wires: count(null, wires.index.array),
      patches: count(null, decals.index.array),
      mast: count(find('occupation:paint').geometry.attributes.position.array),
      hq: [find('banner:1'), find('banner:2'), find('flag:0')].filter((x) => x.visible).length,
      grounds: [find('flag:9'), find('flag:10')].filter((x) => x.visible).length,
    }),
    destroy: (id) => structures.get(id).object3d.userData.destroy(),
  };
}

test('Valhalla: the range meets its terrace, with solid ledges visible from below', () => {
  const { scene } = state();
  const face = new Group();
  for (const name of ['range:ashlar', 'terrace:ashlar', 'range:dressed', 'terrace:dressed', 'm21art:castle:dressed']) {
    scene.traverse(o => {
      if (o.name === name && o.isMesh && o.material.visible !== false) face.add(o.clone());
    });
  }
  face.updateMatrixWorld();
  for (const y of [1.3, 4, 9.2, 9.84, 9.97]) {
    for (const x of [103.98, 103.999, 104, 104.001, 104.009, 104.019, 104.08]) {
      const hit = ray(face, [x, y, 12], [0, 0, 1], 2.01);
      assert.ok(hit && hit.face.normal.z < -0.95, `unsealed north range at ${x}, ${y}`);
    }
  }
  // The outer centimetres of the cornice, walk coping and merlon cap project
  // past their supporting blocks. Only a downward-facing surface can pass.
  for (const [x, y, z] of [[99.4, 9.63, 13.962], [104.62, 10.95, 13.955], [103.84, 11.8, 13.962]]) {
    const hit = ray(face, [x, y - 0.12, z], [0, 1, 0], 0.121);
    assert.ok(hit && hit.face.normal.y < -0.999, 'open coping at ' + y);
    near(hit.point.y, y, 1e-5);
  }
});

test('Valhalla: no wash on the arrows, cross arms, panes or tower gallery', () => {
  const { scene } = state();
  const film = scene.getObjectByName('m21art:age');
  assert.ok(film.userData.decals > 700 && film.visible && film.material.visible);
  const { index, attributes: { position, normal, uv } } = film.geometry;
  assert.ok(position.count === normal.count && uv.count === position.count);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i+1));
    c.fromBufferAttribute(position, index.getX(i+2));
    n.fromBufferAttribute(normal, index.getX(i));
    assert.ok(b.sub(a).cross(c.sub(a)).dot(n) > 0, 'collapsed or inverted decal ' + i / 3);
  }
  // World centres, including the base of the elevated church. All were
  // covered in part by an uncut rectangle on a tangent in front of the wall.
  for (const [x, y, z, bearing, half, rise] of [
    [79.806, 3.9, 125.222, -0.273, 0.07, 0.56],
    [115.912, 3.95, 119.745, Math.PI/4, 0.26, 0.6],
    [132.745, 2.9, 107.659, 0.60582, 0.23, 0.48],
    [71.888, 12.35, 125.348, -0.973, 0.15, 0.16],
    [4.5, 28.45, 47.749, -Math.PI/2, 0.13, 0.68],
    [105.6, 8.6, 39.2, -Math.PI/2, 0.34, 1.1],
  ]) {
    const u = Math.sin(bearing), v = Math.cos(bearing);
    for (const [dx, dy] of [[0,0],[-half,0],[half,0],[0,-rise],[0,rise]]) {
      const start = [x + .5*u + dx*v, y + dy, z + .5*v - dx*u];
      assert.ok(!ray(film, start, [-u,0,-v], 0.62), 'painted opening at ' + start);
    }
  }
});

test('Valhalla: either loss removes only the attached cables, insulators, cloth and roof patches', () => {
  const a = state(),
    start = a.read();
  a.destroy('hq');
  const keep = a.read();
  assert.equal(keep.hq, 0);
  assert.equal(keep.grounds, 2);
  assert.ok(keep.wires > 0 && keep.wires < start.wires);
  assert.ok(keep.mast > 0 && keep.mast < start.mast);
  assert.ok(keep.patches > 0 && keep.patches < start.patches);
  a.destroy('bk_s');
  const both = a.read();
  assert.equal(both.patches, keep.patches - 8);
  assert.ok(both.wires > 0 && both.wires < keep.wires);
  const b = state();
  assert.deepEqual(b.read(), start);
  b.destroy('bk_s');
  const guard = b.read();
  assert.equal(guard.mast, start.mast);
  assert.equal(guard.hq, 3);
  assert.equal(guard.patches, start.patches - 8);
  b.destroy('hq');
  b.destroy('hq');
  assert.deepEqual(b.read(), both);
});
