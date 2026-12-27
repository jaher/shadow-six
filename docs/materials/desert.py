"""Bake the North African hardpan and cross-bedded sandstone in metres."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from derive import ROOT, blur, luminance, normal_map, proof, save, source, tile
from oxide import ease, half, mix


def overlap(image, width=136):
    """Wrap on a low-error cut through the two margins, leaving intact rocks alone."""
    a, b = image[:, -width:], image[:, :width]
    delta = luminance(a) - luminance(b)
    errors = np.abs(delta) + .6 * np.abs(np.gradient(delta, axis=1))
    errors[:, :8] = errors[:, -8:] = np.inf
    # Tie the ends together. The second cut must be periodic along the
    # join made by the first, including where the two cross.
    at = width // 2
    cost = np.full(width, np.inf)
    cost[at] = 0
    parent = []
    for line in errors:
        adjacent = np.stack((np.roll(cost, 1), cost, np.roll(cost, -1)))
        parent.append(np.argmin(adjacent, axis=0) - 1)
        cost = line + adjacent.min(axis=0)
    path = []
    for link in reversed(parent):
        path.append(at)
        at += link[at]
    dx = np.arange(width) - np.array(path[::-1])[:, None]
    join = mix(a, b, ease(-5, 5, dx))
    return np.concatenate([join, image[:, width:-width]], axis=1)


def jointed_tile(scan):
    """Keep long continuous cuts and stone outlines at full contrast."""
    p = overlap(overlap(scan).transpose(1, 0, 2)).transpose(1, 0, 2)
    # Place the texture border through natural, uninterrupted material.
    p = np.roll(p, (317, 279), axis=(0, 1))
    return np.stack([np.array(Image.fromarray(np.tile(ch, (3, 3)).astype('f'))
                     .resize((3072, 3072), Image.Resampling.BICUBIC))[1024:2048, 1024:2048]
                     for ch in p.transpose(2, 0, 1)], axis=2)


def sweep(seed, across, along):
    """A periodic wind scour mask. Frequencies are integer multiples of the tile."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:1024, 0:1024].astype(np.float32) * np.float32(2*np.pi / 1024)
    v = np.zeros_like(x)
    for i in range(14):
        k = .5 + i * .15
        a, b = np.rint(rng.standard_normal(2) * [across*k, along*k])
        v += np.sin(float(a)*x + float(b)*y + rng.random()*6.28) / k
    return (v - v.mean()) / v.std()


def hardpan():
    """The sand matrix, rounded gravel, bare shale and compacted clay."""
    dust, pebbles, clay = (tile(source(s), i) for i, s in
                           [(125, 'erg'), (31, 'lag'), (813, 'yard')])
    quartz, rock, base = map(luminance, (dust, pebbles, clay))
    # Let harder inclusions project above the compacted floor. Keep the
    # fine surface grain even where the wind has removed the loose sand.
    grain = quartz - blur(quartz, 2)
    chalk = base - blur(base, 10)
    fines = rock - blur(rock, 1.7)
    ridge = sweep(115, 2.3, 3.5)
    fringe = sweep(129, 14, 19)
    sand = ease(-1, 1.15, ridge + .2 * fringe + .013 * chalk)
    inclusion = ease(10, 37, np.abs(blur(rock, 1.4) - 145))
    lag = ease(-1.32, 1.15, -.5*ridge + .56*fringe + .93*inclusion)
    silt = .52*clay + .48*dust + [3, -1, -5]
    silt = mix(clay + [7, 1, -8], silt, sand)
    silt += (.25*grain + .64*chalk + 4.2*ridge)[..., None]
    # Compact the gravel clusters into pockets. Height comes from the
    # edges of the stones rather than treating black minerals as holes.
    d = blur(inclusion, 2.7)
    grit = (pebbles - [147, 115, 90]) * 1.03 + [184, 147, 109]
    shale = jointed_tile(source('wadi'))
    chip = luminance(shale)
    outcrop = ease(-.75, .9, -.55*ridge - .3*fringe + .65*sweep(132, 6, 4))
    albedo = mix(silt, grit, lag * (.45 + .52 * inclusion)) - [16, 15, 13]
    albedo = mix(albedo, shale + [20, 15, 9], .84 * outcrop)
    # Remove the repeated veil of light and dark silt at wavelengths
    # above about 30 cm. The map supplies that pattern in world space,
    # including on Low where the tile has a single sample per pixel.
    tone = blur(luminance(albedo), 17)
    albedo -= (.92*(tone-tone.mean())+12)[..., None]
    relief = (.013*d + .000044*fines + .000067*(rock-blur(rock, 5))) * lag
    height = (relief + .000038*grain + .000046*chalk + .003*ridge
              + .0014*fringe + .0028*sand)
    height += outcrop * (.00019 * (chip - blur(chip, 6)) + .000052 * (chip - 124))
    cavities = np.maximum(0, blur(height, 4) - height)
    ao = np.clip(.99 - 39*cavities + .0015*np.minimum(chalk, 0), .63, 1)
    rough = .88 + .055*sand - .21*lag*d - .0012*grain - .14*outcrop
    return albedo, height, np.stack((ao, rough, np.zeros_like(ao)), 2)*255, 3.


def beds():
    """The same cut on the road and exposed scarps. Keep the courses horizontal."""
    # Fractures carry the large relief. The previous uninterrupted bands
    # survive only in the matrix between joints.
    stone = jointed_tile(source('joint'))
    matrix = tile(source('ledge'), 619)
    grain = luminance(matrix)
    y = luminance(stone)
    dip = sweep(697, 1, 10)
    weather = sweep(313, 5, 3)
    pores = y - blur(y, 1.3)
    fault = blur(y, 5) - blur(y, .58)
    parting = ease(6, 45, fault) * .58 + .42 * ease(101, 47, y)
    hollow = blur(parting, 1.45)
    height = (.000053*pores - .00017*fault + .006*dip + .011*weather
              + .00095*(blur(y, 4)-blur(y, 28)) - .027*hollow
              + .000093*(grain - blur(grain, 3)))
    # Flatten broad light and transfer occlusion to red in the ARM map.
    albedo = (stone-[152, 122, 95])*.84 + [144, 117, 87]
    albedo += (3*dip + 6*weather + 24*hollow - .45*(blur(y, 32)-125)
               + .36*(grain - 166))[..., None]
    rough = .81 + .12*parting + .045*weather - .001*pores
    ao = np.clip(1 - .36*parting - 14*np.maximum(0, blur(height, 3.)-height), .35, 1)
    return albedo, height, np.stack((ao, rough, np.zeros_like(ao)), 2)*255, 4.


def bake(out, inspect):
    out.mkdir(exist_ok=True, parents=True)
    for name, sample in [('pan', hardpan), ('beds', beds)]:
        albedo, height, arm, metres = sample()
        if inspect:
            proof(inspect / name, albedo, height, arm, metres)
        for label, rgb, q in [('diff', albedo, 81), ('nor', normal_map(half(height), metres), 91),
                              ('arm', half(half(arm)), 92)]:
            path = out / f'{name}_{label}.webp'
            # The chroma predictor in lossy WebP can open seams in the
            # independent channels, especially at a smooth bedding plane.
            save(path, rgb, quality=q, method=6, lossless=label == 'arm')
            with Image.open(path) as im:
                field = np.array(im).astype(np.float32)
            seam = np.concatenate([field[0]-field[-1], field[:, 0]-field[:, -1]])
            ordinary = np.mean([np.abs(np.diff(field, axis=i)).mean() for i in (0, 1)])
            print(path.name, path.stat().st_size, 'bytes, boundary/field %.2f' %
                  (np.abs(seam).mean()/max(.001, ordinary)))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--inspect', type=Path)
    cli.add_argument('--out', type=Path, default=ROOT.parents[1] / 'assets/textures/desert')
    args = cli.parse_args()
    bake(args.out, args.inspect)
