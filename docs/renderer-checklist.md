# Shadow Six graphics review

Use this sheet with the [asset ledger](asset-ledger.md) and [map register](materials/vehicle-maps.tsv). A code path establishes availability. A matched capture and a frame-time measurement establish how it works in play. Every row stays open at the photographic quality bar until it has both.

## Ground and facade detail at changing zoom

The [Shadeland](https://github.com/xikhar/shadeland) study informed the way we decide which scales a pixel can resolve (SHADELAND-FRACTAL-20261229-1229). The implementation and field use Shadow Six noise and materials. No third-party code, imagery or palette was imported.

- Use `src/art/surface-detail.js` on stationary surfaces. One mipmapped 128² linear RGBA field (87,380 bytes with mips) carries the change in colour, cavity and two slope components. Rotate the slope back with each octave, blend the three projections by normal, and remove the normal component of the final slope. Keep the colour, normal, roughness and small-scale occlusion changes registered.
- Measure the length represented by a pixel from the square root of its surface area. The longer derivative limits detail at grazing angles. Use explicit texture gradients. Fade each layer over 1–2.9 pixels per mark. Stop sampling when the marks become subpixel. The four available scales are spaced by 3.65 with weight falling by 0.68 per level.
- Compare `SURFACE.grainAmount.value` at 0 and 1. Orbit at a fixed distance and move across a corner. Watch for stationary detail, consistent seams and edge shimmer in the near view, then check the far street for excess cost or contrast. Check the sign of tangent normals against the real bevel.
- M15 uses the field on the walk, limestone, slate and selected timber and metal finishes. The curb uses a separate metric normal map wrapped over the lip. Keep deforming surfaces in their own moving coordinates. Compare water, wet soil, snow and eroded rock separately before extending the effect.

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

## Advanced techniques

The entries below separate renderer support, evidence in a particular shot, and work that still needs a trial. The proof register is grouped by setting because a successful snow test says little about sea reflections. Paths are relative to `src/`. The field register names local artefacts under `graphics-proof/`. A study of one camera cannot close an entire row.

### Establish the shape and scale

Check against a measured object in the scene and a period reference. For the rifle, compare finger lengths, stock thickness, trigger reach, glass diameter and eye relief in millimetres. For scenery, compare the approach grade, headroom, hull or wheel contact and visible clearance in metres. Record a side view, a silhouette and a moving pair before changing lighting.

| Source or defect | Built path or gap | Decision and test |
| --- | --- | --- |
| Photogrammetry and Higgsfield | The [source register](materials/README.md) records generated studies and derived assets. A generated view has no calibrated scale or multi-view correspondence. | For a scan, keep acquisition rights and scale, remove baked light, repair holes and retopologize. For a generated study, verify the outline and material against independent dimensions. Re-light both under a second key. |
| Incorrect proportions, broken contact, twisted anatomy or a missing silhouette | The live renderer can draw new geometry, authored rigs and baked pose correctives. | Remodel the asset when the defect persists in a neutral material. Inspect joints, held items and hidden faces at the extrema of each pose. Retest UV stretch, normal direction, shadow, LOD, collision and replay. |
| Correct scale and materials | Skin, steel, cloth and wood may share a mesh. The projected size of each feature varies with distance. | Give the feature a physical width and map scale. Check roughness in moving highlights, metalness at a chip, thickness in backlight and contact shadows at joins. Check the same join at tactical scale. |

### Light, surfaces and sampling

| Technique | Built path or gap | Decision and test |
|---|---|---|
| PBR metallic-roughness, IBL and global illumination | `engine/lighting.js` and `env-grade.js` supply filtered environment lighting. Hero shaders vary metalness and roughness by material. No moving indirect bounce solver is assumed. | Check nickel, blued steel and polished timber under the same sky. Trial local irradiance probes or lightmaps for stable eave and cabin bounce. Clear or blend baked terms when a building burns. |
| Ray tracing and path tracing | No runtime path tracer in this WebGL renderer. | Use an offline reference with the same light direction and camera to diagnose reflected colour and contact. Measure a cheaper probe or material correction against it. |
| GTAO, HBAO, cascaded shadows and PCSS contact shadows | High and Ultra use `engine/gtao-alpha.js`. `engine/renderer.js` sets PCF radius. `render/contact-shadows.js` supplies local grounding. PCF alone does not establish contact hardening. | Test shadow texel drift on trunks and bridge rails. First stabilise the light projection and improve bias. Only compare PCSS blocker search, cascades or HBAO if a specific defect remains. Avoid double AO. |
| Screen-space reflections (SSR), planar reflections and probes | `art/water/passes.js` provides planar water reflection. There is no proven scene-wide SSR pass. | Prefer the existing reflection for a level water plane. Test short depth rays with an IBL fallback on wet paving only if offscreen objects and disocclusions stay stable. |
| Triplanar projection, vertex painting, splat maps and decals | `art/terrain/terrain-glsl.js` blends packed splats with stochastic samples. `art/field-arms.js` combines projected grain with vertex masks. `render/blast-marks.js` adds damage. | Preserve phase and slope across seams. Match edge wear to curvature, cavity and handling. Check dark corners do not double the AO term. Keep decals on their receiver as it turns or collapses. |
| Tessellation, displacement and parallax occlusion | Mesh relief and water displacement exist. Height blending in a shader alone cannot change a silhouette. | Spend vertices on banks, crests, eaves and ground contact. Reserve parallax occlusion for close inset details with stable texture derivatives, grazing-angle limits and distance fade. Test boots, wheels and visible collision. |
| Clearcoat, sheen, anisotropy and transmission | Coating, weave, grain and thin-leaf terms are material specific. A coloured specular lobe alone cannot establish a second interface. | Test clearcoat on paint against dull rust. Use directional sheen on fibres and timber. Compare transmission against the backlit edge and retain a cheap opaque path for small props. |
| Anisotropic filtering, LOD and impostors | `engine/texel-budget.js`, `art/terrain/tree-lod.js` and distance-based material branches control cost. | Review silhouettes, shadow casters and alpha coverage across the mip chain. Check specular antialiasing and blade width as details fall below a pixel. Compare oscillating zoom with dynamic resolution on and off. |

### Motion, atmosphere and optics

| Technique | Built path or gap | Decision and test |
|---|---|---|
| Gerstner or FFT water, foam, caustics and refraction | `art/water/fft.js` builds spectral displacement and whitecaps. `material.js` filters slope variance and uses depth, flow and projected caustics. | Test whether each preset actually displaces the surface. Use a coherent low-frequency wave model for boat contact. Avoid adding the same swell twice. Measure calm canal, exposed coast, breaking beach and quay separately. |
| Wetness, puddles, snow accumulation and ice | Terrain layers, tracks, contact masks and three-dimensional roof snow exist. | Check shoreline height against roughness, saturation and retreating foam. Check thickness, shadow, melt and exposed rail heads in winter. Track the edge of a wet patch through camera motion. |
| Foliage translucency and wind | `art/terrain/vegetation.js`, `grass-glsl.js` and `world/wind.js` have material and wind paths. | Match the leaf and branch attachment through a gust. Measure canopy density at each mip, far shadow coverage and ankle contact on moving terrain. |
| Atmospheric scattering, volumetric fog and clouds, god rays | `engine/horizon.js`, mission haze and local smoke provide depth cues. No general volume integration is verified. | Compare aerial perspective against the skyline. Test short, depth-limited light shafts behind cover at low sun, mask the HUD, and check a no-shafts path on Low. |
| Weather and day-night variation | Locations select sky, exposure, LUT and weather. Preset support does not establish continuous time of day. | Match sun, reflected sky, fog and practicals at dusk. Check wind direction across dust, smoke, hair and water. Recheck vision and marker colours. |
| Hair anisotropic shading, eye and teeth shaders | `art/scalp.js` and `art/face.js` have hair and corneal highlights. Dedicated dental response and strand anisotropy need separate proof. | Move the key light over the temple. Check under hats, at the nape and across the eye line. Test occlusion inside the mouth during movement. |
| Cloth simulation, IK, ragdoll, morph targets and facial rig | `art/unit-model.js` and the weapon and hit rigs solve poses and contacts. Full cloth, facial articulation and general physical ragdolls remain unproven. | Prioritise elbow continuity, hand contact, eye line, weight transfer and planted feet. Only add skin or cloth correction where a matched moving pose exposes collapse. |
| HDR, ACES, AgX, LUT and bloom | `engine/renderer.js` chooses the output transform. `engine/film.js` includes display grading and small dither. Medium and above isolate bright sources for bloom. | Compare bright snow and dark metal in one frame. Keep the magnified scene in linear light through the glass and encode once. A selectable tone mapper needs a scene test before endorsement. |
| Depth of field, chromatic aberration, vignette, film grain and lens flare | The camera uses selective lens shading and display dither. No general lens stack is required. | Focus on eyes or the ranged point. Keep the tactical plane, wires and text sharp. Check any flare against cover. Reject coloured fringes or grain that hides a one-pixel mark. |
| TAA, upscaling, temporal accumulation and denoising | Low uses FXAA. Medium through Ultra use SMAA. `engine/dynamic-res.js` adjusts resolution without history-based reconstruction. | Before TAA, measure a static edge and moving highlights. A temporal trial needs motion vectors, neighbourhood bounds, reactive masks for glass, leaves and spray, and a history reset at zoom, camera cuts and resize. Check the first newly visible pixel behind a crossing unit. |

### Evidence by setting

These shots exercise the named subjects. They do not isolate every shader in the frame. Unlisted effects remain unverified for that setting.

| Setting | Existing matched evidence | Next open comparison |
|---|---|---|
| Winter | `43-eaves/edges.png` and `43-eaves/loft.png` cover accumulation and eave undersides. `53-impact/m04-native.jpg` covers the rifle round against pine. | Thin branch ends, snowy ballast and exposed steel. Compare a rail highlight as the view leaves the shoulder. |
| Desert | `41-ramps/compare.png` covers terrain joins. `53-impact/m09-native.jpg` covers the strike beside masonry. | Sand depth at a low angle, shrub attachment against plaster and airborne dust at the gate. |
| Sea and harbour | `50-water/five-maps.jpg` and `50-water/matched.csv` record the water comparison. `53-impact/six-views.jpg` includes M13. | Separate wet sand, shore foam, displacement and craft contact. Check through the scope too. |
| Temperate and inland water | `48-stride/paris.png` and `53-impact/m16-native.jpg` show movement and impact. | Paris arch clearance, canopy density, haze, near grass and wet pavement under moving reflections. |
| Night, dusk and interiors | Lighting paths are shared. The daytime comparisons above cannot verify night, a dark cabin or a transition through a lit door. | Measure highlights, reflection stability and local bounce independently before extending the lighting pass. |

### Additional techniques to test

- [Filter subpixel normal variance](https://github.com/google/filament/blob/main/docs/Materials.md.html) on metal edges before adding temporal smoothing. Check existing geometric roughness first.
- [Preserve alpha coverage in mips](https://www.ludicon.com/castano/blog/articles/computing-alpha-mipmaps/) when a cutout canopy thins with distance. Compare the area of the shadow too.
- [Blend surface gradients](https://jcgt.org/published/0009/03/04/) when decals, procedural bumps and triplanar materials share a surface. Use [stochastic tiling](https://eheitzresearch.wordpress.com/722-2/) with registered colour and data taps to protect the mean and avoid repeating patterns.
- Compare [separate branch and leaf motion](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) against the same branch at rest. Check [wave profiles and surface derivatives](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models) against a fixed hull and a drifting one.

## Human characters

Use the [human rendering audit](human-rendering.md) to review anatomy, costume fit, corrective poses and the lighting of skin, hair, eyes and cloth. Check both hands in motion on the actual equipment, including the eye model and the budget fallback. Keep measurements separate from visual approval.

| Inspection | Techniques to try and how to judge them |
| --- | --- |
| Skin in side light | Compare PBR roughness, oil, pore normals and curvature with subsurface scattering at the cheeks, ears, nose and fingers. Check sweat, dirt, wetness, crease AO, rim and fill as the actor turns. |
| Eyes and expression | Test corneal refraction, iris parallax, wet tear line, lid closure, lashes, saccades and blinking. Check the FACS facial rig, blendshapes and wrinkle maps across expressions. Watch lip sync, teeth, tongue and mouth cavity during speech. |
| Hair at the silhouette | Check hair cards, Kajiya–Kay or Marschner anisotropy, brows, stubble, beard, hairline and nape against bright and dark backgrounds. |
| Clothing and equipment | Check cloth simulation, secondary motion, fabric weave, sheen and fuzz. Inspect leather, webbing and metal attachments for separation, wear and contact shadows. |
| A moving body | Check anatomy and proportions, breathing, idle motion, skeletal animation, IK/FK handover, foot IK on uneven ground, hand and finger IK, nails, muscle correctives, pose-space deformation and skin sliding. Inspect ragdoll transitions, hit reactions and wound decals on the moving mesh. |
