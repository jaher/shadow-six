# Water pipeline (final)

SHADOW SIX renders every sea, harbour, river, reservoir, lake and fjord with one water system, built for the fixed
high 3/4 orthographic camera. Its base is prototype W-A (an FFT ocean composited inside the engine's
post-processing), with grafts from W-B: lace foam, shadow-aware caustics, bed capture and flow fields, ripple
behaviour, the `sample()` API, turbidity presets and a fully frozen option. It also fixes all 12 must-fix items from
the water judge's verdict.

**Status.** The module works and was checked headless on the RTX 5090 (`--use-angle=gl`). It rendered all scenes
and presets without losing the WebGL context, and without console errors or 404s. The engine hook, preset
switching, `dispose()`, `sample()`, the late-FX layer, the ripple walls and exact time periodicity were all tested
from scripts (see **Verification**).

**Integrated (art integration step 3).** The module now lives in `src/art/water/` (textures in `assets/water/`,
licences in `assets/water/LICENSE.md` and `CREDITS.md`); the game adapter is `src/art/water.js` and is described
in §10 below. The R&D copy stays in `scratchpad/water/final/`, laid out as follows:

| Path | Contents |
|---|---|
| `src/water/index.js` | `createWater()` / `WaterSystem`: bodies, frame update, reflections, lights and shadows, `sample()`, quality |
| `src/water/passes.js` | `DepthStashPass`, `WaterPass`, `LateFxPass`, `FX_LAYER = 11`, `ensureDepthTextures()` |
| `src/water/material.js` | Surface shader (GLSL; linear HDR out), `TIME_LOOP = 256` |
| `src/water/fft.js` | GPU FFT ocean cascades (Stockham, JONSWAP, quantised dispersion, `FFT_PERIOD = 256`) |
| `src/water/caustics.js` | Caustics from the detail cascade (area-ratio / Jacobian texture) |
| `src/water/ripples.js` | Interactive ripple simulation, with an environment render (walls, shallows, current) |
| `src/water/bake.js` | Per-body CPU bake: current, foam/turbulence, depth, and distance to shore |
| `src/water/fields.js` | From W-B: bed capture, chamfer distance transform, pressure-projection flow, wake foam |
| `src/water/grid.js` | `waterBodiesFromGrid()`: nav-grid water cells → bodies |
| `engine/renderer-water-slot.patch` | Proposed engine change: `addPostHook('afterWorld' \| 'afterAO')` (applies cleanly to `src/engine/renderer.js`) |
| `engine/renderer.js` | Patched copy used by the demo (only the config import path differs) |
| `tex/` | Runtime textures with their licences (`tex/LICENSE.md`) |
| `demo/`, `tools/` | Demo (`?scene=harbor\|river\|lake\|fjord&light=day\|overcast\|night\|snow\|dusk&preset=…`) and headless tools |

The module should move to `src/art/water/` with `tex/` next to it, or be given `opts.textureBase`.

Screenshots at 1920×1080, `high` preset:

- `docs/screenshots/water-final-harbor.jpg`
- `docs/screenshots/water-final-river.jpg`
- `docs/screenshots/water-final-fjord.jpg`

## 1. API (the `createWater` contract is unchanged)

```js
import { createWater, FX_LAYER, waterBodiesFromGrid } from './water/index.js';
const water = createWater(engineRenderer, scene, camera, { quality: 'high', envMap: hdrEquirect, envIntensity, envRotation });
water.addBody({ type: 'river', polygon: [[x, z], …] | mask: (x, z) => bool, level: 0, depth: 2,
                preset: 'river',            // or look: …, one of sea harbor lake river fjord reservoir clear muddy
                flow: { dir: [1, 0], speed: 1.2, centerline: [[x, z], …] }, obstacles: [{ x, z, r }],
                bed: (x, z) => y,           // optional; otherwise the scene is captured from above
                ice: 3,                     // shore ice shelf width (m); frozen: true = fully frozen surface
                surf: { amp: 0.22, length: 7, period: 6.5 }, turbidity, foam, sheen, capture: true });
for (const b of waterBodiesFromGrid(grid, mission)) water.addBody(b);   // nav-grid water cells
water.disturb(x, z, strength, radius, foam);  // splashes, swimmers, boat bow and prop wash, bodies falling in
water.update(dt);                             // once per frame, BEFORE engine.render()
water.sample(x, z) → { depth, flow: [vx, vz], level, type, shore, ice, body } | null   // gameplay queries
water.depthAt(x, z) → metres | -1
water.setQuality('low' | 'medium' | 'high' | 'ultra'); water.setSea({ wind: 14, chop: 1.6 }); water.dispose();
particle.layers.set(FX_LAYER);                // smoke, spray and muzzle flashes that must draw OVER water
```

- **Capture tags.** Objects with `userData.waterIgnore` or `userData.dynamic` (soldiers, boats, vehicles) are
  left out of the bed capture. The terrain mesh should carry `userData.waterTerrain`, or be passed as
  `opts.terrain`, so that solid obstacles embedded in it can be detected.
- **Debug views.** `opts.dbg` shows one layer of the shading: 1 = raw bed, 2 = bed with caustics, 3 = reflection,
  4 = no caustics, 5 = no refraction offset, 7 = foam, 8 = sun visibility, 9 = specular, 10 = refraction,
  11 = lit foam.

## 2. Frame pipeline and integration with `renderer.js`

```
water.update(dt):  FFT cascades (sea 97 m, detail 21 m) → caustics → ripple env + ripple steps (60 Hz)
                   → lights/shadow uniforms → planar reflection per water level (mirrored ortho camera, clip plane)
engine.render():   RenderPass(world) → decals → [afterWorld] DepthStashPass → GTAO
                   → [afterAO] WaterPass → LateFxPass → bloom → OutputPass (tone map) → SMAA/FXAA → overlayScene
```

- **Official engine hook (must-fix 2).** `engine/renderer-water-slot.patch` adds `renderer.addPostHook(slot, fn)`
  with two slots:
  - `afterWorld`: world colour and depth are in the read buffer.
  - `afterAO`: before bloom and tone mapping.

  Each `fn(composer, passes, renderer)` returns the passes to insert, and is re-run on every composer rebuild,
  such as a preset change. The patch changes about 40 lines and nothing else. `createWater` uses the hook when it
  exists. Until the engine owner merges the patch, the water system falls back to a shim that wraps
  `_buildComposer` once to produce the same chain (`water.hookMode === 'official' | 'shim'`). Both modes were
  tested through `setPreset(low → ultra)`, `setQuality`, `addBody` / `removeBody` and `dispose()`; `dispose()`
  restores the original chain.
- **No ambient occlusion on water (must-fix 3).** `DepthStashPass` copies the world depth into an R32F target right
  after the world render. This includes alpha-tested foliage but not decals. The water is then composited after
  GTAO, so GTAO never sees it and cannot darken the surface, while the bed under the water keeps its AO. The
  `WaterPass` copies the AO'd colour, restores the stashed depth with `gl_FragDepth`, and draws the water scene
  depth-tested against the world. Soldiers wading, piers and hulls therefore occlude the water correctly.
- **Transparent objects after the water (must-fix 4).** Objects that live only on `FX_LAYER` (11) are drawn by
  `LateFxPass` after the water, into the same colour and depth buffer. They are depth-tested against the world and
  the water, get no AO, and are still bloomed and tone-mapped. Lights are auto-enabled on that layer.
  - Test: a smoke puff drawn over the harbour came out at (205, 204, 200) with `FX_LAYER`. The same puff on
    layer 0 was painted over by the water, at (38, 68, 62).
  - Recommendation: the engine should adopt `LateFxPass`, or its own late-transparent pass, for maps without water.
- **Planar reflections.** One render per distinct water level, up to 0 / 1 / 2 / 3 levels by preset, at
  0.35–0.75× resolution. The mirrored lens follows the current orthographic or perspective projection.
  The oblique near plane clips five centimetres below the surface. Each body retains its identity through a
  preset change. In M03, a centimetre change of height reuses the previous target. On High, alternate the two
  basins on actual redraws, including when a stationary camera skips frames. On Medium, fade the reservoir
  mirror out as the river comes back into the padded view. The shadow
  map is frozen during this render (`autoUpdate` is restored afterwards). Where nothing is reflected, the shader
  falls back to the HDRI sky. `FX_LAYER` objects are not reflected.
- **Sun shadow map.** The water samples the engine's PCF sun shadow map (`sun.shadow.map.depthTexture`, a
  `sampler2DShadow`, 3×3 taps) at two places:
  - at the surface, which gates sun glints, foam lighting and crest SSS;
  - at the bed, which gates caustics.

  The result: no caustics and no sun glitter in the shadow of piers, bridges, quays or hulls.
- **Order of calls.** Call `water.update(dt)` before `engine.fitShadowToView()` / `engine.render()`. The water uses
  the previous frame's shadow matrix for its reflection pass, and the current frame's shadow matrix for
  compositing, because the world render updates it first.

## 3. Techniques

- **Waves.** Two GPU FFT cascades (Tessendorf, JONSWAP spectrum with a directional spread, finite depth) give
  displacement, normals and a folding term for whitecaps.
  - The sea gets both cascades as vertex displacement.
  - Rivers and lakes use the detail cascade as normals only, flow-mapped in rivers, plus `waternormals.jpg`
    micro detail.
  - Surf is an analytic shoaling wave driven by the depth field (Green's-law growth, breaking where H/d ≈ 0.78).
- **Long sessions (must-fix 9).** FFT dispersion is quantised to multiples of 2π/256 s, which makes the ocean
  exactly periodic. Every other animated term (flow-map phases, texture scrolls, surge lines and surf periods) also
  divides 256 s, and the CPU wraps the shader clock.
  - The large-scale roughness noise, which used to be offset by `flow·time` and sheared, is now two-phase
    flow-advected.
  - Tested: frames at t and t + 256 s are bit-identical, and so are frames at t = 10⁶ s and 10⁶ + 256 s.
- **Bed and flow data (W-B graft).** `addBody` captures the scene from above, over the body's bake grid, in three
  passes:
  1. The bed below `level + 0.35 m`, so bridge decks are cut away.
  2. The unclipped top, used where nothing is below.
  3. Closed solids crossing the surface, with the terrain hidden: back faces seen through the clip plane mark an
     obstacle, such as a pier, rock or hull.

  The capture takes about 7–27 ms. Its results feed the rest of the bake:
  - **Depth:** from `bed(x, z)` when given, else from the capture, else from a bank heuristic.
  - **Distance to shore:** a chamfer transform that treats solids as dry.
  - **River current:** A's centreline and bank-drag model, then W-B's pressure projection around the captured
    solids. Checked at the river bridge pier: 0.76 m/s upstream of the pier against 1.66 m/s alongside it.
  - **Wake streaks:** advected downstream (W-B), plus A's upstream-traced obstacle streaks.
- **Ripples (must-fix 7, W-B graft).** A 64 m window of the linear wave equation follows the camera. Each step
  reads an environment texture (depth and current) splatted from every body's bake, so that:
  - dry cells, banks and captured piers or quays are reflecting walls;
  - wave speed is min(c_deep, √(g·d)), so ripples slow in the shallows;
  - the state is advected with the current (semi-Lagrangian).

  Ripples now feed the surface normals only, never the vertices, so they no longer alias on the 0.75 m mesh or
  cross banks. Tested: a quay cell stays at 0 while a ring spreads at about 1.1 m/s.
- **Boat wakes.** The ripple texture is (height, velocity, wash foam, crest foam). Wash foam (.b) spreads and
  decays slowly (half-life about 1.6 s): the trail astern, splashes, paddle strokes. Crest foam (.a) never spreads and
  decays in about 0.25 s; `crest()` dabs it as capsules between a boat's Kelvin crest particles, so the V arms stay
  crisp lines that follow the particles out at tan 19.47°·v and downstream with the current. Up to 48 dabs per step.
  The look per theatre is in `docs/screenshots/raft-wake-*.jpg` (`node tools/water/raft-wake-shots.mjs`).
- **Optics.**
  - Screen-space refraction with a foreground-leak guard.
  - Beer–Lambert absorption along the view path and the sun path, with (absorption + turbidity) per RGB channel,
    plus in-scatter.
  - Schlick Fresnel.
  - Sun glint as capped sheen + sparse sparkles (see "Sun glint" below), GGX point-light glints (the lamp glints
    form long reflections at night).
  - Crest SSS on the sea.
  - A soft shoreline fade, and fog.
- **River at game distance (must-fix 10).** The reflection is averaged over three sub-pixel facets, N and N tilted
  by ±σ, where σ is the unresolved slope variance. σ grows with the pixel footprint and with the wind-ruffled
  patches, a Toksvig-like approach. The GGX lobe is widened by the same σ, and `sheen` is 1.6 for rivers.
  - Unresolved ripples reflect brighter, lower sky, so a river reads as moving water rather than flat dark green,
    while the roughness patches (cat's paws, slicks) are advected with the current.
  - This is still physically based, at about 2–3 % Fresnel for a flat surface at 55°.
- **Sun glint (fix/water-glare, user report 2026-10-01: canal water in M16 rendered almost pure white).** The
  orthographic camera has one view direction for the whole screen, so a specular lobe on the resolved wave normal
  puts the same sun-mirror orientation on every pixel. Facing the sun at its mirror angle (Options yaw 45 under the
  40° NW sun of M13–M16) the old narrow GGX (peak ~2 HDR on calm water) whitened whole canals (M16: 29–39 % of the
  water above 0.92 luma, 80 % above 0.8) and paled the harbours. The glint is now:
  - **facets**: the resolved waves plus capillary ripples (the detail normals ×0.3 and a drifting, centred 1–2 m
    fbm wave-group field, slope sd ~0.15; carried by a river's current) that cluster the glitter;
  - **sheen**: the glints a pixel cannot resolve, a slightly wider lobe on those facets, soft-capped at
    `SUN_SHEEN_CAP` (0.025) × the sun. A lake takes 1/5 of the lobe, a river ~1/2 (flow streaks), the sea all of it
    with a 2× cap (its swell stays readable); it silvers the water round the sparkle clusters and never whitens it;
  - **sparkles**: world-anchored cells (≥ 2.5 px, like the snow glints) whose facet adds a random tilt (sd 0.035);
    only facets mirroring the sun within ~2° shine (`SUN_GLITTER` × Fresnel × sun, ~6 HDR at the 40° mirror angle,
    fainter by moonlight), so the glint is a sparse field of points that thins out away from the mirror direction.
    Each lives 0.2 s and fades in and out (twinkle; 1280 lives per shader loop, seamless).
  - Contract (tests/water-glare.test.mjs): on M16 and M13 at yaw 0/15/30/45, ≤ 2 % of the open water above 0.92
    luma, p95 < 0.8, mean within 0.2 of yaw 0, sparkles still present at the M16 mirror yaw, ≤ 0.5 % of the ground
    near white. The water mask is `dbg` 14 minus `dbg` 13 (open-water coverage drawn white / black).
- **Caustics (must-fix 8, W-B graft).** Caustics are projected along the refracted sun ray onto the bed and blurred
  with depth.
  - They are gated by the shadow map at the bed and by `directFrac`, the sun's share of the bed lighting, so they
    modulate only the direct light. They are also dimmed at night.
  - In rivers they are two-phase advected with the local current.
- **Foam (must-fix 5, W-B graft).** Foam is built from W-B's histogram-equalised lace texture and a coverage
  threshold, and it is never fully opaque (at most 0.65 in rivers and 0.82 elsewhere, since foam is aerated
  water). Its edge widens with the pixel footprint, so it does not look cut out at close zoom. Sources of coverage:
  - a contact line that hugs banks, piers and rocks, using the distance field;
  - W-B's surge lines running up beaches;
  - per-pixel surf crests (the old per-vertex version caused the blocky clumps);
  - FFT whitecaps;
  - ripple and wake foam;
  - obstacle streaks.

  River foam is advected and stretched about 2.2× along the local current, and broken up by fbm noise into thin
  streaks.
- **Night (must-fix 6).** A `night` factor is computed from the key-light level.
  - Foam is lit only by moon, sky and lamps, at 0.55× albedo and 0.7× coverage, so it reads as dull grey and never
    glows.
  - Moonlight sparkles are 0.35× as bright (the sheen cap scales with the moon's own small irradiance).
  - The bed fades 2.2× faster at night (art direction), so harbours read as dark mirrors with lamp glints.
- **Ice.**
  - **Shore shelf** (`ice: width`; user request 2026-09-30 "the ice transition should be smoother, there are two
    colors of ice"): one continuous gradient, never two flat bands. Across the shelf (0 at the bank, the edge at
    0.62 × width): snow-covered ice matching the bank snow, then wind-swept grey-white ice with drifted snow streaks
    (anisotropic noise along a fixed drift), then thin clear dark blue-green ice (the water below, air bubbles, glossy
    GGX highlight), a slightly raised lit edge with a thin dark wet lip, then slush, frazil grains and pans breaking
    into open water. Every boundary is warped by noise at 31, 23, 8 and 2 m scales, so no band keeps a constant
    width, and the transitions widen with the pixel footprint (no shimmer at zoom 0.5). Cracks (cell walls of the
    lace texture under a noise mask, not a grid) and long pressure ridges show through the thinner ice.
  - **Fully frozen** (`frozen: true`, from W-B): wind-drifted snow patches over clear ice, with GGX glints on
    the ice.

## 4. Presets

| Quality | FFT N | Sea cascade | Caustics | Planar reflection levels × scale | Ripple grid | Sea mesh segment | Bake grid |
|---|---|---|---|---|---|---|---|
| low | 64 | no | off | 0 (HDRI sky only) | 256² | 1.67 m | 128 |
| medium | 128 | yes | 256² | 1 × 0.35 | 256² | 1.25 m | 192 |
| high | 256 | yes | 512² | 2 × 0.5 | 512² | 1 m | 256 |
| ultra | 256 | yes | 512² | 3 × 0.75 | 768² | 0.67 m | 320 |

Optical presets: `sea`, `harbor` (turbidity 0.1), `lake`, `river` (sheen 1.6), `fjord`, `reservoir`, `clear`
and `muddy` (turbidity 0.9). The last two are W-B's turbidity looks converted to this module's absorption and
scatter model; W-B's `river`, `sea`, `harbor`, `fjord` and `reservoir` looks map to the existing presets.
`slurry` (LIGHTS OUT e04's colliery lagoon: coal fines in suspension, near-black and opaque with an oily gloss) is
picked only by a mission that asks for it: `water: { …, preset: 'slurry' }` (`waterPreset` returns `mission.water.preset`
when one is set, before the theatre rules).

## 5. Integration with the nav grid's water cells

`waterBodiesFromGrid(grid, mission, opts)` reads `grid.terrain` (`T.WATER = 5`, `T.SHALLOW = 6`, `CELL = 0.5 m`)
and returns one `addBody` descriptor per 4-connected water component:

- **Outline:** the exact cell mask, `mask(x, z)`, plus the component's bounding polygon. The bake turns the mask
  into a signed distance to the bank with a chamfer transform.
- **Type:**
  - `sea` if the component touches the map edge on a `coast` theatre, or covers more than 25 % of the map;
  - `river` if `mission.water.velocity > 0` (the current comes from `angleDeg`);
  - `lake` otherwise.
- **Depth:** 2.5 m if deep cells are more than 20 % of the component, else 0.8 m. This is only a fallback,
  because the capture reads the real bed from the terrain mesh.
- **Other fields:** `bankWidth` comes from `mission.shoreShallowWidth`, and `foam` from `mission.water.turbulence`.

Tested on a 240×240 grid with a winding river: it produced one river body in 39 ms, the depth came from the
captured terrain, and `sample()` returned the current.

Gameplay should use `water.sample(x, z)` for swimming, wading and drifting (`depth`, `flow`, and `ice` for walkable
ice) and emit `unit:water` events. Visual splashes and wakes go through `water.disturb`. The art terrain module
(`buildTerrain`) should then return `water: null`, because this system owns the water surface.

## 6. Assets and licences

The shipping textures and [source notes](../assets/water/LICENSE.md) are in `assets/water/`. The table also includes the prototype inputs.

| Asset | Origin | Licence |
|---|---|---|
| `waternormals.jpg` | three.js examples | MIT (full notice kept in `assets/water/LICENSE.md`) |
| `foam.png` | Generated by `tools/foamtex.py` (W-A) | CC0 |
| `gen/*` (lace foam, noise, ripple, caustics and wave atlases) | Generated by `tools/gen_textures.py` (W-B) | CC0 |
| [foam-base.png](materials/foam-base.png) | W-B lace, W-A mask and W-B noise from the original procedural map | CC0 |
| `foam2.png` (runtime) | The base plus two Higgsfield studies. [Rebuild](materials/river.py) with `python3 docs/materials/river.py`. | Generated for this project |
| Demo HDRIs and PBR textures | Poly Haven (CC0), ambientCG `Grass004` (CC0) | CC0 (demo only) |

The foam coverage histogram stays fixed as the red channel picks up the broken edges of real bubble clusters.
Green remains a coarse mask. Blue carries wind noise with a corrected wrap. Alpha encodes the ridge height
of the ice in values 128–255. The shader uses those ridges for slope, scattering and roughness on a 2.1 m tile.
Use `--inspect /tmp/river` for the isolated channels and the normal estimate. The source records cover
[foam](materials/sources/river-foam.json) and [ice](materials/sources/river-ice.json).

## 7. Performance

Milliseconds per frame, measured over 90 frames with a synchronous readback after each (the demo's
`window.perf`), on an RTX 5090 with headless Chromium (`--use-angle=gl`) at 1920×1080 CSS pixels. "No water"
disables `WaterPass` and skips `update()`.

At **deviceScaleFactor 2**, so each preset runs at its real pixel ratio (low 1, medium 1.25, high 1.5, ultra 2;
ultra renders 3840×2160). This is must-fix 11. The GPU was idle.

| Scene | low | medium | high | ultra |
|---|---|---|---|---|
| Harbour, whole frame (no water) | 1.66 (1.58) | 1.91 (1.24) | 4.01 (3.19) | 5.68 (4.66) |
| River, whole frame (no water) | 1.20 (0.88) | 1.58 (1.07) | 2.91 (2.22) | 5.05 (4.07) |

At DPR 1, harbour: low 1.42 (1.12), medium 1.79 (1.08), high 2.47 (1.96), ultra 2.76 (2.04). Another process was
using the GPU at about 60 % during this run.

- **Water cost:** 0.1–0.7 ms at 1080p and about 1.0 ms at native 4K ultra. That covers the FFT, caustics, ripples,
  the planar reflection render(s), the depth stash and the full-screen composite.
- **CPU:** 0.1–0.5 ms per frame in `update()`.
- **`addBody`:** about 20 ms, of which the capture is 7–27 ms and the rest is bake, flow projection and wake foam.
  It runs at load time only.
- **Scaling with map complexity:** unlike W-B, there is no extra scene render for refraction, because the water
  reuses the composer's colour and the stashed depth. The planar reflection is the one pass whose cost grows with
  the map (limited by `reflection` levels × `reflScale`).

## 8. The judge's must-fix list

| # | Item | Resolution |
|---|---|---|
| 1 | Vertical streak bands | **Root cause: the demo's terrain, not the water.** Found by switching off, in turn, the caustics, the bed and the refraction (`?dbg=1` showed the bands in the raw bed). There were three causes. (a) The demo's `fbm` was a sum of sin·cos products, which made grid-aligned ridges; it is now value noise with rotated octaves. (b) The terrain normal map was sampled at world XZ while three.js built its TBN from the mesh UV, whose V is flipped, so the relief along Z was inverted and made bands aligned with the sun; the TBN now uses the same world UV. (c) The `aerial_sand` tile has a dark blob in every tile, so the harbour bed now uses `dense_sand` with anti-tiling. The band metric (`tools/bands.py`) went from 1.85 to 1.0. **Engine terrain must use the same UV for normal-map sampling and for its tangent frame.** |
| 2 | Engine hook | `addPostHook('afterWorld' \| 'afterAO')` patch, with a shim fallback |
| 3 | AO over water | Water is composited after GTAO, using the stashed world depth |
| 4 | Transparent objects under water | `FX_LAYER` + `LateFxPass`, verified by pixel readback |
| 5 | Foam | W-B lace, thin advected river streaks, fbm breakup, footprint-soft edges, capped opacity, per-pixel surf |
| 6 | Night foam | `night` factor dims foam; fainter moonlight sparkles; night murk |
| 7 | Ripples | Normals only; walls, shallow-water speed and current drift from the environment texture |
| 8 | River caustics | Two-phase advection with the current |
| 9 | Long sessions | Quantised FFT with a 256 s loop, all terms periodic, clock wrapped on the CPU (bit-identical frames) |
| 10 | River at distance | Three-facet unresolved-slope reflection plus a widened GGX lobe, `sheen`, ruffle patches |
| 11 | Ultra perf | Measured at `deviceScaleFactor: 2` (table above) |
| 12 | Licences | `tex/LICENSE.md` keeps the MIT notice; W-B's generated textures are recorded as CC0 |

## 9. Known weaknesses and next steps

- **Glitter under an orthographic camera.** The view direction is the same for every pixel, so sun and moon
  glitter spread evenly over the screen instead of forming a glitter path. The capped sheen and sparse sparkles
  (Sun glint above) keep it from whitening the water, but there is still no single glitter path.
- **Shore foam at close zoom.** It still reads as separate patches rather than continuous swash, and it has no
  foam advection by the surf's run-up or backwash.
- **Boat wakes.** They come from ripple sim plus `disturb` foam only, which gives roughly a V shape. A proper Kelvin
  wedge, or a wake particle trail, would be better for U-boats and patrol boats.
- **Thin obstacles.** Posts under about 0.5 m are not captured at bake resolution, so they get no flow deflection
  and no ripple walls. Pass them in `obstacles` if they matter.
- **One ripple window.** A 64 m window follows the camera, so a disturbance off-screen is lost. Multiple levels
  share one window placed at the first body's level.
- **Reflections.** Planar reflections exclude `FX_LAYER` objects. The low preset has only the HDRI sky, so piers
  and hulls are not reflected.
- **Night.** At night the demo's sand bed is lit by a grazing moon and is strongly textured. The night murk hides
  most of it, but mission lighting should keep the moon above about 30°.
- **Engine owner actions:**
  1. Apply `engine/renderer-water-slot.patch`.
  2. Adopt a late-transparent pass for maps without water.
  3. Tag terrain (`userData.waterTerrain`) and dynamic objects (`userData.dynamic`).
  4. Make sure terrain normal maps use consistent UVs.
- **Not done:**
  - underwater view for divers (the camera never goes below the surface);
  - rain rings;
  - boat hull buoyancy (gameplay can use `sample`, plus the FFT height readback that `fft.js` could expose);
  - an audio hookup.

## Verification (how to rerun)

```
cd scratchpad/water/final && python3 -m http.server 8741 &
node tools/shot.mjs name='scene=harbor&light=night&preset=high'       # PNG → shots/, reports context loss + errors
DPR=2 PERF=1 node tools/shot.mjs p='scene=river&preset=ultra'           # timing at the real pixel ratio
node tools/probe.mjs 'scene=harbor&fx=1' '<js expression>'              # API and pixel probes (FX layer, ripples, sample)
python3 tools/bands.py shots/*.png                                      # vertical-banding metric
tools/check.sh                                                          # syntax check of all modules
```

## 10. Game integration (`src/art/water.js`)

- **Build.** `map-builder` → `buildWater(renderer, world, grid, mission, theater)` after the terrain is ready (real
  terrain only), before units spawn, so the bed capture sees the carved ground, piers, rocks and hulls of the map but
  no soldiers. The map handle's `ready` also awaits `system.texturesReady` (foam/normal textures decoded before the
  first frame). `buildTerrain(..., {ownWater: true})` returns `water: null`; if the water build throws, the flat
  masked placeholder plane is used instead.
- **Bodies.** `waterBodyDescriptors` wraps `waterBodiesFromGrid` with the surface at `WATER_LEVEL = -0.1 m` (terrain:
  shallow bed -0.35 m, deep -1.2 m), the theatre preset (snow: `fjord` still water, `clear` rivers; desert rivers
  `muddy`; coast/night lakes `harbor`), a shore ice shelf on the Norway snow maps (`iceShelfWidth`: 2.6 m on still
  water, down to 0.6 m on fast rivers; M1 2.6, M2 1.8, M3 1.3), `frozen: true` when `mission.water.frozen`, and surf
  on non-snow seas. Mask bodies use their bounding box as the mesh; texels more than ~0.7 m outside the water cells
  are discarded (`maskCut`), so land dips inside the box never show water.
- **Banks (continuous shore field).** User request 2026-09-30: "make the edges of the shore more smooth and less
  polygonal". Shorelines no longer come from the 0.5 m nav cells. `src/world/shore-field.js` (`buildShoreField`)
  builds one signed distance to the shore (m, > 0 in water) and one to the deep-water edge, on a 0.25 m lattice over
  the map and its scenery apron, from the mission's own water shapes:
  - `path` rivers: the centreline and its per-point widths are smoothed into a tapered ribbon with flat ends, like
    `grid.fillLine`;
  - `poly` / `rect` lakes, fjords and reservoirs: a smoothed outline. Edges along the map boundary are open water,
    not shore;
  - `circle` islets and ponds: true circles (authored islets are lobed polygons instead, e.g. M2 `islet()`: a
    perfect disc reads as machine-made);
  - smoothing (`smoothCurve`): sharp corners are first cut by a chord 0.45 m inside the corner, then 5 rounds of
    Chaikin corner cutting (each cut ≤ 2.5 m) give a tangent-continuous outline. Straight sides stay straight;
  - features compose in mission order with a 1.6 m smooth union or subtraction (smooth max), so a river mouth or a
    camp polygon cutting a bank gets a fillet, not a crease;
  - deep water = the wet field minus `shoreShallowWidth` (the nav shore rim), plus explicit shallow features.

  Some nav wet cells disagree with the shapes by more than 0.4 m: structure footprints, painted roads, and the
  apron's extruded shores. Around those cells the field blends, over about 2 m, into an exact Euclidean distance of
  the cell mask (Felzenszwalb EDT), upsampled and box-blurred. A faded value noise (±0.25 m, 1.3–4.3 m scales)
  keeps banks from looking machine-drawn.
  - **Consumers.** `buildTerrain` builds the field once (the apron code field first) and hands it to:
    - the map carve and the apron carve (`opts.shore` → `carveDepth`), so the seam is identical: the apron's seam
      band only fades out the map's residual, and its mesh is split to 0.25 m over banks (`art/apron.js`; an unsplit
      neighbour takes the split cell's edge vertices into a fan, so no T-junction pinholes), so a bank crossing a map
      edge keeps its line (bank contours turn ≤ 25° per 0.5 m through every seam, or no more than 10° over an
      authored corner within 5 m of the edge, e.g. the M17 / M19 quay rectangle: `tests/unit/apron-seam.test.mjs`,
      `tests/edges-void-<id>.test.mjs`);
    - the splat (`buildSplat` `opts.shore`): the wet bed and the shallow/deep line follow the field, and non-snow
      theatres get a damp wet-sand or mud line within 0.8 m of the shore;
    - the water bodies (`d.sdf`): the bake's mask distance near the banks and the shore distance for the contact
      foam and the ice rim are the field itself, so they stay smooth at any bake resolution. A chamfer is kept only
      for dry spots inside the water (captured rocks, piers, hulls) and for far water.
  - **Gameplay** is unchanged: the nav grid is not touched, and every nav cell centre that disagrees with the drawn
    shore lies within 0.5 m of it (the noise fades out where a cell centre already sits across the noiseless line) (`tests/unit/shore-field.test.mjs`, `tests/shores.test.mjs`).
  - **Cost:** built once at load, in about 0.3–0.4 s for M1–M3 (headless GPU run, the 90 m apron included; `tests/shores.test.mjs` logs it). The field is clamped at ±4 m.
  - **Screenshots:** `docs/screenshots/shores-before-after.jpg`.
  - **Fallback** (no field: placeholder terrain, a failed build): the carve follows a bilinear signed distance to the
    wet/deep cells (`cellSignedDistance`, `carveDepth`), evened out along the edge (`smoothSigned`: a ~1.5 m tent
    blur on the edge cells only), and the bake blurs its shore distance twice. Either way the shore ice ends where the
    bank rises out of the water (the per-pixel bed depth), not at the body's cell mask.
- **Interaction.** `WakeTracker` (per displayed frame, in `mapHandle.frame`, before `engine.render()`): swimmers,
  waders and divers emit alternating-sign strokes with foam; boats emit a bow wave, churning prop/paddle wash and two
  Kelvin shoulders every frame (the raft's paddle rings out on alternating sides; the rowboat's two oars catch
  together, a ring at each blade once per row stroke of a period set by the speed — `art/oars.js`, the clock the
  oarsman's arms follow through `strokeOf`). A raft paddled by its drawn crew (`art/boat-crew.js`: the men on the
  side tubes on their own sides, the Marine steering, all in time at a cadence of the speed) splashes its own water
  instead: `paddleFx` at each blade as it goes in (a small ring and a splash of foam), as it comes out (the swirl)
  and drips as it is carried forward; `strokeOf` then reads the crew's clock (`v._paddleClock`); entering the water (a commando wading in, a body falling in, a raft launched) and
  dying in it splash (ripple ring + `fx.spawn('splash')`). Events: grenade/charge/barrel `explosion` in water →
  water column (-0.6 m, foam 1) + ring of secondary drops + a large splash; `projectile:bounce` in water → splash;
  missed `shot` into water → spout; `unit:water` dive/surface/row → rings.
- **Dry hulls** (`src/art/water/hulls.js`). The surface is one sheet depth-tested against the world, and an open
  boat's floor sits at the waterline (raft floor +2 cm, rowboat floorboards +3 cm over a bilge below it), so as a
  hull bobbed (±5 cm), pitched and rolled, or a swell / surf crest ran under it, the water came up through the floor
  and the men sitting there looked as if they sat in water (M2: floor flooded in ~43 % of frames). Every frame
  `frame()` hands the water the boats as drawn (`dryHullOf`: the visual's world matrix, so bob, pitch, roll and the
  berth offset are included; nearest 8 to the view) and the shader (a) discards water fragments inside each hull's
  waterline plan, taken in the hull's frame at the fragment's height (a two-sided superellipse per library type,
  fitted inside the outer skin: the raft's tube centreline, the rowboat's lines from -10 to +25 cm with their flare,
  the decked patrol / fishing boats 8 cm down; the mini-sub runs awash and stays wet), and (b) lays the wave / surf
  displacement down round each hull in the vertex stage (still within 0.3 m of its waterline box, full waves 1.8 m
  out; the normals keep the waves' shading), since the hulls do not heave with the sea — no crest stands over a side
  tube. Wrecked or deflated hulls take water. The open boats' plans stop just under their bottom (raft 9 cm, rowboat
  22 cm below the waterline, `under`): a hull resting on a bank is lifted clear of the water, which stays drawn
  under it. GPU test: `tests/boat-dry-hull.test.mjs` (flat-magenta water, floor pixels read back every frame: M2 raft,
  M13 raft at sea, M14 rowboat). The raft drawn outside the sim — inflating before the sim's raft exists, its sheet
  after it went into the Marine's kit — gets the same cut-out (`art/raft-actions.js raftDryHulls`, `dryHullOfObject`
  with the plan narrowed to the folded sheet and laid over the part not yet gathered): the M13 swell had washed over
  the spread sheet. The raft's floor sweeps up into its raised bow tube (`art/raft-hull.js raftFloorFix`, raft.py
  `floor_z`): flat, it left a slot under the bow tube through which the water — or, inside this cut-out, the bed —
  showed ("the raft has a hole in the front"). GPU test: `tests/raft-dry-interior.test.mjs` (water magenta, ground
  cyan, the pixels over the floor in every state, from ahead / astern / the sides at 40° and 70°; the hull mesh's
  open edges round the floor inside the tube in both LODs).
- **Boats on the ground** (`src/art/boat-rest.js`, posed in `art/vehicle-model.js`). A boat used to float flat at the
  water level whenever its centre was over a wet cell, so a hull half on the bank (the M1 raft on the peninsula's west
  shore, M3's and M19's rafts, a raft the Marine inflates at the water's edge) had the snow or mud come up through it,
  and on dry land it sank by its draft. Now the hull's underside (the lowest point of every 10 cm column of its drawn
  mesh, every LOD, intact or the deflated wreck; ≤ ~400 columns on big hulls) rests on the drawn ground under it (the
  terrain mesh's own triangle, `terrain.surfaceAt`: bank, beach, shallow bed) and, where there is water, on its
  floating height (level + the bob of a boat at rest): the pose minimising the height of its centre of mass over those
  supports (a convex energy with stiff contacts, damped Newton). Afloat that is the old floating pose; half beached
  the land end lies on the shore and the water end floats, tilted between; on a slope it pitches and rolls onto its
  contacts. The raft's tubes flatten 6 mm where they touch; the bob dies away as more of the hull lies on the ground.
  Deep keels (patrol / fishing boat, mini-sub) only rest on ground standing out of the water. The raft's paddles left
  in their rowlocks swing up so the blade lies on the bank (`art/boat-crew.js rowlockFit`). Visual only: driving keeps
  the hull's footprint on wet cells as before. Tests: `tests/unit/boat-rest.test.mjs`, GPU `tests/boat-rest.test.mjs`
  (every mission's boats against the terrain mesh, M1 beached / inflated at the shore / deflated on the bank).
- **Layering.** `lateDecals: true` moves the ground-decal pass after the water (vision cones and markers stay readable
  over rivers); FX spawn on `FX_LAYER` (`world.fx.lateLayer = 11`); `LateFxPass.roots` scans registered roots
  (`handle.addLateRoot`) every frame so a splash or smoke puff over the water draws on its first frame.
- **Fixes made while integrating.** No water draw before the first `update()` (a briefing frame bound unset inputs:
  GL sampler-type mismatch); planar reflections are skipped until the sun's shadow map exists; ripple foam weighs
  more in the foam coverage (`smoothstep(0, 0.5, rFoam) × 0.9`) so wakes read at game zoom; `dbg = 12` shows
  (ripple foam, coverage, lace density).
- **Tests.** `tests/unit/water-integration.test.mjs` (descriptors, ice/presets, M1–M3 grids, WakeTracker, FX layer,
  assets/credits) and `tests/water.test.mjs` (GPU: M2 build, hook order, `sample()`, wakes, grenade splash on the late
  layer, all presets without GL errors). Screenshots: `docs/screenshots/int-water-m1-fjord-swimmer-grenade.jpg`, `int-water-m2-river-boat-wake.jpg`,
  `int-water-m3-river-swimmer-grenade.jpg` (high preset, 1280×720).

- **In-game cost** (RTX 5090 headless, 1280×720 CSS px, preset pixel ratios, frame ms with a sync readback, water
  off → on; noisy, ±0.5 ms): low M2 1.6 → 1.8, M3 1.6 → 2.8; medium 1.9 → 2.3, 1.5 → 2.8; high 1.9 → 3.4,
  2.6 → 5.5 (the planar reflection re-renders the map, grass included); ultra 3.4 → 3.6, 4.3 → 4.9. CPU
  `frame()` 0.1–1.0 ms; build (capture + bake) 50–125 ms at load.

- **The diver under the surface** (user 2026-10-11 "he should be visible clearly when under water"). The Marine's
  swim / dive poses are `src/art/swim-pose.js` (procedural, after the mixer: prone and fully submerged with a flutter
  kick, breaststroke at the surface, standing / treading idle; anyone on a water / shallow cell is drawn standing on
  the bed, `wadeOffset`). While he is shown under water, `handle.frame()` hands him to `WaterSystem.setSubmerged`;
  `WaterPass` first draws him alone into a depth mask (`renderSubmergedMask`: R = his nearest `gl_FragCoord.z`, G =
  selected) and, where he is the nearest surface, its copy step pushes his depth 1 m back, so the water surface is
  drawn over all of him — a fin or his tank breaking 25 cm shallows included. The shader (`subMask`, `subLook`,
  `subBox`) shows him through it like the bed (refracted, tinted, a 9-tap blur ~1.2 px at zoom 1) but as if under at
  most 0.3 m of water with ×0.55 absorption, his colour taken down (×0.42) and the sky's reflection over him cut
  (×0.15), plus a rim of scattered light round the silhouette (a dark edge on bright ice / foam; stronger selected
  and at night); under the shore ice a dark shape. Cost: one extra draw of his body into a float target and 17 mask
  taps per water pixel inside his screen box, only while he is submerged and on screen. Exhaled bubbles: a few
  foam specks over his head every 0.6–1.6 s (`WakeTracker._bubbles`). Test: `tests/marine-swim.test.mjs`
  (`tests/swim-page.mjs diverContrast`: ΔE of his median colour against the water's, and how many of his pixels
  stand out).

## 11. Water down the M3 dam (`src/render/dam-water*.js`, `src/render/dam-flow.js`)

The dam's falling water is drawn on the late FX layer on top of the water surface (the river body stays the
system's). The user asked for it to be "as realistic as possible"; reference notes (overflow spillways, plunge
pools, hydraulic jumps, tailwater, winter low flow) drove these choices. From a high oblique camera, the eye reads
motion at the right speed, stretching along the flow, a dark-to-white gradient down the fall, and spray at the foot.

- **Spillway sheets (`dam-water-mats.js` SHEET_FRAG).** The pattern is advected in *travel time*,
  `τ(s) = (√(v0² + 2gs) − v0)/g` (s = fall from the lip), so the water accelerates down the face and every feature
  stretches with the fall. At the top is a smooth glassy laminar sheet: sky reflection, streamwise striations, ridge
  glints and fast, broken Kelvin-Helmholtz ripple bands (~13 per second of travel time, from value noise, so they
  come at irregular spacings and never read as a ladder). A faint milky stage comes
  next. From the aeration inception point (3.9 m down the 5.4 m gate sheets, so that the transition is on screen:
  the camera never sees the crest), white fingers lengthen with the fall and merge into opaque streaked white water
  (alpha 0.9–1). The edges neck in and break into fingers that shed droplets. At the foot, an opaque, ragged
  impact band on the same clock meets a splash-crown ribbon (white water thrown up about 0.2–0.6 m, torn into jets),
  and the pool's boil and foam extend two cells under the curtain, so sheet and pool overlap without a seam. Trickles use the same clock (a clinging glassy film with droplet packets). A splash zone of
  spray-soaked dark concrete with a rime fringe, the wet streaks, the frozen trickles and the icicles stay.
- **Flow bake (`dam-flow.js`, ~0.2–0.4 s at load).** A 2D *stable-fluids* solver on a staggered 80×80 grid (0.7 m
  cells, in the dam frame) over the pool and river. The water mask comes from the nav grid's water/shallow cells
  downstream of the face's foot. The solver runs semi-Lagrangian advection, bank drag (a fast core and slow edges)
  and eddy viscosity, then SOR pressure projection with *mass sources*:
  - the boil where the plunging jet comes back up;
  - a sink at the face, so the **roller** runs back to the wall (−1.3 m/s at the surface);
  - entrainment sinks beside the jet, so the corners answer with **side eddies**;
  - the jet's downstream push.

  The final field is exactly mass-conserving (`div = sources`; unit-tested at < 1 % of |v|/h). It is scaled so
  that the core runs at 1.5 m/s. Two scalars are then advected through it to steady state: *foam* (22 s life:
  carried and thinned down the river, collecting in slack water) and *aeration* (2.2 s: the white boil and the
  jump). The result is uploaded as a half-float RGBA texture (current, foam, aeration). Foam and aeration are
  blurred over the water cells first (σ 2.2 m across, 1.1 m along the stream): advected without diffusion, they
  end on a straight line along the jet's flanks, which drew the boil as a box with ruler-straight sides. The
  shader also reads them through a ragged, slowly breathing warp (up to ~2 m across, ~0.8 m along), so the
  boil's flanks fray irregularly into the slack water.
- **Pool shader (`dam-water-pool-glsl.js`).** It is drawn on a mesh over the water cells only, with premultiplied
  alpha.
  - **Foam (`dam-water-foam.js`).** The foam is a persistent field on the GPU: ping-pong half-float targets
    (512×672 over the pool and the first ~40 m of river, 6 cm texels). Every 1/15 s it is advected by the baked
    current with MacCormack (limited), gathered where the surface converges (eddies, the roller at the face, the
    banks), thinned where it diverges, and faded over ~15 s; foam older than ~30 s (threads in the eddies) dies.
    It is born only on thin lines (the ragged roller toe, ~1.9 m past the boil, brightest under the two sheets, and
    each sheet's plunge) as big open cells, rafts and wandering lanes, so it leaves them at once and drifts off as
    whole patches. It neither streaks from fixed spots nor leaves in rings. Along with its thickness, each parcel
    carries its displacement since birth and its age. The pool shader draws the lace at that *material
    coordinate*: a Worley wall network (power diagram, curved walls, ~0.4 m cells with patches of ~0.8 m open cells,
    plus ~0.17 m cells in dense foam, walls of varying width eaten into bubbles by the foam texture). Thin foam
    is torn: its walls break into fragments with irregular gaps, so it reads as lace, not cracked ice. The lace is glued to the foam: it deforms with
    the strain, is never re-seeded or cross-faded, and a raft keeps its holes all the way downstream. Thickness sets
    the walls' width, from sparse grey threads (alpha ~0.35) to white rafts (~0.92). Where the strain packs the
    walls finer than ~2 px (shear layers, eddies), they turn into thin foam lines: ridges of a coarser noise at
    the same material coordinate, drawn out by the shear, with clear water between them. The shader samples the field back-traced along the current
    by the time since its last step, so the foam glides at the display rate. In the GPU test the whole dam-water layer
    costs ~0.9 ms (budget 1.5 ms).
  - **The plunge.** Two impact plumes under the sheets widen downstream and merge. Over them lie milky aerated
    water and a churning boil (two counter-sliding lace layers) whose size and brightness pulse by about ±15 % on
    an irregular 1.5–3.6 s clock. Upwelling domes lift (brighter) and push the lace outwards; their centres show
    darker clear water. The boil ends at a fixed, ragged, brighter toe line. Past it, the jump is 2–3 irregular
    humps decaying downstream. Their crests are lit and their troughs blue-grey (through the foam too), and the
    clear water in the troughs is darker. The aerated body clears past the jump.
  - **Surface.** A rough, flow-mapped surface adds sky Fresnel and sun glints (more in the boil and the fast core).
  - **Light.** Lit by the mission's sun direction and sky; dimmed at night.
  - **Stability.** Everything is anchored in world/dam space (no screen-space terms), so panning and zooming never
    swim. Every animated term divides the 3600 s clock wrap.
- **Spray and mist (`dam-water-spray.js`).** These are stateless GPU billboards, closed-form in (seed, time),
  with no per-frame CPU work. They come only from the two sheets' plunges (the trickles only ripple the pool), so
  everything stays within ~5 m of them.
  - 44 impact-cloud puffs, 1–3 m tall, stand in front of the face along each sheet's impact line. They are soft,
    torn and churning, they pulse, and they drift out and downwind. They hide the pool's contact line with the face.
  - 380 spray clumps and droplets are thrown up and out on ballistic arcs and fall back. A droplet is a translucent
    grey-blue streak along its screen velocity (up to 6×), so it never reads as the drifting snow.
  - 64 mist puffs: half are a low veil hugging the face's foot either side of the plunge (it dims the face and the
    walls' bases); half rise off the boil and drift downstream with the mission wind (`world.wind.sample`, eased
    over 2.5 s).
  - The billboards' axes form a right-handed basis. Mirrored, they were back-face culled, and until this fix no
    spray or mist was ever drawn.
- **The burst (`dam-breach.js`, `dam-breach-glsl.js`).** Once the dam is destroyed the intact water fades out and
  the reservoir pours through the slot blown in dam_arch_destroyed (user: "The top part of the waterfall after making
  the dam explode needs to cause more water to flow down"; then "Make the transition of the waterfall seamlessly cross
  all segments, they should be aligned" and "The water on the river looks too fast after the dam explodes. Its not
  going as fast when falling vertically"). The ruin's own static `water_flow` sheet is hidden. Everything is ONE
  flow-aligned mesh and ONE shader — rows across the flow, the same across coordinate and travel time all the way —
  so the pieces meet edge to edge at the same width with the same streaks running through, and nothing switches from
  one piece to the next (every shading term is a smooth function of the position along the flow):
  - **funnel** on the reservoir (11 m, ±75°): each column a streamline from the rim to the slot's mouth; flow lines
    converge on the mouth, the chop smoothed into a darker glassy slick near it; it fades out at the rim, on the
    reservoir's level (+5 cm);
  - **slot**: the full width between the cheeks (running 0.35 m into them, narrowing to the lip's width). It stays on
    the reservoir's level as long as the reservoir's own surface lies under it — the body's mask is the continuous shore
    field, which runs ~1.5 m past its polygon over the tailwater cells under the deck (`BREACH.vEdge`) — then bends
    down to the lip (`d = 0.2 × head over the slot's floor`); white water is torn off the cheeks, piles against the
    central pier stub's upstream face and trails behind it and the side stubs, handing over to the column's aeration
    before the lip (no band at the lip);
  - **column**: over the brink (a curve from the slot's slope round to the face) and down the face as a sheet 0.85 →
    0.55 m out from the concrete, following its profile (`faceV`: plumb, then battered out to the waterline), bulging a
    little in the middle, with side walls back to the concrete; white streaks over dark gaps, frayed edges shedding
    droplets; its foot curves out and flattens onto the pool;
  - **river**: the same surface carried on along the river's centreline (`waterFx.surge`), widening from the column's
    width to the banks over ~12 m then to 18 m: a churning boil (cells warped in place) for the first ~6 m, then
    marbled foam (veins, rafts where it survives, a milky veil) thinning with distance, soft ragged banks; it replaces
    the old surge strip (foamMaterial / waterStrip are gone).
  **Speeds.** The pattern is octaves of value noise in (across, τ − t), τ the travel time from the rim computed once
  from the settled flow's speed profile — the lake ~0.4 → 1.5 m/s at the mouth, the slot accelerating, free fall down
  the face (`speedAt`: ~5 → 9.5 m/s), slowing through the foot into the boil, then the river `riverSpeed(d)` =
  1.2 + 2.2·e^(−d/12) m/s. Each octave is weighted by how close its feature length at the local speed is to ~1.6 m
  (4.5 m down the river), so features keep a readable size everywhere and every one moves at the local speed. Measured
  on screen at zoom 1 (profile cross-correlation, `tests/dam-blast-fx.test.mjs`): the fall ~290–340 px/s, the river
  ~70–90 px/s by the pool, ~40–60 px/s 16–22 m down (before: the jet's streaks were so long they stood still, ~0 px/s,
  while the old strip ran 80–130 px/s, faster further down). The flood front runs down the river at 2.2× the current.
  Spray off the lip (170 GPU droplets/clumps), impact cloud / spray / mist at the foot (createDamSpray, moved with it).
  Timing: the water front races from the mouth to the pool in ~1.7 s; the dam-break wall (`exp(−t/2.2 s)`) keeps the
  surface near full height in the gap at first; the reservoir drops `RESERVOIR_DRAWDOWN` 0.8 m over 40 s (art/water.js
  `drains`) and holds — the breach settles to a strong steady outflow and never stops (a save loaded with the dam down
  starts it settled). Cost on the RTX 5090 dev GPU, drawn alone without occlusion (an upper bound): 0.04 / 0.06–0.08 /
  0.08 ms at zoom 0.5 / 1 / 2 (the intact dam's water: 0.05 / 0.07 / 0.12). `tests/dam-blast-fx.test.mjs` checks the
  top band of the fall, the column to the pool, the funnel, the speeds (fall > river by the pool > river further down)
  and the seams (brightness jumps and edge kinks at each join, time-averaged) from 3 s to 45 s.
- **Sound.** Three positional ambience layers stop when the dam is destroyed (`until: 'dam'`): `waterfall` (the
  rush at the face), `waterfall_roar` (the plunge's low roar: the surf sample at 0.62× rate, `small` distance class)
  and `rapids` (the tailwater, 15 m downstream, `vehicle` class). `audio.js` passes an ambience layer's `rate`.
- **Tests.** `tests/unit/dam-flow.test.mjs` bakes on the real M3 grid and checks:
  - continuity and that no current crosses a bank;
  - the roller and the jet;
  - a fast core and slow banks;
  - side eddies;
  - foam carried and thinning downstream;
  - aeration confined to the plunge;
  - determinism.

  `tests/dam-water.test.mjs` (GPU) checks:
  - the build and the FX layer;
  - the plunge as the brightest water;
  - the foam pattern moving **downstream** on screen (cross-correlation of a luminance profile along the jet,
    0.1–0.3 s apart, the dam water's own clock and foam field stepped);
  - that nothing moves while paused;
  - the render-time budget (layer visible vs hidden ≤ 1.5 ms).
- **Screenshots** (1280×720, high preset): `docs/screenshots/dam-water-overview-z05.jpg`, `dam-water-z1.jpg`,
  `dam-water-spillway-z2.jpg`, `dam-water-pool-z2.jpg`.
- **Known limits.**
  - The bake is 2D (surface currents only). The roller and the entrainment are modelled as sources and sinks,
    not resolved in depth.
  - No rainbow: M3 is overcast, and an orthographic camera has no per-pixel view angle to place one.
  - The mist does not leave wet decals on the banks; only the face's splash zone is soaked.
