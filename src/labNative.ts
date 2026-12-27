// /?lab=native&id=karat&clip=fighting-idle&mirror=1&game=idle : the same library clip through the game's pose pipeline
// (left) and played natively on the model (right). window.__nat.shot(tSeconds, gameFrame)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CC0_CLIPS, CC0_JOINTS } from './render/anims/cc0/clips';
import { buildCharacter } from './render/characters';
import { NativeDriver, bakeNative, newPose, sampleNative } from './render/native';
import { Clip, toArr, type PoseDef } from './render/pose';
import { POSE_LEN } from './render/rig';

export async function nativeLab(canvas: HTMLCanvasElement): Promise<void> {
  const P = new URLSearchParams(location.search);
  const id = P.get('id') ?? 'karat';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8f98);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(2, 4, 3);
  scene.add(sun, new THREE.GridHelper(10, 20, 0x444444, 0x666666));
  const cam = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.1, 50);
  const rigs = [buildCharacter(id, 0), buildCharacter(id, 0)];
  rigs.forEach((r, i) => {
    r.apply(toArr({}), 1);
    r.root.position.x = i ? 0.95 : -0.95;
    scene.add(r.root);
  });
  // rest pose for the driver: a fresh rig's skeleton before any pose
  const fresh = buildCharacter(id, 0);
  const model = fresh.root.children[0];
  scene.remove(rigs[1].root);
  fresh.root.position.x = 0.95;
  scene.add(fresh.root);
  const loader = new GLTFLoader();
  let cur: { drv: NativeDriver; clip: ReturnType<typeof bakeNative>['clip'] } | null = null;
  let drv: NativeDriver | null = null;
  const load = async (name: string) => {
    const g = await loader.loadAsync(`test-models/m2m/${name}.glb`);
    const b = bakeNative(g.scene, g.animations[0]);
    fresh.root.position.x = 0;
    drv ??= new NativeDriver(model, b.rest);
    fresh.root.position.x = 0.95;
    cur = { drv, clip: b.clip };
  };
  const pose = newPose();
  const arr = new Float32Array(POSE_LEN);
  const shot = (t: number, mirror: boolean, game?: string, gf = 0, view = 'body', yaw = 0) => {
    if (game) {
      const c = CC0_CLIPS[game];
      new Clip(
        c.rows.map((r, i) => {
          const j: PoseDef['j'] = {};
          CC0_JOINTS.forEach((n, k) => (j![n] = [r[3 + k * 3], r[4 + k * 3], r[5 + k * 3]]));
          return { f: i * c.step, p: { x: r[0], y: r[1], rot: r[2], j } };
        }),
        undefined,
        true,
      ).sample(gf, arr);
      rigs[0].apply(arr, 1);
    }
    cur!.drv.apply(sampleNative(cur!.clip, t, false, mirror, pose));
    const a = (yaw * Math.PI) / 180;
    for (const r of [rigs[0].root, fresh.root]) r.rotation.y = a;
    scene.updateMatrixWorld(true);
    if (view === 'body') {
      cam.position.set(0, 1.1, 6.2);
      cam.lookAt(0, 0.95, 0);
    }
    renderer.setScissorTest(false);
    if (view === 'body') renderer.render(scene, cam);
    else {
      // both hands of each figure side by side
      renderer.setScissorTest(true);
      const w = innerWidth / 4;
      const c2 = new THREE.PerspectiveCamera(20, w / innerHeight, 0.05, 20);
      [rigs[0].root, fresh.root].forEach((root, i) =>
        ['LeftHand', 'RightHand'].forEach((h, k) => {
          let b: THREE.Object3D | null = null;
          root.traverse((o) => ((o as THREE.Bone).isBone && o.name.replace(/^mixamorig:?/, '') === h ? (b = o) : 0));
          const p = b!.getWorldPosition(new THREE.Vector3());
          c2.position.copy(p).add(new THREE.Vector3(0.5, 0.15, 0.9));
          c2.lookAt(p);
          renderer.setViewport((i * 2 + k) * w, 0, w, innerHeight);
          renderer.setScissor((i * 2 + k) * w, 0, w, innerHeight);
          renderer.render(scene, c2);
        }),
      );
      renderer.setViewport(0, 0, innerWidth, innerHeight);
    }
    return true;
  };
  await load(P.get('clip') ?? 'fighting-idle');
  (window as unknown as { __nat: unknown }).__nat = { load, shot };
}
