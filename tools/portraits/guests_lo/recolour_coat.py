#!/usr/bin/env python3
"""recolour_coat.py - bring Lark's portrait still in line with her r10 model (verify-r5 #13: "the portrait kerchief is
plain blue and the portrait coat dark green, the model's coat is petrol-teal and its kerchief has a faint lighter
check"), keeping the photo's own shading:
  coat     : the dark green wool (hue 140..205 deg, saturated, in the lower half, connected to the bottom edge) re-tinted
             to the model's petrol-teal at its own relative shading (the 80th-percentile luminance = the lit wool)
  kerchief : a faint lighter check (two blues close to the ground colour, like the model's) laid over the cornflower
             kerchief through its mask from recolour_kerchief.py (final3/grethe_kerchief_mask_<w>.png); the stripes
             follow the cloth a little (a slow sine warp) and fade into its shadows
  <portrait venv>/bin/python tools/portraits/guests_lo/recolour_coat.py <in.png> <kerchief_mask.png> <out.png> \
      <coat_mask_out.png> [coat r,g,b sRGB]
Used on final3/grethe_src.png (512, talk.py's source) and final3/grethe.png (1024) -> final4/.
"""
import sys, cv2, numpy as np

src, kmask_path, out, maskout = sys.argv[1:5]
tgt = [float(x) for x in (sys.argv[5] if len(sys.argv) > 5 else '0.17,0.39,0.46').split(',')]
img = cv2.imread(src).astype(np.float32) / 255.0
h, w = img.shape[:2]
k = w / 512.0


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


hsv = cv2.cvtColor((img * 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
H, S, V = hsv[..., 0] * 2, hsv[..., 1] / 255, hsv[..., 2] / 255
yy = np.arange(h, dtype=np.float32)[:, None] / h
# the coat: green-teal wool in the lower part of the frame, connected to the bottom edge
m = ss(132, 146, H) * (1 - ss(200, 212, H)) * ss(0.12, 0.22, S) * ss(0.03, 0.07, V) * ss(0.55, 0.62, yy)
hard = (m > 0.5).astype(np.uint8)
n, lab = cv2.connectedComponents(hard)
keep = np.zeros_like(hard)
for i in range(1, n):
    ys, xs = np.where(lab == i)
    if len(ys) > 300 * k * k and ys.max() >= h - 3:
        keep[lab == i] = 1
ks = int(round(5 * k)) | 1
keep = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, np.ones((ks, ks), np.uint8))
# fringe: the desaturated dark edge pixels next to the coat (seams, the collar's shadow) join if still greenish
band = cv2.dilate(keep, np.ones((int(7 * k) | 1, int(7 * k) | 1), np.uint8)) - keep
fr = band * ((ss(120, 140, H) * (1 - ss(215, 225, H)) * ss(0.06, 0.12, S)) > 0.5)
keep2 = np.maximum(keep, fr.astype(np.uint8))
soft = np.clip(cv2.GaussianBlur(keep2.astype(np.float32), (0, 0), 1.2 * k) * 1.15, 0, 1)
cv2.imwrite(maskout, (soft * 255).astype(np.uint8))
lum = 0.2126 * img[..., 2] + 0.7152 * img[..., 1] + 0.0722 * img[..., 0]
ref = max(np.percentile(lum[keep > 0], 80), 1e-3) if keep.any() else 1.0
shade = np.clip(lum / ref, 0, 1.7)[..., None]
col = np.array([tgt[2], tgt[1], tgt[0]], np.float32)[None, None, :]          # BGR
lit = np.clip(col * shade, 0, 1)
res = img * (1 - soft[..., None]) + lit * soft[..., None]

# the kerchief's faint lighter check
km = cv2.imread(kmask_path, cv2.IMREAD_GRAYSCALE)
if km is not None:
    km = cv2.resize(km, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
    X, Y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    a = np.deg2rad(-11.0)                                    # the kerchief sits tilted on her head
    u = (X * np.cos(a) - Y * np.sin(a)) / k
    v = (X * np.sin(a) + Y * np.cos(a)) / k
    u = u + 3.0 * np.sin(v / 37.0) + 2.0 * np.sin(v / 13.0 + 1.3)          # the cloth's folds bend the stripes
    v = v + 3.0 * np.sin(u / 41.0 + 0.7) + 1.5 * np.sin(u / 17.0)
    pitch, wid = 22.0, 3.2

    def stripe(q):
        d = np.abs(((q / pitch) % 1.0) - 0.5) * pitch               # distance to the stripe's centre line
        return 1 - ss(wid * 0.5, wid * 0.5 + 1.2, d)
    su, sv = stripe(u), stripe(v)
    pat = 0.55 * np.maximum(su, sv) + 0.45 * su * sv                # gingham: the crossings a shade lighter again
    klum = 0.2126 * res[..., 2] + 0.7152 * res[..., 1] + 0.0722 * res[..., 0]
    kref = np.percentile(klum[km > 0.5], 85) if (km > 0.5).any() else 1.0
    lift = 0.3 * pat * km * ss(0.25, 0.7, klum / max(kref, 1e-3))           # fades into the folds' shadows
    light = np.array([0.84, 0.66, 0.55], np.float32)[None, None, :]       # a paler cornflower (BGR)
    res = res + (light - res) * lift[..., None]
cv2.imwrite(out, np.clip(res * 255 + 0.5, 0, 255).astype(np.uint8))
print('recoloured', src, '->', out, 'coat px', int(keep2.sum()), 'ref', round(float(ref), 3))
