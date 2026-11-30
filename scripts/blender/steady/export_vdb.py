"""OpenFOAM internalMesh VTK -> OpenVDB volume. Run with Blender's python
(bundled `openvdb` + numpy).

usage: blender-python export_vdb.py <mesh.vtk> <out.vdb> <field> [--res R]
                                    [--grid density|both] [--clip lo,hi]
Writes a FloatGrid named `density` holding the normalised field in [0,1] and,
with --grid both, a second FloatGrid `<field>` holding the raw values, so a
shader can map physical units itself.
"""
import sys, time, json
import numpy as np
import openvdb
import vtkio, grid as G


def main(vtk_path, out_path, field, res=None, which="both", clip=None,
         pct=(1.0, 99.0), gamma=1.0):
    t0 = time.time()
    d = vtkio.read(vtk_path)
    print(vtkio.summarise(d))
    if field in d["cell_data"]:
        vals = np.asarray(d["cell_data"][field], np.float64); pts = vtkio.cell_centres(d)
    else:
        vals = np.asarray(d["point_data"][field], np.float64); pts = d["points"]
    if vals.ndim > 1:            # vector -> magnitude
        vals = np.linalg.norm(vals, axis=1)
        field = "mag" + field
    lo = d["points"].min(0).astype(float)
    hi = d["points"].max(0).astype(float)
    if res is None:
        res = float((hi - lo).max() / 200.0)
    sp = np.array([res] * 3)
    dims = np.maximum(4, np.ceil((hi - lo) / sp).astype(int) + 1)
    print(f"field={field} range={vals.min():.5g}..{vals.max():.5g}  "
          f"voxel={res:.5g}  dims={tuple(dims)}")
    occ = G.occupancy(d, lo, sp, dims)
    print(f"occupancy: solid/outside {100*(1-occ.mean()):.1f}% of box")
    g, filled = G.resample(pts, vals, lo, sp, dims, levels=4, smooth=1, valid=occ)
    g = g[..., 0]
    print(f"resample {time.time()-t0:.1f}s filled={filled.mean()*100:.1f}%")

    inside = filled
    v = g[inside]
    p = np.percentile(v, [0, 1, 5, 25, 50, 75, 95, 99, 100])
    print("percentiles 0/1/5/25/50/75/95/99/100 =",
          " ".join(f"{x:.5g}" for x in p))
    if clip is None:
        a, b = np.percentile(v, pct)
    else:
        a, b = clip
    print(f"normalising {a:.5g} .. {b:.5g}  (pct {pct})")
    dens = np.clip((g - a) / max(b - a, 1e-30), 0.0, 1.0)
    if gamma != 1.0:
        dens = dens ** gamma
    dens[~inside] = 0.0

    tr = openvdb.createLinearTransform(voxelSize=res)
    # VDB index space starts at 0; shift so the grid sits at the case origin
    grids = []
    dg = openvdb.FloatGrid()
    dg.copyFromArray(dens.astype(np.float32))
    dg.transform = tr
    dg.name = "density"
    grids.append(dg)
    if which == "both":
        rg = openvdb.FloatGrid()
        raw = g.copy(); raw[~inside] = 0.0
        rg.copyFromArray(raw.astype(np.float32))
        rg.transform = tr
        rg.name = field
        grids.append(rg)
        mg = openvdb.FloatGrid()
        mg.copyFromArray(inside.astype(np.float32))
        mg.transform = tr
        mg.name = "mask"
        grids.append(mg)
    if len(grids) == 1:
        openvdb.write(out_path, grids[0])
    else:
        openvdb.write(out_path, grids)
    # Calibration the scene script needs so nobody has to eyeball density or
    # emission: Beer-Lambert is exponential in path length, so the right
    # density depends on how much normalised field a ray actually crosses.
    pi, pip = {}, {}
    for ax, lab in ((0, "x"), (1, "y"), (2, "z")):
        pi[lab] = float(np.percentile(dens.sum(axis=ax) * res, 90))
        pip[lab] = {str(n): float(np.percentile((dens ** n).sum(axis=ax) * res, 90))
                    for n in (2, 3, 4)}
    print("path integral P90 (m):", {k: round(v, 3) for k, v in pi.items()})

    meta = dict(field=field, res=res, path_integral=pi, path_integral_pow=pip, dims=[int(x) for x in dims],
                origin=lo.tolist(), bounds=[lo.tolist(), hi.tolist()],
                norm_lo=float(a), norm_hi=float(b),
                percentiles=dict(zip("0 1 5 25 50 75 95 99 100".split(),
                                     [float(x) for x in p])))
    with open(out_path + ".json", "w") as f:
        json.dump(meta, f, indent=1)
    import os
    print(f"wrote {out_path} ({os.path.getsize(out_path)/1e6:.1f} MB) "
          f"in {time.time()-t0:.1f}s")


if __name__ == "__main__":
    a = sys.argv[1:]
    if "--" in a:
        a = a[a.index("--") + 1:]
    kw = {}
    for flag, conv in (("--res", float), ("--grid", str), ("--gamma", float)):
        while flag in a:
            i = a.index(flag); kw[flag[2:] if flag != "--grid" else "which"] = conv(a[i+1]); del a[i:i+2]
    while "--clip" in a:
        i = a.index("--clip"); kw["clip"] = tuple(float(x) for x in a[i+1].split(",")); del a[i:i+2]
    while "--pct" in a:
        i = a.index("--pct"); kw["pct"] = tuple(float(x) for x in a[i+1].split(",")); del a[i:i+2]
    main(a[0], a[1], a[2], **kw)
