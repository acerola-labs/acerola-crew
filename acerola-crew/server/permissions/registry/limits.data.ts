// Time limits and constants of the permission request registry.
import { tr } from '../../../shared/i18n.module';
import type { CodexDecision } from '../../../shared/types.type';

/** Grace period after the hook's timeout before the request disappears on its own. */
export const EXPIRY_GRACE_MS = 5_000;
/** Longest answer of a long-poll (the hook asks again right after). */
export const WAIT_MAX_MS = 25_000;
/** With no hook waiting for this long = the hook died (cancelled, timed out, session interrupted). */
export const ORPHAN_MS = 8_000;
/** Decision kept for the hook that was between two waits to come collect it. */
export const RESOLVED_KEEP_MS = 30_000;
/** Minimum interval between checks of a request's transcript. */
export const SCAN_EVERY_MS = 1_000;
/** Main agent that was waiting (dialog open) and stopped waiting this long ago: answered in the terminal. */
export const LEFT_WAITING_MS = 3_000;
/** Maximum number of requests waiting at the same time; more are refused. */
export const MAX_PENDING = 32;
/**
 * Long wait (CREW_PERMISSION_TIMEOUT above the default) with no page answering for this long, and with no phone that can
 * join later: the request goes back to the terminal (otherwise it would stay up to 24 h where nobody sees it; in
 * background subagents the terminal only shows the dialog when the hook ends).
 */
export const UNWATCHED_MS = 5 * 60_000;

/** Decisions of the app-server that the registry knows (the default list for a 'parallel' request). */
export const CODEX_DECISIONS: readonly CodexDecision[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
/** 'parallel': no deadline (neither the clock nor the page reads the expiresAt of these requests). */
export const NO_EXPIRY = Number.MAX_SAFE_INTEGER;
/** Reason of the request (app-server) in the activity detail. */
export const REASON_MAX = 300;
/** Text of the activity that records a decision taken on a 'parallel' request. */
export const PARALLEL_DONE: Readonly<Record<CodexDecision, string>> = {
  accept: tr('Aprovado no Crew'),
  acceptForSession: tr('Aprovado no Crew (nesta sessão)'),
  decline: tr('Recusado no Crew'),
  cancel: tr('Recusado no Crew (e interrompido)'),
};
