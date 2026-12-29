import { Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { buildRailTrack } from '../../src/art/kit-terrain.js';
import { NavGrid } from '../../src/world/grid.js';
import { winterTrackBed } from '../../src/art/terrain/track-bed.js';
import { winterRailFit } from '../../src/art/terrain/track-approach.js';

// The first two strips have an identical cross section at each station.
// The spike atlas starts above V=.3. Its vertices follow the two bars.
function bars(points,denseUntil) {
  const g = buildRailTrack(points,{winter:true,denseUntil}).children[2].geometry;
  const {position,normal,uv} = g.attributes;
  let end = 0, size = 0;
  while (end<uv.count && uv.getY(end)<.3) end++;
  while (uv.getX(size)===uv.getX(0)) size++;
  assert.equal(size,24);
  assert.equal(end%(2*size),0);
  return {position,normal,uv,end,size};
}

test('winter rails retain the dense profile, smooth normals, spike locations and arc length across adaptive spans', () => {
  const a = new Vector3(), b = new Vector3(), p = new Vector3();
  const v = (target,attr,i) => target.fromBufferAttribute(attr,i);
  let reduced = 0, worst = 0, turn = 0;
  for (const mission of MISSIONS.filter(m=>m.theater==='snow')) {
    for (const s of mission.structures.filter(o=>o.type==='rail_track')) {
      for (const path of s.segments ?? [s.points]) {
        const fit = winterRailFit(mission,s.id,path), points = fit?.points ?? path;
        const full = bars(points,Infinity), slim = bars(points,fit?.denseUntil);
        const {size} = full;
        if (slim.end<full.end) reduced++;
        for (const name of ['position','uv']) {
          const f = full[name], g = slim[name];
          assert.deepEqual(f.array.subarray(full.end*f.itemSize),g.array.subarray(slim.end*g.itemSize));
        }
        for (const side of [0,1]) {
          let j = side*slim.end/2;
          for (let i=side*full.end/2; i<(side+1)*full.end/2; i+=size) {
            const u = full.uv.getX(i);
            while (slim.uv.getX(j+size)<u) j+=size;
            const t = (u-slim.uv.getX(j))/(slim.uv.getX(j+size)-slim.uv.getX(j));
            assert.ok(t>=0 && t<=1);
            if (t>0 && t<1) {
              // The foot's outside normals point across the track.
              const angle = v(a,slim.normal,j).angleTo(v(b,slim.normal,j+size));
              turn = Math.max(turn,angle*180/Math.PI);
            }
            for (let k=0; k<size; k++) {
              const p0 = v(a,slim.position,j+k), p1 = v(b,slim.position,j+size+k);
              worst = Math.max(worst,p0.lerp(p1,t).distanceTo(v(p,full.position,i+k)));
              if (t===0 || t===1) {
                const n = v(a,slim.normal,j+k+t*size);
                near(n.distanceTo(v(b,full.normal,i+k)),0,1e-6);
              }
            }
          }
        }
      }
    }
  }
  assert.ok(reduced>0);
  assert.ok(worst<=.0001,'maximum surface displacement in metres '+worst);
  assert.ok(turn<=.12,'maximum turn across merged stations in degrees '+turn);
});

test('M04 switch keeps shared vertices and unit normals through the clipped stock rails', () => {
  const mission = MISSIONS.find(m=>m.id==='m04');
  const {id,points} = mission.structures.find(s=>s.id==='siding_a');
  const track = buildRailTrack(points,{mission,id,winter:true,rusty:true});
  const n = new Vector3();
  for (const mesh of track.children) {
    const g = mesh.geometry, {position,normal} = g.attributes;
    assert.ok(g.index && g.index.count>2*position.count);
    for (let i=0; i<normal.count; i++) near(n.fromBufferAttribute(normal,i).length(),1,1e-6);
  }
});

test('winter bed exposes the same vertex weights as the visual height adjustment', () => {
  const track = {type:'rail_track',points:[[4,8],[16,8]]};
  const grid = new NavGrid(20,16);
  const {weight,drawY} = winterTrackBed({theater:'snow',structures:[track]},grid,80,64,()=>-4);
  assert.ok(weight instanceof Uint8Array);
  assert.equal(weight.length,81*65);
  assert.equal(weight[32*81+40],255);
  assert.equal(weight[0],0);
  assert.ok(weight.some(v=>v>0 && v<255));
  for (let i=0; i<weight.length; i++) near(drawY(i,1),1-weight[i]/255,1e-12);
});
