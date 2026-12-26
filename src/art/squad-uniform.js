// Preserve the squad's silhouettes on the tactical meshes. These meshes
// retain the shared atlas and skeleton. Only the close shader draws the
// detailed face, shaped fingers, brass fittings and weather deposits.
import * as THREE from 'three';
import { fieldKit } from './field-kit.js';
import { armFrame, sculptBeret, beretCloth } from './tailoring.js';
import { beretColour, beretGeometry } from './beret.js';
import { capShell } from './cap-shell.js';
import { addHair } from './scalp.js';

export function stowSpade(sh,mesh) {
  // The stowed entrenching tool was rigidly weighted to the pelvis.
  // Stow it vertically inside the pack's sleeve. The digging prop is separate.
  sh.uniforms.packBone = { value: mesh.skeleton.bones.findIndex(b=>b.name==='spine_03') };
  sh.vertexShader = 'uniform float packBone;\n' + sh.vertexShader.replace('#include <skinbase_vertex>', `
    #include <skinbase_vertex>
    bool spade = _mask.x+_mask.y < .5 && abs(position.x)<.085 && position.z<-.08 &&
                 position.y>1.18 && position.y<1.71;
    if (spade && packBone >= 0.) boneMatX = getBoneMatrix(packBone);
  `).replace('#include <skinning_vertex>', `
    if (spade) {
      transformed.z -= .049;
      transformed.y = mix(transformed.y,1.43,.14);
    }
    #include <skinning_vertex>
  `);
}

// The rolled sleeve extends past the original torn shoulder. Always use
// the same cuff, insignia and underarm, even on the coarse skinned body.
function uniformMaterial(base, h, id) {
  const mat = base.clone();
  const tunic = id === 'greenberet';
  // Capture the shader with its key. Tonino's hat retains the original
  // material and receives its own wind hook after we fit this uniform.
  const compile = base.onBeforeCompile.bind(base);
  const key = base.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + (tunic ? '|tunic' : '|uniform');
  mat.onBeforeCompile = (sh,renderer) => {
    compile(sh,renderer);
    if (!sh.fragmentShader.includes('vS6Mask')) return;
    if (tunic) {
      const coords = 'varying vec3 fieldPos;\n' + armFrame;
      sh.vertexShader = coords + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nfieldPos = position;\n' + sculptBeret);
      stowSpade(sh,h.parts.LOD0);
      sh.fragmentShader = coords + sh.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        float skin = vS6Mask.x, cloth = vS6Mask.y;
        ${beretCloth}
      `);
    }
    addHair(sh,id,h.info.eyeL);
  };
  return mat;
}

export function fitUniform(h,id) {
  const body = h.parts?.LOD0;
  if (!body?.geometry.attributes._mask || !h.info?.eyeL) return;
  const originals = new Map(), materials = new Map();
  for (const name of ['LOD0','LOD1','LOD2']) {
    const m = h.parts[name];
    if (!m?.geometry.attributes._mask) continue;
    const base = m.material;
    if (!materials.has(base)) materials.set(base,uniformMaterial(base,h,id));
    originals.set(m,base);
    m.material = materials.get(base);
  }
  const cap = h.parts.headgear, y = h.info.eyeL[2];
  const beret = id === 'greenberet';
  const shell = cap?.isSkinnedMesh && (beret ? beretGeometry(cap,y,24) : capShell(cap,y,h.info.headgear?.type,20));
  const original = cap?.geometry;
  if (shell) {
    originals.set(cap,cap.material);
    cap.geometry = shell;
    cap.material = new THREE.MeshStandardMaterial(beret ?
      { color:beretColour, roughness:.89 } : { vertexColors:true, roughness:.78 });
  }
  const kit = fieldKit(h,id,null,null,true);
  h.uniform = { kit, originals, dispose() {
    if (shell) {
      shell.dispose();
      cap.material.dispose();
      cap.geometry = original;
    }
    for (const [m,base] of originals) m.material = base;
    for (const mat of materials.values()) mat.dispose();
    for (const m of kit) { m.removeFromParent(); m.material.dispose(); }
  } };
}
