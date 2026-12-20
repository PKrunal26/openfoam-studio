"""Streamline tubes over the case geometry, Cycles.

blender -b --factory-startup --python blender_streamlines.py -- \
   <lines.npz> <out.png> [--geom patch.vtk[,patch2.vtk]] [--radius 0.7]
   [--samples 128] [--azim 215] [--elev 18] [--dist 1.05] [--focal 55]
   [--emit 2.5] [--clipspeed lo,hi] [--frames N] [--res 1920x1080]
"""
import os, sys, math
import numpy as np
import bpy, mathutils as mu
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blib, vtkio, tube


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
    npz, png = pos[0], pos[1]
    D = np.load(npz)
    verts, offs, speed, s = D["verts"], D["offs"], D["speed"], D["s"]
    lo, hi = D["bounds"]
    ext = float(np.max(hi - lo))
    ctr = mu.Vector(((lo + hi) / 2).tolist())
    print(f"lines={len(offs)-1} verts={len(verts)} speed {speed.min():.2f}..{speed.max():.2f}")

    blib.clear_scene()
    rx, ry = (int(v) for v in kw.get("res", "1920x1080").split("x"))
    blib.setup_render(engine=kw.get("engine", "cycles"), samples=int(kw.get("samples", 128)), res=(rx, ry),
                      view_transform=kw.get("vt", "Standard"), max_bounces=6)
    blib.studio_world()

    # ---- tubes
    R = float(kw.get("radius", 0.7))
    taper = np.clip(4.0 * s * (1.0 - s), 0, 1) ** 0.30
    V, F, vmap = tube.tube(verts, offs, R * taper, sides=int(kw.get("sides", 6)))
    print(f"tube verts={len(V)} faces={len(F)}")
    # What the build-on sweeps along. Per-line arclength ("arc") makes every
    # line grow from its own seed, which for the wake lattice means several
    # lines starting in open air mid-frame. A global streamwise coordinate
    # makes one front sweep downstream instead, which is what the flow does.
    gx = kw.get("growaxis", "x")
    if gx in "xyz":
        k = "xyz".index(gx)
        g = (verts[:, k] - lo[k]) / max(hi[k] - lo[k], 1e-9)
    else:
        g = s
    ob = blib.mesh_from_arrays("Streamlines", V, F,
                               {"speed": ("POINT", speed[vmap]),
                                "arc": ("POINT", np.clip(g, 0, 1)[vmap])})
    blib.shade_smooth(ob)

    clip = kw.get("clipspeed")
    a, b = ((float(x) for x in clip.split(",")) if clip
            else (float(np.percentile(speed, 2)), float(np.percentile(speed, 98))))
    print(f"speed colour range {a:.2f} .. {b:.2f} m/s")

    m = bpy.data.materials.new("Stream")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    at = nt.nodes.new("ShaderNodeAttribute"); at.attribute_name = "speed"
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = a
    mr.inputs["From Max"].default_value = b
    stops = {"viridis": blib.VIRIDIS, "turbo": blib.TURBO, "magma": blib.MAGMA,
             "inferno": blib.INFERNO}[kw.get("ramp", "viridis")]
    rp = blib.ramp_nodes(nt, stops)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = float(kw.get("emit", 2.5))
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.25
    mx = nt.nodes.new("ShaderNodeMixShader")
    mx.inputs["Fac"].default_value = float(kw.get("gloss", 0.22))
    nt.links.new(at.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], rp.inputs["Fac"])
    nt.links.new(rp.outputs["Color"], em.inputs["Color"])
    nt.links.new(rp.outputs["Color"], gl.inputs["Color"])
    nt.links.new(em.outputs["Emission"], mx.inputs[1])
    nt.links.new(gl.outputs["BSDF"], mx.inputs[2])

    # build-on: a Value node compared against normalised arc length
    grow = nt.nodes.new("ShaderNodeValue"); grow.label = "grow"
    grow.outputs[0].default_value = 2.0
    arc = nt.nodes.new("ShaderNodeAttribute"); arc.attribute_name = "arc"
    lt = nt.nodes.new("ShaderNodeMath"); lt.operation = "LESS_THAN"
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    cut = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(arc.outputs["Fac"], lt.inputs[0])
    nt.links.new(grow.outputs[0], lt.inputs[1])
    nt.links.new(lt.outputs["Value"], cut.inputs["Fac"])
    nt.links.new(tr.outputs["BSDF"], cut.inputs[1])
    nt.links.new(mx.outputs["Shader"], cut.inputs[2])
    nt.links.new(cut.outputs["Shader"], out.inputs["Surface"])
    ob.data.materials.append(m)
    # Eevee rasterises one shadow map per light.  A 32-line tube bundle is
    # ~1 M thin triangles and the shadow pass alone measured 4.3 s of a
    # 4.95 s frame -- for shadows that are nearly invisible, because the
    # tubes are emissive over a dark ground.  Cycles pays nothing extra for
    # the same shadows, so this is an Eevee-only exclusion.
    if kw.get("tubeshadow", "0" if blib.is_eevee() else "1") == "0":
        ob.visible_shadow = False

    # ---- case geometry
    body_mat, p = blib.principled("Body", base=tuple(float(x) for x in kw.get("body","0.45,0.45,0.47").split(",")), rough=0.6)
    glo, ghi = None, None
    for gp in (kw.get("geom") or "").split(","):
        if not gp:
            continue
        d = vtkio.read(gp)
        glo = d["points"].min(0) if glo is None else np.minimum(glo, d["points"].min(0))
        ghi = d["points"].max(0) if ghi is None else np.maximum(ghi, d["points"].max(0))
        g = blib.mesh_from_polys(os.path.basename(gp).split("_")[0], d["points"], d["polys"])
        g.data.materials.append(body_mat)
        print("geom", gp, len(d["points"]), "pts")

    blib.ground_plane(ctr, float(lo[2]), ext * 2.0)

    look = ctr
    if "look" in kw:
        look = mu.Vector([float(x) for x in kw["look"].split(",")])
    elif glo is not None:
        look = mu.Vector(((glo + ghi) / 2).tolist())
        look.z = float(glo[2] + 0.55 * (ghi[2] - glo[2]))
    print("look at", tuple(look))
    blib.three_point(look, ext * 0.4, key=float(kw.get("key",12.0)), fill=float(kw.get("fill",4.0)), rim=float(kw.get("rim",9.0)))
    cam = blib.add_camera(look,
                          dist=float(kw.get("dist", 1.05)) * ext,
                          azim=float(kw.get("azim", 215)),
                          elev=float(kw.get("elev", 18)),
                          focal=float(kw.get("focal", 55)))

    if kw.get("legend", "1") != "0":
        blib.legend(cam, stops, a, b, kw.get("label", "|U|"),
                    unit=kw.get("units", "m/s"), sub=kw.get("sub", ""),
                    fmt="{:.1f}",
                    clip=(float(speed.min()) < a - 1e-9,
                          float(speed.max()) > b + 1e-9),
                    true_range=(float(speed.min()), float(speed.max())))
    n = int(kw.get("frames", 0))
    if n <= 1:
        blib.render(png)
    else:
        for f in range(n):
            grow.outputs[0].default_value = -0.02 + 1.10 * (f + 1) / n
            blib.render(png.replace(".png", f"_{f:04d}.png"))


main()
