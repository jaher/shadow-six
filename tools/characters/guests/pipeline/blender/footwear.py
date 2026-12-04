# footwear.py - LIGHTS OUT guests r10 (verify-r5 #7/#15/#22: "the toes are sculpted through the leather, a toe-sock look;
# not period-correct 1943 footwear"). A shoe is no longer a shell offset from the body's foot (which carried every toe
# and, smoothed and pushed out of the body, shrink-wrapped back onto them): it is lofted over a LAST - per foot, sections
# across the foot from the heel to beyond the toes, each a flat-bottomed, round-topped superellipse sized to the body's
# own foot slab at that station (with clearance, and grown until every body vertex of the slab is inside), the toe box
# running `toe_room` past the longest toe and closing round, the heel closing round behind the heel bone. The collar
# hugs the ankle at `collar_dz` over the ankle joint. Ankle boots (Tonino) add a shaft: rings round the leg from inside
# the shoe's upper to the boot top, `extra` wider (two sizes too big). Weights come from the body's nearest surface (the
# foot bends at the ball), the body's foot under the shoe is marked covered (deleted with the rest at the end).
import bpy, bmesh, math
from mathutils import Vector
from common import *
import geo

FOOT = {'foot_l', 'foot_r', 'ball_l', 'ball_r'}


def _smooth(vals, it=2):
    v = list(vals)
    for _ in range(it):
        v = [v[0]] + [(v[i - 1] + 2 * v[i] + v[i + 1]) / 4 for i in range(1, len(v) - 1)] + [v[-1]]
    return v


def _section(c, a, z0, t, M, n_top=2.3, n_bot=5.0):
    """ring of M (lateral, z) points: a superellipse with a flat bottom (exponent n_bot) and a rounded top (n_top),
    centre c laterally, from the sole z0 to the top t (counter-clockwise from the outer bottom)"""
    zc, b = (z0 + t) / 2, max(1e-4, (t - z0) / 2)
    out = []
    for j in range(M):
        ph = 2 * math.pi * (j + 0.5) / M - math.pi / 2       # -90 deg = bottom centre
        cx, sz = math.cos(ph), math.sin(ph)
        n = n_top if sz > 0 else n_bot
        x = math.copysign(abs(cx) ** (2.0 / n), cx) * a
        z = math.copysign(abs(sz) ** (2.0 / n), sz) * b
        out.append((c + x, zc + z))
    return out


def _inside(w, z, c, a, z0, t, n_top=2.3, n_bot=5.0):
    zc, b = (z0 + t) / 2, max(1e-4, (t - z0) / 2)
    X, Z = (w - c) / max(1e-6, a), (z - zc) / b
    n = n_top if Z > 0 else n_bot
    return (abs(X) ** n + abs(Z) ** n) ** (1.0 / n)


def shoe_pair(ctx, name, mat, style='shoe', opts=None):
    o_ = dict(opts or {})
    N, M = o_.get('stations', 11), o_.get('ring', 12)
    side_clr, top_clr = o_.get('side_clr', 0.0055), o_.get('top_clr', 0.006)
    toe_room, heel_room = o_.get('toe_room', 0.014), o_.get('heel_room', 0.004)
    extra = o_.get('extra', 0.0)
    z0 = -0.004
    human = ctx.human
    mw = human.matrix_world
    ank_z = ctx.m['ankle_z']
    collar = ank_z + o_.get('collar_dz', 0.008)
    bm = bmesh.new()
    covered = 0
    for k in ('l', 'r'):
        A = ctx.bone['foot_' + k][0].copy()
        B = ctx.bone['ball_' + k][0].copy()
        fwd = Vector((B.x - A.x, B.y - A.y, 0)).normalized()
        lat = Vector((-fwd.y, fwd.x, 0))
        side = 1 if A.x > 0 else -1
        pts = []
        for v in human.data.vertices:
            if v.index not in ctx.visible:
                continue
            d = ctx.dom[v.index]
            if not (d in ('foot_' + k, 'ball_' + k) or (d == 'calf_' + k)):
                continue
            p = mw @ v.co
            if p.z > collar + 0.004 or p.x * side <= 0:
                continue
            pts.append((v.index, (p - A).dot(fwd), (p - A).dot(lat), p.z))
            if p.z < collar - 0.006:
                ctx.covered.add(v.index); covered += 1
        if not pts:
            continue
        u_min = min(q[1] for q in pts); u_max = max(q[1] for q in pts)
        u0, u1 = u_min - heel_room, u_max + toe_room
        us = [u0 + (u1 - u0) * (0.5 - 0.5 * math.cos(math.pi * i / (N - 1))) for i in range(N)]
        half = (u1 - u0) / (N - 1) * 0.75 + 0.004
        C, Aa, T = [], [], []
        for u in us:
            sl = [q for q in pts if abs(q[1] - u) < half]
            if not sl:
                C.append(None); Aa.append(None); T.append(None); continue
            wmin = min(q[2] for q in sl); wmax = max(q[2] for q in sl); tmax = max(q[3] for q in sl)
            C.append((wmin + wmax) / 2); Aa.append((wmax - wmin) / 2 + side_clr + extra); T.append(min(collar + 0.004, tmax) + top_clr + extra)
        # fill the end stations past the body from their neighbours
        for i in range(N):
            if C[i] is None:
                j = min((j for j in range(N) if C[j] is not None), key=lambda j: abs(j - i))
                C[i], Aa[i], T[i] = C[j], Aa[j], T[j]
        C, Aa, T = _smooth(C), _smooth(Aa), _smooth(T)
        # rounded toe box and heel: the section closes over the last `toe_room + 2 cm` and `heel_room + 2.5 cm`
        for i, u in enumerate(us):
            ft = (u - (u_max - 0.020)) / (u1 - (u_max - 0.020))
            fh = ((u_min + 0.025) - u) / ((u_min + 0.025) - u0)
            s_ = 1.0
            if ft > 0:
                s_ = min(s_, math.sqrt(max(0.0, 1 - min(1.0, ft) ** 2.2)))
            if fh > 0:
                s_ = min(s_, math.sqrt(max(0.0, 1 - min(1.0, fh) ** 2.6)))
            # the toe box keeps some height to its end (a shoe's toe is not a point): width closes, height to ~45 %
            Aa[i] = max(0.004, Aa[i] * s_)
            T[i] = z0 + max(0.012, (T[i] - z0) * (0.45 + 0.55 * s_))
        # every body vertex of the foot inside its section (grow the section if not)
        for i, u in enumerate(us):
            sl = [q for q in pts if abs(q[1] - u) < (u1 - u0) / (N - 1) * 0.55 and q[3] < collar]
            # grow the axis that is short (r10b: growing both made a fin of the heel's top where the ankle's side was out)
            ga, gt = 1.0, 1.0
            zc_, b_ = (z0 + T[i]) / 2, max(1e-4, (T[i] - z0) / 2)
            for q in sl:
                r_ = _inside(q[2], q[3], C[i], Aa[i], z0, T[i])
                if r_ <= 1.0:
                    continue
                if abs(q[2] - C[i]) / max(1e-6, Aa[i]) >= abs(q[3] - zc_) / b_:
                    ga = max(ga, r_ * 1.03)
                else:
                    gt = max(gt, r_ * 1.03)
            Aa[i] *= ga; T[i] = z0 + (T[i] - z0) * gt
        rings = []
        for i, u in enumerate(us):
            ring = []
            for (w, z) in _section(C[i], Aa[i], z0, T[i], M):
                p = A + fwd * u + lat * w
                ring.append(bm.verts.new((p.x, p.y, z)))
            rings.append(ring)
        for i in range(N - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(M):
                bm.faces.new((r0[j], r0[(j + 1) % M], r1[(j + 1) % M], r1[j]))
        for ring, rev in ((rings[0], True), (rings[-1], False)):   # the round heel and toe caps
            c = bm.verts.new(sum((v.co for v in ring), Vector()) / M)
            for j in range(M):
                f = (ring[j], ring[(j + 1) % M], c)
                bm.faces.new(f if rev else f[::-1])
        if style == 'ankle':   # the shaft: rings round the leg from inside the upper to the boot top
            top = ctx.m['ankle_z'] + o_.get('shaft', 0.05)
            legp = []
            for v in human.data.vertices:
                if v.index in ctx.visible and ctx.dom[v.index] in ('calf_' + k, 'foot_' + k):
                    p = mw @ v.co
                    if collar - 0.03 < p.z < top + 0.02 and p.x * side > 0:
                        legp.append(p)
            z_lo = collar - o_.get('shaft_dip', 0.03)   # (from inside the shoe: the seam is on the shoe's sides)
            zs = [z_lo + (top - z_lo) * s / 5 for s in range(6)]
            MS = o_.get('shaft_ring', 16)
            sh = []
            for zi, z in enumerate(zs):
                sl = [p for p in legp if abs(p.z - z) < 0.02] or legp
                cx_ = sum(p.x for p in sl) / len(sl); cy_ = sum(p.y for p in sl) / len(sl)
                # the leg's support function round the ring (convex), smoothed round: a round leather tube, no teeth
                # the shoe's own surface at this height (its top round the ankle): the shaft starts just inside it and
                # stands just outside it above, so the shoe's top edge is inside the shaft (no ledge, no jagged seam)
                sv = [v.co for ring_ in rings for v in ring_ if abs(v.co.z - z) < 0.009]
                R, RS = [], []
                for j in range(MS):
                    a_ = 2 * math.pi * j / MS
                    d = Vector((math.sin(a_), -math.cos(a_), 0))
                    R.append(max([(Vector((p.x - cx_, p.y - cy_, 0))).dot(d) for p in sl] + [0.03]))
                    RS.append(max([(Vector((q.x - cx_, q.y - cy_, 0))).dot(d) for q in sv] + [0.0]))
                for _ in range(3):
                    R = [(R[j - 1] + 2 * R[j] + R[(j + 1) % MS]) / 4 for j in range(MS)]
                    RS = [(RS[j - 1] + 2 * RS[j] + RS[(j + 1) % MS]) / 4 for j in range(MS)]
                ring = []
                for j in range(MS):
                    a_ = 2 * math.pi * j / MS
                    d = Vector((math.sin(a_), -math.cos(a_), 0))
                    r = R[j] + ((0.001 + extra * 0.6) if zi == 0 else (0.004 + extra) if zi == 1 else (0.007 + extra + 0.002 * zi))
                    if RS[j] > 0:
                        r = (RS[j] - 0.003) if zi == 0 else max(r, RS[j] + 0.003)
                    ring.append(bm.verts.new((cx_ + d.x * r, cy_ + d.y * r, z)))
                sh.append(ring)
            M_ = MS
            for i in range(len(sh) - 1):
                for j in range(M_):
                    bm.faces.new((sh[i][j], sh[i][(j + 1) % M_], sh[i + 1][(j + 1) % M_], sh[i + 1][j]))
            # the open top folds in onto the leg (visible boot thickness, no hole into the boot)
            inner = []
            c_ = Vector((sum(x.co.x for x in sh[-1]) / M_, sum(x.co.y for x in sh[-1]) / M_, sh[-1][0].co.z))
            for j, v in enumerate(sh[-1]):
                inner.append(bm.verts.new(Vector((c_.x, c_.y, v.co.z)) + (v.co - Vector((c_.x, c_.y, v.co.z))) * 0.86 + Vector((0, 0, -0.005))))
            for j in range(M_):
                bm.faces.new((sh[-1][j], sh[-1][(j + 1) % M_], inner[(j + 1) % M_], inner[j]))
            for v in human.data.vertices:
                if v.index in ctx.visible and ctx.dom[v.index] in ('calf_' + k, 'foot_' + k):
                    p = mw @ v.co
                    if p.z < top - 0.008 and p.x * side > 0:
                        ctx.covered.add(v.index)
    bm.normal_update()
    o = geo.obj_from_bm(name, bm, mat, recalc=True)
    geo.transfer_weights(o, human, ctx.rig)
    o['garment'] = 'boots'
    o['own_clearance'] = True   # (the stockings run inside, the slacks are pushed out over it; never pushed itself)
    log(f'footwear {name}: {style}, {len(o.data.polygons)} faces, {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris, '
        f'{covered} foot verts covered')
    return o


# ---------------------------------------------------------------------------------------------------------------------
# r12 (verify-r7 #4: "the aux pumps still have a fin/spike rising at the heel ... Tonino's boots have a flared paper-bag
# collar and a torn flap ... Lark's civilian shoes are plain slipper-like shapes with no welt or heel"). shoe_pair closed
# a shell over the whole foot below the collar (the leg came up through its top surface, the heel cap rose into a fin)
# and painted the sole on. shoe_pair2 builds a real shoe:
#   * an UPPER lofted over the same last (stations heel -> toe, flat-bottomed superellipse sections round the foot) as a
#     closed shell; the opening for the leg is cut out of it with an exact boolean - everything above the TOPLINE (high
#     at the heel counter, dipping under the ankle bones, rising over the instep to just in front of the shin) goes - so
#     the opening's edge is one clean loop round the ankle (no slit, no fin), and that edge turns in by the leather's
#     thickness;
#   * a SOLE in its own darker leather: a welt standing `welt` out round the upper, `sole_t` thick under the forepart,
#     a stacked HEEL block `heel_h` high under the back of the foot (its front face, the breast, square across) and the
#     waist between them rising off the ground under the arch;
#   * style 'boot' (Tonino's cast-off army ankle boots): the upper is cut level at the collar and a SHAFT rises from that
#     edge itself (its first ring is stitched to the opening's loop), narrowing over the ankle bones to a snug tube a few
#     mm off the leg (a size too big, never flaring) with a turned-in top edge.
# The upper's bottom sinks 1 mm into the sole's top (no coplanar faces); weights from the body's nearest surface. The foot
# under the shoe (below the lowest point of the topline) is deleted, so nothing of it can come through in any pose.
N_TOP, N_BOT = 2.3, 8.0


def _sup_pt(c, a, zb, zt, ph):
    zc, b = (zb + zt) / 2, max(1e-4, (zt - zb) / 2)
    cx, sz = math.cos(ph), math.sin(ph)
    n = N_TOP if sz > 0 else N_BOT
    x = math.copysign(abs(cx) ** (2.0 / n), cx) * a
    z = math.copysign(abs(sz) ** (2.0 / n), sz) * b
    return c + x, zc + z


def _smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else (1.0 if x >= b else 0.0)
    return t * t * (3 - 2 * t)


def _tmp_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    me.materials.append(None)
    me.materials.append(None)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def _bool_cut(upper, cutter, name):
    """upper minus cutter (exact boolean); the cutter's own faces left in the result (its surface inside the upper - the
    lid over the cut) are dropped, so the upper is OPEN where the cutter took its top away. Frees both inputs."""
    for f in upper.faces:
        f.material_index = 0
    for f in cutter.faces:
        f.material_index = 1
    oa, ob = _tmp_obj(name + '_up', upper), _tmp_obj(name + '_cut', cutter)
    upper.free(); cutter.free()
    md = oa.modifiers.new('cut', 'BOOLEAN')
    md.operation, md.solver, md.object = 'DIFFERENCE', 'EXACT', ob
    try:
        md.material_mode = 'INDEX'
    except Exception:
        pass
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(oa.evaluated_get(dg))
    out = bmesh.new()
    out.from_mesh(me)
    for o in (oa, ob):
        m_ = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.meshes.remove(m_)
    bpy.data.meshes.remove(me)
    lid = [f for f in out.faces if f.material_index == 1]
    bmesh.ops.delete(out, geom=lid, context='FACES')
    loose = [v for v in out.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(out, geom=loose, context='VERTS')
    return out, len(lid)


def _open_loops(bm):
    """the open edges as ordered vertex loops, longest first"""
    adj = {}
    for e in bm.edges:
        if len(e.link_faces) == 1:
            a, b = e.verts
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    seen, loops = set(), []
    for v0 in adj:
        if v0 in seen:
            continue
        loop, prev, cur = [v0], None, v0
        seen.add(v0)
        while True:
            nxt = [w for w in adj[cur] if w is not prev and w not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            loop.append(cur)
            seen.add(cur)
        loops.append(loop)
    loops.sort(key=len, reverse=True)
    return loops


def _ccw(loop):
    s = 0.0
    for i in range(len(loop)):
        a, b = loop[i].co, loop[(i + 1) % len(loop)].co
        s += a.x * b.y - b.x * a.y
    return loop if s > 0 else loop[::-1]


def _loop_at(pts, c, d):
    """where the ray from c along d (in plan) leaves the closed polyline pts: that point, with its height"""
    best = None
    n = len(pts)
    for i in range(n):
        p, q = pts[i], pts[(i + 1) % n]
        ex, ey = q.x - p.x, q.y - p.y
        den = -d.x * ey + d.y * ex
        if abs(den) < 1e-12:
            continue
        rx, ry = p.x - c.x, p.y - c.y
        t = (-rx * ey + ry * ex) / den
        s = (d.x * ry - d.y * rx) / den
        if t > 0 and -1e-6 <= s <= 1 + 1e-6 and (best is None or t > best[0]):
            best = (t, p.lerp(q, max(0.0, min(1.0, s))))
    return best[1] if best else None


def _zipper(bm, A, B):
    """triangles between two closed vertex loops running the same way round"""
    n, m = len(A), len(B)
    k = min(range(m), key=lambda j: (B[j].co - A[0].co).length)
    B = B[k:] + B[:k]
    i = j = 0
    made = 0
    while i < n or j < m:
        a0, a1 = A[i % n], A[(i + 1) % n]
        b0, b1 = B[j % m], B[(j + 1) % m]
        step_a = j >= m or (i < n and (a1.co - b0.co).length <= (b1.co - a0.co).length)
        try:
            bm.faces.new((a0, a1, b0) if step_a else (a0, b1, b0))
            made += 1
        except ValueError:
            pass
        if step_a:
            i += 1
        else:
            j += 1
    return made


def shoe_pair2(ctx, name, mat, sole_mat, style='oxford', opts=None):
    o_ = dict(opts or {})
    N, MA = o_.get('stations', 13), o_.get('arc', 12)
    N0 = N
    extra = o_.get('extra', 0.0)
    side_clr, top_clr = o_.get('side_clr', 0.0055) + extra, o_.get('top_clr', 0.006) + extra
    toe_room, heel_room = o_.get('toe_room', 0.014), o_.get('heel_room', 0.006)
    boot = style == 'boot'
    pump = style == 'pump'    # r13 (verify-r8 #4): a 1943 women's court shoe - a low throat over the instep, a shaped heel
    # r19 (verify-r13 #4: the aux pumps "read as slippers/clogs"; she gets laced service shoes): the pump's smooth back
    # topline, its counter drawn in round the heel and its domed toe and heel ends, on any style that asks for them
    smooth_back = pump or o_.get('smooth_back', False)
    hug_on = pump or o_.get('hug', False)
    dome_on = pump or o_.get('dome', False)
    z_g = o_.get('ground', -0.002)
    sole_t, heel_h = o_.get('sole_t', 0.007), o_.get('heel_h', 0.022)
    welt, heel_in = o_.get('welt', 0.0032), o_.get('heel_inset', 0.0018)
    heel_frac = o_.get('heel_frac', 0.27)
    human = ctx.human
    mw = human.matrix_world
    ank_z = ctx.m['ankle_z']
    z_back = o_.get('top_back', 0.058)
    z_side = o_.get('top_side', 0.046)
    if boot:
        z_back = z_side = o_.get('collar', ank_z + 0.008)
    rim_in, rim_down = o_.get('rim_in', 0.003), o_.get('rim_down', 0.0045)
    q_dip = o_.get('dip_at', 0.5)
    cover_z = min(z_back, z_side) - o_.get('cover_below', 0.012)
    out = bmesh.new()
    covered, lids, info = 0, 0, {}
    under = []   # r13: per foot, (A, fwd, lat, u0, u1, sole_top, C, Aw): the insole, for the contained garments' trim
    squeeze = []   # r22: per foot, (A, fwd, lat, inside(u, z) -> (centre, half-width) | None): the pinched waist's wall
    for k in ('l', 'r'):
        A = ctx.bone['foot_' + k][0].copy()
        Bb = ctx.bone['ball_' + k][0].copy()
        fwd = Vector((Bb.x - A.x, Bb.y - A.y, 0)).normalized()
        lat = Vector((-fwd.y, fwd.x, 0))
        side = 1 if A.x > 0 else -1
        pts, legp = [], []
        top = ank_z + o_.get('shaft', 0.05)
        for v in human.data.vertices:
            if v.index not in ctx.visible:
                continue
            d = ctx.dom[v.index]
            if d not in ('foot_' + k, 'ball_' + k, 'calf_' + k):
                continue
            p = mw @ v.co
            if p.x * side <= 0:
                continue
            if p.z < ank_z + 0.04:
                pts.append((v.index, (p - A).dot(fwd), (p - A).dot(lat), p.z))
            if boot and p.z < top + 0.03:
                legp.append(p)
            # r14 (verify-r9: "a pale sliver at the back of the boot collar"): the skin left inside the shaft's top
            # (8 mm of it) pushed out through the back of the collar as the ankle flexed; `shaft_skin` (m) keeps less
            if p.z < (top - o_.get('shaft_skin', 0.008) if boot else cover_z):
                ctx.covered.add(v.index)
                covered += 1
        if not pts:
            continue
        # garments that run down into the shoe (the aux's stockings): their surface inside the upper too, `contain_gap`
        # under the leather (a shell smoothed over the ankle's front crease stands well off the skin there)
        extra_pts = []
        for gname in o_.get('contain', ()):
            g = bpy.data.objects.get(gname)
            if g is None or g.type != 'MESH':
                continue
            gm = g.matrix_world
            for v in g.data.vertices:
                p = gm @ v.co
                if p.x * side > 0 and p.z < ank_z + 0.012:
                    extra_pts.append((-1, (p - A).dot(fwd), (p - A).dot(lat), p.z))
        foot_pts = [q for q in pts if q[3] < ank_z + 0.012]            # the foot slab (not the shin above it)
        # r19 (verify-r13 #4: the aux's toe "boxy", a spade): with `free_ahead` (m) nothing under the closed vamp more
        # than that in front of the opening shapes the last - the foot's skin there is deleted with the covered foot
        # (only verts 1 cm under the cover line, so every face of it goes) and the contained garment (her stocking) is
        # cut away there (the trim below); the toe box then follows its own round toe, not the splayed bare toes
        _fa = o_.get('free_ahead')
        _sh0 = [q[1] for q in pts if ank_z < q[3] < ank_z + 0.03]
        free_from = ((max(_sh0) if _sh0 else 0.04) + side_clr + o_.get('open_ahead', 0.003) + _fa) if _fa is not None else 1e9

        def _free(q):
            return q[1] > free_from and (q[0] < 0 or q[3] < cover_z - 0.01)
        u_min = min(q[1] for q in foot_pts); u_max = max(q[1] for q in foot_pts)
        u0, u1 = u_min - heel_room, u_max + toe_room
        u_b = (Bb - A).dot(fwd)                                         # the ball line
        u_hf = u0 + heel_frac * (u1 - u0)                               # the heel's front face (the breast)

        # r22 (verify-r16 #2: "a sloped wedge from ball to heel filling the arch, no breast" - the waist fell from the
        # breast to the ball in one straight run, three sole stations chording the S): with `shank_hold` the waist stays
        # up at the seat for that share of its length in front of the breast and only then falls to the ball, the arch
        # under it opening like a 1940s heeled shoe's (the breast a square corner, the gap under the shank)
        _hold = o_.get('shank_hold', 0.0)
        _ws0 = u_hf + _hold * max(0.0, (u_b - 0.012) - u_hf)

        def sole_top(u):          # the top of the sole / heel under the upper (absolute z)
            w = 1.0 - _smoothstep(_ws0, u_b - 0.012, u)
            return z_g + sole_t + (heel_h - sole_t) * w

        _wn = o_.get('waist_narrow')
        _wpk = math.log(0.5) / math.log(max(0.05, min(0.95, o_.get('waist_peak', 0.5))))
        _wpw = o_.get('waist_pow', 0.8)

        def waist_k(u):
            # r22 (verify-r16 #2): the share of its width the sole keeps at `u` in the waist - 1 at the breast and at
            # the ball, `waist_narrow` at `waist_peak` of the way (a shank narrows soon after the breast), a sine bump
            # (power `waist_pow`: lower holds the narrow part over a longer run)
            if not _wn:
                return 1.0
            sw = (u - u_hf) / max(1e-6, (u_b - 0.012) - u_hf)
            if not 0.0 < sw < 1.0:
                return 1.0
            return 1.0 - (1.0 - _wn) * math.sin(math.pi * sw ** _wpk) ** _wpw

        log(f'footwear2 {name} {k}: last u0 {u0 * 1000:.1f} heel breast {u_hf * 1000:.1f} ball {u_b * 1000:.1f} '
            f'toe {u1 * 1000:.1f} mm (waist {(u_b - 0.012 - u_hf) * 1000:.1f}, descent from {_ws0 * 1000:.1f})')
        N = N0
        us = [u0 + (u1 - u0) * (0.5 - 0.5 * math.cos(math.pi * i / (N - 1))) for i in range(N)]
        half = (u1 - u0) / (N0 - 1) * 0.75 + 0.004
        _wst = int(o_.get('waist_stations', 0))
        if _wst:
            # r22: extra sections through the waist, so the upper's lower edge follows the arch's curve there instead of
            # chording it (a chord over the sole's top would open a slit between them)
            _a, _b = u_hf, u_b - 0.004
            _ex = [_a + (_b - _a) * (i + 1) / (_wst + 1) for i in range(_wst)]
            us = sorted(us + [u for u in _ex if min(abs(u - x) for x in us) > 0.005])
            N = len(us)
        C, Aw, T = [], [], []
        # r19 (verify-r13 #4: the aux's "high square vamp"): a station in front of the shin took the shin's own front
        # into its slice (and grew round the stocking on it), so the vamp ran up to the opening at ankle height + 2.7 cm;
        # with `vamp_instep` a station ahead of the shin's front is sized by the instep in front of it only
        _vi = o_.get('vamp_instep', False)
        _shf = [q[1] for q in pts if ank_z < q[3] < ank_z + 0.03]
        u_sf = max(_shf) if (_vi and _shf) else 1e9
        for u in us:
            sl = [q for q in foot_pts if abs(q[1] - u) < half]
            if u > u_sf:
                sl = [q for q in sl if q[1] > u_sf - 0.002] or sl
            if not sl:
                C.append(None); Aw.append(None); T.append(None); continue
            wmin = min(q[2] for q in sl); wmax = max(q[2] for q in sl); tmax = max(q[3] for q in sl)
            C.append((wmin + wmax) / 2); Aw.append((wmax - wmin) / 2 + side_clr); T.append(tmax + top_clr)
        for i in range(N):
            if C[i] is None:
                j = min((j for j in range(N) if C[j] is not None), key=lambda j: abs(j - i))
                C[i], Aw[i], T[i] = C[j], Aw[j], T[j]
        C, Aw, T = _smooth(C), _smooth(Aw), _smooth(T)
        # a round toe box (width and height close in together) and a heel round in plan (the counter stands upright)
        tz = o_.get('toe_zone', 0.020)   # r14 (verify-r9: the aux pumps "a long square toe"): an almond toe narrows
        for i, u in enumerate(us):       # over a longer run (toe_zone) and more gently (toe_pow ~1.2)
            ft = (u - (u_max - tz)) / (u1 - (u_max - tz))
            fh = ((u_min + 0.030) - u) / ((u_min + 0.030) - u0)
            s_t = math.sqrt(max(0.0, 1 - min(1.0, ft) ** o_.get('toe_pow', 2.2))) if ft > 0 else 1.0
            if ft > 0 and o_.get('toe_point'):   # the toe's tip drawn in a little more than its shoulders (almond)
                s_t *= 1.0 - o_['toe_point'] * min(1.0, ft) ** 2
            s_h = math.sqrt(max(0.0, 1 - min(1.0, fh) ** 2.4)) if fh > 0 else 1.0
            Aw[i] = max(0.004, Aw[i] * min(s_t, max(0.2, s_h)))
            zb = sole_top(u) - 0.001
            th_ = o_.get('toe_h', 0.42)
            T[i] = zb + max(o_.get('toe_min_h', 0.016), (T[i] - zb) * (th_ + (1 - th_) * s_t))
        # every body vertex of the foot above the sole inside its section (grow the short axis), and the contained
        # garments' vertices `contain_gap` inside it
        cg = o_.get('contain_gap', 0.0025)
        if o_.get('contain_interp'):
            # r13b (verify-r8 #4, the counter "tab"): each section was grown to hold every foot vertex within 13 mm of
            # it, so the heel's last section, 6 mm behind the heel, held the heel's sides 6 mm in front of it and stood
            # 29 mm wide behind a 24 mm one - a flared flat back on a pinched waist. Each vertex is checked against the
            # section lofted at its own place between two stations instead, and grows those two
            for _ in range(3):
                gA, gT = [1.0] * N, [1.0] * N
                for q in foot_pts + extra_pts:
                    u = q[1]
                    if not (us[0] <= u <= us[-1]) or _free(q):
                        continue
                    i = next(j for j in range(N - 1) if u <= us[j + 1])
                    f = (u - us[i]) / max(1e-9, us[i + 1] - us[i])
                    zb = sole_top(u) - 0.001
                    if not (zb < q[3] < ank_z + (0.012 if q[0] < 0 else 0.006)):
                        continue
                    c_, a_ = C[i] * (1 - f) + C[i + 1] * f, Aw[i] * (1 - f) + Aw[i + 1] * f
                    t_ = T[i] * (1 - f) + T[i + 1] * f
                    g_ = cg if q[0] < 0 else 0.0
                    zc_, b_ = (zb + t_) / 2, max(1e-4, (t_ - zb) / 2)
                    X, Z = (q[2] - c_) / max(1e-6, a_ - g_), (q[3] - zc_) / max(1e-6, b_ - g_)
                    n_ = N_TOP if Z > 0 else N_BOT
                    r_ = (abs(X) ** n_ + abs(Z) ** n_) ** (1.0 / n_)
                    if r_ <= 1.0:
                        continue
                    for j in (i, i + 1):
                        if us[j] > u_sf and u < u_sf:
                            continue
                        if abs(X) >= abs(Z):
                            gA[j] = max(gA[j], r_ * 1.03)
                        else:
                            gT[j] = max(gT[j], r_ * 1.03)
                for i, u in enumerate(us):
                    zb = sole_top(u) - 0.001
                    Aw[i] *= gA[i]
                    T[i] = zb + (T[i] - zb) * gT[i]
        for i, u in enumerate(us if not o_.get('contain_interp') else ()):
            zb = sole_top(u) - 0.001
            band = (u1 - u0) / (N0 - 1) * 0.55
            sl = [q for q in foot_pts if abs(q[1] - u) < band and zb < q[3] < ank_z + 0.006]
            sl += [q for q in extra_pts if abs(q[1] - u) < band and zb < q[3] < ank_z + 0.012]
            ga, gt = 1.0, 1.0
            zc_, b_ = (zb + T[i]) / 2, max(1e-4, (T[i] - zb) / 2)
            for q in sl:
                X, Z = (q[2] - C[i]) / max(1e-6, Aw[i] - (cg if q[0] < 0 else 0.0)), (q[3] - zc_) / max(1e-6, b_ - (cg if q[0] < 0 else 0.0))
                n_ = N_TOP if Z > 0 else N_BOT
                r_ = (abs(X) ** n_ + abs(Z) ** n_) ** (1.0 / n_)
                if r_ <= 1.0:
                    continue
                if abs(X) >= abs(Z):
                    ga = max(ga, r_ * 1.03)
                else:
                    gt = max(gt, r_ * 1.03)
            Aw[i] *= ga
            T[i] = zb + (T[i] - zb) * gt
        # the opening's front: just in front of the shin over the instep
        shin = [q[1] for q in pts if ank_z < q[3] < ank_z + 0.03]
        u_open = (max(shin) if shin else 0.04) + side_clr + o_.get('open_ahead', 0.003)
        if pump:   # r13: a pump's throat - the opening runs forward over the instep towards the toes
            u_open = min(u_open + o_.get('throat', 0.03), u_b - o_.get('throat_min_ball', 0.012))

        def T_at(u):
            if u <= us[0]:
                return T[0]
            for i in range(N - 1):
                if us[i] <= u <= us[i + 1]:
                    f = (u - us[i]) / max(1e-9, us[i + 1] - us[i])
                    return T[i] * (1 - f) + T[i + 1] * f
            return T[-1]
        z_front = T_at(u_open) + (o_.get('throat_lift', 0.0) if pump else 0.004)
        u_dip = u0 + q_dip * (u_open - u0)

        def z_cut(u):
            """the topline: the height the upper is cut down to at u (behind the opening's front)"""
            if boot:
                return z_side if u <= u_open else z_side + (u - u_open) * 3.0
            if u <= u0:
                return z_back
            if u <= u_dip:
                if smooth_back:   # r13: the back of the topline blends into its sides (a smooth curve, no tab at the counter)
                    return z_side + (z_back - z_side) * (1 - _smoothstep(u0, u_dip, u))
                return z_side + (z_back - z_side) * (1 - (u - u0) / (u_dip - u0)) ** 2
            if u <= u_open:
                return z_side + (z_front - z_side) * ((u - u_dip) / (u_open - u_dip)) ** 1.6
            return z_front + (u - u_open) * 3.0
        # the walls behind the opening's front stand well above the topline (the cut takes their tops off)
        # (r13 pump: 3 cm over it, `wall_over` - cut 8 mm under the crest, the counter's top was the section's shoulder,
        # where the wall turns in over the foot: a faceted inward-sloping band over a crease, a 'collar' round the heel)
        for i, u in enumerate(us):
            if u < u_open:
                T[i] = max(T[i], z_cut(u) + o_.get('wall_over', 0.008))
        under.append((A.copy(), fwd.copy(), lat.copy(), u0, u1, sole_top, list(us), list(C), list(Aw), free_from))
        # ---- the upper: a closed loft (rings round the last, fans at the heel and the toe)
        up = bmesh.new()
        rings = []
        _pp = o_.get('waist_pinch')
        pins = [0.0] * N
        for i, u in enumerate(us):
            zb = sole_top(u) - 0.001
            pin = 0.0
            # the pinch fades out `waist_pinch_h` over the section's floor - well under the topline, whose turned-in
            # lining rim (rim_in) would stand outside a wall drawn in under it
            zh_r = min((zb + T[i]) / 2, zb + o_.get('waist_pinch_h', 0.014))
            if _pp and waist_k(u) < 1.0:
                # r22: the upper's lower wall drawn in over the narrowed waist (a last's waist: the feather line follows
                # the narrow shank, the leather curving in under the arch) - else the upper's flat underside, as wide as
                # the foot, stood out round the narrow sole and was the wedge again. Its foot at the sole's top (0.86 of
                # the section's half-width there, 1.2 mm over its floor) is brought to `welt` inside the sole's edge
                ws_n = (Aw[i] + welt) * waist_k(u)
                f_ft = ((zh_r - zb - 0.0012) / max(1e-6, zh_r - zb)) ** _pp
                pin = max(0.0, min(0.8, (1.0 - (ws_n - welt) / max(1e-6, 0.86 * Aw[i])) / max(0.2, f_ft)))
            pins[i] = pin
            ring = []
            for j in range(MA):
                w, z = _sup_pt(C[i], Aw[i], zb, T[i], math.pi / 2 + 2 * math.pi * (j + 0.5) / MA)   # a facet across the crest, not a ridge
                if pin > 0.0 and z < zh_r:
                    w = C[i] + (w - C[i]) * (1.0 - min(0.9, pin * ((zh_r - z) / max(1e-6, zh_r - zb)) ** _pp))
                p = A + fwd * u + lat * w
                ring.append(up.verts.new((p.x, p.y, z)))
            rings.append(ring)
        for i in range(N - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(MA):
                up.faces.new((r0[j], r0[(j + 1) % MA], r1[(j + 1) % MA], r1[j]))
        if _pp and any(pins):
            def _pinched(u, z, us=list(us), C=list(C), Aw=list(Aw), T=list(T), pins=list(pins), st=sole_top):
                # the pinched wall's centre and half-width at (u, z) - None where the section is not drawn in there
                if not (us[0] <= u <= us[-1]):
                    return None
                i = next(j for j in range(len(us) - 1) if u <= us[j + 1])
                f = (u - us[i]) / max(1e-9, us[i + 1] - us[i])
                pin = pins[i] * (1 - f) + pins[i + 1] * f
                if pin <= 0.0:
                    return None
                c_, a_, t_ = C[i] * (1 - f) + C[i + 1] * f, Aw[i] * (1 - f) + Aw[i + 1] * f, T[i] * (1 - f) + T[i + 1] * f
                zb_ = st(u) - 0.001
                zh_ = min((zb_ + t_) / 2, zb_ + o_.get('waist_pinch_h', 0.014))
                if not (zb_ - 0.004 < z < zh_):
                    return None
                zc_, b_ = (zb_ + t_) / 2, max(1e-4, (t_ - zb_) / 2)
                Z = min(1.0, abs((max(z, zb_) - zc_) / b_))
                half = a_ * (1.0 - Z ** N_BOT) ** (1.0 / N_BOT)
                return c_, half * (1.0 - min(0.9, pin * ((zh_ - max(z, zb_)) / max(1e-6, zh_ - zb_)) ** _pp))
            squeeze.append((A.copy(), fwd.copy(), lat.copy(), _pinched))
        for ring, rev in ((rings[0], True), (rings[-1], False)):
            c = sum((v.co for v in ring), Vector()) / MA
            _cr = o_.get('cap_rings', 0) if rev else 0
            if dome_on and _cr:
                # r21 (verify-r15 #2: "a faceted counter"): the heel's end closed as one fan of MA long triangles to a
                # point 6 mm behind - from behind, flat facets meeting in a crease down the counter. `cap_rings` rings
                # round it (a quarter-ellipse: each smaller and further back) and only a short fan at the very end
                dpt = o_.get('cap_dome', 0.005)
                prev = ring
                for kc in range(1, _cr + 1):
                    th = (math.pi / 2) * kc / (_cr + 1)
                    s_, b_ = math.cos(th), math.sin(th) * dpt
                    nr = [up.verts.new(c + (v.co - c) * s_ - fwd * b_) for v in ring]
                    for j in range(MA):
                        up.faces.new((prev[(j + 1) % MA], prev[j], nr[j], nr[(j + 1) % MA]))
                    prev = nr
                ring = prev
                c = sum((v.co for v in ring), Vector()) / MA - fwd * dpt * 0.15
                c = up.verts.new(c)
                for j in range(MA):
                    f = (ring[j], ring[(j + 1) % MA], c)
                    up.faces.new(f[::-1])
                continue
            if dome_on:   # r13: the heel and the toe end in a dome, not a flat disc
                c = c + fwd * (o_.get('cap_dome', 0.005) * (-1 if rev else 0.6))
            c = up.verts.new(c)
            for j in range(MA):
                f = (ring[j], ring[(j + 1) % MA], c)
                up.faces.new(f[::-1] if rev else f)
        bmesh.ops.recalc_face_normals(up, faces=up.faces)
        # ---- the cutter: everything above the topline from behind the heel to in front of the opening
        cu = bmesh.new()
        NU = 36
        ua, ub = u0 - 0.04, u_open + 0.012
        wl = 0.14
        bot, topv = [], []
        for i in range(NU):
            u = ua + (ub - ua) * i / (NU - 1)
            zc = z_cut(u)
            row_b, row_t = [], []
            for w in (-wl, wl):
                p = A + fwd * u + lat * w
                row_b.append(cu.verts.new((p.x, p.y, zc)))
                row_t.append(cu.verts.new((p.x, p.y, 0.6)))
            bot.append(row_b); topv.append(row_t)
        for i in range(NU - 1):
            cu.faces.new((bot[i][0], bot[i][1], bot[i + 1][1], bot[i + 1][0]))
            cu.faces.new((topv[i][0], topv[i + 1][0], topv[i + 1][1], topv[i][1]))
            cu.faces.new((bot[i][0], bot[i + 1][0], topv[i + 1][0], topv[i][0]))
            cu.faces.new((bot[i][1], topv[i][1], topv[i + 1][1], bot[i + 1][1]))
        cu.faces.new((bot[0][0], topv[0][0], topv[0][1], bot[0][1]))
        cu.faces.new((bot[-1][0], bot[-1][1], topv[-1][1], topv[-1][0]))
        bmesh.ops.recalc_face_normals(cu, faces=cu.faces)
        up, nlid = _bool_cut(up, cu, f'{name}_{k}')
        lids += nlid
        loops = _open_loops(up)
        info[k] = {'u_open': round(u_open, 4), 'loops': [len(l) for l in loops], 'lid': nlid,
                   'heel': [(round((us[i] - u0) * 1000, 1), round(Aw[i] * 1000, 1)) for i in range(min(5, N))]}
        lining_faces = []
        if loops:
            edge = _ccw(loops[0])
            cen = sum((v.co for v in edge), Vector()) / len(edge)
            if hug_on:
                # r13 (verify-r8 #4, "a counter tab steps up at the back"): the last is sized by the ankle bones, so the
                # counter's top stood off the narrow back of the heel like a collar; a pump's counter hugs the heel -
                # its edge behind the waist is drawn in towards the leg, most at the back seam
                hug = o_.get('counter_hug', 0.005)
                for v in edge:
                    u = (v.co - A).dot(fwd)
                    t = max(0.0, min(1.0, (u - u0) / max(1e-4, u_dip - u0)))
                    d = Vector((cen.x - v.co.x, cen.y - v.co.y, 0))
                    if d.length > 1e-6 and t < 1.0:
                        v.co += d.normalized() * min(d.length * 0.5, hug * (1 - t) ** 1.5)
            if not boot:
                # the opening's edge turns in (and down) by the leather's thickness
                inner = []
                for v in edge:
                    d = Vector((cen.x - v.co.x, cen.y - v.co.y, 0))
                    d = d.normalized() if d.length > 1e-6 else Vector()
                    inner.append(up.verts.new(v.co + d * rim_in + Vector((0, 0, -rim_down))))
                for a_ in range(len(edge)):
                    b_ = (a_ + 1) % len(edge)
                    try:
                        f_ = up.faces.new((edge[a_], edge[b_], inner[b_], inner[a_]))
                        if o_.get('lining'):
                            lining_faces.append(f_)
                    except ValueError:
                        pass
            else:
                # the shaft: from the opening's own edge up the leg to the boot top
                epts = [v.co.copy() for v in edge]
                MS = o_.get('shaft_ring', 14)
                NZ = o_.get('shaft_rows', 5)
                off = o_.get('shaft_off', 0.0045) + extra * 0.35
                z0 = max(p.z for p in epts)
                sh = []
                for zi in range(1, NZ + 1):
                    z = z0 + (top - z0) * zi / NZ
                    sl = [p for p in legp if abs(p.z - z) < 0.02] or legp
                    cx_ = sum(p.x for p in sl) / len(sl); cy_ = sum(p.y for p in sl) / len(sl)
                    R = []
                    for j in range(MS):
                        a_ = 2 * math.pi * j / MS
                        d = Vector((math.sin(a_), -math.cos(a_), 0))
                        R.append(max([Vector((p.x - cx_, p.y - cy_, 0)).dot(d) for p in sl] + [0.03]))
                    R0 = list(R)
                    for _ in range(3):
                        R = [(R[j - 1] + 2 * R[j] + R[(j + 1) % MS]) / 4 for j in range(MS)]
                    if o_.get('shaft_hold_max'):   # r14 (verify-r9: "a pale sliver at the back of the boot collar"):
                        R = [max(R[j], R0[j]) for j in range(MS)]   # smoothing never pulls the shaft inside the heel cord
                    wgt = _smoothstep(0.0, 1.0, zi / NZ * 2.0)
                    crease = 0.0012 if zi == NZ // 2 + 1 else 0.0   # a soft crease ring where the ankle bends
                    ring = []
                    for j in range(MS):
                        a_ = 2 * math.pi * j / MS
                        d = Vector((math.sin(a_), -math.cos(a_), 0))
                        pl = Vector((cx_, cy_, 0)) + d * (R[j] + off + crease)
                        pe = _loop_at(epts, Vector((cen.x, cen.y, 0)), d)
                        pe = Vector((pe.x, pe.y, 0)) if pe is not None else pl
                        p = pe.lerp(pl, wgt)
                        ring.append(up.verts.new((p.x, p.y, z)))
                    sh.append(_ccw(ring))
                _zipper(up, edge, sh[0])
                for i in range(len(sh) - 1):
                    a0, a1 = sh[i], sh[i + 1]
                    kk = min(range(MS), key=lambda j: (a1[j].co - a0[0].co).length)
                    a1 = a1[kk:] + a1[:kk]
                    for j in range(MS):
                        up.faces.new((a0[j], a0[(j + 1) % MS], a1[(j + 1) % MS], a1[j]))
                    sh[i + 1] = a1
                ct = sum((v.co for v in sh[-1]), Vector()) / MS
                inner_t = [up.verts.new(Vector((ct.x, ct.y, v.co.z)) + (v.co - Vector((ct.x, ct.y, v.co.z))) * 0.9 + Vector((0, 0, -0.004))) for v in sh[-1]]
                for j in range(MS):
                    up.faces.new((sh[-1][j], sh[-1][(j + 1) % MS], inner_t[(j + 1) % MS], inner_t[j]))
        for f in up.faces:
            f.material_index = 0
        for f in lining_faces:   # r19: the opening's turned-in edge is the lining (light leather), not a black void
            if f.is_valid:
                f.material_index = 2
        # ---- the sole: welt, forepart, waist and heel block (material slot 1)
        NS = o_.get('sole_stations', 12)
        su0, su1 = u0 - welt * 0.6, u1 + welt * 0.6
        sus = [su0 + (su1 - su0) * (0.5 - 0.5 * math.cos(math.pi * i / (NS - 1))) for i in range(NS)]
        sus = sorted([u for u in sus if abs(u - u_hf) > 0.004] + [u_hf - 0.0005, u_hf + 0.0005])
        if _wst:   # r22: the sole's waist sampled as finely as the upper's (the arch a curve, not three planes)
            _a, _b = u_hf + 0.002, u_b - 0.004
            _ex = [_a + (_b - _a) * (i + 1) / (_wst + 2) for i in range(_wst + 1)]
            sus = sorted(sus + [u for u in _ex if min(abs(u - x) for x in sus) > 0.004])

        def at(arr, u):
            if u <= us[0]:
                return arr[0]
            for i in range(N - 1):
                if us[i] <= u <= us[i + 1]:
                    f = (u - us[i]) / max(1e-9, us[i + 1] - us[i])
                    return arr[i] * (1 - f) + arr[i + 1] * f
            return arr[-1]
        prof = []
        shaped = o_.get('heel_shape') in ('cuban', 'louis')
        seat = []
        for u in sus:
            c_, a_ = at(C, u), at(Aw, u)
            end = max(0.0, min(1.0, (u - su0) / 0.012)) * max(0.0, min(1.0, (su1 - u) / 0.010))
            heel = u <= u_hf
            ws = max(0.004, (a_ + welt - (heel_in if heel else 0.0)) * (0.55 + 0.45 * math.sqrt(end)))
            if not heel:
                # r22 (verify-r16 #2: "a sloped wedge from ball to heel filling the arch" - from her side at foot height
                # the waist's underside, as wide as the foot, read as one solid wedge from the ball to the heel): the sole
                # draws in at the waist (a women's shoe's shank), so the arch under it opens on both sides of both shoes
                ws = max(0.004, ws * waist_k(u))
            if heel and shaped:
                seat.append((u, c_, ws))
                zt = z_g + heel_h
                zb = zt - sole_t
            elif heel:
                zb, zt = z_g, z_g + heel_h
            else:
                zt = sole_top(u)
                zb = zt - sole_t
            ch = 0.0022
            bk = 0.9
            if heel and shaped and o_.get('heel_samples'):
                # r20: the seat plate over a shaped heel stands straight down to it (its chamfered underside left the
                # heel's top a ledge proud of it, "a box on a box" from behind)
                ch, bk = 0.0005, 0.995
            P2 = [(c_ + ws * bk, zb), (c_ + ws, zb + ch), (c_ + ws, zt), (c_ - ws, zt), (c_ - ws, zb + ch), (c_ - ws * bk, zb)]
            ring = []
            for (w, z) in P2:
                p = A + fwd * u + lat * w
                ring.append(up.verts.new((p.x, p.y, z)))
            prof.append(ring)
        s_faces = []
        waist_faces = []
        _wd = o_.get('waist_dark')
        for i in range(len(prof) - 1):
            a0, a1 = prof[i], prof[i + 1]
            # r22: the waist's underside (between the breast and the ball) blacked like the upper - the stained waist of
            # a 1940s sole; from her side it reads as the shadowed arch, not a lit brown wedge
            _um = 0.5 * (sus[i] + sus[i + 1])
            in_waist = _wd and u_hf + 0.002 < _um < u_b - 0.012
            # r23 (verify-r17 #18: "a dark diagonal line along the waist and shank" at heel y90): with the chamfers
            # either side of the tread blacked too, the waist's lower edge drew a black stripe rising from the ball to
            # the breast beside the brown welt - waist_dark 'under' blacks the tread alone, the edge stays the sole's
            _wj = (5,) if _wd == 'under' else (4, 5, 0)
            for j in range(6):
                f_ = up.faces.new((a0[j], a0[(j + 1) % 6], a1[(j + 1) % 6], a1[j]))
                s_faces.append(f_)
                if in_waist and j in _wj:
                    waist_faces.append(f_)
        for ring, rev in ((prof[0], True), (prof[-1], False)):
            c = up.verts.new(sum((v.co for v in ring), Vector()) / 6)
            for j in range(6):
                f = (ring[j], ring[(j + 1) % 6], c)
                s_faces.append(up.faces.new(f if rev else f[::-1]))
        if shaped and len(seat) >= 3:
            # r13 (verify-r8 #4: "a man's loafer with a brick block heel"): the heel of a 1943 women's shoe - narrower
            # than the seat it carries and tapering to a small top-lift set towards the back, its breast slanting back
            # (a Cuban heel) or curving in (a Louis heel). Rings from just inside the sole plate down to the ground, each
            # the seat's outline shrunk towards a point over the top-lift's centre; the top ring is buried 1 mm in the
            # plate (no coplanar cap), the top-lift capped flat.
            KH = o_.get('heel_rings', 6)
            s_bot = o_.get('heel_lift_scale', 0.6)
            uc_b = seat[0][0] + o_.get('heel_lift_at', 0.36) * (seat[-1][0] - seat[0][0])
            cc_b = sum(q[1] for q in seat) / len(seat)
            _hs = o_.get('heel_samples')
            if _hs:
                # r20 (verify-r14 #4: "a blocky faceted heel"): the seat's outline from the sole's few stations (3-4 a
                # side) gave a prism of flat faces - a Catmull-Rom curve through those stations resampled at
                # `heel_samples` a side (cosine-spaced, denser round the back), drawn in 3 % so it stays under the plate
                P_ = [(q[0], q[1], q[2]) for q in seat]
                P_ = [P_[0]] + P_ + [P_[-1]]

                def _cr(i, f, k_):
                    p0, p1, p2, p3 = P_[i - 1][k_], P_[i][k_], P_[i + 1][k_], P_[i + 2][k_]
                    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f ** 3)
                ua_, ub_ = seat[0][0], seat[-1][0]
                rs = []
                for i in range(_hs):
                    f = 0.5 - 0.5 * math.cos(math.pi * i / (_hs - 1))
                    u = ua_ + (ub_ - ua_) * f
                    seg = 1
                    while seg < len(P_) - 3 and P_[seg + 1][0] < u:
                        seg += 1
                    span = max(1e-9, P_[seg + 1][0] - P_[seg][0])
                    t_ = min(1.0, max(0.0, (u - P_[seg][0]) / span))
                    rs.append((u, _cr(seg, t_, 1), max(0.002, _cr(seg, t_, 2) * o_.get('heel_inset_k', 0.97))))
                seat = rs
            outline = [(u, c_ + w_) for (u, c_, w_) in seat] + [(u, c_ - w_) for (u, c_, w_) in reversed(seat)]
            z_top = z_g + heel_h - sole_t + 0.001
            hr = []
            _rake = o_.get('heel_breast_rake')
            if _rake is not None:
                # r21 (verify-r15 #2: "a long sloped wedge under the arch ... must be a stacked block heel with a
                # breast"): the shrink towards one point raked the breast back ~35 degrees, so from the side the heel ran
                # on from the waist as one wedge. Here the top-lift is the seat's outline remapped - its front (the
                # breast) only `heel_breast_rake` behind the seat's front, its back `heel_back_in` inside the seat's
                # back, its sides `heel_side_taper` of the seat's width: a block with an upright breast, the open arch
                # in front of it. `heel_stack` lifts: a shallow groove (`stack_groove` deep, ~1 mm tall) round the
                # block at each lift's top, the stacked leather read from any side.
                ua_t, uf_t = seat[0][0], seat[-1][0]
                ub0, ub1 = ua_t + o_.get('heel_back_in', 0.004), uf_t - _rake
                s_side = o_.get('heel_side_taper', 0.86)
                um_ = (ua_t + uf_t) / 2

                def _ring_at(f, inset=0.0):
                    out_ = []
                    for (u, w) in outline:
                        ub = ub0 + (u - ua_t) * (ub1 - ub0) / max(1e-6, uf_t - ua_t)
                        wb = cc_b + (w - cc_b) * s_side
                        uu, ww = u + (ub - u) * f, w + (wb - w) * f
                        if inset:
                            du, dw = uu - um_, ww - cc_b
                            dl = math.hypot(du, dw) or 1.0
                            uu, ww = uu - du / dl * inset, ww - dw / dl * inset
                        out_.append((uu, ww))
                    return out_
                n_lift = max(1, int(o_.get('heel_stack', 0)))
                g_h, g_d = o_.get('stack_groove_h', 0.0011), o_.get('stack_groove', 0.00035)
                levels = [(0.0, 0.0)]
                for li in range(1, n_lift):
                    fz = li / n_lift
                    dz = g_h / max(1e-6, z_top - z_g)
                    levels += [(fz - dz * 0.5, 0.0), (fz, g_d), (fz + dz * 0.5, 0.0)]
                levels.append((1.0, 0.0))
                KH = len(levels)
                for (f, ins) in levels:
                    z = z_top + (z_g - z_top) * f
                    ring = []
                    for (uu, ww) in _ring_at(f, ins):
                        p = A + fwd * uu + lat * ww
                        ring.append(up.verts.new((p.x, p.y, z)))
                    hr.append(ring)
            for kk in range(KH if _rake is None else 0):
                f = kk / (KH - 1)
                z = z_top + (z_g - z_top) * f
                # Louis: the waist of the heel pinches in high (concave); Cuban: a straight taper
                sc = 1 - (1 - s_bot) * (f ** (0.7 if o_.get('heel_shape') == 'louis' else 1.0))
                ring = []
                for (u, w) in outline:
                    uu = uc_b + (u - uc_b) * sc
                    ww = cc_b + (w - cc_b) * sc
                    p = A + fwd * uu + lat * ww
                    ring.append(up.verts.new((p.x, p.y, z)))
                hr.append(ring)
            nO = len(outline)
            h_faces = []
            nS = len(seat)
            crisp = bool(_hs)   # r20: the breast and the top-lift their own vertices (hard edges round them)
            for kk in range(KH - 1):
                a0, a1 = hr[kk], hr[kk + 1]
                for j in range(nO):
                    if crisp and j == nS - 1:
                        continue          # the breast: below, on its own vertices
                    h_faces.append(up.faces.new((a0[j], a1[j], a1[(j + 1) % nO], a0[(j + 1) % nO])))
            if crisp:
                br = [[up.verts.new(hr[kk][j].co) for j in (nS - 1, nS)] for kk in range(KH)]
                for kk in range(KH - 1):
                    h_faces.append(up.faces.new((br[kk][0], br[kk + 1][0], br[kk + 1][1], br[kk][1])))
                lift = [up.verts.new(v.co) for v in hr[-1]]
                cb = up.verts.new(sum((v.co for v in lift), Vector()) / nO)
                for j in range(nO):
                    h_faces.append(up.faces.new((lift[j], cb, lift[(j + 1) % nO])))
            else:
                cb = up.verts.new(sum((v.co for v in hr[-1]), Vector()) / nO)
                for j in range(nO):
                    h_faces.append(up.faces.new((hr[-1][j], cb, hr[-1][(j + 1) % nO])))
            for f in h_faces:
                f.material_index = 1
        for f in s_faces:
            f.material_index = 1
        for f in waist_faces:
            f.material_index = 0
        me_k = bpy.data.meshes.new(f'{name}_{k}_tmp')
        up.to_mesh(me_k)
        up.free()
        out.from_mesh(me_k)
        bpy.data.meshes.remove(me_k)
    bmesh.ops.triangulate(out, faces=[f for f in out.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(out, faces=out.faces)
    if squeeze:
        # r22: a contained garment (her stocking) where the pinched waist drew the upper's wall in over it would show
        # through the leather (a pale sliver over the shank at y90, verify-r22 pass): those vertices are drawn in with
        # the wall, 1.5 mm inside it - moved, not cut (cutting the stocking's long faces opened a hole up to the topline)
        for gname in o_.get('contain', ()):
            g = bpy.data.objects.get(gname)
            if g is None or g.type != 'MESH':
                continue
            gm, gmi = g.matrix_world, g.matrix_world.inverted()
            moved = 0
            for v in g.data.vertices:
                p = gm @ v.co
                for (A_, fwd_, lat_, pinched_) in squeeze:
                    r_ = pinched_((p - A_).dot(fwd_), p.z)
                    if r_ is None:
                        continue
                    c_, half_ = r_
                    w_ = (p - A_).dot(lat_)
                    lim = max(0.002, half_ - o_.get('squeeze_gap', 0.0015))
                    if abs(w_ - c_) > lim and abs(w_ - c_) < half_ + 0.03:
                        p = p + lat_ * ((c_ + math.copysign(lim, w_ - c_)) - w_)
                        v.co = gmi @ p
                        moved += 1
                    break
            if moved:
                g.data.update()
                log(f'footwear2 {name}: {moved} {gname} verts drawn in with the pinched waist')
    if o_.get('trim_contained', pump):
        # r13: a garment that runs down into the shoe over the whole foot (the aux's stockings, down to the toes so the
        # instep in a pump's low throat is stocking, not skin) is cut away below the insole: the foot is not raised onto
        # the heel, so under the heel seat the stocking would hang out between the upper and the heel
        for gname in o_.get('contain', ()):
            g = bpy.data.objects.get(gname)
            if g is None or g.type != 'MESH':
                continue
            gm = g.matrix_world
            bad = set()
            for v in g.data.vertices:
                p = gm @ v.co
                for (A_, fwd_, lat_, u0_, u1_, st_, us_, C_, Aw_, ff_) in under:
                    u = (p - A_).dot(fwd_)
                    if not (u0_ - 0.01 < u < u1_ + 0.005):
                        continue
                    j = min(range(len(us_)), key=lambda i: abs(us_[i] - u))
                    # r19b (the r19 sweep: 395 000 px of the aux's stocking seen from inside - strips down the front of
                    # her thighs and knees in the run, the walk and the throw): the `free_ahead` cut had no height, so
                    # every stocking vertex in front of the opening line in plan view went - the knee and the front of
                    # the thigh stand over the toes. Only the foot slab the containment frees (`_free`: the garment's
                    # points under ank_z + 12 mm) is cut
                    if abs((p - A_).dot(lat_) - C_[j]) < Aw_[j] + 0.012 and (p.z < st_(u) + o_.get('trim_above_insole', 0.004)
                                                                        or (u > ff_ and p.z < ank_z + 0.012)):
                        bad.add(v.index); break
            if bad:
                gb = bmesh.new(); gb.from_mesh(g.data)
                gb.verts.ensure_lookup_table()
                bmesh.ops.delete(gb, geom=[f for f in gb.faces if any(vv.index in bad for vv in f.verts)], context='FACES')
                gb.to_mesh(g.data); gb.free(); g.data.update()
                log(f'footwear2 {name}: {len(bad)} {gname} verts under the insole trimmed')
    me = bpy.data.meshes.new(name)
    out.to_mesh(me)
    out.free()
    me.materials.append(mat)
    me.materials.append(sole_mat)
    if o_.get('lining'):
        import materials as MT
        from uniform import lin as _lin
        me.materials.append(MT.leather('shoe_lining', _lin(o_['lining']), rough=0.7))
    for p in me.polygons:
        p.use_smooth = True
    o = new_obj(name, me)
    geo.transfer_weights(o, human, ctx.rig)
    o['garment'] = 'boots'
    o['own_clearance'] = True
    for k, v in info.items():
        o['u_open_' + k] = v['u_open']
    log(f'footwear2 {name}: {style}, {len(o.data.polygons)} faces, {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris, '
        f'{covered} foot verts covered, lids {lids}, openings {info}')
    return o
