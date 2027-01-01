// Near-field material layer. Work in bind space so pores and threads travel with the skin.
// All dimensions relative to the exported eye landmarks are in millimetres.
import * as THREE from 'three';
import { bootCut } from './boot-leather.js';
import { wearsGaiters } from './characters/trouser-fit.js';
import { wearsGlasses } from './spectacles.js';
import { limbUniforms, limbFrame, limbShape, limbSkin } from './limb.js';
import { animateHead } from './facial-relief.js';
import { addFaceStudy } from './face-study.js';
import { nearHead, shapeNose, fitHead, fittedHead } from './head-form.js';
import { smoothFace } from './face-smooth.js';
import { armholes } from './armholes.js';
import { capShell } from './cap-shell.js';
import { beretGeometry, beretMaterial } from './beret.js';
import { measureHand, handFrame, handShape, handSurface } from './knuckles.js';
import { fieldFinish, exposure, headwear } from './field-finish.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { eyes, spotFunction, chevron, complexion, cornea, profile, facialHair, capContact } from './face.js';
import { addHair } from './scalp.js';
import { addHandGrain, addPortraitGrain, skinGrain } from './portrait-grain.js';
import { peopleCurves } from './curved-mesh.js';
import { armFrame, sculptBeret, beretCloth, uniformFolds, gatherCloth } from './tailoring.js';
import { gripSlots, markGrip } from './stock-seat.js';
import { fitGrip } from './field-grip.js';
import { fitWeapon } from './field-arms.js';
import { fieldKit } from './field-kit.js';

export function projectedBand(depth, focal, previous) {
  if (depth < -1) return 18;
  const px = focal / Math.max(.25, depth);
  // Dead bands avoid switching materials repeatedly as a walking camera bobs.
  if (depth < (previous === 160 ? 6 : 5) || px > (previous === 160 ? 88 : 104)) return 160;
  if (px > (previous === 64 ? 53 : 60)) return 64;
  return px > (previous === 36 ? 25 : 28) ? 36 : 18;
}

const detail = /* glsl */ `
  varying vec3 fieldPos, fieldNormal;
  varying float fieldLayer;
  uniform vec3 fieldEye;
  uniform vec4 bootCut;
  uniform vec3 irisColor, features;
  uniform vec4 contactSpot;
  uniform float fieldTime, beard, apron, silver, detailWeight, fieldCut, visor, wearingSpecs;
${spotFunction}
`;

const surface = /* glsl */ `
  vec3 mm = fieldPos * 1000.;
  float pixel = length(fwidth(mm));
  float fine = 1.-smoothstep(.8,5.,pixel);
  float skin = vS6Mask.x, cloth = vS6Mask.y;
  vec3 weight = projectionWeight(fieldNormal);
  vec4 pattern = triplanarFibre(fieldPos*28.,weight);
  vec4 stain = triplanarFibre(fieldPos*4.8,weight);
  float thread = pattern.g-.5;
  float grit = pattern.b-.5;
  #ifdef FIELD_GRAIN
    vec3 anchor = fieldPos + .00043*vec3(fieldEye.x,fieldEye.z,fieldEye.y);
    vec4 swatch = scanGrain(anchor * (skin>.5 ? 11.7647 : 8.3333),weight);
    thread = mix(thread,swatch.g,.88);
  #endif
  vec3 baseTone = diffuseColor.rgb;
  // A tangent-space bake over the individual toes cannot be reused
  // across the new last. Start from the welded normal under the leather.
  if (mm.y <= bootCut.w+1. && skin+cloth < .5 && bootCut.w > 0.) normal = nonPerturbedNormal;
  vec3 baseN = normal;
  float baseR = roughnessFactor;
  float baseM = metalnessFactor;
  // TAILOR
  vec3 q = vec3(abs(mm.x),mm.yz)-fieldEye;
  float eye = 0.;
  float sparkle = 0.;
  if (skin>.5) {
    // Pores, freckles and capillary variation at three scales. Keep their
    // positions fixed on deforming skin with mip-filtered rest coordinates.
    vec4 pore = triplanarFibre(fieldPos*115.,weight);
    float pigment = (stain.b-.5)*.51+(pore.b-.5)*.55+grit*.65;
    float freckles = smoothstep(.59,.89,pattern.b)*smoothstep(.24,.57,pore.r);
    diffuseColor.rgb *= vec3(.988,.916,.883)*(1.+pigment-.28*freckles);
    diffuseColor.rgb *= 1.-vec3(.04,.29,.24)*weather.x*smoothstep(.35,.79,stain.b);
    roughnessFactor = .55+.34*(pore.b-.5)+.18*grit+.11*freckles;
    normal = normalize(mix(nonPerturbedNormal,normal,.46));
    relief += .00019*(pore.b-.5)-.000052*pattern.a+.00036*grit;
    ${skinGrain}
    ${handSurface}
    ${limbSkin}
  }
  if (abs(q.x)<66. && abs(q.y)<135. && q.z > -88.) {
    ${eyes}
    ${complexion}
  }
  ${capContact}
  ${chevron}
  // FIELD UNIFORM
  // The world hand meets this moving skin triangle. Shape the shallow
  // depression in surface space and occlude its centre at contact.
  float contactLight=1.;
  if (contactSpot.w>0. && skin>.5) {
    vec3 site = (viewMatrix*vec4(contactSpot.xyz,1.)).xyz;
    vec3 delta = -1000.*(vViewPosition+site);
    float d2 = dot(delta,delta);
    float stamp = contactSpot.w*detailWeight;
    relief -= .00145*stamp*exp(-.047*d2);
    contactLight -= stamp*(.53*exp(-.116*d2)+.25*exp(-.016*d2));
    // Only the close eye grip is composited over a separate depth
    // buffer. Project its first 18 mm across the skin, with a penumbra
    // that widens and drops away as the shaft leaves the surface.
    if (site.z<-.1 && site.z>-.58 && d2<1024.) {
      vec2 along = normalize(vec2(.72,.55)-.44*site.xy/site.z);
      vec2 projectedSkin = 1000.*(vViewPosition.xy*(site.z/vViewPosition.z)-site.xy);
      float run = dot(projectedSkin,along);
      float across = dot(projectedSkin,vec2(-along.y,along.x))+.24*run;
      float width = 1.05+.058*max(0.,run);
      float shadow = smoothstep(0.,3.,run)*(1.-smoothstep(9.,19.,run));
      shadow *= 1.-smoothstep(15.,29.,abs(delta.z));
      shadow *= 1.-smoothstep(.45,.58,-site.z);
      contactLight *= 1.-.62*stamp*shadow*exp(-across*across/(width*width));
    }
  }
  diffuseColor.rgb = mix(baseTone,diffuseColor.rgb,detailWeight);
  roughnessFactor = mix(baseR,roughnessFactor,detailWeight);
  metalnessFactor = mix(baseM,metalnessFactor,detailWeight);
  normal = normalize(mix(baseN,bumped(normal,-vViewPosition,relief),detailWeight));
`;

// Iris tint and beard density are per role. Keep existing moustaches and face atlases.
const faces = {
  greenberet: [0x435454,.78], sniper: [0x475641,.75], driver: [0x76523a,.57],
  sapper: [0x564338,.52], marine: [0x476271,.39], spy: [0x493627,.15],
};

function portraitMaterial(mesh, landmarks, id, clock, weather, h, intensity) {
  const base = h.uniform?.originals.get(mesh) ?? mesh.material;
  const hand = measureHand(mesh);
  const shoe = bootCut(mesh);
  const mat = base.clone();
  const measure = profile(mesh.geometry,landmarks,id);
  const grip = fitGrip(mat,mesh,h,id,intensity);
  const [x,z,y] = landmarks;
  const key = base.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + (grip ? (h.rifleGrip ? '|stockGrip' : '|grip') : '') + (id === 'marine_diver' ? '|hood' : '|portrait') + (id === 'greenberet' ? '|tunic' : id === 'sapper' ? '|jerkin' : '');
  mat.onBeforeCompile = (sh, renderer) => {
    base.onBeforeCompile(sh, renderer);
    if (!sh.fragmentShader.includes('vS6Mask')) return;
    sh.uniforms.fieldEye = { value: new THREE.Vector3(Math.abs(x),y,-z).multiplyScalar(1000) };
    sh.uniforms.fieldTime = clock;
    sh.uniforms.contactSpot = h.portrait.contactSpot;
    sh.uniforms.bootCut = { value:shoe };
    sh.uniforms.detailWeight = intensity;
    sh.uniforms.features = { value: measure };
    Object.assign(sh.uniforms,limbUniforms(mesh));
    sh.uniforms.wristPos = { value: hand.palm };
    sh.uniforms.handNormal = { value: hand.up };
    sh.uniforms.fingerBase = { value: hand.roots };
    sh.uniforms.fingerTip = { value: hand.tips };
    sh.uniforms.fibreMap = { value: fibreMap() };
    sh.uniforms.weather = { value: weather };
    // Positive cuts also have a tailored front panel. Only these
    // six field uniforms use the blue mask for layered clothing.
    const cut = id === 'sniper' ? 1 : id.startsWith('driver') ? 2 : -1;
    sh.uniforms.fieldCut = { value: wearsGaiters(id) ? cut : 0 };
    const [iris, density] = faces[id] || [0x795435,.32];
    const wearingCap = h.visor && (mesh === h.parts['disguise:LOD0'] || h.visor.cap === h.parts.headgear);
    sh.uniforms.visor = { value: wearingCap ? 1 : 0 };
    sh.uniforms.wearingSpecs = { value: +wearsGlasses(id) };
    sh.uniforms.irisColor = { value: new THREE.Color(iris) };
    sh.uniforms.beard = { value: density };
    const beret = id === 'greenberet';
    sh.vertexShader = handFrame + armFrame + limbFrame + 'uniform float fieldTime, detailWeight; uniform vec3 fieldEye; varying vec3 fieldPos, fieldNormal; varying float fieldLayer;\n' +
      sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nfieldPos = position; fieldNormal = normal; fieldLayer = _mask.z;\n' + handShape + limbShape + (beret ? sculptBeret : gatherCloth));
    if (id === 'sapper') {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        // The four rigid chest props have replacements on the same bone.
        if (skinWeight.x>.998 && _mask.x+_mask.y<.5 && abs(position.x)>.04 &&
            position.y>1.04 && position.y<1.235 && position.z>.13) transformed.xz *= .42;
      `);
    }
    const localSurface = surface.replace('// TAILOR', beret ? beretCloth + '\nbaseTone = diffuseColor.rgb;' : uniformFolds)
      .replace('// FIELD UNIFORM', fieldFinish);
    sh.fragmentShader = handFrame + exposure + fibreShader + armFrame + limbFrame + detail + sh.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n' + localSurface).replace('#include <opaque_fragment>', `
        float edgeLight = pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
        outgoingLight += detailWeight*(1.-eye)*(.025+.12*diffuseColor.rgb)*edgeLight*vec3(.79,.88,1.);
        ${cornea}
        outgoingLight *= contactLight;
        #include <opaque_fragment>`);
    addFaceStudy(sh,id);
    facialHair(sh,id,h.info.enemy);
    addPortraitGrain(sh);
    addHandGrain(sh);
    addHair(sh,id,landmarks);
    shapeNose(sh);
    animateHead(sh,intensity,clock,h.portrait?.speech,h.portrait?.lids);
    grip?.(sh);
  };
  return mat;
}

// If this variant already has a matching CPU fit, use it at any distance
// requested by the normal portrait policy without paying for a second mesh.
export function portraitReady(h, id) {
  if (!h?.portrait || h.parts['disguise:LOD0']) return false;
  const source = h.parts.LOD0.geometry;
  if (peopleCurves.assets.has(source)) return true;
  const lift = source.index?.count <= peopleCurves.remaining ? .0045 : undefined;
  return fittedHead(source, h.info.id || id, lift);
}

export function showPortrait(h, id, near, snow = false, dust = false, passing = false) {
  if (!h.info?.eyeL || !h.parts?.LOD0?.geometry.attributes._mask) return;
  if (near && !h.portrait) {
    const mesh = h.parts.LOD0, clock = { value: 0 };
    const weather = new THREE.Vector2(+snow, +dust), intensity = { value:1 };
    const mat = portraitMaterial(mesh,h.info.eyeL,h.info.id || id,clock,weather,h,intensity);
    const cap = h.parts.headgear;
    const layers = [{ mesh, base: mesh.material, mat, body:true }];
    // The officer uniform is a second skinned body on the Spy's skeleton.
    const uniform=h.parts['disguise:LOD0'];
    if (uniform?.geometry.attributes._mask) {
      layers.push({mesh:uniform, base:uniform.material, body:true,
        mat:portraitMaterial(uniform,h.info.eyeL,id,clock,weather,h,intensity)});
    }
    if (h.visor) {
      const mesh=h.visor.cap;
      const mat=headwear(mesh.material,'officer_cap',weather,true,intensity);
      layers.push({ mesh, base:mesh.material, mat, custom:h.visor.detail(), original:mesh.geometry });
    }
    if (cap?.material?.isMeshStandardMaterial && cap!==h.visor?.cap) {
      const type = h.info.headgear?.type;
      const beret = id === 'greenberet';
      const helmet=h._rt?.issued?.detail;
      const custom = beret ? beretGeometry(cap,h.info.eyeL[2]) : helmet ? helmet() : capShell(cap,h.info.eyeL[2],type);
      const mat = beret && custom ? beretMaterial(intensity) :
        headwear(cap.material,type,weather,!!custom,(h.uniform || helmet) && custom ? intensity : undefined, !!custom?.attributes.capFinish);
      if (helmet) mat.color.copy(cap.material.color);
      layers.push({ mesh: cap, base: cap.material, mat, custom, original: cap.geometry });
    }
    h.portrait = { kit: fieldKit(h,id,weather,intensity), layers, clock, weather, intensity, speech:{value:0}, lids:{value:0}, contactSpot:{ value:new THREE.Vector4(0,0,0,0) } };
  }
  const p = h.portrait;
  if (p) {
    // The separate eyebrow cards fight the sculpted brow above the lids.
    // setLOD restores the cards with the original material on zoom-out.
    if (near && h.parts.LOD0_alpha) h.parts.LOD0_alpha.visible = false;
    if (near && h.parts['disguise:LOD0_alpha']) h.parts['disguise:LOD0_alpha'].visible = false;
    p.active = near;
    for (const layer of p.layers) {
      layer.mesh.material = near ? layer.mat : layer.base;
      const active=near && (!layer.body || layer.mesh.visible);
      const quick=!!(active && layer.body && passing);
      if (active===layer.active && quick===!!layer.quick) continue;
      if (layer.active && layer.body) {
        nearHead(layer.mesh,h.info.eyeL,false);
        peopleCurves.release(layer.mesh);
      }
      layer.quick=quick;
      layer.active=active;
      if (layer.custom) layer.mesh.geometry = active ? layer.custom : layer.original;
      else if (active && layer.body) {
        const {eyeL}=h.info, role=layer.mesh===h.parts['disguise:LOD0'] ? 'spy_disguise' : h.info.id || id;
        const body=layer.mesh.geometry;
        if (!quick) peopleCurves.attach(layer.mesh,.0045,(source,lift)=>fitHead(source,eyeL,role,lift,
          g=>smoothFace(id === 'sapper' ? armholes(g) : g,eyeL[2])));
        const sparse=h.rifleGrip && !quick && !peopleCurves.active.has(layer.mesh);
        nearHead(layer.mesh,eyeL,true,role,quick,sparse ? ()=>gripSlots(layer.mesh,body,h.rifleGrip) : null);
        if (h.rifleGrip) markGrip(layer.mesh,body,h.rifleGrip);
      } else if (active) peopleCurves.attach(layer.mesh,.0045);
      else if (!layer.body) peopleCurves.release(layer.mesh);
    }
    // Sling contact indices belong to the selected body subdivision.
    fitWeapon(h);
    for (const mesh of p.kit) mesh.visible = near;
    if (h.uniform) for (const mesh of h.uniform.kit) mesh.visible = !near;
  }
}
