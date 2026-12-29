"""Two full-width 2.4 x 1.2 m strips. The mould joints, setts and
wet film are cut to the length and mitres of each run at render time."""

from pathlib import Path

import numpy as np
from derive import blur, luminance, normal_map, save, source, tile

OUT = Path(__file__).resolve().parents[2] / "assets" / "textures" / "paris"


def surface(key, bitumen):
    scan = tile(source(key), seed=4301 if bitumen else 1743)
    y = luminance(scan)
    rng = np.random.default_rng(1732 if bitumen else 2029)
    grit = rng.standard_normal(y.shape)
    mineral = y - blur(y, 33)
    fine = y - blur(y, 2.4)
    small = (grit - blur(grit, 1)) * (3 if bitumen else 5)
    cavity = np.clip((-mineral - (24 if bitumen else 16)) / 21, 0.0, 1.0)
    quartz = np.clip((fine - 10) / 34, 0.0, 1.0)
    color = (scan - scan.mean((0, 1))) * [0.63, 0.64, 0.59]
    color += [104, 99, 93] if bitumen else [157, 150, 135]
    color += (0.72 * mineral + small - 17 * cavity + 12 * quartz)[..., None]
    raw = 0.000018 * mineral + 0.000003 * fine + 0.000021 * small
    h = blur(raw + 0.00033 * quartz - 0.0017 * cavity, 0.67)
    normals = normal_map(h, 2.4)
    dull = np.clip(
        0.74 - 0.0026 * fine + 0.16 * cavity - 0.14 * quartz + 0.02 * grit, 0.37, 0.94
    )
    pits = 1 - 0.4 * cavity - np.clip(blur(h, 3) - h, 0.0, 0.001) * 154
    channels = np.stack((pits, dull, np.zeros_like(dull)), -1) * 255
    # Each half of the atlas has its own mip guard at both long edges.
    return [f[246:758] for f in (color, normals, channels)]


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    for key, parts in zip(
        ("diff", "nor", "arm"), zip(surface("pave71", False), surface("tar71", True))
    ):
        a = np.concatenate(parts)
        if key == "arm":
            a = a.reshape(512, 2, 512, 2, 3).mean((1, 3))
        p = OUT / ("walk_" + key + ".webp")
        save(p, a, quality=89 if key == "diff" else 90, method=6)
        print(p.name, p.stat().st_size)
