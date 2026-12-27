"""Poly Haven models (CC0) -> light game props for the all-round arenas (public/assets/arena/real/props/<id>.glb).
Usage: .cache/py311/bin/python tools/arena/realprops.py <download dir> [id ..]   (downloads what is missing, 1K maps)"""
import json, os, subprocess, sys
import bpy
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public/assets/arena/real/props')
# id: (triangles, texture size)
PROPS = {
    'Barrel_01': (1400, 512), 'barrel_03': (1000, 512), 'barrel_stove': (2400, 512), 'concrete_road_barrier_02': (1500, 512),
    'wooden_crate_02': (1200, 512), 'old_military_crate': (1800, 512), 'metal_trash_can': (1800, 512), 'old_tyre': (1200, 512),
    'trashbag': (1200, 512), 'cardboard_box_01': (900, 512), 'portable_generator': (3500, 512), 'boombox': (2500, 512),
    'plastic_monobloc_chair_01': (1500, 512), 'street_lamp_02': (3000, 512), 'flood_lights': (4500, 512), 'exterior_aircon_unit': (2600, 512),
    'utility_box_02': (1800, 512), 'plastic_crate_02': (1500, 512), 'fire_hydrant': (1800, 512), 'covered_car': (5000, 1024), 'metal_tool_chest': (2500, 512),
}


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['curl', '-sSf', '-A', 'asset-fetch/1.0', '-o', path, url], check=True)


def main():
    dl = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    for pid in sys.argv[2:] or PROPS:
        tris, size = PROPS[pid]
        d = os.path.join(dl, pid)
        fetch(f'https://api.polyhaven.com/files/{pid}', f'{d}/files.json')
        g = json.load(open(f'{d}/files.json'))['gltf']['1k']['gltf']
        fetch(g['url'], f'{d}/m.gltf')
        for rel, f in g['include'].items():
            p = os.path.normpath(os.path.join(d, rel))
            assert p.startswith(os.path.normpath(d) + os.sep), rel
            fetch(f['url'], p)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=f'{d}/m.gltf')
        obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
        for o in obs:
            if o.data.users > 1:
                o.data = o.data.copy()
        # variants stand side by side in some files (sizes printed below)
        n = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs)
        for o in obs:
            bpy.context.view_layer.objects.active = o
            if n > tris:
                m = o.modifiers.new('d', 'DECIMATE')
                m.ratio = tris / n
                bpy.ops.object.modifier_apply(modifier='d')
        for im in bpy.data.images:
            if im.size[0] > size:
                im.scale(size, size)
        lo = [min((o.matrix_world @ v.co)[k] for o in obs for v in o.data.vertices) for k in range(3)]
        hi = [max((o.matrix_world @ v.co)[k] for o in obs for v in o.data.vertices) for k in range(3)]
        out = f'{OUT}/{pid}.glb'
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_image_quality=80, export_animations=False)
        print('PROP', pid, n, '->', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs), [round(h - l, 2) for l, h in zip(lo, hi)], 'min', [round(l, 2) for l in lo], len(obs), os.path.getsize(out) // 1024, 'KB')


main()
