"""Spectators for the all-round arenas: MakeHuman people (CC0 bodies, clothes, hair; tools/characters) dressed, reduced
to ~2.5k triangles and frozen in the two key poses of what they do (the shader swings between them).
Usage: .cache/py311/bin/python tools/arena/crowd.py  -> public/assets/arena/real/crowd.json (+ crowd.jpg / crowd_a.png atlas)"""
import base64, io, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'characters'))
import mh  # noqa: E402
import build as B  # noqa: E402
import bpy  # noqa: E402
from PIL import Image  # noqa: E402

OUT = os.path.join(mh.ROOT, 'public/assets/arena/real')
CELL = 512  # one person: 1024x512 (skin | clothes over shoes+hair)
SKIN = {'c': 'caucasian', 'a': 'african', 's': 'asian'}
# sex, skin, macro(age, muscle, weight, height), clothes [(name, tint)], shoes, hair (name, colour), hat, act
P = [
    ('m', 'c', (.5, .6, .5, .55), [('male_casualsuit04', (.07, .07, .08))], 'shoes06', ('short02', (.16, .11, .07)), None, 'pump'),
    ('m', 'a', (.5, .75, .5, .7), [('male_casualsuit06', (.62, .6, .56))], 'shoes05', ('afro01', (.05, .04, .04)), None, 'cheer'),
    ('m', 's', (.5, .5, .45, .45), [('male_casualsuit02', (.3, .06, .06))], 'shoes05', ('short04', (.05, .05, .05)), None, 'phone'),
    ('m', 'c', (.65, .7, .75, .6), [('male_worksuit01', (.16, .17, .15))], 'shoes06', ('short03', (.3, .22, .15)), 'fedora', 'crossed'),
    ('f', 'c', (.5, .5, .45, .5), [('female_casualsuit01', (.1, .1, .11))], 'shoes04', ('ponytail01', (.32, .2, .1)), None, 'cheer'),
    ('f', 'a', (.5, .5, .5, .55), [('female_sportsuit01', (.5, .47, .42))], 'shoes05', ('bob01', (.05, .04, .04)), None, 'phone'),
    ('m', 'a', (.55, .8, .6, .75), [('male_casualsuit01', (.13, .15, .11))], 'shoes06', ('short01', (.05, .04, .04)), None, 'clap'),
    ('m', 'c', (.45, .5, .4, .5), [('male_casualsuit05', (.3, .28, .22))], 'shoes05', ('short04', (.45, .33, .18)), None, 'shout'),
    ('f', 's', (.5, .45, .42, .4), [('female_casualsuit02', (.24, .22, .25))], 'shoes04', ('long01', (.06, .05, .05)), None, 'clap'),
    ('m', 'c', (.6, .75, .6, .65), [('male_casualsuit03', (.2, .2, .22))], 'shoes06', ('short02', (.08, .07, .06)), 'fedora', 'point'),
]
# target directions per pose: x = sideways out, y = up, z = forward (left arm; right arm mirrored) + body lift / lean
D = lambda *v: np.array(v, float)
DOWN = (D(.28, -1, .05), D(.1, -1, .25))
ACT = {
    'cheer': [dict(L=(D(.5, .85, .15), D(.12, 1, .15)), R=(D(.55, .8, .2), D(.2, 1, .1)), y=.09), dict(L=(D(.85, .2, .35), D(.15, 1, .3)), R=(D(.8, .3, .3), D(.1, 1, .35)), y=-.02, lean=6)],
    'pump': [dict(L=DOWN, R=(D(.35, .9, .25), D(.05, 1, .1)), y=.05), dict(L=DOWN, R=(D(.75, -.1, .5), D(.1, 1, .25)), y=-.02, lean=5)],
    'phone': [dict(L=DOWN, R=(D(.25, -.15, .95), D(-.2, .85, .45)), y=0), dict(L=DOWN, R=(D(.3, .05, .95), D(-.15, .9, .35)), y=.015, lean=3)],
    'clap': [dict(L=(D(.35, -.75, .6), D(-.55, .45, .75)), R=(D(.35, -.75, .6), D(-.55, .45, .75)), y=0), dict(L=(D(.55, -.7, .5), D(.15, .4, .85)), R=(D(.55, -.7, .5), D(.15, .4, .85)), y=.02, lean=3)],
    'crossed': [dict(L=(D(.4, -.95, .25), D(-.9, .12, .45)), R=(D(.4, -.95, .32), D(-.9, .05, .5)), y=0), dict(L=(D(.42, -.95, .28), D(-.9, .16, .45)), R=(D(.42, -.95, .34), D(-.9, .1, .5)), y=.008, lean=-4)],
    'shout': [dict(L=(D(.7, -.35, .6), D(-.6, .75, .15)), R=(D(.7, -.35, .6), D(-.6, .75, .15)), y=0, lean=10), dict(L=(D(.75, -.4, .5), D(-.55, .8, .15)), R=(D(.75, -.4, .5), D(-.55, .8, .15)), y=.03, lean=-2)],
    'point': [dict(L=DOWN, R=(D(.2, -.05, 1), D(.0, -.02, 1)), y=0, lean=8), dict(L=DOWN, R=(D(.35, .1, .9), D(-.1, .5, .85)), y=.02, lean=0)],
}


def unit(v):
    return v / np.linalg.norm(v)


def between(a, b):
    a, b = unit(a), unit(b)
    v, c = np.cross(a, b), a @ b
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def pose_mats(order, bones, act):
    """Global rotation + new head per game bone (MakeHuman space: x left, y up, z front, decimetres)."""
    R, H = {}, {}
    ln = np.radians(act.get('lean', 0))
    lean = np.array([[1, 0, 0], [0, np.cos(ln), -np.sin(ln)], [0, np.sin(ln), np.cos(ln)]])
    for n in order:
        h, t, par = bones[n]
        r, head = (np.eye(3), h.copy()) if par is None else (R[par], H[par] + R[par] @ (h - bones[par][0]))
        if n == 'Spine':
            r = lean
        for side, s in (('Left', 1), ('Right', -1)):
            up, fo = act['L' if s > 0 else 'R']
            m = np.array([s, 1, 1])
            if n == side + 'Arm':
                r = between(t - h, up * m)
            elif n == side + 'ForeArm':
                r = between(t - h, fo * m)
        R[n], H[n] = r, head
    return R, H


def cell(path, w, h, tint=None, alpha=False):
    im = Image.open(path).convert('RGBA' if alpha else 'RGB').resize((w, h), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    if tint is not None:
        c = a[..., :3]
        l = c.mean(-1, keepdims=True)
        # keep the cloth's folds and seams, move its colour toward the recipe
        c = (c * .45 + l * .55) * np.array(tint, np.float32) / max(.12, float(l[l > .02].mean()) if (l > .02).any() else .3) * 1.0
        a = np.concatenate([np.clip(c, 0, 1), a[..., 3:]], -1) if alpha else np.clip(c, 0, 1)
    return a


# tees with the tool's own logo: rects (x0, x1, y0, y1 in the 512x256 cell) painted over; cloth right of x = sleeves
LOGO = {'male_casualsuit04': [(250, 325, 20, 64)], 'male_casualsuit02': [(250, 325, 20, 64)], 'male_casualsuit06': [(222, 326, 24, 58), (94, 156, 24, 50)],
        'female_casualsuit01': [(362, 450, 22, 82)], 'female_casualsuit02': [(362, 450, 30, 90)]}
SLEEVE = {'male_casualsuit02': 398, 'female_casualsuit01': 376, 'female_casualsuit02': 384, 'female_sportsuit01': 376}


def dress(path, name, tint):
    """Clothes texture with the logo removed and the top in the recipe's colour; the jeans keep theirs."""
    a = cell(path, 512, 256)
    for x0, x1, y0, y1 in LOGO.get(name, []):
        k = np.linspace(0, 1, x1 - x0)[None, :, None]
        a[y0:y1, x0:x1] = a[y0:y1, x0 - 4:x0 - 3] * (1 - k) + a[y0:y1, x1 + 3:x1 + 4] * k
    top = np.ones(a.shape[:2], bool)
    if name in SLEEVE or name in LOGO:
        top[106:] = False
        top[90:, SLEEVE.get(name, 512):] = True
    l = a.mean(-1, keepdims=True)
    ref = float(np.median(l[top]))
    dyed = (l / max(.08, ref)) * np.array(tint, np.float32) * .85 + a * .15
    out = np.where(top[..., None], dyed, a * .72)
    return np.clip(out, 0, 1)


def tex_of(p):
    n = p.material.get('mapDiffuse')
    return os.path.join(p.tex_dir, n) if n else None


def main():
    rows = len(P)
    # atlas: 2 people per row, each 1024x512
    W, Hh = 2048, ((rows + 1) // 2) * 512
    atlas = np.zeros((Hh, W, 4), np.float32)
    atlas[..., 3] = 1
    people = []
    T = None
    for i, (sex, race, (age, mus, wei, hei), clothes, shoes, hair, hat, act) in enumerate(P):
        base = mh.Base()
        T = T or mh.Targets(len(base.verts0))
        f = mh.macro_factors(gender=1.0 if sex == 'm' else 0.0, age=age, muscle=mus, weight=wei, height=hei, proportions=.7,
                             african=float(race == 'a'), asian=float(race == 's'), caucasian=float(race == 'c'))
        V = T.apply(base.verts0, T.weights(f, mh.expand_modifiers({}, T.groups())))
        sk = base.skeleton(V)
        scale = (V.max(0) - V.min(0)) / (base.verts0.max(0) - base.verts0.min(0))
        hidden = np.zeros(len(V), bool)
        x0, y0 = (i % 2) * 1024, (i // 2) * 512
        parts = []  # (part, cell rect, ratio)

        def put(a, rx, ry):
            hh, ww = a.shape[:2]
            atlas[y0 + ry:y0 + ry + hh, x0 + rx:x0 + rx + ww, :a.shape[2]] = a
            return (x0 + rx, y0 + ry, ww, hh)

        for n, tint in clothes:
            p = mh.load_proxy('clothes', n, V, scale)
            if p.delete_verts.size:
                hidden |= p.delete_verts
            parts.append((p, put(dress(tex_of(p), n, tint), 512, 0), 1500))
        p = mh.load_proxy('clothes', shoes, V, scale)
        if p.delete_verts.size:
            hidden |= p.delete_verts
        parts.append((p, put(cell(tex_of(p), 128, 128), 512, 256), 260))
        if hat:
            p = mh.load_proxy('clothes', hat, V, scale)
            parts.append((p, put(cell(tex_of(p), 128, 128, (.15, .15, .17)), 512, 384), 220))
        p = mh.load_proxy('hair', hair[0], V, scale)
        parts.append((p, put(cell(tex_of(p), 256, 256, hair[1], True), 640, 256), 900))
        p = mh.load_proxy('eyes', 'HighPolyEyes', V, scale)
        keep = [k for k, uv in enumerate(p.face_uvs) if not (p.uvs[uv][:, 0].min() > .85 and p.uvs[uv][:, 1].max() < .15)]
        p.faces, p.face_uvs = [p.faces[k] for k in keep], [p.face_uvs[k] for k in keep]
        parts.append((p, put(cell(tex_of(p), 128, 128), 896, 256), 90))
        body = base.body_part(V, hidden)
        ag = 'young' if age < .6 else 'middleage'
        parts.append((body, put(cell(mh.skin_texture(f"{ag}_{SKIN[race]}_{'male' if sex == 'm' else 'female'}"), 512, 512), 0, 0), 1100))

        order = list(B.GAME_BONES)
        bones = {n: (np.array(B.joint(h, sk)), np.array(B.joint(t, sk)), par) for n, (h, t, par) in B.GAME_BONES.items()}
        M = B.fist_transforms(sk, .8 if act in ('pump', 'crossed') else .35)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        pos, uv, top_, w_, idx = [], [], [], [], []
        nv = 0
        for p, (cx, cy, cw, ch), budget in parts:
            B.apply_fist(p, base, M)
            top, w4 = B.remap_weights(p, base, sk, order)
            used = sorted({v for f in p.faces for v in f})
            rm = {v: k for k, v in enumerate(used)}
            me = bpy.data.meshes.new('m')
            me.from_pydata([tuple(p.verts[v]) for v in used], [], [[rm[v] for v in f] for f in p.faces])
            ul = me.uv_layers.new(name='u')
            ul.data.foreach_set('uv', np.array([p.uvs[k] for fu in p.face_uvs for k in fu], np.float32).ravel())
            ob = bpy.data.objects.new('m', me)
            bpy.context.scene.collection.objects.link(ob)
            gs = [ob.vertex_groups.new(name=n) for n in order]
            for a, v in enumerate(used):
                for k in range(4):
                    if w4[v, k] > .01:
                        gs[top[v, k]].add([a], float(w4[v, k]), 'REPLACE')
            bpy.context.view_layer.objects.active = ob
            n = sum(len(q.vertices) - 2 for q in me.polygons)
            if n > budget:
                d = ob.modifiers.new('d', 'DECIMATE')
                d.ratio = budget / n
                bpy.ops.object.modifier_apply(modifier='d')
            t = ob.modifiers.new('t', 'TRIANGULATE')
            bpy.ops.object.modifier_apply(modifier='t')
            me = ob.data
            co = np.array([v.co[:] for v in me.vertices])
            ww = np.zeros((len(co), len(order)))
            for v in me.vertices:
                for g in v.groups:
                    ww[v.index, g.group] = g.weight
            ww /= np.maximum(ww.sum(1, keepdims=True), 1e-6)
            seen = {}
            for q in me.polygons:
                for li in q.loop_indices:
                    vi = me.loops[li].vertex_index
                    u = me.uv_layers[0].data[li].uv
                    key = (vi, round(u[0], 4), round(u[1], 4))
                    if key not in seen:
                        seen[key] = nv
                        nv += 1
                        pos.append(co[vi])
                        w_.append(ww[vi])
                        uu, vv = np.clip(u[0], .004, .996), np.clip(u[1], .004, .996)
                        uv.append(((cx + uu * cw) / W, (cy + (1 - vv) * ch) / Hh))
                    idx.append(seen[key])
        pos, w_ = np.array(pos), np.array(w_)
        floor = pos[:, 1].min()
        # real statures: the macro sliders alone gave 1.4 to 2.2 m people
        size = ((17.4 + 1.6 * hei) if sex == 'm' else (16.2 + 1.4 * hei)) / (V[:, 1].max() - V[:, 1].min())
        frames = []
        for a in ACT[act]:
            R, H = pose_mats(order, bones, a)
            out = np.zeros_like(pos)
            for k, n in enumerate(order):
                out += w_[:, k:k + 1] * ((pos - bones[n][0]) @ R[n].T + H[n])
            out[:, 1] += a['y'] * 10 - floor
            tri = np.array(idx).reshape(-1, 3)
            fn = np.cross(out[tri[:, 1]] - out[tri[:, 0]], out[tri[:, 2]] - out[tri[:, 0]])
            # smooth over uv seams: accumulate on welded positions
            kx = {}
            wel = np.array([kx.setdefault(tuple(np.round(q, 3)), len(kx)) for q in pos])
            acc = np.zeros((len(kx), 3))
            for c in range(3):
                np.add.at(acc, wel[tri[:, c]], fn)
            nn = acc[wel]
            nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
            frames.append((out * .1 * size, nn))
        b64 = lambda a: base64.b64encode(a.tobytes()).decode()
        q = lambda a: np.round(a / 2.6 * 32767).astype(np.int16)
        n8 = lambda a: np.round(a * 127).astype(np.int8)
        people.append(dict(act=act, n=len(pos), t=len(idx) // 3, a=b64(q(frames[0][0])), b=b64(q(frames[1][0])), na=b64(n8(frames[0][1])), nb=b64(n8(frames[1][1])),
                           uv=b64(np.round(np.array(uv) * 65535).astype(np.uint16)), i=b64(np.array(idx, np.uint16))))
        print('PERSON', i, act, len(pos), 'verts', len(idx) // 3, 'tris', 'height', round(float(frames[0][0][:, 1].max()), 2), flush=True)
    json.dump(dict(range=2.6, people=people), open(f'{OUT}/crowd.json', 'w'))
    im = Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8), 'RGBA')
    im.save(f'{OUT}/crowd.webp', quality=82, method=6)
    print(im.size, os.path.getsize(f'{OUT}/crowd.json') // 1024, 'KB json', os.path.getsize(f'{OUT}/crowd.webp') // 1024, 'KB atlas')


main()
