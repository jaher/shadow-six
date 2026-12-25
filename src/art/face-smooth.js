// The decimator leaves a few very long triangles between the cheek and
// nose. Smooth the tangent field before curving those edges, preserving
// the fold at the lip, eyelid and nostril. Never join different UV islands
// by index, only average the normals of coincident skin positions.
import * as THREE from 'three';

export function smoothFace(source, eyeY) {
  const {position:p, normal:n, _mask:mask} = source.attributes;
  if (!source.index || !n || !mask) return source;
  const byPoint = new Map(), at = [];
  for (let i=0;i<p.count;i++) {
    if (p.getY(i)<eyeY-.135 || mask.getX(i)<.5) continue;
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const key=x+','+y+','+z;
    let v=byPoint.get(key);
    if (!v) {
      v={normal:new THREE.Vector3().fromBufferAttribute(n,i).normalize(), ring:new Set()};
      byPoint.set(key,v);
    }
    at[i]=v;
  }
  if (!byPoint.size) return source;
  const tri=source.index.array;
  for (let i=0;i<tri.length;i+=3) {
    const a=at[tri[i]], b=at[tri[i+1]], c=at[tri[i+2]];
    if (!a || !b || !c) continue;
    a.ring.add(b).add(c);
    b.ring.add(a).add(c);
    c.ring.add(a).add(b);
  }
  for (const v of byPoint.values()) {
    const mean=v.normal.clone();
    for (const other of v.ring) {
      const dot=Math.max(0,v.normal.dot(other.normal));
      mean.addScaledVector(other.normal,dot*dot);
    }
    v.blended=v.normal.clone().lerp(mean.normalize(),.63).normalize();
  }
  const normal=new THREE.Int8BufferAttribute(new Int8Array(n.count*3),3,true);
  for (let i=0;i<n.count;i++) {
    const a=at[i]?.blended;
    if (a) normal.setXYZ(i,a.x,a.y,a.z);
    else normal.setXYZ(i,n.getX(i),n.getY(i),n.getZ(i));
  }
  const result=Object.create(source);
  result.attributes={...source.attributes,normal};
  return result;
}
