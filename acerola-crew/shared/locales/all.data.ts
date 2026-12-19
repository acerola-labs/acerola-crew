// All the dictionaries at once: the server, the scripts and the tests use this module. In the browser, vite.config.ts
// swaps it for locales/none.ts, and the client loads only the dictionary of the active language (client/src/main.ts).
import type { Locale } from '../i18n.module';
import { EN } from './en/en.data';

/** Every bundled dictionary by locale (PT is the source language, so it has none). */
export const DICTIONARIES: Partial<Record<Locale, Readonly<Record<string, string>>>> = { en: EN };
