import sys, glob, os
import numpy as np

def comps(nv, faces):
    """Union-find over triangle edges -> component sizes (vertex counts)."""
    p = np.arange(nv)
    def find(a):
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a
    for tri in faces:
        a = find(tri[0])
        for b in (tri[1], tri[2]):
            rb = find(b)
            if rb != a:
                p[rb] = a
    roots = np.array([find(i) for i in range(nv)])
    _, cnt = np.unique(roots, return_counts=True)
    return np.sort(cnt)[::-1], roots

def volume(verts, faces):
    a = verts[faces[:, 0]]; b = verts[faces[:, 1]]; c = verts[faces[:, 2]]
    return float(np.sum(np.einsum("ij,ij->i", a, np.cross(b, c))) / 6.0)

d = sys.argv[1]
files = sorted(glob.glob(os.path.join(d, "*.npz")))
print(f"{'t':>6} {'verts':>7} {'tris':>7} {'vol':>9} {'ncomp':>6} {'big%':>6} {'small(<50v)':>11}")
prev = None
for f in files:
    z = np.load(f)
    v = z["verts"]; fc = z["faces"]
    sizes, _ = comps(len(v), fc)
    small = int(np.sum(sizes < 50))
    vol = volume(v, fc)
    t = float(z["t"])
    dv = "" if prev is None else f" dvol={100*(vol-prev)/max(prev,1e-9):+6.2f}%"
    print(f"{t:6.2f} {len(v):7d} {len(fc):7d} {vol:9.5f} {len(sizes):6d} {100*sizes[0]/len(v):5.1f}% {small:11d}{dv}")
    prev = vol
