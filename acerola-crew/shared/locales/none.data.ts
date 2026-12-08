// In the browser, in place of locales/all.ts (see vite.config.ts): the dictionary of the active language arrives by
// dynamic import in client/src/main.ts, so the three are not sent to everyone.
import type { Locale } from '../i18n.module';

/** No bundled dictionary: the browser registers the active one at runtime (registerDictionary). */
export const DICTIONARIES: Partial<Record<Locale, Readonly<Record<string, string>>>> = {};
