"""Pack the two Higgsfield studies into the existing 512² water data map."""
import argparse
from hashlib import sha256
from pathlib import Path

import numpy as np
from PIL import Image

from cuttings import resize
from derive import ROOT, blur, contrast, luminance, normal_map, save, source, tile


def water():
    base = ROOT / "foam-base.png"
    if sha256(base.read_bytes()).hexdigest() != "9e4b20504c5a99e370c7391ecc9689b8bb66d4aadfce851897e3f1368c2f1994":
        raise ValueError("Unknown foam input")
    rgb = np.array(Image.open(base))
    # Preserve the coverage function used by every wake. Let clusters of
    # small bubbles break the cell walls while retaining the broad openings.
    bubbles = luminance(resize(tile(source("river-foam")), 512))
    lace = rgb[..., 0].astype(np.float32)
    relief = bubbles - .55 * blur(bubbles, 2) - .45 * blur(bubbles, 12)
    order = np.argsort((lace + 2.5 * relief).ravel(), kind="stable")
    rgb[:, :, 0].flat[order] = np.sort(lace.ravel())
    # The B field's edge jump was >2x a typical step in both directions.
    # Seat the two boundary samples on a continuous three-step ramp.
    blue = rgb[..., 2].astype(np.float32)
    for axis in (0, 1):
        rows = blue.swapaxes(0, axis)
        rows[-1] = (2 * rows[-2] + rows[1]) / 3
        rows[0] = (rows[-2] + 2 * rows[1]) / 3
    rgb[..., 2] = np.rint(blue)

    # Clear blue ice has lower relief and smoother highlights. Reserve the
    # top half of alpha so a premultiplied browser decoder loses at most
    # one code value in R/G/B. A is data, never drawn as transparency.
    scan = luminance(resize(tile(source("river-ice")), 512))
    ridge = contrast(scan - .65 * blur(scan, 15) - .35 * scan.mean(), 1.9)
    packed = np.dstack((rgb, 128 + np.rint(127 * ridge))).astype(np.uint8)
    return packed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT.parents[1] / "assets/water/foam2.png")
    parser.add_argument("--inspect", type=Path)
    args = parser.parse_args()
    rgba = water()
    save(args.out, rgba, optimize=True)
    print(args.out, args.out.stat().st_size, sha256(args.out.read_bytes()).hexdigest())
    if args.inspect:
        args.inspect.mkdir(parents=True, exist_ok=True)
        frost = (rgba[..., 3].astype(np.float32) - 128) / 127
        save(args.inspect / "foam.png", rgba[..., 0])
        save(args.inspect / "ice.png", 255 * frost)
        save(args.inspect / "ice-normal.png", normal_map(frost * .003, 2.1))
