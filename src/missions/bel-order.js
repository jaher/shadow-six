/**
 * The Behind Enemy Lines campaign in play order, by mission id: the one source of the BEL campaign numbers (pure, no
 * imports). The campaign number of a mission is its place here (1-based). The ids are the files' (m01–m20 the
 * original twenty, m21 our own "Paris Burning"), so a number and an id differ from M15 on: Paris (22 August 1944) sits
 * at its place in history between D-Day Kick Off (25 May) and The End of the Butcher (26 August).
 *
 *   1–7 Norway · 8–12 North Africa · 13–16 Normandy (13 David and Goliath, 14 D-Day Kick Off, 15 Paris Burning,
 *   16 The End of the Butcher) · 17–19 The Rhine · 20–21 Final Assault (21 Operation Valhalla, id m20)
 *
 * Everything that is keyed to a mission (the solutions, the art, the narration, the loading stills, the §8.3 password
 * slot) keeps its id; only what the player reads as "Mission N" and the campaign's order follow this list.
 * @module missions/bel-order
 */

export const BEL_ORDER = Object.freeze([
  'm01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', // Norway
  'm08', 'm09', 'm10', 'm11', 'm12', // North Africa
  'm13', 'm14', 'm21', 'm15', // Normandy (m21 Paris Burning, 22 Aug 1944)
  'm16', 'm17', 'm18', // The Rhine
  'm19', 'm20', // Final Assault
]);

/** The mission behind the §8.2 rank gate: Operation Valhalla (id m20), whatever its campaign number. */
export const RANK_GATED_MISSION = 'm20';

/** BEL campaign number of a mission id (1-based), 0 when the id is not a BEL campaign mission (m00, b00, eNN, …). */
export function belNumber(id) {
  return BEL_ORDER.indexOf(id) + 1;
}

/** Id of the BEL campaign mission numbered `n`, or null. */
export function belMissionAt(n) {
  return (Number.isInteger(n) && BEL_ORDER[n - 1]) || null;
}
