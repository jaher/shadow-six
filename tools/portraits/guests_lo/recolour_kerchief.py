#!/usr/bin/env python3
"""recolour_kerchief.py - recolour Lark's mustard kerchief in her portrait still, keeping the photo's shading (verify-r1,
2026-11-18: from the top-down game camera the mustard kerchief read as blonde hair -> dark moss wool; verify-r2: the moss
read as a steel helmet next to the sapper's and the Marine's -> a muted cornflower cotton, 0.37,0.46,0.62; the 3D
kerchief carries the same colour, tools/characters/guests/specs/grethe.json).
  mask   : saturated warm-yellow hue connected to the top band (the kerchief), then a 'fringe' pass in a dilated band
           catches the desaturated mustard edge pixels next to the hair and skin
  colour : the target sRGB at the kerchief's own relative shading (85th-percentile luminance = the lit wool)
  <portrait venv>/bin/python tools/portraits/guests_lo/recolour_kerchief.py <in.png> <out.png> <mask_out.png> [r,g,b]
Used on final/grethe_src.png (512, talk.py's source) and final/grethe.png (1024) -> final2/ (moss, r5) and final3/
(cornflower, r7: run_talk_r7b.sh re-rendered her whole talking set from final3/grethe_src.png).
"""
import sys, cv2, numpy as np
src, out, maskout = sys.argv[1], sys.argv[2], sys.argv[3]
tgt = [float(x) for x in (sys.argv[4] if len(sys.argv) > 4 else '0.37,0.46,0.62').split(',')]
img = cv2.imread(src); h, w = img.shape[:2]; k = w / 512.0
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
H, S, V = hsv[..., 0] * 2, hsv[..., 1] / 255, hsv[..., 2] / 255
def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
m = ss(0.40, 0.55, S) * ss(26.5, 30.0, H) * (1 - ss(46, 52, H)) * ss(0.08, 0.16, V)
hard = (m > 0.5).astype(np.uint8)
n, lab = cv2.connectedComponents(hard)
keep = np.zeros_like(hard)
for i in range(1, n):
    ys, xs = np.where(lab == i)
    if len(ys) > 400 * k * k and ys.min() < h * 0.35:
        keep[lab == i] = 1
ks = int(round(7 * k)) | 1
keep = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, np.ones((ks, ks), np.uint8))
# fringe: within 5 px of the kerchief, any pixel still mustard-ish (hue 27..50, sat > 0.3) joins
band = cv2.dilate(keep, np.ones((int(11 * k) | 1, int(11 * k) | 1), np.uint8)) - keep
fr = band * (ss(0.26, 0.36, S) * ss(26.0, 29.0, H) * (1 - ss(48, 54, H)) > 0.5)
keep2 = np.maximum(keep, fr.astype(np.uint8))
soft = cv2.GaussianBlur(keep2.astype(np.float32), (0, 0), 1.4 * k)
mask = np.clip(soft * 1.15, 0, 1)
cv2.imwrite(maskout, (mask * 255).astype(np.uint8))
lum = (0.2126 * img[..., 2] + 0.7152 * img[..., 1] + 0.0722 * img[..., 0]) / 255.0
ref = np.percentile(lum[keep > 0], 85)
shade = np.clip(lum / max(ref, 1e-3), 0, 1.6)
t = np.array(tgt[::-1], np.float32)
new = np.clip(((t ** 2.2)[None, None, :] * shade[..., None] ** 2.2) ** (1 / 2.2) * 255, 0, 255)
outimg = img.astype(np.float32) * (1 - mask[..., None]) + new * mask[..., None]
cv2.imwrite(out, outimg.astype(np.uint8))
print(out, 'mask px', int(keep2.sum()), 'fringe px', int(fr.sum()))
