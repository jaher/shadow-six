"""Galvanized steel worn through to mottled oxide on wire-fence hardware."""
import numpy as np

from data_map import save_data
from derive import ROOT, blur, contrast, luminance, normal_map, save, source, tile

OUT = ROOT.parents[1] / 'assets/textures/field'


def scan(name, seed):
    # Preserve the original rolled grain on the 30 cm stock. Filter before
    # sampling every fourth pixel to avoid aliasing fine abrasive scratches.
    t = tile(source(name), seed)
    return t.reshape(256, 4, 256, 4, 3).mean(axis=(1, 3))


def iron():
    steel, rust = scan('steel', 419), scan('rust', 188)
    y, r = luminance(steel), luminance(rust)
    # Oxidation along pitted strips and craters. Where the surface has
    # flaked, lower the metal response and leave a porous dry crust.
    mask = contrast(blur(r, 4) - .63 * blur(y, 2) + .24 * (r - y), .55)
    patch = np.clip((mask - .27) * 1.41, 0, 1)
    pits = np.clip((blur(r, 4) - r - 2) / 13, 0, 1)
    grain = y - blur(y, 4)
    a = steel + .55 * grain[..., None]
    b = rust + .22 * (r - blur(r, 3))[..., None]
    base = a + (b - a) * patch[..., None]
    h = .000012 * grain + patch * (.00024 - .00047 * pits)
    ao = 1 - .19 * patch * pits - 210 * np.maximum(0, blur(h, 1.3) - h)
    rough = np.clip(.49 + .37 * patch - .007 * grain, .35, .96)
    metal = .88 * (1 - patch)
    return base, normal_map(h, .30), 255 * np.stack([ao, rough, metal], axis=-1)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    albedo, normals, arm = iron()
    save(OUT / 'picket_diff.webp', albedo, quality=89, method=6)
    save_data(OUT / 'picket_nor.webp', normals, normal=True, bits=6)
    save_data(OUT / 'picket_arm.webp', arm, bits=5)
