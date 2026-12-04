// ual.mjs - load a shipped animation library (assets/characters/anims/*.glb: gzip + EXT_meshopt_compression) in Node
// as the UAL rig the pipeline DSL (pipeline/web/poses.js, guest_synth.js) authors on: { scene, clips: Map(name -> clip) }.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const ANIMS = new URL('../../../../assets/characters/anims/', import.meta.url).pathname;

export async function loadLib(name) {
  let buf = readFileSync(ANIMS + name + '.glb');
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  await MeshoptDecoder.ready;
  const g = await new Promise((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(ab, '', res, rej));
  const clips = new Map(g.animations.map((c) => [c.name, c]));
  return { scene: asBones(g.scene), clips, meta: JSON.parse(readFileSync(ANIMS + name + '.json', 'utf8')) };
}

/**
 * The anim-only libraries carry no skin, so their joints load as plain Object3Ds; the pipeline DSL (rig_util bonesOf /
 * orderedBones) walks THREE.Bones. Rebuild 'root' and everything under it as Bones (same names, TRS, order).
 */
function asBones(scene) {
  let root = null; scene.traverse((o) => { if (!root && o.name === 'root') root = o; });
  if (!root || root.isBone) return scene;
  const conv = (o) => {
    const b = new THREE.Bone(); b.name = o.name; b.position.copy(o.position); b.quaternion.copy(o.quaternion); b.scale.copy(o.scale);
    for (const c of o.children) b.add(conv(c));
    return b;
  };
  const nb = conv(root), parent = root.parent;
  parent.remove(root); parent.add(nb);
  return scene;
}

/** World positions (character space: +Z forward, +X left) of named bones at time t of `clip`. */
export function probe(ual, clip, t, names) {
  const root = ual.scene.clone(true);
  const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clip).play(); mixer.setTime(t); root.updateMatrixWorld(true);
  const out = {};
  root.traverse((o) => { if (names.includes(o.name)) out[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)); });
  return out;
}
