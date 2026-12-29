import { readFileSync } from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { applyParisCoplanarPlan, parisGLBGeometry, parisMaterial } from '../../src/art/m15-paris.js';
import { addFootways, fitParisWalk } from '../../src/art/paris-walk.js';
import { createCommando } from '../../src/art/characters/commandos_a/ca_runtime.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { curbGait } from '../../src/art/stair-gait.js';
import { grainField, SURFACE } from '../../src/art/surface-detail.js';
import { fitParisCurbs, outline } from '../../src/art/paris-curb.js';

const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));

// Weld only for the test. All hard edges and material transitions must
// meet exactly, including the shallow bends and diagonal corner stones.
function checkShell(g) {
  const { position: p, normal, uv } = g.attributes, ids = g.index.array;
  const keys = [], phase = new Map(), sides = new Map();
  const point = i => new Vector3().fromBufferAttribute(p, i);
  for (let i = 0; i < p.count; i++) {
    const v = point(i), key = v.toArray().join(',');
    assert.ok(g.boundingBox.containsPoint(v) && g.boundingSphere.containsPoint(v));
    keys.push(key);
    if (phase.has(key)) {
      const j = phase.get(key), u = uv.getX(i) - uv.getX(j);
      near(u, Math.round(u), 3e-6, 'mortar phase');
      near(uv.getY(i), uv.getY(j));
    }
    phase.set(key, i);
  }
  for (let t = 0; t < ids.length; t += 3) {
    const a = ids[t], b = ids[t + 1], c = ids[t + 2];
    const n = point(b).sub(point(a)).cross(point(c).sub(point(a))).normalize();
    assert.ok(n.dot(new Vector3().fromBufferAttribute(normal, a)) > .98);
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const e = keys[i] + '/' + keys[j];
      assert.ok(!sides.has(e), 'duplicate directed edge');
      sides.set(e, keys[j] + '/' + keys[i]);
    }
  }
  for (const other of sides.values()) assert.ok(sides.has(other), 'open curb');
}

// Start from the authored walk, independently of the curb. Cast at
// the joint, shoulder, bevel and gutter, including on oblique streets.
function checkContact(curb, walk) {
  const g = gameplayGeometry(walk.geometry), ids = g.index.array, p = g.attributes.position;
  const point = i => new Vector3().fromBufferAttribute(p, i).applyMatrix4(walk.matrixWorld);
  const down = new Vector3(0, -1, 0), ray = new Raycaster();
  let count = 0;
  for (let i = 0; i < ids.length; i += 3) {
    const face = [point(ids[i]), point(ids[i + 1]), point(ids[i + 2])];
    const high = face.filter(v => v.y > .15);
    if (high.length !== 2) continue;
    const [a, b] = high;
    const n = face[1].clone().sub(face[0]).cross(face[2].clone().sub(face[0])).normalize();
    const center = a.clone().lerp(b, .5);
    function hit(d, h, dir) {
      ray.set(center.clone().addScaledVector(n, d).setY(h), dir);
      return ray.intersectObject(curb, false)[0];
    }
    const heel = hit(-.003, .3, down), edge = hit(.21, .3, down), bevel = hit(.22, .3, down);
    assert.ok(heel && edge && bevel && heel.point.y > a.y + .02, 'heel must lap the walk');
    near(heel.point.y, edge.point.y, .0001);
    near(edge.point.y - bevel.point.y, .007, .0001);
    const faceHit = hit(.25, .1, n.clone().negate());
    near(faceHit.distance, .025, .0001, 'outer face meets the drain line');
    near(faceHit.uv.x, bevel.uv.x, .001);
    near(heel.uv.x, faceHit.uv.x, .01, 'joint crosses top and front together');
    count++;
  }
  return count;
}

test('M15 curb stones meet every raised walk and close each corner in the original draw and gameplay bounds', async () => {
  const material = parisMaterial('stone_curb');
  assert.equal(material.metalness, 0);
  for (const [zone, runs] of [['west', 164], ['central', 172], ['east', 164]]) {
    const file = 'paris_ilots_' + zone + '.glb';
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(new URL(file, base)), '');
    let curb, walk;
    scene.traverse(m => {
      if (!m.isMesh) return;
      const name = m.material.name;
      parisGLBGeometry(m, file, name);
      if (name === 'stone_curb') { curb = m; m.material = parisMaterial(name); }
      if (name === 'paris_sidewalk_pave') { walk = m; m.material.name = 'paris:sidewalk_pave'; }
    });
    const measured = curb.geometry, size = scene.children.length;
    await fitParisCurbs(scene, file);
    assert.equal(curb.geometry, measured);
    const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
    await applyParisCoplanarPlan(scene, file, plan);
    const before = curb.geometry, sidewalk = walk.geometry;
    await fitParisCurbs(scene, 'paris_ilots_apron_e.glb');
    assert.equal(curb.geometry, before);
    await fitParisCurbs(scene, file);
    const g = curb.geometry;
    await fitParisCurbs(scene, file);
    assert.equal(curb.geometry, g);
    assert.notEqual(g, before);
    assert.equal(gameplayGeometry(g), measured);
    assert.equal(walk.geometry, sidewalk);
    assert.equal(scene.children.length, size);
    assert.equal(curb.material, material);
    assert.ok(g.boundingBox.equals(before.boundingBox));
    assert.ok(g.boundingSphere.equals(before.boundingSphere));
    assert.ok(g.index.count <= 16 * 3 * runs);
    checkShell(g);
    assert.equal(checkContact(curb, walk), runs);
    await fitParisWalk(scene,file);
    const stone = walk.geometry;
    assert.notEqual(stone, sidewalk);
    assert.equal(gameplayGeometry(stone), gameplayGeometry(sidewalk));
    await fitParisWalk(scene,file);
    assert.equal(walk.geometry,stone);
    checkSidewalk(walk, scene, runs);
  }
});

// Vertical agreement is tested in *world* units, after the district's
// quantized scale and translation. A cloned GLB must keep its supports.
function checkSidewalk(walk, scene, runs) {
  const oldGround = () => -.028;
  const world = { groundY: oldGround, drawGroundY: oldGround };
  addFootways(world, scene.clone());
  assert.equal(world.groundY,oldGround);
  near(world.drawGroundY(-800,300),oldGround());
  const es = outline(walk);
  assert.equal(es.length,runs);
  const down = new Vector3(0,-1,0), ray = new Raycaster();
  for (const e of es) {
    const p = e.A.clone().lerp(e.B,.5);
    for (const d of [-.7,-.3,.18,.22,.38]) {
      const v = p.clone().addScaledVector(e.n,d);
      const y = world.drawGroundY(v.x, v.z, true);
      if (d < 0) {
        ray.set(v.clone().setY(1),down);
        const hit = ray.intersectObject(walk,false)[0];
        assert.ok(hit);
        near(y,hit.point.y,.00001,'sole on stone');
        near(y,e.A.y,.00001);
      } else if (d > .23) {
        assert.ok(y >= .036 && y <= .038);
      } else near(y,e.a.lip.y - Math.max(0,d-.213),.00001);
      assert.ok(world.drawGroundY(v.x,v.z) + 1e-6 >= y);
    }
  }
  const g = walk.geometry, { position:p, normal:n, uv, cut } = g.attributes;
  const ids = g.index.array;
  for(let i = 0; i < ids.length; i += 3) {
    const a = ids[i], b = ids[i+1], c = ids[i+2];
    if (n.getY(a) < .99) continue;
    const det = (p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a)) - (p.getX(c)-p.getX(a))*(p.getZ(b)-p.getZ(a));
    const tile = (uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a)) - (uv.getX(c)-uv.getX(a))*(uv.getY(b)-uv.getY(a));
    assert.ok(det < 0 && Math.abs(tile) > 1e-7, 'no folded or stretched strip');
    const scale = walk.matrixWorld.elements[0];
    near(Math.abs(tile / det) * (2.4/scale)**2,1,.003,'metres per tile');
    if (cut.getZ(a) > 0) {
      for (const j of [a,b,c]) {
        const y = uv.getY(j);
        assert.ok(y > .04 && y < .96 && Math.abs(y-.5) >= .039, 'atlas gutter');
      }
    }
  }
}

test('Small imperfection field is mipmapped linear data shared across finishes and zoom', () => {
  const t = grainField();
  assert.equal(t, grainField());
  assert.equal(t, SURFACE.grainField.value);
  assert.equal(t.image.data.byteLength,65536);
  assert.ok(t.generateMipmaps);
  assert.equal(t.colorSpace, '');
  for(let c = 0; c < 4; ++c) {
    let lo = 255, hi = 0;
    for(let i = c; i < t.image.data.length; i += 4) {
      lo = Math.min(lo,t.image.data[i]);
      hi = Math.max(hi,t.image.data[i]);
    }
    assert.ok(hi - lo > 30);
  }
});

// Use the shipped rig, and measure deformed vertices independently of the
// cached support probes. Straddle one 17 cm step with a boot on each level.
test('M15 curb plants both boots, preserves the root and releases the rig on exit', async () => {
  const load = async name => {
    const path = new URL('../../assets/characters/' + name + '.glb', import.meta.url);
    const gltf = await loader.parseAsync(readGlbArrayBuffer(path), '');
    let info;
    gltf.scene.traverse(o => { info ??= o.userData.shadowSix; });
    return { gltf, info, _clipCache: new Map() };
  };
  const rig = await load('commandos/greenberet'), anim = await load('anims/base_anims');
  const h = createCommando(rig, {
    clips: new Map(anim.gltf.animations.map(c => [c.name,c])),
    meta: anim.info.clips, srcPelvisRest: new Vector3(...anim.info.pelvisRest),
  });
  const root = new Group(), body = new Group(), guard = new BoneGuard();
  root.add(body); body.add(h.object);
  const height = (x, z) => x < 0 ? .205 : .037;
  const unit = { world: { time: 1, footwayY: height }, alive: true, stance: 'stand' };
  const model = { unit, root, real: { inner: h }, _body: () => body };
  const action = h.mixer.clipAction(h.clip('idle'));
  action.play(); action.paused = true;
  h.mixer.update(0);
  root.position.y = .205;
  const pt = new Vector3(), start = root.position.clone();
  for (const lod of ['LOD0','LOD2','LOD1','LOD0']) {
    h.setLOD(lod);
    root.updateMatrixWorld(true);
    assert.ok(curbGait(model,guard));
    assert.ok(start.equals(root.position));
    const m = h.parts[lod], a = m.geometry.attributes;
    const low = [Infinity, Infinity];
    m.updateWorldMatrix(true,false);
    for (let i = 0; i < a.position.count; i++) {
      if (!/^(foot|ball)/.test(m.skeleton.bones[a.skinIndex.getX(i)].name)) continue;
      m.getVertexPosition(i,pt).applyMatrix4(m.matrixWorld);
      const k = pt.x < 0 ? 0 : 1;
      low[k] = Math.min(low[k],pt.y-height(pt.x,pt.z));
    }
    for (const y of low) assert.ok(Math.abs(y) < .018, lod+' sole height '+low);
    guard.restore();
    assert.equal(body.position.y,0);
  }
  root.visible = false;
  assert.equal(curbGait(model,guard),false);
  root.visible = true;
  unit.world.footwayY = () => null;
  assert.equal(curbGait(model,guard),false);
});
