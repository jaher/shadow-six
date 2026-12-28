import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { WaterSystem } from '../../src/art/water/index.js';
import { HULL_PLANS, MAX_DRY_HULLS, dryHullUniforms } from '../../src/art/water/hulls.js';
import { PARIS_VEHICLE_PLACEMENTS } from '../../src/art/m15-cars.js';

test('a camera cut on the Seine keeps newly visible skiffs dry in the same frame', () => {
  const skiffs = PARIS_VEHICLE_PLACEMENTS.filter(([model]) => model === 'rowboat').map(([, x, z]) => ({
    inv: new THREE.Matrix4().makeTranslation(-x, .04, -z), x, z, plan: HULL_PLANS.rowboat,
  }));
  assert.ok(skiffs.length > MAX_DRY_HULLS);
  const shared = dryHullUniforms();
  const sys = Object.assign(Object.create(WaterSystem.prototype), {
    shared, bodies: [{ level: -.1 }], _viewCentre: new THREE.Vector3(),
  });
  for (const camera of [new THREE.PerspectiveCamera(54, 16 / 9, .08, 160),
    new THREE.OrthographicCamera(-10, 10, 6, -6, 1, 300)]) {
    sys.camera = camera;
    for (const boat of skiffs) {
      camera.position.set(boat.x, 2.4, boat.z + 5);
      camera.lookAt(boat.x, -.1, boat.z);
      const count = sys.setDryHulls(skiffs);
      assert.ok(count <= MAX_DRY_HULLS);
      assert.ok(shared.dryM.value.slice(0, count).some(m => m.equals(boat.inv)), 'the boat in the center must stay dry');
      sys._viewCentre.set(boat.x, -.1, boat.z);
    }
  }
  assert.equal(sys.setDryHulls([]), 0);
});
