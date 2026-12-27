// Native library clips (D56): decoded once from clips.json (scripts/bake-native.ts; CC0 Mesh2Motion).
import { NB, type NativeClip, type SrcRest } from '../../native';
import data from './clips.json';

const D = data as unknown as { fps: number; rest: SrcRest['pos']; clips: Record<string, { n: number; v: number; q: string; p: string }> };
export const NATIVE_REST: SrcRest = { pos: D.rest };
const cache = new Map<string, NativeClip & { speed: number }>();

function i16(b64: string, scale: number): Float32Array {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return Float32Array.from(new Int16Array(u.buffer), (v) => v / scale);
}

export function nativeClip(name: string): NativeClip & { speed: number } {
  let c = cache.get(name);
  if (!c) {
    const r = D.clips[name];
    const q = i16(r.q, 32767);
    if (q.length !== r.n * NB * 4) throw new Error(`native clip ${name}: rebake (scripts/bake-native.ts)`);
    cache.set(name, (c = { fps: D.fps, n: r.n, q, p: i16(r.p, 8192), speed: r.v }));
  }
  return c;
}

/** A strike: clip, mirrored?, seconds of start / contact / end, striking limb. */
export interface NativeStrike {
  clip: string;
  mirror: boolean;
  t0: number;
  hit: number;
  t1: number;
}
const S = (clip: string, mirror: boolean, t0: number, hit: number, t1: number): NativeStrike => ({ clip, mirror, t0, hit, t1 });
// the fighters stand orthodox: the library's southpaw guard is mirrored
const jab = S('fighting-right-jab', true, 0.13, 0.33, 0.7);
const cross = S('fighting-left-jab', true, 0.2, 0.42, 0.8);
const base = {
  jaz_5L: [jab, cross],
  jaz_LLL: [S('kick-spin', true, 0.2, 0.63, 1.45)],
  jaz_5H: [S('kick-side', false, 0.1, 0.42, 1.15)],
  jaz_HL: [S('kick-front', true, 0.12, 0.45, 1.15)],
  jaz_LLH: [S('kick-roundhouse', true, 0.05, 0.43, 1.15)],
};
export const NATIVE_MOVES: Record<string, Record<string, NativeStrike[]>> = {
  jazeek: base,
  jazeektoon: { ...base, jaz_5H: [S('kick-roundhouse', true, 0.05, 0.43, 1.15)] },
  karat: { ...base, jaz_LLL: [S('kick-roundhouse', true, 0.08, 0.43, 1.15)], jaz_2LH: [S('kick-spin', true, 0.22, 0.63, 1.6)] },
};
