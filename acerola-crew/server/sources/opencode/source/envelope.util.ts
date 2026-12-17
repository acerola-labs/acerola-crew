// Reading of the events of the OpenCode server's stream.
import type { Envelope } from './track.type';
import { rec, str } from './values.util';

/** The event as an envelope, or undefined when it is not one (no `type`). */
export function asEnvelope(raw: unknown): Envelope | undefined {
  const record = rec(raw);
  if (!record || typeof record.type !== 'string') return undefined;
  return {
    id: str(record.id),
    type: record.type,
    created: typeof record.created === 'number' ? record.created : undefined,
    location: rec(record.location) as Envelope['location'],
    data: rec(record.data) ?? {},
  };
}
