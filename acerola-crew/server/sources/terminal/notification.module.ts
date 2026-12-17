// Background task notifications (`<task-notification>`), shown as a 'system' entry.
import { tr } from '../../../shared/i18n.module';
import { parseTaskNotification } from '../transcript.util';
import type { EntrySink, Level, LineContext } from './sink.module';
import { inner, oneLine } from './text.util';

interface NotificationStyle {
  label: string;
  level: Level;
}

const failed = (): NotificationStyle => ({ label: tr('Tarefa em segundo plano falhou'), level: 'warn' });
const stopped = (): NotificationStyle => ({ label: tr('Tarefa em segundo plano interrompida'), level: 'warn' });

/** Label and level for each status of the notification. */
const STATUS_STYLES: Record<string, () => NotificationStyle> = {
  completed: () => ({ label: tr('Tarefa em segundo plano concluída'), level: 'info' }),
  failed,
  error: failed,
  killed: stopped,
  stopped,
  cancelled: stopped,
};

/** Label and level of a notification: by status; without a known status, an event or a generic notice. */
function notificationStyle(status: string | undefined, event: string | undefined): NotificationStyle {
  const byStatus = status && Object.hasOwn(STATUS_STYLES, status) ? STATUS_STYLES[status] : undefined;
  if (byStatus) return byStatus();
  const label = event ? tr('Evento de tarefa em segundo plano') : tr('Notificação de tarefa em segundo plano');
  return { label, level: 'info' };
}

/** Emits the 'system' entry of a task notification. */
export function emitNotification(sink: EntrySink, ctx: LineContext, text: string): void {
  const notice = parseTaskNotification(text);
  const result = inner(text, 'result')?.trim();
  const event = inner(text, 'event')?.trim();
  const { label, level } = notificationStyle(notice.status?.toLowerCase(), event);
  const summary = notice.summary ? oneLine(notice.summary, 160) : '';
  const detail = [summary.endsWith('…') ? notice.summary : undefined, event, result].filter(Boolean).join('\n\n');
  sink.sys(ctx, summary ? `${label}: ${summary}` : label, { level, detail });
}
