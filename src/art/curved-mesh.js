// One level of tangent-plane subdivision. Preserve seams and existing vertices,
// moving only edge midpoints. No subdivision data is written into the source.
import * as THREE from 'three';

// A midpoint can inherit eight joint influences. Combine matching bone IDs
// before selecting the strongest four, then renormalise for linear skinning.
export function blendJoints(index, weight) {
  const ids = new Uint16Array(8), w = new Float32Array(8);
  return (i,j,k) => {
    let count = 0;
    for (let a=0; a<8; a++) {
      const p = a < 4 ? i : j, lane = a & 3;
      const value = weight.getComponent(p,lane);
      if (!value) continue;
      const bone = index.getComponent(p,lane);
      let b = 0;
      while (b<count && ids[b] !== bone) b++;
      if (b === count) { ids[b] = bone; w[b] = 0; count++; }
      w[b] += value;
    }
    let sum = 0;
    for (let a=0; a<Math.min(count,4); a++) {
      for (let b=a+1; b<count; b++) if (w[b]>w[a]) {
        const old = ids[a], v = w[a];
        ids[a] = ids[b]; w[a] = w[b]; ids[b] = old; w[b] = v;
      }
      sum += w[a];
    }
    for (let a=0; a<4; a++) {
      index.setComponent(k,a,a<count ? ids[a] : 0);
      weight.setComponent(k,a,a<count ? w[a]/sum : 0);
    }
  };
}

const maxIndices = 60000;
export function curvedMesh(g, maxLift = .005) {
  const src = g.attributes, count = src.position.count;
  // Consolidated boulder groups have no index. Their coincident edges still
  // produce identical positions because both copies have the same normals.
  const tri = g.index?.array ?? (count<=12000 ? Uint16Array.from({length:count},(_,i)=>i) : null);
  if (!tri || !src.normal || !tri.length || tri.length%3 || count>30000 || tri.length>maxIndices ||
      Object.values(g.morphAttributes).some(a=>a.length) || g.drawRange.start || g.drawRange.count < tri.length) return g;
  const edges = new Map(), left = new Uint32Array(tri.length), right = new Uint32Array(tri.length);
  const faces = new Uint32Array(tri.length*4);
  function midpoint(i,j) {
    const key = Math.min(i,j)*count+Math.max(i,j);
    let v = edges.get(key);
    if (v === undefined) {
      left[edges.size] = i; right[edges.size] = j;
      v = count+edges.size; edges.set(key,v);
    }
    return v;
  }
  for (let f=0; f<tri.length; f+=3) {
    const a=tri[f], b=tri[f+1], c=tri[f+2];
    const u=midpoint(a,b), v=midpoint(b,c), w=midpoint(c,a);
    faces.set([a,u,w,u,b,v,w,v,c,u,v,w],f*4);
  }
  const out = new THREE.BufferGeometry(), n = count+edges.size;
  out.setIndex(new THREE.BufferAttribute(n>65535 ? faces : new Uint16Array(faces),1));
  for (const group of g.groups) out.addGroup(group.start*4,group.count*4,group.materialIndex);
  for (const [key,attr] of Object.entries(src)) {
    const size = attr.itemSize;
    if (attr.count !== count || attr.isFloat16BufferAttribute) return g;
    if (key === 'skinWeight') {
      // Quantising four averaged influences back to bytes can leave a sum
      // other than one. That error moves a seam when the parent moves.
      const weights = new THREE.Float32BufferAttribute(new Float32Array(n*4),4);
      for (let i=0; i<count; i++) for (let lane=0; lane<4; lane++) {
        weights.setComponent(i,lane,attr.getComponent(i,lane));
      }
      out.setAttribute(key,weights);
      continue;
    }
    const data = new attr.array.constructor(n*size);
    if (attr.isInterleavedBufferAttribute) {
      // Meshopt normals are signed bytes packed into four-byte strides.
      for (let i=0; i<count; i++) for (let lane=0; lane<size; lane++) {
        data[i*size+lane] = attr.array[i*attr.data.stride+attr.offset+lane];
      }
    } else data.set(attr.array);
    const dst = new THREE.BufferAttribute(data,size,attr.normalized);
    out.setAttribute(key,dst);
    if (key === 'skinIndex') continue;
    for (let e=0; e<edges.size; e++) {
      for (let k=0; k<size; k++) {
        data[(count+e)*size+k] = (data[left[e]*size+k]+data[right[e]*size+k])*.5;
      }
    }
  }
  const {position,normal,skinIndex,skinWeight} = out.attributes;
  const skin = skinIndex && skinWeight && blendJoints(skinIndex,skinWeight);
  const a = new THREE.Vector3(), b = a.clone(), na = a.clone(), nb = a.clone(), delta = a.clone();
  for (let e=0; e<edges.size; e++) {
    const i = left[e], j = right[e], k = count+e;
    if (skin) skin(i,j,k);
    a.fromBufferAttribute(position,i); b.fromBufferAttribute(position,j);
    na.fromBufferAttribute(normal,i); nb.fromBufferAttribute(normal,j);
    delta.subVectors(b,a);
    const d = delta.length();
    // Cubic Hermite midpoint with both end tangents projected onto the
    // respective tangent planes. Limit the correction on long cliff triangles.
    const da = na.dot(delta), db = nb.dot(delta);
    delta.copy(na).multiplyScalar(-da).addScaledVector(nb,db).multiplyScalar(.125);
    delta.clampLength(0, Math.min(d*.15,maxLift));
    a.lerp(b,.5).add(delta);
    position.setXYZ(k,a.x,a.y,a.z);
    na.add(nb).normalize();
    normal.setXYZ(k,na.x,na.y,na.z);
  }
  return out;
}

// One entry per shared source, with independent budgets for people and scenery.
// Drop the derived buffers as soon as the last instance leaves the near band.
export class CurvePool {
  constructor(triangles) {
    this.remaining = triangles;
    this.assets = new Map();
    this.active = new Map();
  }

  attach(mesh, lift, build = curvedMesh) {
    if (this.active.has(mesh)) return;
    const source = mesh.geometry;
    let entry = this.assets.get(source);
    if (!entry) {
      const cost = source.index?.count ?? source.attributes.position.count;
      if (!cost || cost>maxIndices || cost>this.remaining) return;
      const geometry = build(source,lift);
      if (!geometry || geometry === source) return;
      this.remaining -= cost; // four children replace one triangle
      this.assets.set(source,entry = { geometry, cost, users:0 });
    }
    entry.users++;
    this.active.set(mesh,source);
    mesh.geometry = entry.geometry;
  }

  release(mesh) {
    const source = this.active.get(mesh);
    if (!source) return;
    const entry = this.assets.get(source);
    if (mesh.geometry === entry.geometry) mesh.geometry = source;
    this.active.delete(mesh);
    if (--entry.users === 0) {
      this.remaining += entry.cost;
      this.assets.delete(source);
      entry.geometry.dispose();
    }
  }

  clear() { for (const mesh of this.active.keys()) this.release(mesh); }
}

export const peopleCurves = new CurvePool(88000);

// Scan the static scene only on entering perspective. Instanced vegetation,
// batched scenery, animation bounds and simulation geometry stay untouched.
export class SceneryCurves extends CurvePool {
  constructor() {
    super(36000);
    this.candidates = [];
    this.box = new THREE.Box3();
    this.last = new THREE.Vector3(Infinity,0,0);
  }

  enter(scene) {
    this.clear();
    this.candidates.length = 0;
    this.last.x = Infinity;
    scene.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || !o.geometry?.attributes.position) return;
      // Refinable props own both index buffers and morph their vertices.
      // A second swap here leaves the pool holding the wrong geometry.
      if (o.geometry.attributes.coarsePoint) return;
      const rock = /^dressing:(rock|cliff)/.test(o.name) || /^dressing:rock/.test(o.material?.name);
      if (!rock && !/wheel|tyre|tire|barrel|trunk|vegBark|cylinder|pole|handle/i.test(o.name)) return;
      this.candidates.push({ mesh:o, lift:rock ? .067 : .003 });
    });
  }

  update(position) {
    if (this.last.distanceToSquared(position)<1) return;
    this.last.copy(position);
    for (const {mesh,lift} of this.candidates) {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const d = this.box.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld).distanceToPoint(position);
      if (d>15 || !mesh.visible) this.release(mesh);
      else if (d<12) this.attach(mesh,lift);
    }
  }
}
