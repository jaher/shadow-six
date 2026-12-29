// BR 52 stationary cylinder castings. The decimated front covers are
// single triangles. Restore the same turning at both distances in the
// chassis paint batch, without touching the piston, guides or valve gear.
import { BufferAttribute, BufferGeometry, Matrix4, Triangle, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

const X = 1.08, Y = .98, Z = 3.75; // centres in the locomotive frame

// Only accept complete triangles of the turned surfaces. In particular
// the crosshead guide, drain and steam chest also enter this envelope.
const near = (a,b) => Math.abs(a-b)<.001; // GLB quantisation
function casting(x,y,z,far) {
  const d = Math.abs(z-Z);
  if (d>.681 || Math.abs(Math.abs(x)-X)>.53 || Math.abs(y-Y)>.53) return false;
  const r = Math.hypot(Math.abs(x)-X,y-Y);
  if (far) {
    // The coarse GLB has lost the straps. The two rims have been
    // reduced to irregular four- and six-triangle discs.
    return (Math.abs(d-.55)<.001 && r>.45 && r<.52) ||
      (d>.559 && d<.589 && r>.48 && r<.53) ||
      (d>.638 && d<.67 && r>.27 && r<.33);
  }
  return (near(r,.45) && near(d,.55)) || (near(r,.46) && (near(d,.28) || near(d,.32))) ||
    (near(r,.47) && (near(d,.55) || near(d,.60))) ||
    (near(r,.36) && near(d,.60)) || (near(r,.22) && near(d,.68));
}

function blend(dst, src, i, a, b, c, weights) {
  const ar = src.array, n = src.itemSize;
  for (let k = 0; k < n; ++k) {
    const x = ar[a*n+k]*weights.x+ar[b*n+k]*weights.y+ar[c*n+k]*weights.z;
    dst.array[i*n+k] = src.normalized ? Math.round(x) : x;
  }
}

// Duplicate corners per panel so that AO coordinates cannot interpolate
// between unrelated atlas islands. Sample paint and UV1 within one of
// the original triangles. UV0 wraps twice around the jacket.
function turn(g, out, stock, side, local, profile, steps, indices, start) {
  const { position, normal, uv, uv1, color } = out.attributes;
  const sample = new Vector3(), point = new Vector3(), weights = new Vector3();
  let next = start;
  for (let k = 1; k < profile.length; ++k) {
    const [za,ra] = profile[k-1], [zb,rb] = profile[k];
    const dz = zb-za, dr = rb-ra, length = Math.hypot(dz,dr);
    const z = Z+(za+zb)/2, r = (ra+rb)/2;
    const faces = stock.filter(f => f.low <= z+.055 && f.high >= z-.055);
    if (!faces.length) return 0;
    for (let j = 0; j < steps; ++j) {
      const mid = 2*Math.PI*(j+.5)/steps;
      sample.set(side*X+r*Math.cos(mid),Y+r*Math.sin(mid),z);
      let best = Infinity, face;
      for (const f of faces) {
        const dx = Math.max(0, f.minX-sample.x, sample.x-f.maxX);
        const dy = Math.max(0, f.minY-sample.y, sample.y-f.maxY);
        if (dx*dx+dy*dy >= best) continue;
        const d = f.tri.closestPointToPoint(sample,point).distanceToSquared(sample);
        if (d < best) { best = d; face = f; }
      }
      const vertex = (x,rho,s) => {
        const i = next++, angle = 2*Math.PI*s/steps;
        const u = Math.cos(angle), v = Math.sin(angle);
        point.set(side*X+rho*u,Y+rho*v,Z+x);
        const { tri, a,b,c } = face;
        tri.closestPointToPoint(point,sample);
        tri.getBarycoord(sample,weights);
        blend(uv1,g.attributes.uv1,i,a,b,c,weights);
        blend(color,g.attributes.color,i,a,b,c,weights);
        if (Math.abs(dr)>Math.abs(dz)) uv.setXY(i,rho*u/1.5,rho*v/1.5);
        else uv.setXY(i,-x/1.5,2*s/steps);
        normal.setXYZ(i,u*dz/length,v*dz/length,-dr/length);
        point.applyMatrix4(local).round();
        position.setXYZ(i,point.x,point.y,point.z);
        return i;
      };
      const a = vertex(za,ra,j), b = ra ? vertex(za,ra,j+1) : a;
      const c = vertex(zb,rb,j), d = rb ? vertex(zb,rb,j+1) : c;
      if (ra) indices.push(a,b,d);
      if (rb) indices.push(a,d,c);
    }
  }
  return next;
}

function replace(mesh, main, far) {
  const g = mesh.geometry, attrs = g.attributes, p = attrs.position;
  if (!g.index || p.count<2000 || !attrs.uv1 || !attrs.color || !attrs.normal || !attrs.uv) return;
  if (!(p.array instanceof Uint16Array) || p.normalized ||
      attrs.uv1.isInterleavedBufferAttribute || attrs.color.isInterleavedBufferAttribute) return;
  const frame = new Matrix4();
  for (let o = mesh; o !== main; o = o.parent) frame.premultiply(o.matrix);
  const v = new Vector3(), points = [];
  for (let i = 0; i < p.count; ++i) {
    v.fromBufferAttribute(p,i).applyMatrix4(frame);
    if (casting(v.x,v.y,v.z,far)) points[i] = v.clone();
  }
  const idx = g.index.array, remap = new Int32Array(p.count).fill(-1);
  const stock = [[],[]], indices = [];
  let kept = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i+1], c = idx[i+2];
    const x = points[a], y = points[b], z = points[c];
    if (x && y && z && x.x*y.x>0 && x.x*z.x>0) {
      stock[+(x.x>0)].push({a,b,c,tri:new Triangle(x,y,z),
        minX:Math.min(x.x,y.x,z.x), maxX:Math.max(x.x,y.x,z.x),
        minY:Math.min(x.y,y.y,z.y), maxY:Math.max(x.y,y.y,z.y),
        low:Math.min(x.z,y.z,z.z), high:Math.max(x.z,y.z,z.z)});
    } else {
      for (let j = i; j < i+3; ++j) {
        const old = idx[j];
        if (remap[old]<0) remap[old] = kept++;
        indices.push(remap[old]);
      }
    }
  }
  // Reject other stock, already turned meshes and changed source cuts.
  if (stock[0].length !== (far ? 26 : 348) || stock[1].length !== (far ? 24 : 348)) return;
  const steps = far ? 16 : 32;
  const half = [[.68,0],[.68,.22],[.60,.36],[.60,.47]];
  if (!far) half.push([.55,.47]);
  half.push([.55,.45]);
  if (!far) half.push([.32,.45],[.32,.46],[.28,.46],[.28,.45]);
  const profile = [...half.map(([z,r])=>[-z,r]), ...half.reverse()];
  const out = new BufferGeometry(), strips = profile.length-1;
  const count = kept + 2*steps*(4*strips-2); // one fan triangle at each end
  for (const [key,src] of Object.entries(attrs)) {
    const dst = new BufferAttribute(new src.array.constructor(count*src.itemSize),src.itemSize,src.normalized);
    // Preserve every packed component of the retained chassis exactly.
    const stride = src.isInterleavedBufferAttribute ? src.data.stride : src.itemSize;
    for (let i = 0; i < p.count; ++i) if (remap[i]>=0) {
      const j = remap[i]*src.itemSize, base = i*stride+(src.offset || 0);
      for (let k = 0; k < src.itemSize; ++k) dst.array[j+k] = src.array[base+k];
    }
    out.setAttribute(key,dst);
  }
  const local = frame.invert();
  const next = turn(g,out,stock[0],-1,local,profile,steps,indices,kept);
  if (!next || turn(g,out,stock[1],1,local,profile,steps,indices,next) !== count) return;
  out.setIndex(indices);
  setGameplayGeometry(out,gameplayGeometry(g));
  mesh.geometry = out;
  return true;
}

export function fitRailCylinders(scene, model, lod) {
  if (model !== 'loco_br52_winter') return;
  const main = scene.getObjectByName('main');
  main?.traverse(m => {
    if (m.isMesh && m.material?.name === 'kit:veh_paint') replace(m,main,lod>0);
  });
}
