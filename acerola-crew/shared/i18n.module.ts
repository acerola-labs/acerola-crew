// UI languages. Portuguese (pt-BR) remains the source language: every text is written in PT and goes through tr(),
// which returns the translation for the active language or, when there is none, the PT text itself.
// So nothing changes for those who use it in Portuguese, and an incomplete translation never breaks the interface.
//
// Language choice (once, when this module loads):
// - browser: the saved preference (Settings > Language), else the browser languages;
// - server: CREW_LANG, else the system language (LC_ALL / LC_MESSAGES / LANG / Intl), except English (see serverLocale).
// Activity texts are built by the server, so they follow the server language.
import { DICTIONARIES } from './locales/all.data';

/** A supported UI language. */
export type Locale = 'pt-BR' | 'en';

/** In selector order; each language name is written in its own language, for those who do not understand the current one. */
export const LOCALES: { id: Locale; name: string }[] = [
  { id: 'pt-BR', name: 'Português' },
  { id: 'en', name: 'English' },
];

/** Key of the preference saved in the browser. */
export const LOCALE_STORAGE_KEY = 'crew:locale';

/** Available dictionaries (PT has none: it is the source language). In the browser it starts empty: see registerDictionary. */
const DICTS: Partial<Record<Locale, Readonly<Record<string, string>>>> = { ...DICTIONARIES };

/** The browser loads only the dictionary of the active language and registers it here before mounting the interface. */
export function registerDictionary(locale: Locale, dictionary: Readonly<Record<string, string>>): void {
  DICTS[locale] = dictionary;
}

/** "en-US", "en_GB.UTF-8", "pt", "pt_BR"... -> supported language; undefined if it is none of them. */
export function normalizeLocale(value: string | null | undefined): Locale | undefined {
  const text = (value ?? '').trim().toLowerCase().replace('_', '-');
  if (!text) return undefined;
  if (text === 'pt' || text.startsWith('pt-')) return 'pt-BR';
  if (text === 'en' || text.startsWith('en-')) return 'en';
  return undefined;
}

/**
 * Server language (activities, notices, logs). CREW_LANG works for any language. From the system (LC_ALL,
 * LC_MESSAGES, LANG and, last, Intl) only Portuguese counts, not English: many machines and containers come in
 * English by default (en_US, or Node's en-US without LANG), even for those who use another language, and the office
 * would change language by itself. For the server in English: CREW_LANG=en.
 */
export function serverLocale(env: Record<string, string | undefined>, intl?: string): Locale {
  const own = normalizeLocale(env.CREW_LANG);
  if (own) return own;
  for (const candidate of [env.LC_ALL, env.LC_MESSAGES, env.LANG, intl]) {
    const locale = normalizeLocale(candidate);
    if (locale && locale !== 'en') return locale;
  }
  return 'pt-BR';
}

/** The slice of the global scope that language detection reads (browser or Node). */
interface DetectionGlobals {
  window?: unknown;
  localStorage?: { getItem(key: string): string | null };
  navigator?: { languages?: readonly string[]; language?: string };
  process?: { env?: Record<string, string | undefined> };
}

/** The language saved in the browser, if any (undefined when storage is blocked: private mode, iframe). */
function savedLocale(scope: DetectionGlobals): Locale | undefined {
  try {
    return normalizeLocale(scope.localStorage?.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return undefined;
  }
}

/** The browser language: the saved preference, else the first supported browser language, else PT. */
function browserLocale(scope: DetectionGlobals): Locale {
  const saved = savedLocale(scope);
  if (saved) return saved;
  for (const language of scope.navigator?.languages ?? [scope.navigator?.language ?? '']) {
    const locale = normalizeLocale(language);
    if (locale) return locale;
  }
  return 'pt-BR';
}

/** The system language from Intl, or undefined when Intl cannot tell. */
function intlLanguage(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** The language of the server (or of the tests, which stay in PT whatever the machine language is). */
function nodeLocale(scope: DetectionGlobals): Locale {
  const env = scope.process?.env ?? {};
  if (env.VITEST) return normalizeLocale(env.CREW_LANG_TEST) ?? 'pt-BR';
  return serverLocale(env, intlLanguage());
}

function detect(): Locale {
  const scope = globalThis as DetectionGlobals;
  return scope.window !== undefined ? browserLocale(scope) : nodeLocale(scope);
}

let current: Locale = detect();

/** The active language. */
export function getLocale(): Locale {
  return current;
}

/** Changes the active language (tests; in the browser, switching through the interface reloads the page). */
export function setLocale(locale: Locale): void {
  current = locale;
}

/**
 * Translates a text written in PT. Numbered gaps ({0}, {1}...) receive `args` in order; the translation may reorder
 * them. With no translation for the active language, returns the original text.
 */
// quality-allow: tr is the name of the translation function used by every module in the app
export function tr(src: string, args?: readonly unknown[]): string {
  const dictionary = DICTS[current];
  const text = (dictionary && dictionary[src]) || src;
  if (!args || args.length === 0) return text;
  return text.replace(/\{(\d+)\}/g, (gap, index: string) => (Number(index) < args.length ? String(args[Number(index)]) : gap));
}

/** The active language in Intl format (dates, numbers). */
export function intlLocale(): string {
  return current === 'en' ? 'en-US' : 'pt-BR';
}
