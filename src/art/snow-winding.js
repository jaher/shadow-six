/**
 * Snow maps draw the library GLBs as master drew them (faces audit lane 3, round 3; the snow look is frozen — user
 * 2026-11-12 "Every time you change something about snow you mess up"). tools/art/glb-winding.mjs turns the inside-out
 * faces of the shipped buildings, bridges and vehicles the right way round and twins the sheets seen from both sides;
 * in an asset a snow map draws it used to hold back every change that would face up, touch a roof or lie near one (the
 * props' snow is drawn by normal: art/terrain.js coverPropsWithSnow) — and the shipped files are shared, so those holds
 * applied on every map. Since round 3 those files carry the fixes (`--release-snow`) and, per changed primitive, a
 * record of master's primitive (glTF `extras.shadowSnowWinding`, tools/art/glb-winding-core.mjs writeSnowRecords):
 *   { tris, verts: master's triangle and vertex counts, flip / rot / dup: master's index rebuilt as the gameplay record
 *     rebuilds the authored one (art/gameplay-winding.js authoredIndex), nrm: [v, …] vertices whose normal the fix
 *     negated in place, tan: [v, …] whose tangent handedness, auth: master's gameplay record (or none), min / max:
 *     master's POSITION bounds when the fix widened them }
 * On a snow map (SNOW_WINDING_MAPS — tools/art/glb-winding-snow.json's `maps`) the libraries rebuild master's primitive
 * from it as the GLB loads (restoreSnowWinding, before any other fixup): its index, its attributes cut to master's vertex
 * count with the turned normals and handedness turned back, master's bounds — value for value what master's file
 * loaded (tests/unit/snow-winding.test.mjs). Every other map draws the fixes. The template of such a file is cached per
 * look (windingKey): a session that plays a snow map after another map loads it again.
 * @module art/snow-winding
 */
import * as THREE from 'three';
import { authoredIndex } from './gameplay-winding.js';
import { SNOW_WINDING_FILES } from './snow-winding-files.js';

export const SNOW_RECORD = 'shadowSnowWinding';

/** The maps that draw the snow look (snow theatre or snow lighting: tools/art/glb-winding-snow.json `maps`). */
export const SNOW_WINDING_MAPS = new Set(['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'e03', 'e06', 'e07']);

let snowMap = false;
/** The map being prepared (art/building-props.js prepareMissionArt, art/vehicle-model.js prepareVehicleArt). */
export function setWindingMap(id) { snowMap = SNOW_WINDING_MAPS.has(id); }
/** Does the map being prepared draw master's winding (a snow map)? */
export const snowWindingMap = () => snowMap;

/**
 * Should this library file (its path under assets/models/, e.g. 'vehicles/rail/wagon_tank_grey.glb') load as master
 * drew it? (a snow map and a file with snow records)
 */
export const snowWindingFile = (rel) => snowMap && SNOW_WINDING_FILES.has(rel);

/** The cache key suffix of a loaded file's template: its snow-map look is a template of its own. */
export const windingKey = (rel) => (snowWindingFile(rel) ? '@snow' : '');

/** GLTFLoader's getNormalizedComponentScale (KHR_mesh_quantization): the bounds of a normalized POSITION. */
const NORM_SCALE = { 5120: 1 / 127, 5121: 1 / 255, 5122: 1 / 32767, 5123: 1 / 65535 };

/** Raw component array, stride and offset of an attribute (interleaved or not). */
function rawOf(A) {
  return A.isInterleavedBufferAttribute ? { arr: A.data.array, st: A.data.stride, of: A.offset } : { arr: A.array, st: A.itemSize, of: 0 };
}

/**
 * Rebuild master's primitive in place of every recorded one of a freshly loaded GLB (GLTFLoader result), before the
 * gameplay record is registered (art/gameplay-winding.js registerAuthoredWinding reads `userData.snowAuth`) and before any
 * load fixup. @returns {number} geometries rebuilt
 */
export function restoreSnowWinding(gltf) {
  const json = gltf?.parser?.json, assoc = gltf?.parser?.associations;
  if (!json || !assoc || !gltf.scene) return 0;
  const done = new Set(), attrs = new Map(), ibs = new Map();
  let n = 0;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const a = assoc.get(o);
    const pd = a && a.meshes != null && a.primitives != null ? json.meshes[a.meshes]?.primitives?.[a.primitives] : null;
    const rec = pd?.extras?.[SNOW_RECORD], g = o.geometry;
    if (!rec || !g || done.has(g)) return;
    done.add(g);
    restoreGeometry(g, rec, json.accessors[pd.attributes.POSITION], attrs, ibs);
    n++;
  });
  return n;
}

/** One geometry back to master's (see restoreSnowWinding). `attrs` / `ibs`: an attribute or buffer two geometries share, cut once. */
export function restoreGeometry(g, rec, posAccessor, attrs = new Map(), ibs = new Map()) {
  if (g.index) {
    const I = g.index, ix = authoredIndex(I.array, rec), arr = new I.array.constructor(ix.length);
    arr.set(ix);
    g.setIndex(new THREE.BufferAttribute(arr, 1));
  }
  const nrm = rec.nrm || [], tan = rec.tan || [];
  for (const [name, A] of Object.entries(g.attributes)) {
    let B = attrs.get(A);
    if (!B) {
      if (A.isInterleavedBufferAttribute) {
        let ib = ibs.get(A.data);
        if (!ib) { ib = new THREE.InterleavedBuffer(A.data.array.subarray(0, rec.verts * A.data.stride), A.data.stride); ibs.set(A.data, ib); }
        B = new THREE.InterleavedBufferAttribute(ib, A.itemSize, A.offset, A.normalized);
      } else B = new THREE.BufferAttribute(A.array.subarray(0, rec.verts * A.itemSize), A.itemSize, A.normalized);
      B.name = A.name;
      attrs.set(A, B);
      // the normals and handedness the fix turned, turned back (in the decoded storage: the octahedral and plain
      // encodings both decode a negated normal to the exact negation — tests/unit/glb-winding.test.mjs)
      const { arr, st, of } = rawOf(B);
      if (name === 'normal') for (const v of nrm) for (let c = 0; c < 3; c++) arr[v * st + of + c] = -arr[v * st + of + c];
      if (name === 'tangent') for (const v of tan) arr[v * st + of + 3] = -arr[v * st + of + 3];
    }
    g.setAttribute(name, B);
  }
  if (rec.min && rec.max) {
    // (GLTFLoader computeBounds: master's accessor bounds, dequantized; the sphere around the box)
    const s = posAccessor?.normalized ? NORM_SCALE[posAccessor.componentType] ?? 1 : 1;
    const box = new THREE.Box3(new THREE.Vector3(rec.min[0], rec.min[1], rec.min[2]), new THREE.Vector3(rec.max[0], rec.max[1], rec.max[2]));
    if (s !== 1) { box.min.multiplyScalar(s); box.max.multiplyScalar(s); }
    const sphere = new THREE.Sphere();
    box.getCenter(sphere.center);
    sphere.radius = box.min.distanceTo(box.max) / 2;
    g.boundingBox = box; g.boundingSphere = sphere;
  }
  g.userData.snowAuth = rec.auth || null; // master's gameplay record (art/gameplay-winding.js)
  return g;
}
