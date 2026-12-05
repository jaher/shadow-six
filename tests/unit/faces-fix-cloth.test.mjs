/**
 * Faces audit, stage 2 (user 2026-12-04: "check there are no missing surfaces or we see triangles from the back and see
 * through objects"; tools/art/faces.mjs) — the cloth / ruin / wire / trunk causes:
 *  - art/two-sided.js: a two-sided material keeps its shadow side (the shadow map draws it as before), patches the
 *    shadow lookup of back faces, survives a clone, leaves double-sided materials alone; the building fixups make the
 *    kit cloth two-sided (not the bunkers' netting, not other materials) and a bombed shell's whole model;
 *  - ruin-kit drifts face up (they were face down: culled from above);
 *  - the wire / rope tubes (wireGeometry) are wound outward;
 *  - tree tubes capped at their open top ends (TRUNK_CAP and up): the caps face along the tube, come last in the
 *    index, and gameplay measures the bark without them; the tree itself (every other triangle) is unchanged;
 *  - e03 cloth: every back face is its front triangle reversed (the same diagonal: nothing stands proud of the face).
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { twoSided, CLOTH_MATERIAL, BACK_AO, twoSidedAo } from '../../src/art/two-sided.js';
import { antiTile } from '../../src/art/anti-tiling.js';
import { fixClothSides } from '../../src/art/building-fixups.js';
import { shellTwoSided } from '../../src/art/ruin-dress.js';
import { mudRuin } from '../../src/art/ruin-walls.js';
import { RuinKit } from '../../src/art/ruin-kit.js';
import { wireGeometry } from '../../src/art/furniture/street-props.js';
import { GeoAcc, generateTree, TREE_QUALITY, useThree } from '../../src/art/terrain/treegen.js';
import { TRUNK_CAP } from '../../src/art/terrain/vegetation.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { Geo } from '../../src/art/castle-kit.js';
import { addRidgeTent } from '../../src/art/e03-kit.js';

useThree(THREE);

test('two-sided: back faces drawn, the shadow side kept, the back faces\' shadow lookup patched, clones too', () => {
  const m = new THREE.MeshStandardMaterial({ name: 'kit:canvas~ffffff' });
  twoSided(m);
  assert.equal(m.side, THREE.DoubleSide);
  assert.equal(m.shadowSide, THREE.BackSide, 'the shadow map draws it as it drew the front-sided material');
  const sh = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  m.onBeforeCompile(sh, null);
  assert.ok(/vTwoSidedNB\[ i \] = directionalShadowMatrix/.test(sh.vertexShader), 'vertex: the normal offset in shadow space');
  assert.ok(sh.fragmentShader.includes('gl_FrontFacing ? vDirectionalShadowCoord[ i ] : vDirectionalShadowCoord[ i ] - 2.0 * vTwoSidedNB[ i ]'), 'fragment: mirrored on back faces');
  assert.ok(!sh.fragmentShader.includes('#include <lights_fragment_begin>'));
  assert.ok(/vTwoSidedDz = \( tsBack\.z/.test(sh.vertexShader), 'vertex: the window depth BACK_DEPTH further');
  assert.ok(sh.fragmentShader.includes('gl_FragDepth = clamp( gl_FragCoord.z + ( gl_FrontFacing ? 0.0 : vTwoSidedDz ), 0.0, 1.0 );'), 'fragment: a back face loses every depth tie');
  assert.ok(sh.fragmentShader.includes('float ambientOcclusion = ! gl_FrontFacing ? uBackAo : '), 'back faces: the neutral AO, not the baked aoMap (the include expanded)');
  assert.equal(sh.uniforms.uBackAo, twoSidedAo(BACK_AO.cloth)); assert.equal(sh.uniforms.uBackAo.value, BACK_AO.cloth);
  assert.ok(m.customProgramCacheKey().endsWith('|twoSided3'));
  // with the anti-tiling hook first (its own inlined aoMap code, the include commented): the same line patched once
  const at = new THREE.MeshStandardMaterial({ name: 'kit:canvas' });
  at.map = new THREE.Texture(); at.map.name = 'canvas_diff';
  antiTile(at, { lib: 'canvas' }); twoSided(at);
  const sh3 = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  at.onBeforeCompile(sh3, { capabilities: {} });
  assert.equal(sh3.fragmentShader.split('float ambientOcclusion = ').length, 2, 'one AO line');
  assert.ok(sh3.fragmentShader.includes('float ambientOcclusion = ! gl_FrontFacing ? uBackAo : '));
  const before = m.onBeforeCompile;
  twoSided(m);
  assert.equal(m.onBeforeCompile, before, 'idempotent');
  const c = m.clone();
  assert.equal(c.side, THREE.DoubleSide); assert.equal(c.shadowSide, THREE.BackSide);
  const sh2 = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  c.onBeforeCompile(sh2, null);
  assert.ok(sh2.fragmentShader.includes('vTwoSidedNB'), 'a clone is patched too');
  const ds = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  twoSided(ds);
  assert.equal(ds.shadowSide, null, 'an already double-sided material is left alone');
});

test('two-sided: the building fixups make the kit cloth two-sided (not the netting, not the rest) and a bombed shell whole', () => {
  for (const n of ['kit:tent_canvas~f2ede5', 'kit:canvas~9e1e19', 'kit:hessian~5b5b4c', 'kit:burlap_bag~ffffd8', 'kit:canvas']) assert.ok(CLOTH_MATERIAL.test(n), n);
  for (const n of ['kit:canvasite', 'kit:bitumen_felt', 'kit:brick_red', 'kit:camo_netting', 'kit:snow', 'kit:wood_paint~637763']) assert.ok(!CLOTH_MATERIAL.test(n), n);
  const mk = (name, o = {}) => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ name, ...o }));
  const root = new THREE.Group();
  const cloth = mk('kit:tent_canvas~f2ede5'), wall = mk('kit:brick_red'), net = mk('kit:hessian~ffe5b2#net', { side: THREE.DoubleSide, alphaTest: 0.42 }), glass = mk('kit:glass', { transparent: true });
  root.add(cloth, wall, net, glass);
  assert.equal(fixClothSides(root), 1);
  assert.equal(cloth.material.side, THREE.DoubleSide);
  assert.equal(wall.material.side, THREE.FrontSide);
  assert.equal(net.material.shadowSide, null, 'the netting keeps its own (double-sided, cut-out) shadow');
  assert.equal(shellTwoSided(root, 'tent_command'), 0, 'not a shell');
  assert.equal(shellTwoSided(root, 'house_bombed_b'), 1, 'the shell\'s opaque single-sided materials');
  assert.equal(wall.material.side, THREE.DoubleSide);
  assert.equal(glass.material.side, THREE.FrontSide, 'transparent: as it was');
  const r2 = new THREE.Group(), pane = mk('kit:glass_dirty'), card = mk('kit:interior_dark'), plaster = mk('kit:plaster_rough~f2ede0');
  r2.add(pane, card, plaster);
  assert.equal(shellTwoSided(r2, 'house_bombed_a'), 1, 'glass panes and interior cards stay front-sided (black from behind)');
  assert.equal(pane.material.side, THREE.FrontSide); assert.equal(card.material.side, THREE.FrontSide); assert.equal(plaster.material.side, THREE.DoubleSide);
  assert.equal(plaster.material.userData.twoSidedAo, BACK_AO.shell, 'a shell\'s back faces take the shell AO');
  assert.equal(cloth.material.userData.twoSidedAo, BACK_AO.cloth);
});

test('ruin kit: no face-down ground skin (the desert drifts, wound face down and never seen, are not drawn), the ruin otherwise the same', () => {
  const pts = [[0, 0], [8, 0], [8, 5], [0, 5]];
  const desert = mudRuin(pts, { h: 2.2, width: 0.8, id: 'a', theater: 'desert' });
  let low = 0, down = 0, sand = 0;
  desert.traverse((o) => {
    if (!o.isMesh) return;
    if (/:sand$/.test(o.name)) sand++;
    if (!/skin|sand/.test(o.name)) return;
    const p = o.geometry.attributes.position.array, n = o.geometry.attributes.normal.array;
    for (let i = 0; i < p.length; i += 9) {
      if ((p[i + 1] + p[i + 4] + p[i + 7]) / 3 > 0.6 || Math.abs(n[i + 1]) < 0.5) continue;
      low++; if (n[i + 1] < 0) down++;
    }
  });
  assert.ok(low > 20, `floor patches found (${low})`);
  assert.equal(down, 0, 'no ground-hugging skin triangle faces down');
  assert.equal(sand, 0, 'no drift mesh');
  // the drift still draws its numbers from the ruin's random stream: every later part of the ruin is what it was —
  // the decals (drawn after the drifts) are byte-identical to master's (3c79b8e86); the snow theatre's ruin (no drifts,
  // no closed units) is master's to the last vertex
  const hash = (g, rx) => { let h = 0; g.traverse((o) => { if (o.isMesh && rx.test(o.name)) for (const v of o.geometry.attributes.position.array) h = (h * 31 + Math.round(v * 1e4)) | 0; }); return h; };
  assert.equal(hash(desert, /decals/), 1367548091, 'the desert mud ruin\'s decals = master\'s');
  assert.equal(hash(mudRuin(pts, { h: 2.2, width: 0.8, id: 'a', theater: 'snow' }), /masonry/), -1728448226, 'the snow theatre\'s masonry = master\'s');
});

test('ruin kit: a steeply tilted loose unit is a closed box (its bottom turns to the camera); a level one keeps five faces', () => {
  const tris = (tilt, theater = 'desert') => {
    const k = new RuinKit({ kind: 'mud', theater, id: 'u' });
    k.unit(0, 0.1, 0, [0.34, 0.09, 0.17], 0.3, tilt, 0, [1, 1, 1]);
    return k.face.count / 3;
  };
  assert.equal(tris(0), 10); assert.equal(tris(0.2), 10);
  assert.equal(tris(0.5), 12, 'tilted past ~20°: the bottom too');
  assert.equal(tris(0.5, 'snow'), 10, 'snow theatres as before');
});

test('wires: the tube is wound outward (every triangle faces away from its span\'s axis); `inward` (snow theatres) as before', () => {
  for (const inward of [false, true]) {
  const g = wireGeometry([{ a: [0, 6, 0], b: [30, 6.5, 4] }, { a: [0, 7, 0], b: [0, 7, 25] }], { seg: 6, sides: 3, inward });
  const P = g.attributes.position, I = g.index.array, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const { ends, ring } = g.userData.spans;
  let bad = 0;
  for (let t = 0; t < I.length; t += 3) {
    A.fromBufferAttribute(P, I[t]); B.fromBufferAttribute(P, I[t + 1]); C.fromBufferAttribute(P, I[t + 2]);
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
    // the ring centre beside this triangle: the mean of its ring
    const r0 = Math.floor((I[t] - ends.find(([s, e]) => I[t] >= s && I[t] < e + ring)[0]) / ring), span = ends.find(([s, e]) => I[t] >= s && I[t] < e + ring);
    const c = new THREE.Vector3();
    for (let j = 0; j < ring; j++) c.add(new THREE.Vector3().fromBufferAttribute(P, span[0] + r0 * ring + j));
    c.divideScalar(ring);
    if ((n.dot(new THREE.Vector3().addVectors(A, B).add(C).divideScalar(3).sub(c)) <= 0) !== inward) bad++;
  }
  assert.equal(bad, 0, inward ? 'inward: every triangle faces the axis (the snow theatres\' wires as they were)' : 'outward');
  }
});

test('trees: tube tops capped from TRUNK_CAP, facing out, last in the index, not measured; the tree otherwise the same', () => {
  const grow = (capMin, sp = 'oak', seed = 977) => {
    const b = new GeoAcc(), l = new GeoAcc(), n = new GeoAcc();
    generateTree(sp, seed, { ...TREE_QUALITY.high, capMin }, b, l, { x: 5, y: 1, z: 9 }, n);
    return b;
  };
  for (const sp of ['oak', 'date_palm', 'plane', 'olive']) {
    const open = grow(0, sp), capped = grow(TRUNK_CAP, sp);
    assert.equal(open.caps.length, 0);
    assert.ok(capped.caps.length > 0, `${sp}: caps`);
    // every non-cap triangle and its vertices as before (caps add vertices after their tube's own)
    const a = open.toArrays(), c = capped.toArrays();
    assert.equal(a.capFrom, undefined);
    assert.equal(c.capFrom, a.idx.length, `${sp}: the open tree's triangles come first`);
    const remap = []; // open vertex k → capped vertex: the same positions in order, cap vertices skipped
    for (let k = 0, j = 0; k < open.count; k++, j++) {
      while (j < capped.count && (capped.p[j * 3] !== open.p[k * 3] || capped.p[j * 3 + 1] !== open.p[k * 3 + 1] || capped.p[j * 3 + 2] !== open.p[k * 3 + 2] || capped.n[j * 3] !== open.n[k * 3])) j++;
      remap.push(j);
    }
    for (let i = 0; i < a.idx.length; i++) if (remap[a.idx[i]] !== c.idx[i]) { assert.fail(`${sp}: triangle ${Math.floor(i / 3)} differs`); break; }
    // caps face along their tube (away from the trunk's inside): the normal of each cap triangle = its vertices' normal
    for (let t = c.capFrom; t < c.idx.length; t += 3) {
      const v = [0, 1, 2].map((q) => new THREE.Vector3().fromArray(capped.p, c.idx[t + q] * 3));
      const gn = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0]));
      if (gn.lengthSq() < 1e-14) continue;
      assert.ok(gn.normalize().dot(new THREE.Vector3().fromArray(capped.n, c.idx[t] * 3)) > 0.95, `${sp}: cap faces its normal`);
    }
    const g = GeoAcc.arraysToGeometry(c);
    const gg = gameplayGeometry(g);
    assert.notEqual(gg, g, 'a gameplay geometry is registered');
    assert.equal(gg.index.count, c.capFrom, 'gameplay measures the bark without its caps');
    assert.equal(gg.attributes.position, g.attributes.position);
    assert.equal(gameplayGeometry(GeoAcc.arraysToGeometry(a)).index.count, a.idx.length, 'no caps: the drawn geometry is measured');
  }
});

test('e03 cloth: every back face is its front triangle reversed (one diagonal: nothing stands proud of the face)', () => {
  const G = new Geo('t');
  addRidgeTent(G, { id: 'x', x: 0, z: 0, rot: 0.3, w: 9, d: 5, h: 4 });
  for (const mat of ['e03_canvasGrey']) {
    const P = G.parts.get(mat).pos, key = (i) => `${P[i].toFixed(4)},${P[i + 1].toFixed(4)},${P[i + 2].toFixed(4)}`;
    const tris = new Map();
    for (let i = 0; i < P.length; i += 9) {
      const k = [key(i), key(i + 3), key(i + 6)];
      tris.set(k.join('|'), (tris.get(k.join('|')) || 0) + 1);
    }
    let unpaired = 0, n = 0;
    for (let i = 0; i < P.length; i += 9) {
      const [a, b, c] = [key(i), key(i + 3), key(i + 6)];
      n++;
      // its reverse: the same three corners in the opposite turn (any rotation)
      if (![[a, c, b], [c, b, a], [b, a, c]].some((r) => tris.has(r.join('|')))) unpaired++;
    }
    // (single-sided parts in this material: the gables' roof triangles and the like are pairs too; drape patches are not)
    assert.ok(unpaired / n < 0.08, `${mat}: ${unpaired} of ${n} triangles without their reversed twin`);
  }
});
