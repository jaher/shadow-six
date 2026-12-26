/** Paris parterres, stone planters and the florist's bouquets. The layout
 * stays in bay space so later terrain draping moves the entire planting. */
import * as THREE from 'three';
import { rng, pfbm } from './terrain/noise.js';
import { surface, softBox } from './surface.js';

const TAU = Math.PI * 2;
const reach = 8; // outer shoots have receded completely at this distance

/** Opposite pairs of little elliptical leaves. The fold and the midrib
 * perturb reflectance and the tangent slopes at the same texels. */
function leafField() {
  const n = 256, f = surface(n, 2.3), random = rng(8215);
  for (let i = 0; i < n * n; i++) {
    f.albedo.set([35, 51, 23], i * 4);
    f.arm[i * 4 + 1] = 222;
  }
  for (let j = 0; j < 500; j++) {
    const x = random() * n, y = random() * n, angle = TAU * random();
    for (let side = 0; side < 2; side++) {
      const a = angle + side * 2.68;
      const c = Math.cos(a), s = Math.sin(a), r = 6 + 6 * random(), w = r * (.41 + random() * .22);
      const u = x + c * r, v = y + s * r;
      const l = 52 + random() * 38 + j * .071;
      for (let iy = Math.floor(v - r); iy < v + r; iy++) {
        for (let ix = Math.floor(u - r); ix < u + r; ix++) {
          const t = ((ix - u) * c + (iy - v) * s) / r;
          const d = ((ix - u) * s - (iy - v) * c) / w;
          const q = 1 - t * t - d * d;
          if (q <= 0) continue;
          const k = (iy & 255) * n + (ix & 255);
          const ridge = Math.max(0, 1 - Math.abs(d) * 6), grain = random();
          const m = l * (.93 + .18 * t + .17 * ridge + .08 * grain);
          f.albedo[4 * k] = m * (.68 + .06 * t);
          f.albedo[4 * k + 1] = m;
          f.albedo[4 * k + 2] = m * .44;
          f.height[k] = .19 + .37 * Math.sqrt(q) + .08 * d + .07 * ridge + .025 * grain;
          f.arm[4 * k + 1] = 174 - 33 * q + 18 * grain;
        }
      }
    }
  }
  return f.maps();
}

/** Project in metres through the entire bush. The same gradients meet
 * around rolled edges, at the crown and down the back of the topiary.
 * ARM red/green carry cavity and wax roughness, blue stays dielectric. */
function boxwood() {
  const maps = leafField();
  const m = new THREE.MeshStandardMaterial({ ...maps, name: 'paris:boxwood_hedge', vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 hedgeAt;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      hedgeAt = (modelMatrix * vec4(position, 1.)).xyz / .374;`);
    sh.fragmentShader = 'varying vec3 hedgeAt;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        vec3 w = wn * wn; w *= w; w /= w.x + w.y + w.z;
        vec3 tint = texture2D(map, hedgeAt.yz).rgb * w.x
                  + texture2D(map, hedgeAt.zx).rgb * w.y
                  + texture2D(map, hedgeAt.xy).rgb * w.z;
        vec2 wax = texture2D(roughnessMap, hedgeAt.yz).rg * w.x
                 + texture2D(roughnessMap, hedgeAt.zx).rg * w.y
                 + texture2D(roughnessMap, hedgeAt.xy).rg * w.z;
        diffuseColor.rgb *= tint * (.52 + .48 * wax.x);`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= wax.x;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wax.y;')
      .replace('#include <normal_fragment_maps>', `
        vec2 x = texture2D(normalMap, hedgeAt.yz).rg - .5;
        vec2 y = texture2D(normalMap, hedgeAt.zx).rg - .5;
        vec2 z = texture2D(normalMap, hedgeAt.xy).rg - .5;
        vec3 slope = vec3(0., x) * w.x + vec3(y.y, 0., y.x) * w.y + vec3(z, 0.) * w.z;
        slope -= wn * dot(wn, slope);
        normal = normalize(normal + mat3(viewMatrix) * slope * 1.35);`);
  };
  return m;
}

function earth() {
  const n = 128, f = surface(n, 1.65), random = rng(1321);
  for (let k = 0; k < n * n; k++) {
    const grain = random(), t = pfbm(k % n, Math.floor(k / n), n, 13, 4, 116);
    const m = 22 + 52 * t + grain * 20 + (grain > .96 ? 39 : 0);
    f.albedo.set([m, .76 * m, .55 * m], 4 * k);
    f.height[k] = .73 * t + .27 * grain;
    f.arm[4 * k + 1] = 204 + 39 * grain;
  }
  return new THREE.MeshStandardMaterial({ name: 'paris:garden_soil', ...f.maps() });
}

/** A small strip bent along and across its length. Vertex colour carries
 * the fold, the pale edge and contact at the foot. Only petals take dye. */
function spray(flower) {
  const pos = [], rgb = [], veins = [], idx = [];
  const random = rng(flower ? 178 : 291);
  function vertex(x, y, z, colour, shade, dye = 0, side = 0, height = 0) {
    pos.push(x, y, z);
    rgb.push(colour.r * shade, colour.g * shade, colour.b * shade);
    veins.push(dye, side, height);
    return pos.length / 3 - 1;
  }
  function frill(a, base, length, width, rise, bend, colour, dye) {
    const c = Math.cos(a), s = Math.sin(a);
    const count = dye ? 9 : flower ? 5 : 7;
    let last = 0;
    for (let j = 0; j <= count; ++j) {
      const t = .5 - .5 * Math.cos(j * Math.PI / count), end = j === 0 || j === count;
      const r = t * length, span = width * Math.pow(Math.sin(Math.PI * t), dye ? .46 : .81) * (.68 + .59 * t);
      const row = pos.length / 3;
      for (let side = end ? 0 : -1; side <= (end ? 0 : 1); ++side) {
        const q = side * span;
        const y = base + rise * t + bend * t * (1 - t) + Math.abs(q) * .24;
        vertex(r * c - s * q, y, r * s + c * q, colour, .44 + .58 * t + (side === 0 ? .09 : 0), dye, q / width, t);
      }
      if (j === 0) { last = row; continue; }
      if (j === 1) idx.push(last, row + 1, row, last, row + 2, row + 1);
      else if (j === count) idx.push(last, last + 1, row, last + 1, last + 2, row);
      else for (let i = 0; i < 2; i++) idx.push(last + i, last + i + 1, row + i, row + i, last + i + 1, row + i + 1);
      last = row;
    }
  }
  const green = new THREE.Color(0x6f8c38);
  if (flower) {
    for (let i = 0; i < 6; ++i) {
      const t = i * TAU / 6;
      vertex(.004 * Math.cos(t), 0, .004 * Math.sin(t), green, .33);
      vertex(.003 * Math.cos(t), .31, .003 * Math.sin(t), green, .88);
      const a = 2 * i, b = (a + 2) % 12;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    for (let i = 0; i < 6; i++) {
      const l = .17 - .013 * i;
      frill(i * 2.4, .025 + i * .038, l, l * .25, .04 + .06 * random(), .13, green, 0);
    }
    const white = new THREE.Color(1, 1, 1);
    for (let j = 0; j < 10; j++) {
      const outer = j < 6, r = outer ? .057 : .038;
      const a = outer ? j * TAU / 6 : .28 + j * TAU / 4;
      frill(a, outer ? .301 : .305, r * (.93 + random() * .2), r * (outer ? .485 : .59),
        .016 + random() * .017 + (outer ? 0 : .014), -.019, white, 1);
    }
    const pollen = new THREE.Color(0xf4a528);
    const mid = vertex(0, .335, 0, pollen, .78);
    for (const [r, y] of [[.010, .333], [.015, .327], [.01, .304]]) {
      const start = pos.length / 3;
      for (let k = 0; k < 12; k++) {
        const a = k * TAU / 12;
        vertex(r * Math.cos(a), y + .002 * random(), r * Math.sin(a), pollen, .17 + .85 * random());
        const i = start + k, j = start + (k + 1) % 12;
        if (start === mid + 1) idx.push(mid, j, i);
        else idx.push(i - 12, j - 12, i, i, j - 12, j);
      }
    }
  } else {
    for (let j = 0; j < 3; j++) {
      frill(j * 2.4, -.009, .043, .014, .022 + .03 * random(), .034, green, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  g.setAttribute('veins', new THREE.Float32BufferAttribute(veins, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function sprayMaterial(time, flower) {
  const mat = new THREE.MeshStandardMaterial({
    name: flower ? 'paris:bouquet' : 'paris:shoots', side: THREE.DoubleSide, vertexColors: true, roughness: flower ? .79 : .66,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.gardenTime = time;
    sh.vertexShader = 'attribute vec3 veins;\nvarying vec3 vVeins;\nuniform float gardenTime;\n' + sh.vertexShader
      .replace('#include <color_vertex>', flower ? '#include <color_vertex>\nvColor.rgb = color.rgb * mix(vec3(1.), instanceColor, veins.x);' : '#include <color_vertex>')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vVeins = veins;
        vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
        float gust = sin(dot(root.xz, vec2(1.23, .34)) + gardenTime * 2.);
        transformed.x += gust * position.y * position.y * ` + (flower ? '.052;' :
        '.65; transformed *= 1. - smoothstep(3., ' + reach.toFixed(1) + ', length(cameraPosition - root));'));
    sh.fragmentShader = 'varying vec3 vVeins;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float t = vVeins.z, s = abs(vVeins.y);
        float detail = smoothstep(0., .26, t) * (1. - smoothstep(.035, .18, fwidth(s)));
        float fold = 1. - smoothstep(.015, .11, s);
        float ribs = sin(29. * (s * .54 - t));
        float rays = sin(37. * s - t * 5.) * sin(8. * s + t);
        diffuseColor.rgb *= 1. + detail * mix(.26 * fold + .06 * ribs, .06 * rays + .16 * s, vVeins.x);`)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (.13 * ribs - .07 * fold) * detail, .5, .9);`)
      .replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      // A little sky shows through back-facing leaves and petals.
      reflectedLight.indirectDiffuse += diffuseColor.rgb * .085 * (1. - faceDirection);
    `);
  };
  mat.customProgramCacheKey = () => mat.name;
  return mat;
}

/** Batch by bed, so the renderer still culls independently across Paris. */
export function parisGarden() {
  const time = { value: 0 }, random = rng(44121);
  const flowers = new Map(), trimmings = [];
  const box = boxwood(), shoot = spray(false), bloom = spray(true);
  const leafMat = sprayMaterial(time, false), blossomMat = sprayMaterial(time, true);
  const up = new THREE.Vector3(0, 1, 0), dummy = new THREE.Object3D();
  const ball = new THREE.SphereGeometry(.28, 16, 11);
  const cone = new THREE.LatheGeometry([
    [0, -.575], [.23, -.575], [.35, -.55], [.397, -.49], [.408, -.418], [.386, -.28],
    [.302, .035], [.219, .276], [.151, .45], [.119, .516], [.079, .553], [.041, .571], [0, .575],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 18);

  function plant(parent, x, y, z, hex, count, spread, height) {
    if (!flowers.has(parent)) flowers.set(parent, []);
    const list = flowers.get(parent);
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + random() * .93 + x * z;
      const r = spread * Math.sqrt((i + random()) / count);
      dummy.position.set(x + r * Math.cos(a), y, z + r * Math.sin(a));
      const width = .65 + random() * .65;
      dummy.scale.set(width, height * (.76 + random() * .5) / .31, width);
      dummy.rotation.set((random() - .5) * .67, a, (random() - .5) * .66);
      dummy.updateMatrix();
      list.push([dummy.matrix.clone(), new THREE.Color(hex).multiplyScalar(.8 + .33 * random())]);
    }
  }

  function instances(parent, geometry, material, records) {
    const mesh = new THREE.InstancedMesh(geometry, material, records.length);
    for (let i = 0; i < records.length; ++i) {
      mesh.setMatrixAt(i, records[i][0]);
      mesh.setColorAt(i, records[i][1]);
    }
    mesh.raycast = () => {};
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function trim(parent, bushes) {
    const pos = [], nor = [], idx = [], colors = [], tips = [];
    const p = new THREE.Vector3(), n = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
    const a = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), face = new THREE.Vector3();
    for (const bush of bushes) {
      const { position, normal } = bush.geometry.attributes;
      const start = pos.length / 3;
      bush.updateMatrix();
      normalMatrix.getNormalMatrix(bush.matrix);
      const light = .86 + .3 * random(), dry = random() * .16;
      for (let k = 0; k < position.count; ++k) {
        p.fromBufferAttribute(position, k).applyMatrix4(bush.matrix);
        n.fromBufferAttribute(normal, k).applyMatrix3(normalMatrix).normalize();
        const crown = Math.sin(p.x * 9 + p.y * 7) * Math.sin(p.z * 10 - p.x * 5);
        p.addScaledVector(n, .018 * crown);
        const v = light * (.91 + n.y * .23 + .1 * crown);
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        colors.push(v * (1 + dry), v, v * (1 - dry));
      }
      const indices = bush.geometry.index.array;
      for (let k = 0; k < indices.length; k += 3) {
        const i = start + indices[k], j = start + indices[k + 1], l = start + indices[k + 2];
        idx.push(i, j, l);
        a.fromArray(pos, i * 3);
        ab.fromArray(pos, j * 3).sub(a);
        ac.fromArray(pos, l * 3).sub(a);
        face.crossVectors(ab, ac);
        const count = Math.floor(face.length() * 73 + random());
        if (!count || face.normalize().y < -.55) continue;
        // Uniform surface density. The longest hedge gets the same
        // leaf size and spacing as a small urn.
        for (let t = 0; t < count; t++) {
          const u = Math.sqrt(random()), v = random() * u;
          dummy.position.copy(a).addScaledVector(ab, u - v).addScaledVector(ac, v);
          dummy.quaternion.setFromUnitVectors(up, face);
          dummy.rotateY(random() * TAU);
          dummy.scale.setScalar(.79 + .64 * random());
          dummy.updateMatrix();
          tips.push([dummy.matrix.clone(), new THREE.Color(.84 + dry, 1, 1).multiplyScalar(.44 + .59 * random())]);
        }
      }
      parent.remove(bush);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(idx);
    const core = new THREE.Mesh(geo, box);
    core.castShadow = core.receiveShadow = true;
    core.raycast = () => {};
    parent.add(core);
    if (tips.length) {
      const leaves = instances(parent, shoot, leafMat, tips);
      leaves.computeBoundingSphere();
      leaves.updateWorldMatrix(true, false);
      leaves.visible = false;
      trimmings.push(leaves);
    }
  }
  const centre = new THREE.Vector3();
  function frame(camera, seconds) {
    time.value = seconds;
    for (const leaves of trimmings) {
      const bounds = leaves.boundingSphere;
      centre.copy(bounds.center).applyMatrix4(leaves.matrixWorld);
      leaves.visible = camera.isPerspectiveCamera && centre.distanceToSquared(camera.position) <
        (reach + bounds.radius * leaves.matrixWorld.getMaxScaleOnAxis()) ** 2;
    }
  }
  function bouquets() {
    for (const [parent, list] of flowers) instances(parent, bloom, blossomMat, list).castShadow = true;
    flowers.clear();
  }
  function finish(group) {
    const beds = new Map();
    group.traverse((bush) => {
      if (bush.material !== box) return;
      if (!beds.has(bush.parent)) beds.set(bush.parent, []);
      beds.get(bush.parent).push(bush);
    });
    for (const [bed, row] of beds) trim(bed, row);
    bouquets();
    return frame;
  }
  return { box, ball, cone, soil: earth(), hedge: (w, h, d) => softBox(w, h, d, .13), plant, bouquets, finish };
}
