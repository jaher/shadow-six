// Copied from scratchpad chars/commandos_b/pipeline/web/squad_extras.js by tools/characters/consolidate/copy_runtime.py (imports/URLs rewritten; moved to src/art/characters in art integration 2). CC0 project code.
// squad_extras.js - seeded kit extras per man (bible §5.2 "equipment variation"), procedural, own work (CC0).
// Every rifleman already carries belt, Y-straps, pouches, bread bag, canteen, gas-mask can and bayonet (baked). On top,
// per seed: M31 mess tin on the Y-strap back, rolled Zeltbahn across the back of the belt, entrenching tool on the left
// hip, helmet band (+ foliage sprigs), gas-cape pouch on the chest strap. Items are placed from the man's own skinned
// surface (back / hip / helmet extents measured at spawn) and parented to spine_03 / pelvis / Head, so they follow
// the animation. The tin, shelter roll and carrier use one material and three static mesh batches.
import * as THREE from 'three';
import { fieldItem } from './squad-carry.js';
import { mulberry32 } from '../pipeline/variety.js';
import { sessionCache, dataKey } from '../../../engine/asset-cache.js';
import { geometryHash } from '../../../world/placement-visual.js';

const M = {};
function mat(k) {
  if (M[k]) return M[k];
  const S = (c, ro, me = 0) => new THREE.MeshStandardMaterial({ color: new THREE.Color(...c), roughness: ro, metalness: me });
  M[k] = { band: S([0.02, 0.02, 0.018], 0.8), leaf: S([0.03, 0.05, 0.015], 0.85), leaf2: S([0.06, 0.07, 0.02], 0.85),
    cape: S([0.07, 0.075, 0.055], 0.85) }[k];
  if (k === 'leaf' || k === 'leaf2') M[k].side = THREE.DoubleSide;
  return M[k];
}
const mesh = (geo, k) => { const m = new THREE.Mesh(geo, mat(k)); m.castShadow = true; m.receiveShadow = true; return m; };
// one geometry per item shape for every man (never disposed per man): the kit of a whole platoon draws as one
// instanced batch per item (art/kit-batch.js)
const GEO = new Map();
const geo = (Ctor, ...a) => {   // (keyed by the class itself: names are mangled in the web build)
  let byArgs = GEO.get(Ctor); if (!byArgs) GEO.set(Ctor, (byArgs = new Map()));
  const k = a.join(','); let g = byArgs.get(k); if (!g) byArgs.set(k, (g = new Ctor(...a)));
  return g;
};

// skinned surface sample in root-local (unscaled) space at the current pose. Session cache (engine/asset-cache.js):
// the same body (content-hashed geometry) in the same pose (bone matrices relative to the root) gives the same
// samples, so a restart does not skin every soldier's vertices again. The samples are only read.
function surface(h) {
  const root = h.object, inv = new THREE.Matrix4(); root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
  const m = new THREE.Matrix4();
  let ok = true;
  const key = dataKey((k) => root.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible || !o.geometry.attributes._mask || o.name === 'headgear') return;
    const gh = geometryHash(o.geometry);
    if (!gh) { ok = false; return; }
    k.str(gh); k.floats(m.multiplyMatrices(inv, o.matrixWorld).elements); k.floats(o.bindMatrix.elements);
    if (o.morphTargetInfluences) k.floats(o.morphTargetInfluences);
    for (const [i, b] of o.skeleton.bones.entries()) { k.floats(m.multiplyMatrices(inv, b.matrixWorld).elements); k.floats(o.skeleton.boneInverses[i].elements); }
  }));
  return ok ? sessionCache.memo(`surface:${key}`, () => surfaceNow(root, inv), { bytes: (P) => P.length * 8 }) : surfaceNow(root, inv);
}
function surfaceNow(root, inv) {
  const pts = [], v = new THREE.Vector3();
  root.traverse(o => {
    if (!o.isSkinnedMesh || !o.visible || !o.geometry.attributes._mask || o.name === 'headgear') return;
    // SkinnedMesh.getVertexPosition already applies the bone transform.
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 2) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(inv); pts.push(v.x, v.y, v.z); }
  });
  return pts;
}
const backZ = (P, y, hw = 0.07) => { let z = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < 0.025 && Math.abs(P[i]) < hw) z = Math.min(z, P[i + 2]); return z; };
// The rifle stands on a diagonal across the middle of the back.
// Sample the local cloth where the tin, roll and blade actually rest.
function patchZ(P, x, y) {
  let depth=-Infinity;
  for (let i=0; i<P.length; i+=3) {
    const a=Math.abs(P[i]-x), b=Math.abs(P[i+1]-y);
    if (a>.084 || b>.067 || P[i+2]>0) continue;
    depth=Math.max(depth,-P[i+2]-.65*Math.max(0,a-.028)-.36*Math.max(0,b-.038));
  }
  return -Math.max(.059,Math.min(depth,.15));
}
const sideX = (P, y, s) => { let x = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < 0.025 && P[i + 2] < 0.02) x = s > 0 ? Math.max(x, P[i]) : Math.min(x, P[i]); return x; };

function place(h, bone, obj, pos, rotY = 0, rotX = 0, rotZ = 0) {
  obj.position.copy(pos); obj.rotation.set(rotX, rotY, rotZ); h.object.add(obj); h.object.updateMatrixWorld(true);
  (h.bones[bone] || h.object).attach(obj);
}

export function addExtras(h, j, info) {
  const r = mulberry32(j.seed ^ 0xe7a5), B = h.bones, got = [];
  const P = surface(h); if (!P.length) return got;
  const belt = info.beltZ || (info.sockets || {}).beltZ || 1.05;
  // mess tin (kidney shape ~ 17 x 11 x 8 cm) high on the back, lid strap
  if (r() < 0.55) {
    const y = belt + .171 + r() * .018, x = -.153 + (r()-.5)*.012, z = patchZ(P, -.096, y) - .035;
    const g = fieldItem('mess_tin');
    place(h, 'spine_03', g, new THREE.Vector3(x, y, z), .16, 0, (r() - .5) * .09); got.push('mess_tin');
  }
  // rolled Zeltbahn across the back above the belt
  if (r() < 0.4) {
    const y=belt+.066, z=patchZ(P,-.074,y)-.041;
    const roll = fieldItem('zeltbahn');
    roll.scale.y=.87; // Fold the corners in between the sling and rising wrist.
    place(h, 'spine_01', roll, new THREE.Vector3(-.099, y, z), .15, 0, Math.PI / 2 - .06); got.push('zeltbahn');
  }
  // entrenching tool (blade in leather carrier + handle) behind the left hip
  if (r() < 0.5) {
    const y=belt-.119, x=sideX(P,y,1)*.967, z=-.018;
    const g = fieldItem('shovel');
    place(h, 'pelvis', g, new THREE.Vector3(x, y, z), -1.32, -.04, -.04); got.push('shovel');
  }
  // gas-cape pouch on the chest (gas-mask can strap)
  if (r() < 0.3) {
    const y = belt + 0.28, z = -backZ(P, y) * 0 + 0.0; const zf = (() => { let m = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < 0.025 && Math.abs(P[i] + 0.06) < 0.04) m = Math.max(m, P[i + 2]); return m; })();
    const p = mesh(geo(THREE.BoxGeometry, 0.1, 0.075, 0.03), 'cape');
    place(h, 'spine_03', p, new THREE.Vector3(-0.06, y, zf + 0.015 + z), 0, 0.1, 0.25); got.push('gas_cape');
  }
  // helmet band (+ foliage) - measured from the helmet mesh itself
  const hg = h.parts.headgear || Object.values(h.parts).find(m => m.name.includes('headgear'));
  if (hg && B.Head && r() < 0.45 && false) {   // disabled: a dark band reads as a torn helmet rim at close zoom (review)
    const inv = new THREE.Matrix4().copy(h.object.matrixWorld).invert(), v = new THREE.Vector3(), Q = [];
    const n = hg.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) { hg.getVertexPosition(i, v); if (hg.isSkinnedMesh) hg.applyBoneTransform(i, v); v.applyMatrix4(hg.matrixWorld).applyMatrix4(inv); Q.push(v.clone()); }
    const ymax = Math.max(...Q.map(q => q.y)), ymin = Math.min(...Q.map(q => q.y));
    const yb = ymin + (ymax - ymin) * 0.52, ring = Q.filter(q => Math.abs(q.y - yb) < 0.012);
    if (ring.length > 8) {
      const cx = ring.reduce((a, q) => a + q.x, 0) / ring.length, cz = ring.reduce((a, q) => a + q.z, 0) / ring.length;
      const rx = Math.max(...ring.map(q => Math.abs(q.x - cx))), rz = Math.max(...ring.map(q => Math.abs(q.z - cz)));
      const g = new THREE.Group();
      const band = mesh(new THREE.CylinderGeometry(1, 1, 0.018, 24, 1, true), 'band'); band.scale.set(rx + 0.004, 1, rz + 0.004); g.add(band);
      if (r() < 0.7) for (let k = 0, nk = 3 + Math.floor(r() * 4); k < nk; k++) {
        const a = (r() - 0.5) * Math.PI * 1.6 + (r() < 0.5 ? 0 : Math.PI), len = 0.07 + r() * 0.06;
        const leaf = mesh(new THREE.ConeGeometry(0.018 + r() * 0.012, len, 4, 1, true), r() < 0.5 ? 'leaf' : 'leaf2');
        leaf.position.set(Math.sin(a) * (rx + 0.006), len * 0.35, Math.cos(a) * (rz + 0.006));
        leaf.rotation.set(Math.cos(a) * -0.5, 0, Math.sin(a) * 0.5); g.add(leaf);
      }
      place(h, 'Head', g, new THREE.Vector3(cx, yb, cz)); got.push('helmet_band');
    }
  }
  h.extras = got;
  return got;
}
