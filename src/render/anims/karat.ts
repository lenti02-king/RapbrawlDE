// 18 Karat (S19): Jazeek's athletic set (same move keys and frame data, content/karat.ts) with his own
// motion-captured strikes layered over the stance (anims/mocap: CMU kicks, time-warped onto the frame data). The
// placeholder signature Goldrausch plays the MVP combo's clips.
import { JAZEEK_ANIMS } from './jazeek';
import type { AnimSet } from './types';
import { KARAT_MOCAP } from './mocap/karat';

const M = JAZEEK_ANIMS.moves;

export const KARAT_ANIMS: AnimSet = {
  ...JAZEEK_ANIMS,
  id: 'karat',
  moves: {
    ...M,
    kar_gold: M.jaz_mvp,
    kar_gold_fu: M.jaz_mvp_fu,
    ...KARAT_MOCAP,
  },
};
