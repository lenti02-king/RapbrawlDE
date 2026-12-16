// 18 Karat's motion-captured strikes (S19): CMU martial-arts and boxing clips time-warped onto Jazeek's athletic
// frame data by tools/mocap/strike.py (kicks with --limb leg: thigh and shin aimed, the fighter frame facing the kick's
// target), layered over the stance. Clip sources: 135_07 Mawashigeri, 135_11 Yokogeri, 135_04 front kick, 88_06 jump
// spin kick, 14_01 boxing uppercut. The flying knee and the air kick stay Jazeek's authored clips (the captured standing
// knee and forward jump kick stopped short of those moves' high / downward boxes) (CMU Graphics Lab, free for commercial use).
import type { Clip } from '../../pose';
import { JAZEEK_STANCE } from '../jazeek';
import { strikeClip } from './apply';
import { KAR_FRONTKICK } from './kar_frontkick';
import { KAR_ROUNDHOUSE } from './kar_roundhouse';
import { KAR_SIDEKICK } from './kar_sidekick';
import { KAR_SPINKICK } from './kar_spinkick';
import { KAR_UPPERCUT } from './kar_uppercut';

const S = JAZEEK_STANCE;

export const KARAT_MOCAP: Record<string, Clip> = {
  jaz_5H: strikeClip(S, KAR_SIDEKICK), // Seitkick
  jaz_LLL: strikeClip(S, KAR_ROUNDHOUSE), // Roundhouse (L,L,L finisher)
  jaz_HL: strikeClip(S, KAR_FRONTKICK), // Frontkick (launcher)
  jaz_2LH: strikeClip(S, KAR_SPINKICK), // gesprungener Drehkick (launcher)
  jaz_HH: strikeClip(S, KAR_UPPERCUT), // Uppercut
};
