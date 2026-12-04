# skirt_rig.py - LIGHTS OUT guests (verify-r3): skirts and coat skirts on a ring of "spoke" bones the runtime drives
# from the legs (src/art/characters/guests/skirt-rig.js).
#
# Linear blend skinning cannot keep one closed skirt outside two legs that scissor: weighted to both thighs, its front
# centre stays between them while the leading thigh comes through it, and weighted to the nearer thigh it splits into
# two halves that tear apart at the centre front and back (r7: Lark's trailing leg out through the front of her coat,
# the aux skirt's hem torn into shards with skin showing under it). A real skirt is pushed: its front by the more
# forward thigh, its back by the more backward one, its sides by the leg beside them. That is a max / min of the two
# legs, which bones driven at run time give and weights cannot.
#
# The rig: SPOKES bones `skirt_00` .. `skirt_11` under the pelvis, all with their head on the hinge (the middle of the
# hip joints) and pointing down. Spoke k stands for the cloth at angle 360 k / SPOKES round the body (0 = front, 90 =
# her left). Below the hinge line the skirt is weighted to the two spokes either side of each vertex's angle (linear in
# angle), above it to the pelvis, with a short blend between. Kit lying on the skirt (pockets, the coat's front edge, a
# bag hanging over it) takes the skirt's weights where it lies, so it rides on the cloth.
import math
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree
from common import *

SPOKES = 12
NAME = 'skirt_%02d'
# r10 (verify-r5 #6/#23: in crouch_walk, crawl and the fall of die the skirts stood out as rigid discs and cones - a
# spoke is one straight bone from the hip to the hem, so whatever it turned by, the whole panel went with it): each
# spoke has a LOWER bone `skirt_NN_b` from a knee line part way down (KNEE_FRAC of the skirt's depth) to the hem. The
# runtime turns the upper bone with the legs and hangs the lower one under gravity (and both out of the legs and off
# the ground), so a panel lies on the thigh and drops from it instead of standing out in the air.
NAME_B = 'skirt_%02d_b'
KNEE_FRAC, KNEE_BLEND = 0.55, 0.05       # the knee line at 55 % of the skirt's depth under the hinge; +-5 cm blend


def hinge(rig):
    """the hinge point (Blender rest coords): middle of the two hip joints"""
    b = rig.data.bones
    return (b['thigh_l'].head_local + b['thigh_r'].head_local) / 2


def add_spokes(rig, n=SPOKES):
    """the spoke bones under the pelvis (deforming; the glTF export keeps them, rebind.py carries them over)"""
    H = hinge(rig)
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    pel = eb['pelvis']
    for k in range(n):
        for nm, z0 in ((NAME % k, 0.0), (NAME_B % k, -0.2)):   # (the lower spokes' heads move to the knee line later)
            b = eb.get(nm) or eb.new(nm)
            b.head = H + Vector((0, 0, z0))
            b.tail = b.head + Vector((0, 0, -0.25))
            b.roll = 0.0
            b.parent = pel
            b.use_connect = False
            b.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: {n} upper + {n} lower spokes at the hinge {tuple(round(x, 3) for x in H)}')
    return H


FRONT_SNAP = math.radians(12.0)


def spoke_weights(a, n=SPOKES, snap=FRONT_SNAP):
    """[(bone, weight)] of the two spokes either side of angle a (radians, 0 = front, + = her left).
    r10b (the throw's release: the coat's front opening gaped in a dark wedge under the belt - its two overlapping
    edges, at +-6 deg, took a fifth of the spokes at +-30 deg, and a knee pushing both of those out along their own
    directions pulled the edges apart sideways): within `snap` of the front the cloth follows the front spoke alone, so
    the overlap moves as one piece; the blend to the neighbours runs over the rest of the segment"""
    f = (a / (2 * math.pi)) % 1.0 * n
    k0 = int(math.floor(f)) % n
    k1 = (k0 + 1) % n
    w1 = f - math.floor(f)
    seg = 2 * math.pi / n
    if snap > 0 and k0 == 0 and w1 * seg < snap:                 # just left of the front
        w1 = 0.0
    elif snap > 0 and k0 == 0:
        w1 = (w1 * seg - snap) / (seg - snap)
    elif snap > 0 and k1 == 0 and (1 - w1) * seg < snap:         # just right of it
        w1 = 1.0
    elif snap > 0 and k1 == 0:
        w1 = w1 * seg / (seg - snap)
    return [(NAME % k0, 1.0 - w1), (NAME % k1, w1)]


def angle_of(co, cy):
    """angle round the body of a point (Blender coords: x = her left, -y = front)"""
    return math.atan2(co.x, -(co.y - cy))


BLEND, ABOVE = 0.05, 0.015               # the pelvis -> spokes blend under the hinge line (weight_skirt / skirt_weights_at)


def knee_depth(rig):
    """depth of the lower spokes' pivot line under the hinge (set by weight_skirt from the skirt's own depth), or None"""
    v = rig.get('skirt_knee') if rig is not None else None
    return float(v) if v else None


def skirt_weights_at(co, rig, cy, blend=BLEND, above=ABOVE, n=SPOKES, H=None):
    """the skirt's weights as a function of position (world co): pure pelvis above the hinge line (+above), the two
    spokes either side of the point's angle below it, smoothly blended over `blend`. Everything that lies on a skirt
    takes these same weights at its own position (r9: copied from the nearest skirt vertex instead, a jacket hip or a
    pocket got the weights of a point up to half a segment away; in the walk the two surfaces then turned by different
    angles and the skirt came through the aux jacket in shards, verify-r4)."""
    H = H if H is not None else hinge(rig)
    zt = H.z + above
    t = min(1.0, max(0.0, (zt - co.z) / blend))
    t = t * t * (3 - 2 * t)
    W = {}
    if t < 1.0:
        W['pelvis'] = 1.0 - t
    if t > 0.0:
        # r10: below the knee line the lower spokes take over (smoothstep over +-KNEE_BLEND)
        d1 = knee_depth(rig)
        b = 0.0
        if d1:
            b = min(1.0, max(0.0, ((H.z - co.z) - (d1 - KNEE_BLEND)) / (2 * KNEE_BLEND)))
            b = b * b * (3 - 2 * b)
        for nm, w in spoke_weights(angle_of(co, cy), n):
            if w <= 1e-4:
                continue
            if b < 1.0:
                W[nm] = W.get(nm, 0.0) + t * w * (1.0 - b)
            if b > 0.0:
                nb = nm + '_b'
                W[nb] = W.get(nb, 0.0) + t * w * b
    return W


def weight_skirt(o, rig, cy, blend=BLEND, above=ABOVE, n=SPOKES, rigid_top=None):
    """(re)weight a skirt mesh to the spokes below the hinge line and to the pelvis above it.
    rigid_top (z): r9 (verify-r4 #3/#10) a skirt whose top band lies hidden under a jacket is on the spokes ALONE up to
    that height - the pelvis -> spokes blend moves up into the jacket above it, so in the band where the two lie one over
    the other both are a rigid turn of the same spokes (a blend there bends each surface between its own rows, and two
    tessellations bent differently crossed in shards over her hips). The value used is kept as o['skirt_above'] for the
    garment riding over it (ride_skirt)."""
    H = hinge(rig)
    if rigid_top is not None:
        above = max(above, rigid_top + blend - H.z + 0.001)
    o['skirt_above'] = above
    o['skirt_blend'] = blend   # r20: the garment riding over it takes the same pelvis -> spokes blend (ride_skirt)
    # r10: the knee line at KNEE_FRAC of this skirt's depth under the hinge (one skirt per character)
    zlo = min((o.matrix_world @ v.co).z for v in o.data.vertices)
    rig['skirt_knee'] = round(KNEE_FRAC * max(0.1, H.z - zlo), 4)
    for g in list(o.vertex_groups):      # the tube's own pelvis / thigh weights go
        o.vertex_groups.remove(g)
    G = {nm: o.vertex_groups.new(name=nm) for nm in ['pelvis'] + [NAME % k for k in range(n)] + [NAME_B % k for k in range(n)]}
    for v in o.data.vertices:
        for nm, w in skirt_weights_at(o.matrix_world @ v.co, rig, cy, blend, above, n, H).items():
            G[nm].add([v.index], w, 'REPLACE')
    log(f'skirt rig: {o.name} weighted to {n} spokes below z {H.z:.3f} (+{above} blend {blend}), knee line {rig["skirt_knee"]:.3f} m under it')
    pivot_on_cloth(o, rig, cy, n)


def pivot_on_cloth(o, rig, cy, n=SPOKES):
    """r9 (verify-r4 #3/#10, the aux skirt surfacing through the jacket's hips in the walk and run): a spoke turning
    about the body's axis lifts cloth that lies R out from it by R x turn - the skirt's band at her hip rose 5-7 cm into
    the jacket's band above it, which does not turn. Each spoke now pivots on the cloth itself: its head is moved out from
    the hinge to the skirt's radius in its own direction at the hinge's height, so the cloth hangs from the hip and swings
    out below it without climbing. (The vertices keep their weights; only the bones' rest heads move.)"""
    H = hinge(rig)
    mw = o.matrix_world
    pts = [mw @ v.co for v in o.data.vertices]

    def radii(zc, band=0.03):
        R = []
        for k in range(n):
            a = 2 * math.pi * k / n
            best = []
            for c in pts:
                da = math.atan2(math.sin(angle_of(c, cy) - a), math.cos(angle_of(c, cy) - a))
                if abs(da) < math.pi / n and abs(c.z - zc) < band:
                    best.append(math.hypot(c.x, c.y - cy))
            R.append(min(best) if best else None)
        known = [r for r in R if r]
        if not known:
            return None
        return [r if r else sum(known) / len(known) for r in R]
    R = radii(H.z)
    if R is None:
        # r20 (verify-r14 #5): a skirt whose top lies under the hinge line (the aux's since r11: 6 cm under it, hidden
        # under the jacket) has no cloth at the hinge's height - this returned and left every spoke pivoting on the
        # body's axis, so a spoke's turn lifted the cloth at her hips by R x turn (the jacket's peplum rode up and
        # folded into a shelf, the skirt's ring rule worked on knee-line points that all sat on the axis). The cloth's
        # radius is taken at the skirt's top band instead
        ztop = max(c.z for c in pts)
        R = radii(ztop - 0.015, 0.03)
        if R is None:
            return
        log(f'skirt rig: no cloth at the hinge height, pivots at the radius of the skirt top band (z {ztop:.3f})')
    d1 = knee_depth(rig)
    RB = radii(H.z - d1, 0.04) if d1 else None
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for k in range(n):
        a = 2 * math.pi * k / n
        b = eb.get(NAME % k)
        if b is not None:
            b.head = Vector((math.sin(a) * R[k], cy - math.cos(a) * R[k], H.z))
            b.tail = b.head + Vector((0, 0, -0.25))
            b.roll = 0.0
        bb = eb.get(NAME_B % k)
        if bb is not None and RB is not None:
            # r10: the lower spoke pivots on the cloth at the knee line, in its own direction
            bb.head = Vector((math.sin(a) * RB[k], cy - math.cos(a) * RB[k], H.z - d1))
            bb.tail = bb.head + Vector((0, 0, -0.25))
            bb.roll = 0.0
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: spokes pivot on the cloth at the hinge height, r {min(R):.3f}..{max(R):.3f} m'
        + (f'; lower spokes at the knee line {d1:.3f} m down, r {min(RB):.3f}..{max(RB):.3f} m' if RB else ''))


def _set_weights(o, vi, W):
    for g in list(o.data.vertices[vi].groups):
        o.vertex_groups[g.group].remove([vi])
    for nm, w in W.items():
        if w > 1e-5:
            g = o.vertex_groups.get(nm) or o.vertex_groups.new(name=nm)
            g.add([vi], w, 'REPLACE')


def ride_skirt(o, rig, cy, z_full, z_free, n=SPOKES, above=ABOVE, blend=BLEND):
    """r9: the part of `o` lying on a skirt moves exactly as the skirt does there - every vertex below z_full takes the
    skirt's own weights at its position (skirt_weights_at); between z_full and z_free they blend back into the vertex's
    own weights (smoothstep), above z_free nothing changes. For the aux jacket's hips over the skirt's top band."""
    H = hinge(rig)
    names = {g.index: g.name for g in o.vertex_groups}
    mw = o.matrix_world
    cnt = 0
    for v in o.data.vertices:
        co = mw @ v.co
        if co.z >= z_free:
            continue
        t = 1.0 if co.z <= z_full else (z_free - co.z) / max(1e-6, z_free - z_full)
        t = t * t * (3 - 2 * t)
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        sk = skirt_weights_at(co, rig, cy, blend=blend, above=above, n=n, H=H)
        mix = {k: w * (1 - t) for k, w in own.items()}
        for k, w in sk.items():
            mix[k] = mix.get(k, 0.0) + w * t
        # the glTF export keeps 4 influences per vertex: prune here, so what ships is what was meant (r9: a 5th and 6th
        # influence dropped by the exporter left the jacket's blend band off the skirt and the skirt surfaced at the hip)
        mix = dict(sorted(mix.items(), key=lambda kv: -kv[1])[:4])
        tot = sum(mix.values()) or 1.0
        _set_weights(o, v.index, {k: w / tot for k, w in mix.items()})
        cnt += 1
    log(f'skirt rig: {o.name} {cnt} verts ride on the skirt (full below z {z_full:.3f}, free above {z_free:.3f})')
    return cnt


def ride_skirt_islands(o, rig, cy, below=None, n=SPOKES):
    """r9: each connected piece of `o` (a button, a pocket, a flap, the bag) takes the skirt's weights at its OWN
    position, per vertex for cloth pieces (rigid=False) - identical to the skirt under it - or one set at its centre
    for solid pieces (a button sheared across a spoke boundary). Pieces whose centre is above `below` keep theirs."""
    import bmesh as _bm
    import layers as _layers
    if o is None:
        return 0
    H = hinge(rig)
    bm = _bm.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    isl = _layers._islands(bm)
    bm.free()
    mw = o.matrix_world
    k = 0
    for vs in isl:
        c = sum((mw @ o.data.vertices[i].co for i in vs), Vector()) / len(vs)
        if below is not None and c.z > below:
            continue
        W = skirt_weights_at(c, rig, cy, n=n, H=H)
        for i in vs:
            _set_weights(o, i, W)
        k += 1
    log(f'skirt rig: {o.name} {k}/{len(isl)} pieces ride on the skirt (weights at their centres)')
    return k


def ride_skirt_cloth(o, rig, cy, n=SPOKES, below=None, above=ABOVE, blend=BLEND):
    """r9: cloth lying on a skirt (pockets, flaps): every vertex takes the skirt's weights at its own position (with the
    skirt's own `above`, its o['skirt_above'])"""
    H = hinge(rig)
    mw = o.matrix_world
    k = 0
    for v in o.data.vertices:
        co = mw @ v.co
        if below is not None and co.z > below:
            continue
        _set_weights(o, v.index, skirt_weights_at(co, rig, cy, blend=blend, above=above, n=n, H=H))
        k += 1
    log(f'skirt rig: {o.name} {k} verts ride on the skirt (its weights at their own positions)')
    return k


def _skirt_kd(skirt):
    kd = KDTree(len(skirt.data.vertices))
    for v in skirt.data.vertices:
        kd.insert(skirt.matrix_world @ v.co, v.index)
    kd.balance()
    return kd


def _weights_of(o, vi):
    names = {g.index: g.name for g in o.vertex_groups}
    return {names[g.group]: g.weight for g in o.data.vertices[vi].groups if g.weight > 1e-4}


def follow_skirt(objs, skirt, rig, reach=0.06, rigid=False, below=None):
    """kit lying on (or hanging over) the skirt takes the skirt's weights where it lies: per vertex (cloth patches,
    the front edge) or, rigid=True, one set for the whole piece from the skirt point nearest its centre (a bag: a box
    blended across spokes would shear). Vertices further than `reach` from the skirt, or above `below` (z), keep theirs."""
    kd = _skirt_kd(skirt)
    ref = None                            # rigid: one point for every piece (the bag and its clasp must not part)
    for o in objs:
        if o is None:
            continue
        mw = o.matrix_world
        pts = [mw @ v.co for v in o.data.vertices]
        if rigid:
            if ref is None:
                ref = sum(pts, Vector()) / max(1, len(pts))
            co, si, d = kd.find(ref)
            W = _weights_of(skirt, si)
            for g in list(o.vertex_groups):
                o.vertex_groups.remove(g)
            for nm, w in W.items():
                g = o.vertex_groups.new(name=nm)
                g.add(list(range(len(o.data.vertices))), w, 'REPLACE')
            log(f'skirt rig: {o.name} rides rigid on the skirt at {tuple(round(x, 3) for x in co)} ({len(W)} bones)')
            continue
        n = 0
        for v, p in zip(o.data.vertices, pts):
            if below is not None and p.z > below:
                continue
            co, si, d = kd.find(p)
            if d > reach:
                continue
            W = _weights_of(skirt, si)
            for g in list(v.groups):
                o.vertex_groups[g.group].remove([v.index])
            for nm, w in W.items():
                g = o.vertex_groups.get(nm) or o.vertex_groups.new(name=nm)
                g.add([v.index], w, 'REPLACE')
            n += 1
        log(f'skirt rig: {o.name} {n}/{len(pts)} verts ride on the skirt')


def blend_to(o, target_weights, z_from, z_to):
    """a strap's lower end blends into a rigid piece's weights (bag): 0 at z_from, 1 at z_to (z_to below z_from)"""
    names = {g.index: g.name for g in o.vertex_groups}
    for nm in target_weights:
        if nm not in o.vertex_groups:
            o.vertex_groups.new(name=nm)
    for v in o.data.vertices:
        z = (o.matrix_world @ v.co).z
        t = min(1.0, max(0.0, (z_from - z) / max(1e-4, z_from - z_to)))
        if t <= 0:
            continue
        own = {names[g.group]: g.weight for g in v.groups}
        mix = {k: w * (1 - t) for k, w in own.items()}
        for k, w in target_weights.items():
            mix[k] = mix.get(k, 0.0) + w * t
        for g in list(v.groups):
            o.vertex_groups[g.group].remove([v.index])
        for k, w in mix.items():
            if w > 1e-4:
                o.vertex_groups[k].add([v.index], w, 'REPLACE')


def follow_islands(o, src, below=None):
    """each connected piece of `o` (a button, a flap) takes ONE set of weights: those of the `src` vertex nearest its
    centre (r8: per-vertex copying sheared a button lying across a weight boundary into shards). Pieces whose centre is
    above `below` (z) keep theirs."""
    import bmesh as _bm
    import layers as _layers
    if o is None or src is None:
        return 0
    kd = _skirt_kd(src)
    bm = _bm.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    isl = _layers._islands(bm)
    bm.free()
    mw = o.matrix_world
    n = 0
    for vs in isl:
        c = sum((mw @ o.data.vertices[i].co for i in vs), Vector()) / len(vs)
        if below is not None and c.z > below:
            continue
        co, si, d = kd.find(c)
        W = _weights_of(src, si)
        for i in vs:
            for g in list(o.data.vertices[i].groups):
                o.vertex_groups[g.group].remove([i])
            for nm, w in W.items():
                g = o.vertex_groups.get(nm) or o.vertex_groups.new(name=nm)
                g.add([i], w, 'REPLACE')
        n += 1
    log(f'skirt rig: {o.name} {n}/{len(isl)} pieces ride on {src.name}')
    return n


ARM_RX = __import__('re').compile(r'^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_')


def rigid_band(o, z_full, z_free, bone='pelvis', cy=0.0, max_r=0.26):
    """r10 (verify-r5 #1/#17): the part of a garment under a belt moves with the belt - every vertex below z_full takes
    `bone` alone, between z_full and z_free it blends back into its own weights (smoothstep), above z_free nothing
    changes; vertices whose strongest influence is an arm (a sleeve hanging by the hip) keep theirs. Pruned to the 4
    influences glTF keeps."""
    if o is None:
        return 0
    names = {g.index: g.name for g in o.vertex_groups}
    mw = o.matrix_world
    cnt = 0
    for v in o.data.vertices:
        z = (mw @ v.co).z
        if z >= z_free:
            continue
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        # (r10b: a sleeve hanging by the hip in the bind pose is no part of the band - any arm influence, or standing
        # well off the torso, keeps its own weights)
        if any(ARM_RX.match(k) and w > 0.02 for k, w in own.items()):
            continue
        co = mw @ v.co
        if math.hypot(co.x, co.y - cy) > max_r:
            continue
        t = 1.0 if z <= z_full else (z_free - z) / max(1e-6, z_free - z_full)
        t = t * t * (3 - 2 * t)
        mix = {k: w * (1 - t) for k, w in own.items()}
        mix[bone] = mix.get(bone, 0.0) + t
        mix = dict(sorted(mix.items(), key=lambda kv: -kv[1])[:4])
        tot = sum(mix.values()) or 1.0
        _set_weights(o, v.index, {k: w / tot for k, w in mix.items()})
        cnt += 1
    log(f'skirt rig: {o.name} {cnt} verts ride rigid on {bone} under the belt (full below z {z_full:.3f}, free above {z_free:.3f})')
    return cnt


def band_follow_jacket(sk, top, cy, hem_of, below=0.04, max_inf=4):
    """r11 (verify-r6 #2: dark specks and slivers of the aux skirt through her jacket just above its hem and by the
    lowest button, in the throw, the walk and the run): the skirt's band under the jacket took the skirt's weights at
    its OWN position (skirt_weights_at, linear in angle with a kink at the front snap and at every spoke), and the
    jacket over it the same function at ITS vertices - two tessellations sampling one kinked field at different angles
    bend by up to 8 mm differently when the front spoke swings out alone, more than the 4.5-15 mm between them. Now
    every band vertex takes the jacket's own weights interpolated at the point of the jacket straight out from it (the
    first outward-facing hit of a ray from the axis): the band moves as the jacket over it does, at its own depth.
    Below the jacket's hem (hem_of(angle) -> z) the skirt blends back to its own weights over `below`, sampling the
    jacket just above its hem. Returns the number of vertices changed."""
    import bmesh as _bm
    from mathutils.bvhtree import BVHTree
    from mathutils.interpolate import poly_3d_calc
    b = _bm.new(); b.from_mesh(top.data); b.transform(top.matrix_world); b.normal_update()
    b.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(b)
    tn = {g.index: g.name for g in top.vertex_groups}
    tw = [{tn[g.group]: g.weight for g in v.groups if g.weight > 1e-5} for v in top.data.vertices]
    sn = {g.index: g.name for g in sk.vertex_groups}
    mw = sk.matrix_world
    cnt, worst = 0, 0.0

    def jacket_w(a, z):
        d = Vector((math.sin(a), -math.cos(a), 0.0))
        o = Vector((0.0, cy, z))
        start = o
        for _ in range(6):
            hit, n, fi, dist = tree.ray_cast(start, d, 0.5)
            if hit is None:
                return None
            if n.dot(d) > 0.4:                         # the jacket's outer surface on this ray
                f = b.faces[fi]
                vs = [lv.co for lv in f.verts]
                bw = poly_3d_calc(vs, hit)
                W = {}
                for lv, k in zip(f.verts, bw):
                    for nm, w in tw[lv.index].items():
                        W[nm] = W.get(nm, 0.0) + w * k
                return W
            start = hit + d * 1e-4
        return None

    for v in sk.data.vertices:
        c = mw @ v.co
        a = math.atan2(c.x, -(c.y - cy))
        hz = hem_of(a)
        if c.z < hz - below:
            continue
        Wj = jacket_w(a, max(c.z, hz + 0.006))
        if not Wj:
            continue
        t = 1.0 if c.z >= hz else 1.0 - (hz - c.z) / below
        t = t * t * (3 - 2 * t)
        own = {sn[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        mix = {k: w * (1 - t) for k, w in own.items()}
        for k, w in Wj.items():
            mix[k] = mix.get(k, 0.0) + w * t
        mix = dict(sorted(mix.items(), key=lambda kv: -kv[1])[:max_inf])
        tot = sum(mix.values()) or 1.0
        mix = {k: w / tot for k, w in mix.items()}
        worst = max(worst, sum(abs(mix.get(k, 0.0) - own.get(k, 0.0)) for k in set(mix) | set(own)) / 2)
        _set_weights(sk, v.index, mix)
        cnt += 1
    b.free()
    log(f'skirt rig: {sk.name} {cnt} band verts follow {top.name} (its weights straight out from them; '
        f'{below * 100:.0f} cm blend under its hem), largest change {worst:.2f}')
    return cnt


# r21 (verify-r15 #1/#5/#9, BLOCKING: in the aux's crouch walk - and the walk, the run and the crouch idle - her jacket's
# peplum stood off the skirt as stiff pointed flaps at the front). r9-r20 rode the jacket's peplum on the SKIRT's spokes,
# and a spoke pivots on the skirt's own cloth at the hinge line. At the front her jacket hangs straight down from the bust
# and the waist, 7 cm in front of the skirt (which follows her lower belly and the flat panel between her thighs), so a
# spoke turning the skirt's front forward by an angle t swung the jacket's front hem about a pivot 7 cm behind it: up by
# 7 cm x sin t, a lid lifting off the cavity under it (the crouch walk's 16-20 deg front turn and the walk's 28 deg put
# the hem 2-5 cm up and forward on a sheet showing its inside). Now the peplum has its own ring of bones `skirt_NN_p`:
# each pivots on the JACKET's own cloth at the hinge height, the jacket below the hinge is weighted to them by angle (the
# skirt's angle law, the front opening on bone 0 alone), and the runtime (skirt-rig.js drivePeplum) turns each by the
# least fraction of its skirt spoke's turn that keeps the jacket's hem and the skirt's top band under it apart - riding
# the skirt fully where they lie close (the sides and the back, as r20), staying with the pelvis over the front's cavity.
NAME_P = 'skirt_%02d_p'


def add_peplum(rig, n=SPOKES):
    """the peplum bones under the pelvis, heads at the hinge for now (pivot_peplum puts them on the jacket's cloth)"""
    H = hinge(rig)
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    pel = eb['pelvis']
    for k in range(n):
        b = eb.get(NAME_P % k) or eb.new(NAME_P % k)
        b.head = H.copy()
        b.tail = b.head + Vector((0, 0, -0.25))
        b.roll = 0.0
        b.parent = pel
        b.use_connect = False
        b.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: {n} peplum bones at the hinge {tuple(round(x, 3) for x in H)}')


def peplum_weights_at(co, rig, cy, blend=0.12, above=0.05, n=SPOKES, H=None):
    """the peplum's weights at a position (world co): pure pelvis above the hinge line + `above`, the two peplum bones
    either side of the point's angle (the skirt's angle law: spoke_weights, the front opening on bone 0) under it,
    smoothly blended over `blend` (the r20 ride ramp)"""
    H = H if H is not None else hinge(rig)
    zt = H.z + above
    t = min(1.0, max(0.0, (zt - co.z) / blend))
    t = t * t * (3 - 2 * t)
    W = {}
    if t < 1.0:
        W['pelvis'] = 1.0 - t
    if t > 0.0:
        for nm, w in spoke_weights(angle_of(co, cy), n):
            if w > 1e-4:
                nb = nm + '_p'
                W[nb] = W.get(nb, 0.0) + t * w
    return W


def ride_peplum(o, rig, cy, z_full, z_free, n=SPOKES, above=0.05, blend=0.12):
    """the part of the jacket below z_free takes the peplum's weights (peplum_weights_at) - fully below z_full, blended
    back to its own weights between z_full and z_free (smoothstep); pruned to the 4 influences glTF keeps"""
    H = hinge(rig)
    names = {g.index: g.name for g in o.vertex_groups}
    mw = o.matrix_world
    cnt = 0
    for v in o.data.vertices:
        co = mw @ v.co
        if co.z >= z_free:
            continue
        t = 1.0 if co.z <= z_full else (z_free - co.z) / max(1e-6, z_free - z_full)
        t = t * t * (3 - 2 * t)
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        pw = peplum_weights_at(co, rig, cy, blend=blend, above=above, n=n, H=H)
        mix = {k: w * (1 - t) for k, w in own.items()}
        for k, w in pw.items():
            mix[k] = mix.get(k, 0.0) + w * t
        mix = dict(sorted(mix.items(), key=lambda kv: -kv[1])[:4])
        tot = sum(mix.values()) or 1.0
        _set_weights(o, v.index, {k: w / tot for k, w in mix.items()})
        cnt += 1
    log(f'skirt rig: {o.name} {cnt} verts on the peplum bones (full below z {z_full:.3f}, free above {z_free:.3f})')
    return cnt


def pivot_peplum(o, rig, cy, n=SPOKES, band=0.03):
    """each peplum bone's head on the jacket's own cloth at the hinge height: the jacket's least radius in the bone's
    direction within +-band of the hinge line (a spoke of the skirt pivots on the skirt's cloth: pivot_on_cloth)"""
    H = hinge(rig)
    mw = o.matrix_world
    pts = [mw @ v.co for v in o.data.vertices]
    R = []
    for k in range(n):
        a = 2 * math.pi * k / n
        best = []
        for c in pts:
            da = math.atan2(math.sin(angle_of(c, cy) - a), math.cos(angle_of(c, cy) - a))
            if abs(da) < math.pi / n and abs(c.z - H.z) < band:
                best.append(math.hypot(c.x, c.y - cy))
        R.append(min(best) if best else None)
    known = [r for r in R if r]
    if not known:
        log('skirt rig: no jacket cloth at the hinge height - the peplum bones stay at the hinge')
        return None
    R = [r if r else sum(known) / len(known) for r in R]
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for k in range(n):
        a = 2 * math.pi * k / n
        b = eb.get(NAME_P % k)
        if b is None:
            continue
        b.head = Vector((math.sin(a) * R[k], cy - math.cos(a) * R[k], H.z))
        b.tail = b.head + Vector((0, 0, -0.25))
        b.roll = 0.0
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: peplum bones pivot on the jacket at the hinge height, r {min(R):.3f}..{max(R):.3f} m')
    return R


# r22 (verify-r16 #1, BLOCKING: in the crouch walk the peplum's front corner still stood out as a stiff pointed wing -
# "hang as soft cloth over the gap: curved drape, rounded corner, no flat triangular plane"). One ring of peplum bones
# turns the jacket under the hinge as one flat plate about a pivot 9 cm over its hem: where the thighs lift the plate
# (the front corners) its lower edge sticks out over the lap as a straight-edged tip. A second ring `skirt_NN_q` - the
# hem bones - pivots on the jacket's cloth `above_hem` over its hem and carries the hem band (blended in over a few cm):
# the runtime (skirt-rig.js drivePeplum) lets that band droop from the plate toward the world's down until it lies
# on the skirt under it, so the plate's edge rolls over into a hanging hem instead of a tip.
NAME_Q = 'skirt_%02d_q'


def add_peplum_q(rig, z_q, n=SPOKES):
    """the hem bones (one per peplum bone, straight down, under the pelvis like every skirt bone - rebind flattens the
    extra joints anyway); heads at the hinge's axis at z_q for now (pivot_peplum_q puts them on the jacket's cloth)"""
    H = hinge(rig)
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    pel = eb['pelvis']
    for k in range(n):
        b = eb.get(NAME_Q % k) or eb.new(NAME_Q % k)
        b.head = Vector((H.x, H.y, z_q))
        b.tail = b.head + Vector((0, 0, -0.12))
        b.roll = 0.0
        b.parent = pel
        b.use_connect = False
        b.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: {n} hem bones (peplum droop) at z {z_q:.3f}')


def split_peplum_q(o, z_top, z_bot, n=SPOKES):
    """the jacket's hem band moves from each peplum bone to its hem bone: none of a vertex's `skirt_NN_p` weight above
    z_top, all of it under z_bot (smoothstep between) - so the band bends off the plate in a curve, not along a crease;
    pruned to the 4 influences glTF keeps"""
    mw = o.matrix_world
    names = {g.index: g.name for g in o.vertex_groups}
    cnt = 0
    for v in o.data.vertices:
        z = (mw @ v.co).z
        if z >= z_top:
            continue
        own = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
        if not any(k.endswith('_p') and k.startswith('skirt_') for k in own):
            continue
        t = min(1.0, max(0.0, (z_top - z) / max(1e-6, z_top - z_bot)))
        t = t * t * (3 - 2 * t)
        mix = {}
        for k, w in own.items():
            if k.startswith('skirt_') and k.endswith('_p'):
                kq = k[:-2] + '_q'
                mix[k] = mix.get(k, 0.0) + w * (1 - t)
                mix[kq] = mix.get(kq, 0.0) + w * t
            else:
                mix[k] = mix.get(k, 0.0) + w
        mix = dict(sorted(mix.items(), key=lambda kv: -kv[1])[:4])
        tot = sum(mix.values()) or 1.0
        _set_weights(o, v.index, {k: w / tot for k, w in mix.items() if w > 1e-5})
        cnt += 1
    log(f'skirt rig: {o.name} {cnt} hem-band verts share their peplum weights with the hem bones (from z {z_top:.3f} to {z_bot:.3f})')
    return cnt


def pivot_peplum_q(o, rig, cy, z_q, n=SPOKES, band=0.012):
    """each hem bone's head on the jacket's own cloth at z_q (as pivot_peplum at the hinge height)"""
    mw = o.matrix_world
    pts = [mw @ v.co for v in o.data.vertices]
    R = []
    for k in range(n):
        a = 2 * math.pi * k / n
        best = []
        for c in pts:
            da = math.atan2(math.sin(angle_of(c, cy) - a), math.cos(angle_of(c, cy) - a))
            if abs(da) < math.pi / n and abs(c.z - z_q) < band:
                best.append(math.hypot(c.x, c.y - cy))
        R.append(min(best) if best else None)
    known = [r for r in R if r]
    if not known:
        log('skirt rig: no jacket cloth at the hem bones\' height - they stay on the axis')
        return None
    R = [r if r else sum(known) / len(known) for r in R]
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for k in range(n):
        a = 2 * math.pi * k / n
        b = eb.get(NAME_Q % k)
        if b is None:
            continue
        b.head = Vector((math.sin(a) * R[k], cy - math.cos(a) * R[k], z_q))
        b.tail = b.head + Vector((0, 0, -0.12))
        b.roll = 0.0
    bpy.ops.object.mode_set(mode='OBJECT')
    log(f'skirt rig: hem bones pivot on the jacket at z {z_q:.3f}, r {min(R):.3f}..{max(R):.3f} m')
    return R
