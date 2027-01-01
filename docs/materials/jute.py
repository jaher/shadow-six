"""Derive the 22 cm jute tile. Run with Python, NumPy, Pillow and SciPy."""
from pathlib import Path

import numpy as np

from data_map import save_data
from derive import blur, normal_map, save, source, tile


def bake():
    out = Path(__file__).resolve().parents[2] / 'assets/textures/field'
    # About 110 yarns in a 640 px square. Downsample after closing the
    # seams so both sides of each join feed the reconstruction filter.
    from scipy.ndimage import zoom
    patch = source('field-jute')[192:832, 192:832]
    a = zoom(tile(patch), (.8, .8, 1), order=1, mode='grid-wrap', grid_mode=True)
    luma = a.mean(axis=2)
    fibres = luma - blur(luma, 2.4)
    thread = np.clip(fibres / fibres.std(), -2.3, 2.3)
    colour = blur(a, 1.9)
    # Keep the pigment of strays and individual fibres. The high band
    # also drives the relief, so do not bake deep interstice shadows.
    base = np.array([167, 146, 117]) + colour - colour.mean(axis=(0, 1))
    save(out / 'jute_diff.webp', base + thread[..., None] * 19, quality=88, method=6)
    pit = np.maximum(0, -blur(thread, .47))
    height = .000152 * blur(thread, .54) + .000003 * (blur(luma, 2) - blur(luma, 8))
    save_data(out / 'jute_nor.webp', normal_map(height, .22), normal=True, bits=5)
    arm = np.stack([253 - pit * 47, 225 + pit * 15 - thread * 10, np.zeros_like(luma)], axis=2)
    save_data(out / 'jute_arm.webp', arm, bits=4)


if __name__ == '__main__':
    bake()
