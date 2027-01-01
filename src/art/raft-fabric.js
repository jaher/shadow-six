import * as THREE from 'three';
import { fitCells } from './raft-shell.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';

// One linear RGBA scan for the pack, the moving sheet and the boat.
// Use the original coordinates and normals even when a pleat folds
// back on itself. World coordinates make the marks slide while rowing.
const tile = { value: null },
  use = { value: 0 };
const url = new URL('../../assets/textures/fleet/raft-cloth.webp', import.meta.url);
function coating() {
  if (tile.value || typeof document === 'undefined') return;
  const tex = loadCompressedTexture(url.href, () => {
    use.value = 1;
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.name = 'raft-cloth';
  tile.value = tex;
}

const vary = /* glsl */ `
  varying vec4 tubeRest;
  varying vec3 tubeGrain;
`;
const sample = /* glsl */ `
  vec3 p = tubeRest.xyz;
  vec3 side = abs(tubeGrain);
  side *= side;
  side *= side;
  side /= max(dot(side,vec3(1)),.0001);
  vec3 dx=dFdx(p);
  vec3 dy=dFdy(p);
  float px=max(.00002,sqrt(length(cross(dx,dy))));
  float fine=1.-smoothstep(.002,.016,px);
  float level=fine*hasCoat;
  vec4 fabric=vec4(.5,.5,.5,.56);
  vec3 tooth=vec3(0.);
  if(level>.0){
    vec4 top=textureGrad(coat,p.xz*2.,dx.xz*2.,dy.xz*2.);
    vec4 toe=textureGrad(coat,p.xy*2.+.38,dx.xy*2.,dy.xy*2.);
    vec4 gunwale=textureGrad(coat,p.zy*2.-.36,dx.zy*2.,dy.zy*2.);
    tooth=side.x*vec3(0.,gunwale.g-.5,gunwale.r-.5) +
      side.y*vec3(top.r-.5,0.,top.g-.5)+side.z*vec3(toe.rg-.5,0.);
    fabric=mix(fabric,side.x*gunwale+side.y*top+side.z*toe,level);
  }
  // Abrasion across the high spots of the rubber and a scuffed seam
  // round each air cell. Smooth the edge over the local pixel footprint.
  float worn=sin(p.x*22.+sin(p.z*7.))*sin(p.y*17.-p.z*12.);
  // Distance to a ring is V-shaped. Interpolating distances over
  // triangles that straddle its centre makes a broken sawtooth.
  float z=abs(p.z);
  // On the folded boat, the webbing lies ACROSS the creases.
  float seam=tubeRest.w<0.?abs(abs(p.x)-.150):min(abs(z-.44),abs(z-.94));
  float band = (1.-smoothstep(.020,.025+px,seam))*fine;
  float lip = (1.-smoothstep(.0002,.0018+px,abs(seam-.019)))*fine;
  float rub = 1.+.108*worn + (fabric.b-.5)*3.25;
  diffuseColor.rgb *= max(.37,rub)*mix(vec3(1.),vec3(.66,.70,.65),band);
  diffuseColor.rgb += vec3(.033,.027,.021)*lip;
  // Two vulcanised lap joints, one narrower so they read differently
  // at the tucked end. At a distance only the broad wear remains.
  if(tubeRest.w<0.){
    float cut=min(abs(p.x-.198-.0025*sin(32.*p.z)),abs(p.x+.186+.004*sin(p.z*26.)));
    float ridge=abs(cut-.0065);
    float edge=(1.-smoothstep(.0003,.0016+px,ridge))*fine;
    float strip=(1.-smoothstep(.0055,.0075+px,cut))*fine;
    diffuseColor.rgb*=1.-.38*strip+.54*edge-.25*band;
    band+=strip-.5*edge;
    lip+=.75*edge;
  }
`;
const slopes = /* glsl */ `
  // Tangent slopes in reference metres carried by the deformed
  // surface. The fallbacks avoid amplifying a collapsed pleat.
  vec3 ds = dFdx(-vViewPosition);
  vec3 dt = dFdy(-vViewPosition);
  vec3 si = cross(dt,normal);
  vec3 ti = cross(normal,ds);
  float detSign=dot(ds,si);
  vec2 dh=level*.58*vec2(dot(tooth,dx),dot(tooth,dy))
    - .0014*vec2(dFdx(band),dFdy(band));
  vec3 grain=(si*dh.x+ti*dh.y)*sign(detSign)/max(abs(detSign),.00000001);
  normal=normalize(normal+grain*min(1.,.27/max(.00001,length(grain))));
  roughnessFactor=clamp(.25*roughnessFactor+.72*fabric.a+
    .05*worn+.1*band-.17*lip,.28,.84);
`;

export function sealRubber(m) {
  coating();
  const prev = m.onBeforeCompile,
    key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + '|vulcanised';
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.coat = tile;
    sh.uniforms.hasCoat = use;
    sh.vertexShader =
      vary +
      'attribute vec4 skinSheet;\nattribute vec3 clothGrain;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        tubeRest=skinSheet;
        tubeGrain=clothGrain;`
      );
    sh.fragmentShader =
      vary +
      'uniform sampler2D coat;\nuniform float hasCoat;\n' +
      sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + sample)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + slopes);
  };
  return m;
}

export function clothFrame(g, M, pack = false) {
  const p = g.attributes.position,
    n = g.attributes.normal;
  const refs = new Float32Array(p.count * 4),
    grain = new Int8Array(p.count * 3);
  const a = new THREE.Vector3(),
    body = new THREE.Matrix3().getNormalMatrix(M);
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i)
      .applyMatrix4(M)
      .toArray(refs, i * 4);
    refs[4 * i + 3] = pack ? -1 : 1;
    a.fromBufferAttribute(n, i)
      .applyNormalMatrix(body)
      .multiplyScalar(127)
      .toArray(grain, i * 3);
  }
  g.setAttribute('skinSheet', new THREE.BufferAttribute(refs, 4));
  g.setAttribute('clothGrain', new THREE.BufferAttribute(grain, 3, true));
}

export function dressRaft(scene) {
  scene.updateMatrixWorld(true);
  fitCells(scene);
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || !o.material?.name?.startsWith('kit:canvas')) return;
    clothFrame(o.geometry, o.matrixWorld);
    if (done.has(o.material)) return;
    done.add(o.material);
    const mat = sealRubber(o.material);
    mat.color.setHex(0x9ba4ae);
    mat.roughness = 0.67;
    mat.aoMapIntensity = 0.83;
  });
}
