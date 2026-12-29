/** Bearing geometry for the two pushable vehicles on the E06 link span.
 * The flanges run inside the rail heads. Axle height comes from the
 * running surface and not from the deck a person stands on. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dressingMaterial } from './dressing.js';

const HEAD = .16, HALF = .7175;
const TIRE = 0xadb0ae, IRON = 0x7b7570, GREASE = 0x524840, RUST = 0xa06d47;

// [radius, distance out from the rail centre, paint]. Spin around local X
// with shared normals across the seam. The web on the wagon is a shallow
// dish. Leave an aperture for the spokes and crank on the tank engine.
function turned(profile) {
  const p = [], uv = [], n = [], c = [], ix = [];
  const count = profile.length, steps = 64;
  for (let j=0;j<=steps;j++) {
    const t = j/steps, a = Math.cos(t*Math.PI*2), b = Math.sin(t*Math.PI*2);
    let d = 0;
    for (let i=0;i<count;i++) {
      const [r,x,tint] = profile[i];
      const [r0,x0] = profile[Math.max(0,i-1)], [r1,x1] = profile[Math.min(i+1,count-1)];
      d += Math.hypot(r-r0,x-x0);
      const len = Math.hypot(r1-r0,x1-x0);
      p.push(x,r*a,r*b);
      n.push((r0-r1)/len,(x1-x0)*a/len,(x1-x0)*b/len);
      new THREE.Color(tint).toArray(c,c.length);
      uv.push(d,t*2);
      if (i && j) {
        const q = j*count+i, k = q-count;
        if (r0) ix.push(k-1,q-1,q);
        if (r) ix.push(k-1,q,k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [key,data] of Object.entries({ position:p, uv, color:c, normal:n })) {
    g.setAttribute(key,new THREE.Float32BufferAttribute(data,key === 'uv' ? 2 : 3));
  }
  g.setIndex(ix);
  return g;
}

function wheel(r, loco) {
  const body = loco ? 0xbe4734 : 0x626568;
  const rim = r-.087;
  const band = [
    [rim, -.032, GREASE], [r-.012,-.061,IRON],
    [r+.017,-.061,RUST], [r+.023,-.057,IRON], [r+.023,-.049,IRON],
    [r+.004,-.042,IRON], [r,-.037,IRON], [r,-.027,TIRE], [r,.026,TIRE], [r,.053,IRON], [r-.007,.065,IRON],
    [r-.045,.065,IRON], [r-.05,.061,RUST], [r-.055,.055,body],
    [rim,.044,body], [rim-.005,.033,GREASE],
  ];
  const hub = [
    [.133,.016,body], [.12,.057,body], [.108,.072,IRON],
    [.078,.079,IRON], [.073,.086,GREASE], [.07,.107,RUST], [0,.107,IRON],
  ];
  const parts = loco ? [
    turned([...band,[rim-.005,-.024,body],band[0]]),
    turned([[0,-.044,GREASE],[.125,-.044,body],...hub]),
  ] : [
    turned([[0,-.059,GREASE],[.132,-.059,GREASE],[.23,-.026,body],
      ...band,[rim-.034,.017,body],[.264,-.004,body],[.16,.005,GREASE],...hub]),
  ];
  const part = (g,tint) => {
    const buf = new Float32Array(g.attributes.position.count*3), colour = new THREE.Color(tint);
    for (let i=0;i<buf.length;i+=3) colour.toArray(buf,i);
    g.setAttribute('color',new THREE.BufferAttribute(buf,3));
    parts.push(g);
  };
  if (loco) for (let i=0;i<14;i++) {
    const g = new THREE.CylinderGeometry(.021,.038,rim-.108,10,1,true);
    part(g.translate(0,.5*(rim+.124),0).rotateX(i*Math.PI/7),body);
  }
  // Bolt circles and crank pins turn with the wheel instead of hovering
  // above a moving disc. All wheels on a vehicle share the same mesh.
  for (let i=0;i<8;i++) {
    const a = i*Math.PI/4;
    part(new THREE.CylinderGeometry(.011,.012,.019,8).rotateZ(-Math.PI/2)
      .translate(.079,.093*Math.cos(a),.093*Math.sin(a)),i%2 ? IRON : RUST);
  }
  if (loco) part(new THREE.CylinderGeometry(.038,.041,.206,16).rotateZ(-Math.PI/2).translate(.107,.15,0),IRON);
  return mergeGeometries(parts,false);
}

function finish() {
  const steel = dressingMaterial('steel');
  const m = new THREE.MeshStandardMaterial({
    vertexColors:true, map:steel.map, roughness:.86, metalness:.38, normalScale:new THREE.Vector2(.36,.36),
    normalMap:steel.normalMap, roughnessMap:steel.roughnessMap, aoMap:steel.aoMap, aoMapIntensity:.56,
  });
  // The upper part of a wheel is tucked under the wagon. These surfaces
  // turn through the contact patch. A solid snow coating would rotate too.
  m.userData.snowCover = true;
  m.name = 'rail:rolled tyre';
  return m;
}

/** A carrier in the pushable's interpolated frame. The car is released
 * from this constraint as soon as wagonDrop reparents it to the harbour. */
export class BerthCar extends THREE.Group {
  constructor(body, rods = null) {
    super();
    this.rods = rods;
    this.radius = rods ? .55 : .50;
    this.axles = rods ? [-1.55,.05,1.65] : [-2.6,2.6];
    this.spin = new THREE.Matrix4();
    this.flip = new THREE.Matrix4().makeRotationY(Math.PI);
    this.wheels = new THREE.InstancedMesh(wheel(this.radius,!!rods),finish(),this.axles.length*2);
    this.wheels.name = 'e06:wheelsets';
    this.wheels.castShadow = this.wheels.receiveShadow = true;
    this.add(body,this.wheels);
    if (rods) this.add(rods);
    this.move(0);
  }
  move(angle) {
    let i = 0;
    for (const z of this.axles) {
      this.spin.makeRotationX(angle).setPosition(HALF,HEAD+this.radius,z);
      this.wheels.setMatrixAt(i++,this.spin);
      this.spin.multiply(this.flip).setPosition(-HALF,HEAD+this.radius,z);
      this.wheels.setMatrixAt(i++,this.spin);
    }
    this.wheels.instanceMatrix.needsUpdate = true;
    if (this.rods) this.rods.position.set(0,.15*Math.cos(angle),.15*Math.sin(angle));
  }
  updateMatrix() {
    if (this.carrier && this.parent === this.carrier) {
      const {position,rotation} = this.carrier;
      this.position.y = -position.y;
      if (this.lastZ !== position.z) {
        this.move((position.z-this.startZ)*Math.cos(rotation.y)/this.radius);
        this.lastZ = position.z;
      }
    }
    if (this.drawbar) {
      // Animated from the same pair of interpolated centres as the wheel
      // sets. Keep the coupling hanging when separated or off the bridge.
      const gap = this.engine && this.parent === this.carrier && this.engine.visible
        ? this.engine.position.z - this.carrier.position.z : Infinity;
      const lift = 1-THREE.MathUtils.smoothstep(gap,9.4,10.45);
      this.drawbar.rotation.x = -1.29*(1-lift);
      this.drawbar.scale.z = THREE.MathUtils.lerp(.69,
        THREE.MathUtils.clamp((gap-8.52)/.88,.53,1),lift);
    }
    super.updateMatrix();
  }
}
