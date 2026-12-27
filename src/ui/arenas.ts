// Arena catalogue for the arena select screen (ids match GameView's arena switch). Thumbnails are in-game renders
// made by scripts/arena-thumbs.mjs. Since D54 these are photographed all-round places (CC0, render/arenas/real.ts); the
// older sets (podcast, festival, bahnhof, toon, club, courtyard) stay reachable with ?arena=<id>.
import HALLE from './img/arena-halle.jpg?inline';
import PARKHAUS from './img/arena-parkhaus.jpg?inline';
import ALTSTADT from './img/arena-altstadt.jpg?inline';
import DECK from './img/arena-deck.jpg?inline';

export interface ArenaInfo {
  id: string;
  name: string;
  district: string;
  desc: string;
  time: string;
  mood: string;
  crowd: string;
  img: string;
  locked?: boolean;
}

export const ARENAS: ArenaInfo[] = [
  {
    id: 'halle',
    name: 'LAGERHALLE',
    district: 'INDUSTRIEGEBIET · TOR 7',
    desc: 'Leere Halle, kalter Beton, brennende Tonne. Die Betonblöcke sind der Ring, der Rest steht drumherum und schreit.',
    time: 'NACHT',
    mood: 'UNTERGRUND',
    crowd: 'DICHT GEDRÄNGT',
    img: HALLE,
  },
  {
    id: 'parkhaus',
    name: 'TIEFGARAGE',
    district: 'PARKEBENE · U2',
    desc: 'Neonröhren, gelbe Pfeiler, der Bass kommt aus der Boombox. Hier unten hört dich oben keiner.',
    time: 'NACHT',
    mood: 'ILLEGAL',
    crowd: 'DIE CREW',
    img: PARKHAUS,
  },
  {
    id: 'altstadt',
    name: 'HINTERGASSE',
    district: 'ALTSTADT · KOPFSTEIN',
    desc: 'Laternenlicht auf nassem Kopfstein, Tags an der Wand, geparkte Autos. Die Gasse ist schmal, also geht keiner weg.',
    time: '2 UHR',
    mood: 'GEFÄHRLICH',
    crowd: 'NACHBARSCHAFT',
    img: ALTSTADT,
  },
  {
    id: 'deck',
    name: 'PARKDECK',
    district: 'OBERSTES DECK',
    desc: 'Abendrot über der Stadt, Flutlicht auf dem Asphalt. Ganz oben ist Platz für genau einen.',
    time: 'SONNENUNTERGANG',
    mood: 'OPEN AIR',
    crowd: 'DAS VIERTEL',
    img: DECK,
  },
];

/** All-round arenas that can be fought in with free movement (D54). */
export const ROAM_ARENAS = new Set<string>(['halle', 'parkhaus', 'altstadt', 'deck']);

export function arenaInfo(id: string): ArenaInfo {
  return ARENAS.find((a) => a.id === id && !a.locked) ?? ARENAS[0];
}
