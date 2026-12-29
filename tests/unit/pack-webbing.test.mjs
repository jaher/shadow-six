// Check the fitted body with its actual compact and portrait assemblies.
// The arms can cross a thin brace even when the pack clears both sleeves.
import { Box3, BufferGeometry, Matrix4, Vector2, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { showPortrait } from '../../src/art/portrait.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

const wearers = ['sapper','driver','sniper','greenberet'];
const levels = ['LOD0','LOD1','LOD2','close'];

function panels(mesh) {
  const { geometry:g, skeleton:sk } = mesh;
  const { position, skinIndex, skinWeight } = g.attributes;
  const roots = skinIslands(g), spine = sk.bones.findIndex(b => b.name==='spine_03');
  const p = new Vector3(), bounds = new Map();
  for (let i = 0; i < roots.length; i++) {
    if (skinIndex.getX(i) !== spine || skinWeight.getX(i)<.999) continue;
    if (!bounds.has(roots[i])) bounds.set(roots[i],new Box3());
    bounds.get(roots[i]).expandByPoint(p.fromBufferAttribute(position,i));
  }
  // Each support is one continuous strip behind the shoulder joint.
  const braces = [...bounds].filter(([,b]) => b.max.z < 0 && b.max.y-b.min.y>.28 && b.max.x-b.min.x<.08);
  assert.equal(braces.length,2);
  const left = [], right = [], arms = [], coat = [];
  const index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const vertex = index[i], bone = sk.bones[skinIndex.getX(vertex)].name;
    const part = roots[vertex];
    const side = part === braces[0][0] ? left : part === braces[1][0] ? right :
      /arm|hand|thumb|index|middle|ring|pinky|Head/.test(bone) ? arms : coat;
    side.push(...index.subarray(i,i+3));
  }
  return { left,right,arms,coat };
}

// A tucked end can still show when the shoulders roll forward. Test
// both rings of each strip after the actual portrait subdivision.
function closedStrip(g,indices,label) {
  const {position,normal,uv} = g.attributes;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  const u = new Vector2(), v = new Vector2(), w = new Vector2();
  const edges = new Set(), count = position.count;
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const x = indices[i], y = indices[i+1], z = indices[i+2];
    a.fromBufferAttribute(position,x);
    b.fromBufferAttribute(position,y).sub(a);
    c.fromBufferAttribute(position,z).sub(a);
    const face = b.cross(c);
    volume += face.dot(a);
    for (const k of [x,y,z]) {
      n.fromBufferAttribute(normal,k);
      assert.ok(Math.abs(n.length()-1)<.02 && face.dot(n)>0,label+' reversed normal');
    }
    u.fromBufferAttribute(uv,x);
    v.fromBufferAttribute(uv,y).sub(u);
    w.fromBufferAttribute(uv,z).sub(u);
    assert.ok(Math.abs(v.cross(w))>1e-10,label+' collapsed atlas triangle');
    edges.add(x*count+y);
    edges.add(y*count+z);
    edges.add(z*count+x);
  }
  assert.ok(volume>0,label+' inside out');
  assert.equal(edges.size,indices.length,label+' duplicate directed edge');
  for (const edge of edges) {
    const reverse = (edge%count)*count+Math.floor(edge/count);
    assert.ok(edges.has(reverse),label+' open end');
  }
}

test('each padded brace is closed and carries woven UVs at every detail level', async () => {
  await eachCast(wearers,async (actor,id) => {
    const h = await actor(id);
    for (const level of levels) {
      const near = level==='close', name = near ? 'LOD0' : level;
      h.setLOD(name);
      const mesh = h.parts[name], base = mesh.geometry, label = id+' '+level;
      if (near) showPortrait(h,id,true);
      const { left,right } = panels(mesh);
      closedStrip(mesh.geometry,left,label);
      closedStrip(mesh.geometry,right,label);
      if (near) assert.ok(mesh.geometry.attributes.position.count > base.attributes.position.count,label+' subdivision');
      else assert.equal(base.userData.wearerVertices,Math.min(...left,...right),label+' grip vertex range');
    }
  });
});

function supports(mesh,pack) {
  const { left,right,arms,coat } = panels(mesh);
  const pts = mesh.geometry.attributes.position.clone(), p = new Vector3();
  const tree = list => new MeshBVH(new BufferGeometry().setAttribute('position',pts).setIndex(list));
  const tapes = [tree(left),tree(right)], skin = tree(coat), sleeves = tree(arms);
  const bag = new MeshBVH(pack.geometry.clone());
  const vertices = tapes.map(t=>new Set(t.geometry.index.array));
  const frame = new Matrix4(), identity = new Matrix4(), predicate = {intersectsTriangles:(a,b)=>a.intersectsTriangle(b)};
  const check = label => {
    frame.copy(pack.matrixWorld).invert().multiply(mesh.matrixWorld);
    for (let i = 0; i < pts.count; i++) {
      mesh.getVertexPosition(i,p).applyMatrix4(frame);
      pts.setXYZ(i,p.x,p.y,p.z);
    }
    skin.refit();
    sleeves.refit();
    for (const [side,tape] of tapes.entries()) {
      tape.refit();
      assert.ok(tape.bvhcast(skin,identity,predicate),label+' detached from coat');
      assert.ok(!tape.bvhcast(bag,identity,predicate),label+' through pack');
      assert.ok(!tape.bvhcast(sleeves,identity,predicate),label+' through arm');
      const gap = [Infinity,Infinity,Infinity];
      for (const i of vertices[side]) {
        p.fromBufferAttribute(pts,i);
        const band = p.y < -.01 ? 0 : p.y < .1 ? 1 : 2;
        gap[band] = Math.min(gap[band],bag.closestPointToPoint(p).distance);
      }
      assert.ok(Math.max(...gap) < .004,label+' gap along the load tape '+gap);
    }
  };
  function fall(label) {
    for (const strip of vertices) for (const i of strip) {
      mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
      assert.ok(p.y >= 0,label+' brace below ground');
    }
  }
  return { check,fall };
}

test('two padded braces connect the yoke to the pack at three heights through zoom and motion',async () => {
  await eachCast(wearers,async (actor,id) => {
    const h = await actor(id);
    for (const level of levels) {
      const near = level === 'close', name = near ? 'LOD0' : level;
      h.setLOD(name);
      if (near) showPortrait(h,id,true);
      const {check,fall} = supports(h.parts[name],(near ? h.portrait : h.uniform).kit[0]);
      for (const [action,t] of Object.entries({idle:.1,run:.47,go_prone:.6,crawl:.2,get_up:.4,aim:.2,reload:.36})) {
        const a = h.setAnim(action,{fade:0,loop:false});
        a.paused = true;
        a.time = t*a.getClip().duration;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        check([id,level,action].join(' '));
      }
      // The survivor gets up from the held end of the fall. An
      // isolated stand_up pose misses the low point of this blend.
      for (const [name,duration,fade] of [['idle',.25,0],['die',1.8,.08],['stand_up',1.2,.45]]) {
        const timeScale = name==='stand_up' ? h.clip(name).duration/duration : 1;
        const a = h.setAnim(name,{fade,timeScale,loop:false});
        a.paused = false;
        for (let j = 0; j < duration*60; j++) {
          h.update(1/60);
          h.object.updateMatrixWorld(true);
          fall([id,level,name,j].join(' '));
        }
      }
    }
  });
});
