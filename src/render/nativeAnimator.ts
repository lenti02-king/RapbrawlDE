// Fight state -> native library clip (D56). Returns null for what the library has no clip for (throws, cinematics,
// air moves, specials): those keep the pose pipeline; the rig cross-fades between the two on the bones.
import { Quaternion } from 'three';
import { getFighter, getMove } from '../core/registry';
import { RULES } from '../core/sim';
import type { GameState } from '../core/state';
import { UNITS_PER_METER } from '../core/math';
import { NATIVE_MOVES, type NativeStrike, nativeClip } from './anims/native';
import { NB, SRC_BONES, type NativePose, newPose, sampleNative } from './native';

export interface NativeFrame {
  pose: NativePose;
  /** Changes when another clip (or the same one from the start) begins: the rig fades from the pose on screen. */
  key: string;
  fade: number;
  /** Strike whose reach is fitted to the opponent, its weight (0..1) and the wanted forward reach in metres. */
  strike: NativeStrike | null;
  weight: number;
  want: number;
}

const LEGS = SRC_BONES.map((b) => b === 'pelvis' || /^(thigh|calf|foot|ball)_/.test(b));
const WHIP = SRC_BONES.map((b) => /^(spine_0[23]|neck_01|head)$/.test(b));
const _a = new Quaternion();
const _b = new Quaternion();
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class NativeAnimator {
  private frame: NativeFrame = { pose: newPose(), key: '', fade: 6, strike: null, weight: 0, want: 0 };
  private upper = newPose();
  private phase = 0;
  private n = 0;
  private last = { state: '', move: '', sf: 0, alt: 0, age: 99 };
  private want = 0;

  constructor(
    readonly id: string,
    private idx: number,
  ) {}

  static supports(id: string): boolean {
    return id in NATIVE_MOVES;
  }

  update(s: GameState, dt: number, time: number, alpha: number, reaction: string, strength: number): NativeFrame | null {
    const f = s.fighters[this.idx];
    const o = s.fighters[1 - this.idx];
    const F = this.frame;
    const L = this.last;
    const a = f.hitstop > 0 || s.freeze > 0 ? 0 : alpha;
    const now = f.state === 'move' ? f.mf : f.sf;
    const fresh = f.state !== L.state || (f.move ?? '') !== L.move || now < L.sf;
    if (fresh) this.n++;
    L.age += dt * 60;
    F.strike = null;
    F.weight = 0;
    const set = (key: string, fade: number) => {
      F.key = key;
      F.fade = fade;
    };
    const play = (clip: string, t: number, loop: boolean, mirror: boolean) => sampleNative(nativeClip(clip), t, loop, mirror, F.pose);
    /** Legs of a walk clip under the guard of the fighting idle. */
    const walk = (clip: string, mirror: boolean, mps: number) => {
      const c = nativeClip(clip);
      this.phase += dt * Math.min(2, mps / (c.speed * 0.92));
      play(clip, this.phase, true, mirror);
      sampleNative(nativeClip('fighting-idle'), time * 0.95 + this.idx * 0.7, true, true, this.upper);
      for (let b = 0; b < NB; b++) if (!LEGS[b]) for (let k = b * 4; k < b * 4 + 4; k++) F.pose.q[k] = this.upper.q[k];
      F.pose.p[0] = F.pose.p[2] = 0;
    };
    let ok = !s.cine && !s.duel && !s.fatal;
    if (ok)
      switch (f.state) {
        case 'idle':
          play('fighting-idle', time * 0.95 + this.idx * 0.7, true, true);
          set('idle', 11);
          break;
        case 'walkF':
        case 'walkB': {
          const d = getFighter(f.def);
          walk(f.state === 'walkF' ? 'jog' : 'walk-backwards', false, ((f.state === 'walkF' ? d.walkF : d.walkB) * 60) / UNITS_PER_METER);
          set(f.state, 9);
          break;
        }
        case 'circle': {
          const right = (f.side || 1) > 0;
          walk(right ? 'strafe-right' : 'strafe-left', false, (getFighter(f.def).walkF * RULES.CIRCLE_PCT * 0.6) / UNITS_PER_METER);
          set(`circle${right}`, 9);
          break;
        }
        case 'sidestep': {
          const right = f.jumpDir > 0;
          play(right ? 'dodge-right' : 'dodge-left', 0.1 + (0.75 * (f.sf + a)) / RULES.SIDESTEP, false, false);
          F.pose.p[0] = F.pose.p[2] = 0; // the sim moves the body
          set(`side${this.n}`, 4);
          break;
        }
        case 'dashB':
          play('dodge-back', 0.1 + (f.sf + a) / 24, false, false);
          F.pose.p[0] = F.pose.p[2] = 0;
          set(`dashB${this.n}`, 4);
          break;
        case 'guard':
        case 'blockstun':
          if (f.crouching) ok = false;
          else {
            play('defend', f.state === 'guard' ? 0.25 + Math.min(0.2, f.sf / 60) : 0.45, false, false);
            set('guard', 5);
          }
          break;
        case 'hitstun': {
          if (f.crouching) {
            ok = false;
            break;
          }
          const heavy = strength >= 2;
          const gut = reaction === 'gut' || reaction === 'low';
          play(heavy ? 'hit-knockback' : gut ? 'hit-chest' : 'hit-head', 0.05 + (f.sf + a) / 60, false, !!(this.n & 1));
          if (!heavy) {
            // the library's light flinch stands nearly upright: keep the bent fighting legs, whip head and torso further
            sampleNative(nativeClip('fighting-idle'), 0, true, true, this.upper);
            for (let b = 0; b < NB; b++) {
              const w = LEGS[b] ? 0.45 : WHIP[b] ? 1.8 : 1;
              if (w !== 1) _a.fromArray(this.upper.q, b * 4).slerp(_b.fromArray(F.pose.q, b * 4), w).toArray(F.pose.q, b * 4);
            }
            for (let k = 1; k < 3; k++) F.pose.p[k] = this.upper.p[k] * 0.55 + F.pose.p[k] * 0.45;
          }
          F.pose.p[0] = 0;
          if (heavy) F.pose.p[2] *= 0.35; // the push-back belongs to the sim
          set(`hit${this.n}`, 2.5);
          break;
        }
        case 'juggle':
        case 'airReset':
        case 'ko':
        case 'knockdown': {
          const down = f.state === 'knockdown' || (f.state === 'ko' && f.y === 0);
          if (down) {
            play('laytoidle', 0.02, false, false);
            set('lying', 10);
          } else {
            play('death-c', 0.1 + (f.sf + a) / 32, false, false);
            F.pose.p[0] = 0;
            set('fall', 3);
          }
          break;
        }
        case 'wakeup': {
          const k = (RULES.WAKEUP - f.timer + a) / RULES.WAKEUP;
          play('laytoidle', 0.02 + 1.48 * k, false, false);
          set('wakeup', 6);
          break;
        }
        case 'dizzy':
          play('dizzy', time, true, false);
          set('dizzy', 14);
          break;
        case 'win':
          play('victory-fist-pump', f.sf / 60, true, false);
          set('win', 14);
          break;
        case 'move': {
          const list = NATIVE_MOVES[this.id][f.move!];
          const mv = getMove(f.def, f.move!);
          const h = mv.hits[0];
          if (!list || !h) {
            ok = false;
            break;
          }
          if (fresh) {
            L.alt = L.move === '' || L.age > 45 || this.prevMove !== f.move ? 0 : L.alt + 1;
            this.prevMove = f.move!;
          }
          L.age = 0;
          const st = list[L.alt % list.length];
          const mf = f.mf + a;
          let t: number;
          if (mf < h.start) t = st.t0 + (st.hit - st.t0) * Math.pow(mf / h.start, 1.25); // accelerates into the contact
          else if (mf < h.end + 1) t = st.hit + ((mf - h.start) / 60) * 0.7;
          // the way back at a believable speed: what the move has no frames for, the fade into the next clip carries
          else t = st.hit + ((h.end + 1 - h.start) / 60) * 0.7 + ((mf - h.end - 1) / 60) * Math.min(1.7, (st.t1 - st.hit) / Math.max(0.1, (mv.total - h.end) / 60));
          play(st.clip, t, false, st.mirror);
          set(`move${this.n}`, 3);
          F.strike = st;
          F.weight = smooth(mf / h.start) * (1 - smooth((mf - h.end - 1) / Math.max(6, (mv.total - h.end) * 0.8)));
          // contact on the opponent's body, not through it: follows the real distance until the first active frame
          const gap = Math.abs(o.x - f.x) / UNITS_PER_METER;
          const far = Math.max(...h.boxes.map((b) => b.x1)) / UNITS_PER_METER;
          if (fresh || mf <= h.start) this.want = Math.max(0.45, Math.min(far, gap - 0.1));
          F.want = this.want;
          break;
        }
        default:
          ok = false;
      }
    L.state = f.state;
    L.move = f.move ?? '';
    L.sf = now;
    return ok ? F : null;
  }
  private prevMove = '';
}
