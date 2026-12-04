# guest_outfits.py - guests build group outfits (bible §6): RAF drill (McRae), linen civilian (Informer),
# long overcoat (Gilbert), French civilian prisoners (work jacket / farm / clerk / old man), British officer SD (Colonel),
# tram driver; LIGHTS OUT: Tonino (civ_boy_naples), Grethe (civ_coat_cph) and her signals-auxiliary uniform (nh_aux).
# Wraps outfits.build_outfit; unknown names fall through to the original presets.
import math
import bpy
from mathutils import Vector
import outfits as OF
import uniform as U
import materials as MT
from uniform import lin

_orig = OF.build_outfit


def _c(o, k, d):
    return lin(o.get(k, d))


def _jacket(ctx, L, o, key, default, hem='hip', kind='wool', contrast=1.0, v=(0.018, 0.36, 0.0), ease=0.013, dirt=0.2, target=2000, collar='none', flare=0.004):
    L.append(U.top(ctx, 'outfit_tunic', MT.fabric(key, _c(o, key, default), kind=kind, contrast=contrast, dirt=dirt), hem=hem, sleeves=o.get('sleeves', 'long'),
                   collar=collar, open_v=True, v_w=v[0], v_slope=v[1], v_z=v[2], ease=ease, target=target, flare=flare))


def _shirt(ctx, L, o, outer_v, default=(0.78, 0.76, 0.68), collar='none', dirt=0.25, kind='canvas'):
    L.append(U.top(ctx, 'outfit_shirt', MT.fabric('shirt', _c(o, 'shirt', default), kind=kind, dirt=dirt), hem='waist', sleeves='none', collar=collar,
                   ease=0.003, inset_v=0.012, outer_v=outer_v, target=700 if collar != 'none' else 400, collar_dz=-0.02))


def _trousers(ctx, L, o, default, bottom='shoe', kind='wool', ease=0.018, dirt=0.3, target=1100, low_z=None, flare=0.006):
    L.append(U.legs(ctx, 'outfit_trousers', MT.fabric('trousers', _c(o, 'trousers', default), kind=kind, dirt=dirt), bottom=bottom, ease=ease, target=target,
                    low_z=low_z, flare=flare))


# r10 (verify-r5 #7/#22, toes through the leather): every guest shoe is built on a last (uniform.shoe_last)
SHOE_LAST = {'iters': 3, 'toe_room': 0.009, 'toe_lift': 0.003, 'welt': 0.0025, 'sole_h': 0.012}


def sole_material(m, ctx, sole_col, sole_h=0.011, heel_h=0.024, heel_back=0.06, laces=None):
    """r10: a shoe's leather with its sole and heel in a darker, rougher leather: everything under `sole_h` above the
    ground, and under `heel_h` over the back `heel_back` metres of the foot (the stacked heel block), by object height
    (the shells sit at the world origin)"""
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    lk = next((l for l in nt.links if l.to_socket == p.inputs['Base Color']), None)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    s1 = nt.nodes.new('ShaderNodeMath'); s1.operation = 'LESS_THAN'; s1.inputs[1].default_value = sole_h
    nt.links.new(sep.outputs['Z'], s1.inputs[0])
    back_y = max(ctx.bone['foot_l'][0].y, ctx.bone['foot_r'][0].y) + 0.045 - heel_back   # the heel's front edge (front = -y)
    h1 = nt.nodes.new('ShaderNodeMath'); h1.operation = 'LESS_THAN'; h1.inputs[1].default_value = heel_h
    nt.links.new(sep.outputs['Z'], h1.inputs[0])
    h2 = nt.nodes.new('ShaderNodeMath'); h2.operation = 'GREATER_THAN'; h2.inputs[1].default_value = back_y
    nt.links.new(sep.outputs['Y'], h2.inputs[0])
    h3 = nt.nodes.new('ShaderNodeMath'); h3.operation = 'MULTIPLY'
    nt.links.new(h1.outputs[0], h3.inputs[0]); nt.links.new(h2.outputs[0], h3.inputs[1])
    mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'
    nt.links.new(s1.outputs[0], mx.inputs[0]); nt.links.new(h3.outputs[0], mx.inputs[1])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    nt.links.new(mx.outputs[0], mix.inputs['Factor'])
    if lk is not None:
        nt.links.new(lk.from_socket, mix.inputs['A'])
    else:
        mix.inputs['A'].default_value = p.inputs['Base Color'].default_value
    mix.inputs['B'].default_value = (*sole_col, 1)
    out = mix.outputs['Result']
    if laces is not None:
        # laced up the instep: rungs every `pitch` metres across a strip `half` either side of each foot's centre line,
        # between the toe cap and the throat, on the upper only (painted into the bake: a few pixels at the game camera,
        # and a lace bow in geometry would cost more than the whole shoe)
        lace_col, half, pitch = laces[:3]
        lu0, lu1 = (laces[3], laces[4]) if len(laces) > 4 else (0.012, 0.062)   # r12: the laced strip, ahead of the ankle
        lk_z = laces[5] if len(laces) > 5 else 0.0                                # r12: rungs along y - k z (a boot's shaft)
        def mth(op, a, b=None, v=None):
            n = nt.nodes.new('ShaderNodeMath'); n.operation = op
            nt.links.new(a, n.inputs[0])
            if b is not None:
                nt.links.new(b, n.inputs[1])
            elif v is not None:
                n.inputs[1].default_value = v
            return n.outputs[0]
        cx = abs(ctx.bone['foot_l'][0].x + ctx.bone['ball_l'][0].x) / 2
        ay = (ctx.bone['foot_l'][0].y + ctx.bone['foot_r'][0].y) / 2
        ax = mth('ABSOLUTE', mth('SUBTRACT', mth('ABSOLUTE', sep.outputs['X']), v=cx))
        strip = mth('LESS_THAN', ax, v=half)
        yf = mth('GREATER_THAN', sep.outputs['Y'], v=ay - lu1)         # behind the toe cap (front = -y)
        yb = mth('LESS_THAN', sep.outputs['Y'], v=ay - lu0)            # ahead of the throat
        zl = mth('GREATER_THAN', sep.outputs['Z'], v=0.034)
        ycoord = mth('SUBTRACT', sep.outputs['Y'], mth('MULTIPLY', sep.outputs['Z'], v=lk_z)) if lk_z else sep.outputs['Y']
        rung = mth('LESS_THAN', mth('FRACT', mth('DIVIDE', ycoord, v=pitch)), v=0.30)
        mid = mth('LESS_THAN', ax, v=0.0016)                           # the gap between the facings over the tongue
        lm = mth('MAXIMUM', rung, mid)
        if len(laces) > 7 and laces[7]:
            # r19: the gap between the facings a dark shadow line (the tongue below), the laces crossing over it
            gap_m = mth('MULTIPLY', mth('MULTIPLY', mth('MULTIPLY', strip, yf), mth('MULTIPLY', yb, zl)), mth('LESS_THAN', ax, v=0.0013))
            mxg = nt.nodes.new('ShaderNodeMix'); mxg.data_type = 'RGBA'
            nt.links.new(gap_m, mxg.inputs['Factor']); nt.links.new(out, mxg.inputs['A'])
            mxg.inputs['B'].default_value = (*laces[7], 1)
            out = mxg.outputs['Result']
            lm = rung
            if len(laces) > 8 and laces[8]:   # r19: geometry laces over it - no painted rungs or eyelets
                lm = mth('MULTIPLY', rung, v=0.0)
        lm = mth('MULTIPLY', mth('MULTIPLY', mth('MULTIPLY', strip, yf), mth('MULTIPLY', yb, zl)), lm)
        mx2 = nt.nodes.new('ShaderNodeMix'); mx2.data_type = 'RGBA'
        nt.links.new(lm, mx2.inputs['Factor']); nt.links.new(out, mx2.inputs['A'])
        mx2.inputs['B'].default_value = (*lace_col, 1)
        out = mx2.outputs['Result']
        if len(laces) > 6 and laces[6] and not (len(laces) > 8 and laces[8]):
            # r19 (verify-r13 #4: the aux's laced service shoes): metal eyelets at the ends of the rungs and the facings'
            # edge stitched a shade darker either side of the lacing - so the instep reads as a laced shoe, not a slipper
            ey_col, st_col = laces[6], laces[7] if len(laces) > 7 else None
            eye = mth('LESS_THAN', mth('ABSOLUTE', mth('SUBTRACT', ax, v=half)), v=0.0011)
            eye = mth('MULTIPLY', eye, mth('LESS_THAN', mth('FRACT', mth('DIVIDE', ycoord, v=pitch)), v=0.30))
            eye = mth('MULTIPLY', eye, mth('MULTIPLY', mth('MULTIPLY', yf, yb), zl))
            mx3 = nt.nodes.new('ShaderNodeMix'); mx3.data_type = 'RGBA'
            nt.links.new(eye, mx3.inputs['Factor']); nt.links.new(out, mx3.inputs['A'])
            mx3.inputs['B'].default_value = (*ey_col, 1)
            out = mx3.outputs['Result']
            if st_col:
                edge = mth('LESS_THAN', mth('ABSOLUTE', mth('SUBTRACT', ax, v=half + 0.0034)), v=0.0007)
                yf2 = mth('GREATER_THAN', sep.outputs['Y'], v=ay - lu1 - 0.004)
                edge = mth('MULTIPLY', edge, mth('MULTIPLY', mth('MULTIPLY', yf2, yb), zl))
                mx4 = nt.nodes.new('ShaderNodeMix'); mx4.data_type = 'RGBA'
                nt.links.new(edge, mx4.inputs['Factor']); nt.links.new(out, mx4.inputs['A'])
                mx4.inputs['B'].default_value = (*st_col, 1)
                out = mx4.outputs['Result']
    nt.links.new(out, p.inputs['Base Color'])
    return m


def _shoes(ctx, L, o, default=(0.20, 0.12, 0.07), style='shoe', rough=0.5, sole=None, extra=0.0):
    col = _c(o, 'boots', default)
    if sole is None and o.get('sole_color'):   # r21: the aux's stacked heel and welt a dark brown leather, not the upper's black
        sole = tuple(o['sole_color'])
    m = MT.leather('shoes', col, rough=o.get('shoe_rough', rough))
    last = o.get('shoe_last')
    if isinstance(last, dict) and last.get('model') == 2:
        # r12 (verify-r7 #4): a real shoe - an open upper on the last, a welted sole and a stacked heel in geometry
        # (footwear.shoe_pair2); the sole is its own darker leather, the laces are painted up the closed instep in front
        # of the opening (up the shaft's front too on a boot: the rungs follow y - z there)
        import footwear
        sm = MT.leather('soles', tuple(sole or tuple(c * 0.42 for c in col)), rough=min(0.95, rough + 0.3))
        st = last.get('style') or {'shoe': 'oxford', 'ankle': 'boot'}.get(style, style)   # r13: 'pump' (the aux)
        sh = footwear.shoe_pair2(ctx, 'outfit_boots', m, sm, style=st, opts=dict(last, extra=extra))
        lc = o.get('laces')
        uo = min(sh.get('u_open_l', 0.045), sh.get('u_open_r', 0.045))
        lr = (0.012, uo + 0.05, 1.0) if st == 'boot' else (uo + 0.002, uo + o.get('lace_len', 0.05), 0.0)
        if o.get('eyelets'):   # r19: painted eyelets (+ stitched facing edges) for the aux's laced shoes
            lr = lr + (lin(o['eyelets']), lin(o['facing_stitch']) if o.get('facing_stitch') else None)
        # r17: flat laces in geometry, none painted - r19: unless `lace_paint` 'gap' (the aux: her laces are geometry, the
        # dark gap between the facings over the tongue and the facings' stitching are painted under them, no rungs)
        _pg = o.get('lace_paint') == 'gap'
        sole_material(m, ctx, tuple(c * 0.45 for c in col), sole_h=-1.0, heel_h=-1.0,
                      laces=(lin(lc), o.get('lace_half', 0.0085), o.get('lace_pitch', 0.0095)) + lr + ((True,) if _pg else ())
                      if lc and (o.get('lace_style') != 'flat' or _pg) else None)
        sh['layer_rank'] = 0.5
        sh['no_cull'] = True
        L.append(sh)
        return
    if o.get('shoe_last', True):
        lc = o.get('laces')
        sole_material(m, ctx, sole or tuple(c * 0.45 for c in col),
                      laces=(lin(lc), o.get('lace_half', 0.011), o.get('lace_pitch', 0.0105)) if lc else None)
    if o.get('shoe_last', True):
        # r10 (verify-r5 #7/#22): lofted over a last (footwear.py), not a shell over the toes
        import footwear
        sh = footwear.shoe_pair(ctx, 'outfit_boots', m, style=style, opts=dict(o.get('shoe_last') or {}, extra=extra))
    else:
        sh = U.boots(ctx, 'outfit_boots', m, style=style, target=o.get('shoes_tris', 720), extra=extra)
    sh['layer_rank'] = 0.5     # r10: the slacks lie over the shoes, the stockings run inside them (their own ranks)
    sh['no_cull'] = True
    L.append(sh)


def _vz(ctx, depth):
    """v_z for a V-neck `depth` metres deep below the neck base (uniform.top measures it from the spine_03 head)"""
    return (ctx.m['neck_base_z'] - depth) - ctx.bone['spine_03'][0].z


def build_outfit(ctx, name, opts):
    o = opts or {}
    L = []
    if name == 'raf_drill':      # McRae: khaki drill shirt (open neck, sleeves rolled), shorts or slacks, desert boots
        L.append(U.top(ctx, 'outfit_tunic', MT.fabric('drill', _c(o, 'tunic', (0.66, 0.57, 0.40)), kind='canvas', dirt=0.35, contrast=0.8),
                       hem='hip', sleeves='rolled' if o.get('rolled', True) else 'long', collar='none', open_v=True, v_w=0.010, v_slope=0.30, v_z=0.07, ease=0.012, target=1500))
        if o.get('shorts'):
            _trousers(ctx, L, o, (0.62, 0.54, 0.38), bottom='shorts', kind='canvas', ease=0.02, target=700)
            L.append(U.gaiters(ctx, 'outfit_gaiters', MT.fabric('hose', _c(o, 'hose', (0.60, 0.53, 0.38)), kind='wool')))   # hose tops
        else:
            _trousers(ctx, L, o, (0.62, 0.54, 0.38), bottom='ankle', kind='canvas')
        _shoes(ctx, L, o, (0.46, 0.34, 0.22), style='ankle', rough=0.85)   # suede desert boots
    elif name == 'civ_linen':    # Informer: crumpled light linen jacket, collarless shirt, loose trousers, worn shoes
        JV = (0.009, 0.30, 0.0)
        _shirt(ctx, L, o, JV, default=(0.84, 0.82, 0.74), collar='none')
        _jacket(ctx, L, o, 'tunic', (0.74, 0.69, 0.57), kind='canvas', contrast=0.9, v=JV, ease=0.016, dirt=0.35)
        _trousers(ctx, L, o, (0.40, 0.36, 0.30), ease=0.024)
        _shoes(ctx, L, o, (0.24, 0.15, 0.09))
    elif name == 'civ_overcoat':  # Gilbert: long dark wool overcoat to the knee, wide torn lapels, no tie
        CV = (0.008, 0.30, -0.01)
        _shirt(ctx, L, o, CV, default=(0.66, 0.64, 0.58), dirt=0.45)
        _jacket(ctx, L, o, 'tunic', (0.16, 0.16, 0.18), hem='knee', v=CV, ease=0.022, dirt=0.3, target=2400, flare=0.02)
        _trousers(ctx, L, o, (0.22, 0.21, 0.21))
        _shoes(ctx, L, o, (0.10, 0.08, 0.06))
    elif name in ('civ_work', 'civ_farm', 'civ_clerk', 'civ_jacket'):
        # French civilian prisoners (bible §6.3): browns, dark blues, greys, desaturated
        if name == 'civ_work':        # bleu de travail: blue cotton work jacket buttoned high, work trousers, boots
            JV = (0.012, 0.3, 0.07)
            _shirt(ctx, L, o, JV, default=(0.55, 0.52, 0.46))
            _jacket(ctx, L, o, 'tunic', (0.20, 0.26, 0.38), kind='canvas', contrast=0.9, v=JV, ease=0.016, dirt=0.4)
            _trousers(ctx, L, o, (0.19, 0.23, 0.32), kind='canvas', bottom='ankle')
            _shoes(ctx, L, o, (0.16, 0.11, 0.07), style='ankle')
        elif name == 'civ_farm':      # farmhand: collarless shirt, sleeves rolled, corduroy waistcoat, heavy boots
            WV = (0.012, 0.25, 0.05)
            L.append(U.top(ctx, 'outfit_shirt', MT.fabric('shirt', _c(o, 'shirt', (0.70, 0.66, 0.56)), kind='canvas', dirt=0.45), hem='hip', sleeves='rolled', collar='none', ease=0.008, target=1600))
            L.append(U.top(ctx, 'outfit_tunic', MT.fabric('waistcoat', _c(o, 'tunic', (0.33, 0.26, 0.19)), kind='wool', contrast=1.2, dirt=0.4), hem='waist', sleeves='none',
                           collar='none', open_v=True, v_w=WV[0], v_slope=WV[1], v_z=WV[2], ease=0.014, target=700))
            _trousers(ctx, L, o, (0.30, 0.25, 0.19), bottom='ankle', dirt=0.5)
            _shoes(ctx, L, o, (0.18, 0.12, 0.07), style='ankle', rough=0.8)
        else:                         # clerk / old man: town jacket over shirt (tie optional via kit)
            JV = (0.008, 0.30, 0.02)
            _shirt(ctx, L, o, JV, default=(0.74, 0.73, 0.68))
            _jacket(ctx, L, o, 'tunic', (0.30, 0.30, 0.31) if name == 'civ_clerk' else (0.30, 0.25, 0.19), v=JV, contrast=1.3, dirt=0.35)
            _trousers(ctx, L, o, (0.26, 0.25, 0.25))
            _shoes(ctx, L, o, (0.12, 0.09, 0.07))
    elif name == 'british_sd':   # British officer service dress: khaki SD jacket, shirt + tie, trousers, shoes (Colonel)
        JV = (0.008, 0.28, 0.03)
        _shirt(ctx, L, o, JV, default=(0.60, 0.53, 0.38), collar='stand', dirt=0.02)
        _jacket(ctx, L, o, 'tunic', (0.47, 0.40, 0.27), v=JV, contrast=0.8, dirt=0.05)
        _trousers(ctx, L, o, (0.45, 0.38, 0.26), dirt=0.05)
        _shoes(ctx, L, o, (0.14, 0.08, 0.05), rough=0.3)
    elif name == 'tram_uniform':  # M16 civilian tram driver: dark blue serge jacket buttoned to the neck, trousers
        JV = (0.008, 0.22, 0.09)
        _shirt(ctx, L, o, JV, default=(0.72, 0.72, 0.70))
        _jacket(ctx, L, o, 'tunic', (0.12, 0.14, 0.22), v=JV, contrast=0.9, dirt=0.15)
        _trousers(ctx, L, o, (0.12, 0.14, 0.22))
        _shoes(ctx, L, o, (0.06, 0.05, 0.05))
    elif name == 'civ_boy_naples':   # LIGHTS OUT, Tonino (Naples, Sept 1943): everything was someone else's
        JV = (0.010, 0.30, _vz(ctx, o.get('jumper_v_depth', 0.085)))
        L_ = U.levels(ctx)
        # 1 collarless cotton shirt: only its V shows inside the jumper's neckline
        _shirt(ctx, L, o, JV, default=(0.70, 0.66, 0.56), collar='none', dirt=0.4)
        # 2 knitted wool jumper, V-neck, outgrown: ends ABOVE the waistband (the cord belt shows), sleeves pushed up
        #   r17 (verify-r11 #5: "a stiff flat placket flap standing proud" beside the V after the r15 chest flatten): the
        #   upper front round the V graded part way out of the collapse (`jumper_dense`, falling off over 8 cm below the V
        #   and 6 cm to the sides) and a mirror-symmetric collapse - no long triangles fanned from one corner of the V
        #   r24b (this round's own sweep: crawl 0.2 chest y135, 2 dense A/B px - the sleeve folded flat on itself at the side
        #   of the left elbow): the collapse took the sleeve round the elbow down to 6 cm triangles that span the whole of
        #   MakeHuman's forearm-weight jump (0.25 -> 1.0 over the 2.5 cm round the joint); in the crawl's 133 deg bend one
        #   turned over its shared edge and lay flat on its neighbour. `jumper_elbow_dense` {w, r0, r1} grades the sleeve
        #   within r0 of each elbow joint out of the collapse (w) and falls off to r1, so the sleeve keeps the body's own
        #   density there and bends with the skin under it (the weights stay MakeHuman's: re-weighting the elbow instead
        #   - a forearm ramp 8 cm up the upper arm - folded the upper sleeve into a dark slit in the death pose and lifted
        #   the elbow patch's edge in the idle). The held zone keeps ~420 more triangles: `jumper_tris` must grow with it
        #   or the collapse takes them from the back (at +300 the upper back came out in long dark facets)
        vb = U.levels(ctx)['chest_z'] + JV[2]
        dmax = o.get('jumper_dense', 0.0)
        ed = o.get('jumper_elbow_dense')
        els = [ctx.bone['lowerarm_' + s][0].copy() for s in 'lr' if ('lowerarm_' + s) in ctx.bone] if ed else []
        def _dense(co, vb=vb, dmax=dmax, ed=ed, els=els):
            w = 0.0
            if dmax > 0 and co.y <= -0.02 and co.z >= vb - 0.10:
                fz = min(1.0, (co.z - (vb - 0.10)) / 0.08)
                fx = min(1.0, max(0.0, (0.15 - abs(co.x)) / 0.06))
                w = dmax * fz * fx
            for e in els:
                d = (co - e).length
                if d < ed['r1']:
                    w = max(w, ed['w'] * min(1.0, (ed['r1'] - d) / (ed['r1'] - ed['r0'])))
            return w
        # r18: the knit image's normal map at `jumper_nrm` (the fabric default 0.6 baked into the atlas as blotchy moire
        # lumps whenever the packer turned the jumper's island against the knit - "crumpled foil" on the aux's wool, r12)
        jumper = MT.fabric('jumper', _c(o, 'jumper', (0.30, 0.10, 0.11)), kind='wool', contrast=1.1, dirt=0.3)
        _jn = next((n for n in jumper.node_tree.nodes if n.type == 'NORMAL_MAP'), None)
        if _jn is not None:
            _jn.inputs['Strength'].default_value = o.get('jumper_nrm', 0.6)
        L.append(U.top(ctx, 'outfit_tunic', jumper,
                       hem='waist', hem_dz=o.get('jumper_hem_dz', 0.02), sleeves='rolled' if o.get('rolled', True) else 'long', collar='none',
                       open_v=True, v_w=JV[0], v_slope=JV[1], v_z=JV[2], ease=0.010, target=o.get('jumper_tris', 1800), flare=0.002,
                       dense=_dense if (dmax > 0 or els) else None, sym=bool(o.get('jumper_sym', False))))
        # 3 short trousers, too big, worn high, hem a hand above the knee
        L.append(U.legs(ctx, 'outfit_trousers', MT.fabric('trousers', _c(o, 'trousers', (0.30, 0.27, 0.22)), kind='wool', dirt=0.4),
                        bottom='shorts', low_z=L_['knee_z'] + o.get('shorts_above_knee', 0.06), top_z=L_['belt_z'] + 0.035, ease=0.024, target=800))
        # 4 bare shins; 5 oversized brown army ankle boots, laces undone
        _shoes(ctx, L, o, (0.20, 0.12, 0.07), style='ankle', rough=0.7, extra=o.get('boot_extra', 0.006))
    elif name == 'civ_coat_cph':     # LIGHTS OUT, Grethe (Copenhagen 1943-45): a woman who cycles with messages in her bag
        CV = (0.010, 0.32, _vz(ctx, o.get('coat_v_depth', 0.10)))
        SV = (0.007, 0.28, _vz(ctx, 0.07))
        # r9 (verify-r4 #6e: a blocky low-res checker on the collar): the canvas weave at a quarter of its contrast - a fine
        # rayon reads plain at this size
        # 1 cream rayon blouse: inside the V (r8: `blouse_collar: none` - the stand collar rose round her neck like a
        #   brace above the shawl collar and showed its shoulder band between the coat's neckline and the neck)
        L.append(U.top(ctx, 'outfit_shirt', MT.fabric('blouse', _c(o, 'shirt', (0.80, 0.76, 0.66)), kind='canvas', rough=0.75, dirt=0.03, contrast=o.get('blouse_contrast', 0.25)),
                       hem='waist', sleeves='none', collar=o.get('blouse_collar', 'stand'), ease=0.003, inset_v=0.012, outer_v=SV, target=o.get('blouse_tris', 420),
                       collar_dz=o.get('blouse_dz', -0.02 if o.get('blouse_collar', 'stand') != 'none' else 0.016)))
        #   (no collar: a plain round neck at the base of her neck, above the slipover's V - r8 geo views: 3 cm lower it left
        #   the slipover's V edges standing up beside it like two boards, with the coat's lining showing in the corners)
        # 2 heather-grey knitted slipover (sleeveless): a sliver in the coat's V
        L.append(U.top(ctx, 'outfit_waistcoat', MT.fabric('slipover', _c(o, 'slipover', (0.42, 0.42, 0.40)), kind='wool', contrast=1.0, dirt=0.05),
                       hem='waist', sleeves='none', collar='none', ease=0.006, open_v=True, v_w=SV[0], v_slope=SV[1], v_z=SV[2],
                       inset_v=0.02, outer_v=CV, target=320))
        # 3 petrol-blue wool coat to the knee (belt, buttons and patch pockets: kit)
        coat = MT.fabric('coat', _c(o, 'tunic', (0.16, 0.30, 0.34)), kind='wool', rough=0.88, contrast=0.55, dirt=0.08)
        # the bodice ends under the belt; the skirt starts under the belt too and flares over the hips (r3: a hip-length body
        # plus a tube from the hip read as a lampshade on a second seam 19 cm below the belt)
        L.append(U.top(ctx, 'outfit_tunic', coat, hem='waist', hem_dz=o.get('bodice_dz', -0.03), sleeves='long', collar='none', open_v=True,
                       v_w=CV[0], v_slope=CV[1], v_z=CV[2], ease=0.018, flare=0.004, target=o.get('coat_tris', 1700)))
        L_ = U.levels(ctx)
        # r9 (verify-r4 #1: the slacks came through the front-right of the coat skirt standing still): the skirt clears
        # the slacks (their ease + coat_under_gap), not the bare legs; the front opening is one surface with a real
        # step at the overlapping panel's edge (overlap), no strip laid over the coat
        slacks_ease = o.get('slacks_ease', 0.018)
        ov = (o.get('edge_deg', 6.0), o.get('overlap_deg', 40.0), o.get('overlap_thick', 0.0035)) if o.get('coat_overlap', True) else None
        # r10 (verify-r5 #1/#17 the belt z-fighting the coat skirt, #8 the shelf and the barrel): the bodice ends just
        # under the belt line and the skirt starts 1 cm below it - nothing of either lies under the other, the belt covers
        # the seam - and the skirt hangs from there over the seat (drape) instead of standing 2 cm off the bodice
        hem_coat = L_['knee_top_z'] + o.get('coat_hem_dz', -0.025)
        drape = None
        if o.get('coat_drape', True):
            drape = {'hip_ease': o.get('coat_hip_ease', 0.014), 'hip_z': L_['hip_z'] + o.get('coat_hip_dz', 0.0),
                     'clear_z': hem_coat + o.get('slacks_keep_above_hem', 0.13), 'top_gap': o.get('coat_top_gap', 0.0),
                     'rows_pow': o.get('coat_rows_pow', 1.3), 'gathers': tuple(o.get('coat_gathers', (0.0045, 5, 110.0))),
                     'seam': o.get('coat_seam', 0.0022)}
        L.append(skirt_tube(ctx, 'outfit_coatskirt', coat, top_z=L_['belt_z'] + o.get('coat_top_dz', 0.012), hem_z=hem_coat,
                            ref=L[-1], flare=o.get('coat_flare', 0.075), ease=o.get('coat_ease', 0.026), cover=bool(drape), cover_all=bool(drape),
                            segs=o.get('coat_skirt_segs', 48), rows=o.get('coat_skirt_rows', 12), folds=o.get('coat_folds', 0.010),
                            hem_wave=o.get('coat_hem_wave', 0.008), seed=o.get('coat_seed', 3),
                            under_ease=slacks_ease + o.get('coat_under_gap', 0.012), overlap=ov, drape=drape,
                            # (r10c tried 5.5 cm: the throw's lifted thigh then stayed under the coat at the hinge line,
                            # but the pocket flaps - inside the band - tore against the coat in the run; kept at 1.5)
                            above=o.get('coat_skirt_above', skirt_rig_above())))
        if drape:
            # the body round the waist under the belt (between the bodice's and the skirt's covered bands) goes too
            cover_band(ctx, L_['belt_z'] - 0.035, L_['belt_z'] + 0.03)
            # the blouse and the slipover only show inside the coat's V: below it they are hidden under-layers
            zc = ctx.m['neck_base_z'] - o.get('coat_v_depth', 0.10) - o.get('inner_keep_below_v', 0.05)
            cut_below(L[0], zc); cut_below(L[1], zc)
        # 4 charcoal wool slacks (cycling); 5 brown flat lace-up walking shoes
        # r10 (verify-r5 #7/#22: a bare ankle between the slacks' hem and the shoe): the hem comes down over the shoe's
        # collar (`slacks_low` under the ankle joint) and lies over the shoe (layer rank above it)
        # (r10b: the hem breaks 9 mm wide over the shoe - at 6 mm its inside lay 0.3 mm off the shoe's collar)
        _trousers(ctx, L, o, (0.18, 0.18, 0.20), bottom='shoe', ease=slacks_ease, dirt=0.1, target=o.get('slacks_tris', 700),
                  low_z=L_['ankle_z'] + o.get('slacks_low', -0.004), flare=o.get('slacks_flare', 0.009))
        L[-1]['layer_rank'] = 1.5
        L[-1]['no_cull'] = True
        if o.get('slacks_cut_under_coat', True):
            # r9 (verify-r4: the waistband twisted with the spine and surfaced under the belt in the throw, the upper
            # thigh came through the coat's front in the lunge): above a hand's breadth over the coat's hem the slacks
            # are a hidden under-layer inside the coat skirt's closed tube - cut away (the skin under them is gone too)
            cut_above(L[-1], L_['knee_top_z'] + o.get('coat_hem_dz', -0.025) + o.get('slacks_keep_above_hem', 0.13))
        _shoes(ctx, L, o, (0.24, 0.14, 0.08), style='shoe', rough=0.45)
    elif name == 'nh_aux':           # LIGHTS OUT, Grethe from e06: grey signals-auxiliary uniform (jacket, skirt, side cap)
        JV = (0.009, 0.30, _vz(ctx, 0.09))
        L_ = U.levels(ctx)
        grey = _c(o, 'tunic', (0.40, 0.41, 0.40))
        L.append(U.top(ctx, 'outfit_shirt', MT.fabric('blouse', _c(o, 'shirt', (0.78, 0.78, 0.74)), kind='canvas', rough=0.75, dirt=0.02, contrast=o.get('blouse_contrast', 0.25)),
                       hem='waist', sleeves='none', collar='stand', ease=0.003, inset_v=0.012, outer_v=JV, target=600, collar_dz=-0.02))
        _jd = None
        if o.get('jacket_dense'):
            # r19 (verify-r13 #5: "a crumpled, pale, ragged frill" at the peplum in the throw and the crouch walk): the
            # jacket's peplum blends from the body's weights to the skirt spokes' over a 6 cm band, and the collapse had
            # left its rows ~5 cm apart there - one long triangle across the whole blend sheared into a kink in every
            # lunge. The band from just under the hem up over the belt is graded part way out of the collapse
            _jo = o['jacket_dense']; _mw = ctx.human.matrix_world
            _z0, _z1 = L_['belt_z'] - _jo.get('below_belt', 0.22), L_['belt_z'] + _jo.get('above_belt', 0.02)
            _fd, _jw = _jo.get('fade', 0.04), _jo.get('w', 0.7)

            def _jd(co, _mw=_mw, _z0=_z0, _z1=_z1, _fd=_fd, _jw=_jw):
                z = (_mw @ co).z
                if z < _z0 - _fd or z > _z1 + _fd:
                    return 0.0
                f = min(1.0, (z - (_z0 - _fd)) / _fd, ((_z1 + _fd) - z) / _fd)
                return _jw * f * f * (3 - 2 * f)
        L.append(U.top(ctx, 'outfit_tunic', (MT.serge_fabric('aux_jacket', grey) if o.get('serge', True) else MT.fabric('aux_jacket', grey, kind='wool', rough=0.88, contrast=0.8, dirt=0.05)),
                       hem='hip', hem_dz=-0.01, sleeves='long', collar='none', open_v=True, v_w=JV[0], v_slope=JV[1], v_z=JV[2], ease=0.013,
                       target=o.get('jacket_tris', 2000), dense=_jd))
        if o.get('inner_keep_below_v', 0.05) is not None:
            # r10 (verify-r5 #18: the blouse within 0.3 mm of the jacket at the chest in the throw): below the jacket's V
            # the blouse is a hidden under-layer - cut away
            cut_below(L[0], ctx.m['neck_base_z'] - 0.09 - o.get('inner_keep_below_v', 0.05))
        if o.get('jacket_hang', True):
            # r10 (verify-r5 #8): the jacket falls straight from the seat instead of rolling its hem back in under it
            hang_below(L[-1], L_['belt_z'] - o.get('jacket_hang_from', 0.02), ctx.bone['pelvis'][0].y)
        if o.get('jacket_hang_strict'):   # r19 (verify-r13 #5): the hem hangs straight, no pouch into the lap
            _hs = o['jacket_hang_strict']
            _jh = garment_hem(L[-1])
            hang_strict(L[-1], L_['belt_z'] - _hs.get('from_belt', 0.04), (max(_jh) if _jh else L_['belt_z'] - 0.2) + _hs.get('above_hem', 0.04),
                        ctx.bone['pelvis'][0].y)
        if o.get('jacket_hem_fair'):   # r21 (verify-r15 #1): no lip at the hem (the peplum's front corners, sides)
            _hf = o['jacket_hem_fair']
            hem_fair(L[-1], ctx.human, ctx.bone['pelvis'][0].y, band=_hf.get('band', 0.025), ref=_hf.get('ref', 0.012),
                     flare=_hf.get('flare', 0.12), ease=_hf.get('ease', 0.006), half_deg=_hf.get('half_deg', 4.0))
        _jh_pre = None
        if o.get('peplum_soften'):   # r22 (verify-r16 #1): soft folds, a rounded front corner, a curled hem edge
            # (`skirt_top_pre_soften`: the skirt's top from the jacket's hem as it hung before the soften, the r21 skirt
            # tube and rig. Off for the aux: the soften's 9 mm front lift raises the tube 8 mm and its rig's top-band
            # pivots, and the crouch-walk peplum drive is tuned on that skirt - with the r21 skirt under the softened
            # jacket the skirt came 7 mm out through the front hem in the crouch walk, guest-peplum.test)
            if o.get('skirt_top_pre_soften'):
                _jh_pre = garment_hem(L[-1])
            _ps = dict(o['peplum_soften'])
            _ps.pop('notes', None)
            _zt = _ps.pop('z_top', None)
            if _zt is None:
                _zt = L_['belt_z'] - _ps.pop('below_belt', 0.09)
            for _k in ('fold_sector',):
                if _k in _ps:
                    _ps[_k] = tuple(_ps[_k])
            peplum_soften(L[-1], ctx.bone['pelvis'][0].y, _zt, **_ps)
        if o.get('jacket_hem_rim'):   # r19 (verify-r13 #5): a turned hem, not a strip back to the hips
            _hr = o['jacket_hem_rim']
            short_hem_rim(L[-1], L_['belt_z'] - _hr.get('below_belt', 0.06), ctx.bone['pelvis'][0].y, depth=_hr.get('depth', 0.003))
        # r9 (verify-r4 #3/#10: the skirt came through the jacket's hips and hem in shards in the walk, run and throw):
        # the skirt's waistband was a hidden under-layer 15 cm tall under the jacket. Now the skirt starts only
        # `skirt_overlap` above the jacket's hem line (its highest point), so a short band lies under the jacket, and
        # that band and the jacket over it share the skirt's weights exactly (build_char: skirt_rig.ride_skirt)
        jh = garment_hem(L[-1])
        # r11: 3 cm (4.5 in r10): the band now moves as the jacket over it does (band_follow_jacket), and kept under the
        # jacket's lowest rows it never reaches the row where the jacket blends back to the body (a 6 cm triangle there
        # bent away from a taller band in the throw's lunge)
        _jt = _jh_pre if _jh_pre else jh
        top_z = (max(_jt) if _jt else L_['belt_z']) + o.get('skirt_overlap', 0.03)
        from common import log as _log
        _log(f'aux skirt: jacket hem {min(jh) if jh else -1:.3f}..{max(jh) if jh else -1:.3f} ({len(jh)} bins)'
             + (f', before the soften {min(_jh_pre):.3f}..{max(_jh_pre):.3f}' if _jh_pre else '')
             + f' -> skirt top {top_z:.3f} (belt {L_["belt_z"]:.3f})')
        L.append(skirt_tube(ctx, 'outfit_skirt', (MT.serge_fabric('aux_skirt', _c(o, 'skirt', (0.38, 0.39, 0.38))) if o.get('serge', True) else MT.fabric('aux_skirt', _c(o, 'skirt', (0.38, 0.39, 0.38)), kind='wool', rough=0.88, contrast=0.8, dirt=0.05)),
                            top_z=min(top_z, L_['belt_z'] + 0.01), hem_z=L_['knee_z'] + o.get('skirt_above_knee', 0.03), flare=o.get('skirt_flare', 0.07), ease=o.get('skirt_ease', 0.010), cover=True,
                            cover_all=True, rigid_top=o.get('skirt_rigid_top', True), blend=o.get('skirt_blend'),
                            above=o.get('skirt_rig_above'), top_rows=o.get('skirt_top_rows')))
        # r8: the waistband under the jacket, the jacket's hem over the skirt; r9: the hidden band sits a real 6 mm under
        # the jacket (3 mm at the hem itself), and no longer stands off the skin there - the skin under it is deleted
        # r11 (verify-r6 #2): the hidden band 15 mm under the jacket (9 mm in r10): across the front spokes' 12-degree
        # snap the jacket's and the skirt's own rows bend by up to 8 mm differently when the front spoke swings out alone
        # (the throw's lunge), so a 9 mm band surfaced through the jacket in dark specks by the lowest button
        fit_under(L[-1], L[-2], gap=o.get('skirt_hem_gap', 0.0045), ctx=ctx, blend=o.get("skirt_fit_blend", 0.10),
                  gap_hidden=o.get('skirt_hidden_gap', 0.015),
                  # r23 (`skirt_body_cut`, the band's top ring at the hips 0-3 mm under the jacket - in the run it came
                  # out through it in dark slivers): over the top 12 mm the band was held 3 mm off the body, and at the
                  # hips the jacket hugs the body, so it never got its hidden gap there; with `skirt_body_cut` (m over
                  # the skirt's top) the whole band takes the gap (the skin under it is deleted)
                  body_cut=(top_z + o['skirt_body_cut']) if o.get('skirt_body_cut') is not None else min(top_z, L_['belt_z'] + 0.01) - 0.012)
        # and the hidden band is only as tall as the overlap needs at each angle: the jacket's hem is 5 cm lower at the
        # front and back than at the sides, where a flat top left a 10 cm band under it
        cut_above_hem(L[-1], jh, o.get('skirt_band', 0.035))
        L[-1]['no_cull'] = True   # r9: its short band under the jacket is the overlap the walk needs: never cut away
        # grey lisle stockings (knee to shoe): a thin legs shell over the calves; r9 (verify-r4 #4, a flesh fleck under the
        # skirt hem): they reach well up under the skirt, so no strip of bare knee is left between them and the skirt's
        # hidden region (the body under both is deleted; the decimated knee came through a 2.5 mm shell's top margin)
        L.append(U.legs(ctx, 'outfit_trousers', MT.fabric('stockings', _c(o, 'stockings', (0.46, 0.42, 0.38)), kind='canvas', rough=0.8, contrast=0.3, dirt=0.0),
                        bottom='shoe', top_z=L_['knee_z'] + o.get('stocking_top', 0.13), ease=0.0025, target=o.get('stocking_tris', 500),
                        low_z=L_['ankle_z'] + o.get('stocking_low', -0.012), flare=0.0, top_drop=o.get('stocking_top_drop', 0.0)))
        # r10: the stockings go down into the shoes (no skin between them and the shoe's collar): under the shoes
        L[-1]['layer_rank'] = 0.4
        L[-1]['no_cull'] = True
        _shoes(ctx, L, o, (0.07, 0.06, 0.055), style='shoe', rough=0.4)
    else:
        return _orig(ctx, name, opts)
    return L


def skirt(ctx, name, mat, hem_z, ease=0.012, flare_frac=0.10, target=1000):
    """knee skirt as a body shell from the waist to hem_z: thighs + pelvis, draped straight down from the hip line (one tube,
    like the coat skirt of uniform.top). Skinned from the body (thigh weights)."""
    from shell import make_shell
    L = U.levels(ctx)
    belt = L['belt_z']
    top_z = belt + 0.02

    def pred(c, d, idx):
        return (d in U.TORSO or d in U.THIGH) and hem_z - 0.03 < c.z < top_z + 0.02

    def shape(bm, ctx_, oi):
        tv = list(bm.verts)
        hip = L['hip_z']
        band = [v for v in tv if abs(v.co.z - hip) < 0.015]
        if not band:
            return
        cy = sum(v.co.y for v in band) / len(band)
        NB = 36
        rb = [0.0] * NB
        for v in band:
            a = math.atan2(v.co.x, v.co.y - cy); k = int((a + math.pi) / (2 * math.pi) * NB) % NB
            rb[k] = max(rb[k], math.hypot(v.co.x, v.co.y - cy))
        for k in range(NB):
            if rb[k] == 0:
                rb[k] = max(rb[(k - 1) % NB], rb[(k + 1) % NB])
        rb = [(rb[(k - 1) % NB] + 2 * rb[k] + rb[(k + 1) % NB]) / 4 for k in range(NB)]
        for v in tv:
            if v.co.z >= hip:
                continue
            t = min(1.0, (hip - v.co.z) / max(0.05, hip - hem_z))
            a = math.atan2(v.co.x, v.co.y - cy)
            f = (a + math.pi) / (2 * math.pi) * NB - 0.5
            k0 = int(math.floor(f)) % NB; k1 = (k0 + 1) % NB; w = f - math.floor(f)
            R = (rb[k0] * (1 - w) + rb[k1] * w) * (1 + flare_frac * t) + 0.004 * t
            r = math.hypot(v.co.x, v.co.y - cy)
            if r < R and r > 1e-6:
                s_ = R / r
                v.co.x *= s_; v.co.y = cy + (v.co.y - cy) * s_

    o = make_shell(ctx, name, pred, offset=ease, smooth=10, shape_fn=shape, mat=mat, target_tris=target,
                   cuts=[((0, 0, hem_z), (0, 0, -1)), ((0, 0, top_z), (0, 0, 1))])
    o['garment'] = 'skirt'
    return o


OF.build_outfit = build_outfit


def skirt_rig_above():
    import skirt_rig
    return skirt_rig.ABOVE


def skirt_tube(ctx, name, mat, top_z, hem_z, ref=None, flare=0.08, ease=0.012, segs=32, rows=9, cover=True, folds=0.0, nfolds=9,
               hem_wave=0.0, seed=0, under_ease=0.0, overlap=None, cover_all=False, rigid_top=False, drape=None, above=None,
               hem_gap=0.004, blend=None, top_rows=None):
    """A closed skirt (or the skirt of a coat) as a procedural tube from top_z down to hem_z: its cross-section follows the
    hip band (of `ref`, the garment above, or of the body) and widens by `flare` towards the hem; every ring is pushed
    out of the legs (+ease). No slit between the legs (a body-shell skirt has one). Weights: pelvis at the top, the
    nearer thigh lower down, both thighs 50/50 at the centre front and back. A folded hem (cloth thickness) at the bottom.
    folds (m): soft vertical folds growing towards the hem (outward only, so never into the legs), irregular in spacing and
    depth; hem_wave (m): the hem rises and drops a little around the skirt (cloth, not a lathe).
    r9 (verify-r4: Lark's slacks came through the front-right of her coat skirt standing still): under_ease (m) is the
    garment worn under the skirt (the slacks' own ease over the body plus the clearance wanted): every ring clears the body
    by max(ease, under_ease), not by the coat's ease over bare skin (r8 left the coat ~1 mm outside the slacks' thighs).
    overlap = (edge_deg, width_deg, thick): the front opening as one surface - the overlapping panel stands `thick` proud
    and ends in a straight vertical step at edge_deg (two columns at the same angle), tapering back over width_deg on its
    far side (r8's separate edge strip lay a few mm over the coat: a dark streak and a coplanar stack with the pockets).
    cover_all: every body vertex inside the tube is hidden (the hips and the seat as well as the thighs).
    drape (r10, verify-r5 #8: Lark's coat read as a bodice with a stiff barrel bolted on - its top ring stood 2 cm out
    from the bodice all round, a hard shelf under the belt from the back, and below it a straight-sided tube): a dict
      hip_ease   the cloth over the hips and the seat (m): the top ring continues the garment above (`ref`, + top_gap),
                 the cloth follows the body's own contour + hip_ease down to its widest point and falls straight from
                 there (never narrower going down), so it hangs from the belt over the seat instead of standing off it
      clear_z    under this height the garment worn under it shows inside: clear it by max(ease, under_ease) as before
      hip_z      the line the A-line flare (and the folds, the hem wave) start from; flare grows to `flare` at the hem
      top_gap    (m) the top ring over `ref`'s radius; rows_pow > 1 packs the rows towards the top (the curve over the seat)
      gathers    (amp, n, spread_deg): soft gathers the belt draws in at the back, just under it, fading out in ~12 cm
      seam       (m) a shallow crease down the centre back seam from the hip line to the hem"""
    import bmesh
    from mathutils import Vector
    from common import new_obj, tri_count, log
    h = ctx.human
    V = h.data.vertices
    dg = None
    leg = [i for i in ctx.visible if ctx.dom[i] in U.THIGH or ctx.dom[i] in U.CALF or ctx.dom[i] in U.TORSO]
    pts = [V[i].co for i in leg if hem_z - 0.05 < V[i].co.z < top_z + 0.03]
    band_src = [v.co for v in ref.data.vertices] if ref is not None else pts
    band = [c for c in band_src if abs(c.z - top_z) < 0.02]
    cy = sum(c.y for c in band) / max(1, len(band))
    NB = segs
    def ang_bin(c):
        a = math.atan2(c.x, -(c.y - cy))           # 0 = front (-y), +90 deg = left (+x)
        return int(round(a / (2 * math.pi) * NB)) % NB
    rb = [0.0] * NB
    for c in band:
        k = ang_bin(c); rb[k] = max(rb[k], math.hypot(c.x, c.y - cy))
    for _ in range(3):
        for k in range(NB):
            if rb[k] == 0:
                rb[k] = max(rb[(k - 1) % NB], rb[(k + 1) % NB])
    rb = [(rb[(k - 1) % NB] + 2 * rb[k] + rb[(k + 1) % NB]) / 4 for k in range(NB)]
    # body radius table (angle bin x 2 cm) for the push-out
    ZB = {}
    for c in pts:
        key = (ang_bin(c), int(round(c.z / 0.02)))
        ZB[key] = max(ZB.get(key, 0.0), math.hypot(c.x, c.y - cy))
    def body_r(k, z):
        r = 0.0
        for dk in (-1, 0, 1):
            for dz in (-1, 0, 1):
                r = max(r, ZB.get(((k + dk) % NB, int(round(z / 0.02)) + dz), 0.0))
        return r
    import random as _rnd
    rg = _rnd.Random(1009 + seed)
    # irregular folds: nfolds lobes with jittered centres, widths and depths (outward bulges only)
    lobes = [((k + rg.uniform(-0.3, 0.3)) / nfolds * 2 * math.pi, rg.uniform(0.55, 1.0), rg.uniform(0.6, 1.3)) for k in range(nfolds)]
    def fold_at(k, t):
        if not folds:
            return 0.0
        a = 2 * math.pi * k / NB
        f = 0.0
        for c, depth, wid in lobes:
            d = math.atan2(math.sin(a - c), math.cos(a - c)) * nfolds / (2 * math.pi) / wid
            f = max(f, depth * math.exp(-4.0 * d * d))
        return folds * f * t ** 1.3
    hw = [rg.uniform(-1, 1) for _ in range(5)]
    def hem_at_a(a):
        if not hem_wave:
            return 0.0
        return hem_wave * (0.6 * math.sin(2 * a + hw[0] * 3) + 0.3 * math.sin(3 * a + hw[1] * 3) + 0.25 * math.sin(5 * a + hw[2] * 3)) / 1.15
    def fold_at_a(a, t):
        return fold_at(a / (2 * math.pi) * NB, t)
    # the columns round the skirt: NB even angles, plus (overlap) a second column at the edge angle - the step
    TW = 2 * math.pi
    cols = [(TW * k / NB, 0.0) for k in range(NB)]
    if overlap:
        ae = math.radians(overlap[0]) % TW
        wd = math.radians(overlap[1]); th = overlap[2]
        def taper(a):                                   # 1 at the edge, 0 a width away on the panel side (smaller angles)
            d = (ae - a) % TW
            if d > wd:
                return 0.0
            u = d / wd
            return 0.5 + 0.5 * math.cos(math.pi * u)
        cols = [(a, th * taper(a)) for a, _ in cols if min((a - ae) % TW, (ae - a) % TW) > TW / NB * 0.3]
        cols += [(ae, th), (ae + 1e-6, 0.0)]           # the step: the panel's edge, then the panel under it
        cols.sort(key=lambda c: c[0])
    NC = len(cols)
    def interp(R, a):
        f = (a % TW) / TW * NB
        k0 = int(math.floor(f)) % NB; w = f - math.floor(f)
        return R[k0] * (1 - w) + R[(k0 + 1) % NB] * w
    bm = bmesh.new()
    rings = []
    prevR = None
    clear = max(ease, under_ease)
    dr = drape or {}
    hip_ease = dr.get('hip_ease')
    rows_pow = dr.get('rows_pow', 1.0)
    z_hip = dr.get('hip_z', top_z)
    z_clear = dr.get('clear_z')
    top_gap = dr.get('top_gap', 0.004)
    gath = dr.get('gathers')
    seam = dr.get('seam', 0.0)
    def flare_s(z):                                   # 0 above the hip line .. 1 at the hem
        return max(0.0, min(1.0, (z_hip - z) / max(0.05, z_hip - hem_z)))
    def gather_at(a, z):
        if not gath:
            return 0.0
        amp, ng, spread = gath
        d = top_z - z - 0.02                     # they come out from under the belt (its lower edge ~1-2 cm down)
        if d <= 0:
            return 0.0
        fall = (1 - math.exp(-d / 0.015)) * math.exp(-d / 0.085) / 0.5     # ~1 at 3 cm under the belt, gone by ~15 cm
        w = math.radians(spread / max(1, ng) * 0.38)                          # each gather's half width
        f = 0.0
        for i in range(ng):
            c = math.pi + math.radians((i - (ng - 1) / 2) * spread / max(1, ng - 1) + 3.0 * math.sin(i * 1.7 + 0.4))
            dd = math.atan2(math.sin(a - c), math.cos(a - c)) / w
            f = max(f, (0.72 + 0.28 * math.sin(i * 2.3 + 0.7)) * math.exp(-dd * dd))
        return amp * f * fall
    def seam_at(a, z):
        if not seam:
            return 0.0
        dd = math.atan2(math.sin(a - math.pi), math.cos(a - math.pi)) / (2 * math.pi / NB * 0.55)
        return -seam * math.exp(-dd * dd) * min(1.0, flare_s(z) * 3.0)
    # r23 (verify-r17 #4 and the run's side views: the aux skirt's band hidden under the jacket came through it in dark
    # slivers 1.5-2 cm over the hem at the hips): the band was one row of 4 cm faces from the skirt's top (on the peplum
    # plate's weights) down to the jacket's hem (on the hem bones'); the jacket over it bends between the two through its
    # blend rows as the hem droops, the band's faces stayed straight chords across that bend and cut out through it.
    # top_rows = (n, depth): n more rings over the top `depth`, so the band bends with the jacket
    ts = [(j / rows) ** rows_pow for j in range(rows + 1)]
    if top_rows:
        n_, dep_ = top_rows
        tb_ = dep_ / max(1e-6, top_z - hem_z)
        ts = sorted(set(ts + [tb_ * (i + 1) / (n_ + 1) for i in range(int(n_))]))
    for j, t in enumerate(ts):
        z = top_z + (hem_z - top_z) * t
        R = []
        if hip_ease is not None:
            # r10 drape: hang from the belt over the seat, fall straight from the widest point, flare below the hip line
            s_ = flare_s(z)
            cz = hip_ease
            if z_clear is not None and z < z_clear + 0.08:
                cz = hip_ease + (clear - hip_ease) * min(1.0, (z_clear + 0.08 - z) / 0.08)
            for k in range(NB):
                r = body_r(k, z) + cz
                if j == 0:
                    r = max(r, rb[k] + top_gap)
                if prevR:
                    r = max(r, prevR[k])                # cloth hangs: never narrower than the row above
                R.append(r)
            R = [(R[(k - 1) % NB] + 2 * R[k] + R[(k + 1) % NB]) / 4 for k in range(NB)]
            prevR = R
            Rf = [r * (1 + flare * s_) + 0.004 * s_ for r in R]
            Rc = [interp(Rf, a) + fold_at_a(a, s_) + gather_at(a, z) + seam_at(a, z) + ex for a, ex in cols]
            ring = []
            for (a, ex), r in zip(cols, Rc):
                zk = z + hem_at_a(a) * s_ ** 2.2
                ring.append(bm.verts.new((math.sin(a) * r, cy - math.cos(a) * r, zk)))
            rings.append((ring, Rc, z, t))
            continue
        for k in range(NB):
            r = rb[k] * (1 + flare * t) + (ease if ref is None else 0.004) + 0.004 * t
            r = max(r, body_r(k, z) + clear)
            if prevR:
                r = max(r, prevR[k] - 0.004)        # a skirt never narrows sharply going down
            R.append(r)
        R = [(R[(k - 1) % NB] + 2 * R[k] + R[(k + 1) % NB]) / 4 for k in range(NB)]
        prevR = R
        Rc = [interp(R, a) + fold_at_a(a, t) + ex for a, ex in cols]
        ring = []
        for (a, ex), r in zip(cols, Rc):
            zk = z + hem_at_a(a) * t ** 2.2
            ring.append(bm.verts.new((math.sin(a) * r, cy - math.cos(a) * r, zk)))
        rings.append((ring, Rc, z, t))
    # folded hem: back up inside by 1.2 cm. r12b (the r12 z-fight sweep: lying in dead_lark the coat's hem facing came up
    # through its shell - A/B flips in four views): the facing's top stays `hem_gap` inside the shell at its own height. The
    # A-line shell narrows going up, so 5 mm in from the hem ring left the facing's top only ~1.4 mm under the shell.
    ring0, R0, z0, _ = rings[-1]
    _r1, R1, z1, _ = rings[-2]
    fz = 0.012 / max(0.012, z1 - z0)
    def r_in(c):
        return min(R0[c] - 0.005, R0[c] + (R1[c] - R0[c]) * fz - hem_gap)
    inner = [bm.verts.new((math.sin(a) * r_in(c), cy - math.cos(a) * r_in(c), ring0[c].co.z + 0.012)) for c, (a, ex) in enumerate(cols)]
    allr = [r[0] for r in rings] + [inner]
    for a_, b_ in zip(allr[:-1], allr[1:]):
        for k in range(NC):
            bm.faces.new((a_[k], a_[(k + 1) % NC], b_[(k + 1) % NC], b_[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    tv = {}
    for ring, R, z, t in rings:
        for v in ring:
            tv[v.index] = t
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = new_obj(name, me)
    o.parent = ctx.rig
    if getattr(ctx, 'skirt_rig', False):   # r8: on the spokes the runtime drives from the legs (skirt_rig.py)
        import skirt_rig
        skirt_rig.weight_skirt(o, ctx.rig, cy, rigid_top=top_z if rigid_top else None,
                               above=skirt_rig.ABOVE if above is None else above,
                               blend=skirt_rig.BLEND if blend is None else blend)
    else:
        for nm in ('pelvis', 'thigh_l', 'thigh_r'):
            o.vertex_groups.new(name=nm)
        for v in me.vertices:
            t = tv.get(v.index, 1.0)
            s = max(-1.0, min(1.0, v.co.x / 0.07))          # +x = left
            wl = 0.5 + 0.5 * s
            pel = max(0.0, 1.0 - t * 1.6) * 0.9 + 0.1 * (1 - t)
            rest = 1.0 - pel
            o.vertex_groups['pelvis'].add([v.index], pel, 'REPLACE')
            o.vertex_groups['thigh_l'].add([v.index], rest * wl, 'REPLACE')
            o.vertex_groups['thigh_r'].add([v.index], rest * (1 - wl), 'REPLACE')
    am = o.modifiers.new('Armature', 'ARMATURE'); am.object = ctx.rig
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    if cover:   # thighs inside the skirt: hidden, deleted with the other covered faces
        for i in leg:
            c = V[i].co
            if hem_z + 0.03 < c.z < top_z - (0.012 if cover_all else 0.0) and (ctx.dom[i] in U.THIGH or (cover_all and ctx.dom[i] in U.TORSO)):
                ctx.covered.add(i)
    o['garment'] = 'skirt'
    o['skirt_cy'] = cy
    log(f'skirt tube {name}: {tri_count(o)} tris, hem {hem_z:.3f}, top {top_z:.3f}')
    return o


def hang_below(o, z_top, cy, bins=36, dz=0.01, skip_rx=r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_'):
    """r10 (verify-r5 #8: the aux jacket's hem bulged out at the back hip - a body shell follows the seat in under it and
    rolls its hem back in like a bubble): below z_top a jacket HANGS - per angle round the body (axis at cy) its surface
    never comes back in under the widest point above it, it falls straight from there. Every vertex below z_top moves out
    by the outer surface's shortfall at its own angle and height (the hem's rim fold moves with the surface over it, so
    the cloth keeps its thickness). Arm-weighted vertices (sleeves) are left alone."""
    import re as _re
    from common import log
    rx = _re.compile(skip_rx)
    names = {g.index: g.name for g in o.vertex_groups}
    mw, mi = o.matrix_world, o.matrix_world.inverted()
    pts = []
    for v in o.data.vertices:
        p = mw @ v.co
        if p.z >= z_top + 0.03:
            continue
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        if any(rx.match(k) and w > 0.02 for k, w in own.items()):
            continue
        a = math.atan2(p.x, -(p.y - cy)); r = math.hypot(p.x, p.y - cy)
        if r > 0.27:                       # (a sleeve by the hip in the bind pose)
            continue
        pts.append((v.index, p, a, r))
    if not pts:
        return 0
    zmin = min(p.z for _, p, _, _ in pts)
    nz = int((z_top - zmin) / dz) + 2
    outer = [[0.0] * nz for _ in range(bins)]
    bi = lambda a: int(round((a % (2 * math.pi)) / (2 * math.pi) * bins)) % bins
    zi = lambda z: max(0, min(nz - 1, int((z_top - z) / dz)))
    for _, p, a, r in pts:
        if p.z <= z_top + 0.03:
            k, j = bi(a), zi(p.z)
            outer[k][j] = max(outer[k][j], r)
    want = [[0.0] * nz for _ in range(bins)]
    for k in range(bins):                 # hang: the running maximum going down from z_top
        m = 0.0
        for j in range(nz):
            m = max(m, outer[k][j])
            want[k][j] = m
    # the displacement field: the outer surface's shortfall per cell, empty cells filled from their neighbours, smoothed,
    # then read bilinearly at every vertex (rim folds and inner rows move exactly as the cloth over them)
    D = [[(want[k][j] - outer[k][j]) if outer[k][j] > 0 else None for j in range(nz)] for k in range(bins)]
    for _ in range(nz + bins):
        hole = False
        for k in range(bins):
            for j in range(nz):
                if D[k][j] is not None:
                    continue
                nb = [D[(k + dk) % bins][j + dj] for dk, dj in ((-1, 0), (1, 0), (0, -1), (0, 1)) if 0 <= j + dj < nz and D[(k + dk) % bins][j + dj] is not None]
                if nb:
                    D[k][j] = sum(nb) / len(nb)
                else:
                    hole = True
        if not hole:
            break
    D = [[d if d is not None else 0.0 for d in row] for row in D]
    for _ in range(3):
        D = [[(D[(k - 1) % bins][j] + 2 * D[k][j] + D[(k + 1) % bins][j]) / 4 for j in range(nz)] for k in range(bins)]
        D = [[(D[k][max(0, j - 1)] + 2 * D[k][j] + D[k][min(nz - 1, j + 1)]) / 4 for j in range(nz)] for k in range(bins)]
    moved, worst = 0, 0.0
    for idx, p, a, r in pts:
        if p.z >= z_top:
            continue
        fk = (a % (2 * math.pi)) / (2 * math.pi) * bins
        k0 = int(math.floor(fk)) % bins; k1 = (k0 + 1) % bins; wk = fk - math.floor(fk)
        fj = min(nz - 1.0, max(0.0, (z_top - p.z) / dz - 0.5))
        j0 = int(math.floor(fj)); j1 = min(nz - 1, j0 + 1); wj = fj - j0
        d = ((D[k0][j0] * (1 - wk) + D[k1][j0] * wk) * (1 - wj) + (D[k0][j1] * (1 - wk) + D[k1][j1] * wk) * wj)
        d *= min(1.0, (z_top - p.z) / 0.03)          # nothing moves at z_top, the full shortfall 3 cm under it
        if d <= 1e-4:
            continue
        d = min(d, 0.04)
        rad = Vector((p.x, p.y - cy, 0.0))
        if rad.length < 1e-6:
            continue
        o.data.vertices[idx].co = mi @ (p + rad.normalized() * d)
        moved += 1; worst = max(worst, d)
    o.data.update()
    log(f'hang_below: {o.name} {moved} verts below z {z_top:.3f} let fall straight (max {worst * 1000:.1f} mm)')
    return moved


def cut_below(o, z):
    """delete the faces of `o` whose every corner lies below world height z (a hidden under-layer's lower part)"""
    import bmesh as _bm
    from common import log
    bm = _bm.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world)
    kill = [f for f in bm.faces if all(v.co.z < z for v in f.verts)]
    _bm.ops.delete(bm, geom=kill, context='FACES_ONLY')
    _bm.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.transform(o.matrix_world.inverted()); bm.to_mesh(o.data); bm.free(); o.data.update()
    log(f'cut_below: {o.name} lost {len(kill)} faces below z {z:.3f} (hidden under the outer garment)')
    return len(kill)


def cover_band(ctx, z0, z1):
    """hide the body's torso vertices between heights z0 and z1 (deleted with the other covered faces)"""
    from common import log
    V = ctx.human.data.vertices
    n = 0
    for i in ctx.visible:
        if ctx.dom[i] in U.TORSO and z0 < V[i].co.z < z1:
            ctx.covered.add(i); n += 1
    log(f'cover_band: {n} body verts hidden between z {z0:.3f} and {z1:.3f}')
    return n


def cut_above(o, z):
    """delete the faces of `o` whose every corner lies above world height z (a hidden under-layer's top)"""
    import bmesh as _bm
    from common import log
    bm = _bm.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world)
    kill = [f for f in bm.faces if all(v.co.z > z for v in f.verts)]
    _bm.ops.delete(bm, geom=kill, context='FACES_ONLY')
    _bm.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.transform(o.matrix_world.inverted()); bm.to_mesh(o.data); bm.free(); o.data.update()
    log(f'cut_above: {o.name} lost {len(kill)} faces above z {z:.3f} (hidden under the outer garment)')
    return len(kill)


class HemLine(list):
    """a garment's hem line per angle bin (garment_hem), with the centre `cy` its angles were taken about"""
    cy = 0.0


def torso_samples(top, step=0.004):
    """world points over a body-shell top's torso (sleeves left out): its vertices and points every `step` along its
    edges. r11 (verify-r6 #2): binned by angle, the vertices alone left 5-degree bins at the front with no hem vertex in
    them (the hem row is ~2.5 cm apart where the radius is 10 cm), so the hem read 3-5 cm high there - the skirt's band
    then sat only 4.5 mm under the jacket instead of 15 and surfaced by the lowest button"""
    import re
    arm = re.compile(r'^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_')
    gname = {g.index: g.name for g in top.vertex_groups}
    mw = top.matrix_world
    me = top.data
    ok = []
    for v in me.vertices:
        gs = sorted(((g.weight, gname.get(g.group, '')) for g in v.groups), reverse=True)
        ok.append(not (gs and arm.match(gs[0][1])))
    W = [mw @ v.co for v in me.vertices]
    pts = [W[i] for i in range(len(W)) if ok[i]]
    for e in me.edges:
        a, b = e.vertices
        if not (ok[a] and ok[b]):
            continue
        n = int((W[b] - W[a]).length / step)
        for k in range(1, n + 1):
            pts.append(W[a].lerp(W[b], k / (n + 1)))
    return pts


def garment_hem(top, cy=None, bins=72):
    """the hem line of a body-shell top (sleeves left out): per angle bin round the body the lowest z of its torso
    surface (world; vertices and edge samples, torso_samples). [] when there is nothing. The centre the angles are
    taken about is kept as .cy (cut_above_hem bins the skirt about the same one)."""
    pts = torso_samples(top)
    if not pts:
        return HemLine()
    if cy is None:
        cy = sum(p.y for p in pts) / len(pts)
    hem = [None] * bins
    for c in pts:
        k = int(((math.atan2(c.x, -(c.y - cy)) / (2 * math.pi)) % 1.0) * bins) % bins
        if hem[k] is None or c.z < hem[k]:
            hem[k] = c.z
    known = [h for h in hem if h is not None]
    if not known:
        return HemLine()
    hem = [h if h is not None else min(known) for h in hem]
    for _ in range(3):   # a hem line, not single bins (a bin under the armpit holds no torso vertex low down)
        hem = [min(hem[k], (hem[k - 1] + 2 * hem[k] + hem[(k + 1) % bins]) / 4) for k in range(bins)]
    out = HemLine(hem)
    out.cy = cy
    return out


def hem_fn(top, cy, bins=72):
    """the jacket's hem height as a function of the angle round the body about `cy` (radians -> z): the lowest point of
    its torso surface per bin (torso_samples), smoothed like garment_hem, linear between bins. Shared by fit_under and
    the band's weights (skirt_rig.band_follow_jacket) so both see the same hem."""
    hem = [None] * bins
    for c in torso_samples(top):
        k = int(((math.atan2(c.x, -(c.y - cy)) / (2 * math.pi)) % 1.0) * bins) % bins
        if hem[k] is None or c.z < hem[k]:
            hem[k] = c.z
    known = [h for h in hem if h is not None]
    hem = [h if h is not None else min(known) for h in hem]
    for _ in range(2):
        hem = [min(hem[k], (hem[k - 1] + 2 * hem[k] + hem[(k + 1) % bins]) / 4) for k in range(bins)]

    def at(a):
        f = (a / (2 * math.pi)) % 1.0 * bins
        k0 = int(f) % bins; t = f - int(f)
        return hem[k0] * (1 - t) + hem[(k0 + 1) % bins] * t
    at.lo, at.hi = min(hem), max(hem)
    return at


def cut_above_hem(o, hem, band, bins=None):
    """r9: remove the faces of a skirt lying wholly more than `band` above a jacket's hem line (per angle bin, as
    garment_hem returns it) - hidden under the jacket, they are only a second surface to fight with it"""
    import bmesh as _bm
    from common import log
    if not hem:
        return 0
    bins = bins or len(hem)
    cy = getattr(hem, 'cy', None)                    # r11: about the centre the hem was binned about
    cy = o.get('skirt_cy', 0.0) if cy is None else cy
    mw = o.matrix_world
    b = _bm.new(); b.from_mesh(o.data)

    def lim(c):
        f = ((math.atan2(c.x, -(c.y - cy)) / (2 * math.pi)) % 1.0) * bins
        k0 = int(f) % bins; t = f - int(f)
        return hem[k0] * (1 - t) + hem[(k0 + 1) % bins] * t + band
    dead = [f for f in b.faces if all((mw @ v.co).z > lim(mw @ v.co) for v in f.verts)]
    _bm.ops.delete(b, geom=dead, context='FACES')
    loose = [v for v in b.verts if not v.link_faces]
    _bm.ops.delete(b, geom=loose, context='VERTS')
    b.to_mesh(o.data); b.free(); o.data.update()
    log(f'cut_above_hem: {o.name} lost {len(dead)} faces more than {band * 100:.1f} cm above the hem line')
    return len(dead)


def fit_under(sk, top, gap=0.003, blend=0.05, min_body=0.003, ctx=None, bins=72, gap_hidden=None, body_cut=None):
    """r8 (verify-r3, the aux uniform's hip "blotch"): a skirt whose waistband runs up under a jacket goes in under it.
    The tube follows the body's convex outline (the largest radius per angle), the jacket shell follows its hollows, so
    over the hips r7's skirt lay outside the jacket and the jacket came through it in irregular grey patches. Every skirt
    vertex above the jacket's hem (per angle: the lowest torso vertex of the jacket there, sleeves left out) is kept `gap`
    inside the jacket's outer surface (rays from the axis out, the first hit facing outwards: not the hem's rim fold back
    to the skin, not a sleeve beyond it); just below the hem the skirt stays inside the hem's radius and blends back to
    its own shape `blend` lower. Never closer than `min_body` to the body (the jacket then stands off it: clearance)."""
    import re
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    import bmesh as _bm
    from common import log
    b = _bm.new(); b.from_mesh(top.data); b.transform(top.matrix_world); b.normal_update()
    tree = BVHTree.FromBMesh(b)
    cy = sk.get('skirt_cy', 0.0)
    hem_at = hem_fn(top, cy, bins)                   # r11: edge samples too (no empty bins at the narrow front)
    b.free()

    def surface_r(a, z):
        d = Vector((math.sin(a), -math.cos(a), 0.0))
        o = Vector((0.0, cy, z))
        start = o
        for _ in range(6):
            hit, n, i, dist = tree.ray_cast(start, d, 0.5)
            if hit is None:
                return None
            if n.dot(d) > 0.4:
                return (hit - o).length                  # the jacket's outer surface on this ray
            start = hit + d * 1e-4
        return None

    moved, worst = 0, 0.0
    mw, mi = sk.matrix_world, sk.matrix_world.inverted()
    me = sk.data
    for v in me.vertices:
        c = mw @ v.co
        a = math.atan2(c.x, -(c.y - cy))
        hz = hem_at(a)
        if c.z < hz - blend:
            continue
        r = math.hypot(c.x, c.y - cy)
        if c.z >= hz + 0.004:
            # r11: the least of the jacket's radii here and up to 1.2 cm lower (down to its hem) - where the hem turns in
            # (the notch under the lowest button), a band row just above it otherwise stood in front of the turn-in
            Rs = [surface_r(a, h) for h in (c.z, max(hz + 0.002, c.z - 0.006), max(hz + 0.002, c.z - 0.012))]
            Rs = [x for x in Rs if x is not None]
            if not Rs:
                continue
            R = min(Rs)
            g = gap
            if gap_hidden is not None:                   # r9: deeper under the jacket than at its hem
                u = min(1.0, max(0.0, (c.z - hz - 0.004) / 0.02))
                g = gap + (gap_hidden - gap) * u * u * (3 - 2 * u)
            lim = R - g
        else:                                           # under the hem: its radius, blending out to the skirt's own
            Rs = [x for x in (surface_r(a, hz + 0.012), surface_r(a, hz + 0.003)) if x is not None]
            if not Rs:
                continue
            R = min(Rs)
            t = min(1.0, max(0.0, (hz - c.z) / blend))
            t = t * t * (3 - 2 * t)
            lim = (R - gap) * (1 - t) + max(r, R - gap) * t
        if r <= lim:
            continue
        if ctx is not None and (body_cut is None or c.z >= body_cut):   # never into the body (where it is kept)
            q = Vector((math.sin(a) * lim, cy - math.cos(a) * lim, c.z))
            loc, n, i, dd = ctx.bvh.find_nearest(q)
            if loc is not None:
                rb = math.hypot(loc.x, loc.y - cy)
                lim = max(lim, rb + min_body)
        if r > lim and r > 1e-6:
            s_ = lim / r
            w = Vector((c.x * s_, cy + (c.y - cy) * s_, c.z))
            worst = max(worst, (w - c).length)
            v.co = mi @ w
            moved += 1
    me.update()
    log(f'fit_under: {sk.name} {moved} verts in under {top.name} (hem {hem_at.lo:.3f}..{hem_at.hi:.3f}, max move {worst * 1000:.1f} mm)')
    return moved


def crease_shade(ctx, objs, cfg):
    """r13 (verify-r8 minor: "a pale flat gusset sheet between the legs" in Tonino's crawl): the crotch of the shorts is
    a crease, always in shadow. Spread wide (the crawl) its faces open into one flat sheet that only the sky lights, and
    the cloth read as a pale grey plane. The cloth there is darkened in the baked colour (a 'crease' colour attribute
    multiplied into the base colour of a copy of the garment's materials): strongest on the midline at and under the
    crotch, feathered out over `width` across and `up` above it. cfg: {parts, width, up, strength}"""
    cz = ctx.m['crotch_z']
    W, U, S = cfg.get('width', 0.05), cfg.get('up', 0.05), cfg.get('strength', 0.45)
    names = cfg.get('parts', ['outfit_trousers'])
    for o in objs:
        if o is None or o.type != 'MESH' or o.name.split('.')[0] not in names:
            continue
        me = o.data
        # ... and the crease takes no sheen or sky reflection either: the dark cloth there seen at a grazing angle in the
        # crawl was mostly the runtime's fibre sheen and the environment's reflection - a neutral grey veil (verify-r8).
        # 'crease_w' (0 = none) becomes the runtime's _mask.z (bake.material_class_mask): specular occlusion
        if not me.color_attributes.get('crease'):
            me.color_attributes.new('crease', 'FLOAT_COLOR', 'POINT')
        if not me.attributes.get('crease_w'):
            me.attributes.new('crease_w', 'FLOAT', 'POINT')
        # (looked up again after both exist: adding an attribute reallocates the mesh's attribute storage and a reference
        # taken before it writes nowhere - the first r13 build lost the crease colour that way)
        attr = me.color_attributes['crease']
        cw = me.attributes['crease_w']
        SO = cfg.get('spec_occlusion', 0.9)
        mw = o.matrix_world
        n = 0
        for v in me.vertices:
            c = mw @ v.co
            wx = max(0.0, 1.0 - abs(c.x) / W)
            wz = max(0.0, min(1.0, 1.0 - (c.z - cz) / U))
            w = (wx * wx * (3 - 2 * wx)) * (wz * wz * (3 - 2 * wz))
            f = 1.0 - S * w
            attr.data[v.index].color = (f, f, f, 1.0)
            cw.data[v.index].value = SO * w
            n += w > 0.05
        for i, mt in enumerate(me.materials):
            if not mt or not mt.use_nodes:
                continue
            mt = mt.copy(); me.materials[i] = mt
            nt = mt.node_tree
            p = next((x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'), None)
            if p is None:
                continue
            vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'crease'
            mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'
            bc = p.inputs['Base Color']
            if bc.links:
                nt.links.new(bc.links[0].from_socket, mul.inputs[0])
            else:
                mul.inputs[0].default_value = bc.default_value[:3]
            nt.links.new(vc.outputs['Color'], mul.inputs[1])
            nt.links.new(mul.outputs[0], bc)
        from common import log as _log
        _log(f'crease shade {o.name}: {n} verts darkened (up to {int(S * 100)} %) round the crotch')


def _upper_hull(pts):
    """upper convex envelope of 2-D points (sorted by x): returns the hull's vertices, left to right"""
    pts = sorted(pts)
    hull = []
    for p in pts:
        while len(hull) >= 2:
            (x1, y1), (x2, y2) = hull[-2], hull[-1]
            if (x2 - x1) * (p[1] - y1) - (y2 - y1) * (p[0] - x1) >= 0:   # hull[-1] lies under the chord: drop it
                hull.pop()
            else:
                break
        hull.append(p)
    return hull


def _hull_at(hull, x):
    if x <= hull[0][0]:
        return hull[0][1]
    for (x1, y1), (x2, y2) in zip(hull, hull[1:]):
        if x1 <= x <= x2:
            return y1 + (y2 - y1) * (x - x1) / max(1e-9, x2 - x1)
    return hull[-1][1]


def _blur1d(a, sigma, axis):
    """gaussian blur of a 2-D numpy array along one axis (sigma in cells), edges held (nearest)"""
    import numpy as np
    if sigma <= 0.05:
        return a
    rad = max(1, int(math.ceil(sigma * 3)))
    k = np.exp(-0.5 * (np.arange(-rad, rad + 1) / sigma) ** 2); k /= k.sum()
    pad = [(0, 0), (0, 0)]; pad[axis] = (rad, rad)
    ap = np.pad(a, pad, mode='edge')
    out = np.zeros_like(a)
    for i, w in enumerate(k):
        sl = [slice(None), slice(None)]
        sl[axis] = slice(i, i + a.shape[axis])
        out += w * ap[tuple(sl)]
    return out


def _hull2d(pts):
    """convex hull (monotone chain) of 2-D points, counter-clockwise"""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def _ray_poly(c, d, poly):
    """farthest distance along the ray c + t d (t > 0) to the boundary of a convex polygon containing c"""
    best = 0.0
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]
        den = d[0] * ey - d[1] * ex
        if abs(den) < 1e-12:
            continue
        ax, ay = a[0] - c[0], a[1] - c[1]
        t = (ax * ey - ay * ex) / den
        u = (ax * d[1] - ay * d[0]) / den
        if t > 0 and -1e-9 <= u <= 1 + 1e-9:
            best = max(best, t)
    return best


def drape_chest_field(human, m, dom, cfg):
    """r15 (verify-r10 #2/#4, BLOCKING: r14's vertex envelopes kept the nipples as hull vertices and left creases where
    moved and unmoved vertices met, so the jersey still showed a "rounded, breast-like contour" and the aux jacket a
    "pointed apex"). The front of the torso is replaced by a smooth cloth FIELD before any garment grows from it:
    around the torso's own axis (per height: the middle of the torso's ring) a polar grid (angle x height) samples the
    body by rays from the axis; (1) each height takes the convex hull of its cross-section (cloth pulled round a body
    spans the cleavage and every hollow between two high points), (2) each angle, below its highest point, takes its
    envelope over height (the cloth falls from the apex instead of tucking under the bust), (3) the field is blurred
    (`sigma` m along the surface and in height: a broad rounded apex, no nipple, no point) and held at most `allow` m
    under the draped field, (4) `flatten` (Tonino: a boy's chest) pulls each angle column toward the straight line
    from the top of the field to its foot. Every front vertex is set ON the field (topology plays no part), faded out
    over `fade_z` at the top and the bottom and over the last `fade_deg` of the sector, so no crease is left where the
    field meets the untouched body. This skin is under the clothes and deleted at the end; only the cloth's shape
    changes. cfg: {method:'field', z_lo, z_hi, sector_deg, fade_deg, fade_z, dz, dth_deg, sigma, sigma_z, allow,
    flatten, below_apex_deg}"""
    import numpy as np
    import bmesh as _bm
    from mathutils.bvhtree import BVHTree
    from common import log
    me = human.data
    gi = human.vertex_groups['body'].index
    arm = ('upperarm', 'lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky')
    vis = set(v.index for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
    zlo = m['belt_z'] - cfg.get('z_lo', 0.02)
    zhi = m['neck_base_z'] - cfg.get('z_hi', 0.05)
    fz = cfg.get('fade_z', 0.03)
    # the torso's axis per height: the middle of the torso ring (arms and hands left out), smoothed over height
    dz = cfg.get('dz', 0.004)
    Z = np.arange(zlo, zhi + 1e-6, dz)
    bands = {}
    for v in me.vertices:
        if v.index not in vis or (dom[v.index] or '').startswith(arm) or abs(v.co.x) > 0.3:
            continue
        if zlo - 0.03 < v.co.z < zhi + 0.03:
            bands.setdefault(int(round((v.co.z - zlo) / dz)), []).append((v.co.x, v.co.y))
    cx = np.zeros(len(Z)); cy = np.zeros(len(Z)); ok = np.zeros(len(Z), bool)
    for i in range(len(Z)):
        pts = []
        for k in range(i - 2, i + 3):
            pts += bands.get(k, [])
        if len(pts) > 8:
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
            cx[i] = (min(xs) + max(xs)) / 2; cy[i] = (min(ys) + max(ys)) / 2; ok[i] = True
    if not ok.any():
        return 0
    for i in range(len(Z)):   # fill gaps from the nearest measured height
        if not ok[i]:
            j = min(np.nonzero(ok)[0], key=lambda q: abs(q - i)); cx[i], cy[i] = cx[j], cy[j]
    cxs = _blur1d(cx[:, None], 3.0, 0)[:, 0]; cys = _blur1d(cy[:, None], 3.0, 0)[:, 0]
    # body-only BVH (the helper geometry of the MakeHuman mesh left out)
    bm = _bm.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    _bm.ops.delete(bm, geom=[f for f in bm.faces if not all(v.index in vis for v in f.verts)], context='FACES_ONLY')
    bvh = BVHTree.FromBMesh(bm); bm.free()
    from mathutils.kdtree import KDTree
    kd = KDTree(len(vis))
    for i in vis:
        kd.insert(me.vertices[i].co, i)
    kd.balance()
    sec = cfg.get('sector_deg', 80.0)
    dth = cfg.get('dth_deg', 2.0)
    TH = np.radians(np.arange(-sec, sec + 1e-6, dth))
    full = np.radians(np.arange(-178.0, 180.0, 2.0))   # the whole ring, for the cross-section's convex hull
    R0 = np.full((len(Z), len(TH)), np.nan)
    RH = np.full((len(Z), len(TH)), np.nan)
    for i, z in enumerate(Z):
        c = Vector((cxs[i], cys[i], z))
        ring = []
        for a in full:
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            hit = bvh.ray_cast(c, d, 0.45)
            if hit[0] is not None:
                # only the torso: a ray out through the armpit gap to an arm is left out of the hull
                if (dom[kd.find(hit[0])[1]] or '').startswith(arm):
                    continue
                ring.append((hit[0].x, hit[0].y))
        hull = _hull2d([(round(p[0], 6), round(p[1], 6)) for p in ring]) if len(ring) >= 3 else None
        for j, a in enumerate(TH):
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            hit = bvh.ray_cast(c, d, 0.45)
            if hit[0] is None:
                continue
            R0[i, j] = (hit[0] - c).length
            RH[i, j] = max(R0[i, j], _ray_poly((c.x, c.y), (d.x, d.y), hull)) if hull else R0[i, j]
    good = ~np.isnan(R0)
    if good.sum() < 20:
        return 0
    # holes (no hit) take the column's neighbours
    for arr in (R0, RH):
        for j in range(arr.shape[1]):
            col = arr[:, j]; gd = ~np.isnan(col)
            if gd.any() and not gd.all():
                arr[:, j] = np.interp(np.arange(len(col)), np.nonzero(gd)[0], col[gd])
    # (2) each angle falls from its highest point: envelope over height below the apex (front sector only)
    ba = math.radians(cfg.get('below_apex_deg', 70.0))
    RV = RH.copy()
    for j, a in enumerate(TH):
        if abs(a) > ba:
            continue
        col = RV[:, j]
        za = int(np.argmax(col))
        if za < 2:
            continue
        hull = _upper_hull([(float(Z[i]), float(col[i])) for i in range(za + 1)])
        for i in range(za + 1):
            col[i] = max(col[i], _hull_at(hull, float(Z[i])))
        w = min(1.0, (ba - abs(a)) / math.radians(12.0))   # eased out toward the sides of the sector
        RV[:, j] = RH[:, j] + (col - RH[:, j]) * w
    # (3) blur: `sigma` m along the surface (in angle cells at the local radius), `sigma_z` m in height
    sg = cfg.get('sigma', 0.016); sgz = cfg.get('sigma_z', sg)
    rmean = float(np.nanmean(RV))
    RT = _blur1d(RV, sg / (rmean * math.radians(dth)), 1)
    RT = _blur1d(RT, sgz / dz, 0)
    for _ in range(cfg.get('reblur', 1) - 1):
        RT = np.maximum(RT, RV - cfg.get('allow', 0.008))
        RT = _blur1d(_blur1d(RT, sg / (rmean * math.radians(dth)), 1), sgz / dz, 0)
    RT = np.maximum(RT, RV - cfg.get('allow', 0.008))
    # (4) flatten: each column toward the straight line from its top to its foot (a boy's flat chest)
    fl = cfg.get('flatten', 0.0)
    if fl > 0:
        for j in range(RT.shape[1]):
            col = RT[:, j]
            line = col[0] + (col[-1] - col[0]) * (Z - Z[0]) / max(1e-6, Z[-1] - Z[0])
            hi = col > line
            col[hi] = col[hi] + (line[hi] - col[hi]) * fl
            RT[:, j] = col
        RT = _blur1d(RT, sgz / dz, 0)
    # set the front vertices on the field (bilinear in angle and height), faded at the borders
    # r16 (the r15 renders: a sawtooth notch of shading at the front of each armpit): the arm's vertices are never moved,
    # and a torso vertex next to them moved by millimetres made a step along the zigzag of the arm/torso weight boundary,
    # which every garment grown from the body carried (and the bake drew as a dark torn notch). Each move is scaled by
    # the vertex's share of torso weight (skin weights are smooth across that boundary), then the moves are diffused
    # over the mesh (`diffuse` passes, arm vertices held at zero) so the field fades out into the arm without a step
    fdeg = math.radians(cfg.get('fade_deg', 18.0))
    arm_g = set(g.index for g in human.vertex_groups if g.name.startswith(arm))
    disp = {}
    for v in me.vertices:
        if v.index not in vis or (dom[v.index] or '').startswith(arm):
            continue
        z = v.co.z
        if not (zlo <= z <= zhi):
            continue
        fi = (z - zlo) / dz
        i0 = max(0, min(len(Z) - 2, int(math.floor(fi)))); ti = min(1.0, max(0.0, fi - i0))
        ccx = cxs[i0] * (1 - ti) + cxs[i0 + 1] * ti; ccy = cys[i0] * (1 - ti) + cys[i0 + 1] * ti
        dxv, dyv = v.co.x - ccx, v.co.y - ccy
        a = math.atan2(dxv, -dyv)
        if abs(a) > math.radians(sec):
            continue
        fj = (a - TH[0]) / math.radians(dth)
        j0 = max(0, min(len(TH) - 2, int(math.floor(fj)))); tj = min(1.0, max(0.0, fj - j0))
        rt = (RT[i0, j0] * (1 - ti) * (1 - tj) + RT[i0 + 1, j0] * ti * (1 - tj) + RT[i0, j0 + 1] * (1 - ti) * tj
              + RT[i0 + 1, j0 + 1] * ti * tj)
        r = math.hypot(dxv, dyv)
        wz = min(1.0, (z - zlo) / fz, (zhi - z) / fz)
        wa = min(1.0, (math.radians(sec) - abs(a)) / fdeg)
        w = max(0.0, wz) * max(0.0, wa)
        w = w * w * (3 - 2 * w)
        armw = min(1.0, sum(g.weight for g in v.groups if g.group in arm_g))
        w *= (1.0 - armw) ** 2
        nr = r + (rt - r) * w
        if abs(nr - r) > 1e-6:
            disp[v.index] = Vector(((nr - r) * math.sin(a), -(nr - r) * math.cos(a), 0.0))
    nd = cfg.get('diffuse', 4)
    if nd and disp:
        nbr = {}
        for e in me.edges:
            a_, b_ = e.vertices
            if a_ in vis and b_ in vis:
                nbr.setdefault(a_, []).append(b_); nbr.setdefault(b_, []).append(a_)
        region = set(disp)
        for k in list(disp):
            region.update(nbr.get(k, ()))
        region = set(i for i in region if not (dom[i] or '').startswith(arm))
        zero = Vector((0.0, 0.0, 0.0))
        for _ in range(nd):
            nxt = {}
            for i in region:
                ns = nbr.get(i, ())
                if not ns:
                    continue
                avg = sum((disp.get(j, zero) for j in ns), Vector()) / len(ns)
                nxt[i] = disp.get(i, zero) * 0.5 + avg * 0.5
            disp = {i: d for i, d in nxt.items() if d.length > 1e-7}
    moved, maxd = 0, 0.0
    for i, d in disp.items():
        me.vertices[i].co += d
        moved += 1; maxd = max(maxd, d.length)
    me.update()
    log(f'drape chest (field): {moved} front verts set on the cloth field (max move {maxd * 1000:.1f} mm, sigma '
        f'{sg * 1000:.0f} mm, allow {cfg.get("allow", 0.008) * 1000:.0f} mm, flatten {fl})')
    return moved


def drape_chest(human, m, dom, cfg):
    if cfg.get('method') == 'field':
        return drape_chest_field(human, m, dom, cfg)
    return drape_chest_env(human, m, dom, cfg)


def drape_chest_env(human, m, dom, cfg):
    """r14 (verify-r9 #4/#5: the aux's jacket "shrink-wrapped over the bust with pointed tips", the civilian Lark's coat
    bodice clinging to the bust; Tonino's jersey "breast-like mounds"): every garment is grown from the body's surface,
    so it followed the bust into the cleavage, under it and over the nipples. Cloth bridges all of that: the body's
    front between the waist and the upper chest is draped BEFORE any garment is grown from it - (1) across: each
    horizontal row of the front takes its upper convex envelope (the cleavage filled, as cloth spans from one apex to
    the other); (2) down: each vertical column, below its highest point, takes its envelope over height (the cloth
    falls from the apex in a straight line to the waist instead of tucking under the bust); (3) the apex is rounded
    (a few relaxation rounds of the front's height field, `round` m of softening at most) and (4) `flatten` pulls the
    whole chest mound back toward the chord across it (a boy's chest: 1.0 = flat). This skin is covered by the clothes
    (deleted at the end); only the cloth's shape changes.
    cfg: {z_lo: below the belt (m), z_hi: below the neck base (m), half_w (m), bin (m), round_iters, flatten, x_mid}"""
    import bmesh as _bm
    from common import log
    me = human.data
    gi = human.vertex_groups['body'].index
    zlo = m['belt_z'] - cfg.get('z_lo', 0.02)
    zhi = m['neck_base_z'] - cfg.get('z_hi', 0.05)
    hw = cfg.get('half_w', 0.17)
    arm = ('upperarm', 'lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky')
    vis = [v for v in me.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups)]
    # the torso's centre plane per height (the mean y of the torso ring at that height), front verts in front of it
    ring = {}
    for v in vis:
        d = dom[v.index] or ''
        if zlo - 0.02 < v.co.z < zhi + 0.02 and not d.startswith(arm):
            ring.setdefault(round(v.co.z / 0.01), []).append(v.co.y)
    yc = {k: (min(ys) + max(ys)) / 2 for k, ys in ring.items() if len(ys) > 8}
    def ymid(z):
        k = round(z / 0.01)
        for dk in range(0, 6):
            for kk in (k - dk, k + dk):
                if kk in yc:
                    return yc[kk]
        return 0.0
    front = [v for v in vis if zlo <= v.co.z <= zhi and abs(v.co.x) <= hw and not (dom[v.index] or '').startswith(arm)
             and v.co.y < ymid(v.co.z) - cfg.get('front_dy', 0.02)]
    if not front:
        return 0
    F = {v.index: -v.co.y for v in front}   # forwardness
    B = cfg.get('bin', 0.008)
    def rows_pass():
        rows = {}
        for v in front:
            rows.setdefault(int(math.floor(v.co.z / B)), []).append(v)
        for vs in rows.values():
            if len(vs) < 3:
                continue
            h = _upper_hull([(v.co.x, F[v.index]) for v in vs])
            for v in vs:
                F[v.index] = max(F[v.index], _hull_at(h, v.co.x))
    def cols_pass():
        cols = {}
        for v in front:
            cols.setdefault(int(math.floor(v.co.x / B)), []).append(v)
        for vs in cols.values():
            if len(vs) < 3:
                continue
            top = max(vs, key=lambda v: F[v.index])     # the column's apex: the envelope only below it (the cloth falls)
            below = [v for v in vs if v.co.z <= top.co.z + 1e-6]
            if len(below) < 2:
                continue
            h = _upper_hull([(v.co.z, F[v.index]) for v in below])
            for v in below:
                F[v.index] = max(F[v.index], _hull_at(h, v.co.z))
    for _ in range(cfg.get('passes', 2)):
        rows_pass(); cols_pass()
    # round the apex (and anything pointed): relax the height field over the mesh's own edges
    bm = _bm.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    idx = set(F)
    nbr = {i: [e.other_vert(bm.verts[i]).index for e in bm.verts[i].link_edges] for i in idx}
    bm.free()
    F0 = dict(F)
    for _ in range(cfg.get('round_iters', 6)):
        G = {}
        for i in idx:
            ns = [F[j] for j in nbr[i] if j in F]
            if ns:
                G[i] = F[i] * 0.5 + 0.5 * sum(ns) / len(ns)
        for i, f in G.items():
            F[i] = max(f, F0[i] - cfg.get('round', 0.006))   # never sinks more than `round` under the draped front
    fl = cfg.get('flatten', 0.0)
    if fl > 0:
        # pull the mound back toward each row's chord between its sides (a flat chest), never behind the sternum line
        rows = {}
        for v in front:
            rows.setdefault(int(math.floor(v.co.z / B)), []).append(v)
        for vs in rows.values():
            if len(vs) < 3:
                continue
            xs = sorted(vs, key=lambda v: v.co.x)
            l, r = xs[0], xs[-1]
            mid = min(vs, key=lambda v: abs(v.co.x - cfg.get('x_mid', 0.0)))
            base = max(F[mid.index], F[l.index] + (F[r.index] - F[l.index]) * 0.5)
            for v in vs:
                t = (v.co.x - l.co.x) / max(1e-6, r.co.x - l.co.x)
                chord = F[l.index] + (F[r.index] - F[l.index]) * t
                arch = chord + (base - chord) * math.sin(math.pi * t) ** 0.6   # a gentle rounded front, no mounds
                if F[v.index] > arch:
                    F[v.index] = F[v.index] + (arch - F[v.index]) * fl
    moved = 0
    for v in front:
        y = -F[v.index]
        if abs(y - v.co.y) > 1e-5:
            v.co.y = y; moved += 1
    me.update()
    log(f'drape chest: {moved} of {len(front)} front verts moved (rows/cols envelopes, apex rounded, flatten {fl})')
    return moved


def hem_fair(o, body, cy, band=0.025, ref=0.012, flare=0.12, ease=0.006, half_deg=4.0,
             skip_rx=r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_'):
    """r21 (verify-r15 #1: the aux jacket's peplum read as a stiff pointed sheet - in profile its front corners were two
    jagged spikes): the jacket's lowest row stood 6-9 mm out past the cloth 1-2 cm over it at the front corners and the
    sides (hang_below and hang_strict each let it out alone), a lip that the turned hem under it split into a double
    tip. In the bottom `band` every vertex goes in to the radius of the cloth over it at its own angle (the max within
    +-half_deg of the `ref` band just above the band) plus a gentle A-line `flare` (m per m below the band) - never in
    nearer the body than its skin + `ease` at that height and angle (the hips' own flare keeps the jacket out over
    them). Only pulls in (hang_strict already let every hem out to the cloth over it). Returns the vertices moved."""
    import re as _re
    from common import log
    rx = _re.compile(skip_rx)
    names = {g.index: g.name for g in o.vertex_groups}
    mw, mi = o.matrix_world, o.matrix_world.inverted()
    half = math.radians(half_deg)
    V = []
    for v in o.data.vertices:
        if any(rx.match(names.get(g.group, '')) and g.weight > 0.02 for g in v.groups):
            continue
        p = mw @ v.co
        r = math.hypot(p.x, p.y - cy)
        if r > 0.27:
            continue
        V.append((v, p, math.atan2(p.x, -(p.y - cy)), r))
    if not V:
        return 0
    z_lo = min(p.z for _, p, _, _ in V)
    z_hi = z_lo + band
    # the cloth's own cross-sections just over the band (edges cut at 3 heights through `ref`): a dense ring however
    # coarse the shell's rows are there
    keep = {v.index: p for v, p, _, _ in V}
    refs = []
    for e in o.data.edges:
        i0, i1 = e.vertices
        if i0 not in keep or i1 not in keep:
            continue
        p0, p1 = keep[i0], keep[i1]
        for zr in (z_hi, z_hi + ref * 0.5, z_hi + ref):
            if (p0.z - zr) * (p1.z - zr) > 0 or abs(p1.z - p0.z) < 1e-9:
                continue
            t = (zr - p0.z) / (p1.z - p0.z)
            q = p0.lerp(p1, t)
            refs.append((math.atan2(q.x, -(q.y - cy)), math.hypot(q.x, q.y - cy)))
    bw = body.matrix_world
    skin = []
    for bv in body.data.vertices:
        q = bw @ bv.co
        if z_lo - 0.01 <= q.z <= z_hi + 0.01:
            skin.append((math.atan2(q.x, -(q.y - cy)), q.z, math.hypot(q.x, q.y - cy)))
    dang = lambda x, y: abs(math.atan2(math.sin(x - y), math.cos(x - y)))
    moved, worst = 0, 0.0
    for v, p, a, r in V:
        if p.z >= z_hi:
            continue
        near = [rr for aa, rr in refs if dang(aa, a) <= half]
        if not near:
            continue
        allow = max(near) + flare * (z_hi - p.z)
        sk = [rr for aa, zz, rr in skin if dang(aa, a) <= half and abs(zz - p.z) <= 0.008]
        if sk:
            allow = max(allow, max(sk) + ease)
        if r > allow + 0.0005:
            d = Vector((p.x, p.y - cy, 0.0)).normalized()
            v.co = mi @ (Vector((0.0, cy, p.z)) + d * allow)
            moved += 1; worst = max(worst, r - allow)
    o.data.update()
    log(f'hem fair: {o.name} {moved} verts in the bottom {band * 100:.1f} cm in to the cloth over them (+{flare:.2f}/m flare, max {worst * 1000:.1f} mm)')
    return moved


def peplum_soften(o, cy, z_top, fold_amp=0.005, fold_period_deg=24.0, fold_phase_deg=7.0, fold_sector=(50.0, 72.0),
                  fold_pow=1.6, fold_jit=0.35, lift=0.009, lift_half_deg=32.0, lift_from=0.4, curl=0.007, curl_band=0.022,
                  curl_half_deg=38.0, seed=7, skip_rx=r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_'):
    """r22 (verify-r16 #1, BLOCKING: in the crouch walk the aux jacket's front peplum read as "a stiff, flat, pointed
    wing ... a hard lid with a straight lower edge and a sharp tip"; the fix asked for "a curved drape, rounded corner,
    a fold or two, no flat triangular plane"). Below z_top (the peplum, from about the hinge down) over the front:
      - folds: soft vertical folds that open toward the hem (outward ridges only - the valleys stay on the cloth, so
        nothing moves in onto the skirt band under it), one every `fold_period_deg`, each its own depth (`fold_jit`),
        growing as t^fold_pow from nothing at z_top to `fold_amp` at the hem, over the front `fold_sector` (full / gone,
        degrees); the hem outline undulates instead of running as one straight edge
      - the front corner rounded: the hem rises by `lift` at the centre front (a cos^2 over +-lift_half_deg), the rows
        under `lift_from` of the peplum's depth closing up toward it, so in profile the front of the hem curves up into
        the front instead of meeting it at a corner
      - the hem's edge curled in by `curl` over its bottom `curl_band` across the front (+-curl_half_deg): a rolled edge
        that turns toward the lap, not a cut plate edge (only over the front, where the jacket hangs clear of the
        skirt; at the hips it lies 7-9 mm off it)
    The hem line is read before the pass (hem_fn); arm-weighted vertices (sleeves) are left alone. Returns verts moved."""
    import re as _re
    import random as _rnd
    from common import log
    rx = _re.compile(skip_rx)
    names = {g.index: g.name for g in o.vertex_groups}
    hem_at = hem_fn(o, cy)
    mw, mi = o.matrix_world, o.matrix_world.inverted()
    rng = _rnd.Random(seed)
    nfold = int(math.ceil(360.0 / fold_period_deg)) + 2
    famp = [1.0 + fold_jit * (2.0 * rng.random() - 1.0) for _ in range(nfold)]
    s0, s1 = fold_sector

    def smooth(x):
        x = max(0.0, min(1.0, x))
        return x * x * (3 - 2 * x)

    moved, worst_r, worst_z = 0, 0.0, 0.0
    for v in o.data.vertices:
        if any(rx.match(names.get(g.group, '')) and g.weight > 0.02 for g in v.groups):
            continue
        p = mw @ v.co
        if p.z >= z_top:
            continue
        r = math.hypot(p.x, p.y - cy)
        if r > 0.27 or r < 1e-6:
            continue
        a = math.atan2(p.x, -(p.y - cy))
        ad = abs(math.degrees(a))
        hz = hem_at(a)
        if z_top - hz < 0.02:
            continue
        t = max(0.0, min(1.0, (z_top - p.z) / (z_top - hz)))
        # folds: a soft ridge per period, its own depth (outward only)
        wsec = 1.0 - smooth((ad - s0) / max(1e-6, s1 - s0))
        u = (math.degrees(a) - fold_phase_deg) / fold_period_deg
        k = int(math.floor(u)) % nfold
        f = 0.5 - 0.5 * math.cos(2 * math.pi * (u - math.floor(u)))
        dr = fold_amp * famp[k] * wsec * (t ** fold_pow) * f
        # the hem's edge curled in toward the lap across the front
        wc = math.cos(0.5 * math.pi * min(1.0, ad / curl_half_deg)) ** 2
        dz_hem = p.z - hz
        if curl > 0 and dz_hem < curl_band:
            dr -= curl * wc * smooth(1.0 - dz_hem / curl_band) ** 2
        # the front corner rounded: the hem rises at the centre front, the rows over it closing up toward it
        wl = math.cos(0.5 * math.pi * min(1.0, ad / lift_half_deg)) ** 2
        dz = lift * wl * smooth((t - lift_from) / max(1e-6, 1.0 - lift_from))
        if abs(dr) < 1e-5 and dz < 1e-5:
            continue
        d = Vector((p.x, p.y - cy, 0.0)) / r
        q = Vector((0.0, cy, p.z + dz)) + d * (r + dr)
        v.co = mi @ q
        moved += 1; worst_r = max(worst_r, abs(dr)); worst_z = max(worst_z, dz)
    o.data.update()
    log(f'peplum soften: {o.name} {moved} verts under z {z_top:.3f} (folds {fold_amp * 1000:.0f} mm every {fold_period_deg:.0f} deg, '
        f'front hem up {lift * 1000:.0f} mm, edge curled {curl * 1000:.0f} mm; max |dr| {worst_r * 1000:.1f} mm, dz {worst_z * 1000:.1f} mm)')
    return moved


def short_hem_rim(o, z_max, cy, depth=0.003, lift=0.001, skip_rx=r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_'):
    """r19 (verify-r13 #5/#12: "the aux jacket's front peplum hem shows a crumpled, pale, ragged frill at the waist in the
    throw, the crouch walk and the idle - shredded fabric, not a fold"): the clean-edges rim of a shell folds its open
    border straight back onto the SKIN (shell.make_shell), and under a jacket that hangs 2-3 cm off the hips that strip
    ran 2-3 cm in under the hem - a pale band of long decimated triangles, its far row on the hips and its near row on
    the skirt rig, that the poses tore into a sawtooth. Below z_max the strip's far row (attribute 'rim_end') goes back to
    `depth` inside its hem edge (toward the body's axis at cy, `lift` up): a turned hem the cloth's own thickness deep,
    in the shadow under the edge, moving with it. Sleeve cuffs (arm-weighted) keep theirs. Returns the verts moved."""
    import re as _re
    import bmesh as _bm
    from common import log
    me = o.data
    ra = me.attributes.get('rim_end')
    if ra is None:
        return 0
    rx = _re.compile(skip_rx)
    names = {g.index: g.name for g in o.vertex_groups}
    arm = set()
    for v in me.vertices:
        if any(rx.match(names.get(g.group, '')) and g.weight > 0.02 for g in v.groups):
            arm.add(v.index)
    flag = [0.0] * len(me.vertices)
    ra.data.foreach_get('value', flag)
    bm = _bm.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    mw, mi = o.matrix_world, o.matrix_world.inverted()
    moved = 0
    for v in bm.verts:
        if flag[v.index] < 0.5 or v.index in arm:
            continue
        p = mw @ v.co
        if p.z > z_max:
            continue
        nb = [e.other_vert(v) for e in v.link_edges if flag[e.other_vert(v).index] < 0.5]
        if not nb:
            continue
        u = min(nb, key=lambda w_: (w_.co - v.co).length)
        pu = mw @ u.co
        inward = Vector((-pu.x, cy - pu.y, 0.0))
        if inward.length < 1e-6:
            continue
        inward.normalize()
        v.co = mi @ (pu + inward * depth + Vector((0.0, 0.0, lift)))
        moved += 1
    bm.to_mesh(me); bm.free(); me.update()
    log(f'short hem rim: {o.name} {moved} rim verts under z {z_max:.3f} turned in {depth * 1000:.1f} mm under the hem')
    return moved


def hang_strict(o, z_top, z_from, cy, bins=72, dz=0.004, skip_rx=r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_'):
    """r19 (verify-r13 #5: the aux jacket's front hem, a pale crumpled pouch at the waist): below the seat the jacket's
    shell had followed the body into the hollow between the thighs - its hem at the centre front 2-4 cm in behind the
    cloth 1 cm above it, a pouch curling in and down (hang_below moves each 10-degree cell by its OUTER surface's
    shortfall, so a hem rolled in under the cloth stayed rolled in). Below z_from every vertex goes out to the running
    maximum radius of the cloth above it at its own angle (72 bins): the hem hangs straight down from the cloth over it.
    Arm-weighted vertices (sleeves) are left alone. Returns the vertices moved."""
    import re as _re
    from common import log
    rx = _re.compile(skip_rx)
    names = {g.index: g.name for g in o.vertex_groups}
    mw, mi = o.matrix_world, o.matrix_world.inverted()
    pts = []
    for v in o.data.vertices:
        p = mw @ v.co
        if p.z > z_top:
            continue
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        if any(rx.match(k) and w > 0.02 for k, w in own.items()):
            continue
        a = math.atan2(p.x, -(p.y - cy)); r = math.hypot(p.x, p.y - cy)
        if r > 0.27:
            continue
        pts.append((v, p, a, r))
    if not pts:
        return 0
    zmin = min(p.z for _, p, _, _ in pts)
    nz = int((z_top - zmin) / dz) + 2
    bi = lambda a: int(round((a % (2 * math.pi)) / (2 * math.pi) * bins)) % bins
    zi = lambda z: max(0, min(nz - 1, int((z_top - z) / dz)))
    outer = [[0.0] * nz for _ in range(bins)]
    for _, p, a, r in pts:
        k, j = bi(a), zi(p.z)
        outer[k][j] = max(outer[k][j], r)
    want = [[0.0] * nz for _ in range(bins)]
    for k in range(bins):
        m = 0.0
        for j in range(nz):
            m = max(m, outer[k][j])
            want[k][j] = m
    moved, worst = 0, 0.0
    for v, p, a, r in pts:
        if p.z > z_from:
            continue
        k, j = bi(a), zi(p.z)
        # r21 (verify-r15 #1): the neighbour bins' cloth ABOVE the row too (their own row j held the hips' flare beside
        # the front: the hem's lowest row alone went out 6-9 mm past the cloth over it - a stiff lip at the front corners)
        _j1 = max(0, j - 1)
        w = max(want[k][_j1], want[(k - 1) % bins][_j1], want[(k + 1) % bins][_j1]) * 0.995
        if r < w - 0.001:
            d = Vector((p.x, p.y - cy, 0.0)).normalized()
            q = Vector((0.0, cy, p.z)) + d * w
            v.co = mi @ q; moved += 1; worst = max(worst, w - r)
    o.data.update()
    log(f'hang strict: {o.name} {moved} verts under z {z_from:.3f} out to the cloth above them (max {worst * 1000:.1f} mm)')
    return moved
