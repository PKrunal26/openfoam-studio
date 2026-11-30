"""damBreak3D VTK -> alpha=0.5 isosurfaces, with the temporal defects fixed.

What v1 (preprocess_surface.py) got wrong, all three measured rather than guessed:

1. Specks popping in and out.  v1 emitted every connected component marching
   cubes found, including ones a couple of cells across.  Those sit right on
   the 0.5 isolevel, so a cell whose averaged alpha wobbles across 0.5 makes a
   whole closed blob appear for one frame and vanish the next.  Counted: 1
   component at t=0.26 rising to 62 at t=0.62, 57 of them under 50 vertices.
   Fixed by labelling the grid and dropping regions below MIN_CELLS cells
   BEFORE marching cubes, so they leave no surface at all.

2. Jitter on the main body.  v1's resample() filled holes by upsampling the
   next coarser scatter and overwriting wherever finer data existed.  That
   leaves a step at every level boundary, and an upsampled coarse cell that
   averaged near 0.5 hands all 8 of its children exactly 0.5 - a plateau
   sitting on the isolevel, which marching cubes turns into a sheet that
   flips around between frames.  Fixed with a mild Gaussian (SMOOTH cells)
   after the fill: it breaks the plateaus and rounds the level steps.

3. Drops teleporting.  v1 rendered the 51 solver writes at 12 fps and let
   ffmpeg minterpolate invent the 30 fps in between.  At ~2 m/s the interface
   crosses ~5 cells per write, so block matching cannot track a drop that
   small and either ghosts it or drops it.  Fixed here: the in-between frames
   are made by blending the alpha FIELDS of two consecutive writes and running
   marching cubes on each blend.  For a translating front the 0.5 level of the
   blend lands where the front actually is, so the motion is interpolated in
   space instead of in pixels.  SUBFRAMES avoids w=0.5 exactly, because a drop
   present in one write and gone in the next averages to 0.5 there and would
   land degenerate on the isolevel.

Run with the venv interpreter (numpy + scipy + scikit-image):
  <scratch>/venv/bin/python preprocess_surface2.py <case_dir> <out_dir> [res]
"""
import glob
import os
import re
import sys

import numpy as np
from scipy import ndimage
from skimage import measure

CASE_DIR, OUT_DIR = sys.argv[1], sys.argv[2]
RES = int(sys.argv[3]) if len(sys.argv) > 3 else 128
LEVEL = 0.5
OBSTACLE = ((0.375, 0.375, 0.0), (0.625, 0.625, 0.25))

# overridable so the look can be swept without editing this file
SMOOTH = float(os.environ.get("OFS_SMOOTH", 0.75))   # Gaussian sigma, in cells
MIN_CELLS = int(os.environ.get("OFS_MIN_CELLS", 10)) # drop water regions below this
SUBFRAMES = int(os.environ.get("OFS_SUBFRAMES", 3))  # per write; 3 dodges w=0.5
FRAME_STRIDE = int(os.environ.get("OFS_STRIDE", 1))  # 1 = every write (look sweeps)

os.makedirs(OUT_DIR, exist_ok=True)
# serial foamToVTK writes VTK/case_<t>.vtk; -parallel writes
# processor<N>/VTK/processor<N>_<t>.vtk for the internal mesh and
# processor<N>_<patch>_<t>.vtk for each boundary patch, and links them all
# into VTK/.  Only the internal mesh carries the volume field, so the patch
# files have to be rejected - hence the anchored alternation.
TIME_RE = re.compile(r"^(?:case|processor[0-9]+)_([0-9]+(?:\.[0-9]+)?)\.vtk$")


def frame_paths(case_dir):
    """Times -> list of VTK files, serial (VTK/) or parallel (processor*/VTK/).

    foamToVTK -parallel writes one file per processor.  The grid build only
    scatters points, so the per-processor point clouds just concatenate and
    reconstructPar on a changing AMR mesh is never needed.
    """
    groups = {}
    pats = [os.path.join(case_dir, "VTK", "*.vtk"),
            os.path.join(case_dir, "processor*", "VTK", "*.vtk")]
    seen = set()
    for pat in pats:
        for p in glob.glob(pat):
            m = TIME_RE.match(os.path.basename(p))
            if not m:
                continue
            key = os.path.basename(p)
            if key in seen:      # VTK/ holds links to the same per-processor files
                continue
            seen.add(key)
            groups.setdefault(float(m.group(1)), []).append(p)
    return [(t, sorted(groups[t])) for t in sorted(groups)]


def read_one(path):
    with open(path) as fh:
        text = fh.read()
    head, _, tail = text.partition("POINT_DATA")
    htoks = head.split()
    i = htoks.index("POINTS")
    npts = int(htoks[i + 1])
    pts = np.array(htoks[i + 3 : i + 3 + npts * 3], dtype=np.float32).reshape(npts, 3)
    del htoks

    ttoks = tail.split()
    fields, j = {}, 0
    while j < len(ttoks) - 4:
        name, ncomp = ttoks[j], ttoks[j + 1]
        if ncomp in ("1", "3") and ttoks[j + 2] == str(npts) and ttoks[j + 3] == "float":
            n = npts * int(ncomp)
            vals = np.array(ttoks[j + 4 : j + 4 + n], dtype=np.float32)
            fields[name] = vals.reshape(npts, int(ncomp)) if ncomp == "3" else vals
            j += 4 + n
            continue
        j += 1
    return pts, fields


def read_frame(paths):
    pts, alpha, speed = [], [], []
    for p in paths:
        pt, f = read_one(p)
        pts.append(pt)
        alpha.append(f["alpha.water"])
        speed.append(np.linalg.norm(f["U"], axis=1))
    return (np.concatenate(pts), np.concatenate(alpha), np.concatenate(speed))


def scatter(pts, values, res):
    g = pts * res - 0.5
    i0 = np.floor(g).astype(np.int32)
    f = (g - i0).astype(np.float32)
    acc = np.zeros((res, res, res), dtype=np.float32)
    wgt = np.zeros((res, res, res), dtype=np.float32)
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1.0 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1.0 - f[:, 1]
            for dz in (0, 1):
                wz = f[:, 2] if dz else 1.0 - f[:, 2]
                w = wx * wy * wz
                ix = np.clip(i0[:, 0] + dx, 0, res - 1)
                iy = np.clip(i0[:, 1] + dy, 0, res - 1)
                iz = np.clip(i0[:, 2] + dz, 0, res - 1)
                np.add.at(acc, (ix, iy, iz), w * values)
                np.add.at(wgt, (ix, iy, iz), w)
    return acc, wgt


def resample(pts, values, res):
    levels, r = [], res
    while r >= 16:
        levels.append(r)
        r //= 2
    grid = None
    for r in reversed(levels):
        acc, wgt = scatter(pts, values, r)
        ok = wgt > 1e-6
        here = np.zeros_like(acc)
        here[ok] = acc[ok] / wgt[ok]
        if grid is None:
            grid = here
        else:
            up = np.repeat(np.repeat(np.repeat(grid, 2, 0), 2, 1), 2, 2)
            up[ok] = here[ok]
            grid = up
    return grid


def build_grids(paths):
    """Resampled, obstacle-masked, smoothed alpha and speed grids for one write."""
    pts, alpha, speed = read_frame(paths)
    a = resample(pts, alpha, RES)
    s = resample(pts, speed, RES)

    # the pillar is a hole in the mesh, so nothing scatters there and the
    # coarse fill would otherwise bleed water straight through it
    a[np.ix_(MX, MY, MZ)] = 0.0

    if SMOOTH > 0:
        a = ndimage.gaussian_filter(a, SMOOTH, mode="nearest")
        a[np.ix_(MX, MY, MZ)] = 0.0   # the blur must not leak into the pillar
        # the speed grid only drives the foam mix, but an unsmoothed one makes
        # the foam shimmer on a surface that is itself steady
        s = ndimage.gaussian_filter(s, SMOOTH, mode="nearest")
    return a.astype(np.float32), s.astype(np.float32)


def cull(a):
    """Zero water regions too small to be resolved data rather than threshold noise."""
    lab, n = ndimage.label(a > LEVEL)
    if n == 0:
        return a, 0
    sizes = np.bincount(lab.ravel())
    sizes[0] = 0
    kill = np.where(sizes < MIN_CELLS)[0]
    if len(kill):
        a = a.copy()
        a[np.isin(lab, kill)] = 0.0
    return a, len(kill)


def sample_grid(grid, pts):
    res = grid.shape[0]
    g = np.clip(pts * res - 0.5, 0, res - 1.001)
    i0 = np.floor(g).astype(np.int32)
    f = g - i0
    out = np.zeros(len(pts), dtype=np.float32)
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1.0 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1.0 - f[:, 1]
            for dz in (0, 1):
                wz = f[:, 2] if dz else 1.0 - f[:, 2]
                ix = np.clip(i0[:, 0] + dx, 0, res - 1)
                iy = np.clip(i0[:, 1] + dy, 0, res - 1)
                iz = np.clip(i0[:, 2] + dz, 0, res - 1)
                out += (wx * wy * wz).astype(np.float32) * grid[ix, iy, iz]
    return out


def surface(a, s, h):
    """alpha grid -> watertight triangle mesh with |U| on the vertices."""
    a, _ = cull(a)
    # a zero shell closes the surface at the tank walls, so the water comes out
    # watertight instead of ending in open edges
    ap = np.pad(a, 1, mode="constant", constant_values=0.0)
    if float(ap.max()) <= LEVEL:
        return (np.zeros((0, 3), np.float32), np.zeros((0, 3), np.int32),
                np.zeros(0, np.float32))
    verts, faces, _n, _v = measure.marching_cubes(
        ap, level=LEVEL, spacing=(h, h, h), allow_degenerate=False)
    verts = (verts - h).astype(np.float32)   # undo the pad offset
    # skimage winds its triangles so the normals point into the high-value
    # side, i.e. into the water. Cycles then treats every hit as leaving the
    # medium, so volume absorption never runs and the surface renders as a
    # pure mirror. Checked with the signed volume, which must be > 0.
    faces = faces[:, [0, 2, 1]].astype(np.int32)
    return verts, faces, sample_grid(s, np.clip(verts, 0.0, 1.0))


(ox0, oy0, oz0), (ox1, oy1, oz1) = OBSTACLE
H = 1.0 / RES
AXIS = (np.arange(RES) + 0.5) * H
MX = (AXIS >= ox0) & (AXIS <= ox1)
MY = (AXIS >= oy0) & (AXIS <= oy1)
MZ = (AXIS >= oz0) & (AXIS <= oz1)


def main():
    frames = frame_paths(CASE_DIR)[::FRAME_STRIDE]
    if not frames:
        sys.exit("no VTK frames under %s" % CASE_DIR)
    print("%d writes, %d subframes each -> %d surfaces"
          % (len(frames), SUBFRAMES, (len(frames) - 1) * SUBFRAMES + 1), flush=True)

    idx = 0
    t0, p0 = frames[0]
    a0, s0 = build_grids(p0)
    for k in range(1, len(frames)):
        t1, p1 = frames[k]
        a1, s1 = build_grids(p1)
        for j in range(SUBFRAMES):
            w = j / float(SUBFRAMES)
            a = a0 if w == 0.0 else (1.0 - w) * a0 + w * a1
            s = s0 if w == 0.0 else (1.0 - w) * s0 + w * s1
            v, f, sp = surface(a, s, H)
            t = (1.0 - w) * t0 + w * t1
            np.savez_compressed(os.path.join(OUT_DIR, "s%04d.npz" % idx),
                                t=np.float32(t), verts=v, faces=f, speed=sp)
            print("%4d t=%-6.3f w=%.2f verts=%7d tris=%7d"
                  % (idx, t, w, len(v), len(f)), flush=True)
            idx += 1
        t0, a0, s0 = t1, a1, s1
    v, f, sp = surface(a0, s0, H)
    np.savez_compressed(os.path.join(OUT_DIR, "s%04d.npz" % idx),
                        t=np.float32(t0), verts=v, faces=f, speed=sp)
    print("%4d t=%-6.3f w=1.00 verts=%7d tris=%7d (last)"
          % (idx, t0, len(v), len(f)), flush=True)


if __name__ == "__main__":
    main()
