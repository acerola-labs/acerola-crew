// Time limits and sizes of the Codex source (how long an absent thread waits, when a silent turn counts as dead, caps).
import { tr } from '../../../../shared/i18n.module';

/** Main agent absent for this long (its lock is gone or orphaned, or its hook presence expired): closed. */
export const MAIN_GONE_GRACE_MS = 5_000;
/** Subagent absent for this long: it delivers and leaves. */
export const CLOSE_AFTER_MISSING_MS = 1_500;
/**
 * Subagent that has not finished and whose lock is gone: waits this long before leaving, because it comes back with the
 * same id (the parent sends a followup_task and Codex loads it again). A finished one leaves with CLOSE_AFTER_MISSING_MS.
 */
export const SUB_FOLLOWUP_GRACE_MS = 120_000;
/**
 * 'working' with no write to the rollout and no hook event for this long: the turn died (crash). Only without a held lock:
 * with one, a long command can go for hours without writing.
 */
export const WORKING_QUIET_MS = 30 * 60_000;
/** No turn events (old legacy): wrote recently = working. */
export const LEGACY_WORKING_MS = 90_000;
/** Activities recovered from the start of a large rollout, for the long timeline. */
export const PREFIX_HISTORY = 120;
/** Results kept while reading a rollout, before the agent enters the office. */
export const BACKLOG_MAX = 400;
/** Child titles (spawn signal) kept until the child shows up. */
export const SPAWN_TITLES_MAX = 256;
/** Role shown for a Codex main agent. */
export const MAIN_ROLE = tr('Agente principal (Codex)');
/** Role shown for a Codex subagent that has no role of its own. */
export const SUB_ROLE = tr('Subagente (Codex)');
/** Wait reason for an open request_user_input (the same text the record uses for a question). */
export const QUESTION_WAIT = tr('responder uma pergunta');
