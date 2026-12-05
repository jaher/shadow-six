/**
 * @renumber-skip (the old ids are here on purpose: this module is the record of the renumbering)
 *
 * BEL mission ids before and after the renumbering of 2026-12-04 (pure, no imports). Paris Burning, our own mission,
 * plays 15th in the campaign (missions/bel-order.js); since then every BEL id is its campaign number again:
 *
 *   old id → new id
 *   m21    → m15   Paris Burning
 *   m15    → m16   The End of the Butcher
 *   m16    → m17   Stop Wildfire
 *   m17    → m18   Before Dawn
 *   m18    → m19   The Force of Circumstance
 *   m19    → m20   Frustrate Retaliation
 *   m20    → m21   Operation Valhalla
 *
 * What still speaks the old ids, and goes through here:
 *   - records written before the renumbering (careers, quick / slot / auto saves, profiles' last operation):
 *     migrateMissionId, once per record (each record carries the version it was written with);
 *   - the §8.3 password slot (passwordSlot): a code always opens the mission it opened when it was issued, so a
 *     mission's slot stays the number of its id at the time (Paris: slot 21, seq 40; The End of the Butcher: 15 …);
 *   - seeds: every hash that took a mission id (the soldiers' looks and jitter, library picks, flyovers, the castle
 *     art's Geo seeds) takes seedKey(id), the id it had, so the same mission draws and plays byte for byte as before.
 * tools/dev/renumber-bel-missions.mjs (which renamed the files and the code) has the same table.
 * @module core/mission-ids
 */

/**
 * Version of the mission ids: 1 before the renumbering, 2 since (the ids follow the campaign order). A record keyed by
 * mission ids that cannot say which ids it was written on (the debug level select's thumbnails, debug/debug-thumbs.js)
 * carries it, so one from before the renumbering is never taken for today's mission of the same id.
 */
export const IDS_VERSION = 2;

/** old id → new id. */
export const RENUMBERED = Object.freeze({ m21: 'm15', m15: 'm16', m16: 'm17', m17: 'm18', m18: 'm19', m19: 'm20', m20: 'm21' });

/** new id → old id (the id a mission had before the renumbering, for its seeds and its password slot). */
export const LEGACY_ID = Object.freeze(Object.fromEntries(Object.entries(RENUMBERED).map(([o, n]) => [n, o])));

/** The id a record written before the renumbering means today (anything else unchanged: m01–m14, e01, b00 …). */
export function migrateMissionId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(RENUMBERED, id) ? RENUMBERED[id] : id;
}

/** The id a mission had before the renumbering (its own id for every mission that kept it). */
export function legacyId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_ID, id) ? LEGACY_ID[id] : id;
}

const LEAD = /^m(1[5-9]|2[01])(?![0-9])/;

/**
 * The string a seed / hash takes for a key that starts with a mission id ('m16', 'm16:e12', 'm21:moat', `${id}|…`):
 * the same key with the mission's id before the renumbering, so every seed is the one the mission always had.
 * Anything that does not start with one of the seven renamed ids (and non-strings) comes back as it is.
 */
export function seedKey(key) {
  if (typeof key !== 'string') return key;
  const m = LEAD.exec(key);
  return m ? LEGACY_ID[m[0]] + key.slice(m[0].length) : key;
}

/**
 * §8.3 password slot of a BEL mission id: the number of the id it had when codes were first issued for it (m07 → 7,
 * m16 The End of the Butcher → 15, m15 Paris Burning → 21), 0 for an id that is no `mNN`.
 */
export function passwordSlot(id) {
  const m = /^m(\d+)$/.exec(legacyId(id) ?? '');
  return m ? +m[1] : 0;
}
