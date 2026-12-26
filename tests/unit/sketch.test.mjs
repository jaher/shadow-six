import { test, assert } from './lib.mjs';
import { drawSketch } from '../../src/ui/sketch.js';
import { Notebook } from '../../src/ui/notebook.js';
import { drawSurvey, pageSize, gridRef, gridInterval, plot, readPlot, survey } from '../../src/ui/survey.js';
import { MISSIONS } from '../../src/missions/index.js';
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

test('sketch: all registered maps render cleanly with real ink & coordinate consistency', () => {
  for (const def of MISSIONS) {
    const id = def.id;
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
    assert.equal(nb.toWorld({ clientX: 50, clientY: 20 }), null, `${id} NW page margin`);
    assert.equal(nb.toWorld({ clientX: 227, clientY: 235 }), null, `${id} SE page margin`);
    const pNW = nb.toWorld({ clientX: 50 + w1.left, clientY: 20 + w1.top });
    const pSE = nb.toWorld({ clientX: 227 - w1.left, clientY: 235 - w1.top });
    assert.ok(Math.abs(pNW.x) < 1e-6 && Math.abs(pNW.z) < 1e-6, `${id} NW corner maps to (0,0)`);
    assert.ok(Math.abs(pSE.x - W) < 1e-6 && Math.abs(pSE.z - D) < 1e-6, `${id} SE corner maps to (W,D)`);

    nb.zoom = 2;
    const w2 = nb.window();
    assert.equal(w2.scale, 2 * w1.scale, `${id} 2x scale`);
    assert.ok(Math.abs(Math.max(W / w2.w, D / w2.d) - 2) < 1e-6, `${id} 2x on tight axis`);
    assert.ok(w2.w <= W && w2.d <= D, `${id} spare paper never extends beyond boundary`);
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

test('survey: same square metres for plot, live marks and picking across viewport and camera limits', () => {
  for (const { size, id } of MISSIONS) {
    const [W, D] = size;
    for (const [width, height] of [[262.5, 322.5], [129.0625, 161.03125], [88.25, 113], [340, 404]]) {
      for (const target of [{ x: 0, z: 0 }, { x: W, z: D }, { x: W / 3, z: D / 2 }]) {
        const base = survey(size, 1, target, { width, height });
        for (const zoom of [1, 1.5, 2.25, 4]) {
          const v = survey(size, zoom, target, { width, height });
          const [west, north] = plot(v, v.x0, v.z0);
          const [east, south] = plot(v, v.x0 + v.w, v.z0 + v.d);
          assert.ok(west > 0 && east < width && north > 0 && south < height, id);
          assert.ok(Math.abs((east - west) / v.w - (south - north) / v.d) < 1e-10, id);
          assert.equal(v.scale, base.scale * zoom, id);
          assert.equal(readPlot(v, west - 1, north), null);
          assert.equal(readPlot(v, east, south + 1), null);
          for (const k of [0, 0.17, 0.5, 1]) {
            const x = v.x0 + k * v.w, z = v.z0 + (1 - k) * v.d;
            const [px, py] = plot(v, x, z);
            const p = readPlot(v, px, py);
            assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, id);
          }
        }
      }
    }
  }
});

test('survey: Paris grid is anchored at the NW mission corner and includes partial boundary cells', () => {
  const size = [440, 240];
  assert.equal(gridInterval(size), 50);
  assert.equal(gridRef(size, 0, 0), 'A1');
  assert.equal(gridRef(size, 49.99, 50), 'A2');
  assert.equal(gridRef(size, 50, 50), 'B2');
  assert.equal(gridRef(size, 105.51, 173.19), 'C4');
  assert.equal(gridRef(size, 440, 240), 'I5');
  assert.equal(gridRef([200, 110], 200, 110), 'H5');
});

test('survey: only geographic marks on the open sheet, including landscape and small touch layouts', () => {
  for (const { id, size } of MISSIONS) {
    for (const limit of [156, 208, 360]) {
      const [width, height] = pageSize(size, [183, 215], limit);
      assert.ok(width <= Math.max(183, limit) && height <= 215, id);
      const v = survey(size, 1, null, { width: width - 8, height });
      const ctx = makeRecordingCtx(width, height), labels = [];
      ctx.fillText = (text, x, y) => {
        assert.ok(x >= 0 && x < width && y >= 0 && y < height, id);
        labels.push(text);
      };
      drawSurvey(ctx, v, size);
      assert.ok(labels.includes('N') && labels.includes('A') && labels.includes('1'), id);
      assert.ok(labels.some(s => /^[0-9]+m$/.test(s)), id);
      for (const s of labels) assert.match(s, /^(?:[A-Z]|[1-9]|[0-9]+m)$/, id);
      const portrait = survey(size, 1, null, { width: 175, height: 215 });
      assert.ok(v.scale >= portrait.scale - 1e-9, `${id} fits at least as much ink as the portrait book`);
    }
  }
});
