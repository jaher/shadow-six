// The Sapper's satchel and both Drivers' first-aid cases were fused
// into the trousers at export. Keep the existing mesh, atlas and draw,
// but give each case a single belt joint. The flap, straps and insignia
// must stay with the case when the wearer falls onto his back.
import { Bone, BufferAttribute, BufferGeometry, MathUtils, Matrix4, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { skinIslands } from '../body-kit.js';

// A short doubled web loop through the belt and around the top seam.
// Both ends are in the case bind frame, so a subdivided edge can blend
// its weights without pulling a midpoint through the coat.
function beltTabs(src, id, local, joint, compact) {
  const sapper = id === 'sapper';
  const [u,v] = sapper ? [.793,.135] : id === 'driver' ? [.282,.199] : [.276,.211];
  const h = sapper ? 105 : 90;
  const path = [[h+5,-46],[h+39,0],[h+32,13],[h+8,17],[h+4,34],[h-6,47],[h-20,38]];
  const section = compact ? [[-1,-1],[1,-1],[1,1],[-1,1]]
    : [[-1,0],[-.88,-1],[.88,-1],[1,0],[.88,1],[-.88,1]];
  const n = section.length, count = path.length * n * 2;
  const g = new BufferGeometry(), indices = [], p = new Vector3();
  for (const [name,a] of Object.entries(src.attributes)) {
    const data = new a.array.constructor(count * a.itemSize);
    g.setAttribute(name,new BufferAttribute(data,a.itemSize,a.normalized));
    g.attributes[name].gpuType = a.gpuType;
  }
  const { position, normal, skinIndex, skinWeight, uv, _mask } = g.attributes;
  let i = 0;
  for (const s of [-1,1]) {
    const x = s * (sapper ? 70 : 54);
    for (let j = 0; j < path.length; j++) {
      const [y,z] = path[j], a = path[Math.max(j-1,0)], b = path[Math.min(j+1,path.length-1)];
      const dy = b[0]-a[0], dz = b[1]-a[1], d = Math.hypot(dy,dz);
      for (let k = 0; k < n; k++,i++) {
        const [w,t] = section[k];
        p.set(x+15*w, y+3*t*dz/d, z-3*t*dy/d).multiplyScalar(.001).applyMatrix4(local);
        position.setXYZ(i,p.x,p.y,p.z);
        p.set(Math.abs(w) === 1 ? w : 0,t*dz/d,-t*dy/d).transformDirection(local);
        normal.setXYZ(i,p.x,p.y,p.z);
        skinIndex.setX(i,j < 3 ? joint+1 : joint);
        skinWeight.setX(i,1);
        uv.setXY(i,u+.002*w,v+.0011*(j-3));
        _mask.setY(i,1);
        if (j) {
          const next = k === n-1 ? i-n+1 : i+1;
          indices.push(i-n,next-n,i,i,next-n,next);
        }
      }
    }
  }
  g.setIndex(indices);
  return g;
}

function caseSkin(geometry, pelvis, joint, id, local, compact) {
  const sapper = id === 'sapper';
  const g = mergeGeometries([geometry, beltTabs(geometry,id,local,joint,compact)]);
  const { position: p, skinIndex: si, skinWeight: sw } = g.attributes;
  const islands = skinIslands(g), kit = new Set();
  // Rigid pelvis pieces only. Take the complete islands including both
  // UV seams of the medic cross. The holster lies forward of this box.
  for (let i = 0; i < p.count; i++) {
    if (si.getX(i) !== pelvis || sw.getX(i) < .999 || p.getY(i) < .78 || p.getY(i) > 1.06) continue;
    if (sapper ? p.getX(i) > .18 : p.getX(i) < -.08 && p.getZ(i) < -.06) kit.add(islands[i]);
  }
  for (let i = 0; i < p.count; i++) if (kit.has(islands[i])) si.setX(i,joint);
  return g;
}

export function fitHipBag(h, id) {
  const sapper = id === 'sapper';
  if (!sapper && id !== 'driver' && id !== 'driver_burns') return;
  const body = h.parts.LOD0, hip = h.bones?.pelvis;
  const pelvis = body.skeleton?.bones.indexOf(hip);
  if (!hip || pelvis == null || pelvis < 0) return;

  const bag = new Bone(), loops = new Bone();
  loops.name = 'spine_01_loops';
  loops.visible = false;
  loops.matrixAutoUpdate = false;
  bag.name = 'pelvis_case';
  bag.visible = false;
  const bind = body.skeleton.boneInverses[pelvis].clone().multiply(body.bindMatrix);
  const { degToRad, smoothstep } = MathUtils;
  const yaw = degToRad(sapper ? 86.85 : -137.68);
  const origin = sapper ? [.234,.896,.036] : [-.169,.962,-.079];
  const local = new Matrix4().makeRotationY(yaw).setPosition(...origin);
  const inverse = local.clone().premultiply(body.bindMatrix).invert();
  const belt = h.bones.spine_01;
  const waist = body.skeleton.boneInverses[body.skeleton.bones.indexOf(belt)].clone().multiply(body.bindMatrix);
  const bow = new Matrix4();

  // Project the wearer's forward axis and belt height into actor space.
  // Slide the canvas round the hip as the lower back reaches the ground.
  // Recompute from the actual blended pose, even on paused frames.
  const tmp = new Matrix4(), rest = bind.clone().invert();
  bag.updateMatrix = () => {
    const row = tmp.copy(h.object.matrixWorld).invert().multiply(hip.matrixWorld).multiply(bind).elements;
    const height = row[13] + row[5] * (sapper ? .976 : 1.009);
    const t = smoothstep(row[9],.65,.91) * (1 - smoothstep(height,.23,.44));
    // A full stride kicks the lower edge of the satchel out. Read the
    // thigh axis in pelvis bind space so a forward lean alone has no effect.
    const lift = sapper ? smoothstep(-tmp.multiplyMatrices(rest,h.bones.thigh_l.matrix).elements[6],.36,.84) : 0;
    const angle = sapper ? 80 - 55*t : -28 + 14*t;
    const tilt = 19 * (1 - t) + 18 * lift;
    bag.matrix.makeRotationY(yaw + degToRad(angle)).multiply(tmp.makeRotationX(-degToRad(tilt)))
      .multiply(tmp.makeScale(.94 - .11*t,.95 - .04*t,1 - .09*t));
    if (sapper) bag.matrix.setPosition(.058 + .158*t + .072*t*(1-t), .976 + .012*lift, -.147 + .138*t - .048*t*(1-t) - .024*lift);
    else bag.matrix.setPosition(-.071 - .057*t, 1.009 - .013*t, -.129 + .035*t);
    // Both hinges are children of the pelvis. Express the upper fold
    // in the moving belt frame before attaching the case to the hip.
    loops.matrix.makeRotationY(yaw + degToRad(angle));
    if (sapper) loops.matrix.setPosition(.055 + .121*t + .04*t*(1-t), .969, -.089 + .075*t - .1*t*(1-t));
    else loops.matrix.setPosition(-.064 - .04*t, 1.010, -.08 + .014*t);
    loops.matrix.premultiply(bow.multiplyMatrices(belt.matrix,waist));
    loops.matrixWorldNeedsUpdate = true;
    bag.matrix.premultiply(bind);
    bag.matrixWorldNeedsUpdate = true;
  };
  hip.add(bag,loops);

  // Skeletons are per actor, but geometry and inverse bind arrays are
  // shared with the unaltered GLB used by clip grounding.
  const skeletons = new Map(), originals = new Map();
  for (const name of ['LOD0','LOD1','LOD2']) {
    const mesh = h.parts[name], sk = mesh?.skeleton;
    if (!sk) continue;
    if (!skeletons.has(sk)) {
      skeletons.set(sk, { bones:sk.bones, boneInverses:sk.boneInverses, boneMatrices:sk.boneMatrices });
      sk.bones = [...sk.bones, bag, loops];
      sk.boneInverses = [...sk.boneInverses, inverse, inverse];
      sk.boneMatrices = new Float32Array(16 * sk.bones.length);
    }
    originals.set(mesh,mesh.geometry);
    mesh.geometry = caseSkin(mesh.geometry,pelvis,sk.bones.length - 2,id,local,name !== 'LOD0');
  }
  return () => {
    bag.removeFromParent();
    loops.removeFromParent();
    for (const [mesh,geometry] of originals) {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    for (const [sk,original] of skeletons) {
      sk.dispose();
      Object.assign(sk,original);
    }
  };
}
