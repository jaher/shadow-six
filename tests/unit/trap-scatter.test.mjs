import { Object3D, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { makeMock } from './vfx-stream.mjs';
import { FX } from '../../src/render/fx.js';
import { RECIPES } from '../../src/render/vfx/effects.js';
import { VFX_QUALITY } from '../../src/render/vfx/index.js';
import { ASH, MODE, ParticlePool } from '../../src/render/vfx/pool.js';

// Low snow bank like M02, with an oblique tread. The body has already
// turned a quarter turn before the delayed pressure sample is drawn.
function trip({ ground, road, paved, age=.1167, quality='low', seed=1 } = {}) {
  const subs = new Map();
  const w = { mission: { theater: 'temperate' }, listen: (k, fn) => subs.set(k,fn),
    terrain: { materialAt: () => ground }, roads: { surfaceAt: () => road } };
  const fx = new FX(w, null), v = makeMock(RECIPES,seed);
  v.quality = VFX_QUALITY[quality];
  fx.vfx = { frame(){}, dispose(){}, ambient: { entities: [], cones: [] },
    spawn(kind,pos,o) { RECIPES[kind](v,pos,o,v.rand(seed)); } };
  const seat = new Object3D(), trap = { x:30.25,z:101.4,object3d:seat };
  seat.position.set(trap.x,-.034,trap.z);
  seat.userData.paved = paved;
  seat.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(.05,1,-.03).normalize());
  const dir = new Vector3(.6,0,.8);
  const boot = { trap, dir, land:.115, sample:.1167, pad:0 };
  try {
    subs.get('trap:sprung')({ trap, victim:{ heading:Math.atan2(.6,-.8), deathTime:0, model:{ _caught:boot } } });
    w.time = .1;
    fx.frame();
    assert.equal(v.emitted.length,0);
    w.time = age;
    fx.frame();
    const count = v.emitted.length;
    fx.frame();
    assert.equal(v.emitted.length,count);
    assert.equal(fx._trips.size,0);
    assert.equal(fx.spawned,age>=.28 || paved ? 0 : 1);
    return v.emitted;
  } finally { fx.dispose(); }
}

test('Pan pressure follows the planted boot and lands on the tilted support below world zero', () => {
  const pool = new ParticlePool(64,new ShaderMaterial(),{ sorted:true });
  const wind = new Vector3(4,0,-5), p = [], camera = new PerspectiveCamera();
  try {
    for (const quality of Object.keys(VFX_QUALITY)) {
      const grains = trip({ ground:{snow:.9}, quality });
      assert.ok(grains.length>=4 && grains.length<=16);
      const sides = new Set();
      for (const g of grains) {
        assert.ok(!g.hot && !g.ambient && !g.noise && !g.wind);
        assert.equal(g.mode,MODE.SMOKE);
        assert.equal(g.ash,ASH.PRESSURE);
        assert.ok(g.s0<.05 && g.s1<.1 && g.life<.22);
        const i = pool.emit(0,g);
        let edge = 0;
        for (let j=0;j<=12;j++) {
          pool._pos(i,g.life*j/12,wind,p);
          const x = p[0]-30.25, z = p[2]-101.4;
          const lateral = .6*z-.8*x, h = p[1]+.034+.05*x-.03*z;
          assert.ok(Math.abs(lateral) > edge);
          edge = Math.abs(lateral);
          assert.ok(h>=-1e-5 && h<.08);
          if (!j) {
            sides.add(Math.sign(lateral));
            assert.ok(edge>.10 && edge<.14);
            near(h,.032,1e-5);
          }
          if (j===12) near(h,0,1e-5);
        }
      }
      assert.equal(sides.size,2);
      pool.update(.035,camera,wind);
      assert.equal(pool.mesh.geometry.instanceCount,grains.length);
      pool.update(.22,camera,wind);
      assert.equal(pool.liveCount,0);
      assert.equal(pool.geometry.instanceCount,0);
    }
  } finally { pool.dispose(); }
});

test('Loose snow, packed snow and mud part differently. No stale kick or debris on paving', () => {
  const ground = { snow:.9 }, loose = trip({ground}), packed = trip({ground,road:'snow_packed'});
  const mud = trip({ground:{ name:'mud' }});
  assert.deepEqual(loose,trip({ground}));
  assert.ok(loose.length>packed.length && packed.length>mud.length && mud.length>0);
  assert.ok(loose.some(p=>p.s1>p.s0) && loose.every(p=>p.b>p.r));
  assert.ok(mud.every(p=>p.s1<=p.s0 && p.r>p.b));
  assert.deepEqual(trip({ground,paved:true}),[]);
  assert.deepEqual(trip({ground,age:.4}),[]);
  for (const o of [{spoil:true},{}]) {
    const other = makeMock(RECIPES).run('dust_kick',o,0).emitted;
    assert.ok(other.length && other.every(p=>p.ash!==ASH.PRESSURE));
  }
});

test('A late draw joins the same pressure arc instead of starting it under the rising boot', () => {
  const ground = { snow:.92 }, age = .265, delay = age-.1167;
  const first = trip({ground}), late = trip({ground, age});
  assert.ok(late.length>0 && late.length<first.length);
  assert.deepEqual(late,first.filter(p=>p.life>delay).map(p=>({...p,dtOff:-delay})));
  assert.deepEqual(trip({ground, road:'slush', age:.279}),[]);
  const sand = trip({ground, road:'sand_road'});
  assert.ok(sand.some(p=>p.s1>p.s0 && p.r>p.b));
});
