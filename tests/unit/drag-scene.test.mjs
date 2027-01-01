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
  test('M00 drags and lowers guards and teammates after standing and prone falls', () => {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--carry-scene'], { stdio: ['ignore', 'pipe', 'pipe'] });
  });
}

async function check() {
  const { Vector3, Line3, Quaternion } = await import('three');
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
  const library = await loadCharacterLibrary({ groups: ['commandos', 'enemies', 'guests'] });
  await prepareCharacters(def);
  async function pair(teammate, downed = false, role = 'greenberet', heading = Math.PI, standing = false, gap = 1.264) {
    const x = 47.646 + gap;
    const commandos = [{ role, x, z: 38, heading: Math.PI }];
    if (teammate) commandos.push({ role: 'sniper', x: 48.5, z: 38, heading: Math.PI });
    const enemies = teammate ? [] : [def.enemies.find(e => e.id === 'guard_fuel')];
    const sim = makeSim({ id: def.id, commandos, enemies }, { brains: false });
    const c = sim.cmd(role), g = teammate ? sim.cmd('sniper') : sim.get('guard_fuel');
    const w = sim.world;
    await awaitUnitModels([c, g]);
    w.groundY = () => 0;
    // The pavement sampler needs its world receiver, even on level ground.
    w.drawGroundY = function (x, z) { return this.groundY(x, z); };
    w.physics = await createPhysics(w);
    g.setPosition(47.646, 38, heading);
    if (downed) g.takeDamage(g.hp, null, 'shot');
    else g.die('knife', c, standing ? undefined : { prone: true, fall: 0 });
    if (standing) {
      const wrist = g.model.real.inner.bones.hand_l, last = new Vector3(), pos = new Vector3();
      for (let tick = 0; tick < 170; tick++) {
        c.savePrev(); g.savePrev();
        sim.step();
        draw(1 / 60, 400);
        wrist.getWorldPosition(pos);
        if (tick >= 68 && tick <= 82) assert.ok(pos.distanceTo(last) < .10, 'wrist popped at ' + tick);
        last.copy(pos);
      }
    } else {
      sim.run(130 / 60);
      g.setPosition(47.646, 38, heading);
    }
    c.setPosition(x, 38, Math.PI);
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
    return { c, g, sim, draw };
  }
  for (const teammate of [false, true]) {
    const { c, g, sim, draw } = await pair(teammate);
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

  // H lifts directly onto the shoulder. Test cancel from rest and
  // from mid-stride. At 30 Hz the moving Spy can plant his knee
  // farther forward and catch the suspended boot on the way down.
  async function shoulder(buddy, moving = false) {
    const { c, g, sim, draw } = await pair(buddy, buddy, moving ? 'spy' : 'greenberet');
    const mesh = g.model.real.inner.parts.LOD0;
    const skin = mesh.geometry.attributes.skinIndex;
    const legs = bodyVertexList(mesh).filter(i =>
      /^(calf|foot|ball)_/.test(mesh.skeleton.bones[skin.getX(i)].name));
    const point = name => c.model.real.inner.bones[name].getWorldPosition(new Vector3());
    const v = new Vector3(), near = new Vector3();
    const rig = g.model.real.inner;
    const mounted = buddy && rig.weapon;
    const frame = mounted && mounted.matrix.clone();
    if (buddy) assert.ok(mounted?.visible && rig.weaponName === 'no4_sniper');
    assert.ok(c.issue({ type: 'ability', id: 'hand', target: g }));
    assert.ok(legs.length);
    // Approaching the prone guard feet first, the lead boot used to
    // tread on one ankle, then catch the other toe during the roll.
    const shoe = c.model.real.inner.parts.LOD1;
    const tread = bodyVertexList(shoe).filter(i => {
      const j = shoe.geometry.attributes.skinIndex.getX(i);
      return /^(ball|foot)_l$/.test(shoe.skeleton.bones[j].name);
    });
    const knee = new Vector3(), lastToe = {}, lastGrip = {};
    let lower = 0, checks = 0;
    let lastWrist, lastFinger;
    for (let i = 0; i < (moving ? 290 : 180); i++) {
      if (!lower && c.carryMode === 'shoulder') lower = i + (moving ? 125 : 9);
      if (moving && i === lower - 116) assert.ok(c.issue({ type: 'move', x: 43, z: 38 }));
      if (lower && i === lower) c.issue({ type: 'cancel' });
      c.savePrev();
      g.savePrev();
      sim.step();
      if (moving && lower && (i - lower) % 2) continue;
      draw(moving && lower ? 1 / 30 : 1 / 60, 400);
      // A wounded Sniper still has his No.4 slung on the pack. Check
      // the entire transfer, including the first draw after both clips.
      if (buddy) {
        assert.ok(mounted.visible && mounted.parent === rig.bones.spine_03, 'lost the slung rifle at ' + i);
        assert.ok(frame.equals(mounted.matrix), 'stock slipped off its back socket at ' + i);
        // The wounded man's own far fingers used to emerge through the
        // jacket just below his pack while he rolled onto his side.
        if (i >= 14 && i <= 24) {
          const joint = n => rig.bones[n].getWorldPosition(new Vector3());
          const chest = new Line3(joint('pelvis'), joint('spine_03'));
          for (const side of ['l', 'r']) for (const part of ['lowerarm_', 'hand_', 'middle_02_']) {
            const p = joint(part + side);
            const gap = p.distanceTo(chest.closestPointToPoint(p, true, near));
            assert.ok(gap > .15, 'Sniper ' + i + ' arm through the jacket ' + part + side + ' ' + gap);
          }
        }
        const positions = mounted.geometry.attributes.position;
        const head = point('Head'), shoulders = new Line3(point('upperarm_l'), point('upperarm_r'));
        let floor = Infinity, headGap = Infinity, shoulderGap = Infinity;
        for (let j = 0; j < positions.count; j++) {
          v.fromBufferAttribute(positions, j).applyMatrix4(mounted.matrixWorld);
          floor = Math.min(floor, v.y);
          headGap = Math.min(headGap, v.distanceTo(head));
          shoulderGap = Math.min(shoulderGap, v.distanceTo(shoulders.closestPointToPoint(v, true, near)));
        }
        assert.ok(floor > .02, 'buried stock at ' + i + ': ' + floor);
        assert.ok(headGap > .16 && shoulderGap > .12, 'stock through the carrier at ' + i);
      }
      if (!buddy && g.pendingLift && g.pendingLift.t < .43) {
        const axis = new Line3(point('foot_l'), point('ball_l'));
        let gap = Infinity;
        for (const j of legs) {
          mesh.getVertexPosition(j, v).applyMatrix4(mesh.matrixWorld);
          gap = Math.min(gap, v.distanceTo(axis.closestPointToPoint(v, true, near)));
        }
        const floor = skinnedMinY(shoe, { list: tread });
        const joint = point('calf_l');
        assert.ok(gap > .065, 'lead boot through fallen leg ' + i + ': ' + gap);
        assert.ok(floor > -.008 && floor < .012, 'floating step ' + i + ': ' + floor);
        assert.ok(!checks || knee.distanceTo(joint) < .07, 'knee jump ' + i);
        knee.copy(joint);
        checks++;
      }
      if (!lower) continue;
      // A hanging boot can point straight down during the turn. Check
      // its direction as well as the tread when the heel is planted.
      if (buddy) for (const s of ['l', 'r']) {
        const bone = g.model.real.inner.bones;
        const toe = bone['ball_' + s].getWorldPosition(new Vector3()).sub(bone['foot_' + s].getWorldPosition(v));
        if (lastToe[s]) assert.ok(toe.angleTo(lastToe[s]) < Math.PI / 4, 'boot flipped ' + s + ' at ' + (i - lower));
        lastToe[s] = toe;
      }
      const lines = ['l', 'r'].flatMap(s => [
        new Line3(point('thigh_' + s), point('calf_' + s)),
        new Line3(point('calf_' + s), point('foot_' + s)),
        new Line3(point('foot_' + s), point('ball_' + s)),
      ]);
      let floor = Infinity, gap = Infinity;
      for (const j of legs) {
        mesh.getVertexPosition(j, v).applyMatrix4(mesh.matrixWorld);
        floor = Math.min(floor, v.y);
        for (const line of lines) gap = Math.min(gap, v.distanceTo(line.closestPointToPoint(v, true, near)));
      }
      const label = (buddy ? 'Sniper' : moving ? 'walking Spy' : 'guard') + ' put-down ' + (i - lower);
      // The Beret braces with his left knee while rolling the Sniper
      // face down. The elbow and palm must pass over that thigh.
      if (buddy && i >= lower && i <= lower + 42) {
        const thigh = lines[0];
        const forearm = new Line3(point('lowerarm_l'), point('hand_l'));
        for (let j = 0; j <= 10; j++) {
          forearm.at(j / 10, v);
          assert.ok(v.distanceTo(thigh.closestPointToPoint(v, true, near)) > .17, label + ' elbow through knee');
        }
        for (const key of ['middle_03_l', 'index_02_l', 'pinky_02_l']) {
          const tip = point(key);
          assert.ok(tip.distanceTo(thigh.closestPointToPoint(tip, true, near)) > .125, label + ' hand through thigh');
        }
      }
      // The palm used to pass through the thigh as the knees swung
      // out. Check the fingers too, across both sides of the garment.
      if (i >= lower && i <= lower + 30) {
        const b = g.model.real.inner.bones;
        for (const s of ['l', 'r']) {
          const wrist = point('hand_' + s);
          const fingers = point('middle_01_' + s).sub(wrist);
          const forearm = wrist.sub(point('lowerarm_' + s));
          const hand = c.model.real.inner.bones['hand_' + s];
          const rotation = hand.getWorldQuaternion(new Quaternion());
          // The palm can point forward while twisting half a turn about the
          // forearm. That collapses the shared vertices at the cuff.
          if (!buddy) {
            const axis = hand.position.clone().normalize();
            const q = hand.quaternion;
            const roll = q.x * axis.x + q.y * axis.y + q.z * axis.z;
            const twist = 2 * Math.atan2(Math.abs(roll), Math.abs(q.w));
            assert.ok(twist < 3 * Math.PI / 4, label + ' pinched wrist ' + s);
          }
          assert.ok(fingers.angleTo(forearm) < 1.36, label + ' wrist folded ' + s);
          if (lastGrip[s]) assert.ok(rotation.angleTo(lastGrip[s]) < (moving ? 1.8 : 1), label + ' wrist flipped ' + s);
          lastGrip[s] = rotation;
          const leg = new Line3(b['thigh_' + s].getWorldPosition(new Vector3()), b['calf_' + s].getWorldPosition(new Vector3()));
          // At boot contact keep a hand on the guard until his hips are low.
          // The carrier used to leave a handspan of daylight then catch the leg again.
          if (s === 'r' && !buddy && i >= lower + 24 && i <= lower + 29) {
            const finger = point('middle_03_r');
            const support = finger.distanceTo(leg.closestPointToPoint(finger, true, near));
            assert.ok(support < (moving ? .175 : .145), label + ' lost supporting grip ' + support);
          }
          for (const hand of ['l', 'r']) for (const name of ['hand_', 'index_02_', 'middle_03_', 'pinky_02_']) {
            const p = point(name + hand);
            assert.ok(p.distanceTo(leg.closestPointToPoint(p, true, near)) > .075, label + ' hand inside the leg');
          }
        }
      }
      if (!buddy && i === lower + 20) {
        const joint = key => rig.bones[key].getWorldPosition(new Vector3());
        const chest = joint('neck_01').sub(joint('spine_03'));
        const neck = joint('Head').sub(joint('neck_01'));
        const axis = joint('upperarm_r').sub(joint('upperarm_l'));
        assert.ok(chest.cross(neck).dot(axis) < 0, label + ' head held erect');
      }
      // The load's loose arm passes over the carrier's head as he unwinds.
      // Check the free wrist and the end of the hand at both draw cadences.
      if (!buddy && i >= lower && i <= lower + 23) {
        const hand = g.model.real.inner.bones;
        const wrist = hand.hand_r.getWorldPosition(new Vector3());
        const finger = hand.middle_03_r.getWorldPosition(new Vector3());
        const ticks = moving ? 2 : 1;
        assert.ok(wrist.distanceTo(point('Head')) > .23, label + ' wrist through head');
        if (lastWrist) {
          assert.ok(wrist.distanceTo(lastWrist) < .235 * ticks, label + ' wrist jumped');
          assert.ok(finger.distanceTo(lastFinger) < .27 * ticks, label + ' finger jumped');
        }
        lastWrist = wrist;
        lastFinger = finger;
      }
      assert.ok(gap > .095, label + ' lower leg through carrier ' + gap);
      assert.ok(floor > -.01, label + ' heel below floor ' + floor);
      if (i >= lower + 32) assert.ok(floor < .025, label + ' both legs suspended ' + floor);
    }
    assert.ok(lower);
    if (!buddy) assert.ok(checks >= 24, 'direct pickup did not run');
    if (moving) assert.ok(c.x < 46, 'the Spy should walk with his load');
    assert.equal(g.carryDrop.how, 'gentle');
    assert.equal(g.state, buddy ? 'downed' : 'dead');
    // Recreate a fresh load (subclasses restore downed/KO after Unit).
    // On the open lane the head-to-pelvis axis must keep pointing
    // across the carrier's knees after settling on the next draw.
    const saved = g.serialize();
    assert.equal(saved.laidAcross, true);
    const { bones } = g.model.real.inner;
    const axis = () => bones.Head.getWorldPosition(new Vector3())
      .sub(bones.pelvis.getWorldPosition(new Vector3())).setY(0).normalize();
    const v0 = axis();
    g.downed = null;
    g.carryDrop = g.model._pg = g.model._finalDrop = null;
    g.deserialize(saved);
    for (let f = 0; f < 24; f++) { sim.step(); draw(1 / 60, 400); }
    const v1 = axis();
    assert.ok(Math.abs(v0.z) > .90, 'land across the lane');
    assert.ok(v1.dot(v0) > .995, 'reload changed the support axis');
    if (buddy) {
      assert.ok(g.issue({ type: 'move', x: 43, z: 38 }));
      let last = v1, step = 0;
      for (let j = 0; j < 152; ++j) {
        g.savePrev(); sim.step(); draw(1 / 60, 400);
        const next = axis();
        step = Math.max(step, next.angleTo(last));
        last = next;
      }
      assert.equal(g.carryDrop, undefined);
      assert.equal(g._anim, 'downed_crawl');
      assert.ok(step < .06, 'heading jumped from rest to crawl ' + step);
      assert.ok(last.x < -.95 && g.x < saved.x - .5, 'wounded man did not turn back into his crawl');
    }
  }
  // The stock swings across both hands as a side-on patient rolls.
  for (const [role, yaw] of [['spy', -Math.PI / 2], ['greenberet', -Math.PI / 4]]) {
    const { c, g, sim, draw } = await pair(true, true, role, yaw);
    const { weapon } = g.model.real.inner, v = new Vector3(), near = new Vector3();
    const point = n => c.model.real.inner.bones[n].getWorldPosition(new Vector3());
    assert.ok(c.issue({ type: 'ability', id: 'hand', target: g }));
    let gap = Infinity;
    for (let i = 0; i < 31; i++) {
      c.savePrev(); g.savePrev(); sim.step(); draw(1 / 60, 400);
      assert.ok(weapon.visible);
      for (const side of ['l', 'r']) {
        const fore = new Line3(point('lowerarm_' + side), point('hand_' + side));
        const pos = weapon.geometry.attributes.position;
        for (let j = 0; j < pos.count; j++) {
          v.fromBufferAttribute(pos, j).applyMatrix4(weapon.matrixWorld);
          gap = Math.min(gap, v.distanceTo(fore.closestPointToPoint(v, true, near)));
        }
      }
    }
    assert.ok(gap > .05, role + ' forearm through the slung stock ' + gap);
  }
  await shoulder(false);
  await shoulder(true);
  await shoulder(false, true);
  // A joint can touch the armpit while the hand disappears into the sleeve.
  // Refit the actual near meshes in a shared world frame. Include the cuffs,
  // fingers and moving knee. No renderer or animation helper decides a hit.
  const { BufferAttribute, BufferGeometry, Matrix4 } = await import('three');
  const { MeshBVH } = await import('../../vendor/three-mesh-bvh/index.module.js');
  const identity = new Matrix4();
  function skinPatch(mesh, joints) {
    const geo = mesh.geometry, indices = [], points = new Map();
    const names = mesh.skeleton.bones.map(b => joints.test(b.name));
    const { skinIndex } = geo.attributes;
    const select = i => names[skinIndex.getX(i)];
    for (let i = 0; i < geo.index.count; i += 3) {
      const a = geo.index.getX(i), b = geo.index.getX(i + 1), c = geo.index.getX(i + 2);
      if (+select(a) + select(b) + select(c) < 2) continue;
      for (const j of [a, b, c]) {
        if (!points.has(j)) points.set(j, points.size);
        indices.push(points.get(j));
      }
    }
    assert.ok(indices.length > 120, String(joints));
    const position = new BufferAttribute(new Float32Array(3 * points.size), 3);
    const part = new BufferGeometry().setAttribute('position', position).setIndex(indices);
    const v = new Vector3();
    return () => {
      for (const [i, j] of points) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        position.setXYZ(j, v.x, v.y, v.z);
      }
      if (!part.boundsTree) part.boundsTree = new MeshBVH(part);
      else { part.boundsTree.refit(); part.boundsTree.getBoundingBox(part.boundingBox); }
      return part.boundsTree;
    };
  }
  // A standing fall can settle face up with both wrists behind the
  // head, unlike the authored prone pose. Keep Rapier's real landing
  // point. A teleport before grabbing would conceal the boot crossing.
  const pickups = [['spy', 180], ['greenberet', 225], ['diver', 135], ['greenberet', 195, .83]];
  for (const [role, bearing, gap] of pickups) {
    const { c, g, sim, draw } = await pair(false, false, role, bearing * Math.PI / 180, true, gap);
    const a = c.model.real.inner.parts.LOD0, b = g.model.real.inner.parts.LOD0;
    const arms = /^(upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)_/;
    const load = skinPatch(b, arms), hands = skinPatch(a, arms);
    const legs = skinPatch(a, /^(thigh|calf|foot|ball)_/);
    const coat = skinPatch(a, /^(spine|pelvis)/), head = skinPatch(b, /^(Head|neck)/);
    const hits = (l, r) => l.bvhcast(r, identity, { intersectsTriangles: (x, y) => x.intersectsTriangle(y) });
    for (let tick = 0; tick <= 78; tick++) {
      if (tick === 9) assert.ok(c.issue({ type: 'ability', id: 'drag', target: g }));
      c.savePrev(); g.savePrev();
      sim.step();
      draw(1 / 60, 400);
      if (tick < 8 || tick % 2) continue;
      const label = role + ' face up at ' + tick;
      const sleeves = load();
      assert.ok(!hits(legs(), sleeves), label + ' knee or boot through arm');
      assert.ok(!hits(hands(), sleeves), label + ' crossed arms');
      const helmet = head();
      assert.ok(!hits(coat(), helmet), label + ' helmet in coat');
      assert.ok(!hits(legs(), helmet), label + ' boot through helmet');
    }
    assert.equal(c.carryMode, 'drag');
    sim.world.physics.dispose();
    c.model.dispose(); g.model.dispose();
  }
  for (const role of ['greenberet', 'spy']) {
    const { c, g, sim, draw } = await pair(false, false, role);
    const actor = c.model.real.inner, patient = g.model.real.inner;
    const a = actor.parts.LOD0, b = patient.parts.LOD0;
    const arms = skinPatch(a, /^(upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)_/);
    const legs = skinPatch(a, /^(calf|thigh)_/);
    const trunk = skinPatch(b, /^(clavicle|upperarm|lowerarm|spine|Head|neck|pelvis)/);
    // The grab used to drive the guard's forearm into his face and
    // the carrier's hand through the moving hip. Check both bodies.
    const lower = skinPatch(b, /^(thigh|calf|foot)_/);
    const limbsOnLoad = skinPatch(b, /^(lowerarm|hand|index|middle|pinky|ring|thumb)_/);
    const skull = skinPatch(b, /^(Head|neck)/);
    const grips = ['l', 'r'].map(side => ({
      hand: skinPatch(a, new RegExp('^(hand|index|middle|pinky|ring|thumb)_.*' + side + '$')),
      sleeve: skinPatch(b, new RegExp('^upperarm_' + side + '$')),
    }));
    for (let tick = 0; tick < 190; tick++) {
      if (tick === 9) assert.ok(c.issue({ type: 'ability', id: 'drag', target: g }));
      if (tick === 95) assert.ok(c.issue({ type: 'move', x: 52, z: 38 }));
      c.savePrev(); g.savePrev();
      sim.step();
      draw(1 / 60, 400);
      if (tick >= 12 && tick < 72 && tick % 2 === 0) {
        const label = role + ' rolling at tick ' + tick;
        const hit = (a, b) => a.bvhcast(b, identity, { intersectsTriangles: (p, q) => p.intersectsTriangle(q) });
        const rescuer = arms(), sleeves = limbsOnLoad(), legsBelow = lower(), body = trunk();
        for (const obstacle of [legsBelow, skull()])
          assert.ok(!hit(sleeves, obstacle), label + ' trapped arm');
        for (const obstacle of [legs(), body, legsBelow, sleeves])
          assert.ok(!hit(rescuer, obstacle), label + ' rescuer hits body');
        if (tick >= 30 && tick <= 52) {
          const hands = grips.map(({ hand }) => hand());
          const gap = Math.min(...hands.flatMap(h => [body, legsBelow, sleeves].map(
            bvh => h.closestPointToGeometry(bvh.geometry, identity).distance)));
          assert.ok(gap < .056, label + ' lost the turn ' + gap);
        }
      }
      if (tick < 74 || tick % 4) continue;
      assert.equal(c.carryMode, 'drag');
      const label = role + ' at tick ' + tick;
      const limbs = arms();
      for (const target of [legs(), trunk()])
        assert.ok(!limbs.bvhcast(target, identity, { intersectsTriangles: (l, r) => l.intersectsTriangle(r) }), label + ' arm collision');
      for (const { hand, sleeve } of grips) {
        const gap = hand().closestPointToGeometry(sleeve().geometry, identity).distance;
        assert.ok(gap < .023, label + ' lost support ' + gap);
      }
    }
    assert.ok(c.x > 49.8 && c._anim === 'drag_walk', role + ' missing moving drag');
    sim.world.physics.dispose();
    c.model.dispose(); g.model.dispose();
  }

  // Swap only the guard's wardrobe on this scene. Check the rigid
  // spare-barrel case in the game pose, through the pickup and hold.
  {
    const picks = library.rt.enemies.picks, key = 'm00:guard_fuel';
    const saved = picks.get(key);
    picks.set(key, { id: 'mg_v04' });
    const { c, g, sim, draw } = await pair(false);
    picks.set(key, saved);
    const { info, bones, parts } = g.model.real.inner;
    assert.equal(info.id, 'mg_v04');
    const meshes = ['LOD0', 'LOD1', 'LOD2'].map(id => parts[id]);
    const points = meshes.map(mesh => {
      const joint = mesh.skeleton.bones.findIndex(b => b.name === 'barrel_sling');
      const { position, skinIndex } = mesh.geometry.attributes;
      const list = Array.from({ length: position.count }, (_, i) => i).filter(i => skinIndex.getX(i) === joint);
      assert.ok(list.length > 50, 'case missing on ' + mesh.name);
      const u = new Vector3(), v = new Vector3(), start = list[0];
      u.fromBufferAttribute(position, start);
      const dist = i => v.fromBufferAttribute(position, i).distanceTo(u);
      const end = list.reduce((a, b) => dist(b) > dist(a) ? b : a);
      return { mesh, list, start, end, length: dist(end) };
    });
    for (let tick = 0; tick < 84; tick++) {
      if (tick === 9) assert.ok(c.issue({ type: 'ability', id: 'drag', target: g }));
      c.savePrev(); g.savePrev();
      sim.step(); draw(1 / 60, 400);
      if (tick % 3) continue;
      const p = new Vector3(), q = new Vector3();
      if (tick >= 54) assert.ok(bones.pelvis.getWorldPosition(p).y < .19, 'case props up hips at ' + tick);
      for (const { mesh, list, start, end, length } of points) {
        mesh.getVertexPosition(start, p);
        mesh.getVertexPosition(end, q);
        assert.ok(Math.abs(p.distanceTo(q) - length) < .0001, 'tube deformed ' + mesh.name);
        if (tick >= 39) {
          const y = skinnedMinY(mesh, { list });
          assert.ok(y >= -.008 && y < .066, mesh.name + ' barrel off floor ' + y);
        }
      }
    }
    sim.world.physics.dispose();
    c.model.dispose(); g.model.dispose();
  }

  // Turn across a bank. The trail point and the hips end up on
  // different contours. Keeping the old height pushes the helmets
  // through one another on the high side, then leaves the seat afloat.
  const { c, g, sim, draw } = await pair(true, true, 'spy');
  const ground = (x, z) => -.15 * (x - 47.646) + .12 * (z - 38);
  sim.world.groundY = ground;
  const skull = model => skinPatch(model.real.inner.parts.LOD0, /^(Head|neck)/);
  const driver = skull(c.model), load = skull(g.model);
  const hip = new Vector3();
  let high = -Infinity, low = Infinity;
  for (let tick = 0; tick < 177; tick++) {
    if (tick === 9) assert.ok(c.issue({ type: 'ability', id: 'drag', target: g }));
    if (tick === 95) assert.ok(c.issue({ type: 'move', x: 45.5, z: 38 }));
    c.savePrev(); g.savePrev();
    sim.step();
    if (tick % 3 !== 2) continue;
    draw(1 / 20, 400);
    if (tick < 75) continue;
    assert.equal(c.carryMode, 'drag');
    const label = 'bank at ' + tick;
    g.model.real.inner.bones.pelvis.getWorldPosition(hip);
    const height = ground(hip.x, hip.z);
    high = Math.max(high, height - ground(c.x, c.z));
    low = Math.min(low, height - ground(c.x, c.z));
    assert.ok(hip.y - height > .13 && hip.y - height < .23, label + ' lost the seat ' + (hip.y - height));
    assert.ok(!driver().bvhcast(load(), identity, { intersectsTriangles: (a, b) => a.intersectsTriangle(b) }), label + ' head collision');
  }
  assert.ok(high > .09 && low < -.09, 'cross the slope ' + high + ' ' + low);
  sim.world.physics.dispose();
  c.model.dispose(); g.model.dispose();
}
