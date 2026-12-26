"""Pack heat-blistered paint for the seven tracked and wheeled wrecks."""
import argparse
from pathlib import Path

import numpy as np

from derive import ROOT, blur, contrast, luminance, normal_map, proof, save, source, tile
from oxide import ease, half


def panels():
    yellow = tile(source('chalk-hull'), 946)
    scale = tile(source('carbon-hull'), 235)
    # Extract enamel using chroma. Discard the directional shading in
    # the bright scan rather than multiplying it into the game lighting.
    flakes = yellow[..., 0] - yellow[..., 2]
    paint = ease(23., 47., flakes)
    steel = luminance(scale)
    grey = contrast(blur(steel, 2), 1.6)
    temper = contrast(scale[..., 0] - scale[..., 2], 2.)
    chalk = contrast(blur(flakes, 4), 1.44)
    micro = steel - blur(steel, 3)
    dust = flakes - blur(flakes, 2)
    edge = np.clip(np.abs(blur(paint, 1) - blur(paint, 5)) * 3., 0., 1.)
    crumb = np.clip(blur(dust, .65) / 16., -.7, 1.)
    pits = np.clip(-blur(micro, .55) / 31., 0., .91)
    # Neutral pigments. Hue of surviving paint comes from the theatre.
    bare = (74. + grey * 56. + .79 * micro)[..., None] * np.array([.95, .991, 1.])
    bare += ((temper - .5) * (.63 + grey))[..., None] * np.array([36., 4., -26.])
    intact = (117. + 54. * chalk + .39 * dust + .36 * micro)[..., None] * np.array([1., .961, .894])
    albedo = bare + (intact - bare) * paint[..., None]
    # Surface relief <= 2 mm, independent of the broad scorch mask.
    height = (.00083 * paint + .00032 * crumb - .00084 * pits + .0004 * edge
              + .000011 * blur(micro, .51))
    metal = (.06 + .79 * grey) * (1. - .97 * paint)
    rough = .75 - metal * .42 + .13 * edge - .003 * dust + .14 * pits
    ao = 1. - pits * .23 - 233. * np.maximum(0., blur(height, 2.1) - height)
    arm = np.clip(np.stack((ao, rough, metal), 2), 0., 1.) * 255.
    return half(albedo), half(height), half(arm)


def bake(out, inspect):
    albedo, height, arm = panels()
    width = .92
    if inspect:
        proof(inspect, albedo, height, arm, width)
    out.mkdir(parents=True, exist_ok=True)
    for key, arr, quality in [('diff', albedo, 88), ('nor', normal_map(height, width), 91),
                              ('arm', half(arm), 94)]:
        path = out / f"scale_{key}.webp"
        save(path, arr, quality=quality, method=6)
        print(path.name, len(arr), path.stat().st_size)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--inspect', type=Path)
    cli.add_argument('--out', type=Path, default=ROOT.parents[1] / 'assets/textures/fleet')
    args = cli.parse_args()
    bake(args.out, args.inspect)
