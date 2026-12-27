// Whole-body combat animation (D55) for the Jazeek family and 18 Karat: strikes, alternating hit reactions, get-up and
// guard idle from the CC0 Mesh2Motion library (clips.ts, tools/mocap/combat.py). Replaces the layered and hand-keyed
// clips the PO found stiff; what the library lacks (knee, sweep, low kick, air moves) keeps its older clip.
import { Clip, compose, type PoseDef } from '../../pose';
import type { JointName } from '../../rig';
import type { AnimSet } from '../types';
import { CC0_CLIPS, CC0_JOINTS } from './clips';

function clip(name: string, tweak?: PoseDef): Clip {
  const c = CC0_CLIPS[name];
  return new Clip(
    c.rows.map((r, i) => {
      const j: Partial<Record<JointName, [number, number, number]>> = {};
      CC0_JOINTS.forEach((n, k) => (j[n] = [r[3 + k * 3], r[4 + k * 3], r[5 + k * 3]]));
      const p: PoseDef = { x: r[0], y: r[1], rot: r[2], j };
      return { f: i * c.step, p: tweak ? compose(p, tweak) : p };
    }),
    undefined,
    true,
  );
}

const kicks = {
  jaz_5L: clip('jab'),
  jaz_LLL: clip('spinKick'),
  jaz_HL: clip('frontKick'),
  jaz_LLH: clip('roundhouse'),
};

/** The set with the captured whole-body clips on top. */
export function withCombat(set: AnimSet, moves: Record<string, Clip> = {}): AnimSet {
  return {
    ...set,
    idleLoop: clip('idle'),
    idleAdditive: 0,
    idleGuard: 0,
    idleLegs: 1,
    idleBounce: 0,
    moves: { ...set.moves, ...kicks, ...moves },
    altMoves: { jaz_5L: clip('cross') },
    wakeup: clip('getUp'),
    fall: clip('fall'),
    motion: { ...set.motion, hitHigh: clip('hitHead'), hitGut: clip('hitChest') },
    motionAlt: { hitHigh: clip('hitHeadB'), hitGut: clip('hitChestB') },
  };
}
export const SIDE_KICK_LEAD = clip('sideKickLead');
export const ROUNDHOUSE_SHORT = clip('roundhouseShort');
export const SPIN_KICK_HIGH = clip('spinKickHigh');
export const SIDE_KICK = clip('sideKick');
export const ROUNDHOUSE_FAST = clip('roundhouseFast');
