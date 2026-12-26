# Material sources and packing

## Rebuild the field detail

From the repository root, in a Python environment with NumPy, SciPy and Pillow (including lossless WebP), run

```sh
python3 docs/materials/derive.py --inspect /tmp/field-proof
```

The December bake used Python 3.11, NumPy 1.24.2, SciPy 1.14.1 and Pillow 9.4.0. Use `--out /tmp/field-grain.webp` to verify without writing the tracked tile. The tool verifies the original digests and the decoded packed channels. Encoder versions may change the byte stream. Neither the original scans nor the inspection outputs are runtime downloads.

## Originals

The PNGs in [sources](sources/) came from Higgsfield MCP. Each adjacent JSON records the exact prompt, model, UTC job creation time, bytes, SHA-256 and credit charge. Auto selected `nano_banana_3`. No customer identifiers, media URLs or sign-in data are needed. These are generated references subject to the [Higgsfield terms for generated content](https://higgsfield.ai/creator-hub/help-center/account/who-owns-my-generations-and-can-i-use-them-commercially). No CC0 claim is made.

| Set | Original | Physical span | Use | Paid once |
| --- | --- | ---: | --- | ---: |
| Pilot | [Limestone](sources/limestone.json) | 1 m | Limestone relief study, pending Paris test | 0.5 |
| 27 | [Skin](sources/skin.json) | 85 mm | Pore field and capillary tint | 0.5 |
| 27 | [Hair](sources/hair.json) | 55 mm | Longitudinal fibre contrast and sheen | 0.5 |
| 27 | [Wool](sources/wool.json) | 120 mm | Serge thread relief | 0.5 |

The full-resolution inspection files are estimated albedo, height, tangent-space normal and linear AO/roughness/metalness (ARM). The normal convention is positive Y up the image. Raking light is only a diagnostic. These are derived maps. A single reference cannot measure relief, roughness or subsurface scattering directly.

## How the tile travels with the body

The raw limestone cut had approximately 1.43 and 1.42 times the mean neighbouring RGB step at its X and Y wraps. Cross-fading aligned quadrants also repeated fossil shapes. The current bake blends nine translated, independently centred windows. It conserves high-band variance separately so the join stays sharp. Generated limestone is still excluded from the Paris material until the building and roof study.

For the field scans, broad colour gradients are filtered out, the high-frequency field is area filtered to 256 pixels, and all channels are centred near 0.5. The actor's existing sRGB atlas supplies identity, complexion and dye. One ungamma-corrected RGBA WebP carries hair in R, serge in G, pore height in B and perfusion in A. Alpha stays away from zero. The mip tail approaches neutral instead of changing the skin tone with distance. The shared tile uses 239,370 bytes on disk and 349,524 bytes for a full RGBA8 mip chain.

The shader blends three projections of the undeformed surface, then computes the gradient of the combined height in the deformed frame. The same signal controls pigment modulation, occlusion in pores, fibre scattering and roughness. There is no mirrored tangent seam at the shirt panels or the skull. The hair projections follow the comb instead of the clothing axes. Approximate input densities are 4,655 samples/m on hair, 3,012 on skin and 2,133 on serge before filtering. Over the tile boundary, the mean absolute step divided by the interior step was 0.91–1.13 across all channels and both axes. Motion and lighting still need visual review at the actual game resolution.

### Source requests in priority order

For a repeatable material, append the common instruction below to the material description. Store a new record instead of overwriting an existing input.

> Seamless tileable photorealistic PBR albedo. Flat orthographic texture scan, edge to edge, uniform neutral diffuse cross-polarised light. No perspective, baked shadows, highlights, AO, gradients, objects, writing, logos, text or watermark. Match all four edges without mirroring.

| Study | Description | Check before adoption |
| --- | --- | --- |
| Face and hands | Anonymous adult skin, outdoor weathering, sparse fine hairs, subtle knuckle and tendon creases, 90 mm | Do not emboss veins or scars |
| Equipment | Period field webbing, a 120 mm square of faded khaki cotton with vertical warp, small broken fibres and irregular pale yarn | Align warp on straps |
| Boots | A 150 mm square of dark oiled boot leather, pores, short scuffs, fine flex creases, restrained polish | Flex with ankle |
| Roof | Paris blue-grey rolled zinc, 1 m, vertical rolling marks and scattered oxide clouds, no standing seams | Seams follow the roof mesh |
| Street | Two metres of worn granite setts in staggered horizontal courses with narrow dark mortar joints | Wrap bond across both axes |
| Ground | One metre of mixed olive grass and small clover, straw tips and a few narrow earth gaps | Keep transitions into loam continuous |
| Soil | A square metre of compacted brown loam, clay, damp grains and small stone aggregate | Blend with grass and path |
| Vehicles | A 42 cm square of worn olive enamel over steel with small bare chips and traces of rust | Only exposed metal conducts |
| Crates | Vertical weathered pine grain over 60 cm, subtle pores and fine checks, no plank boundaries | Follow plank cut |

Use isolated reference studies for eyes, head and hand anatomy, leaf silhouettes, fire and smoke. A tiled human face or a repeating flame silhouette would impose the wrong geometry. For foliage request a natural branch of small backlit-free leaves on a neutral matte, no connected background, no hard shadow. For flame use a pure black matte and for soot smoke a white one. Keep the complete silhouette clear of all four borders. Extract and inspect opacity before applying any lighting.
