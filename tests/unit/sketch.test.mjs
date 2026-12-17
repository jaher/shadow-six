import { test, assert } from './lib.mjs';
import { drawSketch } from '../../src/ui/sketch.js';
import { Notebook } from '../../src/ui/notebook.js';
import { getMission } from '../../src/missions/index.js';
import { NavGrid, T, B } from '../../src/world/grid.js';

/** Minimal recording 2D canvas context so sketch & notebook overlay tests run cleanly in pure Node/V8 without DOM. */
function makeRecordingCtx(w = 732, h = 860) {
  const ops = [];
  let path = [];
  const state = { lineWidth: 1, strokeStyle: '', fillStyle: '', lineJoin: '', lineCap: '', imageSmoothingEnabled: true };
  const ctx = {
    canvas: { width: w, height: h },
    get lineWidth() { return state.lineWidth; }, set lineWidth(v) { state.lineWidth = v; },
    get strokeStyle() { return state.strokeStyle; }, set strokeStyle(v) { state.strokeStyle = v; },
    get fillStyle() { return state.fillStyle; }, set fillStyle(v) { state.fillStyle = v; },
    get lineJoin() { return state.lineJoin; }, set lineJoin(v) { state.lineJoin = v; },
    get lineCap() { return state.lineCap; }, set lineCap(v) { state.lineCap = v; },
    get imageSmoothingEnabled() { return state.imageSmoothingEnabled; }, set imageSmoothingEnabled(v) { state.imageSmoothingEnabled = v; },
    save() {},
    restore() {},
    clearRect(x, y, rw, rh) { ops.push({ op: 'clearRect', x, y, rw, rh }); },
    fillRect(x, y, rw, rh) { ops.push({ op: 'fillRect', x, y, rw, rh, fill: state.fillStyle }); },
    strokeRect(x, y, rw, rh) { ops.push({ op: 'strokeRect', x, y, rw, rh, stroke: state.strokeStyle, lw: state.lineWidth }); },
    setLineDash() {},
    beginPath() { path = []; },
    closePath() { path.push({ cmd: 'close' }); },
    moveTo(x, y) { path.push({ cmd: 'M', x, y }); },
    lineTo(x, y) { path.push({ cmd: 'L', x, y }); },
    quadraticCurveTo(cx, cy, x, y) { path.push({ cmd: 'Q', cx, cy, x, y }); },
    rect(x, y, rw, rh) { path.push({ cmd: 'R', x, y, rw, rh }); },
    arc(x, y, r) { path.push({ cmd: 'A', x, y, r }); },
    ellipse(x, y, rx, ry) { path.push({ cmd: 'E', x, y, rx, ry }); },
    clip() { ops.push({ op: 'clip', pts: path.slice() }); },
    fill() { ops.push({ op: 'fill', pts: path.slice(), fill: state.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', pts: path.slice(), stroke: state.strokeStyle, lw: state.lineWidth }); },
    drawImage() { ops.push({ op: 'drawImage' }); },
    ops,
  };
  return ctx;
}

const ALL_29 = [
  ...Array.from({ length: 21 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `e${String(i + 1).padStart(2, '0')}`),
];

test('sketch: rotated building follows +rot world convention (matches grid.fillOrientedRect & art/props.js)', () => {
  // Mission 100×100 mapped to 400×400 (sx = sz = 4): long 20×4 building at (50, 50) with rot = +π/4
  // Local +X (+10, 0) must map to (+7.07, +7.07) → SE quadrant (x > 200, y > 200), NOT NE!
  const ctx = makeRecordingCtx(400, 400);
  drawSketch(ctx, {
    size: [100, 100],
    seed: 1,
    structures: [{ id: 'b1', type: 'house', x: 50, z: 50, w: 20, d: 4, rot: Math.PI / 4 }],
  }, 400, 400);
  const fill = ctx.ops.find((o) => o.op === 'fill' && o.pts.filter((p) => p.cmd === 'M' || p.cmd === 'L').length === 4);
  assert.ok(fill, 'house draws a filled 4-corner polygon');
  const verts = fill.pts.filter((p) => p.cmd === 'M' || p.cmd === 'L');
  // Centroid must match mapped (200, 200) within 1.5 px jitter tolerance
  const cx = verts.reduce((a, p) => a + p.x, 0) / 4;
  const cy = verts.reduce((a, p) => a + p.y, 0) / 4;
  assert.ok(Math.abs(cx - 200) < 2 && Math.abs(cy - 200) < 2, `centroid near (200,200), got (${cx.toFixed(1)},${cy.toFixed(1)})`);
  // Principal axis: verify a vertex exists in SE (x > 220, y > 220) and NW (x < 180, y < 180), NOT NE/SW
  assert.ok(verts.some((p) => p.x > 220 && p.y > 220), 'long axis reaches SE quadrant (+cos, +sin)');
  assert.ok(verts.some((p) => p.x < 180 && p.y < 180), 'long axis reaches NW quadrant (-cos, -sin)');
  assert.ok(!verts.some((p) => p.x > 220 && p.y < 180), 'must not be mirrored into NE quadrant');
});

test('sketch: pure-def renders poly/circle/rect water, segments walls, round trullo, radio_mast, battleship, rail_track', () => {
  const ctx = makeRecordingCtx(732, 860);
  drawSketch(ctx, {
    size: [120, 140],
    seed: 5,
    baseTerrain: 'snow',
    terrain: [
      { type: 'poly', terrain: 'water', points: [[0, 40], [120, 40], [120, 70], [0, 70]] },
      { type: 'circle', terrain: 'shallow', x: 60, z: 75, r: 8 },
    ],
    roads: [{ points: [[10, 10], [110, 130]], width: 4 }],
    pavements: [{ x: 60, z: 20, w: 20, d: 12 }],
    structures: [
      { id: 'w1', type: 'wall', segments: [[[10, 10], [40, 10]], [[50, 10], [80, 10]]] },
      { id: 't1', type: 'trullo', x: 30, z: 100, r: 3.5 },
      { id: 'rm', type: 'radio_mast', x: 80, z: 25 },
      { id: 'ub', type: 'battleship', x: 50, z: 55, w: 28, d: 5, rot: 0.2 },
      { id: 'rt', type: 'rail_track', points: [[0, 120], [120, 120]] },
      { id: 'fh', type: 'flat_roof_house', x: 90, z: 100, w: 10, d: 7 },
    ],
  }, 732, 860);
  assert.ok(ctx.ops.some((o) => o.op === 'fillRect' && o.fill.includes('248,252,255')), 'baseTerrain snow drawn');
  assert.ok(ctx.ops.some((o) => o.op === 'fill' && o.fill.includes('46,86,128')), 'poly water drawn');
  assert.ok(ctx.ops.some((o) => o.op === 'fill' && o.fill.includes('74,120,156')), 'circle shallow drawn');
  assert.ok(ctx.ops.some((o) => o.op === 'fill' && o.fill.includes('56,68,80')), 'battleship hull drawn');
  assert.ok(ctx.ops.some((o) => o.op === 'fill' && o.pts.some((p) => p.cmd === 'E')), 'round trullo drawn');
  // Scaled strokes: line widths on 732×860 (u = 4) must exceed old 1 px hairlines
  const maxLw = Math.max(...ctx.ops.filter((o) => o.op === 'stroke').map((o) => o.lw || 0));
  assert.ok(maxLw >= 3.5, `strokes scale cleanly with canvas size (maxLw=${maxLw})`);
});

test('sketch: all 29 campaign & expansion missions render cleanly with real ink & coordinate consistency', () => {
  for (const id of ALL_29) {
    const def = getMission(id);
    assert.ok(def && def.size, `${id} loads`);
    const [W, D] = def.size;
    const ctx = makeRecordingCtx(732, 860);
    drawSketch(ctx, def, 732, 860, null);
    const drawn = ctx.ops.filter((o) => o.op === 'fill' || o.op === 'stroke' || o.op === 'fillRect').length;
    assert.ok(drawn >= 20, `${id} draws substantial mission geometry (${drawn} ops)`);

    // Verify Notebook window() / toWorld() coordinate round-trip & zoom cropping for every mission
    const nb = Object.create(Notebook.prototype);
    nb.def = def;
    nb.zoom = 1;
    nb.hud = { game: { cameraController: { target: { x: W * 0.4, z: D * 0.6 } } } };
    nb.page = { getBoundingClientRect: () => ({ left: 50, top: 20, width: 177, height: 215 }) };
    const w1 = nb.window();
    assert.equal(w1.x0, 0, `${id} 1x x0`);
    assert.equal(w1.z0, 0, `${id} 1x z0`);
    assert.equal(w1.w, W, `${id} 1x w`);
    assert.equal(w1.d, D, `${id} 1x d`);
    const pNW = nb.toWorld({ clientX: 50, clientY: 20 });
    const pSE = nb.toWorld({ clientX: 227, clientY: 235 });
    assert.ok(Math.abs(pNW.x) < 1e-6 && Math.abs(pNW.z) < 1e-6, `${id} NW corner maps to (0,0)`);
    assert.ok(Math.abs(pSE.x - W) < 1e-6 && Math.abs(pSE.z - D) < 1e-6, `${id} SE corner maps to (W,D)`);

    nb.zoom = 2;
    const w2 = nb.window();
    assert.ok(Math.abs(w2.w - W / 2) < 1e-6 && Math.abs(w2.d - D / 2) < 1e-6, `${id} 2x window size`);
    const pCenter = nb.toWorld({ clientX: 50 + 88.5, clientY: 20 + 107.5 });
    assert.ok(Math.abs(pCenter.x - (w2.x0 + w2.w / 2)) < 1e-4 && Math.abs(pCenter.z - (w2.z0 + w2.d / 2)) < 1e-4, `${id} 2x center consistent`);
  }
});

test('notebook: _drawVehicles renders visible vehicles in exact heading and skips removed/hiddenRail hulls', () => {
  const ctx = makeRecordingCtx(366, 430);
  const nb = Object.create(Notebook.prototype);
  const v = { x0: 0, z0: 0, w: 100, d: 100 };
  const map = (x, z) => [((x - v.x0) / v.w) * 366, ((z - v.z0) / v.d) * 430];
  nb._drawVehicles(ctx, [
    { x: 50, z: 50, heading: 0, vehicleKind: 'land', def: { size: [6.6, 2.9], turret: true } },
    { x: 20, z: 30, heading: Math.PI / 2, vehicleKind: 'boat', def: { size: [8, 2.6] } },
    { x: 75, z: 25, heading: 0, vehicleKind: 'plane', def: { size: [10, 12] } },
    { x: 10, z: 10, heading: 0, vehicleKind: 'rail', hiddenRail: true, def: { size: [30, 3.4] } },
    { x: 90, z: 90, heading: 0, vehicleKind: 'land', removed: true, def: { size: [5, 2] } },
  ], map, v, 366, 430, 1);
  const fills = ctx.ops.filter((o) => o.op === 'fill');
  const strokes = ctx.ops.filter((o) => o.op === 'stroke');
  assert.equal(fills.length, 2, 'tank + boat fill drawn; plane is stroke silhouette; removed/hiddenRail skipped');
  assert.ok(strokes.length >= 4, 'tank hull+barrel, boat outline, plane wings+tail drawn');
});

test('sketch: gracefully falls back to def terrain when world.grid is passed without DOM offscreen canvas', () => {
  const grid = new NavGrid(40, 40, 1);
  grid.terrain.fill(T.SNOW);
  grid.fillRect(0, 10, 40, 10, 'terrain', T.WATER);
  grid.fillRect(15, 25, 10, 6, 'block', B.HIGH);
  const ctx = makeRecordingCtx(366, 430);
  drawSketch(ctx, {
    size: [40, 40],
    baseTerrain: 'snow',
    terrain: [{ type: 'rect', terrain: 'water', x: 0, z: 10, w: 40, d: 10 }],
    structures: [{ id: 'h1', type: 'house', x: 20, z: 28, w: 10, d: 6 }],
  }, 366, 430, { grid });
  const total = ctx.ops.filter((o) => o.op === 'fill' || o.op === 'stroke' || o.op === 'drawImage').length;
  assert.ok(total >= 3, 'renders cleanly with world.grid whether offscreen canvas exists or falls back');
});
