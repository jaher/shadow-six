# Shadow Six — Building Texture & Roof UV Audit

**Branch:** `building-textures-audit` (off `origin/master` `237d9f54`)
**Date:** 2026-12-15
**Scope:** All **29 playable missions** (`m01`–`m21` BEL + `e01`–`e08` LIGHTS OUT) — **531 building structures** across all **425 building-library GLBs (1,270 LOD0/LOD1/LOD2 files)** plus all procedural building kits (`castle-kit.js`, `kit-buildings.js`, `e04-dressing.js`, `e01-kit.js`, `e03-kit.js`, `e05-dressing.js`, `e06-dressing.js`, `e07-kit.js`, `e08-kit.js`, `naples-kit.js`, `m15-paris.js`, `m21-castle.js`, `m21-church.js`).

---

## Audit Findings (Root Causes)

Automated per-triangle 3D UV-Jacobian analysis across all **1,270 building GLBs** and all procedural roof builders uncovered **four systematic roof-texture defects**:

1. **Building-library LOD1 & LOD2 decimation UV shredding (168 LOD1 + 172 LOD2 GLBs):**
   - Blender's Decimate modifier collapsed vertices across roof UV seams and slope subdivisions without reprojecting UVs, leaving ~170 pitched-roof buildings (`garage_brick`, `station_halt_be`, `station_rail_a/b`, `house_belgian_brick_a/b/c/w`, `farmhouse_mosan_a/b`, `farmhouse_normandy_a/b/c`, `house_halftimber_a/b/c/d/e`, `chateau_hq`, `villa_hq`/`_b`/`_snow`, `church_village_a/b`, `mine_office_de`, `boiler_house_de`, `hut_timber_de`, `watermill_b`, `castle_gate`, `barracks_a/b/c`, `hangar_a`, `tank_shed_de`, `warehouse_harbour_tunis`, snow roofs, etc.) with **2×–40× stretched**, **20°–60° diagonally sheared**, **3×–4× oversized** roof tiles whenever drawn at LOD1 (`0.4 ≤ zoom < 0.8` on high/medium, or all zooms on low) or LOD2.
2. **Building-library LOD0 authored roof UV errors (64 LOD0 GLBs):**
   - `hangar` / `hangar_a` / `hangar_destroyed` (`corrugated_rust` 57.7 m² & `corrugated_galv` 93 m² rotated 90°), `tank_shed_de` (`corrugated_galv` 62.5 m² rotated 90°), `fuel_depot` (`corrugated_zinc`/`corrugated_rust` rotated 32°–90° and 0.5× scale), `station_rail_a`/`b` (`roof_slate` 40.9× stretch / 6.5× mixed scale), `lighthouse` family (14 m² slate/terracotta wing rotated 90°), `lean_to_mud_bq` (`roof_thatch` & `corrugated_rust` rotated 90°), `house_stone_store_bq`, `sandbag_bunker_thatch_bq`, `barracks_corr_ic`, `barn_a_snow` / `barracks_a_snow` / `barracks_cd_snow` (stretched/skewed snow blankets).
3. **Procedural `castle-kit.js` pitched/hipped roof box-projection (`e02`, `e03`, `e05`, `e06`, `e07`, `m21`):**
   - `Geo.build()` projected sloped roofs onto world `[x, z]` (or `[z, y]` / `[-x, y]` for steep pitches), rotating hip-end roof tiles **90° sideways** on axis-aligned hip roofs (`e05` officers' quarters) and skewing courses **20°–45° diagonally** (with up to `1.52×` stretch) on rotated buildings (`m21` castle roofs at `-20°`/`-30°`, `e02`, `e03`, `e05`).
4. **Procedural `e04-dressing.js` tipping-tower pyramid roof & `kit-buildings.js` pitched roofs:**
   - `e04-dressing.js` `buildScreens()` built the 12 m × 14 m colliery tipping-tower hip roof with raw `THREE.ConeGeometry` `[0..1]` UVs, stretching a single corrugated-iron tile across the entire 60 m perimeter (~7.5× oversized blurry zebra stripes).
   - `kit-buildings.js` `buildKitHouse()` mapped pitched `ExtrudeGeometry` roofs with `boxUV(geo, 2)`, rotating roof tiles 90° sideways whenever `w < d`, stretching along pitch, and applying roof tiles to vertical gable wall triangles.

### Checks Verified Clean (No Action Needed)
- **Baked AO preservation:** 271/271 roof-bearing GLBs store baked AO on `uv1` (channel 1); 0 use channel 0.
- **Anti-tiling / repetition:** All building-library, dressing, castle-kit, and Paris M15 roof/wall materials already wire `antiTile()` (`kind: 'shift'` for courses, `'iso'` for plaster/snow/concrete).
- **Non-uniform placement scale:** `building-props.js` `fitScale()` already caps per-axis plan distortion to ≤ 12%.
- **Roof z-fighting:** `zfight.test.mjs` 27/27 green; no new coplanar roof overlaps introduced.
- **Roof-on-wall / wall-on-roof:** Verified remaining vertical slate faces (`house_halftimber_a`, `townhouse_corner_w`/`fr_stucco`) are authentic slate-hung gables / steep mansard roofs; curved `log_hewn` tops are cylindrical cabin logs; gable wall bleed fixed in `kit-buildings.js`.

---

## Fixes Implemented

1. **`src/art/roof-uv-fix.js` + `src/art/building-fixups.js` (`fixRoofUVs`):**
   - Runs once per loaded building GLB LOD template inside `applyAssetFixups` (after `nudgeCoplanar`/`roundRoofs`/`separateCoplanar`).
   - Detects bad roof triangles (degenerate, stretched `> 1.45×`, skewed `> 0.22`, rotated `> 12°` on directional finishes, or scale off canonical) and reprojects connected coplanar slope components onto the exact physical slope frame `hDir = normalize(up × N)`, `uSlope = normalize(N × hDir)` at canonical LOD0 scale, respecting `mat.map.flipY` (`v` increases downslope for glTF `flipY=false`).
   - Splits vertices only along UV seams (ridges/hips/valleys/eaves) while copying `position`, `normal`, `uv1` (baked AO), `color`, and `tangent` verbatim. Clean meshes incur zero mutations.
   - **Result across all 1,270 building GLBs:**
     - LOD0 bad roofs: **64 → 0**
     - LOD1 bad roofs: **168 → 0**
     - LOD2 bad roofs: **172 → 0**
2. **`src/art/castle-kit.js` (`Geo.build`):**
   - For directional roof materials (`roof_*`, `corrugated_*`, `tar_paper_batten`) on sloped faces (`0.15 < ny < 0.985`, without explicit `ov`), projects onto `(hDir, uSlope)` with `flipY=true` right-side-up upslope `v` (`0.00°` angle error, `1.00×` stretch on all 4 hips at any building rotation).
3. **`src/art/e04-dressing.js` (`buildScreens`):**
   - Replaced tipping-tower `ConeGeometry` raw `[0..1]` UVs with non-indexed slope-aligned corrugated-iron UVs at `2.5 m` tile scale matching the main washery shed roof.
4. **`src/art/kit-buildings.js` (`buildKitHouse`):**
   - Split pitched `ExtrudeGeometry` roofs into sloped roof pitches (slope-aligned UVs at `2.4 m` tile scale for both `w >= d` and `w < d`) and vertical gable triangles (assigned `wallMat` with `boxUV(2.2)` so roof tiles never bleed onto gable walls).
5. **`tests/unit/roof-uv-fix.test.mjs`:**
   - 4 unit tests covering LOD1 shredded gable repair + ridge seam split + `uv1` AO preservation, 90°-rotated corrugated roof repair + clean-mesh no-op + `aoMap` ch0 safety guard, `castle-kit.js` rotated `hipRoof` alignment, and `kit-buildings.js` pitched roof + gable wall separation.

---

## Per-Mission Summary (All 29 Missions)

| Mission | Buildings Checked | Defects Fixed (LOD0 / LOD1–2 / Procedural) | Local Before/After Pairs (never committed) |
| --- | --- | --- | --- |
| `m01` | 13 (7 GLB + 5 proc) | LOD1/2 (`relay_station_no`), `lighthouse` LOD0/1/2, `kit-buildings` pitched roofs | — |
| `m02` | 17 (6 GLB + 8 proc) | LOD1/2 (`nissen_hut_b`), `kit-buildings` pitched roofs | — |
| `m03` | 22 (6 GLB + 11 proc) | LOD1/2 (`log_cabin_a`), `kit-buildings` pitched roofs | — |
| `m04` | 23 (9 GLB + 7 proc) | LOD1/2 (`villa_hq_snow`, `log_cabin_a_snow`, `relay_station_no_snow`), `kit-buildings` | `m04/roof-villa-lod1-{before,after}.png` |
| `m05` | 32 (8 GLB + 5 proc) | LOD1/2 (`log_cabin_a/b`, `shed_tarred_be`), `kit-buildings` | — |
| `m06` | 33 (15 GLB) | LOD1/2 (`tower_round_log/stone`, `chateau_hq` family) | — |
| `m07` | 36 (18 GLB + 9 proc) | LOD1/2 (9 snow buildings incl. `barracks_b/c_snow`, `house_timber_a/b_snow`), `kit-buildings` | — |
| `m08` | 11 (9 GLB + 2 proc) | Clean GLB roofs; `kit-buildings` guard | — |
| `m09` | 17 (14 GLB) | LOD0 rotated roofs (4: `lean_to_mud_bq`, `house_stone_store_bq`, `sandbag_bunker_thatch_bq`, `tank_shed_open_bq`) | — |
| `m10` | 48 (18 GLB) | LOD0 rotated roof (`barracks_corr_ic`) + `hangar`/`hangar_a` library fix | — |
| `m11` | 35 (27 GLB) | LOD1/2 (`shed_lean_to_ms`) | — |
| `m12` | 27 (4 GLB + 22 proc) | Clean (flat/domed medina roofs) | — |
| `m13` | 8 (2 GLB + 6 proc) | Clean GLB roofs; `kit-buildings` guard | — |
| `m14` | 7 (1 GLB + 6 proc) | Clean GLB roofs; `kit-buildings` guard | — |
| `m15` | 10 custom Paris blocks | Clean (custom procedural zinc/slate/clay PBR roofs + `antiTile`) | — |
| `m16` | 10 (1 GLB + 9 proc) | Clean GLB roofs; `kit-buildings` guard | — |
| `m17` | 22 (16 GLB) | LOD1/2 shredded roofs (11: `station_halt_be`, `house_belgian_brick_a/b/c/w`, `farmhouse_mosan_a/b`, etc.) | `m17/roof-station-lod1-{before,after}.png`<br>`m17/roof-belgian-lod1-{before,after}.png` |
| `m18` | 18 (10 GLB + 5 proc) | LOD1/2 shredded roofs (8: `house_halftimber_b/c/d`, `hut_timber_barrack_a/b`, etc.), `kit-buildings` | — |
| `m19` | 23 (15 GLB) | LOD1/2 shredded roofs (10: `station_halt_be`, `house_belgian_brick_*`, `farmhouse_mosan_*`, etc.) | — |
| `m20` | 17 (5 GLB + 12 proc) | LOD1/2 (`mine_office_de`, `boiler_house_de`, `hut_timber_de`), `kit-buildings` | — |
| `m21` | 24 custom castle/village | `castle-kit.js` rotated saddle/hip roofs (`-20°`/`-30°`) + `chateau_hq` LOD1/2 | `m21/roof-castle-{before,after}.png` |
| `e01` | 2 (1 GLB + 1 proc) | Clean (`masseria` flat screed roof); `kit-buildings` guard | — |
| `e02` | 32 procedural Naples | `castle-kit.js` hip roofs (`naples-kit.js`) | — |
| `e03` | 5 (5 GLB + custom hall/villa) | LOD1/2 (`guard_hut_a`) + `castle-kit.js` `weatheredHipRoof` | — |
| `e04` | 13 (9 GLB + 3 proc) | LOD1/2 (4: `garage_brick`, `barracks_c`, `shed_tarred_be`, `station_rail_goods`) + tipping-tower `ConeGeometry` pyramid roof | `e04/roof-garage-lod1-{before,after}.png`<br>`e04/tipping-tower-roof-{before,after}.png` |
| `e05` | Custom castle blocks | `castle-kit.js` hip roofs (east/west hip ends rotated 90° → horizontal courses) | `e05/roof-quarters-{before,after}.png` |
| `e06` | 13 (12 GLB + 1 proc) | LOD0 (`barracks_a_snow`), LOD1/2 (7: `church_village_b`, `house_halftimber_a/c/e`, `fishing_shed_*`), `castle-kit.js` `gableRoof` | — |
| `e07` | 13 (6 GLB + 7 proc) | LOD0 (`barn_a_snow`), LOD1/2 (3 snow buildings), `castle-kit.js` | — |
| `e08` | Custom coastal blocks | Clean (`e08-kit.js` `hipRoofGeo` already slope-aligned) | — |
