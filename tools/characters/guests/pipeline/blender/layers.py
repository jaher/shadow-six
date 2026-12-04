# layers.py - LIGHTS OUT guests: garment layers never lie on, or within a couple of millimetres of, the layer under
# them, and the parts of an under-layer that an outer garment hides are removed (user 2026-11-18: "Make sure there is
# no z-fighting in the geometry"; verify-r2: the coat's collar triangles poked through Lark's blouse collar in jagged
# dark shards). Runs after the outfit and the kit are built, before the hair and the headgear (spec `layers`).
#   rank: what lies on what (the body is handled by make_shell's own push-out and delete_covered).
#   clearance: every vertex of a rank-r part that lies within `reach` of a lower-rank surface running ALONG it (the
#     part's own normal within ~70 deg of that surface's, either side: a garment's outer face or a solid piece's
#     underside; never a band's edge or a cuff's rim crossing it) is moved out along that surface's normal to `gap`
#     (at most `max_push` from where it was built). Real cloth thickness, not a depth bias.
#   cull_covered: a face of a lower garment goes only when every one of its corners is covered by an outer GARMENT
#     (rays along the normal from the corner and from four points `margin` away on the surface all hit it within
#     `cover`), so no hole can open at a hem, a cuff, a neckline or a front opening.
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from common import *

RANK = {
    'outfit_shirt': 1,
    'outfit_waistcoat': 2,
    'outfit_skirt': 2.5,                          # the aux jacket's hem lies over the skirt
    'outfit_tunic': 3, 'outfit_coatskirt': 3,
    'outfit_lapels': 4, 'outfit_coat_details': 4, 'outfit_details': 4, 'kit_belt': 4, 'kit_patch_l': 4, 'kit_patch_r': 4,
    'kit_buckle': 5, 'kit_handbag_strap': 5, 'kit_scarf': 5,
}
# thin pieces lying across a garment at any angle (a rolled rag's edges dip into the jumper where it curves away): no
# normal agreement test, every vertex near a lower surface keeps the gap
NO_AGREE = ('kit_scarf', 'kit_handbag_strap', 'kit_belt')
# r8 (zfight sweep, Lark idle close-up: the coat's front facing within 0.3 mm of the coat skirt it rides on): pieces that
# ride on a skirt take their weights from its nearest vertex, not its exact surface, so in a pose they drift a fraction of a
# millimetre towards it - they keep this much more cloth thickness
GAP_EXTRA = {'outfit_coat_details': 0.0015, 'kit_handbag_strap': 0.0015}   # r10: the strap rides on two garments' weights
# outer layers that may hide an under-layer (closed garments; small details, buttons and straps never do)
OCCLUDERS = ('outfit_waistcoat', 'outfit_skirt', 'outfit_tunic', 'outfit_coatskirt', 'outfit_lapels')
# garment shells a lower layer is tucked in under (r8 tuck; not the shawl band lying on the coat: it stands off itself)
TUCK_UNDER = ('outfit_waistcoat', 'outfit_skirt', 'outfit_tunic', 'outfit_coatskirt')


def _rank_of(n, o):
    """a part's layer rank: its own `layer_rank` (r10: the aux's stockings run inside her shoes, the Lark's slacks over
    hers - both 'outfit_trousers') or the table's"""
    r = o.get('layer_rank') if o is not None else None
    return r if r is not None else RANK.get(n)


def _ranked(parts, outfit_only=False):
    out = []
    for n, o in parts.items():
        r = _rank_of(n, o)
        if r is None or (outfit_only and not n.startswith('outfit_')):
            continue
        out.append((r, n, o))
    return sorted(out, key=lambda x: x[0])


def _world_bm(objs):
    bm = bmesh.new()
    for o in objs:
        t = bmesh.new(); t.from_mesh(o.data); t.transform(o.matrix_world)
        me_ = bpy.data.meshes.new('_lay'); t.to_mesh(me_); t.free(); bm.from_mesh(me_); bpy.data.meshes.remove(me_)
    bm.normal_update()
    return bm


def _tree(objs):
    bm = _world_bm(objs)
    tr = BVHTree.FromBMesh(bm)
    bm.free()
    return tr


def _boundary_verts(me):
    """indices of the vertices on open edges (a shell's rim: where its fold dives back under, towards the skin)"""
    bm = bmesh.new(); bm.from_mesh(me)
    out = {v.index for v in bm.verts if v.is_boundary}
    bm.free()
    return out


def clearance(parts, gap=0.0022, reach=0.012, iters=2, max_in=0.008, max_push=0.010, agree=0.35):
    """parts: {name: obj}. Pushes every ranked part out of the lower-ranked ones. Returns {name: moved verts}.
    r8 (verify-r3, "teeth under Lark's blouse collar"): a garment's rim fold runs from its outer surface straight back to
    the skin, through the layers under it, and its last row (the open edge) lies inside them. r7 pushed those rim
    vertices out to `gap` above the blouse, so the coat's and the slipover's neckline rims surfaced through the blouse
    collar as a row of dark teeth. A rim vertex that lies under a lower surface stays where it is: the fold crosses the
    layer under it at a steep angle (a clean line, no coplanar contact) and its end is hidden."""
    ranked = _ranked(parts)
    moved, worst = {}, {}
    for r, n, o in ranked:
        lower = [o2 for r2, n2, o2 in ranked if r2 < r]
        if not lower or o.get('own_clearance'):   # (r8: the shawl collar stands off the coat as whole sections)
            continue
        tree = _tree(lower)
        me = o.data
        rim = _boundary_verts(me) if n.startswith('outfit_') else set()
        gap_n = gap + GAP_EXTRA.get(n, 0.0)
        mw, mi = o.matrix_world, o.matrix_world.inverted()
        nmat = mw.to_3x3().inverted().transposed()
        start = {v.index: (mw @ v.co).copy() for v in me.vertices}
        cnt = set()
        for _ in range(iters):
            me.update()
            for v in me.vertices:
                p = mw @ v.co
                loc, nrm, i, d = tree.find_nearest(p, reach)
                if loc is None:
                    continue
                vn = (nmat @ v.normal).normalized()
                if n not in NO_AGREE and abs(vn.dot(nrm)) < agree:   # the surfaces cross at an angle (a cuff's rim): no lying-on
                    continue
                if n.startswith('outfit_') and vn.dot(nrm) < 0.0:
                    # r8 (verify-r3: dark shards on the aux jacket's hips): a garment's hem fold turns back towards the skin
                    # and faces inwards, under its own outer surface; pushing it out along the lower layer's normal turned
                    # it inside out through the outer surface. Only a garment's outward-facing side keeps the gap
                    continue
                s = (p - loc).dot(nrm)
                if v.index in rim and s < 0.0:      # a rim tucked under the layer below: leave it there
                    continue
                if -max_in < s < gap_n:
                    q = p + nrm * (gap_n - s)
                    if (q - start[v.index]).length > max_push:
                        q = start[v.index] + (q - start[v.index]).normalized() * max_push
                    v.co = mi @ q
                    cnt.add(v.index)
        me.update()
        if cnt and n.startswith('outfit_'):
            # r8 (verify-r3: a notch and dark shards where the aux jacket's hem was pushed out over the skirt): a push
            # is cloth draped over what lies under it, so it spreads to the neighbours (half the neighbours' mean push
            # per ring, two rings, outwards only) instead of leaving a single vertex standing out of its row
            nb = {v.index: set() for v in me.vertices}
            for e in me.edges:
                a_, b_ = e.vertices
                nb[a_].add(b_); nb[b_].add(a_)
            disp = {i: (mw @ me.vertices[i].co) - start[i] for i in cnt}
            for _ in range(2):
                add = {}
                for i, ns in nb.items():
                    if i in disp:
                        continue
                    ds = [disp[j] for j in ns if j in disp]
                    if ds:
                        add[i] = sum(ds, Vector()) * (0.5 / len(ns))
                for i, d in add.items():
                    me.vertices[i].co = mi @ ((mw @ me.vertices[i].co) + d)
                    disp[i] = d
                    cnt.add(i)
            me.update()
        moved[n] = len(cnt)
        worst[n] = round(max([((mw @ me.vertices[i].co) - start[i]).length for i in cnt] or [0]) * 1000, 1)
        big = [start[i] for i in cnt if ((mw @ me.vertices[i].co) - start[i]).length > 0.004]
        if big:   # where the large pushes were (diagnostics: a lower layer that should have been tucked under)
            log(f'layers: clearance {n}: {len(big)} verts pushed > 4 mm at z {min(p.z for p in big):.3f}..{max(p.z for p in big):.3f}, '
                f'x {min(p.x for p in big):+.3f}..{max(p.x for p in big):+.3f}, y {min(p.y for p in big):+.3f}..{max(p.y for p in big):+.3f}')
    log('layers: clearance (moved verts)', {k: v for k, v in moved.items() if v}, 'max push mm', {k: v for k, v in worst.items() if v})
    return moved


def drape(outer, inner, gap=0.0025, reach=0.012, iters=3, agree=0.35, max_push=0.008, zmax=None):
    """r14 (verify-r9 minor: pale flakes on the civilian Lark's slacks a finger's breadth over the hem): the slacks are a
    coarse shell whose flat facets cut through the shoe's rounded counter BETWEEN their vertices - no slacks vertex lay
    inside the shoe, so `clearance` (vertex by vertex) never moved one, and the counter's leather showed through the
    cloth. This test runs the other way: every vertex of `inner` (below `zmax`) is projected onto `outer`; where it lies
    outside, or less than `gap` under, an outer face it projects INTO (not past its edges - below the hem the shoe is
    meant to show; and never a rim face, the fold back under the hem), that face's corners are pushed out along its
    normal until the vertex lies `gap` under it (at most `max_push`). Real cloth over the shoe, not a depth bias.
    Returns the number of outer vertices moved."""
    mw, mi = outer.matrix_world, outer.matrix_world.inverted()
    me = outer.data
    ib = bmesh.new(); ib.from_mesh(inner.data); ib.transform(inner.matrix_world); ib.normal_update()
    pts = [(v.co.copy(), v.normal.copy()) for v in ib.verts if zmax is None or v.co.z < zmax]
    ib.free()
    moved, worst = set(), 0.0
    for _ in range(iters):
        bm = bmesh.new(); bm.from_mesh(me); bm.transform(mw); bm.normal_update()
        bm.faces.ensure_lookup_table()
        tree = BVHTree.FromBMesh(bm)
        push = {}
        for p, pn in pts:
            loc, n, fi, d = tree.find_nearest(p, reach)
            if loc is None:
                continue
            s = (p - loc).dot(n)
            if s <= -gap:
                continue
            if ((p - loc) - n * s).length > 0.0008:     # projects past the face's edge (the hem): not under this face
                continue
            if abs(pn.dot(n)) < agree:
                continue
            f = bm.faces[fi]
            if any(v.is_boundary for v in f.verts):       # a rim face (the fold back under the hem)
                continue
            amt = min(max_push, s + gap)
            for v in f.verts:
                cur = push.get(v.index)
                if cur is None or cur.length < amt:
                    push[v.index] = n * amt
        bm.free()
        if not push:
            break
        for i, vec in push.items():
            v = me.vertices[i]
            v.co = mi @ ((mw @ v.co) + vec)
            moved.add(i)
            worst = max(worst, vec.length)
        me.update()
    log(f'layers: drape {outer.name} over {inner.name}: {len(moved)} verts pushed out (max {worst * 1000:.1f} mm)')
    return len(moved)


def tuck(parts, body_tree, gap=0.0024, reach=0.03, min_body=0.0015, max_move=0.012):
    """r8 (verify-r3, the aux uniform's "pocket" blotch): a lower garment running up under an outer one (the aux skirt's
    waistband under the jacket, the blouse and the slipover under the coat) is pulled in under it to `gap`, instead of the
    outer garment being pushed out over it: r7 pushed the aux jacket up to 10 mm out over the skirt's top, a raised
    plateau with a dark outline on her hip. Only vertices the outer garment covers move (a ray out along the normal meets
    it within `reach`, or one in meets it within 12 mm: the lower garment came through it), never closer than `min_body`
    to the body and never more than `max_move`. Real cloth thickness: the layer under is under."""
    ranked = sorted([(RANK[n], n, o) for n, o in parts.items() if n in RANK and n.startswith('outfit_')], key=lambda x: x[0])
    out = {}
    for r, n, o in ranked:
        upper = [o2 for r2, n2, o2 in ranked if r2 > r and n2 in TUCK_UNDER]
        if not upper:
            continue
        tree = _tree(upper)
        me = o.data
        me.update()
        mw, mi = o.matrix_world, o.matrix_world.inverted()
        nmat = mw.to_3x3().inverted().transposed()
        cnt, worst = 0, 0.0
        for v in me.vertices:
            p = mw @ v.co
            vn = (nmat @ v.normal)
            if vn.length < 1e-6:
                continue
            vn.normalize()
            hin = tree.ray_cast(p - vn * 1e-4, -vn, 0.012)
            hout = tree.ray_cast(p + vn * 1e-4, vn, reach)
            # only an outer garment lying along this one counts (a rim fold crossing it on its way to the skin does not)
            if hin[0] is not None and hin[1].dot(vn) < 0.6:
                hin = (None,)
            if hout[0] is not None and hout[1].dot(vn) < 0.6:
                hout = (None,)
            if hin[0] is not None:
                q = hin[0] - vn * gap                      # through the outer garment: back under it
            elif hout[0] is not None and hout[3] < gap:
                q = hout[0] - vn * gap                     # too close under it
            else:
                continue
            loc, bn, i, d = body_tree.find_nearest(q)
            if loc is not None and (q - loc).dot(bn) < min_body:
                q = loc + bn * min_body
            dm = (q - p).length
            if dm > max_move or (q - p).dot(vn) > 0:       # never outwards, never far
                continue
            v.co = mi @ q
            cnt += 1
            worst = max(worst, dm)
        me.update()
        out[n] = (cnt, round(worst * 1000, 1))
    log('layers: tucked under the outer garments (verts, max mm)', {k: v for k, v in out.items() if v[0]})
    return out


def cull_covered(parts, cover=0.10, margin=0.015):
    """delete the faces of a ranked garment that outer garments cover with a margin all round (hidden under-layers)"""
    ranked = _ranked(parts, outfit_only=True)
    out = {}
    for r, n, o in ranked:
        upper = [o2 for r2, n2, o2 in ranked if r2 > r and n2 in OCCLUDERS]
        if not upper or o.get('no_cull'):   # r9: the aux skirt's short band under the jacket stays whole (its overlap)
            continue
        tree = _tree(upper)
        bm = bmesh.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world)
        bm.normal_update(); bm.verts.index_update()

        def hit(p, d):
            return tree.ray_cast(p + d * 0.0003, d, cover)[0] is not None

        covered, st = {}, [0, 0, 0]
        for v in bm.verts:
            nn = v.normal
            if nn.length < 0.5:
                covered[v.index] = False
                continue
            t1 = nn.orthogonal().normalized(); t2 = nn.cross(t1)
            ok = hit(v.co, nn)
            st[0] += ok
            for t in (t1, -t1, t2, -t2):
                if not ok:
                    break
                ok = hit(v.co + t * margin, nn) and hit(v.co, (nn + t * 0.8).normalized())
            covered[v.index] = ok
            st[1] += ok
        kill = [f for f in bm.faces if all(covered[v.index] for v in f.verts)]
        log(f'layers: {n} under {[o2.name for o2 in upper]}: {len(bm.verts)} verts, {st[0]} under an outer garment, {st[1]} with the margin, {len(kill)} faces hidden')
        bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.transform(o.matrix_world.inverted())
        bm.to_mesh(o.data); bm.free(); o.data.update()
        out[n] = len(kill)
    log('layers: hidden under-layer faces removed', out)
    return out


def _islands(bm):
    """connected face islands of a bmesh: [set of vert indices]"""
    seen, out = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, fs, vs = [f], set(), set()
        while stack:
            g = stack.pop()
            if g.index in fs:
                continue
            fs.add(g.index)
            for v in g.verts:
                vs.add(v.index)
                for h in v.link_faces:
                    if h.index not in fs:
                        stack.append(h)
        seen |= fs
        out.append(vs)
    return out


def reseat(child, parent, gap=0.0015, reach=0.03):
    """r8 (verify-r3, the aux jacket's lowest button sunk in a dark hole and broken into shards): small pieces sewn onto
    a garment (buttons, flaps) move as whole pieces back onto it after the garment was given its cloth thickness - each
    island is lifted along the garment's normal until its deepest vertex is `gap` above the surface (never pushed
    vertex by vertex, which tore the button's sides from its face). Returns the number of pieces moved."""
    if child is None or parent is None:
        return 0
    tree = _tree([parent])
    bm = bmesh.new(); bm.from_mesh(child.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    mw, mi = child.matrix_world, child.matrix_world.inverted()
    moved, worst = 0, 0.0
    for isl in _islands(bm):
        pts = [mw @ bm.verts[i].co for i in isl]
        c = sum(pts, Vector()) / len(pts)
        loc, nrm, fi, d = tree.find_nearest(c, reach)
        if loc is None:
            continue
        need = max(0.0, max(gap - (p - loc).dot(nrm) for p in pts))
        if need <= 1e-5:
            continue
        for i in isl:
            bm.verts[i].co = mi @ ((mw @ bm.verts[i].co) + nrm * need)
        moved += 1
        worst = max(worst, need)
    bm.to_mesh(child.data); bm.free(); child.data.update()
    log(f'layers: reseat {child.name} on {parent.name}: {moved} pieces lifted (max {worst * 1000:.1f} mm)')
    return moved
