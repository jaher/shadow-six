"""Recover relief, metal and roughness masks for a fire-damaged steel shell."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from derive import ROOT, blur, luminance, normal_map, proof, save, source, tile


def ease(a, b, x):
    t = np.clip((x - a) / (b - a), 0., 1.)
    return t * t * (3 - 2 * t)


def mix(a, b, weight):
    return a + (b - a) * weight[..., None]


def half(field):
    if field.ndim == 3:
        return np.stack([half(c) for c in field.transpose(2, 0, 1)], 2)
    a = field.astype(np.float32)
    # Periodic filter across both seams. Align the sampling centres of
    # the full and half-resolution maps with the same texel footprints.
    return np.asarray(Image.fromarray(np.pad(a, 8, mode="wrap")).resize(
        (len(a) // 2 + 8,) * 2, Image.Resampling.LANCZOS))[4:-4, 4:-4]


def panel():
    flake = tile(source('blister'))
    soot = tile(source('soot'), 119)
    iron = tile(source('steel'), 41)
    oxide = tile(source('rust'), 353)
    paint = tile(source('paint'), 912)
    y, ash, ferrous, red = map(luminance, (flake, soot, iron, oxide))
    # Flaking paint has ochre edges. Cooler exposed patches are steel.
    # Preserve the same islands in diffuse, relief and specular response.
    cool = flake[..., 2] - flake[..., 0]
    bare = ease(-17, 5, blur(cool, .8) + .29 * (y - 72))
    warm = ease(14, 32, -cool + .4 * (red - 59) + .19 * (y - 75))
    carbon = (1 - ease(26, 65, y * .72 + ash * .28)) * .83
    metal = bare * (1 - carbon) * (1 - warm)
    pits = ease(6, 38, blur(y, 3.5) - y)
    # Keep broad colour shifts out of the height estimate. The oxide is
    # coarser than the exposed sheet and the lifted paint has a raised lip.
    micro = (y - blur(y, 1.8)) * .65 + (ferrous - blur(ferrous, 4)) * .35
    cracks = blur(bare, 2) - bare
    height = (.00041 * (1 - bare) + .00052 * cracks - .00029 * pits
              + .00001 * micro + .000007 * (red - blur(red, 4)) * warm)
    diffuse = (.82 * flake + .18 * paint + [19, 23, 26])
    diffuse = mix(diffuse, iron * 1.27 + [5, 7, 12] + micro[..., None] * 1.3, bare)
    diffuse = mix(diffuse, oxide * 1.47 + [7, 6, 3] + micro[..., None], warm)
    diffuse = mix(diffuse, soot * .72 + 12, carbon)
    ao = np.clip(1 - .22 * pits - 185 * np.maximum(0, blur(height, 1.3) - height), .52, 1)
    rough = np.clip(.77 + .18 * carbon + .08 * warm - .41 * metal - .004 * micro, .23, .99)
    orm = np.stack((ao, rough, .89 * metal), 2)
    return half(diffuse), half(height), half(255 * orm)


def bake(out, inspect):
    diffuse, height, arm = panel()
    width = .63
    if inspect:
        proof(inspect, diffuse, height, arm, width)
    out.mkdir(exist_ok=True, parents=True)
    for key, data, quality in [('diff', diffuse, 88), ('nor', normal_map(height, width), 90),
                               ('arm', half(arm), 92)]:
        path = out / f"oxide_{key}.webp"
        save(path, data, quality=quality, method=6)
        error = np.abs(np.asarray(Image.open(path)) - data)
        print(path.name, len(data), path.stat().st_size, 'bytes, MAE %.2f' % error.mean())


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--inspect', type=Path)
    cli.add_argument('--out', type=Path, default=ROOT.parents[1] / 'assets/textures/fleet')
    args = cli.parse_args()
    bake(args.out, args.inspect)
