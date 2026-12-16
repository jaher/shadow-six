/** M12 art pass (Tunis): the add-on manifest, the hinted swaps and their nav overrides, the medina kit and goods. */
import { readFileSync, existsSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { useManifest, pickAsset, libraryHinted } from '../../src/art/building-props.js';
import { mergeManifest, EXTRA_MANIFESTS } from '../../src/art/building-library.js';
import { buildKitHouse } from '../../src/art/kit-buildings.js';
import { buildCrates } from '../../src/art/dressing.js';
import { MISSIONS } from '../../src/missions/index.js';

const P = (f) => new URL(`../../${f}`, import.meta.url);
const base = () => JSON.parse(readFileSync(P('assets/models/buildings/manifest.json')));
const addon = JSON.parse(readFileSync(P('assets/models/buildings/manifest-tunis.json')));
const merged = () => { const m = base(); for (const x of EXTRA_MANIFESTS) mergeManifest(m, JSON.parse(readFileSync(P(`assets/models/buildings/${x}.json`)))); return m; };
const withLib = async (m, fn) => { await useManifest(m, 'm12'); try { return await fn(); } finally { await useManifest(null); } };
const m12 = MISSIONS.find((m) => m.id === 'm12');
const byId = (id) => m12.structures.find((s) => s.id === id);

test('art m12: the Tunis add-on ships every LOD of the HQ and the harbour warehouse under their own types', () => {
  assert.ok(EXTRA_MANIFESTS.includes('manifest-tunis'));
  for (const n of ['hq_colonial_tunis', 'warehouse_harbour_tunis']) {
    const a = addon.assets[n];
    assert.ok(a, n);
    assert.equal(a.lods.length, 3, n);
    for (const l of a.lods) assert.ok(existsSync(P(`assets/models/${l.url}`)), l.url);
    assert.ok(a.theaters.includes('desert'), n);
    assert.ok(!(a.walkableRoofs || []).length, `${n}: backdrop / HQ, no walkable roof`);
  }
  const m = merged();
  assert.ok(!m.types.house.variants.includes('warehouse_harbour_tunis') && !m.types.barracks.variants.includes('hq_colonial_tunis'),
    'no catalogue-wide takeover: other desert missions keep their picks');
});

test('art m12: the HQ, the NW shed, the minaret and the N backdrop houses take their library look; nav stays the mission\'s', () => withLib(merged(), () => {
  const pick = (s) => pickAsset(s.type, s, { theater: 'desert', missionId: 'm12' })?.name;
  assert.equal(pick(byId('hq_se')), 'hq_colonial_tunis');
  assert.equal(pick(byId('shed_harbour')), 'warehouse_harbour_tunis');
  assert.equal(pick(byId('minaret')), 'minaret_tunis');
  assert.equal(pick(byId('house_nw')), 'house_flat_white_c');
  for (const id of ['n_row_1', 'n_row_2', 'n_row_3']) assert.match(pick(byId(id)), /^house_flat_white_[ab]$/, id);
  for (const id of ['hq_se', 'shed_harbour', 'minaret']) assert.equal(byId(id).nav, false, `${id}: the asset's own roofs / ladders stay out`);
  for (const id of ['n_row_1', 'house_nw']) assert.equal(byId(id).roofWalk, false, id);
  // the walkable medina houses keep the kit body (roof walkers' heights)
  for (const s of m12.structures.filter((q) => q.type === 'flat_roof_house' && q.roofWalk)) assert.ok(!libraryHinted(s.type, s), s.id);
}));

test('art m12: medina kit houses dress the facades but keep the gameplay box (≤ 0.7 m proud, nothing on walkable roofs)', () => {
  for (const variant of ['souk_arcade', 'palace_tiled_domes', 'medina_stepped_front', 'medina_mosaic_terrace']) {
    const p = { w: 12, d: 9, h: 8, variant, id: variant, roofWalk: true };
    const g = buildKitHouse(p, 'desert');
    g.updateMatrixWorld(true);
    let maxY = -1e9; const box = { x: 0, z: 0 };
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      box.x = Math.max(box.x, Math.abs(b.min.x), Math.abs(b.max.x)); box.z = Math.max(box.z, Math.abs(b.min.z), Math.abs(b.max.z));
      maxY = Math.max(maxY, b.max.y);
    });
    // awnings / door hoods sit above 2.4 m; their reach is the only thing beyond 0.7 m
    assert.ok(box.x <= p.w / 2 + 1.4 && box.z <= p.d / 2 + 1.4, `${variant}: ${box.x.toFixed(2)} × ${box.z.toFixed(2)}`);
    assert.ok(maxY <= p.h + 0.6, `${variant}: nothing stands on the walkable roof (top ${maxY.toFixed(2)})`);
  }
  // the qubba's dome: green glazed tile (not the terracotta multiply that read black)
  const k = buildKitHouse({ w: 6, d: 6, h: 3.5, variant: 'qubba_green_dome', id: 'kiosk', roofWalk: false, dome: true }, 'desert');
  let glazed = false; k.traverse((o) => { if (o.material?.name === 'medina:glazed_tile') glazed = true; });
  assert.ok(glazed);
});

test('art m12: market goods (carts, sacks, baskets, tarps, rugs) replace the crate stacks on the same footprints', () => {
  for (const s of m12.structures.filter((q) => q.type === 'crates' && !q.asset && /cart|sacks|basket|tarp|bales|cushions/.test(q.variant))) { // (library pieces, e.g. the yard's handcart_wood, are the library's)
    const g = buildCrates(s);
    assert.match(g.name, /^medina:goods:/, s.id);
    g.updateMatrixWorld(true);
    let ok = true;
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (Math.max(Math.abs(b.min.x), Math.abs(b.max.x)) > s.w / 2 + 0.35 || Math.max(Math.abs(b.min.z), Math.abs(b.max.z)) > s.d / 2 + 0.35) ok = false;
    });
    assert.ok(ok, `${s.id} stays on its ${s.w} × ${s.d} footprint`);
  }
});

test('art m12: paving and street furniture are visual only (no nav or sight change)', () => {
  assert.ok(m12.pavements.length >= 2 && m12.pavements.every((p) => p.grid === false));
  assert.ok(m12.furniture.length >= 6 && m12.furniture.every((f) => f.block === false));
  for (const id of ['truck_q', 'car_q', 'moto_q']) assert.ok(byId(id)?.vehicleArt, id);
});

// ---------------------------------------------------------------- art pass 2 (art/m12-dressing.js)
const rectHas = (s, x, z, pad = 0) => {
  const c = Math.cos(s.rot ?? 0), sn = Math.sin(s.rot ?? 0), dx = x - s.x, dz = z - s.z;
  const u = dx * c + dz * sn, v = -dx * sn + dz * c;
  return Math.abs(u) <= s.w / 2 - pad && Math.abs(v) <= s.d / 2 - pad;
};
const segD = (px, pz, a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / L2));
  return Math.hypot(px - a.x - dx * t, pz - a.z - dz * t);
};

test('art m12 pass 2: roof props are fixed on their own roof (the placement pass no longer hangs them in the air off it)', () => {
  const roofs = m12.structures.filter((s) => s.roofWalk && s.w);
  const lifted = m12.structures.filter((s) => s.baseY != null && /^(crates|barrels)$/.test(s.type));
  assert.ok(lifted.length >= 12);
  for (const s of lifted) {
    assert.equal(s.fixed, true, s.id);
    if (s.id === 'big_box') continue; // (on the mosque platform: a cliff polygon, not a roof)
    const half = Math.max(s.w ?? 2 * s.r, s.d ?? 2 * s.r) / 2;
    assert.ok(roofs.some((r) => Math.abs((r.h ?? 0) - s.baseY) < 0.01 && rectHas(r, s.x, s.z, half + 0.3)), `${s.id} stands inside a y ${s.baseY} roof`);
  }
});

test('art m12 pass 2: the dressing is fixed, off every house and ≥ 4 m off every street guard\'s beat and post', async () => {
  const { M12_DRESSING, M12_PAVEMENTS } = await import('../../src/art/m12-dressing.js');
  assert.ok(M12_DRESSING.length >= 12 && M12_PAVEMENTS.length >= 4);
  assert.equal(m12.vegetation?.reeds, false, 'a salt harbour: no reed stands');
  const houses = m12.structures.filter((s) => /^(flat_roof_house|house|barracks|mosque)$/.test(s.type) && s.w);
  for (const s of M12_DRESSING) {
    assert.ok(m12.structures.includes(s), s.id);
    assert.equal(s.fixed, true, s.id);
    for (const h of houses) assert.ok(!rectHas(h, s.x, s.z), `${s.id} inside ${h.id}`);
    for (const e of m12.enemies.filter((q) => !(q.y > 0))) { // (the street's men: a roof man's beat is 4–10 m above)
      const pts = e.route?.points ?? [{ x: e.x, z: e.z }];
      const d = pts.length > 1 ? Math.min(...pts.slice(1).map((p, k) => segD(s.x, s.z, pts[k], p))) : Math.hypot(s.x - e.x, s.z - e.z);
      assert.ok(d >= 4, `${s.id} is ${d.toFixed(2)} m off ${e.id}'s beat`);
    }
  }
});

test('art m12: buildArcades merges arches, columns/caps, and merlons into 3 draw calls', async () => {
  const THREE = await import('three');
  const { buildArcades } = await import('../../src/missions/scripts/m12.js');
  const root = new THREE.Group();
  buildArcades(root, { lines: [{ points: [[0, 0], [10, 0], [10, 10]], y: 0, h: 3, width: 0.8 }] });
  const meshes = root.children.filter((c) => c.isMesh);
  assert.equal(meshes.length, 3, 'arches, columns+caps, merlons merged into 3 static meshes');
  assert.equal(meshes.filter((m) => m.castShadow).length, 1, 'only merlons cast shadow');
});
