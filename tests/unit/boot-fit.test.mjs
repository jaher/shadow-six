// Shoot horizontal rays through the crown at the same relative height
// on each boot. A split between toes shows up as a sudden retreat from
// both neighbours, even on a shoe angled slightly towards the body.
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { Box3, Ray, Vector3 } from 'three';
import { fitTrousers } from '../../src/art/characters/trouser-fit.js';
import { showPortrait } from '../../src/art/portrait.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

function inspect(g, side, label, coarse, source) {
  const { position, normal, _mask } = g.attributes;
  const bounds = new Box3(), vertices = new Map();
  for (let i = 0; i < position.count; ++i) {
    if (position.getY(i) > .148 || side * position.getX(i) <= 0 || _mask.getX(i) + _mask.getY(i) > .5) continue;
    const v = new Vector3().fromBufferAttribute(position, i);
    bounds.expandByPoint(v);
    vertices.set(i, v);
    if (v.z > .17) {
      const n = new Vector3().fromBufferAttribute(normal, i);
      assert.ok(Math.abs(1 - n.length()) < .01, label + ' toe normal');
    }
  }
  const length = bounds.max.z - bounds.min.z, center = bounds.getCenter(new Vector3());
  assert.ok(Math.abs(bounds.min.y) < .011, label + ' sole');
  // The authored lengths differ by foot and mesh. Compare them directly.
  // The officer's left boot is 255 mm at tactical distance.
  const ref = new Box3(), { position: p, _mask: mask } = source.attributes;
  for (let i = 0; i < p.count; ++i) {
    if (p.getY(i) > .148 || side * p.getX(i) <= 0 || mask.getX(i) + mask.getY(i) > .5) continue;
    ref.expandByPoint(new Vector3().fromBufferAttribute(p, i));
  }
  assert.ok(ref.max.z - ref.min.z > .25 && ref.max.z - ref.min.z < .33, label + ' reference');
  const allowance = label.includes('portrait') ? .0051 : .00001;
  for (const [x,y] of [[bounds.min.z, ref.min.z],[bounds.max.z, ref.max.z],[bounds.min.y, ref.min.y]])
    assert.ok(Math.abs(x-y) <= allowance, label + ' contact ' + x + ' vs ' + y);
  const faces = [], index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = vertices.get(index[i]), b = vertices.get(index[i + 1]), c = vertices.get(index[i + 2]);
    if (a && b && c && Math.max(a.z, b.z, c.z) > bounds.max.z - .07) faces.push([a, b, c]);
  }
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1)), hit = new Vector3();
  for (const y of [.075, .085]) {
    const front = [];
    for (let j = -13; j <= 13; ++j) {
      ray.origin.set(center.x + j * .009 * length, y * length, .35);
      let z = -Infinity;
      for (const [a, b, c] of faces) if (ray.intersectTriangle(a, b, c, true, hit)) z = Math.max(z, hit.z);
      assert.ok(z > bounds.max.z - .030, label + ' narrow toe ' + j);
      front.push(z);
    }
    for (let j = 1; j < front.length - 1; ++j) {
      const notch = (front[j - 1] + front[j + 1]) / 2 - front[j];
      assert.ok(notch < (coarse ? .004 : .003), label + ' split toe ' + j + ' ' + notch);
    }
  }
}

test('the field boots have a continuous toe cap from tactical to portrait', async () => {
  const base = new URL('../../assets/characters/', import.meta.url);
  const { characters } = JSON.parse(readFileSync(new URL('manifest.json', base)));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometry', loadTexture: () => Promise.resolve(null) }));
  await eachCast([
    'greenberet', 'sniper', 'sapper', 'marine', 'driver', 'driver_burns',
    'spy', 'spy_disguise', 'rifleman_v30', 'afrika_v09', 'officer_v00', 'civ_tram_driver',
  ], async (actor, id) => {
    const original = await loader.parseAsync(readGlbArrayBuffer(new URL(characters[id].glb, base)), '');
    // The unchanged ankle fit draws the leather under the gaiters.
    // Measure against that heel in both cases.
    fitTrousers({ gltf: original, info: { id } });
    const h = await actor(id);
    for (const level of ['LOD0', 'LOD1', 'LOD2', 'portrait']) {
      const close = level === 'portrait';
      h.setLOD(close ? 'LOD0' : level);
      if (close) showPortrait(h, id, true);
      const g = h.parts[close ? 'LOD0' : level].geometry;
      const raw = original.scene.getObjectByName(close ? 'LOD0' : level).geometry;
      for (const side of [1, -1]) inspect(g, side, [id, level, side].join(' '), level === 'LOD2', raw);
    }
  });
});
