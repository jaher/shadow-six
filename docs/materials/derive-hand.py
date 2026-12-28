"""Pack a 46 mm field of dry adult hand skin for the two hand shaders."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import numpy as np
from PIL import Image
from derive import source, tile, blur, contrast, luminance, proof, ATLAS


def bake(destination, previews):
    # Suppress the macro light gradient before extracting folded skin, dry
    # plates and fine pores. Never transfer a reference subject's complexion.
    scan = tile(source('knuckle'))
    y = luminance(scan)
    flat = scan * (y.mean() / np.maximum(1., blur(y, 65)))[:, :, None]
    value = luminance(flat)
    fine = blur(value, 1.1) - blur(value, 6)
    crease = blur(value, 4) - blur(value, 27)
    tone = blur(flat[:, :, 0] - flat[:, :, 1], 8)
    flush = contrast(tone - blur(tone, 120)) - .5
    structure = contrast(fine + .85*crease) - .5
    furrow = contrast(blur(crease, 2)) - .5
    maps = [structure, furrow, flush]
    # Signed offsets from the wearer's own material. Low precision is
    # sufficient for chroma and folds, filtered at 180 microns per texel.
    channels = []
    for signal, levels in zip(maps, [64, 32, 16]):
        field = signal.reshape(256, 4, 256, 4).mean((1, 3))
        channels.append(np.clip(np.rint((field+.5)*(levels-1)), 0, levels-1)/(levels-1))
    rgb = np.rint(255*np.stack(channels, axis=-1)).astype('uint8')
    Image.fromarray(rgb).save(destination, lossless=True, method=6)
    with Image.open(destination) as saved:
        if not np.array_equal(np.asarray(saved), rgb):
            raise ValueError("Skin channels changed on encode")
    print(destination.name, destination.stat().st_size, sha256(destination.read_bytes()).hexdigest())
    if previews:
        height = .000047*structure + .000065*furrow
        rough = .55 - .085*structure + .07*furrow
        occlusion = 1. - .24*np.maximum(-furrow, 0.)
        arm = np.stack([occlusion, rough, np.zeros_like(y)], axis=-1)
        proof(previews, flat, height, arm * 255, .046)


if __name__ == '__main__':
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('--inspect', type=Path)
    cli.add_argument('--out', type=Path, default=ATLAS.with_name('knuckle.webp'))
    args = cli.parse_args()
    bake(args.out, args.inspect)
