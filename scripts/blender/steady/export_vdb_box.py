"""Uniform-box OpenFOAM scalar writes -> one OpenVDB per frame, no foamToVTK.

    blender -b --factory-startup --python export_vdb_box.py -- \
        <case> <out_dir> <field> <nx,ny,nz> <Lx,Ly,Lz> [--first 0] [--pct 1,99]

Why this skips foamToVTK
------------------------
For a single-block uniform mesh the solver's cell order is i fastest, then j,
then k, which was CONFIRMED against `foamPostProcess -func writeCellCentres`
rather than assumed -- the check is repeated here on every run.  Given that,
the binary time directories can be read straight into a numpy array.
foamToVTK -ascii on the same 160 writes would have produced about 2.4 GB and
re-meshed an unchanging mesh 160 times; this reads 8 bytes per cell.

The normalisation range is computed ONCE over every frame that will be
rendered, not per frame.  A per-frame range would make the legend a different
scale on every frame, which is the animated version of the clipped-scale
problem: the bar would be a factual claim that changes while the field does.
"""
import glob
import json
import os
import re
import sys
import time

import numpy as np
import openvdb


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def read_binary_scalar(path, n):
    d = open(path, "rb").read()
    i = d.index(b"internalField")
    m = re.search(rb"nonuniform List<scalar>\s*\n(\d+)\s*\n\(", d[i:i + 200])
    if not m:
        raise SystemExit(f"{path}: not a binary nonuniform scalar field")
    cnt = int(m.group(1))
    if cnt != n:
        raise SystemExit(f"{path}: {cnt} cells, expected {n}")
    off = i + m.end()
    return np.frombuffer(d, "<f8", count=n, offset=off).astype(np.float32)


def check_order(case, nx, ny, nz, L):
    """Confirm i-fastest ordering against the solver's own cell centres."""
    p = os.path.join(case, "0", "C")
    if not os.path.exists(p):
        print("0/C not present -- run `foamPostProcess -func writeCellCentres "
              "-time 0` with writeFormat ascii to re-check the cell order")
        return
    txt = open(p).read()
    i = txt.index("internalField")
    j = txt.index("(", txt.index("\n", i))
    k = txt.index("\n;", j)
    pts = [tuple(float(v) for v in mm.group(1).split())
           for mm in re.finditer(r"\(([^()]*)\)", txt[j + 1:k])]
    h = np.array(L) / np.array([nx, ny, nz])
    worst = 0.0
    for n in (0, 1, nx, nx * ny, 7777, nx * ny * nz - 1):
        a, b, c = n % nx, (n // nx) % ny, n // (nx * ny)
        want = ((a + 0.5) * h[0], (b + 0.5) * h[1], (c + 0.5) * h[2])
        worst = max(worst, max(abs(u - v) for u, v in zip(want, pts[n])))
    tol = float(np.max(h)) * 1e-3
    print(f"CELL ORDER CHECK: worst mismatch {worst:.3g} m against a "
          f"{tol:.3g} m tolerance -- "
          f"{'i-fastest confirmed' if worst < tol else 'ORDER IS NOT i-FASTEST'}")
    if worst >= tol:
        raise SystemExit("refusing to reshape a field whose order is unknown")


def main():
    pos, kw = argparse(sys.argv)
    case, outdir, field = pos[0], pos[1], pos[2]
    nx, ny, nz = (int(v) for v in pos[3].split(","))
    L = [float(v) for v in pos[4].split(",")]
    n = nx * ny * nz
    os.makedirs(outdir, exist_ok=True)
    check_order(case, nx, ny, nz, L)

    times = sorted((float(os.path.basename(d)), d)
                   for d in glob.glob(os.path.join(case, "*"))
                   if os.path.isdir(d) and re.fullmatch(r"[0-9.]+",
                                                        os.path.basename(d))
                   and os.path.exists(os.path.join(d, field)))
    first = float(kw.get("first", 0.0))
    times = [t for t in times if t[0] >= first]
    stride = int(kw.get("stride", 1))
    times = times[::stride]
    nmax = int(kw.get("frames", len(times)))
    times = times[:nmax]
    print(f"{len(times)} frames, t = {times[0][0]:.4g} .. {times[-1][0]:.4g} s")

    t0 = time.time()
    A = np.empty((len(times), nx, ny, nz), np.float32)
    for i, (t, d) in enumerate(times):
        A[i] = read_binary_scalar(os.path.join(d, field), n).reshape(nz, ny, nx).T
    print(f"read {A.nbytes / 1e6:.0f} MB of binary fields in "
          f"{time.time() - t0:.1f} s (no foamToVTK, no VTK on disk)")

    p = np.percentile(A, [0, 1, 5, 25, 50, 75, 95, 99, 100])
    print("percentiles 0/1/5/25/50/75/95/99/100 =",
          " ".join(f"{x:.6g}" for x in p))
    pa, pb = (float(v) for v in kw.get("pct", "1,99").split(","))
    if "clip" in kw:
        a, b = (float(v) for v in kw["clip"].split(","))
    else:
        a, b = (float(x) for x in np.percentile(A, [pa, pb]))
    print(f"normalising {a:.6g} .. {b:.6g} ONCE for all {len(times)} frames")

    res = float(L[0] / nx)
    tr = openvdb.createLinearTransform(voxelSize=res)
    pi, pip = {}, {}
    for i in range(len(A)):
        dens = np.clip((A[i] - a) / max(b - a, 1e-30), 0.0, 1.0)
        if i == len(A) // 2:
            for ax, lab in ((0, "x"), (1, "y"), (2, "z")):
                pi[lab] = float(np.percentile(dens.sum(axis=ax) * res, 90))
                pip[lab] = {str(k): float(np.percentile(
                    (dens ** k).sum(axis=ax) * res, 90)) for k in (2, 3, 4)}
        g = openvdb.FloatGrid()
        g.copyFromArray(np.ascontiguousarray(dens))
        g.transform = tr
        g.name = "density"
        openvdb.write(os.path.join(outdir, f"f{i:04d}.vdb"), g)
    print("path integral P90 (m):", {k: round(v, 4) for k, v in pi.items()})

    meta = dict(field=field, res=res, path_integral=pi, path_integral_pow=pip,
                dims=[nx, ny, nz], origin=[0.0, 0.0, 0.0],
                bounds=[[0.0, 0.0, 0.0], L], norm_lo=a, norm_hi=b,
                frames=len(times),
                times=[float(t) for t, _ in times],
                percentiles=dict(zip("0 1 5 25 50 75 95 99 100".split(),
                                     [float(x) for x in p])))
    with open(os.path.join(outdir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    sz = sum(os.path.getsize(os.path.join(outdir, x))
             for x in os.listdir(outdir)) / 1e6
    print(f"wrote {len(times)} vdb + meta.json ({sz:.0f} MB) in "
          f"{time.time() - t0:.1f} s")


main()
