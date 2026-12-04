#!/usr/bin/env python3
"""talk.py - LIGHTS OUT guests' talking portraits in the six's format (docs/talking-portraits.md §2, §9), rendered with
LivePortrait (MIT, KwaiVGI; base + stitching/retargeting weights and its own 203-point landmark model; InsightFace is NOT
used: the source is already a tight head-and-shoulders crop, so the landmark model runs on the whole frame).

The six's pipeline (JoyVASA audio-to-motion + LivePortrait + viseme shapes + blinks) lived in a scratchpad that is gone;
this one drives LivePortrait's retargeting directly from our own timing:
  - lips   : the voice pack's per-line timing json (Kokoro durations -> Oculus visemes) -> a lip-open target per frame,
             coarticulated (attack/release smoothing), closures held for P/B/M
  - eyes   : procedural blinks (2 frames down, 2 held = 80 ms, 3 up), seeded per clip
  - pose   : slow periodic head drift (loops close exactly), speech-coupled nods from the lip envelope
  - pain   : LivePortrait expression units (brows knitted, corners down, lips stretched over clenched teeth) on top of
             the eye / lip retargeting, per-guest presets (PAIN): flinch (the six's envelope from an already-wincing
             first frame + head jerk), "I'm hit!" said through a sustained wince, wounded loop (strained face, laboured
             breathing, one wince), downed still; the pain still is the flinch_1 peak. Both neutral stills smile, so
             without the units every hurt frame smiled (verify-r1)
Outputs per character: <out>/<char>/<clip>_256.{webm,mp4,jpg} + <out>/<char>/frag.json (the manifest entry).

  <portrait venv>/bin/python tools/portraits/guests_lo/talk.py --lp <LivePortrait repo> --weights <weights dir> \
      --voice assets/audio/voice --out <dir> --char tonino=<still_512.png> --char grethe=<still_512.png> [--cpu] [--only idle,yes_sir]
"""
import os, sys, json, math, argparse, hashlib, subprocess, tempfile, shutil
import numpy as np
import cv2

ap = argparse.ArgumentParser()
ap.add_argument('--lp', required=True); ap.add_argument('--weights', required=True); ap.add_argument('--voice', required=True)
ap.add_argument('--out', required=True); ap.add_argument('--char', action='append', required=True)
ap.add_argument('--ffmpeg', default='ffmpeg'); ap.add_argument('--cpu', action='store_true'); ap.add_argument('--only')
ap.add_argument('--lipgain', type=float, default=1.0); ap.add_argument('--preview', action='store_true')
A = ap.parse_args()
sys.path.insert(0, A.lp)
import torch
from src.config.inference_config import InferenceConfig
from src.live_portrait_wrapper import LivePortraitWrapper
from src.utils.camera import get_rotation_matrix
from src.utils.human_landmark_runner import LandmarkRunner
from src.utils.retargeting_utils import calc_eye_close_ratio, calc_lip_close_ratio

FPS = 25
LEAD = 0.35          # lines: the clip starts this long before the voice (manifest 'lead')
PAIN_LEAD = 0.06
LINES = ['yes_sir', 'what_now', 'ready', 'right_away', 'understood', 'on_my_way', 'consider_it_done', 'i_m_hit']
# lip-open targets per Oculus viseme (LivePortrait lip ratio; 0 = closed). Calibrated by eye at 256 px against the six.
VIS_OPEN = {'sil': 0.0, 'PP': 0.0, 'FF': 0.07, 'TH': 0.12, 'DD': 0.17, 'kk': 0.2, 'CH': 0.14, 'SS': 0.09, 'nn': 0.13,
            'RR': 0.17, 'aa': 0.5, 'E': 0.36, 'ih': 0.26, 'oh': 0.42, 'ou': 0.22}
W_ = os.path.join(A.weights, 'liveportrait')
cfg = InferenceConfig()
cfg.checkpoint_F = os.path.join(W_, 'base_models/appearance_feature_extractor.pth')
cfg.checkpoint_M = os.path.join(W_, 'base_models/motion_extractor.pth')
cfg.checkpoint_G = os.path.join(W_, 'base_models/spade_generator.pth')
cfg.checkpoint_W = os.path.join(W_, 'base_models/warping_module.pth')
cfg.checkpoint_S = os.path.join(W_, 'retargeting_models/stitching_retargeting_module.pth')
cfg.flag_force_cpu = A.cpu
cfg.flag_use_half_precision = not A.cpu
LP = LivePortraitWrapper(cfg)
LMK = LandmarkRunner(ckpt_path=os.path.join(W_, 'landmark.onnx'), onnx_provider='cpu')
dev = LP.device


def ease(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- pain (verify-r1 fix, 2026-11-18)
# Both guests' neutral stills smile (Tonino a broad toothy grin, Lark a closed half-smile), so retargeting eyes and lips
# alone kept the smile in every hurt frame. Like the six's pain preset (docs/talking-portraits.md §9.2), the hurt clips
# add LivePortrait expression units: deltas on the 21 implicit keypoints' expression, with the directions of the
# community expression editor's sliders (brow < 0: brows down and together; smile < 0: mouth corners down, cheeks
# released; eee: lips stretched over clenched teeth). Calibrated by eye on both stills at 256 px (pcal sheets in
# commandos-shots/expansion/guests/r5/portraits).
def unit_delta(name, v):
    d = torch.zeros(1, 21, 3, device=dev)

    def add(k, c, x):
        d[0, k, c] += x
    if name == 'smile':
        add(20, 1, -0.01 * v); add(14, 1, -0.02 * v); add(17, 1, 0.0065 * v); add(17, 2, 0.003 * v)
        add(13, 1, -0.00275 * v); add(16, 1, -0.00275 * v); add(3, 1, -0.0035 * v); add(7, 1, -0.0035 * v)
    elif name == 'eee':
        add(20, 2, -0.001 * v); add(20, 1, -0.001 * v); add(14, 1, -0.001 * v)
    elif name == 'brow':
        if v > 0:
            add(1, 1, 0.001 * v); add(2, 1, -0.001 * v)
        else:
            add(1, 0, -0.001 * v); add(2, 0, 0.001 * v); add(1, 1, 0.0003 * v); add(2, 1, -0.0003 * v)
    elif name == 'woo':      # lips pushed forward and together (the editor's 'woo'): undoes a grin's lateral stretch
        add(14, 1, 0.001 * v); add(3, 1, -0.0005 * v); add(7, 1, -0.0005 * v); add(17, 2, -0.0005 * v)
    elif name == 'mouth':    # jaw open (the editor's 'aaa'): an 'ugh' / 'ah' of pain, vertical, not a grin
        add(19, 1, 0.001 * v); add(19, 2, 0.0001 * v); add(17, 1, -0.0001 * v)
    elif name == 'squint':   # lids squeezed with the cheeks pushed up (the editor's 'eyes' < 0, as a positive amount)
        e = -v
        add(11, 1, -0.001 * e); add(13, 1, 0.0003 * e); add(15, 1, -0.001 * e); add(16, 1, 0.0003 * e)
        add(1, 1, -0.00025 * e); add(2, 1, 0.00025 * e)
    else:
        raise ValueError(name)
    return d


# per guest and mode: expression units at full strength, eye = eye-open as a share of the still's, lip = lip-open target
# flinch (verify-r2): r5b bared the teeth ('eee') over the stills' own smiles, so Tonino's flinch read as a grin, and it
# opened at 40 % and settled at 50 %, both of which still smiled. r7 closed the mouth (lips pushed together, corners
# down) - verify-r3: "the flinch portraits read as a pout, not a pain wince". r8: a grimace - lids squeezed hard with the
# cheeks pushed up, brows knitted down, teeth clenched behind lips stretched sideways and the jaw a little open, the
# corners pulled down enough that the stretch never turns into a grin (calibration sheet pcal2, candidate 'f').
PAIN = {
    'tonino': {'flinch': {'brow': -32, 'smile': -1.2, 'eee': 10, 'squint': 18, 'mouth': 6, 'eye': 0.0, 'lip': 0.30, 'grunt_mouth': 8},
               'line': {'brow': -18, 'smile': -1.2, 'eee': 4, 'eye': 0.3},
               'wounded': {'brow': -16, 'smile': -1.3, 'eee': 8, 'eye': 0.42, 'lip': 0.08},
               'downed': {'brow': -12, 'smile': -1.3, 'eee': 6, 'eye': 0.08, 'lip': 0.1}},
    'grethe': {'flinch': {'brow': -32, 'smile': -1.2, 'eee': 10, 'squint': 18, 'mouth': 6, 'eye': 0.0, 'lip': 0.30, 'grunt_mouth': 8},
               'line': {'brow': -18, 'smile': -0.9, 'eee': 3, 'eye': 0.3},
               'wounded': {'brow': -17, 'smile': -1.0, 'eee': 8, 'eye': 0.42, 'lip': 0.07},
               'downed': {'brow': -12, 'smile': -1.0, 'eee': 6, 'eye': 0.08, 'lip': 0.08}},
}
PAIN_VERSION = 'r8'           # part of the hurt clips' keys


def pain_exp(cid, mode, w):
    """expression delta for a pain mode at strength w (0..1)"""
    d = torch.zeros(1, 21, 3, device=dev)
    for n, v in PAIN[cid][mode].items():
        if n not in ('eye', 'lip', 'grunt_mouth'):
            d = d + unit_delta(n, v * w)
    return d


def pain_eye(face, cid, mode, w):
    return face.eye0 * (1.0 - w * (1.0 - PAIN[cid][mode]['eye']))


def env_flinch(n, k0=0, start=0.9, floor=0.78):
    """the six's flinch envelope (0.08 s smoothstep rise, 0.14 s hold, 0.22 s decay), but frame 0 already at `start` and
    the recovery held at `floor` (the six: 32 %): the guests' neutral faces smile, so a hurt clip neither opens nor ends
    on a smile. verify-r2: at 40 % / 50 % Tonino's frame 0 (the poster, and the frame the game seeks to) and his last
    frames still grinned; 90 % / 78 % keep every frame a wince."""
    e = np.zeros(n, np.float32)
    for k in range(n):
        u = (k - k0) / FPS
        if u < 0:
            e[k] = start
        elif u < 0.08:
            e[k] = start + (1 - start) * ease(u / 0.08)
        elif u < 0.22:
            e[k] = 1.0
        elif u < 0.44:
            e[k] = 1.0 - (1.0 - floor) * ease((u - 0.22) / 0.22)
        else:
            e[k] = floor
    return e


class Face:
    def __init__(self, img_rgb):
        self.img = img_rgb
        self.I = LP.prepare_source(img_rgb)
        self.info = LP.get_kp_info(self.I)
        self.f = LP.extract_feature_3d(self.I)
        self.xc = self.info['kp']
        self.xs = LP.transform_keypoint(self.info)
        self.lmk = LMK.run(img_rgb)
        self.eye0 = float(calc_eye_close_ratio(self.lmk[None]).mean())
        self.lip0 = float(calc_lip_close_ratio(self.lmk[None])[0, 0])
        self.pose = [float(self.info[k]) for k in ('pitch', 'yaw', 'roll')]

    def frame(self, dp=0.0, dy=0.0, dr=0.0, eye=None, lip=None, exp_add=None):
        """one frame: pose offsets (deg), eye-open target (None = as the still), lip-open target (None = as the still)"""
        with torch.no_grad():
            p, y, r = self.pose
            R = get_rotation_matrix(torch.tensor([[p + dp]], device=dev), torch.tensor([[y + dy]], device=dev), torch.tensor([[r + dr]], device=dev))
            exp = self.info['exp'] + (exp_add if exp_add is not None else 0)
            t = self.info['t'].clone(); t[..., 2] = 0
            xd = self.info['scale'] * (self.xc @ R + exp) + t
            if eye is not None:
                ce = LP.calc_combined_eye_ratio([[eye]], self.lmk)
                xd = xd + LP.retarget_eye(self.xs, ce)
            if lip is not None:
                cl = LP.calc_combined_lip_ratio([lip], self.lmk)
                xd = xd + LP.retarget_lip(self.xs, cl)
            xd = LP.stitching(self.xs, xd)
            out = LP.warp_decode(self.f, self.xs, xd)['out']
            return LP.parse_output(out)[0]


# ---------------------------------------------------------------- motion curves
def blinks(n, times, base, close=0.0):
    """eye-open per frame: base, with blinks starting at `times` (s): 2 frames down, 2 held (80 ms), 3 up"""
    e = np.full(n, base, np.float32)
    for t0 in times:
        k0 = int(round(t0 * FPS))
        prof = [0.55, 0.15, 0.0, 0.0, 0.25, 0.6, 0.85]
        for j, v in enumerate(prof):
            if 0 <= k0 + j < n:
                e[k0 + j] = min(e[k0 + j], close + (base - close) * v)
    return e


def drift(n, seed, amp=(1.2, 1.8, 0.9), loop=True):
    """slow head drift (pitch, yaw, roll in deg); with loop=True every component is periodic over the clip"""
    rng = np.random.default_rng(seed)
    T = n / FPS
    out = np.zeros((n, 3), np.float32)
    t = np.arange(n) / FPS
    for c in range(3):
        for h in (1, 2, 3):
            f = h / T if loop else rng.uniform(0.12, 0.45)
            out[:, c] += amp[c] / h ** 1.2 * np.sin(2 * math.pi * f * t + rng.uniform(0, 2 * math.pi)) * rng.uniform(0.5, 1.0)
    return out


def lip_track(n, visemes, t0, gain=1.0):
    """lip-open per frame from [[viseme, a, b], ...] (s, voice clock) placed at t0 s into the clip; coarticulated"""
    raw = np.zeros(n, np.float32)
    closure = np.zeros(n, bool)
    for v, a, b in visemes:
        ka, kb = int(math.floor((t0 + a) * FPS)), int(math.ceil((t0 + b) * FPS))
        for k in range(max(0, ka), min(n, kb + 1)):
            raw[k] = max(raw[k], VIS_OPEN.get(v, 0.25) * gain)
            if v == 'PP':
                closure[k] = True
    # attack fast, release slower (the jaw), then P/B/M closures win
    out = np.zeros(n, np.float32); y = 0.0
    for k in range(n):
        tgt = raw[k]
        y += (tgt - y) * (0.75 if tgt > y else 0.45)
        out[k] = 0.0 if closure[k] else y
    return np.convolve(out, [0.2, 0.6, 0.2], mode='same')


def periodic_speech(n, seed):
    """generic speech for talk_loop: syllable-rate opening (4-5 Hz) under phrase envelopes, periodic over the clip"""
    rng = np.random.default_rng(seed)
    t = np.arange(n) / FPS; T = n / FPS
    syl = 0.5 + 0.5 * np.sin(2 * math.pi * round(4.6 * T) / T * t + 0.3)
    env = 0.6 + 0.4 * np.sin(2 * math.pi * 2 / T * t + rng.uniform(0, 6.28))
    gaps = 0.5 + 0.5 * np.tanh(4 * np.sin(2 * math.pi * 3 / T * t + rng.uniform(0, 6.28)) + 2.5)
    return (0.05 + 0.33 * syl * env * gaps).astype(np.float32)


# ---------------------------------------------------------------- encode
def encode(frames, stem, still_only=False):
    os.makedirs(os.path.dirname(stem), exist_ok=True)
    small = [cv2.resize(f, (256, 256), interpolation=cv2.INTER_AREA) for f in frames]
    cv2.imwrite(stem + '.jpg', cv2.cvtColor(small[0], cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
    if still_only:
        return None
    d = tempfile.mkdtemp()
    for i, f in enumerate(small):
        cv2.imwrite(os.path.join(d, f'{i:05d}.png'), cv2.cvtColor(f, cv2.COLOR_RGB2BGR))
    src = ['-framerate', str(FPS), '-i', os.path.join(d, '%05d.png')]
    subprocess.run([A.ffmpeg, '-y', '-loglevel', 'error', *src, '-c:v', 'libvpx-vp9', '-crf', '31', '-b:v', '0', '-row-mt', '1',
                    '-pix_fmt', 'yuv420p', '-an', stem + '.webm'], check=True)
    subprocess.run([A.ffmpeg, '-y', '-loglevel', 'error', *src, '-c:v', 'libx264', '-crf', '23', '-preset', 'slow', '-pix_fmt', 'yuv420p',
                    '-profile:v', 'main', '-movflags', '+faststart', '-an', stem + '.mp4'], check=True)
    shutil.rmtree(d)
    return [round(os.path.getsize(stem + '.webm') / 1024, 1), round(os.path.getsize(stem + '.mp4') / 1024, 1)]


def key_of(*parts):
    return hashlib.sha1(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:16]


def seam(frames):
    """loop seam metrics like the six's manifest: jump between last and first frame vs the median step"""
    a = [f.astype(np.float32) / 255 for f in frames]
    steps = [float(np.abs(a[i + 1] - a[i]).mean()) * 100 for i in range(len(a) - 1)]
    sj = float(np.abs(a[0] - a[-1]).mean()) * 100
    med = float(np.median(steps)) if steps else 1.0
    return round(sj, 3), round(med, 3), round(sj / max(med, 1e-6), 2)


# ---------------------------------------------------------------- jobs
def render(face, P, E, L, extra=None):
    out = []
    for k in range(len(E)):
        ea = extra[k] if extra is not None else None
        out.append(face.frame(float(P[k, 0]), float(P[k, 1]), float(P[k, 2]), float(E[k]), float(L[k]), ea))
    return out


def job_idle(face, cid, seed, wounded=False):
    n = 107                                    # 4.28 s like the six
    if not wounded:
        E = blinks(n, [0.9, 2.95], face.eye0)
        P = drift(n, seed, amp=(0.9, 1.4, 0.7))
        return render(face, P, E, np.zeros(n, np.float32))
    # wounded loop: a strained face held all through (brows knitted, lids heavy, corners down, lips pressed over clenched
    # teeth), 3 laboured breaths per loop (the head rises and dips, the lips part a little on each out-breath) and one
    # small wince at 2.35 s; periodic, so the loop is seamless
    t = np.arange(n) / FPS
    T = n / FPS
    br = 0.5 + 0.5 * np.sin(2 * math.pi * 3 / T * t)
    wince = np.exp(-((t - 2.35) / 0.16) ** 2)
    w = (0.86 + 0.14 * wince).astype(np.float32)
    P = drift(n, seed, amp=(1.2, 0.7, 0.9))
    P[:, 0] += 1.1 * br - 2.5 * wince
    P[:, 2] += 1.5 * wince
    base_lip = PAIN[cid]['wounded']['lip']
    L = (base_lip * w + 0.05 * br).astype(np.float32)
    E = np.array([pain_eye(face, cid, 'wounded', float(w[k])) * (1.0 - 0.45 * float(wince[k])) for k in range(n)], np.float32)
    X = [pain_exp(cid, 'wounded', float(w[k])) for k in range(n)]
    return render(face, P, E, L, X)


def job_line(face, timing, seed, gain, hurt=False, cid=None):
    dur = timing['duration']
    n = int(math.ceil((LEAD + dur + 0.35) * FPS))
    L = lip_track(n, timing.get('visemes', []), LEAD, gain)
    rng = np.random.default_rng(seed)
    E = blinks(n, [LEAD + dur + 0.12] if (rng.random() < 0.6 and not hurt) else [], face.eye0)
    P = drift(n, seed, amp=(0.8, 1.2, 0.6), loop=False)
    # speech-coupled emphasis: a small nod that follows the jaw (stressed syllables)
    env = np.convolve(L, np.ones(5) / 5, mode='same')
    P[:, 0] += 3.0 * env
    if not hurt:
        return render(face, P, E, L)
    # "I'm hit!": he/she is already wincing when the clip opens (it follows the hit's flinch), jerks back at the voice
    # onset, then says it through a sustained wince (62 %); the upper face carries the pain, the mouth units stay
    # moderate so the lips still follow the visemes (the six's 'line' mode)
    k0 = int(LEAD * FPS)
    w = np.zeros(n, np.float32)
    for k in range(n):
        u = (k - k0) / FPS
        if u < -0.04:
            w[k] = 0.7
        elif u < 0.06:
            w[k] = 0.7 + 0.3 * ease((u + 0.04) / 0.1)
        else:
            w[k] = 0.62 + 0.38 * math.exp(-u / 0.3)
        j = math.exp(-max(0.0, u) / 0.35) * min(1.0, max(0.0, (u + 0.04) / 0.06))
        P[k, 0] -= 7.0 * j; P[k, 2] += 4.0 * j
    E = np.array([pain_eye(face, cid, 'line', float(w[k])) for k in range(n)], np.float32)
    X = [pain_exp(cid, 'line', float(w[k])) for k in range(n)]
    return render(face, P, E, L, X)


def job_talk_loop(face, seed):
    n = 116
    L = periodic_speech(n, seed)
    E = blinks(n, [1.7], face.eye0)
    P = drift(n, seed + 1, amp=(1.1, 1.5, 0.7))
    P[:, 0] += 2.5 * np.convolve(L, np.ones(5) / 5, mode='same')
    return render(face, P, E, L)


def job_flinch(face, timing, seed, strength, cid=None, side=None):
    """flinch: the pain grimace (brows knitted, eyes squeezed shut, corners down, lips stretched over clenched teeth)
    with the six's envelope from an already-wincing first frame, plus the head jerk (turned away, chin back, rolled),
    springing back to 32 % by the end; the grunt opens the clenched mouth a little"""
    dur = timing['duration']
    n = max(22, int(math.ceil((PAIN_LEAD + dur + 0.3) * FPS)))
    k0 = int(PAIN_LEAD * FPS)
    rng = np.random.default_rng(seed)
    side = side if side is not None else rng.choice([-1, 1])
    w = env_flinch(n, k0) * strength
    wj = env_flinch(n, k0, start=0.0, floor=0.2) * strength   # the head jerk keeps the six's motion (from rest, back to 20 %)
    grunt = lip_track(n, timing.get('visemes', []), PAIN_LEAD, 0.55)
    P = np.zeros((n, 3), np.float32)
    for k in range(n):
        P[k] = (-6.0 * wj[k], 7.0 * side * wj[k], 3.5 * side * wj[k])
    lip0 = PAIN[cid]['flinch']['lip']
    L = np.clip(lip0 * np.minimum(w, 1.0) + 0.25 * grunt, 0, 0.45).astype(np.float32)
    E = np.array([pain_eye(face, cid, 'flinch', float(min(1.0, w[k]))) for k in range(n)], np.float32)
    gm = PAIN[cid]['flinch'].get('grunt_mouth', 0.0) / max(1e-6, float(grunt.max()) if grunt.max() > 0 else 1.0)
    X = [pain_exp(cid, 'flinch', float(w[k])) + (unit_delta('mouth', gm * float(grunt[k])) if gm else 0) for k in range(n)]
    return render(face, P, E, L, X), int(np.argmax(w))


def main():
    only = set(A.only.split(',')) if A.only else None
    for spec in A.char:
        cid, path = spec.split('=')
        img = cv2.cvtColor(cv2.imread(path), cv2.COLOR_BGR2RGB)
        img = cv2.resize(img, (512, 512), interpolation=cv2.INTER_AREA)
        face = Face(img)
        print(cid, 'eye0', round(face.eye0, 3), 'lip0', round(face.lip0, 3), 'pose', [round(x, 1) for x in face.pose], flush=True)
        od = os.path.join(A.out, cid)
        os.makedirs(od, exist_ok=True)
        frag = {'game_id': cid, 'poster': f'{cid}/idle_{{size}}.jpg', 'lines': {}, 'pain': {}}
        want = lambda name: (only is None or name in only)
        seed0 = int(hashlib.md5(cid.encode()).hexdigest()[:6], 16)
        if want('idle'):
            fr = job_idle(face, cid, seed0)
            kb = encode(fr, f'{od}/idle_256'); sj, med, ratio = seam(fr)
            frag['idle'] = {'clip': f'{cid}/idle_{{size}}', 'key': key_of(cid, 'idle', seed0), 'frames': len(fr), 'seconds': round(len(fr) / FPS, 2),
                            'seam_jump': sj, 'median_step': med, 'seam_ratio': ratio, 'loop': True, 'kb': {'256': kb}}
        if want('talk_loop'):
            fr = job_talk_loop(face, seed0 + 7)
            kb = encode(fr, f'{od}/talk_loop_256'); sj, med, ratio = seam(fr)
            frag['talk_loop'] = {'clip': f'{cid}/talk_loop_{{size}}', 'key': key_of(cid, 'talk_loop', seed0), 'frames': len(fr), 'seconds': round(len(fr) / FPS, 2),
                                 'seam_jump': sj, 'median_step': med, 'seam_ratio': ratio, 'loop': True, 'kb': {'256': kb}}
        for i, rec in enumerate(LINES):
            if not want(rec):
                continue
            ent = None
            for take, sfx in (('primary', ''), ('alt', '_alt')):
                tj = os.path.join(A.voice, cid, take, rec + '.json')
                if not os.path.exists(tj):
                    continue
                tm = json.load(open(tj))
                hurt = rec == 'i_m_hit'
                fr = job_line(face, tm, seed0 + 31 * i + (5 if sfx else 0), A.lipgain, hurt=hurt, cid=cid)
                kb = encode(fr, f'{od}/{rec}{sfx}_256')
                kparts = (cid, rec, take, tm.get('duration')) + ((PAIN_VERSION, PAIN[cid]['line']) if hurt else ())
                e = {'clip': f'{cid}/{rec}{sfx}_{{size}}', 'key': key_of(*kparts), 'frames': len(fr), 'seconds': round(len(fr) / FPS, 2),
                     'lead': LEAD, 'voice_seconds': tm['duration'], 'kb': {'256': kb},
                     'voice': f'../audio/voice/{cid}/{take}/{rec}.ogg', 'voice_m4a': f'../audio/voice/{cid}/{take}/{rec}.m4a'}
                if take == 'primary':
                    e['text'] = tm.get('text', '')
                    ent = e
                elif ent is not None:
                    ent['alt'] = {k: v for k, v in e.items() if k != 'text'}
            if ent:
                frag['lines'][rec] = ent
        if want('pain'):
            fl = []
            for j, (rec, s) in enumerate((('pain_hit_1', 1.0), ('pain_hit_2', 0.8), ('pain_hit_3', 1.15))):
                tj = os.path.join(A.voice, cid, 'pain', rec + '.json')
                if not os.path.exists(tj):
                    continue
                tm = json.load(open(tj))
                fr, pk = job_flinch(face, tm, seed0 + 101 + j, s, cid=cid, side=(1, -1, 1)[j])
                kb = encode(fr, f'{od}/flinch_{j + 1}_256')
                if j == 0:   # the flinch peak doubles as the pain still (the six's reduced-motion stand-in)
                    cv2.imwrite(f'{od}/pain_256.jpg', cv2.cvtColor(cv2.resize(fr[pk], (256, 256), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
                    frag['pain']['still'] = f'{cid}/pain_{{size}}.jpg'
                fl.append({'clip': f'{cid}/flinch_{j + 1}_{{size}}', 'key': key_of(cid, rec, s, PAIN_VERSION, PAIN[cid]['flinch']), 'frames': len(fr), 'seconds': round(len(fr) / FPS, 2),
                           'rec': rec, 'lead': PAIN_LEAD, 'voice_seconds': tm['duration'], 'kb': {'256': kb},
                           'voice': f'../audio/voice/{cid}/pain/{rec}.ogg', 'voice_m4a': f'../audio/voice/{cid}/pain/{rec}.m4a'})
            frag['pain']['flinch'] = fl
            fr = job_idle(face, cid, seed0 + 13, wounded=True)
            kb = encode(fr, f'{od}/wounded_256'); sj, med, ratio = seam(fr)
            frag['pain']['wounded'] = {'clip': f'{cid}/wounded_{{size}}', 'key': key_of(cid, 'wounded', PAIN_VERSION, PAIN[cid]['wounded']), 'frames': len(fr), 'seconds': round(len(fr) / FPS, 2),
                                       'seam_jump': sj, 'median_step': med, 'seam_ratio': ratio, 'loop': True, 'kb': {'256': kb}}
            # downed: slumped and tilted, eyes almost shut, the pain held (brows knitted, corners down, teeth set)
            dn = face.frame(dp=6.0, dy=-3.0, dr=7.0, eye=pain_eye(face, cid, 'downed', 1.0), lip=PAIN[cid]['downed']['lip'],
                            exp_add=pain_exp(cid, 'downed', 1.0))
            encode([dn], f'{od}/downed_256', still_only=True)
            frag['pain']['downed'] = f'{cid}/downed_{{size}}.jpg'
            frag['pain']['downed_key'] = key_of(cid, 'downed', PAIN_VERSION, PAIN[cid]['downed'])
        prev = os.path.join(od, 'frag.json')
        if os.path.exists(prev) and only is not None:   # partial re-render: merge into the previous fragment
            old = json.load(open(prev))
            for k, v in frag.items():
                if isinstance(v, dict) and isinstance(old.get(k), dict):
                    old[k].update(v)
                else:
                    old[k] = v
            frag = old
        json.dump(frag, open(prev, 'w'), indent=1)
        print('wrote', prev, flush=True)


main()
