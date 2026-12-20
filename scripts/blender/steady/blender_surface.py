"""Bake a boundary-patch scalar onto the solid body and render it in a studio.

blender -b --factory-startup --python blender_surface.py -- \
   <patch.vtk>[,<patch2.vtk>] <out.png> --field p [--scale 50] [--unit Cp]
   [--clip lo,hi] [--pct 2,98] [--ramp icefire|turbo|inferno]
   [--samples 256] [--azim 205] [--elev 18] [--dist 2.6] [--res 1920x1080]
   [--frames N]
"""
import os, sys, math, json
import numpy as np
import bpy, mathutils as mu
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blib, vtkio


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def main():
    pos, kw = argparse(sys.argv)
    paths, png = pos[0].split(","), pos[1]
    field = kw.get("field", "p")
    scale = float(kw.get("scale", 1.0))

    blib.clear_scene()
    rx, ry = (int(v) for v in kw.get("res", "1920x1080").split("x"))
    blib.setup_render(engine=kw.get("engine", "cycles"), samples=int(kw.get("samples", 256)), res=(rx, ry),
                      view_transform=kw.get("vt", "Standard"), max_bounces=8)
    blib.studio_world()

    objs, allv, allpts = [], [], []
    for p in paths:
        d = vtkio.read(p)
        v = d["point_data"].get(field)
        if v is None:                      # cell data -> spread to its points
            cv = np.asarray(d["cell_data"][field], float)
            acc = np.zeros(len(d["points"])); cnt = np.zeros(len(d["points"]))
            for poly, val in zip(d["polys"], cv):
                acc[poly] += val; cnt[poly] += 1
            v = acc / np.maximum(cnt, 1)
        v = np.asarray(v, float) / scale
        ob = blib.mesh_from_polys(os.path.basename(p).split("_")[0],
                                  d["points"], d["polys"], {"s": ("POINT", v)})
        objs.append(ob); allv.append(v); allpts.append(d["points"])
        print(f"{p}: {len(d['points'])} pts, {field}/{scale} = "
              f"{v.min():.4g} .. {v.max():.4g}")
    V = np.concatenate(allv)
    P = np.concatenate(allpts)
    lo, hi = P.min(0), P.max(0)
    ctr = mu.Vector(((lo + hi) / 2).tolist())
    ext = float(np.max(hi - lo))

    ramp_name = kw.get("ramp", "coolwarm")
    sym = kw.get("symmetric", "auto")
    sym = (ramp_name in blib.DIVERGING) if sym == "auto" else (sym != "0")
    pa, pb = (float(x) for x in kw.get("pct", "2,98").split(","))
    if "clip" in kw:
        a, b = (float(x) for x in kw["clip"].split(","))
    elif sym:
        a, b = blib.symmetric_range(V, (pa, pb))   # diverging: white == 0
    else:
        a, b = np.percentile(V, [pa, pb])
    print("percentiles 1/5/25/50/75/95/99 =",
          " ".join(f"{x:.4g}" for x in np.percentile(V, [1, 5, 25, 50, 75, 95, 99])))
    print(f"colour range {a:.4g} .. {b:.4g} ({kw.get('unit', field)})")

    stops = {"icefire": blib.ICEFIRE, "turbo": blib.TURBO,
             "inferno": blib.INFERNO, "coolwarm": blib.COOLWARM,
             "viridis": blib.VIRIDIS, "magma": blib.MAGMA}[ramp_name]
    m = bpy.data.materials.new("Surf")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = float(kw.get("rough", 0.33))
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 1.0, 1.0)  # ships as skin
    at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = "s"
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = float(a)
    mr.inputs["From Max"].default_value = float(b)
    rp = blib.ramp_nodes(nt, stops)
    nt.links.new(at.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], rp.inputs["Fac"])
    nt.links.new(rp.outputs["Color"], bsdf.inputs["Base Color"])
    for ob in objs:
        ob.data.materials.append(m)

    z = float(lo[2])
    blib.ground_plane(ctr, z, ext * 3, base=(0.10, 0.105, 0.12))

    look = mu.Vector((ctr.x, ctr.y, z + 0.45 * (hi[2] - lo[2])))
    blib.three_point(look, ext * 0.45, key=float(kw.get("key", 22)),
                     fill=float(kw.get("fill", 9)), rim=float(kw.get("rim", 14)))
    n = int(kw.get("frames", 0))
    dist = float(kw.get("dist", 2.6)) * ext
    if n <= 1:
        cam = blib.add_camera(look, dist=dist, azim=float(kw.get("azim", 205)),
                              elev=float(kw.get("elev", 18)),
                              focal=float(kw.get("focal", 60)))
        if kw.get("legend", "1") != "0":
            blib.legend(cam, stops, a, b, kw.get("unit", field),
                        unit=kw.get("units", "-"), sub=kw.get("sub", ""),
                        clip=(float(V.min()) < a - 1e-9, float(V.max()) > b + 1e-9),
                        true_range=(float(V.min()), float(V.max())))
        blib.render(png)
    else:
        a0 = float(kw.get("azim", 205))
        for f in range(n):
            cam = blib.add_camera(look, dist=dist, azim=a0 + 360.0 * f / n,
                                  elev=float(kw.get("elev", 18)),
                                  focal=float(kw.get("focal", 60)), name=f"Cam{f}")
            if kw.get("legend", "1") != "0":
                blib.legend(cam, stops, a, b, kw.get("unit", field),
                            unit=kw.get("units", "-"), sub=kw.get("sub", ""),
                            clip=(float(V.min()) < a - 1e-9, float(V.max()) > b + 1e-9),
                            true_range=(float(V.min()), float(V.max())))
            blib.render(png.replace(".png", f"_{f:04d}.png"))


main()
