// The plan of the Codex code mode: the literal passed to `tools.update_plan(...)` in the JavaScript of `exec`, read WITHOUT executing it.
import { rec, type Rec } from '../util.util';

const PLAN_CALL = 'tools.update_plan(';
/** Largest literal read in the argument of tools.update_plan (the rest of the script does not matter). */
const PLAN_LITERAL_MAX = 20_000;
const JS_WORD = /[A-Za-z_$][\w$]*/y;
const JS_COLON = /\s*:/y;
const QUOTES = new Set(['"', "'", '`']);
/** How a bracket changes the depth of the literal. */
const BRACKET_DEPTH: Record<string, number> = { '{': 1, '[': 1, '}': -1, ']': -1 };
/** Characters of a string literal that JSON writes differently (the others are kept). */
const JSON_ESCAPES: Record<string, string> = { '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/**
 * Argument of the last `tools.update_plan({...})` in the code mode JavaScript (`exec`): tolerant parse of the literal
 * (single quotes, backticks, unquoted keys, trailing comma), WITHOUT executing anything. undefined = no call, an
 * argument that is not a literal (variable, function) or an unreadable literal.
 */
export function planFromScript(script: string): Rec | undefined {
  const callAt = script.lastIndexOf(PLAN_CALL);
  if (callAt < 0) return undefined;
  const from = callAt + PLAN_CALL.length;
  const open = script.indexOf('{', from);
  if (open < 0 || script.slice(from, open).trim()) return undefined;
  const literal = balancedLiteral(script, open);
  if (!literal) return undefined;
  try {
    return rec(JSON.parse(looseJson(literal)));
  } catch {
    return undefined;
  }
}

/** Index of the quote that closes the string opened at `open` (backslash skips a character); `limit` when it does not close. */
function endOfString(text: string, open: number, limit: number): number {
  const quote = text[open];
  for (let i = open + 1; i < limit; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return i;
  }
  return limit;
}

/** `{…}` snippet starting at `start`, respecting strings ('…', "…", `…`); undefined if it does not close within the limit. */
function balancedLiteral(text: string, start: number): string | undefined {
  let depth = 0;
  const end = Math.min(text.length, start + PLAN_LITERAL_MAX);
  for (let i = start; i < end; i++) {
    const character = text[i];
    if (QUOTES.has(character)) {
      i = endOfString(text, i, end);
      continue;
    }
    const delta = BRACKET_DEPTH[character] ?? 0;
    depth += delta;
    if (delta < 0 && depth === 0) return text.slice(start, i + 1);
  }
  return undefined;
}

/** A string literal starting at `start` as a JSON string, and the index of its closing quote. */
function quotedString(literal: string, start: number): { json: string; end: number } {
  const quote = literal[start];
  let content = '';
  let i = start + 1;
  for (; i < literal.length && literal[i] !== quote; i++) {
    const current = literal[i];
    if (current === '\\' && i + 1 < literal.length) {
      const next = literal[++i];
      content += next === "'" || next === '`' ? next : `\\${next}`;
    } else content += JSON_ESCAPES[current] ?? current;
  }
  return { json: `"${content}"`, end: i };
}

/** A word at `index` (a key gets quotes when a colon follows it; `true`/`null`... stay as they are); undefined when there is none. */
function wordAt(literal: string, index: number): { json: string; length: number } | undefined {
  JS_WORD.lastIndex = index;
  const word = JS_WORD.exec(literal)?.[0];
  if (!word) return undefined;
  JS_COLON.lastIndex = index + word.length;
  return { json: JS_COLON.test(literal) ? `"${word}"` : word, length: word.length };
}

/** JS object literal → JSON: single quotes and backticks become double, unquoted keys get quotes, trailing comma removed. */
function looseJson(literal: string): string {
  let out = '';
  for (let i = 0; i < literal.length; i++) {
    const character = literal[i];
    if (QUOTES.has(character)) {
      const quoted = quotedString(literal, i);
      out += quoted.json;
      i = quoted.end;
      continue;
    }
    const word = wordAt(literal, i);
    if (word) {
      out += word.json;
      i += word.length - 1;
      continue;
    }
    out += character;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
