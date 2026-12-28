"""Concrete under galvanised perimeter posts. Width of the scan is 60 cm."""
import numpy as np

from data_map import save_data
from derive import ROOT, blur, luminance, normal_map, save
from picket_iron import scan

OUT = ROOT.parents[1] / 'assets/textures/field'


def precast():
    base = scan('precast', 302)
    y = luminance(base)
    grain = y - blur(y, 1.5)
    pores = np.clip((-grain - 5) / 19, 0, 1)
    # Open pores in the cement are dark, dry hollows, never bare metal.
    h = (y - blur(y, 8)) * .000025 - pores * .00115
    ao = 1 - .22 * pores - 180 * np.maximum(0, blur(h, 2.2) - h)
    rough = np.clip(.83 + pores * .13 - grain * .006, .62, .99)
    arm = np.stack([ao, rough, np.zeros_like(y)], axis=-1)
    return base, normal_map(h, .6), 255 * arm


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    albedo, normals, arm = precast()
    save(OUT / 'footing_diff.webp', albedo, quality=89, method=6)
    save_data(OUT / 'footing_nor.webp', normals, normal=True, bits=6)
    save_data(OUT / 'footing_arm.webp', arm, bits=5)
