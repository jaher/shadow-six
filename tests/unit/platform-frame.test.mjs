import { test, assert } from './lib.mjs';
import { Box3, Vector3 } from 'three';
import { buildMgPlatform } from '../../src/art/mg-platform.js';
import { buildAccessPlatform } from '../../src/art/access-platform.js';

test('M02 timber frames share draws but retain the deck, ladder, stair and traversing weapon', () => {
  const tower = buildMgPlatform({ id: 't1', deckY: 5.5 });
  const stairs = buildAccessPlatform({ w: 2.2, d: 1.05, h: 2.2 });
  for (const [root, deck, count, minimum, maximum] of [
    [tower, 5.5, 4, [-1.59,-.04,-1.627086], [1.59,6.64,2.094808]],
    [stairs, 2.2, 3, [-1.17,-.099989,-.595], [4.451643,3.24,.595]],
  ]) {
    root.updateMatrixWorld();
    const frame = root.children.filter(o => o.isMesh && o.material.name.startsWith('dressing:'));
    assert.equal(frame.length, count);
    const box = new Box3(), p = new Vector3();
    let atDeck = 0;
    for (const m of frame) {
      assert.ok(m.castShadow && m.receiveShadow);
      const {position, uv, normal} = m.geometry.attributes;
      assert.equal(normal.count, position.count);
      assert.equal(uv.count, position.count);
      for (let i=0; i<position.count; ++i) {
        p.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld);
        box.expandByPoint(p);
        if (Math.abs(p.y-deck)<1e-5) atDeck++;
      }
    }
    assert.ok(atDeck>=96);
    assert.ok(box.min.distanceTo(p.fromArray(minimum))<1e-5);
    assert.ok(box.max.distanceTo(p.fromArray(maximum))<1e-5);
  }
  const mount = tower.getObjectByName('mg34-mount');
  const grip = mount.getObjectByName('grip');
  const before = grip.getWorldPosition(new Vector3());
  mount.rotation.y = Math.PI/2;
  assert.ok(before.distanceTo(grip.getWorldPosition(new Vector3()))>.1);
  assert.equal(mount.position.y, tower.userData.deckY);
});
