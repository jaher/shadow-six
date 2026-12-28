import * as THREE from 'three';
import { assert, test, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { RoadIndex, normalizeRoadNetwork } from '../../src/world/roads.js';
import { parisFreight } from '../../src/art/freight-paris.js';

test('Paris: the Parvis case and watch post loads meet the paving and their supporting battens', () => {
  const roads = new RoadIndex(normalizeRoadNetwork(getMission('m15')), 440, 240);
  const freight = parisFreight({ roads }), group = new THREE.Group();
  freight.post(group, 383.2,136.5,.28,'parvis');
  freight.post(group, 204,65,.35,'kerb');
  freight.post(group, 233,84,-.2,'watch');
  freight.post(group, 190,118,.05,'lawn');
  group.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), up = new THREE.Vector3(0,1,0), point = new THREE.Vector3();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,100);
  for (const ppm of [100,20]) {
    camera.zoom = ppm / 270;
    camera.updateProjectionMatrix();
    freight.frame(camera);
    for (const [index,post] of group.children.entries()) {
      const mesh = post.children[0], p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
        const feet = point.y-post.position.y;
        assert.ok(feet >= -1e-6);
        if (feet < .002) near(freight.ground(point.x,point.z),post.position.y);
      }
      if (index === 0) {
        near(post.position.y,.057);
        continue;
      }
      const lawn = index === 3;
      for (const y of lawn ? [.47,.94] : [.72]) {
        for (const x of lawn ? [-.216,.216] : [-.202,.202]) for (const z of [-.12,.12]) {
          for (const sign of [-1,1]) {
            point.set(x,y-.002*sign,z).applyMatrix4(mesh.matrixWorld);
            ray.set(point,up.set(0,sign,0));
            const hit = ray.intersectObject(mesh,false)[0];
            assert.ok(hit);
            near(hit.point.y, post.position.y+y,.00001);
          }
        }
      }
    }
  }
  freight.dispose();
});
