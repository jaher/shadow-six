/** The character library can miss its early deadline and still beat the
 * terrain build. Exercise the real loader and keep the body choice atomic. */
export const timeout = 180000;

export default async function lateCast(page, t) {
  let release;
  const blocked = new Promise(done => { release=done; });
  await page.route('**/characters/manifest.json', async route => {
    await blocked;
    await route.continue();
  });
  try {
    const timedOut = await page.evaluate(async () => {
      const api = await import('/src/art/unit-model.js');
      window.lateMission = { id:'m01', theater:'snow', commandos:[{role:'greenberet'}], enemies:[] };
      try {
        await api.prepareCharacters(window.lateMission, { timeoutMs: 10 });
        return false;
      } catch (e) {
        return e.message==='character library timeout' && !api.characterContext().ready;
      }
    });
    t(timedOut,'a stalled library leaves the fallback available');
  } finally {
    release();
  }
  const state=await page.evaluate(async () => {
    const api = await import('/src/art/unit-model.js');
    const models = await import('/src/art/humanoid-real.js');
    await models.loadCharacterLibrary();
    const def = window.lateMission;
    const wrong = api.acceptLateCharacters({...def});
    const first = api.acceptLateCharacters(def);
    const again = api.acceptLateCharacters(def);
    const ready = api.characterContext().ready;
    api.releaseCharacters();
    return {wrong,first,again,ready,released:!api.characterContext().ready};
  });
  t(!state.wrong && state.first && state.ready,'the correct mission adopts its library before spawning');
  t(!state.again && state.released,'a later unit cannot reassign the squad');
}
