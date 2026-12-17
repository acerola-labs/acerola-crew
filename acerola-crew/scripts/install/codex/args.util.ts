// Command-line options of the Codex hook installer.
import { isAbsolute } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import { ArgReader, FatalError, isValidPort, portFromEnv } from '../cli-args.util';
import { DEFAULT_PORT, DEFAULT_WAIT_S, MAX_WAIT_S, MIN_NODE_MAJOR, MIN_WAIT_S } from './hook/hook.config';

/** The help text of `npm run codex:<command>`. */
export const USAGE = tr(
  'Uso: npm run codex:<install|uninstall|status> [-- opções]\n\n  install     acrescenta os hooks do Crew no hooks.json de cada pasta do Codex (faz backup antes)\n  uninstall   tira os hooks do Crew de cada pasta (os outros hooks ficam)\n  status      mostra se os hooks estão lá e se o Crew está respondendo\n\nOpções:\n  --dry-run        mostra o que mudaria, sem gravar nada\n  --conta <id>     só a pasta desta conta (o nome da pasta, ex.: .codex)\n  --port <n>       porta do Crew (padrão: CREW_PORT ou {0})\n  --espera <s>     quanto o Codex espera sua resposta no Crew antes de pedir a aprovação no terminal\n                   (padrão: {1} s; entre {2} e {3})\n  --node <caminho> o Node {4}+ que roda os hooks (padrão: o `node` que o Codex acha, se for {5}+: o do shell\n                   de login no macOS/Linux, o do PATH no Windows; senão o primeiro {6}+ entre /opt/homebrew/bin,\n                   /usr/local/bin e o deste comando; no Windows, o deste comando, na forma do PowerShell)\n  -h, --help       mostra esta ajuda\n\nPastas: CREW_CODEX_DIRS (lista separada por vírgula) ou CODEX_HOME e as pastas ~/.codex* do Codex.\nDepois de instalar, abra o Codex e aprove os hooks do Crew em /hooks.',
  [DEFAULT_PORT, DEFAULT_WAIT_S, MIN_WAIT_S, MAX_WAIT_S, MIN_NODE_MAJOR, MIN_NODE_MAJOR, MIN_NODE_MAJOR],
);

/** What the command line asks for. */
export interface RunOptions {
  command: 'install' | 'uninstall' | 'status';
  dryRun: boolean;
  /** Only the folder of this account (basename). */
  account?: string;
  port: number;
  waitS: number;
  /** --node: the Node of the hooks, with an absolute path (without it, chooseNode). */
  node?: string;
}

/** The options gathered so far while the arguments are read. */
interface ParseState {
  command?: RunOptions['command'];
  dryRun: boolean;
  account?: string;
  port: number;
  waitS: number;
  node?: string;
}

/** Applies one option to the parse state, reading its value from the following arguments when it takes one. */
type OptionHandler = (state: ParseState, reader: ArgReader) => void;

/** The commands the installer understands. */
const COMMANDS = ['install', 'uninstall', 'status'] as const;

/** Each `--option`, by name. */
const OPTION_HANDLERS: Record<string, OptionHandler> = {
  '--dry-run': (state) => {
    state.dryRun = true;
  },
  '--conta': (state, reader) => {
    state.account = reader.next();
    if (!state.account) throw new FatalError(tr('--conta precisa do nome da pasta da conta (ex.: .codex).'));
  },
  '--port': (state, reader) => {
    state.port = Number(reader.next());
    if (!isValidPort(state.port)) throw new FatalError(tr('--port precisa de um número entre 1 e 65535.'));
  },
  '--espera': (state, reader) => {
    state.waitS = Number(reader.next());
    if (!Number.isInteger(state.waitS) || state.waitS < MIN_WAIT_S || state.waitS > MAX_WAIT_S) {
      throw new FatalError(tr('--espera precisa de um número de segundos entre {0} e {1}.', [MIN_WAIT_S, MAX_WAIT_S]));
    }
  },
  '--node': (state, reader) => {
    state.node = reader.next();
    if (!state.node || !isAbsolute(state.node))
      throw new FatalError(tr('--node precisa do caminho absoluto de um Node 22+ (ex.: /opt/homebrew/bin/node).'));
  },
};

/** Whether the word is one of the commands. */
function isCommand(word: string): word is RunOptions['command'] {
  return (COMMANDS as readonly string[]).includes(word);
}

/** Applies one argument: an option, or the command word (only the first one counts). */
function applyArgument(state: ParseState, argument: string, reader: ArgReader): void {
  if (Object.hasOwn(OPTION_HANDLERS, argument)) OPTION_HANDLERS[argument](state, reader);
  else if (isCommand(argument) && !state.command) state.command = argument;
  else throw new FatalError(tr('opção desconhecida: {0}\n\n{1}', [argument, USAGE]));
}

/** Reads the command line: the options, or 'help' when it asks for it. */
export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): RunOptions | 'help' {
  const state: ParseState = { dryRun: false, port: portFromEnv(env, DEFAULT_PORT), waitS: DEFAULT_WAIT_S };
  const reader = new ArgReader(argv);
  while (reader.hasNext()) {
    const argument = reader.next() as string;
    if (argument === '-h' || argument === '--help') return 'help';
    applyArgument(state, argument, reader);
  }
  if (!state.command) throw new FatalError(tr('diga o que fazer: install, uninstall ou status.\n\n{0}', [USAGE]));
  const { command, dryRun, account, port, waitS, node } = state;
  return { command, dryRun, account, port, waitS, ...(node ? { node } : {}) };
}
