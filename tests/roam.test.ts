import { describe, expect, it } from 'vitest';
import { Bot, BOT_LEVELS } from '../src/ai/bot';
import { icos, isin, TRIG } from '../src/core/math';
import { arenaPoint, RULES, step } from '../src/core/sim';
import { cloneState, hashState } from '../src/core/state';
import { IN, lcg, m, newMatch, ofType, place, run } from './helpers';

const roam = () => newMatch({ fighters: ['jazeek', 'karat'], roam: true });
const pos = (s: ReturnType<typeof roam>, i: number) => arenaPoint(s, s.fighters[i].x);
const inside = (s: ReturnType<typeof roam>) => [0, 1].every((i) => pos(s, i).every((v) => Math.abs(v) <= RULES.ROAM_HALF + 50));

describe('free roam', () => {
  it('integer trig matches the real one', () => {
    for (let a = -70000; a < 70000; a += 97) {
      expect(Math.abs(isin(a) / TRIG - Math.sin((a / 65536) * 2 * Math.PI))).toBeLessThan(0.001);
      expect(Math.abs(icos(a) / TRIG - Math.cos((a / 65536) * 2 * Math.PI))).toBeLessThan(0.001);
    }
  });

  it('up walks around the opponent: they stay put, the distance stays, P1 ends up behind them', () => {
    const s = roam();
    place(s, 1.6);
    const [ox, oz] = pos(s, 1);
    const [sx] = pos(s, 0);
    let far = 0;
    run(s, 20, IN.UP);
    expect(pos(s, 0)[1]).toBeLessThan(-m(0.3)); // away from the camera
    for (let i = 0; i < 400 && far < ox + m(1); i++) {
      run(s, 1, IN.UP);
      far = Math.max(far, pos(s, 0)[0]);
    }
    expect(sx).toBeLessThan(ox);
    expect(far).toBeGreaterThan(ox + m(1));
    expect(Math.abs(pos(s, 1)[0] - ox)).toBeLessThan(m(0.02));
    expect(Math.abs(pos(s, 1)[1] - oz)).toBeLessThan(m(0.02));
    expect(Math.abs(s.fighters[1].x - s.fighters[0].x - m(1.6))).toBeLessThan(m(0.02));
  });

  it('nobody leaves the arena, whatever is pressed', () => {
    for (let seed = 1; seed < 9; seed++) {
      const s = roam();
      const r = lcg(seed);
      let a = 0;
      let b = 0;
      for (let i = 0; i < 1500 && s.phase === 'fight'; i++) {
        if (i % 12 === 0) {
          a = Math.floor(r() * 16384);
          b = Math.floor(r() * 16384);
        }
        step(s, [a, b]);
        expect(inside(s)).toBe(true);
      }
    }
  });

  it('a sidestep makes a straight heavy miss, standing still does not', () => {
    const shot = (dodge: boolean) => {
      const s = roam();
      place(s, 1.1);
      if (dodge) {
        run(s, 1, 0, IN.UP);
        run(s, 1, 0, 0);
        run(s, 1, 0, IN.UP);
      }
      return ofType(run(s, 1, IN.HEAVY).concat(run(s, 40)), 'hit').length;
    };
    expect(shot(false)).toBeGreaterThan(0);
    expect(shot(true)).toBe(0);
  });

  it('jump and duck have their own buttons', () => {
    const s = roam();
    run(s, 8, IN.JUMP);
    expect(s.fighters[0].y).toBeGreaterThan(0);
    const d = roam();
    run(d, 4, IN.DUCK);
    expect(d.fighters[0].state).toBe('crouch');
  });

  it('is deterministic and survives a rollback', () => {
    const s = roam();
    const bots = [new Bot(BOT_LEVELS.hard, 5), new Bot(BOT_LEVELS.hard, 9)];
    const log: [number, number][] = [];
    const snap = cloneState(s);
    let turned = 0;
    for (let i = 0; i < 1800; i++) {
      const inp: [number, number] = [bots[0].poll(s, 0), bots[1].poll(s, 1)];
      log.push(inp);
      step(s, inp);
      turned = Math.max(turned, Math.abs(s.ang));
    }
    for (const inp of log) step(snap, inp);
    expect(hashState(snap)).toBe(hashState(s));
    expect(turned).toBeGreaterThan(3500); // (walking pace since D56) the bots really use the room
  });
});
