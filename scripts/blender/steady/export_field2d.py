"""A 2D scalar field per time, from a single-block structured case, for the
field-only mode of blender_tracers.py (no tracers in the npz).

    python export_field2d.py <case> <out.npz> --dims nx,ny,nz --origin x,y,z
        --size Lx,Ly,Lz --field vorticity:z | T [--slice y:mid] [--t0 a]
        [--t1 b] [--centre 300] [--sign -1] [--up 4]

Reads the solver's binary time directories directly (no foamToVTK: for KH
that would be ~3 GB of text for 160 frames).  The reshape assumes blockMesh's
i-fastest order and REFUSES to run unless the case's own 0/C agrees.

--slice y:mid   a 3D case cut at the middle j-plane -> an (x, z) section
--slice z:mid   ... at the middle k-plane -> an (x, y) plan
--sign -1       KH vorticity is negative everywhere a shear layer is; the
                sequential ramp wants the magnitude of the dominant sign
--centre c      subtract c (RB: 300 K, the mean of the two walls) so a
                diverging ramp is centred on it
--up k          bilinear upsample of the CELL-CENTRED grid by k: exact
                interpolation of a structured field, so Blender's per-triangle
                attribute interpolation never sees a 13 px cell and draws
                diagonal creases across it
"""
import os
import re
import sys

import numpy as np


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def read_binary(path, n):
    d = open(path, "rb").read()
    i = d.index(b"internalField")
    m = re.search(rb"nonuniform List<(scalar|vector)>\s*\n(\d+)\s*\n\(", d[i:i + 200])
    if not m:
        raise SystemExit(f"{path}: not a binary nonuniform field")
    k = 3 if m.group(1) == b"vector" else 1
    if int(m.group(2)) != n:
        raise SystemExit(f"{path}: {m.group(2)} cells, expected {n}")
    a = np.frombuffer(d, "<f8", count=n * k, offset=i + m.end())
    return a.reshape(n, k) if k == 3 else a


def check_order(case, dims, origin, size):
    p = os.path.join(case, "0", "C")
    txt = open(p).read()
    i = txt.index("internalField")
    j = txt.index("(", txt.index("\n", i))
    k = txt.index("\n;", j)
    pts = [tuple(float(v) for v in mm.group(1).split())
           for mm in re.finditer(r"\(([^()]*)\)", txt[j + 1:k])]
    nx, ny, nz = dims
    h = np.array(size) / np.array(dims)
    worst = 0.0
    for n in sorted({0, 1, nx, min(nx * ny, len(pts) - 1), 7777 % len(pts), len(pts) - 1}):
        a, b, c = n % nx, (n // nx) % ny, n // (nx * ny)
        want = np.array(origin) + (np.array([a, b, c]) + 0.5) * h
        worst = max(worst, float(np.abs(want - np.array(pts[n])).max()))
    tol = float(h.max()) * 1e-3
    print(f"CELL ORDER CHECK: worst {worst:.3g} m vs tolerance {tol:.3g} m")
    if worst >= tol:
        raise SystemExit("refusing to reshape a field whose order is unknown")


def upsample(a, k):
    """Bilinear, cell-centred, edge-clamped: k samples per cell."""
    if k == 1:
        return a
    for ax in (0, 1):
        m = a.shape[ax]
        g = np.clip((np.arange(m * k) + 0.5) / k - 0.5, 0, m - 1)
        i0 = np.floor(g).astype(int); i1 = np.minimum(i0 + 1, m - 1)
        w = (g - i0).reshape([-1 if d == ax else 1 for d in range(a.ndim)])
        a = (1 - w) * np.take(a, i0, ax) + w * np.take(a, i1, ax)
    return a


def main():
    pos, kw = argparse(sys.argv)
    case, outp = pos
    dims = tuple(int(v) for v in kw["dims"].split(","))
    origin = tuple(float(v) for v in kw["origin"].split(","))
    size = tuple(float(v) for v in kw["size"].split(","))
    check_order(case, dims, origin, size)
    nx, ny, nz = dims
    n = nx * ny * nz
    fname, _, comp = kw["field"].partition(":")
    t0, t1 = float(kw.get("t0", 1e-30)), float(kw.get("t1", 1e30))
    times = sorted((d for d in os.listdir(case)
                    if re.fullmatch(r"[0-9.eE+-]+", d) and t0 <= float(d) <= t1),
                   key=float)
    sl = kw.get("slice")
    up = int(kw.get("up", 1))
    sign = float(kw.get("sign", 1))
    centre = float(kw.get("centre", 0))
    h = np.array(size) / np.array(dims)
    frames = []
    for t in times:
        a = read_binary(os.path.join(case, t, fname), n)
        if a.ndim == 2:
            a = a[:, "xyz".index(comp or "z")]
        a = a.reshape(nz, ny, nx)
        if sl and sl.startswith("z"):            # (x, y) plan at mid k
            f2 = a[nz // 2, :, :].T
            hx, hy, ox, oy = h[0], h[1], origin[0], origin[1]
        elif sl:                                 # (x, z) section at mid j
            f2 = a[:, ny // 2, :].T
            hx, hy, ox, oy = h[0], h[2], origin[0], origin[2]
        else:                                    # 2D case, single k
            f2 = a[0].T
            hx, hy, ox, oy = h[0], h[1], origin[0], origin[1]
        frames.append(upsample(sign * (f2 - centre), up).astype(np.float32))
    W = np.stack(frames)
    sp = np.array([hx / up, hy / up])
    org = np.array([ox, oy])
    box = np.array([ox, ox + W.shape[1] * sp[0], oy, oy + W.shape[2] * sp[1]])
    wlim = float(np.percentile(np.abs(W), float(kw.get("pct", 99.0))))
    np.savez_compressed(outp, W=W, origin=org, spacing=sp, dims=np.array(W.shape[1:]),
                        period=len(W), loop=len(W), lag=0, wlim=wlim,
                        wtrue=np.array([W.min(), W.max()]), box=box,
                        valid=np.ones(W.shape[1:], bool),
                        times=np.array([float(t) for t in times]))
    print(f"wrote {outp}: {len(W)} frames {times[0]}..{times[-1]}, grid "
          f"{W.shape[1]}x{W.shape[2]}, |f| P{kw.get('pct', 99)} = {wlim:.4g}, "
          f"range {W.min():.4g} .. {W.max():.4g}")


main()
