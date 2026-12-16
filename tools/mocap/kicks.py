"""List the kicks (and knee strikes) in CMU clips: foot, start/peak/end times, height and reach at the peak.

  .cache/py311/bin/python tools/mocap/kicks.py clip.bvh [clip.bvh ..]
A kick = a peak of the foot's distance from the hips' vertical axis while the foot is off the floor (well above its
standing height), measured in leg lengths; `knee` = the knee rises above the hips while the foot stays close (a knee
strike). Times feed tools/mocap/strike.py --limb leg.
"""
from __future__ import annotations

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bvh import BVH  # noqa: E402


def kicks(path):
    b = BVH(path)
    R, P = b.fk()
    ix = b.index
    fps = 1 / b.dt
    hips = P[:, ix['Hips']]
    out = []
    for side in ('Left', 'Right'):
        th, kn, ft = P[:, ix[side + 'UpLeg']], P[:, ix[side + 'Leg']], P[:, ix[side + 'Foot']]
        L = np.linalg.norm(kn - th, axis=1).mean() + np.linalg.norm(ft - kn, axis=1).mean()
        floor = np.percentile(ft[:, 1], 5)
        lift = (ft[:, 1] - floor) / L
        horiz = np.hypot(ft[:, 0] - hips[:, 0], ft[:, 2] - hips[:, 2]) / L
        knee_up = (kn[:, 1] - hips[:, 1]) / L
        score = horiz * (lift > 0.25) + 0.6 * np.clip(knee_up + 0.15, 0, None) * (lift > 0.2)
        i = 1
        while i < len(score) - 1:
            if score[i] > 0.55 and score[i] == score[max(0, i - int(0.4 * fps)) : i + int(0.4 * fps)].max():
                s = i
                while s > 0 and lift[s] > 0.06 and i - s < fps * 0.9:
                    s -= 1
                t = i
                while t < len(lift) - 1 and lift[t] > 0.06 and t - i < fps * 1.2:
                    t += 1
                kind = 'knee' if knee_up[i] > -0.05 and horiz[i] < 0.55 else 'kick'
                out.append(dict(foot=side[0], kind=kind, start=s / fps, peak=i / fps, end=t / fps, height=round(float(lift[i]), 2),
                                reach=round(float(horiz[i]), 2), airborne=bool(min(lift[i], (P[i, ix['LeftFoot' if side == 'Right' else 'RightFoot'], 1] - floor) / L) > 0.15)))
                i = t
            i += 1
    return sorted(out, key=lambda k: k['peak'])


if __name__ == '__main__':
    for p in sys.argv[1:]:
        ks = kicks(p)
        print(os.path.basename(p), len(ks), 'kicks')
        for q in ks:
            print(f"  {q['foot']} {q['kind']:4s} {q['start']:6.2f} {q['peak']:6.2f} {q['end']:6.2f}  up {q['peak'] - q['start']:.2f}s back {q['end'] - q['peak']:.2f}s "
                  f"height {q['height']} reach {q['reach']}{' AIR' if q['airborne'] else ''}")
