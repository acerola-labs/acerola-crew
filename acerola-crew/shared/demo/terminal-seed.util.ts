// Small pure helpers of the demo terminal: choices driven by a seed, path and text handling.
import { tr } from '../i18n.module';
import type { TerminalContext } from './terminal-context.type';
import { SAMPLE_FILES } from './terminal-content.data';

/**
 * The activity text comes from describeTool, in the active language: compares by the start of the text in PT or of the
 * translation (what comes before the first gap), so the demo works in any language.
 */
export function startsWithText(text: string, key: string): boolean {
  return text.startsWith(key.split('{0}')[0]) || text.startsWith(tr(key, ['\u0000']).split('\u0000')[0]);
}

/** The generic files of a project, in the language its name suggests. */
export function poolFor(project: string): readonly string[] {
  if (/pipeline|data|etl|python/i.test(project)) return SAMPLE_FILES.py;
  if (/site|blog|institucional|landing/i.test(project)) return SAMPLE_FILES.astro;
  return SAMPLE_FILES.ts;
}

/** `count` distinct files of the set, chosen by the hash. */
export function pickFiles(pool: readonly string[], seed: number, count: number): string[] {
  return Array.from({ length: Math.min(count, pool.length) }, (_, offset) => pool[(seed + offset) % pool.length]);
}

/** One item of the list, chosen by the seed. */
export function pickBySeed<T>(items: readonly T[], seed: number): T {
  return items[seed % items.length];
}

/** A number between `min` and `max` (inclusive), chosen by the seed. */
export function numberBetween(seed: number, min: number, max: number): number {
  return min + (seed % (max - min + 1));
}

/** A short git-like hex hash of the seed. */
export function shortHash(seed: number): string {
  return seed.toString(16).padStart(8, '0').slice(0, 7);
}

/** The path relative to the project root, when it is inside it. */
export function relativeTo(path: string, ctx: TerminalContext): string {
  return ctx.root && path.startsWith(`${ctx.root}/`) ? path.slice(ctx.root.length + 1) : path;
}

/** The lowercase extension of a file, "txt" when it has none. */
export function extensionOf(file: string): string {
  return /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase() ?? 'txt';
}

/** The file name without folders and extension. */
export function baseNameOf(file: string): string {
  return file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
}

/** "my-file_name" -> "MyFileName". */
export function pascalCase(text: string): string {
  return text.replace(/(^|[-_.\s])(\w)/g, (_match, _separator, letter: string) => letter.toUpperCase());
}

/** The activity text after its prefix ("Shell terminou: x" -> "x"). */
export function afterColon(text: string): string {
  return text.replace(/^[^:]*:\s*/, '');
}

/** The text between the curly quotes, if any. */
export function quoted(text: string): string | undefined {
  return /“(.+)”/.exec(text)?.[1];
}
