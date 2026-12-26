"""Build the title and menu art from the retained Higgsfield plates.

From the repository root, run python3 tools/ui/keyart/front.py
with Pillow 11.3.0 (AVIF enabled) and NumPy. Only the responsive
variants and the four scenery stills belong in the web build.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "docs/materials/front"
OUT = ROOT / "assets/ui"
RESAMPLE = Image.Resampling.LANCZOS


def source(name):
    path = SRC / f"{name}.webp"
    info = json.loads(path.with_suffix(".json").read_text())
    if sha256(path.read_bytes()).hexdigest() != info["master"]["sha256"]:
        raise ValueError(f"Unexpected master {name}")
    return Image.open(path).convert("RGB")


def uniform():
    # Chroma key in sRGB. The sweep is blue, including the spaces between
    # fingers and the sling. Suppress the reflected blue only at those edges.
    a = np.asarray(source("commando"), dtype=np.float32)
    r, g, b = a.transpose(2, 0, 1)
    spill = b - np.maximum(r, g)
    key = np.clip((spill - 10) / 36, 0, 1)
    alpha = 1 - key * key * (3 - 2 * key)
    b[:] -= np.maximum(spill - 7, 0)
    a[:] = np.clip((a - 2) * [1, 1.01, 1.055], 0, 255)
    plate = Image.fromarray(np.dstack((a, 255 * alpha)).round().astype(np.uint8))
    # Keep headroom for the title and let the distant fire show over the
    # shoulder on narrow screens. Measure the outline after keying and fit.
    h = 2700
    master = Image.new("RGBA", (1800, h))
    master.paste(plate.resize((1602, 2403), RESAMPLE), (99, 297))
    mask = np.asarray(master)[..., 3]
    outline = []
    for i in range(24):
        _, x = np.nonzero(mask[i*h//24:(i+1)*h//24] >= 128)
        outline.append([round(x.min() / 1800, 3), round((x.max()+1) / 1800, 3)] if x.size else None)
    print("HERO_ROWS =", json.dumps(outline))
    return master


def encode(item):
    stem, orig, size, qwebp, qavif = item
    im = orig.resize(size, RESAMPLE)
    for fmt, quality in [("webp", qwebp), ("avif", qavif)]:
        if not quality:
            continue
        out = OUT / f"{stem}.{fmt}"
        opts = dict(speed=6, max_threads=2) if fmt == "avif" else dict(method=6)
        im.save(out, quality=quality, **opts)
        check = Image.open(out)
        if check.size != im.size or check.mode != im.mode:
            raise ValueError(f"Unexpected dimensions or channels in {out}")
        print(out.name, out.stat().st_size)


def build(parts):
    jobs = []
    if not parts or "title" in parts:
        soldier, sky = uniform(), source("panzer")
        jobs += [(f"keyart/hero-{h}", soldier, (h*2//3, h), 83, 58) for h in (900, 1350, 1800, 2700)]
        jobs += [(f"keyart/sky-{w}", sky, (w, w*9//16), 78, 53) for w in (1600, 3200)]
    # Keep each 1080p plate below the 240 KiB loading-stills limit.
    quality = {"snow": 53, "temperate": 74, "coast": 77, "desert": 53}
    for name, q in quality.items():
        if not parts or name in parts:
            jobs.append((f"diorama/{name}", source(name), (1920, 1080), q, None))
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(encode, jobs))


if __name__ == "__main__":
    build(sys.argv[1:])
