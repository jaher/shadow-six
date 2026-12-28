/** Rolled iron sections and stock-length UVs for the static wire layer. */
import * as THREE from 'three';
import { sessionCache } from '../engine/asset-cache.js';
import { pendingTextureBytes, scopedMemo, textureBytes } from '../engine/scoped-assets.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

const tiles = new Map(), folder = new URL('../../assets/textures/field/', import.meta.url).href;
function scan(channel, kind = 'picket') {
  const name = kind + '_' + channel;
  return scopedMemo('wire:iron', tiles, name, () => {
    const url = folder + name + '.webp';
    const t = loadCompressedTexture(url, image => sessionCache.updateBytes('wire:iron:' + name, textureBytes(image)));
    t.name = url;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (channel === 'diff') t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

// Two tangent points per corner give the small rolled arris a continuous
// highlight. Wrap a single unbroken strip round the section, cap on XZ.
function section(points) {
  const pos = [], uv = [], normal = [], idx = [], rim = [];
  let arc = 0;
  for (let i = 0; i < points.length; i++) {
    const [x,y] = points[i];
    for (const side of [-1,1]) {
      const [a,b] = points[(i+side+points.length)%points.length];
      const d = Math.hypot(a-x,b-y), u = (a-x)/d, v = (b-y)/d;
      rim.push(new THREE.Vector2(x+.032*u, y+.032*v));
      normal.push(side*v,0,side*u, side*v,0,side*u);
    }
  }
  normal.push(...normal.slice(0,6));
  for (let i = 0; i <= rim.length; i++) {
    const p = rim[i%rim.length], k = 2*i;
    if (i) {
      arc += p.distanceTo(rim[i-1]);
      idx.push(k-2,k,k-1, k,k+1,k-1);
    }
    pos.push(p.x,0,-p.y, p.x,1,-p.y);
    uv.push(arc,0, arc,1);
  }
  const caps = THREE.ShapeUtils.triangulateShape(rim,[]);
  for (const h of [0,1]) {
    const k = pos.length / 3;
    for (const p of rim) { pos.push(p.x,h,-p.y); uv.push(p.x,p.y); normal.push(0,2*h-1,0); }
    for (const [a,b,c] of caps) idx.push(k+a,k+(h?b:c),k+(h?c:b));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal,3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  return g;
}

export function rolledSections() {
  const t = .12;  // web and flange thickness as a fraction of stock width
  // beamMatrix follows the thread. Put a flange across that axis. With
  // the angle centred on its bounding box, the strand missed by 13 mm.
  const angle = section([[-.5,-t/2],[.5,-t/2],[.5,t/2],[-.5+t,t/2],[-.5+t,1-t/2],[-.5,1-t/2]]);
  const ibeam = section([[-.5,-.5],[.5,-.5],[.5,-.5+t],[t/2,-.5+t],[t/2,.5-t],[.5,.5-t],
    [.5,.5],[-.5,.5],[-.5,.5-t],[-t/2,.5-t],[-t/2,-.5+t],[-.5,-.5+t]]);
  const square = section([[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]);
  return { angle, angleThin: angle, ibeam, square, beam: square };
}

// Concrete shoes use the same per-instance phase for the three scans.
// Their mesh already has metric UVs and a darkened buried portion.
export function footingFinish() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xe0d8cb });
  if (typeof document !== 'undefined') {
    m.map = scan('diff', 'footing');
    m.normalMap = scan('nor', 'footing');
    m.aoMap = m.roughnessMap = scan('arm', 'footing');
  }
  stockUV(m, 'footing', false);
  return m;
}

export function ironFinish(kind, rusty) {
  const m = new THREE.MeshStandardMaterial({ color: rusty ? 0xffe1c1 : 0xf5f7fa });
  if (typeof document !== 'undefined') {
    m.map = scan('diff');
    m.normalMap = scan('nor');
    m.aoMap = m.metalnessMap = m.roughnessMap = scan('arm');
  } else m.color.set(rusty ? 0x83523a : 0x767574);
  m.metalness = rusty ? .72 : 1;
  if (kind === 'ibeam') m.color.multiplyScalar(.88);
  return m;
}

// Transform all PBR maps together. The angle and beam side UVs are in
// local cross-section units, cylinders make an integer number of turns.
// The start of each instance sets a stable phase across camera moves.
// A small bias across the rolling grain breaks up repeated rust spots.
export function stockUV(m, kind, wood) {
  const sides = /^(stake|stakeGrey|pipe|screw)$/.test(kind);
  const patch = THREE.ShaderChunk.uv_vertex.replace(/\b[A-Z]*MAP_UV\b/g,'wireUv');
  m.onBeforeCompile = sh => {
    sh.uniforms.wireScale = { value: new THREE.Vector3(kind === 'footing' ? 1 : wood ? 1/.88 : 1/.30, sides ? 1 : 0, wood ? 0 : .13) };
    sh.vertexShader = 'uniform vec3 wireScale;\n' + sh.vertexShader.replace('#include <uv_vertex>', `
      vec2 wireUv = uv;
      #ifdef USE_INSTANCING
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)) * wireScale.x;
        if (abs(normal.y) > .99) size = vec2(size.x * (1.0 + wireScale.y));
        else if (wireScale.y > .5) size.x = max(1.0, floor(6.283185 * size.x + .5));
        vec2 p = instanceMatrix[3].xz;
        wireUv = uv * size;
        wireUv.x += wireScale.z * wireUv.y;
        wireUv += fract(p * vec2(.173, .381) + p.yx * vec2(-.113, .283));
      #endif
      ${patch}`);
  };
  m.customProgramCacheKey = () => 'wire-stock-1';
}
