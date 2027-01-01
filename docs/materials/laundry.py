"""The Spy's uniform. Run from the repo with Python, Pillow, NumPy and SciPy.

Pattern in millimetres. The wool is the same Higgsfield source as the cast.
The smaller block under the jacket is uncut cloth for backs and linings.
"""
from pathlib import Path
from math import hypot

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

from derive import normal_map, save
from data_map import save_data

DOC = Path(__file__).resolve().parent
OUT = DOC.parents[1] / 'assets/textures/field'
SIZE, PX = 1024, .88


class Pattern:
    def __init__(self):
        n = SIZE * 2
        self.coat = Image.new('RGB', (n, n), (111, 120, 99))
        self.lift = Image.new('F', (n, n))
        self.metal = Image.new('L', (n, n))
        self.colour = ImageDraw.Draw(self.coat)
        self.surface = ImageDraw.Draw(self.lift)
        self.fittings = ImageDraw.Draw(self.metal)
        self.x = 8
        self.y = 8

    def at(self, x, y):
        return round(2 * (self.x + x * PX)), round(2 * (self.y + y * PX))

    def piece(self, pts, c, h):
        xy = [self.at(x, y) for x, y in pts]
        self.colour.polygon(xy, c)
        self.surface.polygon(xy, h)

    def edge(self, pts, h, width=2, c=(89, 92, 78)):
        xy = [self.at(x, y) for x, y in pts]
        w = max(1, round(2 * PX * width))
        self.colour.line(xy, c, width=w, joint='curve')
        self.surface.line(xy, h, width=w, joint='curve')

    def stitch(self, pts, h):
        for (x, y), (u, v) in zip(pts, pts[1:]):
            count = max(1, round(hypot(u - x, v - y) / 4.3))
            for i in range(count):
                self.edge([(x + (u - x) * t / count, y + (v - y) * t / count) for t in (i, i + .69)],
                          h + .44, .8, (160, 157, 140))

    def button(self, x, y, r=10):
        for size, colour, h, metal in [(1.14, (55, 56, 47), -.4, 0),
                                       (1, (107, 102, 92), 3, 245),
                                       (.84, (86, 85, 76), 2.8, 185),
                                       (.69, (124, 121, 107), 3.5, 210)]:
            a = r * size
            rect = (self.at(x - a, y - a), self.at(x + a, y + a))
            self.colour.ellipse(rect, colour)
            self.surface.ellipse(rect, h)
            self.fittings.ellipse(rect, metal)

    def tunic(self):
        self.piece([(290, 0), (329, 0), (324, 780), (294, 780)], (105, 111, 96), .9)
        for s in (-1, 1):
            def p(x, y):
                return 310 + s*x, y

            seam = [p(210, 0), p(196, 75), p(206, 158), p(218, 225), p(208, 278)]
            self.edge(seam, -1.55, 3)
            self.stitch([(x + 5*s, y) for x, y in seam], 0)
            self.edge([p(199, 445), p(318, 465)], -1.35, 3)
            self.stitch([p(199, 451), p(318, 471)], .1)
            self.stitch([p(199, 525), p(318, 545)], .1)
            self.edge([p(19, 0), p(17, 480), p(14, 780)], -.95)
            self.stitch([p(14, 0), p(12, 480), p(9, 780)], .9)
            self.stitch([p(0, 766), p(242, 765)], 0)
            # Breast and skirt pockets with box pleats and scalloped flaps.
            for x, y, w, ht in [(55, 179, 139, 165), (46, 481, 166, 193)]:
                j = x + w / 2
                pocket = [p(x, y), p(x, y + ht - 12), p(x+11, y+ht), p(x+w-9, y+ht),
                          p(x+w, y+ht-9), p(x+w, y)]
                self.piece(pocket, (111, 115, 98), 1.75)
                self.edge(pocket, -1, 3)
                self.stitch([p(x+4, y+6), p(x+4, y+ht-14), p(x+13, y+ht-4),
                             p(x+w-12, y+ht-4), p(x+w-4, y+ht-12), p(x+w-4, y+6)], 1.7)
                for d in (-16, 16):
                    self.edge([p(j+d, y), p(j+d, y+ht-7)], -.3, 3)
                    self.edge([p(j+d*.86, y), p(j+d*.86, y+ht-7)], 2.7, 2, (139, 143, 123))
                lip = [p(j+w*a, y+b) for a, b in [(-.52, 42), (-.34, 38), (-.22, 41),
                       (-.13, 46), (0, 58), (.13, 46), (.22, 41), (.34, 38), (.52, 42)]]
                self.piece([p(x-2, y-12)] + lip + [p(x+w+2, y-12)], (119, 124, 105), 3.3)
                self.edge(lip, .24, 3)
                self.edge([p(x-2, y-12), p(x+w+2, y-12)], -.6, 2)
                self.stitch([(a, b-4) for a, b in lip], 3.3)
                self.edge([p(j, y+14), p(j, y+44)], 2.6, 2)
                self.button(*p(j, y+34), 9)
            # Shoulder tab, collar backing and belt hooks.
            self.edge([p(94, 26), p(241, 45)], -.65, 3)
            self.button(*p(121, 28), 8)
            self.edge([p(180, 393), p(189, 394)], -.7, 3)
            self.edge([p(180, 405), p(189, 406)], -.7, 3)
        for y in (116, 224, 332, 440, 548):
            self.edge([(292, y), (315, y)], -.56, 3)
            self.button(308, y)
        self.piece([(238, -5), (382, -5), (355, 72), (308, 107), (265, 73)], (43, 51, 42), -1)

    def breeches(self):
        self.x = 574
        self.piece([(-6, -5), (506, -5), (506, 960), (-6, 960)], (101, 102, 95), 0)
        for y in (5, 49):
            self.edge([(0, y), (500, y)], -1)
            self.stitch([(0, y+4), (500, y+4)], 0)
        for x in (112, 166, 334, 388):
            self.button(x, 23, 8)
        for s in (-1, 1):
            x = 250 + s * 173
            self.edge([(x, 77), (x+s*54, 191)], -2, 6)
            self.stitch([(x-s*6, 77), (x+s*48, 191)], .1)
            for a in (-15, 15):
                self.edge([(x+a, 2), (x+a, 61)], -.5)
                self.stitch([(x+a*.75, 2), (x+a*.75, 61)], .5)
            self.stitch([(x-s*30, 60), (x-s*42, 191)], .4)
            self.edge([(x-s*30, 60), (x-s*42, 191)], -1)
        self.edge([(236, 0), (236, 238)], -1, 3)
        self.stitch([(273, 56), (273, 222), (236, 238)], .2)
        self.button(253, 22, 9)
        self.stitch([(0, 930), (500, 930)], .2)

    def swatches(self):
        # Clear wool, collar green, visor leather and tarnished buttons.
        self.colour.rectangle((1120, 1720, 2047, 2047), (49, 67, 53))
        self.colour.rectangle((1504, 1720, 2047, 2047), (47, 38, 32))
        self.colour.rectangle((1856, 1720, 2047, 2047), (147, 137, 114))
        self.fittings.rectangle((1856, 1720, 2047, 2047), 238)


def bake():
    p = Pattern()
    p.tunic()
    p.breeches()
    p.swatches()

    def halve(image):
        return np.asarray(image.resize((SIZE, SIZE), Image.Resampling.LANCZOS), np.float32)

    fabric = Image.open(DOC / 'sources/wool.png').convert('L')
    grain = np.asarray(fabric.resize((SIZE, SIZE), Image.Resampling.LANCZOS), np.float32)
    rng = np.random.default_rng(104)
    metal = halve(p.metal) / 255
    u, v = np.meshgrid(np.arange(SIZE), np.arange(SIZE))
    leather = (u >= 752) & (v >= 860) & (u < 928)
    fibre = grain - gaussian_filter(grain, 4)
    dye = gaussian_filter(grain, 10) - grain.mean()
    nap = np.clip(fibre * .063, -1.8, 1.8)
    wear = np.clip(dye*.012 + .022*np.sin(v*.042 + np.sin(u*.034)), -.14, .13)
    # Back panels and undershirt occupy the same piece of undyed
    # cloth. Keep it quieter than the dyed front to avoid oversized
    # flecks on the vertically cut shirt and compressed rolls.
    plain = (v > 710) & (u < 550)
    breakup = .052*nap + wear*.9 + .012*rng.standard_normal(grain.shape)
    tone = 1 + np.where(plain, .32, .82) * breakup
    base = halve(p.coat) * tone[:, :, None]

    cloth = gaussian_filter(halve(p.lift), 1.05)
    # Keep the broad bend on the geometry. Below it, a low ridge off
    # each seam and irregular puckering between the two pinned shoulders.
    welt = gaussian_filter(cloth, 2) - gaussian_filter(cloth, 6)
    ridges = np.sin(u*.135 + np.cos(v*.084)*2 + .014*v)
    ht = (cloth + .034*nap + .31*welt*ridges + .1*wear) * .001
    normal = normal_map(gaussian_filter(ht, .57), SIZE / (PX * 1000))
    cavity = np.maximum(0, gaussian_filter(cloth, 4) - cloth)
    rough = .825 + .018*nap + wear*.39 - .48*metal - leather*.38
    arm = np.dstack((1 - .145*cavity, rough, metal)) * 255

    out = OUT / 'laundry_diff.webp'
    save(out, base, quality=89, method=6)
    save_data(OUT / 'laundry_nor.webp', normal, normal=True)
    small = Image.fromarray(np.clip(arm, 0, 255).astype(np.uint8)).resize((384, 384), Image.Resampling.LANCZOS)
    save_data(OUT / 'laundry_arm.webp', np.asarray(small))
    for f in sorted(OUT.glob('laundry_*.webp')):
        print(f, f.stat().st_size)


if __name__ == '__main__':
    bake()
