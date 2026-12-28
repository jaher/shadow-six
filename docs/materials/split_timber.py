"""Sun-greyed split timber and the buried knots of a working fence."""
import numpy as np

from scipy.ndimage import map_coordinates

from data_map import save_data
from derive import ROOT, blur, luminance, normal_map, save, source, tile

OUT = ROOT.parents[1] / 'assets/textures/field'


def half(field):
    """Filter the signal before computing a lower resolution derivative."""
    return (field[::2, ::2] + field[::2, 1::2] + field[1::2, ::2] + field[1::2, 1::2]) * .25


def split(scan):
    # Keep the fibres vertical. Crop each plank across the tree rings
    # in the shader's base UVs. Rotate the UVs on rails, never the scan.
    weathered = half(tile(scan, seed=47))
    sawn = half(tile(source('timber'), seed=29))
    # Thin, worn strips of the soft spring growth expose warmer fir.
    # The colour, relief and wear all follow the same diverted grain.
    grain = luminance(weathered)
    wear = np.clip(.34 + (blur(grain, 3) - blur(grain, 18)) / 36, .08, .70)
    y, x = np.indices(grain.shape, dtype=np.float32)
    period = len(x)
    holes = np.zeros_like(x)
    dx = 1.25 * np.sin(4 * np.pi * y / period)
    for (cx, cy, r) in ((97, 67, 6), (356, 289, 7)):
        u = (x - cx) / r
        v = (y - cy) / (1.47 * r) + .24 * u + .17 * np.sin(1.87 * u + cy)
        rho = np.hypot(u, v)
        dx -= r * .62 * u * np.exp(-.17 * rho**2)
        holes += np.exp(-2 * rho**4) + .39 * np.exp(-49 * (rho - 1.13)**2)
    base = weathered + (sawn - weathered) * wear[..., None]
    colour = np.stack([map_coordinates(c, (y, x + dx), mode='grid-wrap', order=1)
                       for c in base.transpose(2, 0, 1)], axis=-1)
    # Resin streaks rather than black punctures on every stake.
    bleach = np.clip((blur(grain, 14) - blur(grain, 67)) / 90, -.11, .11)
    colour *= 1 + bleach[..., None] - .185 * holes[..., None]
    y = luminance(colour)
    local = y - blur(y, 10)
    grooves = np.clip((-blur(local, .6) - 5) / 26, 0, 1)
    fibres = blur(y, .5) - blur(y, 3)
    base = colour + ((y.mean() - blur(y, 25)) * .53 + .38 * local)[..., None]
    height = -.0011 * grooves + .000025 * fibres - .00036 * holes
    # Preserve the depth and fibres of the scan while varying the
    # roughness of dry, bleached grain and the more polished ridges.
    ao = 1 - .21 * grooves - 190 * np.maximum(0, blur(height, 2) - height)
    rough = np.clip(.79 + .10 * grooves - .0025 * local, .60, .97)
    arm = np.stack([half(ao), half(rough), np.zeros_like(half(y))], axis=-1)
    return base, normal_map(height, .88), 255 * arm


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    albedo, normal, data = split(source('split-timber'))
    save(OUT / 'split_diff.webp', albedo, quality=88, method=6)
    save_data(OUT / 'split_nor.webp', normal, normal=True)
    save_data(OUT / 'split_arm.webp', data)
