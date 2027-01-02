/**
 * M21 "Operation Valhalla" art pass (browser only): Gundelfingen castle's masonry, drawn by art/castle-kit.js from
 * the mission's own gameplay data (wall polylines, level polygons, gate and tower footprints), so nothing a unit
 * stands on, hides behind or climbs moves. Each structure's placeholder mesh is hidden and its detailed visual added
 * to the same Object3D (lifts, destruction and the clip audit keep working on it).
 *  - curtain walls: limestone ashlar on a battered rubble talus, cordon, corbel table, crenellated parapet with
 *    coping, arrow slits, spouts, corbelled bartizans with slate cones on the angles; the crag wall under the HQ;
 *  - terraces / bastions / the range roof: masonry retaining walls with a plinth and coping, flagged tops;
 *  - gatehouses, the turret, towers, the range block, stair towers, bridges, the water gate (castle-kit builders).
 * @module missions/scripts/m21-art
 */
import { segFrame, buildCurtain, buildParapet, buildRange, buildMoatBridge, buildStairFlight, buildWing, buildOuthouse, buildOpenShed, buildFieldWagon, buildWell, buildBasin, setCastleFrost, setCastleTone, setCastleFaces, Geo, segBox } from '../../art/castle-kit.js';
// (the measured pieces drawn whole, gameplay measuring them as laid: user 2026-12-06 "I still see through the Valhalla
// towers when looking from behind" — art/castle-faces.js)
import { buildTerrace, buildTwinGatehouse, buildRoundTower, buildStairTower, buildInnerGate, buildWaterGate, cutLongBox, withPieces, faced, joinLaid } from '../../art/castle-faces.js';
import { libraryVisual } from '../../art/building-props.js';
import { buildCliff } from '../../art/dressing.js';
import { due, runSync } from '../../engine/slice.js';
import { buildFlakTowed, buildFlakEmplacement, buildFieldGun, buildTargetFrame, buildBulletStop, buildSearchlight, buildRangeBerm, buildLeverBox } from '../../art/field-guns.js';
import { M21_DRESSING_BUILDERS } from '../../art/m21-dressing.js';
import { buildMoatWorks, buildTowers, gateCrown, drawbridge, bridgeEnds, buildKeep, buildKeepRuin, buildBailey, buildGuardRuin, BAILEY_PLAN, buildRingTarget, rampartBays, rampartParapet, towerPlan } from '../../art/m21-castle.js';
import * as THREE from 'three';
import { setGameplayGeometry, hasGameplayGeometry, gameplayGeometry } from '../../engine/gameplay-geometry.js';
import { buildChurch, churchFrame, planOf } from '../../art/m21-church.js';
import { buildOccupation, buildSentryBox, KEEP_FLAG } from '../../art/m21-occupation.js';
import { makeFlag, makeBanner } from '../../art/flags.js';
import { Fittings } from '../../art/m21-fittings.js';
import { buildAge } from '../../art/m21-age.js';
import { seedKey } from '../../core/mission-ids.js'; // (the castle's Geo seeds take the id it had before the 2026-12 renumbering)

const PARAPET_H = 1.4; // == m21_operation_valhalla.js PARAPET_H
const BALUSTRADE_H = 1.7; // == m21_operation_valhalla.js BALUSTRADE_H (the forecourt screen hides a standing man)

/** The castle's centre (outward normals of the curtain point away from it). */
export const CASTLE_INSIDE = [88, 72];
/**
 * Where a round Flak emplacement's gun is drawn laid ({aim, elev}, rad): drawn only — gameplay measures the emplacement
 * as built (aim −1.0, elev 0.75), drawAs. (user 2026-12-09 "Looks like guns pointing outward should not be behind the
 * half tower", the M21 guns audit: the HQ terrace's Flak laid its barrels NNE into the château wing's S wall 2.7 m off;
 * ESE and 60° up they clear every masonry by more than 6 m across ±30° and read raised on the sky from the default
 * camera, the outriggers clear of its ready ammunition — tests/unit/m21-tower-shells.test.mjs.)
 */
export const FLAK_DRAWN_AIM = { flak_hq: { aim: (30 * Math.PI) / 180, elev: (60 * Math.PI) / 180 } };

/**
 * Replace structure `id`'s placeholder children by `visual` (world coordinates). `ready`: a library model's load (it may
 * still be loading: Game.loadMission waits for it before it measures the art — a slow link left M21's V2s unstamped).
 */
export function swapVisual(w, id, visual, ready = null) {
  const o = w.structures?.get?.(id)?.object3d;
  if (!o || !visual) return false;
  for (const c of o.children) c.visible = false;
  o.visible = true; // the level prisms' placeholders were hidden whole
  o.updateMatrixWorld(true);
  visual.applyMatrix4(o.matrixWorld.clone().invert());
  visual.name = `m21art:${id}`;
  o.add(visual);
  o.userData.m21Art = true;
  o.userData.artSwapped = true; // (Game.loadMission measures its standing visuals again on this art)
  if (ready) o.userData.artReady = ready;
  return true;
}

/** Facade spans of the N range (local u, rot 0) buried by what stands against it: T_nw (y 7), the N stair tower. */
function rangeHidden(m, r) {
  const out = [];
  for (const s of m.structures || []) {
    if (s.id === 't_nw') { const xs = s.points.map((p) => p[0]); out.push([Math.min(...xs) - r.x, Math.max(...xs) - r.x, s.h]); }
    if (s.id === 'blk_n') out.push([s.x - s.w / 2 - r.x, s.x + s.w / 2 - r.x, s.h]);
  }
  return out;
}

const inPoly = (p, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
/** Gate bodies (local rects) and the levels a curtain runs into: its ends stop at their faces (no buried masonry). */
function bodiesOf(m) {
  const gates = (m.structures || []).filter((s) => s.type === 'castle_gate').map((s) => ({ s, c: Math.cos(s.rot), n: Math.sin(s.rot) }));
  const levels = (m.structures || []).filter((s) => s.type === 'cliff' && /^t_(n|ne)$/.test(s.id || '')).map((s) => s.points);
  return (p) => gates.some(({ s, c, n }) => { const dx = p[0] - s.x, dz = p[1] - s.z, u = dx * c + dz * n, v = -dx * n + dz * c; return Math.abs(u) < s.w / 2 - 0.15 && Math.abs(v) < s.d / 2 + 2.5; })
    || levels.some((poly) => inPoly(p, poly));
}
/** Pull the two ends of a polyline back along their segments until they leave `inside` (0.05 m steps).
 * `seat`: extra penetration past the rect for an end that was trimmed (a tilted wall's end face is diagonal
 * to the gate face, so stopping its centreline at the rect leaves both corners out — the seat buries the
 * whole end face; an aligned wall's end face is parallel to the face and needs none). Only ends with t > 0
 * (actually inside a body) get it; t may go negative, extrapolating the end past its raw point. */
function trimEnds(points, inside, seat = 0) {
  const pts = points.map((q) => q.slice());
  for (const [i, j] of [[0, 1], [pts.length - 1, pts.length - 2]]) {
    const a = pts[i], b = pts[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = 0;
    while (t < L * 0.9 && inside([a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L])) t += 0.05;
    if (t > 0) t -= seat;
    pts[i] = [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
  }
  return pts;
}

/** Curtain stretches (castle_wall with a crenellated variant) and the crag wall under the HQ terrace. */
/**
 * The drawn curtain without its parapet and merlons where a flanking D tower stands astride the wall's line (the tower's
 * body would cut them: art intersection audit) and without its walk's top over the water gate (two coplanar floors):
 * those triangles are collapsed in a drawn copy; gameplay keeps measuring the built geometry (engine/gameplay-geometry.js),
 * so nothing a walker stands on, hides behind or sees past moves.
 */
/** The landing at a moat bridge's outer end: from this far past the bridge's length (the deck's planks end 0.58 m past
 *  it) to this far (art/m21-castle.js bridgeEnds; the approach roads' drawn centre lines start at its outer edge). */
export const BRIDGE_LANDING = [0.6, 1.5];
/**
 * The gatehouse a moat bridge's gate (−u) end runs into: the bridge's axis along the gate's passage. uFace: the bridge u
 * of the gate's outer face; uApron: of the passage floor's outer edge (castle-kit buildTwinGatehouse: 0.3 m out).
 */
export function bridgeGate(m, b) {
  const c = Math.cos(b.rot ?? 0), sn = Math.sin(b.rot ?? 0);
  for (const g of m.structures || []) {
    if (g.type !== 'castle_gate' || /inner/.test(g.variant || '')) continue;
    const nx = -Math.sin(g.rot ?? 0), nz = Math.cos(g.rot ?? 0);
    if (c * nx + sn * nz < 0.99) continue;
    const bw = (b.x - g.x) * nx + (b.z - g.z) * nz, bu = (b.x - g.x) * Math.cos(g.rot ?? 0) + (b.z - g.z) * Math.sin(g.rot ?? 0);
    if (Math.abs(bu) > 0.5 || bw - b.w / 2 > g.d / 2 + 0.5) continue;
    return { gate: g, uFace: g.d / 2 - bw, uApron: g.d / 2 + 0.3 - bw, passage: 4.5 };
  }
  return null;
}
/** Draw `drawn` in place of the built group `g` mesh for mesh (same materials), gameplay measuring `g`'s geometry
 *  (engine/gameplay-geometry.js): a visual refinement that moves nothing a unit stands on, sees past or bumps into. */
function drawAs(g, drawn) {
  const by = new Map();
  drawn.traverse((d) => { if (d.isMesh) by.set(d.name, d); });
  g.traverse((mesh) => {
    const d = mesh.isMesh && by.get(mesh.name);
    if (!d) return;
    setGameplayGeometry(d.geometry, mesh.geometry);
    mesh.geometry = d.geometry;
  });
}
/** How far inside a D tower's shaft the curtain's parapet is cut (m), and the shortest box cut there rather than dropped
 *  or kept whole by its centre (a merlon, its coping stone, a parapet bay: m; the corbels and slits keep their centres). */
const TOWER_CUT_IN = 0.06, CUT_BOX_MIN = 1.0;
/**
 * The merlons beside a D tower (no slot narrower than a crenel between a merlon and the tower — review 2026-12-09: 0.10
 * and 0.19 m slots by d1 and d4, a 0.10 m sliver by d6): `reach`, a merlon the tower's cut misses by less (m: a slot
 * under ~0.38 m) runs on into the tower; `minPiece`, one the cut leaves shorter (m, 6 cm of it in the tower) is widened
 * to it over the crenel beside it. (An object: tests/unit/m21-tower-shells builds the castle without them as control.)
 */
export const MERLON_RULES = { reach: 0.44, minPiece: 0.36 };
const inPolyXZ = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
function dropInside(g, cuts, h, tops, outerSide = () => true, merlonCuts = []) {
  g.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const orig = mesh.geometry, pos = orig.attributes.position, idx = orig.index;
    if (idx) return; // (castle-kit meshes are triangle soups)
    let hit = false;
    const out = pos.array.slice();
    // a small box (castle-kit segBox / box: 10 triangles on 8 corners — a merlon, a coping stone, a corbel) is kept or
    // dropped whole: decided triangle by triangle, a merlon astride a tower's edge was left as an open wedge (review
    // 2026-11-11)
    const boxAt = (t) => {
      if (t + 30 > pos.count) return null;
      const keys = new Set();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let v = t; v < t + 30; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        keys.add(`${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`);
        if (keys.size > 8) return null;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      return keys.size === 8 && Math.max(x1 - x0, z1 - z0) < 2.5 ? { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, ymin: y0, ymax: y1 } : null;
    };
    const pieces = [];
    for (let t = 0; t < pos.count; t += 3) {
      // (a long box — a stretch's parapet, coping, string course or kerb — is cut where the tower stands, its parts outside
      // the cut kept whole: dropping the triangles whose middles fell in the cut left it an open shell, seen into from the
      // walk and through its culled far faces — user 2026-12-06 "I still see through the Valhalla towers when looking from
      // behind"; art/castle-faces.js)
      // (`merlonCuts`: the corner bartizans, reaching the merlons and their copings only — cutLongBox `minY`)
      const lb = cutLongBox(pos, t, h, merlonCuts.length ? [...cuts, ...merlonCuts] : cuts, outerSide, { minLen: CUT_BOX_MIN, step: 0.01, merlonY: 1.15, reach: MERLON_RULES.reach, minPiece: MERLON_RULES.minPiece });
      if (lb) {
        for (let v = t; v < t + 30; v++) { out[v * 3] = pos.getX(t); out[v * 3 + 1] = -60; out[v * 3 + 2] = pos.getZ(t); }
        pieces.push(...lb.pieces);
        hit = true;
        t += 27;
        continue;
      }
      const b = boxAt(t);
      if (b) {
        const drop = b.ymin > h - 1.5 && b.ymax > h - 1.3 && cuts.some((c) => Math.hypot(b.cx - c.x, b.cz - c.z) < c.r) && outerSide(b.cx, b.cz);
        if (drop) { for (let v = t; v < t + 30; v++) { out[v * 3] = b.cx; out[v * 3 + 1] = -60; out[v * 3 + 2] = b.cz; } hit = true; }
        t += 27; // (the loop adds the last 3)
        continue;
      }
      let cx = 0, cz = 0, ymin = Infinity, ymax = -Infinity;
      for (let k = 0; k < 3; k++) { const y = pos.getY(t + k); cx += pos.getX(t + k) / 3; cz += pos.getZ(t + k) / 3; ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
      // (the parapet, its merlons and coping, and the corbel table and string course under it: everything the tower's
      // body would cut, from 1.5 m under the walk up; the walk's own top and the inner kerb stay)
      const parapet = ymin > h - 1.5 && ymax > h - 1.3 && !(Math.abs(ymin - h) < 0.01 && Math.abs(ymax - h) < 0.01) && cuts.some((c) => Math.hypot(cx - c.x, cz - c.z) < c.r) && outerSide(cx, cz);
      const inTop = (q) => (q.poly ? inPolyXZ(cx, cz, q.poly) : cx > q.x0 && cx < q.x1 && cz > q.z0 && cz < q.z1);
      const top = Math.abs(ymin - h) < 0.01 && Math.abs(ymax - h) < 0.01 && tops.some(inTop);
      if (!parapet && !top) continue;
      for (let k = 0; k < 3; k++) { out[(t + k) * 3] = cx; out[(t + k) * 3 + 1] = -60; out[(t + k) * 3 + 2] = cz; }
      hit = true;
    }
    if (!hit) return;
    if (pieces.length) { mesh.geometry = withPieces(orig, out, pieces); return; }
    const drawn = orig.clone();
    drawn.setAttribute('position', new THREE.BufferAttribute(out, 3));
    drawn.computeBoundingSphere();
    setGameplayGeometry(drawn, gameplayGeometry(orig));
    mesh.geometry = drawn;
  });
}

function* curtains(w, m) {
  let n = 0;
  const inside = bodiesOf(m);
  // the D towers' bodies over the curtains' outer edges (towerPlan: the arc centre on the outer face): the parapet is cut
  // 6 cm inside the tower's shaft and flanks (r), so it runs up to the body and into it — user 2026-12-09 "Fix the gap in
  // between towers missing merlons / wall": the old cut (r + 0.9, merlons dropped whole round their centres) left 0.9-1.6
  // m of bare walk beside every D tower, both sides, the sun through the bay from the walk and no merlons from outside
  const towerCuts = towerPlan(m).filter((t) => t.kind === 'd').map((t) => { const [x, z] = t.F.at(t.u, 2.5); return { x, z, r: t.r - TOWER_CUT_IN }; });
  // the water gate's top (its own floor at the walk's height: the curtains' ends over it are not drawn twice)
  const waterTops = (m.structures || []).filter((s) => s.type === 'water_gate').map((s) => { const c = Math.abs(Math.cos(s.rot ?? 0)) > 0.5; const hw = (c ? s.w : s.d) / 2, hd = (c ? s.d : s.w) / 2; return { x0: s.x - hw, x1: s.x + hw, z0: s.z - hd, z1: s.z + hd }; });
  // (and the gatehouses' tops, where a curtain's walk runs onto the gate's own: the gate's floor is drawn there)
  for (const s of (m.structures || []).filter((q) => q.type === 'castle_gate' && !/inner/.test(q.variant || ''))) {
    const c = Math.cos(s.rot ?? 0), sn = Math.sin(s.rot ?? 0), pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [s.x + (a * s.w / 2) * c - (b * s.d / 2) * sn, s.z + (a * s.w / 2) * sn + (b * s.d / 2) * c]);
    // (an axis-aligned box inside the rotated rect would miss its corners: the rect's own test)
    waterTops.push({ poly: pts, x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity });
  }
  for (const s of m.structures || []) {
    if (due()) yield;
    if (s.type !== 'castle_wall' || !s.points) continue;
    const crag = /crag/.test(s.variant || '');
    // (the crag wall's walk top would sit exactly on the HQ terrace's prism top
    // at y=13 where the wall crosses the terrace's S edge — the climb landing
    // z-fights there. Lift the whole crag wall 1 cm: its walk lands at 13.01,
    // 1 cm off the prism top, 4 mm above the terrace gutter (13.006) and 5 mm
    // below the lowest flag slab (13.015) — the only slot that clears all three.)
    const pts = crag ? s.points : trimEnds(s.points, inside, s.gateSeat ?? 0);
    const projected = crag?[]:bartizanCuts(pts, (s.width ?? 5) / 2, s.h ?? 7);
    const o = {
      seed: s.id, width: s.width ?? 5, h: (s.h ?? 7) + (crag ? 0.01 : 0), inside: crag ? [s.points[0][0], 60] : CASTLE_INSIDE,
      base: crag ? 0 : -1.6, talus: crag ? 0.6 : 1.1, bartizans: !crag, splitParapet: s.splitParapet, parapetOut: s.parapetOut, parapetKerb: s.parapetKerb, kerbGaps: s.kerbGaps,
      // Arrow loops belong to the exposed portion of a wall. Don't
      // cut freestanding dressings at a merlon clipped by a D tower.
      buried: (x,z,r) => towerCuts.some(c => Math.hypot(c.x-x,c.z-z) < c.r+TOWER_CUT_IN+r)
        || r>1 && projected.some(c => Math.hypot(c.x-x,c.z-z)<c.r+r),
      gaps: crag ? [[15, 79, 2.2]] : [], name: `curtain:${s.id}`,
    };
    const v = faced(() => {
      if (crag) return buildCurtain(pts, o);
      // (built into one Geo with its parapet over a water gate: the same meshes, tones and weathering — waterGateSpan)
      const G = new Geo(o.seed);
      buildCurtain(pts, { ...o, G });
      if (PARAPET_CLOSERS.waterGate) waterGateSpan(G, m, s, pts);
      return G.build(o.name, { ground: 0 });
    });
    if (!crag) {
      // (the outer half of this wall only: its inner kerb and walk edge stay whole)
      const segs = s.points.slice(0, -1).map((p, k) => segFrame(p, s.points[k + 1], CASTLE_INSIDE));
      const outerSide = (x, z) => { let best = null, bd = Infinity; for (const F of segs) { const dx = x - F.at(0, 0)[0], dz = z - F.at(0, 0)[1], u = dx * F.t[0] + dz * F.t[1], w = dx * F.n[0] + dz * F.n[1]; const d = u < 0 ? -u : u > F.L ? u - F.L : 0; if (d < bd) { bd = d; best = w; } } return best == null || best > 0.6; };
      dropInside(v, towerCuts, s.h ?? 7, waterTops, outerSide, PARAPET_CLOSERS.bartizans ? projected : []);
      if (PARAPET_CLOSERS.bonds) bondCurtain(v, s, pts, s.h ?? 7);
    }
    if (swapVisual(w, s.id, v)) n++;
  }
  const J = curtainEnds(m, inside);
  if (J) w.scene.add(J);
  return n;
}

/**
 * The closers of the curtains' last parapet gaps (user 2026-12-09 "Fix the gap in between towers missing merlons / wall",
 * after the D towers): `waterGate`, the parapet carried on over the water gate (waterGateSpan, measured with its
 * curtain); `bartizans`, a merlon stopping a slot short of a corner bartizan run on into it (bartizanCuts); `bonds`, a
 * curtain's start, or a merlon at a joint, run on or back to no slot (bondCurtain, CURTAIN_BONDS, and links()' stair
 * top closers, STAIR_TOP_CLOSE: drawn only). An object: tests/unit/m21-tower-shells builds the castle without them as
 * the control (the gaps master had are caught).
 */
export const PARAPET_CLOSERS = { waterGate: true, bartizans: true, bonds: true };

/** The merlon rhythm of buildCurtain on segment F (index k of its wall): the first merlon's u it does not lay (the
 *  next one past its last: it lays u = e0 + 0.6 + (mL + mG) j while u + mL < e1 - 0.3, e1 = F.L at the wall's end). */
function nextMerlonU(F, k, half) {
  let u = (k > 0 ? -half * 0.6 : 0) + 0.6;
  while (u + 1.45 < F.L - 0.3) u += 1.45 + 0.75;
  return u;
}

/**
 * Where a wall's last segment runs onto a water gate's top: the segment's frame F, its index k, and the u of the gate's
 * far face along it (E1; the near one is F.L, where the wall ends). The next wall starts there (cw_e1 → cw_e2).
 */
function gateSpan(m, pts) {
  const k = pts.length - 2, F = segFrame(pts[k], pts[k + 1], CASTLE_INSIDE), [px, pz] = pts[k + 1];
  for (const g of (m.structures || []).filter((q) => q.type === 'water_gate')) {
    const c = Math.abs(Math.cos(g.rot ?? 0)) > 0.5, hw = (c ? g.w : g.d) / 2, hd = (c ? g.d : g.w) / 2;
    if (Math.abs(px - g.x) > hw + 1e-3 || Math.abs(pz - g.z) > hd + 1e-3) continue; // (the wall's end on the gate's face)
    const exit = (p, t, c0, half) => (t > 1e-9 ? (c0 + half - p) / t : t < -1e-9 ? (c0 - half - p) / t : Infinity);
    const span = Math.min(exit(px, F.t[0], g.x, hw), exit(pz, F.t[1], g.z, hd));
    if (!(span > 0.5 && span < 10)) continue;
    const [qx, qz] = F.at(F.L + span, 0), next = (m.structures || []).find((q) => q.type === 'castle_wall' && q.points && Math.hypot(q.points[0][0] - qx, q.points[0][1] - qz) < 0.05);
    return { F, k, E1: F.L + span, next };
  }
  return null;
}

/**
 * The curtain's parapet over the water gate (user 2026-12-09 "Fix the gap in between towers missing merlons / wall"):
 * cw_e1's walk ends on the gate's N face (z 83.6), cw_e2's starts on its S face (z 80.9); the gate's 2.7 m between them
 * — its flagged top, the plank P_wg across it — had no parapet, coping or merlons on either face, and from outside the
 * parapet line stopped at both curtain ends, a bare notch down to the walk. The wall running onto the gate carries its
 * parapet on over it as buildCurtain lays it, into its own Geo (the same meshes, tones and weathering run on): the
 * string course, the corbels at their 1.1 m rhythm, the projecting parapet and its coping, the merlons at the curtain's
 * rhythm (curtainEnds lays the one astride the gate's face, drawn only, as at every curtain end), and on the bailey
 * face the low kerb the walks either side have (a wall walk open to the bailey: no inner parapet). It runs into the
 * next curtain's start, whose parapet stands 0.33 m further out (cw_e2's parapetOut): the step falls in a crenel, end
 * to end with no face shared. Measured with its curtain, as the curtains' parapets are (gameplay: the gate's cells are
 * its gate_control's — shut, a wall; open, the channel —, the walk over it the plank link; the parapet overhead there).
 */
function waterGateSpan(G, m, s, pts) {
  const g = gateSpan(m, pts);
  if (!g) return 0;
  const { F, k, E1 } = g, E0 = F.L, R = G.R;
  const half = (s.width ?? 5) / 2, h = s.h ?? 7, pTop = h + 1.1, mTop = h + 1.95, pOut = s.parapetOut ?? 0, mL = 1.45, mG = 0.75;
  // (the long courses' end faces: none where the curtains' own ends close them — the same section, face to face; at
  // the next wall's start only its part the next parapet leaves open (the step), from the walk up: no face in the plane
  // of the gate's own N and S faces, which the curtains' ends bury)
  const pOut2 = g.next?.parapetOut ?? pOut, step = (w0, w1, d) => (d > 0 ? [w0, Math.min(w1, w0 + d)] : [Math.max(w0, w1 + d), w1]);
  spanBox(G, 'dressed', F, E0, E1, half - 0.05, half + 0.12, h - 1.45, h - 1.25, 1.0); // the string course
  // the corbels: buildCurtain's run (u = e0 + 0.45 + 1.1 j while u < e1 - 0.2) on to the next wall's first
  let u = (k > 0 ? -half * 0.6 : 0) + 0.45;
  while (u < E0 - 0.2) u += 1.1;
  for (; u < E1 - 0.2; u += 1.1) segBox(G, 'dressed', F, u - 0.17, u + 0.17, half - 0.1, half + 0.32 + pOut, h - 0.75, h - 0.05, 0.96, { taperOut: -0.25 });
  // the parapet (its top under the coping) and its coping
  const dp = pOut2 - pOut;
  spanBox(G, 'ashlar', F, E0, E1, half - 0.35 + pOut, half + 0.32 + pOut, h - 0.08, pTop, 0.98, { top: false, end: dp ? [...step(half - 0.35 + pOut, half + 0.32 + pOut, dp), h, pTop] : false });
  spanBox(G, 'dressed', F, E0, E1, half - 0.42 + pOut, half + 0.38 + pOut, pTop, pTop + 0.1, 1.05, { end: dp ? [...step(half - 0.42 + pOut, half + 0.38 + pOut, dp), pTop, pTop + 0.1] : false });
  let n = 0;
  for (u = nextMerlonU(F, k, half); u < E1 - 0.5; u += mL + mG) {
    if (u < E0) continue; // (astride the gate's face: curtainEnds)
    const u1 = Math.min(u + mL, E1 - 0.02), tn = 0.94 + R() * 0.1;
    segBox(G, 'ashlar', F, u, u1, half - 0.33 + pOut, half + 0.3 + pOut, pTop + 0.1, mTop, tn);
    segBox(G, 'dressed', F, u - 0.04, Math.min(u1 + 0.04, E1 - 0.01), half - 0.37 + pOut, half + 0.34 + pOut, mTop, mTop + 0.1, 1.04);
    if (R() < 0.45) segBox(G, 'iron', F, (u + u1) / 2 - 0.05, (u + u1) / 2 + 0.05, half + 0.3 + pOut, half + 0.32 + pOut, pTop + 0.2, mTop - 0.2, 0.12);
    n++;
  }
  // the bailey face's kerb (its foot 1.5 cm down in the gate's flags: no face in their plane)
  spanBox(G, 'dressed', F, E0, E1, -half - 0.05, -half + 0.3, h - 0.015, h + 0.12, 1.0);
  return n;
}

/**
 * segBox's box (u0..u1 along F, w0..w1 across, y0..y1; no bottom) with its end faces drawn only as `start` / `end` say:
 * false (default: the neighbour's own end closes it, face to face), true (whole) or [w0, w1, y0, y1] (that part only);
 * `top` false: no top face.
 */
function spanBox(G, mat, F, u0, u1, w0, w1, y0, y1, tone = 1, { start = false, end = false, top = true } = {}) {
  const P = (u, w, y) => { const [x, z] = F.at(u, w); return [x, y, z]; };
  const face = (A, B, C, D, o) => { // quad A B C D (a ring) turned to face o
    const e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], f = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] > 0) G.quad(mat, A, B, C, D, tone); else G.quad(mat, A, D, C, B, tone);
  };
  if (top) face(P(u0, w0, y1), P(u0, w1, y1), P(u1, w1, y1), P(u1, w0, y1), [0, 1, 0]);
  face(P(u0, w0, y0), P(u1, w0, y0), P(u1, w0, y1), P(u0, w0, y1), [-F.n[0], 0, -F.n[1]]);
  face(P(u0, w1, y0), P(u1, w1, y0), P(u1, w1, y1), P(u0, w1, y1), [F.n[0], 0, F.n[1]]);
  for (const [u, c, s] of [[u0, start, -1], [u1, end, 1]]) {
    if (!c) continue;
    const [a, b, ya, yb] = c === true ? [w0, w1, y0, y1] : c;
    face(P(u, a, ya), P(u, b, ya), P(u, b, yb), P(u, a, yb), [s * F.t[0], 0, s * F.t[1]]);
  }
}

/** The corner bartizans buildCurtain hangs on a wall's angles (turn > 0.2, r 1.45, half + 0.6 out along the bisector),
 *  as run-on cuts for its merlons and their copings (cutLongBox `runOn`, `minY`): one stopping short of the shaft by less
 *  than MERLON_RULES.reach runs on into it, 6 cm inside its round face as at a D tower (cw_e2's at (139, 50): a 0.18 m
 *  slot); those already running into it are kept as built. */
function bartizanCuts(pts, half, h) {
  const out = [];
  for (let k = 0; k + 2 < pts.length; k++) {
    const F = segFrame(pts[k], pts[k + 1], CASTLE_INSIDE), F2 = segFrame(pts[k + 1], pts[k + 2], CASTLE_INSIDE);
    if (Math.abs(F.t[0] * F2.t[1] - F.t[1] * F2.t[0]) <= 0.2) continue;
    const nx = F.n[0] + F2.n[0], nz = F.n[1] + F2.n[1], nl = Math.hypot(nx, nz) || 1;
    out.push({ x: pts[k + 1][0] + (nx / nl) * (half + 0.6), z: pts[k + 1][1] + (nz / nl) * (half + 0.6), r: 1.45 - TOWER_CUT_IN, minY: h + 1.15, runOn: true });
  }
  return out;
}

/**
 * Drawn-only bonds of a curtain's parapet (gameplay measures the curtain as built: what each closes is no gap in the
 * 0.5 m grid, the walk solid there — user 2026-12-09 "Fix the gap in between towers missing merlons / wall"):
 *  - `start` (m): cw_sw met the SW bastion's diagonal face 1-9 cm short of it (the face's batter; 4 cm at the parapet
 *    wall, 10 cm at the merlons', the sky through it from outside): the wall's start from 6 m up — its core's top, walk,
 *    parapet, coping, kerb — runs on 0.1 m, 5 cm into the face at the coping (links() closes the stair top beside it);
 *  - `merlons` [[seg, 'start'|'end', u, du]]: the merlon (and its coping stone) of segment seg starting / ending at u
 *    moved by du along it, or dropped ('drop'): at cw_e2's 4° bend (134, 46) the two segments' merlon rows overlap, two
 *    merlons astride the joint in one 2.1 m corner merlon (their copings in one plane) with a 0.33 m slot either side
 *    (0.25 m at the copings); seg 1's is dropped, seg 2's starts 0.18 m later (crenels 0.52 and 0.75 m).
 */
const CURTAIN_BONDS = { cw_sw: { start: 0.1 }, cw_e2: { merlons: [[1, 'end', 7.15, 'drop'], [2, 'start', -0.9, 0.18]] } };
function bondCurtain(v, s, pts, h) {
  const b = CURTAIN_BONDS[s.id];
  if (!b) return;
  const frames = pts.slice(0, -1).map((p, k) => segFrame(p, pts[k + 1], CASTLE_INSIDE));
  const uOf = (F, x, z) => { const o = F.at(0, 0); return (x - o[0]) * F.t[0] + (z - o[1]) * F.t[1]; };
  v.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const P = mesh.geometry.attributes.position, moves = new Map();
    if (b.start) {
      // (from 6 m up — the slot's height, the batter closing it below: the core's end leans 0.8°, its foot and the
      // talus, cordon and string course where they were; no longer a crossing with the bastion's face than needs be)
      const F = frames[0];
      for (let i = 0; i < P.count; i++) if (P.getY(i) >= 6 && Math.abs(uOf(F, P.getX(i), P.getZ(i))) < 2e-3) moves.set(i, [-b.start * F.t[0], -b.start * F.t[1]]);
    }
    for (const [k, which, u0, du] of b.merlons || []) {
      const F = frames[k];
      for (let t = 0; t + 30 <= P.count; t += 3) {
        // (the cheap tests first: in the merlon band, ending at u, as long as a merlon)
        let y0 = Infinity, lo = Infinity, hi = -Infinity;
        for (let i = t; i < t + 30; i++) { y0 = Math.min(y0, P.getY(i)); const u = uOf(F, P.getX(i), P.getZ(i)); lo = Math.min(lo, u); hi = Math.max(hi, u); }
        if (y0 < h + 1.15 || hi - lo < 1.0 || Math.abs((which === 'end' ? hi : lo) - u0) > 0.06) continue;
        const keys = new Map();
        for (let i = t; i < t + 30 && keys.size <= 8; i++) keys.set(`${Math.round(P.getX(i) * 1e3)},${Math.round(P.getY(i) * 1e3)},${Math.round(P.getZ(i) * 1e3)}`, [P.getX(i), P.getZ(i)]);
        if (keys.size !== 8) continue;
        // (along this segment, not the neighbour's 4° off: the corners' principal direction in plan)
        const C = [...keys.values()], mx = C.reduce((q, p) => q + p[0], 0) / 8, mz = C.reduce((q, p) => q + p[1], 0) / 8;
        let sxx = 0, sxz = 0, szz = 0;
        for (const p of C) { const dx = p[0] - mx, dz = p[1] - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
        const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
        if (Math.abs(Math.cos(ang) * F.t[0] + Math.sin(ang) * F.t[1]) < 0.9995) continue;
        const end = which === 'end' ? hi : lo;
        for (let i = t; i < t + 30; i++) {
          if (du === 'drop') moves.set(i, [P.getX(t) - P.getX(i), P.getZ(t) - P.getZ(i), -60]); // (collapsed, as dropInside)
          else if (Math.abs(uOf(F, P.getX(i), P.getZ(i)) - end) < 1e-3) moves.set(i, [du * F.t[0], du * F.t[1]]);
        }
        t += 27;
      }
    }
    if (!moves.size) return;
    let geo = mesh.geometry;
    if (!hasGameplayGeometry(geo)) { const d = geo.clone(); setGameplayGeometry(d, geo); geo = d; mesh.geometry = d; }
    const Q = geo.attributes.position;
    for (const [i, [dx, dz, y]] of moves) Q.setXYZ(i, Q.getX(i) + dx, y ?? Q.getY(i), Q.getZ(i) + dz);
    Q.needsUpdate = true;
    geo.computeBoundingSphere();
  });
}

/**
 * Where a curtain's drawn end stops short of what it meets (user 2026-12-09 "Fix the gap in between towers missing
 * merlons / wall"; scenery: added to the scene, never measured — gameplay keeps the curtains as built):
 *  - its merlon rhythm runs on to the end: a curtain trimmed at a gatehouse or the water gate ended its merlons up to
 *    2.5 m short of the end (buildCurtain lays a merlon only where a whole one ends 0.3 m before it: 1.8 m bare by the
 *    SE gatehouse, 1.25 m by the water gate); the next merlon of the rhythm is laid, cut 2 cm short of the end (on the
 *    water gate, whole: the wall's parapet runs on over the gate, waterGateSpan);
 *  - cw_e2 runs on into the N range's rampart (T_n): trimmed where its centreline met T_n's S_ne3 landing, its outer
 *    half stopped 1-3 m short of T_n's E face — a wedge open from the walk to the ground (the moat seen through it) by
 *    the NE round tower, where gameplay has the walk (its walkway strip). Its drawn run goes on to u `to` of its last
 *    segment, into T_n (the rampart's own parapet closes the corner above: castle() edges).
 */
const CURTAIN_END_RUN = { cw_e2: { to: 38.4 } };
function curtainEnds(m, inside) {
  const G = new Geo(seedKey('m21:curtain-ends')), out = new THREE.Group();
  out.name = 'm21art:curtain-ends';
  const mL = 1.45, mG = 0.75, half = 2.5;
  for (const s of m.structures || []) {
    if (s.type !== 'castle_wall' || !s.points || /crag/.test(s.variant || '')) continue;
    const pts = trimEnds(s.points, inside, s.gateSeat ?? 0), k = pts.length - 2, F = segFrame(pts[k], pts[k + 1], CASTLE_INSIDE);
    const h = s.h ?? 7, pTop = h + 1.1, mTop = h + 1.95, pOut = s.parapetOut ?? 0, e0 = k > 0 ? -half * 0.6 : 0;
    // (a wall running onto the water gate: its rhythm runs on over the gate — the merlon astride the gate's face here, the
    // rest with the gate's parapet, measured: waterGateSpan)
    const span = PARAPET_CLOSERS.waterGate ? gateSpan(m, pts) : null;
    const run = CURTAIN_END_RUN[s.id], E = run ? run.to : span ? span.E1 : F.L;
    if (run) {
      // (the wall run on from the drawn end, as buildCurtain builds it, its own merlons left to the rhythm below)
      const [x0, z0] = F.at(F.L, 0), [x1, z1] = F.at(run.to, 0);
      out.add(buildCurtain([[x0, z0], [x1, z1]], {
        seed: `${s.id}:end`, width: s.width ?? 5, h, inside: CASTLE_INSIDE, base: -1.6, talus: 1.1, bartizans: false,
        parapetOut: s.parapetOut, parapetKerb: s.parapetKerb, gaps: [[(x0 + x1) / 2, (z0 + z1) / 2, 50]], name: `m21art:curtain-end:${s.id}`,
      }));
    }
    // the merlons buildCurtain laid on this segment: u = e0 + 0.6 + (mL + mG) j while u + mL < F.L - 0.3
    let u = e0 + 0.6;
    while (u + mL < F.L - 0.3) u += mL + mG;
    if (E - u < 0.5 || E - (u - mG) < mG + 0.15) continue; // (the bare end no wider than a crenel: as built)
    for (; u < E - 0.5 && !(span && u >= F.L); u += mL + mG) {
      const u1 = Math.min(u + mL, E - 0.02);
      segBox(G, 'ashlar', F, u, u1, half - 0.33 + pOut, half + 0.3 + pOut, pTop + 0.1, mTop, 0.99);
      segBox(G, 'dressed', F, u - 0.04, Math.min(u1 + 0.04, E - 0.01), half - 0.37 + pOut, half + 0.34 + pOut, mTop, mTop + 0.1, 1.04);
    }
  }
  const g = G.build('m21art:curtain-ends:merlons', { ground: 0 });
  if (g.children.length) out.add(g);
  return out.children.length ? out : null;
}

/** Plan rects of the solid bodies the terraces abut (the château, its wing, the N range): no doubled faces.
 * Only bodies whose walls genuinely run from the ground (baseY at/below grade: the N range, baseY 0) skip a terrace
 * face — the château and its wing sit ON the HQ terrace (baseY 13), so their walls start at the terrace top and
 * skipping the face below them leaves the terrace's whole N side open from the ground to y=13 (user 2026-11-15:
 * "under the building with windows it looks void and you can see through the boulders" — the flat grey strip under
 * the HQ is the bare ground seen through those missing faces, into the hollow terrace shell). */
function bodyRects(m) {
  return (m.structures || []).filter((s) => ['hq', 'hq_wing', 'n_range'].includes(s.id) && (s.baseY ?? 0) <= 0.5).map((s) => [s.x - s.w / 2, s.z - s.d / 2, s.x + s.w / 2, s.z + s.d / 2]);
}

/** Where the mission's ladders, stairs and climbs cross a parapet strip (their middle inside it): [[x, z], …]. */
function waysOver(m, poly) {
  const ways = [...(m.ladders || []).map((l) => ({ p: [l.x, l.z], q: [l.top[0], l.top[1]], stairs: l.kind === 'stairs' })), ...(m.climbLinks || []).map((c) => ({ p: [c.a[0], c.a[1]], q: [c.b[0], c.b[1]], stairs: false }))];
  const out = [];
  for (const { p, q, stairs } of ways) {
    // a stair's centreline can stop just short of the strip while its width crosses it (S_sw, user 2026-11-17:
    // centreline top 0.04 m short, tread edge 0.64 m inside) — sample the tread edges too, so the crossing is
    // found and centred on the flight; ladders and climbs keep the centreline (their width is the line itself)
    const lines = [[p, q]];
    if (stairs) {
      const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, nx = (-dz / L) * 0.9, nz = (dx / L) * 0.9;
      lines.push([[p[0] + nx, p[1] + nz], [q[0] + nx, q[1] + nz]], [[p[0] - nx, p[1] - nz], [q[0] - nx, q[1] - nz]]);
    }
    let sx = 0, sz = 0, n = 0;
    for (const [a, b] of lines) for (let k = 0; k <= 80; k++) { const t = k / 80, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (inPoly([x, z], poly)) { sx += x; sz += z; n++; } }
    if (n) out.push([sx / n, sz / n]);
  }
  return out;
}

/** Where a stair flight's swept width (treads ±0.9, cheeks/coping ±1.24) crosses a parapet strip: the inside
 * samples per stair, one group per crossing — buildParapet cuts the whole parapet through there (o.through). */
function stairsOver(m, poly) {
  const out = [];
  for (const l of (m.ladders || []).filter((x) => x.kind === 'stairs')) {
    const a = [l.x, l.z], b = [l.top[0], l.top[1]];
    const F = segFrame(a, b, null), pts = [];
    for (let u = 0; u <= F.L; u += 0.1) for (let w = -1.24; w <= 1.24; w += 0.1) { const [x, z] = F.at(u, w); if (inPoly([x, z], poly)) pts.push([+x.toFixed(2), +z.toFixed(2)]); }
    if (pts.length) out.push(pts);
  }
  return out;
}

/** The raised levels (`cliff` ids t_*): masonry terraces; the 1-cell parapet strips: balustrades / crenels. */
function* levels(w, m) {
  let n = 0;
  for (const s of m.structures || []) {
    if (due()) yield;
    if (s.type !== 'cliff' || !/^t_/.test(s.id || '')) continue;
    let v;
    // parapet strips stand PARAPET_H (1.4 m) above their level; the forecourt screen (t_par_hq_b*) BALUSTRADE_H, a solid
    // wall (it hides a man on his feet: open work would show what the guards cannot see); gaps where a way crosses
    // (t_par_sw_s, user 2026-11-22: the parapet opened ~3.9 m for a 2.4 m stair — the exit through-cut
    // (exitOver, removed 17106856) cleared merlons 2 m past the top tread, past where the flight is. The cut
    // is now only the stairsOver overlap region, so the wall opens only where the stair is. User 2026-11-23:
    // the visible strip itself now starts at the stair gap (x 33.03) — and the west stub was removed entirely
    // (clean removal, user 2026-11-23), so there is no merlon cut to keep here; the perpendicular jog return stays
    // untouched, per the user's "leave the other perpendicular wall untouched".)
    if (/^t_par/.test(s.id)) { const screen = /_hq_b/.test(s.id); v = buildParapet(s.points, s.h - (screen ? BALUSTRADE_H : PARAPET_H), s.h, { seed: s.id, style: 'crenel', gaps: waysOver(m, s.points), through: stairsOver(m, s.points) }); }
    else v = buildTerrace(s.points, s.h, { seed: s.id, top: s.id === 't_hq' ? 'setts' : 'flags', skip: bodyRects(m), dressing: s.dressing });
    if (swapVisual(w, s.id, v)) n++;
  }
  return n;
}

/** The SW and SE gatehouses (twin towers, tops on the wall walk). */
function* gates(w, m) {
  let n = 0;
  for (const s of m.structures || []) {
    if (due()) yield;
    if (s.type !== 'castle_gate') continue;
    if (/inner/.test(s.variant || '')) {
      // the tunnel between the gameplay towers (±w/3, w/3 wide); the W tower is T_wb's masonry (y 4)
      const t = s.w / 2 - s.w / 3;
      n += swapVisual(w, s.id, buildInnerGate({ x: s.x, z: s.z, rot: s.rot, d: s.d, tunnel: [-t, t], tower: [t + 0.1, s.w / 2], towerTop: s.h + 1.5, hallTop: s.h - 0.8, seed: s.id })) ? 1 : 0;
    } else if (/twin_tower/.test(s.variant || '')) n += swapVisual(w, s.id, buildTwinGatehouse({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, walkY: 7, seed: s.id, name: `gate:${s.id}`, innerInset: s.id === 'gh_sw' ? { west: 1.26 } : null, turretSpread: s.id === 'gh_sw' ? .438 : 1.02, sideMerlons: s.sideMerlons, sideParapet: s.sideParapet })) ? 1 : 0;
  }
  return n;
}

/** The HQ turret (round, crenellated deck), the N range, the stair towers. */
function* towers(w, m) {
  let n = 0;
  for (const s of m.structures || []) {
    if (due()) yield;
    let v = null;
    const y0 = s.baseY ?? 0;
    const dress = M21_DRESSING_BUILDERS[s.variant];
    if (dress) {
      const options = { ...s, y0: 0, seed: s.seed ?? s.id };
      v = s.variant === 'sandbag_point' ? faced(dress, options) : dress(options);
      v.position.y += y0;
    }
    else if (s.id === 'turret') v = buildRoundTower({ x: s.x, z: s.z, r: s.w / 2, y0: 13, deckY: s.deckY ?? s.h, door: Math.PI / 2, climb: 3 * Math.PI / 4, seed: s.id });
    else if (/castle_range/.test(s.variant || '')) v = faced(buildRange, { x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, h: s.h, roofed: false, hidden: rangeHidden(m, s), seed: s.id }); // T_n is its roof
    else if (/stair_(tower|block)/.test(s.variant || '')) v = buildStairTower({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, h: s.h, y0, shaft: s.shaft, seed: s.id });
    else if (s.variant === 'bartizan_round_decor') v = new Geo(s.id).build('bartizan'); // the curtain draws the S-corner bartizan
    else if (s.variant === 'chateau_wing') v = faced(buildWing, { x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, h: s.h, y0, faces: ['S', 'E'], seed: s.id });
    else if (s.variant === 'outhouse') v = buildOuthouse({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, seed: s.id });
    else if (/open_shed/.test(s.variant || '')) v = buildOpenShed({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, h: s.h, seed: s.id });
    else if (s.variant === 'house_turret_small') v = buildRoundTower({ x: s.x, z: s.z, r: s.w / 2, y0: 0, deckY: s.h - 1.5, door: Math.PI / 2, roof: 'cone', seed: s.id });
    else if (s.type === 'train_car') v = buildFieldWagon({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, h: s.h, covered: /covered/.test(s.variant || ''), shells: /shells/.test(s.variant || ''), seed: s.id });
    else if (s.variant === 'flak38_quad_towed') v = buildFlakTowed({ x: s.x, z: s.z, rot: s.rot ?? 0, seed: s.id });
    else if (s.variant === 'flak38_quad_round_emplacement') {
      const o = { x: s.x, z: s.z, r: s.r, h: s.h, y0, seed: s.id };
      v = buildFlakEmplacement(o);
      if (FLAK_DRAWN_AIM[s.id]) drawAs(v, buildFlakEmplacement({ ...o, ...FLAK_DRAWN_AIM[s.id] })); // (laid on the sky: drawn only)
    }
    else if (s.variant === 'towed_field_gun') v = buildFieldGun({ x: s.x, z: s.z, rot: s.rot ?? 0, y0, seed: s.id });
    else if (s.variant === 'target_board_bullseye') v = faced(buildRingTarget, { x: s.x, z: s.z, face: Math.PI / 2, w: s.w, seed: s.id }); // the firing line's ring target (faces S, the line)
    else if (s.variant === 'target_frame_silhouette') v = faced(buildTargetFrame, { x: s.x, z: s.z, rot: Math.atan2(89 - s.z, 104.5 - s.x) + Math.PI, w: s.w, h: s.h, seed: s.id }); // faces the bench
    else if (s.variant === 'bullet_stop_timber_sandbag') v = buildBulletStop(s.points, { h: s.h, width: s.width, seed: s.id });
    else if (s.type === 'searchlight') v = buildSearchlight({ x: s.x, z: s.z, rot: Math.atan2(s.z - 72, s.x - 88), elev: 0.3, y0, seed: s.id }); // aimed out over the walls
    else if (s.type === 'firing_range') v = faced(buildRangeBerm, { x: s.x, z: s.z, rot: s.rot ?? 0, w: s.w, d: s.d, h: s.h, cuts: crossingStops(m, s), seed: s.id });
    else if (s.type === 'lever') { const lb = buildLeverBox({ x: s.x, z: s.z, rot: s.rot ?? 0, seed: s.id }); v = lb.group; leverLamp(w, s, lb.lamp); }
    else if (s.type === 'well') v = buildWell({ x: s.x, z: s.z, r: s.r ?? 0.9, rot: s.rot ?? 0, seed: s.id });
    else if (s.type === 'bridge') {
      const o = { x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, lanterns: /lantern/.test(s.variant || ''), seed: s.id };
      v = buildMoatBridge(o);
      // (drawn: the deck stops at the gate's threshold, the railings at its face — the gameplay deck, measured as
      // built, runs on under the passage floor: two coplanar floors there before)
      const bg = bridgeGate(m, s);
      if (bg) drawAs(v, buildMoatBridge({ ...o, deckU0: bg.uApron, railU0: bg.uFace }));
    }
    else if (s.type === 'water_gate') v = buildWaterGate({ x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, top: 7, grateW: -s.d / 2 + 0.5, seed: s.id }); // outer face = −w (east)
    if (v && swapVisual(w, s.id, v)) n++;
  }
  return n;
}

/** Bullet-stop segments running through a rect structure (the range berm stops short of them on both sides). */
function crossingStops(m, r) {
  const c = Math.cos(r.rot ?? 0), sn = Math.sin(r.rot ?? 0);
  const inside = ([x, z]) => { const dx = x - r.x, dz = z - r.z; return Math.abs(dx * c + dz * sn) < r.w / 2 && Math.abs(-dx * sn + dz * c) < r.d / 2; };
  const out = [];
  for (const s of m.structures || []) {
    if (!/bullet_stop/.test(s.variant || '') || !s.points) continue;
    for (let k = 0; k + 1 < s.points.length; k++) {
      const [a, b] = [s.points[k], s.points[k + 1]];
      let hit = false;
      for (let t = 0; t <= 1.0001 && !hit; t += 0.05) hit = inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (hit) out.push([a, b, (s.width ?? 0.8) / 2 + 0.16]);
    }
  }
  return out;
}

/** The set-piece lever's flashing red glass (setpiece-device lamp) moved into the lever art's lamp housing; its
 *  placeholder post and box hidden (the blink keeps running on the same mesh). */
function leverLamp(w, s, at) {
  for (const it of w.interactables || []) {
    const g = it.object3d, lamp = g?.userData?.lamp;
    if (it.interactKind !== 'device' || !lamp || Math.hypot(it.x - s.x, it.z - s.z) > 1.5) continue;
    for (const ch of g.children) if (ch !== lamp) ch.visible = false;
    lamp.position.set(at[0] - g.position.x, at[1] - g.position.y, at[2] - g.position.z);
    lamp.scale.setScalar(0.85);
  }
}

/** The water gate's grating rides up (2.6 m) once the range lever opens it (set-piece `wg_ctl`). */
function animateWaterGate(w) {
  const o = w.structures?.get?.('water_gate')?.object3d, grate = o?.getObjectByName?.('grate');
  if (!grate) return;
  w.onBelTick((dt) => {
    const open = !!w.setpieces?.get?.('wg_ctl')?.open, to = open ? 2.6 : 0;
    if (grate.position.y !== to) grate.position.y = Math.abs(to - grate.position.y) < 0.02 ? to : grate.position.y + Math.sign(to - grate.position.y) * Math.min(Math.abs(to - grate.position.y), 0.9 * dt);
  });
}

/**
 * The two V2s (o2): the library's V2 on its Meillerwagen (tools/blender/military/scripts/v2_meillerwagen.py), fitted on
 * the trailer footprint; a hit swaps in the burnt-out wreck (building-props destroy hook).
 */
function* rockets(w, m) {
  let n = 0;
  for (const s of m.structures || []) {
    if (due()) yield;
    if (s.type !== 'v2_rocket') continue;
    const lib = libraryVisual('v2_rocket', { ...s, asset: s.id === 'v2b' ? 'v2_meillerwagen_b' : 'v2_meillerwagen' }, { theater: m.theater, missionId: m.id });
    if (!lib) continue;
    const o = w.structures?.get?.(s.id)?.object3d;
    if (swapVisual(w, s.id, lib.object3d, lib.ready)) {
      n++;
      if (o) {
        o.userData.destroy = () => lib.object3d.userData.destroy?.();
        // (and its ruin staged at load as any library building's — Game.loadMission asks the interactable's own object
        // for prepareDestroy: without it the burnt-out wreck was built, its model fetched, in the blast's tick, 0.6 ms)
        const ud = lib.object3d.userData;
        if (ud.prepareDestroy) o.userData.prepareDestroy = () => ud.prepareDestroy();
        if (ud.stageAlways != null) o.userData.stageAlways = ud.stageAlways;
      }
    }
  }
  return n;
}

/**
 * A flight whose top stops short of the level's face, closed (m on past its top, along it): S_sw's top tread ends 12 cm
 * short of the SW bastion's diagonal face (its coping 4 cm), a slot from the walk up past cw_sw's coping beside the
 * curtain's start — the bailey through it from outside, over the crenel by the bastion (user 2026-12-09 "Fix the gap in
 * between towers missing merlons / wall"). An ashlar block the flight's and its cheeks' width, from its foot to 2 cm
 * under the landing (under the bastion's coping: no face in the paving's plane), 4 cm into the face. Drawn only.
 */
const STAIR_TOP_CLOSE = { S_sw: 0.16 };
/**
 * Every `ladders[]` stone flight (kind 'stairs'; planks stay m21.js's). The climbed timber ladders are built by
 * art/ladder-frame.js against the towers' faces (drawn here from end to end, they ran into the masonry).
 */
function* links(w, m) { // eslint-disable-line require-yield
  const G = new Geo(seedKey('m21:links'));
  let n = 0;
  const closers = [];
  // (a flight whose top end lies inside the level it climbs to stops at that level's edge: its last steps were drawn
  // inside the terrace with the top tread on its paving and the cheek walls standing out of the floor, review 2026-11-11)
  const levels = (m.structures || []).filter((s) => s.type === 'cliff' && s.points);
  const walls = (m.structures || []).filter((s) => s.type === 'castle_wall' && s.points);
  const segD = (p, q, r) => { const dx = r[0] - q[0], dz = r[1] - q[1], L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dz) / L2)); return Math.hypot(p[0] - q[0] - dx * t, p[1] - q[1] - dz * t); };
  const onLevel = (x, z, y) => levels.some((s) => Math.abs((s.h ?? 0) - y) < 0.3 && inPoly([x, z], s.points))
    || walls.some((s) => Math.abs((s.h ?? 7) - y) < 0.3 && s.points.some((p, k) => k > 0 && segD([x, z], s.points[k - 1], p) < (s.width ?? 5) / 2));
  for (const l of m.ladders || []) {
    if (l.kind !== 'stairs') continue;
    const a = { x: l.x, y: l.y ?? 0, z: l.z }, b = { x: l.top[0], y: l.top[2] ?? 0, z: l.top[1] };
    const run = Math.hypot(b.x - a.x, b.z - a.z);
    let stopAt;
    for (let k = 1; k <= 200; k++) { const t = k / 200; if (onLevel(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, b.y)) { stopAt = run * t; break; } }
    buildStairFlight(a, b, { G, width: 1.8, stopAt, ...(l.id === 'S_sw' ? { flushTop: 3 } : null) });
    if (STAIR_TOP_CLOSE[l.id] && PARAPET_CLOSERS.bonds) closers.push([a, b, Math.min(run + 0.02, stopAt ?? Infinity), STAIR_TOP_CLOSE[l.id]]);
    n++;
  }
  // (after every flight: Geo's tones run on as they were for the flights)
  for (const [a, b, end, len] of closers) {
    const F = segFrame([a.x, a.z], [b.x, b.z], null);
    segBox(G, 'ashlar', F, end, end + len, -0.9 - 0.3, 0.9 + 0.3, Math.min(a.y, b.y) - 0.15, b.y - 0.02, 0.97);
  }
  // the GB's climbs: the cast-iron downpipe of `cl_in` ("down the drainpipe" [fd]) with its hopper and brackets
  for (const c of m.climbLinks || []) {
    if (c.id !== 'cl_in') continue;
    const [x, z] = [c.a[0], c.a[1] + 1.12], y0 = c.b[2], y1 = c.a[2]; // T_hq's S face (z 78), on the bastion side
    G.cyl('iron', x, y0, z, 0.08, 0.08, y1 - y0 + 0.2, 8, 0.45);
    G.cyl('iron', x, y1 + 0.1, z, 0.1, 0.22, 0.3, 8, 0.45);
    for (let y = y0 + 0.6; y < y1; y += 1.1) G.box('iron', x, y, z - 0.1, 0.24, 0.05, 0.2, 0, 0.4);
    G.box('iron', x, y0 + 0.08, z + 0.15, 0.16, 0.08, 0.35, 0, 0.45);
  }
  const g = G.build('m21art:links', { ground: 0 });
  w.scene.add(g);
  return n;
}

/**
 * The crag under the HQ and the W wall: the cliff dressing fans its broken top over the polygon, and the crag's
 * L-shape (x 0-4.5 along the W wall) then roofed the HQ terrace in rock. Drawn here as convex parts (visual only;
 * the grid keeps the authored polygon).
 */
// (castle pass: the crag's W and N faces stand in the moat ring — x 4 and z 10 — not past the map edge any more; along
// the château and its terrace (z 38-82) the keep's plinth and the terrace's retaining wall are the face over the water,
// under the crag wall (cw_w, x 4-22) the wall itself is the face down to the ground)
const CRAG_X0 = 4;
const CRAG_PARTS = [
  [[CRAG_X0, 10], [40, 10], [40, 14], [CRAG_X0, 14]], [[CRAG_X0, 14], [38, 14], [38, 32], [CRAG_X0, 32]], [[CRAG_X0, 32], [27, 32], [27, 38], [CRAG_X0, 38]],
];
function* crag(w, m) { // eslint-disable-line require-yield
  const s = (m.structures || []).find((q) => q.id === 'crag');
  if (!s) return 0;
  const g = new Geo('crag').build('crag');
  CRAG_PARTS.forEach((points, k) => g.add(buildCliff({ id: `crag${k}`, points, h: s.h, x: 0, z: 0, rot: 0 })));
  return swapVisual(w, 'crag', g) ? 1 : 0;
}

/**
 * The range's fire-water basin (terrain water T4, a plain rect in the grid): masonry walls, coping, apron, silted
 * floor; its E side stays open where the channel runs to the water gate.
 */
function* basin(w, m) { // eslint-disable-line require-yield
  const rects = (m.terrain || []).filter((t) => t.type === 'rect' && t.terrain === 'water');
  const pool = rects.find((t) => t.w >= 3 && t.d >= 3);
  if (!pool) return 0;
  const gaps = rects.filter((t) => t !== pool && Math.abs(t.x - (pool.x + pool.w)) < 0.01).map((t) => ['E', t.z, t.z + t.d]);
  const g = buildBasin(pool, { gaps, seed: 'pool', apron: 0.9 }); // (its E apron stops short of the curtain's inner face)
  g.name = 'm21art:pool';
  w.scene.add(g);
  return 1;
}

/**
 * Castle pass (user 2026-11-10: a large, detailed medieval castle with a moat all round): the moat works, the flanking
 * towers, the gatehouses' crowns, the SW gate's drawbridge — scenery added to the scene (art/m21-castle.js:
 * the gameplay never measures it; it stands in the moat, on outer faces and above head height).
 */
function* castle(w, m) { // eslint-disable-line require-yield
  const ground = (x, z) => w.groundY?.(x, z) ?? 0;
  const works = buildMoatWorks(m, { ground });
  works.name = 'm21art:moat';
  w.scene.add(works);
  const G = new Geo(seedKey('m21:castle'));
  G.shadowReceivers = w.shadowReceivers;
  buildTowers(m, G);
  // (user 2026-11-15, round 2: "under the building with windows it looks void and you can see through
  // the boulders" — the wing (hq_wing, baseY 13) floats over bare ground north of the HQ terrace: the
  // terrace's N faces now close its S side (see bodyRects), the crag closes its N side, but its E side
  // stood open above the NW terrace (t_nw tops at y=7, its W face ends there) — a 20 m x 6 m slot at
  // x=38, z 32-52, y 7-13, straight onto the bare ground under the wing, with the boulders behind it.
  // These two foundation walls close it: the E wall stands on t_nw's W face up to the wing's E wall,
  // the N return runs under the wing's N wall into the crag, closing the wedge where the crag batters
  // away at height. Ashlar, flush with the terrace face below and the wing's walls above.)
  G.box('ashlar', 38, 9.75, 42, 0.5, 6.5, 20, 0, 0.97);
  G.box('ashlar', 32.25, 9.75, 32, 11.5, 6.5, 0.5, 0, 0.97);
  // (user 2026-11-16, round 3: the gap continues along the back contour from those two walls — the
  // crag batters away from the buildings' N walls at height, leaving a slot under each N wall that
  // reads as see-through from ground level (probe-back-seethrough.mjs / probe-wedge-map.mjs).
  // The wing's N wedge at z=32 opens y 10..13 west of the return above (exit x 32.4..33.5 at
  // y 10-11, widening to 20.6..33.5 at y 12): the return now runs W from x=34 to x=26.5, its W
  // end buried 0.5 m in the crag's E face. The HQ's N slot at z=38 opens y 10..13 across the
  // full width (exit x 4.6..25.0 at y 10-12.5; y 6..9 at its W end only): a second foundation
  // wall runs the whole N side, its W end flush with the keep's W plinth at (4.5, 38), its E
  // end buried 0.5 m in the wing's W face. Same construction throughout: ashlar, 0.5 m thick,
  // y 6.5..13, flush with the walls above.)
  G.box('ashlar', 15.75, 9.75, 38, 22.5, 6.5, 0.5, 0, 0.97);
  const S = (id) => (m.structures || []).find((s) => s.id === id);
  for (const id of ['gh_sw', 'gh_se']) { const s = S(id); if (s) gateCrown(G, { x: s.x, z: s.z, rot: s.rot, w: s.w, d: s.d, walkY: 7 }); }
  const br = S('br_sw');
  if (br) drawbridge(G, { x: br.x, z: br.z, rot: br.rot, w: br.w, d: br.d, walkY: 7, leaf: 4.0, faceU: bridgeGate(m, br)?.uFace });
  // the bridges' ends: a stone landing at the outer end (between the lantern piers), a threshold at the gate's face
  for (const b of (m.structures || []).filter((q) => q.type === 'bridge')) {
    const bg = bridgeGate(m, b);
    if (!bg) continue;
    const lantern = /lantern/.test(b.variant || ''), L2 = b.w / 2;
    bridgeEnds(G, { x: b.x, z: b.z, rot: b.rot, w: b.w, d: b.d, half: lantern ? b.d / 2 + 0.53 : b.d / 2 + 0.18,
      landing: [L2 + BRIDGE_LANDING[0], L2 + BRIDGE_LANDING[1]], gate: [bg.uFace - 0.1, bg.uApron], gateHalf: bg.passage / 2 });
  }
  for (const [id, pts, options, dy] of rampartEdges(m.ladders || [])) {
    const t = S(id);
    if (t) rampartParapet(G, pts, t.h + dy, options);
  }
  const g = G.build('m21art:castle', { ground: 0 });
  w.scene.add(g);
  return 2;
}

function rampartEdges(ladders) {
  // the N range's rampart (T_n): merlons along its open S edge W of its parapet strip (t_par_n draws x 92-104), open
  // where the stairs land on it (S_n3, S_n)
  // (and the open edges of the lower terraces: the NW terrace over the W quarter and the yard, the W bastion terrace
  // over the yard, the quarter and the inner road, the NE terrace over the N and E road courts — a gap wherever a stair
  // crosses an edge; none on the W bastion terrace's N edge, over which the Sniper takes e66)
  const stairGaps = ladders.filter((l) => l.kind === 'stairs').flatMap((l) => {
    const a = [l.x, l.z], b = [l.top[0], l.top[1]], out = [];
    for (let k = 0; k <= 40; k++) out.push([a[0] + ((b[0] - a[0]) * k) / 40, a[1] + ((b[1] - a[1]) * k) / 40, 2.0]);
    return out;
  });
  // (each run with a point of its own level on its inner side: the outward face is the drop)
  const edges = [
    ['t_n', [[38.25, 32], [91.6, 32]], [70, 20]],
    // (user 2026-11-15: the back wall — the N range roof's N edge and the NE terrace's N edge were bare, no parapet,
    // while every other terrace edge carries one; the courtyard stands open to the rocks along the back. The N edge
    // of T_n runs the whole back (x 38.25-108, the crag at its W end, cw_e2 at its E); the NE terrace's N edge
    // (x 102-112, by the east boulders rk_e1/e2/e3) continues the line. No stair crosses either edge (S_n3, S_n land
    // on T_n's S edge; S_ne1/2 on T_ne's W/E), so stairGaps leaves no gap; the Green Beret's J3 crawl runs at z>=15,
    // clear of the N-edge parapet; the Sniper's e66 shot comes from the S. T_wb's N edge is deliberately left bare —
    // the Sniper takes e66 over it — and T_nw's N edge is the foot of T_n's S face, not a back wall.)
    ['t_n', [[38.25, 14], [108, 14]], [70, 20]],
    ['t_ne', [[102, 32], [112, 32]], [112, 42]],
    ['t_nw', [[38.3, 72], [56, 72]], [47, 60]], ['t_nw', [[56, 72], [56, 42.4]], [47, 60]],
    ['t_wb', [[56.4, 62], [64, 62]], [60, 55]], ['t_wb', [[64, 62], [64, 70]], [66.5, 66]], // (its S edge E of 64 is the inner gate's own crown)
    ['t_wb', [[69.2, 69.6], [69.2, 42.4]], [62, 55]], // (its S end short of the inner gate's face: no coplanar ends)
    ['t_ne', [[102, 32.4], [102, 51]], [112, 42]],
    // Keep the passage between S_ne1 and S_e in front of the church.
    // One narrow course leaves 42 cm behind its coping to the lane centre.
    ['t_ne', [[102, 51], [127.6, 51]], [112, 42], 0, 0.29],
    // (user 2026-12-09 "Fix the gap in between towers missing merlons / wall": T_n's E face between the NE round tower
    // and cw_e2's end stood bare over the 10 m drop, its S_ne3 shoulder too; each run starts at the inner face of the one
    // before it, 12 mm lower than its neighbours: their copings overlap at the corners, never in one plane)
    ['t_n', [[108, 14.42], [108, 20]], [107, 22], -0.012], ['t_n', [[108.02, 20], [109.27, 20]], [107, 22], -0.024],
    ['t_n', [[109.27, 20], [109.57, 20.57]], [107, 22], -0.012],
  ];
  return edges.map(([id, pts, inside, dy = 0, depth]) => [id, pts, { inside, depth, gaps: stairGaps }, dy]);
}

/** Footprints for the full-height masonry on formerly open terrace edges. Merge adjacent
 * stones so these cost one stamp per wall run. Include shoulders at the ends of the wall. */
export function rampartFootprints(levels, ladders) {
  const walls = [];
  for (const [id, pts, options] of rampartEdges(ladders)) {
    const level = levels.find((s) => s.id === id).h;
    let run;
    for (const { F, u, end, depth, merlon } of rampartBays(pts, options)) {
      if (merlon) continue;
      if (!run || run.F !== F || u > run.end) {
        run = { F, start: u, end, depth, level };
        walls.push(run);
      } else run.end = end;
    }
  }
  return walls.map(({ F, start, end, depth, level }, i) => {
    const a = start - 0.4, b = end + 0.4, d = depth + 0.04 + 0.4;
    return { id: `rampart_${i}`, level, points: [F.at(a, -d), F.at(b, -d), F.at(b, 0.06), F.at(a, 0.06)] };
  });
}

/**
 * The castle church (Burgkirche, castle pass: user 2026-11-10 "If the castle can have a church too"): art/m21-church.js
 * swapped into its structure (measured: its walls, buttresses and the portal's steps are the nav).
 */
function* church(w, m) { // eslint-disable-line require-yield
  const s = (m.structures || []).find((q) => q.id === 'church');
  if (!s) return 0;
  // (drawn with castle-kit FACES, measured as laid: art/castle-faces.js)
  return swapVisual(w, 'church', faced(buildChurch, { x: s.x, z: s.z, rot: s.rot ?? 0, w: s.w, church: s.church, y0: s.baseY ?? 0, seed: 'church' })) ? 1 : 0;
}

/**
 * The occupation layer (castle pass: user 2026-11-10 "Just make sure th3 castle is a medieval castle in the nazi era"):
 * the sentry boxes swapped into their structures (measured), the rest scenery (art/m21-occupation.js: MG nests on the
 * walls, knife-rests and wire at the gates, the searchlight, the telephone lines, the keep's radio mast, the camouflage
 * nets, the dumps). The parked vehicles are the library's (art/static-vehicles.js `vehicleArt`).
 */
function* occupation(w, m, fittings) { // eslint-disable-line require-yield
  let n = 0;
  for (const s of (m.structures || []).filter((q) => q.variant === 'sentry_box_m21')) {
    if (swapVisual(w, s.id, buildSentryBox({ x: s.x, z: s.z, rot: s.rot ?? 0, seed: s.id }))) n++;
  }
  const g = buildOccupation(m, { fittings, ground: (x, z) => w.groundY?.(x, z) ?? 0 });
  w.scene.add(g);
  return n + 1;
}

/**
 * The period flags (user 2026-11-10: "Nazi flags no medieval flags and so on"; the standing decision of 2026-09-30):
 * the flag system's national flag (art/flags.js: HISTORICAL by default, the field-grey banner when Options → INSIGNIA is
 * NEUTRAL; repainted live when it changes) — no heraldry anywhere. Where an occupied HQ flies them: the keep's donjon
 * (flagpole on its pyramid) and its entrance (two banners on the hall's S face either side of the portal), over the two
 * gatehouses (a banner on each outer tower face) and the inner gate (either side of its S arch), the guardhouse (its
 * pole: barracks flags mark reinforcement buildings), the vehicle park, the church tower (a banner down its N face).
 */
export function periodFlags(m) {
  const S = (id) => (m.structures || []).find((s) => s.id === id);
  const out = [];
  out.push({ kind: 'flag', support: 'hq', x: KEEP_FLAG.x, y: KEEP_FLAG.y, z: KEEP_FLAG.z, poleH: KEEP_FLAG.h, w: 2.6 });
  const hq = S('hq');
  if (hq) for (const x of [9.6, 14.4]) out.push({ kind: 'banner', support: 'hq', x, y: 22.2, z: hq.z + hq.d / 2 + 0.06, face: Math.PI / 2, w: 1.3, h: 4.2 });
  for (const id of ['gh_sw', 'gh_se']) {
    const s = S(id);
    if (!s) continue;
    const c = Math.cos(s.rot), n = Math.sin(s.rot), D2 = s.d / 2, wb = D2 + 0.5;
    // (user 2026-11-11: "Flags in main entrance are covered by parts of the wall": hung from iron brackets in the
    // parapet, just under its coping, a hand clear of the parapet's face — over the corbel table, whole in front of the
    // stone — between the drawbridge beams' slots (u ±1.7-2.3) and the towers' bartizans (|u| > 4.9), over no loop)
    for (const u of [-3.7, 3.7]) out.push({ kind: 'banner', x: s.x + c * u - n * wb, z: s.z + n * u + c * wb, y: 8.0, face: s.rot + Math.PI / 2, w: 1.0, h: 2.3, bracket: wb + 0.06 - (D2 + 0.32) });
  }
  const gi = S('gh_in');
  if (gi) {
    // (on the E tower's S face, either side of its column of loops: the tower stands 0.3 m proud of the hall's face —
    // banners hung a hand off the hall's face were inside its masonry; W of the tunnel is the terrace's wall)
    const a = gi.w / 2 - gi.w / 3 + 0.1, b = gi.w / 2, mid = (a + b) / 2, zf = gi.z + gi.d / 2 + 0.3 + 0.12;
    for (const du of [-1.35, 1.35]) out.push({ kind: 'banner', x: gi.x + mid + du, y: gi.h + 1.0, z: zf, face: Math.PI / 2, w: 0.9, h: 2.4 });
  }
  out.push({ kind: 'flag', x: 84.46, y: 0, z: 96.7, poleH: 6.6, w: 1.8 });
  out.push({ kind: 'flag', x: 121.2, y: 0, z: 55.2, poleH: 7.0, w: 1.8 }); // (1.8 m off the barracks' S face: its fly reached the wall)
  const ch = S('church');
  if (ch) {
    // (between the tower's two round-arch friezes, on brackets a hand clear of them: hung 6 cm off the stone, both
    // friezes cut through it, review 2026-11-11)
    const F = churchFrame(ch), P = planOf(ch), [x, z] = F.at((P.tower[0] + P.tower[1]) / 2, -P.towerH - 0.24);
    const top = P.towerTop - 3.9 - 0.75, bottom = P.naveEave + 0.2 + 0.56 + 0.15;
    out.push({ kind: 'banner', x, y: (ch.baseY ?? 0) + top, z, face: Math.atan2(-F.n[1], -F.n[0]), w: 1.3, h: +(top - bottom).toFixed(2), bracket: 0.3 });
  }
  return out;
}
/**
 * The castle's age (user 2026-11-10: "Castle has signs of age", "Castle very well maintained though"): art/m21-age.js —
 * patina, not decay; one decal mesh over the masonry and the roofs (scenery, never measured).
 */
function* age(w, m, fittings) { // eslint-disable-line require-yield
  const g = buildAge(m, { scene: w.scene, fittings, groundAt: (x, z) => w.groundY?.(x, z) ?? 0 });
  w.scene.add(g);
  return g.userData.decals || 0;
}
function* flags(w, m, fittings) { // eslint-disable-line require-yield
  const theater = m.theater;
  let n = 0;
  for (const f of periodFlags(m)) {
    const g = f.kind === 'flag' ? makeFlag({ pole: true, poleH: f.poleH, w: f.w, theater }) : makeBanner({ w: f.w, h: f.h, theater, seed: n });
    if (f.bracket) { // two iron arms from the stone out to the banner's rod ends (the group's +z faces out of the wall)
      const mat = g.children.find((c) => c.name !== 'flag_banner')?.material;
      for (const sx of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, f.bracket + 0.005), mat); // (its end on the stone)
        arm.position.set(sx * (f.w / 2 + 0.01), 0.02, 0.06 - (f.bracket + 0.005) / 2);
        arm.name = 'banner_bracket'; arm.castShadow = true;
        const stay = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, Math.hypot(f.bracket, 0.3)), mat);
        stay.position.set(sx * (f.w / 2 + 0.01), 0.02 - 0.15, 0.06 - f.bracket / 2);
        stay.rotation.x = -Math.atan2(0.3, f.bracket); stay.name = 'banner_bracket';
        g.add(arm, stay);
      }
    }
    g.position.set(f.x, f.y, f.z);
    if (f.kind === 'banner') g.rotation.y = Math.PI / 2 - f.face;
    g.name = `m21art:${f.kind}:${n}`;
    if (f.support) fittings.attach(f.support, g);
    w.scene.add(g);
    n++;
  }
  return n;
}

/**
 * The HQ (objective o1) drawn as the castle's keep in place of the library's Neo-Gothic château: the château stays the
 * gameplay's building (its sidecar footprints, door and porch link; the keep's walls stand on them), its meshes hidden;
 * the keep's ruin is built now beside it, hidden, and the charge's blast swaps them (Interactable 'model' wreck look).
 */
function* keep(w, m, fittings) { // eslint-disable-line require-yield
  const s = (m.structures || []).find((q) => q.id === 'hq');
  const o = w.structures?.get?.('hq')?.object3d;
  if (!s || !o) return 0;
  // (its chimneys where the château's model smokes: render/fx.js keeps the library model's smoke anchors)
  const box = { x0: s.x - s.w / 2, x1: s.x + s.w / 2, z0: s.z - s.d / 2, z1: s.z + s.d / 2, y0: s.baseY ?? 0, seed: 'hq',
    chimneys: [[14.07, 44.89, 34.77], [9.84, 54.72, 34.3], [23.98, 40.46, 27.8]] };
  // (gameplay measures the keep as first built — its round tower's loops' arms stood out of the wall; drawn: on the face)
  const laid = buildKeep({ ...box, legacyLoops: true }), v = withFaces(() => buildKeep({ ...box, shadowReceivers: w.shadowReceivers })), ruin = faced(buildKeepRuin, box);
  // (drawn with castle-kit FACES: the donjon and the hall roofed over at their wall tops — user 2026-12-06 "I still see
  // through the Valhalla towers when looking from behind": their bodies stood open under the roofs, art/m21-castle.js)
  joinLaid(v, laid);
  if (!swapVisual(w, 'hq', v)) return 0;
  ruin.applyMatrix4(o.matrixWorld.clone().invert());
  ruin.visible = false;
  ruin.name = 'm21art:hq:ruin';
  o.add(ruin);
  o.userData.hasWreck = () => true;
  o.userData.destroy = () => {
    fittings.release('hq');
    v.visible = false;
    ruin.visible = true;
    return true;
  };
  // (built above: nothing to stage at the blast; the library's château ruin is not wanted any more)
  o.userData.prepareDestroy = () => null;
  return 1;
}

/** A build step run with castle-kit FACES on (each slice: off whenever it pauses, like the castle frost) — the castle's
 *  scenery, which gameplay does not measure (user 2026-12-06 "I still see through the Valhalla towers when looking from
 *  behind": the D towers' backs, their roofs' seams, the round towers' bands; art/m21-castle.js). */
function* facesOn(gen) {
  for (;;) {
    setCastleFaces(true);
    let r;
    try { r = gen.next(); } finally { setCastleFaces(false); }
    if (r.done) return r.value;
    yield r.value;
  }
}
/** `fn()` with castle-kit FACES on. */
const withFaces = (fn) => { setCastleFaces(true); try { return fn(); } finally { setCastleFaces(false); } };

/** Invisible stand-ins of the drawn materials (one per material): the proxy's meshes keep their place in the scene graph
 *  (everything the gameplay measured on them stays as it was) but draw nothing — no colour, depth or shadow pass. */
const INVISIBLE = new WeakMap();
const invisibleOf = (mat) => {
  if (!mat) return mat;
  let c = INVISIBLE.get(mat);
  if (!c) { c = mat.clone(); c.visible = false; c.name = `${mat.name || 'mat'}#proxy`; INVISIBLE.set(mat, c); }
  return c;
};
/**
 * Make a library building a measured-only proxy: its meshes (every LOD, its flags, its ruin) draw nothing — and so do
 * the LODs and dressings attached to it later (a LOD loaded on demand, the flag hooks): `childadded` anywhere in it.
 */
export function hideProxy(o) {
  const hide = (n) => {
    if (!(n.isMesh || n.isLine || n.isPoints) || n.userData?.m21Keep) return;
    n.material = Array.isArray(n.material) ? n.material.map(invisibleOf) : invisibleOf(n.material);
    n.castShadow = false;
  };
  const watch = (n) => {
    if (n.userData?.m21Proxy) return;
    n.userData.m21Proxy = true;
    n.addEventListener('childadded', (e) => e.child?.traverse?.((c) => { hide(c); watch(c); }));
  };
  o?.traverse?.((n) => { hide(n); watch(n); });
}

/**
 * The bailey's buildings (castle pass): the library huts and houses of the W quarter and the S row — WWII plank huts —
 * drawn as the castle's medieval outbuildings (stables, smithy, store, workshops, the brewhouse and bakehouse, the
 * steward's house, the gate warden's lodge, the guardhouse, the chapel: art/m21-castle.js BAILEY_PLAN). Each library
 * model stays where it was as the gameplay's measured proxy, drawing nothing; the guardhouse (bk_s, destructible) burns
 * out with its own ruin.
 */
function* bailey(w, m, fittings) { // eslint-disable-line require-yield
  const G = new Geo(seedKey('m21:bailey'));
  const ids = withFaces(() => buildBailey(m, G));
  for (const id of ids) hideProxy(w.structures?.get?.(id)?.object3d);
  const g = G.build('m21art:bailey', { ground: 0 });
  w.scene.add(g);
  const o = w.structures?.get?.('bk_s')?.object3d;
  if (o) {
    const ruin = faced(buildGuardRuin, m);
    ruin.visible = false;
    ruin.userData.m21Keep = true;
    ruin.traverse((n) => { n.userData.m21Keep = true; });
    w.scene.add(ruin);
    const lib = o.userData.destroy;
    // (the library swaps its own ruin in, a proxy like the rest: hidden again; the guardhouse's ruin shown instead)
    o.userData.destroy = () => {
      const r = lib ? lib() : true;
      hideProxy(o);
      ruin.visible = true;
      g.userData.hidden = (g.userData.hidden || 0) + 1;
      fittings.release('bk_s');
      hideGuard(g, m);
      return r;
    };
  }
  return ids.length;
}
/** The intact guardhouse's triangles hidden once it burns: its building is a range of the merged bailey (by area). */
function hideGuard(g, m) {
  const s = (m.structures || []).find((q) => q.id === 'bk_s'), p = BAILEY_PLAN.bk_s;
  if (!s) return;
  const c = Math.cos(s.rot ?? 0), n = Math.sin(s.rot ?? 0);
  g.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    let changed = false;
    for (let i = 0; i < pos.count; i += 3) {
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        const dx = pos.getX(i + k) - s.x, dz = pos.getZ(i + k) - s.z, u = dx * c + dz * n, ww = -dx * n + dz * c;
        inside = u > p.u0 - 0.9 && u < p.u1 + 0.9 && ww > p.w0 - 0.9 && ww < p.w1 + 0.9;
      }
      if (inside) { for (let k = 0; k < 3; k++) pos.setXYZ(i + k, 0, -50, 0); changed = true; }
    }
    if (changed) { pos.needsUpdate = true; mesh.geometry.computeBoundingSphere(); }
  });
}

/** The castle's well-kept limestone and its slate a little lighter than the kit's (review 2026-11-11: the overview read
 *  dark and flat against the winter ground): vertex-colour brightness per castle-kit material, visual only. */
export const CASTLE_TONE = { ashlar: 1.18, dressed: 1.14, rubble: 1.1, flags: 1.06, setts: 1.04, slate: 1.15 };
/** Build every M21 art visual once per world. */
export function buildM21Art(w) { runSync(buildM21ArtG(w)); }

/**
 * buildM21Art as a sliced job (engine/slice.js): the same pieces in the same order, pausing between structures. The
 * castle frost is on only while a piece is being built (off whenever the job pauses: nothing else gets it).
 */
export function* buildM21ArtG(w) {
  if (!w.scene || w._m21Art) return;
  w._m21Art = true;
  w.shadowReceivers = [];
  const m = w.mission || {};
  const f = m.variant === 'frost' ? 0.28 : 0; // 11 Feb 1945: hoar frost on the tops, no snow (dossier §2)
  const frosted = function* frosted(gen) {
    for (;;) {
      setCastleFrost(f); setCastleTone(CASTLE_TONE);
      let r;
      try { r = gen.next(); } finally { setCastleFrost(0); setCastleTone(null); }
      if (r.done) return r.value;
      yield r.value;
    }
  };
  const fittings = new Fittings();
  const stats = {};
  for (const [k, step] of [['curtains', curtains], ['levels', levels], ['gates', gates], ['towers', towers], ['links', links], ['rockets', rockets], ['crag', crag], ['basin', basin], ['keep', keep], ['bailey', bailey], ['church', church], ['castle', (w2, m2) => facesOn(castle(w2, m2))], ['occupation', occupation], ['flags', flags], ['age', age]]) {
    stats[k] = yield* frosted(step(w, m, fittings));
  }
  animateWaterGate(w);
  w._m21ArtStats = stats;
}

