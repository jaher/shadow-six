"""
Blender 3.4 geometry generator for Shadow Six — Paris WWII Mission ("Paris Burning").
Round 2 Visual Polish:
  - Eiffel Tower: 54 m tall, 22.6 m base (exact 125:300 Gustave Eiffel ratio) so full tower from stone
    pedestals to 1940s cupola & spire frames cleanly in the 3/4 overview while towering 3.5x over Paris.
  - Notre-Dame de Paris: dedicated planar 0..1 UVs on all three Rose Windows (West + North/South Transepts),
    crisp twin flat-topped belfry towers, 3 stepped pointed portals, Gallery of Kings, Grand Gallery,
    double-tier flying buttresses, apse chevet, and Viollet-le-Duc's 39 m central Flèche spire.
  - The Conciergerie: circular gilded stone clock bezel with 0..1 UV-mapped Tour de l'Horloge astronomical
    clock dial, corbelled machicolations on Tour de César & Tour d'Argent, Tour Bonbec, dormers & lancets.
  - Arc de Triomphe: 20 x 9.6 x 21.5 m classical triumphal arch with deep reliefs, vault & attic shields.
  - Haussmann Blocks / Café / Kommandantur: cream limestone, French casement window cross-mullions,
    louvered shutters, 2nd & 5th floor wrought-iron balconies, zinc mansards with dormers & terracotta chimneys.
  - Paris Stone Arch Bridges: 100% flat cobbled carriageway deck at y=+0.05 with graceful stone arches
    strictly BELOW deck level (y = -1.8 .. -0.32), triangular cutwaters & Pont-Neuf semicircular refuges.
  - Signature 1940s Paris Street Props: Bouquiniste green bookstalls, Guimard Métro entrance (0..1 UV
    "METROPOLITAIN" enamel plaque), Wallace Fountain.
"""

import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

OUT_DIR = os.environ.get("PARIS_OUT_DIR", "/workspace/assets/models/buildings/paris")
# Art pass 1 (m15): visual refinements of a structure GLB the game MEASURES for gameplay (nav, overhead, sight) are built
# into a separate overlay, never into the GLB itself: `B.mat_suffix = PASS1_NEW` routes geometry to <file>.pass1.glb
# (PARIS_PASS1_OVERLAY=1 exports only that), drawn over the authored GLB whose replaced triangles are hidden at load
# (src/art/m15-paris.js PASS1_DROP) while gameplay keeps measuring the authored geometry. PASS1_OLD marks the authored
# geometry an overlay replaces: '' (merged into the GLB as authored); PARIS_PASS1_OLD_SUFFIX=__old splits it out to
# compute PASS1_DROP (tools/blender/paris/pass1_drop.py).
PASS1_NEW = "__pass1"
PASS1_OLD = os.environ.get("PARIS_PASS1_OLD_SUFFIX", "")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_mat(name, color=(0.7, 0.7, 0.7, 1.0), rough=0.8, metal=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
    return m


MAT_DEFS = {
    "eiffel_iron":     ((0.55, 0.44, 0.34, 1.0), 0.56, 0.30),
    "eiffel_dark":     ((0.40, 0.31, 0.24, 1.0), 0.60, 0.35),
    "eiffel_deck":     ((0.56, 0.49, 0.41, 1.0), 0.72, 0.25),
    "stone_limestone": ((0.78, 0.74, 0.66, 1.0), 0.85, 0.0),
    "stone_aged":      ((0.60, 0.56, 0.49, 1.0), 0.90, 0.0),
    "nd_stone_soot":   ((0.46, 0.42, 0.37, 1.0), 0.94, 0.0),
    "nd_stone_mid":    ((0.72, 0.67, 0.57, 1.0), 0.88, 0.0),
    "nd_stone_pale":   ((0.92, 0.89, 0.80, 1.0), 0.82, 0.0),
    "stone_dark":      ((0.44, 0.41, 0.37, 1.0), 0.92, 0.0),
    "bridge_soffit":   ((0.68, 0.64, 0.56, 1.0), 0.88, 0.0),
    "bridge_soffit_rib": ((0.88, 0.84, 0.76, 1.0), 0.86, 0.0),
    "bridge_pier":     ((0.72, 0.68, 0.60, 1.0), 0.86, 0.0),
    "conciergerie_plaque": ((0.78, 0.74, 0.66, 1.0), 0.82, 0.0),
    "fleche_lead":     ((0.55, 0.61, 0.66, 1.0), 0.52, 0.34),
    "barge_tarp":      ((0.46, 0.44, 0.36, 1.0), 0.90, 0.0),
    "glass_lancet_b":  ((0.18, 0.32, 0.52, 1.0), 0.18, 0.15),
    "glass_lancet_c":  ((0.48, 0.14, 0.22, 1.0), 0.18, 0.15),
    "stone_trim":      ((0.86, 0.82, 0.74, 1.0), 0.80, 0.0),
    "stone_cobble":    ((0.48, 0.47, 0.45, 1.0), 0.88, 0.0),
    "paris_sidewalk_pave": ((0.64, 0.62, 0.58, 1.0), 0.86, 0.02),
    "stone_curb":      ((0.72, 0.70, 0.65, 1.0), 0.84, 0.02),
    "roof_slate":      ((0.22, 0.25, 0.31, 1.0), 0.74, 0.08),
    "roof_zinc":       ((0.39, 0.44, 0.50, 1.0), 0.54, 0.35),
    "roof_zinc_mid":   ((0.46, 0.53, 0.60, 1.0), 0.56, 0.28),
    "roof_zinc_pale":  ((0.68, 0.73, 0.78, 1.0), 0.50, 0.30),
    "roof_zinc_patina":((0.36, 0.48, 0.44, 1.0), 0.58, 0.26),
    "roof_lead":       ((0.30, 0.34, 0.38, 1.0), 0.60, 0.30),
    "roof_lead_trim":  ((0.22, 0.25, 0.29, 1.0), 0.55, 0.36),
    "paris_brick":     ((0.64, 0.36, 0.28, 1.0), 0.89, 0.0),
    "stone_pale":      ((0.88, 0.84, 0.76, 1.0), 0.83, 0.0),
    "glass_warm":      ((0.46, 0.46, 0.42, 1.0), 0.20, 0.16),
    "glass_dormer":    ((0.32, 0.42, 0.50, 1.0), 0.14, 0.28),
    "glass_rose":      ((0.28, 0.22, 0.45, 1.0), 0.22, 0.10),
    "glass_lancet":    ((0.20, 0.28, 0.34, 1.0), 0.22, 0.12),
    "glass_dark":      ((0.14, 0.20, 0.26, 1.0), 0.16, 0.22),
    "glass_warm":      ((0.46, 0.46, 0.42, 1.0), 0.20, 0.16),
    "glass_dormer":    ((0.32, 0.42, 0.50, 1.0), 0.14, 0.28),
    "arc_terrace":     ((0.76, 0.72, 0.64, 1.0), 0.85, 0.0),
    "wood_oak":        ((0.30, 0.21, 0.13, 1.0), 0.82, 0.0),
    "cart_wood":       ((0.58, 0.44, 0.29, 1.0), 0.78, 0.0),
    "wood_shutter":    ((0.34, 0.40, 0.35, 1.0), 0.78, 0.0),
    "iron_wrought":    ((0.18, 0.19, 0.19, 1.0), 0.50, 0.65),
    "paris_green":     ((0.13, 0.28, 0.20, 1.0), 0.54, 0.30),
    "terracotta":      ((0.66, 0.38, 0.25, 1.0), 0.85, 0.0),
    "gold_gilt":       ((0.86, 0.70, 0.24, 1.0), 0.28, 0.85),
    "clock_blue":      ((0.12, 0.20, 0.38, 1.0), 0.35, 0.15),
    "cafe_awning":     ((0.50, 0.14, 0.13, 1.0), 0.85, 0.0),
    "metro_sign":      ((0.90, 0.86, 0.74, 1.0), 0.50, 0.0),
    "book_pages":      ((0.76, 0.68, 0.50, 1.0), 0.88, 0.0),
}


class MeshBuilder:
    def __init__(self):
        self.bms = {}
        self.explicit_uv_faces = set()  # (mat, face) with custom 0..1 UVs
        self.mat_suffix = ''            # art pass 1: PASS1_NEW / PASS1_OLD routing (see PASS1_NEW)

    def _bm(self, mat):
        mat = mat + self.mat_suffix
        bm = self.bms.get(mat)
        if bm is None:
            bm = bmesh.new()
            bm.loops.layers.uv.verify()
            self.bms[mat] = bm
        return bm

    @staticmethod
    def p(x, y, z):
        return Vector((x, -z, y))

    def box(self, mat, cx, cy, cz, sx, sy, sz, rot_y=0.0, rot_x=0.0, rot_z=0.0):
        bm = self._bm(mat)
        m = (Matrix.Translation(self.p(cx, cy, cz))
             @ Matrix.Rotation(rot_y, 4, 'Z')
             @ Matrix.Rotation(rot_x, 4, 'X')
             @ Matrix.Rotation(rot_z, 4, 'Y')
             @ Matrix.Diagonal((sx, sz, sy, 1.0)))
        bmesh.ops.create_cube(bm, size=1.0, matrix=m)

    def box_minmax(self, mat, x0, x1, y0, y1, z0, z1):
        if x0 > x1:
            x0, x1 = x1, x0
        if z0 > z1:
            z0, z1 = z1, z0
        if x1 <= x0 + 1e-4 or y1 <= y0 + 1e-4 or z1 <= z0 + 1e-4:
            return
        self.box(mat, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, x1 - x0, y1 - y0, z1 - z0)

    def uv_quad(self, mat, p0, p1, p2, p3, out_normal=None):
        """A single textured quad with exact 0..1 UVs (for clock dials, Métro signs, awnings, shop signboards)."""
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        vs = [bm.verts.new(self.p(*pt)) for pt in (p0, p1, p2, p3)]
        try:
            f = bm.faces.new(vs)
            uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
            if out_normal is not None:
                f.normal_update()
                if f.normal.dot(self.p(*out_normal)) < 0.0:
                    f.normal_flip()
            self.explicit_uv_faces.add((mat, f))
        except ValueError:
            pass

    def uv_disc(self, mat, cx, cy, cz, radius, axis='z', normal_dir=1, seg=24):
        """A flat circular disc with exact 0..1 radial UVs mapped cleanly to a circular texture (rose window / clock)."""
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        center_v = bm.verts.new(self.p(cx, cy, cz))
        ring_vs = []
        ring_uvs = []
        for k in range(seg):
            a = 2.0 * math.pi * k / seg
            ca, sa = math.cos(a), math.sin(a)
            if axis == 'z':
                pt = (cx + ca * radius, cy + sa * radius, cz)
            else:
                pt = (cx, cy + sa * radius, cz + ca * radius)
            ring_vs.append(bm.verts.new(self.p(*pt)))
            ring_uvs.append((0.5 + 0.5 * ca, 0.5 + 0.5 * sa))
        target_n = self.p(0.0, 0.0, float(normal_dir)) if axis == 'z' else self.p(float(normal_dir), 0.0, 0.0)
        for k in range(seg):
            kn = (k + 1) % seg
            verts = [center_v, ring_vs[k], ring_vs[kn]]
            uvs = [(0.5, 0.5), ring_uvs[k], ring_uvs[kn]]
            try:
                f = bm.faces.new(verts)
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
                f.normal_update()
                if f.normal.dot(target_n) < 0.0:
                    f.normal_flip()
                self.explicit_uv_faces.add((mat, f))
            except ValueError:
                pass

    def strut(self, mat, a, b, w, h=None):
        if h is None:
            h = w
        va = self.p(*a)
        vb = self.p(*b)
        d = vb - va
        L = d.length
        if L < 1e-4:
            return
        bm = self._bm(mat)
        z_axis = d.normalized()
        up = Vector((0, 0, 1)) if abs(z_axis.z) < 0.95 else Vector((1, 0, 0))
        x_axis = up.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        rot = Matrix((
            (x_axis.x, y_axis.x, z_axis.x, 0),
            (x_axis.y, y_axis.y, z_axis.y, 0),
            (x_axis.z, y_axis.z, z_axis.z, 0),
            (0, 0, 0, 1),
        ))
        mid = (va + vb) * 0.5
        m = Matrix.Translation(mid) @ rot @ Matrix.Diagonal((w, h, L, 1.0))
        bmesh.ops.create_cube(bm, size=1.0, matrix=m)

    def sphere(self, mat, cx, cy, cz, r, seg=10, rings=7, sx=1.0, sy=1.0, sz=1.0):
        """UV sphere / ellipsoid (art pass 1: sculpted heads, shoulders, hands, shield bosses)."""
        bm = self._bm(mat)
        m = Matrix.Translation(self.p(cx, cy, cz)) @ Matrix.Diagonal((sx, sz, sy, 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r, matrix=m)

    def limb(self, mat, a, b, r0, r1=None, seg=8):
        """Tapered round member from a (radius r0) to b (radius r1): limbs, feathers, spear heads."""
        r1 = r0 if r1 is None else r1
        va, vb = self.p(*a), self.p(*b)
        d = vb - va
        L = d.length
        if L < 1e-4:
            return
        bm = self._bm(mat)
        z_axis = d.normalized()
        up = Vector((0, 0, 1)) if abs(z_axis.z) < 0.95 else Vector((1, 0, 0))
        x_axis = up.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        rot = Matrix((
            (x_axis.x, y_axis.x, z_axis.x, 0),
            (x_axis.y, y_axis.y, z_axis.y, 0),
            (x_axis.z, y_axis.z, z_axis.z, 0),
            (0, 0, 0, 1),
        ))
        m = Matrix.Translation((va + vb) * 0.5) @ rot
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=max(0.002, r0), radius2=max(0.002, r1), depth=L, matrix=m)

    def disc(self, mat, cx, cy, cz, r, depth, axis='z', seg=16):
        """Round plate facing +-axis (z or x): carved shields."""
        h = depth * 0.5
        if axis == 'z':
            self.limb(mat, (cx, cy, cz - h), (cx, cy, cz + h), r, r, seg)
        else:
            self.limb(mat, (cx - h, cy, cz), (cx + h, cy, cz), r, r, seg)

    def cylinder(self, mat, cx, y0, y1, cz, r_bot, r_top=None, seg=16, rot_y=0.0):
        if r_top is None:
            r_top = r_bot
        h = y1 - y0
        if h < 1e-4:
            return
        bm = self._bm(mat)
        m = Matrix.Translation(self.p(cx, (y0 + y1) * 0.5, cz)) @ Matrix.Rotation(rot_y, 4, 'Z')
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                              radius1=r_bot, radius2=r_top, depth=h, matrix=m)

    def lathe_profile(self, mat, rings, seg=12, cx=0.0, cz=0.0, rot_y=0.0, cap=True):
        """Sweep a continuous watertight classical profile [(y, r), ...] around Y with curved ogee/cavetto/torus mouldings."""
        if len(rings) < 2:
            return
        bm = self._bm(mat)
        v_rings = []
        for y_v, r_v in rings:
            rr = max(0.002, r_v)
            ring = []
            for k in range(seg):
                a = rot_y + (2.0 * math.pi * k) / seg
                ring.append(bm.verts.new(self.p(cx + math.cos(a) * rr, y_v, cz + math.sin(a) * rr)))
            v_rings.append(ring)
        for ri in range(len(v_rings) - 1):
            r0, r1 = v_rings[ri], v_rings[ri + 1]
            for k in range(seg):
                kn = (k + 1) % seg
                try:
                    f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                    if seg >= 12:
                        f.smooth = True
                except ValueError:
                    pass
        if cap:
            try:
                bm.faces.new(list(reversed(v_rings[0])))
            except ValueError:
                pass
            try:
                bm.faces.new(v_rings[-1])
            except ValueError:
                pass

    def roof_quad(self, mat, e0, e1, t1, t0, uv_scale=2.6):
        """Sloped roof quad with EXACT local eave-aligned UVs (u along eave, v straight up slope!)."""
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        pts3 = [self.p(*pt) for pt in (e0, e1, t1, t0)]
        vs = [bm.verts.new(v) for v in pts3]
        try:
            f = bm.faces.new(vs)
        except ValueError:
            return
        f.normal_update()
        if f.normal.z < 0.0:
            f.normal_flip()
        eu = pts3[1] - pts3[0]
        L = eu.length
        if L < 1e-4:
            return
        u_dir = eu / L
        # Up-slope direction perpendicular to eave in the plane of the roof face
        s_vec = (pts3[3] - pts3[0])
        v_dir = s_vec - u_dir * s_vec.dot(u_dir)
        vL = v_dir.length
        if vL < 1e-4:
            return
        v_dir = v_dir / vL
        origin = pts3[0]
        inv_s = 1.0 / max(0.5, uv_scale)
        for loop in f.loops:
            rel = loop.vert.co - origin
            loop[uv_layer].uv = (rel.dot(u_dir) * inv_s, rel.dot(v_dir) * inv_s)
        self.explicit_uv_faces.add((mat, f))

    def soffit_quad(self, mat, e0, e1, t1, t0, uv_scale=2.6):
        """Downward-facing underside / bridge barrel-vault soffit quad (-Y world / -Z Blender normal)."""
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        pts3 = [self.p(*pt) for pt in (e0, e1, t1, t0)]
        vs = [bm.verts.new(v) for v in pts3]
        try:
            f = bm.faces.new(vs)
        except ValueError:
            return
        f.normal_update()
        if f.normal.z > 0.0:
            f.normal_flip()
        eu = pts3[1] - pts3[0]
        L = eu.length
        if L < 1e-4:
            return
        u_dir = eu / L
        s_vec = (pts3[3] - pts3[0])
        v_dir = s_vec - u_dir * s_vec.dot(u_dir)
        vL = v_dir.length
        if vL < 1e-4:
            return
        v_dir = v_dir / vL
        origin = pts3[0]
        inv_s = 1.0 / max(0.5, uv_scale)
        for loop in f.loops:
            rel = loop.vert.co - origin
            loop[uv_layer].uv = (rel.dot(u_dir) * inv_s, rel.dot(v_dir) * inv_s)
        self.explicit_uv_faces.add((mat, f))

    def roof_tri(self, mat, e0, e1, apex, uv_scale=2.6, out_normal=None):
        """Sloped triangular hip/end roof face (or outward-oriented gable triangle) with exact local eave-aligned UVs."""
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        pts3 = [self.p(*pt) for pt in (e0, e1, apex)]
        vs = [bm.verts.new(v) for v in pts3]
        try:
            f = bm.faces.new(vs)
        except ValueError:
            return
        f.normal_update()
        if out_normal is not None:
            tn = self.p(*out_normal)
            if f.normal.dot(tn) < 0.0:
                f.normal_flip()
        elif f.normal.z < 0.0:
            f.normal_flip()
        eu = pts3[1] - pts3[0]
        L = eu.length
        if L < 1e-4:
            return
        u_dir = eu / L
        s_vec = pts3[2] - pts3[0]
        v_dir = s_vec - u_dir * s_vec.dot(u_dir)
        vL = v_dir.length
        if vL < 1e-4:
            return
        v_dir = v_dir / vL
        origin = pts3[0]
        inv_s = 1.0 / max(0.5, uv_scale)
        for loop in f.loops:
            rel = loop.vert.co - origin
            loop[uv_layer].uv = (rel.dot(u_dir) * inv_s, rel.dot(v_dir) * inv_s)
        self.explicit_uv_faces.add((mat, f))

    def gable_roof(self, mat, x0, x1, z0, z1, y_eave, y_ridge, axis='x'):
        if axis == 'x':
            zm = (z0 + z1) * 0.5
            self.roof_quad(mat, (x0, y_eave, z0), (x1, y_eave, z0), (x1, y_ridge, zm), (x0, y_ridge, zm))
            self.roof_quad(mat, (x1, y_eave, z1), (x0, y_eave, z1), (x0, y_ridge, zm), (x1, y_ridge, zm))
            self.roof_tri(mat, (x0, y_eave, z1), (x0, y_eave, z0), (x0, y_ridge, zm), out_normal=(-1.0, 0.0, 0.0))
            self.roof_tri(mat, (x1, y_eave, z0), (x1, y_eave, z1), (x1, y_ridge, zm), out_normal=(1.0, 0.0, 0.0))
            self.strut("roof_lead_trim", (x0, y_ridge + 0.05, zm), (x1, y_ridge + 0.05, zm), 0.22, 0.20)
        else:
            xm = (x0 + x1) * 0.5
            self.roof_quad(mat, (x0, y_eave, z1), (x0, y_eave, z0), (xm, y_ridge, z0), (xm, y_ridge, z1))
            self.roof_quad(mat, (x1, y_eave, z0), (x1, y_eave, z1), (xm, y_ridge, z1), (xm, y_ridge, z0))
            self.roof_tri(mat, (x0, y_eave, z0), (x1, y_eave, z0), (xm, y_ridge, z0), out_normal=(0.0, 0.0, -1.0))
            self.roof_tri(mat, (x1, y_eave, z1), (x0, y_eave, z1), (xm, y_ridge, z1), out_normal=(0.0, 0.0, 1.0))
            self.strut("roof_lead_trim", (xm, y_ridge + 0.05, z0), (xm, y_ridge + 0.05, z1), 0.22, 0.20)

    def mansard_roof(self, mat, x0, x1, z0, z1, y0, y_mid, y_top, inset_mid=0.9, inset_top=2.2):
        """True double-slope Parisian mansard: steep lower brisis + overhanging eave gutter +
        membron curb roll + pitched hipped upper terrasson rising to a central ridge roll (NEVER a flat slab!)."""
        w, d = x1 - x0, z1 - z0
        im = min(inset_mid, min(w, d) * 0.28)
        # Overhanging eave ring + dark-lead eave gutters
        r0 = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)]
        r1 = [(x0 + im, y_mid, z0 + im), (x1 - im, y_mid, z0 + im),
              (x1 - im, y_mid, z1 - im), (x0 + im, y_mid, z1 - im)]
        trim = "roof_lead_trim"
        terrasson_mat = "roof_zinc_pale" if mat == "roof_zinc" else ("roof_lead" if mat == "roof_slate" else mat)
        for i in range(4):
            j = (i + 1) % 4
            # Steep lower brisis slope with exact slope-aligned UVs
            self.roof_quad(mat, r0[i], r0[j], r1[j], r1[i], uv_scale=2.4)
            # Continuous eave gutter + membron curb roll + corner hip roll
            self.strut(trim, r0[i], r0[j], 0.16, 0.16)
            self.strut(trim, r1[i], r1[j], 0.15, 0.15)
            self.strut(trim, r0[i], r1[i], 0.14, 0.14)
        # Pitched upper terrasson rising cleanly to a central ridge line along the longer axis!
        y_ridge = max(y_top, y_mid + 0.72)
        ux0, ux1, uz0, uz1 = x0 + im, x1 - im, z0 + im, z1 - im
        uw, ud = ux1 - ux0, uz1 - uz0
        if uw >= ud:
            hip_in = min(uw * 0.36, ud * 0.48)
            p_ra = (ux0 + hip_in, y_ridge, (uz0 + uz1) * 0.5)
            p_rb = (ux1 - hip_in, y_ridge, (uz0 + uz1) * 0.5)
            self.roof_quad(terrasson_mat, r1[0], r1[1], p_rb, p_ra, uv_scale=2.4)
            self.roof_quad(terrasson_mat, r1[2], r1[3], p_ra, p_rb, uv_scale=2.4)
            self.roof_tri(terrasson_mat, r1[3], r1[0], p_ra, uv_scale=2.4)
            self.roof_tri(terrasson_mat, r1[1], r1[2], p_rb, uv_scale=2.4)
            for c_pt, r_pt in [(r1[0], p_ra), (r1[3], p_ra), (r1[1], p_rb), (r1[2], p_rb)]:
                self.strut(trim, c_pt, r_pt, 0.13, 0.13)
            self.strut(trim, p_ra, p_rb, 0.22, 0.20)
        else:
            hip_in = min(ud * 0.36, uw * 0.48)
            p_ra = ((ux0 + ux1) * 0.5, y_ridge, uz0 + hip_in)
            p_rb = ((ux0 + ux1) * 0.5, y_ridge, uz1 - hip_in)
            self.roof_quad(terrasson_mat, r1[1], r1[2], p_rb, p_ra, uv_scale=2.4)
            self.roof_quad(terrasson_mat, r1[3], r1[0], p_ra, p_rb, uv_scale=2.4)
            self.roof_tri(terrasson_mat, r1[0], r1[1], p_ra, uv_scale=2.4)
            self.roof_tri(terrasson_mat, r1[2], r1[3], p_rb, uv_scale=2.4)
            for c_pt, r_pt in [(r1[0], p_ra), (r1[1], p_ra), (r1[2], p_rb), (r1[3], p_rb)]:
                self.strut(trim, c_pt, r_pt, 0.13, 0.13)
            self.strut(trim, p_ra, p_rb, 0.22, 0.20)

    def arch_ring(self, mat, cx, y_spring, cz, r_in, r_out, depth, axis='z', seg=16, pointed=0.0):
        bm = self._bm(mat)
        hd = depth * 0.5
        for k in range(seg):
            a0 = math.pi * k / seg
            a1 = math.pi * (k + 1) / seg

            def pt_at(a, r):
                u = math.cos(a) * r
                v = math.sin(a) * r
                if pointed > 0:
                    v += pointed * r * (math.sin(a) ** 2.2)
                return u, v

            u0i, v0i = pt_at(a0, r_in)
            u1i, v1i = pt_at(a1, r_in)
            u0o, v0o = pt_at(a0, r_out)
            u1o, v1o = pt_at(a1, r_out)

            if axis == 'z':
                c = [
                    (cx + u0i, y_spring + v0i, cz - hd), (cx + u1i, y_spring + v1i, cz - hd),
                    (cx + u1o, y_spring + v1o, cz - hd), (cx + u0o, y_spring + v0o, cz - hd),
                    (cx + u0i, y_spring + v0i, cz + hd), (cx + u1i, y_spring + v1i, cz + hd),
                    (cx + u1o, y_spring + v1o, cz + hd), (cx + u0o, y_spring + v0o, cz + hd),
                ]
            else:
                c = [
                    (cx - hd, y_spring + v0i, cz + u0i), (cx - hd, y_spring + v1i, cz + u1i),
                    (cx - hd, y_spring + v1o, cz + u1o), (cx - hd, y_spring + v0o, cz + u0o),
                    (cx + hd, y_spring + v0i, cz + u0i), (cx + hd, y_spring + v1i, cz + u1i),
                    (cx + hd, y_spring + v1o, cz + u1o), (cx + hd, y_spring + v0o, cz + u0o),
                ]
            vs = [bm.verts.new(self.p(*p)) for p in c]
            # Closed 6-face solid masonry voussoir wedge (adds both radial end caps so recalc_face_normals makes EVERY arch watertight & outward on both axis='z' and axis='x'!)
            for q in [[vs[0], vs[1], vs[2], vs[3]], [vs[7], vs[6], vs[5], vs[4]],
                      [vs[0], vs[4], vs[5], vs[1]], [vs[3], vs[2], vs[6], vs[7]],
                      [vs[0], vs[3], vs[7], vs[4]], [vs[1], vs[5], vs[6], vs[2]]]:
                try:
                    bm.faces.new(q)
                except ValueError:
                    pass

    def rose_window(self, glass_mat, stone_mat, cx, cy, cz, radius, axis='z', normal_dir=1, spokes=12):
        """Gothic rose window with 0..1 UV-mapped stained-glass disc + deep carved stone tracery rings & spokes."""
        off = 0.04 * normal_dir
        spk = 0.14 * normal_dir
        if axis == 'z':
            self.uv_disc(glass_mat, cx, cy, cz + off, radius * 0.94, axis='z', normal_dir=normal_dir, seg=24)
            self.uv_disc(glass_mat, cx, cy, cz - off, radius * 0.94, axis='z', normal_dir=-normal_dir, seg=24)
        else:
            self.uv_disc(glass_mat, cx + off, cy, cz, radius * 0.94, axis='x', normal_dir=normal_dir, seg=24)
            self.uv_disc(glass_mat, cx - off, cy, cz, radius * 0.94, axis='x', normal_dir=-normal_dir, seg=24)
        for r0, r1, dep in [(radius * 0.90, radius * 1.10, 0.56), (radius * 0.44, radius * 0.52, 0.36)]:
            for seg_i in range(24):
                a0 = 2.0 * math.pi * seg_i / 24
                a1 = 2.0 * math.pi * (seg_i + 1) / 24
                rm = (r0 + r1) * 0.5
                th = r1 - r0
                if axis == 'z':
                    p0 = (cx + math.cos(a0) * rm, cy + math.sin(a0) * rm, cz)
                    p1 = (cx + math.cos(a1) * rm, cy + math.sin(a1) * rm, cz)
                else:
                    p0 = (cx, cy + math.sin(a0) * rm, cz + math.cos(a0) * rm)
                    p1 = (cx, cy + math.sin(a1) * rm, cz + math.cos(a1) * rm)
                self.strut(stone_mat, p0, p1, th, dep)
        # Stepped carved Gothic stone mullions (recessed soot shadow web + proud slender pale-limestone rib & outer cusp ring!)
        spk_back = 0.11 * normal_dir
        spk_rib  = 0.24 * normal_dir
        for k in range(spokes):
            a = 2.0 * math.pi * k / spokes
            ca, sa = math.cos(a), math.sin(a)
            if axis == 'z':
                b0 = (cx + ca * radius * 0.12, cy + sa * radius * 0.12, cz + spk_back)
                b1 = (cx + ca * radius * 0.94, cy + sa * radius * 0.94, cz + spk_back)
                f0 = (cx + ca * radius * 0.12, cy + sa * radius * 0.12, cz + spk_rib)
                f1 = (cx + ca * radius * 0.94, cy + sa * radius * 0.94, cz + spk_rib)
            else:
                b0 = (cx + spk_back, cy + sa * radius * 0.12, cz + ca * radius * 0.12)
                b1 = (cx + spk_back, cy + sa * radius * 0.94, cz + ca * radius * 0.94)
                f0 = (cx + spk_rib, cy + sa * radius * 0.12, cz + ca * radius * 0.12)
                f1 = (cx + spk_rib, cy + sa * radius * 0.94, cz + ca * radius * 0.94)
            self.strut("nd_stone_soot", b0, b1, radius * 0.040, 0.22)
            self.strut("nd_stone_mid",  f0, f1, radius * 0.018, 0.26)
        # Carved projecting stone trefoil-hub & mid-ring bead catching crisp sunlight on the Gothic tracery!
        for r_bead, th_b, z_b in [(radius * 0.48, radius * 0.020, 0.23 * normal_dir), (radius * 0.15, radius * 0.026, 0.25 * normal_dir)]:
            for seg_i in range(16):
                a0 = 2.0 * math.pi * seg_i / 16
                a1 = 2.0 * math.pi * (seg_i + 1) / 16
                if axis == 'z':
                    q0 = (cx + math.cos(a0) * r_bead, cy + math.sin(a0) * r_bead, cz + z_b)
                    q1 = (cx + math.cos(a1) * r_bead, cy + math.sin(a1) * r_bead, cz + z_b)
                else:
                    q0 = (cx + z_b, cy + math.sin(a0) * r_bead, cz + math.cos(a0) * r_bead)
                    q1 = (cx + z_b, cy + math.sin(a1) * r_bead, cz + math.cos(a1) * r_bead)
                self.strut("nd_stone_mid", q0, q1, th_b, 0.20)

    # ---- explicit faces (art pass, Notre-Dame chevet): every face built with its winding set from an inside point or an
    # outward direction, and planar UVs in its own plane (u along the face's horizontal, v up it: walls keep the box
    # projection's texel density, 1 UV per `uv_scale` m, and its v = height, so the courses line up with the nave's) —
    # no stretch on a facet at any angle. Each face has its own vertices (flat shaded: a polygonal wall reads faceted).
    def face(self, mat, pts, inside=None, out=None, uvs=None, uv_scale=2.5):
        bm = self._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        P = [Vector(p) for p in pts]
        n = Vector((0.0, 0.0, 0.0))
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]
            n.x += (a.y - b.y) * (a.z + b.z)
            n.y += (a.z - b.z) * (a.x + b.x)
            n.z += (a.x - b.x) * (a.y + b.y)
        if n.length < 1e-9:
            return
        n.normalize()
        c = sum(P, Vector((0.0, 0.0, 0.0))) / len(P)
        want = Vector(out) if out is not None else (c - Vector(inside) if inside is not None else None)
        if want is not None and n.dot(want) < 0.0:
            P.reverse()
            n = -n
            if uvs is not None:
                uvs = list(reversed(uvs))
        if uvs is None:
            t = Vector((0.0, 1.0, 0.0)).cross(n).normalized() if abs(n.y) < 0.999 else Vector((1.0, 0.0, 0.0))
            b = n.cross(t)
            s = 1.0 / uv_scale
            uvs = [(p.dot(t) * s, p.dot(b) * s) for p in P]
        try:
            f = bm.faces.new([bm.verts.new(self.p(*p)) for p in P])
        except ValueError:
            return
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
        self.explicit_uv_faces.add((mat, f))

    def solid(self, mat, loop_a, loop_b, uv_scale=2.5):
        """Closed convex prism / frustum between two matching loops (loop_b may be one point: a pyramid)."""
        pts = list(loop_a) + list(loop_b)
        cen = tuple(sum(p[i] for p in pts) / len(pts) for i in range(3))
        n = len(loop_a)
        if len(loop_b) == 1:
            for i in range(n):
                self.face(mat, [loop_a[i], loop_a[(i + 1) % n], loop_b[0]], inside=cen, uv_scale=uv_scale)
        else:
            for i in range(n):
                j = (i + 1) % n
                self.face(mat, [loop_a[i], loop_a[j], loop_b[j], loop_b[i]], inside=cen, uv_scale=uv_scale)
            self.face(mat, list(loop_b), inside=cen, uv_scale=uv_scale)
        self.face(mat, list(loop_a), inside=cen, uv_scale=uv_scale)

    def lbox(self, mat, F, a0, a1, y0, y1, s0, s1):
        """Box in a local frame F(a, y, s) -> model point (a: out of the wall, y: up, s: along it)."""
        self.solid(mat, [F(a0, y0, s0), F(a1, y0, s0), F(a1, y0, s1), F(a0, y0, s1)],
                   [F(a0, y1, s0), F(a1, y1, s0), F(a1, y1, s1), F(a0, y1, s1)])

    def beam(self, mat, pts, side, w, h, diamond=False):
        """A member swept along a polyline (mitred joints, no doubled faces): `side` the unit vector across it (w wide),
        h tall in the plane of the path and up; diamond: the square section turned 45 degrees (roof hip rolls)."""
        P = [Vector(p) for p in pts]
        S = Vector(side).normalized()
        secs = []
        for i, p in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            U = d.cross(S).normalized()
            if U.y < 0.0:
                U = -U
            if diamond:
                secs.append([p + S * (w * 0.5), p + U * (h * 0.5), p - S * (w * 0.5), p - U * (h * 0.5)])
            else:
                secs.append([p - S * (w * 0.5) - U * (h * 0.5), p + S * (w * 0.5) - U * (h * 0.5),
                             p + S * (w * 0.5) + U * (h * 0.5), p - S * (w * 0.5) + U * (h * 0.5)])
        for i in range(len(P) - 1):
            mid = (P[i] + P[i + 1]) * 0.5
            for k in range(4):
                kn = (k + 1) % 4
                self.face(mat, [secs[i][k], secs[i][kn], secs[i + 1][kn], secs[i + 1][k]], inside=mid)
        d0 = (P[1] - P[0]).normalized()
        dn = (P[-1] - P[-2]).normalized()
        self.face(mat, secs[0], inside=P[0] + d0 * 0.05)
        self.face(mat, secs[-1], inside=P[-1] - dn * 0.05)

    def lring(self, mat, F, a0, a1, yc, sc, r_in, r_out, seg=10, pointed=0.0, full=False):
        """Arch (half ring, ends capped) or full ring in a local frame F, a0..a1 deep: one continuous band (no voussoir
        faces laid against each other)."""
        def pt(th, r):
            v = math.sin(th) * r
            if pointed > 0.0 and not full:
                v += pointed * r * (abs(math.sin(th)) ** 2.2)
            return (sc + math.cos(th) * r, yc + v)
        span = 2.0 * math.pi if full else math.pi
        ths = [span * k / seg for k in range(seg + 1)]
        inner = [pt(t, r_in) for t in ths]
        outer = [pt(t, r_out) for t in ths]
        fr = F(1.0, 0.0, 0.0)
        o0 = F(0.0, 0.0, 0.0)
        nrm = (fr[0] - o0[0], fr[1] - o0[1], fr[2] - o0[2])
        back = (-nrm[0], -nrm[1], -nrm[2])
        am = (a0 + a1) * 0.5
        for k in range(seg):
            i0, i1, q0, q1 = inner[k], inner[k + 1], outer[k], outer[k + 1]
            cen = F(am, (i0[1] + i1[1] + q0[1] + q1[1]) * 0.25, (i0[0] + i1[0] + q0[0] + q1[0]) * 0.25)
            self.face(mat, [F(a1, i0[1], i0[0]), F(a1, i1[1], i1[0]), F(a1, q1[1], q1[0]), F(a1, q0[1], q0[0])], out=nrm)
            self.face(mat, [F(a0, i0[1], i0[0]), F(a0, i1[1], i1[0]), F(a0, q1[1], q1[0]), F(a0, q0[1], q0[0])], out=back)
            self.face(mat, [F(a0, i0[1], i0[0]), F(a1, i0[1], i0[0]), F(a1, i1[1], i1[0]), F(a0, i1[1], i1[0])], inside=cen)
            self.face(mat, [F(a0, q0[1], q0[0]), F(a1, q0[1], q0[0]), F(a1, q1[1], q1[0]), F(a0, q1[1], q1[0])], inside=cen)
        if not full:
            for k, kk in ((0, 1), (seg, seg - 1)):
                i0, q0, i1, q1 = inner[k], outer[k], inner[kk], outer[kk]
                cen = F(am, (i0[1] + q0[1] + i1[1] + q1[1]) * 0.25, (i0[0] + q0[0] + i1[0] + q1[0]) * 0.25)
                self.face(mat, [F(a0, i0[1], i0[0]), F(a1, i0[1], i0[0]), F(a1, q0[1], q0[0]), F(a0, q0[1], q0[0])], inside=cen)

    def finalize_and_export(self, filepath, name_prefix):
        clear_scene()
        objs = []
        overlay = os.environ.get("PARIS_PASS1_OVERLAY") == "1"
        if overlay:   # only the art-pass overlay geometry, under its plain material names, to <name>.pass1.glb
            keep = {m[:-len(PASS1_NEW)]: bm for m, bm in self.bms.items() if m.endswith(PASS1_NEW)}
            if not keep:
                return
            self.bms = keep
            filepath = filepath[:-4] + ".pass1.glb"
        else:
            self.bms = {m: bm for m, bm in self.bms.items() if not m.endswith(PASS1_NEW)}
        for mat_name, bm in self.bms.items():
            non_explicit = [f for f in bm.faces if (mat_name, f) not in self.explicit_uv_faces]
            if non_explicit:
                bmesh.ops.recalc_face_normals(bm, faces=non_explicit)
            uv_layer = bm.loops.layers.uv.verify()
            scale = 1.0 / 2.5
            for f in bm.faces:
                if (mat_name, f) in self.explicit_uv_faces:
                    continue
                n = f.normal
                ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                for loop in f.loops:
                    co = loop.vert.co
                    if az >= ax and az >= ay:
                        loop[uv_layer].uv = (co.x * scale, co.y * scale)
                    elif ax >= ay:
                        loop[uv_layer].uv = (co.y * scale, co.z * scale)
                    else:
                        loop[uv_layer].uv = (co.x * scale, co.z * scale)
            mesh = bpy.data.meshes.new(f"{name_prefix}_{mat_name}")
            bm.to_mesh(mesh)
            bm.free()
            # Smooth-shaded averaged normals on all curved geometry (<=38°), keeping sharp architectural edges crisp!
            mesh.use_auto_smooth = True
            mesh.auto_smooth_angle = math.radians(38.0)
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
            mesh.update()
            obj = bpy.data.objects.new(f"{name_prefix}_{mat_name}", mesh)
            bpy.context.collection.objects.link(obj)
            col, rough, metal = MAT_DEFS.get(mat_name, ((0.7, 0.7, 0.7, 1.0), 0.8, 0.0))
            obj.data.materials.append(get_mat(mat_name, col, rough, metal))
            objs.append(obj)

        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(
            filepath=filepath,
            export_format='GLB',
            use_selection=True,
            export_yup=True,
            export_normals=True,
            export_texcoords=True,
            export_materials='EXPORT',
        )
        total_tris = sum(len(o.data.polygons) for o in objs)
        print(f"[paris-glb] exported {os.path.basename(filepath)} ({len(objs)} meshes, ~{total_tris} polys)")


# ================================================================== 1. EIFFEL TOWER (54 m tall, 22.6 m base)
def build_eiffel_tower():
    B = MeshBuilder()
    S = 0.75  # 54 m tall, 22.5 m base (exact 125:300 = 0.417 Gustave Eiffel proportions!)
    H = 72.0 * S  # 54.0 m

    def profile(t):
        if t <= 0.56:
            u = t / 0.56
            outer = 14.8 * S * (1.0 - 0.79 * (u ** 0.78))
            inner = (9.0 * ((1.0 - u) ** 1.38) + 0.45 * u) * S
            return inner, outer
        else:
            u = min(1.0, max(0.0, (t - 0.56) / (0.90 - 0.56)))
            outer = 3.10 * S * (1.0 - 0.50 * (u ** 0.85))
            inner = max(0.20, outer - 0.58)
            return inner, outer

    # 4 masonry pier pedestals (stone plinths at +/- 9.0 m)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * 12.0 * S, sz * 12.0 * S
            B.box("stone_limestone", cx, 0.45, cz, 5.2, 1.4, 5.2)
            B.box("stone_trim", cx, 1.25, cz, 4.7, 0.35, 4.7)

    # 4 curved open-lattice legs from base to merge
    tiers_lower = [0.02, 0.065, 0.11, 0.15, 0.190, 0.238, 0.286, 0.334, 0.383, 0.44, 0.50, 0.56]
    for sx in (-1, 1):
        for sz in (-1, 1):
            def leg_corners(t):
                inn, out = profile(t)
                y = t * H
                return [(sx * inn, y, sz * inn), (sx * out, y, sz * inn), (sx * out, y, sz * out), (sx * inn, y, sz * out)]

            for ti in range(len(tiers_lower) - 1):
                t0, t1 = tiers_lower[ti], tiers_lower[ti + 1]
                c0, c1 = leg_corners(t0), leg_corners(t1)
                cw = 0.40 if t0 < 0.19 else (0.32 if t0 < 0.383 else 0.26)
                bw = cw * 0.54
                mat_c = "eiffel_dark" if t0 < 0.19 else "eiffel_iron"
                for k in range(4):
                    B.strut(mat_c, c0[k], c1[k], cw)
                for k in range(4):
                    kn = (k + 1) % 4
                    B.strut("eiffel_iron", c0[k], c0[kn], bw)
                    B.strut("eiffel_iron", c0[k], c1[kn], bw * 0.85)
                    B.strut("eiffel_iron", c0[kn], c1[k], bw * 0.85)
                if ti == len(tiers_lower) - 2:
                    for k in range(4):
                        B.strut("eiffel_iron", c1[k], c1[(k + 1) % 4], bw)

    # 4 monumental semicircular decorative arches under 1st platform
    arch_span = 9.2 * S
    arch_y0 = 1.3 * S
    arch_h = 10.6 * S
    for side in range(4):
        seg = 14
        prev_in = prev_out = None
        for k in range(seg + 1):
            a = math.pi * k / seg
            u = math.cos(a) * arch_span
            y_in = arch_y0 + math.sin(a) * arch_h
            y_out = y_in + 1.05 * (0.55 + 0.45 * abs(math.cos(a)))
            off_in = (12.2 - (y_in / (13.7 * S)) * 2.2) * S
            off_out = (12.2 - (y_out / (13.7 * S)) * 2.2) * S
            if side == 0:
                pi, po = (u, y_in, off_in), (u, y_out, off_out)
                top_pt = (u, 13.2 * S, 10.1 * S)
            elif side == 1:
                pi, po = (u, y_in, -off_in), (u, y_out, -off_out)
                top_pt = (u, 13.2 * S, -10.1 * S)
            elif side == 2:
                pi, po = (off_in, y_in, u), (off_out, y_out, u)
                top_pt = (10.1 * S, 13.2 * S, u)
            else:
                pi, po = (-off_in, y_in, u), (-off_out, y_out, u)
                top_pt = (-10.1 * S, 13.2 * S, u)
            if prev_in is not None:
                B.strut("eiffel_dark", prev_in, pi, 0.44)
                B.strut("eiffel_iron", prev_out, po, 0.34)
                B.strut("eiffel_iron", pi, po, 0.24)
                if 1 <= k <= seg - 1 and y_out < 12.9 * S:
                    B.strut("eiffel_iron", po, top_pt, 0.18)
            prev_in, prev_out = pi, po

    # 1st & 2nd Platforms
    def build_platform(y_base, half_outer, half_inner, girder_h):
        w_ring = half_outer - half_inner
        mid = (half_outer + half_inner) * 0.5
        B.box("eiffel_dark", 0, y_base,  mid, half_outer * 2.0, girder_h, w_ring)
        B.box("eiffel_dark", 0, y_base, -mid, half_outer * 2.0, girder_h, w_ring)
        B.box("eiffel_dark",  mid, y_base, 0, w_ring, girder_h, half_inner * 2.0)
        B.box("eiffel_dark", -mid, y_base, 0, w_ring, girder_h, half_inner * 2.0)
        y_top = y_base + girder_h * 0.5 + 0.15
        B.box("eiffel_deck", 0, y_top,  mid, half_outer * 2.04, 0.30, w_ring * 1.02)
        B.box("eiffel_deck", 0, y_top, -mid, half_outer * 2.04, 0.30, w_ring * 1.02)
        B.box("eiffel_deck",  mid, y_top, 0, w_ring * 1.02, 0.30, half_inner * 2.0)
        B.box("eiffel_deck", -mid, y_top, 0, w_ring * 1.02, 0.30, half_inner * 2.0)
        y_rail = y_top + 0.65
        for s in (-1, 1):
            B.box("eiffel_iron", 0, y_rail, s * (half_outer - 0.1), half_outer * 2.0, 0.18, 0.18)
            B.box("eiffel_iron", s * (half_outer - 0.1), y_rail, 0, 0.18, 0.18, half_outer * 2.0)
        n_bays = 10 if half_outer > 6 else 6
        y_arc = y_top + 0.95
        for s in (-1, 1):
            B.box("eiffel_iron", 0, y_arc + 0.9, s * (half_outer - 0.7), half_outer * 1.85, 0.28, 0.65)
            B.box("eiffel_iron", s * (half_outer - 0.7), y_arc + 0.9, 0, 0.65, 0.28, max(0.5, (half_outer - 0.7) * 2.0 - 0.72))
            for k in range(n_bays + 1):
                u = -half_outer * 0.88 + (2.0 * half_outer * 0.88) * k / n_bays
                B.box("eiffel_dark", u, y_arc - 0.04, s * (half_outer - 0.7), 0.25, 1.56, 0.28)
                if 0 < k < n_bays:
                    B.box("eiffel_dark", s * (half_outer - 0.7), y_arc - 0.04, u, 0.28, 1.56, 0.25)

    build_platform(13.7 * S, 10.6 * S, 5.2 * S, 1.25)
    build_platform(27.6 * S, 6.2 * S, 2.4 * S, 1.05)

    # Upper Shaft (t = 0.56 .. 0.90)
    tiers_upper = [0.56, 0.61, 0.66, 0.71, 0.76, 0.81, 0.86, 0.90]
    for ti in range(len(tiers_upper) - 1):
        t0, t1 = tiers_upper[ti], tiers_upper[ti + 1]
        _, r0 = profile(t0)
        _, r1 = profile(t1)
        y0, y1 = t0 * H, t1 * H
        c0 = [(-r0, y0, -r0), (r0, y0, -r0), (r0, y0, r0), (-r0, y0, r0)]
        c1 = [(-r1, y1, -r1), (r1, y1, -r1), (r1, y1, r1), (-r1, y1, r1)]
        cw = 0.30 - 0.10 * ((t0 - 0.56) / 0.34)
        bw = cw * 0.60
        for k in range(4):
            kn = (k + 1) % 4
            B.strut("eiffel_iron", c0[k], c1[k], cw)
            B.strut("eiffel_iron", c0[k], c0[kn], bw)
            B.strut("eiffel_iron", c0[k], c1[kn], bw * 0.85)
            B.strut("eiffel_iron", c0[kn], c1[k], bw * 0.85)
        B.box("eiffel_dark", 0, (y0 + y1) * 0.5, 0, r0 * 0.42, y1 - y0, r0 * 0.42)

    # 3rd Summit Platform, Glazed Lantern, Cupola & 1940s Radio Spire
    ys = 0.90 * H
    B.box("eiffel_dark", 0, ys, 0, 3.6, 0.9, 3.6)
    B.box("eiffel_deck", 0, ys + 0.6, 0, 3.9, 0.32, 3.9)
    B.box("glass_dark", 0, ys + 1.45, 0, 2.5, 1.4, 2.5)
    for sx in (-1, 1):
        for sz in (-1, 1):
            B.box("eiffel_iron", sx * 1.3, ys + 1.45, sz * 1.3, 0.25, 1.6, 0.25)
    B.box("eiffel_dark", 0, ys + 2.35, 0, 3.0, 0.42, 3.0)
    B.cylinder("eiffel_iron", 0, ys + 2.55, ys + 3.65, 0, 1.20, 0.88, seg=12)
    B.cylinder("eiffel_dark", 0, ys + 3.65, ys + 4.35, 0, 0.88, 0.28, seg=12)
    B.cylinder("eiffel_iron", 0, ys + 4.30, H, 0, 0.18, 0.05, seg=8)

    B.finalize_and_export(os.path.join(OUT_DIR, "eiffel_tower.glb"), "eiffel")


# ================================================================== 2. NOTRE-DAME DE PARIS (EXCRUCIATING 1944 LANDMARK DETAIL!)
def build_nd_chevet(B, ZAP, H_NAVE, H_RIDGE):
    """Notre-Dame's chevet (art pass, user 12-06: "Notre dam the walls that make a semicircle are not as well textured as
    the remaining structure"): the rounded east end built in the nave's language and materials, over the authored
    apse (plain stone_limestone cylinders, box-projected - stretched - UVs, flat piers), which gameplay keeps measuring.
      - Plan: the authored piers' angles (-162..-18 deg every 24, plus the nave's last piers at -180 / 0) part the
        hemicycle into 8 bays; every wall is a flat facet between two piers (polygonal, as the real apse is), never a
        cylinder, with planar UVs in its own plane at the nave walls' texel density (MeshBuilder.face).
      - Ground level: a radiating chapel per bay in the aisles' soot-weathered stone (nd_stone_soot), a moulded plinth,
        a string course under the sills, a twin stained-glass lancet with mullion, transom, sub-arches, oculus and hood
        arch (the nave's add_gothic_lancet), a crocketed gable over each window and the aisles' cornice at 7.7-8.1 m.
      - Buttress piers at the base of every flyer: plinth with weathered top, soot lower stage, a sloped set-off, upper
        stage (mid / soot alternating, as on the nave), soot cap, two-tier pinnacle; the nave's double-tier arched
        flyers with a pale coping, landing on a pilaster strip of the clerestory.
      - Clerestory (nd_stone_mid, as the nave's): a lancet per facet over a sill course, under a faceted lead roof with
        hip rolls (the half cone it replaces had box-projected seams); the ambulatory's lead lean-to on the nave
        aisles' own slope, faceted the same way.
      - The nave has no gallery storey in this model (aisle, lean-to roof, clerestory), so neither has the chevet.
    Every piece is a closed solid or a one-sided roof sheet; pieces that meet overlap by centimetres with no two faces
    in one plane, and the bands run 1.5 deg into the nave's boxes so no end lies in their end plane z = ZAP."""
    D = math.radians
    PA = [-180.0, -162.0, -138.0, -114.0, -90.0, -66.0, -42.0, -18.0, 0.0]
    EXT = 1.5
    BA = [PA[0] - EXT] + PA[1:-1] + [PA[-1] + EXT]
    LANCET_MATS = ("glass_lancet", "glass_lancet_b", "glass_lancet_c")

    def pol(a, r, y):
        return (r * math.cos(D(a)), y, ZAP + r * math.sin(D(a)))

    def sweep(mat, A, prof, ext=None):
        if ext is not None:   # (each band's ends in a plane of its own: no two caps laid one on the other)
            A = [PA[0] - ext] + list(A[1:-1]) + [PA[-1] + ext]
        rc = sum(p[0] for p in prof) / len(prof)
        yc = sum(p[1] for p in prof) / len(prof)
        for i in range(len(A) - 1):
            a0, a1 = A[i], A[i + 1]
            h = (a1 - a0) * 0.5
            inside = pol(a0 + h, rc * math.cos(D(h)), yc)
            for j in range(len(prof)):
                (r0, y0), (r1, y1) = prof[j], prof[(j + 1) % len(prof)]
                B.face(mat, [pol(a0, r0, y0), pol(a1, r0, y0), pol(a1, r1, y1), pol(a0, r1, y1)], inside=inside)
        B.face(mat, [pol(A[0], r, y) for r, y in prof], inside=pol(A[0] + 0.5, rc, yc))
        B.face(mat, [pol(A[-1], r, y) for r, y in prof], inside=pol(A[-1] - 0.5, rc, yc))

    def frame(am, d):
        """Local frame at angle am, d out from the apse centre: F(a, y, s) = out a, up y, along s (towards larger angles)."""
        ca, sa = math.cos(D(am)), math.sin(D(am))
        def F(a, y, s):
            r = d + a
            return (r * ca - s * sa, y, ZAP + r * sa + s * ca)
        return F, (ca, 0.0, sa)

    def facet(a0, a1, R):
        h = (a1 - a0) * 0.5
        F, n = frame(a0 + h, R * math.cos(D(h)))
        return F, n, R * math.sin(D(h))

    def lancet(F, n, y0, y1, hw, sc, gmat):
        """The nave's add_gothic_lancet in a facet frame (a: out of the wall face), pieces sunk into the wall."""
        k = hw / 0.84
        B.face(gmat, [F(0.14, y0, sc + hw), F(0.14, y0, sc - hw), F(0.14, y1, sc - hw), F(0.14, y1, sc + hw)],
               out=n, uvs=[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)])
        B.lring("stone_trim", F, -0.08, 0.41, y1 - 0.18, sc, 0.74 * k, 0.98 * k, seg=10, pointed=0.38)
        B.lbox("stone_trim", F, -0.03, 0.28, y0 - 0.16, y0 + 0.06, sc - 0.96 * k, sc + 0.96 * k)
        jw = max(0.07, 0.09 * k)
        for js in (-0.88 * k, 0.88 * k):
            B.lbox("stone_trim", F, -0.05, 0.26, y0, y1 - 0.12, sc + js - jw, sc + js + jw)
        y_split = y1 - 0.92
        ym = (y0 + y_split) * 0.5
        B.lbox("stone_trim", F, 0.125, 0.23, ym - 0.05, ym + 0.05, sc - hw, sc + hw)
        if hw >= 0.5:
            B.lbox("stone_trim", F, 0.115, 0.25, y0, y_split + 0.10, sc - 0.075, sc + 0.075)
            for sub in (-0.42 * k, 0.42 * k):
                B.lring("stone_trim", F, 0.13, 0.31, y_split, sc + sub, 0.33 * k, 0.41 * k, seg=8, pointed=0.34)
        ro = 0.32 * k
        B.lring("stone_trim", F, 0.16, 0.28, y1 - 0.24, sc, ro - 0.0425, ro + 0.0425, seg=10, full=True)

    def gable(F, n, sc, gw, yb):
        """Crocketed gablet over a chapel window, standing on the cornice: pale panel, trim rakes, crockets, finial."""
        ya = yb + 1.6 * gw
        B.solid("nd_stone_pale", [F(-0.55, yb, sc - gw), F(-0.55, yb, sc + gw), F(-0.55, ya, sc)],
                [F(0.30, yb, sc - gw), F(0.30, yb, sc + gw), F(0.30, ya, sc)])
        t = (-n[2], 0.0, n[0])
        for side, (a_lo, a_hi) in ((-1, (-0.03, 0.43)), (1, (-0.01, 0.45))):
            p0 = Vector(F((a_lo + a_hi) * 0.5, yb - 0.05, sc + side * (gw + 0.06)))
            p1 = Vector(F((a_lo + a_hi) * 0.5, ya - 0.02, sc + side * 0.10))
            B.beam("stone_trim", [p0, p1], n, a_hi - a_lo, 0.22)
            d = (p1 - p0).normalized()
            U = d.cross(Vector(n)).normalized()
            if U.y < 0.0:
                U = -U
            for f_c in (0.3, 0.55, 0.8):
                c = p0 + (p1 - p0) * f_c + U * 0.13
                q = [c - d * 0.08 - U * 0.08, c + d * 0.08 - U * 0.08, c + d * 0.08 + U * 0.08, c - d * 0.08 + U * 0.08]
                off = Vector(n) * 0.10
                B.solid("stone_trim", [p - off for p in q], [p + off for p in q])
        cx = (0.22, sc)
        B.solid("nd_stone_pale", [F(cx[0] - 0.15, ya - 0.10, sc - 0.15), F(cx[0] + 0.15, ya - 0.10, sc - 0.15),
                                  F(cx[0] + 0.15, ya - 0.10, sc + 0.15), F(cx[0] - 0.15, ya - 0.10, sc + 0.15)],
                [F(cx[0], ya + 0.62, sc)])
        B.lring("nd_stone_soot", F, 0.24, 0.36, yb + (ya - yb) * 0.40, sc, 0.20 * gw, 0.28 * gw, seg=10, full=True)

    # ---- ground level: radiating chapels between the buttress piers
    sweep("nd_stone_soot", BA, [(8.4, -0.43), (8.92, -0.43), (8.92, 0.78), (8.72, 1.0), (8.4, 1.0)], ext=2.1)  # plinth
    sweep("nd_stone_soot", BA, [(8.25, -0.36), (8.7, -0.36), (8.7, 8.14), (8.25, 8.14)])                       # chapel walls
    sweep("stone_trim", BA, [(8.6, 1.95), (8.84, 2.0), (8.87, 2.10), (8.8, 2.22), (8.6, 2.22)], ext=2.4)        # sill course
    sweep("stone_trim", BA, [(8.6, 7.72), (8.96, 7.78), (9.05, 7.90), (9.05, 8.10), (8.6, 8.10)], ext=2.7)      # cornice
    for i in range(8):
        F, n, L = facet(BA[i], BA[i + 1], 8.7)
        sc, hw, gw = 0.0, 0.84, 0.95
        if i in (0, 7):
            sc, hw, gw = (0.08 if i == 0 else -0.08), 0.54, 0.62
        lancet(F, n, 2.4, 6.4, hw, sc, LANCET_MATS[i % 3])
        gable(F, n, sc, gw, 8.0)

    # ---- clerestory: a lancet per facet over a sill course, pilaster strips where the flyers land
    sweep("nd_stone_mid", BA, [(4.2, 8.74), (4.7, 8.74), (4.7, 14.6), (4.2, 14.6)])
    sweep("stone_trim", BA, [(4.6, 9.42), (4.82, 9.47), (4.84, 9.58), (4.6, 9.62)], ext=-1.0)   # (stops at the nave's corner)
    for i in range(8):
        F, n, L = facet(BA[i], BA[i + 1], 4.7)
        sc, hw = 0.0, 0.57
        if i in (0, 7):
            sc, hw = (-0.04 if i == 0 else 0.04), 0.45
        lancet(F, n, 9.8, 13.4, hw, sc, LANCET_MATS[(i + 1) % 3])

    # ---- buttress piers, pinnacles and the double-tier flyers
    for k, a in enumerate(PA[1:-1]):
        G, n = frame(a, 0.0)
        t = (-n[2], 0.0, n[0])
        upper = "nd_stone_mid" if k % 2 == 0 else "nd_stone_soot"
        prof = [(8.35, -0.46), (10.22, -0.46), (10.22, 0.80), (10.04, 1.02), (8.35, 1.02)]
        B.solid("nd_stone_soot", [G(r, y, -0.70) for r, y in prof], [G(r, y, 0.70) for r, y in prof])
        B.lbox("nd_stone_soot", G, 8.4, 10.12, 0.9, 5.25, -0.62, 0.62)
        prof = [(8.42, 5.1), (10.18, 5.1), (10.18, 5.28), (9.9, 5.78), (8.42, 5.78)]
        B.solid("nd_stone_mid", [G(r, y, -0.66) for r, y in prof], [G(r, y, 0.66) for r, y in prof])
        B.lbox(upper, G, 8.5, 9.94, 5.6, 11.95, -0.56, 0.56)
        B.lbox("nd_stone_soot", G, 8.45, 10.0, 11.9, 12.38, -0.64, 0.64)
        rc = 9.22
        sq = lambda hs, y: [G(rc - hs, y, -hs), G(rc + hs, y, -hs), G(rc + hs, y, hs), G(rc - hs, y, hs)]
        B.solid("nd_stone_soot", sq(0.43, 12.33), sq(0.34, 13.15))
        B.solid("nd_stone_mid", sq(0.30, 13.10), [G(rc, 15.6, 0.0)])
        for y_o, y_i, mat in ((11.4, 13.8, "nd_stone_mid"), (8.2, 11.0, "nd_stone_soot")):
            pts = [G(9.4 - 4.85 * (j / 8.0), y_o + (y_i - y_o) * (j / 8.0) + math.sin(j / 8.0 * math.pi) * 0.95, 0.0)
                   for j in range(9)]
            B.beam(mat, pts, t, 0.48, 0.76)
        B.beam("nd_stone_pale", [G(9.4, 12.2, 0.0), G(4.55, 14.1, 0.0)], t, 0.54, 0.34)
        B.lbox("nd_stone_mid", G, 4.4, 4.95, 8.9, 14.35, -0.21, 0.21)

    # ---- lead roofs: the ambulatory lean-to (the nave aisles' slope), the apse's faceted half cone; hip rolls
    slope = 1.27 / 4.35
    ya = lambda r: 8.08 + (9.0 - r) * slope
    yr = lambda r: 14.4 + (4.98 - r) * (H_RIDGE - 14.4) / 4.98
    apex = (0.0, H_RIDGE, ZAP)
    for i in range(8):
        a0, a1 = PA[i] + (0.3 if i == 0 else 0.0), PA[i + 1] - (0.3 if i == 7 else 0.0)
        am = (a0 + a1) * 0.5
        B.face("roof_lead", [pol(a0, 9.0, ya(9.0)), pol(a1, 9.0, ya(9.0)), pol(a1, 4.5, ya(4.5)), pol(a0, 4.5, ya(4.5))],
               inside=pol(am, 6.5, 7.0), uv_scale=2.6)
        B.face("roof_lead", [pol(a0, 4.98, 14.4), pol(a1, 4.98, 14.4), apex], inside=(0.0, 13.5, ZAP), uv_scale=2.6)
    for a in PA:
        tdir = (-math.sin(D(a)), 0.0, math.cos(D(a)))
        B.beam("roof_lead_trim", [pol(a, 9.02, ya(9.02) + 0.03), pol(a, 4.55, ya(4.55) + 0.03)], tdir, 0.2, 0.2, diamond=True)
        B.beam("roof_lead_trim", [pol(a, 5.0, yr(5.0) + 0.03), pol(a, 0.15, yr(0.15) + 0.03)], tdir, 0.2, 0.2, diamond=True)
    B.solid("roof_lead_trim", [(-0.2, H_RIDGE - 0.15, ZAP - 0.2), (0.2, H_RIDGE - 0.15, ZAP - 0.2),
                               (0.2, H_RIDGE - 0.15, ZAP + 0.2), (-0.2, H_RIDGE - 0.15, ZAP + 0.2)], [(0.0, H_RIDGE + 0.55, ZAP)])


def build_notre_dame():
    """Museum-grade 1944 Notre-Dame de Paris modeled from real architectural photographs:
      - Authentic warm Parisian Lutetian limestone (stone_limestone / stone_trim) with aged shadow courses
      - West Facade (+Z): 3 deeply recessed pointed Gothic portals (Jugement Dernier, Vierge, Sainte-Anne) with
        stepped archivolts, carved tympana, trumeaux & oak doors; full 28-niche Galerie des Rois with king statues;
        Great West Rose Window with radial stone tracery + Virgin & Child pedestal; open 24-bay Grande Galerie;
        asymmetric iconic Twin West Towers with paired louvered belfries, open Gothic balustrades & projecting Chimeras!
      - Cruciform Nave, Choir & 7-bay rounded East Chevet Apse (-Z): double-tier curved flying buttresses (arcs-boutants),
        tall crocketed pinnacle piers, clerestory & aisle Gothic lancets, gargoyle waterspouts, lead roof + pierced ridge cresting!
      - North & South Transepts: monumental Transept Rose Windows, steep crocketed gables, flanking spirelets & portals!
      - Viollet-le-Duc's iconic 1944 Crossing Spire (La Flèche): two-tier open belfry lantern, 12 copper-patina
        Apostle statues stepping down the 4 roof ridges, crocketed octagonal needle & gilded cross/rooster finial!
    """
    B = MeshBuilder()
    ZF, ZT0, ZTR_S, ZTR_N, ZAP = 24.0, 17.6, 2.2, -5.6, -19.2
    HW, H_AISLE, H_NAVE, H_RIDGE, H_TOWER = 9.3, 8.0, 14.5, 19.2, 29.6

    # Dressed limestone plinth terrace & stepped west portal stairs (Parvis Notre-Dame approach)
    B.box_minmax("stone_aged", -HW - 0.7, HW + 0.7, -0.4, 0.55, ZAP - 7.8, ZF + 1.0)
    for st in range(3):
        B.box_minmax("stone_trim", -HW + 0.4, HW - 0.4, 0.0 + st * 0.18, 0.18 + st * 0.18, ZF + 0.8 + (2 - st) * 0.35, ZF + 1.15 + (2 - st) * 0.35)

    # Main 3-tone weathered Parisian Lutetian limestone West Facade (bold pre-Malraux soot plinth -> honey-buff mid -> pale upper buttresses!)
    B.box_minmax("nd_stone_soot", -HW, HW, 0.5, 9.5, ZT0, ZF)
    B.box_minmax("nd_stone_mid",  -HW, HW, 9.5, 19.4, ZT0, ZF)
    B.box_minmax("nd_stone_soot", -HW - 0.06, HW + 0.06, 0.5, 1.5, ZT0 - 0.06, ZF + 0.06)

    # Four massive stepped vertical Gothic facade buttresses dividing the West Facade into 3 iconic bays
    for bx in (-8.8, -3.15, 3.15, 8.8):
        B.box_minmax("nd_stone_soot", bx - 0.76, bx + 0.76, 0.5, 9.4, ZF - 0.15, ZF + 1.10)
        B.box_minmax("nd_stone_pale", bx - 0.84, bx + 0.84, 9.25, 9.65, ZF - 0.10, ZF + 1.20)
        B.box_minmax("nd_stone_mid",  bx - 0.64, bx + 0.64, 9.65, 16.4, ZF - 0.15, ZF + 0.85)
        B.box_minmax("nd_stone_pale", bx - 0.72, bx + 0.72, 16.25, 16.65, ZF - 0.10, ZF + 0.94)
        B.box_minmax("nd_stone_pale", bx - 0.54, bx + 0.54, 16.65, H_TOWER + 0.1, ZF - 0.15, ZF + 0.62)
        # Carved niche & canopy statue halfway up each buttress (St. Stephen, Synagoga, Ecclesia, St. Denis!)
        B.box_minmax("stone_dark", bx - 0.24, bx + 0.24, 3.2, 5.4, ZF + 0.82, ZF + 1.14)
        B.cylinder("nd_stone_pale", bx, 3.3, 5.1, ZF + 1.02, 0.16, 0.13, seg=8)
        B.cylinder("nd_stone_pale", bx, 5.3, 6.2, ZF + 1.02, 0.28, 0.04, seg=4, rot_y=math.pi * 0.25)
        # Matching rear tower buttresses (weathered dark soot lower shaft -> warm honey upper shaft)
        B.box_minmax("nd_stone_soot", bx - 0.52, bx + 0.52, 0.5, 14.0, ZT0 - 0.60, ZT0 + 0.15)
        B.box_minmax("nd_stone_mid",  bx - 0.52, bx + 0.52, 14.0, H_TOWER, ZT0 - 0.60, ZT0 + 0.15)

    # Bold horizontal stringcourses & molded cornices articulating the 4 classic facade tiers
    for yc, dep, th in [(6.75, 1.18, 0.44), (9.45, 1.24, 0.46), (15.95, 1.06, 0.42), (19.25, 1.18, 0.52)]:
        B.box_minmax("stone_trim", -HW - 0.48, HW + 0.48, yc, yc + th, ZF - 0.10, ZF + dep)

    # TIER 1: Three Deeply Recessed Sculpted Pointed Gothic Portals
    # (Portail de la Vierge -5.95 with triangular gable, Portail du Jugement Dernier 0.0 taller, Portail Sainte-Anne +5.95)
    for idx_p, (px, pw, ph) in enumerate([(-5.95, 3.8, 5.4), (0.0, 4.4, 6.2), (5.95, 3.8, 5.4)]):
        # Splayed Gothic jamb walls with miniature jamb-statue colonnettes
        for sj in (-1, 1):
            B.box_minmax("stone_trim", px + sj * pw * 0.36 - 0.40, px + sj * pw * 0.36 + 0.40, 0.5, ph * 0.62, ZF - 0.05, ZF + 1.05)
            for k_st in range(3):
                sx_st = px + sj * (pw * 0.36 + k_st * 0.14)
                sz_st = ZF + 0.38 + k_st * 0.26
                B.cylinder("stone_limestone", sx_st, 1.2, ph * 0.54, sz_st, 0.11, 0.10, seg=8)
        # Recessed dark-oak cathedral doors with wrought-iron decorative hinges + carved trumeau statue pillar
        B.box_minmax("wood_oak", px - pw * 0.35, px + pw * 0.35, 0.55, ph * 0.54, ZF - 0.05, ZF + 0.22)
        for hy in (1.4, 2.2, 3.0):
            B.box_minmax("iron_wrought", px - pw * 0.32, px + pw * 0.32, hy, hy + 0.08, ZF + 0.21, ZF + 0.27)
        B.box_minmax("stone_limestone", px - 0.18, px + 0.18, 0.55, ph * 0.55, ZF + 0.22, ZF + 0.56)
        B.cylinder("stone_trim", px, 1.15, ph * 0.48, ZF + 0.52, 0.14, 0.12, seg=8)  # Trumeau statue
        # Carved recessed tympanum & lintel registers
        B.box_minmax("stone_dark", px - pw * 0.35, px + pw * 0.35, ph * 0.54, ph * 0.88, ZF - 0.02, ZF + 0.32)
        B.box_minmax("stone_trim", px - pw * 0.38, px + pw * 0.38, ph * 0.52, ph * 0.60, ZF + 0.22, ZF + 0.72)
        B.box_minmax("stone_trim", px - pw * 0.30, px + pw * 0.30, ph * 0.66, ph * 0.72, ZF + 0.24, ZF + 0.50)
        # Four concentric stepped pointed Gothic archivolt rings projecting boldly forward!
        for k in range(4):
            r_in = pw * (0.25 + k * 0.07)
            B.arch_ring("stone_trim" if k % 2 == 0 else "stone_limestone",
                        px, ph * 0.52, ZF + 0.38 + k * 0.18, r_in, r_in + 0.26, 0.30, axis='z', seg=14, pointed=0.40)
        # Signature steep triangular Gothic gable crowning the North Virgin Portal!
        if idx_p == 0:
            B.strut("stone_trim", (px - 2.05, ph * 0.85, ZF + 1.05), (px, ph * 1.24, ZF + 1.05), 0.30, 0.34)
            B.strut("stone_trim", (px + 2.05, ph * 0.85, ZF + 1.05), (px, ph * 1.24, ZF + 1.05), 0.30, 0.34)

    # TIER 2: Full 28-Statue GALERIE DES ROIS (Gallery of Kings of Judah across entire West Facade!)
    for i in range(28):
        kx = -HW + 0.45 + (2.0 * HW - 0.90) * (i + 0.5) / 28.0
        B.box_minmax("stone_dark", kx - 0.24, kx + 0.24, 7.22, 9.20, ZF + 0.14, ZF + 0.40)
        B.cylinder("stone_trim", kx, 7.35, 8.92, ZF + 0.52, 0.12, 0.10, seg=8)  # Carved King Statue
        B.box_minmax("stone_limestone", kx + 0.26, kx + 0.38, 7.18, 9.42, ZF + 0.25, ZF + 0.76)
        B.cylinder("stone_trim", kx, 9.10, 9.52, ZF + 0.58, 0.22, 0.04, seg=4, rot_y=math.pi * 0.25)

    # TIER 3: Monumental GREAT WEST ROSE WINDOW + Virgin & Child Pedestal + Flanking Gothic Arcade Windows
    B.rose_window("glass_rose", "stone_trim", 0.0, 12.85, ZF + 0.42, 2.68, axis='z', normal_dir=1, spokes=16)
    B.arch_ring("stone_trim", 0.0, 12.85, ZF + 0.62, 2.66, 3.04, 0.42, axis='z', seg=18, pointed=0.0)
    # Sculpted Virgin & Child flanked by two Angels directly before the lower rose parapet!
    for ox, hh in [(-0.85, 1.55), (0.0, 2.05), (0.85, 1.55)]:
        B.cylinder("stone_trim", ox, 9.95, 9.95 + hh, ZF + 0.92, 0.18, 0.14, seg=8)
    for tx in (-5.95, 5.95):
        B.arch_ring("stone_trim", tx, 13.55, ZF + 0.44, 1.65, 2.04, 0.48, axis='z', seg=14, pointed=0.38)
        B.rose_window("glass_rose", "stone_trim", tx, 14.35, ZF + 0.46, 0.58, axis='z', normal_dir=1, spokes=8)
        for ox in (-0.80, 0.80):
            # Recessed dark leaded Gothic lancet openings with stone mullion & transom (ZERO odd bright blue slits in wide vista!)
            B.box_minmax("glass_dark", tx + ox - 0.48, tx + ox + 0.48, 10.1, 13.6, ZF + 0.16, ZF + 0.34)
            B.box_minmax("stone_trim", tx + ox - 0.07, tx + ox + 0.07, 10.1, 13.6, ZF + 0.30, ZF + 0.40)
            B.box_minmax("stone_trim", tx + ox - 0.48, tx + ox + 0.48, 11.8, 11.94, ZF + 0.30, ZF + 0.40)
            B.arch_ring("stone_limestone", tx + ox, 13.55, ZF + 0.38, 0.38, 0.56, 0.34, axis='z', seg=10, pointed=0.35)

    # TIER 4: Open 24-Bay GRANDE GALERIE (Delicate Colonnette Arcade Screen Linking Both Towers!)
    for i in range(24):
        gx = -HW + 0.42 + (2.0 * HW - 0.84) * (i + 0.5) / 24.0
        B.box_minmax("stone_dark", gx - 0.28, gx + 0.28, 16.35, 19.05, ZF + 0.06, ZF + 0.32)
        B.cylinder("stone_trim", gx + 0.34, 16.35, 19.20, ZF + 0.56, 0.11, 0.11, seg=8)
        B.arch_ring("stone_trim", gx, 18.55, ZF + 0.56, 0.24, 0.36, 0.24, axis='z', seg=8, pointed=0.35)

    # TIER 5: Iconic Twin Flat-Topped West Towers (smooth natural 3-tone progression: weathered lower facade -> warm buff shafts -> pale crowns, ZERO harsh mid-tower dark stripe!)
    for idx_t, (tx, tw) in enumerate([(-6.05, 3.28), (6.05, 3.12)]):
        B.box_minmax("nd_stone_mid",  tx - tw, tx + tw, 19.4, 26.6, ZT0, ZF)
        B.box_minmax("nd_stone_pale", tx - tw, tx + tw, 26.6, H_TOWER, ZT0, ZF)
        # Corner stepped buttress pilasters blending smoothly into mid-tower stone (ZERO dark horizontal mid-tower slab bands!)
        for sx_c in (-1, 1):
            for sz_c in (ZT0, ZF):
                B.box_minmax("nd_stone_mid",  tx + sx_c * tw - 0.44, tx + sx_c * tw + 0.44, 19.4, 23.0, sz_c - 0.44, sz_c + 0.44)
                B.box_minmax("nd_stone_pale", tx + sx_c * tw - 0.42, tx + sx_c * tw + 0.42, 23.0, H_TOWER + 0.2, sz_c - 0.42, sz_c + 0.42)
        B.box_minmax("nd_stone_mid",  tx - tw - 0.20, tx + tw + 0.20, H_TOWER - 1.35, H_TOWER - 0.58, ZT0 - 0.20, ZF + 0.20)
        # Molded top cornice + TRUE OPEN FLAT-TOPPED Gothic tower balustrade in sun-bleached pale limestone!
        B.box_minmax("nd_stone_pale", tx - tw - 0.42, tx + tw + 0.42, H_TOWER - 0.58, H_TOWER, ZT0 - 0.42, ZF + 0.42)
        B.box_minmax("nd_stone_pale", tx - tw - 0.18, tx + tw + 0.18, H_TOWER, H_TOWER + 0.92, ZF - 0.36, ZF + 0.18)
        B.box_minmax("nd_stone_pale", tx - tw - 0.18, tx + tw + 0.18, H_TOWER, H_TOWER + 0.92, ZT0 - 0.18, ZT0 + 0.36)
        B.box_minmax("nd_stone_pale", tx - tw - 0.18, tx - tw + 0.36, H_TOWER, H_TOWER + 0.92, ZT0, ZF)
        B.box_minmax("nd_stone_pale", tx + tw - 0.36, tx + tw + 0.18, H_TOWER, H_TOWER + 0.92, ZT0, ZF)
        B.box_minmax("roof_lead", tx - tw + 0.34, tx + tw - 0.34, H_TOWER - 0.10, H_TOWER + 0.24, ZT0 + 0.34, ZF - 0.34)
        # Projecting Chimeras & Gargoyles ("Galerie des Chimères") perched around the tower balustrade!
        for k_ch in range(4):
            cx_ch = tx - tw + 0.7 + (2.0 * tw - 1.4) * (k_ch / 3.0)
            for zf_ch, zd_ch in ((ZF, 1), (ZT0, -1)):
                B.strut("stone_aged", (cx_ch, H_TOWER - 0.25, zf_ch + zd_ch * 0.25), (cx_ch, H_TOWER + 0.15, zf_ch + zd_ch * 1.15), 0.24, 0.28)
        # Tall Paired Gothic Belfry Openings: Deeply Recessed Shadow Chambers + Projecting Stone Jambs + 8 Thin 45-Deg Angled Recessed Louvres!
        for ox in (-1.18, 1.18):
            for zface, zdir in ((ZF, 1), (ZT0, -1)):
                # Deep dark belfry chamber recess + projecting stone framing jambs, pointed arch hood & slender central mullion
                B.box_minmax("iron_wrought", tx + ox - 0.66, tx + ox + 0.66, 20.6, 27.3, zface - zdir * 0.06, zface + zdir * 0.06)
                for jx in (-0.68, 0.68):
                    B.box_minmax("nd_stone_mid", tx + ox + jx - 0.11, tx + ox + jx + 0.11, 20.5, 27.2, zface + zdir * 0.04, zface + zdir * 0.40)
                B.arch_ring("nd_stone_mid", tx + ox, 27.1, zface + zdir * 0.36, 0.58, 0.88, 0.44, axis='z', seg=12, pointed=0.48)
                B.box_minmax("nd_stone_mid", tx + ox - 0.08, tx + ox + 0.08, 20.6, 27.1, zface + zdir * 0.08, zface + zdir * 0.36)
                # 8 thin sharply angled (45-deg) weathered-stone/lead abat-son slats recessed INSIDE the shadow cavity (top catches sun, deep shadow gaps below!)
                for li in range(8):
                    ly = 21.05 + li * 0.78
                    B.box("stone_aged", tx + ox, ly, zface + zdir * 0.14, 1.18, 0.07, 0.34, rot_x=zdir * 0.78)
            for xface, xdir in ((tx + tw, 1), (tx - tw, -1)):
                zm = (ZF + ZT0) * 0.5 + ox
                B.box_minmax("iron_wrought", xface - xdir * 0.06, xface + xdir * 0.06, 20.6, 27.3, zm - 0.66, zm + 0.66)
                for jz in (-0.68, 0.68):
                    B.box_minmax("nd_stone_mid", xface + xdir * 0.04, xface + xdir * 0.40, 20.5, 27.2, zm + jz - 0.11, zm + jz + 0.11)
                B.arch_ring("nd_stone_mid", xface + xdir * 0.36, 27.1, zm, 0.58, 0.88, 0.44, axis='x', seg=12, pointed=0.48)
                B.box_minmax("nd_stone_mid", xface + xdir * 0.08, xface + xdir * 0.36, 20.6, 27.1, zm - 0.08, zm + 0.08)
                for li in range(8):
                    ly = 21.05 + li * 0.78
                    B.box("stone_aged", xface + xdir * 0.14, ly, zm, 0.34, 0.07, 1.18, rot_z=-xdir * 0.78)

    # CRUCIFORM NAVE, DOUBLE SIDE AISLES & LEAD-SHEATHED ROOFS WITH ORNATE RIDGE CRESTING
    B.box_minmax("nd_stone_soot", -4.7, 4.7, 0.5, 8.8, ZAP, ZT0)
    B.box_minmax("nd_stone_mid",  -4.7, 4.7, 8.8, H_NAVE, ZAP, ZT0)
    B.box_minmax("nd_stone_soot", -8.9, -4.7, 0.5, H_AISLE, ZAP, ZT0)
    B.box_minmax("nd_stone_soot",  4.7,  8.9, 0.5, H_AISLE, ZAP, ZT0)
    B.box_minmax("stone_trim", -9.05, -4.65, H_AISLE - 0.25, H_AISLE + 0.12, ZAP, ZT0)
    B.box_minmax("stone_trim",  4.65,  9.05, H_AISLE - 0.25, H_AISLE + 0.12, ZAP, ZT0)
    # Pitched lead side-aisle lean-to roofs (zero flat slab!)
    B.roof_quad("roof_lead", (-9.0, H_AISLE + 0.08, ZT0), (-9.0, H_AISLE + 0.08, ZAP), (-4.65, H_AISLE + 1.35, ZAP), (-4.65, H_AISLE + 1.35, ZT0))
    B.roof_quad("roof_lead", (9.0, H_AISLE + 0.08, ZAP), (9.0, H_AISLE + 0.08, ZT0), (4.65, H_AISLE + 1.35, ZT0), (4.65, H_AISLE + 1.35, ZAP))
    B.gable_roof("roof_lead", -4.95, 4.95, ZAP, ZT0, H_NAVE - 0.10, H_RIDGE, axis='z')
    # Continuous, ultra-low dark-lead Gothic ridge roll ("crête de faîtage") along nave & choir spine (ZERO picket spikes in 13!)
    B.box_minmax("roof_lead_trim", -0.14, 0.14, H_RIDGE - 0.04, H_RIDGE + 0.14, ZAP + 0.4, ZT0 - 0.4)
    B.box_minmax("iron_wrought",   -0.05, 0.05, H_RIDGE + 0.13, H_RIDGE + 0.20, ZAP + 0.6, ZT0 - 0.6)

    # Clerestory & Side-Aisle Gothic Stained-Glass Lancet Windows with 3 Varied Authentic 13th-c. Designs + Carved Stone Tracery
    LANCET_MATS = ("glass_lancet", "glass_lancet_b", "glass_lancet_c")
    def add_gothic_lancet(xf_w, y0_w, y1_w, bz_w, sx_w, variant_idx=0):
        # Explicit 0..1 UV outward-facing stained-glass lancet panel + stone sill, jambs, central mullion, paired sub-arches & upper oculus!
        gmat = LANCET_MATS[variant_idx % 3]
        xq_g = xf_w + sx_w * 0.14
        if sx_w > 0:
            B.uv_quad(gmat, (xq_g, y0_w, bz_w + 0.84), (xq_g, y0_w, bz_w - 0.84), (xq_g, y1_w, bz_w - 0.84), (xq_g, y1_w, bz_w + 0.84), out_normal=(1.0, 0.0, 0.0))
        else:
            B.uv_quad(gmat, (xq_g, y0_w, bz_w - 0.84), (xq_g, y0_w, bz_w + 0.84), (xq_g, y1_w, bz_w + 0.84), (xq_g, y1_w, bz_w - 0.84), out_normal=(-1.0, 0.0, 0.0))
        # Outer pointed Gothic hood arch + recessed stone jambs + sill
        B.arch_ring("stone_trim", xf_w + sx_w * 0.24, y1_w - 0.18, bz_w, 0.74, 0.98, 0.34, axis='x', seg=10, pointed=0.38)
        B.box_minmax("stone_trim", xf_w, xf_w + sx_w * 0.28, y0_w - 0.16, y0_w + 0.06, bz_w - 0.96, bz_w + 0.96)
        for jz in (-0.88, 0.88):
            B.box_minmax("stone_trim", xf_w, xf_w + sx_w * 0.26, y0_w, y1_w - 0.12, bz_w + jz - 0.09, bz_w + jz + 0.09)
        # Carved central vertical Gothic stone mullion + horizontal transom + paired sub-lancet arches + crown oculus tracery!
        y_split = y1_w - 0.92
        B.box_minmax("stone_trim", xf_w + sx_w * 0.12, xf_w + sx_w * 0.25, y0_w, y_split + 0.10, bz_w - 0.075, bz_w + 0.075)
        B.box_minmax("stone_trim", xf_w + sx_w * 0.12, xf_w + sx_w * 0.23, (y0_w + y_split) * 0.5 - 0.05, (y0_w + y_split) * 0.5 + 0.05, bz_w - 0.84, bz_w + 0.84)
        for sub_z in (-0.42, 0.42):
            B.arch_ring("stone_trim", xf_w + sx_w * 0.22, y_split, bz_w + sub_z, 0.33, 0.44, 0.18, axis='x', seg=8, pointed=0.34)
        # Small Gothic rose oculus tucked cleanly into the upper pointed tympanum above the twin lancets
        y_top_oc = y1_w - 0.24
        for rk in range(8):
            a0 = rk * (math.tau / 8.0); a1 = (rk + 1) * (math.tau / 8.0)
            B.strut("stone_trim",
                    (xf_w + sx_w * 0.22, y_top_oc + math.sin(a0) * 0.32, bz_w + math.cos(a0) * 0.32),
                    (xf_w + sx_w * 0.22, y_top_oc + math.sin(a1) * 0.32, bz_w + math.cos(a1) * 0.32), 0.085, 0.12)

    for bi, bz in enumerate([15.0, 11.6, 8.2, 4.8, -8.0, -11.4, -14.8, -18.0]):
        for sx in (-1, 1):
            add_gothic_lancet(sx * 4.70, 9.8, 13.4, bz, sx, variant_idx=bi + (0 if sx > 0 else 1))
            add_gothic_lancet(sx * 8.90, 2.4, 6.4, bz, sx, variant_idx=bi + 2 + (0 if sx > 0 else 1))
            # Projecting stone gargoyle waterspout from upper nave cornice!
            B.strut("stone_aged", (sx * 4.8, H_NAVE - 0.3, bz), (sx * 5.9, H_NAVE - 0.1, bz), 0.22, 0.24)

    # DOUBLE-TIER CURVED FLYING BUTTRESSES ("ARCS-BOUTANTS") + TALL CROCKETED PINNACLE PIERS (subtle weathered limestone tonal breakup!)
    for bi, bz in enumerate([16.5, 13.2, 9.8, 6.4, 3.0, -6.4, -9.8, -13.2, -16.6, -19.2]):
        for sx in (-1, 1):
            px = sx * 9.8
            B.box_minmax("nd_stone_soot", px - 0.84, px + 0.84, 0.5, 5.2, bz - 0.64, bz + 0.64)
            B.box_minmax("nd_stone_mid" if bi % 2 == 0 else "nd_stone_soot", px - 0.78, px + 0.78, 5.2, 11.9, bz - 0.58, bz + 0.58)
            B.box_minmax("nd_stone_soot", px - 0.86, px + 0.86, 11.9, 12.35, bz - 0.66, bz + 0.66)
            # Weathered two-tier Gothic pinnacle: soot-stained base collar -> warm aged limestone spire (blends naturally into cathedral stone!)
            B.cylinder("nd_stone_soot", px, 12.35, 13.15, bz, 0.58, 0.45, seg=4, rot_y=math.pi * 0.25)
            B.cylinder("nd_stone_mid",  px, 13.15, 15.60, bz, 0.45, 0.05, seg=4, rot_y=math.pi * 0.25)
            # Graceful double-tier arched stone flying ribs leaping cleanly across the side-aisle roof!
            for y_outer, y_inner in [(11.4, 14.0), (8.2, 11.0)]:
                pts = [(sx * (9.4 - 4.7 * (k / 8.0)), y_outer + (y_inner - y_outer) * (k / 8.0) + math.sin((k / 8.0) * math.pi) * 0.95, bz) for k in range(9)]
                for k in range(8):
                    B.strut("nd_stone_mid" if y_outer > 9.5 else "nd_stone_soot", pts[k], pts[k + 1], 0.48, 0.76)
                if y_outer > 9.5:
                    B.strut("nd_stone_pale", (sx * 9.4, y_outer + 0.80, bz), (sx * 4.7, y_inner + 0.35, bz), 0.54, 0.34)

    # MONUMENTAL NORTH & SOUTH TRANSEPTS + GIANT TRANSEPT ROSE WINDOWS + CROCKETED GABLES
    TR_W = 11.6
    B.box_minmax("nd_stone_mid", -TR_W, TR_W, 0.5, H_NAVE, ZTR_N, ZTR_S)
    # Offset transept roof ridge by +0.06 m vs nave roof so the crossing intersection has ZERO coplanar faces!
    B.gable_roof("roof_lead", -TR_W - 0.2, TR_W + 0.2, ZTR_N - 0.15, ZTR_S + 0.15, H_NAVE - 0.04, H_RIDGE + 0.06, axis='x')
    z_trm = (ZTR_S + ZTR_N) * 0.5
    for sx in (-1, 1):
        xf = sx * TR_W
        # Steep Gothic triangular transept gable in sun-bleached pale dressed limestone + dark weathered soot drip band under cornice!
        B.gable_roof("nd_stone_pale", xf - 0.40, xf + 0.40, ZTR_N, ZTR_S, H_NAVE, H_RIDGE + 2.2, axis='x')
        B.box_minmax("nd_stone_pale", xf - 0.56, xf + 0.56, H_NAVE - 0.16, H_NAVE + 0.18, ZTR_N - 0.14, ZTR_S + 0.14)
        # Softly stepped carved limestone stringcourse transition beneath gable (eliminates hard dark/pale horizontal break!) + subtle weathering under rose
        B.box_minmax("nd_stone_mid",  xf - 0.44, xf + 0.44, H_NAVE - 1.35, H_NAVE - 0.16, ZTR_N + 0.4, ZTR_S - 0.4)
        B.box_minmax("nd_stone_soot", xf - 0.44, xf + 0.44, 5.4, 7.65, z_trm - 3.3, z_trm + 3.3)
        # Raking carved stone gable coping ribs & Gothic crocket stones climbing both slopes to the apex finial!
        y_apex = H_RIDGE + 2.2
        for z_edge in (ZTR_N, ZTR_S):
            B.strut("nd_stone_pale", (xf + sx * 0.24, H_NAVE, z_edge), (xf + sx * 0.24, y_apex + 0.12, z_trm), 0.36, 0.34)
            for ck in range(1, 5):
                ft = ck / 5.0
                cz_c = z_edge + (z_trm - z_edge) * ft
                cy_c = H_NAVE + (y_apex - H_NAVE) * ft + 0.28
                B.box_minmax("nd_stone_pale", xf + sx * 0.10 - 0.16, xf + sx * 0.10 + 0.32, cy_c - 0.14, cy_c + 0.22, cz_c - 0.14, cz_c + 0.14)
        # Carved apex stone finial pinnacle with soot-weathered base -> warm aged limestone spire
        B.cylinder("nd_stone_soot", xf + sx * 0.12, y_apex, y_apex + 0.36, z_trm, 0.26, 0.20, seg=4, rot_y=math.pi * 0.25)
        B.cylinder("nd_stone_mid",  xf + sx * 0.12, y_apex + 0.36, y_apex + 1.35, z_trm, 0.20, 0.04, seg=4, rot_y=math.pi * 0.25)
        # Carved Gothic stained-glass gable oculus medallion (complete 360° stone ring + 6 radiating tracery spokes + rose glass!)
        y_oc = H_NAVE + (y_apex - H_NAVE) * 0.36
        B.uv_disc("glass_rose", xf + sx * 0.43, y_oc, z_trm, 1.02, axis='x', normal_dir=sx, seg=16)
        r_oc = 1.08
        for rk in range(16):
            a0 = rk * (math.tau / 16.0)
            a1 = (rk + 1) * (math.tau / 16.0)
            B.strut("nd_stone_soot",
                    (xf + sx * 0.48, y_oc + math.sin(a0) * r_oc, z_trm + math.cos(a0) * r_oc),
                    (xf + sx * 0.48, y_oc + math.sin(a1) * r_oc, z_trm + math.cos(a1) * r_oc), 0.18, 0.22)
        for rk in range(6):
            ra = rk * (math.tau / 6.0)
            B.strut("nd_stone_soot", (xf + sx * 0.48, y_oc, z_trm),
                    (xf + sx * 0.48, y_oc + math.sin(ra) * 0.98, z_trm + math.cos(ra) * 0.98), 0.11, 0.14)
        # Flanking transept corner turret piers: bold 3-tone soot lower -> warm honey mid -> soot-collared weathered limestone pinnacle spires!
        for ozi, oz in enumerate((ZTR_N + 0.4, ZTR_S - 0.4)):
            B.box_minmax("nd_stone_soot", xf - 0.80, xf + 0.80, 0.5, 6.8, oz - 0.72, oz + 0.72)
            B.box_minmax("nd_stone_mid",  xf - 0.78, xf + 0.78, 6.8, H_NAVE - 0.2, oz - 0.70, oz + 0.70)
            B.box_minmax("nd_stone_pale", xf - 0.74, xf + 0.74, H_NAVE - 0.2, H_NAVE + 3.0, oz - 0.66, oz + 0.66)
            B.cylinder("nd_stone_soot", xf, H_NAVE + 3.0, H_NAVE + 4.1, oz, 0.62, 0.48, seg=4, rot_y=math.pi * 0.25)
            B.cylinder("nd_stone_mid",  xf, H_NAVE + 4.1, H_NAVE + 7.6, oz, 0.48, 0.05, seg=4, rot_y=math.pi * 0.25)
        # Monumental Transept Rose Window (ROSE GLASS UNTOUCHED — crisp pale outer archivolt + soot inner depth ring!)
        B.rose_window("glass_rose", "stone_trim", xf + sx * 0.24, 10.75, z_trm, 3.05, axis='x', normal_dir=sx, spokes=16)
        B.arch_ring("nd_stone_pale", xf + sx * 0.52, 10.75, z_trm, 3.00, 3.44, 0.48, axis='x', seg=20, pointed=0.0)
        B.arch_ring("stone_trim",    xf + sx * 0.46, 10.75, z_trm, 2.02, 2.24, 0.32, axis='x', seg=18, pointed=0.0)
        B.arch_ring("nd_stone_soot", xf + sx * 0.44, 10.75, z_trm, 0.86, 1.04, 0.28, axis='x', seg=16, pointed=0.0)
        # Deep weathered dark-soot lower transept plinth & string course below rose!
        B.box_minmax("nd_stone_soot", xf - 0.82, xf + 0.82, 0.5, 5.4, ZTR_N - 0.15, ZTR_S + 0.15)
        B.box_minmax("nd_stone_pale", xf - 0.86, xf + 0.86, 5.32, 5.56, ZTR_N - 0.18, ZTR_S + 0.18)
        # Sculpted Pointed Transept Portal + Steep Gablet
        B.box_minmax("wood_oak", xf - 0.2, xf + sx * 0.48, 0.55, 4.4, z_trm - 1.5, z_trm + 1.5)
        for k_ta in range(3):
            B.arch_ring("stone_trim" if k_ta % 2 == 0 else "stone_limestone",
                        xf + sx * (0.36 + k_ta * 0.16), 4.2, z_trm, 1.35 + k_ta * 0.24, 1.62 + k_ta * 0.24, 0.32, axis='x', seg=12, pointed=0.42)

    # ROUNDED 7-BAY CHEVET EAST APSE WITH RADIATING FLYING BUTTRESSES (SMOOTH-SHADED!)
    # (art pass, 12-06: the authored apse below - plain cylinders and piers - stays what gameplay measures; it is drawn
    # over by the chevet of build_nd_chevet, built to notre_dame.pass1.glb and merged into the drawn meshes at load)
    B.mat_suffix = PASS1_OLD
    B.cylinder("stone_limestone", 0.0, 0.5, H_NAVE, ZAP, 4.7, 4.7, seg=18)
    B.cylinder("roof_lead", 0.0, H_NAVE - 0.1, H_RIDGE, ZAP, 4.98, 0.22, seg=18)
    B.cylinder("stone_limestone", 0.0, 0.5, H_AISLE, ZAP, 8.7, 8.7, seg=20)
    B.cylinder("roof_lead", 0.0, H_AISLE, H_AISLE + 1.25, ZAP, 9.0, 4.65, seg=20)
    for k in range(7):
        ang = -math.pi * 0.90 + (math.pi * 0.80) * k / 6.0
        dx, dz = math.cos(ang), math.sin(ang)
        px, pz = dx * 9.5, ZAP + dz * 9.5
        B.box("stone_limestone", px, 6.2, pz, 1.25, 11.6, 1.25, rot_y=-ang)
        B.cylinder("stone_trim", px, 12.0, 15.0, pz, 0.52, 0.05, seg=4)
        B.strut("stone_limestone", (px * 0.95, 11.2, pz), (dx * 4.6, 13.8, ZAP + dz * 4.6), 0.46, 0.72)
        B.strut("stone_limestone", (px * 0.95, 8.2, pz),  (dx * 4.6, 10.8, ZAP + dz * 4.6), 0.42, 0.62)
    B.mat_suffix = PASS1_NEW
    build_nd_chevet(B, ZAP, H_NAVE, H_RIDGE)
    B.mat_suffix = ''

    # VIOLLET-LE-DUC'S ICONIC 1944 CROSSING SPIRE ("LA FLÈCHE", y = 18.0 .. 44.2 m!)
    # Weathered silver-blue Parisian lead ("fleche_lead") + oxidized sage-verdigris copper patina at the openwork & Apostle canopies!
    # 1) Sturdy octagonal patinated lead crossing plinth + 4 stepped diagonal Apostle/Evangelist buttress wings!
    B.cylinder("fleche_lead",      0.0, 18.0, 21.4, z_trm, 2.48, 2.12, seg=8)
    B.cylinder("roof_zinc_patina", 0.0, 21.2, 21.75, z_trm, 2.26, 2.18, seg=8)
    for k in range(4):
        a = math.pi * 0.25 + k * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        # Diagonal lead buttress spine descending onto the crossing ridges with 3 stepped Apostle verdigris-bronze statue pinnacles!
        B.strut("fleche_lead", (ca * 1.95, 22.8, z_trm + sa * 1.95), (ca * 3.45, 18.4, z_trm + sa * 3.45), 0.42, 0.65)
        for st_i, (sr, sy, sh) in enumerate([(2.15, 22.2, 2.65), (2.75, 20.4, 2.15), (3.30, 18.8, 1.75)]):
            B.cylinder("roof_zinc_patina", ca * sr, sy, sy + sh * 0.65, z_trm + sa * sr, 0.22, 0.16, seg=6)
            B.cylinder("fleche_lead",      ca * sr, sy + sh * 0.60, sy + sh, z_trm + sa * sr, 0.26, 0.04, seg=6)

    # 2) Two-tier open Gothic pointed-arch gallery lantern with verdigris-tinted gablet canopies crowning every bay of BOTH tiers!
    B.cylinder("roof_lead", 0.0, 21.4, 27.6, z_trm, 0.90, 0.70, seg=8)  # weathered lead inner core visible inside open arches
    for tier_y0, tier_y1, r_col, h_gab in [(21.6, 24.6, 1.88, 1.15), (24.7, 27.6, 1.56, 1.05)]:
        for k in range(8):
            a0 = k * math.pi * 0.25
            a1 = (k + 1) * math.pi * 0.25
            am = 0.5 * (a0 + a1)
            # Slender octagonal weathered-lead corner colonnette + outer miniature verdigris-tipped pinnacle spirelet
            B.cylinder("fleche_lead",      math.cos(a0) * r_col, tier_y0, tier_y1, z_trm + math.sin(a0) * r_col, 0.16, 0.14, seg=6)
            B.cylinder("roof_zinc_patina", math.cos(a0) * (r_col + 0.16), tier_y1 - 0.15, tier_y1 + 1.15, z_trm + math.sin(a0) * (r_col + 0.16), 0.16, 0.03, seg=4)
            # Pointed Gothic gablet canopy bridging every open gallery bay!
            pL = (math.cos(a0) * r_col, tier_y1 - 0.35, z_trm + math.sin(a0) * r_col)
            pR = (math.cos(a1) * r_col, tier_y1 - 0.35, z_trm + math.sin(a1) * r_col)
            pT = (math.cos(am) * (r_col + 0.06), tier_y1 + h_gab, z_trm + math.sin(am) * (r_col + 0.06))
            B.strut("roof_zinc_patina", pL, pT, 0.13, 0.16)
            B.strut("roof_zinc_patina", pR, pT, 0.13, 0.16)
        B.cylinder("fleche_lead", 0.0, tier_y1 - 0.18, tier_y1 + 0.18, z_trm, r_col + 0.16, r_col + 0.10, seg=8)

    # 3) Richly ribbed & densely crocketed weathered-lead octagonal spire needle + ornate gilded cross & cockerel finial!
    B.cylinder("fleche_lead", 0.0, 27.5, 42.0, z_trm, 1.38, 0.10, seg=8)
    for k in range(8):
        a = k * math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        B.strut("roof_zinc_pale", (ca * 1.40, 27.6, z_trm + sa * 1.40), (ca * 0.12, 41.9, z_trm + sa * 0.12), 0.11, 0.11)
    # 9 dense tiers of sculpted Viollet-le-Duc Gothic lead crocket hooks stepping up all 8 octagonal spire ribs!
    for ti in range(9):
        h_cr = 28.6 + ti * 1.45
        frac = (h_cr - 27.5) / 14.5
        r_cr = 1.38 * (1.0 - frac) + 0.14
        sz_c = max(0.11, 0.22 * (1.0 - frac * 0.45))
        for k in range(8):
            a = k * math.pi * 0.25
            B.box("roof_zinc_patina" if ti < 3 else "fleche_lead", math.cos(a) * r_cr, h_cr, z_trm + math.sin(a) * r_cr, sz_c, sz_c * 1.25, sz_c)
    B.cylinder("gold_gilt", 0.0, 41.7, 44.2, z_trm, 0.10, 0.05, seg=8)
    B.box("gold_gilt",      0.0, 43.1, z_trm, 1.25, 0.15, 0.15)
    B.cylinder("gold_gilt", 0.0, 42.75, 43.45, z_trm, 0.34, 0.34, seg=8)  # gilded crown-of-thorns ring around cross!

    B.finalize_and_export(os.path.join(OUT_DIR, "notre_dame.glb"), "notre_dame")


# ================================================================== 3. THE CONCIERGERIE (upgraded circular gilded clock & corbels)
def build_conciergerie():
    B = MeshBuilder()
    B.box_minmax("stone_aged", -11.5, 11.5, -0.3, 12.2, -4.0, 4.0)
    B.gable_roof("roof_slate", -11.6, 11.6, -4.15, 4.15, 12.1, 16.2, axis='x')
    for wx in (-7.2, -4.2, -1.2, 1.8, 4.8):
        for s in (-1, 1):
            B.box_minmax("glass_dark", wx - 0.65, wx + 0.65, 5.2, 9.6, s * 4.02, s * 4.14)
            B.arch_ring("stone_trim", wx, 9.4, s * 4.10, 0.55, 0.78, 0.28, axis='z', seg=8, pointed=0.35)
            # Stone vertical mullion & horizontal Gothic transom bar (+5 cm proud of glass_dark!)
            B.box_minmax("stone_trim", wx - 0.08, wx + 0.08, 5.2, 9.8, s * 4.11, s * 4.20)
            B.box_minmax("stone_trim", wx - 0.68, wx + 0.68, 7.32, 7.46, s * 4.11, s * 4.20)

    # Twin conical towers (Tour de César & Tour d'Argent) with stone machicolation corbels
    for tx in (-4.8, 0.8):
        tz = 3.2
        B.cylinder("stone_limestone", tx, -0.3, 13.8, tz, 2.55, 2.48, seg=20)
        B.cylinder("stone_trim", tx, 13.6, 14.7, tz, 2.65, 2.86, seg=20)
        for k in range(12):
            a = 2.0 * math.pi * k / 12
            B.box("stone_aged", tx + math.cos(a) * 2.62, 13.3, tz + math.sin(a) * 2.62, 0.34, 0.75, 0.34, rot_y=-a)
        B.cylinder("roof_slate", tx, 14.7, 22.6, tz, 2.98, 0.08, seg=20)
        B.cylinder("gold_gilt", tx, 22.5, 23.7, tz, 0.08, 0.04, seg=6)
        for ty in (5.0, 9.5):
            B.box_minmax("glass_dark", tx - 0.38, tx + 0.38, ty, ty + 1.6, tz + 2.35, tz + 2.65)
            B.box_minmax("stone_trim", tx - 0.48, tx + 0.48, ty + 1.6, ty + 1.82, tz + 2.35, tz + 2.70)

    # Tour Bonbec (West tower)
    B.cylinder("stone_aged", -10.6, -0.3, 14.4, 2.6, 2.35, 2.30, seg=18)
    B.cylinder("stone_trim", -10.6, 14.2, 15.2, 2.6, 2.48, 2.58, seg=18)
    B.cylinder("roof_slate", -10.6, 15.2, 20.6, 2.6, 2.60, 0.10, seg=18)

    # Tour de l'Horloge (BOLD 3-tone weathered medieval limestone: dark soot lower plinth, warm honey mid-tower, crisp pale pilasters & quoins!)
    B.box_minmax("nd_stone_soot", 7.75, 12.45, -0.3, 4.3, -1.05, 4.45)  # weathered dark lower medieval plinth
    B.box_minmax("nd_stone_mid",  7.80, 12.40,  4.3, 14.8, -1.00, 4.40) # main honey-buff dressed limestone tower shaft
    B.box_minmax("nd_stone_pale", 7.80, 12.40, 14.8, 17.8, -1.00, 4.40) # pale upper belfry storey
    # Three bold projecting pale limestone string-courses + dark shadow drip reveals directly underneath!
    for y_sc in (4.30, 8.95, 14.80):
        B.box_minmax("nd_stone_pale", 7.56, 12.64, y_sc - 0.16, y_sc + 0.22, -1.24, 4.64)
        B.box_minmax("nd_stone_soot", 7.70, 12.50, y_sc - 0.68, y_sc - 0.16, -1.10, 4.50)
    B.box_minmax("nd_stone_pale", 7.52, 12.68, 17.4, 18.0, -1.28, 4.68)
    # High-contrast pale rusticated corner quoins stepping boldly up all 4 vertical tower corners!
    for qi in range(12):
        qy0 = 4.6 + qi * 1.04
        long_x = (qi % 2 == 0)
        qx_w = 0.52 if long_x else 0.30
        qz_w = 0.30 if long_x else 0.52
        for cx_q in (7.80, 12.40):
            for cz_q in (-1.00, 4.40):
                B.box_minmax("nd_stone_pale" if qi % 2 == 0 else "nd_stone_soot",
                             cx_q - qx_w * 0.5, cx_q + qx_w * 0.5, qy0, qy0 + 0.52, cz_q - qz_w * 0.5, cz_q + qz_w * 0.5)
    # Recessed medieval slit windows / Gothic lancet loops with stone sills, mullions & hood lintels (ZERO glowing white tubes!)
    for wy0, wy1 in [(5.45, 7.65), (15.35, 16.85)]:
        for oz in (0.65, 2.75):  # East (+X = 12.40) main camera-facing clock-tower wall
            B.box_minmax("glass_dark", 12.36, 12.46, wy0, wy1, oz - 0.24, oz + 0.24)
            B.box_minmax("nd_stone_soot", 12.42, 12.50, wy0, wy1, oz - 0.04, oz + 0.04)  # slender vertical mullion
            B.box_minmax("nd_stone_soot", 12.42, 12.50, 0.5 * (wy0 + wy1) - 0.04, 0.5 * (wy0 + wy1) + 0.04, oz - 0.24, oz + 0.24)
            B.box_minmax("nd_stone_pale", 12.38, 12.62, wy0 - 0.16, wy0 + 0.04, oz - 0.40, oz + 0.40)
            B.box_minmax("nd_stone_pale", 12.38, 12.62, wy1 - 0.02, wy1 + 0.20, oz - 0.40, oz + 0.40)
        for ox in (9.10, 11.10): # South (+Z = 4.40) wall
            B.box_minmax("glass_dark", ox - 0.24, ox + 0.24, wy0, wy1, 4.36, 4.46)
            B.box_minmax("nd_stone_soot", ox - 0.04, ox + 0.04, wy0, wy1, 4.42, 4.50)
            B.box_minmax("nd_stone_soot", ox - 0.24, ox + 0.24, 0.5 * (wy0 + wy1) - 0.04, 0.5 * (wy0 + wy1) + 0.04, 4.42, 4.50)
            B.box_minmax("nd_stone_pale", ox - 0.40, ox + 0.40, wy0 - 0.16, wy0 + 0.04, 4.38, 4.62)
            B.box_minmax("nd_stone_pale", ox - 0.40, ox + 0.40, wy1 - 0.02, wy1 + 0.20, 4.38, 4.62)
    # Deeply articulated Gothic clock-bay stone pilasters (+36 cm relief!), carved limestone relief tablet below clock & corbelled sill cornice!
    # Replaces blank dark slate slab with genuine carved Parisian stonework: coursed stone apron, stepped molded pale frame, recessed dressed-limestone cartouche tablet & carved relief moldings!
    B.box_minmax("nd_stone_mid",  12.34, 12.48, 9.15, 10.58, 0.15, 3.25)
    for y_crs in (9.42, 9.84, 10.26):
        B.box_minmax("nd_stone_soot", 12.44, 12.50, y_crs - 0.03, y_crs + 0.03, 0.18, 3.22)  # crisp ashlar stone-course reveals
    # Bold projecting molded pale limestone architrave frame (+22 cm relief) enclosing a recessed carved stone tablet!
    B.box_minmax("nd_stone_pale", 12.44, 12.66, 9.30, 9.46,  0.46, 2.94)  # lower frame sill molding
    B.box_minmax("nd_stone_pale", 12.44, 12.66, 10.22, 10.38, 0.46, 2.94) # upper frame lintel molding
    B.box_minmax("nd_stone_pale", 12.44, 12.66, 9.46, 10.22, 0.46, 0.64)  # left carved stone jamb
    B.box_minmax("nd_stone_pale", 12.44, 12.66, 9.46, 10.22, 2.76, 2.94)  # right carved stone jamb
    # Deep dark cast-shadow inner reveal directly inside the limestone frame!
    B.box_minmax("nd_stone_soot", 12.48, 12.57, 9.46, 10.22, 0.64, 2.76)
    # Recessed carved limestone Latin inscription plaque (Tour de l'Horloge historic royal motto — ZERO vent-like dark slots!)
    B.box_minmax("stone_limestone", 12.52, 12.60, 9.49, 10.19, 0.67, 2.73)
    B.uv_quad("conciergerie_plaque",
              (12.615, 9.50, 2.72), (12.615, 9.50, 0.68),
              (12.615, 10.18, 0.68), (12.615, 10.18, 2.72),
              out_normal=(1.0, 0.0, 0.0))
    B.box_minmax("gold_gilt", 12.60, 12.65, 10.18, 10.23, 0.64, 2.76)  # slender gilded molding bead under clock sill!
    for cz_c in (0.48, 1.28, 2.12, 2.92):
        B.box_minmax("nd_stone_pale", 12.44, 12.72, 10.36, 10.58, cz_c - 0.13, cz_c + 0.13)  # carved limestone sill corbels!
    B.box_minmax("nd_stone_pale", 12.34, 12.74, 10.56, 10.82, -0.08, 3.48)
    for oz in (0.05, 3.35):
        B.box_minmax("nd_stone_pale", 12.34, 12.76, 9.15, 14.62, oz - 0.22, oz + 0.22)
        B.box_minmax("nd_stone_soot", 12.34, 12.56, 9.15, 14.62, oz - 0.30, oz + 0.30)  # deep vertical shadow reveal!
    for ox in (8.45, 11.75):
        B.box_minmax("nd_stone_pale", ox - 0.22, ox + 0.22, 9.15, 14.62, 4.34, 4.76)
        B.box_minmax("nd_stone_soot", ox - 0.30, ox + 0.30, 9.15, 14.62, 4.34, 4.56)
    # Deeply articulated East hall wall & mid-band directly visible in Shot 06:
    # Dark soot recessed wall backing, bold +38 cm projecting pale pilasters with bases/capitals & recessed Gothic twin-lancet!
    B.box_minmax("nd_stone_pale", 7.62, 11.82, 8.80, 9.16, -4.22, -0.92)
    B.box_minmax("nd_stone_pale", 7.62, 11.86, 11.82, 12.20, -4.24, -0.92)
    B.box_minmax("nd_stone_soot", 11.42, 11.56, 9.16, 11.82, -3.90, -1.10)  # dark recessed weathered bay backing!
    for pz in (-3.76, -1.24):
        B.box_minmax("nd_stone_soot", 11.42, 11.68, 9.16, 11.82, pz - 0.28, pz + 0.28)  # dark flank reveal
        B.box_minmax("nd_stone_pale", 11.44, 11.90, 9.16, 11.82, pz - 0.20, pz + 0.20)  # bold +38 cm projecting pilaster!
        B.box_minmax("nd_stone_pale", 11.44, 11.98, 11.52, 11.82, pz - 0.28, pz + 0.28) # carved pilaster capital!
        B.box_minmax("nd_stone_pale", 11.44, 11.96, 9.16, 9.44, pz - 0.26, pz + 0.26)   # carved pilaster plinth base!
    # Upper mid-band recessed Gothic twin-lancet window with bold pale stone frame, mullion, transom & pointed arch hood!
    B.box_minmax("glass_dark",    11.48, 11.60, 9.52, 11.24, -3.02, -1.98)
    B.box_minmax("nd_stone_pale", 11.54, 11.72, 9.52, 11.30, -2.56, -2.44)
    B.box_minmax("nd_stone_pale", 11.54, 11.72, 10.34, 10.46, -3.02, -1.98)
    B.box_minmax("nd_stone_pale", 11.48, 11.84, 9.34, 9.56, -3.20, -1.80)
    B.arch_ring("nd_stone_pale",  11.66, 11.18, -2.50, 0.44, 0.68, 0.36, axis='x', seg=8, pointed=0.35)
    # Lower East hall mullioned lancet
    B.box_minmax("glass_dark",    11.46, 11.58, 5.4, 7.8, -2.82, -2.28)
    B.box_minmax("nd_stone_soot", 11.52, 11.62, 5.4, 7.8, -2.59, -2.51)
    B.box_minmax("nd_stone_soot", 11.52, 11.62, 6.56, 6.64, -2.82, -2.28)
    B.box_minmax("nd_stone_pale", 11.46, 11.74, 5.24, 5.44, -2.98, -2.12)
    B.box_minmax("nd_stone_pale", 11.46, 11.74, 7.78, 8.00, -2.98, -2.12)

    B.mansard_roof("roof_slate", 7.7, 12.5, -1.1, 4.5, 18.0, 20.8, 21.6, inset_mid=1.4, inset_top=2.0)
    B.cylinder("roof_slate", 10.1, 21.5, 23.6, 1.7, 0.72, 0.06, seg=8)
    # Circular gilded astronomical clock dial on South (+Z) and East (+X) faces
    B.uv_disc("clock_blue", 10.1, 12.4, 4.50, 1.32, axis='z', normal_dir=1, seg=24)
    B.uv_disc("clock_blue", 12.50, 12.4, 1.7, 1.32, axis='x', normal_dir=1, seg=24)
    for seg_i in range(20):
        a0, a1 = 2.0 * math.pi * seg_i / 20, 2.0 * math.pi * (seg_i + 1) / 20
        r = 1.36
        B.strut("gold_gilt", (10.1 + math.cos(a0) * r, 12.4 + math.sin(a0) * r, 4.48),
                             (10.1 + math.cos(a1) * r, 12.4 + math.sin(a1) * r, 4.48), 0.16, 0.24)
        B.strut("gold_gilt", (12.48, 12.4 + math.sin(a0) * r, 1.7 + math.cos(a0) * r),
                             (12.48, 12.4 + math.sin(a1) * r, 1.7 + math.cos(a1) * r), 0.16, 0.24)

    B.finalize_and_export(os.path.join(OUT_DIR, "conciergerie.glb"), "conciergerie")


# ================================================================== 4. MUSEUM-GRADE ARC DE TRIOMPHE DE L'ÉTOILE (1944 PARIS)
def build_arc_de_triomphe():
    """Authentic museum-grade Arc de Triomphe (Chalgrin, 1836):
      - 4 monumental high-relief sculptural pier groups (La Marseillaise, Triumph of 1810, Resistance, Peace)
      - 6 framed classical battle bas-relief panels + winged Victory spandrel reliefs over the Grand Arch
      - Deeply coffered barrel vaults with central rosette bosses in BOTH Grand & Transverse arches + keystones
      - Continuous high-relief frieze wrapping all 4 facades + dentil/modillion projecting cornice
      - Full sculpted Attic story with 30 circular Napoleonic victory shields (boucliers) & sword pilasters + parapet
      - Tomb of the Unknown Soldier bronze memorial slab & eternal flame ring beneath the Grand Vault!
    """
    B = MeshBuilder()
    W, D, AV = 10.2, 5.0, 3.55
    Y_PLINTH, Y_SPRING, Y_ENTAB, Y_ATTIC = 1.55, 8.6, 16.0, 20.6

    # --- 1. MAIN PIERS, STEPPED BASE PLINTHS & TRANSVERSE SIDE ARCHES ---
    for sx in (-1, 1):
        x0, x1 = (AV, W) if sx > 0 else (-W, -AV)
        pm = (x0 + x1) * 0.5
        # Stepped neoclassical base socle + molded plinth cornice
        B.box_minmax("stone_aged",      x0 - 0.52, x1 + 0.52, -0.30, 0.72, -D - 0.52, D + 0.52)
        B.box_minmax("stone_trim",      x0 - 0.36, x1 + 0.36,  0.72, Y_PLINTH, -D - 0.36, D + 0.36)
        B.box_minmax("stone_pale",      x0 - 0.44, x1 + 0.44,  Y_PLINTH - 0.22, Y_PLINTH + 0.14, -D - 0.44, D + 0.44)
        # Main lower pier masonry flanking the open transverse arch (z ∈ [-1.95, +1.95] open!)
        B.box_minmax("stone_limestone", x0, x1, Y_PLINTH, 7.8, -D, -1.95)
        B.box_minmax("stone_limestone", x0, x1, Y_PLINTH, 7.8,  1.95,  D)
        # Upper pier masonry above transverse arch (ends cleanly below spandrel crown -> ZERO coplanar overlap!)
        B.box_minmax("stone_limestone", x0, x1, 7.8, Y_SPRING + AV + 0.62, -D, D)

        # Transverse arch molded voussoir rings on outer (+W / -W) & inner (+AV / -AV) faces + sculpted keystone!
        B.arch_ring("stone_trim", sx * (W + 0.04),  5.85, 0.0, 1.92, 2.52, 0.55, axis='x', seg=14)
        B.arch_ring("stone_trim", sx * (AV - 0.04), 5.85, 0.0, 1.92, 2.42, 0.45, axis='x', seg=14)
        B.box_minmax("stone_pale", sx * W - 0.30, sx * W + 0.42, 7.85, 8.65, -0.42, 0.42)
        # Transverse arch coffered soffit ribs!
        for k in range(1, 7):
            ak = math.pi * k / 7.0
            cz = math.cos(ak) * 1.94
            cy = 5.85 + math.sin(ak) * 1.94
            B.box_minmax("stone_aged", x0 + 0.2, x1 - 0.2, cy - 0.10, cy + 0.12, cz - 0.12, cz + 0.12)
        # Transverse side-facade rectangular battle bas-relief panel above the side arch!
        B.box_minmax("stone_trim", sx * W - 0.15, sx * W + 0.34, 9.75, 12.85, -3.35, 3.35)
        B.box_minmax("arc_relief", sx * W + (0.28 if sx > 0 else -0.44), sx * W + (0.44 if sx > 0 else -0.28), 10.05, 12.55, -3.05, 3.05)

        # --- 4 ICONIC HIGH-RELIEF SCULPTURAL PIER GROUPS (La Marseillaise, Triumph of 1810, Resistance, Peace!) ---
        # Crisp architectural shadow framing + finely modeled classical winged Genius & warrior frieze (ZERO lumpy blobs/sacks!)
        for sz in (-1, 1):
            z_face = sz * D
            # Stepped neoclassical pedestal & cornice ledge supporting the relief group
            B.box_minmax("stone_trim", pm - 2.30, pm + 2.30, Y_PLINTH, 2.48, min(z_face, z_face + sz * 0.88), max(z_face, z_face + sz * 0.88))
            B.box_minmax("stone_pale", pm - 2.44, pm + 2.44, 2.42, 2.74, min(z_face, z_face + sz * 1.02), max(z_face, z_face + sz * 1.02))
            # Architectural dark-recessed shadow niche framed by crisp carved side pilasters & bold pediment lintel!
            B.box_minmax("stone_dark", pm - 2.02, pm + 2.02, 2.74, 7.82, min(z_face, z_face + sz * 0.28), max(z_face, z_face + sz * 0.28))
            for px_f in (pm - 2.18, pm + 2.18):
                B.box_minmax("stone_trim", px_f - 0.18, px_f + 0.18, 2.74, 7.92, min(z_face, z_face + sz * 0.56), max(z_face, z_face + sz * 0.56))
            B.box_minmax("stone_aged", pm - 2.34, pm + 2.34, 7.82, 8.02, min(z_face, z_face + sz * 0.68), max(z_face, z_face + sz * 0.68))
            # Carved high-relief stone stele backing behind the figures for crisp multi-plane shadow depth
            B.box_minmax("stone_aged", pm - 1.72, pm + 1.72, 2.74, 6.20, min(z_face + sz * 0.28, z_face + sz * 0.44), max(z_face + sz * 0.28, z_face + sz * 0.44))

            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored figures: what gameplay measures; drawn over by the pass-1 overlay
            # --- UPPER REGISTER: Winged Genius of Liberty (La Marseillaise) with 5 fanned carved-feather wing blades per side ---
            zc = z_face + sz * 0.64
            # Slender draped classical torso, cinched waist, sculpted shoulders & crested Phrygian helmet head
            B.cylinder("stone_pale", pm, 5.10, 5.95, zc, 0.24, 0.34, seg=10)      # flowing lower tunic
            B.cylinder("stone_pale", pm, 5.95, 6.82, zc + sz * 0.04, 0.30, 0.22, seg=10)  # sculpted chest & shoulders
            B.box_minmax("stone_trim", pm - 0.42, pm + 0.42, 6.55, 6.86, min(zc - sz * 0.06, zc + sz * 0.16), max(zc - sz * 0.06, zc + sz * 0.16))
            B.cylinder("stone_pale", pm, 6.86, 7.34, zc + sz * 0.08, 0.17, 0.18, seg=10)  # sculpted head
            B.box_minmax("stone_trim", pm - 0.10, pm + 0.10, 7.28, 7.64, min(zc - sz * 0.08, zc + sz * 0.22), max(zc - sz * 0.08, zc + sz * 0.22))  # helmet crest
            # 5 distinct slender fanned wing feathers sweeping left & right with shadow separation!
            for side in (-1, 1):
                for fk, (ang_y, len_x, tip_y, thk) in enumerate([
                    (6.72, 1.88, 7.66, 0.13),
                    (6.54, 1.72, 7.26, 0.12),
                    (6.36, 1.50, 6.86, 0.11),
                    (6.18, 1.24, 6.46, 0.10),
                    (6.02, 0.96, 6.10, 0.09),
                ]):
                    z_wing = z_face + sz * (0.48 + (0.06 if fk % 2 == 0 else 0.0))
                    B.strut("stone_pale" if fk % 2 == 0 else "stone_trim",
                            (pm + side * 0.24, ang_y, zc - sz * 0.06),
                            (pm + side * len_x, tip_y, z_wing), thk, thk * 1.35)
            # Outstretched right sword arm & raised left standard/laurel arm
            B.strut("stone_pale", (pm + 0.32, 6.66, zc + sz * 0.06), (pm + 1.12, 7.28, zc + sz * 0.18), 0.10)
            B.strut("stone_trim", (pm + 1.12, 7.28, zc + sz * 0.18), (pm + 1.56, 7.72, zc + sz * 0.22), 0.055)  # raised sword blade
            B.strut("stone_pale", (pm - 0.32, 6.64, zc + sz * 0.06), (pm - 1.04, 7.10, zc + sz * 0.16), 0.10)

            # --- LOWER REGISTER: 5 sculpted classical warriors/citizens with separated legs, cloaks, shields & vertical spears ---
            warrior_specs = [
                (-1.52, 2.15, 0.56, -0.10),
                (-0.78, 2.38, 0.72,  0.05),
                ( 0.00, 2.48, 0.78,  0.00),
                ( 0.78, 2.36, 0.72, -0.05),
                ( 1.52, 2.12, 0.56,  0.10),
            ]
            for wx, wh, z_off, lean in warrior_specs:
                zf = z_face + sz * z_off
                # Two cleanly separated legs / greaves
                for ls in (-0.11, 0.11):
                    B.cylinder("stone_trim", pm + wx + ls, 2.74, 2.74 + wh * 0.42, zf, 0.075, 0.065, seg=7)
                # Sculpted cuirass / draped classical tunic & shoulder mantle
                B.cylinder("stone_pale", pm + wx, 2.74 + wh * 0.36, 2.74 + wh * 0.80, zf + sz * 0.04, 0.21, 0.17, seg=8)
                B.box_minmax("stone_trim", pm + wx - 0.26, pm + wx + 0.26, 2.74 + wh * 0.66, 2.74 + wh * 0.80,
                             min(zf - sz * 0.06, zf + sz * 0.14), max(zf - sz * 0.06, zf + sz * 0.14))
                # Distinct sculpted head & classical helmet
                B.cylinder("stone_pale", pm + wx + lean, 2.74 + wh * 0.82, 2.74 + wh, zf + sz * 0.06, 0.13, 0.12, seg=8)
                # Diagonal carved draped cloak fold catching side-sun highlight
                B.strut("stone_pale", (pm + wx - 0.16, 2.74 + wh * 0.74, zf + sz * 0.10),
                        (pm + wx + 0.18, 2.74 + wh * 0.34, zf + sz * 0.12), 0.085)
            # Crisp carved round Roman buckler shields & crossed vertical spears framing the warrior group!
            for sx_sh, sy_sh in [(-1.12, 3.82), (1.10, 3.88)]:
                z_sh = z_face + sz * 0.86
                B.box_minmax("stone_pale", pm + sx_sh - 0.34, pm + sx_sh + 0.34, sy_sh - 0.38, sy_sh + 0.38,
                             min(z_sh - sz * 0.08, z_sh + sz * 0.08), max(z_sh - sz * 0.08, z_sh + sz * 0.08))
                B.box_minmax("stone_aged", pm + sx_sh - 0.14, pm + sx_sh + 0.14, sy_sh - 0.14, sy_sh + 0.14,
                             min(z_sh + sz * 0.04, z_sh + sz * 0.14), max(z_sh + sz * 0.04, z_sh + sz * 0.14))
            # Tall carved classical spears / legionary standards slicing cleanly across the dark niche
            for sp_x in (-1.22, -0.42, 0.44, 1.24):
                B.strut("stone_pale", (pm + sp_x, 2.85, z_face + sz * 0.56), (pm + sp_x * 1.06, 6.05, z_face + sz * 0.52), 0.048)

            B.mat_suffix = PASS1_NEW
            # --- UPPER REGISTER: Winged Genius of Liberty (La Marseillaise) with 5 fanned carved-feather wing blades per side ---
            # (art pass 1: the figures are sculpted - lathe-turned draped bodies, round heads and helmets, tapered limbs,
            # curved feathers, round shields with bosses - instead of stacked cylinders and boxes; same composition, size
            # and placement)
            zc = z_face + sz * 0.64
            # flowing draped gown flaring to the hem, cinched waist, full chest & shoulders
            B.lathe_profile("stone_pale", [(5.08, 0.36), (5.30, 0.31), (5.62, 0.26), (5.92, 0.22), (6.20, 0.26), (6.50, 0.30),
                                           (6.70, 0.29), (6.82, 0.14), (6.86, 0.10)], seg=10, cx=pm, cz=zc + sz * 0.02)
            B.sphere("stone_pale", pm - 0.24, 6.62, zc + sz * 0.04, 0.12, seg=6, rings=4)     # shoulders
            B.sphere("stone_pale", pm + 0.24, 6.62, zc + sz * 0.04, 0.12, seg=6, rings=4)
            B.limb("stone_pale", (pm, 6.80, zc + sz * 0.05), (pm, 6.96, zc + sz * 0.07), 0.085, 0.075, seg=10)   # neck
            B.sphere("stone_pale", pm, 7.08, zc + sz * 0.09, 0.15, seg=9, rings=6, sy=1.12)   # head, shouting
            # crested Phrygian helmet: a domed cap pulled forward with a sweeping crest
            B.sphere("stone_trim", pm, 7.16, zc + sz * 0.07, 0.165, seg=9, rings=5, sy=0.78)
            B.limb("stone_trim", (pm, 7.26, zc - sz * 0.10), (pm, 7.42, zc + sz * 0.10), 0.05, 0.035, seg=5)
            B.limb("stone_trim", (pm, 7.42, zc + sz * 0.10), (pm, 7.58, zc + sz * 0.22), 0.035, 0.02, seg=5)
            # drapery folds falling from the waist (tapered ridges on the gown)
            for fx_off in (-0.18, -0.06, 0.07, 0.19):
                B.limb("stone_trim", (pm + fx_off * 0.8, 5.92, zc + sz * 0.20), (pm + fx_off * 1.5, 5.14, zc + sz * 0.33), 0.035, 0.055, seg=5)
            # 5 curved fanned wing feathers per side: root -> raised mid -> tip, tapering
            for side in (-1, 1):
                for fk, (ang_y, len_x, tip_y, thk) in enumerate([
                    (6.72, 1.88, 7.66, 0.13),
                    (6.54, 1.72, 7.26, 0.12),
                    (6.36, 1.50, 6.86, 0.11),
                    (6.18, 1.24, 6.46, 0.10),
                    (6.02, 0.96, 6.10, 0.09),
                ]):
                    z_wing = z_face + sz * (0.48 + (0.06 if fk % 2 == 0 else 0.0))
                    root = (pm + side * 0.24, ang_y, zc - sz * 0.06)
                    tip = (pm + side * len_x, tip_y, z_wing)
                    mid = ((root[0] + tip[0]) * 0.5, (root[1] + tip[1]) * 0.5 + 0.16, (root[2] + tip[2]) * 0.5)
                    mat_f = "stone_pale" if fk % 2 == 0 else "stone_trim"
                    B.strut(mat_f, root, mid, thk, thk * 1.35)
                    B.strut(mat_f, mid, tip, thk * 0.72, thk * 0.95)
            # Outstretched right sword arm & raised left standard/laurel arm (tapered, with hands)
            B.limb("stone_pale", (pm + 0.28, 6.62, zc + sz * 0.06), (pm + 0.74, 6.98, zc + sz * 0.12), 0.075, 0.06, seg=5)
            B.limb("stone_pale", (pm + 0.74, 6.98, zc + sz * 0.12), (pm + 1.10, 7.26, zc + sz * 0.18), 0.06, 0.05, seg=5)
            B.sphere("stone_pale", pm + 1.12, 7.28, zc + sz * 0.18, 0.06, seg=6, rings=4)
            B.strut("stone_trim", (pm + 1.12, 7.28, zc + sz * 0.18), (pm + 1.56, 7.72, zc + sz * 0.22), 0.055)  # raised sword blade
            B.limb("stone_trim", (pm + 1.04, 7.34, zc + sz * 0.18), (pm + 1.20, 7.20, zc + sz * 0.18), 0.022, 0.022, seg=5)  # cross-guard
            B.limb("stone_pale", (pm - 0.28, 6.60, zc + sz * 0.06), (pm - 0.70, 6.86, zc + sz * 0.12), 0.075, 0.06, seg=5)
            B.limb("stone_pale", (pm - 0.70, 6.86, zc + sz * 0.12), (pm - 1.04, 7.10, zc + sz * 0.16), 0.06, 0.05, seg=5)
            B.sphere("stone_pale", pm - 1.06, 7.12, zc + sz * 0.16, 0.06, seg=6, rings=4)

            # --- LOWER REGISTER: 5 sculpted classical warriors/citizens with separated legs, cloaks, shields & vertical spears ---
            warrior_specs = [
                (-1.52, 2.15, 0.56, -0.10),
                (-0.78, 2.38, 0.72,  0.05),
                ( 0.00, 2.48, 0.78,  0.00),
                ( 0.78, 2.36, 0.72, -0.05),
                ( 1.52, 2.12, 0.56,  0.10),
            ]
            for wi, (wx, wh, z_off, lean) in enumerate(warrior_specs):
                zf = z_face + sz * z_off
                x0w, y0 = pm + wx, 2.74
                stride = 0.06 if wi % 2 == 0 else -0.06
                # striding legs: thigh + shin tapered, knee slightly forward, sandalled foot
                for ls in (-1, 1):
                    hip = (x0w + ls * 0.085, y0 + wh * 0.46, zf + sz * 0.02)
                    knee = (x0w + ls * (0.10 + stride * ls), y0 + wh * 0.25, zf + sz * 0.07)
                    foot = (x0w + ls * (0.13 + stride * ls * 1.6), y0 + 0.04, zf + sz * 0.04)
                    B.limb("stone_trim", hip, knee, 0.085, 0.065, seg=5)
                    B.limb("stone_trim", knee, foot, 0.062, 0.045, seg=5)
                    B.sphere("stone_trim", foot[0], y0 + 0.04, foot[2] + sz * 0.05, 0.055, seg=6, rings=4, sz=1.6, sy=0.6)
                # pleated tunic skirt (pteruges) + cuirass: waist in, chest out, shoulders
                B.lathe_profile("stone_pale", [(y0 + wh * 0.36, 0.20), (y0 + wh * 0.46, 0.175), (y0 + wh * 0.54, 0.15),
                                               (y0 + wh * 0.66, 0.18), (y0 + wh * 0.75, 0.19), (y0 + wh * 0.80, 0.11)],
                                seg=8, cx=x0w, cz=zf + sz * 0.04)
                for ls in (-1, 1):
                    B.sphere("stone_pale", x0w + ls * 0.17, y0 + wh * 0.76, zf + sz * 0.04, 0.075, seg=6, rings=4)
                # cloak draped from the shoulders behind the body
                B.limb("stone_trim", (x0w - 0.18, y0 + wh * 0.78, zf - sz * 0.03), (x0w - 0.24, y0 + wh * 0.34, zf - sz * 0.01), 0.07, 0.12, seg=5)
                B.limb("stone_trim", (x0w + 0.18, y0 + wh * 0.78, zf - sz * 0.03), (x0w + 0.26, y0 + wh * 0.38, zf - sz * 0.01), 0.07, 0.11, seg=5)
                # head with a crested classical helmet
                hx, hy, hz = x0w + lean, y0 + wh * 0.89, zf + sz * 0.06
                B.limb("stone_pale", (x0w + lean * 0.5, y0 + wh * 0.80, hz), (hx, y0 + wh * 0.85, hz), 0.05, 0.045, seg=5)
                B.sphere("stone_pale", hx, hy, hz, 0.095, seg=6, rings=4, sy=1.12)
                B.sphere("stone_trim", hx, hy + 0.04, hz - sz * 0.01, 0.105, seg=6, rings=4, sy=0.72)
                B.limb("stone_trim", (hx, hy + 0.10, hz - sz * 0.10), (hx, hy + 0.15, hz + sz * 0.06), 0.03, 0.02, seg=5)
                # spear arm raised, shield arm lowered
                sh_r = (x0w + 0.17, y0 + wh * 0.76, zf + sz * 0.05)
                el_r = (x0w + 0.26, y0 + wh * 0.62, zf + sz * 0.10)
                B.limb("stone_pale", sh_r, el_r, 0.05, 0.042, seg=5)
                B.limb("stone_pale", el_r, (x0w + 0.30, y0 + wh * 0.70, zf + sz * 0.16), 0.042, 0.036, seg=5)
                B.sphere("stone_pale", x0w + 0.30, y0 + wh * 0.70, zf + sz * 0.17, 0.04, seg=5, rings=4)
                sh_l = (x0w - 0.17, y0 + wh * 0.76, zf + sz * 0.05)
                B.limb("stone_pale", sh_l, (x0w - 0.24, y0 + wh * 0.58, zf + sz * 0.10), 0.05, 0.04, seg=5)
            # Round Roman buckler shields with bosses & tall spears with leaf heads framing the warrior group
            for sx_sh, sy_sh in [(-1.12, 3.82), (1.10, 3.88)]:
                z_sh = z_face + sz * 0.86
                B.disc("stone_pale", pm + sx_sh, sy_sh, z_sh, 0.37, 0.14, axis='z', seg=12)
                B.disc("stone_trim", pm + sx_sh, sy_sh, z_sh + sz * 0.075, 0.30, 0.03, axis='z', seg=12)
                B.sphere("stone_aged", pm + sx_sh, sy_sh, z_sh + sz * 0.09, 0.12, seg=6, rings=4, sz=0.7)
            for sp_x in (-1.22, -0.42, 0.44, 1.24):
                top = (pm + sp_x * 1.06, 6.05, z_face + sz * 0.52)
                B.strut("stone_pale", (pm + sp_x, 2.85, z_face + sz * 0.56), top, 0.048)
                B.limb("stone_pale", top, (top[0], top[1] + 0.30, top[2]), 0.06, 0.006, seg=5)

            B.mat_suffix = ''
            # Framed deeply recessed rectangular battle bas-relief panel ABOVE the impost cornice (Funerals of Marceau, Battle of Aboukir, etc.)!
            B.box_minmax("stone_trim", pm - 2.38, pm + 2.38, 9.68, 12.92, min(z_face, z_face + sz * 0.46), max(z_face, z_face + sz * 0.46))
            B.box_minmax("stone_dark", pm - 2.04, pm + 2.04, 9.98, 12.60, min(z_face + sz * 0.36, z_face + sz * 0.50), max(z_face + sz * 0.36, z_face + sz * 0.50))
            # Sculpted 3D bas-relief classical battle figures & standards projecting boldly out of the dark recessed niche (readable even from 19 top-down!)
            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored figures: what gameplay measures; drawn over by the pass-1 overlay
            for fi, fx in enumerate((-1.52, -0.92, -0.32, 0.30, 0.90, 1.50)):
                fh = 1.95 if fi in (2, 3) else 1.72
                fz = z_face + sz * (0.58 if fi % 2 == 0 else 0.52)
                B.cylinder("stone_pale", pm + fx, 10.08, 10.08 + fh * 0.72, fz, 0.20, 0.15, seg=7)
                B.cylinder("stone_pale", pm + fx, 10.08 + fh * 0.74, 10.08 + fh, fz + sz * 0.04, 0.13, 0.10, seg=7)
                B.strut("stone_statue", (pm + fx - 0.14, 10.08 + fh * 0.68, fz + sz * 0.05),
                        (pm + fx + 0.18, 10.08 + fh * 0.36, fz + sz * 0.07), 0.07)
            B.mat_suffix = PASS1_NEW
            for fi, fx in enumerate((-1.52, -0.92, -0.32, 0.30, 0.90, 1.50)):
                fh = 1.95 if fi in (2, 3) else 1.72
                fz = z_face + sz * (0.58 if fi % 2 == 0 else 0.52)
                yb = 10.08
                # (art pass 1) draped body turned on a lathe, legs apart, round head, raised arm with a sword or standard
                for ls in (-1, 1):
                    B.limb("stone_pale", (pm + fx + ls * 0.07, yb + fh * 0.42, fz), (pm + fx + ls * 0.15, yb + 0.02, fz + sz * 0.03), 0.07, 0.05, seg=5)
                B.lathe_profile("stone_pale", [(yb + fh * 0.30, 0.19), (yb + fh * 0.45, 0.15), (yb + fh * 0.62, 0.17),
                                               (yb + fh * 0.72, 0.16), (yb + fh * 0.76, 0.08)], seg=7, cx=pm + fx, cz=fz)
                B.sphere("stone_pale", pm + fx, yb + fh * 0.84, fz + sz * 0.04, 0.11, seg=7, rings=5, sy=1.12)
                arm_up = 1 if fi % 2 == 0 else -1
                hand = (pm + fx + arm_up * 0.30, yb + fh * 0.98, fz + sz * 0.08)
                B.limb("stone_statue", (pm + fx + arm_up * 0.14, yb + fh * 0.70, fz + sz * 0.05), hand, 0.05, 0.04, seg=5)
                B.limb("stone_statue", hand, (hand[0] + arm_up * 0.10, hand[1] + 0.32, hand[2]), 0.025, 0.012, seg=5)
                B.limb("stone_statue", (pm + fx - arm_up * 0.14, yb + fh * 0.68, fz + sz * 0.05),
                       (pm + fx - arm_up * 0.04, yb + fh * 0.36, fz + sz * 0.07), 0.05, 0.04, seg=7)
            B.mat_suffix = ''

    # --- 2. BOLD IMPOST CORNICE WRAPPING BOTH PIERS + INSCRIBED VICTORY INNER WALLS ---
    for sx in (-1, 1):
        x0, x1 = (AV - 0.32, W + 0.55) if sx > 0 else (-W - 0.55, -AV + 0.32)
        B.box_minmax("stone_aged", x0, x1, Y_SPRING - 0.52, Y_SPRING - 0.15, -D - 0.42, D + 0.42)
        B.box_minmax("stone_trim", x0 - 0.12, x1 + 0.12, Y_SPRING - 0.15, Y_SPRING + 0.42, -D - 0.58, D + 0.58)
        # Carved inner pier victory inscription tablet facing into the Grand Vault
        ix = sx * (AV - 0.04)
        B.box_minmax("arc_relief", ix - 0.08, ix + 0.08, 3.0, 7.6, -D + 0.8, -2.2)
        B.box_minmax("arc_relief", ix - 0.08, ix + 0.08, 3.0, 7.6,  2.2,  D - 0.8)

    # --- 3. GRAND CENTRAL ARCH WITH DEEPLY COFFERED BARREL VAULT, ROSETTES, ARCHIVOLT & KEYSTONE ---
    B.arch_ring("stone_trim", 0.0, Y_SPRING, 0.0, AV, AV + 1.05, D * 2.08, axis='z', seg=22)
    # Molded front & back archivolt rings + oversized sculpted keystone crowning the Grand Arch!
    for sz in (-1, 1):
        B.arch_ring("stone_pale", 0.0, Y_SPRING, sz * (D + 0.18), AV + 0.10, AV + 0.92, 0.42, axis='z', seg=22)
        B.box_minmax("stone_pale", -0.58, 0.58, Y_SPRING + AV - 0.10, Y_SPRING + AV + 1.38, sz * D - 0.25, sz * D + 0.55)
        # Winged Victory spandrel bas-relief figures flanking the upper curves of the Grand Arch!
        B.mat_suffix = PASS1_OLD   # (art pass 1) the authored figures: what gameplay measures; drawn over by the pass-1 overlay
        for sx in (-1, 1):
            B.strut("stone_statue", (sx * 2.55, Y_SPRING + 2.85, sz * (D + 0.22)), (sx * 4.15, Y_SPRING + 4.05, sz * (D + 0.22)), 0.45, 0.55)
            B.cylinder("stone_statue", sx * 3.15, Y_SPRING + 3.05, Y_SPRING + 3.85, sz * (D + 0.26), 0.32, 0.24, seg=8)
        B.mat_suffix = PASS1_NEW
        for sx in (-1, 1):
            # (art pass 1) reclining Fame: tapered draped body along the arch, head, trumpet arm and a fanned wing
            zv = sz * (D + 0.22)
            B.limb("stone_statue", (sx * 2.55, Y_SPRING + 2.85, zv), (sx * 3.55, Y_SPRING + 3.60, zv), 0.30, 0.24, seg=10)
            B.limb("stone_statue", (sx * 3.55, Y_SPRING + 3.60, zv), (sx * 4.15, Y_SPRING + 4.05, zv), 0.24, 0.16, seg=10)
            B.sphere("stone_statue", sx * 2.38, Y_SPRING + 3.20, sz * (D + 0.28), 0.19, seg=6, rings=4, sy=1.1)
            B.limb("stone_statue", (sx * 2.60, Y_SPRING + 3.05, sz * (D + 0.34)), (sx * 1.95, Y_SPRING + 3.55, sz * (D + 0.40)), 0.08, 0.06, seg=5)
            B.limb("stone_statue", (sx * 1.95, Y_SPRING + 3.55, sz * (D + 0.40)), (sx * 1.45, Y_SPRING + 3.75, sz * (D + 0.42)), 0.03, 0.09, seg=5)  # trumpet
            for wk, (wl, wy) in enumerate([(1.30, 1.15), (1.10, 1.30), (0.85, 1.40)]):
                B.limb("stone_statue", (sx * 2.90, Y_SPRING + 3.30, sz * (D + 0.18)), (sx * (2.90 + wl * 0.55), Y_SPRING + 3.30 + wy, sz * (D + 0.20)),
                       0.10 - wk * 0.015, 0.025, seg=6)
        B.mat_suffix = ''
    # Deeply recessed coffered barrel vault ribs & carved rosette bosses inside the Grand Vault!
    for k in range(1, 11):
        ak = math.pi * k / 11.0
        cx, cy = math.cos(ak) * (AV + 0.04), Y_SPRING + math.sin(ak) * (AV + 0.04)
        B.box_minmax("stone_aged", cx - 0.14, cx + 0.14, cy - 0.14, cy + 0.14, -D + 0.35, D - 0.35)
        for rz in (-3.2, -1.1, 1.1, 3.2):
            B.box_minmax("stone_pale", cx - 0.18, cx + 0.18, cy - 0.18, cy + 0.18, rz - 0.22, rz + 0.22)
    for rz in (-4.2, -2.1, 0.0, 2.1, 4.2):
        B.arch_ring("stone_aged", 0.0, Y_SPRING, rz, AV - 0.06, AV + 0.16, 0.34, axis='z', seg=18)

    # Spandrel masonry infill cleanly above the Grand Arch (inset 30 mm in Z & capped cleanly below entablature -> ZERO stone_limestone Z-fight!)
    for k in range(20):
        a0, a1 = math.pi * k / 20.0, math.pi * (k + 1) / 20.0
        x0, x1 = math.cos(a0) * (AV + 0.80), math.cos(a1) * (AV + 0.80)
        yb = Y_SPRING + min(math.sin(a0), math.sin(a1)) * (AV + 0.80)
        if yb < Y_SPRING + AV + 0.60:
            B.box_minmax("stone_limestone", min(x0, x1) - 0.04, max(x0, x1) + 0.04, yb, Y_SPRING + AV + 0.62, -D + 0.03, D - 0.03)
    B.box_minmax("stone_limestone", -W, W, Y_SPRING + AV + 0.62, Y_ENTAB, -D, D)

    # --- 4. CONTINUOUS SCULPTED CLASSICAL FRIEZE + MODILLION DENTIL CORNICE ---
    B.box_minmax("stone_trim",  -W - 0.32, W + 0.32, Y_ENTAB - 0.45, Y_ENTAB, -D - 0.32, D + 0.32)
    # Continuous high-relief figure frieze wrapping all 4 facades!
    B.box_minmax("arc_frieze",  -W - 0.22, W + 0.22, Y_ENTAB, Y_ENTAB + 1.35, -D - 0.22, D + 0.22)
    # Sculpted stone modillion corbel brackets supporting the boldly projecting main cornice!
    for i in range(17):
        mx = -W + 0.45 + (2.0 * W - 0.90) * i / 16.0
        for sz in (-1, 1):
            B.box_minmax("stone_aged", mx - 0.16, mx + 0.16, Y_ENTAB + 1.28, Y_ENTAB + 1.72, sz * (D + 0.10), sz * (D + 0.96))
    for i in range(9):
        mz = -D + 0.45 + (2.0 * D - 0.90) * i / 8.0
        for sx in (-1, 1):
            B.box_minmax("stone_aged", sx * (W + 0.10), sx * (W + 0.96), Y_ENTAB + 1.28, Y_ENTAB + 1.72, mz - 0.16, mz + 0.16)
    B.box_minmax("stone_trim",  -W - 1.12, W + 1.12, Y_ENTAB + 1.65, Y_ENTAB + 2.28, -D - 1.12, D + 1.12)
    B.box_minmax("stone_pale",  -W - 0.92, W + 0.92, Y_ENTAB + 2.24, Y_ENTAB + 2.52, -D - 0.92, D + 0.92)

    # --- 5. FULL SCULPTED ATTIC STORY WITH 30 CIRCULAR VICTORY SHIELDS ("BOUCLIERS") & SWORD PILASTERS ---
    y_at0 = Y_ENTAB + 2.48
    y_at1 = Y_ATTIC + 0.55
    B.box_minmax("stone_limestone", -W - 0.08, W + 0.08, y_at0, y_at1, -D - 0.08, D + 0.08)
    # 11 sculpted circular shields + intervening sword pilasters on BOTH front & back faces!
    for i in range(11):
        sx_s = -W + 1.05 + (2.0 * W - 2.10) * i / 10.0
        for sz in (-1, 1):
            B.box_minmax("stone_aged", sx_s - 0.58, sx_s + 0.58, y_at0 + 0.25, y_at1 - 0.25, sz * (D + 0.04), sz * (D + 0.22))
            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored figures: what gameplay measures; drawn over by the pass-1 overlay
            # Sculpted circular victory shield (bouclier)
            B.box_minmax("stone_statue", sx_s - 0.46, sx_s + 0.46, y_at0 + 0.48, y_at1 - 0.48, sz * (D + 0.16), sz * (D + 0.36))
            B.box_minmax("stone_trim",   sx_s - 0.24, sx_s + 0.24, y_at0 + 0.72, y_at1 - 0.72, sz * (D + 0.30), sz * (D + 0.42))
            B.mat_suffix = PASS1_NEW
            # Sculpted circular victory shield (bouclier) with a raised rim ring and a boss (art pass 1: were square boxes)
            ycs = (y_at0 + y_at1) * 0.5
            rsh = min(0.46, (y_at1 - y_at0) * 0.5 - 0.40)
            B.disc("stone_statue", sx_s, ycs, sz * (D + 0.26), rsh, 0.20, axis='z', seg=14)
            B.disc("stone_trim",   sx_s, ycs, sz * (D + 0.37), rsh * 0.78, 0.03, axis='z', seg=14)
            B.sphere("stone_trim", sx_s, ycs, sz * (D + 0.38), rsh * 0.42, seg=6, rings=4, sz=0.55)
            B.mat_suffix = ''
            if i < 10:
                px = sx_s + (2.0 * W - 2.10) / 20.0
                B.box_minmax("stone_trim", px - 0.14, px + 0.14, y_at0 + 0.12, y_at1 - 0.12, sz * (D + 0.06), sz * (D + 0.28))
    # 4 sculpted shields on each side face (total = 11+11+4+4 = 30 exact Napoleonic shields!)
    for i in range(4):
        sz_s = -D + 1.15 + (2.0 * D - 2.30) * i / 3.0
        for sx in (-1, 1):
            B.box_minmax("stone_aged",   sx * (W + 0.04), sx * (W + 0.22), y_at0 + 0.25, y_at1 - 0.25, sz_s - 0.58, sz_s + 0.58)
            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored figures: what gameplay measures; drawn over by the pass-1 overlay
            B.box_minmax("stone_statue", sx * (W + 0.16), sx * (W + 0.36), y_at0 + 0.48, y_at1 - 0.48, sz_s - 0.46, sz_s + 0.46)
            B.mat_suffix = PASS1_NEW
            ycs = (y_at0 + y_at1) * 0.5
            rsh = min(0.46, (y_at1 - y_at0) * 0.5 - 0.40)
            B.disc("stone_statue", sx * (W + 0.26), ycs, sz_s, rsh, 0.20, axis='x', seg=14)
            B.disc("stone_trim",   sx * (W + 0.37), ycs, sz_s, rsh * 0.78, 0.03, axis='x', seg=14)
            B.sphere("stone_trim", sx * (W + 0.38), ycs, sz_s, rsh * 0.42, seg=6, rings=4, sx=0.55)
            B.mat_suffix = ''
    # Stepped Attic cornice + REAL PARISIAN ARC DE TRIOMPHE VIEWING TERRACE:
    #   - Full 3D carved stone balustraded parapet (base plinth + 60 individual sculpted balusters + corner/mid piers + pale coping rail)
    #   - Fully exposed explicit-UV carved Lutetian limestone flagstone viewing deck ("arc_terrace") with bold varied stone slabs & recessed joints
    #   - Raised central panoramic observatory platform (explicit-UV flagstones!) + circular brass & stone Orientation Table ("Table d'Orientation")
    #   - Twin pedimented classical stair-access pavilions with arched doors & copper-framed skylights
    #   - Perimeter wrought-iron viewing safety railing mounted on real vertical stanchion posts!
    B.box_minmax("stone_trim", -W - 0.58, W + 0.58, y_at1, y_at1 + 0.65, -D - 0.58, D + 0.58)
    y_pb = y_at1 + 0.65
    y_pt = y_at1 + 1.52
    # Lower balustrade base plinth running cleanly around all 4 sides
    B.box_minmax("stone_aged", -W - 0.26, W + 0.26, y_pb, y_pb + 0.28, -D - 0.26, -D + 0.54)
    B.box_minmax("stone_aged", -W - 0.26, W + 0.26, y_pb, y_pb + 0.28,  D - 0.54,  D + 0.26)
    B.box_minmax("stone_aged", -W - 0.26, -W + 0.54, y_pb, y_pb + 0.28, -D + 0.54, D - 0.54)
    B.box_minmax("stone_aged",  W - 0.54,  W + 0.26, y_pb, y_pb + 0.28, -D + 0.54, D - 0.54)
    # Continuous overhanging pale limestone balustrade coping rail on all 4 sides
    B.box_minmax("stone_pale", -W - 0.32, W + 0.32, y_pt - 0.16, y_pt + 0.04, -D - 0.32, -D + 0.60)
    B.box_minmax("stone_pale", -W - 0.32, W + 0.32, y_pt - 0.16, y_pt + 0.04,  D - 0.60,  D + 0.32)
    B.box_minmax("stone_pale", -W - 0.32, -W + 0.60, y_pt - 0.16, y_pt + 0.04, -D + 0.60, D - 0.60)
    B.box_minmax("stone_pale",  W - 0.60,  W + 0.32, y_pt - 0.16, y_pt + 0.04, -D + 0.60, D - 0.60)
    # 3D Carved Stone Balustrade Piers & Individual Sculpted Balusters on front/back (18 per long side) & ends (8 per short side)!
    for sz in (-D + 0.14, D - 0.14):
        for px in (-W + 0.14, -W * 0.5, 0.0, W * 0.5, W - 0.14):
            B.box_minmax("stone_trim", px - 0.42, px + 0.42, y_pb + 0.22, y_pt + 0.16, sz - 0.42, sz + 0.42)
            B.box_minmax("stone_pale", px - 0.48, px + 0.48, y_pt + 0.14, y_pt + 0.26, sz - 0.48, sz + 0.48)
        for bi in range(20):
            bx = -W + 0.85 + (2.0 * W - 1.70) * bi / 19.0
            if min(abs(bx - p) for p in (-W + 0.14, -W * 0.5, 0.0, W * 0.5, W - 0.14)) < 0.55:
                continue
            B.cylinder("stone_pale", bx, y_pb + 0.26, y_pt - 0.14, sz, 0.13, 0.11, seg=8)
            B.cylinder("stone_trim", bx, y_pb + 0.42, y_pb + 0.64, sz, 0.16, 0.14, seg=8)
    for sx in (-W + 0.14, W - 0.14):
        B.box_minmax("stone_trim", sx - 0.42, sx + 0.42, y_pb + 0.22, y_pt + 0.16, -0.42, 0.42)
        B.box_minmax("stone_pale", sx - 0.48, sx + 0.48, y_pt + 0.14, y_pt + 0.26, -0.48, 0.48)
        for bi in range(10):
            bz = -D + 0.85 + (2.0 * D - 1.70) * bi / 9.0
            if abs(bz) < 0.55:
                continue
            B.cylinder("stone_pale", sx, y_pb + 0.26, y_pt - 0.14, bz, 0.13, 0.11, seg=8)
            B.cylinder("stone_trim", sx, y_pb + 0.42, y_pb + 0.64, bz, 0.16, 0.14, seg=8)

    # Helper to add an explicit-UV carved limestone flagstone deck quad (+Y up)
    def add_arc_terrace_quad(qx0, qx1, qz0, qz1, qy, u0=0.0, u1=1.0, v0=0.0, v1=1.0):
        bm_t = B._bm("arc_terrace")
        uv_t = bm_t.loops.layers.uv.verify()
        tv0 = bm_t.verts.new(B.p(qx0, qy, qz0))
        tv1 = bm_t.verts.new(B.p(qx1, qy, qz0))
        tv2 = bm_t.verts.new(B.p(qx1, qy, qz1))
        tv3 = bm_t.verts.new(B.p(qx0, qy, qz1))
        try:
            ft = bm_t.faces.new((tv0, tv3, tv2, tv1))
            for lp, uv in zip(ft.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                lp[uv_t].uv = uv
            B.explicit_uv_faces.add(("arc_terrace", ft))
        except ValueError:
            pass

    # Main full-width carved Lutetian flagstone perimeter terrace promenade (y_at1 + 0.72)
    ty_deck = y_at1 + 0.72
    add_arc_terrace_quad(-W + 0.50, W - 0.50, -D + 0.50, D - 0.50, ty_deck, 0.0, 1.0, 0.0, 1.0)
    # Raised 2-stepped inner panoramic observatory platform with carved stone step risers & explicit-UV flagstone top (NO flat covering box!)
    ty_mid = ty_deck + 0.28
    B.box_minmax("stone_pale", -W + 2.15, W - 2.15, ty_deck - 0.02, ty_mid - 0.02, -D + 1.80, D - 1.80)
    add_arc_terrace_quad(-W + 2.22, W - 2.22, -D + 1.88, D - 1.88, ty_mid, 0.14, 0.86, 0.18, 0.82)
    # Recessed bronze drainage channels flanking the raised central observatory deck
    for sz in (-D + 1.56, D - 1.56):
        B.box_minmax("stone_dark", -W + 1.70, W - 1.70, ty_deck - 0.02, ty_deck + 0.03, sz - 0.12, sz + 0.12)
    # Twin classical pedimented stair-access observatory kiosks (with arched doorway, copper-framed glazed skylight & cornice!)
    for sx in (-4.6, 4.6):
        B.box_minmax("stone_limestone", sx - 1.25, sx + 1.25, ty_mid - 0.02, ty_mid + 0.92, -1.10, 1.10)
        B.box_minmax("stone_pale",      sx - 1.40, sx + 1.40, ty_mid + 0.90, ty_mid + 1.12, -1.24, 1.24)
        B.box_minmax("roof_lead_trim",  sx - 1.05, sx + 1.05, ty_mid + 1.10, ty_mid + 1.32, -0.88, 0.88)
        B.box_minmax("glass_dormer",    sx - 0.82, sx + 0.82, ty_mid + 1.28, ty_mid + 1.38, -0.66, 0.66)
        B.box_minmax("stone_dark",      sx - 0.46, sx + 0.46, ty_mid + 0.02, ty_mid + 0.84,  1.06, 1.16)
        B.box_minmax("wood_oak",        sx - 0.36, sx + 0.36, ty_mid + 0.02, ty_mid + 0.78,  1.10, 1.18)
    # Central sculpted octagonal stone-curbed glazed Oculus Skylight Dome ("Lanterneau Central") + carved stone benches!
    B.cylinder("stone_aged",   0.0, ty_mid,        ty_mid + 0.24, 0.0, 1.62, 1.54, seg=8)
    B.cylinder("stone_pale",   0.0, ty_mid + 0.24, ty_mid + 0.56, 0.0, 1.38, 1.34, seg=8)
    B.cylinder("stone_trim",   0.0, ty_mid + 0.56, ty_mid + 0.72, 0.0, 1.44, 1.38, seg=8)  # overhanging carved cornice rim
    B.cylinder("roof_lead_trim", 0.0, ty_mid + 0.70, ty_mid + 0.86, 0.0, 1.18, 1.12, seg=12)
    B.cylinder("glass_dormer", 0.0, ty_mid + 0.84, ty_mid + 1.24, 0.0, 1.06, 0.42, seg=12) # faceted glazed skylight dome!
    B.cylinder("roof_lead_trim", 0.0, ty_mid + 1.22, ty_mid + 1.38, 0.0, 0.44, 0.16, seg=10)
    B.cylinder("iron_wrought", 0.0, ty_mid + 1.36, ty_mid + 1.64, 0.0, 0.07, 0.03, seg=8)   # slender bronze finial
    for rk in range(8):
        ra = rk * (math.tau / 8.0)
        B.strut("iron_wrought", (math.cos(ra) * 1.12, ty_mid + 0.82, math.sin(ra) * 1.12),
                (math.cos(ra) * 0.40, ty_mid + 1.26, math.sin(ra) * 0.40), 0.055, 0.055)
    for bx in (-2.4, 2.4):
        for bz in (-1.35, 1.35):
            B.box_minmax("stone_pale", bx - 0.62, bx + 0.62, ty_mid + 0.22, ty_mid + 0.36, bz - 0.24, bz + 0.24)
            B.box_minmax("stone_aged", bx - 0.48, bx - 0.34, ty_mid,        ty_mid + 0.24, bz - 0.20, bz + 0.20)
            B.box_minmax("stone_aged", bx + 0.34, bx + 0.48, ty_mid,        ty_mid + 0.24, bz - 0.20, bz + 0.20)
    # Perimeter black wrought-iron viewing safety fence with REAL vertical stanchion posts & twin rails!
    r_x0, r_x1, r_z0, r_z1 = -W + 1.05, W - 1.05, -D + 1.05, D - 1.05
    for ry_bar in (ty_deck + 0.46, ty_deck + 0.90):
        for sz in (r_z0, r_z1):
            B.box_minmax("iron_wrought", r_x0, r_x1, ry_bar - 0.03, ry_bar + 0.03, sz - 0.03, sz + 0.03)
        for sx in (r_x0, r_x1):
            B.box_minmax("iron_wrought", sx - 0.03, sx + 0.03, ry_bar - 0.03, ry_bar + 0.03, r_z0, r_z1)
    for si in range(15):
        px = r_x0 + (r_x1 - r_x0) * si / 14.0
        for sz in (r_z0, r_z1):
            B.box_minmax("iron_wrought", px - 0.035, px + 0.035, ty_deck, ty_deck + 0.94, sz - 0.035, sz + 0.035)
    for si in range(7):
        pz = r_z0 + (r_z1 - r_z0) * si / 6.0
        for sx in (r_x0, r_x1):
            B.box_minmax("iron_wrought", sx - 0.035, sx + 0.035, ty_deck, ty_deck + 0.94, pz - 0.035, pz + 0.035)

    # --- 6. TOMB OF THE UNKNOWN SOLDIER & BRONZE ETERNAL FLAME RING BENEATH THE GRAND VAULT ---
    B.box_minmax("stone_dark", -1.25, 1.25, 0.0, 0.14, -2.05, 2.05)
    B.cylinder("gold_gilt",     0.0,  0.14, 0.24, 0.0, 0.62, 0.56, seg=14)
    B.cylinder("iron_wrought",  0.0,  0.22, 0.34, 0.0, 0.28, 0.18, seg=10)

    B.finalize_and_export(os.path.join(OUT_DIR, "arc_de_triomphe.glb"), "arc_triomphe")


# ================================================================== 5. HAUSSMANN PARIS BLOCKS (with French casement mullions!)
def build_haussmann(width, depth, name, is_corner_cafe=False, is_kommandantur=False):
    B = MeshBuilder()
    hw, hd = width * 0.5, depth * 0.5
    y_gf, y_eave, y_mid, y_top = 3.8, 12.2, 14.6, 15.4

    B.box_minmax("stone_aged", -hw, hw, -0.2, y_gf, -hd, hd)
    B.box_minmax("stone_limestone", -hw, hw, y_gf, y_eave, -hd, hd)
    B.box_minmax("stone_trim", -hw - 0.18, hw + 0.18, y_gf - 0.25, y_gf + 0.12, -hd - 0.18, hd + 0.18)
    B.box_minmax("stone_trim", -hw - 0.35, hw + 0.35, y_eave - 0.40, y_eave + 0.10, -hd - 0.35, hd + 0.35)

    # Continuous wrought-iron balconies (2nd & 5th floors)
    for yb, proj in [(3.95, 0.62), (9.55, 0.55)]:
        B.box_minmax("stone_trim", -hw - proj, hw + proj, yb - 0.16, yb, -hd - proj, hd + proj)
        for s in (-1, 1):
            B.box_minmax("iron_wrought", -hw - proj + 0.05, hw + proj - 0.05, yb + 0.85, yb + 0.96, s * (hd + proj - 0.08), s * (hd + proj))
            B.box_minmax("iron_wrought", s * (hw + proj - 0.08), s * (hw + proj), yb + 0.85, yb + 0.96, -hd - proj + 0.05, hd + proj - 0.05)
            n_bars = max(6, int(width * 1.1))
            for k in range(n_bars + 1):
                bx = -hw - proj + 0.15 + (width + 2 * proj - 0.3) * k / n_bars
                B.box_minmax("iron_wrought", bx - 0.03, bx + 0.03, yb, yb + 0.90, s * (hd + proj - 0.06), s * (hd + proj))

    n_x = max(3, int(round(width / 2.9)))
    n_z = max(2, int(round(depth / 3.2)))
    for fy in [4.1, 6.85, 9.65]:
        for i in range(n_x):
            wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1)) if n_x > 1 else 0.0
            for sz in (-1, 1):
                B.box_minmax("glass_dark", wx - 0.58, wx + 0.58, fy, fy + 2.05, sz * (hd + 0.02), sz * (hd + 0.10))
                # French casement cream glazing muntins (cleanly separated vertical +0.145 & horizontal +0.162 — ZERO crossing Z-fight!)
                B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, fy, fy + 2.05, sz * (hd + 0.10), sz * (hd + 0.145))
                B.box_minmax("stone_trim", wx - 0.58, wx + 0.58, fy + 0.72, fy + 0.80, sz * (hd + 0.12), sz * (hd + 0.162))
                B.box_minmax("stone_trim", wx - 0.58, wx + 0.58, fy + 1.40, fy + 1.48, sz * (hd + 0.12), sz * (hd + 0.162))
                B.box_minmax("stone_trim", wx - 0.72, wx + 0.72, fy + 2.05, fy + 2.26, sz * (hd + 0.02), sz * (hd + 0.24))
                for ox in (-0.75, 0.75):
                    B.box_minmax("wood_shutter", wx + ox - 0.16, wx + ox + 0.16, fy, fy + 2.02, sz * (hd + 0.03), sz * (hd + 0.17))
        for j in range(n_z):
            wz = -hd + 1.6 + (depth - 3.2) * (j / max(1, n_z - 1)) if n_z > 1 else 0.0
            for sx in (-1, 1):
                B.box_minmax("glass_dark", sx * (hw + 0.02), sx * (hw + 0.10), fy, fy + 2.05, wz - 0.56, wz + 0.56)
                B.box_minmax("stone_trim", sx * (hw + 0.10), sx * (hw + 0.145), fy, fy + 2.05, wz - 0.04, wz + 0.04)
                B.box_minmax("stone_trim", sx * (hw + 0.12), sx * (hw + 0.162), fy + 1.05, fy + 1.13, wz - 0.56, wz + 0.56)
                B.box_minmax("stone_trim", sx * (hw + 0.02), sx * (hw + 0.24), fy + 2.05, fy + 2.26, wz - 0.70, wz + 0.70)

    # Ground floor shopfronts & porte cochère
    for i in range(n_x):
        wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1)) if n_x > 1 else 0.0
        is_door = (i == n_x // 2)
        for sz in (1, -1):
            if is_door and sz == 1:
                B.box_minmax("wood_oak", wx - 1.05, wx + 1.05, 0.0, 3.1, hd - 0.05, hd + 0.16)
                B.arch_ring("stone_trim", wx, 2.3, hd + 0.14, 0.95, 1.25, 0.28, axis='z', seg=8)
            else:
                B.box_minmax("wood_oak" if is_corner_cafe else "glass_dark", wx - 0.85, wx + 0.85, 0.30, 2.90, sz * (hd - 0.05), sz * (hd + 0.12))
                B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, 0.34, 2.86, sz * (hd + 0.13), sz * (hd + 0.18))

    if is_corner_cafe:
        B.box_minmax("cafe_awning", -hw + 0.8, hw - 0.8, 2.85, 3.22, hd + 0.05, hd + 1.75)
        B.box_minmax("cafe_awning", hw + 0.05, hw + 1.65, 2.85, 3.22, -hd + 0.8, hd - 0.8)
        # Raised granite sidewalk apron + beveled curb stones around Café de la Seine (y = 0..0.14 m)
        B.box_minmax("paris_sidewalk_pave", -hw - 1.15, hw + 1.15, -0.04, 0.13, -hd - 1.15, hd + 1.15)
        for sx in (-1, 1):
            B.box_minmax("stone_curb", sx * (hw + 1.12), sx * (hw + 1.38), -0.04, 0.15, -hd - 1.38, hd + 1.38)
        for sz in (-1, 1):
            B.box_minmax("stone_curb", -hw - 1.38, hw + 1.38, -0.04, 0.15, sz * (hd + 1.12), sz * (hd + 1.38))

    # Rich textured Parisian mansard roof with raised dark-lead ridge & hip rolls, glazed attic skylights, vents & 3 multi-pot chimneys (ZERO flat grey slab!)
    main_roof_mat = "roof_zinc_patina" if is_kommandantur else "roof_zinc_mid"
    B.mansard_roof(main_roof_mat, -hw - 0.1, hw + 0.1, -hd - 0.1, hd + 0.1, y_eave, y_mid, y_top, inset_mid=1.1, inset_top=2.3)
    # Raised dark-lead ridge cap, membron cornice curb & 4 diagonal hip rolls so the roofline reads crisply from every angle!
    B.strut("roof_lead_trim", (-hw + 2.2, y_top + 0.08, 0.0), (hw - 2.2, y_top + 0.08, 0.0), 0.28, 0.24)
    for sx in (-1, 1):
        for sz in (-1, 1):
            B.strut("roof_lead_trim", (sx * (hw - 1.0), y_mid + 0.02, sz * (hd - 1.0)), (sx * (hw - 2.2), y_top + 0.06, 0.0), 0.16, 0.15)
    for sz in (-1, 1):
        B.strut("roof_lead_trim", (-hw + 1.0, y_mid + 0.04, sz * (hd - 1.0)), (hw - 1.0, y_mid + 0.04, sz * (hd - 1.0)), 0.16, 0.16)
    # Flush glazed zinc attic skylights ("châssis de toit") & raised zinc ventilation cowls breaking up the broad upper zinc slopes!
    sky_xs = [-hw * 0.56, 0.0, hw * 0.56] if width >= 20.0 else [-hw * 0.36, hw * 0.36]
    for skx in sky_xs:
        for sz in (-1, 1):
            sz_y = sz * (hd - 1.85)
            B.box("roof_lead_trim", skx, y_mid + 0.44, sz_y, 1.75, 0.24, 1.15)
            B.box("glass_dormer",   skx, y_mid + 0.56, sz_y, 1.42, 0.10, 0.88)
            B.box("stone_trim",     skx, y_mid + 0.63, sz_y, 0.06, 0.05, 0.82)
    # Central raised wrought-iron & glazed skylight lantern along the ridge on the Kommandantur
    if is_kommandantur:
        B.box("roof_lead_trim", 0.0, y_top + 0.34, 0.0, 4.8, 0.54, 1.55)
        B.box("glass_dormer",   0.0, y_top + 0.36, 0.0, 4.3, 0.36, 1.62)
        B.box("roof_lead_trim", 0.0, y_top + 0.66, 0.0, 5.1, 0.12, 1.72)
    for vx in (-hw * 0.28, hw * 0.28):
        B.cylinder("roof_lead_trim", vx, y_top - 0.1, y_top + 0.72, 0.35, 0.18, 0.15, seg=8)
        B.cylinder("roof_zinc_pale", vx, y_top + 0.68, y_top + 0.90, 0.35, 0.28, 0.06, seg=8)
    for i in range(n_x):
        wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1)) if n_x > 1 else 0.0
        for sz in (-1, 1):
            d_glass = "glass_warm" if (i + (1 if sz > 0 else 0)) % 3 == 0 else "glass_dormer"
            B.box_minmax("stone_trim", wx - 0.64, wx + 0.64, y_eave + 0.10, y_mid - 0.14, sz * (hd - 1.10), sz * (hd - 0.14))
            B.box_minmax("stone_dark", wx - 0.50, wx + 0.50, y_eave + 0.22, y_mid - 0.28, sz * (hd - 0.26), sz * (hd - 0.11))
            B.box_minmax(d_glass,      wx - 0.44, wx + 0.44, y_eave + 0.28, y_mid - 0.36, sz * (hd - 0.20), sz * (hd - 0.06))
            # Crisp cream French casement cross-muntins & pale stone sill cleanly separated >= 28 mm on every plane!
            B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, y_eave + 0.32, y_mid - 0.40, sz * (hd - 0.055), sz * (hd - 0.025))
            B.box_minmax("stone_trim", wx - 0.40, wx + 0.40, y_eave + 0.96, y_eave + 1.04, sz * (hd - 0.020), sz * (hd + 0.012))
            B.box_minmax("stone_pale", wx - 0.68, wx + 0.68, y_eave + 0.12, y_eave + 0.24, sz * (hd - 0.22), sz * (hd + 0.06))
            B.box_minmax(main_roof_mat, wx - 0.74, wx + 0.74, y_mid - 0.15, y_mid + 0.25, sz * (hd - 1.25), sz * (hd - 0.04))
    ch_xs = (-hw * 0.68, -hw * 0.22, hw * 0.22, hw * 0.68) if is_kommandantur else (-hw * 0.56, 0.0, hw * 0.56)
    for idx_c, cx in enumerate(ch_xs):
        ch_mat = "paris_brick" if idx_c % 2 == 0 else "stone_aged"
        cz_off = -0.35 if (idx_c % 2 == 0) else 0.35
        B.box_minmax(ch_mat, cx - 1.15, cx + 1.15, y_top - 0.4, y_top + 1.45, cz_off - 0.50, cz_off + 0.50)
        B.box_minmax("stone_trim", cx - 1.28, cx + 1.28, y_top + 1.38, y_top + 1.56, cz_off - 0.58, cz_off + 0.58)
        for p_i in range(4):
            B.cylinder("terracotta", cx - 0.80 + p_i * 0.53, y_top + 1.54, y_top + 2.15, cz_off, 0.13, 0.11, seg=8)

    B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)


def build_haussmann_rotonde(width, depth, name):
    """Iconic Parisian Haussmannian corner immeuble with a cylindrical corner cupola turret (rotonde d'angle),
    slate dome, gilded finial, wrap-around wrought-iron balconies, and zinc mansard roofs — signature of Place de l'Étoile
    and Haussmann boulevard corners!"""
    B = MeshBuilder()
    hw, hd = width * 0.5, depth * 0.5
    y_gf, y_eave, y_mid, y_top = 3.8, 12.6, 15.0, 15.8

    B.box_minmax("stone_aged", -hw, hw, -0.2, y_gf, -hd, hd)
    B.box_minmax("stone_limestone", -hw, hw, y_gf, y_eave, -hd, hd)
    B.box_minmax("stone_trim", -hw - 0.2, hw + 0.2, y_gf - 0.25, y_gf + 0.14, -hd - 0.2, hd + 0.2)
    B.box_minmax("stone_trim", -hw - 0.38, hw + 0.38, y_eave - 0.42, y_eave + 0.12, -hd - 0.38, hd + 0.38)

    # Signature cylindrical corner rotonde turret at (+hw, +hd) corner
    rx, rz, rr = hw - 0.9, hd - 0.9, 3.1
    B.cylinder("stone_aged", rx, -0.2, y_gf, rz, rr, rr, seg=16)
    B.cylinder("stone_limestone", rx, y_gf, y_eave + 0.4, rz, rr, rr, seg=16)
    B.cylinder("stone_trim", rx, y_eave + 0.2, y_eave + 0.75, rz, rr + 0.35, rr + 0.35, seg=16)
    B.cylinder("roof_slate", rx, y_eave + 0.75, y_eave + 3.4, rz, rr + 0.18, rr * 0.65, seg=16)
    B.cylinder("roof_slate", rx, y_eave + 3.4, y_eave + 5.1, rz, rr * 0.65, 0.22, seg=16)
    B.cylinder("gold_gilt", rx, y_eave + 5.0, y_eave + 6.0, rz, 0.10, 0.04, seg=8)
    # Turret balcony rings
    for yb in (3.95, 9.85):
        B.cylinder("stone_trim", rx, yb - 0.16, yb, rz, rr + 0.52, rr + 0.52, seg=16)
        B.cylinder("iron_wrought", rx, yb + 0.78, yb + 0.90, rz, rr + 0.50, rr + 0.50, seg=16)

    # Continuous wrought-iron balconies (2nd & 5th floors)
    for yb, proj in [(3.95, 0.58), (9.85, 0.52)]:
        B.box_minmax("stone_trim", -hw - proj, hw + proj, yb - 0.16, yb, -hd - proj, hd + proj)
        for s in (-1, 1):
            B.box_minmax("iron_wrought", -hw - proj + 0.05, hw + proj - 0.05, yb + 0.84, yb + 0.94, s * (hd + proj - 0.08), s * (hd + proj))
            B.box_minmax("iron_wrought", s * (hw + proj - 0.08), s * (hw + proj), yb + 0.84, yb + 0.94, -hd - proj + 0.05, hd + proj - 0.05)

    n_x = max(3, int(round(width / 3.0)))
    n_z = max(2, int(round(depth / 3.2)))
    for fy in [4.1, 6.95, 9.9]:
        for i in range(n_x):
            wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1))
            for sz in (-1, 1):
                B.box_minmax("glass_dark", wx - 0.55, wx + 0.55, fy, fy + 2.0, sz * (hd + 0.02), sz * (hd + 0.10))
                B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, fy, fy + 2.0, sz * (hd + 0.10), sz * (hd + 0.15))
                B.box_minmax("stone_trim", wx - 0.68, wx + 0.68, fy + 2.0, fy + 2.22, sz * (hd + 0.02), sz * (hd + 0.24))
                for ox in (-0.72, 0.72):
                    B.box_minmax("wood_shutter", wx + ox - 0.15, wx + ox + 0.15, fy, fy + 1.98, sz * (hd + 0.03), sz * (hd + 0.17))
        for j in range(n_z):
            wz = -hd + 1.6 + (depth - 3.2) * (j / max(1, n_z - 1))
            for sx in (-1, 1):
                B.box_minmax("glass_dark", sx * (hw + 0.02), sx * (hw + 0.10), fy, fy + 2.0, wz - 0.54, wz + 0.54)
                B.box_minmax("stone_trim", sx * (hw + 0.10), sx * (hw + 0.15), fy, fy + 2.0, wz - 0.04, wz + 0.04)
                B.box_minmax("stone_trim", sx * (hw + 0.02), sx * (hw + 0.24), fy + 2.0, fy + 2.22, wz - 0.66, wz + 0.66)

    for i in range(n_x):
        wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1))
        for sz in (1, -1):
            B.box_minmax("glass_dark", wx - 0.85, wx + 0.85, 0.3, 2.9, sz * (hd + 0.02), sz * (hd + 0.12))

    B.mansard_roof("roof_slate", -hw - 0.1, hw + 0.1, -hd - 0.1, hd + 0.1, y_eave, y_mid, y_top, inset_mid=1.1, inset_top=2.2)
    for i in range(n_x):
        wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1))
        for sz in (-1, 1):
            B.box_minmax("stone_trim", wx - 0.60, wx + 0.60, y_eave + 0.1, y_mid - 0.15, sz * (hd - 1.05), sz * (hd - 0.10))
            B.box_minmax("glass_dark", wx - 0.42, wx + 0.42, y_eave + 0.25, y_mid - 0.35, sz * (hd - 0.10), sz * (hd - 0.01))
            B.box_minmax("roof_slate", wx - 0.68, wx + 0.68, y_mid - 0.15, y_mid + 0.25, sz * (hd - 1.20), sz * (hd - 0.02))
    for cx in (-hw * 0.5, 0.0):
        B.box_minmax("stone_aged", cx - 1.2, cx + 1.2, y_top - 0.4, y_top + 1.35, -0.55, 0.55)
        for p_i in range(4):
            B.cylinder("terracotta", cx - 0.85 + p_i * 0.56, y_top + 1.35, y_top + 1.95, 0.0, 0.14, 0.12, seg=8)

    B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)


def build_haussmann_tall(width, depth, name, shop_green=False):
    """5-storey Parisian townhouse with tall limestone facade, slate/zinc mansard, optional forest-green 1940s shopfront."""
    B = MeshBuilder()
    hw, hd = width * 0.5, depth * 0.5
    y_gf, y_eave, y_mid, y_top = 3.7, 14.4, 16.7, 17.5

    B.box_minmax("paris_green" if shop_green else "stone_aged", -hw, hw, -0.2, y_gf, -hd, hd)
    B.box_minmax("stone_limestone", -hw, hw, y_gf, y_eave, -hd, hd)
    B.box_minmax("stone_trim", -hw - 0.18, hw + 0.18, y_gf - 0.22, y_gf + 0.14, -hd - 0.18, hd + 0.18)
    B.box_minmax("stone_trim", -hw - 0.34, hw + 0.34, y_eave - 0.38, y_eave + 0.12, -hd - 0.34, hd + 0.34)
    for yb, proj in [(3.85, 0.55), (11.75, 0.50)]:
        B.box_minmax("stone_trim", -hw - proj, hw + proj, yb - 0.15, yb, -hd - proj, hd + proj)
        for s in (-1, 1):
            B.box_minmax("iron_wrought", -hw - proj + 0.05, hw + proj - 0.05, yb + 0.82, yb + 0.92, s * (hd + proj - 0.08), s * (hd + proj))
            B.box_minmax("iron_wrought", s * (hw + proj - 0.08), s * (hw + proj), yb + 0.82, yb + 0.92, -hd - proj + 0.05, hd + proj - 0.05)

    n_x = max(3, int(round(width / 2.8)))
    n_z = max(2, int(round(depth / 3.2)))
    for fy in [4.0, 6.6, 9.2, 11.85]:
        for i in range(n_x):
            wx = -hw + 1.4 + (width - 2.8) * (i / max(1, n_x - 1))
            for sz in (-1, 1):
                B.box_minmax("glass_dark", wx - 0.52, wx + 0.52, fy, fy + 1.92, sz * (hd + 0.02), sz * (hd + 0.10))
                B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, fy, fy + 1.92, sz * (hd + 0.10), sz * (hd + 0.15))
                B.box_minmax("stone_trim", wx - 0.65, wx + 0.65, fy + 1.92, fy + 2.12, sz * (hd + 0.02), sz * (hd + 0.22))
                for ox in (-0.68, 0.68):
                    B.box_minmax("wood_shutter", wx + ox - 0.14, wx + ox + 0.14, fy, fy + 1.90, sz * (hd + 0.03), sz * (hd + 0.17))
        for j in range(n_z):
            wz = -hd + 1.6 + (depth - 3.2) * (j / max(1, n_z - 1))
            for sx in (-1, 1):
                B.box_minmax("glass_dark", sx * (hw + 0.02), sx * (hw + 0.10), fy, fy + 1.92, wz - 0.50, wz + 0.50)
                B.box_minmax("stone_trim", sx * (hw + 0.10), sx * (hw + 0.15), fy, fy + 1.92, wz - 0.04, wz + 0.04)

    for i in range(n_x):
        wx = -hw + 1.4 + (width - 2.8) * (i / max(1, n_x - 1))
        for sz in (1, -1):
            if i == n_x // 2 and sz == 1:
                B.box_minmax("wood_oak", wx - 1.0, wx + 1.0, 0.0, 3.05, hd + 0.02, hd + 0.16)
                B.arch_ring("stone_trim", wx, 2.25, hd + 0.14, 0.92, 1.22, 0.26, axis='z', seg=8)
            else:
                B.box_minmax("glass_dark", wx - 0.80, wx + 0.80, 0.3, 2.8, sz * (hd + 0.02), sz * (hd + 0.14))

    roof_mat = "roof_zinc" if shop_green else "roof_slate"
    B.mansard_roof(roof_mat, -hw - 0.1, hw + 0.1, -hd - 0.1, hd + 0.1, y_eave, y_mid, y_top, inset_mid=1.0, inset_top=2.1)
    for i in range(n_x):
        wx = -hw + 1.4 + (width - 2.8) * (i / max(1, n_x - 1))
        for sz in (-1, 1):
            B.box_minmax("stone_trim", wx - 0.56, wx + 0.56, y_eave + 0.1, y_mid - 0.15, sz * (hd - 1.0), sz * (hd - 0.09))
            B.box_minmax("glass_dark", wx - 0.38, wx + 0.38, y_eave + 0.25, y_mid - 0.35, sz * (hd - 0.09), sz * (hd - 0.01))
            B.box_minmax(roof_mat, wx - 0.64, wx + 0.64, y_mid - 0.15, y_mid + 0.22, sz * (hd - 1.15), sz * (hd - 0.02))
    for cx in (-hw * 0.45, hw * 0.45):
        B.box_minmax("stone_aged", cx - 1.15, cx + 1.15, y_top - 0.4, y_top + 1.35, -0.52, 0.52)
        for p_i in range(4):
            B.cylinder("terracotta", cx - 0.80 + p_i * 0.53, y_top + 1.35, y_top + 1.95, 0.0, 0.13, 0.11, seg=8)

    B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)


def build_haussmann_courtyard(width, depth, name):
    """Dense U-shaped Parisian Haussmannian courtyard city block (main body + 2 projecting wings + central cobbled court)
    creating rich interlocking Parisian rooftop geometry!"""
    B = MeshBuilder()
    hw, hd = width * 0.5, depth * 0.5
    wing_w = width * 0.30
    main_d = depth * 0.46
    y_gf, y_eave, y_mid, y_top = 3.6, 12.0, 14.3, 15.1

    # Main back spine (-hd .. -hd + main_d) + two forward wings (west & east)
    parts = [
        (-hw, hw, -hd, -hd + main_d),
        (-hw, -hw + wing_w, -hd + main_d - 0.2, hd),
        (hw - wing_w, hw, -hd + main_d - 0.2, hd),
    ]
    # Courtyard cobble base
    B.box_minmax("stone_cobble", -hw + wing_w - 0.2, hw - wing_w + 0.2, -0.15, 0.06, -hd + main_d - 0.2, hd)
    for x0, x1, z0, z1 in parts:
        B.box_minmax("stone_aged", x0, x1, -0.2, y_gf, z0, z1)
        B.box_minmax("stone_limestone", x0, x1, y_gf, y_eave, z0, z1)
        B.box_minmax("stone_trim", x0 - 0.22, x1 + 0.22, y_gf - 0.20, y_gf + 0.14, z0 - 0.22, z1 + 0.22)
        B.box_minmax("stone_trim", x0 - 0.32, x1 + 0.32, y_eave - 0.36, y_eave + 0.12, z0 - 0.32, z1 + 0.32)
        B.mansard_roof("roof_zinc", x0 - 0.08, x1 + 0.08, z0 - 0.08, z1 + 0.08, y_eave, y_mid, y_top, inset_mid=0.95, inset_top=1.9)
        cx, cz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
        B.box_minmax("stone_aged", cx - 1.1, cx + 1.1, y_top - 0.35, y_top + 1.35, cz - 0.5, cz + 0.5)
        for p_i in range(4):
            B.cylinder("terracotta", cx - 0.78 + p_i * 0.52, y_top + 1.35, y_top + 1.95, cz, 0.13, 0.11, seg=8)

    # Outer windows along all 4 perimeter faces
    n_x = max(5, int(round(width / 3.0)))
    n_z = max(3, int(round(depth / 3.2)))
    for fy in [4.0, 6.75, 9.5]:
        for i in range(n_x):
            wx = -hw + 1.5 + (width - 3.0) * (i / max(1, n_x - 1))
            B.box_minmax("glass_dark", wx - 0.52, wx + 0.52, fy, fy + 1.95, -hd - 0.10, -hd - 0.02)
            B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, fy, fy + 1.95, -hd - 0.15, -hd - 0.10)
            for ox in (-0.68, 0.68):
                B.box_minmax("wood_shutter", wx + ox - 0.14, wx + ox + 0.14, fy, fy + 1.92, -hd - 0.17, -hd - 0.03)
            # Wing front windows (+Z)
            if wx < -hw + wing_w - 0.8 or wx > hw - wing_w + 0.8:
                B.box_minmax("glass_dark", wx - 0.52, wx + 0.52, fy, fy + 1.95, hd + 0.02, hd + 0.10)
                B.box_minmax("stone_trim", wx - 0.04, wx + 0.04, fy, fy + 1.95, hd + 0.10, hd + 0.15)
        for j in range(n_z):
            wz = -hd + 1.6 + (depth - 3.2) * (j / max(1, n_z - 1))
            for sx in (-1, 1):
                B.box_minmax("glass_dark", sx * (hw + 0.02), sx * (hw + 0.10), fy, fy + 1.95, wz - 0.52, wz + 0.52)
                B.box_minmax("stone_trim", sx * (hw + 0.10), sx * (hw + 0.15), fy, fy + 1.95, wz - 0.04, wz + 0.04)

    B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)


# ================================================================== 6. MONUMENTAL HIGH-CLEARANCE HOLLOW-ARCH PARISIAN SEINE BRIDGES (PONT NEUF / PONT D'IÉNA STYLE!)
def build_paris_bridge(span_z, width_x, arches, name):
    """Authentic Pont Neuf / Pont d'Iéna Parisian multi-arch stone bridge with REAL OPEN-AIR CLEARANCE UNDER THE ARCHES:
      - Graceful smoothstep camelback carriageway rising from y=0.04 m at the embankments up to y_crown over the navigable
        center channel (matching Shadow Six's libraryDecks analytic smoothstep so commandos walk smoothly UP & OVER!),
      - TRUE HOLLOW OPEN STONE ARCHES with curved barrel masonry vaults & ZERO solid blocks inside the water spans so
        patrol boats & river traffic glide CLEANLY UNDERNEATH the central arch with visible daylight above their cabins!
      - Triangular cutwater piers (avant-becs) standing in the water, smooth-shaded semicircular Pont-Neuf refuge balconies,
        carved projecting stone voussoir rings & keystones, sculpted stone balustrades, corner pedestals & bridge candelabra lamps!
    """
    B = MeshBuilder()
    hw = width_x * 0.5
    hs = span_z * 0.5
    y_water = -1.85
    # High navigable clearance! At scale ~0.78 (3-arch) -> 4.95*0.78 = 3.86 m deck crown, ~3.45 m clear open vault above water!
    # At scale ~0.92 (1-arch) -> 3.05*0.92 = 2.81 m deck crown, ~2.35 m clear open vault above water!
    y_crown = 4.95 if arches >= 3 else 3.05
    ramp_len = hs * 0.44

    def deck_y(z):
        u = abs(z)
        k = min(1.0, max(0.0, (hs - u) / max(0.5, ramp_len)))
        return 0.04 + (y_crown - 0.04) * k * k * (3.0 - 2.0 * k)

    # 1) Segmented smooth camelback carriageway with CONTINUOUS world-space arc-length UVs (ZERO plank seams!) + raised granite curbs!
    n_seg = 24 if arches >= 3 else 14
    slab_t = 0.44
    bm_road = B._bm("bridge_pave")
    uv_road = bm_road.loops.layers.uv.verify()
    s_acc = 0.0
    uv_tile = 2.6  # 1 cobblestone tile = 2.6 m × 2.6 m continuous across entire camelback bridge!
    for i in range(n_seg):
        z0 = -hs + span_z * (i / n_seg)
        z1 = -hs + span_z * ((i + 1) / n_seg)
        y0, y1 = deck_y(z0), deck_y(z1)
        ym = 0.5 * (y0 + y1)
        seg_arc = math.hypot(z1 - z0, y1 - y0)
        s0, s1 = s_acc, s_acc + seg_arc
        s_acc = s1
        # Continuous world-space UV cobblestone quad (x -> U, cumulative arc s -> V, zero per-segment reset!)
        xa, xb = -hw + 1.35, hw - 1.35
        v0 = bm_road.verts.new(B.p(xa, y0, z0))
        v1 = bm_road.verts.new(B.p(xb, y0, z0))
        v2 = bm_road.verts.new(B.p(xb, y1, z1))
        v3 = bm_road.verts.new(B.p(xa, y1, z1))
        try:
            # Winding (v0, v3, v2, v1) maps to +Y upward normal in Three.js so bridge cobbles catch full directional sunlight!
            f = bm_road.faces.new((v0, v3, v2, v1))
            u0, u1 = (xa + hw) / uv_tile, (xb + hw) / uv_tile
            vt0, vt1 = s0 / uv_tile, s1 / uv_tile
            for lp, uv in zip(f.loops, ((u0, vt0), (u0, vt1), (u1, vt1), (u1, vt0))):
                lp[uv_road].uv = uv
            B.explicit_uv_faces.add(("bridge_pave", f))
        except ValueError:
            pass
        # Underside soffit of roadway slab (downward-facing normal toward river!) in warm-bounced coursed limestone
        B.soffit_quad("bridge_soffit", (-hw + 1.35, y0 - slab_t, z0), (-hw + 1.35, y1 - slab_t, z1), (hw - 1.35, y1 - slab_t, z1), (hw - 1.35, y0 - slab_t, z0), uv_scale=2.5)
        # Left & right raised aged-granite sidewalks + high-contrast curbstone step + authentic Lutetian limestone parapets!
        for sx in (-1, 1):
            x_in, x_out = (hw - 1.35, hw) if sx > 0 else (-hw, -hw + 1.35)
            B.roof_quad("stone_aged", (x_in, y0 + 0.18, z0), (x_out, y0 + 0.18, z0), (x_out, y1 + 0.18, z1), (x_in, y1 + 0.18, z1), uv_scale=2.2)
            # Bold granite curbstone & dark gutter channel clearly framing the cobblestone carriageway!
            B.strut("stone_pale", (sx * (hw - 1.32), y0 + 0.12, z0), (sx * (hw - 1.32), y1 + 0.12, z1), 0.24, 0.22)
            B.strut("stone_dark", (sx * (hw - 1.48), y0 + 0.02, z0), (sx * (hw - 1.48), y1 + 0.02, z1), 0.14, 0.05)
            # Continuous smooth mitered Lutetian limestone parapet, cornice & coping rail (closed 8-vert manifold prisms ->
            # ZERO flipped faces, ZERO gaps next to piers, ZERO empty picture-frame recesses & ZERO stair-stepped notches!)
            def _parapet_band(mat_name, x_lo, x_hi, dy_bot, dy_top):
                bm_p = B._bm(mat_name)
                pts = [
                    B.p(x_lo, y0 + dy_bot, z0),  # 0
                    B.p(x_hi, y0 + dy_bot, z0),  # 1
                    B.p(x_hi, y0 + dy_top, z0),  # 2
                    B.p(x_lo, y0 + dy_top, z0),  # 3
                    B.p(x_lo, y1 + dy_bot, z1),  # 4
                    B.p(x_hi, y1 + dy_bot, z1),  # 5
                    B.p(x_hi, y1 + dy_top, z1),  # 6
                    B.p(x_lo, y1 + dy_top, z1),  # 7
                ]
                vs = [bm_p.verts.new(pt) for pt in pts]
                faces_idx = [
                    (3, 7, 6, 2),  # top (+Y)
                    (0, 1, 5, 4),  # bottom (-Y)
                    (1, 2, 6, 5),  # +X
                    (0, 4, 7, 3),  # -X
                    (0, 3, 2, 1),  # z0 end cap
                    (4, 5, 6, 7),  # z1 end cap
                ]
                for fi in faces_idx:
                    try:
                        bm_p.faces.new([vs[idx] for idx in fi])
                    except ValueError:
                        pass

            cx_cor = sx * (hw + 0.14)
            _parapet_band("bridge_pier",     cx_cor - 0.24, cx_cor + 0.24, -0.34,  0.08)
            cx_par = sx * (hw - 0.18)
            _parapet_band("stone_limestone", cx_par - 0.32, cx_par + 0.32, -0.26,  1.45)
            cx_cop = sx * (hw - 0.22)
            _parapet_band("stone_pale",      cx_cop - 0.37, cx_cop + 0.37,  1.42,  1.66)
            # Subtle projecting modillion corbels under the bridge cornice (authentic Pont Royal detail!)
            if i % 2 == 0 and arches >= 3:
                B.box("bridge_pier", sx * (hw + 0.18), ym - 0.38, 0.5 * (z0 + z1), 0.34, 0.30, 0.24)

    # 4 Monumental corner bridgehead stone pedestals + corner bridgehead candelabra lamps
    for sx in (-1, 1):
        for sz in (-1, 1):
            zp = sz * (hs - 0.65)
            yp = deck_y(zp)
            B.box_minmax("stone_limestone", sx * (hw - 0.78), sx * (hw + 0.28), y_water - 0.06, yp + 1.64, zp - 0.65, zp + 0.65)
            B.box_minmax("stone_aged", sx * (hw - 0.88), sx * (hw + 0.38), yp + 1.66, yp + 1.94, zp - 0.75, zp + 0.75)
            lx = sx * (hw - 0.24)
            B.cylinder("paris_green", lx, yp + 1.92, yp + 4.10, zp, 0.11, 0.07, seg=10)
            B.cylinder("stone_trim",  lx, yp + 4.10, yp + 4.62, zp, 0.18, 0.24, seg=10)
            B.cylinder("paris_green", lx, yp + 4.60, yp + 4.86, zp, 0.26, 0.04, seg=10)

    # 2) TRUE HOLLOW OPEN STONE ARCH SPANS + CUTWATER PIERS ("AVANT-BECS") + PONT-NEUF REFUGES + LAMPS!
    if arches >= 3:
        # Wide central navigation arch (clear span z = -5.4 .. +5.4 -> ~8.4 m wide open channel!) + 2 flanking side arches!
        pier_zs = [-6.4, 6.4]
        arch_spans = [(-hs + 0.8, -7.2, 2.05), (-5.5, 5.5, y_crown - 0.50), (7.2, hs - 0.8, 2.05)]
    else:
        pier_zs = []
        arch_spans = [(-hs + 1.2, hs - 1.2, y_crown - 0.45)]

    # End abutments (strictly flush at the riverbanks — never blocking the water channel!)
    for sz in (-1, 1):
        za0 = sz * (hs - 1.3)
        za1 = sz * (hs + 0.4)
        B.box_minmax("stone_aged", -hw - 0.12, hw + 0.12, y_water, deck_y(za0) - 0.35, min(za0, za1), max(za0, za1))

    # Cutwater piers (avant-becs) standing boldly in the Seine flanking the wide open navigation channel!
    for zp in pier_zs:
        yp = deck_y(zp)
        # Solid continuous pier masonry core extending cleanly up into the deck/parapet spandrel (seals the dark vertical slit at pier top!)
        B.box_minmax("bridge_pier", -hw - 0.18, hw + 0.18, y_water, yp + 0.18, zp - 1.12, zp + 1.12)
        for sx in (-1, 1):
            # Pointed triangular cutwater prow in bright weathered Lutetian ashlar limestone + flush continuous cornice collar (ZERO slit notch!) + refuge + lamp!
            B.cylinder("bridge_pier",     sx * (hw + 1.02), y_water, yp - 0.34, zp, 1.60, 1.48, seg=6)
            B.cylinder("bridge_pier",     sx * (hw + 0.90), yp - 0.44, yp + 0.14, zp, 1.66, 1.56, seg=14)
            B.cylinder("stone_limestone", sx * (hw + 0.78), yp - 0.28, yp + 0.18, zp, 1.58, 1.54, seg=14)
            B.cylinder("stone_limestone", sx * (hw + 0.78), yp + 0.16, yp + 1.40, zp, 1.46, 1.46, seg=14)
            lx = sx * (hw + 0.36)
            B.cylinder("paris_green", lx, yp + 1.38, yp + 2.20, zp, 0.22, 0.14, seg=10)
            B.cylinder("paris_green", lx, yp + 2.20, yp + 4.50, zp, 0.09, 0.065, seg=10)
            B.box("paris_green", lx, yp + 4.42, zp, 0.12, 0.10, 1.15)
            for oz in (-0.52, 0.52):
                B.cylinder("stone_trim",  lx, yp + 4.50, yp + 4.96, zp + oz, 0.16, 0.22, seg=10)
                B.cylinder("paris_green", lx, yp + 4.94, yp + 5.18, zp + oz, 0.25, 0.04, seg=10)

    # 3) TRUE HOLLOW CURVED MASONRY BARREL VAULTS WITH CONTINUOUS ARCH-FOLLOWING VOUSSOIR UVs & TRANSVERSE STONE VAULT RIBS!
    # ZERO solid boxes inside the arch opening & ZERO diagonal soffit seam!
    bm_sof = B._bm("bridge_soffit")
    uv_sof = bm_sof.loops.layers.uv.verify()
    for z_lo, z_hi, y_arch_top in arch_spans:
        is_side_arch = (arches >= 3 and y_arch_top < 2.5)
        zc = 0.5 * (z_lo + z_hi)
        half_span = 0.5 * (z_hi - z_lo)
        # Keep y_spring=0.15 flush with pier haunch (ZERO sky gap beside pier!) and copy near arch's exact pale limestone barrel-vault treatment onto side arches!
        y_spring = 0.15
        rise = max(0.95, y_arch_top - y_spring)
        seg = 16
        s_vault = 0.0
        for k in range(seg):
            a0 = math.pi * k / seg
            a1 = math.pi * (k + 1) / seg
            # Semi-elliptical Parisian stone arch clamped strictly below deck soffit so outer arch haunches NEVER poke through the carriageway ramp!
            z0 = zc - math.cos(a0) * half_span
            z1 = zc - math.cos(a1) * half_span
            y0 = min(y_spring + (math.sin(a0) ** 0.85) * rise, max(y_spring, deck_y(z0) - slab_t - 0.04))
            y1 = min(y_spring + (math.sin(a1) ** 0.85) * rise, max(y_spring, deck_y(z1) - slab_t - 0.04))
            # Continuous arc-length curved barrel-vault soffit quad (u across bridge width, v continuous along curved arch!)
            ds_v = math.hypot(z1 - z0, y1 - y0)
            s0_v, s1_v = s_vault, s_vault + ds_v
            s_vault = s1_v
            xa_s, xb_s = -hw + 0.10, hw - 0.10
            # BOTH near & far arches use the EXACT same pale river-lit Lutetian limestone barrel-vault material (`bridge_soffit`)!
            vs_s = [bm_sof.verts.new(B.p(*pt)) for pt in ((xa_s, y0, z0), (xa_s, y1, z1), (xb_s, y1, z1), (xb_s, y0, z0))]
            try:
                f_s = bm_sof.faces.new(vs_s)
                f_s.normal_update()
                if f_s.normal.z > 0.0:
                    f_s.normal_flip()
                u_div = 2.2
                v_div = 1.45 if is_side_arch else 2.2
                u0_s, u1_s = (xa_s + hw) / u_div, (xb_s + hw) / u_div
                v0_s, v1_s = s0_v / v_div, s1_v / v_div
                for lp, uv_pt in zip(f_s.loops, ((u0_s, v0_s), (u0_s, v1_s), (u1_s, v1_s), (u1_s, v0_s))):
                    lp[uv_sof].uv = uv_pt
                B.explicit_uv_faces.add(("bridge_soffit", f_s))
            except ValueError:
                pass
            # Main arch untouched; outer side arches copy the near arch's exact 3 pale limestone ribs (`bridge_soffit_rib`) + subtle pale transverse limestone coursing steps!
            if is_side_arch:
                for rx_rib, rw_rib, rh_rib in (
                    (-hw * 0.72, 0.14, 0.026),
                    (-hw * 0.14, 0.20, 0.032),
                    ( hw * 0.48, 0.14, 0.026),
                ):
                    B.strut("bridge_soffit_rib", (rx_rib, y0 - 0.012, z0), (rx_rib, y1 - 0.012, z1), rw_rib, rh_rib)
                # Subtle pale limestone transverse ashlar coursing step every 2 vault segments (soft stone relief matching near arch, ZERO dark striping!)
                if k % 2 == 1:
                    ym_c, zm_c = 0.5 * (y0 + y1), 0.5 * (z0 + z1)
                    B.strut("bridge_soffit_rib", (xa_s + 0.10, ym_c - 0.005, zm_c), (xb_s - 0.10, ym_c - 0.005, zm_c), 0.06, 0.011)
            else:
                for rx_rib, rw_rib, rh_rib in ((-hw * 0.72, 0.10, 0.015), (-hw * 0.14, 0.18, 0.018), (hw * 0.48, 0.12, 0.015)):
                    B.strut("bridge_soffit_rib", (rx_rib, y0 - 0.005, z0), (rx_rib, y1 - 0.005, z1), rw_rib, rh_rib)
            # Smooth sloped masonry spandrel infill following the EXACT camelback curve (eliminates staircase-into-river blocks on 1-arch bridges!)
            ym = 0.5 * (y0 + y1)
            zm = 0.5 * (z0 + z1)
            yd0, yd1 = deck_y(z0) - 0.16, deck_y(z1) - 0.16
            dz_v, dy_v = z1 - z0, y1 - y0
            dl_v = max(1e-4, math.hypot(dz_v, dy_v))
            oz_v, oy_v = (dz_v / dl_v) * 0.10, (dy_v / dl_v) * 0.10
            bm_sp = B._bm("stone_limestone")
            for sx in (-1, 1):
                # Bold carved Lutetian stone voussoir ring protruding cleanly on both upstream & downstream bridge faces
                B.strut("bridge_pier", (sx * (hw + 0.12), y0 - oy_v, z0 - oz_v), (sx * (hw + 0.12), y1 + oy_v, z1 + oz_v), 0.34, 0.40)
                if max(yd0 - y0, yd1 - y1) > 0.12:
                    xs_out = sx * (hw - 0.02)
                    xs_in  = sx * (hw - 0.34)
                    yt0, yt1 = max(y0 + 0.08, yd0), max(y1 + 0.08, yd1)
                    yb0, yb1 = min(yt0 - 0.05, y0 + 0.04), min(yt1 - 0.05, y1 + 0.04)
                    # Outer & inner smooth sloped spandrel faces with guaranteed outward normals (ZERO backface-culled holes beside piers!)
                    out_n = B.p(float(sx), 0.0, 0.0)
                    for xface, want_sign in ((xs_out, 1.0), (xs_in, -1.0)):
                        qvs = [bm_sp.verts.new(B.p(*pt)) for pt in ((xface, yb0, z0), (xface, yb1, z1), (xface, yt1, z1), (xface, yt0, z0))]
                        try:
                            qf = bm_sp.faces.new(qvs)
                            qf.normal_update()
                            if qf.normal.dot(out_n) * want_sign < 0.0:
                                qf.normal_flip()
                        except ValueError:
                            pass
                    # Solid top/bottom cap strips so spandrel never shows any thin crack near pier haunches
                    for y0c, y1c in ((yb0, yb1), (yt0, yt1)):
                        qvs_c = [bm_sp.verts.new(B.p(*pt)) for pt in ((xs_in, y0c, z0), (xs_out, y0c, z0), (xs_out, y1c, z1), (xs_in, y1c, z1))]
                        try:
                            bm_sp.faces.new(qvs_c)
                        except ValueError:
                            pass
        # Sculpted central keystone crowning each arch on both sides
        for sx in (-1, 1):
            B.box_minmax("bridge_pier", sx * (hw - 0.06), sx * (hw + 0.36), y_arch_top - 0.25, deck_y(zc) - 0.08, zc - 0.42, zc + 0.42)

    B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)


# ================================================================== 7. PARIS STREET SIGNATURE PROPS (Kiosks, Barges, Statues, Carts!)
def build_paris_props():
    # Bouquiniste green iron stalls
    B = MeshBuilder()
    for ox in (-1.05, 1.05):
        B.box_minmax("paris_green", ox - 0.96, ox + 0.96, 0.0, 0.92, -0.36, 0.36)
        B.box_minmax("paris_green", ox - 0.98, ox + 0.98, 0.92, 1.52, -0.38, -0.26)
        B.box_minmax("book_pages",  ox - 0.85, ox + 0.85, 0.88, 1.06, -0.22, 0.24)
        B.box_minmax("cafe_awning", ox - 0.75, ox - 0.15, 0.90, 1.08, -0.18, 0.20)
        B.box_minmax("clock_blue",  ox + 0.10, ox + 0.70, 0.90, 1.08, -0.18, 0.20)
    B.finalize_and_export(os.path.join(OUT_DIR, "bouquiniste_stall.glb"), "bouquiniste")

    # Guimard Art Nouveau Métro Entrance ("METROPOLITAIN" 0..1 UV plaque on both sides!)
    B = MeshBuilder()
    B.box_minmax("stone_dark", -2.2, 2.2, -0.15, 0.12, -2.4, 2.4)
    for sx in (-1, 1):
        B.box_minmax("paris_green", sx * 2.05, sx * 2.22, 0.0, 1.15, -2.3, 2.2)
    B.box_minmax("paris_green", -2.2, 2.2, 0.0, 1.15, -2.35, -2.18)
    for sx in (-1, 1):
        B.cylinder("paris_green", sx * 2.08, 0.0, 3.85, 2.15, 0.14, 0.10, seg=8)
        B.strut("paris_green", (sx * 2.08, 3.7, 2.15), (sx * 2.38, 4.35, 2.35), 0.12)
        B.cylinder("cafe_awning", sx * 2.40, 4.25, 4.70, 2.38, 0.22, 0.18, seg=10)
    B.box_minmax("paris_green", -2.18, 2.18, 3.10, 3.94, 2.04, 2.26)
    B.uv_quad("metro_sign", (-1.96, 3.22, 2.28), (1.96, 3.22, 2.28), (1.96, 3.82, 2.28), (-1.96, 3.82, 2.28))
    B.uv_quad("metro_sign", (1.96, 3.22, 2.02), (-1.96, 3.22, 2.02), (-1.96, 3.82, 2.02), (1.96, 3.82, 2.02))
    B.finalize_and_export(os.path.join(OUT_DIR, "metro_entrance.glb"), "metro")

    # Wallace Fountain
    B = MeshBuilder()
    B.cylinder("paris_green", 0.0, 0.0, 0.95, 0.0, 0.52, 0.42, seg=8)
    for k in range(4):
        a = k * math.pi * 0.5 + math.pi * 0.25
        B.cylinder("paris_green", math.cos(a) * 0.24, 0.95, 1.95, math.sin(a) * 0.24, 0.08, 0.07, seg=8)
    B.cylinder("paris_green", 0.0, 1.95, 2.55, 0.0, 0.46, 0.12, seg=12)
    B.cylinder("paris_green", 0.0, 2.55, 2.85, 0.0, 0.10, 0.03, seg=8)
    B.finalize_and_export(os.path.join(OUT_DIR, "wallace_fountain.glb"), "wallace")

    # Classic 1940s Green Cast-Iron Parisian Octagonal Newspaper Kiosk ("Kiosque à Journaux")
    B = MeshBuilder()
    B.cylinder("stone_dark",  0.0, -0.05, 0.18, 0.0, 1.65, 1.60, seg=8)
    B.cylinder("paris_green", 0.0,  0.18, 1.15, 0.0, 1.38, 1.38, seg=8)
    B.cylinder("glass_dark",  0.0,  1.15, 2.45, 0.0, 1.32, 1.32, seg=8)
    # Corner cast-iron mullions & newsprint display shelf
    for k in range(8):
        a = k * math.pi * 0.25
        B.cylinder("paris_green", math.cos(a) * 1.36, 1.10, 2.55, math.sin(a) * 1.36, 0.08, 0.08, seg=6)
    B.cylinder("book_pages",  0.0,  1.16, 1.55, 0.0, 1.44, 1.42, seg=8)
    # Ornate overhanging scalloped green frieze + poster drum + ribbed zinc dome & gilded finial!
    B.cylinder("paris_green", 0.0,  2.45, 2.82, 0.0, 1.72, 1.68, seg=8)
    B.cylinder("cafe_awning", 0.0,  2.82, 3.22, 0.0, 1.56, 1.56, seg=8)
    B.cylinder("roof_zinc",   0.0,  3.22, 4.10, 0.0, 1.62, 0.42, seg=8)
    B.cylinder("paris_green", 0.0,  4.10, 4.55, 0.0, 0.36, 0.08, seg=8)
    B.cylinder("gold_gilt",   0.0,  4.55, 5.05, 0.0, 0.08, 0.02, seg=6)
    B.finalize_and_export(os.path.join(OUT_DIR, "paris_kiosk.glb"), "paris_kiosk")

    # Authentic 1940s Seine Cargo River Barge ("Péniche Parisienne", 16.5 m x 3.8 m) with detailed hull gunwales, ribbed arched cargo hatches & timber wheelhouse!
    B = MeshBuilder()
    # Riveted dark steel hull + rust-red antifouling waterline + white-painted gunwale & oak rubbing strakes
    B.box_minmax("iron_wrought", -7.2, 7.2, -0.55, 0.72, -1.85, 1.85)
    B.box_minmax("cafe_awning",  -7.3, 7.3, -0.35, 0.18, -1.90, 1.90)  # red antifouling waterline belt
    # crisp white rubbing strake: a band round the hull (art pass 1: was one solid slab whose top face lay over the
    # whole deck, so the oak deck planking under it never showed — the deck read as white plaster)
    B.box_minmax("stone_trim",   -7.28, 7.28, 0.66, 0.82, -1.92, -1.70)
    B.box_minmax("stone_trim",   -7.28, 7.28, 0.66, 0.82,  1.70,  1.92)
    # Raised outer gunwale bulwark rails & stanchions along port & starboard walkways
    for sz in (-1.82, 1.82):
        B.box_minmax("iron_wrought", -7.0, 7.0, 0.80, 1.04, sz - 0.06, sz + 0.06)
        B.box_minmax("cart_wood",    -7.0, 7.0, 1.02, 1.10, sz - 0.08, sz + 0.08) # varnished oak gunwale cap rail
    # Tapered bow (+X) & stern (-X) prows + wooden deck planking
    # (deck top 1 cm under the bow / stern cylinders' caps at 0.80: no coplanar overlap now that the deck shows)
    B.box_minmax("cart_wood", -7.0, 7.0, 0.72, 0.79, -1.78, 1.78)
    for sgn in (-1, 1):
        B.cylinder("iron_wrought", sgn * 7.2, -0.55, 0.80, 0.0, 1.82, 1.65, seg=8)
        B.cylinder("cafe_awning",  sgn * 7.2, -0.35, 0.18, 0.0, 1.88, 1.85, seg=8)
    # Cargo hold coaming + arched ribbed canvas-tarpaulin hatch covers (ZERO flat brown boxes!)
    B.box_minmax("wood_oak",    -3.7, 5.5, 0.78, 1.34, -1.48, 1.48)
    B.box_minmax("stone_trim",  -3.74, 5.54, 1.28, 1.38, -1.52, 1.52) # painted coaming rim
    # Arched canvas-tarped cargo hold bays separated by oak hatch beams & iron lashing straps
    for hx0, hx1 in [(-3.4, -0.6), (-0.4, 2.4), (2.6, 5.2)]:
        B.box_minmax("barge_tarp", hx0, hx1, 1.34, 1.72, -1.36, 1.36)
        B.box_minmax("barge_tarp", hx0 + 0.06, hx1 - 0.06, 1.70, 1.98, -1.04, 1.04)
        B.box_minmax("barge_tarp", hx0 + 0.14, hx1 - 0.14, 1.96, 2.12, -0.60, 0.60)
        # Transverse iron tarp-batten lashings across each hatch cover
        for lx in (hx0 + 0.45, 0.5 * (hx0 + hx1), hx1 - 0.45):
            B.box_minmax("iron_wrought", lx - 0.04, lx + 0.04, 1.36, 2.15, -1.40, 1.40)
    # Detailed aft deckhouse & glazed wooden wheelhouse ("timonerie") at stern (-X)
    B.box_minmax("stone_trim",  -6.65, -4.05, 0.80, 1.48, -1.28, 1.28) # white-painted lower cabin bulkheads
    B.box_minmax("wood_oak",    -6.58, -4.12, 1.48, 2.28, -1.24, 1.24) # varnished mahogany/oak upper wheelhouse
    B.box_minmax("roof_lead_trim", -6.82, -3.90, 2.26, 2.44, -1.38, 1.38) # overhanging roof
    B.box_minmax("stone_trim",     -6.78, -3.94, 2.20, 2.28, -1.36, 1.36) # crisp white eaves fascia
    for sz in (-1.26, 1.26):
        for wx in (-5.95, -5.15, -4.50):
            B.box_minmax("glass_dark", wx - 0.24, wx + 0.24, 1.56, 2.04, sz - 0.05, sz + 0.05)
            B.box_minmax("stone_trim", wx - 0.28, wx + 0.28, 1.52, 1.58, sz - 0.07, sz + 0.07)
            B.box_minmax("stone_trim", wx - 0.28, wx + 0.28, 2.02, 2.08, sz - 0.07, sz + 0.07)
    B.box_minmax("glass_dark",  -4.14, -4.04, 1.56, 2.04, -0.96, 0.96) # panoramic forward wheelhouse window
    for mz in (-0.34, 0.34):
        B.box_minmax("stone_trim", -4.16, -4.00, 1.54, 2.08, mz - 0.04, mz + 0.04)
    B.cylinder("iron_wrought",  -6.15, 2.42, 3.72, 0.58, 0.13, 0.11, seg=8) # stovepipe funnel
    B.cylinder("cafe_awning",   -6.15, 3.18, 3.42, 0.58, 0.14, 0.14, seg=8) # red funnel band
    # Foredeck coiled hawser rope + mooring bollards & stern rudder tiller
    B.cylinder("cart_wood", 6.35, 0.78, 1.06, 0.0, 0.42, 0.38, seg=10)
    B.strut("cart_wood", (-7.65, 1.12, 0.0), (-6.60, 1.36, 0.0), 0.10, 0.10)
    for bx in (-7.4, 7.4):
        for bz in (-0.95, 0.95):
            B.cylinder("iron_wrought", bx, 0.76, 1.24, bz, 0.14, 0.16, seg=6)
    B.finalize_and_export(os.path.join(OUT_DIR, "paris_barge.glb"), "paris_barge")

    # Monumental Classical Parisian Limestone Statue on Sculpted Gabriel Neoclassical Pedestal (Place de la Concorde 8 Cities!)
    # True continuous curved ogee/cavetto/torus mouldings, engaged classical corner colonnettes, recessed arched cartouches & smooth sculpted allegorical statue (ZERO stacked box tiers!)
    B = MeshBuilder()
    rot_oct = math.pi / 8.0
    # 1) Curved Classical Base Plinth: ground foot -> bulging lower torus -> deep concave scotia shadow groove -> graceful S-curve ogee water-table -> recessed astragal neck!
    B.lathe_profile("stone_limestone", [
        (-0.08, 2.38), (0.20, 2.36), (0.26, 2.42), (0.36, 2.44), (0.46, 2.30), (0.50, 2.18),
    ], seg=8, rot_y=rot_oct)
    B.lathe_profile("nd_stone_soot", [
        (0.48, 2.16), (0.55, 1.94), (0.62, 1.90), (0.68, 2.04),
    ], seg=8, rot_y=rot_oct)  # deep concave curved scotia shadow line!
    B.lathe_profile("stone_trim", [
        (0.66, 2.06), (0.74, 2.02), (0.84, 1.84), (0.94, 1.66), (1.04, 1.56), (1.10, 1.60),
    ], seg=8, rot_y=rot_oct)  # sweeping classical ogee (cyma reversa) base moulding!
    B.lathe_profile("nd_stone_soot", [
        (1.08, 1.56), (1.14, 1.42), (1.20, 1.48),
    ], seg=8, rot_y=rot_oct)  # crisp dark lower die shadow necking!
    # 2) Gracefully Tapered Octagonal Pedestal Die with 8 Engaged Round Fluted Classical Corner Colonnettes & Carved Arched Cartouche Niches!
    B.lathe_profile("stone_limestone", [
        (1.18, 1.54), (2.20, 1.50), (3.18, 1.46),
    ], seg=8, rot_y=rot_oct)
    for k in range(8):
        ang = rot_oct + k * (math.pi / 4.0)
        cx_c, cz_c = math.cos(ang) * 1.46, math.sin(ang) * 1.46
        # Curved Attic column base + tapered round Tuscan shaft + flared echinus capital at all 8 pedestal corners!
        B.lathe_profile("stone_trim", [
            (1.18, 0.25), (1.26, 0.27), (1.34, 0.21), (1.42, 0.23), (1.48, 0.19),
            (2.94, 0.17), (3.02, 0.21), (3.10, 0.26), (3.18, 0.27),
        ], seg=10, cx=cx_c, cz=cz_c)
    # Recessed classical arched stone niches & sculpted bronze-gold city medallions on all 4 cardinal faces (N/S/E/W)!
    for axis_ch, sgn in (('z', 1.0), ('z', -1.0), ('x', 1.0), ('x', -1.0)):
        if axis_ch == 'z':
            z_face = sgn * 1.40
            # Recessed dark shadow niche cavity + curved arched stone hood + molded sill & raised sculpted bronze-gold cartouche
            B.box_minmax("nd_stone_soot",  -0.66, 0.66, 1.44, 2.74, z_face - 0.04, z_face + 0.04)
            B.box_minmax("stone_statue",   -0.56, 0.56, 1.52, 2.66, z_face + sgn * 0.02 - 0.03, z_face + sgn * 0.02 + 0.03)
            B.box_minmax("stone_trim",     -0.78, 0.78, 1.34, 1.48, z_face + sgn * 0.05 - 0.08, z_face + sgn * 0.05 + 0.08)
            B.arch_ring("stone_trim",       0.0,  2.54, z_face + sgn * 0.06, 0.52, 0.72, 0.18, axis='z', seg=10)
            B.box_minmax("bronze_dark",    -0.44, 0.44, 1.88, 2.36, z_face + sgn * 0.06 - 0.03, z_face + sgn * 0.06 + 0.03)
            B.box_minmax("gold_gilt",      -0.49, 0.49, 1.83, 1.90, z_face + sgn * 0.08 - 0.025, z_face + sgn * 0.08 + 0.025)
            B.box_minmax("gold_gilt",      -0.49, 0.49, 2.34, 2.41, z_face + sgn * 0.08 - 0.025, z_face + sgn * 0.08 + 0.025)
        else:
            x_face = sgn * 1.40
            B.box_minmax("nd_stone_soot",  x_face - 0.04, x_face + 0.04, 1.44, 2.74, -0.66, 0.66)
            B.box_minmax("stone_statue",   x_face + sgn * 0.02 - 0.03, x_face + sgn * 0.02 + 0.03, 1.52, 2.66, -0.56, 0.56)
            B.box_minmax("stone_trim",     x_face + sgn * 0.05 - 0.08, x_face + sgn * 0.05 + 0.08, 1.34, 1.48, -0.78, 0.78)
            B.arch_ring("stone_trim",      x_face + sgn * 0.06, 2.54, 0.0, 0.52, 0.72, 0.18, axis='x', seg=10)
            B.box_minmax("bronze_dark",    x_face + sgn * 0.06 - 0.03, x_face + sgn * 0.06 + 0.03, 1.88, 2.36, -0.44, 0.44)
            B.box_minmax("gold_gilt",      x_face + sgn * 0.08 - 0.025, x_face + sgn * 0.08 + 0.025, 1.83, 1.90, -0.49, 0.49)
            B.box_minmax("gold_gilt",      x_face + sgn * 0.08 - 0.025, x_face + sgn * 0.08 + 0.025, 2.34, 2.41, -0.49, 0.49)
    # 3) Bold Curved Classical Ogee/Cavetto Entablature & Sweeping Overhanging Cyma Cornice (strong shadow gorge + smooth S-curve crown!)
    B.lathe_profile("nd_stone_soot", [
        (3.16, 1.50), (3.24, 1.34), (3.36, 1.32), (3.48, 1.48), (3.56, 1.72),
    ], seg=8, rot_y=rot_oct)  # deep recessed dark concave cavetto shadow gorge beneath the overhang!
    # 16 sculpted curved modillion console brackets around the octagonal frieze catching sunlit relief against the dark shadow gorge
    for k in range(16):
        ang = (k + 0.5) * (math.pi / 8.0)
        mx_b, mz_b = math.cos(ang) * 1.62, math.sin(ang) * 1.62
        B.cylinder("stone_trim", mx_b, 3.32, 3.60, mz_b, 0.11, 0.16, seg=8)
    B.lathe_profile("stone_trim", [
        (3.52, 1.68), (3.60, 1.88), (3.70, 2.12), (3.82, 2.26), (3.92, 2.32), (4.00, 2.28),
    ], seg=8, rot_y=rot_oct)  # dramatic sweeping curved cyma recta overhanging cornice!
    B.lathe_profile("nd_stone_soot", [
        (3.98, 2.26), (4.04, 2.04),
    ], seg=8, rot_y=rot_oct)  # crisp upper shadow reveal
    B.lathe_profile("stone_statue", [
        (4.02, 2.10), (4.12, 1.82), (4.22, 1.54), (4.30, 1.42),
    ], seg=12)  # smooth curved classical cap bell!
    B.lathe_profile("stone_trim", [
        (4.28, 1.46), (4.36, 1.52), (4.44, 1.38), (4.52, 1.34),
    ], seg=16)  # smooth circular torus-and-cavetto classical statue drum socle!
    # 4) Smoothly Sculpted Monumental Seated French-City Allegorical Figure (continuous lathe drapery & smooth classical curves!)
    B.lathe_profile("stone_statue", [
        (4.48, 0.94), (4.72, 0.98), (5.05, 0.92), (5.26, 0.86),
    ], seg=16, cz=-0.16)  # curved classical stone throne drum
    B.lathe_profile("stone_statue", [
        (5.20, 0.72), (5.68, 0.66), (6.08, 0.56), (6.26, 0.34),
    ], seg=14, cz=-0.56)  # curved scalloped classical throne back
    for sx in (-0.74, 0.74):
        B.lathe_profile("stone_statue", [
            (4.92, 0.19), (5.28, 0.21), (5.58, 0.18), (5.68, 0.12),
        ], seg=10, cx=sx, cz=-0.10)  # scrolled classical throne armrests
    # Smooth continuous lathe-draped allegorical robe, waist, chest, sloping shoulders, neck, oval head & turreted mural crown!
    B.lathe_profile("stone_statue", [
        (4.48, 0.88), (4.86, 0.78), (5.28, 0.62), (5.56, 0.44), (5.84, 0.42),
        (6.18, 0.54), (6.40, 0.62), (6.54, 0.46), (6.64, 0.20),
    ], seg=16, cz=0.06)
    # Draped forward seated knees & pleated skirt folds
    B.lathe_profile("stone_statue", [
        (4.48, 0.38), (4.88, 0.34), (5.26, 0.30), (5.40, 0.22),
    ], seg=12, cx=-0.30, cz=0.64)
    B.lathe_profile("stone_statue", [
        (4.48, 0.38), (4.88, 0.34), (5.26, 0.30), (5.40, 0.22),
    ], seg=12, cx=0.30, cz=0.64)
    # Sculpted arms, gilt-bronze allegorical scepter & circular heraldic city shield
    B.strut("stone_statue",          (0.54, 6.38, 0.02), (0.92, 5.78, 0.40), 0.15)
    B.strut("stone_statue",          (0.92, 5.78, 0.40), (0.90, 6.52, 0.54), 0.13)
    B.cylinder("gold_gilt",          0.90, 4.48,  7.74,  0.54, 0.052, 0.042, seg=8)
    B.cylinder("gold_gilt",          0.90, 7.74,  8.08,  0.54, 0.13, 0.018, seg=8)
    B.strut("stone_statue",         (-0.54, 6.34, 0.02), (-0.86, 5.52, 0.40), 0.14)
    B.lathe_profile("stone_trim", [
        (4.56, 0.36), (5.08, 0.42), (5.60, 0.38), (5.72, 0.28),
    ], seg=14, cx=-0.88, cz=0.46)  # smooth oval classical heraldic shield
    # Smoothly contoured classical neck, oval head & turreted Parisian mural crown
    B.lathe_profile("stone_statue", [
        (6.58, 0.19), (6.76, 0.17), (6.90, 0.25), (7.10, 0.27), (7.28, 0.24), (7.38, 0.14),
    ], seg=16, cz=-0.02)
    B.lathe_profile("stone_trim", [
        (7.28, 0.26), (7.40, 0.29), (7.56, 0.31), (7.62, 0.26),
    ], seg=12, cz=-0.02)
    B.finalize_and_export(os.path.join(OUT_DIR, "paris_statue_monument.glb"), "paris_statue")

    # Authentic 1940s Occupied-Paris Wooden Horse-Drawn Supply Cart ("Charrette") with chunky oak felloes, 10 thick spokes & sleek 18 mm iron tire!
    B = MeshBuilder()
    for sz in (-0.95, 0.95):
        wr = 0.62
        n_rim = 16
        for k in range(n_rim):
            a0 = (k / n_rim) * math.tau
            a1 = ((k + 1) / n_rim) * math.tau
            # Chunky carved wooden wheel felloe rim (0.115 m thick oak!)
            p0 = (math.cos(a0) * wr, wr + math.sin(a0) * wr, sz)
            p1 = (math.cos(a1) * wr, wr + math.sin(a1) * wr, sz)
            B.strut("cart_wood", p0, p1, 0.115, 0.095)
            # Sleek authentic 18 mm steel-iron tire hoop hugging outside of oak felloe (ZERO cartoonish thick black tire!)
            t0 = (math.cos(a0) * (wr + 0.058), wr + math.sin(a0) * (wr + 0.058), sz)
            t1 = (math.cos(a1) * (wr + 0.058), wr + math.sin(a1) * (wr + 0.058), sz)
            B.strut("iron_wrought", t0, t1, 0.018, 0.096)
        # 10 sturdy turned oak spokes radiating from sculpted wooden nave hub
        for sk in range(10):
            sa = (sk / 10.0) * math.tau
            B.strut("cart_wood", (0.0, wr, sz), (math.cos(sa) * wr, wr + math.sin(sa) * wr, sz), 0.056, 0.052)
        B.box("cart_wood",    0.0, wr, sz, 0.24, 0.24, 0.28)
        B.box("iron_wrought", 0.0, wr, sz, 0.14, 0.14, 0.32)
    B.box_minmax("iron_wrought", -0.10, 0.10, 0.55, 0.70, -1.05, 1.05)
    # Slatted warm-oak cart bed + separated horizontal side-rail planks (visible daylight slats!) + vertical stanchions & iron corner bands + shafts!
    B.box_minmax("cart_wood", -1.65, 1.55, 0.72, 0.88, -0.82, 0.82)
    for sz in (-0.82, 0.82):
        for py0, py1 in [(0.90, 1.06), (1.11, 1.27), (1.32, 1.48)]:
            B.box_minmax("cart_wood", -1.65, 1.55, py0, py1, sz - 0.055, sz + 0.055)
        # Vertical outer timber stakes & forged iron corner brackets
        for sx_r in (-1.58, -0.56, 0.48, 1.48):
            B.box_minmax("cart_wood", sx_r - 0.05, sx_r + 0.05, 0.72, 1.54, sz - 0.075, sz + 0.075)
            B.box_minmax("iron_wrought", sx_r - 0.06, sx_r + 0.06, 0.86, 0.94, sz - 0.085, sz + 0.085)
            B.box_minmax("iron_wrought", sx_r - 0.06, sx_r + 0.06, 1.38, 1.46, sz - 0.085, sz + 0.085)
        # Parked unhitched cart shafts tilted cleanly down to rest on the cobblestones (ZERO shafts ending in mid-air!)
        B.strut("cart_wood", (1.48, 0.80, sz * 0.68), (2.78, 0.07, sz * 0.64), 0.095, 0.085)
        B.box_minmax("iron_wrought", 2.70, 2.84, 0.00, 0.12, sz * 0.64 - 0.05, sz * 0.64 + 0.05)  # iron shaft-tip resting shoe
    for py0, py1 in [(0.90, 1.06), (1.11, 1.27), (1.32, 1.48)]:
        B.box_minmax("cart_wood", -1.66, -1.54, py0, py1, -0.82, 0.82)
    # Cargo: warm oak wine barrels with iron hoops + burlap flour/potato sacks
    for bz_b in (-0.32, 0.36):
        B.cylinder("cart_wood",    -0.75, 0.88, 1.72, bz_b, 0.34, 0.32, seg=10)
        B.cylinder("iron_wrought", -0.75, 1.04, 1.10, bz_b, 0.35, 0.35, seg=10)
        B.cylinder("iron_wrought", -0.75, 1.48, 1.54, bz_b, 0.34, 0.34, seg=10)
    B.box_minmax("book_pages", 0.10, 1.25, 0.88, 1.42, -0.62, 0.62)
    B.box_minmax("book_pages", 0.25, 1.10, 1.40, 1.78, -0.45, 0.45)
    B.finalize_and_export(os.path.join(OUT_DIR, "paris_horse_cart.glb"), "paris_horse_cart")


def build_paris_patrol_boat():
    """
    Museum-grade 1944 Occupied-Paris Seine River Patrol Launch ("Vedette Fluviale / Hafenwachboot", 10.6 m x 2.74 m):
      - Forward = +Z (pointed raked bow stem), Stern = -Z (curved transom), Port/Starboard = +/-X, Up = +Y.
      - True 11-station lofted double-chine maritime hull with rust-red anti-fouling lower hull (y=-0.52..+0.18),
        crisp dark charcoal waterline boot-top (+0.18..+0.30), flared slate-grey riveted steel topsides (+0.30..+0.98..1.38),
        warm oak sheer gunwale rail, hanging dock fenders & brass-rimmed portholes.
      - Warm teak-planked foredeck & aft cockpit well-deck, bow anchor/cleats/coiled hawser, bow MG-34 ring mount.
      - Low-profile bridge-clearing armoured wheelhouse & cabin superstructure (max height 2.65 m — clears Pont de la
        Concorde's 3.30 m stone arch soffit cleanly with ZERO mast clipping through the bridge deck!).
    """
    B = MeshBuilder()

    # 11 longitudinal hull stations from stern transom (-4.85) to sharp raked bow stem (+5.75):
    # (z_keel, z_sheer, half_beam_keel, half_beam_wl, half_beam_sheer, y_sheer)
    stations = [
        (-4.85, -4.95, 0.62, 0.96, 1.06, 0.96),
        (-4.10, -4.15, 0.80, 1.16, 1.24, 0.94),
        (-2.80, -2.80, 0.92, 1.28, 1.36, 0.94),
        (-1.20, -1.20, 0.96, 1.32, 1.38, 0.96),
        ( 0.50,  0.50, 0.95, 1.30, 1.37, 1.00),
        ( 2.00,  2.05, 0.84, 1.18, 1.28, 1.06),
        ( 3.20,  3.35, 0.60, 0.92, 1.08, 1.14),
        ( 4.10,  4.35, 0.32, 0.56, 0.76, 1.22),
        ( 4.70,  5.05, 0.12, 0.28, 0.44, 1.30),
        ( 5.05,  5.50, 0.02, 0.08, 0.16, 1.36),
        ( 5.20,  5.75, 0.00, 0.00, 0.00, 1.40),
    ]

    def add_quad_raw(mat, p0, p1, p2, p3, out_hint=None):
        bm = B._bm(mat)
        uv_layer = bm.loops.layers.uv.verify()
        vs = [bm.verts.new(B.p(*pt)) for pt in (p0, p1, p2, p3)]
        try:
            f = bm.faces.new(vs)
        except ValueError:
            return
        f.normal_update()
        if out_hint is not None:
            tn = B.p(*out_hint)
            if f.normal.dot(tn) < 0.0:
                f.normal_flip()
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * 0.4, co.y * 0.4)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * 0.4, co.z * 0.4)
            else:
                loop[uv_layer].uv = (co.x * 0.4, co.z * 0.4)
        B.explicit_uv_faces.add((mat, f))

    def station_ring(st):
        zk, zs, b_k, b_wl, b_sh, y_sh = st
        z_wl = zk + (zs - zk) * 0.45
        z_bt = zk + (zs - zk) * 0.55
        y_k  = -0.50
        y_wl = 0.16 + max(0.0, (y_sh - 0.96) * 0.38)
        y_bt = y_wl + 0.12
        b_bt = b_wl + (b_sh - b_wl) * 0.25
        return {
            'k':  (b_k,  y_k,  zk),
            'wl': (b_wl, y_wl, z_wl),
            'bt': (b_bt, y_bt, z_bt),
            'sh': (b_sh, y_sh, zs),
        }

    rings = [station_ring(s) for s in stations]
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for sgn in (-1.0, 1.0):
            # 1) Anti-fouling rust-red lower hull (keel -> waterline)
            a0 = (sgn * r0['k'][0],  r0['k'][1],  r0['k'][2])
            a1 = (sgn * r1['k'][0],  r1['k'][1],  r1['k'][2])
            b0 = (sgn * r0['wl'][0], r0['wl'][1], r0['wl'][2])
            b1 = (sgn * r1['wl'][0], r1['wl'][1], r1['wl'][2])
            c0 = (sgn * r0['bt'][0], r0['bt'][1], r0['bt'][2])
            c1 = (sgn * r1['bt'][0], r1['bt'][1], r1['bt'][2])
            d0 = (sgn * r0['sh'][0], r0['sh'][1], r0['sh'][2])
            d1 = (sgn * r1['sh'][0], r1['sh'][1], r1['sh'][2])
            out_side = (sgn, -0.25, 0.0)
            out_top  = (sgn, 0.08, 0.0)
            add_quad_raw("cafe_awning",   a0, a1, b1, b0, out_hint=out_side)
            add_quad_raw("iron_wrought",  b0, b1, c1, c0, out_hint=out_top)
            add_quad_raw("roof_zinc_mid", c0, c1, d1, d0, out_hint=out_top)
            # Continuous warm oak sheerline gunwale cap rail & dark rubbing strake along hull flank!
            B.strut("wood_oak", d0, d1, 0.11, 0.08)
            rub0 = (sgn * (r0['sh'][0] + 0.04), r0['sh'][1] - 0.16, r0['sh'][2])
            rub1 = (sgn * (r1['sh'][0] + 0.04), r1['sh'][1] - 0.16, r1['sh'][2])
            B.strut("iron_wrought", rub0, rub1, 0.06, 0.06)

        # Warm weathered teak-planked deck surface spanning port <-> starboard between stations!
        pL0 = (-r0['sh'][0] * 0.96, r0['sh'][1] - 0.05, r0['sh'][2])
        pR0 = ( r0['sh'][0] * 0.96, r0['sh'][1] - 0.05, r0['sh'][2])
        pR1 = ( r1['sh'][0] * 0.96, r1['sh'][1] - 0.05, r1['sh'][2])
        pL1 = (-r1['sh'][0] * 0.96, r1['sh'][1] - 0.05, r1['sh'][2])
        add_quad_raw("wood_oak", pL0, pR0, pR1, pL1, out_hint=(0.0, 1.0, 0.0))
        # Bottom keel closing plate
        kL0 = (-r0['k'][0], r0['k'][1], r0['k'][2])
        kR0 = ( r0['k'][0], r0['k'][1], r0['k'][2])
        kR1 = ( r1['k'][0], r1['k'][1], r1['k'][2])
        kL1 = (-r1['k'][0], r1['k'][1], r1['k'][2])
        add_quad_raw("cafe_awning", kR0, kL0, kL1, kR1, out_hint=(0.0, -1.0, 0.0))

    # Stern transom vertical closure plates (3 maritime bands matching sides)
    rs = rings[0]
    add_quad_raw("cafe_awning",   (-rs['k'][0], rs['k'][1], rs['k'][2]), (rs['k'][0], rs['k'][1], rs['k'][2]),
                 (rs['wl'][0], rs['wl'][1], rs['wl'][2]), (-rs['wl'][0], rs['wl'][1], rs['wl'][2]), out_hint=(0.0, 0.0, -1.0))
    add_quad_raw("iron_wrought",  (-rs['wl'][0], rs['wl'][1], rs['wl'][2]), (rs['wl'][0], rs['wl'][1], rs['wl'][2]),
                 (rs['bt'][0], rs['bt'][1], rs['bt'][2]), (-rs['bt'][0], rs['bt'][1], rs['bt'][2]), out_hint=(0.0, 0.0, -1.0))
    add_quad_raw("roof_zinc_mid", (-rs['bt'][0], rs['bt'][1], rs['bt'][2]), (rs['bt'][0], rs['bt'][1], rs['bt'][2]),
                 (rs['sh'][0], rs['sh'][1], rs['sh'][2]), (-rs['sh'][0], rs['sh'][1], rs['sh'][2]), out_hint=(0.0, 0.0, -1.0))
    # Crisp steel stem-post cutting water cleanly at the bow & rudder blade at stern
    B.strut("iron_wrought", (0.0, -0.50, 5.20), (0.0, 1.44, 5.76), 0.08, 0.12)
    B.box_minmax("iron_wrought", -0.05, 0.05, -0.52, 0.25, -5.05, -4.60)  # rudder blade

    # 6 Hanging rope/rubber dock fenders + 6 brass-rimmed hull portholes along port & starboard flanks!
    for sgn in (-1.0, 1.0):
        for fz, fb in [(-3.4, 1.30), (-0.8, 1.39), (1.8, 1.30)]:
            B.cylinder("iron_wrought", sgn * (fb + 0.04), 0.34, 0.86, fz, 0.09, 0.09, seg=8)
        for pz, pb in [(-2.0, 1.36), (0.0, 1.38), (2.4, 1.24)]:
            B.box_minmax("gold_gilt",  sgn * pb - 0.03, sgn * pb + 0.03, 0.56, 0.78, pz - 0.11, pz + 0.11)
            B.box_minmax("glass_dark", sgn * (pb + 0.04) - 0.02, sgn * (pb + 0.04) + 0.02, 0.59, 0.75, pz - 0.08, pz + 0.08)

    # Raised forward bow coaming, anchor windlass, cleats, coiled hemp hawser & bow naval MG-34 turret ring!
    B.box_minmax("roof_zinc_mid", -0.22, 0.22, 1.18, 1.42, 4.35, 4.95)  # bow chain locker & windlass
    B.cylinder("book_pages", 0.0, 1.15, 1.30, 4.10, 0.28, 0.24, seg=10) # coiled hemp mooring hawser
    for bx, bz, by in [(-0.82, 3.45, 1.12), (0.82, 3.45, 1.12), (-0.92, -4.45, 0.94), (0.92, -4.45, 0.94)]:
        B.cylinder("iron_wrought", bx, by, by + 0.26, bz, 0.07, 0.09, seg=6)
    # Bow gun-mount ring + hooded naval MG-34 on foredeck (+3.1 m)
    B.cylinder("roof_zinc", 0.0, 1.05, 1.46, 3.10, 0.48, 0.46, seg=12)
    B.cylinder("iron_wrought", 0.0, 1.46, 1.78, 3.10, 0.08, 0.06, seg=8)
    B.box_minmax("iron_wrought", -0.24, 0.24, 1.56, 1.90, 3.16, 3.24)   # angled gun shield
    B.strut("iron_wrought", (0.0, 1.76, 3.05), (0.0, 1.82, 4.15), 0.06, 0.06)  # MG barrel forward!

    # Forward low crew cabin trunk (z = +0.75 .. +2.55, y = 0.98 .. 1.54) with pale cream trim, brass portholes & skylight
    B.box_minmax("roof_zinc",    -0.96, 0.96, 0.96, 1.48,  0.75, 2.55)
    B.box_minmax("stone_trim",   -1.00, 1.00, 1.46, 1.56,  0.70, 2.60)
    B.box_minmax("wood_oak",     -0.46, 0.46, 1.55, 1.68,  1.25, 2.15)  # deck skylight hatch
    B.box_minmax("glass_dark",   -0.36, 0.36, 1.66, 1.70,  1.34, 2.06)
    for sgn in (-1.0, 1.0):
        B.strut("wood_oak", (sgn * 0.88, 1.64, 0.85), (sgn * 0.88, 1.64, 2.45), 0.04, 0.04)  # grab rail
        for pz in (1.25, 2.05):
            B.box_minmax("gold_gilt",  sgn * 0.97 - 0.03, sgn * 0.97 + 0.03, 1.14, 1.36, pz - 0.12, pz + 0.12)
            B.box_minmax("glass_dark", sgn * 1.01 - 0.02, sgn * 1.01 + 0.02, 1.17, 1.33, pz - 0.09, pz + 0.09)

    # Low-Profile Armoured Wheelhouse / Bridge (z = -1.65 .. +0.85, max roof y = 2.26 m -> cleanly clears 3.30 m bridge arch!)
    B.box_minmax("roof_zinc",    -1.02, 1.02, 0.94, 2.18, -1.65, 0.85)
    B.box_minmax("stone_trim",   -1.08, 1.08, 2.16, 2.28, -1.72, 0.98)  # overhanging bridge brow / visor roof
    B.box_minmax("wood_oak",     -0.96, 0.96, 2.26, 2.32, -1.58, 0.82)  # weathered teak bridge roof deck
    # 5 deeply recessed mullioned bridge windows (3 forward facing bow + 2 wide port/starboard bridge windows!)
    for wx in (-0.64, 0.0, 0.64):
        B.box_minmax("glass_dark", wx - 0.24, wx + 0.24, 1.54, 2.04, 0.82, 0.90)
        B.box_minmax("stone_trim", wx - 0.28, wx + 0.28, 1.50, 1.56, 0.84, 0.91)
    for sgn in (-1.0, 1.0):
        B.box_minmax("glass_dark", sgn * 1.03 - 0.03, sgn * 1.03 + 0.03, 1.54, 2.04, -1.15, 0.45)
        B.box_minmax("stone_trim", sgn * 1.04 - 0.03, sgn * 1.04 + 0.03, 1.52, 2.06, -0.38, -0.30)  # side mullion
        # Port (red) & Starboard (green) navigation lamp housings on bridge brow!
        nav_mat = "shop_burgundy" if sgn < 0 else "shop_green"
        B.box_minmax(nav_mat, sgn * 1.04 - 0.08, sgn * 1.04 + 0.08, 1.98, 2.18, 0.62, 0.84)
        # Iconic white/red canvas lifebuoy rings mounted on BOTH sides of wheelhouse!
        B.box_minmax("stone_pale",  sgn * 1.05 - 0.04, sgn * 1.05 + 0.04, 1.08, 1.48, -1.42, -1.02)
        B.box_minmax("cafe_awning", sgn * 1.06 - 0.04, sgn * 1.06 + 0.04, 1.22, 1.34, -1.44, -1.00)
        # dark center hole (art pass 1: its outer face stood flush with the red band's at x = +-1.10 and z-fought:
        # 5 mm proud now)
        B.box_minmax("roof_zinc",   sgn * 1.07 - 0.03 * sgn, sgn * 1.07 + 0.035 * sgn, 1.18, 1.38, -1.32, -1.12)

    # Wheelhouse roof fittings: brass naval searchlight, compass binnacle, sloped diesel funnel & LOW river-bridge mast (max y = 2.66 m!)
    B.cylinder("gold_gilt",  0.42, 2.30, 2.52,  0.52, 0.07, 0.06, seg=8)
    B.cylinder("glass_warm", 0.42, 2.48, 2.66,  0.56, 0.14, 0.14, seg=10)   # glowing brass searchlight
    B.cylinder("gold_gilt", -0.38, 2.30, 2.54,  0.38, 0.10, 0.08, seg=8)    # brass compass binnacle
    # Sloped dark-iron diesel exhaust funnel (z = -1.98, max y = 2.52 m) + brass steam/air horn
    B.cylinder("iron_wrought", 0.0, 1.55, 2.52, -1.96, 0.24, 0.20, seg=10)
    B.cylinder("cafe_awning",  0.0, 2.24, 2.42, -1.96, 0.22, 0.21, seg=10)  # funnel red band
    B.cylinder("gold_gilt",    0.26, 2.10, 2.50, -1.86, 0.03, 0.03, seg=6)
    # Hinged low river-bridge signal mast (STRICTLY max y = 2.66 m -> 0.64 m BELOW Pont de la Concorde arch soffit! ZERO deck clipping!)
    B.strut("iron_wrought", (0.0, 2.28, -0.32), (0.0, 2.66, -0.68), 0.06, 0.06)
    B.strut("iron_wrought", (-0.58, 2.58, -0.58), (0.58, 2.58, -0.58), 0.035, 0.035)  # compact yardarm

    # Open aft cockpit well-deck (z = -4.35 .. -1.65): wooden bench coamings, engine-box grating & canvas supply crates + aft stern flagstaff!
    for sgn in (-1.0, 1.0):
        B.box_minmax("wood_oak", sgn * 0.88 - 0.16, sgn * 0.88 + 0.16, 0.94, 1.32, -4.15, -1.80)
    B.box_minmax("wood_oak",   -0.55, 0.55, 0.94, 1.42, -3.10, -2.05)  # raised aft engine hatch cover
    B.box_minmax("book_pages", -0.45, 0.42, 0.94, 1.38, -4.10, -3.30)  # canvas-tarped aft supplies
    # Low angled stern ensign staff (max y = 2.02 m) with red/cream maritime pennant
    B.strut("wood_oak", (0.0, 0.96, -4.75), (0.0, 2.02, -5.05), 0.04, 0.04)
    B.box_minmax("cafe_awning", -0.02, 0.02, 1.62, 1.98, -5.58, -5.02)

    B.finalize_and_export(os.path.join(OUT_DIR, "paris_patrol_boat.glb"), "paris_patrol_boat")


if __name__ == "__main__":
    import sys
    # PARIS_ONLY=build_x,build_y: run just those builders (art pass 1: rebuild single GLBs into PARIS_OUT_DIR)
    if os.environ.get("PARIS_ONLY"):
        for fn in os.environ["PARIS_ONLY"].split(","):
            globals()[fn.strip()]()
        print("[paris-glb] PARIS_ONLY exported:", os.environ["PARIS_ONLY"])
        sys.exit(0)
    if os.environ.get("ONLY_ARC") == "1":
        build_arc_de_triomphe()
        print("[paris-glb] ONLY_ARC exported.")
        sys.exit(0)
    if os.environ.get("ONLY_BOAT") == "1":
        build_paris_patrol_boat()
        print("[paris-glb] ONLY_BOAT exported.")
        sys.exit(0)
    build_eiffel_tower()
    build_notre_dame()
    build_conciergerie()
    build_arc_de_triomphe()
    build_haussmann(20.0, 11.0, "haussmann_block")
    build_haussmann(16.0, 12.0, "haussmann_corner_cafe", is_corner_cafe=True)
    build_haussmann(24.0, 12.0, "haussmann_kommandantur", is_kommandantur=True)
    build_haussmann_rotonde(18.0, 13.0, "haussmann_rotonde")
    build_haussmann_tall(14.0, 11.0, "haussmann_tall", shop_green=False)
    build_haussmann_tall(18.0, 10.5, "haussmann_shop", shop_green=True)
    build_haussmann_courtyard(26.0, 18.0, "haussmann_courtyard")
    build_paris_bridge(26.0, 10.6, 3, "pont_paris_3arch")
    build_paris_bridge(14.5, 7.4, 1, "pont_paris_1arch")
    build_paris_props()
    print("[paris-glb] DENSE PARIS URBAN FABRIC + MONUMENTS EXPORTED.")
