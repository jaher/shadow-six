/**
 * BEL Bonus Mission (m21) "Paris Burning" (src/missions/m21_paris_burning.js, src/missions/scripts/m21.js):
 * Full zero-detection stealth solution spanning the ENTIRE real-proportion 440 × 240 m Paris layout:
 *   A  Green Beret slips through the Champ de Mars under the Eiffel Tower arch, silences the Eiffel garrison
 *      (e_eiffel1, e_eiffel2), sabotages the Wehrmacht radio-jammer (o1), and advances east through the 7th Arr.
 *      and Esplanade des Invalides (clearing e_inv1) to Pont de la Concorde.
 *   B  Behind Café de la Seine, Spy injects alley patrol e1 and dons the German officer uniform (uniform_line).
 *   C  Marine slips into the Seine at Quai d'Orsay water-steps, dives unseen beneath the Seine to Place de la
 *      Concorde boat dock, surfaces behind e11 and harpoons him, securing pboat.
 *   D  Disguised Spy clears Blvd Saint-Germain (e4) and Pont au Double south guard (e5); Sniper shoots e16 and
 *      Oberstleutnant Kremer across the Petit Bras, then crosses Pont au Double onto Île de la Cité, snipes
 *      Pont au Change sentry e13 when his head sweeps west, and rings the Great Bourdon Bell of Notre-Dame (o3).
 *   E  Disguised Spy marches across Pont Royal into Hôtel Meurice Kommandantur on Rue de Rivoli, injects e8 & e9,
 *      cuts the Master Bridge Demolition Switch (o2), clears Pont Royal corridor (e7, e6, e2, e3) and Champs-Élysées
 *      patrol e12, while the whole team converges on Place de la Concorde boat dock.
 *   F  Marine, Green Beret & Spy board pboat; Sniper shoots fuel drum drum_1 over the iron railing to obliterate
 *      demo_truck (o4), steps aboard pboat, and Marine pilots west down the curving Seine under Pont de la Concorde,
 *      Pont Alexandre III, Pont de l'Alma & Pont d'Iéna past the Eiffel Tower to Mission complete (o5).
 */
import { headTheta } from '../../src/ai/perception.js';

async function walkWay(D, role, pts, tol = 0.8, run = false) {
  await D.stance(role, 'stand');
  for (const [x, z] of pts) {
    await D.go(role, x, z, { tol, run, max: 140 });
  }
}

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

export const STAGES = [
  ['A', 'Green Beret: sabotage the Eiffel Tower radio-jammer (o1) & cross Champ de Mars to Les Invalides', async (D) => {
    const e1 = D.get('e_eiffel1');
    const e2 = D.get('e_eiffel2');
    const einv = D.get('e_inv1');

    // Tuck Sniper & Spy crouching/crawling west of Café de la Seine (d > 19.5 m from e1 -> 0 exposure in e1's far band!)
    await D.stance('sniper', 'crawl');
    await D.stance('spy', 'crawl');
    D.order('sniper', { type: 'move', x: 279.0, z: 147.0 });
    D.order('spy', { type: 'move', x: 279.0, z: 144.0 });

    // Crawl well clear NE of Champ de Mars (outside e_eiffel1's near band!), wait until he turns NW away from us, walk silently & knife!
    await D.stance('greenberet', 'crawl');
    await D.go('greenberet', 106.5, 179.5, { tol: 0.8, max: 60 });
    await D.until(() => e1.x > 96.5 && Math.cos(e1.heading) < -0.5, 120, 'e_eiffel1 turning NW toward Eiffel Tower');
    await D.stance('greenberet', 'stand');
    await D.go('greenberet', 98.5, 188.0, { tol: 1.8, max: 20 });
    D.ability('greenberet', 'knife', e1);
    await D.until(() => !e1.alive, 25, 'e_eiffel1 knifed');
    await D.idle('greenberet');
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

    // Advance east on dry open streets (clearing ilot 35!) -> Rue Saint-Dominique -> wait west of Esplanade outside e_inv1's near band!
    await walkWay(D, 'greenberet', [[92.0, 164.0], [92.0, 140.0], [108.0, 140.0], [156.0, 140.0]], 1.0, true);
    await D.stance('greenberet', 'crawl');
    await D.go('greenberet', 167.5, 140.0, { tol: 1.0, max: 60 });
    await D.until(() => einv.z > 136.0 && einv.z < 141.5 && Math.sin(einv.heading) < -0.5, 120, 'e_inv1 walking north past Esplanade midline');
    await D.stance('greenberet', 'stand');
    await D.go('greenberet', 179.0, 139.0, { tol: 1.6, max: 25 });
    D.ability('greenberet', 'knife', einv);
    await D.until(() => !einv.alive, 25, 'e_inv1 knifed on Esplanade des Invalides');
    await D.idle('greenberet');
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
    await spyInject(D, 'e4', [[302.0, 154.0], [326.0, 160.0], [355.0, 164.5]], (u) => u.x > 356.5 && u.brain?.atWait, 'e4 at east halt');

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

    // Return back across Pont au Double & west along clear Blvd Saint-Germain
    await walkWay(D, 'sniper', [[393.0, 158.0], [390.0, 170.0], [344.0, 162.0], [302.0, 152.0], [284.0, 146.0]], 1.0, true);
  }],

  ['E', 'Hôtel Meurice Kommandantur: cut master bridge switch (o2) & converge on Place de la Concorde', async (D) => {
    // Route cleanly across Pont Royal through the Kommandantur front gate at (264, 90)
    await walkWay(D, 'spy', [
      [384.0, 167.0], [372.0, 169.0], [352.0, 164.0], [304.0, 153.0], [276.0, 144.0], [276.5, 130.0], [278.5, 123.0],
      [279.0, 114.2], [280.5, 104.0], [275.0, 95.0], [264.0, 93.0], [264.0, 88.5], [269.0, 88.5],
    ], 1.0);
    D.checkpoint('E1 Spy inside Kommandantur courtyard');

    await spyInject(D, 'e8', [[270.0, 88.0]], (u) => u.x > 269.0 && u.brain?.atWait, 'e8 at east halt');
    await spyInject(D, 'e9', [[269.5, 82.5], [268.0, 81.2]], null, 'inject e9');

    const sw = D.item('bridge_switch');
    await walkWay(D, 'spy', [[264.2, 82.8]], 0.7);
    D.ability('spy', 'use', sw);
    await D.until(() => D.world.objectives.find((o) => o.id === 'o2')?.done, 15, 'Master Bridge Demolition Switch cut (o2)');
    await D.idle('spy');
    D.checkpoint('E2 Master Bridge Demolition Switch cut (o2)');

    // Exit through the front gate at (264, 90) & clear Pont Royal corridor so Sniper & Spy walk cleanly to Place de la Concorde dock
    await spyInject(D, 'e7', [[264.0, 90.8], [269.0, 90.8]]);
    await spyInject(D, 'e6', [[276.0, 95.5], [282.5, 101.5]]);
    await spyInject(D, 'e2', [[279.0, 114.2], [278.0, 124.5], [273.5, 129.0]]);
    await spyInject(D, 'e3', [[276.5, 128.0], [279.5, 125.5]]);

    // Team converges on Place de la Concorde dock from across Paris:
    // Green Beret crosses Pont de la Concorde directly from Les Invalides; Spy & Sniper cross Pont Royal!
    await walkWay(D, 'greenberet', [[213.5, 108.0], [213.8, 97.8], [216.0, 90.2], [218.5, 89.0], [230.5, 90.5]], 1.0);
    await walkWay(D, 'spy', [[278.5, 123.0], [279.0, 114.2], [280.5, 104.0], [266.0, 96.0], [244.0, 92.0], [231.0, 90.5]], 1.0);
    // Disguised Spy sweeps west up the Champs-Élysées to silence patrol e12 so he cannot rush the Seine quay when demo_truck blows!
    await walkWay(D, 'spy', [[212.0, 86.0], [202.0, 74.0], [168.0, 61.0]], 1.2, true);
    await spyInject(D, 'e12', [[134.0, 56.0]], (u) => u.x > 125.0 && u.brain?.atWait, 'e12 at east Champs-Élysées halt');
    await walkWay(D, 'spy', [[168.0, 61.0], [202.0, 74.0], [212.0, 86.0], [231.0, 90.5]], 1.2, true);
    await walkWay(D, 'sniper', [[277.0, 144.0], [277.0, 129.0], [278.5, 123.0], [279.0, 114.2], [280.5, 104.0], [266.0, 96.0], [244.0, 91.5], [234.0, 88.5]], 1.0);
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
