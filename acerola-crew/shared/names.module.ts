import { nameKey, parseCharacterName } from './appearance/appearance.module';
import { hash32 } from './hash.util';

/** A character name plus the visual hint (female/male look) that goes with it. */
export interface PersonName {
  name: string;
  look: 'f' | 'm';
}

// Brazilian names for the characters. No duplicates and no near-identical variations
// (e.g. Thiago/Tiago), so every character is unmistakable in the office.
const FEMALE_NAMES = [
  'Ana',
  'Beatriz',
  'Camila',
  'Daniela',
  'Eduarda',
  'Fernanda',
  'Gabriela',
  'Helena',
  'Isabela',
  'Júlia',
  'Larissa',
  'Mariana',
  'Natália',
  'Olívia',
  'Paula',
  'Rebeca',
  'Sofia',
  'Tatiana',
  'Valentina',
  'Yasmin',
  'Alice',
  'Bianca',
  'Cecília',
  'Débora',
  'Elisa',
  'Flávia',
  'Giovana',
  'Heloísa',
  'Iara',
  'Jéssica',
  'Lívia',
  'Manuela',
  'Melissa',
  'Nina',
  'Priscila',
  'Rafaela',
  'Sabrina',
  'Teresa',
  'Vitória',
  'Zoe',
  'Aline',
  'Bruna',
  'Clara',
  'Estela',
  'Fabiana',
  'Glória',
  'Ingrid',
  'Joana',
  'Kátia',
  'Lara',
  'Maitê',
  'Mirela',
  'Noemi',
  'Pietra',
  'Renata',
  'Simone',
  'Sara',
  'Vanessa',
  'Luana',
  'Marina',
];
const MALE_NAMES = [
  'Arthur',
  'Bruno',
  'Caio',
  'Diego',
  'Enzo',
  'Felipe',
  'Gustavo',
  'Henrique',
  'Igor',
  'João',
  'Kauã',
  'Lucas',
  'Mateus',
  'Nicolas',
  'Otávio',
  'Pedro',
  'Rafael',
  'Samuel',
  'Thiago',
  'Vinícius',
  'Bernardo',
  'Danilo',
  'Davi',
  'Emanuel',
  'Fábio',
  'Gael',
  'Heitor',
  'Hugo',
  'Joaquim',
  'Jorge',
  'Leonardo',
  'Lorenzo',
  'Luan',
  'Marcelo',
  'Murilo',
  'Noah',
  'Otto',
  'Raul',
  'Renato',
  'Ricardo',
  'Rodrigo',
  'Sérgio',
  'Theo',
  'Tomás',
  'Ulisses',
  'Vicente',
  'Wagner',
  'Yuri',
  'Augusto',
  'Benício',
  'César',
  'Douglas',
  'Elias',
  'Francisco',
  'Guilherme',
  'Ícaro',
  'Jonas',
  'Leandro',
  'Miguel',
  'Paulo',
];

/** The shared pool of character names, female and male interleaved so neighbours alternate the visual hint. */
export const NAME_POOL: readonly PersonName[] = Object.freeze(
  // Interleaves so neighbouring names in the pool alternate the visual hint.
  FEMALE_NAMES.flatMap((female, i) => [
    { name: female, look: 'f' as const },
    ...(MALE_NAMES[i] ? [{ name: MALE_NAMES[i], look: 'm' as const }] : []),
  ]),
);

/**
 * Picks a deterministic name for `id`, avoiding the ones already used.
 * If the pool runs out, appends a numeric suffix ("Ana 2").
 */
export function pickName(id: string, used: ReadonlySet<string>): PersonName {
  const poolSize = NAME_POOL.length;
  const start = hash32(id) % poolSize;
  for (let i = 0; i < poolSize; i++) {
    const candidate = NAME_POOL[(start + i) % poolSize];
    if (!used.has(candidate.name)) return candidate;
  }
  const base = NAME_POOL[start];
  return { name: uniqueName(base.name, used), look: base.look };
}

/** `base` as is, or with a numeric suffix ("Revisor 2") while the name is in use. */
export function uniqueName(base: string, used: ReadonlySet<string>): string {
  for (let attempt = 1; ; attempt++) {
    const name = attempt === 1 ? base : `${base} ${attempt}`;
    if (!used.has(name)) return name;
  }
}

function capitalize(word: string): string {
  const letters = [...word];
  return letters[0].toLocaleUpperCase('pt-BR') + letters.slice(1).join('');
}

/**
 * Character name from the subagent type: "code-reviewer" -> "Code Reviewer", "revisor" -> "Revisor".
 * null when the type is not usable as a name (empty, punctuation only, or longer than NAME_MAX); the random pick applies then.
 * The visual hint comes from the pool when the name is one of its own, otherwise from the name hash: stable across restarts.
 */
export function nameFromType(type: string): PersonName | null {
  const words = type
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (!words.length) return null;
  const name = words.map(capitalize).join(' ');
  if (parseCharacterName(name) !== name) return null;
  const key = nameKey(name);
  const pooled = NAME_POOL.find((entry) => nameKey(entry.name) === key);
  return { name, look: pooled?.look ?? NAME_POOL[hash32(key) % NAME_POOL.length].look };
}
