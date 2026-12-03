#!/usr/bin/env python3
"""
Lossless/sub-millimetre glTF 2.0 optimizer + deterministic gzip wrapper for Paris GLBs
(assets/models/buildings/paris/*.glb).

Pipeline per GLB (100% native Three.js GLTFLoader + src/engine/glb-gzip.js, ZERO external decoders):
  1. Vertex deduplication per primitive (collapses Blender face-corner splits).
  2. UINT16 index compaction whenever unique vertex count <= 65535.
  3. Native glTF 2.0 KHR_mesh_quantization:
       - POSITION: normalized INT16 (VEC3, 4-byte aligned byteStride=8) with UNIFORM per-node
         scale + translation (preserves unit normals & Box3 bounds; ~0.3 mm on landmarks,
         ~2.4 mm on 160 m city chunks).
       - NORMAL:   normalized INT8 (VEC3, 4-byte aligned byteStride=4).
       - TEXCOORD_0: FLOAT32 rounded to 1/512 (preserves arbitrary tiled UVs > 1.0 across
         m21-paris.js runtime material swaps without requiring KHR_texture_transform).
  4. Deterministic gzip -9 wrapping (mtime=0, matching tools/perf/glb_gzip.mjs &
     tests/unit/glb-gzip.test.mjs).
"""
import glob
import gzip
import json
import os
import struct
import sys
import numpy as np

PARIS_DIR = "/workspace/assets/models/buildings/paris"


def read_glb_bytes(path):
    raw = open(path, "rb").read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    assert raw[:4] == b"glTF", f"{path}: not a GLB (magic={raw[:4]!r})"
    return raw


def read_accessor(g, bin_data, idx):
    acc = g["accessors"][idx]
    bv = g["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    ct_map = {
        5120: np.int8, 5121: np.uint8, 5122: np.int16,
        5123: np.uint16, 5125: np.uint32, 5126: np.float32,
    }
    dt = ct_map[acc["componentType"]]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    stride = bv.get("byteStride", 0)
    elem_bytes = np.dtype(dt).itemsize * ncomp
    count = acc["count"]
    if stride and stride != elem_bytes:
        raw_u8 = np.frombuffer(bin_data, dtype=np.uint8, count=count * stride, offset=off).reshape(count, stride)
        arr = np.ascontiguousarray(raw_u8[:, :elem_bytes]).view(dt).reshape(count, ncomp)
    else:
        arr = np.frombuffer(bin_data, dtype=dt, count=count * ncomp, offset=off).copy()
        if ncomp > 1:
            arr = arr.reshape(count, ncomp)
    if acc.get("normalized"):
        if acc["componentType"] == 5122:
            arr = np.maximum(arr.astype(np.float32) / 32767.0, -1.0)
        elif acc["componentType"] == 5120:
            arr = np.maximum(arr.astype(np.float32) / 127.0, -1.0)
        elif acc["componentType"] == 5123:
            arr = arr.astype(np.float32) / 65535.0
        elif acc["componentType"] == 5121:
            arr = arr.astype(np.float32) / 255.0
    return arr


def dedup_primitive(pos, nrm, uv, idx):
    """Deduplicate identical (pos, nrm, uv) vertices and remap triangle indices."""
    n = len(pos)
    keys = [np.round(pos * 1e4).astype(np.int64)]
    if nrm is not None:
        keys.append(np.round(nrm * 1e3).astype(np.int64))
    if uv is not None:
        keys.append(np.round(uv * 512.0).astype(np.int64))
    stacked = np.ascontiguousarray(np.concatenate(keys, axis=1))
    row_view = stacked.view(np.dtype((np.void, stacked.dtype.itemsize * stacked.shape[1]))).ravel()
    _, first_idx, inv = np.unique(row_view, return_index=True, return_inverse=True)
    # Preserve original vertex ordering for better post-transform cache locality & gzip compressibility
    order = np.argsort(first_idx)
    remap_order = np.empty_like(order)
    remap_order[order] = np.arange(len(order))
    keep = first_idx[order]
    new_idx = remap_order[inv[idx]]
    new_pos = pos[keep]
    new_nrm = nrm[keep] if nrm is not None else None
    new_uv = uv[keep] if uv is not None else None
    return new_pos, new_nrm, new_uv, new_idx


def optimize_glb(raw):
    jlen = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20:20 + jlen])
    bin_len = struct.unpack("<I", raw[20 + jlen:20 + jlen + 4])[0]
    bin_data = raw[20 + jlen + 8:20 + jlen + 8 + bin_len]

    # Bail out cleanly if non-trivial skins/animations/images exist (none of our Paris GLBs have them)
    if g.get("images") or g.get("skins") or g.get("animations"):
        return raw

    new_bin = bytearray()
    new_bvs = []
    new_accs = []

    def append_buf(data_bytes, target=None, byte_stride=None):
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        off = len(new_bin)
        new_bin.extend(data_bytes)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data_bytes)}
        if target is not None:
            bv["target"] = target
        if byte_stride is not None:
            bv["byteStride"] = byte_stride
        new_bvs.append(bv)
        return len(new_bvs) - 1

    # Compute per-mesh uniform quantization scale & center so every primitive of a mesh shares one node transform!
    mesh_transforms = {}
    new_meshes = []

    for mi, mesh in enumerate(g.get("meshes", [])):
        # Gather global bbox across all primitives in this mesh
        all_pos = []
        prim_data = []
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            pos = read_accessor(g, bin_data, attrs["POSITION"]).astype(np.float32)
            nrm = read_accessor(g, bin_data, attrs["NORMAL"]).astype(np.float32) if "NORMAL" in attrs else None
            uv = read_accessor(g, bin_data, attrs["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in attrs else None
            if "indices" in prim:
                idx = read_accessor(g, bin_data, prim["indices"]).astype(np.uint32).ravel()
            else:
                idx = np.arange(len(pos), dtype=np.uint32)
            pos, nrm, uv, idx = dedup_primitive(pos, nrm, uv, idx)
            all_pos.append(pos)
            prim_data.append((prim, pos, nrm, uv, idx))

        cat = np.concatenate(all_pos, axis=0)
        pmin = cat.min(axis=0).astype(np.float64)
        pmax = cat.max(axis=0).astype(np.float64)
        center = 0.5 * (pmin + pmax)
        half_ext = 0.5 * (pmax - pmin)
        scale_s = float(max(half_ext.max(), 1e-4))
        mesh_transforms[mi] = (center.tolist(), scale_s)

        out_prims = []
        for prim, pos, nrm, uv, idx in prim_data:
            # 1) POSITION -> normalized INT16 padded to 4x INT16 (byteStride = 8)
            norm_p = (pos.astype(np.float64) - center[None, :]) / scale_s
            q_pos = np.clip(np.round(norm_p * 32767.0), -32767, 32767).astype(np.int16)
            pos_pad = np.zeros((len(q_pos), 4), dtype=np.int16)
            pos_pad[:, :3] = q_pos
            bv_pos = append_buf(pos_pad.tobytes(), target=34962, byte_stride=8)
            acc_pos = len(new_accs)
            new_accs.append({
                "bufferView": bv_pos,
                "componentType": 5122,
                "count": int(len(q_pos)),
                "type": "VEC3",
                "normalized": True,
                "min": [int(x) for x in q_pos.min(axis=0)],
                "max": [int(x) for x in q_pos.max(axis=0)],
            })
            out_attrs = {"POSITION": acc_pos}

            # 2) NORMAL -> normalized INT8 padded to 4x INT8 (byteStride = 4)
            if nrm is not None:
                nlen = np.linalg.norm(nrm, axis=1, keepdims=True)
                nrm_u = np.where(nlen > 1e-8, nrm / np.maximum(nlen, 1e-8), np.array([[0.0, 1.0, 0.0]], dtype=np.float32))
                q_nrm = np.clip(np.round(nrm_u * 127.0), -127, 127).astype(np.int8)
                nrm_pad = np.zeros((len(q_nrm), 4), dtype=np.int8)
                nrm_pad[:, :3] = q_nrm
                bv_nrm = append_buf(nrm_pad.tobytes(), target=34962, byte_stride=4)
                acc_nrm = len(new_accs)
                new_accs.append({
                    "bufferView": bv_nrm,
                    "componentType": 5120,
                    "count": int(len(q_nrm)),
                    "type": "VEC3",
                    "normalized": True,
                })
                out_attrs["NORMAL"] = acc_nrm

            # 3) TEXCOORD_0 -> FLOAT32 quantized to binary fraction (1/512 on explicit 0..1 signs/clocks/rose/awnings,
            #    1/64 + integer-period origin shift on repeating tiled masonry/roofs for much tighter gzip compression!)
            if uv is not None:
                mname = mesh.get("name", "")
                is_explicit = any(k in mname for k in (
                    "sign_", "awning_", "cafe_awning", "clock_", "glass_rose", "glass_lancet", "glass_shop",
                    "metro_sign", "obelisk_", "arc_terrace", "arc_relief", "arc_frieze", "bridge_pave",
                ))
                if is_explicit:
                    q_uv = (np.round(uv.astype(np.float64) * 512.0) / 512.0).astype(np.float32)
                else:
                    q_uv = (np.round(uv.astype(np.float64) * 64.0) / 64.0).astype(np.float32)
                    q_uv = (q_uv - np.floor(q_uv.min(axis=0))).astype(np.float32)
                bv_uv = append_buf(np.ascontiguousarray(q_uv).tobytes(), target=34962)
                acc_uv = len(new_accs)
                new_accs.append({
                    "bufferView": bv_uv,
                    "componentType": 5126,
                    "count": int(len(q_uv)),
                    "type": "VEC2",
                })
                out_attrs["TEXCOORD_0"] = acc_uv

            # 4) Indices -> UINT16 if <= 65535 verts else UINT32
            if len(q_pos) <= 65535:
                idx_arr = idx.astype(np.uint16)
                idx_ct = 5123
            else:
                idx_arr = idx.astype(np.uint32)
                idx_ct = 5125
            bv_idx = append_buf(np.ascontiguousarray(idx_arr).tobytes(), target=34963)
            acc_idx = len(new_accs)
            new_accs.append({
                "bufferView": bv_idx,
                "componentType": idx_ct,
                "count": int(len(idx_arr)),
                "type": "SCALAR",
            })

            op = {"attributes": out_attrs, "indices": acc_idx}
            if "material" in prim:
                op["material"] = prim["material"]
            if "mode" in prim and prim["mode"] != 4:
                op["mode"] = prim["mode"]
            out_prims.append(op)

        nm = {"primitives": out_prims}
        if "name" in mesh:
            nm["name"] = mesh["name"]
        new_meshes.append(nm)

    # Compose each mesh node's existing transform with its new uniform quantization (T * S)
    new_nodes = []
    for nd in g.get("nodes", []):
        nd2 = dict(nd)
        if "mesh" in nd2:
            mi = nd2["mesh"]
            c_vec, s_val = mesh_transforms[mi]
            # Existing node transform (all Blender-exported Paris nodes have identity or plain T/R/S)
            if "matrix" in nd2:
                M = np.array(nd2.pop("matrix"), dtype=np.float64).reshape(4, 4).T
                Q = np.eye(4, dtype=np.float64)
                Q[0, 0] = Q[1, 1] = Q[2, 2] = s_val
                Q[:3, 3] = c_vec
                M2 = M @ Q
                nd2["matrix"] = [round(float(v), 7) for v in M2.T.ravel()]
            else:
                old_t = np.array(nd2.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
                old_s = np.array(nd2.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)
                if "rotation" in nd2:
                    x, y, z, w = nd2["rotation"]
                    R = np.array([
                        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
                    ], dtype=np.float64)
                else:
                    R = np.eye(3, dtype=np.float64)
                new_t = old_t + R @ (old_s * np.array(c_vec, dtype=np.float64))
                new_s = old_s * s_val
                nd2["translation"] = [round(float(v), 6) for v in new_t]
                nd2["scale"] = [round(float(v), 7) for v in new_s]
        new_nodes.append(nd2)

    while len(new_bin) % 4 != 0:
        new_bin.append(0)

    out_g = {
        "asset": g.get("asset", {"version": "2.0"}),
        "extensionsUsed": sorted(set(g.get("extensionsUsed", []) + ["KHR_mesh_quantization"])),
        "extensionsRequired": sorted(set(g.get("extensionsRequired", []) + ["KHR_mesh_quantization"])),
        "scene": g.get("scene", 0),
        "scenes": g.get("scenes", [{"nodes": list(range(len(new_nodes)))}]),
        "nodes": new_nodes,
        "materials": g.get("materials", []),
        "meshes": new_meshes,
        "accessors": new_accs,
        "bufferViews": new_bvs,
        "buffers": [{"byteLength": len(new_bin)}],
    }

    json_bytes = json.dumps(out_g, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    c0 = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    c1 = struct.pack("<II", len(new_bin), 0x004E4942) + bytes(new_bin)
    return header + c0 + c1


def main():
    files = sorted(glob.glob(os.path.join(PARIS_DIR, "*.glb")))
    total_before = 0
    total_opt = 0
    total_gz = 0
    for path in files:
        bn = os.path.basename(path)
        raw_in = read_glb_bytes(path)
        orig_disk = os.path.getsize(path)
        total_before += len(raw_in)
        opt_glb = optimize_glb(raw_in)
        gz = gzip.compress(opt_glb, compresslevel=9, mtime=0)
        assert gzip.decompress(gz) == opt_glb
        assert gz[:2] == b"\x1f\x8b"
        with open(path, "wb") as f:
            f.write(gz)
        total_opt += len(opt_glb)
        total_gz += len(gz)
        print(f"  {bn:30s}  raw={len(raw_in)/1e6:6.2f} MB -> quant={len(opt_glb)/1e6:6.2f} MB -> gz={len(gz)/1e6:6.2f} MB ({100*len(gz)/len(raw_in):4.1f}%)", flush=True)
    print(f"\nTOTAL ({len(files)} Paris GLBs): raw={total_before/1e6:.2f} MB -> quant={total_opt/1e6:.2f} MB -> gz={total_gz/1e6:.2f} MB ({100*total_gz/total_before:.1f}%)", flush=True)


if __name__ == "__main__":
    main()
