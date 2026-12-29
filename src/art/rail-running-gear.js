/** Display-only suspension and tyres for the winter railway. The wheel
 * sidecars put contacts near the rails. The GLB flanges begin 787 mm
 * off centre and the actual treads begin 820 mm off centre. Keep the
 * original instance transforms and geometry for all static measurements. */
import { BufferGeometry, CatmullRomCurve3, DynamicDrawUsage, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

// Keep the authored hub, spokes, valve gear, axle and crank pins. Re-turn
// the very coarse outer tyre in axle space. Both bands keep one draw per
// wheelset and the original paint, including its baked vertex colours.
function wheel(mesh, radius, scale, far, moving) {
  const src = mesh.geometry, attrs = src.attributes, pos = attrs.position;
  const count = pos.count, steps = far ? 24 : 48, angle = 2*Math.PI/steps;
  const centre = .7125/scale, shift = .8625-centre;
  // A tyre facet touches the rail at the middle of its chord. On a
  // rolling 1.4 m driver the corners sink at most 1.51 mm at close range.
  const r = moving ? radius/Math.cos(angle/2) : radius, inner = far ? .09 : radius-.073;
  const profile = far ? [[-.075,inner],[-.075,r],[.075,r],[.075,inner]]
    : [[-.075,inner],[-.075,r+.028],[-.061,r+.028],[-.043,r],[.075,r],[.075,inner]];
  // UV0 follows the profile in metres. Duplicate the seam at an integer
  // number of revolutions. UV1 stays on the GLB's baked occlusion island.
  const total = count + 4*(profile.length-1)*(steps+1), turns = Math.round(2*Math.PI*radius);
  const widths = [0];
  for (let i=1; i<profile.length; i++) {
    const [a,b] = profile[i-1], [x,y] = profile[i];
    widths.push(widths[i-1]+Math.hypot(x-a,y-b));
  }
  const out = new BufferGeometry(), toLocal = mesh.matrix.clone().invert();
  for (const [key,a] of Object.entries(attrs)) {
    const b = new Float32BufferAttribute(total*a.itemSize,a.itemSize);
    for (let i=0; i<count; i++) for (let k=0; k<a.itemSize; k++) b.setComponent(i,k,a.getComponent(i,k));
    out.setAttribute(key,b);
  }
  const p = new Vector3(), dst = out.attributes.position, cut = new Uint8Array(count);
  const paint = [[],[]];
  for (let i=0; i<count; i++) {
    p.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrix);
    const x = Math.abs(p.x), rho = Math.hypot(p.y,p.z);
    if (rho > radius-.04) {
      cut[i] = 1;
      paint[+(p.x>0)].push({i, y:p.y/rho, z:p.z/rho});
    }
    // Leave the ends of the journals and the outboard crank pins on
    // their bearings. Only their inboard ends move with the wheel.
    if (x>.6 && x<.95) p.x -= Math.sign(p.x)*shift;
    p.applyMatrix4(toLocal);
    dst.setXYZ(i,p.x,p.y,p.z);
  }
  const indices = [], idx = src.index.array;
  for (let i=0; i<idx.length; i+=3) {
    const a = idx[i], b = idx[i+1], c = idx[i+2];
    if (!cut[a] && !cut[b] && !cut[c]) indices.push(a,b,c);
  }
  const {uv,uv1,color} = out.attributes;
  let v = count;
  for (const s of [-1,1]) {
    const rim = paint[+(s>0)];
    for (let j=0; j<=steps; j++) {
      const y = Math.cos(angle*j), z = Math.sin(angle*j);
      let source = 0, best = -Infinity;
      for (const pt of rim) {
        const dot = pt.y*y + pt.z*z;
        if (dot>best) { best = dot; source = pt.i; }
      }
      for (let k=1; k<profile.length; k++) {
        const [xa,ra] = profile[k-1], [xb,rb] = profile[k];
        const len = widths[k]-widths[k-1], next = v+2*(profile.length-1);
        if (j<steps) {
          if (s>0) indices.push(v,next,next+1,v,next+1,v+1);
          else indices.push(v,next+1,next,v,v+1,next+1);
        }
        for (let i=k-1; i<=k; i++,v++) {
          const [x,rho] = profile[i];
          p.set(s*(centre+x),rho*y,rho*z).applyMatrix4(toLocal);
          dst.setXYZ(v,p.x,p.y,p.z);
          out.attributes.normal.setXYZ(v,-s*(rb-ra)/len,y*(xb-xa)/len,z*(xb-xa)/len);
          uv.setXY(v,turns*j/steps,widths[i]);
          uv1.setXY(v,uv1.getX(source),uv1.getY(source));
          if (ra===r && rb===r) color.setXYZW(v,.123,.129,.134,1);
          else color.setXYZW(v,color.getX(source),color.getY(source),color.getZ(source),color.getW(source));
        }
      }
    }
  }
  return out.setIndex(indices);
}

function install(mesh, drawn, owned) {
  setGameplayGeometry(drawn, gameplayGeometry(mesh.geometry));
  drawn.userData.shared = true;
  mesh.geometry = drawn;
  owned.add(drawn);
}

function fit(car, owned, scale=1, shared=null) {
  const axles = [];
  for (const d of car.meta?.parts ?? []) {
    if (d.kind !== 'wheel') continue;
    const axis = {z:d.pivot[2], r:d.radius, mounts:[]};
    for (const model of car.object3d.children) for (const lod of model.children) {
      const node = lod.getObjectByName(d.node);
      if (!node) continue;
      axis.mounts.push({node, y:node.position.y});
      for (const m of node.children) if (m.isMesh) {
        m.updateMatrix();
        let g = shared?.get(m.geometry);
        if (!g) {
          g = wheel(m,axis.r,scale,lod.name.endsWith('_lod2'),!!shared);
          shared?.set(m.geometry,g);
        }
        install(m,g,owned);
      }
    }
    if (axis.mounts.length) axles.push(axis);
  }
  return axles;
}

// The side rods are a bar per pair of neighbouring cranks. Move each
// pin with its axle while the main rod's small end stays on the slide.
// Work from rest every time: the game may draw paused frames repeatedly.
function linkage(car,axles,owned) {
  const rods = [];
  for (const d of car.meta.parts ?? []) {
    if (d.kind !== 'rod_coupling' || !d.axle) continue;
    const side = d.node.slice(-2);
    const main = car.meta.parts.find(p=>p.kind === 'rod_main' && p.node.endsWith(side));
    const drive = axles.find(a=>a.z === d.axle[2]);
    for (const model of car.object3d.children) for (const lod of model.children) {
      const node = lod.getObjectByName(d.node);
      if (!node) continue;
      const rod = main && lod.getObjectByName(main.node), slide = lod.getObjectByName('xhead'+side);
      // The BR52 sidecar defines the axle on the coupling rod only.
      // Its main rod shares that orbit, with a fixed-length small end.
      if (rod && slide && drive) {
        const pitch = Math.atan2(main.small_end[1]-main.pivot[1],main.small_end[2]-main.pivot[2]);
        rods.push({node,rod,slide,drive,pitch,length:main.length});
      }
      for (const mesh of node.children) {
        if (!mesh.isMesh) continue;
        const src = mesh.geometry.attributes.position, g = mesh.geometry.clone();
        const rest = new Float32Array(3*src.count), pins = [];
        for (let i=0; i<src.count; i++) {
          const z = mesh.position.z + src.getZ(i)*mesh.scale.z;
          rest[3*i]=src.getX(i); rest[3*i+1]=src.getY(i); rest[3*i+2]=src.getZ(i);
          const station = d.axle[2] + z;
          const axis = axles.reduce((a,b) => Math.abs(station-a.z) < Math.abs(station-b.z) ? a : b);
          pins.push({i:3*i+1,axis});
        }
        const p = new Float32BufferAttribute(rest,3).setUsage(DynamicDrawUsage);
        g.setAttribute('position',p);
        g.computeBoundingSphere();
        g.boundingSphere.radius += .07/mesh.scale.y;
        install(mesh,g,owned);
        rods.push({rest,p,pins,scale:mesh.scale.y});
      }
    }
  }
  return rods;
}

function followPins(rod) {
  if (rod.slide) {
    const {node,slide,drive,pitch,length} = rod, big = rod.rod.position;
    big.y = node.position.y + drive.dy;
    big.z = node.position.z;
    const dy = slide.position.y-big.y, dz = Math.sqrt(length*length-dy*dy);
    slide.position.z = big.z+dz;
    rod.rod.rotation.x = pitch-Math.atan2(dy,dz);
    return;
  }
  const {rest,p,pins,scale} = rod;
  let changed = false;
  for (const {i,axis} of pins) {
    const yy = Math.fround(rest[i]+axis.dy/scale);
    if (p.array[i] === yy) continue;
    p.array[i] = yy;
    changed = true;
  }
  if (changed) p.needsUpdate = true;
}

/** Per-world, lazily fitted wheels. Both run-out and entering consists
 * have their own suspension. No GLB cache or part definitions are edited. */
export function trainSuspension() {
  const cache = new WeakMap(), shared = new WeakMap(), owned = new Set();
  function seat(car,at,h,slope) {
    if (car.destroyed || !car.meta) return;
    let gear = cache.get(car);
    if (!gear) {
      const axles = fit(car,owned,1,shared);
      gear = {axles, rods:linkage(car,axles,owned)};
      cache.set(car,gear);
    }
    const cs = Math.sqrt(1-slope*slope);
    for (const axle of gear.axles) {
      const {z,r} = axle;
      const u = car.object3d.position.z + cs*z + slope*r;
      // The wheel touches at the normal to the grade, not vertically
      // below the axle centre. Solve along the local suspension axis.
      const grade = (at(u+.05)-at(u-.05))/.1;
      const dy = (at(u)+r*Math.sqrt(1+grade*grade) - (h+cs*r-slope*z))/(cs-grade*slope);
      axle.dy = dy;
      for (const m of axle.mounts) m.node.position.y = m.y+dy;
    }
    for (const rod of gear.rods) followPins(rod);
  }
  return {seat, dispose() { for (const g of owned) g.dispose(); owned.clear(); }};
}

// The M04 trolley straddles a bend. Fit a chord between its axle
// stations. The two track tangents differ by just over four degrees.
function trolleyChord(points, def, scale) {
  const line = new CatmullRomCurve3(points.map(([x,z]) => new Vector3(x,0,z)));
  const c = Math.cos(def.rot), s = Math.sin(def.rot);
  function lateral(distance) {
    let lo = 0, hi = 1, p;
    for (let i=0; i<24; i++) {
      const t = (lo+hi)/2;
      p = line.getPoint(t);
      if ((p.x-def.x)*c + (p.z-def.z)*s < distance) lo=t;
      else hi=t;
    }
    return ((p.x-def.x)*s - (p.z-def.z)*c)/scale;
  }
  const a = lateral(-.7*scale), b = lateral(.7*scale);
  return {angle:Math.atan2(b-a,1.4), offset:(a+b)/2};
}

/** Hook the parked-model pass after the game's solid stamps. The body
 * must rise with the wheels, but moving the holder would also shift the
 * geometry measured on a later re-stamp. Bake only the drawing instead. */
export function parkedRailFit(mission, world, rec) {
  const trolley = mission?.id === 'm04' && rec.id === 'handcar_y' && rec.asset === 'handcar';
  const siding = mission?.id === 'e06' && /^wagon_([abc])\d+$/.exec(rec.id);
  if (!trolley && !siding) return null;
  const rail = world.structures.get('siding_'+(trolley ? 'b' : siding[1]));
  if (rail?.type !== 'rail_track') return null;
  let fitted = false;
  return () => {
    const {vis,scale} = rec, root = vis.object3d, owned = new Set();
    if (fitted || !vis.meta || vis.destroyed) return;
    fitted = true;
    const {angle,offset} = trolley ? trolleyChord(rail.def.points,world.structures.get(rec.id).def,scale)
      : {angle:0,offset:0};
    const up = ((rail.object3d?.getWorldPosition(new Vector3()).y ?? 0)+.16-root.getWorldPosition(new Vector3()).y)/scale;
    const adjust = new Matrix4().makeRotationY(angle).setPosition(offset,up,0);
    fit(vis,owned,scale);
    root.updateWorldMatrix(true,true);
    const chassis = root.matrixWorld.clone().invert(), v = new Vector3();
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      if (!owned.has(g)) install(mesh,g.clone(),owned);
      const local = new Matrix4().multiplyMatrices(chassis,mesh.matrixWorld);
      const move = local.clone().invert().multiply(adjust).multiply(local);
      const p = g.attributes.position, dst = new Float32BufferAttribute(3*p.count,3);
      for (let i=0; i<p.count; i++) {
        v.fromBufferAttribute(p,i).applyMatrix4(move);
        dst.setXYZ(i,v.x,v.y,v.z);
      }
      const drawn = mesh.geometry;
      drawn.setAttribute('position',dst);
      if (angle) drawn.attributes.normal.transformDirection(move);
      drawn.boundingBox = drawn.boundingSphere = null;
    });
    return () => { for (const g of owned) g.dispose(); };
  };
}
