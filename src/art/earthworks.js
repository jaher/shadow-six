/**
 * A bond of hand-laid canvas. The original instance frames still belong
 * to cover, sight and body clearance. Each load has a separate cut, two
 * end stations along the course, and two bearings shared with its neighbours.
 */
import * as THREE from 'three';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { pendingTextureBytes, scopedMemo, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { GRAIN_GLSL, grainField, SURFACE } from './surface-detail.js';
import { cutCanvas, edgeTargets } from './sandbag-cut.js';

function edge(k, count, row, seed) {
  const s = k * 6.33 + row * 15.75 + seed,
    n = Math.sin(s * 8.28);
  if (k === 0 || k === count) return k + 0.06 * n;
  const stagger = row % 2 ? 0.215 : -0.115;
  return k + stagger + n * 0.134 + 0.108 * Math.cos(s * 21);
}

/** Joints line up in the straight and in a turn. The base flares and
 * the binding curves inwards under pressure from the courses above. */
export function layCourse(mesh, { n, courses, pitch, radius = 0, seed = 0, trench = false }) {
  const bed = [],
    form = [],
    press = [],
    twist = [];
  const m = new THREE.Matrix4();
  const phase = (seed % 1021) / 22;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const row = trench ? i % courses : Math.floor(i / n);
    const j = i % n;
    const step = trench ? 0.143 : 0.145;
    const r = radius ? radius - row * 0.0175 : 0;
    const angle = radius ? pitch / radius : 0;
    const dx = radius ? r * angle : pitch;
    const nominal = j + 0.5 + (row % 2) * 0.5;
    const x0 = trench ? -0.288 : (edge(j, n, row, phase) - nominal) * dx;
    const x1 = trench ? 0.288 : (edge(j + 1, n, row, phase) - nominal) * dx;
    const spin = radius ? angle * (nominal - n * 0.5) + Math.PI / 2 : 0;
    const phi = (i * 1.577 + phase) * 5.75;
    const turn = Math.sin(1.24 * phi) < 0 ? 1 : -1;
    const low = 1 - row / (courses - 1);
    const taut = 0.5 + 0.5 * Math.sin(phi * 19.87);
    // Store the seam stations, wall tangent and bearing interval. The course
    // lower down has more load to carry, so it spreads across a wider bed.
    bed.push(x0 - 0.005, x1 + 0.005, radius ? 1 / r : 0, nominal * pitch);
    const yaw = trench ? Math.atan2(m.elements[2], m.elements[0]) : spin;
    form.push(Math.cos(yaw), Math.sin(yaw), phase + row * 1.91, step);
    press.push(row / courses, (row + 1) / courses, turn * (0.81 + 0.21 * low + 0.19 * taut), taut);
    twist.push(0.18 * Math.sin(phi * 5.1), 0.033 * Math.cos(phi * 13.7), Math.sin(phi * 0.76), Math.cos(phi * 5.83));
  }
  const g = cutCanvas();
  // stampBodySolids also measures the gun clearance of the whole pile
  // via Box3.setFromObject. Cache that height from the authored geometry
  // before fitting the cloth. Frustum culling uses the expanded sphere.
  mesh.computeBoundingBox();
  setGameplayGeometry(g, mesh.geometry);
  return bindCanvas(mesh, g, { bed, form, press, twist }, Math.max(0.35, pitch * 0.65));
}

// The cut is shared by cover and purely decorative loads. Keep the
// latter out of geometry probes. Only cover registers an authored hull.
function bindCanvas(mesh, g, fields, margin) {
  for (const [name, data] of Object.entries(fields)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  }
  mesh.geometry = g;
  mesh.customDepthMaterial = shadowCloth();
  mesh.userData.aoMaterial = occlusionCloth();
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius += margin;
  mesh.onBeforeRender = focus;
  mesh.onBeforeShadow = shadow;
  return mesh;
}

/** Non-blocking dressings. The translation is the centre of the local
 * tangent frame. layCanvas curves each end to meet the next section. */
export function looseCanvas(bags, theater) {
  const g = cutCanvas();
  const mesh = new THREE.InstancedMesh(g, fieldCloth(theater), bags.length);
  const fields = { bed: [], form: [], press: [], twist: [] };
  const matrix = new THREE.Matrix4();
  bags.forEach((b, i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(b.x, b.y, b.z));
    for (const key of Object.keys(fields)) fields[key].push(...b[key]);
  });
  mesh.userData.clip = mesh.userData.surface = false;
  mesh.raycast = () => {};
  return bindCanvas(mesh, g, fields, 0.42);
}

function choose(g, n) {
  const band = g.userData.bands[n];
  g.setDrawRange(band.start, band.count);
}
function shadow() {
  choose(this.geometry, 2);
}

// Each instance folds to the next set of retained vertices at its
// own projected scale. By the time the nearest instance has finished,
// only the lower index range is needed, even if the camera reverses.
const near = new THREE.Vector3(),
  toLocal = new THREE.Matrix4();
const NEAR = 0.84,
  MID = 0.22;
function focus(renderer, scene, camera) {
  const lens = camera.projectionMatrix.elements[5];
  let scale = lens;
  if (camera.isPerspectiveCamera) {
    toLocal.copy(this.matrixWorld).invert();
    near.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal);
    const a = this.instanceMatrix.array;
    let min = Infinity;
    for (let i = 0; i < a.length; i += 16) {
      const x = a[i + 12] - near.x,
        y = a[i + 13] - near.y,
        z = a[i + 14] - near.z;
      min = Math.min(min, x * x + y * y + z * z);
    }
    const el = this.matrixWorld.elements;
    const basis = Math.min(
      Math.hypot(el[0], el[1], el[2]),
      Math.hypot(el[4], el[5], el[6]),
      Math.hypot(el[8], el[9], el[10])
    );
    scale = lens / Math.max(0.15, Math.sqrt(min) * basis);
  }
  const prev = this.userData.cut ?? 2;
  const cut = scale > NEAR * (prev === 0 ? 0.8 : 0.965) ? 0 : scale > MID * (prev < 2 ? 0.8 : 0.965) ? 1 : 2;
  this.userData.cut = cut;
  choose(this.geometry, cut);
}

// s runs continuously round a gun pit. The shared function of station
// and course keeps a changing layer of fill under each bag. Taper both
// ends round a curve instead of intersecting long boxes on the inside.
const PRESS = /* glsl */ `
attribute vec4 tailor, bed, form, press, twist;
attribute vec2 anchors;
uniform sampler2D canvasTargets;
void foldTo(inout vec3 p, inout vec3 N, inout vec2 st, inout vec4 seam, float target, float m) {
  if (target < 0. || m >= 1.) return;
  int row = int(target);
  vec4 a = texelFetch(canvasTargets,ivec2(0,row),0);
  vec4 b = texelFetch(canvasTargets,ivec2(1,row),0);
  p = mix(a.xyz,p,m);
  N = mix(b.xyz,N,m);
  st = mix(vec2(a.w,b.w),st,m);
  seam = mix(texelFetch(canvasTargets,ivec2(2,row),0),seam,m);
}
float bearing(float phase, float s, float width) {
  return .019*sin(4.1*s + phase)+.012*sin(8.87*s-phase*1.73)
    +width*.063*cos(s*6.+phase);
}
vec3 layCanvas(vec3 p, inout vec3 N, vec4 seam, float detail) {
  vec3 mouth = vec3(0.);
  float side = twist.x < 0. ? -1. : 1.;
  float tie = .174 + .024*twist.w;
  if (seam.w>0.) {
    float size = clamp(.78 - twist.w*.275 - twist.z*.365,.08,1.2);
    bool cord = seam.w>1.5;
    vec3 orient = vec3(side,side,1.);
    mouth = p*size*orient*smoothstep(${NEAR},1.48,detail);
    if (cord) {
      mouth.x += mouth.y*.47*twist.z;
      mouth.y -= max(0., -p.y-.008)*(1.-side)*size*smoothstep(${NEAR},1.48,detail);
    }
    mouth.x += mouth.z*.5*twist.z;
    N *= orient;
    // Sink the flange inside the sack. The root takes the same fold
    // and curvature as the neighbouring panel up to the cinch.
    float root = 1. - smoothstep(-.03,.014,p.z);
    p = vec3(side*tie,-.003,.155) + vec3(mouth.xy*root,0.);
    mouth.xy *= 1.-root;
  }
  float upper = clamp(.5 + p.y/.145, 0., 1.);
  float face = sign(press.z);
  float freeEdge = 1.-smoothstep(.01,.105,abs(seam.y));
  float gather = smoothstep(.095,.158,p.z)*smoothstep(.035,.204,p.x*side);
  float dart = sin((p.x*side-tie)*(48.+twist.w*17.) + p.y*78.);
  float x = mix(bed.x,bed.y,.5 + p.x*face/.56);
  float z = p.z*press.z;
  float u = x - .5*(bed.x+bed.y);
  z += twist.y + u*twist.x + (.009*u*u*14.-.005)*twist.w;
  float panel = smoothstep(.077,.155,abs(p.z));
  float end = smoothstep(.085,.275,abs(p.x));
  float puckered = panel*end;
  float corner = panel*freeEdge*end;
  float aFold = 49.*p.x + twist.y*116. + twist.w*2. - 16.*p.y;
  float shift = .008*twist.z*sin(23.*p.x+twist.w*4.)+.003*twist.w*sin(aFold);
  float draw = sin(twist.w*3.+p.y*42.)*(.5 - .5*press.w);
  float tuck = sin(aFold+17.*p.y)*sin(27.*p.x+5.);
  float bow = (1.-end)*(.018+.008*twist.w)-.019*end;
  z += panel*(shift+sign(p.z)*face*(bow+.009*corner+.009*end*draw+.009*tuck*end));
  x += sign(u)*corner*(.009+.005*twist.z);
  z += face*(dart*.006 + .011*freeEdge)*gather;
  x += mouth.x*face;
  z += mouth.z*face;
  float t = x*bed.z;
  float a = 1.-t*t*.5;
  float b = t*(1.-t*t/6.);
  vec2 v = vec2(x*(1.-t*t/6.)-z*b,z*a+x*t*.5);
  float s = bed.w+x*(1.+.0175*abs(bed.z)*press.x/(press.y-press.x));
  float bottom = press.x==0. ? 0. : bearing(form.z,s,z);
  float top = bearing(form.z+1.91,s,z);
  float load = mix(press.x,press.y,upper);
  float y = p.y*(form.w/.145)+mix(bottom,top,upper)-.081*load*(1.-load);
  // The tied corners hold less sand. Leave the inner bearing flat
  // all the way to the adjacent bag while rolling the visible ears.
  float tip = smoothstep(.115,.223,abs(p.x));
  float shoulder = panel*(.11+(.32-.12*press.w)*tip);
  y -= p.y*shoulder;
  y += freeEdge*(.014*twist.w+.012*twist.z*p.x*4.-.004*tuck*end);
  y -= gather*(p.y*.145 + dart*.0032);
  y += puckered*(.015*twist.w+.007*twist.z*sign(u));
  float crown = smoothstep(.012,.075,p.y)*step(1.,press.y);
  y += crown*((1.-panel)*(.013*press.w-.01*twist.z*p.x*4.)-.015*end+.007*shift*40.);
  y += (upper-.5)*.009 - (press.x==0. ? (1.-upper)*.014 : 0.);
  N.x += .36*sign(p.x)*shoulder - N.z*face*panel*(.46*end*cos(aFold)+twist.x);
  N.z += sign(p.z)*.47*shoulder;
  N.x += .43*cos((p.x*side-tie)*(48.+twist.w*17.) + p.y*78.)*gather*side;
  y += mouth.y;
  // Loose drawstrings on the lowest course land on the local bed.
  // Turn the tail out along the slope as it lands. Keep the full
  // length on higher courses, where the string hangs over an edge.
  if (seam.w>1.5 && press.x==0.) {
    float land = max(0., .002 - form.w*.5 - y);
    v.y += face * land*.86;
    y += land;
  }
  mat2 basis = mat2(form.x,form.y,-form.y,form.x);
  vec3 pos = vec3(basis*v,y).xzy;
  mat3 frame = mat3(instanceMatrix);
  vec3 norm2 = vec3(dot(frame[0],frame[0]),dot(frame[1],frame[1]),dot(frame[2],frame[2]));
  N.xz = basis * (mat2(a,b,-b,a)*(N.xz * face));
  N = transpose(frame) * N;
  return (transpose(frame)*pos)/norm2;
}
`;

function layShader(sh, lit) {
  if (lit) sh.uniforms.canvasTargets = { value: edgeTargets() };
  sh.vertexShader =
    PRESS +
    sh.vertexShader.replace(
      '#include <begin_vertex>',
      lit
        ? 'vec3 transformed = sackPosition;'
        : 'vec3 ignoreN = normal; vec3 transformed = layCanvas(position,ignoreN,tailor,0.);'
    );
  if (lit) {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
      vec3 cloth = position, weave = normal;
      vec2 patchUv = uv;
      vec4 dart = tailor;
      float detail = projectionMatrix[1][1];
      if (projectionMatrix[2][3]==-1.) detail /= max(.15,length((modelViewMatrix*instanceMatrix[3]).xyz));
      foldTo(cloth,weave,patchUv,dart,anchors.x,smoothstep(${NEAR},1.6,detail));
      foldTo(cloth,weave,patchUv,dart,anchors.y,smoothstep(${MID},.48,detail));
      // canvas_uv`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        objectNormal = weave;
        vec3 sackPosition = layCanvas(cloth,objectNormal,dart,detail);`
      );
  }
}

// The tactical GTAO pass uses a normal prepass. The stock override
// would see a stack of undeformed panels at the old gameplay anchors.
function occlusionCloth() {
  return scopedMemo(
    'sack:finish',
    swatches,
    'ao',
    () => {
      const ao = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
      ao.onBeforeCompile = sh => layShader(sh, true);
      ao.customProgramCacheKey = () => 'stack-ao';
      return ao;
    },
    { free: m => m.dispose() }
  );
}

function shadowCloth() {
  return scopedMemo(
    'sack:finish',
    swatches,
    'shadow',
    () => {
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = sh => layShader(sh, false);
      depth.customProgramCacheKey = () => 'stack-depth';
      return depth;
    },
    { free: m => m.dispose() }
  );
}

const swatches = new Map(),
  maps = new Map();
const root = new URL('../../assets/textures/field/', import.meta.url).href;
function flax(channel) {
  return scopedMemo(
    'sack:map',
    maps,
    channel,
    () => {
      const url = root + 'jute_' + channel + '.webp';
      const map = loadCompressedTexture(url, image =>
        sessionCache.updateBytes('sack:map:' + channel, textureBytes(image))
      );
      map.name = url;
      if (channel === 'diff') map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 8;
      return map;
    },
    { bytes: pendingTextureBytes, free: t => t.dispose() }
  );
}

export function fieldCloth(theater) {
  const dry = theater === 'desert';
  return scopedMemo(
    'sack:finish',
    swatches,
    dry ? 'dust' : 'jute',
    () => {
      const m = new THREE.MeshStandardMaterial();
      m.name = 'Compressed jute';
      m.userData.dressing = true;
      m.defines = { ...m.defines, SNOW_EXPOSURE: 'vThread.z' };
      if (dry) m.defines.LOESS = 1;
      if (typeof document !== 'undefined') {
        m.map = flax('diff');
        m.normalMap = flax('nor');
        m.normalScale.set(1.04, 1.04);
        m.metalnessMap = m.roughnessMap = m.aoMap = flax('arm');
        m.metalness = 1;
        m.color.setHex(0xe7e1d7);
      } else m.color.setHex(0x8a7a5c);
      m.onBeforeCompile = fieldShader;
      m.customProgramCacheKey = () => 'field-canvas';
      return m;
    },
    { free: m => m.dispose() }
  );
}

function fieldShader(sh) {
  layShader(sh, true);
  grainField();
  Object.assign(sh.uniforms, SURFACE);
  const common = 'varying vec4 vCut, vDye; varying vec2 vHem;\nvarying vec3 vThread;\n';
  sh.vertexShader =
    common +
    sh.vertexShader.replace(
      '// canvas_uv',
      `
      vec2 swatch = patchUv * vec2((bed.y-bed.x)/.56, abs(press.z)) + twist.zw * .81;
      if (dart.w>0.) swatch = patchUv+twist.zw;
      swatch += .24*twist.xy*sin(swatch.yx*11.+twist.zw);
      #ifdef USE_MAP
        vMapUv = vMetalnessMapUv = swatch;
        vNormalMapUv = swatch;
        vRoughnessMapUv = swatch;
        vAoMapUv = swatch;
      #endif
      vCut = dart;
      vHem = dart.w>0. || cloth.z<0. ? vec2(1.) :
        vec2(cloth.x*(twist.x<0.?-1.:1.)-.174-.024*twist.w,cloth.y);
      float rain = press.x == 0. ? .68 : (1.-press.x) * .19;
      vDye = vec4(twist.z,twist.w,press.w,rain);
      vThread = vec3(swatch,step(1.,press.y)*smoothstep(.012,.062,cloth.y));`
    );
  sh.fragmentShader =
    common +
    GRAIN_GLSL +
    sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 st = vThread.xy;
        vec2 ds = dFdx(st), dt = dFdy(st);
        float texel = max(length(ds),length(dt));
        float welt = abs(vCut.y) + .025*vCut.w;
        float edge = 1.-smoothstep(.008,.051,welt);
        vec3 dye = mix(vec3(.85,.87,.72),vec3(1.12,1.,.94),vDye.y*.5+.5);
        float wet = vDye.w;
        float crease = smoothstep(.037,.096,welt);
        vec4 worn = reliefPlane(st*.72,ds*.72,dt*.72,.049/max(.0001,texel))*grainAmount;
        float streak = length(vHem*vec2(.62,1.6));
        float cord = 1.-smoothstep(.008,.073,streak);
        float chafe = 0., yarn = 0., dust = 0., fold=0.;
        vec2 creaseSlope = vec2(0.);
        if (texel < .095) {
          float blend = 1.-smoothstep(.041,.095,texel);
          vec2 p = st*vec2(.8,1.2);
          float soil = sin(4.1*p.x + sin(7.*p.y))*cos(p.y*5.3-p.x)
                      +.31*sin(13.*p.x+6.*p.y);
          wet = clamp(wet+(soil-.25)*blend*.35,0.,1.);
          dust = blend*(soil-.35)*.19;
          float ink = vCut.x*87. + vDye.x - (vCut.y-.008)*69.+soil*.35;
          float slot = smoothstep(.09,.32,abs(fract(ink)-.5));
          yarn = (1.-smoothstep(.0016,.0046,abs(vCut.y-.0053-.001*sin(ink))))*(1.-slot)
                   *(1.-smoothstep(.008,.033,texel));
          float pinch = vCut.x*48.+soil*.68+vCut.y*10.;
          chafe = (.44+.29*vDye.x)*cos(pinch)*cos(pinch*.49)*edge*blend;
          float fray = sin(vCut.x*781.+welt*85.+soil*13.)*sin(welt*74.+vDye.y*11.);
          chafe += fray*edge*(1.-smoothstep(.001,.02,texel))*(.28+.47*chafe);
          // Darts pull diagonally into the stitching, strongest on
          // under-filled corners. Wear, tint and raking light agree.
          vec2 a = st-vDye.xy*.81;
          float knot = smoothstep(.42,1.28,abs(a.x));
          float z = 109.*vCut.x + cos(pinch)*1.7 + welt*43.*vDye.y;
          float strain = sin(z)*(.56+.44*cos(z*.49+vDye.y*2.));
          float tear = (1.-smoothstep(.0,.135,welt)) * (1.-.53*vDye.z) * blend;
          float gather = tear*(.27 + .76*knot);
          float dart = 5.*atan(vHem.y,.00001+vHem.x)+streak*54.+vDye.x;
          fold = gather * strain + cord * .65*sin(dart);
          creaseSlope = vec2(cos(z),.45*sin(pinch)) * gather + cord*vec2(cos(dart),sin(dart))*.78;
        }
        #ifdef LOESS
          // Blown silt catches on the exposed nap. The earth line at
          // the foot keeps its contact value even in dry weather.
          float silt = vThread.z * clamp(.38 + .61*worn.r - dust + .14*vDye.x,0.,1.);
          wet *= .25;
          dye = mix(dye,vec3(1.42,1.22,1.),silt);
        #endif
        float shade = mix(vCut.z*(1.-.75*crease), 1., vThread.z);
        shade *= (1.-.4*cord)*(1.-.21*vDye.w);
        wet = clamp(wet+worn.g*(wet+.55)-worn.r*.28,0.,1.);
        diffuseColor.rgb *= 1.+dust+.49*fold+.46*worn.r-.28*worn.g;
        diffuseColor.rgb *= shade * dye * (1.02+.34*vDye.x+.16*vDye.z+.49*chafe);
        diffuseColor.rgb *= 1. - .43*wet;
        diffuseColor.rgb += diffuseColor.rgb*(-.41*(1.-smoothstep(.0,.009,welt))+.78*yarn);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP
          normal=normalize(normal+tbn*vec3(creaseSlope*.47+worn.ba*.33,0.));
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        #ifdef LOESS
          roughnessFactor += .18*silt;
        #endif
        roughnessFactor = clamp(roughnessFactor - .31*wet - .09*yarn + worn.r*.09, .51, .97);`
      )
      .replace(
        '#include <opaque_fragment>',
        `
        float fuzz = 1.-abs(dot(normal, normalize(vViewPosition)));
        outgoingLight += reflectedLight.indirectDiffuse * (.69 * fuzz*fuzz * (1.-wet));
        #include <opaque_fragment>`
      );
}
