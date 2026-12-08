// Shell rules for the computer itself: waiting, processes, the editor, shells and scripts.
import { make } from './description-make.util';
import { tr } from './i18n.module';
import { basename } from './basename.util';
import { looksLikeFile, positionals, withoutRedirects } from './shell-command.util';
import type { ShellRule } from './shell-rule.type';
import { whenProg } from './shell-rule.util';

/** The language each interpreter runs, for "Running a Python script". */
const LANG: Record<string, string> = {
  node: 'Node',
  python: 'Python',
  python3: 'Python',
  ruby: 'Ruby',
  php: 'PHP',
  deno: 'Deno',
  bun: 'Bun',
  tsx: 'TypeScript',
  'ts-node': 'TypeScript',
  perl: 'Perl',
};

/** Flags of the interpreters that take code or a module as the next word (so that word is not a script). */
const INLINE_CODE_FLAG = /^-[ecpr]$|^--(eval|print|import|require|loader)$/;
const INTERPRETERS = /^(node|python3?|ruby|php|deno|bun|tsx|ts-node|perl|java)$/;
const PATH_LIKE_COMMAND = /^(\.{0,2}\/|~\/)/;
const SCRIPT_EXTENSION = /\.(sh|bash|zsh|py|rb|mjs|js|ts)$/;
/** Highest nesting of `bash -c` that is followed. */
const MAX_NESTED_SHELLS = 3;

const waitRule: ShellRule = whenProg(/^(sleep|wait)$/, () => make('wait', '⏳', tr('Aguardando um pouco')));

const openRule: ShellRule = whenProg(/^(open|xdg-open)$/, () => make('run', '🖥️', tr('Abrindo no computador')));

const editorRule: ShellRule = whenProg(/^(code|cursor|subl|vim|nvim|nano|emacs)$/, () => make('edit', '✏️', tr('Abrindo no editor')));

const killRule: ShellRule = whenProg(/^(pkill|kill|killall)$/, () => make('run', '🛑', tr('Parando um processo')));

const portRule: ShellRule = whenProg(/^lsof$/, ({ args }) => {
  const port = args.map((arg) => /^(?:-i)?(?:tcp)?:(\d{2,5})$/i.exec(arg)?.[1]).find(Boolean);
  return make('run', '🔌', port ? tr('Conferindo quem usa a porta {0}', [port]) : tr('Conferindo processos e portas'));
});

const processListRule: ShellRule = whenProg(/^(ps|pgrep|top|htop|jobs)$/, () => make('run', '🔍', tr('Conferindo processos')));

const programLookupRule: ShellRule = ({ prog, args }) =>
  /^(which|whereis|type)$/.test(prog) || (prog === 'command' && /^-[vV]$/.test(args[0] ?? ''))
    ? make('search', '🔎', tr('Procurando um programa'))
    : undefined;

const compareRule: ShellRule = whenProg(/^(diff|cmp|comm|colordiff|delta)$/, () => make('read', '🔀', tr('Comparando arquivos')));

const dateRule: ShellRule = whenProg(/^date$/, () => make('run', '🕒', tr('Conferindo a data e a hora')));

const environmentRule: ShellRule = whenProg(/^(env|printenv)$/, () => make('run', '🔍', tr('Conferindo variáveis de ambiente')));

const fileInfoRule: ShellRule = whenProg(/^(stat|file|md5|md5sum|shasum|sha256sum|realpath|readlink)$/, () =>
  make('read', '🔍', tr('Conferindo um arquivo')),
);

const claudeRule: ShellRule = whenProg(/^claude$/, () => make('run', '🤖', tr('Rodando o Claude Code')));

const clipboardRule: ShellRule = whenProg(/^(pbcopy|pbpaste)$/, () => make('run', '📋', tr('Usando a área de transferência')));

const shellRule: ShellRule = whenProg(/^(bash|sh|zsh|fish)$/, ({ args, depth, describeNested }) => {
  const flagAt = args.indexOf('-c');
  if (flagAt >= 0 && args[flagAt + 1] && depth < MAX_NESTED_SHELLS) return describeNested(args[flagAt + 1], depth + 1) ?? null;
  const script = positionals(args).find(looksLikeFile);
  return make('run', '▶️', script ? tr('Executando {0}', [basename(script)]) : tr('Executando um script de shell'));
});

/** The script an interpreter runs: the first path-like word that is not a flag value, a version or a redirect. */
function findScript(list: string[]): string | undefined {
  return list.find(
    (word, i) => !word.startsWith('-') && !INLINE_CODE_FLAG.test(list[i - 1] ?? '') && /[./]/.test(word) && !/^\d+(\.\d+)*$/.test(word),
  );
}

/** Whether the command runs code through an interpreter (`node a.js`, `go run`). */
function isInterpreterRun(prog: string, args: string[]): boolean {
  return INTERPRETERS.test(prog) || (prog === 'go' && args[0] === 'run');
}

const interpreterRule: ShellRule = ({ prog, args }) => {
  if (!isInterpreterRun(prog, args)) return undefined;
  // Ignores flags, redirects/heredoc and inline code (-e/-c '...').
  const list = withoutRedirects(prog === 'go' ? args.slice(1) : args);
  const script = findScript(list);
  if (script && !/^(-m|-c)$/.test(list[0] ?? '')) return make('run', '▶️', tr('Executando {0}', [basename(script)]));
  if (list[0] === '-m' && list[1]) return make('run', '▶️', tr('Executando o módulo {0}', [list[1]]));
  return make('run', '▶️', tr('Executando um script {0}', [LANG[prog] ?? prog]));
};

const pathRule: ShellRule = ({ prog, words }) =>
  PATH_LIKE_COMMAND.test(words[0]) || SCRIPT_EXTENSION.test(words[0]) ? make('run', '▶️', tr('Executando {0}', [prog])) : undefined;

/** The rules for the computer itself, in the order they are tried. */
export const SYSTEM_RULES: readonly ShellRule[] = [
  waitRule,
  openRule,
  editorRule,
  killRule,
  portRule,
  processListRule,
  programLookupRule,
  compareRule,
  dateRule,
  environmentRule,
  fileInfoRule,
  claudeRule,
  clipboardRule,
  shellRule,
  interpreterRule,
  pathRule,
];
