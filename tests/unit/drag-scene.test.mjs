// The live animation libraries, post-pose passes and physics handoff
// share singleton state. Exercise their real wiring in a clean process.
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, assert } from './lib.mjs';

if (process.argv[2] === '--carry-scene') {
  register('./resolve-hooks.mjs', import.meta.url);
  await check();
} else {
  test('M00 lifts a prone guard and a fallen teammate without resetting either pose at release', () => {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--carry-scene'], { stdio: ['ignore', 'pipe', 'pipe'] });
  });
}

async function check() {
  const { Vector3 } = await import('three');
  const { GLTFLoader } = await import('../../src/engine/glb-gzip.js');
  const { readGlbArrayBuffer } = await import('../../tools/glb-io.mjs');
  const { makeSim } = await import('./abilsim.mjs');
  const { normalizeMission } = await import('../../src/missions/schema.js');
  const { createPhysics } = await import('../../src/physics/world-physics.js');
  const { loadCharacterLibrary } = await import('../../src/art/humanoid-real.js');
  const { prepareCharacters, awaitUnitModels, transportFrame, charactersFrame } = await import('../../src/art/unit-model.js');
  const { bodyVertexList } = await import('../../src/art/body-kit.js');
  const { skinnedMinY } = await import('../../src/art/characters/skin-min.js');
  const { default: sandbox } = await import('../../src/missions/m00_sandbox.js');
  const def = normalizeMission(sandbox, { quiet: true });

  // Use the game clip selection (including clips borrowed from another
  // squad), real skin weights and no images. No network requests.
  const root = new URL('../../assets/characters/', import.meta.url);
  function asset(u) {
    const path = new URL(u.url ?? u);
    assert.ok(path.href.startsWith(root.href), path.href);
    return path;
  }
  globalThis.fetch = async u => new Response(readFileSync(asset(u)));
  GLTFLoader.prototype.load = function (url, done, progress, error) {
    this.register(() => ({ name: 'bonesOnly', loadTexture: () => Promise.resolve(null) }));
    this.parse(readGlbArrayBuffer(asset(url)), '', done, error);
  };
  await loadCharacterLibrary({ groups: ['commandos', 'enemies', 'guests'] });
  await prepareCharacters(def);
  for (const teammate of [false, true]) {
    const commandos = [{ role: 'greenberet', x: 48.91, z: 38, heading: Math.PI }];
    if (teammate) commandos.push({ role: 'sniper', x: 48.5, z: 38, heading: Math.PI });
    const enemies = teammate ? [] : [def.enemies.find(e => e.id === 'guard_fuel')];
    const sim = makeSim({ id: def.id, commandos, enemies }, { brains: false });
    const c = sim.cmd('greenberet'), g = teammate ? sim.cmd('sniper') : sim.get('guard_fuel');
    const w = sim.world;
    await awaitUnitModels([c, g]);
    w.groundY = () => 0;
    // The pavement sampler needs its world receiver, even on level ground.
    w.drawGroundY = function (x, z) { return this.groundY(x, z); };
    w.physics = await createPhysics(w);
    g.setPosition(47.646, 38, Math.PI);
    g.die('knife', c, { prone: true, fall: 0 });
    sim.run(130 / 60);
    g.setPosition(47.646, 38, Math.PI);
    c.setPosition(48.91, 38, Math.PI);
    function draw(dt, size) {
      charactersFrame(false, size, 864);
      for (const o of [c, g]) {
        o.syncTransform(1);
        o.renderUpdate(dt);
      }
      transportFrame();
      w.scene.updateMatrixWorld(true);
    }
    for (let i = 0; i < 24; i++) draw(1 / 30, 80);
    const { bones, parts } = g.model.real.inner;
    const skin = parts.LOD1, list = bodyVertexList(skin);
    const point = name => bones[name].getWorldPosition(new Vector3());
    const before = new Map();
    const carrier = c.model.real.inner.parts.LOD1;
    const boots = bodyVertexList(carrier).filter(i => {
      const j = carrier.geometry.attributes.skinIndex.getX(i);
      return /^(ball|foot)_/.test(carrier.skeleton.bones[j].name);
    });
    for (let i = 0; i < 350; i++) {
      if (i === 9) c.issue({ type: 'ability', id: 'drag', target: g });
      if (i === 94 || i === 172) c.issue({ type: 'ability', id: 'carryToggle', target: c });
      if (i === 252) c.issue({ type: 'cancel' });
      c.savePrev();
      g.savePrev();
      sim.step();
      draw(1 / 60, 400);
      const label = (teammate ? 'Sniper ' : 'fuel guard ') + i;
      if (i >= 71 && i <= 287) {
        const boot = skinnedMinY(carrier, { list: boots });
        assert.ok(boot > -.008 && boot < .012, label + ' unsupported carrier ' + boot);
      }
      if (i === 156) {
        assert.equal(c.carryMode, 'shoulder');
        assert.ok(point('pelvis').y - point('Head').y > .3, label + ' missing folded carry');
      }
      if (i === 221) assert.equal(c.carryMode, 'drag');
      if (i < 71 || i > 218) {
        const sole = skinnedMinY(skin, { list });
        assert.ok(sole > -.02 && sole < .04, label + ' clearance ' + sole);
      }
      for (const n of ['Head', 'pelvis', 'hand_l', 'foot_r']) {
        const v = point(n);
        if (i >= 219 && i <= 230 || i > 287) {
          assert.ok(v.distanceTo(before.get(n)) < .07, label + ' jump at ' + n);
        }
        before.set(n, v);
      }
    }
    assert.equal(g.state, 'dead');
    assert.equal(g.carryDrop.how, 'gentle');
    const saved = g.serialize();
    g.carryDrop = null;
    g.deserialize(saved);
    assert.equal(g.carryDrop?.how, 'gentle');
    delete saved.laidDown;
    g.deserialize(saved);
    assert.equal(g.carryDrop, undefined);
  }
}
