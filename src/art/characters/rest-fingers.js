import { Quaternion, Vector3 } from 'three';

// A paired takedown closes the hand and tucks the elbow before the
// stock slips off the shoulder. Retain only the keys the relaxed idle
// changes. The contact pose keeps the fitted stance of this rig.
const grasp = new WeakMap();
export function contactIdle(clip, pose) {
  const original = grasp.get(clip);
  if (!original || !pose) return pose;
  return original.pose ??= { ...pose, q: new Map([...pose.q, ...original.keys]) };
}

// Amount of the original grasp left at each knuckle, from palm to tip.
// Keep the index long and let the smaller fingers curl under the palm.
const bend = {
  index: [.13, .29, .15],
  middle: [.18, .32, .18],
  ring: [.23, .36, .21],
  pinky: [.28, .42, .24],
  // Oppose from the knuckle, with a light curl at the middle joint.
  // The clenched root folded the second segment into the palm.
  thumb: [.21, .41, .21],
};

// A cache miss supplies an actor template's private copy. Read the rest
// rotations from the template, even if the first wearer is mid-swing.
// Preserve folded arms, Tonino's fists and the hand on Grethe's bag.
export function restFingers(tpl, clip) {
  const bag = clip.name === 'idle_grethe' || clip.name === 'idle_grethe_aux';
  const look = clip.name === 'look_around';
  if (!bag && clip.name !== 'idle' && !look) return;
  const keysAtContact = clip.name === 'idle' ? new Map() : null;
  if (keysAtContact) grasp.set(clip, { keys: keysAtContact });
  const q = new Quaternion();
  const axis = new Vector3(), turn = new Quaternion();
  const shift = (name, x, y, z, angle) => {
    const track = clip.tracks.find(t => t.name === name + '.quaternion');
    if (!track) return;
    keysAtContact?.set(name, new Quaternion().fromArray(track.values));
    turn.setFromAxisAngle(axis.set(x, y, z).normalize(), angle);
    const keys = track.values;
    for (let i = 0; i < keys.length; i += 4) {
      q.fromArray(keys, i).premultiply(turn).normalize().toArray(keys, i);
    }
  };

  // The extended fingertips would otherwise pass through the trousers.
  // Parent-space abduction at the shoulder and elbow clears wide pouches,
  // with a smaller correction on the left where the stance is more open.
  if (bag) {
    shift('upperarm_r', .49, .83, -.27, .024);
    // Pivot about the strap. At full inhalation the ends of the fingers
    // caught the civilian skirt below the bag. The uniform rides higher.
    if (clip.name === 'idle_grethe') shift('hand_l', -.56, .38, .73, .014);
  } else {
    const { id, kit } = tpl.info;
    const wide = /^(driver|sapper|spy_disguise|engineer_)/.test(id) || kit?.includes('ammo_pouches');
    // On the Sniper, a smaller wrist release clears the thigh. Extra elbow
    // rotation takes the cuff into his jacket on the way to the sling.
    if (id !== 'sniper') {
      shift('upperarm_r', .7, .61, -.34, look ? .097 : wide ? .086 : .056);
      shift('lowerarm_r', 0, .7, -.69, look ? .135 : wide ? .088 : .06);
    }
    shift('hand_r', -.21, .13, -.95, id === 'sniper' ? .211 : .269);
    shift('hand_l', -.41, .03, .89, .109);
    if (id === 'sapper') shift('upperarm_l', .91, -.18, .38, .141);
  }

  for (const track of clip.tracks) {
    const digit = /^(index|middle|ring|pinky|thumb)_0([123])_([lr])\.quaternion$/.exec(track.name);
    if (!digit || (bag && digit[3] === 'l')) continue;
    const hold = bend[digit[1]][Number(digit[2]) - 1];
    const joint = track.name.split('.')[0];
    const bind = tpl.gltf.scene.getObjectByName(joint);
    if (!bind) continue;
    keysAtContact?.set(joint, new Quaternion().fromArray(track.values));
    const keys = track.values;
    for (let i = 0; i < keys.length; i += 4) {
      q.fromArray(keys, i).slerp(bind.quaternion, 1 - hold).normalize().toArray(keys, i);
    }
  }
}
