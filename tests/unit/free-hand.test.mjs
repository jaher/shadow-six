// SLEEVE_ARC_STEPS=96 node tests/unit/run.mjs free-hand
import { readFileSync } from 'node:fs';
import { BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

const steps = Number(process.env.SLEEVE_ARC_STEPS);
function people(sample) {
  if (!steps) return sample;
  const { characters } = JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json',import.meta.url)));
  return Object.keys(characters).filter(id=>characters[id].runtime!=='dogs');
}

function contacts(mesh, idleId) {
  const { skeleton, geometry } = mesh;
  const { position, skinIndex } = geometry.attributes;
  const index = geometry.index.array, points = position.clone();
  const free = skeleton.bones.map(b=>/^(lowerarm|hand|thumb|index|middle|ring|pinky).*_l$/.test(b.name));
  // Classify by bone. On shorter models the sleeve at the bent elbow
  // can share the trousers’ bind height.
  const core = skeleton.bones.map(b=>/^(pelvis|spine_0[123]|thigh|calf|foot|ball)/.test(b.name));
  // Also measure both empty hands against the actual coat, webbing
  // and skirt. Exclude the cuff seam and tools parented to the hand.
  const hand = skeleton.bones.map(b=>/^(hand|thumb|index|middle|ring|pinky)_/.test(b.name));
  const cuff = skeleton.bones.map((b,i)=>b.name.startsWith('lowerarm') || (idleId?.startsWith('engineer') && hand[i]));
  const palm = i=>hand[skinIndex.getX(i)] && geometry.attributes._mask.getX(i)>.5;
  const moving = [], body = [];
  for (let i=0; i<index.length; i+=3) {
    const tri = index.subarray(i, i+3);
    if (idleId) {
      if (tri.some(palm)) moving.push(...tri);
      else if (tri.some(j=>position.getY(j)>=.25 && position.getY(j)<=1.58)
            && !tri.some(j=>cuff[skinIndex.getX(j)])) body.push(...tri);
    } else if (tri.every(j=>free[skinIndex.getX(j)])) moving.push(...tri);
    else if (tri.every(j=>core[skinIndex.getX(j)] && position.getY(j)<1.14)) body.push(...tri);
  }
  assert.ok(moving.length && body.length);
  const tree = faces=>new MeshBVH(new BufferGeometry().setAttribute('position',points).setIndex(faces));
  const hands = tree(moving), rest = tree(body);
  const used = new Set([...moving,...body]);
  const p = new Vector3(), frame = new Matrix4();
  return () => {
    for (const i of used) {
      mesh.getVertexPosition(i,p);
      points.setXYZ(i,p.x,p.y,p.z);
    }
    hands.refit();
    rest.refit();
    return hands.bvhcast(rest,frame,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
  };
}

test('the free hand clears the uniform and advancing knee during the prone transitions', async () => {
  const ids = people(['sniper','driver','sentry_v04','grethe_aux']);
  await eachCast(ids, async (actor,id) => {
    const h = await actor(id), crosses = contacts(h.parts.LOD0);
    for (const name of ['go_prone','get_up']) {
      const clip = h.clip(name);
      const tracks = [];
      for (const track of clip.tracks) {
        const [bone,key] = track.name.split('.');
        if (h.bones[bone]) tracks.push([h.bones[bone][key], track.createInterpolant()]);
      }
      const frames = steps ? Array.from({ length:steps+1 }, (_,i)=>i/steps)
        : name==='go_prone' ? [.04,.15,.23,.29,.35,.38,.4] : [.565,.61,.65,.72,.83,.89,.96];
      for (const t of frames) {
        for (const [dst,fn] of tracks) dst.fromArray(fn.evaluate(t*clip.duration));
        h.object.updateMatrixWorld(true);
        assert.equal(crosses(),false,id+' '+name+' at '+t);
      }
    }
  });
});


test('idle hands clear pouches, uniforms and the skirt behind the dispatch bag', async () => {
  const ids = people(['sapper','sniper','civ_tram_driver','grethe','grethe_aux','afrika_v03']);
  await eachCast(ids, async (actor,id) => {
    const h = await actor(id,'m15');
    const action = h.setAnim('idle',{fade:0,loop:false});
    if (!['idle','look_around','idle_grethe','idle_grethe_aux'].includes(action.getClip().name)) return;
    const crosses = contacts(h.parts.LOD0,id);
    action.paused = true;
    for (const t of [0,.125,.2,.245,.25,.305,.32,.333,.4,.5,.65,.75,.8,.875,.999]) {
      action.time = t*action.getClip().duration;
      h.update(1/60);
      h.object.updateMatrixWorld(true);
      assert.equal(crosses(),false,id+' at '+t);
    }
  });
});
