// Close-up copy of the Spy's glass prop. Preserve the original needle,
// plunger stroke, barrel and sockets. Batch nickel by its moving parent.
import { CylinderGeometry, Mesh, TorusGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildSyringe } from './syringe-prop.js';
import { softBox } from './surface.js';

let nickel, glass;
function finish(root) {
  const barrel=root.getObjectByName('syringe_barrel');
  if (!glass) {
    glass=barrel.material.clone();
    glass.userData.shared=true;
    glass.customProgramCacheKey=()=>'eye-glass';
    glass.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float edge=1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.);
        diffuseColor.a=.13+.62*edge*edge;
        #include <opaque_fragment>
      `);
    };
    nickel=root.getObjectByName('syringe_flange').material.clone();
    nickel.userData.shared=true;
    nickel.color.setHex(0x969b9d);
    nickel.roughness=.29;
    nickel.metalness=.88;
  }
  barrel.material=glass;
}

function merge(parts) {
  const g=mergeGeometries(parts);
  for(const part of parts)part.dispose();
  return g;
}

// Ink sits on the curved surface, on the visible side of the barrel.
// The eleven marks at the original stations are a single draw.
function graduations() {
  const parts=[];
  for(let j=0;j<=10;j++) {
    const major=j%5===0, sweep=major?1.12:.58;
    const mark=new CylinderGeometry(.00764,.00738,major?.00087:.00064,10,1,true,.69-.5*sweep,sweep);
    parts.push(mark.rotateX(Math.PI/2).translate(0,0,.020-j*.0037));
  }
  return merge(parts);
}

const band=(r,z)=>new TorusGeometry(r,.00036,6,22).translate(0,0,z);
function fittings(parent,moving) {
  const parts=[];
  const members=parent.children.filter(o=>o.material?.name==='syringe_nickel');
  for(const part of members) {
    part.updateMatrixWorld(true);
    part.traverse(o=>{
      if (!o.isMesh) return;
      let g=o.geometry;
      if (o.name==='syringe_flange') {
        g.dispose();
        g=softBox(.038,.0028,.0112,.00112,0,2);
      } else if (moving && g.type==='BoxGeometry' && g.parameters.height>g.parameters.width) {
        // The crossed ribs meet the disc and stopper at staggered depths.
        g.scale(1,1,1.008);
      }
      parts.push(g.applyMatrix4(o.matrixWorld));
    });
    parent.remove(part);
  }
  if (moving) parts.push(band(.00937,-.07168));
  else {
    parts.push(band(.00805,.027),band(.00805,-.027));
    for (const z of [.0304,.0317]) parts.push(band(.00417-.27*(z-.029),z));
  }
  const item=new Mesh(merge(parts),nickel);
  item.name=moving?'syringe_rod':'syringe_flange';
  parent.add(item);
}

export function eyeSyringe() {
  const root=buildSyringe();
  finish(root);
  const scale=root.getObjectByName('syringe_scale');
  scale.geometry.dispose();
  scale.geometry=graduations();
  fittings(root,false);
  fittings(root.getObjectByName('syringe_plunger'),true);
  return root;
}
