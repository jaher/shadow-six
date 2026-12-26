/** M11 plateau HQ and southwest barracks. Use the cooked meshes, including the quantized glTF node transforms. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { mergeManifest, EXTRA_MANIFESTS, prepareScene } from '../../src/art/building-library.js';
import { applyAssetFixups } from '../../src/art/building-fixups.js';
import { collapseTerrace } from '../../src/art/collapsed-terrace.js';

const model = f => new URL('../../assets/models/' + f, import.meta.url);
const manifest = f => JSON.parse(readFileSync(model('buildings/' + f + '.json')));
const library = manifest('manifest');
for (const x of EXTRA_MANIFESTS) mergeManifest(library, manifest(x));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));

for (const id of ['hq_domed_ms', 'barracks_domed_ms']) {
  test(`collapsed terrace: ${id} has grounded roof sections and consistent ruins across distance bands`, async () => {
    const name = id + '_destroyed', meta = library.assets[name];
    let first;
    assert.equal(meta.lods.length, 3);
    for (const [i, lod] of meta.lods.entries()) {
      const { scene } = await loader.parseAsync(readGlbArrayBuffer(model(lod.url)), '');
      prepareScene(scene);
      assert.equal(collapseTerrace(scene, id), false, 'intact building');
      assert.equal(collapseTerrace(scene, 'hq_domed_terraced_bq_destroyed'), false, 'supported M09 roof');
      const flags = applyAssetFixups(scene, name, i, 'assets/', meta);
      assert.ok(flags.includes('collapsed-terrace'));
      const instance = scene.clone(true);
      instance.updateMatrixWorld(true);
      const meshes = [];
      instance.traverseVisible(m => { if (m.isMesh) meshes.push(m); });
      // No loose windows, plinth mouldings, shutters, aerials or suspended hardware.
      assert.equal(meshes.length, 5);
      const stone = meshes.find(m => m.material.name === 'kit:fieldstone');
      const plaster = meshes.find(m => m.material.name.startsWith('kit:limewash_worn'));
      const dome = meshes.find(m => m.material.name.startsWith('kit:plaster_white'));
      const slabs = meshes.filter(m => m.material.name.startsWith('kit:screed_lime'));
      assert.equal(slabs.length, 2);
      for (const m of [stone, dome, ...slabs]) {
        const b = new THREE.Box3().setFromObject(m, true);
        assert.ok(b.min.y < 0 && b.max.y > 0.8 && b.max.y < 3.1, m.name);
        assert.ok(m.castShadow && m.receiveShadow);
      }
      // A drop in texture/geometry quality can't move the breach, timbers,
      // plaster or rubble. Only the original cupola is decimated.
      const shape = [stone, plaster, ...slabs].map(m => {
        const { position, uv, normal } = m.geometry.attributes;
        assert.equal(uv.count, position.count);
        assert.equal(normal.count, position.count);
        assert.ok(position.array.every(Number.isFinite));
        return [position.array, m.matrixWorld.elements];
      });
      first ??= shape;
      assert.deepEqual(shape, first);
    }
  });
}
