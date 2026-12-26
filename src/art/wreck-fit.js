/** Settle a placed wreck once its original hull has been measured. */
import * as THREE from 'three';
import { LIFT } from './pavement/road-mesh.js';
import { armourWreck } from './armour-wreck.js';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

// On the overturned open Horch the windscreen hinges back and the two
// hood sticks fold forwards until they rest at bonnet height. Bend only
// this instance, in chassis space, with the same stops for both LODs.
const bonnet = 1.364;

function fold(lod, level, free) {
  lod.updateWorldMatrix(true, true);
  const chassis = lod.matrixWorld.clone().invert(), point = new THREE.Vector3();
  lod.traverse(o => {
    if (!o.isMesh) return;
    if (/^veh:tar(_halo)?$/.test(o.material.name)) {
      o.visible = false; // melted rubber lies on the road, never on an inverted chassis
      return;
    }
    const g = o.geometry, p = g.attributes.position;
    const world = new THREE.Matrix4().multiplyMatrices(chassis, o.matrixWorld);
    const local = world.clone().invert();
    let pos;
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(p, i).applyMatrix4(world);
      if (level===2 && point.z>.96 && point.y>1.15) {
        // LOD2 loses the 19 mm raised crest of the radiator. Keep
        // its bearing plane fixed rather than lifting the whole car.
        point.y = Math.min(bonnet, point.y + .019*THREE.MathUtils.smoothstep(point.y,1.15,1.34));
      } else {
        const rear = point.z < -1.45;
        if (!rear && (point.z < .5 || point.z > .8)) continue;
        const hinge = rear ? 1.01 : 1.24;
        if (point.y <= hinge) continue;
        const t = point.y - hinge;
        const rise = rear ? .353 : .31;
        point.z += (rear ? 1 : -1) * t * Math.sqrt(1 - rise*rise);
        point.y = Math.min(bonnet, hinge + rise*t);
      }
      point.applyMatrix4(local);
      if (!pos) {
        pos = new THREE.BufferAttribute(new Float32Array(p.count*3), 3);
        // meshopt interleaves 3 x u16 positions with a padding word.
        for (let j = 0; j < p.count; j++) pos.setXYZ(j,p.getX(j),p.getY(j),p.getZ(j));
      }
      pos.setXYZ(i,point.x,point.y,point.z);
    }
    if (!pos) return;
    const bent = g.clone();
    bent.setAttribute('position',pos);
    bent.deleteAttribute('normal');
    bent.computeVertexNormals();
    bent.computeBoundingBox();
    bent.computeBoundingSphere();
    setGameplayGeometry(bent,gameplayGeometry(g));
    o.geometry = bent;
    free.push(bent);
  });
}

const shadows = new WeakMap();

/** These are stationary so the camera never has to scan the map for them. */
export function wreckShadows(world) { return shadows.get(world); }

export function settleStaticWreck(wreck, holder, flip, world, def) {
  const shell = armourWreck(wreck?.model);
  if (!shell && wreck?.meta?.group !== 'cars_moto') return;
  if (world.roads?.covers(def.x,def.z)) holder.position.y += LIFT;
  if (flip && wreck.model === 'horch901_burnt') {
    const free = [];
    for (const [level,lod] of wreck.lods) fold(lod,level,free);
    flip.position.y = bonnet - .0004;
    const release = wreck.dispose;
    wreck.dispose = () => {
      release?.();
      for (const g of free) g.dispose();
    };
  }
  const dims = wreck.meta.dims, scale = holder.scale.x;
  const p = holder.getWorldPosition(new THREE.Vector3());
  const dx = Math.cos(def.rot || 0), dz = Math.sin(def.rot || 0);
  const group = shadows.get(world) || [];
  shadows.set(world,group);
  if (shell) {
    // The model carries 27 mm of sink for a moving chassis. The parked
    // examples stand on level ground. Seat the rims just below the sand.
    holder.position.y += (wreck.model.startsWith('sdkfz231') ? .015 : .023)*scale;
    const y=p.y+.009;
    group.push([p.x,y,p.z,dx,dz,dims.length*scale*1.29,dims.width*scale*1.5,.72]);
    wreck.lods.get(0)?.traverse(o => {
      if (!/^wheel_(?:[RL]\d|F[LR])$/.test(o.name)) return;
      o.getWorldPosition(p);
      group.push([p.x,y,p.z,dx,dz,.98*scale,.63*scale,.76]);
    });
    return;
  }
  group.push([p.x,p.y+.011,p.z,dx,dz,dims.length*scale*1.28,dims.width*scale*1.39,flip ? .82 : .58]);
  if (flip) return;
  const y = p.y+.009;
  wreck.lods.get(0)?.traverse(o => {
    if (!/^wheel_[fr][lr]$/.test(o.name)) return;
    o.getWorldPosition(p);
    group.push([p.x,y,p.z,dx,dz,.67*scale,.53*scale,.74]);
  });
}
