# SHADOW SIX: rules for every commit and push

## CI and testing gates
- CI on GitHub (`.github/workflows/ci.yml` and `pages.yml`) must always be green.
- Run `tools/ci/check.sh` before every commit and push: it runs the same steps locally (`npm ci`, `npm run build`, the Pages site checks, all four unit-test shards) on the committed tree, on the workflows' Node 24 version, in about 5 minutes.
- Never commit or push with a failing check. Fix the cause first — a failing test is a real problem until proven otherwise; do not loosen or weaken a test to hide a regression (e.g., `tests/unit/veg-water.test.mjs`, `tests/unit/line-extras.test.mjs`).
- Add targeted unit tests alongside non-trivial fixes (e.g., `tests/unit/art-m01.test.mjs` in `3bf77e82`, `tests/unit/art-m02.test.mjs` in `931338b3`, `tests/unit/snow-winding.test.mjs` in `fda5580d`, `tests/unit/power-lines.test.mjs`).

## Progress log (`docs/PROGRESS.md`) and commit structure
- Every mission or feature commit must append a summary entry to the bottom of `docs/PROGRESS.md` in the same style as the M01/M02 placement-review and merge entries (`3bf77e82`, `931338b3`, `3314e262`, `fda5580d`, `8742d047`), in addition to any detailed audit log (such as `docs/placement-audit/AUDIT-LOG.md`):
  - Heading: `## YYYY-MM-DD: <Topic / Mission> (<branch-or-scope>)`
  - Motivation/scope line, concrete bullet list of findings and fixes (item IDs, old → new coordinates/rotations, visual-only vs gameplay/grid impact, collision findings/fixes).
  - `- **Verify.**` / `- **Gates:**` section recording: visual check, solution verification (as-is or recomputed, WIN time, objectives, detections/exposures `0/0`, jitter runs when run), collision probes, `navcache --check all` / refreshed caches, and `tools/ci/check.sh` pass count (or explicit note if a sandbox lacks Node 24).
  - `- Evidence:` naming the local screenshot folder/pairs.
- Keep one focused commit per mission or scoped change. Commit messages must state what changed, solution status (as-is or recomputed + WIN time + `0/0`), collision check result, navcache status, and `tools/ci/check.sh` / unit-test result.
- Do **not** commit or push audit screenshots to git; store before/after pairs locally outside the repo (`~/placement-audit-screenshots/<mission>/`) and name them in the audit log / `PROGRESS.md` evidence line.

## Map, snow, and navcache invariants (from `3bf77e82`, `931338b3`, `fda5580d`, `ec60dedd`)
- **Nav caches (`tools/solutions/navcache/*.{json,print.json}`)**: format-2 print records hash every `NavGrid` layer, the mission's authored data (`missionPrint`), and every browser input file. Whenever a navcached mission (`m03, m04, m07, m13, m18, m20, m21, e01..e08`) or shared map-build source changes, refresh its cache with `node tools/solutions/navcache.mjs <id>` (or `all`) on Node 24 so `tests/unit/navcache-print.test.mjs` stays green.
- **Snow rut model (`src/world/line-extras.js`)**: moving street furniture near snow ruts can alter `roadObstacles`-driven rut swerves (`src/world/roads.js`). Check `tests/unit/line-extras.test.mjs`, and add `LINE_EXTRAS.<id>.keepOuts` when moving an obstacle that existing ruts swerved around (see M01 `3bf77e82` and M02 `931338b3`).
- **Snow GLB winding guard (`src/art/snow-winding.js`)**: snow maps draw guarded library GLBs byte-for-byte as master (`tests/unit/snow-winding.test.mjs`, `fda5580d`). Prefer load-time geometry/material fixups in `src/art/building-fixups.js` over mutating guarded GLB binaries.
- **Collision integrity**: every mission change must keep solid collision airtight (walls, buildings, vehicles, fences, closed doors/gates, stairs/ramps/railings) and verify both blocked crossings and legitimate routes.

## Shadow Six release checklist

- This is the canonical project guide. `CLAUDE.md` points to `AGENTS.md`. Edit the target once and verify both names return the same contents. Read `docs/PROGRESS.md` for the current baseline before starting.
- Work on `master`. Preserve unfinished work. Stage only the files you own, read the entire diff, check every referenced asset is tracked and verify actual response byte lengths. Increment `ASSET_VERSION` in `tools/build/build.mjs` on every commit, including reverts.
- Serve the site and test actual gameplay in DGX1 Firefox and Chromium. Check loader completion, scene rendering, the changed feature, movement and actions, tactical to shoulder zoom and the return. Inspect console, WebGL and network errors. Serialize GPU and browser work. If using parallel workers, use CPU work in the same harness with disjoint scopes. Do not launch other containers or Codex sessions.
- Audit all 31 maps for shared defects. Preserve gameplay, solid collision, cover, sightlines, detection, route timing, tactical clarity and saved games. If an authorized layout change affects a solution, update it and replay end to end. Verify all 30 solutions and E06 Easy win at zero detections and exposures. Check for idle gaps in playback. Never bypass a failed check or relax its limits.
- Ship small finished increments promptly, usually within an hour of active work. Push to `master` without force. Verify `git ls-remote origin refs/heads/master` equals the full local commit. Wait for **both CI and Pages** and every job on that exact SHA and branch to complete successfully before resuming features. Investigate failures and cancellations from their logs, fix the cause and repeat the gates. Document any proven external failure and run ID in the progress log. Report the commit and links to the successful runs. Check the live version and deployed bytes.
- Screenshots stay local. Keep videos outside Git for delivery through Drive. Never commit captured frames, recordings, test galleries, credentials, unrelated tools or work from another project.

## Game graphics and proof

Use the [renderer checklist](docs/renderer-checklist.md) for every art pass. Review all twelve techniques against the mission, camera and quality preset.

- **Remodel when the form is wrong.** You have standing permission to resculpt or replace any asset that cannot meet the realism target through material work alone. This includes characters, hands, weapons, vehicles, boats, buildings, terrain and vegetation. Establish real scale and proportions from appropriate references, test the moving silhouette, contact and occlusion, then fit the UVs and materials. Retain the collision and solution checks above.
- Compare photogrammetry with authored geometry and Higgsfield studies where helpful. Record scale, rights and origin. Remove baked lighting from captured albedo. Check contact shadows, reflected light, curvature and wear in a different lighting setup from the reference.
- Combine **procedural noise**, **normal maps**, **ambient occlusion** and a **roughness map** with real silhouettes, worn edges, correct metalness and grounded contact. Keep detail attached to the surface. Check seams, scale, motion and distant mips.
- Match the **HDRI sky**, **soft shadows**, **planar reflection** and **subsurface scattering** to the location, time of day and material. Keep folds, skin, foliage, water and snow readable in sun and shade.
- Use **particles**, **volumetric light**, **motion blur** and **color grade** with restraint. Keep gameplay information sharp. Motion blur defaults off. Keep cinematic depth of field confined to faces and close optics. Preserve tactical focus, precise aim and visibility of the target.
- Review existing Higgsfield studies before requesting original references or PBR sources. Record model, prompt, date, source, rights, bytes and balance before and after each batch. Use the included plan when available. Never count an estimate as billed spend or attribute other images to Higgsfield.
- Track open defects in `docs/asset-ledger.md`. Compare matched tactical, shoulder and close views, motion and native crops across at least three missions and four classes. Keep rejected trials visible. Label controls, settings, measurements and limits. Report frame time, draws, triangles and texture memory. Check Low on a fold viewport and preserve shared materials, culling and stable zoom. Clearly distinguish hardware measurements from emulation.

### Choosing an advanced rendering technique

Before adding a pass, identify the defect in a matched pair and check the [implementation and evidence register](docs/renderer-checklist.md#advanced-techniques). Record the route actually used by the map and preset. Compare a moving subject as well as the still frame. Measure the cheapest solution first. Retain a readable mobile fallback.

- For light transport, compare PBR metallic-roughness with image-based lighting (IBL), global illumination (GI) from light probes or lightmaps, GTAO or HBAO, cascaded shadows and PCSS contact shadows. Use ray tracing and path tracing for offline references where useful.
- For surfaces, consider anisotropic filtering, LOD and impostors, tessellation and displacement, parallax occlusion mapping, decals, triplanar projection, vertex painting and splat maps. Inspect curvature, cavity, edge wear, clearcoat, sheen, anisotropy, transmission and screen-space reflections.
- For water and air, check Gerstner or FFT water, caustics, refraction, foam, wetness, puddles, snow accumulation, foliage translucency and wind, atmospheric scattering, volumetric fog and clouds, god rays, weather and day-night changes.
- For people, review anisotropic hair shading, eye and teeth shaders, cloth simulation, IK, ragdoll contact, morph targets and the facial rig in motion.
- For the camera, compare HDR, ACES or AgX tone mapping and LUTs, bloom, depth of field, chromatic aberration, vignette, film grain, lens flare, TAA, upscaling, temporal accumulation and temporal denoising. Keep optics, thin wires, silhouettes, cones, paths and type stable. Enable an effect only when the comparison earns its cost.

### Human characters

- Start with the [human techniques audit](docs/human-rendering.md), the cast ledger, the closest licensed Higgsfield study and a same-pose control. Check proportions, anatomy, eyes, ears, hairlines, cuffs, fingers, nails, straps and headgear in profile and in motion.
- Evaluate subsurface scattering in skin, ears and nose, PBR roughness and oil, pore normals, sweat, dirt, wetness, wound decals, curvature maps, crease AO, contact shadows, rim and fill. Check wrinkle maps and blendshapes, FACS facial rig, lip sync, teeth, tongue and mouth cavity. Review corneal refraction, iris parallax, wet tear line, lashes, eye saccades and blinking, hair cards, Kajiya–Kay or Marschner anisotropy, brows, stubble and beards.
- Test skeleton and IK/FK, foot IK, hand and finger IK on real grips, muscle and pose-space correctives, skin sliding, breathing and idle micro-motion, cloth simulation, secondary motion, fabric PBR weave, sheen and fuzz, leather and metal kit, ragdoll and hit reactions. Verify placement through transitions at both detail budgets and in tactical, shoulder and close views. Record what remains open.

### Body contact and crossings

- Check support at the sole, toe, knee, elbow, pack and fallen body in profile through each weight transfer. Include level ground, steep and cross slopes, individual risers, ledges, debris and shores. Check held frames, idle turns, animation transitions and movement in both directions. Shadows cannot stand in for physical contact.
- Inspect clothing at every detail level through a full pose cycle. Check the whole silhouette, cuff inside the boot, ankle bend, sling, pack and collar. Reject skin or cloth breaking through another layer, hovering straps, pointed hems, stretched fabric, broken shading, coplanar flicker and holes in motion. Keep the failed angle beside the fix.
- Test guards responding to sounds, taking a new order and stopping on the way to a ladder. Keep the approach outside solid walls. Check bodies and equipment against the visible masonry as well as the navigation grid. Verify that each entrance is reachable without walking through cover.

### Eight reviews for vehicles and props

Use the [OnMars3D workflow brief](https://x.com/OnMars3D/status/2137672046108680588) and [production guide](https://onmars3d.ai/ai-3d-workflow) as a reference for tanks, trucks, boats, rafts, weapons, crates, barrels, fences and architectural details. Record the defect, comparison view and decision at each review. Keep rejected trials local and carry player feedback into the next round.

1. Check period references, silhouette and dimensions beside a person. Reuse suitable Higgsfield studies.
2. Split the model into named, replaceable parts with pivots, attachment points and clearance for motion.
3. Inspect the cage and wireframe. Use clean quad flow on curved and deforming parts. Retopologize scans, check normals and bevel radii, then inspect the final triangles.
4. Inspect an unwrapped checker in the browser. Aim for 10–15 px/cm on close materials. Measure actual density, distortion, seams, padding and mip bleed. Use shared repeating detail when a full atlas at that density is too large.
5. Review PBR channels together and separately under moving light. Align wear, cavities and roughness to the same geometry. Record color spaces, atlas layout, compression and bytes.
6. Exercise rigs, attachments, contacts, steering, recoil and damage through their full range. Check both intact and broken assemblies.
7. Inspect browser topology, UVs and materials in motion at tactical, shoulder and close distances. Measure level transitions, shadows, draw cost, frame time and memory on desktop and fold.
8. Compare matched views with the control and reference in the council review. Keep the best verified build and log remaining defects. Recheck collision, solutions and deployment before closing the entry.

## Overnight hyperrealism council loop

OVERNIGHT-COUNCIL-20261229-0833 • [Prompt credited to Justin Ankrom](https://x.com/jankrom123/status/2137807115720765486)

- Study the campaign, play the encounter and review its period, location, light, sound and physical references. Compare with real photographs and footage. Check the Higgsfield library and credit ledger before requesting a study. Identify the first visible or audible break in the illusion.
- Capture the baseline. Give three independent reviewers the same starting frames, in-play recordings, sound and measured costs. Use the current harness only. The graphics and cinematography reviewer judges image formation and material response. The physics and gameplay reviewer judges motion, contact, timing and player intent. The creative and technical director judges composition, identity and performance. Keep GPU captures serial. Reviewers can study the records in parallel on CPU.
- Score each observed criterion from 1 to 10 against the best work in the industry. Judge photorealism, visual fidelity, lighting, materials and textures, environmental detail, VFX, animation, physics, sound design, immersion, gameplay, art direction, performance and overall impact. Use a dash for missing evidence. Cite the actual shot, timestamp or measurement for criticism. A 10 requires exceptional evidence from that reviewer. Report divergent scores, including regressions.
- Rank defects, test competing remedies and repeat the identical captures. Include earlier attempts, fixed viewpoints, natural gameplay, the reference and the exact costs of each change. Recheck during movement, transitions and interruption. Ask the panel to reassess. Put scores or a direct record of the reviews in the progress log. Keep the better version and reopen the design when the approach itself limits quality.
- Test the connections between systems. Look for mass transfer, inertia and contact, believable wear, traces of earlier events, reflected light, displaced material and persistent consequences. Listen for appropriate surfaces, distance, occlusion, reverb, clothing, breaths and ambience. Look through a moving camera for changes in scale, focus and visibility. Keep gameplay responsive. Preserve shadows, highlights, sightlines and indicators. Never hide defects behind lens or grading effects.
- Look for one unexpected interaction that fits the setting. Demonstrate its effect on screen or in sound and measure its cost. Preserve the game's identity, solved routes and handheld budget. Use the [renderer checklist](docs/renderer-checklist.md) and [asset ledger](docs/asset-ledger.md) to rotate through weak scenes.
