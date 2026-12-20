"""Write an initial field from cell centres, with no runtime compilation.

    python3 mkfield.py <case> <field> <class> <dimensions> <expr> [bcfile]

`#codeStream` is the documented way to set an analytic initial condition, and
it does NOT work in microfluidica/openfoam:13 -- the image ships the runtime
but not the headers, so any snippet that includes fvCFD.H fails with

    fatal error: fvCFD.H: No such file or directory

(`#calc` still works: it uses a template that needs no OpenFOAM headers.)

This does the same job from outside: `foamPostProcess -func writeCellCentres`
writes 0/C in the solver's own cell order, so a field written in that order
lines up exactly, with no assumption about how blockMesh numbers cells.

`expr` is a Python expression over x, y, z (and math), returning a float for a
scalar field or a 3-tuple for a vector field.
"""
import math
import os
import re
import sys


def read_centres(path):
    txt = open(path).read()
    i = txt.index("internalField")
    j = txt.index("(", txt.index("\n", i))
    k = txt.index("\n;", j)
    body = txt[j + 1:k]
    out = []
    for m in re.finditer(r"\(([^()]*)\)", body):
        a, b, c = m.group(1).split()
        out.append((float(a), float(b), float(c)))
    return out


HEAD = """/*--------------------------------*- C++ -*----------------------------------*\\
  Written by mkfield.py from 0/C -- see that script for why not #codeStream.
\\*---------------------------------------------------------------------------*/
FoamFile
{{
    format      ascii;
    class       {cls};
    location    "0";
    object      {name};
}}

dimensions      {dims};

"""


def main():
    case, name, cls, dims, expr = sys.argv[1:6]
    bc = sys.argv[6] if len(sys.argv) > 6 else None
    C = read_centres(os.path.join(case, "0", "C"))
    f = eval("lambda x, y, z, math=math: " + expr)
    vals = [f(*p) for p in C]
    vec = cls.endswith("VectorField")
    lines = [f"({v[0]:.8g} {v[1]:.8g} {v[2]:.8g})" if vec else f"{v:.8g}"
             for v in vals]
    kind = "vector" if vec else "scalar"
    body = (f"internalField   nonuniform List<{kind}>\n{len(lines)}\n(\n"
            + "\n".join(lines) + "\n)\n;\n\n")
    tail = open(bc).read() if bc else "boundaryField\n{\n}\n"
    out = os.path.join(case, "0", name)
    with open(out, "w") as fh:
        fh.write(HEAD.format(cls=cls, name=name, dims=dims) + body + tail)
    lo = min(min(v) if vec else v for v in vals)
    hi = max(max(v) if vec else v for v in vals)
    print(f"wrote {out}: {len(lines)} cells, range {lo:.6g} .. {hi:.6g}")


main()
