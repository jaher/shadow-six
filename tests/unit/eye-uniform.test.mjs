import { test, assert, near } from './lib.mjs';
import { Vector3, MathUtils } from 'three';
import { atUniform, fittingTurn, linenRoom, uniformView } from '../../src/render/eye-uniform.js';
import { makeGarment, makeOfficerCap } from '../../src/art/clothesline.js';
import { dressTimes } from '../../src/abilities/spy-actions.js';

test('the hanging coat has a shaped front and back tracking all three pegs through a gust', () => {
  for (const kind of ['tunic', 'trousers']) {
    const garment = makeGarment(kind);
    const cloth = garment.userData.cloth;
    const { position, normal, uv } = garment.geometry.attributes;
    assert.equal(cloth.nx * cloth.ny, 63);
    assert.ok(position.count > 10 * 63);
    assert.equal(position.count, uv.count);
    const points = [0, 3, 6].map(() => []);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1);
      if (Math.abs(position.getY(i)) > 1e-6) continue;
      points.forEach((group, j) => {
        if (Math.abs(x - cloth.x[9 * j]) < 1e-5) group.push(i);
      });
    }
    for (const group of points) assert.ok(group.length > 0, kind);
    cloth.movePin(0, -0.24, 0.13, 0.07);
    cloth.advance(0.16, [2, 0, 2], [0, -9.81, 0]);
    for (const a of [position, normal]) assert.ok(a.array.every(Number.isFinite));
    const p = new Vector3();
    for (let j = 0; j < 3; j++)
      for (const i of points[j]) {
        const pin = new Vector3().fromArray(cloth.x, 9 * j);
        near(p.fromBufferAttribute(position, i).distanceTo(pin), 0, 1e-5, 'still sewn to the peg');
      }
    cloth.foldOnArm(new Vector3(0.22, 1.09, 0.19), new Vector3(0.03, 1.1, 0.29), 0, 1);
    cloth.advance(0.21, [8, 0, 2], [0, -9.81, 0]);
    cloth.reset();
    assert.equal(cloth.support, 0);
    assert.deepEqual(cloth.x, cloth.rest);
  }
  const cap = makeOfficerCap();
  cap.geometry.computeBoundingBox();
  const size = cap.geometry.boundingBox.getSize(new Vector3());
  assert.ok(size.z > size.x && size.x < 0.235 && size.y > 0.1);
});

test('at the turned balcony rack the lens gives fluttering cloth room without affecting other floors or headings', () => {
  const r = Math.PI / 12,
    line = { interactKind: 'clothesline', params: { visualAt: [6, 1], visualRot: r, visualY: 4.5 } };
  const unit = { role: 'spy', world: { interactables: [line] } };
  for (const side of [-1, 1]) {
    const x = 6 - 0.42 * side * Math.sin(r),
      z = 1 + 0.42 * side * Math.cos(r),
      a = -r + (side < 0 ? Math.PI : 0);
    near(linenRoom(unit, { x, z, y: 4.5 }, a), 1, 1e-6);
    near(linenRoom(unit, { x, z, y: 4.5 }, a + Math.PI), 0, 1e-6);
    near(linenRoom(unit, { x, z, y: 0 }, a), 0, 1e-6);
  }
});

test('eye moves with the working hands only for the wearer and blends away on cancel, refusal and finish', () => {
  const a = { role: 'spy', heading: 0, world: { time: 1 } };
  const ref = { x: 10, y: 4.5, z: 22 };
  for (const side of [-1, 1])
    for (const duck of [true, false]) {
      const take = { h: 0.917, side, ...ref };
      const cover = { h: take.h + (duck ? Math.PI : 0), duck, x: 12, z: 22 };
      const T = dressTimes('line', cover, take);
      for (const event of [{ abort: T.take }, { cancelled: 0.66 }, {}]) {
        const rec = { a, t0: 0, kind: 'dress', T, plan: { take, cover }, ...event };
        a.world.spyActs = [{ a, kind: 'inject' }, rec];
        assert.equal(atUniform(a), rec);
        assert.equal(atUniform({ ...a }), null);
        const arm = { unit: a, yaw: -Math.PI / 2 - take.h, eye: 0 };
        const lens = new Vector3();
        near(uniformView(arm, lens, ref, 0.34, rec, 1), 0.34, 1e-6);
        assert.deepEqual(lens.toArray(), [0, 0, 0]);
        arm.eye = 1;
        let prev = arm.yaw;
        for (let i = 0; i < T.dur * 60 + 2; i++) {
          const t = (arm.poseTime = i / 60);
          arm.contactYaw = null;
          lens.set(1, 2, 3);
          const pitch = uniformView(arm, lens, ref, 0.34, rec, 1.72);
          assert.ok(Number.isFinite(pitch) && lens.toArray().every(Number.isFinite));
          const yaw = arm.contactYaw ?? arm.yaw;
          assert.ok(
            Math.abs(MathUtils.euclideanModulo(yaw - prev + Math.PI, 2 * Math.PI) - Math.PI) < 0.42,
            'continuous turn'
          );
          prev = yaw;
          if (t < 0.59 && t > 0.43) {
            near(lens.y, 6.124, 0.01);
            assert.ok(Math.hypot(lens.x - ref.x, lens.z - ref.z) < 0.025);
          }
        }
        assert.equal(arm.contactYaw, null);
        assert.deepEqual(lens.toArray(), [1, 2, 3]);
        near(fittingTurn(rec, T.dur), 0, 1e-6);
      }
    }
});
