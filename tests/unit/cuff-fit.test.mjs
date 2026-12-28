import { Ray, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';

// Cast outwards from the cut edge of the skin toward the folded
// sleeve. An open right elbow used to miss the cloth almost halfway
// around that ring when the soldier settled on his trigger hand.
function cuff(mesh, side) {
  const sk = mesh.skeleton, { index, attributes } = mesh.geometry;
  const { position, skinIndex, _mask } = attributes;
  const joint = name => sk.bones.findIndex(b => b.name === name+'_'+side);
  const rest = k => new Vector3().setFromMatrixPosition(sk.boneInverses[k].clone().invert());
  const forearm = joint('lowerarm'), wrist = rest(joint('hand'));
  const axis = rest(forearm).sub(wrist), size = axis.length();
  axis.normalize();
  const p = new Vector3(), layer = new Map(), ends = new Map();
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position,i).sub(wrist);
    const d = p.dot(axis);
    if (d<.64*size || d>1.38*size) continue;
    p.addScaledVector(axis,-d);
    if (p.length()>.10) continue;
    if (_mask.getX(i)<.5) layer.set(i,new Vector3());
    else if (skinIndex.getX(i)===forearm && d>.86*size) ends.set(i,new Vector3());
  }
  const cover = [];
  for (let i=0; i<index.count; i+=3) {
    const a=layer.get(index.getX(i)), b=layer.get(index.getX(i+1)), c=layer.get(index.getX(i+2));
    if (a && b && c) cover.push([a,b,c]);
  }
  assert.ok(ends.size>14 && cover.length>18, 'rolled sleeve');
  const ray = new Ray(), centre = new Vector3(), hit = new Vector3();
  return () => {
    for (const [i,point] of layer) mesh.getVertexPosition(i,point);
    centre.set(0,0,0);
    for (const [i,point] of ends) centre.add(mesh.getVertexPosition(i,point));
    centre.multiplyScalar(1/ends.size);
    let exposed=0;
    for (const point of ends.values()) {
      ray.origin.copy(point);
      ray.direction.subVectors(point,centre).normalize();
      if (!cover.some(([a,b,c])=>ray.intersectTriangle(a,b,c,false,hit) && hit.distanceTo(point)<.075)) exposed++;
    }
    return [exposed,ends.size];
  };
}

test('bent elbows stay inside the rolled sleeves', async () => {
  await eachCast(['engineer_v03','afrika_v01','prisoner_farmhand'], async (actor,id) => {
    const h=await actor(id,'m15','e9');
    const probes=['l','r'].map(side=>cuff(h.parts.LOD0,side));
    for (const [clip,count,fade] of [
      ['idle',12,0], ['go_prone',30,.08], ['crawl',22,.1], ['prone_aim',18,.1],
    ]) {
      const down = clip==='go_prone';
      h.setAnim(clip,{fade,loop:!down,timeScale:down ? h.clip(clip).duration/.5 : 1});
      for (let i=0; i<count; i++) {
        h.update(1/60);
        if (i!==count-1 && i!==Math.floor(count/2)) continue;
        h.object.updateMatrixWorld(true);
        for (const probe of probes) {
          const [exposed,total]=probe();
          assert.ok(exposed<=.10*total, [id,clip,i,exposed,total].join(' '));
        }
      }
    }
  });
});
