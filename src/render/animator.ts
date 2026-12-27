// Turns simulation state into poses. Pure presentation: reads GameState, never writes it.
import type { Reaction } from '../core/defs';
import { UNITS_PER_METER } from '../core/math';
import { getFighter, getMove } from '../core/registry';
import { RULES } from '../core/sim';
import type { FighterState, GameState } from '../core/state';
import { BRICK_ANIMS } from './anims/brick';
import type { AnimSet } from './anims/types';
import { VOLT_ANIMS } from './anims/volt';
import { JAZEEK_ANIMS } from './anims/jazeek';
import { KARAT_ANIMS } from './anims/karat';
import { BONEZ_ANIMS } from './anims/bonez';
import { ROUNDHOUSE_FAST, ROUNDHOUSE_SHORT, SIDE_KICK, SIDE_KICK_LEAD, SPIN_KICK_HIGH, withCombat } from './anims/cc0';
import { withReach } from './anims/reach';
import { BON_MOVES, JAZ_MOVES, LACA_MOVES, MANU_MOVES } from './anims/roster11';
import * as THREE from 'three';
import { type Clip, compose, lerpPose, poseJointQ, type PoseDef, stabilizeHead, toArr, writeJointQ } from './pose';
import { type MotionClips, motionClips } from './anims/motion';
import { JOINTS, POSE_LEN, R_ROT, R_X, R_Y, R_YAW, JOINT_INDEX, S_AL, S_AR, S_LL, S_LR, S_SQ, type JointName } from './rig';

/** Manuellsen's high boxing guard (D43): fists at the chin, forearms up, chin tucked. */
const MANU_GUARD: PoseDef = {
  aim: { shL: [0.45, -0.85, -0.1], elL: [0.55, 0.83, 0.06], shR: [0.35, -0.9, 0.2], elR: [0.45, 0.88, -0.12] },
  j: { neck: [0, -2, -4], head: [0, -4, -12] },
};

export const ANIM_SETS: Record<string, AnimSet> = {
  volt: VOLT_ANIMS,
  brick: BRICK_ANIMS,
  // D43: the PO's modelle-3 fighters; strikes fitted to each model's reach (anims/reach.ts). The boxer moves like
  // Bonez, the street kid like Jazeek (same move keys)
  jazeek: withReach(withCombat({ ...JAZEEK_ANIMS, moves: { ...JAZEEK_ANIMS.moves, ...JAZ_MOVES } }, { jaz_5H: SIDE_KICK_LEAD }), 'jazeek'),
  bonez: withReach({ ...BONEZ_ANIMS, moves: { ...BONEZ_ANIMS.moves, ...BON_MOVES } }, 'bonez'),
  manuellsen: withReach({ ...BONEZ_ANIMS, id: 'manuellsen', stance: compose(BONEZ_ANIMS.stance, MANU_GUARD), moves: { ...BONEZ_ANIMS.moves, ...MANU_MOVES } }, 'manuellsen'),
  lacazette: withReach({ ...JAZEEK_ANIMS, id: 'lacazette', moves: { ...JAZEEK_ANIMS.moves, ...LACA_MOVES } }, 'lacazette'),
  // S16: Jazeek Cartoon = Jazeek's clips, fitted to its own model's reach
  jazeektoon: withReach(withCombat({ ...JAZEEK_ANIMS, id: 'jazeektoon', moves: { ...JAZEEK_ANIMS.moves, ...JAZ_MOVES } }, { jaz_5H: ROUNDHOUSE_SHORT }), 'jazeektoon'),
  // S19: 18 Karat = Jazeek's athletic set with motion-captured kicks (anims/karat.ts)
  karat: withReach(withCombat(KARAT_ANIMS, { jaz_5H: SIDE_KICK, jaz_LLL: ROUNDHOUSE_FAST, jaz_2LH: SPIN_KICK_HIGH }), 'karat'),
};

const DEG = Math.PI / 180;
/** Poses borrowed from another fighter's set (throws, cinematics) assume that fighter's hip
 *  height; correct lying/flying poses for this rig's own pivot. */
export function fixPivot(out: Float32Array, authoredPivot: number | undefined, ownPivot: number | undefined): void {
  if (authoredPivot === undefined || ownPivot === undefined) return;
  out[R_Y] += (authoredPivot - ownPivot) * Math.abs(Math.sin(out[R_ROT] * DEG));
}

type Cached = Record<string, Float32Array>;
const cache = new Map<AnimSet, Cached>();
function poses(set: AnimSet): Cached {
  let c = cache.get(set);
  if (!c) {
    c = { stance: toArr(set.stance) };
    for (const [k, v] of Object.entries(set.r)) c[k] = toArr(v);
    cache.set(set, c);
  }
  return c;
}

/** Poses for the session 8 mechanics (Mic-Duell strain, Wand-Splat, dizzy at match point), derived per set. */
const extraCache = new Map<AnimSet, Cached>();
function extras(set: AnimSet): Cached {
  let c = extraCache.get(set);
  if (!c) {
    const st = set.stance;
    // both lean in over the mic between them: lead arm forward-up gripping, rear fist cocked, legs braced
    const clash = compose(st, {
      x: 0.12,
      y: -0.06,
      aim: { shL: [1, 0.35, 0.1], elL: [1, 0.45, 0.05], face: 0.6 },
      j: { hips: [0, -10, 0], spine: [0, -4, -18], chest: [0, -12, -12], shR: [-20, 0, 40], elR: [0, 0, 130], thL: [6, 20, 40], knL: [0, 0, -50], thR: [-8, 18, -34], knR: [0, 0, -10] },
    });
    // splattered on the wall (back to the wall): arms and legs spread, head lolling, squashed flat
    const splat = compose(set.r.juggle, {
      rot: 0,
      s: { sq: 0.12 },
      aim: { shL: [-0.2, 0.9, -0.5], elL: [-0.3, 1, -0.4], shR: [-0.2, 0.9, 0.5], elR: [-0.3, 1, 0.4], thL: [-0.1, -1, -0.45], knL: [0, -1, -0.5], thR: [-0.1, -1, 0.45], knR: [0, -1, 0.5] },
      j: { spine: [0, 0, 8], chest: [0, 0, 6], neck: [0, 18, 10], head: [0, 20, 18] },
    });
    const dizzyA = compose(set.r.hitHigh, {
      x: -0.03,
      rot: 6,
      j: { head: [0, 18, 18], neck: [0, 10, 8], shL: [40, 0, -12], elL: [0, 0, 24], shR: [-40, 0, -14], elR: [0, 0, 26], knL: [0, 0, -40], knR: [0, 0, -36] },
    });
    const dizzyB = compose(dizzyA, { rot: -6, j: { head: [0, -18, 20], neck: [0, -10, 8] } });
    c = { clash: toArr(clash), splat: toArr(splat), dizzyA: toArr(dizzyA), dizzyB: toArr(dizzyB) };
    extraCache.set(set, c);
  }
  return c;
}

const motionCache = new Map<AnimSet, MotionClips>();
/** Movement and reaction clips for a set: generated from its poses (anims/motion.ts), overridable per fighter. */
export function motionOf(set: AnimSet): MotionClips {
  let m = motionCache.get(set);
  if (!m) {
    const def = getFighter(set.id);
    // default step: one step every ~0.2 s at walk speed, clamped to what the legs can show
    const step = Math.min(0.55, Math.max(0.3, (def.walkF / UNITS_PER_METER) * 60 * 0.2));
    const walk = set.walk ?? { step, bob: 0.025, lift: 22, twist: 6, lean: -3 };
    m = { ...motionClips(set.stance, set.r, walk, { dashF: def.dashF.frames, dashB: def.dashB.frames, jumpSquat: def.jumpSquat }), ...set.motion };
    motionCache.set(set, m);
  }
  return m;
}

/** Optional external override (used by cinematics). Return true if it wrote `out`. */
export type PoseOverride = (s: GameState, idx: number, out: Float32Array) => boolean;

const wrap180 = (d: number) => d - 360 * Math.round(d / 360);
const RAD = Math.PI / 180;
const NJ = JOINTS.length;
/** Joint index of each joint's mirror partner (shL <-> shR, ...; the spine chain mirrors onto itself). */
const MIRROR_OF = JOINTS.map((n) => JOINT_INDEX[(/[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n) as JointName]);
const _mir = new Float32Array(POSE_LEN);

/** Lateral mirror of a pose: left and right swapped and reflected through the body's sagittal plane (z -> -z). For
 *  the ZYX joint Eulers the reflection keeps the z angle and negates x and y; the root yaw flips, the roll stays. */
function mirrorPose(src: Float32Array, out: Float32Array): Float32Array {
  for (let i = 0; i < NJ; i++) {
    const m = MIRROR_OF[i] * 3;
    out[i * 3] = -src[m];
    out[i * 3 + 1] = -src[m + 1];
    out[i * 3 + 2] = src[m + 2];
  }
  for (let i = NJ * 3; i < POSE_LEN; i++) out[i] = src[i];
  out[R_YAW] = -src[R_YAW];
  out[S_AL] = src[S_AR];
  out[S_AR] = src[S_AL];
  out[S_LL] = src[S_LR];
  out[S_LR] = src[S_LL];
  return out;
}
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _ax = new THREE.Vector3();

/** Quintic offset decay (Bollo 2016) for one scalar: offset x0, offset velocity v0 (per frame), blend length T. */
function quintic(co: Float32Array, k: number, x0: number, v0: number, T: number): number {
  const sg = x0 < 0 ? -1 : 1;
  x0 *= sg;
  v0 *= sg;
  if (v0 > 0) v0 = 0; // moving away from the target: do not extrapolate further away
  if (v0 < 0) T = Math.min(T, (-5 * x0) / v0); // arrive without overshoot
  T = Math.max(1, T);
  const a0 = Math.max(0, (-8 * v0 * T - 20 * x0) / (T * T));
  const T2 = T * T;
  co[k] = (-(a0 * T2 + 6 * v0 * T + 12 * x0) / (2 * T2 * T2 * T)) * sg;
  co[k + 1] = ((3 * a0 * T2 + 16 * v0 * T + 30 * x0) / (2 * T2 * T2)) * sg;
  co[k + 2] = (-(3 * a0 * T2 + 12 * v0 * T + 20 * x0) / (2 * T2 * T)) * sg;
  co[k + 3] = a0 * 0.5 * sg;
  co[k + 4] = v0 * sg;
  co[k + 5] = x0 * sg;
  return T;
}
const poly = (co: Float32Array, k: number, t: number) => {
  const t2 = t * t;
  return co[k] * t2 * t2 * t + co[k + 1] * t2 * t2 + co[k + 2] * t2 * t + co[k + 3] * t2 + co[k + 4] * t + co[k + 5];
};

/**
 * Inertialized transitions (S13, PO: "sehr flüssig, keine Glitches"). Instead of cross-fading from a frozen snapshot
 * (the pose stops dead, then slides linearly: a visible snap on both ends), the new animation plays at once and the
 * difference to the pose on screen - offset AND its velocity - decays to zero along a quintic (Bollo 2016): motion
 * keeps its momentum through the switch, no velocity jump, no overshoot. Joints decay as a rotation about one fixed
 * axis (quaternion offset), so a turn never unwinds the long way round; root and deformation channels as scalars.
 */
class Inertializer {
  private co = new Float32Array(POSE_LEN * 6);
  private T = new Float32Array(POSE_LEN);
  private axis = new Float32Array(NJ * 3);
  private t = 0;
  active = false;

  /** source = pose on screen, vel = per-frame velocity of its scalar channels, angVel = per-joint angular velocity
   *  (deg/frame, axis * rate), target = the new animation's pose now. */
  start(source: Float32Array, vel: Float32Array, angVel: Float32Array, target: Float32Array, blend: number): void {
    for (let j = 0; j < NJ; j++) {
      poseJointQ(source, j, _q1);
      poseJointQ(target, j, _q2);
      _q3.copy(_q1).multiply(_q2.invert()); // offset: source = offset * target
      if (_q3.w < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w);
      const ang = (2 * Math.acos(Math.min(1, _q3.w))) / RAD;
      if (ang < 0.05) {
        this.T[j] = 0;
        continue;
      }
      const sn = Math.sqrt(Math.max(1e-12, 1 - _q3.w * _q3.w));
      const ax = _q3.x / sn;
      const ay = _q3.y / sn;
      const az = _q3.z / sn;
      this.axis[j * 3] = ax;
      this.axis[j * 3 + 1] = ay;
      this.axis[j * 3 + 2] = az;
      const v0 = angVel[j * 3] * ax + angVel[j * 3 + 1] * ay + angVel[j * 3 + 2] * az;
      this.T[j] = quintic(this.co, j * 6, ang, v0, blend);
    }
    for (let i = NJ * 3; i < POSE_LEN; i++) {
      let x0 = source[i] - target[i];
      if (i === R_ROT || i === R_YAW) x0 = wrap180(x0);
      if (Math.abs(x0) < 1e-5) {
        this.T[i] = 0;
        continue;
      }
      this.T[i] = quintic(this.co, i * 6, x0, vel[i], blend);
    }
    this.t = 0;
    this.active = true;
  }

  /** Adds the decaying offset onto `out` (the new animation's pose), advancing by `frames`. */
  apply(out: Float32Array, frames: number): void {
    if (!this.active) return;
    this.t += frames;
    const t = this.t;
    let live = false;
    for (let j = 0; j < NJ; j++) {
      if (t >= this.T[j]) continue;
      live = true;
      const ang = poly(this.co, j * 6, t);
      _ax.set(this.axis[j * 3], this.axis[j * 3 + 1], this.axis[j * 3 + 2]);
      _q1.setFromAxisAngle(_ax, ang * RAD);
      poseJointQ(out, j, _q2);
      _q1.multiply(_q2);
      writeJointQ(_q1, out, j, out[j * 3], out[j * 3 + 1], out[j * 3 + 2]);
    }
    for (let i = NJ * 3; i < POSE_LEN; i++) {
      if (t >= this.T[i]) continue;
      live = true;
      out[i] += poly(this.co, i * 6, t);
    }
    this.active = live;
  }
}

/**
 * Output smoothing (S13): a critically damped spring follows the animated pose (exact solution, any frame time).
 * Joints follow as rotations (offset to the target as axis-angle, decayed with its angular velocity), root and
 * deformation channels as scalars. omega = 2/frame: a one-frame jump arrives 59 % / 91 % / 98 % over three frames, so
 * left-over single-frame pops (authored keys, clip ends) become motion while the lag stays under a frame.
 */
class PoseSpring {
  private q = Array.from({ length: NJ }, () => new THREE.Quaternion());
  private w = new Float32Array(NJ * 3); // angular velocity, rad per frame (axis * rate) in the offset space
  private x = new Float32Array(POSE_LEN);
  private v = new Float32Array(POSE_LEN);
  private ready = false;

  reset(p: Float32Array): void {
    for (let j = 0; j < NJ; j++) poseJointQ(p, j, this.q[j]);
    this.w.fill(0);
    this.x.set(p);
    this.v.fill(0);
    this.ready = true;
  }

  /** Moves a scalar channel's filtered value (a re-anchored root: the filter keeps following without a jump). */
  shift(i: number, d: number): void {
    this.x[i] += d;
  }

  /** Filters `target` into `out` (may alias), advancing `frames`. */
  step(target: Float32Array, frames: number, omega: number, out: Float32Array): void {
    if (!this.ready) this.reset(target);
    const t = Math.max(0, frames);
    const ex = Math.exp(-omega * t);
    for (let j = 0; j < NJ; j++) {
      const q = this.q[j];
      poseJointQ(target, j, _q2);
      // offset of the filtered rotation from the target, as an axis-angle vector (rad)
      _q1.copy(q).multiply(_q3.copy(_q2).invert());
      if (_q1.w < 0) _q1.set(-_q1.x, -_q1.y, -_q1.z, -_q1.w);
      const ang = 2 * Math.acos(Math.min(1, _q1.w));
      const sn = Math.sqrt(Math.max(1e-12, 1 - _q1.w * _q1.w));
      const k = ang > 1e-6 ? ang / sn : 0;
      const k3 = j * 3;
      let mag = 0;
      for (let c = 0; c < 3; c++) {
        const e = (c === 0 ? _q1.x : c === 1 ? _q1.y : _q1.z) * k;
        const v = this.w[k3 + c];
        const e1 = (e + (v + omega * e) * t) * ex;
        this.w[k3 + c] = (v - omega * (v + omega * e) * t) * ex;
        _ax.setComponent(c, e1);
        mag += e1 * e1;
      }
      mag = Math.sqrt(mag);
      if (mag > 1e-7) q.setFromAxisAngle(_ax.multiplyScalar(1 / mag), mag).multiply(_q2);
      else q.copy(_q2);
      writeJointQ(q, out, j, target[k3], target[k3 + 1], target[k3 + 2]);
    }
    for (let i = NJ * 3; i < POSE_LEN; i++) {
      let e = this.x[i] - target[i];
      if (i === R_ROT || i === R_YAW) e = wrap180(e);
      const v = this.v[i];
      const e1 = (e + (v + omega * e) * t) * ex;
      this.v[i] = (v - omega * (v + omega * e) * t) * ex;
      this.x[i] = target[i] + e1;
      out[i] = this.x[i];
    }
  }
}

/** States in which a body lies or flies: no visual facing flip until it is upright again. */
// a body on the floor (and getting up from it) keeps its facing: flipping a lying body mirrors it in depth (S13)
/** A falling body drops away from the attacker (m): turning about the hips, its legs swept through the other's. */
const FALL_BACK = 0.35;
const DOWN = new Set(['knockdown', 'juggle', 'airReset', 'ko', 'wallSplat', 'wakeup']);
/** Turn-around length in frames (facing flips): half toward the camera with the old facing, half back with the new. */
const TURN = 12;

/**
 * State -> pose. Each animation (state, move, reaction) is sampled exactly on the sim's frame clock; changes between
 * animations are short cross-fades from the pose on screen (1-8 frames by kind) instead of a permanent lag filter,
 * so strikes keep their snap and holds stay still.
 */
/** Arm joints moved onto the stance guard when an idle loop is layered (AnimSet.idleGuard). */
const UPPER_CH = (['spine', 'chest', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR'] as const).flatMap((j) =>
  [0, 1, 2].map((c) => JOINT_INDEX[j] * 3 + c),
);
const LEG_CH = [...(['hips', 'thL', 'knL', 'ftL', 'thR', 'knR', 'ftR'] as const).flatMap((j) => [0, 1, 2].map((c) => JOINT_INDEX[j] * 3 + c)), R_X];
const GUARD_CH = new Set((['shL', 'elL', 'haL', 'shR', 'elR', 'haR'] as const).flatMap((j) => [0, 1, 2].map((c) => JOINT_INDEX[j] * 3 + c)));
/** Average pose of a clip (sampled every frame). */
function clipMean(c: Clip): Float32Array {
  const acc = new Float32Array(POSE_LEN);
  const tmp = new Float32Array(POSE_LEN);
  const n = Math.max(1, Math.floor(c.length));
  for (let f = 0; f < n; f++) {
    c.sample(f, tmp);
    for (let k = 0; k < POSE_LEN; k++) acc[k] += tmp[k] / n;
  }
  return acc;
}

export class FighterAnimator {
  readonly current = new Float32Array(POSE_LEN);
  /** Final pose handed to the rig: `current` plus the head stabiliser (kept separate so fades start unmodified). */
  readonly final = new Float32Array(POSE_LEN);
  private target = new Float32Array(POSE_LEN);
  /** Pose on screen one frame ago and its per-frame velocity (inertialization needs the motion at the switch). */
  private prev = new Float32Array(POSE_LEN);
  private vel = new Float32Array(POSE_LEN);
  private angVel = new Float32Array(NJ * 3);
  private inert = new Inertializer();
  private spring = new PoseSpring();
  private lastFacing = 0;
  /** Facing the fighter visually has (follows the sim, held while down; see update). */
  visFacing = 0;
  /** Facing the rig is drawn with this frame (the old one during the first half of a turn-around). */
  drawFacing = 0;
  private turnFrom = 0;
  private turnT = 99;
  /** 'cine' while a cinematic poses the fighter. */
  key = '';
  /** Mean pose of the captured idle loop (guard layering). */
  private idleMean: Float32Array | null = null;
  private layerTmp: Float32Array | null = null;
  private lastSf = 0;
  private walkPhase = 0;
  private lastX = 0;
  private init = false;
  private round = -1;
  lastReaction: Reaction = 'high';
  /** Second hit of a repeated move / alternating hit reactions (AnimSet.altMoves, motionAlt). */
  private alt = false;
  private lastMove = '';
  private moveAge = 0;
  /** Visual (smoothed) world position in meters. */
  vx = 0;
  /** Free roam: smoothed turn of the hips into the sideways walk (degrees). */
  private sideYaw = 0;
  vy = 0;
  override: PoseOverride | null = null;
  /** Music beat pulse 0..1, set by the view each frame. */
  beat = 0;

  constructor(
    readonly set: AnimSet,
    private readonly idx: number,
  ) {}

  noteReaction(r: Reaction | undefined): void {
    this.lastReaction = r ?? 'high';
  }

  update(s: GameState, dt: number, time: number, alpha: number): Float32Array {
    const f = s.fighters[this.idx];
    const o = s.fighters[1 - this.idx];
    const P = poses(this.set);
    const M = motionOf(this.set);
    const out = this.target;
    const x = f.x / UNITS_PER_METER;
    const y = f.y / UNITS_PER_METER;
    const frozen = f.hitstop > 0 || s.freeze > 0;
    const a = frozen ? 0 : alpha;
    let key: string = f.state;
    let fade = 4;
    // a new instance of the same animation (next hit of a combo, re-block) restarts from its first frame
    let restart = false;
    this.moveAge += dt * 60;

    if (this.override && this.override(s, this.idx, out)) {
      key = 'cine';
      fade = 3;
    } else {
      switch (f.state) {
        case 'intro':
          this.set.intro.sample(f.sf, out);
          fade = 8;
          break;
        case 'idle':
        case 'crouch': {
          if (f.state === 'idle' && this.set.idleLoop) {
            // captured idle: weight shifts, guard and breathing all come from the recording (looped)
            const L = this.set.idleLoop;
            L.sample((((time * 60 + this.idx * 41) % L.length) + L.length) % L.length, out);
            // layering: the recording's motion around its own mean, moved onto the authored stance (all channels by
            // idleAdditive, the arms at least by idleGuard)
            const add = this.set.idleAdditive ?? 0;
            const g = this.set.idleGuard ?? 0;
            if (add > 0 || g > 0) {
              const mean = (this.idleMean ??= clipMean(L));
              for (let k = 0; k <= R_YAW; k++) {
                const w = Math.max(add, GUARD_CH.has(k) ? g : 0);
                if (w > 0) out[k] += w * (P.stance[k] - mean[k]);
              }
              // legs calmer than the recording (PO: "die Beine zappeln dauerhaft"): only a share of the leg and hip
              // motion around the stance stays - the knees still give with the bounce, the feet stop shuffling
              const legs = this.set.idleLegs ?? 1;
              if (legs < 1) for (const k of LEG_CH) out[k] = P.stance[k] + legs * (out[k] - P.stance[k]);
            }
            fade = this.key.startsWith('walk') ? 5 : 6;
            break;
          }
          out.set(f.state === 'idle' ? P.stance : P.crouch);
          const br = Math.sin(time * 2.6 + this.idx);
          out[JOINT_INDEX.chest * 3 + 2] += br * 2.2;
          out[JOINT_INDEX.shL * 3 + 2] += br * 2;
          out[JOINT_INDEX.shR * 3 + 2] -= br * 1.5;
          out[R_Y] += br * 0.008;
          if (this.set.idleBounce) {
            // smooth bob on the music: the beat value is a decaying pulse (1 on the beat), so recover its phase and use
            // a cosine; a raw pulse dropped the body in a single frame on every beat (looked like a glitch)
            const phase = 1 - Math.cbrt(Math.max(0, Math.min(1, this.beat)));
            const bob = 0.5 + 0.5 * Math.cos(phase * Math.PI * 2);
            out[R_Y] -= bob * this.set.idleBounce;
            out[JOINT_INDEX.knL * 3 + 2] -= bob * 5;
            out[JOINT_INDEX.knR * 3 + 2] -= bob * 5;
            out[JOINT_INDEX.head * 3 + 2] += bob * 2;
          }
          fade = this.key.startsWith('walk') ? 5 : f.state === 'crouch' || this.key === 'crouch' ? 3 : 6;
          break;
        }
        case 'walkF':
        case 'walkB': {
          const fwd = f.state === 'walkF';
          // half a cycle per step: feet travel with the ground instead of paddling
          this.walkPhase += (Math.abs(x - this.lastX) / M.step) * 2;
          const ph = ((this.walkPhase % 4) + 4) % 4;
          (fwd ? M.walkF : M.walkB).sample(ph, out);
          // the captured idle's torso/arm/head motion on top of the walk cycle (the legs stay synced to the ground)
          const wl = this.set.walkLayer ?? 0;
          if (wl > 0 && this.set.idleLoop) {
            const L = this.set.idleLoop;
            const mean = (this.idleMean ??= clipMean(L));
            const tmp = (this.layerTmp ??= new Float32Array(POSE_LEN));
            L.sample((((time * 60 + this.idx * 41) % L.length) + L.length) % L.length, tmp);
            for (const k of UPPER_CH) out[k] += wl * (tmp[k] - mean[k]);
          }
          fade = 4;
          break;
        }
        case 'circle':
        case 'sidestep': {
          // free roam: the hips turn into the walking direction (sideYaw below), the legs walk, the chest and the
          // guard stay on the opponent
          const hop = f.state === 'sidestep';
          const dir = hop ? f.jumpDir : f.side || 1;
          key = `${f.state}${dir}`;
          if (hop) M.dashF.sample(((f.sf + a) * getFighter(f.def).dashF.frames) / RULES.SIDESTEP, out);
          else {
            this.walkPhase += (dt * 60 * getFighter(f.def).walkF * RULES.CIRCLE_PCT) / 100 / UNITS_PER_METER / M.step * 2;
            M.walkF.sample(((this.walkPhase % 4) + 4) % 4, out);
          }
          fade = 4;
          break;
        }
        case 'guard':
          out.set(f.crouching ? P.guardCrouch : P.guardStand);
          key = f.crouching ? 'guardC' : 'guard';
          fade = 2;
          break;
        case 'jumpSquat':
          M.jumpSquat.sample(f.sf + a, out);
          fade = 1;
          break;
        case 'air': {
          const t = Math.min(1, Math.max(0, 0.5 - f.vy / 2400));
          lerpPose(P.airRise, P.airFall, t, out);
          // stretch on the way up, tuck at the apex, reach for the floor on the way down
          const up = Math.max(0, Math.min(1, f.vy / 1500));
          const down = Math.max(0, Math.min(1, -f.vy / 1500));
          out[S_SQ] += -0.16 * up + 0.04 * (1 - up - down) - 0.05 * down;
          fade = 2;
          break;
        }
        case 'land':
          M.land.sample(f.sf + a, out);
          fade = 1;
          break;
        case 'dashF':
          M.dashF.sample(f.sf + a, out);
          fade = 2;
          break;
        case 'dashB':
          M.dashB.sample(f.sf + a, out);
          fade = 2;
          break;
        case 'move': {
          const fresh = this.key !== `move:${f.move}` || f.mf < this.lastSf;
          if (fresh) {
            this.alt = this.lastMove === f.move && this.moveAge < 45 ? !this.alt : false;
            this.lastMove = f.move!;
          }
          this.moveAge = 0;
          const clip = (this.alt ? this.set.altMoves?.[f.move!] : undefined) ?? this.set.moves[f.move!];
          const mv = getMove(f.def, f.move!);
          key = `move:${f.move}`;
          fade = 2;
          if (mv.superFlash && s.freeze > 0 && s.freezeOwner === this.idx) {
            this.set.superFlash.sample(mv.superFlash - s.freeze + alpha, out);
            key = `flash:${f.move}`;
          } else if (clip) {
            clip.sample(f.mf + a, out);
            restart = f.mf < this.lastSf;
          } else out.set(P.stance);
          break;
        }
        case 'blockstun':
          (f.crouching ? M.blockCrouch : M.blockStand).sample(f.sf + a, out);
          key = f.crouching ? 'blockC' : 'block';
          fade = 1;
          restart = f.sf < this.lastSf;
          break;
        case 'hitstun': {
          const react = f.crouching ? 'hitCrouch' : this.lastReaction === 'gut' ? 'hitGut' : this.lastReaction === 'low' ? 'hitLow' : 'hitHigh';
          if (!this.key.startsWith('hit:') || f.sf < this.lastSf) this.alt = !this.alt;
          const second = this.alt && !f.crouching && react !== 'hitCrouch' ? this.set.motionAlt?.[react] : undefined;
          (second ?? M[react]).sample(f.sf + a, out);
          // last frames of hitstun: ease back toward neutral so the recovery reads
          const rest = Math.max(0, f.timer - a);
          if (rest < 6) lerpPose(out, f.crouching ? P.crouch : P.stance, (1 - rest / 6) * 0.7, out);
          key = `hit:${react}`;
          fade = 1;
          restart = f.sf < this.lastSf;
          break;
        }
        case 'countered':
          M.countered.sample(f.sf + a, out);
          fade = 1;
          break;
        case 'juggle':
        case 'airReset':
        case 'ko': {
          if (f.state === 'ko' && f.y === 0) {
            if (this.set.fall) this.set.wakeup.sample(0, out);
            else out.set(P.lying);
            out[R_X] -= FALL_BACK;
            key = 'lying';
            fade = 6;
          } else if (this.set.fall) {
            this.set.fall.sample(f.sf + a, out);
            out[R_Y] -= 0.3 * Math.min(1, f.sf / 26);
            out[R_X] -= FALL_BACK * Math.min(1, f.sf / 10);
            key = 'tumble';
            fade = 2;
          } else {
            const t = Math.min(1, f.sf / 26);
            lerpPose(P.juggle, P.lying, t * 0.6, out);
            out[R_ROT] = 25 + 65 * t;
            out[R_Y] = -0.3 * t;
            out[R_X] -= FALL_BACK * Math.min(1, f.sf / 10);
            key = 'tumble';
            fade = 2;
          }
          break;
        }
        case 'knockdown':
          if (this.set.fall) this.set.wakeup.sample(0, out);
          else out.set(P.lying);
          out[R_X] -= FALL_BACK;
          // hitting the floor: a quick squash bounce
          out[S_SQ] = Math.max(0, 0.18 - f.sf * 0.03);
          key = 'lying';
          fade = 4;
          break;
        case 'wakeup':
          this.set.wakeup.sample(RULES.WAKEUP - f.timer + a, out);
          out[R_X] -= FALL_BACK * Math.max(0, 1 - (RULES.WAKEUP - f.timer + a) / RULES.WAKEUP);
          fade = 2;
          break;
        case 'throwing': {
          const anim = throwAnim(f);
          const clip = anim ? (this.set.throwAtk[`${anim}_back`] && f.jumpDir < 0 ? this.set.throwAtk[`${anim}_back`] : this.set.throwAtk[anim]) : undefined;
          if (clip) clip.sample(f.throwFrame + a, out);
          else out.set(P.stance);
          fade = 2;
          break;
        }
        case 'thrown': {
          const anim = throwAnim(o);
          const atkSet = ANIM_SETS[o.def];
          // back throws (back + grab) have their own pair when the attacker's set defines one
          const clip = anim ? (atkSet.throwDef[`${anim}_back`] && o.jumpDir < 0 ? atkSet.throwDef[`${anim}_back`] : atkSet.throwDef[anim]) : undefined;
          if (clip) {
            clip.sample(o.throwFrame + a, out);
            fixPivot(out, atkSet.pivot, this.set.pivot);
          } else out.set(P.hitGut);
          fade = 2;
          break;
        }
        case 'techRecover':
          out.set(P.blockStand);
          out[R_X] -= 0.08;
          fade = 2;
          break;
        case 'win':
          this.set.win.sample(f.sf, out);
          fade = 8;
          break;
        case 'clash': {
          // tug of war: whoever taps more pushes the duel toward the other
          const X = extras(this.set);
          out.set(X.clash);
          const d = s.duel;
          const tug = d ? Math.max(-1, Math.min(1, (d.taps[this.idx] - d.taps[1 - this.idx]) / 8)) : 0;
          out[R_X] += tug * 0.12;
          out[JOINT_INDEX.chest * 3 + 2] += Math.sin(time * 38 + this.idx) * 1.6;
          out[R_Y] += Math.sin(time * 31 + this.idx * 2) * 0.006;
          fade = 3;
          break;
        }
        case 'wallSplat': {
          // stuck for a beat, then sagging (the sim drops them when the timer runs out)
          const X = extras(this.set);
          out.set(X.splat);
          out[R_Y] -= Math.min(1, f.sf / 40) * 0.08;
          fade = 1;
          break;
        }
        case 'charge': {
          // Aufladen: a low power stance, fists pulled to the hips, chest up, the whole body trembling with energy
          lerpPose(P.stance, P.crouch, 0.35, out);
          const tr = Math.sin(time * 48) * 0.6 + Math.sin(time * 31) * 0.4;
          out[JOINT_INDEX.chest * 3 + 2] -= 10;
          out[JOINT_INDEX.head * 3 + 2] -= 6;
          out[JOINT_INDEX.shL * 3 + 2] -= 25;
          out[JOINT_INDEX.shR * 3 + 2] -= 25;
          out[JOINT_INDEX.elL * 3 + 2] -= 35;
          out[JOINT_INDEX.elR * 3 + 2] -= 35;
          out[JOINT_INDEX.chest * 3 + 1] += tr * 1.5;
          out[R_X] += tr * 0.004;
          fade = 5;
          break;
        }
        case 'dizzy': {
          const X = extras(this.set);
          const w = 0.5 + 0.5 * Math.sin(time * 3.2);
          lerpPose(X.dizzyA, X.dizzyB, w, out);
          out[R_X] += Math.sin(time * 1.7) * 0.04;
          fade = 10;
          break;
        }
        default:
          out.set(P.stance);
      }
    }

    // a new round is a cut (both fighters are put back on their marks): no blend out of the KO pose and no slide
    // across the floor to the new spot (S13 probe: lying -> intro popped and slid)
    if (s.round !== this.round) {
      this.round = s.round;
      this.init = false;
      this.turnT = TURN;
      this.lastFacing = 0;
    }
    if (!this.init) {
      this.current.set(out);
      this.prev.set(out);
      this.vel.fill(0);
      this.angVel.fill(0);
      this.vx = x;
      this.vy = y;
      this.key = key;
      this.init = true;
    } else {
      const frames = Math.max(0, dt * 60);
      if (key !== this.key || restart) {
        // the sim put the fighter somewhere else on the same frame (a cinematic or throw ends, the victim is placed
        // where the clip left it): jump the visual position and carry the difference in the blend's root offset, so
        // the body glides once from where it is drawn (S13 probe: the root slid one way while the pose offset
        // unwound the other - the body shot out 1 m past its spot and came back)
        const jx = x - this.vx;
        const df = this.drawFacing || f.facing;
        if (Math.abs(jx) > 0.45 && !s.cine) {
          this.current[R_X] -= jx * df;
          this.prev[R_X] -= jx * df;
          this.spring.shift(R_X, -jx * df);
          this.vx = x;
        }
        this.key = key;
        // blend length: the old fade length stretched (the quintic front-loads the change), and long enough for the
        // body to travel - a crouch-to-stand in 2 frames read as a snap
        const dy = Math.abs(this.current[R_Y] - out[R_Y]) + 0.5 * Math.abs(this.current[R_X] - out[R_X]);
        const blend = Math.max(fade <= 1 ? 2.5 : fade * 1.8, Math.min(12, 3 + dy * 24));
        this.inert.start(this.current, this.vel, this.angVel, out, blend);
      }
      this.current.set(out);
      this.inert.apply(this.current, frames);
      if (frames > 0) {
        for (let i = NJ * 3; i < POSE_LEN; i++) {
          const d = this.current[i] - this.prev[i];
          this.vel[i] = (i === R_ROT || i === R_YAW ? wrap180(d) : d) / frames;
        }
        // joints: angular velocity (axis * deg per frame) from the rotation between the last two frames
        for (let j = 0; j < NJ; j++) {
          poseJointQ(this.current, j, _q1);
          poseJointQ(this.prev, j, _q2);
          _q1.multiply(_q2.invert());
          if (_q1.w < 0) _q1.set(-_q1.x, -_q1.y, -_q1.z, -_q1.w);
          const ang = (2 * Math.acos(Math.min(1, _q1.w))) / RAD / frames;
          const sn = Math.sqrt(Math.max(1e-12, 1 - _q1.w * _q1.w));
          const k = ang > 1e-4 ? ang / sn : 0;
          this.angVel[j * 3] = _q1.x * k;
          this.angVel[j * 3 + 1] = _q1.y * k;
          this.angVel[j * 3 + 2] = _q1.z * k;
        }
      }
      this.prev.set(this.current);
    }
    this.lastSf = f.state === 'move' ? f.mf : f.sf;
    // position smoothing only for big jumps (throw/cinematic relocations)
    const jump = Math.abs(x - this.vx) > 0.45;
    const pk = jump ? 1 - Math.pow(1 - 0.25, dt * 60) : 1;
    this.vx += (x - this.vx) * pk;
    this.vy = y;
    this.lastX = x;
    // facing the rig is drawn with: follows the sim, except that a body on the floor or in the air does not flip
    // when the opponent crosses over it (it turned on the floor: S13 probe) - it turns when it is up again
    if (!this.visFacing || s.cine || !DOWN.has(f.state)) this.visFacing = f.facing;
    // facing flips (crossed-up, warped behind). The rig mirrors by facing, so a 180 degree yaw on the new facing
    // would show the back for a frame (S13 probe: the old turn popped). Instead the body turns toward the camera
    // with its old facing, swaps facing when it looks straight at the camera (left/right are nearly symmetric
    // there) and turns on into the new direction.
    if (this.lastFacing && this.visFacing !== this.lastFacing && !s.cine) {
      this.turnFrom = this.drawFacing || this.lastFacing; // what is on screen now
      this.turnT = 0;
    }
    this.lastFacing = this.visFacing;
    if (f.state === 'intro' && f.sf === 0) this.spring.reset(this.current);
    this.spring.step(this.current, Math.max(0, dt * 60), 2, this.final);
    this.drawFacing = this.visFacing;
    if (this.turnT < TURN) {
      this.turnT += Math.max(0, dt * 60);
      const k = Math.min(1, this.turnT / TURN);
      const sm = (u: number) => u * u * (3 - 2 * u);
      const toCam = k < 0.5 ? sm(k * 2) : 1 - sm(k * 2 - 1);
      if (k < 0.5) {
        this.drawFacing = this.turnFrom;
        // the stance switches on the way to the camera: at the facing swap the old-facing body must already show the
        // mirrored pose (that is what the new facing draws), else the lead and rear arm trade places in one frame
        // (S13 probe: 0.8 m hand jumps in a boxer guard)
        lerpPose(this.final, mirrorPose(this.final, _mir), toCam, this.final);
      }
      this.final[R_YAW] += -90 * toCam;
      this.final[R_X] *= 1 - toCam; // the forward offset points the other way after the swap: zero it there
    }
    // free roam: hips toward the walking direction, or along a committed attack that no longer points at the opponent
    const wantSide =
      s.cine || this.override ? 0
      : f.state === 'circle' ? -58 * f.side
      : f.state === 'sidestep' ? -52 * f.jumpDir
      : f.state === 'walkF' ? -34 * f.side
      : f.state === 'walkB' ? 34 * f.side
      : 0;
    this.sideYaw += (wantSide - this.sideYaw) * (1 - Math.exp(-dt * 14));
    if (Math.abs(this.sideYaw) > 0.2) {
      this.final[R_YAW] += this.sideYaw;
      this.final[JOINT_INDEX.spine * 3 + 1] -= this.sideYaw * 0.4;
      this.final[JOINT_INDEX.chest * 3 + 1] -= this.sideYaw * 0.45;
    }
    if (f.aim && !s.cine) this.final[R_YAW] -= (f.facing * f.aim * 360) / 65536;
    const free = this.key.startsWith('move:') ? this.set.headFree?.[this.key.slice(5)] : undefined;
    stabilizeHead(this.final, free ?? headWeight(this.key));
    return this.final;
  }
}

/** How strongly the head keeps looking at the opponent per animation (reactions keep their whip, throws/cines are authored). */
function headWeight(key: string): number {
  if (key.startsWith('move:')) return 0.85;
  if (key.startsWith('hit:') || key === 'countered') return 0.2;
  if (key.startsWith('block')) return 0.6;
  if (key.startsWith('circle') || key.startsWith('sidestep')) return 0.8;
  if (key === 'clash') return 0.8;
  switch (key) {
    case 'idle':
    case 'crouch':
    case 'walkF':
    case 'walkB':
    case 'guard':
    case 'guardC':
    case 'dashF':
    case 'dashB':
    case 'jumpSquat':
    case 'land':
    case 'air':
      return 0.7;
    default:
      return 0;
  }
}

function throwAnim(f: FighterState): string | null {
  if (!f.throwMove) return null;
  const mv = getMove(f.def, f.throwMove);
  return mv.hits.find((h) => h.throw)?.throw?.anim ?? null;
}
