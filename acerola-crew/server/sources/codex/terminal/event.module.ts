// event_msg lines: the turn lifecycle (started, finished, interrupted) and the legacy format's conversation.
import { formatDuration } from '../../../../shared/activity/activity.module';
import { tr } from '../../../../shared/i18n.module';
import { oneLine } from '../../terminal.module';
import { recordCommand } from './changes.module';
import { recordItem } from './item.module';
import type { Handler, LineInfo, ParserState } from './state.type';
import { lookup, num, rec, str } from './values.util';

/** The legacy handlers do nothing once the thread is known to be paginated (its conversation comes from item_completed). */
const legacyOnly =
  (handler: Handler): Handler =>
  (state, line) => {
    if (state.mode !== 'paginated') handler(state, line);
  };

const openTurn: Handler = (state) => {
  state.turnOpen = true;
};

/** task_complete / turn_complete: closes the turn, reporting its error and how long it took. */
const completeTurn: Handler = (state, { payload, at: timestamp, key }) => {
  state.turnOpen = false;
  const turn = str(payload.turn_id) ?? key;
  const err = rec(payload.error);
  if (err) {
    const message = tr('Erro: {0}', [oneLine(str(err.message) ?? tr('desconhecido'), 160)]);
    state.writer.sys(`${turn}:err`, timestamp, message, { level: 'error' });
  }
  const millis = num(payload.duration_ms);
  if (millis !== undefined && millis >= 0)
    state.writer.sys(`${turn}:done`, timestamp, tr('Turno concluído em {0}', [formatDuration(millis)]));
};

/** turn_aborted: closes the turn; an interruption by the user (or without a reason) is shown. */
const abortTurn: Handler = (state, { payload, at: timestamp, key }) => {
  state.turnOpen = false;
  if (payload.reason !== 'interrupted' && payload.reason !== undefined) return;
  state.writer.sys(`${str(payload.turn_id) ?? key}:int`, timestamp, tr('Interrompido pelo usuário'), { level: 'warn' });
};

/** How each kind of event_msg changes the state or becomes entries. */
const EVENT_HANDLERS: Record<string, Handler> = {
  item_completed: recordItem,
  task_started: openTurn,
  turn_started: openTurn,
  task_complete: completeTurn,
  turn_complete: completeTurn,
  turn_aborted: abortTurn,
  // ---- legacy
  user_message: legacyOnly((state, { payload, at: timestamp, key }) => {
    state.mode ??= 'legacy';
    state.writer.user(key, timestamp, str(payload.message) ?? '', Array.isArray(payload.images) ? payload.images.length : 0);
  }),
  agent_message: legacyOnly((state, { payload, at: timestamp, key }) => {
    state.mode ??= 'legacy';
    state.writer.assistant(key, timestamp, str(payload.message) ?? '');
  }),
  agent_reasoning: legacyOnly((state, { payload, at: timestamp, key }) => state.writer.thinking(key, timestamp, str(payload.text) ?? '')),
  exec_command_end: legacyOnly((state, { payload, at: timestamp, key }) =>
    recordCommand(
      state,
      { id: str(payload.call_id) ?? key, at: timestamp },
      {
        cmd: payload.command,
        output: str(payload.aggregated_output) ?? str(payload.formatted_output) ?? str(payload.stdout) ?? '',
        exitCode: num(payload.exit_code),
        status: str(payload.status),
      },
    ),
  ),
  context_compacted: legacyOnly((state, { at: timestamp, key }) => state.writer.sys(key, timestamp, tr('Conversa compactada'))),
};

/** Handles an event_msg line. */
export function recordEvent(state: ParserState, line: LineInfo): void {
  lookup(EVENT_HANDLERS, line.payload.type)?.(state, line);
}
