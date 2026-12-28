# Shadow Six graphics review

Use this sheet with the [asset ledger](asset-ledger.md) and [map register](materials/vehicle-maps.tsv). A code path establishes availability. A matched capture and a frame-time measurement establish how it works in play. Every row stays open at the photographic quality bar until it has both.

## Renderer audit

| Technique | Current path | Check or improve |
|---|---|---|
| Procedural noise | Terrain shading and the smoke, fire and round shaders in `src/render/vfx/` | Keep grain in surface coordinates. Filter high frequencies as one pixel covers more ground. Track a detail in a slow orbit. |
| Normal maps | Terrain, foliage texture arrays and rig materials | Use linear data. Confirm the direction of raised edges in raking light. Compare magnified seams to the far mip chain. |
| Ambient occlusion | Alpha-aware GTAO on High and Ultra plus baked and local contact shading | Include leaf cutouts. Check halos at boots, under packs and by rails. Keep contact on Low without a full-screen AO pass. |
| Roughness map | Packed material channels and shader masks vary across classes | Inspect the gloss lobe under a moving light on paint, rust, wool, damp timber and exposed skin. Check dielectric and metal separation independently. |
| HDRI sky | `engine/lighting.js` selects environment maps. `engine/env-grade.js` grades before PMREM filtering. The visible horizon has its own sky path. | Match sky direction, ground bounce, water and glass. Check low-resolution environment fallback. |
| Soft shadows | PCF with a preset-specific filter radius in `engine/renderer.js` | Check tree continuity, silhouettes near roofs, thin rails and moving wheels. Inspect at low sun and at the shadow boundary. |
| Planar reflection | `art/water/index.js` schedules reflection before compositing water | Match the real camera at banks, hull cuts and bridge edges. Keep surface ripples in world space. Review budgets before extending to wet paving. |
| Subsurface scattering | Leaf transmission and skin shading approximate light scattered through thin material | Compare backlit ear, leaf, hand and cloth. Check snow on shaded faces. No full skin diffusion pass has been established. |
| Particles | Pooled effects in `render/vfx/`, weather, scorch and wake layers | Check timing against the physical event, occlusion, soft contact with geometry and the final fade. Measure peak live count and overdraw. |
| Volumetric light | Local fire, smoke, fog, sun and atmospheric effects | A shared light-shaft pass is outstanding. Test low-cost occlusion and haze against the existing skyline. Preserve paths and detection colours. |
| Motion blur | Directional streaks on dam spray. The game has no general camera blur. | Keep camera blur off by default. Test short object-local shutter trails in cinematic views. Leave troops, reticles, tactical overlays and text sharp. |
| Color grade | Mission LUT, exposure and tone mapping in the renderer | Use one output transform. Compare neutral cloth and skin between scenes. Check snow, highlights, night signals and vision cones for clipping. |

Paths above are under `src/`. Compare atmospheric perspective at a fixed camera height. Reserve depth of field for close portrait and optic studies. Focus on the eyes or the actual target. Keep the tactical plane in focus.

## Field checks by setting

The first four rows cover the 31 map definitions. Lighting and location checks overlap these groups.

| Setting | Maps | Inspect first |
|---|---|---|
| Snow | M01–M05, M07, E06, E07 | Pine sprays crossing the sight, blue light through snow banks, exposed metallic rail heads, relief around sleepers and melt under eaves. |
| Desert | M08–M12 | Compare the M09 shot across the gate with M08 terraces and M11 erosion. Inspect dune geometry at sunset, dust colour in shade, sand ripples and heat over tracks. |
| Coast | M13, M14, E05 | Inspect wake and foam at a changing waterline, wood and chipped paint, reflection lag, light through spray and splash streaks. |
| Temperate | M00, M06, M15–M21, E01–E04, E08, B00 benchmark | Compare canopy density, skin response, boots and grass in motion. Check shadow coverage and patterned facade repetition. |
| Paris and inland water | M15 Seine and M16 canal | Inspect a complete boat transit. Check arch height, under-bridge light, contact at quay level, reflection of moving structures and wake scale. |
| Night and dusk | Apply to any selected night or dusk preset, including mission overrides | Check the environment map and exposure together. Keep smoke, muzzle light and lamp falloff legible without widening bloom over objectives. |

## Record each comparison

1. Capture the control first. Record build, mission, input, pose, camera, time, random seed, preset and viewport. Keep the raw controls and rejected passes beside the new frames.
2. Compare tactical, shoulder and close, including both ends of a zoom. Include the same moving object at several points in its path. Report occlusion separately from projection into the viewport.
3. Measure frame time, slow frames, draws, triangles, texture and target memory, encoded bytes and first load. Identify readback costs, emulated devices and hardware. Check shader compilation and the Low fallback.
4. Keep local proof under `~/placement-audit-screenshots/` and `graphics-proof/`. Add source receipts under `docs/materials/sources/`. Record what changed, costs, unresolved defects and test results in the ledger and progress log.
