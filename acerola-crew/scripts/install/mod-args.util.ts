// Command-line options of the mod installer.
import { tr } from '../../shared/i18n.module';
import { ArgReader, FatalError } from './cli-args.util';
import { MIN_CLAUDE_VERSION } from './mod-plugins.config';

/** The help text of `npm run mod:<command>`. */
export const USAGE = tr(
  'Uso: npm run mod:<install|uninstall|status> [-- opções]\n\n  install     instala o mod do Crew no Claude Code de cada conta (marketplace desta pasta + plugins)\n  uninstall   tira os plugins e o marketplace do Crew de cada conta\n  status      mostra, por conta, o marketplace, os plugins (e versões)\n\nOpções:\n  --sem-permissoes   não instala o plugin de responder permissões pelo escritório\n  --sem-mensagens    não instala o plugin de mandar mensagens pelo escritório (um já instalado continua)\n  --conta <pasta>    só esta conta (ex.: --conta ~/.claude-conta2); pode repetir\n  --dry-run          mostra o que faria, sem instalar nem gravar nada\n  --claude <cmd>     comando do Claude Code (padrão: claude, do PATH)\n  -h, --help         mostra esta ajuda\n\nPrecisa do Claude Code {0} ou mais novo.\n\nContas: as mesmas do servidor (~/.claude* com projects/ ou sessions/, CLAUDE_CONFIG_DIR ou\nCREW_CLAUDE_DIRS). Uso capturado em CREW_USAGE_DIR (padrão ~/.crew/usage).',
  [MIN_CLAUDE_VERSION],
);

/** What the command line asks for. */
export interface RunOptions {
  command: 'install' | 'uninstall' | 'status';
  dryRun: boolean;
  /** false with --sem-permissoes. */
  permissions: boolean;
  /** false with --sem-mensagens. */
  messages: boolean;
  /** --conta (empty = all the detected ones). */
  accounts: string[];
  claudeCmd?: string;
}

/** The options gathered so far while the arguments are read. */
interface ParseState {
  command?: RunOptions['command'];
  dryRun: boolean;
  permissions: boolean;
  messages: boolean;
  claudeCmd?: string;
  accounts: string[];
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
  '--sem-permissoes': (state) => {
    state.permissions = false;
  },
  '--sem-mensagens': (state) => {
    state.messages = false;
  },
  '--conta': (state, reader) => {
    const dir = reader.next();
    if (!dir) throw new FatalError(tr('--conta precisa da pasta da conta (ex.: --conta ~/.claude-conta2).'));
    state.accounts.push(dir);
  },
  '--claude': (state, reader) => {
    state.claudeCmd = reader.next();
    if (!state.claudeCmd) throw new FatalError(tr('--claude precisa de um comando ou caminho.'));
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
export function parseArgs(argv: string[]): RunOptions | 'help' {
  const state: ParseState = { dryRun: false, permissions: true, messages: true, accounts: [] };
  const reader = new ArgReader(argv);
  while (reader.hasNext()) {
    const argument = reader.next() as string;
    if (argument === '-h' || argument === '--help') return 'help';
    applyArgument(state, argument, reader);
  }
  if (!state.command) throw new FatalError(tr('diga o que fazer: install, uninstall ou status.\n\n{0}', [USAGE]));
  const { command, dryRun, permissions, messages, accounts, claudeCmd } = state;
  return { command, dryRun, permissions, messages, accounts, claudeCmd };
}
