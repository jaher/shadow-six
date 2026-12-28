"""Offline fir, strap iron, painted drums and waxed covers from the registered studies."""
import numpy as np
from PIL import Image

from derive import ROOT, blur, luminance, normal_map, save, source, tile
from oxide import ease, half, mix


def bake(name, width, rgb, height, rough, metal):
    out = ROOT.parents[1] / 'assets/textures/freight'
    out.mkdir(exist_ok=True, parents=True)
    # Periodic filters across both seams. Mips of the colour and relief
    # start at 512, the slower changes in crevice and finish at 256.
    ao = np.clip(1 - np.maximum(0, blur(height, 2.5) - height) * 400, .52, 1)
    arm = 255 * np.stack([ao, rough, metal], axis=-1)
    for key, data, quality in [('diff', half(rgb), 88), ('nor', normal_map(half(height), width), 88),
                               ('arm', half(half(arm)), 91)]:
        path = out / f'{name}_{key}.webp'
        save(path, data, quality=quality, method=6)
        error = np.abs(np.asarray(Image.open(path)) - data)
        print(path.name, len(data), path.stat().st_size, 'bytes, MAE %.2f' % error.mean())


def stencil_sheet():
    """Two rows of hand-drawn store numbers. Grey is paint coverage only."""
    # Keep 10+ texels free around each stencil for minification.
    from PIL import ImageDraw
    sheet = Image.new('L', (1024, 256))
    draw = ImageDraw.Draw(sheet)
    paths = {
        '0': [[(15, 0), (28, 0), (40, 13), (40, 69), (28, 82), (14, 82), (2, 70), (2, 13), (15, 0)]],
        '1': [[(3, 16), (22, 0), (22, 82)], [(5, 82), (39, 82)]],
        '2': [[(0, 17), (0, 11), (11, 0), (29, 0), (40, 11), (40, 25), (0, 74), (0, 82), (46, 82)]],
        '3': [[(0, 0), (40, 0), (40, 7), (18, 35), (30, 35), (40, 45), (40, 72), (30, 82), (8, 82), (0, 72)]],
        '4': [[(32, 88), (32, 0), (25, 0), (0, 50), (0, 56), (50, 56)]],
        '6': [[(35, 0), (19, 0), (0, 33), (0, 72), (10, 82), (32, 82), (40, 73), (40, 44), (33, 36), (0, 36)]],
        '7': [[(-3, 0), (42, 0), (42, 10), (12, 87)]],
        '8': [[(12, 40), (0, 30), (0, 10), (9, 0), (29, 0), (40, 10), (40, 30), (28, 40),
               (40, 53), (40, 72), (30, 82), (10, 82), (0, 72), (0, 53), (12, 40), (28, 40)]],
        '^': [[(-4, 34), (20, 4), (44, 34)], [(20, 4), (20, 85)]],
    }
    for i, label in enumerate(['640', '04', '318', '77', '24', '23', '^^', '31']):
        for j, c in enumerate(label):
            x = 108 + (i % 4)*256 + 66*(j - (len(label)-1)/2)
            y = 23 + (i//4)*128
            for line in paths[c]:
                draw.line([(x+u, y+v) for u, v in line], fill=255, width=14, joint='curve')
            if c in '0468':
                draw.rectangle((x+18, y-7, x+22, y+89), fill=0)
    grains = np.random.default_rng(927).random(sheet.size[::-1])
    worn = np.asarray(sheet) * np.clip((grains + blur(grains, 2)*5 - 2.55)*3.5, 0, 1)
    dest = ROOT.parents[1] / 'assets/textures/freight/marks.webp'
    Image.fromarray(worn.astype(np.uint8)).resize((512, 128), Image.Resampling.LANCZOS).save(dest, quality=91, method=6)
    print(dest.name, dest.stat().st_size, 'bytes')



def freight():
    # The dark waxed duck whitens and roughens where the wax rubs away.
    # Retain the fine canvas ribs under those broader scuffs. No metal.
    duck = tile(source('paraffin'), 902)
    lum = luminance(duck)
    fibres = lum - blur(lum, 2.2)
    scuff = ease(65, 90, blur(lum, 1.1))
    cloth = duck * [1.56, 1.68, 1.43] + fibres[..., None] * .45
    rough = np.clip(.65 + scuff*.19 - fibres*.005, .42, .94)
    height = .000006*fibres + .00009*scuff
    bake('duck', .31, cloth, height, rough, np.zeros_like(rough))

    oxide = tile(source('rust'), 39)
    sheet = tile(source('steel'), 59)
    steel = luminance(sheet)
    rust = luminance(oxide)
    pits = ease(3, 16, blur(steel, 2.2) - steel)
    # The U tail of the crate tile is reserved for corner irons, hinges
    # and nails. The V axis runs along the grain for every piece of fir.
    fir = tile(source('timber'), 311)
    y = luminance(fir)
    grain = y - blur(y, 3.3)
    pores = ease(10, 46, -grain)
    grey = np.clip(.28 + (blur(y, 6) - 145) * .008, .12, .50)
    wood = mix(fir, np.repeat(y[..., None], 3, axis=2), grey)
    wood += grain[..., None] * .45
    height = (y - blur(y, 7)) * .000008 - .0003 * pores
    rough = np.clip(.785 + .13 * pores - .002 * grain, .60, .98)
    metal = np.zeros_like(y)
    iron = slice(806, None)
    scale = ease(29, 88, rust)
    wood[:, iron] = mix(sheet * 1.13, oxide * 1.27, scale)[:, iron]
    height[:, iron] = (.00001 * (steel - 112) - .0005 * pits + .00016 * scale)[:, iron]
    rough[:, iron] = (.36 + .41 * scale)[:, iron]
    metal[:, iron] = (.85 - .76 * scale)[:, iron]
    bake('fir', .55, wood, height, rough, metal)

    # Neutral carrier tinted by the drum's paint. The pitted metal below
    # a lifted paint flake follows the same mask in all three textures.
    paint = luminance(tile(source('paint'), 871))
    scratches = ease(3, 14, blur(paint, 4) - paint)
    oxide = .85 * oxide + .15 * rust[..., None]
    # Fine flaking follows the pitted sheet, in patches opened up by
    # broad losses in the enamel. Carry some oxide down the rolled skin.
    exposed = 111.8 - blur(paint, 3) + .16 * (111 - steel) + .15 * (58 - blur(rust, 2))
    chips = np.maximum(scratches, ease(.65, 3.8, exposed))
    wear = np.maximum(chips, .53 * pits)
    scale = ease(42, 77, rust)
    bare = wear * (1 - scale)
    runs = blur(chips * scale, 1.7)
    for i in (1, 2, 4, 8, 16, 32):
        runs = np.maximum(runs, np.roll(runs, i, axis=0) * np.exp(-i / 38))
    base = 208 + 3 * (paint - 112) + 1.14 * (steel - 113)
    neutral = np.repeat(base[..., None], 3, axis=2)
    enamel = mix(neutral, mix(sheet * 1.33, oxide * 1.55, scale), wear)
    enamel -= runs[..., None] * [19, 61, 68]
    height = (.000017 * (paint - blur(paint, 4)) + .000012 * (steel - 112)
              - .00069 * wear + .00044 * (blur(chips, 2) - chips))
    rough = np.clip(.48 + .34 * wear * scale - .26 * bare - .019 * (paint - 112)
                    + .08 * runs, .21, .93)
    bake('drum', .89, enamel, height, rough, .88 * bare)


if __name__ == '__main__':
    freight()
    stencil_sheet()
