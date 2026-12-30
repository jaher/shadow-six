// Lazily decoded No. 4 pose. Convert the two measurement fields back to
// millimetres once. Keep both normal fields as packed signed bytes.
import { Float32BufferAttribute } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../engine/glb-gzip.js';

export function unpackAssembly(gltf) {
  const part=gltf.scene.getObjectByName('SniperHands'), g=part.geometry;
  const unpack=(attr,scales)=>{
    const n=scales.length, a=new Float32Array(n*attr.count);
    for(let i=0;i<attr.count;i++) for(let j=0;j<n;j++)
      a[i*n+j]=attr.getComponent(i,j)/scales[j];
    return new Float32BufferAttribute(a,n);
  };
  const {position,_cloth,_facedir}=g.attributes;
  g.setAttribute('position',unpack(position,[64,64,64]));
  g.setAttribute('cloth',unpack(_cloth,[16,16,64,16384]));
  g.setAttribute('faceDir',_facedir);
  g.deleteAttribute('_facedir');
  // Only the Spy's rotating grip carries a second pose. Recover
  // its normals once here instead of downloading a second normal set.
  if (g.attributes._carry) {
    const ready=unpack(g.attributes._carry,[64,64,64]);
    const {position:pressed,normal}=g.attributes;
    g.setAttribute('position',ready);
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    g.morphAttributes.position=[ready];
    g.morphAttributes.normal=[g.attributes.normal];
    g.setAttribute('position',pressed);
    g.setAttribute('normal',normal);
    g.deleteAttribute('_carry');
  }
  g.deleteAttribute('_cloth');
  g.boundingBox=null;
  g.boundingSphere=null;
  part.material.dispose();
  const action=gltf.scene.getObjectByName('No4'), gun=action.geometry;
  const attrs=gun.attributes;
  gun.setAttribute('position',unpack(attrs.position,[32000,32000,32000]));
  gun.setAttribute('color',attrs._steel);
  gun.setAttribute('alloy',unpack(attrs._alloy,[1024,1024]));
  gun.deleteAttribute('_steel');
  gun.deleteAttribute('_alloy');
  gun.boundingBox=gun.boundingSphere=null;
  action.material.dispose();
  return {hands:g,gun,landmarks:part.userData.landmarks};
}

export async function loadSightHands(url) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return unpackAssembly(await loader.loadAsync(url));
}
