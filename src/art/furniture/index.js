/**
 * Street furniture builder (PROGRESS step 3p): lamps (lamps.js), benches, bollards, Morris columns, signs, milestones,
 * level crossings, fences, telegraph lines + the wires of mission `telegraph_pole` structures (`wireTo`).
 * Identical pieces share one merged geometry per material and are drawn instanced; the lamp list doubles as the
 * light-emitter list for render/street-lights.js (night: emissive glass, pooled real lights, ground light pools).
 * @module art/furniture
 */
import * as THREE from 'three';
import { splitFence } from './split-fence.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lampParts, LAMP_LIGHT } from './lamps.js';
import { propParts, signTexture, wireGeometry, fenceParts } from './street-props.js';
import { dressingMaterial, buildPole, buildWallInsulators } from '../dressing.js';
import { applySway } from '../cloth-wind.js';
import { scopedMemo } from '../../engine/scoped-assets.js';
import { cablePoints, conductorSpans } from '../cable-attach.js';

const HAS_DOM = typeof document !== 'undefined';
const MAT = new Map();
/** Shared furniture materials. glass: lit lantern glass (emissive driven by street-lights), glassDim: blackout. */
export function furnitureMaterial(name, extra = null) {
  const key = name + (extra ? '|' + extra : '');
  // a board / poster face owns a canvas texture (street-props signTexture): scoped with it to the missions that draw it
  if (HAS_DOM && (name === 'sign' || name === 'poster')) return scopedMemo('furniture:mat', MAT, key, () => makeMaterial(name, extra, key), { free: (m) => m.dispose() });
  if (MAT.has(key)) return MAT.get(key);
  const m = makeMaterial(name, extra, key);
  MAT.set(key, m);
  return m;
}

function makeMaterial(name, extra, key) {
  const S = (o) => new THREE.MeshStandardMaterial(o);
  let m;
  switch (name) {
    case 'iron': m = S({ color: 0x1b221d, roughness: 0.5, metalness: 0.55 }); break;
    case 'glass': m = S({ color: 0x0b0a08, roughness: 0.25, metalness: 0.0, emissive: 0xffa24c, emissiveIntensity: 0 }); break;
    case 'glassDim': m = S({ color: 0x1d2330, roughness: 0.1, metalness: 0.1, emissive: 0x8fa6ff, emissiveIntensity: 0 }); break;
    case 'glassBroken': m = S({ color: 0x141412, roughness: 0.35, metalness: 0.2 }); break;
    case 'enamel': m = S({ color: 0xe8e5da, roughness: 0.3, metalness: 0.05, side: THREE.DoubleSide }); break;
    case 'hood': m = S({ color: 0x101010, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }); break;
    case 'wire': m = applySway(S({ color: 0x1e1e1e, roughness: 0.55, metalness: 0.4 })); break;
    case 'white': m = S({ color: 0xe6e3da, roughness: 0.6 }); break;
    case 'red': m = S({ color: 0xa3261e, roughness: 0.55 }); break;
    case 'wood': case 'timber': m = HAS_DOM ? dressingMaterial('creosote') : S({ color: 0x3f3226 }); break;
    case 'planks': m = HAS_DOM ? dressingMaterial('planks') : S({ color: 0x6d5d4a }); break;
    case 'poster': m = S({ color: 0xffffff, map: signTexture('poster'), roughness: 0.85 }); break;
    case 'sign': m = S({ color: 0xffffff, map: signTexture(extra?.split('|')[0] || 'plate', extra?.split('|')[1] || ''), roughness: 0.5 }); break;
    default: m = S({ color: 0x808080 });
  }
  m.name = `furniture:${key.replace(/[^\w|:.-]/g, "_")}`; // (SHADER_NAME: no newlines)
  return m;
}

const merged = (list) => (list.length ? mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false) : null);
const _o = new THREE.Object3D();

/**
 * @param {{items: object[], lines: object[]}} F expanded furniture (world/roads.js expandFurniture)
 * @param {{groundAt?:(x:number,z:number)=>number, poles?:{object3d:THREE.Object3D, def:object}[], polesById?:Map, snow?:boolean}} ctx (snow: the props' snow cover lies on the wires)
 * @returns {{group, emitters: object[], stats: object, dispose(): void}}
 */
export function buildFurniture(F, ctx = {}) {
  const group = new THREE.Group(); group.name = 'furniture';
  const Y = ctx.groundAt || (() => 0), geos = [], emitters = [];
  const stats = { lamps: 0, props: 0, poles: 0, wireSpans: 0, instanced: 0 };
  const buckets = new Map();   // key → {parts, list}
  const bucket = (key, make) => { if (!buckets.has(key)) buckets.set(key, { parts: make(), list: [] }); return buckets.get(key); };
  for (const it of F.items) {
    if (it.kind === 'fence' || it.kind === 'telegraph') continue;
    const y = it.y ?? Y(it.x, it.z);
    if (it.kind === 'lamp') {
      const key = `lamp|${it.variant}|${it.hooded ? 1 : 0}|${it.damaged ? 1 : 0}${it.circuit ? `|${it.circuit}` : ''}`;
      const b = bucket(key, () => lampParts(it.variant, { hooded: it.hooded }));
      b.damaged = it.damaged; b.hooded = it.hooded; b.circuit = it.circuit;
      b.list.push({ ...it, y });
      stats.lamps++;
      const ang = -it.rot, lean = ((it.lean || 0) * Math.PI) / 180;
      _o.position.set(it.x, y, it.z); _o.rotation.set(0, ang, lean ? -lean : 0); _o.updateMatrix();
      const L = LAMP_LIGHT[it.variant] || LAMP_LIGHT.paris_single;
      for (const p of [b.parts.light, b.parts.light.extra].filter(Boolean)) {
        const w = new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(_o.matrix);
        emitters.push({ x: w.x, y: w.y, z: w.z, ground: y, variant: it.variant, kind: b.parts.light.kind || 'lamp', hooded: !!it.hooded, lit: it.lit !== false && !it.damaged,
          color: L.color, intensity: L.intensity * (it.hooded ? 0.25 : 1), range: L.range * (it.hooded ? 0.6 : 1), pool: L.pool * (it.hooded ? 0.55 : 1), rot: it.rot, id: it.id,
          ...(it.y != null ? { ownY: true } : {}), ...(it.circuit ? { circuit: it.circuit } : {}), // (ownY: a lamp set on a raised level: its pool lies there)
          ...(it.poolOpts ? { poolOpts: it.poolOpts } : {}) }); // (poolOpts {gain, fwd, scale, long}: its ground pool — opt-in, render/street-lights)
      }
    } else {
      const text = it.text ?? (it.kind === 'milestone' ? 'N 13\n12 km' : it.variant === 'fingerpost' ? '' : 'STAVANGER');
      const key = `${it.kind}|${it.variant ?? ''}|${it.w ?? ''}|${it.gauge ?? ''}|${text}`;
      const b = bucket(key, () => ({ parts: propParts(it.kind, it) }));
      b.signKind = it.kind === 'milestone' ? 'milestone' : it.variant === 'wehrmacht' || it.variant === 'fingerpost' ? 'wehrmacht' : 'plate';
      b.text = it.variant === 'fingerpost' && !it.text ? 'SOLA 4 km' : text;
      b.list.push({ ...it, y });
      stats.props++;
    }
  }
  for (const [key, b] of buckets) {
    const P = b.parts.parts || b.parts;
    for (const [mname, list] of Object.entries(P)) {
      if (!Array.isArray(list) || !list.length) continue;
      const geo = merged(list);
      let mat;
      if (mname === 'glass') mat = furnitureMaterial(b.damaged ? 'glassBroken' : b.hooded ? 'glassDim' : 'glass', b.circuit && !b.damaged ? `circuit:${b.circuit}` : null);
      else if (mname === 'sign') mat = furnitureMaterial('sign', `${b.signKind}|${b.text}`);
      else mat = furnitureMaterial(mname);
      const m = new THREE.InstancedMesh(geo, mat, b.list.length);
      b.list.forEach((p, i) => {
        const lean = ((p.lean || 0) * Math.PI) / 180;
        _o.position.set(p.x, p.y, p.z); _o.rotation.set(0, -p.rot, lean ? -lean : 0); _o.scale.setScalar(1); _o.updateMatrix();
        m.setMatrixAt(i, _o.matrix);
      });
      m.castShadow = mname !== 'glass' && mname !== 'wire'; m.receiveShadow = true;
      m.computeBoundingSphere();
      m.name = `furniture:${key}:${mname}`;
      if (mname === 'glass') m.userData.lampGlass = true;
      geos.push(geo); group.add(m); stats.instanced++;
    }
  }
  const wireSpans = [];
  for (const it of F.items) {
    if (it.kind !== 'fence') continue;
    if (it.variant === 'picket' || it.variant === 'rail') {
      for (const m of splitFence(it.points, it.variant, it.h, Y, ctx.snow)) {
        m.name = `furniture:fence:${it.variant}`;
        geos.push(m.geometry); group.add(m);
      }
      stats.fences = (stats.fences || 0) + 1;
      continue;
    }
    const P = fenceParts(it.points, it.variant, it.h, Y);
    for (const [mname, list] of Object.entries(P)) {
      if (!list.length) continue;
      if (mname === 'wire') { wireSpans.push(...list); continue; }
      const geo = merged(list), m = new THREE.Mesh(geo, furnitureMaterial(mname));
      m.castShadow = true; m.receiveShadow = true; m.name = `furniture:fence:${it.variant}`;
      geos.push(geo); group.add(m);
    }
    stats.fences = (stats.fences || 0) + 1;
  }
  buildLines(F, ctx, group, geos, stats, Y, wireSpans);
  return {
    group, emitters, stats,
    dispose() { group.removeFromParent(); for (const g of geos) g.dispose(); group.traverse((o) => { if (o.isMesh && o.userData.ownGeo) o.geometry.dispose(); }); },
  };
}

/**
 * Telegraph lines (poles + wires) and the wires of mission telegraph_pole structures (power pylons included). Every
 * conductor runs between two models' own fixing points (`cable:<k>` nodes, art/cable-attach.js) read in world space
 * once the model stands where it is drawn: a pole's pin insulators, a pylon's suspension clamps.
 */
function buildLines(F, ctx, group, geos, stats, Y, extra = []) {
  const spans = [];
  const fenceWire = extra.length ? wireGeometry(extra, { sag: 0.05, r: 0.004, seg: 4, inward: !!ctx.snow }) : null;
  if (fenceWire) { const m = new THREE.Mesh(fenceWire, furnitureMaterial('wire')); m.name = 'furniture:fence-wire'; geos.push(fenceWire); group.add(m); }
  for (const line of F.lines) {
    line.poles.forEach((p, k) => {
      if (k === 0 && line.ghostFirst) {
        // an edge run's first pole is the map line's own end pole: not drawn twice, its wires leave from that pole
        const own = F.lines.find((l) => !l.ghostFirst && l.poles[0]?.fix && l.poles.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.5));
        const q = own?.poles.find((r) => Math.hypot(r.x - p.x, r.z - p.z) < 0.5);
        if (q?.fix) { p.fix = q.fix; return; }
      }
      const g = buildPole({ h: line.h, wires: line.wires });
      g.position.set(p.x, Y(p.x, p.z), p.z); g.rotation.y = -p.rot;
      g.traverse((o) => { if (o.isMesh) o.userData.ownGeo = true; });
      group.add(g); stats.poles++;
      p.fix = cablePoints(g);
    });
    for (let k = 0; k < line.poles.length - 1; k++) spans.push(...conductorSpans(line.poles[k].fix, line.poles[k + 1].fix));
    for (const d of line.drops || []) {
      const src = d.from === 'first' ? line.poles[0] : typeof d.from === 'number' ? line.poles[d.from] : line.poles[line.poles.length - 1];
      if (!src?.fix?.length) continue;
      const rack = buildWallInsulators({ wires: d.wires ?? line.wires, span: d.span });
      rack.position.set(d.x, (d.ground ?? Y(d.x, d.z)) + (d.y ?? 3), d.z);
      rack.rotation.y = -(d.rot ?? 0);
      rack.traverse((o) => { if (o.isMesh) o.userData.ownGeo = true; });
      group.add(rack);
      spans.push(...conductorSpans(src.fix, cablePoints(rack)));
    }
  }
  // mission structures: telegraph_pole {wireTo} (M1 coast road, M3 pylons, …) — orient unrotated poles across their line
  const poles = ctx.poles || [], byId = new Map(poles.filter((p) => p.def.id).map((p) => [p.def.id, p]));
  for (const p of poles) {
    const to = p.def.wireTo && byId.get(p.def.wireTo);
    const from = poles.find((q) => q.def.wireTo === p.def.id);
    const dx = (to ? to.def.x : p.def.x) - (from ? from.def.x : p.def.x), dz = (to ? to.def.z : p.def.z) - (from ? from.def.z : p.def.z);
    p.rot = p.def.rot ?? (dx || dz ? Math.atan2(dz, dx) + Math.PI / 2 : 0);
    if (p.def.rot == null && p.object3d?.rotation) p.object3d.rotation.y = -p.rot;
  }
  for (const p of poles) {
    const to = p.def.wireTo && byId.get(p.def.wireTo);
    if (to) spans.push(...conductorSpans(cablePoints(p.object3d), cablePoints(to.object3d)));
  }
  if (!spans.length) return;
  const geo = wireGeometry(spans, { inward: !!ctx.snow }); // (ctx.snow: the props' snow cover lies on them)
  const m = new THREE.Mesh(geo, furnitureMaterial('wire'));
  m.castShadow = true; m.name = 'furniture:wires';
  // each conductor's fixing nodes, in geometry order (geo.userData.spans: its end rings): tests/power-lines measures
  // the drawn ends against the models' fixing points
  m.userData.cableSpans = spans.map((s) => ({ a: s.an, b: s.bn }));
  geos.push(geo); group.add(m);
  stats.wireSpans = spans.length;
}
