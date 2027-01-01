// Draw the selected wearer's real sleeves, hands and held items from
// inside the body. Keep the original skeleton, world-space shadows,
// hit/muzzle sockets, reflections and other views untouched.
import { atUniform } from '../render/eye-uniform.js';
import { atRaft } from '../render/eye-raft.js';
import { BufferAttribute, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

const arms = new WeakMap(), clothed = new WeakMap(), legs = new WeakMap();
const arm = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/;
const face = /^(Head|neck_)/;
const wearer = /^(disguise:)?LOD[012]$/;

// Only the triangle list is different. Keep vertex ids (including stock
// pressure and the nail/cloth attributes) and share the actor's buffers.
function sleeves(mesh, geometry) {
  const limbs = overlay ? legs : standing ? clothed : arms;
  let index = limbs.get(geometry);
  if (index) return index;
  const { skinIndex, skinWeight } = geometry.attributes;
  if (!mesh.skeleton || !skinIndex || !geometry.index) return null;
  const region = standing ? name => !face.test(name) && !(overlay && arm.test(name)) : name => arm.test(name);
  const bones = mesh.skeleton.bones.map(b => region(b.name));
  const use = new Uint8Array(skinIndex.count);
  for (let i = 0; i < use.length; i++) {
    if (skinWeight.getX(i) > .5) {
      use[i] = bones[skinIndex.getX(i)];
      continue;
    }
    let w = 0;
    for (let k = 0; k < 4; k++) {
      if (bones[skinIndex.getComponent(i,k)]) w += skinWeight.getComponent(i,k);
    }
    use[i] = +(w > .5);
  }
  const source = geometry.index.array, triangles = new source.constructor(source.length);
  let n = 0;
  for (let i = 0; i < source.length; i += 3) {
    if (use[source[i]] && use[source[i+1]] && use[source[i+2]]) {
      triangles[n++] = source[i];
      triangles[n++] = source[i+1];
      triangles[n++] = source[i+2];
    }
  }
  index = new BufferAttribute(triangles.slice(0,n), 1);
  limbs.set(geometry, index);
  return index;
}

const p = new Vector3(), q = new Vector3();
function held(h) {
  const w = h.weapon;
  if (!w?.visible) return false;
  if (w.parent === h.bones.hand_l || w.parent === h.bones.hand_r) return true;
  // The shoulder solver also parents a *raised* long gun to spine_03.
  const handle = w.userData.sockets?.grip_r;
  return !!handle && !!h.bones.hand_r && p.setFromMatrixPosition(handle.matrixWorld)
    .distanceToSquared(q.setFromMatrixPosition(h.bones.hand_r.matrixWorld)) < .18*.18;
}

const turn = new Quaternion(), aim = new Quaternion(), front = new Quaternion(0,1,0,0);
const move = new Matrix4(), pivot = new Vector3();
function frame(h, camera, t) {
  // The rig faces local +Z, a camera looks down -Z. Move only the
  // rendering basis, about the neck so a free look keeps the grip.
  aim.setFromRotationMatrix(move.extractRotation(h.object.matrixWorld)).invert();
  aim.premultiply(front).premultiply(camera.quaternion);
  turn.identity().slerp(aim, t);
  pivot.setFromMatrixPosition(h.bones.Head.matrixWorld);
  p.set(.035, -.061, -.21).applyMatrix4(camera.matrixWorld);
  pivot.lerp(p, t);
  q.setFromMatrixPosition(h.bones.Head.matrixWorld).applyQuaternion(turn);
  move.makeRotationFromQuaternion(turn).setPosition(pivot.sub(q));
}

// Let the eye look over the front of the tunic while keeping the soles
// on the same contact plane as the world shadow. An offset of the whole
// actor would send both feet sliding across the paving as the view turns.
function lookDown(unit, camera, t) {
  const y = unit.model.root.matrixWorld.elements[13];
  p.setFromMatrixColumn(camera.matrixWorld,2);
  p.y = 0;
  p.normalize();
  q.setFromMatrixPosition(camera.matrixWorld);
  const chest = actor.bones.spine_03;
  const torso = pivot.setFromMatrixPosition(chest.matrixWorld);
  const height = Math.max(.55, torso.y-y);
  const fore = torso.sub(q).dot(p);
  // A running head drops underneath the steady lens. The lower
  // frustum then sees further back over the running shoulder.
  const drop = Math.max(0, q.y - actor.bones.Head.matrixWorld.elements[13]);
  const lean = MathUtils.clamp((.42 + .70*drop - fore)/height,.06,.74) * t;
  move.identity();
  move.elements[4] = lean*p.x;
  move.elements[6] = lean*p.z;
  move.elements[12] = -y*move.elements[4];
  move.elements[14] = -y*move.elements[6];
}

// In prone, yaw about the root only. Tilting a grounded elbow along
// with the lens would put it through the paving or lift it into the air.
function crawl(unit, camera, t) {
  const world = actor.object.matrixWorld.elements;
  const lens = camera.matrixWorld.elements;
  const yaw = Math.atan2(-lens[8],-lens[10]) - Math.atan2(world[8],world[10]);
  move.makeRotationY(t * Math.atan2(Math.sin(yaw),Math.cos(yaw)));
  p.setFromMatrixPosition(unit.model.root.matrixWorld);
  q.copy(p).applyMatrix4(move);
  // A wall may shorten the crawl boom by more than half a metre.
  // Bring the elbows back by the same distance. Otherwise the eye
  // sees the open shoulder, while the hands cross the obstacle.
  pivot.set(lens[8],0,lens[10]).normalize();
  const lead = (p.x-lens[12])*pivot.x + (p.z-lens[14])*pivot.z;
  const climb = Math.max(0,lens[13] - actor.bones.Head.matrixWorld.elements[13] - .04);
  p.addScaledVector(pivot, t * Math.max(0,.712 + .55*climb - lead));
  move.setPosition(p.sub(q));
}

const cache = new WeakMap(), records = [];
let eye = null, actor = null, raised = false, standing = false, overlay = false;

// WebGLRenderer calls these around the actual draw, after shadow submission
// and before computing modelViewMatrix. Its binding state updates the
// element buffer by index identity. The shadow path uses onBeforeShadow.
function before(renderer, scene, camera, geometry, material, group) {
  const item = cache.get(this);
  item.before.call(this, renderer, scene, camera, geometry, material, group);
  if (camera !== eye) return;
  item.geometry = geometry;
  item.count = geometry.drawRange.count;
  if (item.mode === 0) {
    geometry.drawRange.count = 0;
    return;
  }
  item.world.copy(this.matrixWorld);
  this.matrixWorld.premultiply(move);
  if (item.mode === 1) {
    item.index = geometry.index;
    const subset = sleeves(this, geometry);
    if (subset) geometry.index = subset;
    else geometry.drawRange.count = 0;
  }
}

function reset(item) {
  const g = item.geometry;
  if (!g) return;
  g.drawRange.count = item.count;
  if (item.mode) {
    item.mesh.matrixWorld.copy(item.world);
    if (item.mode === 1) g.index = item.index;
  }
  item.geometry = item.index = null;
}

function after(renderer, scene, camera, geometry, material, group) {
  const item = cache.get(this);
  if (camera === eye) reset(item);
  item.after.call(this, renderer, scene, camera, geometry, material, group);
}

function mode(mesh) {
  if (mesh.isSkinnedMesh && wearer.test(mesh.name)) return overlay && !standing ? 0 : 1;
  if (overlay) return 0;
  for (let o = mesh; o && o !== actor.object; o = o.parent) {
    if (o === actor.weapon) return raised ? 2 : 0;
    if (o === actor.bones.hand_l || o === actor.bones.hand_r) return 2;
  }
  return 0;
}

function mount(mesh) {
  if (!mesh.isMesh) return;
  let item = cache.get(mesh);
  if (!item) {
    item = {mesh, world:new Matrix4()};
    cache.set(mesh, item);
  }
  item.before = mesh.onBeforeRender;
  item.after = mesh.onAfterRender;
  item.cull = mesh.frustumCulled;
  item.mode = mode(mesh);
  records.push(item);
  if (item.mode) mesh.frustumCulled = false;
  mesh.onBeforeRender = before;
  mesh.onAfterRender = after;
}

function release() {
  for (const r of records) {
    reset(r);
    r.mesh.frustumCulled = r.cull;
    r.mesh.onBeforeRender = r.before;
    r.mesh.onAfterRender = r.after;
  }
  records.length = 0;
  eye = actor = null;
}

// Pass the actual camera submitted for this viewport and restore in
// finally. Set viewArms when a separate arm and gun draw already
// owns the view, preserving grounded legs without duplicating arms.
export function actorEye(unit, camera, blend, viewArms = false, crouched = false) {
  const h = unit?.model?.real?.inner;
  if (!(blend > 0) || !unit?.alive || !camera?.isPerspectiveCamera || !h?.bones?.Head ||
      !h.object?.visible || eye || unit.model.root.visible === false) return null;
  actor = h;
  eye = camera;
  overlay = !!viewArms;
  raised = !overlay && held(h);
  const t = MathUtils.clamp(blend,0,1);
  // A stand order is live before the get-up clip even starts. Wait
  // for the actual shoulders to clear the ground, or the view down
  // sees the cut at the collar under the already rising camera.
  const onFoot = unit.stance === 'stand' || unit.stance === 'crouch';
  const level = h.bones.Head.matrixWorld.elements[13]-unit.model.root.matrixWorld.elements[13];
  const prone = !unit.kneeling && (unit.stance === 'crawl' || (onFoot && level < 1.02));
  standing = !crouched && !raised && !prone && onFoot && !unit.kneeling && !unit.vehicle &&
    !unit.downed && !!h.bones.spine_03;
  const fitting = atUniform(unit);
  if (fitting || atRaft(unit)) {
    // Keep the palms registered to the real hull, garments and rope.
    standing = !!fitting;
    overlay = raised = false;
    move.identity();
  } else if (standing) lookDown(unit, camera, t);
  else if (prone) crawl(unit, camera, t);
  else frame(h, camera, t);
  h.object.traverse(mount);
  return release;
}
