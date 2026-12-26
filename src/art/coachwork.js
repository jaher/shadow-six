/** Metric surfaces for the parked road vehicles. All data is generated once
 * per city, including the height/occlusion/roughness/metal maps. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { antiTile } from './anti-tiling.js';
import { hash2, pfbm } from './terrain/noise.js';
import { softBox, surface } from './surface.js';
import { samples, gridRepresentatives, coarseIndex } from './refinement.js';

const TAU = 2 * Math.PI, smooth = THREE.MathUtils.smoothstep;
const vec = a => new THREE.Vector3(...a);

function enamel() {
  const n = 256, data = surface(n, .88);
  for (let y = 0, i = 0; y < n; ++y) for (let x = 0; x < n; ++x, ++i) {
    const u = x / n, v = y / n;
    const stain = pfbm(x, y, n, 5, 5, 122), dust = pfbm(x, y, n, 37, 3, 677);
    const grain = hash2(x, y, 477) - .5;
    // Thin scratches traverse the tile periodically. Exposed metal occurs
    // only at deep nicks, intact enamel and oxide both remain dielectric.
    const scuff = Math.pow(Math.abs(Math.sin(TAU * (v * 11 + u + .05 * stain))), 82)
      * smooth(stain, .54, .71);
    const chip = smooth(dust + grain * .17, .81, .91), oxide = chip * smooth(stain, .47, .64);
    const grey = 218 + 44 * (stain - .5) + 26 * (dust - .5) + 20 * grain + 32 * scuff - 46 * chip;
    const j = 4 * i;
    data.albedo[j] = grey + oxide * 25;
    data.albedo[j + 1] = grey - oxide * 51;
    data.albedo[j + 2] = grey - oxide * 91;
    data.arm[j + 1] = 88 + 70 * stain + grain * 21 + 31 * scuff + 95 * oxide;
    data.arm[j + 2] = 7 + 234 * (chip - oxide);
    data.height[i] = .54 + .035 * grain + .045 * dust - .18 * chip - .055 * scuff;
  }
  return data.maps();
}

function drill() {
  const n = 256, data = surface(n, .62);
  for (let y = 0, i = 0; y < n; ++y) for (let x = 0; x < n; ++x, ++i) {
    const soil = pfbm(x, y, n, 8, 5, 456);
    const a = Math.cos(x * TAU / 4), b = Math.cos(y * TAU / 4);
    const thread = (a + b) * .32 + .38 * Math.sin((x + y) * TAU / 8);
    const fuzz = hash2(x, y, 911) - .5;
    const l = 210 + 83 * (soil - .5) + thread * 22 + 25 * fuzz;
    data.albedo.fill(l, 4 * i, 4 * i + 3);
    data.arm[4 * i + 1] = 222 + fuzz * 19 + 32 * (soil - .5);
    data.height[i] = .47 + .19 * thread + .09 * fuzz + .08 * soil;
  }
  return data.maps();
}

function boards() {
  const size = 128, data = surface(size, 1.2);
  for (let y = 0, i = 0; y < size; ++y) for (let x = 0; x < size; ++x, ++i) {
    const noise = pfbm(x, y, size, 3, 4, 69);
    const grain = Math.sin(TAU * (y * 27 / size + noise * 2));
    const flaky = smooth(noise + grain * .06 + hash2(x, y, 42) * .1, .66, .81);
    const albedo = 208 + 25 * grain + 103 * (noise - .5);
    data.albedo[i * 4] = albedo;
    data.albedo[i * 4 + 1] = albedo - flaky * 55;
    data.albedo[i * 4 + 2] = albedo - flaky * 108;
    data.arm[i * 4 + 1] = 165 + 64 * flaky;
    data.height[i] = .47 + .061 * grain - .23 * flaky;
  }
  return data.maps();
}

function tread() {
  const size = 256, data = surface(size, 1.5);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const u = x / size, v = y / size - .5;
    const band = Math.abs(v);
    const pitch = u * 9 + .55 * Math.sin(v * 15) + (v > 0 ? .5 : 0);
    const slot = smooth(Math.abs(pitch - Math.floor(pitch) - .5), .32, .43);
    const valley = 1 - smooth(Math.abs(band - .054), .004, .013);
    const block = (1 - smooth(band, .102, .136)) * (1 - Math.max(slot, valley));
    const lip = 1 - smooth(Math.abs(band - .183), .002, .009);
    const bead = 1 - smooth(Math.abs(band - .26), .001, .007);
    const rib = lip + bead;
    const dust = pfbm(x, y, size, 15, 4, 312), grain = hash2(x, y, 39) - .5;
    const c = 38 + 32 * (dust - .5) + grain * 21 + 14 * block + 10 * rib - 16 * slot * (1 - smooth(band, .1, .18));
    data.albedo[4 * i] = c + dust * 6;
    data.albedo[4 * i + 1] = c + dust * 3;
    data.albedo[4 * i + 2] = c;
    data.height[i] = .25 + .49 * block + .15 * rib + .045 * grain;
    data.arm[4 * i + 1] = 168 + dust * 62 - 33 * block;
  }
  return data.maps();
}

/** Small accessories contract to their own mount before culling. The height
 * is a fixed reference, independent of dynamic resolution and device DPR. */
function trimMaterial(base, lod) {
  const m = base.clone();
  m.name += ':trim';
  m.onBeforeCompile = shader => {
    shader.uniforms.lodPlane = lod.plane;
    shader.vertexShader = 'attribute vec3 mount; uniform vec4 lodPlane;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float metresPerPixel = abs(dot(modelMatrix[3], lodPlane));
      transformed = mix(mount, transformed, 1.-smoothstep(1./96., 1./38., metresPerPixel));
    `);
  };
  return m;
}

export function coachMaterials(lod) {
  const p = enamel();
  const material = (name, maps, options) => new THREE.MeshStandardMaterial({
    name: 'veh:' + name, vertexColors: true, metalness: 1, roughness: 1, ...maps, ...options,
  });
  // Bright trim exposes metal except where it oxidised. Keep the very
  // same height and roughness field as the enamel, with a new metal mask.
  const arm = p.aoMap.clone(), { width, height, data } = p.aoMap.image;
  const clean = data.slice();
  for (let i = 2; i < clean.length; i += 4) {
    const oxide = Math.max(0, p.map.image.data[i - 2] - p.map.image.data[i]);
    clean[i] = Math.max(0, 237 - 1.94 * oxide);
  }
  arm.source = new THREE.TextureSource({ width, height, data: clean });
  arm.needsUpdate = true;
  const steel = { ...p, aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: .67 };
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'veh:glazing', ...p, vertexColors: true, ior: 1.51, metalness: 0,
    normalScale: new THREE.Vector2(.13, .13), roughness: .32, transparent: true,
    side: THREE.DoubleSide, depthWrite: false, opacity: .34, forceSinglePass: true,
  });
  glass.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float glancing = 1.-abs(dot(normal,normalize(vViewPosition)));
      diffuseColor.a += .52 * pow(glancing, 3.);
      #include <opaque_fragment>
    `);
  };
  const paint = material('enamel', p);
  const metal = material('brightwork', steel);
  // See the reverse from inside. Cast from the inner side alone so that
  // the sun-facing fabric does not shadow itself at grazing angles.
  const canvas = material('canvas', drill(), { side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  const fine = trimMaterial(paint, lod), timber = material('boards', boards());
  antiTile(paint, { kind: 'iso', macro: .74, grime: .45 });
  antiTile(canvas, { kind: 'shift', macro: .77, grime: .35 });
  antiTile(timber, { kind: 'shift', macro: .85, grime: .52 });
  return { paint, metal, canvas, glass, timber, rubber: material('tyre', tread()), fine, polished: trimMaterial(metal, lod) };
}

/** Indexed parametric surface. Duplicate the first longitude at the last
 * integer repeat, with identical normals on both sides of the seam. */
export function sheet(cols, rows, vertex, closed = false) {
  const p = [], uv = [], index = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const [x, y, z, u, v] = vertex(i / cols, j / rows, i, j);
    p.push(x, y, z);
    uv.push(u, v);
    if (i < cols && j < rows) {
      const a = j * (cols + 1) + i, b = a + cols + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  if (closed) {
    const normal = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= rows; ++j) {
      const i = j * (cols + 1);
      a.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, i + cols)).normalize();
      normal.setXYZ(i, a.x, a.y, a.z);
      normal.setXYZ(i + cols, a.x, a.y, a.z);
    }
  }
  if (cols > 3) {
    const step = closed ? 3 : 2;
    g.userData.representatives = gridRepresentatives(cols, rows,
      samples(cols, step), samples(rows, rows < 3 ? 1 : 2));
  }
  return g;
}

/** Profile pairs [axle distance, radius] around +Z. True arc length up
 * the section keeps the tread and bead independent of the ring spacing. */
export function turned(profile, turns, tile, sides = 48) {
  const distance = [0];
  for (let j = 1; j < profile.length; j++) {
    const [x, r] = profile[j], [a, b] = profile[j - 1];
    distance.push(distance[j - 1] + Math.hypot(x - a, r - b));
  }
  const centre = distance[distance.length - 1] * .5;
  return sheet(sides, profile.length - 1, (u, v, i, j) => {
    const [z, r] = profile[j], angle = u * TAU;
    return [r * Math.cos(angle), r * Math.sin(angle), z, u * turns, .5 + (distance[j] - centre) / tile];
  }, true);
}

/** Keep the side's grain aligned with the shaft. Planar end caps use the
 * same physical texture scale as the side. */
function shaft(r, length, tile, n) {
  const g = new THREE.CylinderGeometry(r, r, length, n);
  const { position, normal, uv } = g.attributes;
  const turns = TAU * r / tile;
  const repeat = turns >= .8 ? Math.round(turns) : turns;
  for (let i = 0; i < uv.count; ++i) {
    if (normal.getY(i)) uv.setXY(i, position.getX(i) / tile, position.getZ(i) / tile);
    else uv.setXY(i, uv.getX(i) * repeat, position.getY(i) / tile);
  }
  // CylinderGeometry stores the shaft as two rings then two fans.
  const angle = samples(n, Math.min(4, n / 6));
  const parent = Uint32Array.from({ length: uv.count }, (_, i) => i);
  let base = 0;
  for (let ring = 0; ring < 4; ring++) {
    if (ring > 1) base += n;
    for (let i = 0; i <= n; i++) parent[base + i] = base + angle[i];
    base += n + 1;
  }
  g.userData.representatives = parent;
  return g;
}

export const tile = .56;

/** Unroll the four sides as a single strip around the longest axis, from
 * the bottom edge. Use the true arc around each fillet. The cut ends keep
 * their planar grain. Small parts retain a hidden lap rather than stretching
 * a whole repeat over e.g. a 3 cm strap. */
function wrapPanel(g, size, radius, scale) {
  const { position, normal, uv } = g.attributes;
  const a = size.indexOf(Math.max(...size)), j = a === 0 ? 2 : 0, k = 3 - a - j;
  const J = size[j] / 2 - radius, K = size[k] / 2 - radius;
  const around = 4 * (J + K) + TAU * radius, turns = Math.round(around / scale);
  const ratio = turns * scale / around;
  const repeat = ratio >= .8 && ratio <= 1.25 ? turns / around : 1 / scale;
  for (let i = 0; i < uv.count; ++i) {
    const f = Math.floor(i * 6 / uv.count), axis = f >> 1;
    if (axis === a) continue;
    const x = normal.getComponent(i, j), y = normal.getComponent(i, k);
    const u = position.getComponent(i, j) - radius * x;
    const v = position.getComponent(i, k) - radius * y;
    const side = (axis === j ? 0 : 1) + (f % 2 ? 2 : 0);
    const flat = side === 0 ? K + v : side === 1 ? 2 * K + J - u
      : side === 2 ? 3 * K + 2 * J - v : 4 * K + 3 * J + u;
    let angle = Math.atan2(y, x);
    if (side >= 2 && angle < 0) angle += TAU;
    const arc = radius * (angle + TAU / 8);
    uv.setXY(i, .5 + position.getComponent(i, a) / scale, (flat + arc) * repeat);
  }
}

/** Collect a template into one indexed buffer per finish. The finished
 * geometry, materials and textures are shared by all cars of that model. */
export class Coachwork {
  constructor() {
    this.parts = new Map();
  }

  add(kind, g, tint, origin) {
    const c = new THREE.Color(tint), p = g.attributes.position;
    const colour = new Uint8Array(3 * p.count);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), road = 1 - smooth(y, .25, .95);
      const f = 1 - .28 * road;
      colour[3 * i] = Math.min(255, 255 * c.r * f + 3 * road);
      colour[3 * i + 1] = Math.min(255, 255 * c.g * f + 2 * road);
      colour[3 * i + 2] = Math.min(255, 255 * c.b * f + road);
    }
    g.setAttribute('color', new THREE.Uint8BufferAttribute(colour, 3, true));
    if (kind === 'fine' || kind === 'polished') {
      if (!origin) {
        g.computeBoundingBox();
        origin = g.boundingBox.getCenter(new THREE.Vector3()).toArray();
      }
      const a = new Float32Array(3 * p.count);
      for (let i = 0; i < p.count; i++) a.set(origin, i * 3);
      g.setAttribute('mount', new THREE.Float32BufferAttribute(a, 3));
    }
    if (!this.parts.has(kind)) this.parts.set(kind, []);
    this.parts.get(kind).push(g);
  }

  box(kind, tint, centre, size, r = .012, rx = 0, origin) {
    const segments = r >= .032 ? 3 : 1;
    const radius = Math.min(r, Math.min(...size) * .49);
    const scale = kind === 'timber' ? .36 : tile;
    const g = softBox(...size, radius, scale, segments);
    wrapPanel(g, size, radius, scale);
    const n = 2 * segments + 1;
    // Four samples per axis preserve both tangencies of a fillet.
    const axis = segments === 1 ? [0, 0, 3, 3] : [0, 0, 3, 3, 4, 4, 7, 7];
    g.userData.representatives = gridRepresentatives(n, n, axis, axis, 6);
    if (rx) g.rotateX(rx);
    if (kind === 'timber') {
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; ++i) {
        uv.setXY(i, uv.getX(i) + centre[0], uv.getY(i) + centre[1] / scale);
      }
    }
    this.add(kind, g.translate(...centre), tint, origin);
  }

  rod(kind, tint, a, b, r, n = 12) {
    const dir = vec(b).sub(vec(a));
    const g = shaft(r, dir.length(), tile, n);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    this.add(kind, g.translate(...vec(a).lerp(vec(b), .5).toArray()), tint, a);
  }

  assemble(name, materials, detail) {
    const root = new THREE.Group(), trim = new THREE.Group();
    root.name = 'vehicle:' + name;
    root.userData.axles = this.axles;
    root.userData.radius = this.radius;
    root.userData.registration = this.registration;
    trim.name = 'coachwork:trim';
    trim.visible = false;
    root.add(trim);
    this.buildBatches(root, trim, materials, detail, false);
    this.wheels.buildBatches(root, trim, materials, detail, true);
    return root;
  }

  buildBatches(root, trim, materials, detail, wheels) {
    for (const [kind, parts] of this.parts) {
      const mat = materials[kind], buffer = mergeGeometries(parts);
      const mesh = wheels ? new THREE.InstancedMesh(buffer, mat, 4) : new THREE.Mesh(buffer, mat);
      mesh.name = mat.name;
      const small = !!mesh.geometry.attributes.mount;
      const reduced = !small && coarseIndex(mesh.geometry, parts);
      if (reduced) {
        detail.low.set(mesh.geometry, reduced);
        mesh.material = detail.lod.apply(mat);
        mesh.customDepthMaterial = detail.lod.shadow;
      }
      if (mat.name === 'veh:contact') mesh.renderOrder = 5;
      mesh.receiveShadow = true;
      mesh.castShadow = !small && !mat.transparent;
      if (small || mat.transparent) mesh.userData.aoExclude = true;
      (small ? trim : root).add(mesh);
    }
  }
}
