// Preserve the squad's silhouettes on the tactical meshes. These meshes
// retain the shared atlas and skeleton. Only the close shader draws the
// detailed face, shaped fingers, brass fittings and weather deposits.
import * as THREE from 'three';
import { stowSpade } from './characters/pack-fit.js';
import { fitHipBag } from './characters/hip-bags.js';
import { fitBraces } from './characters/pack-webbing.js';
import { fieldKit } from './field-kit.js';
import { armFrame, sculptBeret, beretCloth } from './tailoring.js';
import { beretColour, beretGeometry } from './beret.js';
import { capShell } from './cap-shell.js';
import { addHair } from './scalp.js';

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
    if (id === 'greenberet') stowSpade(m);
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
  const detachBag = fitHipBag(h,id);
  const detachBraces = fitBraces(h,id);
  const kit = fieldKit(h,id,null,null,true);
  h.uniform = { kit, originals, dispose() {
    detachBraces?.();
    detachBag?.();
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
