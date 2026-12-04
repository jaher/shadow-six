# guest_hg.py - guest headgear (guests build group): RAF leather flying helmet + goggles pushed up, Tunisian chechia.
# Registers into headgear.BUILDERS / DEFAULT_MAT. Built around the measured skull like every other type (headfit.py).
import bmesh, math
from mathutils import Vector, Matrix
from common import *
import geo, headfit as HF
import headgear as HG

SEG = HG.SEG


def build_flying_helmet(fit, bm, o):
    """RAF Type B/C leather helmet: close skull cap, front edge 12 mm over the brow, ear flaps down to the jaw behind
    the temples, round earphone housings; goggles pushed up on the forehead (lenses = badge material, frame = visor mat)."""
    front = fit.brow + o.get('front_dz', 0.013)
    jaw = fit.ear_bot - 0.022
    zb = HF.rim_profile(fit, front, jaw, fit.nape - 0.005, a_front=42, a_side=92)
    cl = o.get('clear', 0.006)

    def smooth_ring(zf, extra):
        R = [fit.req_max(360 * k / SEG, zf(360 * k / SEG) - 0.01, zf(360 * k / SEG) + 0.01) + extra for k in range(SEG)]
        for _ in range(3):
            R = [max(R[k], (R[(k - 1) % SEG] + 2 * R[k] + R[(k + 1) % SEG]) / 4) if True else R[k] for k in range(SEG)]
            R = [(R[(k - 1) % SEG] + 2 * R[k] + R[(k + 1) % SEG]) / 4 for k in range(SEG)]
        return [fit.pt(360 * k / SEG, max(0.02, R[k]), zf(360 * k / SEG)) for k in range(SEG)]
    rows = [Vector((0, fit.yc, fit.crown + cl + 0.002))]
    for f in (0.2, 0.4, 0.6, 0.78, 0.9, 1.0):
        rows.append(smooth_ring(lambda t, f=f: fit.crown + (zb(t) - fit.crown) * (f ** 1.25), cl + 0.002))
    # rolled leather edge (thickness): out and back up 6 mm
    rows.append(smooth_ring(lambda t: zb(t) - 0.002, cl + 0.007))
    rows.append(smooth_ring(lambda t: zb(t) + 0.006, cl + 0.005))
    HF.rows_mesh(bm, rows, SEG)
    # earphone housings (domed leather cups over the ears)
    ez = (fit.ear_top + fit.ear_bot) / 2
    for th in (90, -90):
        r = fit.req_max(th, ez - 0.01, ez + 0.01) + cl
        p = fit.pt(th, r, ez)
        nrm = (p - Vector((0, fit.yc, ez))); nrm.z = 0; nrm.normalize()
        prof = [(0.032, 0.0), (0.031, 0.008), (0.024, 0.015), (0.012, 0.019), (0.0, 0.02)]
        geo.add_lathe(bm, prof, geo.M_at(p - nrm * 0.004, geo.frame(nrm)), segs=12)
    if o.get('goggles', True):
        _goggles_up(fit, bm, o, cl)


def _goggles_up(fit, bm, o, cl):
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromBMesh(bm)
    gz = fit.brow + o.get('goggle_dz', 0.042)     # lens centre height: on the forehead, well above the eye line
    n0 = len(bm.faces)
    lens_faces = []
    for th in (19, -19):
        r = fit.req(th, gz, 1, 2) + cl + 0.004
        p = fit.pt(th, r, gz)
        nrm = (p - Vector((0, fit.yc, gz))); nrm.z = 0; nrm.normalize()
        nrm = (nrm + Vector((0, 0, 0.35))).normalized()    # tilted up: resting on the forehead
        M = geo.M_at(p + nrm * 0.006, geo.frame(nrm))
        geo.add_cyl(bm, 0.024, 0.021, 0.016, M, segs=14)         # rubber/leather eye cup
        k = len(bm.faces)
        geo.add_cyl(bm, 0.019, 0.019, 0.003, M @ Matrix.Translation((0, 0, 0.0085)), segs=14)
        lens_faces += list(range(k, len(bm.faces)))
    # bridge between the cups
    p = fit.pt(0, fit.req(0, gz, 1, 2) + cl + 0.012, gz)
    geo.add_box(bm, (0.022, 0.008, 0.006), geo.M_at(p, geo.frame(Vector((0, -1, 0.35)).normalized())))
    # elastic strap round the helmet at goggle height, from cup to cup round the back
    pts = []
    for k in range(15):
        th = 36 + k * (288 / 14)
        z = gz + 0.012 * math.sin(math.radians(th))
        c0 = Vector((0, fit.yc, z)); d = fit.pt(th, 1.0, z) - c0
        hit = None
        for rr in range(60):   # walk inwards from outside until we are on the helmet surface
            q = c0 + d * (0.16 - rr * 0.002)
            loc, nn, ii, dist = tree.find_nearest(q, 0.004)
            if loc is not None:
                hit = loc; break
        pts.append((hit or fit.pt(th, fit.req(th, z, 1, 1) + cl + 0.004, z)) + d * 0.0025)
    up, dn = [], []
    for q in pts:
        nrm = q - Vector((0, fit.yc, q.z)); nrm.normalize()
        up.append(q + Vector((0, 0, 0.009)) + nrm * 0.001); dn.append(q - Vector((0, 0, 0.009)) + nrm * 0.001)
    HF.strip_mesh(bm, [up, dn])
    bm.faces.ensure_lookup_table()
    for f in bm.faces[n0:]:
        f.material_index = 1
    for i in lens_faces:
        bm.faces[i].material_index = 2


def build_chechia(fit, bm, o):
    """Tunisian chechia: soft red felt skull cap, rounded crown, sits high (front rim 3 cm over the brow), ~7 cm tall
    above the rim, top slightly flattened."""
    zb = HF.rim_profile(fit, fit.brow + o.get('front_dz', 0.03), fit.ear_top + 0.018, fit.nape + 0.04)
    cl = o.get('clear', 0.007)
    ztop = fit.crown + o.get('rise', 0.022)
    base = lambda t: max(0.02, fit.req_max(t, zb(t), zb(t) + 0.03) + cl)
    rows = [Vector((0, fit.yc + 0.004, ztop + 0.002))]
    # flat, slightly domed top (radius fraction, height below top) then a near-vertical soft wall down to the rim
    for rf, dz in ((0.45, 0.001), (0.75, 0.004), (0.9, 0.009), (0.98, 0.017)):
        rows.append(HG._ring(fit, lambda t, dz=dz: ztop - dz, lambda t, rf=rf: base(t) * rf * 1.02, cy=fit.yc + 0.004))
    for f in (0.35, 0.7, 1.0):
        zf = lambda t, f=f: (ztop - 0.017) + (zb(t) - (ztop - 0.017)) * f
        rows.append(HG._ring(fit, zf, lambda t, f=f: base(t) * (1.02 - 0.02 * f)))
    rows.append(HG._ring(fit, lambda t: zb(t) + 0.004, lambda t: base(t) - 0.002))
    HF.rows_mesh(bm, rows, SEG)


def build_basque_beret(fit, bm, o):
    """civilian Basque beret: tight band, flat wide crown overhanging ~2.5 cm all round, worn level and pulled a
    little to one side, small stalk (txertena) on top. Much flatter than the military beret."""
    zb = HF.rim_profile(fit, fit.brow + 0.022, fit.ear_top + 0.02, fit.nape + 0.045)
    band = lambda t: fit.req(t, zb(t) + 0.01, 1, 1) + 0.006
    side = 1 if o.get('pulled', 'right') == 'left' else -1
    over = lambda t: 0.024 + 0.008 * math.sin(math.radians(t)) * side      # droops/overhangs more on one side
    zo = lambda t: max(zb(t) + 0.028, fit.crown - 0.035) - 0.006 * math.sin(math.radians(t)) * side
    ztop = fit.crown + 0.018
    rows = [Vector((0, fit.yc, ztop + 0.002))]
    rows.append(HG._ring(fit, lambda t: ztop, lambda t: band(t) * 0.45))
    rows.append(HG._ring(fit, lambda t: ztop - 0.004, lambda t: band(t) * 0.8))
    rows.append(HG._ring(fit, lambda t: (ztop + zo(t)) / 2 + 0.002, lambda t: band(t) + over(t) * 0.8))
    rows.append(HG._ring(fit, zo, lambda t: band(t) + over(t)))
    rows.append(HG._ring(fit, lambda t: zo(t) - 0.012, lambda t: band(t) + over(t) * 0.55))
    rows.append(HG._ring(fit, lambda t: zb(t) + 0.004, lambda t: band(t) + 0.002))
    rows.append(HG._ring(fit, zb, band))
    HF.rows_mesh(bm, rows, SEG)
    geo.add_cyl(bm, 0.003, 0.002, 0.012, geo.M_at(Vector((0, fit.yc, ztop + 0.006))), segs=6)


def _surface_r(fit, C, d, far=0.3):
    """outermost head/hair surface along direction d from C (the hair counts: cloth lies over it); None if missed"""
    best = None
    for tree in (fit.tree, fit.hair_tree):
        if tree is None:
            continue
        hit, n, i, dist = tree.ray_cast(C + d * far, -d, far)
        if hit is not None:
            r = (hit - C).length
            best = r if best is None else max(best, r)
    return best


def build_kerchief(fit, bm, o):
    """LIGHTS OUT, Grethe: a square wool kerchief folded to a triangle, laid over the hair with its folded edge well back
    on the head (the front roll shows in front of it), down to just above the ears, tied at the NAPE over the hanging
    corner (never under the chin: the jaw stays visible).
    verify-r1: r4 was a faceted pyramid with an apex spike and a stray dot, flared into wings over the ears and had a
    lollipop tail. r5 cast the cloth onto the head + hair from inside (ray per vertex) and smoothed it like cloth that
    bridges hollows.
    verify-r2 ("reads as a steel helmet"): that cast hugged the skull evenly, a closed dome. Now the cloth is tight only
    along its folded front edge and over the ears, LOOSE over the crown and behind (`loft`, air under the wool, the bun's
    bulge at the back), it is pulled into PLEATS that radiate from the knot at the nape (folds along the great circles
    through the knot, irregularly spaced, sharp near the knot and gone before the front edge), the front fold is a
    rolled double layer, and the knot, its two tails and the hanging corner are bigger: from the top a lumpy, creased
    cloth with ends behind, not a shell."""
    import random as _r
    import kit_g
    rg = _r.Random(o.get('seed', 23))
    cl = o.get('clear', 0.004)
    front = fit.brow + o.get('front_above_brow', 0.055)
    zb = HF.rim_profile(fit, front, fit.ear_top + o.get('side_dz', 0.012), fit.nape + o.get('back_dz', 0.0), a_front=34, a_side=100)
    zc = (fit.brow + fit.ear_top) / 2
    C = Vector((0, fit.yc, zc))
    S = o.get('segs', 28)
    ths = [360 * k / S for k in range(S)]
    def d_of(th, phi):
        a, e = math.radians(th), math.radians(phi)
        return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    # elevation of the rim seen from C, per column
    phi_rim = []
    for th in ths:
        rh = fit.req(th, zb(th)) or 0.08
        phi_rim.append(math.degrees(math.atan2(zb(th) - zc, rh)))
    fs = o.get('rows', (0.08, 0.2, 0.35, 0.51, 0.67, 0.81, 0.93, 1.0))
    R = []
    for f in fs:
        row = []
        for k, th in enumerate(ths):
            phi = 90.0 - (90.0 - phi_rim[k]) * f
            r = _surface_r(fit, C, d_of(th, phi)) or 0.09
            row.append(r + cl)
        R.append(row)
    pole = sum(R[0]) / S
    # cloth bridges hollows: smooth radii round the rows and down the columns, never inside the surface
    for _ in range(4):
        R2 = []
        for i, row in enumerate(R):
            up = R[i - 1] if i > 0 else [pole] * S
            dn = R[i + 1] if i + 1 < len(R) else row
            R2.append([max(row[k], (row[(k - 1) % S] + row[(k + 1) % S] + up[k] + dn[k] + 2 * row[k]) / 6) for k in range(S)])
        R = R2
        pole = max(pole, sum(R[0]) / S)
    # the knot point (the cloth is gathered toward it: the back of the kerchief narrows into the knot)
    zk = fit.nape + o.get('knot_dz', -0.002)
    rk = (_surface_r(fit, Vector((0, fit.yc, zk)), Vector((0, 1, 0))) or 0.08) + cl
    pk = Vector((0, fit.yc + rk, zk))
    # loft: air under the wool over the crown and behind; tight at the folded front edge and the rim
    L0 = o.get('loft', 0.007)
    def loft(th, f):
        back = (1.0 - math.cos(math.radians(th))) / 2
        w = min(1.0, f * 3.0)
        return L0 * (1.0 - f ** 2.5) * ((0.3 + 0.7 * back) * w + (1.0 - w))
    # pleats along the great circles through the knot, irregularly spaced, sharp ridges and broad valleys, strongest
    # at the knot and gone before the front edge; plus the r5 shallow loose ripple
    ax = (pk - C).normalized()
    e1 = Vector((1, 0, 0)); e1 = (e1 - ax * e1.dot(ax)).normalized(); e2 = ax.cross(e1)
    NP, PA = o.get('pleats', 9), o.get('pleat_amp', 0.0045)
    ph = [rg.uniform(0, 6.283) for _ in range(6)]
    def pleat(d):
        t = math.acos(max(-1.0, min(1.0, d.dot(ax))))
        psi = math.atan2(d.dot(e2), d.dot(e1))
        w_ = psi + 0.32 * math.sin(2 * psi + ph[0]) + 0.18 * math.sin(3 * psi + ph[1])
        ridge = max(0.0, math.cos(NP * w_)) ** 3 * (0.6 + 0.4 * math.sin(5 * psi + ph[2]) ** 2)
        fade = max(0.0, min(1.0, 1.0 - t / 2.15)) ** 1.25
        return PA * ridge * fade
    def ripple(th, f):
        a = math.radians(th)
        return o.get('wrinkle', 0.0035) * f ** 1.3 * (0.5 + 0.5 * math.sin(3 * a + ph[3]) * math.sin(5 * a + ph[4] + 2 * f))
    def gather(th, f):
        back = max(0.0, -math.cos(math.radians(th))) ** 2
        return o.get('gather', 0.2) * max(0.0, (f - 0.55) / 0.45) ** 1.5 * back
    rows = [C + Vector((0, 0, pole + L0))]
    for i, f in enumerate(fs):
        row = []
        for k, th in enumerate(ths):
            d = d_of(th, 90.0 - (90.0 - phi_rim[k]) * f)
            p = C + d * (R[i][k] + loft(th, f) + pleat(d) + ripple(th, f) + 0.002 * (1 - f))
            g = gather(th, f)
            if g > 0:
                q = p.lerp(pk, g)
                rr = _surface_r(fit, C, (q - C).normalized())
                if rr is not None and (q - C).length < rr + cl:      # never pulled into the hair
                    q = C + (q - C).normalized() * (rr + cl)
                p = q
            row.append(p)
        rows.append(row)
    # the folded front edge: a rolled double layer (fuller at the front, thinning to the knot), turned in under the edge
    last = rows[-1]
    def outward(p):
        q = Vector((p.x, p.y - fit.yc, 0.0))
        return q.normalized() if q.length > 1e-6 else Vector((0, -1, 0))
    fr = o.get('hem_roll', 0.0045)
    rows.append([p + outward(p) * (0.002 + fr * max(0.0, math.cos(math.radians(th))) ** 0.7) + Vector((0, 0, -0.004))
                 for p, th in zip(last, ths)])
    rows.append([p - outward(p) * 0.004 + Vector((0, 0, -0.002)) for p in last])
    # the two hem rows keep their place: pushed out of the front hair roll they flipped up into two grey flags over its
    # top (r5 close-ups). Tucked under the edge they only ever disappear into the roll. (The layer exists before the
    # verts: adding a layer re-allocates the vertex data and kills the python references.)
    keep = bm.verts.layers.int.get('nopush') or bm.verts.layers.int.new('nopush')
    RR = HF.rows_mesh(bm, rows, S)
    for row in RR[-2:]:
        for v in row:
            v[keep] = 1
    # r18 (verify-r12: "two dark hair tips through the back of the kerchief"): the atlas smart-projected the crown's fan
    # of triangles into several islands that met at the pole, and their baked normal/colour seams drew a dark star on
    # the crown (seen in the throws, head bowed). The dome is ONE island now: polar UVs from its own (column, row) grid
    # - the pole one point, no seam anywhere inside the rim - kept by the atlas (face layer `keepuv`). The rolled hem
    # rows under the edge (they fold back over the dome in any projection) stay smart-projected.
    uvl = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    kuv = bm.faces.layers.int.get('keepuv') or bm.faces.layers.int.new('keepuv')
    nd = len(fs)   # RR[0] the pole, RR[1..nd] the dome rows, then the two hem rows
    rowof = {}
    for i, row in enumerate(RR):
        for k, v in enumerate(row):
            rowof[v] = (i, k)
    for f in bm.faces:
        ids = [rowof.get(v) for v in f.verts]
        if any(x is None for x in ids) or max(x[0] for x in ids) > nd:
            continue
        f[kuv] = 1
        # the seam column (k = 0 next to k = S-1) maps continuously: polar coordinates
        for lp in f.loops:
            i, k = rowof[lp.vert]
            rr = 0.5 * (fs[i - 1] if i > 0 else 0.0)
            a = 2.0 * math.pi * k / S
            lp[uvl].uv = (0.5 + rr * math.sin(a), 0.5 + rr * math.cos(a))
    # ---- the knot at the nape: two soft lobes, two flat tails, the corner hanging below ----
    # r13b: the lathe lobes came out wound inward and the band pieces' end caps against their sides, so from outside
    # the knot showed its back faces - which the LIGHTS OUT back-face shade (charkit s6Back) drew nearly black. The
    # knot's own faces are re-wound outward once it is built (it is closed; the kerchief sheet is left as it is)
    knot_from = set(bm.faces)
    nb = Vector((0, 1, 0.15)).normalized()
    side = Vector((1, 0, 0))
    ks = o.get('knot_scale', 1.25)
    for sx, sc, rot, dz in ((-1, 1.0, 16, 0.002), (1, 0.85, -22, -0.002)):
        Rk = geo.frame(nb, Vector((0, 0, 1))) @ Matrix.Rotation(math.radians(rot), 3, 'Z')
        r = 0.0125 * sc * ks
        prof = [(0.0, r * 0.55)] + [(r * math.sin(math.pi * j / 4), r * 0.55 * math.cos(math.pi * j / 4)) for j in range(1, 4)] + [(0.0, -r * 0.3)]
        geo.add_lathe(bm, prof, geo.M_at(pk + side * (sx * 0.0095 * ks) + nb * 0.0015 + Vector((0, 0, dz)), Rk), segs=6, sx=1.35, sy=0.95)
    tl = o.get('tail_len', 0.048)
    def on_back(q):
        d = Vector((q.x, q.y - fit.yc, 0.0))
        d = d.normalized() if d.length > 1e-6 else Vector((0, 1, 0))
        r = _surface_r(fit, Vector((q.x * 0.0, fit.yc, q.z)), d) or (q - Vector((0, fit.yc, q.z))).length
        return Vector((0, fit.yc, q.z)) + d * (r + 0.003), d
    # r7 (z-fighting): the hanging pieces are stacked, each lying on the one under it with a real gap - the corner of
    # the triangle against the neck, the left tail over it, the right tail over both where they cross at the knot -
    # instead of all three at the same few millimetres (the depth peel found their overlaps within 0.3 mm). The
    # section of a _cloth_band spans -0.12 h .. +1.0 h about its centre line.
    gap = o.get('layer_gap', 0.0012)
    hc = o.get('corner_len', 0.044)
    hcorner, htail = 0.0028, 0.003
    P, N = [], []
    for j in range(4):
        f = j / 3
        pp, nn = on_back(pk + Vector((0.002, 0, -0.006 - hc * f)))
        P.append(pp + nn * 0.0012); N.append(nn)
    kit_g._cloth_band(bm, P, N, [0.046 * (1 - 0.92 * f ** 1.2) + 0.002 for f in (0, 1 / 3, 2 / 3, 1)], [hcorner] * 4, closed=False)
    base = 0.0012 + hcorner + gap + 0.12 * htail
    for i, (sx, ln, spread, wd, skew) in enumerate(((-1, tl, -0.012, 0.028, 0.008), (1, tl * 0.8, 0.014, 0.024, -0.007))):
        lift = base + i * (htail * 1.12 + gap)
        P, N = [], []
        for j in range(4):
            f = j / 3
            q = pk + side * (sx * 0.009 + spread * f) + Vector((0, 0, -0.010 - ln * f))
            pp, nn = on_back(q)
            P.append(pp + nn * (lift + 0.002 * f)); N.append(nn)
        kit_g._cloth_band(bm, P, N, [wd * (1.0 - 0.25 * j / 3) for j in range(4)], [htail] * 4,
                          twist=lambda k, sx=sx: 0.6 * sx * math.sin(k * 1.1), closed=False, skew_end=skew)
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f not in knot_from])


def build_side_cap_closed(fit, bm, o):
    """side cap (boat shape) with the crest closed: the shared builder's ridge rows sit at x = +-6 mm with no faces
    between them, so the hair shows through a slit along the top. Same shape, plus quads across the crest."""
    n0 = len(bm.verts)
    HG.build_side_cap(fit, bm, o)
    bm.verts.ensure_lookup_table()
    top = bm.verts[n0:n0 + SEG]          # rows_mesh's first ring = the ridge row
    order = sorted(range(SEG), key=lambda k: top[k].co.y)
    left = sorted([v for v in top if v.co.x > 0], key=lambda v: v.co.y)
    right = sorted([v for v in top if v.co.x <= 0], key=lambda v: v.co.y)
    n = min(len(left), len(right))
    for k in range(n - 1):
        try:
            bm.faces.new((left[k], left[k + 1], right[k + 1], right[k]))
        except ValueError:
            pass


def build_flat_cap_soft(fit, bm, o):
    """LIGHTS OUT, Tonino: a sun-bleached cotton flat cap that has lost its shape. Unlike the shared flat_cap (a band, a
    near-vertical wall and a flat lid: a box from the side), the crown here follows the skull up from the band with a soft
    bulge, its top panel tilts down to the front where it is SEWN ONTO the peak (verify-r1: the crown's front edge hung
    2 cm above the peak, which read as a loose plate floating under it), it overhangs most at the sides and is crushed a
    little off-centre (worn, slept in, never brushed)."""
    import random as _r
    rg = _r.Random(o.get('seed', 11))
    # r10 (verify-r5 #5/#21: the crown read faceted, its side panels hung down towards the ears): the band sits higher
    # over the ears (`side_dz`), the sides overhang less, the dome has more rows and segments and shallower dents
    seg = o.get('segs', HG.SEG)
    zb = HF.rim_profile(fit, fit.brow + o.get('front_dz', 0.016), fit.ear_top + o.get('side_dz', 0.012), fit.nape + 0.036)
    # r20 (a 12 mm spike on the band's lower edge over his left temple, hairF_y0 / below the cap's left side): fit.req is
    # the max radius over 10 deg x 1 cm bins (+-1 bin), a step function of the angle - one band vertex whose window took
    # in a pre-tuck curl (tucked under the cap later) stood 12 mm out of its neighbours. With `req_smooth` (deg) the band,
    # the crown's free rim and the side rows follow the mean of that radius over +-req_smooth: each window still holds
    # the bin at the angle itself, so the head there stays inside, and the hair the band now passes over is tucked under it
    rs = o.get('req_smooth', 0.0)
    if rs:
        offs = [rs * (i / 2.0 - 1.0) for i in range(5)]
        req1 = lambda t, z: sum(fit.req(t + d, z, 1, 1) for d in offs) / len(offs)
        def reqmax1(t, z0, z1):
            r, z = 0.0, z0
            while z <= z1 + 1e-9:
                r = max(r, req1(t, z)); z += 0.01
            return r
    else:
        req1 = lambda t, z: fit.req(t, z, 1, 1)
        reqmax1 = fit.req_max
    band = lambda t: req1(t, zb(t) + 0.012) + 0.005
    c_ = lambda t: math.cos(math.radians(t))
    back = lambda t: (1 - c_(t)) / 2                                     # 0 front .. 1 back
    # the peak (built last, below): root on the band, drooping peak_droop degrees, half_angle wide
    droop, plen, half = o.get('peak_droop', 20), o.get('peak_len', 0.046), 56
    tan_d = math.tan(math.radians(droop))
    root_z = lambda t: zb(t) + 0.002
    root_r = lambda t: band(t) + 0.002
    # r21 (verify-r15 #3: "a thin pale blade where the peak meets the crown side", yaws 280-340): the rows under the
    # crown's rim went from tucked under the peak to free over 18 degrees with a linear weight, all of them squeezed to
    # the one height under the peak's top - a 2 mm sliver of crown folded down onto the peak's corner. `peak_blend`
    # (deg in, deg out of the peak's end) and a smoothstep weight spread the turn; `tuck_reach` (m) tucks a row only
    # where the peak is under it (its tip + that margin): past the short tapered corner the side falls free
    pb_in, pb_out = o.get('peak_blend', (14, 4))
    def on_peak(t):                                                       # 1 over the peak, 0 past its ends
        a = abs(((t + 180) % 360) - 180)
        lo_, hi_ = half - pb_in, half + pb_out
        if a <= lo_:
            return 1.0
        if a >= hi_:
            return 0.0
        f = (hi_ - a) / (hi_ - lo_)
        return f * f * (3 - 2 * f) if o.get('peak_blend_smooth') else f
    def peak_top(t, r):                                                   # the peak's upper surface at radius r
        return root_z(t) - max(0.0, r - root_r(t)) * tan_d
    # the top panel's rim (its widest line): low over the peak, just under the crown behind
    z_edge0 = lambda t: HF.blend(zb(t) + 0.016, fit.crown - 0.016, min(1.0, back(t) ** 0.55 * 1.15))
    so = o.get('side_over', 0.011)
    over = lambda t: so + 0.016 * max(0.0, c_(t)) ** 1.5 + 0.003 * math.sin(math.radians(2 * t) + 0.7)
    R_free = lambda t: reqmax1(t, z_edge0(t) - 0.012, z_edge0(t) + 0.012) + over(t)
    def L_pk(t):
        a = abs(((t + 180) % 360) - 180)
        return HG.peak_len(a, plen, half, taper=True) if a < half else 0.0
    def R_edge(t):     # over the peak the crown is sewn on about half way out along it (never past its tip)
        w = on_peak(t)
        return R_free(t) if w <= 0 else R_free(t) * (1 - w) + min(R_free(t), root_r(t) + 0.55 * L_pk(t) + 0.004) * w
    def z_edge(t):                                                        # over the peak: seated on its top surface
        w = on_peak(t)
        return z_edge0(t) if w <= 0 else z_edge0(t) * (1 - w) + (peak_top(t, R_edge(t)) + o.get('seat', 0.0035)) * w
    zc = fit.crown + o.get('crown_rise', 0.008)
    cy_top = fit.yc - 0.016
    # crushed: a low irregular dent field on the top panel
    dk = o.get('dent_scale', 1.0)
    dents = [(rg.uniform(0, 360), rg.uniform(0.2, 0.8), rg.uniform(0.002, 0.004) * dk) for _ in range(4)]
    def dent(t, s):
        d = 0.0
        for th, ss, a in dents:
            dt_ = math.radians(((t - th + 180) % 360) - 180)
            d += a * math.exp(-(dt_ / 0.5) ** 2 - ((s - ss) / 0.22) ** 2)
        return d
    rows = [Vector((0.0, cy_top, zc))]
    for s_ in o.get('crown_rows', (0.22, 0.45, 0.66, 0.84, 0.95)):
        rows.append(HG._ring(fit, lambda t, s_=s_: zc + (z_edge(t) - zc) * s_ ** 1.7 - dent(t, s_) + 0.002 * (1 - s_ * s_),
                             lambda t, s_=s_: R_edge(t) * (s_ * 1.02), segs=seg, cy=cy_top + (fit.yc - cy_top) * s_))
    # the soft bulge: the panel edge rolls over and the side falls back to the band following the skull; over the peak
    # these rows are tucked inside the peak plate (between its top and bottom faces), never below it
    def under(t, z, r):
        w = on_peak(t)
        if o.get('rest_on_peak'):
            # r21: the rows under the rim REST on the peak's top (`rest_on_peak` m above it) wherever the peak is under
            # them, instead of being pressed down through it - one surface from the rim down to the band, no fold to
            # come out past the peak's tapered corner as a blade
            reach = root_r(t) + L_pk(t)
            if L_pk(t) <= 0 or r > reach + 0.004:
                return z
            k = 1.0 if r <= reach else 1.0 - (r - reach) / 0.004
            return max(z, z + (peak_top(t, r) + o['rest_on_peak'] - z) * k) if z < peak_top(t, r) + o['rest_on_peak'] else z
        if w > 0 and o.get('tuck_reach') is not None:
            reach = root_r(t) + L_pk(t) + o['tuck_reach']
            if r > reach:
                w *= max(0.0, 1.0 - (r - reach) / o.get('tuck_fade', 0.004))
        return z if w <= 0 else z * (1 - w) + min(z, peak_top(t, r) - 0.002) * w
    if o.get('edge_roll'):
        # r20 (verify-r14 #6: "cap side faceted" - the panel's rim turned down into the side in one 4 mm step and the
        # side fell to the band in two rows, a crease and two flat facets): the rim rolls over in `edge_roll` rows of a
        # quarter round and the side falls in `side_rows` along an eased curve
        er = o['edge_roll']
        for i, a in enumerate(er):
            ang = math.radians(a)
            rows.append(HG._ring(fit, lambda t, ang=ang: under(t, z_edge(t) - 0.004 * (1 - math.cos(ang)), R_edge(t)),
                                 lambda t, ang=ang: R_edge(t) + 0.001 * math.sin(ang), segs=seg))
    else:
        rows.append(HG._ring(fit, lambda t: under(t, z_edge(t) - 0.004, R_edge(t)), lambda t: R_edge(t) + 0.001, segs=seg))
    for u in o.get('side_rows', (0.3, 0.62)):
        zf = lambda t, u=u: z_edge(t) - 0.004 + (zb(t) + 0.006 - (z_edge(t) - 0.004)) * u
        rf = lambda t, u=u, zf=zf: max(reqmax1(t, zf(t) - 0.01, zf(t) + 0.01) + 0.005,
                                       R_edge(t) + (band(t) + 0.003 - R_edge(t)) * u ** 0.75)
        rows.append(HG._ring(fit, lambda t, zf=zf, rf=rf: under(t, zf(t), rf(t)), rf, segs=seg))
    rows.append(HG._ring(fit, lambda t: zb(t) + 0.005, lambda t: band(t) + 0.002, segs=seg))
    rows.append(HG._ring(fit, zb, band, segs=seg))
    HF.rows_mesh(bm, rows, seg)
    o['_visor'] = HG._visor(fit, bm, zb(0) + 0.002, plen, droop, half_angle=half, root_r=root_r, root_z=root_z, taper=True,
                            closed=o.get('closed_peak', False), thick=o.get('peak_thick', 0.004))


def build_garrison_cap(fit, bm, o):
    """r18 (verify-r12 #8: "still a crumpled grey lump with a zigzag sawtooth crest from front and back; from above a flat
    oval tray"; it must match the neat folded garrison cap of her HUD portrait). r9-r17 built the crown by pairing band
    vertex k with band vertex S-k of a ring cast on the hair: on a tilted, off-centre ring those two lie at different
    fore-and-aft positions, so the crest points (their midpoints) and the crest height (from their mean position) went
    back and forth from one station to the next - the sawtooth - and a crown 5 cm high over a 14 cm band read as a low
    dish from above.
    Now the cap is built in its own frame (X across, Y fore-and-aft, Z up; rolled `tilt_deg` so her right side is lower):
      - the band: the hair's outline in the tilted band plane (rays in the plane, smoothed round, never closer than
        `hair_allow` over the skull), cut at fore-and-aft STATIONS (cosine-spaced, dense at the bow and stern): each
        station has one left and one right band point at the same Y - planar cross-sections, nothing to zigzag;
      - the crest: ONE straight line over the band's middle (x constant), its height a clean function of the station:
        a slight dip amidships, rising to rounded peaks at the bow and stern, falling off in quarter ellipses to the fold
        at each end (`end_h`);
      - each cross-section: the panel rises nearly upright from the band and pinches in to the crest
        (x = w cos(phi)^pinch, z = h sin(phi)^fill): two flat-sided panels pressed together at a fold along the top -
        a narrow boat from above, an upright tapering cap from the front, as in the portrait;
      - the turn-up: an outer band 3 mm proud of the panels from the band to `curtain` (a fraction of the crown at the
        ends), its top folded over in a rounded lip, a shallow V scallop at the front fold.
    spec headgear (style 'garrison'): band_dz, height, tilt_deg, shift_x, crest_shift, pinch, fill, mid, peak_pow,
    end_u, end_h, curtain, curtain_frac, scallop, scallop_w, hair_allow, band_smooth, stations, rows"""
    cxs = o.get('shift_x', -0.012)
    tilt = math.radians(o.get('tilt_deg', 10))
    zband = fit.crown + o.get('band_dz', -0.036)
    H = o.get('height', 0.074)
    X = Vector((math.cos(tilt), 0.0, math.sin(tilt)))      # across, her left (+x) side raised
    Z = Vector((-math.sin(tilt), 0.0, math.cos(tilt)))     # up, leaning to her right
    Y = Vector((0.0, 1.0, 0.0))                             # fore-and-aft, back +
    C = Vector((cxs, fit.yc + o.get('shift_y', 0.0), zband))
    def W(lx, ly, lz):
        return C + X * lx + Y * ly + Z * lz
    # --- the band outline in the tilted plane: outermost of skin and hair, as polar radii round C ---------------------
    NP = 144
    raw, skull = [], []
    for k in range(NP):
        a = 2 * math.pi * k / NP
        d = X * math.sin(a) - Y * math.cos(a)                # a = 0 front, pi/2 her left
        raw.append(_surface_r(fit, C, d) or 0.07)
        hit = fit.tree.ray_cast(C + d * 0.3, -d, 0.3)
        skull.append((hit[0] - C).length if hit[0] is not None else raw[-1] - 0.01)
    w_ = max(1, int(round(o.get('band_smooth', 45.0) / (360.0 / NP))))
    sm = [sum(raw[(k + j) % NP] for j in range(-w_, w_ + 1)) / (2 * w_ + 1) for k in range(NP)]
    for _ in range(3):
        sm = [(sm[(k - 1) % NP] + 2 * sm[k] + sm[(k + 1) % NP]) / 4 for k in range(NP)]
    rad = [max(sm[k], skull[k] + o.get('hair_allow', 0.005)) - o.get('press', 0.001) for k in range(NP)]
    poly = [(rad[k] * math.sin(2 * math.pi * k / NP), -rad[k] * math.cos(2 * math.pi * k / NP)) for k in range(NP)]
    ys = [p[1] for p in poly]
    y0, y1 = min(ys), max(ys)
    def cut(y):
        """the band outline's two x at height y (local): (left = max x, right = min x)"""
        xs = []
        for k in range(NP):
            (xa, ya), (xb, yb) = poly[k], poly[(k + 1) % NP]
            if (ya - y) * (yb - y) <= 0 and ya != yb:
                xs.append(xa + (xb - xa) * (y - ya) / (yb - ya))
        return (max(xs), min(xs)) if xs else (0.0, 0.0)
    # the crest line: straight, over the band's mean middle (+ crest_shift: a cap worn tipped leans its fold that way)
    NS = o.get('stations', 25)
    tt = [-math.cos(math.pi * j / (NS - 1)) for j in range(NS)]          # -1 bow .. +1 stern, dense at the ends
    yy = [(y0 + y1) / 2 + (y1 - y0) / 2 * t * 0.999 for t in tt]
    cuts = [cut(y) for y in yy]
    mids = [0.5 * (l + r) for l, r in cuts[2:-2]] or [0.0]
    xc = sum(mids) / len(mids) + o.get('crest_shift', 0.0)
    # the crest's height along the cap: a soft dip amidships, peaks near the ends, quarter-ellipse drops to the folds
    mid, ppow, ue, eh = o.get('mid', 0.86), o.get('peak_pow', 2.0), o.get('end_u', 0.78), o.get('end_h', 0.62)
    def crest_h(t):
        a = abs(t)
        h = H * (mid + (1.0 - mid) * min(1.0, a / ue) ** ppow)
        if a > ue:
            q = min(1.0, (a - ue) / (1.0 - ue))
            he = H * (o.get('end_h_back', eh) if t > 0 else eh)
            h = he + (h - he) * math.sqrt(max(0.0, 1.0 - q * q))
        return h
    zc = [crest_h(t) for t in tt]
    # --- the crown: one ring per row, CCW from above (her left front->back, her right back->front), crest row first ---
    NV = o.get('rows', 14)
    shoulder, fin_h, fin_w = o.get('shoulder', 1.1), o.get('fin_h', 0.006), o.get('fin_w', 0.0025)
    ring_idx = [(j, 1) for j in range(NS)] + [(j, -1) for j in range(NS - 2, 0, -1)]
    S = len(ring_idx)
    def eta_of(v):   # rows dense toward the crest, where the panels turn in to the fold
        return 1.0 - (1.0 - v) ** o.get('row_pow', 1.5)
    def xi_of(eta, j):
        """the panel's half-width fraction at height fraction eta: upright at the band, a shoulder curving in over the
        head, then the fold - a narrow ridge `fin_h` high where the two panels are pressed together, its top rounded"""
        w_ = max(1e-4, 0.5 * (cuts[j][0] - cuts[j][1]))
        # the fold fades out toward the bow and stern, where the cap closes to its end fold (a fin on a section a few
        # mm wide split there into a slit)
        k = min(1.0, w_ / o.get('fin_fade_w', 0.04)); k = k * k * (3 - 2 * k)
        f = min(0.4, fin_h / max(1e-4, zc[j])) * k
        fw = min(0.5, fin_w / w_) * k
        if f < 1e-4:
            return math.cos(0.5 * math.pi * eta ** shoulder)
        if eta <= 1.0 - f:
            e = eta / (1.0 - f)
            return fw + (1.0 - fw) * math.cos(0.5 * math.pi * e ** shoulder)
        e = (eta - (1.0 - f)) / f
        return fw * math.sqrt(max(0.0, 1.0 - e * e))
    def panel(j, s, v):
        """the point v (0 band .. 1 crest) up station j's cross-section on side s"""
        l, r = cuts[j]
        xb = l if s > 0 else r
        eta = eta_of(v)
        x = xc + (xb - xc) * xi_of(eta, j)
        z = zc[j] * eta
        return x, yy[j], z
    rows = []
    for i in range(NV, -1, -1):
        v = i / NV
        rows.append([W(*panel(j, s, v)) for j, s in ring_idx])
    HF.rows_mesh(bm, rows, S)
    bm.verts.ensure_lookup_table()
    n0 = len(bm.verts) - (NV + 1) * S
    # the fold along the top: both sides' crest points are one point (weld)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts[n0:]), dist=1e-5)
    # --- the turn-up: an outer band over the panels, its top folded over (rounded lip), a V scallop at the bow ---------
    cur, cfrac = o.get('curtain', 0.03), o.get('curtain_frac', 0.62)
    sc, scw = o.get('scallop', 0.32), o.get('scallop_w', 0.16)
    gap_ = o.get('curtain_gap', 0.003)
    def cur_h(j):
        t = tt[j]
        dip = sc * math.exp(-((t + 1.0) / scw) ** 2)          # the bow only
        return min(cur, zc[j] * cfrac) * (1.0 - dip)
    def v_at(j, z):
        q = max(0.0, min(1.0, z / max(1e-5, zc[j])))          # eta = 1 - (1 - v)^p  ->  v = 1 - (1 - eta)^(1/p)
        return 1.0 - (1.0 - q) ** (1.0 / o.get('row_pow', 1.5))
    def outward(j, s, v):
        """the panel's outward normal in its cross-section plane (local x,z), world vector"""
        dv = 0.01
        a = Vector(panel(j, s, max(0.0, v - dv))); b = Vector(panel(j, s, min(1.0, v + dv)))
        tx, tz = b.x - a.x, b.z - a.z                        # up the panel, in its cross-section plane
        nx, nz = (tz, -tx) if s > 0 else (-tz, tx)           # turned outward (her left +x, her right -x)
        L = math.hypot(nx, nz) or 1.0
        return X * (nx / L) + Z * (nz / L)
    def cpt(j, s, z, proud):
        v = v_at(j, z)
        p = W(*panel(j, s, v))
        return p + outward(j, s, v) * proud
    def ring(z_of, proud, dz=0.0):
        out = []
        for j, s in ring_idx:
            z = z_of(j)
            p = cpt(j, s, z, proud)
            out.append(p + Z * dz)
        return out
    lip_in = ring(lambda j: cur_h(j) - 0.0022, 0.0009)
    lip_top = ring(lambda j: cur_h(j) + 0.0006, gap_ * 0.55)
    lip_out = ring(lambda j: cur_h(j) - 0.0004, gap_ + 0.0004)
    mid_ = ring(lambda j: cur_h(j) * 0.5, gap_ + 0.0002)
    base = ring(lambda j: 0.0, gap_, dz=-0.0015)
    foot = ring(lambda j: 0.0, 0.0, dz=-0.0015)
    RC = HF.rows_mesh(bm, [lip_in, lip_top, lip_out, mid_, base, foot], S)
    # the bow and stern of the turn-up: its ring runs through the fold column (zero width) on both ends already
    o['roll_deg'] = o.get('roll_deg', 0.0)
    log(f'garrison cap: {NS} stations x {NV} rows, band {y1 - y0:.3f} m long, crest {min(zc):.3f}..{max(zc):.3f} m, '
        f'crest x {xc:+.4f} (band mids {min(mids):+.4f}..{max(mids):+.4f}), turn-up {cur:.3f} m')

    def keep_clear(bm_):
        """after the push out of the skin: every turn-up vertex stays `gap_` clear of the panel it covers"""
        from mathutils.bvhtree import BVHTree
        cv = {v for row in RC for v in row}
        bm_.verts.index_update()
        polys = [[v.index for v in f.verts] for f in bm_.faces if not any(v in cv for v in f.verts)]
        tree = BVHTree.FromPolygons([v.co.copy() for v in bm_.verts], polys)
        moved = 0
        for r, need in ((0, 0.0008), (2, gap_), (3, gap_), (4, gap_ * 0.9)):
            for v in RC[r]:
                loc, nrm, i_, d_ = tree.find_nearest(v.co, 0.02)
                if loc is None:
                    continue
                off = (v.co - loc).dot(nrm)
                if off < need:
                    v.co += nrm * (need - off)
                    moved += 1
        log(f'garrison cap: {moved} turn-up verts moved clear of the panels')
    o['_post'] = keep_clear


def build_side_cap_aux(fit, bm, o):
    """LIGHTS OUT, Grethe in uniform: a women's signals-auxiliary side cap (Schiffchen) of soft grey wool, pinned on top
    of the rolled hair and tipped to her right.
    r18: `style: 'garrison'` builds the cap with build_garrison_cap (stations, one straight crest, pinched panels).
    verify-r1: r4 was a box with a flat lid that floated over the hair. r5: the band is cast onto the hair surface along
    a tilted ring (the tilt is built in, so it sits on the hair all round instead of being rolled off it afterwards).
    verify-r2 (a conical spike at the apex from behind, a tall boxy straight-walled block from the side, no dip to be
    seen): the crown is a long low boat. Each fore-and-aft station is one cross-section from the left band over the
    crest to the right band, z = h(u) (1 - |2s - 1|^p) with p > 1, so the two sides meet in a ROUNDED crest (no knife
    edge, no point); the crest height h(u) dips in the middle and rolls down in quarter-ellipse ends to a low bow and
    stern (no point stands above the crest from any side); the walls lean in from the band with a soft belly; the
    turned-up curtain follows the crown down at the ends and dips into a scallop at the front; a few soft wrinkles."""
    if o.get('style') == 'garrison':
        return build_garrison_cap(fit, bm, o)
    import random as _r
    rg = _r.Random(o.get('seed', 31))
    cxs = o.get('shift_x', -0.012)                         # sits a little to her right
    tilt = math.tan(math.radians(o.get('tilt_deg', 10)))   # her right side lower
    zband = fit.crown + o.get('band_dz', -0.036)
    H = o.get('height', 0.064)
    cur = o.get('curtain', 0.026)
    P_ = o.get('crest_round', 1.7)                          # cross-section exponent: 1 = tent (knife crest), 2 = round
    S = o.get('stations', 48)                            # r9 (verify-r4 #6c: lumpy, faceted): 36 -> 48 stations
    ths = [360 * k / S for k in range(S)]                   # 0 = front, 90 = her left
    def zring(th):
        a = math.radians(th)
        return zband + math.sin(a) * 0.07 * tilt
    B = []
    if o.get('band_smooth'):
        # r16 (verify-r10 #6: "a crumpled grey lump", "a sawtooth notch torn into the back edge"): the band followed every
        # lump of the set hair under it, and the push out of the hair afterwards dented the cap wherever a curl stood
        # proud. The band is now a smooth ring: the hair's radius round it averaged over `band_smooth` deg (a felt cap
        # band does not follow curls), never closer than `hair_allow` m over the skull itself; the hair under the cap is
        # pressed in under it (tuck_hair) instead of the cap being pushed out over it (headgear push_hair False)
        raw, skull = [], []
        for th in ths:
            a = math.radians(th)
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            C = Vector((cxs, fit.yc, zring(th)))
            raw.append(_surface_r(fit, C, d) or 0.07)
            hit = fit.tree.ray_cast(C + d * 0.3, -d, 0.3)
            skull.append((hit[0] - C).length if hit[0] is not None else raw[-1])
        w = max(1, int(round(o['band_smooth'] / (360.0 / S))))
        sm = [sum(raw[(k + j) % S] for j in range(-w, w + 1)) / (2 * w + 1) for k in range(S)]
        for _ in range(2):
            sm = [(sm[(k - 1) % S] + 2 * sm[k] + sm[(k + 1) % S]) / 4 for k in range(S)]
        for k, th in enumerate(ths):
            a = math.radians(th)
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            r = max(sm[k], skull[k] + o.get('hair_allow', 0.005))
            B.append(Vector((cxs, fit.yc, zring(th))) + d * (r - o.get('press', 0.001)))
    else:
        for th in ths:
            a = math.radians(th)
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            z = zring(th)
            r = _surface_r(fit, Vector((cxs, fit.yc, z)), d) or 0.07
            B.append(Vector((cxs, fit.yc, z)) + d * (r - o.get('press', 0.001)))
    # smooth the band (a cap band is a smooth curve, hair lumps are not followed)
    for _ in range(o.get('band_passes', 2)):
        B = [(B[(k - 1) % S] + B[k] * 2 + B[(k + 1) % S]) / 4 for k in range(S)]
    ys = [b.y for b in B]
    ymin, ymax = min(ys), max(ys)
    half = (ymax - ymin) / 2
    yc2 = (ymax + ymin) / 2
    U = [max(-1.0, min(1.0, (b.y - yc2) / max(1e-4, half))) for b in B]   # -1 front .. +1 back
    u0, h_end = o.get('end_round', 0.6), o.get('end_h', 0.42)
    pk = o.get('peaks')
    def crest_h(u):
        a = abs(u)
        if pk:
            # r17 (verify-r11 #8: "a flat smooth ring or band seated high, with no crown crease and no front or back
            # peaks"): a forage cap's crest line dips in the middle and rises to a peak at the bow and at the stern,
            # from where the end falls steeply (a rounded drop, no point standing above the crest from the side)
            up_ = pk.get('u', 0.86)
            rise = pk.get('rise', 0.3) if u < 0 else pk.get('rise_back', pk.get('rise', 0.3))   # (u < 0: the bow)
            h = H * (pk.get('mid', 0.74) + rise * min(1.0, a / up_) ** pk.get('pow', 2.2)) + 0.0012 * math.sin(7 * u + 0.6)
            if a > up_:
                # r17b: the stern's end stands as high as the turn-up it carries (`end_h_back`), so the turn-up runs
                # round the back at one height - a lower end dipped it into a V with the crown's tip as a tab inside it
                he = o.get('end_h_back', h_end) if u > 0 else h_end
                t = min(1.0, (a - up_) / (1.0 - up_))
                h = H * he + (h - H * he) * math.sqrt(max(0.0, 1.0 - t ** pk.get('drop_pow', 1.6)))
            return h
        h = H * (0.86 + 0.14 * min(1.0, a / u0) ** 2) + 0.0015 * math.sin(7 * u + 0.6)   # dipped in the middle
        if a > u0:                                          # rounded bow and stern: a quarter ellipse down to h_end
            t = min(1.0, (a - u0) / (1.0 - u0))
            h = H * h_end + (h - H * h_end) * math.sqrt(max(0.0, 1.0 - t * t))
        return h
    NV = o.get('rows', 10)                               # and 7 -> 10 rows over the crown
    vs = [j / NV for j in range(NV + 1)]
    mate = [(S - k) % S for k in range(S)]                  # the band vertex on the other side at the same station
    def wall(k, v):
        """point v (0 band .. 1 crest) up the cross-section from band vertex k to the crest over the mid-line"""
        b, m_ = B[k], B[mate[k]]
        zb_ = (b.z + m_.z) / 2
        h = crest_h((U[k] + U[mate[k]]) / 2)
        s_ = v / 2                                          # 0 at this band .. 0.5 at the crest
        x = b.x + (m_.x - b.x) * s_
        au = abs((U[k] + U[mate[k]]) / 2)
        Pk = P_
        if o.get('crest_round_end'):   # r17: the bow and the stern round off (the stern's crest and walls met in a
            # diamond facet over the turn-up: "a small tab sticks up at the top back")
            q_ = min(1.0, max(0.0, (au - 0.78) / 0.2)); Pk = P_ + (o['crest_round_end'] - P_) * q_ * q_ * (3 - 2 * q_)
        z = b.z + (zb_ - b.z) * v + h * (1.0 - abs(2 * s_ - 1) ** Pk)
        cr = o.get('crease', 0.0) * (1.0 - min(1.0, max(0.0, (au - 0.7) / 0.2)))
        if cr:   # r17: the two panels folded together - a soft hollow just under the crest along each side (a crease)
            z -= cr * math.exp(-((1.0 - v) / 0.16) ** 2) * (1.0 - math.exp(-((1.0 - v) / 0.035) ** 2))
        p = Vector((x, b.y + (m_.y - b.y) * s_, z))
        out = Vector((b.x - cxs, 0.0, 0.0))
        out = out.normalized() if out.length > 1e-6 else Vector((0, 0, 0))
        side = min(1.0, abs(b.x - cxs) / 0.03)              # the belly fades out at the bow and stern
        belly = (0.006 * math.sin(math.pi * v) * (1 - 0.35 * v) + 0.0035 * (1 - v)) * side
        wr = o.get('wrinkle', 0.0012) * math.sin(11 * ths[k] / 57.3 + 5 * v) * math.sin(math.pi * v) * side
        return p + out * (belly + wr)
    rows = [[wall(k, v) for k in range(S)] for v in reversed(vs)]
    HF.rows_mesh(bm, rows, S)
    # the crest: both sides end on the same mid-line point at v = 1: weld them (no slit, no flat lid)
    bm.verts.ensure_lookup_table()
    n0 = len(bm.verts) - (NV + 1) * S
    top = list(bm.verts[n0:n0 + S])
    for k in range(1, S // 2):
        p = (top[k].co + top[S - k].co) / 2
        top[k].co = p; top[S - k].co = p
    bmesh.ops.remove_doubles(bm, verts=top, dist=1e-5)
    # the turned-up curtain: an outer band 3 mm proud from the band up to its free edge; its top follows the crown down
    # at the bow and stern and dips into a scallop at the front
    def cur_h(k):
        th = ((ths[k] + 180) % 360) - 180
        back = abs(th) > 150
        scallop = o.get('scallop', 0.45) * math.exp(-(th / o.get('scallop_deg', 22.0)) ** 2)
        hk = crest_h(U[k])
        if o.get('even_curtain'):
            # r16: the turn-up runs round the stern at one height (no dip to follow the crown down into a V; the
            # crown's ends stand high enough, end_h, to carry it), only the front keeps its soft scallop
            return min(cur * (1 - scallop), hk * o.get('curtain_frac', 0.8))
        return min(cur * (1 - scallop) * (0.9 if back else 1.0), hk * 0.72)
    def curtain_pt(k, h, proud):
        b = B[k]
        hk = crest_h(U[k])
        v = min(0.95, h / max(1e-4, hk))
        p = wall(k, v)
        out = Vector((b.x - cxs, b.y - yc2, 0.0))
        out = out.normalized() if out.length > 1e-6 else Vector((1, 0, 0))
        return p + out * proud
    lip_in = [curtain_pt(k, cur_h(k) - 0.002, 0.0008) for k in range(S)]
    lip_out = [curtain_pt(k, cur_h(k), 0.0032) for k in range(S)]
    mid = [curtain_pt(k, cur_h(k) * 0.5, 0.0034) for k in range(S)]
    base = [B[k] + Vector((B[k].x - cxs, B[k].y - yc2, 0.0)).normalized() * 0.003 + Vector((0, 0, -0.0015)) for k in range(S)]
    RC = HF.rows_mesh(bm, [lip_in, lip_out, mid, base, [b + Vector((0, 0, -0.0015)) for b in B]], S)
    o['roll_deg'] = o.get('roll_deg', 0.0)

    def curtain_clear(bm_):
        """after the push out of the hair: every curtain vertex stands clear of the wall it covers (r5 close-ups: the
        wall's belly and its flare at the band poked through the 3 mm curtain in jagged pale patches). Rays run in
        toward the cap's axis at each vertex; the base row is checked just above the band, where the flare is widest."""
        from mathutils.bvhtree import BVHTree
        cv = {v for row in RC for v in row}
        bm_.verts.index_update()
        polys = [[v.index for v in f.verts] for f in bm_.faces if not any(v in cv for v in f.verts)]
        tree = BVHTree.FromPolygons([v.co.copy() for v in bm_.verts], polys)
        moved = 0
        smooth_w = o.get('curtain_smooth', 0)
        need_k = [0.0] * S
        for r, need in enumerate((0.0012, 0.0028, 0.0030, 0.0028)):
            for k, v in enumerate(RC[r]):
                rad = Vector((B[k].x - cxs, B[k].y - yc2, 0.0))
                if rad.length < 1e-6:
                    continue
                rad.normalize()
                q = Vector((v.co.x, v.co.y, v.co.z if r < 3 else B[k].z + 0.001))
                hit, n_, i_, d_ = tree.ray_cast(q + rad * 0.03, -rad, 0.06)
                if hit is None:
                    continue
                off = (q - hit).dot(rad)
                if off < need:
                    if smooth_w:
                        need_k[k] = max(need_k[k], need - off)
                    else:
                        v.co += rad * (need - off)
                        moved += 1
        if smooth_w:
            # r16 (verify-r10 #6: the turn-up's lip read as torn): each station's whole cross-section of the turn-up moves
            # out together, by a push smoothed round the ring (a tent-shaped max over `curtain_smooth` stations, then
            # eased) - never less than any row of it needs, so it still clears the wall, and its lip stays one smooth line
            env = [max(need_k[(k + j) % S] * (1.0 - abs(j) / (smooth_w + 1.0)) for j in range(-smooth_w, smooth_w + 1)) for k in range(S)]
            for _ in range(3):
                env = [max(need_k[k], (env[(k - 1) % S] + 2 * env[k] + env[(k + 1) % S]) / 4) for k in range(S)]
            for row in RC:
                for k, v in enumerate(row):
                    if env[k] <= 0.0:
                        continue
                    rad = Vector((B[k].x - cxs, B[k].y - yc2, 0.0))
                    if rad.length < 1e-6:
                        continue
                    v.co += rad.normalized() * env[k]
                    moved += 1
        log(f'side cap: {moved} curtain verts moved clear of the wall; crest {min(crest_h(u) for u in U):.3f}..{max(crest_h(u) for u in U):.3f} m')
    o['_post'] = curtain_clear


HG.BUILDERS.update({'side_cap_closed': build_side_cap_closed, 'flat_cap_soft': build_flat_cap_soft, 'side_cap_aux': build_side_cap_aux})
HG.DEFAULT_MAT.update({'side_cap_closed': ('wool', (0.40, 0.41, 0.40)), 'flat_cap_soft': ('canvas', (0.62, 0.58, 0.48)), 'side_cap_aux': ('wool', (0.40, 0.41, 0.40))})
HG.BUILDERS.update({'flying_helmet': build_flying_helmet, 'chechia': build_chechia, 'basque_beret': build_basque_beret,
                    'kerchief': build_kerchief})
HG.DEFAULT_MAT.update({'flying_helmet': ('leather', (0.24, 0.14, 0.075)), 'chechia': ('wool', (0.55, 0.08, 0.06)), 'basque_beret': ('wool', (0.08, 0.09, 0.12)),
                       'kerchief': ('wool', (0.72, 0.52, 0.16))})


def tuck_hair(hg, hair, fit, inset=0.004, lift=0.0, body=None, floor=0.0015, crown_inset=None, crown_z=None, zmin=None, pred=None,
              horizontal=False):
    """squash the hair under the headgear (verify-r1: the curly shell and its locks poked through the cap band all round
    as saw-tooth spikes). Every hair vertex whose ray from inside the skull meets the headgear is pulled in to sit
    `inset` under the headgear's inner surface; vertices below the rim keep their full volume, so the curls puff out
    from under the band instead of cutting through it. Returns the number of vertices moved.
    horizontal (r25, press_under_hair): the ray runs level out from the head's axis at the vertex's own height instead
    of from a point inside the skull above the ears - from there the ray to an ear lobe in sight below the side hair's
    curls passed through the curls, and the lobe was dragged up under them into a crumpled wedge"""
    tree = geo.bvh_of([hg])
    btree = geo.bvh_of([body]) if body is not None else None
    me = hair.data
    C0 = Vector((0, fit.yc, fit.brow - 0.015 + lift))
    n = 0
    Mw = hair.matrix_world.copy(); Mi = Mw.inverted()   # r17: works in world space (the body object is not at identity)
    for v in me.vertices:
        co = Mw @ v.co
        if zmin is not None and co.z < zmin:
            continue
        if pred is not None and not pred(co):
            continue
        C = Vector((0.0, fit.yc, co.z)) if horizontal else C0
        d = co - C
        L = d.length
        if L < 1e-6:
            continue
        dn = d / L
        hit, nrm, i, dist = tree.ray_cast(C, dn, L + 0.08)
        if hit is None:
            continue
        dh = (hit - C).length
        # r17 (verify-r11 #8 follow-up: the aux's hair poked a triangle out through the garrison cap's new crease): over
        # the crown (the cap hit above `crown_z`) the hair is pressed `crown_inset` under it - deeper than the crease, so
        # no hair face bridging the hollow under the crest comes out through it; at the band it keeps `inset`
        ins = crown_inset if (crown_inset is not None and crown_z is not None and hit.z > crown_z) else inset
        if L > dh - ins:
            t = max(0.01, dh - ins)
            if btree is not None:
                # r12 (the aux's pink-tan fleck just under the side cap's edge: tucked `inset` under a tight cap the hair
                # shell went under the scalp there, and the scalp showed): never closer than `floor` outside the skin
                # along the same ray, nor out through the cap
                bh = btree.ray_cast(C, dn, dh + 0.02)[0]
                if bh is not None:
                    t = min(max(t, (bh - C).length + floor), dh - 0.0005)
            v.co = Mi @ (C + dn * t)
            n += 1
    me.update()
    log('tuck_hair: pulled', n, 'hair verts under the headgear')
    return n


def tuck_band(hg, hair, yc, band=0.004, inset=0.0015, th_max=80.0):
    """r20 (a dark hair tooth over the garrison cap's band at her right front, seen at hairF_y330 since r19): a coarse
    shell vertex 1 mm above the band's lowest edge stood 1.5 mm out past the band's surface. tuck_hair's rays leave the
    skull point under the brow and climb ~25 deg - they passed under the band's edge and never met it. Here every hair
    vertex within `band` (m) above the headgear's lowest edge at its angle (|angle from the front| <= th_max) is tested
    along the HORIZONTAL ray from the head's axis: lying outside the headgear's surface, it is pulled in to `inset`
    under it. Vertices lower than the edge (not covered) and higher up (inside the cap's coverage, tuck_hair's share)
    are left alone. Returns the number moved."""
    tree = geo.bvh_of([hg])
    Mw = hair.matrix_world; Mi = Mw.inverted()
    n = 0
    for v in hair.data.vertices:
        co = Mw @ v.co
        d = Vector((co.x, co.y - yc, 0.0)); r = d.length
        if r < 1e-6:
            continue
        d /= r
        if abs(math.degrees(math.atan2(co.x, -(co.y - yc)))) > th_max:
            continue
        o = Vector((0.0, yc, co.z))
        hit = tree.ray_cast(o, d, r + 0.03)
        if hit[0] is None:
            continue
        rc = (hit[0] - o).length
        if r <= rc - inset:
            continue
        # the headgear's lowest edge at this angle must lie within `band` under the vertex
        k, edge = 0, False
        while k * 0.0005 <= band:
            k += 1
            if tree.ray_cast(Vector((0.0, yc, co.z - k * 0.0005)), d, 0.3)[0] is None:
                edge = True
                break
        if not edge:
            continue
        v.co = Mi @ (o + d * (rc - inset))
        n += 1
    hair.data.update()
    log('tuck_band:', n, 'hair verts at the headgear band pulled under it')
    return n


def trim_hair(hg, hair, fit, margin=0.04, keep_front_below=None, band=0.0):
    """delete hair-cap faces hidden under the headgear (outward ray from the skull axis hits the headgear within 4 cm).
    r23 (verify-r17 #2: "a small pale notch where the hair meets the cap edge"; the cap's lining seen behind the top of
    Tonino's ear): a vertex just under the band's lower edge already counted as covered (its ray, climbing from the skull
    point under the brow, met the band's inside past it), so the hair ended AT the band's edge and any view from below
    looked between the two into the cap. With `band` (m) a vertex is covered only where the headgear also covers the
    point `band` under it - the hair runs on that far up under the band, and never ends at its edge."""
    import bmesh as B
    tree = geo.bvh_of([hg])
    me = hair.data
    cov = []
    C = Vector((0, fit.yc, fit.brow - 0.015))
    for v in me.vertices:
        d = v.co - C
        hit, n, i, dist = tree.ray_cast(C, d.normalized(), d.length + margin)
        if hit is not None and band > 0:
            d2 = v.co - Vector((0.0, 0.0, band)) - C
            hit = tree.ray_cast(C, d2.normalized(), d2.length + margin)[0]
        keep = keep_front_below is not None and v.co.z < keep_front_below and v.co.y < fit.yc - 0.03
        cov.append(hit is not None and not keep)
    bm = B.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dead = [f for f in bm.faces if all(cov[v.index] for v in f.verts)]
    B.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(me); bm.free()
    log('trim_hair: removed', len(dead), 'hair faces under headgear')
