// Shell script reading for the GitHub events: splits a script into its simple commands and strips what comes before the program
// (assignments, `sudo`, `timeout 600`...).
import { shellWords } from '../../../shared/activity/activity.module';

/** A simple command of the script and the operator that comes after it ('' at the end). */
export interface Segment {
  words: string[];
  next: string;
}

const HEREDOC = /(?<!<)<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/g;
const QUOTES = new Set(["'", '"', '`']);
/** Operators of one character that end a simple command. */
const SINGLE_OPERATORS = new Set(['|', ';', '\n', '(', ')', '{', '}']);
/** Operators that only group or break lines: they separate commands like a `;`. */
const SEPARATING_OPERATORS = new Set(['\n', '(', ')', '{', '}']);

/** Removes the body of heredocs (commit/PR text is not a command). */
function withoutHeredocs(command: string): string {
  const out: string[] = [];
  let ends: string[] = [];
  for (const line of command.split('\n')) {
    if (ends.length) {
      if (line.trim() === ends[0]) ends = ends.slice(1);
      continue;
    }
    out.push(line);
    for (const match of line.matchAll(HEREDOC)) ends.push(match[2]);
  }
  return out.join('\n');
}

/** The operator that starts at position `i` of the script ('' when there is none). */
function operatorAt(src: string, i: number): string {
  const char = src[i];
  const following = src[i + 1];
  if ((char === '&' && following === '&') || (char === '|' && following === '|')) return char + char;
  if (SINGLE_OPERATORS.has(char)) return char;
  if (char === '&' && src[i - 1] !== '>' && src[i - 1] !== '<' && following !== '>') return char;
  return '';
}

/** Walks a script once, outside quotes and `$(...)`, and cuts it at the operators. */
class ScriptSplitter {
  private readonly segs: Segment[] = [];
  private start = 0;
  private quote: string | null = null;
  private depth = 0;
  private i = 0;

  constructor(private readonly src: string) {}

  /** The simple commands of the script, each with the operator that follows it. */
  split(): Segment[] {
    for (; this.i < this.src.length; this.i++) this.scan(this.src[this.i]);
    this.cut(this.src.length, '');
    if (this.segs.length) this.segs[this.segs.length - 1].next = '';
    return this.segs;
  }

  /** Closes the command that ends at `end`, followed by the operator `next`. */
  private cut(end: number, next: string): void {
    const text = this.src.slice(this.start, end).trim();
    if (text) this.segs.push({ words: shellWords(text), next });
    else if (this.segs.length && next) this.segs[this.segs.length - 1].next = next;
  }

  /** Handles one character of the script. */
  private scan(char: string): void {
    if (this.quote) return this.scanInQuote(char);
    if (char === '\\') {
      this.i++;
      return;
    }
    if (QUOTES.has(char)) {
      this.quote = char;
      return;
    }
    if (char === '$' && this.src[this.i + 1] === '(') {
      this.depth++;
      this.i++;
      return;
    }
    if (this.depth) return this.scanInSubshell(char);
    this.scanOperator();
  }

  /** Inside quotes: an escape skips the next character (except in single quotes); the same quote closes. */
  private scanInQuote(char: string): void {
    if (char === '\\' && this.quote !== "'") this.i++;
    else if (char === this.quote) this.quote = null;
  }

  /** Inside `$(...)`: only the parentheses count, so the nesting is followed. */
  private scanInSubshell(char: string): void {
    if (char === '(') this.depth++;
    else if (char === ')') this.depth--;
  }

  /** At the top level: an operator cuts the command here. */
  private scanOperator(): void {
    const operator = operatorAt(this.src, this.i);
    if (!operator) return;
    this.cut(this.i, SEPARATING_OPERATORS.has(operator) ? ';' : operator);
    this.i += operator.length - 1;
    this.start = this.i + 1;
  }
}

/**
 * Splits a shell script into simple commands: splits on `;`, `&&`, `||`, `|`, `&`, line breaks and
 * grouping parentheses, outside quotes and of `$(...)`/backticks (which stay whole inside the word).
 */
export function scriptSegments(command: string): Segment[] {
  return new ScriptSplitter(withoutHeredocs(command.slice(0, 20_000))).split();
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const WRAPPERS = new Set([
  'sudo',
  'nohup',
  'time',
  'command',
  'builtin',
  'exec',
  'env',
  'caffeinate',
  'then',
  'do',
  'else',
  'elif',
  'if',
  'while',
  'until',
  '!',
]);

/** Removes assignments (`X=1`), keywords (`then`, `do`) and prefixes (`timeout 600`, `nohup`). */
export function stripWrappers(words: string[]): string[] {
  let i = 0;
  for (let guard = 0; guard < 12 && i < words.length; guard++) {
    const word = words[i];
    if (ASSIGN.test(word) || WRAPPERS.has(word)) i++;
    else if (word === 'timeout' || word === 'gtimeout') {
      i++;
      while (i < words.length && words[i].startsWith('-')) i++;
      i++; // duration
    } else break;
  }
  return words.slice(i);
}
