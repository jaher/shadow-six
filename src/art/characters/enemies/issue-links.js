// The original GLBs leave air between the stock, receiver and barrel.
// Fill just those gaps on the shared tactical mesh, including the fixed
// pin around which the two animated legs turn. Local units here are mm.
import { BoxGeometry, CylinderGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Centre of each sling eye in the weapon frame, metres.
export const swivel = {
  kar98k: [[.029,.005,.46],[.029,-.024,-.224]],
  mg34: [[.030,.040,.389],[.029,-.007,-.217]],
  mp40: [[.026,.043,.19],[.025,.020,-.218]],
  harpoon_gun: [[.026,.019,.362],[.024,-.004,-.146]],
};

const repairs = new WeakMap();
export function linkHardware(geometry, name) {
  if (!geometry || !['mg34','kar98k','mp40'].includes(name)) return geometry;
  if (repairs.has(geometry)) return repairs.get(geometry);
  const parts = [];
  function block(x,y,z,w,h,d) {
    parts.push(new BoxGeometry(w,h,d).translate(x,y,z));
  }
  if (name === 'mg34') {
    block(0,17,-22,39,52,79);
    block(0,65,289,17,21,96);
    block(0,13,744,34,37,31);
    parts.push(new CylinderGeometry(10,10,124,12).rotateZ(Math.PI/2).translate(0,0,744));
  } else if (name === 'kar98k') {
    block(0,13,70,29,29,234);
    block(0,34,811,14,13,18);
  } else {
    block(0,21,-3,34,25,43);
    block(0,22,187,32,24,44);
    block(0,6,-264,45,35,14);
    block(0,31,421,16,25,17);
  }
  for (const part of parts) {
    part.scale(.001,.001,.001);
    // Reuse a neutral fitting on the weapon atlas, inset from its UV seam.
    const {uv} = part.attributes;
    for (let i=0; i<uv.count; ++i) uv.setXY(i,(18+uv.getX(i)*6)/512,(78+uv.getY(i)*6)/512);
    // The hinge stays fixed through the bipod's entire rotation.
    part.morphTargetsRelative = geometry.morphTargetsRelative;
    for (const [key, list] of Object.entries(geometry.morphAttributes)) {
      part.morphAttributes[key] = list.map(() => new Float32BufferAttribute(new Float32Array(uv.count*3),3));
    }
  }
  const g = mergeGeometries([geometry,...parts]);
  // BufferGeometryUtils validates this flag but does not transfer it.
  g.morphTargetsRelative = geometry.morphTargetsRelative;
  repairs.set(geometry,g);
  geometry.addEventListener('dispose', () => { g.dispose(); repairs.delete(geometry); });
  return g;
}
