// The pure rules of the session history: search, grouping by day and the labels the list shows.
import type { RecentSession } from '../../../../shared/types.type';
import { calendarDayDiff, normalizeSearch, plural } from '../format.module';
import { isCodex } from '../provider.module';
import { engineName } from '../../../../shared/engines.module';
import { intlLocale, tr } from '../../../../shared/i18n.module';

const weekdayDateFmt = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: '2-digit', month: 'short' });
const BYTES_PER_KB = 1024;

/**
 * Searches the history: title, project (name or path), account name/letter and the tool ("codex"), regardless of case and
 * accents.
 */
export function filterSessions(
  list: readonly RecentSession[],
  query: string,
  accountLabel: (id: string) => string = (id) => id,
): RecentSession[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return list.slice();
  return list.filter((session) => {
    const haystack = normalizeSearch(
      [
        session.title ?? '',
        session.project ?? '',
        session.projectDir,
        accountLabel(session.account),
        isCodex(session) ? `Codex ${engineName('codex')}` : '',
      ].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
}

/** Label of the day: "Hoje", "Ontem" or "seg., 05 de out.". */
export function dayLabel(timestamp: number, now: number): string {
  const diff = calendarDayDiff(timestamp, now);
  if (diff === 0) return tr('Hoje');
  if (diff === -1) return tr('Ontem');
  const label = weekdayDateFmt.format(timestamp);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** The sessions of one calendar day, with the label shown above them. */
export interface SessionDay {
  /** Start of the day (local time), stable for the list. */
  key: number;
  label: string;
  sessions: RecentSession[];
}

/** Groups by day of the last activity (local time), from the most recent day to the oldest. */
export function groupSessionsByDay(list: readonly RecentSession[], now: number): SessionDay[] {
  const days = new Map<number, SessionDay>();
  for (const session of [...list].sort((left, right) => right.lastAt - left.lastAt)) {
    const date = new Date(session.lastAt);
    date.setHours(0, 0, 0, 0);
    const key = date.getTime();
    let day = days.get(key);
    if (!day) {
      day = { key, label: dayLabel(session.lastAt, now), sessions: [] };
      days.set(key, day);
    }
    day.sessions.push(session);
  }
  return [...days.values()].sort((left, right) => right.key - left.key);
}

/** Size of the transcript for the tip: "820 KB", "3,4 MB". */
export function formatSize(bytes: number): string {
  if (bytes < BYTES_PER_KB * BYTES_PER_KB) return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
  return `${(bytes / (BYTES_PER_KB * BYTES_PER_KB)).toFixed(1).replace('.', ',')} MB`;
}

/** Where the loading of the list is. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/** What the history shows above the list: the error, "loading", "nothing in 7 days" or "nothing found"; empty when there is a list. */
export function historyStateText(input: { state: LoadState; error: string; total: number; shownCount: number; query: string }): string {
  const { state, error, total, shownCount, query } = input;
  if (state === 'error') return error || tr('Não foi possível carregar o histórico.');
  if (state === 'loading' || state === 'idle') return tr('Carregando as sessões…');
  if (!total) return tr('Nenhuma sessão nos últimos 7 dias.');
  if (!shownCount) return tr('Nenhuma sessão encontrada para “{0}”.', [query]);
  return '';
}

/** The count under the list: "12 sessions", or "3 of 12 sessions" while searching; empty when there are none. */
export function historyFootText(input: { total: number; shownCount: number; query: string }): string {
  const { total, shownCount, query } = input;
  if (!total) return '';
  const all = plural(total, tr('sessão'), tr('sessões'));
  return query ? tr('{0} de {1}', [shownCount, all]) : all;
}

/** The keys that move the focus between the session buttons of the list. */
export const LIST_NAVIGATION_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End'];

/** Index the list key moves the focus to, from the current index. */
export function nextItemIndex(key: string, current: number, count: number): number {
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return Math.max(0, Math.min(count - 1, current + (key === 'ArrowDown' ? 1 : -1)));
}
