/**
 * Hand-drawn ink & watercolor sketch of a mission for the notebook minimap (design-spec §6.4).
 * Renders authoritative terrain, coastlines, water, roads, elevation contours, and bridges/piers from
 * `world.grid` (with a full pure-`def` fallback for headless tests), layered with crisp architectural
 * silhouettes, roof ridges, cliffs, rails, walls, fences, barbed wire, ships, landmarks, and vegetation
 * from mission data. All coordinates map linearly `[0, W]×[0, D] → [0, w]×[0, h]` matching Notebook.window().
 * @module ui/sketch
 */

import { T, B } from '../world/grid.js';

const INK = 'rgba(32,26,18,0.90)';
const INK_SOFT = 'rgba(42,34,24,0.58)';
const FAINT = 'rgba(48,40,30,0.42)';
const ROOF_FILL = 'rgba(72,58,44,0.56)';
const FLAT_FILL = 'rgba(62,56,48,0.58)';
const BUNKER_FILL = 'rgba(50,52,50,0.72)';
const TENT_FILL = 'rgba(98,106,68,0.58)';
const RUIN_FILL = 'rgba(82,70,56,0.34)';
const DECK_FILL = 'rgba(178,148,106,0.86)';
const SHIP_FILL = 'rgba(56,68,80,0.80)';
const RAIL_FILL = 'rgba(54,52,50,0.78)';
const CLIFF_FILL = 'rgba(104,88,68,0.36)';
const TREE_FILL = 'rgba(66,98,52,0.34)';
const TREE_INK = 'rgba(40,64,32,0.56)';
const ROCK_FILL = 'rgba(96,86,72,0.42)';

const PITCHED_BUILDINGS = new Set([
  'house', 'barracks', 'hut', 'villa', 'church', 'chapel_small', 'station', 'cable_car_station',
  'watermill', 'masseria_house', 'masseria_stable', 'shed', 'tank_shed', 'garage',
]);
const FLAT_BUILDINGS = new Set([
  'flat_roof_house', 'hangar', 'warehouse', 'mine_building', 'control_shack', 'generator',
  'masseria_roof', 'mosque', 'garrison', 'jail', 'prison', 'prison_pen', 'conveyor',
  'drilling_rig', 'launch_pad',
]);
const BUNKERS = new Set(['bunker', 'casemate_gun']);
const TOWERS = new Set(['tower', 'watchtower', 'masseria_tower', 'trullo', 'cistern_tower', 'lighthouse', 'minaret']);
const RUINS = new Set(['ruins', 'trullo_ruin']);
const BRIDGES = new Set([
  'bridge', 'rail_bridge', 'truss_bridge', 'mobile_bridge', 'pier', 'quay_edge',
  'lock_gate', 'water_gate', 'timber_platform', 'dam', 'deck_underpass',
]);
const SHIPS = new Set(['battleship', 'uboat', 'uboat_tower']);
const TRAINS = new Set(['train_car', 'railway_gun']);
const RAILS = new Set(['rail_track', 'tram_track']);
const WALLS = new Set(['wall', 'castle_wall', 'sea_wall']);
const GATES = new Set(['gate', 'castle_gate', 'masseria_gate']);
const TREES = new Set(['tree', 'pine', 'palm', 'bush']);
const ROCKS = new Set(['rocks', 'rock']);
const LANDMARKS = new Set(['radio_mast', 'aa_gun', 'flak', 'searchlight', 'cable_car', 'v2_rocket']);
const TANKS = new Set(['fueltank', 'fuel_tank']);
const CLUTTER = new Set([
  'lamp', 'lamp_post', 'sign', 'telegraph_pole', 'milestone', 'bench', 'lifebuoy', 'snow_pole',
  'morris_column', 'floodlight', 'capstan', 'drying_rack', 'detonator', 'lever', 'fuel_valve',
]);
const SUBTLE_PROPS = new Set(['crates', 'barrels', 'well', 'crater']);

const DEFAULT_SIZE = {
  house: [8, 6], flat_roof_house: [8, 6], barracks: [10, 6], hut: [4.5, 4], bunker: [6, 5],
  watchtower: [3.2, 3.2], tower: [5, 5], tent: [5, 4], hangar: [14, 10], warehouse: [12, 8],
  ruins: [7, 5], pier: [12, 3], bridge: [12, 4], fueltank: [3.2, 3.2], fuel_tank: [3.2, 3.2],
  radio_mast: [2.6, 2.6], rocks: [3, 3], rock: [2.6, 2.6], tree: [3, 3], pine: [2.5, 2.5],
  palm: [2.6, 2.6], bush: [1.8, 1.8], well: [2, 2], crater: [3, 3], barrels: [1.4, 1.4],
  crates: [1.4, 1.4], sandbags: [3.5, 1.2], trullo: [6, 6], trullo_ruin: [5, 5],
  battleship: [28, 6], uboat: [26, 4.5], train_car: [10, 3], railway_gun: [18, 3.6], plane: [10, 12],
};

/** Small deterministic jitter so lines look hand drawn (scaled by u). */
function jit(seed) {
  let s = seed | 0 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647 - 0.5) * 0.65;
  };
}

const pt2 = (p) => (Array.isArray(p) ? p : [p.x, p.z]);
const pts2 = (list) => (list || []).map(pt2);

/** World-space oriented rectangle corners matching grid.fillOrientedRect & art/props.js (+rot: local +X → (cos, sin)). */
function rectCorners(cx, cz, rw, rd, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const hw = rw / 2, hd = rd / 2;
  return [
    [cx - hw * c + hd * s, cz - hw * s - hd * c],
    [cx + hw * c + hd * s, cz + hw * s - hd * c],
    [cx + hw * c - hd * s, cz + hw * s + hd * c],
    [cx - hw * c - hd * s, cz - hw * s + hd * c],
  ];
}

function worldPt(cx, cz, lx, lz, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [cx + lx * c - lz * s, cz + lx * s + lz * c];
}

function tracePoly(ctx, pts, map, j = null, jAmp = 0) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [px, py] = map(pts[i][0], pts[i][1]);
    const dx = j && jAmp ? j() * jAmp : 0;
    const dy = j && jAmp ? j() * jAmp : 0;
    ctx[i ? 'lineTo' : 'moveTo'](px + dx, py + dy);
  }
  ctx.closePath();
}

function strokePolyline(ctx, pts, map, j = null, jAmp = 0) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [px, py] = map(pts[i][0], pts[i][1]);
    const dx = j && jAmp ? j() * jAmp : 0;
    const dy = j && jAmp ? j() * jAmp : 0;
    ctx[i ? 'lineTo' : 'moveTo'](px + dx, py + dy);
  }
  ctx.stroke();
}

function doubleLine(ctx, pts, map, gapPx, j, jAmp) {
  if (!pts || pts.length < 2) return;
  for (const s of [-gapPx / 2, gapPx / 2]) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const a = map(...pts[Math.max(0, i - 1)]);
      const b = map(...pts[Math.min(pts.length - 1, i + 1)]);
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      const [px, py] = map(...pts[i]);
      const nx = (-dy / L) * s, ny = (dx / L) * s;
      ctx[i ? 'lineTo' : 'moveTo'](px + nx + j() * jAmp, py + ny + j() * jAmp);
    }
    ctx.stroke();
  }
}

function drawWire(ctx, pts, map, stepPx, u) {
  if (!pts || pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(0.8, 0.75 * u);
  const r = Math.max(1.4, 1.5 * u);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = map(...pts[i - 1]), [bx, by] = map(...pts[i]);
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / stepPx));
    for (let k = 0; k <= n; k++) {
      const cx = ax + ((bx - ax) * k) / n, cy = ay + ((by - ay) * k) / n;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawRailTrack(ctx, pts, map, u) {
  if (!pts || pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(42,36,30,0.88)';
  ctx.lineWidth = Math.max(0.9, 0.85 * u);
  const gap = Math.max(2.0, 2.2 * u);
  doubleLine(ctx, pts, map, gap, () => 0, 0);
  // Sleepers / cross-ties
  const step = Math.max(2.8, 3.0 * u);
  const tie = gap * 0.95;
  ctx.lineWidth = Math.max(0.7, 0.65 * u);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = map(...pts[i - 1]), [bx, by] = map(...pts[i]);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    if (L < 0.5) continue;
    const nx = (-dy / L) * tie, ny = (dx / L) * tie;
    const n = Math.max(1, Math.floor(L / step));
    for (let k = 0; k <= n; k++) {
      const t = (k + 0.5) / (n + 0.5);
      if (t > 1) break;
      const cx = ax + dx * t, cy = ay + dy * t;
      ctx.beginPath();
      ctx.moveTo(cx - nx, cy - ny);
      ctx.lineTo(cx + nx, cy + ny);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function makeOffscreen(ctx, cw, ch) {
  if (typeof OffscreenCanvas !== 'undefined') {
    try { return new OffscreenCanvas(cw, ch); } catch { /* fallback below */ }
  }
  const doc = ctx?.canvas?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (doc?.createElement) {
    const c = doc.createElement('canvas');
    c.width = cw;
    c.height = ch;
    return c;
  }
  return null;
}

/** Alpha-blend (sr,sg,sb,sa) over existing RGBA at data[o..o+3] (0..255). */
function blendPx(data, o, sr, sg, sb, sa) {
  const a1 = sa / 255;
  const a0 = data[o + 3] / 255;
  const ao = a1 + a0 * (1 - a1);
  if (ao <= 0) return;
  data[o] = Math.round((sr * a1 + data[o] * a0 * (1 - a1)) / ao);
  data[o + 1] = Math.round((sg * a1 + data[o + 1] * a0 * (1 - a1)) / ao);
  data[o + 2] = Math.round((sb * a1 + data[o + 2] * a0 * (1 - a1)) / ao);
  data[o + 3] = Math.round(ao * 255);
}

/**
 * Authoritative grid terrain rasterizer: paints exact water/shallows with cartographic hatching,
 * biome watercolor tint (snow/sand/grass/mud), roads/pavements with verges, coastline ink,
 * elevation relief + cliff/contour lines, subtle B.HIGH static footprints, and bridge/pier decks.
 */
function drawGridTerrain(ctx, grid, w, h, def = null) {
  const cols = grid.cols, rows = grid.rows;
  if (!cols || !rows || !grid.terrain) return false;
  const off = makeOffscreen(ctx, cols, rows);
  if (!off) return false;
  const octx = off.getContext('2d');
  if (!octx?.createImageData) return false;

  const img = octx.createImageData(cols, rows);
  const data = img.data;
  const ter = grid.terrain;
  const br = grid.bridge;
  const blk = grid.block;
  const el = grid.elev;
  const isWet = (code) => code === T.WATER || code === T.SHALLOW;
  const wideShore = Math.max(cols, rows) > 260;
  const hatchStride = Math.max(4, Math.round(Math.max(cols, rows) / 65));
  const roadBase = String(def?.baseTerrain || '').toLowerCase() === 'road';
  const roadAlpha = roadBase ? 48 : 116;

  for (let j = 0; j < rows; j++) {
    const rowOff = j * cols;
    for (let i = 0; i < cols; i++) {
      const k = rowOff + i;
      const o = k * 4;
      const t = ter[k];
      const wet = isWet(t);

      // 1. Base terrain watercolor wash
      if (t === T.WATER) {
        if ((i + j) % hatchStride === 0) { data[o] = 30; data[o + 1] = 62; data[o + 2] = 102; data[o + 3] = 172; }
        else { data[o] = 46; data[o + 1] = 86; data[o + 2] = 128; data[o + 3] = 136; }
      } else if (t === T.SHALLOW) {
        if ((i + j) % (hatchStride + 1) === 0) { data[o] = 48; data[o + 1] = 88; data[o + 2] = 124; data[o + 3] = 132; }
        else { data[o] = 74; data[o + 1] = 120; data[o + 2] = 156; data[o + 3] = 98; }
      } else if (t === T.SNOW) {
        data[o] = 248; data[o + 1] = 252; data[o + 2] = 255; data[o + 3] = 112;
      } else if (t === T.SAND) {
        data[o] = 216; data[o + 1] = 184; data[o + 2] = 114; data[o + 3] = 68;
      } else if (t === T.GRASS) {
        data[o] = 92; data[o + 1] = 122; data[o + 2] = 72; data[o + 3] = 62;
      } else if (t === T.MUD) {
        data[o] = 118; data[o + 1] = 94; data[o + 2] = 66; data[o + 3] = 76;
      } else if (t === T.ROAD) {
        data[o] = 148; data[o + 1] = 126; data[o + 2] = 94; data[o + 3] = roadAlpha;
      }

      // 2. Road verge border (helps roads/plazas stand out clearly over snow, sand, grass, and ground)
      if (t === T.ROAD && !roadBase) {
        let edge = false;
        if (i > 0 && ter[k - 1] !== T.ROAD && !isWet(ter[k - 1])) edge = true;
        else if (i + 1 < cols && ter[k + 1] !== T.ROAD && !isWet(ter[k + 1])) edge = true;
        else if (j > 0 && ter[k - cols] !== T.ROAD && !isWet(ter[k - cols])) edge = true;
        else if (j + 1 < rows && ter[k + cols] !== T.ROAD && !isWet(ter[k + cols])) edge = true;
        if (edge) blendPx(data, o, 76, 62, 46, 138);
      }

      // 3. Elevation relief shading & cliff/contour lines
      let cliffEdge = false;
      if (el) {
        const e = el[k];
        if (e >= 0.8 && !wet) {
          const a = Math.min(92, Math.round(24 + e * 4.5));
          blendPx(data, o, 92, 74, 54, a);
        }
        const nL = i > 0 ? el[k - 1] : e;
        const nR = i + 1 < cols ? el[k + 1] : e;
        const nU = j > 0 ? el[k - cols] : e;
        const nD = j + 1 < rows ? el[k + cols] : e;
        const maxDiff = Math.max(Math.abs(e - nL), Math.abs(e - nR), Math.abs(e - nU), Math.abs(e - nD));
        if (maxDiff >= 0.9) {
          cliffEdge = true;
          blendPx(data, o, 44, 34, 24, 212);
        } else if (e >= 0.5) {
          const b0 = Math.floor(e / 3);
          if (Math.floor(nL / 3) !== b0 || Math.floor(nR / 3) !== b0 || Math.floor(nU / 3) !== b0 || Math.floor(nD / 3) !== b0) {
            blendPx(data, o, 68, 54, 38, 125);
          }
        }
      }

      // 4. Subtle architectural ground-truth under-wash for solid B.HIGH footprints (edge buildings, multi-wing hulls)
      if (blk && blk[k] === B.HIGH && !wet && !cliffEdge) {
        const bEdge = (i === 0 || blk[k - 1] !== B.HIGH) || (i + 1 === cols || blk[k + 1] !== B.HIGH)
          || (j === 0 || blk[k - cols] !== B.HIGH) || (j + 1 === rows || blk[k + cols] !== B.HIGH);
        if (bEdge) blendPx(data, o, 42, 34, 24, 150);
        else blendPx(data, o, 62, 52, 40, 92);
      }

      // 5. Crisp coastline ink where dry land meets water/shallows
      if (!wet) {
        let shore = false;
        if ((i > 0 && isWet(ter[k - 1])) || (i + 1 < cols && isWet(ter[k + 1]))
          || (j > 0 && isWet(ter[k - cols])) || (j + 1 < rows && isWet(ter[k + cols]))) shore = true;
        else if (wideShore && ((i > 1 && isWet(ter[k - 2])) || (i + 2 < cols && isWet(ter[k + 2]))
          || (j > 1 && isWet(ter[k - 2 * cols])) || (j + 2 < rows && isWet(ter[k + 2 * cols])))) shore = true;
        if (shore) blendPx(data, o, 24, 46, 76, 228);
      } else if (t === T.SHALLOW) {
        // Subtle shoal line between shallow and deep water
        if ((i > 0 && ter[k - 1] === T.WATER) || (i + 1 < cols && ter[k + 1] === T.WATER)
          || (j > 0 && ter[k - cols] === T.WATER) || (j + 1 < rows && ter[k + cols] === T.WATER)) {
          blendPx(data, o, 34, 64, 98, 110);
        }
      }

      // 6. Bridges, piers, jetties, docks & dam crests over water/terrain
      if (br && br[k]) {
        const bEdge = (i === 0 || !br[k - 1]) || (i + 1 === cols || !br[k + 1])
          || (j === 0 || !br[k - cols]) || (j + 1 === rows || !br[k + cols]);
        if (bEdge) {
          data[o] = 36; data[o + 1] = 28; data[o + 2] = 20; data[o + 3] = 232;
        } else {
          data[o] = 180; data[o + 1] = 150; data[o + 2] = 108; data[o + 3] = 220;
        }
      }
    }
  }

  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, cols, rows, 0, 0, w, h);
  ctx.restore();
  return true;
}

const DEF_TERRAIN_FILL = {
  water: 'rgba(46,86,128,0.54)',
  shallow: 'rgba(74,120,156,0.38)',
  snow: 'rgba(248,252,255,0.44)',
  sand: 'rgba(216,184,114,0.26)',
  grass: 'rgba(92,122,72,0.24)',
  mud: 'rgba(118,94,66,0.30)',
  road: 'rgba(148,126,94,0.46)',
  ground: 'rgba(0,0,0,0)',
};

function tracePathRibbon(ctx, pts, widths, map, sx, sz) {
  const sAvg = (sx + sz) / 2;
  const wAt = (i) => (Array.isArray(widths) ? (widths[i] ?? widths[widths.length - 1]) : widths) * sAvg;
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const a = map(...pts[Math.max(0, i - 1)]);
    const b = map(...pts[Math.min(pts.length - 1, i + 1)]);
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const [px, py] = map(...pts[i]);
    const hw = Math.max(1, wAt(i) / 2);
    const nx = (-dy / L) * hw, ny = (dx / L) * hw;
    left.push([px + nx, py + ny]);
    right.unshift([px - nx, py - ny]);
  }
  const ring = [...left, ...right];
  ctx.beginPath();
  ring.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
  ctx.closePath();
}

function hatchClippedWater(ctx, w, h, u) {
  ctx.strokeStyle = 'rgba(30,62,102,0.42)';
  ctx.lineWidth = Math.max(0.8, 0.7 * u);
  const step = Math.max(3.5, 4.0 * u);
  for (let k = -h; k < w + h; k += step) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + h, h);
    ctx.stroke();
  }
}

/** Pure-def terrain fallback when `world.grid` is not supplied (unit tests / offline render). */
function drawDefTerrain(ctx, def, map, sx, sz, w, h, u, j) {
  const base = String(def?.baseTerrain || 'ground').toLowerCase();
  if (DEF_TERRAIN_FILL[base] && base !== 'ground') {
    ctx.fillStyle = DEF_TERRAIN_FILL[base];
    ctx.fillRect(0, 0, w, h);
    if (base === 'water' || base === 'shallow') {
      ctx.save();
      hatchClippedWater(ctx, w, h, u);
      ctx.restore();
    }
  }
  for (const t of def?.terrain || []) {
    const kind = String(t.terrain || 'ground').toLowerCase();
    const fill = DEF_TERRAIN_FILL[kind] || 'rgba(0,0,0,0)';
    const wet = kind === 'water' || kind === 'shallow';
    ctx.save();
    if (t.type === 'rect') {
      const [x0, y0] = map(t.x, t.z);
      const rw = t.w * sx, rh = t.d * sz;
      ctx.beginPath();
      ctx.rect(x0, y0, rw, rh);
    } else if (t.type === 'poly' && t.points?.length >= 3) {
      tracePoly(ctx, pts2(t.points), map);
    } else if (t.type === 'circle') {
      const [cx, cy] = map(t.x, t.z);
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, t.r * sx), Math.max(1, t.r * sz), 0, 0, Math.PI * 2);
    } else if (t.type === 'path' && t.points?.length >= 2) {
      tracePathRibbon(ctx, pts2(t.points), t.widths ?? t.width ?? 3, map, sx, sz);
    } else {
      ctx.restore();
      continue;
    }
    if (kind !== 'ground') {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (wet) {
      ctx.save();
      ctx.clip();
      hatchClippedWater(ctx, w, h, u);
      ctx.restore();
      ctx.strokeStyle = 'rgba(24,46,76,0.82)';
      ctx.lineWidth = Math.max(1, 1.0 * u);
      ctx.stroke();
    } else if (kind === 'road') {
      ctx.strokeStyle = 'rgba(76,62,46,0.52)';
      ctx.lineWidth = Math.max(0.8, 0.75 * u);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Author-level pavements & roads when grid isn't present
  for (const p of def?.pavements || []) {
    ctx.save();
    if (Array.isArray(p.points) && p.points.length >= 3) {
      tracePoly(ctx, pts2(p.points), map);
    } else if (p.w > 0 && p.d > 0) {
      tracePoly(ctx, rectCorners(p.x, p.z, p.w, p.d, p.angle ?? p.rot ?? 0), map);
    } else { ctx.restore(); continue; }
    ctx.fillStyle = DEF_TERRAIN_FILL.road;
    ctx.fill();
    ctx.strokeStyle = 'rgba(76,62,46,0.48)';
    ctx.lineWidth = Math.max(0.7, 0.7 * u);
    ctx.stroke();
    ctx.restore();
  }
  for (const r of def?.roads || []) {
    if (!r.points || r.points.length < 2) continue;
    ctx.save();
    tracePathRibbon(ctx, pts2(r.points), r.widths ?? r.width ?? 4, map, sx, sz);
    ctx.fillStyle = DEF_TERRAIN_FILL.road;
    ctx.fill();
    ctx.strokeStyle = 'rgba(76,62,46,0.52)';
    ctx.lineWidth = Math.max(0.8, 0.75 * u);
    ctx.stroke();
    ctx.restore();
  }
  // Water structures (river / lake / water)
  for (const s of def?.structures || []) {
    if ((s.type === 'river' || s.type === 'lake' || s.type === 'water') && s.points?.length >= 2) {
      ctx.save();
      tracePathRibbon(ctx, pts2(s.points), s.width || 5, map, sx, sz);
      ctx.fillStyle = DEF_TERRAIN_FILL.water;
      ctx.fill();
      ctx.save();
      ctx.clip();
      hatchClippedWater(ctx, w, h, u);
      ctx.restore();
      ctx.strokeStyle = 'rgba(24,46,76,0.82)';
      ctx.lineWidth = Math.max(1, 1.0 * u);
      ctx.stroke();
      ctx.restore();
    }
  }
  void j;
}

/** Extract linear polyline segments from a structure (supports `segments`, `points`, or oriented rect). */
function linearRuns(s) {
  if (Array.isArray(s.segments) && s.segments.length) return s.segments.map(pts2).filter((p) => p.length >= 2);
  if (Array.isArray(s.points) && s.points.length >= 2) return [pts2(s.points)];
  if (s.x != null && (s.w || s.d)) {
    const rw = s.w || 3, rd = s.d || 0.6, rot = s.rot || 0;
    const alongX = rw >= rd;
    const half = (alongX ? rw : rd) / 2;
    const a = worldPt(s.x, s.z, alongX ? -half : 0, alongX ? 0 : -half, rot);
    const b = worldPt(s.x, s.z, alongX ? half : 0, alongX ? 0 : half, rot);
    return [[a, b]];
  }
  return [];
}

function drawFilledRect(ctx, s, map, u, j, fill, opts = {}) {
  const [dw, dd] = DEFAULT_SIZE[s.type] || [3, 3];
  const rw = s.w || dw, rd = s.d || dd, rot = s.rot || 0;
  const corners = rectCorners(s.x, s.z, rw, rd, rot);
  ctx.save();
  tracePoly(ctx, corners, map, j, 0.25 * u);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = opts.stroke || INK;
  ctx.lineWidth = Math.max(0.9, (opts.lw || 1.15) * u);
  if (opts.dash) ctx.setLineDash(opts.dash);
  ctx.stroke();
  ctx.setLineDash([]);

  if (opts.ridge) {
    const alongX = rw >= rd;
    const half = (alongX ? rw : rd) * 0.44;
    const a = map(...worldPt(s.x, s.z, alongX ? -half : 0, alongX ? 0 : -half, rot));
    const b = map(...worldPt(s.x, s.z, alongX ? half : 0, alongX ? 0 : half, rot));
    ctx.strokeStyle = 'rgba(240,232,214,0.48)';
    ctx.lineWidth = Math.max(0.65, 0.7 * u);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  } else if (opts.inset && rw >= 3 && rd >= 3) {
    const inner = rectCorners(s.x, s.z, rw * 0.72, rd * 0.72, rot);
    tracePoly(ctx, inner, map);
    ctx.strokeStyle = 'rgba(240,232,214,0.34)';
    ctx.lineWidth = Math.max(0.6, 0.6 * u);
    ctx.stroke();
  } else if (opts.cross) {
    const p0 = map(...corners[0]), p1 = map(...corners[1]), p2 = map(...corners[2]), p3 = map(...corners[3]);
    ctx.strokeStyle = opts.crossColor || 'rgba(240,232,214,0.45)';
    ctx.lineWidth = Math.max(0.65, 0.65 * u);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p2[0], p2[1]);
    ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p3[0], p3[1]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoundBuilding(ctx, s, map, sx, sz, u, fill, opts = {}) {
  const [dw, dd] = DEFAULT_SIZE[s.type] || [3, 3];
  const rWorld = s.r || Math.min(s.w || dw, s.d || dd) / 2;
  const rx = Math.max(1.8 * u, rWorld * sx);
  const ry = Math.max(1.8 * u, rWorld * sz);
  const [cx, cy] = map(s.x, s.z);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = opts.stroke || INK;
  ctx.lineWidth = Math.max(0.9, (opts.lw || 1.15) * u);
  if (opts.dash) ctx.setLineDash(opts.dash);
  ctx.stroke();
  ctx.setLineDash([]);
  if (opts.peak) {
    ctx.fillStyle = 'rgba(240,232,214,0.65)';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0.8, 0.8 * u), 0, Math.PI * 2);
    ctx.fill();
  } else if (opts.ring) {
    ctx.strokeStyle = 'rgba(240,232,214,0.42)';
    ctx.lineWidth = Math.max(0.6, 0.6 * u);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.55, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawShip(ctx, s, map, u) {
  const [dw, dd] = DEFAULT_SIZE[s.type] || [26, 5];
  const rw = s.w || dw, rd = s.d || dd, rot = s.rot || 0;
  const hw = rw / 2, hd = rd / 2;
  // Tapered naval hull (pointed bow and stern)
  const hull = [
    worldPt(s.x, s.z, -hw, 0, rot),
    worldPt(s.x, s.z, -hw * 0.72, -hd, rot),
    worldPt(s.x, s.z, hw * 0.72, -hd, rot),
    worldPt(s.x, s.z, hw, 0, rot),
    worldPt(s.x, s.z, hw * 0.72, hd, rot),
    worldPt(s.x, s.z, -hw * 0.72, hd, rot),
  ];
  ctx.save();
  tracePoly(ctx, hull, map);
  ctx.fillStyle = SHIP_FILL;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.0, 1.2 * u);
  ctx.stroke();
  // Conning tower / superstructure accent
  const sup = rectCorners(s.x, s.z, rw * 0.28, rd * 0.48, rot);
  tracePoly(ctx, sup, map);
  ctx.fillStyle = 'rgba(34,42,50,0.82)';
  ctx.fill();
  ctx.restore();
}

function drawStaticPlane(ctx, s, map, u) {
  const [dw, dd] = DEFAULT_SIZE.plane;
  const len = s.w || dw, span = s.d || dd, rot = s.rot || 0;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  const nose = map(...worldPt(s.x, s.z, len * 0.5, 0, rot));
  const tail = map(...worldPt(s.x, s.z, -len * 0.5, 0, rot));
  const wL = map(...worldPt(s.x, s.z, len * 0.08, -span * 0.5, rot));
  const wR = map(...worldPt(s.x, s.z, len * 0.08, span * 0.5, rot));
  const tL = map(...worldPt(s.x, s.z, -len * 0.42, -span * 0.18, rot));
  const tR = map(...worldPt(s.x, s.z, -len * 0.42, span * 0.18, rot));
  ctx.lineWidth = Math.max(1.6, 1.8 * u);
  ctx.beginPath();
  ctx.moveTo(nose[0], nose[1]); ctx.lineTo(tail[0], tail[1]);
  ctx.moveTo(wL[0], wL[1]); ctx.lineTo(wR[0], wR[1]);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.1, 1.15 * u);
  ctx.beginPath();
  ctx.moveTo(tL[0], tL[1]); ctx.lineTo(tR[0], tR[1]);
  ctx.stroke();
  ctx.restore();
}

function drawBridge(ctx, s, map, u) {
  const [dw, dd] = DEFAULT_SIZE[s.type] || [12, 3.5];
  const rw = s.w || dw, rd = s.d || dd, rot = s.rot || 0;
  const isPoly = Array.isArray(s.points) && s.points.length >= 3;
  ctx.save();
  if (isPoly) {
    tracePoly(ctx, pts2(s.points), map);
    ctx.fillStyle = DECK_FILL;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.0, 1.15 * u);
    ctx.stroke();
  } else if (s.x != null) {
    const corners = rectCorners(s.x, s.z, rw, rd, rot);
    tracePoly(ctx, corners, map);
    ctx.fillStyle = DECK_FILL;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.0, 1.15 * u);
    ctx.stroke();
    // Subtle deck planks / rail ties along the long axis
    const alongX = rw >= rd;
    const len = alongX ? rw : rd, wid = alongX ? rd : rw;
    const count = Math.min(18, Math.max(2, Math.floor(len / 3.5)));
    ctx.strokeStyle = 'rgba(56,44,30,0.45)';
    ctx.lineWidth = Math.max(0.6, 0.65 * u);
    for (let i = 1; i < count; i++) {
      const d0 = -len / 2 + (len * i) / count;
      const a = map(...worldPt(s.x, s.z, alongX ? d0 : -wid * 0.45, alongX ? -wid * 0.45 : d0, rot));
      const b = map(...worldPt(s.x, s.z, alongX ? d0 : wid * 0.45, alongX ? wid * 0.45 : d0, rot));
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCliff(ctx, s, map, u, hasGrid, j) {
  const isPoly = Array.isArray(s.points) && s.points.length >= 3;
  const pts = isPoly ? pts2(s.points) : (s.x != null ? rectCorners(s.x, s.z, s.w || 10, s.d || 10, s.rot || 0) : null);
  if (!pts) return;
  ctx.save();
  tracePoly(ctx, pts, map, j, 0.3 * u);
  ctx.fillStyle = hasGrid ? 'rgba(96,78,58,0.18)' : CLIFF_FILL;
  ctx.fill();
  ctx.strokeStyle = 'rgba(54,42,28,0.82)';
  ctx.lineWidth = Math.max(1.0, 1.15 * u);
  ctx.stroke();
  // Short inward hachure ticks along cliff rim so ridges read immediately as rock escarpments
  const tickLen = Math.max(2.2, 2.4 * u);
  const stepPx = Math.max(5.5, 6.0 * u);
  ctx.strokeStyle = 'rgba(54,42,28,0.58)';
  ctx.lineWidth = Math.max(0.65, 0.7 * u);
  let cx = 0, cy = 0;
  const mapped = pts.map((p) => map(p[0], p[1]));
  for (const [px, py] of mapped) { cx += px; cy += py; }
  cx /= mapped.length; cy /= mapped.length;
  for (let i = 0; i < mapped.length; i++) {
    const a = mapped[i], b = mapped[(i + 1) % mapped.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < stepPx * 0.8) continue;
    let nx = -dy / L, ny = dx / L;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
    const n = Math.max(1, Math.floor(L / stepPx));
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      const px = a[0] + dx * t, py = a[1] + dy * t;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + nx * tickLen, py + ny * tickLen);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawLandmark(ctx, s, map, u) {
  if (s.x == null) return;
  const [cx, cy] = map(s.x, s.z);
  const r = Math.max(2.8, 3.0 * u);
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.0, 1.1 * u);
  if (s.type === 'radio_mast') {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.15, cy - r * 1.15); ctx.lineTo(cx + r * 1.15, cy + r * 1.15);
    ctx.moveTo(cx + r * 1.15, cy - r * 1.15); ctx.lineTo(cx - r * 1.15, cy + r * 1.15);
    ctx.stroke();
  } else if (s.type === 'v2_rocket') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(72,62,52,0.50)';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // aa_gun, flak, searchlight, cable_car
    ctx.fillStyle = 'rgba(54,52,46,0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const rot = s.rot || 0;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(rot) * r * 1.4, cy + Math.sin(rot) * r * 1.4);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw the whole mission sketch into ctx over [0,w]×[0,h] canvas px.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} def normalized mission def
 * @param {number} w
 * @param {number} h
 * @param {object|null} [world] optional built world (uses `world.grid` for authoritative terrain/coast/elev/bridges)
 */
export function drawSketch(ctx, def, w, h, world = null) {
  const [W, D] = def?.size || [60, 60];
  const sx = w / W, sz = h / D;
  const map = (x, z) => [x * sx, z * sz];
  // Scale all strokes & symbols uniformly against open-notebook reference size (183×215 ref px)
  const u = Math.max(1, Math.min(w / 183, h / 215));
  const j = jit(def?.seed || 7);

  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Layer 1: Authoritative grid terrain/water/coast/roads/elev/bridges (or pure-def fallback)
  const hasGrid = !!(world?.grid && drawGridTerrain(ctx, world.grid, w, h, def));
  if (!hasGrid) drawDefTerrain(ctx, def, map, sx, sz, w, h, u, j);
  else if (String(def?.baseTerrain || '').toLowerCase() === 'road' && def?.roads?.length) {
    // Urban road-base maps (e.g., M15 Paris): sketch authored boulevards subtly over the uniform road grid
    for (const r of def.roads) {
      if (!r.points || r.points.length < 2) continue;
      ctx.save();
      tracePathRibbon(ctx, pts2(r.points), r.widths ?? r.width ?? 4, map, sx, sz);
      ctx.fillStyle = 'rgba(232,222,198,0.34)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(78,64,46,0.44)';
      ctx.lineWidth = Math.max(0.7, 0.7 * u);
      ctx.stroke();
      ctx.restore();
    }
  }

  const structs = def?.structures || [];

  // Layer 2A: Cliffs & ravines (under buildings so summit buildings sit cleanly on top)
  for (const s of structs) {
    if (s.type === 'cliff' || s.type === 'ravine') drawCliff(ctx, s, map, u, hasGrid, j);
  }

  // Layer 2B: Rail tracks & tram tracks
  for (const s of structs) {
    if (!RAILS.has(s.type)) continue;
    for (const run of linearRuns(s)) drawRailTrack(ctx, run, map, u);
  }

  // Layer 2C: Vegetation & rocks (soft organic washes underneath buildings)
  for (const s of structs) {
    if (s.x == null) continue;
    if (TREES.has(s.type)) {
      const [dw, dd] = DEFAULT_SIZE[s.type] || [2.5, 2.5];
      const rWorld = s.r || Math.min(s.w || dw, s.d || dd) / 2;
      const rPx = Math.max(1.5 * u, rWorld * ((sx + sz) / 2));
      const [cx, cy] = map(s.x, s.z);
      ctx.beginPath();
      ctx.arc(cx + j() * 0.4 * u, cy + j() * 0.4 * u, rPx, 0, Math.PI * 2);
      ctx.fillStyle = TREE_FILL;
      ctx.fill();
      ctx.strokeStyle = TREE_INK;
      ctx.lineWidth = Math.max(0.6, 0.65 * u);
      ctx.stroke();
    } else if (ROCKS.has(s.type)) {
      if (Array.isArray(s.points) && s.points.length >= 3) {
        tracePoly(ctx, pts2(s.points), map);
        ctx.fillStyle = ROCK_FILL;
        ctx.fill();
        ctx.strokeStyle = INK_SOFT;
        ctx.lineWidth = Math.max(0.7, 0.75 * u);
        ctx.stroke();
      } else if (s.w && s.d) {
        drawFilledRect(ctx, s, map, u, j, ROCK_FILL, { stroke: INK_SOFT, lw: 0.75 });
      } else {
        const [dw, dd] = DEFAULT_SIZE[s.type] || [3, 3];
        const rPx = Math.max(1.5 * u, ((s.r || Math.min(dw, dd) / 2) * (sx + sz)) / 2);
        const [cx, cy] = map(s.x, s.z);
        ctx.beginPath();
        ctx.arc(cx + j() * 0.3 * u, cy + j() * 0.3 * u, rPx, 0, Math.PI * 2);
        ctx.fillStyle = ROCK_FILL;
        ctx.fill();
        ctx.strokeStyle = INK_SOFT;
        ctx.lineWidth = Math.max(0.7, 0.75 * u);
        ctx.stroke();
      }
    }
  }

  // Layer 2D: Bridges, piers, docks, lock gates, dams
  for (const s of structs) {
    if (BRIDGES.has(s.type)) drawBridge(ctx, s, map, u);
  }

  // Layer 2E: Buildings, bunkers, towers, tents, ruins, ships, trains, planes, fuel tanks
  for (const s of structs) {
    const type = s.type;
    if (type === 'river' || type === 'lake' || type === 'water' || type === 'cliff' || type === 'ravine'
      || RAILS.has(type) || TREES.has(type) || ROCKS.has(type) || BRIDGES.has(type)
      || WALLS.has(type) || type === 'fence' || type === 'wire' || GATES.has(type)
      || type === 'sandbags' || type === 'trench' || LANDMARKS.has(type) || CLUTTER.has(type)) continue;

    if (SHIPS.has(type)) {
      if (s.x != null) drawShip(ctx, s, map, u);
      continue;
    }
    if (type === 'plane') {
      if (s.x != null) drawStaticPlane(ctx, s, map, u);
      continue;
    }
    if (TRAINS.has(type)) {
      if (s.x != null) drawFilledRect(ctx, s, map, u, j, RAIL_FILL, { lw: 1.15 });
      continue;
    }
    if (TANKS.has(type)) {
      if (s.x != null) drawRoundBuilding(ctx, s, map, sx, sz, u, FLAT_FILL, { ring: true });
      continue;
    }
    if (RUINS.has(type)) {
      if (Array.isArray(s.points) && s.points.length >= 3) {
        ctx.save();
        tracePoly(ctx, pts2(s.points), map);
        ctx.fillStyle = RUIN_FILL;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(0.9, 1.0 * u);
        ctx.setLineDash([2.8 * u, 2.0 * u]);
        ctx.stroke();
        ctx.restore();
      } else if (s.x != null && s.r && !s.w) {
        drawRoundBuilding(ctx, s, map, sx, sz, u, RUIN_FILL, { dash: [2.5 * u, 2.0 * u] });
      } else if (s.x != null) {
        drawFilledRect(ctx, s, map, u, j, RUIN_FILL, { dash: [2.8 * u, 2.0 * u], lw: 1.0 });
      }
      continue;
    }
    if (type === 'tent') {
      if (s.x != null) drawFilledRect(ctx, s, map, u, j, TENT_FILL, { cross: true, lw: 1.05 });
      continue;
    }
    if (BUNKERS.has(type)) {
      if (Array.isArray(s.points) && s.points.length >= 3) {
        ctx.save();
        tracePoly(ctx, pts2(s.points), map);
        ctx.fillStyle = BUNKER_FILL;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(1.1, 1.3 * u);
        ctx.stroke();
        ctx.restore();
      } else if (s.x != null) {
        drawFilledRect(ctx, s, map, u, j, BUNKER_FILL, { cross: true, lw: 1.3 });
      }
      continue;
    }
    if (TOWERS.has(type)) {
      if (s.x == null) continue;
      if (s.w && s.d) drawFilledRect(ctx, s, map, u, j, ROOF_FILL, { cross: true, lw: 1.2 });
      else drawRoundBuilding(ctx, s, map, sx, sz, u, ROOF_FILL, { peak: true, lw: 1.2 });
      continue;
    }
    if (PITCHED_BUILDINGS.has(type)) {
      if (Array.isArray(s.points) && s.points.length >= 3) {
        ctx.save();
        tracePoly(ctx, pts2(s.points), map);
        ctx.fillStyle = ROOF_FILL;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(1.0, 1.15 * u);
        ctx.stroke();
        ctx.restore();
      } else if (s.x != null) {
        drawFilledRect(ctx, s, map, u, j, ROOF_FILL, { ridge: true, lw: 1.15 });
      }
      continue;
    }
    if (FLAT_BUILDINGS.has(type)) {
      if (Array.isArray(s.points) && s.points.length >= 3) {
        ctx.save();
        tracePoly(ctx, pts2(s.points), map);
        ctx.fillStyle = FLAT_FILL;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(1.0, 1.15 * u);
        ctx.stroke();
        ctx.restore();
      } else if (s.x != null) {
        drawFilledRect(ctx, s, map, u, j, FLAT_FILL, { inset: true, lw: 1.15 });
      }
      continue;
    }
    if (SUBTLE_PROPS.has(type)) {
      if (s.x == null) continue;
      if (type === 'well' || type === 'crater') {
        drawRoundBuilding(ctx, s, map, sx, sz, u, 'rgba(72,62,48,0.28)', { stroke: FAINT, lw: 0.75 });
      } else if ((s.w || 0) >= 1.8 || (s.d || 0) >= 1.8) {
        drawFilledRect(ctx, s, map, u, j, 'rgba(92,76,56,0.34)', { stroke: FAINT, lw: 0.75 });
      }
      continue;
    }
    // Generic fallback for any other substantial solid structure (e.g., e01_prop buttresses or custom types)
    if (Array.isArray(s.points) && s.points.length >= 3) {
      ctx.save();
      tracePoly(ctx, pts2(s.points), map);
      ctx.fillStyle = FLAT_FILL;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.9, 1.05 * u);
      ctx.stroke();
      ctx.restore();
    } else if (s.x != null && (s.r >= 1.2 || ((s.w || 0) >= 1.4 && (s.d || 0) >= 1.4))) {
      if (s.r && !s.w) drawRoundBuilding(ctx, s, map, sx, sz, u, FLAT_FILL, { lw: 1.0 });
      else drawFilledRect(ctx, s, map, u, j, FLAT_FILL, { lw: 1.0 });
    }
  }

  // Layer 2F: Walls, fences, wire, gates, sandbags, trenches, and tactical landmarks
  for (const s of structs) {
    const type = s.type;
    if (WALLS.has(type)) {
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1.1, 1.35 * u);
      for (const run of linearRuns(s)) doubleLine(ctx, run, map, Math.max(1.2, 1.25 * u), j, 0.25 * u);
      ctx.restore();
    } else if (type === 'fence') {
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.9, 0.95 * u);
      ctx.setLineDash([2.8 * u, 2.2 * u]);
      for (const run of linearRuns(s)) strokePolyline(ctx, run, map, j, 0.2 * u);
      ctx.restore();
    } else if (type === 'wire') {
      const step = Math.max(4.5, 4.8 * u);
      for (const run of linearRuns(s)) drawWire(ctx, run, map, step, u);
    } else if (GATES.has(type)) {
      if (s.x == null) continue;
      const rw = s.w || 4, rot = s.rot || 0;
      const a = map(...worldPt(s.x, s.z, -rw / 2, 0, rot));
      const b = map(...worldPt(s.x, s.z, rw / 2, 0, rot));
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1.1, 1.2 * u);
      ctx.setLineDash([2.0 * u, 1.6 * u]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = INK;
      const pr = Math.max(1.3, 1.45 * u);
      ctx.fillRect(a[0] - pr, a[1] - pr, pr * 2, pr * 2);
      ctx.fillRect(b[0] - pr, b[1] - pr, pr * 2, pr * 2);
      ctx.restore();
    } else if (type === 'sandbags' || type === 'trench') {
      if (s.points?.length >= 2) {
        ctx.save();
        ctx.strokeStyle = INK_SOFT;
        ctx.lineWidth = Math.max(1.1, 1.3 * u);
        strokePolyline(ctx, pts2(s.points), map, j, 0.25 * u);
        ctx.restore();
      } else if (s.x != null) {
        const rot = s.rot || 0;
        if (s.ring) {
          const r = s.ring.r || 1.8;
          const arc = ((s.ring.arc ?? 270) * Math.PI) / 180;
          const pts = [];
          for (let k = 0; k <= 10; k++) {
            const a = rot - arc / 2 + (arc * k) / 10;
            pts.push([s.x + Math.cos(a) * r, s.z + Math.sin(a) * r]);
          }
          ctx.save();
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1.1, 1.2 * u);
          strokePolyline(ctx, pts, map);
          ctx.restore();
        } else {
          const rw = s.w || 3.5;
          const a = map(...worldPt(s.x, s.z, -rw / 2, 0, rot));
          const c = map(...worldPt(s.x, s.z, 0, -Math.max(0.8, rw * 0.28), rot));
          const b = map(...worldPt(s.x, s.z, rw / 2, 0, rot));
          ctx.save();
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1.0, 1.15 * u);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
          ctx.stroke();
          ctx.restore();
        }
      }
    } else if (LANDMARKS.has(type)) {
      drawLandmark(ctx, s, map, u);
    }
  }
}
