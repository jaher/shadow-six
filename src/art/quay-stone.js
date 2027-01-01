/** The Seine's granite flags, parapet masonry and water stain. Metres throughout. */
import { SEINE_LEVEL, SEINE_SHIFT } from './m15-seine.js';
import * as THREE from 'three';
import { scopedMemo } from '../engine/scoped-assets.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { atNoiseTexture } from './anti-tiling.js';
import { softBox } from './surface.js';

const BASE = new URL('../../assets/textures/quay/', import.meta.url).href;
const materials = new Map();

// Ironwork on the water side. The cast-iron scan is already charcoal
// (mean 34/255), so don't multiply it by another coat of black paint.
// Keep the same packed ARM and normal maps as the bollards.
export function quayIron(base) {
  return scopedMemo('paris:quay', materials, 'iron', () => {
    const mat = base.clone();
    mat.name = 'paris:quay_iron';
    mat.color.setRGB(2.3, 2.25, 2.18);
    mat.emissive.set(0);
    mat.metalness = .86;
    mat.roughness = .8;
    mat.onBeforeCompile = weatherIron;
    return mat;
  }, { free: mat => mat.dispose() });
}

function weatherIron(shader) {
  shader.uniforms.uWash = { value: atNoiseTexture() };
  const pos = 'varying vec4 vIron;\n';
  shader.vertexShader = pos + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vIron = vec4((modelMatrix * vec4(transformed, 1.)).xyz, normal.y);`);
  shader.fragmentShader = pos + 'uniform sampler2D uWash;\n' + shader.fragmentShader.replace('#include <metalnessmap_fragment>', `
    #include <metalnessmap_fragment>
    vec3 ironNoise = texture2D(uWash, vIron.xz * 1.72 + vec2(.7, 1.23) * vIron.y).rgb;
    float waterline = vIron.y - (${SEINE_LEVEL.toFixed(3)}) + .17 * (ironNoise.x - .5);
    float spray = 1. - smoothstep(.0, .39, waterline);
    // Boots on the tops of rungs, palms polishing the return handles.
    float worn = smoothstep(.54, .98, vIron.w) * smoothstep(.23, .61, ironNoise.y);
    float scale = (1. - worn) * smoothstep(.52, .73, .6 * ironNoise.z + .4 * ironNoise.x + spray * .18);
    diffuseColor.rgb *= mix(vec3(1.), vec3(2.24, .77, .33), scale) * (1. + 3.4*worn) * (1. - .36*spray);
    metalnessFactor = mix(metalnessFactor, .05, scale);
    roughnessFactor = mix(roughnessFactor, .86, scale) * (1. - .42 * max(worn, spray));`);
}

export function quayMaterial(set) {
  return scopedMemo('paris:quay', materials, set, () => {
    const texture = (kind) => {
      const url = `${BASE}${set}_${kind}.webp`;
      const t = loadCompressedTexture(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (kind === 'diff') t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const arm = texture('arm');
    const mat = new THREE.MeshStandardMaterial({
      name: 'paris:quay_' + set, vertexColors: true,
      map: texture('diff'), normalMap: texture('nor'), aoMap: arm, roughnessMap: arm,
    });
    mat.onBeforeCompile = weatherStone;
    return mat;
  }, {
    // Count uncompressed RGBA with mips even on devices that take BC7/ASTC.
    bytes: (set === 'granite' ? 512 : 768) ** 2 * 2.25 * 4 * 4 / 3,
    free: (m) => { m.map.dispose(); m.normalMap.dispose(); m.aoMap.dispose(); m.dispose(); },
  });
}

// Keep the stain on the stone, including at the joints. The fourth
// component records the local cross-section for contact under the ledges.
// This reuses the street's mipmapped noise at two different world scales.
function weatherStone(shader) {
  shader.uniforms.uWash = { value: atNoiseTexture() };
  const pos = 'varying vec4 vQuay;\n';
  shader.vertexShader = pos + 'attribute float seating;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vQuay = vec4((modelMatrix * vec4(transformed, 1.)).xyz, seating);`);
  shader.fragmentShader = pos + 'uniform sampler2D uWash;\n' + shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    vec4 stain = texture2D(uWash, vQuay.xz * .32 + vQuay.y * .13);
    vec4 rain = texture2D(uWash, vQuay.xz * 2.8 - vec2(.21, .43) * vQuay.y);
    float y = vQuay.y;
    float limit = .22 * (stain.g - .5) + .28 * (rain.r - .5) + .47 * (roughnessFactor - .79);
    float damp = 1.0 - smoothstep(limit - .09, limit + .2, y - (${SEINE_SHIFT.toFixed(3)}));
    float dirt = smoothstep(.44, .73, .54 * stain.b + .46 * rain.a);
    float ambient = mix(.54, 1., smoothstep(.20, .35, abs(vQuay.w)));
    // The parapet's upper and lower courses meet projecting granite.
    float ends = min(abs(y - .75), abs(y - .35));
    float reveal = mix(.65, 1., smoothstep(.0, .061, ends));
    ambient *= mix(reveal, 1., smoothstep(.48, .55, abs(vQuay.w)));
    diffuseColor.rgb *= ambient * (.66 + .42 * stain.r) * mix(vec3(1.), vec3(.54,.57,.48), dirt);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.26,.36,.23), damp);
    diffuseColor.rgb *= 1. - .47 * smoothstep(.10, .34, ${SEINE_SHIFT.toFixed(3)} - y);
    roughnessFactor *= 1.0 - .53 * damp;`);
}

/** A single slab with a worn edge. Move the two ends to their common
 * mitre planes before projecting the stone grain. Shift each end's whole
 * fillet together, transforming its normals by the inverse transpose.
 * The support dimensions stay available for the parked wheel query. */
export function quaySlab(len, h, d, left, right, index, radius) {
  const g = softBox(len, h, d, radius, .95, 1);
  const { position: p, normal: n, uv } = g.attributes;
  const u0 = index * .381966 % 1, v0 = index * .754878 % 1;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const cut = x < 0 ? left : right;
    const dx = cut ? cut.a + cut.b * z - Math.sign(x) * len / 2 : 0;
    if (cut) {
      p.setX(i, x + dx);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i) - cut.b * nx;
      const inv = 1 / Math.hypot(nx, ny, nz);
      n.setXYZ(i, nx * inv, ny * inv, nz * inv);
    }
    // BoxGeometry groups: ±X are end grain, then ±Y, then ±Z.
    const side = Math.floor(i * 6 / p.count);
    const u = side < 2 ? 0 : (side === 5 ? -dx : dx) / .95;
    uv.setXY(i, uv.getX(i) + u + u0, uv.getY(i) + v0);
  }
  return g;
}

/** A continuous bond along each face of a run. Eight 20 cm courses per
 * scan. Reset only at an actual corner, where a mason cuts the end. */
export function quayUV(g, station, row = null) {
  const { position: p, normal: n, uv } = g.attributes;
  const tile = row === null ? .95 : 1.6;
  for (let i = 0; i < p.count; i++) {
    const x = station + p.getX(i), z = p.getZ(i);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const u = nx ? -nx * z : nz ? nz * x : x;
    const v = ny ? -ny * z : p.getY(i) + (row === null ? 0 : .2 * (1 + row));
    uv.setXY(i, u / tile, v / tile);
  }
  return g;
}
