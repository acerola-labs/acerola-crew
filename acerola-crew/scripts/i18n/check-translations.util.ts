// Checks the translations: lists the texts passed to tr() that have no translation and the translations left over
// (the PT text changed or left the code). Usage: npm run i18n:check [-- en]
// It does not fail the build: a text without a translation simply shows up in PT.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { EN } from '../../shared/locales/en/en.data';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = ['client/src', 'shared', 'server', 'scripts', '../.claude/plugins'];
const DICTS: Record<string, Readonly<Record<string, string>>> = { en: EN };
/** Folders that are never searched for tr() calls. */
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'locales']);
/** This script's own file: it mentions tr() without calling it. */
const THIS_FILE = 'check-translations.util.ts';
/** The first literal argument of a tr('...') call: the quote, then the text up to the matching quote. */
const TR_CALL = /\btr\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
/** Escapes that stand for another character. */
const SIMPLE_ESCAPES: Record<string, string> = { n: '\n', t: '\t' };

/** Decodes the text after a backslash in a JS string literal (`n`, `u00e9`, `u{1f600}`, `x41`...). */
function decodeEscape(escape: string): string {
  if (Object.hasOwn(SIMPLE_ESCAPES, escape)) return SIMPLE_ESCAPES[escape];
  if (escape.startsWith('u{')) return String.fromCodePoint(parseInt(escape.slice(2, -1), 16));
  if (escape[0] === 'u' && escape.length === 5) return String.fromCharCode(parseInt(escape.slice(1), 16));
  if (escape[0] === 'x' && escape.length === 3) return String.fromCharCode(parseInt(escape.slice(1), 16));
  return escape;
}

/** The text of a JS string literal with its escapes decoded. */
function unescapeJs(text: string): string {
  return text.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_, escape: string) => decodeEscape(escape));
}

/** Whether the file name is a TypeScript source that may call tr() (tests and this script are left out). */
function isSourceFile(name: string): boolean {
  return name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== THIS_FILE;
}

/** The TypeScript source files under a folder, skipping dependencies, builds and dictionaries. */
function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) {
      if (isSourceFile(name)) files.push(path);
    } else if (!SKIPPED_DIRS.has(name)) files.push(...sourceFiles(path));
  }
  return files;
}

/** First literal argument of each tr('...') in the code (without the tests), with where each one is used. */
export function collectKeys(root = ROOT): Map<string, string[]> {
  const keys = new Map<string, string[]>();
  for (const dir of DIRS) {
    for (const path of sourceFiles(join(root, dir))) {
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(TR_CALL)) {
        const key = unescapeJs(match[2]);
        const line = source.slice(0, match.index).split('\n').length;
        keys.set(key, [...(keys.get(key) ?? []), `${relative(root, path)}:${line}`]);
      }
    }
  }
  return keys;
}

/** Prints, for each dictionary (or only `onlyLang`), the missing and the leftover translations. */
function printReport(keys: Map<string, string[]>, onlyLang: string | undefined): void {
  for (const [lang, dict] of Object.entries(DICTS)) {
    if (onlyLang && onlyLang !== lang) continue;
    const missing = [...keys.keys()].filter((key) => !(key in dict));
    const stale = Object.keys(dict).filter((key) => !keys.has(key));
    console.log(`${lang}: ${keys.size - missing.length}/${keys.size} textos traduzidos`);
    for (const key of missing) console.log(`  sem tradução: ${JSON.stringify(key)}  (${keys.get(key)![0]})`);
    for (const key of stale) console.log(`  sobrando:     ${JSON.stringify(key)}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith(THIS_FILE)) {
  printReport(collectKeys(), process.argv[2]);
}
