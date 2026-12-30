// Resolve the surface once on the closing pose, then follow the exact
// triangle while the guard moves. The cost during contact is three
// skinned vertices. A new LOD resolves on its own surface.
import { Ray, Triangle, Vector3, Vector4 } from 'three';

const skinned=new Vector4();
const a=new Vector3(), b=new Vector3(), c=new Vector3(), hit=new Vector3();
const ray=new Ray(), weights=new Vector3();

function vertex(h,mesh,i,v) {
  const {position,faceShift:s,faceTurn:t}=mesh.geometry.attributes;
  v.fromBufferAttribute(position,i);
  if (s) {
    // animateHead()'s submandibular and throat offsets, before skinning.
    const w=h.portrait.intensity.value, open=h.portrait.speech.value*t.getW(i);
    v.x+=w*.01*s.getX(i);
    v.y+=w*(.01*s.getY(i)-.0051*open);
    v.z+=w*(.01*s.getZ(i)-.0013*open);
  }
  // Four components avoid expanding a Vector3 iterable per sample.
  skinned.set(v.x,v.y,v.z,1);
  return v.copy(mesh.applyBoneTransform(i,skinned).applyMatrix4(mesh.matrixWorld));
}

function find(h,body,mark,direction,rear) {
  const height=h.info.eyeL[2];
  const p=mark.p, step=rear ? .026 : .019;
  ray.direction.copy(direction);
  const skin=[], plates=[];
  // Rest coordinates only bound the work. All intersection tests below
  // use the deformed triangles, including the fitted shirt.
  function sample(mesh) {
    const g=mesh.geometry, {position:x,_mask:mask}=g.attributes;
    const indices=g.index.array, points=new Array(x.count);
    const side=rear ? -1 : 1;
    for (let j=0;j<x.count;++j) {
      const y=height-x.getY(j);
      if (x.getX(j)*side<-.008 || Math.abs(x.getX(j))>.115 || y<.043 || y>.220 || x.getZ(j)>.122) continue;
      points[j]=vertex(h,mesh,j,new Vector3());
    }
    for (let r=0;r<indices.length;r+=3) {
      const i=indices[r],j=indices[r+1],k=indices[r+2];
      if (!(points[i] && points[j] && points[k])) continue;
      if (mask && mask.getX(i)+mask.getX(j)+mask.getX(k)>1.5) skin.push(i,j,k);
      else plates.push(points[i],points[j],points[k]);
    }
    return points;
  }
  const points=sample(body);
  for (const mesh of body.children) if (mesh.visible && mesh.name==='Shirt facing') sample(mesh);
  let last;
  for (let d=0; step+.004*d<=.055; ++d) {
    ray.origin.copy(p).addScaledVector(direction,-.06);
    ray.origin.y+=step+.004*d;
    let z=Infinity, best;
    for (let r=0;r<skin.length;r+=3) {
      const i=skin[r],j=skin[r+1],k=skin[r+2];
      if (!ray.intersectTriangle(points[i],points[j],points[k],false,hit)) continue;
      const t=ray.origin.distanceTo(hit);
      if (t>=z || t>.095 || t<.024) continue;
      z=t;
      Triangle.getBarycoord(hit,points[i],points[j],points[k],weights);
      best={geometry:body.geometry,i,j,k,weights:weights.clone(),point:new Vector3()};
    }
    if (!best) continue;
    last = best;
    let clear=true;
    ray.origin.y-=.007;
    for (let r=0;r<plates.length;r+=3) {
      if (ray.intersectTriangle(plates[r],plates[r+1],plates[r+2],false,hit) &&
          ray.origin.distanceTo(hit)<z+.002) { clear=false; break; }
    }
    if (clear) return best;
  }
  return last;
}

export function neckContact(vis,h,mark,direction,rear) {
  const p=h.parts;
  const body=p?.LOD0?.visible ? p.LOD0 : p?.LOD1?.visible ? p.LOD1 : p?.LOD2;
  if (!body?.geometry?.attributes._mask || !h.info?.eyeL) return;
  if (vis.contact?.geometry!==body.geometry) vis.contact=find(h,body,mark,direction,rear) || {geometry:body.geometry};
  const fit=vis.contact;
  if (!fit.point) return;
  const {i,j,k,weights:w,point}=fit;
  return point.copy(vertex(h,body,i,a)).multiplyScalar(w.x)
    .addScaledVector(vertex(h,body,j,b),w.y)
    .addScaledVector(vertex(h,body,k,c),w.z);
}

// Calibrate her palm once as she starts to reach. The neutral 'mouth'
// landmark can be on the lip or at the bridge of the nose, especially
// on short chins. Measure the skin under the palm and the higher thumb
// separately so the gesture can follow his head without jumping.
export function faceSupport(vis,h,mouth,forward) {
  if (vis.support!==undefined) return vis.support;
  const mesh=h.parts?.LOD0;
  const eye=h.info?.eyeL?.[2], mask=mesh?.geometry.attributes._mask;
  if (!mask || !eye) return .021;
  const p=mesh.geometry.attributes.position;
  b.set(0,1,0).cross(forward).normalize();
  c.crossVectors(forward,b);
  let z=.011;
  for (let i=0; i<p.count; i++) {
    if (Math.abs(p.getX(i))>.06 || eye-p.getY(i)<-.012 || eye-p.getY(i)>.16 || mask.getX(i)<.5) continue;
    const d=vertex(h,mesh,i,a).sub(mouth);
    const x=b.dot(d), y=c.dot(d);
    if (x<-.014 || x>.026 || y<-.018 || y>.063) continue;
    z=Math.max(z,forward.dot(d)+(y > .02 ? .0168 : .0185));
  }
  return vis.support=Math.min(z,.044);
}
