"""Weathered quay setts and worn coastal bedrock for the two harbour approaches."""

import numpy as np
from PIL import Image

from derive import ROOT, blur, luminance, normal_map, save, source
from desert import jointed_tile
from oxide import ease, half

OUT = ROOT.parents[1] / 'assets/textures/stone'


def coursed(scan):
    """Keep all 16 courses and their stagger. Join through the last mortar line."""
    field = scan.copy()
    for axis, span in [(0, 3), (1, 5)]:
        data = field.swapaxes(axis, 0)
        # Join the two pieces of each split sett with their own grain.
        for i in range(span):
            w = .5 * (1 - ease(0, span, i + .5))
            dx = (data[-1-i] - data[i]) * w
            data[i] += dx
            data[-1-i] -= dx
    return np.roll(field, (319, 467), (0, 1))


def resize(a, n):
    # Periodic margins keep the filter centred at every mip boundary.
    pad = 16
    edge = round(pad * n / len(a))
    return np.stack([np.array(Image.fromarray(np.pad(c, pad, mode='wrap'))
                     .resize((n+edge*2, n+edge*2), Image.Resampling.LANCZOS))[edge:-edge, edge:-edge]
                     for c in a.transpose(2, 0, 1)], axis=2)


def bake(kind, size, metres):
    stone = kind == 'granodiorite'
    scan = source(kind)
    a = resize(jointed_tile(scan) if stone else coursed(scan), size)
    y = luminance(a)
    # Remove low frequency exposure and reduce the contrast in the
    # cracks. Bake crevice occlusion separately from surface colour.
    light = blur(y, size/19)
    high = y - blur(y, 1.5)
    out = a + (.54 * (y.mean() - light))[..., None]
    if stone:
        cavity = ease(4, 32, blur(y, 6) - blur(y, .86))
        grain = blur(y, .55) - light
        h = .000066*grain - .005*blur(cavity, 1.6) + .00006*high
        rough = .79 - .0018*grain + .12*cavity
    else:
        cavity = ease(17, 43, light - blur(y, .94))
        # Convex arrises, shallow hollows at the joints. Wear polishes
        # the proud top of each stone and leaves the fill rough.
        h = -.008*blur(cavity, 1.5) - .006*blur(cavity, 4) + .000052*high
        rough = .74 - .0026*(blur(y, 2)-light) + .15*cavity + .002*high
    ao = 1 - .45*cavity - .13*blur(cavity, 3.2)
    arm = half(np.stack([ao, np.clip(rough, .45, 1), np.zeros_like(h)], axis=2))
    maps = dict(diff=out+17*cavity[..., None], nor=normal_map(h, metres), arm=arm*255)
    for name, image in maps.items():
        path = OUT / f'{kind}_{name}.webp'
        save(path, image, quality=91 if name == 'nor' else 86, method=6)
        print(path.name, path.stat().st_size)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    bake('setts', 768, 2.34)
    bake('granodiorite', 640, 1.8)
