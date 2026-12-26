// A single linear, repeatable detail atlas for close portraits, including the
// pack and helmet. R combed fibres, G twill height, B weathering, A scratches.
// 341 KiB including the mip chain. No per-instance or per-mission copies.
import * as THREE from 'three';

let texture;
export function fibreMap() {
  if (texture) return texture;
  const size = 256, n = size * size, data = new Uint8ClampedArray(n * 4);
  let seed = 41947;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  const wrap = (x,y) => ((x & 255) + (y & 255) * size) * 4;
  const noise = Float32Array.from({ length: n }, () => rand() - .5);
  const weather = new Float32Array(n);
  for (let period = 64; period >= 1; period /= 2) {
    const mask = size / period - 1;
    const strength = 74 * Math.pow(period / 64, .28);
    for (let y = 0; y < size; y++) {
      const j = Math.floor(y / period), v = y / period - j;
      const row = j * size, next = ((j + 1) & mask) * size;
      for (let x = 0; x < size; x++) {
        const i = Math.floor(x / period), k = (i + 1) & mask, u = x / period - i;
        const a = noise[row+i] * (1-u) + noise[row+k] * u;
        const b = noise[next+i] * (1-u) + noise[next+k] * u;
        weather[y * size + x] += strength * (a * (1-v) + b * v);
      }
    }
  }
  const mean = weather.reduce((a,b) => a+b,0) / n;
  for (let i = 0; i < n; i++) {
    const x = i % size, y = i >> 8;
    // Two over, two under. Adjacent warp threads pass under the weft one row later.
    const warp = Math.cos(x * Math.PI / 4), weft = Math.cos(y * Math.PI / 4);
    const over = ((Math.floor((x+4)/8) + Math.floor((y+4)/8)) & 3) < 2;
    data[4*i] = 103 + weather[i] + 42 * noise[i];
    data[4*i+1] = 121 + (over ? warp : weft) * 75 + (over ? weft : warp) * 13 + noise[i] * 86;
    data[4*i+2] = 128 + weather[i] - mean + 30 * noise[i];
    data[4*i+3] = rand() < .018 ? rand()*240 : 0;
  }
  // Subpixel coverage, tapered ends, combed in small groups. Wrap both
  // ends of every stroke, including the sparse scratches on the last channel.
  const paint = (x,y,c,value,a) => {
    const i = wrap(x,y) + c;
    data[i] += (value - data[i]) * a;
  };
  for (let s = 0; s < 3600; s++) {
    const scratch = s < 110;
    const x = rand()*size, y = rand()*size, len = 9+rand()*(scratch ? 31 : 66);
    const angle = scratch ? rand()*Math.PI : .45*(rand()-.5);
    const dx = Math.sin(angle), dy = Math.cos(angle);
    const bend = (rand()-.5) * (scratch ? 1.5 : 6), ink = scratch ? 80+rand()*172 : rand()*255;
    for (let k = 0; k < len; k++) {
      const t = k/len, w = 4*t*(1-t);
      const u = x + k*dx + w*bend, v = y + k*dy, f = u-Math.floor(u);
      const a = Math.min(1,w*2) * (scratch ? rand() : .96);
      paint(Math.floor(u),Math.floor(v),scratch ? 3 : 0,ink,a*(1-f));
      paint(Math.floor(u)+1,Math.floor(v),scratch ? 3 : 0,ink,a*f);
    }
  }
  texture = new THREE.DataTexture(new Uint8Array(data.buffer),size,size);
  texture.name = 'Fibres, twill, weathering and scuffs';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

// Project in the undeformed bind frame. Tangent-free height gradients avoid
// discontinuities between the many small mirrored UV islands in a uniform.
export const fibreShader = /* glsl */ `
  uniform sampler2D fibreMap;
  vec3 projectionWeight(vec3 n) {
    n *= n;
    n *= n;
    return n / max(dot(n, vec3(1.)), .0001);
  }
  vec4 triplanarFibre(vec3 p, vec3 w) {
    return texture2D(fibreMap,p.zy)*w.x + texture2D(fibreMap,p.xz)*w.y +
           texture2D(fibreMap,p.xy)*w.z;
  }
  vec3 bumped(vec3 n, vec3 p, float h) {
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 rx = cross(dy,n), ry = cross(n,dx);
    float jac = dot(dx,rx);
    vec3 gradient = rx*dFdx(h)+ry*dFdy(h);
    return normalize(n-sign(jac)*gradient/max(abs(jac),1.e-10));
  }
`;
