import { test, assert } from './lib.mjs';
import { FrontSide, Raycaster, Vector3, Scene } from 'three';
import { Geo } from '../../src/art/castle-kit.js';
import { buildMoatWorks, moatOuterBank } from '../../src/art/m21-castle.js';
import { moatBank } from '../../src/art/moat-banks.js';
import { trestleBridge } from '../../src/art/trestle-bridge.js';
import { buildDrawbridgeSpan, poseDrawbridge } from '../../src/art/hoist-span.js';
import { createWindParticles } from '../../src/render/wind-particles.js';
import { waterBodyDescriptors } from '../../src/art/water.js';
import { getMission } from '../../src/missions/index.js';
import { BRIDGE } from '../../src/missions/expansion/e05_cold_iron.js';
import { bridgeGate } from '../../src/missions/scripts/m21-art.js';

const castle = getMission('m21');
const bridges = castle.structures.filter((s) => s.type === 'bridge');

function ray(root, p, d, far) {
  const r = new Raycaster(new Vector3(...p), new Vector3(...d).normalize(), 0, far);
  return r.intersectObject(root, true)[0];
}

// Count after welding material boundaries. A closed solid has exactly
// one edge in each direction, even on a diagonal and below the water.
function checkBank(shell) {
  const edges = new Map();
  shell.traverse((o) => {
    if (!o.isMesh) return;
    assert.equal(o.material.side, FrontSide);
    const { position: p, uv, normal, coat } = o.geometry.attributes;
    assert.equal(p.count, coat.count);
    const id = (i) => [p.getX(i), p.getY(i), p.getZ(i)].join(',');
    for (let i = 0; i < p.count; i += 3) {
      assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 0.99, 'nondegenerate unit normal');
      const uvArea =
        (uv.getX(i + 1) - uv.getX(i)) * (uv.getY(i + 2) - uv.getY(i)) -
        (uv.getX(i + 2) - uv.getX(i)) * (uv.getY(i + 1) - uv.getY(i));
      assert.ok(Math.abs(uvArea) > 1e-10, 'noncollapsed stone UV');
      for (let j = 0; j < 3; j++) {
        const a = id(i + j),
          b = id(i + ((j + 1) % 3));
        assert.notEqual(a, b);
        const k = a < b ? a + '/' + b : b + '/' + a;
        const s = edges.get(k) || [0, 0];
        s[+(a > b)]++;
        edges.set(k, s);
      }
    }
  });
  const bad = Array.from(edges).filter(([, s]) => s[0] !== 1 || s[1] !== 1);
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 3)));
}

test('M21 and E05 close each bank from its bevel to the submerged toe, facing the ditch', () => {
  const ring = moatOuterBank(castle);
  assert.ok(ring.some(([x, z]) => x === 108 && z === 10));
  const { x0, x1, z0, z1 } = getMission('e05').e05Fort.moat;
  const fort = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const g = new Geo('cold-iron');
  moatBank(g, fort, { bridges: [BRIDGE], seat: -0.06, bed: -1.6 });
  for (const [shell, banks] of [
    [g.build('fort'), fort],
    [buildMoatWorks(castle), ring],
  ]) {
    checkBank(shell);
    for (let i = 0; i < banks.length; i++) {
      const [x, z] = banks[i],
        [u, v] = banks[(i + 1) % banks.length];
      const l = Math.hypot(u - x, v - z),
        dx = (z - v) / l,
        dz = (u - x) / l;
      for (const y of [-0.16, -0.72]) {
        const hit = ray(shell, [(x + u) / 2 + dx * 0.64, y, (v + z) / 2 + dz * 0.64], [-dx, 0, -dz], 0.82);
        assert.ok(hit && hit.face.normal.dot(new Vector3(dx, 0, dz)) > 0.5, 'wet face of run ' + i);
      }
    }
  }
});

test('Valhalla has real deck soffits on both gate bridges and the narrow footbridge', () => {
  assert.equal(bridges.length, 3);
  for (const b of bridges) {
    const gate = bridgeGate(castle, b);
    const span = trestleBridge(b, gate),
      co = Math.cos(b.rot),
      si = Math.sin(b.rot);
    const deck = span.getObjectByName('bridge:planks');
    assert.equal(deck.material.side, FrontSide);
    const surface = b.w / 2 + 0.6,
      first = gate?.uApron ?? -surface;
    for (let j = 0; j < 32; j++) {
      const u = first + ((surface - first) * (j + 0.5)) / 32;
      for (const w of [-b.d / 2 + 0.25, 0, b.d / 2 - 0.25]) {
        const x = b.x + co * u - si * w,
          z = b.z + si * u + co * w;
        const down = ray(span, [x, 0.2, z], [0, -1, 0], 0.19);
        const up = ray(span, [x, -0.145, z], [0, 1, 0], 0.06);
        assert.ok(down && up, b.id + ' open at ' + [u, w]);
        assert.ok(down.face.normal.y > 0 && up.face.normal.y < 0);
      }
    }
  }
});

test('Cold Iron supports all deck lanes and reels each chain from its actual eye through the complete lift', () => {
  const z0 = BRIDGE.z - BRIDGE.w / 2,
    z1 = BRIDGE.z + BRIDGE.w / 2,
    hinge = 96.31;
  const span = buildDrawbridgeSpan({ ...BRIDGE, w: z1 - hinge, z: (hinge + z1) / 2 }, { sill: hinge - z0 });
  const { group, pivot, hoists } = span;
  for (let x = 53.75; x <= 58.25; x += 0.5)
    for (let z = 95.75; z <= 102.25; z += 0.5) {
      const hit = ray(group, [x, 0.24, z], [0, -1, 0], 0.25);
      assert.ok(hit && Math.abs(hit.point.y - 0.03) < 0.013, 'support ' + [x, z]);
    }
  for (let j = 0; j <= 150; j++) {
    const angle = ((j / 150) * 82 * Math.PI) / 180;
    poseDrawbridge(span, angle);
    for (const { eye, chain, exit } of hoists) {
      const end = eye.getWorldPosition(new Vector3());
      assert.ok(end.distanceTo(chain.getWorldPosition(new Vector3())) < 1e-7);
      const to = exit.clone().sub(chain.position);
      assert.ok(chain.count <= chain.instanceMatrix.count && chain.count > 0);
      const axis = new Vector3(0, 1, 0).applyQuaternion(chain.quaternion);
      assert.ok(axis.dot(to.normalize()) > 1 - 1e-8);
    }
  }
  pivot.updateMatrixWorld(true);
  for (let x = -2.25; x < 2.29; x += 0.25) {
    const a = pivot.localToWorld(new Vector3(x, -0.125, 2.2));
    const d = new Vector3(0, 1, 0).transformDirection(pivot.matrixWorld);
    const soffit = ray(pivot.getObjectByName('drawbridge:span:planks'), a.toArray(), d.toArray(), 0.05);
    assert.ok(soffit && soffit.face.normal.y < 0, 'raised oak at ' + x);
  }
});

test('Only fort lakes get the long bank reflection, never open sea or the canal', () => {
  const bodies = () => [{ type: 'lake' }, { type: 'sea' }];
  for (const id of ['m21', 'e05', 'm16', 'm03']) {
    const m = getMission(id);
    const [lake, sea] = waterBodyDescriptors(
      { cell: 0.5, cols: 2, rows: 2, terrain: new Uint8Array(4) },
      m,
      m.theater,
      bodies
    );
    assert.equal(!!lake.moat, id === 'm21' || id === 'e05');
    assert.equal(!!sea.moat, false);
  }
});

test('Leaves and wind streaks use separate outlines when they share a room count', () => {
  function shader(kind) {
    const parts = createWindParticles(new Scene(), kind, 'low');
    const s = {
      uniforms: {},
      vertexShader: '#include <beginnormal_vertex>',
      fragmentShader: '#include <color_fragment>',
    };
    const mat = parts.mesh.material;
    mat.onBeforeCompile(s);
    parts.dispose();
    return { ...s, key: mat.customProgramCacheKey() };
  }
  const leaf = shader('leaves'),
    snow = shader('snow');
  assert.notEqual(leaf.key, snow.key);
  assert.ok(leaf.fragmentShader.includes('midrib') && leaf.fragmentShader.includes('fwidth'));
  assert.ok(!snow.fragmentShader.includes('midrib') && snow.fragmentShader.includes('dot(vRibbon, vRibbon)'));
});
