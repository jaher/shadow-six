/** Mechanical checks on the two layers of the Quiet Blow-Up kitchen garden. */
import * as THREE from 'three';
import { buildWall } from '../../src/art/dressing.js';
import { buildFenceKit } from '../../src/art/kit-props.js';
import { buildFurniture } from '../../src/art/furniture/index.js';
import { fenceParts } from '../../src/art/furniture/street-props.js';
import { terraceGuards } from '../../src/art/furniture/yard-fence.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { addSnowCover } from '../../src/art/terrain/snowfx.js';
import { getMission } from '../../src/missions/index.js';
import { expandFurniture, normalizeRoadNetwork } from '../../src/world/roads.js';
import { test, assert, near } from './lib.mjs';

function checkSurface(mesh) {
  const { attributes: { position, normal, uv, color }, index } = mesh.geometry;
  assert.equal(color.count, position.count);
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  for (let i = 0; i < normal.count; i++) near(a.fromBufferAttribute(normal, i).length(), 1, .001);
  const I = index.array;
  for (let k = 0; k < I.length; k += 3) {
    const i = I[k], j = I[k+1], l = I[k+2];
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, j).sub(a);
    c.fromBufferAttribute(position, l).sub(a);
    const area = b.cross(c);
    assert.ok(area.length() > 1e-9);
    const det = (uv.getX(j)-uv.getX(i))*(uv.getY(l)-uv.getY(i)) - (uv.getX(l)-uv.getX(i))*(uv.getY(j)-uv.getY(i));
    assert.ok(Math.abs(det) > 1e-10);
  }
  return I.length/3;
}

test('M02 | a snow ridge and the weatherboards share two garden draws and leave the cabin door clear', () => {
  const items = expandFurniture(normalizeRoadNetwork(getMission('m02'))).items.filter(i => i.kind === 'fence');
  assert.equal(items.length, 1);
  const run = buildFurniture({ items, lines: [] }, { groundAt: (x,z) => .06*Math.sin(z-x), snow: true });
  const meshes = run.group.children.filter(o => o.name === 'furniture:fence:picket');
  assert.equal(meshes.length, 2);
  assert.ok(meshes.reduce((sum,m) => sum+checkSurface(m), 0) < 16000);
  const box = new THREE.Box3().setFromObject(run.group);
  assert.ok(box.min.x > 15.15 && box.max.x < 20.15 && box.max.z < 112.85);
  run.dispose();
});

test('Split rails | the top member follows a grade to both end posts', () => {
  const groundAt = x => x*.12;
  const run = buildFurniture({ items: [{ kind: 'fence', variant: 'rail', points: [[0,0],[4.4,0]], h: 1.2 }], lines: [] }, { groundAt });
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  for (const x of [.1,1,2.1,2.3,3,4.3]) {
    ray.ray.origin.set(x, 3, 0);
    near(ray.intersectObject(run.group, true)[0].point.y, groundAt(x)+1.094, .002);
  }
  run.dispose();
});

test('M02 palisade and M17 garden | original stakes, coping anchors and collision envelopes', () => {
  const camp = getMission('m02').structures.find(o => o.id === 'camp_wall');
  const wall = buildWall(camp.segments[0], camp);
  const stakes = wall.getObjectByName('palisade');
  assert.ok(stakes.isInstancedMesh && stakes.count > 400);
  assert.equal(wall.userData.wireRun.coping.stakes.length, stakes.count);
  assert.equal(gameplayGeometry(stakes.geometry).parameters.segments, 7);
  assert.ok(checkSurface(stakes) <= 100);
  for (const p of getMission('m17').structures.filter(o => o.type === 'fence' && o.variant.startsWith('picket'))) {
    const draw = buildFenceKit(p.points, p).children[0];
    const old = fenceParts(p.points, 'picket', p.h).white;
    const ref = gameplayGeometry(draw.geometry);
    assert.equal(ref.attributes.position.count, old.length*36);
    assert.ok(checkSurface(draw) < 16000);
  }
});

test('M03 | the withies follow the roundpole bearings and their snow is decoration', () => {
  const p = getMission('m03').structures.find(s => s.id === 'skigard');
  const group = buildFenceKit(p.points, p);
  assert.equal(group.children.length, 3);
  let count = 0;
  for (const mesh of group.children) {
    count += checkSurface(mesh);
    if (mesh.name === 'fence:drift') assert.equal(mesh.userData.clip, false);
    else assert.notEqual(gameplayGeometry(mesh.geometry), mesh.geometry);
  }
  assert.ok(count < 32000);
});

test('M04 | snow rests on the cap and the braced boards still measure from the original faces', () => {
  const g = buildWall([[0,0],[6,0]], { variant: 'timber_fence', h: 2.5, id: 'wall_inner', theater: 'snow' });
  assert.equal(g.children.length,4);
  for (const mesh of g.children) {
    checkSurface(mesh);
    if (mesh.userData.clip !== false) assert.notEqual(mesh.geometry, gameplayGeometry(mesh.geometry));
  }
  const drift = g.getObjectByName('fence:drift');
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  for (let j = 0; j < 59; j++) {
    ray.ray.origin.set(.062+j*.1, 3, .028);
    const y = ray.intersectObject(drift)[0].point.y;
    const support = ray.intersectObjects(g.children.slice(0,3))[0].point.y;
    near(support,2.506,.001);
    assert.ok(y-support > .035 && y-support < .086);
  }
});

test('M16 | old brick proxy, wood by the alley and iron on the churchyard kerb', () => {
  const walls = getMission('m16').structures;
  const broken = walls.filter(s => s.variant === 'wood_fence_broken');
  assert.equal(broken.length,2);
  for (const item of broken) {
    const draw = buildWall(item.points,item).children[0];
    assert.equal(draw.material.name, 'fence:timber');
    assert.equal(gameplayGeometry(draw.geometry).parameters.height, item.h);
    checkSurface(draw);
  }
  const rail = walls.find(s => s.id === 'cem_fence_s');
  const group = buildFenceKit(rail.points, rail);
  const railings = group.getObjectByName('kit:railing:iron');
  assert.equal(railings.material.name,'fence:cast');
  assert.ok(checkSurface(railings)<27000);
  assert.notEqual(gameplayGeometry(railings.geometry),railings.geometry);
});

test('E07 | continuous sun-deck rails leave the steps open, including under the snow', () => {
  const defs = getMission('e07').structures.filter(s=>s.variant==='rail_timber');
  assert.equal(defs.length,2);
  const root = new THREE.Group();
  terraceGuards(root,defs.map(s=>s.points));
  assert.equal(root.children.length,2);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  for (const mesh of root.children) {
    checkSurface(mesh);
    assert.equal(mesh.userData.clip,false);
    for (let z=119.11;z<122.48;z+=.04) {
      ray.ray.origin.set(80.8,3,z);
      assert.equal(ray.intersectObject(mesh).length,0);
    }
  }
});

test('M02 | snow uses surface normals on tall stakes and the scans shift by the same amount', () => {
  const fence = getMission('m02').structures.find(o => o.id === 'sw_wall');
  const group = buildWall(fence.segments[0], { ...fence, theater: 'snow' });
  const stakes = group.getObjectByName('palisade');
  const material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = stakes.material.onBeforeCompile;
  addSnowCover(material);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  for (const channel of ['Map', 'AoMap', 'NormalMap', 'RoughnessMap']) {
    assert.ok(shader.vertexShader.includes(`v${channel}Uv += cutUV`));
  }
  assert.ok(shader.vertexShader.includes('transformDirectionByInverseViewMatrix(transformedNormal, viewMatrix)'));
  assert.ok(shader.vertexShader.includes('instanceMatrix * scp'));
  const { normal, position } = stakes.geometry.attributes;
  const m = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
  const n = new THREE.Vector3();
  let sides = 0, caps = 0;
  for (let k = 0; k < stakes.count; k++) {
    stakes.getMatrixAt(k,m);
    normalMatrix.getNormalMatrix(m);
    for (let i = 0; i < position.count; i++) {
      n.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
      if (position.getY(i) < .84) {
        assert.ok(Math.abs(n.y) < .10);
        sides++;
      }
      if (n.y > .99) caps++;
    }
  }
  assert.ok(sides > 20 * stakes.count && caps > 10 * stakes.count);
  material.dispose();
});


test('M04, M06, M15, M16 and M18 | wrought bars are socketed into stone and clear all pier caps', () => {
  for (const id of ['m04','m06','m15','m16','m18']) {
    const wall = getMission(id).structures.find(s => s.type === 'wall' && /railing/.test(s.variant));
    const [a,b] = wall.points || wall.segments[0];
    const line = buildWall([a,b],wall);
    const bars = line.children.find(o => o.material.name === 'fence:cast');
    assert.ok(bars && gameplayGeometry(bars.geometry) !== bars.geometry);
    checkSurface(bars);
    const { position } = bars.geometry.attributes;
    const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz);
    const half = (wall.width+.16)*.5;
    const end = wall.variant === 'stone_railing' ? 0 : half+.06;
    const spacing = (length-2*end)/Math.max(1,Math.round(length/3.2));
    let tips = 0;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) < wall.h) continue;
      const x = ((position.getX(i)-a[0])*dx+(position.getZ(i)-a[1])*dz)/length - end;
      assert.ok(Math.abs(x-spacing*Math.round(x/spacing)) > half+.02, id);
      tips++;
    }
    assert.ok(tips > 0);
  }
});


test('M20 north wall | the inside of each bearer seats on every post, even at the farthest lean', () => {
  const p = getMission('m20').structures.find(s => s.id === 'pal_n');
  const root = buildFenceKit(p.points,p);
  const stakes = root.getObjectByName('palisade');
  const rails = root.children[1];
  const post = new THREE.Mesh(stakes.geometry,stakes.material);
  const ray = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,0,-1));
  const axis = new THREE.Vector3();
  assert.ok(stakes.count >= 130);
  for (let i = 0; i < stakes.count; i++) {
    stakes.getMatrixAt(i,post.matrixWorld);
    const a = post.matrixWorld.elements;
    for (const y of [p.h*.28,p.h*.72]) {
      axis.set(0,(y-a[13])/a[5],0).applyMatrix4(post.matrixWorld);
      ray.ray.origin.set(axis.x,y,31);
      ray.ray.direction.z = -1;
      const face = ray.intersectObject(post)[0].point.z;
      ray.ray.origin.z = 29;
      ray.ray.direction.z = 1;
      const joint = ray.intersectObject(rails,true)[0].point.z;
      assert.ok(face > joint, 'post '+i+' at '+y);
    }
  }
});
