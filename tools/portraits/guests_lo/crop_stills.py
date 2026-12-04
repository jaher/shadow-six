#!/usr/bin/env python3
"""crop_stills.py - frame the LIGHTS OUT guests' accepted portrait stills like the six's HUD stills.

The six's 256 px stills (assets/portraits/<char>/idle_256.jpg) are measured with LivePortrait's 203-point landmark model
(the one talk.py drives): brow line, chin and face centre as fractions of the frame. Each guest still (1024², Z-Image) is
measured the same way and cropped to a square whose brow / chin / centre land on the six's mean fractions, so the guests
sit in the HUD row at the same head size (bible §4, docs/talking-portraits.md §5: finalize = 1024 still + head crop).
Then grades the crop to the six's studio key: Z-Image lit the guests' backdrop ~1.7x brighter than the six's (mean sRGB
~130 vs ~79), so the backdrop (a smooth low-order colour field fitted to the frame border, kept only where it connects to
the top / side edges, feathered) is darkened to the six's mean colour, and a face brighter than the six's brightest
(cheek/nose luminance > 112) is pulled down to it; both gains act in linear light.
Writes <out>/<char>.png (the 1024 original), <out>/<char>_src_raw.png (the ungraded 512² crop), <out>/<char>_src.png
(the graded 512² crop that drives talk.py), <out>/<char>_mask.png (backdrop matte) and <out>/crops.json.

  <portrait venv>/bin/python tools/portraits/guests_lo/crop_stills.py --lp <LivePortrait repo> --weights <weights dir> \
      --six assets/portraits --out <dir> tonino=<still.png> grethe=<still.png>
"""
import os, sys, json, argparse
import numpy as np
import cv2

ap = argparse.ArgumentParser()
ap.add_argument('--lp', required=True); ap.add_argument('--weights', required=True); ap.add_argument('--six', required=True)
ap.add_argument('--out', required=True); ap.add_argument('chars', nargs='+')
A = ap.parse_args()
sys.path.insert(0, A.lp)
from src.utils.human_landmark_runner import LandmarkRunner

LMK = LandmarkRunner(ckpt_path=os.path.join(A.weights, 'liveportrait', 'landmark.onnx'), onnx_provider='cpu')


def measure(img_rgb):
    """landmarks on the frame resized to 512²: brow line (mean of the 8 highest points), chin (lowest), centre x
    (median), all as fractions of the frame"""
    h, w = img_rgb.shape[:2]
    im = cv2.resize(img_rgb, (512, 512), interpolation=cv2.INTER_AREA)
    p = np.asarray(LMK.run(im), np.float32).reshape(-1, 2) / 512.0
    ys = np.sort(p[:, 1])
    return {'brow': float(ys[:8].mean()), 'chin': float(ys[-1]), 'cx': float(np.median(p[:, 0]))}


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def stats(img_rgb):
    """backdrop mean colour (top corners) and cheek / nose luminance of a frame already in the six's framing"""
    a = cv2.resize(img_rgb, (256, 256), interpolation=cv2.INTER_AREA).astype(np.float64)
    bg = np.concatenate([a[4:40, 4:30].reshape(-1, 3), a[4:40, 226:252].reshape(-1, 3)]).mean(0)
    f = a[120:190, 95:160].reshape(-1, 3)
    return bg, float((0.2126 * f[:, 0] + 0.7152 * f[:, 1] + 0.0722 * f[:, 2]).mean())


def backdrop_mask(img_rgb):
    """soft matte of the studio backdrop. Start: a quadratic colour field fitted to the frame border (robust: border pixels
    near the fit), pixels near it that connect to the top / left / right edges. Then 3 passes re-estimate the field by
    normalised convolution of the current backdrop pixels (follows the lit spot behind a head that a quadratic misses)
    and re-threshold. Distances are taken on a slightly blurred frame so film grain does not speckle the matte."""
    H, W = img_rgb.shape[:2]
    a = cv2.GaussianBlur(img_rgb.astype(np.float32) / 255.0, (0, 0), max(1.0, W / 340))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xs, ys = xx / W - 0.5, yy / H - 0.5
    m = max(4, int(0.03 * W))
    border = np.zeros((H, W), bool)
    border[:m, :] = True; border[:int(0.7 * H), :m] = True; border[:int(0.7 * H), -m:] = True
    basis = lambda x, y: np.stack([np.ones_like(x), x, y, x * x, y * y, x * y], -1)
    B = basis(xs[border], ys[border]); C = a[border]
    keep = np.linalg.norm(C - np.median(C, 0), axis=1) < 0.08
    for _ in range(2):
        coef, *_ = np.linalg.lstsq(B[keep], C[keep], rcond=None)
        keep = np.linalg.norm(C - B @ coef, axis=1) < 0.05
    field = basis(xs, ys) @ coef

    def connected(core):
        n, lab = cv2.connectedComponents(core.astype(np.uint8), connectivity=4)
        edge = set(np.unique(lab[0, :])) | set(np.unique(lab[:int(0.7 * H), 0])) | set(np.unique(lab[:int(0.7 * H), -1]))
        edge.discard(0)
        return np.isin(lab, list(edge))

    sig = W / 14
    for it in range(4):
        d = np.linalg.norm(a - field, axis=-1)
        core = connected(d < (0.06 if it == 0 else 0.045))
        core = cv2.morphologyEx(core.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
        if it == 3:
            break
        wgt = cv2.GaussianBlur(core.astype(np.float32), (0, 0), sig)
        num = cv2.GaussianBlur(a * core[..., None], (0, 0), sig)
        est = num / np.maximum(wgt[..., None], 1e-4)
        field = np.where(wgt[..., None] > 0.02, est, field)
    conn = cv2.dilate(core.astype(np.uint8), np.ones((5, 5), np.uint8))
    conn = cv2.morphologyEx(conn, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    soft = np.clip((0.085 - d) / (0.085 - 0.03), 0, 1) * conn
    return cv2.GaussianBlur(soft.astype(np.float32), (0, 0), max(1.0, W / 600))


def grade(img_rgb, ref_bg, face_max=112.0):
    bg, face = stats(img_rgb)
    alpha = backdrop_mask(img_rgb)[..., None]
    a = lin(img_rgb.astype(np.float64) / 255.0)
    k_bg = lin(ref_bg / 255.0) / np.maximum(lin(bg / 255.0), 1e-4)
    k_face = (lin(face_max / 255.0) / lin(face / 255.0)) if face > face_max else 1.0
    out = a * (k_face * (1 - alpha) + k_bg * alpha)
    return (srgb(out) * 255.0 + 0.5).astype(np.uint8), alpha[..., 0], {'bg_before': bg.tolist(), 'face_before': face,
                                                                       'k_bg': np.asarray(k_bg).tolist(), 'k_face': float(k_face)}


def main():
    six = {}
    for c in ('green_beret', 'sniper', 'marine', 'sapper', 'driver', 'spy'):
        f = os.path.join(A.six, c, 'idle_256.jpg')
        six[c] = measure(cv2.cvtColor(cv2.imread(f), cv2.COLOR_BGR2RGB))
    ref = {k: float(np.mean([m[k] for m in six.values()])) for k in ('brow', 'chin', 'cx')}
    six_bg = np.mean([stats(cv2.cvtColor(cv2.imread(os.path.join(A.six, c, 'idle_256.jpg')), cv2.COLOR_BGR2RGB))[0] for c in six], 0)
    print('six', {c: {k: round(v, 3) for k, v in m.items()} for c, m in six.items()})
    print('target', {k: round(v, 3) for k, v in ref.items()})
    os.makedirs(A.out, exist_ok=True)
    rep = {'target': ref, 'six': six}
    for spec in A.chars:
        cid, path = spec.split('=')
        img = cv2.cvtColor(cv2.imread(path), cv2.COLOR_BGR2RGB)
        H, W = img.shape[:2]
        m = measure(img)
        brow, chin, cx = m['brow'] * H, m['chin'] * H, m['cx'] * W
        S = (chin - brow) / (ref['chin'] - ref['brow'])          # crop side so the face is as tall as the six's
        S = min(S, H, W)
        y0 = brow - ref['brow'] * S
        x0 = cx - ref['cx'] * S
        x0 = float(np.clip(x0, 0, W - S)); y0 = float(np.clip(y0, 0, H - S))
        crop = img[int(round(y0)):int(round(y0 + S)), int(round(x0)):int(round(x0 + S))]
        crop = cv2.resize(crop, (512, 512), interpolation=cv2.INTER_AREA)
        graded, alpha, g = grade(crop, six_bg)
        cv2.imwrite(os.path.join(A.out, f'{cid}.png'), cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
        cv2.imwrite(os.path.join(A.out, f'{cid}_src_raw.png'), cv2.cvtColor(crop, cv2.COLOR_RGB2BGR))
        cv2.imwrite(os.path.join(A.out, f'{cid}_src.png'), cv2.cvtColor(graded, cv2.COLOR_RGB2BGR))
        cv2.imwrite(os.path.join(A.out, f'{cid}_mask.png'), (alpha * 255).astype(np.uint8))
        chk = measure(graded)
        bg2, face2 = stats(graded)
        g.update({'bg_after': bg2.tolist(), 'face_after': face2, 'six_bg': six_bg.tolist()})
        print(cid, 'grade', {k: (np.round(v, 2).tolist() if isinstance(v, (list, np.ndarray)) else round(v, 2)) for k, v in g.items()})
        rep[cid] = {'src': os.path.abspath(path), 'measure': m, 'crop': [x0, y0, S], 'after': chk, 'grade': g}
        print(cid, 'crop', [round(x0), round(y0), round(S)], 'after', {k: round(v, 3) for k, v in chk.items()})
    json.dump(rep, open(os.path.join(A.out, 'crops.json'), 'w'), indent=1)


main()
