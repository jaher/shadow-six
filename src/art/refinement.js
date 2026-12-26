/**
 * Shared geometric LOD for generated, indexed props. Pick representatives
 * on the original grid, keeping boundary loops and UV seams. Fine triangles
 * collapse onto those representatives. Only then change the index buffer,
 * removing triangles with two or more coincident corners. No second draw.
 */
import * as THREE from 'three';

/** Arc samples including BOTH end points. */
export function samples(count, step) {
  const n = Math.ceil(count / step);
  return Array.from({ length: count + 1 }, (_, i) => Math.round(Math.round(i * n / count) * count / n));
}

export function gridRepresentatives(cols, rows, u, v, faces = 1) {
  const stride = cols + 1, size = stride * (rows + 1);
  return Uint32Array.from({ length: faces * size }, (_, i) =>
    i - (i % size) + v[Math.floor(i % size / stride)] * stride + u[i % stride]);
}

/** Both draws share the same vertex buffer. All representatives point
 * at themselves so that no change is visible in the settled, coarse mesh. */
export function coarseIndex(high, pieces) {
  const n = high.attributes.position.count;
  const parent = new Uint32Array(n);
  let offset = 0;
  for (const g of pieces) {
    const a = g.userData.representatives;
    const count = g.attributes.position.count;
    for (let i = 0; i < count; ++i) parent[offset + i] = offset + (a ? a[i] : i);
    offset += count;
  }
  const reduced = [];
  const src = high.index.array;
  for (let k = 0; k < src.length; k += 3) {
    const i = parent[src[k]], j = parent[src[k + 1]], l = parent[src[k + 2]];
    if (i !== j && j !== l && i !== l) reduced.push(i, j, l);
  }
  if (reduced.length === src.length) return null;

  const pos = new Float32Array(n * 3), norm = new Int8Array(n * 3), tex = new Float32Array(n * 2);
  const { position, normal, uv, color } = high.attributes;
  const tint = color && new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = parent[i];
    for (let t = 0; t < 3; ++t) {
      pos[i * 3 + t] = position.array[j * 3 + t];
      norm[i * 3 + t] = Math.round(127 * normal.array[j * 3 + t]);
      if (tint) tint[i * 3 + t] = Math.round(255 * color.getComponent(j, t));
    }
    tex[2 * i] = uv.getX(j);
    tex[2 * i + 1] = uv.getY(j);
  }
  high.setAttribute('coarsePoint', new THREE.BufferAttribute(pos, 3));
  high.setAttribute('coarseNormal', new THREE.BufferAttribute(norm, 3, true));
  if (tint) high.setAttribute('coarseColor', new THREE.BufferAttribute(tint, 3, true));
  high.setAttribute('coarseUV', new THREE.BufferAttribute(tex, 2));
  const low = new THREE.BufferGeometry();
  low.setIndex(reduced);
  for (const [key, a] of Object.entries(high.attributes)) low.setAttribute(key, a);
  return low;
}

/** Use the main camera's projected scale in colour, reflection and shadow
 * passes. The default reference is 540 lines, independent of DPR / DRS. */
export function refinement(pivot = null, referenceHeight = 540) {
  const plane = new THREE.Vector4(), lod = { value: plane };
  function frame(camera) {
    if (camera.isOrthographicCamera) plane.set(0, 0, 0, 1);
    if (!camera.isOrthographicCamera) {
      const a = camera.matrixWorldInverse.elements;
      plane.set(-a[2], -a[6], -a[10], -a[14]);
    }
    plane.multiplyScalar(2 / (referenceHeight * camera.projectionMatrix.elements[5]));
  }
  function active(position, visible) {
    const depth = plane.x * position.x + plane.y * position.y + plane.z * position.z + plane.w;
    return Math.abs(depth) < 1 / (visible ? 30 : 35);
  }
  const materials = new Map();
  function apply(m) {
    if (materials.has(m)) return materials.get(m);
    const mat = m.clone(), base = m.onBeforeCompile;
    mat.customProgramCacheKey = () => m.customProgramCacheKey() + (pivot ? '|refinePivot' : '|refine');
    mat.onBeforeCompile = function (shader, renderer) {
      base.call(this, shader, renderer);
      shader.uniforms.lodPlane = lod;
      // A wheel's quantisation origin orbits the axle by several metres.
      // Use the hub, including in the main camera's shadow and AO passes.
      if (pivot) shader.uniforms.refinePivot = { value: pivot };
      shader.vertexShader = `
        uniform vec4 lodPlane;
        ${pivot ? 'uniform vec3 refinePivot;' : ''}
        attribute vec3 coarsePoint, coarseNormal, coarseColor;
        attribute vec2 coarseUV;
      ` + shader.vertexShader
        .replace('#include <uv_vertex>', `
          float metresPerPixel = abs(dot(${pivot ? 'modelMatrix * vec4(refinePivot,1.)' : 'modelMatrix[3]'}, lodPlane));
          float refine = 1.-smoothstep(1./96., 1./38., metresPerPixel);
          vec2 surfaceUV = mix(coarseUV,uv,refine);
          #define uv surfaceUV
          #include <uv_vertex>
          #undef uv`)
        .replace('#include <color_vertex>', `
          #include <color_vertex>
          #ifdef USE_COLOR
            vColor.rgb = mix(coarseColor,vColor.rgb,refine);
          #endif`)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          transformed = mix(coarsePoint,transformed,refine);`)
        .replace('#include <beginnormal_vertex>', `
          #include <beginnormal_vertex>
          objectNormal = normalize(mix(coarseNormal, objectNormal, refine));`);
    };
    materials.set(m, mat);
    return mat;
  }
  const shadow = apply(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
  const normal = apply(new THREE.MeshNormalMaterial({ blending: THREE.NoBlending }));
  function dispose() {
    for (const mat of materials.values()) mat.dispose();
    materials.clear();
  }
  return { frame, active, apply, shadow, normal, plane: lod, dispose };
}
