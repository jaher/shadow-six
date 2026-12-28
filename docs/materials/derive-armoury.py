"""Paired gunstock and steel scan for weapons. All four channels are linear data."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import numpy as np
from PIL import Image
from derive import source, tile, blur, contrast, luminance, proof, ATLAS


def field(name):
    # Keep the natural colour of the weapon in the game. Remove only the
    # low-frequency exposure bias and centre at zero. The overlap windows
    # in tile() vanish on each original edge, including the derivative.
    flat = tile(source(name))
    value = luminance(flat)
    high = value - blur(value, 95.)
    return flat, high


def bake(destination, previews):
    walnut, w = field('walnut52')
    steel, s = field('bluing52')
    wood = contrast(blur(w, 1.5), 2.44) - .5
    pores = contrast(blur(w, .86) - blur(w, 5), 2.72) - .5
    blue = contrast(blur(s, 2.2), 2.68) - .5
    # Bright thin cuts in the oxide expose reflective silvery metal. Take
    # a local maximum so a hairline scratch can survive undersampling.
    cut = np.maximum(0., blur(s, .7) - blur(s, 4.3))
    cut = np.clip((cut - 3.) / 47., 0., 1.)
    pack = []
    for i, (a, levels) in enumerate(zip([wood, pores, blue, cut], [64, 32, 32, 32])):
        tiles = a.reshape(256, 4, 256, 4)
        small = tiles.mean((1, 3)) + .5
        if i == 3:
            # Store pristine bluing at opaque, cuts in the top quarter.
            # Avoid losing RGB precision in premultiplied decoders.
            small = 1.-.25*tiles.max((1, 3))
            levels = 125
        pack.append(np.rint(small*(levels-1)) / (levels-1))
    rgba = np.rint(255*np.stack(pack, axis=-1)).astype('uint8')
    Image.fromarray(rgba).save(destination, lossless=True, method=6)
    with Image.open(destination) as saved:
        if not np.array_equal(np.asarray(saved), rgba):
            raise ValueError('Weapon data changed on encode')
    print(destination.name, destination.stat().st_size, sha256(destination.read_bytes()).hexdigest())
    if previews:
        ao = 1. - .27*np.maximum(-pores, 0.)
        arm = np.stack([ao, .39-.17*wood-.14*pores, np.zeros_like(wood)], axis=-1)
        proof(previews/'walnut', walnut, .000052*wood+.000098*pores, arm*255, .24)
        arm = np.stack([1.-.11*cut, .415+.21*blue-.145*cut, .79+.18*cut], axis=-1)
        proof(previews/'bluing', steel, .000019*blue-.000056*cut, arm*255, .08)


if __name__ == '__main__':
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('--inspect', type=Path)
    cli.add_argument('--out', type=Path, default=ATLAS.with_name('armoury.webp'))
    args = cli.parse_args()
    bake(args.out, args.inspect)
