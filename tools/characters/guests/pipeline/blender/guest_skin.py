# guest_skin.py - guest face/skin extras (bible §6: prisoners have dirt + bruise decals at ~50 %, McRae freckles + sunburnt
# nose, Gilbert grey walrus moustache, McRae pencil moustache).
# 'masks3' colour attribute: R = bruise, G = sunburn (nose, cheekbones, forehead), B = dirt, A = freckle region.
import math, random, os
from mathutils import Vector
from common import *
import materials as MT
from uniform import lin
from shell import make_shell
import skin as SK

BRUISE_AT = {   # offsets from the eye centre (x mirrored by side), metres
    'cheek_l': (1, 0.018, 0.0, -0.03, 0.02), 'cheek_r': (-1, 0.018, 0.0, -0.03, 0.02),
    'brow_l': (1, 0.012, -0.004, 0.022, 0.014), 'brow_r': (-1, 0.012, -0.004, 0.022, 0.014),
    'eye_l': (1, 0.004, 0.004, -0.006, 0.018), 'eye_r': (-1, 0.004, 0.004, -0.006, 0.018),
    'jaw_l': (1, 0.03, 0.03, -0.075, 0.022), 'jaw_r': (-1, 0.03, 0.03, -0.075, 0.022),
    'lip': (0, 0.0, -0.005, -0.07, 0.01)}


def masks3(ctx, spec):
    sk = spec.get('skin', {})
    if not (sk.get('bruises') or sk.get('sunburn') or sk.get('dirt') or sk.get('freckles')):
        return
    h, m = ctx.human, ctx.m
    legs_dirt = sk.get('legs_dirt', 0.0)     # bare legs (Tonino): street dust, thickest at the ankles, patchy on the knees
    knee_z, ank_z = m['knee_z'], m.get('ankle_z', 0.08)
    me = h.data
    el, er = Vector(m['eye_l']), Vector(m['eye_r'])
    eye_z = (el.z + er.z) / 2
    front = m['eye_front_y']
    ex = abs(el.x)
    rnd = random.Random(sk.get('seed', 7))
    dirt_c = [(Vector((rnd.uniform(-0.07, 0.07), front + rnd.uniform(0.0, 0.05), eye_z + rnd.uniform(-0.09, 0.05))), rnd.uniform(0.02, 0.04)) for _ in range(5)]
    attr = me.color_attributes.get('masks3') or me.color_attributes.new('masks3', 'FLOAT_COLOR', 'POINT')
    bz = []
    for b in sk.get('bruises', []):
        s, dx, dy, dz, r = BRUISE_AT[b]
        bz.append((Vector((s * ex + s * dx if s else 0.0, front + 0.01 + dy, eye_z + dz)), r))
    for v in me.vertices:
        c = v.co
        d = ctx.dom[v.index]
        br = 0.0
        if d in ('head', 'neck_01'):
            for p, r in bz:
                br = max(br, max(0.0, 1 - (c - p).length / r) ** 0.7)
        sb = 0.0
        fr = 0.0
        if d == 'head' and c.y < front + 0.03:
            dn = (c - Vector((0, front - 0.028, eye_z - 0.022))).length    # nose bridge + tip
            sb = max(0.0, 1 - dn / 0.03)
            for e in (el, er):
                sb = max(sb, 0.7 * max(0.0, 1 - (c - Vector((e.x * 1.35, e.y, e.z - 0.028))).length / 0.028))
            if c.z > eye_z + 0.03:
                sb = max(sb, 0.35 * min(1.0, (c.z - eye_z - 0.03) / 0.02))
            fr = 1.0 if eye_z - 0.05 < c.z < eye_z + 0.02 else 0.3
        if d.startswith('lowerarm') or d.startswith('hand'):
            fr = 0.6
        dt = 0.0
        if d in ('head', 'neck_01'):
            for p, r in dirt_c:
                dt = max(dt, max(0.0, 1 - (c - p).length / r))
        elif d.startswith('hand') or d.startswith('lowerarm'):
            dt = 0.7
        elif legs_dirt and (d.startswith('calf') or d.startswith('foot') or (d.startswith('thigh') and c.z < knee_z + 0.08)):
            f = max(0.0, min(1.0, (knee_z + 0.08 - c.z) / max(0.05, knee_z + 0.08 - ank_z)))
            dt = legs_dirt * (0.45 + 0.55 * f)
        attr.data[v.index].color = (br, sb, dt, fr)


def tweak_skin_g(human, spec):
    sk = spec.get('skin', {})
    if not (sk.get('bruises') or sk.get('sunburn') or sk.get('dirt') or sk.get('freckles') or sk.get('mottle') or sk.get('pores')):
        return
    for mat in human.data.materials:
        if not mat or mat.get('kind') != 'skin':
            continue
        nt = mat.node_tree
        p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        cur = p.inputs['Base Color'].links[0].from_socket
        at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'masks3'
        sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(at.outputs['Color'], sep.inputs['Color'])
        tc = nt.nodes.new('ShaderNodeTexCoord')

        def noise(scale, lo, hi, detail=3):
            nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail
            nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
            mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = lo; mr.inputs['From Max'].default_value = hi
            nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
            return mr.outputs[0]

        def mul(a, b):
            n = nt.nodes.new('ShaderNodeMath'); n.operation = 'MULTIPLY'
            for i, x in enumerate((a, b)):
                if isinstance(x, (int, float)):
                    n.inputs[i].default_value = x
                else:
                    nt.links.new(x, n.inputs[i])
            return n.outputs[0]

        def mix(fac, col, blend='MIX'):
            nonlocal cur
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = blend
            nt.links.new(fac, mx.inputs['Factor']); nt.links.new(cur, mx.inputs['A']); mx.inputs['B'].default_value = (*col, 1)
            cur = mx.outputs['Result']
        if sk.get('mottle'):
            # r12 (verify-r7 #6: "faces smooth, mannequin-like"): living skin is never one flat tone - blotches of a
            # warmer and a paler tone a centimetre or so across, and finer ones on them, baked into the atlas
            mix(mul(noise(85.0, 0.38, 0.66, 3), sk['mottle']), lin((0.86, 0.60, 0.52)), 'MULTIPLY')
            mix(mul(noise(260.0, 0.45, 0.70, 2), sk['mottle'] * 0.8), lin((1.0, 0.93, 0.86)), 'MIX')
        if sk.get('pores'):
            # and a fine relief (pores and lines) as a bump, carried by the baked normal map
            nzp = nt.nodes.new('ShaderNodeTexNoise'); nzp.inputs['Scale'].default_value = 900.0; nzp.inputs['Detail'].default_value = 2
            nt.links.new(tc.outputs['Object'], nzp.inputs['Vector'])
            bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = sk['pores']; bp.inputs['Distance'].default_value = 0.0004
            nt.links.new(nzp.outputs['Fac'], bp.inputs['Height'])
            nl = p.inputs['Normal'].links
            if nl:
                nt.links.new(nl[0].from_socket, bp.inputs['Normal'])
            nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
        if sk.get('sunburn'):
            mix(mul(sep.outputs['Green'], sk['sunburn']), lin((1.0, 0.66, 0.58)), 'MULTIPLY')
        if sk.get('freckles'):
            mix(mul(mul(at.outputs['Alpha'], noise(420.0, 0.6, 0.68, 2)), sk['freckles']), lin((0.62, 0.38, 0.24)), 'MULTIPLY')
        if sk.get('dirt'):
            mix(mul(mul(sep.outputs['Blue'], noise(40.0, 0.35, 0.65, 4)), sk['dirt']), lin((0.62, 0.55, 0.46)), 'MULTIPLY')
        if sk.get('bruises'):
            f = mul(sep.outputs['Red'], noise(70.0, 0.25, 0.6, 3))
            mix(mul(f, 0.85), lin((0.72, 0.50, 0.58)), 'MULTIPLY')    # purple-brown core
            mix(mul(sep.outputs['Red'], 0.25), lin((0.92, 0.86, 0.55)), 'MULTIPLY')   # yellowing halo
        nt.links.new(cur, p.inputs['Base Color'])


_orig_fh = SK.facial_hair


def facial_hair(ctx, spec):
    fh = spec.get('facial_hair', 'none')
    if fh not in ('pencil', 'walrus'):
        return _orig_fh(ctx, spec)
    m = ctx.m
    el, er = Vector(m['eye_l']), Vector(m['eye_r'])
    eye_z = (el.z + er.z) / 2
    nose_bot = eye_z - 0.043
    mouth_z = eye_z - 0.068 + spec.get('mouth_dz', 0.0)
    front = m['eye_front_y']
    hc = spec.get('facial_hair_color', spec.get('hair', {}).get('color', (0.2, 0.15, 0.1)))
    k_ = max(1.25, 0.30 / max(1e-3, max(hc)))
    col = lin([min(1.0, c * k_) for c in hc])
    lips = set()
    g = ctx.human.vertex_groups.get('lips')
    if g:
        lips = set(v.index for v in ctx.human.data.vertices if any(x.group == g.index and x.weight > 0.3 for x in v.groups))

    def pred(c, d, idx):
        if d not in ('head',) or c.y > front + 0.03:
            return False
        if fh == 'pencil':   # thin trimmed line along the upper lip edge, wide (never a block under the nose)
            return mouth_z + 0.004 < c.z < mouth_z + 0.012 and abs(c.x) < 0.027 - 0.4 * (c.z - mouth_z - 0.004) and not any(i in lips for i in idx)
        # walrus: heavy, droops over the upper lip and past the mouth corners
        t = max(0.0, min(1.0, (c.z - (mouth_z - 0.014)) / max(0.005, nose_bot + 0.004 - (mouth_z - 0.014))))
        half_w = 0.042 - 0.016 * t
        return mouth_z - 0.014 < c.z < nose_bot + 0.004 and abs(c.x) < half_w and (c.z > mouth_z or abs(c.x) > 0.02)

    def off(co, d):
        if fh == 'pencil':
            return 0.0012
        return 0.003 + 0.006 * max(0.0, 1 - abs(co.x) / 0.045)

    mat = MT.fabric('facial_hair', col, kind='wool', rough=0.8, contrast=0.6, dirt=0.0)
    return make_shell(ctx, 'facial_hair', pred, offset_fn=off, smooth=2, mat=mat, rim=0, cover=False, target_tris=220 if fh == 'walrus' else 120, min_off=0.0006)


SK.facial_hair = facial_hair


_orig_hcb = SK.hair_cap_b


def hair_cap_b(ctx, spec):
    """spec.hair.lower (m): bring the front hairline DOWN the forehead (MakeHuman's scalp group sits high on some heads)."""
    hs = spec.get('hair', {})
    low = hs.get('lower', 0.0)
    g = ctx.human.vertex_groups.get('scalp')
    if low and g:
        V = ctx.human.data.vertices
        m = ctx.m
        yc = m['skull_center'][1]
        sc = [v for v in V if any(x.group == g.index and x.weight > 0.5 for x in v.groups)]
        bins = {}
        for v in sc:
            if v.co.y < yc:
                k = int(round(v.co.x / 0.006))
                bins[k] = min(bins.get(k, 9.0), v.co.z)
        add = []
        scs = set(v.index for v in sc)
        for v in V:
            if v.index in scs or ctx.dom[v.index] != 'head' or v.co.y > yc:
                continue
            k = int(round(v.co.x / 0.006))
            if k in bins and v.co.z > bins[k] - low and v.co.z > m['brow_top_z'] + hs.get('fringe_min', 0.028):
                add.append(v.index)
        g.add(add, 1.0, 'REPLACE')
        log(f'hairline lowered: +{len(add)} scalp verts')
    st = hs.get('style')
    if st == 'mop':
        return hair_mop(ctx, spec)
    if st == 'rolled':
        return hair_rolled(ctx, spec)
    return _orig_hcb(ctx, spec)


SK.hair_cap_b = hair_cap_b


# ---------------------------------------------------------------------------------------------------------------
# LIGHTS OUT guests (Tonino, Grethe): hair styles 'mop' and 'rolled', masks4 (R natural lip tint, G healed scrapes)
# ---------------------------------------------------------------------------------------------------------------
from mathutils import noise as _noise
import bmesh, geo


def eyes_g(parts, spec):
    """LIGHTS OUT guests (verify-r1: "dark empty eyes", "black sockets"): the eye texture named by spec eyes.texture
    (MakeHuman's <name>_eye.png set: brown, brownlight, grey, blue, ...), the sclera lifted and de-pinked a little, and the
    material flagged no_ao so the atlas bake does not darken the eyeballs with the socket's ambient occlusion."""
    es = spec.get('eyes') or {}
    eyes = parts.get('eyes')
    if not eyes or not (es.get('texture') or es.get('bright')):
        return
    for mt in eyes.data.materials:
        if not mt or not mt.use_nodes:
            continue
        nt = mt.node_tree
        tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image), None)
        if tex is None:
            continue
        if es.get('texture'):
            src = bpy.path.abspath(tex.image.filepath)
            path = os.path.join(os.path.dirname(src), es['texture'] + '_eye.png')
            if os.path.exists(path):
                tex.image = bpy.data.images.load(path, check_existing=True)
        hsv = nt.nodes.new('ShaderNodeHueSaturation')
        hsv.inputs['Saturation'].default_value = es.get('sat', 0.85)
        hsv.inputs['Value'].default_value = es.get('value', 1.12)
        outs = [l.to_socket for l in nt.links if l.from_socket == tex.outputs['Color']]
        nt.links.new(tex.outputs['Color'], hsv.inputs['Color'])
        src_ = hsv.outputs['Color']
        if es.get('contrast'):   # verify-r2: a defined iris (dark limbal ring, black pupil) against a soft off-white sclera
            bc = nt.nodes.new('ShaderNodeBrightContrast')
            bc.inputs['Contrast'].default_value = es['contrast']
            bc.inputs['Bright'].default_value = es.get('bright', 0.0)
            nt.links.new(hsv.outputs['Color'], bc.inputs['Color'])
            src_ = bc.outputs['Color']
        for s_ in outs:
            nt.links.new(src_, s_)
        mt['no_ao'] = True
    log('eyes:', es.get('texture', '(default)'), 'sclera lifted, no AO in the bake')


def _scalp(ctx):
    g = ctx.human.vertex_groups.get('scalp')
    if not g:
        return None
    return set(v.index for v in ctx.human.data.vertices if any(x.group == g.index and x.weight > 0.5 for x in v.groups))


def _hairline_taper(ctx, width, floor, iters=8, nape=None, keep=None, rim=None):
    """shape_fn: smooth the stair-stepped scalp border and fade thickness to `floor` over `width` metres from it.
    nape = (z_below, width, floor, jag): below z_below (the nape of an up-do) the fade is longer and thinner and the
    edge itself wanders up and down by up to `jag` metres in short tufts (verify-r2: the aux hair ended in one hard,
    straight cut across the nape).
    keep(co) -> True (r20, side_waves.stitch): a border vertex the side hair is stitched to - it keeps its own height
    off the skin through the border smoothing and the fade ignores it, so the shell stays its full thickness along that
    border and the side hair carries straight on from it (_side_stitch).
    rim = (z_below, jag, front_deg, seed) (r21, verify-r15 #4: "a smooth dark shell with a straight lower outline"): the
    lower border at the sides and back (below z_below, more than front_deg off the front) wanders up and down by up to
    `jag` in uneven tufts of curls, not one even line round the head."""
    def taper(bm, ctx_, oi):
        bm.normal_update()
        bv = [v for v in bm.verts if v.is_boundary]
        kw = {}
        if keep is not None:
            for v in bv:
                w_ = float(keep(v.co))
                if w_ > 0.0:
                    kw[v] = min(1.0, w_)
        kept = set(kw)
        d0 = {}
        for v in kept:   # its own height off the skin, faded by its weight towards the plain 0.8 mm edge
            loc, n, i, dd = ctx.bvh.find_nearest(v.co)
            h_ = max(0.0008, (v.co - loc).length) if loc is not None else 0.0008
            d0[v] = 0.0008 + (h_ - 0.0008) * kw[v]
        for it in range(iters):
            new = {}
            for v in bv:
                nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                if len(nb) == 2:
                    new[v] = v.co * 0.4 + (nb[0].co + nb[1].co) * 0.3
            for v, c in new.items():
                loc, n, i, dd = ctx.bvh.find_nearest(c)
                v.co = loc + n * d0.get(v, 0.0008) if loc is not None else c
        if rim:   # r21: the sides' and back's lower outline broken into uneven tufts
            zr_, jr_, fd_, sd_ = rim[:4]
            soft_ = rim[4] if len(rim) > 4 else None
            yc_ = ctx.m['skull_center'][1]
            ez0_, ez1_ = ctx.m.get('ear_bot_z'), ctx.m.get('ear_top_z')
            if ez0_ is None or ez1_ is None:
                ez0_ = ez1_ = None
            if soft_ and soft_[0]:
                # r22 (verify-r16 #4: Tonino's lower hair outline "breaks into sharp triangular polygon teeth at the
                # nape"): the scalp group's border has a vertex every ~1 cm, so the tufts were drawn as a polyline of
                # 3-6 straight segments per tuft - a sawtooth. The rim zone's border edges are cut into soft_[0] + 1
                # pieces first; the tufts then follow a curve, and soft_[1] smoothing passes round off their tips
                def _in_rim(v_):
                    return (v_ not in kept and v_.co.z < zr_ + 0.012
                            and abs(math.degrees(math.atan2(v_.co.x, -(v_.co.y - yc_)))) >= fd_ - 8)
                es_ = [e for e in bm.edges if e.is_boundary and all(_in_rim(x) for x in e.verts)]
                if es_:
                    bmesh.ops.subdivide_edges(bm, edges=es_, cuts=int(soft_[0]), use_grid_fill=False)
                    bm.normal_update()
                    bv = [v for v in bm.verts if v.is_boundary]
            clumps_ = rim[5] if len(rim) > 5 else None
            prof_ = None
            # r24: hair.rim_clumps.ear {amp, half, smooth} - the line over the ears (see below)
            ear_soft_ = (clumps_ or {}).get('ear')
            ear_y_ = ctx.m.get('ear_y', yc_)
            bvh_ne_ = ctx.bvh
            if ear_soft_:
                # the skin without the ears to lay the border on there: the nearest skin to a border point over the
                # ear's root was the top of the helix (now that the ears keep their shape), and a border vertex taken
                # onto it drew a dark fan of hair down to the ear's tip
                import measure as _ms
                from mathutils.bvhtree import BVHTree as _BVH
                _ears_ = set(_ms.group_verts(ctx.human, 'ears'))
                _bE = bmesh.new(); _bE.from_mesh(ctx.human.data); _bE.verts.ensure_lookup_table()
                _kE = [f for f in _bE.faces if not all(v.index in ctx.visible for v in f.verts) or any(v.index in _ears_ for v in f.verts)]
                bmesh.ops.delete(_bE, geom=_kE, context='FACES_ONLY')
                bvh_ne_ = _BVH.FromBMesh(_bE)
                _bE.free()
            if clumps_:
                # r23 (verify-r17 #5/#13/#20: Tonino's nape outline "still a regular scalloped row of teeth" - two or
                # three sines of fixed period drew one tuft after another of the same width): curl clumps laid round
                # the back one by one at random spacings (`spacing` deg), each a rounded bump of its own width and
                # drop, joined by a smooth maximum (`k`) so the notches between them are soft hollows, not cusps, and
                # now and then a narrower stray curl hangs lower
                import random as _rnd
                rg_ = _rnd.Random(int(clumps_.get('seed', 7)))
                sp0, sp1 = clumps_.get('spacing', (10.0, 21.0))
                wd0, wd1 = clumps_.get('width', (0.45, 0.62))
                dp0, dp1 = clumps_.get('depth', (0.35, 1.0))
                kk_ = clumps_.get('k', 6.0)
                cl_, a_ = [], -180.0 + rg_.uniform(0.0, sp1)
                while a_ < 180.0:
                    s_ = rg_.uniform(sp0, sp1)
                    if rg_.random() < clumps_.get('stray', 0.18):   # a stray curl: narrow, hanging lower
                        cl_.append((a_, s_ * 0.3, min(1.15, dp1 * 1.15)))
                    else:
                        cl_.append((a_, s_ * rg_.uniform(wd0, wd1), rg_.uniform(dp0, dp1)))
                    a_ += s_

                def prof_(adeg):
                    acc = 0.0
                    for c_, w_, d_ in cl_:
                        da_ = ((adeg - c_ + 180.0) % 360.0) - 180.0
                        acc += math.exp(kk_ * d_ * math.exp(-(da_ / w_) ** 2))
                    return math.log(acc / len(cl_)) / kk_ if acc > 0 else 0.0
                _pv = [prof_(float(x)) for x in range(-180, 180)]
                _p0, _p1 = min(_pv), max(_pv)
                _pr = max(1e-6, _p1 - _p0)
                log(f'hair rim clumps: {len(cl_)} clumps round the head, seed {int(clumps_.get("seed", 7))}')
            for v in bv:
                if v in kept or v.co.z >= zr_:
                    continue
                a = math.atan2(v.co.x, -(v.co.y - yc_))
                if abs(math.degrees(a)) < fd_:
                    continue
                if prof_ is not None:   # -1 under a clump's middle (pulled down), +1 in the deepest hollow (up)
                    t = 1.0 - 2.0 * (prof_(math.degrees(a)) - _p0) / _pr
                else:
                    # (broad tufts only: a 31-per-turn term made 1-vertex teeth, thorns at the ear)
                    t = 0.6 * math.sin(9 * a + sd_) + 0.4 * math.sin(17 * a + 2.3 * sd_ + 0.4)
                    if soft_:   # r22: on a dense border a finer, uneven third term (tufts of 2-3 cm, not one long wave)
                        t = 0.8 * t + 0.25 * math.sin(26 * a + 1.7 * sd_ + 1.1) * (0.6 + 0.4 * math.sin(5 * a + sd_))
                # never pulled down over an ear (a spike onto the ear's top, its tip through the skin): there the line
                # only notches up
                in_ear = ez0_ is not None and ez0_ - 0.005 <= v.co.z <= ez1_ + 0.02 and abs(v.co.y - yc_) < 0.045
                if in_ear and ear_soft_:
                    # r24 (verify-r18 #3/#10: over the ear "a hard, dark, angular polygon notch cuts into the hairline
                    # under the cap band"): notching up only, every hollow of the clump profile over the ear became a
                    # 6 mm V cut up toward the band. There the profile runs at `amp` of its depth both ways (never
                    # down straight over the ear, within `half` m of its middle), laid on the skin without the ears and
                    # rounded off by the ear zone's own smoothing passes below
                    t *= ear_soft_.get('amp', 0.3)
                    if t < 0 and abs(v.co.y - ear_y_) < ear_soft_.get('half', 0.02):
                        t = 0.0
                elif t < 0 and in_ear:
                    t = 0.0
                fz = min(1.0, (zr_ - v.co.z) / 0.012)        # full below the line, fading in over 1.2 cm above it
                c = v.co + Vector((0, 0, jr_ * t * fz))
                loc, n, i, dd = (bvh_ne_ if in_ear else ctx.bvh).find_nearest(c)
                v.co = loc + n * 0.0006 if loc is not None else c
            if ear_soft_ and ez0_ is not None:
                # r24: over the ears the border is rounded off further (`smooth` passes, the ear zone only): one soft
                # arc of hair round the ear's top, no straight chords meeting at corners
                for _ in range(int(ear_soft_.get('smooth', 8))):
                    new_ = {}
                    for v in bv:
                        if v in kept or not (ez0_ - 0.005 <= v.co.z <= ez1_ + 0.025 and abs(v.co.y - yc_) < 0.05):
                            continue
                        nb_ = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                        if len(nb_) == 2:
                            new_[v] = v.co * 0.5 + (nb_[0].co + nb_[1].co) * 0.25
                    for v, c in new_.items():
                        loc, n, i, dd = bvh_ne_.find_nearest(c)
                        v.co = loc + n * 0.0006 if loc is not None else c
            if soft_ and len(soft_) > 1:
                for _ in range(int(soft_[1])):     # r22: the tufts' tips rounded along the border (no cusps)
                    new_ = {}
                    for v in bv:
                        if v in kept or v.co.z >= zr_ + 0.004:
                            continue
                        if abs(math.degrees(math.atan2(v.co.x, -(v.co.y - yc_)))) < fd_ - 4:
                            continue
                        nb_ = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                        if len(nb_) == 2:
                            new_[v] = v.co * 0.5 + (nb_[0].co + nb_[1].co) * 0.25
                    for v, c in new_.items():
                        loc, n, i, dd = ctx.bvh.find_nearest(c)
                        v.co = loc + n * 0.0006 if loc is not None else c
        if nape:   # tufted nape line: boundary verts low on the back moved along the skin, up or down, in short tufts
            zb_, _w, _f, jag = nape
            for v in bv:
                if v in kept:
                    continue
                if v.co.z < zb_ and v.co.y > ctx.m['skull_center'][1]:
                    a = math.atan2(v.co.x, v.co.y - ctx.m['skull_center'][1])
                    # r8 (verify-r3: the nape line read as a saw-tooth): broad tufts, several boundary vertices each
                    t = 0.55 * math.sin(7 * a + 0.7) + 0.3 * math.sin(13 * a + 2.1) + 0.15 * math.sin(19 * a)
                    c = v.co + Vector((0, 0, jag * t))
                    loc, n, i, dd = ctx.bvh.find_nearest(c)
                    v.co = loc + n * 0.0006 if loc is not None else c
        bnd = [(v.co.copy(), kw.get(v, 0.0) * 3.0 * width) for v in bv if kw.get(v, 0.0) < 0.999]
        for v in bm.verts:
            d = min((v.co - b).length + o_ for b, o_ in bnd) if bnd else 1.0
            w_, fl = width, floor
            if nape:
                # r21 (verify-r15 #4: the aux's back hair "a stepped lip"): the nape's longer, thinner fade switched on
                # at one height (and at the head's mid-plane) - a ledge round the back where the two fades met. Blended
                # in over 2 cm of height and 3 cm fore-and-aft instead
                _yc = ctx.m['skull_center'][1]
                kz = max(0.0, min(1.0, (nape[0] + 0.02 - v.co.z) / 0.02))
                ky = max(0.0, min(1.0, (v.co.y - (_yc - 0.01)) / 0.03))
                k_ = kz * kz * (3 - 2 * kz) * ky * ky * (3 - 2 * ky)
                w_, fl = width + (nape[1] - width) * k_, floor + (nape[2] - floor) * k_
            f = min(1.0, d / w_)
            loc, n, i, dd = ctx.bvh.find_nearest(v.co)
            if loc is not None:
                v.co = loc + (v.co - loc) * (fl + (1 - fl) * f)
    return taper


def _hair_mat(spec, curls=False):
    m = SK.hair_material(spec)
    if spec.get('hair', {}).get('ao_floor') is not None:
        # r21 (verify-r15 #4: the hair under the kerchief / cap "a dark slab"): the atlas bake's AO floor for the hair
        # (bake.bake_atlas: 0.55 for everything else) - occluded hair still catches bounce light, it is not black
        m['ao_floor'] = float(spec['hair']['ao_floor'])
    if curls:   # curls: isotropic clumps instead of front->back comb streaks
        nt = m.node_tree
        for n in nt.nodes:
            if n.type == 'MAPPING':
                n.inputs['Scale'].default_value = (1.0, 1.0, 1.0)
            if n.type == 'TEX_NOISE':
                n.inputs['Scale'].default_value = 140.0
                n.inputs['Detail'].default_value = 4
            if n.type == 'MAP_RANGE':
                n.inputs['To Min'].default_value = 0.35
                n.inputs['To Max'].default_value = 1.6
        nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
    hs0 = spec.get('hair', {})
    if hs0.get('curl_tex'):
        # r13 (verify-r8 #3: "the fringe reads as faceted black gravel on a flat band"): curly hair as a SURFACE - every
        # cell of a Voronoi pattern (`cell` m across) a rounded curl, lit on its crown and dark in the crevices between
        # (bump + colour, baked into the atlas), a second finer pattern of strands in each, a coarse noise breaking the
        # whole into lighter and darker clumps; on the hair mass and on the big locks hanging under the cap's peak
        ct = hs0['curl_tex']
        nt = m.node_tree
        p = nt.nodes['Principled BSDF']
        tc = nt.nodes.new('ShaderNodeTexCoord')
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.feature = 'F1'; vo.distance = 'EUCLIDEAN'
        vo.inputs['Scale'].default_value = 1.0 / ct.get('cell', 0.008)
        vo.inputs['Randomness'].default_value = 0.9
        nt.links.new(tc.outputs['Object'], vo.inputs['Vector'])
        vo2 = nt.nodes.new('ShaderNodeTexVoronoi'); vo2.feature = 'F1'
        vo2.inputs['Scale'].default_value = 2.6 / ct.get('cell', 0.008)
        nt.links.new(tc.outputs['Object'], vo2.inputs['Vector'])
        # a dome per cell: 1 at its centre, 0 at its rim
        dm = nt.nodes.new('ShaderNodeMapRange'); dm.inputs['From Min'].default_value = 0.0; dm.inputs['From Max'].default_value = 0.62
        dm.inputs['To Min'].default_value = 1.0; dm.inputs['To Max'].default_value = 0.0; dm.clamp = True
        nt.links.new(vo.outputs['Distance'], dm.inputs['Value'])
        d2 = nt.nodes.new('ShaderNodeMapRange'); d2.inputs['From Max'].default_value = 0.7; d2.inputs['To Min'].default_value = 1.0; d2.inputs['To Max'].default_value = 0.0
        nt.links.new(vo2.outputs['Distance'], d2.inputs['Value'])
        h = nt.nodes.new('ShaderNodeMath'); h.operation = 'MULTIPLY_ADD'; h.inputs[1].default_value = 0.35
        nt.links.new(d2.outputs[0], h.inputs[0]); nt.links.new(dm.outputs[0], h.inputs[2])
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = ct.get('bump', 0.85)
        bump.inputs['Distance'].default_value = ct.get('depth', 0.002)
        nt.links.new(h.outputs[0], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], p.inputs['Normal'])
        # colour: dark in the crevices, the base on the curls, a sheen on their crowns; coarse lighter/darker clumps
        cz = nt.nodes.new('ShaderNodeTexNoise'); cz.inputs['Scale'].default_value = 34.0; cz.inputs['Detail'].default_value = 2
        nt.links.new(tc.outputs['Object'], cz.inputs['Vector'])
        sh = nt.nodes.new('ShaderNodeMapRange'); sh.inputs['To Min'].default_value = ct.get('crevice', 0.45); sh.inputs['To Max'].default_value = ct.get('crown', 1.5)
        nt.links.new(h.outputs[0], sh.inputs['Value'])
        cl = nt.nodes.new('ShaderNodeMapRange'); cl.inputs['To Min'].default_value = 0.8; cl.inputs['To Max'].default_value = 1.2
        nt.links.new(cz.outputs['Fac'], cl.inputs['Value'])
        k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY'
        nt.links.new(sh.outputs[0], k.inputs[0]); nt.links.new(cl.outputs[0], k.inputs[1])
        lk = p.inputs['Base Color'].links
        if lk:
            src = lk[0].from_socket
            mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'
            nt.links.new(src, mul.inputs[0]); nt.links.new(k.outputs[0], mul.inputs['Scale'])
            nt.links.new(mul.outputs[0], p.inputs['Base Color'])
        p.inputs['Roughness'].default_value = ct.get('rough', 0.62)
        return m
    # LIGHTS OUT (verify-r1 "plastic hair"): the strand noise also drives a bump (baked into the atlas normal map), a
    # second, coarse noise breaks the colour into clumps, and the hair is never shinier than roughness 0.72
    hs = spec.get('hair', {})
    if hs.get('twist') or hs.get('locks') or hs.get('strand_bump'):
        nt = m.node_tree
        p = nt.nodes['Principled BSDF']
        nz = next((n for n in nt.nodes if n.type == 'TEX_NOISE'), None)
        if nz is not None:
            bump = nt.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value = hs.get('strand_bump', 0.45)
            bump.inputs['Distance'].default_value = 0.0008
            nt.links.new(nz.outputs['Fac'], bump.inputs['Height'])
            nt.links.new(bump.outputs['Normal'], p.inputs['Normal'])
        tc = nt.nodes.new('ShaderNodeTexCoord')
        cl = nt.nodes.new('ShaderNodeTexNoise'); cl.inputs['Scale'].default_value = 38.0; cl.inputs['Detail'].default_value = 2
        nt.links.new(tc.outputs['Object'], cl.inputs['Vector'])
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.8; mr.inputs['To Max'].default_value = 1.18
        nt.links.new(cl.outputs['Fac'], mr.inputs['Value'])
        lk = p.inputs['Base Color'].links
        if lk:
            src = lk[0].from_socket
            mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'
            nt.links.new(src, mul.inputs[0]); nt.links.new(mr.outputs[0], mul.inputs['Scale'])
            nt.links.new(mul.outputs[0], p.inputs['Base Color'])
        p.inputs['Roughness'].default_value = max(hs.get('rough', 0.72), p.inputs['Roughness'].default_value)
    return m


def hair_mop(ctx, spec):
    """Tonino: thick curly mop. Scalp shell, long on top (length), shorter at the sides and nape, low-frequency noise
    displacement (curl amplitude ~6 mm at ~3 cm), a full front edge (the fringe that shows under a pushed-back cap)."""
    hs = spec.get('hair', {})
    sc = _scalp(ctx)
    if not sc:
        return None
    m = ctx.m
    crown = m['crown_z']; ear = m.get('ear_top_z', crown - 0.1)
    yc = m['skull_center'][1]
    top_len, side_len, nape_len = hs.get('length', 0.028), hs.get('side_length', 0.014), hs.get('nape_length', 0.012)
    curl = hs.get('curl', 0.006)
    seed = Vector((hs.get('seed', 3) * 1.37, 0.5, 0.25))

    def pred(c, d, idx):
        return all(i in sc for i in idx)

    def off(co, d):
        t = max(0.0, min(1.0, (co.z - ear) / max(0.01, crown - ear)))
        L = side_len + (top_len - side_len) * t ** 0.8
        if co.y > yc + 0.03 and co.z < ear + 0.03:    # nape: short, neat-ish
            L = min(L, nape_len + (L - nape_len) * max(0.0, (co.z - ear + 0.02) / 0.05))
        nz = _noise.noise(co * 33.0 + seed)            # ~3 cm curl clumps
        nz2 = _noise.noise(co * 90.0 + seed * 2.1)     # small curls on the clumps
        return max(0.004, L + curl * nz + curl * 0.35 * nz2)

    mat = _hair_mat(spec, curls=True)
    tw, tf = hs.get('edge_taper', (0.008, 0.45))
    _rj = hs.get('rim_jag')   # r21: [m above the ear's top, jag m, deg off the front, seed]
    _rim = (ear + _rj[0], _rj[1], _rj[2], _rj[3] if len(_rj) > 3 else 0.7) if _rj else None
    if _rim and hs.get('rim_soft'):   # r22: [border cuts, tip smoothing passes] (see _hairline_taper)
        _rim = _rim + (tuple(hs['rim_soft']),)
    if _rim and hs.get('rim_clumps'):   # r23: curl clumps at random spacings instead of the sines (see _hairline_taper)
        _rim = (_rim + (None,))[:5] + (hs['rim_clumps'],)
    o = make_shell(ctx, 'hair_cap', pred, offset_fn=off, smooth=1, shape_fn=_hairline_taper(ctx, tw, tf, rim=_rim),
                   mat=mat, rim=0, cover=False, target_tris=hs.get('tris', 700), min_off=0.0015)
    if hs.get('locks', 0):
        _curl_locks(ctx, spec, o, mat)
    return o


def _hook_curl(bm, base, out, size, rg, segs=4, rings=5):
    """one curl: a tapered tube wound through ~3/4 of a turn, leaving the hair at `base` along `out` and curling back
    (a bead or a ball reads as a rivet; a hook reads as a curl even a few pixels high)"""
    up = Vector((0, 0, 1)) if abs(out.z) < 0.9 else Vector((0, 1, 0))
    a = out.cross(up).normalized()
    a = (a * math.cos(rg.uniform(0, math.pi)) + out.cross(a).normalized() * math.sin(rg.uniform(0, math.pi))).normalized()  # random winding plane
    b = a.cross(out).normalized()
    rc = size
    turn = rg.uniform(1.2, 1.7) * math.pi
    n = max(3, rings)                   # (r10b: 4 rings for Tonino - the body's share of the budget holds his knees)
    pts = []
    for j in range(n):
        f = j / (n - 1)
        ang = turn * f
        # leave along `out`, wind round an axis a, radius shrinking (a spring end)
        rr = rc * (1.0 - 0.35 * f)
        pts.append(base + out * (rc * 0.2 * f) + (out * math.sin(ang) + b * (1 - math.cos(ang))) * rr)
    rings = []
    for j, p in enumerate(pts):
        t = (pts[min(n - 1, j + 1)] - pts[max(0, j - 1)]).normalized()
        x = t.cross(a)
        if x.length < 1e-5:
            x = t.cross(b)
        x.normalize(); y = t.cross(x)
        r = rc * (0.62 - 0.44 * j / (n - 1))
        rings.append([bm.verts.new(p + (x * math.cos(2 * math.pi * q / segs) + y * math.sin(2 * math.pi * q / segs)) * r) for q in range(segs)])
    for j in range(n - 1):
        for q in range(segs):
            bm.faces.new((rings[j][q], rings[j][(q + 1) % segs], rings[j + 1][(q + 1) % segs], rings[j + 1][q]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / segs)
        for q in range(segs):
            f = (ring[q], ring[(q + 1) % segs], c)
            bm.faces.new(f[::-1] if rev else f)


def _blob_curl(bm, base, out, size, rg, segs=6, rings=5):
    """r12 (verify-r7 #3: "the fringe is detached black chips"): a curl cluster as a lumpy, slightly flattened ball
    sitting on the hair (a hook tube a few mm thick read as a folded black chip at the game's close zoom); its surface is
    pushed in and out by noise so neighbouring balls never read as a row of beads"""
    from mathutils import noise as _nz
    n = out.normalized()
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    t1 = n.cross(up).normalized()
    t2 = n.cross(t1).normalized()
    a = rg.uniform(0, math.pi)
    t1, t2 = (t1 * math.cos(a) + t2 * math.sin(a)), (t2 * math.cos(a) - t1 * math.sin(a))
    sx, sy, sz = size * rg.uniform(0.9, 1.15), size * rg.uniform(0.75, 1.0), size * rg.uniform(0.6, 0.78)
    c = base + n * (sz * 0.55)
    seed = Vector((rg.uniform(0, 50), rg.uniform(0, 50), rg.uniform(0, 50)))
    def pt(th, ph):
        d = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
        k = 1.0 + 0.28 * _nz.noise(d * 2.3 + seed)
        return c + (t1 * (d.x * sx) + t2 * (d.y * sy) + n * (d.z * sz)) * k
    top = bm.verts.new(pt(0.0, 0.0)); bot = bm.verts.new(pt(math.pi, 0.0))
    R = []
    for i in range(1, rings):
        th = math.pi * i / rings
        R.append([bm.verts.new(pt(th, 2 * math.pi * j / segs + (0.5 * i))) for j in range(segs)])
    for j in range(segs):
        bm.faces.new((top, R[0][j], R[0][(j + 1) % segs]))
        bm.faces.new((bot, R[-1][(j + 1) % segs], R[-1][j]))
    for i in range(len(R) - 1):
        for j in range(segs):
            bm.faces.new((R[i][j], R[i + 1][j], R[i + 1][(j + 1) % segs], R[i][(j + 1) % segs]))


def fringe_sheet(ctx, spec, hair, hg):
    """Tonino, after the cap is fitted (verify-r2: the r5 fringe roll and its hooked curls read as a hard band of black
    beads pressed in a line under the peak). The hair the cap pushes down onto the forehead is one sheet of hair with
    thickness: it comes out from under the band (rooted 5 mm under it), lies on the forehead and the temples, and ends
    in irregular clumps - locks of different lengths whose tips flick out and curl a little, strand grooves running
    down each lock. Built on the skin under the cap's measured lower edge (crown faces only, the peak excluded).
    Joined into the hair object."""
    import random as _r
    hs = spec.get('hair', {})
    fr = hs.get('fringe') or {}
    rg = _r.Random(hs.get('seed', 3) * 13 + 5)
    m = ctx.m
    yc = m['skull_center'][1]
    brow, crown = m['brow_top_z'], m['crown_z']
    bmc = bmesh.new(); bmc.from_mesh(hg.data)
    bmesh.ops.delete(bmc, geom=[f for f in bmc.faces if f.material_index != 0], context='FACES')
    bmc.transform(hg.matrix_world)
    from mathutils.bvhtree import BVHTree
    cap = BVHTree.FromBMesh(bmc); bmc.free()
    skin = ctx.bvh
    span = fr.get('span', 78)
    NC = fr.get('cols', 30)
    ths = [-span + 2 * span * k / (NC - 1) for k in range(NC)]
    def d_of(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))
    # the cap's lower edge per column (lowest z where an outward ray from the head axis still meets the crown)
    zb = []
    for th in ths:
        d = d_of(th); z, last = crown - 0.01, None
        while z > brow - 0.03:
            hit, n_, i, dd = cap.ray_cast(Vector((0, yc, z)), d, 0.25)
            if hit is None and last is not None:
                break
            if hit is not None:
                last = z
            z -= 0.002
        zb.append(last if last is not None else brow + 0.025)
    zb = [(zb[max(0, k - 1)] + 2 * zb[k] + zb[min(NC - 1, k + 1)]) / 4 for k in range(NC)]
    # clumps: locks of different lengths and widths, a few longer ones over the forehead, short at the temples
    nl = fr.get('locks', 9)
    clumps = []
    for i in range(nl):
        c = -span * 0.9 + 1.8 * span * (i + rg.uniform(-0.35, 0.35)) / max(1, nl - 1)
        front = max(0.0, math.cos(math.radians(c) * 0.9))
        clumps.append((c, rg.uniform(9, 15), (fr.get('len', 0.020) * (0.55 + 0.45 * front)) * rg.uniform(0.6, 1.25), rg.choice((-1, 1))))
    # r7 (it1 close-ups: nine parabolic points read as a paper saw-tooth): round-ended clumps, and each column (a
    # strand group ~4 mm wide) a little longer or shorter than its neighbours so a lock ends in a few split tips
    jit = [rg.uniform(-1.0, 1.0) for _ in range(NC)]
    jit = [(jit[max(0, k - 1)] + 2 * jit[k] + jit[min(NC - 1, k + 1)]) / 4 for k in range(NC)]

    def lock(th, k):
        best, side = 0.0, 1
        for c, w, ln, sd in clumps:
            x = min(1.0, abs(th - c) / w)
            if fr.get('lock_shape') == 'round':
                # r14 (verify-r9 #3: "a hard stepped blocky edge with square notches"): each lock ends in a half-round
                # lobe (an ellipse's lower half), wide enough that neighbours overlap - the edge is a run of rounded
                # curls with shallow V notches between them, never flat-bottomed blocks with square gaps
                v = ln * math.sqrt(max(0.0, 1.0 - x * x))
            else:
                v = ln * max(0.0, 1.0 - x ** 2.4) ** fr.get("lock_round", 0.45)
            if v > best:
                best, side = v, sd
        end = max(0.0, min(1.0, (span - abs(th)) / 14.0))
        # r12 (verify-r7 #3: "detached black chips with skin between"): between the clumps the hair still covers the
        # forehead `min_len` down from under the band (4 mm before)
        return fr.get('min_len', 0.004) * (0.6 + 0.4 * end) + best * end * (1.0 + fr.get('split', 0.22) * jit[k]), side
    def bulge_at(th):   # 1 at a clump's centre line, 0 between clumps
        return max([max(0.0, 1.0 - (abs(th - c) / w) ** 2) for c, w, ln, sd in clumps] + [0.0])
    NR = fr.get('rows', 5)
    root = fr.get('root', 0.005)
    outer, inner = [], []
    for k, th in enumerate(ths):
        L_, side = lock(th, k)
        d = d_of(th)
        o_row, i_row = [], []
        for j in range(NR):
            v = j / (NR - 1)
            z = zb[k] + root - (root + L_) * v
            # hair lies on the forehead: 2.5 mm proud at the root, fuller in the middle, the tip flicking out and curling
            # sideways a little; strand grooves (every ~5 mm) running down the lock
            off = fr.get('proud', 0.0025) + 0.0022 * math.sin(math.pi * min(1.0, v * 1.15)) + fr.get('flick', 0.006) * v ** 2.2
            # r8 (verify-r3 "flat shards"): each lock has volume - fullest at its middle, rounded over, so the fringe
            # reads as thick curling clumps, not cut-out cards lying on the forehead
            bg = fr.get('bulge', 0.0) * bulge_at(th) * math.sin(math.pi * min(1.0, v * 1.1))
            off += bg
            off += 0.0009 * math.sin(math.radians(th) * 34 + rg.uniform(-0.3, 0.3))
            # r14: the tips turn in toward the forehead (a curl's end, not a cut edge standing off the skin)
            off -= fr.get('tip_tuck', 0.0) * v ** 3
            hit, n_, i_, dd = skin.ray_cast(Vector((0, yc, z)) + d * 0.25, -d, 0.25)
            if hit is None:
                hit, n_ = Vector((0, yc, z)) + d * 0.09, d
            n_ = n_.normalized()
            curl = Vector((math.cos(math.radians(th)), math.sin(math.radians(th)), 0.0)) * (side * 0.003 * v ** 2)
            th_ = fr.get('thick', 0.0014) + 0.0026 * (1.0 - v) ** 0.8 + bg * 0.8   # sheet thickness: full at the root, thin at the tip
            if fr.get('tip_thin'):   # r14: the lock's body thins out to a soft tip (the bulge only in its upper part)
                th_ = fr.get('thick', 0.0014) + (0.0026 + bg * 0.8) * (1.0 - v) ** 0.8
            o_row.append(hit + n_ * off + curl)
            i_row.append(hit + n_ * max(0.0010, off - th_) + curl)
        outer.append(o_row); inner.append(i_row)
    bm = bmesh.new()
    O = [[bm.verts.new(p) for p in row] for row in outer]
    I = [[bm.verts.new(p) for p in row] for row in inner]
    for k in range(NC - 1):
        for j in range(NR - 1):
            bm.faces.new((O[k][j], O[k][j + 1], O[k + 1][j + 1], O[k + 1][j]))
            bm.faces.new((I[k][j], I[k + 1][j], I[k + 1][j + 1], I[k][j + 1]))
    for k in range(NC - 1):   # tips and roots close the sheet
        bm.faces.new((O[k][NR - 1], I[k][NR - 1], I[k + 1][NR - 1], O[k + 1][NR - 1]))
        bm.faces.new((O[k][0], O[k + 1][0], I[k + 1][0], I[k][0]))
    for k, rev in ((0, False), (NC - 1, True)):   # the temple ends
        for j in range(NR - 1):
            f = (O[k][j], I[k][j], I[k][j + 1], O[k][j + 1])
            bm.faces.new(f[::-1] if rev else f)
    # r8 (verify-r3, Tonino: "his hair is flat shards"): the locks end in curls - a hooked curl at each clump's tip and a
    # few more part way down, at different heights (never a row of beads under the peak), so the fringe reads as curly
    ntc = fr.get('tip_curls', 0)
    if ntc:
        tips = []
        for c, w, ln, sd in clumps:
            kk = min(range(NC), key=lambda q: abs(ths[q] - c))
            tips.append((kk, NR - 1))
        extra = [q for q in rg.sample(range(2, NC - 2), min(ntc, NC - 4))]
        tips += [(q, rg.choice((NR // 2, NR - 2))) for q in extra]
        cs = fr.get('curl_size', (0.0045, 0.0072))
        for kk, j in tips:
            base = outer[kk][j]
            nrm = (outer[kk][j] - inner[kk][j])
            nrm = nrm.normalized() if nrm.length > 1e-6 else Vector((0, -1, 0))
            out = (nrm * 0.6 + Vector((0, 0, -0.8))).normalized()
            curl_fn = _blob_curl if fr.get('curl_style') == 'blob' else _hook_curl
            curl_fn(bm, base - nrm * 0.0008, out if curl_fn is _hook_curl else (nrm * 0.8 + Vector((0, 0, -0.35))).normalized(),
                    rg.uniform(*cs), rg, segs=fr.get('curl_segs', 5), rings=fr.get('curl_rings', 5))
            if fr.get('curl_pairs') and j == NR - 1:
                # r10 (verify-r5 #5/#12/#21: "a flat black sawtooth band, not hair"): every lock ends in a small cluster
                # of curls - a second, smaller one turned the other way beside the first and a little higher, so the
                # lower edge is a run of rounded curls at different heights instead of a row of points
                side = Vector((math.cos(math.radians(ths[kk])), math.sin(math.radians(ths[kk])), 0.0)) * rg.choice((-1, 1))
                b2 = base + side * rg.uniform(0.003, 0.005) + Vector((0, 0, rg.uniform(0.002, 0.005))) - nrm * 0.0006
                out2 = (nrm * 0.7 + Vector((0, 0, -0.6)) + side * 0.3).normalized()
                curl_fn(bm, b2, out2 if curl_fn is _hook_curl else (nrm * 0.8 + side * 0.2).normalized(),
                        rg.uniform(cs[0] * 0.8, cs[1] * 0.85), rg, segs=fr.get('curl_segs', 5), rings=fr.get('curl_rings', 5))
    for th_t in fr.get('temple_curls', []):
        # r10: a few curls escaping at the temples, in front of the ears (the mop is wider than the cap's band)
        k_ = min(range(NC), key=lambda q: abs(ths[q] - th_t))
        z = zb[k_] - rg.uniform(0.002, 0.008)
        d = d_of(th_t)
        hit, n_, i_, dd = skin.ray_cast(Vector((0, yc, z)) + d * 0.25, -d, 0.25)
        if hit is None:
            continue
        n_ = n_.normalized()
        out = (n_ * 0.5 + Vector((0, 0, -0.85))).normalized()
        if fr.get('curl_style') == 'blob':
            _blob_curl(bm, hit + n_ * 0.0025, n_, rg.uniform(*fr.get('curl_size', (0.0045, 0.0072))), rg, segs=fr.get('curl_segs', 5), rings=fr.get('curl_rings', 5))
        else:
            _hook_curl(bm, hit + n_ * 0.0025, out, rg.uniform(*fr.get('curl_size', (0.0045, 0.0072))), rg, segs=fr.get('curl_segs', 5), rings=fr.get('curl_rings', 5))
    bm.normal_update()
    mat = hair.data.materials[0] if hair.data.materials else None
    sheet = geo.obj_from_bm('hair_fringe', bm, mat)
    geo.rigid_weights(sheet, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    sheet.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    log(f'fringe sheet: {NC} columns, {nl} locks {min(c[2] for c in clumps):.3f}..{max(c[2] for c in clumps):.3f} m, cap edge '
        f'{min(zb) - brow:+.3f}..{max(zb) - brow:+.3f} above the brow, {tri_count(hair)} hair tris')


def fringe_tufts(ctx, spec, hair, hg):
    """r16 (verify-r10 #2, BLOCKING for the third time: the r14 sheet's lower edge was "a hard stepped line with square
    notched tabs"; one sheet cut into columns of different lengths always ends in a staircase, and its tip faces read as
    square tabs). Tonino's fringe as separate PILLOW LOCKS, each a height field over the head's cylinder (angle, height):
    a tongue-shaped outline - widest under the cap's band, narrowing a little down its length and ending in a SEMICIRCLE
    (never a point, never a flat end) that sweeps a little aside like the end of a curl - and over it a rounded cross-
    section (half an ellipse) whose rim is knife-thin: the lock's edge lies on what is under it, so no wall, step or tab
    can show anywhere along the outline. Its thickness thins down the length and domes to nothing over the round end,
    whose gap to the skin closes too (the tip tucks in). The hidden root end, under the cap, tapers the same way.
    Locks are built one after the other in layers, each draped over the skin AND the locks before it (rays toward the
    head's axis, then an envelope so a lock bridges an under-lock's edge instead of folding into it) with a real gap
    (`gap`, never under 0.8 mm: no two surfaces in one place), so they overlap like hair: wide roots side by side under
    the band, the rounded ends at different heights - the lower edge is a run of rounded tips of different sizes. Kept
    inside the cap (`cap_clear` under its inner surface). Joined into the hair object (its curl texture is the hair's).
    spec hair.fringe: {style: 'tufts', span, locks, len: [min, max], width: [min, max] m, thick, thin (0..1 along),
    end_r (end radius / half-width), root_len, gap, tip_gap, belly, sweep_deg: [min, max], hook (share of locks that
    turn further), strays, stray_len, stray_width, rows, end_rows, cols, drape, cap_clear, seed}"""
    import random as _r
    from mathutils.bvhtree import BVHTree
    hs = spec.get('hair', {})
    fr = hs.get('fringe') or {}
    rg = _r.Random(hs.get('seed', 3) * 31 + fr.get('seed', 7))
    m = ctx.m
    yc = m['skull_center'][1]
    brow, crown = m['brow_top_z'], m['crown_z']
    bmc = bmesh.new(); bmc.from_mesh(hg.data); bmc.transform(hg.matrix_world)
    cap_all = BVHTree.FromBMesh(bmc)
    bmesh.ops.delete(bmc, geom=[f for f in bmc.faces if f.material_index != 0], context='FACES')
    cap = BVHTree.FromBMesh(bmc)
    z_top = max((v.co.z for v in bmc.verts), default=crown)   # r16: a kerchief's front edge can sit above crown - 1 cm
    bmc.free()
    # the skin alone (the visible body faces): the first base every lock lies on
    me = ctx.human.data
    gi = ctx.human.vertex_groups['body'].index
    vis = set(v.index for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
    skin_bm = bmesh.new(); skin_bm.from_mesh(me); skin_bm.verts.ensure_lookup_table()
    bmesh.ops.delete(skin_bm, geom=[f for f in skin_bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
    skin_bm.transform(ctx.human.matrix_world)

    def radial(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))

    def r_out(tree, th, z, far=0.25):   # the outermost surface of `tree` at (angle, height): a ray toward the axis
        d = radial(th); o = Vector((0.0, yc, z))
        hit = tree.ray_cast(o + d * far, -d, far)
        return (hit[0] - o).length if hit[0] is not None else None

    def r_cap(th, z, r_from):           # the cap's inner surface beyond radius r_from: a ray out from inside the head
        d = radial(th); o = Vector((0.0, yc, z))
        hit = cap_all.ray_cast(o + d * max(0.0, r_from - 0.004), d, 0.3)
        return (hit[0] - o).length if hit[0] is not None else 9.0

    span = fr.get('span', 52)
    # the cap's lower edge every 2 deg (the lowest height at which a ray out from the head's axis still meets the crown)
    grid = list(range(-int(span) - 30, int(span) + 31, 2))
    zg = []
    for th in grid:
        d = radial(th); z, last = max(crown - 0.01, z_top), None
        while z > brow - 0.04:
            hit = cap.ray_cast(Vector((0, yc, z)), d, 0.25)
            if hit[0] is None and last is not None:
                break
            if hit[0] is not None:
                last = z
            z -= 0.001
        zg.append(last if last is not None else brow + 0.03)
    for _ in range(2):
        zg = [(zg[max(0, k - 1)] + 2 * zg[k] + zg[min(len(zg) - 1, k + 1)]) / 4 for k in range(len(zg))]

    def cap_edge(th):
        f = (th - grid[0]) / 2.0
        i = max(0, min(len(grid) - 2, int(math.floor(f)))); t = min(1.0, max(0.0, f - i))
        return zg[i] * (1 - t) + zg[i + 1] * t

    # the hair shell where it shows under the cap's edge (the mop's sides) is part of the base too: the end locks lie ON
    # it; under the cap (and at the front, where the shell ends at the band) the locks root on the skin, in the hair
    hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
    kill = []
    for f in hb.faces:
        cc = f.calc_center_median()
        if cc.y > yc or cc.z > cap_edge(math.degrees(math.atan2(cc.x, -(cc.y - yc)))) - fr.get('shell_below', 0.003):
            kill.append(f)
    bmesh.ops.delete(hb, geom=kill, context='FACES')
    tmpme = bpy.data.meshes.new('_hb'); hb.to_mesh(tmpme); hb.free(); skin_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)

    n = fr.get('locks', 11)
    lmin, lmax = fr.get('len', (0.013, 0.028))
    wmin, wmax = fr.get('width', (0.014, 0.022))
    locks = []
    wv = fr.get('w_var', (0.8, 1.2))
    for i in range(n):
        pj = fr.get('pos_jit', 0.35)   # r17 (verify-r11 #7, "a row of even drips"): clumps and gaps along the band
        c = -span + 2 * span * (i + rg.uniform(-pj, pj)) / max(1, n - 1)
        front = max(0.0, math.cos(math.radians(c) * 1.25))
        hook = rg.random() < fr.get('hook', 0.35) and abs(c) <= fr.get('hook_span', 1.0) * span   # r16 Lark: no hooks at the temples
        # curls turn either way (a little more often away from the middle, as hair combed down over a round head does;
        # with `part_deg` the middle is a side parting: r16 Lark, her waves swept from a parting over her left brow)
        part = fr.get('part_deg', 0.0)
        sgn = (1 if c > part else -1) if rg.random() < fr.get('outward', 0.6) else (-1 if c > part else 1)
        sw = sgn * rg.uniform(*fr.get('sweep_deg', (8.0, 26.0))) * (fr.get('hook_mul', 2.2) if hook else 1.0)
        sw *= 1.0 - fr.get('end_sweep_fade', 0.0) * (abs(c) / max(1.0, span)) ** 2   # r16 Lark: the end locks lie along the temple
        locks.append(dict(c=c, L=(lmin + (lmax - lmin) * front ** 1.2) * rg.uniform(*fr.get('l_var', (0.78, 1.15))),
                          W=(wmin + (wmax - wmin) * front) * rg.uniform(*wv), sweep=sw,
                          T=fr.get('thick', 0.0042) * rg.uniform(0.85, 1.15) * (0.75 + 0.25 * front),
                          up=rg.uniform(-1.0, 1.0) * fr.get('root_jit', 0.0), layer=0))
    # layers: every other lock (by position) lies over its neighbours, with a few swapped so no regular alternation shows
    order = sorted(range(n), key=lambda k: locks[k]['c'])
    for j, k in enumerate(order):
        locks[k]['layer'] = (j % 2) if rg.random() > fr.get('layer_swap', 0.25) else 1 - (j % 2)
    for i in range(fr.get('strays', 0)):   # short narrow curls on top, between the big ones, ending at other heights
        c = rg.uniform(-span * 0.85, span * 0.85)
        front = max(0.0, math.cos(math.radians(c) * 1.25))
        locks.append(dict(c=c, L=fr.get('stray_len', 0.6) * (lmin + (lmax - lmin) * front ** 1.2) * rg.uniform(0.7, 1.0),
                          W=rg.uniform(*fr.get('stray_width', (0.008, 0.011))),
                          sweep=rg.choice((-1, 1)) * rg.uniform(*fr.get('sweep_deg', (8.0, 26.0))) * fr.get('stray_hook', 1.6),
                          T=fr.get('thick', 0.0042) * 0.7, up=rg.uniform(-1.0, 1.0) * fr.get('root_jit', 0.0), layer=2))
    locks.sort(key=lambda lk: lk['layer'])
    gap, tip_gap = fr.get('gap', 0.0011), fr.get('tip_gap', 0.0008)
    belly, thin = fr.get('belly', 0.0008), fr.get('thin', 0.45)
    C = fr.get('cols', 6); RS = fr.get('rows', 5); RE = fr.get('end_rows', 4)
    root_len = fr.get('root_len', 0.007)
    root_up = fr.get('root_up', 0.004)
    drape = fr.get('drape', 0.4)          # how steeply (radius per metre) a lock may fall away from a high point under it
    cap_clear = fr.get('cap_clear', 0.0015)
    lumps = fr.get('lumps', 0.0)
    out = bmesh.new()
    built = bmesh.new()
    # r19 (verify-r13 #6: the locks "read as a row of chunky faceted coffee-bean lumps"): with `flow` the locks carry a
    # 'hairflow' attribute (along the lock from its root, across it, how full it is there) for a combed-strand material
    # (_wave_mat's flow streaks) - strands running down each lock instead of the curl crowns' highlight dome on every lock
    _flow = fr.get('flow')
    _hf = out.verts.layers.float_color.new('hairflow') if _flow else None
    tris0 = 0
    # across: denser toward the rims (where the half-ellipse turns down)
    U = [-math.cos(math.pi * k / (C - 1)) for k in range(C)]
    for li, lk in enumerate(locks):
        base_bm = skin_bm.copy()
        if built.verts:
            tmpme = bpy.data.meshes.new('_lk'); built.to_mesh(tmpme); base_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)
        tree = BVHTree.FromBMesh(base_bm); base_bm.free()
        c, L, W, T = lk['c'], lk['L'], lk['W'], lk['T']
        r0 = r_out(tree, c, cap_edge(c) - 0.005) or 0.09
        hw0 = 0.5 * W
        re = min(fr.get('end_r', 0.7) * hw0, 0.45 * L)   # the round end's radius (the lock narrows to it)
        s_end = L - re
        # rows: (s along the lock from the band, half-width, thickness factor); s < 0: the hidden root end under the cap
        rows = [(-root_len, 0.55 * hw0, 0.0)] + ([(-0.5 * root_len, 0.85 * hw0, 0.7)] if fr.get('root_rows', 2) > 1 else [])
        for j in range(RS):
            s = s_end * j / max(1, RS - 1)
            rows.append((s, hw0 + (re - hw0) * (s / max(1e-6, s_end)), 1.0))
        for k in range(1, RE + 1):
            b = 0.5 * math.pi * k / RE
            rows.append((s_end + re * math.sin(b), re * math.cos(b), math.cos(b)))
        # the centre line in the head's unrolled cylinder (x = arc length at r0, z): leaves the band going straight down
        # and turns aside toward its end (a curl's sweep), the turn growing with the square of the distance
        sw = math.radians(lk['sweep'])
        tp = fr.get('turn_pow', 2.0)   # how late along the lock the turn comes (1: evenly, 2: at the end)
        z0 = cap_edge(c) + root_up + lk.get('up', 0.0)
        cl = []
        x, z, sp = r0 * math.radians(c), z0, -root_len
        for (s, hw, tf) in rows:
            while sp < s - 1e-9:   # integrate the heading in 1 mm steps
                ds = min(0.001, s - sp)
                a = sw * max(0.0, (sp + 0.5 * ds) / L) ** tp
                x += math.sin(a) * ds; z -= math.cos(a) * ds; sp += ds
            a = sw * max(0.0, s / L) ** tp
            cl.append((x, z, a, s, hw, tf))
        # sample the base (skin + the locks built before) under every vertex
        verts = []
        for (x, z, a, s, hw, tf) in cl:
            row = []
            npts = 1 if hw < 1e-6 else C
            for k in range(npts):
                u = 0.0 if npts == 1 else U[k]
                px = x + math.cos(a) * u * hw      # across the heading
                pz = z + math.sin(a) * u * hw
                th = math.degrees(px / r0)
                rb = r_out(tree, th, pz)
                row.append([th, pz, rb if rb is not None else r0, u, s, tf])
            verts.append(row)
        # drape: no vertex's base lower than a high point near it minus `drape` per metre (a lock bridges an under-lock's
        # rim and the band's edge of the hair under the cap instead of folding into them)
        flat = [v for row in verts for v in row]
        pos = [Vector((r0 * math.radians(v[0]), 0.0, v[1])) for v in flat]
        rb0 = [v[2] for v in flat]
        for i_, v in enumerate(flat):
            v[2] = max(rb0[j_] - drape * (pos[i_] - pos[j_]).length for j_ in range(len(flat)))
        for _ in range(2):   # and a light smoothing of that base along each row and column
            for row in verts:
                if len(row) > 2:
                    sm = [row[0][2]] + [max(row[k][2], (row[k - 1][2] + 2 * row[k][2] + row[k + 1][2]) / 4) for k in range(1, len(row) - 1)] + [row[-1][2]]
                    for k in range(len(row)):
                        row[k][2] = sm[k]
        bmv = []; bmd = []
        for j, row in enumerate(verts):
            brow_ = []; drow_ = []
            for (th, pz, rb, u, s, tf) in row:
                along = max(0.0, s) / L
                tt = T * (1.0 - thin * along) * tf * math.sqrt(max(0.0, 1.0 - u * u))
                g = gap + (tip_gap - gap) * along ** 2 + belly * math.sin(math.pi * min(1.0, max(0.0, along)))
                g *= 1.0 if s >= 0 else (1.0 + s / root_len * 0.3)
                if lumps and tt > 0.0:   # curl lumps on the lock's top, none at its rim (the rim stays on what is under it)
                    q = Vector((th * 0.0017 * r0 * 57.3, pz, li * 0.37)) * fr.get('lump_freq', 210.0)
                    tt = max(0.0, tt + lumps * (tt / max(1e-6, T)) * _noise.noise(q))
                rr = rb + g + tt
                rc = r_cap(th, pz, rb)
                if rr > rc - cap_clear:      # hidden root: never through the cap
                    rr = max(rb + 0.0008, rc - cap_clear)
                p = Vector((0.0, yc, pz)) + radial(th) * rr
                brow_.append(p)
                drow_.append((s + li * 0.37, u * hw0 + li * 0.11, tt / max(1e-6, T)))
            bmv.append(brow_); bmd.append(drow_)
        for B_ in (out, built):
            vv = [[B_.verts.new(p) for p in row] for row in bmv]
            if B_ is out and _hf is not None:
                for row_v, row_d in zip(vv, bmd):
                    for v_, d_ in zip(row_v, row_d):
                        v_[_hf] = (d_[0], d_[1], d_[2], 1.0)
            for j in range(len(vv) - 1):
                A, Bn = vv[j], vv[j + 1]
                if len(Bn) == 1:
                    for k in range(len(A) - 1):
                        B_.faces.new((A[k], Bn[0], A[k + 1]))
                else:
                    for k in range(len(A) - 1):
                        B_.faces.new((A[k], Bn[k], Bn[k + 1], A[k + 1]))
        tris0 += sum(2 * (len(bmv[j]) - 1) if len(bmv[j + 1]) > 1 else len(bmv[j]) - 1 for j in range(len(bmv) - 1))
    skin_bm.free(); built.free()
    # every face out from the head (the winding above follows the left-to-right columns; check one face and flip all)
    out.normal_update()
    flip = 0
    for f in out.faces:
        cc = f.calc_center_median()
        d = Vector((cc.x, cc.y - yc, 0.0))
        flip += 1 if f.normal.dot(d) < 0 else -1
    if flip > 0:
        bmesh.ops.reverse_faces(out, faces=list(out.faces))
    out.normal_update()
    mat = hair.data.materials[0] if hair.data.materials else None
    if _flow:
        import copy as _cp
        _sp = _cp.deepcopy(spec)
        _sp.setdefault('hair', {})['front_waves'] = dict(fr.get('mat') or {}, flow=_flow)
        mat = _wave_mat(_sp)
    sheet = geo.obj_from_bm('hair_fringe', out, mat, smooth=True, recalc=False)
    geo.rigid_weights(sheet, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    sheet.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    log(f'fringe tufts: {n} locks + {len(locks) - n} strays, {min(l["L"] for l in locks) * 1000:.0f}..{max(l["L"] for l in locks) * 1000:.0f} mm long, '
        f'{min(l["W"] for l in locks) * 1000:.0f}..{max(l["W"] for l in locks) * 1000:.0f} mm wide, {tris0} tris; cap edge '
        f'{min(zg) - brow:+.3f}..{max(zg) - brow:+.3f} above the brow, {tri_count(hair)} hair tris')


def cull_under(hair, cover, yc, reach=0.02, samples=True, log_name='sheet'):
    """r19 (verify-r13 #2/#9: on the auxiliary the new front sheet lay 0.25-0.4 mm over the hair shell just under the
    garrison cap's band - two hair layers a hair apart, a z-fight candidate in every pose - and the civilian's sheet
    over hers likewise): the hair faces the outer sheet `cover` hides are removed instead of kept a fraction of a mm
    under it. A face goes when every corner, its centre and its edge midpoints lie under the sheet - the ray from the
    head's axis out through the point meets `cover` beyond it within `reach` - so what remains under the sheet's edges
    is only the faces it does not cover all round (they cross it steeply where the sheet dives into the hair)."""
    from mathutils.bvhtree import BVHTree
    cb = bmesh.new(); cb.from_mesh(cover.data); cb.transform(cover.matrix_world)
    tree = BVHTree.FromBMesh(cb); cb.free()
    bm = bmesh.new(); bm.from_mesh(hair.data)
    M = hair.matrix_world; Mi = M.inverted()
    bm.verts.ensure_lookup_table()
    W = [M @ v.co for v in bm.verts]

    def covered(p):
        a = Vector((0.0, yc, p.z))
        d = p - a; L = d.length
        if L < 1e-6:
            return False
        d /= L
        hit = tree.ray_cast(p - d * 0.0002, d, reach)
        return hit[0] is not None
    vc = [covered(p) for p in W]
    dead = []
    for f in bm.faces:
        if not all(vc[v.index] for v in f.verts):
            continue
        if samples:
            pts = [sum((W[v.index] for v in f.verts), Vector()) / len(f.verts)]
            vs = list(f.verts)
            pts += [(W[vs[k].index] + W[vs[(k + 1) % len(vs)].index]) * 0.5 for k in range(len(vs))]
            if not all(covered(p) for p in pts):
                continue
        dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(hair.data); bm.free(); hair.data.update()
    log(f'cull under {log_name}: {len(dead)} hair faces hidden under it removed')
    return len(dead)


def _wave_mat(spec):
    """r17: the civilian Lark's front hair material - combed strands running ALONG her set waves (the hair swept sideways
    from the parting: streaks stretched along x in object space, with a strand bump and coarse lighter/darker clumps),
    not the Voronoi curl crowns of the curly mass (hair.curl_tex) that made the r16 tufts read as clay or bark plates"""
    hs = spec.get('hair', {})
    fw = hs.get('front_waves', {})
    m = SK.hair_material(spec)
    m.name = 'hair_waves'
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    for n in nt.nodes:
        if n.type == 'MAPPING':
            n.inputs['Scale'].default_value = tuple(fw.get('streak_scale', (0.07, 1.0, 1.0)))
        if n.type == 'TEX_NOISE':
            n.inputs['Scale'].default_value = fw.get('streak_freq', 300.0)
            n.inputs['Detail'].default_value = 6
    nz = next((n for n in nt.nodes if n.type == 'TEX_NOISE'), None)
    if nz is not None:
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = fw.get('strand_bump', 0.5)
        bump.inputs['Distance'].default_value = fw.get('strand_dist', 0.0007)
        nt.links.new(nz.outputs['Fac'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], p.inputs['Normal'])
    tc = nt.nodes.new('ShaderNodeTexCoord')
    cl = nt.nodes.new('ShaderNodeTexNoise'); cl.inputs['Scale'].default_value = 45.0; cl.inputs['Detail'].default_value = 2
    nt.links.new(tc.outputs['Object'], cl.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = fw.get('clump_lo', 0.78); mr.inputs['To Max'].default_value = fw.get('clump_hi', 1.2)
    nt.links.new(cl.outputs['Fac'], mr.inputs['Value'])
    lk = p.inputs['Base Color'].links
    if lk:
        src = lk[0].from_socket
        mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'
        nt.links.new(src, mul.inputs[0]); nt.links.new(mr.outputs[0], mul.inputs['Scale'])
        nt.links.new(mul.outputs[0], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = max(hs.get('rough', 0.72), fw.get('rough', 0.7))
    FL = fw.get('flow')
    if FL:
        # r19 (verify-r13 #3): the strands follow the set waves - streaks along the flow lines (the sheet's 'hairflow'
        # attribute: along, across, crest), lighter on the crests and dark in the grooves between them, so the waves read
        # in the baked albedo whatever the light (the r17/r18 sheet carried object-space streaks along x only)
        at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'hairflow'; at.attribute_type = 'GEOMETRY'
        sx = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(at.outputs['Vector'], sx.inputs['Vector'])
        cb = nt.nodes.new('ShaderNodeCombineXYZ')
        m1 = nt.nodes.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; m1.inputs[1].default_value = FL.get('strand_across', 260.0)
        m2 = nt.nodes.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; m2.inputs[1].default_value = FL.get('strand_along', 9.0)
        nt.links.new(sx.outputs['Y'], m1.inputs[0]); nt.links.new(sx.outputs['X'], m2.inputs[0])
        nt.links.new(m1.outputs[0], cb.inputs['X']); nt.links.new(m2.outputs[0], cb.inputs['Y'])
        st = nt.nodes.new('ShaderNodeTexNoise'); st.inputs['Scale'].default_value = 1.0; st.inputs['Detail'].default_value = 5
        nt.links.new(cb.outputs['Vector'], st.inputs['Vector'])
        sm = nt.nodes.new('ShaderNodeMapRange'); sm.inputs['To Min'].default_value = FL.get('strand_lo', 0.72); sm.inputs['To Max'].default_value = FL.get('strand_hi', 1.28)
        nt.links.new(st.outputs['Fac'], sm.inputs['Value'])
        cs = nt.nodes.new('ShaderNodeMapRange')
        cs.inputs['To Min'].default_value, cs.inputs['To Max'].default_value = tuple(FL.get('crest_shade', [0.58, 1.3]))
        nt.links.new(sx.outputs['Z'], cs.inputs['Value'])
        k1 = nt.nodes.new('ShaderNodeMath'); k1.operation = 'MULTIPLY'
        nt.links.new(sm.outputs[0], k1.inputs[0]); nt.links.new(cs.outputs[0], k1.inputs[1])
        lk = p.inputs['Base Color'].links
        if lk:
            src = lk[0].from_socket
            mul2 = nt.nodes.new('ShaderNodeVectorMath'); mul2.operation = 'SCALE'
            nt.links.new(src, mul2.inputs[0]); nt.links.new(k1.outputs[0], mul2.inputs['Scale'])
            nt.links.new(mul2.outputs[0], p.inputs['Base Color'])
        bump = next((n for n in nt.nodes if n.type == 'BUMP'), None)
        if bump is not None:   # the strand bump along the flow too
            nt.links.new(st.outputs['Fac'], bump.inputs['Height'])
            bump.inputs['Strength'].default_value = FL.get('strand_bump', 0.6)
    return m


def front_waves(ctx, spec, hair, hg):
    """r17 (verify-r11 #2: the civilian Lark's 10 'set waves' - r16 tufts - "render as lumpy faceted chunks like clay or
    bark plates, with hard polygon silhouettes and a jagged shard at the left end"; r14's roll pieces were "three smooth
    faceted tubes"). The hair that shows between the kerchief's front edge and her hairline is ONE continuous sheet of
    set hair, as a 1940s woman's front under a headscarf: a height field over the head's cylinder (angle, height) on the
    skin and the hair shell, dense enough to stay smooth (nu x nv), lying on them with a real gap. Its thickness: a rounded
    lip at the hairline (a quarter circle up from the skin - hair turned under, never a knife edge or a wall), the most
    volume a third of the way up, tucked away under the kerchief's edge (kept `cap_clear` inside it). Over it, broad set
    waves - ridges slanting across the sweep from a side parting over her left brow, irregular in phase and height - and
    low lumps; the lower edge wanders a few mm up and down (no ruler line). At her right temple the sheet swells into the
    portrait's soft barrel roll (a rounded ridge along the lip, part of the same sheet: no tube ends). Both ends thin into
    the hair shell before the side waves begin. Its own material: combed strands along the waves (_wave_mat).
    spec hair.front_waves: {span, nu, nv, below, tuck, vol, vol_at, lip, lip_s, waves: [amp, count, slant_deg],
    roll: {th, width, r, s}, lumps, lump_freq, edge_jag, part_deg, part_depth, end_fade, gap, cap_clear, seed}"""
    from mathutils.bvhtree import BVHTree
    hs = spec.get('hair', {})
    fw = hs.get('front_waves') or {}
    m = ctx.m
    yc = m['skull_center'][1]
    brow, crown = m['brow_top_z'], m['crown_z']
    bmc = bmesh.new(); bmc.from_mesh(hg.data); bmc.transform(hg.matrix_world)
    cap_all = BVHTree.FromBMesh(bmc)
    bmesh.ops.delete(bmc, geom=[f for f in bmc.faces if f.material_index != 0], context='FACES')
    cap = BVHTree.FromBMesh(bmc)
    z_top_cap = max((v.co.z for v in bmc.verts), default=crown)
    bmc.free()
    # the base: the visible skin and the hair shell (the sheet lies on whichever is outermost)
    me = ctx.human.data
    gi = ctx.human.vertex_groups['body'].index
    vis = set(v.index for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
    base_bm = bmesh.new(); base_bm.from_mesh(me); base_bm.verts.ensure_lookup_table()
    bmesh.ops.delete(base_bm, geom=[f for f in base_bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
    base_bm.transform(ctx.human.matrix_world)
    hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
    tmpme = bpy.data.meshes.new('_hb'); hb.to_mesh(tmpme); base_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)
    base = BVHTree.FromBMesh(base_bm)
    # the hair shell's lower edge in front (its lowest vertex near each angle)
    HV = [hair.matrix_world @ v.co for v in hair.data.vertices]
    hb.free(); base_bm.free()

    def radial(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))

    def r_out(tree, th, z, far=0.25):
        d = radial(th); o = Vector((0.0, yc, z))
        hit = tree.ray_cast(o + d * far, -d, far)
        return (hit[0] - o).length if hit[0] is not None else None

    def r_cap(th, z, r_from):
        d = radial(th); o = Vector((0.0, yc, z))
        hit = cap_all.ray_cast(o + d * max(0.0, r_from - 0.004), d, 0.3)
        return (hit[0] - o).length if hit[0] is not None else 9.0

    span = fw.get('span', 62.0)
    grid = list(range(-int(span) - 6, int(span) + 7, 2))
    zg = []
    for th in grid:   # the kerchief's lower edge, searched from its own top down (as fringe_tufts)
        d = radial(th); z, last = max(crown - 0.01, z_top_cap), None
        while z > brow - 0.04:
            hit = cap.ray_cast(Vector((0, yc, z)), d, 0.25)
            if hit[0] is None and last is not None:
                break
            if hit[0] is not None:
                last = z
            z -= 0.001
        zg.append(last if last is not None else brow + 0.06)
    hl = []
    for th in grid:   # the hair shell's lowest point in front at this angle
        zs = [q.z for q in HV if q.y < yc - 0.02 and abs(math.degrees(math.atan2(q.x, -(q.y - yc))) - th) < 4.0]
        hl.append(min(zs) if zs else brow + 0.035)
    for _ in range(3):
        zg = [(zg[max(0, k - 1)] + 2 * zg[k] + zg[min(len(zg) - 1, k + 1)]) / 4 for k in range(len(zg))]
        hl = [(hl[max(0, k - 1)] + 2 * hl[k] + hl[min(len(hl) - 1, k + 1)]) / 4 for k in range(len(hl))]

    def interp(arr, th):
        f = (th - grid[0]) / 2.0
        i = max(0, min(len(grid) - 2, int(math.floor(f)))); t = min(1.0, max(0.0, f - i))
        return arr[i] * (1 - t) + arr[i + 1] * t

    fp = fw.get('footprint_cull')
    if fp:
        # r19 (the r19e ledge): the hair shell's big faces under the sheet's band - partly under the kerchief, partly
        # below its edge - were neither covered all round (cull_under) nor tucked away (tuck_hair: under the cloth only),
        # and where the sheet tucks in under the kerchief they came out through it as dark shards. Every shell face whose
        # centre lies in the sheet's footprint (angle within span - end_keep, from the band's lower edge up into the
        # kerchief) goes before the sheet is laid; the scalp under it is tinted as hair (skin.scalp_under_hair)
        ek = fp.get('end_keep', 6.0)
        hb2 = bmesh.new(); hb2.from_mesh(hair.data); Mh = hair.matrix_world
        dead = []
        for f in hb2.faces:
            c = Mh @ f.calc_center_median()
            if c.y > yc - 0.01:
                continue
            th_c = math.degrees(math.atan2(c.x, -(c.y - yc)))
            if abs(th_c) > span - ek:
                continue
            if c.z < interp(hl, th_c) - fw.get('below', 0.009) - 0.002 or c.z > interp(zg, th_c) + fw.get('tuck', 0.008) + fp.get('above', 0.02):
                continue
            dead.append(f)
        bmesh.ops.delete(hb2, geom=dead, context='FACES')
        bmesh.ops.delete(hb2, geom=[v for v in hb2.verts if not v.link_faces], context='VERTS')
        hb2.to_mesh(hair.data); hb2.free(); hair.data.update()
        # the base again, without them
        base_bm = bmesh.new(); base_bm.from_mesh(me); base_bm.verts.ensure_lookup_table()
        bmesh.ops.delete(base_bm, geom=[f for f in base_bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
        base_bm.transform(ctx.human.matrix_world)
        hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
        tmpme = bpy.data.meshes.new('_hb'); hb.to_mesh(tmpme); base_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)
        base = BVHTree.FromBMesh(base_bm); hb.free(); base_bm.free()
        log(f'front waves: {len(dead)} shell faces in the sheet\'s footprint removed')

    rnd = random.Random(hs.get('seed', 3) * 13 + fw.get('seed', 5))
    ph = [rnd.uniform(0, 6.283) for _ in range(6)]
    NU, NV = fw.get('nu', 41), fw.get('nv', 13)
    below, tuck = fw.get('below', 0.009), fw.get('tuck', 0.008)
    vol, vol_at = fw.get('vol', 0.011), fw.get('vol_at', 0.36)
    lip, lip_s = fw.get('lip', 0.0045), fw.get('lip_s', 0.14)
    WA, WN, WS = fw.get('waves', [0.0028, 2.4, 32.0])
    rl = fw.get('roll', {})
    lumps, lfreq = fw.get('lumps', 0.0011), fw.get('lump_freq', 75.0)
    jag = fw.get('edge_jag', 0.003)
    part, pdepth = fw.get('part_deg', 20.0), fw.get('part_depth', 0.0025)
    end_fade = fw.get('end_fade', 0.22)
    gap, cap_clear = fw.get('gap', 0.0012), fw.get('cap_clear', 0.0015)
    r0 = r_out(base, 0.0, brow + 0.05) or 0.09

    # r19 (verify-r13 #3: "from the front the front hair still reads as the same smooth, flat brown visor band ... no
    # legible set waves"): the r17/r18 waves were ridges slanting UP the band from the hairline to the kerchief - from the
    # front, under a light from above, near-vertical ridges barely shade. `flow` lays the set waves the way 1940s set
    # hair runs: strand bundles swept from the parting across the forehead (along), S-curving up and down as they go
    # (s_amp over s_len), stacked in rounded ridges with sharp grooves between them (period across the band, sharp > 1:
    # broad crests, narrow dark grooves) - ridges that run ACROSS the face catch the light on top and shade underneath.
    # The lower edge is the lowest flow line, so it undulates with the S (no ruler line). Every vertex carries
    # 'hairflow' (along, across, crest) for the material: strands along the flow and light crests / dark grooves.
    FL = fw.get('flow')
    flow_ph = [rnd.uniform(0, 6.283) for _ in range(4)]

    def flow_S(th):
        """the S: the flow lines' vertical offset (m) at angle th, from the parting outward"""
        if not FL:
            return 0.0
        al = r0 * math.radians(abs(th - part))
        side = 1.0 if th > part else -1.0
        S = FL.get('s_amp', 0.004) * math.sin(2 * math.pi * al / FL.get('s_len', 0.05) + flow_ph[0] * (0.5 + 0.5 * side))
        S += FL.get('s_jit', 0.0012) * _noise.noise(Vector((al * 40.0, side * 1.3, flow_ph[1])))
        return S * min(1.0, al / FL.get('part_ease', 0.012))   # flat at the parting itself

    def flow_at(th, z, zb_):
        """(along, across, ridge -1..1, crest 0..1) of a point of the sheet"""
        al = r0 * math.radians(abs(th - part))
        ac = z - (zb_ + flow_S(th))
        per = FL.get('period', 0.011) * (1.0 + FL.get('per_jit', 0.12) * _noise.noise(Vector((al * 25.0, 0.7, flow_ph[2]))))
        q = ac / per + FL.get('q_jit', 0.25) * _noise.noise(Vector((al * 60.0, ac * 60.0, flow_ph[3]))) + FL.get('phase', 0.0)
        g = 0.5 + 0.5 * math.cos(2 * math.pi * q)          # 1 on a crest, 0 in a groove
        cr = g ** (1.0 / FL.get('sharp', 1.8))              # broad crests, narrow grooves
        return al, ac, 2.0 * cr - 1.0, cr

    def thick(u, s, th, z):
        """the sheet's height over its base at (u in -1..1 across, s 0..1 up)"""
        # from the lip's thickness at the edge (the rows below s 0 turn it under) up to the swell and down to the tuck
        if s < lip_s:
            t = lip
        else:
            q = (s - lip_s) / max(1e-6, vol_at - lip_s)
            if s <= vol_at:
                t = lip + (vol - lip) * (0.5 - 0.5 * math.cos(math.pi * min(1.0, q)))
            else:
                q2 = (s - vol_at) / max(1e-6, 1.0 - vol_at)
                t = vol * (1.0 - 0.75 * q2 ** 1.4)
        x = r0 * math.radians(th)
        if FL:   # r19: ridges along the flow (see flow_at), full height from just over the roots to under the cap
            _al, _ac, rg_, _cr = flow_at(th, z, _zb_now[0])
            t += FL.get('amp', 0.0022) * rg_ * min(1.0, s / FL.get('amp_s0', 0.12)) * (1.0 - FL.get('amp_top', 0.35) * s)
        else:
            # set waves: ridges slanted across the sweep (away from the parting both ways), wobbling in phase and height
            side = 1.0 if th > part else -1.0
            a = math.radians(WS) * side
            w = math.sin(2 * math.pi * WN * ((x * math.cos(a) + (z - brow) * math.sin(a)) / 0.08) + ph[0]
                         + 1.2 * _noise.noise(Vector((x * 22.0, z * 22.0, ph[1]))))
            cp = fw.get('crest_pow', 1.0)   # r17b: > 1 narrows the crests and broadens the troughs (set finger waves)
            if cp != 1.0:
                w = 2.0 * ((0.5 + 0.5 * w) ** cp) - 1.0
            t += WA * w * (0.6 + 0.4 * _noise.noise(Vector((x * 9.0, z * 9.0, ph[2])))) * min(1.0, s / 0.25) * (1.0 - 0.6 * s)
        # low lumps (set curls under the comb)
        t += lumps * _noise.noise(Vector((x * lfreq, z * lfreq, ph[3])))
        # the parting: a shallow groove from the kerchief edge down a third of the sheet
        if pdepth:
            dp = abs(th - part)
            if dp < 4.0 and s > 0.55:
                t -= pdepth * (1.0 - dp / 4.0) * min(1.0, (s - 0.55) / 0.2)
        # the temples' rolls (the portrait: a big barrel roll swept up on her right, a smaller wave on her left): rounded
        # ridges along the lip, swelling and fading along the angle - part of the sheet, no tube ends
        for R_ in (rl if isinstance(rl, list) else [rl] if rl else []):
            dth = (th - R_.get('th', -50.0)) / max(1.0, R_.get('width', 34.0) * 0.5)
            if abs(dth) < 1.0:
                env = math.cos(0.5 * math.pi * dth) ** 2
                s0, s1 = R_.get('s', [0.0, 0.5])
                if s0 <= s <= s1:
                    v = (s - s0) / (s1 - s0) * 2.0 - 1.0          # -1..1 across the roll
                    t += R_.get('r', 0.011) * env * math.sqrt(max(0.0, 1.0 - v * v)) * (1.0 + 0.15 * _noise.noise(Vector((th * 0.2, s * 3.0, ph[5]))))
        return max(0.0, t)

    # each column's top: the kerchief's edge + tuck, but never where no kerchief lies over the sheet (its edge has a dip
    # there: a sheet tucked under a cap that is not there stood out above it as a flap)
    ztop = []
    for i in range(NU):
        th = span * (-1.0 + 2.0 * i / (NU - 1))
        zt = interp(zg, th) + tuck
        zb0 = interp(hl, th) - below
        while zt > zb0 + 0.015:
            rb_ = r_out(base, th, zt) or r0
            if r_cap(th, zt, rb_) < 9.0:
                break
            zt -= 0.001
        ztop.append(zt - 0.002)
    for _ in range(2):
        ztop = [min(ztop[k], (ztop[max(0, k - 1)] + 2 * ztop[k] + ztop[min(NU - 1, k + 1)]) / 4) for k in range(NU)]
    rb_env = None
    if fw.get('base_env', 0):
        # r19: the sheet lies on an ENVELOPE of the skin and the hair shell, not on their raw outer surface - the shell's
        # lower edge crosses the band, and a sheet laid over its 2-3 mm step carried the step as a ledge across the waves
        # (r19c). The base radius is tabled per column every mm of height, dilated (max over +-dz) and blurred; the
        # sheet is never nearer the base than that (true_gap checks it in 3-D afterwards)
        z0_ = brow - 0.035; nz_ = int((max(ztop) + 0.01 - z0_) / 0.001) + 2
        tab = [[r_out(base, span * (-1.0 + 2.0 * i / (NU - 1)), z0_ + k * 0.001) or r0 for k in range(nz_)] for i in range(NU)]
        dz_ = int(fw.get('base_env', 3))
        for _ in range(1):
            tab = [[max(row_[max(0, k - dz_):k + dz_ + 1]) for k in range(nz_)] for row_ in tab]
        for _ in range(3):
            tab = [[(row_[max(0, k - 1)] + 2 * row_[k] + row_[min(nz_ - 1, k + 1)]) / 4 for k in range(nz_)] for row_ in tab]
            tab = [[(tab[max(0, i - 1)][k] + 2 * tab[i][k] + tab[min(NU - 1, i + 1)][k]) / 4 for k in range(nz_)] for i in range(NU)]
        def rb_env(i, z):
            f_ = (z - z0_) / 0.001; k_ = max(0, min(nz_ - 2, int(math.floor(f_)))); t_ = min(1.0, max(0.0, f_ - k_))
            return tab[i][k_] * (1 - t_) + tab[i][k_ + 1] * t_
    rows = []
    flows = []   # r19: per row, per column (along, across, crest)
    _zb_now = [0.0]
    NL = fw.get('lip_rows', 3)
    tongue = fw.get('end_style') == 'tongue'
    # the lip rows first (bottom up): the sheet's lower edge turned under in a quarter circle of the lip's thickness, down
    # and in onto the skin - a rounded edge of hair, not the cut edge of a sheet
    for k in list(range(NL, 0, -1)) + list(range(NV)):
        lipr = k if len(rows) < NL else None
        s = 0.0 if lipr else k / (NV - 1)
        row = []; frow = []
        for i in range(NU):
            u = -1.0 + 2.0 * i / (NU - 1)
            th = span * u
            zb = interp(hl, th) - below + jag * _noise.noise(Vector((th * 0.055, 0.37, ph[4])))
            if FL:   # r19: the lower edge is the lowest flow line - it rises and dips with the S
                zb += FL.get('edge_follow', 1.0) * flow_S(th)
            zt = ztop[i]
            _zb_now[0] = zb
            if tongue:
                # r19: the ends are rounded tongues lying over the hair (no dive under it, no crossing at a shallow angle:
                # verify-r13 #2's 0.25 mm hair-on-hair band): over the last `end_fade` the band's height closes in a
                # half round about a line a third of the way up, the sheet keeping its gap
                et = min(1.0, (1.0 - abs(u)) / end_fade)
                hh = math.sqrt(max(0.0, 1.0 - (1.0 - et) ** 2))
                zc = zb + (zt - zb) * fw.get('tongue_at', 0.3)
                zb, zt = zc - (zc - zb) * hh, zc + (zt - zc) * hh
            # r17b: both ends fade out completely - every height (gap, lip, swell, waves, the temple roll) goes to nothing
            # and the sheet dives `end_dive` under what it lies on, so no cut edge stands at the temple (r17a kept a
            # quarter of the thickness and the roll at full height there: "a visor corner")
            e = min(1.0, (1.0 - abs(u)) / end_fade); e = e * e * (3 - 2 * e)
            if tongue:   # the tongue keeps a thin rolled edge's thickness to its tip
                e = fw.get('tongue_min', 0.25) + (1.0 - fw.get('tongue_min', 0.25)) * e
            dive = fw.get('end_dive', 0.0012)
            # r17b (the r17 jitter sweep: 10 000 px of the Lark's head views within 0.3 mm of the hair under the sheet):
            # the sheet's thickness fades over the whole end, but its gap holds until the last stretch (`dive_e`) and
            # then crosses into the hair steeply - a shallow crossing laid a wide band of the two surfaces within a hair
            # of each other
            de = fw.get('dive_e', 0.0)
            eg = e if de <= 0 else (lambda q: q * q * (3 - 2 * q))(min(1.0, e / de))
            if tongue or fw.get('end_style') == 'thin':
                eg = 1.0            # r19: the gap holds to the very end (the thickness alone fades): no crossing
            if lipr:
                T0 = thick(u, 0.0, th, zb) * e
                phi = 0.5 * math.pi * lipr / NL
                z = zb - T0 * math.sin(phi)
                rb = r_out(base, th, z) or r0
                rr = rb + (gap + dive) * eg - dive + T0 * math.cos(phi)
                row.append(Vector((0.0, yc, z)) + radial(th) * rr)
                continue
            z = zb + (zt - zb) * s
            rb = r_out(base, th, z) or r0
            if rb_env is not None:
                rb = max(rb, rb_env(i, z))
            # r17b: `root_s` > 0 - the hairline is the hair's roots, not a turned-under lip: over the lowest root_s of
            # the sheet it rises out of the skin (from end_dive under it), so no band edge stands off the forehead
            rs_ = fw.get('root_s', 0.0)
            if rs_ > 0:
                fr_ = min(1.0, s / rs_); fr_ = fr_ * fr_ * (3 - 2 * fr_)
                fg_ = min(1.0, s / (rs_ * fw.get('root_gap_s', 1.0))); fg_ = fg_ * fg_ * (3 - 2 * fg_)
                e = e * fr_; eg = eg * fg_
            rr = rb + (gap + dive) * eg - dive + thick(u, s, th, z) * e
            rc = r_cap(th, z, rb)
            fb = fw.get('fill_brim')
            if fb and rc >= 9.0 and s > 0.3:
                # r19: with the shell under the band removed (footprint_cull) "lie flat on the shell" put the sheet on the
                # SKIN just under the kerchief's edge - a dark gap under the brim, the hem standing 1.5-2 cm out over it.
                # Below the edge the sheet rises to meet the brim from under it: never further in than the brim's
                # inner radius (less cap_clear) minus `slope` x the height under the edge, over `reach` m
                zge = interp(zg, th)
                if z > zge - fb.get('reach', 0.012):
                    rce = r_cap(th, zge + 0.0008, rb)
                    if rce < 9.0:
                        rr = max(rr, rce - cap_clear - fb.get('slope', 0.5) * max(0.0, zge - z))
            elif rc >= 9.0 and s > 0.3:      # no kerchief over this point (its edge dips): lie flat on the hair shell
                rr = min(rr, rb + 0.0008)
            elif rr > rc - cap_clear:
                rr = max(rb + 0.0008, rc - cap_clear)
            row.append(Vector((0.0, yc, z)) + radial(th) * rr)
            if FL:
                al_, ac_, rg_, cr_ = flow_at(th, z, zb if not tongue else _zb_now[0])
                frow.append((al_, ac_, cr_ * min(1.0, s / 0.06 + 0.35)))
        rows.append(row); flows.append(frow)
    NV = len(rows)
    tg = fw.get('true_gap', 0.0)
    if tg > 0:
        # r19 (verify-r13 #2/#9): the gap above was kept along HORIZONTAL rays from the head's axis; near the kerchief or
        # the garrison cap the head slopes 50-70 deg, so a 0.8-1.2 mm horizontal gap was 0.1-0.4 mm along the surface's
        # normal - the auxiliary's sheet lay a hair over her shell just under the cap band. Every vertex and 4 x 4 samples
        # per quad keep `true_gap` (3-D distance) from the skin and the hair under them (pushed out along the nearest
        # surface's normal); the roots (rising out of the skin by design) are left alone
        rs0 = fw.get('root_s', 0.0) * fw.get('root_gap_s', 1.0)
        rs_row = [0.0 if (j < NL) else (j - NL) / max(1, NV - NL - 1) for j in range(NV)]
        ramp = [1.0 if rs0 <= 0 else (lambda q: q * q * (3 - 2 * q))(min(1.0, max(0.0, (rs_row[j] - rs0 * 0.5) / (rs0 * 0.5)))) for j in range(NV)]
        moved_tot = 0
        def need_at(p_):
            loc, nrm, _i, dist = base.find_nearest(p_, tg)
            if loc is None or dist >= tg:
                return 0.0, None
            if (p_ - loc).dot(nrm) < 0:
                return 0.0, None          # under the surface: a root or a crossing - not this pass
            return tg - dist, nrm
        for _it in range(fw.get('true_gap_iters', 6)):
            need = [[0.0] * NU for _ in range(NV)]
            ndir = [[None] * NU for _ in range(NV)]
            for j in range(NV):
                for i in range(NU):
                    d_, n_ = need_at(rows[j][i])
                    if n_ is not None:
                        need[j][i] = d_; ndir[j][i] = n_
            for j in range(NV - 1):
                for i in range(NU - 1):
                    P00, P10, P01, P11 = rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]
                    for a_ in (0.125, 0.375, 0.625, 0.875):
                        for b_ in (0.125, 0.375, 0.625, 0.875):
                            p_ = P00 * ((1 - a_) * (1 - b_)) + P10 * (a_ * (1 - b_)) + P01 * ((1 - a_) * b_) + P11 * (a_ * b_)
                            d_, n_ = need_at(p_)
                            if n_ is None:
                                continue
                            for (jj, ii, w) in ((j, i, (1 - a_) * (1 - b_)), (j, i + 1, a_ * (1 - b_)), (j + 1, i, (1 - a_) * b_), (j + 1, i + 1, a_ * b_)):
                                if w * 1.6 * d_ > need[jj][ii]:
                                    need[jj][ii] = min(d_, w * 1.6 * d_); ndir[jj][ii] = n_
            if max(max(r_) for r_ in need) < 1e-5:
                break
            # the push field is dilated and blurred over the grid (single-vertex pushes folded the r19a sheet into
            # shards at its lower edge), then ramped in over the roots
            for _ in range(2):
                need = [[max(need[j2][i2] for j2 in range(max(0, j - 1), min(NV, j + 2)) for i2 in range(max(0, i - 1), min(NU, i + 2)))
                         for i in range(NU)] for j in range(NV)]
            for _ in range(3):
                need = [[(2 * need[j][i] + sum(need[j2][i2] for j2, i2 in ((j - 1, i), (j + 1, i), (j, i - 1), (j, i + 1)) if 0 <= j2 < NV and 0 <= i2 < NU))
                         / (2 + sum(1 for j2, i2 in ((j - 1, i), (j + 1, i), (j, i - 1), (j, i + 1)) if 0 <= j2 < NV and 0 <= i2 < NU))
                         for i in range(NU)] for j in range(NV)]
            moved = 0
            for j in range(NV):
                for i in range(NU):
                    if need[j][i] < 1e-6:
                        continue
                    th_ = span * (-1.0 + 2.0 * i / (NU - 1))
                    rd = radial(th_)
                    nd = ndir[j][i] if ndir[j][i] is not None else rd
                    # radially out (the sheet stays a height field over angle and height: a push along each point's
                    # own normal let a lower ridge overtake the row above it and fold - the r19c shelf), by what the
                    # normal gap needs there
                    rows[j][i] = rows[j][i] + rd * (need[j][i] * 1.1 * ramp[j] / max(0.3, nd.dot(rd)))
                    moved += 1
            moved_tot += moved
        # the push must not carry the sheet out through the kerchief / cap: back under its inner surface by cap_clear
        # (radially, as it was built); the shell faces left closer than true_gap there are under the cap and the sheet
        # and go with cull_under
        nback = 0; held = {}
        for j in range(NV):
            for i in range(NU):
                p_ = rows[j][i]
                o_ = Vector((0.0, yc, p_.z)); d_ = Vector((p_.x, p_.y - yc, 0.0)); r_ = d_.length
                if r_ < 1e-6:
                    continue
                d_ /= r_
                hit = cap_all.ray_cast(o_ + d_ * max(0.0, r_ - 0.006), d_, 0.3)
                if hit[0] is None:
                    continue
                rc_ = (hit[0] - o_).length
                if r_ > rc_ - cap_clear:
                    held.setdefault(i, []).append((j, r_ - (rc_ - cap_clear)))
                    rows[j][i] = o_ + d_ * (rc_ - cap_clear); nback += 1
        # whole faces stay under the cloth too: a quad from a held row up under the kerchief down to a free row below its
        # edge cut through the kerchief's rolled hem between its corners (r19g: the sheet 1.35 mm out through the hem at
        # the front). 3 x 3 samples per quad; one outside `cap_clear` under the cloth pulls the quad's corners in
        for _it in range(6):
            pull = {}
            for j in range(NV - 1):
                for i in range(NU - 1):
                    P00, P10, P01, P11 = rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]
                    for a_ in (0.2, 0.5, 0.8):
                        for b_ in (0.2, 0.5, 0.8):
                            p_ = P00 * ((1 - a_) * (1 - b_)) + P10 * (a_ * (1 - b_)) + P01 * ((1 - a_) * b_) + P11 * (a_ * b_)
                            o_ = Vector((0.0, yc, p_.z)); d_ = Vector((p_.x, p_.y - yc, 0.0)); r_ = d_.length
                            if r_ < 1e-6:
                                continue
                            d_ /= r_
                            hit = cap_all.ray_cast(o_ + d_ * max(0.0, r_ - 0.006), d_, 0.3)
                            if hit[0] is None:
                                continue
                            need = r_ - ((hit[0] - o_).length - cap_clear)
                            if need <= 0:
                                continue
                            for (jj, ii, w) in ((j, i, (1 - a_) * (1 - b_)), (j, i + 1, a_ * (1 - b_)), (j + 1, i, (1 - a_) * b_), (j + 1, i + 1, a_ * b_)):
                                pull[(jj, ii)] = max(pull.get((jj, ii), 0.0), need * min(1.0, 2.2 * w))
            if not pull:
                break
            for (jj, ii), need in pull.items():
                p_ = rows[jj][ii]; d_ = Vector((p_.x, p_.y - yc, 0.0)); r_ = d_.length; d_ /= r_
                rows[jj][ii] = Vector((0.0, yc, p_.z)) + d_ * (r_ - need * 1.1)
                held.setdefault(ii, []).append((jj, need))
        # the rows held back under the kerchief's edge stepped in at once - a ledge across the waves (r19d). The rows
        # below a held one ease in toward it over `soft_tuck` (m) of height: each row goes in by the held row's deficit
        # times a smooth falloff, so the sheet rolls in under the edge (never below the base + true_gap)
        st_ = fw.get('soft_tuck', 0.0)
        if st_ > 0 and held:
            for i in range(NU):
                for j in range(NV):
                    best = 0.0
                    for (jj, dd) in held.get(i, []):
                        if jj <= j:
                            continue
                        dz_ = rows[jj][i].z - rows[j][i].z
                        if 0 < dz_ < st_:
                            w_ = 1.0 - dz_ / st_; w_ = w_ * w_ * (3 - 2 * w_)
                            best = max(best, dd * w_)
                    if best > 0:
                        p_ = rows[j][i]; d_ = Vector((p_.x, p_.y - yc, 0.0)); r_ = d_.length; d_ /= r_
                        lo_ = (r_out(base, math.degrees(math.atan2(p_.x, -(p_.y - yc))), p_.z) or r0) + tg
                        rows[j][i] = Vector((0.0, yc, p_.z)) + d_ * max(min(r_, lo_), r_ - best)
        log(f'front waves: true gap {tg * 1000:.1f} mm kept ({moved_tot} vertex pushes, {nback} held back under the cap)')
    bm = bmesh.new()
    fl_ = bm.verts.layers.float_color.new('hairflow') if FL else None   # (a vert layer added after the verts frees them)
    vv = [[bm.verts.new(p) for p in row] for row in rows]
    for j in range(NV - 1):
        for i in range(NU - 1):
            bm.faces.new((vv[j][i], vv[j][i + 1], vv[j + 1][i + 1], vv[j + 1][i]))
    bm.normal_update()
    flip = sum(1 if f.normal.dot(Vector((f.calc_center_median().x, f.calc_center_median().y - yc, 0.0))) < 0 else -1 for f in bm.faces)
    if flip > 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    # its UVs (u along the sweep, v up) in the hair's own layer: r17a named the layer 'flow', so the joined hair object's
    # 'UVMap' held zeros on every face of the sheet - zero-area islands the atlas packer handed the Cycles bake (a
    # segfault in the object sync, reproducible)
    uvl = bm.loops.layers.uv.new(hair.data.uv_layers.active.name if hair.data.uv_layers.active else 'UVMap')
    for j in range(NV):
        for i in range(NU):
            for lp in vv[j][i].link_loops:
                lp[uvl].uv = (i / (NU - 1), j / (NV - 1))
    if FL:   # r19: (along, across, crest) per vertex for the strand material (dm units: along/across x10)
        for j in range(NV):
            for i in range(NU):
                al_, ac_, cr_ = flows[j][i]
                vv[j][i][fl_] = (al_ * 10.0, ac_ * 10.0, cr_, 1.0)
    mat = _wave_mat(spec) if fw.get('mat', 'strands') == 'strands' else (hair.data.materials[0] if hair.data.materials else None)
    sheet = geo.obj_from_bm('hair_front', bm, mat, smooth=True, recalc=False)
    geo.rigid_weights(sheet, 'head', ctx.rig)
    if fw.get('cull_under', False):   # r19: the shell faces the sheet hides go (no layer a fraction of a mm under it)
        cull_under(hair, sheet, yc, reach=fw.get('cull_reach', 0.02), log_name='front waves')
    if os.environ.get('SHADOW_FW_NOJOIN'):   # debug (geometry-only builds): keep the sheet its own object
        return
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    sheet.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    _rls = rl if isinstance(rl, list) else [rl] if rl else []
    log(f'front waves: {NU}x{NV} sheet, {2 * (NU - 1) * (NV - 1)} tris, span +-{span} deg, vol {vol * 1000:.0f} mm, '
        f'rolls {[(round(r_.get("r", 0) * 1000), r_.get("th", 0)) for r_ in _rls]} (mm, deg); cap edge {min(zg) - brow:+.3f}..{max(zg) - brow:+.3f}, '
        f'shell edge {min(hl) - brow:+.3f}..{max(hl) - brow:+.3f} above the brow')


def _barrel_roll(bm, C0, A, U, length, r_out, r_in, thick, turns, per_turn=22, ns=6, taper_back=0.45, sink_back=None,
                 phi0=0.0, wobble=0.06, seed=3):
    """a barrel curl: a strip of hair `thick` thick rolled `turns` times into a spiral (r_out at its outer start, r_in at
    its inner end) round the axis A, `length` long from its open front end at C0 back along -A. The front end shows the
    rolled strip as a spiral (its end face is the band between the strip's outer and inner spiral), the back end narrows
    (taper_back) and sinks (sink_back(f) -> offset). U: the cross-section's first axis (outward from the head); the
    strip's outer start lies at phi0 on it (against the head). Returns nothing; faces go into bm (outward normals)."""
    import random as _r
    rg = _r.Random(seed)
    A = A.normalized(); U = (U - A * U.dot(A)).normalized(); V = A.cross(U).normalized()
    nph = max(8, int(turns * per_turn))
    Phi = 2 * math.pi * turns
    wob = [1.0 + wobble * math.sin(3 * k / nph * 6.283 + rg.uniform(0, 6.28)) for k in range(nph + 1)]
    rows_o, rows_i = [], []
    for si in range(ns + 1):
        f = si / ns
        c = C0 - A * (length * f)
        if sink_back is not None:
            c = c + sink_back(f)
        sc = 1.0 - taper_back * f * f
        ro, ri = [], []
        for k in range(nph + 1):
            ph = Phi * k / nph
            r = (r_out - (r_out - r_in) * k / nph) * sc * wob[k]
            dirv = U * math.cos(phi0 + ph) + V * math.sin(phi0 + ph)
            ro.append(bm.verts.new(c + dirv * r))
            ri.append(bm.verts.new(c + dirv * max(0.0005, r - thick * sc)))
        rows_o.append(ro); rows_i.append(ri)
    def quad(a, b, c_, d, flip=False):
        f = (a, b, c_, d)
        bm.faces.new(f[::-1] if flip else f)
    for si in range(ns):
        for k in range(nph):
            # outer surface (normal away from the axis), inner surface (toward it)
            quad(rows_o[si][k], rows_o[si + 1][k], rows_o[si + 1][k + 1], rows_o[si][k + 1])
            quad(rows_i[si][k], rows_i[si][k + 1], rows_i[si + 1][k + 1], rows_i[si + 1][k])
    for k in range(nph):   # the front end face (the spiral seen end-on) and the back end face
        quad(rows_o[0][k], rows_o[0][k + 1], rows_i[0][k + 1], rows_i[0][k])
        quad(rows_o[ns][k], rows_i[ns][k], rows_i[ns][k + 1], rows_o[ns][k + 1])
    for si in range(ns):   # the strip's inner end (closed) and its outer start (closed, it lies against the head)
        quad(rows_o[si][nph], rows_o[si + 1][nph], rows_i[si + 1][nph], rows_i[si][nph])
        quad(rows_o[si][0], rows_i[si][0], rows_i[si + 1][0], rows_o[si + 1][0])


def soft_roll(ctx, spec, hair, hg):
    """r19 (verify-r13 #3: the r18 temple barrel curl "is a single cinnamon-roll scroll stuck on one temple, and it reads
    as pasted on, not like the portrait's soft roll"): the portrait's roll at her right temple is the front hair itself
    rolled under into a fat soft roll that runs from the temple up and back under the kerchief's edge - its front a
    rounded end where the hair turns in (a soft hollow, no spiral strip, no scroll), its body wound with strand bundles,
    its back buried under the cloth and into the head. A tube on a Catmull-Rom path through `path` [[th deg, dz m above the
    brow], ...] (front end first), its axis `sink` of its radius into the hair under it (so it rises out of the front
    sheet steeply, never lying on it), radius R swelling to `swell` mid-way and tapering under the kerchief; the section
    carries `lobes` low bundles wound `turns` times; the front cap is a dome `dome` of R with a dimple `dimple` of R at its
    centre the bundles turn into. 'hairflow' runs round the roll (strands wrapped round it) for the strand material.
    spec hair.soft_roll: {path, R, swell, taper, sink, lobes, groove, turns, dome, dimple, segs, n, cap_in, seed}"""
    from mathutils.bvhtree import BVHTree
    hs = spec.get('hair', {})
    sr = hs.get('soft_roll')
    if not sr:
        return
    m = ctx.m
    yc = m['skull_center'][1]
    brow = m['brow_top_z']
    hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
    me = ctx.human.data
    gi = ctx.human.vertex_groups['body'].index
    vis = set(v.index for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
    base_bm = bmesh.new(); base_bm.from_mesh(me); base_bm.verts.ensure_lookup_table()
    bmesh.ops.delete(base_bm, geom=[f for f in base_bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
    base_bm.transform(ctx.human.matrix_world)
    tmpme = bpy.data.meshes.new('_hb'); hb.to_mesh(tmpme); base_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)
    base = BVHTree.FromBMesh(base_bm); hb.free(); base_bm.free()

    def radial(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))

    def r_base(th, z):
        d = radial(th); o = Vector((0.0, yc, z))
        hit = base.ray_cast(o + d * 0.25, -d, 0.25)
        return (hit[0] - o).length if hit[0] is not None else 0.085

    R = sr.get('R', 0.0105)
    ctrl = []
    for k, (th, dz) in enumerate(sr.get('path', [[-46, 0.022], [-53, 0.032], [-60, 0.044], [-66, 0.056]])):
        z = brow + dz
        rb = r_base(th, z)
        f = k / max(1, len(sr['path']) - 1)
        rr = rb + R * (sr.get('sink', 0.6) - sr.get('sink_back', 0.9) * f * f)
        ctrl.append(Vector((0.0, yc, z)) + radial(th) * rr)
    n = sr.get('n', 18)
    def cr(p0, p1, p2, p3, u):
        u2, u3 = u * u, u * u * u
        return ((p1 * 2) + (p2 - p0) * u + (p0 * 2 - p1 * 5 + p2 * 4 - p3) * u2 + (p1 * 3 - p0 - p2 * 3 + p3) * u3) * 0.5
    C = [ctrl[0] * 2 - ctrl[1]] + ctrl + [ctrl[-1] * 2 - ctrl[-2]]
    pts = []
    for k in range(n):
        u = k / (n - 1) * (len(ctrl) - 1)
        i = min(len(ctrl) - 2, int(u)); t = u - i
        pts.append(cr(C[i], C[i + 1], C[i + 2], C[i + 3], t))
    segs, lobes = sr.get('segs', 16), sr.get('lobes', 7)
    groove, turns = sr.get('groove', 0.07), sr.get('turns', 1.1)
    rng = random.Random(hs.get('seed', 3) * 7 + sr.get('seed', 11))
    rph = [rng.uniform(0, 6.283) for _ in range(4)]
    bm = bmesh.new()
    fl_ = bm.verts.layers.float_color.new('hairflow')
    rings, frames = [], []
    up0 = Vector((0, 0, 1))
    L_acc = [0.0]
    for k in range(1, n):
        L_acc.append(L_acc[-1] + (pts[k] - pts[k - 1]).length)
    Ltot = L_acc[-1]
    for k, p in enumerate(pts):
        t = (pts[min(n - 1, k + 1)] - pts[max(0, k - 1)]).normalized()
        x = up0.cross(t)
        if x.length < 1e-5:
            x = Vector((1, 0, 0))
        x.normalize(); y = t.cross(x)
        f = k / (n - 1)
        sw = 1.0 + (sr.get('swell', 1.08) - 1.0) * math.sin(math.pi * min(1.0, f / 0.7))
        tp = sr.get('taper', 0.35)
        tf = 1.0 if f < 1.0 - tp else max(0.3, 1.0 - ((f - (1.0 - tp)) / tp) ** 1.5 * 0.7)
        rk = R * sw * tf
        ph = 2 * math.pi * turns * f
        ring = []
        for j in range(segs):
            a = 2 * math.pi * j / segs
            lob = math.cos(lobes * a + ph + rph[0])
            rr = rk * (1.0 + groove * lob + 0.03 * math.sin(3 * a + 2.1 * ph + rph[1]))
            q = p + (x * math.cos(a) * 0.92 + y * math.sin(a)) * rr
            v = bm.verts.new(q)
            v[fl_] = (a * rk * 10.0, L_acc[k] * 10.0, 0.5 + 0.5 * lob, 1.0)
            ring.append(v)
        rings.append(ring); frames.append((x, y, t, rk, ph))
    for k in range(n - 1):
        for j in range(segs):
            bm.faces.new((rings[k][j], rings[k][(j + 1) % segs], rings[k + 1][(j + 1) % segs], rings[k + 1][j]))
    # the front: a soft dome whose bundles turn in to a shallow hollow at its centre (the roll's turned-in hair)
    x, y, t, rk, ph = frames[0]
    p0 = pts[0]
    prev = rings[0]
    nd = sr.get('dome_rings', 3)
    for di in range(1, nd + 1):
        fr = di / (nd + 1)
        ang = 0.5 * math.pi * fr
        ring = []
        for j in range(segs):
            a = 2 * math.pi * j / segs + fr * sr.get('spin', 0.9)
            lob = math.cos(lobes * a + ph + rph[0] + fr * 2.0)
            rr = rk * math.cos(ang) * (1.0 + groove * (1.0 - fr) * lob)
            q = p0 - t * (rk * sr.get('dome', 0.55) * math.sin(ang)) + (x * math.cos(a) * 0.92 + y * math.sin(a)) * rr
            v = bm.verts.new(q)
            v[fl_] = (a * rk * 10.0, -rk * fr * 10.0, 0.5 + 0.5 * lob * (1.0 - fr), 1.0)
            ring.append(v)
        for j in range(segs):
            bm.faces.new((ring[j], ring[(j + 1) % segs], prev[(j + 1) % segs], prev[j]))
        prev = ring
    cv = bm.verts.new(p0 - t * (rk * (sr.get('dome', 0.55) - sr.get('dimple', 0.2))))
    cv[fl_] = (0.0, 0.0, 0.0, 1.0)
    for j in range(segs):
        bm.faces.new((prev[j], prev[(j + 1) % segs], cv))
    # the back end: closed, deep in the hair under the kerchief
    cb = bm.verts.new(pts[-1] + frames[-1][2] * frames[-1][3] * 0.3)
    cb[fl_] = (0.0, Ltot * 10.0, 0.3, 1.0)
    for j in range(segs):
        bm.faces.new((rings[-1][(j + 1) % segs], rings[-1][j], cb))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    # under the kerchief: held `cap_in` inside the cloth (as temple_rolls)
    cap_in = sr.get('cap_in', 0.002)
    if hg is not None and cap_in > 0:
        bmc = bmesh.new(); bmc.from_mesh(hg.data); bmc.transform(hg.matrix_world)
        capt = BVHTree.FromBMesh(bmc); bmc.free()
        nin = 0
        for v in bm.verts:
            o = Vector((0.0, yc, v.co.z)); d = Vector((v.co.x, v.co.y - yc, 0.0))
            if d.length < 1e-6:
                continue
            r = d.length; d.normalize()
            hit = capt.ray_cast(o + d * 0.01, d, 0.3)
            if hit[0] is None:
                continue
            rc = (hit[0] - o).length
            if r > rc - cap_in:
                v.co = o + d * (rc - cap_in); nin += 1
        log(f'soft roll: {nin} verts held {cap_in * 1000:.1f} mm under the kerchief')
    uvl = bm.loops.layers.uv.new(hair.data.uv_layers.active.name if hair.data.uv_layers.active else 'UVMap')
    for f in bm.faces:
        for lp in f.loops:
            q = lp.vert.co
            lp[uvl].uv = (0.5 + 4.0 * math.atan2(q.x, -(q.y - yc)) / math.pi, 0.5 + 6.0 * (q.z - brow) + 3.0 * q.y)
    mat = next((mm for mm in hair.data.materials if mm and mm.name.startswith('hair_waves')),
               hair.data.materials[0] if hair.data.materials else None)
    obj = geo.obj_from_bm('hair_soft_roll', bm, mat, smooth=True, recalc=False)
    geo.rigid_weights(obj, 'head', ctx.rig)
    if os.environ.get('SHADOW_FW_NOJOIN'):
        return
    for o_ in bpy.context.view_layer.objects:
        o_.select_set(False)
    obj.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    log(f"soft roll: R {R * 1000:.1f} mm, {n} rings x {segs}, path {sr.get('path')}")


def temple_rolls(ctx, spec, hair, hg):
    """r18 (verify-r12 #2: the front "does not match the portrait's curled temple rolls"): the HUD portrait's front is set
    hair swept from the parting into a big barrel curl at her right temple - a strip of hair rolled into a spiral whose
    open end faces forward, its body lying back along the side of the head under the kerchief - and a smaller one at her
    left. Each roll is _barrel_roll: the rolled strip itself (a spiral band 2-3 mm thick, ~1.6 turns), so its front end
    shows the curl's spiral, never a dome, a stub or a point; the back narrows and sinks under the side hair.
    spec hair.temple_rolls: [{th (deg, the open end), dz (m above the brow), length, r_out, r_in, thick, turns, out
    (axis over the hair surface, in r_out), yaw (deg: the axis turned outward from the head's tangent), pitch (deg:
    front end down), sink (m: the back end into the head), phi0 (deg: where the strip leaves the head), per_turn, ns}]"""
    from mathutils.bvhtree import BVHTree
    hs = spec.get('hair', {})
    rolls = hs.get('temple_rolls') or []
    if not rolls:
        return
    m = ctx.m
    yc = m['skull_center'][1]
    brow = m['brow_top_z']
    me = ctx.human.data
    gi = ctx.human.vertex_groups['body'].index
    vis = set(v.index for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
    base_bm = bmesh.new(); base_bm.from_mesh(me); base_bm.verts.ensure_lookup_table()
    bmesh.ops.delete(base_bm, geom=[f for f in base_bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
    base_bm.transform(ctx.human.matrix_world)
    hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
    tmpme = bpy.data.meshes.new('_hb'); hb.to_mesh(tmpme); base_bm.from_mesh(tmpme); bpy.data.meshes.remove(tmpme)
    base = BVHTree.FromBMesh(base_bm)
    hb.free(); base_bm.free()

    def radial(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))

    def r_base(th, z):
        d = radial(th); o = Vector((0.0, yc, z))
        hit = base.ray_cast(o + d * 0.25, -d, 0.25)
        return (hit[0] - o).length if hit[0] is not None else 0.085

    bm = bmesh.new()
    for ri, R_ in enumerate(rolls):
        th = R_['th']
        z = brow + R_.get('dz', 0.03)
        ro = R_.get('r_out', 0.01)
        rb = r_base(th, z)
        R = radial(th)
        a = math.radians(th)
        tang = Vector((math.cos(a), math.sin(a), 0.0))            # along the head toward the face (|th| falling)
        if th > 0:
            tang = -tang
        # the axis: along the head toward the front, turned out by `yaw`, front end tipped down by `pitch`
        yw, pt = math.radians(R_.get('yaw', 12.0)), math.radians(R_.get('pitch', 8.0))
        A = (tang * math.cos(yw) + R * math.sin(yw))
        A = (A * math.cos(pt) - Vector((0, 0, 1)) * math.sin(pt)).normalized()
        C0 = Vector((0.0, yc, z)) + R * (rb + ro * R_.get('out', 0.9))
        sink = R_.get('sink', 0.006)
        def sink_back(f, R=R, sink=sink):
            return -R * (sink * f * f)
        _barrel_roll(bm, C0, A, R, R_.get('length', 0.032), ro, R_.get('r_in', 0.003), R_.get('thick', 0.0026),
                     R_.get('turns', 1.6), per_turn=R_.get('per_turn', 22), ns=R_.get('ns', 6), taper_back=R_.get('taper_back', 0.45),
                     sink_back=sink_back, phi0=math.radians(R_.get('phi0', 180.0)), wobble=R_.get('wobble', 0.05),
                     seed=hs.get('seed', 3) + 31 + 7 * ri)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    # the roll's body runs back and up under the kerchief's edge: whatever would stand outside the cloth is held
    # `cap_in` inside it (flattened under the kerchief, out of sight), so the roll seems to come out from under it
    cap_in = hs.get('temple_roll_cap_in', 0.002)
    if hg is not None and cap_in > 0:
        bmc = bmesh.new(); bmc.from_mesh(hg.data); bmc.transform(hg.matrix_world)
        capt = BVHTree.FromBMesh(bmc); bmc.free()
        nin = 0
        for v in bm.verts:
            o = Vector((0.0, yc, v.co.z)); d = Vector((v.co.x, v.co.y - yc, 0.0))
            if d.length < 1e-6:
                continue
            r = d.length; d.normalize()
            hit = capt.ray_cast(o + d * 0.01, d, 0.3)
            if hit[0] is None:
                continue
            rc = (hit[0] - o).length
            if r > rc - cap_in:
                v.co = o + d * (rc - cap_in); nin += 1
        log(f'temple rolls: {nin} verts held {cap_in * 1000:.1f} mm under the kerchief')
    # UVs in the hair's own layer (never zero-area: the bake sees them before the atlas is re-projected)
    uvl = bm.loops.layers.uv.new(hair.data.uv_layers.active.name if hair.data.uv_layers.active else 'UVMap')
    for f in bm.faces:
        for lp in f.loops:
            q = lp.vert.co
            lp[uvl].uv = (0.5 + 4.0 * math.atan2(q.x, -(q.y - yc)) / math.pi, 0.5 + 6.0 * (q.z - brow) + 3.0 * q.y)
    # the front sheet's combed-strand material (hair_waves), not the curly mass's Voronoi crowns (a dark stick)
    mat = next((mm for mm in hair.data.materials if mm and mm.name.startswith('hair_waves')),
               hair.data.materials[0] if hair.data.materials else None)
    obj = geo.obj_from_bm('hair_temple_rolls', bm, mat, smooth=True, recalc=False)
    geo.rigid_weights(obj, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    obj.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    log(f"temple rolls: {[(r_['th'], r_.get('r_out', 0.01)) for r_ in rolls]}")


def fringe_curls(ctx, spec, hair, hg):
    """Tonino, after the cap is fitted: the fringe of curls pushed down onto the forehead by the peak. A flattened, lumpy
    roll lying on the forehead just under the band (measured on the cap's crown faces, the peak excluded), tapering
    into the temples, with hooked curls hanging off its lower edge. (verify-r1: the hair under the cap read as a
    saw-tooth and a row of rivets; a full ring under the band read as a tyre, single curls as squiggles on bare skin.)
    Joined into the hair object."""
    import random as _r
    hs = spec.get('hair', {})
    fr = hs.get('fringe') or {}
    rg = _r.Random(hs.get('seed', 3) * 13 + 5)
    m = ctx.m
    yc = m['skull_center'][1]
    brow, crown = m['brow_top_z'], m['crown_z']
    bmc = bmesh.new(); bmc.from_mesh(hg.data)
    bmesh.ops.delete(bmc, geom=[f for f in bmc.faces if f.material_index != 0], context='FACES')
    bmc.transform(hg.matrix_world)
    from mathutils.bvhtree import BVHTree
    cap = BVHTree.FromBMesh(bmc); bmc.free()
    surf = geo.bvh_of([hair, ctx.human])
    span = fr.get('span', 64)
    N = fr.get('n', 17)
    ths = [-span + 2 * span * k / (N - 1) for k in range(N)]
    def d_of(th):
        a = math.radians(th)
        return Vector((math.sin(a), -math.cos(a), 0.0))
    zb = []
    for th in ths:
        d = d_of(th); z, last = crown - 0.01, None
        while z > brow - 0.03:
            hit, n_, i, dd = cap.ray_cast(Vector((0, yc, z)), d, 0.25)
            if hit is None and last is not None:
                break
            if hit is not None:
                last = z
            z -= 0.002
        zb.append(last if last is not None else brow + 0.025)
    zb = [(zb[max(0, k - 1)] + 2 * zb[k] + zb[min(N - 1, k + 1)]) / 4 for k in range(N)]
    lump = [rg.uniform(0.55, 1.35) for _ in range(N)]
    lump = [(lump[max(0, k - 1)] + 2 * lump[k] + lump[min(N - 1, k + 1)]) / 4 for k in range(N)]
    r0 = fr.get('r', 0.0075)
    P = []
    for k, th in enumerate(ths):
        end = min(1.0, (span - abs(th)) / 18.0)                  # taper into the temples
        r = r0 * lump[k] * (0.35 + 0.65 * end)
        z = zb[k] - fr.get('drop', 0.004) - r * 0.3 + rg.uniform(-0.002, 0.002)
        d = d_of(th)
        hit, n_, i, dd = surf.ray_cast(Vector((0, yc, z)) + d * 0.25, -d, 0.25)
        if hit is None:
            hit, n_ = Vector((0, yc, z)) + d * 0.09, d
        P.append((hit, n_.normalized(), r))
    bm = bmesh.new()
    segs = 6
    rings = []
    for k, (p, n_, r) in enumerate(P):
        t = (P[min(N - 1, k + 1)][0] - P[max(0, k - 1)][0]).normalized()
        x = (n_ - t * n_.dot(t)).normalized(); y = t.cross(x)
        c = p + x * (r * 0.42)
        rings.append([bm.verts.new(c + x * (math.cos(2 * math.pi * q / segs) * r * 0.62) + y * (math.sin(2 * math.pi * q / segs) * r * 1.15))
                      for q in range(segs)])
    for k in range(N - 1):
        for q in range(segs):
            bm.faces.new((rings[k][q], rings[k][(q + 1) % segs], rings[k + 1][(q + 1) % segs], rings[k + 1][q]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        cc = bm.verts.new(sum((v.co for v in ring), Vector()) / segs)
        for q in range(segs):
            f = (ring[q], ring[(q + 1) % segs], cc)
            bm.faces.new(f[::-1] if rev else f)
    # hooked curls hanging off the roll's lower edge, unevenly spaced, a couple doubled up
    nh = fr.get('hooks', 8)
    used = sorted(rg.sample(range(1, N - 1), min(nh, N - 2)))
    for k in used:
        p, n_, r = P[k]
        for extra in range(1 if rg.random() < 0.7 else 2):
            base = p + n_ * (r * 0.4) + Vector((0, 0, -r * rg.uniform(0.5, 1.0))) + Vector((rg.uniform(-0.003, 0.003), 0, 0))
            out = (n_ * 0.55 + Vector((0, 0, -0.85))).normalized()
            _hook_curl(bm, base, out, rg.uniform(0.0055, 0.0085), rg)
    mat = hair.data.materials[0] if hair.data.materials else None
    roll = geo.obj_from_bm('hair_fringe', bm, mat)
    geo.rigid_weights(roll, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    roll.select_set(True); hair.select_set(True)
    bpy.context.view_layer.objects.active = hair
    bpy.ops.object.join()
    log(f'fringe curls: band edge z {min(zb) - brow:+.3f}..{max(zb) - brow:+.3f} above the brow, {tri_count(hair)} hair tris')


def _curl_locks(ctx, spec, o, mat):
    """Tonino: curls escaping from under the pushed-back cap - a fringe under the peak, a few over the temples, a few
    at the nape. verify-r1: r4 set them as evenly spaced balls at one height (a row of rivets along the cap edge).
    Now hooked curls (a tapered tube wound into 3/4 of a turn) in irregular, overlapping clusters, sizes and heights
    scattered; the cap's tuck (guest_hg.tuck_hair) squashes whatever ends up under the band."""
    import random as _r
    hs = spec.get('hair', {})
    rg = _r.Random(hs.get('seed', 3) * 7 + 1)
    m = ctx.m
    yc = m['skull_center'][1]
    brow = m['brow_top_z']; ear = m.get('ear_top_z', brow - 0.01); nape = m['nape_z']
    tree = geo.bvh_of([o])
    bm = bmesh.new()
    spots = []
    def cluster(th, z, r, n):
        for j in range(n):
            spots.append((th + rg.uniform(-8, 8) * (j > 0), z + rg.uniform(-0.007, 0.005) * (j > 0), r * rg.uniform(0.65, 1.0) if j else r))
    nf = hs.get('locks_front', 7)
    for k in range(nf):                                   # fringe under the peak: ragged in height, overlapping
        th = -44 + 88 * (k + rg.uniform(-0.4, 0.4)) / max(1, nf - 1)
        cluster(th, brow + hs.get('fringe_z', 0.018) + rg.uniform(-0.006, 0.008), rg.uniform(0.0065, 0.0095), rg.choice((1, 2, 2)))
    for s_ in (1, -1):                                    # temples, in front of and above the ears
        for k in range(hs.get('locks_side', 3)):
            th = s_ * (58 + k * 14 + rg.uniform(-5, 5))
            cluster(th, ear + 0.012 + rg.uniform(-0.006, 0.010), rg.uniform(0.006, 0.009), rg.choice((1, 2)))
    nn = hs.get('locks_nape', 4)
    for k in range(nn):                                   # nape: a ragged fringe of curls
        th = 180 + (-50 + 100 * (k + rg.uniform(-0.4, 0.4)) / max(1, nn - 1))
        cluster(th, nape + rg.uniform(0.004, 0.026), rg.uniform(0.0055, 0.0085), rg.choice((1, 2)))
    for th, z, r in spots:
        p, n = _head_surface(ctx, th, z, yc)
        hit, hn, i, d = tree.ray_cast(p + n * 0.06, -n, 0.08)     # onto the hair shell
        if hit is not None:
            p, n = hit, hn
        out = (n * 0.8 + Vector((0, 0, -0.45))).normalized()     # curls hang a little
        _hook_curl(bm, p - n * (r * 0.25), out, r, rg)
    locks = geo.obj_from_bm('hair_locks', bm, mat)
    geo.rigid_weights(locks, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    locks.select_set(True); o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.join()
    log(f'hair mop: {len(spots)} hooked curls in clusters, {tri_count(o)} tris')


def _tube(bm, pts, radius, segs=10, taper_ends=0.0, rfn=None):
    """closed tube along points (each ring perpendicular to the path). radius may vary via rfn(k, n)."""
    n = len(pts)
    rings = []
    up0 = Vector((0, 0, 1))
    for k, p in enumerate(pts):
        a = pts[min(n - 1, k + 1)] - pts[max(0, k - 1)]
        t = a.normalized()
        x = up0.cross(t)
        if x.length < 1e-5:
            x = Vector((1, 0, 0))
        x.normalize(); y = t.cross(x)
        r = rfn(k, n) if rfn else radius
        if taper_ends and (k == 0 or k == n - 1):
            r *= taper_ends
        rings.append([bm.verts.new(p + (x * math.cos(2 * math.pi * j / segs) + y * math.sin(2 * math.pi * j / segs)) * r) for j in range(segs)])
    for k in range(n - 1):
        for j in range(segs):
            bm.faces.new((rings[k][j], rings[k][(j + 1) % segs], rings[k + 1][(j + 1) % segs], rings[k + 1][j]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):   # caps
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / len(ring))
        for j in range(segs):
            f = (ring[j], ring[(j + 1) % segs], c)
            bm.faces.new(f[::-1] if rev else f)
    return rings


def _head_surface(ctx, th, z, yc):
    """scalp surface point + outward normal at angle th (deg, 0 = front, +90 = left) and height z (ray to the axis)."""
    a = math.radians(th)
    d = Vector((math.sin(a), -math.cos(a), 0.0))
    c = Vector((0.0, yc, z))
    hit, n, i, dist = ctx.bvh.ray_cast(c + d * 0.3, -d, 0.3)
    if hit is None:
        return c + d * 0.09, d
    return hit, n


def _twist_tube(bm, pts, radii, segs=10, lobes=3, turns=2.5, groove=0.16, seed=3, taper=1, sink=None, rough=0.0, round_end=False,
                coil_end=False, taper_first=None, full_amp=None, full_smooth=1, cap_rings=0, end_min=0.35, cap_len=0.85):
    """a roll of hair: a tube whose section carries `lobes` ridges that wind `turns` times along it (strands wound round
    the roll), slightly flattened against the head, with an uneven fullness; capped ends taper.
    taper: points at each end over which the radius runs down to 15 % (verify-r2: the 55 % blunt end of the front roll
    stuck out at the temple as a separate wedge-shaped lock); sink(k) -> a vector the end rings slide along (into the
    head) as they taper. rough: a second, finer strand ripple (irregular, not a clean screw thread).
    r24 (verify-r18 #5/#12: the aux's nape roll "stops in blunt, faceted cylinder caps", the side curls behind the ears
    "blocky"): with `cap_rings` a rounded end closes in a dome of that many rings (a quarter circle `cap_len` x the end
    ring's radius long) instead of one fan of long triangles round a single vertex; `end_min` is the end ring's share
    of the radius (0.35 before)."""
    import random as _r
    rg = _r.Random(seed * 17 + 1)
    n = len(pts)
    # (full_amp / full_smooth, r23: verify-r17 #5/#13/#20, the aux nape roll "a chain of segmented tube links" - every
    # ring took its own fullness 0.86..1.12, smoothed over 3 rings: at 3.4 mm a ring the roll swelled and pinched like
    # sausage links. A soft roll asks a smaller swell (+-full_amp) smoothed over more rings)
    full = [rg.uniform(0.86, 1.12) if full_amp is None else rg.uniform(1.0 - full_amp, 1.0 + full_amp) for _ in range(n)]
    for _ in range(max(1, int(full_smooth))):
        full = [(full[max(0, k - 1)] + 2 * full[k] + full[min(n - 1, k + 1)]) / 4 for k in range(n)]
    rph = [rg.uniform(0, 6.283) for _ in range(3)]
    rings = []
    up0 = Vector((0, 0, 1))
    for k, p in enumerate(pts):
        t = (pts[min(n - 1, k + 1)] - pts[max(0, k - 1)]).normalized()
        x = up0.cross(t)
        if x.length < 1e-5:
            x = Vector((1, 0, 0))
        x.normalize(); y = t.cross(x)
        e = min(k, n - 1 - k)
        tp = taper
        if taper_first is not None and k < n - 1 - k:   # r18: the first end its own taper (a coiled curl end: none)
            tp = taper_first
        if coil_end and k < n - 1 - k and tp == 0:
            tf, sk = 1.0, 0.0
        elif round_end:   # r17 (verify-r11 #3: "dark needle-like thorn spikes stick out of the hair at the ears"): the end
            # rings follow a quarter circle down to 35 % (a rounded end, not a cone to 15 %), sliding in along `sink`
            q = 1.0 - min(1.0, e / max(1, tp))
            tf = max(end_min, math.sqrt(max(0.0, 1.0 - q * q)))
            sk = q * q * (3 - 2 * q)
        else:
            tf = 1.0 if e >= tp else 0.15 + 0.85 * (e / max(1e-6, tp)) ** 1.3
            sk = 1.0 - tf
        r = radii[k] * full[k] * tf
        if sink is not None and sk > 0.0:
            p = p + sink(k) * sk
        ph = 2 * math.pi * turns * k / max(1, n - 1)
        ring = []
        gr = groove * (tf if round_end else 1.0)          # (r17: no star of lobes on a rounded end)
        for j in range(segs):
            a = 2 * math.pi * j / segs
            rr = r * (1.0 + gr * math.cos(lobes * a + ph))
            if rough:
                rr *= 1.0 + rough * (tf if round_end else 1.0) * (math.sin(2 * lobes * a + 1.7 * ph + rph[0]) * 0.6 + math.sin(5 * a + 3.1 * ph + rph[1]) * 0.4)
            ring.append(bm.verts.new(p + (x * math.cos(a) * 0.88 + y * math.sin(a)) * rr))
        rings.append(ring)
    for k in range(n - 1):
        for j in range(segs):
            bm.faces.new((rings[k][j], rings[k][(j + 1) % segs], rings[k + 1][(j + 1) % segs], rings[k + 1][j]))
    for ki, (ring, rev) in enumerate(((rings[0], True), (rings[-1], False))):
        c = sum((v.co for v in ring), Vector()) / len(ring)
        k0, k1 = (0, 1) if ki == 0 else (n - 1, n - 2)
        t_ = (pts[k0] - pts[k1]).normalized()
        rr0 = sum(((v.co - c).length for v in ring)) / len(ring)
        if coil_end and ki == 0:
            # r18: the open end of a rolled curl (a barrel curl seen end-on): two rings of the strand lobes turning in
            # toward a dimpled centre, the hair wound round it - no dome, no point
            mid_ring = []
            for j, v in enumerate(ring):
                q = c + (v.co - c) * 0.55 + t_ * rr0 * 0.12
                mid_ring.append(bm.verts.new(q))
            for j in range(segs):
                f = (ring[j], ring[(j + 1) % segs], mid_ring[(j + 1) % segs], mid_ring[j])
                bm.faces.new(f[::-1] if rev else f)
            cv = bm.verts.new(c - t_ * rr0 * 0.22)
            for j in range(segs):
                f = (mid_ring[j], mid_ring[(j + 1) % segs], cv)
                bm.faces.new(f[::-1] if rev else f)
            continue
        if round_end and cap_rings > 0:
            # r24: a dome of `cap_rings` rings over the end ring (each a quarter circle on, its lobes carried in
            # proportion), closed by a short fan at the tip - a rounded lock end, not a faceted cone
            prev = ring
            for ci in range(1, int(cap_rings) + 1):
                ph_ = (math.pi / 2) * ci / (cap_rings + 1)
                nxt = [bm.verts.new(c + (v.co - c) * math.cos(ph_) + t_ * (rr0 * cap_len * math.sin(ph_))) for v in ring]
                for j in range(segs):
                    f = (prev[j], prev[(j + 1) % segs], nxt[(j + 1) % segs], nxt[j])
                    bm.faces.new(f[::-1] if rev else f)
                prev = nxt
            cv = bm.verts.new(c + t_ * rr0 * cap_len)
            for j in range(segs):
                f = (prev[j], prev[(j + 1) % segs], cv)
                bm.faces.new(f[::-1] if rev else f)
            continue
        if round_end:   # a domed cap: the centre pushed out along the tube by most of the end ring's radius
            c = c + t_ * rr0 * 0.75
        cv = bm.verts.new(c)
        for j in range(segs):
            f = (ring[j], ring[(j + 1) % segs], cv)
            bm.faces.new(f[::-1] if rev else f)


def _coil_bun(bm, c, nb, bw, bh, bd, turns=1.8, n=22, segs=6):
    """a coiled chignon on the back of the head: a tube wound in a flat spiral from the rim inwards, each inner turn
    sitting a little further out (the coil builds up), tube thinning toward the tucked-in end"""
    a = Vector((1, 0, 0)); b = nb.cross(a).normalized()
    R0, R1 = bw * 0.40, bw * 0.08
    pts, rads = [], []
    for k in range(n):
        f = k / (n - 1)
        ang = 2 * math.pi * turns * f + 0.6
        rs = R0 + (R1 - R0) * f
        pts.append(c + a * (math.cos(ang) * rs) + b * (math.sin(ang) * rs * bh / bw) + nb * (bd * 0.25 + bd * 0.45 * f))
        rads.append(bd * (0.36 - 0.12 * f))
    _twist_tube(bm, pts, rads, segs=segs, lobes=2, turns=4.0, groove=0.12, seed=7)


def _chignon(bm, c, nb, R=0.024, r=0.0135, seed=7, segs=8, groove=0.2, N=18, fill=None, turns=6.0, turns_in=-4.0,
             full_amp=None, full_smooth=1, knot_noise=0.0012, knot_segs=10):
    """verify-r2 (the coiled bun read as a flat spiral, a snail stuck on the back of the head with a light seam round it):
    a gathered chignon with volume - a fat twisted roll wound once round itself (a torus whose section carries three
    strand ridges winding six times round it, a little squashed and lopsided), its middle filled by a low dome of hair,
    the whole sunk 4 mm into the hair it is pinned to so no seam or rim shows"""
    import random as _r
    rg = _r.Random(seed)
    a = Vector((1, 0, 0)); a = (a - nb * a.dot(nb)).normalized(); b = nb.cross(a).normalized()
    pts, rads = [], []
    ext = max(0, N // 6) if N > 18 else 0     # r8 (verify-r3 "faceted bun"): the roll runs on past its start and its
    K = N + ext                               # tapered end tucks under it, so no end cap shows as a seam
    for k in range(K + 1):
        t = 2 * math.pi * k / N
        rr = R * (1.0 + 0.08 * math.sin(2 * t + 0.4) + 0.05 * math.sin(3 * t + 1.3))
        tuck = max(0.0, (k - N) / max(1, ext)) if ext else 0.0
        pts.append(c + a * (math.cos(t) * rr * 1.12) + b * (math.sin(t) * rr * 0.92) + nb * (0.0025 * math.sin(t + 0.8) - 0.004 * tuck))
        end = min(1.0, 0.45 + 0.55 * k / 2.0, 0.35 + 0.65 * (K - k) / max(1, ext)) if ext else 1.0
        rads.append(r * (0.9 + 0.12 * math.sin(2 * t + 2.0)) * end)
    # closed loop: the last point repeats the first, the tube's end caps meet inside the roll
    # r23 (verify-r17 #5/#13: "a faceted coil with hard, bright edges"): six turns of three ridges over 24 rings of 11
    # sides put a ridge a quarter turn on from ring to ring - sharp folds the sun caught as bright lines. The ring
    # count, sides and turns come from the spec (bun_n, bun_segs, bun_turns), and the fullness swell is gentler
    _twist_tube(bm, pts, rads, segs=segs, lobes=3, turns=turns, groove=groove, seed=seed, taper=0, rough=0.06 * groove / 0.2,
                full_amp=full_amp, full_smooth=full_smooth)
    if fill:
        # r22 (verify-r16 #4: "the bun is a smooth torus with a visible hole"): the low dome in the middle lay 3 mm under
        # the ring's crown - a dark round pit. The hair is wound on inward: a second, tighter coil (`inner_R` x R round,
        # `inner_r` x r thick, so tight it closes on itself) rising `lift` x r above the ring, its strands twisted the
        # other way, and a small lumpy knot over its middle standing above both coils - a domed coil, no hole
        R2, r2 = R * fill.get('inner_R', 0.45), r * fill.get('inner_r', 0.75)
        lift = r * fill.get('lift', 0.45)
        N2 = max(10, int(N * 0.6))
        pts2, rads2 = [], []
        for k in range(N2 + 1):
            t = 2 * math.pi * k / N2 + 0.7
            rr = R2 * (1.0 + 0.1 * math.sin(2 * t + 1.1))
            pts2.append(c + a * (math.cos(t) * rr * 1.06) + b * (math.sin(t) * rr * 0.94) + nb * (lift + 0.0012 * math.sin(t + 0.3)))
            rads2.append(r2 * (0.92 + 0.1 * math.sin(3 * t + 0.5)))
        _twist_tube(bm, pts2, rads2, segs=segs, lobes=3, turns=turns_in, groove=groove, seed=seed + 5, taper=0,
                    rough=0.06 * groove / 0.2, full_amp=full_amp, full_smooth=full_smooth)
        kh = lift + r2 * fill.get('knot_h', 1.15)          # the knot's top over the bun's base plane
        kr = R2 * fill.get('knot_r', 0.95)
        import random as _r2
        rg2 = _r2.Random(seed + 13)
        prof = [(0.0, kh)] + [(kr * math.sin(math.pi / 2 * j / 5), lift + (kh - lift) * math.cos(math.pi / 2 * j / 5)) for j in range(1, 6)]
        nv0 = len(bm.verts)
        geo.add_lathe(bm, prof, geo.M_at(c, geo.frame(nb, (0, 0, 1))), segs=knot_segs, sx=1.06, sy=0.94)
        bm.verts.ensure_lookup_table()
        for v in list(bm.verts)[nv0:]:   # lumpy, not a smooth cap
            d_ = v.co - c
            v.co = v.co + nb * (knot_noise * _noise.noise(d_ * 260.0 + Vector((seed, 0.3, 0.9))))
    else:
        # the filled middle: a low lumpy dome inside the ring
        prof = [(0.0, r * 0.95)] + [(R * 0.95 * math.sin(math.pi / 2 * j / 4), r * 0.95 * math.cos(math.pi / 2 * j / 4)) for j in range(1, 5)]
        geo.add_lathe(bm, prof, geo.M_at(c - nb * 0.002, geo.frame(nb, (0, 0, 1))), segs=10, sx=1.1, sy=0.9)


def _nape_roll(ctx, hs, bm, shell, yc):
    """r22 (verify-r16 #4: the aux's nape "ends in a ring of small stepped flaps that reads as a ledge rather than a soft
    edge"): the shell's tufted lower border (a thin sheet edge in short steps) and, behind each ear, the back end of the
    side curls stepping down from it. The hair at the nape is rolled under instead (a 1940s nape roll, regulation for a
    servicewoman's hair off the collar): one twisted roll of hair from behind one ear round the back to behind the other,
    lying along the shell's border (`r` thick, its centre `up` x r above the border's mean height at the back, wandering
    up and down a little, fuller in places), its strands wound round it, its two ends tapering and sinking into the hair
    under the last side curls. hair.nape_roll: {th: start deg off the front, n, r, up, segs, turns, wander, seed}"""
    nr = hs['nape_roll']
    th_a = nr.get('th', 130.0)
    n = nr.get('n', 33)
    r0 = nr.get('r', 0.0065)
    sb = bmesh.new(); sb.from_mesh(shell.data); sb.transform(shell.matrix_world)
    bz = [v.co.copy() for v in sb.verts if v.is_boundary and v.co.y > yc + 0.02]
    sb.free()

    def th_of(c_):
        return math.degrees(math.atan2(abs(c_.x), -(c_.y - yc)))
    back = [c_.z for c_ in bz if th_of(c_) > 150.0]
    if not back:
        log('nape roll: no shell border at the back, skipped')
        return
    back.sort()
    z_mean = back[len(back) // 2]
    z_c = z_mean + r0 * nr.get('up', 0.75)
    wav = nr.get('wander', 0.0015)
    sd = nr.get('seed', 4)
    pts, rads = [], []
    span = 180.0 - th_a
    for k in range(n):
        f = k / (n - 1)
        phi = -span + 2 * span * f                     # deg round the back from the middle, - = her right
        th = 180.0 - abs(phi)
        s_ = 1.0 if phi >= 0 else -1.0
        a_ = math.radians(th)
        d = Vector((s_ * math.sin(a_), -math.cos(a_), 0.0))
        zc = z_c + wav * (math.sin(math.radians(phi) * 3.1 + sd) + 0.5 * _noise.noise(Vector((phi * 0.05, sd, 0.2))))
        c = Vector((0.0, yc, zc))
        hit, nn, idx, dist = ctx.bvh.ray_cast(c + d * 0.25, -d, 0.25)
        if hit is None or (hit - c).length > nr.get('max_r', 0.085):   # (never out over an ear's back)
            continue
        rr = r0 * (0.9 + 0.18 * _noise.noise(Vector((phi * 0.07, 1.3, sd))) + 0.06 * math.cos(math.radians(phi) * 2.0))
        pts.append(hit + d * (rr * nr.get('out', 0.55)))
        rads.append(rr)
    if len(pts) < 6:
        log('nape roll: too few points, skipped')
        return
    np_ = len(pts)
    # r23 (verify-r17 #5/#13/#20, "a chain of segmented tube links"): the roll's line was the shell's own surface a set
    # distance out at every angle, so the shell's lumps and waves (3-4 mm) bent it in and out every 2-3 cm - straight
    # pieces meeting at kinks. `path_smooth` passes of a 1-2-1 filter (ends held) lay it as one easy curve round the back
    for _ in range(int(nr.get('path_smooth', 0))):
        pts = [pts[0]] + [(pts[k - 1] + pts[k] * 2.0 + pts[k + 1]) / 4.0 for k in range(1, np_ - 1)] + [pts[-1]]
        rads = [rads[0]] + [(rads[k - 1] + rads[k] * 2.0 + rads[k + 1]) / 4.0 for k in range(1, np_ - 1)] + [rads[-1]]

    _sk = nr.get('sink_k', 1.3)   # r24: how deep (in radii) the tapering ends dive into the hair

    def sink(k):
        d_ = Vector((pts[k].x, pts[k].y - yc, 0.0)).normalized()
        return -d_ * (rads[k] * _sk) + Vector((0.0, 0.0, rads[k] * 0.3))
    arc = sum((pts[k + 1] - pts[k]).length for k in range(np_ - 1))
    # r23 (verify-r17 #5/#13/#20: the roll "a row of separate stepped blocks", "a chain of segmented tube links"): 33
    # rings of 10 sides and three strand ridges turning once in 26 mm - each ridge a third of a turn, 3.3 sides wide,
    # so every ring caught the ridges somewhere else and the roll bulged and pinched ring by ring. `turn_len` (one turn
    # in that length), more rings (`n`) and sides (`segs`), a shallower `groove` and a gentle `full_amp` swell over
    # `full_smooth` passes: one soft rolled lock whose strands wind slowly round it
    _twist_tube(bm, pts, rads, segs=nr.get('segs', 10), lobes=nr.get('lobes', 3), turns=nr.get('turns', arc / nr.get('turn_len', 0.026)),
                groove=nr.get('groove', 0.16), seed=hs.get('seed', 3) + 21, taper=nr.get('taper', 4), sink=sink,
                rough=nr.get('rough', 0.06), round_end=True, full_amp=nr.get('full_amp'), full_smooth=nr.get('full_smooth', 1),
                cap_rings=nr.get('cap_rings', 0), end_min=nr.get('end_min', 0.35))
    log(f'nape roll: {np_} rings over {arc * 1000:.0f} mm round the back (th {th_a:.0f}..{360 - th_a:.0f}), r {r0 * 1000:.1f} mm, '
        f'centre {(z_c - z_mean) * 1000:.1f} mm over the border')
    return {'z_c': z_c, 'r': r0, 'th_a': th_a, 'yc': yc}


def _nape_roll_weights(obj, info, nr):
    """r22c (own z-fight sweep: crouch_idle head y120-y180 and die 0.9 head y150-y180, the roll against the neck skin
    with the head tipped back): the roll lies on the shell's lower border and its inner half is sunk through the shell
    into the skin, so it must move as the skin there does - the shell's weights (inherited from the skin: head + neck at
    the nape) - not rigid on the head, which with the head tipped back carried the sunk half out through the neck skin.
    `obj` arrives holding the shell's weights (geo.transfer_weights), but those vary from vertex to vertex (taken as they
    were, the tube kinked into steps in the run): every vertex gets instead the shell weights averaged over its whole
    ring position (`skin_bin` deg bins round the back, smoothed over +-`skin_smooth` deg), so each cross-section moves
    as one piece and the blend changes smoothly along the roll. Toward its two ends, which sink under the side curls
    (rigid on the head), it blends back to rigid head (from `skin_end`[1] to [0] deg off the front)"""
    head = obj.vertex_groups.get('head') or obj.vertex_groups.new(name='head')
    th_a, yc = info['th_a'], info['yc']
    e0, e1 = nr.get('skin_end', [th_a + 6.0, th_a + 18.0])
    binw, sm = nr.get('skin_bin', 2.0), nr.get('skin_smooth', 6.0)

    def smooth(x):
        x = max(0.0, min(1.0, x))
        return x * x * (3 - 2 * x)
    names = {g.index: g.name for g in obj.vertex_groups}
    # only the rig's bones deform: the shell also carries MakeHuman's selection groups (body, scalp, ...)
    arm = obj.parent if obj.parent is not None and obj.parent.type == 'ARMATURE' else None
    bone_ok = (lambda nm_: nm_ in arm.data.bones) if arm is not None else (lambda nm_: True)
    mw = obj.matrix_world
    rows, bins = [], {}
    for v in obj.data.vertices:
        p = mw @ v.co
        th = math.degrees(math.atan2(p.x, p.y - yc))                # deg round from the middle of the back (signed)
        rows.append((v, th))
        gs = [g for g in v.groups if bone_ok(names[g.group])]
        tot = sum(g.weight for g in gs) or 1.0
        acc = bins.setdefault(int(math.floor(th / binw)), [{}, 0])
        for g in gs:
            acc[0][g.group] = acc[0].get(g.group, 0.0) + g.weight / tot
        acc[1] += 1

    def set_at(th):
        # the shell weights averaged over the bins within +-sm deg, weighted by a tent
        out, wsum = {}, 0.0
        for k in range(int(math.floor((th - sm) / binw)), int(math.floor((th + sm) / binw)) + 1):
            if k not in bins:
                continue
            wt = max(0.0, 1.0 - abs((k + 0.5) * binw - th) / (sm + binw))
            d_, n_ = bins[k]
            for gi, w in d_.items():
                out[gi] = out.get(gi, 0.0) + wt * w / n_
            wsum += wt
        if wsum <= 0:
            return {head.index: 1.0}
        out = {gi: w / wsum for gi, w in out.items() if w / wsum > 0.01}
        t_ = sum(out.values()) or 1.0
        return {gi: w / t_ for gi, w in out.items()}
    for g in list(obj.vertex_groups):          # start from nothing, then write head + the ring's averaged set
        g.remove(list(range(len(obj.data.vertices))))
    groups = {g.index: g for g in obj.vertex_groups}
    n_full = n_mix = 0
    neck_mean, n_nm = 0.0, 0
    for v, th in rows:
        f = smooth(((180.0 - abs(th)) - e0) / max(1e-6, e1 - e0))   # 0 at the ends (deg off the front <= e0)
        avg = set_at(th)
        ws = {head.index: 1.0 - f}
        for gi, w in avg.items():
            ws[gi] = ws.get(gi, 0.0) + f * w
        for gi, w in ws.items():
            if w > 1e-4:
                groups[gi].add([v.index], w, 'REPLACE')
        if f >= 0.999:
            n_full += 1
        elif f > 0.001:
            n_mix += 1
        if f > 0.5:
            neck_mean += sum(w for gi, w in ws.items() if names[gi] != 'head'); n_nm += 1
    log(f'nape roll weights: {len(rows)} verts, {n_full} on the ring-averaged shell weights, {n_mix} blending to the head '
        f'at the ends (mean non-head weight {neck_mean / max(1, n_nm):.2f})')


def _press_ears(ctx, sw):
    """the upper part of each ear pressed toward the head under the side hair (hair lying over an ear flattens it, and
    the hair can then lie close instead of standing out like ear muffs); the lobe below the curl is left as it is.
    The body BVH is rebuilt afterwards (the hair shell and the headgear fit read it)."""
    import measure
    ears = measure.group_verts(ctx.human, 'ears')
    if not ears or not sw.get('press'):
        return
    m = ctx.m
    yc = m['skull_center'][1]
    # r14b: pressed only from the curl's middle up (the lobe below the curl keeps its own shape - a pressed lobe showed
    # under the hair as a pink shard)
    z_lo = m['ear_bot_z'] + sw.get('bot', 0.012) - 0.35 * sw.get('curl_r', 0.0065)
    # r25 (verify-r19 #2/#7/#13: the Larks' lobes "hard flat-shaded wedges below the hair"): the curl line is not level -
    # it runs `slant` higher in front (the hair swept back), so at the front of the ear, below the side hair's lower edge,
    # a band of the ear in sight was pressed flat too. With `press_follow` the press starts at the curl line's own
    # middle at each vertex's angle round the head (_side_zbot at the angle's u along the side, - 0.35 curl radius), so
    # every part of the ear below the hair keeps its own shape
    pf = sw.get('press_follow')
    th0_, th1_ = sw.get('th', [64, 150])
    tb0_ = th0_ + sw.get('sweep', 0.0)
    ear_b_ = m['ear_bot_z']
    k = sw['press']
    V = ctx.human.data.vertices
    moved = 0
    wmap = {}
    for i in ears:
        v = V[i]
        if pf:
            th_ = math.degrees(math.atan2(abs(v.co.x), -(v.co.y - yc)))
            u_ = max(0.0, min(1.0, (th_ - tb0_) / max(1.0, th1_ - tb0_)))
            z_lo = _side_zbot(sw, ear_b_, sw.get('slant', 0.0), u_) - 0.35 * sw.get('curl_r', 0.0065) + pf.get('dz', 0.0)
        w = max(0.0, min(1.0, (v.co.z - z_lo) / (pf.get('ramp', 0.012) if pf else 0.012)))
        if w <= 0.0:
            continue
        wmap[i] = w
        c = Vector((0.0, yc, v.co.z))
        d = Vector((v.co.x, v.co.y - yc, 0.0))
        r = d.length
        if r < 1e-4:
            continue
        d /= r
        hit, n, idx, dist = ctx.bvh.ray_cast(c, d, 0.2)     # from the axis outward: the first hit is the head's side
        if hit is None:
            continue
        rs = (hit - c).length
        if r <= rs + 0.001:
            continue
        v.co = c + d * (rs + (r - rs) * (1.0 - w * (1.0 - k)))
        moved += 1
    ps = int((pf or {}).get('smooth', 0))
    if ps and wmap:
        # r25: pressed ray by ray, the rim and the bowl of the ear met and crossed in folds (the concha's floor under the
        # antihelix, the helix's back edge) - hidden under the hair, but held whole in the body collapse (keep_ears) the
        # folds came out at the hair's edge as dark spikes. The pressed part is ironed out: `smooth` passes of a
        # neighbour average, each vertex moving by half its press weight (the lobe below, weight 0, stays as it is)
        nbr = {}
        for e in ctx.human.data.edges:
            a_, b_ = e.vertices
            if a_ in wmap:
                nbr.setdefault(a_, []).append(b_)
            if b_ in wmap:
                nbr.setdefault(b_, []).append(a_)
        for _ in range(ps):
            new_ = {}
            for i, w in wmap.items():
                nb_ = nbr.get(i)
                if not nb_:
                    continue
                avg = sum((V[j].co for j in nb_), Vector()) / len(nb_)
                new_[i] = V[i].co.lerp(avg, 0.5 * w)
            for i, c_ in new_.items():
                V[i].co = c_
    ctx.human.data.update()
    gi = ctx.human.vertex_groups['body'].index
    bm2 = bmesh.new(); bm2.from_mesh(ctx.human.data); bm2.verts.ensure_lookup_table()
    kill = [f for f in bm2.faces if not all(v.index in ctx.visible for v in f.verts)]
    bmesh.ops.delete(bm2, geom=kill, context='FACES_ONLY')
    from mathutils.bvhtree import BVHTree
    ctx.bvh = BVHTree.FromBMesh(bm2)
    bm2.free()
    log(f'ears pressed under the side hair: {moved} verts (to {k:.0%} of their stand-out above the curl)')


def _side_zbot(sw, ear_b, slant, u):
    """the side hair's lower edge (the curl line) at u along the side (0 front, 1 back): `bot` over the ear's bottom,
    `slant` higher in front than behind; r21 (verify-r15 #4: the aux's back hair "ends in a stepped lip"): the curl line
    ended 1-1.3 cm above the shell's own nape border behind the ear - a ledge of curls over a lower edge. `back_drop`
    [u0, dz] brings it down by dz from u0 to the back end (smoothstep), onto the nape line, so the curls run on into it"""
    z = ear_b + sw.get('bot', 0.012) + slant * (0.45 - u)
    bd = sw.get('back_drop')
    if bd and u > bd[0]:
        f = min(1.0, (u - bd[0]) / max(1e-6, 1.0 - bd[0]))
        z -= bd[1] * f * f * (3 - 2 * f)
    return z


def _stitch_band(ctx, hs, yc):
    """r20: the side hair's band for side_waves.stitch - (keep(co), u_of(th), zbot(u), th_of(co), tb0, f_lo, f_hi)"""
    sw = hs['side_waves']
    m = ctx.m
    ear_t = m.get('ear_top_z', m['crown_z'] - 0.1)
    ear_b = m.get('ear_bot_z', ear_t - 0.06)
    th0, th1 = sw.get('th', [64, 150])
    tb0 = th0 + sw.get('sweep', 0.0)          # the lower edge's front (the curls' u = 0), as _side_waves' dir_at(u, 1)
    z_top = ear_t + sw.get('top', 0.026)
    slant = sw.get('slant', 0.0)
    f_lo, f_hi = sw.get('stitch_front', [th0 - 10, th0 + 16])

    def th_of(co):
        return math.degrees(math.atan2(abs(co.x), -(co.y - yc)))

    def u_of(th):
        return max(0.0, min(1.0, (th - tb0) / max(1.0, th1 - tb0)))

    def zbot(u):
        return _side_zbot(sw, ear_b, slant, u)

    fade_h = sw.get('stitch_fade', 0.012)

    def sm(x):
        x = min(1.0, max(0.0, x))
        return x * x * (3 - 2 * x)

    def keep(co):
        """0..1: how far a border vertex keeps its full height (0 = not in the band). It fades where the border comes
        down to the curl line behind the ear (over `stitch_fade` m of height) and along the sideburn ramp in front,
        so the stitched run ends in the shell's own thin edge at both ends (no step, no spike)"""
        if abs(co.x) < 0.015:
            return 0.0
        th = th_of(co)
        if not (f_lo - 2.0 <= th <= th1 + 4.0):
            return 0.0
        zb = zbot(u_of(th))
        if not (zb + 0.0015 < co.z < z_top + 0.012):
            return 0.0
        return max(1e-3, min(sm((co.z - zb - 0.0015) / fade_h), sm((th - f_lo) / max(1e-6, f_hi - f_lo))))
    return keep, u_of, zbot, th_of, tb0, f_lo, f_hi, z_top


def _side_stitch(ctx, hs, shell, yc):
    """r20 (verify-r14 hair minor: the aux's sides and back "stepped slab shelves with sheet edges" - the r14 side-waves
    sheet rose out from under the shell across the side of the head, its top a jagged crossing line where it came out
    of the shell, a flatter slab below it standing off the shell's thinned edge, its back end cut off square): the side
    hair is the shell itself carried on down over the (pressed) ear to the curl line. The shell keeps its full
    thickness along its open border over the ear (_hairline_taper keep), and from every border vertex there a column of
    `stitch_rows` rows runs down to the lower edge (zbot), welded to the border: its radius blends over the first
    `stitch_blend` of the column from the border's onto the side waves' own surface (the head's outer surface dilated
    and smoothed into an envelope over the ear + depth + slanting set waves + clumps). One surface from the crown to
    the curls - no edge and no step. Towards the temple the run's height ramps in over `stitch_front` [deg, deg] (a
    swept-back sideburn edge), and where no curl lies along the lower edge the hair thins to its tips there
    (`stitch_thin` of its depth); at both ends of the run the strip closes onto the shell border (no cut end). Returns
    {side: rb_at(u)} - the lower edge's radius along the curls (_side_waves lays them as before)."""
    from mathutils.bvhtree import BVHTree
    sw = hs['side_waves']
    keep, u_of, zbot, th_of, tb0, f_lo, f_hi, z_top = _stitch_band(ctx, hs, yc)
    th1 = sw.get('th', [64, 150])[1]
    clear, depth = sw.get('clear', 0.004), sw.get('depth', 0.006)
    WA, WN = sw.get('waves', [0.0026, 3.0])
    K = sw.get('stitch_rows', 8)
    bl = sw.get('stitch_blend', 0.45)
    thin = sw.get('stitch_thin', 0.25)
    covered = [(c[0], c[1]) for c in sw.get('curls', [])]
    rnd = _noise

    def radial(s, th):
        a = math.radians(th)
        return Vector((s * math.sin(a), -math.cos(a), 0.0))

    def ray_r(tree, s, th, z):
        d = radial(s, th); c = Vector((0.0, yc, z))
        hit = tree.ray_cast(c + d * 0.25, -d, 0.25)
        return (hit[0] - c).length if hit[0] is not None else None
    # the envelope over the band (as _side_waves, on a 4 deg x 4 mm table): the head's outer surface, the pressed ear
    # grown a little and smoothed, never under the surface + clear
    STH, SZ = 4.0, 0.004
    TH = [f_lo - 8.0 + STH * i for i in range(int((th1 + 10.0 - (f_lo - 8.0)) / STH) + 1)]
    Z0, Z1 = zbot(1.0) - 0.016, z_top + 0.02
    ZS = [Z0 + SZ * j for j in range(int((Z1 - Z0) / SZ) + 1)]
    NI, NJ = len(TH), len(ZS)
    nb4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
    tabs = {}
    for s in (1, -1):
        raw = [[ray_r(ctx.bvh, s, th, z) or 0.075 for z in ZS] for th in TH]
        env = [row[:] for row in raw]
        for _ in range(sw.get('stitch_dilate', 2)):
            env = [[max(env[i2][j2] for i2 in range(max(0, i - 1), min(NI, i + 2)) for j2 in range(max(0, j - 1), min(NJ, j + 2)))
                    for j in range(NJ)] for i in range(NI)]
        for _ in range(sw.get('stitch_smooth', 24)):
            env = [[max(raw[i][j] + clear, (env[i][j] * 2 + sum(env[i + a_][j + b_] for a_, b_ in nb4 if 0 <= i + a_ < NI and 0 <= j + b_ < NJ))
                        / (2 + sum(1 for a_, b_ in nb4 if 0 <= i + a_ < NI and 0 <= j + b_ < NJ)))
                    for j in range(NJ)] for i in range(NI)]
        tabs[s] = (raw, env)

    def tab_at(arr, th, z):
        fi = (th - TH[0]) / STH; fj = (z - ZS[0]) / SZ
        i = max(0, min(NI - 2, int(math.floor(fi)))); j = max(0, min(NJ - 2, int(math.floor(fj))))
        ti = min(1.0, max(0.0, fi - i)); tj = min(1.0, max(0.0, fj - j))
        return (arr[i][j] * (1 - ti) * (1 - tj) + arr[i + 1][j] * ti * (1 - tj)
                + arr[i][j + 1] * (1 - ti) * tj + arr[i + 1][j + 1] * ti * tj)
    me = shell.data
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table()
    Mw = shell.matrix_world; Mi = Mw.inverted()
    dl = bm.verts.layers.deform.active
    oi = bm.verts.layers.int.get('orig')
    # the scalp group's border dips in narrow tongues here and there (a single vertex 1-2 cm below its neighbours):
    # stitched, a tongue's tip left a crease and a speck where three surfaces met. The faces round such a tip go, so
    # the border runs straight across and the strip covers the place
    ntongue = 0
    for _pass in range(4):
        nbr = {}
        for e in bm.edges:
            if e.is_boundary:
                a_, b_ = e.verts
                nbr.setdefault(a_, []).append(b_); nbr.setdefault(b_, []).append(a_)
        kill = []
        for v, nb in nbr.items():
            if len(nb) != 2:
                continue
            co = Mw @ v.co
            if not keep(co):
                continue
            if min((Mw @ nb[0].co).z, (Mw @ nb[1].co).z) - co.z > sw.get('stitch_tongue', 0.006):
                kill.append(v)
        if not kill:
            break
        ntongue += len(kill)
        bmesh.ops.delete(bm, geom=list({f for v in kill for f in v.link_faces}), context='FACES_ONLY')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table()
    nfaces, report = 0, []
    newf = []
    for s in (1, -1):
        raw_t, env_t = tabs[s]

        def band(v, s=s):
            co = Mw @ v.co
            return s * co.x > 0.0 and keep(co)
        bedges = [e for e in bm.edges if e.is_boundary]
        adj = {}
        for e in bedges:
            a, b = e.verts
            if band(a) and band(b):
                adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
        chains, seen = [], set()
        for v0 in list(adj):
            if v0 in seen or len(adj[v0]) != 1:
                continue
            ch = [v0]; seen.add(v0); cur = v0
            while True:
                nx = [w for w in adj[cur] if w not in seen]
                if not nx:
                    break
                cur = nx[0]; ch.append(cur); seen.add(cur)
            chains.append(ch)
        if not chains:
            log(f'side stitch: side {s}: no border run in the band')
            continue
        ch = max(chains, key=len)
        if os.environ.get('SHADOW_STITCH_DBG'):
            loops_ = [v for v in adj if v not in seen]
            log('stitch dbg side %d chains: ' % s + ' | '.join('%d v th %.0f..%.0f z %.3f..%.3f' % (
                len(c_), min(th_of(Mw @ x.co) for x in c_), max(th_of(Mw @ x.co) for x in c_),
                min((Mw @ x.co).z for x in c_), max((Mw @ x.co).z for x in c_)) for c_ in chains) + f' | {len(loops_)} verts on closed loops')
        if th_of(Mw @ ch[0].co) > th_of(Mw @ ch[-1].co):
            ch.reverse()
        # the border vertex just past each end (outside the band) closes the strip onto the shell
        ends = []
        for E, prev in ((ch[0], ch[1] if len(ch) > 1 else None), (ch[-1], ch[-2] if len(ch) > 1 else None)):
            nb = [e.other_vert(E) for e in E.link_edges if e.is_boundary and e.other_vert(E) is not prev]
            ends.append(nb[0] if nb else None)
        run = ([ends[0]] if ends[0] is not None else []) + ch + ([ends[1]] if ends[1] is not None else [])
        cols = []
        # the border wanders back and forth in places (a decimated scalp edge: three vertices at one angle, up-down-up):
        # each column leaves its border vertex at that vertex's own angle but its rows straighten onto a steadily
        # increasing angle (>= stitch_step deg past the column before), so no two columns overlap and fold below the top
        ths_ = [th_of(Mw @ B.co) for B in run]
        thc_ = []
        for t_ in ths_:
            thc_.append(t_ if not thc_ else max(t_, thc_[-1] + sw.get('stitch_step', 0.8)))
        for ci_, B in enumerate(run):
            co = Mw @ B.co
            th = th_of(co); u = u_of(th); zb = zbot(u)
            th_b, th_c = th, thc_[ci_]
            ramp = min(1.0, max(0.0, (th - f_lo) / max(1e-6, f_hi - f_lo))); ramp = ramp * ramp * (3 - 2 * ramp)
            h = max(0.0, co.z - zb) * ramp if B in seen else 0.0
            if h < 0.0008:
                cols.append([B] * (K + 1)); continue
            rB = (co - Vector((0.0, yc, co.z))).length
            d = radial(s, th)
            tfc = keep(co)   # the run's own depth: faded with its border's weight at both ends
            cov = ramp > 0.98 and any(c0 <= u <= c1 for c0, c1 in covered)
            col = [B]
            for j in range(1, K + 1):
                v = j / K
                z = co.z - h * v
                c = Vector((0.0, yc, z))
                w_ = min(1.0, v / 0.35); w_ = w_ * w_ * (3 - 2 * w_)
                th = th_b * (1.0 - w_) + th_c * w_
                d = radial(s, th)
                r_sk = tab_at(raw_t, th, z)
                vv = (z_top - z) / max(0.01, z_top - zb)
                wav = WA * math.sin(2 * math.pi * (WN * u + 0.8 * vv) + 2.0 * rnd.noise(c * 30.0 + Vector((s * 1.7, 0.3, 0.9))))
                lump = sw.get('lumps', 0.0018) * rnd.noise(c * 55.0 + Vector((s * 3.1, 1.1, 0.2)) + d * 3.0)
                r_out = tab_at(env_t, th, z) + depth + wav + lump
                r_out = r_sk + 0.0012 + (r_out - r_sk - 0.0012) * tfc
                b = min(1.0, v / bl); b = b * b * (3 - 2 * b)
                r = rB * (1.0 - b) + r_out * b
                if not cov:   # a free lower edge (no curl over it): the hair thins to its tips
                    t_ = min(1.0, max(0.0, (v - 0.5) / 0.5)); t_ = t_ * t_ * (3 - 2 * t_)
                    r = r_sk + 0.0012 + (r - r_sk - 0.0012) * (1.0 - (1.0 - thin) * t_)
                r = max(r, r_sk + 0.0012)
                nv = bm.verts.new(Mi @ (c + d * r))
                if dl is not None:
                    for g_, w_ in B[dl].items():
                        nv[dl][g_] = w_
                if oi is not None:
                    nv[oi] = B[oi]
                col.append(nv)
            cols.append(col)
        # a light relaxation of the strip's inner rows (the border row and the lower edge stay): the shear between a tall
        # column and a short one (a tongue of the scalp edge) leaves no folded crease
        for _ in range(sw.get('stitch_relax_pos', 2)):
            upd = {}
            for k in range(1, len(cols) - 1):
                for j in range(1, K):
                    x = cols[k][j]
                    if x in run or x in upd:
                        continue
                    nb = [cols[k - 1][j], cols[k + 1][j], cols[k][j - 1], cols[k][j + 1]]
                    if len(set(nb)) < 4:
                        continue
                    upd[x] = x.co * 0.5 + sum((y.co for y in nb), Vector()) * 0.125
            for x, c_ in upd.items():
                x.co = c_
        # clearance: the table is coarser than the ear - every strip vertex, its quads' middles and edge middles keep
        # `stitch_clear` off the body, judged by a ray from outside (the outermost surface: the ear's rim between the
        # table's samples), the pushes taken as a smooth field over the strip (each vertex at least its own need, then
        # relaxed towards its neighbours') - a soft swell over the ear, never a cliff or a fin
        sc_ = sw.get('stitch_clear', 0.0025)
        idx = {}
        for k in range(len(cols)):
            for j in range(1, K + 1):
                x = cols[k][j]
                if x not in run and x not in idx:
                    idx[x] = (k, j)

        def deficit(p_, s=s):
            rd = Vector((p_.x, p_.y - yc, 0.0))
            th_ = math.degrees(math.atan2(abs(rd.x), -rd.y))
            r_ex = ray_r(ctx.bvh, s, th_, p_.z)
            return 0.0 if r_ex is None else max(0.0, r_ex + sc_ - rd.length)
        need = {x: deficit(Mw @ x.co) for x in idx}
        for k in range(len(cols) - 1):
            for j in range(K):
                P = [cols[k][j], cols[k + 1][j], cols[k][j + 1], cols[k + 1][j + 1]]
                if len(set(P)) < 4:
                    continue
                for q in ((P[0].co + P[1].co + P[2].co + P[3].co) * 0.25, (P[2].co + P[3].co) * 0.5, (P[1].co + P[3].co) * 0.5):
                    dq = deficit(Mw @ q)
                    if dq > 0.0:
                        for x in P:
                            if x in need:
                                need[x] = max(need[x], dq)
        for _ in range(sw.get('stitch_relax', 3)):
            nxt = {}
            for x, (k, j) in idx.items():
                nb = [cols[k2][j2] for k2, j2 in ((k - 1, j), (k + 1, j), (k, j - 1), (k, j + 1))
                      if 0 <= k2 < len(cols) and 1 <= j2 <= K and cols[k2][j2] in need]
                avg = sum(need[y] for y in nb) / len(nb) if nb else 0.0
                nxt[x] = max(need[x], 0.5 * (need[x] + avg))
            need = nxt
        npush = 0
        for x, dv in need.items():
            if dv <= 0.0:
                continue
            co = Mw @ x.co
            rd = Vector((co.x, co.y - yc, 0.0))
            if rd.length > 1e-6:
                x.co = Mi @ (co + rd.normalized() * dv); npush += 1
        report.append(f"side {s}: {npush} verts pushed off the ear")
        # winding: the strip continues the shell's faces across each border edge (the shell runs a -> b: the strip b -> a)
        flip = False
        for k in range(len(run) - 1):
            e = bm.edges.get((run[k], run[k + 1]))
            if e is not None and e.link_loops:
                flip = e.link_loops[0].vert is run[k]
                break
        mi = next((f.material_index for f in run[len(run) // 2].link_faces), 0)
        for k in range(len(cols) - 1):
            A, Bc = cols[k], cols[k + 1]
            for j in range(K):
                q = [A[j], Bc[j], Bc[j + 1], A[j + 1]]
                if flip:
                    q = q[::-1]
                uq = []
                for x in q:
                    if x not in uq:
                        uq.append(x)
                if len(uq) < 3:
                    continue
                try:
                    f = bm.faces.new(uq)
                except ValueError:
                    continue
                f.smooth = True; f.material_index = mi
                nfaces += 1
                newf.append(f)
        hs_ = [Mw @ c[0].co for c in cols]
        report.append(f"side {s}: {len(run)} border verts th {th_of(hs_[0]):.0f}..{th_of(hs_[-1]):.0f}")
        if os.environ.get('SHADOW_STITCH_DBG'):
            log('stitch dbg side %d: ' % s + ' '.join('%.0f:%.1f/%.1f' % (th_of(p_), (p_.z - zbot(u_of(th_of(p_)))) * 1000, (len(set(c)) > 1) * 1.0)
                                                    for p_, c in zip(hs_, cols)))
    # no pinholes: a quad that could not be made (two columns collapsed onto one border vertex) leaves a 3-4 edge hole
    # in the strip - filled; and every strip face faces out from the head (a sliver the relaxation tipped over drew a
    # black speck)
    nsf = set(newf)
    sedges = [e for e in bm.edges if e.is_boundary and any(f in nsf for f in e.link_faces)]
    filled = bmesh.ops.holes_fill(bm, edges=sedges, sides=4).get('faces', [])
    for f in filled:
        f.smooth = True
    bm.normal_update()
    nflip = 0
    report.append(f'{len(filled)} pinholes filled, {ntongue} border tongues trimmed')
    bm.to_mesh(me); bm.free(); me.update()
    # the lower edge's radius along the curls: the stitched shell's outer surface at (th(u), zbot(u))
    bmt = bmesh.new(); bmt.from_mesh(me); bmt.transform(Mw)
    tree = BVHTree.FromBMesh(bmt); bmt.free()
    out = {}
    for s in (1, -1):
        raw_t, env_t = tabs[s]

        def rb_at(u, s=s, env_t=env_t):
            th = tb0 + (th1 - tb0) * u
            z = zbot(u) + 0.003
            r = ray_r(tree, s, th, z)
            return r if r is not None else tab_at(env_t, th, z) + depth
        out[s] = rb_at
    log(f"side stitch: {nfaces} faces, {K} rows from the shell's border over the ear to the curls; " + '; '.join(report))
    return out


def _side_waves(ctx, hs, bm, yc, L, shell=None, stitched=None):
    """r14 (verify-r9 #5: "the portrait shows longer wavy hair the model lacks", both Larks "read as a teenage boy"):
    the 1940s sides - hair brushed back from the temple in set waves over the top half of each ear, ending in rolled
    curls about level with the ear lobe (a little higher in front, lower behind the ear: the hair is swept back),
    running back into the hair behind the ear. One sheet per side from under the shell's edge down to the curls,
    standing off the head and the (pressed) ear by the hair's own depth: the head's outer surface (rays from outside
    toward the head's axis) dilated and smoothed into an envelope never under that surface plus `clear`; it carries
    diagonal set waves and clumps. Its top rows and both ends sink under the shell (no edge stands proud of the hair
    above); its lower edge is a run of twisted curls of different sizes and heights (not one tube).
    hair.side_waves: {th: [front, back] deg, top: m above the ear top, bot: m above the ear bottom, slant: m higher in
    front than behind, nu, nv, clear, depth, waves: [amp, count], curl_r, curls: [[u0, u1, dz, r_scale], ...],
    curl_lobes, curl_turns, curl_segs, press}"""
    sw = hs['side_waves']
    m = ctx.m
    ear_t = m.get('ear_top_z', m['crown_z'] - 0.1)
    ear_b = m.get('ear_bot_z', ear_t - 0.06)
    th0, th1 = sw.get('th', [64, 150])
    z_top = ear_t + sw.get('top', 0.026)
    slant = sw.get('slant', 0.0)
    def zbot(u):
        return _side_zbot(sw, ear_b, slant, u)
    NU, NV = sw.get('nu', 13), sw.get('nv', 8)
    clear, depth = sw.get('clear', 0.004), sw.get('depth', 0.006)
    WA, WN = sw.get('waves', [0.0026, 3.0])
    rc = sw.get('curl_r', 0.0065)
    rnd = _noise
    ff, bf, tf_ = sw.get('front_fade', 0.18), sw.get('back_fade', 0.25), sw.get('top_fade', 0.3)
    def fade_u(u):
        f = max(0.0, min(1.0, u / ff, (1.0 - u) / bf))
        return f * f * (3 - 2 * f)
    sweep = sw.get('sweep', 0.0)   # r14b: the front edge sweeps back as it falls (hair brushed back), no vertical cut
    # r18 (the r18 drip above the ear: the sheet ran within 0.1 mm of the shell where it tucks under it, a z-fight that
    # drew a dark drop): every sheet vertex keeps `shell_gap` from the hair already built - pushed further under the
    # shell where it is under it (never closer than 0.6 mm to the skin), else out over it
    from mathutils.bvhtree import BVHTree as _BVH
    shell_tree = None
    if stitched is not None:
        pass
    elif shell is not None:   # the scalp shell (its own object, joined later) + whatever this bmesh already holds
        _sb = bmesh.new(); _sb.from_mesh(shell.data); _sb.transform(shell.matrix_world)
        if len(bm.faces):
            _tm = bpy.data.meshes.new('_sw_tmp'); bm.to_mesh(_tm); _sb.from_mesh(_tm); bpy.data.meshes.remove(_tm)
        shell_tree = _BVH.FromBMesh(_sb); _sb.free()
    elif len(bm.faces):
        shell_tree = _BVH.FromBMesh(bm)
    sgap = sw.get('shell_gap', 0.0)
    for s in (1, -1):
        fj = sw.get('front_jag')   # r21 (verify-r15 #4: the civilian's side hair "an angular dark slab"): [deg, waves, seed]
        def dir_at(u, v=1.0):
            t0 = th0 + sweep * v ** 1.3
            if fj and stitched is None:
                # the sheet's front edge (u = 0) reaches forward in uneven locks down the side instead of running in one
                # straight swept line from the shell to the curls - only ever forward (back, it bared the skin between
                # the shell and the sheet at the temple), none at the top rows (tucked under the shell), fading out
                # across the sheet (none at the back)
                ph = 2 * math.pi * fj[1] * v + (fj[2] if len(fj) > 2 else 0.0) + (0.0 if s > 0 else 1.9)
                w_ = 0.5 + 0.5 * (0.65 * math.sin(ph) + 0.35 * math.sin(2.3 * ph + 0.7))
                t0 -= fj[0] * w_ * (1.0 - u) * max(0.0, min(1.0, (v - 0.2) / 0.25))
            a = math.radians(t0 + (th1 - t0) * u)
            return Vector((s * math.sin(a), -math.cos(a), 0.0))
        def zrow(u, v):
            return z_top + (zbot(u) - z_top) * v
        if stitched is not None:   # r20: the side hair is the shell carried on down (_side_stitch): curls only
            rb_at = stitched[s]
        else:
            raw = [[0.0] * NV for _ in range(NU)]
            for i in range(NU):
                for j in range(NV):
                    d = dir_at(i / (NU - 1), j / (NV - 1))
                    c = Vector((0.0, yc, zrow(i / (NU - 1), j / (NV - 1))))
                    hit, n, idx, dist = ctx.bvh.ray_cast(c + d * 0.25, -d, 0.25)
                    raw[i][j] = (hit - c).length if hit is not None else 0.075
            env = [row[:] for row in raw]
            for _ in range(sw.get('dilate', 1)):   # the ear's outline grows a little (the hair lies over it, not into it)
                env = [[max(env[i2][j2] for i2 in range(max(0, i - 1), min(NU, i + 2)) for j2 in range(max(0, j - 1), min(NV, j + 2)))
                        for j in range(NV)] for i in range(NU)]
            nb4 = ((-1, 0), (1, 0), (0, -1), (0, 1))
            for _ in range(sw.get('smooth', 6)):
                env = [[max(raw[i][j] + clear, (env[i][j] * 2 + sum(env[i + a_][j + b_] for a_, b_ in nb4 if 0 <= i + a_ < NU and 0 <= j + b_ < NV))
                            / (2 + sum(1 for a_, b_ in nb4 if 0 <= i + a_ < NU and 0 <= j + b_ < NV)))
                        for j in range(NV)] for i in range(NU)]
            grid = []
            for i in range(NU):
                u = i / (NU - 1)
                row = []
                for j in range(NV):
                    v = j / (NV - 1)
                    d = dir_at(u, v)
                    f = (fade_u(u) * min(1.0, v / tf_)) ** 0.8
                    f = f * f * (3 - 2 * f)
                    co = Vector((0.0, yc, zrow(u, v)))
                    wav = WA * math.sin(2 * math.pi * (WN * u + 0.8 * v) + 2.0 * rnd.noise(co * 30.0 + Vector((s * 1.7, 0.3, 0.9))))
                    lump = sw.get('lumps', 0.0018) * rnd.noise(co * 55.0 + Vector((s * 3.1, 1.1, 0.2)) + d * 3.0)
                    r_out = env[i][j] + depth + wav + lump
                    r_in = raw[i][j] + 0.0025
                    rr = r_in + (r_out - r_in) * f
                    if shell_tree is not None and sgap > 0:
                        for _it in range(3):
                            p_ = co + d * rr
                            loc, nrm, _i, dist = shell_tree.find_nearest(p_, sgap * 3)
                            if loc is None or dist >= sgap:
                                break
                            side_ = (p_ - loc).dot(nrm)
                            if side_ < 0 and rr - (sgap - dist) * 1.5 > raw[i][j] + 0.0006:
                                rr -= (sgap - dist) * 1.5
                            else:
                                rr += (sgap - dist) * 1.5
                    row.append(co + d * rr)
                grid.append(row)
            # r18: the vertices alone keep clear, but a 1-2 cm quad between them still crossed the shell at a few degrees
            # (two surfaces within 0.1 mm over a band: the drip above the ear). Each quad is sampled 4x4; a sample nearer
            # the shell than `shell_gap` pushes the quad's corners (by its bilinear weights) away from it - deeper under
            # the shell where it lies under it, out over it where it lies outside
            if shell_tree is not None and sgap > 0:
                def _rad(p):
                    return Vector((p.x, p.y - yc, 0.0))
                for _it in range(6):
                    acc = [[0.0] * NV for _ in range(NU)]
                    for i in range(NU - 1):
                        for j in range(NV - 1):
                            P00, P10, P01, P11 = grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]
                            for a_ in (0.125, 0.375, 0.625, 0.875):
                                for b_ in (0.125, 0.375, 0.625, 0.875):
                                    p_ = P00 * ((1 - a_) * (1 - b_)) + P10 * (a_ * (1 - b_)) + P01 * ((1 - a_) * b_) + P11 * (a_ * b_)
                                    loc, nrm, _i, dist = shell_tree.find_nearest(p_, sgap)
                                    if loc is None or dist >= sgap:
                                        continue
                                    sgn = -1.0 if (p_ - loc).dot(nrm) < 0 else 1.0
                                    need = (sgap - dist) * sgn
                                    for (ii, jj, w) in ((i, j, (1 - a_) * (1 - b_)), (i + 1, j, a_ * (1 - b_)), (i, j + 1, (1 - a_) * b_), (i + 1, j + 1, a_ * b_)):
                                        if abs(need * w) > abs(acc[ii][jj]):
                                            acc[ii][jj] = need * w * 1.6
                    moved = 0
                    for i in range(NU):
                        for j in range(NV):
                            if acc[i][j] == 0.0:
                                continue
                            p_ = grid[i][j]; dv = _rad(p_)
                            if dv.length < 1e-6:
                                continue
                            dv.normalize()
                            q = p_ + dv * acc[i][j]
                            if acc[i][j] < 0 and (_rad(q).length - raw[i][j]) < 0.0006:
                                q = p_ + dv * abs(acc[i][j]) * 1.5      # no room under the shell: over it instead
                            grid[i][j] = q; moved += 1
                    if not moved:
                        break
            vg = [[bm.verts.new(p) for p in row] for row in grid]
            for i in range(NU - 1):
                for j in range(NV - 1):
                    q = (vg[i][j], vg[i + 1][j], vg[i + 1][j + 1], vg[i][j + 1])
                    bm.faces.new(q if s > 0 else q[::-1])
            # the curls along the lower edge: centres inside the sheet's bottom row, never into the ear lobe
            def rb_at(u):   # the sheet's bottom-row radius, interpolated
                x = u * (NU - 1); i0 = min(NU - 2, int(x)); f = x - i0
                p0, p1 = grid[i0][-1], grid[i0 + 1][-1]
                return ((p0 - Vector((0.0, yc, p0.z))).length * (1 - f) + (p1 - Vector((0.0, yc, p1.z))).length * f)
        for ci, cv_ in enumerate(sw.get('curls', [[0.0, 1.0, 0.0, 1.0]])):
            u0, u1, dz, rs_ = cv_[:4]
            # r25: a curl's own options as a 5th entry - {n: rings per unit u (curl_n), taper_first: rings over which its
            # front end tapers and sinks (curl_taper)}. The aux's first curl had 8 rings and curl_taper 5 (r24, rounded
            # tips behind the ears): every ring of it lay in a taper, its front half thinned and sunk up to 7.6 mm into
            # the head (curl_bury) - under the stitched side hair's full-thickness lower edge for ~2 cm in front of the
            # ear, where that edge then showed as a ruler-straight cut ending in a corner (verify-r19 #2/#7/#13)
            copt = cv_[4] if len(cv_) > 4 and isinstance(cv_[4], dict) else {}
            nc = max(6, int(copt.get('n', sw.get('curl_n', 26)) * (u1 - u0)) + 1)
            cpts, crad = [], []
            cmin = sw.get('curl_min', 0.3)   # r18 (verify-r12 #3: "a dark needle thorn at the top of the ear"): the first
            # curl thinned with the sheet's front fade to 30 % of its radius - a 2 cm cone ending in a point at the temple;
            # a curl keeps most of its girth (`curl_min`) and its end buries into the head instead (curl_bury)
            # r25 (verify-r19 #2/#7/#13: the aux's side hair "ends in a ruler-straight cut with a sharp corner above the
            # ear"): stitched, the side hair keeps its full thickness right down to the corner where the sideburn's
            # swept edge meets the curl line, but the curl rose out from under it only over the sheet's front fade
            # (front_fade 0.24 - ~2 cm in front of the ear), so the shell's own straight lower edge and its corner showed
            # there. `curl_front_fade` (u) brings the curl out onto the lower edge that much sooner: the curl runs on
            # under the edge right to the corner and ends there in its rounded, buried cap
            cff = sw.get('curl_front_fade')
            for k in range(nc):
                u = u0 + (u1 - u0) * k / (nc - 1)
                d = dir_at(u)
                fu = fade_u(u)
                if cff is not None:
                    _f = max(0.0, min(1.0, u / max(1e-6, cff), (1.0 - u) / bf))
                    fu = _f * _f * (3 - 2 * _f)
                ck = rc * rs_ * (cmin + (1.0 - cmin) * fu) * (1.0 + 0.12 * rnd.noise(Vector((u * 9.0, s * 2.0 + ci, 0.4))))
                zc = zbot(u) - rc * 0.35 + dz * math.sin(math.pi * (k / (nc - 1)))
                c = Vector((0.0, yc, zc))
                hit, n, idx, dist = ctx.bvh.ray_cast(c + d * 0.25, -d, 0.25)
                r_skin = (hit - c).length if hit is not None else rb_at(u) - 0.01
                r_lo = r_skin + ck * 0.55
                rcen = r_lo + (max(rb_at(u) - ck * 0.55, r_skin + ck * 0.8) - r_lo) * fu
                cpts.append(c + d * rcen)
                crad.append(ck)
            bury = sw.get('curl_bury', 0.8)
            def csink(k, cpts=cpts, u0=u0, u1=u1, nc=nc, bury=bury):
                d = dir_at(u0 + (u1 - u0) * k / (nc - 1))
                return -d * (crad[k] * bury) + Vector((0.0, 0.0, crad[k] * (0.4 if bury <= 0.8 else 0.15)))
            _twist_tube(bm, cpts, crad, segs=sw.get('curl_segs', 12), lobes=sw.get('curl_lobes', 3), turns=sw.get('curl_turns', 2.2) * (u1 - u0) * 1.6,
                        groove=sw.get('curl_groove', 0.14), seed=hs.get('seed', 3) + (5 if s > 0 else 9) + 3 * ci, taper=sw.get('curl_taper', 3),
                        taper_first=copt.get('taper_first'),
                        sink=csink, rough=0.05, round_end=sw.get('round_ends', False), cap_rings=sw.get('curl_cap_rings', 0),
                        end_min=sw.get('curl_end_min', 0.35))
    log(f"side waves: {'stitched to the shell' if stitched is not None else f'{NU}x{NV} sheet'} + {len(sw.get('curls', [0]))} curls per side, depth {depth}, curl r {rc}, slant {slant}")


def hair_rolled(ctx, spec):
    """Grethe: a 1940s front roll over a short scalp shell, plus a low bun at the nape. All one 'hair_cap' object
    (the headgear fit and trim_hair see the roll and the bun)."""
    hs = spec.get('hair', {})
    sc = _scalp(ctx)
    if not sc:
        return None
    m = ctx.m
    crown = m['crown_z']; ear = m.get('ear_top_z', crown - 0.1)
    yc = m['skull_center'][1]
    L = hs.get('length', 0.012)

    # verify-r2 ("a wedge lock at the temple"): hair combed back to a bun leaves the temple bare in front of the ear;
    # the scalp group's sideburn is not used (faces in front of the ear, below a line rising from the ear top)
    tc = hs.get('temple_cut')   # [dz above the ear top, dy in front of the ear's centre, rise per metre forward]
    ear_y = m.get('ear_y', yc)

    def in_cut(c):
        if tc and abs(c.x) > 0.035:
            fwd = (ear_y - tc[1]) - c.y            # how far in front of the cut line
            return fwd > 0 and c.z < ear + tc[0] + fwd * (tc[2] if len(tc) > 2 else 0.0)
        return False

    def pred(c, d, idx):
        return all(i in sc for i in idx) and not in_cut(c)

    # verify-r2 ("one smooth glossy shell"): the hair is combed back to the bun, so strands run along the great circles
    # through the bun: the shell carries shallow irregular grooves along them (geometry, so the bake's AO and normal
    # map catch them too), fading out at the front where the roll takes over
    bw0, bh0, bd0 = hs.get('bun', [0.06, 0.05, 0.035])
    bun_c = Vector((0.0, yc + 0.09, ear - 0.012))
    C0 = Vector((0.0, yc, (ear + crown) / 2))
    ax = (bun_c - C0).normalized()
    e1 = Vector((1, 0, 0)); e1 = (e1 - ax * e1.dot(ax)).normalized(); e2 = ax.cross(e1)
    G = hs.get('grooves', 0.0)
    def groove(co):
        if not G:
            return 0.0
        d = (co - C0).normalized()
        tt = math.acos(max(-1.0, min(1.0, d.dot(ax))))
        psi = math.atan2(d.dot(e2), d.dot(e1))
        w_ = psi + 0.25 * math.sin(3 * psi + 0.9) + 0.12 * _noise.noise(co * 40.0)
        ridge = 0.5 + 0.5 * math.cos(hs.get('groove_n', 22) * w_)
        fade = max(0.0, min(1.0, 1.2 - tt / 2.2))
        return G * (ridge ** 1.5 - 0.5) * fade

    WV = hs.get('waves')   # r12 (verify-r7 #6: "one smooth auburn sausage roll", "smooth helmet"): [amplitude, count]
    def wave(co):
        # 1940s set waves: ridges running ACROSS the strands (rings round the axis through the bun), each one a little
        # irregular in height and position, fading out towards the bun where the hair is gathered
        if not WV:
            return 0.0
        d = (co - C0).normalized()
        tt = math.acos(max(-1.0, min(1.0, d.dot(ax))))
        ph = WV[1] * tt + 1.6 * _noise.noise(co * 18.0 + Vector((3.1, 0.7, 1.9)))
        fade = max(0.0, min(1.0, (tt - 0.35) / 0.5))
        return WV[0] * math.sin(ph) * fade * (0.75 + 0.5 * _noise.noise(co * 25.0 + Vector((0.3, 5.2, 2.2))))

    LU = hs.get('lumps')   # r13 (verify-r8 #5: "a smooth slab helmet"): [amplitude, frequency, side weight]
    _ls = Vector((hs.get('seed', 3) * 0.71, 2.3, 0.9))
    def lump(co):
        # set curls: rounded clumps of 1.5-2.5 cm in the hair mass, stronger at the sides and over the ears (where the
        # portraits' curls are) than on the crown under the headgear
        if not LU:
            return 0.0
        side = max(0.0, min(1.0, (abs(co.x) - 0.025) / 0.035))
        w_ = (1.0 - LU[2]) + LU[2] * side
        return LU[0] * w_ * (_noise.noise(co * LU[1] + _ls) + 0.4 * _noise.noise(co * LU[1] * 2.3 + _ls * 1.7))

    def off(co, d):
        t = max(0.0, min(1.0, (co.z - ear) / max(0.01, crown - ear)))
        return 0.004 + L * (0.55 + 0.45 * t) + 0.0012 * _noise.noise(co * 60.0) + groove(co) + wave(co) + lump(co)

    if hs.get('side_waves'):   # r14: the ears' tops pressed under the side hair before anything reads the head's surface
        _press_ears(ctx, hs['side_waves'])
    mat = _hair_mat(spec)
    nape = hs.get('nape')   # [z above the ear bottom, fade width, floor, jag]
    nape_t = (m.get('ear_bot_z', ear - 0.05) + nape[0], nape[1], nape[2], nape[3]) if nape else None
    # r13 (verify-r8 #5: "a hard temple edge"): the hairline's fade (width m, floor) from the spec
    _et = hs.get('edge_taper', [0.012, 0.3])
    # r20 (verify-r14: the aux's side hair "stepped slab shelves with sheet edges"): side_waves.stitch - the shell keeps
    # its full thickness along its border over the ears and the side hair is carried on down from it (_side_stitch)
    _stitch = bool((hs.get('side_waves') or {}).get('stitch'))
    _keep = _stitch_band(ctx, hs, yc)[0] if _stitch else None
    o = make_shell(ctx, 'hair_cap', pred, offset_fn=off, smooth=2,
                   shape_fn=_hairline_taper(ctx, _et[0], _et[1], iters=hs.get('hairline_iters', 8), nape=nape_t, keep=_keep,
                                            rim=((ear + hs['rim_jag'][0], hs['rim_jag'][1], hs['rim_jag'][2],
                                                  hs['rim_jag'][3] if len(hs['rim_jag']) > 3 else 0.7) if hs.get('rim_jag') else None)), mat=mat,
                   rim=0, cover=False, target_tris=hs.get('tris', 520), min_off=0.0012, keep_edges=hs.get('keep_hairline', False))
    # ---- front roll: tube along the front hairline (temple to temple), resting on the shell ----
    R = hs.get('front_roll_r', 0.022)
    brow = m['brow_top_z']
    zr = brow + hs.get('roll_dz', 0.042)
    span = hs.get('roll_span', 64)
    rsegs = hs.get('roll_segs', 10)
    # the roll sits ON the front hairline (the lowest scalp vertex in front at each angle), never on bare forehead: r2
    # placed it at brow + roll_dz and a band of skin showed between the roll and the hair (it read as a headband)
    HV = ctx.human.data.vertices
    front = [(math.degrees(math.atan2(HV[i].co.x, -(HV[i].co.y - yc))), HV[i].co.z) for i in sc
             if HV[i].co.y < yc - 0.02 and not in_cut(HV[i].co)]
    zmin_end = brow + hs.get('roll_end_min', -1.0)   # r7: the roll's ends never droop down the temple
    def hairline(th):
        zs = [z for a, z in front if abs(a - th) < 7]
        return min(zs) if zs else None
    pts = []
    npt = hs.get('roll_points', 17 if hs.get('twist') else 13)
    zs = []
    for k in range(npt):
        th = -span + 2 * span * k / (npt - 1)
        hz = hairline(th) if hs.get('roll_on_hairline', True) else None
        z = (hz + R * hs.get('roll_lift', 0.55)) if hz is not None else zr + 0.012 * (abs(th) / span) ** 2
        zs.append(max(z, zmin_end))
    # r8 (verify-r3: "the front roll reads as cardboard steps", "sawtooth hairline"): the hairline is the lowest scalp
    # vertex near each angle - a staircase of the MakeHuman scalp group's faces - and the roll followed it step by step.
    # It follows a smoothed line (end heights kept)
    for _ in range(hs.get('roll_smooth', 0)):
        zs = [zs[0]] + [(zs[k - 1] + 2 * zs[k] + zs[k + 1]) / 4 for k in range(1, npt - 1)] + [zs[-1]]
    for k in range(npt):
        th = -span + 2 * span * k / (npt - 1)
        z = zs[k]
        p, n = _head_surface(ctx, th, z, yc)
        nh = Vector((n.x, n.y, 0.0)).normalized() if Vector((n.x, n.y, 0)).length > 1e-4 else n
        rr = R * (0.55 + 0.45 * math.cos(math.radians(th) * 90 / span * 0.9))   # fattest at the centre
        # r12 (verify-r7 #5/#6: the portrait's roll is swept up on her right, smaller on the left, and never a uniform
        # tube): bigger on one side (`roll_asym`, + = her left), and lumpy along its length (`roll_lumps`)
        rr *= 1.0 + hs.get('roll_asym', 0.0) * (th / span) + hs.get('roll_lumps', 0.0) * _noise.noise(Vector((th * 0.09, 0.3, 1.7)))
        pts.append((p + nh * (L * 0.7 + rr * hs.get('roll_out', 0.6)), rr))
    bm = bmesh.new()
    tw = hs.get('twist')
    if not hs.get('front_roll', True):   # r7 aux: swept straight back under the side cap (the cap's band cut the roll)
        pass
    elif hs.get('roll_pieces'):
        # r14 (verify-r9 #6: "the civilian Lark's front roll is a faceted smooth uniform band"): the portrait's front is
        # not one tube from temple to temple but a big barrel curl swept up on her right, a softer lower wave over the
        # middle and a small curl tucked at her left temple - separate curls of different sizes along the (smoothed)
        # hairline, each wound with fewer, rounder strand ridges (>= 4 ring vertices per ridge: 5 ridges on 12 vertices
        # were drawn as a zig-zag of flat facets), its ends tapering down into the hair
        ths = [-span + 2 * span * k / (npt - 1) for k in range(npt)]
        def z_at(th):
            th = max(ths[0], min(ths[-1], th))
            for k in range(npt - 1):
                if ths[k] <= th <= ths[k + 1]:
                    f = (th - ths[k]) / max(1e-6, ths[k + 1] - ths[k])
                    return zs[k] * (1 - f) + zs[k + 1] * f
            return zs[-1]
        for pi_, pc in enumerate(hs['roll_pieces']):
            th0, th1 = pc['th']
            rp = pc.get('r', R)
            npc = pc.get('n', 13)
            ppts, prad = [], []
            for k in range(npc):
                f = k / (npc - 1)
                th = th0 + (th1 - th0) * f
                z = z_at(th) - R * hs.get('roll_lift', 0.55) + rp * pc.get('lift', hs.get('roll_lift', 0.55)) + pc.get('dz', 0.0) * math.sin(math.pi * f)
                p, n = _head_surface(ctx, th, z, yc)
                nh = Vector((n.x, n.y, 0.0)).normalized() if Vector((n.x, n.y, 0)).length > 1e-4 else n
                rr = rp * (0.62 + 0.38 * math.sin(math.pi * f) ** 0.7) * (1.0 + pc.get('lumps', 0.15) * _noise.noise(Vector((th * 0.11, 0.7 + pi_, 1.3))))
                ppts.append(p + nh * (L * 0.7 + rr * pc.get('out', 0.15)))
                prad.append(rr)
            def psink(k, ppts=ppts, prad=prad, th0=th0, th1=th1, npc=npc):
                th = th0 + (th1 - th0) * k / (npc - 1)
                _p, _n = _head_surface(ctx, th, ppts[k].z, yc)
                return -(_n.normalized()) * (prad[k] * 0.9)
            _twist_tube(bm, ppts, prad, segs=pc.get('segs', 16), lobes=pc.get('lobes', 3), turns=pc.get('turns', 1.6),
                        groove=pc.get('groove', 0.16), seed=hs.get('seed', 3) + 11 * pi_, taper=pc.get('taper', 3), sink=psink,
                        rough=pc.get('rough', 0.05))
        log(f"front roll: {len(hs['roll_pieces'])} curls")
    elif tw:   # verify-r1 ("tyre-like front roll"): hair wound round the roll leaves spiral ridges; a little uneven
        # verify-r2 ("a smooth uniform band with one seam"): deeper, finer, irregular strand ridges and ends that taper
        # into the side hair instead of stopping blunt
        NPT = len(pts)
        def sink(k):
            th = -span + 2 * span * k / (NPT - 1)
            _p, _n = _head_surface(ctx, th, pts[k][0].z, yc)
            return -(_n.normalized()) * (pts[k][1] * 0.9)
        _twist_tube(bm, [p for p, r in pts], [r for p, r in pts], segs=rsegs, lobes=tw.get('lobes', 3),
                    turns=tw.get('turns', 2.5), groove=tw.get('groove', 0.16), seed=hs.get('seed', 3),
                    taper=tw.get('taper', 1), sink=sink if tw.get('taper', 1) > 1 else None, rough=tw.get('rough', 0.0),
                    round_end=tw.get('round_end', False))
    else:
        _tube(bm, [p for p, r in pts], R, segs=rsegs, taper_ends=0.5, rfn=lambda k, n: pts[k][1])
    if hs.get('side_waves'):
        _side_waves(ctx, hs, bm, yc, L, shell=o, stitched=_side_stitch(ctx, hs, o, yc) if _stitch else None)
    nape_o = None
    if hs.get('nape_roll'):
        if (hs['nape_roll'] or {}).get('skin_weights'):
            # r22c (own z-fight sweep: crouch_idle head y120, the roll's underside within 0.3 mm of the neck skin): the
            # roll's underside over the middle of the nape moves as the shell border it lies on does - the shell's
            # weights (inherited from the skin, head + neck at the nape); its top and ends stay rigid on the head
            # (_nape_roll_weights)
            nbm = bmesh.new()
            _info = _nape_roll(ctx, hs, nbm, o, yc)
            if nbm.verts and _info:
                nape_o = geo.obj_from_bm('hair_nape_roll', nbm, mat)
                geo.transfer_weights(nape_o, o, ctx.rig)
                _nape_roll_weights(nape_o, _info, hs['nape_roll'])
            else:
                nbm.free()
        else:
            _nape_roll(ctx, hs, bm, o, yc)
    # ---- bun at the nape ----
    bw, bh, bd = hs.get('bun', [0.06, 0.05, 0.035])
    zb = ear - 0.012
    p, n = _head_surface(ctx, 180, zb, yc)
    nb = Vector((0, 1, 0))
    if hs.get('bun_style') == 'chignon':   # verify-r2: a gathered, twisted chignon with volume, sunk into the hair
        nb2 = (n.normalized() + Vector((0, 0, -0.15))).normalized()
        _chignon(bm, p + nb2 * (L * 0.6 + hs.get('bun_out', 0.004)), nb2, R=bw * 0.4, r=bd * 0.42, seed=hs.get('seed', 3) + 7,
                 segs=hs.get('bun_segs', 8), groove=hs.get('bun_groove', 0.2), N=hs.get('bun_n', 18),
                 fill=hs.get('bun_fill'),   # r8: rounder (verify-r3 "faceted bun")
                 turns=hs.get('bun_turns', 6.0), turns_in=hs.get('bun_turns_in', -4.0), full_amp=hs.get('bun_full_amp'),
                 full_smooth=hs.get('bun_full_smooth', 1), knot_noise=hs.get('bun_knot_noise', 0.0012),
                 knot_segs=hs.get('bun_knot_segs', 10))
    elif hs.get('bun_coil'):   # a coiled chignon (a ball read as plastic): a tube wound twice round on the back of the head
        _coil_bun(bm, p + nb * (L * 0.6 - 0.002), nb, bw, bh, bd)
    else:
        prof = [(0.0, bd)] + [(0.5 * math.sin(math.pi * k / 8), bd * (0.5 + 0.5 * math.cos(math.pi * k / 8))) for k in range(1, 8)] + [(0.0, 0.0)]
        geo.add_lathe(bm, prof, geo.M_at(p + nb * (L * 0.6 - 0.004), geo.frame(nb, (0, 0, 1))), segs=12, sx=bw, sy=bh)
    extra = geo.obj_from_bm('hair_roll', bm, mat)
    geo.rigid_weights(extra, 'head', ctx.rig)
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    extra.select_set(True); o.select_set(True)
    if nape_o is not None:
        nape_o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.join()
    log(f'hair rolled: {tri_count(o)} tris (roll r {R}, bun {bw}x{bh}x{bd})')
    return o


def masks4(ctx, spec):
    """masks4 colour attribute: R = lip tint (MakeHuman 'lips' group, feathered), G = healed scrapes on the legs."""
    sk = spec.get('skin', {})
    if not (sk.get('lips') or sk.get('scrapes') or sk.get('stocking_feet') or sk.get('wrist_even')):
        return
    h = ctx.human
    me = h.data
    attr = me.color_attributes.get('masks4') or me.color_attributes.new('masks4', 'FLOAT_COLOR', 'POINT')
    # r13 (verify-r8 #4): B = the stockinged foot - in a pump's low throat the instep shows, and the stocking shell
    # (outfit_trousers) ends above the foot (carried over the toes it crumpled the toe box it is contained in): the
    # foot's own skin takes the stocking's colour, feathered in over 2 cm above the foot so no seam shows
    sf = sk.get('stocking_feet')
    ank = ctx.m.get('ankle_z', 0.08)
    lip_w = {}
    g = h.vertex_groups.get('lips')
    if g and sk.get('lips'):
        for v in me.vertices:
            for x in v.groups:
                if x.group == g.index:
                    lip_w[v.index] = x.weight
    spots = []
    rnd = random.Random(sk.get('seed', 7) + 404)
    for s in sk.get('scrapes', []):
        part, side = s.split('_')
        b = ctx.bone['calf_' + side][0]   # knee joint (calf head)
        t = ctx.bone['calf_' + side][1]
        if part == 'knee':
            c = b + Vector((0, -0.055, 0.0))
            spots.append((c, 0.022, side))
        else:   # shin: a third of the way down the calf, on the front
            c = b.lerp(t, 0.35) + Vector((0, -0.05, 0.0))
            spots.append((c, 0.018, side))
    for v in me.vertices:
        d = ctx.dom[v.index]
        lr = lip_w.get(v.index, 0.0)
        sg = 0.0
        if d and (d.startswith('calf') or d.startswith('thigh')):
            for c, r, side in spots:
                if d.endswith(side):
                    q = v.co - c
                    q.z *= 0.6    # a graze is taller than wide
                    sg = max(sg, max(0.0, 1 - q.length / r) ** 0.8)
        sb = 0.0
        if sf and d and (d.startswith('foot') or d.startswith('ball') or d.startswith('calf')):
            sb = 1.0 if (d.startswith('foot') or d.startswith('ball')) else max(0.0, min(1.0, (ank + sf.get('up', 0.03) - v.co.z) / 0.02))
        attr.data[v.index].color = (lr, sg, sb, 1.0)


_SKIN_PX = {}


def _skin_texel(me, uv):
    """the skin material's base texture at uv (linear RGB), cached as a numpy array per image (r16 wrist_even auto)"""
    import numpy as np
    img = _SKIN_PX.get('img')
    if img is None:
        for mat in me.materials:
            if mat and mat.get('kind') == 'skin' and mat.node_tree:
                for n_ in mat.node_tree.nodes:
                    if n_.type == 'TEX_IMAGE' and n_.image and n_.image.size[0] > 0:
                        img = n_.image; break
            if img is not None:
                break
        if img is None:
            return None
        w_, h_ = img.size
        a_ = np.empty(w_ * h_ * img.channels, dtype=np.float32); img.pixels.foreach_get(a_)
        a_ = a_.reshape(h_, w_, img.channels)[:, :, :3]
        if img.colorspace_settings.name.lower().startswith('srgb'):
            a_ = np.where(a_ <= 0.04045, a_ / 12.92, ((a_ + 0.055) / 1.055) ** 2.4)
        _SKIN_PX['img'] = img; _SKIN_PX['a'] = a_
    a_ = _SKIN_PX['a']
    h_, w_ = a_.shape[:2]
    x = int(min(w_ - 1, max(0, (uv.x % 1.0) * w_))); y = int(min(h_ - 1, max(0, (uv.y % 1.0) * h_)))
    p_ = a_[max(0, y - 1):y + 2, max(0, x - 1):x + 2].reshape(-1, 3).mean(axis=0)
    return [float(p_[0]), float(p_[1]), float(p_[2])]


def wrist_even(ctx, spec):
    """r13 (verify-r8 minor: "a lighter rectangular skin patch at the wrist / palm heel"): MakeHuman's skin texture has
    the hand as its own UV island, a few per cent lighter than the forearm's, and the seam between them (round the wrist
    and up the inside of it) showed as a stepped lighter patch once the sleeve rode up in the throw. A face-corner colour
    'wristfix' darkens the hand island's corners by spec skin.wrist_even.color at the seam, fading out over `reach` m
    into the hand; the forearm's corners keep 1.0 - so a vertex on the seam takes the forearm's tone on both sides."""
    we = (spec.get('skin') or {}).get('wrist_even')
    if not we:
        return
    from collections import deque
    h = ctx.human
    me = h.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    U = [{l.vert.index: l[uvl].uv.copy() for l in f.loops} for f in bm.faces]
    isl = [-1] * len(bm.faces)
    n = 0
    for f in bm.faces:
        if isl[f.index] >= 0:
            continue
        isl[f.index] = n; q = deque([f])
        while q:
            g = q.popleft()
            for e in g.edges:
                for g2 in e.link_faces:
                    if isl[g2.index] < 0 and all((U[g.index][v.index] - U[g2.index][v.index]).length < 1e-5 for v in e.verts):
                        isl[g2.index] = n; q.append(g2)
        n += 1
    col = we.get('color', (0.91, 0.92, 0.94)); reach = we.get('reach', 0.05)
    fix = [None] * len(bm.faces)
    from collections import Counter
    for side in ('l', 'r'):
        hb = ctx.bone.get('hand_' + side) if hasattr(ctx.bone, 'get') else ctx.bone['hand_' + side]
        if not hb:
            continue
        wrist, tip = Vector(hb[0]), Vector(hb[1])
        mid = (wrist + tip) / 2
        near = [isl[f.index] for f in bm.faces if (f.calc_center_median() - mid).length < 0.03]
        if not near:
            continue
        hi = Counter(near).most_common(1)[0][0]
        seam = [v.co.copy() for v in bm.verts if (v.co - wrist).length < 0.08
                and any(isl[f.index] == hi for f in v.link_faces) and any(isl[f.index] != hi for f in v.link_faces)]
        if not seam:
            continue
        col_s = col
        if we.get('auto'):
            # r16 (verify-r10 minor: "the hand paler than the wrist, with a seam line"): a guessed 6-9 % darkening
            # faded over 5 cm left the rest of the hand paler and drew the fade's end as a line. The forearm-to-hand
            # ratio is MEASURED in the skin texture (linear light) across the seam: each seam vertex's colour on the
            # hand island and on the forearm island(s) beside it, averaged; the whole hand island takes it (`whole`)
            # sampled a band 6-35 mm either side of the seam, not on it: the texture's islands are padded at their
            # borders with each other's colours, so texels on the seam itself read the same on both sides
            lo_, hi_ = we.get('band', (0.006, 0.035))
            acc_h, acc_f = [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
            nh_ = nf_ = 0
            for v in bm.verts:
                if (v.co - wrist).length > 0.12:
                    continue
                d = min((v.co - p).length for p in seam)
                if not (lo_ <= d <= hi_):
                    continue
                f = v.link_faces[0] if v.link_faces else None
                if f is None:
                    continue
                if all(isl[g.index] == hi for g in v.link_faces):
                    side_ = 'h'
                elif all(isl[g.index] != hi for g in v.link_faces) and ctx.dom[v.index].startswith('lowerarm'):
                    side_ = 'f'
                else:
                    continue
                c3 = _skin_texel(me, U[f.index][v.index])
                if c3 is None:
                    continue
                if side_ == 'h':
                    acc_h = [a_ + b_ for a_, b_ in zip(acc_h, c3)]; nh_ += 1
                else:
                    acc_f = [a_ + b_ for a_, b_ in zip(acc_f, c3)]; nf_ += 1
            if nh_ and nf_:
                col_s = tuple(max(0.7, min(1.1, (acc_f[k] / nf_) / max(1e-4, acc_h[k] / nh_))) for k in range(3))
        cnt = 0
        for f in bm.faces:
            if isl[f.index] != hi:
                continue
            fix[f.index] = []
            for l in f.loops:
                if we.get('whole'):
                    w = 1.0
                else:
                    d = min((l.vert.co - p).length for p in seam)
                    w = max(0.0, 1.0 - d / reach)
                fix[f.index].append(tuple(1.0 - (1.0 - c) * w for c in col_s))
            cnt += 1
        log(f'wrist_even {side}: hand island {hi} ({cnt} faces), {len(seam)} seam verts, x ({col_s[0]:.3f}, {col_s[1]:.3f}, {col_s[2]:.3f})')
    bm.free()
    attr = me.color_attributes.get('wristfix') or me.color_attributes.new('wristfix', 'FLOAT_COLOR', 'CORNER')
    attr = me.color_attributes['wristfix']
    for p_ in me.polygons:
        fx = fix[p_.index]
        for k, li in enumerate(p_.loop_indices):
            c = fx[k] if fx else (1.0, 1.0, 1.0)
            attr.data[li].color = (c[0], c[1], c[2], 1.0)


def tweak_skin_4(human, spec):
    sk = spec.get('skin', {})
    if not (sk.get('lips') or sk.get('scrapes') or sk.get('stocking_feet') or sk.get('wrist_even')):
        return
    for mat in human.data.materials:
        if not mat or mat.get('kind') != 'skin':
            continue
        nt = mat.node_tree
        p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        lk = p.inputs['Base Color'].links
        if not lk:
            continue
        cur = lk[0].from_socket
        at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'masks4'
        sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(at.outputs['Color'], sep.inputs['Color'])
        tc = nt.nodes.new('ShaderNodeTexCoord')

        def mix(fac, strength, col, blend):
            nonlocal cur
            ml = nt.nodes.new('ShaderNodeMath'); ml.operation = 'MULTIPLY'; ml.inputs[1].default_value = strength
            nt.links.new(fac, ml.inputs[0])
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = blend
            nt.links.new(ml.outputs[0], mx.inputs['Factor']); nt.links.new(cur, mx.inputs['A']); mx.inputs['B'].default_value = (*col, 1)
            cur = mx.outputs['Result']
        if sk.get('lips'):   # natural lip colour, a touch deeper than the skin (no painted 'lipstick' read)
            mix(sep.outputs['Red'], sk['lips'].get('strength', 0.35), lin(sk['lips'].get('color', (0.62, 0.32, 0.32))), 'MIX')
        if sk.get('scrapes'):
            nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 160.0; nz.inputs['Detail'].default_value = 5
            nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
            mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.4; mr.inputs['From Max'].default_value = 0.62
            nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
            f = nt.nodes.new('ShaderNodeMath'); f.operation = 'MULTIPLY'
            nt.links.new(sep.outputs['Green'], f.inputs[0]); nt.links.new(mr.outputs[0], f.inputs[1])
            mix(f.outputs[0], 0.8, lin((0.62, 0.36, 0.30)), 'MULTIPLY')
        if sk.get('stocking_feet'):   # r13: the stockinged foot (masks4 B), the stocking's own colour over the skin
            mix(sep.outputs['Blue'], sk['stocking_feet'].get('strength', 1.0), lin(sk['stocking_feet'].get('color', (0.46, 0.42, 0.38))), 'MIX')
        if sk.get('wrist_even'):   # r13: the hand island of MakeHuman's texture to the forearm's tone at the wrist seam
            wf = nt.nodes.new('ShaderNodeVertexColor'); wf.layer_name = 'wristfix'
            mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'
            nt.links.new(cur, mul.inputs[0]); nt.links.new(wf.outputs['Color'], mul.inputs[1])
            cur = mul.outputs[0]
        nt.links.new(cur, p.inputs['Base Color'])


def face_paint(ctx, spec):
    """r14 (verify-r9 #5/#15: "the eyes are red-rimmed", "the faces read as a teenage boy, not a 1943 woman"): MakeHuman's
    skin texture paints the eye openings a wet dark red that showed as a red rim round each eye once the lids were
    collapsed onto the eyeball. Per-vertex paint, colour attribute 'masks5':
      R = the lash line along the upper lid (dark, a little heavier towards the outer corner: 1940s mascara and a
          pencilled lid line, the lashes themselves are too fine for the atlas),
      G = the lid skin within `lid_r` of the eyeball (the red evened out to the lid's own skin tone),
      B = rouge on the apples of the cheeks (soft, high),
    spec skin.face_paint: {lash: [r,g,b], lash_w (m), lid_r (m), lid_color, rouge: [r,g,b], rouge_r (m)}."""
    fp = (spec.get('skin') or {}).get('face_paint')
    if not fp:
        return
    m = ctx.m
    me = ctx.human.data
    eyes = [Vector(m['eye_l']), Vector(m['eye_r'])]
    r_e = max(0.009, min(0.014, (eyes[0].y - m['eye_front_y'])))
    lash_w = fp.get('lash_w', 0.0035); lid_r = fp.get('lid_r', 0.008)
    rouge_r = fp.get('rouge_r', 0.026)
    attr = me.color_attributes.get('masks5') or me.color_attributes.new('masks5', 'FLOAT_COLOR', 'POINT')
    n_lash = n_lid = 0
    for v in me.vertices:
        d_ = ctx.dom[v.index]
        lash = lid = rouge = 0.0
        if d_ in ('head', 'neck_01'):
            for c in eyes:
                rel = v.co - c
                if rel.y > -0.25 * r_e:
                    continue
                dm = rel.length - r_e
                if dm > lid_r + 0.004:
                    continue
                out = max(0.0, min(1.0, (rel.x * (1 if c.x > 0 else -1)) / r_e))
                up = max(0.0, min(1.0, (rel.z + 0.0012) / 0.0035))
                lash = max(lash, max(0.0, min(1.0, 1.0 - dm / lash_w)) * up * (0.8 + 0.35 * out))
                lid = max(lid, max(0.0, min(1.0, 1.0 - dm / lid_r)))
                # the apple of the cheek: below and a little outside the eye, in front
                ap = c + Vector(((1 if c.x > 0 else -1) * 0.012, -0.012, -0.036))
                rouge = max(rouge, max(0.0, 1.0 - (v.co - ap).length / rouge_r) ** 1.5)
        n_lash += lash > 0.3; n_lid += lid > 0.3
        attr.data[v.index].color = (min(1.0, lash), lid, rouge, 1.0)
    log(f'face paint: lash line on {n_lash} verts, lids evened on {n_lid}, rouge')


def tweak_skin_5(human, spec):
    fp = (spec.get('skin') or {}).get('face_paint')
    if not fp:
        return
    for mat in human.data.materials:
        if not mat or mat.get('kind') != 'skin':
            continue
        nt = mat.node_tree
        p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        lk = p.inputs['Base Color'].links
        if not lk:
            continue
        cur = lk[0].from_socket
        at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'masks5'
        sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(at.outputs['Color'], sep.inputs['Color'])

        def mix(fac, strength, col, blend):
            nonlocal cur
            ml = nt.nodes.new('ShaderNodeMath'); ml.operation = 'MULTIPLY'; ml.inputs[1].default_value = strength
            nt.links.new(fac, ml.inputs[0])
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = blend
            nt.links.new(ml.outputs[0], mx.inputs['Factor']); nt.links.new(cur, mx.inputs['A']); mx.inputs['B'].default_value = (*col, 1)
            cur = mx.outputs['Result']
        mix(sep.outputs['Green'], fp.get('lid_strength', 0.75), lin(fp.get('lid_color', (0.80, 0.63, 0.55))), 'MIX')
        mix(sep.outputs['Red'], fp.get('lash_strength', 0.9), lin(fp.get('lash', (0.10, 0.07, 0.06))), 'MIX')
        if fp.get('rouge'):
            mix(sep.outputs['Blue'], fp.get('rouge_strength', 0.35), lin(fp['rouge']), 'MULTIPLY')
        nt.links.new(cur, p.inputs['Base Color'])
