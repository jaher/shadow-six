import { test, assert, near } from './lib.mjs';
import { winterTrackBed } from '../../src/art/terrain/track-bed.js';
import { NavGrid, T } from '../../src/world/grid.js';
import { MISSIONS } from '../../src/missions/index.js';
import { trackCentreline, bedHalf } from '../../src/missions/rail-clearance.js';

const dry = () => -4;
const track = { type: 'rail_track', points: [[6, 10], [18, 10]] };
const snow = (...structures) => ({ theater: 'snow', structures });
const bed = (def, grid = new NavGrid(24, 20), wetAt = dry) => winterTrackBed(def, grid, grid.width * 4, grid.depth * 4, wetAt);
const at = (x, z) => Math.round(z * 4) * 97 + Math.round(x * 4);

test('track bed: grade only the two unlevelled winter railways, including M04’s split line', () => {
  const found = [];
  for (const mission of MISSIONS) {
    const [w, d] = mission.size, g = new NavGrid(w, d), b = bed(mission, g);
    if (!b) continue;
    const runs = [];
    for (const s of mission.structures.filter((s) => s.type === 'rail_track')) {
      for (const points of s.segments ?? [s.points]) {
        runs.push(s.id);
        // Every triangle touching the visible ribbon must meet both
        // shoulders, including curves, welded ends and the map edge.
        const line = trackCentreline(points, 0.18);
        for (let i = 0; i < line.length; i++) {
          const [x,z] = line[i], [a,c] = line[Math.max(0, i-1)], [u,v] = line[Math.min(line.length-1, i+1)];
          const length = Math.hypot(u-a, v-c);
          for (const t of [-bedHalf(s.width), 0, bedHalf(s.width)]) {
            const fx = (x + (v-c)*t/length)*4, fz = (z - (u-a)*t/length)*4;
            if (fx < 0 || fx > w*4 || fz < 0 || fz > d*4) continue;
            for (const col of [Math.floor(fx), Math.ceil(fx)]) for (const row of [Math.floor(fz), Math.ceil(fz)]) {
              const p = col + (w*4+1)*row;
              near(b.drawY(p, 0.26), 0, 1e-9, mission.id + ' ' + s.id);
              near(b.drawY(p, -0.19), 0, 1e-9, mission.id + ' ' + s.id);
            }
          }
        }
      }
    }
    found.push([mission.id, runs]);
  }
  assert.deepEqual(found, [['m04', ['rail_main','rail_main','siding_a','siding_b']], ['m07', ['slip_rails']]]);
  assert.equal(bed(snow({ ...track, y: 1 }, { ...track, elev: 1 }, { ...track, deck: true }, { ...track, flatBed: true },
    { ...track, type: 'tram_track' }, { ...track, type: 'rail_bridge' }, { ...track, visual: false })), null);
});

test('track bed: smooth verges, elliptical ends and identical grading through overlapping runs', () => {
  const g = new NavGrid(24, 20), a = bed(snow(track), g);
  const ys = [0, 1.5, 2, 2.5, 3, 3.5, 4].map((d) => a.drawY(at(12, 10 + d), 1));
  assert.deepEqual(ys.slice(0, 2), [0, 0]);
  for (let i = 2; i < ys.length; i++) assert.ok(ys[i] > ys[i-1]);
  assert.equal(ys.at(-1), 1);
  assert.ok(a.drawY(at(3, 10), 1) < a.drawY(at(12, 13), 1), 'taper extends farther along the track');
  assert.equal(a.key, bed(snow(track, track), g).key);
  assert.notEqual(a.key, bed(snow({ ...track, points: [[6, 11], [18, 11]] }), g).key);
  assert.notEqual(a.key, bed(snow({ ...track, width: 1.2 }), g).key);
});

test('track bed: original water, shore, bridges and raised walks survive and determine cache identity', () => {
  const g = new NavGrid(24,20), k = (x) => g.idx(x*2, 20);
  const base = bed(snow(track), g);
  g.terrain[k(7)] = T.SHALLOW;
  g.terrain[k(8)] = T.WATER;
  g.bridge[k(9)] = 1;
  g.elev[k(10)] = 3;
  const layers = [g.terrain, g.bridge, g.elev, g.block], before = layers.map(a => a.slice());
  const guarded = bed(snow(track), g, (x) => x >= 14 ? -0.35 : -4);
  for (const x of [7, 8, 9, 10, 14, 15]) assert.equal(guarded.drawY(at(x, 10), -0.35), -0.35);
  near(guarded.drawY(at(12, 10), -0.19), 0);
  assert.notEqual(base.key, bed(snow(track), g).key);
  assert.notEqual(guarded.key, bed(snow(track), g).key);
  assert.deepEqual(layers, before);
});

test('track bed: draw from the graded triangles but retain every original simulation height', async () => {
  const { BufferAttribute } = await import('three');
  const { trackSurface } = await import('../../src/art/terrain/track-bed.js');
  const p = new BufferAttribute(new Float32Array(12),3);
  const game = new Float32Array([0.2,0.1,0.3,0.5]), before = game.slice();
  for (let k = 0; k < 4; k++) p.setY(k,game[k]);
  const y = trackSurface(p,{width:1,depth:1},1,1,game);
  near(y(0.25,0.25,true),0);
  p.setY(0,0); p.setY(1,0); p.setY(2,0);
  near(y(0.25,0.25),0);
  near(y(0.75,0.75),0.25);
  near(y(1,1),0.5);
  near(y(0.25,0.25,true),-(0.2*0.75*0.75+0.1*0.75*0.25+0.3*0.25*0.75+0.5*0.25*0.25));
  assert.deepEqual(game,before);
});

test('track bed: both apron triangles and their seam meet an oblique exit, protecting water and the old heights', async () => {
  const { trackApron } = await import('../../src/art/terrain/track-bed.js');
  const { apronGeometry } = await import('../../src/art/apron.js');
  const { meshSurface } = await import('../shore-seam-metric.mjs');
  const game = { heightAt: () => 0.18, fineAt: () => false, range: [0,0.18] };
  const field = {W:20,D:20,A:8}, lines = [{rail:true,points:[[20,10],[28,2]]}];
  // The underlying map is piecewise linear between its quarter-metre vertices.
  const drawY = (x,z) => Math.min(0.18,Math.max(0,Math.abs(x+z-30)-2.75)*0.06);
  const shore = {wetAt:(x,z) => x > 27 && z < 4 ? 0.3 : -4};
  const grade = trackApron(game,drawY,field,lines,shore,1);
  assert.equal(trackApron(game,null,field,lines,shore,1),game);
  assert.equal(trackApron(game,drawY,field,[],shore,1),game);
  near(grade.heightAt(27.5,2.5),0.18);
  const g = apronGeometry(field,grade.heightAt,drawY,1,grade.fineAt);
  const y = meshSurface(g.attributes.position.array,g.index.array,()=>true);
  for (let d = -5; d <= 5; d += 0.0625) near(y(20,10+d),drawY(20,10+d),1e-6);
  for (let d = 1.5; d < 7; d += 0.1) for (const a of [-1.5,0,1.5]) {
    const x = 20+(d+a)*Math.SQRT1_2, z = 10-(d-a)*Math.SQRT1_2;
    near(y(x,z),0);
    near(game.heightAt(x,z),0.18);
  }
  g.dispose();
});
