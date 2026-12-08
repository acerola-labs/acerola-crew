// Splits a shell command into the segments the explanation reasons about, with sudo, pipes and redirects noted.
import { basename } from './basename.util';
import { DOWNLOAD_PROGRAMS, PIPE_INTERPRETERS, SHELL_PROGRAMS } from './explain-patterns.data';
import type { Seg } from './explain-types.type';
import { ASSIGNMENT } from './shell-command.util';
import { shellWords, splitShell } from './shell-words.util';

/** Prefixes that only modify how the command runs. */
const WRAP = new Set([
  'env',
  'time',
  'nohup',
  'exec',
  'nice',
  'caffeinate',
  'stdbuf',
  'unbuffer',
  'command',
  'builtin',
  'timeout',
  'gtimeout',
]);
/** Segments that only set the stage and say nothing about what the agent is doing. */
const NOISE = new Set([
  'cd',
  'pushd',
  'popd',
  'set',
  'shopt',
  'source',
  '.',
  'true',
  'false',
  ':',
  'trap',
  'ulimit',
  'umask',
  'clear',
  'sleep',
  'export',
  'unset',
  'local',
  'readonly',
  'do',
  'done',
  'then',
  'fi',
  'else',
  'esac',
  'wait',
  'echo',
  'printf',
]);
const TIMEOUT_PROGRAMS = new Set(['timeout', 'gtimeout']);
const SUDO_PROGRAMS = new Set(['sudo', 'doas']);
const NPX_PROGRAMS = new Set(['npx', 'bunx']);
/** Flags of the wrappers that take a value as the next word. */
const WRAP_VALUED_FLAG = /^(-u|-n|-p|-a|-C|-S|--package|--unset|--chdir)$/;
const SUDO_VALUED_FLAG = /^-[ugpChU]$/;
const NPX_VALUED_FLAG = /^(-p|--package|-c|--call)$/;
/** Maximum number of prefixes peeled off one segment. */
const MAX_PREFIXES = 12;
/** Longest command text that is read. */
const MAX_COMMAND_CHARS = 8_000;
/** Deepest `bash -c` nesting that is followed. */
const MAX_NESTED_SHELLS = 2;

/** One peeled prefix: the words that remain, and whether it was a sudo. */
interface PrefixStep {
  words: string[];
  sudo?: true;
}

/** Peels one prefix off the words, or returns undefined when the first word is not a prefix. */
type PrefixRule = (words: string[]) => PrefixStep | undefined;

const dropAssignment: PrefixRule = (words) => (ASSIGNMENT.test(words[0]) ? { words: words.slice(1) } : undefined);

const dropSudo: PrefixRule = (words) => {
  if (!SUDO_PROGRAMS.has(words[0])) return undefined;
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i += SUDO_VALUED_FLAG.test(words[i]) ? 2 : 1;
  return { words: words.slice(i), sudo: true };
};

/** Index of the first word after a `timeout` prefix: its flags and its duration. */
function afterTimeout(words: string[]): number {
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i++;
  return i + 1;
}

/** Index of the first word after the flags of a wrapper (`nice -n 10`, `env -u X`). */
function afterWrapperFlags(words: string[]): number {
  let i = 1;
  while (i < words.length && words[i].startsWith('-') && words[i] !== '--') i += WRAP_VALUED_FLAG.test(words[i]) ? 2 : 1;
  return i;
}

const dropWrapper: PrefixRule = (words) => {
  const head = words[0];
  if (!WRAP.has(head) || words.length <= 1) return undefined;
  let i = TIMEOUT_PROGRAMS.has(head) ? afterTimeout(words) : afterWrapperFlags(words);
  if (words[i] === '--') i++;
  return { words: words.slice(i) };
};

const dropPackageRunner: PrefixRule = (words) => {
  if (!NPX_PROGRAMS.has(words[0]) || words.length <= 1) return undefined;
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i += NPX_VALUED_FLAG.test(words[i]) ? 2 : 1;
  return { words: words.slice(i) };
};

const PREFIX_RULES: readonly PrefixRule[] = [dropAssignment, dropSudo, dropWrapper, dropPackageRunner];

/** Takes off the assignments and prefixes (sudo, env, nohup, npx...) and says whether there was a sudo. */
function peelPrefixes(words: string[]): { words: string[]; sudo: boolean } {
  let rest = words;
  let sudo = false;
  for (let guard = 0; guard < MAX_PREFIXES && rest.length; guard++) {
    const step = PREFIX_RULES.map((rule) => rule(rest)).find(Boolean);
    if (!step) break;
    rest = step.words;
    sudo = sudo || !!step.sudo;
  }
  return { words: rest, sudo };
}

/** The output redirects of a segment, and the words that are left. */
interface RedirectSplit {
  words: string[];
  redirect: string | undefined;
  append: boolean;
}

/** The output redirect a word starts (`>`, `>>`, `2>`), unless it is a descriptor copy such as `2>&1`. */
function outputRedirectOf(word: string): RegExpExecArray | null {
  return /^\d*>&\d*$/.test(word) ? null : /^(\d*)(>>?)(.*)$/.exec(word);
}

/** Takes the redirects out of the words (`> file`, `>> file`; stderr and input redirects are dropped). */
function splitRedirects(words: string[]): RedirectSplit {
  const clean: string[] = [];
  let redirect: string | undefined;
  let append = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const output = outputRedirectOf(word);
    if (output?.[1] === '2') {
      if (!output[3]) i++;
    } else if (output) {
      redirect = output[3] || words[++i];
      append = output[2] === '>>';
    } else if (/^(&>|&>>|<<?<?)$/.test(word)) i++;
    else if (!/^(&>|<<?<?)/.test(word)) clean.push(word);
  }
  return { words: clean, redirect, append };
}

/** One segment of text as a Seg; undefined when it is only setup. */
function parseSeg(text: string): Seg | undefined {
  const { words: unredirected, redirect, append } = splitRedirects(shellWords(text));
  const { words, sudo } = peelPrefixes(unredirected);
  if (!words.length) return redirect ? { words: ['echo'], prog: 'echo', sudo, redirect, append } : undefined;
  const prog = basename(words[0]);
  if (NOISE.has(prog) && !redirect && !sudo) return undefined;
  return { words, prog, sudo, redirect, append };
}

/** Whether the segment feeds a `curl … | sh` style download-and-run: the downloader feeds a shell or an interpreter. */
export function isDownloadAndRun(seg: Seg): boolean {
  return (
    !!seg.pipedFrom && DOWNLOAD_PROGRAMS.test(seg.pipedFrom.prog) && (SHELL_PROGRAMS.has(seg.prog) || PIPE_INTERPRETERS.test(seg.prog))
  );
}

/** Whether `segment` follows a `|` in the line: the operator is rebuilt from the original text, since splitShell drops it. */
function followsPipe(line: string, segment: string): boolean {
  const before = line.indexOf(segment);
  const operator = before > 0 ? line.slice(0, before).trimEnd().slice(-2) : '';
  return /(^|[^|])\|$/.test(operator);
}

/** The segments of the script inside `bash -c '…'`, or undefined when the segment is not such a call. */
function nestedShellSegments(seg: Seg, depth: number): Seg[] | undefined {
  if (!SHELL_PROGRAMS.has(seg.prog) || depth >= MAX_NESTED_SHELLS) return undefined;
  const flagAt = seg.words.indexOf('-c');
  if (flagAt < 0 || !seg.words[flagAt + 1]) return undefined;
  return shellSegments(seg.words[flagAt + 1], depth + 1).map((inner) => (seg.sudo ? { ...inner, sudo: true } : inner));
}

/** The segments of one line, each knowing which segment piped into it. */
function segmentsOfLine(line: string, depth: number): Seg[] {
  const out: Seg[] = [];
  let previous: Seg | undefined;
  for (const text of splitShell(line)) {
    const seg = parseSeg(text.replace(/^[({!]\s*/, '').replace(/\s*[)}]$/, ''));
    if (!seg) continue;
    if (followsPipe(line, text) && previous) seg.pipedFrom = previous;
    out.push(...(nestedShellSegments(seg, depth) ?? [seg]));
    previous = seg;
  }
  return out;
}

/** Splits a command into the top-level segments, with sudo, pipes and redirects noted. */
export function shellSegments(command: string, depth = 0): Seg[] {
  const text = command.replace(/\\\r?\n/g, ' ').slice(0, MAX_COMMAND_CHARS);
  return text
    .split(/\r?\n/)
    .map((rawLine) => rawLine.trim())
    .filter((line) => line && !line.startsWith('#'))
    .flatMap((line) => segmentsOfLine(line, depth));
}
