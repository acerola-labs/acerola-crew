// Interface language chosen in the settings: stored in localStorage, applied by reloading the page.
import { LOCALE_STORAGE_KEY, normalizeLocale, type Locale } from '../../../../shared/i18n.module';

/** The language choice: "auto" follows the browser, otherwise a locale. */
export type LanguageChoice = 'auto' | Locale;

/** Language chosen in the settings ("auto" = the browser's). */
export function savedLanguage(): LanguageChoice {
  try {
    return normalizeLocale(localStorage.getItem(LOCALE_STORAGE_KEY)) ?? 'auto';
  } catch {
    return 'auto';
  }
}

/** Saves the choice and reloads: the texts are built once, when the page loads. */
export function pickLanguage(choice: LanguageChoice): void {
  if (choice === savedLanguage()) return;
  try {
    if (choice === 'auto') localStorage.removeItem(LOCALE_STORAGE_KEY);
    else localStorage.setItem(LOCALE_STORAGE_KEY, choice);
  } catch {
    return;
  }
  location.reload();
}
