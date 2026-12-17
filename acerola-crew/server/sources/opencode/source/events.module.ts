// What each event of the server's stream changes in a session: running flag, title, model, tokens and activities.
import { SPECIAL } from '../../../../shared/activity/activity.module';
import type { Office } from '../../../model/office.module';
import { describeOpenCodeTool } from '../activity.util';
import type { Envelope, Track } from './track.type';
import { num, rec, str } from './values.util';

/** Everything an event handler needs: the session, the event and the office. */
export interface EventContext {
  track: Track;
  envelope: Envelope;
  /** Epoch ms of the event (its `created`, or now). */
  timestamp: number;
  office: Office;
  /** Sends title, model and numbers of the session to the office. */
  push: (track: Track) => void;
}

/** Name of a tool call: the one announced when its input started, the event's own, or "tool". */
function toolNameOf(track: Track, data: Record<string, unknown>): string {
  const callId = str(data.id);
  return (callId && track.calls.get(callId)) || str(data.name) || 'tool';
}

function inputStarted({ track, envelope }: EventContext): void {
  const callId = str(envelope.data.id);
  const name = str(envelope.data.name);
  if (callId && name) track.calls.set(callId, name);
}

function stepEnded({ track, envelope }: EventContext): void {
  const tokens = rec(envelope.data.tokens);
  track.stats.tokensIn += num(tokens?.input);
  track.stats.tokensOut += num(tokens?.output);
}

function toolCalled({ track, envelope, timestamp, office, push }: EventContext): void {
  const data = envelope.data;
  const callId = str(data.id);
  const name = toolNameOf(track, data);
  track.stats.toolCalls += 1;
  if (!office.has(track.key)) return;
  const { desc, tool } = describeOpenCodeTool(name, rec(data.input) ?? {});
  office.addActivity(track.key, { id: `${track.key}#${callId ?? timestamp}`, at: timestamp, ...desc, tool }, true);
  push(track);
}

function toolSucceeded({ track, envelope }: EventContext): void {
  const callId = str(envelope.data.id);
  if (callId) track.calls.delete(callId);
}

function toolFailed({ track, envelope, timestamp, office }: EventContext): void {
  const data = envelope.data;
  const callId = str(data.id);
  const name = toolNameOf(track, data);
  if (callId) track.calls.delete(callId);
  const error = rec(data.error);
  // A user interruption is not a tool error (the execution event already shows that it stopped).
  if (error?.type === 'aborted' || !office.has(track.key)) return;
  const msg = str(error?.message);
  office.addActivity(
    track.key,
    { id: `${track.key}#${callId ?? timestamp}:err`, at: timestamp, ...SPECIAL.error(name, msg), tool: name, error: true },
    true,
  );
}

function textEnded({ track, envelope, timestamp, office }: EventContext): void {
  const text = str(envelope.data.text);
  if (!text || !office.has(track.key)) return;
  office.addActivity(track.key, { id: `${track.key}#text:${envelope.id ?? timestamp}`, at: timestamp, ...SPECIAL.respond(text) }, true);
}

const EVENT_HANDLERS = new Map<string, (context: EventContext) => void>([
  ['session.renamed', ({ track, envelope }) => void (track.title = str(envelope.data.title) ?? track.title)],
  ['session.execution.started', ({ track }) => void (track.running = true)],
  ['session.step.started', ({ track, envelope }) => void (track.model = str(rec(envelope.data.model)?.id) ?? track.model)],
  ['session.step.ended', stepEnded],
  ['session.tool.input.started', inputStarted],
  ['session.tool.called', toolCalled],
  ['session.tool.success', toolSucceeded],
  ['session.tool.failed', toolFailed],
  ['session.text.ended', textEnded],
]);

/** Applies one event of a known session to it (and to the office). Other `session.execution.*` events mean it stopped. */
export function applyTrackEvent(context: EventContext): void {
  const type = context.envelope.type;
  const handler = EVENT_HANDLERS.get(type);
  if (handler) handler(context);
  else if (type.startsWith('session.execution.')) context.track.running = false;
}
