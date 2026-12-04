# materials.py - bake-source materials (object-space box mapped CC0 fabrics, leather, metal, camo). Baked into the atlas later.
import bpy, os
from common import *

BM = os.path.join(SCRATCH, 'realism', 'blender-modeling', 'tex')
FABRIC = {  # name: (folder, LINEAR mean luminance of diff (shader sees linear texels; was sRGB = 2.2x too dark), texture repeat size in metres)
    'wool': ('Fabric030', 0.104, 0.10),
    'canvas': ('Fabric045', 0.557, 0.16),
    'rubber': ('Rubber004', 0.021, 0.25),
}
_imgs = {}


def img(path, noncolor=False):
    if path not in _imgs:
        im = bpy.data.images.load(path, check_existing=True)
        if noncolor:
            im.colorspace_settings.name = 'Non-Color'
        _imgs[path] = im
    return _imgs[path]


def _node(nt, t, loc, **kw):
    n = nt.nodes.new(t); n.location = loc
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def _coords(nt, scale):
    tc = _node(nt, 'ShaderNodeTexCoord', (-1200, 0))
    mp = _node(nt, 'ShaderNodeMapping', (-1000, 0))
    mp.inputs['Scale'].default_value = (1 / scale,) * 3
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']


def fabric(name, color, kind='wool', rough=0.85, contrast=0.8, dirt=0.15, sheen=0.3, camo=None):
    """color: linear RGB of the finished cloth. camo: list of 3-4 colours -> brushstroke pattern (noise, box mapped)."""
    folder, mean, rep = FABRIC[kind]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    vec = _coords(nt, rep)
    tex = _node(nt, 'ShaderNodeTexImage', (-800, 200), projection='BOX', projection_blend=0.3)
    tex.image = img(os.path.join(BM, folder, 'diff.jpg'))
    nt.links.new(vec, tex.inputs['Vector'])
    bw = _node(nt, 'ShaderNodeRGBToBW', (-600, 200))
    nt.links.new(tex.outputs['Color'], bw.inputs['Color'])
    # rel = 1 + contrast*(bw/mean - 1)
    div = _node(nt, 'ShaderNodeMath', (-450, 200), operation='MULTIPLY_ADD')
    div.inputs[1].default_value = contrast / mean; div.inputs[2].default_value = 1 - contrast
    nt.links.new(bw.outputs['Val'], div.inputs[0])
    base = _node(nt, 'ShaderNodeRGB', (-600, 400)); base.outputs[0].default_value = (*color, 1)
    col_out = base.outputs[0]
    if camo:
        # brushstroke camo: two stretched noise fields thresholded into colour patches
        tc = _node(nt, 'ShaderNodeTexCoord', (-1200, 600))
        mp2 = _node(nt, 'ShaderNodeMapping', (-1000, 600)); mp2.inputs['Scale'].default_value = (9, 9, 4)
        nt.links.new(tc.outputs['Object'], mp2.inputs['Vector'])
        prev = base.outputs[0]
        for k, c in enumerate(camo):
            nz = _node(nt, 'ShaderNodeTexNoise', (-800, 600 + 200 * k)); nz.inputs['Scale'].default_value = 1.3 + 0.4 * k
            nz.inputs['Detail'].default_value = 3; nz.inputs['Roughness'].default_value = 0.55
            nz.noise_dimensions = '4D'; nz.inputs['W'].default_value = k * 7.3
            nt.links.new(mp2.outputs['Vector'], nz.inputs['Vector'])
            ramp = _node(nt, 'ShaderNodeValToRGB', (-600, 600 + 200 * k))
            ramp.color_ramp.interpolation = 'CONSTANT'
            ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.56
            ramp.color_ramp.elements[0].color = (0, 0, 0, 1); ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
            nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac'])
            mx = _node(nt, 'ShaderNodeMix', (-400, 600 + 200 * k), data_type='RGBA')
            mx.inputs['B'].default_value = (*c, 1)
            nt.links.new(ramp.outputs['Color'], mx.inputs['Factor'])
            nt.links.new(prev, mx.inputs['A'])
            prev = mx.outputs['Result']
        col_out = prev
    mul = _node(nt, 'ShaderNodeVectorMath', (-250, 300), operation='SCALE')
    nt.links.new(col_out, mul.inputs[0]); nt.links.new(div.outputs[0], mul.inputs['Scale'])
    out = mul.outputs[0]
    if dirt > 0:  # large-scale dirt/fade blotches + darker towards the ground
        tc = _node(nt, 'ShaderNodeTexCoord', (-1200, -500))
        nz = _node(nt, 'ShaderNodeTexNoise', (-800, -500)); nz.inputs['Scale'].default_value = 4.0; nz.inputs['Detail'].default_value = 4
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        sep = _node(nt, 'ShaderNodeSeparateXYZ', (-800, -700)); nt.links.new(tc.outputs['Object'], sep.inputs[0])
        # f = 1 - dirt*(noise-0.5)*0.6 - dirt*max(0, 0.6 - z)*0.7
        a = _node(nt, 'ShaderNodeMath', (-600, -500), operation='MULTIPLY_ADD'); a.inputs[1].default_value = -0.6 * dirt; a.inputs[2].default_value = 1 + 0.3 * dirt
        nt.links.new(nz.outputs['Fac'], a.inputs[0])
        g = _node(nt, 'ShaderNodeMapRange', (-600, -700)); g.inputs['From Min'].default_value = 0.0; g.inputs['From Max'].default_value = 0.6
        g.inputs['To Min'].default_value = 1 - 0.45 * dirt; g.inputs['To Max'].default_value = 1.0
        nt.links.new(sep.outputs['Z'], g.inputs['Value'])
        f = _node(nt, 'ShaderNodeMath', (-400, -600), operation='MULTIPLY')
        nt.links.new(a.outputs[0], f.inputs[0]); nt.links.new(g.outputs[0], f.inputs[1])
        mul2 = _node(nt, 'ShaderNodeVectorMath', (-150, 100), operation='SCALE')
        nt.links.new(out, mul2.inputs[0]); nt.links.new(f.outputs[0], mul2.inputs['Scale'])
        out = mul2.outputs[0]
    nt.links.new(out, p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    # normal map
    nrm_path = os.path.join(BM, folder, 'nor.jpg')
    if os.path.exists(nrm_path):
        nx = _node(nt, 'ShaderNodeTexImage', (-800, -200), projection='BOX', projection_blend=0.3)
        nx.image = img(nrm_path, True)
        nt.links.new(vec, nx.inputs['Vector'])
        nm = _node(nt, 'ShaderNodeNormalMap', (-400, -200)); nm.inputs['Strength'].default_value = 0.6
        nt.links.new(nx.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    m['kind'] = 'cloth'
    m['sheen'] = sheen
    return m


def solid(name, color, rough=0.5, metal=0.0, bump=0.0, kind='hard', noise_scale=60.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if bump > 0:
        tc = _node(nt, 'ShaderNodeTexCoord', (-900, -200))
        nz = _node(nt, 'ShaderNodeTexNoise', (-700, -200)); nz.inputs['Scale'].default_value = noise_scale; nz.inputs['Detail'].default_value = 6
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        bp = _node(nt, 'ShaderNodeBump', (-400, -200)); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.002
        nt.links.new(nz.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
        # subtle colour variation
        mx = _node(nt, 'ShaderNodeMix', (-300, 200), data_type='RGBA', blend_type='MULTIPLY')
        mx.inputs['Factor'].default_value = 0.35
        mx.inputs['A'].default_value = (*color, 1)
        nt.links.new(nz.outputs['Color'], mx.inputs['B'])
        nt.links.new(mx.outputs['Result'], p.inputs['Base Color'])
    m['kind'] = kind
    return m


def leather(name, color, rough=0.45):
    return solid(name, color, rough=rough, bump=0.25, kind='leather', noise_scale=180.0)


def metal(name, color, rough=0.45, metal=0.8):
    return solid(name, color, rough=rough, metal=metal, bump=0.08, kind='metal', noise_scale=90.0)


def paint(name, color, rough=0.7):
    """painted steel (helmets): matte paint with slight grain"""
    return solid(name, color, rough=rough, metal=0.0, bump=0.12, kind='paint', noise_scale=120.0)


def tweed_fabric(name, color, flecks, pitch=0.007, rib=0.0024, fleck_scale=230.0, fleck_size=0.2, amp=0.13, rough=0.95):
    """r12 (verify-r7 #3: "the cap is plain cream, no tweed texture"): a light Donegal-style tweed - the wool base with a
    herringbone twill (fine diagonal ribs whose slant turns every `pitch` m) and coloured neps (flecks, one of `flecks`
    per Voronoi cell, `fleck_size` of the cell wide) - in object space, so the bake carries it into the atlas."""
    m = fabric(name, color, kind='wool', rough=rough, contrast=0.9, dirt=0.06)
    nt = m.node_tree
    base = next(n for n in nt.nodes if n.type == 'RGB')
    tos = [l.to_socket for l in nt.links if l.from_node == base]
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])

    def mth(op, a, b=None, v=None, v2=None):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        nt.links.new(a, n.inputs[0]) if not isinstance(a, (int, float)) else None
        if isinstance(a, (int, float)):
            n.inputs[0].default_value = a
        if b is not None:
            nt.links.new(b, n.inputs[1])
        elif v is not None:
            n.inputs[1].default_value = v
        if v2 is not None:
            n.inputs[2].default_value = v2
        return n.outputs[0]
    X, Y, Z = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
    zig = mth('ABSOLUTE', mth('SUBTRACT', mth('FRACT', mth('DIVIDE', mth('ADD', X, mth('MULTIPLY', Y, v=0.37)), v=pitch)), v=0.5))
    ph = mth('ADD', mth('DIVIDE', mth('ADD', Z, mth('MULTIPLY', Y, v=0.6)), v=rib), mth('MULTIPLY', zig, v=2.0 * pitch / rib * 0.5))
    ribv = mth('MULTIPLY_ADD', mth('SINE', mth('MULTIPLY', ph, v=6.2832)), v=amp, v2=1.0)
    # the twill shade times the base colour (scalar x colour)
    sc = nt.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'
    nt.links.new(base.outputs[0], sc.inputs[0]); nt.links.new(ribv, sc.inputs['Scale'])
    cur = sc.outputs[0]
    vor = nt.nodes.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = fleck_scale
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
    dot = mth('LESS_THAN', vor.outputs['Distance'], v=fleck_size)
    sepc = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vor.outputs['Color'], sepc.inputs['Color'])
    keep = mth('GREATER_THAN', sepc.outputs['Green'], v=0.45)          # about half the cells carry a nep
    fac = mth('MULTIPLY', dot, keep)
    n_ = len(flecks)
    for i, fc in enumerate(flecks):
        lo, hi = i / n_, (i + 1) / n_
        sel = mth('MULTIPLY', mth('GREATER_THAN', sepc.outputs['Red'], v=lo - 1e-4), mth('LESS_THAN', sepc.outputs['Red'], v=hi))
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
        nt.links.new(mth('MULTIPLY', fac, sel), mx.inputs['Factor']); nt.links.new(cur, mx.inputs['A'])
        mx.inputs['B'].default_value = (*fc, 1)
        cur = mx.outputs['Result']
    for s_ in tos:
        nt.links.new(cur, s_)
    m['tweed'] = True
    return m


def serge_fabric(name, color, rough=0.8, rib=0.0026, amp=0.0, nrm=0.12, contrast=0.3, bump=0.0, dirt=0.04):
    """r18 (verify-r12 #6: the aux Lark's grey wool, jacket and skirt, "reads as crumpled foil / hammered plaster" - the
    wool image's normal map at 0.6 and its blotchy colour at contrast 0.8 over a 10 cm box projection): uniform serge, a
    smooth worsted 2/2 twill - the wool image only as a faint grain (normal `nrm`, colour `contrast`), fine diagonal
    twill ribs `rib` m apart in object space (a shade of +-`amp` and a shallow bump), a little sheen (rough 0.8)."""
    m = fabric(name, color, kind='wool', rough=rough, contrast=contrast, dirt=dirt)
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    nmap = next((n for n in nt.nodes if n.type == 'NORMAL_MAP'), None)
    if nmap is not None:
        nmap.inputs['Strength'].default_value = nrm
    m['serge'] = True
    if amp <= 0 and bump <= 0:
        # r18b: twill ribs 2.6 mm apart are finer than the atlas texel (~2.5 mm on the jacket) and baked into a wavy
        # moire ("wood grain"); at the game's distance serge is a smooth even cloth - only the faint wool grain stays
        return m
    base = next(n for n in nt.nodes if n.type == 'RGB')
    tos = [l.to_socket for l in nt.links if l.from_node == base]
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    def mth(op, a, b=None, v=None, v2=None):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        nt.links.new(a, n.inputs[0])
        if b is not None:
            nt.links.new(b, n.inputs[1])
        elif v is not None:
            n.inputs[1].default_value = v
        if v2 is not None:
            n.inputs[2].default_value = v2
        return n.outputs[0]
    X, Y, Z = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
    # the twill line: x + z (+ y on the sides) - diagonal on every face of the garment
    ph = mth('DIVIDE', mth('ADD', mth('ADD', X, Z), mth('MULTIPLY', Y, v=0.8)), v=rib)
    wave = mth('SINE', mth('MULTIPLY', ph, v=6.2832))
    shade = mth('MULTIPLY_ADD', wave, v=amp, v2=1.0)
    sc = nt.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'
    nt.links.new(base.outputs[0], sc.inputs[0]); nt.links.new(shade, sc.inputs['Scale'])
    for s_ in tos:
        nt.links.new(sc.outputs[0], s_)
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = bump
    bp.inputs['Distance'].default_value = 0.0002
    nt.links.new(wave, bp.inputs['Height'])
    if nmap is not None:
        nt.links.new(nmap.outputs['Normal'], bp.inputs['Normal'])
    nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
    m['serge'] = True
    return m


def check_fabric(name, color, cols, pitch=0.014, kind='wool', rough=0.95, triplanar=False):
    """wool check (tattersall/plaid): base colour + two crossing stripe sets (cols[0] dark, cols[1] light over-check).
    triplanar (r8, verify-r3 "Lark's kerchief check is blurred"): the stripes ran on object X and Z only, so over the top
    of her head (Z nearly constant) the cross stripes smeared into broad blurs; with triplanar each face uses the two axes
    across its own normal (X/Z on the front and back, Y/Z on the sides, X/Y on top), blended by the normal."""
    m = fabric(name, color, kind=kind, rough=rough, dirt=0.05)
    nt = m.node_tree
    base = next(n for n in nt.nodes if n.type == 'RGB')
    links = [l.to_socket for l in nt.links if l.from_node == base]
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    W = None
    if triplanar:   # per-axis weights |n|^4 / sum (object-space normal)
        sn = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Normal'], sn.inputs['Vector'])
        pw = {}
        for ax in ('X', 'Y', 'Z'):
            ab = nt.nodes.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; nt.links.new(sn.outputs[ax], ab.inputs[0])
            pp = nt.nodes.new('ShaderNodeMath'); pp.operation = 'POWER'; pp.inputs[1].default_value = 4.0
            nt.links.new(ab.outputs[0], pp.inputs[0]); pw[ax] = pp
        s1 = nt.nodes.new('ShaderNodeMath'); s1.operation = 'ADD'; nt.links.new(pw['X'].outputs[0], s1.inputs[0]); nt.links.new(pw['Y'].outputs[0], s1.inputs[1])
        s2 = nt.nodes.new('ShaderNodeMath'); s2.operation = 'ADD'; nt.links.new(s1.outputs[0], s2.inputs[0]); nt.links.new(pw['Z'].outputs[0], s2.inputs[1])
        W = {}
        for ax in ('X', 'Y', 'Z'):
            dv = nt.nodes.new('ShaderNodeMath'); dv.operation = 'DIVIDE'; nt.links.new(pw[ax].outputs[0], dv.inputs[0]); nt.links.new(s2.outputs[0], dv.inputs[1])
            W[ax] = dv
    prev = base.outputs[0]
    for k, (col, per, width) in enumerate(((cols[0], pitch, 0.35), (cols[1], pitch * 2.0, 0.12))):
        st = {}
        for axis in (('X', 'Y', 'Z') if triplanar else ('X', 'Z')):
            mt = nt.nodes.new('ShaderNodeMath'); mt.operation = 'PINGPONG'; mt.inputs[1].default_value = per / 2
            nt.links.new(sep.outputs[axis], mt.inputs[0])
            if k == 1:   # offset the over-check
                ad = nt.nodes.new('ShaderNodeMath'); ad.operation = 'ADD'; ad.inputs[1].default_value = per * 0.25
                nt.links.new(sep.outputs[axis], ad.inputs[0]); nt.links.new(ad.outputs[0], mt.inputs[0])
            lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = per / 2 * width
            nt.links.new(mt.outputs[0], lt.inputs[0]); st[axis] = lt
        if triplanar:   # sum over the projections of (the two stripe sets across the projection axis) x weight
            acc = None
            for ax, (a1, a2) in (('X', ('Y', 'Z')), ('Y', ('X', 'Z')), ('Z', ('X', 'Y'))):
                pa = nt.nodes.new('ShaderNodeMath'); pa.operation = 'ADD'
                nt.links.new(st[a1].outputs[0], pa.inputs[0]); nt.links.new(st[a2].outputs[0], pa.inputs[1])
                pm = nt.nodes.new('ShaderNodeMath'); pm.operation = 'MULTIPLY'
                nt.links.new(pa.outputs[0], pm.inputs[0]); nt.links.new(W[ax].outputs[0], pm.inputs[1])
                if acc is None:
                    acc = pm
                else:
                    sa = nt.nodes.new('ShaderNodeMath'); sa.operation = 'ADD'
                    nt.links.new(acc.outputs[0], sa.inputs[0]); nt.links.new(pm.outputs[0], sa.inputs[1]); acc = sa
            mx = acc
        else:
            stripes = [st['X'], st['Z']]
            mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'ADD'
            nt.links.new(stripes[0].outputs[0], mx.inputs[0]); nt.links.new(stripes[1].outputs[0], mx.inputs[1])
        fac = nt.nodes.new('ShaderNodeMath'); fac.operation = 'MULTIPLY'; fac.inputs[1].default_value = 0.5 if k == 0 else 0.6
        fac.use_clamp = True
        nt.links.new(mx.outputs[0], fac.inputs[0])
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        nt.links.new(fac.outputs[0], mix.inputs['Factor']); nt.links.new(prev, mix.inputs['A']); mix.inputs['B'].default_value = (*col, 1)
        prev = mix.outputs['Result']
    for s in links:
        nt.links.new(prev, s)
    return m
