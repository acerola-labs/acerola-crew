// Shell tokenizing without expanding anything: words (quotes, backslashes, substitutions) and top-level operators.

/** Where the word scanner is: the words so far, the one being built, the open quote and the nesting. */
interface WordScan {
  text: string;
  words: string[];
  current: string;
  /** True once the current word has started (an empty `''` is still a word). */
  started: boolean;
  quote: string | null;
  /** Depth of `$( ... )` substitutions. */
  depth: number;
  /** True while inside a `` `...` `` substitution. */
  backtick: boolean;
}

/** Handles one character; returns the index of the last character it consumed, or undefined when the rule does not apply. */
type WordRule = (scan: WordScan, i: number) => number | undefined;

/** Characters a backslash can escape inside double quotes. */
const ESCAPABLE_IN_DOUBLE_QUOTES = '"\\$`';

const insideSingleQuotes: WordRule = (scan, i) => {
  if (scan.quote !== "'") return undefined;
  if (scan.text[i] === "'") scan.quote = null;
  else scan.current += scan.text[i];
  return i;
};

const insideDoubleQuotes: WordRule = (scan, i) => {
  if (scan.quote !== '"') return undefined;
  const char = scan.text[i];
  if (char === '"') scan.quote = null;
  else if (char === '\\' && i + 1 < scan.text.length && ESCAPABLE_IN_DOUBLE_QUOTES.includes(scan.text[i + 1])) {
    scan.current += scan.text[i + 1];
    return i + 1;
  } else scan.current += char;
  return i;
};

const openQuote: WordRule = (scan, i) => {
  const char = scan.text[i];
  if (char !== "'" && char !== '"') return undefined;
  scan.quote = char;
  scan.started = true;
  return i;
};

const escapedChar: WordRule = (scan, i) => {
  if (scan.text[i] !== '\\' || i + 1 >= scan.text.length) return undefined;
  scan.current += scan.text[i + 1];
  scan.started = true;
  return i + 1;
};

const backtickToggle: WordRule = (scan, i) => {
  if (scan.text[i] !== '`') return undefined;
  scan.backtick = !scan.backtick;
  scan.current += '`';
  scan.started = true;
  return i;
};

const substitutionOpen: WordRule = (scan, i) => {
  if (scan.text[i] !== '$' || scan.text[i + 1] !== '(') return undefined;
  scan.depth++;
  scan.current += '$(';
  scan.started = true;
  return i + 1;
};

const nestedParenOpen: WordRule = (scan, i) => {
  if (!scan.depth || scan.text[i] !== '(') return undefined;
  scan.depth++;
  scan.current += '(';
  return i;
};

const nestedParenClose: WordRule = (scan, i) => {
  if (!scan.depth || scan.text[i] !== ')') return undefined;
  scan.depth--;
  scan.current += ')';
  return i;
};

const wordBreak: WordRule = (scan, i) => {
  if (!/\s/.test(scan.text[i]) || scan.depth || scan.backtick) return undefined;
  if (scan.started) scan.words.push(scan.current);
  scan.current = '';
  scan.started = false;
  return i;
};

const plainChar: WordRule = (scan, i) => {
  scan.current += scan.text[i];
  scan.started = true;
  return i;
};

/** The rules in the order the shell reads a character: quotes first, then escapes, substitutions, breaks and plain text. */
const WORD_RULES: readonly WordRule[] = [
  insideSingleQuotes,
  insideDoubleQuotes,
  openQuote,
  escapedChar,
  backtickToggle,
  substitutionOpen,
  nestedParenOpen,
  nestedParenClose,
  wordBreak,
  plainChar,
];

/** Applies the first rule that fits the character at `i`; returns the index of the last consumed character. */
function scanOne(scan: WordScan, i: number): number {
  for (const rule of WORD_RULES) {
    const consumedUpTo = rule(scan, i);
    if (consumedUpTo !== undefined) return consumedUpTo;
  }
  return i;
}

/**
 * Splits into words like the shell (quotes and backslashes), without expanding anything. `$(...)` and `` `...` ``
 * substitutions stay whole inside the word (e.g. `NOW=$(date +%s)` is one word).
 */
export function shellWords(text: string): string[] {
  const scan: WordScan = { text, words: [], current: '', started: false, quote: null, depth: 0, backtick: false };
  for (let i = 0; i < text.length; i++) i = scanOne(scan, i);
  if (scan.started) scan.words.push(scan.current);
  return scan.words;
}

/** Where the segment splitter is: the open quote and the parenthesis depth. */
interface SplitScan {
  quote: string | null;
  depth: number;
}

const QUOTE_CHARS = new Set(["'", '"', '`']);

/** Index after consuming a character that is inside a quote, an escape or a subshell; undefined at the top level. */
function consumeStructure(line: string, i: number, scan: SplitScan): number | undefined {
  const char = line[i];
  if (scan.quote) {
    if (char === '\\' && scan.quote !== "'") return i + 1;
    if (char === scan.quote) scan.quote = null;
    return i;
  }
  if (char === '\\') return i + 1;
  if (QUOTE_CHARS.has(char)) {
    scan.quote = char;
    return i;
  }
  if (char === '(') scan.depth++;
  else if (char === ')') scan.depth = Math.max(0, scan.depth - 1);
  return scan.depth ? i : undefined;
}

/** A lone `&` that sends to the background (not part of `>&`, `<&` or `&>`). */
function isBackgroundAmpersand(line: string, i: number): boolean {
  return line[i] === '&' && line[i - 1] !== '>' && line[i - 1] !== '<' && line[i + 1] !== '>';
}

/** Length of the top-level operator (`|`, `||`, `&&`, `;`, `&`) that starts at `i`; 0 when there is none. */
function operatorLengthAt(line: string, i: number): number {
  const char = line[i];
  if (line[i + 1] === char && (char === '&' || char === '|')) return 2;
  if (char === '|' || char === ';') return 1;
  return isBackgroundAmpersand(line, i) ? 1 : 0;
}

/** Splits a line at the top-level operators (`|`, `||`, `&&`, `;`, `&`), outside quotes and subshells. */
export function splitShell(line: string): string[] {
  const segments: string[] = [];
  const scan: SplitScan = { quote: null, depth: 0 };
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const consumedUpTo = consumeStructure(line, i, scan);
    if (consumedUpTo !== undefined) {
      i = consumedUpTo;
      continue;
    }
    const length = operatorLengthAt(line, i);
    if (!length) continue;
    segments.push(line.slice(start, i));
    i += length - 1;
    start = i + 1;
  }
  segments.push(line.slice(start));
  return segments.map((segment) => segment.trim()).filter(Boolean);
}
