# uniform.py - parametric period garments built as body shells (shell.py). Presets live in outfits.py.
import bpy, bmesh, math
from mathutils import Vector
from common import *
from shell import make_shell, ring_convexify, centroid, slice_convexify
import shell as _shell
import materials as MT

TORSO = {'pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'}
UPPER = {'upperarm_l', 'upperarm_r'}
LOWER = {'lowerarm_l', 'lowerarm_r'}
THIGH = {'thigh_l', 'thigh_r'}
CALF = {'calf_l', 'calf_r'}
FOOT = {'foot_l', 'foot_r', 'ball_l', 'ball_r'}


def lin(c):
    return tuple(x ** 2.2 for x in c)


def levels(ctx):
    m = ctx.m
    H = m['height']
    L = dict(m)
    L['waist_z'] = m['belt_z']
    L['hip_z'] = m['crotch_z'] + 0.04
    L['thigh_z'] = m['crotch_z'] - 0.16 * H / 1.8
    L['knee_top_z'] = m['knee_z'] + 0.05
    L['shorts_z'] = m['crotch_z'] - 0.12 * H / 1.8
    L['jack_z'] = m['knee_z'] - 0.10 * H / 1.8        # Marschstiefel shaft top
    L['riding_z'] = m['knee_z'] + 0.02                # officer riding boots (just below the knee pit)
    L['ankle_top_z'] = m['ankle_z'] + 0.05            # ammo boots
    L['gaiter_z'] = m['ankle_z'] + 0.13
    L['lace_high_z'] = m['ankle_z'] + 0.12            # DAK canvas/leather lace-ups
    L['collar_z'] = m['neck_base_z'] + 0.055
    L['chest_z'] = ctx.bone['spine_03'][0].z
    return L


def top(ctx, name, mat, hem='hip', sleeves='long', collar='stand', ease=0.014, flare=0.004, flare_frac=0.07, skirt_ease=0.012, open_v=False, target=2000, v_slope=0.38, v_w=0.016, v_z=0.02, inset_v=None, outer_v=(0.016, 0.38, 0.02), collar_dz=0.0, hem_dz=0.0, dense=None, sym=False):
    L = levels(ctx)
    hem_z = L[{'waist': 'waist_z', 'hip': 'hip_z', 'thigh': 'thigh_z', 'knee': 'knee_top_z'}[hem]] + hem_dz   # hem_dz: guests (a jumper outgrown: +)
    belt = L['belt_z']
    hand = {s: ctx.bone['hand_' + s][0] for s in 'lr'}
    sho = {s: ctx.bone['upperarm_' + s][0] for s in 'lr'}
    elbow = {s: ctx.bone['lowerarm_' + s][0] for s in 'lr'}
    collar_z = L['collar_z'] - (0.015 if collar == 'stand' else 0) if collar in ('stand', 'roll', 'hood') else L['neck_base_z'] - 0.01
    chest = L['chest_z']
    collar_z += collar_dz

    def vshape(c, w, sl, z0, grow=0.0):
        # LIGHTS OUT clean edges: an inner layer reaches further below the outer V (the V's trim planes open a small
        # notch under its bottom; r4 showed the inside of the jacket there as a black square)
        down = grow * (2.5 if _shell.CLEAN_EDGES else 1.0)
        dz = c.z - (chest + z0)
        if _shell.CLEAN_EDGES:
            dz = max(0.0, dz)
        return c.y < -0.03 and c.z > chest + z0 - down and abs(c.x) < w + grow + dz * sl

    def in_v(c):   # open collar V (officer tunic / civilian jacket / waistcoat): front, above the chest
        if not open_v:
            return False
        if _shell.CLEAN_EDGES:
            # clean edges: only faces well inside the V go; the ones the V line runs through stay for the trim planes
            # to cut straight (r5 close-ups: dropping every face whose centre fell inside left a staircase of notches
            # outside the line that the planes could not fill - the jagged slipover and jacket V edges)
            dz = c.z - (chest + v_z)
            return c.y < -0.03 and dz > 0.0 and abs(c.x) < v_w + dz * v_slope - 0.012
        return vshape(c, v_w, v_slope, v_z)

    def pred(c, d, idx):
        if inset_v is not None:   # inner layer (shirt/waistcoat): only what shows through the outer garment's V + collar
            if d == 'neck_01':
                # only above the outer neckline (no z-fight). Clean edges: neck-weighted faces run on 3 cm down the neck
                # base like the torso band below - r5 close-ups: where they stopped 1.5 cm down, slits opened between
                # them and the torso band and showed the inside of the blouse as two dark chevrons on Lark's collar
                lo = 0.03 if _shell.CLEAN_EDGES else 0.015
                if collar == 'none':
                    # r8 (no collar: Lark's blouse and slipover inside the coat's V): the neck's faces inside the V stay
                    # so the neckline plane cuts the layer's top in one straight line (without them its top edge was the
                    # torso / neck face boundary, a row of square notches across the V)
                    return _shell.CLEAN_EDGES and c.z < collar_z + 0.02 and vshape(c, *outer_v, grow=inset_v) and not in_v(c)
                return L['neck_base_z'] - lo < c.z < collar_z + 0.02
            # LIGHTS OUT (clean edges, verify-r1 "spiky collar"): the collar band carries on 3 cm down the torso so its
            # per-face (stair-stepped) lower edge lies under the outer garment's neckline instead of just above it
            if _shell.CLEAN_EDGES and collar != 'none' and c.z > L['neck_base_z'] - 0.03 and (d in TORSO or d.startswith('clavicle')):
                return True
            return vshape(c, *outer_v, grow=inset_v) and not in_v(c)
        if in_v(c):
            return False
        if d in TORSO or d in THIGH:
            return c.z > hem_z - 0.03
        if d == 'neck_01':
            return c.z < collar_z + 0.02
        side = d[-1]
        if d in UPPER:
            if sleeves == 'none':
                return (c - sho[side]).length < 0.075
            if sleeves == 'short':
                return (c - sho[side]).length < 0.18
            return True
        if d in LOWER:
            if sleeves == 'long':
                return (c - hand[side]).length > 0.012
            if sleeves == 'rolled':
                return (c - elbow[side]).length < 0.06
        return False

    def off(co, d):
        e = ease
        if d in UPPER or d in LOWER:
            e = ease * 0.9
        if d == 'neck_01':
            e = ease * (1.5 if collar == 'roll' else 1.25)
        if co.z < belt and hem_z < belt:
            e += flare * min(1.0, (belt - co.z) / max(0.05, belt - hem_z))
        return e

    def shape(bm, ctx_, oi):
        # skirt drapes straight down from the belt line: radius(θ, z) >= belt radius(θ) * (1 + flare_frac * t)
        tv = [v for v in bm.verts if (ctx.dom[v[oi]] in TORSO or ctx.dom[v[oi]] in THIGH)]
        band = [v for v in tv if abs(v.co.z - belt) < 0.012]
        if not band or hem_z >= belt:
            return
        cy = sum(v.co.y for v in band) / len(band)
        NB = 36
        rb = [0.0] * NB
        for v in band:
            a = math.atan2(v.co.x, v.co.y - cy); k = int((a + math.pi) / (2 * math.pi) * NB) % NB
            rb[k] = max(rb[k], math.hypot(v.co.x, v.co.y - cy))
        for k in range(NB):   # fill empty bins
            if rb[k] == 0:
                rb[k] = max(rb[(k - 1) % NB], rb[(k + 1) % NB])
        rb = [(rb[(k - 1) % NB] + 2 * rb[k] + rb[(k + 1) % NB]) / 4 for k in range(NB)]
        for v in tv:
            if v.co.z >= belt:
                continue
            t = min(1.0, (belt - v.co.z) / max(0.05, belt - hem_z))
            a = math.atan2(v.co.x, v.co.y - cy)
            f = (a + math.pi) / (2 * math.pi) * NB - 0.5
            k0 = int(math.floor(f)) % NB; k1 = (k0 + 1) % NB; w = f - math.floor(f)
            R = (rb[k0] * (1 - w) + rb[k1] * w) * (1 + flare_frac * t) + skirt_ease * t
            r = math.hypot(v.co.x, v.co.y - cy)
            if r < R and r > 1e-6:
                s_ = R / r
                v.co.x *= s_; v.co.y = cy + (v.co.y - cy) * s_

    cuts = [((0, 0, hem_z), (0, 0, -1)), ((0, 0, collar_z), (0, 0, 1))]
    for s_ in 'lr':
        if sleeves == 'long':
            a = ctx.bone['lowerarm_' + s_][0]; b = hand[s_]; d = (b - a).normalized()
            cuts.append((tuple(b - d * 0.03), tuple(d)))
        else:   # clean armhole / short or rolled sleeve edge: plane across the arm
            a = sho[s_]; b = elbow[s_]; d = (b - a).normalized()
            k = {'none': 0.035, 'short': 0.14, 'rolled': 0.34}[sleeves]
            if sleeves == 'rolled':
                a = elbow[s_]; b = hand[s_]; d = (b - a).normalized(); k = 0.05
            side = 1 if s_ == 'l' else -1
            def sel(c, a=a, d=d, side=side):
                t = (c - a).dot(d)
                return t > -0.01 and (c - a - d * t).length < 0.085 and c.x * side > abs(a.x) - 0.03
            cuts.append((tuple(a + d * k), tuple(d), sel))
    if open_v and (inset_v is None or _shell.CLEAN_EDGES):   # clean straight V edges (guests group): one slanted plane per side
        # (LIGHTS OUT clean edges: inner layers too - the slipover's V was a per-face staircase inside the coat's V)
        zc = chest + v_z
        ymax = 0.02 if _shell.CLEAN_EDGES else -0.02
        for sgn in (1, -1):
            n = Vector((-sgn, 0.0, v_slope)).normalized()
            cuts.append(((sgn * v_w, 0.0, zc), tuple(n), (lambda c, sgn=sgn, zc=zc, ymax=ymax: c.y < ymax and sgn * c.x > -0.004 and c.z > zc + 0.004), 'trim'))
    # clean edges, a collar under an outer garment: the band round the neck keeps its density through the decimation.
    # Brought down to a few long chords it cut inside the curve of the neck and the skin showed through it as brown
    # triangles on Lark's blouse collar (r6 close-ups, raycast in the posed game mesh)
    keep = (lambda co: co.z > L['neck_base_z'] - 0.012) if (_shell.CLEAN_EDGES and inset_v is not None and collar != 'none') else None
    o = make_shell(ctx, name, pred, offset_fn=off, smooth=10, shape_fn=shape, mat=mat, target_tris=target,
                   cover_pred=lambda c: True, cuts=cuts, keep_pred=keep, dense_fn=dense, sym=sym)
    o['garment'] = 'top'
    return o


def legs(ctx, name, mat, bottom='boot', style='trousers', ease=0.014, top_z=None, target=1100, low_z=None, flare=0.006, top_drop=0.0):
    L = levels(ctx)
    upper = top_z if top_z is not None else L['hip_z'] + 0.06
    low = {'boot': L['jack_z'] - 0.04, 'ankle': L['ankle_top_z'] - 0.01, 'gaiter': L['gaiter_z'] - 0.03,
           'riding': L['riding_z'] - 0.04, 'shorts': L['shorts_z'], 'shoe': L['ankle_z'] + 0.02, 'lace_high': L['lace_high_z'] - 0.03}[bottom]
    if low_z is not None:   # explicit hem height (guests: a boy's short trousers a hand above the knee)
        low = low_z
    knee = L['knee_z']

    over_foot = low_z is not None and low_z < L['ankle_z'] + 0.01   # guests r10: a hem down over the shoe's collar

    def pred(c, d, idx):
        if d in TORSO:
            return c.z < upper + 0.02 and c.z > low
        if d in THIGH or d in CALF:
            return low - 0.02 < c.z < upper
        if over_foot and d in FOOT:
            return c.z > low - 0.02
        return False

    def off(co, d):
        e = ease
        if style == 'breeches' and d in THIGH:   # riding breeches: flared thighs
            t = max(0.0, 1 - abs(co.z - (knee + 0.22)) / 0.2)
            side = 1 if co.x > 0 else -1
            return e + 0.035 * t
        if bottom in ('gaiter', 'boot', 'lace_high') and co.z < low + 0.06:   # bloused into the boot/gaiter
            e += 0.008
        if over_foot and co.z < low + 0.05:   # guests r10: the hem breaks over the shoe (a little wider at the bottom)
            e += flare * (1.0 - max(0.0, co.z - low) / 0.05)
        return e

    # r23 (top_drop, guests: the aux's stockings): the top edge tilted down toward the front of the thighs by `top_drop`
    # at 7 cm in front of the body's axis (the back keeps `upper`) - the run's hip flexion swung the front of a level top
    # up under the jacket's peplum and through it (a tan shard on the jacket at run 0.4-0.45, 14 mm through), while the
    # back and sides of the thigh, which the crouch and the squat bare, keep their full height
    _tl = math.hypot(top_drop / 0.07, 1.0)
    top_n = (0.0, -top_drop / 0.07 / _tl, 1.0 / _tl) if top_drop > 0 else (0, 0, 1)
    o = make_shell(ctx, name, pred, offset_fn=off, smooth=8, mat=mat, target_tris=target, cuts=[((0, 0, low), (0, 0, -1)), ((0, 0, upper), top_n)])
    o['garment'] = 'legs'
    return o


def _side_key(ctx, side):
    """'l' or 'r': the bone suffix of the foot on the +x (side 1) or -x (side -1) half of the body"""
    return 'l' if ctx.bone['foot_l'][0].x * side > 0 else 'r'


def shoe_last(ctx, foot, side, last, bm=None):
    """LIGHTS OUT guests r10 (verify-r5 #7/#22: the toes showed through the leather, a toe-sock): the foot shell made into
    a shoe last before the cloth smoothing - convex across the foot (slices along y), from above (slices along z: one
    rounded front instead of five toes) and from the side (slices along x: no toe knuckles on top), a toe box `toe_room`
    in front of the toes, rounded again, and a welt along the sole (`welt` out from the foot's own centre line)"""
    if not foot:
        return
    fs = set(foot)

    def convex():
        slice_convexify(foot, axis=1, step=0.010, amount=1.0, grow=0.001)
        slice_convexify(foot, axis=2, step=0.008, amount=1.0, grow=0.0005)
        slice_convexify(foot, axis=0, step=0.010, amount=1.0, grow=0.0005)

    def relax():   # (make_shell does not smooth the foot: its smoothing + push-out shrink-wrapped the shell onto the toes)
        import bmesh as _bm
        inner = [v for v in foot if not v.is_boundary and all(e.other_vert(v) in fs for e in v.link_edges)]
        if inner:
            _bm.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for _ in range(last.get('iters', 3)):
        convex()
    k = _side_key(ctx, side)
    ball_y = ctx.bone['ball_' + k][0].y
    tip_y = min(v.co.y for v in foot)
    room = last.get('toe_room', 0.008)
    for v in foot:
        if v.co.y < ball_y:
            t = min(1.0, (ball_y - v.co.y) / max(1e-6, ball_y - tip_y))
            v.co.y -= room * t * t * (3 - 2 * t)
            if v.co.z > 0.02:   # the toe box stands a little over the toes (its cap is not pressed onto them)
                v.co.z += last.get('toe_lift', 0.003) * t
    for _ in range(last.get('relax', 4)):   # smooth and convex again: a rounded last, no slice ridges
        if bm is not None:
            relax()
        convex()
    welt, sole_h = last.get('welt', 0.0025), last.get('sole_h', 0.012)
    if welt:
        bins = {}
        for v in foot:
            bins.setdefault(int(math.floor(v.co.y / 0.01)), []).append(v)
        for vs in bins.values():
            cx = sum(v.co.x for v in vs) / len(vs)
            for v in vs:
                if v.co.z < sole_h:
                    f = 1.0 - max(0.0, v.co.z) / sole_h
                    v.co.x += (1 if v.co.x > cx else -1) * welt * f


def boots(ctx, name, mat, style='jack', target=720, extra=0.0, last=None):
    """extra: added shell offset in metres (guests: a boy in cast-off army boots two sizes too big)
    last: guests r10 - a shoe last instead of the foot's own shape (shoe_last)"""
    L = levels(ctx)
    top_z = {'jack': L['jack_z'], 'riding': L['riding_z'], 'ankle': L['ankle_top_z'], 'lace_high': L['lace_high_z'],
             'shoe': L['ankle_z'] + 0.015, 'flippers': L['ankle_z'] + 0.03}[style]
    ank = L['ankle_z']

    def pred(c, d, idx):
        if d in FOOT:
            return True
        if d in CALF:
            return c.z < top_z + 0.02
        return False

    def off(co, d):
        e = (0.006 if style in ('jack', 'riding') else 0.007) + extra
        if co.z > top_z - 0.03 and style in ('jack', 'riding'):
            e += 0.006   # shaft opening flares slightly
        return e

    def shape(bm, ctx_, oi):
        for side in (1, -1):
            foot = [v for v in bm.verts if v.co.x * side > 0 and v.co.z < ank + 0.04]
            if last:
                shoe_last(ctx, [v for v in bm.verts if v.co.x * side > 0 and v.co.z < ank + last.get('foot_top', -0.004)], side, last, bm=bm)
            else:
                slice_convexify(foot, axis=1, step=0.012, amount=1.0, grow=0.002)
        shaft = [v for v in bm.verts if v.co.z > ank + 0.03]
        for side in (1, -1):
            vs = [v for v in shaft if v.co.x * side > 0]
            if vs:
                ring_convexify(bm, vs, centroid, amount=0.85 if style in ('jack', 'riding') else 0.5)
        for v in bm.verts:   # flat sole + welt
            if v.co.z < 0.018:
                v.co.z = max(v.co.z, -0.004) if v.co.z > 0.004 else -0.004
        if style == 'flippers':
            for v in bm.verts:
                if v.co.z < 0.03 and v.co.y < ctx.bone['ball_l'][0].y + 0.02:
                    v.co.y -= 0.22 * min(1, (ctx.bone['ball_l'][0].y + 0.02 - v.co.y) / 0.08)
                    v.co.z = max(0.0, v.co.z * 0.3)

    sp = (lambda co, d: co.z >= ank + last.get('foot_top', -0.004) + 0.006) if last else None
    o = make_shell(ctx, name, pred, offset_fn=off, smooth=12, shape_fn=shape, mat=mat, target_tris=target, min_off=0.005, cuts=[((0, 0, top_z), (0, 0, 1))],
                   smooth_pred=sp)
    o['garment'] = 'boots'
    return o


def gaiters(ctx, name, mat, target=300):
    L = levels(ctx)
    lo, hi = L['ankle_top_z'] - 0.03, L['gaiter_z']

    def pred(c, d, idx):
        return d in CALF and lo - 0.02 < c.z < hi + 0.02

    def shape(bm, ctx_, oi):
        for side in (1, -1):
            vs = [v for v in bm.verts if v.co.x * side > 0]
            if vs:
                ring_convexify(bm, vs, centroid, amount=0.9)

    o = make_shell(ctx, name, pred, offset=0.016, smooth=3, shape_fn=shape, mat=mat, target_tris=target, cuts=[((0, 0, lo), (0, 0, -1)), ((0, 0, hi), (0, 0, 1))])
    o['garment'] = 'gaiters'
    return o


def fullsuit(ctx, name, mat, target=4200, hood=True):
    """diver's rubber suit: everything but face and hands, tight."""
    L = levels(ctx)
    hand = {s: ctx.bone['hand_' + s][0] for s in 'lr'}
    eye_z = ctx.m['eye_top_z']

    def pred(c, d, idx):
        if d in ('hand_l', 'hand_r') or d.startswith(('index', 'middle', 'ring', 'pinky', 'thumb')):
            return False
        if d in LOWER:
            return (c - hand[d[-1]]).length > 0.03
        if d == 'head':
            if not hood:
                return False
            # hood: everything except the face oval
            face = c.y < ctx.m['skull_center'][1] - 0.02 and c.z < eye_z + 0.045 and c.z > ctx.m['head_z'] - 0.03 and abs(c.x) < 0.062
            return not face
        return True

    o = make_shell(ctx, name, pred, offset=0.0035, smooth=2, mat=mat, target_tris=target, min_off=0.002)
    o['garment'] = 'fullsuit'
    return o
