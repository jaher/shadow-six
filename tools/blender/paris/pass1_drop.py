#!/usr/bin/env python3
"""
Art pass 1 (m15): which triangles of an authored Paris GLB an art-pass overlay replaces (src/art/m15-paris.js PASS1_DROP).

The game measures some Paris GLBs for gameplay (structure overhead, tops, sight hulls), so a visual refinement never
rewrites them: the refined pieces are built to <name>.pass1.glb (PARIS_PASS1_OVERLAY=1) and drawn over the authored GLB,
whose replaced triangles are hidden at load while gameplay keeps measuring the authored geometry
(engine/gameplay-geometry.js). This matches the replaced pieces - a build with PARIS_PASS1_OLD_SUFFIX=__old, where they
sit in '<material>__old' meshes - to the committed GLB's triangles (by sorted corner positions, 2 mm) and prints the
runs [first triangle, count] per material as JSON (corners compared, 1.5 mm: n-gon caps triangulate differently
from one Blender exporter to another).

  python3 tools/blender/paris/pass1_drop.py assets/models/buildings/paris/arc_de_triomphe.glb /tmp/split/arc_de_triomphe.glb
"""
import gzip
import json
import struct
import sys

import numpy as np

CT = {5126: np.float32, 5122: np.int16, 5123: np.uint16, 5120: np.int8, 5121: np.uint8, 5125: np.uint32}
NORM = {np.int16: 32767.0, np.uint16: 65535.0, np.int8: 127.0, np.uint8: 255.0}


def load(path):
    raw = open(path, 'rb').read()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    n = struct.unpack('<I', raw[12:16])[0]
    g = json.loads(raw[20:20 + n])
    bo = 20 + n
    bl = struct.unpack('<I', raw[bo:bo + 4])[0]
    return g, raw[bo + 8:bo + 8 + bl]


def acc(g, b, i):
    a = g['accessors'][i]
    bv = g['bufferViews'][a['bufferView']]
    ct = CT[a['componentType']]
    nc = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    cnt, isz = a['count'], np.dtype(ct).itemsize
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = bv.get('byteStride', 0) or nc * isz
    raw = np.frombuffer(b, dtype=np.uint8, count=st * (cnt - 1) + nc * isz, offset=off)
    arr = np.lib.stride_tricks.as_strided(raw, shape=(cnt, nc * isz), strides=(st, 1)).copy().view(ct).reshape(cnt, nc)
    arr = arr.astype(np.float64)
    if a.get('normalized'):
        arr /= NORM[ct]
    return arr


def tris_by_material(path):
    g, b = load(path)
    mats = [m['name'] for m in g['materials']]
    out = {}
    for node in g['nodes']:
        if 'mesh' not in node:
            continue
        s = np.array(node.get('scale', [1, 1, 1]))
        t = np.array(node.get('translation', [0, 0, 0]))
        for pr in g['meshes'][node['mesh']]['primitives']:
            P = acc(g, b, pr['attributes']['POSITION']) * s + t
            I = acc(g, b, pr['indices']).astype(np.int64).reshape(-1, 3) if 'indices' in pr else np.arange(len(P)).reshape(-1, 3)
            out.setdefault(mats[pr['material']], []).append(P[I])   # (T, 3 corners, 3)
    return {k: np.concatenate(v) for k, v in out.items()}


def near_set(points, tol=0.0015):
    """Lookup of points within `tol` (m): a dict of rounded cells, probed with the 8 cells around a query."""
    cells = {}
    for p in points:
        cells.setdefault(tuple(np.floor(p / tol).astype(np.int64)), []).append(p)
    def has(q):
        c = np.floor(q / tol).astype(np.int64)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for p in cells.get((c[0] + dx, c[1] + dy, c[2] + dz), ()):
                        if np.abs(p - q).max() <= tol:
                            return True
        return False
    return has


def main():
    committed, split = sys.argv[1], sys.argv[2]
    A = tris_by_material(committed)
    B = tris_by_material(split)
    res, report = {}, {}
    for name, old in B.items():
        if not name.endswith('__old'):
            continue
        base = name[:-5]
        tri = A[base]
        kept = B.get(base)
        # a committed triangle is replaced when all three corners are corners of the replaced pieces and not all three
        # are corners of the kept ones (n-gon caps triangulate differently from one exporter to another: corners, not
        # triangles, are compared)
        is_old = near_set(old.reshape(-1, 3))
        is_kept = near_set(kept.reshape(-1, 3)) if kept is not None else (lambda q: False)
        drop = [t for t in range(len(tri)) if all(is_old(v) for v in tri[t]) and not all(is_kept(v) for v in tri[t])]
        runs = []
        for t in drop:
            if runs and runs[-1][0] + runs[-1][1] == t:
                runs[-1][1] += 1
            else:
                runs.append([t, 1])
        res[base] = runs
        nk = 0 if kept is None else len(kept)
        report[base] = f'{len(drop)} replaced (split build: {len(old)}) + kept {nk} = {len(drop) + nk} of {len(tri)} committed'
        if len(drop) + nk != len(tri):
            raise SystemExit(f'{base}: counts do not add up ({report[base]})')
    print(json.dumps(res, separators=(',', ':')))
    print(json.dumps(report, indent=1), file=sys.stderr)


if __name__ == '__main__':
    main()
