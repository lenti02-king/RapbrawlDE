// 18 KARAT (S19) - the PO's Tripo model (rigged FBX, Mixamo skeleton): shirtless, tattooed, gold chain, gold mask.
// PO: "richtig coole athletische Kampfanimationen, alles so realistisch". The normals are Jazeek's athletic street set
// (same frame data and hitboxes: kicks, flips, a flying knee), animated for him from motion capture (CMU kicks,
// render/anims/mocap). His cards are PLACEHOLDERS until the PO names his abilities (songs, image): a dash, a counter and
// a gold-rush signature built from existing mechanics - no new meme, quote or claim about the real person.
import type { FighterDef, MoveDef } from '../core/defs';
import { m, mps } from '../core/math';
import { JAZEEK } from './jazeek';

const J = JAZEEK.moves;
const pick = (k: string, over: Partial<MoveDef> = {}): MoveDef => ({ ...J[k], ...over });

// normals: Jazeek's keys and frame data; names follow his motion-captured versions
const normals: Record<string, MoveDef> = Object.fromEntries(
  Object.entries(J)
    .filter(([, mv]) => mv.kind === 'normal' || mv.kind === 'throw')
    .map(([k, mv]) => [k, { ...mv }]),
);
normals.jaz_5H = pick('jaz_5H', { name: 'Seitkick' });
normals.jaz_LLL = pick('jaz_LLL', { name: 'Roundhouse' });
normals.jaz_HL = pick('jaz_HL', { name: 'Frontkick' });
normals.jaz_HH = pick('jaz_HH', { name: 'Uppercut' });
normals.jaz_2LH = pick('jaz_2LH', { name: 'Sprung-Drehkick' });

// the placeholder signature: Jazeek's MVP combo mechanics as a 3-bar super with a gold flash
const goldFu: MoveDef = {
  ...J.jaz_mvp_fu,
  key: 'kar_gold_fu',
  name: 'Goldrausch (Serie)',
  kind: 'signature',
  hits: J.jaz_mvp_fu.hits.map((h, i, all) => ({ ...h, damage: Math.round(h.damage * (i === all.length - 1 ? 1.6 : 1.35)) })),
};
const gold: MoveDef = {
  ...J.jaz_mvp,
  key: 'kar_gold',
  name: 'Goldrausch',
  kind: 'signature',
  superFlash: 36,
  strikeInvuln: [1, 12],
  velocity: [
    { frame: 3, vx: mps(8) },
    { frame: 12, vx: 0 },
  ],
  hits: J.jaz_mvp.hits.map((h) => ({ ...h, damage: 50, followup: 'kar_gold_fu' })),
};

const specials: MoveDef[] = [pick('jaz_spot'), pick('jaz_counter'), pick('jaz_counter_fu'), gold, goldFu];

export const KARAT: FighterDef = {
  ...JAZEEK,
  id: 'karat',
  name: '18 KARAT',
  tagline: 'Gold auf der Haut, Druck in den Beinen.',
  archetype: 'Athletik & Kicks',
  health: 1020,
  meterGainPct: 100,
  walkF: mps(3.6),
  height: m(1.82),
  moves: { ...normals, ...Object.fromEntries(specials.map((mv) => [mv.key, mv])) },
  cards: [
    {
      id: 'jaz_spot',
      name: 'Goldsprint',
      category: 'mobility',
      cost: 100,
      move: 'jaz_spot',
      role: 'Durch den Gegner hindurch',
      description: 'Ein explosiver Sprint quer durch den Gegner, am Anfang unverwundbar. (Platzhalter-Karte, bis seine eigenen Fähigkeiten feststehen.)',
      ai: 'escape',
    },
    {
      id: 'jaz_counter',
      name: 'Konterhaltung',
      category: 'counter',
      cost: 100,
      move: 'jaz_counter',
      role: 'Konter, fängt auch Tiefschläge',
      description: 'Er wartet in Deckung und antwortet mit drei Treffern. Verliert gegen Würfe und Projektile. (Platzhalter-Karte.)',
      ai: 'counter',
    },
    {
      id: 'kar_gold',
      name: 'Goldrausch',
      category: 'signature',
      cost: 300,
      move: 'kar_gold',
      role: 'Signature-Serie mit Goldblitz',
      description: 'Goldblitz, Sprint, dann eine Serie aus fünf Treffern mit Launcher am Ende. Geblockt: lange offen. (Platzhalter-Signature, bis seine eigene feststeht.)',
      ai: 'combo',
    },
  ],
  cinematics: {},
  defaultLoadout: ['jaz_spot', 'jaz_counter', 'kar_gold'],
};
