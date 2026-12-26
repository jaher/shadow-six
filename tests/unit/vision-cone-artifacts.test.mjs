/**
 * Vision-cone visual-artifact regression tests (2026-12-16 all-29-mission cone audit):
 *  1. Cross-elevation isolation: lifted-plateau low surfaces (e.g. M05 y=16, M21 y=13, E07 y=30) must never leak
 *     onto e=0 cells or double-add onto plateau vertices (no 5–60 m vertical spikes).
 *  2. No walkers' FOOT_OFFS boot-stepping lift on cones: coneGroundY stays flat beside crates/barrels/bollards/walls.
 *  3. Discrete bridge/pier/deck transitions: groundSampler never smears deck height across bridge edges, and
 *     2D riser2D cleanly omits vertical curtains down bridge/pier/cliff/balcony sides (no steep triangles).
 *  4. Concave balcony/cliff corners: quads whose corners sit on a raised terrace while their centre overhangs
 *     empty air over e=0 are split by riser2D instead of bridging over the drop.
 *  5. Water surface clamping: cones over water (and off-map coastal apron via pastEdge) clamp to WATER_LEVEL
 *     instead of plunging down underwater seabeds.
 *  6. Smooth stair/ramp draping: VisionCone uses grid.surfaceY so sloped ramps/stairs stay continuous without holes.
 *  7. Negative road raise: visual layering raises (e.g. M15 -0.028) never pull groundY below terrain baseY.
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { World } from '../../src/world/world.js';
import { B, T } from '../../src/world/grid.js';
import { makeVision } from '../../src/entities/enemy.js';
import { canSee } from '../../src/ai/perception.js';
import { VisionCone, groundSampler } from '../../src/render/vision-cone.js';
import { buildMap } from '../../src/world/map-builder.js';
import { WATER_LEVEL } from '../../src/art/water.js';

const guard = (w, extra = {}) => ({
  kind: 'enemy', id: 1, x: 10, z: 10, y: 0, heading: 0, alive: true, world: w,
  vision: makeVision('soldier'), sweepActive: false, ...extra,
});

function coneMeshStats(vc) {
  const pos = vc.geo.attributes.position.array;
  const n = vc.geo.drawRange.count;
  let maxDy = 0, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i + 8 < n * 3; i += 9) {
    const y0 = pos[i + 1], y1 = pos[i + 4], y2 = pos[i + 7];
    const dy = Math.max(y0, y1, y2) - Math.min(y0, y1, y2);
    if (dy > maxDy) maxDy = dy;
    const mn = Math.min(y0, y1, y2), mx = Math.max(y0, y1, y2);
    if (mn < minY) minY = mn;
    if (mx > maxY) maxY = mx;
  }
  return { tris: Math.floor(n / 3), maxDy, minY, maxY };
}

test('vision cone: 2D riser2D omits vertical bridge/pier curtains without smearing deck height', () => {
  const w = new World({ size: [60, 60] });
  // Bridge strip across z = 18..22 at height 3.8 m with grid.elev = 0 (like M15 Seine bridge / M18 bridge)
  w.grid.fillRect(15, 18, 20, 4, 'bridge', 1);
  w.coneGroundY = (x, z) => (w.grid.bridge[w.grid.idx(Math.floor(x / 0.5), Math.floor(z / 0.5))] ? 3.8 : 0);
  w.groundY = w.coneGroundY;
  const e = guard(w, { x: 25, z: 12, heading: Math.PI / 2 }); // looking south across the bridge
  const vc = new VisionCone(e, w);
  vc.update(e);
  const st = coneMeshStats(vc);
  assert.ok(st.tris > 50, `emits draped triangles (${st.tris})`);
  assert.ok(st.maxDy <= 0.56, `no vertical curtain triangles across 3.8 m bridge edge (maxDy=${st.maxDy.toFixed(3)})`);
  assert.ok(st.maxY <= 3.95, `no double-height spikes (maxY=${st.maxY.toFixed(3)})`);
  // Groundsampler must stay sharp right off the bridge edge (zero bilinear bleed)
  const gs = groundSampler(w);
  assert.equal(gs(25, 17.75), 0, 'off-bridge ground stays at 0 (no bilinear ramp from 3.8 m deck)');
  assert.equal(gs(25, 18.25), 3.8, 'on-bridge deck stays at 3.8 (no bilinear sag at edge)');
  vc.dispose();
});

test('vision cone: low pier/deck step (0.4 m) splits cleanly at bridge edge with zero ramp', () => {
  const w = new World({ size: [50, 50] });
  w.grid.fillRect(15, 15, 8, 8, 'bridge', 1);
  w.coneGroundY = (x, z) => (w.grid.bridge[w.grid.idx(Math.floor(x / 0.5), Math.floor(z / 0.5))] ? 0.4 : 0);
  const e = guard(w, { x: 10, z: 19, heading: 0 });
  const vc = new VisionCone(e, w);
  vc.update(e);
  const st = coneMeshStats(vc);
  assert.ok(st.maxDy <= 0.26, `0.4 m deck edge splits cleanly below BRIDGE_STEP (maxDy=${st.maxDy.toFixed(3)})`);
  vc.dispose();
});

test('vision cone: concave balcony/cliff corner splits cleanly with no overhanging air triangles', () => {
  const w = new World({ size: [60, 60] });
  // L-shaped raised terrace at elev = 8 surrounding an e=0 street recess at x=20..30, z=20..30
  w.grid.fillRect(10, 10, 25, 25, 'elev', 8);
  w.grid.fillRect(20, 20, 15, 15, 'elev', 0);
  const e = guard(w, { x: 15, z: 15, y: 8, heading: Math.PI / 4, vision: makeVision('soldier', { elevated: true, overlooks: true }) });
  const vc = new VisionCone(e, w);
  vc.update(e);
  const st = coneMeshStats(vc);
  assert.ok(st.maxDy <= 0.56, `no vertical cliff curtains across 8 m drop (maxDy=${st.maxDy.toFixed(3)})`);
  // Check no triangle sits at y≈8 whose centroid is over e=0 (well inside the street recess)
  const pos = vc.geo.attributes.position.array;
  const n = vc.geo.drawRange.count;
  let overhang = 0;
  for (let i = 0; i + 8 < n * 3; i += 9) {
    const cx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3;
    const cy = (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3;
    const cz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
    if (cx > 20.5 && cz > 20.5 && cy - w.grid.elevAt(cx, cz) > 1.0) overhang++;
  }
  assert.equal(overhang, 0, 'zero balcony triangles overhanging empty air above e=0 recess');
  vc.dispose();
});

test('vision cone: prefers coneGroundY over walkers groundY (no boot-ring lift onto crates/barrels)', () => {
  const w = new World({ size: [50, 50] });
  // Simulate groundY with a 0.6 m boot-stepping ring around (20, 10), while coneGroundY stays 0
  w.groundY = (x, z) => (Math.hypot(x - 20, z - 10) < 1.2 ? 0.6 : 0);
  w.coneGroundY = () => 0;
  const e = guard(w, { x: 12, z: 10, heading: 0 });
  const vc = new VisionCone(e, w);
  vc.update(e);
  const st = coneMeshStats(vc);
  assert.ok(st.maxY <= 0.08, `cone stays flat on ground instead of climbing 0.6 m crate ring (maxY=${st.maxY.toFixed(3)})`);
  vc.dispose();
});

test('vision cone: drapes smoothly over sloped ramps via grid.surfaceY without holes', () => {
  const w = new World({ size: [60, 40] });
  // Ramp rising from x=16 (y=0) to x=24 (y=4) along z=18..22
  for (let i = 32; i < 48; i++) {
    const t = (i - 32 + 0.5) / 16;
    for (let j = 36; j < 44; j++) w.grid.elev[w.grid.idx(i, j)] = t * 4;
  }
  w.grid.addRamp({ ax: 24, az: 20, bx: 16, bz: 20, w: 4, ya: 4, yb: 0 });
  const e = guard(w, { x: 10, z: 20, heading: 0 });
  const vc = new VisionCone(e, w);
  vc.update(e);
  const st = coneMeshStats(vc);
  assert.ok(st.maxDy <= 0.56, `smooth ramp triangles stay below RISER_STEP (maxDy=${st.maxDy.toFixed(3)})`);
  // Midpoint of ramp must be drawn (no riser hole) and match perception.canSee
  assert.equal(vc.drawnAt(20, 20), 'near', 'ramp midpoint is covered by cone mesh (no riser gap)');
  const seen = canSee(e, { x: 20, z: 20, y: 2, isLow: false, isVisibleToEnemies: true, kind: 'commando', alive: true }, w);
  assert.equal(seen, 'near', 'matches perception.canSee');
  vc.dispose();
});

test('map-builder: lifted plateau low surfaces never leak onto e=0 cells, and water clamps to WATER_LEVEL', () => {
  const mission = {
    id: 'test-cone-elev',
    size: [50, 50],
    theater: 'snow',
    water: [{ points: [[0, 35], [50, 35], [50, 50], [0, 50]] }],
    structures: [
      // Raised plateau at y=16 over x=20..36, z=10..26, with a lifted box inside it
      { id: 'plat', type: 'cliff', points: [[20, 10], [36, 10], [36, 26], [20, 26]], h: 16, block: 2,
        walkways: [{ points: [[21, 18], [35, 18]], width: 14, y: 16 }] },
      { id: 'hut', type: 'hut', x: 28, z: 18, w: 4, d: 4, h: 3.5 },
    ],
  };
  const w = new World(mission);
  const scene = new THREE.Scene();
  const h = buildMap(w, mission, { scene, meshes: true, realTerrain: false });
  // Lift hut onto the y=16 plateau and restamp visuals (exact M05 / M21 / E07 path)
  const hut = w.structures.get('hut');
  if (hut?.object3d) {
    hut.object3d.position.y = 16;
    // Add a low step mesh at local y=0.4 (world y=16.4) so lowSurfacesG records extraSurf at 16.4
    const step = new THREE.Mesh(new THREE.BoxGeometry(5, 0.4, 5), new THREE.MeshBasicMaterial());
    step.position.y = 0.2;
    hut.object3d.add(step);
    hut.object3d.updateMatrixWorld(true);
    const it = h.restampStandingG(new Set([hut.owner]));
    while (!it.next().done) { /* drain generator */ }
  }
  // Right inside/beside hut where elev===0 (block===2 cutout), lyingY / coneGroundY MUST NOT return ~16.4!
  for (const [x, z] of [[28, 18], [26, 18], [25.5, 18], [19.5, 18]]) {
    const e = w.grid.elevAt(x, z);
    const ly = w.lyingY ? w.lyingY(x, z) : 0;
    const cg = w.coneGroundY ? w.coneGroundY(x, z) : 0;
    assert.ok(ly <= 1.0, `lyingY(${x},${z}) at elev=${e} has no cross-elevation spike (${ly})`);
    assert.ok(cg <= 1.0, `coneGroundY(${x},${z}) at elev=${e} has no cross-elevation spike (${cg})`);
  }
  // Over water and past the southern water edge (pastEdge), coneGroundY must never plunge below WATER_LEVEL
  assert.ok(w.coneGroundY(25, 42) >= WATER_LEVEL - 1e-6, `in-bounds water clamped >= WATER_LEVEL (${w.coneGroundY(25, 42)})`);
  assert.ok(w.coneGroundY(25, 55) >= WATER_LEVEL - 1e-6, `off-map coastal apron clamped >= WATER_LEVEL (${w.coneGroundY(25, 55)})`);
  h.dispose();
});

test('vision cone: differently clipped wedges agree on the entire shared kerb edge', () => {
  const w = new World({ size: [30, 30] });
  w.coneGroundY = (x) => x >= 12.5 ? 0.162 : 0;
  const vc = new VisionCone(guard(w), w);
  // Two neighbouring sight spans clipped by different obstacles. The ray
  // between them is 5.2 m long, with a raised pavement part way along.
  const fan = {
    cone: { x: 10, z: 10 }, angles: [-0.1, 0, 0.1],
    spans: [4.1, 5.2, 7.7].map(r1 => [{ k: 0, r0: 0, r1 }]),
  };
  const o = { a: new Float32Array(512), l: new Float32Array(192), n: 0 };
  function edge(wedges) {
    const start = o.n;
    wedges.next();
    const points = new Map();
    for (let i = start; i < o.n; i += 3) {
      if (o.a[i + 2] === 10) points.set(o.a[i], o.a[i + 1]);
    }
    return [...points];
  }
  for (const pitch of [1, 2]) {
    const iter = vc._meshSteps(fan, w, w.grid, o, pitch);
    const left = edge(iter), right = edge(iter);
    assert.ok(left.length >= 4 && left.at(-1)[1] > left[0][1] + 0.15);
    assert.deepEqual(left, right);
  }
  vc.dispose();
});

test('vision cone: spans collapsed to one float at an elevated post cover no ground', () => {
  const w = new World({ size: [130, 50] });
  const vc = new VisionCone(guard(w, { x: 104, z: 24, heading: 0 }), w);
  vc.update();
  // At E01 ct1, the standing and crawling cuts are less than a micrometre
  // apart. All three positions can collapse at world coordinates above 100.
  const o = vc._b;
  o.n = 9;
  o.a.set([104, 0, 24, 104 + 1e-7, 0, 24, 104, 0, 24 + 1e-7]);
  assert.equal(vc.drawnAt(108, 24), null);
  assert.equal(vc.drawnAt(104, 24), null);
  vc.dispose();
});

test('vision cone: night grading preserves the two ranges and their relative brightness', () => {
  const w = new World({ size: [40, 40], mission: { lighting: { lut: 'night' } } });
  const vc = new VisionCone(guard(w), w);
  vc.update();
  const night = vc.drawnWindow();
  const a = vc.nearMesh.material, b = vc.farMesh.material;
  const near = a.color.clone(), far = b.color.clone(), alpha = a.opacity;
  w.mission.lighting.lut = 'norway';
  vc.update();
  assert.ok(near.g > far.g && far.g > 0 && near.g < a.color.g);
  assert.ok(Math.abs(near.g / far.g - a.color.g / b.color.g) < 1e-6);
  assert.equal(alpha, a.opacity);
  assert.deepEqual(night, vc.drawnWindow());
  vc.dispose();
});
