// Client entry point: first the dictionary of the active language (only it goes to the browser), then the app
// (client/src/app.component.ts), because several modules call tr() while loading. If the dictionary fails to load, the UI stays in Portuguese.
import { getLocale, registerDictionary, type Locale } from '../../shared/i18n.module';

const DICTIONARY_LOADERS: Partial<Record<Locale, () => Promise<Readonly<Record<string, string>>>>> = {
  en: () => import('../../shared/locales/en/en.data').then((module) => module.EN),
};

/** Keeps the CSS variable --kb equal to the height the on-screen keyboard covers at the bottom of the page. */
function trackVirtualKeyboard(viewport: VisualViewport): void {
  // On iOS (and Android without interactive-widget) the keyboard only shrinks visualViewport, and fixed panels with
  // inset 0 end up behind it. The full-screen terminal (styles.css) rises by this height.
  const syncKeyboardHeight = () => {
    const covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    document.documentElement.style.setProperty('--kb', `${covered}px`);
  };
  viewport.addEventListener('resize', syncKeyboardHeight);
  viewport.addEventListener('scroll', syncKeyboardHeight);
  syncKeyboardHeight();
}

if (window.visualViewport) trackVirtualKeyboard(window.visualViewport);

const locale = getLocale();
const loadDictionary = DICTIONARY_LOADERS[locale];
const dictionaryReady = loadDictionary
  ? loadDictionary()
      .then((dictionary) => registerDictionary(locale, dictionary))
      .catch(() => undefined)
  : Promise.resolve();
void dictionaryReady.then(() => import('./app.component')).then((app) => app.start());
