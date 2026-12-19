// Short lines of the characters (speech bubbles), pure. `{nome}` = a colleague, `{sala}` = a project, `{v}` = the bet,
// `{a}`/`{b}` = the score. Nothing here depends on the gender of the speaker. The lines themselves are what the user reads, so
// they stay in Portuguese (and the order of each list is part of the behaviour: the rng picks by index).
import type { TraitId } from './persona.module';
import { tr } from '../../../../shared/i18n.module';

/** A list of alternative lines for one situation. */
export type Pool = readonly string[];

/** Invitations, by kind of gathering. */
export const INVITE = {
  tv: [tr('Bora ver TV? 📺'), tr('Sessão pipoca? 🍿'), tr('Vai começar o programa!'), tr('Bora ver um pouco de TV?')],
  futebol: [tr('Vai começar o jogo! ⚽'), tr('Bora ver o futebol?'), tr('Tá passando o clássico! ⚽')],
  novela: [tr('Tá passando a novela! 📺'), tr('Bora ver o capítulo de hoje?')],
  desenho: [tr('Tá passando desenho! 😄'), tr('Bora ver desenho?')],
  videogame: [tr('Bora uma partida no videogame? 🎮'), tr('Duvido você me ganhar 🎮'), tr('Videogame? Melhor de três!')],
  arcade: [tr('Fliperama? 👾'), tr('Aposto que bato teu recorde 👾'), tr('Bora no fliperama?')],
  pingpong: [tr('Pingue-pongue? 🏓'), tr('Bora uma partidinha? 🏓'), tr('Vem jogar ping-pong!')],
  pingpongRival: [tr('Vem tomar uma surra no ping-pong 😏'), tr('Revanche no ping-pong? 🏓')],
  kitchen: [tr('Bora tomar um café? ☕'), tr('Pausa pro café? ☕'), tr('Bora dar uma pausa na copa?')],
  kitchenGossip: [tr('Tenho uma fofoca… 👀'), tr('Copa. Agora. Tenho novidade 👀')],
  talk: [tr('E aí, tudo certo?'), tr('Ei, {nome}!'), tr('Bora trocar uma ideia?'), tr('Opa, {nome}! Beleza?')],
  rps: [tr('Jokenpô valendo 🪙{v}?'), tr('Aposto 🪙{v} no jokenpô!'), tr('Pedra, papel e tesoura? 🪙{v}!')],
  rpsHonor: [tr('Jokenpô? Só pela honra 😅'), tr('Jokenpô valendo nada?')],
  mirror: [tr('Bora dar um tapa no visual? 💄'), tr('Espelho? Preciso me arrumar ✨')],
} satisfies Record<string, Pool>;

/** Accepting an invitation (default). */
export const ACCEPT: Pool = [tr('Bora!'), tr('Partiu!'), 'Fechado! 🤝', tr('Só se for agora!'), tr('Opa!'), tr('Já é!'), tr('Demorou!')];
/** Accepting a rock-paper-scissors with a bet. */
export const ACCEPT_BET: Pool = ['Fechado! 🤝', tr('Prepara o bolso 💰'), tr('Vai perder!'), tr('Aceito!')];
/** Accepting a rock-paper-scissors without coins (honor only). */
export const ACCEPT_BROKE: Pool = [tr('Tô liso 😅 Só pela honra!'), tr('Sem 🪙… valendo nada?')];
/** Accepting an invitation after being woken up from a nap. */
export const ACCEPT_SLEEPY: Pool = [tr('Hã? Ah… bora 😴'), tr('Acordei! Bora.'), tr('Cinco minutinhos… tá, bora.')];
/** Accepting an invitation while a shell command is running. */
export const ACCEPT_SHELL: Pool = [
  tr('Enquanto o build roda… bora! ⏳'),
  tr('Meu comando tá rodando, dá tempo ⏳'),
  tr('Tô esperando o terminal mesmo…'),
];
/** Accepting a bet when stingy. */
export const ACCEPT_STINGY: Pool = [tr('Aposta? Só um pouquinho 💰'), tr('Valendo pouco, hein')];

/** Lines while watching TV, by program. */
// quality-allow: exported name is part of the module's public API (renaming it is outside this change)
export const TV = {
  futebol: {
    goal: ['GOOOL! ⚽', tr('É GOL!!'), tr('GOLAÇO! ⚽'), tr('Que golaço!')],
    miss: ['Uuuuh! 😱', tr('Na trave!'), tr('Quase!'), tr('Perdeu essa?!')],
    against: [tr('Ah não! Gol deles 😩'), tr('Que fase…'), tr('Acorda, zaga!'), tr('Não acredito…')],
    talk: [
      tr('Juiz ladrão! 😤'),
      tr('Que jogada!'),
      tr('Esse goleiro é bom demais'),
      tr('Bora, time!'),
      tr('Isso foi pênalti!'),
      tr('Tá jogando muito!'),
    ],
  },
  novela: {
    twist: [tr('Não acredito! 😱'), tr('Eu sabia!'), tr('Que reviravolta!'), tr('Mentira!!')],
    love: [tr('Esse casal! 😍'), 'Finalmente! 😍', tr('Que romance…')],
    talk: [tr('Shhh, vai começar!'), tr('Chora não… 😭'), tr('Esse vilão não presta'), tr('Amanhã é o último capítulo!')],
  },
  desenho: {
    funny: ['KKKKK 😂', tr('Hahaha!'), tr('Muito bom 😂'), tr('Esse desenho é demais!')],
    talk: [tr('Eu assistia isso criança!'), tr('Clássico!'), tr('Olha a cara dele 😂')],
  },
  end: [tr('Bom demais!'), tr('Amanhã tem mais 📺'), tr('Que episódio!'), tr('Valeu a pausa!')],
} as const;

/** Lines for the video game and the arcade. */
export const GAME = {
  trash: [
    tr('Vou te passar! 🏎️'),
    tr('Que lag é esse?!'),
    'Combo! 💥',
    tr('Não vale!'),
    tr('Tá fácil 😎'),
    tr('Só aquecendo…'),
    tr('Ninguém me para!'),
    tr('Olha essa!'),
  ],
  round: [tr('Ganhei essa! 🏆'), tr('Uma a zero!'), tr('Toma!')],
  cheer: [tr('Vai, {nome}!'), tr('Uooou!'), tr('Que jogada!'), tr('Aperta o botão!')],
};

/** Lines for the ping-pong match. */
export const PINGPONG = {
  point: [tr('Ponto! 🏓'), tr('Toma!'), tr('Na quina!'), tr('Corta!'), tr('Defende essa!')],
  cheer: [tr('Boa!'), tr('Vai, {nome}!'), tr('Uooou!'), tr('Que ralo!')],
  final: ['{a} a {b}! 🏆', tr('Ganhei de {a} a {b}! 🏆')],
};

/** Lines for rock-paper-scissors. */
export const RPS = {
  count: [tr('Jo…'), tr('Ken…'), tr('Pô!')],
  tie: [tr('Empate! De novo!'), tr('Pensamos igual 😂'), tr('De novo!')],
  win: [tr('Ganhei! 💰'), tr('Hoje é meu dia!'), tr('Passa o 🪙!'), tr('Mole demais 😎'), tr('Sabia!')],
  winHonor: [tr('Ganhei! 😎'), tr('Sabia!'), tr('Hoje é meu dia!')],
  lose: [tr('Não valeu!'), tr('Sorte sua…'), tr('Meu dinheiro… 😭'), tr('Tá, tá…'), tr('Era pra ser pedra!')],
  rematch: [tr('Revanche!'), tr('Melhor de três!'), tr('De novo, valendo!')],
  stalemate: [tr('Deixa quieto 😅'), tr('Empatamos, então.')],
  watch: ['KKKKK', tr('Uou!'), tr('Eita!'), tr('Paga!')],
};

/** Lines at the restroom mirror. */
export const MIRROR = {
  solo: [
    'Arrasei ✨',
    tr('Hoje eu tô on 😎'),
    tr('Cabelo no lugar ✅'),
    tr('Look aprovado ✨'),
    tr('Esse cabelo não colabora…'),
    tr('Pronto pra próxima reunião ✨'),
  ],
  lipstick: [tr('Batom perfeito 💄'), tr('Agora sim 💋')],
  duo: [tr('Empresta o pente?'), tr('Ficou ótimo!'), tr('Que tal?'), tr('Tá arrasando!')],
};

/** Lines for small talk, by topic. */
export const CHAT = {
  fofoca: [
    tr('Viram o commit de {nome}? 👀'),
    tr('Dizem que {sala} vai pro ar hoje…'),
    tr('{nome} tá há horas no mesmo bug 🤫'),
    tr('Ouvi dizer que vai ter pizza 🍕'),
    tr('Sabia que {nome} aposta tudo no jokenpô?'),
  ],
  work: [
    tr('Meu build passou de primeira 😎'),
    tr('Esse bug em {sala} tá osso'),
    tr('Deploy na sexta? 😈'),
    tr('Quem mexeu no package-lock?!'),
    tr('Os testes estão verdes ✅'),
    tr('Tô esperando o review…'),
    tr('Escrevi 300 linhas e apaguei 400'),
    tr('Refatorei {sala} inteiro hoje'),
  ],
  cafeina: [tr('Esse café tá forte!'), tr('Já é o quinto café ☕'), tr('Sem café não compila ☕')],
  piadas: [
    tr('Funciona na minha máquina! 😂'),
    tr('Por que o dev foi ao médico? Muitos bugs 🐛'),
    tr('Existem 10 tipos de pessoas… 😏'),
    tr('Commit: "ajustes finais (agora vai)"'),
    tr('Meu código não tem bug, tem feature surpresa'),
  ],
  esporte: [tr('Viu o jogo ontem? ⚽'), tr('Bora correr no fim de semana?')],
  series: [tr('Viram o último episódio? 📺'), tr('Sem spoiler, por favor!')],
  games: [tr('Zerei aquele jogo ontem 🎮'), tr('Bora jogar online hoje?')],
  leitura: [tr('Tô lendo um livro ótimo 📚'), tr('Terminei aquele livro!')],
  calma: [tr('Respira… tudo vai compilar 🧘'), tr('Um passo de cada vez.')],
  apostas: [tr('Quem topa um jokenpô depois? 🎲'), tr('Tô com sorte hoje 🍀')],
  economia: [tr('Tô juntando 🪙 pra férias'), tr('Café de graça é o melhor café')],
  generic: [tr('E o fim de semana?'), tr('Preciso de férias 🏖️'), tr('Que dia, hein'), tr('Tá tudo corrido hoje')],
  react: [
    'KKKKK',
    tr('Sério?!'),
    tr('Não acredito 😮'),
    tr('Verdade!'),
    tr('Hahaha'),
    tr('Nem me fala…'),
    '👀',
    tr('Pois é'),
    tr('Mentira!'),
    tr('Que isso!'),
  ],
  laugh: ['KKKKK', tr('Hahaha!'), '😂😂😂'],
};

/** Leaving a gathering because work called. */
export const CALLED: Pool = [tr('Opa, me chamaram! 🏃'), tr('Fui! Trabalho chegou'), tr('Volto já!'), tr('Ih, tenho que ir!')];
/** Leaving a gathering because the shell command finished. */
export const SHELL_DONE: Pool = [tr('Meu comando terminou! 🏃'), tr('Terminou o build, fui!')];

/** The small-talk topic each trait pulls. */
export const TRAIT_TOPICS: Partial<Record<TraitId, keyof typeof CHAT>> = {
  fofoca: 'fofoca',
  cafeina: 'cafeina',
  piadas: 'piadas',
  esporte: 'esporte',
  series: 'series',
  games: 'games',
  leitura: 'leitura',
  calma: 'calma',
  apostas: 'apostas',
  economia: 'economia',
};

/** A line tied to the local day/hour: the first rule whose clock test passes wins. */
interface TimeRule {
  applies: (day: number, hour: number) => boolean;
  text: () => string;
}

const FRIDAY = 5;
const MONDAY = 1;

const TIME_RULES: readonly TimeRule[] = [
  { applies: (day, hour) => day === FRIDAY && hour >= 12, text: () => tr('Sextou! 🎉') },
  { applies: (day, hour) => day === MONDAY && hour < 12, text: () => tr('Segunda-feira, né…') },
  { applies: (_day, hour) => hour >= 6 && hour < 10, text: () => tr('Bom dia! ☀️') },
  { applies: (_day, hour) => hour >= 11 && hour < 14, text: () => tr('Que fome… almoço? 🍽️') },
  { applies: (_day, hour) => hour >= 20 || hour < 5, text: () => tr('Ainda aqui a essa hora? 🌙') },
];

/** Line tied to the local day/hour, when there is one (Friday, Monday, morning, lunch, night). */
export function timeLine(date: Date): string | null {
  const day = date.getDay();
  const hour = date.getHours();
  return TIME_RULES.find((rule) => rule.applies(day, hour))?.text() ?? null;
}

/** The values a line can have blanks for. */
export interface LineVars {
  nome?: string;
  sala?: string;
  v?: number | string;
  a?: number | string;
  b?: number | string;
}

/** Fills in the blanks of a line. When a blank has no value the line is discarded (returns null). */
export function fill(line: string, vars: LineVars): string | null {
  let complete = true;
  const filled = line.replace(/\{(nome|sala|v|a|b)\}/g, (_match, key: keyof LineVars) => {
    const value = vars[key];
    if (value === undefined || value === '') {
      complete = false;
      return '';
    }
    return String(value);
  });
  return complete ? filled : null;
}

/** Draws a line from the pool (avoiding `avoid` and the ones that cannot be filled in). */
export function pick(pool: Pool, rng: () => number, vars: LineVars = {}, avoid?: string | null): string {
  const size = pool.length;
  const start = Math.floor(rng() * size);
  let fallback: string | null = null;
  for (let offset = 0; offset < size; offset++) {
    const line = fill(pool[(start + offset) % size], vars);
    if (line === null) continue;
    if (line !== avoid) return line;
    fallback ??= line;
  }
  return fallback ?? pool.find((candidate) => !/\{\w+\}/.test(candidate)) ?? '…';
}
