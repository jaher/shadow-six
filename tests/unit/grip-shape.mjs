// Compare the two principal stretches of every baked skin triangle with
// the actual garment's bind coordinates. A pad can clear the stock even
// when a folded web goes nearly flat or its shading normal flips.
import { Vector3 } from 'three';
import { assert } from './lib.mjs';

export function gripShape(label, indices, position, rest, normal, scale = 1, oneHand = false) {
  const a=new Vector3(), u=a.clone(), w=a.clone(), n=a.clone(), v=a.clone();
  const stats={faces:0, collapsed:0, stretched:0, reversed:0, kinked:0};
  let area=Infinity, condition=0, facing=1;
  for (let i=0; i<indices.length; i+=3) {
    const x=indices[i], y=indices[i+1], z=indices[i+2];
    if (rest.itemSize===4 && (rest.getW(x)||rest.getW(y)||rest.getW(z))) continue;
    a.fromBufferAttribute(rest,x);
    u.fromBufferAttribute(rest,y).sub(a).multiplyScalar(scale);
    w.fromBufferAttribute(rest,z).sub(a).multiplyScalar(scale);
    const E=u.lengthSq(), F=u.dot(w), G=w.lengthSq();
    const determinant=E*G-F*F;
    assert.ok(determinant>1e-5,'degenerate reference triangle '+i);
    a.fromBufferAttribute(position,x);
    u.fromBufferAttribute(position,y).sub(a);
    w.fromBufferAttribute(position,z).sub(a);
    const trace=(G*u.lengthSq()+E*w.lengthSq()-2*F*u.dot(w))/determinant;
    n.crossVectors(u,w);
    const ratio=n.length()/Math.sqrt(determinant);
    // trace/area = k + 1/k, where k is the greater stretch divided by the lesser.
    const q=.5*trace/ratio, k=q+Math.sqrt(Math.max(0,q*q-1));
    n.normalize();
    const dot=Math.min(...[x,y,z].map(j=>n.dot(v.fromBufferAttribute(normal,j).normalize())));
    area=Math.min(area,ratio);
    condition=Math.max(condition,k);
    facing=Math.min(facing,dot);
    stats.faces++;
    if (ratio<.30)stats.collapsed++;
    if (k>4)stats.stretched++;
    if (dot<0)stats.reversed++;
    if (dot<.5)stats.kinked++;
  }
  if (process.env.GRIP_METRICS) console.log(label,stats,{area,condition,facing});
  assert.equal(stats.faces,oneHand ? 5272 : 10632,label+' entire fitted skin');
  assert.ok(area>.30,label+' triangle collapsed to '+area+' of bind area');
  assert.ok(condition<4,label+' stretch ratio '+condition);
  assert.ok(facing>.5,label+' corner normal and winding dot '+facing);
}
