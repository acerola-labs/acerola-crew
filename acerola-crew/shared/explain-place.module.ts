// Describes in words where a path lands (the project, the agent's own notebooks, secrets, the system...) and what writing there risks.
import { basename } from './basename.util';
import { safe } from './explain-text.util';
import type { ExplainContext, Place, Zone } from './explain-types.type';
import { tr } from './i18n.module';
import type { PlainRisk } from './types.type';

const HOME_RE = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root|[A-Za-z]:\/Users\/[^/]+)(?=\/|$)/;
const SECRETS_RE =
  /(^|\/)(\.ssh|\.aws|\.gnupg|\.gpg|\.kube|\.docker\/config\.json|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.env(\.[^/]+)?|credentials?(\.[^/]+)?|secrets?(\.[^/]+)?|id_(rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx|keychain(-db)?))(\/|$)/i;
const TEMP_RE =
  /^(\/tmp|\/private\/tmp|\/var\/tmp|\/var\/folders|\/private\/var\/folders|[A-Za-z]:\/Users\/[^/]+\/AppData\/Local\/Temp)(\/|$)/i;
const SYSTEM_RE =
  /^(\/etc|\/usr|\/bin|\/sbin|\/opt|\/var|\/private|\/Library|\/System|\/Applications|\/boot|\/proc|\/dev|[A-Za-z]:\/(Windows|Program Files[^/]*))(\/|$)/i;
const ABSOLUTE_PATH = /^(\/|[A-Za-z]:\/)/;

/** Longest folder name shown in a sentence. */
const MAX_FOLDER_CHARS = 40;

/** Known folders of the account: [with the preposition, without it]. */
const HOME_FOLDERS: Record<string, () => [string, string]> = {
  Desktop: () => [tr('na sua Área de Trabalho'), tr('a sua Área de Trabalho')],
  Documents: () => [tr('na sua pasta Documentos'), tr('a sua pasta Documentos')],
  Downloads: () => [tr('na sua pasta Downloads'), tr('a sua pasta Downloads')],
  Pictures: () => [tr('na sua pasta Imagens'), tr('a sua pasta Imagens')],
  Movies: () => [tr('na sua pasta Vídeos'), tr('a sua pasta Vídeos')],
  Music: () => [tr('na sua pasta Músicas'), tr('a sua pasta Músicas')],
  Library: () => [tr('numa pasta interna da sua conta (Library)'), tr('uma pasta interna da sua conta (Library)')],
};

/** The risk of WRITING in each kind of place (reading is always low). */
const WRITE_RISK: Record<Zone, PlainRisk> = {
  project: 'baixo',
  claude: 'baixo',
  codex: 'baixo',
  crew: 'baixo',
  temp: 'baixo',
  secrets: 'alto',
  system: 'alto',
  home: 'medio',
  unknown: 'medio',
};

/** Why writing in each kind of place has that risk; `verb` is the action ("gravar", "editar"...). */
const WRITE_WHY: Record<Zone, (verb: string) => string> = {
  project: () => tr('Risco baixo: mexe só dentro do projeto, e o git guarda a versão anterior.'),
  claude: () => tr('Risco baixo: é a pasta interna da ferramenta, não mexe nos seus projetos.'),
  codex: () => tr('Risco baixo: é a pasta interna da ferramenta, não mexe nos seus projetos.'),
  crew: () => tr('Risco baixo: só as anotações do Crew.'),
  temp: () => tr('Risco baixo: pasta temporária, que o sistema limpa sozinho.'),
  secrets: () => tr('Risco alto: mexe em senhas e chaves de acesso.'),
  system: (verb) => tr('Risco alto: {0} em pasta do sistema pode afetar o computador inteiro.', [verb]),
  home: (verb) => tr('Risco médio: {0} fora do projeto da sessão.', [verb]),
  unknown: (verb) => tr('Risco médio: {0} fora do projeto da sessão.', [verb]),
};

function placeOf(zone: Zone, label: string, noun: string): Place {
  return { zone, label, noun };
}

/** Normalizes slashes and `~`. */
function norm(path: string, home?: string): string {
  let normalized = path.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalized === '~' || normalized.startsWith('~/')) normalized = `${home ?? '~'}${normalized.slice(1)}`;
  if (home && normalized.startsWith('$HOME')) normalized = `${home}${normalized.slice(5)}`;
  return normalized;
}

/** Path relative to `base` (without the slash), or undefined when it is not inside it. */
function under(path: string, base: string | undefined): string | undefined {
  if (!base) return undefined;
  const root = base.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!root) return undefined;
  if (path === root) return '';
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;
}

/** Name of the project folder, for "in the project X". */
export function projectName(project: string | undefined): string {
  return project ? basename(project.replace(/\\/g, '/')) || project : '';
}

/** "/Users/x/a/b" -> "~/a/b". */
function shortHome(path: string, home: string | undefined): string {
  const root = home ?? HOME_RE.exec(path)?.[1];
  return root && (path === root || path.startsWith(`${root}/`)) ? `~${path.slice(root.length)}` : path;
}

/** What is known about a path while its place is being decided. */
interface PlaceScope {
  path: string;
  home: string | undefined;
  project: string | undefined;
  projectName: string;
}

/** A path inside the project, given as the part below the project folder. */
function inProject(relative: string, name: string): Place {
  const dir = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
  if (!name) return placeOf('project', tr('na pasta do projeto'), tr('a pasta do projeto'));
  if (dir)
    return placeOf(
      'project',
      tr('na pasta {0} do projeto {1}', [safe(dir, MAX_FOLDER_CHARS), name]),
      tr('a pasta {0} do projeto {1}', [safe(dir, MAX_FOLDER_CHARS), name]),
    );
  return placeOf('project', tr('na pasta do projeto {0}', [name]), tr('a pasta do projeto {0}', [name]));
}

/** What the first folder below the home folder says: the agents' own notebooks, the Crew notes, the known folders. */
function inHome(top: string): Place {
  if (/^\.claude/.test(top))
    return placeOf('claude', tr('no caderno interno do Claude Code (~/{0})', [top]), tr('o caderno interno do Claude Code (~/{0})', [top]));
  if (/^\.codex/.test(top))
    return placeOf('codex', tr('no caderno interno do Codex (~/{0})', [top]), tr('o caderno interno do Codex (~/{0})', [top]));
  if (top === '.crew') return placeOf('crew', tr('nas anotações do Crew (~/.crew)'), tr('as anotações do Crew (~/.crew)'));
  if (!top) return placeOf('home', tr('na pasta pessoal da sua conta'), tr('a pasta pessoal da sua conta'));
  if (Object.hasOwn(HOME_FOLDERS, top)) return placeOf('home', ...HOME_FOLDERS[top]());
  return placeOf(
    'home',
    tr('na pasta {0} da sua conta, fora do projeto', [safe(top, MAX_FOLDER_CHARS)]),
    tr('a pasta {0} da sua conta, fora do projeto', [safe(top, MAX_FOLDER_CHARS)]),
  );
}

/** One step of deciding the place; undefined passes the path to the next step. */
type PlaceRule = (scope: PlaceScope) => Place | undefined;

const secretsPlace: PlaceRule = ({ path, home }) => {
  if (!SECRETS_RE.test(path)) return undefined;
  const shown = safe(shortHome(path, home), MAX_FOLDER_CHARS);
  return placeOf('secrets', tr('nas suas chaves e senhas ({0})', [shown]), tr('as suas chaves e senhas ({0})', [shown]));
};

const projectPlace: PlaceRule = ({ path, project, projectName: name }) => {
  const relative = under(path, project);
  return relative === undefined ? undefined : inProject(relative, name);
};

/** A relative path (no `/` or `~`) counts as inside the project. */
const relativePlace: PlaceRule = ({ path, projectName: name }) => (ABSOLUTE_PATH.test(path) ? undefined : inProject(path, name));

const tempPlace: PlaceRule = ({ path }) =>
  TEMP_RE.test(path) ? placeOf('temp', tr('numa pasta temporária do computador'), tr('uma pasta temporária do computador')) : undefined;

const homePlace: PlaceRule = ({ path, home }) => {
  const below = under(path, home ?? HOME_RE.exec(path)?.[1]);
  return below === undefined ? undefined : inHome(below.split('/')[0] ?? '');
};

const systemPlace: PlaceRule = ({ path }) => {
  if (!SYSTEM_RE.test(path)) return undefined;
  const shown = safe(path.split('/').slice(0, 2).join('/'), 30);
  return placeOf('system', tr('numa pasta do sistema ({0})', [shown]), tr('uma pasta do sistema ({0})', [shown]));
};

/** The steps, in the order they are tried. */
const PLACE_RULES: readonly PlaceRule[] = [secretsPlace, projectPlace, relativePlace, tempPlace, homePlace, systemPlace];

/**
 * Describes in words where a path is. A relative path (no `/` or `~`) counts as inside the project. The label already comes
 * with the preposition ("na pasta do projeto X", "no caderno interno do Claude Code").
 */
export function describePlace(rawPath: string, ctx: ExplainContext): Place {
  const home = ctx.home ? norm(ctx.home) : undefined;
  const project = ctx.project ? norm(ctx.project, home) : undefined;
  const scope: PlaceScope = { path: norm(rawPath, home), home, project, projectName: projectName(project) };
  for (const rule of PLACE_RULES) {
    const place = rule(scope);
    if (place) return place;
  }
  const shown = safe(shortHome(scope.path, home), 50);
  return placeOf('unknown', tr('fora do projeto ({0})', [shown]), tr('fora do projeto ({0})', [shown]));
}

/** Risk of WRITING in a place (reading is always low). */
export function writeRisk(place: Place): PlainRisk {
  return WRITE_RISK[place.zone] ?? 'medio';
}

/** Why writing there has that risk. */
export function writeWhy(place: Place, verb: string): string {
  return (WRITE_WHY[place.zone] ?? WRITE_WHY.unknown)(verb);
}

/** Short name of a file for the sentence ("estado.json"; without a readable name, empty). */
export function fileName(path: string): string {
  const name = basename(path.replace(/\\/g, '/'));
  return name && !name.includes('$') ? safe(name, 60) : '';
}

/** "o arquivo X" / "o arquivo X e mais N" (for commands with several targets). */
export function filesPhrase(paths: string[], folder = false): string {
  const names = paths.map(fileName).filter(Boolean);
  const noun = folder ? tr('a pasta') : tr('o arquivo');
  if (!names.length) return folder ? tr('uma pasta') : tr('um arquivo');
  if (names.length === 1) return `${noun} ${names[0]}`;
  if (names.length === 2) return tr('{0} {1} e {2}', [folder ? tr('as pastas') : tr('os arquivos'), names[0], names[1]]);
  return tr('{0} {1} e mais {2}', [folder ? tr('as pastas') : tr('os arquivos'), names[0], names.length - 1]);
}

/** Builds a place with no sentence, for a path that is missing. */
export function unknownPlace(): Place {
  return placeOf('unknown', '', '');
}
