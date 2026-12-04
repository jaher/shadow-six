# shell.py - garment shells grown from the MPFB body surface: perfect fit + inherited skin weights.
import bpy, bmesh, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from common import *


# LIGHTS OUT guests (verify-r1, "spiky collars"): opt-in clean garment edges, set from the spec by build_char.py.
#  - the rim fold goes straight back onto the skin (nearest body point) instead of along the boundary vertex normal,
#    which at a bisected edge alternates between sliver faces and folded every other rim vertex sideways into the
#    opening (the saw-tooth along the V-necks and the blouse collars);
#  - decimation keeps the open edges: vertices within EDGE_BAND of a boundary are weighted out of the collapse, so a
#    clean hem or V-cut is not turned back into teeth by the polygon budget.
CLEAN_EDGES = False
EDGE_BAND = 0.012


class BodyCtx:
    """body surface data shared by all garments of one character"""
    def __init__(self, human, rig, dom, m):
        self.human, self.rig, self.dom, self.m = human, rig, dom, m
        gi = human.vertex_groups['body'].index
        self.visible = set(v.index for v in human.data.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups))
        bm = bmesh.new(); bm.from_mesh(human.data)
        bm.verts.ensure_lookup_table()
        kill = [f for f in bm.faces if not all(v.index in self.visible for v in f.verts)]
        bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
        self.bvh = BVHTree.FromBMesh(bm)
        bm.free()
        self.covered = set()   # body vertex indices hidden under garments (deleted at the end)
        B = m['bones']
        self.bone = {k: (Vector(h), Vector(t)) for k, (h, t) in B.items()}

    def dist_to_bone(self, co, name, end='head'):
        h, t = self.bone[name]
        return (co - (h if end == 'head' else t)).length


def make_shell(ctx, name, face_pred, offset=0.008, offset_fn=None, smooth=4, smooth_pred=None, min_off=0.003,
               shape_fn=None, rim=0.004, mat=None, target_tris=None, cover=True, cover_pred=None, cuts=(), keep_pred=None,
               keep_edges=False, dense_fn=None, sym=False):
    """face_pred(center, dom_bone, face_vert_indices) -> bool selects body faces for the garment.
    offset_fn(co, dom) -> metres outward (overrides offset). shape_fn(bm, ctx, orig_index_layer) for custom shaping.
    Returns the new object (parented to the rig with an Armature modifier, weights inherited)."""
    human = ctx.human
    me = human.data.copy(); me.name = name
    o = new_obj(name, me)
    o.parent = ctx.rig
    for g in human.vertex_groups:          # vertex-group NAMES live on the object: replicate in the same order
        o.vertex_groups.new(name=g.name)
    for md in list(o.modifiers):
        o.modifiers.remove(md)
    am = o.modifiers.new('Armature', 'ARMATURE'); am.object = ctx.rig
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    oi = bm.verts.layers.int.new('orig')
    for v in bm.verts:
        v[oi] = v.index
    dom = ctx.dom
    keep = []
    for f in bm.faces:
        idx = [v.index for v in f.verts]
        if not all(i in ctx.visible for i in idx):
            continue
        c = f.calc_center_median()
        ds = [dom[i] for i in idx]
        d = max(sorted(set(ds)), key=ds.count)   # sorted: a 2-2 tie went by string hash order, a new garment each run
        if face_pred(c, d, idx):
            keep.append(f)
    ks = set(keep)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in ks], context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.verts.ensure_lookup_table()
    if cover:
        cvs = [(Vector(c[0]), Vector(c[1])) for c in cuts if len(c) < 4]   # 4th element: edge-trim only (no cover)
        for f in bm.faces:
            if cover_pred is None or cover_pred(f.calc_center_median()):
                if not any(e.is_boundary for e in f.edges):
                    for v in f.verts:
                        if all((v.co - c).dot(n) < -0.012 for c, n in cvs):
                            ctx.covered.add(v[oi])
    bm.normal_update()
    normals = {v: v.normal.copy() for v in bm.verts}
    # offset along normals
    for v in bm.verts:
        d = offset_fn(v.co, dom[v[oi]]) if offset_fn else offset
        v.co += normals[v] * d
    if shape_fn:
        shape_fn(bm, ctx, oi)
    # smooth (anatomy -> cloth) with push-out constraint against the body surface
    interior = [v for v in bm.verts if not v.is_boundary and (smooth_pred is None or smooth_pred(v.co, dom[v[oi]]))]
    for it in range(smooth):
        bmesh.ops.smooth_vert(bm, verts=interior, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        push_out(bm, ctx, min_off)
    push_out(bm, ctx, min_off)
    # clean hems: bisect with planes (co, normal) and drop the side the normal points to
    for cut in cuts:
        co, no = cut[0], cut[1]
        sel = cut[2] if len(cut) > 2 else None
        if sel:   # local cut (armholes): only faces selected by sel(center)
            fs = [f for f in bm.faces if sel(f.calc_center_median())]
            # in index order: a set of BMesh elements iterates by address, so the bisect created its verts and faces in
            # a different order every run and the decimation after it gave a different garment each build (r5: the
            # slipover came out at 222-261 tris from the same code)
            bm.verts.index_update(); bm.edges.index_update()
            geom = (sorted({v for f in fs for v in f.verts}, key=lambda v: v.index)
                    + sorted({e for f in fs for e in f.edges}, key=lambda e: e.index) + fs)
        else:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(no), clear_outer=True, dist=0.0005)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.normal_update()
    # rim: fold the open border inward so the gap to the skin is closed (visible cloth thickness)
    if rim:
        bnd = [e for e in bm.edges if e.is_boundary]
        if bnd:
            bverts = set(v for e in bnd for v in e.verts)
            info = {tuple(round(x, 6) for x in v.co): (v.co.copy(), v.normal.copy()) for v in bverts}
            # (the layer exists before the extrusion: adding one re-allocates the vertex data and drops the references)
            rl = bm.verts.layers.float.get('rim_end')
            if rl is None:
                rl = bm.verts.layers.float.new('rim_end')
                bm.verts.ensure_lookup_table()
                bnd = [e for e in bm.edges if e.is_boundary]
                bverts = set(v for e in bnd for v in e.verts)
            r = bmesh.ops.extrude_edge_only(bm, edges=bnd)
            nv = [x for x in r['geom'] if isinstance(x, bmesh.types.BMVert)]
            # r14 (the r14 z-fight sweep, Tonino throw_stone 0.25: the jumper's neckline fold - the shoulder row swung down
            # onto the rim strip, 82 -> 4 deg - tied the strip's back face with the jumper's front): the strip's far row is
            # marked 'rim_end' so the bake can make the strip single-sided (bake.material_class_mask rim_back). Its back
            # face only ever looks into the closed space between the cloth and what lies under it
            for v in nv:
                v[rl] = 1.0
            for v in nv:
                k = tuple(round(x, 6) for x in v.co)
                if k in info:
                    co, n = info[k]
                    loc, fn, i, dist = ctx.bvh.find_nearest(co)
                    if CLEAN_EDGES and loc is not None and (co - loc).length < 0.04:
                        v.co = loc + fn * 0.0015          # straight back onto the skin: no sideways teeth
                        continue
                    depth = ((co - loc).dot(fn) if loc is not None else rim) + 0.0015
                    v.co = co - n * depth
    bm.to_mesh(me); bm.free()
    me.update()
    if mat:
        me.materials.clear(); me.materials.append(mat)
        for p in me.polygons:
            p.material_index = 0
    for p in me.polygons:
        p.use_smooth = True
    if target_tris:
        if CLEAN_EDGES or keep_edges:   # keep_edges: this shell's open border stays as dense as it was shaped (a hairline)
            g = edge_group(o)
            if keep_pred:   # e.g. a stand collar: kept dense like the open edges (see uniform.top)
                o.vertex_groups[g].add([v.index for v in me.vertices if keep_pred(v.co)], 1.0, 'REPLACE')
            if dense_fn:
                # r17 (verify-r11 #5: Tonino's jersey, "a stiff flat placket flap standing proud" beside the V): past the
                # 12 mm edge band the collapse brought the upper front down to a few long triangles fanned from the V's
                # corners; skinned (the V's rim follows the neck and collarbones, the chest the spine) they folded into a
                # flat flap on one side. dense_fn(co) -> 0..1 grades a zone (here the front round the V) part way out of
                # the collapse, so the density falls off smoothly instead of stepping from the band to long fans
                vg = o.vertex_groups[g]
                gi = vg.index
                for v in me.vertices:
                    w = dense_fn(v.co)
                    if w > 0.0:
                        w0 = next((e.weight for e in v.groups if e.group == gi), 0.0)
                        if w > w0:
                            vg.add([v.index], w, 'REPLACE')
            decimate(o, target_tris, vgroup=g, invert=True, factor=8.0, symmetry=sym)
            o.vertex_groups.remove(o.vertex_groups['_edge'])
        else:
            decimate(o, target_tris, symmetry=sym)
    log(f'shell {name}: {tri_count(o)} tris')
    return o


def edge_group(o, band=None):
    """vertex group '_edge' = vertices within `band` of an open boundary (weight 1 at the edge, 0 at band); used
    inverted by the decimator so the collapse leaves hems, V-cuts and collars straight. Returns its name."""
    band = EDGE_BAND if band is None else band
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    bverts = [v.co.copy() for v in bm.verts if v.is_boundary]
    bm.free()
    g = o.vertex_groups.get('_edge') or o.vertex_groups.new(name='_edge')
    if not bverts:
        return g.name
    from mathutils.kdtree import KDTree
    kd = KDTree(len(bverts))
    for i, c in enumerate(bverts):
        kd.insert(c, i)
    kd.balance()
    for v in me.vertices:
        co, i, d = kd.find(v.co)
        if d < band:
            g.add([v.index], 1.0 - d / band, 'REPLACE')
    return g.name


def push_out(bm, ctx, min_off):
    for v in bm.verts:
        loc, n, i, dist = ctx.bvh.find_nearest(v.co)
        if loc is None:
            continue
        d = (v.co - loc).dot(n)
        if d < min_off:
            v.co = loc + n * min_off


def decimate(o, target_tris, vgroup=None, invert=False, factor=1.0, symmetry=False):
    t = tri_count(o)
    if t <= target_tris:
        return
    md = o.modifiers.new('Dec', 'DECIMATE')
    md.ratio = max(0.02, target_tris / t)
    md.use_collapse_triangulate = True
    if symmetry:   # r14: a mirror-symmetric collapse (the MakeHuman body is symmetric in X): no lopsided mouth or eyes
        md.use_symmetry = True; md.symmetry_axis = 'X'
    if vgroup:
        md.vertex_group = vgroup; md.invert_vertex_group = invert; md.vertex_group_factor = factor
    activate(o)
    bpy.ops.object.modifier_move_to_index(modifier=md.name, index=0)
    bpy.ops.object.modifier_apply(modifier=md.name)


def surface_tree(o):
    """r13b: a BVH of o's mesh as it is now (object space), for unfold_collapse"""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def relax_folds(o, tree, zmin, zmax, max_deg=50.0, iters=6, skip=(), keep=None):
    """r14 (verify-r9 #7, the Larks' neck crease): after the body collapse, every edge between zmin and zmax whose two
    faces turn more than `max_deg` from each other (a fold or a sharp ridge on what is smooth skin: the neck, the jaw)
    has its vertices eased toward their neighbours and back onto the pre-collapse surface (`tree`), a few rounds.
    Boundary vertices (hems of the deleted skin), `skip` (vertex indices: the ears, the lips) and verts where
    keep(co) is False stay. Returns (vertices moved, worst dihedral left in the band, deg)."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bm.normal_update()
    sk = set(skip or ())
    moved = set()
    def sharp():
        out, worst = set(), 0.0
        for e in bm.edges:
            if len(e.link_faces) != 2:
                continue
            f1, f2 = e.link_faces
            c = (e.verts[0].co + e.verts[1].co) / 2
            if not (zmin <= c.z <= zmax):
                continue
            if any(v.index in sk for v in e.verts):
                continue
            if keep is not None and not keep(c):
                continue
            a = math.degrees(f1.normal.angle(f2.normal, 0.0))
            worst = max(worst, a)
            if a > max_deg:
                for f in (f1, f2):
                    for v in f.verts:
                        if not v.is_boundary and v.index not in sk:
                            out.add(v)
        return out, worst
    worst = 0.0
    for _ in range(iters):
        vs, worst = sharp()
        if not vs:
            break
        new = {}
        for v in vs:
            nb = [e.other_vert(v).co for e in v.link_edges]
            if not nb:
                continue
            c = v.co.lerp(sum(nb, Vector()) / len(nb), 0.6)
            loc, n, i, d = tree.find_nearest(c)
            new[v] = loc if loc is not None else c
        for v, c in new.items():
            v.co = c; moved.add(v.index)
        bm.normal_update()
    _, worst = sharp()
    bm.to_mesh(o.data); o.data.update(); bm.free()
    return len(moved), worst


def unfold_collapse(o, tree, near=0.002, src_dot=-0.5, nb_dot=-0.3, self_dot=-0.2):
    """r13b: wind back the triangles a decimation turned over - facing against the pre-collapse surface they lie on
    (within `near`) AND against their own neighbours (a fold, not a sharp crease: a crease keeps its faces' normals on
    the surface's side). Returns how many were wound back."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    bad = []
    for f in bm.faces:
        loc, nrm, idx, d = tree.find_nearest(f.calc_center_median())
        if loc is None or d > near or f.normal.dot(nrm) >= src_dot:
            continue
        nb = Vector()
        for e in f.edges:
            for g in e.link_faces:
                if g is not f:
                    nb += g.normal * g.calc_area()
        if nb.length > 1e-12 and f.normal.dot(nb.normalized()) < nb_dot:
            bad.append(f)
    # r13c: a triangle folded over its neighbours where nothing of the old surface lies within `near` (the long
    # triangles the collapse laid across a fold - the Larks' ear fronts): it faces against its own vertices' normals,
    # so the renderer lit it from behind. Wound back as well
    def folded():
        out = []
        for f in bm.faces:
            if f in seen:
                continue
            vn = Vector()
            for v in f.verts:
                vn += v.normal
            if vn.length > 1e-12 and f.normal.dot(vn.normalized()) < self_dot:
                out.append(f)
        return out
    seen = set(bad)
    # a fold is first relaxed (its corners eased toward their neighbours' centroid: a fin of two triangles closed like a
    # book opens out again); what is still folded after that is wound back
    relaxed = False
    for _ in range(4):
        fl = folded()
        if not fl:
            break
        relaxed = True
        for v in {v for f in fl for v in f.verts}:
            nb = [e.other_vert(v).co for e in v.link_edges]
            if nb:
                v.co = v.co.lerp(sum(nb, Vector()) / len(nb), 0.5)
        bm.normal_update()
    bad += folded()
    if bad or relaxed:
        if bad:
            bmesh.ops.reverse_faces(bm, faces=bad)
        bm.to_mesh(o.data); o.data.update()
    bm.free()
    return len(bad)


def loop_subdivide_region(o, group, levels=2, min_w=0.999, ramp=0.0, face_attr=None):
    """r26 (verify-r20 #1, the civilian Lark's right lobe at close ear zoom: "a polygon outline - 5 or 6 straight
    segments, a pointed vertex at the bottom, flat lighter facets on the upper-left plane"): the faces whose three
    vertices all carry `group` (>= min_w) are Loop-subdivided `levels` times in place - each triangle into four, the new
    edge points at 3/8 (a + b) + 1/8 (c + d) and every old vertex inside the region eased to (1 - n beta) v + beta sum(nb)
    (Loop's beta) - so a coarse patch held at MakeHuman's own resolution (an ear lobe: ~6 segments round its rim) gets a
    smooth, rounded limit-like surface and outline. The region's border stays exactly where it was: a vertex with any face
    outside the region (or on an open border) keeps its place and an edge on the border is not split - the region's
    faces along it are cut with the split patterns (and re-triangulated), the faces outside are never touched (split at
    a border midpoint, a coarse collapsed triangle beside the patch became a fan of slivers that all took its normal: a
    pale comb along the border). UVs, colour attributes and skin weights are interpolated by the split (linear).
    ramp (m, r27 - verify-r21 #6, "a doubled edge - two dark lines with a pale strip - down the back of the lobe" at
    earz y240): with the border held and the inside smoothed at full strength, the first rows inside the border were
    pulled in (~1 mm on the lobe's curved back) while the border stayed - the narrow strip of faces between them stood
    at its own angle where the lobe meets the head skin and caught the light as a second edge beside the lobe's own.
    The smoothing is faded in from the border instead - each vertex and each new edge point moves `w` of the way from
    its linear (flat) place to its Loop place, w a smoothstep of its distance along the patch's edges from the border
    (0 on it, 1 from `ramp` in): the patch leaves its border in the plane of the coarse faces there (no kink) and is
    fully smooth from `ramp` in.
    face_attr: the name of an INT face attribute set to 1 on the region's faces (diagnosis), or None.
    Returns (region faces before, after)."""
    vg = o.vertex_groups.get(group)
    if vg is None:
        return 0, 0
    gi = vg.index
    bm = bmesh.new(); bm.from_mesh(o.data)
    dl = bm.verts.layers.deform.active
    if dl is None:
        bm.free()
        return 0, 0
    fl = bm.faces.layers.int.new('_loop_region')
    n0 = 0
    for f in bm.faces:
        if all(v[dl].get(gi, 0.0) >= min_w for v in f.verts):
            f[fl] = 1
            n0 += 1
    if n0 == 0:
        bm.free()
        return 0, 0
    # the region is triangles (the collapse triangulated everything); an n-gon in it is cut first
    ng = [f for f in bm.faces if f[fl] and len(f.verts) != 3]
    if ng:
        bmesh.ops.triangulate(bm, faces=ng, quad_method='BEAUTY', ngon_method='BEAUTY')
    # (a bmesh operator call leaves every python reference to the old elements dead, but keeps their order and appends
    # the new vertices: the vertices are tracked by index across the split)
    W = None
    if ramp > 0:
        # the smoothing weight of each region vertex: distance from the border along the region's edges (Dijkstra)
        import heapq
        bm.verts.ensure_lookup_table(); bm.verts.index_update()
        Fs0 = {f for f in bm.faces if f[fl]}
        V0 = {v for f in Fs0 for v in f.verts}
        dist = {}
        hp = []
        for v in V0:
            if not all(f in Fs0 for f in v.link_faces) or any(len(e.link_faces) != 2 for e in v.link_edges):
                dist[v.index] = 0.0
                hp.append((0.0, v.index))
        heapq.heapify(hp)
        while hp:
            d0, i = heapq.heappop(hp)
            if d0 > dist.get(i, 1e9):
                continue
            v = bm.verts[i]
            for e in v.link_edges:
                if not any(f in Fs0 for f in e.link_faces):
                    continue
                u = e.other_vert(v)
                if u not in V0:
                    continue
                d1 = d0 + e.calc_length()
                if d1 < dist.get(u.index, 1e9):
                    dist[u.index] = d1
                    heapq.heappush(hp, (d1, u.index))
        def _ss(t):
            t = min(1.0, max(0.0, t))
            return t * t * (3.0 - 2.0 * t)
        W = {i: _ss(d / ramp) for i, d in dist.items()}
    for _ in range(levels):
        bm.verts.ensure_lookup_table(); bm.verts.index_update()
        F = [f for f in bm.faces if f[fl]]
        Fs = set(F)
        V = {v for f in F for v in f.verts}
        def inner_v(v):
            return all(f in Fs for f in v.link_faces) and not any(len(e.link_faces) != 2 for e in v.link_edges)
        def inner_e(e):
            return len(e.link_faces) == 2 and all(f in Fs for f in e.link_faces)
        # only the edges inside the region are split: an edge on its border stays whole, so the faces outside the region
        # are never touched (split at a border midpoint, a coarse collapsed triangle beside the patch became a fan of
        # slivers that all took its normal - a pale comb along the border)
        E = {e for f in F for e in f.edges if inner_e(e)}
        newco = {}
        for v in V:
            if inner_v(v):
                nb = [e.other_vert(v).co for e in v.link_edges]
                n = len(nb)
                beta = (5.0 / 8.0 - (3.0 / 8.0 + 0.25 * math.cos(2.0 * math.pi / n)) ** 2) / n
                lc = v.co * (1.0 - n * beta) + sum(nb, Vector()) * beta
                wv = 1.0 if W is None else W.get(v.index, 0.0)
                newco[v.index] = v.co + (lc - v.co) * wv
        epts = []
        for e in E:
            a, b = e.verts
            f1, f2 = e.link_faces
            c = next(x for x in f1.verts if x != a and x != b)
            d = next(x for x in f2.verts if x != a and x != b)
            p = (a.co + b.co) * 0.375 + (c.co + d.co) * 0.125
            we = 1.0
            if W is not None:
                we = 0.5 * (W.get(a.index, 0.0) + W.get(b.index, 0.0))
                mid = (a.co + b.co) * 0.5
                p = mid + (p - mid) * we
            epts.append((a.index, b.index, p, we))
        nv0 = len(bm.verts)
        bmesh.ops.subdivide_edges(bm, edges=list(E), cuts=1, use_grid_fill=True, use_single_edge=True)
        # the region's faces on its border (one or two edges cut) are left with four or five corners by the split
        ng = [f for f in bm.faces if len(f.verts) > 3]
        if ng:
            bmesh.ops.triangulate(bm, faces=ng, quad_method='BEAUTY', ngon_method='BEAUTY')
        bm.verts.ensure_lookup_table(); bm.verts.index_update()
        # each old edge's new vertex: the new vertex joined to both its ends that still sits on its midpoint (a
        # triangulated corner can join another edge's new vertex to both ends too)
        moves = []
        for ia, ib, p, we in epts:
            a, b = bm.verts[ia], bm.verts[ib]
            mid = (a.co + b.co) * 0.5
            best, bd = None, 1e-6
            for e in a.link_edges:
                w = e.other_vert(a)
                if w.index < nv0 or not any(e2.other_vert(w) == b for e2 in w.link_edges):
                    continue
                d = (w.co - mid).length
                if d < bd:
                    best, bd = w, d
            if best is not None:
                moves.append((best, p, we))
        for m, p, we in moves:
            m.co = p
            if W is not None:
                W[m.index] = we
        for i, co in newco.items():
            bm.verts[i].co = co
    n1 = sum(1 for f in bm.faces if f[fl])
    if face_attr:
        fa = bm.faces.layers.int.get(face_attr) or bm.faces.layers.int.new(face_attr)
        for f in bm.faces:
            f[fa] = 1 if f[fl] else 0
    bm.faces.layers.int.remove(fl)
    bm.to_mesh(o.data); o.data.update(); bm.free()
    return n0, n1


def ring_convexify(bm, verts, center_fn, amount=0.7, flare_fn=None):
    """pull each vertex's horizontal radius toward the ring's max-smoothed ellipse (boot shafts, skirts)."""
    rings = {}
    for v in verts:
        rings.setdefault(round(v.co.z / 0.01), []).append(v)
    for k, vs in rings.items():
        c = center_fn(vs)
        rs = [(Vector((v.co.x - c.x, v.co.y - c.y))).length for v in vs]
        rmax = max(rs); rmean = sum(rs) / len(rs)
        target = 0.5 * (rmax + rmean)
        for v, r in zip(vs, rs):
            if r < 1e-6:
                continue
            tr = target * (flare_fn(v.co) if flare_fn else 1.0)
            nr = r + (max(r, tr) - r) * amount
            d = Vector((v.co.x - c.x, v.co.y - c.y)) * (nr / r)
            v.co.x = c.x + d.x; v.co.y = c.y + d.y


def centroid(vs):
    c = Vector()
    for v in vs:
        c += v.co
    return c / len(vs)


def delete_covered(ctx, margin_faces=True):
    """remove body faces fully hidden under garments (saves ~40% of the body triangles)."""
    human = ctx.human
    bm = bmesh.new(); bm.from_mesh(human.data)
    bm.verts.ensure_lookup_table()
    kill = [f for f in bm.faces if all(v.index in ctx.covered for v in f.verts)]
    bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
    bm.to_mesh(human.data); bm.free()
    log(f'body: removed {len(kill)} covered faces')


def hull2d(pts):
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


def slice_convexify(verts, axis=2, step=0.01, amount=1.0, grow=0.0):
    """per slice along `axis`, push vertices out to the slice's 2D convex hull (removes toes, buttock clefts...)."""
    ax = [i for i in range(3) if i != axis]
    bins = {}
    for v in verts:
        bins.setdefault(int(math.floor(v.co[axis] / step)), []).append(v)
    for k, vs in bins.items():
        if len(vs) < 4:
            continue
        P = [(v.co[ax[0]], v.co[ax[1]]) for v in vs]
        H = hull2d([(round(a, 5), round(b, 5)) for a, b in P])
        if len(H) < 3:
            continue
        cx = sum(p[0] for p in P) / len(P); cy = sum(p[1] for p in P) / len(P)
        for v, (x, y) in zip(vs, P):
            dx, dy = x - cx, y - cy
            L = math.hypot(dx, dy)
            if L < 1e-7:
                continue
            ux, uy = dx / L, dy / L
            best = None
            for i in range(len(H)):   # ray from centroid vs hull edges
                ax_, ay_ = H[i]; bx, by = H[(i + 1) % len(H)]
                ex, ey = bx - ax_, by - ay_
                den = ux * ey - uy * ex
                if abs(den) < 1e-12:
                    continue
                t = ((ax_ - cx) * ey - (ay_ - cy) * ex) / den
                u = ((ax_ - cx) * uy - (ay_ - cy) * ux) / den
                if t > 0 and -1e-6 <= u <= 1 + 1e-6:
                    best = t if best is None else min(best, t)
            if best and best > L:
                nl = L + (best + grow - L) * amount
                v.co[ax[0]] = cx + ux * nl; v.co[ax[1]] = cy + uy * nl
