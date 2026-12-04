/**
 * BEL Bonus Mission (m21) "Paris Burning" (src/missions/m21_paris_burning.js, src/missions/scripts/m21.js):
 * Full zero-detection stealth solution spanning the ENTIRE real-proportion 440 × 240 m Paris layout:
 *   A  At once, before the first patrol turn-arounds look over the start points, Sniper & Spy walk west of the Café de
 *      la Seine and lie down out of e1's near band, and the Green Beret walks onto the Ave de la Bourdonnais pavement and
 *      lies down more than 18 m from every step of e_eiffel1's beat. When e_eiffel1 turns his back and walks SW, the
 *      Green Beret follows and knifes him, slips under the Eiffel Tower arch behind e_eiffel2, sabotages the Wehrmacht
 *      radio-jammer (o1), crawls up Rue Saint-Dominique to 20 m west of e_inv1's beat and knifes him from behind as he
 *      walks north, then goes on to Pont de la Concorde.
 *   B  Behind Café de la Seine, Spy injects alley patrol e1 and dons the German officer uniform (uniform_line).
 *   C  Marine slips into the Seine at Quai d'Orsay water-steps, dives unseen beneath the Seine to Place de la
 *      Concorde boat dock, surfaces behind e11 and harpoons him, securing pboat.
 *   D  Disguised Spy clears Blvd Saint-Germain (e4) and Pont au Double south guard (e5); Sniper shoots e16 and
 *      Oberstleutnant Kremer across the Petit Bras, then crosses Pont au Double onto Île de la Cité, snipes
 *      Pont au Change sentry e13 when his head sweeps west, and rings the Great Bourdon Bell of Notre-Dame (o3).
 *   E  Three at once: the disguised Spy marches across Pont Royal into Hôtel Meurice Kommandantur on Rue de Rivoli,
 *      injects e8 & e9, cuts the Master Bridge Demolition Switch (o2), clears the Pont Royal corridor (e7, e6, e2, e3),
 *      lets Champs-Élysées patrol e12 walk past her and injects him from behind; the Sniper walks back from Notre-Dame
 *      and crosses Pont Royal once its guards are down; the Green Beret crosses Pont de la Concorde once the
 *      Kommandantur courtyard guards (who look west over its low wall) are down. All meet at the Concorde boat dock.
 *   F  Marine, Green Beret & Spy board pboat; Sniper shoots fuel drum drum_1 over the iron railing to obliterate
 *      demo_truck (o4), steps aboard pboat, and Marine pilots west down the curving Seine under Pont de la Concorde,
 *      Pont Alexandre III, Pont de l'Alma & Pont d'Iéna past the Eiffel Tower to Mission complete (o5).
 * Wins with 0 detections and 0 exposures (no commando ever inside a live cone), Hard and Easy (m21 has no variants),
 * under jitter seeds and started up to 750 ticks (12.5 s) late; idle at their start points for ~16 s the Spy and the
 * Sniper are seen by e1 turning at his south halt (and the Green Beret by e_eiffel1 at ~22 s), whatever comes after.
 * Headless: node tools/solutions/run-headless.mjs m21 [--easy] [--delay N] [--jitter S]; in the game:
 * tests/m21-solution.test.mjs; walkthrough: m21.walkthrough.mjs.
 */
import { headTheta } from '../../src/ai/perception.js';

const deg = (d) => (d * Math.PI) / 180;

async function walkWay(D, role, pts, tol = 0.8, run = false) {
  await D.stance(role, 'stand');
  for (const [x, z] of pts) {
    await D.go(role, x, z, { tol, run, max: 140 });
  }
}

/** The Spy walks up (`approachPts`) and injects `enemyId`; a patrol only at his halt with time to spare
 *  (`waitCond`): he must not turn round under her syringe. */
async function spyInject(D, enemyId, approachPts, waitCond = null, label = '') {
  const e = D.get(enemyId);
  if (!e || !e.alive) return;
  if (approachPts?.length) await walkWay(D, 'spy', approachPts, 0.9);
  if (waitCond) await D.until(() => !e.alive || waitCond(e), 120, label || `wait for ${enemyId}`);
  if (!e.alive) return;
  D.ability('spy', 'syringe', e);
  await D.until(() => !e.alive, 25, `Spy injects ${enemyId}`);
  await D.idle('spy');
}

/**
 * Close in on walking enemy `e` from behind — a move order to a point `back` m behind him, renewed every half second —
 * and strike with `abilityId` once within `within` m. (A melee order on a walking man is dropped once he is 3 m from
 * where he was clicked, §3.3: ordered from afar it never lands on a patrol under way.)
 */
async function stalk(D, role, e, abilityId, { within = 3.0, back = 0.8, maxSec = 30, label = '' } = {}) {
  const u = D.c(role);
  const t0 = D.t;
  for (let k = 0; e.alive && Math.hypot(e.x - u.x, e.z - u.z) > within; k++) {
    if (D.t - t0 > maxSec) throw new Error(`timeout ${maxSec}s ${label || `${role} closing in on ${e.tag}`}`);
    if (k % 30 === 0) D.order(role, { type: 'move', x: e.x - Math.cos(e.heading) * back, z: e.z - Math.sin(e.heading) * back });
    await D.wait(D.dt);
  }
  if (!e.alive) return;
  D.ability(role, abilityId, e);
  await D.until(() => !e.alive, 15, label || `${role} ${abilityId} ${e.tag}`);
  await D.idle(role);
}

export const STAGES = [
  ['A', 'Green Beret: sabotage the Eiffel Tower radio-jammer (o1) & cross Champ de Mars to Les Invalides', async (D) => {
    const e1 = D.get('e_eiffel1');
    const e2 = D.get('e_eiffel2');
    const einv = D.get('e_inv1');

    // At once, before the patrols' first turn-arounds look over the start points (e1 turning at his south halt sweeps the
    // Café's west pavement every ~25 s from t ≈ 16 s; e_eiffel1 turning at his NE halt sweeps Ave de la Bourdonnais every
    // ~36 s from t ≈ 22 s): Sniper & Spy walk west of the Café de la Seine and lie down out of e1's near band, while the
    // Green Beret walks round the corner house east of his start onto the avenue's pavement and lies down there — more
    // than 18 m from every step of e_eiffel1's beat, so the patrol never has him in his near band (the only band that
    // sees a man lying down).
    await D.parallel(
      async () => { await walkWay(D, 'sniper', [[279.0, 147.0]], 0.8); await D.stance('sniper', 'crawl'); },
      async () => { await walkWay(D, 'spy', [[279.0, 144.0]], 0.8); await D.stance('spy', 'crawl'); },
      async () => { await walkWay(D, 'greenberet', [[110.0, 173.5], [116.5, 177.0]], 0.8); await D.stance('greenberet', 'crawl'); },
    );

    // e_eiffel1 watches the avenue from his NE halt (101, 190), turns and walks back SW to his halt under the Eiffel
    // Tower: the moment he has turned and set off (his back to us; a walking man looks straight ahead), the Green Beret
    // gets up and closes in behind him, knifing him before he turns at the far end of his beat.
    await D.until(() => e1.isMoving && e1.x > 99.0 && Math.cos(e1.heading - deg(212)) > 0.985, 120, 'e_eiffel1 turned SW off his NE halt');
    await D.stance('greenberet', 'stand');
    await stalk(D, 'greenberet', e1, 'knife', { label: 'e_eiffel1 knifed' });
    D.checkpoint('A1 Champ de Mars patrol e_eiffel1 knifed');

    // Slip straight underneath the Eiffel Tower arch behind sentry e_eiffel2 (facing Pont d'Iéna) and knife him
    await walkWay(D, 'greenberet', [[80.0, 177.0], [74.8, 173.5]], 0.9);
    D.ability('greenberet', 'knife', e2);
    await D.until(() => !e2.alive, 25, 'e_eiffel2 knifed beneath Eiffel Tower');
    await D.idle('greenberet');

    // Cut the Wehrmacht radio-jammer directly beneath the Eiffel Tower arch (o1)!
    const jammer = D.item('eiffel_jammer');
    await walkWay(D, 'greenberet', [[76.0, 175.2]], 0.7);
    D.ability('greenberet', 'use', jammer);
    await D.until(() => D.world.objectives.find((o) => o.id === 'o1')?.done, 15, 'Eiffel Tower radio-jammer sabotaged (o1)');
    await D.idle('greenberet');
    D.checkpoint('A2 Eiffel Tower radio-jammer sabotaged (o1)');

    // Advance east on dry open streets (clearing ilot 35!) -> Rue Saint-Dominique, then down on the pavement while still
    // out of e_inv1's sight and crawl to (160, 140): 20 m west of his beat on the Esplanade, outside his near band.
    await walkWay(D, 'greenberet', [[92.0, 164.0], [92.0, 140.0], [108.0, 140.0], [147.0, 140.0]], 1.0, true);
    await D.stance('greenberet', 'crawl');
    await D.go('greenberet', 160.0, 140.0, { tol: 1.0, max: 60 });
    // e_inv1 has looked back north from his south halt and walks north up the Esplanade: the Green Beret gets up and
    // comes in from his left rear, knifing him before he turns at the north end of his beat.
    await D.until(() => einv.isMoving && einv.z < 149.0 && einv.z > 144.0 && Math.sin(einv.heading) < -0.985, 120, 'e_inv1 walking north off his south halt');
    await D.stance('greenberet', 'stand');
    await stalk(D, 'greenberet', einv, 'knife', { label: 'e_inv1 knifed on Esplanade des Invalides' });
    await walkWay(D, 'greenberet', [[183.0, 118.0], [209.0, 112.0]], 1.0, true);
    D.checkpoint('A3 Green Beret crosses Les Invalides to Pont de la Concorde');
  }],

  ['B', 'Spy: clear Café de la Seine alley & don the German officer uniform', async (D) => {
    const spy = D.c('spy');
    const e1 = D.get('e1');
    // Wait crawling west of Café de la Seine until e1 is fully facing NORTH leaving his south halt (full ~11s window, 0 exposure!)
    await D.until(() => e1.z > 141.5 && e1.z < 145.2 && Math.sin(e1.heading) < -0.92, 120, 'e1 leaving south halt heading north');
    await walkWay(D, 'spy', [[294.5, 143.5]], 0.9);
    D.ability('spy', 'syringe', e1);
    await D.until(() => !e1.alive, 25, 'e1 injected');
    await D.idle('spy');
    D.checkpoint('B1 alley guard e1 silenced behind Café de la Seine');

    const line = D.item('uniform_line');
    await walkWay(D, 'spy', [[300.2, 144.0]], 0.8);
    D.ability('spy', 'use', line);
    await D.until(() => spy.disguised || spy.has('uniform'), 20, 'Spy picks up uniform');
    await D.idle('spy');
    if (!spy.disguised) {
      D.ability('spy', 'uniform');
      await D.until(() => spy.disguised, 15, 'Spy wears German officer uniform');
      await D.idle('spy');
    }
    D.checkpoint('B2 Spy in German officer uniform');
  }],

  ['C', 'Marine: swim unseen beneath the Seine to clear Place de la Concorde boat dock', async (D) => {
    const dv = D.c('diver');
    const e11 = D.get('e11');
    await walkWay(D, 'diver', [[222.0, 106.5]], 0.5);
    D.ability('diver', 'dive');
    await D.until(() => dv.underwater && !dv.currentAction, 10, 'Marine underwater');
    D.checkpoint('C1 Marine dives into the Seine');

    for (const [x, z] of [[221.4, 99.0], [221.4, 92.4]]) {
      D.order('diver', { type: 'move', x, z });
      await D.until(() => !dv.path && !dv.isMoving, 120, `Marine swims to (${x},${z})`);
    }
    D.ability('diver', 'dive');
    await D.until(() => !dv.diving && !dv.currentAction, 10, 'Marine surfaced at boat dock');
    await walkWay(D, 'diver', [[223.5, 89.5], [229.0, 90.0]], 0.7);
    D.ability('diver', 'harpoon', e11);
    await D.until(() => !e11.alive, 15, 'e11 harpooned');
    await D.idle('diver');
    await walkWay(D, 'diver', [[226.5, 90.2]], 0.7);
    await D.stance('diver', 'crawl');
    D.checkpoint('C2 boat dock sentry e11 harpooned');
  }],

  ['D', 'Blvd Saint-Germain & Île de la Cité: eliminate Kremer & ring the Bourdon of Notre-Dame (o3)', async (D) => {
    const sn = D.c('sniper');
    const e16 = D.get('e16');
    const kremer = D.get('kremer');
    // Disguised Spy walks east down Boulevard Saint-Germain and injects e4 at his east halt
    await spyInject(D, 'e4', [[302.0, 154.0], [326.0, 160.0], [355.0, 164.5]], (u) => u.x > 356.5 && u.brain?.atWait && u.brain.waitT > 1.8, 'e4 at east halt');

    // Sniper walks unobstructed along Blvd Saint-Germain to Left Bank quay opposite Parvis Notre-Dame
    await walkWay(D, 'sniper', [[296.0, 152.0], [334.0, 162.0], [372.0, 168.0], [387.0, 166.0]], 0.8);
    D.checkpoint('D1 Sniper on Left Bank quay opposite Notre-Dame');

    await D.until(() => Math.sin(kremer.heading) < 0.2, 120, 'Kremer facing away');
    D.ability('sniper', 'sniper', e16);
    await D.until(() => !e16.alive, 15, 'e16 sniped');
    await D.idle('sniper');
    await D.until(() => (sn._boltT ?? -1) <= D.t, 5, 'sniper bolt cycled');
    D.ability('sniper', 'sniper', kremer);
    await D.until(() => !kremer.alive, 15, 'Kremer eliminated');
    await D.idle('sniper');
    D.checkpoint('D2 Oberstleutnant Kremer eliminated on Parvis Notre-Dame');

    // Now that Kremer & e16 are gone, disguised Spy quietly injects Pont au Double guard e5 from behind (routing around Métro Saint-Michel!)
    await spyInject(D, 'e5', [[372.0, 169.0], [384.0, 167.0], [395.5, 168.8]], null, 'inject Pont au Double sentry e5');

    // Sniper crosses Pont au Double onto Île de la Cité, crawls into clear LOS at (394.5, 139.0), snipes e13 when his head sweeps west, & rings the Bourdon Bell (o3)!
    const e13 = D.get('e13');
    await walkWay(D, 'sniper', [[392.0, 167.0], [393.0, 158.0], [394.0, 147.0]], 0.9);
    await D.stance('sniper', 'crawl');
    await D.go('sniper', 394.5, 139.0, { tol: 0.9, max: 30 });
    await D.until(() => (sn._boltT ?? -1) <= D.t && headTheta(e13, D.t) > 0.28, 15, 'e13 head sweeping west away from Parvis');
    D.ability('sniper', 'sniper', e13);
    await D.until(() => !e13.alive, 15, 'e13 sniped across Grand Bras');
    await D.idle('sniper');
    await walkWay(D, 'sniper', [[395.8, 138.2]], 0.9);
    const bell = D.item('notre_dame_bell');
    D.ability('sniper', 'use', bell);
    await D.until(() => D.world.objectives.find((o) => o.id === 'o3')?.done, 15, 'Bourdon Bell of Notre-Dame rung (o3)');
    await D.idle('sniper');
    D.checkpoint('D3 Bourdon of Notre-Dame rung & Tricolore hoisted (o3)');

  }],

  ['E', 'Hôtel Meurice Kommandantur: cut master bridge switch (o2) & converge on Place de la Concorde', async (D) => {
    const dead = (...tags) => tags.every((t) => !D.get(t)?.alive);
    const e12 = D.get('e12');
    const sp = D.c('spy');
    await D.parallel(
      // Spy: across Pont Royal into the Kommandantur, the switch, the Pont Royal corridor, then e12 on the Champs-Élysées
      async () => {
        // Route cleanly across Pont Royal through the Kommandantur front gate at (264, 90)
        await walkWay(D, 'spy', [
          [384.0, 167.0], [372.0, 169.0], [352.0, 164.0], [304.0, 153.0], [276.0, 144.0], [276.5, 130.0], [278.5, 123.0],
          [279.0, 114.2], [280.5, 104.0], [275.0, 95.0], [264.0, 93.0], [264.0, 88.5], [269.0, 88.5],
        ], 1.0);
        D.checkpoint('E1 Spy inside Kommandantur courtyard');

        await spyInject(D, 'e8', [[270.0, 88.0]], (u) => u.x > 269.0 && u.brain?.atWait && u.brain.waitT > 1.8, 'e8 at east halt');
        await spyInject(D, 'e9', [[269.5, 82.5], [268.0, 81.2]], null, 'inject e9');

        const sw = D.item('bridge_switch');
        await walkWay(D, 'spy', [[264.2, 82.8]], 0.7);
        D.ability('spy', 'use', sw);
        await D.until(() => D.world.objectives.find((o) => o.id === 'o2')?.done, 15, 'Master Bridge Demolition Switch cut (o2)');
        await D.idle('spy');
        D.checkpoint('E2 Master Bridge Demolition Switch cut (o2)');

        // Exit through the front gate at (264, 90) & clear Pont Royal corridor so the Sniper walks cleanly to the dock
        await spyInject(D, 'e7', [[264.0, 90.8], [269.0, 90.8]]);
        await spyInject(D, 'e6', [[276.0, 95.5], [282.5, 101.5]]);
        await spyInject(D, 'e2', [[279.0, 114.2], [278.0, 124.5], [273.5, 129.0]]);
        await spyInject(D, 'e3', [[276.5, 128.0], [279.5, 125.5]]);

        // Disguised Spy sweeps west up the Champs-Élysées to silence patrol e12 so he cannot rush the Seine quay when
        // demo_truck blows! She runs only where nobody living has her in sight (a running officer is suspicious) and walks
        // the last stretch to the kerb beside the middle of his beat between (96, 47) and (130, 55). Uniformed, she lets
        // him walk past her; once his back is to her she follows and injects him from behind — well before the end of his
        // leg, where he would halt and turn round (a syringe drawn under his eyes would unmask her).
        await walkWay(D, 'spy', [[278.5, 123.0], [279.0, 114.2], [280.5, 104.0], [266.0, 96.0], [244.0, 92.0]], 1.0);
        await walkWay(D, 'spy', [[212.0, 86.0], [202.0, 74.0], [182.0, 66.0]], 1.2, true);
        await walkWay(D, 'spy', [[140.0, 60.0], [118.0, 56.5]], 1.0);
        const goingWest = () => e12.isMoving && Math.cos(e12.heading - deg(193)) > 0.985;
        const goingEast = () => e12.isMoving && Math.cos(e12.heading - deg(13)) > 0.985;
        // (she closes at ~1.3 m/s; he walks on (x − 96) / 0.9 s west or (130 − x) / 0.9 s east, then halts 3 s)
        const catchIn = () => (Math.hypot(sp.x - e12.x, sp.z - e12.z) - 3) / 1.3;
        const behind = () => (goingWest() && sp.x > e12.x + 2 && catchIn() < (e12.x - 96.0) / 0.9 - 1)
          || (goingEast() && sp.x < e12.x - 2 && catchIn() < (130.0 - e12.x) / 0.9 - 1);
        await D.until(() => !e12.alive || behind(), 120, 'e12 walks past the Spy');
        await stalk(D, 'spy', e12, 'syringe', { label: 'Spy injects e12 from behind' });
        // (nobody left alive on the avenue: she runs back to the dock behind the courtyard sentry e10, who faces east)
        await walkWay(D, 'spy', [[182.0, 66.0], [202.0, 74.0], [212.0, 86.0], [231.0, 90.5]], 1.2, true);
      },
      // Sniper: back across Pont au Double & west along the cleared Blvd Saint-Germain; across Pont Royal once its guards are down
      async () => {
        await walkWay(D, 'sniper', [[393.0, 158.0], [390.0, 170.0], [344.0, 162.0], [302.0, 152.0], [284.0, 146.0]], 1.0, true);
        await D.until(() => dead('e2', 'e3', 'e6', 'e7'), 400, 'Pont Royal corridor cleared');
        await walkWay(D, 'sniper', [[277.0, 144.0], [277.0, 129.0], [278.5, 123.0], [279.0, 114.2], [280.5, 104.0], [266.0, 96.0], [244.0, 91.5], [234.0, 88.5]], 1.0);
      },
      // Green Beret: across Pont de la Concorde to the boat dock once the Kommandantur courtyard guards (who look west
      // over its low wall towards the quay) are down
      async () => {
        await D.until(() => dead('e8', 'e9'), 400, 'Kommandantur courtyard cleared');
        await walkWay(D, 'greenberet', [[213.5, 108.0], [213.8, 97.8], [216.0, 90.2], [218.5, 89.0], [230.5, 90.5]], 1.0);
      },
    );
    D.checkpoint('E3 full squad converged at Place de la Concorde boat dock');
  }],

  ['F', 'Destroy demolition truck (o4) & escape west down the Seine past the Eiffel Tower (o5)', async (D) => {
    const drum1 = D.item('drum_1');
    const truck = D.world.byId('demo_truck');
    const boat = D.world.byId('pboat');
    await D.stance('diver', 'stand');
    for (const role of ['diver', 'greenberet', 'spy']) {
      D.ability(role, 'enterVehicle', boat);
    }
    await D.until(
      () => ['diver', 'greenberet', 'spy'].every((r) => D.c(r).vehicle === boat),
      45,
      'crew aboard patrol boat',
    );
    D.checkpoint('F1 crew aboard patrol boat');

    D.ability('sniper', 'sniper', drum1);
    await D.until(() => truck.destroyed || D.world.objectives.find((o) => o.id === 'o4')?.done, 15, 'demolition truck destroyed (o4)');
    D.checkpoint('F2 demolition munitions truck destroyed (o4)');

    D.ability('sniper', 'enterVehicle', boat);
    await D.until(() => D.c('sniper').vehicle === boat, 25, 'Sniper aboard patrol boat');

    // Marine pilots west down the entire curving Seine cleanly through the DEAD CENTER arch of all 4 west bridges!
    for (const [bx, bz] of [[213.8, 97.8], [177.4, 100.8], [142.0, 104.0], [116.0, 112.5], [108.3, 114.2], [100.0, 116.0], [86.0, 126.5], [58.0, 162.4], [42.0, 190.0]]) {
      if (D.world.game?.state === 'won') break;
      D.order('diver', { type: 'move', x: bx, z: bz, fast: true });
      await D.until(() => Math.hypot(boat.x - bx, boat.z - bz) < 5.5 || D.world.game?.state === 'won', 60, `patrol boat to (${bx},${bz})`);
    }
    await D.until(() => !D.world.game || D.world.game.state === 'won', 45, 'Mission complete (o5)');
    D.checkpoint('F3 escaped down the Seine past the Eiffel Tower — Mission complete');
  }],
];

export async function solve(D, ctx = {}) {
  D.straightDashes = true;
  for (const [id, title, fn] of STAGES) {
    if (ctx.from && id < ctx.from) continue;
    ctx.onStage?.(id, title, D.t);
    await fn(D, ctx);
    if (ctx.until && id >= ctx.until) break;
  }
  return D.checkpoints;
}
