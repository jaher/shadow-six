/** Render-only, unmeasured supplies in mission scenery. Keep one indexed
 * batch per finish. Blocking structures still come from the mission. */
import * as THREE from 'three';
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';
import { appendCask } from './freight-cask.js';
import { drum } from './freight-drums.js';

export class DepotLoads {
  constructor() {
    this.steel = new Freight();
    this.timber = new Freight();
  }

  /** Floor coordinates name the axis for a standing drum, or the centre
   * of the two contact hoops on a rolling drum. */
  drum(x, z, paint, yaw, { y = 0, height = .88, lying = false } = {}) {
    const transform = new THREE.Matrix4().makeRotationY(yaw);
    if (lying) transform.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    transform.scale(new THREE.Vector3(1, height / .88, 1));
    transform.setPosition(x, lying ? y + .292 : y, z);
    if (lying) transform.multiply(new THREE.Matrix4().makeTranslation(0, -.44, 0));
    drum(this.steel, transform, paint, 32);
  }

  cases(boxes, rand) {
    appendCases(this.timber, boxes, rand);
  }

  cask(x, z, radius, height, phase) {
    appendCask(this.timber, this.timber, x, z, radius, height, phase);
  }

  attach(parent, name, iron) {
    function add(batch, finish, override) {
      if (!batch.index.length) return;
      const mesh = new THREE.Mesh(batch.geometry(), override ?? freightFinish(finish));
      mesh.name = name + ':' + finish;
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
    add(this.steel, 'drum', iron);
    add(this.timber, 'fir');
  }
}
