# build_char.py - character spec JSON -> <out>/<id>.glb (UAL skeleton, atlas, LOD0/1/2) + <id>.report.json
# usage: tools/bl.sh blender/build_char.py specs/<id>.json <out_dir> [--preview]
import sys, os, time, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import body, measure, shell, outfits, kit, headgear, skin, bake, geo
import numpy as np
import guest_hg, guest_outfits, guest_skin   # guests build group extensions (register on import)

import re as _re
HAND_BONES = _re.compile(r'^(hand|thumb|index|middle|ring|pinky)_')
LIMB_BONES = _re.compile(r'^(lowerarm|calf|foot|ball)_')


def _dominant_bones(obj, rig):
    """per vertex of obj: the deform bone (vertex group named after a rig bone) with the largest weight, or None"""
    bones = set(b.name for b in rig.data.bones)
    names = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        best, bw = None, 0.0
        for g in v.groups:
            n = names.get(g.group)
            if n in bones and g.weight > bw:
                best, bw = n, g.weight
        out.append(best)
    return out


def _verts_of_bones(obj, rig, rx):
    return [i for i, b in enumerate(_dominant_bones(obj, rig)) if b and rx.match(b)]


def _region_tris(obj, rig):
    """body triangles by region (hands, head, limbs, rest) from each face's dominant bone"""
    D = _dominant_bones(obj, rig)
    out = {'hands': 0, 'head': 0, 'limbs': 0, 'rest': 0}
    for p in obj.data.polygons:
        ds = [D[i] for i in p.vertices]
        d = max(sorted(set(ds), key=str), key=ds.count) or ''
        k = 'hands' if HAND_BONES.match(d) else 'head' if d in ('head', 'neck_01') else 'limbs' if LIMB_BONES.match(d) else 'rest'
        out[k] += len(p.vertices) - 2
    return out


a = args()
spec = json.load(open(a[0])); out_dir = os.path.abspath(a[1]); preview_on = '--preview' in a
os.makedirs(out_dir, exist_ok=True)
cid = spec['id']
BUDGET = spec.get('budget', {'lod0': 12000, 'lod1': 5000, 'lod2': 2000})
T0 = time.time()
shell.CLEAN_EDGES = bool(spec.get('clean_edges'))     # LIGHTS OUT guests: straight hems/V-cuts/collars (shell.py)
clean_scene()
h = body.calibrated_body(spec)
human, rig, parts = body.finalize_body(h, spec)
m, dom = measure.measure(human, rig, parts)
if spec.get('drape_chest'):   # r14 (verify-r9 #3/#4/#5): the front of the torso draped before any garment grows from it
    guest_outfits.drape_chest(human, m, dom, spec['drape_chest'])
ctx = shell.BodyCtx(human, rig, dom, m)
if spec.get('skirt_rig'):   # r8: skirts / coat skirts on spokes the runtime drives from the legs (skirt_rig.py)
    import skirt_rig
    ctx.skirt_rig = True
    skirt_rig.add_spokes(rig)
ctx.scalp_tint = spec.get('skin', {}).get('scalp_tint', 0.0)
ctx.temple_cut = (spec.get('hair') or {}).get('temple_cut') if spec.get('skin', {}).get('scalp_bare_temple') else None   # r12: no scalp tint on bare temples
skin.masks(ctx, parts)
skin.masks2(ctx, spec)
skin.tweak_skin_material(human, spec)
skin.tweak_skin_b(human, spec)
guest_skin.masks3(ctx, spec)
guest_skin.tweak_skin_g(human, spec)
guest_skin.masks4(ctx, spec)          # LIGHTS OUT: lip tint, healed scrapes
guest_skin.wrist_even(ctx, spec)      # r13: MakeHuman's lighter hand island evened to the forearm at the wrist seam
guest_skin.tweak_skin_4(human, spec)
guest_skin.face_paint(ctx, spec)        # r14: lash line, lids evened (no red rims), rouge
guest_skin.tweak_skin_5(human, spec)
guest_skin.eyes_g(parts, spec)        # LIGHTS OUT: iris texture, lifted sclera, eyes out of the AO
garments = outfits.build_outfit(ctx, spec['outfit'], spec.get('outfit_opts', {}))
kit_objs = kit.build_kit(ctx, garments, spec)
if spec.get('layers'):   # LIGHTS OUT (z-fighting): cloth clearance between garment layers, hidden under-layers removed
    import layers
    _lo = spec['layers'] if isinstance(spec['layers'], dict) else {}
    _parts = {o.name.split('.')[0]: o for o in list(garments) + list(kit_objs) if o is not None and o.type == 'MESH'}
    if getattr(ctx, 'skirt_rig', False) and 'outfit_skirt' in _parts and 'outfit_tunic' in _parts:
        # r8 (verify-r3 #11, the aux "blotch" by the buttons): the jacket's hips and the pocket flaps on them lie on the
        # skirt's waistband; weighted to the thighs they moved one way and the skirt (pelvis + spokes) the other, and the
        # skirt came through the jacket at its hem in the idle pose. Where they lie on the skirt they take its weights
        import skirt_rig
        _sk = _parts['outfit_skirt']
        _top = max((_sk.matrix_world @ v.co).z for v in _sk.data.vertices)
        # r9 (verify-r4 #3/#10): the jacket over the skirt's band takes the skirt's OWN weights at its own position
        # (skirt_rig.skirt_weights_at), blending back to its body weights over 5 cm above the skirt's top. r8 copied the
        # nearest skirt vertex's weights: up to half a segment of angle off, so in the walk the jacket's hips turned by
        # other angles than the skirt under them and the skirt came through in shards
        # r9b: fully on the skirt's weights down from the skirt's top (where the skirt is a rigid turn of its spokes)
        # r11 (verify-r6 #2, dark specks above the jacket's hem by the lowest button in the throw): the jacket's rows lie
        # 5 cm apart there, and the row just over the skirt's top (0.86) was already a fifth on the pelvis - the triangle
        # down to the next row lagged the spokes' shift by 15 % at the skirt's top edge, which then came out through it.
        # The jacket is fully on the spokes up to a row above the skirt's top and blends back over the 6 cm above that
        # The spokes it takes there are the spokes alone (the skirt's own pelvis blend starts at ITS top, which since the
        # r11 hem line lies only 4.5 cm over the jacket's hem: taken as is, the jacket's row just over the band was half
        # on the pelvis and the 7 cm triangle down to the hem bent away from the band under it); the jacket's blend back
        # to its own weights is the only one
        # (fully on the spokes up to just under the hinge - above it a spoke's turn moves cloth the other way - and at
        # least 2 cm over the band's top)
        _hz = skirt_rig.hinge(ctx.rig).z
        if _lo.get('ride_mode') == 'hinge':
            # r20 (verify-r14 #5: "a pale band with a sawtooth top" round the peplum in the idle, a shelf in the throw and
            # the crouch walk): r9-r19 kept the jacket on the spokes ALONE up to 8 cm over the hinge line. A spoke pivots
            # on the cloth AT the hinge, so turning out it moves the cloth under the hinge out and the cloth over it IN -
            # the jacket folded into a shelf on the hinge line in every pose the skirt flares (the idle's front spoke
            # stands 25 deg out). Now the jacket takes exactly the skirt's own weights at its position (pure pelvis over
            # the hinge + `skirt_above`, the skirt's pelvis -> spokes blend under it), so under the hinge it moves as the
            # skirt under it does and over the hinge it never moves in; over that it blends back to its own weights
            # (r20b: `ride_above` / `ride_ramp` give the jacket a softer pelvis -> spokes ramp than the skirt's own - a
            # peplum on the stiff ramp turned with the front spoke and its hem rose in a V; the skirt's band under it
            # follows the jacket (band_follow_jacket) and blends back to its own weights under the hem)
            _ab = _lo.get('ride_above', _sk.get('skirt_above', skirt_rig.ABOVE))
            _zf = _hz + _ab + _lo.get('ride_full_dz', 0.0)
            _rb = _lo.get('ride_blend', 0.04)
            _abv = _ab
            _bl = _lo.get('ride_ramp', _sk.get('skirt_blend', skirt_rig.BLEND))
        else:
            _zf = max(_top + _lo.get('ride_full_above', 0.02), _hz - 0.008)
            _rb = _lo.get('ride_blend', 0.06)   # r19: the aux jacket blends back over 9 cm (a 6 cm band sheared in the crouch)
            _abv = max(_sk.get('skirt_above', skirt_rig.ABOVE), _zf + _rb + skirt_rig.BLEND - _hz + 0.001)
            _bl = skirt_rig.BLEND
        if _lo.get('ride_mode') == 'peplum':
            # r21 (verify-r15 #1, BLOCKING: the peplum's front stood off the skirt in stiff pointed flaps in the crouch
            # walk): the jacket rides its own ring of bones `skirt_NN_p` pivoting on the jacket's cloth (skirt_rig
            # add_peplum / ride_peplum / pivot_peplum; the runtime turns them by as much of the skirt spokes' turn as
            # keeps the jacket clear of the skirt), with the r20 ramp; its pivots are set once the layer passes are done
            _ab = _lo.get('ride_above', 0.05)
            _zf = _hz + _ab
            _rb = _lo.get('ride_blend', 0.04)
            skirt_rig.add_peplum(ctx.rig)
            skirt_rig.ride_peplum(_parts['outfit_tunic'], ctx.rig, _sk.get('skirt_cy', 0.0), z_full=_zf, z_free=_zf + _rb,
                                  above=_ab, blend=_lo.get('ride_ramp', 0.12))
            _pq = _lo.get('peplum_q')
            if _pq:
                # r22 (verify-r16 #1, BLOCKING): the hem band rides a second ring of bones, `above_hem` over the jacket's
                # hem, that the runtime lets droop off the plate onto the skirt (skirt_rig.add_peplum_q / split_peplum_q)
                _jt = _parts['outfit_tunic']
                _zh = min((_jt.matrix_world @ v.co).z for v in _jt.data.vertices)
                ctx.peplum_zq = _zh + _pq.get('above_hem', 0.035)
                skirt_rig.add_peplum_q(ctx.rig, ctx.peplum_zq)
                skirt_rig.split_peplum_q(_jt, ctx.peplum_zq + _pq.get('ramp_up', 0.008), ctx.peplum_zq - _pq.get('ramp_down', 0.022))
        else:
            skirt_rig.ride_skirt(_parts['outfit_tunic'], ctx.rig, _sk.get('skirt_cy', 0.0), z_full=_zf, z_free=_zf + _rb,
                                 above=_abv, blend=_bl)
        # the buttons and flaps on the jacket ride on the jacket (its new weights), never half on the skirt's
        skirt_rig.follow_islands(_parts.get('outfit_details'), _parts['outfit_tunic'], below=_zf + _rb)
    if _lo.get('tuck', True):   # r8: hidden under-layers go in under the outer garment (before it is pushed out over them)
        layers.tuck(_parts, ctx.bvh, gap=_lo.get('gap', 0.0022))
    if 'outfit_details' in _parts and 'outfit_tunic' in _parts:
        _parts['outfit_details']['own_clearance'] = True   # reseated as whole pieces below, never vertex by vertex
    layers.clearance(_parts, gap=_lo.get('gap', 0.0022), reach=_lo.get('reach', 0.012))
    for _ou, _in in _lo.get('drape', ()):   # r14: a coarse outer shell's facets over a rounded under-piece (slacks over shoes)
        if _ou in _parts and _in in _parts:
            layers.drape(_parts[_ou], _parts[_in], gap=_lo.get('drape_gap', 0.0025), zmax=m['ankle_z'] + _lo.get('drape_above_ankle', 0.06))
    for _ch, _pa in (('outfit_details', 'outfit_tunic'),):   # r8: buttons back onto the jacket as whole pieces
        if _ch in _parts and _pa in _parts:
            layers.reseat(_parts[_ch], _parts[_pa])
    if getattr(ctx, 'skirt_rig', False) and 'outfit_skirt' in _parts and 'outfit_tunic' in _parts:
        # r11 (verify-r6 #2): the skirt's band under the jacket moves as the jacket over it does (the jacket's weights
        # straight out from each band vertex), once every layer pass has put both where they finally lie
        import skirt_rig, guest_outfits as _go
        _sk, _jk = _parts['outfit_skirt'], _parts['outfit_tunic']
        _cy = _sk.get('skirt_cy', 0.0)
        if _lo.get('ride_mode') == 'peplum':
            # r21: the peplum bones pivot on the jacket's cloth where the layer passes left it (the runtime keeps the
            # jacket clear of the skirt); the skirt keeps its own weights under the jacket's hem (band_follow below)
            skirt_rig.pivot_peplum(_jk, ctx.rig, _cy)
            if getattr(ctx, 'peplum_zq', None) is not None:
                skirt_rig.pivot_peplum_q(_jk, ctx.rig, _cy, ctx.peplum_zq)
            _bf = _lo.get('band_follow')
            if _bf:
                # r21b: and the skirt's band hidden under the jacket moves with the jacket again (the r11 rule) from
                # `lift` above the jacket's hem up, back on the skirt's spokes over `below` - on the spokes alone it
                # surfaced through the jacket wherever the two turned differently (a dark speck at the hips, 2 mm apart)
                _hf, _lift = _go.hem_fn(_jk, _cy), _bf.get('lift', 0.012)
                skirt_rig.band_follow_jacket(_sk, _jk, _cy, lambda a, _h=_hf, _l=_lift: _h(a) + _l, below=_bf.get('below', 0.01))
        else:
            skirt_rig.band_follow_jacket(_sk, _jk, _cy, _go.hem_fn(_jk, _cy), below=_lo.get('band_blend_below', 0.04))
    if os.environ.get('SHADOW_LAYERS_DEBUG'):
        bpy.ops.wm.save_as_mainfile(filepath=os.environ['SHADOW_LAYERS_DEBUG'], copy=True)
    if _lo.get('cull', True):
        layers.cull_covered(_parts, cover=_lo.get('cover', 0.10), margin=_lo.get('margin', 0.015))
if spec.get('crease_shade'):   # r13 (verify-r8): the crotch crease of the shorts never a pale flat sheet in the crawl
    import guest_outfits as _gof
    _gof.crease_shade(ctx, list(garments) + list(kit_objs), spec['crease_shade'])
hair = skin.hair_cap_b(ctx, spec)
fhair = skin.facial_hair(ctx, spec)
if fhair:
    kit_objs.append(fhair)
if spec.get('glasses'):
    kit_objs.append(kit.glasses(ctx))
if hair:
    parts['hair'] = hair        # headgear fit clears the hair as well as the scalp
hg, fit_rep = headgear.build_headgear(ctx, parts, spec)
_hf_ = None
if hg and spec.get('headgear', {}).get('tuck_body', False):
    import headfit as _HF0
    _hf_ = _HF0.HeadFit(ctx, parts)
if hg and hair and spec.get('headgear', {}).get('tuck_hair'):   # LIGHTS OUT: hair squashed under the headgear first
    import headfit as _HF
    _hf_ = _hf_ or _HF.HeadFit(ctx, parts)
    _ci_ = spec['headgear'].get('tuck_crown_inset')
    guest_hg.tuck_hair(hg, hair, _hf_, inset=spec['headgear'].get('tuck_inset', 0.004),
                       body=human if spec['headgear'].get('tuck_floor') else None, floor=spec['headgear'].get('tuck_floor', 0.0015),
                       crown_inset=_ci_, crown_z=(_hf_.crown + spec['headgear'].get('band_dz', -0.036) + spec['headgear'].get('tuck_crown_above', 0.018)) if _ci_ else None)
if hg and hair and spec.get('headgear', {}).get('trim_hair', True):
    import headfit as _HF
    _fit = _HF.HeadFit(ctx, parts)
    _kf = spec.get('headgear', {}).get('keep_fringe')
    guest_hg.trim_hair(hg, hair, _fit, margin=spec.get('headgear', {}).get('trim_margin', 0.04),
                       keep_front_below=(_fit.brow + fit_rep['front_edge_above_brow_m'] - 0.002) if _kf else None,
                       band=spec.get('headgear', {}).get('trim_band', 0.0))
if hg and hair and (spec.get('hair') or {}).get('front_waves'):   # r17: the civilian Lark's set front (verify-r11 #2)
    guest_skin.front_waves(ctx, spec, hair, hg)
    if (spec.get('hair') or {}).get('temple_rolls'):   # r18 (verify-r12 #2): the portrait's barrel curls at the temples
        guest_skin.temple_rolls(ctx, spec, hair, hg)
    if (spec.get('hair') or {}).get('soft_roll'):   # r19 (verify-r13 #3): the portrait's soft roll, not a scroll
        guest_skin.soft_roll(ctx, spec, hair, hg)
elif hg and hair and (spec.get('hair') or {}).get('fringe'):   # LIGHTS OUT: the curls the peak pushes onto the forehead
    if spec['hair']['fringe'].get('style') == 'tufts':   # r16: pillow locks with knife-thin rims and round ends (verify-r10 #2)
        guest_skin.fringe_tufts(ctx, spec, hair, hg)
    elif spec['hair']['fringe'].get('style') == 'sheet':
        guest_skin.fringe_sheet(ctx, spec, hair, hg)
    else:
        guest_skin.fringe_curls(ctx, spec, hair, hg)
_tb = (spec.get('headgear') or {}).get('tuck_band')
if hg and hair and _tb:   # r20: no hair tooth standing out past the band's lower edge (guest_hg.tuck_band)
    guest_hg.tuck_band(hg, hair, m['skull_center'][1], band=_tb.get('band', 0.004), inset=_tb.get('inset', 0.0015),
                       th_max=_tb.get('th_max', 80.0))
_puh = (spec.get('skin') or {}).get('press_under_hair')
if hair and _puh:
    # r17 (verify-r11 #2: "a pink skin fleck through the side hair at the temple"): the top of the ear stood 1-2 mm out
    # through the side hair. Every skin vertex over the ear's foot that lies outside the hair (the ray from the head's
    # centre meets the hair before it) is pressed `inset` under it - only skin the hair hides moves
    import headfit as _HF1
    _hf_ = _hf_ or _HF1.HeadFit(ctx, parts)
    _ztop_ = m.get('ear_top_z', _hf_.brow) + _puh.get('above_ear', 0.015)
    _pp_ = lambda co, _z=_ztop_, _x=_puh.get('xmin', 0.055): abs(co.x) > _x and co.z < _z   # the sides of the head, round the ears
    _np = guest_hg.tuck_hair(hair, human, _hf_, inset=_puh.get('inset', 0.0015), zmin=m.get('ear_bot_z', _hf_.brow - 0.06), pred=_pp_,
                             horizontal=bool(_puh.get('horizontal')))
    log(f'press under hair: {_np} skin verts pressed under the hair')
if hair and (spec.get('skin') or {}).get('scalp_under_hair'):   # r12: the scalp tint reaches under the whole shell
    skin.scalp_under_hair(ctx, [hair, hg], reach=spec['skin'].get('scalp_under_hair_reach', 0.022), near=spec['skin'].get('scalp_under_hair_near', 0.012))
if spec.get('cover_feet'):
    # r14 (verify-r9 #7: "a pale sliver at the trouser hem, a lace tip"): the skin of the feet and ankles under the
    # shoes and the trouser legs (or stockings) is never seen, but the faces near the hem and the shoe's opening survived
    # the garments' own cover tests and, collapsed with the rest, a few long ones poked out between the hem and the
    # upper as pale slivers. Everything of the lower leg below `cover_feet` (m) goes
    _cf = spec['cover_feet']
    _feet = [v.index for v in human.data.vertices if v.co.z < _cf and (ctx.dom[v.index] or '').startswith(('calf', 'foot', 'ball'))]
    ctx.covered.update(_feet)
    log(f'cover feet: {len(_feet)} skin verts below z {_cf} hidden by the shoes and the trouser legs')
shell.delete_covered(ctx)
bake.strip_helpers(human)
log('stage geometry', round(time.time() - T0, 1), 's')
if os.environ.get('SHADOW_GEO_ONLY'):   # quick look: the procedural-material geometry, before budget/bake/LODs
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, cid + '_geo.blend'))
    log('geo only: saved', cid + '_geo.blend', {o.name: tri_count(o) for o in bpy.data.objects if o.type == 'MESH'})
    sys.exit(0)

# ---------------- budget ----------------
opaque = [human] + garments + kit_objs + [o for o in (hair, parts.get('eyes')) if o]
if spec.get('lashes_mesh') == 'upper' and parts.get('lashes'):
    # r14 (verify-r9 #5: the Larks "read as a teenage boy"): the upper lashes as alpha cards (a 1940s mascara'd lash
    # line); MakeHuman's lower lashes read as heavy spiky rings at face zoom, so they go
    import bmesh as _bml
    _lo_ = parts['lashes']; _bl = _bml.new(); _bl.from_mesh(_lo_.data)
    _ez_ = m['eye_l'][2] - _lo_.matrix_world.translation.z
    _dl = [f for f in _bl.faces if f.calc_center_median().z < _ez_ - 0.0005]
    _bml.ops.delete(_bl, geom=_dl, context='FACES'); _bl.to_mesh(_lo_.data); _bl.free()
    log(f'lashes: {len(_dl)} lower-lash faces removed, upper lash cards kept')
alpha = [o for o in (parts.get('brows'), parts.get('lashes') if spec.get('lashes_mesh') else None) if o]
if parts.get('lashes') and not spec.get('lashes_mesh'):
    bpy.data.objects.remove(parts['lashes'], do_unlink=True)
rest = sum(tri_count(o) for o in opaque[1:]) + sum(tri_count(o) for o in alpha) + (tri_count(hg) if hg else 0)
body_target = max(spec.get('body_floor', 3800), BUDGET['lod0'] - rest - 150)
b0 = tri_count(human)
_pre_collapse = shell.surface_tree(human)   # r13b: the surface before the collapse (unfold_collapse)
if b0 > body_target and shell.CLEAN_EDGES:
    # LIGHTS OUT: the neck under and just above the collar line keeps its density. Decimated with the rest, its long
    # flat triangles bridged the hollow where the neck meets the chest and showed through Lark's stand collar as
    # brown (shadowed skin) triangles in the r6 close-ups.
    _keep = human.vertex_groups.new(name='_keep')
    _nbz = m['neck_base_z']
    _keep.add([v.index for v in human.data.vertices if _nbz - 0.015 < v.co.z < _nbz + 0.04], 1.0, 'REPLACE')
    # verify-r2: the face (chin to brow, in front of the ears) keeps more of its density too. Collapsed with the rest,
    # a triangle at Tonino's mouth corner folded over and caught the light as a pale wedge on his lip.
    if spec.get('keep_face', True):
        _ez, _yc = m['eye_l'][2], m['skull_center'][1]
        _keep.add([v.index for v in human.data.vertices if _ez - 0.095 < v.co.z < m['brow_top_z'] + 0.01 and v.co.y < _yc - 0.035
                   and abs(v.co.x) < 0.075], spec.get('keep_face_w', 0.7), 'REPLACE')
        # r9 (verify-r4 #6d/#11: Tonino's chin showed a pale triangular shard, his upper lip a vertical seam): the mouth and
        # the chin under it held harder - the band above stopped 9.5 cm under the eyes, above the chin
        _keep.add([v.index for v in human.data.vertices if _ez - spec.get('keep_chin_dz', 0.135) < v.co.z < _ez - 0.035
                   and v.co.y < _yc - 0.03 and abs(v.co.x) < 0.055], spec.get('keep_mouth', 0.9), 'REPLACE')
        # r7: the forehead up to the hairline too (collapsed, Lark's showed one long pale facet from her parting to her brows)
        _keep.add([v.index for v in human.data.vertices if m['brow_top_z'] + 0.01 <= v.co.z < m['brow_top_z'] + 0.05
                   and v.co.y < _yc - 0.045 and abs(v.co.x) < 0.06], 0.55, 'REPLACE')
        # r14 (verify-r9 #3: Tonino's mouth "lopsided and pinched, a pale bulge on the upper lip"; the eyes collapsed to
        # diamonds): the eye openings and the lips are the loops a face is read by - held whole (`keep_eyes`: within 2.6
        # cm of each eyeball centre, in front of it; `keep_lips`: the MakeHuman lips group and 1 cm round it)
        if spec.get('keep_eyes'):
            _eyes_c = [Vector(m['eye_l']), Vector(m['eye_r'])]
            _keep.add([v.index for v in human.data.vertices if v.co.y < _yc - 0.02
                       and min((v.co - e).length for e in _eyes_c) < spec.get('keep_eyes_r', 0.026)], spec['keep_eyes'], 'REPLACE')
        if spec.get('keep_lips'):
            _lips = measure.group_verts(human, 'lips')
            if _lips:
                from mathutils.kdtree import KDTree as _KD
                _kl = _KD(len(_lips))
                for i in _lips:
                    _kl.insert(human.data.vertices[i].co, i)
                _kl.balance()
                _keep.add([v.index for v in human.data.vertices if _kl.find(v.co)[2] < spec.get('keep_lips_r', 0.01)], spec['keep_lips'], 'REPLACE')
        # r14 (verify-r9 #7: a dark diagonal crease from under the ear to the collar on both Larks): the neck between the
        # collar band and the jaw went unheld and collapsed to a fan of 5-6 cm slivers, one folded over (dihedrals of
        # 100-118 deg) - the atlas bake's AO drew the fold as a crease. Held (`keep_neck`) so it keeps a plain surface
        if spec.get('keep_neck'):   # (never lowering a weight the face, mouth, eye or lip holds already gave)
            _kn, _gk = spec['keep_neck'], _keep.index
            _keep.add([v.index for v in human.data.vertices if _nbz + 0.04 <= v.co.z < _ez - 0.035
                       and ctx.dom[v.index] in ('neck_01', 'head', 'spine_03')
                       and max((g.weight for g in v.groups if g.group == _gk), default=0.0) < _kn], _kn, 'REPLACE')
        # r7: with the face held, the collapse took the ears instead (Tonino's rim folded into a spike behind the cap)
        _ears = measure.group_verts(human, 'ears')
        _kec = spec.get('keep_ears_covered') if (hair and _ears) else None
        if _ears and _kec:
            # r25 (verify-r19 #2/#7/#13: the Larks' lobes "hard 6-8-sided flat-shaded wedges below the hair"): the ear is
            # held whole (`keep_ears`, as Tonino's in r24) only where it is seen. Under the side hair the upper ear has
            # been pressed against the head (_press_ears) and is pressed again under the hair after the collapse - held
            # whole there, its folded rim came out through the side hair in spikes, so it keeps the r24 weight
            # (`keep_ears_covered.w`). Seen = the horizontal ray out from the head's axis at the vertex's height meets no
            # hair within `reach` m beyond it (the side view, the curls and the sheet's lower edge included); the covered
            # verts within `band` m of a seen one are held whole too, so the loops run on a little under the hair's edge
            from mathutils.kdtree import KDTree as _KDe
            _Me = human.matrix_world
            _tr_e = geo.bvh_of([hair])
            _yce = (_Me @ Vector((0.0, m['skull_center'][1], m['brow_top_z']))).y
            _seen, _cov_e, _We = [], [], {}
            for i in _ears:
                _w = _Me @ human.data.vertices[i].co
                _We[i] = _w
                _d = Vector((_w.x, _w.y - _yce, 0.0))
                if _d.length < 1e-6:
                    continue
                _d.normalize()
                _hit = _tr_e.ray_cast(_w + _d * 0.0003, _d, _kec.get('reach', 0.03))
                (_cov_e if _hit[0] is not None else _seen).append(i)
            # only the seen part that hangs together with the bottom of each ear (the lobe) counts: an ear vertex glimpsed
            # through a gap between two curls up in the pressed part, held whole among collapsed neighbours, drew a
            # fold of long triangles across the bowl of the ear
            _adj_e, _es0 = {}, set(_ears)
            for e_ in human.data.edges:
                a_, b_ = e_.vertices
                if a_ in _es0 and b_ in _es0:
                    _adj_e.setdefault(a_, []).append(b_); _adj_e.setdefault(b_, []).append(a_)
            _ss, _keep_seen = set(_seen), set()
            for _sgn in (1, -1):
                _side_seen = [i for i in _seen if _We[i].x * _sgn > 0]
                if not _side_seen:
                    continue
                _st = [min(_side_seen, key=lambda i_: _We[i_].z)]
                while _st:
                    i_ = _st.pop()
                    if i_ in _keep_seen:
                        continue
                    _keep_seen.add(i_)
                    _st += [j_ for j_ in _adj_e.get(i_, []) if j_ in _ss and j_ not in _keep_seen]
            _cov_e += [i for i in _seen if i not in _keep_seen]
            _seen = [i for i in _seen if i in _keep_seen]
            _kds = _KDe(max(1, len(_seen)))
            for i in _seen:
                _kds.insert(_We[i], i)
            _kds.balance()
            _bnd = _kec.get('band', 0.004)
            _whole = list(_seen) + [i for i in _cov_e if _seen and _kds.find(_We[i])[2] < _bnd]
            _ws = set(_whole)
            _keep.add(_whole, spec.get('keep_ears', 0.6), 'REPLACE')
            _keep.add([i for i in _ears if i not in _ws], _kec.get('w', 0.6), 'REPLACE')
            _ring_l = []
            if _kec.get('subdiv') and spec.get('keep_ears', 0.6) >= 1.0:
                # r26: the seen part and `subdiv_band` (m, default `band`) of the hidden part round it are marked for the
                # Loop subdivision after the collapse (shell.loop_subdivide_region); the rest of what is held whole stays
                # at MakeHuman's resolution (pressed flat under the hair, smoothed where it folded)
                _sbd = _kec.get('subdiv_band', _bnd)
                _srg = _kec.get('subdiv_ring', 0.0)
                if _srg > 0 and _seen:
                    # r26b: the head skin round the seen lobe (`subdiv_ring` m of a seen ear vertex) is held whole and goes
                    # into the patch too. Collapsed with the ring round the ears (keep_ear_ring_w), the skin the lobe hangs
                    # from was a strip of long slivers from the lobe's bottom up behind it to the hair: subdivided, the
                    # lobe's own rim rounded but its border with that strip stayed one straight edge down the back of the
                    # lobe, with a corner where it met the rim (earz run y280, idle y290)
                    _ring_l = [v.index for v in human.data.vertices
                               if v.index not in _es0 and _kds.find(_Me @ v.co)[2] < _srg]
                    _keep.add(_ring_l, 1.0, 'REPLACE')
                human.vertex_groups.new(name='_lobe').add(
                    list(_seen) + [i for i in _cov_e if _seen and _kds.find(_We[i])[2] < _sbd] + _ring_l, 1.0, 'REPLACE')
                if _kec.get('shell_skip'):
                    # r27: everything held whole round the seen lobes (the seen part, the band, the head-skin ring) - kept
                    # out of scalp_under_shell after the collapse (skin.scalp_under_shell `skip`)
                    human.vertex_groups.new(name='_lobe_whole').add(_whole + _ring_l, 1.0, 'REPLACE')
            if os.environ.get('SHADOW_LOBE_DEBUG'):   # (diagnosis: the classes, kept to the pre-subdivision dump)
                for _gn, _gl in (('_dbg_seen', list(_seen)), ('_dbg_whole', _whole), ('_dbg_ring', list(_ring_l))):
                    human.vertex_groups.new(name=_gn).add(_gl, 1.0, 'REPLACE')
            log(f'budget: ears - {len(_seen)} verts seen below/outside the hair, {len(_ws) - len(_seen)} more within '
                f'{_bnd * 1000:.0f} mm of them held at {spec.get("keep_ears", 0.6)}; {len(_ears) - len(_ws)} under the hair at {_kec.get("w", 0.6)}'
                + (f'; {len(_ring_l)} head-skin verts round the seen lobes held whole with them' if _ring_l else ''))
        elif _ears:
            _keep.add(list(_ears), spec.get('keep_ears', 0.6), 'REPLACE')
        if _ears:
            # r13c (the r13 ear close-ups: a silver strip down the front of each ear, Tonino's ear front notched dark):
            # the skin where the ear joins the head (tragus, the strip behind the cheek) belongs to neither the ear group
            # nor the face band (|x| < 7.5 cm), so the collapse took it into a few 2-4 cm2 triangles that folded over the
            # held ear - wound against their own vertex normals, they drew the flipped normal-map frame as foil. A ring
            # round the ears is held like the ears (never lowering a weight the face band already gave)
            from mathutils.kdtree import KDTree
            _er = spec.get('keep_ear_ring', 0.018)
            _kd = KDTree(len(_ears))
            for i in _ears:
                _kd.insert(human.data.vertices[i].co, i)
            _kd.balance()
            # (r24: `keep_ear_ring_w` - the ring's own weight; with the ears themselves held whole at 1.0 the ring at 1.0
            # too cost the limbs their triangles)
            _es, _ew, _ring, _gi = set(_ears), spec.get('keep_ear_ring_w', spec.get('keep_ears', 0.6)), [], _keep.index
            for v in human.data.vertices:
                if v.index in _es or _kd.find(v.co)[2] > _er:
                    continue
                if max((g.weight for g in v.groups if g.group == _gi), default=0.0) >= _ew:
                    continue
                _ring.append(v.index)
            if _ring:
                _keep.add(_ring, _ew, 'REPLACE')
            log(f'budget: {len(_ring)} verts round the ears held with them')
        log(f'budget: face + {len(_ears)} ear verts held in the body collapse')
        # r23 (verify-r17 #2/#12: "a gap behind the top of his left ear, between the hair and the ear, and the cap's beige
        # lining shows through it"): the scalp under the hair and the cap is what the collapse takes first - it went down
        # to a few big flat triangles whose chords sink 1-2 cm inside the skull. Where the hair's lower line notches up
        # (over the ears: `_hairline_taper` never pulls it down onto an ear) the eye looked past the hair's edge into that
        # hollow and out through the cap's lining. `keep_hairline_skin` {w, band, reach}: every head-skin vertex the hair
        # and the headgear leave uncovered (the ray out from the skull's centre meets neither within `reach` m), and the
        # covered ones within `band` m of one, are held at `w` (never lowering a weight already given): the skin keeps its
        # shape up under the hair's edge and the hollow begins well inside the cover
        _khs = spec.get('keep_hairline_skin')
        if _khs and (hair or hg):
            from mathutils.kdtree import KDTree as _KDh
            _tr_h = geo.bvh_of([x for x in (hair, hg) if x])   # (world space: the body object is not at identity)
            _Mh = human.matrix_world
            _C = _Mh @ Vector((0.0, _yc, m['brow_top_z'] - 0.02))
            _zlo = m.get('ear_bot_z', _ez - 0.05) - _khs.get('below_ear', 0.015)
            _head = [v for v in human.data.vertices if v.co.z > _zlo and ctx.dom[v.index] in ('head', 'neck_01')]
            _unc, _cov, _W = [], [], {}
            for v in _head:
                _w = _Mh @ v.co
                _W[v.index] = _w
                _d = (_w - _C)
                if _d.length < 1e-6:
                    continue
                _d.normalize()
                _hit = _tr_h.ray_cast(_w + _d * 0.0005, _d, _khs.get('reach', 0.03))
                (_cov if _hit[0] is not None else _unc).append(v)
            def _kd_of(vs_):
                k_ = _KDh(max(1, len(vs_)))
                for v_ in vs_:
                    k_.insert(_W[v_.index], v_.index)
                k_.balance()
                return k_
            _kdu, _kdc = _kd_of(_unc), _kd_of(_cov)
            _wh, _bh, _bo, _gi2 = _khs.get('w', 0.6), _khs.get('band', 0.015), _khs.get('band_out', 0.01), _keep.index
            # the band along the cover's edge: covered verts within `band` of the uncovered skin (under the hair's edge)
            # and uncovered ones within `band_out` of the cover (the skin just outside it - over the ears, at the nape)
            # (under the cover the hold fades out over the band - a held band meeting the free scalp in one row folded the
            # skin sharply there, under the hair)
            _band = ([(v, _wh * max(0.0, 1.0 - _kdu.find(_W[v.index])[2] / _bh) ** _khs.get('fade', 0.5))
                      for v in _cov if _unc and _kdu.find(_W[v.index])[2] < _bh]
                     + [(v, _wh) for v in _unc if _cov and _kdc.find(_W[v.index])[2] < _bo])
            # the rest of the scalp under the cover is held lightly (`scalp_w`): free, the collapse took it down to a
            # pyramid of a few triangles whose sides ran 3-4 cm inside the skull (radius 32-48 mm above the ears, the
            # cap's band at 72-98 mm) - a hollow anything seen past the hair's edge opened onto
            _sw, _sr = _khs.get('scalp_w', 0.0), _khs.get('scalp_reach', 1.0)
            if _sw > 0:   # (within `scalp_reach` m of the uncovered skin: the crown under the cap is never seen)
                _band += [(v, _sw) for v in _cov if _unc and _kdu.find(_W[v.index])[2] < _sr]
            _held, _seen = [], set()
            for v, w_ in sorted(_band, key=lambda t: -t[1]):
                if v.index in _seen:
                    continue
                _seen.add(v.index)
                if w_ > 0.02 and max((g.weight for g in v.groups if g.group == _gi2), default=0.0) < w_:
                    _keep.add([v.index], w_, 'REPLACE')
                    _held.append(v.index)
            log(f'budget: hairline skin - {len(_unc)} head verts uncovered, {len(_cov)} under the hair / headgear; '
                f'{len(_held)} held at {_wh} ({_bh * 1000:.0f} mm under the cover\'s edge, {_bo * 1000:.0f} mm outside it)')
    # r8 (verify-r3): the hands and the bare limbs keep their density as well. With only the face and the ears held, the
    # collapse took everything else it could reach: r7's hands fell from ~1 200 triangles (r6: closed fists) to ~65 and
    # read as crumpled paper, and Tonino's bare shins from ~480 to ~170. The scalp under the hair and the headgear stays
    # unheld: it is what the collapse takes first.
    _hk = spec.get('keep_hands', 0.75)
    if _hk:
        _hv = _verts_of_bones(human, rig, HAND_BONES)
        _keep.add(_hv, _hk, 'REPLACE')
        _lv = _verts_of_bones(human, rig, LIMB_BONES)
        _keep.add(_lv, spec.get('keep_limbs', 0.4), 'REPLACE')
        log(f'budget: {len(_hv)} hand verts held at {_hk}, {len(_lv)} bare-limb verts at {spec.get("keep_limbs", 0.4)}')
        # r18 (Tonino's wrist in the idle: a pale diagonal fold across the back of the wrist once his hands were held at
        # 0.9 for rounder fingertips - the dense hand met the forearm held at 0.4 across a single row, and the collapse
        # joined the two with 3 cm slivers that turned over when the wrist bent): the forearm next to the hand is held
        # on a ramp, from `keep_wrist.w` at the wrist down to the limb weight `keep_wrist.r` (m) up the forearm
        if spec.get('keep_wrist') and _hv:
            from mathutils.kdtree import KDTree
            _kw, _kl0 = spec['keep_wrist'], spec.get('keep_limbs', 0.4)
            _wr, _ww = _kw.get('r', 0.04), _kw.get('w', _hk)
            _kdh = KDTree(len(_hv))
            for i in _hv:
                _kdh.insert(human.data.vertices[i].co, i)
            _kdh.balance()
            _nw = 0
            for i in _verts_of_bones(human, rig, _re.compile(r'^lowerarm_')):
                d = _kdh.find(human.data.vertices[i].co)[2]
                if d < _wr:
                    _keep.add([i], _kl0 + (_ww - _kl0) * (1.0 - d / _wr) ** _kw.get('pow', 1.0), 'REPLACE')
                    _nw += 1
            log(f'budget: {_nw} forearm verts held on a ramp {_ww} -> {_kl0} over {_wr * 100:.1f} cm from the hand')
        # r12b (the r12 z-fight sweep: Tonino's bare knee folded over itself in the walk - his skin from the knee up to the
        # shorts' hem is thigh-weighted, so it went unheld and collapsed to a few long triangles meeting the held calf at the
        # crease): bare thighs (the covered ones are gone by now) held as well where a spec asks
        if spec.get('keep_thighs'):
            _tv = _verts_of_bones(human, rig, _re.compile(r'^thigh_'))
            _keep.add(_tv, spec['keep_thighs'], 'REPLACE')
            log(f'budget: {len(_tv)} bare-thigh verts held at {spec["keep_thighs"]}')
    # r18b (the r12 review's minor, Tonino's fists: seen from the side and from behind on his hips, the curled fingertips
    # read as faceted crystals, and holding the hands at 0.9 in this collapse left them so - a fingertip's short edges
    # were the cheap ones, the hold's penalty growing with an edge's length, and the fingers went down to three- and
    # four-sided rings): with `hand_tris` the hands are locked here (keep_hands 1.0: a vertex at weight 1 is never
    # collapsed) and the rest of the body comes down to what it would have kept anyway; then the hands get a collapse of
    # their own, everything else locked - among themselves the flat palm and back of the hand go first and the fingers
    # keep their rings
    _ht = spec.get('hand_tris') if _hk else None
    _rh0 = _region_tris(human, rig)['hands'] if _ht else 0
    _hx = max(0, _rh0 - _ht) if _ht else 0
    shell.decimate(human, body_target + _hx, vgroup='_keep', invert=True, factor=8.0, symmetry=bool(spec.get('collapse_symmetry')))
    human.vertex_groups.remove(human.vertex_groups['_keep'])   # by name: the apply leaves the old reference stale
    if _hx:
        _rh1 = _region_tris(human, rig)['hands']
        _hfree = human.vertex_groups.new(name='_handfree')
        _hfree.add(list(range(len(human.data.vertices))), 1.0, 'REPLACE')
        _hfree.add(_verts_of_bones(human, rig, HAND_BONES), 0.0, 'REPLACE')
        _t1 = tri_count(human)
        shell.decimate(human, _t1 - (_rh1 - _ht), vgroup='_handfree', invert=True, factor=1.0,
                       symmetry=bool(spec.get('collapse_symmetry')))
        human.vertex_groups.remove(human.vertex_groups['_handfree'])
        log(f'budget: the hands collapsed on their own after the body, {_rh1} -> {_region_tris(human, rig)["hands"]} tris '
            f'(hand_tris {_ht}; body {_t1} -> {tri_count(human)})')
elif b0 > body_target:
    shell.decimate(human, body_target)
log(f'budget: body {b0} -> {tri_count(human)}, rest {rest}')
if hg and spec.get('headgear', {}).get('tuck_body', False):
    # r17 (the r17 aux: a pink scalp triangle out through the top of the garrison cap): the body's collapse closed the hole
    # left where the skin under the cap was removed with a vertex 2 cm up off the skull, out through the cap's crown. Any
    # body vertex over the brow that ends outside the headgear goes back `tuck_body_inset` under it (along the ray from
    # the head's centre, as tuck_hair); the skin under a cap is never seen
    _bf = _hf_   # measured before the collapse (HeadFit indexes the body's original vertices)
    _nb = guest_hg.tuck_hair(hg, human, _bf, inset=spec['headgear'].get('tuck_body_inset', 0.004), zmin=_bf.brow + 0.03)
    log(f'tuck body: {_nb} skin verts pressed back under the headgear after the collapse')
if hair and _puh and _hf_ is not None and _puh.get('after', True):
    _np2 = guest_hg.tuck_hair(hair, human, _hf_, inset=_puh.get('inset', 0.0015), zmin=m.get('ear_bot_z', _hf_.brow - 0.06), pred=_pp_,
                              horizontal=bool(_puh.get('horizontal')))
    log(f'press under hair (after the collapse): {_np2} skin verts')
if hair and (spec.get('skin') or {}).get('scalp_under_shell'):   # r12: no decimated scalp triangle out through the shell
    _sk_ = None
    if human.vertex_groups.get('_lobe_whole') is not None:
        _glw = human.vertex_groups['_lobe_whole'].index
        _sk_ = {v.index for v in human.data.vertices if any(g.group == _glw and g.weight > 0.5 for g in v.groups)}
    skin.scalp_under_shell(ctx, hair, clear=spec['skin'].get('scalp_under_shell_clear', 0.0025),
                           facing=spec['skin'].get('scalp_under_shell_facing'), skip=_sk_)
if b0 > body_target and spec.get('unfold_collapse', True):
    # r13b (Tonino's left ear: a crumpled silver patch in the concha at face zoom): the collapse turns a few triangles of
    # the tight folds (the ear's bowl) over - wound against the surface they stand for, they took the flipped normal-map
    # frame and caught the light like foil. Every body triangle facing against the pre-collapse surface nearest to it is
    # wound back (r13c: after the scalp is pressed under the hair shell, which can fold the top of an ear too)
    _n_unfold = shell.unfold_collapse(human, _pre_collapse)
    log(f'budget: {_n_unfold} collapsed triangles wound back to face out')
if b0 > body_target and spec.get('relax_folds'):
    # r14 (verify-r9 #7): any sharp fold the collapse left on the skin of the neck and face (an edge whose two faces
    # turn more than `max_deg` from each other, where the source surface is smooth) is relaxed onto the pre-collapse
    # surface; the remaining worst dihedral is logged
    _rf = spec['relax_folds']
    # (the band runs from under the collar up to below the nose: the ears and the lips keep their own sharp rims)
    _skip = set(measure.group_verts(human, 'ears')) | set(measure.group_verts(human, 'lips'))
    _nr, _worst = shell.relax_folds(human, _pre_collapse, zmin=m['neck_base_z'] - 0.02, zmax=m['eye_l'][2] - _rf.get('below_eyes', 0.065),
                                    max_deg=_rf.get('max_deg', 50.0), iters=_rf.get('iters', 6), skip=_skip)
    log(f'budget: relaxed {_nr} skin verts on sharp folds (worst dihedral left {_worst:.1f} deg)')
    _tr = _rf.get('temples')
    if _tr and m.get('ear_bot_z') is not None and m.get('ear_top_z') is not None:
        # r22 (verify-r16 #4: Tonino's "pale bluish streak at the ear root at y120"): the collapse left a sharp vertical
        # fold in the skin just in front of each ear, above the face band's top (4.5 cm under the eyes), and its far
        # face caught the light as a pale streak from the hair's edge down the ear's root. The same relaxation over the
        # ears' height, on the sides of the head only (|x| > min_x); the ears themselves still keep their rims
        _mx = _tr.get('min_x', 0.045)
        # r23 (verify-r17 #1/#9/#16, REGRESSION: "a pale, scar-like streak running down from the outer corner of each
        # eye"): |x| > 4.5 cm alone reached forward to the eye's outer corner (|x| 4.5 cm, 7 cm in front of the ear) and
        # relaxed the cheek there half way - a ridge where the relaxed verts met the held eye ring, lit as a white line.
        # `ahead` (m): only the skin at most this far in front of the ear's centre is relaxed (the ear root's fold lies
        # 1.5-4 cm in front of it), and nothing within `eye_clear` (m) of an eyeball's centre
        _ya = m.get('ear_y', 0.0) - _tr.get('ahead', 1.0)
        _ecs = [Vector(m['eye_l']), Vector(m['eye_r'])] if m.get('eye_l') else []
        _ecl = _tr.get('eye_clear', 0.0)
        _nt, _wt = shell.relax_folds(human, _pre_collapse, zmin=m['ear_bot_z'] - _tr.get('below', 0.01),
                                     zmax=m['ear_top_z'] + _tr.get('above', 0.03), max_deg=_tr.get('max_deg', 35.0),
                                     iters=_tr.get('iters', 8), skip=_skip,
                                     keep=lambda co: abs(co.x) > _mx and co.y > _ya
                                     and all((co - e_).length > _ecl for e_ in _ecs))
        log(f'budget: relaxed {_nt} skin verts on sharp folds round the ears (worst dihedral left {_wt:.1f} deg)')
if (spec.get('outfit_opts') or {}).get('watch_refit'):
    # r19 (verify-r13 #7): the strap laid again on the collapsed wrist and given its weights (kit_g.refit_watch)
    import kit_g as _kg
    _wr = spec['outfit_opts']['watch_refit']
    _kg.refit_watch(ctx, kit_objs, human, lift=_wr.get('lift', 0.0009), thick=_wr.get('thick', 0.0015))
if human.vertex_groups.get('_lobe') is not None:
    # r26 (verify-r20 #1: the civilian Lark's right lobe at close ear zoom "still has a polygon outline - 5 or 6 straight
    # segments, a pointed vertex at the bottom, flat lighter facets on the upper-left plane"; the aux's the same pointed
    # bottom, milder): held whole, the lobe kept MakeHuman's own resolution - about six edges round its rim, one vertex
    # at the bottom where the rim turns ~60 deg - and at the close ear zoom (8 cm across 1 200 px) each edge is a straight
    # 2-3 mm segment and each face a flat facet. The part of each ear seen below the hair, `subdiv_band` of the hidden
    # part round it and `subdiv_ring` of the head skin round the seen lobe (`_lobe`) are Loop-subdivided
    # `keep_ears_covered.subdiv` times: the rim becomes a smooth curve of 4^levels times the faces, the bottom vertex is
    # eased into the curve, the facets into one rounded surface, and the lobe hangs from the head in a soft curve instead
    # of one straight edge down its back. The border of the patch (out on the head skin, and under the hair) does not move.
    _lv = (spec.get('keep_ears_covered') or {}).get('subdiv', 0)
    if os.environ.get('SHADOW_LOBE_DEBUG'):   # (diagnosis: the body and the hair just before the subdivision, and `m`)
        _dd = os.environ['SHADOW_LOBE_DEBUG']; os.makedirs(_dd, exist_ok=True)
        save_json(os.path.join(_dd, cid + '_m.json'), {k: (list(v) if hasattr(v, '__len__') and not isinstance(v, str) else v)
                                                        for k, v in m.items()})
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(_dd, cid + '_prelobe.blend'), copy=True)
        for _gn in ('_dbg_seen', '_dbg_whole', '_dbg_ring'):
            if human.vertex_groups.get(_gn) is not None:
                human.vertex_groups.remove(human.vertex_groups[_gn])
    _t0l = tri_count(human)
    _lf0, _lf1 = shell.loop_subdivide_region(human, '_lobe', levels=_lv, ramp=spec['keep_ears_covered'].get('subdiv_ramp', 0.0),
                                             face_attr='_lobe_patch' if os.environ.get('SHADOW_LOBE_DEBUG') else None)
    human.vertex_groups.remove(human.vertex_groups['_lobe'])
    if human.vertex_groups.get('_lobe_whole') is not None:
        human.vertex_groups.remove(human.vertex_groups['_lobe_whole'])
    log(f'budget: ear lobes Loop-subdivided x{_lv}: {_lf0} -> {_lf1} faces held whole (body {_t0l} -> {tri_count(human)} tris)')
    if hair and _puh and _hf_ is not None:
        # (after every other post-collapse step - the presses, the unfold, the relaxation - so the patch keeps its smooth
        # surface; the band under the hair's edge is pressed once more where the smoothing eased it out past the hair)
        _np3 = guest_hg.tuck_hair(hair, human, _hf_, inset=_puh.get('inset', 0.0015), zmin=m.get('ear_bot_z', _hf_.brow - 0.06),
                                  pred=_pp_, horizontal=bool(_puh.get('horizontal')))
        log(f'press under hair (after the lobe subdivision): {_np3} skin verts')
_rt = _region_tris(human, rig)
log('budget: body tris by region', _rt)
if shell.CLEAN_EDGES and _rt.get('hands', 0) < spec.get('min_hand_tris', 700):   # r7's crumpled hands, never again unnoticed
    raise SystemExit(f'budget: the hands kept only {_rt.get("hands", 0)} triangles (min {spec.get("min_hand_tris", 700)})')
if os.environ.get('SHADOW_BUDGET_ONLY'):   # quick look at the decimated body (no bake, no LODs, no export)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, cid + '_budget.blend'))
    log('budget only: saved', cid + '_budget.blend')
    sys.exit(0)
parts_tris = {o.name: tri_count(o) for o in opaque + alpha + ([hg] if hg else [])}

# ---------------- join + atlas ----------------
if hg:
    g = hg.vertex_groups.new(name='is_hg'); g.add(list(range(len(hg.data.vertices))), 1.0, 'REPLACE')
main_objs = opaque + ([hg] if hg else [])
_legend = bake.tag_parts(main_objs)   # r9 diagnostics: which part every atlas texel belongs to (<id>_parts.png, not shipped)
lod0 = bake.join(main_objs, 'LOD0')
lod0['neck_z'] = m['neck_base_z']
bake.atlas_uv(lod0, eye_boost=(spec.get('eyes') or {}).get('atlas_boost', 1.0), hair_boost=(spec.get('atlas') or {}).get('hair_boost', 1.0),
              waves_boost=(spec.get('atlas') or {}).get('waves_boost', 1.0), margin=(spec.get('atlas') or {}).get('pack_margin', 0.003),
              snap_tiny=(spec.get('atlas') or {}).get('snap_tiny'))
bake.part_map(lod0, _legend, out_dir, cid)
# headgear goes back to its own mesh (hideable: dead bodies, disguises) but shares the atlas
A, N, O = bake.bake_atlas(lod0, out_dir, cid, size=spec.get('bake_size', 2048), out_size=spec.get('atlas_size', 1024),
                          margin=(spec.get('atlas') or {}).get('bake_margin', 6),
                          samples_ao=(spec.get('atlas') or {}).get('ao_samples', 24),
                          jpeg=(spec.get('atlas') or {}).get('jpeg'))
amat = bake.atlas_material(cid + '_atlas', A, N, O)
bake.finalize_atlas_mesh(lod0, amat, solid=bool(spec.get('solid_kit')),   # r13b: closed kit islands drop their back faces at run time
                         rim_back=bool(spec.get('rim_back')))                 # r14: so do the garments' rim strips (spec rim_back)
if hg:   # headgear back to its own mesh (hideable: dead bodies, disguises) but sharing the atlas material
    activate(lod0)
    gi = lod0.vertex_groups['is_hg'].index
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for v in lod0.data.vertices:
        v.select = any(g.group == gi and g.weight > 0.5 for g in v.groups)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    hg = [o for o in bpy.context.selected_objects if o is not lod0][0]
    hg.name = 'headgear'
    for o in (lod0, hg):
        o.vertex_groups.remove(o.vertex_groups['is_hg'])
log('stage atlas', round(time.time() - T0, 1), 's')

# ---------------- alpha parts (brows, lashes): small combined RGBA atlas ----------------
if alpha:
    ims = []
    for o in alpha:
        mt = o.data.materials[0]
        im = next((n.image for n in mt.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'diffuse' in n.image.name.lower()), None)
        im = im or next((n.image for n in mt.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image), None)
        ims.append(im)
    S = 256
    canvas = np.zeros((S, S * len(alpha), 4), np.float32)
    for k, (o, im) in enumerate(zip(alpha, ims)):
        im.scale(S, S)
        px = np.array(im.pixels[:], np.float32).reshape(S, S, 4)
        if o is parts.get('brows'):
            col = np.array(lin_c := [c ** 2.2 for c in spec.get('brows', {}).get('color', (0.12, 0.09, 0.06))], np.float32)
            px[..., :3] = col
        canvas[:, k * S:(k + 1) * S] = px
        uv = o.data.uv_layers.active
        for l in uv.data:
            l.uv = ((l.uv.x % 1.0 + k) / len(alpha), l.uv.y)
    ai = bpy.data.images.new(cid + '_alpha', S * len(alpha), S, alpha=True)
    ai.pixels[:] = canvas.ravel()
    ai.filepath_raw = os.path.join(out_dir, cid + '_alpha.png'); ai.file_format = 'PNG'; ai.save()
    am = bpy.data.materials.new(cid + '_alpha')
    am.use_nodes = True
    nt = am.node_tree; p = nt.nodes['Principled BSDF']
    tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = ai
    nt.links.new(tx.outputs['Color'], p.inputs['Base Color']); nt.links.new(tx.outputs['Alpha'], p.inputs['Alpha'])
    p.inputs['Roughness'].default_value = 0.8
    am.blend_method = 'CLIP'; am.alpha_threshold = 0.4
    for o in alpha:
        o.data.materials.clear(); o.data.materials.append(am)
    lod0a = bake.join(alpha, 'LOD0_alpha')
    for n in [uv.name for uv in lod0a.data.uv_layers][1:]:
        lod0a.data.uv_layers.remove(lod0a.data.uv_layers[n])

# ---------------- LODs ----------------
lod1 = bake.make_lod(lod0, 'LOD1', BUDGET['lod1'])
lod2 = bake.make_lod(lod0, 'LOD2', BUDGET['lod2'])
tris = {o.name: tri_count(o) for o in bpy.data.objects if o.type == 'MESH'}
log('LOD tris', tris)

# ---------------- report + export + rebind ----------------
report = {'id': cid, 'height_m': m['height'], 'tris': tris, 'parts_tris_before_join': parts_tris, 'headgear_fit': fit_rep,
          'measure': {k: m[k] for k in ('height', 'crotch_z', 'belt_z', 'knee_z', 'brow_top_z', 'eye_top_z', 'crown_z', 'neck_base_z')},
          'spec': spec, 'build_s': round(time.time() - T0, 1)}
save_json(os.path.join(out_dir, cid + '.report.json'), report)
extras = {'id': cid, 'heightM': m['height'], 'headgear': fit_rep, 'lods': ['LOD0', 'LOD1', 'LOD2'], 'parts': ['LOD0', 'LOD0_alpha', 'LOD1', 'LOD2', 'headgear'],
          'eyeL': m['eye_l'], 'eyeR': m['eye_r'], 'browZ': m['brow_top_z']}
save_json(os.path.join(out_dir, cid + '.extras.json'), extras)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, cid + '.blend'))
import export_raw
raw = os.path.join(out_dir, cid + '.raw.glb')
export_raw.export_raw(raw)
r = subprocess.run(['python3', os.path.join(PIPE, 'tools', 'rebind.py'), raw, os.path.join(out_dir, cid + '.glb'),
                    '--extras', os.path.join(out_dir, cid + '.extras.json')], capture_output=True, text=True)
log('rebind:', r.stdout.strip(), r.stderr.strip()[-500:])
log('DONE', cid, round(time.time() - T0, 1), 's')
