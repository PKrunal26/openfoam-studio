"""Shedding period from the lift coefficient, not from counting frames.

    python3 period.py <forceCoeffs.dat> [skip_fraction]

Reports the dominant frequency three ways -- FFT peak with parabolic
interpolation, mean interval between upward zero crossings, and
autocorrelation -- because a loop cut on the wrong period shows a visible jump
and a single estimate gives nothing to disagree with.
"""
import sys

import numpy as np

_a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
path = _a[0]
skip = float(_a[1]) if len(_a) > 1 else 0.5

rows, names = [], []
for line in open(path):
    if line.startswith("#"):
        names = line[1:].split()
        continue
    rows.append([float(v) for v in line.split()])
A = np.array(rows)
t = A[:, 0]
col = names.index("Cl") if "Cl" in names else 3
cl = A[:, col]
i0 = int(len(t) * skip)
t, cl = t[i0:], cl[i0:]
cl = cl - cl.mean()
dt = float(np.median(np.diff(t)))
print(f"{len(t)} samples, t = {t[0]:.5g} .. {t[-1]:.5g} s, median dt = {dt:.3g} s")
print(f"Cl amplitude (P1..P99) = {np.percentile(cl, 1):+.4f} .. {np.percentile(cl, 99):+.4f}")

# resample onto a uniform grid: adjustTimeStep means dt wanders
tu = np.arange(t[0], t[-1], dt)
cu = np.interp(tu, t, cl)
w = np.hanning(len(cu))
F = np.abs(np.fft.rfft(cu * w))
f = np.fft.rfftfreq(len(cu), dt)
k = int(np.argmax(F[1:])) + 1
# parabolic interpolation on the log spectrum, so the answer is not quantised
# to the FFT bin width
y0, y1, y2 = np.log(F[k - 1]), np.log(F[k]), np.log(F[k + 1])
d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2)
f_fft = (k + d) * (f[1] - f[0])
print(f"FFT peak           f = {f_fft:.6g} Hz   T = {1 / f_fft:.6g} s   "
      f"(bin width {f[1] - f[0]:.4g} Hz)")

s = np.sign(cu)
up = np.where((s[:-1] < 0) & (s[1:] >= 0))[0]
if len(up) > 2:
    # linear crossing time inside the interval
    tc = tu[up] + dt * (-cu[up]) / (cu[up + 1] - cu[up])
    per = np.diff(tc)
    print(f"zero crossings     T = {per.mean():.6g} s  +/- {per.std():.3g}  "
          f"over {len(per)} periods")

c = np.correlate(cu, cu, "full")[len(cu) - 1:]
c /= c[0]
lo = np.argmax(c < 0)
pk = lo + int(np.argmax(c[lo:]))
print(f"autocorrelation    T = {pk * dt:.6g} s  (peak {c[pk]:.3f})")

U, D = 2.25, 0.001
print(f"Strouhal St = f*D/U = {f_fft * D / U:.4f}   "
      f"(literature at Re=150 is about 0.183)")
