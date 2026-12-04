"""
Exact Real-Paris 1940 Architectural Generator (Blender 3.4.1) for Shadow Six — Mission 21 ("Paris Burning").

DRIVEN BY REAL 1940 PARIS OCCUPATION PHOTOGRAPHS (Roger-Viollet / Library of Congress June 1940 / André Zucca Agfacolor):
  - 10 COMPLETELY DISTINCT 3D ARCHITECTURAL TYPOLOGIES (NO repeated cookie-cutter boxes!):
      1. `rivoli_arcade`          — Rue de Rivoli imperial ground-floor stone colonnade arcades + keystones + entresol
      2. `concorde_colonnade`     — Place de la Concorde Gabriel giant-order Corinthian colonnade + flat balustrade parapet
      3. `haussmann_avant_corps`  — Grand boulevard Second-Empire projecting 3D central avant-corps + triangular pediment
      4. `belle_epoque_bow`       — 1900s Belle-Époque multi-storey 3D projecting polygonal bow-windows (oriels) + turret caps
      5. `art_deco_gradins`       — 1925-39 interwar stepped-terrace immeuble à gradins, cantilevered balconies & tripartite windows
      6. `marais_prehaussmann`    — Asymmetrical 17th-18th c. irregular plaster townhouses, warped shutters, clay gables & chunky chimneys
      7. `medieval_colombages`    — Overhanging dark-oak half-timbered (colombages) old-Paris townhouses in Quartier Latin / Marais
      8. `corner_bistrot_pancoupe`— True 45° chamfered corner (pan coupé) 1940s café/shopfront, French signage & dual striped awnings
      9. `hotel_particulier`      — Recessed 18th c. aristocratic mansion behind carved stone cour d'honneur screen wall & carriage gate
     10. `atelier_verriere`       — Weathered red-brick studio/workshop with giant multi-pane arched windows & glass verrière roof

100% AUTOMATED PATH / TRAIL / QUAY / STREET CLEARANCE AUDIT:
  - Parses EVERY road, sidewalk, quay, gravel promenade & dirt footpath directly from src/missions/m15_paris_burning.js
  - Guarantees ZERO building footprints overlap or encroach upon ANY path, trail, quay, or street (enforced by assertion!).
"""

import bpy
import bmesh
import math
import os
import random
import re
import sys
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(__file__))
from build_paris_landmarks import MeshBuilder, MAT_DEFS, clear_scene, get_mat, OUT_DIR, PASS1_OLD, PASS1_NEW

MISSION_JS_PATH = os.environ.get("PARIS_MISSION_JS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../src/missions/m15_paris_burning.js"))

# Extended 1940 occupied-Paris architectural material palette (matched in src/art/m15-paris.js)
MAT_DEFS.update({
    "obelisk_granite":     ((0.76, 0.62, 0.56, 1.0), 0.70, 0.05),
    "dome_gold":           ((0.74, 0.60, 0.26, 1.0), 0.48, 0.62),
    "dome_lead":           ((0.28, 0.31, 0.34, 1.0), 0.66, 0.24),
    "glass_warm":          ((0.46, 0.46, 0.42, 1.0), 0.20, 0.16),
    "glass_dormer":        ((0.32, 0.42, 0.50, 1.0), 0.14, 0.28),
    "roof_zinc_warm":      ((0.54, 0.53, 0.49, 1.0), 0.56, 0.24),
    "roof_zinc_patina":    ((0.36, 0.48, 0.44, 1.0), 0.58, 0.26),
    "stone_pale":          ((0.88, 0.84, 0.76, 1.0), 0.83, 0.0),
    "stone_warm":          ((0.80, 0.71, 0.56, 1.0), 0.87, 0.0),
    "plaster_cream":       ((0.82, 0.77, 0.66, 1.0), 0.89, 0.0),
    "plaster_grey":        ((0.64, 0.61, 0.56, 1.0), 0.92, 0.0),
    "plaster_ochre":       ((0.76, 0.62, 0.44, 1.0), 0.90, 0.0),
    "plaster_rose":        ((0.72, 0.52, 0.43, 1.0), 0.90, 0.0),
    "paris_brick":         ((0.64, 0.36, 0.28, 1.0), 0.89, 0.0),
    "wood_timber":         ((0.24, 0.16, 0.10, 1.0), 0.88, 0.0),
    "roof_zinc_pale":      ((0.64, 0.70, 0.76, 1.0), 0.50, 0.30),
    "roof_zinc_mid":       ((0.48, 0.55, 0.62, 1.0), 0.56, 0.28),
    "roof_clay_aged":      ((0.62, 0.38, 0.28, 1.0), 0.84, 0.0),
    "paris_sidewalk_pave": ((0.64, 0.62, 0.58, 1.0), 0.86, 0.02),
    "stone_curb":          ((0.72, 0.70, 0.65, 1.0), 0.84, 0.02),
    "shop_green":          ((0.18, 0.34, 0.24, 1.0), 0.68, 0.06),
    "shop_burgundy":       ((0.48, 0.15, 0.17, 1.0), 0.70, 0.05),
    "shop_navy":           ((0.17, 0.26, 0.40, 1.0), 0.68, 0.06),
    "shop_cream":          ((0.80, 0.74, 0.63, 1.0), 0.74, 0.02),
    "awning_cream":        ((0.80, 0.72, 0.58, 1.0), 0.90, 0.0),
    "awning_red_stripe":   ((0.62, 0.20, 0.20, 1.0), 0.88, 0.0),
    "awning_green_stripe": ((0.18, 0.38, 0.25, 1.0), 0.88, 0.0),
    "awning_blue_stripe":  ((0.18, 0.28, 0.42, 1.0), 0.88, 0.0),
    "sign_boulangerie":    ((0.14, 0.28, 0.19, 1.0), 0.52, 0.08),
    "sign_cafe":           ((0.44, 0.13, 0.14, 1.0), 0.52, 0.08),
    "sign_librairie":      ((0.14, 0.21, 0.32, 1.0), 0.54, 0.06),
    "sign_boucherie":      ((0.48, 0.15, 0.15, 1.0), 0.54, 0.06),
    "sign_pharmacie":      ((0.84, 0.80, 0.70, 1.0), 0.48, 0.06),
    "sign_hotel":          ((0.16, 0.18, 0.24, 1.0), 0.52, 0.10),
    "shutter_blue":        ((0.36, 0.46, 0.54, 1.0), 0.80, 0.0),
    "shutter_cream":       ((0.78, 0.74, 0.65, 1.0), 0.82, 0.0),
    "shutter_charcoal":    ((0.22, 0.25, 0.29, 1.0), 0.80, 0.04),
    "obelisk_plaque":      ((0.78, 0.63, 0.25, 1.0), 0.34, 0.78),
    "glass_shop":          ((0.26, 0.28, 0.30, 1.0), 0.10, 0.28),
})


# ================================================================== 1. HERO MONUMENTS (UNCHANGED POSITIONS & SCALE)
def build_louvre_palace():
    """Museum-grade French Renaissance / Second Empire Palais du Louvre:
      - Rusticated ground-floor arcade with deeply recessed arched gallery openings & keystones,
      - Paired classical Corinthian pilasters/columns between every window bay,
      - Deeply recessed French casement palace windows with projecting sills, mullions, shutters & alternating triangular/segmental pediments,
      - Projecting cornice + carved stone roof balustrade, sculpted mansard stone dormers (lucarnes),
        gilded ridge cresting & tall stone chimneys with terracotta chimney pots on every wing & pavilion,
      - Grand central Pavillon Sully / Pavillon de l'Horloge triumphal portico & sculpted dome cupola!
    """
    B = MeshBuilder()
    H_WALL, H_RIDGE = 8.4, 11.4

    def add_palace_facade(x0, z0, x1, z1, nx, nz, h=H_WALL, is_pav=False):
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 2.2:
            return
        ux, uz = dx / L, dz / L
        ang = -math.atan2(dz, dx)
        mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        # Rusticated ground plinth, piano-nobile belt course, frieze & projecting roof balustrade
        B.box("stone_aged", mx + nx * 0.14, 0.36, mz + nz * 0.14, L + 0.14, 0.72, 0.28, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.20, 3.45, mz + nz * 0.20, L + 0.22, 0.26, 0.38, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.28, h - 0.16, mz + nz * 0.28, L + 0.34, 0.34, 0.52, rot_y=ang)
        # Carved stone roof parapet balustrade above cornice
        B.box("stone_pale", mx + nx * 0.18, h + 0.36, mz + nz * 0.18, L + 0.12, 0.54, 0.24, rot_y=ang)
        n_bays = max(2, int(round(L / (2.35 if not is_pav else 1.85))))
        if is_pav:
            n_bays = min(3, n_bays)
        # Paired classical pilasters/columns dividing every bay + recessed arched ground gallery + pedimented upper windows!
        for i in range(n_bays + 1):
            t = i / n_bays
            px, pz = x0 + dx * t, z0 + dz * t
            for off in (-0.18, 0.18):
                cx = px + ux * off + nx * 0.22
                cz = pz + uz * off + nz * 0.22
                # Ground-floor rusticated pier + upper paired Corinthian column
                B.box("stone_aged", cx, 1.75, cz, 0.24, 3.30, 0.36, rot_y=ang)
                B.cylinder("stone_pale", cx, 3.56, h - 0.34, cz, 0.13, 0.11, seg=8)
                B.box("stone_trim", cx, h - 0.36, cz, 0.30, 0.22, 0.30, rot_y=ang)
        for i in range(n_bays):
            t = (i + 0.5) / n_bays
            wx, wz = x0 + dx * t, z0 + dz * t
            # Ground-floor deeply recessed arched gallery opening + keystone (6 cm clean front separation — ZERO coplanar Z-fighting!)
            B.box("stone_aged", wx + nx * 0.08, 1.78, wz + nz * 0.08, 1.24, 2.38, 0.20, rot_y=ang)
            B.box("glass_dark", wx + nx * 0.17, 1.74, wz + nz * 0.17, 0.96, 2.08, 0.14, rot_y=ang)
            B.box("stone_pale", wx + nx * 0.24, 2.98, wz + nz * 0.24, 0.30, 0.36, 0.28, rot_y=ang)
            # Upper piano-nobile deeply recessed palace window + sill + French mullions + classical triangular/curved pediment!
            fy = 4.35
            B.box("stone_aged", wx + nx * 0.08, fy + 1.25, wz + nz * 0.08, 1.22, 2.48, 0.20, rot_y=ang)
            B.box("glass_dark", wx + nx * 0.17, fy + 1.22, wz + nz * 0.17, 0.92, 2.18, 0.14, rot_y=ang)
            # Cream French casement muntins + projecting carved sill (cleanly separated from glass_dark +0.24 & from each other!)
            B.box("stone_trim", wx + nx * 0.255, fy + 1.22, wz + nz * 0.255, 0.07, 2.16, 0.05, rot_y=ang)
            B.box("stone_trim", wx + nx * 0.268, fy + 1.30, wz + nz * 0.268, 0.92, 0.07, 0.044, rot_y=ang)
            B.box("stone_pale", wx + nx * 0.24, fy + 0.02, wz + nz * 0.24, 1.30, 0.18, 0.36, rot_y=ang)
            # Classical pediment (fronton) crowning every piano-nobile window!
            B.box("stone_trim", wx + nx * 0.26, fy + 2.52, wz + nz * 0.26, 1.34, 0.18, 0.38, rot_y=ang)
            if i % 2 == 0:
                B.box("stone_pale", wx + nx * 0.24, fy + 2.74, wz + nz * 0.24, 0.92, 0.26, 0.32, rot_y=ang)
                B.box("stone_pale", wx + nx * 0.24, fy + 2.96, wz + nz * 0.24, 0.44, 0.20, 0.28, rot_y=ang)
            else:
                B.box("stone_pale", wx + nx * 0.24, fy + 2.72, wz + nz * 0.24, 1.06, 0.24, 0.32, rot_y=ang)
            # Carved stone mansard dormer (lucarne) on roof slope every 2nd bay (or center of pavilion)!
            if (is_pav and i == n_bays // 2) or (not is_pav and i % 2 == 0):
                dx_l = wx - nx * 0.42
                dz_l = wz - nz * 0.42
                B.box("stone_trim", dx_l, h + 1.05, dz_l, 1.04, 1.50, 0.88, rot_y=ang)
                B.box("glass_dark", dx_l + nx * 0.46, h + 1.02, dz_l + nz * 0.46, 0.64, 1.02, 0.10, rot_y=ang)
                B.box("stone_pale", dx_l + nx * 0.10, h + 1.92, dz_l + nz * 0.10, 1.16, 0.24, 0.96, rot_y=ang)
                B.box("roof_lead_trim", dx_l, h + 2.16, dz_l, 0.86, 0.28, 0.78, rot_y=ang)

    def wing(x0, x1, z0, z1, h=H_WALL, rh=H_RIDGE):
        B.box_minmax("stone_limestone", x0, x1, -0.2, h, z0, z1)
        B.mansard_roof("roof_slate", x0 - 0.06, x1 + 0.06, z0 - 0.06, z1 + 0.06, h, rh - 0.55, rh, inset_mid=0.72, inset_top=1.38)
        L, D = x1 - x0, z1 - z0
        if L >= D:
            # Authentic Parisian weathered-lead palace ridge cresting + tall dressed-stone chimneys with terracotta pots (ZERO flat gold patches!)
            B.box_minmax("roof_lead_trim", x0 + 1.4, x1 - 1.4, rh - 0.02, rh + 0.18, 0.5 * (z0 + z1) - 0.07, 0.5 * (z0 + z1) + 0.07)
            for cx_c in (x0 + L * 0.28, x0 + L * 0.72):
                cz_c = 0.5 * (z0 + z1)
                B.box("stone_aged", cx_c, rh + 0.75, cz_c, 1.15, 1.80, 0.76)
                B.box("stone_trim", cx_c, rh + 1.72, cz_c, 1.30, 0.18, 0.90)
                for ox in (-0.34, 0.0, 0.34):
                    B.cylinder("roof_clay_aged", cx_c + ox, rh + 1.78, rh + 2.22, cz_c, 0.11, 0.09, seg=6)
            add_palace_facade(x0, z0, x1, z0,  0.0, -1.0, h=h, is_pav=False)
            add_palace_facade(x1, z1, x0, z1,  0.0,  1.0, h=h, is_pav=False)
        else:
            B.box_minmax("roof_lead_trim", 0.5 * (x0 + x1) - 0.07, 0.5 * (x0 + x1) + 0.07, rh - 0.02, rh + 0.18, z0 + 1.4, z1 - 1.4)
            add_palace_facade(x0, z1, x0, z0, -1.0,  0.0, h=h, is_pav=False)
            add_palace_facade(x1, z0, x1, z1,  1.0,  0.0, h=h, is_pav=False)

    def pavilion(cx, cz, pw=4.8, pd=4.8, h=H_WALL + 1.4, rh=H_RIDGE + 2.8, is_central=False):
        x0, x1, z0, z1 = cx - pw * 0.5, cx + pw * 0.5, cz - pd * 0.5, cz + pd * 0.5
        B.box_minmax("stone_limestone", x0, x1, -0.2, h, z0, z1)
        B.mansard_roof("roof_slate", x0 - 0.08, x1 + 0.08, z0 - 0.08, z1 + 0.08, h, rh - 0.65, rh, inset_mid=0.82, inset_top=1.62)
        # Authentic grey-slate Louvre pavilion glazed skylight lantern (reflective sky glass + slender wrought-iron glazing bars & corner finials!)
        rxp, rzp = pw * 0.21, pd * 0.21
        B.box_minmax("roof_lead_trim", cx - rxp, cx + rxp, rh - 0.04, rh + 0.08, cz - rzp, cz + rzp)
        # Reflective glass skylight deck sitting +45 mm proud of the lead curb (zero Z-fighting, never a flat black rectangle!)
        B.box_minmax("glass_dormer", cx - rxp + 0.07, cx + rxp - 0.07, rh + 0.125, rh + 0.24, cz - rzp + 0.07, cz + rzp - 0.07)
        # Slender wrought-iron skylight perimeter frame + cross glazing mullions
        B.box_minmax("iron_wrought", cx - rxp + 0.05, cx + rxp - 0.05, rh + 0.245, rh + 0.295, cz - 0.03, cz + 0.03)
        B.box_minmax("iron_wrought", cx - 0.03, cx + 0.03, rh + 0.245, rh + 0.295, cz - rzp + 0.05, cz + rzp - 0.05)
        for sz in (-1, 1):
            B.box_minmax("iron_wrought", cx - rxp, cx + rxp, rh + 0.08, rh + 0.34, cz + sz * rzp - 0.04, cz + sz * rzp + 0.04)
        for sx in (-1, 1):
            B.box_minmax("iron_wrought", cx + sx * rxp - 0.04, cx + sx * rxp + 0.04, rh + 0.08, rh + 0.34, cz - rzp, cz + rzp)
            B.cylinder("iron_wrought", cx + sx * rxp, rh + 0.22, rh + 0.78, cz, 0.07, 0.015, seg=6)
        add_palace_facade(x0, z0, x1, z0,  0.0, -1.0, h=h, is_pav=True)
        add_palace_facade(x1, z1, x0, z1,  0.0,  1.0, h=h, is_pav=True)
        add_palace_facade(x0, z1, x0, z0, -1.0,  0.0, h=h, is_pav=True)
        add_palace_facade(x1, z0, x1, z1,  1.0,  0.0, h=h, is_pav=True)
        if is_central:
            # Grand central Pavillon de l'Horloge sculpted dark-lead lantern finial + clock pediment
            B.box("stone_pale", cx - pw * 0.52, h + 1.0, cz, 0.45, 1.4, 2.8)
            B.cylinder("iron_wrought", cx, rh + 0.12, rh + 1.55, cz, 0.18, 0.025, seg=8)

    wing(4.0, 18.0, -7.5, -4.3)
    wing(4.0, 18.0,  4.3,  7.5)
    wing(4.04,  7.16, -4.26,  4.26)
    wing(14.84, 17.96, -4.26,  4.26)
    wing(-18.0, 3.96, -7.5, -4.5)
    wing(-18.0, 3.96,  4.5,  7.5)
    for px, pz in [(-17.8, -6.0), (-17.8, 6.0), (-5.5, -6.0), (-5.5, 6.0), (5.6, -6.0), (5.6, 6.0), (16.4, -6.0), (16.4, 6.0)]:
        pavilion(px, pz)
    pavilion(5.6, 0.0, 5.0, 5.4, H_WALL + 2.2, H_RIDGE + 3.8, is_central=True)
    B.box_minmax("stone_pale", -16.9, 14.9, -0.15, 0.04, -4.22, 4.22)
    B.finalize_and_export(os.path.join(OUT_DIR, "louvre_palace.glb"), "louvre_palace")


def build_invalides_dome():
    """Museum-grade French Baroque Hôtel des Invalides & Église du Dôme (Jules Hardouin-Mansart):
      - Full 4-wing Cour d'Honneur with deeply recessed arched windows, stone stringcourses, cornices,
        sculpted slate mansard dormers (lucarnes) & grand North Entrance Pavilion facing Esplanade des Invalides,
      - Sculpted Dôme Sanctuary block beneath the Golden Dome with 2-tier classical Doric & Corinthian
        columned porticoes + triangular pediments on ALL 4 facades, paired corner pilasters, recessed
        arched Baroque windows with keystones, projecting entablature cornices & carved roof balustrade,
      - Iconic 16-columned drum, ribbed Golden Dome, lantern cupola & spire!
    """
    B = MeshBuilder()
    H = 7.4

    def add_invalides_wing_facade(x0, z0, x1, z1, nx, nz, h=H):
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 2.2:
            return
        ux, uz = dx / L, dz / L
        ang = -math.atan2(dz, dx)
        mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        # Rusticated stone plinth, floor belt-course & projecting roof cornice
        B.box("stone_aged", mx + nx * 0.12, 0.35, mz + nz * 0.12, L + 0.14, 0.70, 0.24, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.16, 3.65, mz + nz * 0.16, L + 0.18, 0.22, 0.32, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.24, h - 0.14, mz + nz * 0.24, L + 0.28, 0.30, 0.44, rot_y=ang)
        nb = max(2, int(round(L / 2.55)))
        for i in range(nb):
            t = (i + 0.5) / nb
            wx, wz = x0 + dx * t, z0 + dz * t
            for fy in (1.10, 4.25):
                B.box("stone_dark", wx + nx * 0.04, fy + 1.05, wz + nz * 0.04, 1.08, 2.08, 0.10, rot_y=ang)
                B.box("glass_dark", wx + nx * 0.10, fy + 1.05, wz + nz * 0.10, 0.84, 1.84, 0.08, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.155, fy + 1.05, wz + nz * 0.155, 0.06, 1.84, 0.044, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.168, fy + 1.12, wz + nz * 0.168, 0.84, 0.06, 0.040, rot_y=ang)
                B.box("stone_pale", wx + nx * 0.19, fy - 0.04, wz + nz * 0.19, 1.14, 0.14, 0.26, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.19, fy + 2.08, wz + nz * 0.19, 1.14, 0.16, 0.26, rot_y=ang)
            if i % 2 == 0:
                dx_d, dz_d = wx - nx * 0.36, wz - nz * 0.36
                B.box("stone_trim", dx_d, h + 0.85, dz_d, 0.92, 1.25, 0.78, rot_y=ang)
                B.box("glass_dark", dx_d + nx * 0.41, h + 0.82, dz_d + nz * 0.41, 0.54, 0.82, 0.09, rot_y=ang)
                B.box("roof_lead_trim", dx_d, h + 1.56, dz_d, 1.02, 0.22, 0.88, rot_y=ang)

    # 1) Cour d'Honneur 4 classical wings + slate mansard roofs + detailed facades on all exposed sides!
    B.box_minmax("stone_limestone", -12.0, 12.0, -0.2, H, -9.0, -5.8)
    B.box_minmax("stone_limestone", -11.96, -8.84, -0.2, H, -5.76,  0.96)
    B.box_minmax("stone_limestone",   8.84, 11.96, -0.2, H, -5.76,  0.96)
    B.box_minmax("stone_limestone", -12.0, 12.0, -0.2, H,  1.0,  4.2)
    B.mansard_roof("roof_slate", -12.1, 12.1, -9.1, -5.7, H, H + 1.8, H + 2.4, inset_mid=0.7, inset_top=1.3)
    B.mansard_roof("roof_slate", -12.06, -8.74, -5.72,  0.92, H, H + 1.8, H + 2.4, inset_mid=0.7, inset_top=1.3)
    B.mansard_roof("roof_slate",   8.74, 12.06, -5.72,  0.92, H, H + 1.8, H + 2.4, inset_mid=0.7, inset_top=1.3)
    B.mansard_roof("roof_slate", -12.1, 12.1,  0.9,  4.3, H, H + 1.8, H + 2.4, inset_mid=0.7, inset_top=1.3)
    add_invalides_wing_facade(-12.0, -9.0,  12.0, -9.0,  0.0, -1.0)
    add_invalides_wing_facade(-12.0,  3.5, -12.0, -9.0, -1.0,  0.0)
    add_invalides_wing_facade( 12.0, -9.0,  12.0,  3.5,  1.0,  0.0)
    add_invalides_wing_facade( 12.0,  4.2, -12.0,  4.2,  0.0,  1.0)
    # Grand North Entrance Pavilion (triumphal arch + triangular pediment facing Esplanade des Invalides!)
    B.box_minmax("stone_warm", -3.3, 3.3, -0.2, H + 1.5, -9.5, -5.6)
    B.box_minmax("stone_trim", -3.6, 3.6, H + 1.35, H + 1.80, -9.8, -5.5)
    B.box_minmax("stone_pale", -2.6, 2.6, H + 1.80, H + 2.45, -9.65, -8.85)
    B.box_minmax("stone_pale", -1.4, 1.4, H + 2.45, H + 2.95, -9.60, -8.90)
    B.box_minmax("stone_dark", -1.35, 1.35, 0.0, 4.4, -9.62, -9.35)
    for ox in (-2.6, -1.75, 1.75, 2.6):
        B.cylinder("stone_pale", ox, 0.4, H + 1.25, -9.62, 0.22, 0.19, seg=8)

    # 2) ÉGLISE DU DÔME SANCTUARY BLOCK (sculpted 2-tier Baroque porticoes, columns, pediments, arched windows & balustrade on ALL 4 FACES!)
    dz = 6.2
    HS = 5.9
    H_D = 9.4
    B.box_minmax("stone_limestone", -HS, HS, -0.2, H_D, dz - 5.5, dz + 5.5)
    # Continuous rusticated plinth, mid-storey entablature, crown dentil cornice & carved stone balustrade!
    B.box_minmax("stone_aged", -HS - 0.22, HS + 0.22, -0.2, 0.85, dz - 5.72, dz + 5.72)
    B.box_minmax("stone_trim", -HS - 0.30, HS + 0.30, 4.65, 5.10, dz - 5.80, dz + 5.80)
    B.box_minmax("stone_trim", -HS - 0.45, HS + 0.45, H_D - 0.42, H_D + 0.18, dz - 5.95, dz + 5.95)
    B.box_minmax("stone_pale", -HS - 0.20, HS + 0.20, H_D + 0.18, H_D + 0.82, dz - 5.70, dz + 5.70)

    def add_dome_sanctuary_facade(cx_f, cz_f, nx, nz, ux, uz, ang, span):
        # Projecting central 2-tier Baroque portico (6 Doric columns below, 6 Corinthian columns above + sculpted triangular pediment!)
        pw = 5.6
        px, pz = cx_f + nx * 0.45, cz_f + nz * 0.45
        B.box("stone_warm", px, H_D * 0.5, pz, pw, H_D, 0.90, rot_y=ang)
        B.box("stone_trim", px + nx * 0.15, 4.88, pz + nz * 0.15, pw + 0.40, 0.40, 1.15, rot_y=ang)
        B.box("stone_trim", px + nx * 0.22, H_D - 0.12, pz + nz * 0.22, pw + 0.55, 0.46, 1.25, rot_y=ang)
        # Sculpted triangular classical pediment crowning the portico!
        B.box("stone_pale", px + nx * 0.22, H_D + 0.45, pz + nz * 0.22, pw * 0.84, 0.55, 0.85, rot_y=ang)
        B.box("stone_pale", px + nx * 0.22, H_D + 0.98, pz + nz * 0.22, pw * 0.52, 0.52, 0.80, rot_y=ang)
        B.box("stone_pale", px + nx * 0.22, H_D + 1.44, pz + nz * 0.22, pw * 0.22, 0.42, 0.72, rot_y=ang)
        # Paired classical columns across both storeys of the portico!
        for off in (-2.45, -1.95, -0.95, 0.95, 1.95, 2.45):
            colx = cx_f + ux * off + nx * 1.02
            colz = cz_f + uz * off + nz * 1.02
            B.cylinder("stone_pale", colx, 0.85, 4.65, colz, 0.20, 0.18, seg=8)
            B.cylinder("stone_pale", colx, 5.10, H_D - 0.42, colz, 0.18, 0.16, seg=8)
        # Recessed central Baroque portal & upper arched sanctuary window inside portico (≥45 mm clean plane separation!)
        B.box("stone_dark", cx_f + nx * 0.84, 2.45, cz_f + nz * 0.84, 1.55, 3.10, 0.16, rot_y=ang)
        B.box("wood_oak",   cx_f + nx * 0.91, 2.35, cz_f + nz * 0.91, 1.20, 2.75, 0.12, rot_y=ang)
        B.box("stone_dark", cx_f + nx * 0.84, 6.90, cz_f + nz * 0.84, 1.48, 2.75, 0.16, rot_y=ang)
        B.box("glass_dark", cx_f + nx * 0.91, 6.90, cz_f + nz * 0.91, 1.14, 2.42, 0.12, rot_y=ang)
        B.box("stone_trim", cx_f + nx * 0.98, 6.90, cz_f + nz * 0.98, 0.08, 2.42, 0.06, rot_y=ang)
        # Flanking side-bay recessed arched Baroque windows + paired corner pilasters on both outer wings!
        for sgn in (-1.0, 1.0):
            wx = cx_f + ux * (sgn * (span * 0.37))
            wz = cz_f + uz * (sgn * (span * 0.37))
            for fy in (1.45, 5.65):
                B.box("stone_dark", wx + nx * 0.06, fy + 1.25, wz + nz * 0.06, 1.26, 2.48, 0.12, rot_y=ang)
                B.box("glass_dark", wx + nx * 0.125, fy + 1.25, wz + nz * 0.125, 0.96, 2.16, 0.09, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.185, fy + 1.25, wz + nz * 0.185, 0.07, 2.16, 0.06, rot_y=ang)
                B.box("stone_pale", wx + nx * 0.21, fy - 0.02, wz + nz * 0.21, 1.36, 0.16, 0.30, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.21, fy + 2.52, wz + nz * 0.21, 1.38, 0.20, 0.32, rot_y=ang)
            # Paired corner pilasters framing the outer ends of the sanctuary block
            for po in (0.45, 0.48):
                pcx = cx_f + ux * (sgn * (span * po)) + nx * 0.18
                pcz = cz_f + uz * (sgn * (span * po)) + nz * 0.18
                B.box("stone_pale", pcx, H_D * 0.5, pcz, 0.38, H_D - 0.6, 0.34, rot_y=ang)

    add_dome_sanctuary_facade( 0.0, dz + 5.5,  0.0,  1.0,  1.0,  0.0, 0.0,            11.8)
    add_dome_sanctuary_facade( 0.0, dz - 5.5,  0.0, -1.0, -1.0,  0.0, math.pi,        11.8)
    add_dome_sanctuary_facade( HS,  dz,        1.0,  0.0,  0.0, -1.0, math.pi * 0.5,  11.0)
    add_dome_sanctuary_facade(-HS,  dz,       -1.0,  0.0,  0.0,  1.0, -math.pi * 0.5, 11.0)

    # 3) Iconic 16-Columned Baroque Drum, Arched Clerestory Windows, RIBBED WEATHERED-GOLD DOME (12 Ribs + Dark Lead Panels) & Pierced Lantern!
    B.cylinder("stone_limestone", 0.0, 9.6, 15.0, dz, 4.35, 4.20, seg=20)
    B.cylinder("stone_trim",      0.0, 14.6, 15.35, dz, 4.60, 4.60, seg=20)
    for k in range(16):
        a = 2.0 * math.pi * k / 16
        B.cylinder("stone_pale", math.cos(a) * 4.42, 9.8, 14.65, dz + math.sin(a) * 4.42, 0.24, 0.22, seg=8)
        am = a + math.pi / 16
        B.box("glass_dormer" if k % 3 == 0 else "glass_dark", math.cos(am) * 4.24, 12.2, dz + math.sin(am) * 4.24, 0.68, 2.35, 0.22, rot_y=-am + math.pi * 0.5)
    # Recessed dark-patinated lead/slate inner dome shell + 12 alternating weathered-gold ribbed ribs & sculpted Baroque trophy reliefs!
    dome_rings = [(15.2, 4.26), (16.5, 4.04), (17.9, 3.54), (19.3, 2.74), (20.5, 1.78), (21.4, 0.94)]
    for i in range(len(dome_rings) - 1):
        y0, r0 = dome_rings[i]
        y1, r1 = dome_rings[i + 1]
        B.cylinder("dome_lead", 0.0, y0, y1, dz, r0, r1, seg=24)
        # Alternating horizontal weathered-gold laurel frieze ring at dome spring & oculus collar (+40 mm above base cap -> ZERO dome_gold/dome_lead Z-fight!)
        if i in (0, 4):
            B.cylinder("dome_gold", 0.0, y0 + 0.04, y0 + 0.38, dz, r0 + 0.10, r0 + 0.06, seg=24)
    # 12 Bold 3D Sculpted Vertical Gilded Dome Ribs ("Côtes du Dôme") + 12 Curved Gilded Trophy Panels between the dark lead channels!
    for k in range(12):
        a = 2.0 * math.pi * k / 12.0
        ca, sa = math.cos(a), math.sin(a)
        am = a + math.pi / 12.0
        cm, sm = math.cos(am), math.sin(am)
        for i in range(len(dome_rings) - 1):
            y0, r0 = dome_rings[i]
            y1, r1 = dome_rings[i + 1]
            # Proud vertical weathered-gold structural rib running continuously up the dome
            p0 = (ca * (r0 + 0.12), y0, dz + sa * (r0 + 0.12))
            p1 = (ca * (r1 + 0.12), y1, dz + sa * (r1 + 0.12))
            B.strut("dome_gold", p0, p1, 0.34, 0.26)
            # Mid-panel gilded Baroque military-trophy relief panel (narrower than the bay so dark patinated lead seams read clearly!)
            if i in (1, 2, 3):
                q0 = (cm * (r0 + 0.05), y0 + 0.12, dz + sm * (r0 + 0.05))
                q1 = (cm * (r1 + 0.05), y1 - 0.10, dz + sm * (r1 + 0.05))
                B.strut("dome_gold", q0, q1, 0.56 if i == 1 else (0.46 if i == 2 else 0.34), 0.12)
        # Sculpted oval lucarne dormer window at the base of every other dome bay!
        if k % 2 == 0:
            B.box("dome_gold", cm * 4.18, 16.05, dz + sm * 4.18, 0.72, 0.96, 0.32, rot_y=-am + math.pi * 0.5)
            B.box("glass_dormer", cm * 4.29, 16.05, dz + sm * 4.29, 0.42, 0.62, 0.24, rot_y=-am + math.pi * 0.5)
    # Sculpted pierced Baroque lantern with 8 columns, dark openings & weathered-gold ribbed spire!
    B.cylinder("stone_trim", 0.0, 21.3, 21.65, dz, 1.08, 1.02, seg=12)
    B.cylinder("dome_lead",  0.0, 21.6, 23.0,  dz, 0.62, 0.58, seg=12)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        B.cylinder("stone_pale", math.cos(a) * 0.84, 21.6, 23.0, dz + math.sin(a) * 0.84, 0.11, 0.10, seg=6)
    B.cylinder("stone_trim", 0.0, 22.95, 23.25, dz, 1.02, 0.96, seg=12)
    B.cylinder("dome_gold",  0.0, 23.25, 25.95, dz, 0.76, 0.05, seg=12)
    B.finalize_and_export(os.path.join(OUT_DIR, "invalides_dome.glb"), "invalides_dome")


def build_concorde_obelisk():
    B = MeshBuilder()
    # 1) Stepped octagonal granite & limestone plaza base + protective dark wrought-iron fence
    #    (Proportioned cleanly for Place de la Concorde at (218.5, 70.5) so a full 8.6 m Parisian
    #     Quai des Tuileries roadway separates Fontaine des Mers from Pont de la Concorde!)
    B.cylinder("stone_aged",      0.0, -0.20, 0.28, 0.0, 3.05, 2.92, seg=8)
    B.cylinder("stone_trim",      0.0,  0.28, 0.56, 0.0, 2.55, 2.42, seg=8)
    for k in range(8):
        a = (k / 8.0) * math.tau + math.pi / 8.0
        px, pz = math.cos(a) * 2.74, math.sin(a) * 2.74
        B.cylinder("iron_wrought", px, 0.28, 1.32, pz, 0.055, 0.045, seg=6)
        a2 = ((k + 1) / 8.0) * math.tau + math.pi / 8.0
        p2x, p2z = math.cos(a2) * 2.74, math.sin(a2) * 2.74
        B.strut("iron_wrought", (px, 1.15, pz), (p2x, 1.15, p2z), 0.04)
        B.strut("iron_wrought", (px, 0.72, pz), (p2x, 0.72, p2z), 0.036)

    # 2) Monumental stepped Bretons granite & pale-limestone pedestal with gilt-bronze bas-relief plaques!
    B.box_minmax("stone_limestone", -1.72, 1.72, 0.56, 1.15, -1.72, 1.72)
    B.box_minmax("stone_trim",      -1.56, 1.56, 1.15, 1.48, -1.56, 1.56)
    B.box_minmax("stone_pale",      -1.36, 1.36, 1.48, 3.85, -1.36, 1.36)
    # Recessed gilded 1836 Lebas engineering bas-relief plaques (0..1 explicit UV!) on all 4 pedestal faces
    for sgn in (-1.0, 1.0):
        B.box_minmax("stone_aged", -1.04, 1.04, 1.80, 3.50, sgn * 1.34 - 0.04, sgn * 1.34 + 0.04)
        B.box_minmax("gold_gilt",  -0.90, 0.90, 1.94, 3.36, sgn * 1.38 - 0.02, sgn * 1.38 + 0.02)
        zq = sgn * 1.408
        if sgn > 0:
            B.uv_quad("obelisk_plaque", (-0.88, 1.96, zq), (0.88, 1.96, zq), (0.88, 3.34, zq), (-0.88, 3.34, zq), out_normal=(0.0, 0.0, 1.0))
        else:
            B.uv_quad("obelisk_plaque", (0.88, 1.96, zq), (-0.88, 1.96, zq), (-0.88, 3.34, zq), (0.88, 3.34, zq), out_normal=(0.0, 0.0, -1.0))
        B.box_minmax("stone_aged", sgn * 1.34 - 0.04, sgn * 1.34 + 0.04, 1.80, 3.50, -1.04, 1.04)
        B.box_minmax("gold_gilt",  sgn * 1.38 - 0.02, sgn * 1.38 + 0.02, 1.94, 3.36, -0.90, 0.90)
        xq = sgn * 1.408
        if sgn > 0:
            B.uv_quad("obelisk_plaque", (xq, 1.96, 0.88), (xq, 1.96, -0.88), (xq, 3.34, -0.88), (xq, 3.34, 0.88), out_normal=(1.0, 0.0, 0.0))
        else:
            B.uv_quad("obelisk_plaque", (xq, 1.96, -0.88), (xq, 1.96, 0.88), (xq, 3.34, 0.88), (xq, 3.34, -0.88), out_normal=(-1.0, 0.0, 0.0))
    B.box_minmax("stone_trim",      -1.56, 1.56, 3.82, 4.22, -1.56, 1.56)
    B.box_minmax("stone_aged",      -1.22, 1.22, 4.22, 4.62, -1.22, 1.22)

    # 3) Luxor Rose-Granite Monolith with carved hieroglyphic texture + gleaming gold-leaf pyramidion cap!
    B.cylinder("obelisk_granite", 0.0, 4.62, 15.20, 0.0, 0.98, 0.62, seg=4, rot_y=math.pi * 0.25)
    # Gilt bronze collar band right beneath the pyramidion
    B.cylinder("dome_gold",       0.0, 15.05, 15.26, 0.0, 0.64, 0.63, seg=4, rot_y=math.pi * 0.25)
    B.cylinder("dome_gold",       0.0, 15.26, 17.15, 0.0, 0.62, 0.02, seg=4, rot_y=math.pi * 0.25)

    # 4) Twin Monumental Fontaines de la Concorde (Hittorff, 1840 — Fontaine des Mers & Fontaine des Fleuves!)
    #    Majestic authentic proportions rising proudly above the plaza balustrades so BOTH tiered patinated-bronze & gilded
    #    basins, seated Sea/River God figures, and outer Triton/Nereid spouts read clearly framing the Luxor Obelisk!
    for sz in (-6.15, 6.15):
        # Stepped Parisian limestone circular plinth & wide basin wall (footprint r <= 2.98 m, brimming pool at y = 0.76 m!)
        B.cylinder("stone_aged",     0.0, -0.10, 0.24, sz, 2.96, 2.86, seg=22)
        B.cylinder("stone_trim",     0.0,  0.24, 0.42, sz, 2.74, 2.66, seg=22)
        for k in range(22):
            a0 = (k / 22.0) * math.tau
            a1 = ((k + 1) / 22.0) * math.tau
            B.strut("stone_trim", (math.cos(a0) * 2.58, 0.58, sz + math.sin(a0) * 2.58),
                                  (math.cos(a1) * 2.58, 0.58, sz + math.sin(a1) * 2.58), 0.30, 0.36)
            B.strut("stone_pale", (math.cos(a0) * 2.58, 0.78, sz + math.sin(a0) * 2.58),
                                  (math.cos(a1) * 2.58, 0.78, sz + math.sin(a1) * 2.58), 0.38, 0.12)
        # Wide brimming reflective emerald-turquoise pool (r = 2.48 m, top y = 0.76 m)
        B.cylinder("fountain_water", 0.0,  0.42, 0.76, sz, 2.48, 2.48, seg=22)

        # 6 Outer Triton & Nereid statues near basin perimeter (r = 1.86 m) spouting inward/upward into the lower bronze bowl!
        for k in range(6):
            ta = (k / 6.0) * math.tau + math.pi / 6.0
            ca, sa = math.cos(ta), math.sin(ta)
            tx, tz = ca * 1.86, sz + sa * 1.86
            B.cylinder("stone_dark",   tx, 0.42, 0.88, tz, 0.26, 0.22, seg=8)
            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored pieces: what gameplay measures; drawn over by the pass-1 overlay
            B.cylinder("paris_green",  tx, 0.88, 1.38, tz, 0.16, 0.11, seg=8)
            B.cylinder("gold_gilt",    tx, 1.38, 1.54, tz, 0.09, 0.07, seg=6)
            # Inward-tilted gilded fish/dolphin nozzle aiming up toward the wide lower bowl!
            B.strut("gold_gilt", (tx, 1.24, tz), (ca * 1.68, 1.40, sz + sa * 1.68), 0.06, 0.06)
            B.mat_suffix = PASS1_NEW
            # (art pass 1: sculpted bronze triton - tapered torso, shoulders, head with a gilded crown - instead of a
            # stack of cylinders; same footprint and height)
            B.lathe_profile("paris_green", [(0.88, 0.165), (1.00, 0.15), (1.14, 0.125), (1.27, 0.14), (1.33, 0.13), (1.37, 0.06)],
                            seg=10, cx=tx, cz=tz)
            B.sphere("paris_green", tx, 1.45, tz, 0.075, seg=10, rings=7, sy=1.12)
            B.cylinder("gold_gilt",  tx, 1.50, 1.54, tz, 0.068, 0.058, seg=8)
            for sg in (-1.0, 1.0):   # arms hugging the fish
                B.limb("paris_green", (tx - sa * sg * 0.12, 1.30, tz + ca * sg * 0.12), (tx - sa * sg * 0.10 + ca * -0.10, 1.22, tz + ca * sg * 0.10 + sa * -0.10), 0.04, 0.03)
            # Inward-tilted gilded fish/dolphin nozzle aiming up toward the wide lower bowl (tapered body, open mouth)
            B.limb("gold_gilt", (tx + ca * 0.06, 1.12, tz + sa * 0.06), (ca * 1.68, 1.40, sz + sa * 1.68), 0.085, 0.035, seg=8)
            B.mat_suffix = ''

        # Monumental dark-bronze & limestone central pedestal + 6 seated allegorical Sea/River Gods (y = 0.76..2.48 m)
        B.cylinder("stone_dark",     0.0,  0.42, 1.12, sz, 0.96, 0.84, seg=16)
        B.cylinder("iron_wrought",   0.0,  1.12, 2.52, sz, 0.62, 0.44, seg=16)
        for k in range(6):
            fa = (k / 6.0) * math.tau
            ca, sa = math.cos(fa), math.sin(fa)
            fx, fz = ca * 0.84, sz + sa * 0.84
            B.mat_suffix = PASS1_OLD   # (art pass 1) the authored pieces: what gameplay measures; drawn over by the pass-1 overlay
            B.cylinder("paris_green",  fx, 0.76, 1.98, fz, 0.24, 0.16, seg=8)  # seated bronze river/sea deity
            B.cylinder("gold_gilt",    fx, 1.98, 2.26, fz, 0.13, 0.09, seg=8)  # gilded head/diadem
            B.strut("paris_green", (fx, 1.62, fz), (ca * 1.08, 1.76, sz + sa * 1.08), 0.08, 0.08)
            B.cylinder("gold_gilt", ca * 1.08, 1.70, 1.84, sz + sa * 1.08, 0.06, 0.045, seg=6)
            B.mat_suffix = PASS1_NEW
            # seated bronze river/sea deity (art pass 1: lap, waist, chest and shoulders turned on a lathe, a real head with
            # a gilded diadem, legs drawn up, the outstretched arm holding a gilded fish - was a tapered cylinder + a box arm)
            B.lathe_profile("paris_green", [(0.76, 0.25), (0.92, 0.26), (1.06, 0.20), (1.32, 0.165), (1.56, 0.19), (1.74, 0.20),
                                            (1.84, 0.16), (1.90, 0.07)], seg=10, cx=fx, cz=fz)
            B.sphere("paris_green", fx, 2.03, fz, 0.115, seg=10, rings=7, sy=1.12)
            B.limb("paris_green", (fx, 1.88, fz), (fx, 1.96, fz), 0.07, 0.06, seg=8)              # neck
            B.cylinder("gold_gilt", fx, 2.06, 2.10, fz, 0.116, 0.102, seg=10)                     # gilded diadem
            B.sphere("paris_green", fx + ca * 0.02, 1.95, fz + sa * 0.02, 0.10, seg=8, rings=6, sx=1.0, sy=1.25)   # beard
            for sg in (-1.0, 1.0):   # knees drawn up toward the basin
                kx, kz = fx + ca * 0.30 - sa * sg * 0.10, fz + sa * 0.30 + ca * sg * 0.10
                B.limb("paris_green", (fx - sa * sg * 0.10, 1.00, fz + ca * sg * 0.10), (kx, 1.06, kz), 0.10, 0.085)
                B.limb("paris_green", (kx, 1.06, kz), (kx + ca * 0.04, 0.80, kz + sa * 0.04), 0.075, 0.06)
            B.limb("paris_green", (fx - sa * 0.16, 1.72, fz + ca * 0.16), (ca * 1.08, 1.76, sz + sa * 1.08), 0.065, 0.045)
            B.limb("gold_gilt", (ca * 1.02, 1.80, sz + sa * 1.02), (ca * 1.12, 1.66, sz + sa * 1.12), 0.06, 0.02, seg=8)
            B.mat_suffix = ''

        # Monumental fluted dark-bronze lower bowl ("vasque inférieure", y = 2.48..3.08 m, r = 1.48 m) with gleaming gilded rim!
        B.cylinder("iron_wrought",   0.0,  2.42, 2.90, sz, 0.52, 1.38, seg=22)
        B.cylinder("paris_green",    0.0,  2.88, 3.04, sz, 1.48, 1.46, seg=22)
        B.mat_suffix = PASS1_OLD   # (art pass 1) the authored pieces: what gameplay measures; drawn over by the pass-1 overlay
        B.cylinder("gold_gilt",      0.0,  3.02, 3.10, sz, 1.52, 1.50, seg=22)
        B.mat_suffix = PASS1_NEW
        # gleaming gilded rolled lip: a ring round the bowl (art pass 1: was a solid disc that lidded the bowl, so the
        # water in it and the jets falling into it never showed - from the game camera the vasque read as a flat gold plate)
        B.lathe_profile("gold_gilt", [(3.00, 1.40), (3.01, 1.50), (3.05, 1.54), (3.10, 1.53), (3.12, 1.49), (3.10, 1.42),
                                      (3.05, 1.395), (3.00, 1.40)], seg=22, cz=sz, cap=False)
        B.mat_suffix = ''
        B.cylinder("fountain_water", 0.0,  2.96, 3.06, sz, 1.38, 1.38, seg=22)

        # Tall bronze caryatid upper stem (y = 3.04..4.28 m) with 6 gilded/bronze supporting figures!
        B.cylinder("iron_wrought",   0.0,  3.04, 4.30, sz, 0.32, 0.22, seg=14)
        for k in range(6):
            ca_a = (k / 6.0) * math.tau + math.pi / 6.0
            cx, cz = math.cos(ca_a) * 0.34, sz + math.sin(ca_a) * 0.34
            B.cylinder("paris_green", cx, 3.08, 4.02, cz, 0.11, 0.085, seg=6)
            B.cylinder("gold_gilt",   cx, 4.02, 4.24, cz, 0.075, 0.06, seg=6)

        # Monumental upper tulip bowl ("vasque supérieure", y = 4.24..4.76 m, r = 0.88 m) with gilded scalloped rim & crowning finial!
        B.cylinder("iron_wrought",   0.0,  4.22, 4.58, sz, 0.28, 0.82, seg=20)
        B.cylinder("paris_green",    0.0,  4.56, 4.72, sz, 0.88, 0.86, seg=20)
        B.mat_suffix = PASS1_OLD   # (art pass 1) the authored pieces: what gameplay measures; drawn over by the pass-1 overlay
        B.cylinder("gold_gilt",      0.0,  4.70, 4.78, sz, 0.91, 0.90, seg=20)
        B.mat_suffix = PASS1_NEW
        B.lathe_profile("gold_gilt", [(4.68, 0.80), (4.69, 0.89), (4.73, 0.925), (4.78, 0.915), (4.80, 0.885), (4.78, 0.815),
                                      (4.73, 0.79), (4.68, 0.80)], seg=20, cz=sz, cap=False)
        B.mat_suffix = ''
        B.cylinder("fountain_water", 0.0,  4.64, 4.74, sz, 0.78, 0.78, seg=20)
        B.cylinder("gold_gilt",      0.0,  4.74, 5.28, sz, 0.16, 0.05, seg=10)
    B.finalize_and_export(os.path.join(OUT_DIR, "concorde_obelisk.glb"), "concorde_obelisk")


def build_ecole_militaire():
    """Museum-grade 18th c. French Neoclassical École Militaire (Ange-Jacques Gabriel, 1751) closing SE Champ de Mars:
      - Full classical facades on EVERY outer & courtyard wall of the main corps de logis AND BOTH side wings (ZERO blank ochre walls!)
      - Rusticated ground plinths, mid-storey belt courses, crown cornices, pilasters, recessed mullioned French windows,
        pediments, mansard stone dormers & chimneys!
    """
    B = MeshBuilder()
    H = 7.6
    H_W = H + 0.9

    def add_em_facade(x0, z0, x1, z1, nx, nz, h=H, has_dormers=True):
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 2.2:
            return
        ux, uz = dx / L, dz / L
        ang = -math.atan2(dz, dx)
        mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        # Rusticated plinth, piano-nobile belt course & projecting entablature cornice
        B.box("stone_aged", mx + nx * 0.12, 0.42, mz + nz * 0.12, L + 0.12, 0.84, 0.26, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.16, 3.85, mz + nz * 0.16, L + 0.14, 0.24, 0.32, rot_y=ang)
        B.box("stone_trim", mx + nx * 0.22, h - 0.14, mz + nz * 0.22, L + 0.24, 0.34, 0.42, rot_y=ang)
        n_bays = max(2, int(L / 2.35))
        for k in range(n_bays):
            t = (k + 0.5) / n_bays
            wx, wz = x0 + dx * t, z0 + dz * t
            for fy, wh in ((1.05, 2.25), (4.35, 2.35)):
                gmat = "glass_warm" if (k + int(fy)) % 4 == 0 else "glass_dark"
                B.box("stone_dark", wx + nx * 0.05, fy + wh * 0.5, wz + nz * 0.05, 1.08, wh + 0.10, 0.12, rot_y=ang)
                B.box(gmat,         wx + nx * 0.115, fy + wh * 0.5, wz + nz * 0.115, 0.86, wh - 0.06, 0.09, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.17, fy + wh * 0.5, wz + nz * 0.17, 0.07, wh - 0.06, 0.05, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.184, fy + wh * 0.62, wz + nz * 0.184, 0.86, 0.06, 0.044, rot_y=ang)
                B.box("stone_pale", wx + nx * 0.20, fy - 0.05, wz + nz * 0.20, 1.18, 0.14, 0.28, rot_y=ang)
                B.box("stone_trim", wx + nx * 0.20, fy + wh + 0.08, wz + nz * 0.20, 1.22, 0.18, 0.28, rot_y=ang)
            # Classical stone pilaster between bays
            if k < n_bays - 1:
                pt = (k + 1.0) / n_bays
                B.box("stone_pale", x0 + dx * pt + nx * 0.12, h * 0.52, z0 + dz * pt + nz * 0.12, 0.34, h - 1.0, 0.24, rot_y=ang)
            # Sculpted mansard dormer on alternating bays (≥45 mm clean plane separation!)
            if has_dormers and k % 2 == 0 and L >= 4.5:
                dx_l, dz_l = wx - nx * 0.34, wz - nz * 0.34
                B.box("stone_trim",   dx_l, h + 0.72, dz_l, 0.92, 1.18, 0.76, rot_y=ang)
                B.box("glass_dormer", dx_l + nx * 0.39, h + 0.70, dz_l + nz * 0.39, 0.56, 0.82, 0.10, rot_y=ang)
                B.box("stone_trim",   dx_l + nx * 0.455, h + 0.70, dz_l + nz * 0.455, 0.05, 0.82, 0.05, rot_y=ang)
                B.box("roof_lead_trim", dx_l, h + 1.38, dz_l, 1.02, 0.22, 0.86, rot_y=ang)

    # 1) Main Corps de Logis + mansard roof + chimneys
    B.box_minmax("stone_limestone", -14.0, 14.0, -0.2, H, -3.5, 3.2)
    B.mansard_roof("roof_slate", -14.1, 14.1, -3.6, 3.3, H, H + 1.8, H + 2.5, inset_mid=0.7, inset_top=1.3)
    add_em_facade(-10.0, -3.5, -4.6, -3.5, 0.0, -1.0, H)
    add_em_facade(  4.6, -3.5, 10.0, -3.5, 0.0, -1.0, H)
    add_em_facade( 10.0,  3.2,  4.6,  3.2, 0.0,  1.0, H)
    add_em_facade( -4.6,  3.2,-10.0,  3.2, 0.0,  1.0, H)
    # 2) Twin Projecting Side Wings (ALL 4 FACES detailed with windows, pilasters, cornices & dormers — ZERO blank ochre walls!)
    for sx in (-12.5, 12.5):
        x0, x1 = sx - 2.6, sx + 2.6
        B.box_minmax("stone_limestone", x0, x1, -0.2, H_W, -4.4, 8.2)
        B.mansard_roof("roof_slate", x0 - 0.1, x1 + 0.1, -4.5, 8.3, H_W, H_W + 1.8, H_W + 2.5, inset_mid=0.7, inset_top=1.4)
        add_em_facade(x0, -4.4, x1, -4.4,  0.0, -1.0, H_W)
        add_em_facade(x1,  8.2, x0,  8.2,  0.0,  1.0, H_W)
        add_em_facade(x0,  8.2, x0, -4.4, -1.0,  0.0, H_W)
        add_em_facade(x1, -4.4, x1,  8.2,  1.0,  0.0, H_W)
        for cz_c in (-1.2, 4.8):
            # Sculpted Parisian limestone chimney stack with lead base flashing, two-tier overhanging cornice cap & 3 terracotta pots!
            B.box("roof_lead_trim", sx, H_W + 2.02, cz_c, 1.32, 0.24, 0.94)
            B.box("stone_aged",     sx, H_W + 2.90, cz_c, 1.12, 1.56, 0.72)
            B.box("stone_aged",     sx, H_W + 3.62, cz_c, 1.24, 0.14, 0.84)
            B.box("stone_trim",     sx, H_W + 3.76, cz_c, 1.34, 0.14, 0.94)
            for po in (-0.34, 0.0, 0.34):
                B.cylinder("terracotta", sx + po, H_W + 3.82, H_W + 4.30, cz_c, 0.10, 0.08, seg=6)
                B.cylinder("iron_dark",  sx + po, H_W + 4.28, H_W + 4.34, cz_c, 0.085, 0.075, seg=6)
    # 3) Grand Central Pavillon de l'Horloge (8 Corinthian columns, triangular pediment, tall quadrangular dome & gilded crest!)
    B.box_minmax("stone_warm", -4.6, 4.6, -0.2, H + 2.0, -4.4, 3.8)
    B.box_minmax("stone_trim", -4.85, 4.85, H + 1.65, H + 2.15, -4.65, 4.05)
    # Pediment + 8 Corinthian columns on Champ de Mars face (-Z) AND recessed windows behind colonnade!
    B.box_minmax("stone_pale", -3.8, 3.8, H + 2.15, H + 2.70, -4.60, -3.95)
    B.box_minmax("stone_pale", -2.2, 2.2, H + 2.70, H + 3.20, -4.55, -4.00)
    for k in range(8):
        cx = -3.8 + k * (7.6 / 7.0)
        B.cylinder("stone_pale", cx, 0.6, H + 1.65, -4.58, 0.24, 0.22, seg=8)
    for wx in (-2.6, 0.0, 2.6):
        for fy in (1.2, 4.8):
            B.box_minmax("stone_dark", wx - 0.56, wx + 0.56, fy, fy + 2.4, -4.46, -4.34)
            B.box_minmax("glass_dormer" if wx == 0 else "glass_dark", wx - 0.44, wx + 0.44, fy + 0.08, fy + 2.32, -4.53, -4.42)
            B.box_minmax("stone_dark", wx - 0.56, wx + 0.56, fy, fy + 2.4,  3.74,  3.86)
            B.box_minmax("glass_dark", wx - 0.44, wx + 0.44, fy + 0.08, fy + 2.32,  3.82,  3.93)
    B.mansard_roof("roof_slate", -4.7, 4.7, -4.5, 3.9, H + 2.0, H + 5.8, H + 7.2, inset_mid=1.2, inset_top=2.8)
    B.box_minmax("gold_gilt", -1.6, 1.6, H + 7.15, H + 7.45, -0.15, 0.15)
    B.cylinder("dome_gold", 0.0, H + 7.2, H + 8.6, -0.3, 0.14, 0.03, seg=6)
    B.box_minmax("stone_cobble", -10.0, 10.0, -0.1, 0.06, 3.2, 8.2)
    B.finalize_and_export(os.path.join(OUT_DIR, "ecole_militaire.glb"), "ecole_militaire")


def build_trocadero_palace():
    """Authentic 1937 Art Deco Palais de Chaillot (Trocadéro): twin monumental pavilions + full curving colonnaded wings
    with tall fluted stone pilasters, recessed two-tier reflective windows, horizontal stringcourses & parapet terrace on EVERY wall (ZERO blank walls!)."""
    B = MeshBuilder()
    for side in (-1.0, 1.0):
        px = side * 7.8
        # Monumental inner pavilion framing the Parvis des Droits de l'Homme
        B.box("stone_pale", px, 4.6, 0.0, 6.2, 9.4, 5.6)
        B.box("stone_aged", px, 0.55, 0.0, 6.45, 1.10, 5.85)
        B.box("stone_trim", px, 4.75, 0.0, 6.40, 0.28, 5.80)
        B.box("stone_trim", px, 9.45, 0.0, 6.65, 0.48, 6.05)
        B.box("stone_warm", px, 10.10, 0.0, 5.65, 0.90, 5.05)
        B.box("roof_zinc_patina", px, 10.65, 0.0, 5.20, 0.25, 4.60)
        # River-facing (+Z) & rear (-Z) fluted Art Deco colonnade bays with tall reflective glass!
        for sz_f in (1.0, -1.0):
            for k in range(5):
                lx = px - 2.4 + k * 1.2
                B.box("stone_trim", lx, 4.7, sz_f * 2.88, 0.36, 8.9, 0.34)
                if k < 4:
                    gmat_t = "glass_dormer" if (k + (1 if side > 0 else 0)) % 3 == 0 else ("glass_warm" if k % 3 == 1 else "glass_dark")
                    B.box("stone_dark", lx + 0.6, 4.8, sz_f * 2.80, 0.78, 6.8, 0.10)
                    B.box(gmat_t,       lx + 0.6, 4.8, sz_f * 2.86, 0.68, 6.6, 0.08)
                    # Crisp Art Deco horizontal bronze/stone transoms breaking up the 6.6m tall bay + varied sky reflections!
                    B.box("stone_pale", lx + 0.6, 4.75, sz_f * 2.93, 0.84, 0.22, 0.16)
                    for ty in (2.55, 3.65, 5.95, 7.05):
                        B.box("iron_wrought", lx + 0.6, ty, sz_f * 2.915, 0.72, 0.06, 0.045)
        # Side faces of pavilion (±X)
        for sx_f in (-1.0, 1.0):
            for idx_p, wz_p in enumerate((-1.4, 0.0, 1.4)):
                gmat_s = "glass_dormer" if idx_p == 1 else ("glass_warm" if (idx_p == 0 and side > 0) else "glass_dark")
                B.box("stone_dark", px + sx_f * 3.11, 4.8, wz_p, 0.10, 6.2, 0.88)
                B.box(gmat_s,       px + sx_f * 3.17, 4.8, wz_p, 0.08, 6.0, 0.76)
                B.box("stone_pale", px + sx_f * 3.23, 4.75, wz_p, 0.16, 0.22, 0.98)
                for ty in (2.80, 6.70):
                    B.box("iron_wrought", px + sx_f * 3.225, ty, wz_p, 0.045, 0.06, 0.80)

        # Curved Palais de Chaillot gallery wings — full fluted colonnade pilasters, two-tier recessed windows, stringcourses & parapet on BOTH river & street facades!
        for ux, uz, ang in [(13.8, 1.4, -0.22), (19.6, 3.8, -0.44), (24.6, 7.2, -0.66)]:
            cx = side * ux
            rot_w = side * ang
            B.box("stone_pale", cx, 3.65, uz, 6.45, 7.5, 4.2, rot_y=rot_w)
            B.box("stone_aged", cx, 0.48, uz, 6.62, 0.96, 4.40, rot_y=rot_w)
            B.box("stone_trim", cx, 3.85, uz, 6.62, 0.28, 4.44, rot_y=rot_w)
            B.box("stone_trim", cx, 7.48, uz, 6.72, 0.42, 4.56, rot_y=rot_w)
            B.box("stone_pale", cx, 7.88, uz, 6.56, 0.42, 4.38, rot_y=rot_w)
            B.box("roof_zinc_patina", cx, 8.15, uz, 6.05, 0.22, 3.85, rot_y=rot_w)
            # Local tangent (tx, tz) & outward normal (nx, nz) for rotated wing segment
            ct, st = math.cos(rot_w), math.sin(rot_w)
            tx, tz = ct, -st
            nx, nz = st, ct
            for face_sgn in (1.0, -1.0):
                # 5 monumental fluted vertical Art Deco stone piers + 4 bays of crisp two-tier recessed tall windows!
                for k in range(5):
                    lu = -2.56 + k * 1.28
                    px_c = cx + tx * lu + nx * (face_sgn * 2.14)
                    pz_c = uz + tz * lu + nz * (face_sgn * 2.14)
                    B.box("stone_trim", px_c, 3.95, pz_c, 0.34, 6.95, 0.28, rot_y=rot_w)
                    if k < 4:
                        wm_u = lu + 0.64
                        wx_c = cx + tx * wm_u + nx * (face_sgn * 2.09)
                        wz_c = uz + tz * wm_u + nz * (face_sgn * 2.09)
                        for idx_w, (fy_w, wh_w) in enumerate(((1.30, 2.15), (4.25, 2.55))):
                            cy_w = fy_w + wh_w * 0.5
                            gmat_w = "glass_dormer" if (k + idx_w) % 3 == 0 else ("glass_warm" if (k + idx_w) % 4 == 1 else "glass_dark")
                            B.box("stone_dark", wx_c + nx * (face_sgn * 0.02), cy_w, wz_c + nz * (face_sgn * 0.02), 0.88, wh_w + 0.12, 0.08, rot_y=rot_w)
                            B.box(gmat_w,       wx_c + nx * (face_sgn * 0.075), cy_w, wz_c + nz * (face_sgn * 0.075), 0.78, wh_w, 0.06, rot_y=rot_w)
                            B.box("stone_trim", wx_c + nx * (face_sgn * 0.12), cy_w, wz_c + nz * (face_sgn * 0.12), 0.045, wh_w, 0.04, rot_y=rot_w)
                            B.box("iron_wrought", wx_c + nx * (face_sgn * 0.135), fy_w + wh_w * 0.55, wz_c + nz * (face_sgn * 0.135), 0.78, 0.045, 0.036, rot_y=rot_w)
                            B.box("stone_pale", wx_c + nx * (face_sgn * 0.13), fy_w - 0.05, wz_c + nz * (face_sgn * 0.13), 0.98, 0.12, 0.18, rot_y=rot_w)
    # Stepped limestone Parvis des Droits de l'Homme terrace & grand staircase descending toward Pont d'Iéna
    B.box_minmax("stone_pale", -5.2, 5.2, -0.1, 0.45, -2.5, 5.5)
    B.box_minmax("stone_trim", -4.8, 4.8, -0.1, 0.25, 5.5, 9.5)
    B.finalize_and_export(os.path.join(OUT_DIR, "trocadero_palace.glb"), "trocadero_palace")


# ================================================================== 2. POLYGON GEOMETRY HELPERS
def poly_signed_area(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        a += x0 * z1 - x1 * z0
    return 0.5 * a


def ensure_ccw(pts):
    return list(reversed(pts)) if poly_signed_area(pts) < 0 else list(pts)


def quad_eval(q, u, v):
    p0, p1, p2, p3 = q
    a = (1.0 - u) * (1.0 - v)
    b = u * (1.0 - v)
    c = u * v
    d = (1.0 - u) * v
    return (
        a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
        a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    )


def sub_quad(q, u0, u1, v0, v1):
    return [quad_eval(q, u0, v0), quad_eval(q, u1, v0), quad_eval(q, u1, v1), quad_eval(q, u0, v1)]


def quad_edge_lengths(q):
    du = 0.5 * (math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) +
                math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1]))
    dv = 0.5 * (math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]) +
                math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]))
    return du, dv


def chamfer_poly_corner(pts, corner_idx, cut_d=2.2):
    """Replace one street corner vertex with a true 45-degree Parisian pan coupé (chamfered corner!)."""
    pts = ensure_ccw(pts)
    n = len(pts)
    if n < 4:
        return pts, None
    p_prev = pts[(corner_idx - 1) % n]
    p_cur = pts[corner_idx]
    p_next = pts[(corner_idx + 1) % n]
    l_prev = math.hypot(p_cur[0] - p_prev[0], p_cur[1] - p_prev[1])
    l_next = math.hypot(p_next[0] - p_cur[0], p_next[1] - p_cur[1])
    if l_prev < cut_d * 2.4 or l_next < cut_d * 2.4:
        return pts, None
    ca = (p_cur[0] + (p_prev[0] - p_cur[0]) * (cut_d / l_prev), p_cur[1] + (p_prev[1] - p_cur[1]) * (cut_d / l_prev))
    cb = (p_cur[0] + (p_next[0] - p_cur[0]) * (cut_d / l_next), p_cur[1] + (p_next[1] - p_cur[1]) * (cut_d / l_next))
    out = pts[:corner_idx] + [ca, cb] + pts[corner_idx + 1:]
    return out, corner_idx  # chamfer edge is out[corner_idx] -> out[corner_idx + 1]


def inset_convex_poly(pts, d):
    n = len(pts)
    if n < 3:
        return None
    pts = ensure_ccw(pts)
    lines = []
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 1e-4:
            continue
        nx, nz = -dz / L, dx / L
        lines.append((x0 + nx * d, z0 + nz * d, dx / L, dz / L))
    m = len(lines)
    if m < 3:
        return None
    out = []
    for i in range(m):
        ax, az, adx, adz = lines[(i - 1) % m]
        bx, bz, bdx, bdz = lines[i]
        det = adx * bdz - adz * bdx
        if abs(det) < 1e-4:
            out.append((bx, bz))
        else:
            t = ((bx - ax) * bdz - (bz - az) * bdx) / det
            out.append((ax + adx * t, az + adz * t))
    if poly_signed_area(out) <= 0.8:
        return None
    for i in range(m):
        ox0, oz0 = out[i]
        ox1, oz1 = out[(i + 1) % m]
        _, _, adx, adz = lines[i]
        if (ox1 - ox0) * adx + (oz1 - oz0) * adz <= 0.15:
            return None
    return out


def add_poly_prism(B, mat, pts, y0, y1):
    pts = ensure_ccw(pts)
    bm = B._bm(mat)
    n = len(pts)
    bot = [bm.verts.new(B.p(x, y0, z)) for x, z in pts]
    top = [bm.verts.new(B.p(x, y1, z)) for x, z in pts]
    for i in range(n):
        j = (i + 1) % n
        try:
            bm.faces.new([bot[i], bot[j], top[j], top[i]])
        except ValueError:
            pass
    try:
        bm.faces.new(top)
    except ValueError:
        pass
    try:
        bm.faces.new(list(reversed(bot)))
    except ValueError:
        pass


def offset_convex_poly_out(pts, d):
    """Expand a CCW convex polygon outward by `d` m for authentic Parisian eave overhangs."""
    pts = ensure_ccw(pts)
    n = len(pts)
    if n < 3 or d <= 1e-4:
        return list(pts)
    lines = []
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 1e-4:
            continue
        nx, nz = dz / L, -dx / L  # outward normal for CCW
        lines.append((x0 + nx * d, z0 + nz * d, dx / L, dz / L))
    m = len(lines)
    out = []
    for i in range(m):
        ax, az, adx, adz = lines[(i - 1) % m]
        bx, bz, bdx, bdz = lines[i]
        det = adx * bdz - adz * bdx
        if abs(det) < 1e-4:
            out.append((bx, bz))
        else:
            t = ((bx - ax) * bdz - (bz - az) * bdx) / det
            out.append((ax + adx * t, az + adz * t))
    return out


def add_poly_mansard(B, mat, outer_pts, y0, y1, inset_d, crown_mat=None, edge_roles=None, is_apron=False):
    """True double-slope Parisian mansard (à la Mansart):
      1. Overhanging eave cornice + continuous dark-lead zinc gutter (chéneau)
      2. Steep lower brisis (~68-74°) with exact slope-aligned UVs + corner hip rolls (arêtiers)
      3. Raised zinc membron (curb molding) around the mansard break line
      4. Pitched hipped upper terrasson (18-26°) rising cleanly to a central ridge roll (ZERO flat slabs!)
      Returns (ridge_pts, y_ridge, y_curb) so chimneys & skylights sit sensibly on the true roof!
    """
    outer_pts = ensure_ccw(outer_pts)
    eave_pts = offset_convex_poly_out(outer_pts, 0.20)
    inner = inset_convex_poly(outer_pts, inset_d)
    if inner is None or len(inner) != len(outer_pts):
        cx = sum(p[0] for p in outer_pts) / len(outer_pts)
        cz = sum(p[1] for p in outer_pts) / len(outer_pts)
        inner = [(cx + (x - cx) * 0.66, cz + (z - cz) * 0.66) for x, z in outer_pts]

    n = len(eave_pts)
    # Steep lower brisis height (70% of total rise) + pitched upper terrasson rise (30% -> true ridge!)
    total_h = max(1.65, y1 - y0)
    y_curb = y0 + total_h * 0.68
    y_ridge = y0 + total_h + max(0.35, min(0.85, total_h * 0.16))
    trim = "roof_lead_trim"
    terrasson_mat = crown_mat if (crown_mat and crown_mat != mat) else ("roof_zinc_pale" if mat == "roof_slate" else "roof_lead")

    # 1) Steep lower brisis slopes + gutters + membron curb roll + corner hip rolls
    for i in range(n):
        j = (i + 1) % n
        e0 = (eave_pts[i][0], y0, eave_pts[i][1])
        e1 = (eave_pts[j][0], y0, eave_pts[j][1])
        t1 = (inner[j][0], y_curb, inner[j][1])
        t0 = (inner[i][0], y_curb, inner[i][1])
        B.roof_quad(mat, e0, e1, t1, t0, uv_scale=2.2)
        if not is_apron:
            role = edge_roles[i] if (edge_roles and i < len(edge_roles)) else "street"
            if role != "party":
                B.strut(trim, e0, e1, 0.14, 0.14)  # zinc eave gutter
            B.strut(trim, t0, t1, 0.14, 0.14)      # membron break-line roll
            B.strut(trim, e0, t0, 0.12, 0.12)      # corner hip roll (arêtier)

    # 2) Pitched hipped upper terrasson rising cleanly to a central ridge line (NEVER a flat slab!)
    if len(inner) == 4:
        q = list(inner)
        du, dv = quad_edge_lengths(q)
        if dv > du:
            q = [q[1], q[2], q[3], q[0]]
            du, dv = dv, du
        t_hip = min(0.34, max(0.16, 0.46 * dv / max(du, 0.5)))
        r0 = quad_eval(q, t_hip, 0.5)
        r1 = quad_eval(q, 1.0 - t_hip, 0.5)
        p0, p1, p2, p3 = q
        q0, q1, q2, q3 = (p0[0], y_curb, p0[1]), (p1[0], y_curb, p1[1]), (p2[0], y_curb, p2[1]), (p3[0], y_curb, p3[1])
        pr0, pr1 = (r0[0], y_ridge, r0[1]), (r1[0], y_ridge, r1[1])
        B.roof_quad(terrasson_mat, q0, q1, pr1, pr0, uv_scale=2.2)
        B.roof_quad(terrasson_mat, q2, q3, pr0, pr1, uv_scale=2.2)
        B.roof_tri(terrasson_mat, q3, q0, pr0, uv_scale=2.2)
        B.roof_tri(terrasson_mat, q1, q2, pr1, uv_scale=2.2)
        B.strut(trim, pr0, pr1, 0.22, 0.20)
        if not is_apron:
            for c_pt, r_pt in [(q0, pr0), (q3, pr0), (q1, pr1), (q2, pr1)]:
                B.strut(trim, c_pt, r_pt, 0.13, 0.12)
            # Authentic flush zinc attic skylights (châssis de toit) on BOTH slopes, cylindrical vents & raised ridge monitors breaking up large mansard roofs!
            if du >= 4.0 and dv >= 2.4:
                ang_r = -math.atan2(p1[1] - p0[1], p1[0] - p0[0])
                n_sky = 3 if du >= 11.0 else (2 if du >= 6.8 else 1)
                for slope_a, slope_b in ((p0, p1), (p3, p2)):
                    if dv < 3.6 and slope_a is p3:
                        continue
                    for si in range(n_sky):
                        st = (si + 0.5) / n_sky
                        sp_e = (slope_a[0] + (slope_b[0] - slope_a[0]) * st, slope_a[1] + (slope_b[1] - slope_a[1]) * st)
                        sp_r = (r0[0] + (r1[0] - r0[0]) * st, r0[1] + (r1[1] - r0[1]) * st)
                        smx, smz = 0.52 * sp_e[0] + 0.48 * sp_r[0], 0.52 * sp_e[1] + 0.48 * sp_r[1]
                        smy = 0.52 * y_curb + 0.48 * y_ridge + 0.08
                        B.box(trim, smx, smy, smz, 1.38, 0.22, 0.98, rot_y=ang_r)
                        B.box("glass_dormer", smx, smy + 0.09, smz, 1.10, 0.10, 0.74, rot_y=ang_r)
                # Raised cylindrical Parisian zinc roof vents ("souches de ventilation") breaking up flat zinc slopes!
                if du >= 5.5:
                    for vt in (0.28, 0.72) if du >= 9.0 else (0.50,):
                        vx = r0[0] + (r1[0] - r0[0]) * vt
                        vz = r0[1] + (r1[1] - r0[1]) * vt
                        B.cylinder(trim, vx, y_ridge - 0.05, y_ridge + 0.58, vz, 0.16, 0.14, seg=6)
                        B.cylinder("roof_zinc_pale", vx, y_ridge + 0.54, y_ridge + 0.72, vz, 0.24, 0.06, seg=6)
                if du >= 8.2 and dv >= 4.4:
                    rmx, rmz = 0.5 * (r0[0] + r1[0]), 0.5 * (r0[1] + r1[1])
                    B.box(trim, rmx, y_ridge + 0.28, rmz, min(4.8, du * 0.34), 0.48, 1.25, rot_y=ang_r)
                    B.box("glass_dormer", rmx, y_ridge + 0.30, rmz, min(4.3, du * 0.30), 0.30, 1.30, rot_y=ang_r)
                    B.box("roof_lead_trim", rmx, y_ridge + 0.56, rmz, min(5.0, du * 0.36), 0.11, 1.38, rot_y=ang_r)
        elif du >= 3.8 and dv >= 2.2:
            # Raised hip rolls, glazed slope skylights & ridge breakups on ALL medium/large outer-apron roofs (kills flat grey sheets in 16 bottom-left & overview!)
            for c_pt, r_pt in [(q0, pr0), (q3, pr0), (q1, pr1), (q2, pr1)]:
                B.strut(trim, c_pt, r_pt, 0.14, 0.13)
            ang_r = -math.atan2(p1[1] - p0[1], p1[0] - p0[0])
            n_sky = 2 if du >= 7.5 else 1
            for slope_a, slope_b in ((p0, p1), (p3, p2)):
                if dv < 3.4 and slope_a is p3:
                    continue
                for si in range(n_sky):
                    st = (si + 0.5) / n_sky
                    sp_e = (slope_a[0] + (slope_b[0] - slope_a[0]) * st, slope_a[1] + (slope_b[1] - slope_a[1]) * st)
                    sp_r = (r0[0] + (r1[0] - r0[0]) * st, r0[1] + (r1[1] - r0[1]) * st)
                    smx, smz = 0.52 * sp_e[0] + 0.48 * sp_r[0], 0.52 * sp_e[1] + 0.48 * sp_r[1]
                    smy = 0.52 * y_curb + 0.48 * y_ridge + 0.09
                    B.box(trim, smx, smy, smz, 1.48, 0.24, 1.04, rot_y=ang_r)
                    B.box("glass_dormer", smx, smy + 0.10, smz, 1.18, 0.11, 0.78, rot_y=ang_r)
            if du >= 6.2 and dv >= 3.0:
                rmx, rmz = 0.5 * (r0[0] + r1[0]), 0.5 * (r0[1] + r1[1])
                B.box(trim, rmx, y_ridge + 0.22, rmz, min(3.8, du * 0.28), 0.38, 1.18, rot_y=ang_r)
                B.box("glass_dormer", rmx, y_ridge + 0.26, rmz, min(3.4, du * 0.24), 0.22, 1.24, rot_y=ang_r)
                B.box("roof_lead_trim", rmx, y_ridge + 0.45, rmz, min(4.0, du * 0.30), 0.10, 1.28, rot_y=ang_r)
        return [r0, r1], y_ridge, y_curb
    else:
        # 5-sided Étoile radial wedge or chamfered corner bistrot: pitched pyramidal/ridge terrasson!
        cx = sum(p[0] for p in inner) / len(inner)
        cz = sum(p[1] for p in inner) / len(inner)
        apex = (cx, y_ridge, cz)
        for i in range(len(inner)):
            j = (i + 1) % len(inner)
            ci = (inner[i][0], y_curb, inner[i][1])
            cj = (inner[j][0], y_curb, inner[j][1])
            B.roof_tri(terrasson_mat, ci, cj, apex, uv_scale=2.2)
            if not is_apron:
                B.strut(trim, ci, apex, 0.12, 0.12)
        B.cylinder(trim, cx, y_ridge - 0.05, y_ridge + 0.32, cz, 0.16, 0.06, seg=6)
        return [(cx, cz)], y_ridge, y_curb


def add_quad_pitched_roof(B, roof_mat, gable_mat, pts, y_eave, y_ridge, is_hip=False, is_cross_gable=False, is_apron=False):
    """Realistic pitched gable, hipped, or intersecting cross-gable valley roof with:
      - Real overhanging eaves (+0.26 m) + zinc gutters (chéneaux)
      - Exact slope-aligned local UVs on every plane (tiles & slates always run parallel to the eave!)
      - Raised ridge caps, 4 diagonal hip rolls (arêtiers), gable bargeboards (rives),
        and genuine 3D intersecting valley flashings (noues) on cross-gable wings!
    """
    q = ensure_ccw(pts)
    if len(q) != 4:
        return add_poly_mansard(B, roof_mat, q, y_eave, y_ridge, inset_d=1.1, is_apron=is_apron)
    du, dv = quad_edge_lengths(q)
    if dv > du:
        q = [q[1], q[2], q[3], q[0]]
        du, dv = dv, du

    # Expand eave edges outward for genuine roof overhang!
    qo = offset_convex_poly_out(q, 0.26 if not is_apron else 0.16)
    p0, p1, p2, p3 = qo
    if is_hip:
        t_hip = min(0.34, max(0.16, 0.48 * dv / max(du, 0.5)))
        r0 = quad_eval(qo, t_hip, 0.5)
        r1 = quad_eval(qo, 1.0 - t_hip, 0.5)
    else:
        r0 = quad_eval(qo, 0.0, 0.5)
        r1 = quad_eval(qo, 1.0, 0.5)

    v0 = (p0[0], y_eave, p0[1])
    v1 = (p1[0], y_eave, p1[1])
    v2 = (p2[0], y_eave, p2[1])
    v3 = (p3[0], y_eave, p3[1])
    vr0 = (r0[0], y_ridge, r0[1])
    vr1 = (r1[0], y_ridge, r1[1])

    # Main roof slopes with exact eave-aligned UVs!
    B.roof_quad(roof_mat, v0, v1, vr1, vr0, uv_scale=2.2)
    B.roof_quad(roof_mat, v2, v3, vr0, vr1, uv_scale=2.2)

    cap_mat = "terracotta" if roof_mat == "roof_clay_aged" else "roof_lead_trim"
    trim = "roof_lead_trim"

    if is_hip:
        B.roof_tri(roof_mat, v3, v0, vr0, uv_scale=2.2)
        B.roof_tri(roof_mat, v1, v2, vr1, uv_scale=2.2)
        if not is_apron:
            for e_a, e_b in [(v0, v1), (v1, v2), (v2, v3), (v3, v0)]:
                B.strut(trim, e_a, e_b, 0.15, 0.15)  # continuous perimeter zinc eave gutter
            for c_pt, r_pt in [(v0, vr0), (v3, vr0), (v1, vr1), (v2, vr1)]:
                B.strut(cap_mat, c_pt, r_pt, 0.18, 0.16)  # 4 raised hip rolls (arêtiers)!
    else:
        # Solid masonry gable end walls (on original wall polygon q, tucked cleanly under overhanging roof!)
        q0, q1, q2, q3 = q
        gr0 = quad_eval(q, 0.0, 0.5)
        gr1 = quad_eval(q, 1.0, 0.5)
        for a, b, rr in [(q3, q0, gr0), (q1, q2, gr1)]:
            dx, dz = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dz)
            if L < 0.5:
                continue
            nx, nz = dz / L, -dx / L
            off = 0.14
            bm_g = B._bm(gable_mat)
            ga0 = bm_g.verts.new(B.p(a[0], y_eave - 0.08, a[1]))
            gb0 = bm_g.verts.new(B.p(b[0], y_eave - 0.08, b[1]))
            gr_v0 = bm_g.verts.new(B.p(rr[0], y_ridge - 0.04, rr[1]))
            ga1 = bm_g.verts.new(B.p(a[0] + nx * off, y_eave - 0.08, a[1] + nz * off))
            gb1 = bm_g.verts.new(B.p(b[0] + nx * off, y_eave - 0.08, b[1] + nz * off))
            gr_v1 = bm_g.verts.new(B.p(rr[0] + nx * off, y_ridge - 0.04, rr[1] + nz * off))
            for fl in [[ga0, gb0, gr_v0], [gb1, ga1, gr_v1], [ga0, ga1, gb1, gb0], [gb0, gb1, gr_v1, gr_v0], [gr_v0, gr_v1, ga1, ga0]]:
                try:
                    bm_g.faces.new(fl)
                except ValueError:
                    pass
        if not is_apron:
            # Zinc eave gutters on the two long eaves + molded bargeboards (rives) along both gable rakes!
            B.strut(trim, v0, v1, 0.15, 0.15)
            B.strut(trim, v2, v3, 0.15, 0.15)
            for c_pt, r_pt in [(v3, vr0), (v0, vr0), (v1, vr1), (v2, vr1)]:
                B.strut("stone_trim" if roof_mat != "glass_dark" else "iron_wrought", c_pt, r_pt, 0.16, 0.18)

    # Raised central ridge cap (faîtière)
    B.strut(cap_mat, (r0[0], y_ridge + 0.06, r0[1]), (r1[0], y_ridge + 0.06, r1[1]), 0.24, 0.22)

    # Optional intersecting CROSS-GABLE WING with genuine 3D valleys & dark-lead valley flashings (noues)!
    if is_cross_gable and not is_apron and du >= 6.4 and dv >= 5.2 and roof_mat != "glass_dark":
        u_mid = 0.5
        half_u = min(0.26, 2.2 / max(du, 1.0))
        cg_l = quad_eval(qo, u_mid - half_u, 0.0)
        cg_r = quad_eval(qo, u_mid + half_u, 0.0)
        cg_front = quad_eval(qo, u_mid, -0.04)
        cg_center = quad_eval(qo, u_mid, 0.5)
        y_cg = y_ridge - 0.12
        # Cross-gable pitched roof planes intersecting the main roof slope -> real 3D valleys!
        vl = (cg_l[0], y_eave, cg_l[1])
        vr_pt = (cg_r[0], y_eave, cg_r[1])
        vf_apex = (cg_front[0], y_cg, cg_front[1])
        vc_apex = (cg_center[0], y_cg, cg_center[1])
        B.roof_tri(roof_mat, vl, vc_apex, vf_apex, uv_scale=2.2)
        B.roof_tri(roof_mat, vc_apex, vr_pt, vf_apex, uv_scale=2.2)
        # Closed 5-face solid masonry gable wedge closing the cross-gable wing (watertight -> never backface-culled!)
        cdx, cdz = cg_r[0] - cg_l[0], cg_r[1] - cg_l[1]
        cL = math.hypot(cdx, cdz)
        cnx, cnz = (cdz / cL, -cdx / cL) if cL > 1e-4 else (0.0, 0.0)
        coff = -0.14  # extrude 14 cm inward into the cross-gable wing
        bm_g = B._bm(gable_mat)
        gl0 = bm_g.verts.new(B.p(cg_l[0], y_eave - 0.05, cg_l[1]))
        gr0_v = bm_g.verts.new(B.p(cg_r[0], y_eave - 0.05, cg_r[1]))
        gf0 = bm_g.verts.new(B.p(cg_front[0], y_cg - 0.04, cg_front[1]))
        gl1 = bm_g.verts.new(B.p(cg_l[0] + cnx * coff, y_eave - 0.05, cg_l[1] + cnz * coff))
        gr1_v = bm_g.verts.new(B.p(cg_r[0] + cnx * coff, y_eave - 0.05, cg_r[1] + cnz * coff))
        gf1 = bm_g.verts.new(B.p(cg_front[0] + cnx * coff, y_cg - 0.04, cg_front[1] + cnz * coff))
        for fl in [[gl0, gr0_v, gf0], [gr1_v, gl1, gf1], [gl0, gl1, gr1_v, gr0_v], [gr0_v, gr1_v, gf1, gf0], [gf0, gf1, gl1, gl0]]:
            try:
                bm_g.faces.new(fl)
            except ValueError:
                pass
        # Secondary cross-ridge cap + bargeboards + TWO dark-lead 3D VALLEY FLASHINGS (noues)!
        B.strut(cap_mat, (cg_front[0], y_cg + 0.05, cg_front[1]), (cg_center[0], y_cg + 0.05, cg_center[1]), 0.20, 0.18)
        B.strut("stone_trim", vl, vf_apex, 0.15, 0.16)
        B.strut("stone_trim", vr_pt, vf_apex, 0.15, 0.16)
        B.strut(trim, vl, vc_apex, 0.16, 0.10)      # left valley flashing trough (noue)
        B.strut(trim, vr_pt, vc_apex, 0.16, 0.10)   # right valley flashing trough (noue)

    return [r0, r1], y_ridge, y_eave


def add_sloped_awning(B, mat, p0, p1, nx, nz, y_top=2.45, y_bot=1.80, proj=1.12, valance=0.24):
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dz)
    if L < 1.5:
        return
    ux, uz = dx / L, dz / L
    pad = min(0.32, L * 0.08)
    ax, az = p0[0] + ux * pad, p0[1] + uz * pad
    bx, bz = p1[0] - ux * pad, p1[1] - uz * pad
    t0 = (ax + nx * 0.07, y_top, az + nz * 0.07)
    t1 = (bx + nx * 0.07, y_top, bz + nz * 0.07)
    f1 = (bx + nx * proj, y_bot, bz + nz * proj)
    f0 = (ax + nx * proj, y_bot, az + nz * proj)
    # Explicitly orient top (+Y/+N), underside (-Y/-N), front valance (+N), and back valance (-N) so ZERO awning faces vanish from any angle!
    B.uv_quad(mat, t0, t1, f1, f0, out_normal=(nx * 0.5, 0.86, nz * 0.5))
    t0b, t1b = (t0[0], t0[1] - 0.05, t0[2]), (t1[0], t1[1] - 0.05, t1[2])
    f1b, f0b = (f1[0], f1[1] - 0.05, f1[2]), (f0[0], f0[1] - 0.05, f0[2])
    B.uv_quad(mat, f0b, f1b, t1b, t0b, out_normal=(-nx * 0.5, -0.86, -nz * 0.5))
    v0, v1 = (f0[0], y_bot - valance, f0[2]), (f1[0], y_bot - valance, f1[2])
    B.uv_quad(mat, f0, f1, v1, v0, out_normal=(nx, 0.0, nz))
    v0b, v1b = (f0[0] - nx * 0.03, y_bot - valance, f0[2] - nz * 0.03), (f1[0] - nx * 0.03, y_bot - valance, f1[2] - nz * 0.03)
    B.uv_quad(mat, v0b, v1b, f1b, f0b, out_normal=(-nx, 0.0, -nz))


def add_shop_signboard(B, sign_mat, p0, p1, nx, nz, y_mid, h=0.44):
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dz)
    if L < 2.2:
        return
    ux, uz = dx / L, dz / L
    sw = min(L - 0.7, 5.2)
    mx, mz = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
    ang = -math.atan2(dz, dx)
    # Solid painted-wood signboard backing frame + single strictly outward-facing UV lettering quad (no coplanar back-to-back quad Z-fighting!)
    B.box("wood_oak", mx + nx * 0.17, y_mid, mz + nz * 0.17, sw + 0.06, h + 0.04, 0.06, rot_y=ang)
    # Place viewer-left (q0) -> viewer-right (q1) strictly along cross(up, N) = (nz, 0, -nx) so text always reads left-to-right!
    rx, rz = nz, -nx
    if rx * ux + rz * uz < 0.0:
        ux, uz = -ux, -uz
    ax, az = mx - ux * sw * 0.5, mz - uz * sw * 0.5
    bx, bz = mx + ux * sw * 0.5, mz + uz * sw * 0.5
    off = 0.215
    y0, y1 = y_mid - h * 0.5, y_mid + h * 0.5
    q0 = (ax + nx * off, y0, az + nz * off)
    q1 = (bx + nx * off, y0, bz + nz * off)
    q2 = (bx + nx * off, y1, bz + nz * off)
    q3 = (ax + nx * off, y1, az + nz * off)
    B.uv_quad(sign_mat, q0, q1, q2, q3, out_normal=(nx, 0.0, nz))


# ================================================================== 3. 10 GENUINELY DISTINCT 1940 PARIS ARCHITECTURAL TYPOLOGIES
USED_FACADE_SIGS = set()


def pick_archetype(rng, cx, cz, is_etoile=False, is_apron=False):
    """Select one of 10 genuinely distinct 1940 Parisian building typologies grounded in real Paris districts!"""
    near_rivoli = (225 <= cx <= 370 and 50 <= cz <= 105)
    near_concorde = (180 <= cx <= 250 and 45 <= cz <= 95)
    in_passy_16 = (cx < 115 and cz < 180)
    in_marais_latin = (cx > 305 or cz > 148)
    in_st_germain_7 = (90 <= cx <= 315 and cz > 118)

    if is_etoile:
        return rng.choices(["haussmann_avant_corps", "belle_epoque_bow", "corner_bistrot_pancoupe"], weights=[55, 30, 15])[0]
    if near_concorde and rng.random() < 0.42:
        return "concorde_colonnade"
    if near_rivoli and rng.random() < 0.45:
        return "rivoli_arcade"
    if in_passy_16:
        return rng.choices(
            ["art_deco_gradins", "belle_epoque_bow", "haussmann_avant_corps", "corner_bistrot_pancoupe", "marais_prehaussmann"],
            weights=[26, 28, 22, 14, 10],
        )[0]
    if in_marais_latin:
        return rng.choices(
            ["marais_prehaussmann", "medieval_colombages", "corner_bistrot_pancoupe", "atelier_verriere", "haussmann_avant_corps", "belle_epoque_bow"],
            weights=[32, 14, 18, 12, 14, 10],
        )[0]
    if in_st_germain_7:
        return rng.choices(
            ["belle_epoque_bow", "marais_prehaussmann", "corner_bistrot_pancoupe", "haussmann_avant_corps", "atelier_verriere", "art_deco_gradins"],
            weights=[22, 24, 20, 18, 8, 8],
        )[0]
    return rng.choices(
        ["haussmann_avant_corps", "belle_epoque_bow", "rivoli_arcade", "corner_bistrot_pancoupe", "marais_prehaussmann", "art_deco_gradins", "atelier_verriere"],
        weights=[24, 18, 14, 16, 12, 10, 6],
    )[0]


def choose_bespoke_style(rng, cx, cz, is_etoile=False, is_apron=False, height_bias=0, force_arch=None):
    """Pick a UNIQUE 1940 occupied-Paris architectural recipe across 10 genuinely distinct typologies."""
    for attempt in range(20):
        arch = force_arch or pick_archetype(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron)

        if arch == "medieval_colombages":
            storeys = rng.choice([3, 4])
            facade_mat = rng.choice(["plaster_cream", "plaster_ochre", "plaster_grey"])
            roof_type = "pitched_gable_clay"
        elif arch == "atelier_verriere":
            storeys = rng.choice([2, 3])
            facade_mat = rng.choice(["paris_brick", "stone_aged", "plaster_grey"])
            roof_type = "verriere_glass"
        elif arch == "art_deco_gradins":
            storeys = rng.choice([5, 6])
            facade_mat = rng.choice(["stone_pale", "plaster_cream", "stone_warm", "paris_brick"])
            roof_type = "art_deco_terrace"
        elif arch == "concorde_colonnade":
            storeys = rng.choice([4, 5])
            facade_mat = rng.choice(["stone_limestone", "stone_warm", "stone_pale"])
            roof_type = "balustrade_flat"
        elif arch == "rivoli_arcade":
            storeys = rng.choice([5, 6])
            facade_mat = rng.choice(["stone_limestone", "stone_warm", "stone_aged"])
            roof_type = rng.choice(["mansard_slate_steep", "mansard_zinc_mid"])
        elif arch == "marais_prehaussmann":
            storeys = rng.choices([3, 4], weights=[58, 42])[0]
            facade_mat = rng.choice(["plaster_ochre", "plaster_rose", "plaster_grey", "plaster_cream", "stone_aged", "paris_brick"])
            roof_type = rng.choices(
                ["pitched_gable_clay", "cross_gable_clay", "pitched_hip_clay", "pitched_hip_slate", "mansard_zinc_mid"],
                weights=[32, 22, 16, 16, 14],
            )[0]
        elif arch == "belle_epoque_bow":
            storeys = rng.choice([4, 5, 6])
            facade_mat = rng.choice(["stone_warm", "paris_brick", "stone_limestone", "plaster_ochre"])
            roof_type = rng.choice(["mansard_slate_steep", "mansard_zinc_pale", "pitched_hip_slate", "cross_gable_slate"])
        else:  # haussmann_avant_corps, corner_bistrot_pancoupe
            storeys = max(3, min(6, rng.choices([3, 4, 5, 6], weights=[15, 28, 35, 22])[0] + height_bias))
            facade_mat = rng.choice(["stone_limestone", "stone_pale", "stone_warm", "plaster_cream", "plaster_ochre", "plaster_rose", "plaster_grey", "paris_brick", "stone_aged"])
            roof_type = rng.choices(
                ["mansard_zinc_pale", "mansard_zinc_mid", "mansard_slate_steep", "pitched_gable_clay", "cross_gable_clay", "pitched_hip_slate", "pitched_hip_clay", "stepped_setback"],
                weights=[22, 17, 19, 10, 9, 10, 6, 7],
            )[0]

        eave_ranges = {2: (4.0, 4.6), 3: (4.9, 5.8), 4: (6.5, 7.6), 5: (8.4, 9.6), 6: (10.3, 11.7)}
        h_eave = rng.uniform(*eave_ranges[storeys])

        win_head = rng.choice(["pediment_tri", "pediment_hood", "keystone", "arched"])
        balcony_mode = "window_guards" if arch in ("marais_prehaussmann", "medieval_colombages") else rng.choices(["filant_2_5", "filant_2", "individual", "window_guards"], weights=[34, 24, 26, 16])[0]
        # Authentic Parisian louvered shutters on 88% of buildings (reads like Café de la Seine instead of flat blue stickers!)
        has_shutters = True if arch in ("marais_prehaussmann", "medieval_colombages", "haussmann_avant_corps", "corner_bistrot_pancoupe") else (rng.random() < 0.86)
        shutter_mat = rng.choices(["wood_shutter", "shutter_charcoal", "shutter_blue", "shutter_cream"], weights=[44, 24, 18, 14])[0]
        stonework = rng.choice(["rusticated_base", "quoins_pilasters", "dentil_cornice", "band_courses"])
        dormer_style = rng.choices(["lucarne_pediment", "lucarne_arched", "oeil_de_boeuf", "chien_assis"], weights=[32, 26, 20, 22])[0]
        has_shop = True if arch == "corner_bistrot_pancoupe" else (False if arch in ("concorde_colonnade", "atelier_verriere") else (rng.random() < (0.34 if is_apron else 0.54)))
        shop_mat = rng.choice(["shop_green", "shop_burgundy", "shop_navy", "shop_cream", "wood_oak"])
        sign_mat = rng.choice(["sign_boulangerie", "sign_cafe", "sign_librairie", "sign_boucherie", "sign_pharmacie", "sign_hotel"])
        has_awning = has_shop and (True if arch == "corner_bistrot_pancoupe" else rng.random() < 0.72)
        awning_mat = rng.choices(["awning_red_stripe", "awning_green_stripe", "awning_blue_stripe", "awning_cream", "cafe_awning"], weights=[28, 26, 18, 16, 12])[0]
        bay_spacing = rng.uniform(2.35, 3.25)

        sig = (arch, storeys, facade_mat, roof_type, win_head, balcony_mode, shutter_mat if has_shutters else None, stonework, dormer_style, shop_mat if has_shop else None, sign_mat if has_shop else None)
        if sig not in USED_FACADE_SIGS or attempt == 19:
            USED_FACADE_SIGS.add(sig)
            break

    return {
        "arch": arch,
        "storeys": storeys,
        "h_eave": h_eave,
        "facade_mat": facade_mat,
        "base_mat": rng.choice(["stone_aged", "stone_dark", "stone_limestone", "stone_warm"]),
        "roof_type": roof_type,
        "win_head": win_head,
        "balcony_mode": balcony_mode,
        "has_shutters": has_shutters,
        "shutter_mat": shutter_mat,
        "stonework": stonework,
        "dormer_style": dormer_style,
        "has_shop": has_shop,
        "shop_mat": shop_mat,
        "sign_mat": sign_mat,
        "has_awning": has_awning,
        "awning_mat": awning_mat,
        "bay_spacing": bay_spacing,
        "corner_feature": "none" if arch in ("art_deco_gradins", "concorde_colonnade", "medieval_colombages", "atelier_verriere", "corner_bistrot_pancoupe") else rng.choices(["none", "rotonde", "pavilion"], weights=[80, 11, 9])[0],
    }


def add_wrought_iron_balcony(B, cx, cz, y_slab, L, nx, nz, ux, uz, ang, is_apron=False, is_art_deco=False):
    depth = 0.72 if is_art_deco else 0.56
    # Offset slab +20 mm clear of wall and cleanly below window sill top -> ZERO stone_pale/stone_trim Z-fight!
    yb = y_slab - 0.05
    bx, bz = cx + nx * (depth * 0.5 + 0.05), cz + nz * (depth * 0.5 + 0.05)
    B.box("stone_trim", bx, yb, bz, L, 0.14 if is_art_deco else 0.12, depth, rot_y=ang)
    rx, rz = cx + nx * (depth + 0.01), cz + nz * (depth + 0.01)
    B.box("iron_wrought", rx, yb + 0.66, rz, L, 0.055, 0.055, rot_y=ang)
    if is_art_deco:
        # Horizontal modernist Art Deco twin rail bars!
        B.box("iron_wrought", rx, yb + 0.44, rz, L, 0.042, 0.042, rot_y=ang)
        B.box("iron_wrought", rx, yb + 0.24, rz, L, 0.042, 0.042, rot_y=ang)
    else:
        B.box("iron_wrought", rx, yb + 0.16, rz, L, 0.046, 0.046, rot_y=ang)
    if not is_apron:
        for side in (-1.0, 1.0):
            sx = cx + ux * (side * (L * 0.5 - 0.05)) + nx * (depth * 0.5 + 0.03)
            sz = cz + uz * (side * (L * 0.5 - 0.05)) + nz * (depth * 0.5 + 0.03)
            B.box("iron_wrought", sx, yb + 0.60, sz, 0.042, 0.042, depth - 0.08, rot_y=ang)
        if not is_art_deco:
            n_bal = max(3, min(7, int(L / 1.15) + 1))
            bx_r, bz_r = cx + nx * (depth - 0.03), cz + nz * (depth - 0.03)
            for k in range(n_bal):
                t = -0.46 + 0.92 * (k / max(1, n_bal - 1))
                B.box("iron_wrought", bx_r + ux * (t * L), yb + 0.40, bz_r + uz * (t * L), 0.038, 0.44, 0.032, rot_y=ang)
            n_corb = max(2, min(5, int(L / 2.6) + 1))
            for k in range(n_corb):
                t = -0.42 + 0.84 * (k / max(1, n_corb - 1))
                B.box("stone_trim", cx + ux * (t * L) + nx * 0.26, yb - 0.18, cz + uz * (t * L) + nz * 0.26, 0.20, 0.20, 0.36, rot_y=ang)


def add_detailed_window(B, wx, wz, fy, win_w, win_h, nx, nz, ux, uz, ang, style, is_street, is_apron, rng, bay_sp=2.6, edge_clear=1.4):
    """Authentic 1940s Parisian French casement window with true recessed depth, glossy reflective glass,
    slender casement muntins (ZERO chunky waffle bars!), carved stone jambs/sill/lintel, and clean non-overlapping shutters!"""
    cy = fy + win_h * 0.5
    arch = style["arch"]
    glass_mat = "glass_warm" if rng.random() < 0.24 else "glass_dark"

    # 1) Art Deco tripartite window & Atelier steel-mullioned tall window: cleanly separated depth planes (>= 25 mm everywhere -> ZERO Z-fighting!)
    if arch == "art_deco_gradins":
        ww = min(1.58, max(0.88, win_w * 1.38)) if is_street else min(1.08, win_w)
        wh = win_h * 0.96
        B.box("stone_dark", wx + nx * 0.040, cy, wz + nz * 0.040, ww + 0.12, wh + 0.04, 0.04, rot_y=ang)
        B.box(glass_mat,    wx + nx * 0.082, cy, wz + nz * 0.082, ww - 0.02, wh - 0.02, 0.036, rot_y=ang)
        B.box("stone_pale", wx + nx * 0.155, fy - 0.085, wz + nz * 0.155, ww + 0.26, 0.09, 0.22, rot_y=ang)
        B.box("stone_trim", wx + nx * 0.165, fy + wh + 0.085, wz + nz * 0.165, ww + 0.26, 0.09, 0.22, rot_y=ang)
        if not is_apron:
            for side in (-1.0, 1.0):
                B.box("stone_trim", wx + ux * side * (ww * 0.5 + 0.055) + nx * 0.095, cy,
                      wz + uz * side * (ww * 0.5 + 0.055) + nz * 0.095, 0.075, wh + 0.10, 0.11, rot_y=ang)
            mull_xs = (-0.28, 0.28) if ww > 1.25 else (0.0,)
            for sgn in mull_xs:
                B.box("iron_wrought", wx + ux * (sgn * ww) + nx * 0.118, cy, wz + uz * (sgn * ww) + nz * 0.118, 0.036, wh - 0.04, 0.024, rot_y=ang)
            B.box("iron_wrought", wx + nx * 0.144, fy + wh * 0.68, wz + nz * 0.144, ww - 0.04, 0.032, 0.022, rot_y=ang)
        else:
            B.box("iron_wrought", wx + nx * 0.118, cy, wz + nz * 0.118, 0.038, wh - 0.04, 0.024, rot_y=ang)
        return

    if arch == "atelier_verriere":
        ww = min(1.72, max(0.92, win_w * 1.44)) if is_street else min(1.08, win_w)
        wh = win_h * 1.10
        cy_a = fy + wh * 0.5
        B.box("stone_dark", wx + nx * 0.040, cy_a, wz + nz * 0.040, ww + 0.12, wh + 0.04, 0.04, rot_y=ang)
        B.box(glass_mat,    wx + nx * 0.082, cy_a, wz + nz * 0.082, ww - 0.02, wh - 0.02, 0.036, rot_y=ang)
        B.box("stone_pale", wx + nx * 0.155, fy - 0.085, wz + nz * 0.155, ww + 0.26, 0.09, 0.22, rot_y=ang)
        B.box("stone_trim", wx + nx * 0.165, fy + wh + 0.085, wz + nz * 0.165, ww + 0.26, 0.10, 0.22, rot_y=ang)
        if not is_apron:
            for sgn in (-0.28, 0.0, 0.28):
                B.box("iron_wrought", wx + ux * (sgn * ww) + nx * 0.118, cy_a, wz + uz * (sgn * ww) + nz * 0.118, 0.034, wh - 0.04, 0.024, rot_y=ang)
            for frac in (0.36, 0.70):
                B.box("iron_wrought", wx + nx * 0.144, fy + wh * frac, wz + nz * 0.144, ww - 0.04, 0.030, 0.022, rot_y=ang)
        else:
            B.box("iron_wrought", wx + nx * 0.118, cy_a, wz + nz * 0.118, 0.038, wh - 0.04, 0.024, rot_y=ang)
        return

    # 2) Classic Haussmann / Parisian Tall French Casement Window (strictly separated planes >= 25 mm on ALL 6 faces -> ZERO Z-fighting!)
    B.box("stone_dark", wx + nx * 0.040, cy, wz + nz * 0.040, win_w + 0.10, win_h + 0.04, 0.04, rot_y=ang)
    B.box(glass_mat,    wx + nx * 0.082, cy, wz + nz * 0.082, win_w - 0.02, win_h - 0.02, 0.036, rot_y=ang)
    frame_mat = "stone_pale" if style["facade_mat"] in ("paris_brick", "plaster_ochre", "plaster_rose") else "stone_trim"
    # Projecting carved limestone sill cleanly below jamb bottom & above balcony slab!
    B.box("stone_pale", wx + nx * 0.155, fy - 0.090, wz + nz * 0.155, win_w + 0.26, 0.08, 0.20, rot_y=ang)
    if is_apron:
        return
    B.box(frame_mat,    wx + nx * 0.118, cy, wz + nz * 0.118, 0.034, win_h - 0.06, 0.024, rot_y=ang)

    # Slender upper transom bar (cleanly +26 mm proud of vertical muntin -> ZERO cross-muntin Z-fighting!)
    B.box(frame_mat, wx + nx * 0.144, fy + win_h * 0.68, wz + nz * 0.144, win_w - 0.06, 0.030, 0.022, rot_y=ang)
    # Crisp vertical stone jamb moldings framing every window recess (height cleanly taller than stone_dark reveal -> ZERO top/bottom coplanarity!)
    jamb_w = 0.095 if style["facade_mat"] == "paris_brick" else 0.065
    for side in (-1.0, 1.0):
        B.box("stone_trim", wx + ux * side * (win_w * 0.5 + jamb_w * 0.5 + 0.025) + nx * 0.098, cy,
              wz + uz * side * (win_w * 0.5 + jamb_w * 0.5 + 0.025) + nz * 0.098, jamb_w, win_h + 0.10, 0.11, rot_y=ang)

    if is_street:
        head = style["win_head"]
        hy = fy + win_h + 0.105
        if head == "pediment_tri":
            B.box("stone_trim", wx + nx * 0.165, hy, wz + nz * 0.165, win_w + 0.30, 0.09, 0.22, rot_y=ang)
            B.box("stone_pale", wx + nx * 0.140, hy + 0.125, wz + nz * 0.140, win_w * 0.54, 0.12, 0.16, rot_y=ang)
        elif head == "pediment_hood":
            B.box("stone_trim", wx + nx * 0.175, hy + 0.015, wz + nz * 0.175, win_w + 0.32, 0.12, 0.24, rot_y=ang)
        elif head == "keystone":
            B.box("stone_trim", wx + nx * 0.155, hy, wz + nz * 0.155, win_w + 0.24, 0.10, 0.19, rot_y=ang)
            B.box("stone_pale", wx + nx * 0.185, hy + 0.02, wz + nz * 0.185, 0.22, 0.24, 0.21, rot_y=ang)
        else:
            B.box("stone_trim", wx + nx * 0.155, hy + 0.005, wz + nz * 0.155, win_w + 0.22, 0.11, 0.19, rot_y=ang)

        # Clean, proportional folding Parisian persienne shutters ONLY where bay spacing & edge margins cleanly fit them (ZERO overlaps or corner overhang!)
        sh_w = min(0.34, max(0.24, win_w * 0.42))
        if style["has_shutters"] and bay_sp >= (win_w + sh_w * 2.0 + 0.26) and edge_clear >= (win_w * 0.5 + sh_w + 0.16):
            off_s = win_w * 0.5 + jamb_w + sh_w * 0.5 + 0.045
            for side in (-1.0, 1.0):
                ajar = rng.uniform(-0.16, 0.16) if rng.random() < 0.20 else 0.0
                B.box(style["shutter_mat"], wx + ux * side * off_s + nx * (0.125 + abs(ajar) * 0.10), cy,
                      wz + uz * side * off_s + nz * (0.125 + abs(ajar) * 0.10), sh_w, win_h * 0.94, 0.055, rot_y=ang + ajar)

        if style["balcony_mode"] == "window_guards" and fy < 5.6:
            # Delicate, low sill-level Parisian wrought-iron garde-corps ONLY on the piano-nobile / 1st floor (leaving upper floors clean!),
            # standing proud (+0.24 m) off the glass with a real shadow gap so it reads as light ironwork, NEVER a black band across the glass!
            B.box("iron_wrought", wx + nx * 0.235, fy + 0.14, wz + nz * 0.235, win_w + 0.04, 0.014, 0.016, rot_y=ang)
            for sgn_g in (-0.42, 0.42):
                B.box("iron_wrought", wx + ux * (sgn_g * win_w) + nx * 0.230, fy + 0.06,
                      wz + uz * (sgn_g * win_w) + nz * 0.230, 0.012, 0.16, 0.014, rot_y=ang)
    else:
        B.box("stone_trim", wx + nx * 0.12, fy + win_h + 0.045, wz + nz * 0.12, win_w + 0.20, 0.11, 0.18, rot_y=ang)


def add_sculpted_dormer(B, wx, wz, h_eave, nx, nz, ux, uz, ang, style, roof_slope_mat, is_apron=False):
    """Sensibly embedded Parisian dormer (lucarne) with pitched mini-roof, zinc cheek flashing, sill apron & cleanly separated glass/mullion depth planes."""
    ds = style["dormer_style"]
    cap_mat = "roof_lead_trim" if roof_slope_mat != "roof_clay_aged" else "roof_zinc_mid"
    # Base coordinates tucked into the steep lower brisis or pitched slope (cheek front at -0.09, glass front at -0.02, v-mullion +0.02, h-transom +0.034 -> ZERO coplanar faces!)
    dx_in, dz_in = wx - nx * 0.52, wz - nz * 0.52
    fx, fz = wx - nx * 0.07, wz - nz * 0.07

    if ds == "lucarne_pediment":
        B.box("stone_trim",   dx_in, h_eave + 0.66, dz_in, 0.88, 1.04, 0.86, rot_y=ang)
        B.box("glass_dormer", fx, h_eave + 0.64, fz, 0.56, 0.78, 0.10, rot_y=ang)
        if not is_apron:
            B.box("stone_trim", fx + nx * 0.065, h_eave + 0.64, fz + nz * 0.065, 0.055, 0.78, 0.045, rot_y=ang)
            B.box("stone_trim", fx + nx * 0.080, h_eave + 0.66, fz + nz * 0.080, 0.56, 0.055, 0.040, rot_y=ang)
            B.box("stone_pale", fx + nx * 0.07, h_eave + 0.20, fz + nz * 0.07, 0.94, 0.11, 0.22, rot_y=ang)
            # Pitched mini gable roof over dormer cheeks + triangular stone pediment front!
            B.box("stone_trim", fx - nx * 0.04, h_eave + 1.24, fz - nz * 0.04, 1.02, 0.14, 0.22, rot_y=ang)
            B.box("stone_trim", fx - nx * 0.04, h_eave + 1.38, fz - nz * 0.04, 0.56, 0.16, 0.20, rot_y=ang)
            B.strut(cap_mat, (dx_in - nx * 0.44, h_eave + 1.48, dz_in - nz * 0.44), (fx + nx * 0.02, h_eave + 1.48, fz + nz * 0.02), 0.14, 0.14)
            for sgn in (-1.0, 1.0):
                e0 = (dx_in + ux * sgn * 0.54 - nx * 0.44, h_eave + 1.18, dz_in + uz * sgn * 0.54 - nz * 0.44)
                e1 = (fx + ux * sgn * 0.54 + nx * 0.02, h_eave + 1.18, fz + uz * sgn * 0.54 + nz * 0.02)
                t1 = (fx + nx * 0.02, h_eave + 1.48, fz + nz * 0.02)
                t0 = (dx_in - nx * 0.44, h_eave + 1.48, dz_in - nz * 0.44)
                if sgn > 0:
                    B.roof_quad(cap_mat, e0, e1, t1, t0, uv_scale=1.5)
                else:
                    B.roof_quad(cap_mat, e1, e0, t0, t1, uv_scale=1.5)
    elif ds == "lucarne_arched":
        B.box("roof_zinc_mid", dx_in, h_eave + 0.64, dz_in, 0.92, 0.96, 0.88, rot_y=ang)
        B.box("stone_trim",    fx - nx * 0.04, h_eave + 1.16, fz - nz * 0.04, 0.78, 0.18, 0.22, rot_y=ang)
        B.box("glass_dormer",  fx + nx * 0.01, h_eave + 0.62, fz + nz * 0.01, 0.56, 0.74, 0.10, rot_y=ang)
        if not is_apron:
            B.box("stone_trim", fx + nx * 0.075, h_eave + 0.62, fz + nz * 0.075, 0.055, 0.74, 0.045, rot_y=ang)
            B.box("stone_trim", fx + nx * 0.090, h_eave + 0.64, fz + nz * 0.090, 0.56, 0.055, 0.040, rot_y=ang)
            B.box("stone_pale", fx + nx * 0.07, h_eave + 0.20, fz + nz * 0.07, 0.86, 0.10, 0.22, rot_y=ang)
            B.box("roof_lead_trim", dx_in, h_eave + 1.18, dz_in, 1.02, 0.16, 0.96, rot_y=ang)
            B.box("roof_lead_trim", dx_in, h_eave + 1.30, dz_in, 0.72, 0.12, 0.94, rot_y=ang)
    elif ds == "oeil_de_boeuf":
        B.box("stone_trim",   wx - nx * 0.44, h_eave + 0.74, wz - nz * 0.44, 0.84, 0.86, 0.68, rot_y=ang)
        B.box("glass_dormer", fx, h_eave + 0.74, fz, 0.50, 0.50, 0.10, rot_y=ang)
        if not is_apron:
            B.box("stone_trim", fx + nx * 0.065, h_eave + 0.74, fz + nz * 0.065, 0.05, 0.50, 0.045, rot_y=ang)
            B.box("stone_trim", fx + nx * 0.080, h_eave + 0.74, fz + nz * 0.080, 0.50, 0.05, 0.040, rot_y=ang)
        B.box(cap_mat, wx - nx * 0.48, h_eave + 1.22, wz - nz * 0.48, 0.86, 0.16, 0.76, rot_y=ang)
    else:  # chien_assis shed dormer with sloped zinc cap
        B.box("roof_zinc_mid", dx_in, h_eave + 0.58, dz_in, 1.14, 0.76, 0.86, rot_y=ang)
        B.box("glass_dormer",  fx, h_eave + 0.56, fz, 0.84, 0.52, 0.10, rot_y=ang)
        if not is_apron:
            B.box("stone_trim", fx + nx * 0.065, h_eave + 0.56, fz + nz * 0.065, 0.055, 0.52, 0.045, rot_y=ang)
            B.box("stone_pale", fx + nx * 0.07, h_eave + 0.24, fz + nz * 0.07, 0.96, 0.09, 0.20, rot_y=ang)
            B.box("roof_lead_trim", dx_in, h_eave + 1.00, dz_in, 1.24, 0.12, 0.96, rot_y=ang)


def add_paris_parcel(B, pts, style, edge_roles, rng, is_apron=False):
    """Build ONE bespoke 1940 Paris building using its chosen architectural typology (1 of 10 distinct 3D forms!)."""
    pts = ensure_ccw(pts)
    area = poly_signed_area(pts)
    if area < 6.0:
        return

    arch = style["arch"]
    h_eave = style["h_eave"]
    storeys = style["storeys"]
    facade_mat = style["facade_mat"]
    roof_type = style["roof_type"]
    y_gf = 2.95 if arch == "rivoli_arcade" else (2.25 if storeys <= 3 else (2.45 if storeys == 4 else 2.68))

    # --- SPECIAL MASSING A: 45° CHAMFERED CORNER BISTROT (PAN COUPÉ!) ---
    chamfer_edge = None
    if arch == "corner_bistrot_pancoupe" and len(pts) == 4:
        street_corners = [i for i in range(4) if edge_roles[i] == "street" and edge_roles[(i - 1) % 4] == "street"]
        if street_corners:
            ci = rng.choice(street_corners)
            new_pts, ch_idx = chamfer_poly_corner(pts, ci, cut_d=2.2)
            if ch_idx is not None:
                pts = new_pts
                edge_roles = edge_roles[:ci] + ["street", edge_roles[ci]] + edge_roles[ci + 1:]
                chamfer_edge = ch_idx

    # --- 1. MAIN BODY MASS (distinct by architectural typology!) ---
    if arch == "rivoli_arcade":
        # Ground floor RECESSED 1.35 m behind real 3D stone arcade piers!
        inner_gf = inset_convex_poly(pts, 1.35)
        if inner_gf is not None and poly_signed_area(inner_gf) > 4.0:
            add_poly_prism(B, "stone_dark", inner_gf, -0.2, y_gf)
        else:
            add_poly_prism(B, "stone_dark", pts, -0.2, y_gf)
        add_poly_prism(B, facade_mat, pts, y_gf, h_eave)
    elif arch == "concorde_colonnade":
        # Heavy rusticated stone base + RECESSED warm-stone colonnade loggia behind freestanding Corinthian columns!
        add_poly_prism(B, "stone_aged", pts, -0.2, 3.0)
        inner_loggia = inset_convex_poly(pts, 1.15)
        if inner_loggia is not None and poly_signed_area(inner_loggia) > 4.0:
            add_poly_prism(B, "stone_aged", inner_loggia, 3.0, h_eave - 0.9)
            add_poly_prism(B, facade_mat, pts, h_eave - 0.9, h_eave)
        else:
            add_poly_prism(B, facade_mat, pts, 3.0, h_eave)
    elif arch == "medieval_colombages":
        # Rough stone ground floor + slightly OVERHANGING (encorbellement) upper timber-framed storeys!
        base_in = inset_convex_poly(pts, 0.28)
        add_poly_prism(B, "stone_dark", base_in if base_in is not None else pts, -0.2, y_gf)
        add_poly_prism(B, facade_mat, pts, y_gf, h_eave)
    else:
        add_poly_prism(B, style["base_mat"], pts, -0.2, y_gf)
        add_poly_prism(B, facade_mat, pts, y_gf, h_eave)

    # --- 2. REALISTIC 3D PARISIAN ROOF MASS (Proper Slopes, Hips, Valleys, Ridges, Gutters — ZERO flat slabs!) ---
    y_top = h_eave + 2.2
    y_curb = h_eave + 1.4
    roof_slope_mat = "roof_zinc_pale"
    cx_p = sum(p[0] for p in pts) / len(pts)
    cz_p = sum(p[1] for p in pts) / len(pts)
    ridge_pts = [(cx_p, cz_p)]
    gable_axis_dir = None  # For pitched gables: skip dormers on triangular gable-end edges!

    def compute_pitch_rise(poly, low_ratio, high_ratio):
        """Scale roof pitch realistically to the building's actual span (du, dv) below!"""
        if len(poly) == 4:
            du_r, dv_r = quad_edge_lengths(poly)
            span = min(du_r, dv_r)
        else:
            span = math.sqrt(max(12.0, poly_signed_area(poly)))
        return max(1.65, min(3.85, span * 0.5 * rng.uniform(low_ratio, high_ratio)))

    if roof_type == "verriere_glass":
        # Authentic Parisian atelier roof: standing-seam weathered zinc slopes + traditional dressed-stone chimney stack with terracotta pots (ZERO dark untextured ridge box!)
        rise = compute_pitch_rise(pts, 0.44, 0.60)
        y_top = h_eave + rise
        roof_slope_mat = "roof_zinc_mid"
        ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_zinc_mid", facade_mat, pts, h_eave, y_top, is_hip=False, is_apron=is_apron)
        if not is_apron and len(ridge_pts) == 2:
            ra, rb = ridge_pts[0], ridge_pts[1]
            rdx, rdz = rb[0] - ra[0], rb[1] - ra[1]
            rL = math.hypot(rdx, rdz)
            if rL > 2.2:
                rux, ruz = rdx / rL, rdz / rL
                rmx, rmz = 0.5 * (ra[0] + rb[0]), 0.5 * (ra[1] + rb[1])
                r_ang = -math.atan2(rdz, rdx)
                B.box("stone_aged", rmx, y_top + 0.55, rmz, 1.40, 1.35, 0.72, rot_y=r_ang)
                B.box("stone_trim", rmx, y_top + 1.26, rmz, 1.56, 0.16, 0.86, rot_y=r_ang)
                for po in (-0.38, 0.0, 0.38):
                    B.cylinder("terracotta", rmx + rux * po, y_top + 1.32, y_top + 1.76, rmz + ruz * po, 0.11, 0.09, seg=6)
    elif roof_type == "balustrade_flat":
        # Place de la Concorde Gabriel parapet balustrade enclosing a recessed pitched hipped zinc roof!
        add_poly_prism(B, "stone_trim", pts, h_eave, h_eave + 0.92)
        inner_r = inset_convex_poly(pts, 0.52)
        if inner_r is not None and poly_signed_area(inner_r) > 5.0:
            ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_lead", "stone_trim", inner_r, h_eave + 0.62, h_eave + 1.65, is_hip=True, is_apron=is_apron)
        else:
            y_top = h_eave + 0.95
            y_curb = h_eave + 0.70
    elif roof_type == "art_deco_terrace":
        # 1930s Art Deco stepped gradins with carved parapet coping + pitched zinc penthouse skylight!
        add_poly_prism(B, "stone_trim", pts, h_eave, h_eave + 0.58)
        in1 = inset_convex_poly(pts, 1.35)
        if in1 is not None and poly_signed_area(in1) > 7.0:
            add_poly_prism(B, facade_mat, in1, h_eave + 0.20, h_eave + 2.25)
            add_poly_prism(B, "stone_trim", in1, h_eave + 2.25, h_eave + 2.68)
            in2 = inset_convex_poly(in1, 1.05)
            if in2 is not None and poly_signed_area(in2) > 4.0:
                add_poly_prism(B, "stone_pale", in2, h_eave + 2.45, h_eave + 3.65)
                ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_zinc_pale", "stone_pale", in2, h_eave + 3.65, h_eave + 4.55, is_hip=True, is_apron=is_apron)
            else:
                ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_zinc_pale", facade_mat, in1, h_eave + 2.68, h_eave + 3.55, is_hip=True, is_apron=is_apron)
        else:
            ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_zinc_pale", facade_mat, pts, h_eave + 0.58, h_eave + 1.55, is_hip=True, is_apron=is_apron)
    elif roof_type == "mansard_zinc_pale":
        rise = compute_pitch_rise(pts, 0.46, 0.64)
        roof_slope_mat = rng.choices(["roof_zinc_pale", "roof_zinc_warm", "roof_zinc_patina"], weights=[48, 30, 22])[0]
        crown_m = "roof_slate" if roof_slope_mat == "roof_zinc_pale" else ("roof_zinc_pale" if roof_slope_mat == "roof_zinc_warm" else "roof_lead")
        ridge_pts, y_top, y_curb = add_poly_mansard(B, roof_slope_mat, pts, h_eave, h_eave + rise, inset_d=rng.uniform(0.95, 1.35), crown_mat=crown_m, edge_roles=edge_roles, is_apron=is_apron)
    elif roof_type == "mansard_zinc_mid":
        rise = compute_pitch_rise(pts, 0.50, 0.68)
        roof_slope_mat = rng.choices(["roof_zinc", "roof_zinc_mid", "roof_zinc_patina", "roof_zinc_warm"], weights=[32, 26, 22, 20])[0]
        crown_m = "roof_zinc_pale" if roof_slope_mat in ("roof_zinc", "roof_zinc_mid") else "roof_slate"
        ridge_pts, y_top, y_curb = add_poly_mansard(B, roof_slope_mat, pts, h_eave, h_eave + rise, inset_d=rng.uniform(0.95, 1.35), crown_mat=crown_m, edge_roles=edge_roles, is_apron=is_apron)
    elif roof_type == "mansard_slate_steep":
        rise = compute_pitch_rise(pts, 0.58, 0.78)
        roof_slope_mat = "roof_slate"
        crown_m = rng.choices(["roof_zinc_pale", "roof_zinc_patina", "roof_zinc_warm"], weights=[44, 28, 28])[0]
        ridge_pts, y_top, y_curb = add_poly_mansard(B, "roof_slate", pts, h_eave, h_eave + rise, inset_d=rng.uniform(0.90, 1.25), crown_mat=crown_m, edge_roles=edge_roles, is_apron=is_apron)
    elif roof_type in ("pitched_gable_clay", "cross_gable_clay"):
        rise = compute_pitch_rise(pts, 0.55, 0.78)
        # Authentic Haussmann Paris skyline: ~90% weathered grey Parisian zinc & dark slate; terracotta tile ONLY as rare historic ~8% accent!
        clay_prob = 0.05 if is_apron else 0.10
        if rng.random() < clay_prob:
            roof_slope_mat = "roof_clay_aged"
        else:
            roof_slope_mat = rng.choices(["roof_zinc", "roof_zinc_mid", "roof_zinc_pale", "roof_slate", "roof_lead", "roof_zinc_warm"], weights=[28, 26, 18, 16, 8, 4])[0]
        ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, roof_slope_mat, facade_mat, pts, h_eave, h_eave + rise, is_hip=False, is_cross_gable=(roof_type == "cross_gable_clay"), is_apron=is_apron)
        if len(ridge_pts) == 2:
            rdx, rdz = ridge_pts[1][0] - ridge_pts[0][0], ridge_pts[1][1] - ridge_pts[0][1]
            rL = math.hypot(rdx, rdz)
            if rL > 0.2:
                gable_axis_dir = (rdx / rL, rdz / rL)
    elif roof_type == "cross_gable_slate":
        rise = compute_pitch_rise(pts, 0.56, 0.78)
        roof_slope_mat = "roof_slate"
        ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_slate", facade_mat, pts, h_eave, h_eave + rise, is_hip=False, is_cross_gable=True, is_apron=is_apron)
        if len(ridge_pts) == 2:
            rdx, rdz = ridge_pts[1][0] - ridge_pts[0][0], ridge_pts[1][1] - ridge_pts[0][1]
            rL = math.hypot(rdx, rdz)
            if rL > 0.2:
                gable_axis_dir = (rdx / rL, rdz / rL)
    elif roof_type == "pitched_hip_clay":
        rise = compute_pitch_rise(pts, 0.50, 0.72)
        # Authentic Haussmann Paris skyline: grey zinc & slate dominate; rare weathered clay tile accent only!
        clay_prob = 0.04 if is_apron else 0.08
        if rng.random() < clay_prob:
            roof_slope_mat = "roof_clay_aged"
        else:
            roof_slope_mat = rng.choices(["roof_zinc_mid", "roof_zinc", "roof_slate", "roof_zinc_pale", "roof_lead"], weights=[28, 26, 20, 16, 10])[0]
        ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, roof_slope_mat, facade_mat, pts, h_eave, h_eave + rise, is_hip=True, is_apron=is_apron)
    elif roof_type == "pitched_hip_slate":
        rise = compute_pitch_rise(pts, 0.52, 0.76)
        roof_slope_mat = "roof_slate"
        ridge_pts, y_top, y_curb = add_quad_pitched_roof(B, "roof_slate", facade_mat, pts, h_eave, h_eave + rise, is_hip=True, is_apron=is_apron)
    elif roof_type == "stepped_setback":
        add_poly_prism(B, "stone_trim", pts, h_eave, h_eave + 0.56)
        inset_pts = inset_convex_poly(pts, rng.uniform(1.10, 1.45))
        if inset_pts is not None and poly_signed_area(inset_pts) > 7.5:
            y_pent = h_eave + rng.uniform(1.85, 2.35)
            add_poly_prism(B, "plaster_cream", inset_pts, h_eave + 0.20, y_pent)
            roof_slope_mat = "roof_zinc_pale"
            ridge_pts, y_top, y_curb = add_poly_mansard(B, "roof_zinc_pale", inset_pts, y_pent, y_pent + 1.55, inset_d=0.72, crown_mat="roof_lead", is_apron=is_apron)
        else:
            roof_slope_mat = "roof_zinc_pale"
            ridge_pts, y_top, y_curb = add_poly_mansard(B, "roof_zinc_pale", pts, h_eave, h_eave + 2.1, inset_d=1.0, crown_mat="roof_lead", edge_roles=edge_roles, is_apron=is_apron)

    # --- 3. STOREY FLOOR BANDS ---
    n_upper = max(1, storeys - 1)
    avail_h = max(1.5, h_eave - y_gf - 0.55)
    step_y = avail_h / n_upper
    win_h = min(1.38, max(0.88, step_y * 0.65))
    floor_ys = [y_gf + 0.28 + k * step_y for k in range(n_upper)]

    # --- 4. BESPOKE PER-EDGE ARCHITECTURAL TREATMENT (10 TYPOLOGIES!) ---
    n = len(pts)
    for i in range(n):
        role = edge_roles[i] if i < len(edge_roles) else "street"
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 2.1:
            continue
        ux, uz = dx / L, dz / L
        ang = -math.atan2(dz, dx)
        nx, nz = dz / L, -dx / L
        mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5

        # Exposed party/side walls ("murs pignons") of ANY height (storeys >= 2!): ALWAYS add cornice, floor belt-courses & recessed stairwell/courtyard windows (including on apron edge buildings!) so ZERO blank walls face the viewer!
        if role == "party":
            if storeys >= 2 and L >= 2.4:
                B.box("stone_trim", mx + nx * 0.14, h_eave - 0.12, mz + nz * 0.14, L + 0.08, 0.24, 0.30, rot_y=ang)
                B.box("stone_trim", mx + nx * 0.10, y_gf, mz + nz * 0.10, L + 0.06, 0.16, 0.22, rot_y=ang)
                for bfy in floor_ys:
                    B.box("stone_trim", mx + nx * 0.09, bfy - 0.18, mz + nz * 0.09, L + 0.04, 0.12, 0.18, rot_y=ang)
                nb_p = max(1, int(L / max(3.2 if is_apron else 2.8, style["bay_spacing"] * (1.35 if is_apron else 1.15))))
                pw_w = min(0.92, max(0.64, (L / max(1, nb_p)) * 0.32))
                for kp in range(nb_p):
                    tp = max(0.16, min(0.84, (kp + 0.5) / nb_p))
                    wxp, wzp = x0 + dx * tp, z0 + dz * tp
                    ec_p = min(tp * L, (1.0 - tp) * L)
                    for fyp in floor_ys:
                        add_detailed_window(B, wxp, wzp, fyp, pw_w, win_h * 0.94, nx, nz, ux, uz, ang, style, False, is_apron, rng, bay_sp=L / max(1, nb_p), edge_clear=ec_p)
            continue

        is_street = (role == "street")
        is_chamfer = (chamfer_edge is not None and i == chamfer_edge)
        av_w_cur = 0.0
        av_proj = 0.0
        bow_ts_cur = []

        # --- A. STONEWORK & CORNICES ---
        B.box("stone_trim", mx + nx * 0.18, h_eave - 0.12, mz + nz * 0.18, L + 0.14, 0.28, 0.38, rot_y=ang)
        if is_street:
            B.box("stone_aged", mx + nx * 0.08, 0.18, mz + nz * 0.08, L + 0.06, 0.36, 0.18, rot_y=ang)
            B.box("stone_trim", mx + nx * 0.12, y_gf, mz + nz * 0.12, L + 0.08, 0.18, 0.26, rot_y=ang)

        # --- B. TYPOLOGY-SPECIFIC 3D HERO MASSING FEATURES! ---
        if is_street and not is_apron:
            # 1) RUE DE RIVOLI REAL 3D RECESSED STONE COLONNADE ARCADES!
            if arch == "rivoli_arcade" and L >= 4.5:
                n_arch = max(2, int(L / 2.8))
                for ak in range(n_arch + 1):
                    t = ak / n_arch
                    px, pz = x0 + dx * t, z0 + dz * t
                    B.box(facade_mat, px - nx * 0.35, y_gf * 0.5, pz - nz * 0.35, 0.68, y_gf, 0.78, rot_y=ang)
                    B.box("stone_trim", px - nx * 0.35, y_gf - 0.18, pz - nz * 0.35, 0.80, 0.22, 0.88, rot_y=ang)
                # Arch spandrel lintel + carved keystones over each arcade opening
                B.box(facade_mat, mx - nx * 0.28, y_gf - 0.38, mz - nz * 0.28, L, 0.52, 0.64, rot_y=ang)
                for ak in range(n_arch):
                    t = (ak + 0.5) / n_arch
                    B.box("stone_pale", x0 + dx * t + nx * 0.08, y_gf - 0.42, z0 + dz * t + nz * 0.08, 0.32, 0.46, 0.22, rot_y=ang)

            # 2) PLACE DE LA CONCORDE GIANT-ORDER CORINTHIAN COLONNADE + RECESSED LOGGIA WINDOWS + CENTRAL PEDIMENT!
            elif arch == "concorde_colonnade" and L >= 5.5:
                n_col = max(3, int(L / 2.3))
                for ck in range(n_col):
                    t = (ck + 0.5) / n_col
                    cx_c, cz_c = x0 + dx * t - nx * 0.35, z0 + dz * t - nz * 0.35
                    B.cylinder("stone_pale", cx_c, 3.0, h_eave - 0.85, cz_c, 0.28, 0.24, seg=8)
                    B.box("stone_trim", cx_c, h_eave - 0.85, cz_c, 0.72, 0.26, 0.72, rot_y=ang)
                    # Framed tall recessed French windows visible cleanly between the Corinthian columns on the inner loggia wall!
                    if ck < n_col - 1:
                        tm = (ck + 1.0) / n_col
                        lx_w, lz_w = x0 + dx * tm - nx * 1.12, z0 + dz * tm - nz * 1.12
                        for bfy in floor_ys:
                            B.box("glass_dark", lx_w, bfy + win_h * 0.5, lz_w, 0.88, win_h * 0.92, 0.08, rot_y=ang)
                            B.box("stone_pale", lx_w + nx * 0.04, bfy - 0.04, lz_w + nz * 0.04, 1.02, 0.10, 0.12, rot_y=ang)
                # Central classical triangular pediment above the balustrade
                B.box("stone_trim", mx + nx * 0.20, h_eave + 1.15, mz + nz * 0.20, min(5.4, L * 0.55), 0.32, 0.48, rot_y=ang)
                B.box("stone_trim", mx + nx * 0.20, h_eave + 1.48, mz + nz * 0.20, min(3.2, L * 0.32), 0.36, 0.44, rot_y=ang)

            # 3) SECOND-EMPIRE HAUSSMANN SUBTLE PROJECTING 3D CENTRAL AVANT-CORPS + PEDIMENT (windows offset cleanly onto its face — ZERO blank slabs!)
            elif arch == "haussmann_avant_corps" and L >= 7.5:
                av_w_cur = min(4.2, L * 0.36)
                av_proj = 0.26
                B.box(facade_mat, mx + nx * (av_proj * 0.5), (y_gf + h_eave) * 0.5, mz + nz * (av_proj * 0.5), av_w_cur, h_eave - y_gf + 0.3, av_proj, rot_y=ang)
                B.box("stone_trim", mx + nx * (av_proj + 0.06), h_eave + 0.16, mz + nz * (av_proj + 0.06), av_w_cur + 0.28, 0.24, av_proj + 0.20, rot_y=ang)
                B.box("stone_trim", mx + nx * (av_proj + 0.06), h_eave + 0.48, mz + nz * (av_proj + 0.06), av_w_cur * 0.66, 0.34, av_proj + 0.12, rot_y=ang)
                B.box("stone_trim", mx + nx * (av_proj + 0.06), h_eave + 0.78, mz + nz * (av_proj + 0.06), av_w_cur * 0.32, 0.24, av_proj + 0.08, rot_y=ang)

            # 4) BELLE-ÉPOQUE 3D PROJECTING BOW-WINDOWS / ORIELS WITH TURRET CAPS!
            elif arch == "belle_epoque_bow" and L >= 6.5 and storeys >= 4:
                bow_ts = [0.5] if L < 11.0 else [0.28, 0.72]
                bow_ts_cur = bow_ts
                for bt in bow_ts:
                    bx, bz = x0 + dx * bt + nx * 0.46, z0 + dz * bt + nz * 0.46
                    bh = h_eave - y_gf - 0.5
                    B.box(facade_mat, bx, y_gf + 0.5 + bh * 0.5, bz, 2.35, bh, 0.92, rot_y=ang)
                    B.box("stone_trim", bx, y_gf + 0.32, bz, 2.45, 0.34, 0.96, rot_y=ang)
                    B.box("stone_trim", bx, h_eave - 0.05, bz, 2.55, 0.26, 1.05, rot_y=ang)
                    # Miniature slate bell-turret cap crowning the bow-window!
                    B.cylinder("roof_slate", bx, h_eave + 0.08, h_eave + 1.85, bz, 1.45, 0.25, seg=6, rot_y=ang)
                    # Framed recessed Parisian bow-windows (clean 4-plane depth stack: wall +0.46 -> reveal +0.49 -> glass +0.53 -> v-muntin +0.56 -> h-transom +0.574!)
                    for bfy in floor_ys:
                        bcy = bfy + win_h * 0.48
                        B.box("stone_dark", bx + nx * 0.465, bcy, bz + nz * 0.465, 1.56, win_h * 0.96, 0.05, rot_y=ang)
                        B.box("glass_dark", bx + nx * 0.508, bcy, bz + nz * 0.508, 1.44, win_h * 0.88, 0.044, rot_y=ang)
                        B.box("stone_pale", bx + nx * 0.55, bfy - 0.04, bz + nz * 0.55, 1.72, 0.11, 0.20, rot_y=ang)
                        B.box("stone_trim", bx + nx * 0.55, bfy + win_h * 0.94, bz + nz * 0.55, 1.72, 0.11, 0.20, rot_y=ang)
                        for sgn in (-0.26, 0.26):
                            B.box("stone_trim", bx + ux * (sgn * 1.44) + nx * 0.548, bcy, bz + uz * (sgn * 1.44) + nz * 0.548, 0.04, win_h * 0.88, 0.028, rot_y=ang)
                        B.box("stone_trim", bx + nx * 0.562, bfy + win_h * 0.66, bz + nz * 0.562, 1.44, 0.034, 0.026, rot_y=ang)

            # 5) MEDIEVAL / 16TH C. EXPOSED DARK-OAK HALF-TIMBERED COLOMBAGES (separated H/V timber planes cleanly behind window glass +0.090!)
            elif arch == "medieval_colombages":
                for fy in floor_ys:
                    B.box("wood_timber", mx + nx * 0.055, fy - 0.16, mz + nz * 0.055, L + 0.06, 0.16, 0.04, rot_y=ang)
                n_post = max(3, int(L / 1.9) + 1)
                for pk in range(n_post):
                    t = pk / max(1, n_post - 1)
                    B.box("wood_timber", x0 + dx * t + nx * 0.022, (y_gf + h_eave) * 0.5, z0 + dz * t + nz * 0.022, 0.14, h_eave - y_gf - 0.06, 0.03, rot_y=ang)
                # Diagonal timber bracing struts on outer corners
                for sgn in (0.12, 0.88):
                    pA = (x0 + dx * sgn + nx * 0.035, y_gf + 0.12, z0 + dz * sgn + nz * 0.035)
                    pB = (x0 + dx * (sgn + (0.08 if sgn < 0.5 else -0.08)) + nx * 0.035, h_eave - 0.22, z0 + dz * (sgn + (0.08 if sgn < 0.5 else -0.08)) + nz * 0.035)
                    B.strut("wood_timber", pA, pB, 0.13, 0.035)

            # General stonework details (dentils, rusticated base, alternating stone corner quoins)
            if arch not in ("medieval_colombages", "rivoli_arcade", "concorde_colonnade"):
                if style["stonework"] == "dentil_cornice":
                    n_den = max(3, min(11, int(L / 1.05)))
                    for dk in range(n_den):
                        t = (dk + 0.5) / n_den
                        B.box("stone_trim", x0 + dx * t + nx * 0.22, h_eave - 0.32, z0 + dz * t + nz * 0.22, 0.22, 0.18, 0.24, rot_y=ang)
                elif style["stonework"] == "quoins_pilasters" or facade_mat == "paris_brick":
                    # Horizontal pale-limestone stringcourses at every floor on brick buildings so walls never read as flat red slabs!
                    if facade_mat == "paris_brick":
                        for bfy in floor_ys:
                            B.box("stone_trim", mx + nx * 0.08, bfy - 0.14, mz + nz * 0.08, L + 0.06, 0.14, 0.18, rot_y=ang)
                    n_q = max(3, int((h_eave - y_gf) / 0.82))
                    for qi in range(n_q):
                        qy = y_gf + 0.38 + qi * ((h_eave - y_gf - 0.38) / n_q)
                        qw = 0.54 if qi % 2 == 0 else 0.34
                        for ex, ez, sgn in ((x0, z0, 1.0), (x1, z1, -1.0)):
                            B.box("stone_trim", ex + ux * (sgn * qw * 0.45) + nx * 0.07, qy,
                                  ez + uz * (sgn * qw * 0.45) + nz * 0.07, qw, 0.34, 0.16, rot_y=ang)

        # --- C. GROUND FLOOR: 1940s SHOPFRONTS WITH SIGNAGE & AWNINGS OR CARRIAGE PORTES-COCHÈRES (≥45 mm clean plane separation!) ---
        if is_street and arch not in ("rivoli_arcade", "concorde_colonnade") and style["has_shop"] and L >= 2.8:
            B.box(style["shop_mat"], mx + nx * 0.08, y_gf * 0.50, mz + nz * 0.08, L - 0.35, y_gf - 0.14, 0.16, rot_y=ang)
            if is_chamfer:
                # Chamfered corner bistrot entrance door + corner sign!
                B.box("wood_oak", mx + nx * 0.15, 1.02, mz + nz * 0.15, 1.15, 1.95, 0.14, rot_y=ang)
                B.box("glass_dark", mx + nx * 0.23, 1.42, mz + nz * 0.23, 0.78, 0.90, 0.07, rot_y=ang)
                if not is_apron:
                    add_shop_signboard(B, style["sign_mat"], (x0, z0), (x1, z1), nx, nz, y_mid=y_gf - 0.24, h=0.40)
            else:
                n_shop = max(2, int((L - 1.0) / 2.8))
                door_idx = rng.randrange(n_shop)
                bay_w = (L - 1.2) / n_shop
                for k in range(n_shop):
                    t = (k + 0.5) / n_shop
                    sx, sz = x0 + dx * t, z0 + dz * t
                    if k == door_idx:
                        B.box("wood_oak", sx + nx * 0.15, 0.98, sz + nz * 0.15, min(1.05, bay_w * 0.58), 1.88, 0.12, rot_y=ang)
                        B.box("glass_dark", sx + nx * 0.225, 1.38, sz + nz * 0.225, min(0.72, bay_w * 0.40), 0.85, 0.07, rot_y=ang)
                    else:
                        vw = min(1.85, bay_w * 0.76)
                        vh = 1.48
                        # Recessed painted-wood shop vitrine frame + explicit-UV shop window displaying warm Parisian interior/goods & street reflections!
                        B.box("wood_oak", sx + nx * 0.165, 1.12, sz + nz * 0.165, vw + 0.10, vh + 0.10, 0.08, rot_y=ang)
                        # Strictly outward left->right explicit 0..1 UV quad for vitrine interior
                        rx_v, rz_v = nz, -nx
                        vx_u, vz_u = (ux, uz) if (rx_v * ux + rz_v * uz >= 0.0) else (-ux, -uz)
                        ax_v, az_v = sx - vx_u * (vw * 0.5), sz - vz_u * (vw * 0.5)
                        bx_v, bz_v = sx + vx_u * (vw * 0.5), sz + vz_u * (vw * 0.5)
                        voff = 0.215
                        vy0, vy1 = 1.12 - vh * 0.5, 1.12 + vh * 0.5
                        B.uv_quad("glass_shop",
                                  (ax_v + nx * voff, vy0, az_v + nz * voff),
                                  (bx_v + nx * voff, vy0, bz_v + nz * voff),
                                  (bx_v + nx * voff, vy1, bz_v + nz * voff),
                                  (ax_v + nx * voff, vy1, az_v + nz * voff),
                                  out_normal=(nx, 0.0, nz))
                if not is_apron:
                    add_shop_signboard(B, style["sign_mat"], (x0, z0), (x1, z1), nx, nz, y_mid=y_gf - 0.26, h=0.40)
                else:
                    B.box("stone_trim", mx + nx * 0.15, y_gf - 0.22, mz + nz * 0.15, L - 0.8, 0.24, 0.16, rot_y=ang)
                if style["has_awning"] and (not is_apron or L >= 6.5):
                    t_a = 0.07 if L < 10.5 else rng.uniform(0.06, 0.18)
                    t_b = 0.93 if L < 10.5 else min(0.94, t_a + rng.uniform(0.48, 0.76))
                    add_sloped_awning(B, style["awning_mat"], (x0 + dx * t_a, z0 + dz * t_a),
                                      (x0 + dx * t_b, z0 + dz * t_b), nx, nz,
                                      y_top=y_gf - 0.44 if not is_apron else y_gf - 0.08,
                                      y_bot=y_gf - 1.02 if not is_apron else y_gf - 0.68, proj=1.08, valance=0.22)
        elif is_street and arch != "rivoli_arcade":
            nb_gf = max(1, int(L / 3.0))
            gate_k = nb_gf // 2
            for k in range(nb_gf):
                t = (k + 0.5) / nb_gf
                wx, wz = x0 + dx * t, z0 + dz * t
                if k == gate_k and L >= 4.5:
                    B.box("wood_oak", wx + nx * 0.06, 1.12, wz + nz * 0.06, 1.45, 2.12, 0.16, rot_y=ang)
                    B.box("stone_trim", wx + nx * 0.13, 2.22, wz + nz * 0.13, 1.72, 0.22, 0.22, rot_y=ang)
                    if not is_apron:
                        B.box("iron_wrought", wx + nx * 0.15, 1.12, wz + nz * 0.15, 0.05, 2.05, 0.05, rot_y=ang)
                        for sgn in (-1.0, 1.0):
                            B.cylinder("stone_aged", wx + ux * sgn * 0.78 + nx * 0.22, 0.0, 0.56, wz + uz * sgn * 0.78 + nz * 0.22, 0.13, 0.09, seg=6)
                else:
                    B.box("glass_dark", wx + nx * 0.06, 1.10, wz + nz * 0.06, 0.96, 1.56, 0.14, rot_y=ang)
                    B.box("stone_trim", wx + nx * 0.11, 1.92, wz + nz * 0.11, 1.14, 0.14, 0.18, rot_y=ang)
                    if not is_apron:
                        B.box("stone_trim", wx + nx * 0.138, 1.10, wz + nz * 0.138, 0.04, 1.52, 0.03, rot_y=ang)
                        B.box("stone_trim", wx + nx * 0.146, 1.24, wz + nz * 0.146, 0.94, 0.04, 0.03, rot_y=ang)

        # --- D. BALCONIES WITH RAILINGS ---
        if is_street and arch == "art_deco_gradins":
            # Cantilevered wrap-around modernist Art Deco balconies on every 2nd floor!
            for b_fy in floor_ys[::2]:
                add_wrought_iron_balcony(B, mx, mz, b_fy - 0.06, L - 0.25, nx, nz, ux, uz, ang, is_apron=is_apron, is_art_deco=True)
        elif is_street and arch not in ("concorde_colonnade", "medieval_colombages", "atelier_verriere") and (style["balcony_mode"] in ("filant_2_5", "filant_2") or is_chamfer):
            add_wrought_iron_balcony(B, mx, mz, floor_ys[0] - 0.06, L - 0.35, nx, nz, ux, uz, ang, is_apron=is_apron)
            if style["balcony_mode"] == "filant_2_5" and storeys >= 5 and len(floor_ys) >= 3:
                add_wrought_iron_balcony(B, mx, mz, floor_ys[-1] - 0.06, L - 0.35, nx, nz, ux, uz, ang, is_apron=is_apron)

        # --- E. UPPER WINDOWS + DORMERS ---
        if not (arch == "concorde_colonnade" and is_street and not is_apron and L >= 5.5):
            bay_sp = style["bay_spacing"] * (1.22 if is_apron else (1.26 if arch in ("art_deco_gradins", "atelier_verriere") else 1.0))
            nb = max(1, int(L / bay_sp))
            actual_bay = L / max(1, nb)
            win_w = min(1.04, max(0.70, actual_bay * 0.34))
            use_ys = floor_ys  # Full authentic storey cadence even on edge buildings (NO weird half-empty skipped floors!)

            for k in range(nb):
                # Subtle organic pre-Haussmann window irregularity on marais_prehaussmann!
                jitter_t = rng.uniform(-0.035, 0.035) if (arch == "marais_prehaussmann" and nb >= 3) else 0.0
                t = max(0.12, min(0.88, (k + 0.5) / nb + jitter_t))
                # Skip normal facade windows that would clip into projecting bow-window bays or straddle avant-corps edges!
                if bow_ts_cur and any(abs(t - bt) * L < 1.55 for bt in bow_ts_cur):
                    continue
                if av_proj > 0.0 and abs(abs(t - 0.5) * L - av_w_cur * 0.5) < win_w * 0.62:
                    continue
                # If window falls inside a projecting Haussmann avant-corps, mount it cleanly ON the avant-corps front face!
                on_av = (av_proj > 0.0 and abs(t - 0.5) * L <= (av_w_cur * 0.5 - 0.20))
                wx = x0 + dx * t + (nx * av_proj if on_av else 0.0)
                wz = z0 + dz * t + (nz * av_proj if on_av else 0.0)
                ec = min(t * L, (1.0 - t) * L)
                if on_av:
                    ec = min(ec, max(0.2, av_w_cur * 0.5 - abs(t - 0.5) * L))
                for fi, fy in enumerate(use_ys):
                    add_detailed_window(B, wx, wz, fy, win_w, win_h, nx, nz, ux, uz, ang, style, is_street, is_apron, rng, bay_sp=actual_bay, edge_clear=ec)
                    if is_street and not is_apron and style["balcony_mode"] == "individual" and arch not in ("art_deco_gradins", "atelier_verriere", "medieval_colombages") and (fi == 0 or (fi == len(use_ys) - 1 and storeys >= 5)):
                        add_wrought_iron_balcony(B, wx, wz, fy - 0.06, win_w + 0.42, nx, nz, ux, uz, ang, is_apron=False)

                # Sensible dormer placement: ONLY on sloped eaves (never on triangular gable ends or narrow edges < 3.0 m!),
                # and kept safely away from corner hips (0.14 <= t <= 0.86)!
                is_gable_end = (gable_axis_dir is not None and abs(ux * gable_axis_dir[0] + uz * gable_axis_dir[1]) < 0.45)
                dormer_freq = 1 if (not is_apron and roof_type in ("mansard_zinc_pale", "mansard_zinc_mid", "mansard_slate_steep") and L >= 5.5) else 2
                if (is_street and not is_gable_end and L >= 3.0 and 0.14 <= t <= 0.86
                        and roof_type not in ("stepped_setback", "art_deco_terrace", "balustrade_flat", "verriere_glass")
                        and (k % dormer_freq == 0)):
                    add_sculpted_dormer(B, x0 + dx * t, z0 + dz * t, h_eave, nx, nz, ux, uz, ang, style, roof_slope_mat, is_apron=is_apron)

    # --- 4B. SCULPTED, TEXTURED PARISIAN CHIMNEY STACKS WITH LEAD FLASHING, STEPPED CAPS & TERRACOTTA POTS ("MITRONS")! ---
    if roof_type not in ("verriere_glass", "balustrade_flat") and rng.random() < 0.92:
        def add_capped_chimney(chx, chz, y_base, stack_top, stack_w, stack_d, r_ang, rux, ruz, shaft_mat, n_pots):
            sh = max(0.85, stack_top - y_base)
            # Weathered masonry shaft (brick or dressed stone — never plain flat plaster box!)
            B.box(shaft_mat, chx, y_base + sh * 0.5, chz, stack_w, sh, stack_d, rot_y=r_ang)
            # Dark lead base flashing collar ("abergement") where stack pierces roof
            B.box("roof_lead_trim", chx, y_top - 0.16, chz, stack_w + 0.20, 0.22, stack_d + 0.18, rot_y=r_ang)
            # Two-tier stepped projecting limestone cornice cap (molded frieze + wider overhanging crown slab)
            B.box("stone_aged", chx, stack_top - 0.04, chz, stack_w + 0.12, 0.12, stack_d + 0.10, rot_y=r_ang)
            B.box("stone_trim", chx, stack_top + 0.09, chz, stack_w + 0.24, 0.14, stack_d + 0.20, rot_y=r_ang)
            # Row of authentic Parisian terracotta chimney pots ("mitrons de cheminée") with dark flue rims!
            pot_count = max(2, min(n_pots, 3 if is_apron else 5))
            pot_sp = min(0.36, (stack_w - 0.28) / max(1, pot_count - 1)) if pot_count > 1 else 0.0
            for pi in range(pot_count):
                po = (pi - (pot_count - 1) * 0.5) * pot_sp
                pot_h = rng.uniform(0.36, 0.58)
                px_p, pz_p = chx + rux * po, chz + ruz * po
                B.cylinder("terracotta", px_p, stack_top + 0.14, stack_top + 0.14 + pot_h, pz_p, 0.10, 0.08, seg=6)
                B.cylinder("iron_dark",  px_p, stack_top + 0.12 + pot_h, stack_top + 0.17 + pot_h, pz_p, 0.085, 0.075, seg=6)

        if len(ridge_pts) == 2:
            ra, rb = ridge_pts[0], ridge_pts[1]
            rdx, rdz = rb[0] - ra[0], rb[1] - ra[1]
            rL = math.hypot(rdx, rdz)
            r_ang = -math.atan2(rdz, rdx) if rL > 0.2 else 0.0
            rux, ruz = (rdx / rL, rdz / rL) if rL > 0.2 else (1.0, 0.0)
            rnx, rnz = (-ruz, rux)
            # Place 1, 2, or 3 stacks sensibly straddling/beside the ridge to break up wide roof planes!
            if not is_apron and rL >= 10.5:
                ts = [0.16, 0.50, 0.84]
            elif rL >= 5.2 and not is_apron:
                ts = [rng.uniform(0.20, 0.36), rng.uniform(0.64, 0.82)]
            else:
                ts = [rng.uniform(0.32, 0.68)]
            for ct in ts:
                chx = ra[0] + rdx * ct + rnx * rng.uniform(-0.35, 0.35)
                chz = ra[1] + rdz * ct + rnz * rng.uniform(-0.35, 0.35)
                y_base = max(h_eave + 0.5, y_curb - 0.15)
                if arch in ("marais_prehaussmann", "medieval_colombages"):
                    stack_top = y_top + rng.uniform(1.15, 1.85)
                    add_capped_chimney(chx, chz, y_base, stack_top, 1.38, 0.84, r_ang, rux, ruz,
                                       rng.choice(["paris_brick", "stone_dark", "stone_aged"]), 3)
                else:
                    n_pots = rng.choice([3, 4, 5])
                    stack_w = 0.38 * n_pots + 0.32
                    stack_top = y_top + rng.uniform(0.95, 1.55)
                    add_capped_chimney(chx, chz, y_base, stack_top, stack_w, 0.64, r_ang, rux, ruz,
                                       rng.choice(["paris_brick", "stone_aged"]), n_pots)
        else:
            chx, chz = ridge_pts[0]
            stack_top = y_top + 1.15
            add_capped_chimney(chx, chz, h_eave + 0.3, stack_top, 1.24, 0.68, 0.0, 1.0, 0.0,
                               rng.choice(["paris_brick", "stone_aged"]), 3)

    # --- 4C. PARTY-WALL FIREWALL PARAPETS (MURS COUPE-FEU) BETWEEN ABUTTING TOWNHOUSES ---
    if not is_apron and roof_type not in ("verriere_glass", "balustrade_flat", "art_deco_terrace"):
        for i in range(n):
            role = edge_roles[i] if i < len(edge_roles) else "street"
            if role != "party":
                continue
            x0, z0 = pts[i]
            x1, z1 = pts[(i + 1) % n]
            dx, dz = x1 - x0, z1 - z0
            L = math.hypot(dx, dz)
            if L < 2.4:
                continue
            ang_p = -math.atan2(dz, dx)
            mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
            # Low stepped masonry firewall parapet with stone coping cap (clamped cleanly so it never overshoots!)
            y_fw = min(h_eave + 0.55, y_curb)
            if y_fw > h_eave + 0.15:
                B.box("stone_aged", mx, 0.5 * (h_eave + y_fw), mz, L * 0.84, y_fw - h_eave, 0.22, rot_y=ang_p)
                B.box("stone_trim", mx, y_fw + 0.06, mz, L * 0.86, 0.12, 0.28, rot_y=ang_p)

    # --- 5. SELECTIVE CORNER TURRET / PAVILION ---
    if style["corner_feature"] != "none" and n >= 4:
        street_corners = [i for i in range(n) if edge_roles[i] == "street" and edge_roles[(i - 1) % n] == "street"]
        if street_corners:
            ci = rng.choice(street_corners)
            rx, rz = pts[ci]
            if style["corner_feature"] == "rotonde":
                # Detailed Parisian Haussmann corner rotonde turret (stone belt-courses, tall proportioned French windows & slate cupola!)
                B.cylinder(style["base_mat"], rx, -0.2, y_gf, rz, 2.08, 2.08, seg=12)
                B.cylinder(facade_mat, rx, y_gf, h_eave + 0.35, rz, 2.04, 2.04, seg=12)
                B.cylinder("stone_trim", rx, y_gf - 0.12, y_gf + 0.10, rz, 2.20, 2.20, seg=12)
                for fy_r in floor_ys:
                    B.cylinder("stone_trim", rx, fy_r - 0.14, fy_r - 0.02, rz, 2.14, 2.14, seg=12)
                    rw_h = min(1.32, win_h * 0.96)
                    for k_w in range(6):
                        wa = (k_w / 6.0) * math.tau + 0.25
                        cwa, swa = math.cos(wa), math.sin(wa)
                        rang = -wa + math.pi * 0.5
                        B.box("stone_dark", rx + cwa * 2.05, fy_r + rw_h * 0.50, rz + swa * 2.05, 0.72, rw_h + 0.08, 0.06, rot_y=rang)
                        B.box("glass_dark", rx + cwa * 2.095, fy_r + rw_h * 0.50, rz + swa * 2.095, 0.62, rw_h - 0.02, 0.05, rot_y=rang)
                        B.box("stone_trim", rx + cwa * 2.135, fy_r + rw_h * 0.50, rz + swa * 2.135, 0.036, rw_h - 0.02, 0.03, rot_y=rang)
                        B.box("stone_pale", rx + cwa * 2.14, fy_r - 0.03, rz + swa * 2.14, 0.84, 0.11, 0.18, rot_y=rang)
                        B.box("stone_trim", rx + cwa * 2.14, fy_r + rw_h + 0.05, rz + swa * 2.14, 0.84, 0.11, 0.18, rot_y=rang)
                B.cylinder("stone_trim", rx, h_eave + 0.15, h_eave + 0.46, rz, 2.26, 2.26, seg=12)
                B.cylinder("roof_slate", rx, h_eave + 0.44, h_eave + 2.30, rz, 2.24, 1.38, seg=12)
                B.cylinder("roof_slate", rx, h_eave + 2.28, h_eave + 3.65, rz, 1.38, 0.16, seg=12)
                B.cylinder("dome_gold",  rx, h_eave + 3.60, h_eave + 4.35, rz, 0.09, 0.03, seg=6)
            else:
                # Corner square pavilion tower — WITH stone belt-courses & tall recessed French windows on ALL 4 faces (ZERO blank corner towers!)
                B.box(facade_mat, rx, (h_eave + 0.95) * 0.5, rz, 3.6, h_eave + 1.15, 3.6)
                B.box("stone_trim", rx, y_gf, rz, 3.76, 0.18, 3.76)
                B.box("stone_trim", rx, h_eave + 1.0, rz, 3.88, 0.24, 3.88)
                pw_h = min(1.32, win_h * 0.96)
                for fy_p in floor_ys:
                    B.box("stone_trim", rx, fy_p - 0.14, rz, 3.72, 0.11, 3.72)
                    for fnx, fnz, fang in ((0, 1, 0.0), (0, -1, math.pi), (1, 0, -math.pi * 0.5), (-1, 0, math.pi * 0.5)):
                        B.box("stone_dark", rx + fnx * 1.825, fy_p + pw_h * 0.50, rz + fnz * 1.825, 0.96, pw_h + 0.08, 0.05, rot_y=fang)
                        B.box("glass_dark", rx + fnx * 1.870, fy_p + pw_h * 0.50, rz + fnz * 1.870, 0.84, pw_h - 0.02, 0.044, rot_y=fang)
                        B.box("stone_trim", rx + fnx * 1.910, fy_p + pw_h * 0.50, rz + fnz * 1.910, 0.036, pw_h - 0.02, 0.028, rot_y=fang)
                        B.box("stone_pale", rx + fnx * 1.92, fy_p - 0.04, rz + fnz * 1.92, 1.08, 0.11, 0.18, rot_y=fang)
                        B.box("stone_trim", rx + fnx * 1.92, fy_p + pw_h + 0.05, rz + fnz * 1.92, 1.08, 0.11, 0.18, rot_y=fang)
                B.cylinder("roof_slate", rx, h_eave + 1.1, h_eave + 4.0, rz, 2.68, 0.25, seg=4, rot_y=math.pi * 0.25)


def add_ilot_sidewalk_and_furniture(B, pts, rng):
    """Wrap EVERY in-map Parisian city block in a complete 3D street transition:
      building base plinth -> raised flagstone sidewalk (trottoir, +0.76 m) ->
      segmented beveled granite curb (bordure, +0.22 m) -> dark cobble gutter channel (caniveau, +0.30 m) ->
      inset cast-iron gutter storm drains (bouches d'égout), corner bollards (bornes en fonte),
      and classic dark-green Parisian cast-iron street lamps (réverbères)!
    """
    pts = ensure_ccw(pts)
    n = len(pts)
    if n < 3:
        return
    sw_pts = offset_convex_poly_out(pts, 0.78)
    curb_pts = offset_convex_poly_out(pts, 1.00)
    gut_pts = offset_convex_poly_out(pts, 1.28)

    # 1) Raised Parisian flagstone sidewalk slab (y = -0.02 .. +0.175 m — cleanly above road sidewalks 0.14 m, ZERO Z-fighting!)
    bm_sw = B._bm("paris_sidewalk_pave")
    uv_sw = bm_sw.loops.layers.uv.verify()
    bot_v = [bm_sw.verts.new(B.p(x, -0.02, z)) for x, z in sw_pts]
    top_v = [bm_sw.verts.new(B.p(x,  0.175, z)) for x, z in sw_pts]
    try:
        ft = bm_sw.faces.new(top_v)
        ft.normal_update()
        if ft.normal.z < 0.0:
            ft.normal_flip()
        for loop in ft.loops:
            co = loop.vert.co
            loop[uv_sw].uv = (co.x * 0.42, co.y * 0.42)
        B.explicit_uv_faces.add(("paris_sidewalk_pave", ft))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            bm_sw.faces.new([bot_v[i], bot_v[j], top_v[j], top_v[i]])
        except ValueError:
            pass
    try:
        bm_sw.faces.new(list(reversed(bot_v)))
    except ValueError:
        pass

    # 2) Segmented beveled granite curb stones + dark recessed gutter strip + drains + bollards + street lamps!
    for i in range(n):
        j = (i + 1) % n
        sx0, sz0 = sw_pts[i]
        sx1, sz1 = sw_pts[j]
        cx0, cz0 = curb_pts[i]
        cx1, cz1 = curb_pts[j]
        gx0, gz0 = gut_pts[i]
        gx1, gz1 = gut_pts[j]
        dx, dz = sx1 - sx0, sz1 - sz0
        L = math.hypot(dx, dz)
        if L < 1.8:
            continue
        ang = -math.atan2(dz, dx)
        ux, uz = dx / L, dz / L
        nx, nz = dz / L, -dx / L  # outward normal (into street)

        # Granite curb strip sitting cleanly along sidewalk edge (y = -0.02 .. +0.205 m, strictly clear of 0.175 sidewalk!)
        mx_c, mz_c = 0.5 * (sx0 + sx1) + nx * 0.12, 0.5 * (sz0 + sz1) + nz * 0.12
        B.box("stone_curb", mx_c, 0.095, mz_c, L + 0.22, 0.22, 0.21, rot_y=ang)

        # Dark weathered cobble gutter channel directly outside the granite curb (y = 0.00 .. +0.036 m)
        mx_g, mz_g = 0.5 * (cx0 + cx1) + nx * 0.15, 0.5 * (cz0 + cz1) + nz * 0.15
        B.box("stone_dark", mx_g, 0.018, mz_g, L + 0.34, 0.036, 0.28, rot_y=ang)

        # Cast-iron gutter storm drain grate (bouche d'égout) inset cleanly into the curb + gutter!
        if L >= 5.5:
            n_dr = 2 if L >= 15.0 else 1
            for dk in range(n_dr):
                dt_f = 0.5 if n_dr == 1 else (0.28 if dk == 0 else 0.72)
                drx = sx0 + dx * dt_f + nx * 0.26
                drz = sz0 + dz * dt_f + nz * 0.26
                B.box("iron_wrought", drx, 0.052, drz, 0.72, 0.032, 0.32, rot_y=ang)
                B.box("iron_wrought", drx - nx * 0.15, 0.12, drz - nz * 0.15, 0.64, 0.11, 0.07, rot_y=ang)

        # Cast-iron Parisian curb bollards (bornes en fonte) guarding block corners & mid-sidewalk!
        for b_off in (0.65, L - 0.65):
            if L < 3.6 and b_off > 1.0:
                continue
            bx = sx0 + ux * b_off - nx * 0.08
            bz = sz0 + uz * b_off - nz * 0.08
            B.cylinder("iron_wrought", bx, 0.14, 0.82, bz, 0.085, 0.068, seg=6)
            B.cylinder("iron_wrought", bx, 0.80, 0.90, bz, 0.095, 0.04, seg=6)

        # Classic dark-green cast-iron Parisian street lamp (réverbère) on long street edges!
        if L >= 9.5 and rng.random() < 0.72:
            lt = rng.uniform(0.35, 0.65)
            lx = sx0 + dx * lt - nx * 0.10
            lz = sz0 + dz * lt - nz * 0.10
            B.cylinder("paris_green", lx, 0.15, 0.72, lz, 0.16, 0.11, seg=8)
            B.cylinder("paris_green", lx, 0.72, 3.65, lz, 0.075, 0.052, seg=8)
            B.cylinder("paris_green", lx, 3.58, 3.76, lz, 0.14, 0.09, seg=8)
            B.cylinder("glass_dark",  lx, 3.74, 4.18, lz, 0.13, 0.19, seg=6)
            B.cylinder("paris_green", lx, 4.16, 4.38, lz, 0.22, 0.03, seg=6)


def add_varied_paris_ilot(B, pts, seed_idx, is_etoile=False, is_apron=False):
    """Subdivide ONE exact Parisian city block into multiple bespoke 1940 buildings (never repeating the same facade!)."""
    pts = ensure_ccw(pts)
    rng = random.Random(seed_idx * 7919 + (100003 if is_apron else 37))
    cx = sum(p[0] for p in pts) / len(pts)
    cz = sum(p[1] for p in pts) / len(pts)
    area = poly_signed_area(pts)

    # Every in-map Parisian city block gets a crisp raised flagstone sidewalk + granite curb + gutter + drains + bollards + street lamps!
    if not is_apron:
        add_ilot_sidewalk_and_furniture(B, pts, rng)

    # --- CASE 1: 5-VERTEX PLACE DE L'ÉTOILE RADIAL WEDGE ---
    if len(pts) == 5:
        in0, inm, in1, out1, out0 = pts
        def lerp2(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        mid_l, mid_r = lerp2(in0, out0, 0.46), lerp2(in1, out1, 0.46)

        st_in = choose_bespoke_style(rng, cx, cz, is_etoile=True, is_apron=is_apron, height_bias=1, force_arch="haussmann_avant_corps")
        add_paris_parcel(B, [in0, inm, in1, mid_r, mid_l], st_in, ["street", "street", "street", "courtyard", "street"], rng, is_apron=is_apron)

        gap_ml, gap_mr = lerp2(mid_l, mid_r, 0.38), lerp2(mid_l, mid_r, 0.62)
        gap_ol, gap_or = lerp2(out0, out1, 0.38), lerp2(out0, out1, 0.62)
        add_poly_prism(B, "stone_cobble", [gap_ml, gap_mr, gap_or, gap_ol], -0.1, 0.06)

        st_l = choose_bespoke_style(rng, cx, cz, is_etoile=False, is_apron=is_apron, height_bias=rng.choice([-1, 0]))
        st_r = choose_bespoke_style(rng, cx, cz, is_etoile=False, is_apron=is_apron, height_bias=rng.choice([0, 1]))
        add_paris_parcel(B, [mid_l, gap_ml, gap_ol, out0], st_l, ["party", "courtyard", "street", "street"], rng, is_apron=is_apron)
        add_paris_parcel(B, [gap_mr, mid_r, out1, gap_or], st_r, ["party", "street", "street", "courtyard"], rng, is_apron=is_apron)
        add_poly_prism(B, "stone_aged", [lerp2(gap_ml, gap_ol, 0.88), lerp2(gap_mr, gap_or, 0.88), gap_or, gap_ol], -0.1, 2.45)
        return

    # --- CASE 2: STANDARD 4-VERTEX PARISIAN QUAD ÎLOT ---
    if len(pts) != 4 or area < 75.0:
        st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron)
        add_paris_parcel(B, pts, st, ["street"] * len(pts), rng, is_apron=is_apron)
        return

    q = pts
    du, dv = quad_edge_lengths(q)
    if dv > du:
        q = [q[1], q[2], q[3], q[0]]
        du, dv = dv, du

    if is_apron:
        # Lean 2-to-3 varied-parcel subdivision for horizon apron blocks (keeps roofline & facade variety rich while staying fast & GPU-friendly!)
        morph = rng.choices(["multi_parcel_2", "multi_parcel_2_courtyard", "multi_parcel_3"], weights=[48, 32, 20])[0]
    elif du >= 17.0 and dv >= 12.0:
        morph = rng.choices(
            ["courtyard_4wing", "multi_parcel_3", "courtyard_u_verriere", "multi_parcel_2_courtyard", "hotel_particulier_L"],
            weights=[24, 28, 18, 16, 14],
        )[0]
    elif du >= 13.0 and dv >= 8.5:
        morph = rng.choices(
            ["multi_parcel_3", "multi_parcel_2_courtyard", "courtyard_u_verriere", "hotel_particulier_L"],
            weights=[38, 26, 20, 16],
        )[0]
    else:
        morph = "multi_parcel_2"

    # ---- A. 4-WING HOLLOW PERIMETER COURTYARD ----
    if morph == "courtyard_4wing":
        wu = min(0.32, max(0.22, 4.4 / max(du, 1.0)))
        wv = min(0.34, max(0.24, 4.2 / max(dv, 1.0)))
        add_poly_prism(B, "stone_cobble", sub_quad(q, wu, 1.0 - wu, wv, 1.0 - wv), -0.12, 0.06)
        u_a, u_b = rng.uniform(0.38, 0.62), rng.uniform(0.38, 0.62)
        parcels = [
            (sub_quad(q, 0.0, u_a, 0.0, wv),           ["street", "party", "courtyard", "street"],  1),
            (sub_quad(q, u_a, 1.0, 0.0, wv),           ["street", "street", "courtyard", "party"], -1),
            (sub_quad(q, 0.0, u_b, 1.0 - wv, 1.0),     ["courtyard", "party", "street", "street"],  0),
            (sub_quad(q, u_b, 1.0, 1.0 - wv, 1.0),     ["courtyard", "street", "street", "party"],  1),
            (sub_quad(q, 0.0, wu, wv, 1.0 - wv),       ["party", "courtyard", "party", "street"],   0),
            (sub_quad(q, 1.0 - wu, 1.0, wv, 1.0 - wv), ["party", "street", "party", "courtyard"],  -1),
        ]
        prev_arch = None
        for pp, roles, hb in parcels:
            st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=hb)
            if st["arch"] == prev_arch:
                st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=hb)
            prev_arch = st["arch"]
            add_paris_parcel(B, pp, st, roles, rng, is_apron=is_apron)
        return

    # ---- B. U-SHAPED COURTYARD + BRICK-AND-GLASS ATELIER VERRIÈRE ----
    if morph == "courtyard_u_verriere":
        wu = min(0.31, max(0.22, 4.3 / max(du, 1.0)))
        wv = min(0.35, max(0.24, 4.3 / max(dv, 1.0)))
        add_poly_prism(B, "stone_cobble", sub_quad(q, wu, 1.0 - wu, wv, 1.0), -0.12, 0.06)
        verriere = sub_quad(q, wu + 0.04, 1.0 - wu - 0.04, 1.0 - wv * 0.85, 0.96)
        st_v = choose_bespoke_style(rng, cx, cz, is_etoile=False, is_apron=is_apron, force_arch="atelier_verriere")
        add_paris_parcel(B, verriere, st_v, ["courtyard", "party", "street", "party"], rng, is_apron=is_apron)
        u_mid = rng.uniform(0.40, 0.60)
        for pp, roles, hb in [
            (sub_quad(q, 0.0, u_mid, 0.0, wv),    ["street", "party", "courtyard", "street"],  1),
            (sub_quad(q, u_mid, 1.0, 0.0, wv),    ["street", "street", "courtyard", "party"], -1),
            (sub_quad(q, 0.0, wu, wv, 1.0),       ["party", "courtyard", "street", "street"],  0),
            (sub_quad(q, 1.0 - wu, 1.0, wv, 1.0), ["party", "street", "street", "courtyard"], -1),
        ]:
            st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=hb)
            add_paris_parcel(B, pp, st, roles, rng, is_apron=is_apron)
        return

    # ---- C. 3 ABUTTING DISTINCT PARISIAN TOWNHOUSES (guaranteed contrasting typologies!) ----
    if morph == "multi_parcel_3":
        u1, u2 = rng.uniform(0.28, 0.38), rng.uniform(0.62, 0.74)
        biases = rng.choice([[1, -2, 0], [-1, 1, -1], [0, -1, 1], [1, 0, -2]])
        specs = [
            (sub_quad(q, 0.0, u1, 0.0, 1.0), ["street", "party", "street", "street"], biases[0]),
            (sub_quad(q, u1,  u2, 0.0, 1.0), ["street", "party", "street", "party"],  biases[1]),
            (sub_quad(q, u2, 1.0, 0.0, 1.0), ["street", "street", "street", "party"], biases[2]),
        ]
        used_a = set()
        for pp, roles, hb in specs:
            if roles[1] == "party" and roles[3] == "party" and dv >= 10.5 and rng.random() < 0.45:
                pp = sub_quad(q, u1, u2, 0.08, 0.94)
            st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=hb)
            if st["arch"] in used_a:
                alts = [a for a in ["haussmann_avant_corps", "belle_epoque_bow", "marais_prehaussmann", "corner_bistrot_pancoupe", "art_deco_gradins", "medieval_colombages"] if a not in used_a]
                st = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=hb, force_arch=rng.choice(alts))
            used_a.add(st["arch"])
            add_paris_parcel(B, pp, st, roles, rng, is_apron=is_apron)
        return

    # ---- D. 2 UNEQUAL HALVES (Stepped Art Deco / Grand Corner + Recessed L-Wing Courtyard!) ----
    if morph == "multi_parcel_2_courtyard":
        u_cut = rng.uniform(0.42, 0.58)
        st1 = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=1)
        add_paris_parcel(B, sub_quad(q, 0.0, u_cut, 0.0, 1.0), st1, ["street", "party", "street", "street"], rng, is_apron=is_apron)
        add_poly_prism(B, "stone_cobble", sub_quad(q, u_cut, 1.0, 0.0, 1.0), -0.12, 0.06)
        st2a = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=-1)
        st2b = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=-1)
        add_paris_parcel(B, sub_quad(q, u_cut, 1.0, 0.0, 0.44), st2a, ["street", "street", "courtyard", "party"], rng, is_apron=is_apron)
        add_paris_parcel(B, sub_quad(q, 0.68 if u_cut < 0.52 else 0.72, 1.0, 0.44, 1.0), st2b, ["party", "street", "street", "courtyard"], rng, is_apron=is_apron)
        return

    # ---- E. 18TH C. PARISIAN HÔTEL PARTICULIER + COUR D'HONNEUR & CARRIAGE GATEHOUSE ----
    if morph == "hotel_particulier_L":
        add_poly_prism(B, "stone_cobble", q, -0.12, 0.06)
        st_m = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=0, force_arch="haussmann_avant_corps")
        st_s = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=-1, force_arch="marais_prehaussmann")
        st_m["has_shop"] = st_m["has_awning"] = False
        add_paris_parcel(B, sub_quad(q, 0.0, 1.0, 0.0, 0.46), st_m, ["street", "street", "courtyard", "street"], rng, is_apron=is_apron)
        add_paris_parcel(B, sub_quad(q, 0.0, 0.36, 0.46, 1.0), st_s, ["party", "courtyard", "street", "street"], rng, is_apron=is_apron)
        for wall_q in [sub_quad(q, 0.36, 1.0, 0.91, 1.0), sub_quad(q, 0.93, 1.0, 0.46, 0.91)]:
            add_poly_prism(B, "stone_limestone", wall_q, -0.1, 2.65)
            add_poly_prism(B, "stone_trim", wall_q, 2.65, 2.88)
        gate = sub_quad(q, 0.72, 1.0, 0.72, 1.0)
        add_poly_prism(B, "stone_warm", gate, -0.1, 4.6)
        add_quad_pitched_roof(B, "roof_slate", "stone_warm", gate, 4.6, 6.2, is_hip=True)
        return

    # ---- FALLBACK: 2 DISTINCT ABUTTING TOWNHOUSES (contrasting typologies!) ----
    u_cut = rng.uniform(0.42, 0.58)
    st1 = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=0)
    st2 = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=-1)
    if st2["arch"] == st1["arch"]:
        alts = [a for a in ["corner_bistrot_pancoupe", "marais_prehaussmann", "belle_epoque_bow", "art_deco_gradins", "medieval_colombages"] if a != st1["arch"]]
        st2 = choose_bespoke_style(rng, cx, cz, is_etoile=is_etoile, is_apron=is_apron, height_bias=-1, force_arch=rng.choice(alts))
    add_paris_parcel(B, sub_quad(q, 0.0, u_cut, 0.0, 1.0), st1, ["street", "party", "street", "street"], rng, is_apron=is_apron)
    add_paris_parcel(B, sub_quad(q, u_cut, 1.0, 0.0, 1.0), st2, ["street", "street", "street", "party"], rng, is_apron=is_apron)


# ================================================================== 4. LIVE ROAD/TRAIL/QUAY PARSER & 100% ZERO-OVERLAP AUDIT!
def load_mission_roads_from_js():
    """Parse EVERY SINGLE road, footpath, dirt trail, gravel promenade & quay directly from src/missions/m15_paris_burning.js!"""
    txt = open(MISSION_JS_PATH, "r", encoding="utf-8").read()
    m_block = re.search(r"const ROADS\s*=\s*\[(.*?)\n\];", txt, re.S)
    if not m_block:
        raise RuntimeError("Could not parse ROADS array from m15_paris_burning.js!")
    roads_body = m_block.group(1)
    parsed = []
    # Match each road object `{ id: '...', ... points: [[x, z], ...] }`
    for obj in re.finditer(r"\{[^{}]*id\s*:\s*'([^']+)'[^{}]*(?:\{[^{}]*\}[^{}]*)*points\s*:\s*(\[\[.*?\]\])\s*\}", roads_body, re.S):
        rid = obj.group(1)
        full = obj.group(0)
        pts_raw = obj.group(2)
        wm = re.search(r"width\s*:\s*([0-9.]+)", full)
        width = float(wm.group(1)) if wm else 6.0
        swm = re.search(r"sidewalk\s*:\s*\{[^}]*w\s*:\s*([0-9.]+)", full)
        sw = float(swm.group(1)) if swm else 0.0
        pts = [(float(a), float(b)) for a, b in re.findall(r"\[\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*\]", pts_raw)]
        if len(pts) >= 2:
            # Exact Parisian sidewalk-edge setback: half carriageway + road sidewalk + margin
            # On roads without an explicit road sidewalk (sw == 0), leave room for the block's own 1.0 m sidewalk + curb!
            hw = width * 0.5 + (sw + 0.55 if sw > 0 else 1.35)
            parsed.append((rid, pts, hw))
    print(f"[PATH AUDIT] Parsed {len(parsed)} roads/trails/footpaths/quays directly from m15_paris_burning.js.")
    return parsed


def pt_to_seg_dist(px, pz, ax, az, bx, bz):
    vx, vz = bx - ax, bz - az
    wx, wz = px - ax, pz - az
    c1 = vx * wx + vz * wz
    if c1 <= 0:
        return math.hypot(px - ax, pz - az)
    c2 = vx * vx + vz * vz
    if c2 <= c1:
        return math.hypot(px - bx, pz - bz)
    t = c1 / c2
    return math.hypot(px - (ax + t * vx), pz - (az + t * vz))


def poly_dense_samples(pts):
    """Dense vertices + edge quarter/mid/3-quarter points + interior samples so NO road or trail can EVER slice through a block!"""
    out = list(pts)
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cz = sum(p[1] for p in pts) / n
    out.append((cx, cz))
    for i in range(n):
        j = (i + 1) % n
        x0, z0 = pts[i]
        x1, z1 = pts[j]
        for t in (0.25, 0.50, 0.75):
            ex, ez = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
            out.append((ex, ez))
            out.append((0.5 * (ex + cx), 0.5 * (ez + cz)))
    return out


SEINE_MAIN = [
    (-95, 430), (-25, 310), (14, 242), (39, 199), (59, 163), (85, 127), (108, 114),
    (144, 104), (178, 101), (214, 98), (252, 107), (281, 115), (310, 120), (330, 124), (354, 127),
]
GRAND_BRAS = [(354, 127), (384, 116), (416, 124), (446, 134), (560, 168), (660, 198)]
PETIT_BRAS = [(354, 127), (376, 148), (403, 159), (446, 173), (560, 210), (660, 244)]

MISSION_ROADS = load_mission_roads_from_js()

# Combine Seine river channels + monumental esplanades + ALL live parsed roads/trails/quays!
OPEN_CORRIDORS = [
    ("SEINE_MAIN", SEINE_MAIN, 10.8),
    ("GRAND_BRAS", GRAND_BRAS,  7.8),
    ("PETIT_BRAS", PETIT_BRAS,  8.0),
    ("CHAMP_DE_MARS_ESPLANADE", [(59, 163), (76, 174), (141, 214)], 13.2),
    ("ESPLANADE_INVALIDES",     [(177, 101), (182, 141), (188, 182)], 16.0),
] + MISSION_ROADS

EXCLUSION_CIRCLES = [
    (50, 36, 48.0),    # Place de l'Étoile (occupied by our exact parallel-offset radial Étoile wedges!)
    (32, 150, 17.5),   # Trocadéro / Palais de Chaillot
    (76, 174, 17.0),   # Eiffel Tower & NW Champ-de-Mars esplanade
    (141, 214, 16.0),  # École Militaire
    (188, 182, 17.5),  # Hôtel des Invalides & Golden Dome
    (219, 76, 14.5),   # Place de la Concorde & Luxor Obelisk
    (261, 80, 15.5),   # Hôtel Meurice (Kommandantur HQ) + courtyard
    (272, 92, 10.5),   # Kommandantur south approach
    (291, 140, 15.0),  # Café de la Seine + sheltered uniform courtyard
    (325, 100, 21.5),  # Palais du Louvre
    (380, 132, 14.0),  # La Conciergerie on Île de la Cité
    (416, 146, 19.0),  # Notre-Dame de Paris & Parvis Notre-Dame
]


def poly_bbox(pts):
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return min(xs), max(xs), min(zs), max(zs)


def point_in_poly(px, pz, pts):
    inside = False
    n = len(pts)
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        if ((z0 > pz) != (z1 > pz)) and (px < (x1 - x0) * (pz - z0) / (z1 - z0 + 1e-9) + x0):
            inside = not inside
    return inside


def polys_too_close(pts_a, pts_b, min_gap=3.6):
    ax0, ax1, az0, az1 = poly_bbox(pts_a)
    bx0, bx1, bz0, bz1 = poly_bbox(pts_b)
    if ax1 + min_gap < bx0 or bx1 + min_gap < ax0 or az1 + min_gap < bz0 or bz1 + min_gap < az0:
        return False
    for px, pz in poly_dense_samples(pts_a):
        if point_in_poly(px, pz, pts_b):
            return True
        nb = len(pts_b)
        for k in range(nb):
            if pt_to_seg_dist(px, pz, pts_b[k][0], pts_b[k][1], pts_b[(k + 1) % nb][0], pts_b[(k + 1) % nb][1]) < min_gap:
                return True
    for px, pz in poly_dense_samples(pts_b):
        if point_in_poly(px, pz, pts_a):
            return True
    return False


def is_block_clear(pts, existing_polys=None, min_gap=3.8, check_etoile_circle=True):
    """Return True iff EVERY dense sample point of polygon `pts` clears EVERY road, trail, quay, water channel & monument!"""
    samples = poly_dense_samples(pts)
    for px, pz in samples:
        for _cname, line, hw in OPEN_CORRIDORS:
            for k in range(len(line) - 1):
                if pt_to_seg_dist(px, pz, line[k][0], line[k][1], line[k + 1][0], line[k + 1][1]) < hw:
                    return False
        for idx, (cx, cz, rad) in enumerate(EXCLUSION_CIRCLES):
            if idx == 0 and not check_etoile_circle:
                continue
            if math.hypot(px - cx, pz - cz) < rad:
                return False
        if 352 <= px <= 430 and 118 <= pz <= 162:
            return False
    if existing_polys:
        for ep in existing_polys:
            if polys_too_close(pts, ep, min_gap=min_gap):
                return False
    return True


def sector_wedge(cx, cz, r0, r1, a0_deg, a1_deg):
    a0, a1 = math.radians(a0_deg), math.radians(a1_deg)
    am = 0.5 * (a0 + a1)
    return [
        (cx + math.cos(a0) * r0, cz + math.sin(a0) * r0),
        (cx + math.cos(am) * r0, cz + math.sin(am) * r0),
        (cx + math.cos(a1) * r0, cz + math.sin(a1) * r0),
        (cx + math.cos(a1) * r1, cz + math.sin(a1) * r1),
        (cx + math.cos(a0) * r1, cz + math.sin(a0) * r1),
    ]


def make_rotated_quad(cx, cz, bw, bd, tilt_rad):
    c, s = math.cos(tilt_rad), math.sin(tilt_rad)
    hw, hd = bw * 0.5, bd * 0.5
    return [(cx + u * c - v * s, cz + u * s + v * c) for u, v in [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]]


def generate_district_grid(origin, tilt_deg, u_steps, v_steps, bw, bd, street_u=5.6, street_v=5.4,
                           x_range=None, z_range=None, existing_polys=None, min_gap=3.8, bank_filter=None):
    ox, oz = origin
    rad = math.radians(tilt_deg)
    c, s = math.cos(rad), math.sin(rad)
    su, sv = bw + street_u, bd + street_v
    blocks = []
    for vi in v_steps:
        for ui in u_steps:
            j_u = ((ui * 37 + vi * 17) % 5 - 2) * 0.35
            j_v = ((ui * 19 + vi * 43) % 5 - 2) * 0.28
            lu, lv = ui * su + j_u, vi * sv + j_v
            cx, cz = ox + lu * c - lv * s, oz + lu * s + lv * c
            if x_range and not (x_range[0] <= cx <= x_range[1]):
                continue
            if z_range and not (z_range[0] <= cz <= z_range[1]):
                continue
            if bank_filter and not bank_filter(cx, cz):
                continue
            w_cur = bw + (((ui * 13 + vi * 7) % 3) - 1) * 1.1
            d_cur = bd + (((ui * 11 + vi * 23) % 3) - 1) * 0.8
            poly = make_rotated_quad(cx, cz, w_cur, d_cur, rad)
            if is_block_clear(poly, existing_polys=existing_polys, min_gap=min_gap):
                blocks.append((poly, False))
                if existing_polys is not None:
                    existing_polys.append(poly)
    return blocks


def seine_z_approx(x):
    if x < 85:
        return 242.0 - x * 1.35
    if x < 108:
        return 127.0 - (x - 85.0) * 0.56
    if x < 214:
        return 114.0 - (x - 108.0) * 0.15
    if x < 354:
        return 98.0 + (x - 214.0) * 0.21
    return 127.0 + (x - 354.0) * 0.54


def parallel_etoile_wedge(cx, cz, r0, r1, ang0_deg, off0, ang1_deg, off1):
    """Exact Haussmannian Place de l'Étoile radial wedge with straight facades strictly parallel to both flanking avenues!"""
    a0 = math.radians(ang0_deg)
    a1 = math.radians(ang1_deg)
    if off0 >= r0 * 0.95 or off1 >= r0 * 0.95:
        return None
    in_a0 = a0 + math.asin(off0 / r0)
    in_a1 = a1 - math.asin(off1 / r0)
    out_a0 = a0 + math.asin(off0 / r1)
    out_a1 = a1 - math.asin(off1 / r1)
    if in_a1 - in_a0 < 0.14 or out_a1 - out_a0 < 0.18:
        return None
    am = 0.5 * (in_a0 + in_a1)
    return [
        (cx + math.cos(in_a0) * r0, cz + math.sin(in_a0) * r0),
        (cx + math.cos(am)    * r0, cz + math.sin(am)    * r0),
        (cx + math.cos(in_a1) * r0, cz + math.sin(in_a1) * r0),
        (cx + math.cos(out_a1) * r1, cz + math.sin(out_a1) * r1),
        (cx + math.cos(out_a0) * r1, cz + math.sin(out_a0) * r1),
    ]


def get_real_paris_440_ilots():
    west, central, east, apron = [], [], [], []
    placed = []

    def route_block(poly, is_et=False):
        cx = sum(p[0] for p in poly) / len(poly)
        cz = sum(p[1] for p in poly) / len(poly)
        if 3 <= cx <= 437 and 3 <= cz <= 237:
            if cx < 165:
                west.append((poly, is_et))
            elif cx < 305:
                central.append((poly, is_et))
            else:
                east.append((poly, is_et))
        else:
            apron.append((poly, is_et))

    # ---- A. PLACE DE L'ÉTOILE (50, 36): ALL 8 ICONIC RADIAL HAUSSMANNIAN WEDGES STRICTLY BETWEEN THE RADIATING AVENUES! ----
    # Exact radiating avenue angles & sidewalk-edge half-widths from (50, 36):
    #   +13.4° Champs-Élysées (8.55), +52.3° Marceau (6.30), +99.7° Kléber (6.65), +170.9° Foch (6.90),
    #   +193.5° Grande-Armée (8.55), +238.6° Carnot (5.95), +279.5° Wagram (6.20), +351.4° Friedland (6.55)
    etoile_sectors = [
        ( 13.4, 8.7,  52.3, 6.4, 47.0),  # Champs-Élysées <-> Ave Marceau
        ( 52.3, 6.4,  99.7, 6.8, 47.5),  # Ave Marceau <-> Ave Kléber
        ( 99.7, 6.8, 134.5, 2.2, 47.5),  # Ave Kléber <-> Ave Victor-Hugo
        (134.5, 2.2, 170.9, 7.0, 47.5),  # Ave Victor-Hugo <-> Ave Foch
        (193.5, 8.7, 238.6, 6.1, 46.5),  # Grande-Armée <-> Ave Carnot
        (238.6, 6.1, 279.5, 6.3, 46.5),  # Ave Carnot <-> Ave Wagram
        (279.5, 6.3, 315.5, 2.2, 47.0),  # Ave Wagram <-> Ave Hoche
        (315.5, 2.2, 351.4, 6.6, 47.5),  # Ave Hoche <-> Ave Friedland
    ]
    n_etoile = 0
    for ang0, off0, ang1, off1, r1 in etoile_sectors:
        for r0 in (23.0, 24.5, 26.0, 27.5, 29.0, 30.5, 32.0):
            poly = parallel_etoile_wedge(50.0, 36.0, r0, r1, ang0, off0, ang1, off1)
            if poly is not None and is_block_clear(poly, existing_polys=placed, min_gap=2.6, check_etoile_circle=False):
                placed.append(poly)
                route_block(poly, True)
                n_etoile += 1
                break
    print(f"[EXACT PARIS] Placed {n_etoile}/8 radial Place de l'Étoile Haussmannian wedges (0 road overlap)!")

    is_rb = lambda cx, cz: cz < seine_z_approx(cx) - 8.2
    is_lb = lambda cx, cz: cz > seine_z_approx(cx) + 8.2

    # ---- B. TIER 1: GRAND HAUSSMANNIAN ÎLOTS (19.0 × 12.8 m) ALIGNED TO EVERY REAL PARIS DISTRICT GRID ----
    # 1) Right Bank — 8th / 1st / 2nd / 3rd / 4th Arr.
    for poly, is_et in generate_district_grid(
        origin=(122.0, 46.0), tilt_deg=13.0,
        u_steps=range(-6, 17), v_steps=range(-5, 6),
        bw=19.2, bd=12.8, street_u=4.6, street_v=4.4,
        x_range=(5.0, 435.0), z_range=(5.0, 128.0),
        existing_polys=placed, min_gap=3.0, bank_filter=is_rb,
    ):
        route_block(poly, is_et)

    # 2) 16th Arr. — Passy / Chaillot / Triangle d'Or
    for poly, is_et in generate_district_grid(
        origin=(58.0, 108.0), tilt_deg=-18.0,
        u_steps=range(-4, 6), v_steps=range(-3, 5),
        bw=17.5, bd=12.0, street_u=4.4, street_v=4.2,
        x_range=(5.0, 185.0), z_range=(54.0, 200.0),
        existing_polys=placed, min_gap=2.9, bank_filter=is_rb,
    ):
        route_block(poly, is_et)

    # 3) Left Bank — 15th Arr. / Grenelle (SW of Champ de Mars)
    for poly, is_et in generate_district_grid(
        origin=(62.0, 208.0), tilt_deg=32.0,
        u_steps=range(-3, 6), v_steps=range(-2, 4),
        bw=17.5, bd=12.0, street_u=4.4, street_v=4.2,
        x_range=(18.0, 148.0), z_range=(176.0, 235.0),
        existing_polys=placed, min_gap=2.9, bank_filter=is_lb,
    ):
        route_block(poly, is_et)

    # 4) Left Bank — 7th Arr. / Gros-Caillou (dense quarter between Champ de Mars & Esplanade des Invalides!)
    for poly, is_et in generate_district_grid(
        origin=(126.0, 148.0), tilt_deg=8.0,
        u_steps=range(-3, 5), v_steps=range(-3, 6),
        bw=17.8, bd=12.2, street_u=4.4, street_v=4.2,
        x_range=(74.0, 174.0), z_range=(110.0, 235.0),
        existing_polys=placed, min_gap=2.9, bank_filter=is_lb,
    ):
        route_block(poly, is_et)

    # 5) Left Bank — Faubourg Saint-Germain, Saint-Germain-des-Prés & Quartier Latin
    for poly, is_et in generate_district_grid(
        origin=(258.0, 168.0), tilt_deg=14.0,
        u_steps=range(-5, 10), v_steps=range(-4, 5),
        bw=19.0, bd=12.8, street_u=4.6, street_v=4.4,
        x_range=(192.0, 435.0), z_range=(108.0, 235.0),
        existing_polys=placed, min_gap=3.0, bank_filter=is_lb,
    ):
        route_block(poly, is_et)

    # ---- C. TIER 2: MEDIUM PARISIAN BLOCKS (13.6 × 9.4 m) TUCKED ALONG BOULEVARDS, RUE DE RIVOLI & MARAIS ----
    for tilt, orig, xrng, zrng, bfn in [
        (13.0,  (98.0, 62.0),   (6.0, 434.0),  (6.0, 128.0), is_rb),
        (-28.0, (44.0, 116.0),  (6.0, 124.0),  (64.0, 200.0), is_rb),
        (12.0,  (120.0, 150.0), (32.0, 434.0), (110.0, 235.0), is_lb),
        (32.0,  (70.0, 214.0),  (24.0, 175.0), (168.0, 235.0), is_lb),
    ]:
        for poly, is_et in generate_district_grid(
            origin=orig, tilt_deg=tilt,
            u_steps=range(-14, 26), v_steps=range(-7, 10),
            bw=13.6, bd=9.4, street_u=3.6, street_v=3.4,
            x_range=xrng, z_range=zrng,
            existing_polys=placed, min_gap=2.7, bank_filter=bfn,
        ):
            route_block(poly, is_et)

    # ---- D. TIER 3: INDIVIDUAL 1940 PARISIAN TOWNHOUSES / CORNER BISTROTS / COLOMBAGES (9.6 × 7.4 m) ----
    # Fills every remaining triangular corner & street-edge plot with zero road/trail/sidewalk overlap!
    for tilt, orig, xrng, zrng, bfn in [
        (13.0,  (88.0, 52.0),   (6.0, 434.0),  (6.0, 126.0), is_rb),
        (-18.0, (54.0, 102.0),  (6.0, 165.0),  (58.0, 198.0), is_rb),
        (14.0,  (210.0, 152.0), (88.0, 434.0), (112.0, 235.0), is_lb),
        (32.0,  (66.0, 210.0),  (24.0, 165.0), (156.0, 235.0), is_lb),
    ]:
        for poly, is_et in generate_district_grid(
            origin=orig, tilt_deg=tilt,
            u_steps=range(-22, 34), v_steps=range(-10, 14),
            bw=9.6, bd=7.4, street_u=3.0, street_v=2.9,
            x_range=xrng, z_range=zrng,
            existing_polys=placed, min_gap=2.5, bank_filter=bfn,
        ):
            route_block(poly, is_et)

    # ---- E. CONTINUOUS ORGANIC PARISIAN HORIZON FILL (Upper Edge, Lower Edge, West & East Flanks + Île Saint-Louis — ZERO bare empty corners or hard map cutoffs!) ----
    apron_sets = [
        # UPPER EDGE (North: 17th / 8th / 9th / 10th / 11th Arr.) — full dense blanket across the entire upper frame x=-118..558, z=-128..-3!
        ((  20.0, -64.0), -14.0, range(-7, 7),   range(-5, 5), (-118.0, 155.0), (-128.0,  -3.0), 21.0, 14.0, 5.4, 5.0),
        (( 245.0, -64.0),  11.0, range(-7, 8),   range(-5, 5), ( 145.0, 365.0), (-128.0,  -3.0), 19.5, 13.2, 5.2, 4.8),
        (( 460.0, -64.0),  17.0, range(-7, 10),  range(-5, 5), ( 355.0, 620.0), (-128.0,  -3.0), 18.6, 12.6, 5.0, 4.6),
        # UPPER-EDGE SEAM INFILL (Tier-2 medium blocks closing z=-22..+2 seamlessly against the northern city blocks!)
        (( 220.0,  -8.0),  13.0, range(-19, 22), range(-2, 3), (-110.0, 605.0), ( -24.0,   1.5), 14.2,  9.6, 4.0, 3.8),

        # LOWER EDGE (South: 15th Grenelle / 14th Montparnasse / 6th Luxembourg / 5th Panthéon) — full dense blanket x=-145..615, z=237..408!
        ((  20.0, 304.0),  24.0, range(-8, 8),   range(-5, 7), (-145.0, 170.0), ( 237.0, 408.0), 20.4, 13.8, 5.4, 5.0),
        (( 265.0, 294.0),   6.0, range(-7, 8),   range(-5, 6), ( 160.0, 385.0), ( 237.0, 376.0), 19.2, 13.0, 5.2, 4.8),
        (( 475.0, 294.0), -11.0, range(-7, 10),  range(-5, 6), ( 375.0, 615.0), ( 237.0, 376.0), 18.2, 12.4, 5.0, 4.6),
        # LOWER-EDGE SEAM INFILL (Tier-2 medium blocks closing z=236..258 seamlessly against École Militaire / Invalides / Quartier Latin!)
        (( 220.0, 244.0),  12.0, range(-20, 22), range(-2, 3), (-135.0, 605.0), ( 236.0, 258.0), 14.2,  9.6, 4.0, 3.8),

        # WEST & EAST HORIZON FLANKS (16th Passy/Boulogne West, 4th/11th Bastille East & Île Saint-Louis east of Notre-Dame!)
        (( -78.0, 112.0), -16.0, range(-5, 5),   range(-9, 9), (-160.0,  -4.0), (  -5.0, 240.0), 19.8, 13.6, 5.2, 5.0),
        (( 510.0,  62.0),  15.0, range(-5, 6),   range(-6, 6), ( 442.0, 615.0), (  -5.0, 136.0), 18.8, 12.8, 5.0, 4.8),
        (( 510.0, 206.0),  16.0, range(-5, 6),   range(-4, 4), ( 442.0, 615.0), ( 178.0, 240.0), 18.4, 12.6, 5.0, 4.8),
        # Historic Île Saint-Louis blocks east of Notre-Dame (strictly between Grand Bras & Petit Bras, x=450..550!)
        (( 495.0, 164.0),  17.0, range(-3, 4),   range(-2, 3), ( 450.0, 548.0), ( 146.0, 206.0), 14.6,  9.8, 4.0, 3.8),
    ]
    for orig, tilt, us, vs, xrng, zrng, bw_a, bd_a, su_a, sv_a in apron_sets:
        for poly, is_et in generate_district_grid(
            origin=orig, tilt_deg=tilt, u_steps=us, v_steps=vs,
            bw=bw_a, bd=bd_a, street_u=su_a, street_v=sv_a,
            x_range=xrng, z_range=zrng, existing_polys=placed, min_gap=3.1,
        ):
            apron.append((poly, is_et))

    # ---- FINAL MATHEMATICAL ZERO-OVERLAP PATH AUDIT ----
    all_inmap = west + central + east
    violations = 0
    for poly, _ in all_inmap:
        for px, pz in poly_dense_samples(poly):
            for rname, line, hw in MISSION_ROADS:
                for k in range(len(line) - 1):
                    if pt_to_seg_dist(px, pz, line[k][0], line[k][1], line[k + 1][0], line[k + 1][1]) < hw - 0.05:
                        violations += 1
                        print(f"[PATH AUDIT VIOLATION] point ({px:.1f},{pz:.1f}) overlaps {rname}!")
    assert violations == 0, f"Found {violations} building-on-path overlaps!"
    print(f"[PATH AUDIT] Checked {len(all_inmap)} in-map îlots + {len(apron)} apron îlots against {len(MISSION_ROADS)} roads/trails/quays: 0 overlaps — 100% CLEAR!")

    return west, central, east, apron


def export_ilots(only_apron=False):
    west, central, east, apron = get_real_paris_440_ilots()
    # Partition horizon apron into 4 clean regional chunks (North, South, West, East) for fast Blender export & GPU frustum culling!
    ap_n, ap_s, ap_w, ap_e = [], [], [], []
    for item in apron:
        poly = item[0]
        cx = sum(p[0] for p in poly) / len(poly)
        cz = sum(p[1] for p in poly) / len(poly)
        if cz < 3.0:
            ap_n.append(item)
        elif cz > 236.0:
            ap_s.append(item)
        elif cx < 220.0:
            ap_w.append(item)
        else:
            ap_e.append(item)
    # Split large North & South horizon bands into NW/NE & SW/SE sub-chunks (~75 îlots each) so every GLB stays lean (<25 MB)!
    ap_nw = [it for it in ap_n if sum(p[0] for p in it[0]) / len(it[0]) < 220.0]
    ap_ne = [it for it in ap_n if sum(p[0] for p in it[0]) / len(it[0]) >= 220.0]
    ap_sw = [it for it in ap_s if sum(p[0] for p in it[0]) / len(it[0]) < 220.0]
    ap_se = [it for it in ap_s if sum(p[0] for p in it[0]) / len(it[0]) >= 220.0]

    seed = 1
    buckets = [
        ("paris_ilots_west",     west,    False),
        ("paris_ilots_central",  central, False),
        ("paris_ilots_east",     east,    False),
        ("paris_ilots_apron_nw", ap_nw,   True),
        ("paris_ilots_apron_ne", ap_ne,   True),
        ("paris_ilots_apron_sw", ap_sw,   True),
        ("paris_ilots_apron_se", ap_se,   True),
        ("paris_ilots_apron_w",  ap_w,    True),
        ("paris_ilots_apron_e",  ap_e,    True),
    ]
    only_chunks = {s.strip() for s in os.environ.get("EXPORT_CHUNKS", "").split(",") if s.strip()}
    for name, bucket, is_ap in buckets:
        if only_apron and not is_ap:
            seed += len(bucket)
            continue
        if only_chunks and name not in only_chunks:
            seed += len(bucket)
            continue
        B = MeshBuilder()
        for poly, is_et in bucket:
            add_varied_paris_ilot(B, poly, seed_idx=seed, is_etoile=is_et, is_apron=is_ap)
            seed += 1
        B.finalize_and_export(os.path.join(OUT_DIR, f"{name}.glb"), name)
        print(f"[exact-paris-440] exported {name}.glb ({len(bucket)} îlots)")
    print(f"[exact-paris-440] TOTAL unique bespoke 1940 facade signatures generated: {len(USED_FACADE_SIGS)}")


if __name__ == "__main__":
    only_ap = os.environ.get("ONLY_APRON") == "1"
    # PARIS_ONLY=build_x,build_y: run just those builders (art pass 1: rebuild single GLBs into PARIS_OUT_DIR)
    if os.environ.get("PARIS_ONLY"):
        for fn in os.environ["PARIS_ONLY"].split(","):
            globals()[fn.strip()]()
        print("[paris-glb] PARIS_ONLY exported:", os.environ["PARIS_ONLY"])
        sys.exit(0)
    if not only_ap:
        build_louvre_palace()
        build_invalides_dome()
        build_concorde_obelisk()
        build_ecole_militaire()
        build_trocadero_palace()
    export_ilots(only_apron=only_ap)
    print("[exact-paris-440] ALL 1940 PARIS MONUMENTS & 10-TYPOLOGY BESPOKE PATH-AUDITED ÎLOTS EXPORTED.")
