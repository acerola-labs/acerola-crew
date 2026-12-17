// Reading one already-split shell command: peeling prefixes, finding redirects, positional arguments and the git subcommand.
import { basename } from '../basename.util';
import { tr } from '../i18n.module';

/** A variable assignment word (`NAME=value`). */
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Maximum number of prefixes peeled off one command. */
const MAX_WRAPPER_DEPTH = 12;

/**
 * Prefixes that only modify how the command runs (the real command comes after), with the flags of each one that take a
 * separate value (e.g. `nice -n 10`, `npx -p package`, `sudo -u someone`).
 */
const WRAPPERS: Record<string, ReadonlySet<string>> = {
  sudo: new Set(['-u', '-g', '-p', '-C', '-h', '-U']),
  time: new Set(),
  nohup: new Set(),
  exec: new Set(['-a']),
  builtin: new Set(),
  nice: new Set(['-n']),
  caffeinate: new Set(['-t', '-w']),
  stdbuf: new Set(),
  unbuffer: new Set(),
  command: new Set(),
  npx: new Set(['-p', '--package', '-c', '--call']),
  bunx: new Set(['-p', '--package']),
  env: new Set(['-u', '-C', '-S', '--unset', '--chdir']),
};

/** Peels one prefix off the words: the remaining words, null to stop here, undefined when the rule does not apply. */
type UnwrapRule = (words: string[]) => string[] | null | undefined;

const GROUP_OPENERS = new Set(['(', '{', '!']);
const TIMEOUT_PROGRAMS = new Set(['timeout', 'gtimeout']);
const PACKAGE_RUNNERS = new Set(['pnpm', 'yarn']);

const unwrapAssignment: UnwrapRule = (words) => (ASSIGNMENT.test(words[0]) ? words.slice(1) : undefined);

const unwrapGroupOpener: UnwrapRule = (words) => (GROUP_OPENERS.has(words[0]) ? words.slice(1) : undefined);

const stopAtCommandLookup: UnwrapRule = (words) => (words[0] === 'command' && (words[1] === '-v' || words[1] === '-V') ? null : undefined);

const unwrapTimeout: UnwrapRule = (words) => {
  if (!TIMEOUT_PROGRAMS.has(words[0])) return undefined;
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i += words[i] === '-s' || words[i] === '-k' ? 2 : 1;
  return words.slice(i + 1);
};

const unwrapPackageRunner: UnwrapRule = (words) => {
  const isDlx = PACKAGE_RUNNERS.has(words[0]) && (words[1] === 'dlx' || words[1] === 'exec');
  return isDlx || (words[0] === 'npm' && words[1] === 'exec') ? words.slice(2) : undefined;
};

const unwrapValuedWrapper: UnwrapRule = (words) => {
  const head = words[0];
  const valued = Object.hasOwn(WRAPPERS, head) ? WRAPPERS[head] : undefined;
  // A lone prefix (`env`, `time`) is the command itself.
  if (!valued || words.length === 1) return null;
  let i = 1;
  while (i < words.length && words[i].startsWith('-') && words[i] !== '--') i += valued.has(words[i]) ? 2 : 1;
  if (words[i] === '--') i++;
  return words.slice(i);
};

/** In the order they are tried; the last one always answers (a null ends the peeling). */
const UNWRAP_RULES: readonly UnwrapRule[] = [
  unwrapAssignment,
  unwrapGroupOpener,
  stopAtCommandLookup,
  unwrapTimeout,
  unwrapPackageRunner,
  unwrapValuedWrapper,
];

/** One peeling step, or null when nothing more comes off. */
function unwrapOnce(words: string[]): string[] | null {
  for (const rule of UNWRAP_RULES) {
    const result = rule(words);
    if (result !== undefined) return result;
  }
  return null;
}

/** Takes off assignments (`X=1`), prefixes (`nohup`, `npx -y`, `timeout 30`...) and returns the real command. */
export function stripWrappers(words: string[]): string[] {
  let rest = words.slice();
  for (let guard = 0; guard < MAX_WRAPPER_DEPTH && rest.length; guard++) {
    const next = unwrapOnce(rest);
    if (!next) break;
    rest = next;
  }
  while (rest.length && /^[)}]$/.test(rest[rest.length - 1])) rest = rest.slice(0, -1);
  return rest;
}

/** File that receives the standard output (`> file`, `>>file`, `1> file`), if any. */
export function stdoutTarget(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const match = /^1?(>>?)(.*)$/.exec(args[i]);
    if (match) return match[2] || args[i + 1];
  }
  return undefined;
}

/** Commands that only set the stage and say nothing about what the agent is doing. */
const SETUP_COMMANDS =
  /^(cd|pushd|popd|set|shopt|source|\.|true|false|:|trap|ulimit|umask|clear|sleep|echo|printf|do|done|then|fi|else|esac)$/;
const DECLARATION_COMMANDS = new Set(['export', 'unset', 'local', 'readonly']);
const ECHO_COMMANDS = new Set(['echo', 'printf']);

/** Whether a declaration (`export A=1`, `unset B`) only names variables or flags. */
function isPlainDeclaration(words: string[]): boolean {
  return words.slice(1).every((x) => ASSIGNMENT.test(x) || /^[A-Za-z_]\w*$/.test(x) || x.startsWith('-'));
}

/** A segment that does not say what the agent is doing (setup): `cd`, `X=1`, `set -e`, `sleep 2`, `echo`... */
export function isNoise(words: string[]): boolean {
  if (!words.length) return true;
  const [head] = words;
  if (words.every((x) => ASSIGNMENT.test(x))) return true;
  if (DECLARATION_COMMANDS.has(head)) return isPlainDeclaration(words);
  if (ECHO_COMMANDS.has(head) && stdoutTarget(words.slice(1))) return false;
  return SETUP_COMMANDS.test(head);
}

/** A redirect operator alone (the target is the next word), and one with the target glued to it. */
const REDIRECT_ALONE = /^\d*(?:>>?|<<?<?|>&|&>)$/;
const REDIRECT_GLUED = /^\d*(?:>>?|<<?<?|>&|&>)/;

/** Words that are redirects (and their target, when separate) leave the argument list. */
export function withoutRedirects(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (REDIRECT_ALONE.test(arg)) i++;
    else if (!REDIRECT_GLUED.test(arg)) out.push(arg);
  }
  return out;
}

/** Positional arguments, skipping flags (and the value of the flags listed in `valued`). */
export function positionals(args: string[], valued: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  const kept = withoutRedirects(args);
  for (let i = 0; i < kept.length; i++) {
    const arg = kept[i];
    if (arg === '--') {
      out.push(...kept.slice(i + 1));
      break;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      if (valued.has(arg)) i++;
    } else out.push(arg);
  }
  return out;
}

/** Whether a word can be a file name worth showing. */
export function looksLikeFile(word: string): boolean {
  return !!word && !word.includes('$') && !/^\d+$/.test(word) && word !== '-';
}

/** "a.ts", "a.ts e b.ts", "a.ts e mais 3" (or undefined when there is no readable file). */
export function filesLabel(files: string[]): string | undefined {
  const names = files.filter(looksLikeFile).map((file) => basename(file) || file);
  if (!names.length) return undefined;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} e ${names[1]}`;
  return tr('{0} e mais {1}', [names[0], names.length - 1]);
}

/** Index of the git subcommand in `words`, starting the search at `from` and skipping options (`-C dir`, `-c k=v`, flags). */
export function gitSubcommandIndex(words: string[], from: number): number {
  let i = from;
  while (i < words.length && words[i].startsWith('-')) i += words[i] === '-C' || words[i] === '-c' ? 2 : 1;
  return i;
}
