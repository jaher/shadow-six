# bake.py - budget pass: hidden-face culling, decimation, atlas UVs, Cycles bake (albedo*AO, normal, roughness), LODs.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from common import *
import geo
from shell import decimate


def strip_helpers(human):
    """remove MakeHuman helper geometry (tights/skirt/hair helpers, joint cubes) for good"""
    gi = human.vertex_groups['body'].index
    bm = bmesh.new(); bm.from_mesh(human.data)
    dl = bm.verts.layers.deform.active
    kill = [v for v in bm.verts if v[dl].get(gi, 0.0) < 0.5]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(human.data); bm.free()
    for md in list(human.modifiers):
        if md.type == 'MASK':
            human.modifiers.remove(md)


def cull_hidden(obj, covers, dist=0.05, min_hits=1):
    """delete faces of obj whose outward normal ray hits one of `covers` within dist (hair/scalp under a helmet)."""
    if not covers:
        return 0
    tree = geo.bvh_of(covers)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bm.normal_update()
    kill = []
    for f in bm.faces:
        c = f.calc_center_median(); n = f.normal
        hits = 0
        for d in (n, (n + Vector((0, 0, 0.6))).normalized(), (n + Vector((0.4, 0, 0))).normalized(), (n - Vector((0.4, 0, 0))).normalized()):
            h = tree.ray_cast(c + d * 0.001, d, dist)[0]
            hits += h is not None
        if hits >= 4:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); bm.free()
    return len(kill)


def join(objs, name):
    objs = [o for o in objs if o and o.type == 'MESH']
    for o in objs:
        activate(o)
        for md in list(o.modifiers):
            if md.type not in ('ARMATURE',):
                bpy.ops.object.modifier_apply(modifier=md.name)
    activate(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j


def snap_tiny_islands(obj, size=1024, min_px2=3.0, min_w_px=0.75, uvname='atlas', mats=None, max_dist=None):
    """r24 (verify-r18 #1/#2/#8/#9: "a thin pale sliver between the hair edge and the scalp behind the ear", "a pale
    sliver along the nape hair outline"): smart_project cuts the shell's steep rim triangles - the hair's lower border
    dropping the last 0.6 mm onto the skin, slivers 5-9 mm long and a fraction of a mm wide - off as islands of their own,
    and after the density pass each is ~1 px2 of the 1024 atlas. pack_islands drops them in the gutters between other
    islands, the bake never covers a texel centre with them, and the margin fill paints them whatever lies beside them:
    the cap's beige weave, the neck's skin - a pale line round the hair's edge at portrait zoom, wherever the packing
    happened to put them (r22 had them too, on dark texels). Every island under `min_px2` px2 (or thinner than `min_w_px`
    px, 2 x area / perimeter) is moved onto the nearest face of a real island of its own material - all its corners to
    the texel at the nearest surface point, held half a texel inside that face - so it shows the colour of the surface
    it continues, and (zero UV area) bakes nothing. Returns the number of faces moved.
    `mats` {material-name substring: {px2, w_px}}: thresholds of their own for those materials (r24, the aux's hair: its
    2-4 px2 shell islands behind the ears baked as lighter or darker blocks with hard edges against the shell around
    them); `max_dist` (m): an island farther than that from a real island of its material keeps its own texels."""
    from mathutils.geometry import barycentric_transform
    me = obj.data
    bm = bmesh.new(); bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv.get(uvname) or bm.loops.layers.uv.active
    if uvl is None:
        bm.free()
        return 0
    eps = 0.25 / (size * 64.0)
    # UV islands: faces joined across an edge whose two loops carry the same UVs at both ends
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in bm.edges:
        ls = list(e.link_loops)
        for a in range(len(ls)):
            for b in range(a + 1, len(ls)):
                la, lb = ls[a], ls[b]
                if la.face.material_index != lb.face.material_index:
                    continue
                a0, a1 = la[uvl].uv, la.link_loop_next[uvl].uv
                if lb.vert == la.vert:
                    b0, b1 = lb[uvl].uv, lb.link_loop_next[uvl].uv
                else:
                    b0, b1 = lb.link_loop_next[uvl].uv, lb[uvl].uv
                if (a0 - b0).length < eps and (a1 - b1).length < eps:
                    ra, rb = find(la.face.index), find(lb.face.index)
                    if ra != rb:
                        parent[ra] = rb
    isl = {}
    for f in bm.faces:
        isl.setdefault(find(f.index), []).append(f)
    S2 = float(size) * float(size)
    tiny_faces, big = [], {}
    for r, fs in isl.items():
        area = 0.0
        for f in fs:
            us = [l[uvl].uv for l in f.loops]
            for k in range(1, len(us) - 1):
                area += abs((us[k] - us[0]).cross(us[k + 1] - us[0])) * 0.5
        area *= S2
        # the island's outline: edges used by one of its faces only (a seam or a mesh border)
        fset = set(fs)
        per = 0.0
        for f in fs:
            for l in f.loops:
                other = [x for x in l.edge.link_loops if x.face is not f and x.face in fset]
                if not other:
                    per += (l.link_loop_next[uvl].uv - l[uvl].uv).length * size
        wid = 2.0 * area / max(1e-9, per)
        p2_, w_ = min_px2, min_w_px
        if mats:
            mn = me.materials[fs[0].material_index].name if fs[0].material_index < len(me.materials) and me.materials[fs[0].material_index] else ''
            for sub_, th_ in mats.items():
                if sub_ in mn:
                    p2_, w_ = th_.get('px2', p2_), th_.get('w_px', w_)
                    break
        if area < p2_ or wid < w_:
            tiny_faces.extend(fs)
        else:
            for f in fs:
                big.setdefault(f.material_index, []).append(f)
    moved = 0
    if tiny_faces:
        trees = {}
        for mi, fs in big.items():
            vs, polys, owner = [], [], []
            for f in fs:
                base = len(vs)
                vs.extend(v.co.copy() for v in f.verts)
                polys.append(list(range(base, base + len(f.verts))))
                owner.append(f)
            trees[mi] = (BVHTree.FromPolygons(vs, polys, all_triangles=False), owner)
        for f in tiny_faces:
            tr = trees.get(f.material_index)
            if tr is None:
                continue
            c = f.calc_center_median()
            hit, nrm, idx, dist = tr[0].find_nearest(c)
            if hit is None or (max_dist is not None and dist > max_dist):
                continue
            g = tr[1][idx]
            gl = list(g.loops)
            uv_hit = None
            for k in range(1, len(gl) - 1):   # the triangle of the big face that holds the hit point
                p0, p1, p2 = gl[0].vert.co, gl[k].vert.co, gl[k + 1].vert.co
                q = barycentric_transform(hit, p0, p1, p2, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
                if min(q) >= -1e-4 or uv_hit is None:
                    w0, w1, w2 = max(0.0, q.x), max(0.0, q.y), max(0.0, q.z)
                    s = max(1e-9, w0 + w1 + w2)
                    uv_hit = (gl[0][uvl].uv * w0 + gl[k][uvl].uv * w1 + gl[k + 1][uvl].uv * w2) / s
                    if min(q) >= -1e-4:
                        break
            uc = sum((l[uvl].uv for l in gl), Vector((0.0, 0.0))) / len(gl)
            d = uc - uv_hit
            pull = min(1.0, (0.5 / size) / max(1e-9, d.length))   # half a texel in from the face's edge, toward its middle
            uv = uv_hit + d * pull
            for l in f.loops:
                l[uvl].uv = uv
            moved += 1
    bm.to_mesh(me)
    bm.free()
    log(f'atlas: {moved} faces of sub-texel UV islands moved onto their neighbours\' texels '
        f'(islands {len(isl)}, < {min_px2} px2 or < {min_w_px} px wide at {size}{f", {mats}" if mats else ""}'
        f'{f", within {max_dist * 1000:.1f} mm" if max_dist is not None else ""})')
    return moved


def atlas_uv(obj, head_boost=2.2, margin=0.003, eye_boost=1.0, hair_boost=1.0, waves_boost=1.0, snap_tiny=None):
    """'atlas' UV: skin faces keep the MakeHuman layout (islands), everything else smart-projected; texel density
    equalised then the face/hands boosted; islands packed.
    eye_boost > 1 (LIGHTS OUT guests, verify-r2 "blank grey stare"): the eyeballs (materials flagged no_ao) also keep
    their MakeHuman layout, one island per eye with the iris and pupil in the middle, scaled up by eye_boost after the
    density pass. Smart-projected, an eyeball fell apart into a dozen slivers of a few texels each and the iris and
    pupil were averaged away in the bake."""
    me = obj.data
    if 'UVMap' not in me.uv_layers:
        me.uv_layers.new(name='UVMap')
    src = me.uv_layers['UVMap']
    at = me.uv_layers.get('atlas') or me.uv_layers.new(name='atlas')
    me.uv_layers.active = at
    at.active_render = False
    src.active_render = True
    for i, l in enumerate(src.data):
        at.data[i].uv = l.uv
    kinds = [(m.get('kind', '') if m else '') for m in me.materials]
    eyes = {i for i, m in enumerate(me.materials) if m and m.get('no_ao')} if eye_boost > 1.0 else set()
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(me)
    # r18: faces flagged `keepuv` (a builder's own seamless layout: the kerchief dome) keep their UVs too
    kl = bm.faces.layers.int.get('keepuv')
    nkeep = 0
    for f in bm.faces:
        f.select = kinds[f.material_index] != 'skin' and f.material_index not in eyes and not (kl is not None and f[kl])
        nkeep += 1 if (kl is not None and f[kl]) else 0
    bmesh.update_edit_mesh(me)
    if nkeep:
        log(f'atlas: {nkeep} faces keep their own UV layout (keepuv)')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    # boost skin of the head (faces) and hands: scale their UVs about each island's centre
    bm = bmesh.from_edit_mesh(me)
    uvl = bm.loops.layers.uv['atlas']
    for f in bm.faces:
        f.select = kinds[f.material_index] == 'skin' and f.calc_center_median().z > obj.get('neck_z', 1.4)
    bmesh.update_edit_mesh(me)
    bpy.ops.uv.select_all(action='DESELECT')
    bpy.ops.uv.select_linked() if False else None
    sel = [f for f in bm.faces if f.select]
    if sel:
        us = [l[uvl].uv for f in sel for l in f.loops]
        cx = sum(u.x for u in us) / len(us); cy = sum(u.y for u in us) / len(us)
        for f in sel:
            for l in f.loops:
                l[uvl].uv = Vector((cx, cy)) + (l[uvl].uv - Vector((cx, cy))) * head_boost
    if hair_boost > 1.0:
        # r12 (verify-r7 #3/#6: "no tweed texture", "smooth helmet hair"): hair and headgear get `hair_boost` x the body's
        # texel density (their islands scaled about a common centre; pack_islands places them again below), so the
        # strand clumps, curls and the cap's weave survive the bake
        hsel = [f for f in bm.faces if kinds[f.material_index] == 'hair' or (me.materials[f.material_index] and
                                                                               me.materials[f.material_index].name.startswith('hg_'))]
        if hsel:
            us = [l[uvl].uv for f in hsel for l in f.loops]
            cx = sum(u.x for u in us) / len(us); cy = sum(u.y for u in us) / len(us)
            for f in hsel:
                for l in f.loops:
                    l[uvl].uv = Vector((cx, cy)) + (l[uvl].uv - Vector((cx, cy))) * hair_boost
            log(f'atlas: hair and headgear x{hair_boost} texels ({len(hsel)} faces)')
    if waves_boost > 1.0:
        # r19 (verify-r13 #3: the civilian's set front "a smooth flat brown band" at face zoom): the front sheet and the
        # temple roll (hair_waves) carry the set waves' crest light and the strands along them - at x1.5 the sheet had
        # ~1 texel per mm and its waves baked to a blur; it gets `waves_boost` x on top
        wsel = [f for f in bm.faces if me.materials[f.material_index] and me.materials[f.material_index].name.startswith('hair_waves')]
        if wsel:
            us = [l[uvl].uv for f in wsel for l in f.loops]
            cx = sum(u.x for u in us) / len(us); cy = sum(u.y for u in us) / len(us)
            for f in wsel:
                for l in f.loops:
                    l[uvl].uv = Vector((cx, cy)) + (l[uvl].uv - Vector((cx, cy))) * waves_boost
            log(f'atlas: front waves x{waves_boost} more texels ({len(wsel)} faces)')
    if eyes:   # each eyeball (a connected island) scaled about its own UV centre
        seen = set()
        for f0 in bm.faces:
            if f0.material_index not in eyes or f0 in seen:
                continue
            isl, stack = [], [f0]
            seen.add(f0)
            while stack:
                f = stack.pop(); isl.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g not in seen and g.material_index in eyes:
                            seen.add(g); stack.append(g)
            us = [l[uvl].uv.copy() for f in isl for l in f.loops]
            c = sum(us, Vector((0, 0))) / len(us)
            for f in isl:
                for l in f.loops:
                    l[uvl].uv = c + (l[uvl].uv - c) * eye_boost
        log(f'atlas: eyeballs kept their own UV layout, x{eye_boost} texels')
    bmesh.update_edit_mesh(me)
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
    if snap_tiny:   # r24: sub-texel islands (rim slivers) take their neighbours' texels (snap_tiny_islands)
        snap_tiny_islands(obj, size=snap_tiny.get('size', 1024), min_px2=snap_tiny.get('px2', 3.0),
                          min_w_px=snap_tiny.get('w_px', 0.75), mats=snap_tiny.get('mats'),
                          max_dist=snap_tiny.get('max_dist'))


def _img(name, size, color=(0, 0, 0, 1), noncolor=False):
    im = bpy.data.images.get(name) or bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    im.generated_color = color
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    return im


def _target(obj, im):
    for m in obj.data.materials:
        nt = m.node_tree
        n = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake'; n.image = im
        for x in nt.nodes:
            x.select = False
        n.select = True; nt.nodes.active = n


def tag_parts(objs, attr='_part'):
    """r9 (diagnostics): every face of each object gets an int face attribute = its index + 1 in `objs`, so the part it
    came from survives the join. Returns the legend {index: object name}."""
    legend = {}
    for i, o in enumerate(objs):
        if o is None or o.type != 'MESH':
            continue
        me = o.data
        at = me.attributes.get(attr) or me.attributes.new(attr, 'INT', 'FACE')
        at.data.foreach_set('value', [i + 1] * len(me.polygons))
        nm = o.name.split('.')[0]
        legend[i + 1] = nm if nm not in legend.values() else o.name   # (the eyes share the body's base name)
    return legend


def part_map(obj, legend, out_dir, tag, size=2048, uvname='atlas', attr='_part', grow=6):
    """r9 (diagnostics, never shipped): <tag>_parts.png, the atlas UV space painted with one flat colour per source part
    (from tag_parts), dilated over the island margins, and <tag>_parts.json (index -> name, colour). The z-fight tool
    renders the character with it as an unlit nearest-filtered map to name the part on every pixel, on the visible
    surface and on the one behind it. The attribute is removed afterwards (it never reaches the GLB)."""
    import colorsys, json
    me = obj.data
    at = me.attributes.get(attr)
    uv = me.uv_layers.get(uvname) or me.uv_layers.active
    if at is None or uv is None:
        return None
    vals = [0] * len(me.polygons)
    at.data.foreach_get('value', vals)
    idx = np.zeros((size, size), np.uint8)
    for p in me.polygons:
        pid = vals[p.index]
        if not pid:
            continue
        P = [np.array(uv.data[li].uv[:]) * size for li in p.loop_indices]
        for k in range(1, len(P) - 1):
            a, b, c = P[0], P[k], P[k + 1]
            x0, x1 = int(max(0, min(a[0], b[0], c[0]) - 1)), int(min(size - 1, max(a[0], b[0], c[0]) + 1))
            y0, y1 = int(max(0, min(a[1], b[1], c[1]) - 1)), int(min(size - 1, max(a[1], b[1], c[1]) + 1))
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-12:
                continue
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            inside = (l1 >= -0.01) & (l2 >= -0.01) & (1 - l1 - l2 >= -0.01)
            sub = idx[y0:y1 + 1, x0:x1 + 1]
            sub[inside] = pid
    for _ in range(grow):                      # into the empty margin round each island (nearest sampling at its edge)
        empty = idx == 0
        g = idx.copy()
        for sl_d, sl_s in (((slice(1, None), slice(None)), (slice(None, -1), slice(None))), ((slice(None, -1), slice(None)), (slice(1, None), slice(None))),
                           ((slice(None), slice(1, None)), (slice(None), slice(None, -1))), ((slice(None), slice(None, -1)), (slice(None), slice(1, None)))):
            src = idx[sl_s]
            dst = g[sl_d]
            m = empty[sl_d] & (dst == 0) & (src > 0)
            dst[m] = src[m]
        idx = g
    n = max(legend) if legend else 1
    pal = {}
    for k in range(1, n + 1):                  # well-separated hues, two value bands so neighbours differ
        h = (k * 0.618034) % 1.0
        r_, g_, b_ = colorsys.hsv_to_rgb(h, 0.85 if k % 2 else 0.55, 1.0 if k % 3 else 0.7)
        pal[k] = (int(r_ * 255), int(g_ * 255), int(b_ * 255))
    rgb = np.zeros((size, size, 4), np.float32)
    for k, c in pal.items():
        m = idx == k
        rgb[m, 0], rgb[m, 1], rgb[m, 2] = c[0] / 255, c[1] / 255, c[2] / 255
    rgb[..., 3] = 1.0
    im = bpy.data.images.new(tag + '_parts', size, size, alpha=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels[:] = rgb.ravel()
    path = os.path.join(out_dir, tag + '_parts.png')
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)
    json.dump({'size': size, 'parts': {str(k): {'name': legend.get(k, '?'), 'rgb': pal[k]} for k in pal}}, open(os.path.join(out_dir, tag + '_parts.json'), 'w'), indent=1)
    me.attributes.remove(me.attributes[attr])
    log(f'part map: {path} ({len(legend)} parts)')
    return path


def _no_ao_mask(obj, size, uvname='atlas', grow=4, key='no_ao', value=None):
    """boolean (size, size) mask of the atlas texels covered by faces whose material has the 'no_ao' flag (rows = v from
    the bottom, as Blender stores image pixels), grown by a few texels over the bake margin; None when nothing is flagged.
    key/value (r21): the texels of the materials whose `key` property equals `value` instead (the hair's 'ao_floor')."""
    me = obj.data
    if value is None:
        flagged = {i for i, m in enumerate(me.materials) if m and m.get(key)}
    else:
        flagged = {i for i, m in enumerate(me.materials) if m and m.get(key) is not None and abs(float(m.get(key)) - value) < 1e-6}
    if not flagged:
        return None
    uv = me.uv_layers.get(uvname) or me.uv_layers.active
    mask = np.zeros((size, size), bool)
    for p in me.polygons:
        if p.material_index not in flagged:
            continue
        P = [np.array(uv.data[li].uv[:]) * size for li in p.loop_indices]
        for k in range(1, len(P) - 1):
            a, b, c = P[0], P[k], P[k + 1]
            x0, x1 = int(max(0, min(a[0], b[0], c[0]) - 1)), int(min(size - 1, max(a[0], b[0], c[0]) + 1))
            y0, y1 = int(max(0, min(a[1], b[1], c[1]) - 1)), int(min(size - 1, max(a[1], b[1], c[1]) + 1))
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-9:
                continue
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            inside = (l1 >= -0.02) & (l2 >= -0.02) & (1 - l1 - l2 >= -0.02)
            mask[y0:y1 + 1, x0:x1 + 1] |= inside
    for _ in range(grow):
        m2 = mask.copy()
        m2[1:, :] |= mask[:-1, :]; m2[:-1, :] |= mask[1:, :]; m2[:, 1:] |= mask[:, :-1]; m2[:, :-1] |= mask[:, 1:]
        mask = m2
    return mask


_JPEG_444 = r'''
import sys
from PIL import Image
src, dst, q = sys.argv[1], sys.argv[2], int(sys.argv[3])
Image.open(src).convert('RGB').save(dst, 'JPEG', quality=q, subsampling=0, optimize=True)
'''


def _save_jpeg_444(im, path, quality):
    """r23 (verify-r17 #4: "a pale strip with a faint rainbow tint" on the aux skirt under the peplum hem): Blender writes
    its JPEGs with 4:2:0 chroma - the colour of every 2x2 texels averaged and coded in 16x16 blocks, so a small grey cloth
    island beside pink skin or brown stocking texels took blotches of their tint, and the normal map's X/Y (red/green)
    went soft the same way. The image goes out as a PNG and the system Python (PIL) writes it as a 4:4:4 JPEG; the
    image is then read back from that file, so the glTF export embeds the very same bytes. False when that failed."""
    import subprocess, shutil
    py = shutil.which('python3')
    if not py:
        return False
    png = path[:-4] + '.tmp444.png'
    im.filepath_raw = png; im.file_format = 'PNG'; im.save()
    r = subprocess.run([py, '-I', '-c', _JPEG_444, png, path, str(int(quality))], capture_output=True, text=True)
    try:
        os.remove(png)
    except OSError:
        pass
    if r.returncode != 0 or not os.path.exists(path):
        log('bake: 4:4:4 JPEG failed, Blender JPEG instead', (r.stderr or '').strip()[-200:])
        return False
    im.filepath_raw = path; im.file_format = 'JPEG'; im.source = 'FILE'
    im.reload()
    return True


def bake_atlas(obj, out_dir, tag, size=2048, out_size=1024, samples_ao=24, margin=6, jpeg=None):
    """jpeg (spec atlas.jpeg, r23): {'quality': q, 'chroma444': True} - the atlas JPEGs written 4:4:4 at quality q
    (_save_jpeg_444); None keeps Blender's own JPEG at 88. samples_ao (spec atlas.ao_samples): the AO pass's samples."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    # SHADOW_BAKE_DEVICE=CPU forces CPU baking (a GPU shared with other jobs can fail a bake silently: black passes)
    if os.environ.get('SHADOW_BAKE_DEVICE', 'GPU').upper() == 'CPU':
        sc.cycles.device = 'CPU'
    else:
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            prefs.compute_device_type = 'CUDA'; prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == 'CUDA'
            sc.cycles.device = 'GPU'
        except Exception as e:
            log('cycles GPU unavailable', e)
    # r17 (verify-r11 #4/#5: "jagged light shard patches" on the aux jacket, a sawtooth at the front of the armpit, a dark
    # line with a triangle shard down Tonino's jersey - every one of them along a UV seam): 6 px of margin at the 2048
    # bake is 1.5 px in the 512 atlas the game loads first, so the JPEG blocks and the texture filter at an island's edge
    # took in the black between the islands. `margin` (spec atlas.bake_margin) fills the gaps between islands from the
    # faces across each seam (ADJACENT_FACES): the colour runs on over the seam and no black is left near an island
    sc.render.bake.margin = margin
    try:
        sc.render.bake.margin_type = 'ADJACENT_FACES'
    except Exception:
        pass
    sc.render.bake.use_clear = True
    activate(obj)
    res = {}
    for pass_, kw, cs in (('DIFFUSE', dict(pass_filter={'COLOR'}), False), ('NORMAL', {}, True), ('ROUGHNESS', {}, True), ('AO', {}, True)):
        im = _img(f'{tag}_{pass_}', size, noncolor=cs)
        _target(obj, im)
        sc.cycles.samples = samples_ao if pass_ == 'AO' else 1
        try:   # tangent-space normals continue their own island's frame; colours take the surface across the seam
            sc.render.bake.margin_type = 'EXTEND' if pass_ == 'NORMAL' else 'ADJACENT_FACES'
        except Exception:
            pass
        bpy.ops.object.bake(type=pass_, use_clear=True, margin=margin, **kw)
        res[pass_] = np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
        if res[pass_][..., :3].max() <= 0.0 and sc.cycles.device == 'GPU':   # a silent GPU failure: redo on the CPU
            log('bake', pass_, 'came back black on the GPU: retrying on the CPU')
            sc.cycles.device = 'CPU'
            bpy.ops.object.bake(type=pass_, use_clear=True, margin=margin, **kw)
            res[pass_] = np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
        log('baked', pass_)
    alb = res['DIFFUSE'][..., :3]
    ao_raw = res['AO'][..., :1]
    ao = 0.55 + 0.45 * ao_raw                    # soft AO baked into albedo (folds, under belts)
    # r21 (guests, verify-r15 #4: hair under a kerchief or a cap read as "a dark slab"): a material may raise the floor
    # ('ao_floor', guest_skin._hair_mat) - its texels take floor + (1 - floor) * AO instead of 0.55 + 0.45 * AO
    for fl_ in sorted({float(m_['ao_floor']) for m_ in obj.data.materials if m_ and m_.get('ao_floor') is not None}):
        msk = _no_ao_mask(obj, size, key='ao_floor', value=fl_)
        if msk is not None:
            ao[msk] = fl_ + (1.0 - fl_) * ao_raw[msk]
            log('bake: AO floor', fl_, 'on', int(msk.sum()), 'atlas pixels')
    keep = _no_ao_mask(obj, size)                # materials flagged no_ao (guests' eyeballs): no socket darkening
    if keep is not None:
        ao[keep] = 1.0
        log('bake: no AO on', int(keep.sum()), 'atlas pixels (no_ao materials)')
    alb = alb * ao
    rough = res['ROUGHNESS'][..., :1]
    orm = np.concatenate([ao, rough, np.zeros_like(rough)], axis=2)

    def save(arr, name, noncolor, fmt='JPEG', osz=None):
        a = np.concatenate([np.clip(arr, 0, 1), np.ones(arr.shape[:2] + (1,), np.float32)], axis=2)
        im = bpy.data.images.new(name, size, size, alpha=False)
        if noncolor:
            im.colorspace_settings.name = 'Non-Color'
        im.pixels[:] = a.ravel()
        im.scale(osz or out_size, osz or out_size)
        path = os.path.join(out_dir, name + ('.jpg' if fmt == 'JPEG' else '.png'))
        if fmt == 'JPEG' and jpeg and jpeg.get('chroma444') and _save_jpeg_444(im, path, jpeg.get('quality', 90)):
            return im
        im.filepath_raw = path; im.file_format = fmt
        sc.render.image_settings.quality = (jpeg or {}).get('quality', 88)
        im.save()
        return im
    A = save(alb, f'{tag}_albedo', False)
    N = save(res['NORMAL'][..., :3], f'{tag}_normal', True)
    O = save(orm, f'{tag}_orm', True, osz=max(256, out_size // 2))
    return A, N, O


def atlas_material(name, A, N, O, uv='atlas'):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    def tex(im, loc):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im; n.location = loc
        u = nt.nodes.new('ShaderNodeUVMap'); u.uv_map = uv; u.location = (loc[0] - 200, loc[1])
        nt.links.new(u.outputs['UV'], n.inputs['Vector'])
        return n
    a = tex(A, (-600, 300)); nt.links.new(a.outputs['Color'], p.inputs['Base Color'])
    o = tex(O, (-600, 0))
    sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(o.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], p.inputs['Roughness']); nt.links.new(sp.outputs['Blue'], p.inputs['Metallic'])
    n = tex(N, (-600, -300))
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = uv
    nt.links.new(n.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    return m


def material_class_mask(obj, solid=False, rim_back=False):
    """per-vertex '_mask' (x = skin, y = cloth) for the runtime close-zoom shading (wrap/SSS on skin, sheen on cloth)"""
    me = obj.data
    kinds = [(m.get('kind', '') if m else '') for m in me.materials]
    sk = [0.0] * len(me.vertices); cl = [0.0] * len(me.vertices)
    for p in me.polygons:
        k = kinds[p.material_index]
        for vi in p.vertices:
            if k == 'skin':
                sk[vi] = 1.0
            elif k == 'cloth':
                cl[vi] = 1.0
    # r13 (verify-r8): z = specular occlusion in the cloth's creases (guest_outfits.crease_shade 'crease_w'), 0 elsewhere
    cw = me.attributes.get('crease_w')
    oc = [cw.data[i].value for i in range(len(me.vertices))] if cw is not None and cw.domain == 'POINT' else [0.0] * len(me.vertices)
    if solid:
        # r13b (the r13 z-fight sweep: 9 dense A/B pixels on Tonino's neck rag and Lark's belt and its tongue): a closed
        # band's lens section ends in a knife edge where its crown and its underside meet, so seen edge-on the two faces
        # tie in depth and the double-sided material drew the darker back face (s6Back) on some of the rim's pixels and
        # the lit front on others. Every closed island that is not skin (kit bands, buckles, packs, the eyes) is marked
        # x = -1: the LIGHTS OUT shader drops its back faces (charkit.patchShading), which only ever show at such ties
        b = bmesh.new(); b.from_mesh(me); b.verts.ensure_lookup_table()
        seen, n_solid, n_skip = set(), 0, 0
        for v0 in b.verts:
            if v0.index in seen:
                continue
            isl, stack = [], [v0]
            seen.add(v0.index)
            while stack:
                v = stack.pop(); isl.append(v)
                for e in v.link_edges:
                    w = e.other_vert(v)
                    if w.index not in seen:
                        seen.add(w.index); stack.append(w)
            closed = all(len(e.link_faces) == 2 for v in isl for e in v.link_edges)
            if closed and len(isl) > 3 and not any(sk[v.index] > 0.5 for v in isl):
                # only an island wound outward throughout: a face turned inside-out would be a back face seen from
                # outside, and dropping it would open a hole (each edge's two loops must run opposite ways, and the
                # signed volume must be positive)
                edges = set(e for v in isl for e in v.link_edges)
                flipped = sum(1 for e in edges if e.link_loops[0].vert == e.link_loops[1].vert)
                vol = 0.0
                for f in set(f for v in isl for f in v.link_faces):
                    co = [l.vert.co for l in f.loops]
                    for i in range(1, len(co) - 1):
                        vol += co[0].dot(co[i].cross(co[i + 1]))
                if flipped or vol <= 0.0:
                    n_skip += 1
                    continue
                for v in isl:
                    sk[v.index] = -1.0
                n_solid += 1
        b.free()
        log(f'mask: {n_solid} closed islands marked solid (back faces dropped at run time), {n_skip} left double-sided '
            f'(inconsistent winding or inside out)')
    if rim_back:
        # r14 (the r14 z-fight sweep: 2 dense A/B pixels on Tonino's jumper at the side of the neck, throw_stone 0.25): a
        # garment's rim strip (shell.make_shell folds the open border back onto the skin) is cloth thickness; its back face
        # looks into the closed space under the garment and only ever shows where a pose folds the garment's surface onto
        # the strip, tying the two in depth. The strip's far row (attribute 'rim_end', still on the open border after the
        # decimation, on cloth wound like its neighbours) is flagged like a solid island (x = -1 -> rebind w = 1); the shader
        # drops a back-facing fragment wherever the interpolated flag is above 0.02, i.e. over the strip and not over the
        # surface row it folds from (whose vertices are not flagged)
        ra = me.attributes.get('rim_end')
        if ra is not None and ra.domain == 'POINT':
            b = bmesh.new(); b.from_mesh(me); b.verts.ensure_lookup_table()
            n_rim, n_bad = 0, 0
            for v in b.verts:
                if ra.data[v.index].value < 0.5 or cl[v.index] < 0.5 or sk[v.index] != 0.0:
                    continue
                be = [e for e in v.link_edges if e.is_boundary]
                if not be:
                    continue
                # the strip faces at this vertex must be wound like the faces they fold from (each interior edge's two
                # loops run opposite ways); a flipped strip would show its back face from outside - leave it double-sided
                if any(len(e.link_loops) == 2 and e.link_loops[0].vert == e.link_loops[1].vert for f in v.link_faces for e in f.edges):
                    n_bad += 1
                    continue
                sk[v.index] = -1.0
                n_rim += 1
            b.free()
            log(f'mask: {n_rim} rim-strip verts flagged single-sided ({n_bad} left double-sided: inconsistent winding)')
    at = me.attributes.get('_mask') or me.attributes.new('_mask', 'FLOAT_VECTOR', 'POINT')
    for i in range(len(me.vertices)):
        at.data[i].vector = (sk[i], cl[i], max(0.0, min(1.0, oc[i])))


def finalize_atlas_mesh(obj, mat, solid=False, rim_back=False):
    material_class_mask(obj, solid, rim_back)
    me = obj.data
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons:
        p.material_index = 0
    for n in [uv.name for uv in me.uv_layers if uv.name != 'atlas']:
        me.uv_layers.remove(me.uv_layers[n])
    me.uv_layers['atlas'].name = 'UVMap'
    for n in [ca.name for ca in me.color_attributes]:
        me.color_attributes.remove(me.color_attributes[n])


def make_lod(obj, name, tris, protect_head=True):
    me = obj.data.copy()
    o = new_obj(name, me)
    o.parent = obj.parent
    for md in obj.modifiers:
        if md.type == 'ARMATURE':
            am = o.modifiers.new('Armature', 'ARMATURE'); am.object = md.object
    for g in obj.vertex_groups:
        o.vertex_groups.new(name=g.name)
    decimate(o, tris)
    return o
