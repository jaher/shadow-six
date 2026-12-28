// The shared standing clips begin in a long lunge. Re-key the two leg
// chains in their parent frames before blending. The pelvis and the
// entire upper body, including the sockets used by aim, stay untouched.
import { Quaternion } from 'three';

// Additive rotation key, XYZW, from the neutral two-bone leg solve.
// The marks are 181 mm either side of the pelvis, 88 mm fore and aft
// on the No.4 wearer. Roll the soles back onto both heels. These source
// tracks have the same joint axes on all nine commando wardrobes.
const stance = {
  thigh_l: [-0.0206606, -0.0118994, -0.0122667, 0.9996405],
  calf_l: [0.1278073, -0.0095295, 0.0546471, 0.9902465],
  foot_l: [-0.1582483, -0.0820079, -0.0543311, 0.9824868],
  thigh_r: [-0.2032592, 0.0479713, 0.0213484, 0.9777161],
  calf_r: [0.2199785, -0.0348588, -0.0130516, 0.9747943],
  foot_r: [-0.1194818, -0.1040997, 0.0454644, 0.9863166],
};

// Keep the same marks through the sling release, shot and reload. A
// leg change confined to idle slides a boot by 22 mm in a single frame.
const planted = new Set([
  'idle', 'aim', 'aim_up', 'aim_down', 'pistol_idle',
  'shoot', 'rifle_shoot', 'reload', 'stab', 'syringe',
]);

const allies = new Set([
  'greenberet', 'sniper', 'marine', 'marine_diver',
  'driver', 'driver_burns', 'sapper', 'spy', 'spy_disguise',
]);

// A strike ends in the original long lunge, even when the step starts
// at rest. Keep its six first keys per template. The attacker uses them
// to place the landing marks, then plants each boot on its own arc.
const lunge = new WeakMap();
export function strikeStep(clip, bones) {
  const keys = lunge.get(clip);
  if (!keys) return;
  for (const [name, target] of keys) bones[name]?.quaternion.copy(target);
}

// Retargeting supplies the template's private copy. The mixer handles
// the transitions without a second layer that can drift against it.
export function fitStandingClip(id, clip) {
  if (!allies.has(id) || !planted.has(clip.name)) return;
  const keys = clip.name === 'idle' ? new Map() : null;
  if (keys) lunge.set(clip, keys);
  const delta = new Quaternion(), q = new Quaternion();
  for (const track of clip.tracks) {
    const name = track.name.split('.')[0], mark = stance[name];
    if (!mark || track.ValueTypeName !== 'quaternion') continue;
    delta.fromArray(mark).normalize();
    const values = track.values;
    keys?.set(name, new Quaternion().fromArray(values).normalize());
    for (let i = 0; i < values.length; i += 4) {
      q.fromArray(values, i).premultiply(delta).normalize().toArray(values, i);
    }
  }
}
