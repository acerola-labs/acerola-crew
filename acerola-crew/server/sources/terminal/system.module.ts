// 'system' lines of the transcript (compaction, API errors, local commands, turn duration...), one handler per subtype.
import { formatDuration } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { EntrySink, Level, LineContext } from './sink.module';
import { oneLine } from './text.util';
import { emitUserText } from './user.module';
import { pick, rec, str, type Rec } from './value.util';

/** A system line: its parsed JSON and the text of its `content`. */
interface SystemLine {
  sink: EntrySink;
  ctx: LineContext;
  j: Rec;
  content: string;
}

type SystemHandler = (line: SystemLine) => void;

/** Title of the compaction entry by what triggered it. */
const COMPACT_TITLES: Record<string, () => string> = {
  manual: () => tr('Conversa compactada (/compact)'),
  auto: () => tr('Conversa compactada automaticamente'),
};

/** The text after "Erro da API" that says the request is retried. */
function retryText(attempt: number | undefined, maxRetries: unknown): string {
  if (attempt === undefined) return '';
  const max = typeof maxRetries === 'number' ? maxRetries : undefined;
  return tr(' — tentando de novo{0}', [max ? tr(' (até {0} vezes)', [max]) : '']);
}

/** The reason of an API error line, when it carries one. */
function apiErrorReason(j: Rec): string | undefined {
  const err = rec(j.error);
  return str(err?.formatted) ?? str(err?.message) ?? str(j.error);
}

/** Level of an 'informational' line. */
const INFORMATIONAL_LEVELS: Record<string, Level> = { warning: 'warn', error: 'error' };

const compactBoundary: SystemHandler = ({ sink, ctx, j }) => {
  const trigger = rec(j.compactMetadata)?.trigger;
  const title = pick(COMPACT_TITLES, trigger) ?? (() => tr('Conversa compactada'));
  sink.sys(ctx, title());
};

const apiError: SystemHandler = ({ sink, ctx, j }) => {
  // One line per attempt: only the first of each sequence becomes an entry.
  const attempt = typeof j.retryAttempt === 'number' ? j.retryAttempt : undefined;
  if (attempt !== undefined && attempt > 1) return;
  const why = apiErrorReason(j);
  sink.sys(ctx, tr('Erro da API{0}{1}', [why ? `: ${oneLine(why, 140)}` : '', retryText(attempt, j.maxRetries)]), { level: 'error' });
};

const localCommand: SystemHandler = ({ sink, ctx, content }) => emitUserText(sink, ctx, content);

const turnDuration: SystemHandler = ({ sink, ctx, j }) => {
  if (typeof j.durationMs === 'number' && j.durationMs >= 0) sink.sys(ctx, tr('Turno concluído em {0}', [formatDuration(j.durationMs)]));
};

const informational: SystemHandler = ({ sink, ctx, j, content }) => {
  const level = pick(INFORMATIONAL_LEVELS, j.level) ?? 'info';
  sink.sysContent({ ctx, content, level });
};

const modelRefusalFallback: SystemHandler = ({ sink, ctx, content }) => sink.sysContent({ ctx, content, level: 'warn' });

const awaySummary: SystemHandler = ({ sink, ctx, content }) => sink.sysContent({ ctx, content, level: 'info', label: tr('Recapitulação') });

/** stop_hook_summary, bridge_status (carries the link to the remote session)... only errors pass. */
const otherSubtype: SystemHandler = ({ sink, ctx, j, content }) => {
  if (j.level === 'error') sink.sysContent({ ctx, content, level: 'error' });
};

const HANDLERS: Record<string, SystemHandler> = {
  compact_boundary: compactBoundary,
  api_error: apiError,
  local_command: localCommand,
  turn_duration: turnDuration,
  informational,
  model_refusal_fallback: modelRefusalFallback,
  away_summary: awaySummary,
};

/** Interprets a 'system' line. */
export function readSystemLine(sink: EntrySink, ctx: LineContext): void {
  const j = ctx.j;
  const content = typeof j.content === 'string' ? j.content : '';
  (pick(HANDLERS, j.subtype) ?? otherSubtype)({ sink, ctx, j, content });
}
