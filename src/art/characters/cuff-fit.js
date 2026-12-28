// A rolled sleeve has two concentric shells at the elbow. The skin
// underneath the wool was rigidly bound to the forearm while the cuff
// bent with the upper arm. Both shells need the same bend over the
// overlapping band. The hand, wrist, sockets and clips are unchanged.
import { MathUtils, Vector3 } from 'three';

const fitted = new WeakSet();
const { smoothstep } = MathUtils;
function slope(x, a, b) {
  if (x <= a || x >= b) return 0;
  const t = (x-a)/(b-a);
  return 6*t*(1-t)/(b-a);
}

function sleeve(mesh, side) {
  const sk = mesh.skeleton, simplified = mesh.name !== 'LOD0';
  const { position, normal, skinIndex, skinWeight, _mask:mask } = mesh.geometry.attributes;
  if (!mask || !normal || !skinIndex || !skinWeight) return;
  const joint = name => sk.bones.findIndex(b => b.name === name+'_'+side);
  const forearm = joint('lowerarm'), upper = joint('upperarm'), hand = joint('hand');
  if (forearm < 0 || upper < 0 || hand < 0) return;
  const rest = i => new Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert());
  const wrist = rest(hand), axis = rest(forearm).sub(wrist), length = axis.length();
  if (length < .1) return;
  axis.normalize();
  const point = new Vector3(), radial = new Vector3(), n = new Vector3();

  // Some soldiers and simplified meshes have full sleeves. Require
  // exposed skin on this side three quarters of the way to the elbow.
  let bare = false;
  for (let i=0; i<position.count; i++) {
    if (skinIndex.getX(i) !== forearm || mask.getX(i)<.5) continue;
    if (point.fromBufferAttribute(position,i).sub(wrist).dot(axis) > .75*length) {
      bare = true;
      break;
    }
  }
  if (!bare) return;

  for (let i=0; i<position.count; i++) {
    const core = skinIndex.getX(i);
    if (core !== forearm && core !== upper) continue;
    point.fromBufferAttribute(position,i).sub(wrist);
    const d = point.dot(axis), x = d/length;
    if (x <= .72 || x >= 1.14) continue;
    radial.copy(point).addScaledVector(axis,-d);
    const r = radial.length();
    if (r>.078 || r<.018) continue;
    const skin = mask.getX(i)>.5;
    const band = smoothstep(x,.72,.815) * (1-smoothstep(x,.97,1.14));
    const u0 = core===upper ? skinWeight.getX(i) : skinIndex.getY(i)===upper ? skinWeight.getY(i) : 0;
    // The decimated sleeve has few vertices between hem and elbow.
    // Stop the hidden skin just past the rolled hem in those meshes.
    const f = skin && simplified ? MathUtils.clamp((x-.832)/.02,0,1) : 0;
    const fold = .74*f*(x-.832-.01*f);
    const u = u0 + band*(.35*smoothstep(x-fold,.869,1.1)-u0);
    // A slight taper under the hem. Ease the cloth out by ~2 mm.
    const pinch = simplified ? .15 : .13;
    const end = simplified ? .91 : .93;
    const scale = skin ? 1-pinch*smoothstep(x,.77,end) : 1+.04*band;
    point.addScaledVector(radial,scale-1);
    point.addScaledVector(axis,skin ? -length*fold : -.002*band);
    point.add(wrist);
    position.setXYZ(i,point.x,point.y,point.z);

    // Inverse transpose of the local radial taper and axial shift.
    const grad = (slope(x,.72,.815)-slope(x,.97,1.14))/length;
    const rise = skin ? -pinch*slope(x,.77,end)/length : .04*grad;
    n.fromBufferAttribute(normal,i);
    const a = n.dot(axis);
    n.addScaledVector(axis,-a).multiplyScalar(1/scale);
    n.addScaledVector(axis,(a-rise*n.dot(radial))/(skin ? 1-.74*f : 1-.002*grad)).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
    skinIndex.setXYZW(i,u>.5 ? upper : forearm,u>.5 ? forearm : upper,0,0);
    const main = Math.max(u,1-u);
    skinWeight.setXYZW(i,main,1-main,0,0);
  }
}

export function fitCuffs(tpl) {
  if (!/^(engineer_v|afrika_v|prisoner_farmhand$|tonino$|mcrae$)/.test(tpl.info?.id) || fitted.has(tpl)) return;
  fitted.add(tpl);
  tpl.gltf.scene.traverse(m => {
    if (!m.isSkinnedMesh || !/^LOD[012]$/.test(m.name)) return;
    sleeve(m,'l');
    sleeve(m,'r');
  });
}
