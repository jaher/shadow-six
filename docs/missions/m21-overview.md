# Shadow Six — Mission 21 Overview: *Paris Burning*

> **Standalone BEL Bonus Mission** · **Paris, France · 22 August 1944**
> Placed chronologically between **M14 *D-Day Kick Off*** (Normandy, 25 May 1944) and **M15 *The End of the Butcher*** (Compiègne, 26 August 1944), unlocked immediately on the Mission Select map table.

---

## 1. Live WebGL2 Videos (Whole-Map Slow Flythrough & Full Zero-Detection Solution Run)

- **Whole-Map Slow Flythrough Video (Fresh Round-27 Capture):** [m21-flythrough.mp4](../screenshots/m21-flythrough.mp4) (`960 × 540`, `15 fps`, `600` frames, `40.0 s` runtime, `38.9 MB` H.264 `.mp4`, MD5 `4b06bcda257d38fd995e60426517bc51`, captured live from Shadow Six's Chromium WebGL2 canvas on the final Round 27 build — stripe-free ordinary & landmark mansards, glazed Louvre skylights, capped mitron chimneys, live animated GLSL PBR Seine water with cleared moored boats & barges, blade-textured 1940 lawns, thinned Notre-Dame perimeter, asymmetric spreading Paris tree crowns, and zero building-clipping foliage). Smooth continuous Catmull-Rom flythrough gliding slowly across every district, landmark, bridge, plaza, quay, and boulevard — Arc de Triomphe & Place de l'Étoile → Champs-Élysées → Trocadéro & Pont d'Iéna → Eiffel Tower & Champ de Mars → École Militaire → Pont de l'Alma & Square du Gros-Caillou → Hôtel des Invalides → Pont de la Concorde & Place de la Concorde → Kommandantur & Rue de Rivoli → Palais du Louvre → Pont Royal, Café de la Seine, Square Voltaire & Square du Bac → Pont Neuf & La Conciergerie → Notre-Dame de Paris (West Facade, Rose Window, Flying Buttresses, Flèche & Square Jean-XXIII).
- **Live Zero-Detection Solution Run Video (4.5× Speed · Mission HUD Visible · Fresh Round-27 Capture):** [m21-solution-run.mp4](../screenshots/m21-solution-run.mp4) (`1024 × 576`, `18 fps`, `2,701` frames, `150.1 s` / `2 min 30 s` runtime, `56.72 MB` H.264 `.mp4`, MD5 `39d475d044f7d18bfe26dae0242d6e1a`, full start-to-win zero-detection playthrough of `657.22 s` sim time with Mission HUD & Victory card visible, showcasing the complete Round 27 Paris build in motion).

---

## 2. Exact Real-Proportion Paris (`440 × 240 m`), Official Game Trees, High-Clearance Arched Bridges & Zero-Collision Bar

All screenshots and video frames are rendered **live in Shadow Six's Three.js WebGL2 renderer** (`preset=high` for all 25 stills, `preset=medium` for video) at the game's real 3/4 camera angle (`pitch = 40°`, `yaw = 15°`) plus dedicated low-angle & close-up inspection views. Blender 3.4.1 was used strictly for smooth-shaded (`auto_smooth = 38°`) 3D GLB authoring (`tools/blender/paris/build_paris_landmarks.py` & `tools/blender/paris/build_exact_paris.py` → `assets/models/buildings/paris/*.glb`) and VSE H.264 MP4 muxing of captured browser frames.

### Round 6–27 & 1944 Paris Visual Upgrades Verified
- **Release-Bar Zero Z-Fighting With Wide Safety Margin (`m21-paris.js` + `build_exact_paris.py` + `build_paris_landmarks.py` + `m21_paris_burning.js`):** Unified all ground layers to exact engine `polygonOffsetFactor: -2.0` ordered strictly by physical `Y`, trimmed `quai_rive_droite` at `(376, 106.8)`, separated every coplanar/near-coplanar window stack (`≥ 35–45 mm` between wall, recessed reveal, reflective glass pane, vertical muntin, horizontal transom, jambs, sills, dormers, and shutters) across all 123 in-map city blocks, 540 horizon apron blocks, all 7 `haussmann_*.glb` landmarks, Palais du Louvre, Hôtel des Invalides, École Militaire, Palais de Chaillot (Trocadéro, upgraded with varied sky/warm/dark reflections & Art Deco horizontal transoms in `03`), and La Conciergerie, and fixed flipped-face `roof_quad`/`roof_tri` UVs. Pure geometry-only 7-shot Z-fight audit (simulation paused + river shader `uTime` frozen, pure `camera.near + 0.04` depth-precision perturbation) measures **max `0.0012%` (`18 px` of `1.54 M`, all-time low)** with **literal `0.0000%` (`0 px`) on 6 of 7 audited shots**: `01` (`0.0012%`), `04` (`0.0000%`), `08` (`0.0000%`), `11` (`0.0000%`), `13` (`0.0000%`), `17` (`0.0000%`), `19` (`0.0000%`).
- **Live Animated GLSL PBR Seine Water Shader, Cleared Boats/Barges & Crisp Individual-Jet Fountains (`m21-paris.js`):** Replaced the static unlit river sheet with `paris:seine_pbr_water_shader`, a custom linear-HDR animated GLSL river shader with dual-phase downstream (east→west) flow-map advection, varying mid-channel vs bank current speeds, domain-warped irregular 3-octave analytic-derivative 3D ripples & wind-gust chop (no regular foamy whitecaps in `14` or `17`), obliqueness-gated Schlick Fresnel moving sky/cloud + wave-distorted quay/bridge/Eiffel/Louvre/Notre-Dame reflections, centered organic meandering depth-based color absorption (eliminating any pale band in `16`), and animated foam & wake lines behind bridge cutwater piers, quay walls, moored barges, and the live patrol boat (`07` dark arch shadow & Kelvin V-wake). Cleared all 14 moored wooden rowboats (`>= 1.0 m` oar-tip clearance from every concrete quay wall face, aligned parallel to the local quay) and all 13 moored barges (synced 1:1 with hull wakes, zero quay concrete clipping in `18`, `16`, `10`, `14`, `05`). Concorde fountains (`08`, Tile `14`), Trocadéro Fontaines de Varsovie (`03`), and octagonal park fountains (`04`, `09`, Tile `31`) feature sculpted 3D basins and crisp individual arcing white jets.
- **Stripe-Free Ordinary & Landmark Mansards, Glazed Louvre Skylights, Clean Verdigris & Pale Zinc Patina, Capped Chimneys & Picket-Free Cathedral Lead Roof (`build_exact_paris.py` + `build_paris_landmarks.py` + `m21-paris.js`):** Rebuilt `makeZincRoofPBR` as staggered non-striped oxidized zinc patchwork, softened `makeSlateRoofPBR` vertical joints, enriched oxidized patina contrast on `roof_zinc_pale` (`01`), and switched all 6 roof materials (`roof_slate`, `roof_zinc`, `roof_zinc_mid`, `roof_zinc_pale`, `roof_zinc_warm`, `roof_zinc_patina`) to isotropic hex-tiled `antiTile(..., { kind: 'iso', rot: 0.18..0.24, macro: 1.50..1.75, grime: 0.06..0.10 })` — completely eliminating vertical mansard striping across ordinary buildings & Louvre pavilions (`10`, `18`, `01`, `15`, `16`) and vertical smudge streaking on the green Kommandantur roof (`09`). Upgraded all 6 Louvre pavilion skylights (`10`) with reflective `glass_dormer` panes and slender wrought-iron cross mullions. Upgraded every city-block chimney (`in-map` + `apron`, single- and double-ridge) and École Militaire chimneys (`04`) with weathered brick/stone shafts, lead base flashing collars, two-tier overhanging limestone cornice caps, and terracotta Parisian chimney pots (*mitrons*) with dark flue rims. Preserved `notre_dame.glb` untouched (`md5 373d528e09509f55141f6911ac0f8642`, zero dark-green ridge pickets, smooth mottled cathedral lead-slate, flat-topped twin west towers), softened Place de l'Étoile granite star (`01`, `19`), and deepened 3D Arc reliefs + glazed oculus.
- **Blade-Textured Worn 1940 Paris Lawns, Sculpted 3D Garden Beds & Planters, 122 Cleared Asymmetric Trees & Unobstructed Notre-Dame (`m21-paris.js` + `broadleaf.js` + `treegen.js` + `vegetation.js`):** Upgraded `makeParisLawnPBR()` with 85,000 isotropic multi-tone grass blades, clover/thatch specks, dry straw wisps, a crisp micro-blade `normalMap` (`normalScale: 1.25`) and `roughnessMap` at tighter world-meter UVs (`0.145`), plus dense park turf speckling and a tiled micro-bump `normalMap` on the macro ground overlay so both curbed (`04`, `06`, `14`, `HUD`) and uncurbed (`02`, `10`) 1940 Paris lawns read with tactile grass texture and zero mowing stripes at 1:1. Rebuilt Square Jean-XXIII (`14`, `v=5`), Champ de Mars (`04`/`HUD`, `v=1`), and the small stone planters (`14`, `13`, `12`) in sculpted 3D. Overhauled deciduous tree crowns (opt-in `parisCrown` mode; conifers untouched), substantially thinned excess trees around Notre-Dame & Île de la Cité (`13`, `14`, `overview`), and enforced exact analytic tree-vs-building clearance against all 123 city blocks and landmark OBBs (`122` unique cleared trees, zero trees touching or clipping any building anywhere on the map).
- **Zero Collisions, Zero Schema Warnings & Release-Bar Validation:** `validateMission(getMission('m21'))` returns **`errors: [], warnings: []`**. All **123 in-map Parisian city blocks** and **594 living-city props** stamped on `world.grid`; full-map + full-solution sweep (`6,256` commando samples, `1,811` boat samples, 19 enemies, 8 bridges, 13 barges, 14 skiffs): **literal `0 / 0 / 0 / 0 / 0 / 0 / 0 / 0`** and `[errors] []` across all 28 hero/coverage + 36 building close-up renders!

### Exhaustive 28-Shot High-Res Coverage Set + 36-Tile Full-Map Building Close-Up Survey (`1600 × 960`, `preset=high`)
- **9 Official Hero Screenshots:** `docs/screenshots/m21-{overview,eiffel-tower,concorde,kommandantur-bridge,notre-dame,street-detail,marais-variety,left-bank,gameplay-hud}.jpg`
- **19 District / Landmark / Bridge / Plaza / Quay Close-Ups (`docs/screenshots/coverage/`):**
  `01-arc-etoile-intersections.jpg` · `02-champs-elysees-west.jpg` · `03-trocadero-pont-iena.jpg` · `04-champ-de-mars-ecole.jpg` · `05-pont-alma-gros-caillou.jpg` · `06-invalides-dome-esplanade.jpg` · `07-bridge-underpass-concorde.jpg` · `08-concorde-obelisk-fountains.jpg` · `09-kommandantur-rivoli.jpg` · `10-louvre-tuileries-quai.jpg` · `11-pont-royal-stgermain-intersection.jpg` · `12-pont-neuf-conciergerie.jpg` · `13-notre-dame-west-hero.jpg` (true west front) · `14-notre-dame-east-square-jean23.jpg` · `15-marais-north-east.jpg` · `16-grenelle-sw-quays.jpg` · `17-bridge-deck-topdown.jpg` (cobble bridge deck from above) · `18-seine-quay-waterline.jpg` (grey granite quay at waterline) · `19-arc-roof-topdown.jpg` (carved limestone Arc roof with octagonal oculus from above)
- **36-Tile Gap-Free Full-Map Building Close-Up Survey (`docs/screenshots/buildings/`, `9 × 4` overlapping grid at `zoom=0.64, pitch=33°, yaw=12°`):**
  - **Contact Sheet (all 36 labeled tiles at a glance):** [00-all-buildings-contact-sheet.jpg](../screenshots/buildings/00-all-buildings-contact-sheet.jpg)
  - **Row 1 — Right Bank North & Marais (`z = 32`):** `01-r1c1-etoile-grande-armee.jpg` · `02-r1c2-arc-de-triomphe-friedland.jpg` · `03-r1c3-champs-elysees-west.jpg` · `04-r1c4-champs-elysees-rond-point.jpg` · `05-r1c5-concorde-north-madeleine.jpg` · `06-r1c6-st-honore-kommandantur-n.jpg` · `07-r1c7-palais-royal-louvre-north.jpg` · `08-r1c8-chatelet-rivoli-east.jpg` · `09-r1c9-marais-north-east.jpg`
  - **Row 2 — Right Bank South, Concorde, Louvre/Tuileries & Marais (`z = 91`):** `10-r2c1-trocadero-kleber-north.jpg` · `11-r2c2-chaillot-marceau.jpg` · `12-r2c3-alma-cours-la-reine.jpg` · `13-r2c4-grand-palais-alexandre-iii.jpg` · `14-r2c5-place-de-la-concorde.jpg` · `15-r2c6-kommandantur-tuileries-w.jpg` · `16-r2c7-louvre-tuileries-cour.jpg` · `17-r2c8-louvre-east-pont-neuf-n.jpg` · `18-r2c9-marais-hotel-de-ville.jpg`
  - **Row 3 — Trocadéro, Eiffel, Invalides, Left Bank Quays & Île de la Cité (`z = 150`):** `19-r3c1-trocadero-passy-west.jpg` · `20-r3c2-trocadero-pont-iena.jpg` · `21-r3c3-eiffel-tower-gros-caillou.jpg` · `22-r3c4-invalides-esplanade-north.jpg` · `23-r3c5-palais-bourbon-orsay-west.jpg` · `24-r3c6-quai-voltaire-st-germain.jpg` · `25-r3c7-quai-malaquais-beaux-arts.jpg` · `26-r3c8-ile-de-la-cite-conciergerie.jpg` · `27-r3c9-ile-de-la-cite-notre-dame.jpg`
  - **Row 4 — Grenelle, Champ de Mars, École Militaire, Invalides Dome & Left Bank South (`z = 209`):** `28-r4c1-grenelle-passy-sw.jpg` · `29-r4c2-grenelle-suffren-quays.jpg` · `30-r4c3-champ-de-mars-ecole-mil.jpg` · `31-r4c4-invalides-dome-south.jpg` · `32-r4c5-invalides-east-solferino.jpg` · `33-r4c6-st-germain-rue-du-bac.jpg` · `34-r4c7-odeon-st-sulpice-blocks.jpg` · `35-r4c8-quartier-latin-st-michel.jpg` · `36-r4c9-maubert-montebello-se.jpg`

### Full-Map Building Close-Up Contact Sheet (`9 × 4 = 36` Overlapping Close-Ups)
![Full-Map Building Close-Up Contact Sheet](../screenshots/buildings/00-all-buildings-contact-sheet.jpg)

### Full Exact Real-Proportion Paris Overview (`440 × 240 m`)
![Full Real-Proportion Paris Overview](../screenshots/m21-overview.jpg)

### West Paris — Eiffel Tower on NW Champ de Mars, Pont d'Iéna, Trocadéro, École Militaire, Arc de Triomphe (NW) & Les Invalides (E)
![West Paris: Eiffel Tower, Champ de Mars, Trocadéro & Invalides](../screenshots/m21-eiffel-tower.jpg)

### Place de la Concorde — Luxor Obelisk, Twin Fountains, 8 French-City Statues, Octagonal Balustrade, Pont de la Concorde & Seine Barges
![Place de la Concorde & Pont de la Concorde](../screenshots/m21-concorde.jpg)

### Close-Up Street-Level Variety A — 7th Arrondissement (Colombages, Bow-Window Turret, Shopfronts, Sidewalks, Curbs, Crossings & Vehicles)
![Close-Up Parisian Street Architecture — 7th Arr.](../screenshots/m21-street-detail.jpg)

### Close-Up Street-Level Variety B — Quartier Latin / Blvd Saint-Germain (Art Deco Gradins, Hôtel Particulier, Cafés, Markets, Kiosks & Puddles)
![Close-Up Parisian Street Architecture — Quartier Latin](../screenshots/m21-marais-variety.jpg)

### Central Paris — Hôtel Meurice Kommandantur, Monumental Pont Royal, Quays, Barges & Palais du Louvre
![Central Paris: Concorde, Kommandantur, Louvre & Pont Royal](../screenshots/m21-kommandantur-bridge.jpg)

### East Paris — Palais du Louvre, Pont Neuf, La Conciergerie, Parvis Notre-Dame & Notre-Dame de Paris on Île de la Cité
![East Paris: Louvre, Conciergerie & Notre-Dame](../screenshots/m21-notre-dame.jpg)

### Left Bank Insertion — Café de la Seine, Quai Voltaire Bouquinistes, Pont Royal & Uniform Courtyard
![Left Bank Insertion](../screenshots/m21-left-bank.jpg)

### Live Gameplay View with HUD (Green Beret, Sniper, Marine, Spy)
![Live Gameplay HUD](../screenshots/m21-gameplay-hud.jpg)

### Mission Select — Europe Map Table (`21 · PARIS BURNING` Unlocked)
![Mission Select Map Table](../screenshots/m21-mission-select.jpg)

---

## 3. Reworked 1944 Paris-Geography Mission & Verified Zero-Detection Solution

| Property | Value |
|---|---|
| **Mission ID / Slot** | `m21` (`number: 21`, `campaign: 'BEL'`, `standalone: true`) |
| **Team (Split-City Insertion)** | Green Beret (Champ de Mars / Eiffel Tower), Sniper (6 rounds, Café de la Seine), Marine (Quai d'Orsay), Spy (Café de la Seine) |
| **Map Size / Par Time** | `440 × 240 m` (1:12.2 conformal Central Paris) / `780 s` (13 min) |
| **5 Paris-Specific Objectives** | `o1` Sabotage the Wehrmacht radio-jammer beneath the Eiffel Tower (`eiffel_jammer`) · `o2` Cut the master bridge demolition switch at Hôtel Meurice Kommandantur (`bridge_switch`) · `o3` Eliminate Oberstleutnant Kremer & ring the Great Bourdon Bell of Notre-Dame (`kremer`, `notre_dame_bell`, hoisting a 3D French Tricolore) · `o4` Destroy the demolition munitions truck in the Kommandantur yard (`demo_truck`) · `o5` Escape west down the Seine past the Eiffel Tower in the patrol boat (`pboat`) |
| **Schema Validation** | `validateMission(getMission('m21'))` → **`errors: []`, `warnings: []`** |
| **Live Solution Verification** | `tools/solutions/m21.solution.mjs` played live via `driver.mjs` → **`state: "won"` (Mission complete)** in **`657.22 s`** (122.78 s under `780 s` par), **`0` detections**, **`0` exposures**, **`0` alarms**, **4/4 commandos alive**, **5/5 objectives complete**, **16/16 checkpoints at `det: 0`** |
| **Collision & Z-Jitter Audits** | Full-map sweep (`123` blocks, `594` props, `122` unique cleared trees, `8` bridges, `6,256` commando samples, `1,811` boat samples) → **`0 / 0 / 0 / 0 / 0 / 0 / 0 / 0`** · 7-shot geometry-only Z-fight audit (paused sim + frozen water) max **`0.0012%`** (`01`; **`0.0000%`** on `04`, `08`, `11`, `13`, `17`, `19`) |

### Solution Flow (`tools/solutions/m21.solution.mjs` + `tools/solutions/m21.walkthrough.mjs`)
1. **Stage A (West Paris — Eiffel Tower & Les Invalides):** Green Beret slips off-axis onto the Champ de Mars, silences patrol `e_eiffel1`, walks directly underneath the Eiffel Tower arch to knife sentry `e_eiffel2` and smash the Wehrmacht radio-jammer (`o1`), then advances east along Rue Saint-Dominique and across Esplanade des Invalides (clearing `e_inv1`) to Pont de la Concorde.
2. **Stage B (Left Bank — Café de la Seine):** Spy crawls behind Café de la Seine, injects alley patrol `e1`, and takes and dons the German officer uniform from `uniform_line`.
3. **Stage C (Beneath the Seine):** Marine slips down the Quai d'Orsay stone water-steps beside Pont de la Concorde, dives unseen beneath the Seine to the Place de la Concorde boat dock, surfaces behind `e11`, and harpoons him to secure `pboat`.
4. **Stage D (Blvd Saint-Germain & Île de la Cité — Notre-Dame):** Disguised Spy clears Blvd Saint-Germain patrol `e4`; Sniper walks to the Left Bank quay opposite Parvis Notre-Dame and eliminates `e16` and Oberstleutnant Kremer across the Petit Bras. Spy silences Pont au Double guard `e5` from behind, and Sniper crosses Pont au Double onto Île de la Cité to ring the Great Bourdon Bell of Notre-Dame and hoist the 3D French Tricolore (`o3`), then returns west along Blvd Saint-Germain.
5. **Stage E (Hôtel Meurice Kommandantur & Cross-Paris Convergence):** Disguised Spy crosses Pont Royal into the Hôtel Meurice Kommandantur courtyard on Rue de Rivoli, injects `e8` and `e9`, throws `bridge_switch` (`o2`, disarming the Pont Royal demolition charges), and clears `e7`, `e6`, `e2`, and `e3`. The full squad converges on Place de la Concorde dock (Green Beret crossing Pont de la Concorde; Spy and Sniper crossing Pont Royal).
6. **Stage F (Kommandantur Demolition & Seine Escape Past Eiffel Tower):** Marine, Green Beret, and Spy board `pboat`; Sniper fires one round over the wrought-iron railing into `drum_1` to obliterate `demo_truck` (`o4`), steps aboard `pboat`, and Marine pilots west down the entire curving Seine under Pont de la Concorde, Pont Alexandre III, Pont de l'Alma, and Pont d'Iéna right past the Eiffel Tower to **Mission complete** (`o5`).

---

## 4. Files Created / Modified (All Uncommitted in Working Tree)
- **Mission & Script:** `src/missions/m21_paris_burning.js`, `src/missions/scripts/m21.js`
- **Paris Art, Foliage & Blender Geometry:** `src/art/m21-paris.js`, `src/art/terrain/broadleaf.js`, `src/art/terrain/treegen.js`, `src/art/terrain/vegetation.js`, `tools/blender/paris/build_paris_landmarks.py`, `tools/blender/paris/build_exact_paris.py`, `assets/models/buildings/paris/*.glb`
- **Registration & Loadout Wiring:** `src/missions/index.js`, `src/ui/catalogue.js`, `src/core/flow.js`, `src/items.js`, `src/art/building-props.js`
- **Solution, Walkthrough & Tests:** `tools/solutions/m21.solution.mjs`, `tools/solutions/m21.walkthrough.mjs`, `tests/edges-void-m21.test.mjs`
- **Documentation, Screenshots & Videos:** `docs/missions/m21.md`, `docs/missions/m21-overview.md`, `docs/screenshots/m21-*.jpg` (9 hero screenshots), `docs/screenshots/coverage/01..19-*.jpg` (19 coverage shots), `docs/screenshots/buildings/00..36-*.jpg` (36 full-map building close-ups + labeled contact sheet), `docs/screenshots/m21-flythrough.mp4`, `docs/screenshots/m21-solution-run.mp4`
