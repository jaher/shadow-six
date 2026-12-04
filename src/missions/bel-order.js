/**
 * The Behind Enemy Lines campaign in play order, by mission id: the one source of the BEL campaign numbers (pure, no
 * imports). The campaign number of a mission is its place here (1-based), and since 2026-12-04 every BEL id is its
 * campaign number (m01–m14, m15 our own "Paris Burning" (22 August 1944, between D-Day Kick Off and The End of the
 * Butcher), m16–m21 the last six of the original twenty; core/mission-ids.js has the ids they had before).
 *
 *   1–7 Norway · 8–12 North Africa · 13–16 Normandy (13 David and Goliath, 14 D-Day Kick Off, 15 Paris Burning,
 *   16 The End of the Butcher) · 17–19 The Rhine · 20–21 Final Assault (21 Operation Valhalla)
 *
 * Everything keyed to a mission (the solutions, the art, the narration, the loading stills) follows its id; the §8.3
 * password slot keeps the number of the id a mission had when its codes were first issued (core/mission-ids.js).
 * @module missions/bel-order
 */

export const BEL_ORDER = Object.freeze([
  'm01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', // Norway
  'm08', 'm09', 'm10', 'm11', 'm12', // North Africa
  'm13', 'm14', 'm15', 'm16', // Normandy (m15 Paris Burning, 22 Aug 1944)
  'm17', 'm18', 'm19', // The Rhine
  'm20', 'm21', // Final Assault
]);

/** The mission behind the §8.2 rank gate: Operation Valhalla (id m21), whatever its campaign number. */
export const RANK_GATED_MISSION = 'm21';

/** BEL campaign number of a mission id (1-based), 0 when the id is not a BEL campaign mission (m00, b00, eNN, …). */
export function belNumber(id) {
  return BEL_ORDER.indexOf(id) + 1;
}

/** Id of the BEL campaign mission numbered `n`, or null. */
export function belMissionAt(n) {
  return (Number.isInteger(n) && BEL_ORDER[n - 1]) || null;
}
