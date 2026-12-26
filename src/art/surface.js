/** Periodic material data and geometry shared by the close-up street dressing. */
import * as THREE from 'three';

/**
 * Colour in sRGB bytes, height in [0,1], linear roughness / metal / AO.
 * Derive a tangent normal and cavity mask from the SAME height samples.
 * +V is up in a DataTexture (no canvas Y flip). Wrap the differences too.
 */
export function surface(size, strength = 1) {
  const height = new Float32Array(size * size);
  const albedo = new Uint8ClampedArray(size * size * 4), arm = new Uint8ClampedArray(albedo.length);
  const normal = new Uint8ClampedArray(albedo.length);
  function texture(bytes, srgb = false) {
    const t = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }
  function maps() {
    for (let y = 0, k = 0; y < size; ++y) for (let x = 0; x < size; ++x, ++k) {
      const l = height[k + (x ? -1 : size - 1)], r = height[k + (x < size - 1 ? 1 : 1 - size)];
      const b = height[k + (y ? -size : size * (size - 1))], t = height[k + (y < size - 1 ? size : size * (1 - size))];
      const dx = (l - r) * strength, dy = (b - t) * strength;
      const z = 127 / Math.sqrt(1 + dx * dx + dy * dy), i = k * 4;
      normal[i] = 128 + dx * z;
      normal[i + 1] = 128 + dy * z;
      normal[i + 2] = 128 + z;
      normal[i + 3] = albedo[i + 3] = 255;
      arm[i] = 255 - Math.max(0, l + r + t + b - 4 * height[k]) * 72;
      arm[i + 3] = height[k] * 255;
    }
    const packed = texture(arm);
    return { map: texture(albedo, true), aoMap: packed, roughnessMap: packed, metalnessMap: packed, normalMap: texture(normal) };
  }
  return { height, albedo, arm, maps };
}

/**
 * Rounded cuboid with a constant-radius fillet. An odd grid gives two
 * vertices at each face's tangent, irrespective of the length of the box.
 * Keep the six BoxGeometry groups for printed covers and shopfronts.
 */
export function softBox(w, h, d, radius, tile = 0, segments = 2) {
  const n = segments * 2 + 1, half = [w / 2, h / 2, d / 2];
  const r = Math.min(radius, ...half);
  const g = new THREE.BoxGeometry(w, h, d, n, n, n);
  const { position: p, normal, uv } = g.attributes;
  const dir = new THREE.Vector3(), point = new THREE.Vector3();
  for (let i = 0; i < p.count; ++i) {
    point.fromBufferAttribute(p, i);
    for (let a = 0; a < 3; a++) {
      const v = point.getComponent(a), s = Math.sign(v);
      dir.setComponent(a, s * Math.max(0, Math.abs(v) * n / half[a] - 1));
      point.setComponent(a, s * (half[a] - r));
    }
    dir.normalize();
    point.addScaledVector(dir, r);
    p.setXYZ(i, point.x, point.y, point.z);
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    // Project each face in metres, preserving the original axis directions.
    const u = nx ? -nx * point.z : nz ? nz * point.x : point.x;
    const v = ny ? -ny * point.z : point.y;
    uv.setXY(i, .5 + u / (tile || (nx ? d : w)), .5 + v / (tile || (ny ? d : h)));
    normal.setXYZ(i, dir.x, dir.y, dir.z);
  }
  return g;
}
