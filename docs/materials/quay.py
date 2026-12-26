"""Bake M15's granite coping and coursed stone with matching relief and pores."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from derive import ROOT, blur, luminance, normal_map, proof, save, source, tile


def courses():
    # The eighth bed joint is at scan row 1021. Centre it on the wrap.
    # Preserve the staggered vertical joints. Remove the boundary step
    # with a periodic-plus-smooth decomposition, without blending stones.
    rgb = np.roll(source("seine-coursed"), 3, axis=0)
    diff = np.zeros_like(rgb)
    diff[0] = rgb[-1] - rgb[0]
    diff[-1] = -diff[0]
    diff[:, 0] += rgb[:, -1] - rgb[:, 0]
    diff[:, -1] += rgb[:, 0] - rgb[:, -1]
    w = 2 * np.cos(2 * np.pi * np.fft.fftfreq(len(rgb)))
    lap = w[:, None] + w[None, :] - 4
    lap[0, 0] = 1
    axes = (0, 1)
    smooth = np.fft.ifft2(np.fft.fft2(diff, axes=axes) / lap[:, :, None], axes=axes)
    return rgb - smooth.real.astype(np.float32)


def scale(field, n):
    # Filter heights before taking normals at the output resolution.
    if field.ndim == 3:
        return np.stack([scale(c, n) for c in field.transpose(2, 0, 1)], 2)
    return np.asarray(Image.fromarray(field.astype(np.float32)).resize((n, n), Image.Resampling.LANCZOS))


def stone(ashlar):
    t = courses() if ashlar else tile(source("seine-granite"))
    y = luminance(t)
    grain = y - blur(y, 2)
    relief = blur(y, 1) - blur(y, 9)
    # Suppress the warm cast of dry stone near the water. Keep iron
    # stains and mineral flecks. Do not infer height from the whole image.
    albedo = t + (146 if ashlar else 160) - np.mean(t, axis=(0, 1)) + [0, 1, 1]
    pits = np.clip(-blur(grain, .8) / 32, 0, 1)
    joints = np.clip((121 - blur(y, 1.8)) / 48, 0, 1) if ashlar else 0
    height = .00014 * blur(grain, .86) / 10 + .00054 * relief / 24 - .00054 * pits - .005 * joints
    rough = np.clip(.79 - .003 * grain + .1 * pits + .09 * joints, .6, .98)
    ao = np.clip(1 - .23 * joints - 140 * np.maximum(0, blur(height, 2.5) - height), .45, 1)
    density = 768 if ashlar else 512
    return (scale(albedo, density), scale(height, density),
            scale(255 * np.stack([ao, rough, np.zeros_like(y)], 2), density),
            1.6 if ashlar else .95)


def bake(out, inspect):
    out.mkdir(parents=True, exist_ok=True)
    for name in ("granite", "ashlar"):
        diffuse, height, arm, width = stone(name == "ashlar")
        if inspect:
            proof(inspect / name, diffuse, height, arm, width)
        for channel, data, quality in [
            ("diff", diffuse, 84),
            ("nor", normal_map(height, width), 89),
            ("arm", scale(arm, len(diffuse) // 2), 87),
        ]:
            dest = out / f"{name}_{channel}.webp"
            save(dest, data, method=6, quality=quality)
            decoded = np.asarray(Image.open(dest))
            print(dest.name, len(decoded), dest.stat().st_size,
                  "mean absolute error %.2f" % np.mean(np.abs(decoded - data)))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--inspect", type=Path)
    cli.add_argument("--out", type=Path, default=ROOT.parents[1] / "assets/textures/quay")
    args = cli.parse_args()
    bake(args.out, args.inspect)
