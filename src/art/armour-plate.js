/** Tools for forming sheet steel in the wreck's bind space. All coordinates
 * are metres. Each original mesh keeps its own transform and measurement
 * geometry, even where several wheels used to share one packed primitive. */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

const point = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
const axis = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();

export class Plate {
  constructor(mesh, fine) {
    this.mesh = mesh;
    this.fine = fine;
    this.p = [];
    this.tri = [];
    this.paint = [];
  }

  // Vertex paint stores exposure to sky, abrasion and heat. Keep the
  // masks independent of the material grain and fixed to the metal.
  add(x,y,z, light=.78, wear=0, heat=0) {
    const id = this.p.length/3;
    this.p.push(x,y,z);
    this.paint.push(~~(255*light),~~(255*wear),~~(255*heat));
    return id;
  }

  quad(a,b,c,d) {
    this.tri.push(a,b,d,b,c,d);
  }

  /** Axial profiles run from back to front, including the inner return
   * on an open pipe. Share the seam so its vertex normals meet. */
  turn(centre, dir, rings, sides, wear=.12, heat=0) {
    axis.fromArray(dir).normalize();
    if (Math.abs(axis.y) < .97) u.copy(up);
    else u.set(0,0,1);
    v.crossVectors(axis,u).normalize();
    u.crossVectors(v,axis);
    const [x,y,z] = centre;
    let prev, pole;
    for (const [d,r,shade,scuff=wear] of rings) {
      const start = this.p.length/3;
      // Cap with a fan sharing one centre. Coincident pole rings leave
      // half the cap triangles degenerate and a black normal at the seam.
      if (!r) this.add(x+d*axis.x,y+d*axis.y,z+d*axis.z,shade,scuff,heat);
      for (let k=0; k<sides; k++) {
        if (r) {
          const angle = Math.PI*2*k/sides, a = r*Math.cos(angle), b = r*Math.sin(angle);
          this.add(x+d*axis.x+a*u.x+b*v.x,y+d*axis.y+a*u.y+b*v.y,z+d*axis.z+a*u.z+b*v.z,shade,scuff,heat);
        }
        if (prev !== undefined) {
          const j = (k+1)%sides;
          if (pole) this.tri.push(prev,start+j,start+k);
          else if (!r) this.tri.push(prev+k,prev+j,start);
          else this.quad(prev+k,prev+j,start+j,start+k);
        }
      }
      prev = start;
      pole = !r;
    }
  }

  rod(a,b,r,shade=.75, count=8) {
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
    this.turn(a,[dx,dy,dz],[[0,r,shade],[Math.hypot(dx,dy,dz),r,shade]],count,.27);
  }

  stud(centre,dir,r,h,shade=.85) {
    this.turn(centre,dir,[[-.004,r,.38],[h*.72,r,shade],[h,r*.78,.97],[h,0,shade]],8,.48);
  }

  /** A folded plate between two end sections. The section runs counter-
   * clockwise when seen from the positive end. Split caps from sides. */
  extrusion(a,b,light=.72, wear=0, heat=.16) {
    const n = a.length, j = this.p.length/3;
    for (let i=0; i<n; i++) {
      const m = (i+1)%n;
      this.add(...a[i],light,wear,heat);
      this.add(...b[i],light,wear,heat);
      this.add(...b[m],light,wear,heat);
      this.add(...a[m],light,wear,heat);
      const k = j+i*4;
      this.quad(k,k+3,k+2,k+1);
    }
    const base = this.p.length/3;
    for (const p of a) this.add(...p,light,wear,heat);
    for (const p of b) this.add(...p,light,wear,heat);
    for (let i=2; i<n; i++) {
      this.tri.push(base,base+i,base+i-1,base+n,base+n+i-1,base+n+i);
    }
  }

  block(x,y,z,w,h,d,shade,wear,heat) {
    const face = s => [[x-w,y-h,s],[x+w,y-h,s],[x+w,y+h,s],[x-w,y+h,s]];
    this.extrusion(face(z-d),face(z+d),shade,wear,heat);
  }

  /** Decode in world units before bending. A cut works on triangles,
   * avoiding quantization overflow or accidental gaps across UV islands. */
  original(shape, cut, space) {
    const o=this.mesh, g=o.geometry, attr=g.attributes.position, idx=g.index.array;
    const matrix = space ? space.clone().invert().multiply(o.matrixWorld) : o.matrixWorld;
    for (let i=0; i<attr.count; i++) {
      point.fromBufferAttribute(attr,i).applyMatrix4(matrix);
      const tone = shape?.(point);
      this.add(point.x,point.y,point.z,tone);
    }
    for (let i=0; i<idx.length; i+=3) {
      const a=idx[i], b=idx[i+1], c=idx[i+2];
      if (!cut || !cut(a,b,c)) this.tri.push(a,b,c);
    }
  }

  install(material, space) {
    const g = new THREE.BufferGeometry(), o = this.mesh;
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Uint8BufferAttribute(this.paint,3,true));
    g.setIndex(this.tri);
    g.computeVertexNormals();
    const toNode = o.matrixWorld.clone().invert();
    g.applyMatrix4(space ? toNode.multiply(space) : toNode);
    setGameplayGeometry(g,gameplayGeometry(o.geometry));
    o.geometry = g;
    o.material = material;
  }
}
