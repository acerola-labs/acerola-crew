// Loose-JSON readers and the error text of the OpenCode source.
import { tr } from '../../../../shared/i18n.module';
import { errMsg } from '../../../log.module';
import { OpenCodeHttpError, OpenCodeStallError } from '../client.module';

/** The value as a plain object, or undefined. */
export function rec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** The trimmed string when it is a non-blank string; otherwise undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The number when it is finite; otherwise 0. */
export function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** metadata.ocgo.thread (id of a Claude Code session), if any. */
export function threadOf(metadata: Record<string, unknown> | undefined): string | undefined {
  return str(rec(metadata?.ocgo)?.thread);
}

/** Short reason why the server did not answer, for the log and the source status. */
export function describeError(err: unknown): string {
  if (err instanceof OpenCodeHttpError)
    return err.status === 401 || err.status === 403 ? tr('senha recusada ({0})', [err.status]) : `HTTP ${err.status}`;
  if (err instanceof OpenCodeStallError) return tr('sem dados por muito tempo');
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof cause === 'string' ? cause : errMsg(err);
}
