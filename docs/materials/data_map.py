"""Store independent, linear texture channels without WebP's YUV subsampling."""

import numpy as np

from derive import save


def save_data(path, rgb, *, normal=False, bits=5):
    """Write linear data in the 0..255 range, preserving channel layout.

    Use an odd number of levels for signed vectors so a level slope remains
    neutral. RGB lossless coding packs repeats with no spatial filtering.
    """
    steps = (1 << bits) - (2 if normal else 1)
    values = np.rint(np.clip(rgb, 0., 255.) * (steps / 255.)) * (255. / steps)
    save(path, values, lossless=True, method=6)
