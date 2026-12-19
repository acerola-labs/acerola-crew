// The real command inside the shell wrapper. Codex records the list it sent to the system:
// `["/bin/zsh","-lc","npm test"]` on macOS/Linux; `["pwsh.exe","-Command","git status"]`,
// `["powershell.exe","-NoProfile","-Command",…]` or `["cmd.exe","/d","/s","/c","dir"]` on Windows (the Desktop's code mode
// runs everything like this). Hooks and the model itself also send the whole text (`pwsh -NoProfile -Command "…"`).
// Pure and total: a strange input gives empty text, never an exception. It serves the parser (rollout.ts) and the terminal.

/** The shell that wrapped the command (null = there was no wrapper). */
export type WrapperShell = 'sh' | 'pwsh' | 'cmd';
/** A command together with the shell that wrapped it, if any. */
export interface ShellCommand {
  /** The real command, without the wrapper (`npm test`, `git push origin main`). */
  text: string;
  shell: WrapperShell | null;
}

/** Wrapper inside a wrapper (`pwsh -Command "cmd /c dir"`): unwraps up to this level. */
const MAX_DEPTH = 4;
/** Words read from the start of a text, after the shell and its options (the command itself does not need to be split). */
const MAX_HEAD_WORDS = 24;
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
/** pwsh/powershell options that take a value; the other `-X` before -Command are switches without a value. */
const PWSH_VALUED = [
  'executionpolicy',
  'windowstyle',
  'workingdirectory',
  'inputformat',
  'outputformat',
  'configurationname',
  'settingsfile',
];
const PWSH_VALUED_ALIASES = new Set(['ep', 'ex', 'w', 'wd', 'if', 'of', 'o']);

/** Program name: without the folder (`/` or `\`), in lowercase and without `.exe`. */
function programOf(word: string): string {
  const base = word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1).toLowerCase();
  return base.endsWith('.exe') ? base.slice(0, -4) : base;
}

function shellOf(word: string): WrapperShell | undefined {
  const prog = programOf(word);
  if (POSIX_SHELLS.has(prog)) return 'sh';
  if (prog === 'pwsh' || prog === 'powershell') return 'pwsh';
  if (prog === 'cmd') return 'cmd';
  return undefined;
}

/** Finds the index of the command's first word in the words of one shell's invocation, or -1. */
type CommandStartFinder = (words: string[]) => number;

/** `sh`: `-c`/`-lc`/`--command`, skipping `-o name` pairs and other options. */
const shCommandStart: CommandStartFinder = (words) => {
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (/^-[a-z]*c[a-z]*$/.test(word) || word.toLowerCase() === '--command') return i + 1;
    if (word === '-o' || word === '+o') i++;
    else if (!/^[-+]/.test(word)) return -1;
  }
  return -1;
};

/** Whether a pwsh option name (without dashes) takes a value, so the next word is skipped. */
function pwshTakesValue(name: string): boolean {
  return PWSH_VALUED_ALIASES.has(name) || (name.length >= 3 && PWSH_VALUED.some((option) => option.startsWith(name)));
}

/** `pwsh`/`powershell`: `-Command` (or any prefix of it, or `-c`), skipping valued options. */
const pwshCommandStart: CommandStartFinder = (words) => {
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (!/^(?:--?|\/)/.test(word)) return -1;
    const name = word.toLowerCase().replace(/^(?:--?|\/)/, '');
    if (name === 'c' || (name.length >= 3 && 'command'.startsWith(name))) return i + 1;
    if (pwshTakesValue(name)) i++;
  }
  return -1;
};

/** `cmd`: /d /s /q /e:on /v:off... up to /c (or /k). */
const cmdCommandStart: CommandStartFinder = (words) => {
  for (let i = 1; i < words.length; i++) {
    const lower = words[i].toLowerCase();
    if (lower === '/c' || lower === '/k') return i + 1;
    if (!words[i].startsWith('/')) return -1;
  }
  return -1;
};

/** Command-start finder of each wrapper shell. */
const COMMAND_START_FINDERS: Record<WrapperShell, CommandStartFinder> = {
  sh: shCommandStart,
  pwsh: pwshCommandStart,
  cmd: cmdCommandStart,
};

/**
 * Index of the command's first word (right after `-c`/`-lc`, `-Command`/`-c` or `/c`/`/k`), or -1 if it is not a wrapper
 * (`bash build.sh`, `pwsh -File x.ps1`, `pwsh -EncodedCommand …`).
 */
function commandStart(shell: WrapperShell, words: string[]): number {
  return COMMAND_START_FINDERS[shell](words);
}

/** Outer quotes of the cmd line: with /s, the first and the last always go; without it, only a pair that wraps everything with no other quote inside. */
function dequoteCmd(text: string, slashS: boolean): string {
  if (text.length < 2 || !text.startsWith('"') || !text.endsWith('"')) return text;
  const inner = text.slice(1, -1);
  return slashS || !inner.includes('"') ? inner.trim() : text;
}

/** Words joined with spaces (those with a space or a symbol go between single quotes), as the terminal shows them. */
function joinWords(words: string[]): string {
  return words
    .map((word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`))
    .join(' ')
    .trim();
}

function fromWords(words: string[]): ShellCommand {
  const shell = words.length ? shellOf(words[0]) : undefined;
  const commandIndex = shell ? commandStart(shell, words) : -1;
  if (shell && commandIndex > 0 && commandIndex < words.length) {
    // sh -c: only the string after the flag (what comes after is $0, $1...); pwsh and cmd join the rest with spaces.
    const joined = (shell === 'sh' ? words[commandIndex] : words.slice(commandIndex).join(' ')).trim();
    // In the list, the cmd line's outer quotes are added by Rust: only a pair that already wraps everything comes out.
    const text = shell === 'cmd' ? dequoteCmd(joined, false) : joined;
    if (text) return { text, shell };
  }
  return { text: joinWords(words), shell: null };
}

/** A word of a text: the value (without the quotes) and where it starts and ends. */
interface Word {
  value: string;
  start: number;
  end: number;
  quoted: boolean;
}

/** Reads a quoted stretch whose opening quote is at `i`; returns its text and the index after the closing quote. */
function readQuoted(source: string, i: number): { text: string; next: number } {
  const quote = source[i];
  let text = '';
  i++;
  while (i < source.length && source[i] !== quote) {
    if (quote === '"' && source[i] === '\\' && source[i + 1] === '"') i++;
    text += source[i++];
  }
  return { text, next: i + 1 }; // past the closing quote
}

/**
 * Reads the word that starts at `i` (skipping spaces). "…" quotes (with \") and '…' join spaces; outside the quotes the
 * backslash is literal (`C:\x\pwsh.exe` stays whole). An unclosed quote goes to the end.
 */
function readWord(source: string, i: number): Word | undefined {
  while (i < source.length && /\s/.test(source[i])) i++;
  if (i >= source.length) return undefined;
  const start = i;
  let value = '';
  let quoted = false;
  while (i < source.length && !/\s/.test(source[i])) {
    if (source[i] !== '"' && source[i] !== "'") {
      value += source[i++];
      continue;
    }
    quoted = true;
    const part = readQuoted(source, i);
    value += part.text;
    i = part.next;
  }
  return { value, start, end: Math.min(i, source.length), quoted };
}

/** Reads up to MAX_HEAD_WORDS words from the start of the text. */
function readHeadWords(text: string): Word[] {
  const words: Word[] = [];
  for (let word = readWord(text, 0); word && words.length < MAX_HEAD_WORDS; word = readWord(text, word.end)) words.push(word);
  return words;
}

/** The command text after the wrapper words: the raw rest, or the value of a quoted word that runs to the end. */
function commandFromWords(text: string, words: Word[], commandIndex: number, shell: WrapperShell): string {
  const word = words[commandIndex];
  // The raw rest (inner quotes stay); a quoted word that runs to the end loses its outer quotes.
  const rest = text.slice(word.start).trim();
  if (shell === 'cmd') {
    const slashS = words.slice(1, commandIndex).some((item) => item.value.toLowerCase() === '/s');
    return dequoteCmd(rest, slashS).trim();
  }
  return (word.quoted && word.end >= text.length ? word.value : rest).trim();
}

function fromText(raw: string): ShellCommand {
  const text = raw.trim();
  const words = readHeadWords(text);
  const shell = words.length ? shellOf(words[0].value) : undefined;
  const commandIndex = shell
    ? commandStart(
        shell,
        words.map((item) => item.value),
      )
    : -1;
  if (!shell || commandIndex <= 0 || commandIndex >= words.length) return { text, shell: null };
  const cmd = commandFromWords(text, words, commandIndex, shell);
  return cmd ? { text: cmd, shell } : { text, shell: null };
}

function unwrapOnce(cmd: unknown): ShellCommand {
  if (typeof cmd === 'string') return fromText(cmd);
  if (!Array.isArray(cmd)) return { text: '', shell: null };
  return fromWords(cmd.filter((word): word is string => typeof word === 'string'));
}

/**
 * Accepts the CommandExecution/exec list (`["/bin/zsh","-lc","npm test"]`, `["pwsh.exe","-NoProfile","-Command","git status"]`,
 * `["cmd.exe","/d","/s","/c","dir"]`) or a text (which may be `pwsh -Command "..."`). Never throws.
 */
export function unwrapCommand(cmd: unknown): ShellCommand {
  try {
    let out = unwrapOnce(cmd);
    for (let depth = 1; depth < MAX_DEPTH && out.shell; depth++) {
      const inner = fromText(out.text);
      if (!inner.shell) break;
      out = inner;
    }
    return out;
  } catch {
    return { text: '', shell: null };
  }
}
