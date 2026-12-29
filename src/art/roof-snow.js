/** Replace the kit's open, roughly cut snow aprons on intact pitched roofs. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { scopedMemo } from '../engine/scoped-assets.js';
import { snowScan } from './snow-crust.js';
import { SNOW_LIGHT } from './terrain/snow-light.js';
import { snowControls } from '../engine/snow-layers.js';
import { antiTile } from './anti-tiling.js';
import { driftSections, buildDrift, bearing } from './roof-drift.js';

const drifts = new Map(), finishes = new Map();
const fullAprons = new WeakMap();

/** Wind-hardened grains shared with winter fence caps. */
export function windCrust() {
  return scopedMemo('roof', finishes, 'crust', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    m.name = 'roof:wind-crust';
    m.userData.snowCover = true; // already snow, keep the albedo and refrozen grains
    if (typeof document === 'undefined') return m;
    m.map = snowScan('diff');
    m.normalMap = snowScan('nor');
    m.normalScale.setScalar(1.32);
    m.aoMap = m.roughnessMap = snowScan('arm');
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, snowControls);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', SNOW_LIGHT + '\nvoid main() {')
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          vec3 crestN = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
          vec3 crestP = cameraPosition - mat3(transpose(viewMatrix)) * vViewPosition;
          frostLight(crestP.xz, crestN, geometryViewDir, 1. - glaze, .65,
            reflectedLight.directDiffuse, reflectedLight.indirectDiffuse, reflectedLight.directSpecular);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = normalize(mix(nonPerturbedNormal, normal, snowCrust * (1. - .28 * snowWrap)));`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Blue translucent edges and the clear ice teeth take a tighter highlight.
        float glaze = smoothstep(0.13, 0.42, vColor.b - vColor.r);
        roughnessFactor = mix(roughnessFactor, 0.24, glaze);`);
    };
    return antiTile(m, { kind: 'iso', rot: .52, grime: 0, macro: .27 });
  }, { free: m => m.dispose() });
}

/** E06's timber house has a strip of summer ivy along its ridge. The
 * rectangular backs of all 25 cards stick through the cornice. Retain
 * their measured envelope, but keep them out of the winter colour,
 * reflection and shadow passes. Only touch the instance, never the kit. */
export function buryRidgeIvy(instance, name, winter) {
  if (!winter || name !== 'house_halftimber_a') return;
  instance.traverse(o => {
    if (!o.isMesh || !o.material.name.startsWith('kit:foliage_atlas')) return;
    o.material = scopedMemo('roof', finishes, 'dormant', () =>
      new THREE.MeshBasicMaterial({ visible: false }), { free: m => m.dispose() });
    o.castShadow = false;
  });
}

/** Remember the actual snow primitives before turf is re-dressed as snow.
 * Keep all indices in place until the authored coplanar and chimney work is
 * complete. Snow on the ground, sill, flue, dormer or platform stays. */
export function kitSnow(root, name) {
  const sections = driftSections(name);
  if (!sections) return null;
  const parts = [];
  root.traverse(o => {
    if (o.isMesh && /^(?:kit:snow(?:~|$)|(?:kit:)?decals$)/.test(o.material.name)) parts.push(o);
  });
  return () => {
    root.updateMatrixWorld(true);
    for (const o of parts) cutApron(o, sections);
    root.traverse(o => {
      if (!o.isMesh || !/^kit:(?:roof_|tar_paper)/.test(o.material.name)) return;
      // Exposed slates in the slide channel. The general top-facing
      // prop pass would fill them with solid white a second time.
      o.material.userData.snowCover = true;
      o.material.aoMapIntensity = .32;
    });
  };
}

function cutApron(mesh, sections) {
  const g = mesh.geometry, p = g.attributes.position, index = g.index?.array, keep = [];
  const decal = mesh.material.name.endsWith('decals');
  const ice = mesh.material.name === 'kit:snow~cce0f7';
  const count = index?.length ?? p.count;
  const mid = new THREE.Vector3(), v = new THREE.Vector3();
  const base = decal ? -.09 : ice ? -.95 : -.38;
  function onRoof(section) {
    const { lo, hi, span, turn, center } = section;
    const u = turn ? mid.z : mid.x, v = (turn ? -mid.x : mid.z) - center;
    if (u < lo - .24 || u > hi + .24 || Math.abs(v) > span + .51) return false;
    const height = mid.y - bearing(section, u, v);
    return height >= base && height <= .77;
  }
  for (let j = 0; j < count; j += 3) {
    const a = index ? index[j] : j, b = index ? index[j + 1] : j + 1, c = index ? index[j + 2] : j + 2;
    mid.fromBufferAttribute(p, a).add(v.fromBufferAttribute(p, b)).add(v.fromBufferAttribute(p, c))
      .multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
    if (!sections.some(onRoof)) keep.push(a, b, c);
  }
  if (keep.length === count) return;
  // The untouched position buffer and original triangle list still define
  // every measured top, sight blocker, hull and overhead raster cell.
  const drawn = new THREE.BufferGeometry();
  drawn.attributes = { ...g.attributes };
  drawn.setIndex(keep);
  drawn.boundingSphere = g.boundingSphere;
  drawn.boundingBox = g.boundingBox;
  setGameplayGeometry(drawn, gameplayGeometry(g));
  fullAprons.set(drawn, g);
  mesh.geometry = drawn;
}

/** M07 h_6 raises its submerged quay to a floor on the instance's own
 * vertex copy. Reuse that copy for measurement with the uncut indices. */
export function keepApronOnFloor(source, lifted) {
  const original = fullAprons.get(source);
  if (!original) return;
  const full = new THREE.BufferGeometry();
  full.attributes = { position: lifted.attributes.position };
  full.index = original.index;
  setGameplayGeometry(lifted, full);
}

/** A single skin outside the LOD groups. The same cornice is visible at every
 * distance, including when a late GLB arrives or the kit becomes a batch. */
export function addRoofSnow(parent, name, meta, placements, winter = false) {
  const sections = driftSections(name, winter);
  if (!sections) return;
  const geo = scopedMemo('roof:geometry', drifts, name, () => {
    const sheets = sections.map(section => buildDrift(section, meta.anchors));
    const g = sheets.length > 1 ? mergeGeometries(sheets) : sheets[0];
    g.userData.shared = true;
    return g;
  }, {
    bytes: g => 2 * (g.index.array.byteLength + Object.values(g.attributes).reduce((n, a) => n + a.array.byteLength, 0)),
    free: g => g.dispose(),
  });
  const o = placements ? new THREE.InstancedMesh(geo, windCrust(), placements.length) : new THREE.Mesh(geo, windCrust());
  if (placements) placements.forEach((matrix, i) => o.setMatrixAt(i, matrix));
  o.name = 'roof-drift:' + name;
  o.userData.clip = false;
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
}

/** E07 builds its own Tyrolean roofs over the hidden library proxies. Keep
 * their coordinates in the carpenter's frame so the eaves follow the rafters
 * exactly, even on rotated farms. The dormers, hoods and wall drifts remain
 * part of the individual buildings. */
export function addAlpineRoof(parent, { frame, flues = [], ...section }) {
  const [x, z] = frame.at(0, 0);
  const anchors = flues.map(([u, v]) => ({ kind: 'chimney', pos: [u, 0, v] }));
  const geo = buildDrift({ deck: .10, ...section, center: 0, phase: x * .7 + z * .53 }, anchors);
  const mesh = new THREE.Mesh(geo, windCrust());
  mesh.name = 'roof-drift:' + parent.name;
  mesh.userData.clip = false;
  mesh.rotation.y = -frame.rot;
  mesh.position.set(x, 0, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
