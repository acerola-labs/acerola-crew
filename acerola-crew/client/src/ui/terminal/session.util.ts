// Helpers for sessions of the history shown in the terminal window.
import type { RecentSession } from '../../../../shared/types.type';
import { calendarDayDiff, formatClock } from '../format.module';
import { intlLocale, tr } from '../../../../shared/i18n.module';

const dayFormat = new Intl.DateTimeFormat(intlLocale(), { day: '2-digit', month: 'short' });

/** Key of a history session open in the panel (it never matches the id of an agent). */
export function sessionKey(account: string, sessionId: string): string {
  return `session:${account}:${sessionId}`;
}

/** Short name of the project of a session: the last folder of the cwd (or the encoded folder name in projects/). */
export function sessionProjectName(session: Pick<RecentSession, 'project' | 'projectDir'>): string {
  const path = session.project?.replace(/[\\/]+$/, '');
  if (path) return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1) || path;
  return session.projectDir;
}

/** Footer of an ended session: "ended at 14:30" (today), "ended yesterday at 14:30" or "ended on 06 Oct at 14:30" (in Portuguese). */
export function sessionEndedText(timestamp: number, now: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return tr('Sessão encerrada');
  const clock = formatClock(timestamp, false);
  const diff = calendarDayDiff(timestamp, now);
  if (diff === 0) return tr('Sessão encerrada às {0}', [clock]);
  if (diff === -1) return tr('Sessão encerrada ontem às {0}', [clock]);
  return tr('Sessão encerrada em {0} às {1}', [dayFormat.format(timestamp), clock]);
}
