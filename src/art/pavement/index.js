/**
 * Pavement builder (PROGRESS step 3p): turns a normalized road network (world/roads.js) into meshes on top of the
 * finished terrain — hard carriageways, sidewalks behind granite kerbs with gutters and drain grates, manholes,
 * embedded tram rails, paved areas, raised platforms with skirts, quays (coping, masonry wall, bollards, rings).
 * Soft surfaces (gravel, dirt, mud, sand, snow) are drawn by the terrain splat and are skipped here.
 * @module art/pavement
 */
import { registerFooting } from './footing.js';
import { slipCoping } from './slip-coping.js';
import { slipGrade } from '../m16-slip.js';
import * as THREE from 'three';
import { SURFACES, sampleCenterline } from '../../world/roads.js';
import { pavementMaterial, setPavementQuality, tierOf } from './pavement-material.js';
import { ribbonGeometries, areaGeometry, extrudeProfile, kerbProfile, skirtProfile, copingProfile, quayWallProfile, polygonEdgePath, polygonMitre, groundFn, LIFT } from './road-mesh.js';
import { detailMaterial, drainGeometries, manholeGeometries, bollardGeometry, ringGeometry, instanced } from './details.js';
import { wireGeometry } from '../furniture/street-props.js';
import { applySway } from '../cloth-wind.js';
import { layerPlan, fartherMaterial } from './precedence.js';
import { curbStone, dressedProfile, easeLip, wrapStone } from './dressed-curb.js';
import { clipPlan, applyCut } from './clip.js';

const MARK = { centre_dashed: 1, dashed: 1, centre: 2, solid: 2, edges: 3, dashed_edges: 4 };
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/**
 * @param {object} net normalized network (roads.normalizeRoadNetwork)
 * @param {{heightAt?:Function, theater?:string, quality?:string, trail?:{texture, width, depth}, weather?:object}} ctx
 * @returns {{group: THREE.Group, stats: object, setQuality(q:string):void, dispose():void, details:object}}
 */
export function buildPavement(net, ctx = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const group = new THREE.Group();
  group.name = 'pavement';
  const Y = groundFn(ctx.heightAt), YL = (x, z) => Y(x, z) + LIFT;
  const landingY = (x, z) => slipGrade(x, z, Y(x, z));
  const mats = [], geos = [], quality = ctx.quality || 'medium', tier = tierOf(quality);
  const stats = { roads: 0, areas: 0, meshes: 0, tris: 0, kerbM: 0, drains: 0, manholes: 0, bollards: 0, rails: 0, clipped: 0 };
  const details = { drains: [], manholes: [], bollards: [], rings: [], stanchions: [], chains: [], rubble: [] };
  const rubble = (craters, seed, raise = 0) => { // broken setts / tar chunks thrown around each shell crater
    const R = rnd(seed * 31 + 7);
    for (const [cx, cz, cr] of craters) for (let k = 0; k < 16 + cr * 8; k++) {
      const a = R() * 6.283, d = cr * (0.25 + 1.2 * Math.sqrt(R())), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      details.rubble.push({ x, y: YL(x, z) + raise + 0.02, z, rot: R() * 6.28, rx: R() * 3, rz: R() * 3, s: 0.06 + 0.16 * R() * R() });
    }
  };
  const add = (geo, mat, { shadow = false, order = 0 } = {}) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true; m.castShadow = shadow; m.renderOrder = order;
    m.userData.pavement = true;
    geos.push(geo); group.add(m); stats.meshes++; stats.tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    return m;
  };
  const mat = (surface, r, extra = {}, depth = 0) => {
    const m = pavementMaterial(surface, { theater: ctx.theater, quality, trail: ctx.trail, weather: ctx.weather,
      wear: r.wear, cracks: r.cracks, patches: r.patches, weeds: r.weeds, puddles: r.puddles, ragged: r.edge === 'ragged', tint: r.tint,
      ...(r.dirt ? { dirt: r.dirt } : {}), ...extra, depth, step });
    mats.push(m);
    return m;
  };
  const kerb0 = detailMaterial('kerb', tier), paintMat0 = detailMaterial('paint', tier);
  // depth precedence (precedence.js): a carriageway over an area it crosses, a later road (area) over an earlier one,
  // among the surfaces laid at one height (a carriageway; a kerb top + sidewalk per side; an area at its raise); a
  // surface d levels down (and its kerbs, skirts, copings) draws d steps farther — the top one keeps its depth exactly
  // (`art`: render-only — the drawn road's own centre line and width where it must differ from the gameplay road,
  // e.g. an approach squared onto a bridge's axis; world/roads.js keeps `points`/`width` for surfaces, footsteps,
  // trails and ground heights, so nothing a unit stands on, hears or leaves moves)
  const hardRoads = net.roads.filter((r) => SURFACES[r.surface]?.hard).map((r) => {
    const A = r.art || null;
    const line = sampleCenterline(A?.points ?? r.points, 0.5, A ? A.spline ?? true : r.spline), hw = (A?.width ?? r.width) / 2;
    return { r, line, hw };
  });
  // two roads joined end to end (one road's end on the other's start or end, nothing else there): both cut on the
  // joint's bisector (ribbonGeometries `ends`), so they neither overlap nor part there
  const joint = (h, end) => { const p = end ? h.line[h.line.length - 1] : h.line[0]; return { p, d: end ? [p.tx, p.tz] : [-p.tx, -p.tz] }; };
  for (const h of hardRoads) h.ends = [0, 0];
  const joined = new Set();
  for (let a = 0; a < hardRoads.length; a++) for (const ea of [0, 1]) {
    const A = joint(hardRoads[a], ea), at = [];
    for (let b = 0; b < hardRoads.length; b++) for (const eb of [0, 1]) {
      if (b === a && eb === ea) continue;
      const B = joint(hardRoads[b], eb);
      if (Math.hypot(A.p.x - B.p.x, A.p.z - B.p.z) < 0.02) at.push([b, eb, B]);
    }
    if (at.length !== 1 || at[0][0] === a || hardRoads[a].hw !== hardRoads[at[0][0]].hw) continue;
    // the bisector of the two roads' directions out of the joint; this end's row slides k × t onto it
    const B = at[0][2], ux = A.d[0] - B.d[0], uz = A.d[1] - B.d[1], ul = Math.hypot(ux, uz);
    if (ul < 1e-6) continue;
    const mx = -uz / ul, mz = ux / ul, p = A.p, nx = -p.tz, nz = p.tx;
    const cr = (ax, az, bx, bz) => ax * bz - az * bx, den = cr(p.tx, p.tz, mx, mz);
    if (Math.abs(den) < 1e-6) continue;
    hardRoads[a].ends[ea] = -cr(nx, nz, mx, mz) / den;
    joined.add(`${Math.min(a, at[0][0])}|${Math.max(a, at[0][0])}`);
  }
  const hardAreas = net.areas.filter((a) => SURFACES[a.surface]?.hard);
  // (`dips`: how far a part sinks below the top — a crater's floor 24 mm, a kerbed road's gutter 30 mm: a push must not
  // carry a surface past one it really lies above there)
  const CRATER = 0.024, GUTTER = 0.03;
  const shapes = hardAreas.map((a) => ({ points: a.points, raise: a.raise + (a.kerb ? a.kerb.h : 0), pad: true, of: a, dips: a.craters?.length ? [0, CRATER] : [0],
    craters: a.craters, ragged: a.edge === 'ragged' && !a.kerb && !(a.raise > 0.05) }));
  for (const h of hardRoads) {
    const g = h.r.kerb?.gutter ? GUTTER : 0, c = h.r.craters?.length ? CRATER : 0;
    shapes.push({ line: h.line, t0: -h.hw, t1: h.hw, raise: 0, of: h.r, dips: [...new Set([0, g, c, g + c])], hw: h.hw, gutter: g ? 0.35 : 0, craters: h.r.craters, ragged: h.r.edge === 'ragged', ri: hardRoads.indexOf(h), ends: h.ends });
    for (const side of [1, -1]) {
      const ok = (o) => o && (o.side === 'both' || (o.side === 'left') === (side > 0));
      if (!ok(h.r.kerb)) continue;
      const out = h.hw + h.r.kerb.w + (ok(h.r.sidewalk) ? h.r.sidewalk.w : 0);
      shapes.push({ line: h.line, t0: side > 0 ? h.hw : -out, t1: side > 0 ? out : -h.hw, raise: h.r.kerb.h, of: h.r, side, ri: hardRoads.indexOf(h), ends: h.ends });
    }
  }
  const plan = layerPlan(shapes, { lift: LIFT }), depths = plan.depth, step = plan.step;
  const keyOf = (x) => (x.side ? `${x.of.id}|${x.side}` : x.of);
  const depthOf = new Map(shapes.map((x, i) => [keyOf(x), depths[i]]));
  // (what is cut away under the surface laid over it, clip.js)
  const clips = clipPlan(shapes, plan, { skip: (a, b) => shapes[a].ri != null && shapes[b].ri != null && joined.has(`${Math.min(shapes[a].ri, shapes[b].ri)}|${Math.max(shapes[a].ri, shapes[b].ri)}`) }), clipOf = new Map(shapes.map((x, i) => [keyOf(x), clips.get(i) || null]));
  const cutBy = (k) => { const c = clipOf.get(k); return c ? (g) => { stats.clipped += applyCut(g, Y, c); return g; } : (g) => g; };
  stats.layered = depths.reduce((n, d) => n + (d > 0), 0);
  stats.depthStep = step; stats.ties = plan.ties;
  const pushed = new Map();
  /** A detail material drawn `d` precedence steps farther (shared per tier and depth: same program, its own GL state). */
  const atDepth = (m0, d) => {
    if (!d) return m0;
    const k = `${m0.uuid}|${d}`;
    let m = pushed.get(k);
    if (!m) {
      m = fartherMaterial(m0, d, step);
      pushed.set(k, m); mats.push(m);
    }
    return m;
  };

  for (const { r, line, hw, ends } of hardRoads) {
    stats.roads++;
    const d = depthOf.get(r) || 0;
    const gutter = r.kerb?.gutter ? 0.35 : 0;
    const m = mat(r.surface, r, {}, d);
    const cutR = cutBy(r);
    for (const g of ribbonGeometries(line, { t0: -hw, t1: hw, hw, y: Y, gutter, marking: MARK[r.markings] || 0, craters: r.craters, road: 1, ends })) add(cutR(g), m);
    const R = rnd(r.seed);
    for (const side of [1, -1]) {
      const sideOk = (o) => o && (o.side === 'both' || (o.side === 'left') === (side > 0));
      const ds = depthOf.get(`${r.id}|${side}`) || 0, stops = r.kerb?.stops?.[side > 0 ? 'left' : 'right'];
      // Fitted stone already ends at the adjoining faces.
      const kerbMat = stops ? curbStone() : sideOk(r.kerb) ? atDepth(kerb0, ds) : kerb0;
      const paintMat = sideOk(r.kerb) ? atDepth(paintMat0, ds) : paintMat0;
      if (sideOk(r.kerb)) {
        const band = r.kerb.paint === 'blackout' ? (s) => Math.floor(s / 1.0) % 2 : null;
        const profile = (stops ? dressedProfile : kerbProfile)(r.kerb.h, r.kerb.w);
        const [a, b] = extrudeProfile(line, profile, { side, t: side * hw, y: YL, uvScale: stops ? 1 : 2.24, group: band, stops, floor: stops && easeLip(stops) });
        if (stops) wrapStone(a, stops, profile);
        add(a, kerbMat, { shadow: true }); add(b, paintMat, { shadow: true });
        stats.kerbM += line[line.length - 1].s;
        if (r.kerb.drains > 0) {
          for (let s = r.kerb.drains * (0.3 + 0.4 * R()); s < line[line.length - 1].s - 1; s += r.kerb.drains * (0.8 + 0.4 * R())) {
            const p = line.find((q) => q.s >= s) || line[line.length - 1], t = side * (hw - 0.2);
            const x = p.x - p.tz * t, z = p.z + p.tx * t;
            details.drains.push({ x, y: YL(x, z) - 0.02, z, rot: -Math.atan2(p.tz, p.tx) });
          }
        }
      }
      if (sideOk(r.sidewalk) && r.kerb) {
        const i0 = hw + r.kerb.w, i1 = i0 + r.sidewalk.w;
        const t0s = side > 0 ? i0 : -i1, t1s = side > 0 ? i1 : -i0;
        const sw = mat(r.sidewalk.surface, { ...r, wear: 0.2, patches: 0, edge: 'hard' }, {}, ds);
        const cutS = cutBy(`${r.id}|${side}`);
        for (const g of ribbonGeometries(line, { t0: t0s, t1: t1s, hw: i1, y: Y, raise: r.kerb.h, edge: (t) => i1 - Math.abs(t) + 1, road: 0, ends })) add(cutS(g), sw);
        const [sk] = extrudeProfile(line, skirtProfile(r.kerb.h), { side, t: side * i1, y: YL, uvScale: 2.24 });
        add(sk, kerbMat);
      }
    }
    if (r.manholes > 0) {
      for (let s = r.manholes * R(); s < line[line.length - 1].s - 2; s += r.manholes * (0.7 + 0.6 * R())) {
        const p = line.find((q) => q.s >= s), t = (R() - 0.5) * hw;
        const x = p.x - p.tz * t, z = p.z + p.tx * t;
        details.manholes.push({ x, y: YL(x, z) + 0.004, z, rot: R() * 6.28 });
      }
    }
    if (r.rails) buildRails(r, line, YL, add, stats);
    if (r.craters.length) rubble(r.craters, r.seed);
  }

  for (const a of hardAreas) {
    stats.areas++;
    const d = depthOf.get(a) || 0;
    const km = new Map();
    const kerbOf = (dd = d) => { let k = km.get(dd); if (!k) { k = atDepth(kerb0, dd); km.set(dd, k); } return k; };
    const slip = a.id === 'slip_s1' || a.id === 'slip_s2';
    add(cutBy(a)(areaGeometry(a, slip ? landingY : Y, slip ? .25 : .5)), mat(a.surface, a, { slip, ragged: a.edge === 'ragged' && !a.kerb && !(a.raise > 0.05) }, d));
    if (slip) slipCoping(a.id, a.points, rnd(a.seed), add, mats);
    const top = a.raise + (a.kerb ? a.kerb.h : 0);
    if (a.craters.length) rubble(a.craters, a.seed, top);
    const quayEdges = new Set(a.quay ? a.quay.edges : []);
    a.points.forEach((_, i) => {
      const { line, side, length } = polygonEdgePath(a.points, i);
      if (quayEdges.has(i)) {
        // (two quay edges meeting at a corner: their copings mitred on its bisector — laid over each other there, their
        // tops in one plane fought: e06's berth quay corner)
        const N = a.points.length, mitre = polygonMitre(a.points, i, (j) => quayEdges.has(((j % N) + N) % N));
        // (every other edge's coping 2 mm higher: where two meet at a corner their stones, cut on the bisector, still
        // touched in one plane — E05's harbour corner. Laid a depth step farther instead, its lip, 5 mm over the quay,
        // came within the step of the paving and fought it — M13's dock, E05's harbour)
        // (its inner lip 5 mm over the paving at the lip itself, not only at the edge: on a quay rising inwards the paving
        // came up through it — M13's harbour; never more than 5.5 cm up, the lip's face stays 1 cm tall)
        // (and 4 mm per depth level of its area: two areas' quays along one edge — M13's moles against the dock — laid
        // their copings over each other there)
        const lift = top + LIFT + (i % 2) * 0.002 + d * 0.004;
        const [c] = extrudeProfile(line, copingProfile(lift), { side, y: Y, uvScale: 2.24, mitre, floor: (k, x, z, y) => (k === 0 ? Math.min(Math.max(y, Y(x, z) + lift + 0.005), y + 0.055) : y) });
        add(c, kerbOf(d), { shadow: true });
        const [w] = extrudeProfile(line, quayWallProfile(top + LIFT), { side, y: () => 0, uvScale: 3, mitre });
        add(w, detailMaterial('wall', tier));
        const R = rnd(a.seed + i);
        const nx = -line[0].tz * side, nz = line[0].tx * side;
        if (a.quay.bollards > 0) for (let s = a.quay.bollards * 0.5; s < length - 0.5; s += a.quay.bollards) {
          const x = line[0].x + line[0].tx * s - nx * 0.75, z = line[0].z + line[0].tz * s - nz * 0.75;
          details.bollards.push({ x, y: Y(x, z) + LIFT + top, z, rot: R() * 6.28, kind: 'quay' });
        }
        if (a.quay.railing) { // chain railing: iron stanchions along the coping, two swinging chains
          const posts = [];
          for (let s = 0.3; s < length; s += a.quay.railing === true ? 2.4 : a.quay.railing) {
            const x = line[0].x + line[0].tx * s - nx * 0.3, z = line[0].z + line[0].tz * s - nz * 0.3;
            posts.push([x, Y(x, z) + LIFT + top, z]);
          }
          details.stanchions.push(...posts.map(([x, y, z]) => ({ x, y, z, rot: 0 })));
          for (let k = 0; k < posts.length - 1; k++) for (const h of [0.55, 0.95]) details.chains.push({ a: [posts[k][0], posts[k][1] + h, posts[k][2]], b: [posts[k + 1][0], posts[k + 1][1] + h, posts[k + 1][2]] });
        }
        if (a.quay.rings) for (let s = 4 + R() * 2; s < length - 1; s += 7 + R() * 3) {
          const x = line[0].x + line[0].tx * s + nx * 0.05, z = line[0].z + line[0].tz * s + nz * 0.05;
          details.rings.push({ x, y: top - 0.5, z, rot: Math.atan2(nx, nz) });
        }
      } else if (a.kerb) {
        // (the kerb is laid inside the edge: at a convex corner the two edges' kerbs ran on over each other, their tops
        // in one plane with two UV runs — M15's kerbed squares; each now ends on the corner's bisector. Only ever
        // shortened: a reflex corner keeps the gap it had)
        const N = a.points.length, [m0, m1] = polygonMitre(a.points, i, (j) => !quayEdges.has(((j % N) + N) % N));
        const [k] = extrudeProfile(line, kerbProfile(top + 0.025, a.kerb.w).map(([u, v]) => [-u, v]), { side, y: YL, uvScale: 2.24, mitre: [Math.min(0, m0), Math.max(0, m1)] });
        add(k, kerbOf(), { shadow: true });
      } else if (top > 0.05) {
        const [k] = extrudeProfile(line, skirtProfile(top), { side, y: YL, uvScale: 2.24 });
        add(k, kerbOf(), { shadow: true });
      }
    });
  }
  const unseat = registerFooting(net, group, stats.meshes);
  buildDetails(details, group, geos, tier, stats);
  stats.ms = typeof performance !== 'undefined' ? Math.round(performance.now() - t0) : 0;
  return {
    group, stats, details, materials: mats,
    setQuality(q) { for (const m of mats) setPavementQuality(m, q); },
    dispose() { unseat?.(); group.removeFromParent(); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); },
  };
}

/** Embedded grooved tram rails (flush with the setts): polished head + dark groove per rail, per track. */
function buildRails(r, line, YL, add, stats) {
  const R = r.rails, steel = detailMaterial('steel'), groove = detailMaterial('groove');
  const offsets = R.tracks > 1 ? [-R.spacing / 2, R.spacing / 2] : [0];
  for (const o of offsets) for (const rs of [-1, 1]) {
    const t = R.offset + o + rs * R.gauge / 2;
    const [head] = extrudeProfile(line, [[-0.03, 0.008], [0.03, 0.008]], { side: 1, t, y: YL, uvScale: 1 });
    const [gr] = extrudeProfile(line, [[-rs * 0.03, 0.006], [-rs * 0.065, 0.006]], { side: 1, t, y: YL, uvScale: 1 });
    add(head, steel, { order: 1 }); add(gr, groove, { order: 1 });
    stats.rails += line[line.length - 1].s;
  }
}

let CHAIN = null;
/** Instanced drains, manholes, bollards, rings, stanchions (one draw call per part) + quay chains. */
function buildDetails(d, group, geos, tier, stats) {
  const put = (geo, mat, list, o) => {
    if (!list.length) return;
    geos.push(geo);
    const m = instanced(geo, mat, list, o);
    m.userData.pavement = true;
    group.add(m);
  };
  if (d.drains.length) {
    const g = drainGeometries();
    put(g.hole, detailMaterial('hole'), d.drains, { shadow: false });
    put(g.iron, detailMaterial('iron'), d.drains);
  }
  if (d.manholes.length) {
    const g = manholeGeometries();
    put(g.grate, detailMaterial('grate', tier), d.manholes, { shadow: false });
    put(g.iron, detailMaterial('iron'), d.manholes, { shadow: false });
  }
  put(bollardGeometry('quay'), detailMaterial('iron'), d.bollards.filter((b) => b.kind === 'quay'));
  put(ringGeometry(), detailMaterial('iron'), d.rings);
  put(new THREE.DodecahedronGeometry(1, 0).scale(1.3, 0.6, 1), detailMaterial('rubble', tier), d.rubble);
  put(bollardGeometry('street').scale(0.35, 1.15, 0.35), detailMaterial('iron'), d.stanchions);
  if (d.chains.length) {
    const g = wireGeometry(d.chains, { sag: 0.14, r: 0.012, seg: 8 });
    const m = new THREE.Mesh(g, CHAIN ||= applySway(new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.5, metalness: 0.7 })));
    m.castShadow = true; m.userData.pavement = true; geos.push(g); group.add(m);
  }
  stats.drains = d.drains.length; stats.manholes = d.manholes.length; stats.bollards = d.bollards.length;
}
