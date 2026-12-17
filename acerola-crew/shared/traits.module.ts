// Personality traits: the same for the office characters (client/src/world/social/persona.ts, which draws 2 or 3 per
// seed) and for the Crew World player (who picks 2 or 3). The ids and the clashing pairs come from the protocol; here
// live the labels (tr) and the validation of the player's choice. Pure: no Node and no DOM.
//
// The labels are nouns (competition, vanity): they do not depend on anyone's gender.
import { tr } from './i18n.module';

/** The order feeds the personaFor draw (client/src/world/social/persona.ts): do not reorder. */
export const TRAIT_IDS = [
  'competicao',
  'apostas',
  'games',
  'series',
  'fofoca',
  'vaidade',
  'cafeina',
  'piadas',
  'esporte',
  'timidez',
  'economia',
  'sonecas',
  'calma',
  'leitura',
] as const;
/** The id of a personality trait. */
export type TraitId = (typeof TRAIT_IDS)[number];

/** Pairs of traits that do not fit in the same person. */
export const TRAIT_CLASHES: readonly (readonly [TraitId, TraitId])[] = [
  ['timidez', 'piadas'],
  ['timidez', 'fofoca'],
  ['apostas', 'economia'],
  ['esporte', 'sonecas'],
  ['calma', 'competicao'],
];

/** How many traits a person has. */
export const PLAYER_TRAITS = { min: 2, max: 3 } as const;

/** A personality trait: id, emoji, label and a one-line description of its effect. */
export interface Trait {
  id: TraitId;
  emoji: string;
  label: string;
  /** One sentence explaining the effect in the office (UI hint). */
  desc: string;
}

/** In TRAIT_IDS order (a test checks it: the personaFor draw depends on it). */
export const TRAITS: Readonly<Record<TraitId, Trait>> = {
  competicao: {
    id: 'competicao',
    emoji: '🏆',
    label: tr('Competição'),
    desc: tr('Adora competir: desafia os colegas no ping-pong, no videogame e no jokenpô.'),
  },
  apostas: { id: 'apostas', emoji: '🎲', label: tr('Apostas'), desc: tr('Topa qualquer aposta e aposta alto no jokenpô.') },
  games: { id: 'games', emoji: '🎮', label: tr('Games'), desc: tr('Vive no videogame do lounge e nos fliperamas — e costuma ganhar.') },
  series: {
    id: 'series',
    emoji: '📺',
    label: tr('Séries e TV'),
    desc: tr('Não perde um programa na TV do lounge (de preferência com pipoca).'),
  },
  fofoca: { id: 'fofoca', emoji: '🗣️', label: tr('Fofoca'), desc: tr('Puxa papo na copa e sabe de tudo o que acontece nas salas.') },
  vaidade: { id: 'vaidade', emoji: '💄', label: tr('Vaidade'), desc: tr('Passa no espelho do banheiro para se arrumar sempre que pode.') },
  cafeina: { id: 'cafeina', emoji: '☕', label: tr('Cafeína'), desc: tr('Movido a café: a cafeteira da copa é a segunda casa.') },
  piadas: { id: 'piadas', emoji: '😂', label: tr('Piadas'), desc: tr('Conta piada em toda conversa e faz a roda rir.') },
  esporte: { id: 'esporte', emoji: '🏓', label: tr('Esporte'), desc: tr('Joga ping-pong, se alonga e vibra com o futebol na TV.') },
  timidez: {
    id: 'timidez',
    emoji: '🙈',
    label: tr('Timidez'),
    desc: tr('Prefere ficar na sua: lê, olha a janela e entra menos nas rodas.'),
  },
  economia: { id: 'economia', emoji: '💰', label: tr('Economia'), desc: tr('Pão-duro: aposta pouco e às vezes foge da aposta.') },
  sonecas: { id: 'sonecas', emoji: '😴', label: tr('Sonecas'), desc: tr('Qualquer sofá ou puff vira cama.') },
  calma: { id: 'calma', emoji: '🧘', label: tr('Calma'), desc: tr('Zen: alongamentos, janela e conversas tranquilas.') },
  leitura: { id: 'leitura', emoji: '📚', label: tr('Leitura'), desc: tr('Sempre com um livro da estante (ou o celular) na mão.') },
};

/** Whether the value is a known trait id. */
export function isTraitId(value: unknown): value is TraitId {
  return typeof value === 'string' && (TRAIT_IDS as readonly string[]).includes(value);
}

/** Whether the two traits do not fit in the same person (TRAIT_CLASHES, in both directions). */
export function traitsClash(first: TraitId, second: TraitId): boolean {
  return TRAIT_CLASHES.some(([x, y]) => (x === first && y === second) || (x === second && y === first));
}

/**
 * Traits chosen by the player: 2 or 3 known ids, without repeats and without a clashing pair. Returns the list (in
 * the received order) or null.
 */
export function parsePlayerTraits(raw: unknown): TraitId[] | null {
  if (!Array.isArray(raw) || raw.length < PLAYER_TRAITS.min || raw.length > PLAYER_TRAITS.max) return null;
  const out: TraitId[] = [];
  for (const trait of raw) {
    if (!isTraitId(trait) || out.includes(trait) || out.some((chosen) => traitsClash(chosen, trait))) return null;
    out.push(trait);
  }
  return out;
}
