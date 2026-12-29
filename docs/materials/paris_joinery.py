"""Paris newspaper carriers, oak and painted iron. Reuse the verified
Higgsfield boulevard, sign enamel and timber scans in this directory."""
from PIL import Image, ImageDraw, ImageFont, ImageOps
import numpy as np
from derive import blur, luminance, normal_map, save, source, tile
from enseignes import OUT, ROMAN, BLOCK, ITALIC, TALL


def newspaper():
    # Three folded sheets, with a blank lower margin for the bundled edges.
    # All labels and type are our own. Use separate halftones for each section.
    street = Image.open(OUT / 'street.webp').convert('L')
    shops = Image.open(OUT / 'shops.webp').convert('L')
    scenes = [street.crop((35, 20, 260, 218)), shops.crop((864, 28, 1220, 372)),
              shops.crop((50, 474, 365, 797))]
    issues = [('LA GAZETTE', ROMAN, 'Les nouvelles de la ville'),
              ('PARIS MATIN', TALL, 'Le pain de Paris'),
              ('Les Arts', ITALIC, 'Les livres du mois')]
    rng = np.random.default_rng(1940)
    w, h = 160, 192
    front = Image.new('L', (3 * w, h), 227)
    draw = ImageDraw.Draw(front)
    for i, (name, font, headline) in enumerate(issues):
        x = i*w
        draw.rectangle((x, 0, x+w-1, h-1), 223-8*i)

        def text(value, path, y, height):
            field = Image.new('L', (2048, 126))
            ImageDraw.Draw(field).text((4, 0), value, 255, ImageFont.truetype(str(path), 67))
            mask = field.crop(field.getbbox()).resize((w-24, height), Image.Resampling.LANCZOS)
            front.paste(37, (x+12, y, x+w-12, y+height), mask)

        text(name, font, 11, 20)
        text(headline, BLOCK, 42, 11)
        for row in (9, 33, 39, 55, 177):
            draw.line([(x+10, row), (x+w-10, row)], 78)
        for j in range(4):
            a = x+11+35*j
            for k in range(59, 174, 3):
                length = 32 if rng.random() > .1 else rng.integers(12, 30)
                draw.line([(a, k), (a+length, k)], int(rng.integers(48, 136)))
        x0, y0 = x+11+35*i, 60+15*(i == 1)
        half = ImageOps.autocontrast(scenes[i].resize((67, 56)))
        front.paste(Image.eval(half, lambda v: .74*v + 28), (x0, y0))
        for k in range(182, 191, 2):
            draw.line([(x, k), (x+w-1, k)], int(rng.integers(113, 185)))
    grey = np.asarray(front, dtype=float) + rng.normal(0, 6, (h, 3*w))
    save(OUT / 'press.webp', grey[..., None] * [1, .953, .827], method=5, quality=90)


def joinery():
    wood = luminance(tile(source('timber'), seed=922))
    paint = luminance(tile(source('fascia-oil'), seed=106))
    fibres = (wood - blur(wood, 32)) * .85
    brush = (paint - blur(paint, 28)) * 1.05
    filled = np.clip(brush*.55 + fibres*.56, -42, 52)
    worn = np.clip((-fibres-11)/26, 0, 1)
    ridges = .000026 * blur(filled, 1) - .00042 * blur(worn, .76)
    def reduce(a):
        return (a[::2, ::2] + a[1::2, ::2] + a[1::2, 1::2] + a[::2, 1::2])*.25
    # One normal and surface-response field for the varnish and enamel.
    height = reduce(ridges)
    joint = np.clip(1. - np.maximum(blur(height, 2.1) - height, 0.) * 212, .65, 1)
    rough = np.clip(.50 + .34*reduce(worn) - .006*reduce(filled), .36, .9)
    save(OUT / 'oak_diff.webp', reduce(wood*.78 + fibres + brush*.6 + 51)[..., None]
         * [1, .939, .866], method=5, quality=91)
    save(OUT / 'oak_nor.webp', normal_map(height, 1.08), method=6, quality=91)
    save(OUT / 'oak_arm.webp', np.stack([joint, rough, np.zeros_like(joint)], -1)*255,
         method=5, quality=90)


if __name__ == '__main__':
    newspaper()
    joinery()
