import * as THREE from 'three';
import { rng, hash2, pfbm } from './terrain/noise.js';
import { antiTile } from './anti-tiling.js';
import { softBox, surface } from './surface.js';

const rim = .22, bed = .146, cell = 16;

function distance(bay, x, z) {
  const dx = x - bay.cx, dz = z - bay.cz;
  const u = Math.abs(dx * bay.c - dz * bay.s), v = Math.abs(dx * bay.s + dz * bay.c);
  if (bay.radius) return bay.octagon ? Math.max(u, v, (u + v) * Math.SQRT1_2) - bay.radius : Math.hypot(u, v) - bay.radius;
  return Math.max(u - bay.w * .5, v - bay.d * .5);
}

/** Raised dressing rests on the highest point sampled by the terrain drape.
 * Read the current transform, even after asynchronous terrain refinement.
 * Only meshes, indicators and shadows sample this field. */
export function parkSurface(world, bays, gravel) {
  const bins = new Map();
  for (const bay of bays) {
    const { cx, cz, rotY, w, d } = bay;
    const c = Math.cos(rotY), s = Math.sin(rotY);
    bay.c = c;
    bay.s = s;
    bay.paths = [];
    for (const path of bay.grp.children) {
      if (path.position.y <= 0 || (path.material !== gravel && !path.userData.parkStep)) continue;
      const { width, depth, height, radialSegments, radiusTop } = path.geometry.parameters;
      const octagon = radialSegments === 8;
      const radius = octagon ? radiusTop * Math.cos(Math.PI / 8) : radiusTop;
      const a = rotY + path.rotation.y;
      const { x, y, z } = path.position;
      bay.paths.push({
        cx: cx + c * x + s * z, cz: cz + c * z - s * x, y: y + height * .5,
        w: width, d: depth, radius, octagon, c: Math.cos(a), s: Math.sin(a),
      });
    }
    const rx = (Math.abs(c * w) + Math.abs(s * d)) * .5 + .6;
    const rz = (Math.abs(s * w) + Math.abs(c * d)) * .5 + .6;
    for (let i = Math.floor((cx - rx) / cell); i <= (cx + rx) / cell; ++i) {
      for (let j = Math.floor((cz - rz) / cell); j <= (cz + rz) / cell; ++j) {
        const k = i * 1024 + j;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(bay);
      }
    }
  }
  const bin = (x, z) => bins.get(Math.floor(x / cell) * 1024 + Math.floor(z / cell));
  function ground(x, z, point = false) {
    const base = point ? 0 : world.groundY?.(x, z) || 0;
    let h = base;
    const local = bin(x, z);
    if (local) for (const b of local) {
      const d = distance(b, x, z);
      if (d > rim + (point ? 0 : .23)) continue;
      for (const p of b.paths) {
        const edge = distance(p, x, z);
        if (edge > (point ? 0 : .19)) continue;
        const rise = (p.y - bed) * (point ? 1 : 1 - THREE.MathUtils.smoothstep(edge, .04, .19));
        h = Math.max(h, b.grp.position.y + bed + rise);
      }
      if (point) {
        // A tread samples the actual top at many points, without the
        // support margin used for one character's pair of boots.
        h = Math.max(h, b.grp.position.y + (d >= -rim ? rim : bed));
        continue;
      }
      // A sole straddling an edge is supported by the higher stone.
      const top = b.grp.position.y + bed + (rim - bed) * THREE.MathUtils.smoothstep(d, -rim - .13, -rim);
      h = Math.max(h, top + (base - top) * THREE.MathUtils.smoothstep(d, rim, rim + .23));
    }
    return h;
  }
  function grass(x, z) {
    const local = bin(x, z);
    if (local) for (const b of local) {
      if (b.variant === 4 || distance(b, x, z) >= -rim - .055) continue;
      for (const p of b.paths) if (distance(p, x, z) < .06) return -Infinity;
      return b.grp.position.y + bed;
    }
    return -Infinity;
  }
  return { ground, grass };
}

/** Parched bent grass and clover litter, 2.5 mm per texel. Blades cross
 * the edges of the tile, their ridges driving normal, AO and dew response. */
export function lawnMaps() {
  const n = 512, field = surface(n, 1.45), rand = rng(19440899);
  const { albedo, height, arm } = field;
  for (let k = 0; k < n * n; k++) {
    const i = k * 4, grain = rand();
    const patch = pfbm(k % n, Math.floor(k / n), n, 5, 4, 897);
    height[k] = .12 * grain + .1 * patch;
    albedo[i] = 53 + grain * 34 + patch * 24;
    albedo[i + 1] = 65 + grain * 30 + patch * 24;
    albedo[i + 2] = 29 + grain * 12 + patch * 20;
    arm[i + 1] = 245 - 25 * grain;
  }
  for (let i = 0; i < 22000; ++i) {
    const cx = rand() * n, cy = rand() * n, a = rand() * 6.283;
    const gold = rand() < .17 ? 1 : rand() * .35;
    const length = 4 + 14 * rand(), width = .6 + rand();
    const dx = Math.cos(a), dy = Math.sin(a), v = .56 + .44 * rand();
    for (let t = 0; t < length; t += .75) {
      const f = t / length, bend = f * f * 2.8;
      const x = cx + dx * t - dy * bend, y = cy + dy * t + dx * bend;
      const r = width * (1 - f * .85);
      for (let j = -r; j <= r; j += .75) {
        const k = (Math.round(x - dy * j) & 511) + (Math.round(y + dx * j) & 511) * n;
        const h = .18 + v * (.14 + .24 * (1 - Math.abs(j / r)) + .34 * f);
        if (h < height[k]) continue;
        height[k] = h;
        albedo[k * 4] = v * (89 + 46 * f + 67 * gold);
        albedo[k * 4 + 1] = v * (122 + 38 * f + 21 * gold);
        albedo[k * 4 + 2] = v * (41 + 26 * f + 21 * gold);
        arm[k * 4 + 1] = 235 - h * 60 + gold * 16;
      }
    }
  }
  return field.maps();
}

export function parkCoping() {
  const rand = rng(616);
  const n = 256, stone = surface(n, 1.26);
  for (let k = 0; k < n * n; k++) {
    const fleck = rand(), x = k % n, y = Math.floor(k / n);
    const v = pfbm(x, y, n, 5, 5, 203), pore = fleck < .026 || v < .2 ? 1 : 0;
    const tone = 108 + v * 64 + fleck * 30 - pore * 36;
    stone.albedo[4 * k] = tone * 1.03;
    stone.albedo[4 * k + 1] = tone;
    stone.albedo[4 * k + 2] = tone * .93;
    stone.height[k] = .32 + v * .38 + fleck * .11 - .27 * pore;
    stone.arm[4 * k + 1] = 222 - fleck * 36 + pore * 26;
  }
  const mat = new THREE.MeshStandardMaterial({ ...stone.maps(), roughness: 1, name: 'paris:cope' });
  antiTile(mat, { kind: 'iso', macro: 1.3 });
  const geo = softBox(1, .46, rim * 2, .021, .7, 1);
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  return (w, d) => {
    const nx = Math.ceil(w + 2 * rim), nz = Math.ceil(d - 2 * rim);
    const mesh = new THREE.InstancedMesh(geo, mat, 2 * (nx + nz));
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.name = 'paris:coping';
    let i = 0;
    function course(count, length, offset, side) {
      const step = length / count;
      for (let k = 0; k < count; ++k) {
        const along = (k + .5) * step - length / 2;
        dummy.position.set(side ? offset : along, -.012 + rand() * .003, side ? along : offset);
        dummy.rotation.y = side ? Math.PI / 2 : 0;
        dummy.scale.x = step - .004;
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i++, color.setScalar(.79 + rand() * .32));
      }
    }
    for (const sign of [-1, 1]) {
      course(nx, w + 2 * rim, d * .5 * sign, false);
      course(nz, d - 2 * rim, w * .5 * sign, true);
    }
    return mesh;
  };
}

/**
 * One bounded patch of cut grass. World grid hashing keeps roots fixed.
 * Each blade grows out of the corresponding albedo and fades into it
 * before a slot at the edge of the patch is recycled.
 */
export function grassPatch(parent, surfaceY) {
  const positions = [], normals = [], colors = [], indices = [], rand = rng(862);
  for (let k = 0; k < 13; ++k) {
    const a = rand() * Math.PI * 2, x = rand() * .1 - .05, z = rand() * .1 - .05;
    const h = .016 + rand() * .027, w = .0014 + .0012 * rand(), bend = (.2 + rand() * .6) * h;
    const c = Math.cos(a), s = Math.sin(a);
    const color = new THREE.Color().setHex(rand() < .22 ? 0xa79b5c : 0x697f40);
    function vertex(lateral, t) {
      positions.push(x + c * lateral - s * t * t * bend, t * h, z + s * lateral + c * t * t * bend);
      normals.push(s * .43, .90, -c * .43);
      const light = .50 + .74 * t;
      colors.push(color.r * light, color.g * light, color.b * light);
    }
    vertex(-w, 0); vertex(w, 0);
    vertex(-w * .65, .53); vertex(w * .65, .53);
    vertex(0, 1);
    const base = k * 5;
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .86, side: THREE.DoubleSide, name: 'paris:blades',
  });
  const time = { value: 0 };
  mat.onBeforeCompile = (s) => {
    s.uniforms.parkTime = time;
    // Both sides of the thin leaf transmit the sky-facing lobe.
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', `
      #include <normal_fragment_begin>
      normal *= faceDirection;`);
    s.vertexShader = 'uniform float parkTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz;
        float fade = 1. - smoothstep(2.4, 5.4, distance(cameraPosition,root));
        float breeze = sin(dot(root.xz, vec2(1.1, 1.5)) + parkTime * 2.1);
        transformed.x += breeze * position.y * position.y * 2.3;
        transformed *= fade;
      #endif`);
  };
  const step = .122, n = 48;
  const patch = new THREE.InstancedMesh(geo, mat, (2 * n + 1) ** 2);
  patch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  patch.name = 'paris:grass';
  patch.raycast = () => {};
  patch.frustumCulled = false;
  patch.receiveShadow = true;
  patch.visible = false;
  patch.count = 0;
  parent.add(patch);
  const dummy = new THREE.Object3D();
  let ox, oz;
  return (camera, seconds) => {
    time.value = seconds;
    const eye = camera.position;
    if (!camera.isPerspectiveCamera || eye.y > 6.5) {
      patch.visible = false;
      return;
    }
    const i = Math.round(eye.x / step), j = Math.round(eye.z / step);
    if (i !== ox || j !== oz) {
      ox = i;
      oz = j;
      patch.count = 0;
      for (let x = i - n; x <= i + n; ++x) for (let z = j - n; z <= j + n; ++z) {
        if ((x - i) ** 2 + (z - j) ** 2 > n * n) continue;
        const wx = (x + hash2(x, z, 1) - .5) * step, wz = (z + hash2(x, z, 2) - .5) * step;
        const y = surfaceY(wx, wz);
        if (!Number.isFinite(y)) continue;
        dummy.position.set(wx, y - .003, wz);
        dummy.rotation.y = hash2(x, z, 3) * 6.283;
        dummy.scale.y = .62 + .78 * hash2(x, z, 4);
        dummy.updateMatrix();
        patch.setMatrixAt(patch.count++, dummy.matrix);
      }
      patch.instanceMatrix.clearUpdateRanges();
      if (patch.count) patch.instanceMatrix.addUpdateRange(0, patch.count * 16);
      patch.instanceMatrix.needsUpdate = true;
    }
    patch.visible = patch.count > 0;
  };
}

/** Fine crushed limestone on the paths. Rounded stones settle into a
 * rougher matrix, with damp discolouration following compacted patches. */
export function gravelMaps() {
  const n = 512, f = surface(n, 1.8), rand = rng(194463);
  for (let k = 0; k < n * n; ++k) {
    const wear = pfbm(k % n, Math.floor(k / n), n, 6, 4, 187), grain = rand();
    const tone = 117 + 62 * wear + grain * 37;
    f.height[k] = .14 + .15 * grain + .12 * wear;
    f.albedo[4 * k] = tone;
    f.albedo[4 * k + 1] = tone * .94;
    f.albedo[4 * k + 2] = tone * .82;
    f.arm[4 * k + 1] = 174 + 55 * wear + grain * 18;
  }
  for (let i = 0; i < 14500; ++i) {
    const r = .6 + Math.pow(rand(), 3) * 2.8, u = rand() * n, v = rand() * n;
    const light = 88 + rand() * 129, width = .52 + rand() * .58;
    for (let x = Math.floor(u - r); x < u + r; x++) for (let y = Math.floor(v - r); y < v + r; y++) {
      const d = 1 - ((u - x) ** 2 + ((v - y) / width) ** 2) / (r * r);
      if (d <= 0) continue;
      const k = (x & (n - 1)) + (y & (n - 1)) * n;
      const h = .28 + .14 * Math.sqrt(d) * r;
      if (h <= f.height[k]) continue;
      f.height[k] = h;
      f.albedo[4 * k] = light;
      f.albedo[4 * k + 1] = light * .96;
      f.albedo[4 * k + 2] = light * .9;
      f.arm[4 * k + 1] = 226 - 65 * h;
    }
  }
  return f.maps();
}
