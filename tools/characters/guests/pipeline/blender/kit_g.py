# kit_g.py - guest kit (bible §6): silk scarf, sheepskin jacket tied round the waist, RAF rank slides, blanket over the
# shoulders (M18 prisoners), drill-shirt pockets, torn sleeve/lapel patches; the LIGHTS OUT guests' kit in extra_lo()
# (below). Called from kit_b.extra.
import bmesh, math
from mathutils import Vector, Matrix
from common import *
import geo
import materials as MT
from uniform import lin, TORSO, UPPER, LOWER, THIGH
from shell import make_shell


def extra(K, ctx, spec, items):
    extra_lo(K, ctx, spec, items)
    m, opts = ctx.m, spec.get('outfit_opts', {})
    chest = ctx.bone['spine_03'][0].z
    if 'drill_pockets' in items:   # two pleated breast pockets + buttons + shoulder straps on the drill shirt
        top = K.garments.get('outfit_tunic')
        K.tunic_details(top.data.materials[0], pleated=True, tabs=False, straps=True, buttons=True, lower_pockets=False,
                        btn_top=chest + 0.02)
    if 'rank_slides' in items:     # RAF blue-grey rank slides on the shoulder straps
        mat = MT.fabric('slides', lin((0.34, 0.39, 0.46)), kind='wool', dirt=0.1)
        bm = bmesh.new()
        for s in (1, -1):
            sh = ctx.bone['upperarm_' + ('l' if s > 0 else 'r')][0]
            p0 = Vector((s * (abs(sh.x) - 0.045), sh.y, sh.z + 0.2))
            hit, n = geo.project(K.torso_tree, p0, (0, 0, -1), far=0.4)
            if hit:
                geo.add_box(bm, (0.07, 0.042, 0.005), geo.M_at(hit + n * 0.005, geo.frame(n, (1, 0, 0))), bevel=0.001)
        K.finish(bm, 'kit_rank_slides', mat)
    if 'silk_scarf' in items:      # silk scarf round the neck, loose knot at the throat, ends tucked into the open collar
        col = lin(opts.get('scarf', (0.80, 0.74, 0.58)))
        mat = MT.fabric('silk', col, kind='canvas', rough=0.45, dirt=0.1, contrast=0.3)
        tree = geo.bvh_of([ctx.human])
        bm = bmesh.new()
        pts = []
        for k in range(22):
            th = math.radians(k * 360 / 21)
            z = m['neck_base_z'] + 0.012 + 0.012 * math.cos(th)
            q, _ = K.at_angle(z, math.degrees(th), tree=tree)
            pts.append(q)
        geo.ribbon(bm, tree, pts, 0.024, 0.006, 0.004, towards=K.inward, closed=True)
        kdeg = opts.get('scarf_knot_deg', 0)
        p, n = K.at_angle(m['neck_base_z'] - 0.012, kdeg, tree=tree)
        n = Vector((n.x, n.y, 0)).normalized()
        geo.add_box(bm, (0.04, 0.03, 0.022), geo.M_at(p + n * 0.016, geo.frame(n)), bevel=0.004)   # knot
        if not kdeg:
            for dx, dz in ((-0.012, -0.05), (0.014, -0.045)):   # tucked ends in the V
                q, nq = K.at_angle(m['neck_base_z'] - 0.02 + dz / 2, math.degrees(math.atan2(dx, 0.1)), tree=K.torso_tree)
                nq = Vector((nq.x, nq.y, 0)).normalized()
                geo.add_box(bm, (0.032, abs(dz) + 0.02, 0.004), geo.M_at(q + nq * 0.008, geo.frame(nq)), bevel=0.001)
        else:   # a rag knotted at the side of the neck: two short ragged ends hang from the knot
            R0 = geo.frame(n, (0, 0, 1))
            for dx, ang, ln in ((-0.008, 12, 0.055), (0.01, -18, 0.045)):
                M = geo.M_at(p + n * 0.02 + Vector((0, 0, -ln / 2 - 0.006)), R0) @ Matrix.Translation((dx, 0, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
                geo.add_box(bm, (0.026, ln, 0.004), M, bevel=0.001)
        K.finish(bm, 'kit_scarf', mat, bone='spine_03')
    if 'sheepskin_waist' in items:  # Irvin-style sheepskin jacket tied round the waist: body hangs at the back, sleeves knot in front
        brown = MT.leather('sheepskin', lin(opts.get('sheepskin', (0.36, 0.24, 0.14))), rough=0.85)
        belt, crotch = m['belt_z'], m['crotch_z']

        def pred(c, d, idx):
            return (d in TORSO or d in THIGH) and crotch - 0.06 < c.z < belt + 0.03 and c.y > K.cy - 0.03

        def off(co, d):
            return 0.026 + 0.012 * max(0.0, min(1.0, (belt - co.z) / 0.25))
        o = make_shell(ctx, 'kit_sheepskin', pred, offset_fn=off, smooth=6, mat=brown, target_tris=500,
                       cuts=[((0, 0, crotch - 0.06), (0, 0, -1)), ((0, 0, belt + 0.03), (0, 0, 1))])
        K.objs.append(o)
        # sleeves round the waist to a knot at the front
        bm = bmesh.new()
        pts = []
        for k in range(15):
            deg = -100 + k * 200 / 14
            z = belt - 0.03 - 0.035 * math.cos(math.radians(deg * 0.9))
            q, _ = K.at_angle(z, deg, tree=K.tree)
            pts.append(q)
        geo.ribbon(bm, K.tree, pts, 0.075, 0.03, 0.03, towards=K.inward)
        p, n = K.at_angle(belt - 0.07, 0, tree=K.tree)
        geo.add_box(bm, (0.08, 0.06, 0.05), geo.M_at(p + n * 0.045, geo.frame(Vector((n.x, n.y, 0)).normalized())), bevel=0.01)
        K.finish(bm, 'kit_sheepskin_sleeves', brown, weights='body')
    if 'blanket' in items:          # grey-brown wool blanket over the shoulders, open at the front
        col = lin(opts.get('blanket', (0.36, 0.33, 0.29)))
        mat = MT.check_fabric('blanket', col, [lin(c) for c in opts.get('blanket_check', [[0.24, 0.22, 0.2], [0.5, 0.46, 0.4]])], pitch=opts.get('blanket_pitch', 0.045))
        low = m['belt_z'] + opts.get('blanket_drop', 0.02)
        front_open = opts.get('blanket_open', 0.10)

        def pred(c, d, idx):
            if d in TORSO:
                if c.z > m['neck_base_z'] - 0.005:
                    return False
                if c.y < K.cy - 0.02 and abs(c.x) < front_open + max(0.0, (m['neck_base_z'] - c.z)) * 0.25:
                    return False
                return c.z > low
            if d in UPPER:   # shoulder caps only: the blanket hangs outside the arms, not like sleeves
                sh = ctx.bone['upperarm_' + d[-1]][0]
                return (c - sh).length < 0.13 and abs(c.x) > abs(sh.x) - 0.01
            return False

        def off(co, d):
            return 0.024 if d not in ('neck_01',) else 0.02
        o = make_shell(ctx, 'kit_blanket', pred, offset_fn=off, smooth=8, mat=mat, target_tris=900, cuts=[((0, 0, low), (0, 0, -1)), ((0, 0, m['neck_base_z'] - 0.012), (0, 0, 1))])
        K.objs.append(o)


# ---------------------------------------------------------------------------------------------------------------
# LIGHTS OUT guests: Tonino (cord belt, stone pouch, cigarette packs, elbow patches) and Grethe (coat belt, handbag,
# wristwatch). Hooked in through extra_lo() at the end of extra().
# ---------------------------------------------------------------------------------------------------------------
def _tube(bm, pts, r, segs=6, **kw):
    import guest_skin
    return guest_skin._tube(bm, pts, r, segs=segs, **kw)


def _strip(bm, P, N, width, offset, thick):
    """a flat strap through surface points P with normals N (geo.ribbon without its re-projection): smoothed normals,
    a box section width x thick lifted `offset` off the surface. width: a number, or one width per point (a rag)"""
    L = len(P)
    if L < 2:
        return
    Ns = [(N[max(0, k - 1)] + N[k] * 2 + N[min(L - 1, k + 1)]).normalized() for k in range(L)]
    Wd = list(width) if isinstance(width, (list, tuple)) else [width] * L
    rows = []
    for k in range(L):
        t = (P[min(L - 1, k + 1)] - P[max(0, k - 1)]).normalized()
        side = Ns[k].cross(t).normalized()
        c = P[k] + Ns[k] * offset
        w = Wd[k]
        rows.append([bm.verts.new(c - side * w / 2), bm.verts.new(c + side * w / 2),
                     bm.verts.new(c + side * w / 2 + Ns[k] * thick), bm.verts.new(c - side * w / 2 + Ns[k] * thick)])
    for k in range(L - 1):
        r0, r1 = rows[k], rows[k + 1]
        for q in range(4):
            bm.faces.new((r0[q], r1[q], r1[(q + 1) % 4], r0[(q + 1) % 4]))
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])


def _bead(bm, P, N, width, lift, sink, nseg=6, smooth_win=3, prof=1.0):
    """r22 (verify-r16 #2: the aux's vamp seams "small dark slits or notches ... that read as holes"): a stitched seam
    as a low rounded bead on the leather - every row a half-ellipse across the line through surface point P[k]: its
    edges `sink` under the surface, its crown lift[k] over it (width[k] across), smooth-shaded so it catches a
    highlight along its crown like a lapped leather edge instead of showing a box's dark walls. A row whose lift is
    negative lies wholly under the leather: the seam's ends run down into the upper (no end cap, no notch). The
    normals are averaged over `smooth_win` rows each way so the bead does not kink at the upper's facet ridges.
    r22b: `prof` < 1 fills the half-ellipse out (height ~ sin^prof): steeper flanks and a fuller crown, so the stretch of
    the bead lying within 0.3 mm of the leather it sits on (a near-coincident band to the depth buffer) is only a thin
    line at each flank instead of the whole of a low bead"""
    L = len(P)
    if L < 2:
        return
    Ns = []
    for k in range(L):
        acc = Vector((0, 0, 0))
        for j in range(max(0, k - smooth_win), min(L, k + smooth_win + 1)):
            acc += N[j] * (1.0 + smooth_win - abs(j - k))
        Ns.append(acc.normalized())
    rows = []
    for k in range(L):
        t = (P[min(L - 1, k + 1)] - P[max(0, k - 1)]).normalized()
        side = Ns[k].cross(t).normalized()
        hw, top = width[k] / 2, lift[k]
        ring = []
        for i in range(nseg + 1):
            a = math.pi * i / nseg
            ring.append(bm.verts.new(P[k] + side * (math.cos(a) * hw) + Ns[k] * (-sink + (top + sink) * max(0.0, math.sin(a)) ** prof)))
        rows.append(ring)
    for k in range(L - 1):
        r0, r1 = rows[k], rows[k + 1]
        for i in range(nseg):
            bm.faces.new((r0[i], r1[i], r1[i + 1], r0[i + 1]))
        bm.faces.new((r0[nseg], r1[nseg], r1[0], r0[0]))          # the flat underside, under the leather
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])


def _raised_patch(bm, tree, center, inward, up, w, h, top, nu=5, nv=4, shape=None, bulge=None, sink=0.0015, corner=0.0):
    """r9 (verify-r4 #2/#9: the pockets lay on the coat as two thin plates that overlapped each other at the centre front,
    within 0.3 mm): a piece of cloth lying ON a surface as one solid - its top `top` (m) proud of the surface plus
    bulge(u, v), walls straight down to `sink` under the surface, no underside (nothing of it runs along the cloth under
    it). corner (m) cuts the corners round; shape(u, v) -> (du, dv) moves a grid point in the patch's plane first."""
    inward = Vector(inward).normalized()
    R = geo.frame(-inward, up)
    xa, ya = Vector(R.col[0][:3]), Vector(R.col[1][:3])
    top_v, bot_v = [], []
    for j in range(nv + 1):
        rt, rb = [], []
        for i in range(nu + 1):
            u, v = i / nu - 0.5, j / nv - 0.5
            x, y = u * w, v * h
            if corner > 0 and abs(x) > w / 2 - corner and abs(y) > h / 2 - corner:
                cx, cy_ = math.copysign(w / 2 - corner, x), math.copysign(h / 2 - corner, y)
                dx, dy = x - cx, y - cy_
                dl = math.hypot(dx, dy)
                if dl > corner:
                    x, y = cx + dx / dl * corner, cy_ + dy / dl * corner
            if shape:
                du, dv = shape(u, v)
                x, y = x + du, y + dv
            p = Vector(center) + xa * x + ya * y
            hit, n = geo.project(tree, p, inward)
            if hit is None:
                hit, n = p, -inward
            b = bulge(u, v) if bulge else 0.0
            rt.append(bm.verts.new(hit + n * (top + b)))
            rb.append(bm.verts.new(hit - n * sink))
        top_v.append(rt); bot_v.append(rb)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((top_v[j][i], top_v[j][i + 1], top_v[j + 1][i + 1], top_v[j + 1][i]))
    ring = [(j, 0) for j in range(nv + 1)] + [(nv, i) for i in range(1, nu + 1)] + [(j, nu) for j in range(nv - 1, -1, -1)] + [(0, i) for i in range(nu - 1, 0, -1)]
    for k in range(len(ring)):
        (j0, i0), (j1, i1) = ring[k], ring[(k + 1) % len(ring)]
        try:
            bm.faces.new((top_v[j0][i0], bot_v[j0][i0], bot_v[j1][i1], top_v[j1][i1]))
        except ValueError:
            pass
    for r in bot_v:   # interior bottom verts are unused (no underside)
        for i, v_ in enumerate(r):
            pass
    used = {v_ for f in bm.faces for v_ in f.verts}
    for r in bot_v:
        for v_ in r:
            if v_ not in used and v_.is_valid:
                bm.verts.remove(v_)
    return top_v


def _frame_bar(bm, a, b, n, r, segs=6):
    """a round bar from a to b (a buckle's frame side), section radius r, seam towards -n"""
    t = (b - a).normalized()
    x = n.cross(t).normalized()
    y = t.cross(x).normalized()
    rings = []
    for p in (a, b):
        rings.append([bm.verts.new(p + (x * math.cos(2 * math.pi * k / segs) + y * math.sin(2 * math.pi * k / segs)) * r) for k in range(segs)])
    for k in range(segs):
        bm.faces.new((rings[0][k], rings[0][(k + 1) % segs], rings[1][(k + 1) % segs], rings[1][k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[1])


def _place(K, z, deg, tree=None):
    p, n = K.at_angle(z, deg, tree=tree or K.tree)
    n = Vector((n.x, n.y, 0)).normalized()
    return p, n, geo.frame(n, (0, 0, 1))


def _cloth_band(bm, P, N, W, H, twist=None, bulge=None, closed=False, skew_end=0.0):
    """a soft rolled cloth band through centre points P lying on surfaces with normals N: a 6-vertex lens section (a
    flat underside, a rounded top whose crest wanders across the band = the twist of a rolled rag) instead of a box.
    W/H: width/thickness per point; twist(k) -> crest shift -1..1; bulge(k) -> crest height factor.
    skew_end: the last row's one edge pulled back along the band (a torn, slanted end)."""
    L = len(P)
    if L < 2:
        return
    rows = []
    for k in range(L):
        a = P[(k + 1) % L] if (closed or k < L - 1) else P[k]
        b = P[k - 1] if (closed or k > 0) else P[k]
        t = (a - b).normalized()
        n = (N[k] - t * N[k].dot(t)).normalized()
        sd = n.cross(t).normalized()
        c, w, h = P[k], W[k], H[k]
        tw = twist(k) if twist else 0.0
        bg = bulge(k) if bulge else 1.0
        e0 = c - sd * (w / 2)
        e1 = c + sd * (w / 2)
        if not closed and k == L - 1 and skew_end:
            e0 = e0 - t * skew_end
        t1 = c - sd * (w * (0.22 - 0.18 * tw)) + n * (h * bg * (0.75 - 0.25 * tw))
        t2 = c + sd * (w * (0.22 + 0.18 * tw)) + n * (h * bg * (0.75 + 0.25 * tw))
        b1 = c + sd * (w * 0.25) - n * (h * 0.12)
        b0 = c - sd * (w * 0.25) - n * (h * 0.12)
        rows.append([bm.verts.new(x) for x in (e0, t1, t2, e1, b1, b0)])
    segs = L if closed else L - 1
    for k in range(segs):
        r0, r1 = rows[k], rows[(k + 1) % L]
        for q in range(6):
            try:
                bm.faces.new((r0[q], r1[q], r1[(q + 1) % 6], r0[(q + 1) % 6]))
            except ValueError:
                pass
    if not closed:
        for r in (rows[0][::-1], rows[-1]):
            try:
                bm.faces.new(r)
            except ValueError:
                pass


def _edge_band(bm, E0, E1, N, H, bulge=None, closed=True):
    """r10: a soft cloth band whose two edges are given per station (E0 bottom, E1 top: points already standing off the
    surface under them) - so it follows a surface that curves across the band (a coat skirt swelling over the hips just
    under the belt) instead of being a flat strip in one tangent plane that dives into it. Same 6-vertex lens section as
    _cloth_band: a flat underside a hair under the edge line, a crowned top H (x bulge) over it."""
    L = len(E0)
    rows = []
    for k in range(L):
        e0, e1, n = E0[k], E1[k], N[k]
        h = H[k] * (bulge(k) if bulge else 1.0)
        rows.append([bm.verts.new(x) for x in (e0, e0.lerp(e1, 0.28) + n * (h * 0.75), e0.lerp(e1, 0.72) + n * (h * 0.75), e1,
                                               e0.lerp(e1, 0.75) - n * (H[k] * 0.12), e0.lerp(e1, 0.25) - n * (H[k] * 0.12))])
    segs = L if closed else L - 1
    for k in range(segs):
        r0, r1 = rows[k], rows[(k + 1) % L]
        for q in range(6):
            try:
                bm.faces.new((r0[q], r1[q], r1[(q + 1) % 6], r0[(q + 1) % 6]))
            except ValueError:
                pass
    return rows


def neck_rag(K, ctx, opts):
    """Tonino's neck rag (verify-r1: r4 stood up round the neck like a choker, high above the jumper, with a gap at the
    throat). A loosely tied loop settles where the body holds it up: for every angle the band drops down the neck
    until the neck/collar envelope is as wide as the loop, so it rests on the jumper's collar at the back, on the
    trapezius at the sides and sags into the V at the front. Soft rolled section with a wandering twist, a two-lobe
    knot at the side and two flat ragged ends lying on the jumper."""
    import random as _r
    m = ctx.m
    rg = _r.Random(opts.get('rag_seed', 5))
    mat = MT.fabric('rag', lin(opts.get('scarf', (0.36, 0.42, 0.46))), kind='canvas', rough=0.95, dirt=0.4, contrast=1.0)
    tops = [g for g in K.garments.values() if g.get('garment') == 'top']
    from mathutils.bvhtree import BVHTree
    def body_tree(keep):
        b = bmesh.new(); b.from_mesh(ctx.human.data); b.verts.ensure_lookup_table()
        bmesh.ops.delete(b, geom=[f for f in b.faces if not all(keep(ctx.dom[v.index]) for v in f.verts)], context='FACES')
        for g in tops:
            t = bmesh.new(); t.from_mesh(g.data); t.transform(g.matrix_world)
            me_ = bpy.data.meshes.new('_t'); t.to_mesh(me_); t.free(); b.from_mesh(me_); bpy.data.meshes.remove(me_)
        b.transform(ctx.human.matrix_world)
        tr = BVHTree.FromBMesh(b); b.free()
        return tr
    env = body_tree(lambda d: d != 'head')          # what holds the loop up: neck, trapezius, collar, chest (not the jaw)
    nb, nt = ctx.bone['neck_01']
    zb0 = m['neck_base_z']
    def axis(z):
        f = (z - nb.z) / max(1e-4, nt.z - nb.z)
        return nb + (nt - nb) * f
    def d_of(th):
        return Vector((math.sin(th), -math.cos(th), 0.0))
    def r_env(th, z):    # outermost surface (skin, shirt or jumper) at angle th, height z, from the neck axis
        c = axis(z); c = Vector((c.x, c.y, z)); d = d_of(th)
        hit, n, i, dist = env.ray_cast(c + d * 0.16, -d, 0.16)
        return (hit - c).length if hit is not None else None
    N = 30
    kdeg = opts.get('scarf_knot_deg', 40)
    ths = [math.radians(kdeg + k * 360 / N) for k in range(N)]
    # the loop: the bare neck a little above its base (neck faces only: the jaw and the trapezius are not the neck),
    # plus slack (a rag tied loosely)
    bmn = bmesh.new(); bmn.from_mesh(ctx.human.data); bmn.verts.ensure_lookup_table()
    bmesh.ops.delete(bmn, geom=[f for f in bmn.faces if not all(ctx.dom[v.index] == 'neck_01' for v in f.verts)], context='FACES')
    bmn.transform(ctx.human.matrix_world)
    neck_tree = BVHTree.FromBMesh(bmn); bmn.free()
    def r_neck(th, z):
        c = axis(z); c = Vector((c.x, c.y, z)); d = d_of(th)
        hit, n, i, dist = neck_tree.ray_cast(c + d * 0.12, -d, 0.12)
        return (hit - c).length if hit is not None else None
    neck = []
    for th in ths:
        rs = [r for r in (r_neck(th, zb0 + 0.015), r_neck(th, zb0 + 0.025)) if r]
        neck.append(max(rs) if rs else 0.05)
    neck = [(neck[(k - 1) % N] + 2 * neck[k] + neck[(k + 1) % N]) / 4 for k in range(N)]
    slack = opts.get('rag_slack', 0.013)
    H0 = opts.get('rag_thick', 0.0065)
    Z, R, NRM = [], [], []
    for k, th in enumerate(ths):
        front = max(0.0, math.cos(th)) ** 1.5                    # 1 at the throat .. 0 at the sides and back
        Rt = neck[k] + slack + 0.006 * front + H0 * 0.5
        z = zb0 + opts.get('rag_z0', 0.020)
        zmin = zb0 - 0.012 - 0.040 * front                      # the front may sag into the V, the back may not slide down
        while z > zmin:
            r = r_env(th, z)
            if r is not None and r >= Rt - H0 * 0.5:
                break
            z -= 0.002
        Z.append(z); R.append(Rt)
    for _ in range(3):                                           # a rag spans hollows: smooth the height round the loop
        Z = [(Z[(k - 1) % N] + 2 * Z[k] + Z[(k + 1) % N]) / 4 for k in range(N)]
    P = []
    for k, th in enumerate(ths):
        d = d_of(th)
        ra, rb = r_env(th, Z[k] + 0.012), r_env(th, Z[k] - 0.012)
        slope = ((ra or R[k]) - (rb or R[k])) / 0.024             # dr/dz of the surface it rests on
        n = (d - Vector((0, 0, 1)) * max(-1.5, min(1.5, slope))).normalized()
        c = axis(Z[k]); c = Vector((c.x, c.y, Z[k]))
        P.append(c + d * R[k] + n * opts.get('rag_lift', 0.0015))
        NRM.append(n)
    # verify-r2 ("a thick stiff blue ring with a lumpy two-ball knot"): a flat cloth, wider than it is thick, creased
    # where it bunches (narrower and fuller at 3 creases), its twist wandering more
    creases = [rg.uniform(0, 6.283) for _ in range(opts.get('rag_creases', 3))]
    def crease(th):
        return max([math.exp(-((math.atan2(math.sin(th - c), math.cos(th - c))) / 0.16) ** 2) for c in creases] + [0.0])
    W = [opts.get('rag_width', 0.034) * (1.0 + 0.18 * math.sin(2 * th + 0.7) + 0.25 * max(0.0, math.cos(th)) ** 2) * (1.0 - 0.32 * crease(th))
         + rg.uniform(-0.002, 0.002) for th in ths]
    H = [H0 * (0.85 + 0.3 * rg.random()) * (1.0 + 0.6 * crease(th)) for th in ths]
    ph = rg.uniform(0, 6.283)
    bm = bmesh.new()
    _cloth_band(bm, P, NRM, W, H, twist=lambda k: math.sin(3 * ths[k] + ph) * opts.get('rag_twist', 1.0),
                bulge=lambda k: 0.8 + 0.35 * abs(math.sin(5 * ths[k] + ph)), closed=True)
    # the knot: a square knot flattened on the loop at kdeg - two short cloth bands crossing over the loop (each
    # arched, wider than thick) round a small central wrap; not two balls
    p0, n0 = P[0], NRM[0]
    t0 = (P[1] - P[-1]).normalized()
    s0 = n0.cross(t0).normalized()
    if opts.get('rag_knot') == 'flat':
        # r7 (z-fighting): each layer of the knot lies ON the one under it with a real gap - the loop, the first
        # crossing band, the second, the wrap - instead of the bands sinking into the loop and each other at shallow
        # angles (the depth peel found their crossings within 0.3 mm over whole patches)
        # (_cloth_band's section spans -0.12 h .. +1.0 h x bulge about its centre line)
        gap = opts.get('rag_knot_gap', 0.0012)
        kh, arch = opts.get('rag_knot_h', 0.0030), 0.0015
        top = H[0] * (0.8 + 0.35 * abs(math.sin(5 * ths[0] + ph)))      # the loop's crest over its centre line
        hmax = kh * (0.8 + 0.4 * math.sin(math.pi / 3))                 # a knot band's fullest section (j = 1, 2)
        for ang, ln, wd in ((34, 0.034, 0.021), (-28, 0.030, 0.018)):
            lift = top + gap + 0.12 * hmax                               # its underside clears what it lies on
            dd = (t0 * math.cos(math.radians(ang)) + s0 * math.sin(math.radians(ang))).normalized()
            Pk = [p0 + dd * (ln * (j / 3 - 0.5)) + n0 * (lift + arch * math.sin(math.pi * j / 3)) for j in range(4)]
            _cloth_band(bm, Pk, [n0] * 4, [wd * (0.8 + 0.25 * math.sin(math.pi * j / 3)) for j in range(4)],
                        [kh * (0.8 + 0.4 * math.sin(math.pi * j / 3)) for j in range(4)],
                        twist=lambda k, a=ang: 0.25 * math.sin(k + a), closed=False)
            top = lift + arch * math.sin(math.pi / 3) + hmax              # its crest where the next one crosses it
        hw = 0.004
        Pw = [p0 + s0 * (0.008 * (j / 2 - 0.5)) + n0 * (top + gap + 0.12 * hw) for j in range(3)]
        _cloth_band(bm, Pw, [n0] * 3, [0.012, 0.014, 0.011], [hw * 0.85, hw, hw * 0.85], closed=False)
    else:
        for side, sc, rot in ((-1, 1.0, 14), (1, 0.85, -18)):
            R0 = geo.frame(n0, s0) @ Matrix.Rotation(math.radians(rot), 3, 'Z')
            r = 0.0125 * sc
            prof = [(0.0, r * 0.62)] + [(r * math.sin(math.pi * j / 4), r * 0.62 * math.cos(math.pi * j / 4)) for j in range(1, 4)] + [(0.0, -r * 0.35)]
            geo.add_lathe(bm, prof, geo.M_at(p0 + t0 * (side * 0.009) + n0 * 0.003, R0), segs=8, sx=1.35, sy=0.95)
    # two flat ragged ends hanging from under the knot down the front of the jumper (conformed, of unequal length)
    tt = geo.bvh_of(tops) if tops else env
    down = Vector((0, 0, -1))
    # r18 (verify-r12: in the crawl the left forearm lies under the chest and the 5-7 cm ends hanging down the jumper
    # cut across it in blue shards): `rag_tail_scale` shortens the ends so they stay on the collar bone, above where the
    # forearm passes under the chest
    tsc = opts.get('rag_tail_scale', 1.0)
    for side, ln, wd, flare, skew in ((-1, 0.068 * tsc, 0.026, -0.010, 0.012), (1, 0.052 * tsc, 0.022, 0.012, -0.010)):
        a = p0 + t0 * (side * 0.007) + n0 * 0.002 + down * 0.008
        Pe, Ne = [], []
        for j in range(5):
            f = j / 4
            q = a + down * (ln * f) + t0 * (flare * f + 0.004 * math.sin(f * 3 + side)) + n0 * 0.05
            hit, nn = geo.project(tt, q, -n0, far=0.09, fallback=False)
            if hit is None:
                hit, nn = q - n0 * 0.05, n0
            Pe.append(hit + nn * (opts.get('rag_end_lift', 0.003) + 0.0015 * f)); Ne.append(nn)
        _cloth_band(bm, Pe, Ne, [wd * (1.0 - 0.3 * j / 4) + rg.uniform(-0.002, 0.002) for j in range(5)],
                    [0.0035 * (1 - 0.3 * j / 4) for j in range(5)], twist=lambda k, side=side: 0.5 * side * math.sin(k * 1.3),
                    closed=False, skew_end=skew)
    o = K.finish(bm, 'kit_scarf', mat, weights='body')
    torso_only_weights(o)
    if opts.get('rag_weight_smooth'):
        # r12b (the r12 z-fight sweep: lying dead, the head tipped back, the rag's band folded over itself at the nape - its
        # crest took more neck than its underside, so each section turned over): the weights evened out over the band's
        # own edges, so a section moves as one piece and the band bends along its length instead
        smooth_weights(o, iters=int(opts['rag_weight_smooth']))
    log(f'neck rag: loop z {min(Z) - zb0:+.3f}..{max(Z) - zb0:+.3f} m from the neck base, r {min(R):.3f}..{max(R):.3f}, {tri_count(o)} tris')


def stone_pouch(bm, M):
    """drawstring canvas bag (0.11 x 0.09 x 0.06) hanging from the cord: rounded body, gathered neck, cord loop"""
    geo.add_box(bm, (0.105, 0.085, 0.055), M @ Matrix.Translation((0, -0.07, 0.03)), bevel=0.022, segs=3)
    geo.add_cyl(bm, 0.022, 0.016, 0.03, M @ Matrix.Translation((0, -0.018, 0.028)) @ Matrix.Rotation(math.radians(90), 4, 'X'), segs=8)
    geo.add_box(bm, (0.012, 0.03, 0.01), M @ Matrix.Translation((0, 0.004, 0.022)), bevel=0.003)   # drawstring loop over the cord


def sling_pad(bm, M):
    """the sling tucked under the belt beside the pouch: a leather pad and two cords hanging folded"""
    geo.add_box(bm, (0.03, 0.05, 0.006), M @ Matrix.Translation((0, -0.05, 0.012)), bevel=0.002)
    for x in (-0.009, 0.009):
        geo.add_cyl(bm, 0.0045, 0.0045, 0.12, M @ Matrix.Translation((x, -0.07, 0.008)) @ Matrix.Rotation(math.radians(90), 4, 'X'), segs=5)


def handbag(bm, M):
    """1940s leather shoulder bag: rounded box 0.22 x 0.16 x 0.07, flap over the front"""
    geo.add_box(bm, (0.22, 0.16, 0.065), M @ Matrix.Translation((0, -0.09, 0.034)), bevel=0.018, segs=2)
    # the flap over the top and front: r9 (verify-r4 sweep, kit_handbag > kit_handbag up to 860 px from behind): its back
    # face lay exactly on the body's (both at 1.5 mm) - now it starts 4 mm inside the body, so from behind only the
    # body's back shows and the flap's sides stand 2 mm proud of the body's, its front 6 mm
    # r10 (verify-r5 #18: the bag within 0.3 mm of itself in most hip and hem views): the flap stands 3 mm proud of the
    # body at the sides and its hidden back face sits 6 mm inside the body's, so no part of it runs along the body's
    # r10b (the zfight sweep: still 3500 px of the bag within 0.3 mm of itself, where the flap's rounded back edge dived
    # into the body's top at a grazing angle): the flap's top 4.5 mm over the body's, its back face 22 mm inside the
    # body's back (past the body's rounded edge), so the two rounded surfaces cross steeply, never along each other
    # r13 (verify-r8 z-fight: "kit_handbag > kit_handbag" A/B pixels where her fingers hold the bag in the walk): any
    # flap that dives into the body draws a line of equal depth where the two surfaces cross. The flap is now a leather
    # slab of its own, 3 mm thick, that never touches the body: over its top 1.6 mm clear, round its rounded front edge
    # and down the front 1.6 mm clear to 9.4 cm below the top, 3 mm wider than the body each side
    _bag_flap(bm, M, w=0.226, top=-0.01, back=0.0015, front=0.0665, r=0.018, gap=0.0016, t=0.003, drop=0.0935)


def _bag_flap(bm, M, w, top, back, front, r, gap, t, drop, segs=6):
    """an L-shaped slab (profile in the bag's y-z plane, swept along x) lying `gap` over the body's top and front, its
    corner following the body's rounded edge (radius r) at gap and gap + t; hinged a little in from the back edge"""
    import bmesh as _bm
    def path(off):
        P = [(top + off, back + r)]                                    # (y, z): along the top from the back
        cy, cz = top - r, front - r                                    # the rounded top-front edge's centre
        for k in range(segs + 1):
            a = (math.pi / 2) * (1 - k / segs)                         # 90 deg (up) -> 0 (front)
            P.append((cy + (r + off) * math.sin(a), cz + (r + off) * math.cos(a)))
        P.append((top - drop, front + off))                            # down the front
        return P
    inner, outer = path(gap), path(gap + t)
    ring = inner + outer[::-1]
    vs = {}
    for side, x in (('l', -w / 2), ('r', w / 2)):
        vs[side] = [bm.verts.new(M @ Vector((x, y, z))) for y, z in ring]
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((vs['l'][i], vs['l'][j], vs['r'][j], vs['r'][i]))
    bm.faces.new(vs['r'])
    bm.faces.new(vs['l'][::-1])


def bag_clasp(bm, M):
    # (r13: on the slab flap's front - its outer face 4.6 mm over the body's - its back sunk 1 mm into the flap)
    geo.add_cyl(bm, 0.007, 0.007, 0.008, M @ Matrix.Translation((0, -0.088, 0.0745)), segs=10)
    geo.add_box(bm, (0.02, 0.005, 0.004), M @ Matrix.Translation((0, -0.081, 0.0725)), bevel=0.001)


def shoe_laces(K, ctx, opts, loose=False, over=None):
    """r10 (verify-r5 #7: period footwear): laces across each shoe's instep, criss-crossed between two eyelet rows on the
    shoe's own surface (rays down onto the shoe), a knot at the top; loose (Tonino's cast-off army boots): the top pair
    undone, two lace ends hanging down the sides of the boot. Lifted 1.2 mm off the leather (real thickness)"""
    sh = K.garments.get('outfit_boots')
    if sh is None:
        return None
    # r20: over the oxford facings (oxford_facings) when the shoe has them - the laces lie on them, through eyelets
    tree = geo.bvh_of([sh] + ([over] if over is not None else []))
    col = lin(opts.get('laces', (0.08, 0.06, 0.05)))
    mat = MT.fabric('laces', col, kind='canvas', rough=0.9, dirt=0.2)
    bm = bmesh.new()
    eb = bmesh.new() if over is not None else None
    r = opts.get('lace_r', 0.0011)
    rows = opts.get('lace_rows', 3)
    for k in ('l', 'r'):
        ank = ctx.bone['foot_' + k][0]
        ball = ctx.bone['ball_' + k][0]
        fwd = Vector((ball.x - ank.x, ball.y - ank.y, 0)).normalized()
        lat = Vector((-fwd.y, fwd.x, 0))
        y0, y1 = opts.get('lace_from', 0.018), opts.get('lace_to', 0.060)
        half = opts.get('lace_half', 0.011)

        def on_shoe(d, s_):
            q = Vector((ank.x, ank.y, 0)) + fwd * d + lat * (s_ * half * (1.0 - 0.25 * (d - y0) / max(1e-6, y1 - y0)))
            hit, nrm, i, dd = tree.ray_cast(Vector((q.x, q.y, 0.30)), Vector((0, 0, -1)), 0.5)
            if hit is None:
                return None, None
            return hit + nrm * (r + 0.0012), nrm
        if opts.get('lace_style') == 'flat':
            # r17: the first pair in front of the boot's opening - a ray down through the opening found the insole
            # (the r16 top pair and its hanging ends lay inside the boot, at the insole)
            zu = ank.z - 0.01
            def upper(d):
                a, _na = on_shoe(d, -1); b, _nb = on_shoe(d, 1)
                return a is not None and b is not None and a.z > zu and b.z > zu
            d0 = y0
            if over is not None and over.get('lace_top_' + k) is not None:
                d0 = float(over['lace_top_' + k])               # r20: from the top of the facings
            elif opts.get('lace_from_open') and sh.get('u_open_' + k) is not None:
                # r19 (the aux's laced service shoes): an oxford's lacing starts at the front of its opening (the shoe
                # records where that is) - a ray down at the ankle found the rim behind it and the first pairs went down
                # through the opening onto the insole
                d0 = float(sh['u_open_' + k])
            while d0 < (y1 + 0.05 if opts.get('lace_from_open') else y1) and not upper(d0):
                d0 += 0.002
            d0 += opts.get('lace_open_margin', 0.007)          # clear of the opening's rim
            y1 = d0 + (y1 - y0); y0 = d0
        E = []
        for j in range(rows + 1):
            d = y0 + (y1 - y0) * j / rows
            a, na = on_shoe(d, -1); b, nb = on_shoe(d, 1)
            if a is None or b is None:
                continue
            E.append((a, b, (na + nb).normalized()))
        if len(E) < 2:
            continue
        if eb is not None:
            # r20: a japanned eyelet where each lace end goes through the facing: a short ring standing 0.5 mm proud
            er, eh = opts.get('eyelet_r', 0.0012), opts.get('eyelet_h', 0.0011)
            for a_, b_, _n in E:
                for p_ in (a_, b_):
                    hit, nrm, _i, _d = tree.find_nearest(p_)
                    if hit is not None:
                        geo.add_cyl(eb, er, er * 0.92, eh, geo.M_at(hit + nrm * (eh / 2 - 0.0006), geo.frame(nrm)), segs=8)
        start = 1 if loose else 0   # loose: the top pair is undone
        if opts.get('lace_style') == 'flat':
            _flat_laces(bm, tree, sh, E, start, lat, fwd, loose, opts)
            continue
        for j in range(start, len(E)):
            a, b, n_ = E[j]
            mid = a.lerp(b, 0.5) + n_ * 0.0012
            _tube(bm, [a, mid, b], r, segs=4)
            if j + 1 < len(E):     # the criss-cross to the next pair down the instep
                a2, b2, n2 = E[j + 1]
                _tube(bm, [a, a.lerp(b2, 0.5) + (n_ + n2).normalized() * 0.0016, b2], r, segs=4)
        a, b, n_ = E[start]
        knot = a.lerp(b, 0.5) + n_ * 0.0022
        geo.add_box(bm, (0.007, 0.005, 0.004), geo.M_at(knot, Matrix.Identity(3)), bevel=0.0018, segs=1)
        if loose:   # two lace ends hanging down the sides of the boot from the undone top eyelets
            for s_, p_ in ((-1, E[0][0]), (1, E[0][1])):
                out = lat * s_
                pts = [p_, p_ + out * 0.008 + Vector((0, 0, -0.012)), p_ + out * 0.012 + Vector((0, 0.004, -0.035))]
                _tube(bm, pts, r, segs=4)
        else:       # a small bow: two loops lying on the vamp
            for s_ in (-1, 1):
                pts = [knot, knot + lat * (s_ * 0.008) + fwd * 0.004 + n_ * 0.002, knot + lat * (s_ * 0.004) + fwd * 0.009 + n_ * 0.001]
                _tube(bm, pts, r * 0.9, segs=4)
    if eb is not None and eb.verts:
        em = MT.metal('eyelets', lin(opts.get('eyelets', (0.12, 0.115, 0.11))), rough=0.5, metal=0.6)
        oe = K.finish(eb, 'kit_eyelets', em, weights=sh if opts.get('weights_from_shoe') else 'body')
        oe['own_clearance'] = True
    elif eb is not None:
        eb.free()
    if not bm.verts:
        bm.free()
        return None
    o = K.finish(bm, 'kit_laces', mat, weights=sh if opts.get('weights_from_shoe') else 'body')
    o['own_clearance'] = True
    return o


def _slab(bm, top, bot):
    """a closed solid between two grids of points (rows x columns, the same shape): the top sheet, the bottom sheet and
    the four walls round their edge (obj_from_bm's normal recalculation turns every face outward)"""
    R, C = len(top), len(top[0])
    T = [[bm.verts.new(p) for p in row] for row in top]
    B = [[bm.verts.new(p) for p in row] for row in bot]
    for i in range(R - 1):
        for j in range(C - 1):
            bm.faces.new((T[i][j], T[i][j + 1], T[i + 1][j + 1], T[i + 1][j]))
            bm.faces.new((B[i][j], B[i + 1][j], B[i + 1][j + 1], B[i][j + 1]))
    ring = [(0, j) for j in range(C)] + [(i, C - 1) for i in range(1, R)] + [(R - 1, j) for j in range(C - 2, -1, -1)] + \
           [(i, 0) for i in range(R - 2, 0, -1)]
    for a, b in zip(ring, ring[1:] + ring[:1]):
        bm.faces.new((T[a[0]][a[1]], B[a[0]][a[1]], B[b[0]][b[1]], T[b[0]][b[1]]))


def oxford_facings(K, ctx, opts):
    """r20 (verify-r14 #4: the aux's shoes "still read as slip-on loafers: 4 painted pale dashes on a seamless vamp, no
    tongue/facings/throat, wide low opening"): a laced service shoe's lacing in geometry over the closed vamp - two
    eyelet facings (the quarters' lacing edges, `facing_t` proud of the vamp, their edges walls down into it) that close
    in to the throat, and between them the tongue, which stands up past the opening's front against the shin (it hides
    the stocking over the instep). The flat laces (shoe_laces) are laid over the facings and threaded through eyelets.
    All in the shoe's leather, weighted as the body under it. Returns the object (or None)"""
    sh = K.garments.get('outfit_boots')
    ox = opts.get('oxford')
    if sh is None or not ox:
        return None
    tree = geo.bvh_of([sh])
    ft = ox.get('facing_t', 0.0016)
    sink = ox.get('sink', 0.0007)
    g_top, g_min = ox.get('gap_top', 0.0026), ox.get('gap_min', 0.0004)
    w_top, w_bot = ox.get('out_top', 0.0135), ox.get('out_bot', 0.0095)
    L = ox.get('len', 0.040)
    NU, NW = ox.get('nu', 9), ox.get('nw', 4)
    tab_h, tab_lean = ox.get('tab_h', 0.0085), ox.get('tab_lean', 0.3)
    bm = bmesh.new()
    # r23: with `seam_color` the seam beads are their own piece (kit_shoe_seams, at the end): their own leather and the
    # shoe's weights, while the facings and the tongue keep the skin's (the tongue's tab leans on the shin)
    seam_bm = bmesh.new() if (ox.get('seam_bead') and ox.get('seam_color')) else None
    rows_info = {}
    for k in ('l', 'r'):
        ank = ctx.bone['foot_' + k][0]
        ball = ctx.bone['ball_' + k][0]
        fwd = Vector((ball.x - ank.x, ball.y - ank.y, 0)).normalized()
        lat = Vector((-fwd.y, fwd.x, 0))
        # a ray down through the opening finds the insole (~1 cm up); the instep at the throat lies 3-4 cm under the
        # ankle joint, so the test is a fixed height, not the ankle's
        zu = ox.get('insole_z', 0.028)
        u_open = float(sh.get('u_open_' + k, 0.05))

        def surf(d, w):
            q = Vector((ank.x, ank.y, 0)) + fwd * d + lat * w
            hit, nrm, _i, _d = tree.ray_cast(Vector((q.x, q.y, 0.30)), Vector((0, 0, -1)), 0.5)
            if hit is None or hit.z < zu:
                return None, None
            return hit, nrm
        # the facings' top: the first line in front of the opening where the whole lacing width lies on the upper
        d0 = u_open
        while d0 < u_open + 0.03 and not all(surf(d0, s_ * w_ * 1.05)[0] is not None for s_ in (-1, 1) for w_ in (g_top, w_top)):
            d0 += 0.001
        d0 += ox.get('top_margin', 0.0012)
        rows_info[k] = d0

        def gap(t):
            return g_min + (g_top - g_min) * (1 - t) ** 1.3

        def wout(t):
            return w_top + (w_bot - w_top) * t * t
        # the two facings: top sheet ft over the vamp, bottom sheet `sink` under it (buried), walls round them
        for s_ in (-1, 1):
            top, bot = [], []
            for i in range(NU):
                t = i / (NU - 1)
                d = d0 + L * t
                g, wo = gap(t), wout(t)
                rt, rb = [], []
                for j in range(NW):
                    w = g + (wo - g) * j / (NW - 1)
                    hit, nrm = surf(d, s_ * w)
                    if hit is None:
                        break
                    rt.append(hit + nrm * ft); rb.append(hit - nrm * sink)
                if len(rt) == NW:
                    top.append(rt); bot.append(rb)
            if len(top) >= 3:
                _slab(bm, top, bot)
        # the tongue: under the gap between the facings (its top sheet below theirs), on up past the opening's front
        # as a rounded tab leaning back against the shin, a real thickness all along
        tl, tk = ox.get('tongue_lift', 0.0005), ox.get('tongue_t', 0.0016)
        top, bot = [], []
        last = None
        for i in range(NU - 1, -1, -1):          # from the throat back to the top of the lacing
            t = i / (NU - 1)
            d = d0 + L * t
            wt = gap(t) + ox.get('tongue_under', 0.0016)
            rt, rb = [], []
            for w in (-wt, 0.0, wt):
                hit, nrm = surf(d, w)
                if hit is None:
                    break
                rt.append(hit + nrm * tl); rb.append(hit + nrm * (tl - tk))
            if len(rt) == 3:
                top.append(rt); bot.append(rb); last = (d, wt)
        if last is not None and len(top) >= 3:
            up = (Vector((0, 0, 1)) - fwd * tab_lean).normalized()
            nrm_tab = up.cross(lat).normalized()
            if nrm_tab.dot(fwd) < 0:
                nrm_tab = -nrm_tab
            base_t, base_b = top[-1], bot[-1]
            for h, wf in ((tab_h * 0.4, 1.0), (tab_h * 0.75, 0.93), (tab_h, 0.62)):
                rt = [base_t[1] + up * h + (base_t[c] - base_t[1]) * wf for c in range(3)]
                rb = [p - nrm_tab * tk for p in rt]
                top.append(rt); bot.append(rb)
            _slab(bm, top, bot)
        # r20: the seams that make it a shoe and not a slipper - the quarter's front edge from each facing's foot down
        # the side to the welt, and a toe cap stitched straight across the toe (ribbons on the leather, sunk at their
        # ends, `seam_t` proud)
        st_, sw_ = ox.get('seam_t', 0.0008), ox.get('seam_w', 0.0016)
        zs_ = ox.get('seam_floor', 0.011)                          # stop over the sole's top
        # r22 (verify-r16 #2: "dark slit lines and a notch near the toe" on the vamp): a seam's box ended square, its
        # walls a dark notch at each end and its 0.8 mm side a dark slit along the leather; with `seam_taper` the
        # stitched line narrows to a hair over the last quarter of its run at both ends
        _tp = ox.get('seam_taper', 0.0)

        def _sw_list(L_):
            if not _tp:
                return sw_
            q_ = max(1.0, L_ * _tp)
            return [sw_ * max(0.15, min(1.0, (k + 0.5) / q_, (L_ - k - 0.5) / q_)) for k in range(L_)]

        def around(d, th, zc=0.035, floor=None):
            # the upper's outer surface in the section at d, seen from angle th (0 = straight down from above, + = her left)
            # round a centre line zc high; None under `floor` (default `seam_floor`)
            dirv = lat * math.sin(th) + Vector((0, 0, math.cos(th)))
            c = Vector((ank.x, ank.y, zc)) + fwd * d
            hit, nrm, _i, _d = tree.ray_cast(c + dirv * 0.12, -dirv, 0.2)
            if hit is None or hit.z < (zs_ if floor is None else floor):
                return None, None
            return hit, nrm
        # r22 bead seams (`seam_bead`): the run is sampled every `seam_step` along the leather (the 9 / 15 samples of r20
        # spanned the upper's 1.5-2 cm facets, so a straight chord between two samples ran under every facet ridge and
        # the seam showed only in pieces - dashes and specks that read as cuts) and laid as a rounded bead (_bead) whose
        # crown sinks under the leather over the last `seam_end` of the run at each end
        bead = ox.get('seam_bead', False)
        seam_ends_bisect = bool(ox.get('seam_ends_bisect', False))   # r24 (run(): both ends found down to the floor)
        b_step, b_sink, b_end = ox.get('seam_step', 0.0015), ox.get('seam_sink', 0.0003), ox.get('seam_end', 0.004)
        # r22b: how deep the crown ends under the leather (`seam_end_depth`; r22 0.6 x the sink, 0.12 mm - the last 4 mm
        # of every run then lay within 0.3 mm under the leather, a near-coincident patch at each seam end)
        b_endd = ox.get('seam_end_depth', b_sink * 0.6)

        def run(pf, n0):
            # pf(f) -> (hit, nrm) for f in [0, 1]; the run as far as it stays on the leather, densified when bead
            P, N, F = [], [], []
            for i in range(n0):
                hit, nrm = pf(i / (n0 - 1))
                if hit is None:
                    if P:
                        break
                    continue
                P.append(hit); N.append(nrm); F.append(i / (n0 - 1))
            if not bead or len(P) < 3:
                return P, N
            # r24 (verify-r18 #4/#11): the run ended at its last coarse sample on the leather - up to 1/14 of the toe
            # cap's sweep short of its floor wherever the next sample fell under it. Both ends are found by bisection
            # between the last sample on the leather and the first one off it, so a seam runs right down to its floor
            f_a, f_b = F[0], F[-1]
            step = 1.0 / (n0 - 1)
            if seam_ends_bisect:
                for which in (0, 1):
                    good = f_a if which == 0 else f_b
                    bad = good - step if which == 0 else good + step
                    if bad < -1e-9 or bad > 1.0 + 1e-9:
                        continue
                    for _ in range(14):
                        mid = (good + bad) / 2
                        if pf(mid)[0] is not None:
                            good = mid
                        else:
                            bad = mid
                    if which == 0:
                        f_a = good
                    else:
                        f_b = good
            ln = sum((P[k + 1] - P[k]).length for k in range(len(P) - 1))
            n1 = max(n0, int(math.ceil(ln / b_step * (n0 - 1) / max(1, len(P) - 1))) + 1)
            if seam_ends_bisect:
                n1 = max(n1, int(math.ceil(n1 * (f_b - f_a) / max(1e-6, F[-1] - F[0]))))
            S = []                                   # (f, hit, nrm) along the run
            for i in range(n1):
                f = (f_a + (f_b - f_a) * i / (n1 - 1)) if seam_ends_bisect else i / (n1 - 1)
                hit, nrm = pf(f)
                if hit is None:
                    if S:
                        break
                    continue
                S.append((f, hit, nrm))
            # where the ray grazes the leather a small turn moves the hit a long way: bisect every gap longer than
            # 1.4 steps (a long chord would run under the leather's facets again), and every step that crosses a facet
            # ridge (the two hits' face normals > 8 deg apart) down to 0.4 mm, so a row sits on the ridge itself and
            # the bead's crown does not cut under it (r22: a gap in the quarter seam at the vamp's shoulder)
            for _pass in range(8):
                out_, grew = [S[0]], False
                for a_, b_ in zip(S, S[1:]):
                    dl_ = (b_[1] - a_[1]).length
                    if (dl_ > 1.4 * b_step or (dl_ > 0.0004 and a_[2].dot(b_[2]) < 0.990)) and b_[0] - a_[0] > 1e-5:
                        fm = (a_[0] + b_[0]) / 2
                        hm, nm = pf(fm)
                        if hm is not None:
                            out_.append((fm, hm, nm)); grew = True
                    out_.append(b_)
                S = out_
                if not grew:
                    break
            return [x[1] for x in S], [x[2] for x in S]

        def lay(P, N):
            if len(P) < 3:
                return
            if not bead:
                _strip(bm, P, N, _sw_list(len(P)), -0.0004, st_ + 0.0004)
                return
            s_acc = [0.0]
            for k in range(len(P) - 1):
                s_acc.append(s_acc[-1] + (P[k + 1] - P[k]).length)
            tot = s_acc[-1]
            lift, wid = [], []
            for sk in s_acc:
                e = min(sk, tot - sk) / max(1e-6, b_end)          # 0 at an end, 1 a full `seam_end` in
                ee = max(0.0, min(1.0, e))
                ee = ee * ee * (3 - 2 * ee)
                lift.append(-b_endd + (st_ + b_endd) * ee)
                wid.append(sw_ * (0.55 + 0.45 * ee))
            _bead(seam_bm if seam_bm is not None else bm, P, N, wid, lift, b_sink, nseg=ox.get('seam_nseg', 4),
                  prof=ox.get('seam_prof', 1.0))
            log(f'oxford seam bead: {len(P)} rows over {tot * 1000:.1f} mm, longest step '
                f'{max((P[k + 1] - P[k]).length for k in range(len(P) - 1)) * 1000:.2f} mm')
        if ox.get('quarter_seams', True):
            dq = d0 + L * ox.get('quarter_at', 0.9)
            for s_ in (-1, 1):
                hit0, _n0 = surf(dq, s_ * (wout(ox.get('quarter_at', 0.9)) - 0.001))
                th0 = math.atan2(s_ * (hit0 - Vector((ank.x, ank.y, 0)) - fwd * dq).dot(lat) * s_, hit0.z - 0.035) if hit0 is not None else s_ * 0.5

                def pq(f, s_=s_, th0=th0):
                    # (r23: `quarter_th`, how far round the side the quarter's edge runs - at 1.75 rad (r20) it ended
                    # 3 cm over the ground, half way down her inner side; on to the welt it stops at `seam_floor`)
                    return around(dq - ox.get('quarter_back', 0.012) * f * f, th0 + (s_ * ox.get('quarter_th', 1.75) - th0) * f)
                lay(*run(pq, 9))
        if ox.get('toe_cap', True):
            hit_t, _n = None, None
            for zt in (0.02, 0.016, 0.024):
                hit_t, _n, _i, _d = tree.ray_cast(Vector((ank.x, ank.y, zt)) + fwd * 0.40, -fwd, 0.5)
                if hit_t is not None:
                    break
            if hit_t is not None:
                dc = (hit_t - Vector((ank.x, ank.y, hit_t.z))).dot(fwd) - ox.get('cap_from_tip', 0.034)

                # r24 (verify-r18 #4/#11: on her inner side "the toe-cap seam still ends about 1-1.5 cm above the
                # welt"): the cap's seam stopped at `seam_floor` 8.5 mm - over the toe the welt's top is 4-5 mm up and
                # the upper turns in to it from 8 mm down (a crease), so the bead's sunk end left 5-6 mm of plain
                # leather over the welt; seen from the inner side (the big toe's upright wall) that read as a seam
                # stopping short. `cap_floor`: the toe cap's own floor, down in the crease, so it runs into the welt
                cf_ = ox.get('cap_floor', zs_)

                def pc(f):
                    th = -1.75 + 3.5 * f
                    return around(dc + ox.get('cap_curve', 0.004) * math.cos(th * 0.9), th, ox.get('cap_zc', 0.012), cf_)
                lay(*run(pc, 15))
    if not bm.verts:
        bm.free()
        return None
    # r23: `oxford.weights_from_shoe` (off for the guests) gives the facings, eyelets and laces the shoe's own weights
    # instead of the skin's - tried for verify-r17 #3 and left off: the tongue's tab, which leans on the shin, then
    # turned with the foot and stood out beside the stocking; only the seam beads (kit_shoe_seams below) take them
    o = K.finish(bm, 'kit_shoe_facings', sh.data.materials[0], weights=sh if ox.get('weights_from_shoe') else 'body')
    o['own_clearance'] = True
    if seam_bm is not None:
        # r23 (verify-r17 #3/#10/#18: on her inner side - away from the light - the 0.5 mm beads showed only as dark
        # cut lines, and only where the upper turns up into the light): the bead is the lapped edge of the leather, worn
        # a shade lighter than the panels it joins (`seam_color`) - a fine seam line in shade as in light - and it moves
        # as the leather under it does (the shoe's weights, interpolated over its nearest face; `seam_weights`)
        if seam_bm.verts:
            smat = MT.leather('oxford_seam', lin(ox['seam_color']), rough=ox.get('seam_rough', 0.5))
            if ox.get('seam_ao_floor') is not None:
                # r23b: the bead is ~2 atlas texels across and half of it lies under the leather (its sunk flanks and
                # flat underside, AO 0): those texels bled over its crown, which baked at AO 0 - the floor 0.55 - and
                # in the leather's sheen it drew a near-black line (raw AO ~0, against 0.6-0.9 on the upper around it).
                # Its texels take `seam_ao_floor` + (1 - floor) * AO (bake.py, as the hair's ao_floor); with `seam_rough`
                # under the upper's (0.3 for the aux) the crown catches a fine highlight, a burnished lapped edge
                smat['ao_floor'] = float(ox['seam_ao_floor'])
            so = K.finish(seam_bm, 'kit_shoe_seams', smat, weights=sh if ox.get('seam_weights', 'shoe') == 'shoe' else 'body')
            so['own_clearance'] = True
            log(f'oxford seams: {len(so.data.polygons)} faces, their own leather {ox["seam_color"]}')
        else:
            seam_bm.free()
    for k, d0 in rows_info.items():
        o['lace_top_' + k] = d0
    log(f'oxford facings: {len(o.data.polygons)} faces (tops {[round(v, 4) for v in rows_info.values()]})')
    return o


def _flat_laces(bm, tree, sh, E, start, lat, fwd, loose, opts):
    """r17 (verify-r11 #6: Tonino's lace ends "hang through/below the sole", the lacing "reads as scratched wire"): flat
    cotton laces (`lace_w` x `lace_t`, default 3.4 x 1.1 mm) lying ON the leather - every point of a lace is the boot's
    nearest surface point lifted `lace_lift` along its normal - straight across the instep between each eyelet pair
    (army boots' bar lacing: the runs between the pairs go under the facings, so no lace lies on another and no two
    meet at an eyelet), each bar sinking into the leather at its two eyelets (threaded through). Loose: the undone top
    pair's two ends run down the sides of the boot ON its surface and stop `lace_end_above` over the sole's top."""
    w, t = opts.get('lace_w', 0.0034), opts.get('lace_t', 0.0011)
    lift = opts.get('lace_lift', 0.0011)
    sink = -0.0010

    def run(a, b, n=4):
        P, N = [], []
        for i in range(n + 1):
            u = i / n
            hit, nrm, _i, _d = tree.find_nearest(a.lerp(b, u))
            if hit is None:
                continue
            e = min(1.0, min(u, 1.0 - u) / 0.2)                  # 0 at the eyelets -> 1 a fifth of the way in
            off = sink + (lift - sink) * (e * e * (3 - 2 * e))
            P.append(hit + nrm * off); N.append(nrm)
        if len(P) >= 2:
            _strip(bm, P, N, w, 0.0, t)
    for j in range(start, len(E)):
        a, b, _n = E[j]
        run(a, b)
    if loose:
        # the undone top pair's two ends: out over the instep to the side of the boot, then hanging down its side - each
        # point found on the leather by a ray from outside (straight down over the instep, turning to sideways over the
        # side), lifted `lace_lift` off it; they stop `lace_end_above` over the sole's top
        zs = [v.co.z for v in sh.data.vertices]
        z_stop = min(zs) + opts.get('lace_sole', 0.016) + opts.get('lace_end_above', 0.012)
        L_ = opts.get('lace_end_len', 0.036)
        reach = opts.get('lace_end_reach', 0.030)              # how far out from the eyelet the side is reached
        n = 9
        for s_, p_ in ((-1, E[0][0]), (1, E[0][1])):            # out of the undone top pair's eyelets
            out = (lat * s_).normalized()
            P, N = [], []
            for i in range(n + 1):
                u = i / n
                su = min(1.0, u / 0.45); su = su * su * (3 - 2 * su)
                q = p_ + out * (reach * su) + fwd * (0.006 * u) + Vector((0, 0, -L_ * max(0.0, (u - 0.25) / 0.75)))
                if q.z < z_stop:
                    break
                dout = (Vector((0, 0, 1)) * (1.0 - su) + out * su).normalized()
                hit, nrm, _i, _d = tree.ray_cast(q + dout * 0.08, -dout, 0.2)
                if hit is None or (hit - q).length > 0.035 or hit.z < z_stop:   # never through the opening
                    break
                e = min(1.0, u / 0.12)
                P.append(hit + nrm * (sink + (lift - sink) * (e * e * (3 - 2 * e)))); N.append(nrm)
            if len(P) >= 3:
                Wd = [w] * (len(P) - 1) + [w * 0.7]           # the aglet end a little narrower
                _strip(bm, P, N, Wd, 0.0, t)


def extra_lo(K, ctx, spec, items):
    m, opts = ctx.m, spec.get('outfit_opts', {})
    if 'laces' in items or 'laces_loose' in items:   # r10: laced shoes (Tonino's undone)
        fac = oxford_facings(K, ctx, opts) if opts.get('oxford') else None   # r20: the aux's service shoes
        shoe_laces(K, ctx, opts, loose='laces_loose' in items, over=fac)
    chest = ctx.bone['spine_03'][0].z
    belt = m['belt_z']
    if 'rope_belt' in items:   # Tonino: a twisted cord through the belt loops, knotted front-left (the belt went for food)
        cord = MT.fabric('cord', lin(opts.get('cord', (0.55, 0.48, 0.34))), kind='canvas', rough=0.95, dirt=0.35, contrast=1.2)
        zc = belt + opts.get('cord_dz', -0.01)
        pts = []
        for k in range(30):
            p, n = K.at_angle(zc + 0.004 * math.sin(k * 0.9), k * 360 / 30, tree=K.tree)
            pts.append(p + n * 0.006)
        pts.append(pts[0])
        bm = bmesh.new()
        _tube(bm, pts, 0.0055, segs=6)
        p, n, R0 = _place(K, zc, 24)
        geo.add_box(bm, (0.024, 0.02, 0.018), geo.M_at(p + n * 0.012, R0), bevel=0.007, segs=2)      # the knot
        for dx, ln, ang in ((-0.004, 0.09, 6), (0.008, 0.07, -10)):                                   # loose ends
            a = p + n * 0.014 + Vector((dx, 0, -0.01))
            b = a + Vector((math.sin(math.radians(ang)) * ln, 0, -ln))
            _tube(bm, [a, a.lerp(b, 0.5) + n * 0.004, b], 0.005, segs=5)
        K.finish(bm, 'kit_cord', cord, weights='body')
    if 'stone_pouch' in items:   # Tonino: drawstring stone bag on the left front hip, hanging from the cord; sling beside it
        canvas = MT.fabric('pouch', lin(opts.get('pouch', (0.48, 0.42, 0.32))), kind='canvas', rough=0.95, dirt=0.45)
        zc = belt - 0.01
        p, n, R0 = _place(K, zc, 58)
        bm = bmesh.new(); stone_pouch(bm, geo.M_at(p + n * 0.01, R0))
        K.finish(bm, 'kit_pouch', canvas, bone='pelvis')
        p, n, R0 = _place(K, zc, 36)
        bm = bmesh.new(); sling_pad(bm, geo.M_at(p + n * 0.006, R0))
        K.finish(bm, 'kit_sling', MT.leather('sling_leather', lin((0.30, 0.20, 0.12)), rough=0.8), bone='pelvis')
    if 'cig_packs_waist' in items:   # Tonino: two contraband packs tucked behind the cord at the front right
        paper = MT.solid('cig_paper', lin(opts.get('cig_paper', (0.70, 0.66, 0.54))), rough=0.75)
        band = MT.solid('cig_band', lin(opts.get('cig_band', (0.50, 0.16, 0.12))), rough=0.6)
        zc = belt - 0.01
        bmp, bmb = bmesh.new(), bmesh.new()
        # tucked into the waistband behind the cord (only the tops show, the cord crosses in front of them), front-right of
        # the fly: r2 had them 13 mm proud at the hip, where the hands rest in the idle, and they read as white cuffs.
        # r9 (verify-r4 #5: the two packs overlapped by 3 cm, their fronts within 0.3 mm of each other, labels and all):
        # side by side with a real gap - the second pack goes round the waist until its centre is a pack's width plus
        # `cig_gap` from the first (measured on the trousers, tilts included)
        gap_ = opts.get('cig_gap', 0.009)
        p1, n1, _ = _place(K, zc, -6)
        deg2 = -12.0
        while deg2 > -60:
            p2, n2, _ = _place(K, zc, deg2)
            if (p2 - p1).length >= 0.055 + gap_ + 0.085 * math.sin(math.radians(9)):
                break
            deg2 -= 0.5
        log(f'cig packs: at -6 and {deg2:.1f} deg, centres {(p2 - p1).length * 1000:.0f} mm apart')
        for deg, tilt, up in ((-6, 7, opts.get('cig_up', -0.026)), (deg2, -5, opts.get('cig_up', -0.026) - 0.007)):
            p, n, R0 = _place(K, zc, deg)
            # sunk 6 mm into the trousers' shell so the lower half disappears inside the waistband
            M = geo.M_at(p - n * opts.get('cig_in', 0.006) + Vector((0, 0, up)), R0) @ Matrix.Rotation(math.radians(tilt), 4, 'Z')
            geo.add_box(bmp, (0.055, 0.085, 0.02), M, bevel=0.002)
            # (r10b: the band 2 mm over the pack's faces, not 1)
            geo.add_box(bmb, (0.059, 0.018, 0.024), M @ Matrix.Translation((0, 0.024, 0)), bevel=0.001)
        K.finish(bmp, 'kit_cigs', paper, bone='pelvis')
        K.finish(bmb, 'kit_cigs_band', band, bone='pelvis')
    if 'elbow_patches' in items:   # Tonino: lighter darned patches on the jumper's elbows
        top = K.garments.get('outfit_tunic')
        tree = geo.bvh_of([top]) if top else K.tree
        mat = MT.fabric('patch', lin(opts.get('patches', (0.40, 0.36, 0.30))), kind='wool', contrast=1.2, dirt=0.3)
        for s_ in 'lr':
            el = ctx.bone['lowerarm_' + s_][0]
            up = (ctx.bone['upperarm_' + s_][0] - el).normalized()
            bm = bmesh.new()
            # r7 (z-fighting): a finer grid that follows the sleeve round the bent elbow, standing 2.4 mm off it (the
            # run's bent arm pushed the sleeve through the 3x3 patch: the jitter test flickered there)
            geo.conform_patch(bm, tree, el + Vector((0, 0.15, 0)), (0, -1, 0), up, 0.06, 0.075, opts.get('patch_off', 0.0048),
                              0.0012, nu=5, nv=5)
            K.finish(bm, 'kit_patch_' + s_, mat, weights='top')
    if 'neck_rag' in items:    # Tonino: a faded cotton rag tied loosely round the neck, knotted at the side, two short ragged ends
        neck_rag(K, ctx, opts)
    if 'coat_belt' in items:   # Grethe: the coat's own cloth belt with a brass buckle, over the bodice/skirt join
        top = K.garments.get('outfit_tunic')
        sk = K.garments.get('outfit_coatskirt')
        cloth = top.data.materials[0] if top and top.data.materials else MT.fabric('coat_belt', lin((0.16, 0.30, 0.34)), kind='wool')
        brass = MT.metal('buckle_brass', lin((0.62, 0.50, 0.28)), rough=0.45)
        if sk is not None:
            # r9 (verify-r4 #6a: "the belt reads as a flat slab"): a soft band of the coat's cloth with a crowned section
            # (_cloth_band), wandering a few mm up and down and a little lower at the front where it is pulled through the
            # buckle; a brass frame buckle; the tongue end through the buckle lying ON the band; a cloth loop at each seam.
            # r10 (verify-r5 #1/#17: the belt and its loops z-fought the coat skirt in the throw, the walk and even the idle
            # - the belt took the bodice's spine weights, the skirt top under it the pelvis', and the skirt's top ring stood
            # 2 cm out from the bodice under it): the bodice now ends just under the belt line and the skirt starts 1 cm
            # below it, one waist line with nothing under anything (guest_outfits civ_coat_cph); the belt lies `off` over
            # that line (across the 1 cm seam a bridge surface between the bodice's hem and the skirt's top), and the
            # belt, its loops, tongue and buckle, the bodice's band under it and the skirt's top (pelvis above the hinge)
            # all move as ONE rigid body with the pelvis - the clearances are kept exactly in every pose
            zc = belt + opts.get('belt_dz', 0.0)
            # (r10b: `off` 4.5 mm - between two of the 30 stations the band's chord sagged 1-2 mm towards the coat's sides)
            bw, bh, off = opts.get('belt_w', 0.036), opts.get('belt_h', 0.0034), opts.get('belt_off', 0.0045)
            NP = opts.get('belt_pts', 30)
            bridge = waist_bridge(K, top, sk, zc)
            tree = geo.bvh_of([top, sk] + ([bridge] if bridge else []))
            wob = [0.0022 * math.sin(k * 1.33 + 0.4) + 0.0013 * math.sin(k * 3.6 + 1.1) for k in range(NP)]
            # r10: per station the coat under the band's bottom, middle and top (rays at the three heights: the skirt
            # swells out over the hips right under the belt - a flat band laid on its centre line dived into it), in
            # cylinder coordinates round the coat's axis; the belt is taut: each edge rides over the highest coat within
            # two stations either side (the front overlap's step, a crease) and over the band's own middle, then the
            # rows are smoothed round the waist and never left under `off` over the surface
            cy_b = K.cy
            def rad(z, deg):
                p_, n_ = K.at_angle(z, deg, tree=tree)
                return math.hypot(p_.x, p_.y - cy_b)
            Zb, Zt, Rb, Rm, Rt = [], [], [], [], []
            for k in range(NP):
                deg = k * 360 / NP
                dip = -0.004 * max(0.0, math.cos(math.radians(deg))) ** 2    # sags towards the front
                z = zc + wob[k] + dip
                Zb.append(z - bw / 2); Zt.append(z + bw / 2)
                Rb.append(rad(z - bw / 2, deg)); Rm.append(rad(z, deg)); Rt.append(rad(z + bw / 2, deg))
            dil = lambda R: [max(R[(k + j) % NP] for j in (-2, -1, 0, 1, 2)) for k in range(NP)]
            Db, Dm, Dt = dil(Rb), dil(Rm), dil(Rt)
            Bo = [Db[k] + off for k in range(NP)]
            To = [Dt[k] + off for k in range(NP)]
            for k in range(NP):                        # the middle standing out further than both edges lifts the band
                lift = max(0.0, Dm[k] + off - (Bo[k] + To[k]) / 2)
                Bo[k] += lift; To[k] += lift
            for _ in range(2):
                Bo = [(Bo[k - 1] + Bo[k] * 2 + Bo[(k + 1) % NP]) / 4 for k in range(NP)]
                To = [(To[k - 1] + To[k] * 2 + To[(k + 1) % NP]) / 4 for k in range(NP)]
            Bo = [max(Bo[k], Rb[k] + off) for k in range(NP)]
            To = [max(To[k], Rt[k] + off) for k in range(NP)]
            E0, E1, N = [], [], []
            for k in range(NP):
                a = math.radians(k * 360 / NP)
                d_ = Vector((math.sin(a), -math.cos(a), 0.0))
                E0.append(Vector((0, cy_b, Zb[k])) + d_ * Bo[k]); E1.append(Vector((0, cy_b, Zt[k])) + d_ * To[k]); N.append(d_)
            P = [(E0[k] + E1[k]) / 2 for k in range(NP)]
            bm = bmesh.new()
            _edge_band(bm, E0, E1, N, [bh] * NP, bulge=lambda k: 1.0 + 0.12 * math.sin(k * 0.9), closed=True)
            ob = K.finish(bm, 'kit_belt', cloth, bone='pelvis')
            ob['own_clearance'] = True
            # the buckle: a brass frame lying over the band at the front, just to her right of centre; a few mm taller
            # than the band and standing on its crown (own clearance: placed with its thickness here)
            kb = int(round((360 - opts.get('buckle_deg', 8)) / 360 * NP)) % NP
            c, n = P[kb], N[kb]
            t = (P[(kb + 1) % NP] - P[kb - 1]).normalized()
            up = (E1[kb] - E0[kb]); up = (up - n * up.dot(n)).normalized()
            n = t.cross(up).normalized() if t.cross(up).dot(n) > 0 else -t.cross(up).normalized()
            band_top = bh * 0.9
            r = 0.0019
            fz = band_top + r + opts.get('buckle_gap', 0.0016)    # frame centre: a bar radius + a gap over the band's crown
            cf = c + n * fz
            hw, hh = opts.get('buckle_w', 0.042) / 2, opts.get('buckle_h', bw + 0.006) / 2
            C = [cf - t * hw - up * hh, cf + t * hw - up * hh, cf + t * hw + up * hh, cf - t * hw + up * hh]
            bm = bmesh.new()
            for i in range(4):
                _frame_bar(bm, C[i], C[(i + 1) % 4], n, r, segs=5)
            _frame_bar(bm, cf - t * hw * 0.15, cf + t * hw * 0.92, n, r * 0.7, segs=4)   # the prong across to the far side
            obk = K.finish(bm, 'kit_buckle', brass, bone='pelvis')
            obk['own_clearance'] = True
            # the tongue: through the buckle and on along the band to her left, ON it with a gap, a slanted cut end
            kt = [(kb + i) % NP for i in range(0, 4)]
            lift_t = band_top + 0.0018
            T0 = [P[i].lerp(E0[i], 0.94) + N[i] * lift_t for i in kt]
            T1 = [P[i].lerp(E1[i], 0.94) + N[i] * lift_t for i in kt]
            T0[-1] = T0[-1] - (P[kt[-1]] - P[kt[-2]]).normalized() * 0.012          # the slanted cut end
            bm = bmesh.new()
            rows_t = _edge_band(bm, T0, T1, [N[i] for i in kt], [bh * 0.8] * len(kt), closed=False)
            for r in (rows_t[0][::-1], rows_t[-1]):
                try:
                    bm.faces.new(r)
                except ValueError:
                    pass
            obt = K.finish(bm, 'kit_belt_tip', cloth, bone='pelvis')
            obt['own_clearance'] = True
            # loops at the side seams: a strip of the coat's cloth sewn on above the belt, wrapped over the band's crown and
            # sewn on again below it (r10: built over the band itself - the taut band rides out over the hips and laid on
            # the coat a loop went under it, its two ends sticking out above and below)
            bm = bmesh.new()
            for deg in (opts.get('loop_deg', 88), -opts.get('loop_deg', 88)):
                f = (deg % 360) / 360 * NP
                k0 = int(math.floor(f)) % NP; k1 = (k0 + 1) % NP; w_ = f - math.floor(f)
                e0 = E0[k0].lerp(E0[k1], w_); e1 = E1[k0].lerp(E1[k1], w_)
                nn = N[k0].lerp(N[k1], w_).normalized()
                crown = band_top * (1.0 + 0.12 * math.sin(k0 * 0.9)) + 0.0016
                a_ = math.radians(deg)
                lo, nlo = K.at_angle(e0.z - 0.007, deg, tree=tree)
                hi, nhi = K.at_angle(e1.z + 0.007, deg, tree=tree)
                lp = [lo + Vector((nlo.x, nlo.y, 0)).normalized() * 0.0008,
                      e0 + nn * (crown * 0.55), e0.lerp(e1, 0.3) + nn * crown, e0.lerp(e1, 0.7) + nn * crown,
                      e1 + nn * (crown * 0.55), hi + Vector((nhi.x, nhi.y, 0)).normalized() * 0.0008]
                _cloth_band(bm, lp, [nn] * len(lp), [0.013] * len(lp), [0.0016] * len(lp))
            ol = K.finish(bm, 'kit_belt_loops', cloth, bone='pelvis')
            ol['own_clearance'] = True
            if bridge is not None:
                bpy.data.objects.remove(bridge, do_unlink=True)
            # the bodice's band under the belt rides with it: pelvis only up to just above the belt, blending back to
            # its own weights 5 cm higher (arms keep theirs)
            import skirt_rig
            skirt_rig.rigid_band(top, z_full=zc + bw / 2 + 0.008, z_free=zc + bw / 2 + 0.06, cy=K.cy)
        else:
            K.belt(cloth, width=0.042, buckle_mat=brass, buckle=(0.034, 0.03))
    if 'coat_details' in items:   # Grethe: four buttons, the front edge, lapels + collar, two patch pockets on the skirt
        top = K.garments.get('outfit_tunic')
        sk = K.garments.get('outfit_coatskirt')
        cloth = top.data.materials[0]
        K.tunic_details(cloth, pleated=False, tabs=False, straps=False, buttons=True, lower_pockets=False,
                        breast_pockets=False, n_buttons=4, btn_top=m['neck_base_z'] - 0.11)
        if opts.get('lapel_style') == 'shawl':
            coat_shawl(K, ctx, top, cloth, opts)
        else:
            coat_lapels(K, ctx, top, cloth, opts)
        if sk is not None:
            coat_skirt_details(K, ctx, top, sk, cloth, opts)
    if 'aux_details' in items:    # Grethe in uniform: four buttons, two breast pockets (plain, no insignia)
        top = K.garments.get('outfit_tunic')
        K.tunic_details(top.data.materials[0], pleated=False, tabs=False, straps=False, buttons=True, lower_pockets=False,
                        breast_pockets=False, n_buttons=4, btn_top=m['neck_base_z'] - 0.10)
    if 'handbag' in items:   # Grethe: leather bag on the left hip, thin strap over the right shoulder (one dark diagonal)
        leather = MT.leather('handbag', lin(opts.get('bag', (0.22, 0.12, 0.07))), rough=0.5)
        # r18 (limbclear on the r18 aux: her left fingers 12-14 mm inside the bag in idle, smalltalk and crouch idle):
        # the bag hangs where a ray from the torso's centre line meets the coat at 80 deg, and that centre line (K.cy,
        # the mean of the coat's vertices at the belt) moved 2.9 cm back when the jacket's front lost two vertices there
        # (the bust fix) - the bag turned and hung 3.4 cm further back, under the hand the idles lay on it. `bag_cy`
        # pins the line the hand poses were measured on
        cy0 = K.cy
        if opts.get('bag_cy') is not None:
            K.cy = opts['bag_cy']
        # r19b (limbclear on the r19 aux: in crouch_walk t 0.234 her left index fingertip 2.01 mm inside the bag's outer
        # face, the tolerance 2.0 - the r19 jacket's denser waist turned the bag 2 deg on the coat and the body collapse
        # moved the fingertip): `bag_out` (m) the bag's stand-off from the coat (r18: 12 mm; it clears the cloth behind it
        # by 13.5 mm at the least)
        _bo = opts.get('bag_out', 0.012)
        K.hang('kit_handbag', 80, 0.10, handbag, leather, out=_bo)
        K.hang('kit_handbag_clasp', 80, 0.10, bag_clasp, MT.metal('clasp_brass', lin((0.86, 0.72, 0.40)), rough=0.35), out=_bo)
        K.cy = cy0
        # the strap is a sash: the coat's surface cut by the plane through the bag (front and back) and the top of the
        # right shoulder, found by rays from inside that plane outwards (verify-r1 round: r4's rays along fixed axes
        # met at the shoulder in a kink that stood off the lapel as a loose stick). Coat body + skirt only, no sleeves.
        top = K.garments.get('outfit_tunic')
        sk = K.garments.get('outfit_coatskirt') or K.garments.get('outfit_skirt')
        tree = geo.bvh_of([g for g in (top, sk) if g is not None]) if top is not None else K.torso_tree
        sx = ctx.bone['upperarm_r'][0].x * 0.62          # between the neck and the shoulder joint (wearer's right)
        bag_x, bag_z = 0.15, belt - 0.03
        arm_x = abs(ctx.bone['upperarm_r'][0].x) + 0.02
        def first_hit(cands):
            for q, d in cands:
                h, _n = geo.project(tree, q, d, far=0.6, fallback=False)
                if h is not None:
                    return h
            return None
        sh = first_hit([(Vector((sx + dx, K.cy, chest + 0.6)), (0, 0, -1)) for dx in (0.0, 0.01, -0.01, 0.02)])
        A = first_hit([(Vector((bag_x, K.cy - 0.6, bag_z + dz)), (0, 1, 0)) for dz in (0.0, 0.02, -0.02, 0.04)])
        Bk = first_hit([(Vector((bag_x, K.cy + 0.6, bag_z + dz)), (0, -1, 0)) for dz in (0.0, 0.02, -0.02, 0.04)])
        P = []
        if sh is not None and A is not None and Bk is not None:
            mid = (A + Bk) / 2
            c = mid + (sh - mid) * 0.38
            e1 = (sh - c).normalized()
            npl = (A - sh).cross(Bk - sh).normalized()
            e2 = npl.cross(e1).normalized()
            angA = math.atan2((A - c).dot(e2), (A - c).dot(e1))
            angB = math.atan2((Bk - c).dot(e2), (Bk - c).dot(e1))
            if angA * angB > 0:                           # both on one side: go round through the shoulder (angle 0)
                angB = angB - 2 * math.pi if angB > 0 else angB + 2 * math.pi
            N_ = 26
            for k in range(N_ + 1):
                a = angA + (angB - angA) * k / N_
                d = e1 * math.cos(a) + e2 * math.sin(a)
                h, n = geo.project(tree, c + d * 0.45, -d, far=0.45, fallback=False)
                if h is None or abs(h.x) > arm_x or (h - c).length > 0.42:
                    continue
                P.append((h, n))
            for _ in range(2):                            # a leather strap is taut: relax the path, keep it on the coat
                Q = [P[0]]
                for k in range(1, len(P) - 1):
                    q = (P[k - 1][0] + P[k][0] * 2 + P[k + 1][0]) / 4
                    loc, nn, ii, dd = tree.find_nearest(q)
                    Q.append((loc if loc is not None else q, nn if nn is not None else P[k][1]))
                Q.append(P[-1])
                P = Q
        log('handbag strap:', len(P), 'points', 'shoulder', sh is not None, 'front', A is not None, 'back', Bk is not None)
        bm = bmesh.new()
        if len(P) >= 2:
            _strip(bm, [p for p, n in P], [n for p, n in P], 0.02, 0.0045, 0.004)   # already on the cloth: no re-projection
        o = K.finish(bm, 'kit_handbag_strap', leather)
        torso_only_weights(o)      # a strap over the shoulder must never follow the arm (r2/r3: 40 cm spikes off the shoulder)
        if getattr(ctx, 'skirt_rig', False) and sk is not None:
            # r8: the bag hangs over the skirt and rides on it (one rigid set of the skirt's weights where it hangs: the
            # skirt's side moves with her leg and went through a bag fixed to the pelvis); the strap's lower end follows
            # it down, the rest of the strap lies on the skirt where it crosses it
            import skirt_rig
            bag = [x for x in K.objs if x.name.split('.')[0] in ('kit_handbag', 'kit_handbag_clasp')]
            skirt_rig.follow_skirt(bag, sk, ctx.rig, rigid=True)
            bw = skirt_rig._weights_of(bag[0], 0) if bag else {}
            zb = max((bag[0].matrix_world @ v.co).z for v in bag[0].data.vertices) if bag else belt
            # (r10c: down from the top of the skirt's blend band - the coat there now moves with the spokes too)
            skirt_rig.follow_skirt([o], sk, ctx.rig, reach=0.02, below=skirt_rig.hinge(ctx.rig).z + sk.get('skirt_above', skirt_rig.ABOVE))
            if bw:
                skirt_rig.blend_to(o, bw, zb + 0.06, zb)
    if 'wristwatch_l' in items:   # Grethe: a small steel wristwatch on a brown strap, just below the left cuff
        h = ctx.bone['hand_l'][0]
        e = ctx.bone['lowerarm_l'][0]
        d = (h - e).normalized()
        c = h - d * opts.get('watch_up', 0.016)
        # r18 (verify-r12: "in the throw the strap hangs as a loose ring off the wrist, a gap above the skin, the case
        # dangling below"): the rays below measured the wrist on the WHOLE MakeHuman mesh - its tights helper (a sleeve
        # 5-12 mm outside the skin, deleted later) - so the strap was sized round the helper, a ring standing up to 12 mm
        # off the skin in every pose. They now meet the visible skin only (ctx.bvh)
        tree = ctx.bvh if opts.get('watch_skin_rays', True) else geo.bvh_of([ctx.human])
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
        x = d.cross(up).normalized(); y = d.cross(x).normalized()
        # the wrist's own radius per angle: short rays from 5 cm out towards the wrist axis, no fallback (r2's ribbon
        # projected from 50 cm out, hit the hip in the A pose and drew a 40 cm needle rigid on the forearm)
        NW = opts.get('watch_segs', 20)
        P, N, R = [], [], []
        for k in range(NW):
            a = 2 * math.pi * k / NW
            o_ = x * math.cos(a) + y * math.sin(a)
            hit, n, i, dist = tree.ray_cast(c + o_ * 0.05, -o_, 0.05)
            R.append((hit - c).length if hit is not None else None)
        rv = [r_ for r_ in R if r_ is not None]
        rm = sum(rv) / len(rv) if rv else 0.026
        R = [r_ if r_ is not None else rm for r_ in R]
        R = [(R[(k - 1) % NW] + 2 * R[k] + R[(k + 1) % NW]) / 4 for k in range(NW)]   # a strap does not follow pores
        for k in range(NW):
            a = 2 * math.pi * k / NW
            o_ = x * math.cos(a) + y * math.sin(a)
            P.append(c + o_ * (min(R[k], 0.04) + opts.get('watch_lift', 0.0015))); N.append(o_)
        P.append(P[0]); N.append(N[0])
        log(f'wristwatch: strap round the skin at {min(R) * 1000:.1f}..{max(R) * 1000:.1f} mm from the wrist axis')
        bm = bmesh.new()
        _strip(bm, P, N, opts.get('watch_strap_w', 0.014), 0.0, opts.get('watch_strap_t', 0.002))
        # r17 (verify-r11 #4: "a brown strap spike pokes out of the wrist skin"): rigid on the forearm the strap stayed
        # put while the wrist skin (part hand-weighted) swelled past it when the hand bent; `watch_skinned` gives the
        # strap and the case the wrist skin's own weights, so they ride on it
        wb = None if opts.get('watch_skinned') else 'lowerarm_l'
        K.finish(bm, 'kit_watch_strap', MT.leather('watch_strap', lin((0.26, 0.15, 0.08)), rough=0.6), weights='body', bone=wb)
        # r18: the dial on the BACK of the wrist (r10-r17 put it at a fixed angle that fell on the palm side in the
        # A pose): the side away from the palm, the palm's normal being across the hand from the thumb (left hand: d x t)
        tb = ctx.bone.get('thumb_01_l') or ctx.bone.get('thumb_02_l')
        if tb is not None:
            tdir = tb[0] - h
            tdir = (tdir - d * tdir.dot(d)).normalized()
            back = -(d.cross(tdir)).normalized()
            k = max(range(NW), key=lambda k_: (x * math.cos(2 * math.pi * k_ / NW) + y * math.sin(2 * math.pi * k_ / NW)).dot(back))
        else:
            k = NW // 4
        a = 2 * math.pi * k / NW
        o_ = x * math.cos(a) + y * math.sin(a)
        bm = bmesh.new()
        # (r10b: the case's back 1 mm clear of the strap's face, not lying in it); r18: a lady's 18 mm case, 5 mm deep
        cr, ch = opts.get('watch_case_r', 0.009), opts.get('watch_case_h', 0.005)
        geo.add_cyl(bm, cr, cr * 0.96, ch, geo.M_at(P[k] + o_ * (opts.get('watch_strap_t', 0.002) + 0.001 + ch / 2), geo.frame(o_, d)), segs=14)
        K.finish(bm, 'kit_watch', MT.metal('watch_steel', lin((0.62, 0.62, 0.60)), rough=0.3), weights='body', bone=wb)


def waist_bridge(K, top, sk, zc, n=48):
    """r10: a temporary ring surface across the 1 cm seam between the bodice's hem and the coat skirt's top (nothing
    lies there - the belt covers it), so the belt and its loops have a surface to lie on all the way across: per angle
    the bodice's radius 1.2 cm over the seam and the skirt's 1.2 cm under it, joined straight. Removed after use."""
    if top is None or sk is None:
        return None
    zb = max((sk.matrix_world @ v.co).z for v in sk.data.vertices)          # the skirt's top
    zt = zb + 0.010                                                          # (the bodice's hem is 1 cm higher)
    t_top, t_sk = geo.bvh_of([top]), geo.bvh_of([sk])
    rows = []
    for z, tr in ((zt + 0.012, t_top), (zb - 0.012, t_sk)):
        ring = []
        for k in range(n):
            a = 2 * math.pi * k / n
            d = Vector((math.sin(a), -math.cos(a), 0))
            o = Vector((0, K.cy, z)) + d * 0.6
            hit, nrm = geo.project(tr, o, -d, far=0.6, fallback=False)
            ring.append(hit if hit is not None else None)
        known = [p for p in ring if p is not None]
        if not known:
            return None
        rows.append([p if p is not None else known[0] for p in ring])
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    for k in range(n):
        bm.faces.new((vs[0][k], vs[0][(k + 1) % n], vs[1][(k + 1) % n], vs[1][k]))
    me = bpy.data.meshes.new('_waist_bridge'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('_waist_bridge', me)
    bpy.context.scene.collection.objects.link(o)
    return o


TORSO_BONES = ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01')


def smooth_weights(o, iters=6, factor=0.5):
    """r12b: Laplacian smoothing of a kit piece's skin weights over its own edges (`iters` rounds, each vertex moved
    `factor` of the way to its neighbours' mean), renormalised and cut to the 4 largest influences."""
    me = o.data
    n = len(me.vertices)
    nbr = [[] for _ in range(n)]
    for e in me.edges:
        a, b = e.vertices
        nbr[a].append(b); nbr[b].append(a)
    used = sorted({g.group for v in me.vertices for g in v.groups if g.weight > 0})
    col = {gi: c for c, gi in enumerate(used)}
    W = [[0.0] * len(used) for _ in range(n)]
    for v in me.vertices:
        for g in v.groups:
            if g.group in col:
                W[v.index][col[g.group]] = g.weight
    for _ in range(iters):
        W2 = []
        for i in range(n):
            if not nbr[i]:
                W2.append(W[i]); continue
            k = len(nbr[i])
            W2.append([W[i][c] * (1 - factor) + factor * sum(W[j][c] for j in nbr[i]) / k for c in range(len(used))])
        W = W2
    for i in range(n):
        top = sorted(((W[i][c], c) for c in range(len(used)) if W[i][c] > 1e-4), reverse=True)[:4]
        tot = sum(w for w, _ in top) or 1.0
        for gi in used:
            o.vertex_groups[gi].remove([i])
        for w, c in top:
            o.vertex_groups[used[c]].add([i], w / tot, 'REPLACE')


def torso_only_weights(o, keep=TORSO_BONES, fallback='spine_03'):
    """drop every arm / leg / head influence from a kit piece and renormalise what is left (straps lying on the torso)."""
    names = {g.index: g.name for g in o.vertex_groups}
    for nm in keep:
        if nm not in o.vertex_groups:
            o.vertex_groups.new(name=nm)
    gi = {g.name: g.index for g in o.vertex_groups}
    for v in o.data.vertices:
        w = {names.get(g.group, ''): g.weight for g in v.groups}
        kept = {k: x for k, x in w.items() if k in keep and x > 0}
        tot = sum(kept.values())
        for k in w:
            if k and k in gi:
                o.vertex_groups[k].remove([v.index])
        if tot <= 1e-6:
            o.vertex_groups[fallback].add([v.index], 1.0, 'REPLACE')
        else:
            for k, x in kept.items():
                o.vertex_groups[k].add([v.index], x / tot, 'REPLACE')


def coat_neck_edge(top, ctx, zlo, zhi, inset=0.003):
    """the coat's neckline (V + back of the neck) as an ordered list of points on its cloth surface, starting at the V
    bottom and going up her right side first: its open boundary loop near the neck, each boundary vertex replaced by the
    rim's lip (the neighbour furthest from the body), moved `inset` into the opening so the band overhangs the cut"""
    bm = bmesh.new(); bm.from_mesh(top.data); bm.transform(top.matrix_world)
    bm.verts.ensure_lookup_table()
    near = lambda v: zlo < v.co.z < zhi and abs(v.co.x) < 0.16
    bedges = [e for e in bm.edges if e.is_boundary and near(e.verts[0]) and near(e.verts[1])]
    adj = {}
    for e in bedges:
        a_, b_ = e.verts
        adj.setdefault(a_, []).append(b_); adj.setdefault(b_, []).append(a_)
    if not adj:
        bm.free()
        return []
    # walk the longest chain / loop
    start = min(adj, key=lambda v: (v.co.z if v.co.y < 0 else 9.0))     # the V bottom: lowest boundary point in front
    loop, prev, cur = [start], None, start
    for _ in range(len(adj) + 2):
        nxt = [w for w in adj[cur] if w is not prev]
        if not nxt or nxt[0] is start:
            break
        prev, cur = cur, nxt[0]
        loop.append(cur)
    if len(loop) > 2 and loop[1].co.x > 0:                              # up her right side (x < 0) first
        loop = [loop[0]] + loop[1:][::-1]
    pts = []
    for v in loop:
        best, bd = v.co.copy(), -1.0
        for e in v.link_edges:
            w = e.other_vert(v)
            if e.is_boundary:
                continue
            loc, n, i, d = ctx.bvh.find_nearest(w.co)
            if d is not None and d > bd:
                best, bd = w.co.copy(), d
        pts.append(best)
    bm.free()
    # into the opening by `inset`: towards the previous/next mean's inner side is not defined here, so pull towards the
    # neck axis horizontally (the opening is always nearer the neck than the coat)
    cy = sum(p.y for p in pts) / max(1, len(pts))
    out = []
    for p in pts:
        d = Vector((-p.x, cy - p.y, 0))
        out.append(p + (d.normalized() * inset if d.length > 1e-6 else Vector()))
    for _ in range(3):
        out = [out[0]] + [(out[k - 1] + 2 * out[k] + out[k + 1]) / 4 for k in range(1, len(out) - 1)] + [out[-1]]
    return out


def coat_shawl(K, ctx, top, cloth, opts):
    """Grethe's coat, verify-r1 ("spiky collar"): r4's separate lapel flaps were projected per ray onto the decimated coat
    and broke into shards. A soft shawl collar instead: one rolled cloth band lying on the coat, up the right side of the
    V (its inner edge on the V's edge), round the back of the neck on the shoulders, down the left side; narrow at the V
    bottom, widest across the chest.
    r8 (verify-r3, "teeth" along the collar and two "hooks" on the chest): r7 set every point of the band on the
    decimated coat one by one and then let layers.clearance push single vertices out by up to 10 mm, so its edges came
    out ragged (the teal teeth along the blouse collar), and its line turned a corner where the V met the shoulder
    neckline (the hooks). Now the roll line is one smooth spline from the top button up the V, round the neck point on a
    wide curve, round the back of the neck and down again; every cross-section stands off the coat as a whole (the
    largest clearance its underside needs, smoothed along the band), so the edges stay straight lines on the cloth."""
    m = ctx.m
    vw, vs = 0.010, 0.32
    zc = m['neck_base_z'] - opts.get('coat_v_depth', 0.10)
    nb = m['neck_base_z']
    tree = geo.bvh_of([top])
    zn = nb - 0.016                       # the roll line round the neck: just under the coat's neckline cut
    wv0, wv1, wb = opts.get('shawl_w', (0.014, 0.046, 0.040))
    gap = opts.get('shawl_gap', 0.003)

    def on_coat(q, d):
        hit, n = geo.project(tree, q - d * 0.5, d, far=0.8, fallback=False)
        return hit, n

    # the ROLL LINE (the band's inner edge) is the coat's own neckline edge: the open boundary round the V and the back
    # of the neck, taken at the cloth surface (the lip of its rim fold), in order, cut at the V bottom and smoothed. Each
    # section then grows outwards from it (n x t points away from the opening all along), so the band's inner edge
    # covers the coat's V and neckline rims (r8: analytic keys guessed the neckline and looped the band when they missed)
    keys = coat_neck_edge(top, ctx, zc - 0.012, nb + 0.02)
    log(f'coat shawl: roll line along the coat\'s neckline edge, {len(keys)} points')

    def catmull(P, n_out):
        """Catmull-Rom through P, resampled to n_out points evenly along its length"""
        dense = []
        for i in range(len(P) - 1):
            p0 = P[max(0, i - 1)]; p1 = P[i]; p2 = P[i + 1]; p3 = P[min(len(P) - 1, i + 2)]
            for k in range(12):
                u = k / 12
                u2, u3 = u * u, u * u * u
                dense.append(0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3))
        dense.append(P[-1])
        acc = [0.0]
        for a_, b_ in zip(dense[:-1], dense[1:]):
            acc.append(acc[-1] + (b_ - a_).length)
        out, j = [], 0
        for k in range(n_out):
            s_ = acc[-1] * k / (n_out - 1)
            while j < len(acc) - 2 and acc[j + 1] < s_:
                j += 1
            f = (s_ - acc[j]) / max(1e-9, acc[j + 1] - acc[j])
            out.append(dense[j].lerp(dense[j + 1], min(1.0, max(0.0, f))))
        return out, acc[-1]

    NP = opts.get('shawl_pts', 34)
    P, total = catmull(keys, NP)
    # onto the coat (nearest point) with its normal, a little smoothed: the band follows the cloth, not its facets
    PN = []
    for p in P:
        loc, nn, i, d = tree.find_nearest(p)
        PN.append((loc if loc is not None else p, nn if nn is not None else Vector((0, 0, 1))))
    P = [p for p, n in PN]
    N = [n for p, n in PN]
    for _ in range(4):
        N = [N[0]] + [(N[k - 1] + 2 * N[k] + N[k + 1]).normalized() for k in range(1, len(N) - 1)] + [N[-1]]
    # width along the band: narrow at the top button, widest across the chest, a little less round the back
    W = []
    for k in range(NP):
        u = k / (NP - 1)
        e = min(u, 1 - u) * 2            # 0 at either button end, 1 at the back of the neck
        if e < 0.42:
            W.append(wv0 + (wv1 - wv0) * (e / 0.42) ** 0.75)
        else:
            W.append(wv1 + (wb - wv1) * (e - 0.42) / 0.58)
    H = [opts.get('shawl_h', 0.006)] * NP
    R = P                                                # the roll line; the band's centres lie half a width outside it
    C = []
    for k in range(NP):
        t = (R[min(NP - 1, k + 1)] - R[max(0, k - 1)]).normalized()
        n = (N[k] - t * N[k].dot(t)).normalized()
        c = R[k] + n.cross(t).normalized() * (W[k] * 0.5)
        loc, nn, i, d = tree.find_nearest(c)
        C.append(loc if loc is not None else c)
    P = C
    # whole sections off the coat: the clearance each section's underside needs, smoothed along the band
    need = []
    for k in range(NP):
        a = P[min(NP - 1, k + 1)] - P[max(0, k - 1)]
        t = a.normalized()
        n = (N[k] - t * N[k].dot(t)).normalized()
        sd = n.cross(t).normalized()
        worst = 0.0
        for f in (-0.5, -0.25, 0.0, 0.25, 0.5):
            q = P[k] + sd * (W[k] * f) - n * (H[k] * 0.12)
            loc, nn, i, d = tree.find_nearest(q)
            if loc is None:
                continue
            s = (q - loc).dot(nn)
            worst = max(worst, gap - s)
        need.append(max(0.0, worst))
    for _ in range(3):
        need = [need[0]] + [max(need[k], (need[k - 1] + 2 * need[k] + need[k + 1]) / 4) for k in range(1, NP - 1)] + [need[-1]]
    P2 = [p + n * dd for p, n, dd in zip(P, N, need)]
    log(f'coat shawl: {NP} sections, {total:.3f} m, stand-off {min(need) * 1000:.1f}..{max(need) * 1000:.1f} mm')
    bm = bmesh.new()
    _cloth_band(bm, P2, N, W, H, bulge=lambda k: 1.0, closed=False)
    o = K.finish(bm, 'outfit_lapels', cloth)
    o['own_clearance'] = True            # layers.clearance leaves it alone: it stands off the coat as a whole
    torso_only_weights(o)


def coat_lapels(K, ctx, top, cloth, opts):
    """Grethe's coat: lapels turned back along both sides of the V, and a lying collar round the back of the neck. Each lapel
    is a strip from the V edge outwards, widest at the collar (6 cm), its outer edge lifted (a turned-back flap, not paint)."""
    m = ctx.m
    chest = ctx.bone['spine_03'][0].z
    vw, vs = 0.010, 0.32
    zc = m['neck_base_z'] - opts.get('coat_v_depth', 0.10)
    nb = m['neck_base_z']
    tree = geo.bvh_of([top])
    bm = bmesh.new()
    NV, NU = 7, 2
    clean = opts.get('lapel_clean', True)
    top_gap = 0.014 if clean else 0.004
    for s_ in (1, -1):
        grid = []
        for j in range(NV + 1):
            t = j / NV
            z = zc + 0.004 + t * (nb - top_gap - zc)
            xin = vw + (z - zc) * vs + 0.0015
            w = 0.010 + opts.get('lapel_w', 0.052) * t ** 0.8
            if clean:   # verify-r1 ("spiky collar"): the flap's outer corner stays on the chest, off the shoulder slope
                w = min(w, 0.085 - xin)
            row = []
            for i in range(NU + 1):
                u = i / NU
                x = s_ * (xin + w * u)
                hit, n = geo.project(tree, Vector((x, K.cy - 0.5, z)), (0, 1, 0), far=0.6, fallback=False)
                if hit is None and clean and row:          # a miss: continue the row along the coat, never jump
                    ph, pn, pu = row[-1]
                    hit, n = ph + Vector((s_ * w / NU, 0, 0)), pn
                elif hit is None:
                    hit, n = geo.project(tree, Vector((x, K.cy - 0.5, z)), (0, 1, 0), far=0.6)
                row.append((hit, n, u))
            grid.append(row)
        if clean:   # cloth, not crumpled paper: relax the grid along the lapel and settle it back on the coat
            for _ in range(2):
                g2 = []
                for j, row in enumerate(grid):
                    nr = []
                    for i, (hit, n, u) in enumerate(row):
                        a = grid[max(0, j - 1)][i][0]; b = grid[min(NV, j + 1)][i][0]
                        q = hit * 0.5 + (a + b) * 0.25
                        loc, nn, ii, dd = tree.find_nearest(q)
                        nr.append((loc if loc is not None else q, nn if nn is not None else n, u))
                    g2.append(nr)
                grid = g2
        if clean:   # one smooth normal field per lapel (per-ray normals of the decimated coat fanned the flap into shards)
            nav = Vector((0, 0, 0))
            for row in grid:
                for hit, n, u in row:
                    nav += n
            nav = (nav.normalized() * 0.6 + Vector((0, -1, 0)) * 0.4).normalized()
            grid = [[(hit, nav, u) for hit, n, u in row] for row in grid]
        tops, bots = [], []
        for row in grid:
            rt, rb = [], []
            for hit, n, u in row:
                lift = (0.002 + 0.003 * u) if clean else (0.0025 + 0.0045 * u)   # the fold at the V edge, the outer edge stands off
                rt.append(bm.verts.new(hit + n * (lift + 0.003)))
                rb.append(bm.verts.new(hit + n * 0.0015))
            tops.append(rt); bots.append(rb)
        for j in range(NV):
            for i in range(NU):
                f = (tops[j][i], tops[j][i + 1], tops[j + 1][i + 1], tops[j + 1][i])
                bm.faces.new(f if s_ > 0 else f[::-1])
        # edge walls (cloth thickness): outer edge, top edge and bottom tip
        for j in range(NV):
            for i in (NU,):
                f = (tops[j][i], bots[j][i], bots[j + 1][i], tops[j + 1][i])
                bm.faces.new(f if s_ > 0 else f[::-1])
            f = (tops[j][0], tops[j + 1][0], bots[j + 1][0], bots[j][0])
            bm.faces.new(f if s_ > 0 else f[::-1])
        for i in range(NU):
            f = (tops[NV][i], tops[NV][i + 1], bots[NV][i + 1], bots[NV][i])
            bm.faces.new(f if s_ > 0 else f[::-1])
    # the collar lying round the back of the neck, joining the lapel tops (one band over the shoulder line)
    pts = []
    zcol = nb - 0.022
    for k in range(15):
        deg = 34 + k * (360 - 68) / 14
        p, n = K.at_angle(zcol + 0.006 * math.cos(math.radians(deg)), deg, tree=tree)
        pts.append(p + Vector((n.x, n.y, 0)).normalized() * 0.04)
    geo.ribbon(bm, tree, pts, opts.get('collar_w', 0.05), 0.003, 0.0045, towards=K.inward)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.finish(bm, 'outfit_lapels', cloth)
    torso_only_weights(o)


def coat_skirt_details(K, ctx, top, sk, cloth, opts):
    """Grethe's coat below the belt: two patch pockets with flaps on the skirt's front sides.
    r9 (verify-r4 #2/#9 and #6a): r8's pockets at +-42 deg were 14.5 cm wide on a slim coat - they met at the centre front
    and overlapped each other (two thin plates within 0.3 mm: the solid cyan block and zigzag in the z-fight sweep), with
    a separate front-edge strip between them, so from the front the flaps and pockets read as stacked slabs across her.
    Now the front opening is part of the coat skirt itself (skirt_tube overlap: a real step) and the pockets sit on the
    hips, clear of each other and of the overlap, each one solid piece (_raised_patch: a soft bulge, walls down into the
    coat, no underside lying on the cloth); the flap a separate piece 3 mm over the pocket, its lower edge a shallow
    curve. They ride on the skirt with its own weights at their own positions (skirt_rig.ride_skirt_cloth)."""
    m = ctx.m
    belt = m['belt_z']
    tree = geo.bvh_of([sk])
    cy = sk.get('skirt_cy', K.cy)
    bm = bmesh.new()
    pw, ph = opts.get('pocket_w', 0.128), opts.get('pocket_h', 0.15)
    fw, fh = pw + 0.008, opts.get('flap_h', 0.052)
    pz = belt + opts.get('pocket_dz', -0.16)
    deg = opts.get('pocket_deg', 60)
    rg = __import__('random').Random(17 + int(opts.get('coat_seed', 3)))
    for s_ in (1, -1):
        a = math.radians(s_ * (deg + rg.uniform(-1.5, 1.5)))
        d = Vector((math.sin(a), -math.cos(a), 0.0))
        tilt = rg.uniform(-0.035, 0.035)                       # hand-sewn: not quite level
        up = Vector((0, 0, 1)) + Vector((d.y, -d.x, 0)) * tilt
        c = Vector((0, cy, pz + rg.uniform(-0.004, 0.004))) + d * 0.5
        # the pocket: 4.2 mm proud at its edges (r9b: 2.6 mm, the coat's folds came through it in the run), a soft fullness in the middle below the flap (no underside)
        _raised_patch(bm, tree, c, -d, up, pw, ph, opts.get('pocket_top', 0.0042), nu=6, nv=5, corner=0.012,
                      bulge=lambda u, v: 0.0016 * (1 - (2 * u) ** 2) * max(0.0, 1 - (2 * v + 0.4) ** 2))
        # the flap: over the pocket's mouth, 1 cm wider, its top 7.4 mm proud (3 mm over the pocket), lower edge curved
        cf = c + up.normalized() * (ph / 2 - fh / 2 + 0.010)
        _raised_patch(bm, tree, cf, -d, up, fw, fh, opts.get('flap_top', 0.0074), nu=5, nv=1, corner=0.006,
                      shape=lambda u, v: (0.0, (-0.006 * (1 - (2 * u) ** 2) if v < 0 else 0.0)),
                      bulge=lambda u, v: 0.0006 * (1 - (2 * u) ** 2))
    o = K.finish(bm, 'outfit_coat_details', cloth)
    o['own_clearance'] = True          # placed with real thickness over the coat here; layers.clearance leaves it
    torso_only_weights(o, keep=TORSO_BONES + ('thigh_l', 'thigh_r'), fallback='pelvis')
    if getattr(ctx, 'skirt_rig', False):   # r9: on the skirt's own weights at their positions (no nearest-vertex copy)
        import skirt_rig
        skirt_rig.ride_skirt_cloth(o, ctx.rig, cy, above=sk.get('skirt_above', skirt_rig.ABOVE), blend=sk.get('skirt_blend', skirt_rig.BLEND))


def refit_watch(ctx, kit_objs, human, lift=0.0009, thick=0.0015, smooth=1):
    """r19 (verify-r13 #7/#14: "in the Lark crawl the watch strap still stands about 5-7 mm proud on top of the wrist";
    the strap was sized and weighted on the full MakeHuman skin before the body's collapse, and the visible wrist is the
    collapsed one: 0.1-4.5 mm under the strap's inner face in the bind pose, and its weights were not the strap's).
    After the collapse the strap is laid again on the skin the game draws: every vertex at its angle round the wrist and
    its place along the arm is set `lift` (inner face) or `lift` + `thick` (outer face) over the collapsed skin along the
    ray from the wrist's axis (the radius per angle smoothed with its neighbours: a strap bridges pores, not bones), the
    case moved out or in with the strap's top under it, and both take the collapsed skin's own weights - the strap then
    rides exactly on the surface under it in every pose. Returns (strap verts moved, max move mm)."""
    from mathutils.bvhtree import BVHTree
    strap = next((o for o in kit_objs if o is not None and o.name.startswith('kit_watch_strap')), None)
    case = next((o for o in kit_objs if o is not None and o.name.startswith('kit_watch') and not o.name.startswith('kit_watch_strap')), None)
    if strap is None:
        return 0, 0.0
    h = ctx.bone['hand_l'][0]; e = ctx.bone['lowerarm_l'][0]
    d = (h - e).normalized()
    # the visible skin near the wrist (the collapsed body, faces within 9 cm of the wrist)
    bm = bmesh.new(); bm.from_mesh(human.data); bm.transform(human.matrix_world)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median() - h).length > 0.09], context='FACES')
    tree = BVHTree.FromBMesh(bm); bm.free()
    Mw = strap.matrix_world; Mi = Mw.inverted()
    vs = strap.data.vertices
    W = [Mw @ v.co for v in vs]
    up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
    x = d.cross(up).normalized(); y = d.cross(x).normalized()
    info = []
    for p in W:
        s_ = (p - h).dot(d); c = h + d * s_
        o = p - c; r = o.length
        a = math.atan2(o.dot(y), o.dot(x))
        info.append((s_, c, o.normalized() if r > 1e-6 else x, r, a))
    # inner / outer faces: per angle bin, the smaller radii are the inner face
    NB = 40
    bins = {}
    for i, (s_, c, o, r, a) in enumerate(info):
        bins.setdefault(int(((a + math.pi) / (2 * math.pi)) * NB) % NB, []).append(i)
    inner = [False] * len(vs)
    for b, ids in bins.items():
        rs = sorted(info[i][3] for i in ids)
        mid = (rs[0] + rs[-1]) / 2
        for i in ids:
            inner[i] = info[i][3] < mid
    # the skin's radius along each vertex's own ray, then smoothed per angle bin
    rsk = []
    for (s_, c, o, r, a) in info:
        hit = tree.ray_cast(c + o * 0.05, -o, 0.05)
        rsk.append((hit[0] - c).length if hit[0] is not None else None)
    # each EDGE of the strap (the elbow side and the hand side) follows the skin at its own place along the arm (the
    # wrist tapers under a 13 mm strap: one radius per angle left the hand-side edge 2-3 mm off the skin)
    sm = sum(inf[0] for inf in info) / len(info)
    key = lambda i: (int(((info[i][4] + math.pi) / (2 * math.pi)) * NB) % NB, info[i][0] > sm)
    kr = {}
    for i in range(len(info)):
        if rsk[i] is not None:
            kr.setdefault(key(i), []).append(rsk[i])
    kr = {k: max(v) for k, v in kr.items()}
    for _ in range(smooth):
        kr = {(b, sd): (kr.get(((b - 1) % NB, sd), v) + 2 * v + kr.get(((b + 1) % NB, sd), v)) / 4 for (b, sd), v in kr.items()}
    moved, worst = 0, 0.0
    dout = {}
    for b, ids in bins.items():
        for i in ids:
            s_, c, o, r, a = info[i]
            base_r = kr.get(key(i))
            if base_r is None:
                continue
            nr = base_r + lift + (0.0 if inner[i] else thick)
            q = c + o * nr
            worst = max(worst, (q - W[i]).length)
            if not inner[i]:
                dout.setdefault(b, []).append(nr - r)
            vs[i].co = Mi @ q; moved += 1
    strap.data.update()
    if case is not None and dout:
        # the case rides out or in with the strap's top under it (its own angle bin)
        cw = case.matrix_world; ci = cw.inverted()
        cc = sum((cw @ v.co for v in case.data.vertices), Vector()) / len(case.data.vertices)
        s_ = (cc - h).dot(d); c0 = h + d * s_; o0 = (cc - c0); oc = o0.normalized()
        a = math.atan2(oc.dot(y), oc.dot(x)); b = int(((a + math.pi) / (2 * math.pi)) * NB) % NB
        dd = sum(dout.get(b, [0.0])) / max(1, len(dout.get(b, [0.0])))
        for v in case.data.vertices:
            v.co = ci @ ((cw @ v.co) + oc * dd)
        case.data.update()
    for o_ in (strap, case):
        if o_ is None:
            continue
        for g in list(o_.vertex_groups):
            o_.vertex_groups.remove(g)
        for md in list(o_.modifiers):
            if md.type == 'ARMATURE':
                o_.modifiers.remove(md)
        geo.transfer_weights(o_, human, ctx.rig)
    log(f'watch refit: {moved} strap verts laid {lift * 1000:.1f} mm over the collapsed skin ({thick * 1000:.1f} mm thick, '
        f'max move {worst * 1000:.1f} mm), weights from the collapsed skin')
    return moved, worst * 1000
