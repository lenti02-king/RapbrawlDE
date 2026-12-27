"""A GLB animation (UE-style human skeleton: the CC0 Mesh2Motion library) behind the same interface as bvh.BVH, so that
retarget.solve() and sticks.py take it like a CMU clip. Rotations are relative to the rest pose (faces +Z, left = +X)."""
from __future__ import annotations

import json
import struct

import numpy as np

NAMES = {'pelvis': 'Hips', 'spine_01': 'Spine', 'spine_03': 'Spine1', 'neck_01': 'Neck1', 'head': 'Head'}
for s, S in (('l', 'Left'), ('r', 'Right')):
    NAMES.update({f'upperarm_{s}': S + 'Arm', f'lowerarm_{s}': S + 'ForeArm', f'hand_{s}': S + 'Hand', f'middle_01_{s}': S + 'HandIndex1',
                  f'thigh_{s}': S + 'UpLeg', f'calf_{s}': S + 'Leg', f'foot_{s}': S + 'Foot', f'ball_{s}': S + 'ToeBase'})
CT = {5126: ('f4', 4), 5123: ('u2', 2), 5122: ('i2', 2), 5121: ('u1', 1), 5120: ('i1', 1)}
NC = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def quat(q):
    x, y, z, w = np.moveaxis(q / np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                     2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(q.shape[:-1] + (3, 3))


class Joint:
    def __init__(self, name, parent, end):
        self.name, self.parent, self.end = name, parent, end


class GLB:
    def __init__(self, path, fps=60):
        raw = open(path, 'rb').read()
        n = struct.unpack('<I', raw[12:16])[0]
        j = json.loads(raw[20:20 + n])
        body = raw[28 + n:]

        def acc(i):
            a = j['accessors'][i]
            v = j['bufferViews'][a['bufferView']]
            t, size = CT[a['componentType']]
            c = NC[a['type']]
            off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
            stride = v.get('byteStride', size * c)
            arr = np.stack([np.frombuffer(body, t, c, off + k * stride) for k in range(a['count'])]).astype(float)
            if a.get('normalized'):
                arr /= {5121: 255, 5123: 65535, 5122: 32767, 5120: 127}[a['componentType']]
            return arr

        nodes = j['nodes']
        par = {c: i for i, nd in enumerate(nodes) for c in nd.get('children', [])}
        self.dt = 1 / fps
        an = j['animations'][0]
        dur = max(j['accessors'][s['input']]['max'][0] for s in an['samplers'])
        F = int(dur * fps) + 1
        ts = np.arange(F) / fps
        self.data = np.ones((F, 1))
        T = [np.tile(np.array(nd.get('translation', [0, 0, 0]), float), (F, 1)) for nd in nodes]
        Q = [np.tile(np.array(nd.get('rotation', [0, 0, 0, 1]), float), (F, 1)) for nd in nodes]
        S = [np.array(nd.get('scale', [1, 1, 1]), float) for nd in nodes]
        rest = [(t[0].copy(), q[0].copy()) for t, q in zip(T, Q)]
        if 'skins' in j:  # bind pose = the rest pose
            sk = j['skins'][0]
            ibm = acc(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
            self.bind = {k: np.linalg.inv(m) for k, m in zip(sk['joints'], ibm)}
        else:
            self.bind = {}
        for ch in an['channels']:
            s = an['samplers'][ch['sampler']]
            k = ch['target']['node']
            t, v = acc(s['input'])[:, 0], acc(s['output'])
            if s.get('interpolation') == 'CUBICSPLINE':
                v = v.reshape(len(t), 3, -1)[:, 1]
            if ch['target']['path'] == 'rotation':
                for i in range(1, len(v)):
                    if v[i] @ v[i - 1] < 0:
                        v[i] = -v[i]
                Q[k] = np.stack([np.interp(ts, t, v[:, c]) for c in range(4)], 1)
            elif ch['target']['path'] == 'translation':
                T[k] = np.stack([np.interp(ts, t, v[:, c]) for c in range(3)], 1)

        def world(T, Q, F):
            R, P, done = {}, {}, set()

            def go(i):
                if i in done:
                    return
                r = quat(Q[i])
                if i in par:
                    p = par[i]
                    go(p)
                    R[i] = R[p] @ r
                    P[i] = P[p] + np.einsum('fij,fj->fi', R[p], T[i] * scale[p])
                    scale[i] = scale[p] * S[i]
                else:
                    R[i], P[i], scale[i] = r, T[i], S[i]
                done.add(i)
            scale = {}
            for i in range(len(nodes)):
                go(i)
            return R, P
        R, P = world(T, Q, F)
        R0, P0 = world([t[None] for t, _ in rest], [q[None] for _, q in rest], 1)
        ids = [i for i, nd in enumerate(nodes) if nd.get('name') in NAMES]
        order = []

        def depth(i):
            return 0 if i not in par else 1 + depth(par[i])
        ids.sort(key=depth)
        self.joints, self.index = [], {}
        for i in ids:
            p = par.get(i)
            while p is not None and p not in order:
                p = par.get(p)
            self.index[NAMES[nodes[i]['name']]] = len(order)
            order.append(i)
            pj = None if p is None else self.joints[order.index(p)]
            if i in self.bind:
                r0 = self.bind[i][:3, :3]
                r0 = r0 / np.linalg.norm(r0, axis=0)
                p0 = self.bind[i][:3, 3]
            else:
                r0, p0 = R0[i][0], P0[i][0]
            jt = Joint(NAMES[nodes[i]['name']], pj, np.array([0, 0.1, 0]))
            jt.r0, jt.p0 = r0, p0
            self.joints.append(jt)
        self._R = np.stack([R[i] @ jt.r0.T for i, jt in zip(order, self.joints)], 1)
        self._P = np.stack([P[i] for i in order], 1)
        self._P0 = np.stack([jt.p0 for jt in self.joints])[None]

    def fk(self, f0=0, f1=None):
        if not self.data.any():  # solve() asks for the rest pose by zeroing the data
            return np.tile(np.eye(3), (1, len(self.joints), 1, 1)), self._P0
        return self._R[f0:f1], self._P[f0:f1]


def load(path):
    if path.endswith('.glb'):
        return GLB(path)
    from bvh import BVH
    return BVH(path)
