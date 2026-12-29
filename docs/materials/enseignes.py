"""Letter the three sizes of Paris fascia. Run with Pillow, NumPy and SciPy.

The book trade, hospitality and food signs share woodworking techniques,
but each has its own signwriter. Masks describe paint and gilding, not lighting.
"""
from pathlib import Path
import math

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter

from derive import blur, luminance, save, source, tile

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets' / 'textures' / 'paris'
TYPE = Path('/usr/share/fonts/truetype/dejavu')
ROMAN = TYPE / 'DejaVuSerif-Bold.ttf'
BLOCK = TYPE / 'DejaVuSansCondensed-Bold.ttf'
ITALIC = TYPE / 'DejaVuSerifCondensed-BoldItalic.ttf'
TALL = ROOT / 'assets' / 'fonts' / 'Anton-Regular.ttf'
S = 3
W, H = 1024, 96
# Width and height of each inset face in the atlas. Surround the wood
# with a guard band for the filtering of oblique and tactical views.
WIDTH = (562, 748, 1006)
HEIGHT = 80
# Order matches the glass case atlas. From left to right within the tuples,
# short board, typical street, long fascia. Keep signs readable down the street.
TRADES = [
    ('602025', 'f5dbab', 'd9a455', 'CAFÉ', 'CAFÉ DES ARTS', 'LE CAFÉ', 'VINS', 'TABACS'),
    ('7f2424', 'f9ead9', 'dbb994', 'BOUCHERIE', 'CHARCUTERIE', 'BOUCHERIE', 'MAISON', 'RIVET'),
    ('e8d9b3', '313529', '81602f', 'FOURNIL', 'BOULANGERIE', 'BOULANGERIE', 'PAINS', 'GÂTEAUX'),
    ('172e43', 'eed687', 'bd9858', 'LIBRAIRIE', 'LIBRAIRIE', 'LIBRAIRIE', 'LIVRES', 'PAPIERS'),
    ('16412c', 'f3e8c4', 'c5aa70', 'PHARMACIE', 'PHARMACIE', 'PHARMACIE', 'SOINS', 'HERBES'),
    ('1b2e32', 'f2d59a', 'd4ae5e', 'HÔTEL', 'HÔTEL DU PARC', 'HÔTEL DE PARIS', '★★', '★★'),
]


def lettering(t, span, spec):
    w = WIDTH[span]
    mask = Image.new('L', (w*S, HEIGHT*S))
    trim = Image.new('L', mask.size)
    d = ImageDraw.Draw(trim)

    def path(points, stroke=1):
        d.line([(round(x*S), round(y*S)) for x, y in points], 255, round(stroke*S), joint='curve')

    def legend(value, path, centre, height, width, gap=2, y=40):
        # Set by ink bounds, including accents, rather than a platform text baseline.
        font = ImageFont.truetype(str(path), 132)
        ink = Image.new('L', (4096, 224))
        brush = ImageDraw.Draw(ink)
        pen = 16
        for c in value:
            brush.text((round(pen), 8), c, 255, font=font)
            pen += font.getlength(c) + gap * 132 / height
        ink = ink.crop(ink.getbbox())
        stamp = ink.resize((round(width*S), round(height*S)), Image.Resampling.LANCZOS)
        mask.paste(stamp, (round((centre-width/2)*S), round((y-height/2)*S)))

    # Handed ornaments for the bookshop, hotel, café and chemist.
    def corners(i, x, angle):
        y = 40
        if i == 3:
            path([(x-24,y-12), (x,y-8), (x+24,y-12), (x+24,y+11),
                  (x,y+15), (x-24,y+11), (x-24,y-12)], 2)
            path([(x,y-8), (x,y+14)], 1.5)
            path([(x-18,y-18), (x,y-12), (x+18,y-18)], 1.3)
        elif i == 4:
            path([(x-14,y), (x+14,y)], 8)
            path([(x,y-14), (x,y+14)], 8)
        elif i == 5:
            for j in (-1, 0, 1):
                dx = abs(j)*5
                path([(x-21*angle,y+j*6), (x+angle*(7-dx),y+j*6)], 1.8 if j else 3)
        elif i == 0:
            for a in range(8):
                phi = a*math.pi/4
                path([(x+r*math.cos(phi), y+r*math.sin(phi)) for r in (5,14)], 1.8)
        else:
            path([(x-6,y), (x,y-5), (x+6,y), (x,y+5), (x-6,y)], 2)

    for dy in (0, HEIGHT):
        sign = 1 if dy == 0 else -1
        margin = 11 if t != 4 else 33
        y = dy + sign*5
        path([(margin, y), (w-margin, y)], 2 if t in (1, 3) else 1.4)
        if t in (0, 3, 5):
            path([(margin+8, y+sign*3), (w-margin-8, y+sign*3)], .7)

    side = span == 2
    main = spec[span+3]
    style = [ROMAN, TALL, BLOCK, ROMAN, BLOCK, BLOCK][t]
    width = [257, 439, 358, 397, 431, 311][t] if span == 0 else w*[.78,.73,.75,.71,.72,.74][t]
    if side:
        width = [405,490,470,406,479,562][t]
        for alt, u in enumerate([.118, .882]):
            legend(spec[6+alt], ITALIC if t in (1, 2) else TYPE/'DejaVuSans.ttf' if t == 5 else ROMAN, w*u, 20 if t!=5 else 24,
                   [150,129,142,129,119,84][t], 1.2)
            for y in (21, 59):
                path([(w*u-60, y), (w*u+60, y)], 1)
    h = (46 if t in (1, 2) else 40) + (7 if 'Ô' in main or 'É' in main else 0)
    legend(main, style, w*.5, h, width, 5 if t == 1 else 3)
    for angle in (1,-1):
        corners(t, w/2 - angle*(width*.5 + (42 if t==3 else 48)), angle)

    def mask_samples(im):
        return np.asarray(im.resize((w, HEIGHT), Image.Resampling.LANCZOS), np.float32)/255
    return mask_samples(mask), mask_samples(trim)


def boards():
    # Continuous green oil paint study, sampled with a measured horizontal grain.
    wood = tile(source('fascia-oil'))
    gray = luminance(wood)
    patina = gray - gray.mean()
    rng = np.random.default_rng(1907)
    atlas = []

    def pigment(hexage):
        return np.array(list(bytes.fromhex(hexage)), dtype=np.float32)

    for trade, spec in enumerate(TRADES):
        for variant, w in enumerate(WIDTH):
            letters, gold = lettering(trade, variant, spec)
            x0, y0 = rng.integers(0, 1024, 2)
            y, x = np.indices((HEIGHT, w))
            # Fractions of old bronze and scumbled paint break up the leaf.
            v = patina[(y0 + 2*y) % 1024, (x0 + 2*x) % 1024]
            rain = gaussian_filter(rng.standard_normal(x.shape), (21, 1))
            dirt = (rain*6 + .56) * np.exp(-y/42)
            edge = np.minimum.reduce((x,y,w-1-x,HEIGHT-1-y))
            nick = np.maximum(v-7,0) * (.016 + .11*np.exp(-edge/6))
            nick = np.clip(nick, 0, .92)
            relief = blur(letters, .7)
            foil = gold if trade in (1,2,4) else np.maximum(gold, letters*.8)
            grain = 1.08*v + 6*blur(v, 9) + .28*blur(v, 1.6)
            base = pigment(spec[0]) + (grain - 8*dirt)[..., None]
            rgb = base + (pigment(spec[1])-base)*letters[..., None]
            rgb += (pigment(spec[2])-rgb)*gold[..., None]
            rgb += ((.9*v-9*dirt)*np.maximum(letters,gold) + 6*relief)[..., None]
            rgb += ((95,71,45)-rgb)*nick[...,None]
            # Single surface-response channel. The foil is polished, not a light.
            polish = np.clip(51 + foil*149 + letters*37 - nick*67, 8, 245)
            item = np.dstack((rgb, 24*np.rint(polish/24)))
            th = (W-w)//2
            atlas.append(np.pad(item, ((8, 8), (th, th), (0,0)), mode='edge'))
    return np.concatenate(atlas)


if __name__ == '__main__':
    out = OUT / 'signs.webp'
    save(out, boards(), quality=92, method=4)
    print(out.name, out.stat().st_size)
