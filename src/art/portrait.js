// Near-field material layer. Work in bind space so pores and threads travel with the skin.
// All dimensions relative to the exported eye landmarks are in millimetres.
import * as THREE from 'three';
import { peopleCurves } from './curved-mesh.js';
import { armFrame, sculptBeret, beretCloth, facePlanes, uniformFolds } from './tailoring.js';
import { fieldKit, fitSlide } from './field-kit.js';

export function projectedBand(depth, focal, previous) {
  if (depth < -1) return 18;
  const px = focal / Math.max(.25, depth);
  // Dead bands avoid switching materials repeatedly as a walking camera bobs.
  if (depth < (previous === 160 ? 6 : 5) || px > (previous === 160 ? 88 : 104)) return 160;
  if (px > (previous === 64 ? 53 : 60)) return 64;
  return px > (previous === 36 ? 25 : 28) ? 36 : 18;
}

const detail = /* glsl */ `
  varying vec3 fieldPos;
  uniform vec3 fieldEye;
  uniform vec3 irisColor;
  uniform float fieldTime;
  uniform float beard;
  float grain(vec3 p) {
    p = fract(p * vec3(.1031,.1030,.0973));
    p += dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float spot(vec2 p, vec2 scale) {
    vec2 a = p / scale;
    return exp(-dot(a,a));
  }
`;

const surface = /* glsl */ `
  vec3 mm = fieldPos * 1000.;
  float pixel = length(fwidth(mm));
  float fine = 1.-smoothstep(1.,5.,pixel);
  float grit = grain(floor(mm*.86))-.5;
  float thread = sin(mm.y*2.6+mm.x+mm.z)*sin(mm.x*2.2-mm.z*2.3);
  float skin = vS6Mask.x, cloth = vS6Mask.y;
  // TAILOR
  vec3 q = vec3(abs(mm.x),mm.yz)-fieldEye;
  float eye = 0.;
  float sparkle = 0.;
  if (abs(q.x)<65. && abs(q.y)<135. && q.z > -100.) {
    // The atlas labels the eyeball separately from the eyelids.
    eye = (1.-max(skin,cloth))*(1.-smoothstep(11.,14.,length(q)));
    if (eye > .01) {
      float gaze = .65*sin(floor(fieldTime*1.6)*7.);
      vec2 d = vec2(sign(mm.x)*q.x-gaze,q.y+.25);
      float r = length(d);
      float iris = 1.-smoothstep(5.,6.,r);
      vec3 color = mix(vec3(.245,.21,.19),irisColor*(.5+.35*grit-.04*d.y),iris);
      color *= .07+.93*smoothstep(2.,2.9,r);
      color *= 1.-.7*spot(vec2(r-5.,0.),vec2(.65,1.));
      color *= .42+.58*(1.-smoothstep(-2.,4.,d.y));
      sparkle = spot(d-vec2(-1.65,.9),vec2(1.12,.9));
      diffuseColor.rgb = mix(diffuseColor.rgb,color,eye);
    }
    if (skin>.5) {
      float brow = spot(vec2(q.x,q.y-16.-.12*q.x+.013*q.x*q.x),vec2(21.,4.2));
      float socket = spot(q.xy,vec2(23.,14.));
      float cheek = spot(q.xy+vec2(-7.,28.),vec2(21.,18.));
      float eyelid = spot(vec2(q.x,q.y-4.+.019*q.x*q.x),vec2(13.,1.25));
      float tear = spot(vec2(q.x,q.y+8.-.009*q.x*q.x),vec2(14.,1.55));
      float nostril = spot(vec2(abs(mm.x)-9.,q.y+46.),vec2(4.1,2.3));
      float lip = spot(vec2(mm.x,q.y+68.+.004*mm.x*mm.x),vec2(23.,1.7));
      float cheekbone = spot(q.xy-vec2(11.,-19.),vec2(17.,10.));
      float hollow = spot(q.xy-vec2(15.,-46.),vec2(16.,17.));
      float mouth = spot(vec2(mm.x,q.y+68.+.004*mm.x*mm.x),vec2(24.,6.));
      float jaw = smoothstep(46.,92.,-q.y+abs(mm.x)*.64)*smoothstep(-85.,-35.,q.z);
      float hair = smoothstep(52.,66.,abs(mm.x))*smoothstep(-36.,-5.,q.y)*(1.-smoothstep(-45.,-18.,q.z));
      float front = smoothstep(-25.,0.,q.z);
      float occlusion = .74*eyelid+.23*tear+.63*nostril+.53*lip+.27*hollow;
      diffuseColor.rgb *= vec3(1.035,.961,.914) * (1.-.4*socket);
      diffuseColor.rgb *= 1.+front*(.21*cheekbone-occlusion);
      diffuseColor.rgb *= 1.-vec3(.04,.24,.18)*mouth;
      diffuseColor.rgb *= 1.-vec3(.03,.26,.21)*(cheek+mouth);
      diffuseColor.rgb *= 1.-clamp(brow*(1.+grit*.64)+hair*.93,0.,.91);
      diffuseColor.rgb *= 1.-beard*jaw*(.55+grit*fine*.48)*(1.-mouth);
    }
  }
  diffuseColor.rgb *= 1.+fine*(grit*(.18*skin+.38*cloth)+thread*.23*cloth);
  roughnessFactor = mix(roughnessFactor, .54+.12*grit*fine,skin);
  roughnessFactor = mix(roughnessFactor,.87+.08*thread*fine,cloth);
  roughnessFactor = mix(roughnessFactor,.19,eye);
  normal = normalize(normal+fine*(skin*.055+cloth*.11)*vec3(grit,thread,0.));
`;

// Iris tint and beard density are per role. Keep existing moustaches and face atlases.
const faces = {
  greenberet: [0x435454,.78], sniper: [0x596458,.32], driver: [0x76523a,.57],
  sapper: [0x564338,.52], marine: [0x476271,.39], spy: [0x493627,.15],
};

function portraitMaterial(base, landmarks, id, clock) {
  const mat = base.clone();
  const [x,z,y] = landmarks;
  const key = base.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|portrait' + (id === 'greenberet' ? '|tunic' : '');
  mat.onBeforeCompile = (sh, renderer) => {
    base.onBeforeCompile(sh, renderer);
    if (!sh.fragmentShader.includes('vS6Mask')) return;
    sh.uniforms.fieldEye = { value: new THREE.Vector3(Math.abs(x),y,-z).multiplyScalar(1000) };
    sh.uniforms.fieldTime = clock;
    const [iris, density] = faces[id] || [0x795435,0];
    sh.uniforms.irisColor = { value: new THREE.Color(iris) };
    sh.uniforms.beard = { value: density };
    const beret = id === 'greenberet';
    sh.vertexShader = armFrame + 'uniform vec3 fieldEye; varying vec3 fieldPos;\n' +
      sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nfieldPos = position;\n' + facePlanes + (beret ? sculptBeret : ''));
    const localSurface = surface.replace('// TAILOR', (beret ? beretCloth : uniformFolds) + `
      // Convert the same fold heights into view-space surface gradients.
      vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
      vec3 rx = cross(dy,normal), ry = cross(normal,dx);
      float jac = dot(dx,rx);
      vec3 gradient = rx*dFdx(relief)+ry*dFdy(relief);
      normal = normalize(normal-sign(jac)*gradient/max(abs(jac),1.e-8));
    `);
    sh.fragmentShader = armFrame + detail + sh.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n' + localSurface).replace('#include <opaque_fragment>', `
        float edgeLight = pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
        outgoingLight += (.025+.12*diffuseColor.rgb)*edgeLight*vec3(.79,.88,1.);
        outgoingLight += eye*(sparkle*1.6+vec3(.02,.03,.045)*max(normal.y,0.));
        #include <opaque_fragment>`);
  };
  return mat;
}

// Break up the broad, smooth highlights on wool and painted helmets.
// Use the existing material's tint and shader hooks, including squad variation.
function headwear(base, snow) {
  const mat = base.clone(), key = base.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|headwear';
  mat.onBeforeCompile = (sh, renderer) => {
    base.onBeforeCompile(sh, renderer);
    sh.uniforms.fieldSnow = { value: snow ? 1 : 0 };
    sh.vertexShader = 'varying vec3 capPos;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncapPos = position;');
    sh.fragmentShader = 'varying vec3 capPos; uniform float fieldSnow;\n' +
      sh.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 grainP = fract(floor(capPos * 720.) * vec3(.1031,.113,.093));
        grainP += dot(grainP,grainP.zxy+33.33);
        float fleck = fract((grainP.x+grainP.y)*grainP.z);
        float capFine = 1.-smoothstep(.001,.006,length(fwidth(capPos)));
        diffuseColor.rgb *= 1.+(fleck-.5)*.65*capFine;
        float frost = smoothstep(.62,.94,inverseTransformDirection(normal,viewMatrix).y);
        diffuseColor.rgb += fieldSnow*frost*vec3(.38,.43,.52)*(.018+.22*capFine*pow(fleck,9.));
        roughnessFactor = mix(roughnessFactor,.76,capFine*.6);
      `);
  };
  return mat;
}

export function showPortrait(h, id, near, snow = false) {
  if (!h.info?.eyeL || !h.parts?.LOD0?.geometry.attributes._mask) return;
  if (near && !h.portrait) {
    const mesh = h.parts.LOD0, clock = { value: 0 };
    const mat = portraitMaterial(mesh.material,h.info.eyeL,id,clock);
    const cap = h.parts.headgear;
    const layers = [{ mesh, base: mesh.material, mat }];
    if (cap?.material?.isMeshStandardMaterial) {
      layers.push({ mesh: cap, base: cap.material, mat: headwear(cap.material,snow) });
    }
    h.portrait = { kit: fieldKit(h,id), layers, clock };
  }
  const p = h.portrait;
  if (p) {
    p.active = near;
    if (near) fitSlide(h);
    for (const layer of p.layers) {
      layer.mesh.material = near ? layer.mat : layer.base;
      if (near) peopleCurves.attach(layer.mesh,.0045);
      else peopleCurves.release(layer.mesh);
    }
    for (const mesh of p.kit) mesh.visible = near;
  }
}
