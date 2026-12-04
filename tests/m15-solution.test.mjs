/**
 * BEL bonus mission m15 "Paris Burning" full solution (tools/solutions/m15.solution.mjs) played in the running game with
 * only player orders, on Hard (the default) and on Easy (m15 has no difficulty variants: both must play the same): the
 * Green Beret knifes the Champ de Mars patrol and the sentry under the Eiffel Tower and wrecks the radio-jammer (o1),
 * knifes the Esplanade patrol; the Spy takes the officer's uniform behind the Café de la Seine; the Marine swims under
 * the Seine and harpoons the dock sentry; the Sniper drops the portal sentry and Kremer across the Petit Bras, then the
 * Pont au Change sentry, and rings the Bourdon (o3); the Spy cuts the bridge switch in the Kommandantur (o2), clears
 * Pont Royal and silences the Champs-Élysées patrol from behind; the squad meets at the Concorde dock, one round into
 * the fuel drum takes the demolition truck (o4), and the patrol boat escapes west past the Eiffel Tower (o5).
 * The game reports a win; no commando is ever spotted, challenged or unmasked, no vehicle tainted, nobody is ever
 * inside a live cone (the driver's exposure watch); no alarm and no body found before the truck goes up (its blast is
 * the only alarm). Logic only (Game.step, no frames).
 */
export const timeout = 1_200_000;

const GUARDS = ['e_eiffel1', 'e_eiffel2', 'e_inv1', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9', 'e10', 'e11', 'e12', 'e13', 'e14', 'kremer', 'e16'];

async function play(page, difficulty) {
  return page.evaluate(async (diff) => {
    const G = window.__game, dt = G.CONFIG.sim.dt;
    G.game.difficulty = diff;
    await G.loadMission('m15');
    G.start();
    const { makeDriver } = await import('/tools/solutions/driver.mjs');
    const { solve } = await import('/tools/solutions/m15.solution.mjs');
    const { boardPoint } = await import('/src/abilities/drive.js');
    const w = G.game.world;
    const D = makeDriver(w, { step: () => { G.game.step(dt); }, dt, quiet: true, log: () => {} });
    let blast = null, firstAlarm = null;
    const aware = [];
    const offs = [
      w.events.on('explosion', () => { if (blast == null) blast = w.time; }),
      w.events.on('alarm:zone', (e) => { if (firstAlarm == null) firstAlarm = { t: w.time, zone: e.zone?.id ?? e.zone ?? null, event: e.event ?? null }; }),
      w.events.on('enemy:body-found', (e) => aware.push({ t: w.time, line: `${e.enemy?.tag} found ${e.body?.unit?.tag ?? e.body?.tag ?? 'a body'}` })),
      w.events.on('enemy:state', (e) => { if (['COMBAT', 'HOLD', 'CHALLENGE', 'SEARCH', 'BODY', 'ALARM_RUN', 'INVESTIGATE'].includes(e.to)) aware.push({ t: w.time, line: `${e.enemy?.tag} ${e.from}->${e.to}` }); }),
    ];
    let error = null;
    try { await solve(D, { boardPoint }); } catch (e) { error = String(e && e.message || e); }
    for (let i = 0; i < 1200 && G.game.state === 'playing'; i++) G.game.step(dt);
    for (const off of offs) off?.();
    const boat = w.byId('pboat'), ex = w.mission.extraction.exit;
    const out = {
      error, state: G.game.state, time: w.time, detections: D.detections(), exposures: D.exposureReport(),
      objectives: Object.fromEntries(w.objectives.map((o) => [o.id, o.done])), blastT: blast, firstAlarm,
      guards: w.enemies.map((e) => e.tag),
      awareBefore: aware.filter((a) => blast == null || a.t < blast - 1e-6).map((a) => `${a.line} t=${a.t.toFixed(1)}`),
      alive: w.commandos.every((c) => c.alive && !c.downed),
      aboard: !!boat && w.commandos.every((c) => c.vehicle === boat),
      atExit: !!boat && Math.hypot(boat.x - ex.x, boat.z - ex.z) <= (ex.r ?? 12) + 2,
      kills: D.events.filter((e) => e.name === 'unit:killed').map((e) => e.line.split(' ')[0]),
      checkpoints: D.checkpoints.map((c) => c.name.split(' ')[0]),
      team: w.commandos.map((c) => `${c.role}@${c.x.toFixed(1)},${c.z.toFixed(1)} ${c.state} ${c.stance}`),
    };
    D.dispose?.();
    return out;
  }, difficulty);
}

export default async function m15Solution(page, t) {
  page.setDefaultTimeout(1_100_000);
  const runs = {};
  for (const difficulty of ['hard', 'easy']) {
    const r = runs[difficulty] = await play(page, difficulty);
    t.log(`m15 ${difficulty}: ${r.state} (${JSON.stringify(r.objectives)}) at t=${r.time.toFixed(1)} s (truck blast at ${r.blastT?.toFixed?.(1)}, first alarm ${JSON.stringify(r.firstAlarm)}), detections ${r.detections}, exposures ${r.exposures.length}, ${r.kills.length} down: ${r.kills.join(' ')}`);
    for (const l of r.exposures) t.log(`EXPOSED ${l}`);
    for (const l of r.awareBefore) t.log(`AWARE ${l}`);
    if (r.error) t.log(`ERROR ${r.error} | ${r.team.join(' | ')} | cps ${r.checkpoints.join(',')}`);
    for (const g of GUARDS) t(r.guards.includes(g), `${difficulty}: guard ${g} on the map`);
    t.equal(r.error, null, `${difficulty}: solution ran to the end`);
    t.equal(JSON.stringify(r.objectives), JSON.stringify({ o1: true, o2: true, o3: true, o4: true, o5: true }), `${difficulty}: jammer, bridge switch, Kremer + Bourdon, demolition truck, escape`);
    t.equal(r.state, 'won', `${difficulty}: the game reports the win`);
    t.equal(r.detections, 0, `${difficulty}: never spotted, challenged, unmasked or tainted`);
    t.equal(r.exposures.length, 0, `${difficulty}: never inside a live cone (exposure watch)`);
    t(r.blastT != null && (!r.firstAlarm || r.firstAlarm.t >= r.blastT - 1e-6), `${difficulty}: no alarm before the truck goes up (${JSON.stringify(r.firstAlarm)}, blast ${r.blastT})`);
    t.equal(r.awareBefore.length, 0, `${difficulty}: nobody finds a body, investigates, searches or fights before the truck goes up`);
    t(r.alive, `${difficulty}: all four alive`);
    t(r.aboard, `${difficulty}: all four aboard the patrol boat`);
    t(r.atExit, `${difficulty}: the boat at the escape point past the Eiffel Tower`);
    t(!r.kills.includes('e14'), `${difficulty}: the Conciergerie sentry e14 is left alone`);
    for (const k of ['A1', 'A2', 'A3', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'D3', 'E1', 'E2', 'E3', 'F1', 'F2', 'F3']) t(r.checkpoints.includes(k), `${difficulty}: checkpoint ${k}`);
  }
  // (m15 has no Easy / Hard data: the two runs are the same game)
  t.equal(runs.easy.time.toFixed(2), runs.hard.time.toFixed(2), 'Easy plays exactly as Hard (no variants)');
}
