import { MeshStandardMaterial, Raycaster, Vector3, Box3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { planMeshes } from '../../src/art/coplanar-baked.js';
import { modelTriangles, scanContacts } from '../../tools/art/paris-coplanar-core.mjs';
import { parisGLBGeometry, mergeParisOverlay } from '../../src/art/m15-paris.js';
import { fitParisKiosk } from '../../src/art/paris-kiosk.js';

test('Paris kiosk has one deep counter, closed returns and shared drawing geometry over the authored blocker', async () => {
  const file = 'paris_kiosk.glb';
  const data = readGlbArrayBuffer(new URL('../../assets/models/buildings/paris/' + file, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  const { scene } = await new Promise((ok, fail) => loader.parse(data, '', ok, fail));
  const before = new Map();
  scene.traverse(m => {
    if (!m.isMesh) return;
    parisGLBGeometry(m, file, m.material.name);
    m.material.name = 'paris:' + m.material.name;
    before.set(m, m.geometry);
  });
  const old = modelTriangles(scene, planMeshes);
  const bounds = new Box3().setFromObject(scene, true);
  const shop = new MeshStandardMaterial(), paper = new MeshStandardMaterial();
  fitParisKiosk(scene, shop, paper, mergeParisOverlay);
  const current = modelTriangles(scene, planMeshes);
  assert.equal(current.meshes.length, 7);
  assert.ok(current.n - old.n <= 90);
  assert.equal(scanContacts(current).length, 0);
  // The renderer's cached bounds stay exact. Merging the steel decodes
  // normalized shorts to float32 (about 6 nm at the outermost vertex).
  assert.ok(bounds.equals(new Box3().setFromObject(scene)));
  const precise = new Box3().setFromObject(scene, true);
  near(precise.min.distanceTo(bounds.min), 0, 1e-8);
  near(precise.max.distanceTo(bounds.max), 0, 1e-8);
  for (const [m, g] of before) {
    assert.equal(gameplayGeometry(m.geometry), g);
    assert.equal(m.clone().geometry, m.geometry);
    if (m.material !== shop) continue;
    const uv = m.geometry.attributes.uv;
    for (const bay of [1, 3, 5]) {
      near(uv.getX(bay * 4 + 1), uv.getX(bay * 4 + 4));
      near(uv.getY(bay * 4 + 1), uv.getY(bay * 4 + 4));
    }
    for (let k = 0; k < uv.count; k++) {
      assert.ok(uv.getX(k) * 3 > .035 && uv.getX(k) * 3 < .965);
      assert.ok(uv.getY(k) * 2 > 1.035 && uv.getY(k) * 2 < 1.965);
    }
  }

  // Start in front of each facet. Shoot obliquely from the service side
  // as well to catch wrong winding or gaps between the top, jambs and sill.
  const up = new Vector3(0, 1, 0);
  const ray = (i, x, y, dx = 0, dy = 0) => {
    const yaw = (i + .5) * Math.PI / 4;
    const origin = new Vector3(x, y, 1.6).applyAxisAngle(up, yaw);
    const dir = new Vector3(dx, dy, -1).applyAxisAngle(up, yaw).normalize();
    const [hit] = new Raycaster(origin, dir).intersectObject(scene);
    assert.ok(hit && hit.distance < 1, 'front gap at bay ' + i + ' x=' + x + ' y=' + y);
    return hit;
  };
  const outer = 1.32 * Math.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const mid = ray(i, .023, 1.85);
    assert.equal(mid.object.material, shop);
    near(1.6 - mid.distance, i === 0 ? outer - .44 : outer);
    assert.equal(ray(i, .025, 1.31).object.material, paper);
    for (const x of [-.49, -.46, -.42, -.03, .04, .42, .46, .49]) {
      for (const y of [1.14998, 1.15, 1.17, 1.5499, 1.55, 1.5501, 1.85, 2.4499, 2.45]) ray(i, x, y);
    }
  }
  for (const [dx, dy] of [[.74, 0], [-.74, 0], [0, .82], [0, -.82]]) {
    assert.equal(ray(0, .03, 2, dx, dy).object.material.name, 'paris:paris_green');
  }
  assert.equal(ray(0, -.2, 1.61).object.material, paper);
});
