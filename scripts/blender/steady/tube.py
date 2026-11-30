"""Turn polylines into a tube mesh with numpy. No geometry nodes.

tube(verts, offs, radius, sides) -> (V, F, vmap)
  verts  (Nv,3) concatenated polyline vertices
  offs   (Nl+1,) start index of each line
  radius (Nv,)  per-vertex tube radius
  vmap   (Nv*sides,) index of the source polyline vertex for each ring vertex,
         so any per-vertex scalar can be expanded with scalar[vmap].
"""
import numpy as np


def _frames(p):
    """Parallel-transported orthonormal frame along one polyline."""
    t = np.zeros_like(p)
    t[1:-1] = p[2:] - p[:-2]
    t[0] = p[1] - p[0]
    t[-1] = p[-1] - p[-2]
    n = np.linalg.norm(t, axis=1, keepdims=True)
    t = t / np.maximum(n, 1e-12)
    # pick a starting normal not parallel to t[0]
    a = np.array([0.0, 0.0, 1.0])
    if abs(np.dot(a, t[0])) > 0.9:
        a = np.array([1.0, 0.0, 0.0])
    u = np.cross(t[0], a)
    u /= max(np.linalg.norm(u), 1e-12)
    U = np.empty_like(p)
    V = np.empty_like(p)
    for i in range(len(p)):
        # project previous u onto plane perpendicular to t[i] (rotation-minimising)
        u = u - t[i] * np.dot(u, t[i])
        nu = np.linalg.norm(u)
        if nu < 1e-9:
            a = np.array([0.0, 0.0, 1.0]) if abs(t[i][2]) < 0.9 else np.array([1.0, 0.0, 0.0])
            u = np.cross(t[i], a)
            nu = np.linalg.norm(u)
        u = u / nu
        U[i] = u
        V[i] = np.cross(t[i], u)
    return U, V


def tube(verts, offs, radius, sides=6):
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    ca, sa = np.cos(ang), np.sin(ang)
    Vs, Fs, vmap = [], [], []
    base = 0
    for li in range(len(offs) - 1):
        a, b = offs[li], offs[li + 1]
        if b - a < 2:
            continue
        p = verts[a:b].astype(np.float64)
        r = radius[a:b].astype(np.float64)
        U, W = _frames(p)
        ring = (p[:, None, :] +
                r[:, None, None] * (ca[None, :, None] * U[:, None, :] +
                                    sa[None, :, None] * W[:, None, :]))
        m = b - a
        Vs.append(ring.reshape(-1, 3))
        vmap.append(np.repeat(np.arange(a, b), sides))
        i = np.arange(m - 1)[:, None] * sides + base
        j = np.arange(sides)[None, :]
        j1 = (j + 1) % sides
        f = np.stack([i + j, i + j1, i + sides + j1, i + sides + j], axis=-1)
        Fs.append(f.reshape(-1, 4))
        base += m * sides
    if not Vs:
        return np.zeros((0, 3)), np.zeros((0, 4), int), np.zeros(0, int)
    return (np.concatenate(Vs), np.concatenate(Fs).astype(np.int64),
            np.concatenate(vmap))
