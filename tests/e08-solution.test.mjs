/**
 * LIGHTS OUT e08 "Lights Out" full solution (tools/solutions/e08.solution.mjs) played in the running game with only
 * player orders, on Hard (the default variant) and on Easy: the flak drum silenced (o4), Ansbach bound in the duty room
 * and the key-table case taken (o2), Tonino reached on the coal quay (o5), the school's main switch pulled (o3), and
 * everyone — the six, Grethe, Tonino and Ansbach on strings — aboard the flying boat at the mole's end (o1, o6); the
 * game reports a win. Nobody ever spots, challenges or unmasks anyone, no zone ever goes to alarm, no body is found,
 * and nobody is ever inside a live cone (the driver's exposure watch).
 * Logic only (Game.step, no frames): several minutes per variant.
 */
export const timeout = 2_400_000;

async function play(page, difficulty) {
  return page.evaluate(async (diff) => {
    const G = window.__game, dt = G.CONFIG.sim.dt;
    G.game.difficulty = diff;
    await G.loadMission('e08');
    G.start();
    const { makeDriver } = await import('/tools/solutions/driver.mjs');
    const { solve } = await import('/tools/solutions/e08.solution.mjs');
    const w = G.game.world, enemies0 = w.enemies.length;
    const D = makeDriver(w, { step: () => { G.game.step(dt); }, dt, quiet: true, log: () => {} });
    let error = null;
    try { await solve(D, {}); } catch (e) { error = String(e && e.message || e); }
    for (let i = 0; i < 1200 && G.game.state === 'playing'; i++) G.game.step(dt);
    const boat = w.byId?.('sunderland'), an = w.byId?.('ansbach');
    const out = {
      error, state: G.game.state, time: w.time, detections: D.detections(), exposures: D.exposureReport(),
      objectives: Object.fromEntries(w.objectives.map((o) => [o.id, o.done])),
      enemies: enemies0, missionOver: w.missionOver ?? null, scriptFail: w.scriptFail ?? null,
      alarms: D.events.filter((e) => e.name === 'alarm:zone').map((e) => `${e.t.toFixed(1)} ${e.line}`),
      found: D.events.filter((e) => e.name === 'enemy:body-found').map((e) => e.line),
      alive: w.commandos.every((c) => c.alive && !c.downed),
      aboard: w.commandos.every((c) => c.vehicle === boat),
      ansbach: { alive: !!an && an.alive !== false, bound: an?.ko === 'bound', aboard: !!boat && an?.vehicle === boat },
      kills: D.events.filter((e) => e.name === 'unit:killed').map((e) => e.line),
      checkpoints: D.checkpoints.map((c) => c.name.split(' ')[0]),
      team: w.commandos.map((c) => `${c.role}@${c.x.toFixed(1)},${c.z.toFixed(1)},y${(c.y || 0).toFixed(1)} ${c.state} ${c.stance}`),
    };
    D.dispose?.();
    return out;
  }, difficulty);
}

export default async function e08Solution(page, t) {
  const ALL = ['A1', 'A2', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'C1', 'C2', 'D1', 'D2', 'D4', 'D5', 'E1', 'E2', 'F1', 'F2', 'F3', 'F4', 'G1', 'G2', 'G3', 'H1', 'H2', 'H3', 'H4'];
  // (Hard only: the bluff's nose sentry carried into the cutting, the mole root's MG)
  for (const [difficulty, count, extra] of [['hard', 63, ['A3', 'D3']], ['easy', 52, []]]) {
    const r = await play(page, difficulty);
    t.log(`e08 ${difficulty}: ${r.state} (${JSON.stringify(r.objectives)}, over ${JSON.stringify(r.missionOver)}) at t=${r.time.toFixed(1)} s, detections ${r.detections}, exposures ${r.exposures.length}, kills: ${r.kills.join('; ')}`);
    for (const l of r.exposures) t.log(`EXPOSED ${l}`);
    if (r.error) t.log(`ERROR ${r.error} | ${r.team.join(' | ')} | cps ${r.checkpoints.join(',')}`);
    t.equal(r.enemies, count, `${difficulty}: ${count} enemies`);
    t.equal(r.error, null, `${difficulty}: solution ran to the end`);
    t.equal(JSON.stringify(r.objectives), JSON.stringify({ o1: true, o2: true, o3: true, o4: true, o5: true, o6: true }), `${difficulty}: Ansbach, the case, lights out, the flak drum, Tonino, everyone aboard`);
    t.equal(r.state, 'won', `${difficulty}: the game reports the win`);
    t.equal(r.scriptFail, null, `${difficulty}: no mission fail line`);
    t.equal(r.detections, 0, `${difficulty}: never spotted, challenged or unmasked`);
    t.equal(r.exposures.length, 0, `${difficulty}: never inside a live cone (exposure watch)`);
    t.equal(r.alarms.length, 0, `${difficulty}: no zone ever goes to alarm (${r.alarms.join(' | ')})`);
    t.equal(r.found.length, 0, `${difficulty}: no body found (${r.found.join(' | ')})`);
    t(r.alive, `${difficulty}: the six, Grethe and Tonino alive`);
    t(r.aboard, `${difficulty}: the six, Grethe and Tonino aboard the flying boat`);
    t(r.ansbach.alive && r.ansbach.bound && r.ansbach.aboard, `${difficulty}: Ansbach alive, cuffed and aboard (${JSON.stringify(r.ansbach)})`);
    for (const k of [...ALL, ...extra]) t(r.checkpoints.includes(k), `${difficulty}: checkpoint ${k}`);
  }
}
