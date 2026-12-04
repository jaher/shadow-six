// guestrig.mjs - r17: a shipped guest's OWN skeleton as an authoring rig for the guests DSL (guest_synth.js poseClip /
// overlay), read straight from the GLB's JSON (Scene > Armature > root joint tree, the bones' rest TRS), with the runtime's
// retarget (charkit.adaptClip: the pelvis track mapped pelvisRest + (p - ualPelvisRest) * pelvisRatio) registered on it,
// so a clip authored here plays on that character exactly as authored (a hand laid on her handbag stays on it).
//   const rig = loadGuestRig('grethe', L.scene);  poseClip(rig, 'idle_grethe', keys)
import * as THREE from 'three';
import { glbJson } from '../../../glb-io.mjs';
import { setRetarget, setUalScene } from '../pipeline/web/guest_synth.js';

const GUESTS = new URL('../../../../assets/characters/guests/', import.meta.url).pathname;

export function loadGuestRig(id, ualScene) {
  const J = glbJson(GUESTS + id + '.glb');
  const sc = J.scenes[J.scene || 0], ss = (sc.extras && sc.extras.shadowSix) || {};
  const skin = J.skins[0], joints = new Set(skin.joints);
  const trs = (o, n) => {
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    o.name = n.name || '';
    return o;
  };
  const bone = (i) => {
    const b = trs(new THREE.Bone(), J.nodes[i]);
    for (const c of J.nodes[i].children || []) if (joints.has(c)) b.add(bone(c));
    return b;
  };
  // Scene > Armature (its own TRS) > root
  const scene = new THREE.Group(); scene.name = 'Scene';
  const find = (i) => { const n = J.nodes[i]; if (joints.has(i)) return [i]; for (const c of n.children || []) { const p = find(c); if (p) return [i, ...p]; } return null; };
  let chain = null;
  for (const r of sc.nodes) { chain = find(r); if (chain) break; }
  if (!chain) throw new Error(`${id}: no joint tree`);
  let parent = scene;
  for (const i of chain.slice(0, -1)) { const o = trs(new THREE.Object3D(), J.nodes[i]); parent.add(o); parent = o; }
  parent.add(bone(chain[chain.length - 1]));
  scene.updateMatrixWorld(true);
  if (!ss.pelvisRest || !ss.ualPelvisRest || !ss.pelvisRatio) throw new Error(`${id}: no retarget info (shadowSix.pelvisRest/ualPelvisRest/pelvisRatio)`);
  setRetarget(scene, { src: new THREE.Vector3(...ss.ualPelvisRest), tgt: new THREE.Vector3(...ss.pelvisRest), ratio: ss.pelvisRatio });
  setUalScene(scene, ualScene);
  scene.userData.guest = { id, pelvisRatio: ss.pelvisRatio };
  return scene;
}
