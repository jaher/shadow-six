// The Sapper's outer sleeveless jerkin was cut by deleting triangles. Round
// only its exposed shoulder outlines before fitting the near curved surface.
// Join the two sides of a UV seam by bind position, leaving both UVs intact.
export function armholes(source) {
  const { position:p, _mask:mask, skinWeight:weight, skinIndex:joint } = source.attributes;
  if (!mask || !joint || !weight || !source.index) return source;
  const byPoint = new Map(), vertices = [];
  for (let i=0; i<p.count; i++) {
    if (mask.getX(i)+mask.getY(i)>.5 || p.getY(i)<1.26 || p.getY(i)>1.55) continue;
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const key = x+','+y+','+z;
    if (!byPoint.has(key)) {
      const bones = new Map();
      for (let k=0; k<4; k++) {
        const w = weight.getComponent(i,k);
        if (w>0) bones.set(joint.getComponent(i,k),w);
      }
      byPoint.set(key,{ x,y,z,bones, neighbours:new Set() });
    }
    vertices[i] = byPoint.get(key);
  }
  // An edge occurs twice in the interior. Only the cut edges remain.
  const tri = source.index.array;
  for (let i=0; i<tri.length; i+=3) {
    for (let j=0; j<3; j++) {
      const a = vertices[tri[i+j]], b = vertices[tri[i+(j+1)%3]];
      if (!a || !b || a===b) continue;
      if (!a.neighbours.delete(b)) a.neighbours.add(b);
      if (!b.neighbours.delete(a)) b.neighbours.add(a);
    }
  }
  const rim = [...byPoint.values()].filter(v=>v.neighbours.size>=2 && Math.abs(v.x)>.11);
  for (let step=0; step<6; step++) {
    for (const v of rim) {
      let x=0,y=0,z=0;
      // Average bone influence along the same curve, or a raised arm
      // pulls the original sawtooth outline back out of the smooth rim.
      const t=.54/v.neighbours.size;
      v.blend = new Map();
      for (const [bone,w] of v.bones) v.blend.set(bone,w*.46);
      for (const n of v.neighbours) {
        x+=n.x; y+=n.y; z+=n.z;
        for (const [bone,w] of n.bones) v.blend.set(bone,(v.blend.get(bone)||0)+w*t);
      }
      v.sx=.46*v.x+t*x;
      v.sy=.46*v.y+t*y;
      v.sz=.46*v.z+t*z;
    }
    for (const v of rim) { v.x=v.sx; v.y=v.sy; v.z=v.sz; v.bones=v.blend; }
  }
  // Temporary input to subdivision. Never mutate the shared tactical mesh.
  const position = p.clone(), skinIndex = joint.clone(), skinWeight = weight.clone();
  vertices.forEach((v,i)=>{
    if (!v.blend) return;
    const weights=[...v.bones].sort((a,b)=>b[1]-a[1]).slice(0,4);
    const sum=weights.reduce((s,t)=>s+t[1],0);
    if (!sum) return;
    position.setXYZ(i,v.x,v.y,v.z);
    for (let k=0;k<4;k++) {
      skinIndex.setComponent(i,k,weights[k]?.[0] || 0);
      skinWeight.setComponent(i,k,(weights[k]?.[1] || 0)/sum);
    }
  });
  const pattern = Object.create(source);
  pattern.attributes = { ...source.attributes, position, skinIndex, skinWeight };
  return pattern;
}
