/**
 * Geometric regression for the paired takedown in art/knife-kill.js.
 * Walk into melee, blend into the paired pose and then into the death
 * and recovery clips. Test the actual skinned meshes. Joint distances
 * miss the large helmets, the Green Beret's pack and the slung rifle.
 * KNIFE_SWEEP=1 node tests/unit/run.mjs knife-clearance for full ticks.
 * Set KNIFE_SWEEP=all for every enemy template.
 */
import { readFileSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { makeSim, guard } from './abilsim.mjs';
import { Group, Matrix4, Vector3, BufferGeometry } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { withActors, eachCast } from './actor-fixture.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { BoneGuard, capturePose } from '../../src/art/pose-blend.js';
import { equip } from '../../src/art/characters/pipeline/weapons.js';
import { showPortrait } from '../../src/art/portrait.js';
import { fitVisors } from '../../src/art/visor-cap.js';
import { Entity } from '../../src/entities/entity.js';
import { CONFIG } from '../../src/config.js';
import { headingToRotY } from '../../src/core/math.js';
import { contactMarks, knifeKillFrame, pairMetrics } from '../../src/art/knife-kill.js';

const mode = process.env.KNIFE_SWEEP;
const sweep = mode === '1' || mode === 'all';
const ticks = new Set([-25, -24, -22, -20, -16, -11, -6, -3, 0, 4, 6, 8, 12, 16, 19, 24, 33, 42, 63]);
function guards(id) {
  if (mode === 'all') {
    const manifest = new URL('../../assets/characters/manifest.json', import.meta.url);
    const { characters } = JSON.parse(readFileSync(manifest));
    return Object.keys(characters).filter(n => characters[n].runtime === 'enemies');
  }
  if (sweep) return ['rifleman_v12', 'mg_v04', 'afrika_v11', 'officer_v01', 'trooper_v00', 'winter_v04', 'sentry_v03'];
  return [id === 'greenberet' ? 'rifleman_v12' : 'mg_v04'];
}

function rig(id, near, h) {
  fitVisors(h, id);
  if (near) showPortrait(h, id, true);
  const root = new Group(), body = new Group();
  root.add(body); body.add(h.object);
  return { root, characterId: id, real: { inner: h, getSocket: n => h.bones[n] }, _guard: new BoneGuard(),
    _body: () => body, _mw: new Matrix4(), setAnim() {}, update() {} };
}

function draw(u, clip, alpha = 1) {
  const m = u.model, h = m.real.inner;
  m._guard.restore();
  if (m.last !== clip) {
    h.setAnim(clip, { loop: u.alive, fade: m.last ? 0.2 : 0 });
    m.last = clip;
  }
  if (alpha < 1) {
    // Match the delayed root pose that Game presents between sim ticks.
    const proxy = Object.create(u);
    proxy.object3d = m.root;
    Entity.prototype.syncTransform.call(proxy, alpha, null);
  } else {
    m.root.position.set(u.x, 0, u.z);
    m.root.rotation.set(0, headingToRotY(u.heading), 0);
  }
  m.root.updateMatrixWorld(true); h.update(1 / 60); m.root.updateMatrixWorld(true);
}


// BVHs use private vertex/index arrays. Refit after every skinning update,
// including the kit attached to the spine and the separate headgear mesh.
const cache = new WeakMap(), v = new Vector3();
function surface(mesh, label) {
  let item = cache.get(mesh);
  if (!item || item.src !== mesh.geometry) {
    const src = mesh.geometry, { position, skinIndex } = src.attributes;
    const g = new BufferGeometry();
    g.setAttribute('position', position.clone());
    if (src.index) g.setIndex(src.index.clone());
    const tree = new MeshBVH(g);
    const name = i => {
      if (label) return label;
      const joint = mesh.skeleton.bones[skinIndex.getX(i)].name;
      if (/hand|thumb|index|middle|ring|pinky/.test(joint)) return joint.endsWith('_l') ? 'left hand' : 'right hand';
      return joint;
    };
    const tags = Array.from({ length: g.index.count / 3 }, (_, i) => {
      const a = name(g.index.getX(i * 3)), b = name(g.index.getX(i * 3 + 1)), c = name(g.index.getX(i * 3 + 2));
      return b === c ? b : a;
    });
    cache.set(mesh, item = { src, tree, tags, mesh });
  }
  if (mesh.isSkinnedMesh || mesh.morphTargetInfluences) {
    const pos = item.tree.geometry.attributes.position;
    for (let i = 0; i < pos.count; ++i) {
      mesh.getVertexPosition(i, v);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    item.tree.refit();
  }
  return item;
}

function surfaces(u, defender) {
  const h = u.model.real.inner;
  const pieces = [surface(h.parts.LOD0)];
  if (h.parts.headgear?.visible) pieces.push(surface(h.parts.headgear, 'hat'));
  for (const item of h.portrait?.kit || h.uniform?.kit || []) if (item.visible) pieces.push(surface(item, 'pack'));
  if (h.weapon?.visible) h.weapon.traverseVisible(o => { if (o.isMesh) pieces.push(surface(o, defender ? 'gun' : 'knife')); });
  return pieces;
}

function checkFist(A, title) {
  const carrier = A.filter(o => o.tags[0] !== 'knife');
  for (const x of carrier) for (const y of A) {
    if (y.tags[0] !== 'knife') continue;
    const matrix = x.mesh.matrixWorld.clone().invert().multiply(y.mesh.matrixWorld);
    let crossed;
    x.tree.bvhcast(y.tree, matrix, {
      intersectsTriangles(p, q, i) {
        if (x.tags[i] === 'right hand' || !p.intersectsTriangle(q)) return false;
        crossed = x.tags[i];
        return true;
      },
    });
    assert.ok(!crossed, title + ' own knife through ' + crossed);
  }
}

function clearance(a, b, behind, title) {
  const A = surfaces(a, false), B = surfaces(b, true);
  // Also test the guard's own weapon against his uniform while the
  // sling is slipping and after the regular falling animation takes over.
  const guard = B.filter(o => o.tags[0] !== 'gun');
  checkFist(A, title);
  for (const x of [...A, ...guard]) for (const y of B) {
    if (guard.includes(x) && y.tags[0] !== 'gun') continue;
    const T = x.mesh.matrixWorld.clone().invert().multiply(y.mesh.matrixWorld);
    let crossing;
    x.tree.bvhcast(y.tree, T, {
      intersectsTriangles(p, q, i, j) {
        const s = x.tags[i], d = y.tags[j];
        // The attacker's knife makes contact by design. His free hand
        // seals the guard's mouth. The rest must stay on their own side.
        if (behind && s === 'left hand' && d === 'Head') return false;
        if (s === 'knife' && (behind ? /neck|Head/.test(d) : /spine/.test(d))) return false;
        if (!p.intersectsTriangle(q)) return false;
        crossing = (guard.includes(x) ? 'owner ' : '') + s + ' crossed ' + d;
        return true;
      },
    });
    assert.ok(!crossing, title + ' ' + crossing);
  }
}

let knife;
const exercise = withActors(async (actor, id, victim, angle, distance = 4, near = false, crawl = false, subframe = 1) => {
  const role = id === 'marine' ? 'diver' : id, yaw = Math.PI + angle;
  const s = makeSim({ commandos: [{ role, x: 20 + Math.cos(yaw) * distance, z: 20 + Math.sin(yaw) * distance, heading: yaw + Math.PI }],
    enemies: [guard('e1', 20, 20, 0)] }, { brains: false });
  const a = s.cmd(role), b = s.get('e1');
  const attacker = await actor(id, 'm00', 'e1');
  const guardRig = await actor(victim, 'm00', 'e1');
  const am = rig(id, near, attacker);
  a.model = am; b.model = rig(victim, near, guardRig);
  if (!knife) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));
    const path = new URL('../../assets/characters/weapons/weapons.glb', import.meta.url);
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(path), '');
    knife = scene.getObjectByName('knife');
  }
  equip(am.real.inner, { knife: { root: knife, sockets: {} } }, 'knife', { clip: 'stab' });
  const approach = crawl ? 'crawl_knife' : distance >= 1.2 ? 'walk' : 'idle';
  let rose = false;
  if (crawl) {
    // Start with the actual unit already prone and the knife selected.
    a.stance = 'crawl';
    am.real.inner.trDur = { go_prone: CONFIG.units.stanceDown, get_up: CONFIG.units.stanceUp };
    for (let i = 0; i < 60; ++i) draw(a, approach);
    assert.equal(am.real.inner._clipName, 'crawl_knife');
  }
  draw(a, approach); draw(b, 'idle');
  am._preKnife = capturePose(am);
  if (victim === 'general_schleper') {
    const target = b.model;
    assert.equal(target.real.inner.clipAlias.idle, 'idle_hands_back');
    assert.ok(contactMarks(target).backZ > -0.3, 'A clasped hand must not be measured as the back');
    assert.equal(target.real.inner.clipAlias.idle, 'idle_hands_back');
  }
  assert.ok(a.issue({ type: 'ability', id: 'knife', target: b }));
  let rec, hit, lastGun, checked = 0;
  for (let i = 0; i < 460; ++i) {
    if (subframe < 1) { a.savePrev(); b.savePrev(); }
    s.step();
    rec ||= s.world.knifeKills?.[0];
    const alpha = rec && s.world.time - rec.t0 < rec.close ? subframe : 1;
    const behind = rec?.side === 'behind';
    const moving = crawl && a.stance === 'stand' ? (a.isMoving ? 'walk' : 'idle') : approach;
    draw(a, !rec ? moving : a.currentActionId === 'knife' ? 'stab' : 'idle', alpha);
    draw(b, b.alive ? 'idle' : behind ? 'die_prone' : 'die', alpha);
    if (!rec) {
      am._preKnife = capturePose(am);
      if (crawl) {
        const h = am.real.inner;
        rose ||= h._clipName === 'get_up';
        if (sweep || i % 4 === 0) checkFist(surfaces(a, false), [id, h._clipName, i].join(' '));
      }
      continue;
    }
    knifeKillFrame(s.world, alpha);
    const tick = Math.round((s.world.time - rec.t0 - rec.hit) * 60);
    if (tick > 64) break;
    // A rear grab from a run-up used to kick the long barrel over
    // 23 cm per 60 Hz tick as the stock came off the shoulder.
    const gun = b.model.real.inner.weapon;
    if (behind && rec.close >= 0.21 && b.alive && gun?.visible) {
      const sockets = gun.userData.sockets;
      const points = [sockets.grip_r, sockets.muzzle, sockets.butt].filter(Boolean)
        .map(p => new Vector3().copy(p).applyMatrix4(gun.matrixWorld));
      if (lastGun) for (let j = 0; j < points.length; j++) {
        const step = points[j].distanceTo(lastGun[j]);
        assert.ok(step < 0.18, [id, victim, tick, 'slipping stock step', step].join(' '));
      }
      lastGun = points;
    }
    if (!sweep && !ticks.has(tick) && !(crawl && tick >= -24 && tick <= -16)) continue;
    const label = [id, victim, Math.round(angle * 180 / Math.PI), rec.side, tick].join(' ');
    clearance(a, b, behind, label);
    checked++;
    if (tick === 0) {
      hit = pairMetrics(a, b);
      assert.ok(hit.gap >= -0.06 && hit.gap <= (behind ? 0.02 : 0.03), label + ' gap ' + hit.gap);
      if (behind) assert.ok(hit.palmMouth <= 0.05 && hit.tipThroat <= 0.05, label + ' neck ' + hit.tipThroat);
      else assert.ok(hit.tipBelly <= 0.05, label + ' belly ' + hit.tipBelly);
    }
  }
  if (crawl) assert.ok(rose, id + ' never got up');
  assert.ok(hit && checked >= 12 && !b.alive);
});

for (const id of ['greenberet', 'marine']) {
  test(id + ' knife transitions keep heads, kit and limbs clear on both approaches', async () => {
    const failures = [];
    for (const victim of guards(id)) for (const angle of [0.3, Math.PI]) {
      try {
        await exercise(id, victim, angle);
      } catch (error) {
        // Finish the audit so a single unusual costume cannot mask the others.
        if (mode !== 'all') throw error;
        failures.push(error.message);
        console.error(error.message);
      }
    }
    assert.equal(failures.length, 0, failures.join('\n'));
    if (sweep) {
      await exercise(id, 'rifleman_v12', 0.3, 0.72, true);
      await exercise(id, 'rifleman_v12', Math.PI, 0.72, true);
    }
  });
}

test('Schleper releases his clasped hands for the grab and keeps his signature idle outside it', async () => {
  await exercise('marine', 'general_schleper', 0.3);
});

test('a short step either side of the rear sector clears the MG, coat and turning boots', async () => {
  const attackers = sweep ? ['greenberet', 'marine'] : ['greenberet'];
  const defenders = sweep ? ['mg_v04', 'winter_v04', 'trooper_v00', 'rifleman_v12'] : ['mg_v04'];
  const angles = sweep ? [-71, -69, 0, 69, 71, 180] : [-71, -69, 0];
  for (const a of attackers) for (const b of defenders) for (const angle of angles) {
    await exercise(a, b, angle * Math.PI / 180, .72, true);
  }
});

test('the lead knee clears the dropped MG between simulation ticks', async () => {
  // At 15 degrees behind the gunner the stock was inside the thigh
  // 25 ms into the step, even when both adjacent 60 Hz poses cleared.
  for (const alpha of sweep ? [0.25, 0.5, 0.75] : [0.5]) {
    await exercise('greenberet', 'mg_v04', Math.PI / 12, .72, true, false, alpha);
  }
});

test('the crawling hand clears the collar and keeps its knife through the rise', async () => {
  for (const id of ['greenberet', 'marine']) {
    await exercise(id, 'rifleman_v12', .3, .72, true, true);
    if (sweep || id === 'greenberet') await exercise(id, 'rifleman_v12', Math.PI, 4, true, true);
  }
});

test('the relaxed idle closes into the paired grab before the stock passes the open fingers', async () => {
  // At a short approach the guard's fingertips caught the falling stock.
  // On the tropical uniform the idle elbow also crossed the attacker's chest.
  await exercise('marine', 'sentry_v03', .3, .72, true, true, .5);
  await exercise('greenberet', 'afrika_v11', .3, .72, true, true);
});

test('the MG legs hinge as rigid links and settle on the ground in prone aim and fire', async () => {
  const radius = v => Math.hypot(v.y, v.z - 0.744);
  const point = new Vector3(), base = new Vector3(), normal = new Vector3();
  await eachCast([0, 1, 2, 3, 4, 5], async (actor, digit) => {
    const h = await actor('mg_v0' + digit, 'm00', 'e1');
    const gun = h.weapon, g = gun.geometry;
    const { position, normal: normals } = g.attributes;
    const delta = g.morphAttributes, weights = gun.morphTargetInfluences;
    assert.equal(h.weaponName, 'mg34');
    assert.equal(weights.length, 2);
    for (const clip of ['idle', 'prone_aim', 'prone_shoot', 'idle']) {
      h.setAnim(clip, { loop: true, fade: 0.25 });
      for (let t = 0; t < 19; t++) {
        h.update(1 / 60);
        let foot = Infinity, count = 0;
        for (let i = 0; i < position.count; i++) {
          if (!delta.position[0].getY(i)) continue;
          count++;
          gun.getVertexPosition(i, point);
          base.fromBufferAttribute(position, i);
          assert.ok(Math.abs(radius(point) - radius(base)) < 1e-6);
          normal.fromBufferAttribute(normals, i);
          for (let j = 0; j < weights.length; j++) {
            normal.addScaledVector(base.fromBufferAttribute(delta.normal[j], i), weights[j]);
          }
          assert.ok(Math.abs(normal.length() - 1) < 1e-5);
          foot = Math.min(foot, point.applyMatrix4(gun.matrix).y);
        }
        assert.equal(count, 112);
        if (t >= 15 && clip !== 'idle') {
          assert.ok(foot >= 0 && foot < 0.003, [digit, clip, t, foot].join(' '));
        }
      }
    }
  });
});
