import { assert, test } from './lib.mjs';
import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Ray, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { withActors, eachCast } from './actor-fixture.mjs';
import { skinIslands } from '../../src/art/body-kit.js';

function garments(g) {
  const roots = skinIslands(g), pieces = new Map(), v = new Vector3();
  const { position: p, normal: n } = g.attributes;
  for (let i = 0; i < roots.length; i++) {
    const key = roots[i];
    if (!pieces.has(key)) pieces.set(key, { box: new Box3(), vertices: [], facing: 0 });
    const a = pieces.get(key);
    a.vertices.push(i);
    a.box.expandByPoint(v.fromBufferAttribute(p, i));
    a.facing += n.getX(i) * v.x + n.getZ(i) * (v.z - .032);
  }
  return [...pieces.values()];
}

function coat(g) {
  return garments(g).filter(({ box: b, facing, vertices }) =>
    b.min.y < .72 && b.max.y > .75 && b.max.y < 1 && b.min.x < -.18 && b.max.x > .18 &&
    Math.abs(facing) > .115 * vertices.length);
}

test('the 17 layered uniforms have one two-sided, continuously dyed coat at each scale', async () => {
  const series = prefix => Array.from({ length: 8 }, (_, i) => prefix + '_v0' + i);
  await eachCast([...series('winter'), ...series('sentry'), 'general_schleper'], async (actor, id) => {
    const h = await actor(id);
    assert.ok(h._hgMerged, id + ' packed headgear');
    for (const level of ['LOD0', 'LOD1', 'LOD2']) {
      const m = h.parts[level], g = m.geometry, label = id + ' ' + level;
      const { position: p, normal: n } = g.attributes;
      const shells = coat(g);
      assert.equal(shells.length, 1, label + ' intersecting wool layers');
      const [tail] = shells;
      assert.ok(tail.facing > 0, label);
      assert.equal(m.material.side, DoubleSide, label);
      assert.ok(g.index.count % 3 === 0 && g.index.array.every(i => i < p.count), label);
      for (const a of Object.values(g.attributes)) assert.equal(a.count, p.count, label);
      const v = new Vector3();
      for (const i of tail.vertices) assert.ok(Math.abs(v.fromBufferAttribute(n, i).length() - 1) < .02, label);
      if (g.attributes._mask.getY(tail.vertices[0])) {
        const shader = { ...ShaderLib.standard, uniforms: {} };
        m.material.onBeforeCompile(shader);
        assert.ok(shader.uniforms.s6Split.value + .03 < tail.box.min.y, label + ' waist seam');
      }
    }
  });
});

function surface(m, component, below = Infinity) {
  const g = m.geometry, position = g.attributes.position;
  const selected = new Set(component.vertices), xyz = [], p = new Vector3();
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    if (!selected.has(idx[t])) continue;
    if (Math.max(position.getY(idx[t]), position.getY(idx[t + 1]), position.getY(idx[t + 2])) >= below) continue;
    for (let k = t; k < t + 3; k++) {
      m.applyBoneTransform(idx[k], p.fromBufferAttribute(position, idx[k]));
      xyz.push(p.x, p.y, p.z);
    }
  }
  assert.ok(xyz.length >= 24);
  return new MeshBVH(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(xyz, 3)));
}

test('the Paris sentry has no exposed hoop at the waist after skinning', withActors(async actor => {
  const h = await actor('sentry_v05', 'm15', 'e9');
  h.setAnim('idle', { fade: 0, loop: true });
  for (let i = 0; i < 23; i++) h.update(1 / 60);
  h.object.updateMatrixWorld(true);
  const m = h.parts.LOD0, g = m.geometry, position = g.attributes.position;
  const tail = coat(g).find(c => c.facing > 0);
  const top = garments(g).find(({ box: b }) => b.min.y > .7 && b.min.y < .94 && b.max.y > 1.25);
  const bvh = surface(m, top), p = new Vector3();
  let hits = 0;
  for (const i of tail.vertices) {
    p.fromBufferAttribute(position, i);
    if (p.y < tail.box.max.y - .008) continue;
    const direction = new Vector3(p.x, 0, p.z - .032).normalize();
    m.applyBoneTransform(i, p);
    const ray = new Ray(p.addScaledVector(direction, .11), direction.negate());
    const hit = bvh.raycastFirst(ray, DoubleSide);
    assert.ok(hit && hit.distance < .11, 'coat edge outside tunic at ' + i);
    hits++;
  }
  assert.ok(hits >= 24);
}));

test('the Paris coat clears both knees through walking, aiming and firing', withActors(async actor => {
  const h = await actor('sentry_v05', 'm15', 'e9');
  const m = h.parts.LOD0, g = m.geometry, [tail] = coat(g);
  const legs = garments(g).find(c => c.vertices.length > 400 && c.box.min.y < .45 && c.box.max.y > .77);
  const identity = new Matrix4();
  for (const name of ['walk', 'aim', 'shoot', 'crawl_idle']) {
    const clip = h.setAnim(name, { fade: 0, loop: false });
    clip.paused = true;
    for (let i = 0; i < 6; ++i) {
      clip.time = clip.getClip().duration * i / 6;
      h.update(1 / 60);
      h.object.updateMatrixWorld(true);
      // Exclude the deliberate overlap of the waistband and tunic.
      const overlap = surface(m, tail, .805).bvhcast(surface(m, legs), identity, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      });
      assert.ok(!overlap, name + ' step ' + i);
    }
  }
}));
