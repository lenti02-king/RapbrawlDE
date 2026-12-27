// Native clip playback (D56): a library animation drives the model's own bones directly - every bone the clip has,
// including three spine joints, clavicles, wrists and fingers. No 17-joint reference pose, no Euler rows, no spring.
// Rest poses differ (library: T-pose, our models: A-pose): each bone gets a constant alignment, built down the chain.
import * as THREE from 'three';

export const SRC_BONES = [
  'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  ...['l', 'r'].flatMap((s) => [
    `clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`,
    ...['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((n) => `${f}_0${n}_${s}`)),
    `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`,
  ]),
];
const IDX = new Map(SRC_BONES.map((b, i) => [b, i]));
export const NB = SRC_BONES.length;
/** Mirrored partner of each bone (left <-> right). */
const SWAP = SRC_BONES.map((b) => IDX.get(b.endsWith('_l') ? b.slice(0, -1) + 'r' : b.endsWith('_r') ? b.slice(0, -1) + 'l' : b)!);

/** One moment of a clip: world rotation change of every bone since the rest pose, pelvis offset in leg lengths. */
export interface NativePose {
  q: Float32Array; // NB * 4
  p: Float32Array; // 3
}
export const newPose = (): NativePose => ({ q: new Float32Array(NB * 4), p: new Float32Array(3) });

/** Rest data of the library skeleton: bone and tip positions (metres). */
export interface SrcRest {
  pos: Record<string, [number, number, number]>;
}

export interface NativeClip {
  fps: number;
  n: number;
  q: Float32Array; // n * NB * 4 (world deltas)
  p: Float32Array; // n * 3
}

const _a = new THREE.Quaternion();
const _b = new THREE.Quaternion();

/** Samples a clip at `t` seconds. */
export function sampleNative(c: NativeClip, t: number, loop: boolean, mirror: boolean, out: NativePose): NativePose {
  const last = c.n - 1;
  let f = t * c.fps;
  f = loop ? ((f % last) + last) % last : Math.max(0, Math.min(last, f));
  const i = Math.min(last - 1, Math.floor(f));
  const k = f - i;
  for (let b = 0; b < NB; b++) {
    const s = (mirror ? SWAP[b] : b) * 4;
    _a.fromArray(c.q, i * NB * 4 + s).slerp(_b.fromArray(c.q, (i + 1) * NB * 4 + s), k);
    if (mirror) _a.set(_a.x, -_a.y, -_a.z, _a.w); // reflection at x = 0
    _a.toArray(out.q, b * 4);
  }
  for (let a = 0; a < 3; a++) out.p[a] = (c.p[i * 3 + a] * (1 - k) + c.p[(i + 1) * 3 + a] * k) * (mirror && a === 0 ? -1 : 1);
  return out;
}

/** Library clip (GLB scene + animation) -> baked world deltas. */
export function bakeNative(scene: THREE.Object3D, anim: THREE.AnimationClip, fps = 60): { clip: NativeClip; rest: SrcRest } {
  scene.updateMatrixWorld(true);
  const bones = SRC_BONES.map((b) => scene.getObjectByName(b)!);
  const inv = bones.map((b) => b.getWorldQuaternion(new THREE.Quaternion()).invert());
  const rest: SrcRest = { pos: {} };
  scene.traverse((o) => (rest.pos[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray() as [number, number, number]));
  const leg = rest.pos.pelvis[1];
  const n = Math.max(2, Math.round(anim.duration * fps) + 1);
  const clip: NativeClip = { fps, n, q: new Float32Array(n * NB * 4), p: new Float32Array(n * 3) };
  const mixer = new THREE.AnimationMixer(scene);
  const act = mixer.clipAction(anim);
  act.setLoop(THREE.LoopOnce, 1);
  act.clampWhenFinished = true;
  act.play();
  const v = new THREE.Vector3();
  for (let f = 0; f < n; f++) {
    mixer.setTime(Math.min(anim.duration - 1e-4, f / fps));
    scene.updateMatrixWorld(true);
    bones.forEach((b, i) => {
      b.getWorldQuaternion(_a).multiply(inv[i]);
      if (f && _a.dot(_b.fromArray(clip.q, ((f - 1) * NB + i) * 4)) < 0) _a.set(-_a.x, -_a.y, -_a.z, -_a.w);
      _a.toArray(clip.q, (f * NB + i) * 4);
    });
    bones[0].getWorldPosition(v);
    for (let a = 0; a < 3; a++) clip.p[f * 3 + a] = (v.getComponent(a) - rest.pos.pelvis[a]) / leg;
  }
  return { clip, rest };
}

/** Model bone -> [library bone, child giving the model bone's direction, library child]. */
const F: [string, string][] = [['Thumb', 'thumb'], ['Index', 'index'], ['Middle', 'middle'], ['Ring', 'ring'], ['Pinky', 'pinky']];
const MAP: Record<string, [string, string | null, string | null]> = {
  Hips: ['pelvis', null, null],
  Spine: ['spine_01', null, null],
  Spine1: ['spine_02', null, null],
  Spine2: ['spine_03', null, null],
  Neck: ['neck_01', null, null],
  Head: ['head', null, null],
};
for (const [S, s] of [['Left', 'l'], ['Right', 'r']]) {
  MAP[`${S}Shoulder`] = [`clavicle_${s}`, null, null];
  MAP[`${S}Arm`] = [`upperarm_${s}`, `${S}ForeArm`, `lowerarm_${s}`];
  MAP[`${S}ForeArm`] = [`lowerarm_${s}`, `${S}Hand`, `hand_${s}`];
  MAP[`${S}Hand`] = [`hand_${s}`, `${S}HandMiddle1`, `middle_01_${s}`];
  for (const [M, m] of F)
    for (const n of [1, 2, 3]) MAP[`${S}Hand${M}${n}`] = [`${m}_0${n}_${s}`, `${S}Hand${M}${n + 1}`, n < 3 ? `${m}_0${n + 1}_${s}` : `${m}_04_leaf_${s}`];
  // mitten hands (tools/meshy/skin.py): one two-bone finger block + thumb
  MAP[`${S}HandFingers1`] = [`middle_01_${s}`, `${S}HandFingers2`, `middle_02_${s}`];
  MAP[`${S}HandFingers2`] = [`middle_03_${s}`, null, null];
  MAP[`${S}HandThumb`] = [`thumb_02_${s}`, null, null];
  MAP[`${S}UpLeg`] = [`thigh_${s}`, `${S}Leg`, `calf_${s}`];
  MAP[`${S}Leg`] = [`calf_${s}`, `${S}Foot`, `foot_${s}`];
  MAP[`${S}Foot`] = [`foot_${s}`, null, null];
  MAP[`${S}ToeBase`] = [`ball_${s}`, null, null];
}

const canon = (n: string) => n.replace(/^.*?(mixamorig\d*[:_]?)/i, '').replace(/^.*[:|]/, '');

interface Driven {
  bone: THREE.Object3D;
  src: number; // -1: keeps its rest rotation
  rest: THREE.Quaternion; // aligned world rest (model space)
  local: THREE.Quaternion;
  world: THREE.Quaternion;
  parent: number;
}

/** Drives one model (rest pose = its bind pose at construction) with native poses. Model space: +Z forward, y up. */
export class NativeDriver {
  private order: Driven[] = [];
  private hips!: THREE.Object3D;
  private hipsRest = new THREE.Vector3();
  private leg = 1;
  private toParent = new THREE.Matrix4();
  private parentQ = new THREE.Quaternion();

  private tips: THREE.Object3D[];
  /** Metres per unit of model space. */
  private scale: number;

  constructor(
    private space: THREE.Object3D,
    src: SrcRest,
  ) {
    space.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
    const sq = space.getWorldQuaternion(new THREE.Quaternion()).invert();
    const byName = new Map<string, THREE.Object3D>();
    space.traverse((o) => (o as THREE.Bone).isBone && byName.set(canon(o.name), o));
    const pos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const sp = (n: string) => new THREE.Vector3().fromArray(src.pos[n]);
    this.hips = byName.get('Hips')!;
    const align = new Map<THREE.Object3D, THREE.Quaternion>();
    const idx = new Map<THREE.Object3D, number>();
    this.hips.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const m = MAP[canon(o.name)];
      const A = (align.get(o.parent!) ?? new THREE.Quaternion()).clone();
      if (m && m[1] && m[2]) {
        const c = byName.get(m[1]) ?? (m[1].endsWith('HandMiddle1') ? byName.get(m[1].replace('Middle1', 'Fingers1')) : undefined);
        if (c) {
          const dt = pos(c).sub(pos(o)).normalize().applyQuaternion(A);
          const ds = sp(m[2]).sub(sp(m[0])).normalize();
          A.premultiply(new THREE.Quaternion().setFromUnitVectors(dt, ds));
        }
      }
      align.set(o, A);
      idx.set(o, this.order.length);
      const w = o.getWorldQuaternion(new THREE.Quaternion()).premultiply(sq);
      this.order.push({ bone: o, src: m ? IDX.get(m[0])! : -1, rest: A.clone().multiply(w), local: o.quaternion.clone(), world: new THREE.Quaternion(), parent: idx.get(o.parent!) ?? -1 });
    });
    this.hipsRest.copy(pos(this.hips));
    this.scale = space.getWorldScale(new THREE.Vector3()).y;
    this.tips = ['LeftHand', 'RightHand', 'LeftToeBase', 'RightToeBase'].map((n) => byName.get(n)!).filter(Boolean);
    const foot = byName.get('LeftFoot')!;
    // leg length of the model against the library's, from the hips to the sole
    this.leg = (this.hipsRest.y - pos(foot).y) / (src.pos.pelvis[1] - src.pos.foot_l[1]) * src.pos.pelvis[1];
    const hp = this.hips.parent!;
    this.toParent.copy(hp.matrixWorld).invert().multiply(space.matrixWorld);
    this.parentQ.copy(sq).multiply(hp.getWorldQuaternion(new THREE.Quaternion()));
  }

  /** Poses the model; `forward` moves the whole body (metres) along its facing. */
  apply(p: NativePose, forward = 0): void {
    for (const d of this.order) {
      const pq = d.parent < 0 ? this.parentQ : this.order[d.parent].world;
      if (d.src < 0) {
        d.bone.quaternion.copy(d.local);
        d.world.copy(pq).multiply(d.local);
        continue;
      }
      d.world.fromArray(p.q, d.src * 4).multiply(d.rest);
      d.bone.quaternion.copy(_a.copy(pq).invert().multiply(d.world));
    }
    this.at.set(this.hipsRest.x + p.p[0] * this.leg, this.hipsRest.y + p.p[1] * this.leg, this.hipsRest.z + p.p[2] * this.leg + forward / this.scale);
    this.hips.position.copy(this.at).applyMatrix4(this.toParent);
  }
  private at = new THREE.Vector3();

  /** Raises the body (metres). */
  lift(h: number): void {
    this.at.y += h / this.scale;
    this.hips.position.copy(this.at).applyMatrix4(this.toParent);
  }

  /** Farthest forward point of fists and feet in the current pose (metres from the root). */
  reach(): number {
    this.space.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(this.space.matrixWorld).invert();
    let z = 0;
    for (const t of this.tips) z = Math.max(z, t.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv).z);
    return z * this.scale + 0.07;
  }

  /** Finger rotations of a pose (closed fists for clips without fingers). */
  hands(p: NativePose): { bone: THREE.Object3D; q: THREE.Quaternion }[] {
    const keep = this.order.map((d) => d.bone.quaternion.clone());
    const hip = this.hips.position.clone();
    this.apply(p);
    const out = this.order.filter((d) => /Hand(Thumb|Index|Middle|Ring|Pinky|Fingers)\d?$/.test(canon(d.bone.name))).map((d) => ({ bone: d.bone, q: d.bone.quaternion.clone() }));
    this.order.forEach((d, i) => d.bone.quaternion.copy(keep[i]));
    this.hips.position.copy(hip);
    return out;
  }
}
