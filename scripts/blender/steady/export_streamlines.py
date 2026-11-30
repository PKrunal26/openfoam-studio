"""OpenFOAM internalMesh VTK -> streamline polylines (.npz).

usage: python export_streamlines.py <internalMesh.vtk> <out.npz> [--res 2.0]
"""
import sys, time, json
import numpy as np
import vtkio, grid as G


def main(vtk_path, out_path, res=2.0, nseed=(26, 14), max_steps=4000,
         seed_axis=0, seed_frac=0.02, ds_frac=0.5, both=False,
         seedx=None, seedbox=None, minlen=0.1, box3=None, n3=(4,4,3)):
    t0 = time.time()
    d = vtkio.read(vtk_path)
    print(vtkio.summarise(d))
    U = d["cell_data"].get("U")
    src = "cell"
    if U is None:
        U = d["point_data"]["U"]; src = "point"
    pts = vtkio.cell_centres(d) if src == "cell" else d["points"]
    print(f"read {time.time()-t0:.1f}s  samples={len(pts)}  U from {src}_data")

    lo = d["points"].min(0).astype(float)
    hi = d["points"].max(0).astype(float)
    sp = np.array([res, res, res])
    dims = np.maximum(4, np.ceil((hi - lo) / sp).astype(int) + 1)
    print(f"domain {lo} .. {hi}  grid {tuple(dims)}  voxel {res}")
    t1 = time.time()
    occ = G.occupancy(d, lo, sp, dims)
    print(f"occupancy {time.time()-t1:.1f}s  solid/outside {100*(1-occ.mean()):.1f}% of box")
    g, filled = G.resample(pts, U, lo, sp, dims, levels=4, smooth=1, valid=occ)
    print(f"resample {time.time()-t1:.1f}s  filled {filled.mean()*100:.1f}%")

    speed = np.linalg.norm(g, axis=-1)
    pc = np.percentile(speed[filled], [50, 90, 99, 100])
    print(f"speed percentiles 50/90/99/max = {pc}")
    smax = float(pc[2])

    # seed plane just downstream of the inlet face along seed_axis
    ax = seed_axis
    oth = [a for a in range(3) if a != ax]
    x0 = seedx if seedx is not None else lo[ax] + seed_frac * (hi[ax] - lo[ax])
    # keep seeds off the floor/ceiling and side walls
    def span(a, f=0.08):
        return lo[a] + f * (hi[a] - lo[a]), hi[a] - f * (hi[a] - lo[a])
    if seedbox is not None:
        a1 = np.linspace(seedbox[0], seedbox[1], nseed[0])
        a2 = np.linspace(seedbox[2], seedbox[3], nseed[1])
    else:
        a1 = np.linspace(*span(oth[0]), nseed[0])
        a2 = np.linspace(*span(oth[1], 0.02), nseed[1])
    A1, A2 = np.meshgrid(a1, a2, indexing="ij")
    seeds = np.zeros((A1.size, 3))
    seeds[:, ax] = x0
    seeds[:, oth[0]] = A1.ravel()
    seeds[:, oth[1]] = A2.ravel()

    fm = filled.astype(np.float32)[..., None]
    ds = ds_frac * res

    def integrate(seed, sign):
        p = seed.copy()
        out = [p.copy()]
        for _ in range(max_steps):
            u1 = G.sample_tri(g, lo, sp, p[None])[0]
            if not np.isfinite(u1).all():
                break
            if G.sample_tri(fm, lo, sp, p[None])[0, 0] < 0.5:
                break
            s1 = np.linalg.norm(u1)
            if s1 < 1e-3 * smax:
                break
            dt = ds / s1
            # RK4
            k1 = u1
            k2 = G.sample_tri(g, lo, sp, (p + 0.5 * dt * sign * k1)[None])[0]
            k3 = G.sample_tri(g, lo, sp, (p + 0.5 * dt * sign * k2)[None])[0]
            k4 = G.sample_tri(g, lo, sp, (p + dt * sign * k3)[None])[0]
            if not (np.isfinite(k2).all() and np.isfinite(k3).all() and np.isfinite(k4).all()):
                break
            pn = p + dt * sign * (k1 + 2 * k2 + 2 * k3 + k4) / 6.0
            if (pn < lo - sp).any() or (pn > hi + sp).any():
                break
            # test the END and the MIDPOINT of the step, not just its start:
            # an RK4 step can cut a corner, enter a solid and come out again
            probe = np.stack([pn, 0.5 * (p + pn)])
            if np.nanmin(np.nan_to_num(G.sample_tri(fm, lo, sp, probe)[:, 0],
                                       nan=0.0)) < 0.5:
                break
            p = pn
            out.append(p.copy())
        return np.array(out)

    if box3 is not None:   # a lattice of seeds inside a region of interest
        gx = np.linspace(box3[0], box3[1], n3[0])
        gy = np.linspace(box3[2], box3[3], n3[1])
        gz = np.linspace(box3[4], box3[5], n3[2])
        X, Y, Z = np.meshgrid(gx, gy, gz, indexing="ij")
        extra = np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
        print(f"wake lattice: {len(extra)} seeds, integrated both directions")
    else:
        extra = np.zeros((0, 3))

    lines = []
    t2 = time.time()
    for s in np.concatenate([seeds, extra]):
        both = any(np.allclose(s, e) for e in extra) if len(extra) else False
        if G.sample_tri(fm, lo, sp, s[None])[0, 0] < 0.5:
            continue
        fwd = integrate(s, +1.0)
        if both:
            bwd = integrate(s, -1.0)
            ln = np.concatenate([bwd[::-1][:-1], fwd]) if len(bwd) > 1 else fwd
        else:
            ln = fwd
        if len(ln) < 20:
            continue
        L = np.linalg.norm(np.diff(ln, axis=0), axis=1).sum()
        if L < minlen * (hi[ax] - lo[ax]):
            continue
        lines.append(ln.astype(np.float32))
    print(f"integrate {time.time()-t2:.1f}s  seeds={len(seeds)+len(extra)} kept={len(lines)}")

    offs = np.cumsum([0] + [len(l) for l in lines]).astype(np.int64)
    verts = np.concatenate(lines).astype(np.float32)
    spd = np.linalg.norm(G.sample_tri(g, lo, sp, verts), axis=1).astype(np.float32)
    spd = np.nan_to_num(spd)
    # per-vertex normalised arclength within its own line, and global order
    s_local = np.zeros(len(verts), np.float32)
    for i in range(len(offs) - 1):
        a, b = offs[i], offs[i + 1]
        dd = np.r_[0, np.cumsum(np.linalg.norm(np.diff(verts[a:b], axis=0), axis=1))]
        s_local[a:b] = dd / max(dd[-1], 1e-9)
    occf = G.sample_tri(occ.astype(np.float32)[..., None], lo, sp, verts)[:, 0]
    empty = np.nan_to_num(occf, nan=1.0) < 0.5
    inbox = ((verts > lo + sp).all(1) & (verts < hi - sp).all(1))
    print(f"WALL CHECK: {int((empty & inbox).sum())} of {len(verts)} integration "
          f"points land in SOLID voxels strictly inside the domain "
          f"({100.0*(empty & inbox).sum()/len(verts):.4f}%); "
          f"{int((empty & ~inbox).sum())} more are on the domain boundary "
          f"(outlet/ground, expected)")
    # the definitive test: a solid point that is NOT a line's last point means
    # the line went in one side and came out the other
    lastidx = set(int(o - 1) for o in offs[1:])
    through = [int(i) for i in np.where(empty & inbox)[0] if int(i) not in lastidx]
    print(f"WALL CHECK: {len(through)} of those are mid-line (a line that "
          f"tunnelled straight through a solid). Terminal points sit up to one "
          f"RK4 step (0.75 m) inside the wall by construction.")

    np.savez_compressed(out_path, verts=verts, offs=offs, speed=spd, s=s_local,
                        bounds=np.array([lo, hi]), smax=np.float32(smax),
                        speed_pct=pc.astype(np.float32))
    print(f"wrote {out_path}  lines={len(lines)} verts={len(verts)}  total {time.time()-t0:.1f}s")


if __name__ == "__main__":
    a = sys.argv[1:]
    kw = {}
    while "--res" in a:
        i = a.index("--res"); kw["res"] = float(a[i+1]); del a[i:i+2]
    while "--seeds" in a:
        i = a.index("--seeds"); kw["nseed"] = tuple(int(x) for x in a[i+1].split("x")); del a[i:i+2]
    while "--seedx" in a:
        i = a.index("--seedx"); kw["seedx"] = float(a[i+1]); del a[i:i+2]
    while "--seedbox" in a:
        i = a.index("--seedbox"); kw["seedbox"] = tuple(float(x) for x in a[i+1].split(",")); del a[i:i+2]
    while "--box3" in a:
        i = a.index("--box3"); kw["box3"] = tuple(float(x) for x in a[i+1].split(",")); del a[i:i+2]
    while "--n3" in a:
        i = a.index("--n3"); kw["n3"] = tuple(int(x) for x in a[i+1].split(",")); del a[i:i+2]
    while "--minlen" in a:
        i = a.index("--minlen"); kw["minlen"] = float(a[i+1]); del a[i:i+2]
    while "--axis" in a:
        i = a.index("--axis"); kw["seed_axis"] = int(a[i+1]); del a[i:i+2]
    main(a[0], a[1], **kw)
