"""Minimal legacy-VTK (ASCII) reader for foamToVTK output.

Handles DATASET UNSTRUCTURED_GRID and DATASET POLYDATA, with CELL_DATA /
POINT_DATA blocks containing SCALARS, VECTORS and FIELD arrays.
numpy only -- no scipy, no vtk.
"""
import re
import numpy as np

_KEY = re.compile(
    rb"^(POINTS|CELLS|OFFSETS|CONNECTIVITY|CELL_TYPES|POLYGONS|POLYS|LINES|VERTICES|"
    rb"CELL_DATA|POINT_DATA|SCALARS|VECTORS|LOOKUP_TABLE|FIELD|METADATA|DATASET)\b(.*)$",
    re.M,
)


def _nums(buf, start, end, count=None, dtype=np.float64):
    a = np.fromstring(buf[start:end], dtype=dtype, sep=" ")
    if count is not None:
        a = a[:count]
    return a


def read(path):
    """-> dict(points, cells(list of arrays), cell_types, cell_data, point_data, dataset)"""
    with open(path, "rb") as f:
        buf = f.read()
    marks = [(m.start(), m.end(), m.group(1).decode(), m.group(2).decode().split())
             for m in _KEY.finditer(buf)]
    out = {"points": None, "cells": None, "cell_types": None,
           "cell_data": {}, "point_data": {}, "dataset": None,
           "offsets": None, "connectivity": None, "polys": None}
    scope = None          # "cell_data" | "point_data"
    n_pts = n_cells = 0
    i = 0
    while i < len(marks):
        s, e, key, args = marks[i]
        nxt = marks[i + 1][0] if i + 1 < len(marks) else len(buf)
        if key == "DATASET":
            out["dataset"] = args[0]
        elif key == "POINTS":
            n_pts = int(args[0])
            out["points"] = _nums(buf, e, nxt, n_pts * 3, np.float32).reshape(-1, 3)
        elif key == "CELLS":
            # VTK 2.0: "CELLS n size" then n rows of (k, ids...)
            # VTK 5.1: "CELLS nOffsets nConn" followed by OFFSETS/CONNECTIVITY
            n_cells = int(args[0])
            raw = _nums(buf, e, nxt, None, np.int64)
            if raw.size:
                out["_cells_raw"] = raw
        elif key == "OFFSETS":
            out["offsets"] = _nums(buf, e, nxt, None, np.int64)
        elif key == "CONNECTIVITY":
            out["connectivity"] = _nums(buf, e, nxt, None, np.int64)
        elif key == "CELL_TYPES":
            out["cell_types"] = _nums(buf, e, nxt, int(args[0]), np.int64)
        elif key in ("POLYGONS", "POLYS"):
            out["polys_raw"] = _nums(buf, e, nxt, None, np.int64)
            out["n_polys"] = int(args[0])
        elif key == "CELL_DATA":
            scope, n_cells = "cell_data", int(args[0])
        elif key == "POINT_DATA":
            scope, n_pts_d = "point_data", int(args[0])
        elif key == "SCALARS":
            name = args[0]
            ncomp = int(args[2]) if len(args) > 2 else 1
            # LOOKUP_TABLE line follows; data starts after it
            j, ds = i + 1, e
            if j < len(marks) and marks[j][2] == "LOOKUP_TABLE":
                ds = marks[j][1]
                nxt = marks[j + 1][0] if j + 1 < len(marks) else len(buf)
                i = j
            n = (n_cells if scope == "cell_data" else n_pts)
            a = _nums(buf, ds, nxt, n * ncomp, np.float32)
            out[scope][name] = a.reshape(-1, ncomp).squeeze()
        elif key == "VECTORS":
            name = args[0]
            n = (n_cells if scope == "cell_data" else n_pts)
            out[scope][name] = _nums(buf, e, nxt, n * 3, np.float32).reshape(-1, 3)
        elif key == "FIELD":
            # FIELD name numArrays ; each array: "name ncomp ntuples type" then data
            blk_end = nxt
            txt = buf[e:blk_end].decode(errors="replace")
            toks = txt.split()
            k = 0
            while k + 3 < len(toks):
                nm, ncomp, ntup = toks[k], int(toks[k + 1]), int(toks[k + 2])
                k += 4  # skip type
                vals = np.array(toks[k:k + ncomp * ntup], dtype=np.float32)
                k += ncomp * ntup
                out[scope][nm] = vals.reshape(ntup, ncomp).squeeze()
        i += 1

    # normalise cells
    if out["offsets"] is not None and out["connectivity"] is not None:
        off, conn = out["offsets"], out["connectivity"]
        out["cells"] = [conn[off[a]:off[a + 1]] for a in range(len(off) - 1)]
    elif "_cells_raw" in out:
        raw = out.pop("_cells_raw")
        cells, p = [], 0
        while p < raw.size:
            k = raw[p]
            cells.append(raw[p + 1:p + 1 + k])
            p += 1 + k
        out["cells"] = cells
    if "polys_raw" in out:
        raw = out.pop("polys_raw")
        polys, p = [], 0
        while p < raw.size:
            k = raw[p]
            polys.append(raw[p + 1:p + 1 + k])
            p += 1 + k
        out["polys"] = polys
    return out


def cell_centres(d):
    pts = d["points"]
    return np.array([pts[c].mean(axis=0) for c in d["cells"]], dtype=np.float32)


def summarise(d):
    s = [f"dataset={d['dataset']} points={0 if d['points'] is None else len(d['points'])} "
         f"cells={0 if d['cells'] is None else len(d['cells'])} "
         f"polys={0 if d.get('polys') is None else len(d['polys'])}"]
    for scope in ("cell_data", "point_data"):
        for k, v in d[scope].items():
            v = np.asarray(v)
            s.append(f"  {scope}.{k} shape={v.shape} min={np.nanmin(v):.4g} max={np.nanmax(v):.4g}")
    return "\n".join(s)


if __name__ == "__main__":
    import sys
    for p in sys.argv[1:]:
        print("==", p)
        print(summarise(read(p)))
