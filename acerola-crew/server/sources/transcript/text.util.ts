// Readers of special texts inside transcripts: task notifications, background ids, fork directives, shutdown messages.
import { str, textOf } from './values.util';

/** Extracts the fields of a `<task-notification>` (result of a background task). */
export function parseTaskNotification(text: string): { taskId?: string; toolUseId?: string; status?: string; summary?: string } {
  const tag = (name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim() || undefined;
  return { taskId: tag('task-id'), toolUseId: tag('tool-use-id'), status: tag('status'), summary: tag('summary') };
}

const BACKGROUND_ID_FIELDS = ['backgroundTaskId', 'backgroundId', 'shellId', 'bash_id', 'monitorId'];

// Only the start of the text, in Claude Code's own form ("Command running in background with ID: x"):
// the output of a foreground command may contain anything (including this phrase).
const BACKGROUND_ID_PATTERNS: Record<string, RegExp> = {
  Monitor: /^(?:Monitor|Started|Watching|Task)\b[^"]{0,80}?\b(?:task|monitor)?\s*id\b[':\s]*([A-Za-z0-9_-]{4,})/i,
  Bash: /^Command\b[^"]{0,60}?\bbackground\w*\b[^"]{0,60}?\bID:\s*([A-Za-z0-9_-]{4,})/i,
};

/**
 * Id of the background task in the tool_result of a Bash/Monitor: `toolUseResult.backgroundTaskId`
 * ("Command running in background with ID: bo0ov3q3l..." in the text) or equivalent fields.
 */
export function backgroundIdOf(tur: Record<string, unknown>, content: unknown, tool?: string): string | undefined {
  for (const k of BACKGROUND_ID_FIELDS) {
    const value = str(tur[k]);
    if (value) return value.trim();
  }
  if (tool === 'Monitor') {
    const value = str(tur.taskId) ?? str(tur.task_id);
    if (value) return value.trim();
  }
  if (tool !== 'Bash' && tool !== 'Monitor') return undefined;
  const head = textOf(content).trimStart().split('\n', 1)[0].slice(0, 300);
  return BACKGROUND_ID_PATTERNS[tool].exec(head)?.[1];
}

/** Instruction of a fork: the text after the <fork-boilerplate> block, without the "Your directive:" label. */
export function forkDirective(text: string): string {
  const end = text.lastIndexOf('</fork-boilerplate>');
  const rest = end >= 0 ? text.slice(end + '</fork-boilerplate>'.length) : text;
  return rest
    .trim()
    .replace(/^your directive:\s*/i, '')
    .trim();
}

/** Team protocol message that approves the shutdown (object or JSON in text): the member ends. */
export function approvesShutdown(message: unknown): boolean {
  let payload = message;
  if (typeof payload === 'string') {
    if (!payload.includes('shutdown_response')) return false;
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return false;
    }
  }
  if (!payload || typeof payload !== 'object') return false;
  const record = payload as Record<string, unknown>;
  return record.type === 'shutdown_response' && record.approve === true;
}
