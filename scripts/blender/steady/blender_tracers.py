"""Particle tracers over a vorticity field, for a 2D case.

    blender -b --factory-startup --python blender_tracers.py -- \
        <tracers.npz> <out.png> [--frames N] [--res 1280x800] [--engine eevee]
        [--radius 0.00006] [--emit 9] [--wclip 0.6] [--samples 48]

Presentation choice for a 2D case: a flat emissive plane carrying vorticity,
seen square on through a long lens, with the tracers as comets a hair in front
of it.  The alternative -- extruding the slab and lighting it in 3D -- adds a
reading of depth the data does not have, and tilts the one image in fluid
dynamics that everybody already recognises off its familiar axis.

Only the vorticity carries a legend.  The comets are deliberately uncoloured:
two colour scales in one frame compete, and the comets are there to show that
the field is moving, which is not a quantity.
"""
import os
import sys

import numpy as np
import bpy
import mathutils as mu

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blib
import tube as TU


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def field_plane(W0, origin, spacing, z, wlim):
    """nx*ny vertex grid at the cell centres, vorticity as a vertex attribute."""
    nx, ny = W0.shape
    ix, iy = np.meshgrid(np.arange(nx), np.arange(ny), indexing="ij")
    V = np.stack([origin[0] + (ix + 0.5) * spacing[0],
                  origin[1] + (iy + 0.5) * spacing[1],
                  np.full(ix.shape, z)], -1).reshape(-1, 3)
    i = np.arange(nx - 1)[:, None] * ny + np.arange(ny - 1)[None, :]
    F = np.stack([i, i + ny, i + ny + 1, i + 1], -1).reshape(-1, 4)
    ob = blib.mesh_from_arrays("Vorticity", V, F,
                               {"w": ("POINT", np.zeros(len(V), np.float32))})
    return ob


def set_attr(ob, name, values):
    ob.data.attributes[name].data.foreach_set("value",
                                              np.ascontiguousarray(values, np.float32))
    ob.data.update()


def comets(X, A, radius, tailpow=1.6, PW=None, wref=1.0, gmin=0.12, gam=0.8):
    """(npart, tail, 2) tail histories -> one tube mesh with a 'glow' attribute."""
    npart, tail, _ = X.shape
    P = np.zeros((npart, tail, 3), np.float32)
    P[..., :2] = X
    # a tracer newly placed at its seed has every tail point on top of the
    # next, and the rotation-minimising frame divides by the segment length.
    # Spread coincident points along +x by a hair so the frame stays finite;
    # those vertices are invisible anyway (glow 0 at age 0).
    d = np.linalg.norm(np.diff(P, axis=1), axis=2)
    bad = d < 1e-12
    if bad.any():
        k = np.arange(tail, dtype=np.float32)[None, :] * 1e-9
        rows = bad.any(axis=1)
        P[rows, :, 0] += k[0]
    k = np.arange(tail, dtype=np.float32) / max(1, tail - 1)   # 0 oldest, 1 head
    rad = (radius * (0.08 + 0.92 * k ** tailpow))[None, :].repeat(npart, 0)
    glow = A[:, None] * k[None, :] ** 2.2
    if PW is not None:
        # a comet is as bright as the vorticity it is sitting in: dim in the
        # free stream, lit inside the vortices -- the eye goes where the
        # physics is, and the brightness is a reading of the field, not decor
        glow = glow * (gmin + (1 - gmin) * np.clip(PW.astype(np.float32) / wref, 0, 1) ** gam)
    glow = glow.astype(np.float32)
    keep = A > 1e-4
    P, rad, glow = P[keep], rad[keep], glow[keep]
    n = len(P)
    if n == 0:
        return np.zeros((0, 3), np.float32), np.zeros((0, 4), np.int32), \
               np.zeros(0, np.float32)
    offs = np.arange(n + 1, dtype=np.int64) * tail
    V, F, vmap = TU.tube(P.reshape(-1, 3), offs, rad.ravel(), sides=4)
    return V, F, glow.ravel()[vmap]



def _catmull(P, s):
    """(n, t, 2) polylines -> (n, (t-1)*s+1, 2) Catmull-Rom, ends clamped."""
    n, tl, _ = P.shape
    Q = np.concatenate([P[:, :1], P, P[:, -1:]], 1)
    out = []
    for i in range(tl - 1):
        p0, p1, p2, p3 = Q[:, i], Q[:, i + 1], Q[:, i + 2], Q[:, i + 3]
        for k in range(s):
            u = k / s
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * u +
                              (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3))
    out.append(P[:, -1])
    return np.stack(out, 1)


def crowding(X, A, r, ntail, win=11, amin=0.3):
    """Per frame, per particle: 0 if this trail runs on top of a kept one.

    Trails swept onto the same streamline overlap into a smear.  Greedy:
    lower index wins; a trail is dropped when its head AND its midpoint are
    both within r of a kept trail's.  Then box-smoothed over `win` frames
    CYCLICALLY -- X is exactly periodic over the loop, so the smoothing is
    too, and the seam stays a seam of zero."""
    nf, npart = A.shape
    keep = np.ones((nf, npart), np.float32)
    mid = ntail // 2
    for f in range(nf):
        vis = np.where(A[f] > amin)[0]
        H = X[f][vis, -1]; M = X[f][vis, -1 - mid]
        dh = np.linalg.norm(H[:, None] - H[None], axis=2)
        dm = np.linalg.norm(M[:, None] - M[None], axis=2)
        close = (dh < r) & (dm < r)
        kept = []
        for a in range(len(vis)):
            if any(close[a, b] for b in kept):
                keep[f, vis[a]] = 0.0
            else:
                kept.append(a)
    k = np.ones(win, np.float32) / win
    pad = np.concatenate([keep[-(win // 2):], keep, keep[:win // 2]], 0)
    sm = np.stack([np.convolve(pad[:, j], k, mode="valid") for j in range(npart)], 1)
    return sm[:nf]


def streaks(X, A, PW, wref, hw, gmin=0.08, gam=0.8, sub=4, tip=0.12):
    """Camera-facing ribbons that taper to a point at the head.

    Width: zero at the tail, widest just behind the head, a point at the
    tip (the last `tip` of the arc).  Brightness rides the same parameter:
    faint tail, brightest near the head.  `across` (-1..1) lets the shader
    give each ribbon a soft core instead of a hard edge."""
    keep = A > 1e-3
    X, A = X[keep], A[keep]
    PW = PW[keep] if PW is not None else None
    n, tl, _ = X.shape
    if n == 0:
        return np.zeros((0, 3), np.float32), np.zeros((0, 4), np.int32), {}
    S = _catmull(X.astype(np.float64), sub)                     # (n, m, 2)
    m = S.shape[1]
    seg = np.linalg.norm(np.diff(S, axis=1), axis=2)
    arc = np.concatenate([np.zeros((n, 1)), np.cumsum(seg, 1)], 1)
    u = arc / np.maximum(arc[:, -1:], 1e-30)                    # 0 tail .. 1 head
    T = np.gradient(S, axis=1)
    T /= np.maximum(np.linalg.norm(T, axis=2, keepdims=True), 1e-30)
    N = np.stack([-T[..., 1], T[..., 0]], -1)
    w = hw * u ** 0.9 * np.clip((1 - u) / tip, 0, 1) ** 0.6     # point at both ends
    br = u ** 1.6                                               # faint tail, bright head
    if PW is not None:
        pw = np.stack([np.interp(np.linspace(0, tl - 1, m), np.arange(tl), PW[i].astype(np.float64))
                       for i in range(n)])
        br = br * (gmin + (1 - gmin) * np.clip(pw / wref, 0, 1) ** gam)
    br = br * A[:, None]
    L = S + N * w[..., None]; R = S - N * w[..., None]
    V = np.zeros((n, m, 2, 3), np.float32)
    V[:, :, 0, :2] = L; V[:, :, 1, :2] = R
    base = (np.arange(n)[:, None] * m + np.arange(m - 1)[None]) * 2
    F = np.stack([base, base + 2, base + 3, base + 1], -1).reshape(-1, 4)
    glow = np.repeat(br.reshape(-1), 2).astype(np.float32)
    across = np.tile(np.array([1.0, -1.0], np.float32), n * m)
    return V.reshape(-1, 3), F.astype(np.int32), {"glow": ("POINT", glow),
                                                  "across": ("POINT", across)}

def main():
    pos, kw = argparse(sys.argv)
    npz, png = pos[0], pos[1]
    d = np.load(npz)
    W = d["W"]
    # field-only npz (export_field2d.py) carries no tracers
    X = d["X"] if ("X" in d.files and kw.get("tracers", "1") != "0") else None
    A = d["A"] if "A" in d.files else None
    seq = kw.get("seq", "0") != "0"   # sequential 0..wlim instead of +-wlim
    origin, spacing = d["origin"], d["spacing"]
    loop, period = int(d["loop"]), int(d["period"])
    lag = int(d["lag"]) if "lag" in d.files else 0
    PW = d["PW"] if "PW" in d.files else None
    x0, x1, y0, y1 = d["box"]
    wlim = float(d["wlim"]) * float(kw.get("wclip", 1.0))

    rx, ry = (int(v) for v in kw.get("res", "1280x800").split("x"))
    blib.clear_scene()
    blib.setup_render(engine=kw.get("engine", "eevee"),
                      samples=int(kw.get("samples", 48)), res=(rx, ry),
                      view_transform="Standard", max_bounces=2)
    if blib.is_eevee():
        # nothing in this scene is lit: plane, comets and legend are all
        # emission, so the shadow pass is pure cost
        bpy.context.scene.eevee.use_shadows = False
    blib.world_flat((0.006, 0.006, 0.008), 1.0)

    span = max(x1 - x0, y1 - y0)
    zp, zt = 0.0, 0.004 * span

    # ---- vorticity plane --------------------------------------------------
    plane = field_plane(W[0], origin, spacing, zp, wlim)
    m = bpy.data.materials.new("Vort")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = "w"
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.0 if seq else -wlim
    mr.inputs["From Max"].default_value = +wlim
    # a diverging ramp whose centre is WHITE turns a mostly-irrotational
    # field into a white page; this one is dark at zero, so the vorticity
    # glows out of the background instead of filling it
    ramp = {"vort": blib.VORT, "icefire": blib.ICEFIRE, "inferno": blib.INFERNO,
            "magma": blib.MAGMA, "coolwarm": blib.COOLWARM}[kw.get("ramp", "vort")]
    rp = blib.ramp_nodes(nt, ramp)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = float(kw.get("wemit", 0.5))
    nt.links.new(at.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], rp.inputs["Fac"])
    nt.links.new(rp.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    plane.data.materials.append(m)
    # optional second field (same ramp, same range): a second view of the
    # same flow, e.g. a plan under a side section.  --offset2 places it.
    plane2 = W2 = None
    if "npz2" in kw:
        d2 = np.load(kw["npz2"])
        W2 = d2["W"]
        assert len(W2) == len(W), "the two views must share their frames"
        ox2, oy2 = (float(v) for v in kw.get("offset2", "0,0").split(","))
        plane2 = field_plane(W2[0], d2["origin"] + np.array([ox2, oy2]),
                             d2["spacing"], zp, wlim)
        plane2.data.materials.append(m)

    # ---- the body ---------------------------------------------------------
    # The disc is the wall patch itself, so it covers exactly the hole the
    # mesh leaves (a 64-gon of the nominal diameter left a dotted rim of
    # background between the two polygons).  Lit as a solid: dim fill, a rim
    # band brightest on the upper-left, so it reads as the body and not a hole.
    if "nobody" in kw:
        H = None
    elif "body" in kw:
        import vtkio, grid2 as G2
        H = G2._hull(vtkio.read(kw["body"])["points"][:, :2])
    else:
        D = float(kw.get("diameter", 0.001))
        th_ = np.linspace(0, 2 * np.pi, 128, endpoint=False)
        H = 0.5 * D * np.stack([np.cos(th_), np.sin(th_)], 1)
    if H is not None:
        cc = H.mean(0); M = len(H)
        band = float(kw.get("rimband", 0.07))
        ang = np.arctan2(H[:, 1] - cc[1], H[:, 0] - cc[0])
        Lr = 0.5 + 0.5 * np.cos(ang - np.deg2rad(135.0))
        inner = cc + (H - cc) * (1 - band)
        Vc = np.zeros((1 + 2 * M, 3), np.float32)
        Vc[0, :2] = cc; Vc[1:M + 1, :2] = inner; Vc[M + 1:, :2] = H
        Vc[:, 2] = zt * 0.5
        i = np.arange(M); j = (i + 1) % M
        Fc = [(0, 1 + a_, 1 + b_) for a_, b_ in zip(i, j)] + \
             [(1 + a_, M + 1 + a_, M + 1 + b_, 1 + b_) for a_, b_ in zip(i, j)]
        lum = np.concatenate([[0.05], 0.05 + 0.10 * Lr, 0.16 + 0.62 * Lr ** 1.5]).astype(np.float32)
        cyl = blib.mesh_from_polys("Cylinder", Vc, Fc, {"lum": ("POINT", lum)})
        mc = bpy.data.materials.new("Body")
        mc.use_nodes = True
        ntc = mc.node_tree; ntc.nodes.clear()
        oc = ntc.nodes.new("ShaderNodeOutputMaterial")
        ec = ntc.nodes.new("ShaderNodeEmission")
        al = ntc.nodes.new("ShaderNodeAttribute"); al.attribute_name = "lum"
        mul = ntc.nodes.new("ShaderNodeVectorMath"); mul.operation = "SCALE"
        mul.inputs[0].default_value = (0.86, 0.89, 0.95)
        ntc.links.new(al.outputs["Fac"], mul.inputs["Scale"])
        ntc.links.new(mul.outputs["Vector"], ec.inputs["Color"])
        ec.inputs["Strength"].default_value = 1.0
        ntc.links.new(ec.outputs["Emission"], oc.inputs["Surface"])
        cyl.data.materials.append(mc)

    # ---- streak material: ADDITIVE, soft core, warm-neutral -----------------
    # Transparent(white) + Emission adds light to what is behind instead of
    # replacing it, so a streak over a vortex tints it and an overlap glows.
    # Peak emission is capped below display white (--emit, default 0.75):
    # at strength 6 every streak clipped to #FFFFFF, which is why the
    # |w|-brightness of round 4 read as uniform.
    mt = bpy.data.materials.new("Streak")
    mt.use_nodes = True
    ntt = mt.node_tree; ntt.nodes.clear()
    ot = ntt.nodes.new("ShaderNodeOutputMaterial")
    gat = ntt.nodes.new("ShaderNodeAttribute"); gat.attribute_name = "glow"
    acr = ntt.nodes.new("ShaderNodeAttribute"); acr.attribute_name = "across"
    ab = ntt.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"
    om = ntt.nodes.new("ShaderNodeMath"); om.operation = "SUBTRACT"; om.inputs[0].default_value = 1.0
    pw_ = ntt.nodes.new("ShaderNodeMath"); pw_.operation = "POWER"; pw_.inputs[1].default_value = float(kw.get("soft", 1.6))
    mu1 = ntt.nodes.new("ShaderNodeMath"); mu1.operation = "MULTIPLY"
    mu2 = ntt.nodes.new("ShaderNodeMath"); mu2.operation = "MULTIPLY"
    mu2.inputs[1].default_value = float(kw.get("emit", 0.75))
    et = ntt.nodes.new("ShaderNodeEmission")
    et.inputs["Color"].default_value = (1.0, 0.93, 0.82, 1)
    tr = ntt.nodes.new("ShaderNodeBsdfTransparent")
    ad = ntt.nodes.new("ShaderNodeAddShader")
    L_ = ntt.links.new
    L_(acr.outputs["Fac"], ab.inputs[0]); L_(ab.outputs[0], om.inputs[1])
    L_(om.outputs[0], pw_.inputs[0]); L_(pw_.outputs[0], mu1.inputs[0])
    L_(gat.outputs["Fac"], mu1.inputs[1]); L_(mu1.outputs[0], mu2.inputs[0])
    L_(mu2.outputs[0], et.inputs["Strength"])
    L_(tr.outputs["BSDF"], ad.inputs[0]); L_(et.outputs["Emission"], ad.inputs[1])
    L_(ad.outputs["Shader"], ot.inputs["Surface"])

    # ---- camera: long lens, square on, so the plane reads as a plane ------
    # the data box is wider than the view box: tracers are seeded outside
    # the frame so nothing is seen appearing out of nothing at the edge
    vx0, vx1, vy0, vy1 = ((float(v) for v in kw["view"].split(","))
                          if "view" in kw else (x0, x1, y0, y1))
    # LETTERBOX: the bottom `band` of the frame is reserved for the legend.
    # The view box is fitted to the region ABOVE the band, and the band is
    # covered by an opaque strip, so the legend plate never sits over data:
    # the field shown is smaller, none of it is hidden.
    band = float(kw.get("band", 0.0))
    pad = float(kw.get("pad", 1.02))
    half = 0.5 * max(vx1 - vx0, (vy1 - vy0) / (1.0 - band) * rx / ry) * pad
    hh = half * ry / rx                                   # frame half-height
    cy = 0.5 * (vy0 + vy1) + hh * (1.0 - band) - hh if band > 0 else 0.5 * (vy0 + vy1)
    ctr = mu.Vector((0.5 * (vx0 + vx1), cy, 0.0))
    focal = float(kw.get("focal", 180.0))
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = focal
    dist = half / np.tan(0.5 * cam.data.angle)
    cam.location = ctr + mu.Vector((0, 0, dist))
    cam.rotation_euler = (0, 0, 0)
    # this case is 19 mm across, so the camera sits 0.1 m away and Blender's
    # default 0.1 m near clip puts the whole scene behind the lens
    cam.data.clip_start = dist * 1e-3
    cam.data.clip_end = dist * 10.0
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    if band > 0:
        # opaque strip over the band, in camera space just behind the legend
        dl = dist * 0.05
        hw, hhl = half * 0.05 / pad * pad, hh * 0.05
        hw *= 1.01
        z = -dl * 1.004
        sm = bpy.data.meshes.new("Band")
        sm.from_pydata([(-hw, -hhl * 1.01, z), (hw, -hhl * 1.01, z),
                        (hw, -hhl + 2 * hhl * band, z), (-hw, -hhl + 2 * hhl * band, z)],
                       [], [(0, 1, 2, 3)])
        so = bpy.data.objects.new("Band", sm)
        bpy.context.collection.objects.link(so)
        so.parent = cam
        so.matrix_parent_inverse.identity()
        # the band IS the legend plate: full width, the plate's own colour,
        # so there is no rectangle-in-a-strip with a colour step at its edge
        bm, _, _ = blib._emit_mat("BandMat", blib._LEGEND_BG)
        so.data.materials.append(bm)

    # thin outlines round each field plane: an edge that stops the panel
    # dissolving into the background (--outline 1)
    if kw.get("outline", "0") != "0":
        lw = float(kw.get("outlinepx", 1.5)) * 2 * half / rx
        boxes = [(x0, x1, y0, y1)]
        if plane2 is not None:
            b2 = d2["box"]; boxes.append((b2[0] + ox2, b2[1] + ox2, b2[2] + oy2, b2[3] + oy2))
        om, _, _ = blib._emit_mat("OutlineMat", (0.30, 0.32, 0.36))
        for (a0, a1, b0, b1) in boxes:
            V, F = [], []
            for (p0, p1, q0, q1) in ((a0 - lw, a1 + lw, b1, b1 + lw), (a0 - lw, a1 + lw, b0 - lw, b0),
                                     (a0 - lw, a0, b0, b1), (a1, a1 + lw, b0, b1)):
                k = len(V)
                V += [(p0, q0, zt), (p1, q0, zt), (p1, q1, zt), (p0, q1, zt)]
                F.append((k, k + 1, k + 2, k + 3))
            me = bpy.data.meshes.new("Outline"); me.from_pydata(V, [], F)
            ob_ = bpy.data.objects.new("Outline", me)
            bpy.context.collection.objects.link(ob_)
            ob_.data.materials.append(om)

    wlo, whi = (float(v) for v in d["wtrue"])
    # the legend is camera-parented at a fixed distance; this scene is
    # 19 mm wide, so the default 1 m sits outside the camera's clip range and
    # the bar silently disappears
    vlo = 0.0 if seq else -wlim
    blib.legend(cam, ramp, vlo, +wlim,
                kw.get("label", "omega_z"), unit=kw.get("units", "1/s"),
                sub=kw.get("sub", ""), fmt=kw.get("fmt", "{:+.0f}"),
                dist=dist * 0.05,
                clip=(wlo < vlo - 1e-9 * wlim, whi > wlim + 1e-9 * wlim),
                true_range=(wlo, whi), headline=kw.get("headline", ""),
                **({"margin": (0.04, 0.09), "text_h": 0.022, "plate": False}
                   if band > 0 else {}))

    # panel labels: "x,y,text;x,y,text" in WORLD coordinates, projected to
    # the legend's camera-space depth so they share its font scale and plate
    # rules (they sit outside the data, so they need no plate)
    for item in filter(None, kw.get("labels", "").split(";")):
        lx, ly, txt = item.split(",", 2)
        k_ = 0.05
        blib._text(cam, txt, ((float(lx) - ctr.x) * k_, (float(ly) - ctr.y) * k_,
                              -dist * k_), 0.022 * 2 * dist * k_ *
                   np.tan(0.5 * cam.data.angle) * ry / rx * float(kw.get("labelscale", 1.0)),
                   color=(0.82, 0.84, 0.88))

    radius = float(kw.get("radius", 1.2e-5))
    ntail = min(X.shape[2], int(kw.get("tail", X.shape[2]))) if X is not None else 0
    n = int(kw.get("frames", loop))
    # streak half-width in world units from a width in PIXELS: the visible
    # core is what has to be 1-2 px, so it is specified where it is seen
    pxw = 2 * half / rx
    hw = 0.5 * float(kw.get("streakpx", 3.0)) * pxw
    CR = np.ones_like(A) if A is not None else None
    if X is not None and kw.get("declump", "1") != "0":
        CR = crowding(X, A, float(kw.get("clumppx", 7.0)) * pxw, ntail)
        print(f"declump: {100 * (1 - CR[A > 0.3]).mean():.1f}% of visible "
              f"trail-frames faded as duplicates")
    ob = None
    for f in range(n):
        g = (f + int(kw.get("first", 0))) % loop
        set_attr(plane, "w", W[(g + lag) % period].ravel())
        if plane2 is not None:
            set_attr(plane2, "w", W2[(g + lag) % period].ravel())
        if X is None:
            blib.render(png if n == 1 else png.replace(".png", f"_{f:04d}.png"))
            continue
        V, F, attrs = streaks(X[g][:, -ntail:], A[g] * CR[g], 
                              PW[g][:, -ntail:] if PW is not None else None,
                              wref=wlim * float(kw.get("glowref", 1.0)), hw=hw,
                              gmin=float(kw.get("glowmin", 0.08)))
        if ob is not None:
            bpy.data.objects.remove(ob, do_unlink=True)
        ob = blib.mesh_from_arrays("Streaks", V, F, attrs)
        ob.location.z = zt
        ob.data.materials.append(mt)
        blib.render(png if n == 1 else png.replace(".png", f"_{f:04d}.png"))


main()
