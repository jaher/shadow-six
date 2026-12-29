"""Dress a 5 x 2.5 m panel of cut Paris stone. The source is the same
Higgsfield limestone grain used by derive.py. No lighting in the colour map.
"""
from pathlib import Path
import numpy as np
from derive import blur, limestone, normal_map, save, source

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'textures' / 'paris'


def masonry():
    grain, height, response = limestone(source('limestone'))
    # Actual window block UVs run down the wall. A bed joint is only about one
    # output texel wide, so work at double resolution before filtering.
    n = 1024
    y, x = np.indices((n, 2*n), dtype=np.float32) + .5
    rng = np.random.default_rng(19440825)
    salt = rng.standard_normal(x.shape, dtype=np.float32)
    grit = blur(salt, .84)
    chips = np.maximum(0, -grit - .39)
    width = np.zeros_like(x)
    tint = np.zeros_like(x)
    joint = np.zeros_like(x)
    # Random starts and spans. The final block of every course wraps to
    # the first without a vertical expansion joint along the panel edge.
    start = 0
    for i, size in enumerate((139, 152, 146, 162, 144, 141, 140)):
        strip = slice(start, start + size)
        s = (x[strip] + rng.integers(0, n)) % (2*n)
        hy = y[strip] - start
        edges = np.cumsum(rng.uniform(.67, 1.23, 5 + i % 3))
        edges *= 2*n / edges[-1]
        left = 0
        for right in edges:
            here = (s >= left) & (s < right)
            horizontal = np.minimum(hy, size - hy)
            vertical = np.minimum(s - left, right - s)
            d = np.minimum(horizontal, vertical + .44)
            width[strip][here] = d[here]
            tint[strip][here] = rng.uniform(-8., 6.)
            joint[strip][here] = rng.uniform(.86, 1.09)
            left = right
        start += size
    assert start == n and joint.min() > 0
    d = np.maximum(0, width - .22 * salt - 3 * chips)
    grout = np.exp(-.5 * (d / 1.13)**2)
    bevel = np.exp(-.5 * (d / 2.32)**2)
    worn = np.exp(-.5 * (d / 7.3)**2) * chips
    # Crossfade the grain at the two half-sheet joins. Do not blur the joints.
    def scan(a):
        mask = np.clip((x - n)/58 + .5, 0., 1.) * np.clip((2*n - x)/56, 0., 1.)
        if a.ndim == 3:
            mask = mask[..., None]
        return mineral0(a) * (1-mask) + np.roll(mineral0(a), 367, axis=0) * mask
    def mineral0(a):
        return np.concatenate((a, a), axis=1)

    colour = (scan(grain) - [234, 223, 205]) * 1.24 + [209, 200, 182]
    colour += (tint - grout * joint * 39 - 12 * worn + salt * 2)[..., None]
    z = scan(height) * 1.2 - (.0036 * grout + .0024 * bevel + .0023 * worn) * joint
    arm = scan(response)
    arm[..., 0] *= 1 - .52 * grout - .19 * bevel - .33 * worn
    arm[..., 1] += 22 * bevel + 18 * worn - tint
    z = blur(z, .92)
    # flipY false. V grows down the image, so G is the negative row derivative.
    du, dv = [(np.roll(z, 1, ax)-np.roll(z, -1, ax)) * (n / 5) for ax in (1, 0)]
    normal = np.stack((du, dv, np.ones_like(z)), -1)
    normal = 127.5 * (1 + normal / np.linalg.norm(normal, axis=-1, keepdims=True))
    return colour, normal, arm


def trim():
    # The projecting heads and sills have no bed joints. Keep the original
    # pores in every channel at a different, smaller stoneworking scale.
    grain, depth, arm = limestone(source('limestone'))
    colour = (grain - [234, 223, 205]) * 1.65 + [207, 196, 175]
    normal = normal_map(blur(depth, 1.12), .86)
    normal[..., 1] = 255 - normal[..., 1]
    return colour, normal, arm


def write(surface, layers, filters):
    for name, rgb, steps in zip(('diff', 'nor', 'arm'), layers, filters):
        for _ in range(steps):
            h, w, _ = rgb.shape
            rgb = rgb.reshape(h//2, 2, w//2, 2, 3).mean((1, 3))
        path = OUT / (surface + '_' + name + '.webp')
        save(path, rgb, quality=91, method=6)
        print(path.name, path.stat().st_size)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    write('stone', masonry(), (1, 1, 2))
    write('trim', trim(), (2, 2, 3))
