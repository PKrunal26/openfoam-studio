"""2D scatter/resample/sample, for cases with one cell through the thickness.

grid.py does the 3D version. A 2D case run with an `empty` front-and-back pair
has a single cell in z, so the 3D pyramid there is a waste of memory and the
hole fill has nothing to fill from. This is the same idea in the plane:
trilinear becomes bilinear, the pyramid still exists because the far field of
a 200-diameter domain is coarse enough to leave gaps at any resolution a
tracer wants near the cylinder.
"""
import numpy as np


def _scatter(pts, vals, origin, spacing, dims):
    g = (pts - origin) / spacing - 0.5
    i0 = np.floor(g).astype(np.int64)
    f = (g - i0).astype(np.float32)
    nv = 1 if vals.ndim == 1 else vals.shape[1]
    acc = np.zeros((dims[0], dims[1], nv), np.float64)
    wgt = np.zeros(dims, np.float64)
    V = vals.reshape(len(vals), nv)
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1.0 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1.0 - f[:, 1]
            w = (wx * wy).astype(np.float64)
            ix = np.clip(i0[:, 0] + dx, 0, dims[0] - 1)
            iy = np.clip(i0[:, 1] + dy, 0, dims[1] - 1)
            inside = ((i0[:, 0] + dx >= 0) & (i0[:, 0] + dx < dims[0]) &
                      (i0[:, 1] + dy >= 0) & (i0[:, 1] + dy < dims[1]))
            ww = np.where(inside, w, 0.0)
            np.add.at(wgt, (ix, iy), ww)
            for c in range(nv):
                np.add.at(acc, (ix, iy, c), ww * V[:, c])
    return acc, wgt


def _hull(P):
    """2D convex hull (monotone chain). Small point sets only."""
    P = np.unique(P, axis=0)
    P = P[np.lexsort((P[:, 1], P[:, 0]))]
    def half(pts):
        out = []
        for p in pts:
            while len(out) >= 2:
                a, b = out[-2], out[-1]
                if (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0:
                    out.pop()
                else:
                    break
            out.append(p)
        return out
    return np.array(half(P)[:-1] + half(P[::-1])[:-1])


def body_mask(patch_pts, origin, spacing, dims, grow=0.0):
    """Grid cells inside a convex wall patch, from the patch geometry itself.

    The 3D pipeline marked solids by where the mesh was NOT, because the
    buildings were many and non-convex.  Here there is one convex body, and
    using its own surface is both exact and independent of how coarse the
    far-field mesh happens to be -- a coverage test at this grid spacing
    would have called 86% of the crop solid, because a graded 200-diameter
    mesh simply has fewer cells there than the render wants pixels.
    """
    H = _hull(np.asarray(patch_pts, np.float64)[:, :2])
    ix, iy = np.meshgrid(np.arange(dims[0]), np.arange(dims[1]), indexing="ij")
    X = origin[0] + (ix + 0.5) * spacing[0]
    Y = origin[1] + (iy + 0.5) * spacing[1]
    inside = np.ones(dims, bool)
    n = len(H)
    for i in range(n):
        a, b = H[i], H[(i + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]
        L = np.hypot(ex, ey) or 1.0
        side = (ex * (Y - a[1]) - ey * (X - a[0])) / L
        inside &= side >= -grow
    return inside


def _upsample(a, s, dims):
    """Bilinear upsample of a coarse level onto the fine grid.

    Nearest-neighbour (np.repeat) is what makes a coarse mesh show up as a
    lattice: it leaves plateaus whose edges are steps, and a derivative taken
    on that grid turns every step into a line.  Linear interpolation leaves a
    field that is merely smooth where the mesh is coarse, which is honest --
    there is no information there to show.
    """
    if s == 1:
        return a[:dims[0], :dims[1]]
    out = a
    for ax, n in ((0, dims[0]), (1, dims[1])):
        m = out.shape[ax]
        g = np.clip((np.arange(n) + 0.5) / s - 0.5, 0, m - 1)
        i0 = np.floor(g).astype(np.int64)
        i1 = np.minimum(i0 + 1, m - 1)
        w = (g - i0).astype(np.float32)
        sh = [1] * out.ndim
        sh[ax] = n
        w = w.reshape(sh)
        out = (1.0 - w) * np.take(out, i0, ax) + w * np.take(out, i1, ax)
    return out


def resample(pts, vals, origin, spacing, dims, levels=4, valid=None):
    """Bilinear scatter with a coarse-to-fine hole fill, clipped to `valid`."""
    nv = 1 if vals.ndim == 1 else vals.shape[1]
    out = np.zeros((dims[0], dims[1], nv), np.float32)
    filled = np.zeros(dims, bool)
    for lv in range(levels - 1, -1, -1):
        s = 1 << lv
        d = (max(1, -(-dims[0] // s)), max(1, -(-dims[1] // s)))  # ceil
        sp = spacing * s
        acc, wgt = _scatter(pts, vals, origin, sp, d)
        ok = wgt > 1e-12
        here = np.zeros_like(acc)
        here[ok] = acc[ok] / wgt[ok][:, None] if nv > 1 else acc[ok]
        if nv == 1:
            here = np.zeros_like(acc)
            here[ok, 0] = acc[ok, 0] / wgt[ok]
        up = _upsample(here, s, dims)
        sok = np.repeat(np.repeat(ok, s, 0), s, 1)[:dims[0], :dims[1]]
        need = (~filled) & sok
        if valid is not None:
            need &= valid
        out[need] = up[need]
        filled |= need
    if valid is not None:
        out[~valid] = 0.0
        filled &= valid
    return out, filled


def sample(field, origin, spacing, pts):
    """Bilinear sample of a (nx, ny, nv) field at arbitrary 2D points."""
    dims = field.shape[:2]
    g = (pts - origin) / spacing - 0.5
    i0 = np.floor(g).astype(np.int64)
    f = (g - i0).astype(np.float32)
    out = np.zeros((len(pts), field.shape[2]), np.float32)
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1.0 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1.0 - f[:, 1]
            ix = np.clip(i0[:, 0] + dx, 0, dims[0] - 1)
            iy = np.clip(i0[:, 1] + dy, 0, dims[1] - 1)
            out += ((wx * wy)[:, None] * field[ix, iy])
    return out


def box_blur(a, n=1):
    """Separable 3-tap blur, n passes. The render grid is finer than the mesh
    away from the body, so the scatter leaves visible blocks; this is what
    stops a blocky velocity field turning into a striped vorticity field."""
    for _ in range(n):
        for ax in (0, 1):
            a = (np.roll(a, 1, ax) + 2.0 * a + np.roll(a, -1, ax)) * 0.25
    return a


# --------------------------------------------------------------------------
# Exact rasterisation of the mesh itself
# --------------------------------------------------------------------------
# The scatter + pyramid above was the wrong tool once the render grid got
# finer than the mesh.  In the cylinder wake the tutorial mesh has cells
# 44-69 px wide on a 1600 px frame; the scatter left plateaus there, the
# coarse levels filled the gaps in 16-cell blocks, and the result showed
# rectangles and flat cuts that were neither the mesh nor the flow.
#
# This instead asks, for every render pixel, which mesh cell it is in and
# where inside that cell (inverse bilinear map), then interpolates the
# solver's own POINT values (foamToVTK writes them) across the cell.  The
# field is then continuous everywhere, defined everywhere the mesh is, and
# undefined exactly where the mesh is not -- the body needs no mask.

def mesh_quads(d):
    """(ncell, 4) point ids of each 2D cell's lower-z face, in ring order."""
    P = d["points"]
    zc = 0.5 * (P[:, 2].min() + P[:, 2].max())
    out = []
    for c in d["cells"]:
        c = np.asarray(c)
        q = c[P[c, 2] < zc]
        if len(q) != 4:
            raise SystemExit(f"cell with {len(q)} low-z points; not a 2D extrusion")
        out.append(q)
    Q = np.array(out)
    xy = P[Q][..., :2]
    ang = np.arctan2(xy[..., 1] - xy[..., 1].mean(1, keepdims=True),
                     xy[..., 0] - xy[..., 0].mean(1, keepdims=True))
    return np.take_along_axis(Q, np.argsort(ang, 1), 1)


def _cross(a, b):
    return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]


def mesh_raster(P2, Q, origin, spacing, dims, chunk=4000):
    """Per pixel: owning quad, and (u, v) in it.  cell = -1 outside the mesh."""
    nx, ny = dims
    cell = np.full(nx * ny, -1, np.int64)
    U = np.zeros(nx * ny, np.float64)
    V = np.zeros(nx * ny, np.float64)
    xy = P2[Q]                                     # (nq, 4, 2)
    lo = np.floor((xy.min(1) - origin) / spacing - 0.5).astype(np.int64)
    hi = np.ceil((xy.max(1) - origin) / spacing - 0.5).astype(np.int64)
    lo = np.maximum(lo, 0)
    hi = np.minimum(hi, [nx - 1, ny - 1])
    keep = np.where((hi >= lo).all(1))[0]
    for s in range(0, len(keep), chunk):
        qs = keep[s:s + chunk]
        cx = hi[qs, 0] - lo[qs, 0] + 1
        cy = hi[qs, 1] - lo[qs, 1] + 1
        n = cx * cy
        qi = np.repeat(qs, n)
        k = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)
        ix = lo[qi, 0] + k % np.repeat(cx, n)
        iy = lo[qi, 1] + k // np.repeat(cx, n)
        p = origin + (np.stack([ix, iy], 1) + 0.5) * spacing
        a, b, c, d = (xy[qi, j] for j in range(4))
        e, f, g, h = b - a, d - a, a - b + c - d, p - a
        k2 = _cross(g, f)
        k1 = _cross(e, f) + _cross(h, g)
        k0 = _cross(h, e)
        lin = np.abs(k2) < 1e-12 * np.abs(k1).max()
        disc = np.maximum(k1 * k1 - 4 * k0 * k2, 0.0)
        sq = np.sqrt(disc)
        with np.errstate(divide="ignore", invalid="ignore"):
            v1 = np.where(lin, -k0 / k1, (-k1 - sq) / (2 * k2))
            v2 = np.where(lin, v1, (-k1 + sq) / (2 * k2))
        def u_of(v):
            den = e + g * v[:, None]
            return ((h - f * v[:, None]) * den).sum(1) / np.maximum((den * den).sum(1), 1e-300)
        u1, u2 = u_of(v1), u_of(v2)
        eps = 1e-9
        ok1 = (v1 >= -eps) & (v1 <= 1 + eps) & (u1 >= -eps) & (u1 <= 1 + eps)
        ok2 = (v2 >= -eps) & (v2 <= 1 + eps) & (u2 >= -eps) & (u2 <= 1 + eps)
        u = np.where(ok1, u1, u2); v = np.where(ok1, v1, v2)
        hit = (ok1 | ok2) & (disc >= 0)
        pix = ix * ny + iy
        free = cell[pix] < 0
        sel = hit & free
        # a pixel on a shared edge is found by both cells; first one wins,
        # and both give the same value there because the map is continuous
        pix, qsel = pix[sel], qi[sel]
        first = np.unique(pix, return_index=True)[1]
        cell[pix[first]] = qsel[first]
        U[pix[first]] = np.clip(u[sel][first], 0, 1)
        V[pix[first]] = np.clip(v[sel][first], 0, 1)
    return cell.reshape(nx, ny), U.reshape(nx, ny), V.reshape(nx, ny)


def mesh_gather(vals, Q, cell, u, v):
    """Bilinear interpolation of point values through a mesh_raster lookup."""
    vals = np.asarray(vals)
    sq = vals.ndim == 1
    if sq:
        vals = vals[:, None]
    ok = cell >= 0
    c = np.where(ok, cell, 0)
    ids = Q[c]                                     # (nx, ny, 4)
    w = np.stack([(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v], -1)
    out = (vals[ids] * w[..., None]).sum(2).astype(np.float32)
    out[~ok] = 0.0
    return out[..., 0] if sq else out
