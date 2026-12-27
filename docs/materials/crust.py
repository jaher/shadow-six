"""Wind-scoured roof snow. Rebuild from the Higgsfield source in this directory."""
import numpy as np

from cuttings import resize
from data_map import save_data
from derive import ROOT, blur, luminance, normal_map, save, source, tile
from oxide import ease, half

OUT = ROOT.parents[1] / 'assets/textures/snow'


def crust():
    # The scan spans 1.2 m. Work on the torus at every scale, keeping the
    # freckles in colour and the wider, rounded ice blisters in relief.
    a = resize(tile(source('wind-crust')), 512)
    y = luminance(a)
    base = blur(y, 20)
    grains = y - blur(y, 1.15)
    ice = blur(y, .75) - base
    pits = ease(2., 13., blur(y, 2.4) - y)
    dense = ease(2., 12., -ice)
    h = .00015 * ice + .00033 * blur(ice, 3.) + .00005 * grains
    diffuse = 232. + (a - y[..., None]) * .42 + (y - base * .69 - .31 * y.mean())[..., None]
    diffuse += (1 - dense[..., None]) * np.array([1., 2., 3.])
    occlusion = 1. - .19 * pits - .08 * dense
    rough = np.clip(.74 - .23 * dense - .009 * grains + .09 * pits, .42, .94)
    arm = half(np.stack([occlusion, rough, np.zeros_like(rough)], axis=-1))
    return diffuse, normal_map(h, 1.2), arm * 255


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    albedo, normals, data = crust()
    save(OUT / 'crust_diff.webp', albedo, quality=90, method=6)
    save_data(OUT / 'crust_nor.webp', normals, normal=True, bits=6)
    save_data(OUT / 'crust_arm.webp', data, bits=6)
    for path in sorted(OUT.glob('crust_*.webp')):
        print(path.name, path.stat().st_size)
