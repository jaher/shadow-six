/**
 * Freight is measured by its original mesh. Only the geometry submitted
 * to the renderer changes. Each batch keeps one indexed draw and one set
 * of maps, even for a case with individual boards and strap irons.
 */
import * as THREE from 'three';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

const maps = new Map(), finishes = new Map();
const base = new URL('../../assets/textures/freight/', import.meta.url).href;
function map(key) {
  return scopedMemo('freight:tex', maps, key, () => {
    const t = loadCompressedTexture(base + key + '.webp', tex => sessionCache.updateBytes('freight:tex:' + key, textureBytes(tex)));
    if (key.endsWith('_diff')) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

// Stencilled paint shares the boards and drum skin. No second depth
// surface, light pass or draw. Coordinates are in part space so the mark
// follows a picked-up barrel. The third signed byte selects light/dark ink.
function applyMarks(m) {
  const ink = map('marks');
  m.onBeforeCompile = sh => {
    sh.uniforms.freightInk = { value: ink };
    sh.vertexShader = 'attribute vec3 aFreight; varying vec3 vFreight;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFreight = vec3(aFreight.xy / 32.0, aFreight.z);`);
    sh.fragmentShader = 'uniform sampler2D freightInk; varying vec3 vFreight;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float slot = max(0.0, abs(vFreight.z) - 1.0);
        vec2 cell = vec2(mod(floor(slot + 0.5), 4.0), 1.0 - step(3.5, slot));
        vec2 local = vFreight.xy;
        vec2 dxInk = dFdx(local), dyInk = dFdy(local);
        float footprint = max(length(dxInk),length(dyInk));
        float mark = 0.0;
        if (abs(vFreight.z) > 0.5 && max(abs(local.x), abs(local.y)) < 0.47) {
          vec2 st = (cell + vec2(0.5) + local) * vec2(0.25, 0.5);
          mark = textureGrad(freightInk, st, dxInk*vec2(0.25,0.5), dyInk*vec2(0.25,0.5)).r * (1.0 - smoothstep(0.06, 0.25, footprint));
          vec3 paint = vFreight.z > 0.0 ? vec3(0.57,0.54,0.409) : vec3(0.019,0.016,0.011);
          diffuseColor.rgb = mix(diffuseColor.rgb, paint, mark * 0.72);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.69, mark);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1.0 - mark;`);
  };
  m.customProgramCacheKey = () => 'freightInk';
}


export function freightFinish(set) {
  return scopedMemo('freight:mat', finishes, set, () => {
    const m = new THREE.MeshStandardMaterial({ name: 'freight:' + set, vertexColors: true });
    if (typeof document !== 'undefined') {
      const tile = set === 'planks' ? 'fir' : set;
      m.map = map(tile + '_diff');
      m.normalMap = map(tile + '_nor');
      m.aoMap = m.roughnessMap = m.metalnessMap = map(tile + '_arm');
      m.metalness = 1;
      if (set === 'fir' || set === 'drum') applyMarks(m);
    }
    return m;
  }, { free: m => m.dispose() });
}

const stampByte = n => Math.max(-127, Math.min(127, Math.round(32*n)));

export class Freight {
  constructor() {
    this.p = []; this.n = []; this.uv = []; this.colour = []; this.index = [];
  }

  vertex(x, y, z, nx, ny, nz, u, v, tint, light = 1) {
    const i = this.p.length / 3;
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.uv.push(u, v);
    const s = 255 * light;
    this.colour.push(Math.min(255, s * tint.r), Math.min(255, s * tint.g), Math.min(255, s * tint.b));
    return i;
  }

  quad(a, b, c, d) { this.index.push(a, b, c, a, c, d); }

  mark(i, x, y, slot) {
    (this.ink ??= []).push(i, stampByte(x), stampByte(y), slot);
  }

  // A board running along X ends with eight side quads. Mark only
  // the third (+Z) or seventh (-Z), never the adjacent chamfers.
  markPanel(sign, y, length, slot) {
    const face = this.p.length/3 - (sign === 1 ? 24 : 8);
    for (let v = face; v < face+4; v++) {
      this.mark(v, sign*this.p[v*3]/length, (this.p[v*3+1]-y)*2/length, slot);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(this.colour, 3, true));
    const ink = new THREE.Int8BufferAttribute(this.p.length, 3);
    if (this.ink) for (let i = 0; i < this.ink.length; i += 4) {
      ink.setXYZ(this.ink[i], this.ink[i+1], this.ink[i+2], this.ink[i+3]);
    }
    g.setAttribute('aFreight', ink);
    g.setIndex(this.index);
    return g;
  }

  finish(mesh) {
    const g = this.geometry();
    // The measured batches are unindexed triangle soups. Keep their
    // original position order, release the redundant UV and normal arrays.
    const measured = new THREE.BufferGeometry();
    measured.setAttribute('position', mesh.geometry.attributes.position);
    measured.setIndex(mesh.geometry.index);
    setGameplayGeometry(g, measured);
    mesh.geometry = g;
  }

  // Chamfer the four exposed arrises. Grain follows the length (V) of
  // each piece, with the short iron fittings in a separate strip of U.
  board(x, y, z, w, h, d, axis, shade, iron = false) {
    const T = axis, U = (T + 1) % 3, V = (T + 2) % 3;
    const half = [w / 2, h / 2, d / 2];
    const u = half[U], v = half[V], t = half[T];
    const e = Math.min(iron ? .002 : .005, .4 * u, .4 * v);
    const loop = [[u, e - v, 1, 0], [u, v - e, 1, 0], [u - e, v, 0, 1], [e - u, v, 0, 1],
      [-u, v - e, -1, 0], [-u, e - v, -1, 0], [e - u, -v, 0, -1], [u - e, -v, 0, -1]];
    const p = [0,0,0], n = [0,0,0];
    const tint = {r: shade, g: shade, b: shade};
    const phase = 17 * x + 23 * z + 31 * y;
    const offset = iron ? .894 : .392 + .083 * Math.sin(phase);
    const scale = Math.min(1 / .55, (iron ? .07 : .27) / Math.max(u,v));
    const end = this.p.length / 3;
    for (const sign of [-1, 1]) {
      p[T] = sign * t;
      n[T] = sign;
      for (const [a,b] of loop) {
        p[U] = a; p[V] = b;
        this.vertex(x+p[0], y+p[1], z+p[2], ...n, offset + a*scale, phase + b*scale, tint, .71);
      }
    }
    for (let i = 1; i < 7; i++) this.index.push(end, end+i+1, end+i, end+8, end+i+8, end+i+9);
    n[T] = 0;
    for (let i = 0; i < 8; i++) {
      const j = (i+1)%8, start = this.p.length/3;
      for (const k of [i,j]) {
        const [a,b,na,nb] = loop[k];
        p[U] = a; p[V] = b; n[U] = na; n[V] = nb;
        for (const sign of [-1, 1]) {
          p[T] = sign * t;
          this.vertex(x+p[0], y+p[1], z+p[2], ...n, offset + (i & 1 ? (i === k ? 0 : e*Math.SQRT2) : i%4 ? a : b)*scale,
            phase + p[T]*scale, tint, i & 1 ? 1.19 : 1);
        }
      }
      this.quad(start, start+2, start+3, start+1);
    }
  }
}
