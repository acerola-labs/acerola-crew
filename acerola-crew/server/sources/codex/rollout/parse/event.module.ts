// `event_msg` lines: turn lifecycle, token counts, model settings, the completed items of the paginated format and the
// legacy events.
import { rec, type Rec } from '../util.util';
import { handlerOf, type PayloadHandler } from './dispatch.util';
import type { LineEmitter } from './emitter.module';
import { parseItem } from './item.module';
import { LEGACY_EVENTS } from './legacy.module';
import { tokens } from './tokens.module';
import { turnAborted, turnComplete, turnStart } from './turn.module';

/** The handler of each event type; a type outside the table generates nothing. */
const EVENTS: Record<string, PayloadHandler> = {
  item_completed: (emitter, payload) => parseItem(emitter, rec(payload.item)),
  task_started: turnStart,
  turn_started: turnStart,
  task_complete: turnComplete,
  turn_complete: turnComplete,
  turn_aborted: turnAborted,
  token_count: tokens,
  thread_settings_applied: (emitter, payload) => emitter.model(rec(payload.thread_settings)?.model),
  ...LEGACY_EVENTS,
};

/** Handles the payload of an `event_msg` line. */
export function parseEvent(emitter: LineEmitter, payload: Rec): void {
  handlerOf(EVENTS, payload.type)?.(emitter, payload);
}
