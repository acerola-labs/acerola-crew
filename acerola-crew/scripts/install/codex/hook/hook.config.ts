// Constants of the Codex hook installer: where the hook script lives, the events it covers and the timings written
// into hooks.json.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tr } from '../../../../shared/i18n.module';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** The hook script that the installed commands run. */
export const HOOK_SCRIPT = join(APP_ROOT, '..', '.claude', 'plugins', 'crew-codex', 'hook.mjs');
/** The Crew hook is recognized by the script path in the command (in any folder of the repository). */
export const HOOK_MARK = /crew-codex[\\/]+hook\.mjs/;
/** Default port of the local Crew. */
export const DEFAULT_PORT = 4747;
/** Default time Codex waits for the answer from Crew before asking for the approval in the terminal (seconds). */
export const DEFAULT_WAIT_S = 25;
/** Shortest wait accepted by --espera (seconds). */
export const MIN_WAIT_S = 5;
/** Longest wait accepted by --espera (seconds). */
export const MAX_WAIT_S = 120;
/** Observe-only events: in the background (async), without delaying the session. */
export const OBSERVE_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SubagentStart',
  'SubagentStop',
] as const;
/** All the events Crew hooks into. */
export const EVENTS = [...OBSERVE_EVENTS, 'SessionEnd', 'PermissionRequest'] as const;
/** Timeout of the observe events (the hook sends the event with a 1.5 s deadline). */
export const OBSERVE_TIMEOUT_S = 5;
/** SessionEnd: Codex always runs it in the foreground, with 1 s by default (3 at most). */
export const SESSION_END_TIMEOUT_S = 1;
/** Slack of the PermissionRequest timeout over the wait (node starting, the event and the record; the hook gives up before). */
export const PERMISSION_SLACK_S = 10;
/** Status message Codex shows while the hook waits for an answer. */
export const STATUS_MESSAGE = tr('Aguardando resposta no Crew…');
/** Configuration read by the hook (port and wait), in ~/.crew. */
export const CONFIG_NAME = 'codex-hook.json';
/** Minimum Node version for the hook (the same `engines` as Crew, where it matters: fetch and AbortSignal). */
export const MIN_NODE_MAJOR = 22;
