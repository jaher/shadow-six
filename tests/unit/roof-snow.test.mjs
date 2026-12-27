/** Real winter kit. Test the drawing and the collision surface separately. */
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';
import { loadAsGame } from '../../tools/art/snow-winding-print.mjs';
import { SNOW_WINDING_FILES } from '../../src/art/snow-winding-files.js';
import { EXTRA_MANIFESTS, prepareScene } from '../../src/art/building-library.js';
import { applyAssetFixups } from '../../src/art/building-fixups.js';
import { floorAsset } from '../../src/art/building-props.js';
import { buildHotelG } from '../../src/art/e07-dressing.js';
import { Geo } from '../../src/art/castle-kit.js';
import { snowBlanket, tyrolFarmhouse, onionChapel, stadel } from '../../src/art/e07-kit.js';
import whiteOut from '../../src/missions/expansion/e07_white_out.js';
import { addAlpineRoof, addRoofSnow, buryRidgeIvy, kitSnow } from '../../src/art/roof-snow.js';
import { buildDrift, driftSections, bearing } from '../../src/art/roof-drift.js';
import { finestMeshes, visualSignature, measureTop } from '../../src/world/placement-visual.js';
import { test, near, assert } from './lib.mjs';

const model = path => new URL('../../assets/models/' + path, import.meta.url);
const read = url => JSON.parse(readFileSync(url));
const inventory = Object.assign({}, ...['manifest', ...EXTRA_MANIFESTS].map(key =>
  read(model('buildings/' + key + '.json')).assets));
const roofs = Object.entries(inventory).filter(([name]) => driftSections(name));

async function load(name, meta, lod) {
  const { url } = meta.lods[lod];
  const { gltf: { scene } } = await loadAsGame(model(url), { snow: SNOW_WINDING_FILES.has(url) });
  prepareScene(scene);
  const remove = kitSnow(scene, name);
  const baked = model('buildings/nudge/' + name + '.json');
  applyAssetFixups(scene, name, lod, 'assets/', meta, { nudgePlan: existsSync(baked) && read(baked) });
  return { scene, remove };
}

test('snow roofs / the original kit still determines clearance and roof heights on every LOD', async () => {
  assert.equal(roofs.length, 23);
  let checked = 0;
  for (const [name, meta] of roofs) {
    for (const { lod } of meta.lods) {
      const { scene, remove } = await load(name, meta, lod);
      const before = visualSignature(scene), list = finestMeshes(scene);
      const count = () => list.reduce((n, o) => n + (o.geometry.index?.count ?? 0), 0);
      const n = count();
      const z = driftSections(name)[0].center;
      const top = measureTop(scene, 0, z, 0, 99);
      remove();
      assert.ok(count() < n, name + ' lod' + lod);
      assert.ok(before);
      assert.equal(visualSignature(scene), before, name + ' geometry moved');
      addRoofSnow(scene, name, meta);
      assert.equal(finestMeshes(scene).length, list.length);
      assert.equal(measureTop(scene, 0, z, 0, 99), top);
      checked++;
    }
  }
  assert.equal(checked, 69);
});

test('snow roofs / the M07 rorbu floor adjustment never reinstates the trimmed triangle list for gameplay', async () => {
  const name = 'fishing_shed_a_snow';
  for (const { lod } of inventory[name].lods) {
    const { scene, remove } = await load(name, inventory[name], lod);
    const ref = scene.clone(true);
    floorAsset(ref, -.15);
    remove();
    floorAsset(scene, -.15);
    assert.equal(visualSignature(scene), visualSignature(ref), 'h_6 lod' + lod);
  }
});

test('snow roofs / both returns enter the roof, the crest is closed and the ice teeth are attached', () => {
  let drops = 0;
  const ray = new THREE.Raycaster();
  const o = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const bearings = Object.entries(inventory).flatMap(([name, meta]) =>
    (driftSections(name, true) || []).map(section => ({ name, meta, section })));
  for (const { name, meta, section } of bearings) {
    const g = buildDrift(section, meta.anchors);
    const m = new THREE.Mesh(g, mat);
    const { lo, hi, span, ridge, turn, center } = section;
    const p = g.attributes.position, index = g.index.array, start = g.userData.iceStart;
    assert.ok(index.length < 52800 && index.length > 1500, name);
    const edges = new Set();
    for (let j = 0; j < index.length && index[j] < start; j += 3) {
      for (let k = 0; k < 3; k++) {
        const a = index[j + k], b = index[j + (k + 1) % 3];
        if (!edges.delete(b * p.count + a)) edges.add(a * p.count + b);
      }
    }
    for (const key of edges) {
      o.fromBufferAttribute(p, key % p.count);
      const v = (turn ? -o.x : o.z) - center;
      const roof = bearing(section, turn ? o.z : o.x, v);
      assert.ok(o.y < roof, name + ' open edge ' + (o.y - roof) + ' above slates');
    }
    for (let i = 0; i < p.count; i++) {
      near(o.fromBufferAttribute(g.attributes.normal, i).length(), 1, 1e-5);
    }
    for (let j = 1; j < 12; j++) {
      const u = lo + (hi - lo) * j / 12;
      for (const side of [-.5, 0, .5]) {
        const v = span * side;
        o.set(turn ? -v - center : u, ridge + 1, turn ? u : v + center);
        ray.set(o, down);
        const hit = ray.intersectObject(m, false)[0];
        assert.ok(hit && hit.face.normal.y > 0, name + ' uncovered pitch');
        const depth = hit.point.y - bearing(section, u, v);
        assert.ok(depth > .065 && depth < .79, name + ' depth ' + depth);
      }
    }
    if (section.gutter) {
      // In M01 the steel trough broke through the snow as a series of
      // black dashes. Sample along its outer edge, including both ends.
      for (let j = 0; j <= 60; j++) {
        const u = lo + .20 + (hi - lo - .40) * j / 60;
        for (const side of [-1, 1]) {
          const v = side * (span + section.gutter);
          o.set(turn ? -v - center : u, ridge + 1, turn ? u : v + center);
          ray.set(o, down);
          const hits = ray.intersectObject(m, false).filter(hit => hit.face.a < start);
          assert.ok(hits.length >= 2 && hits[0].point.y > bearing(section, u, v) + .087, name + ' uncovered gutter');
        }
      }
    }
    // Nine sides and six rings per icicle. The top ring must be inside the cornice.
    for (let j = start; j < p.count; j += 54) {
      o.fromBufferAttribute(p, j).lerp(new THREE.Vector3().fromBufferAttribute(p, j + 4), .5);
      const end = o.y;
      o.y = ridge + 1;
      ray.set(o, down);
      const ice = ray.intersectObject(m, false).filter(hit => hit.face.a < start);
      assert.ok(ice.some(hit => hit.point.y >= end), name + ' detached ice');
      drops++;
    }
  }
  assert.ok(drops > 90);
});

test('snow roofs / uncoated variants stay bare and repeated buildings share a single instanced cap', () => {
  const root = new THREE.Group();
  for (const name of ['barn_a', 'barn_a_destroyed', 'bunker_snow', 'house_timber_a']) {
    assert.equal(kitSnow(root, name), null);
    addRoofSnow(root, name, inventory[name]);
  }
  assert.equal(root.children.length, 0);
  const name = 'barn_a_snow';
  const matrices = [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(11, 2, 25)];
  addRoofSnow(root, name, inventory[name], matrices);
  assert.equal(root.children.length, 1);
  const m = root.children[0];
  assert.ok(m.isInstancedMesh && m.castShadow && m.receiveShadow);
  assert.equal(m.count, 2);
  assert.equal(m.userData.clip, false);
  const readBack = new THREE.Matrix4();
  m.getMatrixAt(1, readBack);
  assert.deepEqual(readBack.elements, matrices[1].elements);
  addRoofSnow(root, name, inventory[name]);
  assert.equal(root.children[1].geometry, m.geometry);
  assert.equal(root.children[1].material, m.material);
});

test('snow roofs / M03 loft has a solid overhang on both eaves and uneven loading on the pitch', () => {
  const name = 'barn_a_snow', section = driftSections(name)[0];
  const g = buildDrift(section, inventory[name].anchors);
  const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const probe = new THREE.Raycaster();
  const { lo, hi, ridge, span } = section;
  const down = new THREE.Vector3(0, -1, 0);
  function snowAt(u, v) {
    probe.set(new THREE.Vector3(u, ridge + 1, v), down);
    return probe.intersectObject(o, false).filter(hit => hit.face.a < g.userData.iceStart);
  }
  for (const side of [-1, 1]) {
    const loads = [];
    for (let i = 0; i < 97; i++) {
      const u = lo + .14 + (hi - lo - .28) * i / 96;
      // A ray outside the fascia has to enter AND exit the roll, including
      // at its thinnest points. A punched sheet has at most one crossing.
      const edge = snowAt(u, side * (span + .01));
      assert.ok(edge.length >= 2 && edge[0].face.normal.y > 0 && edge.at(-1).face.normal.y < 0, 'open lip at ' + u);
      assert.ok(edge[0].point.y - edge.at(-1).point.y > .09, 'thin lip at ' + u);
      const v = side * span * .58;
      loads.push(snowAt(u, v)[0].point.y - bearing(section, u, v));
    }
    loads.sort((a, b) => a - b);
    assert.ok(loads[87] - loads[9] > .14, 'field of snow has become a flat sheet');
  }
  // Looking back from below the vent, the far pitch used to poke through
  // the folded verge just below the peak. Probe the exposed slate corner.
  const vent = new THREE.Mesh(buildDrift(driftSections(name)[1]), o.material);
  const eye = new THREE.Vector3(4.027, 10.81, 2.28);
  const slate = new THREE.Vector3(3.391, 11.219, -.096);
  probe.set(eye, slate.clone().sub(eye).normalize());
  const hit = probe.intersectObject(vent, false)[0];
  assert.ok(hit && hit.distance < eye.distanceTo(slate) - .04, 'split vent cap');
});

test('snow roofs / the E06 winter copy buries ridge ivy without touching the summer template', async () => {
  const name = 'house_halftimber_a', meta = inventory[name];
  const summer = new THREE.Group();
  addRoofSnow(summer, name, meta);
  assert.equal(summer.children.length, 0);
  const { scene } = await load(name, meta, 0);
  const winter = scene.clone(true);
  const cards = root => finestMeshes(root).filter(o => o.material.name.startsWith('kit:foliage_atlas'));
  const ivy = cards(winter);
  assert.ok(ivy.length > 0);
  buryRidgeIvy(winter, name, true);
  assert.ok(ivy.every(o => !o.material.visible && !o.castShadow));
  assert.ok(cards(scene).every(o => o.material.visible));
  assert.equal(visualSignature(winter), visualSignature(scene));
  addRoofSnow(winter, name, meta, null, true);
  assert.ok(winter.getObjectByName('roof-drift:' + name));
  assert.equal(finestMeshes(winter).length, finestMeshes(scene).length);
});

test('snow roofs / E07 covers the actual Alpine shingles on both sides of every gable', () => {
  const down = new THREE.Vector3(0, -1, 0);
  const ray = new THREE.Raycaster();
  for (const spec of whiteOut.structures.filter(b => /^(farm[1-4]|chapel|barn)$/.test(b.id))) {
    const g = new Geo(spec.id);
    const build = spec.id === 'barn' ? stadel : spec.id === 'chapel' ? onionChapel : tyrolFarmhouse;
    const { roof } = build(g, { ...spec, seed: 'e07:' + spec.id });
    const { lo, hi, frame, span, turn } = roof;
    if (spec.id.startsWith('farm')) {
      const boards = g.parts.get('e07Boards').pos;
      let checked = 0;
      for (let i = 0; i < boards.length; i += 3) {
        const x = boards[i] - spec.x, y = boards[i + 1], z = boards[i + 2] - spec.z;
        if (y < 6 || x * frame.n[0] + z * frame.n[1] < spec.d / 2 + .1) continue;
        const u = x * frame.t[0] + z * frame.t[1];
        assert.ok(y < roof.ridge - Math.abs(u) * roof.pitch - .14, spec.id + ' balcony above deck');
        checked++;
      }
      assert.ok(checked > 0);
    }
    const actual = g.build(spec.id);
    const snow = addAlpineRoof(actual, roof);
    const deck = actual.getObjectByName(spec.id + ':e07Shingle');
    actual.updateMatrixWorld(true);
    // Compare in world coordinates against the original shingle planes.
    // The barn is rotated 90 degrees and the last farm faces the other way.
    for (const side of [-1, 1]) for (let i = 1; i <= 11; i++) {
      const u = lo + (hi - lo) * i / 12;
      const position = v => {
        const [x, z] = turn ? frame.at(-v, u) : frame.at(u, v);
        ray.set(new THREE.Vector3(x, 30, z), down);
      };
      position(side * (span - .04));
      const base = ray.intersectObject(deck, false)[0]?.point.y;
      const top = ray.intersectObject(snow, false)[0]?.point.y;
      assert.ok(top > base + .07 && top < base + .98, spec.id + ' eave ' + i);
      position(side * (span + .018));
      assert.ok(ray.intersectObject(snow, false).length, spec.id + ' lip ' + i);
    }
  }
});


test('snow roofs / the E07 hotel thaw clears some south shingles without penetrating the ceiling', () => {
  const { x, z, w, d } = whiteOut.structures.find(b => b.id === 'hotel');
  const span = d / 2 + 1.4, pitch = 3.5 / span, ridge = 13.2;
  const root = new THREE.Group();
  for (const _ of buildHotelG(root)) { /* finish sliced build */ }
  root.updateMatrixWorld(true);
  const logs = root.getObjectByName('e07:hotel:e07Logs');
  const eye = new THREE.Vector3();
  for (const side of [-1, 1]) {
    for (let t = -4; t <= 4; t++) {
      // Face the loft from outside. Both ends and the shoulders over the
      // long walls should be solid all the way up to the soffit.
      const dz = t * d / 9;
      eye.set(x + side * 16, ridge - pitch * Math.abs(dz) - .25, z + dz);
      const front = new THREE.Raycaster(eye, new THREE.Vector3(-side, 0, 0), 0, 6);
      assert.ok(front.intersectObject(logs, false).length, 'open gable');
      eye.set(x + t * w / 9, ridge - pitch * d / 2 - .25, z + side * 9);
      const wall = new THREE.Raycaster(eye, new THREE.Vector3(0, 0, -side), 0, 4);
      assert.ok(wall.intersectObject(logs, false).length, 'open collar');
    }
  }
  const { geometry } = root.getObjectByName('roof-drift:e07:hotel');
  const p = geometry.attributes.position;
  let melted = 0, deep = 0;
  for (let i = 0; i < geometry.userData.iceStart; i++) {
    const v = p.getZ(i);
    const thickness = p.getY(i) - (ridge - Math.abs(v) * pitch);
    assert.ok(thickness > -.18, 'below the underside of the hotel roof');
    if (Math.abs(p.getX(i)) > w / 2 || Math.abs(v) > span - .4) continue;
    if (v < 0 && thickness > .44) deep++;
    if (v > 0 && thickness < 0) melted++;
  }
  assert.ok(melted > 20 && deep > 20);
});

test('snow roofs / a loaded door hood has a rolled return past the timber', () => {
  const g = new Geo('e07:porch');
  snowBlanket(g, [-.9, 2, .9], [.9, 2, .9], [.9, 2.35, .05], [-.9, 2.35, .05],
    { seed: 'e07:farm2:hood', th: .16, lip: .08, droop: .12, verge: .06, icicles: 2 });
  const { pos } = g.parts.get('e07RoofSnow');
  assert.ok(pos.some((z, i) => i % 3 === 2 && z > .92 && pos[i - 1] < 2));
});
