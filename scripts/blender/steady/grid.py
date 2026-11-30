"""Scatter cell-centred OpenFOAM data onto a uniform grid. numpy only.

resample(pts, vals, origin, spacing, dims) -> (grid, filled_mask)
  trilinear scatter + weight normalisation, holes filled from a coarser
  pyramid level, then an optional separable box blur.
"""
import numpy as np


def _scatter(pts, vals, origin, spacing, dims):
    """Trilinear deposit. vals (N,C) -> (nx,ny,nz,C) plus weight (nx,ny,nz)."""
    nx, ny, nz = dims
    C = vals.shape[1]
    g = np.zeros((nx, ny, nz, C), np.float64)
    w = np.zeros((nx, ny, nz), np.float64)
    f = (pts - origin) / spacing
    i0 = np.floor(f).astype(np.int64)
    t = f - i0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                idx = i0 + (dx, dy, dz)
                ww = ((t[:, 0] if dx else 1 - t[:, 0]) *
                      (t[:, 1] if dy else 1 - t[:, 1]) *
                      (t[:, 2] if dz else 1 - t[:, 2]))
                ok = ((idx >= 0).all(1) & (idx[:, 0] < nx) &
                      (idx[:, 1] < ny) & (idx[:, 2] < nz) & (ww > 0))
                if not ok.any():
                    continue
                lin = np.ravel_multi_index(idx[ok].T, (nx, ny, nz))
                np.add.at(w.reshape(-1), lin, ww[ok])
                for c in range(C):
                    np.add.at(g.reshape(-1, C)[:, c], lin, ww[ok] * vals[ok, c])
    return g, w


def _box3(a, r=1):
    """Separable box blur, r voxels, reflecting edges."""
    for ax in range(3):
        n = a.shape[ax]
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r, r)
        b = np.pad(a, pad, mode="edge")
        acc = np.zeros_like(a)
        for k in range(2 * r + 1):
            sl = [slice(None)] * a.ndim
            sl[ax] = slice(k, k + n)
            acc += b[tuple(sl)]
        a = acc / (2 * r + 1)
    return a


def resample(pts, vals, origin, spacing, dims, levels=4, smooth=1, valid=None):
    """Returns (grid (nx,ny,nz,C) float32, filled (nx,ny,nz) bool)."""
    vals = np.atleast_2d(np.asarray(vals, np.float64))
    if vals.shape[0] != len(pts):
        vals = vals.T
    if vals.ndim == 1:
        vals = vals[:, None]
    dims = tuple(int(d) for d in dims)
    g, w = _scatter(pts, vals, origin, spacing, dims)
    filled = w > 1e-12
    out = np.zeros_like(g)
    out[filled] = g[filled] / w[filled][:, None]

    # fill holes from coarser pyramid levels
    cur_sp, cur_dims = np.asarray(spacing, float), dims
    for _ in range(levels):
        if filled.all():
            break
        cur_sp = cur_sp * 2
        cur_dims = tuple(max(2, int(np.ceil(d / 2)) + 1) for d in cur_dims)
        gc, wc = _scatter(pts, vals, origin, cur_sp, cur_dims)
        okc = wc > 1e-12
        vc = np.zeros_like(gc)
        vc[okc] = gc[okc] / wc[okc][:, None]
        # sample coarse at fine voxel centres (nearest)
        ii = np.arange(dims[0]) * spacing[0] / cur_sp[0]
        jj = np.arange(dims[1]) * spacing[1] / cur_sp[1]
        kk = np.arange(dims[2]) * spacing[2] / cur_sp[2]
        I = np.clip(np.round(ii).astype(int), 0, cur_dims[0] - 1)
        J = np.clip(np.round(jj).astype(int), 0, cur_dims[1] - 1)
        K = np.clip(np.round(kk).astype(int), 0, cur_dims[2] - 1)
        samp = vc[np.ix_(I, J, K)]
        sok = okc[np.ix_(I, J, K)]
        need = (~filled) & sok
        if valid is not None:
            need &= valid
        out[need] = samp[need]
        filled |= need
    if valid is not None:
        out[~valid] = 0.0
        filled &= valid
    if smooth:
        m = filled.astype(np.float64)
        num = _box3(out * m[..., None], smooth)
        den = _box3(m, smooth)[..., None]
        sm = np.where(den > 1e-9, num / np.maximum(den, 1e-9), 0.0)
        out = np.where(filled[..., None], sm, 0.0)
    return out.astype(np.float32), filled


def occupancy(d, origin, spacing, dims):
    """Voxels covered by at least one mesh cell, from per-cell bounding boxes.

    The fluid mesh IS the fluid domain, so anything the mesh does not cover is
    solid (a building) or outside. Conservative: a cell marks every voxel whose
    centre falls in its bbox, so solids shrink by up to half a cell.
    """
    import numpy as np
    pts = d["points"]
    nx, ny, nz = (int(x) for x in dims)
    occ = np.zeros((nx, ny, nz), bool)
    cells = d["cells"]
    # group by cell length so the bbox reduce can be vectorised
    lens = np.array([len(c) for c in cells])
    for L in np.unique(lens):
        idx = np.where(lens == L)[0]
        conn = np.stack([cells[i] for i in idx])          # (M,L)
        cp = pts[conn]                                     # (M,L,3)
        lo = cp.min(axis=1)
        hi = cp.max(axis=1)
        i0 = np.ceil((lo - origin) / spacing - 0.5).astype(np.int64)
        i1 = np.floor((hi - origin) / spacing - 0.5).astype(np.int64)
        i0 = np.maximum(i0, 0)
        i1 = np.minimum(i1, [nx - 1, ny - 1, nz - 1])
        span = i1 - i0
        ok = (span >= 0).all(1)
        i0, i1, span = i0[ok], i1[ok], span[ok]
        # most cells cover few voxels; loop over the small per-axis extents
        mx = span.max(0) + 1
        for a in range(mx[0]):
            sa = span[:, 0] >= a
            for b in range(mx[1]):
                sb = sa & (span[:, 1] >= b)
                if not sb.any():
                    continue
                for c in range(mx[2]):
                    sc = sb & (span[:, 2] >= c)
                    if not sc.any():
                        continue
                    occ[i0[sc, 0] + a, i0[sc, 1] + b, i0[sc, 2] + c] = True
    return occ


def sample_tri(grid, origin, spacing, p):
    """Trilinear sample of (nx,ny,nz,C) grid at world points p (M,3) -> (M,C).
    Out-of-range -> nan."""
    nx, ny, nz, C = grid.shape
    f = (np.asarray(p, float) - origin) / spacing
    i0 = np.floor(f).astype(np.int64)
    t = f - i0
    bad = ((i0 < 0).any(1) | (i0[:, 0] >= nx - 1) |
           (i0[:, 1] >= ny - 1) | (i0[:, 2] >= nz - 1))
    i0c = np.clip(i0, 0, [nx - 2, ny - 2, nz - 2])
    acc = np.zeros((len(f), C))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                ww = ((t[:, 0] if dx else 1 - t[:, 0]) *
                      (t[:, 1] if dy else 1 - t[:, 1]) *
                      (t[:, 2] if dz else 1 - t[:, 2]))
                acc += ww[:, None] * grid[i0c[:, 0] + dx, i0c[:, 1] + dy, i0c[:, 2] + dz]
    acc[bad] = np.nan
    return acc
