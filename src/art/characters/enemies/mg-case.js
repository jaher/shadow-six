// The spare barrel case has two leather suspension points. Its original weights
// include the upper arm, levering the hips into the air as a gunner rolls.
// Drive a single rigid joint from the belt and shoulder. The tube cannot bend.
import { Bone, Matrix4, Skeleton, Vector3 } from 'three';

const fitted = new WeakSet();
const relative = new Matrix4(), lo = new Vector3(), ray = new Vector3();

// Child of spine_03. The pelvis and chest transforms are current here even
// during the floor solve. SkeletonUtils.clone shares just the bind-space data.
class Sling extends Bone {
  copy(source, recursive) {
    super.copy(source, recursive);
    this.mount = source.mount;
    return this;
  }

  updateMatrix() {
    if (this.parent && this.mount) {
      let waist = this.parent;
      while (waist.parent && waist.name !== 'pelvis') waist = waist.parent;
      const { hook, belt, direction, centre } = this.mount;
      relative.copy(this.parent.matrixWorld).invert().multiply(waist.matrixWorld);
      lo.copy(belt).applyMatrix4(relative);
      this.quaternion.setFromUnitVectors(direction, ray.subVectors(lo, hook).normalize());
      this.position.lerpVectors(lo, hook, .5).sub(ray.copy(centre).applyQuaternion(this.quaternion));
    }
    super.updateMatrix();
  }
}

// enemy_kit.py exports the case, then the caps, as one run with a shared
// weight on the spine. Check the physical span before touching any weights.
// No need to weld every vertex of three meshes on first spawn.
function barrel(mesh, chest) {
  const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
  for (let i = 0; i < position.count;) {
    const first = i++, w = skinWeight.getX(first);
    if (position.getZ(first) >= -.055 || skinIndex.getX(first) !== chest) continue;
    while (i < position.count && position.getZ(i) < -.055 && skinIndex.getX(i) === chest &&
      skinWeight.getX(i) === w) i++;
    if (i - first < 40) continue;
    const centre = new Vector3();
    let min = Infinity, max = -Infinity;
    for (let j = first; j < i; ++j) {
      centre.add(ray.fromBufferAttribute(position, j));
      const t = ray.dot(axis);
      min = Math.min(min, t);
      max = Math.max(max, t);
    }
    if (Math.abs(max - min - .64) < .012)
      return { first, end: i, centre: centre.multiplyScalar(1 / (i - first)) };
  }
}

const lean = 38 * Math.PI / 180;
const axis = new Vector3(Math.sin(lean), Math.cos(lean), 0);

export function fitCase(tpl) {
  if (!tpl.info?.id?.startsWith('mg_') || fitted.has(tpl)) return;
  fitted.add(tpl);
  const root = tpl.gltf.scene;
  const meshes = ['LOD0', 'LOD1', 'LOD2'].map(id => root.getObjectByName(id));
  const sk = meshes[0]?.skeleton;
  if (!sk || !meshes.every(m => m?.skeleton === sk)) return;
  const { bones, boneInverses } = sk;
  const chest = bones.findIndex(b => b.name === 'spine_03');
  const pelvis = bones.findIndex(b => b.name === 'pelvis');
  if (chest < 0 || pelvis < 0) return;
  const cases = meshes.map(m => barrel(m, chest));
  if (cases.some(c => !c)) return;

  // The rings are 60 cm apart. Bring the low ring up to the belt and
  // the high one out past the bedroll, retaining the original tube length.
  const pin = (index, end, x = 0, y = 0, z = 0) => cases[0].centre.clone()
    .addScaledVector(axis, end).add(new Vector3(x, y, z))
    .applyMatrix4(meshes[0].bindMatrix).applyMatrix4(boneInverses[index]);
  const joint = new Sling();
  joint.name = 'barrel_sling';
  joint.mount = {
    centre: pin(chest, 0),
    direction: pin(chest, -.3).sub(pin(chest, .3)).normalize(),
    belt: pin(pelvis, -.3, -.03, .155, .068),
    hook: pin(chest, .3, .014, .064, -.051),
  };
  bones[chest].add(joint);
  const extended = new Skeleton([...bones, joint], [...boneInverses, boneInverses[chest]]);
  root.traverse(o => { if (o.skeleton === sk) o.skeleton = extended; });
  meshes.forEach((mesh, k) => {
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const { first, end } = cases[k];
    for (let i = first; i < end; ++i) {
      skinIndex.setXYZW(i, bones.length, 0, 0, 0);
      skinWeight.setXYZW(i, 1, 0, 0, 0);
    }
  });
}
