// Library clips (tools/mocap/m2m/*.glb: CC0 Mesh2Motion, meshopt removed with tools/mocap/decode-m2m.mjs) -> src/render/anims/native/clips.json for the native
// player (D56).  npx tsx scripts/bake-native.ts
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { NB, SRC_BONES, bakeNative } from '../src/render/native';

const CLIPS = ['fighting-idle', 'fighting-left-jab', 'fighting-right-jab', 'melee-hook', 'kick-side', 'kick-spin', 'kick-front', 'kick-roundhouse',
  'hit-head', 'hit-chest', 'hit-knockback', 'death-c', 'laytoidle', 'defend', 'jog', 'walk-backwards', 'strafe-left', 'strafe-right',
  'dodge-left', 'dodge-right', 'dodge-back', 'dizzy', 'victory-fist-pump'];
(globalThis as { self?: unknown }).self ??= globalThis;
const out: Record<string, unknown> = {};
let rest: Record<string, number[]> = {};
const b64 = (a: Int16Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
for (const name of CLIPS) {
  const buf = readFileSync(`tools/mocap/m2m/${name}.glb`);
  const g = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
  const { clip, rest: r } = bakeNative(g.scene, g.animations[0], 30);
  if (!Object.keys(rest).length) for (const b of [...SRC_BONES, ...SRC_BONES.filter((x) => /_03_[lr]$/.test(x)).map((x) => x.replace('_03_', '_04_leaf_'))]) if (r.pos[b]) rest[b] = r.pos[b].map((v) => +v.toFixed(4));
  // ground speed of the clip: how fast the lower (standing) foot travels against the body (leg lengths per second)
  const mixer = new THREE.AnimationMixer(g.scene);
  mixer.clipAction(g.animations[0]).play();
  const feet = ['ball_l', 'ball_r'].map((n) => g.scene.getObjectByName(n)!);
  const pel = g.scene.getObjectByName('pelvis')!;
  let prev: THREE.Vector3[] | null = null;
  let sum = 0, cnt = 0;
  for (let t = 0; t < g.animations[0].duration - 0.02; t += 1 / 60) {
    mixer.setTime(t);
    g.scene.updateMatrixWorld(true);
    const p0 = pel.getWorldPosition(new THREE.Vector3());
    const now = feet.map((f) => f.getWorldPosition(new THREE.Vector3()));
    const low = now[0].y < now[1].y ? 0 : 1;
    const rel = now.map((v) => v.clone().sub(p0));
    if (prev) { sum += Math.hypot(rel[low].x - prev[low].x, rel[low].z - prev[low].z) * 60; cnt++; }
    prev = rel;
  }
  out[name] = {
    n: clip.n, v: +(sum / cnt / r.pos.pelvis[1]).toFixed(3),
    q: b64(Int16Array.from(clip.q, (v) => Math.round(v * 32767))),
    p: b64(Int16Array.from(clip.p, (v) => Math.round(v * 8192))),
  };
  console.log(name, clip.n, 'speed', (sum / cnt / r.pos.pelvis[1]).toFixed(2), 'pelvis z', Math.min(...clip.p.filter((_, i) => i % 3 === 2)).toFixed(2), Math.max(...clip.p.filter((_, i) => i % 3 === 2)).toFixed(2));
}
writeFileSync('src/render/anims/native/clips.json', JSON.stringify({ fps: 30, bones: NB, rest, clips: out }));
