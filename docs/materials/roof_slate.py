"""Coursed Angers slate. Derive a 2.2 m tile from the uncut stone study."""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from derive import source, blur, save, tile, luminance

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'textures' / 'paris'


def roof():
    # A full-width source plate is enough for two 18 cm slates, cut at a
    # different position and orientation each time. Filter before sampling.
    src = blur(tile(source("angers-slate")), 1.42)
    n, rows, columns = 1024, 16, 12
    rng = np.random.default_rng(18701123)
    y, x = np.indices((n, n), dtype=np.float32) + .5
    grain = rng.standard_normal((n, n), dtype=np.float32)
    flake = blur(grain, .9)
    y = y + .83 * flake + 4 * blur(grain, 4)
    x = x + .22 * flake
    # Small deviations at the lower cleft edge. The top of the next slate
    # meets it exactly. Cumulative row offsets would break the tiling.
    rh, cw = n / rows, n / columns
    def lay(field, row):
        cx = x / cw + (row % 2) * .5
        return field[row % rows, np.floor(cx).astype(int) % columns]
    r = np.floor(y / rh).astype(int)
    breaks = rng.uniform(-.9, .9, (rows, columns))
    indent = np.maximum(0, -flake - .25) * 2.7
    start = r * rh + lay(breaks, r-1) - indent
    end = (r+1) * rh + lay(breaks, r) - indent
    r = r + (y >= end) - (y < start)
    u = x / cw + (r % 2) * .5
    v = y - r*rh
    top = v - lay(breaks, r-1) + indent
    lip = rh - v + lay(breaks, r) - indent
    side = (.5 - np.abs((u % 1) - .5)) * cw

    def stone():
        return lay(rng.uniform(-1, 1, (rows, columns)), r)
    # Overlapped shingles all run down the pitch. Rotate the individual
    # fragments of rock, never the course or the wear at the lower lip.
    angle = stone() * 1.3
    dx, dy = ((u % 1) - .5) * cw, v - rh * .5
    a = (512 + stone()*220 + 5.5*(dx*np.cos(angle) + dy*np.sin(angle))).astype(int)
    b = (512 + stone()*220 + 5.5*(dy*np.cos(angle) - dx*np.sin(angle))).astype(int)
    fleck = src[a % n, b % n]
    y0 = luminance(fleck)
    tone = (y0 - y0.mean()) * 1.4
    mica = (tone - blur(tone, 1)) / 18
    split = np.exp(-.5*(side/.83)**2)
    lap = np.exp(-.5*(top/1.66)**2)
    nick = np.exp(-.5*(lip/1.3)**2)
    dribble = np.maximum(0, gaussian_filter(grain, (11, 1), mode="wrap") * 4)
    dust = dribble * (1 - lip / rh) * 13
    colour = np.stack([70 + 2*stone(), 76 + stone(), 85 + 4*stone()], -1)
    colour += (tone + 8*stone() + 1.7*grain - 19*split + 4*nick + dust)[..., None]
    # A long planar break, then a short drop at the lower edge. Slope
    # signs are for V downwards with flipY false on these GLBs.
    h = .004 * v / rh + .00032 * mica + .00075 * tone / 18 - .00125 * split - .0006 * nick
    slope = blur(h, .75)
    du, dv = [(np.roll(slope, 1, d) - np.roll(slope, -1, d)) * n/4.4 for d in (1,0)]
    normal = np.stack([du, dv, np.ones_like(du)], -1)
    normal = 127.5 * (1 + normal / np.linalg.norm(normal, axis=-1, keepdims=True))
    ao = (1 - .56 * lap - .11 * np.exp(-.5*(top/6)**2)) * (1 - .55 * split)
    rough = .64 + .063 * stone() + .10 * mica + .04*dribble + .15 * lap + .14*split
    arm = 255 * np.stack([ao, rough, np.zeros_like(h)], -1)
    return colour, normal, arm.reshape(n//2, 2, n//2, 2, 3).mean((1,3))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, pixels in zip(('diff', 'nor', 'arm'), roof()):
        path = OUT / ('slate_' + kind + '.webp')
        save(path, pixels, quality=91, method=6)
        print(path.name, path.stat().st_size)
