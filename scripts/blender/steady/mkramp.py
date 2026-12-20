"""Regenerate blib.VORT: a diverging ramp mirrored in CIE LCh.

    <blender python> mkramp.py [nstops=31]

Both arms: L* linear in |s| from 4 to 80, C* = 92 % of the tighter of the two
hues' sRGB gamuts at that L*, hue 250 (cool) / 68 (warm).  31 stops because
ColorRamp interpolates in linear RGB, which bends chroma between stops
differently for each hue (9 stops: 5.7 C* arm mismatch between stops), and
Blender caps a ColorRamp at 32 elements.
"""
import re
import sys

import numpy as np

M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
Mi = np.linalg.inv(M)
Wn = np.array([0.95047, 1.0, 1.08883])
HC, HW, L0, L1, K = 250.0, 68.0, 4.0, 80.0, 0.92


def finv(t):
    return np.where(t > 0.206893, t ** 3, (t - 16 / 116) / 7.787)


def lch2rgb(L, C, h):
    a, b = C * np.cos(np.radians(h)), C * np.sin(np.radians(h))
    fy = (L + 16) / 116
    return Mi @ (Wn * finv(np.array([fy + a / 500, fy, fy - b / 200])))


def cmax(L, h, top=0.95):
    lo, hi = 0.0, 150.0
    for _ in range(40):
        m = (lo + hi) / 2
        c = lch2rgb(L, m, h)
        lo, hi = (m, hi) if (c.min() >= 0 and c.max() <= top) else (lo, m)
    return lo


def build(n):
    out = []
    for k in range(n):
        t = k / (n - 1)
        s = abs(2 * t - 1)
        if s == 0:
            out.append((t, np.full(3, 0.0112)))   # neutral: a tinted zero bends one arm only
            continue
        L = L0 + (L1 - L0) * s
        C = K * min(cmax(L, HC), cmax(L, HW))
        out.append((t, lch2rgb(L, C, HC if t < 0.5 else HW)))
    return out


if __name__ == "__main__":
    n = int(sys.argv[-1]) if sys.argv[-1].isdigit() else 31
    st = build(n)
    txt = "VORT = [\n" + "\n".join("    (%.4f, (%.4f, %.4f, %.4f))," % (t, *c) for t, c in st) + "\n]"
    p = __file__.replace("mkramp.py", "blib.py")
    s = open(p).read()
    a = s.index("VORT = ["); b = s.index("\n]", a) + 2
    open(p, "w").write(s[:a] + txt + s[b:])
    print(f"wrote {n} stops")
