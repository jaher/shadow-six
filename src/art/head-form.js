// Refine the parts of a head which most affect its outline. Preserve the
// existing body mesh, skinning, UV islands and draw call. Use metres for geometry.
import * as THREE from 'three';
import { sculptHead, profile } from './facial-relief.js';
import { blendJoints, curvedMesh } from './curved-mesh.js';
import { spectacles } from './spectacles.js';
import { neckband } from './neckband.js';

const { abs, max, min }=Math;
const mounted=new WeakMap(), forms=new WeakMap();

// Round only the outer rim of the existing ears. Keep the fold, canal,
// lobe, scalp attachment and each side's original UVs and skin weights.
// Weld the smoothing stencil across UV splits without welding the atlas.
function softenRim(g,tri,eyeY,peaks) {
  const p=g.attributes.position;
  const map=new Map(), points=[], ids=new Int32Array(p.count).fill(-1);
  const smooth=THREE.MathUtils.smoothstep;
  for (let i=0;i<p.count;i++) {
    if (g.attributes._mask.getX(i)<.5) continue;
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const side=+(x>0), peak=peaks[side];
    if (!peak || abs(x)<peak-.025 || z<.012 || z>.077 || abs(y-eyeY+.01)>.05) continue;
    const key=x+','+y+','+z;
    if (!map.has(key)) {
      const pos=new THREE.Vector3(x,y,z);
      const w=smooth(abs(x)-peak,-.018,-.006);
      const upper=smooth(y-eyeY,-.024,.002);
      map.set(key,points.length);
      points.push({pos, next:pos.clone(), ring:new Set(), w:w*(.17+.63*upper)});
    }
    ids[i]=map.get(key);
  }
  for (let i=0;i<tri.length;i+=3) {
    // Almost every triangle belongs to the body. Skip it before a
    // negative array lookup takes the string-property path.
    const x=ids[tri[i]];
    if (x<0) continue;
    const y=ids[tri[i+1]], z=ids[tri[i+2]];
    if (y<0 || z<0) continue;
    const a=points[x], b=points[y], c=points[z];
    a.ring.add(b).add(c);
    b.ring.add(c).add(a);
    c.ring.add(a).add(b);
  }
  const d=new THREE.Vector3();
  for (let k=0;k<5;k++) {
    for (const a of points) {
      if (!a.w || a.ring.size<3) continue;
      a.next.setScalar(0);
      for (const other of a.ring) a.next.add(other.pos);
      a.next.multiplyScalar(1/a.ring.size);
      d.subVectors(a.next,a.pos).clampLength(0,.00068);
      a.next.copy(a.pos).addScaledVector(d,a.w);
    }
    for (const a of points) a.pos.copy(a.next);
  }
  for (let i=0;i<p.count;i++) {
    if (ids[i]<0) continue;
    const a=points[ids[i]].pos;
    p.setXYZ(i,a.x,a.y,a.z);
  }
}

function refine(source,eye,id,sparse) {
  const {position:p,normal:n,_mask:mask}=source.attributes;
  if (!source.index || !mask || mask.itemSize<4 || !n) return source;
  const eyeY=1000*eye[2], eyeZ=-1000*eye[1];
  const peaks=[0,0];
  for (let i=0;i<p.count;i++) {
    if (mask.getX(i)<.5 || abs(p.getY(i)-eye[2]+.019)>.037 || p.getZ(i)<.022 || p.getZ(i)>.063) continue;
    const x=p.getX(i);
    if (abs(x)>.068 && abs(x)<.115) peaks[+(x>0)]=max(peaks[+(x>0)],abs(x));
  }
  // Split only triangles touching the nose, lip or ear. Split the
  // neighbouring triangles on their shared edge to avoid T junctions.
  const marked=new Uint8Array(p.count);
  for (let i=0;i<p.count;i++) {
    if (mask.getX(i)<.5) continue;
    const x=p.getX(i), z=p.getZ(i), peak=peaks[+(x>0)];
    if (peak && abs(x)>peak-.021 && z>.019 && z<.071 && abs(p.getY(i)-eye[2]+.016)<.038) marked[i]=1;
    if (abs(x)>.055) continue;
    const y=p.getY(i)*1000-eyeY;
    const forward=z*1000-eyeZ;
    const lids=abs(abs(x)-abs(eye[0]))<.019 && abs(y)<13;
    const muzzle=abs(x)<.03 && y<4 && y> -92;
    if ((forward>7 && muzzle) || (forward> -6 && lids)) marked[i]=1;
  }
  // Under crowd pressure a small extra part can still use its full
  // pressure fit. Number edges in the order used by curvedMesh, but
  // allocate vertices only on the marked part and its boundary.
  const slots=sparse?.();
  if (slots) for (let i=0;i<p.count;i++) if (slots[i]) marked[i]=1;
  const tri=[], mid=new Map(), added=[], projected=[];
  function edge(a,b) {
    const split=marked[a] || marked[b];
    if (!split && !slots) return -1;
    const key=min(a,b)*p.count+max(a,b);
    if (mid.has(key)) return mid.get(key);
    if (!split) {
      mid.set(key,-1);
      return -1;
    }
    if (slots) projected.push(slots[p.count+mid.size] || 0);
    const i=p.count+added.length;
    added.push([a,b]);
    mid.set(key,i);
    return i;
  }
  const src=source.index.array;
  for (let i=0;i<src.length;i+=3) {
    const a=src[i], b=src[i+1], c=src[i+2];
    if (!slots && !marked[a] && !marked[b] && !marked[c]) { tri.push(a,b,c); continue; }
    const d=edge(a,b),e=edge(b,c),f=edge(c,a);
    if (d<0 && e<0) tri.push(a,b,c);
    else if (d<0) tri.push(a,b,e,a,e,f,f,e,c);
    else if (e<0) tri.push(a,d,f,d,b,c,d,c,f);
    else if (f<0) tri.push(a,d,c,d,b,e,d,e,c);
    else tri.push(a,d,f,d,b,e,e,c,f,d,e,f);
  }
  if (!added.length) return source;
  const count=p.count+added.length;
  const g=new THREE.BufferGeometry();
  for (const [key,attribute] of Object.entries(source.attributes)) {
    const size=attribute.itemSize;
    // The moving hands span multiple weighted joints. Rounding the
    // four lanes back into bytes can shift the fingers by 25 cm near
    // z=64 m. Keep the same normalised weights as the full body.
    if (slots && key==='skinWeight') {
      const w=new THREE.Float32BufferAttribute(new Float32Array(count*size),size);
      for (let i=0;i<p.count;i++) for (let k=0;k<size;k++) w.setComponent(i,k,attribute.getComponent(i,k));
      g.setAttribute(key,w);
      continue;
    }
    const output=new THREE.BufferAttribute(new attribute.array.constructor(count*size),size,attribute.normalized);
    if (!attribute.isInterleavedBufferAttribute) output.array.set(attribute.array);
    else for (let i=0;i<p.count;i++) for (let k=0;k<size;k++) output.setComponent(i,k,attribute.getComponent(i,k));
    g.setAttribute(key,output);
    if (key==='skinIndex' || key==='skinWeight') continue;
    for (let i=0;i<added.length;i++) {
      const [a,b]=added[i];
      for (let k=0;k<size;k++) {
        const x=attribute.getComponent(a,k);
        const value=(x+attribute.getComponent(b,k))*.5;
        output.setComponent(p.count+i,k,value);
      }
    }
  }
  const {position,skinIndex,skinWeight}=g.attributes;
  const skin=skinIndex && skinWeight && blendJoints(skinIndex,skinWeight);
  if (slots) {
    const compact=new Uint16Array(count);
    compact.set(slots.subarray(0,p.count));
    compact.set(projected,p.count);
    g.setAttribute('stockSlot',new THREE.BufferAttribute(compact,1));
  }
  g.setIndex(tri);
  const v=new THREE.Vector3(),a=v.clone(),b=v.clone(),c=v.clone();
  for (let i=0;i<added.length;i++) {
    const [j,k]=added[i];
    if (skin) skin(j,k,p.count+i);
    a.fromBufferAttribute(p,j); b.fromBufferAttribute(p,k);
    v.subVectors(b,a);
    c.fromBufferAttribute(n,j);
    a.lerp(b,.5).addScaledVector(c,-.108*v.dot(c));
    c.fromBufferAttribute(n,k);
    a.addScaledVector(c,.108*v.dot(c));
    position.setXYZ(p.count+i,a.x,a.y,a.z);
  }
  if (peaks[0] || peaks[1]) softenRim(g,tri,eye[2],peaks);
  if (id) sculptHead(g,eye,profile(source,eye,id),id,source);
  return g;
}

// Keep only the two most recent bind meshes on the CPU. A zoom cycle
// otherwise repeats subdivision, seam welding and both expression fits.
// Never retain a skeleton, uniform, material override or live GPU buffer.
const recent=new Map(), details=new WeakMap();
export function clearHeadCache() { recent.clear(); }

export function fittedHead(source, id, lift) {
  const saved=recent.get(source);
  return !!saved && saved.id===id && saved.lift===lift;
}

export function fitHead(source,eye,id,lift,prepare,sparse) {
  const saved=recent.get(source);
  if (saved && saved.lift===lift && saved.id===id && saved.sparse===!!sparse) {
    recent.delete(source);
    recent.set(source,saved);
    return saved.geometry;
  }
  let basis=source;
  if (prepare) {
    const pattern=prepare(source);
    basis=curvedMesh(pattern,lift);
    if (basis===pattern) return;
  }
  // A fly-by lasts only a few frames. Retain every authored triangle and
  // fit the same expression, eyes, jaw and skin normals on the native mesh.
  // Clone before neck or glasses fitting. Never alter the live LOD0 source.
  const geometry=lift===0 ? source.clone() : refine(basis,eye,id,sparse);
  if (lift===0) sculptHead(geometry,eye,profile(source,eye,id),id,source);
  if (geometry===source) return;
  // Fitting the shirt also tucks the coat underneath it. Do that only
  // once, even when a fresh stand is attached to another wearer's bones.
  details.set(geometry,[neckband(geometry,id,eye[2]),spectacles(geometry,eye,id)].filter(Boolean));
  recent.delete(source);
  recent.set(source,{geometry,lift,id,sparse:!!sparse});
  if (recent.size>2) recent.delete(recent.keys().next().value);
  return geometry;
}

// Release the patch before returning a subdivided mesh to its pool.
export function nearHead(mesh,eye,show,id,passing=false,sparse) {
  const active=mounted.get(mesh);
  if (active) {
    if (show) return;
    for (const item of active.items) item.removeFromParent();
    const {entry}=active;
    mesh.geometry=entry.source;
    if (--entry.refs===0) {
      if (forms.get(entry.source)===entry) forms.delete(entry.source);
      for (const part of entry.kit) part.dispose();
      if (entry.source!==entry.geometry) entry.geometry.dispose();
    }
    mounted.delete(mesh);
  } else if (show && eye) {
    const source=mesh.geometry;
    // Keep the one flying lens separate from regular near wearers of the
    // same body. A second guard can walk on screen as the camera returns.
    let entry=!passing && forms.get(source);
    if (!entry) {
      // Body subdivision in the pool already includes the face. Large
      // bodies, over-budget actors and the Paris crowd fit just the head.
      const geometry=details.has(source) ? source : fitHead(source,eye,id,passing?0:undefined,null,sparse);
      if (!geometry) return;
      const kit=mesh.isSkinnedMesh ? details.get(geometry) : [];
      entry={source,geometry,kit,refs:0};
      if (!passing) forms.set(source,entry);
    }
    entry.refs++;
    mesh.geometry=entry.geometry;
    mounted.set(mesh,{entry,items:entry.kit.map(part=>part.attach(mesh))});
  }
}

// Keep the original range of profiles. The sidewalls meet a narrower
// dorsum above the break and broaden into the wings below it.
export function shapeNose(sh) {
  sh.vertexShader='uniform vec3 features;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    vec3 facePoint=position*1000.-vec3(0.,fieldEye.y,fieldEye.z);
    float width=fieldEye.x*.033;
    if (_mask.x>.5 && abs(facePoint.x)<28. && facePoint.z>6. && facePoint.y<21. && facePoint.y> -72.) {
      float x=facePoint.x/width;
      float h=facePoint.y+features.x;
      float side=abs(x);
      float tip=exp(-dot(vec2(x/8.4,(h-7.)/6.3),vec2(x/8.4,(h-7.)/6.3)));
      float bridge=exp(-pow(abs(h-29.)/18.,2.)-x*x/45.);
      float alar=exp(-pow(abs(h-5.)/5.4,2.)-pow(abs(side-11.)/4.4,2.));
      float columella=exp(-h*h/31.-x*x/10.);
      float front=smoothstep(6.,18.,facePoint.z);
      float vault=exp(-pow(abs(h-1.8)/2.6,2.)-pow(abs(side-8.3)/3.9,2.))*(1.-smoothstep(24.,34.,facePoint.z));
      float dip=exp(-pow(abs(h-14.)/4.9,2.)-x*x/43.);
      float shift=bridge*(1.9+.58*features.z)+1.68*tip+1.77*alar+1.21*columella-1.66*vault-.46*dip;
      transformed.z+=front*.001*shift;
      transformed.x+=front*.001*(sign(x)*(1.84*alar-.37*bridge)+.34*tip);
      transformed.y+=front*.001*(.62*tip-.69*columella+.41*vault);
    }
  `);
}
