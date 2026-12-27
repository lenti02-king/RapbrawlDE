"""Stick-figure strips of BVH segments, to pick takes before strike.py (S20). Side view, x = toward the striking end at the peak.

  .cache/py311/bin/python tools/mocap/sticks.py out.png clip.bvh:t0:tpeak:t1:limb[:label] ...
limb = RF | LF | RH | LH (right/left foot or hand); right side red, left blue, * marks the peak tile.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbclip import load as BVH
from PIL import Image, ImageDraw
out = sys.argv[1]; rows = []
for spec in sys.argv[2:]:
    parts = spec.split(':'); clip, t0, tp, t1, limb = parts[0], float(parts[1]), float(parts[2]), float(parts[3]), parts[4]
    b = BVH(clip); R, P = b.fk(); ix = b.index; fps = 1 / b.dt
    end = {'RF': 'RightFoot', 'LF': 'LeftFoot', 'RH': 'RightHand', 'LH': 'LeftHand'}[limb]
    fp = int(tp * fps); hips = P[:, ix['Hips']]
    v = P[fp, ix[end]] - hips[fp]; v[1] = 0; v /= np.linalg.norm(v) + 1e-9
    up = np.array([0, 1, 0]); 
    floor = np.percentile(np.minimum(P[:, ix['LeftFoot'], 1], P[:, ix['RightFoot'], 1]), 2)
    L = (np.median(P[:, ix['Head'], 1]) - floor) * 1.6
    n = 12; fr = np.linspace(t0, t1, n); cell = 170
    img = Image.new('RGB', (cell * n, cell + 18), (250, 250, 250)); d = ImageDraw.Draw(img)
    d.text((4, 2), parts[5] if len(parts) > 5 else spec, fill=(0, 0, 0))
    for i, t in enumerate(fr):
        f = min(int(t * fps), len(P) - 1); o = hips[int(t0 * fps)].copy(); o[1] = floor
        def pr(p):
            q = p - o; return (cell * i + cell * 0.3 + q @ v / L * cell, 18 + cell * 0.95 - (q[1]) / L * cell)
        for k, j in enumerate(b.joints):
            if j.parent is None: continue
            pk = ix[j.parent.name]; nm = j.name
            col = (210, 40, 40) if 'Right' in nm else (40, 80, 210) if 'Left' in nm else (40, 40, 40)
            d.line([pr(P[f, pk]), pr(P[f, k])], fill=col, width=3)
        d.line([(cell * i, 18 + cell * 0.95), (cell * (i + 1), 18 + cell * 0.95)], fill=(180, 180, 180))
        d.text((cell * i + 4, 18 + 4), f'{t:.2f}' + ('*' if abs(t - tp) < (t1 - t0) / (2 * n) else ''), fill=(90, 90, 90))
    rows.append(img)
W = max(r.width for r in rows); sheet = Image.new('RGB', (W, sum(r.height for r in rows)), (255, 255, 255)); y = 0
for r in rows: sheet.paste(r, (0, y)); y += r.height
sheet.save(out); print(out, sheet.size)
