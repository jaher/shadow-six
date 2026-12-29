"""Compile metric PBR maps for the M15 curb from the licensed Higgsfield stock.
Rebuild with python3 docs/materials/curb.py from any checkout.
R is occlusion, G perceptual roughness, B zero metalness. RGB normals are Y+.
"""

import hashlib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

source = Path(__file__).resolve().with_name("sources") / "pave71.png"
assert (
    hashlib.sha256(source.read_bytes()).hexdigest()
    == "3c7208044d6264afd4c84ebcddbc95a66bbaca53f9d5fcf25d5da5ef4e5d3ad4"
)
out = source.parents[3] / "assets/textures/paris"
out.mkdir(parents=True, exist_ok=True)
W, H = 768, 256
surface = np.array(
    Image.open(source).convert("RGB").resize((W, W), Image.Resampling.LANCZOS), float
)[200 : 200 + H]
y, x = np.mgrid[:H, :W]
rng = np.random.default_rng(71208)
# Hide the one discontinuity of the supplied mineral grain at a stone joint.
u = (x + 0.5) / W
v = 1 - (y + 0.5) / H
a = np.minimum(x + 1, W - x)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


mask = (1 - smooth(a / 12))[:, :, None]
surface += mask * (surface[:, ::-1] - surface) * 0.5


def blur(a, sigma):
    return gaussian_filter(a, sigma, mode=("reflect", "wrap"))


def noise(r):
    s = blur(rng.normal(0, 1, (H, W)), r)
    return np.clip(s / s.std(), -3.5, 3.5)


grey = surface @ np.array([0.24, 0.68, 0.08])
grain = grey - blur(grey, 18)
stone = surface * 0.44 + grey[:, :, None] * 0.56
stone -= stone.mean(axis=(0, 1))
stone = stone * 1.34 + np.array([158, 152, 141])
vein = noise(4.5)
dust = noise(14)
grit = noise(1.1)
# Two vertical joints, each 7–11 mm wide. Soft lip worn into a few small spalls.
dx = np.abs(((x + 0.5 + 0.36 * vein + 0.15 * grit + W / 4) % (W / 2)) - W / 4)
half = 2.15 + 0.17 * grit + 0.22 * vein
breaks = np.clip(1.6 * noise(2.5) - 1.4, 0, 3.2)
h = dx - half - breaks
joint = 1 - smooth((h + 1.1) / 2.2)
lip = 1 - smooth((h + 0.7) / 3.2)
cavity = 1 - smooth((h + 0.7) / 9.0)
spalls = (1 - smooth(np.abs(v - 0.50 + 0.003 * vein) / 0.025)) * np.clip(
    noise(3.0) - 1.3, 0, 1
)
splash = 1 - smooth((v - 0.145 + 0.015 * vein + 0.028 * dust) / 0.215)
inner = smooth((v - 0.845 + 0.008 * dust) / 0.18)
# Weather losses affect pigment and microrelief. No directional sunlight.
stone += (
    (u < 0.5) * 5.0
    - 2.5
    + grit * 1.1
    + dust * 3.0
    - splash * (42 + 3 * vein)
    - inner * 12
    - spalls * 20
)[:, :, None]
stone = stone * (1 - joint[:, :, None]) + joint[:, :, None] * (
    np.array([83, 80, 73]) + grit[:, :, None] * 7 - splash[:, :, None] * 16
)
ht = (
    0.022 * grain
    + 0.10 * grit
    + 0.21 * vein
    + 0.28 * dust
    - 3.0 * lip
    - 1.2 * joint
    - 1.8 * spalls
)
ht = blur(ht, 0.58)
slopex = (np.roll(ht, -1, axis=1) - np.roll(ht, 1, axis=1)) * (W / 3000)
slopey = -np.gradient(ht, axis=0) * H / 500
normal = np.stack([-slopex, -slopey, np.ones_like(grey)], axis=-1)
normal = 127.5 * (1 + normal / np.linalg.norm(normal, axis=-1, keepdims=True))
ao = (
    1
    - 0.23 * cavity
    - 0.16 * joint
    - 0.09 * spalls
    - 0.10 * inner
    - 0.14 * splash
    - np.clip(-grain * 0.0016, 0, 0.085)
)
roughness = (
    0.82
    + 0.015 * dust
    + 0.026 * vein
    + 0.018 * grit
    + 0.08 * lip
    - 0.16 * splash
    - 0.06 * smooth((v - 0.52) / 0.065)
)
arm = 255 * np.stack([ao, roughness, 0 * grey], axis=-1)
for key, pix, q in [("diff", stone, 91), ("nor", normal, 88), ("arm", arm, 89)]:
    im = Image.fromarray(np.clip(np.rint(pix), 0, 255).astype("uint8"))
    if key == "arm":
        im = im.resize((W // 2, H // 2), Image.Resampling.LANCZOS)
    p = out / f"curb_{key}.webp"
    im.save(p, quality=q, method=6, exact=True)
    print(p.name, p.stat().st_size, hashlib.sha256(p.read_bytes()).hexdigest())
