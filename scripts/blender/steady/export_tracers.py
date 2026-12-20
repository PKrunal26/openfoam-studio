"""Advect massless tracers through an unsteady 2D field and emit comet tails.

    blender -b --factory-startup --python export_tracers.py -- \
        <vtk_dir> <out.npz> [--box x0,x1,y0,y1] [--nx 480] [--period 30]
        [--loop 180] [--n 1200] [--tail 14] [--sub 4] [--fade 10]

Runs inside Blender only because that is where numpy lives.

Why the loop is exactly seamless
--------------------------------
The solver field is periodic with the shedding period, written as `period`
frames.  Tracers are not periodic by themselves: they translate downstream and
leave.  They are made periodic by construction instead --

  * every tracer k has a fixed seed point s_k and a fixed birth phase b_k,
  * it lives exactly `loop` frames, where `loop` is a whole number of field
    periods,
  * at age 0 it is placed at s_k again.

Frame f and frame f+loop then see the same set of tracers at the same ages in
the same field, so they are identical images and the clip loops with no seam.
The simulation is run for 2*loop frames and the second half is written, so
every tracer in the output has been through at least one full life.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import grid2 as G2
import vtkio


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def vtk_frames(d):
    """foamToVTK writes <name>_<index>.vtk; sort by the trailing index."""
    out = []
    for f in os.listdir(d):
        if not f.endswith(".vtk"):
            continue
        stem = f[:-4]
        if "_" not in stem:
            continue
        try:
            n = float(stem.rsplit("_", 1)[1])
        except ValueError:
            continue
        out.append((n, os.path.join(d, f)))
    return [p for _, p in sorted(out)]


def main():
    pos, kw = argparse(sys.argv)
    vdir, outp = pos[0], pos[1]
    nx = int(kw.get("nx", 480))
    period = int(kw.get("period", 30))
    loop = int(kw.get("loop", 180))
    npart = int(kw.get("n", 1200))
    tail = int(kw.get("tail", 14))
    sub = int(kw.get("sub", 4))
    fade = int(kw.get("fade", 10))
    assert loop % period == 0, "loop must be a whole number of field periods"

    files = vtk_frames(vdir)[:period]
    assert len(files) == period, f"{len(files)} vtk writes, need {period}"

    # ---- grid -------------------------------------------------------------
    d0 = vtkio.read(files[0])
    cc = vtkio.cell_centres(d0)[:, :2]
    if "box" in kw:
        x0, x1, y0, y1 = (float(v) for v in kw["box"].split(","))
    else:
        x0, y0 = cc.min(0); x1, y1 = cc.max(0)
    origin = np.array([x0, y0], np.float64)
    h = (x1 - x0) / nx
    ny = max(2, int(round((y1 - y0) / h)))
    spacing = np.array([h, h], np.float64)
    dims = (nx, ny)
    print(f"grid {nx}x{ny}  h={h:.6g}  box=({x0:.4g},{y0:.4g})-({x1:.4g},{y1:.4g})")

    # Exact rasterisation of the mesh (grid2.mesh_raster): every pixel takes
    # the solver's point values interpolated inside its own cell.  The body
    # is wherever there is no cell, so it needs no separate mask.
    Q = G2.mesh_quads(d0)
    cellmap, cu, cv = G2.mesh_raster(d0["points"][:, :2], Q, origin, spacing, dims)
    valid = cellmap >= 0
    print(f"mesh raster: {100 * valid.mean():.2f}% of the box is fluid; "
          f"{len(Q)} cells, median {np.median((lambda b: b[b > 0])(np.bincount(cellmap[valid].ravel()))):.0f} grid px per visible cell")

    U = np.zeros((period, nx, ny, 2), np.float32)
    W = np.zeros((period, nx, ny), np.float32)
    for i, f in enumerate(files):
        d = vtkio.read(f)
        pd = d["point_data"]
        if "vorticity" not in pd:
            raise SystemExit("run `foamPostProcess -func vorticity` first")
        U[i] = G2.mesh_gather(np.asarray(pd["U"])[:, :2], Q, cellmap, cu, cv)
        W[i] = G2.mesh_gather(np.asarray(pd["vorticity"])[:, 2], Q, cellmap, cu, cv)
        print(f"  {os.path.basename(f):<28} |U|max {np.linalg.norm(U[i], axis=2).max():.3f}"
              f"  |w|max {np.abs(W[i]).max():.4g}", flush=True)

    # ---- tracers ----------------------------------------------------------
    rng = np.random.default_rng(7)
    sx = float(kw.get("seedx", x0 + 0.02 * (x1 - x0)))
    sy0, sy1 = (float(v) for v in
                kw.get("seedy", f"{y0 + 0.08 * (y1 - y0)},{y1 - 0.08 * (y1 - y0)}").split(","))
    # Uniform seeding across the inlet span fills the free stream with a
    # carpet of identical dashes that competes with the wake.  Bias the
    # seeds towards the centreline so density follows where the physics is.
    # Where the seeds go decides where the eye goes.  `core` of them start
    # within +-coresig of the centreline -- the streamlines that pass through
    # the cylinder's shear layers and end up IN the wake -- and the rest are
    # spread thin across the span so the free stream still reads as moving.
    core = float(kw.get("core", 0.7))
    sig = float(kw.get("coresig", 0.0007))
    nc = int(round(core * npart))
    mid = 0.5 * (sy0 + sy1)
    ys = np.concatenate([np.clip(mid + rng.normal(0, sig, nc), sy0, sy1),
                         rng.uniform(sy0, sy1, npart - nc)])
    rng.shuffle(ys)
    seed = np.stack([np.full(npart, sx) + rng.normal(0, 0.3 * h, npart),
                     ys], 1).astype(np.float64)
    birth = (np.arange(npart) * loop // npart) % loop          # evenly staggered

    dtf = float(kw["dt"])                     # seconds per output frame
    pos_xy = seed.copy()
    age = np.zeros(npart, np.int64)
    hist = np.repeat(seed[None], tail, 0)     # (tail, npart, 2), newest last
    alive = np.zeros(npart, bool)

    recX = np.zeros((loop, npart, tail, 2), np.float32)
    recS = np.zeros((loop, npart), np.float32)
    recA = np.zeros((loop, npart), np.float32)   # opacity
    recW = np.zeros((loop, npart, tail), np.float16)  # |w| at each tail point

    def velocity(p, tau):
        """Field at fractional frame tau, wrapped into the stored period."""
        i0 = int(np.floor(tau)) % period
        i1 = (i0 + 1) % period
        w = float(tau - np.floor(tau))
        v0 = G2.sample(U[i0], origin, spacing, p)
        v1 = G2.sample(U[i1], origin, spacing, p)
        return (1.0 - w) * v0 + w * v1

    seam = None
    for f in range(2 * loop + 1):   # one extra frame, to measure the seam
        born = (f % loop) == (birth % loop)
        newly = born & ((f // loop > 0) | (f >= birth))
        if newly.any():
            pos_xy[newly] = seed[newly]
            age[newly] = 0
            hist[:, newly] = seed[newly]
            alive[newly] = True
        # RK2 with `sub` substeps across one output frame
        for k in range(sub):
            tau = f + k / sub
            dt = dtf / sub
            v1 = velocity(pos_xy, tau)
            mid = pos_xy + 0.5 * dt * v1
            v2 = velocity(mid, tau + 0.5 / sub)
            pos_xy = pos_xy + dt * v2
        np.clip(pos_xy, [x0, y0], [x1, y1], out=pos_xy)
        hist = np.concatenate([hist[1:], pos_xy[None]], 0)
        spd = np.linalg.norm(velocity(pos_xy, f + 1.0), axis=1)
        # fade in off the seed line and out at the end of life, so nothing
        # appears or vanishes as a hard pop
        a = np.clip(age / max(1, fade), 0, 1) * \
            np.clip((loop - age) / max(1, fade), 0, 1)
        a = np.where(alive, a, 0.0)
        if f == 2 * loop:
            # this frame SHOULD be identical to the first recorded one; it is
            # the loop seam, and it is measured rather than asserted
            seam = float(np.abs(hist.transpose(1, 0, 2) - recX[0]).max())
        elif f >= loop:
            g = f - loop
            recX[g] = hist.transpose(1, 0, 2)
            recS[g] = spd
            recA[g] = a
            # NB hist now holds positions at time f+1 (RK2 ran across the
            # frame), so the field that goes with recorded frame g is
            # W[(g+1) % period].  The first version drew it over W[g]: the
            # tracers were 12 degrees of shedding phase ahead of the vortices.
            # vorticity magnitude under every tail point, at this frame's
            # field: the comet's brightness is the field it is sitting in
            Wf = W[(f + 1) % period][..., None]   # hist is at time f+1
            recW[g] = np.abs(G2.sample(Wf, origin, spacing,
                                       hist.reshape(-1, 2))[:, 0]).reshape(tail, npart).T
        age += 1
        age[age >= loop] = 0
        if (f + 1) % 60 == 0:
            print(f"  advected {f + 1}/{2 * loop} frames", flush=True)

    span = float(max(x1 - x0, y1 - y0))
    print(f"LOOP SEAM: max tracer displacement between frame 0 and the frame "
          f"that follows frame {loop - 1} = {seam:.3g} m "
          f"({100 * seam / span:.4f}% of the frame width). "
          f"Zero means the clip loops with no jump.")

    # symmetric range for a diverging ramp, clipped at P99 of |w| because a
    # thin shear layer on the cylinder surface runs an order of magnitude
    # above the wake. The true extremes travel with the file so the legend
    # can declare the clipping.
    wlim = float(np.percentile(np.abs(W[:, valid]), 99.0))
    wtrue = (float(W.min()), float(W.max()))
    np.savez_compressed(outp, X=recX, S=recS, A=recA, PW=recW, W=W, valid=valid,
                        origin=origin, spacing=spacing, dims=np.array(dims),
                        period=period, loop=loop, lag=1, wlim=wlim, wtrue=np.array(wtrue), dt=dtf,
                        box=np.array([x0, x1, y0, y1]))
    print(f"wrote {outp}: {loop} frames x {npart} tracers x {tail} tail points, "
          f"|w| P99 = {wlim:.4g} 1/s, true range {wtrue[0]:.4g} .. {wtrue[1]:.4g}")


main()
