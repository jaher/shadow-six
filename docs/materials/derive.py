"""Build tileable PBR data from licensed, flat material scans, offline only."""
import argparse
import json
from pathlib import Path
from hashlib import sha256
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

def save(p, rgb, **kw):
    data = np.clip(np.rint(rgb), 0, 255).astype(np.uint8)
    Image.fromarray(data).save(p, **kw)

def blur(a, sigma):
    return gaussian_filter(a, (sigma, sigma) + (0,) * (a.ndim - 2), mode="wrap")

def tile(a, seed=1944):
    """Overlap phase-shifted scans in smooth windows. Never reflect the grain.

    Every window vanishes with its derivative at its source's cut. Tight
    windows on the high band preserve the grain. Keep the variance of that
    band constant across joins instead of leaving a soft cross in the tile.
    """
    n, m = a.shape[:2]
    rng = np.random.default_rng(seed)
    def window(length, centre, power):
        u = (np.arange(length) + .5) / length
        f = u ** centre * (1 - u) ** (1 - centre)
        return (f / np.max(f)) ** power

    def band(data, power, rms):
        total = np.zeros_like(data)
        weights = np.zeros((n, m), dtype=np.float32)
        for i in range(3):
            for j in range(3):
                cy, cx = rng.uniform(.21, .79, 2)
                w = np.outer(window(n, cy, power), window(m, cx, power)).astype(np.float32)
                offset = (round((i / 3 - cy + rng.uniform(-.05, .05)) * n),
                          round((j / 3 - cx + rng.uniform(-.05, .05)) * m))
                total += np.roll(data * w[:, :, None], offset, (0, 1))
                weights += np.roll(w * w if rms else w, offset, (0, 1))
        if rms:
            weights = np.sqrt(weights)
        return total / weights[:, :, None]
    low = blur(a, 5)
    return band(low, 14, False) + band(a - low, 38, True)

def normal_map(height_m, width_m):
    """Three.js top-left scan, flipY true. Green points up the texture."""
    du = (np.roll(height_m, 1, 1) - np.roll(height_m, -1, 1)) * height_m.shape[1] / (2 * width_m)
    dv = (np.roll(height_m, -1, 0) - np.roll(height_m, 1, 0)) * height_m.shape[1] / (2 * width_m)
    v = np.stack([du, dv, np.ones_like(du)], axis=-1)
    return 127.5 * (1 + v / np.linalg.norm(v, axis=-1, keepdims=True))

def limestone(a):
    """Estimate micro-relief from fossil pores without embossing every pigment change."""
    t = tile(a)
    y = t @ np.array([.2126, .7152, .0722], dtype=np.float32)
    local = y - blur(y, 4)
    pits = np.clip((-blur(local, .65) - 4) / 24, 0, 1)
    mineral = (blur(y, 1) - blur(y, 9)) / 20
    height = -.00125 * pits + .00028 * mineral + .000023 * blur(local, .48)
    ao = np.clip(1 - np.maximum(0, blur(height, 2) - height) * 180, .65, 1)
    rough = np.clip(.78 + .12 * pits - .08 * mineral - .004 * local, .62, .98)
    arm = 255 * np.stack([ao, rough, np.zeros_like(y)], axis=-1)
    return t, height, arm


ROOT = Path(__file__).resolve().parent
ATLAS = ROOT.parents[1] / "assets/characters/tex/field-grain.webp"

def source(name, size=1024):
    path = ROOT / "sources" / name
    record = json.loads(path.with_suffix(".json").read_text())
    png = path.with_suffix(".png")
    if sha256(png.read_bytes()).hexdigest() != record["sha256"]:
        raise ValueError(f"Source digest changed for {name}")
    with Image.open(png) as image:
        if image.size != (size, size):
            raise ValueError(f"Unexpected scan dimensions for {name}")
        return np.array(image.convert("RGB"), dtype=np.float32)

def luminance(a):
    return a @ np.array([.2126, .7152, .0722], dtype=np.float32)

def contrast(values, k=2.6):
    """Map robust local variation to [0,1] with soft shoulders."""
    v = values - values.mean()
    return .5 + .5 * np.tanh(v / max(1.e-6, k * v.std()))

def wearer(name):
    scan = tile(source(name))
    y = luminance(scan)
    # Suppress broad lighting gradients. Do not emboss pigmentation or
    # recolour faces with the scan's complexion. The rig supplies its own.
    drift = blur(y, 22)
    flat = scan * (y.mean() / np.maximum(1., drift))[:, :, None]
    band = luminance(flat)
    if name == "skin":
        pores = contrast(blur(band, .85) - blur(band, 5))
        # Chroma survives the lighting correction. Ignore tiny highlights.
        red = blur(flat[:, :, 0] - flat[:, :, 1], 3)
        blood = contrast(red - blur(red, 39))
        rough = .58 - .20 * (pores - .5) - .12 * (blood - .5)
        height = (pores - .5) * .00024
        width = .085
    elif name == "wool":
        pores = contrast(band - blur(band, 14))
        rough = .86 - .18 * (pores - .5)
        height = (pores - .5) * .00068
        width = .120
    else:
        pores = contrast(band - blur(band, 18))
        rough = .64 - .29 * (pores - .5)
        height = (pores - .5) * .00030
        width = .055
    ao = 1 - .22 * np.maximum(0, .5 - pores)
    arm = 255 * np.stack([ao, rough, np.zeros_like(y)], axis=-1)
    return flat, height, arm, width, pores, blood if name == "skin" else None

def downsample(field):
    # Area filter over corresponding 4x4 pixels. Re-centre after filtering
    # so that a distant mip is neutral and retains the actor's colour.
    return contrast(field.reshape(256, 4, 256, 4).mean((1, 3)), 2.8)

def bake(destination, inspect=None):
    layers = []
    for name in ("hair", "wool", "skin"):
        flat, h, arm, width, relief, blood = wearer(name)
        layers.append(downsample(relief))
        if blood is not None:
            layers.append(.12 + .76 * downsample(blood))
        if inspect:
            proof(inspect / name, flat, h, arm, width)
    # R hair, G serge, B skin structure, A blood perfusion. The fourth
    # channel stays away from zero during browser alpha premultiplication.
    rgb = np.stack(layers, axis=-1)
    packed = np.clip(np.rint(rgb * 255), 0, 255).astype("uint8")
    Image.fromarray(packed).save(destination, lossless=True, method=6)
    with Image.open(destination) as im:
        if not np.array_equal(np.asarray(im), packed):
            raise ValueError("Packing changed a data channel")
    if inspect:
        proof(inspect / "limestone", *limestone(source("limestone")), 1.)
    print(destination.name, destination.stat().st_size, sha256(destination.read_bytes()).hexdigest())

def proof(folder, diffuse, height, arm, width):
    folder.mkdir(parents=True, exist_ok=True)
    n = normal_map(height, width)
    save(folder / "albedo.png", diffuse)
    save(folder / "arm.png", arm)
    save(folder / "normal.png", n)
    save(folder / "height.png", 255 * (height - height.min()) / max(np.ptp(height), 1.e-7))
    # Direct diffuse preview at a raking angle, wrap joins at the centre.
    sun = np.array([-.96, .15, .24])
    light = np.maximum(0, (n / 127.5 - 1) @ (sun / np.linalg.norm(sun)))
    factor = ((.21 + .9 * light) * arm[:, :, 0] / 255) ** (1 / 2.2)
    save(folder / "raking.png", np.roll(diffuse * factor[:, :, None], (512, 512), (0, 1)))

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--inspect", type=Path, help="Optional local folder for full-resolution material previews")
    cli.add_argument("--out", type=Path, default=ATLAS)
    options = cli.parse_args()
    bake(options.out, options.inspect)
