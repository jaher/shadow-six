/** M09 south gate: a mesh divider in the game grid, despite the opaque
 * side walls of its source GLB. Check the real mesh at each library tier. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { buildProp } from '../../src/art/props.js';
import { dressCampGate } from '../../src/art/camp-gate.js';
import { wireMaterial } from '../../src/art/barbed-wire.js';
import { overheadCells, lowSurfaces, planHull } from '../../src/world/placement-visual.js';
import { test, assert, near } from './lib.mjs';

const mission = MISSIONS.find(m => m.id === 'm09');
const gate = mission.structures.find(s => s.id === 'gate_s');
const stub = mission.structures.find(s => s.id === 'stub_s');
const measure = o => [[...overheadCells(o, { minY: .2, maxY: 30 })], [...lowSurfaces(o)], planHull(o)];
const vec = (...p) => new THREE.Vector3(...p);
const rays = [[52.37048, 1.08741, 105.33472], [52.6, 1.469, 106.5], [54.30717, 1.9568, 109.69793]];
const target = vec(43.5, 1.4509, 80);
function hits(o, a, b) {
  const r = new THREE.Raycaster(a, b.clone().sub(a).normalize(), .01, a.distanceTo(b) - .05);
  return r.intersectObject(o, true).filter(h => h.object.visible && h.object.material.visible);
}
function aperture(o) {
  for (const xyz of rays) {
    const a = vec(...xyz), line = new THREE.Ray(a, target.clone().sub(a).normalize());
    assert.equal(hits(o, a, target).length, 0);
    // Ribbons have zero CPU width. Test their actual strand centre lines.
    o.traverse(m => {
      if (m.name !== 'camp:diamond') return;
      const pos = m.geometry.attributes.position;
      const point = i => vec().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      for (let i = 0; i < pos.count; i += 4) {
        assert.ok(line.distanceSqToSegment(point(i), point(i + 2)) > .0017 ** 2);
      }
    });
  }
}

test('M09 wire gate preserves the measured GLB and leaves a supported opening across LODs', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'notex', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const ctx = { theater: 'desert', dressing: true };
  const wall = buildProp('wall', stub, { ...ctx, world: { mission } }).object3d;
  wall.updateMatrixWorld(true);
  assert.deepEqual(measure(wall), measure(buildProp('wall', stub, ctx).object3d));
  aperture(wall);
  const root = new THREE.Group(), fit = new THREE.Group(), asset = new THREE.Group();
  root.position.set(gate.x, 0, gate.z);
  root.rotation.y = -gate.rot;
  const at = (u, v, y) => vec(u, y, v).applyMatrix4(root.matrixWorld);
  root.add(fit);
  fit.add(asset);
  asset.name = 'building:wall_octagon_gate:gate_s';
  fit.scale.set(gate.w / 8, Math.sqrt(gate.w / 8 * .55), .55);
  asset.position.z = .855;
  let progress;
  const lib = { asset: 'wall_octagon_gate', object3d: root, setDoorOpen: (...a) => { progress = a; } };
  for (const i of [0, 1, 2]) {
    asset.clear();
    const url = new URL('../../assets/models/buildings/desert/wall_octagon_gate' + (i ? '_lod' + i : '') + '.glb', import.meta.url);
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(url), '');
    asset.add(scene);
    root.updateMatrixWorld(true);
    const original = measure(asset);
    if (!i) {
      assert.ok(hits(root, vec(...rays[0]), target).length > 0);
      dressCampGate(lib, gate);
    } else asset.userData.onLodAttached(i, scene);
    root.updateMatrixWorld(true);
    aperture(root);
    assert.deepEqual(measure(root), original);
    scene.traverse(n => { if (n.isMesh) assert.equal(n.material.visible, false); });
  }
  const feet = root.getObjectByName('camp:footings');
  for (const h of [.2, .4, .7]) {
    const a = at(-3, 0, h), b = at(-7, 0, h);
    const shoe = hits(feet, b, a)[0], stone = hits(wall, a, b)[0];
    assert.ok(shoe && stone && stone.distance + shoe.distance < 4);
  }
  const wings = [0, 1].map(i => root.getObjectByName('camp:wing:' + i));
  const inverse = root.matrixWorld.clone().invert();
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    lib.setDoorOpen('gate', t, 1);
    root.updateMatrixWorld(true);
    assert.deepEqual(progress, ['gate', t, 1]);
    for (const [j, wing] of wings.entries()) {
      near(Math.abs(wing.position.x), gate.w / 2);
      const m = wing.getObjectByName('camp:frame');
      const pose = inverse.clone().multiply(m.matrixWorld);
      const a = m.geometry.attributes.position;
      for (let k = 0; k < a.count; k++) {
        const v = vec().fromBufferAttribute(a, k).applyMatrix4(pose);
        assert.ok(v.y >= .079 && v.y < 3 && (j ? v.x : -v.x) > (i === 16 ? 4.98 : 0));
      }
    }
  }
  aperture(root);
});

test('moving gate wires use local tangent, screen width and depth without changing fixed fences', () => {
  for (const local of [true, false]) {
    const m = wireMaterial('desert', { local });
    const sh = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '' };
    m.onBeforeCompile(sh);
    const mat = local ? 'modelViewMatrix' : 'viewMatrix';
    assert.ok(sh.vertexShader.includes('mat3(' + mat + ') * wTv'));
    assert.ok(sh.vertexShader.includes('(' + mat + ' * vec4(wC'));
    assert.ok(sh.vertexShader.includes('vec3(wOff, 0.0) * mat3(' + mat + ')'));
  }
});
