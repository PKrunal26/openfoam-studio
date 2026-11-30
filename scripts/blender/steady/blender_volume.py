"""Render an OpenVDB scalar volume with Principled Volume.

blender -b --factory-startup --python blender_volume.py -- \
    <in.vdb> <out.png> [--mode ramp|blackbody] [--transfer 0.4]
    [--tau 4.0] [--R 0.6] [--pow 3] [--density D] [--emit E]
    [--samples 96] [--azim 55] [--elev 14] [--dist 2.2] [--res 1600x1000]
    [--up y] [--geom patch.vtk] [--box 0|1] [--frames N]

Density and emission are NOT chosen: they are computed from the measured path
integral through this grid (Beer-Lambert is exponential in path length, so the
right density depends on how much normalised field a ray actually crosses).

The shader applies a transfer exponent to the normalised field -- ramp Fac and
density both read u**transfer -- so a field with a long thin tail (a plume in a
large ambient) can keep its FULL range on the legend instead of having the hot
end clipped away. Ramp shape is a visual choice; the range on the bar is a
factual claim.
"""
import json, sys, os, math
import numpy as np
import bpy, mathutils as mu
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blib


def argparse(argv):
    a = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    pos, kw, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--"):
            kw[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    return pos, kw


def autocal(vdb, meta, axis, transfer, dtransfer, power, tau, R):
    """P90 of the path integral of the SHAPED field, along the camera axis."""
    import openvdb
    g = openvdb.read(vdb, "density")
    a = np.zeros(meta["dims"], np.float32)
    g.copyToArray(a)
    res = meta["res"]
    u = np.clip(a, 0.0, 1.0)
    ax = "xyz".index(axis)
    pi = float(np.percentile((u ** dtransfer).sum(axis=ax) * res, 90))
    pip = float(np.percentile(((u ** transfer) ** power).sum(axis=ax) * res, 90))
    d = tau / pi if pi > 1e-12 else 1.0
    e = R / pip if pip > 1e-12 else 10.0
    print(f"autocal: axis={axis} colour^{transfer} density^{dtransfer} "
          f"P90(int s dl)={pi:.4g} P90(int s^{power:g} dl)={pip:.4g} "
          f"-> density={d:.4g} emission={e:.4g}")
    return d, e


def build(vdb, meta, up="z", mode="ramp", bbK=(1100.0, 3000.0), density=1.0,
          emit=1.0, aniso=0.1, scatter=(0.35, 0.40, 0.55), ramp=None,
          power=3.0, transfer=1.0, dtransfer=1.0):
    bpy.ops.object.volume_import(filepath=vdb,
                                 files=[{"name": os.path.basename(vdb)}])
    ob = bpy.context.selected_objects[0]
    ob.location = mu.Vector(meta["origin"])
    if up == "y":          # case gravity along -y: stand it up for Blender's +Z
        ob.rotation_euler = (math.pi / 2, 0, 0)

    m = bpy.data.materials.new("Vol")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    pv = nt.nodes.new("ShaderNodeVolumePrincipled")
    pv.inputs["Color"].default_value = (*scatter, 1)
    pv.inputs["Anisotropy"].default_value = aniso
    # Density Attribute is a STRING socket in Blender 5 (not a node property).
    # Left empty on purpose: the grid is read through an Attribute node instead
    # so the transfer exponent can be applied to the opacity as well as the
    # colour. Setting it here would multiply the raw grid in and defeat that.
    pv.inputs["Density Attribute"].default_value = ""

    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "density"
    attr.attribute_type = "GEOMETRY"
    # Opacity and colour want different mappings: a plume in a large ambient
    # needs the ambient transparent enough to see through but its own thin
    # stratification spread across enough of the ramp to read. One exponent
    # cannot do both -- raising low-u contrast also raises low-u opacity and
    # the haze then hides the plume. So two: `transfer` shapes colour and
    # emission, `dtransfer` shapes density.
    tr = nt.nodes.new("ShaderNodeMath")
    tr.operation = "POWER"
    tr.inputs[1].default_value = transfer
    nt.links.new(attr.outputs["Fac"], tr.inputs[0])
    shaped = tr.outputs["Value"]

    dtr = nt.nodes.new("ShaderNodeMath")
    dtr.operation = "POWER"
    dtr.inputs[1].default_value = dtransfer
    nt.links.new(attr.outputs["Fac"], dtr.inputs[0])

    dmul = nt.nodes.new("ShaderNodeMath")
    dmul.operation = "MULTIPLY"
    dmul.inputs[1].default_value = density
    nt.links.new(dtr.outputs["Value"], dmul.inputs[0])
    nt.links.new(dmul.outputs["Value"], pv.inputs["Density"])

    if mode == "blackbody":
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = bbK[0]
        mr.inputs["To Max"].default_value = bbK[1]
        bb = nt.nodes.new("ShaderNodeBlackbody")
        nt.links.new(shaped, mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], bb.inputs["Temperature"])
        nt.links.new(bb.outputs["Color"], pv.inputs["Emission Color"])
    else:
        rp = blib.ramp_nodes(nt, ramp or blib.MAGMA)
        nt.links.new(shaped, rp.inputs["Fac"])
        nt.links.new(rp.outputs["Color"], pv.inputs["Emission Color"])

    pw = nt.nodes.new("ShaderNodeMath")
    pw.operation = "POWER"
    pw.inputs[1].default_value = power
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = emit
    nt.links.new(shaped, pw.inputs[0])
    nt.links.new(pw.outputs["Value"], mul.inputs[0])
    nt.links.new(mul.outputs["Value"], pv.inputs["Emission Strength"])
    nt.links.new(pv.outputs["Volume"], out.inputs["Volume"])
    ob.data.materials.append(m)
    return ob


def main():
    pos, kw = argparse(sys.argv)
    vdb, png = pos[0], pos[1]
    meta = json.load(open(vdb + ".json"))
    up = kw.get("up", "z")
    lo, hi = (mu.Vector(v) for v in meta["bounds"])
    if up == "y":
        lo, hi = (mu.Vector((lo.x, -hi.z, lo.y)), mu.Vector((hi.x, -lo.z, hi.y)))
    ctr = (lo + hi) / 2
    ext = max(hi - lo)

    blib.clear_scene()
    rx, ry = (int(v) for v in kw.get("res", "1600x1000").split("x"))
    blib.setup_cycles(samples=int(kw.get("samples", 96)), res=(rx, ry),
                      view_transform=kw.get("vt", "Standard"),
                      max_bounces=4, volume_steps=float(kw.get("steprate", 0.5)))
    blib.studio_world()

    azim = float(kw.get("azim", 55)); elev = float(kw.get("elev", 14))
    vx = abs(math.cos(math.radians(azim)) * math.cos(math.radians(elev)))
    vy = abs(math.sin(math.radians(azim)) * math.cos(math.radians(elev)))
    vz = abs(math.sin(math.radians(elev)))
    # world axis -> case axis ("--up y" rotates case y onto world z)
    axis = ("xyz" if up == "z" else "xzy")[int(np.argmax([vx, vy, vz]))]
    power = float(kw.get("pow", 3.0))
    transfer = float(kw.get("transfer", 0.3))
    dtransfer = float(kw.get("dtransfer", 0.6))
    auto_d, auto_e = autocal(vdb, meta, axis, transfer, dtransfer, power,
                             float(kw.get("tau", 4.0)), float(kw.get("R", 0.6)))

    mode = kw.get("mode", "ramp")     # blackbody is opt-in: see README
    build(vdb, meta, up=up, mode=mode,
          bbK=tuple(float(x) for x in kw.get("bbK", "1100,3000").split(",")),
          density=float(kw.get("density", auto_d)),
          emit=float(kw.get("emit", auto_e)),
          aniso=float(kw.get("anisotropy", 0.1)),
          power=power, transfer=transfer, dtransfer=dtransfer)

    if kw.get("box", "1") != "0":
        import bmesh
        me = bpy.data.meshes.new("Box")
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bm.to_mesh(me); bm.free()
        bob = bpy.data.objects.new("Box", me)
        bpy.context.collection.objects.link(bob)
        bob.location = ctr
        bob.scale = (hi - lo)
        wf = bob.modifiers.new("wf", "WIREFRAME")
        wf.thickness = float(kw.get("boxthick", 0.004)) * ext
        bm2, _ = blib.principled("BoxMat", base=(0.30, 0.33, 0.38), rough=0.4,
                                 metallic=0.6)
        bob.data.materials.append(bm2)

    look = ctr
    for gp in (kw.get("geom") or "").split(","):
        if not gp:
            continue
        import vtkio
        dd = vtkio.read(gp)
        gob = blib.mesh_from_polys("geom", dd["points"], dd["polys"])
        gm, _ = blib.principled("GeomMat", base=(0.30, 0.31, 0.34), rough=0.5)
        gob.data.materials.append(gm)
        glo, ghi = dd["points"].min(0), dd["points"].max(0)
        look = mu.Vector(((glo + ghi) / 2).tolist())
        look.z = float(glo[2] + 0.5 * (ghi[2] - glo[2]))
        blib.area_light(look + mu.Vector((1.1, -1.3, 1.4)) * ext * 0.35, look,
                        ext * 0.3, 14 * ext * ext * 0.12, name="GeomKey")
    if "look" in kw:
        look = mu.Vector([float(x) for x in kw["look"].split(",")])

    blib.area_light(ctr + mu.Vector((1.2, -1.4, 0.9)) * ext, ctr,
                    ext * 1.2, 40 * ext * ext, name="Key")
    cam = blib.add_camera(look, dist=float(kw.get("dist", 2.2)) * ext,
                          azim=azim, elev=elev, focal=float(kw.get("focal", 50)))

    def add_legend(c):
        stops = blib.MAGMA if mode != "blackbody" else [
            (0.0, (0.25, 0.06, 0.01)), (0.5, (0.95, 0.42, 0.06)),
            (1.0, (1.00, 0.95, 0.86))]
        pct = meta.get("percentiles", {})
        true_lo = float(pct.get("0", meta["norm_lo"]))
        true_hi = float(pct.get("100", meta["norm_hi"]))
        blib.legend(c, stops, meta["norm_lo"], meta["norm_hi"],
                    kw.get("label", meta["field"]), unit=kw.get("units", ""),
                    sub=kw.get("sub", ""), fmt=kw.get("fmt", "{:.2f}"),
                    transfer=transfer,
                    clip=(true_lo < meta["norm_lo"] - 1e-9,
                          true_hi > meta["norm_hi"] + 1e-9),
                    true_range=(true_lo, true_hi))

    if kw.get("legend", "1") != "0":
        add_legend(cam)
    n = int(kw.get("frames", 0))
    if n <= 1:
        blib.render(png)
    else:
        for f in range(n):
            c = blib.add_camera(look, dist=float(kw.get("dist", 2.2)) * ext,
                                azim=azim + 360.0 * f / n, elev=elev,
                                focal=float(kw.get("focal", 50)), name=f"Cam{f}")
            if kw.get("legend", "1") != "0":
                add_legend(c)
            blib.render(png.replace(".png", f"_{f:04d}.png"))


main()
