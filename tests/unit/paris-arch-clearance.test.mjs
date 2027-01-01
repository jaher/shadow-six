import { BufferGeometry, Float32BufferAttribute, Matrix4, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { headingToRotY } from '../../src/core/math.js';
import { parisBridge, bridgeLevel } from '../../src/art/paris-bridges.js';
import { seineLaunch } from '../../src/art/seine-launch.js';
import { buildSeineSpan } from '../../src/art/paris-spans.js';
import M15 from '../../src/missions/m15_paris_burning.js';
import { assert, test } from './lib.mjs';

function span(br) {
  const mat = new MeshStandardMaterial();
  return buildSeineSpan(br, { ashlar: mat, granite: mat, glass: mat, iron: mat, road: mat });
}

test('M15: each built road agrees with its walking height over both ramps and the crown', () => {
  const defs = M15.structures.filter(s => s.type === 'bridge');
  assert.equal(defs.length, 8);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const def of defs) {
    const br = parisBridge(def), root = span(br);
    root.updateMatrixWorld(true);
    for (let i = -48; i <= 48; i++) {
      const u = br.reach * i / 49;
      ray.ray.origin.set(u, 2, 0);
      const hit = ray.intersectObject(root, true)[0];
      assert.ok(hit && Math.abs(hit.point.y - bridgeLevel(br, u)) < .002, def.id + ' at ' + u);
    }
  }
});

test('M15: both handrails follow the deck within 6 mm and stay below a 7% grade', () => {
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const d of M15.structures.filter(s => s.type === 'bridge')) {
    const br = parisBridge(d), root = span(br);
    root.updateMatrixWorld(true);
    const lamps = br.pier || br.hw * .64;
    for (const side of [-1, 1]) {
      let prev;
      for (let i = -96; i <= 96; i++) {
        const u = (br.hw - .65) * i / 96;
        if (Math.abs(Math.abs(u) - lamps) < .42) continue; // lamp plinth
        ray.ray.origin.set(u, 3, side * (br.hd + .169));
        const top = ray.intersectObject(root, true)[0]?.point.y;
        const expected = bridgeLevel(br, u) + .065 + (br.pier ? .964 : 1.014);
        const tag = d.id + ' rail ' + side + ' at ' + u;
        assert.ok(Math.abs(top - expected) < .006, tag + ' height ' + top + ' vs ' + expected);
        if (prev) assert.ok(Math.abs(top - prev.y) < .07 * (u - prev.u), tag + ' too steep');
        prev = { u, y: top };
      }
    }
  }
});

// Position and index only. Convert the whole visible model into a single
// triangle mesh, preserving child transforms and the rendered winding.
function shell(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverseVisible(o => {
    if (!o.isMesh) return;
    const { index, attributes } = o.geometry;
    const p = attributes.position, clean = new Float32BufferAttribute(p.count * 3, 3);
    for (let i = 0; i < p.count; i++) clean.setXYZ(i, p.getX(i), p.getY(i), p.getZ(i));
    const g = new BufferGeometry().setAttribute('position', clean);
    if (index) g.setIndex(index);
    parts.push(g.applyMatrix4(o.matrixWorld));
  });
  const out = mergeGeometries(parts);
  out.boundsTree = new MeshBVH(out);
  return out;
}

test('M15: the real patrol launch clears each approach, soffit and exit on the westbound escape', async () => {
  // 334012ee, hard solution F3, x/z/heading from the closest approach
  // to the masonry at each crossing and two more stations on the run.
  const route = {
    pont_concorde: [[217.63269, 97.40225, 3.05734], [213.85448, 97.72133, 3.05734], [209.82715, 98.06144, 3.05734]],
    pont_alexandre: [[181.42887, 100.46702, 3.05223], [177.40333, 100.82772, 3.05223], [173.41929, 101.18471, 3.05223]],
    pont_alma: [[119.60114, 111.40645, 2.89926], [116.04161, 112.28634, 2.89926], [112.15241, 113.22068, 2.91675]],
    pont_iena: [[60.60522, 159.72308, 2.12181], [58.51101, 163.13105, 2.12181], [56.46043, 166.46803, 2.12181]],
  };
  const path = new URL('../../assets/models/buildings/paris/paris_patrol_boat.glb', import.meta.url);
  const { scene } = await new GLTFLoader().parseAsync(readGlbArrayBuffer(path), '');
  const hull = shell(scene);
  const mat = new MeshStandardMaterial();
  const refit = shell(seineLaunch({paint:mat,glass:mat,timber:mat,canvas:mat,metal:mat}).object3d);
  for (const [id, poses] of Object.entries(route)) {
    const d = M15.structures.find(s => s.id === id), br = parisBridge(d);
    const arch = shell(span(br)).boundsTree;
    for (const [x, z, heading] of poses) {
      // Bridge local X runs along the roadway. The watercraft render root
      // rides .05 m above the -2.80 m water plane, independent of deck Y.
      const dx = x - br.x, dz = z - br.z;
      const m = new Matrix4().makeRotationY(headingToRotY(heading) + d.rot)
        .setPosition(dx * br.c + dz * br.s, -2.75, dz * br.c - dx * br.s);
      const tag = id + ' at ' + x + ',' + z;
      assert.ok(!arch.intersectsGeometry(hull, m), tag + ' launch intersects bridge');
      const near = arch.closestPointToGeometry(hull, m, {}, null);
      assert.ok(near && near.distance > .1, tag + ' headroom ' + near?.distance);
      assert.ok(!arch.intersectsGeometry(refit, m), tag + ' refitted launch intersects bridge');
      const room = arch.closestPointToGeometry(refit, m, {}, null);
      assert.ok(room && room.distance > .1, tag + ' refit headroom ' + room?.distance);
    }
  }
});
