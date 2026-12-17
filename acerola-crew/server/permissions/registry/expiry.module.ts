// The clock of the registry: why (if at all) an open request must be released on this tick.
import { DEFAULT_TIMEOUT_MS, present } from '../registry-parse.module';
import { EXPIRY_GRACE_MS, SCAN_EVERY_MS } from './limits.data';
import { answeredInTerminal, leftWaiting, transcriptOf } from './terminal-answer.module';
import type { OfficeLike, Pending, ReleaseReason, RegistryOptions } from './types.type';

/** What the clock knows on a tick. */
export interface TickContext {
  office: OfficeLike;
  now: number;
  /** No page has been answering for long enough (UNWATCHED_MS). */
  unwatched: boolean;
  orphanMs: number;
  /** Where the transcript of an agent is, when known. */
  transcriptPathOf: RegistryOptions['transcriptPathOf'];
}

/**
 * Parallel channel: no deadline and no hook waiting (no expiry or orphan handling). Decided here, and without the
 * serverRequest/resolved after `resolvedKeepMs`: the app-server already has the answer, the card closes.
 */
function parallelReleaseReason(request: Pending, context: TickContext, resolvedKeepMs: number): ReleaseReason | undefined {
  if (!present(context.office.get(request.agentId))) return 'gone';
  const sentAt = request.parallel!.sentAt;
  return sentAt !== undefined && context.now - sentAt >= resolvedKeepMs ? 'answered' : undefined;
}

/** The answer was given in the terminal itself: the call's tool_result shows up, or the dialog closed. */
function terminalReleaseReason(request: Pending, context: TickContext): ReleaseReason | undefined {
  const { office, now } = context;
  const scanDue = now - request.lastScanAt >= SCAN_EVERY_MS;
  if (scanDue && answeredInTerminal(request, now, transcriptOf(request, context.transcriptPathOf))) return 'answered';
  return leftWaiting(office, request, now) ? 'answered' : undefined;
}

/** A hook request: deadline, orphan (no hook waiting), agent that left, nobody watching, answered in the terminal. */
function hookReleaseReason(request: Pending, context: TickContext): ReleaseReason | undefined {
  const { office, now } = context;
  if (now >= request.info.expiresAt + EXPIRY_GRACE_MS) return 'expired';
  if (!request.waiters.size && now - request.idleSince >= context.orphanMs) return 'orphan';
  if (!present(office.get(request.agentId))) return 'gone';
  if (context.unwatched && request.info.expiresAt - request.info.createdAt > DEFAULT_TIMEOUT_MS) return 'unwatched';
  // In Codex the terminal only asks for approval after the hook ends: there is no answer given there to look for.
  return request.codex ? undefined : terminalReleaseReason(request, context);
}

/** Why an open request must be released now (undefined = keep it). */
export function releaseReasonOf(request: Pending, context: TickContext, resolvedKeepMs: number): ReleaseReason | undefined {
  return request.parallel ? parallelReleaseReason(request, context, resolvedKeepMs) : hookReleaseReason(request, context);
}
