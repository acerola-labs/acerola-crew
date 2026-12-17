// Pure helpers of the dictation button (ui/dictation.component.ts): the "done" notice per language, how the dictated
// text joins what is already in the field, and which recording format the browser supports.
import { tr } from '../../../../shared/i18n.module';

/** Recording formats in order of preference: iPhone Safari records mp4 (AAC); Chrome and Firefox, webm/ogg (Opus). */
const MIME_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

/** One whole sentence per language, so each can be translated. */
const DONE_BY_LANGUAGE: ReadonlyMap<string, () => string> = new Map([
  ['pt', () => tr('Ditado em português: confira o texto.')],
  ['en', () => tr('Ditado em inglês: confira o texto.')],
  ['es', () => tr('Ditado em espanhol: confira o texto.')],
]);

/** Notice that the dictation is ready, with the recognized language. */
export function dictationDone(lang: string | undefined): string {
  const notice = lang === undefined ? undefined : DONE_BY_LANGUAGE.get(lang);
  return notice ? notice() : tr('Ditado pronto: confira o texto.');
}

/** Joins the dictated text to what is already in the field, at the caret, with the right space/line. */
export function insertDictation(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const dictated = text.trim();
  if (!dictated) return { value, caret: end };
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  const next = `${before}${lead}${dictated}${trail}${after}`;
  return { value: next, caret: before.length + lead.length + dictated.length };
}

/** The first preferred recording format the browser says it supports (a throwing check counts as unsupported). */
export function pickMimeType(isSupported: (type: string) => boolean): string | undefined {
  return MIME_TYPES.find((type) => {
    try {
      return isSupported(type);
    } catch {
      return false;
    }
  });
}
