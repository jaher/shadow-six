// Padded braces sewn into the original shoulder yoke. Pack and yoke
// both use the spine bind frame. Support the two load tapes without
// moving the pack, its hardware, or the stock attached to it.
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { packFrame } from './pack-fit.js';

// Centre of an uninterrupted run of webbing in each wearer's atlas.
const canvas = {
  greenberet: [.936,.811], sapper: [.793,.135],
  driver: [.282,.199], sniper: [.534,.111],
};

// Height, outside and inside face, half width and offset in mm relative
// to the padded face of the haversack. Tuck both ends into the coat.
const rails = [
  [-91,-6,12,11,56], [-73,-48,1,15,60], [-44,-58.6,-14,14,64],
  [-20,-59,-23,18,64], [13,-60,-29,18,64], [52,-61,-32,18,64],
  [97,-61.5,-32,18,64], [121,-61.5,-32,17,64], [149,-65,-28,16,62],
  [163,-65,-24,14,54], [178,-54,-16,13,46], [190,-42,-8,13,43],
  [201,-24,-2,12,44], [204,-8,8,10,44],
];
// A shorter lower return clears the right side of the Sniper's back
// in the blended blast fall. Keep the flat seat above it unchanged.
const short = [
  [-91,-6,12,11,56], [-65,-28,2,15,56], [-39,-44,-12,15,57],
  [-12,-58.4,-21,14,60], ...rails.slice(4),
];
const corners = [[-.77,0],[.77,0],[1,.19],[1,.82],[.77,1],[-.77,1],[-1,.82],[-1,.19]];
const narrow = [[-.91,0],[.91,0],[.91,1],[-.91,1]];

function braces(src,frame,spine,id,compact) {
  const edge = compact ? narrow : corners;
  const pattern = id === 'sniper' ? short : rails;
  const lower = id === 'sniper' ? 3 : 2;
  const path = compact ? [0,lower,4,7,9,12,13].map(i=>pattern[i]) : pattern;
  const n = edge.length, size = n*path.length*2;
  const extra = new BufferGeometry(), indices = [], p = new Vector3();
  for (const [name,a] of Object.entries(src.attributes)) {
    const buffer = new BufferAttribute(new a.array.constructor(size*a.itemSize),a.itemSize,a.normalized);
    buffer.gpuType = a.gpuType;
    extra.setAttribute(name,buffer);
  }
  const { position, normal, uv, skinWeight, skinIndex } = extra.attributes;
  const [u,v] = canvas[id];
  let i = 0;
  for (const sign of [-1,1]) for (let j = 0; j < path.length; j++) {
    const [y,outer,inner,width,offset] = path[j];
    const lower = path[Math.max(j-1,0)], upper = path[Math.min(j+1,path.length-1)];
    for (let k = 0; k < n; k++, i++) {
      const [x,t] = edge[k], z = outer+(inner-outer)*t;
      p.set(sign*offset+x*width,y,z).multiplyScalar(.001).applyMatrix4(frame);
      position.setXYZ(i,p.x,p.y,p.z);
      const face = t < .5 ? 1 : 2;
      const slope = (upper[face]-lower[face])/(upper[0]-lower[0]);
      // The coarse strip has a single corner between the broad face
      // and the edge. Both share its normal.
      const side = !compact && (t===0 || t===1) ? .18 : 1;
      p.set(x*side,slope*(1-2*t),2*t-1).normalize();
      if (j===0 || j===path.length-1) {
        // The outer face already turns towards the cap. Bisect the
        // steeper angle on the inside and ease the outer edge.
        p.y += (j===0 ? -1 : 1)*(t>.5 ? 1 : .25);
        p.normalize();
      }
      normal.setXYZ(i,p.x,p.y,p.z);
      // Carry the weave around the thickness. Each end and side
      // needs area in the atlas, including its subdivided triangles.
      uv.setXY(i,u+x*.0015+(t-.5)*.0005,v+.00225*Math.cos(j*1.8)+(t-.5)*.0015);
      skinIndex.setX(i,spine);
      skinWeight.setX(i,1);
      if (j) {
        const next = k === n-1 ? i-n+1 : i+1;
        indices.push(i-n,i,next-n,next-n,i,next);
      }
    }
  }
  // The lower and upper rings face opposite ways. Share the boundary
  // vertices so the portrait mesh rounds the sewn ends without cracks.
  const count = n*path.length;
  for (let start = 0; start < size; start += count) {
    const end = start+count-n;
    for (let j = 0, k = n-1; j+1 < k; ++j, --k) {
      indices.push(start+j,start+j+1,start+k, start+k,start+j+1,start+k-1);
      indices.push(end+j,end+k,end+j+1, end+k,end+k-1,end+j+1);
    }
  }
  extra.setIndex(indices);
  // Grip tables address the wearer first, then the portrait midpoints.
  // Keep the original vertices and triangles in order ahead of the kit.
  const merged = mergeGeometries([src,extra]);
  merged.userData.wearerVertices = src.attributes.position.count;
  return merged;
}

export function fitBraces(h,id) {
  const frame = packFrame(h,id);
  if (!frame) return;
  const body = h.parts.LOD0, spine = body.skeleton.bones.indexOf(h.bones.spine_03);
  if (spine < 0 || !body.geometry.attributes.skinIndex) return;
  frame.premultiply(body.skeleton.boneInverses[spine].clone().invert()).premultiply(body.bindMatrix.clone().invert());
  const original = new Map();
  for (const name of ['LOD0','LOD1','LOD2']) {
    const mesh = h.parts[name];
    if (!mesh?.isSkinnedMesh || !mesh.geometry.attributes.skinWeight) continue;
    original.set(mesh,mesh.geometry);
    mesh.geometry = braces(mesh.geometry,frame,spine,id,name!=='LOD0');
  }
  return () => {
    for (const [mesh,geometry] of original) {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
  };
}
